'use strict';

/**
 * VideoKit 批量 Reels 常驻右侧 AI 对话助手服务 (electron/services/workspace-copilot.js)
 *
 * 双大脑架构：
 *   1. 本地确定性多意图引擎（0 延迟、离线可用、支持一句话多动作组合、精确解析常用 批量 Reels 操作）
 *   2. Gemini 多模态大模型（当存在可用 Key 且遇到复杂/开放式指令或文案创作时接管）
 *   3. 复用 table-copilot（扫盘建套装、CSV、听译对齐）与 ai-director（参考截图风格模仿）
 *
 * 智能分级确认机制：
 *   - low risk (requiresConfirm: false): 单页/当前作用域调样式、换预设、调字号、开关边框/贴纸/开场/环境音、时长、水印、比例、打开图库、截图模仿 → 立即执行 + 提供「↩️ 一键撤销」
 *   - high risk (requiresConfirm: true): 清空任务、批量清理空行/空标签、跨全标签大改、批量建表/建多标签套装、启动听译对齐、启动批量导出 → 返回方案确认卡，待用户点「✅ 确认执行」再落盘
 */

const settingsService = require('./settings');
const geminiService = require('./gemini');
const tableCopilotService = require('./table-copilot');
const aiDirectorService = require('./ai-director');
let _aiAgentLlm = null;
function _getAiAgentLlm() {
    if (!_aiAgentLlm) {
        try { _aiAgentLlm = require('./aiAgentLlm'); } catch (_) { _aiAgentLlm = false; }
    }
    return _aiAgentLlm || null;
}

