'use strict';

/**
 * VideoKit Local Privacy Guard (`electron/services/aiPrivacyGuard.js`)
 *
 * Ensures computer filenames, Windows/macOS user directories, hostnames, LAN IPs,
 * and credentials stay strictly on this computer by default (`local_strict`),
 * and automatically anonymizes local paths with reversible session aliases if
 * the user explicitly opts into a redacted cloud API (`cloud_redacted`).
 */

const os = require('os');
const path = require('path');

const PRIVACY_MODES = Object.freeze({
    LOCAL_STRICT: 'local_strict',
    CLOUD_REDACTED: 'cloud_redacted',
});

function isLoopbackUrl(rawUrl) {
    const s = String(rawUrl || '').trim();
    if (!s) return false;
    try {
        const u = new URL(s);
        const h = String(u.hostname || '').toLowerCase();
        return h === '127.0.0.1' || h === 'localhost' || h === '::1' || h === '[::1]';
    } catch (_) {
        return false;
    }
}

function resolveEffectivePrivacyMode(config = null) {
    if (config && (config.privacyMode === PRIVACY_MODES.LOCAL_STRICT || config.privacyMode === PRIVACY_MODES.CLOUD_REDACTED)) {
        return config.privacyMode;
    }
    if (config && config.providerPreset && config.providerPreset !== 'ollama' && config.baseUrl && !isLoopbackUrl(config.baseUrl)) {
        return PRIVACY_MODES.CLOUD_REDACTED;
    }
    return PRIVACY_MODES.LOCAL_STRICT;
}

function assertEndpointAllowed(config = {}, targetUrl = '') {
    const mode = resolveEffectivePrivacyMode(config);
    const effectiveUrl = String(targetUrl || config?.baseUrl || '').trim();
    if (mode !== PRIVACY_MODES.LOCAL_STRICT) {
        return { allowed: true, mode, isLoopback: isLoopbackUrl(effectiveUrl) };
    }
    if (config?.protocol === 'gemini' || !effectiveUrl) {
        throw new Error('🔒 当前处于「纯本地隐私模式」：已拦截外网云端 API 请求，电脑信息不会外传。如需启用本地大模型，请选择本地 Ollama (127.0.0.1:11434)；或手动切换为「脱敏云端 API」。');
    }
    if (!isLoopbackUrl(effectiveUrl)) {
        throw new Error(`🔒 当前处于「纯本地隐私模式」：已拦截外发请求 (${effectiveUrl})，仅允许本机 Ollama (127.0.0.1 / localhost) 或离线内置规则引擎。`);
    }
    return { allowed: true, mode, isLoopback: true };
}

