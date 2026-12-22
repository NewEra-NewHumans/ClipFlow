'use strict';

/**
 * VideoKit Unified Smart API Key Recognizer & Live Health Checker
 * (electron/services/apiKeyImport.js)
 *
 * Recognizes, sanitizes, and routes API keys pasted from messy text / CSV / Excel /
 * `email----password----key` account lists / HTTP headers across all VideoKit providers:
 *   - Gladia V2 workspace slug keys: `seas-workspace-l7mdrm_live_sk_...`, `*_live_pk_...`, `*_test_sk_...`
 *   - Gladia Enterprise & legacy keys: `ge_...`, `gl_...`, `gld_...`, 36-char UUID (`8-4-4-4-12`)
 *   - Groq: `gsk_...`
 *   - Deepgram: 40-char hex or `deepgram` contextual keys
 *   - Gemini: `AIza...` (AI Studio) & `AQ....` (Vertex AI)
 *   - ElevenLabs: `sk_...` (anchored strictly at start so it NEVER collides with Gladia `*_live_sk_*`)
 */

const https = require('https');

const PROVIDERS = ['gladia', 'groq', 'deepgram', 'gemini', 'elevenlabs'];

const RE_GLADIA_V2_SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]{0,80}_(?:live|test)_(?:sk|pk)_[A-Za-z0-9_-]{12,}$/;
const RE_GLADIA_PREFIX = /^(?:ge|gl|gld)_[A-Za-z0-9_-]{16,}$/;
const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RE_GROQ = /^gsk_[A-Za-z0-9_-]{20,}$/;
const RE_GEMINI_AISTUDIO = /^AIza[0-9A-Za-z_-]{30,}$/;
const RE_GEMINI_VERTEX = /^AQ\.[A-Za-z0-9._-]{30,}$/;
const RE_ELEVENLABS_SK = /^sk_[A-Za-z0-9]{24,}$/;
const RE_DEEPGRAM_HEX40 = /^[0-9a-f]{40}$/i;
const RE_HEX32 = /^[0-9a-f]{32}$/i;

function maskApiKey(rawKey) {
    const k = String(rawKey || '').trim();
    if (!k) return '';
    if (k.length <= 12) return `${k.slice(0, 3)}***${k.slice(-2)}`;
    const prefixLen = k.length > 28 ? 8 : 5;
    return `${k.slice(0, prefixLen)}...${k.slice(-4)}`;
}

function detectProviderHintFromLine(lineText = '') {
    const s = String(lineText || '').toLowerCase();
    if (!s) return '';
    if (/gladia|gradia|x-gladia-key/.test(s)) return 'gladia';
    if (/deepgram|authorization\s*:\s*token\b/.test(s)) return 'deepgram';
    if (/groq/.test(s)) return 'groq';
    if (/elevenlabs|eleven_labs|xi-api-key|11labs/.test(s)) return 'elevenlabs';
    if (/gemini|aistudio|vertex/.test(s)) return 'gemini';
    return '';
}

