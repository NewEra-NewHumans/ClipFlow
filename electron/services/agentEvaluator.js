'use strict';

/**
 * VideoKit Local Evaluator & Self-Heal Feedback Loop (`electron/services/agentEvaluator.js`) — System 06 & 08
 *
 * Runs 100% locally with ZERO remote LLM cost:
 *   1. Pre-export deterministic QA + multi-pass auto-heal loop (contrast collision, safe-zone,
 *      duration loop coverage, missing file audit, hook deduplication).
 *   2. Automatically logs every auto-fix pattern into `agentMemory` as reusable experience.
 *   3. Optional post-render MP4 stream & sanity verification via local `ffprobe`.
 */

const fs = require('fs');
const agentMemory = require('./agentMemory');

function evaluateAndHealTasksLocal(tasks = [], options = {}, deps = {}) {
    const aiDirector = deps.aiDirectorService || require('./ai-director');
    const maxLoops = Math.min(3, Math.max(1, Number(options.maxLoops) || 2));
    const inputList = Array.isArray(tasks) ? JSON.parse(JSON.stringify(tasks)) : [];
    const totalLoopsRun = [];
    let lastSummary = null;

    for (let pass = 1; pass <= maxLoops; pass++) {
        const qa = aiDirector.inspectAndHealBatchTasks(inputList);
        lastSummary = qa;
        const passFixes = [];
        for (let i = 0; i < inputList.length; i++) {
            const fixes = inputList[i]?._qaReport?.autoFixes || [];
            for (const f of fixes) {
                passFixes.push({ index: i + 1, title: inputList[i]?.title || `#${i + 1}`, fix: f });
            }
        }
        totalLoopsRun.push({
            pass,
            avgScore: qa?.avgScore ?? 100,
            passedCount: qa?.passedCount ?? inputList.length,
            autoFixedCount: qa?.autoFixedCount ?? 0,
            fixes: passFixes,
        });

        // Record learned experience lessons cleanly into local Memory
        for (const pf of passFixes) {
            try {
                agentMemory.recordExperienceLesson({
                    category: 'evaluator_self_heal',
                    pattern: pf.fix.includes('亮色') ? '亮色背景与浅色文字撞色风险' : (pf.fix.includes('安全区') ? '字幕/滚动框超出画幅安全区' : '短素材未开启循环补齐'),
                    fixApplied: pf.fix,
                    detail: `任务「${pf.title}」第 ${pass} 轮本地自愈`,
                }, deps);
            } catch (_) {}
        }

        // Stop early once everything passes cleanly without new fixes needed
        if ((qa?.warnCount || 0) === 0 && (passFixes.length === 0 || pass >= 2)) {
            break;
        }
    }

    const failedItems = [];
    const completedItems = [];
    for (let i = 0; i < inputList.length; i++) {
        const t = inputList[i];
        const rep = t?._qaReport || {};
        if ((rep.score ?? 100) < 70 || (rep.checks || []).some(c => c && c.ok === false)) {
            failedItems.push({ index: i, title: t?.title || `#${i + 1}`, score: rep.score, issues: (rep.checks || []).filter(c => !c.ok).map(c => c.msg) });
        } else {
            completedItems.push({ index: i, title: t?.title || `#${i + 1}`, score: rep.score ?? 100 });
        }
    }

    // Track state in local task ledger if runId or goal provided
    let runRecord = null;
    if (options.recordRun !== false) {
        try {
            runRecord = agentMemory.startOrUpdateTaskRun({
                runId: options.runId || '',
                goal: options.goal || `本地质检闭环评估 (${inputList.length} 条任务)`,
                status: failedItems.length > 0 ? 'paused' : 'completed',
                totalCount: inputList.length,
                completedItems,
                failedItems,
                notes: `avgScore=${lastSummary?.avgScore ?? 100}, passes=${totalLoopsRun.length}`,
            }, deps);
        } catch (_) {}
    }

    return {
        ok: failedItems.length === 0,
        localOnly: true,
        avgScore: lastSummary?.avgScore ?? 100,
        totalCount: inputList.length,
        passedCount: completedItems.length,
        failedCount: failedItems.length,
        failedItems,
        loops: totalLoopsRun,
        tasks: inputList,
        runRecord,
    };
}

async function verifyRenderedMediaLocal(filePath, expected = {}, deps = {}) {
    const fp = String(filePath || '').trim();
    if (!fp || !fs.existsSync(fp)) {
        return { ok: false, error: '成片文件不存在', filePath: fp };
    }
    const stat = fs.statSync(fp);
    if (stat.size < 4096) {
        return { ok: false, error: `成片体积异常偏小 (${stat.size} bytes)`, filePath: fp, sizeBytes: stat.size };
    }
    const ffmpegService = deps.ffmpegService || require('./ffmpeg');
    let info = null;
    if (typeof ffmpegService.getMediaInfo === 'function') {
        try {
            info = await ffmpegService.getMediaInfo(fp);
        } catch (err) {
            return { ok: false, error: `ffprobe 解析失败: ${err?.message || err}`, filePath: fp, sizeBytes: stat.size };
        }
    }
    const duration = Number(info?.duration || 0);
    const hasVideo = Boolean(info?.video || (info?.streams || []).some(s => s.codec_type === 'video'));
    const width = Number(info?.video?.width || info?.width || 0);
    const height = Number(info?.video?.height || info?.height || 0);
    const issues = [];
    if (!hasVideo && info) issues.push('缺少视频流');
    if (duration <= 0.1 && info) issues.push(`视频时长异常 (${duration}s)`);
    if (expected.width && width && width !== expected.width) issues.push(`宽度 ${width} != 期望 ${expected.width}`);
    if (expected.height && height && height !== expected.height) issues.push(`高度 ${height} != 期望 ${expected.height}`);

    return {
        ok: issues.length === 0,
        localOnly: true,
        filePath: fp,
        sizeBytes: stat.size,
        duration,
        width,
        height,
        issues,
    };
}

module.exports = {
    evaluateAndHealTasksLocal,
    verifyRenderedMediaLocal,
};
