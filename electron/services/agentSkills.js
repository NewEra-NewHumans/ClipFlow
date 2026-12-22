'use strict';

/**
 * VideoKit Local Skills Engine (`electron/services/agentSkills.js`) — System 04
 *
 * Manages reusable, human-readable Markdown production Skills (`SKILL.md` / `*.md`)
 * stored 100% locally in `<backendDir>/agent_skills/`. Zero cloud training or remote API needed.
 */

const fs = require('fs');
const path = require('path');

const SKILLS_DIRNAME = 'agent_skills';

const DEFAULT_BUILTIN_SKILLS = [
    {
        id: 'local-privacy-first',
        name: '纯本地隐私与零外传规范',
        triggers: ['隐私', '本地', 'ollama', '离线', '不外传', '电脑信息'],
        enabled: true,
        builtin: true,
        goal: '优先使用本地规则引擎、FFmpeg、本地记忆库和本机 Ollama（127.0.0.1），严禁将用户电脑盘符路径、用户名或素材列表外发至第三方免费或云端 API。',
        steps: [
            '1. 所有目录扫描、音频对齐、字体安全区和亮度检查优先在本地代码闭环完成。',
            '2. 若需自然语言推理，仅调用本机 Ollama（127.0.0.1:11434）；若用户切为云端模式，先将本地路径替换为匿名代号 `[LOCAL_DIR_n]`。',
        ],
        forbidden: [
            '禁止在 strict_local 模式下访问任何非回环外部大模型 API。',
            '禁止在系统提示词或日志中明文拼接用户真实 API Key 或系统用户名。',
        ],
        acceptance: '所有本地路径不离开本机，高风险操作（清空/全局覆盖/导出）前弹出人工确认。',
    },
    {
        id: 'xmas-2027-creative',
        name: '2026→2027 圣诞与跨年创意动画规范',
        triggers: ['圣诞', '2026', '2027', '6改7', '兔子', '小鹿', '亮灯', '跨年', '日历', '双手', '11:11', '贴纸'],
        enabled: true,
        builtin: true,
        goal: '为圣诞/跨年主题短视频匹配纯静态圣诞边框（无杂乱粒子）与高互动故事贴纸（如小兔子换6改7、小鹿撞圣诞树亮灯、FB点阵翻页日历、鎏金双手捧2027），兼顾文案清晰可读。',
        steps: [
            '1. 边框优先匹配 xmas 静态边框或纯净无粒子模式；滚动文字框避免白底撞色。',
            '2. 2026→2027 变字动画优先推荐 `story_rabbit_swap_67`（支持自定义 from/to）及 FB 点阵日历/捧手系列（`story_fb_calendar_flip_2027`、`story_fb_hands_cradle_2027`、`story_fb_jan1_1111_calendar`、`story_fb_math_2027_11`）；圣诞互动优先推荐 `story_deer_bump_tree_lights`、`story_santa_chimney_lights`。',
            '3. 多套音频配多套素材时按循环补齐原则配平每行时长。',
        ],
        forbidden: [
            '避免将亮色圣诞卡片直接压在亮雪地素材上而不加护底蒙版。',
        ],
        acceptance: '通过 5 项本地质检：对比度安全、安全区不裁切、短素材自动循环补齐。',
    },
    {
        id: 'north-america-prayer',
        name: '北美爆款祷告 / 小话卡片制片规范',
        triggers: ['祷告', '祈祷', '天堂', '圣经', 'amen', '小话', '奶油', '菲律宾'],
        enabled: true,
        builtin: true,
        goal: '产出视觉统一、句式节奏自然、高可读性的英语/多语种祝福与祈祷短视频配置。',
        steps: [
            '1. 亮色背景（中心亮度 >=150）必须开启深色护底或粗描边防撞色。',
            '2. 祈祷正文结尾保持礼貌收束（如 Amen.），同批次每条开头 Hook 去重避免雷同。',
            '3. 字幕匹配率 >=85% 自动确认，低于 85% 保留待复核或自动切换高精度模型重试。',
        ],
        forbidden: [
            '禁止在无对应声源下保留过长黑屏尾帧。',
        ],
        acceptance: '画幅比例（9:16/16:9/1:1）安全区内字体居中完整、声画时长一致。',
    },
];

function _getDefaultSkillsDir(deps = {}) {
    if (deps.skillsDir) return deps.skillsDir;
    const backendDir = deps.backendDir || (() => {
        try { return require('./settings').getBackendDir(); } catch (_) { return process.cwd(); }
    })();
    return path.join(backendDir, SKILLS_DIRNAME);
}

function _slugifyId(raw) {
    const clean = String(raw || '').trim().toLowerCase()
        .replace(/[^a-z0-9_\-\u4e00-\u9fa5]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 64);
    return clean || `skill-${Date.now().toString(36)}`;
}

function serializeSkillToMarkdown(skill) {
    const triggers = Array.isArray(skill.triggers) ? skill.triggers : String(skill.triggers || '').split(/[|,，\s]+/).filter(Boolean);
    const steps = Array.isArray(skill.steps) ? skill.steps : String(skill.steps || '').split(/\r?\n/).filter(Boolean);
    const forbidden = Array.isArray(skill.forbidden) ? skill.forbidden : String(skill.forbidden || '').split(/\r?\n/).filter(Boolean);
    return [
        '---',
        `id: ${skill.id}`,
        `name: ${skill.name}`,
        `triggers: ${triggers.join(', ')}`,
        `enabled: ${skill.enabled !== false ? 'true' : 'false'}`,
        `builtin: ${skill.builtin ? 'true' : 'false'}`,
        '---',
        '',
        '## 目标',
        String(skill.goal || '').trim(),
        '',
        '## 执行步骤',
        ...steps.map(s => `- ${String(s).replace(/^[-•\s]+/, '').trim()}`),
        '',
        '## 禁止事项',
        ...(forbidden.length ? forbidden.map(f => `- ${String(f).replace(/^[-•\s]+/, '').trim()}`) : ['- 无']),
        '',
        '## 验收标准',
        String(skill.acceptance || '通过本地质检闭环。').trim(),
        '',
    ].join('\n');
}

