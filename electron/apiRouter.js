const { assertTrustedRenderer } = require('./services/trustedRenderer');
/**
 * IPC API 路由器
 * 将所有前端 API 调用路由到对应的 Node.js 服务
 * 替代 Python Flask 后端的所有 HTTP 端点
 */
let ipcMain = null;
try {
    ({ ipcMain } = require('electron') || {});
} catch (_) {}
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');

// 服务模块
const ffmpegService = require('./services/ffmpeg');
const elevenlabsService = require('./services/elevenlabs');
const settingsService = require('./services/settings');
const elevenlabsAuth = require('./services/elevenlabsAuth');
const subtitleService = require('./services/subtitle');
const fcpxmlService = require('./services/fcpxml');
const davinciFusionExport = require('./services/davinciFusionExport');
const fileOrganizer = require('./services/fileOrganizer');

const ytdlpService = require('./services/ytdlp');
const gladiaService = require('./services/gladia');
const localFasterWhisper = require('./services/localFasterWhisper');
const cloudTranscription = require('./services/cloudTranscription');
const imageClassifyService = require('./services/imageClassify');
const workflowService = require('./services/workflow');
const subtitleUtils = require('./services/subtitleUtils');
const { audioSubtitleSearchDifferentStrong } = require('./services/subtitleAlignment');
const wav2lipService = require('./services/wav2lip');
const geminiService = require('./services/gemini');
const templateService = require('./services/templates');
const autoEditService = require('./services/autoEdit');
const cloudHubService = require('./services/cloud-hub');
const cloudAssetLibrary = require('./services/cloud-asset-library');
const hookVideoLibrary = require('./services/hook-video-library');
const royaltyAudioService = require('./services/royaltyAudio');
const aiDirectorService = require('./services/ai-director');
const tableCopilotService = require('./services/table-copilot');
const workspaceCopilotService = require('./services/workspace-copilot');
const apiKeyImportService = require('./services/apiKeyImport');
const tlSubtitleCloud = require('./services/tlSubtitleCloud');
const activeAutoEditRequests = new Map();
const activeBatchCutAsrRequests = new Map();

