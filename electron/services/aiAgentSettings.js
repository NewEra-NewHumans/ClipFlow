const fs = require('fs');
const path = require('path');

const SETTINGS_FILENAME = 'ai_agent_settings.json';
const ENC_PREFIX = 'enc:v1:';
const { PRIVACY_MODES, isLoopbackUrl } = require('./aiPrivacyGuard');

const PROVIDER_PRESETS = {
    openai_relay: {
        id: 'openai_relay',
        label: 'OpenAI 兼容中转 / OneAPI / NewAPI',
        protocol: 'openai',
        defaultBaseUrl: 'https://api.openai.com/v1',
        defaultModel: 'gpt-4.1-mini',
        apiKeyOptional: false,
        suggestedModels: ['gpt-4.1-mini', 'gpt-4.1', 'gpt-4o', 'claude-sonnet-4-5', 'deepseek-chat', 'qwen-plus'],
    },
    openai: {
        id: 'openai',
        label: 'OpenAI 官方 (GPT)',
        protocol: 'openai',
        defaultBaseUrl: 'https://api.openai.com/v1',
        defaultModel: 'gpt-4.1-mini',
        apiKeyOptional: false,
        suggestedModels: ['gpt-4.1-mini', 'gpt-4.1', 'gpt-4o', 'gpt-4o-mini', 'o4-mini'],
    },
    anthropic: {
        id: 'anthropic',
        label: 'Anthropic 官方 (Claude)',
        protocol: 'anthropic',
        defaultBaseUrl: 'https://api.anthropic.com/v1',
        defaultModel: 'claude-sonnet-4-5',
        apiKeyOptional: false,
        suggestedModels: ['claude-sonnet-4-5', 'claude-3-7-sonnet-latest', 'claude-3-5-haiku-latest'],
    },
    deepseek: {
        id: 'deepseek',
        label: 'DeepSeek 官方',
        protocol: 'openai',
        defaultBaseUrl: 'https://api.deepseek.com/v1',
        defaultModel: 'deepseek-chat',
        apiKeyOptional: false,
        suggestedModels: ['deepseek-chat', 'deepseek-reasoner'],
    },
    qwen: {
        id: 'qwen',
        label: '通义千问 Qwen (阿里云百炼)',
        protocol: 'openai',
        defaultBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
        defaultModel: 'qwen-plus',
        apiKeyOptional: false,
        suggestedModels: ['qwen-plus', 'qwen-max', 'qwen-turbo', 'qwen-vl-max'],
    },
    gemini_native: {
        id: 'gemini_native',
        label: 'Gemini (复用软件内置或独立 Key)',
        protocol: 'gemini',
        defaultBaseUrl: '',
        defaultModel: 'gemini-2.5-flash',
        apiKeyOptional: true,
        suggestedModels: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-3.5-flash-lite', 'gemini-3-flash'],
    },
    ollama: {
        id: 'ollama',
        label: '本地 Ollama (本机大模型 / 免 Key)',
        protocol: 'openai',
        defaultBaseUrl: 'http://127.0.0.1:11434/v1',
        defaultModel: 'qwen2.5:14b',
        apiKeyOptional: true,
        suggestedModels: ['qwen2.5:14b', 'qwen2.5:7b', 'llama3.1:8b', 'gemma3:12b'],
    },
    custom: {
        id: 'custom',
        label: '自定义 (OpenAI / Anthropic 兼容)',
        protocol: 'openai',
        defaultBaseUrl: '',
        defaultModel: '',
        apiKeyOptional: false,
        suggestedModels: [],
    },
};

function _getDefaultSafeStorage() {
    try {
        const electron = require('electron');
        return electron?.safeStorage || null;
    } catch (_) {
        return null;
    }
}

function _getDefaultBackendDir() {
    const settingsService = require('./settings');
    return settingsService.getBackendDir();
}

