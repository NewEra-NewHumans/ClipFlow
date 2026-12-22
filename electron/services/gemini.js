const crypto = require('crypto');
const { GoogleGenAI } = require('@google/genai');
const { DEFAULT_GEMINI_PROMPT } = require('./settings');

// Cache resolved endpoint ('vertex' | 'aistudio') per hashed API key so AQ.* keys
// never waste a second round-trip after their working endpoint is discovered.
const _resolvedKeyModeCache = new Map();

function _keyCacheId(apiKey) {
    return crypto.createHash('sha256').update(String(apiKey || '').trim()).digest('hex').slice(0, 16);
}

function _clearResolvedKeyModeCache() {
    _resolvedKeyModeCache.clear();
}

function _redactApiKeys(text) {
    return String(text || '')
        .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_KEY]')
        .replace(/AQ\.[A-Za-z0-9._-]{20,}/g, '[REDACTED_KEY]');
}

/**
 * 判断 Key 类型：AIza 开头 = AI Studio；AQ. 等其他 Key 兼容 Vertex AI 与 AI Studio 双通道自动探测
 */
function isAiStudioKey(apiKey) {
    return String(apiKey || '').trim().startsWith('AIza');
}

function getCandidateModesForKey(apiKey) {
    const key = String(apiKey || '').trim();
    if (isAiStudioKey(key)) return ['aistudio'];
    const cached = _resolvedKeyModeCache.get(_keyCacheId(key));
    if (cached === 'aistudio') return ['aistudio', 'vertex'];
    if (cached === 'vertex') return ['vertex', 'aistudio'];
    return ['vertex', 'aistudio'];
}

function modeToLabel(mode) {
    return mode === 'aistudio' ? 'AI Studio' : 'Vertex AI';
}

/**
 * 根据 Key 类型（或指定模式）创建 GoogleGenAI 实例
 * - 'aistudio' → Google AI Studio (generativelanguage.googleapis.com)
 * - 'vertex'   → Vertex AI Express / Global (aiplatform.googleapis.com)
 */
function createAiInstance(apiKey, modeOverride = '') {
    const key = String(apiKey || '').trim();
    const mode = modeOverride || (isAiStudioKey(key) ? 'aistudio' : 'vertex');
    if (mode === 'aistudio') {
        return new GoogleGenAI({ apiKey: key });
    }
    return new GoogleGenAI({
        apiKey: key,
        vertexai: true,
        httpOptions: { baseUrl: 'https://aiplatform.googleapis.com/' }
    });
}

function _shouldFallbackToAlternateMode(err) {
    const msg = String(err?.message || err || '');
    const status = Number(err?.status || err?.httpStatusCode || 0);
    // Transient quota/overload means endpoint is correct; do not switch endpoints
    if (status === 429 || status === 503 || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('RATE_LIMIT_EXCEEDED')) {
        return false;
    }
    if (status === 401 || status === 403 || status === 404) return true;
    return /PERMISSION_DENIED|API_KEY_INVALID|API_KEY_SERVICE_BLOCKED|has not been used in project|is disabled|not found|free tier is not available|401|403|404/i.test(msg);
}

/**
 * 自动按最佳通道调用 models.generateContent：
 * - AIza... 直接走 AI Studio
 * - AQ.... 等新版 Key 优先走上次成功的通道；若遇通道未开通/无权限自动切另一通道重试并记忆
 */
