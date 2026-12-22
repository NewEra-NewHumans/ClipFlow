#!/usr/bin/env node
'use strict';

/**
 * VideoKit Standard MCP Server (bin/videokit-mcp-server.cjs)
 *
 * Exposes VideoKit's AI Prayer Director, 5-point QA Inspector, 20-grid Preview Contact Sheet,
 * Viral Sequel ("续贴") Fission, and GPU/CPU Batch Renderer over the standard
 * Model Context Protocol (MCP JSON-RPC 2.0 over stdio).
 *
 * Compatible with Antigravity, Claude Desktop, Cursor, Codex, OpenClaw, and n8n MCP clients.
 * Batches created via MCP automatically sync into VideoKit Desktop's Live Projects
 * ("🗂️ 工程项目 -> 🤖 AI助手交片待审") so users can inspect the 20-grid preview wall before or after export.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');

// Protect stdio JSON-RPC stream from any library console.log calls when launched as stdio server
if (require.main === module) {
    const writeErr = (...args) => {
        try {
            process.stderr.write(args.map(a => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ') + '\n');
        } catch (_) {}
    };
    console.log = writeErr;
    console.info = writeErr;
}

const settingsService = require('../electron/services/settings');
const sharedProfile = require('../electron/services/sharedProfile');

// Ensure standalone userData & temp paths are configured outside Electron
const defaultUserDataDir = process.env.VIDEOKIT_DATA_DIR
    || sharedProfile.getPrimarySharedProfileDir()
    || path.join(os.homedir(), '.videokit');
const defaultTempDir = path.join(os.tmpdir(), 'videokit-mcp-temp');
try {
    fs.mkdirSync(defaultUserDataDir, { recursive: true });
    fs.mkdirSync(defaultTempDir, { recursive: true });
    settingsService.configureExportPaths({
        userData: defaultUserDataDir,
        tempDir: defaultTempDir,
        systemDirs: [os.homedir(), os.tmpdir(), defaultUserDataDir],
    });
} catch (_) {}

const aiDirector = require('../electron/services/ai-director');
const templateService = require('../electron/services/templates');
const cliMod = require('./videokit-cli.cjs');

const MCP_PROTOCOL_VERSION = '2024-11-05';

const MCP_TOOLS = [
    {
        name: 'videokit_list_style_recipes',
        description: '列出 VideoKit 内置的 58 套北美爆款祷告视觉配方（含 34 套团队平铺祈祷模板库 Batch-Reels 同款 01~14 & 57~76、AE电影滚屏、祈祷画板长卷轴、固定小话祈祷卡、大字逐词T字幕五大视觉家族）、8 款北美牧师/福音朗读音色，以及 AI 设计代码提示词。',
        inputSchema: {
            type: 'object',
            properties: {},
        },
    },
    {
        name: 'videokit_list_team_templates',
        description: '检索并列出 34 套团队平铺祈祷模板库（Batch-Reels 同款 01 墨绿书卷 ~ 14 深蓝黄块、57 米黄墨字 ~ 76 星夜金字），支持按编号、中文名、版式类型（圆角包字/四方条/渐变/纯字/蒙版）或关键词搜索，返回可直接用于 create_prayer_batch / CLI 的 presetId (ov-63..ov-96)、alias (br-01..br-76) 与 recipeId。',
        inputSchema: {
            type: 'object',
            properties: {
                query: { type: 'string', description: '可选搜索词，如：墨绿书卷、红金、天空蓝、星夜金字、christmas、night' },
                styleKind: { type: 'string', enum: ['圆角包字', '四方条', '渐变', '纯字', '蒙版'], description: '可选：按排版风格筛选' },
                brNumber: { type: 'string', description: '可选：按原编号筛选，如 01、05、69、76' },
            },
        },
    },
    {
        name: 'videokit_import_template_code',
        description: '三合一模板导入工具：直接传入同事分享码（VK1:...）、AI 根据参考截图生成的 JSON 设计代码（支持带说明文字或 markdown 围栏）或 VideoKit 覆层预设 JSON，自动转换并注册进 VideoKit AI 成长样式库，返回新 recipeId 与可转发分享码，立刻可用于批量制作。',
        inputSchema: {
            type: 'object',
            properties: {
                code: { type: 'string', description: 'VK1:... 分享码、AI 设计代码 JSON、或 VideoKit 覆层预设 JSON 文本' },
            },
            required: ['code'],
        },
    },
    {
        name: 'videokit_scan_materials',
        description: '扫描本地素材文件夹（兼容 20 个单视频/图片 或 20 个多片段子文件夹），提取每套素材的时长、中心字幕区实测亮度（bright/medium/dark）、冷暖色调与情绪分类，供写祷告词与避撞色配样式使用。',
        inputSchema: {
            type: 'object',
            properties: {
                folderPath: { type: 'string', description: '素材文件夹绝对路径' },
                maxCount: { type: 'number', description: '最大扫描套数（默认 20）' },
            },
            required: ['folderPath'],
        },
    },
    {
        name: 'videokit_create_prayer_batch',
        description: '一键制作 N 套（如 20 套）不重样祷告视频工程：支持 AI 助手直接传入编写好的差异化 customPrayers，或调用内置多模态看图写词；自动按画面明暗分配不撞色样式、轮换北美音色合成配音、执行 5 项自动质检，并自动推送到桌面端 VideoKit「🗂️ 工程项目 -> 🤖 AI助手交片待审」供用户预览墙审片。【默认署名】自动附带右上角「AI-Generated (Audio & Visuals)」+ 右下角「videokit」；使用 ElevenLabs 声音时自动附带左下角「elevenlabs.io」。',
        inputSchema: {
            type: 'object',
            properties: {
                folderPath: { type: 'string', description: '素材目录绝对路径' },
                count: { type: 'number', description: '制作条数（默认 20）' },
                projectName: { type: 'string', description: '工程名称（将显示在桌面端待审列表中）' },
                theme: { type: 'string', description: '祷告主题方向（如：北美风雪平安家庭守护、夜间焦虑医治）' },
                layoutFamily: {
                    type: 'string',
                    enum: ['mixed', 'team_flat_prayer_card', 'ae_cinematic_scroll', 'prayer_board_scroll', 'fixed_quote_card', 'kinetic_t_subtitle'],
                    description: '版式家族：team_flat_prayer_card（34套团队平铺祈祷模板库 Batch-Reels同款）或 mixed 五大家族智能不重样混搭',
                },
                templateIds: {
                    type: 'array',
                    items: { type: 'string' },
                    description: '可选：精确指定要轮换使用的模板编号/名称/ID 数组，如 ["01", "05", "69"] 或 ["墨绿书卷", "红金"] 或 ["ov-63", "br-76"]',
                },
                voiceProvider: {
                    type: 'string',
                    enum: ['edge', 'elevenlabs', 'none'],
                    description: '配音引擎：edge（免Key微软北美多音色轮换）、elevenlabs、none（无声定长小话循环）',
                },
                aspectRatio: {
                    type: 'string',
                    enum: ['9:16', '16:9', '1:1', '4:5'],
                    description: '输出画幅比例：9:16 竖屏(1080x1920，默认)、16:9 横屏(1920x1080)、1:1 正方(1080x1080)、4:5 竖方(1080x1350)',
                },
                customPrayers: {
                    type: 'array',
                    description: '可选：由外部 AI 助手亲自编写的差异化祷告词数组，每项包含 title 与 body',
                    items: {
                        type: 'object',
                        properties: {
                            title: { type: 'string' },
                            body: { type: 'string' },
                        },
                        required: ['body'],
                    },
                },
            },
            required: ['folderPath'],
        },
    },
    {
        name: 'videokit_sequel_from_winner',
        description: '爆款续贴工具：传入一条历史爆款祷告文案（或 liveProjectId + taskIndex）与新素材目录，保留爆款句式节奏与视觉家族基因，自动裂变出 N 条不撞词的姊妹篇工程并推送至桌面端待审库。',
        inputSchema: {
            type: 'object',
            properties: {
                folderPath: { type: 'string', description: '新素材文件夹绝对路径' },
                count: { type: 'number', description: '续贴裂变条数（默认 5）' },
                seedText: { type: 'string', description: '历史爆款祷告正文（若未传 liveProjectId 则必填）' },
                seedTitle: { type: 'string', description: '历史爆款标题（可选）' },
                seedRecipeId: { type: 'string', description: '历史爆款样式配方 ID（可选，如 recipe-ae-01）' },
                liveProjectId: { type: 'string', description: '可选：直接从本地工程库某个工程提取爆款任务' },
                taskIndex: { type: 'number', description: '从 liveProjectId 提取第几条任务作为母版（0 起算，默认 0）' },
                sequelStyleStrategy: {
                    type: 'string',
                    enum: ['family_variants', 'keep_winner'],
                    description: '样式策略：family_variants（同家族不同配色变体，推荐）或 keep_winner（完全同款）',
                },
                voiceProvider: { type: 'string', enum: ['edge', 'elevenlabs', 'none'] },
                aspectRatio: { type: 'string', enum: ['9:16', '16:9', '1:1', '4:5'], description: '输出画幅比例（默认 9:16，支持 16:9 / 1:1 / 4:5）' },
                projectName: { type: 'string' },
            },
            required: ['folderPath'],
        },
    },
    {
        name: 'videokit_qa_and_preview_sheet',
        description: '对指定待审工程（liveProjectId）执行 5 项自动质检与防撞色自愈，生成多宫格预览总览大图（contact_sheet.jpg）以及可回填 Google Sheets 的 CSV/JSON 清单。',
        inputSchema: {
            type: 'object',
            properties: {
                liveProjectId: { type: 'string', description: '工程 ID（由 create_prayer_batch 或 sequel_from_winner 返回）' },
                outputDir: { type: 'string', description: '总览图与回填表 CSV 输出目录' },
            },
            required: ['liveProjectId'],
        },
    },
    {
        name: 'videokit_render_batch',
        description: '将审核通过的工程（liveProjectId）按工程自身画幅（9:16 1080x1920 / 16:9 1920x1080 / 1:1 1080x1080 / 4:5 1080x1350）批量渲染导出为 MP4 成片（自动识别 NVIDIA GPU h264_nvenc 或 CPU 加速），并输出可直接回填 Google Sheets 的 CSV 与 JSON 任务清单。【AI部署默认署名】自动附带右上角「AI-Generated (Audio & Visuals)」+ 右下角「videokit」；检测到 ElevenLabs 声音时自动附加左下角「elevenlabs.io」。',
        inputSchema: {
            type: 'object',
            properties: {
                liveProjectId: { type: 'string', description: '要导出的工程 ID' },
                outputDir: { type: 'string', description: '成品 MP4 与回填表输出目录' },
                maxTasks: { type: 'number', description: '可选：限制本次最多渲染前 N 条（默认全部）' },
            },
            required: ['liveProjectId', 'outputDir'],
        },
    },
    {
        name: 'videokit_create_multi_set_batch',
        description: '多套智能拆装批产：指定要制作几套（setCount）以及每套多少个视频（videosPerSet），支持喂入现成音频文件夹（audioFolderPath）或现有工程（sourceLiveProjectId/sourceProjectPath）+ 多套素材目录；若某一套素材数量不足（例如第1套20个、第2套只有10个），第2套会自动循环补齐至20个，并按套同步至桌面端多个独立标签。【默认署名】自动附带右上角「AI-Generated (Audio & Visuals)」+ 右下角「videokit」；含 ElevenLabs 声音自动附带「elevenlabs.io」。',
        inputSchema: {
            type: 'object',
            properties: {
                setCount: { type: 'number', description: '要制作几套（如 3）' },
                videosPerSet: { type: 'number', description: '每套包含多少个视频（如 20）' },
                folderPath: { type: 'string', description: '素材总目录（可含多套子目录如 套1_20个/套2_10个，或平铺视频池）' },
                setMaterialFolders: { type: 'array', items: { type: 'string' }, description: '可选：按套分别指定每套的素材文件夹路径数组' },
                audioFolderPath: { type: 'string', description: '可选：直接喂入现成音频文件夹（含.mp3/.wav与可选.srt/.txt）' },
                sourceProjectPath: { type: 'string', description: '可选：直接喂入现有 VideoKit 工程 JSON 路径' },
                sourceLiveProjectId: { type: 'string', description: '可选：直接沿用桌面端工程库中的某个工程' },
                setStyleMode: { type: 'string', enum: ['per_set_distinct', 'every_video_distinct'], description: '默认 per_set_distinct（套内统一、套间样式不同）' },
                layoutFamily: { type: 'string', enum: ['mixed', 'team_flat_prayer_card', 'ae_cinematic_scroll', 'prayer_board_scroll', 'fixed_quote_card', 'kinetic_t_subtitle'], description: '可选：指定版式家族（如 team_flat_prayer_card 使用 34 套团队平铺祈祷模板）' },
                templateIds: { type: 'array', items: { type: 'string' }, description: '可选：精确指定各套使用的团队模板编号或名称，如 ["01","05","69"]' },
                voiceProvider: { type: 'string', enum: ['edge', 'elevenlabs', 'none'] },
                aspectRatio: { type: 'string', enum: ['9:16', '16:9', '1:1', '4:5'], description: '输出画幅比例（默认 9:16，支持 16:9 横屏 / 1:1 正方 / 4:5 竖方）' },
                theme: { type: 'string' },
                projectName: { type: 'string' },
            },
            required: ['setCount', 'videosPerSet'],
        },
    },
    {
        name: 'videokit_imitate_screenshot_style',
        description: '看参考截图自动反推调节 VideoKit 参数模仿效果：传入参考截图路径（imagePath），自动解析版式（胶囊/画板/T字幕）、字体气质、字色/标重色/底框透明度与圆角，并可选永久训练入 AI 导演成长记忆库。',
        inputSchema: {
            type: 'object',
            properties: {
                imagePath: { type: 'string', description: '参考效果截图的本地绝对路径 (.png/.jpg/.webp)' },
                instruction: { type: 'string', description: '可选微调补充说明（如：更偏酒红/字号更大）' },
                saveToAiMemory: { type: 'boolean', description: '是否将模仿出的样式永久训练写入 AI 成长记忆库' },
                customStyleName: { type: 'string', description: '训练入库时的自定义样式名称' },
            },
            required: ['imagePath'],
        },
    },
    {
        name: 'videokit_train_ai_memory',
        description: '训练升级 VideoKit AI 导演的持久化成长记忆库（ai_director_memory.json）：支持写入长期创作偏好规则、爆款母版样本、或导入/导出团队训练知识包。',
        inputSchema: {
            type: 'object',
            properties: {
                action: { type: 'string', enum: ['get', 'add_rule', 'add_viral', 'export_pack'], description: '记忆库操作类型' },
                rule: { type: 'string', description: 'action=add_rule 时填写永久规则，如“祷告词结尾必须带 Amen.”' },
                title: { type: 'string', description: 'action=add_viral 时填写爆款标题' },
                body: { type: 'string', description: 'action=add_viral 时填写爆款正文' },
            },
            required: ['action'],
        },
    },
    {
        name: 'videokit_project_table_init',
        description: '读取下载下来的「日期贴 / 云端工程 JSON」，扫描新素材目录（或生成空模板），在云端自动配对生成规范的 UTF-8 批量表格 CSV（batch.csv），保留母版行轮询与全部视觉配置映射。',
        inputSchema: {
            type: 'object',
            properties: {
                projectPath: { type: 'string', description: '日期贴 / 云端工程 JSON 文件路径' },
                dir: { type: 'string', description: '新素材根目录（可含 videos/audios/srts/txts/bgm 子文件夹或混放）' },
                videosDir: { type: 'string', description: '可选：独立视频素材目录' },
                audiosDir: { type: 'string', description: '可选：独立音频素材目录' },
                srtsDir: { type: 'string', description: '可选：独立 SRT 字幕目录' },
                tab: { type: 'string', description: '可选：工程多标签页名称或 1-based 序号' },
                outCsvPath: { type: 'string', description: '生成的 batch.csv 输出路径' },
                reuseVideos: { type: 'boolean', description: '视频少于音频时是否循环复用视频（默认 true）' },
                templateOnly: { type: 'boolean', description: '是否只导出可填空模板表格（默认 false）' },
            },
            required: ['projectPath'],
        },
    },
    {
        name: 'videokit_project_batch_render',
        description: '以下载的「日期贴 / 云端工程 JSON」为母版，结合批量表格 CSV（或素材目录）替换每行视频/音频/SRT/文案/卡片文字并生成标准 CLI 任务，可选直接无头渲染导出 MP4。默认保留母版 T字幕/覆层/滚动字/边框/贴纸/开场/音量设置。',
        inputSchema: {
            type: 'object',
            properties: {
                projectPath: { type: 'string', description: '日期贴 / 云端工程 JSON 文件路径' },
                tablePath: { type: 'string', description: 'batch.csv 批量表格路径（与 dir 二选一）' },
                dir: { type: 'string', description: '若未传 tablePath，可直接扫描该素材目录自动替换' },
                outputDir: { type: 'string', description: '成片输出目录' },
                tasksDir: { type: 'string', description: '可选：生成的任务 JSON 保存目录' },
                tab: { type: 'string', description: '可选：指定继承工程中的标签页名称或序号' },
                fallbackFont: { type: 'string', description: 'Linux 云端缺失桌面字体时的降级字体（如 Arimo）' },
                render: { type: 'boolean', description: '是否生成后立即执行批量渲染导出（默认 false，仅建批并校验）' },
                jobs: { type: 'number', description: '并发渲染数（默认 1）' },
            },
            required: ['projectPath', 'outputDir'],
        },
    },
];

/**
 * Convert an AI Director workspace task into `videokit-cli.cjs` headless task JSON schema.
 */