const _BATCH_CUT_NO_SPACE_CHAR_RE = /[\u0e00-\u0eff\u0f00-\u109f\u1780-\u17ff\u19e0-\u19ff\u3040-\u30ff\u3400-\u9fff\uaa60-\uaa7f\uf900-\ufaff]/u;
const _BATCH_CUT_SENTENCE_END_RE = /[.?!。？！؟।॥។៕။…]["'”’)\]}»]*$/u;
const _BATCH_CUT_CLAUSE_END_RE = /[,;:，；：、،၊]["'”’)\]}»]*$/u;
const _BATCH_CUT_PURE_PUNCT_RE = /^[.,!?;:，。！？；：、؟،।॥។៕။၊…"'”’)\]}»]+$/u;

function joinBatchCutRecognizedTokens(tokens) {
    if (!Array.isArray(tokens) || tokens.length === 0) return '';
    let out = '';
    for (let i = 0; i < tokens.length; i++) {
        const tok = String(tokens[i] || '').trim();
        if (!tok) continue;
        if (!out) {
            out = tok;
            continue;
        }
        const prevLast = out.slice(-1);
        const currFirst = tok[0];
        if (
            _BATCH_CUT_PURE_PUNCT_RE.test(tok) ||
            (_BATCH_CUT_NO_SPACE_CHAR_RE.test(prevLast) && _BATCH_CUT_NO_SPACE_CHAR_RE.test(currFirst))
        ) {
            out += tok;
        } else {
            out += ' ' + tok;
        }
    }
    return out.trim();
}

/**
 * 将云端转录返回的逐词时间线智能切分为适合「批量剪辑」的自然句片段（支持 107+ 大小语种标点与停顿检测）
 */
function buildBatchCutSpeechSegments(wordTimeInfo, fullText = '', langCode = 'auto', timeOffset = 0, options = {}) {
    const offset = Number.isFinite(Number(timeOffset)) ? Math.max(0, Number(timeOffset)) : 0;
    const pauseSplitSec = Number.isFinite(Number(options.pauseSplitSec)) ? Math.max(0.2, Number(options.pauseSplitSec)) : 0.55;
    const maxSegmentDurSec = Number.isFinite(Number(options.maxSegmentDurSec)) ? Math.max(2.0, Number(options.maxSegmentDurSec)) : 10.0;
    const minSegmentDurSec = Number.isFinite(Number(options.minSegmentDurSec)) ? Math.max(0.2, Number(options.minSegmentDurSec)) : 0.55;

    const words = [];
    if (Array.isArray(wordTimeInfo)) {
        for (const chunk of wordTimeInfo) {
            if (Array.isArray(chunk?.words) && chunk.words.length > 0) {
                for (const rw of chunk.words) {
                    const wText = String(rw?.punctuated_word || rw?.word || '').trim();
                    if (!wText) continue;
                    const s = Math.max(0, Number(rw.start ?? chunk.audio_start ?? 0));
                    const e = Math.max(s, Number(rw.end ?? s));
                    words.push({ word: wText, start: s, end: e });
                }
            } else if (String(chunk?.text || '').trim()) {
                const s = Math.max(0, Number(chunk.audio_start ?? chunk.start ?? 0));
                const e = Math.max(s + 0.2, Number(chunk.audio_end ?? chunk.end ?? (s + 2)));
                words.push({ word: String(chunk.text).trim(), start: s, end: e });
            }
        }
    }

    if (words.length === 0) {
        const cleanFull = String(fullText || '').trim();
        if (!cleanFull) return [];
        const fallbackDur = Math.max(0.5, Number(options.totalDuration) || 3.0);
        return [{
            start: Math.round(offset * 1000) / 1000,
            end: Math.round((offset + fallbackDur) * 1000) / 1000,
            text: cleanFull,
        }];
    }

    const segments = [];
    let curTokens = [];
    let segStart = words[0].start;
    let segEnd = words[0].end;

    const flushSegment = () => {
        const text = joinBatchCutRecognizedTokens(curTokens);
        if (text) {
            const absStart = Math.round((segStart + offset) * 1000) / 1000;
            const absEnd = Math.round((Math.max(segStart + 0.12, segEnd) + offset) * 1000) / 1000;
            segments.push({ start: absStart, end: absEnd, text });
        }
        curTokens = [];
    };

    for (let i = 0; i < words.length; i++) {
        const cur = words[i];
        const next = words[i + 1] || null;
        if (curTokens.length === 0) {
            segStart = cur.start;
        }
        curTokens.push(cur.word);
        segEnd = Math.max(segEnd, cur.end);

        if (!next) {
            flushSegment();
            break;
        }

        const segDur = Math.max(0, segEnd - segStart);
        const gap = Math.max(0, next.start - cur.end);
        const charLen = curTokens.reduce((sum, t) => sum + t.length, 0);

        const isSentenceEnd = _BATCH_CUT_SENTENCE_END_RE.test(cur.word) && (segDur >= minSegmentDurSec || curTokens.length >= 2 || gap >= 0.2);
        const isPauseBreak = gap >= pauseSplitSec && (segDur >= minSegmentDurSec || curTokens.length >= 2 || charLen >= 4);
        const isClauseBreak = _BATCH_CUT_CLAUSE_END_RE.test(cur.word) && (segDur >= 4.5 || curTokens.length >= 10 || charLen >= 24);
        const isMaxCapBreak = segDur >= maxSegmentDurSec || curTokens.length >= 24 || charLen >= 56;

        if (isSentenceEnd || isPauseBreak || isClauseBreak || isMaxCapBreak) {
            flushSegment();
        }
    }

    return segments;
}

function normalizeNumbers(text) {
    if (!text) return '';
    let res = String(text);
    // English compound number words must be converted before single words.
    // Example: "twenty two twenty eight" -> "22 28", so Bible references such
    // as "Job 22.28" and "Job twenty two twenty eight" compare as the same text.
    const engUnits = {
        'one': 1, 'two': 2, 'three': 3, 'four': 4, 'five': 5,
        'six': 6, 'seven': 7, 'eight': 8, 'nine': 9
    };
    const engTens = {
        'twenty': 20, 'thirty': 30, 'forty': 40, 'fifty': 50,
        'sixty': 60, 'seventy': 70, 'eighty': 80, 'ninety': 90
    };
    for (const [tensWord, tensValue] of Object.entries(engTens)) {
        for (const [unitWord, unitValue] of Object.entries(engUnits)) {
            res = res.replace(new RegExp(`\\b${tensWord}[ -]+${unitWord}\\b`, 'gi'), String(tensValue + unitValue));
        }
    }
    const engTeens = {
        'eleven': '11', 'twelve': '12', 'thirteen': '13', 'fourteen': '14',
        'fifteen': '15', 'sixteen': '16', 'seventeen': '17', 'eighteen': '18', 'nineteen': '19'
    };
    for (const [word, num] of Object.entries(engTeens)) {
        res = res.replace(new RegExp(`\\b${word}\\b`, 'gi'), num);
    }
    for (const [word, num] of Object.entries(engTens)) {
        res = res.replace(new RegExp(`\\b${word}\\b`, 'gi'), String(num));
    }
    // English single number words
    const engNums = {
        'zero': '0', 'one': '1', 'two': '2', 'three': '3', 'four': '4',
        'five': '5', 'six': '6', 'seven': '7', 'eight': '8', 'nine': '9', 'ten': '10'
    };
    for (const [word, num] of Object.entries(engNums)) {
        res = res.replace(new RegExp(`\\b${word}\\b`, 'gi'), num);
    }
    // Chinese number words
    const cnNums = {
        '零': '0', '一': '1', '二': '2', '两': '2', '三': '3', '四': '4',
        '五': '5', '六': '6', '七': '7', '八': '8', '九': '9', '十': '10'
    };
    for (const [word, num] of Object.entries(cnNums)) {
        res = res.replace(new RegExp(word, 'g'), num);
    }
    return res;
}

const INLINE_MUSIC_TAG_REGEX = /(?:\[(?:verse|chorus|pre-?chorus|post-?chorus|bridge|intro|outro|hook|interlude|instrumental|solo|guitar\s*solo|piano\s*solo|drop|break|build|end|fade\s*out|spoken|rap|refrain|coda|主歌|副歌|前奏|间奏|尾奏|桥段|合唱|独唱|伴奏)[^\]]*\]|【(?:主歌|副歌|前奏|间奏|尾奏|桥段|合唱|独唱|伴奏)[^】]*】|\((?:verse|chorus|pre-?chorus|bridge|intro|outro|instrumental)[^)]*\))/gi;

function cleanMusicLyricsText(text = '') {
    if (!text || typeof text !== 'string') return '';
    return text
        .split(/\r?\n/)
        .map(line => line.replace(INLINE_MUSIC_TAG_REGEX, '').replace(/[♪♫♬♩]+/g, '').trim())
        .filter(Boolean)
        .join('\n');
}

function hasMusicLyricsTags(text = '') {
    if (!text || typeof text !== 'string') return false;
    INLINE_MUSIC_TAG_REGEX.lastIndex = 0;
    return INLINE_MUSIC_TAG_REGEX.test(text) || /[♪♫♬♩]/.test(text);
}

function buildEffectiveTranscriptionConfig(baseConfig = {}, preferredProviderRaw = 'auto', musicModeRaw = false, extra = {}) {
    const preferred = String(preferredProviderRaw || 'auto').toLowerCase().trim();
    const musicMode = musicModeRaw === true || musicModeRaw === 'true' || preferred === 'music_mv';
    const blindMode = extra?.blindMode === true || extra?.blindMode === 'true';
    const alignSource = String(extra?.alignSource || '').toLowerCase().trim();
    const hasGroqKey = Array.isArray(baseConfig?.providers?.groq?.keys) && baseConfig.providers.groq.keys.length > 0;
    const hasGladiaKey = Array.isArray(baseConfig?.providers?.gladia?.keys) && baseConfig.providers.gladia.keys.length > 0;
    let order;
    if (preferred === 'local_whisper') {
        order = ['local_whisper', 'groq', 'gladia', 'deepgram'];
    } else if (preferred === 'music_mv' || preferred === 'high_accuracy') {
        order = ['groq', 'gladia', 'deepgram'];
    } else if (preferred === 'groq') {
        order = ['groq', 'gladia', 'deepgram'];
    } else if (preferred === 'gladia') {
        order = ['gladia', 'groq', 'deepgram'];
    } else if (preferred === 'deepgram') {
        order = ['deepgram', 'groq', 'gladia'];
    } else if (musicMode && baseConfig.primary !== 'local_whisper') {
        order = ['groq', 'gladia', 'deepgram'];
    } else if (preferred === 'auto' && (blindMode || alignSource === 'video') && (hasGroqKey || hasGladiaKey) && (!baseConfig.primary || baseConfig.primary === 'deepgram')) {
        // 原视频音轨或无文案盲转听译极易混有背景音乐/环境声，Deepgram 强降噪容易吞词；
        // 若已配置满血 Groq Whisper-Large-V3 或 Gladia，自动优先走抗伴奏更强的 Whisper 引擎。
        order = hasGroqKey ? ['groq', 'gladia', 'deepgram'] : ['gladia', 'groq', 'deepgram'];
    } else {
        order = [...new Set([baseConfig.primary, baseConfig.fallback, baseConfig.rescue, 'deepgram', 'groq', 'gladia'].filter(p => ['deepgram', 'groq', 'gladia', 'local_whisper'].includes(p)))];
    }
    return {
        ...baseConfig,
        primary: order[0] || 'groq',
        fallback: order[1] || 'gladia',
        rescue: order[2] || 'deepgram',
        extraFallbacks: order.slice(3),
        localWhisper: baseConfig.localWhisper || { model: 'auto', autoFallback: true },
        musicMode,
        preferredProvider: preferred,
    };
}

function normalizeForStrictTextMatch(text) {
    let clean = String(text || '')
        .replace(INLINE_MUSIC_TAG_REGEX, ' ')
        .replace(/[♪♫♬♩]+/g, ' ')
        .toLowerCase()
        .normalize('NFKC')
        .replace(/[\u0640\u064B-\u065F\u0670\u06D6-\u06ED]/gu, '')
        .replace(/[أإآٱ]/g, 'ا');
    clean = normalizeNumbers(clean);
    return clean.replace(/[^\p{L}\p{M}\p{N}]/gu, '');
}


function parseSourceTextCandidates(value) {
    if (!value) return [];
    if (Array.isArray(value)) return value;
    if (typeof value === 'string') {
        try {
            const parsed = JSON.parse(value);
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    }
    return [];
}

function getCandidateSourceText(candidate) {
    if (typeof candidate === 'string') return candidate;
    if (!candidate || typeof candidate !== 'object') return '';
    return candidate.source_text ?? candidate.sourceText ?? candidate.text ?? '';
}

function getCandidateTranslateText(candidate) {
    if (!candidate || typeof candidate !== 'object') return '';
    return candidate.translate_text ?? candidate.translateText ?? candidate.translation ?? '';
}

function buildAudioCacheKey(filePath) {
    const resolved = path.resolve(filePath);
    let statPart = '';
    try {
        const stat = fs.statSync(resolved);
        statPart = `${stat.size}:${stat.mtimeMs}`;
    } catch {
        statPart = 'missing';
    }
    return crypto.createHash('md5').update(`${resolved}:${statPart}`).digest('hex').slice(0, 12);
}

function pickExactSourceTextCandidate(recognizedText, candidates) {
    const normalizedRecognized = normalizeForStrictTextMatch(recognizedText);
    if (!normalizedRecognized || candidates.length === 0) return null;

    const matches = [];
    candidates.forEach((candidate, index) => {
        const sourceText = getCandidateSourceText(candidate);
        if (!sourceText) return;
        if (normalizeForStrictTextMatch(sourceText) === normalizedRecognized) {
            matches.push({
                index,
                candidate,
                sourceText,
                translateText: getCandidateTranslateText(candidate),
            });
        }
    });

    if (matches.length === 0) return null;
    if (matches.length > 1) {
        const uniqueSourceTexts = new Set(matches.map(m => normalizeForStrictTextMatch(m.sourceText)));
        const uniqueTranslateTexts = new Set(matches.map(m => normalizeForStrictTextMatch(m.translateText || '')));
        if (uniqueSourceTexts.size === 1 && uniqueTranslateTexts.size === 1) {
            console.warn(`[字幕对齐] 自动匹配文案有 ${matches.length} 条重复完全一致候选，使用第一条`);
            return matches[0];
        }
        const err = new Error(`自动匹配文案失败: 有 ${matches.length} 条文案完全一致，无法确定唯一文案`);
        err.code = 'AUTO_SOURCE_MATCH_AMBIGUOUS';
        throw err;
    }
    return matches[0];
}

function computeNormalizedTextSimilarity(a, b) {
    const cleanA = normalizeForStrictTextMatch(a);
    const cleanB = normalizeForStrictTextMatch(b);
    if (!cleanA && !cleanB) return 1;
    if (!cleanA || !cleanB) return 0;
    if (cleanA === cleanB) return 1;
    const diff_match_patch = require('diff-match-patch');
    const dmp = new diff_match_patch();
    const diffs = dmp.diff_main(cleanA, cleanB);
    let equalLen = 0;
    for (const [op, text] of diffs) {
        if (op === 0) equalLen += text.length;
    }
    const maxLen = Math.max(cleanA.length, cleanB.length);
    return maxLen === 0 ? 1 : equalLen / maxLen;
}

function pickBestSourceTextCandidate(recognizedText, candidates, options = {}) {
    const exact = pickExactSourceTextCandidate(recognizedText, candidates);
    if (exact) {
        return { ...exact, similarity: 1, exact: true };
    }
    const minSimilarity = Number.isFinite(Number(options.minSimilarity)) ? Number(options.minSimilarity) : 0.85;
    if (options.exactOnly || !normalizeForStrictTextMatch(recognizedText) || !Array.isArray(candidates) || candidates.length === 0) {
        return null;
    }

    const uniqueEntries = [];
    const seenKeys = new Set();
    candidates.forEach((candidate, index) => {
        const sourceText = getCandidateSourceText(candidate);
        const normSource = normalizeForStrictTextMatch(sourceText);
        if (!normSource) return;
        const translateText = getCandidateTranslateText(candidate);
        const dedupeKey = `${normSource}||${normalizeForStrictTextMatch(translateText || '')}`;
        if (seenKeys.has(dedupeKey)) return;
        seenKeys.add(dedupeKey);
        uniqueEntries.push({
            index,
            candidate,
            sourceText,
            translateText,
            similarity: computeNormalizedTextSimilarity(recognizedText, sourceText),
        });
    });

    uniqueEntries.sort((a, b) => b.similarity - a.similarity);
    const best = uniqueEntries[0];
    if (!best) return null;
    const bestPct = Math.round(best.similarity * 100);
    const minPct = Math.round(minSimilarity * 100);
    if (best.similarity < minSimilarity && bestPct < minPct) {
        return null;
    }
    const second = uniqueEntries[1];
    const margin = second ? best.similarity - second.similarity : 1;
    // 85% 以上且明显领先第二候选，或 92% 以上高置信度直接自动确认，不再弹出打断窗口
    if (best.similarity >= 0.92 || margin >= 0.02 || !second) {
        return { ...best, exact: false };
    }
    return null;
}

/**
 * 统一解析/核对字幕对齐文案与候选池，保证 ≥85%（或音乐MV ≥45%）静默通过、避免打断批量任务
 */
function resolveSourceTextForAlignment({
    recognizedText = '',
    recognizedArray = null,
    selectedSourceText = '',
    selectedTranslateText = '',
    sourceTextCandidates = [],
    ignoreMismatch = false,
    requireAutoSourceMatch = false,
    musicMode = false,
} = {}) {
    const minSimThreshold = musicMode ? 0.45 : 0.85;
    const minSimPct = Math.round(minSimThreshold * 100);
    let sourceText = selectedSourceText || '';
    let translateText = selectedTranslateText || '';
    let autoMatchedSource = null;

    let ownSimilarity = 0;
    let ownTextMatches = false;
    if (sourceText.trim()) {
        const normSelected = normalizeForStrictTextMatch(sourceText);
        const normRecognized = normalizeForStrictTextMatch(recognizedText);
        if (normSelected && normRecognized && normSelected === normRecognized) {
            ownSimilarity = 1;
            ownTextMatches = true;
            console.log('[字幕对齐] 当前行文案符合100%归一化匹配，直接使用当前行文案');
        } else {
            ownSimilarity = computeNormalizedTextSimilarity(recognizedText, sourceText);
            const ownPct = Math.round(ownSimilarity * 100);
            if (!requireAutoSourceMatch && (ownSimilarity >= minSimThreshold || ownPct >= minSimPct)) {
                ownTextMatches = true;
                console.log(`[字幕对齐] 当前行文案匹配度 ${ownPct}% (≥${minSimPct}%)，自动通过免弹窗`);
            }
        }
    }

    let bypassStrongMismatch = ignoreMismatch || musicMode || ownTextMatches;

    if (!ignoreMismatch && !ownTextMatches) {
        if (sourceTextCandidates.length > 0) {
            autoMatchedSource = pickBestSourceTextCandidate(recognizedText, sourceTextCandidates, {
                minSimilarity: minSimThreshold,
            });
            if (!autoMatchedSource) {
                let bestCandidateSim = ownSimilarity;
                for (const cand of sourceTextCandidates) {
                    const sim = computeNormalizedTextSimilarity(recognizedText, getCandidateSourceText(cand));
                    if (sim > bestCandidateSim) bestCandidateSim = sim;
                }
                throw new Error(JSON.stringify({
                    code: 'AUTO_SOURCE_MATCH_NOT_FOUND',
                    similarity: Math.round(bestCandidateSim * 100),
                    recognized_text: buildRecognizedText(recognizedArray, recognizedText),
                    message: `自动匹配文案失败: 识别文本和候选文案最高相似度不足 ${minSimPct}%`,
                }));
            }
            sourceText = (musicMode || hasMusicLyricsTags(autoMatchedSource.sourceText))
                ? cleanMusicLyricsText(autoMatchedSource.sourceText)
                : autoMatchedSource.sourceText;
            translateText = autoMatchedSource.translateText || translateText;
            bypassStrongMismatch = true;
            console.log(`[字幕对齐] 自动匹配文案成功: 候选 #${autoMatchedSource.index + 1} (${Math.round((autoMatchedSource.similarity || 1) * 100)}%)`);
        } else {
            const simPct = Math.round(ownSimilarity * 100);
            if (ownSimilarity < minSimThreshold && simPct < minSimPct) {
                throw new Error(JSON.stringify({
                    code: 'TEXT_MISMATCH',
                    similarity: simPct,
                    recognized_text: buildRecognizedText(recognizedArray, recognizedText),
                }));
            }
            bypassStrongMismatch = true;
        }
    } else if (!ownTextMatches && sourceTextCandidates.length > 0) {
        autoMatchedSource = pickBestSourceTextCandidate(recognizedText, sourceTextCandidates, {
            minSimilarity: minSimThreshold,
        });
        if (autoMatchedSource) {
            sourceText = (musicMode || hasMusicLyricsTags(autoMatchedSource.sourceText))
                ? cleanMusicLyricsText(autoMatchedSource.sourceText)
                : autoMatchedSource.sourceText;
            translateText = autoMatchedSource.translateText || translateText;
            bypassStrongMismatch = true;
            console.log(`[字幕对齐] 自动匹配文案成功: 候选 #${autoMatchedSource.index + 1} (${Math.round((autoMatchedSource.similarity || 1) * 100)}%)`);
        } else if (requireAutoSourceMatch) {
            throw new Error(JSON.stringify({
                code: 'AUTO_SOURCE_MATCH_NOT_FOUND',
                similarity: 0,
                recognized_text: buildRecognizedText(recognizedArray, recognizedText),
                message: `自动匹配文案失败: 识别文本和候选文案相似度不足 ${minSimPct}%`,
            }));
        }
    } else if (!ownTextMatches && requireAutoSourceMatch) {
        throw new Error(JSON.stringify({
            code: 'AUTO_SOURCE_MATCH_REQUIRED',
            similarity: 0,
            recognized_text: buildRecognizedText(recognizedArray, recognizedText),
            message: '自动匹配文案失败: 前端要求自动匹配，但候选池为空',
        }));
    }

    return {
        selectedSourceText: sourceText,
        selectedTranslateText: translateText,
        autoMatchedSource,
        bypassStrongMismatch,
    };
}

function buildRecognizedText(generationSubtitleArray, fallbackText = '') {
    if (!Array.isArray(generationSubtitleArray)) return fallbackText || '';
    return generationSubtitleArray.map(p => {
        if (p.text) return p.text;
        if (Array.isArray(p.words)) return p.words.map(w => w.word).join(' ');
        return '';
    }).filter(Boolean).join('\n') || fallbackText || '';
}

async function runAutoEditByScript(data = {}, progressSender = null) {
    const clips = Array.isArray(data.clips) ? data.clips : (Array.isArray(data.files) ? data.files : []);
    if (clips.length === 0) throw new Error('缺少视频片段');
    if (!data.script_text && !data.scriptText) throw new Error('缺少断行文案');

    const gladiaKeysData = settingsService.loadGladiaKeys();
    let gladiaKeys = gladiaKeysData.keys || [];
    if (data.gladia_keys) {
        if (Array.isArray(data.gladia_keys)) {
            gladiaKeys = data.gladia_keys.map(k => typeof k === 'string' ? k.trim() : '').filter(Boolean);
        } else if (typeof data.gladia_keys === 'string') {
            try {
                const parsed = JSON.parse(data.gladia_keys);
                if (Array.isArray(parsed)) {
                    gladiaKeys = parsed.map(k => typeof k === 'string' ? k.trim() : '').filter(Boolean);
                }
            } catch {}
        }
    }
    const transcriptionConfig = settingsService.loadTranscriptionProviders();
    // 自动剪辑的转录平台和片段并发仅覆盖这一次请求，不写回总设置。
    if (['deepgram', 'groq', 'gladia', 'local_whisper'].includes(data.transcription_primary)) {
        transcriptionConfig.primary = data.transcription_primary;
    }
    if (Number(data.transcription_concurrency) > 0) {
        transcriptionConfig.concurrency = Math.min(50, Math.max(1, Math.round(Number(data.transcription_concurrency))));
    }

    return await autoEditService.autoEditByScript({
        clips,
        ignore_mismatch: data.ignore_mismatch === true || data.ignore_mismatch === 'true',
        scriptText: data.script_text || data.scriptText,
        outputDir: data.output_dir,
        outputPath: data.output_path,
        language: data.language || 'auto',
        matchingEngine: data.matching_engine || data.matchingEngine || 'multilingual_v2',
        matchMode: data.match_mode || data.matchMode,
        workflowMode: data.workflow_mode || data.workflowMode || 'cut_first',
        gladiaKeys,
        transcriptionConfig,
        leadPad: data.lead_pad,
        tailPad: data.tail_pad,
        keepAudienceResponses: data.keep_audience_responses === true || data.keep_audience_responses === 'true',
        audienceResponseKeywords: data.audience_response_keywords,
        minScore: data.min_score,
        burnSubtitles: data.burn_subtitles,
        exportMp3: data.export_mp3,
        voiceChangerEnabled: data.voice_changer_enabled,
        voiceChangerVoiceId: data.voice_changer_voice_id,
        voiceChangerReplaceAudio: data.voice_changer_replace_audio,
        voiceChangerModelId: data.voice_changer_model_id,
        voiceChangerOutputFormat: data.voice_changer_output_format,
        voiceChangerStability: data.voice_changer_stability,
        voiceChangerSimilarity: data.voice_changer_similarity,
        voiceChangerRemoveNoise: data.voice_changer_remove_noise,
        manualAudioPath: data.manual_audio_path,
        manualAudioReplace: data.manual_audio_replace,
        forceTranscribe: data.force_transcribe,
        forceTranscribePaths: data.force_transcribe_paths || data.forceTranscribePaths || [],
        transitionType: data.transition_type,
        transitionDuration: data.transition_duration,
        targetWidth: data.target_width,
        targetHeight: data.target_height,
        fps: data.fps,
        crf: data.crf,
        preset: data.preset,
        manualSubtitleMap: data.manual_subtitle_map,
        manualTranscripts: data.manual_transcripts || data.manualTranscripts,
        forceMismatch: data.force_mismatch === true || data.force_mismatch === 'true',
        clipSpeeds: data.clip_speeds || {},
        analysisOnly: data.analysis_only === true || data.analysis_only === 'true',
        reviewSegments: data.review_segments || data.reviewSegments || [],
        fitMode: data.fit_mode || data.fitMode || 'cover',
        signal: data.signal,
        onProgress: progressSender,
    });
}

function finiteNumber(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
}

function buildWordCharTimeline(generationSubtitleArray) {
    let text = '';
    const charTimes = [];
    for (const segment of generationSubtitleArray || []) {
        for (const word of (segment.words || [])) {
            const normalized = normalizeForStrictTextMatch(word.word || '');
            if (!normalized) continue;
            const start = finiteNumber(word.start) ?? finiteNumber(segment.audio_start);
            const end = finiteNumber(word.end) ?? finiteNumber(segment.audio_end);
            if (start === null || end === null) continue;
            for (let i = 0; i < normalized.length; i++) {
                text += normalized[i];
                charTimes.push({ start, end });
            }
        }
    }
    return { text, charTimes };
}

function findSubtitleTextTime(text, timeline, fromEnd = false) {
    const needle = normalizeForStrictTextMatch(text);
    if (!needle || !timeline.text || needle.length > timeline.text.length) return null;
    const index = fromEnd ? timeline.text.lastIndexOf(needle) : timeline.text.indexOf(needle);
    if (index < 0) return null;
    const first = timeline.charTimes[index];
    const last = timeline.charTimes[index + needle.length - 1];
    if (!first || !last) return null;
    return { start: first.start, end: last.end, index };
}

function getGlobalVoiceBounds(generationSubtitleArray) {
    let first = null;
    let last = null;
    for (const segment of generationSubtitleArray || []) {
        for (const word of (segment.words || [])) {
            const start = finiteNumber(word.start) ?? finiteNumber(segment.audio_start);
            const end = finiteNumber(word.end) ?? finiteNumber(segment.audio_end);
            if (start === null || end === null) continue;
            if (!first) first = { start, end };
            last = { start, end };
        }
    }
    return first && last ? { start: first.start, end: last.end } : null;
}

function calibrateSrtTimingFromWordTimeline(sourceSrtPath, srtPaths, generationSubtitleArray) {
    if (!sourceSrtPath || !fs.existsSync(sourceSrtPath)) return null;

    const items = subtitleService.parseSRT(fs.readFileSync(sourceSrtPath, 'utf-8'));
    if (items.length < 2) return null;

    const firstItem = items[0];
    const lastItem = items[items.length - 1];
    const oldStart = firstItem.start / 1000;
    const oldEnd = lastItem.end / 1000;
    const oldSpan = oldEnd - oldStart;
    if (oldSpan < 1) return null;

    const timeline = buildWordCharTimeline(generationSubtitleArray);
    const firstMatch = findSubtitleTextTime(firstItem.text, timeline, false);
    const lastMatch = findSubtitleTextTime(lastItem.text, timeline, true);
    const voiceBounds = getGlobalVoiceBounds(generationSubtitleArray);

    const targetStart = firstMatch?.start ?? voiceBounds?.start;
    const targetEnd = lastMatch?.end ?? voiceBounds?.end;
    if (!Number.isFinite(targetStart) || !Number.isFinite(targetEnd)) return null;

    const targetSpan = targetEnd - targetStart;
    if (targetSpan < 1) return null;

    const scale = targetSpan / oldSpan;
    const startDelta = targetStart - oldStart;
    const endDelta = targetEnd - oldEnd;
    const shouldCalibrate = Math.abs(startDelta) >= 0.15 || Math.abs(endDelta) >= 0.25 || Math.abs(scale - 1) >= 0.01;
    if (!shouldCalibrate) {
        return {
            applied: false,
            reason: '字幕首尾与识别时间轴基本一致',
            start_delta: startDelta,
            end_delta: endDelta,
            scale,
        };
    }

    const uniqueSrtPaths = [...new Set((srtPaths || []).filter(p => p && p.toLowerCase().endsWith('.srt') && fs.existsSync(p)))];
    for (const srtPath of uniqueSrtPaths) {
        const currentItems = subtitleService.parseSRT(fs.readFileSync(srtPath, 'utf-8'));
        const shifted = currentItems.map((item) => {
            const newStart = Math.max(0, Math.round((targetStart + ((item.start / 1000) - oldStart) * scale) * 1000));
            const newEnd = Math.max(newStart + 1, Math.round((targetStart + ((item.end / 1000) - oldStart) * scale) * 1000));
            return { ...item, start: newStart, end: newEnd };
        });
        subtitleService.writeSRT(shifted, srtPath);
    }

    console.log(`[字幕对齐] 已自动校准 SRT 时间轴: start=${startDelta.toFixed(3)}s end=${endDelta.toFixed(3)}s scale=${scale.toFixed(5)}`);
    return {
        applied: true,
        start_delta: startDelta,
        end_delta: endDelta,
        scale,
        first_match: !!firstMatch,
        last_match: !!lastMatch,
        files: uniqueSrtPaths,
    };
}

function extractCloudTimelineWords(generationSubtitleArray) {
    const out = [];
    for (const seg of (generationSubtitleArray || [])) {
        const segStart = finiteNumber(seg?.audio_start) ?? finiteNumber(seg?.start) ?? 0;
        const segEnd = finiteNumber(seg?.audio_end) ?? finiteNumber(seg?.end) ?? segStart;
        if (Array.isArray(seg?.words) && seg.words.length > 0) {
            for (const rw of seg.words) {
                const rawWord = String(rw?.punctuated_word || rw?.word || '').trim();
                if (!rawWord) continue;
                const s = Math.max(0, finiteNumber(rw?.start) ?? segStart);
                const e = Math.max(s + 0.01, finiteNumber(rw?.end) ?? Math.max(s + 0.08, segEnd));
                out.push({
                    word: rawWord,
                    norm: normalizeForStrictTextMatch(rawWord),
                    start: Math.round(s * 1000) / 1000,
                    end: Math.round(e * 1000) / 1000,
                });
            }
        } else if (String(seg?.text || '').trim()) {
            const tokens = subtitleUtils.segmentMultilingualWords(String(seg.text).trim(), 'auto');
            const dur = Math.max(0.12, segEnd - segStart);
            const step = dur / Math.max(1, tokens.length);
            tokens.forEach((tok, idx) => {
                const s = Math.max(0, segStart + step * idx);
                const e = Math.max(s + 0.02, segStart + step * (idx + 1));
                out.push({
                    word: tok,
                    norm: normalizeForStrictTextMatch(tok),
                    start: Math.round(s * 1000) / 1000,
                    end: Math.round(e * 1000) / 1000,
                });
            });
        }
    }
    return out;
}

function buildBlindSpeechSegmentsWithWords(wordTimeInfo, fullText = '', langCode = 'auto', options = {}) {
    const pauseSplitSec = Number.isFinite(Number(options.pauseSplitSec)) ? Math.max(0.18, Number(options.pauseSplitSec)) : 0.42;
    const maxSegmentDurSec = Number.isFinite(Number(options.maxSegmentDurSec)) ? Math.max(2.0, Number(options.maxSegmentDurSec)) : 7.2;
    const minSegmentDurSec = Number.isFinite(Number(options.minSegmentDurSec)) ? Math.max(0.2, Number(options.minSegmentDurSec)) : 0.45;
    const maxWordsPerSeg = Number.isFinite(Number(options.maxWordsPerSeg)) ? Math.max(4, Number(options.maxWordsPerSeg)) : 14;
    const maxCharsPerSeg = Number.isFinite(Number(options.maxCharsPerSeg)) ? Math.max(16, Number(options.maxCharsPerSeg)) : 48;

    const words = extractCloudTimelineWords(wordTimeInfo);
    if (!words.length) {
        const cleanFull = String(fullText || '').trim();
        if (!cleanFull) return [];
        const tokens = subtitleUtils.segmentMultilingualWords(cleanFull, langCode || 'auto');
        const fallbackDur = Math.max(0.6, tokens.length * 0.32);
        const step = fallbackDur / Math.max(1, tokens.length);
        const synWords = tokens.map((w, idx) => ({
            word: w,
            start: Math.round(step * idx * 1000) / 1000,
            end: Math.round(step * (idx + 1) * 1000) / 1000,
        }));
        return [{ start: 0, end: Math.round(fallbackDur * 1000) / 1000, text: cleanFull, words: synWords }];
    }

    const segments = [];
    let curWords = [];
    const flush = () => {
        if (!curWords.length) return;
        const text = joinBatchCutRecognizedTokens(curWords.map(w => w.word));
        if (text) {
            const s = Math.round(curWords[0].start * 1000) / 1000;
            const e = Math.round(Math.max(s + 0.08, curWords[curWords.length - 1].end) * 1000) / 1000;
            segments.push({
                start: s,
                end: e,
                text,
                words: curWords.map(w => ({ word: w.word, start: w.start, end: w.end })),
            });
        }
        curWords = [];
    };

    for (let i = 0; i < words.length; i++) {
        const cur = words[i];
        const next = words[i + 1] || null;
        curWords.push(cur);
        if (!next) {
            flush();
            break;
        }
        const segStart = curWords[0].start;
        const segEnd = cur.end;
        const segDur = Math.max(0, segEnd - segStart);
        const gap = Math.max(0, next.start - cur.end);
        const charLen = curWords.reduce((sum, item) => sum + item.word.length, 0);

        const isSentenceEnd = _BATCH_CUT_SENTENCE_END_RE.test(cur.word) && (segDur >= minSegmentDurSec || curWords.length >= 2 || gap >= 0.16);
        const isPauseBreak = gap >= pauseSplitSec && (segDur >= minSegmentDurSec || curWords.length >= 2 || charLen >= 4);
        const isClauseBreak = _BATCH_CUT_CLAUSE_END_RE.test(cur.word) && (segDur >= 2.8 || curWords.length >= 8 || charLen >= 22 || gap >= 0.24);
        const isMaxCapBreak = segDur >= maxSegmentDurSec || curWords.length >= maxWordsPerSeg || charLen >= maxCharsPerSeg;

        if (isSentenceEnd || isPauseBreak || isClauseBreak || isMaxCapBreak) {
            flush();
        }
    }
    return segments;
}

function _wordNormSimilarity(a, b) {
    if (!a || !b) return 0;
    if (a === b) return 1;
    const minL = Math.min(a.length, b.length);
    const maxL = Math.max(a.length, b.length);
    if (minL >= 3 && (a.startsWith(b) || b.startsWith(a) || a.endsWith(b) || b.endsWith(a))) {
        return Math.max(0.68, minL / maxL);
    }
    if (maxL <= 2) return 0;
    let common = 0;
    const lim = minL;
    for (let i = 0; i < lim; i++) {
        if (a[i] === b[i]) common++;
    }
    const prefixRatio = common / maxL;
    return prefixRatio >= 0.6 ? prefixRatio : 0;
}

function alignSrtEntriesWithWordTimeline(srtItems, generationSubtitleArray, langCode = 'auto') {
    if (!Array.isArray(srtItems) || !srtItems.length) return [];
    const cloudWords = extractCloudTimelineWords(generationSubtitleArray);
    if (!cloudWords.length) {
        return srtItems.map(item => ({
            start: Math.max(0, Number(item.start || 0) / 1000),
            end: Math.max(0.05, Number(item.end || 0) / 1000),
            text: String(item.text || '').trim(),
        }));
    }

    const tokenizeLine = (text) => {
        const clean = String(text || '').replace(/\r?\n/g, ' ').trim();
        if (!clean) return [];
        if (/\s/.test(clean) && !_BATCH_CUT_NO_SPACE_CHAR_RE.test(clean)) {
            return clean.split(/\s+/).filter(Boolean);
        }
        const toks = subtitleUtils.segmentMultilingualWords(clean, langCode || 'auto');
        return toks.length ? toks : clean.split(/\s+/).filter(Boolean);
    };

    const srtTokens = [];
    const cueTokenRanges = [];
    for (let ci = 0; ci < srtItems.length; ci++) {
        const item = srtItems[ci];
        const toks = tokenizeLine(item.text);
        const startIdx = srtTokens.length;
        const cueStart = Math.max(0, Number(item.start || 0) / 1000);
        const cueEnd = Math.max(cueStart + 0.05, Number(item.end || 0) / 1000);
        for (let ti = 0; ti < toks.length; ti++) {
            srtTokens.push({
                cueIdx: ci,
                word: toks[ti],
                norm: normalizeForStrictTextMatch(toks[ti]),
                cueStart,
                cueEnd,
                start: null,
                end: null,
                matched: false,
            });
        }
        cueTokenRanges.push({ startIdx, endIdx: srtTokens.length, cueStart, cueEnd, text: String(item.text || '').trim() });
    }

    const N = srtTokens.length;
    const M = cloudWords.length;
    if (N > 0 && M > 0) {
        // Banded DP alignment supporting 1:1, 1:2 (e.g. "23" <-> "twenty"+"three"), and 2:1 compound merges
        const band = (N * M <= 90000) ? Math.max(N, M) + 4 : Math.max(140, Math.abs(M - N) + 120);
        const NEG_INF = -1e9;
        const rows = new Array(N + 1);
        const ptrs = new Array(N + 1);
        const jBounds = new Array(N + 1);

        for (let i = 0; i <= N; i++) {
            const center = Math.round((i / Math.max(1, N)) * M);
            const jMin = Math.max(0, center - band);
            const jMax = Math.min(M, center + band);
            jBounds[i] = [jMin, jMax];
            const len = jMax - jMin + 1;
            rows[i] = new Float32Array(len).fill(NEG_INF);
            ptrs[i] = new Uint8Array(len); // 1=diag(1,1), 2=up(1,0), 3=left(0,1), 4=1:2(1,2), 5=2:1(2,1)
        }
        const getScore = (i, j) => {
            const [jMin, jMax] = jBounds[i];
            if (j < jMin || j > jMax) return NEG_INF;
            return rows[i][j - jMin];
        };
        const setCell = (i, j, val, op) => {
            const [jMin, jMax] = jBounds[i];
            if (j < jMin || j > jMax) return;
            const off = j - jMin;
            if (val > rows[i][off]) {
                rows[i][off] = val;
                ptrs[i][off] = op;
            }
        };

        setCell(0, 0, 0, 0);
        for (let j = 1; j <= jBounds[0][1]; j++) setCell(0, j, -0.35 * j, 3);
        for (let i = 1; i <= N; i++) {
            if (jBounds[i][0] === 0) setCell(i, 0, -0.45 * i, 2);
            const [jMin, jMax] = jBounds[i];
            const sNorm = srtTokens[i - 1].norm;
            for (let j = Math.max(1, jMin); j <= jMax; j++) {
                const cNorm = cloudWords[j - 1].norm;
                // Gap transitions
                const upVal = getScore(i - 1, j);
                if (upVal > NEG_INF / 2) setCell(i, j, upVal - (sNorm ? 0.55 : 0.08), 2);
                const leftVal = getScore(i, j - 1);
                if (leftVal > NEG_INF / 2) setCell(i, j, leftVal - (cNorm ? 0.45 : 0.08), 3);

                // 1:1 match / substitution
                const diagVal = getScore(i - 1, j - 1);
                if (diagVal > NEG_INF / 2) {
                    const sim = _wordNormSimilarity(sNorm, cNorm);
                    const delta = sim >= 0.999 ? 2.4 : (sim >= 0.68 ? (1.25 * sim) : -0.85);
                    setCell(i, j, diagVal + delta, 1);
                }

                // 1:2 compound match (e.g. SRT "23" vs ASR "twenty" + "three")
                if (j >= 2 && sNorm) {
                    const prev12 = getScore(i - 1, j - 2);
                    if (prev12 > NEG_INF / 2) {
                        const mergedCloudNorm = normalizeForStrictTextMatch(`${cloudWords[j - 2].word} ${cloudWords[j - 1].word}`);
                        const sim12 = _wordNormSimilarity(sNorm, mergedCloudNorm);
                        if (sim12 >= 0.82) {
                            setCell(i, j, prev12 + 2.35 * sim12, 4);
                        }
                    }
                }

                // 2:1 compound match (e.g. SRT "twenty" + "three" vs ASR "23")
                if (i >= 2 && cNorm) {
                    const prev21 = getScore(i - 2, j - 1);
                    if (prev21 > NEG_INF / 2) {
                        const mergedSrtNorm = normalizeForStrictTextMatch(`${srtTokens[i - 2].word} ${srtTokens[i - 1].word}`);
                        const sim21 = _wordNormSimilarity(mergedSrtNorm, cNorm);
                        if (sim21 >= 0.82) {
                            setCell(i, j, prev21 + 2.35 * sim21, 5);
                        }
                    }
                }
            }
        }

        // Backtrack from (N, M) (or best reachable end column if M had trailing noise)
        let curI = N;
        let curJ = M;
        if (getScore(N, M) <= NEG_INF / 2) {
            let bestJ = jBounds[N][0];
            let bestV = NEG_INF;
            for (let j = jBounds[N][0]; j <= jBounds[N][1]; j++) {
                const v = getScore(N, j);
                if (v > bestV) { bestV = v; bestJ = j; }
            }
            curJ = bestJ;
        }

        while (curI > 0 && curJ > 0) {
            const [jMin, jMax] = jBounds[curI];
            if (curJ < jMin || curJ > jMax) break;
            const op = ptrs[curI][curJ - jMin];
            if (op === 1) {
                const sim = _wordNormSimilarity(srtTokens[curI - 1].norm, cloudWords[curJ - 1].norm);
                if (sim >= 0.55 || (!srtTokens[curI - 1].norm && !cloudWords[curJ - 1].norm)) {
                    srtTokens[curI - 1].start = cloudWords[curJ - 1].start;
                    srtTokens[curI - 1].end = cloudWords[curJ - 1].end;
                    srtTokens[curI - 1].matched = true;
                }
                curI--; curJ--;
            } else if (op === 4 && curJ >= 2) {
                srtTokens[curI - 1].start = cloudWords[curJ - 2].start;
                srtTokens[curI - 1].end = cloudWords[curJ - 1].end;
                srtTokens[curI - 1].matched = true;
                curI--; curJ -= 2;
            } else if (op === 5 && curI >= 2) {
                const cStart = cloudWords[curJ - 1].start;
                const cEnd = Math.max(cStart + 0.04, cloudWords[curJ - 1].end);
                const mid = Math.round(((cStart + cEnd) * 0.5) * 1000) / 1000;
                srtTokens[curI - 2].start = cStart;
                srtTokens[curI - 2].end = Math.max(cStart + 0.02, mid);
                srtTokens[curI - 2].matched = true;
                srtTokens[curI - 1].start = mid;
                srtTokens[curI - 1].end = Math.max(mid + 0.02, cEnd);
                srtTokens[curI - 1].matched = true;
                curI -= 2; curJ--;
            } else if (op === 2) {
                curI--;
            } else if (op === 3) {
                curJ--;
            } else {
                break;
            }
        }

        // Interpolate any unmatched SRT tokens between nearest matched neighbors
        let idx = 0;
        const globalFirstStart = cloudWords[0].start;
        const globalLastEnd = cloudWords[M - 1].end;
        while (idx < N) {
            if (srtTokens[idx].matched) { idx++; continue; }
            const gapStart = idx;
            while (idx < N && !srtTokens[idx].matched) idx++;
            const gapCount = idx - gapStart;
            const prevMatched = gapStart > 0 ? srtTokens[gapStart - 1] : null;
            const nextMatched = idx < N ? srtTokens[idx] : null;
            const fallbackStart = prevMatched ? prevMatched.end : Math.min(srtTokens[gapStart].cueStart, globalFirstStart);
            const fallbackEnd = nextMatched
                ? Math.max(fallbackStart + 0.02 * gapCount, nextMatched.start)
                : Math.max(fallbackStart + 0.06 * gapCount, Math.min(globalLastEnd + 0.35, srtTokens[idx - 1].cueEnd));
            const span = Math.max(0.02 * gapCount, fallbackEnd - fallbackStart);
            for (let g = 0; g < gapCount; g++) {
                const s = fallbackStart + span * (g / gapCount);
                const e = fallbackStart + span * ((g + 1) / gapCount);
                srtTokens[gapStart + g].start = Math.round(s * 1000) / 1000;
                srtTokens[gapStart + g].end = Math.round(Math.max(s + 0.02, e) * 1000) / 1000;
            }
        }
    }

    const segments = [];
    let lastCueEnd = 0;
    for (let ci = 0; ci < cueTokenRanges.length; ci++) {
        const range = cueTokenRanges[ci];
        const cueToks = srtTokens.slice(range.startIdx, range.endIdx);
        if (!cueToks.length) continue;
        let segStart = Math.max(lastCueEnd, cueToks[0].start ?? range.cueStart);
        let segEnd = Math.max(segStart + 0.06, cueToks[cueToks.length - 1].end ?? range.cueEnd);
        const words = cueToks.map(t => ({
            word: t.word,
            start: Math.round(Math.max(segStart, t.start ?? segStart) * 1000) / 1000,
            end: Math.round(Math.max((t.start ?? segStart) + 0.02, t.end ?? segEnd) * 1000) / 1000,
        }));
        segStart = words[0].start;
        segEnd = Math.max(segStart + 0.06, words[words.length - 1].end);
        lastCueEnd = segEnd;
        segments.push({
            start: Math.round(segStart * 1000) / 1000,
            end: Math.round(segEnd * 1000) / 1000,
            text: range.text,
            words,
        });
    }
    return segments;
}

function writeWordSegmentsSidecar(srtPath, segments) {
    if (!srtPath || !Array.isArray(segments) || !segments.length) return null;
    try {
        const sidecarPath = `${srtPath}.words.json`;
        fs.writeFileSync(sidecarPath, JSON.stringify({
            version: 1,
            updated_at: new Date().toISOString(),
            segments,
        }), 'utf-8');
        return sidecarPath;
    } catch (err) {
        console.warn('[字幕对齐] 写入逐词时间轴伴生文件失败:', err?.message || err);
        return null;
    }
}

/**
 * 注册所有 IPC API 路由
 */
function registerAPIHandlers() {
    if (!ipcMain) return;
    // ==================== 通用 API 调用接口 ====================
    ipcMain.handle('api-call', async (event, endpoint, data) => {
        assertTrustedRenderer(event);
        const requestId = String(data?.request_id || '');
        try {
            if (endpoint === 'media/auto-edit-cancel') {
                const controller = activeAutoEditRequests.get(requestId);
                if (controller) controller.abort();
                // IPC 请求本身会等到后台清理完成才返回；先推送回执，避免用户误以为按钮没生效。
                if (controller) {
                    event.sender.send('auto-edit-progress', {
                        request_id: requestId,
                        stage: 'cancelled',
                        message: '已收到停止指令，正在中断当前上传、识别或导出步骤…',
                    });
                }
                return { success: true, data: { cancelled: Boolean(controller) } };
            }
            const isAutoEdit = endpoint === 'media/convert' && data?.mode === 'auto_edit';
            const controller = isAutoEdit ? new AbortController() : null;
            if (controller && requestId) activeAutoEditRequests.set(requestId, controller);
            const result = await routeAPI(endpoint, data || {}, (progress) => {
                try {
                    const channel = endpoint === 'subtitle/generate'
                        ? 'subtitle-progress'
                        : (endpoint === 'media/archive-autoedit-selected-tasks' || endpoint === 'media/archive-autoedit-failed-tasks'
                            ? 'autoedit-archive-progress'
                            : 'auto-edit-progress');
                    event.sender.send(channel, {
                        ...progress,
                        request_id: data?.request_id || null,
                    });
                } catch (_) { }
            }, event.sender);
            return { success: true, data: result };
        } catch (error) {
            const rawMsg = String(error.message || 'Unknown error');
            const safeMsg = (rawMsg.includes('AUTOEDIT_TEXT_MISMATCH') || rawMsg.includes('TEXT_MISMATCH'))
                ? rawMsg
                : rawMsg.replace(/[a-zA-Z0-9_-]{20,}/g, (m) => /^(AUTO_SOURCE_MATCH_NOT_FOUND|AUTO_SOURCE_MATCH_REQUIRED)$/.test(m) ? m : '***');
            console.error(`[API Error] ${endpoint}: ${rawMsg}`);
            if (error.stack) console.error(error.stack);
            return { success: false, error: safeMsg };
        } finally {
            if (requestId) activeAutoEditRequests.delete(requestId);
        }
    });

    // ==================== 文件上传（需要特殊处理 Buffer） ====================
    ipcMain.handle('api-upload', async (event, endpoint, fileBuffer, fileName, formData) => {
        assertTrustedRenderer(event);
        try {
            const result = await routeUpload(endpoint, fileBuffer, fileName, formData || {});
            return { success: true, data: result };
        } catch (error) {
            const rawMsg = String(error.message || 'Unknown error');
            const safeMsg = (rawMsg.includes('AUTOEDIT_TEXT_MISMATCH') || rawMsg.includes('TEXT_MISMATCH'))
                ? rawMsg
                : rawMsg.replace(/[a-zA-Z0-9_-]{20,}/g, (m) => /^(AUTO_SOURCE_MATCH_NOT_FOUND|AUTO_SOURCE_MATCH_REQUIRED)$/.test(m) ? m : '***');
            console.error(`[Upload Error] ${endpoint}: request failed`);
            return { success: false, error: safeMsg };
        }
    });
}

async function _handleLibraryRoute(ep, data = {}) {
    const isLiveProject = ep.startsWith('live-projects/');
    const prefix = isLiveProject ? 'live-projects/' : 'templates/';
    const action = ep.slice(prefix.length);
    const store = isLiveProject ? templateService.liveProjectStore : templateService.templateStore;
    const itemLabel = isLiveProject ? '工程' : '模板';

    if (isLiveProject && action === 'import-from-templates') {
        return templateService.importTemplatesIntoLiveProjects(data || {});
    }
    if (isLiveProject && action === 'scan-historical-empty-rows') {
        return typeof store.scanHistoricalEmptyRowsAsync === 'function'
            ? await store.scanHistoricalEmptyRowsAsync(data || {})
            : store.scanHistoricalEmptyRows(data || {});
    }
    if (isLiveProject && action === 'clean-historical-empty-rows') {
        return typeof store.cleanHistoricalEmptyRowsAsync === 'function'
            ? await store.cleanHistoricalEmptyRowsAsync(data || {})
            : store.cleanHistoricalEmptyRows(data || {});
    }

    switch (action) {
        case 'folders/delete': return store.deleteEmptyFolder(data.id);
        case 'folders/reorder': return store.reorderLibrary(data.order, data.parentId);
        case 'folders/list': return store.readFolders();
        case 'folders/create': return store.createFolder(data.name, data.parentId);
        case 'folders/rename': return store.renameFolder(data.id, data.name);
        case 'folders/move': return store.moveItemsToFolder(data.ids, data.folderId);
        case 'folders/move-folders': return store.moveFolders(data.folderIds, data.targetParentId);
        case 'list': return store.list();
        case 'get-many': return store.getByIds(data.ids);
        case 'reorder': return store.reorder(data.ids);
        case 'thumbnail': return store.updateThumbnail(data.id, data.thumbnail);
        case 'get':
            if (!data.id) throw new Error(`缺少${itemLabel} ID`);
            return store.get(data.id);
        case 'save':
            if (!data.name) throw new Error(`缺少${itemLabel}名称`);
            if (!data.projectData) throw new Error('缺少工程数据');
            return store.save(data);
        case 'delete':
            if (!data.id) throw new Error(`缺少${itemLabel} ID`);
            return store.delete(data.id);
        case 'rename':
            if (!data.id || !data.name) throw new Error(`缺少${itemLabel} ID 或新名称`);
            return store.rename(data.id, data.name);
        case 'export-archive': {
            if (!data.id) throw new Error(`缺少${itemLabel} ID`);
            const tplData = store.get(data.id);
            const exportId = `archive_${Date.now()}`;
            const tmpDir = settingsService.getSecureTmpDir(exportId);
            const assetsDir = path.join(tmpDir, 'Assets');
            fs.mkdirSync(assetsDir, { recursive: true });

            const assetMap = {};
            function extractAndRewritePaths(obj) {
                if (typeof obj === 'string') {
                    let checkPath = obj;
                    let uriPrefix = '';
                    if (checkPath.startsWith('local-media://')) {
                        uriPrefix = 'local-media://';
                        checkPath = checkPath.replace('local-media://', '');
                    }
                    if (process.platform === 'win32' && checkPath.startsWith('/') && checkPath.includes(':')) {
                        checkPath = checkPath.substring(1);
                    }
                    if (checkPath.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(checkPath)) {
                        try {
                            if (fs.existsSync(checkPath) && fs.statSync(checkPath).isFile()) {
                                if (!assetMap[checkPath]) {
                                    const ext = path.extname(checkPath);
                                    const base = path.basename(checkPath, ext);
                                    const newName = `${base}_${Object.keys(assetMap).length}${ext}`;
                                    assetMap[checkPath] = newName;
                                    fs.copyFileSync(checkPath, path.join(assetsDir, newName));
                                }
                                return `${uriPrefix}Assets/${assetMap[checkPath]}`;
                            }
                        } catch (e) {}
                    }
                    return obj;
                }
                if (Array.isArray(obj)) {
                    for (let i = 0; i < obj.length; i++) obj[i] = extractAndRewritePaths(obj[i]);
                    return obj;
                }
                if (obj !== null && typeof obj === 'object') {
                    for (const key of Object.keys(obj)) obj[key] = extractAndRewritePaths(obj[key]);
                    return obj;
                }
                return obj;
            }

            const rewrittenProjectData = extractAndRewritePaths(tplData.projectData);
            const exportObj = {
                _format: 'videokit-template-archive',
                _version: 1,
                name: tplData.name,
                description: tplData.description || '',
                thumbnail: tplData.thumbnail || '',
                tags: tplData.tags || [],
                createdAt: tplData.createdAt,
                projectData: rewrittenProjectData,
            };

            fs.writeFileSync(path.join(tmpDir, 'template.json'), JSON.stringify(exportObj, null, 2), 'utf-8');
            const zipPath = settingsService.secureTmpFile(`Template_${tplData.name || 'Archive'}_${Date.now()}`, '.vkpkg');
            const archiver = require('archiver');
            await new Promise((resolve, reject) => {
                const output = fs.createWriteStream(zipPath);
                const archive = archiver('zip', { zlib: { level: 6 } });
                output.on('close', resolve);
                archive.on('error', reject);
                archive.pipe(output);
                archive.directory(tmpDir, false);
                archive.finalize();
            });
            try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) {}
            return { message: '归档导出完成', zip_path: zipPath, name: tplData.name };
        }
        case 'import-archive': {
            const zipPath = data.zip_path;
            if (!zipPath || !fs.existsSync(zipPath)) throw new Error('无效的归档文件');
            const extractDir = settingsService.getSecureTmpDir(`import_${Date.now()}`);
            const extract = require('./services/safeExtract');
            await extract(zipPath, { dir: extractDir });

            const jsonPath = path.join(extractDir, 'template.json');
            if (!fs.existsSync(jsonPath)) {
                try { fs.rmSync(extractDir, { recursive: true, force: true }); } catch (e) {}
                throw new Error('归档包内找不到 template.json，不是有效的模板包');
            }
            const parsed = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));
            if (parsed._format !== 'videokit-template-archive') {
                try { fs.rmSync(extractDir, { recursive: true, force: true }); } catch (e) {}
                throw new Error('不支持的归档格式');
            }

            const electronApp = require('electron')?.app;
            const userDataDir = (electronApp && typeof electronApp.getPath === 'function')
                ? electronApp.getPath('userData')
                : path.join(os.homedir(), '.videokit');
            const assetBucket = isLiveProject ? 'videokit-live-projects' : 'videokit-templates';
            const permAssetsDir = path.join(userDataDir, assetBucket, 'assets', `${isLiveProject ? 'prj' : 'tpl'}_${Date.now()}`);
            fs.mkdirSync(permAssetsDir, { recursive: true });
            const tmpAssetsDir = path.join(extractDir, 'Assets');
            if (fs.existsSync(tmpAssetsDir)) {
                fs.cpSync(tmpAssetsDir, permAssetsDir, { recursive: true });
            }

            function restorePaths(obj) {
                if (typeof obj === 'string') {
                    let checkPath = obj;
                    let uriPrefix = '';
                    if (checkPath.startsWith('local-media://')) {
                        uriPrefix = 'local-media://';
                        checkPath = checkPath.replace('local-media://', '');
                    }
                    if (checkPath.startsWith('Assets/')) {
                        const rel = checkPath.replace('Assets/', '');
                        const resolvedAsset = path.resolve(permAssetsDir, rel);
                        const relToBase = path.relative(permAssetsDir, resolvedAsset);
                        if (relToBase.startsWith('..') || path.isAbsolute(relToBase)) {
                            return `${uriPrefix}${path.join(permAssetsDir, path.basename(rel))}`;
                        }
                        return `${uriPrefix}${resolvedAsset}`;
                    }
                    return obj;
                }
                if (Array.isArray(obj)) {
                    for (let i = 0; i < obj.length; i++) obj[i] = restorePaths(obj[i]);
                    return obj;
                }
                if (obj !== null && typeof obj === 'object') {
                    for (const key of Object.keys(obj)) obj[key] = restorePaths(obj[key]);
                    return obj;
                }
                return obj;
            }

            const res = store.save({
                name: parsed.name,
                description: parsed.description || '',
                thumbnail: parsed.thumbnail || '',
                tags: parsed.tags || [],
                folderId: data.folderId,
                projectData: restorePaths(parsed.projectData),
            });
            try { fs.rmSync(extractDir, { recursive: true, force: true }); } catch (e) {}
            return { message: '导入成功', id: res.id, name: parsed.name };
        }
        default:
            throw new Error(`未知的 API 接口: ${ep}`);
    }
}

