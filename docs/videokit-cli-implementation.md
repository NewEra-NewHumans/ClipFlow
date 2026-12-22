# VideoKit Headless CLI (`videokit-cli`) 实现说明与云端使用指南

本文档说明 `videokit-cli` 无界面命令行工具、双引擎渲染机制（WYSIWYG Canvas vs ASS 字幕）、覆层与滚动字幕 JSON Schema、预设清单、跨机工程打包/批处理、码率控制、Linux 云端无头 Electron 部署及诊断工具。

---

## 1. 交付物清单

| 交付项 | 路径 | 说明 |
|---|---|---|
| Headless CLI 主程序 | `bin/videokit-cli.cjs` | Node.js CLI 调度、参数校验、ASS/WYSIWYG 双引擎、`doctor` 诊断与 `project-batch` 批量引擎 |
| Linux/macOS 可执行入口 | `bin/videokit-cli` | POSIX `#!/usr/bin/env node` 入口脚本 |
| Windows 可执行入口 | `bin/videokit-cli.cmd` | Windows 命令行包装脚本 |
| Electron 无头 WYSIWYG Worker | `electron/main.js` (`--headless-wysiwyg-worker`) | 调用真实 Chromium Canvas (`src/reels-wysiwyg-export.js`) 与桌面端效果 1:1 一致 |
| ASS 字幕无头渲染适配 | `src/reels-subtitle-processor.js` | 纯 JS 字宽测量回退、缩放坐标、`credit` 水印与逐词卡拉 OK |
| 跨机工程打包与批处理 | `electron/services/projectPackager.js`、`electron/services/projectBatch.js` | 打包附带相对路径映射 `portableRelativePaths`，批处理支持跨系统自动重定位与缺失清单校验 |
| 内置离线字体 | `resources/fonts/Anton-Regular.ttf`、`assets/fonts/` | 内置 `Anton`、`Arimo` 等字体并通过 `libass` `fontsdir` 离线加载 |
| 示例任务包 | `examples/cli-demo/` | 含 `task-0001.json`、`task-0002-srt.json`、`task-0003-overlays.json`、`batch-demo.json` 等 |
| 自动化验收测试 | `tests/videokit-cli.test.js`、`tests/cli-hardening.test.js`、`tests/project-batch-cli.test.js` | 覆盖 CLI 基础/WYSIWYG/preset/跨机工程批处理/码率/水印等回归测试 |

---

## 2. 命令用法与参数

### 2.1 子命令

```bash
# 1. 环境自检（检查 ffmpeg/ffprobe、NVENC GPU、Electron WYSIWYG 运行时、Xvfb 与预设数量）
videokit-cli doctor

# 2. 列出全部内置预设 ID 与实时数量
videokit-cli presets

# 3. 单条任务合成
videokit-cli reels --task <task.json> [--output <out.mp4>]

# 4. 批量任务合成（支持目录或批量清单 JSON）
videokit-cli reels --batch <tasks-dir-or-manifest.json> [--output-dir <dir>]

# 5. 干跑校验（检查 JSON Schema、素材文件、字体、字幕时间戳、FFmpeg 可用性）
videokit-cli validate --task <task.json>

# 6. 工程母版 + 批量表格一键生产（支持云端链接/本地工程）
videokit-cli table-init --project <project.json|url> [--dir <materials>] [--out batch.csv]
videokit-cli project-batch --project <project.json|url> [--table <batch.csv> | --dir <materials>] [--output-dir <dir>] [--render]

# 7. 云端拉取 / 配音 / 自更新
videokit-cli cloud-pull --url <hub-or-drive-url> [--out-dir ./cloud_projects] [--download-all]
videokit-cli tts --task <tts-task.json> [--config ~/.config/videokit/config.json]
videokit-cli update [--check] [--beta] [--stash] [--json]
```

### 2.2 常用选项