function encryptSecret(plainText, safeStorage = _getDefaultSafeStorage()) {
    const raw = String(plainText || '').trim();
    if (!raw) return '';
    try {
        if (safeStorage && typeof safeStorage.isEncryptionAvailable === 'function' && safeStorage.isEncryptionAvailable()) {
            const encrypted = safeStorage.encryptString(raw);
            return ENC_PREFIX + Buffer.from(encrypted).toString('base64');
        }
    } catch (err) {
        console.warn('[AiAgentSettings] safeStorage encrypt failed, fallback plain:', err.message);
    }
    return raw;
}

function decryptSecret(storedText, safeStorage = _getDefaultSafeStorage()) {
    const raw = String(storedText || '').trim();
    if (!raw) return '';
    if (!raw.startsWith(ENC_PREFIX)) return raw;
    try {
        if (safeStorage && typeof safeStorage.decryptString === 'function') {
            const buf = Buffer.from(raw.slice(ENC_PREFIX.length), 'base64');
            return String(safeStorage.decryptString(buf) || '').trim();
        }
    } catch (err) {
        console.warn('[AiAgentSettings] safeStorage decrypt failed:', err.message);
    }
    return '';
}

function maskSecret(secret) {
    const raw = String(secret || '').trim();
    if (!raw) return '';
    if (raw.length <= 8) return `${raw.slice(0, 2)}***${raw.slice(-2)}`;
    return `${raw.slice(0, 6)}...${raw.slice(-4)}`;
}

/**
 * Redacts configured API keys and bearer tokens from text before returning or logging errors.
 */
function redactSecrets(text, secrets = []) {
    let out = String(text || '');
    for (const secret of Array.isArray(secrets) ? secrets : [secrets]) {
        const trimmed = String(secret || '').trim();
        if (trimmed && trimmed.length >= 6) {
            out = out.split(trimmed).join('[REDACTED_KEY]');
        }
    }
    out = out.replace(/(Bearer\s+)[A-Za-z0-9._\-]{10,}/gi, '$1[REDACTED_KEY]');
    out = out.replace(/\b(sk-[A-Za-z0-9_\-]{10,}|AIza[0-9A-Za-z_\-]{15,})\b/g, '[REDACTED_KEY]');
    return out;
}

/**
 * Validates and normalizes an LLM API base URL. Allows localhost/127.0.0.1 for local Ollama/relays.
 */
function normalizeBaseUrl(rawUrl, protocol = 'openai') {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed) return '';
    let parsed;
    try {
        parsed = new URL(trimmed);
    } catch (_) {
        throw new Error(`API 地址格式无效：${trimmed}（请填写以 http:// 或 https:// 开头的完整地址）`);
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) {
        throw new Error(`不支持的协议：${parsed.protocol}，仅支持 http:// 或 https://`);
    }
    if (parsed.username || parsed.password) {
        throw new Error('API 地址中不允许嵌入用户名或密码');
    }
    let cleanPath = parsed.pathname.replace(/\/+$/, '');
    if (protocol === 'openai') {
        cleanPath = cleanPath.replace(/\/chat\/completions$/i, '');
    } else if (protocol === 'anthropic') {
        cleanPath = cleanPath.replace(/\/messages$/i, '');
    }
    return `${parsed.origin}${cleanPath}`;
}

function getDefaultAiAgentConfig() {
    const preset = PROVIDER_PRESETS.ollama;
    return {
        providerPreset: preset.id,
        protocol: preset.protocol,
        baseUrl: preset.defaultBaseUrl,
        apiKey: '',
        model: preset.defaultModel,
        visionModel: '',
        temperature: 0.2,
        maxToolSteps: 8,
        startupMode: 'remember',
        privacyMode: PRIVACY_MODES.LOCAL_STRICT,
        voiceEngine: 'auto',
        voiceLanguage: 'auto',
        whisperBaseUrl: '',
        whisperApiKey: '',
        whisperModel: 'whisper-1',
    };
}

