const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { loadAiAgentConfig, redactSecrets } = require('./aiAgentSettings');
const { resolveRuntimeLlmConfig } = require('./aiAgentLlm');

async function _convertToWav16k(inputPath, wavPath) {
    const ffmpegService = require('./ffmpeg');
    await ffmpegService.runCommand('ffmpeg', ['-y', '-i', inputPath, '-ar', '16000', '-ac', '1', '-f', 'wav', wavPath], { timeout: 45000 });
    return wavPath;
}

async function _transcribeWithOpenAiEndpoint({ audioPath, mimeType, baseUrl, apiKey, model, language, fetchImpl = globalThis.fetch }) {
    if (typeof fetchImpl !== 'function') {
        throw new Error('当前环境不支持 fetch 语音转录');
    }
    const cleanBase = String(baseUrl || '').replace(/\/+$/, '');
    if (!cleanBase) throw new Error('未配置 Whisper API 地址');
    const url = /\/audio\/transcriptions$/i.test(cleanBase) ? cleanBase : `${cleanBase}/audio/transcriptions`;
    const buffer = fs.readFileSync(audioPath);
    const fileName = path.basename(audioPath);

    const form = new FormData();
    form.append('file', new Blob([buffer], { type: mimeType || 'audio/wav' }), fileName);
    form.append('model', model || 'whisper-1');
    if (language && language !== 'auto') {
        form.append('language', language);
    }

    const headers = {};
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
    try {
        const res = await fetchImpl(url, {
            method: 'POST',
            headers,
            body: form,
            signal: controller.signal,
        });
        const rawText = await res.text();
        let json = null;
        try { json = JSON.parse(rawText); } catch (_) {}
        if (!res.ok) {
            const msg = json?.error?.message || json?.message || rawText.slice(0, 220) || `HTTP ${res.status}`;
            throw new Error(redactSecrets(`语音接口错误 (${res.status}): ${msg}`, [apiKey]));
        }
        const text = String(json?.text || json?.results?.text || rawText || '').trim();
        return { text, provider: 'openai_whisper' };
    } finally {
        clearTimeout(timer);
    }
}