| 参数 | 说明 |
|---|---|
| `--task <file>` | 单任务 JSON 配置文件路径 |
| `--batch <dir-or-file>` | 批量任务目录或批量清单 JSON 文件 |
| `--output, -o <file>` | 单任务输出 MP4 路径（覆盖任务 JSON 内的 `output`） |
| `--output-dir <dir>` | 批量输出目录（默认 `./out`，自动创建） |
| `--config <file>` | 全局配置文件路径（默认 `~/.config/videokit/config.json`） |
| `--engine <auto\|ass\|wysiwyg>` | 渲染引擎（默认 `auto`：含覆层/滚动/开场/Canvas动画时自动路由 `wysiwyg`） |
| `--allow-ass-fallback` | 显式允许在缺少 Electron WYSIWYG 运行时时降级为 ASS 引擎，并在 `stderr` 输出丢失特性警告；**默认不开启**（缺 Electron 将直接报错失败，防止整批静默丢覆层） |
| `--quality <high\|medium\|low>` | 渲染画质预设（默认 `medium` -> `CRF 18`；`high` -> `15`；`low` -> `23`） |
| `--crf <10..38>` | 显式覆盖 H.264/NVENC CRF/CQ 值（例如 `--crf 24` 可显著减小文件体积，适合批量回传） |
| `--video-bitrate <rate>` | 指定目标视频码率（如 `2500k`、`3M`），设置后切换为限峰 VBR 码率控制并覆盖 CRF |
| `--audio-bitrate <rate>` | 指定 AAC 音频码率（默认 `192k`，可设为 `128k` / `96k` 压缩体积） |
| `--vcodec <auto\|h264_nvenc\|libx264>` | 视频编码器；`auto` 优先探测 NVENC，不可用时回退 `libx264` |
| `--preset <name>` | 编码预设（如 NVENC `p4` 或 x264 `veryfast` / `medium`） |
| `--use-gpu / --no-gpu` | 启用或禁用 GPU 硬件编码探测 |
| `--intro <presetId\|none>` | 覆盖开场动效预设 ID（如 `xmas_ae_001_bethlehem_vortex`、`cardinal_snow_pine`）或 `'none'` |
| `--voice-provider <name>` / `--elevenlabs` | 指定配音来源，使用 ElevenLabs 时自动附加左下角 `elevenlabs.io` 署名 |
| `--default-watermarks` | 强制追加默认 AI 角标署名（即使在 `project-batch` 套工程模式下也追加） |
| `--no-default-watermarks` | 显式关闭默认 AI 角标署名 |
| `--strict-paths` | 套工程时只要母版任何附属路径（含 BGM/SRT/贴纸）在当前机器找不到即立刻报错退出 |
| `--dry-run` | 仅做完整校验并向 `stderr` 打印 `ffmpeg` 命令，不实际渲染 |
| `--overwrite` / `--skip-existing` | 覆盖已存在输出 / 跳过已存在且非空文件（断点续跑） |
| `--fail-fast` / `--jobs <N>` / `--timeout <sec>` | 遇错即停 / 批量并发数（默认 `1`）/ 单任务超时秒数（默认 `600`） |
| `--quiet, -q` / `--keep-temp` | 仅输出最终 JSON / 保留 `.ass` 与临时工作目录排查问题 |

### 2.3 退出码与结果 JSON 契约

- `0`：全部成功。`stdout` 最后一行为单行 JSON，明确报告真实执行引擎：
  ```json
  {
    "status": "ok",
    "engine": "wysiwyg",
    "requested_engine": "wysiwyg",
    "actual_engine": "wysiwyg",
    "output": "/abs/path/0001.mp4",
    "duration": 28.5,
    "width": 1080,
    "height": 1920
  }
  ```
  > 若显式开启了 `--allow-ass-fallback` 且发生降级，JSON 会如实返回 `"engine":"ass"`, `"requested_engine":"wysiwyg"`, `"actual_engine":"ass"`, `"fallback_from":"wysiwyg"`, `"fallback_reason":"..."`, `"dropped_features":[...]`，绝不冒充 `"engine":"wysiwyg"`。
- `1`：通用运行时错误（如输出文件已存在且未传 `--overwrite`、批量任务存在部分失败）
- `2`：参数错误或任务 JSON 校验失败（`INVALID_ARGS`、`INVALID_JSON`、`INVALID_DIMENSIONS`、`INVALID_FPS`、`PATH_TRAVERSAL`、`ENGINE_UNSUPPORTED`、`PRESET_NOT_FOUND` 等）
- `3`：素材文件不存在、字体不存在、`ffmpeg`/`ffprobe` 缺失，或缺少 Electron WYSIWYG 运行时（`WYSIWYG_UNAVAILABLE`）
- `4`：`ffmpeg` 渲染失败、WYSIWYG 渲染崩溃（`WYSIWYG_RENDER_FAILED`）或渲染超时（`RENDER_TIMEOUT`）
- `5`：API Key 缺失（`API_KEY_MISSING`）

---

## 3. WYSIWYG 与 ASS 引擎差异对照表

