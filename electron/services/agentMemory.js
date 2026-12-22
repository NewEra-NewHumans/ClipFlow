'use strict';

/**
 * VideoKit Local Agent Memory & Task Ledger (`electron/services/agentMemory.js`) — System 03 & 07
 *
 * Pure local JSON storage (`<backendDir>/agent_memory_v2.json`):
 *   - Long-term Preferences & Rules
 *   - Experience / QA Self-Heal Lessons (reusable across batches without LLM retraining)
 *   - Persistent Task Run Ledger (track completed/failed items & resume across restarts)
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MEMORY_FILENAME = 'agent_memory_v2.json';

function _getMemoryFilePath(deps = {}) {
    if (deps.memoryFilePath) return deps.memoryFilePath;
    const backendDir = deps.backendDir || (() => {
        try { return require('./settings').getBackendDir(); } catch (_) { return process.cwd(); }
    })();
    return path.join(backendDir, MEMORY_FILENAME);
}

function loadAgentMemory(deps = {}) {
    const empty = {
        version: 2,
        updatedAt: '',
        preferences: {
            privacyMode: 'local_strict',
            rules: [],
        },
        experienceLessons: [],
        taskRuns: [],
    };
    const fp = _getMemoryFilePath(deps);
    try {
        if (!fs.existsSync(fp)) return empty;
        const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'));
        if (!parsed || typeof parsed !== 'object') return empty;
        return {
            version: 2,
            updatedAt: String(parsed.updatedAt || ''),
            preferences: {
                privacyMode: parsed.preferences?.privacyMode || 'local_strict',
                rules: Array.isArray(parsed.preferences?.rules) ? parsed.preferences.rules : [],
            },
            experienceLessons: Array.isArray(parsed.experienceLessons) ? parsed.experienceLessons : [],
            taskRuns: Array.isArray(parsed.taskRuns) ? parsed.taskRuns : [],
        };
    } catch (_) {
        return empty;
    }
}

function saveAgentMemory(mem, deps = {}) {
    const fp = _getMemoryFilePath(deps);
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    const next = {
        version: 2,
        updatedAt: new Date().toISOString(),
        preferences: {
            privacyMode: mem?.preferences?.privacyMode || 'local_strict',
            rules: Array.isArray(mem?.preferences?.rules) ? mem.preferences.rules.slice(-80) : [],
        },
        experienceLessons: Array.isArray(mem?.experienceLessons) ? mem.experienceLessons.slice(-120) : [],
        taskRuns: Array.isArray(mem?.taskRuns) ? mem.taskRuns.slice(-40) : [],
    };
    const tmp = `${fp}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8');
    fs.renameSync(tmp, fp);
    return next;
}

function addPreferenceRule(ruleText, category = 'general', deps = {}) {
    const clean = String(ruleText || '').trim();
    if (!clean) throw new Error('规则内容不能为空');
    const mem = loadAgentMemory(deps);
    const exists = mem.preferences.rules.some(r => r.text === clean);
    if (!exists) {
        mem.preferences.rules.push({
            id: `rule_${crypto.randomUUID().slice(0, 8)}`,
            text: clean,
            category: String(category || 'general'),
            createdAt: new Date().toISOString(),
        });
    }
    return saveAgentMemory(mem, deps);
}

function recordExperienceLesson({ category = 'qa_autofix', pattern = '', fixApplied = '', detail = '' } = {}, deps = {}) {
    const pat = String(pattern || '').trim();
    const fix = String(fixApplied || '').trim();
    if (!pat && !fix) return loadAgentMemory(deps);
    const mem = loadAgentMemory(deps);
    const hit = mem.experienceLessons.find(l => l.pattern === pat && l.fixApplied === fix);
    if (hit) {
        hit.count = Number(hit.count || 1) + 1;
        hit.detail = String(detail || hit.detail || '');
        hit.updatedAt = new Date().toISOString();
    } else {
        mem.experienceLessons.push({
            id: `exp_${crypto.randomUUID().slice(0, 8)}`,
            category: String(category || 'qa_autofix'),
            pattern: pat,
            fixApplied: fix,
            detail: String(detail || ''),
            count: 1,
            updatedAt: new Date().toISOString(),
        });
    }
    return saveAgentMemory(mem, deps);
}

function startOrUpdateTaskRun({
    runId = '',
    goal = '',
    status = 'running',
    totalCount = 0,
    completedItems = [],
    failedItems = [],
    notes = '',
} = {}, deps = {}) {
    const mem = loadAgentMemory(deps);
    const id = String(runId || `run_${crypto.randomUUID().slice(0, 8)}`);
    let run = mem.taskRuns.find(r => r.runId === id);
    const now = new Date().toISOString();
    if (!run) {
        run = {
            runId: id,
            goal: String(goal || '批量制片任务'),
            status,
            totalCount: Number(totalCount) || 0,
            completedItems: Array.isArray(completedItems) ? completedItems : [],
            failedItems: Array.isArray(failedItems) ? failedItems : [],
            notes: String(notes || ''),
            createdAt: now,
            updatedAt: now,
        };
        mem.taskRuns.push(run);
    } else {
        if (goal) run.goal = String(goal);
        if (status) run.status = status;
        if (totalCount !== undefined) run.totalCount = Number(totalCount) || run.totalCount;
        if (Array.isArray(completedItems)) run.completedItems = completedItems;
        if (Array.isArray(failedItems)) run.failedItems = failedItems;
        if (notes !== undefined) run.notes = String(notes);
        run.updatedAt = now;
    }
    saveAgentMemory(mem, deps);
    return run;
}

function queryRelevantMemory(queryText = '', deps = {}) {
    const mem = loadAgentMemory(deps);
    const q = String(queryText || '').toLowerCase();
    const tokens = q.split(/[\s，,。；;]+/).filter(t => t.length >= 2);
    const scoreText = (txt) => {
        const lower = String(txt || '').toLowerCase();
        let s = 0;
        for (const tok of tokens) {
            if (lower.includes(tok)) s += 2;
        }
        return s;
    };

    const topRules = [...mem.preferences.rules]
        .sort((a, b) => scoreText(b.text) - scoreText(a.text))
        .slice(0, 5);
    const topLessons = [...mem.experienceLessons]
        .sort((a, b) => (scoreText(b.pattern + b.fixApplied) * 10 + (b.count || 1)) - (scoreText(a.pattern + a.fixApplied) * 10 + (a.count || 1)))
        .slice(0, 5);
    const pendingRuns = mem.taskRuns.filter(r => r.status === 'running' || r.status === 'paused' || (Array.isArray(r.failedItems) && r.failedItems.length > 0)).slice(-3);

    return {
        privacyMode: mem.preferences.privacyMode || 'local_strict',
        rulesCount: mem.preferences.rules.length,
        lessonsCount: mem.experienceLessons.length,
        runsCount: mem.taskRuns.length,
        rules: topRules,
        lessons: topLessons,
        pendingRuns,
    };
}

function formatMemoryContextBlock(summary) {
    if (!summary) return '';
    const lines = [];
    if (Array.isArray(summary.rules) && summary.rules.length) {
        lines.push('【长期偏好记忆】');
        for (const r of summary.rules) lines.push(`- ${r.text}`);
    }
    if (Array.isArray(summary.lessons) && summary.lessons.length) {
        lines.push('【历史避坑经验】');
        for (const l of summary.lessons) lines.push(`- ${l.pattern} → ${l.fixApplied}（累计 ${l.count || 1} 次）`);
    }
    if (Array.isArray(summary.pendingRuns) && summary.pendingRuns.length) {
        lines.push('【待完成/失败待重跑账本】');
        for (const run of summary.pendingRuns) {
            lines.push(`- [${run.runId}] ${run.goal}：已完成 ${run.completedItems?.length || 0}/${run.totalCount || '?'}，待重跑 ${run.failedItems?.length || 0}`);
        }
    }
    return lines.join('\n');
}

module.exports = {
    MEMORY_FILENAME,
    loadAgentMemory,
    saveAgentMemory,
    addPreferenceRule,
    recordExperienceLesson,
    startOrUpdateTaskRun,
    queryRelevantMemory,
    formatMemoryContextBlock,
};