function normalizeAiAgentConfig(input = {}, previous = null) {
    const base = { ...getDefaultAiAgentConfig(), ...(previous || {}) };
    const presetId = PROVIDER_PRESETS[input.providerPreset] ? input.providerPreset : base.providerPreset;
    const preset = PROVIDER_PRESETS[presetId] || PROVIDER_PRESETS.openai_relay;

    const allowedProtocols = new Set(['openai', 'anthropic', 'gemini']);
    const protocol = input.protocol && allowedProtocols.has(input.protocol)
        ? input.protocol
        : (presetId === 'custom' ? (base.protocol || 'openai') : preset.protocol);

    const rawBaseUrl = input.baseUrl !== undefined ? String(input.baseUrl).trim() : (base.baseUrl || preset.defaultBaseUrl);
    const normalizedBaseUrl = rawBaseUrl ? normalizeBaseUrl(rawBaseUrl, protocol) : '';

    const explicitPrivacy = [PRIVACY_MODES.LOCAL_STRICT, PRIVACY_MODES.CLOUD_REDACTED].includes(input.privacyMode)
        ? input.privacyMode
        : null;
    const isSwitchingToCloudPreset = Boolean(
        input.providerPreset
        && input.providerPreset !== 'ollama'
        && (!normalizedBaseUrl || !isLoopbackUrl(normalizedBaseUrl))
    );
    const privacyMode = explicitPrivacy
        || (isSwitchingToCloudPreset ? PRIVACY_MODES.CLOUD_REDACTED : (base.privacyMode || PRIVACY_MODES.LOCAL_STRICT));

    const tempNum = Number(input.temperature !== undefined ? input.temperature : base.temperature);
    const temperature = Number.isFinite(tempNum) ? Math.min(1.5, Math.max(0, tempNum)) : 0.2;

    const stepsNum = Number(input.maxToolSteps !== undefined ? input.maxToolSteps : base.maxToolSteps);
    const maxToolSteps = Number.isFinite(stepsNum) ? Math.min(15, Math.max(1, Math.round(stepsNum))) : 8;

    const startupMode = ['remember', 'agent', 'local'].includes(input.startupMode) ? input.startupMode : base.startupMode;
    const voiceEngine = ['auto', 'asr_provider', 'openai_whisper', 'webspeech'].includes(input.voiceEngine)
        ? input.voiceEngine
        : base.voiceEngine;

    const apiKey = input.apiKey !== undefined ? String(input.apiKey).trim() : String(base.apiKey || '').trim();
    const whisperApiKey = input.whisperApiKey !== undefined ? String(input.whisperApiKey).trim() : String(base.whisperApiKey || '').trim();
    const rawWhisperUrl = input.whisperBaseUrl !== undefined ? String(input.whisperBaseUrl).trim() : String(base.whisperBaseUrl || '').trim();
    const whisperBaseUrl = rawWhisperUrl ? normalizeBaseUrl(rawWhisperUrl, 'openai') : '';

    return {
        providerPreset: presetId,
        protocol,
        baseUrl: normalizedBaseUrl,
        apiKey,
        model: String(input.model !== undefined ? input.model : (base.model || preset.defaultModel)).trim(),
        visionModel: String(input.visionModel !== undefined ? input.visionModel : base.visionModel || '').trim(),
        temperature,
        maxToolSteps,
        startupMode,
        privacyMode,
        voiceEngine,
        voiceLanguage: String(input.voiceLanguage !== undefined ? input.voiceLanguage : base.voiceLanguage || 'auto').trim() || 'auto',
        whisperBaseUrl,
        whisperApiKey,
        whisperModel: String(input.whisperModel !== undefined ? input.whisperModel : base.whisperModel || 'whisper-1').trim() || 'whisper-1',
    };
}

