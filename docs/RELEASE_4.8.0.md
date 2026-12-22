# VideoKit 4.8.0（正式版）

## 4.8.0 正式版核心更新汇总（自 4.7.26 正式版以来的全部稳定成果 + 安全加固）

### 1. 🔒 全链路安全审计与无破坏性加固
- **下载令牌与 CORS 安全修复**：修复 `backend/server.py` 远程渲染下载接口省略 `?token=` 即可绕过令牌校验的缺陷，改用 `hmac.compare_digest` 强制校验；收紧非认证模式下的默认 CORS（仅放行本机环回来源 / 显式配置来源），禁止未鉴权跨域读取。
- **敏感凭证与本地媒体防护**：`local-media://` 协议、`bin/videokit-web-server.cjs`（媒体/RPC 文件读写与上传）及 `backend/server.py` 下载路由统一封禁 `ai_agent_settings.json`、`cloud_hub_settings.json`、`ai_director_memory.json`、`agent_memory_v2.json`、`gladia_keys.json`、`gemini_keys.json`、`elevenlabs_settings.json`、`transcription_providers.json` 与 `.env*`，并校验 `realpathSync` 防软链接绕过；打包 `extraResources` 与 `.gitignore` 同步补全排除规则。
- **API 密钥请求头化**：Gemini 请求密钥从 URL 查询参数迁入 `x-goog-api-key` 请求头，避免异常日志泄漏完整 URL 与 Key；`cloud-hub` URL 校验强制阻断云平台元数据内网地址。
- **前端 DOM XSS 转义补全**：对工具输出目录、缩略图卡片路径、文件整理文件夹名、自定义链接、预设编辑器标题、背景文件名及错误详情完成 HTML 转义与 `dataset` 绑定改造。
- **纯 Node Web 服务稳定性改进**：`electron/apiRouter.js` 与 `electron/services/elevenlabsAuth.js` 安全惰性加载 `electron` 模块，无桌面依赖环境下亦可稳定启动 Web / CLI。

### 2. 🤖 本地优先隐私 AI Agent、统一侧边栏与智能体核心
- **本地优先零外传模式**：AI Agent 默认采用 `local_strict` 纯本地推理模式（Ollama / 本地规则引擎），不上传电脑目录路径或用户名信息；即使切换外部 API 也会对本机路径进行匿名代号脱敏。
- **统一 AI 侧边栏 + AI 导演 / Reels 助手 / CLI 联动**：合并统一入口并保留语音直接输入与参数辅助调控，内置本地 Skills、Memory 与本地质检闭环评估器。

### 3. 🎨 2026-2027 创意动态小图标、圣诞效果包与社交效果吸收
- 新增 2026-2027 跨年与圣诞主题故事动画小图标（含小兔子将 `6` 换成 `7`、小鹿撞亮圣诞树彩灯、日历翻页手绘动画等），支持全比例画布渲染与导出。
- 整合 100 款圣诞四季角标边框与 100 款圣诞 AE 高级开场效果，支持多套音频 × 多套素材智能配对规划与一键建表。

### 4. 🛠️ 云端 CLI 批量套工程、转码进度与转录高准确率兜底
- `--engine wysiwyg` 无桌面环境严格校验、相对路径跨机打包、`--crf` / `--video-bitrate` / `--audio-bitrate` 体积画质控制。
- 兼容转码实时进度条与未完成导出保护。
- 快速剪辑与批量 Reels 默认最高准确率转录、≥85% 静默通过免弹窗与自动重试冷却兜底。