function buildWorkspaceCliGuide(snapshot = {}) {
    const projectName = String(snapshot.projectName || snapshot.activeTabName || 'project').replace(/[\\/:*?"<>|]/g, '_').trim() || 'project';
    const materialDir = String(snapshot.materialDir || '').trim() || './materials';
    const qualityVal = ['high', 'medium', 'low'].includes(String(snapshot.quality || '').toLowerCase())
        ? String(snapshot.quality).toLowerCase()
        : 'low';
    const crfVal = qualityVal === 'high' ? 15 : (qualityVal === 'medium' ? 18 : 23);
    const customMbps = Number(snapshot.customBitrate);
    const hasCustomBitrate = String(snapshot.quality || '').toLowerCase() === 'custom' && Number.isFinite(customMbps) && customMbps > 0;
    const rateFlag = hasCustomBitrate
        ? `--video-bitrate ${Math.round(customMbps * 1000)}k`
        : `--quality ${qualityVal} --crf ${crfVal}`;
    const aspectRatio = String(snapshot.aspectRatio || '9:16');
    const resolution = String(snapshot.resolution || '1080x1920');
    const q = (v) => `"${String(v || '').replace(/"/g, '\\"')}"`;

    const cliCommands = [
        {
            id: 'doctor',
            label: '1. 运行环境与引擎自检（校验 FFmpeg / GPU / Headless WYSIWYG）',
            cmd: 'videokit-cli doctor',
        },
        {
            id: 'table_init',
            label: '2. 按当前工程样式 + 本地素材目录自动生成批量表 CSV',
            cmd: `videokit-cli table-init --project ${q(`${projectName}.json`)} --dir ${q(materialDir)} --out batch.csv`,
        },
        {
            id: 'project_batch_wysiwyg',
            label: `3. 严格 1:1 WYSIWYG 套工程渲染（画幅 ${aspectRatio} / ${resolution}）`,
            cmd: `videokit-cli project-batch --project ${q(`${projectName}.json`)} --table batch.csv --output-dir ./out --engine wysiwyg ${rateFlag} --render`,
        },
        {
            id: 'project_batch_ass_fallback',
            label: '4. 无 Electron 纯云端环境显式降级 ASS（会警示覆层差异）',
            cmd: `videokit-cli project-batch --project ${q(`${projectName}.json`)} --table batch.csv --output-dir ./out --engine auto --allow-ass-fallback --crf ${crfVal} --render`,
        },
    ];

    const lines = [
        `⌨️ **已结合当前工程参数生成 CLI 命令**（${snapshot.activeTabName || '当前标签'} · 画幅 \`${aspectRatio}\` · ${hasCustomBitrate ? `目标码率 ${customMbps}Mbps` : `画质 ${qualityVal} / CRF ${crfVal}`}）`,
        '',
        '⚠️ **说明（🧪 功能开发中）**：当前统一侧边栏已把 **AI Agent · AI 导演 · Reels 助手 · CLI 命令参数联动** 合并，建议先在界面用自然语言调好字号/卡片/边框/画质后，再复制下方命令到云端或终端批跑：',
        '- 含滚动字幕、卡片、圣诞边框或 AE 开场效果时，请优先使用 `--engine wysiwyg`（若缺少 Electron，CLI 会严格报错提醒而非静默丢失）。',
        '- 如需减小云端回传体积，可按需追加 `--crf 24` 或 `--video-bitrate 2500k`。',
    ];

    return {
        reply: lines.join('\n'),
        cliCommands,
        actions: [],
        summarySteps: ['读取当前画幅、画质/CRF 与素材目录参数并生成配套 videokit-cli 命令'],
        riskLevel: 'none',
        requiresConfirm: false,
        quickReplies: [
            '先帮我体检一下当前工程',
            '把画质调成 high 再生成命令',
            '打开人工智能导演墙',
        ],
    };
}

const HIGH_RISK_TYPES = new Set([
    'clear_workspace',
    'clean_empty_rows',
    'clean_empty_tabs',
    'clean_historical_empty_rows',
    'start_export',
    'trigger_align',
    'table_copilot_actions',
]);

function _classifyRisk(actions = []) {
    if (!Array.isArray(actions) || actions.length === 0) {
        return { riskLevel: 'none', requiresConfirm: false, confirmSummary: '' };
    }
    const reasons = [];
    for (const act of actions) {
        if (!act || typeof act !== 'object') continue;
        if (HIGH_RISK_TYPES.has(act.type)) {
            if (act.type === 'clear_workspace') reasons.push('清空当前工作区任务');
            else if (act.type === 'clean_empty_rows') reasons.push('清理当前工作区空白行');
            else if (act.type === 'clean_empty_tabs') reasons.push('清理空白标签页');
            else if (act.type === 'clean_historical_empty_rows') reasons.push('扫描并清理今日之前的历史空行');
            else if (act.type === 'start_export') reasons.push('启动批量视频渲染导出');
            else if (act.type === 'trigger_align') reasons.push('启动自动听译与字幕时间轴对齐');
            else if (act.type === 'table_copilot_actions') {
                const subActions = Array.isArray(act.actions) ? act.actions : [];
                const isDestructiveOrHeavy = subActions.some(sa => (
                    ['build_set_tabs', 'apply_csv_rows', 'clean_empty_rows', 'clean_empty_tabs', 'trigger_align'].includes(sa?.type)
                    || sa?.scope === 'all_tabs'
                ));
                if (isDestructiveOrHeavy) {
                    reasons.push('执行批量建表 / 多标签页批量写入');
                }
            }
        } else if (act.scope === 'all_tabs' || act.scope === 'all') {
            reasons.push('跨全部标签页批量修改样式或参数');
        }
    }
    if (reasons.length > 0) {
        const uniq = [...new Set(reasons)];
        return {
            riskLevel: 'high',
            requiresConfirm: true,
            confirmSummary: uniq.join('；'),
        };
    }
    return { riskLevel: 'low', requiresConfirm: false, confirmSummary: '' };
}

function _buildWorkspaceDiagnosis(snapshot = {}) {
    const tabCount = Number(snapshot.tabCount || 1);
    const activeTabName = String(snapshot.activeTabName || '默认标签');
    const taskCount = Number(snapshot.taskCount || 0);
    const emptyRowCount = Number(snapshot.emptyRowCount || 0);
    const missingBgCount = Number(snapshot.missingBgCount || 0);
    const missingAudioCount = Number(snapshot.missingAudioCount || 0);
    const missingSrtCount = Number(snapshot.missingSrtCount || 0);
    const hasScrollCount = Number(snapshot.hasScrollCount || 0);
    const hasCardCount = Number(snapshot.hasCardCount || 0);
    const hasDecorCount = Number(snapshot.hasDecorCount || 0);
    const hasIntroCount = Number(snapshot.hasIntroCount || 0);
    const aspectRatio = String(snapshot.aspectRatio || '9:16');
    const styleScope = String(snapshot.styleScope || 'folder');

    const issues = [];
    if (taskCount === 0) issues.push('当前标签页还没有任何任务，可直接拖入素材文件夹或点「📊 批量表格」导入。');
    if (emptyRowCount > 0) issues.push(`发现 **${emptyRowCount} 条空白行**（无背景素材也无音频/文案），建议清理。`);
    if (missingBgCount > 0 && taskCount > 0) issues.push(`有 **${missingBgCount} 条任务缺少背景素材**，导出前记得补齐或循环素材。`);
    if (missingAudioCount > 0 && missingAudioCount < taskCount) issues.push(`有 **${missingAudioCount} 条任务没有配音音频**，若做无语音小话建议设置固定时长（如 10 秒）。`);
    if (missingSrtCount > 0 && missingAudioCount < taskCount) issues.push(`有 **${missingSrtCount} 条带人声任务尚未对齐字幕**，可一键听译对齐。`);

    const lines = [
        `📋 **当前工作区实时体检（${activeTabName}）**`,
        `- 标签与任务：共 **${tabCount}** 个标签页，当前标签 **${taskCount}** 条任务（画面比例 \`${aspectRatio}\`，作用域 \`${styleScope}\`）`,
        `- 视觉覆层覆盖：卡片/小话 **${hasCardCount}** 条 · 滚动字幕 **${hasScrollCount}** 条 · 边框点缀 **${hasDecorCount}** 条 · 开场动画 **${hasIntroCount}** 条`,
    ];
    if (issues.length > 0) {
        lines.push('', '⚠️ **待优化项**：', ...issues.map(i => `- ${i}`));
    } else if (taskCount > 0) {
        lines.push('', '✅ **状态健康**：背景素材、覆层与行结构都很完整，可以直接预览或批量导出！');
    }

    const quickReplies = [];
    if (emptyRowCount > 0) quickReplies.push('帮我清理空白行');
    if (hasCardCount === 0 && taskCount > 0) quickReplies.push('换成爆款奶油小话卡片');
    if (hasDecorCount === 0 && taskCount > 0) quickReplies.push('加上圣诞纯净静态边框');
    if (missingSrtCount > 0) quickReplies.push('一键对齐当前标签字幕');
    if (quickReplies.length === 0) quickReplies.push('打开卡片与小话大图库', '随机分配圣诞开场和小图标', '开始批量导出');

    return {
        reply: lines.join('\n'),
        quickReplies: quickReplies.slice(0, 4),
    };
}

function _detectScope(msg) {
    if (/全部标签|所有标签|全部队列|全工作区|跨标签/.test(msg)) return 'all_tabs';
    if (/仅本页|只改当前|仅当前任务|这一条|单条/.test(msg)) return 'task';
    if (/本标签|当前标签|整页|全部任务|当前全部/.test(msg)) return 'tab';
    return 'current';
}

function _extractNumber(text, regex) {
    const m = String(text || '').match(regex);
    if (!m) return null;
    const n = parseFloat(m[1]);
    return Number.isFinite(n) ? n : null;
}

/**
 * 确定性多意图解析器：一句话可同时解析多个 批量 Reels 指令（如换卡片 + 加圣诞边框 + 设10秒 + 静音）
 */
function planDeterministicWorkspaceActions(rawMessage = '', snapshot = {}, sessionState = {}) {
    const msg = String(rawMessage || '').trim();
    const lower = msg.toLowerCase();
    const actions = [];
    const summarySteps = [];
    const quickReplies = [];
    const scope = _detectScope(msg);

    if (!msg) {
        return {
            reply: '你好！我是你的 **批量 Reels AI 助手** ✨\n我可以一边陪你聊天，一边直接帮你操作当前批量 Reels 工程：\n- 🃏 **卡片与小话**：*“换成奶油小话卡片”*、*“换圣诞祷告词卡片”*、*“打开卡片大图库”*\n- ✨ **边框/贴纸/开场/配乐**：*“加圣诞纯净边框不要粒子”*、*“随机圣诞开场和小图标”*、*“配乐音量20% 背景静音”*\n- 🔤 **字幕与画面**：*“T字幕字号改到56”*、*“无语音统一10秒循环”*、*“切16:9横屏”*\n- 📸 **看图模仿**：直接 **Ctrl+V 粘贴或拖入爆款截图**，自动提炼风格参数套用\n- 📂 **批量建表**：把音频/素材文件夹或 CSV 直接拖进输入框即可建套装\n\n低风险调样式会立即生效并提供 **↩️ 一键撤销**；删除、清空、跨全标签覆盖或导出会先给你方案卡确认。',
            actions: [],
            summarySteps: [],
            riskLevel: 'none',
            requiresConfirm: false,
            quickReplies: [
                '先帮我体检一下当前工程',
                '换成奶油小话卡片',
                '加上圣诞纯净静态边框',
                '打开卡片与小话大图库',
            ],
            state: sessionState,
        };
    }

    // 0. 体检 / 状态查询（纯只读）
    if (/(?:体检|诊断|概览|工作区状态)|^(?:检查|状态|汇总)|(?:检查|查看|看看).*(?:工程|工作区|空行|问题|状态)|现在有几(?:条|个)/.test(msg)
        && !/清理|删除|去掉|换成|改成|设为|打开/.test(msg)) {
        const diag = _buildWorkspaceDiagnosis(snapshot);
        return {
            reply: diag.reply,
            actions: [],
            summarySteps: ['读取当前工作区实时状态'],
            riskLevel: 'none',
            requiresConfirm: false,
            quickReplies: diag.quickReplies,
            state: sessionState,
        };
    }

    const wantsCliGuide = /\bcli\b|命令行|批跑命令|云端渲染命令|脚本命令|videokit-cli|\bdoctor\b|project-batch|table-init/i.test(msg)
        && !/清空|删除/.test(msg);

    // 1. 界面导航 / 打开预设库 / 面板 / AI 导演 / AI Agent 配置
    if (/打开.*(?:卡片|小话).*(?:大图|大图库|全屏|图库|预设库)|卡片大图库|小话图库/.test(msg)) {
        actions.push({ type: 'open_panel', target: 'card_gallery' });
        summarySteps.push('打开全屏「🃏 卡片与小话可视化预设库」');
    } else if (/打开.*(?:卡片|小话).*(?:侧边|预览|抽屉)|卡片预览库/.test(msg)) {
        actions.push({ type: 'open_panel', target: 'card_drawer' });
        summarySteps.push('展开侧边「🃏 卡片与小话预览库」');
    } else if (/打开.*批量表格|切到.*表格/.test(msg)) {
        actions.push({ type: 'open_panel', target: 'batch_table' });
        summarySteps.push('打开「📊 批量表格」面板');
    } else if (/打开.*(?:ai制片|制片导演|导演)/.test(msg)) {
        actions.push({ type: 'open_panel', target: 'ai_director' });
        summarySteps.push('打开「🤖 AI 制片导演」面板');
    } else if (/(?:打开|配置|设置).*(?:大模型|ai\s*agent|api\s*key|模型配置)/i.test(msg)) {
        actions.push({ type: 'open_panel', target: 'agent_settings' });
        summarySteps.push('打开 AI 大模型快速配置弹窗');
    } else if (/(?:全屏|独立).*(?:ai\s*agent|工作室)/i.test(msg)) {
        actions.push({ type: 'open_panel', target: 'ai_agent_studio' });
        summarySteps.push('展开全屏 AI Agent 工作室视图');
    }

    // 2. 卡片与小话预设套用 / 新增
    if (/(?:新增|添加|加一个|建一个).*(?:小话|短句)(?:卡片)?/.test(msg)) {
        actions.push({ type: 'add_overlay', kind: 'xiaohua' });
        summarySteps.push('新增一个「💬 爆款小话卡片」图层');
    } else if (/(?:新增|添加|加一个|建一个).*(?:祷告词|文字)?卡片/.test(msg) && !/邀约|电话/.test(msg)) {
        actions.push({ type: 'add_overlay', kind: 'textcard' });
        summarySteps.push('新增一个「🙏 祷告词卡片」图层');
    } else if (/(?:换|套用|切换|应用|改成|来个|来一套|想要|给我).*(?:卡片|小话|平铺|羊皮纸|奶油|祷告卡)/.test(msg)
        && !/邀约|电话|滚动/.test(msg)) {
        let category = 'all';
        if (/小话|短句|奶油|胶囊|金句/.test(msg)) category = 'xiaohua';
        else if (/团队平铺|平铺/.test(msg)) category = 'team_flat';
        else if (/圣诞|平安夜|xmas/i.test(msg)) category = 'christmas';
        else if (/菲律宾|\bph\b/i.test(msg)) category = 'ph';
        else if (/笔刷|水彩|羊皮纸|牛皮纸/.test(msg)) category = 'brush';
        else if (/祷告/.test(msg)) category = 'prayer';

        const isRandom = /随机|换一个|随便|再来一个|盲盒/.test(msg);
        let query = '';
        const kwMatch = msg.match(/(奶油|羊皮纸|牛皮纸|黑金|磨砂|玻璃|暗金|墨绿|深蓝|米黄|星夜|圣诞|平安夜|菲律宾|连体|胶囊|水彩|笔刷|暖白|烫金|白底|黑底|蓝底|极简|XH-\d+|PR-\d+|TM-\d+|CD-\d+)/i);
        if (kwMatch) query = kwMatch[1];

        actions.push({
            type: 'apply_card_preset',
            category,
            query,
            random: isRandom,
            preserveText: true,
            scope,
        });
        summarySteps.push(isRandom
            ? `随机切换一款「${category === 'all' ? '卡片/小话' : category}」预设（保留现有文案）`
            : `套用「${query || category}」卡片与小话预设（保留现有文案）`);
    }

    // 3. 边框与点缀 (Decor)
    if (/(?:清空|移除|去掉|关闭|不要).*(?:边框|点缀)/.test(msg) && !/不要粒子|无粒子/.test(msg)) {
        actions.push({ type: 'set_decor', mode: 'clear', scope });
        summarySteps.push('移除当前边框与点缀图层');
    } else if (/纯净边框|不要.*粒子|无.*粒子|关闭.*粒子/.test(msg) || (/(?:加|换|套用|配|来个|随机).*(?:边框|画框|点缀)/.test(msg))) {
        const cleanBorder = /纯净|不要.*粒子|无.*粒子|关闭.*粒子|纯静态/.test(msg) ? true : undefined;
        let theme = 'all';
        let kind = 'all';
        if (/圣诞|平安夜|松枝|雪花|拐杖糖|冬青|xmas/i.test(msg)) theme = 'xmas';
        else if (/复古|画框|相框|拍立得/.test(msg)) theme = 'frame';
        else if (/护脸|动框/.test(msg)) theme = 'dynamic_frame';
        else if (/圣光|星芒/.test(msg)) theme = 'sacred_stars';
        else if (/胶片|暗黑|云雾/.test(msg)) theme = 'atmosphere';
        if (/纯静态|静态边框/.test(msg)) kind = 'static_border';
        else if (/动画边框|动效框/.test(msg)) kind = 'animated_border';
        else if (/粒子|胶片/.test(msg) && !cleanBorder) kind = 'particle_fx';

        const isRandom = /随机|换一个|随便/.test(msg);
        actions.push({
            type: 'set_decor',
            mode: isRandom ? 'random' : 'preset',
            theme,
            kind,
            cleanBorder: cleanBorder !== undefined ? cleanBorder : (kind !== 'particle_fx'),
            query: msg,
            scope,
        });
        summarySteps.push(`应用「${theme === 'xmas' ? '🎄 圣诞' : (theme === 'frame' ? '⚜️ 复古画框' : '边框点缀')}」${cleanBorder !== false ? '（纯净边框无多余粒子）' : ''}`);
    }

    // 4. 贴纸与小图标 (Sticker)
    if (/(?:清空|移除|去掉|关闭).*(?:贴纸|小图标|图标|创意动画)/.test(msg)) {
        actions.push({ type: 'set_sticker', mode: 'clear', scope });
        summarySteps.push('清除贴纸与小图标图层');
    } else if (/(?:加|换|配|随机|分配|套用).*(?:贴纸|小图标|本地\s*gif|动图|创意动画|动态.*图标)|(?:小兔子.*6.*7|6改成7|小鹿.*撞.*树|圣诞树.*亮灯|日历.*2027|手.*2027|1845816586504454)/.test(msg)) {
        let category = 'ALL';
        if (/本地\s*gif|我的\s*gif/i.test(msg)) category = '__local_gif__';
        else if (/创意动画|6改成7|6改7|换数字|撞圣诞树|亮灯|钻烟囱|故事动画|日历|翻页|手.*2027|捧|11:11|1845816586504454/.test(msg)) category = '创意动画';
        else if (/圣诞|平安夜|xmas/i.test(msg)) category = '圣诞静态贴纸';
        else if (/跨年|2027/i.test(msg)) category = '跨年2027';
        else if (/信仰|耶稣|十字|祷告|菲律宾/.test(msg)) category = '圣夜信仰';
        else if (/红雀|萌宠/.test(msg)) category = '飞羽红雀';
        const isRandom = /随机|不同|分配/.test(msg);
        actions.push({
            type: 'set_sticker',
            mode: isRandom ? 'random' : 'preset',
            category,
            query: msg,
            scope,
        });
        summarySteps.push(`${isRandom ? '随机分配' : '添加'}「${category === 'ALL' ? '精选贴纸/小图标' : category}」`);
    }

    // 5. 开场效果 (Intro)
    if (/(?:清空|移除|去掉|关闭).*(?:开场|片头)/.test(msg)) {
        actions.push({ type: 'set_intro', mode: 'clear', scope });
        summarySteps.push('移除开场效果');
    } else if (/(?:加|换|配|随机|分配|套用).*(?:开场|片头)/.test(msg)) {
        let category = 'ALL';
        if (/圣诞|平安夜|雪橇|拐杖糖|圣诞帽|xmas/i.test(msg)) category = 'christmas_all';
        else if (/跨年|2027/i.test(msg)) category = 'nye_2027';
        else if (/幕布/.test(msg)) category = 'curtain';
        else if (/白鸽|鸽子/.test(msg)) category = 'dove';
        else if (/教堂门|开门/.test(msg)) category = 'doors';
        else if (/冰雪|霜/.test(msg)) category = 'frost';
        else if (/倒数|倒计时/.test(msg)) category = 'ring';
        const isRandom = /随机|不同|分配/.test(msg);
        actions.push({
            type: 'set_intro',
            mode: isRandom ? 'random' : 'preset',
            category,
            query: msg,
            scope,
        });
        summarySteps.push(`${isRandom ? '随机分配' : '应用'}「${category === 'ALL' ? '爆款开场效果' : category}」`);
    }

    // 6. 邀约电话卡片 (CTA)
    if (/(?:清空|移除|去掉|关闭).*(?:邀约|电话卡)/.test(msg)) {
        actions.push({ type: 'set_cta', mode: 'clear', scope });
        summarySteps.push('移除邀约电话卡片');
    } else if (/(?:加|换|配|套用).*(?:邀约|电话卡|热线卡|whatsapp)/i.test(msg)) {
        const query = /圣诞|xmas/i.test(msg) ? 'xmas' : (/磨砂|玻璃/.test(msg) ? 'frosted' : (/逐行|whatsapp/i.test(msg) ? 'inline' : ''));
        actions.push({ type: 'set_cta', mode: 'preset', query, scope });
        summarySteps.push('添加/切换「📞 邀约动画卡片」');
    }

    // 7. 滚动字幕样式
    if (/(?:换|改|套用|随机|分配).*(?:滚动字幕|滚动样式|滚动预设|滚动效果)/.test(msg)) {
        const isRandom = /随机|不同|分配/.test(msg);
        const query = /圣诞|xmas/i.test(msg) ? '圣诞' : (/菲律宾|ph/i.test(msg) ? '菲律宾' : (/金|暖/.test(msg) ? '金' : ''));
        actions.push({
            type: 'set_scroll_preset',
            mode: isRandom ? 'random' : 'preset',
            query,
            scope,
        });
        summarySteps.push(`${isRandom ? '随机切换' : '切换'}「📜 滚动字幕样式」（自动保留正文）`);
    }

    // 8. T 字幕样式与基础参数（字号、全大写、预设、颜色）
    const subPatch = {};
    const fontSizeVal = _extractNumber(msg, /(?:字幕)?字号(?:改成|改为|设为|调到|调成|到|为)?\s*(\d{2,3})/);
    if (fontSizeVal && fontSizeVal >= 16 && fontSizeVal <= 160) subPatch.fontsize = Math.round(fontSizeVal);
    else if (/(?:字幕|字体).*(?:放大|大一点|大些|调大)/.test(msg)) subPatch.deltaFontsize = 6;
    else if (/(?:字幕|字体).*(?:缩小|小一点|小些|调小)/.test(msg)) subPatch.deltaFontsize = -6;

    if (/(?:开启|打开|全部).*(?:全大写|大写)/.test(msg)) subPatch.uppercase = true;
    else if (/(?:关闭|取消|不要).*(?:全大写|大写)/.test(msg)) subPatch.uppercase = false;

    if (/(?:字幕|文字)颜色.*?(?:金|黄)/.test(msg)) subPatch.color = '#FFD700';
    else if (/(?:字幕|文字)颜色.*?白/.test(msg)) subPatch.color = '#FFFFFF';
    if (/高亮(?:色|颜色)?.*?(?:金|黄)/.test(msg)) subPatch.highlightColor = '#FFD700';
    else if (/高亮(?:色|颜色)?.*?绿/.test(msg)) subPatch.highlightColor = '#22C55E';
    else if (/高亮(?:色|颜色)?.*?红/.test(msg)) subPatch.highlightColor = '#EF4444';

    if (/(?:换|改|套用|随机).*(?:t字幕|动态字幕|字幕预设|字幕样式|字幕效果)/i.test(msg) && !/滚动/.test(msg)) {
        subPatch.presetMode = /随机|不同/.test(msg) ? 'random' : 'preset';
        if (/圣诞|xmas/i.test(msg)) subPatch.presetQuery = '圣诞';
        else if (/菲律宾|白光|光点/i.test(msg)) subPatch.presetQuery = '菲律宾';
        else if (/底框描边|描边底框/.test(msg)) subPatch.presetQuery = '底框描边';
    }
    if (Object.keys(subPatch).length > 0) {
        actions.push({ type: 'set_subtitle_style', ...subPatch, scope });
        const bits = [];
        if (subPatch.fontsize) bits.push(`字号=${subPatch.fontsize}`);
        if (subPatch.deltaFontsize) bits.push(`字号${subPatch.deltaFontsize > 0 ? '+' : ''}${subPatch.deltaFontsize}`);
        if (subPatch.uppercase !== undefined) bits.push(subPatch.uppercase ? '开启全大写' : '关闭全大写');
        if (subPatch.color) bits.push(`字色=${subPatch.color}`);
        if (subPatch.highlightColor) bits.push(`高亮=${subPatch.highlightColor}`);
        if (subPatch.presetMode) bits.push(`${subPatch.presetMode === 'random' ? '随机' : '套用'}${subPatch.presetQuery || ''} T 字幕预设`);
        summarySteps.push(`调节 T 字幕（${bits.join('，')}）`);
    }

    // 9. 配乐 / 环境音 / 音量
    const audioPatch = {};
    if (/(?:关闭|去掉|取消|不要).*(?:环境音|白噪音|氛围音)/.test(msg)) {
        audioPatch.clearAmbient = true;
    } else if (/(?:加|换|开|配).*(?:壁炉|雨声|风雪|雪声|海浪|海岸|溪流|风铃|森林|夜声|环境音|氛围音)/.test(msg)) {
        const am = msg.match(/(壁炉|雨声|雷雨|风雪|雪声|海浪|海岸|溪流|风铃|森林|夜声)/);
        audioPatch.ambientQuery = am ? am[1] : 'fireplace';
    }
    const bgmVol = _extractNumber(msg, /(?:配乐|bgm|背景音乐)(?:音量)?(?:改成|设为|调到|调成|为)?\s*(\d{1,3})\s*%?/i);
    if (bgmVol !== null && bgmVol >= 0 && bgmVol <= 200) audioPatch.bgmVolume = bgmVol;
    if (/背景(?:原声|视频)?静音|关掉?背景(?:原声|声音)/.test(msg)) audioPatch.bgVideoVolume = 0;
    else {
        const bgVol = _extractNumber(msg, /背景(?:视频|原声)?音量(?:改成|设为|调到|调成|为)?\s*(\d{1,3})\s*%?/i);
        if (bgVol !== null && bgVol >= 0 && bgVol <= 200) audioPatch.bgVideoVolume = bgVol;
    }
    const vVol = _extractNumber(msg, /(?:人声|配音)音量(?:改成|设为|调到|调成|为)?\s*(\d{1,3})\s*%?/i);
    if (vVol !== null && vVol >= 0 && vVol <= 300) audioPatch.voiceVolume = vVol;

    if (Object.keys(audioPatch).length > 0) {
        actions.push({ type: 'set_audio_bgm', ...audioPatch, scope });
        const bits = [];
        if (audioPatch.clearAmbient) bits.push('关闭环境音');
        if (audioPatch.ambientQuery) bits.push(`环境音=${audioPatch.ambientQuery}`);
        if (audioPatch.bgmVolume !== undefined) bits.push(`配乐音量=${audioPatch.bgmVolume}%`);
        if (audioPatch.bgVideoVolume !== undefined) bits.push(`背景原声=${audioPatch.bgVideoVolume}%`);
        if (audioPatch.voiceVolume !== undefined) bits.push(`人声音量=${audioPatch.voiceVolume}%`);
        summarySteps.push(`调节音频与配乐（${bits.join('，')}）`);
    }

    // 10. 无语音固定时长 / 背景缩放
    const paramPatch = {};
    const durVal = _extractNumber(msg, /(?:无语音|固定|统一|视频)?时长(?:统一)?(?:改成|改为|设为|调到|调成|为)?\s*(\d{1,3}(?:\.\d+)?)\s*(?:秒|s\b)/i);
    if (durVal !== null && durVal >= 2 && durVal <= 600) {
        paramPatch.customDuration = durVal;
        paramPatch.loopFill = /循环|补齐|铺满/.test(msg) || true;
    }
    const bgScaleVal = _extractNumber(msg, /(?:背景|画面)缩放(?:改成|改为|设为|调到|调成|为)?\s*(\d{2,3})\s*%?/i);
    if (bgScaleVal !== null && bgScaleVal >= 50 && bgScaleVal <= 300) paramPatch.bgScale = bgScaleVal;
    if (Object.keys(paramPatch).length > 0) {
        actions.push({ type: 'set_batch_params', params: paramPatch, scope });
        const bits = [];
        if (paramPatch.customDuration) bits.push(`无语音固定时长=${paramPatch.customDuration}s（自动循环素材）`);
        if (paramPatch.bgScale) bits.push(`背景缩放=${paramPatch.bgScale}%`);
        summarySteps.push(`更新画面与时长参数（${bits.join('，')}）`);
    }

    // 10b. 导出画质档位 (Reels高质量/medium/low/ultrafast)
    const qualMatch = msg.match(/(?:画质|质量)(?:调成|调到|改成|设为|切换为)?\s*(high|medium|low|ultrafast|高质量|中质量|低质量|极速)/i);
    if (qualMatch) {
        const rawQ = qualMatch[1].toLowerCase();
        const qMap = { high: 'high', '高质量': 'high', medium: 'medium', '中质量': 'medium', low: 'low', '低质量': 'low', ultrafast: 'ultrafast', '极速': 'ultrafast' };
        const targetQ = qMap[rawQ];
        if (targetQ) {
            actions.push({ type: 'set_quality', quality: targetQ });
            summarySteps.push(`切换导出画质为「${targetQ}」`);
        }
    }

    // 11. 画幅比例 (16:9 / 1:1 / 9:16)
    const ratioMatch = msg.match(/(?:切|换|改|转|做)(?:成|为|到)?\s*(16\s*[:：]\s*9|1\s*[:：]\s*1|9\s*[:：]\s*16|横屏|方形|竖屏)/);
    if (ratioMatch) {
        const rawR = ratioMatch[1].replace(/\s+/g, '').replace('：', ':');
        const ratio = (rawR === '横屏' || rawR === '16:9') ? '16:9' : ((rawR === '方形' || rawR === '1:1') ? '1:1' : '9:16');
        actions.push({ type: 'set_aspect_ratio', ratio });
        summarySteps.push(`切换工程画幅比例为 ${ratio}`);
    }

    // 12. 样式作用域切换
    if (/(?:样式作用|作用域|同步范围).*(?:仅本页|仅当前|单条)/.test(msg)) {
        actions.push({ type: 'set_style_scope', styleScope: 'task' });
        summarySteps.push('将样式作用域切为「📄 仅本页」');
    } else if (/(?:样式作用|作用域|同步范围).*(?:本标签|当前标签)/.test(msg)) {
        actions.push({ type: 'set_style_scope', styleScope: 'tab' });
        summarySteps.push('将样式作用域切为「📑 本标签页」');
    } else if (/(?:样式作用|作用域|同步范围).*(?:当前队列|当前分组)/.test(msg)) {
        actions.push({ type: 'set_style_scope', styleScope: 'folder' });
        summarySteps.push('将样式作用域切为「📂 当前队列/分组」');
    } else if (/(?:样式作用|作用域|同步范围).*(?:全部标签|所有标签|全部队列)/.test(msg)) {
        actions.push({ type: 'set_style_scope', styleScope: 'all' });
        summarySteps.push('将样式作用域切为「🌐 全部标签页」');
    }

    // 13. 水印 / AI 署名
    if (/(?:开启|打开|加上|添加).*(?:ai\s*署名|ai-generated|ai水印)/i.test(msg)) {
        actions.push({ type: 'set_watermark', enabled: true, aiSignature: true });
        summarySteps.push('开启右上角「AI-Generated (Audio & Visuals)」合规署名水印');
    } else if (/(?:关闭|去掉|移除|不要).*水印/.test(msg)) {
        actions.push({ type: 'set_watermark', enabled: false });
        summarySteps.push('关闭画面水印');
    }

    // 14. 高风险动作：清理空行 / 清空 / 听译对齐 / 批量导出
    if (/清理.*(?:历史空行|今天之前.*空行|所有空行)/.test(msg)) {
        actions.push({ type: 'clean_historical_empty_rows' });
        summarySteps.push('扫描并清理今日之前的全部历史空白行（今日工程自动保护）');
    } else if (/(?:清理|删除|去掉).*(?:空行|空白行)/.test(msg)) {
        actions.push({ type: 'clean_empty_rows' });
        summarySteps.push('清理当前工作区内的空白行');
    }
    if (/(?:清理|删除|去掉).*(?:空标签|空白标签)/.test(msg)) {
        actions.push({ type: 'clean_empty_tabs' });
        summarySteps.push('清理空白标签页');
    }
    if (/清空(?:全部|当前)?(?:工作区|任务|列表)/.test(msg)) {
        actions.push({ type: 'clear_workspace' });
        summarySteps.push('清空当前工作区任务列表');
    }
    if (/(?:一键|开始|帮我)?(?:听译|对齐字幕|字幕对齐)/.test(msg)) {
        const alignMode = /全部标签|全标签|所有标签/.test(msg) ? 'all_tabs' : (/并发/.test(msg) ? 'concurrent' : 'current');
        const langMatch = msg.match(/(英语|英文|菲律宾语|法语|西班牙语|阿拉伯语|葡语|葡萄牙语|海地语|中文|马来语|印尼语)/);
        const targetCol = /滚动/.test(msg) ? 'scroll_body' : (/卡片|覆层/.test(msg) ? 'overlay_body' : 'auto');
        actions.push({
            type: 'trigger_align',
            mode: alignMode,
            lang: langMatch ? langMatch[1] : '',
            targetCol,
        });
        summarySteps.push(`启动字幕听译对齐（模式：${alignMode}）`);
    }
    if (/(?:开始|一键|启动|立即)?(?:批量)?导出(?:视频|成片|全部)?/.test(msg) && !/怎么导出|导出命名|导出报错/.test(msg)) {
        actions.push({ type: 'start_export', scope });
        summarySteps.push('启动批量视频导出渲染队列');
    }

    if (actions.length > 0) {
        const risk = _classifyRisk(actions);
        const stepBullets = summarySteps.map((s, i) => `${i + 1}. ${s}`).join('\n');
        const reply = risk.requiresConfirm
            ? `已为你整理好执行方案（涉及 **${risk.confirmSummary}**，请确认后再执行）：\n${stepBullets}`
            : `好的，马上为你执行以下调整（支持随时点 **↩️ 一键撤销**）：\n${stepBullets}`;

        if (!quickReplies.length) {
            if (actions.some(a => a.type === 'apply_card_preset')) {
                quickReplies.push('再随机换一款卡片', '打开卡片与小话大图库', '加上圣诞纯净静态边框');
            } else if (actions.some(a => a.type === 'set_decor')) {
                quickReplies.push('再随机换一款圣诞边框', '随机加个圣诞开场效果', '配乐音量调到 20% 且背景静音');
            } else {
                quickReplies.push('体检一下当前工程', '打开卡片与小话大图库', '开始批量导出');
            }
        }

        const nextSnapshot = { ...snapshot };
        for (const act of actions) {
            if (act.type === 'set_quality' && act.quality) nextSnapshot.quality = act.quality;
            if (act.type === 'set_aspect_ratio' && act.ratio) {
                nextSnapshot.aspectRatio = act.ratio;
                nextSnapshot.resolution = act.ratio === '16:9' ? '1920x1080' : (act.ratio === '1:1' ? '1080x1080' : '1080x1920');
            }
        }
        const cliSection = wantsCliGuide ? buildWorkspaceCliGuide(nextSnapshot) : null;

        return {
            reply: cliSection ? `${reply}\n\n---\n\n${cliSection.reply}` : reply,
            cliCommands: cliSection ? cliSection.cliCommands : [],
            actions,
            summarySteps,
            ...risk,
            quickReplies: quickReplies.slice(0, 4),
            state: sessionState,
        };
    }

    if (wantsCliGuide) {
        const cliGuide = buildWorkspaceCliGuide(snapshot);
        return {
            ...cliGuide,
            state: sessionState,
        };
    }

    // 15. 批量表格参数知识问答
    if (/怎么用|什么作用|干嘛的|有什么用|全部参数|有哪些列/.test(lower)) {
        const explained = tableCopilotService.explainBatchTableParameter(msg);
        if (explained) {
            return {
                reply: explained,
                actions: [],
                summarySteps: [],
                riskLevel: 'none',
                requiresConfirm: false,
                quickReplies: ['先帮我体检一下当前工程', '换成奶油小话卡片', '打开卡片与小话大图库'],
                state: sessionState,
            };
        }
    }

    return null;
}

/**
 * 统一入口：POST /api/workspace-copilot/chat
 */
async function chatWithWorkspaceCopilot(payload = {}) {
    const rawMsg = String(payload.message || '').trim();
    const droppedPaths = Array.isArray(payload.droppedPaths)
        ? payload.droppedPaths.map(p => String(p || '').trim()).filter(Boolean)
        : [];
    const imageDataUrl = String(payload.imageDataUrl || '').trim();
    const workspaceSnapshot = (payload.workspaceSnapshot && typeof payload.workspaceSnapshot === 'object')
        ? payload.workspaceSnapshot
        : {};
    const sessionState = (payload.sessionState && typeof payload.sessionState === 'object')
        ? payload.sessionState
        : {};
    const history = Array.isArray(payload.history) ? payload.history.slice(-8) : [];

    // 合并拖入路径到消息里以便扫盘识别
    const combinedMsg = droppedPaths.length > 0 && !droppedPaths.every(p => rawMsg.includes(p))
        ? `${rawMsg}${rawMsg ? '\n' : ''}${droppedPaths.join('\n')}`
        : rawMsg;

    // A. 如果附带了参考截图：直接走 AI 制片导演的视觉模仿引擎！
    if (imageDataUrl && imageDataUrl.startsWith('data:image/')) {
        try {
            const imitated = await aiDirectorService.imitateStyleFromScreenshot({
                imageDataUrl,
                instruction: rawMsg || '精准提取参考截图的排版、底框/卡片、字体配色与高亮风格，并应用到当前批量 Reels',
                useAiCopy: false,
                geminiModel: String(payload.geminiModel || 'gemini-2.5-flash'),
            });
            const recipe = imitated?.recipe || imitated?.styleRecipe || imitated?.imitation || imitated || null;
            const summary = String(imitated?.summary || imitated?.analysis || '已从参考截图提取配色、字体与排版参数').trim();
            const actions = [{
                type: 'apply_imitated_style',
                recipe,
                rawResult: imitated,
                scope: _detectScope(rawMsg),
            }];
            const risk = _classifyRisk(actions);
            return {
                ok: true,
                engine: 'vision-imitate',
                reply: `📸 **已解析你的参考截图风格**\n${summary}\n\n${risk.requiresConfirm ? '将跨全部标签页应用，请确认后执行：' : '已为你直接套用到当前工程（支持 **↩️ 一键撤销**）！'}`,
                summarySteps: ['视觉识别参考截图字体、配色与布局', '套用模仿风格到当前 Reels 预览'],
                actions,
                ...risk,
                quickReplies: ['字号再放大一点', '同步到本标签全部任务', '再打开卡片大图库微调'],
                state: sessionState,
            };
        } catch (err) {
            return {
                ok: true,
                engine: 'vision-fallback',
                reply: `📸 收到参考截图，但视觉分析接口返回了提示：\`${err?.message || err}\`。\n你可以先告诉我这张图接近哪种效果（比如 *“奶油小话卡片”*、*“菲律宾白光字幕”*、*“圣诞静态边框”*），我马上帮你切过去！`,
                summarySteps: [],
                actions: [],
                riskLevel: 'none',
                requiresConfirm: false,
                quickReplies: ['换成奶油小话卡片', '换成菲律宾效果卡片', '打开卡片与小话大图库'],
                state: sessionState,
            };
        }
    }

    // B. 如果存在未完成的表格配对确认（如 10套音频 vs 13套素材）或消息包含本地文件夹/CSV 建表请求 → 交给 table-copilot！
    const extractedPaths = tableCopilotService.extractLocalPathsFromMessage(combinedMsg);
    const looksLikeTableBuilder = Boolean(
        sessionState?.tableSession?.pendingFolderPair
        || extractedPaths.length > 0
        || droppedPaths.length > 0
        || /(?:音频在这|素材在这|套装|混音|重复利用音频|csv|tsv|按顺序填|导入总表|开发者填表)/i.test(combinedMsg)
    );
    if (looksLikeTableBuilder) {
        const tableRes = await tableCopilotService.chatWithTableCopilot({
            message: combinedMsg,
            history,
            tableSummary: workspaceSnapshot.tableSummary || {},
            sessionState: sessionState.tableSession || {},
            geminiModel: payload.geminiModel,
        });
        const nextSession = {
            ...sessionState,
            tableSession: tableRes.state || {},
        };
        const subActions = Array.isArray(tableRes.actions) ? tableRes.actions : [];
        if (subActions.length > 0) {
            const wrapped = [{
                type: 'table_copilot_actions',
                actions: subActions,
            }];
            const risk = _classifyRisk(wrapped);
            // 建表/导入 CSV 一律视为高风险或按分级返回
            return {
                ok: true,
                engine: `table-copilot:${tableRes.engine || 'deterministic'}`,
                reply: String(tableRes.reply || '已生成批量表格操作方案'),
                summarySteps: subActions.map(a => `批量表格操作：${a.type}`),
                actions: wrapped,
                riskLevel: risk.riskLevel === 'none' ? 'low' : risk.riskLevel,
                requiresConfirm: Boolean(tableRes.needsConfirm || risk.requiresConfirm),
                confirmSummary: risk.confirmSummary || '批量写入表格与标签页数据',
                quickReplies: Array.isArray(tableRes.quickReplies) ? tableRes.quickReplies : [],
                state: nextSession,
            };
        }
        return {
            ok: true,
            engine: `table-copilot:${tableRes.engine || 'deterministic'}`,
            reply: String(tableRes.reply || ''),
            summarySteps: [],
            actions: [],
            riskLevel: 'none',
            requiresConfirm: false,
            quickReplies: Array.isArray(tableRes.quickReplies) ? tableRes.quickReplies : [],
            state: nextSession,
        };
    }

    // C. 本地确定性多意图大脑（0 延迟、100% 精准）
    const det = planDeterministicWorkspaceActions(combinedMsg, workspaceSnapshot, sessionState);
    if (det) {
        return { ok: true, engine: 'deterministic', ...det };
    }

    // D. 统一大模型接管：优先复用 AI Agent 已配置的 OpenAI / Claude / DeepSeek / Ollama；否则走已配置 Gemini Key
    if (combinedMsg.length >= 2) {
        const histTxt = history.slice(-6)
            .map(h => `${h.role === 'user' ? '用户' : '助手'}: ${String(h.text || '').slice(0, 260)}`)
            .join('\n');
        const unifiedPrompt = `你是 VideoKit 统一侧边栏 AI 调参助手（整合了 AI Agent、AI 导演、批量 Reels 助手与 CLI 命令联动；目前标注为研发中，侧重帮用户快速调节视频与渲染参数）。

当前工作区实时状态：
- 当前标签页：${workspaceSnapshot.activeTabName || '默认'}（共 ${workspaceSnapshot.tabCount || 1} 个标签，当前 ${workspaceSnapshot.taskCount || 0} 条任务，空行 ${workspaceSnapshot.emptyRowCount || 0} 条）
- 画面比例：${workspaceSnapshot.aspectRatio || '9:16'}（${workspaceSnapshot.resolution || '1080x1920'}），画质：${workspaceSnapshot.quality || 'low'}，样式作用域：${workspaceSnapshot.styleScope || 'folder'}
- 覆层现状：卡片/小话 ${workspaceSnapshot.hasCardCount || 0} 条，滚动字幕 ${workspaceSnapshot.hasScrollCount || 0} 条，边框点缀 ${workspaceSnapshot.hasDecorCount || 0} 条，开场 ${workspaceSnapshot.hasIntroCount || 0} 条
- 内置卡片与小话预设总数：${workspaceSnapshot.cardPresetCount || 111} 款（含 18 款爆款小话、15 款精调祷告卡、34 套团队平铺、圣诞、菲律宾、笔刷）

近期对话：
${histTxt || '(首轮对话)'}

用户说：${JSON.stringify(combinedMsg)}

请严格仅返回合法 JSON（不要 Markdown 代码块）：
{
  "reply": "简洁、专业、友善的中文回复（可带适量 Markdown 重点与项目符号）",
  "summarySteps": ["若包含可执行操作，列出简短步骤；纯对话则空数组"],
  "actions": [
    // 支持的动作（若纯对话/写文案则留空数组 []）：
    // {"type":"apply_card_preset","category":"all|xiaohua|prayer|team_flat|christmas|ph|brush","query":"关键词","random":false,"preserveText":true,"scope":"current|task|tab|all_tabs"}
    // {"type":"add_overlay","kind":"xiaohua|textcard|scroll"}
    // {"type":"set_decor","mode":"preset|random|clear","theme":"all|xmas|frame|dynamic_frame|sacred_stars|atmosphere","kind":"all|static_border|animated_border|particle_fx","cleanBorder":true,"scope":"current|tab|all_tabs"}
    // {"type":"set_sticker","mode":"preset|random|clear","category":"ALL|__local_gif__|圣诞静态贴纸|圣夜信仰|跨年2027","scope":"current|tab|all_tabs"}
    // {"type":"set_intro","mode":"preset|random|clear","category":"ALL|christmas_all|nye_2027|curtain|dove|doors|frost|ring","scope":"current|tab|all_tabs"}
    // {"type":"set_cta","mode":"preset|clear","query":"xmas|inline|frosted|"}
    // {"type":"set_scroll_preset","mode":"preset|random","query":"","scope":"current|tab|all_tabs"}
    // {"type":"set_subtitle_style","fontsize":52,"deltaFontsize":0,"uppercase":false,"color":"#FFFFFF","highlightColor":"#FFD700","presetMode":"preset|random","presetQuery":"","scope":"current|tab|all_tabs"}
    // {"type":"set_audio_bgm","ambientQuery":"壁炉|雨声|风雪|","clearAmbient":false,"bgmVolume":20,"bgVideoVolume":0,"voiceVolume":100,"scope":"current|tab|all_tabs"}
    // {"type":"set_batch_params","params":{"customDuration":10,"bgScale":105},"scope":"current|tab|all_tabs"}
    // {"type":"set_aspect_ratio","ratio":"9:16|16:9|1:1"}
    // {"type":"set_style_scope","styleScope":"task|tab|folder|all"}
    // {"type":"set_watermark","enabled":true,"aiSignature":true}
    // {"type":"open_panel","target":"card_gallery|card_drawer|batch_table|ai_director|agent_settings"}
    // 高风险动作（系统会自动转确认卡）：
    // {"type":"clean_empty_rows"} | {"type":"clean_empty_tabs"} | {"type":"clean_historical_empty_rows"} | {"type":"clear_workspace"} | {"type":"trigger_align","mode":"current|all_tabs","lang":"英语","targetCol":"auto"} | {"type":"start_export"}
  ],
  "quickReplies": ["2~3 条简短中文后续建议"]
}`;

        let agentPrivacyMode = 'local_strict';
        let matchedSkillsNote = '';
        let memorySummaryNote = '';
        try {
            const agentSkillsSvc = require('./agentSkills');
            const agentMemSvc = require('./agentMemory');
            const matchedSk = agentSkillsSvc.matchSkillsForText(combinedMsg);
            if (matchedSk.length) matchedSkillsNote = matchedSk.map(s => `📚 已匹配本地 Skill：**${s.name}**`).join(' · ');
            const relMem = agentMemSvc.queryRelevantMemory(combinedMsg);
            if (relMem.lessonsCount || relMem.rulesCount) {
                memorySummaryNote = `🧠 本地记忆库：${relMem.rulesCount} 条规则 / ${relMem.lessonsCount} 条自愈经验`;
            }
        } catch (_) {}

        try {
            const aiAgentSettings = require('./aiAgentSettings');
            const { isLoopbackUrl, createPathRedactionSession } = require('./aiPrivacyGuard');
            const llmSvc = _getAiAgentLlm();
            const agentCfg = aiAgentSettings.loadAiAgentConfig();
            agentPrivacyMode = agentCfg.privacyMode || 'local_strict';
            const runtimeCfg = llmSvc ? llmSvc.resolveRuntimeLlmConfig(agentCfg, { settingsService }) : null;
            const allowEndpoint = runtimeCfg?.isConfigured && (
                agentPrivacyMode !== aiAgentSettings.PRIVACY_MODES.LOCAL_STRICT
                || (runtimeCfg.protocol !== 'gemini' && isLoopbackUrl(runtimeCfg.baseUrl))
            );
            let ollamaReady = true;
            if (allowEndpoint && runtimeCfg.providerPreset === 'ollama' && llmSvc.probeLocalOllama) {
                const probe = await llmSvc.probeLocalOllama(runtimeCfg.baseUrl);
                ollamaReady = Boolean(probe?.available);
            }
            if (llmSvc && allowEndpoint && ollamaReady && runtimeCfg.protocol !== 'gemini') {
                const pSession = !isLoopbackUrl(runtimeCfg.baseUrl) ? createPathRedactionSession() : null;
                const outgoingPrompt = pSession ? pSession.sanitizeText(unifiedPrompt) : unifiedPrompt;
                const turn = await llmSvc.generateAgentTurn({
                    config: runtimeCfg,
                    messages: [{ role: 'user', content: outgoingPrompt }],
                    tools: [],
                    timeoutMs: 30000,
                    deps: { privacySession: pSession },
                });
                const rawTxt = String(turn?.text || turn?.content || '').trim();
                const jm = rawTxt.match(/\{[\s\S]*\}/);
                const parsed = JSON.parse(jm ? jm[0] : rawTxt);
                if (parsed && typeof parsed === 'object' && parsed.reply) {
                    const aiActions = Array.isArray(parsed.actions) ? parsed.actions : [];
                    const risk = _classifyRisk(aiActions);
                    return {
                        ok: true,
                        engine: `agent-llm:${isLoopbackUrl(runtimeCfg.baseUrl) ? 'local-ollama' : runtimeCfg.protocol}`,
                        privacyMode: agentPrivacyMode,
                        reply: String(pSession ? pSession.restoreAliasesInText(parsed.reply) : parsed.reply),
                        summarySteps: Array.isArray(parsed.summarySteps) ? parsed.summarySteps : [],
                        actions: aiActions,
                        ...risk,
                        quickReplies: Array.isArray(parsed.quickReplies) ? parsed.quickReplies.slice(0, 4) : [],
                        state: sessionState,
                    };
                }
            }
        } catch (agentErr) {
            console.warn('[WorkspaceCopilot] AI Agent LLM fallback:', agentErr?.message || agentErr);
        }

        // Strict local privacy mode NEVER silently sends desktop data to external Gemini keys
        if (agentPrivacyMode === 'local_strict') {
            const notes = [matchedSkillsNote, memorySummaryNote].filter(Boolean).join('\n');
            return {
                ok: true,
                engine: 'local-privacy-deterministic',
                privacyMode: 'local_strict',
                reply: `🔒 **纯本地隐私模式运行中（未向任何外网免费/云端 API 发送电脑信息）**\n\n收到你的消息「${combinedMsg.slice(0, 60)}${combinedMsg.length > 60 ? '...' : ''}」\n${notes ? `\n${notes}\n` : ''}\n你可以直接让我执行本机确定性操作，或开启本机 **Ollama** 进行本地自然语言推理：\n- 🎛️ *“T字幕字号改到 56”* / *“换成奶油小话卡片”* / *“加小兔子把6改成7的创意动画”*\n- ⌨️ *“生成当前参数的 CLI 命令”*\n- ✅ *“先帮我体检一下当前工程”*`,
                summarySteps: [],
                actions: [],
                riskLevel: 'none',
                requiresConfirm: false,
                quickReplies: [
                    '先帮我体检一下当前工程',
                    '生成当前参数的 CLI 命令',
                    '加个小兔子把6改成7的创意动画',
                    '加上圣诞纯净静态边框',
                ],
                state: sessionState,
            };
        }

        let geminiKeys = [];
        try { geminiKeys = settingsService.loadGeminiKeys() || []; } catch (_) {}
        if (geminiKeys.length > 0) {
            try {
                const { createPathRedactionSession } = require('./aiPrivacyGuard');
                const pSession = createPathRedactionSession();
                const resp = await geminiService.callWithRetry(geminiKeys, String(payload.geminiModel || 'gemini-2.5-flash'), {
                    contents: [{ role: 'user', parts: [{ text: pSession.sanitizeText(unifiedPrompt) }] }],
                }, 1);
                const rawTxt = String(resp?.text || '').trim();
                const jm = rawTxt.match(/\{[\s\S]*\}/);
                const parsed = JSON.parse(jm ? jm[0] : rawTxt);
                if (parsed && typeof parsed === 'object' && parsed.reply) {
                    const aiActions = Array.isArray(parsed.actions) ? parsed.actions : [];
                    const risk = _classifyRisk(aiActions);
                    return {
                        ok: true,
                        engine: 'gemini',
                        reply: String(parsed.reply),
                        summarySteps: Array.isArray(parsed.summarySteps) ? parsed.summarySteps : [],
                        actions: aiActions,
                        ...risk,
                        quickReplies: Array.isArray(parsed.quickReplies) ? parsed.quickReplies.slice(0, 4) : [],
                        state: sessionState,
                    };
                }
            } catch (err) {
                console.warn('[WorkspaceCopilot] Gemini fallback:', err?.message || err);
            }
        }
    }

    // E. 兜底友好引导（无 Key 或非结构化闲聊）
    return {
        ok: true,
        engine: 'deterministic-fallback',
        reply: `收到你的消息「${combinedMsg.slice(0, 60)}${combinedMsg.length > 60 ? '...' : ''}」\n\n当前侧边栏已合并 **AI Agent / AI 导演 / Reels 助手 / CLI 命令**（🚧 功能开发中：目前优先用于侧边栏辅助调节参数）：\n- 🎛️ **参数调节**：*“T字幕字号改到 56”* / *“换成奶油小话卡片”* / *“配乐音量 20% 背景静音”* / *“无语音时长 10 秒循环”*\n- ✨ **边框与开场**：*“加圣诞纯净静态边框不要粒子”* / *“随机配圣诞开场效果”*\n- ⌨️ **CLI 命令行联动**：*“生成当前参数的 CLI 命令”*\n- 📸 **AI 导演看图/建套装**：直接 **Ctrl+V 粘贴截图** 或拖入素材文件夹，也可点上方「🎬 导演墙」打开 20 宫格视图`,
        summarySteps: [],
        actions: [],
        riskLevel: 'none',
        requiresConfirm: false,
        quickReplies: [
            '先帮我体检一下当前工程',
            '生成当前参数的 CLI 命令',
            '换成奶油小话卡片',
            '加上圣诞纯净静态边框',
        ],
        state: sessionState,
    };
}

module.exports = {
    HIGH_RISK_TYPES,
    classifyRisk: _classifyRisk,
    buildWorkspaceDiagnosis: _buildWorkspaceDiagnosis,
    buildWorkspaceCliGuide,
    planDeterministicWorkspaceActions,
    chatWithWorkspaceCopilot,
};