function convertDirectorTaskToCliTaskJson(task, outMp4Path, projWatermarks = null) {
    const pool = Array.isArray(task.bgClipPool)
        ? task.bgClipPool.map(c => (typeof c === 'string' ? c : c?.path)).filter(Boolean)
        : [];
    const targetW = Number(task.targetWidth || task._aiDirectorMeta?.targetWidth) || 1080;
    const targetH = Number(task.targetHeight || task._aiDirectorMeta?.targetHeight) || 1920;
    const voiceProvider = task.voiceProvider || task._aiDirectorMeta?.voiceProvider || '';
    const defaultWms = aiDirector.buildAiDeploymentWatermarks({
        voiceProvider,
        audioPath: task.audioPath || '',
        voiceLabel: task._aiDirectorMeta?.voiceLabel || '',
    });
    const resolvedWatermarks = Array.isArray(projWatermarks) && projWatermarks.length > 0
        ? projWatermarks
        : defaultWms;
    const cliTask = {
        id: task.id || task.baseName || '0001',
        width: targetW,
        height: targetH,
        fps: 30,
        quality: 'medium',
        bgPath: task.bgPath || task.videoPath || pool[0] || '',
        ...(pool.length > 1 ? { bgClipPool: pool } : {}),
        ...(task.audioPath ? { audioPath: task.audioPath } : {}),
        ...(voiceProvider ? { voiceProvider } : {}),
        ...(task.noVoiceDurationSec ? { duration: Number(task.noVoiceDurationSec) } : {}),
        segments: task.hideSubtitles ? [] : (Array.isArray(task.segments) ? task.segments : []),
        subtitle: task.subtitleStyle || {},
        ...(task._subtitlePreset ? { preset: task._subtitlePreset } : {}),
        overlays: Array.isArray(task.overlays) ? task.overlays : [],
        watermarks: resolvedWatermarks,
        output: outMp4Path,
    };
    return cliTask;
}

