const {
    PROVIDER_PRESETS,
    PRIVACY_MODES,
    normalizeBaseUrl,
    normalizeAiAgentConfig,
    loadAiAgentConfig,
    redactSecrets,
} = require('./aiAgentSettings');
const {
    isLoopbackUrl,
    assertEndpointAllowed,
    createPathRedactionSession,
} = require('./aiPrivacyGuard');

const DEFAULT_TIMEOUT_MS = 60000;
const _ollamaProbeCache = new Map();

function _safeJsonParse(rawText, fallback = {}) {
    const text = String(rawText || '').trim();
    if (!text) return fallback;
    try {
        return JSON.parse(text);
    } catch (_) {
        const cleaned = text
            .replace(/^```json\s*/i, '')
            .replace(/^```\s*/i, '')
            .replace(/\s*```$/, '')
            .trim();
        try {
            return JSON.parse(cleaned);
        } catch (__) {
            return { _raw: text };
        }
    }
}

/**
 * Resolves effective runtime credentials, merging configured AI Agent settings with
 * VideoKit's saved Gemini keys when Gemini native mode is selected.
 */
function resolveRuntimeLlmConfig(overrideConfig = null, deps = {}) {
    const stored = loadAiAgentConfig(deps);
    const merged = overrideConfig ? normalizeAiAgentConfig(overrideConfig, stored) : stored;
    const settingsService = deps.settingsService || _tryRequireSettings();

    let geminiKeys = [];
    let geminiModelFallback = 'gemini-2.5-flash';
    if (settingsService && typeof settingsService.loadGeminiKeys === 'function') {
        try {
            const gData = settingsService.loadGeminiKeys() || {};
            geminiKeys = Array.isArray(gData.keys) ? gData.keys.filter(Boolean) : [];
            if (gData.model) geminiModelFallback = gData.model;
        } catch (_) {}
    }

    if (merged.protocol === 'gemini') {
        const keys = merged.apiKey ? [merged.apiKey, ...geminiKeys.filter(k => k !== merged.apiKey)] : geminiKeys;
        return {
            ...merged,
            effectiveKeys: keys,
            model: merged.model || geminiModelFallback,
            isConfigured: keys.length > 0,
        };
    }

    const preset = PROVIDER_PRESETS[merged.providerPreset] || PROVIDER_PRESETS.openai_relay;
    const keyOptional = merged.providerPreset === 'ollama' || preset.apiKeyOptional;
    const baseUrl = merged.baseUrl || preset.defaultBaseUrl;
    return {
        ...merged,
        baseUrl,
        effectiveKeys: merged.apiKey ? [merged.apiKey] : [],
        isConfigured: Boolean(baseUrl && merged.model && (merged.apiKey || keyOptional)),
    };
}

function _tryRequireSettings() {
    try {
        return require('./settings');
    } catch (_) {
        return null;
    }
}

async function _fetchWithTimeout(url, options, timeoutMs = DEFAULT_TIMEOUT_MS, fetchImpl = globalThis.fetch) {
    if (typeof fetchImpl !== 'function') {
        throw new Error('当前 Node 运行时不支持 fetch');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await fetchImpl(url, { ...options, signal: controller.signal });
    } catch (err) {
        if (err?.name === 'AbortError') {
            throw new Error(`大模型请求超时（>${Math.round(timeoutMs / 1000)}s）`);
        }
        throw err;
    } finally {
        clearTimeout(timer);
    }
}

function _toOpenAiContent(content) {
    if (typeof content === 'string') return content;
    if (!Array.isArray(content)) return String(content || '');
    return content.map(part => {
        if (!part || typeof part !== 'object') return { type: 'text', text: String(part || '') };
        if (part.type === 'image_url' && part.image_url?.url) {
            return { type: 'image_url', image_url: { url: part.image_url.url } };
        }
        if (part.type === 'image' && part.dataUrl) {
            return { type: 'image_url', image_url: { url: part.dataUrl } };
        }
        return { type: 'text', text: String(part.text || '') };
    });
}

function buildOpenAiPayload({ config, messages, tools = [], temperature }) {
    const mappedMessages = messages.map(msg => {
        if (msg.role === 'tool') {
            return {
                role: 'tool',
                tool_call_id: msg.toolCallId || msg.tool_call_id || `call_${Date.now()}`,
                content: typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content ?? {}),
            };
        }
        if (msg.role === 'assistant' && Array.isArray(msg.toolCalls) && msg.toolCalls.length > 0) {
            return {
                role: 'assistant',
                content: msg.content || null,
                tool_calls: msg.toolCalls.map(tc => ({
                    id: tc.id,
                    type: 'function',
                    function: {
                        name: tc.name,
                        arguments: typeof tc.arguments === 'string' ? tc.arguments : JSON.stringify(tc.arguments || {}),
                    },
                })),
            };
        }
        return {
            role: msg.role,
            content: _toOpenAiContent(msg.content),
        };
    });

    const payload = {
        model: config.model,
        messages: mappedMessages,
        temperature: temperature !== undefined ? temperature : config.temperature,
    };
    if (Array.isArray(tools) && tools.length > 0) {
        payload.tools = tools.map(t => ({
            type: 'function',
            function: {
                name: t.name,
                description: t.description,
                parameters: t.parameters || { type: 'object', properties: {} },
            },
        }));
        payload.tool_choice = 'auto';
    }
    return payload;
}

function parseOpenAiResponse(data) {
    const choice = data?.choices?.[0];
    if (!choice || !choice.message) {
        throw new Error(`OpenAI 兼容接口未返回有效回复：${JSON.stringify(data || {}).slice(0, 180)}`);
    }
    const msg = choice.message;
    const rawToolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
    const toolCalls = rawToolCalls.map((tc, idx) => ({
        id: tc.id || `tc_${Date.now()}_${idx}`,
        name: tc.function?.name || tc.name || '',
        arguments: _safeJsonParse(tc.function?.arguments || tc.arguments || '{}', {}),
    })).filter(tc => tc.name);

    return {
        text: typeof msg.content === 'string' ? msg.content : '',
        toolCalls,
        usage: data?.usage || null,
        finishReason: choice.finish_reason || 'stop',
    };
}

function _parseDataUrl(dataUrl) {
    const m = String(dataUrl || '').match(/^data:([^;]+);base64,(.+)$/);
    if (!m) return null;
    return { mimeType: m[1], base64: m[2] };
}

function buildAnthropicPayload({ config, messages, tools = [], temperature }) {
    const systemParts = [];
    const anthropicMessages = [];

    for (const msg of messages) {
        if (msg.role === 'system') {
            systemParts.push(typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content));
            continue;
        }
        if (msg.role === 'assistant') {
            const blocks = [];
            if (msg.content) blocks.push({ type: 'text', text: String(msg.content) });
            if (Array.isArray(msg.toolCalls)) {
                for (const tc of msg.toolCalls) {
                    blocks.push({
                        type: 'tool_use',
                        id: tc.id,
                        name: tc.name,
                        input: tc.arguments && typeof tc.arguments === 'object' ? tc.arguments : {},
                    });
                }
            }
            anthropicMessages.push({ role: 'assistant', content: blocks.length ? blocks : [{ type: 'text', text: '' }] });
            continue;
        }
        if (msg.role === 'tool') {
            const toolResultBlock = {
                type: 'tool_result',
                tool_use_id: msg.toolCallId || msg.tool_call_id,
                content: typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content ?? {}),
            };
            const prev = anthropicMessages[anthropicMessages.length - 1];
            if (prev && prev.role === 'user' && Array.isArray(prev.content) && prev.content[0]?.type === 'tool_result') {
                prev.content.push(toolResultBlock);
            } else {
                anthropicMessages.push({ role: 'user', content: [toolResultBlock] });
            }
            continue;
        }
        if (typeof msg.content === 'string') {
            anthropicMessages.push({ role: 'user', content: msg.content });
        } else if (Array.isArray(msg.content)) {
            const blocks = msg.content.map(part => {
                if (part?.type === 'image' && part.dataUrl) {
                    const parsed = _parseDataUrl(part.dataUrl);
                    if (parsed) {
                        return { type: 'image', source: { type: 'base64', media_type: parsed.mimeType, data: parsed.base64 } };
                    }
                }
                return { type: 'text', text: String(part?.text || '') };
            });
            anthropicMessages.push({ role: 'user', content: blocks });
        }
    }

    const payload = {
        model: config.model,
        max_tokens: 4096,
        messages: anthropicMessages,
        temperature: temperature !== undefined ? temperature : config.temperature,
    };
    if (systemParts.length) {
        payload.system = systemParts.join('\n\n');
    }
    if (Array.isArray(tools) && tools.length > 0) {
        payload.tools = tools.map(t => ({
            name: t.name,
            description: t.description,
            input_schema: t.parameters || { type: 'object', properties: {} },
        }));
    }
    return payload;
}

function parseAnthropicResponse(data) {
    const blocks = Array.isArray(data?.content) ? data.content : [];
    const texts = [];
    const toolCalls = [];
    for (const block of blocks) {
        if (block?.type === 'text' && block.text) texts.push(block.text);
        if (block?.type === 'tool_use' && block.name) {
            toolCalls.push({
                id: block.id || `tc_${Date.now()}_${toolCalls.length}`,
                name: block.name,
                arguments: block.input && typeof block.input === 'object' ? block.input : {},
            });
        }
    }
    return {
        text: texts.join('\n'),
        toolCalls,
        usage: data?.usage || null,
        finishReason: data?.stop_reason || 'end_turn',
    };
}

async function _callOpenAiCompatible({ config, messages, tools, timeoutMs, fetchImpl }) {
    const baseUrl = normalizeBaseUrl(config.baseUrl, 'openai');
    if (!baseUrl) throw new Error('尚未配置 API Base URL');
    const url = `${baseUrl}/chat/completions`;
    const headers = { 'Content-Type': 'application/json' };
    if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;

    const payload = buildOpenAiPayload({ config, messages, tools });
    const res = await _fetchWithTimeout(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
    }, timeoutMs, fetchImpl);

    const rawBody = await res.text();
    let json = null;
    try { json = JSON.parse(rawBody); } catch (_) {}

    if (!res.ok) {
        const errMsg = json?.error?.message || json?.message || rawBody.slice(0, 260) || `HTTP ${res.status}`;
        throw new Error(redactSecrets(`接口错误 (${res.status}): ${errMsg}`, [config.apiKey]));
    }
    return parseOpenAiResponse(json || {});
}

async function _callAnthropic({ config, messages, tools, timeoutMs, fetchImpl }) {
    const baseUrl = normalizeBaseUrl(config.baseUrl, 'anthropic') || 'https://api.anthropic.com/v1';
    const url = `${baseUrl}/messages`;
    const headers = {
        'Content-Type': 'application/json',
        'anthropic-version': '2023-06-01',
    };
    if (config.apiKey) headers['x-api-key'] = config.apiKey;

    const payload = buildAnthropicPayload({ config, messages, tools });
    const res = await _fetchWithTimeout(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
    }, timeoutMs, fetchImpl);

    const rawBody = await res.text();
    let json = null;
    try { json = JSON.parse(rawBody); } catch (_) {}

    if (!res.ok) {
        const errMsg = json?.error?.message || json?.message || rawBody.slice(0, 260) || `HTTP ${res.status}`;
        throw new Error(redactSecrets(`Anthropic 错误 (${res.status}): ${errMsg}`, [config.apiKey]));
    }
    return parseAnthropicResponse(json || {});
}

function _toGeminiSchema(schema) {
    if (!schema || typeof schema !== 'object') return { type: 'OBJECT', properties: {} };
    if (Array.isArray(schema)) return schema.map(item => _toGeminiSchema(item));
    const typeMap = {
        object: 'OBJECT',
        string: 'STRING',
        number: 'NUMBER',
        integer: 'INTEGER',
        boolean: 'BOOLEAN',
        array: 'ARRAY',
    };
    const next = { ...schema };
    if (typeof next.type === 'string') {
        next.type = typeMap[next.type.toLowerCase()] || next.type.toUpperCase();
    }
    if (next.properties && typeof next.properties === 'object') {
        const mappedProps = {};
        for (const [k, v] of Object.entries(next.properties)) {
            mappedProps[k] = _toGeminiSchema(v);
        }
        next.properties = mappedProps;
    }
    if (next.items) {
        next.items = _toGeminiSchema(next.items);
    }
    return next;
}

async function _callGeminiNative({ config, messages, tools, deps = {} }) {
    const keys = config.effectiveKeys || (config.apiKey ? [config.apiKey] : []);
    if (!keys.length) throw new Error('尚未配置 Gemini API Key');

    const { GoogleGenAI } = deps.GoogleGenAIModule || require('@google/genai');
    const systemTexts = messages.filter(m => m.role === 'system').map(m => m.content).filter(Boolean);
    const contents = [];

    for (const msg of messages) {
        if (msg.role === 'system') continue;
        if (msg.role === 'assistant') {
            const parts = [];
            if (msg.content) parts.push({ text: String(msg.content) });
            if (Array.isArray(msg.toolCalls)) {
                for (const tc of msg.toolCalls) {
                    parts.push({ functionCall: { name: tc.name, args: tc.arguments || {} } });
                }
            }
            contents.push({ role: 'model', parts: parts.length ? parts : [{ text: '' }] });
            continue;
        }
        if (msg.role === 'tool') {
            const part = {
                functionResponse: {
                    name: msg.toolName || 'tool',
                    response: typeof msg.content === 'object' ? msg.content : _safeJsonParse(msg.content, { result: String(msg.content) }),
                },
            };
            const prev = contents[contents.length - 1];
            if (prev && prev.role === 'user' && Array.isArray(prev.parts) && prev.parts[0]?.functionResponse) {
                prev.parts.push(part);
            } else {
                contents.push({ role: 'user', parts: [part] });
            }
            continue;
        }
        const parts = [];
        if (typeof msg.content === 'string') {
            parts.push({ text: msg.content });
        } else if (Array.isArray(msg.content)) {
            for (const p of msg.content) {
                if (p?.type === 'image' && p.dataUrl) {
                    const parsed = _parseDataUrl(p.dataUrl);
                    if (parsed) parts.push({ inlineData: { mimeType: parsed.mimeType, data: parsed.base64 } });
                } else if (p?.text) {
                    parts.push({ text: String(p.text) });
                }
            }
        }
        contents.push({ role: 'user', parts });
    }

    const genConfig = {
        temperature: config.temperature ?? 0.2,
    };
    if (systemTexts.length) {
        genConfig.systemInstruction = systemTexts.join('\n\n');
    }
    if (Array.isArray(tools) && tools.length > 0) {
        genConfig.tools = [{
            functionDeclarations: tools.map(t => ({
                name: t.name,
                description: t.description,
                parameters: _toGeminiSchema(t.parameters),
            })),
        }];
    }

    let lastError = null;
    for (const apiKey of keys) {
        try {
            const ai = new GoogleGenAI({ apiKey });
            const resp = await ai.models.generateContent({
                model: config.model || 'gemini-2.5-flash',
                contents,
                config: genConfig,
            });
            const fnCalls = Array.isArray(resp?.functionCalls)
                ? resp.functionCalls
                : (resp?.candidates?.[0]?.content?.parts || [])
                    .filter(p => p?.functionCall?.name)
                    .map(p => p.functionCall);
            const toolCalls = fnCalls.map((fc, idx) => ({
                id: `gem_tc_${Date.now()}_${idx}`,
                name: fc.name,
                arguments: fc.args && typeof fc.args === 'object' ? fc.args : {},
            }));
            return {
                text: String(resp?.text || ''),
                toolCalls,
                usage: resp?.usageMetadata || null,
                finishReason: 'stop',
            };
        } catch (err) {
            lastError = err;
        }
    }
    throw new Error(redactSecrets(`Gemini 调用失败: ${lastError?.message || '未知错误'}`, keys));
}

async function probeLocalOllama(baseUrl = 'http://127.0.0.1:11434/v1', fetchImpl = globalThis.fetch) {
    if (typeof fetchImpl !== 'function') return { available: false, reason: 'no_fetch' };
    let origin = 'http://127.0.0.1:11434';
    try {
        const u = new URL(baseUrl);
        if (!isLoopbackUrl(baseUrl)) return { available: false, reason: 'not_loopback' };
        origin = u.origin;
    } catch (_) {
        return { available: false, reason: 'invalid_url' };
    }
    const now = Date.now();
    const cached = _ollamaProbeCache.get(origin);
    if (cached && now - cached.ts < 15000) {
        return cached.result;
    }
    try {
        const res = await _fetchWithTimeout(`${origin}/api/tags`, { method: 'GET' }, 700, fetchImpl);
        if (res.ok) {
            const json = await res.json().catch(() => ({}));
            const models = Array.isArray(json?.models) ? json.models.map(m => m.name).filter(Boolean) : [];
            const result = { available: true, origin, models };
            _ollamaProbeCache.set(origin, { ts: now, result });
            return result;
        }
    } catch (_) {}
    const failRes = { available: false, origin, models: [] };
    _ollamaProbeCache.set(origin, { ts: now, result: failRes });
    return failRes;
}

async function generateAgentTurn({ config = null, messages = [], tools = [], timeoutMs = DEFAULT_TIMEOUT_MS, deps = {} }) {
    const runtimeCfg = config?.isConfigured !== undefined ? config : resolveRuntimeLlmConfig(config, deps);
    if (!runtimeCfg.isConfigured) {
        throw new Error('尚未配置可用的 AI 大模型（请启动本地 Ollama，或手动配置兼容接口）');
    }
    assertEndpointAllowed(runtimeCfg, runtimeCfg.protocol === 'gemini' ? '' : runtimeCfg.baseUrl);
    const fetchImpl = deps.fetchImpl || globalThis.fetch;

    const outgoingMessages = !isLoopbackUrl(runtimeCfg.baseUrl)
        ? (deps.privacySession || createPathRedactionSession()).sanitizeMessages(messages)
        : messages;

    if (runtimeCfg.protocol === 'anthropic') {
        return _callAnthropic({ config: runtimeCfg, messages: outgoingMessages, tools, timeoutMs, fetchImpl });
    }
    if (runtimeCfg.protocol === 'gemini') {
        return _callGeminiNative({ config: runtimeCfg, messages: outgoingMessages, tools, deps });
    }
    return _callOpenAiCompatible({ config: runtimeCfg, messages: outgoingMessages, tools, timeoutMs, fetchImpl });
}

async function listAvailableModels(overrideConfig = null, deps = {}) {
    const runtimeCfg = resolveRuntimeLlmConfig(overrideConfig, deps);
    const preset = PROVIDER_PRESETS[runtimeCfg.providerPreset] || PROVIDER_PRESETS.openai_relay;
    const fetchImpl = deps.fetchImpl || globalThis.fetch;

    if (runtimeCfg.privacyMode === PRIVACY_MODES.LOCAL_STRICT && !isLoopbackUrl(runtimeCfg.baseUrl)) {
        return {
            ok: true,
            source: 'local-privacy-guarded',
            privacyBlocked: true,
            models: preset.suggestedModels || [],
        };
    }

    if (runtimeCfg.protocol === 'gemini') {
        return {
            ok: true,
            source: 'preset',
            models: preset.suggestedModels || ['gemini-2.5-flash', 'gemini-2.5-pro'],
        };
    }

    const baseUrl = normalizeBaseUrl(runtimeCfg.baseUrl || preset.defaultBaseUrl, runtimeCfg.protocol);
    if (!baseUrl) {
        return { ok: true, source: 'preset', models: preset.suggestedModels || [] };
    }

    try {
        const headers = runtimeCfg.protocol === 'anthropic'
            ? { 'x-api-key': runtimeCfg.apiKey || '', 'anthropic-version': '2023-06-01' }
            : (runtimeCfg.apiKey ? { Authorization: `Bearer ${runtimeCfg.apiKey}` } : {});
        const res = await _fetchWithTimeout(`${baseUrl}/models`, { method: 'GET', headers }, 12000, fetchImpl);
        if (res.ok) {
            const json = await res.json();
            const list = Array.isArray(json?.data)
                ? json.data.map(m => m.id).filter(Boolean)
                : (Array.isArray(json?.models) ? json.models.map(m => m.name || m.id).filter(Boolean) : []);
            if (list.length > 0) {
                return { ok: true, source: 'remote', models: [...new Set(list)].slice(0, 120) };
            }
        }
    } catch (_) {}

    // Ollama native /api/tags fallback
    if (runtimeCfg.providerPreset === 'ollama') {
        try {
            const origin = new URL(baseUrl).origin;
            const res = await _fetchWithTimeout(`${origin}/api/tags`, { method: 'GET' }, 8000, fetchImpl);
            if (res.ok) {
                const json = await res.json();
                const list = Array.isArray(json?.models) ? json.models.map(m => m.name).filter(Boolean) : [];
                if (list.length > 0) {
                    return { ok: true, source: 'ollama', models: list };
                }
            }
        } catch (_) {}
    }

    return { ok: true, source: 'preset', models: preset.suggestedModels || [] };
}

async function testAiAgentConnection(overrideConfig = null, deps = {}) {
    const startedAt = Date.now();
    const runtimeCfg = resolveRuntimeLlmConfig(overrideConfig, deps);
    if (!runtimeCfg.isConfigured) {
        return {
            ok: false,
            latencyMs: 0,
            error: '请先填写完整模型名称与 API Key（本地 Ollama 需确保填写地址与模型名）',
        };
    }

    try {
        const result = await generateAgentTurn({
            config: runtimeCfg,
            messages: [
                { role: 'system', content: 'You are a concise assistant. Reply briefly with "OK".' },
                { role: 'user', content: 'Connection check: reply OK.' },
            ],
            tools: [],
            timeoutMs: 25000,
            deps,
        });
        return {
            ok: true,
            latencyMs: Date.now() - startedAt,
            protocol: runtimeCfg.protocol,
            model: runtimeCfg.model,
            preview: String(result.text || '').trim().slice(0, 80) || 'OK',
        };
    } catch (err) {
        return {
            ok: false,
            latencyMs: Date.now() - startedAt,
            protocol: runtimeCfg.protocol,
            model: runtimeCfg.model,
            error: redactSecrets(err.message || '连接测试失败', runtimeCfg.effectiveKeys),
        };
    }
}

module.exports = {
    resolveRuntimeLlmConfig,
    buildOpenAiPayload,
    parseOpenAiResponse,
    buildAnthropicPayload,
    parseAnthropicResponse,
    generateAgentTurn,
    probeLocalOllama,
    listAvailableModels,
    testAiAgentConnection,
};