async function generateContentAutoMode(apiKey, requestPayload, options = {}) {
    const key = String(apiKey || '').trim();
    const modes = getCandidateModesForKey(key);
    const factory = typeof options.createClient === 'function' ? options.createClient : createAiInstance;
    const modeErrors = [];
    let lastErr = null;

    for (let i = 0; i < modes.length; i++) {
        const mode = modes[i];
        try {
            const ai = factory(key, mode);
            const response = await ai.models.generateContent(requestPayload);
            if (!isAiStudioKey(key)) {
                _resolvedKeyModeCache.set(_keyCacheId(key), mode);
            }
            return { response, mode, modeLabel: modeToLabel(mode) };
        } catch (err) {
            lastErr = err;
            modeErrors.push({
                mode,
                modeLabel: modeToLabel(mode),
                status: Number(err?.status || err?.httpStatusCode || 0),
                message: _redactApiKeys(err?.message || String(err)),
            });
            const hasMoreModes = i + 1 < modes.length;
            if (!hasMoreModes || !_shouldFallbackToAlternateMode(err)) {
                break;
            }
        }
    }

    if (lastErr && typeof lastErr === 'object') {
        lastErr._modeErrors = modeErrors;
    }
    throw lastErr || new Error('Gemini 请求失败');
}

function _classifySingleModeError(rawMsg, modelId = '') {
    const msg = _redactApiKeys(rawMsg);
    const lower = msg.toLowerCase();

    if (lower.includes('free tier is not available') || lower.includes('aistudio.google.com/billing')) {
        return 'AI Studio 该项目无免费额度（需绑定结算卡或换美区账号）';
    }
    if ((lower.includes('has not been used in project') || lower.includes('is disabled')) && (lower.includes('aiplatform') || lower.includes('vertex') || lower.includes('agent platform'))) {
        const projMatch = msg.match(/project\s+(\d{5,})/i);
        const projHint = projMatch ? `（项目 ${projMatch[1]}）` : '';
        return `未启用 Vertex AI API${projHint}（请在 GCP 控制台启用 aiplatform）`;
    }
    if (msg.includes('API_KEY_INVALID') || lower.includes('api key not valid') || lower.includes('api key expired')) {
        return 'Key 无效、已过期或被删除';
    }
    if (lower.includes('denied access') || msg.includes('API_KEY_SERVICE_BLOCKED')) {
        return '项目或接口已被封禁/限制';
    }
    if (msg.includes('PERMISSION_DENIED') || msg.includes('401') || msg.includes('403')) {
        return 'Key 无权限（请检查项目接口权限或结算状态）';
    }
    if (msg.includes('RATE_LIMIT_EXCEEDED') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
        return '配额耗尽/触发限流(429)';
    }
    if (msg.includes('503') || msg.includes('UNAVAILABLE') || lower.includes('high demand')) {
        return '模型暂时繁忙(503)，Key 可能有效';
    }
    if (msg.includes('404') || lower.includes('not found')) {
        return modelId ? `模型 ${modelId} 不存在或当前通道不支持` : '目标模型不存在或当前通道不支持';
    }
    if (msg.includes('400') || msg.includes('INVALID_ARGUMENT')) {
        return '请求参数或模型配置不兼容（不代表 Key 无效）';
    }
    return msg.length > 100 ? msg.slice(0, 97) + '...' : msg;
}

/**
 * 将单通道或双通道（Vertex AI + AI Studio）的原始错误翻译为清晰可执行的中文诊断
 */
function classifyGeminiError(err, modelId = '', explicitModeErrors = null) {
    const modeErrors = Array.isArray(explicitModeErrors)
        ? explicitModeErrors
        : (Array.isArray(err?._modeErrors) ? err._modeErrors : []);

    if (modeErrors.length >= 2) {
        const vErr = modeErrors.find(m => m.mode === 'vertex');
        const aErr = modeErrors.find(m => m.mode === 'aistudio');
        const vMsg = String(vErr?.message || '');
        const aMsg = String(aErr?.message || '');
        const vDisabled = /has not been used in project|is disabled/i.test(vMsg);
        const aNoFreeTier = /free tier is not available|aistudio\.google\.com\/billing/i.test(aMsg);

        if (vDisabled && aNoFreeTier) {
            const projMatch = vMsg.match(/project\s+(\d{5,})/i);
            const projHint = projMatch ? `项目 ${projMatch[1]} ` : '';
            return `${projHint}未启用 Vertex AI API，且 AI Studio 无免费额度（请到 GCP 启用 aiplatform 或到 AI Studio 绑卡/换号）`;
        }

        const vSummary = vErr ? `Vertex: ${_classifySingleModeError(vMsg, modelId)}` : '';
        const aSummary = aErr ? `AI Studio: ${_classifySingleModeError(aMsg, modelId)}` : '';
        const combined = [vSummary, aSummary].filter(Boolean).join('；');
        if (combined) return combined;
    }

    return _classifySingleModeError(err?.message || String(err || ''), modelId);
}

