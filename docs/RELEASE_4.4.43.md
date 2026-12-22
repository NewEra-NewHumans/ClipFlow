# VideoKit 4.7.31-beta (测试版)

## 本次 4.7.31-beta 测试版核心更新

### 1. 🎄 新增 100 款「圣诞 AE 高级开场效果」与智能多标签配对建表
- 新增 `100` 款圣诞主题 AE 高级开场效果预设（`src/reels-xmas-ae-intros.js`），支持 9:16 / 16:9 / 1:1 自适应渲染。
- 开发者填表建页与 AI 智能规划支持按音视频组数（如 3 套音频配 4/5 套素材）自动匹配文案并一键创建多标签与对齐字幕（`src/reels-dev-batch-planner.js`）。

### 2. 🛠️ 云端 CLI 批量渲染 6 项可靠性加固
- `--engine wysiwyg` 在缺少 Electron 时默认严格拦截报错，禁止静默丢失覆层，并支持显式 `--allow-ass-fallback` 与 `videokit-cli doctor` 环境自检。
- 工程打包支持跨机可移植相对路径（`portableRelativePaths`），批量套工程自动重关联并校验缺失素材清单。
- 支持透明工程水印优先、`--default-watermarks`、`--crf` / `--video-bitrate` / `--audio-bitrate` 体积画质控制，补充 ASS 回退参数一致化、CLI 覆层文档与示例 JSON。

### 3. 🎞️ 预览兼容转码实时进度条与导出保护
- 新增 FFmpeg 兼容转码实时进度流，在顶部胶囊进度条与舞台左上角显示转码百分比，未转码完成时点击导出会提示保护状态。

### 4. 🎙️ 快速剪辑 & 批量 Reels 转录高准确率与自动化容错
- **默认最高准确率模型**：听译对齐默认启用 `high_accuracy`（优先 Groq `whisper-large-v3` 满血版 + 词汇提示 → Gladia Whisper → Deepgram → 本地离线兜底），并发对齐同步保护 Groq/Gladia 并发上限。
- **≥85% 静默通过免弹窗**：后端 `/subtitle/generate`、`/subtitle/generate-upload`、候选池模糊匹配、`_showMismatchDialog` 与三列文案核对统一按 **≥85%** 自动确认通过，不中断批量制作。
- **自动重试与冷却兜底**：快速剪辑（Gladia 轮询容错 / `autoEditByScript` 冷却串行兜底 / 清缓存）与批量 Reels（请求退避重试 + 批次结束冷却串行重连 + 一键重试失败行按钮）全面加固，大幅减少手动重复操作。

---

### 安装与升级说明（测试版通道）
- 已安装旧版的用户可在软件 **设置 ➔ 关于** 中开启 **「接收测试版更新」**（`beta` 通道）并点击 **「🔄 检查更新」** 自动获取并平滑升级（完整保留本地预设、账号配置与工程队列）。