function parseSkillMarkdown(rawMd, fallbackId = '') {
    const text = String(rawMd || '');
    const meta = {};
    let body = text;
    const fmMatch = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
    if (fmMatch) {
        body = fmMatch[2] || '';
        for (const line of fmMatch[1].split(/\r?\n/)) {
            const idx = line.indexOf(':');
            if (idx > 0) {
                meta[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
            }
        }
    }

    const section = (heading) => {
        const re = new RegExp(`##\\s*${heading}\\s*\\r?\\n([\\s\\S]*?)(?=\\r?\\n##\\s|$)`, 'i');
        const m = body.match(re);
        return m ? m[1].trim() : '';
    };
    const toLines = (txt) => txt.split(/\r?\n/).map(l => l.replace(/^[-•]\s*/, '').trim()).filter(Boolean);

    const id = _slugifyId(meta.id || fallbackId);
    return {
        id,
        name: meta.name || fallbackId || id,
        triggers: String(meta.triggers || '').split(/[,，|]+/).map(s => s.trim()).filter(Boolean),
        enabled: meta.enabled !== 'false',
        builtin: meta.builtin === 'true',
        goal: section('目标') || body.slice(0, 180).trim(),
        steps: toLines(section('执行步骤')),
        forbidden: toLines(section('禁止事项')).filter(l => l !== '无'),
        acceptance: section('验收标准') || '通过本地质检闭环。',
    };
}

function ensureDefaultSkills(deps = {}) {
    const dir = _getDefaultSkillsDir(deps);
    fs.mkdirSync(dir, { recursive: true });
    const existing = fs.readdirSync(dir).filter(f => f.endsWith('.md'));
    if (existing.length === 0) {
        for (const sk of DEFAULT_BUILTIN_SKILLS) {
            fs.writeFileSync(path.join(dir, `${sk.id}.md`), serializeSkillToMarkdown(sk), 'utf8');
        }
    }
    return dir;
}

function listSkills(deps = {}) {
    const dir = ensureDefaultSkills(deps);
    const files = fs.readdirSync(dir).filter(f => f.endsWith('.md')).sort();
    const out = [];
    for (const f of files) {
        try {
            const raw = fs.readFileSync(path.join(dir, f), 'utf8');
            const parsed = parseSkillMarkdown(raw, path.basename(f, '.md'));
            out.push({ ...parsed, filePath: path.join(dir, f) });
        } catch (_) {}
    }
    return out;
}

function saveSkill(payload = {}, deps = {}) {
    const dir = ensureDefaultSkills(deps);
    const id = _slugifyId(payload.id || payload.name);
    const skill = {
        id,
        name: String(payload.name || id).trim(),
        triggers: Array.isArray(payload.triggers) ? payload.triggers : String(payload.triggers || '').split(/[,，|]+/).map(s => s.trim()).filter(Boolean),
        enabled: payload.enabled !== false,
        builtin: Boolean(payload.builtin),
        goal: String(payload.goal || '').trim(),
        steps: Array.isArray(payload.steps) ? payload.steps : String(payload.steps || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean),
        forbidden: Array.isArray(payload.forbidden) ? payload.forbidden : String(payload.forbidden || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean),
        acceptance: String(payload.acceptance || '通过本地质检闭环。').trim(),
    };
    const fp = path.join(dir, `${id}.md`);
    fs.writeFileSync(fp, serializeSkillToMarkdown(skill), 'utf8');
    return { ...skill, filePath: fp };
}

function deleteSkill(skillId, deps = {}) {
    const dir = ensureDefaultSkills(deps);
    const id = _slugifyId(skillId);
    const fp = path.join(dir, `${id}.md`);
    if (fs.existsSync(fp)) {
        fs.unlinkSync(fp);
        return { ok: true, deleted: id };
    }
    return { ok: false, deleted: id };
}

function matchSkillsForText(queryText, deps = {}) {
    const q = String(queryText || '').toLowerCase();
    const all = listSkills(deps).filter(s => s.enabled !== false);
    const scored = [];
    for (const sk of all) {
        let score = 0;
        if (sk.id === 'local-privacy-first') score += 1; // Always include core privacy skill lightly
        for (const trig of (sk.triggers || [])) {
            const t = String(trig || '').toLowerCase();
            if (t && q.includes(t)) score += 10;
        }
        if (q.includes(sk.name.toLowerCase())) score += 8;
        if (score > 0) scored.push({ skill: sk, score });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 3).map(x => x.skill);
}

function formatSkillsContextBlock(skills = []) {
    if (!Array.isArray(skills) || !skills.length) return '';
    return skills.map(sk => [
        `【Skill：${sk.name}】`,
        `目标：${sk.goal}`,
        sk.steps.length ? `步骤：${sk.steps.join(' / ')}` : '',
        sk.forbidden.length ? `禁忌：${sk.forbidden.join('；')}` : '',
        sk.acceptance ? `验收：${sk.acceptance}` : '',
    ].filter(Boolean).join('\n')).join('\n\n');
}

module.exports = {
    SKILLS_DIRNAME,
    DEFAULT_BUILTIN_SKILLS,
    ensureDefaultSkills,
    listSkills,
    saveSkill,
    deleteSkill,
    matchSkillsForText,
    formatSkillsContextBlock,
    serializeSkillToMarkdown,
    parseSkillMarkdown,
};