/**
 * 带重试和 Key 轮换的 Gemini SDK 调用（自动兼容 AIza 与 AQ. 双通道）
 */
async function callWithRetry(keys, modelId, config, maxRetries = 3) {
    const usableKeys = (keys || []).map(k => String(k || '').trim()).filter(Boolean);
    if (usableKeys.length === 0) throw new Error('未配置可用的 Gemini API Key');

    const startIndex = Math.floor(Math.random() * usableKeys.length);
    const orderedKeys = usableKeys.map((_, i) => usableKeys[(startIndex + i) % usableKeys.length]);
    const retryQueue = [];
    const failures = [];
    const maxAttempts = usableKeys.length + Math.max(0, maxRetries - 1);

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const apiKey = attempt < orderedKeys.length
            ? orderedKeys[attempt]
            : retryQueue.shift();
        if (!apiKey) break;
        const keyNumber = usableKeys.indexOf(apiKey) + 1;

        try {
            console.log(`[Gemini] 第 ${attempt + 1}/${maxAttempts} 次请求 (Key #${keyNumber}, ${isAiStudioKey(apiKey) ? 'AI Studio' : 'Vertex/AI Studio 自动'})`);

            const { response } = await generateContentAutoMode(apiKey, {
                model: modelId,
                ...config
            });

            return response;

        } catch (e) {
            const msg = _redactApiKeys(e.message || String(e));
            const status = e.status || e.httpStatusCode || 0;
            const friendly = classifyGeminiError(e, modelId);
            const isTransient = status === 429 || status === 503 || status === 500 ||
                msg.includes('429') || msg.includes('503') || msg.includes('RESOURCE_EXHAUSTED') ||
                msg.includes('UNAVAILABLE') || msg.includes('high demand');
            const isAuthFailure = status === 401 || status === 403 ||
                msg.includes('401') || msg.includes('403') || msg.includes('API_KEY_INVALID') ||
                msg.includes('PERMISSION_DENIED') || msg.includes('API key expired');
            const isModelFailure = status === 404 || msg.includes('404') || (msg.toLowerCase().includes('model') && msg.toLowerCase().includes('not found'));

            failures.push({ keyNumber, message: friendly, transient: isTransient });

            if (isModelFailure) {
                throw new Error(`Gemini 模型 ${modelId} 不存在或当前项目无权使用，请更换模型。诊断：${friendly}`);
            }

            if (isTransient) {
                if (retryQueue.length < Math.max(0, maxRetries - 1)) retryQueue.push(apiKey);
                const hasNext = attempt + 1 < maxAttempts && (attempt + 1 < orderedKeys.length || retryQueue.length > 0);
                if (hasNext) {
                    const waitMs = Math.min(3000, 500 * (attempt + 1));
                    console.warn(`[Gemini] Key #${keyNumber} 暂时受限/繁忙，${waitMs}ms 后切换下一个 Key`);
                    await new Promise(r => setTimeout(r, waitMs));
                }
                continue;
            }

            if (isAuthFailure && attempt + 1 < orderedKeys.length) {
                console.warn(`[Gemini] Key #${keyNumber} 鉴权失败 (${friendly})，切换下一个 Key`);
                continue;
            }

            if (status === 400 || msg.includes('400') || msg.includes('INVALID_ARGUMENT')) {
                throw new Error(`Gemini 请求参数或模型配置不兼容：${msg}`);
            }

            if (attempt + 1 < orderedKeys.length) continue;
            throw new Error(`Gemini API 错误: ${friendly}`);
        }
    }

    const transientCount = failures.filter(f => f.transient).length;
    const summary = failures.slice(-3).map(f => `Key #${f.keyNumber}: ${f.message.slice(0, 180)}`).join('\n');
    throw new Error(`所有 Gemini Key 均尝试失败（共 ${usableKeys.length} 个，暂时限流/繁忙 ${transientCount} 次）。\n${summary}\n\n429 不代表 Key 失效；请等待后重试或检查项目实际额度。`);
}

