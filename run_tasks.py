#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
VideoKit Distributed Cloud Worker (`run_tasks.py`)

Runs identically across:
  - GPU runners (Kaggle / Google Colab / Cloud GPU VM) -> faster-whisper (cuda, float16) + FFmpeg h264_nvenc (-preset p4)
  - CPU runners (GitLab CI / CircleCI / GitHub Actions) -> faster-whisper (cpu, int8) + FFmpeg libx264 (-preset veryfast)

Coordinates tasks lock-safely via Google Sheets + Google Drive.
"""

import base64
import io
import json
import os
import random
import re
import shutil
import subprocess
import sys
import tempfile
import time
from datetime import datetime
from pathlib import Path

SCOPES = [
    "https://www.googleapis.com/auth/spreadsheets",
    "https://www.googleapis.com/auth/drive",
]


# ================= 1. 基础配置（通过环境变量注入，按需读取便于测试与复用） =================
def load_worker_config() -> dict:
    return {
        "sa_key_path": os.environ.get("SA_KEY_PATH", "sa_key.json").strip(),
        "sa_key_json": os.environ.get("SA_KEY_JSON", "").strip(),
        "sa_key_base64": os.environ.get("SA_KEY_BASE64", "").strip(),
        "spreadsheet_id": os.environ["SPREADSHEET_ID"].strip(),
        "output_folder_id": os.environ["OUTPUT_FOLDER_ID"].strip(),
        "worker_name": os.environ.get("WORKER_NAME", "Kaggle-GPU").strip(),
        "sheet_name": os.environ.get("SHEET_NAME", "videokit任务表").strip(),
        "max_videos": int(os.environ.get("MAX_VIDEOS", "10")),
        "no_voice_duration": float(os.environ.get("NO_VOICE_DURATION", "10")),
        "videokit_entry": os.environ.get("VIDEOKIT_ENTRY", "videokit_cli.py").strip(),
        "python_bin": os.environ.get("PYTHON_BIN", sys.executable or "python").strip(),
    }


# ================= 2. 硬件自动检测（GPU / CPU 真实编码防假驱动） =================
def _probe_whisper_cuda_usable(has_gpu: bool) -> bool:
    if not has_gpu:
        return False
    try:
        import ctranslate2  # type: ignore
        return int(ctranslate2.get_cuda_device_count()) > 0
    except Exception:
        pass
    try:
        import torch  # type: ignore
        return bool(torch.cuda.is_available())
    except Exception:
        pass
    return has_gpu


def _probe_ffmpeg_nvenc_encode(ffmpeg_bin: str = "ffmpeg") -> bool:
    """
    真实跑 1 帧 256x256 空画面测试 h264_nvenc。
    避免 Ubuntu / Colab / CI 的静态 FFmpeg 虽然在 `-encoders` 中列出了 h264_nvenc，
    但容器缺少 libnvidia-encode 导致正式渲染时报 Cannot load libnvidia-encode.so.1。
    """
    try:
        enc = subprocess.run(
            [
                ffmpeg_bin,
                "-hide_banner",
                "-loglevel", "error",
                "-f", "lavfi",
                "-i", "color=c=black:s=256x256:d=0.1",
                "-frames:v", "1",
                "-c:v", "h264_nvenc",
                "-pix_fmt", "yuv420p",
                "-f", "null",
                "-",
            ],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=6,
        )
        return enc.returncode == 0
    except (FileNotFoundError, subprocess.TimeoutExpired, OSError):
        return False


def detect_hardware(worker_name: str = "") -> dict:
    """自动检测当前环境是否有可用 NVIDIA GPU、Whisper CUDA 及真实可用的 FFmpeg NVENC"""
    label = worker_name or os.environ.get("WORKER_NAME", "Kaggle-GPU").strip()
    has_gpu = False
    gpu_name = "CPU"
    has_nvenc = False

    try:
        res = subprocess.run(
            ["nvidia-smi", "--query-gpu=name", "--format=csv,noheader"],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            timeout=6,
        )
        if res.returncode == 0:
            has_gpu = True
            lines = [ln.strip() for ln in (res.stdout or "").splitlines() if ln.strip()]
            if lines:
                gpu_name = lines[0]
            else:
                gpu_name = "NVIDIA GPU"
    except (FileNotFoundError, subprocess.TimeoutExpired, OSError):
        pass

    has_whisper_cuda = _probe_whisper_cuda_usable(has_gpu)
    if has_gpu:
        has_nvenc = _probe_ffmpeg_nvenc_encode("ffmpeg")

    profile = {
        "has_gpu": has_gpu,
        "gpu_name": gpu_name,
        "has_whisper_cuda": has_whisper_cuda,
        "has_nvenc": has_nvenc,
        "whisper_device": "cuda" if has_whisper_cuda else "cpu",
        "whisper_compute": "float16" if has_whisper_cuda else "int8",
        "ffmpeg_vcodec": "h264_nvenc" if has_nvenc else "libx264",
        "ffmpeg_preset": "p4" if has_nvenc else "veryfast",
    }
    print(f"[{label}] 硬件检测结果: {profile}")
    return profile


# ================= 3. Google API 与防限流工具 =================
def init_google_clients(cfg: dict):
    import gspread  # type: ignore
    from google.oauth2.service_account import Credentials  # type: ignore
    from googleapiclient.discovery import build  # type: ignore

    if cfg.get("sa_key_json"):
        info = json.loads(cfg["sa_key_json"])
        creds = Credentials.from_service_account_info(info, scopes=SCOPES)
    elif cfg.get("sa_key_base64"):
        decoded = base64.b64decode(cfg["sa_key_base64"]).decode("utf-8")
        info = json.loads(decoded)
        creds = Credentials.from_service_account_info(info, scopes=SCOPES)
    else:
        creds = Credentials.from_service_account_file(cfg["sa_key_path"], scopes=SCOPES)

    gc = gspread.authorize(creds)
    drive = build("drive", "v3", credentials=creds)
    return gc, drive


def safe_update_cell(sheet, row, col, value, retries=4):
    """带重试和随机错峰的写表函数，防止多节点并发触发 429 限流"""
    for i in range(retries):
        try:
            time.sleep(random.uniform(0.3, 1.0))
            sheet.update_cell(row, col, value)
            return
        except Exception as e:
            if i == retries - 1:
                raise e
            time.sleep(2 ** (i + 1) + random.uniform(0.1, 0.6))


def extract_drive_id(url):
    if not url:
        return None
    m = re.search(r"(?:/d/|/folders/|id=)([a-zA-Z0-9_-]+)", str(url))
    return m.group(1) if m else None


def download_drive_file(drive, file_id, dest_path, retries=3):
    from googleapiclient.http import MediaIoBaseDownload  # type: ignore

    for attempt in range(retries):
        try:
            request = drive.files().get_media(fileId=file_id, supportsAllDrives=True)
            with io.FileIO(dest_path, "wb") as fh:
                downloader = MediaIoBaseDownload(fh, request)
                done = False
                while not done:
                    _, done = downloader.next_chunk()
            return dest_path
        except Exception:
            if attempt == retries - 1:
                raise
            time.sleep(2 ** (attempt + 1))
    return dest_path


def download_audio_file(drive, url, work_dir):
    """下载音频并保留 Google Drive 原始后缀（如含 ElevenLabs 关键词一并保留便于自动识别署名）"""
    file_id = extract_drive_id(url)
    if not file_id:
        return ""
    meta = drive.files().get(
        fileId=file_id, fields="id, name, mimeType", supportsAllDrives=True
    ).execute()
    orig_name = str(meta.get("name", "") or "")
    ext = Path(orig_name).suffix or ".mp3"
    tag = "_elevenlabs" if re.search(r"(?:eleven\s*[_-]?labs|11\s*[_-]?labs|elevenlabs\.io|11\.ai)", orig_name, re.I) else ""
    dest_path = os.path.join(work_dir, f"audio{tag}{ext}")
    download_drive_file(drive, file_id, dest_path)
    return dest_path


def detect_row_uses_elevenlabs(row_vals, col_map, audio_path: str = "", raw_overrides: str = "") -> bool:
    """根据音频文件名、表格配音来源/音色/备注/调参指令自动判断是否使用了 ElevenLabs (elevenlabs.io) 声音"""
    pattern = re.compile(r"(?:eleven\s*[_-]?labs|11\s*[_-]?labs|elevenlabs\.io|11\.ai)", re.IGNORECASE)
    if audio_path and pattern.search(str(audio_path)):
        return True
    if raw_overrides and pattern.search(str(raw_overrides)):
        return True
    for col_name in ("配音来源", "配音引擎", "音色", "配音音色", "声音来源", "音频链接", "备注/问题"):
        idx = col_map.get(col_name)
        if idx and idx - 1 < len(row_vals):
            val = str(row_vals[idx - 1] or "").strip()
            if val and pattern.search(val):
                return True
    return False


def download_asset(drive, url, dest_dir):
    """自动兼容单文件链接和文件夹链接（支持超过 100 个文件的文件夹分页拉取）"""
    os.makedirs(dest_dir, exist_ok=True)
    file_id = extract_drive_id(url)
    if not file_id:
        return None

    meta = drive.files().get(
        fileId=file_id, fields="id, name, mimeType", supportsAllDrives=True
    ).execute()
    if meta["mimeType"] == "application/vnd.google-apps.folder":
        page_token = None
        while True:
            results = drive.files().list(
                q=f"'{file_id}' in parents and trashed=false",
                fields="nextPageToken, files(id, name, mimeType)",
                pageSize=200,
                pageToken=page_token,
                includeItemsFromAllDrives=True,
                supportsAllDrives=True,
            ).execute()
            for f in results.get("files", []):
                if f["mimeType"] != "application/vnd.google-apps.folder":
                    safe_name = os.path.basename(f["name"])
                    download_drive_file(drive, f["id"], os.path.join(dest_dir, safe_name))
            page_token = results.get("nextPageToken")
            if not page_token:
                break
        return dest_dir
    else:
        local_file = os.path.join(dest_dir, os.path.basename(meta["name"]))
        download_drive_file(drive, file_id, local_file)
        return local_file


def upload_video(drive, local_path, filename, output_folder_id, retries=3):
    from googleapiclient.http import MediaFileUpload  # type: ignore

    for attempt in range(retries):
        try:
            file_metadata = {"name": filename, "parents": [output_folder_id]}
            media = MediaFileUpload(local_path, mimetype="video/mp4", resumable=True)
            uploaded = drive.files().create(
                body=file_metadata,
                media_body=media,
                fields="id, webViewLink",
                supportsAllDrives=True,
            ).execute()
            return uploaded["webViewLink"]
        except Exception:
            if attempt == retries - 1:
                raise
            time.sleep(2 ** (attempt + 1))


# ================= 4. 返工调参指令解析 =================
def parse_overrides(raw_text):
    """
    支持 JSON（如 {"font_size": 78, "y": 1180}）
    或键值对文本（如 font_size=78; y=1180）
    """
    if not raw_text or not str(raw_text).strip():
        return {}
    text = str(raw_text).strip()
    try:
        data = json.loads(text)
        if isinstance(data, dict):
            return data
    except json.JSONDecodeError:
        pass

    overrides = {}
    for pair in re.split(r"[;；,\n]+", text):
        if "=" in pair:
            k, v = pair.split("=", 1)
            if k.strip():
                overrides[k.strip()] = v.strip()
    return overrides


# ================= 5. 主流程 =================
def main():
    cfg = load_worker_config()
    worker_name = cfg["worker_name"]
    hw = detect_hardware(worker_name)
    print(
        f"[{worker_name}] 🏷️ AI部署默认署名已开启：右上角「AI-Generated (Audio & Visuals)」+ 右下角「videokit」（检测到 ElevenLabs 声音自动附加左下角「elevenlabs.io」）"
    )
    gc, drive = init_google_clients(cfg)

    sheet = gc.open_by_key(cfg["spreadsheet_id"]).worksheet(cfg["sheet_name"])
    all_values = sheet.get_all_values()
    if not all_values:
        print("表格为空，退出。")
        return

    headers = all_values[0]
    col_map = {name.strip(): idx + 1 for idx, name in enumerate(headers) if name.strip()}

    def get_val(row_vals, col_name):
        idx = col_map.get(col_name)
        if not idx or idx - 1 >= len(row_vals):
            return ""
        return row_vals[idx - 1].strip()

    entry_path = Path(cfg["videokit_entry"])
    if not entry_path.is_absolute():
        candidate = Path(__file__).resolve().parent / entry_path
        if candidate.exists():
            entry_path = candidate

    safe_worker_slug = re.sub(r"[^\w\-]", "_", worker_name)
    workspace_root = Path(tempfile.gettempdir()) / f"videokit_worker_{safe_worker_slug}"
    os.makedirs(workspace_root, exist_ok=True)

    processed = 0
    for row_idx, row_vals in enumerate(all_values[1:], start=2):
        if processed >= cfg["max_videos"]:
            print(f"[{worker_name}] 已达单次上限 {cfg['max_videos']} 条，停止。")
            break

        task_id = get_val(row_vals, "任务编号")
        owner = get_val(row_vals, "负责人")
        status = get_val(row_vals, "进度")

        # 跳过空行、日期合并分隔行、非本人任务、非待办状态
        if not task_id or task_id.startswith("[merged]"):
            continue
        if worker_name.upper() != "ANY" and owner != worker_name:
            continue
        if status not in ("待处理", "需返工"):
            continue

        audio_url = get_val(row_vals, "音频链接")
        asset_url = get_val(row_vals, "素材链接")
        sub_url = get_val(row_vals, "字幕文案链接")
        script_text = get_val(row_vals, "英文文案")

        has_audio_link = bool(extract_drive_id(audio_url))
        has_asset_link = bool(extract_drive_id(asset_url))
        has_sub_or_text = bool(script_text or extract_drive_id(sub_url))

        if not has_asset_link:
            print(f"[{task_id}] 缺少素材链接，跳过。")
            continue
        if not has_audio_link and not has_sub_or_text:
            print(f"[{task_id}] 既无音频链接也无文案/字幕链接，跳过。")
            continue

        work_dir = os.path.join(str(workspace_root), re.sub(r"[^\w\-]", "_", task_id))
        os.makedirs(work_dir, exist_ok=True)
        mode_desc = "配音成片" if has_audio_link else f"无语音小话({cfg['no_voice_duration']}s自动循环)"
        print(f"[{worker_name}] 开始处理 {task_id}（状态: {status} | 模式: {mode_desc}）")

        try:
            # 1. 先锁单，防止并发重复渲染
            safe_update_cell(sheet, row_idx, col_map["进度"], f"渲染中({worker_name})")

            # 2. 下载音频（可选）、背景素材及可选的字幕文案文件
            audio_path = download_audio_file(drive, audio_url, work_dir) if has_audio_link else ""
            asset_path = download_asset(drive, asset_url, os.path.join(work_dir, "assets"))

            sub_path = ""
            if extract_drive_id(sub_url):
                sub_path = download_asset(drive, sub_url, os.path.join(work_dir, "sub"))

            # 3. 组装 VideoKit 命令（带 GPU/CPU 硬件加速 + 无语音定长循环 + 返工调参）
            output_mp4 = os.path.join(work_dir, f"{task_id}.mp4")
            cmd = [
                cfg["python_bin"],
                str(entry_path),
                "--assets", asset_path,
                "--style", get_val(row_vals, "VideoKit字幕样式"),
                "--text", script_text,
                "--output", output_mp4,
                "--whisper-device", hw["whisper_device"],
                "--whisper-compute", hw["whisper_compute"],
                "--vcodec", hw["ffmpeg_vcodec"],
                "--preset", hw["ffmpeg_preset"],
                "--no-voice-duration", str(cfg["no_voice_duration"]),
            ]
            if audio_path:
                cmd.extend(["--audio", audio_path])
            if sub_path:
                cmd.extend(["--subtitle-file", sub_path])

            raw_overrides = get_val(row_vals, "调参指令") if "调参指令" in col_map else ""
            if detect_row_uses_elevenlabs(row_vals, col_map, audio_path=audio_path, raw_overrides=raw_overrides):
                cmd.append("--elevenlabs")
                print(f"[{task_id}] 🎙️ 检测到 ElevenLabs 声音，自动附带左下角署名 elevenlabs.io")

            # 读取「调参指令」列（需返工或预设覆盖参数时均支持生效）
            if raw_overrides and (status == "需返工" or raw_overrides):
                overrides = parse_overrides(raw_overrides)
                for k, v in overrides.items():
                    cmd.extend([f"--{k.replace('_', '-')}", str(v)])

            print(f"[{task_id}] 执行命令: {' '.join(cmd)}")
            subprocess.run(cmd, check=True)

            # 4. 上传成品并更新表格
            drive_link = upload_video(drive, output_mp4, f"{task_id}.mp4", cfg["output_folder_id"])
            safe_update_cell(sheet, row_idx, col_map["成品链接"], drive_link)
            if "成品完成日期" in col_map:
                safe_update_cell(
                    sheet, row_idx, col_map["成品完成日期"], datetime.now().strftime("%Y-%m-%d %H:%M")
                )
            safe_update_cell(sheet, row_idx, col_map["进度"], "待验收")

            processed += 1
            print(f"[{task_id}] 渲染完成并已提交验收。")

        except Exception as e:
            err_msg = f"[{worker_name} 失败] {str(e)[:140]}"
            print(err_msg)
            safe_update_cell(sheet, row_idx, col_map["进度"], "渲染失败")
            if "备注/问题" in col_map:
                old_note = get_val(row_vals, "备注/问题")
                new_note = f"{old_note} | {err_msg}".strip(" |")
                safe_update_cell(sheet, row_idx, col_map["备注/问题"], new_note)

        finally:
            # 清理临时文件，防止 Kaggle / CI 磁盘写满
            shutil.rmtree(work_dir, ignore_errors=True)


if __name__ == "__main__":
    main()