| 特性维度 | WYSIWYG (`electron` headless Canvas) | ASS 回退 (`ffmpeg + libass`, 需 `--allow-ass-fallback`) |
|---|---|---|
| 滚动字幕卡片（309 款 `sc-01..sc-309`） | 完整支持（背景卡片、滚动时间线、混合字体、渐隐/高亮） | **不支持**（ASS 无法渲染 Canvas 滚动卡片，会丢失） |
| 文本卡 / 贴纸 / 节日边框 (`textcard` / `sticker` / `decor`) | 完整支持（圆角边框、图标、混色模式） | **不支持**（会丢失，回退时在 `dropped_features` 列出） |
| 325 款开场动效 (`intro_countdown` / `xmas_ae_*`) | 完整支持（含开场音效与粒子/3D 动效） | **不支持画面动效**（仅保留语音 `adelay` 时移与开场混音，画面丢弃） |
| 逐字卡拉 OK / 字号 / 颜色 / `uppercase` | 完整支持（含渐变字、动态背景盒、粒子/发光） | 支持基础颜色（渐变自动取首色 `text_gradient_c1` / `high_gradient_c1`）、粗体、`uppercase`、位置与基础卡拉OK `\kf`；动态盒/粒子不支持 |
| 渲染环境依赖 | 需要本地或容器内具备 Electron（Chromium）二进制；无屏幕 Linux 推荐搭配 `xvfb` 或自动 `--ozone-platform=headless` | 仅依赖 `ffmpeg` (`libass`)，零桌面依赖 |
| 典型 28.5s 成片体积 | 默认 `CRF 18 + 192k AAC` 约 ~15-18MB；推荐加 `--crf 24 --audio-bitrate 128k` 降至 ~8-11MB | 默认 `CRF 18` 约 ~10-14MB；加 `--crf 24 --audio-bitrate 128k` 更小 |

---

## 4. 实时预设规模一览（可通过 `videokit-cli presets` 获取完整 ID 映射）

经 `videokit-cli presets` 实测汇总：

- **T 字幕样式预设（`subtitle_presets`）**：**490** 款（如 `sub-01` ~ `sub-*`、`se-*`、`逐字放大` 等）
- **滚动字幕样式预设（`scroll_presets`）**：**309** 款（`sc-01` ~ `sc-309`）
- **组合覆层 / 边框预设（`overlay_presets`）**：**97** 款（`ov-01` ~ `ov-*`、`scroll-*` 等）
- **开场动效预设（`intro_presets`）**：**325** 款（含经典/圣诞节日/2027 跨年/`xmas_ae_001`~`xmas_ae_100` AE 高级圣诞开场等，Node CLI 与浏览器端完全对齐）

---

## 5. 任务 JSON 覆层与滚动字幕参数规范

### 5.1 关键顶层字段与 `overlays` 数组 Schema

| 字段 | 类型 | 说明 |
|---|---|---|
| `scroll_preset` / `overlay_group_preset` | `string` | 顶层引用滚动预设或组合覆层预设 ID（如 `"sc-01"`、`"ov-15"`） |
| `scroll_title` / `scroll_text` | `string` | 为 `scroll` 覆层自动填充顶部标题与滚动正文（未填 `scroll_text` 时自动汇总 `segments` 文本） |
| `intro` / `intro_preset` | `string` | 开场动效预设 ID（如 `"xmas_ae_001_bethlehem_vortex"`、`"cardinal_snow_pine"` 或 `"none"`） |
| `crf` | `number` | 可选，`10..38` 覆盖默认 CRF（如 `24`） |
| `videoBitrate` / `audioBitrate` | `string` | 可选，如 `"3M"` / `"128k"` |
| `overlays` | `array` | 显式覆层列表，支持以下 `type`：`scroll`、`textcard`、`sticker`、`holiday_sticker`、`decor`、`intro_countdown` |

常用 `overlays[]` 元素字段：

- **通用字段**：`id`, `type`, `start` (秒), `end` (秒，滚动可选 `scroll_end_auto: true`), `disabled` (bool), `x`, `y`, `w`, `h`, `opacity`
- **`type: "scroll"`**：`preset` (`"sc-01"`..`"sc-309"`), `scroll_title`, `content`, `font_family`, `fontsize`, `color`, `highlight_color`, `bg_color`, `bg_opacity`
- **`type: "textcard"`**：`title`, `body`, `footer`, `font_family`, `bg_color`, `border_color`
- **`type: "sticker"` / `"decor"`**：`image_path` (本地 PNG/WebP 路径，支持跨机相对路径或 basename 重定位)
- **`type: "intro_countdown"`**：`intro_style` (325 款开场 ID 之一), `intro_delay_body` (bool，默认 `true`，控制正文/语音延后至开场结束播放)

### 5.2 完整覆层/滚动任务 JSON 示例（可直接复用，亦见 `examples/cli-demo/task-0003-overlays.json`）