/**
 * AI 处理文案 (Voice Mode)
 */
async function processScripts(scripts, keys, customPrompt, modelId) {
    if (!keys || keys.length === 0) {
        throw new Error('未配置 Gemini API Keys，请在设置中配置');
    }

    const systemPrompt = customPrompt && customPrompt.trim() ? customPrompt.trim() : DEFAULT_GEMINI_PROMPT;
    const resolvedModel = (modelId && modelId.trim()) ? modelId.trim() : 'gemini-3.5-flash-lite';
    console.log(`[Gemini] 使用模型: ${resolvedModel}`);

    const numberedInputs = scripts.map((s) => `[${s.idx}] ${s.text}`).join('\n\n');

    const userPrompt = `请为以下每条文案添加情感标签并断行：

${numberedInputs}

按格式输出每条结果：[编号] 加标签结果|||断句结果
注意：断句结果中的换行用 \\n 表示，不要真正换行。`;

    const response = await callWithRetry(keys, resolvedModel, {
        config: {
            systemInstruction: systemPrompt,
            temperature: 0.4
        },
        contents: userPrompt
    });

    const aiText = response.text || '';

    const results = [];
    for (const line of aiText.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        const match = trimmed.match(/^\[([^\]]+)\]\s*(.+)$/);
        if (match) {
            const idx = parseInt(match[1], 10);
            const content = match[2];

            const parts = content.split('|||');
            if (parts.length >= 2) {
                results.push({
                    idx,
                    tts_text: parts[0].trim(),
                    display_text: parts[1].trim().replace(/\\n/g, '\n')
                });
            } else {
                results.push({
                    idx,
                    tts_text: content,
                    display_text: content.replace(/\\n/g, '\n')
                });
            }
        }
    }
    return { results };
}

/**
 * 批量测试 API Keys（低并发，避免测试动作本身触发免费额度 429）
 * 自动支持 AIza (AI Studio) 与 AQ. (Vertex AI ⇄ AI Studio 双通道自动探测与精准中文报错)
 */
async function testKeys(keys, modelId) {
    const resolvedModel = (modelId && modelId.trim()) ? modelId.trim() : 'gemini-3.5-flash-lite';
    const CONCURRENCY = 3;

    const testOne = async (apiKey, idx) => {
        const startTime = Date.now();
        try {
            const { modeLabel } = await generateContentAutoMode(apiKey, {
                model: resolvedModel,
                contents: 'Hi',
                config: { temperature: 0, maxOutputTokens: 5 }
            });
            const elapsed = Date.now() - startTime;
            return { idx, key: apiKey, success: true, latency: elapsed, mode: modeLabel };
        } catch (e) {
            const elapsed = Date.now() - startTime;
            const modeLabel = isAiStudioKey(apiKey) ? 'AI Studio' : 'Vertex AI / AI Studio';
            console.error(`[TestKey #${idx}] (${modeLabel}) 原始错误:`, _redactApiKeys(e.message || String(e)));
            const reason = classifyGeminiError(e, resolvedModel);
            return { idx, key: apiKey, success: false, error: reason, latency: elapsed, mode: modeLabel };
        }
    };

    const results = [];
    for (let i = 0; i < keys.length; i += CONCURRENCY) {
        const chunk = keys.slice(i, i + CONCURRENCY);
        const wave = await Promise.all(chunk.map((k, j) => testOne(k, i + j)));
        results.push(...wave);
    }
    return results;
}

module.exports = {
    isAiStudioKey,
    createAiInstance,
    getCandidateModesForKey,
    generateContentAutoMode,
    classifyGeminiError,
    callWithRetry,
    processScripts,
    testKeys,
    _clearResolvedKeyModeCache,
};