async function transcribeVoiceBuffer({ fileBuffer, fileName = 'voice.webm', mimeType = 'audio/webm', language = 'auto', deps = {} }) {
    if (!fileBuffer || !Buffer.byteLength(fileBuffer)) {
        throw new Error('未收到有效录音数据');
    }

    const settingsService = deps.settingsService || require('./settings');
    const cloudTranscription = deps.cloudTranscription || require('./cloudTranscription');
    const localFasterWhisper = deps.localFasterWhisper || (() => {
        try { return require('./localFasterWhisper'); } catch (_) { return null; }
    })();

    const agentCfg = deps.agentConfig || loadAiAgentConfig(deps);
    const runtimeLlm = resolveRuntimeLlmConfig(agentCfg, deps);
    const tmpDir = settingsService.getSecureTmpDir('videokit_voice');
    fs.mkdirSync(tmpDir, { recursive: true });

    const safeExt = path.extname(String(fileName || 'voice.webm')) || '.webm';
    const rawPath = path.join(tmpDir, `mic_${crypto.randomUUID()}${safeExt}`);
    const wavPath = path.join(tmpDir, `mic_${crypto.randomUUID()}.wav`);
    const cleanupPaths = [rawPath, wavPath];

    fs.writeFileSync(rawPath, Buffer.from(fileBuffer));

    const langParam = language && language !== 'auto'
        ? language
        : (agentCfg.voiceLanguage && agentCfg.voiceLanguage !== 'auto' ? agentCfg.voiceLanguage : 'zh');

    const baseTranscriptionCfg = settingsService.loadTranscriptionProviders?.() || { providers: {} };
    const hasAsrCloudKeys = Object.values(baseTranscriptionCfg.providers || {}).some(p => Array.isArray(p?.keys) && p.keys.length > 0);
    const hasLocalWhisper = Boolean(localFasterWhisper?.isLocalWhisperInstalledSync?.());

    const explicitWhisperUrl = agentCfg.whisperBaseUrl || '';
    const explicitWhisperKey = agentCfg.whisperApiKey || '';
    const canReuseLlmWhisper = (
        runtimeLlm.protocol === 'openai'
        && ['openai', 'openai_relay', 'custom'].includes(runtimeLlm.providerPreset)
        && Boolean(runtimeLlm.baseUrl && runtimeLlm.apiKey)
    );

    const openAiWhisperCfg = (explicitWhisperUrl || explicitWhisperKey)
        ? {
            baseUrl: explicitWhisperUrl || runtimeLlm.baseUrl || 'https://api.openai.com/v1',
            apiKey: explicitWhisperKey || runtimeLlm.apiKey,
            model: agentCfg.whisperModel || 'whisper-1',
        }
        : (canReuseLlmWhisper
            ? {
                baseUrl: runtimeLlm.baseUrl,
                apiKey: runtimeLlm.apiKey,
                model: agentCfg.whisperModel || 'whisper-1',
            }
            : null);

    const strategies = [];
    const voiceEngine = agentCfg.voiceEngine || 'auto';
    if (voiceEngine === 'openai_whisper') {
        if (openAiWhisperCfg) strategies.push('openai_whisper');
        if (hasAsrCloudKeys || hasLocalWhisper) strategies.push('asr_provider');
    } else if (voiceEngine === 'asr_provider') {
        if (hasAsrCloudKeys || hasLocalWhisper) strategies.push('asr_provider');
        if (openAiWhisperCfg) strategies.push('openai_whisper');
    } else {
        if (explicitWhisperKey && openAiWhisperCfg) {
            strategies.push('openai_whisper');
            if (hasAsrCloudKeys || hasLocalWhisper) strategies.push('asr_provider');
        } else {
            if (hasAsrCloudKeys || hasLocalWhisper) strategies.push('asr_provider');
            if (openAiWhisperCfg) strategies.push('openai_whisper');
        }
    }

    if (!strategies.length) {
        try { cleanupPaths.forEach(p => fs.existsSync(p) && fs.unlinkSync(p)); } catch (_) {}
        const err = new Error('未检测到可用的语音识别服务（请在「设置 → 云端转录服务 / AI Agent 设置」中配置 Groq / Deepgram / Whisper Key，或启用本地离线 Whisper）');
        err.code = 'NO_STT_PROVIDER';
        throw err;
    }

    try {
        let wavReadyPath = rawPath;
        if (!/\.wav$/i.test(rawPath) && strategies.includes('asr_provider')) {
            try {
                const converter = deps.convertToWavFn || _convertToWav16k;
                wavReadyPath = await converter(rawPath, wavPath);
            } catch (convErr) {
                console.warn('[AiAgentVoice] WAV normalize skipped:', convErr.message);
            }
        }

        const errors = [];
        for (const strategy of strategies) {
            try {
                if (strategy === 'asr_provider') {
                    const effectiveCfg = {
                        ...baseTranscriptionCfg,
                        primary: hasAsrCloudKeys ? (baseTranscriptionCfg.primary || 'groq') : 'local_whisper',
                    };
                    const jsonPath = path.join(tmpDir, `${crypto.randomUUID()}.json`);
                    const txtPath = path.join(tmpDir, `${crypto.randomUUID()}.txt`);
                    cleanupPaths.push(jsonPath, txtPath);
                    const result = await cloudTranscription.transcribeWithFallback(
                        wavReadyPath,
                        effectiveCfg,
                        langParam,
                        jsonPath,
                        txtPath,
                        2,
                        null,
                        null,
                        { musicMode: false }
                    );
                    const text = String(result?.fullText || '').trim();
                    if (text) {
                        return { ok: true, text, provider: result.provider || 'asr_provider' };
                    }
                    errors.push('转录结果为空（未检测到清晰语音）');
                } else if (strategy === 'openai_whisper' && openAiWhisperCfg) {
                    const targetAudio = fs.existsSync(wavPath) ? wavPath : rawPath;
                    const targetMime = fs.existsSync(wavPath) ? 'audio/wav' : mimeType;
                    const res = await _transcribeWithOpenAiEndpoint({
                        audioPath: targetAudio,
                        mimeType: targetMime,
                        ...openAiWhisperCfg,
                        language: langParam,
                        fetchImpl: deps.fetchImpl,
                    });
                    if (res.text) {
                        return { ok: true, text: res.text, provider: res.provider };
                    }
                    errors.push('Whisper 返回文本为空');
                }
            } catch (err) {
                errors.push(redactSecrets(err.message || String(err), [openAiWhisperCfg?.apiKey]));
            }
        }

        throw new Error(errors.join('；') || '未能识别到清晰语音，请靠近麦克风重试');
    } finally {
        for (const p of cleanupPaths) {
            try { if (p && fs.existsSync(p)) fs.unlinkSync(p); } catch (_) {}
        }
    }
}

module.exports = {
    transcribeVoiceBuffer,
};
