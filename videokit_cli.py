#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
VideoKit Python Cloud/Headless Entrypoint (`videokit_cli.py`)

Bridges cloud distributed runners (`run_tasks.py` on Kaggle / Colab / GitLab CI /
CircleCI / GitHub Actions) and local scripts directly into VideoKit's rendering
engine (`bin/videokit-cli.cjs`) with automatic GPU / CPU hardware adaptation:
  - NVIDIA GPU available -> faster-whisper (cuda, float16) + FFmpeg h264_nvenc (-preset p4)
  - CPU-only runner      -> faster-whisper (cpu, int8)     + FFmpeg libx264 (-preset veryfast)
  - Supports voiced tasks (auto transcription + ground-truth script word alignment)
    as well as unvoiced quote-card ("小话") tasks with automatic background looping.
"""

import argparse
import difflib
import json
import os
import re
import shutil
import site
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent
NODE_CLI_PATH = ROOT_DIR / "bin" / "videokit-cli.cjs"

VIDEO_IMAGE_EXTS = {
    ".mp4", ".mov", ".mkv", ".webm", ".avi", ".m4v",
    ".jpg", ".jpeg", ".png", ".webp", ".bmp",
}
AUDIO_EXTS = {".mp3", ".wav", ".m4a", ".aac", ".flac", ".ogg", ".opus"}
ELEVENLABS_PATTERN = re.compile(r"(?:eleven\s*[_-]?labs|11\s*[_-]?labs|elevenlabs\.io|11\.ai)", re.IGNORECASE)


def detect_elevenlabs_audio(
    audio_path: str = "",
    voice_provider: str = "",
    elevenlabs_flag: bool = False,
    overrides: dict = None,
) -> bool:
    """Detect whether the task uses ElevenLabs (elevenlabs.io) audio."""
    if elevenlabs_flag:
        return True
    ov = overrides or {}
    if ov.get("elevenlabs") in (True, "true", "1", 1, "yes"):
        return True
    candidates = [
        voice_provider,
        audio_path,
        ov.get("voice_provider", ""),
        ov.get("tts_provider", ""),
        ov.get("audio_source", ""),
        ov.get("voice_source", ""),
        ov.get("audio_name", ""),
        ov.get("audio_url", ""),
    ]
    return any(isinstance(c, str) and c.strip() and ELEVENLABS_PATTERN.search(c) for c in candidates)


def build_ai_deploy_watermarks(
    *,
    uses_elevenlabs: bool = False,
    no_default_watermarks: bool = False,
) -> list:
    """
    Build default AI deployment watermarks:
      - Top-right:    AI-Generated (Audio & Visuals)
      - Bottom-right: videokit
      - Bottom-left:  elevenlabs.io (only when ElevenLabs voice is used)
    """
    if no_default_watermarks:
        return []
    wms = [
        {
            "type": "text",
            "text": "AI-Generated (Audio & Visuals)",
            "fontSize": 22,
            "color": "#FFFFFF",
            "textOpacity": 0.85,
            "bgColor": "#000000",
            "bgOpacity": 0.5,
            "position": "top-right",
            "x": 0,
            "y": 0,
            "enabled": True,
        },
        {
            "type": "text",
            "text": "videokit",
            "fontSize": 20,
            "color": "#FFFFFF",
            "textOpacity": 1.0,
            "bgColor": "#000000",
            "bgOpacity": 0.5,
            "position": "bottom-right",
            "x": 0,
            "y": 0,
            "enabled": True,
        },
    ]
    if uses_elevenlabs:
        wms.append(
            {
                "type": "text",
                "text": "elevenlabs.io",
                "fontSize": 20,
                "color": "#FFFFFF",
                "textOpacity": 1.0,
                "bgColor": "#000000",
                "bgOpacity": 0.5,
                "position": "bottom-left",
                "x": 0,
                "y": 0,
                "enabled": True,
            }
        )
    return wms


# ================= 1. 硬件自动检测（GPU / CPU 实测防假驱动） =================
def probe_nvidia_gpu():
    """Return (has_gpu: bool, gpu_name: str) via nvidia-smi."""
    try:
        res = subprocess.run(
            ["nvidia-smi", "--query-gpu=name", "--format=csv,noheader"],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            timeout=6,
        )
        if res.returncode == 0:
            lines = [ln.strip() for ln in (res.stdout or "").splitlines() if ln.strip()]
            return True, (lines[0] if lines else "NVIDIA GPU")
    except (FileNotFoundError, subprocess.TimeoutExpired, OSError):
        pass
    return False, ""


def mount_plugin_site_packages() -> list:
    """
    Explicitly mount on-demand plugin site-packages into sys.path.
    Critical on Windows Embedded Python (`python311._pth`), where CPython
    ignores the `PYTHONPATH` environment variable by default.
    """
    mounted = []
    raw_dirs = []
    for env_key in ("VIDEOKIT_PLUGIN_SITE_PACKAGES", "PYTHONPATH"):
        val = os.environ.get(env_key, "").strip()
        if val:
            raw_dirs.extend([p for p in val.split(os.pathsep) if p.strip()])
    for d in reversed(raw_dirs):
        norm = os.path.normpath(d)
        if os.path.isdir(norm):
            try:
                site.addsitedir(norm)
            except Exception:
                pass
            if norm in sys.path:
                sys.path.remove(norm)
            sys.path.insert(0, norm)
            mounted.append(norm)
    return mounted


def register_plugin_cuda_dll_dirs() -> list:
    """
    Register on-demand pip-installed NVIDIA CUDA DLL directories (`nvidia/cublas/bin`,
    `nvidia/cudnn/bin`, etc.) on Windows so ctranslate2 finds CUDA libraries without
    requiring a multi-GB system-wide NVIDIA CUDA Toolkit installation.
    """
    mount_plugin_site_packages()
    registered = []
    candidates = []
    env_dirs = os.environ.get("VIDEOKIT_CUDA_DLL_DIRS", "")
    if env_dirs:
        candidates.extend([d for d in env_dirs.split(os.pathsep) if d])
    for sp in list(sys.path):
        if not sp:
            continue
        nv_root = Path(sp) / "nvidia"
        if nv_root.is_dir():
            for sub in nv_root.glob("*/bin"):
                candidates.append(str(sub))
            for sub in nv_root.glob("*/lib"):
                candidates.append(str(sub))
    seen = set()
    for d in candidates:
        norm = os.path.normpath(d)
        if norm in seen or not os.path.isdir(norm):
            continue
        seen.add(norm)
        registered.append(norm)
        if norm not in os.environ.get("PATH", ""):
            os.environ["PATH"] = norm + os.pathsep + os.environ.get("PATH", "")
        if hasattr(os, "add_dll_directory"):
            try:
                os.add_dll_directory(norm)
            except OSError:
                pass
    return registered


def probe_whisper_cuda(has_nvidia_gpu: bool) -> bool:
    """Verify CUDA runtime is actually usable by ctranslate2 / torch for faster-whisper."""
    if not has_nvidia_gpu:
        return False
    register_plugin_cuda_dll_dirs()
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
    return has_nvidia_gpu


def probe_ffmpeg_nvenc(ffmpeg_bin: str = "ffmpeg") -> bool:
    """
    Perform a real 1-frame lavfi encode with h264_nvenc.
    Checking `ffmpeg -encoders` alone is unsafe on Ubuntu/Colab/CI because
    h264_nvenc is compiled into static FFmpeg builds even on CPU-only VMs.
    """
    try:
        res = subprocess.run(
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
        return res.returncode == 0
    except (FileNotFoundError, subprocess.TimeoutExpired, OSError):
        return False


def detect_hardware(ffmpeg_bin: str = "ffmpeg") -> dict:
    """Auto-detect NVIDIA GPU, Whisper CUDA capability, and FFmpeg NVENC availability."""
    has_gpu, gpu_name = probe_nvidia_gpu()
    has_whisper_cuda = probe_whisper_cuda(has_gpu)
    has_nvenc = probe_ffmpeg_nvenc(ffmpeg_bin) if has_gpu else False

    return {
        "has_gpu": has_gpu,
        "gpu_name": gpu_name or ("CPU" if not has_gpu else "NVIDIA GPU"),
        "has_whisper_cuda": has_whisper_cuda,
        "has_nvenc": has_nvenc,
        "whisper_device": "cuda" if has_whisper_cuda else "cpu",
        "whisper_compute": "float16" if has_whisper_cuda else "int8",
        "ffmpeg_vcodec": "h264_nvenc" if has_nvenc else "libx264",
        "ffmpeg_preset": "p4" if has_nvenc else "veryfast",
    }


def probe_media_duration(media_path: str, ffprobe_bin: str = "ffprobe") -> float:
    if not media_path or not os.path.isfile(media_path):
        return 0.0
    try:
        res = subprocess.run(
            [
                ffprobe_bin,
                "-v", "error",
                "-show_entries", "format=duration",
                "-of", "default=noprint_wrappers=1:nokey=1",
                media_path,
            ],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            timeout=10,
        )
        if res.returncode == 0:
            val = float((res.stdout or "").strip())
            if val > 0:
                return val
    except Exception:
        pass
    return 0.0


# ================= 2. faster-whisper 自动 GPU/CPU 听译与原稿毫秒对齐 =================
def _normalize_match_token(token: str) -> str:
    cleaned = re.sub(r"[^\w']+", "", str(token or "").lower(), flags=re.UNICODE)
    return cleaned.strip("'_")


def transcribe_with_faster_whisper(
    audio_path: str,
    device: str = "auto",
    compute_type: str = "auto",
    model_size: str = "",
    language: str = "",
    prompt_text: str = "",
) -> dict:
    """
    Transcribe audio with faster-whisper using word-level timestamps + VAD anti-BGM filter.
    Automatically falls back from CUDA float16 to CPU int8 on missing cuDNN/cublas or VRAM OOM.
    """
    register_plugin_cuda_dll_dirs()
    try:
        from faster_whisper import WhisperModel  # type: ignore
    except ImportError as exc:
        raise RuntimeError(
            "尚未安装本地离线 faster-whisper 组件，请在「设置 → 转录服务 → 本地离线 Whisper」中点击「一键安装本地引擎」"
        ) from exc

    hw = None
    req_device = (device or "auto").strip().lower()
    req_compute = (compute_type or "auto").strip().lower()
    if req_device == "auto":
        hw = detect_hardware()
        req_device = hw["whisper_device"]
    if req_compute == "auto":
        req_compute = "float16" if req_device == "cuda" else "int8"

    chosen_model = (
        (model_size if model_size and model_size.lower() != "auto" else "")
        or os.environ.get("WHISPER_MODEL", "").strip()
        or ("medium" if req_device == "cuda" else "small")
    )
    models_root = os.environ.get("VIDEOKIT_WHISPER_MODELS_DIR", "").strip() or None
    if models_root:
        os.makedirs(models_root, exist_ok=True)

    attempts = [(chosen_model, req_device, req_compute)]
    if req_device == "cuda":
        cpu_fallback_model = os.environ.get("WHISPER_CPU_FALLBACK_MODEL", "").strip() or (
            "small" if chosen_model in ("large", "large-v2", "large-v3", "medium") else chosen_model
        )
        attempts.append((cpu_fallback_model, "cpu", "int8"))

    last_err = None
    for mdl_name, dev, comp in attempts:
        try:
            model_kwargs = {"device": dev, "compute_type": comp}
            if models_root:
                model_kwargs["download_root"] = models_root
            model = WhisperModel(mdl_name, **model_kwargs)
            kwargs = {
                "word_timestamps": True,
                "vad_filter": True,
                "vad_parameters": {"min_silence_duration_ms": 350},
            }
            if language and language.lower() != "auto":
                kwargs["language"] = language
            if prompt_text:
                kwargs["initial_prompt"] = str(prompt_text).strip()[:240]

            seg_iter, info = model.transcribe(audio_path, **kwargs)
            words = []
            raw_segments = []
            full_texts = []
            for seg in seg_iter:
                seg_text = (seg.text or "").strip()
                if seg_text:
                    full_texts.append(seg_text)
                seg_words = []
                for w in (seg.words or []):
                    w_txt = (w.word or "").strip()
                    if not w_txt:
                        continue
                    w_start = max(0.0, float(w.start or 0.0))
                    w_end = max(w_start + 0.04, float(w.end or (w_start + 0.12)))
                    item = {"word": w_txt, "start": round(w_start, 3), "end": round(w_end, 3)}
                    words.append(item)
                    seg_words.append(item)
                seg_s = max(0.0, float(seg.start or 0.0))
                seg_e = max(seg_s + 0.08, float(seg.end or (seg_s + 0.5)))
                if seg_text:
                    raw_segments.append({
                        "start": round(seg_s, 3),
                        "end": round(seg_e, 3),
                        "text": seg_text,
                        "words": seg_words,
                    })
            return {
                "text": " ".join(full_texts).strip(),
                "language": getattr(info, "language", "") or language or "en",
                "duration": round(float(getattr(info, "duration", 0.0) or 0.0), 3),
                "model": mdl_name,
                "device_used": dev,
                "compute_used": comp,
                "words": words,
                "segments": raw_segments,
            }
        except Exception as err:
            last_err = err
            if dev == "cuda":
                sys.stderr.write(
                    f"[videokit_cli] CUDA Whisper ({mdl_name}/{comp}) 初始化或推理失败 ({err})，自动回退 CPU int8...\n"
                )
                continue
            raise
    raise RuntimeError(f"faster-whisper 听译失败: {last_err}")


def split_script_into_caption_chunks(script_text: str, max_words_per_chunk: int = 9) -> list:
    """Split ground-truth script into clean subtitle lines preserving user linebreaks and punctuation."""
    raw_lines = [ln.strip() for ln in re.split(r"[\r\n]+", str(script_text or "").strip()) if ln.strip()]
    chunks = []
    for line in raw_lines:
        # Split on sentence-ending punctuation first
        parts = re.split(r"(?<=[.!?。！？；;])\s+", line)
        for part in parts:
            tokens = [t for t in part.strip().split() if t]
            if not tokens:
                continue
            if len(tokens) <= max_words_per_chunk:
                chunks.append(tokens)
            else:
                for idx in range(0, len(tokens), max_words_per_chunk):
                    sub = tokens[idx: idx + max_words_per_chunk]
                    if len(sub) == 1 and chunks:
                        chunks[-1].extend(sub)
                    else:
                        chunks.append(sub)
    return chunks


def align_script_to_words(script_text: str, asr_words: list, total_duration: float) -> list:
    """
    Align ground-truth `--text` tokens to faster-whisper word timestamps via SequenceMatcher
    monotone anchor interpolation so exact script spelling/emojis are preserved with ms precision.
    """
    chunks = split_script_into_caption_chunks(script_text)
    if not chunks:
        return []

    flat_tokens = [tok for chunk in chunks for tok in chunk]
    n_tok = len(flat_tokens)
    safe_dur = max(1.0, float(total_duration or 0.0) or (asr_words[-1]["end"] if asr_words else n_tok * 0.42))

    if not asr_words:
        step = safe_dur / max(1, n_tok)
        timed_tokens = [
            {
                "word": tok,
                "start": round(i * step, 3),
                "end": round(min(safe_dur, (i + 1) * step), 3),
            }
            for i, tok in enumerate(flat_tokens)
        ]
    else:
        norm_script = [_normalize_match_token(t) for t in flat_tokens]
        norm_asr = [_normalize_match_token(w.get("word", "")) for w in asr_words]
        matcher = difflib.SequenceMatcher(a=norm_script, b=norm_asr, autojunk=False)

        anchors = {}
        for block in matcher.get_matching_blocks():
            for offset in range(block.size):
                si = block.a + offset
                ai = block.b + offset
                if si < n_tok and ai < len(asr_words) and norm_script[si]:
                    anchors[si] = (float(asr_words[ai]["start"]), float(asr_words[ai]["end"]))

        timed_tokens = [None] * n_tok
        anchor_indices = sorted(anchors.keys())

        if not anchor_indices:
            first_s = float(asr_words[0]["start"])
            last_e = max(first_s + 0.4, float(asr_words[-1]["end"]))
            span = max(0.4, last_e - first_s)
            step = span / max(1, n_tok)
            for i, tok in enumerate(flat_tokens):
                timed_tokens[i] = {
                    "word": tok,
                    "start": round(first_s + i * step, 3),
                    "end": round(first_s + (i + 1) * step, 3),
                }
        else:
            for idx in anchor_indices:
                s_t, e_t = anchors[idx]
                timed_tokens[idx] = {"word": flat_tokens[idx], "start": s_t, "end": max(s_t + 0.04, e_t)}

            # Leading unanchored tokens
            first_idx = anchor_indices[0]
            if first_idx > 0:
                lead_end = anchors[first_idx][0]
                lead_start = max(0.0, min(float(asr_words[0]["start"]), lead_end - 0.08 * first_idx))
                span = max(0.05 * first_idx, lead_end - lead_start)
                step = span / first_idx
                for i in range(first_idx):
                    s_t = max(0.0, lead_end - (first_idx - i) * step)
                    e_t = max(s_t + 0.04, lead_end - (first_idx - i - 1) * step)
                    timed_tokens[i] = {"word": flat_tokens[i], "start": s_t, "end": e_t}

            # Gaps between anchors
            for pos in range(len(anchor_indices) - 1):
                left_i = anchor_indices[pos]
                right_i = anchor_indices[pos + 1]
                gap_count = right_i - left_i - 1
                if gap_count <= 0:
                    continue
                gap_start = timed_tokens[left_i]["end"]
                gap_end = max(gap_start + 0.04 * gap_count, timed_tokens[right_i]["start"])
                step = (gap_end - gap_start) / gap_count
                for offset in range(gap_count):
                    ti = left_i + 1 + offset
                    s_t = gap_start + offset * step
                    e_t = max(s_t + 0.04, gap_start + (offset + 1) * step)
                    timed_tokens[ti] = {"word": flat_tokens[ti], "start": s_t, "end": e_t}

            # Trailing unanchored tokens
            last_idx = anchor_indices[-1]
            if last_idx < n_tok - 1:
                tail_count = n_tok - 1 - last_idx
                tail_start = timed_tokens[last_idx]["end"]
                tail_end = max(tail_start + 0.08 * tail_count, float(asr_words[-1]["end"]), min(safe_dur, tail_start + 0.36 * tail_count))
                step = (tail_end - tail_start) / tail_count
                for offset in range(tail_count):
                    ti = last_idx + 1 + offset
                    s_t = tail_start + offset * step
                    e_t = max(s_t + 0.04, tail_start + (offset + 1) * step)
                    timed_tokens[ti] = {"word": flat_tokens[ti], "start": s_t, "end": e_t}

    # Assemble non-overlapping segments
    segments = []
    cursor = 0
    prev_seg_end = 0.0
    for chunk in chunks:
        chunk_words = timed_tokens[cursor: cursor + len(chunk)]
        cursor += len(chunk)
        if not chunk_words:
            continue
        seg_start = max(prev_seg_end, round(float(chunk_words[0]["start"]), 3))
        seg_end = max(seg_start + 0.12, round(float(chunk_words[-1]["end"]), 3))
        norm_words = []
        w_prev = seg_start
        for w in chunk_words:
            ws = max(w_prev, round(float(w["start"]), 3))
            we = max(ws + 0.03, min(seg_end, round(float(w["end"]), 3)))
            norm_words.append({"word": w["word"], "start": ws, "end": we})
            w_prev = ws
        norm_words[-1]["end"] = max(norm_words[-1]["start"] + 0.03, seg_end)
        segments.append({
            "start": seg_start,
            "end": seg_end,
            "text": " ".join(chunk),
            "words": norm_words,
        })
        prev_seg_end = seg_end
    return segments


def format_srt_timestamp(seconds: float) -> str:
    ms_total = max(0, int(round(float(seconds) * 1000)))
    hrs = ms_total // 3600000
    rem = ms_total % 3600000
    mins = rem // 60000
    rem %= 60000
    secs = rem // 1000
    ms = rem % 1000
    return f"{hrs:02d}:{mins:02d}:{secs:02d},{ms:03d}"


def write_segments_to_srt(segments: list, srt_path: str) -> None:
    blocks = []
    for idx, seg in enumerate(segments, start=1):
        blocks.append(
            f"{idx}\n{format_srt_timestamp(seg['start'])} --> {format_srt_timestamp(seg['end'])}\n{seg['text']}\n"
        )
    Path(srt_path).write_text("\n".join(blocks), encoding="utf-8")


# ================= 3. 素材、样式与返工调参组装 =================
def collect_visual_assets(assets_arg: str) -> tuple:
    """Resolve --assets into (bg_path_or_none, bg_clip_pool_list)."""
    if not assets_arg:
        raise ValueError("缺少 --assets 背景素材路径")
    p = Path(assets_arg).resolve()
    if not p.exists():
        raise FileNotFoundError(f"素材路径不存在: {p}")
    if p.is_file():
        return str(p), []
    files = sorted(
        str(child.resolve())
        for child in p.rglob("*")
        if child.is_file() and child.suffix.lower() in VIDEO_IMAGE_EXTS
    )
    if not files:
        raise ValueError(f"素材目录中未找到可用视频或图片文件: {p}")
    if len(files) == 1:
        return files[0], []
    return None, files


def resolve_subtitle_file_input(sub_arg: str) -> tuple:
    """Return (srt_file_path_or_empty, txt_content_or_empty) from file or directory."""
    if not sub_arg:
        return "", ""
    p = Path(sub_arg).resolve()
    if not p.exists():
        return "", ""
    if p.is_dir():
        srts = sorted(child for child in p.rglob("*") if child.is_file() and child.suffix.lower() == ".srt")
        if srts:
            return str(srts[0]), ""
        txts = sorted(child for child in p.rglob("*") if child.is_file() and child.suffix.lower() in {".txt", ".md"})
        if txts:
            return "", txts[0].read_text(encoding="utf-8", errors="replace").strip()
        return "", ""
    if p.suffix.lower() == ".srt":
        return str(p), ""
    return "", p.read_text(encoding="utf-8", errors="replace").strip()


def coerce_override_value(raw: str):
    txt = str(raw).strip()
    low = txt.lower()
    if low in ("true", "yes", "on"):
        return True
    if low in ("false", "no", "off"):
        return False
    if re.fullmatch(r"-?\d+", txt):
        return int(txt)
    if re.fullmatch(r"-?\d+\.\d+", txt):
        return float(txt)
    return txt


def parse_extra_cli_overrides(extra_tokens: list) -> dict:
    overrides = {}
    i = 0
    while i < len(extra_tokens):
        tok = extra_tokens[i]
        if tok.startswith("--"):
            body = tok[2:]
            if "=" in body:
                k, v = body.split("=", 1)
                overrides[k.strip().replace("-", "_")] = coerce_override_value(v)
            else:
                key = body.strip().replace("-", "_")
                if i + 1 < len(extra_tokens) and not extra_tokens[i + 1].startswith("--"):
                    overrides[key] = coerce_override_value(extra_tokens[i + 1])
                    i += 1
                else:
                    overrides[key] = True
        i += 1
    return overrides


def build_task_payload(
    *,
    task_id: str,
    audio_path: str,
    assets_path: str,
    style_name: str,
    script_text: str,
    subtitle_file: str,
    output_path: str,
    whisper_device: str,
    whisper_compute: str,
    whisper_model: str,
    vcodec: str,
    preset: str,
    no_voice_duration: float,
    overrides: dict,
    work_dir: Path,
    skip_transcribe: bool = False,
    voice_provider: str = "",
    elevenlabs: bool = False,
    no_default_watermarks: bool = False,
) -> tuple:
    """Build VideoKit task.json dict + CLI extra flags."""
    bg_path, bg_pool = collect_visual_assets(assets_path)
    srt_file, sub_txt = resolve_subtitle_file_input(subtitle_file)
    effective_text = (script_text or "").strip() or sub_txt

    uses_elevenlabs = detect_elevenlabs_audio(
        audio_path=audio_path,
        voice_provider=voice_provider,
        elevenlabs_flag=elevenlabs,
        overrides=overrides,
    )
    opt_out_wm = bool(
        no_default_watermarks
        or overrides.pop("no_default_watermarks", False) in (True, "true", "1", 1, "yes")
    )
    for meta_key in ("elevenlabs", "voice_provider", "tts_provider", "audio_source", "voice_source", "audio_name", "audio_url"):
        overrides.pop(meta_key, None)

    has_audio = bool(audio_path and str(audio_path).strip() and os.path.isfile(audio_path))
    raw_style = (style_name or "").strip()
    force_scroll_static = False
    if raw_style.endswith(":fixed") or raw_style.endswith(":static"):
        raw_style = raw_style.rsplit(":", 1)[0].strip()
        force_scroll_static = True

    if not raw_style:
        if not has_audio:
            raw_style = "sc-24"
            force_scroll_static = True
        else:
            raw_style = "默认白字"

    is_scroll_preset = bool(re.match(r"^(sc|scroll|ov)-\d+$", raw_style, flags=re.IGNORECASE))
    eff_no_voice_dur = float(overrides.pop("no_voice_duration", no_voice_duration or 10.0) or 10.0)

    segments = []
    generated_srt = ""

    if srt_file:
        generated_srt = srt_file
    elif has_audio and not skip_transcribe:
        audio_dur = probe_media_duration(audio_path)
        asr = transcribe_with_faster_whisper(
            audio_path=audio_path,
            device=whisper_device,
            compute_type=whisper_compute,
            model_size=whisper_model,
            prompt_text=effective_text,
        )
        sys.stderr.write(
            f"[videokit_cli] Whisper 完成: model={asr['model']} device={asr['device_used']}/{asr['compute_used']} "
            f"words={len(asr['words'])}\n"
        )
        total_dur = audio_dur or asr.get("duration") or 0.0
        if effective_text:
            segments = align_script_to_words(effective_text, asr["words"], total_dur)
        else:
            segments = asr["segments"]
        if segments:
            out_srt = work_dir / "aligned_captions.srt"
            write_segments_to_srt(segments, str(out_srt))
            generated_srt = str(out_srt)
    elif not has_audio and effective_text:
        # Unvoiced quote card ("小话"): single full-duration segment if using T-subtitle,
        # or scroll_text fixed card if using sc-* / ov-* scroll preset.
        if not is_scroll_preset:
            segments = [{
                "start": 0.0,
                "end": round(max(1.0, eff_no_voice_dur), 3),
                "text": effective_text,
            }]

    task = {
        "id": task_id,
        "width": int(overrides.pop("width", 1080)),
        "height": int(overrides.pop("height", 1920)),
        "fps": int(overrides.pop("fps", 30)),
        "quality": str(overrides.pop("quality", "medium")),
        "preset": raw_style,
        "output": str(Path(output_path).resolve()),
    }
    if uses_elevenlabs:
        task["voiceProvider"] = "elevenlabs"
        task["elevenlabs"] = True
    if opt_out_wm:
        task["noDefaultWatermarks"] = True
        task["watermarks"] = []
    else:
        task["watermarks"] = build_ai_deploy_watermarks(
            uses_elevenlabs=uses_elevenlabs,
            no_default_watermarks=False,
        )
    if bg_path:
        task["bgPath"] = bg_path
    if bg_pool:
        task["bgClipPool"] = bg_pool
    if has_audio:
        task["audioPath"] = str(Path(audio_path).resolve())
    else:
        task["noVoiceDuration"] = eff_no_voice_dur
        if "duration" in overrides:
            task["duration"] = float(overrides.pop("duration"))

    if "bgm" in overrides and overrides["bgm"]:
        task["bgmPath"] = str(Path(str(overrides.pop("bgm"))).resolve())
    if "intro" in overrides and overrides["intro"]:
        task["intro"] = str(overrides.pop("intro"))

    for vol_alias, target_key in (
        ("voice_volume", "voiceVolume"),
        ("bg_volume", "bgVolume"),
        ("bgm_volume", "bgmVolume"),
        ("duration", "duration"),
    ):
        if vol_alias in overrides:
            task[target_key] = float(overrides.pop(vol_alias))

    if segments:
        task["segments"] = segments
    elif generated_srt:
        task["srtPath"] = generated_srt

    if effective_text:
        task["scroll_text"] = effective_text

    # Map common rework override keys cleanly onto subtitle & scroll overlay
    sub_overrides = {}
    scroll_overrides = {}
    if force_scroll_static or (not has_audio and is_scroll_preset):
        scroll_overrides["scroll_static"] = True

    key_map_sub = {
        "font_size": "fontsize",
        "fontsize": "fontsize",
        "font_family": "font_family",
        "font": "font_family",
        "y": "pos_y",
        "pos_y": "pos_y",
        "x": "pos_x",
        "pos_x": "pos_x",
        "color": "color_text",
        "color_text": "color_text",
        "high_color": "color_high",
        "color_high": "color_high",
        "stroke_color": "color_outline",
        "stroke_width": "outline",
        "uppercase": "uppercase",
    }
    key_map_scroll = {
        "font_size": "fontsize",
        "fontsize": "fontsize",
        "font_family": "font_family",
        "font": "font_family",
        "y": "scroll_offset_y",
        "scroll_offset_y": "scroll_offset_y",
        "x": "scroll_offset_x",
        "scroll_offset_x": "scroll_offset_x",
        "color": "color",
        "high_color": "scroll_tw_active_color",
        "color_high": "scroll_tw_active_color",
        "stroke_color": "stroke_color",
        "stroke_width": "stroke_width",
        "scroll_static": "scroll_static",
        "fixed_display": "scroll_static",
    }

    for k, v in list(overrides.items()):
        if is_scroll_preset and re.match(r"^sc-\d+$|^scroll-\d+$", raw_style, flags=re.IGNORECASE):
            target_k = key_map_scroll.get(k, k)
            scroll_overrides[target_k] = v
        else:
            if k in ("scroll_static", "fixed_display"):
                scroll_overrides["scroll_static"] = bool(v)
            else:
                target_k = key_map_sub.get(k, k)
                sub_overrides[target_k] = v

    if sub_overrides:
        task["subtitle"] = sub_overrides
    if scroll_overrides and re.match(r"^(sc|scroll)-\d+$", raw_style, flags=re.IGNORECASE):
        task.pop("preset", None)
        task["overlays"] = [{
            "type": "scroll",
            "preset": raw_style,
            "content": effective_text,
            **scroll_overrides,
        }]

    resolved_vcodec = (vcodec or "auto").strip()
    resolved_preset = (preset or "").strip()
    return task, resolved_vcodec, resolved_preset


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="VideoKit Cloud/Headless CLI Bridge (GPU/CPU Auto-Adapt)")
    parser.add_argument("--detect-hardware-json", action="store_true", help="Output detected GPU/CPU hardware JSON and exit")
    parser.add_argument("--plugin-status-json", action="store_true", help="Output local faster-whisper installation & GPU/CPU status JSON")
    parser.add_argument("--preload-model", default="", help="Pre-download/verify specified faster-whisper model and emit JSON")
    parser.add_argument("--transcribe-json", action="store_true", help="Run faster-whisper on --audio and emit JSON to stdout")
    parser.add_argument("--audio", default="", help="Voiceover audio file path (omit for no-voice quote cards)")
    parser.add_argument("--assets", default="", help="Background video/image file or multi-clip folder")
    parser.add_argument("--style", default="", help="VideoKit preset ID or name (e.g. sc-24, sub-365, 默认白字)")
    parser.add_argument("--text", default="", help="Ground-truth caption/quote script text")
    parser.add_argument("--subtitle-file", default="", help="Optional existing .srt/.txt file or folder")
    parser.add_argument("--output", "-o", default="", help="Target output MP4 path")
    parser.add_argument("--whisper-device", default="auto", help="auto | cuda | cpu")
    parser.add_argument("--whisper-compute", default="auto", help="auto | float16 | int8")
    parser.add_argument("--whisper-model", default="", help="Whisper model size (default: medium on GPU, small on CPU)")
    parser.add_argument("--language", default="", help="Optional ISO language hint for Whisper")
    parser.add_argument("--vcodec", default="auto", help="auto | h264_nvenc | libx264")
    parser.add_argument("--preset", default="", help="FFmpeg preset (e.g. p4 for NVENC, veryfast for libx264)")
    parser.add_argument("--no-voice-duration", type=float, default=10.0, help="Playback duration (s) when --audio is empty")
    parser.add_argument("--voice-provider", default="", help="Voice provider hint (e.g. 'elevenlabs' auto-adds elevenlabs.io watermark)")
    parser.add_argument("--elevenlabs", action="store_true", help="Mark audio as ElevenLabs voice to auto-add bottom-left 'elevenlabs.io' attribution")
    parser.add_argument("--no-default-watermarks", action="store_true", help="Disable default AI deployment watermarks (AI-Generated + videokit + elevenlabs.io)")
    parser.add_argument("--engine", default="", help="Optional CLI engine override: auto | ass | wysiwyg")
    parser.add_argument("--dry-run", action="store_true", help="Validate generated VideoKit task without encoding MP4")
    parser.add_argument("--skip-transcribe", action="store_true", help="Skip Whisper transcription (for dry-run/testing)")

    args, extra_tokens = parser.parse_known_args(argv)

    if args.detect_hardware_json:
        print(json.dumps(detect_hardware(), ensure_ascii=False))
        return 0

    if args.plugin_status_json:
        register_plugin_cuda_dll_dirs()
        hw = detect_hardware()
        fw_ver = ""
        ct2_ver = ""
        installed = False
        try:
            import faster_whisper  # type: ignore
            fw_ver = getattr(faster_whisper, "__version__", "installed")
            installed = True
        except Exception:
            installed = False
        try:
            import ctranslate2  # type: ignore
            ct2_ver = getattr(ctranslate2, "__version__", "")
        except Exception:
            pass
        print(json.dumps({
            **hw,
            "installed": installed,
            "faster_whisper_version": fw_ver,
            "ctranslate2_version": ct2_ver,
        }, ensure_ascii=False))
        return 0

    if args.preload_model:
        register_plugin_cuda_dll_dirs()
        from faster_whisper import WhisperModel  # type: ignore
        hw = detect_hardware()
        dev = hw["whisper_device"]
        comp = hw["whisper_compute"]
        models_root = os.environ.get("VIDEOKIT_WHISPER_MODELS_DIR", "").strip() or None
        if models_root:
            os.makedirs(models_root, exist_ok=True)
        mdl = args.preload_model.strip()
        if mdl == "auto":
            mdl = "medium" if dev == "cuda" else "small"
        try:
            WhisperModel(mdl, device=dev, compute_type=comp, **({"download_root": models_root} if models_root else {}))
        except Exception:
            dev, comp = "cpu", "int8"
            WhisperModel(mdl, device=dev, compute_type=comp, **({"download_root": models_root} if models_root else {}))
        print(json.dumps({"ok": True, "model": mdl, "device_used": dev, "compute_used": comp}, ensure_ascii=False))
        return 0

    if args.transcribe_json:
        if not args.audio or not os.path.isfile(args.audio):
            sys.stderr.write(json.dumps({"error": "Missing or invalid --audio path"}, ensure_ascii=False) + "\n")
            return 2
        res = transcribe_with_faster_whisper(
            audio_path=args.audio,
            device=args.whisper_device,
            compute_type=args.whisper_compute,
            model_size=args.whisper_model,
            language=args.language,
            prompt_text=args.text,
        )
        print(json.dumps(res, ensure_ascii=False))
        return 0

    if not args.assets:
        parser.error("必须提供 --assets 背景素材文件或文件夹")
    if not args.output:
        parser.error("必须提供 --output 输出 MP4 路径")
    if not NODE_CLI_PATH.is_file():
        raise FileNotFoundError(f"未找到 VideoKit Node CLI: {NODE_CLI_PATH}")

    overrides = parse_extra_cli_overrides(extra_tokens)
    node_bin = os.environ.get("NODE_BIN", "node")

    temp_work_dir = Path(tempfile.mkdtemp(prefix="vk_py_cli_"))
    try:
        task_id = Path(args.output).stem or "cloud_task"
        task_payload, resolved_vcodec, resolved_preset = build_task_payload(
            task_id=task_id,
            audio_path=args.audio,
            assets_path=args.assets,
            style_name=args.style,
            script_text=args.text,
            subtitle_file=args.subtitle_file,
            output_path=args.output,
            whisper_device=args.whisper_device,
            whisper_compute=args.whisper_compute,
            whisper_model=args.whisper_model,
            vcodec=args.vcodec,
            preset=args.preset,
            no_voice_duration=args.no_voice_duration,
            overrides=overrides,
            work_dir=temp_work_dir,
            skip_transcribe=bool(args.skip_transcribe),
            voice_provider=args.voice_provider,
            elevenlabs=bool(args.elevenlabs),
            no_default_watermarks=bool(args.no_default_watermarks),
        )
        wm_labels = [
            f"{w.get('text')} ({w.get('position')})"
            for w in (task_payload.get("watermarks") or [])
            if w.get("enabled", True) and w.get("text")
        ]
        if wm_labels:
            extra_tip = "" if task_payload.get("elevenlabs") else "（若为 ElevenLabs 声音可加 --elevenlabs 自动附带 elevenlabs.io）"
            sys.stderr.write(f"[videokit_cli] 🏷️ AI部署默认署名: {' | '.join(wm_labels)} {extra_tip}\n")
        task_json_path = temp_work_dir / "task.json"
        task_json_path.write_text(json.dumps(task_payload, ensure_ascii=False, indent=2), encoding="utf-8")

        node_cmd = [
            node_bin,
            str(NODE_CLI_PATH),
            "reels",
            "--task", str(task_json_path),
            "--output", str(Path(args.output).resolve()),
            "--overwrite",
            "--vcodec", resolved_vcodec,
        ]
        if task_payload.get("elevenlabs"):
            node_cmd.append("--elevenlabs")
        if task_payload.get("noDefaultWatermarks"):
            node_cmd.append("--no-default-watermarks")
        if resolved_preset:
            node_cmd.extend(["--preset", resolved_preset])
        if args.engine:
            node_cmd.extend(["--engine", args.engine])
        if args.dry_run:
            node_cmd.append("--dry-run")

        proc = subprocess.run(node_cmd, cwd=str(ROOT_DIR))
        return int(proc.returncode)
    finally:
        shutil.rmtree(temp_work_dir, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