async function executeMcpTool(name, args = {}) {
    switch (name) {
        case 'videokit_list_style_recipes': {
            return aiDirector.listStyleRecipes();
        }

        case 'videokit_list_team_templates': {
            return aiDirector.listTeamFlatTemplates({
                query: args.query,
                styleKind: args.styleKind,
                brNumber: args.brNumber,
            });
        }

        case 'videokit_import_template_code': {
            return aiDirector.importTemplateCodeToAiLibrary(args.code);
        }

        case 'videokit_scan_materials': {
            const scanned = await aiDirector.scanMaterials({
                folderPath: args.folderPath,
                maxCount: args.maxCount || 20,
                includeThumbnail: false,
            });
            return {
                totalDiscoveredUnits: scanned.totalDiscoveredUnits,
                selectedCount: scanned.selectedCount,
                materials: scanned.materials.map(m => ({
                    slotNumber: m.slotNumber,
                    unitName: m.unitName,
                    kind: m.kind,
                    clipCount: m.clipCount,
                    duration: m.duration,
                    brightnessClass: m.brightnessClass,
                    centerBoxLuma: m.centerBoxLuma,
                    warmth: m.warmth,
                    inferredMood: m.inferredMood,
                    primaryPath: m.primaryPath,
                })),
            };
        }

        case 'videokit_create_prayer_batch': {
            const res = await aiDirector.createDifferentiatedPrayerBatch({
                mode: 'fresh',
                source: 'mcp_agent',
                folderPath: args.folderPath,
                count: args.count || 20,
                exactCount: true,
                projectName: args.projectName,
                theme: args.theme,
                layoutFamily: args.layoutFamily || 'mixed',
                templateIds: Array.isArray(args.templateIds) ? args.templateIds : [],
                voiceProvider: args.voiceProvider || 'edge',
                aspectRatio: args.aspectRatio || '9:16',
                customPrayers: args.customPrayers,
                saveToLiveProjects: true,
            });
            return {
                ok: true,
                liveProjectId: res.savedProject?.liveProjectId,
                projectName: res.savedProject?.projectName,
                desktopFolder: res.savedProject?.folderName,
                aspectRatio: res.aspectRatio,
                targetWidth: res.targetWidth,
                targetHeight: res.targetHeight,
                taskCount: res.taskCount,
                voiceWarning: res.voiceWarning || undefined,
                qaSummary: res.qaSummary,
                watermarkNote: '已自动配置 AI 部署默认署名：右上角「AI-Generated (Audio & Visuals)」+ 右下角「videokit」（若含 ElevenLabs 声音自动附带左下角「elevenlabs.io」）。',
                previewNote: '工程已同步至桌面端 VideoKit「🤖 AI制片导演 -> 外部AI助手交片」，用户可直接打开 20 宫格 9:16 效果预览墙审片或一键导出。',
                items: res.tasks.map((t, i) => ({
                    slot: i + 1,
                    recipeId: t._aiDirectorMeta?.recipeId,
                    recipeName: t._aiDirectorMeta?.recipeName,
                    voice: t._aiDirectorMeta?.voiceLabel,
                    brightness: t._aiDirectorMeta?.materialBrightness,
                    qaBadge: t._qaReport?.badgeText,
                    prayerTitle: t._aiDirectorMeta?.prayerTitle,
                    prayerBody: t.ttsText,
                })),
            };
        }

        case 'videokit_sequel_from_winner': {
            let seedText = String(args.seedText || '').trim();
            let seedTitle = String(args.seedTitle || '').trim();
            let seedRecipeId = String(args.seedRecipeId || '').trim();

            if (!seedText && args.liveProjectId) {
                const proj = templateService.getLiveProject(args.liveProjectId);
                const list = proj?.projectData?.tasks || proj?.projectData?.tabs?.[0]?.tasks || [];
                const picked = list[Math.max(0, Number(args.taskIndex) || 0)];
                if (picked) {
                    const scText = Array.isArray(picked.overlays) ? (picked.overlays.find(o => o?.type === 'scroll')?.content || '') : '';
                    seedText = String(picked.ttsText || picked.aiScript || scText || '').trim();
                    seedTitle = seedTitle || picked._aiDirectorMeta?.prayerTitle || '';
                    seedRecipeId = seedRecipeId || picked._aiDirectorMeta?.recipeId || '';
                }
            }
            if (!seedText) {
                throw new Error('续贴模式需要提供 seedText（爆款文案）或有效的 liveProjectId');
            }

            const res = await aiDirector.createDifferentiatedPrayerBatch({
                mode: 'sequel',
                source: 'mcp_agent_sequel',
                folderPath: args.folderPath,
                count: args.count || 5,
                exactCount: true,
                projectName: args.projectName,
                seedText,
                seedTitle,
                seedRecipeId,
                sequelStyleStrategy: args.sequelStyleStrategy || 'family_variants',
                voiceProvider: args.voiceProvider || 'edge',
                aspectRatio: args.aspectRatio || '9:16',
                saveToLiveProjects: true,
            });
            return {
                ok: true,
                mode: 'sequel',
                aspectRatio: res.aspectRatio,
                targetWidth: res.targetWidth,
                targetHeight: res.targetHeight,
                liveProjectId: res.savedProject?.liveProjectId,
                projectName: res.savedProject?.projectName,
                desktopFolder: res.savedProject?.folderName,
                taskCount: res.taskCount,
                qaSummary: res.qaSummary,
                items: res.tasks.map((t, i) => ({
                    slot: i + 1,
                    recipeName: t._aiDirectorMeta?.recipeName,
                    voice: t._aiDirectorMeta?.voiceLabel,
                    qaBadge: t._qaReport?.badgeText,
                    prayerTitle: t._aiDirectorMeta?.prayerTitle,
                    prayerBody: t.ttsText,
                })),
            };
        }

        case 'videokit_qa_and_preview_sheet': {
            const proj = templateService.getLiveProject(args.liveProjectId);
            const tasks = proj?.projectData?.tasks || proj?.projectData?.tabs?.[0]?.tasks || [];
            if (!tasks.length) throw new Error(`工程 ${args.liveProjectId} 中没有任务`);

            const frames = [];
            const sheetAspect = {
                aspectRatio: tasks[0]?.aspectRatio || proj?.projectData?.aiDirectorMeta?.aspectRatio || '9:16',
                targetWidth: tasks[0]?.targetWidth || proj?.projectData?.uiState?.targetWidth || 1080,
                targetHeight: tasks[0]?.targetHeight || proj?.projectData?.uiState?.targetHeight || 1920,
            };
            for (const t of tasks) {
                if (t.videoPath && fs.existsSync(t.videoPath)) {
                    const prof = await aiDirector.probeMaterialVisualProfile(t.videoPath, { includeThumbnail: true, ...sheetAspect });
                    if (!t._aiDirectorMeta) t._aiDirectorMeta = {};
                    t._aiDirectorMeta.materialBrightness = t._aiDirectorMeta.materialBrightness || prof.brightnessClass;
                    t._aiDirectorMeta.materialCenterLuma = t._aiDirectorMeta.materialCenterLuma ?? prof.centerBoxLuma;
                    if (prof.thumbDataUrl) frames.push(prof.thumbDataUrl);
                }
            }

            const qaSummary = aiDirector.inspectAndHealBatchTasks(tasks);
            const outDir = args.outputDir
                ? path.resolve(args.outputDir)
                : path.join(settingsService.getSecureTmpDir('mcp_qa'), args.liveProjectId);
            fs.mkdirSync(outDir, { recursive: true });

            let contactSheetPath = '';
            if (frames.length > 0) {
                const sheetRes = await aiDirector.buildPreviewContactSheet(frames, path.join(outDir, 'preview_contact_sheet.jpg'), sheetAspect).catch(() => null);
                contactSheetPath = sheetRes?.contactSheetPath || '';
            }
            const manifest = aiDirector.exportSheetManifestFiles(tasks, outDir, `${proj.name || args.liveProjectId}_qa_sheet`);

            return {
                ok: true,
                liveProjectId: args.liveProjectId,
                projectName: proj.name,
                qaSummary,
                contactSheetPath,
                csvManifestPath: manifest.csvPath,
                jsonManifestPath: manifest.jsonPath,
            };
        }

        case 'videokit_render_batch': {
            const proj = templateService.getLiveProject(args.liveProjectId);
            const allTasks = proj?.projectData?.tasks || proj?.projectData?.tabs?.[0]?.tasks || [];
            if (!allTasks.length) throw new Error(`工程 ${args.liveProjectId} 中没有可渲染任务`);

            const outDir = path.resolve(String(args.outputDir || ''));
            fs.mkdirSync(outDir, { recursive: true });
            const maxTasks = args.maxTasks ? Math.max(1, Math.min(allTasks.length, Number(args.maxTasks))) : allTasks.length;
            const targetTasks = allTasks.slice(0, maxTasks);

            const tmpJsonDir = path.join(settingsService.getSecureTmpDir('mcp_render_tasks'), `job_${Date.now()}`);
            fs.mkdirSync(tmpJsonDir, { recursive: true });

            const projWms = proj?.projectData?.watermarks || proj?.projectData?.tabs?.[0]?.watermarks || null;
            const renderResults = [];
            try {
                for (let i = 0; i < targetTasks.length; i++) {
                    const t = targetTasks[i];
                    const safeBase = String(t.exportName || t.baseName || `prayer_${String(i + 1).padStart(2, '0')}`).replace(/[\\/:*?"<>|]/g, '_');
                    const outMp4 = path.join(outDir, `${safeBase}.mp4`);
                    const cliJson = convertDirectorTaskToCliTaskJson(t, outMp4, projWms);
                    const taskJsonFile = path.join(tmpJsonDir, `task_${String(i + 1).padStart(3, '0')}.json`);
                    fs.writeFileSync(taskJsonFile, JSON.stringify(cliJson, null, 2), 'utf8');

                    try {
                        const renderRes = await cliMod.renderReelsTask(taskJsonFile, { output: outMp4, width: cliJson.width, height: cliJson.height }, true);
                        t.outputPath = outMp4;
                        renderResults.push({
                            slot: i + 1,
                            ok: true,
                            output: outMp4,
                            width: cliJson.width,
                            height: cliJson.height,
                            watermarks: renderRes?.watermarks || [],
                        });
                    } catch (renderErr) {
                        renderResults.push({ slot: i + 1, ok: false, error: renderErr?.message || String(renderErr) });
                    }
                }
            } finally {
                try { fs.rmSync(tmpJsonDir, { recursive: true, force: true }); } catch (_) {}
            }

            const manifest = aiDirector.exportSheetManifestFiles(targetTasks, outDir, `${proj.name || 'AI_Prayer_Batch'}_回填表`);
            return {
                ok: renderResults.every(r => r.ok),
                total: targetTasks.length,
                succeeded: renderResults.filter(r => r.ok).length,
                failed: renderResults.filter(r => !r.ok).length,
                watermarkNote: 'AI部署导出默认已附带：右上角「AI-Generated (Audio & Visuals)」+ 右下角「videokit」（检测到 ElevenLabs 声音时已自动附加左下角「elevenlabs.io」）。',
                csvManifestPath: manifest.csvPath,
                jsonManifestPath: manifest.jsonPath,
                results: renderResults,
            };
        }

        case 'videokit_create_multi_set_batch': {
            const res = await aiDirector.createMultiSetBatch({
                setCount: args.setCount || 2,
                videosPerSet: args.videosPerSet || 20,
                folderPath: args.folderPath || '',
                setMaterialFolders: args.setMaterialFolders || [],
                audioFolderPath: args.audioFolderPath || '',
                sourceProjectPath: args.sourceProjectPath || '',
                sourceLiveProjectId: args.sourceLiveProjectId || '',
                setStyleMode: args.setStyleMode || 'per_set_distinct',
                layoutFamily: args.layoutFamily || 'mixed',
                templateIds: Array.isArray(args.templateIds) ? args.templateIds : [],
                voiceProvider: args.voiceProvider || 'edge',
                aspectRatio: args.aspectRatio || '9:16',
                theme: args.theme || '',
                projectName: args.projectName || '',
                source: 'mcp_multiset',
                saveToLiveProjects: true,
            });
            return {
                ok: true,
                aspectRatio: res.aspectRatio,
                targetWidth: res.targetWidth,
                targetHeight: res.targetHeight,
                liveProjectId: res.savedProject?.liveProjectId,
                projectName: res.savedProject?.projectName,
                desktopFolder: res.savedProject?.folderName,
                setCount: res.setCount,
                videosPerSet: res.videosPerSet,
                totalTasks: res.totalTasks,
                qaSummary: res.qaSummary,
                setsSummary: res.sets.map(s => ({
                    setNumber: s.setNumber,
                    setName: s.setName,
                    taskCount: s.tasks.length,
                    recipeName: s.recipeName,
                    materialStats: s.materialStats,
                })),
            };
        }

        case 'videokit_imitate_screenshot_style': {
            const res = await aiDirector.imitateStyleFromScreenshot({
                imagePath: args.imagePath,
                instruction: args.instruction || '',
            });
            let trainedStyle = null;
            if (args.saveToAiMemory) {
                const tr = aiDirector.trainAiDirectorStyle({
                    name: args.customStyleName || res.imitatedRecipe.name,
                    recipe: res.imitatedRecipe,
                    visualNotes: res.analysisSummary,
                    source: 'mcp_screenshot_imitation',
                });
                trainedStyle = tr.learnedStyle;
            }
            return {
                ok: true,
                engineUsed: res.engineUsed,
                analysisSummary: res.analysisSummary,
                imitatedRecipe: res.imitatedRecipe,
                trainedStyle,
            };
        }

        case 'videokit_train_ai_memory': {
            if (args.action === 'add_rule') return aiDirector.trainAiDirectorRule(args.rule, 'mcp_trained');
            if (args.action === 'add_viral') return aiDirector.trainAiDirectorViralBenchmark({ title: args.title, body: args.body, note: 'MCP训练爆款样本' });
            if (args.action === 'export_pack') return { ok: true, pack: aiDirector.exportAiDirectorKnowledgePack() };
            return { ok: true, memory: aiDirector.loadAiDirectorMemory() };
        }

        case 'videokit_project_table_init': {
            const projectBatch = require('../electron/services/projectBatch');
            return projectBatch.initBatchTableFromProject({
                projectPath: args.projectPath,
                dir: args.dir,
                videosDir: args.videosDir,
                audiosDir: args.audiosDir,
                srtsDir: args.srtsDir,
                tab: args.tab,
                outCsvPath: args.outCsvPath || 'batch.csv',
                reuseVideos: args.reuseVideos !== false,
                templateOnly: Boolean(args.templateOnly),
            });
        }

        case 'videokit_project_batch_render': {
            const projectBatch = require('../electron/services/projectBatch');
            const buildRes = projectBatch.buildCliTasksFromProjectAndTable({
                projectPath: args.projectPath,
                tablePath: args.tablePath,
                dir: args.dir,
                outputDir: args.outputDir,
                tasksDir: args.tasksDir,
                tab: args.tab,
                fallbackFont: args.fallbackFont,
            });
            if (!args.render) {
                return buildRes;
            }
            const renderManifest = await cliMod.runBatchReels(buildRes.manifestPath, {
                outputDir: buildRes.outputDir,
                jobs: Math.max(1, Number(args.jobs) || 1),
            });
            return {
                ...buildRes,
                rendered: renderManifest,
            };
        }

        default:
            throw new Error(`Unknown MCP tool: ${name}`);
    }
}

/**
 * Handle a single JSON-RPC 2.0 MCP message object and return response object (or null for notifications).
 */
async function handleMcpJsonRpcMessage(msg) {
    if (!msg || typeof msg !== 'object') {
        return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };
    }

    const { id, method, params } = msg;
    const isNotification = id === undefined;

    try {
        if (method === 'notifications/initialized' || method === 'initialized' || method === 'notifications/cancelled') {
            return null;
        }

        if (method === 'ping') {
            return isNotification ? null : { jsonrpc: '2.0', id, result: {} };
        }

        if (method === 'initialize') {
            return {
                jsonrpc: '2.0',
                id,
                result: {
                    protocolVersion: params?.protocolVersion || MCP_PROTOCOL_VERSION,
                    capabilities: {
                        tools: {},
                    },
                    serverInfo: {
                        name: 'videokit-ai-director',
                        version: cliMod.getPackageVersion(),
                    },
                },
            };
        }

        if (method === 'tools/list') {
            return {
                jsonrpc: '2.0',
                id,
                result: {
                    tools: MCP_TOOLS,
                },
            };
        }

        if (method === 'tools/call') {
            const toolName = params?.name;
            const toolArgs = params?.arguments || {};
            try {
                const data = await executeMcpTool(toolName, toolArgs);
                return {
                    jsonrpc: '2.0',
                    id,
                    result: {
                        content: [
                            {
                                type: 'text',
                                text: JSON.stringify(data, null, 2),
                            },
                        ],
                        isError: false,
                    },
                };
            } catch (toolErr) {
                return {
                    jsonrpc: '2.0',
                    id,
                    result: {
                        content: [
                            {
                                type: 'text',
                                text: JSON.stringify({ ok: false, error: toolErr?.message || String(toolErr) }, null, 2),
                            },
                        ],
                        isError: true,
                    },
                };
            }
        }

        if (isNotification) return null;
        return {
            jsonrpc: '2.0',
            id,
            error: {
                code: -32601,
                message: `Method not found: ${method}`,
            },
        };
    } catch (err) {
        if (isNotification) return null;
        return {
            jsonrpc: '2.0',
            id,
            error: {
                code: -32603,
                message: err?.message || String(err),
            },
        };
    }
}

/**
 * Start stdio JSON-RPC 2.0 listener supporting BOTH newline-delimited JSON (MCP standard)
 * and Content-Length header framing.
 */
function startMcpStdioServer() {
    let buffer = Buffer.alloc(0);
    let framingMode = 'auto'; // 'auto' | 'newline' | 'content-length'

    const sendResponse = (respObj) => {
        if (!respObj) return;
        const jsonStr = JSON.stringify(respObj);
        if (framingMode === 'content-length') {
            const byteLen = Buffer.byteLength(jsonStr, 'utf8');
            process.stdout.write(`Content-Length: ${byteLen}\r\n\r\n${jsonStr}`);
        } else {
            process.stdout.write(jsonStr + '\n');
        }
    };

    const drainBuffer = () => {
        while (buffer.length > 0) {
            const preview = buffer.slice(0, Math.min(buffer.length, 32)).toString('utf8').trimStart();
            if (!preview) {
                buffer = Buffer.alloc(0);
                return;
            }

            if (preview.toLowerCase().startsWith('content-length:')) {
                if (framingMode === 'auto') framingMode = 'content-length';
                const sepIdx = buffer.indexOf('\r\n\r\n');
                if (sepIdx === -1) return;
                const headerStr = buffer.slice(0, sepIdx).toString('utf8');
                const m = headerStr.match(/content-length:\s*(\d+)/i);
                if (!m) {
                    buffer = buffer.slice(sepIdx + 4);
                    continue;
                }
                const bodyLen = parseInt(m[1], 10);
                const bodyStart = sepIdx + 4;
                if (buffer.length < bodyStart + bodyLen) return;
                const rawMsg = buffer.slice(bodyStart, bodyStart + bodyLen).toString('utf8');
                buffer = buffer.slice(bodyStart + bodyLen);
                try {
                    const parsed = JSON.parse(rawMsg);
                    Promise.resolve(handleMcpJsonRpcMessage(parsed)).then(sendResponse);
                } catch (_) {
                    sendResponse({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
                }
            } else {
                if (framingMode === 'auto') framingMode = 'newline';
                const nlIdx = buffer.indexOf('\n');
                if (nlIdx === -1) return;
                const line = buffer.slice(0, nlIdx).toString('utf8').trim();
                buffer = buffer.slice(nlIdx + 1);
                if (!line) continue;
                try {
                    const parsed = JSON.parse(line);
                    Promise.resolve(handleMcpJsonRpcMessage(parsed)).then(sendResponse);
                } catch (_) {
                    sendResponse({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
                }
            }
        }
    };

    process.stdin.on('data', (chunk) => {
        buffer = Buffer.concat([buffer, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)]);
        drainBuffer();
    });
}

if (require.main === module) {
    startMcpStdioServer();
}

module.exports = {
    MCP_TOOLS,
    MCP_PROTOCOL_VERSION,
    convertDirectorTaskToCliTaskJson,
    executeMcpTool,
    handleMcpJsonRpcMessage,
    startMcpStdioServer,
};