function createPathRedactionSession() {
    const realToAlias = new Map();
    const aliasToReal = new Map();
    let dirCounter = 0;

    function _getSysUsername() {
        try { return os.userInfo()?.username || ''; } catch (_) { return ''; }
    }
    function _getHostname() {
        try { return os.hostname() || ''; } catch (_) { return ''; }
    }

    function registerDirAlias(rawDir) {
        const clean = String(rawDir || '').trim().replace(/[\\/]+$/, '');
        if (!clean) return '<LOCAL_DIR>';
        if (realToAlias.has(clean)) return realToAlias.get(clean);
        dirCounter += 1;
        const alias = `[LOCAL_DIR_${dirCounter}]`;
        realToAlias.set(clean, alias);
        aliasToReal.set(alias, clean);
        return alias;
    }

    function sanitizePath(rawPath) {
        const clean = String(rawPath || '').trim();
        if (!clean) return '';
        const isAbsWin = /^[a-zA-Z]:[\\/]/.test(clean) || /^\\\\/.test(clean);
        const isAbsPosix = clean.startsWith('/');
        if (!isAbsWin && !isAbsPosix) return clean;
        const parsed = path.win32.test ? path.parse(clean) : path.parse(clean);
        const base = path.basename(clean);
        const dir = path.dirname(clean);
        if (!dir || dir === '.' || dir === clean) {
            return registerDirAlias(clean);
        }
        const alias = registerDirAlias(dir);
        return `${alias}/${base}`;
    }

    function sanitizeText(rawText) {
        let out = String(rawText || '');
        if (!out) return out;

        const user = _getSysUsername();
        const host = _getHostname();

        // Replace Windows / POSIX user home paths & local drive paths first
        out = out.replace(/([a-zA-Z]:\\[^\s"'<>|`,;]+|\\\\[A-Za-z0-9_.\-]+\\[^\s"'<>|`,;]+)/g, (m) => sanitizePath(m));
        out = out.replace(/(\/(?:Users|home|mnt|Volumes)\/[^\s"'<>|`,;]+)/g, (m) => sanitizePath(m));

        // Mask LAN IPv4 addresses
        out = out.replace(/\b(?:192\.168|10\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}\b/g, '[LOCAL_LAN_IP]');

        // Mask system username & machine hostname when non-trivial
        if (user && user.length >= 3) {
            const escapedUser = user.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            out = out.replace(new RegExp(`\\b${escapedUser}\\b`, 'gi'), '[LOCAL_USER]');
        }
        if (host && host.length >= 4 && !/^localhost$/i.test(host)) {
            const escapedHost = host.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            out = out.replace(new RegExp(`\\b${escapedHost}\\b`, 'gi'), '[LOCAL_PC]');
        }
        return out;
    }

    function sanitizeValue(val, depth = 0) {
        if (depth > 8 || val == null) return val;
        if (typeof val === 'string') return sanitizeText(val);
        if (Array.isArray(val)) return val.map(v => sanitizeValue(v, depth + 1));
        if (typeof val === 'object') {
            const res = {};
            for (const [k, v] of Object.entries(val)) {
                if (/path|dir|folder|file|video|audio|srt/i.test(k) && typeof v === 'string') {
                    res[k] = sanitizePath(v);
                } else {
                    res[k] = sanitizeValue(v, depth + 1);
                }
            }
            return res;
        }
        return val;
    }

    function restoreAliasesInText(rawText) {
        let out = String(rawText || '');
        for (const [alias, realDir] of aliasToReal.entries()) {
            out = out.split(alias).join(realDir);
        }
        return out;
    }

    function restoreAliasesInArgs(val, depth = 0) {
        if (depth > 6 || val == null) return val;
        if (typeof val === 'string') {
            let out = val.trim();
            for (const [alias, realDir] of aliasToReal.entries()) {
                if (out === alias) return realDir;
                if (out.startsWith(alias + '/') || out.startsWith(alias + '\\')) {
                    return path.join(realDir, out.slice(alias.length + 1));
                }
                out = out.split(alias).join(realDir);
            }
            return out;
        }
        if (Array.isArray(val)) return val.map(v => restoreAliasesInArgs(v, depth + 1));
        if (typeof val === 'object') {
            const res = {};
            for (const [k, v] of Object.entries(val)) {
                res[k] = restoreAliasesInArgs(v, depth + 1);
            }
            return res;
        }
        return val;
    }

    function sanitizeMessages(messages) {
        if (!Array.isArray(messages)) return messages;
        return messages.map(msg => {
            if (!msg || typeof msg !== 'object') return msg;
            if (typeof msg.content === 'string') {
                return { ...msg, content: sanitizeText(msg.content) };
            }
            if (Array.isArray(msg.content)) {
                return {
                    ...msg,
                    content: msg.content.map(part => {
                        if (part && part.type === 'text' && typeof part.text === 'string') {
                            return { ...part, text: sanitizeText(part.text) };
                        }
                        return part;
                    }),
                };
            }
            return msg;
        });
    }

    return {
        sanitizePath,
        sanitizeText,
        sanitizeValue,
        sanitizeMessages,
        restoreAliasesInText,
        restoreAliasesInArgs,
        getAliasCount: () => realToAlias.size,
    };
}

module.exports = {
    PRIVACY_MODES,
    isLoopbackUrl,
    resolveEffectivePrivacyMode,
    assertEndpointAllowed,
    createPathRedactionSession,
};