/**
 * API 路由分发
 */
async function routeAPI(endpoint, data, progressSender = null, sender = null) {
    // 去除前导斜杠
    const ep = endpoint.replace(/^\/?(api\/)?/, '');

    if (ep.startsWith('templates/') || ep.startsWith('live-projects/')) {
        return await _handleLibraryRoute(ep, data);
    }

    if (ep.startsWith('tl-cloud/')) {
        if (ep === 'tl-cloud/config') return tlSubtitleCloud.getConfig();
        if (ep === 'tl-cloud/set-config') return tlSubtitleCloud.saveConfig(data || {});
        if (ep === 'tl-cloud/catalog') return await tlSubtitleCloud.fetchCatalog(data || {});
        if (ep === 'tl-cloud/item') return await tlSubtitleCloud.fetchItem(data?.code || data?.id || '');
        if (ep === 'tl-cloud/plan') return await tlSubtitleCloud.fetchPlan(data?.code || data?.planCode || '');
        if (ep === 'tl-cloud/fonts') return await tlSubtitleCloud.fetchFonts();
        if (ep === 'tl-cloud/sync-check') return await tlSubtitleCloud.checkSyncStatus();
        if (ep === 'tl-cloud/download-asset') return await tlSubtitleCloud.downloadAssetToLocal(data?.url || '', data?.filename || '');
        if (ep === 'tl-cloud/render') return await tlSubtitleCloud.renderWithCloudCli(data || {});
        throw new Error(`未知 tl-cloud 接口: ${ep}`);
    }

    if (ep === 'updater/get-push-feed') {
        const { getPushFeedUrl } = require('./updater');
        return { pushFeedUrl: getPushFeedUrl() };
    }
    if (ep === 'updater/set-push-feed') {
        const { setPushFeedUrl } = require('./updater');
        return { pushFeedUrl: setPushFeedUrl(data?.pushFeedUrl || '') };
    }

    switch (ep) {
        // ==================== 健康检查 ====================
        case 'health':
            return { status: 'ok', uptime: process.uptime(), backend: 'nodejs' };

        // ==================== 设置 ====================
        case 'queue-library/list':
        case 'queue-library/save':
        case 'queue-library/load': {
            const { createQueueLibrary } = require('./services/queueLibrary');
            const sharedProfile = require('./services/sharedProfile');
            const electronApp = require('electron')?.app;
            const userDataDir = (electronApp && typeof electronApp.getPath === 'function')
                ? electronApp.getPath('userData')
                : path.join(os.homedir(), '.videokit');
            const primaryRoot = path.join(
                sharedProfile.getPrimarySharedProfileDir() || userDataDir,
                'queue-library',
            );
            const extraRoots = sharedProfile.getCandidateQueueLibraryDirs();
            const library = createQueueLibrary(primaryRoot, extraRoots);
            if (ep.endsWith('/list')) return { queues: library.list() };
            if (ep.endsWith('/save')) return library.save(data.name, data.snapshot);
            return library.load(data.id);
        }

        case 'settings/gladia-keys':
            // Compatibility view: the settings screen intentionally shows the
            // user's own Gladia pool in its editable textarea.
            if (data._method === 'GET') return { keys: settingsService.loadTranscriptionProviders().providers.gladia.keys || [] };
            settingsService.saveGladiaKeys(data);
            return { message: '保存成功' };

        case 'settings/transcription-providers':
            if (data._method === 'GET') return settingsService.getPublicTranscriptionProviders();
            return settingsService.saveTranscriptionProviders(data);

        case 'settings/parse-api-keys': {
            const trans = settingsService.loadTranscriptionProviders();
            const gemini = settingsService.loadGeminiKeys();
            const eleven = settingsService.loadElevenLabsSettings();
            const existingByProvider = {
                gladia: trans.providers?.gladia?.keys || [],
                groq: trans.providers?.groq?.keys || [],
                deepgram: trans.providers?.deepgram?.keys || [],
                gemini: gemini.keys || [],
                elevenlabs: eleven.api_keys || [],
            };
            return apiKeyImportService.extractAndClassifyApiKeys(
                data.rawText || data.text || '',
                {
                    forcedProvider: data.forcedProvider || '',
                    existingByProvider,
                }
            );
        }

        case 'settings/test-transcription-keys': {
            const provider = String(data.provider || 'gladia').trim().toLowerCase();
            let keys = Array.isArray(data.keys) ? data.keys : null;
            if (!keys || keys.length === 0) {
                const trans = settingsService.loadTranscriptionProviders();
                keys = trans.providers?.[provider]?.keys || [];
            } else {
                keys = apiKeyImportService.sanitizeProviderKeyList(provider, keys);
            }
            return await apiKeyImportService.testTranscriptionKeys(provider, keys, Number(data.concurrency) || 4);
        }

        case 'settings/local-whisper/status':
            return await localFasterWhisper.getLocalWhisperPluginStatus();

        case 'settings/local-whisper/install-state':
            return localFasterWhisper.getLocalWhisperInstallState();

        case 'settings/local-whisper/install': {
            if (data && data.background) {
                localFasterWhisper.installLocalWhisperPlugin(data).catch((err) => {
                    console.warn('[LocalWhisper] 后台安装失败:', err.message);
                });
                return { ok: true, started: true, installState: localFasterWhisper.getLocalWhisperInstallState() };
            }
            return await localFasterWhisper.installLocalWhisperPlugin(data || {});
        }

        case 'settings/transcription-records':
            return { records: cloudTranscription.getTranscriptionRecords() };

        case 'settings/transcription-records/clear':
            cloudTranscription.clearTranscriptionRecords();
            return { message: '清空成功' };

        case 'settings/gemini-keys':
            if (data._method === 'GET') return settingsService.loadGeminiKeys();
            settingsService.saveGeminiKeys(data);
            return { message: '保存成功' };

        case 'settings/ai-agent': {
            const aiAgentSettings = require('./services/aiAgentSettings');
            if (data._method === 'GET') {
                const cfg = aiAgentSettings.loadAiAgentConfig();
                return {
                    ...cfg,
                    summary: aiAgentSettings.getAiAgentPublicSummary(cfg),
                    presets: aiAgentSettings.PROVIDER_PRESETS,
                };
            }
            const saved = aiAgentSettings.saveAiAgentConfig(data || {});
            return {
                ok: true,
                message: 'AI Agent 大模型配置已保存',
                ...saved,
                summary: aiAgentSettings.getAiAgentPublicSummary(saved),
            };
        }

        case 'settings/ai-agent/models':
            return await require('./services/aiAgentLlm').listAvailableModels(data || {});

        case 'settings/ai-agent/test':
            return await require('./services/aiAgentLlm').testAiAgentConnection(data || {});

        case 'settings/elevenlabs':
            if (data._method === 'GET') return settingsService.loadElevenLabsSettings();
            return settingsService.saveElevenLabsSettings(data);

        case 'settings/elevenlabs-keys-status':
            if (data._method === 'GET') return { keys: settingsService.loadElevenLabsKeysWithStatus() };
            settingsService.saveElevenLabsKeysWithStatus(data.keys || data);
            return { message: '保存成功' };

        case 'settings/replace-rules':
            if (data._method === 'GET') return settingsService.loadReplaceRules();
            settingsService.saveReplaceRules(data);
            return { message: '保存成功' };

        case 'settings/cloud-hub': {
            if (data._method === 'GET') return cloudHubService.loadCloudHubSettings();
            const saved = cloudHubService.saveCloudHubSettings(data);
            return { ok: true, status: 'success', settings: saved, ...saved };
        }

        case 'settings/cloud-hub/sync':
            return await cloudHubService.syncFromCloudHub(data);

        case 'settings/cloud-hub/push':
            return await cloudHubService.pushToCloudHub(data);

        case 'settings/cloud-hub/download-project':
            return await cloudHubService.downloadCloudProject(data);

        case 'settings/cloud-hub/local-list':
            return cloudHubService.loadLocalCloudProjectsRegistry(data || {});

        case 'settings/cloud-hub/local-get':
            return await cloudHubService.readLocalCloudProjectAsync(data || {});

        case 'settings/cloud-hub/clear-local':
            return cloudHubService.clearLocalCloudProjectCache(data || {});

        case 'settings/cloud-hub/fetch-presets':
            return await cloudHubService.fetchCloudPresetLibrary(data || {});

        case 'settings/cloud-hub/fetch-folder-intro':
            return await cloudHubService.fetchCloudProjectIntro(data || {});

        case 'settings/cloud-hub/worker-code':
            return {
                code: cloudHubService.getWorkerTemplateCode(data.variant),
                variant: data.variant === 'simple' ? 'simple' : 'kv',
            };

        case 'royalty-audio/catalog':
            return await royaltyAudioService.searchCatalog(data || {});

        case 'royalty-audio/download':
            return await royaltyAudioService.downloadTrack(data || {});

        case 'cloud-assets/list':
            return cloudAssetLibrary.listCloudAssetLibrary(data || {});

        case 'cloud-assets/add-source':
            return await cloudAssetLibrary.addOrRefreshCloudAssetSource(data || {});

        case 'cloud-assets/remove-source':
            return cloudAssetLibrary.removeCloudAssetSource(data || {});

        case 'cloud-assets/refresh-all':
            return await cloudAssetLibrary.refreshAllCloudAssetSources(data || {});

        case 'cloud-assets/download':
            return await cloudAssetLibrary.downloadCloudAsset(data || {});

        case 'cloud-assets/cache-dir':
            return { ok: true, dir: cloudAssetLibrary.getCloudAssetCacheDir() };

        case 'hook-library/info':
            return hookVideoLibrary.listCachedHookVideos();

        case 'hook-library/scan-folder':
            return hookVideoLibrary.scanHookVideoFolder(data?.folderPath || '', {
                series: data?.series || '',
                maxDepth: data?.maxDepth,
                source: data?.source || 'local',
            });

        case 'hook-library/resolve-output':
            return hookVideoLibrary.resolveCachedOutputPath(data?.fileName || '', data?.series || '');

        case 'hook-library/delete-cached':
            return hookVideoLibrary.deleteCachedHookVideo(data?.filePath || '');

        case 'hook-library/open-cache-dir':
            return await settingsService.openFolder(hookVideoLibrary.getHookCacheDir());

        case 'hook-library/cloud-config':
            if (data && (Array.isArray(data.sources) || typeof data.lastHubUrl === 'string')) {
                return hookVideoLibrary.saveCloudHookConfig(data);
            }
            return hookVideoLibrary.loadCloudHookConfig();

        case 'hook-library/cloud-from-hub':
            return await hookVideoLibrary.fetchCloudHookSourcesFromHub(data || {});

        case 'hook-library/cloud-list':
            return await hookVideoLibrary.listCloudHookVideos(data?.url || '', data || {});

        case 'hook-library/cloud-download':
            return await hookVideoLibrary.downloadCloudHookVideo(data || {});

        case 'hook-library/ensure-thumb':
            return await hookVideoLibrary.ensureHookThumbnail(data?.filePath || '');

        case 'royalty-audio/audition':
            return await royaltyAudioService.auditionTrack(data || {});

        case 'royalty-audio/local-list':
            return royaltyAudioService.listLocalTracks();

        case 'royalty-audio/delete-cached':
            return royaltyAudioService.deleteLocalTrack(data?.id || data?.localPath || '');

        case 'royalty-audio/open-folder':
            return await settingsService.openFolder(royaltyAudioService.getCacheRootDir());

        case 'languages':
            return { languages: settingsService.getLanguages() };

        // ==================== 文件操作 ====================
        case 'open-folder':
            return await settingsService.openFolder(data.path);

        case 'media/rename-original-clips': {
            const clips = data.clips || []; // array of { source, index }
            const renamed = [];
            const cacheDir = settingsService.getSecureTmpDir('videokit_autoedit_cache');

            for (const item of clips) {
                const source = item.source;
                const index = parseInt(item.index, 10);
                if (!source || isNaN(index)) continue;
                if (!fs.existsSync(source)) {
                    console.warn(`[Rename] File not found: ${source}`);
                    continue;
                }

                try {
                    const stat = fs.statSync(source);
                    const dir = path.dirname(source);
                    const base = path.basename(source);
                    const extName = path.extname(source);

                    // Strip existing digits-hyphen prefix if present
                    const cleanBase = base.replace(/^\d+-/, '');
                    const padIndex = String(index).padStart(2, '0');
                    const newBaseName = `${padIndex}-${path.parse(cleanBase).name}`;
                    const newBase = `${newBaseName}${extName}`;
                    const newPath = path.join(dir, newBase);

                    if (source !== newPath) {
                        // Compute cache keys before renaming
                        const oldBaseName = path.parse(source).name.replace(/[^\w.-]+/g, '_');
                        const sanitizedNewBaseName = newBaseName.replace(/[^\w.-]+/g, '_');
                        
                        const oldCacheKey = crypto
                            .createHash('sha1')
                            .update(`${source}|${stat.size}|${Math.floor(stat.mtimeMs)}`)
                            .digest('hex')
                            .slice(0, 12);
                            
                        // Perform the file rename
                        fs.renameSync(source, newPath);
                        renamed.push({ oldPath: source, newPath: newPath });
                        console.log(`[Rename] Renamed file: ${base} -> ${newBase}`);

                        // Get updated stat to compute new cache key
                        const postStat = fs.statSync(newPath);
                        const newCacheKey = crypto
                            .createHash('sha1')
                            .update(`${newPath}|${postStat.size}|${Math.floor(postStat.mtimeMs)}`)
                            .digest('hex')
                            .slice(0, 12);

                        // Rename associated cache files
                        if (fs.existsSync(cacheDir)) {
                            const cacheFiles = fs.readdirSync(cacheDir);
                            for (const f of cacheFiles) {
                                if (f.includes(`_${oldCacheKey}_autoedit.`)) {
                                    const suffix = `_${oldBaseName}_${oldCacheKey}_autoedit.`;
                                    const idx = f.indexOf(suffix);
                                    if (idx !== -1) {
                                        const langCode = f.substring(0, idx);
                                        const ext = f.split('.').pop();
                                        const newCacheFileName = `${langCode}_${sanitizedNewBaseName}_${newCacheKey}_autoedit.${ext}`;
                                        const oldCacheFilePath = path.join(cacheDir, f);
                                        const newCacheFilePath = path.join(cacheDir, newCacheFileName);
                                        try {
                                            if (fs.existsSync(oldCacheFilePath)) {
                                                fs.renameSync(oldCacheFilePath, newCacheFilePath);
                                                console.log(`[Cache Rename] Renamed cache file: ${f} -> ${newCacheFileName}`);
                                            }
                                        } catch (cacheErr) {
                                            console.error(`[Cache Rename] Failed to rename cache file ${f}: ${cacheErr.message}`);
                                        }
                                    }
                                }
                            }
                        }
                    }
                } catch (err) {
                    console.error(`[Rename] Failed to rename ${source}: ${err.message}`);
                }
            }
            return { success: true, renamed };
        }

        // ==================== ElevenLabs ====================
        case 'elevenlabs/web-login':
            return elevenlabsAuth.openElevenLabsAuthWindow(sender);

        case 'elevenlabs/web-logout':
            return await elevenlabsAuth.clearElevenLabsSession(sender);

        case 'elevenlabs/web-status':
            return await elevenlabsAuth.validateStoredSession({
                force: !!data.force,
                webContents: sender,
            });

        case 'elevenlabs/web-token-manual': {
            // 手动粘贴 Token
            const settingsData = elevenlabsService.loadSettings();
            const tokenData = {};
            if (data.authorization) tokenData.authorization = data.authorization;
            if (data.xiApiKey) tokenData.xiApiKey = data.xiApiKey;
            if (data.cookie) tokenData.cookie = data.cookie;
            if (!tokenData.authorization && !tokenData.xiApiKey) {
                return { success: false, message: '请至少提供 Authorization Token 或 xi-api-key' };
            }
            settingsData.web_token = tokenData;
            // 关键：同时激活 web token 模式，否则 loadKeys() 不会把它加入轮询池
            settingsData.use_web_token = true;
            settingsData.web_token_enabled = true;
            settingsData.web_token_manual_disabled = false;
            settingsData.web_token_auto_disabled = false;
            elevenlabsService.saveSettings(settingsData);
            console.log('[ElevenLabs] 手动保存 Web Token 成功，已自动启用 web token 模式');

            // 验证 Token 是否有效
            try {
                const status = await elevenlabsAuth.validateStoredSession({
                    force: true,
                    webContents: sender,
                });
                return {
                    success: status.valid,
                    message: status.valid ? `✅ ${status.message}` : `⚠️ ${status.message}`,
                    status,
                };
            } catch (verifyErr) {
                return { success: false, message: `Token 验证失败：${verifyErr.message}` };
            }
        }

        case 'elevenlabs/voices': {
            const keys = elevenlabsService.loadKeys();
            if (!keys || keys.length === 0) return { voices: [], error: '未配置 API Key' };
            // 依次尝试所有可用 Key，遇到 401 自动停用并切换下一个
            let lastError = null;
            for (let i = 0; i < keys.length; i++) {
                const apiKey = keys[i];
                try {
                    // Web Token 默认启用扩展模式；也允许前端显式请求社区热门音色。
                    const extended = data.extended === true || data.include_shared === true || apiKey === '__WEB_TOKEN__';
                    const voices = await elevenlabsService.getVoices(apiKey, extended);
                    return { voices };
                } catch (e) {
                    lastError = e;
                    const msg = (e.message || '').toLowerCase();
                    // 401/auth 错误 → 自动停用这把 Key，尝试下一把
                    if (msg.includes('401') || msg.includes('invalid') || msg.includes('unauthorized')) {
                        console.log(`[ElevenLabs] Key${i + 1} 获取音色失败(auth)，自动停用并切换下一个`);
                        try { elevenlabsService.setKeyEnabled(apiKey, false, 'auth'); } catch {}
                        continue;
                    }
                    // 其他错误也尝试下一把
                    console.log(`[ElevenLabs] Key${i + 1} 获取音色失败: ${e.message}，尝试下一个`);
                }
            }
            return { voices: [], error: lastError ? lastError.message : '所有 Key 均失败' };
        }

        case 'elevenlabs/search': {
            const keys = elevenlabsService.loadKeys();
            if (!keys || keys.length === 0) return { voices: [], error: '未配置 API Key' };
            const apiKey = elevenlabsService.selectKey(keys, data.key_index);
            const voices = await elevenlabsService.searchVoices(apiKey, data.search_term);
            return { voices };
        }

        case 'elevenlabs/add-voice': {
            const keys = elevenlabsService.loadKeys();
            if (!keys || keys.length === 0) throw new Error('未配置 API Key');
            const apiKey = elevenlabsService.selectKey(keys, data.key_index);
            return await elevenlabsService.addVoice(apiKey, data.public_voice_id, data.name || 'My Voice', data.auto_delete !== false);
        }

        case 'elevenlabs/delete-voice': {
            const keys = elevenlabsService.loadKeys();
            if (!keys || keys.length === 0) throw new Error('未配置 API Key');
            const apiKey = elevenlabsService.selectKey(keys, data.key_index);
            return await elevenlabsService.deleteVoice(apiKey, data.voice_id);
        }

        case 'elevenlabs/quota': {
            const keys = elevenlabsService.loadKeys();
            if (!keys || keys.length === 0) return { usage: -1, limit: -1, error: '未配置 API Key' };
            const apiKey = elevenlabsService.selectKey(keys, data.key_index);
            return await elevenlabsService.getQuota(apiKey);
        }

        case 'elevenlabs/all-quotas':
            return await elevenlabsService.getAllQuotas();

        case 'elevenlabs/key-count': {
            const keys = elevenlabsService.loadKeys();
            return { count: Array.isArray(keys) ? keys.length : 0 };
        }

        case 'elevenlabs/tts': {
            const keys = elevenlabsService.loadKeys();
            if (!keys || keys.length === 0) throw new Error('未配置 API Key');
            if (!data.text || !data.voice_id) throw new Error('缺少必需参数');

            let stabilityVal = parseFloat(data.stability || 0.5);
            if (stabilityVal > 1) stabilityVal /= 100;
            stabilityVal = Math.max(0, Math.min(1, stabilityVal));

            const { audio, usedKey } = await elevenlabsService.requestTTSWithRotation(
                keys, data.voice_id, data.text,
                data.model_id || 'eleven_multilingual_v2',
                stabilityVal,
                data.output_format || 'mp3_44100_128',
                data.key_index
            );

            let savePath = data.save_path;
            if (!savePath) {
                savePath = elevenlabsService.buildTTSSavePath(data.text, data.output_format || 'mp3_44100_128', 'tts');
            }
            fs.writeFileSync(savePath, audio);
            return { message: '生成成功', file_path: savePath, used_key: usedKey };
        }

        case 'elevenlabs/tts-batch': {
            const keys = elevenlabsService.loadKeys();
            if (!keys || keys.length === 0) throw new Error('未配置 API Key');
            const items = data.items || [];
            if (items.length === 0) throw new Error('缺少生成项目');

            const defaultModelId = data.model_id || data.default_model_id || 'eleven_multilingual_v2';
            let stabilityVal = parseFloat(data.stability || 0.5);
            if (stabilityVal > 1) stabilityVal /= 100;
            const outputFormat = data.output_format || 'mp3_44100_128';

            const results = [];
            for (let i = 0; i < items.length; i++) {
                const item = items[i];
                const itemModelId = item.model_id || defaultModelId;
                const parsedSeq = Number(item.seq_num);
                const seqNum = Number.isFinite(parsedSeq) && parsedSeq > 0 ? Math.floor(parsedSeq) : (i + 1);
                const seqPrefix = String(seqNum).padStart(3, '0');
                try {
                    const { audio, usedKey } = await elevenlabsService.requestTTSWithRotation(
                        keys, item.voice_id || data.voice_id, item.text,
                        itemModelId, stabilityVal, outputFormat, item.key_index ?? data.key_index
                    );
                    let savePath = item.save_path;
                    if (!savePath) {
                        savePath = elevenlabsService.buildTTSSavePath(item.text, outputFormat, 'batch', seqPrefix);
                    }
                    fs.writeFileSync(savePath, audio);
                    results.push({ index: i, seq_num: seqNum, success: true, file_path: savePath, used_key: usedKey });
                } catch (e) {
                    results.push({ index: i, seq_num: seqNum, success: false, error: e.message });
                }
            }
            return { results, total: items.length, success_count: results.filter(r => r.success).length };
        }

        case 'edge-tts/voices':
            return await require('./services/edgeTts').listVoices(!!data.refresh);

        case 'edge-tts/preview':
            return await require('./services/edgeTts').preview(data);

        case 'edge-tts/save-item':
            return await require('./services/edgeTts').saveItem(data);

        case 'edge-tts/create-zip':
            return await require('./services/edgeTts').createZip(data);

        case 'google-tts/voices':
            return await require('./services/googleTts').listVoices(!!data.refresh);

        case 'google-tts/keys': {
            if (data._method === 'GET') {
                return settingsService.loadGeminiKeys();
            }
            const existing = settingsService.loadGeminiKeys() || {};
            const ttsKeys = Array.isArray(data.tts_keys)
                ? data.tts_keys.map(k => String(k || '').trim()).filter(Boolean)
                : (Array.isArray(data.keys) ? data.keys.map(k => String(k || '').trim()).filter(Boolean) : (existing.tts_keys || []));
            const mergedKeys = [...new Set([...(existing.keys || []), ...ttsKeys])];
            settingsService.saveGeminiKeys({
                ...existing,
                keys: data.syncAllKeys !== false ? mergedKeys : (existing.keys || []),
                tts_keys: ttsKeys,
                tts_model: data.tts_model || existing.tts_model || 'gemini-2.5-flash-preview-tts',
            });
            return { ok: true, count: ttsKeys.length, message: '保存成功' };
        }

        case 'google-tts/test-keys':
            return await require('./services/googleTts').testKeys(data);

        case 'google-tts/preview':
            return await require('./services/googleTts').preview(data);

        case 'google-tts/save-item':
            return await require('./services/googleTts').saveItem(data);

        case 'google-tts/create-zip':
            return await require('./services/googleTts').createZip(data);

        case 'tts/workflow':
        case 'elevenlabs/tts-workflow':
            return await workflowService.ttsWorkflow(data);

        case 'elevenlabs/retry-workflow-subtitles':
            return await workflowService.retryWorkflowSubtitles(data);

        case 'elevenlabs/sfx': {
            const keys = elevenlabsService.loadKeys();
            if (!keys || keys.length === 0) throw new Error('未配置 API Key');
            if (!data.prompt) throw new Error('缺少音效描述');
            const apiKey = elevenlabsService.selectKey(keys, data.key_index);
            const audio = await elevenlabsService.generateSFX(apiKey, data.prompt, data.duration || 5);
            let savePath = data.save_path;
            if (!savePath) {
                savePath = elevenlabsService.buildTTSSavePath(data.prompt, 'mp3_44100_128', 'sfx');
            }
            fs.writeFileSync(savePath, audio);
            return { message: '生成成功', file_path: savePath };
        }

        case 'elevenlabs/toggle-key': {
            // 必须加载包含已停用的 key，否则停用后找不到目标 key 无法重新启用
            const allKeys = elevenlabsService.loadKeys(true);
            if (!allKeys || allKeys.length === 0) throw new Error('未配置 API Key');
            const targetKey = data.api_key;
            if (!targetKey) throw new Error('缺少 api_key');
            elevenlabsService.setKeyEnabled(targetKey, data.enabled !== false, data.reason || '', data.source || 'manual');
            return { message: '已更新' };
        }

        // ==================== 字幕操作 ====================
        case 'srt/adjust':
            if (!data.src_path) throw new Error('缺少必需参数: src_path');
            return subtitleService.adjustSRT(data.src_path, {
                intervalTime: data.interval_time,
                charTime: data.char_time,
                minCharCount: data.min_char_count,
                scale: data.scale,
                ignore: data.ignore,
            });

        case 'srt/seamless':
            if (!data.src_path) throw new Error('缺少必需参数: src_path');
            return subtitleService.seamlessSRT(data.src_path);

        case 'srt/compute-char-time':
            if (!data.ref_path) throw new Error('缺少必需参数: ref_path');
            return subtitleService.computeCharTime(data.ref_path, data.interval_time);

        // ==================== AI 文案处理 ====================
        case 'ai/process-scripts': {
            if (!data.scripts || !Array.isArray(data.scripts)) {
                throw new Error('缺少文案列表');
            }
            const keysData = settingsService.loadGeminiKeys() || {};
            const keys = keysData.keys || [];
            const customPrompt = keysData.prompt || null;
            const geminiModel = keysData.model || null;
            return await geminiService.processScripts(data.scripts, keys, customPrompt, geminiModel);
        }

        case 'ai/test-keys': {
            if (!data.keys || !Array.isArray(data.keys) || data.keys.length === 0) throw new Error('缺少 API Keys');
            return await geminiService.testKeys(data.keys, data.model || null);
        }

        case 'ai/smart-export-names': {
            const rawItems = Array.isArray(data.items) ? data.items : [];
            const now = new Date();
            const defaultDateStr = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
            const dateStr = String(data.dateStr || defaultDateStr).replace(/[^0-9]/g, '').slice(0, 8) || defaultDateStr;

            const extractFirstSentence = (rawText) => {
                let cleaned = String(rawText || '')
                    .replace(/[\r\n]+/g, ' ')
                    .replace(/^\s*(?:\(?\s*(?:part|pt\.?|section|episode|ep\.?)\s*\d+(?:\s*of\s*\d+)?\s*\)?|\[?\d+\s*\/\s*\d+\]?|[（(]?[上下中]篇?[)）]?)\s*[:：.\-—]*\s*/i, '')
                    .replace(/^\s*\d+\s*[.、)\-]\s*/, '')
                    .replace(/^["'“”‘’«»「」『』\s]+/, '')
                    .trim();
                if (!cleaned) return '';
                const m = cleaned.match(/^(.{4,90}?)(?:[.!?。！？；;]+(?=\s|$|["'”’])|\n|$)/);
                let first = (m ? m[1] : cleaned).trim();
                const words = first.split(/\s+/);
                if (words.length > 16) {
                    first = words.slice(0, 14).join(' ');
                }
                if (first.length > 80) {
                    first = first.slice(0, 80).trim();
                }
                return first.replace(/["'“”‘’]+$/g, '').trim();
            };

            const sanitizeCnTitle = (str) => {
                let s = String(str || '').trim();
                s = s
                    .replace(/[\r\n\t]+/g, '')
                    .replace(/[<>:"/\\|?*]+/g, '')
                    .replace(/^[，。！？、；：“”‘’"',.!?;:\-_\s]+/, '')
                    .replace(/[，。！？、；：“”‘’"',.!?;:\-_\s]+$/, '');
                const clauseParts = s.split(/[。！？!?；;]/).map(p => p.trim()).filter(Boolean);
                if (clauseParts.length > 0) s = clauseParts[0];
                s = s.replace(/[，、：,:]+/g, '').replace(/\s+/g, ' ').trim();
                if (s.length > 22) s = s.slice(0, 22).trim();
                return s || '未命名文案';
            };

            const detectExplicitPart = (rawText) => {
                const t = String(rawText || '').trim();
                if (!t) return '';
                if (/(?:^\s*|\b)(?:part\s*1\b|pt\.?\s*1\b|\[?1\s*\/\s*2\]?|\(1\s*\/\s*2\)|上篇|（上）|\(上\))/i.test(t)) return '（上篇）';
                if (/(?:^\s*|\b)(?:part\s*2\b|pt\.?\s*2\b|\[?2\s*\/\s*2\]?|\(2\s*\/\s*2\)|下篇|（下）|\(下\))/i.test(t)) return '（下篇）';
                return '';
            };

            const isLikelyContinuationPair = (prevText, currText) => {
                const a = String(prevText || '').trim();
                const b = String(currText || '').trim();
                if (!a || !b || a === b) return false;
                if (a.length < 25 || b.length < 20) return false;
                const aEndsOpen = /[,;:\-—…]$|\.\.\.$|[a-zA-Z0-9\u4e00-\u9fa5]$/.test(a) && !/[.!?。！？]["'”’)]*$/.test(a);
                const bStartsLowerOrConn = /^[a-z]/.test(b)
                    || /^(?:and|but|so|yet|for|nor|because|then|however|therefore|moreover|furthermore|still|meanwhile|instead|otherwise|thus|hence|he|she|they|it|this|that|these|those|his|her|their|但是|然而|而且|接着|随后|因此|所以|于是|他|她|它|这|那)\b/i.test(b.replace(/^["'“”‘’\s]+/, ''));
                if (aEndsOpen || bStartsLowerOrConn) return true;
                const stopWords = new Set(['the', 'and', 'for', 'that', 'this', 'with', 'you', 'not', 'are', 'from', 'your', 'have', 'will', 'all', 'who', 'was', 'his', 'her', 'they', 'but', 'what', 'when', 'where', 'into', 'unto', 'shall', 'lord', 'god', 'jesus']);
                const extractTokens = (txt) => new Set(
                    (txt.toLowerCase().match(/[a-z]{4,}/g) || []).filter(w => !stopWords.has(w))
                );
                const setA = extractTokens(a);
                const setB = extractTokens(b);
                if (setA.size >= 4 && setB.size >= 4) {
                    let overlap = 0;
                    for (const w of setA) {
                        if (setB.has(w)) overlap++;
                    }
                    const ratio = overlap / Math.min(setA.size, setB.size);
                    if (overlap >= 3 && ratio >= 0.42 && a.length >= 90 && b.length >= 70) {
                        return true;
                    }
                }
                return false;
            };

            const partLabels = new Array(rawItems.length).fill('');
            for (let i = 0; i < rawItems.length; i++) {
                const exp = detectExplicitPart(rawItems[i]?.text);
                if (exp) partLabels[i] = exp;
            }
            for (let i = 0; i < rawItems.length - 1; i++) {
                if (partLabels[i] || partLabels[i + 1]) continue;
                const tA = String(rawItems[i]?.text || '').trim();
                const tB = String(rawItems[i + 1]?.text || '').trim();
                if (isLikelyContinuationPair(tA, tB)) {
                    partLabels[i] = '（上篇）';
                    partLabels[i + 1] = '（下篇）';
                    i++; // 成对跳过，避免三连覆盖
                }
            }

            // 如果同一个上下篇对出现多次（比如 24 条文案循环铺满 120 条），保持相同的上下篇标记
            const firstSentences = rawItems.map(it => extractFirstSentence(it?.firstSentence || it?.text || ''));
            const uniqueSentences = [];
            const sentenceToIndex = new Map();
            for (const s of firstSentences) {
                if (s && !sentenceToIndex.has(s)) {
                    sentenceToIndex.set(s, uniqueSentences.length);
                    uniqueSentences.push(s);
                }
            }

            const translatedMap = new Map();
            const isMostlyChinese = (s) => {
                const cnChars = (String(s || '').match(/[\u4e00-\u9fa5]/g) || []).length;
                const enWords = (String(s || '').match(/[a-zA-Z]+/g) || []).length;
                return cnChars >= 2 && cnChars >= enWords;
            };

            // 优先尝试配置的 Gemini API 批量翻译首句 + 识别上下文上下篇
            const keysData = settingsService.loadGeminiKeys() || {};
            const geminiKeys = (keysData.keys || []).map(k => String(k || '').trim()).filter(Boolean);
            const geminiModel = keysData.model || 'gemini-2.0-flash';
            if (geminiKeys.length > 0 && uniqueSentences.length > 0) {
                try {
                    const https = require('https');
                    const apiKey = geminiKeys[0];
                    const promptLines = uniqueSentences.map((s, idx) => `${idx + 1}. ${s}`).join('\n');
                    const prompt = `你是一个短视频文件命名助手。请将以下每条文案的第一句话翻译成简短、自然、通顺的中文短语（每条控制在6到16个汉字以内，不要标点符号，适合直接作为文件名）。如果原句已经是中文，请提炼成简短中文短语。严格按 JSON 数组格式返回，例如 ["我是道路真理和生命", "不要害怕因为我与你同在"]，数组长度必须为 ${uniqueSentences.length}。\n\n待翻译首句列表：\n${promptLines}`;
                    const bodyStr = JSON.stringify({
                        contents: [{ parts: [{ text: prompt }] }],
                        generationConfig: { temperature: 0.2 }
                    });
                    const geminiRes = await new Promise((resolve, reject) => {
                        const req = https.request({
                            hostname: 'generativelanguage.googleapis.com',
                            path: `/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent`,
                            method: 'POST',
                            headers: {
                                'Content-Type': 'application/json',
                                'Content-Length': Buffer.byteLength(bodyStr),
                                'x-goog-api-key': String(apiKey || '')
                            },
                            timeout: 12000
                        }, (res) => {
                            let chunks = '';
                            res.on('data', d => { chunks += d; });
                            res.on('end', () => resolve({ status: res.statusCode, body: chunks }));
                        });
                        req.on('error', reject);
                        req.on('timeout', () => { req.destroy(new Error('timeout')); });
                        req.write(bodyStr);
                        req.end();
                    });
                    if (geminiRes && geminiRes.status === 200) {
                        const parsed = JSON.parse(geminiRes.body);
                        const rawReply = parsed?.candidates?.[0]?.content?.parts?.[0]?.text || '';
                        const jsonMatch = rawReply.match(/\[[\s\S]*\]/);
                        if (jsonMatch) {
                            const arr = JSON.parse(jsonMatch[0]);
                            if (Array.isArray(arr)) {
                                uniqueSentences.forEach((orig, idx) => {
                                    if (arr[idx]) {
                                        translatedMap.set(orig, sanitizeCnTitle(arr[idx]));
                                    }
                                });
                            }
                        }
                    }
                } catch (e) {
                    console.warn('[ai/smart-export-names] Gemini 翻译回退至免费翻译通道:', e.message);
                }
            }

            // 对未翻译的句子使用免 Key 翻译通道兜底（确保无 API Key 时也 100% 可用）
            const translateOneKeyless = async (sentence) => {
                if (!sentence) return '未命名文案';
                if (isMostlyChinese(sentence)) return sanitizeCnTitle(sentence);
                try {
                    const https = require('https');
                    const urlPath = `/translate_a/single?client=gtx&sl=auto&tl=zh-CN&dt=t&q=${encodeURIComponent(sentence)}`;
                    const resBody = await new Promise((resolve, reject) => {
                        const req = https.get({
                            hostname: 'translate.googleapis.com',
                            path: urlPath,
                            headers: { 'User-Agent': 'Mozilla/5.0' },
                            timeout: 6000
                        }, (res) => {
                            let dataStr = '';
                            res.on('data', chunk => { dataStr += chunk; });
                            res.on('end', () => resolve(dataStr));
                        });
                        req.on('error', reject);
                        req.on('timeout', () => { req.destroy(new Error('timeout')); });
                    });
                    const parsed = JSON.parse(resBody);
                    if (Array.isArray(parsed) && Array.isArray(parsed[0])) {
                        const joined = parsed[0].map(seg => (Array.isArray(seg) ? seg[0] : '')).join('');
                        if (joined && joined.trim()) {
                            return sanitizeCnTitle(joined);
                        }
                    }
                } catch (_) { }
                return sanitizeCnTitle(sentence);
            };

            const missingSentences = uniqueSentences.filter(s => !translatedMap.has(s));
            const CONCURRENCY = 6;
            for (let i = 0; i < missingSentences.length; i += CONCURRENCY) {
                const batch = missingSentences.slice(i, i + CONCURRENCY);
                const results = await Promise.all(batch.map(s => translateOneKeyless(s)));
                batch.forEach((s, idx) => translatedMap.set(s, results[idx]));
            }

            const results = rawItems.map((it, idx) => {
                const origFirst = firstSentences[idx] || '';
                const cnTitle = origFirst ? (translatedMap.get(origFirst) || sanitizeCnTitle(origFirst)) : '未命名文案';
                const partTag = partLabels[idx] || '';
                const fullName = `${dateStr}-${cnTitle}${partTag}`;
                return {
                    index: it?.index ?? idx,
                    firstSentence: origFirst,
                    cnFirstSentence: cnTitle,
                    partTag,
                    dateStr,
                    fullName
                };
            });

            return { status: 'success', dateStr, results };
        }

        // ==================== 媒体操作 ====================
        case 'media/info': {
            if (!data.file_path) throw new Error('缺少文件路径');
            const [duration, frameRate, resolution] = await Promise.all([
                ffmpegService.getDuration(data.file_path),
                ffmpegService.getFrameRate(data.file_path),
                ffmpegService.getResolution(data.file_path)
            ]);
            return { duration, frame_rate: frameRate, resolution };
        }

        case 'media/concat-clips': {
            const clips = Array.isArray(data.clips) ? data.clips : [];
            if (clips.length < 2) throw new Error('至少需要 2 个视频片段');
            if (!data.output_path) throw new Error('缺少输出路径');
            return await ffmpegService.concatClips({
                clips,
                outputPath: data.output_path,
                targetWidth: parseInt(data.target_width || 1080, 10),
                targetHeight: parseInt(data.target_height || 1920, 10),
                fps: parseInt(data.fps || 30, 10),
                crf: parseInt(data.crf || 18, 10),
                preset: data.preset || 'fast',
            });
        }

        case 'media/clear-clip-cache': {
            if (!data.file_path) throw new Error('缺少文件路径');
            const cacheDir = settingsService.getSecureTmpDir('videokit_autoedit_cache');
            const baseName = path.parse(data.file_path).name.replace(/[^\w.-]+/g, '_');
            let deletedCount = 0;
            if (fs.existsSync(cacheDir)) {
                const files = fs.readdirSync(cacheDir);
                const baseNameEscaped = baseName.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
                const regex = new RegExp(`^[a-zA-Z0-9_-]{2,12}_${baseNameEscaped}_[a-f0-9]{12}_autoedit\\.(json|txt|wav)$`);
                for (const file of files) {
                    if (regex.test(file)) {
                        try {
                            fs.unlinkSync(path.join(cacheDir, file));
                            deletedCount++;
                        } catch (_) {}
                    }
                }
            }
            return { success: true, deletedCount };
        }

        case 'media/auto-edit-replace-clip': {
            const { originalClipPath, newClipPath } = data;
            if (!originalClipPath || !newClipPath) throw new Error('缺少文件路径参数');
            if (!fs.existsSync(originalClipPath)) throw new Error(`原始视频文件不存在: ${originalClipPath}`);
            if (!fs.existsSync(newClipPath)) throw new Error(`替换视频文件不存在: ${newClipPath}`);

            // 1. Delete old Gladia cache files
            try {
                const cacheDir = settingsService.getSecureTmpDir('videokit_autoedit_cache');
                const baseName = path.parse(originalClipPath).name.replace(/[^\w.-]+/g, '_');
                if (fs.existsSync(cacheDir)) {
                    const files = fs.readdirSync(cacheDir);
                    const baseNameEscaped = baseName.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
                    const regex = new RegExp(`^[a-z]{2,4}_${baseNameEscaped}_[a-f0-9]{12}_autoedit\\.(json|txt)$`);
                    for (const file of files) {
                        if (regex.test(file)) {
                            try {
                                fs.unlinkSync(path.join(cacheDir, file));
                            } catch (_) {}
                        }
                    }
                }
            } catch (cacheErr) {
                console.warn('[Replace Clip] Failed to clear old cache files:', cacheErr.message);
            }

            // 2. Backup the old file to a backup folder inside the same directory
            const dir = path.dirname(originalClipPath);
            const backupDir = path.join(dir, 'backup_clips');
            if (!fs.existsSync(backupDir)) {
                fs.mkdirSync(backupDir, { recursive: true });
            }
            const base = path.basename(originalClipPath);
            const ext = path.extname(originalClipPath);
            const timestamp = Date.now();
            const backupFileName = `${path.parse(base).name}_err_${timestamp}${ext}`;
            const backupPath = path.join(backupDir, backupFileName);

            fs.copyFileSync(originalClipPath, backupPath);
            console.log(`[Replace Clip] Backed up old file to: ${backupPath}`);

            // 3. Overwrite the original file with the new file (handling extension change if necessary)
            const newExt = path.extname(newClipPath);
            let targetClipPath = originalClipPath;
            if (newExt.toLowerCase() !== ext.toLowerCase()) {
                targetClipPath = path.join(dir, `${path.parse(base).name}${newExt}`);
                fs.copyFileSync(newClipPath, targetClipPath);
                try {
                    fs.unlinkSync(originalClipPath);
                } catch (unlinkErr) {
                    console.warn('[Replace Clip] Failed to delete old clip file:', unlinkErr.message);
                }
            } else {
                fs.copyFileSync(newClipPath, originalClipPath);
            }
            console.log(`[Replace Clip] Replaced original file. Target path: ${targetClipPath}`);

            return { success: true, backupPath, updatedPath: targetClipPath };
        }

        case 'media/move-clip-to-excluded': {
            const { filePath, folderName = '已排除素材' } = data;
            if (!filePath) throw new Error('缺少文件路径');
            if (!fs.existsSync(filePath)) throw new Error(`文件不存在: ${filePath}`);

            const dir = path.dirname(filePath);
            const base = path.basename(filePath);
            const targetDir = path.join(dir, folderName);
            await fs.promises.mkdir(targetDir, { recursive: true });

            let targetPath = path.join(targetDir, base);
            if (fs.existsSync(targetPath)) {
                const parsed = path.parse(base);
                targetPath = path.join(targetDir, `${parsed.name}_${Date.now()}${parsed.ext}`);
            }

            try {
                await fs.promises.rename(filePath, targetPath);
            } catch (err) {
                if (err.code === 'EXDEV') {
                    await fs.promises.copyFile(filePath, targetPath);
                    await fs.promises.unlink(filePath);
                } else {
                    throw err;
                }
            }

            return {
                success: true,
                originalPath: filePath,
                newPath: targetPath,
                folderName,
                targetDir
            };
        }

        case 'media/restore-clip-from-excluded': {
            const { filePath } = data;
            if (!filePath) throw new Error('缺少文件路径');
            if (!fs.existsSync(filePath)) throw new Error(`文件不存在: ${filePath}`);

            const currentDir = path.dirname(filePath);
            const parentDir = path.dirname(currentDir);
            const base = path.basename(filePath);
            let targetPath = path.join(parentDir, base);

            if (fs.existsSync(targetPath)) {
                const parsed = path.parse(base);
                targetPath = path.join(parentDir, `${parsed.name}_restored_${Date.now()}${parsed.ext}`);
            }

            try {
                await fs.promises.rename(filePath, targetPath);
            } catch (err) {
                if (err.code === 'EXDEV') {
                    await fs.promises.copyFile(filePath, targetPath);
                    await fs.promises.unlink(filePath);
                } else {
                    throw err;
                }
            }

            return {
                success: true,
                originalPath: filePath,
                newPath: targetPath
            };
        }

        case 'media/auto-edit-partial-replace-clip': {
            const { originalClipPath, newClipPath } = data;
            if (!originalClipPath || !newClipPath) throw new Error('缺少原片或替换片段路径');
            if (!fs.existsSync(originalClipPath)) throw new Error(`原始视频文件不存在: ${originalClipPath}`);
            if (!fs.existsSync(newClipPath)) throw new Error(`替换视频文件不存在: ${newClipPath}`);

            const originalDuration = Number(await ffmpegService.getDuration(originalClipPath)) || 0;
            const newDuration = Number(await ffmpegService.getDuration(newClipPath)) || 0;
            const replaceStart = Math.max(0, Math.min(Number(data.replace_start) || 0, originalDuration));
            const replaceEnd = Math.max(replaceStart, Math.min(Number(data.replace_end) || originalDuration, originalDuration));
            const newStart = Math.max(0, Math.min(Number(data.new_start) || 0, newDuration));
            const newEnd = Math.max(newStart, Math.min(Number(data.new_end) || newDuration, newDuration));
            if (replaceEnd - replaceStart < 0.04) throw new Error('原片要替换的范围过短');
            if (newEnd - newStart < 0.04) throw new Error('新素材取用范围过短');

            const dir = path.dirname(originalClipPath);
            const parsed = path.parse(originalClipPath);
            const backupDir = path.join(dir, 'backup_clips');
            fs.mkdirSync(backupDir, { recursive: true });
            const stamp = Date.now();
            const backupPath = path.join(backupDir, `${parsed.name}_partial_err_${stamp}${parsed.ext}`);
            const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'videokit_partial_replace_'));
            const outputPath = parsed.ext.toLowerCase() === '.mp4'
                ? originalClipPath
                : path.join(dir, `${parsed.name}.mp4`);
            const tempOutput = path.join(workDir, 'partial_replaced.mp4');
            try {
                fs.copyFileSync(originalClipPath, backupPath);
                const clips = [];
                if (replaceStart > 0.04) {
                    const part = await ffmpegService.mediaTrim(originalClipPath, 0, replaceStart, workDir, true);
                    clips.push(part.output_path);
                }
                const inserted = await ffmpegService.mediaTrim(newClipPath, newStart, newEnd, workDir, true);
                clips.push(inserted.output_path);
                if (replaceEnd < originalDuration - 0.04) {
                    const part = await ffmpegService.mediaTrim(originalClipPath, replaceEnd, originalDuration, workDir, true);
                    clips.push(part.output_path);
                }
                const resolution = String(await ffmpegService.getResolution(originalClipPath) || '1080x1920').match(/(\d+)\D+(\d+)/);
                const frameRate = Math.max(1, Math.round(Number(await ffmpegService.getFrameRate(originalClipPath)) || 30));
                if (clips.length === 1) {
                    fs.copyFileSync(clips[0], tempOutput);
                } else {
                    await ffmpegService.concatClips({
                        clips,
                        outputPath: tempOutput,
                        targetWidth: Number(resolution?.[1]) || 1080,
                        targetHeight: Number(resolution?.[2]) || 1920,
                        fps: frameRate,
                        crf: 18,
                        preset: 'fast',
                    });
                }
                if (outputPath === originalClipPath) {
                    fs.copyFileSync(tempOutput, originalClipPath);
                } else {
                    fs.copyFileSync(tempOutput, outputPath);
                    try { fs.unlinkSync(originalClipPath); } catch (_) {}
                }
                return { success: true, backupPath, updatedPath: outputPath, duration: await ffmpegService.getDuration(outputPath) };
            } finally {
                try { fs.rmSync(workDir, { recursive: true, force: true }); } catch (_) {}
            }
        }

        case 'media/copy-file': {
            const { srcPath, destDir, destFileName, skipIfExists = false } = data;
            if (!srcPath || !destDir) throw new Error('缺少文件路径或目标目录参数');
            if (!fs.existsSync(srcPath)) throw new Error(`源文件不存在: ${srcPath}`);

            // Ensure destination directory exists
            fs.mkdirSync(destDir, { recursive: true });

            const targetName = destFileName || path.basename(srcPath);
            const srcDirNormalized = path.normalize(path.dirname(srcPath));
            const destDirNormalized = path.normalize(destDir);

            // If it is already in the target directory, no need to copy
            if (srcDirNormalized === destDirNormalized) {
                return { success: true, path: srcPath, copied: false };
            }

            let targetPath = path.join(destDir, targetName);
            let finalName = targetName;
            
            // Check for duplicate/collision in target folder
            if (fs.existsSync(targetPath)) {
                if (skipIfExists) return { success: true, path: targetPath, copied: false, skipped: true };
                const ext = path.extname(targetName);
                const nameWithoutExt = path.parse(targetName).name;
                // Generate a unique suffix to prevent collision
                finalName = `${nameWithoutExt}_added_${Date.now()}${ext}`;
                targetPath = path.join(destDir, finalName);
            }

            // Copy file
            fs.copyFileSync(srcPath, targetPath);
            console.log(`[Copy File] Copied ${srcPath} -> ${targetPath}`);

            return { success: true, path: targetPath, copied: true };
        }

        case 'media/move-file': {
            const { srcPath, destDir, destFileName } = data;
            if (!srcPath || !destDir) throw new Error('缺少文件路径或目标目录参数');
            if (!fs.existsSync(srcPath)) throw new Error(`源文件不存在: ${srcPath}`);
            fs.mkdirSync(destDir, { recursive: true });
            if (path.normalize(path.dirname(srcPath)) === path.normalize(destDir)) {
                return { success: true, path: srcPath, moved: false };
            }
            const requestedName = destFileName || path.basename(srcPath);
            let targetPath = path.join(destDir, requestedName);
            if (fs.existsSync(targetPath)) {
                const parsed = path.parse(requestedName);
                targetPath = path.join(destDir, `${parsed.name}_added_${Date.now()}${parsed.ext}`);
            }
            try {
                fs.renameSync(srcPath, targetPath);
            } catch (renameError) {
                // Linux 的挂载盘/网络盘经常不能原子 rename（EXDEV）。改为
                // 复制成功后再删除源文件；若仍失败，保留完整错误供前端显示。
                try {
                    fs.copyFileSync(srcPath, targetPath);
                    fs.unlinkSync(srcPath);
                } catch (copyError) {
                    try { if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath); } catch (_) {}
                    throw new Error(`无法移动“${path.basename(srcPath)}”：${copyError.code || copyError.message}（rename: ${renameError.code || renameError.message}）`);
                }
            }
            console.log(`[Move File] Moved ${srcPath} -> ${targetPath}`);
            return { success: true, path: targetPath, moved: true };
        }

        case 'media/save-autoedit-batch-project': {
            return require('./services/autoEditBatchProject').saveEntry(data.projectPath, data.entry);
        }
        case 'media/archive-autoedit-failed-tasks':
        case 'media/archive-autoedit-selected-tasks': {
            const destinationRoot = String(data?.destinationRoot || '').trim();
            const tasks = Array.isArray(data?.tasks) ? data.tasks : [];
            const mode = data?.mode === 'move' ? 'move' : 'copy';
            if (!destinationRoot) throw new Error('请选择任务文件夹整理放入的目标总目录');
            if (!tasks.length) throw new Error('没有可整理的任务文件夹');

            const root = path.resolve(destinationRoot);
            await fs.promises.mkdir(root, { recursive: true });
            const archived = [];
            const failed = [];
            const csvCell = value => `"${String(value ?? '').replace(/"/g, '""')}"`;
            const uniqueTarget = (baseName) => {
                let candidate = path.join(root, baseName);
                let number = 2;
                while (fs.existsSync(candidate)) candidate = path.join(root, `${baseName}_${number++}`);
                return candidate;
            };

            for (let i = 0; i < tasks.length; i++) {
                const task = tasks[i];
                const sourceFolder = path.resolve(String(task?.folder || ''));
                const safeName = path.basename(sourceFolder).replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim();

                if (progressSender) {
                    progressSender({
                        current: i + 1,
                        total: tasks.length,
                        taskName: task?.name || safeName,
                        mode,
                        percent: Math.round((i / tasks.length) * 100),
                        stage: 'processing'
                    });
                }
                await new Promise(resolve => setImmediate(resolve));

                if (!safeName || !fs.existsSync(sourceFolder) || !fs.statSync(sourceFolder).isDirectory()) {
                    failed.push({ sourceFolder: task?.folder || '', error: '任务文件夹不存在或不可读取' });
                    continue;
                }
                const targetFolder = uniqueTarget(safeName);
                // 归档根目录若被选在当前任务文件夹中，递归复制会把自己不断复制。
                const relativeTarget = path.relative(sourceFolder, targetFolder);
                if (relativeTarget && !relativeTarget.startsWith(`..${path.sep}`) && relativeTarget !== '..' && !path.isAbsolute(relativeTarget)) {
                    failed.push({ sourceFolder, error: '目标总文件夹不能放在当前任务文件夹内部' });
                    continue;
                }
                try {
                    if (mode === 'move') {
                        try {
                            await fs.promises.rename(sourceFolder, targetFolder);
                        } catch (err) {
                            if (err.code === 'EXDEV' || err.code === 'EPERM') {
                                await fs.promises.cp(sourceFolder, targetFolder, { recursive: true, force: false, errorOnExist: true });
                                await fs.promises.rm(sourceFolder, { recursive: true, force: true });
                            } else {
                                throw err;
                            }
                        }
                    } else {
                        await fs.promises.cp(sourceFolder, targetFolder, { recursive: true, force: false, errorOnExist: true, dereference: false });
                    }

                    const record = {
                        archived_at: new Date().toISOString(),
                        archive_mode: mode,
                        source_folder: sourceFolder,
                        archived_folder: targetFolder,
                        task_name: task?.name || safeName,
                        task_status: task?.status || '',
                        task_message: task?.message || '',
                        clips: Array.isArray(task?.clips) ? task.clips : [],
                        script: String(task?.script || ''),
                        match_summary: task?.match_summary || {},
                        missing_blocks: Array.isArray(task?.missing_blocks) ? task.missing_blocks : [],
                    };
                    await fs.promises.writeFile(path.join(targetFolder, '任务处理记录.json'), JSON.stringify(record, null, 2), 'utf8');
                    archived.push({
                        sourceFolder,
                        destinationFolder: targetFolder,
                        taskName: record.task_name,
                        oldFolder: sourceFolder,
                        newFolder: targetFolder
                    });
                } catch (error) {
                    failed.push({ sourceFolder, error: error?.message || String(error) });
                }

                if (progressSender) {
                    progressSender({
                        current: i + 1,
                        total: tasks.length,
                        taskName: task?.name || safeName,
                        mode,
                        percent: Math.round(((i + 1) / tasks.length) * 100),
                        stage: 'completed'
                    });
                }
                await new Promise(resolve => setTimeout(resolve, 8));
            }
            const summary = {
                generated_at: new Date().toISOString(),
                archive_mode: mode,
                destination_root: root,
                archived,
                failed,
            };
            await fs.promises.writeFile(path.join(root, '任务归档记录.json'), JSON.stringify(summary, null, 2), 'utf8');
            const csv = [
                ['任务名称', '原任务文件夹', '归档总文件夹内路径', '整理模式', '整理时间'],
                ...archived.map(item => [item.taskName, item.sourceFolder, item.destinationFolder, mode === 'move' ? '移动' : '复制', summary.generated_at]),
            ].map(row => row.map(csvCell).join(',')).join('\n');
            await fs.promises.writeFile(path.join(root, '任务归档记录.csv'), `\uFEFF${csv}\n`, 'utf8');
            return { archived, failed, recordPath: path.join(root, '任务归档记录.json'), mode, destinationRoot: root };
        }

        case 'media/visual-review-save': {
            const { rootDir, batchName, session } = data;
            if (!rootDir || !batchName || !session) throw new Error('缺少审核记录参数');
            const safeName = String(batchName).replace(/[\\/:*?"<>|]/g, '_');
            const reviewDir = path.join(rootDir, safeName);
            fs.mkdirSync(reviewDir, { recursive: true });
            const reviewPath = path.join(reviewDir, 'review.json');
            fs.writeFileSync(reviewPath, JSON.stringify(session, null, 2), 'utf8');
            return { reviewPath };
        }

        // 本地缓存会随应用重置而丢失；审核结果的权威备份是总文件夹内
        // `审核批次_*/review.json`。打开素材审核时读取有效记录（智能合并历史批次）。
        case 'media/visual-review-load': {
            const rootDir = String(data.rootDir || '');
            if (!rootDir || !fs.existsSync(rootDir) || !fs.statSync(rootDir).isDirectory()) return { session: null };

            const scanReviewCandidates = (dir) => {
                try {
                    return fs.readdirSync(dir, { withFileTypes: true })
                        .filter(entry => entry.isDirectory() && /^审核批次[_-]/u.test(entry.name))
                        .map(entry => {
                            const reviewPath = path.join(dir, entry.name, 'review.json');
                            try {
                                const stat = fs.statSync(reviewPath);
                                return stat.isFile() ? { reviewPath, mtimeMs: stat.mtimeMs, dir } : null;
                            } catch (_) { return null; }
                        })
                        .filter(Boolean);
                } catch (_) { return []; }
            };

            let candidates = scanReviewCandidates(rootDir).sort((a, b) => b.mtimeMs - a.mtimeMs);

            // 若 rootDir 下无审核批次，尝试扫描直接子套文件夹（兼容按子套独立审核过的场景）
            if (candidates.length === 0) {
                try {
                    const subEntries = fs.readdirSync(rootDir, { withFileTypes: true });
                    for (const sub of subEntries) {
                        if (sub.isDirectory()) {
                            candidates.push(...scanReviewCandidates(path.join(rootDir, sub.name)));
                        }
                    }
                    candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
                } catch (_) {}
            }

            if (candidates.length === 0) return { session: null };

            // 智能合并历史有效记录：按时间从旧到新合并，最新记录优先覆盖，
            // 绝不因打开新批次只勾选了少数文件就冲掉历史已审核的上百条标记
            let baseSession = null;
            let bestReviewPath = '';
            const mergedStatuses = {};
            const mergedSuitesMap = new Map();

            const chronological = [...candidates].reverse();
            for (const cand of chronological) {
                try {
                    const session = JSON.parse(fs.readFileSync(cand.reviewPath, 'utf8'));
                    if (session && typeof session === 'object') {
                        if (session.statuses && typeof session.statuses === 'object') {
                            Object.assign(mergedStatuses, session.statuses);
                        }
                        if (Array.isArray(session.suites)) {
                            session.suites.forEach(s => {
                                if (s && s.key) mergedSuitesMap.set(s.key, s);
                            });
                        }
                        if (!baseSession) {
                            baseSession = session;
                            bestReviewPath = cand.reviewPath;
                        } else {
                            if (session.batchName) baseSession.batchName = session.batchName;
                            bestReviewPath = cand.reviewPath;
                        }
                    }
                } catch (_) {}
            }

            if (!baseSession) return { session: null };
            baseSession.statuses = mergedStatuses;
            if (mergedSuitesMap.size > 0) {
                baseSession.suites = [...mergedSuitesMap.values()];
            }
            return { session: baseSession, reviewPath: bestReviewPath };
        }

        case 'media/auto-edit-by-script':
        case 'media/auto-edit':
        case 'auto-edit-by-script':
            return await runAutoEditByScript(data, progressSender);

        case 'media/waveform': {
            if (!data.file_path) throw new Error('缺少文件路径');
            return await ffmpegService.getWaveformBinary(data.file_path, data.num_peaks || 300);
        }

        case 'media/trim':
            if (!data.file_path) throw new Error('缺少文件路径');
            return await ffmpegService.mediaTrim(
                data.file_path,
                parseFloat(data.start_time ?? data.start),
                parseFloat(data.end_time ?? data.end),
                data.output_dir,
                data.precise !== false
            );

        case 'media/scene-detect':
            if (!data.file_path) throw new Error('缺少文件路径');
            return await ffmpegService.sceneDetect(
                data.file_path,
                parseFloat(data.threshold || 0.3),
                parseFloat(data.min_interval || 0.5)
            );

        case 'media/scene-split':
            if (!data.file_path || !data.segments) throw new Error('缺少参数');
            return await ffmpegService.sceneSplit(data.file_path, data.segments, data.output_dir, {
                folderMode: data.folder_mode || 'per_video',
                batchName: data.batch_name || '',
                watermarks: Array.isArray(data.watermarks) ? data.watermarks : [],
            });

        case 'media/scene-detect-frames': {
            if (!data.file_path) throw new Error('缺少文件路径');
            return await ffmpegService.sceneDetectFrames(data.file_path, {
                threshold: parseFloat(data.threshold || 0.3),
                minInterval: parseFloat(data.min_interval || 0.5),
                framesPerScene: parseInt(data.frames_per_scene || 0),
                format: data.format || 'jpg',
                quality: parseInt(data.quality || 2),
                outputDir: data.output_dir || '',
                boundaryOffset: parseFloat(data.boundary_offset || 0.04),
                cleanOld: !!data.clean_old,
                folderMode: data.folder_mode || 'per_video',
                batchName: data.batch_name || '',
            });
        }

        case 'media/scene-export-frames': {
            if (!data.file_path) throw new Error('缺少文件路径');
            if (!data.frames || data.frames.length === 0) throw new Error('缺少帧列表');
            return await ffmpegService.sceneExportFrames(data.file_path, data.frames, {
                format: data.format || 'jpg',
                quality: parseInt(data.quality || 2),
                outputDir: data.output_dir || '',
                cleanOld: !!data.clean_old,
                folderMode: data.folder_mode || 'per_video',
                batchName: data.batch_name || '',
            });
        }

        case 'media/download-and-detect-frames': {
            // 从视频链接下载 → 场景检测 → 关键帧截取 → 删除临时视频
            if (!data.urls || data.urls.length === 0) throw new Error('缺少视频链接列表');
            const outDir = data.output_dir || settingsService.getSecureTmpDir('smart_keyframes');
            fs.mkdirSync(outDir, { recursive: true });

            const { BrowserWindow: BWFrames } = require('electron');
            const winsFrames = BWFrames.getAllWindows();

            const allResults = [];
            for (let i = 0; i < data.urls.length; i++) {
                const url = data.urls[i].trim();
                if (!url) continue;

                // 通知进度
                for (const w of winsFrames) {
                    try { w.webContents.send('url-thumbnail-progress', { index: i, total: data.urls.length, status: 'downloading', url }); } catch {}
                }

                let tmpVideoPath = null;
                try {
                    // 下载视频
                    const tmpDir = settingsService.getSecureTmpDir('smart_kf_dl');
                    fs.mkdirSync(tmpDir, { recursive: true });
                    const dlResult = await ytdlpService.downloadVideo(url, {
                        quality: data.download_quality || 'best',
                        outputDir: tmpDir,
                        outputTemplate: `kf_${i}_%(id)s.%(ext)s`,
                    });
                    tmpVideoPath = dlResult.file_path || dlResult.output_path || null;

                    if (!tmpVideoPath || !fs.existsSync(tmpVideoPath)) {
                        const files = fs.readdirSync(tmpDir)
                            .filter(f => f.startsWith(`kf_${i}_`))
                            .map(f => ({ f, mtime: fs.statSync(path.join(tmpDir, f)).mtimeMs }))
                            .sort((a, b) => b.mtime - a.mtime);
                        if (files.length > 0) tmpVideoPath = path.join(tmpDir, files[0].f);
                    }

                    if (!tmpVideoPath || !fs.existsSync(tmpVideoPath)) throw new Error('下载后找不到视频文件');

                    // 通知进度：分析中
                    for (const w of winsFrames) {
                        try { w.webContents.send('url-thumbnail-progress', { index: i, total: data.urls.length, status: 'analyzing', url }); } catch {}
                    }

                    // 场景检测 + 关键帧截取
                    const result = await ffmpegService.sceneDetectFrames(tmpVideoPath, {
                        threshold: parseFloat(data.threshold || 0.3),
                        minInterval: parseFloat(data.min_interval || 0.5),
                        framesPerScene: parseInt(data.frames_per_scene || 0),
                        format: data.format || 'jpg',
                        quality: parseInt(data.quality || 2),
                        outputDir: outDir,
                        boundaryOffset: parseFloat(data.boundary_offset || 0.04),
                    });

                    allResults.push({ url, success: true, ...result });

                } catch (e) {
                    allResults.push({ url, success: false, error: e.message });
                } finally {
                    // 删除临时视频
                    if (tmpVideoPath && fs.existsSync(tmpVideoPath)) {
                        try { fs.unlinkSync(tmpVideoPath); } catch {}
                    }
                    for (const w of winsFrames) {
                        try { w.webContents.send('url-thumbnail-progress', { index: i, total: data.urls.length, status: 'done', url }); } catch {}
                    }
                }
            }

            const successCount = allResults.filter(r => r.success).length;
            const totalFrames = allResults.reduce((sum, r) => sum + (r.success || 0), 0);
            return {
                message: `处理 ${successCount}/${allResults.length} 个视频，共导出 ${totalFrames} 帧`,
                results: allResults,
                output_dir: outDir,
            };
        }

        case 'media/batch-cut':
            if (!data.file_path) throw new Error('缺少文件路径');
            if (!data.segments || data.segments.length === 0) throw new Error('缺少剪辑片段');
            return await ffmpegService.batchCut(
                data.file_path,
                data.segments,
                data.output_dir,
                data.precise !== false
            );

        case 'media/batch-cut-transcribe-cancel': {
            const reqId = String(data?.request_id || '').trim();
            if (reqId && activeBatchCutAsrRequests.has(reqId)) {
                try { activeBatchCutAsrRequests.get(reqId).abort(); } catch (_) { }
                activeBatchCutAsrRequests.delete(reqId);
                return { cancelled: true, count: 1 };
            }
            const count = activeBatchCutAsrRequests.size;
            for (const ctrl of activeBatchCutAsrRequests.values()) {
                try { ctrl.abort(); } catch (_) { }
            }
            activeBatchCutAsrRequests.clear();
            return { cancelled: true, count };
        }

        case 'media/batch-cut-transcribe': {
            let mediaPath = data.file_path || data.audio_path || '';
            if (!mediaPath) throw new Error('缺少视频或音频文件路径');
            if (typeof mediaPath === 'string' && mediaPath.startsWith('file://')) {
                try { mediaPath = decodeURIComponent(mediaPath.replace(/^file:\/\//i, '')); }
                catch (_) { mediaPath = mediaPath.replace(/^file:\/\//i, ''); }
                if (process.platform === 'win32' && /^\/[A-Za-z]:/.test(mediaPath)) {
                    mediaPath = mediaPath.slice(1);
                }
            }
            try {
                if (!path.isAbsolute(mediaPath)) {
                    throw new Error(`素材路径缺少完整本地目录（${mediaPath}），请重新选择或重新拖入该文件`);
                }
                if (!fs.statSync(mediaPath).isFile()) {
                    throw new Error(`选择的路径不是有效文件（${mediaPath}）`);
                }
            } catch (error) {
                if (error?.code === 'ENOENT') {
                    throw new Error(`视频/音频文件不存在或已被移动：${mediaPath}`);
                }
                if (error?.code === 'EACCES' || error?.code === 'EPERM') {
                    throw new Error(`没有读取该素材的系统权限：${mediaPath}`);
                }
                throw error;
            }

            const baseTranscriptionConfig = settingsService.loadTranscriptionProviders();
            const preferredProvider = String(data.preferred_provider || 'auto').toLowerCase().trim();
            const hasAnyCloudKey = Object.values(baseTranscriptionConfig.providers || {}).some(provider => provider.keys?.length);
            const canUseLocalWhisper = preferredProvider === 'local_whisper'
                || baseTranscriptionConfig.primary === 'local_whisper'
                || (baseTranscriptionConfig.localWhisper?.autoFallback !== false && localFasterWhisper.isLocalWhisperInstalledSync());
            if (!hasAnyCloudKey && !canUseLocalWhisper) {
                throw new Error('未配置 Deepgram、Groq 或 Gladia API Key，也尚未安装本地离线 Whisper 插件。请先在「设置 → 云端转录服务」中配置 Key 或一键安装免 Key 本地离线 Whisper');
            }
            const musicMode = data.music_mode === true || data.music_mode === 'true' || preferredProvider === 'music_mv';
            const transcriptionConfig = buildEffectiveTranscriptionConfig(baseTranscriptionConfig, preferredProvider, musicMode);

            const langInput = (data.language === undefined || data.language === null || String(data.language).trim() === '')
                ? 'auto'
                : String(data.language).trim();
            const resolvedLangCode = subtitleUtils.resolveLanguageCode(langInput, { fallback: 'auto' });
            const safeLangCode = String(resolvedLangCode || 'auto').replace(/[^a-zA-Z0-9_-]/g, '') || 'auto';
            const langForProvider = resolvedLangCode === 'auto'
                ? 'auto'
                : (subtitleUtils.getLanguage(resolvedLangCode) || resolvedLangCode);

            const hasClipStart = data.clip_start !== undefined && data.clip_start !== null && data.clip_start !== '';
            const hasClipEnd = data.clip_end !== undefined && data.clip_end !== null && data.clip_end !== '';
            const clipStart = hasClipStart ? Math.max(0, Number(data.clip_start) || 0) : 0;
            const clipEnd = hasClipEnd ? Number(data.clip_end) : null;
            const isSubClip = (hasClipStart && clipStart > 0) || (clipEnd !== null && Number.isFinite(clipEnd));
            if (clipEnd !== null && (!Number.isFinite(clipEnd) || clipEnd <= clipStart)) {
                throw new Error('片段结束时间必须大于开始时间');
            }

            const requestId = String(data.request_id || crypto.randomUUID());
            const abortController = new AbortController();
            activeBatchCutAsrRequests.set(requestId, abortController);

            let tempSlicePath = '';
            try {
                let targetAudioPath = mediaPath;
                let rangeCacheTag = 'full';

                if (isSubClip) {
                    const sliceDir = settingsService.getSecureTmpDir('batchcut_asr_slice');
                    fs.mkdirSync(sliceDir, { recursive: true });
                    tempSlicePath = path.join(sliceDir, `slice_${crypto.randomUUID()}.wav`);
                    const ffArgs = ['-y', '-ss', clipStart.toFixed(3)];
                    if (clipEnd !== null && Number.isFinite(clipEnd)) {
                        ffArgs.push('-to', clipEnd.toFixed(3));
                    }
                    ffArgs.push('-i', mediaPath, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', tempSlicePath);
                    await ffmpegService.runCommand('ffmpeg', ffArgs, { timeout: 300000 });
                    targetAudioPath = tempSlicePath;
                    rangeCacheTag = `slice_${clipStart.toFixed(3)}_${clipEnd !== null ? clipEnd.toFixed(3) : 'end'}`;
                }

                const fileName = path.parse(mediaPath).name.replace(/[^\w\u4e00-\u9fff.-]+/g, '_').slice(0, 48) || 'media';
                const logDir = settingsService.getSecureTmpDir('videokit_log');
                fs.mkdirSync(logDir, { recursive: true });
                const audioCacheKey = buildAudioCacheKey(mediaPath);
                const cacheProvider = String(transcriptionConfig.primary || 'auto').toLowerCase().replace(/[^a-z0-9_-]/g, '');
                const rangeHash = rangeCacheTag === 'full'
                    ? 'full'
                    : crypto.createHash('md5').update(rangeCacheTag).digest('hex').slice(0, 8);
                const cacheTag = `bc_v1_${cacheProvider || 'auto'}${musicMode ? '_mv' : ''}_${rangeHash}`;
                const jsonPath = path.join(logDir, `${safeLangCode}_${fileName}_${audioCacheKey}_${cacheTag}.json`);
                const txtPath = path.join(logDir, `${safeLangCode}_${fileName}_${audioCacheKey}_${cacheTag}.txt`);

                const forceTranscribe = data.force === true || data.force === 'true';
                if (forceTranscribe) {
                    try { if (fs.existsSync(jsonPath)) fs.unlinkSync(jsonPath); } catch (_) { }
                    try { if (fs.existsSync(txtPath)) fs.unlinkSync(txtPath); } catch (_) { }
                }

                let wordTimeInfo = null;
                let fullText = '';
                let providerUsed = cacheProvider || 'cloud';
                let cached = false;

                if (!forceTranscribe && fs.existsSync(jsonPath) && fs.existsSync(txtPath)) {
                    try {
                        const cachedWords = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));
                        const cachedTxt = fs.readFileSync(txtPath, 'utf-8').trim();
                        if (cachedTxt && Array.isArray(cachedWords) && cachedWords.length > 0) {
                            wordTimeInfo = cachedWords;
                            fullText = cachedTxt;
                            cached = true;
                        }
                    } catch (_) { }
                }

                if (!wordTimeInfo) {
                    const res = await cloudTranscription.transcribeWithFallback(
                        targetAudioPath,
                        transcriptionConfig,
                        langForProvider,
                        jsonPath,
                        txtPath,
                        5.0,
                        (message) => progressSender?.({ stage: 'transcribe', message }),
                        abortController.signal,
                        { musicMode, promptHint: String(data.prompt_hint || '').trim().slice(0, 600) }
                    );
                    wordTimeInfo = res.wordTimeInfo || [];
                    fullText = String(res.fullText || '').trim();
                    providerUsed = res.provider || providerUsed;
                }

                let totalDuration = 0;
                if (!isSubClip && wordTimeInfo.length === 0 && fullText) {
                    try { totalDuration = await ffmpegService.getDuration(mediaPath); } catch (_) { }
                } else if (isSubClip && clipEnd !== null) {
                    totalDuration = Math.max(0.5, clipEnd - clipStart);
                }

                const segments = buildBatchCutSpeechSegments(
                    wordTimeInfo,
                    fullText,
                    resolvedLangCode,
                    isSubClip ? clipStart : 0,
                    {
                        pauseSplitSec: data.pause_split_sec,
                        maxSegmentDurSec: data.max_segment_dur_sec,
                        totalDuration,
                    }
                );

                return {
                    segments,
                    full_text: segments.map(s => s.text).join(' ').trim() || fullText,
                    language: resolvedLangCode,
                    provider: providerUsed,
                    cached,
                    is_sub_clip: isSubClip,
                };
            } finally {
                activeBatchCutAsrRequests.delete(requestId);
                if (tempSlicePath) {
                    try { if (fs.existsSync(tempSlicePath)) fs.unlinkSync(tempSlicePath); } catch (_) { }
                }
            }
        }

        case 'media/reels-compose':
            if (!data.background_path) throw new Error('缺少背景素材路径');
            if (!data.voice_path) throw new Error('缺少配音音频路径');
            if (!data.ass_content) throw new Error('缺少 ASS 字幕内容');
            if (!data.output_path) throw new Error('缺少输出路径');
            return await ffmpegService.composeReel({
                backgroundPath: data.background_path,
                voicePath: data.voice_path,
                assContent: data.ass_content,
                outputPath: data.output_path,
                crf: parseInt(data.crf || 23, 10),
                useGPU: data.use_gpu === true,
                loopFade: data.loop_fade !== false,
                loopFadeDur: parseFloat(data.loop_fade_dur ?? 1.0),
                voiceVolume: parseFloat(data.voice_volume ?? 1.0),
                bgVolume: parseFloat(data.bg_volume ?? 0.0),
            });

        case 'media/export-fcpxml-timeline': {
            const isMultiVideo = data.multi_video === true;
            if (!isMultiVideo && !data.file_path) throw new Error('缺少文件路径');
            if (!data.segments || data.segments.length === 0) throw new Error('缺少剪辑片段');

            // 多视频模式：为每个片段获取视频时长
            if (isMultiVideo) {
                for (const seg of data.segments) {
                    if (seg.videoPath && !seg.videoDuration) {
                        try {
                            seg.videoDuration = await ffmpegService.getDuration(seg.videoPath);
                        } catch (e) {
                            console.warn(`获取视频时长失败: ${seg.videoPath}`, e.message);
                        }
                    }
                }
            }

            const refPath = data.file_path || (data.segments[0]?.videoPath) || '';
            const outDir = data.output_dir || (refPath ? path.dirname(refPath) : os.tmpdir());
            const baseName = refPath ? path.basename(refPath, path.extname(refPath)) : 'multi_timeline';
            const fcpxmlPath = path.join(outDir, `${baseName}_timeline.fcpxml`);
            return fcpxmlService.segmentsToFcpxml(
                data.file_path || '',
                data.segments,
                data.duration || 0,
                data.fps || 30,
                data.resolution || '1920x1080',
                fcpxmlPath,
                data.subtitle_style || null,
                data.compound_mode || false
            );
        }

        case 'media/create-resolve-fusion-package':
            return davinciFusionExport.createFusionPackage({
                outputDir: data.output_dir,
                taskName: data.task_name,
                fcpxmlPath: data.fcpxml_path,
                tasks: data.tasks || [],
                fps: data.fps || 30,
                resolution: data.resolution || '1080x1920',
                rebuildMediaTimeline: data.rebuild_media_timeline === true,
            });

        case 'media/install-resolve-fusion-script':
            return davinciFusionExport.installResolveMenuScript(data.script_path);

        case 'media/replace-audio': {
            const videoPath = data.video_path || data.videoPath;
            const audioPath = data.audio_path || data.audioPath;
            if (!videoPath || !fs.existsSync(videoPath)) throw new Error('缺少有效视频文件');
            if (!audioPath || !fs.existsSync(audioPath)) throw new Error('缺少有效音频文件');
            const outDir = data.output_dir || path.dirname(videoPath);
            fs.mkdirSync(outDir, { recursive: true });
            const baseName = path.parse(videoPath).name;
            const outputPath = data.output_path || path.join(outDir, `${baseName}_replaced_audio.mp4`);
            await ffmpegService.runCommand('ffmpeg', [
                '-y',
                '-i', videoPath,
                '-i', audioPath,
                '-map', '0:v:0',
                '-map', '1:a:0',
                '-c:v', 'copy',
                '-c:a', 'aac',
                '-b:a', '192k',
                '-shortest',
                '-movflags', '+faststart',
                outputPath,
            ], { timeout: 1800000 });

            let srtPath = '';
            let subtitledPath = '';
            if (data.regenerate_subtitles === true || data.retranscribe_audio === true) {
                const gladiaKeysData = settingsService.loadGladiaKeys();
                const gladiaKeys = gladiaKeysData.keys || [];
                const transcriptionConfig = settingsService.loadTranscriptionProviders();
                const srtResult = await autoEditService.generateSrtForAudioScript({
                    audioPath,
                    scriptText: data.script_text || data.scriptText || '',
                    language: data.language || 'auto',
                    gladiaKeys,
                    transcriptionConfig,
                    srtPath: outputPath.replace(/\.[^.]+$/, '.srt'),
                    force: true,
                    minScore: data.min_score,
                });
                srtPath = srtResult.srt_path || '';

                if (data.burn_subtitles === true && srtPath) {
                    subtitledPath = outputPath.replace(/\.[^.]+$/, '_subtitled.mp4');
                    const assPath = String(srtPath).replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
                    await ffmpegService.runCommand('ffmpeg', [
                        '-y',
                        '-i', outputPath,
                        '-vf', `subtitles='${assPath}'`,
                        '-c:v', 'libx264',
                        '-crf', String(parseInt(data.crf || 18, 10)),
                        '-preset', data.preset || 'fast',
                        '-c:a', 'copy',
                        subtitledPath,
                    ], { timeout: 1800000 });
                }
            }

            return {
                success: true,
                message: srtPath ? '音频替换完成，已按新音频重新生成字幕' : '音频替换完成',
                output_path: outputPath,
                srt_path: srtPath,
                subtitled_path: subtitledPath,
                final_video_path: subtitledPath || outputPath,
                video_path: videoPath,
                audio_path: audioPath,
                output_dir: outDir,
            };
        }




        case 'media/convert': {
            const files = data.files || [data.file_path];
            const mode = data.mode || 'mp3';
            const outDir = data.output_dir || path.dirname(files[0]);
            const allResults = [];

            if (mode === 'auto_edit') {
                return await runAutoEditByScript({ ...data, files, signal: activeAutoEditRequests.get(String(data.request_id || ''))?.signal }, progressSender);
            }

            if (mode === 'audio_split') {
                // 音频裁切导出
                const cutPointsMap = data.cut_points_map || {};
                const exportMp3 = data.export_mp3 !== false;
                const exportMp4 = data.export_mp4 || false;

                for (const file of files) {
                    try {
                        const baseName = path.parse(file).name;
                        const fileOutDir = path.join(outDir || path.dirname(file), `${baseName}_splits`);
                        fs.mkdirSync(fileOutDir, { recursive: true });

                        const rawCutPoints = cutPointsMap[file] || '';
                        const cutPoints = ffmpegService.parseCutPoints(rawCutPoints);
                        const segments = ffmpegService.buildSegments(cutPoints);

                        // 获取总时长用于最后一段
                        const totalDuration = await ffmpegService.getDuration(file);

                        for (let i = 0; i < segments.length; i++) {
                            const [start, end] = segments[i];
                            const segEnd = end != null ? end : totalDuration;
                            if (segEnd == null || segEnd - start <= 0) continue;

                            const idx = String(i + 1).padStart(2, '0');
                            const duration = segEnd - start;

                            // 导出 MP3（双声道）
                            if (exportMp3) {
                                const mp3Path = path.join(fileOutDir, `${baseName}_${idx}.mp3`);
                                await ffmpegService.runCommand('ffmpeg', [
                                    '-y', '-i', file,
                                    '-ss', start.toFixed(3), '-to', segEnd.toFixed(3),
                                    '-vn', '-c:a', 'libmp3lame', '-b:a', '192k', '-ac', '2',
                                    mp3Path
                                ]);
                                allResults.push(mp3Path);
                            }

                            // 导出黑屏 MP4
                            if (exportMp4) {
                                const mp4Path = path.join(fileOutDir, `${baseName}_${idx}.mp4`);
                                await ffmpegService.generateBlackMp4(file, mp4Path, start, duration);
                                allResults.push(mp4Path);
                            }
                        }
                    } catch (e) {
                        allResults.push({ error: e.message, file });
                    }
                }
            } else if (mode === 'audio_fx') {
                // 单独处理音频特效(立体声/混响)
                console.log('[AudioFX Route] files:', files, 'outDir:', outDir, 'data keys:', Object.keys(data));
                for (const file of files) {
                    try {
                        const fileOutDir = outDir || path.dirname(file);
                        fs.mkdirSync(fileOutDir, { recursive: true });
                        const results = await ffmpegService.applyAudioFx(file, fileOutDir, data);
                        allResults.push(...results);
                    } catch (e) {
                        console.error('[AudioFX Route] Error processing file:', file, e.message, e.stack);
                        allResults.push({ error: e.message, file });
                    }
                }
            } else if (mode === 'watermark') {
                // 文字水印
                console.log('[Watermark Route] files:', files, 'outDir:', outDir);
                for (const file of files) {
                    try {
                        const fileOutDir = outDir || path.dirname(file);
                        fs.mkdirSync(fileOutDir, { recursive: true });
                        const results = await ffmpegService.applyWatermark(file, fileOutDir, data.watermark || {});
                        allResults.push(...results);
                    } catch (e) {
                        console.error('[Watermark Route] Error:', file, e.message);
                        allResults.push({ error: e.message, file });
                    }
                }
            } else if (mode === 'custom_logo' || ['hailuo', 'vidu', 'veo', 'heygen', 'dream', 'ai_generated'].includes(mode)) {
                // 图片 Logo 叠加 (自定义或内置预设)
                console.log('[Logo Route] files:', files, 'outDir:', outDir, 'mode:', mode);
                for (const file of files) {
                    try {
                        const fileOutDir = outDir || path.dirname(file);
                        fs.mkdirSync(fileOutDir, { recursive: true });
                        const results = await ffmpegService.applyLogo(file, fileOutDir, data);
                        allResults.push(...results);
                    } catch (e) {
                        console.error('[Logo Route] Error:', file, e.message);
                        allResults.push({ error: e.message, file });
                    }
                }
            } else {
                for (const file of files) {
                    try {
                        const results = await ffmpegService.mediaConvert(file, mode, outDir, data);
                        allResults.push(...results);
                    } catch (e) {
                        allResults.push({ error: e.message, file });
                    }
                }
            }

            // 收集文件信息
            const filesInfo = [];
            for (const item of allResults) {
                if (typeof item === 'string' && fs.existsSync(item)) {
                    try {
                        const dur = await ffmpegService.getDuration(item);
                        filesInfo.push({ path: item, filename: path.basename(item), duration: dur });
                    } catch { filesInfo.push({ path: item, filename: path.basename(item) }); }
                }
            }

            const successFiles = allResults.filter(r => typeof r === 'string');
            const errorItems = allResults.filter(r => typeof r === 'object' && r.error);
            let msg = `转换完成: ${successFiles.length} 个文件`;
            if (errorItems.length > 0) {
                msg += `\n失败 ${errorItems.length} 个: ${errorItems.map(e => e.error).join('; ')}`;
            }

            return {
                message: msg,
                files: successFiles,
                files_info: filesInfo,
                converted: allResults,
            };
        }

        case 'media/organize/preview':
            return fileOrganizer.preview(data.source_dir, data.rules, data.options);
        case 'media/organize/apply':
            return fileOrganizer.apply(data.plan);
        case 'media/organize/undo':
            return fileOrganizer.undo(data.log_path);

        case 'media/batch-thumbnail': {
            if (!data.files || data.files.length === 0) throw new Error('缺少文件列表');
            const outDir = data.output_dir || settingsService.getSecureTmpDir('thumbnails');
            const results = await ffmpegService.batchThumbnail(
                data.files, outDir,
                data.format || 'jpg',
                data.quality || 2,
                data.mode || 'first'
            );
            return {
                message: `截图完成: ${results.filter(r => r.success).length}/${results.length}`,
                results,
                output_dir: outDir,
            };
        }

        case 'media/url-thumbnail': {
            // 从视频链接批量截图：下载 → 截图 → 删除临时视频
            if (!data.urls || data.urls.length === 0) throw new Error('缺少视频链接列表');
            const outDir = data.output_dir || settingsService.getSecureTmpDir('url_thumbnails');
            fs.mkdirSync(outDir, { recursive: true });

            const format = data.format || 'jpg';
            const quality = parseInt(data.quality || 2);
            const mode = data.mode || 'first'; // 'first' | 'last'
            const { BrowserWindow: BWThumb } = require('electron');
            const winsThumb = BWThumb.getAllWindows();

            const results = [];
            for (let i = 0; i < data.urls.length; i++) {
                const url = data.urls[i].trim();
                if (!url) continue;

                // 通知前端进度
                for (const w of winsThumb) {
                    try { w.webContents.send('url-thumbnail-progress', { index: i, total: data.urls.length, status: 'downloading', url }); } catch {}
                }

                let tmpVideoPath = null;
                try {
                    // 下载到临时目录（只下最低画质以加速）
                    const tmpDir = settingsService.getSecureTmpDir('url_thumb_dl');
                    fs.mkdirSync(tmpDir, { recursive: true });
                    const dlResult = await ytdlpService.downloadVideo(url, {
                        quality: 'worst',
                        outputDir: tmpDir,
                        outputTemplate: `thumb_${i}_%(id)s.%(ext)s`,
                    });
                    tmpVideoPath = dlResult.file_path || dlResult.output_path || null;

                    // 兼容：如果没有 file_path，扫描 tmpDir 找最新文件
                    if (!tmpVideoPath || !fs.existsSync(tmpVideoPath)) {
                        const files = fs.readdirSync(tmpDir)
                            .filter(f => f.startsWith(`thumb_${i}_`))
                            .map(f => ({ f, mtime: fs.statSync(path.join(tmpDir, f)).mtimeMs }))
                            .sort((a, b) => b.mtime - a.mtime);
                        if (files.length > 0) tmpVideoPath = path.join(tmpDir, files[0].f);
                    }

                    if (!tmpVideoPath || !fs.existsSync(tmpVideoPath)) throw new Error('下载后找不到视频文件');

                    // 通知进度：截图中
                    for (const w of winsThumb) {
                        try { w.webContents.send('url-thumbnail-progress', { index: i, total: data.urls.length, status: 'screenshotting', url }); } catch {}
                    }

                    // FFmpeg 截图
                    const baseName = path.basename(tmpVideoPath, path.extname(tmpVideoPath));
                    const outName = `${baseName}.${format}`;
                    const outPath = path.join(outDir, outName);

                    let ffmpegArgs;
                    if (mode === 'last') {
                        const dur = await ffmpegService.getDuration(tmpVideoPath);
                        const seekTime = Math.max(0, dur - 0.5).toFixed(3);
                        ffmpegArgs = ['-y', '-ss', seekTime, '-i', tmpVideoPath, '-vframes', '1'];
                    } else {
                        ffmpegArgs = ['-y', '-i', tmpVideoPath, '-vframes', '1', '-ss', '0'];
                    }

                    if (format === 'jpg') {
                        ffmpegArgs.push('-qscale:v', String(quality));
                    }
                    ffmpegArgs.push(outPath);

                    await ffmpegService.runCommand('ffmpeg', ffmpegArgs);
                    results.push({ url, success: true, output: outPath });

                } catch (e) {
                    results.push({ url, success: false, error: e.message });
                } finally {
                    // 删除临时视频文件
                    if (tmpVideoPath && fs.existsSync(tmpVideoPath)) {
                        try { fs.unlinkSync(tmpVideoPath); } catch {}
                    }
                    // 通知进度：完成
                    for (const w of winsThumb) {
                        try { w.webContents.send('url-thumbnail-progress', { index: i, total: data.urls.length, status: 'done', url }); } catch {}
                    }
                }
            }

            const successCount = results.filter(r => r.success).length;
            return {
                message: `链接截图完成: ${successCount}/${results.length} 成功`,
                results,
                output_dir: outDir,
                success: successCount,
                failed: results.length - successCount,
            };
        }

        case 'media/smart-split':
            if (!data.file_path) throw new Error('缺少文件路径');
            return await ffmpegService.smartSplitAnalyze(data.file_path, data.max_duration || 29);

        case 'media/image-classify':
            if (!data.input_dir) throw new Error('缺少输入目录');
            return await imageClassifyService.imageClassify(
                data.input_dir,
                data.output_dir || path.join(data.input_dir, '_classified'),
                {
                    threshold: data.threshold || 5,
                    moveMode: data.move_mode || false,
                }
            );

        // ==================== 字幕生成（Gladia + 完整对齐） ====================
        case 'subtitle/clear-cache': {
            const rawPaths = [];
            if (Array.isArray(data.audio_paths)) {
                for (const p of data.audio_paths) {
                    if (p && String(p).trim()) rawPaths.push(String(p).trim());
                }
            }
            const singlePath = data.audio_path || data.audio_file_path;
            if (singlePath && String(singlePath).trim()) {
                rawPaths.push(String(singlePath).trim());
            }
            const clearAll = data.clear_all === true || data.clear_all === 'true';
            if (!rawPaths.length && !clearAll) throw new Error('缺少音频文件路径');

            const langInput = data.language || 'english';
            let currentLanguage = langInput;
            for (const [code, info] of Object.entries(subtitleUtils.LANGUAGES)) {
                if (info.name === langInput) { currentLanguage = code; break; }
            }

            const logDir = settingsService.getSecureTmpDir('videokit_log');
            let deletedJson = false;
            let deletedTxt = false;
            let deletedCount = 0;
            let jsonPath = '';
            let txtPath = '';

            const existingLogFiles = fs.existsSync(logDir) ? fs.readdirSync(logDir) : [];

            if (clearAll && existingLogFiles.length > 0) {
                for (const f of existingLogFiles) {
                    if (f.endsWith('_audio_text_whittime.json') || f.endsWith('_finally.txt')) {
                        try {
                            fs.unlinkSync(path.join(logDir, f));
                            if (f.endsWith('.json')) deletedJson = true;
                            if (f.endsWith('.txt')) deletedTxt = true;
                            deletedCount++;
                        } catch {}
                    }
                }
            }

            for (let rawP of rawPaths) {
                if (rawP.startsWith('file://')) {
                    try { rawP = decodeURIComponent(rawP.replace(/^file:\/\//i, '')); } catch (_) { rawP = rawP.replace(/^file:\/\//i, ''); }
                }
                const fileName = path.parse(rawP).name;
                const audioCacheKey = buildAudioCacheKey(rawP);
                const legacyJsonPath = path.join(logDir, `${currentLanguage}_${fileName}_${audioCacheKey}_audio_text_whittime.json`);
                const legacyTxtPath = path.join(logDir, `${currentLanguage}_${fileName}_${audioCacheKey}_finally.txt`);
                if (!jsonPath) jsonPath = legacyJsonPath;
                if (!txtPath) txtPath = legacyTxtPath;

                try { if (fs.existsSync(legacyJsonPath)) { fs.unlinkSync(legacyJsonPath); deletedJson = true; deletedCount++; } } catch {}
                try { if (fs.existsSync(legacyTxtPath)) { fs.unlinkSync(legacyTxtPath); deletedTxt = true; deletedCount++; } } catch {}

                // 同时清除 v2_${provider} 多平台隔离缓存及同名不同语言/时间戳的残留转录缓存
                const keyToken = `_${fileName}_${audioCacheKey}_`;
                const nameToken = `_${fileName}_`;
                for (const f of existingLogFiles) {
                    if (!f.endsWith('_audio_text_whittime.json') && !f.endsWith('_finally.txt')) continue;
                    if (f.includes(keyToken) || (fileName && f.includes(nameToken))) {
                        const fullPath = path.join(logDir, f);
                        try {
                            if (fs.existsSync(fullPath)) {
                                fs.unlinkSync(fullPath);
                                if (f.endsWith('.json')) deletedJson = true;
                                if (f.endsWith('.txt')) deletedTxt = true;
                                deletedCount++;
                            }
                        } catch {}
                    }
                }
            }

            // 同步清理 HDR/宽色域 预览代理缓存
            let deletedPreviewCount = 0;
            try {
                const hdrPreview = require('./services/reels-hdr-preview');
                if (typeof hdrPreview.clearReelsPreviewCache === 'function') {
                    deletedPreviewCount = hdrPreview.clearReelsPreviewCache(rawPaths, clearAll);
                }
            } catch {}

            return {
                message: '清除缓存成功',
                deletedJson,
                deletedTxt,
                deletedCount,
                deletedPreviewCount,
                jsonPath,
                txtPath
            };
        }


        case 'subtitle/generate': {
            if (!data.audio_path && !data.audio_file_path) throw new Error('缺少音频文件路径');
            let audioPath = data.audio_path || data.audio_file_path;
            if (typeof audioPath === 'string' && audioPath.startsWith('file://')) {
                try { audioPath = decodeURIComponent(audioPath.replace(/^file:\/\//i, '')); } catch (_) { audioPath = audioPath.replace(/^file:\/\//i, ''); }
            }
            try {
                // existsSync 会把 EACCES/EPERM 同样表现为 false，导致 macOS
                // 用户看到“文件不存在”。使用 statSync 保留真实原因。
                if (!path.isAbsolute(audioPath)) {
                    throw new Error(`素材路径缺少完整本地目录（${audioPath}），请在表格中重新选择或重新拖入该文件`);
                }
                if (!fs.statSync(audioPath).isFile()) throw new Error(`选择的路径不是文件（${audioPath}）`);
            } catch (error) {
                if (error?.code === 'ENOENT') {
                    throw new Error(`音频/视频文件不存在或已被移动：${audioPath}。请检查文件位置或在表格中重新选择`);
                }
                if (error?.code === 'EACCES' || error?.code === 'EPERM') {
                    throw new Error(`没有读取该素材的系统权限（${audioPath}）。请在 macOS“系统设置 -> 隐私与安全性 -> 完全磁盘访问权限”中允许 VideoKit 访问`);
                }
                throw new Error(`无法读取音频文件（${audioPath}）: ${error.message}`);
            }
            const baseTranscriptionConfig = settingsService.loadTranscriptionProviders();
            const preferredProvider = String(data.preferred_provider || 'auto').toLowerCase().trim();
            const hasAnyCloudKey = Object.values(baseTranscriptionConfig.providers || {}).some(provider => provider.keys?.length);
            const canUseLocalWhisper = preferredProvider === 'local_whisper'
                || baseTranscriptionConfig.primary === 'local_whisper'
                || (baseTranscriptionConfig.localWhisper?.autoFallback !== false && localFasterWhisper.isLocalWhisperInstalledSync());
            if (!hasAnyCloudKey && !canUseLocalWhisper) {
                throw new Error('未配置 Deepgram、Groq 或 Gladia API Key，也尚未安装本地离线 Whisper 插件。请在「设置 → 云端转录服务」中填写 Key 或一键安装免 Key 本地离线 Whisper');
            }
            const musicMode = data.music_mode === true || data.music_mode === 'true'
                || preferredProvider === 'music_mv'
                || hasMusicLyricsTags(data.source_text || '');
            const hasSourceCandidates = parseSourceTextCandidates(data.source_text_candidates).length > 0;
            const blindMode = data.blind_mode === true || data.blind_mode === 'true'
                || (!String(data.source_text || '').trim() && !hasSourceCandidates);
            const transcriptionConfig = buildEffectiveTranscriptionConfig(baseTranscriptionConfig, preferredProvider, musicMode, {
                blindMode,
                alignSource: data.align_source || '',
            });

            // 确定语言（支持 ISO 代码、中文名、通俗国名别名及 auto 自动识别）
            const langInput = data.language || 'english';
            const resolvedLangCode = subtitleUtils.resolveLanguageCode(langInput, { fallback: 'en' });
            const currentLanguage = String(resolvedLangCode || 'en').replace(/[^a-zA-Z0-9_-]/g, '') || 'auto';
            const langEnName = subtitleUtils.getLanguage(resolvedLangCode);

            // 构建日志路径
            const fileName = path.parse(audioPath).name;
            const logDir = settingsService.getSecureTmpDir('videokit_log');
            fs.mkdirSync(logDir, { recursive: true });
            const audioCacheKey = buildAudioCacheKey(audioPath);
            // 字幕对齐缓存按首选平台与音乐MV模式隔离；v3 启用人声清晰化增强与满血 Whisper-V3 逐词时间轴。
            const cacheProvider = String(transcriptionConfig.primary || 'auto').toLowerCase().replace(/[^a-z0-9_-]/g, '');
            const cacheModeSuffix = musicMode ? '_mv' : '';
            const cacheVersion = `v3_${cacheProvider || 'auto'}${cacheModeSuffix}`;
            const jsonPath = path.join(logDir, `${currentLanguage}_${fileName}_${audioCacheKey}_${cacheVersion}_audio_text_whittime.json`);
            const txtPath = path.join(logDir, `${currentLanguage}_${fileName}_${audioCacheKey}_${cacheVersion}_finally.txt`);
            const forceTranscribe = data.force === true || data.force === 'true';
            console.log(`[字幕对齐] 音频: ${audioPath} | 模型策略: ${preferredProvider} (首选: ${transcriptionConfig.primary}${musicMode ? ', 🎵音乐MV增强' : ''})`);
            console.log(`[字幕对齐] 转录缓存: ${path.basename(jsonPath)}`);
            console.log(`[字幕对齐] 强制重新转录: ${forceTranscribe ? '是' : '否'}`);

            // JSON 文件输入
            let generationSubtitleArray;
            let generationSubtitleText;
            let transcriptionSource = 'unknown'; // 追踪转录数据来源

            // 强制重新转录时，不允许继续读旧缓存。
            if (forceTranscribe) {
                const hadCache = fs.existsSync(jsonPath);
                try { if (hadCache) fs.unlinkSync(jsonPath); } catch { }
                try { if (fs.existsSync(txtPath)) fs.unlinkSync(txtPath); } catch { }
                console.log(`[字幕对齐] 强制模式: 不使用缓存 ${path.basename(jsonPath)}${hadCache ? '（已删除旧缓存）' : '（无旧缓存）'}`);
            }

            if (audioPath.toLowerCase().endsWith('.json')) {
                // 直接读取 JSON 结果
                const audioJson = JSON.parse(fs.readFileSync(audioPath, 'utf-8'));
                const transcription = audioJson.result?.transcription || audioJson.transcription || {};
                const wordTimeInfo = transcription.utterances || [];
                let allText = '';
                generationSubtitleArray = [];
                for (const single of wordTimeInfo) {
                    const newSingle = { audio_start: single.start, audio_end: single.end, text: single.text, words: [] };
                    for (const word of (single.words || [])) {
                        allText += ' ' + word.word.trim();
                        newSingle.words.push({ word: word.word.trim(), start: word.start, end: word.end, score: word.confidence || 0 });
                    }
                    generationSubtitleArray.push(newSingle);
                }
                generationSubtitleText = allText.trimStart();
                fs.writeFileSync(jsonPath, JSON.stringify(generationSubtitleArray, null, 4), 'utf-8');
                fs.writeFileSync(txtPath, generationSubtitleText, 'utf-8');
                transcriptionSource = 'json_file';
            } else if (forceTranscribe || !fs.existsSync(jsonPath)) {
                console.log(`[字幕对齐] 🎙️ 正在调用云端语音识别${forceTranscribe ? '（强制重新转录）' : ''}...`);
                const cutLength = parseFloat(data.audio_cut_length || 5.0);
                const rawHintText = cleanMusicLyricsText(data.source_text || data.prompt_hint || '');
                const promptHint = rawHintText ? rawHintText.replace(/\s+/g, ' ').trim().slice(0, 600) : '';
                const result = await cloudTranscription.transcribeWithFallback(
                    audioPath, transcriptionConfig, langEnName, jsonPath, txtPath, cutLength,
                    (message) => progressSender?.({ stage: 'transcribe', message }),
                    null,
                    { musicMode, promptHint }
                );
                generationSubtitleArray = result.wordTimeInfo;
                generationSubtitleText = result.fullText;
                transcriptionSource = `${result.provider || 'cloud'}_fresh`;
                console.log(`[字幕对齐] ✅ 云端转录完成，${generationSubtitleArray.length} 个片段`);
            } else {
                generationSubtitleArray = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));
                generationSubtitleText = fs.readFileSync(txtPath, 'utf-8').trim();
                transcriptionSource = 'cloud_cache';
                console.log(`[字幕对齐] 📦 使用缓存转录数据: ${path.basename(jsonPath)}`);
            }

            const sourceTextCandidates = parseSourceTextCandidates(data.source_text_candidates);
            const requireAutoSourceMatch = data.require_auto_source_match === true || data.require_auto_source_match === 'true';
            let selectedSourceText = data.source_text || '';
            let selectedTranslateText = data.translate_text || '';
            if (musicMode || hasMusicLyricsTags(selectedSourceText)) {
                selectedSourceText = cleanMusicLyricsText(selectedSourceText);
                if (selectedTranslateText && hasMusicLyricsTags(selectedTranslateText)) {
                    selectedTranslateText = cleanMusicLyricsText(selectedTranslateText);
                }
            }
            const ignoreMismatch = data.ignore_mismatch === true || data.ignore_mismatch === 'true';
            const resolvedAlignment = resolveSourceTextForAlignment({
                recognizedText: generationSubtitleText,
                recognizedArray: generationSubtitleArray,
                selectedSourceText,
                selectedTranslateText,
                sourceTextCandidates,
                ignoreMismatch,
                requireAutoSourceMatch,
                musicMode,
            });
            selectedSourceText = resolvedAlignment.selectedSourceText;
            selectedTranslateText = resolvedAlignment.selectedTranslateText;
            const autoMatchedSource = resolvedAlignment.autoMatchedSource;
            const effectiveIgnoreMismatch = resolvedAlignment.bypassStrongMismatch;

            // 如果提供了原文本，执行完整对齐
            if (selectedSourceText) {
                const sourceTextPath = settingsService.secureTmpFile('source', '.txt');
                fs.writeFileSync(sourceTextPath, selectedSourceText, 'utf-8');

                const translateTextDict = {};
                if (selectedTranslateText) {
                    const translatePath = settingsService.secureTmpFile('translate', '.txt');
                    fs.writeFileSync(translatePath, selectedTranslateText, 'utf-8');
                    translateTextDict['翻译文本'] = {
                        filename: '翻译文本',
                        filepath: translatePath,
                        translate_text_with_info: subtitleUtils.readTextWithGoogleDoc(translatePath),
                        trans_srt: '',
                    };
                }

                const sourceTextWithInfo = subtitleUtils.readTextWithGoogleDoc(sourceTextPath);

                const dateStr = new Date().toISOString().replace(/[T:.]/g, '').slice(0, 15);
                const outputDir = data.output_dir || path.join(os.homedir(), 'Desktop', `字幕输出_${dateStr}`);
                // Windows 上对已存在的盘符根目录（如 D:\\）调用 mkdir 会抛 EPERM。
                // 输出到音频所在的盘根目录是合法场景，已存在时直接使用即可。
                if (!fs.existsSync(outputDir)) {
                    fs.mkdirSync(outputDir, { recursive: true });
                }

                const genMergeSrt = data.gen_merge_srt === true || data.gen_merge_srt === 'true';
                const sourceUpOrder = data.source_up_order === true || data.source_up_order === 'true';
                const exportFcpxml = data.export_fcpxml === true || data.export_fcpxml === 'true';
                const seamlessFcpxml = data.seamless_fcpxml === true || data.seamless_fcpxml === 'true';

                progressSender?.({ stage: 'align', message: '正在对齐字幕时间轴' });
                const alignResult = audioSubtitleSearchDifferentStrong(
                    currentLanguage, outputDir, fileName,
                    generationSubtitleArray, generationSubtitleText,
                    sourceTextWithInfo, translateTextDict,
                    genMergeSrt, sourceUpOrder, exportFcpxml, seamlessFcpxml,
                    null, null,
                    effectiveIgnoreMismatch
                );

                if (typeof alignResult === 'string' && !alignResult.startsWith('生成了字幕文件')) {
                    if (alignResult.startsWith('{"code":"TEXT_MISMATCH"')) {
                        throw new Error(alignResult);
                    }
                    throw new Error(`字幕对齐失败: ${alignResult}`);
                }

                // 收集生成的文件
                const generatedFiles = [];
                const sourceSrt = path.join(outputDir, `${fileName}_${currentLanguage}_source.srt`);
                if (fs.existsSync(sourceSrt)) generatedFiles.push(sourceSrt);
                for (const k of Object.keys(translateTextDict)) {
                    const transSrt = path.join(outputDir, `${fileName}_${currentLanguage}_${k.replace('.txt', '')}_translate.srt`);
                    if (fs.existsSync(transSrt)) generatedFiles.push(transSrt);
                }
                const mergeSrt = path.join(outputDir, `${fileName}_${currentLanguage}_merge.srt`);
                if (fs.existsSync(mergeSrt)) generatedFiles.push(mergeSrt);
                const fcpxmlFile = path.join(outputDir, `${fileName}_${currentLanguage}.fcpxml`);
                if (fs.existsSync(fcpxmlFile)) generatedFiles.push(fcpxmlFile);

                const timingCalibration = calibrateSrtTimingFromWordTimeline(sourceSrt, generatedFiles, generationSubtitleArray);
                let wordSegments = [];
                if (fs.existsSync(sourceSrt)) {
                    const parsedItems = subtitleService.parseSRT(fs.readFileSync(sourceSrt, 'utf-8'));
                    wordSegments = alignSrtEntriesWithWordTimeline(parsedItems, generationSubtitleArray, currentLanguage);
                    if (wordSegments.length === parsedItems.length && wordSegments.length > 0) {
                        const refinedEntries = parsedItems.map((item, idx) => ({
                            ...item,
                            start: Math.max(0, Math.round(wordSegments[idx].start * 1000)),
                            end: Math.max(Math.round(wordSegments[idx].start * 1000) + 40, Math.round(wordSegments[idx].end * 1000)),
                        }));
                        subtitleService.writeSRT(refinedEntries, sourceSrt);
                    }
                    writeWordSegmentsSidecar(sourceSrt, wordSegments);
                }
                if ((timingCalibration?.applied || wordSegments.length > 0) && exportFcpxml && fs.existsSync(sourceSrt)) {
                    const translateSrtList = Object.keys(translateTextDict)
                        .map(k => path.join(outputDir, `${fileName}_${currentLanguage}_${k.replace('.txt', '')}_translate.srt`))
                        .filter(p => fs.existsSync(p))
                        .map(p => fs.readFileSync(p, 'utf-8'));
                    fcpxmlService.SrtsToFcpxml(fs.readFileSync(sourceSrt, 'utf-8'), translateSrtList, fcpxmlFile, seamlessFcpxml);
                }

                // 清理
                try { fs.unlinkSync(sourceTextPath); } catch { }

                return {
                    message: '处理完成',
                    result: alignResult,
                    files: generatedFiles,
                    output_dir: outputDir,
                    audio_path: audioPath,
                    cache_key: audioCacheKey,
                    transcription_source: transcriptionSource,
                    aligned_at: new Date().toISOString(),
                    timing_calibration: timingCalibration,
                    word_segments: wordSegments,
                    word_time_info: generationSubtitleArray,
                    recognized_text: buildRecognizedText(generationSubtitleArray, generationSubtitleText),
                    auto_matched_source: autoMatchedSource ? {
                        index: autoMatchedSource.index,
                        source_text: autoMatchedSource.sourceText,
                    } : null,
                };
            }

            // 盲转模式 (无 source_text)：按真实逐词时间轴、自然标点与呼吸停顿智能切句并保留毫秒级逐词时间码
            const dateStr = new Date().toISOString().replace(/[T:.]/g, '').slice(0, 15);
            const blindOutputDir = data.output_dir || path.join(os.homedir(), 'Desktop', `字幕输出_${dateStr}`);
            if (!fs.existsSync(blindOutputDir)) {
                fs.mkdirSync(blindOutputDir, { recursive: true });
            }
            
            const sourceSrt = path.join(blindOutputDir, `${fileName}_${currentLanguage}_source.srt`);
            const blindWordSegments = buildBlindSpeechSegmentsWithWords(generationSubtitleArray, generationSubtitleText, currentLanguage);
            const srtEntries = blindWordSegments.map((seg, idx) => ({
                index: idx + 1,
                start: Math.max(0, Math.round(seg.start * 1000)),
                end: Math.max(Math.round(seg.start * 1000) + 40, Math.round(seg.end * 1000)),
                text: seg.text.trim(),
            })).filter(entry => entry.text);
            
            if (srtEntries.length > 0) {
                const { writeSRT } = require('./services/subtitle');
                writeSRT(srtEntries, sourceSrt);
                writeWordSegmentsSidecar(sourceSrt, blindWordSegments);
            }
            const blindRecognizedText = blindWordSegments.length > 0
                ? blindWordSegments.map(s => s.text).join('\n')
                : buildRecognizedText(generationSubtitleArray, generationSubtitleText);

            return {
                message: '纯语音转录完成',
                result: `生成了字幕文件（无文案校对模式）: ${sourceSrt}`,
                files: fs.existsSync(sourceSrt) ? [sourceSrt] : [],
                output_dir: blindOutputDir,
                word_segments: blindWordSegments,
                word_time_info: generationSubtitleArray,
                recognized_text: blindRecognizedText,
                full_text: generationSubtitleText,
                transcription_source: transcriptionSource,
                aligned_at: new Date().toISOString(),
            };
        }

        case 'subtitle/generate-with-file':
            // 文件上传版本在 routeUpload 中处理
            throw new Error('文件上传请使用 api-upload 通道');

        // ==================== 视频下载 ====================
        case 'video/analyze':
            if (!data.url) throw new Error('缺少视频链接');
            return await ytdlpService.analyzeVideo(data.url);

        case 'video/download':
            if (!data.url) throw new Error('缺少视频链接');
            return await ytdlpService.downloadVideo(data.url, {
                quality: data.quality,
                outputDir: data.output_dir,
                downloadSubtitle: data.download_subtitle,
            });

        case 'video/download-batch':
            if (!data.items || data.items.length === 0) throw new Error('没有要下载的视频');
            return await ytdlpService.downloadBatch(data.items, {
                outputDir: data.output_dir || undefined,
                audioOnly: data.options?.audio_only,
                ext: data.options?.ext,
                quality: data.options?.quality,
                subtitles: data.options?.subtitles,
                subLang: data.options?.sub_lang,
            });

        case 'video/download-batch-links': {
            if (!data.urls || data.urls.length === 0) throw new Error('没有要下载的链接');
            const { BrowserWindow: BW } = require('electron');
            const wins = BW.getAllWindows();
            return await ytdlpService.downloadBatchSequential(data.urls, {
                outputDir: data.output_dir || undefined,
                quality: data.quality || 'best',
                ext: data.ext || 'mp4',
                audioOnly: data.audio_only || false,
                outputTemplate: data.output_template || '%(id)s.%(ext)s',
                onProgress: (index, total, status, message) => {
                    for (const win of wins) {
                        try {
                            win.webContents.send('batch-download-progress', { index, total, status, message });
                        } catch { /* window closed */ }
                    }
                },
            });
        }

        // ==================== 别名兼容 ====================
        case 'settings/elevenlabs/keys':
            if (data._method === 'GET') return { keys: settingsService.loadElevenLabsKeysWithStatus() };
            if (data._method === 'POST') {
                settingsService.addElevenLabsKey(data.key || '');
                return { message: '添加成功' };
            }
            if (data._method === 'DELETE') {
                settingsService.deleteElevenLabsKey(data.index);
                return { message: '删除成功' };
            }
            if (data._method === 'PUT') {
                return settingsService.updateElevenLabsKeys(data);
            }
            settingsService.saveElevenLabsKeysWithStatus(data.keys || data);
            return { message: '保存成功' };

        case 'audio/smart-split-analyze':
            if (!data.file_path) throw new Error('缺少文件路径');
            return await ffmpegService.smartSplitAnalyze(data.file_path, data.max_duration || 29);

        case 'file/upload':
            // 简易文件上传（非 FormData 方式，直接传路径）
            return { message: '请使用 api-upload 通道上传文件' };

        case 'file/open-folder':
            return await settingsService.openFolder(data.path || data.folder_path);

        case 'file/download-zip':
        case 'subtitle/download-zip': {
            if (!data.files || data.files.length === 0) throw new Error('缺少文件列表');
            const zipPath = settingsService.secureTmpFile('download', '.zip');
            await settingsService.createZip(data.files, zipPath);
            return { message: '打包完成', zip_path: zipPath };
        }

        case 'media/batch-thumbnail-progress':
            // 进度查询（TODO: 如需实时进度可通过 WebSocket 或 IPC 事件）
            return { status: 'completed', progress: 100 };

        case 'status':
            return { status: 'ok', backend: 'nodejs', uptime: process.uptime() };

        // ==================== Wav2Lip 口型同步 ====================
        case 'wav2lip/check':
            return await wav2lipService.checkEnvironment();

        case 'wav2lip/run': {
            if (!data.face_path) throw new Error('缺少视频/图片路径');
            if (!data.audio_path) throw new Error('缺少音频路径');

            // 获取窗口以发送进度事件
            const { BrowserWindow } = require('electron');
            const wins = (BrowserWindow && typeof BrowserWindow.getAllWindows === 'function') ? BrowserWindow.getAllWindows() : [];

            return await wav2lipService.lipSync({
                facePath: data.face_path,
                audioPath: data.audio_path,
                outputPath: data.output_path || '',
                pads: data.pads || [0, 10, 0, 0],
                resizeFactor: parseInt(data.resize_factor) || 1,
                batchSize: parseInt(data.batch_size) || 32,
                onProgress: (percent, message) => {
                    // 通过 IPC 事件发送进度到渲染进程
                    for (const win of wins) {
                        try {
                            win.webContents.send('wav2lip-progress', { percent, message });
                        } catch { /* window closed */ }
                    }
                },
            });
        }

        case 'file/write-text': {
            const filePath = data.path;
            const content = data.content || '';
            if (!filePath) throw new Error('缺少文件路径');
            const dir = path.dirname(filePath);
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(filePath, content, 'utf-8');
            return { message: '写入成功', path: filePath };
        }

        case 'file/write-base64': {
            const filePath = data.path;
            const content = data.content || '';
            if (!filePath) throw new Error('缺少文件路径');
            const dir = path.dirname(filePath);
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
            let base64Data = content;
            if (base64Data.includes(',')) {
                base64Data = base64Data.split(',')[1];
            }
            fs.writeFileSync(filePath, Buffer.from(base64Data, 'base64'));
            return { message: '写入成功', path: filePath };
        }

        case 'file/rename': {
            const source = data.source;
            const target = data.target;
            const copyMode = data.copy !== false;
            if (!source || !target) throw new Error('缺少源文件或目标路径');
            if (!fs.existsSync(source)) throw new Error(`文件不存在: ${source}`);
            const targetDir = path.dirname(target);
            if (!fs.existsSync(targetDir)) {
                fs.mkdirSync(targetDir, { recursive: true });
            }
            if (copyMode) {
                fs.copyFileSync(source, target);
            } else {
                try {
                    fs.renameSync(source, target);
                } catch (err) {
                    if (err.code === 'EXDEV' || err.code === 'EPERM') {
                        fs.copyFileSync(source, target);
                        fs.unlinkSync(source);
                    } else {
                        throw err;
                    }
                }
            }
            return { success: true, message: copyMode ? '复制成功' : '重命名成功', target };
        }

        case 'file/delete': {
            const filePath = data.path;
            if (!filePath) throw new Error('缺少文件路径');
            if (fs.existsSync(filePath)) {
                fs.unlinkSync(filePath);
            }
            return { message: '删除成功', path: filePath };
        }

        // ==================== AI 制片导演 & 20 宫格预览墙 & MCP 互通 ====================
        case 'ai-director/catalog': {
            let hasGeminiKeys = false;
            try { hasGeminiKeys = (settingsService.loadGeminiKeys() || []).length > 0; } catch (_) {}
            return {
                ok: true,
                ...aiDirectorService.listStyleRecipes(),
                hasGeminiKeys,
                mcp: aiDirectorService.getMcpClientConfigSnippet(),
                pendingHandoffs: aiDirectorService.listPendingAiHandoffProjects(),
            };
        }

        case 'ai-director/team-templates':
            return {
                ok: true,
                ...aiDirectorService.listTeamFlatTemplates(data || {}),
            };

        case 'ai-director/import-template-code':
            return aiDirectorService.importTemplateCodeToAiLibrary(data?.code || data?.text || '');

        // ==================== 🤖 批量表格底栏 AI 智能操盘手 ====================
        case 'table-copilot/chat':
            return await tableCopilotService.chatWithTableCopilot(data || {});

        // ==================== ✨ 批量 Reels 常驻右侧 AI 智能对话助手 ====================
        case 'workspace-copilot/chat':
            return await workspaceCopilotService.chatWithWorkspaceCopilot(data || {});

        // ==================== 🤖 全局 AI Agent 沟通制作引擎 ====================
        case 'ai-agent/chat':
        case 'ai-agent/tool-results': {
            const aiAgentEngine = require('./services/aiAgentEngine');
            const emitProgress = (progressData) => {
                try {
                    const { BrowserWindow: BW } = require('electron');
                    for (const win of BW.getAllWindows()) {
                        if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
                            win.webContents.send('ai-agent-progress', progressData);
                        }
                    }
                } catch (_) {}
            };
            return ep === 'ai-agent/tool-results'
                ? await aiAgentEngine.submitClientToolResults(data || {}, emitProgress)
                : await aiAgentEngine.startOrContinueTurn(data || {}, emitProgress);
        }

        case 'ai-agent/cancel':
            return require('./services/aiAgentEngine').cancelSession(data?.sessionId);

        case 'agent-skills/list':
            return { ok: true, skills: require('./services/agentSkills').listSkills() };

        case 'agent-skills/save':
            return { ok: true, skill: require('./services/agentSkills').saveSkill(data || {}) };

        case 'agent-skills/delete':
            return require('./services/agentSkills').deleteSkill(data?.id);

        case 'agent-memory/summary':
            return { ok: true, ...require('./services/agentMemory').queryRelevantMemory(data?.query || '') };

        case 'agent-memory/add-rule':
            return { ok: true, memory: require('./services/agentMemory').addPreferenceRule(data?.rule || '', data?.category || 'user_rule') };

        case 'agent-memory/record-run':
            return { ok: true, run: require('./services/agentMemory').startOrUpdateTaskRun(data || {}) };

        case 'agent-evaluator/run':
            return require('./services/agentEvaluator').evaluateAndHealTasksLocal(data?.tasks || [], data || {});

        case 'table-copilot/schema':
            return { ok: true, schema: tableCopilotService.BATCH_TABLE_PARAM_SCHEMA };

        case 'table-copilot/parse-csv':
            return tableCopilotService.parseCsvOrCopyInput(data || {});

        case 'ai-director/scan-materials':
            return {
                ok: true,
                ...(await aiDirectorService.scanMaterials(data || {})),
            };

        case 'ai-director/create-batch':
            return await aiDirectorService.createDifferentiatedPrayerBatch(data || {});

        case 'ai-director/swap-style': {
            const updatedTask = aiDirectorService.swapSingleTaskStyleRecipe(data.task, data || {});
            return { ok: true, task: updatedTask };
        }

        case 'ai-director/inspect-qa': {
            const targetTasks = Array.isArray(data?.tasks) ? data.tasks : [];
            const qaSummary = aiDirectorService.inspectAndHealBatchTasks(targetTasks);
            return { ok: true, qaSummary, tasks: targetTasks };
        }

        case 'ai-director/save-live-project':
            return {
                ok: true,
                ...aiDirectorService.saveBatchToLiveProjects(data?.projectName, data?.tasks || [], data || {}),
            };

        case 'ai-director/pending-handoffs':
            return {
                ok: true,
                ...aiDirectorService.listPendingAiHandoffProjects(),
            };

        case 'ai-director/load-handoff': {
            if (!data?.id) throw new Error('缺少待审工程 ID');
            const proj = templateService.getLiveProject(data.id);
            const rawTasks = Array.isArray(proj?.projectData?.tasks) && proj.projectData.tasks.length > 0
                ? proj.projectData.tasks
                : (Array.isArray(proj?.projectData?.tabs?.[0]?.tasks) ? proj.projectData.tabs[0].tasks : []);
            const tasks = JSON.parse(JSON.stringify(rawTasks));
            const firstSpec = aiDirectorService.resolveAspectRatioSpec(
                proj?.projectData?.aiDirectorMeta?.aspectRatio || tasks[0]?.aspectRatio,
                proj?.projectData?.uiState?.targetWidth || tasks[0]?.targetWidth,
                proj?.projectData?.uiState?.targetHeight || tasks[0]?.targetHeight
            );
            // Hydrate lightweight JPEG preview keyframes for external MCP deliveries if absent
            for (let i = 0; i < tasks.length; i++) {
                const t = tasks[i];
                if (!t._aiDirectorMeta) t._aiDirectorMeta = { slotNumber: i + 1 };
                if (!t.targetWidth) t.targetWidth = firstSpec.width;
                if (!t.targetHeight) t.targetHeight = firstSpec.height;
                if (!t.aspectRatio) t.aspectRatio = firstSpec.key;
                if (!t._aiDirectorMeta.thumbDataUrl && t.videoPath && fs.existsSync(t.videoPath)) {
                    try {
                        const prof = await aiDirectorService.probeMaterialVisualProfile(t.videoPath, {
                            includeThumbnail: true,
                            aspectRatio: t.aspectRatio,
                            targetWidth: t.targetWidth,
                            targetHeight: t.targetHeight,
                        });
                        t._aiDirectorMeta.thumbDataUrl = prof.thumbDataUrl || '';
                        t._aiDirectorMeta.materialBrightness = t._aiDirectorMeta.materialBrightness || prof.brightnessClass;
                        t._aiDirectorMeta.materialCenterLuma = t._aiDirectorMeta.materialCenterLuma ?? prof.centerBoxLuma;
                    } catch (_) {}
                }
            }
            const qaSummary = aiDirectorService.inspectAndHealBatchTasks(tasks);
            return {
                ok: true,
                id: proj.id,
                name: proj.name,
                aspectRatio: firstSpec.key,
                targetWidth: firstSpec.width,
                targetHeight: firstSpec.height,
                qaSummary,
                tasks,
            };
        }

        case 'ai-director/export-manifest':
            return {
                ok: true,
                ...aiDirectorService.exportSheetManifestFiles(data?.tasks || [], data?.outputDir, data?.baseFileName),
            };

        case 'ai-director/contact-sheet':
            return await aiDirectorService.buildPreviewContactSheet(data?.frames || [], data?.outputPath || '', {
                aspectRatio: data?.aspectRatio,
                targetWidth: data?.targetWidth,
                targetHeight: data?.targetHeight,
            });

        case 'ai-director/switch-aspect': {
            const spec = aiDirectorService.resolveAspectRatioSpec(data?.aspectRatio, data?.targetWidth, data?.targetHeight);
            const targetTasks = Array.isArray(data?.tasks) ? JSON.parse(JSON.stringify(data.tasks)) : [];
            for (const t of targetTasks) {
                aiDirectorService.adaptTaskLayoutForAspect(t, spec, { forceReflow: true });
            }
            const qaSummary = targetTasks.length > 0 ? aiDirectorService.inspectAndHealBatchTasks(targetTasks) : null;
            return {
                ok: true,
                aspectRatio: spec.key,
                targetWidth: spec.width,
                targetHeight: spec.height,
                qaSummary,
                tasks: targetTasks,
            };
        }

        case 'ai-director/chat':
            return await aiDirectorService.chatWithAiDirector(data || {});

        case 'ai-director/create-multi-set':
            return await aiDirectorService.createMultiSetBatch(data || {});

        case 'ai-director/save-multi-set':
            return {
                ok: true,
                ...aiDirectorService.saveMultiSetToLiveProjects(data?.projectName, data?.sets || [], data || {}),
            };

        case 'ai-director/scan-audio-pack':
            return await aiDirectorService.scanAudioPack(data?.audioFolderPath, data || {});

        case 'ai-director/imitate-screenshot':
            return await aiDirectorService.imitateStyleFromScreenshot(data || {});

        case 'ai-director/memory/get':
            return { ok: true, memory: aiDirectorService.loadAiDirectorMemory() };

        case 'ai-director/memory/train-style':
            return aiDirectorService.trainAiDirectorStyle(data || {});

        case 'ai-director/memory/train-rule':
            return aiDirectorService.trainAiDirectorRule(data?.rule, data?.category);

        case 'ai-director/memory/train-viral':
            return aiDirectorService.trainAiDirectorViralBenchmark(data || {});

        case 'ai-director/memory/delete':
            return aiDirectorService.deleteAiDirectorMemoryItem(data || {});

        case 'ai-director/memory/export':
            return { ok: true, pack: aiDirectorService.exportAiDirectorKnowledgePack() };

        case 'ai-director/memory/import':
            return aiDirectorService.importAiDirectorKnowledgePack(data?.pack, data?.merge !== false);

        default:
            throw new Error(`未知接口: ${ep}`);
    }
}

/**
 * 文件上传路由
 */
async function routeUpload(endpoint, fileBuffer, fileName, formData) {
    const ep = endpoint.replace(/^\/?(api\/)?/, '');
    const safeFileName = path.basename(String(fileName || 'upload.bin')).replace(/[\x00-\x1f]/g, '_') || 'upload.bin';

    switch (ep) {
        case 'upload-image':
        case 'upload': {
            const result = settingsService.uploadFile(Buffer.from(fileBuffer), safeFileName);
            return result;
        }

        case 'subtitle/generate-with-file': {
            // 保存临时文件
            const tempDir = settingsService.getSecureTmpDir();
            const tempPath = path.join(tempDir, `batch_${crypto.randomUUID()}_${safeFileName}`);
            fs.writeFileSync(tempPath, Buffer.from(fileBuffer));

            try {
                const baseTranscriptionConfig = settingsService.loadTranscriptionProviders();

                let sourceText = formData.source_text || '';
                let translateText = formData.translate_text || '';
                const preferredProvider = String(formData.preferred_provider || 'auto').toLowerCase().trim();
                const musicMode = formData.music_mode === true || formData.music_mode === 'true'
                    || preferredProvider === 'music_mv'
                    || hasMusicLyricsTags(sourceText);
                const transcriptionConfig = buildEffectiveTranscriptionConfig(baseTranscriptionConfig, preferredProvider, musicMode);
                if (musicMode || hasMusicLyricsTags(sourceText)) {
                    sourceText = cleanMusicLyricsText(sourceText);
                    if (translateText && hasMusicLyricsTags(translateText)) {
                        translateText = cleanMusicLyricsText(translateText);
                    }
                }
                const langInput = formData.language || 'en';

                // 确定语言
                const resolvedUploadLang = subtitleUtils.resolveLanguageCode(langInput || 'en', { fallback: 'en' });
                const currentLanguage = String(resolvedUploadLang || 'en').replace(/[^a-zA-Z0-9_-]/g, '') || 'auto';
                const langEnName = subtitleUtils.getLanguage(resolvedUploadLang);

                // 构建日志路径
                const baseName = path.parse(safeFileName).name;
                const logDir = settingsService.getSecureTmpDir('videokit_log');
                fs.mkdirSync(logDir, { recursive: true });
                const audioCacheKey = buildAudioCacheKey(tempPath);
                const jsonPath = path.join(logDir, `${currentLanguage}_${baseName}_${audioCacheKey}_audio_text_whittime.json`);
                const txtPath = path.join(logDir, `${currentLanguage}_${baseName}_${audioCacheKey}_finally.txt`);

                // 云端转录：按设置或所选模型切换，并在音乐MV模式下注入歌词提示与人声滤波。
                const cutLength = parseFloat(formData.audio_cut_length || 5.0);
                const promptHint = sourceText ? sourceText.replace(/\s+/g, ' ').trim().slice(0, 600) : '';
                const result = await cloudTranscription.transcribeWithFallback(
                    tempPath, transcriptionConfig, langEnName, jsonPath, txtPath, cutLength,
                    null, null, { musicMode, promptHint }
                );

                const sourceTextCandidates = parseSourceTextCandidates(formData.source_text_candidates);
                const resolvedUpload = resolveSourceTextForAlignment({
                    recognizedText: result.fullText,
                    recognizedArray: result.wordTimeInfo,
                    selectedSourceText: sourceText,
                    selectedTranslateText: translateText,
                    sourceTextCandidates,
                    ignoreMismatch: formData.ignore_mismatch === 'true' || formData.ignore_mismatch === true,
                    requireAutoSourceMatch: formData.require_auto_source_match === 'true' || formData.require_auto_source_match === true,
                    musicMode,
                });
                sourceText = resolvedUpload.selectedSourceText;
                translateText = resolvedUpload.selectedTranslateText;
                const autoMatchedSource = resolvedUpload.autoMatchedSource;
                const uploadIgnoreMismatch = resolvedUpload.bypassStrongMismatch;

                if (!sourceText) throw new Error('缺少原文本');

                // 写入原文本到临时文件
                const sourceTextPath = settingsService.secureTmpFile('source_upload', '.txt');
                fs.writeFileSync(sourceTextPath, sourceText, 'utf-8');
                const sourceTextWithInfo = subtitleUtils.readTextWithGoogleDoc(sourceTextPath);

                // 翻译文本
                const translateTextDict = {};
                if (translateText) {
                    const translatePath = settingsService.secureTmpFile('translate_upload', '.txt');
                    fs.writeFileSync(translatePath, translateText, 'utf-8');
                    translateTextDict['翻译文本'] = {
                        filename: '翻译文本',
                        filepath: translatePath,
                        translate_text_with_info: subtitleUtils.readTextWithGoogleDoc(translatePath),
                        trans_srt: '',
                    };
                }

                // 输出目录
                const dateStr = new Date().toISOString().replace(/[T:.]/g, '').slice(0, 15);
                const outputDir = formData.output_dir || path.join(os.homedir(), 'Desktop', `字幕输出_${dateStr}`);
                if (!fs.existsSync(outputDir)) {
                    fs.mkdirSync(outputDir, { recursive: true });
                }

                // 选项
                const genMergeSrt = formData.gen_merge_srt === 'true' || formData.gen_merge_srt === true;
                const sourceUpOrder = formData.source_up_order === 'true' || formData.source_up_order === true;
                const exportFcpxml = formData.export_fcpxml === 'true' || formData.export_fcpxml === true;
                const seamlessFcpxml = formData.seamless_fcpxml === 'true' || formData.seamless_fcpxml === true;

                // 完整对齐
                const alignResult = audioSubtitleSearchDifferentStrong(
                    currentLanguage, outputDir, baseName,
                    result.wordTimeInfo, result.fullText,
                    sourceTextWithInfo, translateTextDict,
                    genMergeSrt, sourceUpOrder, exportFcpxml, seamlessFcpxml,
                    null, null,
                    uploadIgnoreMismatch
                );

                if (typeof alignResult === 'string' && !alignResult.startsWith('生成了字幕文件')) {
                    throw new Error(`字幕对齐失败: ${alignResult}`);
                }

                // 收集生成的文件
                const generatedFiles = [];
                const sourceSrt = path.join(outputDir, `${baseName}_${currentLanguage}_source.srt`);
                if (fs.existsSync(sourceSrt)) generatedFiles.push(sourceSrt);
                for (const k of Object.keys(translateTextDict)) {
                    const transSrt = path.join(outputDir, `${baseName}_${currentLanguage}_${k.replace('.txt', '')}_translate.srt`);
                    if (fs.existsSync(transSrt)) generatedFiles.push(transSrt);
                }
                const mergeSrt = path.join(outputDir, `${baseName}_${currentLanguage}_merge.srt`);
                if (fs.existsSync(mergeSrt)) generatedFiles.push(mergeSrt);
                const fcpxmlFile = path.join(outputDir, `${baseName}_${currentLanguage}.fcpxml`);
                if (fs.existsSync(fcpxmlFile)) generatedFiles.push(fcpxmlFile);

                const timingCalibration = calibrateSrtTimingFromWordTimeline(sourceSrt, generatedFiles, result.wordTimeInfo);
                if (timingCalibration?.applied && exportFcpxml && fs.existsSync(sourceSrt)) {
                    const translateSrtList = Object.keys(translateTextDict)
                        .map(k => path.join(outputDir, `${baseName}_${currentLanguage}_${k.replace('.txt', '')}_translate.srt`))
                        .filter(p => fs.existsSync(p))
                        .map(p => fs.readFileSync(p, 'utf-8'));
                    fcpxmlService.SrtsToFcpxml(fs.readFileSync(sourceSrt, 'utf-8'), translateSrtList, fcpxmlFile, seamlessFcpxml);
                }

                // 清理临时文件
                try { fs.unlinkSync(tempPath); } catch { }
                try { fs.unlinkSync(sourceTextPath); } catch { }

                return {
                    message: '处理完成',
                    result: alignResult,
                    files: generatedFiles,
                    output_dir: outputDir,
                    timing_calibration: timingCalibration,
                    auto_matched_source: autoMatchedSource ? {
                        index: autoMatchedSource.index,
                        source_text: autoMatchedSource.sourceText,
                    } : null,
                };
            } catch (e) {
                try { fs.unlinkSync(tempPath); } catch { }
                throw e;
            }
        }

        case 'audio/smart-split-analyze': {
            // 保存上传的音频文件到临时目录
            const tempDir = settingsService.getSecureTmpDir();
            const tempPath = path.join(tempDir, `smart_split_${crypto.randomUUID()}_${safeFileName}`);
            fs.writeFileSync(tempPath, Buffer.from(fileBuffer));

            try {
                const maxDuration = parseFloat(formData.max_duration || 29);
                const result = await ffmpegService.smartSplitAnalyze(tempPath, maxDuration);
                return result;
            } finally {
                try { fs.unlinkSync(tempPath); } catch { }
            }
        }

        case 'ai-agent/transcribe-voice': {
            return await require('./services/aiAgentVoice').transcribeVoiceBuffer({
                fileBuffer,
                fileName: safeFileName,
                mimeType: formData?.mimeType || 'audio/webm',
                language: formData?.language || 'auto',
            });
        }

        default:
            throw new Error(`未知上传接口: ${ep}`);
    }
}

module.exports = {
    registerAPIHandlers,
    routeAPI,
    routeUpload,
    buildBatchCutSpeechSegments,
    buildBlindSpeechSegmentsWithWords,
    alignSrtEntriesWithWordTimeline,
    buildEffectiveTranscriptionConfig,
    computeNormalizedTextSimilarity,
    pickBestSourceTextCandidate,
    resolveSourceTextForAlignment,
};