```json
{
  "id": "demo-overlay-scroll-01",
  "engine": "wysiwyg",
  "width": 1080,
  "height": 1920,
  "fps": 30,
  "quality": "medium",
  "crf": 23,
  "audioBitrate": "128k",
  "bgPath": "./heaven-0001.png",
  "audioPath": "./0001.mp3",
  "srtPath": "./0001.srt",
  "intro_preset": "cardinal_snow_pine",
  "show_subtitle": false,
  "scroll_title": "MORNING PRAYER",
  "scroll_text": "Be still and know that Peace dwells within you.\nWalk in grace today and let gratitude lead.",
  "overlays": [
    {
      "id": "ov_scroll_main",
      "type": "scroll",
      "preset": "sc-01",
      "scroll_title": "MORNING PRAYER",
      "content": "Be still and know that Peace dwells within you.\nWalk in grace today and let gratitude lead.",
      "font_family": "Arimo",
      "scroll_end_auto": true
    },
    {
      "id": "ov_card_header",
      "type": "textcard",
      "title": "Daily Verse",
      "body": "Peace be with you.",
      "footer": "Amen.",
      "x": 60,
      "y": 140,
      "w": 960,
      "h": 260,
      "start": 0,
      "end": 12
    }
  ]
}
```

---

## 6. 云端 Linux 安装 Electron 无头引擎说明

> `package.json` 中的 `electron` 因桌面端 `electron-builder` 打包规范留在 `devDependencies`。云端纯跑 `npm install --omit=dev` 不会安装 Electron，因此 `videokit-cli` 默认仅带 FFmpeg/ASS 能力。若需云端跑满 WYSIWYG（滚动/覆层/开场），只需安装 Electron 与 Chromium 系统依赖：

```bash
# 1. Debian / Ubuntu 安装 Chromium/Electron 运行所需系统库与 Xvfb 虚拟屏幕
sudo apt-get update && sudo apt-get install -y \
  ffmpeg xvfb fonts-noto-core fonts-noto-cjk \
  libgtk-3-0 libnss3 libnspr4 libatk1.0-0 libatk-bridge2.0-0 \
  libcups2 libdrm2 libxkbcommon0 libxcomposite1 libxdamage1 \
  libxfixes3 libxrandr2 libgbm1 libasound2t64 || sudo apt-get install -y libasound2

# 2. 在 videokit 项目目录补装 Electron（二选一）：
npm install --include=dev          # 完整安装 devDependencies（含 Electron 33）
# 或者仅单独安装 Electron 二进制而不改 lockfile：
npm install electron@^33.4.11 --no-save

# 3. 如有现成 Electron 可执行文件，也可通过环境变量指定：
export VIDEOKIT_ELECTRON_PATH=/path/to/electron

# 4. 运行环境自检，确认 wysiwyg_ready 为 true：
videokit-cli doctor
```

> **若临时只用 ASS（无 Electron 仅字幕压制）**：可在命令中显式加 `--allow-ass-fallback`（或 `--engine ass`），CLI 会在 `stderr` 明确警告被丢弃的覆层/滚动特性并在 JSON 标注 `"actual_engine": "ass"`。

---

## 7. 水印规范与跨机工程路径规则

### 7.1 透明水印规则

- **独立 AI 制片任务**（无 `fromProject` 且未显式指定 `watermarks`）：自动附加默认角标（右上 `AI-Generated (Audio & Visuals)`、右下 `videokit`，识别 ElevenLabs 配音自动附加左下 `elevenlabs.io`）；传 `--no-default-watermarks` 或 `"watermarks": []` 可关闭。
- **`project-batch` 套工程模式 / 显式自定义 `watermarks`**：**严格只保留工程自身水印配置**（若工程无水印则不额外注入；若工程自带自定义署名则不重复叠 `videokit` 占角标）。仅当显式传入 `--default-watermarks` 时才补加默认 AI 署名。

### 7.2 跨机相对路径与缺失素材检查

- **工程打包（`projectPackager.js`）**：同步写入 `portableRelativePaths`（如 `背景素材/clip.mp4`、`覆层素材/logo.png`）及清单 `工程清单.json`。
- **工程批处理（`projectBatch.js`）**：
  1. 兼容 Windows 绝对路径在 Linux 上按 basename 自动重定位搜索（工程目录、`背景素材`/`人声音频`/`背景音乐`/`字幕`/`覆层素材` 及 `--dir` 下的常见子目录）。
  2. 不再把已失效的 Windows 旧路径静默带入任务 JSON。
  3. 表格显式指定了不存在路径、母版主视频缺失无法重定位，或传入 `--strict-paths` 时，立即抛错并列出完整**逐行缺失素材清单**。

```bash
# 推荐：云端一键拉取、自动建表、试跑并按省体积码率真渲染 WYSIWYG 成片
videokit-cli doctor
videokit-cli table-init --project ./daily_project.json --dir ./my_materials --out ./batch.csv
videokit-cli project-batch \
  --project ./daily_project.json \
  --table ./batch.csv \
  --dir ./my_materials \
  --fallback-font Arimo \
  --engine wysiwyg \
  --crf 24 \
  --audio-bitrate 128k \
  --jobs 2 \
  --skip-existing \
  --render
```