function _isLikelyNoiseToken(tok) {
    if (!tok || tok.length < 16) return true;
    if (tok.includes('@')) return true; // email address
    if (/^https?:\/\//i.test(tok)) return true; // URL
    if (/^\d+$/.test(tok)) return true; // pure number / timestamp
    if (/^(?:x-gladia-key|x-api-key|xi-api-key|authorization|bearer|token|apikey|api_key|gladia_api_key|groq_api_key)$/i.test(tok)) return true;
    if (/[^\x21-\x7E]/.test(tok)) return true; // non-ASCII / Chinese prose
    return false;
}

/**
 * Classify a single sanitized token into its VideoKit provider + format tag.
 * Gladia V2 (`*_live_sk_*`) is checked FIRST so `_sk_` is NEVER misclassified as ElevenLabs `^sk_`.
 */
function classifyApiKeyToken(rawToken, contextProvider = '') {
    const tok = String(rawToken || '')
        .trim()
        .replace(/^["'`([{<]+|["'`)\]}>,;:]+$/g, '');
    if (_isLikelyNoiseToken(tok)) return null;

    if (RE_GLADIA_V2_SLUG.test(tok)) {
        return { provider: 'gladia', key: tok, format: 'gladia_v2_slug', label: 'Gladia 新版(workspace_live_sk/pk)' };
    }
    if (RE_GLADIA_PREFIX.test(tok)) {
        return { provider: 'gladia', key: tok, format: 'gladia_enterprise', label: 'Gladia 企业版(ge_/gl_)' };
    }
    if (RE_GROQ.test(tok)) {
        return { provider: 'groq', key: tok, format: 'groq_gsk', label: 'Groq (gsk_)' };
    }
    if (RE_GEMINI_AISTUDIO.test(tok)) {
        return { provider: 'gemini', key: tok, format: 'gemini_aistudio', label: 'Gemini (AIza)' };
    }
    if (RE_GEMINI_VERTEX.test(tok)) {
        return { provider: 'gemini', key: tok, format: 'gemini_vertex', label: 'Gemini Vertex (AQ.)' };
    }
    if (RE_ELEVENLABS_SK.test(tok)) {
        return { provider: 'elevenlabs', key: tok, format: 'elevenlabs_sk', label: 'ElevenLabs (sk_)' };
    }
    if (RE_UUID.test(tok)) {
        const p = (contextProvider === 'deepgram' || contextProvider === 'gladia') ? contextProvider : 'gladia';
        return { provider: p, key: tok, format: 'gladia_uuid', label: 'Gladia 旧版(UUID)' };
    }
    if (RE_DEEPGRAM_HEX40.test(tok)) {
        return { provider: 'deepgram', key: tok, format: 'deepgram_hex40', label: 'Deepgram (40位Hex)' };
    }
    if (RE_HEX32.test(tok) && contextProvider === 'elevenlabs') {
        return { provider: 'elevenlabs', key: tok, format: 'elevenlabs_hex32', label: 'ElevenLabs (32位Hex)' };
    }

    // Contextual fallback when user explicitly chose a target provider or line/section header named the provider
    if (contextProvider && PROVIDERS.includes(contextProvider)) {
        if (/^[A-Za-z0-9][A-Za-z0-9._-]{21,160}$/.test(tok) && /[A-Za-z]/.test(tok) && /\d/.test(tok)) {
            return { provider: contextProvider, key: tok, format: `${contextProvider}_context`, label: `${contextProvider} (上下文识别)` };
        }
    }
    return null;
}

function _tokenizeLineForKeys(line) {
    // Strip URLs first so query params / paths never look like keys
    const withoutUrls = String(line || '').replace(/https?:\/\/\S+/gi, ' ');
    // Strip common HTTP header / env variable prefixes while preserving the key token
    const cleaned = withoutUrls
        .replace(/\b(?:x-gladia-key|x-api-key|xi-api-key|gladia_api_key|groq_api_key|deepgram_api_key|gemini_api_key|elevenlabs_api_key|api[_-]?key)\s*[:=]\s*/gi, ' ')
        .replace(/(^|[\s,;|])([A-Za-z0-9_.-]{1,32})\s*=\s*(?=[A-Za-z0-9"'`])/g, '$1')
        .replace(/\b(?:Authorization\s*:\s*)?(?:Bearer|Token)\s+/gi, ' ');
    // Split on whitespace, CSV/TSV delimiters, pipes, quotes, AND `----` (2+ consecutive hyphens used in account dumps!)
    // Preserves single `-` inside workspace slugs like `seas-workspace-l7mdrm_live_sk_...` and UUIDs!
    return cleaned
        .split(/(?:[\s,，;；|\t"'`]+|-{2,}|：|:)/)
        .map(s => s.trim())
        .filter(Boolean);
}

/**
 * Clean a raw array of user-entered key lines for a specific provider.
 * - Plain single-token lines (including custom/mock keys) are preserved verbatim.
 * - Dirty lines (`email----pass----key`, `x-gladia-key: key`, CSV/JSON rows, quoted keys)
 *   have their real API key(s) extracted cleanly.
 */
function sanitizeProviderKeyList(provider = '', rawEntries = []) {
    const list = Array.isArray(rawEntries) ? rawEntries : [];
    const out = [];
    const seen = new Set();
    const pushUnique = (k) => {
        const clean = String(k || '').trim();
        if (clean && !seen.has(clean)) {
            seen.add(clean);
            out.push(clean);
        }
    };

    for (const entry of list) {
        const raw = String(entry || '').trim();
        if (!raw) continue;
        // Skip pure comment lines
        if (/^(?:#|\/\/)/.test(raw)) continue;

        const hasDirtyStructure = /[\s,，;；|\t"'`:=]|-{2,}/.test(raw);
        if (!hasDirtyStructure) {
            pushUnique(raw);
            continue;
        }

        const tokens = _tokenizeLineForKeys(raw);
        const extracted = [];
        for (const tok of tokens) {
            const hit = classifyApiKeyToken(tok, provider);
            if (hit && hit.key) extracted.push(hit.key);
        }
        if (extracted.length > 0) {
            for (const k of extracted) pushUnique(k);
        } else {
            // Fallback: strip wrapping quotes/punctuation if it became a single clean token
            const unwrapped = raw.replace(/^["'`([{<]+|["'`)\]}>,;:]+$/g, '').trim();
            if (unwrapped && !/[\s]/.test(unwrapped)) {
                pushUnique(unwrapped);
            }
        }
    }
    return out;
}

/**
 * Parse arbitrary messy text / CSV / TSV / account-dump lines into cleanly classified, deduplicated provider buckets.
 */
function extractAndClassifyApiKeys(rawText = '', options = {}) {
    const forced = PROVIDERS.includes(options.forcedProvider) ? options.forcedProvider : '';
    const existingByProvider = options.existingByProvider && typeof options.existingByProvider === 'object'
        ? options.existingByProvider
        : {};

    const buckets = { gladia: [], groq: [], deepgram: [], gemini: [], elevenlabs: [] };
    const seen = { gladia: new Set(), groq: new Set(), deepgram: new Set(), gemini: new Set(), elevenlabs: new Set() };
    const formatBreakdown = {};
    const details = [];
    let ignoredLines = 0;

    let sectionProvider = forced;
    const lines = String(rawText || '').split(/\r?\n/);

    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;

        const lineHint = detectProviderHintFromLine(line);
        const tokens = _tokenizeLineForKeys(line);
        let lineMatchedAny = false;

        // If a short line only names a provider (e.g. "Gladia:" / "【Gladia 新版Key】"), update active section hint
        const effectiveContext = forced || lineHint || sectionProvider;
        for (const tok of tokens) {
            const hit = classifyApiKeyToken(tok, effectiveContext);
            if (!hit) continue;
            lineMatchedAny = true;
            const targetProvider = forced || hit.provider;
            if (!forced && sectionProvider && targetProvider !== sectionProvider) {
                sectionProvider = '';
            }
            if (!seen[targetProvider].has(hit.key)) {
                seen[targetProvider].add(hit.key);
                buckets[targetProvider].push(hit.key);
                formatBreakdown[hit.format] = (formatBreakdown[hit.format] || 0) + 1;
                details.push({
                    provider: targetProvider,
                    keyMasked: maskApiKey(hit.key),
                    format: hit.format,
                    label: hit.label,
                });
            }
        }

        if (!lineMatchedAny) {
            if (!forced && lineHint && line.length <= 64) {
                sectionProvider = lineHint;
            } else {
                ignoredLines++;
            }
        }
    }

    const summary = {};
    let totalFound = 0;
    let totalNew = 0;
    for (const p of PROVIDERS) {
        const existingSet = new Set((Array.isArray(existingByProvider[p]) ? existingByProvider[p] : []).map(k => String(k || '').trim()));
        const keys = buckets[p];
        const newKeys = keys.filter(k => !existingSet.has(k));
        summary[p] = {
            found: keys.length,
            newCount: newKeys.length,
            duplicateCount: keys.length - newKeys.length,
            newKeys,
        };
        totalFound += keys.length;
        totalNew += newKeys.length;
    }

    return {
        ok: true,
        keys: buckets,
        summary,
        totalFound,
        totalNew,
        ignoredLines,
        formatBreakdown,
        details: details.slice(0, 200),
    };
}

function _httpsGetStatus(urlStr, headers = {}, timeoutMs = 10000) {
    return new Promise((resolve) => {
        let settled = false;
        const done = (res) => { if (!settled) { settled = true; resolve(res); } };
        try {
            const u = new URL(urlStr);
            const req = https.request({
                hostname: u.hostname,
                port: u.port || 443,
                path: u.pathname + u.search,
                method: 'GET',
                headers: { Accept: 'application/json', ...headers },
                timeout: timeoutMs,
            }, (res) => {
                let body = '';
                res.on('data', chunk => { if (body.length < 2048) body += chunk.toString(); });
                res.on('end', () => done({ statusCode: res.statusCode || 0, body }));
            });
            req.on('timeout', () => {
                try { req.destroy(); } catch (_) {}
                done({ statusCode: 0, error: '请求超时 (10s)' });
            });
            req.on('error', (err) => done({ statusCode: 0, error: err?.message || '网络错误' }));
            req.end();
        } catch (err) {
            done({ statusCode: 0, error: err?.message || '请求异常' });
        }
    });
}

async function testSingleTranscriptionKey(provider, rawKey) {
    const key = String(rawKey || '').trim();
    const cls = classifyApiKeyToken(key, provider);
    const formatTag = cls?.label || provider;
    if (!key) {
        return { key, keyMasked: '', ok: false, status: 'invalid', statusCode: 0, formatTag, message: '空 Key' };
    }

    let res;
    if (provider === 'gladia') {
        res = await _httpsGetStatus('https://api.gladia.io/v2/pre-recorded?limit=1', { 'x-gladia-key': key });
        if (res.statusCode >= 200 && res.statusCode < 300) {
            return { key, keyMasked: maskApiKey(key), ok: true, status: 'valid', statusCode: res.statusCode, formatTag, message: '✅ 鉴权通过 (Gladia V2 可用)' };
        }
        if (res.statusCode === 401 || res.statusCode === 403) {
            return { key, keyMasked: maskApiKey(key), ok: false, status: 'invalid', statusCode: res.statusCode, formatTag, message: `❌ ${res.statusCode} 无效或已失效` };
        }
        if (res.statusCode === 429) {
            return { key, keyMasked: maskApiKey(key), ok: true, status: 'rate_limited', statusCode: 429, formatTag, message: '⚠️ 429 触发限流/额度满（Key本身有效）' };
        }
        return { key, keyMasked: maskApiKey(key), ok: false, status: 'network_error', statusCode: res.statusCode, formatTag, message: `⚠️ 网络/服务端异常 (${res.error || `HTTP ${res.statusCode}`})` };
    }

    if (provider === 'groq') {
        res = await _httpsGetStatus('https://api.groq.com/openai/v1/models', { Authorization: `Bearer ${key}` });
        if (res.statusCode >= 200 && res.statusCode < 300) {
            return { key, keyMasked: maskApiKey(key), ok: true, status: 'valid', statusCode: res.statusCode, formatTag, message: '✅ 鉴权通过 (Groq 可用)' };
        }
        if (res.statusCode === 401 || res.statusCode === 403) {
            return { key, keyMasked: maskApiKey(key), ok: false, status: 'invalid', statusCode: res.statusCode, formatTag, message: `❌ ${res.statusCode} 无效或已封禁` };
        }
        if (res.statusCode === 429) {
            return { key, keyMasked: maskApiKey(key), ok: true, status: 'rate_limited', statusCode: 429, formatTag, message: '⚠️ 429 速率限制（Key有效）' };
        }
        return { key, keyMasked: maskApiKey(key), ok: false, status: 'network_error', statusCode: res.statusCode, formatTag, message: `⚠️ 网络异常 (${res.error || `HTTP ${res.statusCode}`})` };
    }

    if (provider === 'deepgram') {
        res = await _httpsGetStatus('https://api.deepgram.com/v1/projects', { Authorization: `Token ${key}` });
        if (res.statusCode >= 200 && res.statusCode < 300) {
            return { key, keyMasked: maskApiKey(key), ok: true, status: 'valid', statusCode: res.statusCode, formatTag, message: '✅ 鉴权通过 (Deepgram 可用)' };
        }
        if (res.statusCode === 401 || res.statusCode === 403) {
            return { key, keyMasked: maskApiKey(key), ok: false, status: 'invalid', statusCode: res.statusCode, formatTag, message: `❌ ${res.statusCode} 无效或权限不足` };
        }
        if (res.statusCode === 402) {
            return { key, keyMasked: maskApiKey(key), ok: false, status: 'invalid', statusCode: 402, formatTag, message: '❌ 402 余额耗尽' };
        }
        return { key, keyMasked: maskApiKey(key), ok: false, status: 'network_error', statusCode: res.statusCode, formatTag, message: `⚠️ 网络异常 (${res.error || `HTTP ${res.statusCode}`})` };
    }

    return { key, keyMasked: maskApiKey(key), ok: false, status: 'unsupported', statusCode: 0, formatTag, message: `暂不支持测试平台: ${provider}` };
}

async function testTranscriptionKeys(provider = 'gladia', keys = [], concurrency = 4) {
    const cleanList = [...new Set((Array.isArray(keys) ? keys : []).map(k => String(k || '').trim()).filter(Boolean))];
    if (cleanList.length === 0) {
        return { ok: true, provider, total: 0, validCount: 0, invalidCount: 0, results: [] };
    }
    const results = new Array(cleanList.length);
    let cursor = 0;
    const workers = Array.from({ length: Math.min(Math.max(1, concurrency), cleanList.length) }, async () => {
        while (true) {
            const idx = cursor++;
            if (idx >= cleanList.length) break;
            results[idx] = await testSingleTranscriptionKey(provider, cleanList[idx]);
        }
    });
    await Promise.all(workers);

    const validCount = results.filter(r => r && r.ok).length;
    const invalidCount = results.filter(r => r && r.status === 'invalid').length;
    return {
        ok: true,
        provider,
        total: cleanList.length,
        validCount,
        invalidCount,
        results,
    };
}

module.exports = {
    PROVIDERS,
    RE_GLADIA_V2_SLUG,
    RE_GLADIA_PREFIX,
    maskApiKey,
    detectProviderHintFromLine,
    classifyApiKeyToken,
    extractAndClassifyApiKeys,
    sanitizeProviderKeyList,
    testSingleTranscriptionKey,
    testTranscriptionKeys,
};