function loadAiAgentConfig(deps = {}) {
    const backendDir = deps.backendDir || _getDefaultBackendDir();
    const safeStorage = deps.safeStorage !== undefined ? deps.safeStorage : _getDefaultSafeStorage();
    const filePath = path.join(backendDir, SETTINGS_FILENAME);
    try {
        if (!fs.existsSync(filePath)) {
            return getDefaultAiAgentConfig();
        }
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        const decrypted = {
            ...parsed,
            apiKey: decryptSecret(parsed.apiKeyEncrypted || parsed.apiKey || '', safeStorage),
            whisperApiKey: decryptSecret(parsed.whisperApiKeyEncrypted || parsed.whisperApiKey || '', safeStorage),
        };
        return normalizeAiAgentConfig(decrypted);
    } catch (err) {
        console.warn('[AiAgentSettings] failed to load config:', err.message);
        return getDefaultAiAgentConfig();
    }
}

function saveAiAgentConfig(input = {}, deps = {}) {
    const backendDir = deps.backendDir || _getDefaultBackendDir();
    const safeStorage = deps.safeStorage !== undefined ? deps.safeStorage : _getDefaultSafeStorage();
    const previous = loadAiAgentConfig({ backendDir, safeStorage });
    const next = normalizeAiAgentConfig(input, previous);
    const filePath = path.join(backendDir, SETTINGS_FILENAME);
    fs.mkdirSync(backendDir, { recursive: true });

    const persisted = {
        providerPreset: next.providerPreset,
        protocol: next.protocol,
        baseUrl: next.baseUrl,
        apiKeyEncrypted: encryptSecret(next.apiKey, safeStorage),
        model: next.model,
        visionModel: next.visionModel,
        temperature: next.temperature,
        maxToolSteps: next.maxToolSteps,
        startupMode: next.startupMode,
        privacyMode: next.privacyMode,
        voiceEngine: next.voiceEngine,
        voiceLanguage: next.voiceLanguage,
        whisperBaseUrl: next.whisperBaseUrl,
        whisperApiKeyEncrypted: encryptSecret(next.whisperApiKey, safeStorage),
        whisperModel: next.whisperModel,
        updatedAt: new Date().toISOString(),
    };
    fs.writeFileSync(filePath, JSON.stringify(persisted, null, 2), 'utf8');
    return next;
}

function getAiAgentPublicSummary(config, deps = {}) {
    const cfg = config || loadAiAgentConfig(deps);
    const preset = PROVIDER_PRESETS[cfg.providerPreset] || PROVIDER_PRESETS.openai_relay;
    let hasGeminiFallback = false;
    try {
        const settingsService = deps.settingsService || require('./settings');
        const gKeys = settingsService.loadGeminiKeys?.();
        hasGeminiFallback = Array.isArray(gKeys?.keys) && gKeys.keys.length > 0;
    } catch (_) {}

    const configured = cfg.protocol === 'gemini'
        ? Boolean(cfg.apiKey || hasGeminiFallback)
        : (cfg.providerPreset === 'ollama' ? Boolean(cfg.baseUrl && cfg.model) : Boolean(cfg.baseUrl && cfg.apiKey && cfg.model));

    const isLocalStrict = cfg.privacyMode !== PRIVACY_MODES.CLOUD_REDACTED;
    return {
        providerPreset: cfg.providerPreset,
        providerLabel: preset.label,
        protocol: cfg.protocol,
        model: cfg.model,
        hasKey: Boolean(cfg.apiKey),
        keyPreview: maskSecret(cfg.apiKey),
        hasGeminiFallback,
        configured,
        startupMode: cfg.startupMode,
        privacyMode: cfg.privacyMode || PRIVACY_MODES.LOCAL_STRICT,
        isLocalStrict,
        privacyLabel: isLocalStrict ? '🔒 纯本地运行（禁止外传电脑信息）' : '🛡️ 脱敏云端（已隐去本地路径与用户名）',
        voiceEngine: cfg.voiceEngine,
    };
}

module.exports = {
    PROVIDER_PRESETS,
    PRIVACY_MODES,
    SETTINGS_FILENAME,
    encryptSecret,
    decryptSecret,
    maskSecret,
    redactSecrets,
    normalizeBaseUrl,
    getDefaultAiAgentConfig,
    normalizeAiAgentConfig,
    loadAiAgentConfig,
    saveAiAgentConfig,
    getAiAgentPublicSummary,
};
