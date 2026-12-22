/**
 * Cloud transcription adapters with a provider-level fallback.
 * All callers receive Gladia-compatible utterances so subtitle alignment and
 * auto editing do not need to care which provider produced the timestamps.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const https = require('https');
const { extractAudioFromVideo, splitAudioOnSilence, extractPromptVocabularyTerms } = require('./gladia');
const gladiaService = require('./gladia');
const settings = require('./settings');

let _subtitleUtilsModule = null;
function _getSubtitleUtils() {
    if (_subtitleUtilsModule) return _subtitleUtilsModule;
    try {
        _subtitleUtilsModule = require('./subtitleUtils');
        return _subtitleUtilsModule;
    } catch (_) {
        if (typeof __dirname === 'string' && __dirname) {
            try {
                _subtitleUtilsModule = require(path.join(__dirname, 'subtitleUtils'));
                return _subtitleUtilsModule;
            } catch (_) {}
        }
        const fallbackMap = {
            english: 'en', '英语': 'en',
            chinese: 'zh', '中文': 'zh',
            french: 'fr', '法语': 'fr',
            arabic: 'ar', '阿拉伯语': 'ar',
            ukrainian: 'uk', '乌克兰语': 'uk',
            myanmar: 'my', '缅甸语': 'my',
            vietnamese: 'vi', '越南语': 'vi',
            thai: 'th', '泰语': 'th',
            hindi: 'hi', '印地语': 'hi',
            khmer: 'km', '柬埔寨语': 'km', '高棉语': 'km',
            'haitian creole': 'ht', '海地语': 'ht', '海底语': 'ht', '海地克里奥尔语': 'ht',
        };
        return {
            LANGUAGES: {},
            resolveLanguageCode: (val) => {
                const raw = String(val || '').trim();
                const lower = raw.toLowerCase();
                if (!raw || lower === 'auto' || raw === '自动识别' || raw === '自动') return 'auto';
                return fallbackMap[lower] || fallbackMap[raw] || lower;
            },
            segmentMultilingualWords: (text) => String(text || '').trim().split(/\s+/).filter(Boolean),
            refineNoSpaceWordTimestamps: (words) => Array.isArray(words) ? words : [],
        };
    }
}

const PROVIDER_LABEL = { deepgram: 'Deepgram', groq: 'Groq', gladia: 'Gladia', local_whisper: '本地离线 Whisper' };

let _localFasterWhisperModule = null;
function _getLocalFasterWhisper() {
    if (_localFasterWhisperModule) return _localFasterWhisperModule;
    try {
        _localFasterWhisperModule = require('./localFasterWhisper');
        return _localFasterWhisperModule;
    } catch (_) {
        if (typeof __dirname === 'string' && __dirname) {
            try {
                _localFasterWhisperModule = require(path.join(__dirname, 'localFasterWhisper'));
                return _localFasterWhisperModule;
            } catch (_) {}
        }
        return null;
    }
}

// Whisper 官方原生支持的 99 个标准语言代码
const WHISPER_OFFICIAL_CODES = new Set([
    'en', 'zh', 'de', 'es', 'ru', 'ko', 'fr', 'ja', 'pt', 'tr', 'pl', 'ca', 'nl', 'ar', 'sv', 'it', 'id', 'hi', 'fi', 'vi',
    'he', 'uk', 'el', 'ms', 'cs', 'ro', 'da', 'hu', 'ta', 'no', 'th', 'ur', 'hr', 'bg', 'lt', 'la', 'mi', 'ml', 'cy', 'sk',
    'te', 'fa', 'lv', 'bn', 'sr', 'az', 'sl', 'kn', 'et', 'mk', 'br', 'eu', 'is', 'hy', 'ne', 'mn', 'bs', 'kk', 'sq', 'sw',
    'gl', 'mr', 'pa', 'si', 'km', 'sn', 'yo', 'so', 'af', 'oc', 'ka', 'be', 'tg', 'sd', 'gu', 'am', 'yi', 'lo', 'uz', 'fo',
    'ht', 'ps', 'tk', 'nn', 'mt', 'sa', 'lb', 'my', 'bo', 'tl', 'mg', 'as', 'tt', 'haw', 'ln', 'ha', 'ba', 'jw', 'su', 'yue',
]);

// 低资源 / 复杂拼写小语种：在 Groq 上优先调用 32 层完整解码器的 whisper-large-v3（若限流再无缝回退 turbo）
const LOW_RESOURCE_WHISPER_CODES = new Set([
    'ht', 'km', 'my', 'lo', 'si', 'am', 'bo', 'ne', 'ps', 'sd', 'as', 'ml', 'kn', 'te', 'ta', 'gu', 'pa', 'mr', 'bn', 'ur',
    'ka', 'hy', 'mg', 'sw', 'yo', 'ha', 'so', 'sn', 'ln', 'tl', 'jw', 'su', 'mn', 'kk', 'uz', 'tg', 'tk', 'az', 'be', 'sq',
    'mk', 'bs', 'mt', 'is', 'cy', 'eu', 'br', 'oc', 'fo', 'lb', 'yi', 'haw', 'mi', 'sa', 'la',
]);

// Deepgram 官方支持的语言集合（海地语 ht、高棉语 km、缅甸语 my、阿语 ar、老挝语 lo、孟加拉语 bn 等不在支持列表内，需智能跳过）
const DEEPGRAM_NOVA3_CODES = new Set([
    'en', 'es', 'fr', 'de', 'pt', 'it', 'nl', 'ja', 'ko', 'ru', 'hi', 'id', 'ms', 'tr', 'pl', 'sv', 'da', 'no', 'fi', 'vi',
    'uk', 'cs', 'ro', 'hu', 'el', 'bg', 'ca', 'sk', 'lt', 'lv', 'et',
]);
const DEEPGRAM_NOVA2_ONLY_CODES = new Set(['zh', 'th']);

function isDeepgramSupportedLanguage(iso) {
    if (!iso || iso === 'auto') return true;
    return DEEPGRAM_NOVA3_CODES.has(iso) || DEEPGRAM_NOVA2_ONLY_CODES.has(iso);
}

// Gladia 的并发槽按 Key 独占。auto-edit 可同时跑多个任务，每个任务又可
// 同时转录多个片段；只有在这里统一排队，才能避免每个任务各自开池后把同一个
// Key 打满。一个请求占用一个 Key，直到该媒体的上传、转录和轮询全部完成。
const activeGladiaKeys = new Set();
const gladiaWaiters = [];
let gladiaKeyCursor = 0;

function normalizeGladiaKeys(keys = []) {
    return [...new Set(keys.map(key => String(key || '').trim()).filter(Boolean))];
}

function chooseAvailableGladiaKey(keys) {
    if (!keys.length) return null;
    for (let offset = 0; offset < keys.length; offset++) {
        const index = (gladiaKeyCursor + offset) % keys.length;
        if (!activeGladiaKeys.has(keys[index])) {
            gladiaKeyCursor = (index + 1) % keys.length;
            return keys[index];
        }
    }
    return null;
}

function acquireGladiaKey(keys, signal, excludeKeys = null) {
    const candidates = normalizeGladiaKeys(keys).filter(k => !(excludeKeys && excludeKeys.has(k)));
    if (!candidates.length) return Promise.reject(new Error('Gladia 未配置可用 API Key'));
    const available = chooseAvailableGladiaKey(candidates);
    if (available) {
        activeGladiaKeys.add(available);
        return Promise.resolve({ key: available, release: () => releaseGladiaKey(available) });
    }
    return new Promise((resolve, reject) => {
        const waiter = { candidates, resolve, reject, signal, abort: null };
        waiter.abort = () => {
            const index = gladiaWaiters.indexOf(waiter);
            if (index >= 0) gladiaWaiters.splice(index, 1);
            reject(new Error('任务已停止'));
        };
        if (signal?.aborted) return waiter.abort();
        signal?.addEventListener?.('abort', waiter.abort, { once: true });
        gladiaWaiters.push(waiter);
    });
}

function releaseGladiaKey(key) {
    activeGladiaKeys.delete(key);
    for (let index = 0; index < gladiaWaiters.length; index++) {
        const waiter = gladiaWaiters[index];
        if (!waiter.candidates.includes(key)) continue;
        gladiaWaiters.splice(index, 1);
        waiter.signal?.removeEventListener?.('abort', waiter.abort);
        activeGladiaKeys.add(key);
        waiter.resolve({ key, release: () => releaseGladiaKey(key) });
        return;
    }
}

function request({ url, method = 'POST', headers = {}, body, timeout = 120000, signal }) {
    return new Promise((resolve, reject) => {
        const target = new URL(url);
        let settled = false;
        let timer;
        const done = (fn, value) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            signal?.removeEventListener?.('abort', abort);
            fn(value);
        };
        const req = https.request({ hostname: target.hostname, path: target.pathname + target.search, method, headers, timeout }, res => {
            const chunks = [];
            res.on('data', c => chunks.push(c));
            res.on('end', () => done(resolve, { status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
        });
        const abort = () => { req.destroy(); done(reject, new Error('任务已停止')); };
        if (signal?.aborted) return abort();
        signal?.addEventListener?.('abort', abort, { once: true });
        timer = setTimeout(() => { req.destroy(); done(reject, new Error('请求总超时（120 秒）')); }, timeout);
        req.on('timeout', () => { req.destroy(); done(reject, new Error('请求超时')); });
        req.on('error', error => {
            if (signal?.aborted) return done(reject, new Error('任务已停止'));
            const code = error?.code || '';
            const msg = error?.message || String(error || '');
            done(reject, new Error(formatTranscriptionError('network', 0, msg, { code })));
        });
        if (body) req.write(body);
        req.end();
    });
}

function parseRetryAfterMs(headers, rawMessage) {
    const retryHeader = headers && (headers['retry-after'] || headers['Retry-After']);
    if (retryHeader !== undefined && retryHeader !== null && String(retryHeader).trim() !== '') {
        const num = Number(retryHeader);
        if (Number.isFinite(num) && num >= 0) {
            return Math.min(60000, Math.max(500, Math.ceil(num * 1000) + 250));
        }
        const dateMs = Date.parse(String(retryHeader));
        if (Number.isFinite(dateMs)) {
            return Math.min(60000, Math.max(500, dateMs - Date.now() + 250));
        }
    }
    const text = String(rawMessage || '');
    const m = text.match(/try again in\s+(\d+(?:\.\d+)?)\s*(ms|s|sec|seconds|m|min|minutes)\b/i);
    if (m) {
        const val = parseFloat(m[1]);
        const unit = m[2].toLowerCase();
        const mult = unit === 'ms' ? 1 : (unit.startsWith('m') ? 60000 : 1000);
        if (Number.isFinite(val) && val >= 0) {
            return Math.min(60000, Math.max(500, Math.ceil(val * mult) + 300));
        }
    }
    return 0;
}

function formatRetryWaitText(retryAfterMs, rawMessage) {
    if (retryAfterMs >= 1000) {
        return `${Math.ceil(retryAfterMs / 1000)} 秒`;
    }
    const m = String(rawMessage || '').match(/try again in\s+(\d+(?:\.\d+)?\s*(?:ms|s|m))/i);
    return m ? m[1] : '';
}

function formatTranscriptionError(provider, status, rawMessage, extra = {}) {
    const label = PROVIDER_LABEL[provider] || (provider === 'network' ? '云端转录服务' : String(provider || '转录服务'));
    const msg = String(rawMessage || '').trim();
    const lower = msg.toLowerCase();
    const code = String(extra?.code || '').toUpperCase();
    const retryAfterMs = Number(extra?.retryAfterMs || 0) || parseRetryAfterMs(extra?.headers, msg);

    if (lower.includes('任务已停止') || lower === 'abort' || code === 'ABORT_ERR') {
        return '任务已停止';
    }
    if (code === 'ECONNRESET' || lower.includes('socket hang up') || lower.includes('econnreset')) {
        return `${label} 网络连接被中断，请检查网络或代理稳定性后重试`;
    }
    if (code === 'ETIMEDOUT' || code === 'ESOCKETTIMEDOUT' || lower.includes('etimedout') || lower.includes('timed out') || lower.includes('timeout')) {
        return `${label} 网络请求超时，请检查网络连接或稍后重试`;
    }
    if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || lower.includes('enotfound') || lower.includes('eai_again')) {
        return `${label} 无法解析服务器域名，请检查网络、DNS 或代理设置`;
    }
    if (code === 'ECONNREFUSED' || lower.includes('econnrefused')) {
        return `${label} 连接被拒绝，请检查代理软件或防火墙配置`;
    }
    if (code.includes('CERT') || lower.includes('certificate') || lower.includes('unable to verify')) {
        return `${label} SSL 证书校验失败，请检查本机系统时间或代理证书配置`;
    }

    if (status === 429 || lower.includes('rate limit') || lower.includes('too many requests') || lower.includes('requests per minute')) {
        const waitText = formatRetryWaitText(retryAfterMs, msg);
        const rpmMatch = msg.match(/Limit\s+(\d+)\s*,\s*Used\s+(\d+)/i);
        const rpmInfo = rpmMatch ? `（每分钟上限 ${rpmMatch[1]} 次）` : '';
        const waitHint = waitText ? `，接口建议 ${waitText} 后重试` : '';
        return `${label} 请求过于频繁（429 限流${rpmInfo}${waitHint}）：可降低并发数、添加多个 Key 轮询或切换备用服务商`;
    }
    if (status === 401 || lower.includes('invalid api key') || lower.includes('invalid_api_key') || lower.includes('unauthorized') || lower.includes('authentication failed')) {
        return `${label} API Key 无效或已失效（401 鉴权失败），请在设置中检查并重新填写 Key`;
    }
    if (status === 403 || lower.includes('forbidden') || lower.includes('permission denied') || lower.includes('access denied') || lower.includes('unsupported country') || lower.includes('region')) {
        return `${label} 接口拒绝访问（403 权限不足或当前网络地区受限），请检查账号权限或更换代理节点`;
    }
    if (status === 402 || lower.includes('insufficient') || lower.includes('quota') || lower.includes('credit') || lower.includes('billing') || lower.includes('balance') || lower.includes('payment required')) {
        return `${label} 账户额度或余额不足，请充值、更换 Key 或切换备用转录服务商`;
    }
    if (status === 413 || lower.includes('too large') || lower.includes('maximum content size') || lower.includes('payload')) {
        return `${label} 上传音频体积超出接口限制（413），请缩短单段时长或关闭高码率后再试`;
    }
    if (status === 400 || lower.includes('invalid audio') || lower.includes('could not process') || lower.includes('bad request')) {
        return `${label} 音频格式不被支持或数据异常（400），请检查原片音轨是否正常`;
    }
    if (status >= 500 || lower.includes('internal server error') || lower.includes('bad gateway') || lower.includes('service unavailable') || lower.includes('gateway timeout') || lower.includes('overloaded')) {
        return `${label} 服务器暂时繁忙或异常（HTTP ${status || '5xx'}），请稍后重试`;
    }

    if (/[\u4e00-\u9fff]/.test(msg) && !/[A-Za-z]{4,}/.test(msg)) {
        return `${label}: ${msg.slice(0, 200)}`;
    }
    return `${label} 转录请求失败${status ? `（HTTP ${status}）` : ''}，请检查网络、代理或 API Key 配置`;
}

function parseResponse(provider, response) {
    const text = response.body.toString('utf8');
    if (response.status < 200 || response.status >= 300) {
        let message = text;
        try {
            const parsed = JSON.parse(text);
            message = parsed.error?.message || parsed.err_msg || parsed.message || text;
        } catch { }
        const retryAfterMs = parseRetryAfterMs(response.headers, message);
        const err = new Error(formatTranscriptionError(provider, response.status, String(message).slice(0, 500), {
            headers: response.headers,
            retryAfterMs,
        }));
        err.status = response.status;
        if (retryAfterMs > 0) err.retryAfterMs = retryAfterMs;
        throw err;
    }
    try { return JSON.parse(text); } catch { throw new Error(`${PROVIDER_LABEL[provider] || provider} 返回了无效的 JSON 响应，请检查网络或代理设置`); }
}

function multipart(filePath, fields) {
    const boundary = `----VideoKit${crypto.randomUUID().replaceAll('-', '')}`;
    const chunks = [];
    for (const [name, value] of Object.entries(fields)) {
        chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
    }
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${path.basename(filePath)}"\r\nContent-Type: audio/wav\r\n\r\n`));
    chunks.push(fs.readFileSync(filePath));
    chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`));
    return { body: Buffer.concat(chunks), contentType: `multipart/form-data; boundary=${boundary}` };
}

function normalizeToIsoCode(language) {
    if (!language || language === 'auto') return '';
    const { resolveLanguageCode } = _getSubtitleUtils();
    const resolved = resolveLanguageCode(language);
    if (!resolved || resolved === 'auto') return '';
    return resolved.toLowerCase();
}

function formatTimeWithMs(timestamp) {
    const d = new Date(timestamp || Date.now());
    const pad = (n, len = 2) => String(n).padStart(len, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

function getRecordsFilePath() {
    return path.join(settings.getSecureTmpDir('videokit_log'), 'transcription_records.json');
}

let transcriptionRecords = null;

function loadTranscriptionRecords() {
    try {
        const file = getRecordsFilePath();
        if (fs.existsSync(file)) {
            const data = JSON.parse(fs.readFileSync(file, 'utf8'));
            if (Array.isArray(data)) return data;
        }
    } catch (_) { }
    return [];
}

function getTranscriptionRecords() {
    if (!transcriptionRecords) {
        transcriptionRecords = loadTranscriptionRecords();
    }
    return transcriptionRecords;
}

function saveTranscriptionRecords() {
    try {
        const file = getRecordsFilePath();
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, JSON.stringify((transcriptionRecords || []).slice(0, 500), null, 2), 'utf8');
    } catch (_) { }
}

function addTranscriptionRecord(record) {
    const list = getTranscriptionRecords();
    list.unshift(record);
    if (list.length > 500) list.length = 500;
    saveTranscriptionRecords();
}

function updateTranscriptionRecord(id, updates) {
    const list = getTranscriptionRecords();
    const item = list.find(r => r.id === id);
    if (item) {
        Object.assign(item, updates);
        saveTranscriptionRecords();
    }
}

function clearTranscriptionRecords() {
    transcriptionRecords = [];
    try {
        const file = getRecordsFilePath();
        if (fs.existsSync(file)) fs.unlinkSync(file);
    } catch (_) { }
}

async function transcribeSegment(provider, filePath, key, language, signal, meta = {}) {
    const iso = normalizeToIsoCode(language);
    const recordId = crypto.randomUUID();
    const startTime = Date.now();
    const sendTimeStr = formatTimeWithMs(startTime);
    let fileSizeStr = '';
    try {
        const sz = fs.statSync(filePath).size;
        fileSizeStr = (sz / 1024).toFixed(1) + ' KB';
    } catch (_) { }

    const maskKey = (k) => {
        const s = String(k || '');
        return s.length > 8 ? `${s.slice(0, 4)}••••${s.slice(-4)}` : '••••••••';
    };

    const promptHint = String(meta.promptHint || '').trim().slice(0, 600);
    const musicMode = !!meta.musicMode;
    const isLowResourceLang = Boolean(iso && LOW_RESOURCE_WHISPER_CODES.has(iso));
    const preferFullWhisperV3 = provider === 'groq' && meta.useTurboOnly !== true;
    const deepgramModel = DEEPGRAM_NOVA2_ONLY_CODES.has(iso) ? 'nova-2' : 'nova-3';
    const localWhisperModel = String(meta.localWhisperModel || 'auto').trim() || 'auto';
    const baseModelName = provider === 'local_whisper'
        ? `faster-whisper (${localWhisperModel})`
        : (provider === 'deepgram'
            ? deepgramModel
            : (provider === 'groq' ? (preferFullWhisperV3 ? 'whisper-large-v3' : 'whisper-large-v3-turbo') : 'whisper'));
    const modelName = (provider === 'groq' && (musicMode || promptHint || isLowResourceLang || preferFullWhisperV3))
        ? `${baseModelName} (${[musicMode ? 'MV歌唱增强' : '高精度v3', isLowResourceLang ? '小语种增强' : '', promptHint ? '词汇引导' : ''].filter(Boolean).join('·')})`
        : baseModelName;

    const record = {
        id: recordId,
        mediaName: meta.mediaName || path.basename(meta.mediaPath || filePath),
        segmentIndex: (meta.segmentIndex !== undefined ? meta.segmentIndex + 1 : 1),
        totalSegments: meta.totalSegments || 1,
        provider,
        providerLabel: PROVIDER_LABEL[provider] || provider,
        model: modelName,
        language: iso || language || 'auto',
        fileSize: fileSizeStr,
        keyPreview: provider === 'local_whisper' ? '本地免Key' : maskKey(key),
        sendTime: sendTimeStr,
        status: 'sending',
        durationMs: null,
        durationSec: null,
        finishTime: null,
        textPreview: '',
        wordsCount: 0,
        error: null,
    };
    addTranscriptionRecord(record);

    console.log(`[云端转录] 🚀 [${record.providerLabel}] 发送切片 [${record.mediaName}] (${record.segmentIndex}/${record.totalSegments}) 模型: ${modelName} 大小: ${record.fileSize} 时间: ${record.sendTime}`);

    try {
        let result;
        if (provider === 'local_whisper') {
            const localSvc = _getLocalFasterWhisper();
            if (!localSvc) throw new Error('未能加载本地离线 Whisper 服务模块');
            const { segmentMultilingualWords, refineNoSpaceWordTimestamps } = _getSubtitleUtils();
            const whisperIso = (iso && WHISPER_OFFICIAL_CODES.has(iso)) ? iso : '';
            const localRes = await localSvc.transcribeWithLocalFasterWhisper(filePath, {
                model: localWhisperModel,
                language: whisperIso || '',
                promptHint,
                signal,
            });
            let rawWords = Array.isArray(localRes.words) ? localRes.words : [];
            if (!rawWords.length && Array.isArray(localRes.segments)) {
                for (const seg of localRes.segments) {
                    if (Array.isArray(seg.words) && seg.words.length) {
                        rawWords.push(...seg.words);
                    } else if (seg.text && String(seg.text).trim()) {
                        const segStart = Number(seg.start || 0);
                        const segEnd = Math.max(segStart + 0.4, Number(seg.end || segStart + 1));
                        const tokens = segmentMultilingualWords(String(seg.text).trim(), iso || language);
                        const step = (segEnd - segStart) / Math.max(1, tokens.length);
                        tokens.forEach((w, idx) => {
                            rawWords.push({ word: w, start: segStart + step * idx, end: segStart + step * (idx + 1) });
                        });
                    }
                }
            }
            rawWords = refineNoSpaceWordTimestamps(rawWords, iso || language);
            if (localRes.device_used) {
                updateTranscriptionRecord(recordId, {
                    model: `faster-whisper ${localRes.model || localWhisperModel} (${localRes.device_used}/${localRes.compute_used || 'auto'})`,
                });
            }
            result = { text: localRes.text || '', words: rawWords };
        } else if (provider === 'groq') {
            const { segmentMultilingualWords, refineNoSpaceWordTimestamps } = _getSubtitleUtils();
            const whisperIso = (iso && WHISPER_OFFICIAL_CODES.has(iso)) ? iso : '';
            const runGroqWithModel = async (groqModel) => {
                const form = multipart(filePath, {
                    // 默认全面优先调用完整 32 层高精度解码器 whisper-large-v3 + temperature=0 防幻觉；
                    // 仅在满血模型限流或临时不可用时平滑回退 whisper-large-v3-turbo。
                    model: groqModel,
                    response_format: 'verbose_json',
                    temperature: '0',
                    'timestamp_granularities[]': 'word',
                    ...(whisperIso ? { language: whisperIso } : {}),
                    ...(promptHint ? { prompt: promptHint } : {}),
                });
                return parseResponse('groq', await request({
                    url: 'https://api.groq.com/openai/v1/audio/transcriptions',
                    headers: { Authorization: `Bearer ${key}`, 'Content-Type': form.contentType, 'Content-Length': form.body.length }, body: form.body, signal,
                }));
            };
            let data;
            if (preferFullWhisperV3) {
                try {
                    data = await runGroqWithModel('whisper-large-v3');
                } catch (v3Err) {
                    if (signal?.aborted) throw v3Err;
                    console.warn(`[云端转录] Groq whisper-large-v3 不可用或受限 (${v3Err.message})，平滑回退 whisper-large-v3-turbo`);
                    data = await runGroqWithModel('whisper-large-v3-turbo');
                }
            } else {
                data = await runGroqWithModel('whisper-large-v3-turbo');
            }
            let rawWords = Array.isArray(data.words) ? data.words : [];
            if (!rawWords.length && Array.isArray(data.segments)) {
                for (const seg of data.segments) {
                    if (Array.isArray(seg.words) && seg.words.length) {
                        rawWords.push(...seg.words);
                    } else if (seg.text && String(seg.text).trim()) {
                        const segStart = Number(seg.start || 0);
                        const segEnd = Math.max(segStart + 0.4, Number(seg.end || segStart + 1));
                        const cleanSeg = String(seg.text).trim();
                        const tokens = segmentMultilingualWords(cleanSeg, iso || language);
                        const step = (segEnd - segStart) / Math.max(1, tokens.length);
                        tokens.forEach((w, idx) => {
                            rawWords.push({ word: w, start: segStart + step * idx, end: segStart + step * (idx + 1) });
                        });
                    }
                }
            }
            rawWords = refineNoSpaceWordTimestamps(rawWords, iso || language);
            result = { text: data.text || '', words: rawWords };
        } else {
            if (iso && !isDeepgramSupportedLanguage(iso)) {
                throw new Error(`Deepgram 暂不支持语种「${language || iso}」，请自动切换至 Groq Whisper 或 Gladia`);
            }
            const body = fs.readFileSync(filePath);
            const dgKeyterms = typeof extractPromptVocabularyTerms === 'function'
                ? extractPromptVocabularyTerms(promptHint, 25)
                : [];
            const runDeepgram = async (includeKeyterms) => {
                const query = new URLSearchParams({
                    model: deepgramModel,
                    ...(iso ? { language: iso } : { detect_language: 'true' }),
                    smart_format: 'true',
                    punctuate: 'true',
                });
                if (includeKeyterms && dgKeyterms.length > 0) {
                    if (deepgramModel === 'nova-3') {
                        for (const term of dgKeyterms) query.append('keyterm', term);
                    } else {
                        for (const term of dgKeyterms) query.append('keywords', `${term}:1.5`);
                    }
                }
                return parseResponse('deepgram', await request({
                    url: `https://api.deepgram.com/v1/listen?${query.toString()}`,
                    headers: { Authorization: `Token ${key}`, 'Content-Type': 'audio/wav', 'Content-Length': body.length }, body, signal,
                }));
            };
            let data;
            if (dgKeyterms.length > 0) {
                try {
                    data = await runDeepgram(true);
                } catch (dgErr) {
                    if (signal?.aborted || isRateLimitError(dgErr) || Number(dgErr?.status) === 401 || Number(dgErr?.status) === 403) {
                        throw dgErr;
                    }
                    console.warn(`[云端转录] Deepgram 热词参数在该语种下不受支持 (${dgErr.message})，自动回退标准识别`);
                    data = await runDeepgram(false);
                }
            } else {
                data = await runDeepgram(false);
            }
            const alternative = data.results?.channels?.[0]?.alternatives?.[0] || {};
            const { refineNoSpaceWordTimestamps } = _getSubtitleUtils();
            const dgWords = refineNoSpaceWordTimestamps(Array.isArray(alternative.words) ? alternative.words : [], iso || language);
            result = { text: alternative.transcript || '', words: dgWords };
        }

        const durationMs = Date.now() - startTime;
        const durationSec = (durationMs / 1000).toFixed(2) + 's';
        const finishTime = formatTimeWithMs(Date.now());
        const textPreview = (result.text || '').trim().slice(0, 80);
        const wordsCount = Array.isArray(result.words) ? result.words.length : 0;

        updateTranscriptionRecord(recordId, {
            status: 'success',
            durationMs,
            durationSec,
            finishTime,
            textPreview,
            wordsCount,
        });

        console.log(`[云端转录] ⚡ [${record.providerLabel}] 完成切片 [${record.mediaName}] (${record.segmentIndex}/${record.totalSegments}) 耗时: ${durationSec} 识别字数: ${wordsCount} 文字: "${textPreview}"`);

        return result;
    } catch (error) {
        const durationMs = Date.now() - startTime;
        const durationSec = (durationMs / 1000).toFixed(2) + 's';
        const finishTime = formatTimeWithMs(Date.now());

        updateTranscriptionRecord(recordId, {
            status: 'failed',
            durationMs,
            durationSec,
            finishTime,
            error: error.message,
        });

        console.warn(`[云端转录] ❌ [${record.providerLabel}] 切片失败 [${record.mediaName}] (${record.segmentIndex}/${record.totalSegments}) 耗时: ${durationSec} 错误: ${error.message}`);
        throw error;
    }
}

const GROQ_RPM_SAFE_LIMIT = 18;
const GROQ_RPM_WINDOW_MS = 60000;
const _groqKeyHistory = new Map();
const _groqKeyCooldownUntil = new Map();

function _keyFingerprint(key) {
    return crypto.createHash('sha256').update(String(key || '')).digest('hex').slice(0, 16);
}

function _pruneGroqHistory(keyId, now = Date.now()) {
    const arr = _groqKeyHistory.get(keyId);
    if (!arr || !arr.length) return [];
    const cutoff = now - GROQ_RPM_WINDOW_MS;
    let firstValid = 0;
    while (firstValid < arr.length && arr[firstValid] <= cutoff) firstValid++;
    if (firstValid > 0) arr.splice(0, firstValid);
    return arr;
}

function _getGroqKeyWaitMs(key, now = Date.now()) {
    const keyId = _keyFingerprint(key);
    const cooldownUntil = _groqKeyCooldownUntil.get(keyId) || 0;
    const cooldownWait = Math.max(0, cooldownUntil - now);
    const history = _pruneGroqHistory(keyId, now);
    let rpmWait = 0;
    if (history.length >= GROQ_RPM_SAFE_LIMIT) {
        rpmWait = Math.max(0, (history[0] + GROQ_RPM_WINDOW_MS + 150) - now);
    }
    return Math.max(cooldownWait, rpmWait);
}

function _recordGroqRequest(key, now = Date.now()) {
    const keyId = _keyFingerprint(key);
    const history = _pruneGroqHistory(keyId, now);
    history.push(now);
    _groqKeyHistory.set(keyId, history);
}

function _markGroqCooldown(key, waitMs) {
    const keyId = _keyFingerprint(key);
    const until = Date.now() + Math.max(500, Math.min(60000, Number(waitMs) || 3500));
    _groqKeyCooldownUntil.set(keyId, Math.max(_groqKeyCooldownUntil.get(keyId) || 0, until));
}

function sleepWithSignal(ms, signal) {
    const duration = Math.max(0, Number(ms) || 0);
    if (!duration) return Promise.resolve();
    if (signal?.aborted) return Promise.reject(new Error('任务已停止'));
    return new Promise((resolve, reject) => {
        let settled = false;
        const finish = (fn, val) => {
            if (settled) return;
            settled = true;
            signal?.removeEventListener?.('abort', onAbort);
            fn(val);
        };
        const timer = setTimeout(() => finish(resolve), duration);
        const onAbort = () => {
            clearTimeout(timer);
            finish(reject, new Error('任务已停止'));
        };
        signal?.addEventListener?.('abort', onAbort, { once: true });
    });
}

function isRateLimitError(error) {
    if (!error) return false;
    if (error.status === 429) return true;
    const msg = String(error.message || error || '').toLowerCase();
    return msg.includes('429') || msg.includes('限流') || msg.includes('rate limit') || msg.includes('too many requests');
}

function isTransientTranscriptionError(error) {
    if (!error) return false;
    if (isRateLimitError(error)) return true;
    const status = Number(error.status);
    if (status === 408 || status >= 500) return true;
    const msg = String(error.message || error || '').toLowerCase();
    return msg.includes('超时')
        || msg.includes('中断')
        || msg.includes('繁忙')
        || msg.includes('并发')
        || msg.includes('无效的 json')
        || msg.includes('未返回逐词时间码')
        || msg.includes('空转录')
        || msg.includes('空响应')
        || msg.includes('econnreset')
        || msg.includes('econnrefused')
        || msg.includes('enotfound')
        || msg.includes('eai_again')
        || msg.includes('epipe')
        || msg.includes('etimedout')
        || msg.includes('socket hang up')
        || msg.includes('fetch failed')
        || msg.includes('overloaded')
        || msg.includes('unavailable')
        || /\b(?:408|500|502|503|504|520|522|524)\b/.test(msg);
}

function isPermanentTranscriptionConfigError(error) {
    const msg = String(error?.message || error || '').toLowerCase();
    return msg.includes('未配置 key')
        || msg.includes('未配置可用')
        || msg.includes('401')
        || msg.includes('403')
        || msg.includes('402')
        || msg.includes('鉴权失败')
        || msg.includes('额度或余额不足')
        || msg.includes('余额不足')
        || msg.includes('暂不支持');
}

async function transcribeProvider(mediaPath, provider, keys, language, jsonPath, txtPath, minMinutes = 5, onProgress, signal, options = {}) {
    if (signal?.aborted) throw new Error('任务已停止');
    if (!keys?.length) throw new Error(`${PROVIDER_LABEL[provider]} 未配置 API Key`);
    if (provider === 'gladia') {
        // 不让同一 Gladia Key 同时处理两个媒体；且当池中某把 Key 401/403/402/429 失效或限流时，
        // 释放该槽并自动轮换尝试池中剩余未试过的其他 Key，避免第一把过期 Key 直接阻断整段转录。
        const maskKey = (k) => {
            const s = String(k || '');
            if (s.length <= 8) return '••••••••';
            return `${s.slice(0, 4)}••••${s.slice(-4)}`;
        };
        const allGladiaKeys = normalizeGladiaKeys(keys);
        const sleepFn = options?._waitFn || sleepWithSignal;
        const maxGladiaRounds = Number.isFinite(Number(options?.maxGladiaRounds)) ? Number(options.maxGladiaRounds) : 2;
        const gladiaRunner = options?._gladiaRunner
            || ((mPath, kList, lang, jPath, tPath, minM, prog, sig, opts) =>
                gladiaService.transcribeAudioFull(mPath, kList, lang, jPath, tPath, minM, prog, sig, opts));

        let roundErrors = [];
        for (let gladiaRound = 1; gladiaRound <= maxGladiaRounds; gladiaRound++) {
            const triedKeys = new Set();
            const keyAttemptErrors = [];
            let sawRetryableGladiaFailure = false;

            while (triedKeys.size < allGladiaKeys.length) {
                if (signal?.aborted) throw new Error('任务已停止');
                const slot = await acquireGladiaKey(allGladiaKeys, signal, triedKeys);
                triedKeys.add(slot.key);
                const recordId = crypto.randomUUID();
                const startTime = Date.now();
                const record = {
                    id: recordId,
                    mediaName: path.basename(mediaPath),
                    segmentIndex: 1,
                    totalSegments: 1,
                    provider: 'gladia',
                    providerLabel: 'Gladia',
                    model: options?.musicMode ? 'whisper (MV歌唱增强)' : 'whisper',
                    language: language || 'auto',
                    fileSize: '',
                    keyPreview: maskKey(slot.key),
                    sendTime: formatTimeWithMs(startTime),
                    status: 'sending',
                    durationMs: null,
                    durationSec: null,
                    finishTime: null,
                    textPreview: '',
                    wordsCount: 0,
                    error: null,
                };
                addTranscriptionRecord(record);
                console.log(`[云端转录] 🚀 [Gladia] 发送请求 [${record.mediaName}] (Key ${triedKeys.size}/${allGladiaKeys.length}, 轮次 ${gladiaRound}/${maxGladiaRounds}) 时间: ${record.sendTime}`);
                try {
                    const result = await gladiaRunner(mediaPath, [slot.key], language, jsonPath, txtPath, minMinutes, onProgress, signal, options);
                    const durationMs = Date.now() - startTime;
                    const durationSec = (durationMs / 1000).toFixed(2) + 's';
                    const finishTime = formatTimeWithMs(Date.now());
                    const textPreview = (result.fullText || '').trim().slice(0, 80);
                    const wordsCount = Array.isArray(result.wordTimeInfo) ? result.wordTimeInfo.reduce((acc, u) => acc + (u.words?.length || 0), 0) : 0;
                    updateTranscriptionRecord(recordId, {
                        status: 'success',
                        durationMs,
                        durationSec,
                        finishTime,
                        textPreview,
                        wordsCount,
                    });
                    console.log(`[云端转录] ⚡ [Gladia] 完成转录 [${record.mediaName}] 耗时: ${durationSec} 字数: ${wordsCount}`);
                    return { ...result, provider };
                } catch (err) {
                    if (signal?.aborted || String(err?.message || '') === '任务已停止') throw err;
                    const durationMs = Date.now() - startTime;
                    const durationSec = (durationMs / 1000).toFixed(2) + 's';
                    const finishTime = formatTimeWithMs(Date.now());
                    updateTranscriptionRecord(recordId, {
                        status: 'failed',
                        durationMs,
                        durationSec,
                        finishTime,
                        error: err.message,
                    });
                    console.warn(`[云端转录] ❌ [Gladia] 转录失败 [${record.mediaName}] (Key ${triedKeys.size}/${allGladiaKeys.length}) 耗时: ${durationSec} 错误: ${err.message}`);
                    keyAttemptErrors.push(`Key #${triedKeys.size} (${maskKey(slot.key)}): ${err.message}`);
                    const classified = typeof gladiaService.classifyGladiaError === 'function'
                        ? gladiaService.classifyGladiaError(err.message)
                        : { type: 'other' };
                    if (['concurrency', 'rate_limit', 'service', 'timeout', 'network'].includes(classified.type) || isTransientTranscriptionError(err)) {
                        sawRetryableGladiaFailure = true;
                    }
                    const canRotate = triedKeys.size < allGladiaKeys.length
                        && ['auth', 'quota', 'concurrency', 'rate_limit', 'service', 'timeout', 'network'].includes(classified.type);
                    if (!canRotate) {
                        break;
                    }
                    console.log(`[云端转录] 🔄 [Gladia] 当前 Key 不可用 (${classified.type})，自动轮换下一把 Gladia Key (${triedKeys.size + 1}/${allGladiaKeys.length})...`);
                    onProgress?.(`🔄 Gladia Key #${triedKeys.size} 不可用，自动切换下一把 Key 重试...`);
                } finally {
                    slot.release();
                }
            }

            roundErrors = keyAttemptErrors;
            if (!sawRetryableGladiaFailure || gladiaRound >= maxGladiaRounds) {
                throw keyAttemptErrors.length > 1
                    ? new Error(`Gladia 全部 ${triedKeys.size} 把 Key 均失败：\n${keyAttemptErrors.join('\n')}`)
                    : new Error(keyAttemptErrors[0] || 'Gladia 转录失败');
            }
            const cooldownMs = 2000 + Math.floor(Math.random() * 800);
            console.log(`[云端转录] ⏳ [Gladia] 本轮受限流/网络/并发影响，释放并发槽并冷却 ${(cooldownMs / 1000).toFixed(1)} 秒后自动发起第 ${gladiaRound + 1}/${maxGladiaRounds} 轮重连...`);
            onProgress?.(`⏳ Gladia 临时繁忙，冷却 ${Math.ceil(cooldownMs / 1000)} 秒后自动重连 (${gladiaRound + 1}/${maxGladiaRounds})...`);
            await sleepFn(cooldownMs, signal);
        }
        throw new Error(`Gladia 全部 ${allGladiaKeys.length} 把 Key 均失败：\n${roundErrors.join('\n')}`);
    }
    const tmpDir = path.join(settings.getSecureTmpDir(), `transcription_${provider}_${crypto.randomUUID()}`);
    try {
        const segRunner = options?._transcribeSegmentFn || transcribeSegment;
        const sleepFn = options?._waitFn || sleepWithSignal;
        onProgress?.(`🎙️ [${PROVIDER_LABEL[provider]}] ${options?.musicMode ? '正在提取并提纯音乐人声...' : '正在提取音频...'}`);
        const audioPath = options?._audioSegments
            ? null
            : await extractAudioFromVideo(mediaPath, tmpDir, 'wav', signal, options);
        // Groq's standard upload limit is 25 MB.  32 kHz mono WAV is roughly
        // 3.8 MB/minute, so cap chunks at the caller's five-minute default.
        const effectiveMinMinutes = options?.musicMode ? Math.max(6, Number(minMinutes) || 5) : minMinutes;
        const segments = options?._audioSegments
            || await splitAudioOnSilence(audioPath, tmpDir, effectiveMinMinutes, Math.max(1, effectiveMinMinutes), 'wav');
        const utterances = [], texts = [];
        let offset = 0;
        const effectiveKeys = provider === 'local_whisper' ? ['local'] : keys;
        const maxRateLimitRounds = provider === 'local_whisper' ? 0 : 3;
        const maxTransientRounds = provider === 'local_whisper' ? 1 : 3;
        for (let index = 0; index < segments.length; index++) {
            if (signal?.aborted) throw new Error('任务已停止');
            onProgress?.(`🎙️ [${PROVIDER_LABEL[provider]}] 转录进度 ${index + 1}/${segments.length}`);
            let result, words, lastError;
            for (let round = 0; round <= Math.max(maxRateLimitRounds, maxTransientRounds); round++) {
                let sawRateLimit = false;
                let sawTransient = false;
                let shortestWaitMs = 0;
                // 优先选择当前无需等待或等待最短的 Key（仅 Groq 启用 RPM 平滑节流）
                const rotated = effectiveKeys.map((key, idx) => ({ key, order: (idx + index) % effectiveKeys.length }));
                if (provider === 'groq') {
                    const now = Date.now();
                    rotated.sort((a, b) => _getGroqKeyWaitMs(a.key, now) - _getGroqKeyWaitMs(b.key, now) || a.order - b.order);
                } else {
                    rotated.sort((a, b) => a.order - b.order);
                }

                for (const { key } of rotated) {
                    if (signal?.aborted) throw new Error('任务已停止');
                    if (provider === 'groq' && !options?._disableRateLimiter) {
                        const waitMs = _getGroqKeyWaitMs(key);
                        if (waitMs > 0) {
                            onProgress?.(`⏳ [Groq Whisper] 请求接近每分钟上限，自动平滑等待 ${Math.ceil(waitMs / 1000)} 秒...`);
                            await sleepFn(waitMs, signal);
                        }
                        _recordGroqRequest(key);
                    }
                    try {
                        const segRes = await segRunner(provider, segments[index].path, key, language, signal, {
                            mediaPath,
                            mediaName: path.basename(mediaPath),
                            segmentIndex: index,
                            totalSegments: segments.length,
                            promptHint: options?.promptHint || '',
                            musicMode: !!options?.musicMode,
                            localWhisperModel: options?.localWhisperModel || 'auto',
                        });
                        let candidateWords = (Array.isArray(segRes?.words) ? segRes.words : []).map(rawWord => {
                            const word = String(rawWord.punctuated_word || rawWord.word || '').trim();
                            return {
                                word,
                                start: Number(rawWord.start || 0) + offset,
                                end: Number(rawWord.end || 0) + offset,
                                confidence: Number(rawWord.confidence ?? 0),
                            };
                        }).filter(word => word.word);
                        if (segRes?.text?.trim() && !candidateWords.length) {
                            const { segmentMultilingualWords } = _getSubtitleUtils();
                            const cleanSegText = String(segRes.text).trim();
                            const tokens = segmentMultilingualWords(cleanSegText, language);
                            const segDur = Math.max(0.4, Number(segments[index].duration) || tokens.length * 0.25);
                            const step = segDur / Math.max(1, tokens.length);
                            candidateWords = tokens.map((w, wIdx) => ({
                                word: w,
                                start: offset + step * wIdx,
                                end: offset + step * (wIdx + 1),
                                confidence: 0,
                            }));
                        }
                        if (!segRes?.text?.trim() || !candidateWords.length) {
                            const hint = provider === 'deepgram'
                                ? '（Deepgram 强降噪容易过滤音乐伴奏人声，唱歌MV建议切换为「🎸 音乐MV专享」或「🎵 Groq Whisper」模型）'
                                : '';
                            throw new Error(`${PROVIDER_LABEL[provider]} 未返回逐词时间码${hint}`);
                        }
                        result = segRes;
                        words = candidateWords;
                        break;
                    } catch (error) {
                        lastError = error;
                        if (signal?.aborted || String(error?.message || '') === '任务已停止') throw error;
                        if (isRateLimitError(error)) {
                            sawRateLimit = true;
                            const waitMs = Number(error.retryAfterMs) || 3500;
                            if (provider === 'groq' && !options?._disableRateLimiter) {
                                _markGroqCooldown(key, waitMs);
                            }
                            shortestWaitMs = shortestWaitMs ? Math.min(shortestWaitMs, waitMs) : waitMs;
                        } else if (isTransientTranscriptionError(error)) {
                            sawTransient = true;
                            const jitter = Math.floor(Math.random() * 400);
                            const transientBackoff = Math.min(8000, 1200 * (round + 1) + jitter);
                            shortestWaitMs = shortestWaitMs ? Math.min(shortestWaitMs, transientBackoff) : transientBackoff;
                        }
                    }
                }
                if (result && words) break;
                const canRetry = (sawRateLimit && round < maxRateLimitRounds) || (sawTransient && round < maxTransientRounds);
                if (!canRetry) break;
                const maxAllowed = sawRateLimit ? maxRateLimitRounds : maxTransientRounds;
                const backoffMs = sawRateLimit
                    ? Math.min(60000, Math.max(1000, shortestWaitMs || (3000 * (round + 1))))
                    : Math.min(8000, Math.max(1000, shortestWaitMs || (1200 * (round + 1))));
                onProgress?.(`⏳ [${PROVIDER_LABEL[provider]}] ${sawRateLimit ? '触发限流' : '临时网络波动/空响应'}，等待 ${Math.ceil(backoffMs / 1000)} 秒后重试 (${round + 1}/${maxAllowed})...`);
                await sleepFn(backoffMs, signal);
            }
            if (!result || !words) throw lastError || new Error(`${PROVIDER_LABEL[provider]} 未返回结果`);
            utterances.push({ text: result.text, audio_start: offset, audio_end: offset + segments[index].duration, words });
            texts.push(result.text);
            offset += segments[index].duration;
        }
        const fullText = texts.join(' ');
        if (jsonPath) { fs.mkdirSync(path.dirname(jsonPath), { recursive: true }); fs.writeFileSync(jsonPath, JSON.stringify(utterances, null, 2)); }
        if (txtPath) { fs.mkdirSync(path.dirname(txtPath), { recursive: true }); fs.writeFileSync(txtPath, fullText); }
        return { wordTimeInfo: utterances, fullText, provider };
    } finally { try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { } }
}

function resolveProviderOrderForLanguage(baseOrder, language) {
    const iso = normalizeToIsoCode(language);
    if (!iso || isDeepgramSupportedLanguage(iso)) return baseOrder;
    // Deepgram 不支持该小语种（如海地语 ht、柬埔寨高棉语 km、缅甸语 my、阿拉伯语 ar 等）：
    // 自动将支持 100+ 语种的 Groq Whisper 与 Gladia 提前，Deepgram 排到最后以给出明确错误指引。
    const whisperCapable = baseOrder.filter(p => p !== 'deepgram');
    const rest = baseOrder.filter(p => p === 'deepgram');
    return [...whisperCapable, ...rest];
}

async function transcribeWithFallback(mediaPath, config, language, jsonPath, txtPath, minMinutes = 5, onProgress, signal, options = {}) {
    const validProviders = ['deepgram', 'groq', 'gladia', 'local_whisper'];
    const rawOrder = [...new Set([
        config?.primary,
        config?.fallback,
        config?.rescue,
        ...(Array.isArray(config?.extraFallbacks) ? config.extraFallbacks : []),
    ].filter(p => validProviders.includes(p)))];
    const autoLocalFallback = config?.localWhisper?.autoFallback !== false;
    const localInstalled = Boolean(
        options?._forceLocalWhisperInstalled
        || _getLocalFasterWhisper()?.isLocalWhisperInstalledSync?.()
    );
    if (autoLocalFallback && localInstalled && !rawOrder.includes('local_whisper')) {
        rawOrder.push('local_whisper');
    }
    if (!rawOrder.length) throw new Error('请在设置中配置至少一个转录服务 API Key，或一键启用免 Key 本地离线 Whisper');
    const order = resolveProviderOrderForLanguage(rawOrder, language);
    const iso = normalizeToIsoCode(language);
    const effectiveOptions = {
        musicMode: !!(options?.musicMode ?? config?.musicMode),
        promptHint: String(options?.promptHint ?? config?.promptHint ?? '').trim(),
        localWhisperModel: String(options?.localWhisperModel || config?.localWhisper?.model || 'auto'),
        ...(options?._audioSegments ? { _audioSegments: options._audioSegments } : {}),
        ...(options?._transcribeSegmentFn ? { _transcribeSegmentFn: options._transcribeSegmentFn } : {}),
        ...(options?._gladiaRunner ? { _gladiaRunner: options._gladiaRunner } : {}),
        ...(options?._waitFn ? { _waitFn: options._waitFn } : {}),
    };
    const sleepFn = options?._waitFn || sleepWithSignal;
    const maxFallbackPasses = Math.max(1, Number.isFinite(Number(options?.maxFallbackPasses)) ? Number(options.maxFallbackPasses) : 2);
    let lastPassErrors = [];
    for (let pass = 1; pass <= maxFallbackPasses; pass++) {
        const errors = [];
        let attemptedProvider = false;
        let sawRetryableFailure = false;
        for (const provider of order) {
            const isLocal = provider === 'local_whisper';
            const keys = isLocal ? ['local'] : (config?.providers?.[provider]?.keys || []);
            if (!isLocal && !keys.length) { errors.push(`${PROVIDER_LABEL[provider]}：未配置 Key`); continue; }
            if (provider === 'deepgram' && iso && !isDeepgramSupportedLanguage(iso)) {
                const { LANGUAGES } = _getSubtitleUtils();
                const langTitle = LANGUAGES[iso]?.label || LANGUAGES[iso]?.name || language || iso;
                const msg = `Deepgram 官方暂不支持「${langTitle} (${iso})」识别，建议在设置中填写 Groq 或 Gladia API Key（原生支持 100+ 大小语种）`;
                errors.push(`Deepgram：${msg}`);
                continue;
            }
            attemptedProvider = true;
            try {
                console.log(`[云端转录] 🎙️ 正在调用 ${PROVIDER_LABEL[provider]}${effectiveOptions.musicMode ? ' [音乐MV增强]' : ''} (语种: ${iso || 'auto'}, 轮次: ${pass}/${maxFallbackPasses})...`);
                onProgress?.(`🎙️ 正在通过 ${PROVIDER_LABEL[provider]}${effectiveOptions.musicMode ? ' (音乐MV增强)' : ''} 识别语音 (${iso || '自动检测'})...`);
                const res = await transcribeProvider(mediaPath, provider, keys, language, jsonPath, txtPath, minMinutes, onProgress, signal, effectiveOptions);
                console.log(`[云端转录] ✅ ${PROVIDER_LABEL[provider]} 转录成功`);
                return res;
            }
            catch (error) {
                if (signal?.aborted || String(error?.message || '') === '任务已停止') throw error;
                if (!isPermanentTranscriptionConfigError(error) || isTransientTranscriptionError(error)) {
                    sawRetryableFailure = true;
                }
                console.warn(`[云端转录] ⚠️ ${PROVIDER_LABEL[provider]} 失败: ${error.message}，正在切换备用服务`);
                errors.push(`${PROVIDER_LABEL[provider]}：${error.message}`);
                onProgress?.(`${PROVIDER_LABEL[provider]} 不可用，正在切换备用服务`);
            }
        }
        lastPassErrors = errors;
        if (!attemptedProvider || !sawRetryableFailure || pass >= maxFallbackPasses) {
            break;
        }
        const passCooldownMs = 2000;
        console.warn(`[云端转录] ⏳ 第 ${pass}/${maxFallbackPasses} 轮主备服务均遇可恢复异常，冷却 ${passCooldownMs / 1000} 秒后自动整轮重连...`);
        onProgress?.(`⏳ 全部在线通道遇临时波动，冷却 ${passCooldownMs / 1000} 秒后自动发起第 ${pass + 1}/${maxFallbackPasses} 轮兜底重试...`);
        await sleepFn(passCooldownMs, signal);
    }
    throw new Error(`所有已配置的转录服务均失败：\n${lastPassErrors.join('\n')}`);
}

module.exports = {
    transcribeWithFallback,
    transcribeProvider,
    getTranscriptionRecords,
    clearTranscriptionRecords,
    normalizeToIsoCode,
    isDeepgramSupportedLanguage,
    resolveProviderOrderForLanguage,
    WHISPER_OFFICIAL_CODES,
    LOW_RESOURCE_WHISPER_CODES,
    _test: { multipart, parseResponse, formatTranscriptionError, parseRetryAfterMs, isRateLimitError, isTransientTranscriptionError, isPermanentTranscriptionConfigError }
};
