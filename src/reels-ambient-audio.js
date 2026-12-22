/**
 * Reels 内置无缝循环环境音库 (Ambient Atmosphere Audio) & 路径解析器
 *
 * 与「🎵 配乐 (BGM)」深度融合：作为独立可叠加的氛围音轨，可单独使用或与人声、配乐、开场音效同时无损混音。
 * 统一服务于：配乐面板快捷试听、Preview V1 / V2 实时预览、Electron WYSIWYG / 传统 FFmpeg / 分层 / CLI 导出。
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.ReelsAmbientAudio = factory();
    }
}(typeof globalThis !== 'undefined' ? globalThis : window, function () {
    'use strict';

    const AMBIENT_AUDIO_TRACKS = [
        // ── ❄️ 风雪冬日 ──
        {
            id: 'ambient_heavy_snow_blizzard',
            fileName: 'ambient_heavy_snow_blizzard.mp3',
            name: '❄️ 暴风雪呼啸 · 漫天大雪寒风',
            shortLabel: '暴风雪',
            icon: '❄️',
            group: '❄️ 风雪冬日',
            category: 'snow',
            mood: '凛冽 · 圣诞反衬温暖氛围',
            durationSec: 15.0,
            defaultVolume: 32,
        },
        {
            id: 'ambient_soft_snowfall',
            fileName: 'ambient_soft_snowfall.mp3',
            name: '🌨️ 静谧落雪 · 冬夜轻雪微风',
            shortLabel: '静雪微风',
            icon: '🌨️',
            group: '❄️ 风雪冬日',
            category: 'snow',
            mood: '安静 · 轻柔雪夜',
            durationSec: 15.0,
            defaultVolume: 35,
        },
        // ── 🌧️ 雨声系列 ──
        {
            id: 'ambient_heavy_rain',
            fileName: 'ambient_heavy_rain.mp3',
            name: '⛈️ 大雨倾盆 · 密集暴雨洗刷',
            shortLabel: '大雨暴雨',
            icon: '⛈️',
            group: '🌧️ 大雨 / 小雨',
            category: 'rain',
            mood: '沉浸 · 强烈白噪屏蔽杂念',
            durationSec: 15.0,
            defaultVolume: 30,
        },
        {
            id: 'ambient_light_rain',
            fileName: 'ambient_light_rain.mp3',
            name: '🌧️ 温柔小雨 · 细雨绵绵治愈',
            shortLabel: '温柔小雨',
            icon: '🌧️',
            group: '🌧️ 大雨 / 小雨',
            category: 'rain',
            mood: '治愈 · 不抢人声最百搭',
            durationSec: 15.0,
            defaultVolume: 36,
        },
        {
            id: 'ambient_window_rain',
            fileName: 'ambient_window_rain.mp3',
            name: '🪟 窗檐听雨 · 室内雨滴轻敲玻璃',
            shortLabel: '窗边听雨',
            icon: '🪟',
            group: '🌧️ 大雨 / 小雨',
            category: 'rain',
            mood: '温暖 · 居家窗前感',
            durationSec: 15.0,
            defaultVolume: 35,
        },
        {
            id: 'ambient_thunder_rain',
            fileName: 'ambient_thunder_rain.mp3',
            name: '🌩️ 远雷深雨 · 轻雨配遥远闷雷',
            shortLabel: '远雷深雨',
            icon: '🌩️',
            group: '🌧️ 大雨 / 小雨',
            category: 'rain',
            mood: '深沉 · 深夜祈祷',
            durationSec: 15.0,
            defaultVolume: 32,
        },
        // ── 🌊 海岸流水 ──
        {
            id: 'ambient_ocean_waves',
            fileName: 'ambient_ocean_waves.mp3',
            name: '🌊 海边浪潮 · 海岸轻浪拍岸潮汐',
            shortLabel: '海边浪潮',
            icon: '🌊',
            group: '🌊 海岸 / 溪流',
            category: 'water',
            mood: '辽阔 · 舒缓呼吸节奏',
            durationSec: 15.0,
            defaultVolume: 32,
        },
        {
            id: 'ambient_forest_stream',
            fileName: 'ambient_forest_stream.mp3',
            name: '🏞️ 山间溪流 · 松林流水潺潺',
            shortLabel: '山涧溪流',
            icon: '🏞️',
            group: '🌊 海岸 / 溪流',
            category: 'water',
            mood: '清新 · 明澈灵动',
            durationSec: 15.0,
            defaultVolume: 34,
        },
        // ── 🔥 壁炉居家 ──
        {
            id: 'ambient_crackling_fireplace',
            fileName: 'ambient_crackling_fireplace.mp3',
            name: '🔥 圣诞壁炉 · 木柴炉火噼啪作响',
            shortLabel: '壁炉柴火',
            icon: '🔥',
            group: '🔥 壁炉 / 风铃',
            category: 'cozy',
            mood: '温馨 · 圣诞与壁炉绝配',
            durationSec: 15.0,
            defaultVolume: 36,
        },
        {
            id: 'ambient_winter_wind_chime',
            fileName: 'ambient_winter_wind_chime.mp3',
            name: '🎐 冬夜风铃 · 柔风轻拂清脆铃音',
            shortLabel: '柔风铃音',
            icon: '🎐',
            group: '🔥 壁炉 / 风铃',
            category: 'cozy',
            mood: '空灵 · 平静祝福',
            durationSec: 15.0,
            defaultVolume: 28,
        },
        // ── 🌲 森林昼夜 ──
        {
            id: 'ambient_morning_forest_birds',
            fileName: 'ambient_morning_forest_birds.mp3',
            name: '🐦 清晨森林 · 松林微风雀鸣鸟叫',
            shortLabel: '森林鸟鸣',
            icon: '🐦',
            group: '🌲 森林 / 夜声',
            category: 'nature',
            mood: '生机 · 早安晨祷',
            durationSec: 15.0,
            defaultVolume: 30,
        },
        {
            id: 'ambient_night_crickets',
            fileName: 'ambient_night_crickets.mp3',
            name: '🌃 静谧夜晚 · 湖畔虫鸣宁静夜声',
            shortLabel: '夜晚虫鸣',
            icon: '🌃',
            group: '🌲 森林 / 夜声',
            category: 'nature',
            mood: '静心 · 晚安伴眠',
            durationSec: 15.0,
            defaultVolume: 30,
        },
    ];

    const AMBIENT_AUDIO_TRACK_MAP = Object.fromEntries(AMBIENT_AUDIO_TRACKS.map(t => [t.id, t]));

    function _getNodeRequire() {
        try {
            if (typeof window !== 'undefined' && typeof window.require === 'function') return window.require;
        } catch (_) {}
        try {
            if (typeof require === 'function' && typeof module !== 'undefined') return require;
        } catch (_) {}
        return null;
    }

    function normalizeMediaFilePath(rawPath) {
        let s = String(rawPath || '').trim();
        if (!s) return '';
        if (/^local-media:\/\//i.test(s)) {
            try {
                const u = new URL(s);
                const p = decodeURIComponent(u.searchParams.get('path') || u.pathname || '');
                if (p) s = p;
                if (/^\/[A-Za-z]:\//.test(s)) s = s.slice(1);
            } catch (_) {
                s = s.replace(/^local-media:\/+/i, '');
                if (/^\/[A-Za-z]:\//.test(s)) s = s.slice(1);
            }
        } else if (/^file:\/\//i.test(s)) {
            try {
                const u = new URL(s);
                s = decodeURIComponent(u.pathname || '');
                if (/^\/[A-Za-z]:\//.test(s)) s = s.slice(1);
            } catch (_) {
                s = s.replace(/^file:\/+/i, '');
            }
        }
        return s;
    }

    function getAmbientAudioTrackMeta(id) {
        const key = String(id || '').trim();
        return key ? (AMBIENT_AUDIO_TRACK_MAP[key] || null) : null;
    }

    function resolveAmbientTrackId(spec) {
        if (!spec) return 'none';
        if (typeof spec === 'string') {
            const s = spec.trim();
            if (!s || s === 'none') return 'none';
            if (AMBIENT_AUDIO_TRACK_MAP[s]) return s;
            return 'custom';
        }
        const id = String(spec.ambientAudioId ?? spec.ambient_audio_id ?? '').trim();
        if (id && AMBIENT_AUDIO_TRACK_MAP[id]) return id;
        const customPath = normalizeMediaFilePath(spec.ambientAudioPath ?? spec.ambient_audio_path ?? '');
        if (id === 'custom' && customPath) return 'custom';
        if (customPath && id !== 'none') return 'custom';
        return 'none';
    }

    function _isAudioPathLikeFile(filePath, req) {
        if (!filePath || !req) return false;
        try {
            const fs = req('fs');
            return fs.existsSync(filePath) && fs.statSync(filePath).isFile();
        } catch (_) {
            return false;
        }
    }

    function resolveAmbientAudioFsPath(spec, options = {}) {
        const trackId = resolveAmbientTrackId(spec);
        if (!trackId || trackId === 'none') return '';

        const req = _getNodeRequire();
        const pathMod = req ? req('path') : null;

        if (trackId === 'custom') {
            const raw = typeof spec === 'string' ? spec : (spec?.ambientAudioPath ?? spec?.ambient_audio_path ?? '');
            const clean = normalizeMediaFilePath(raw);
            if (!clean) return '';
            if (req && !_isAudioPathLikeFile(clean, req)) return clean;
            return clean;
        }

        const meta = getAmbientAudioTrackMeta(trackId);
        if (!meta) return '';
        const rel = `ambient-audio/${meta.fileName}`;

        if (typeof window !== 'undefined' && typeof window.electronAPI?.resolveAssetUrl === 'function') {
            try {
                const resolvedUrl = window.electronAPI.resolveAssetUrl(rel);
                if (resolvedUrl) {
                    const asFs = normalizeMediaFilePath(resolvedUrl);
                    if (asFs && (/^[A-Za-z]:[\\/]/.test(asFs) || asFs.startsWith('/'))) {
                        return asFs;
                    }
                }
            } catch (_) {}
        }

        if (!req || !pathMod) return rel;

        const candidates = [];
        const addDir = (dir) => {
            if (!dir) return;
            candidates.push(pathMod.join(dir, rel));
            candidates.push(pathMod.join(dir, 'assets', rel));
        };
        if (options.assetsDir) addDir(options.assetsDir);
        try {
            if (typeof process !== 'undefined' && process.resourcesPath) addDir(process.resourcesPath);
        } catch (_) {}
        try {
            if (typeof __dirname === 'string') {
                candidates.push(pathMod.join(__dirname, '..', 'assets', rel));
                candidates.push(pathMod.join(__dirname, '..', '..', 'assets', rel));
            }
        } catch (_) {}
        try {
            if (typeof process !== 'undefined' && typeof process.cwd === 'function') {
                candidates.push(pathMod.join(process.cwd(), 'assets', rel));
                candidates.push(pathMod.join(process.cwd(), 'dist', 'assets', rel));
            }
        } catch (_) {}

        for (const p of candidates) {
            if (_isAudioPathLikeFile(p, req)) return p;
        }
        return rel;
    }

    function resolveAmbientAudioPlayableUrl(spec, options = {}) {
        const trackId = resolveAmbientTrackId(spec);
        if (!trackId || trackId === 'none') return '';

        if (trackId === 'custom') {
            const raw = typeof spec === 'string' ? spec : (spec?.ambientAudioPath ?? spec?.ambient_audio_path ?? '');
            const clean = normalizeMediaFilePath(raw);
            if (!clean) return '';
            if (/^(https?:|blob:|data:|local-media:|file:)/i.test(raw)) return raw;
            if (typeof window !== 'undefined' && typeof window._toPlayablePath === 'function') {
                return window._toPlayablePath(clean, null) || clean;
            }
            if (typeof window !== 'undefined' && window.electronAPI?.toFileUrl) {
                return window.electronAPI.toFileUrl(clean) || clean;
            }
            return clean;
        }

        const meta = getAmbientAudioTrackMeta(trackId);
        if (!meta) return '';
        const rel = `ambient-audio/${meta.fileName}`;

        if (typeof window !== 'undefined' && typeof window.electronAPI?.resolveAssetUrl === 'function') {
            try {
                const resolvedUrl = window.electronAPI.resolveAssetUrl(rel);
                if (resolvedUrl) return resolvedUrl;
            } catch (_) {}
        }

        const fsResolved = resolveAmbientAudioFsPath(trackId, options);
        if (fsResolved && fsResolved !== rel && (/^[A-Za-z]:[\\/]/.test(fsResolved) || fsResolved.startsWith('/'))) {
            if (typeof window !== 'undefined' && window.electronAPI?.toFileUrl) {
                return window.electronAPI.toFileUrl(fsResolved);
            }
        }

        const protocol = typeof window !== 'undefined' && window.location ? String(window.location.protocol || '') : '';
        if (protocol === 'file:') return `./assets/${rel}`;
        return `/assets/${rel}`;
    }

    function resolveEffectiveAmbientSpec(task, options = {}) {
        const trackId = resolveAmbientTrackId(task);
        if (!trackId || trackId === 'none') {
            return {
                enabled: false,
                trackId: 'none',
                fsPath: '',
                playableUrl: '',
                volumePct: 0,
                gain: 0,
                label: '关闭',
            };
        }

        const meta = getAmbientAudioTrackMeta(trackId);
        const rawVol = task?.ambientAudioVolume ?? task?.ambient_audio_volume;
        const fallbackVol = options.defaultVolumePct != null ? Number(options.defaultVolumePct) : (meta?.defaultVolume ?? 30);
        const parsedVol = Number(rawVol);
        const volumePct = Number.isFinite(parsedVol) ? Math.max(0, Math.min(200, parsedVol)) : fallbackVol;
        const gain = Math.max(0, volumePct / 100);
        const fsPath = resolveAmbientAudioFsPath(task, options);
        const playableUrl = resolveAmbientAudioPlayableUrl(task, options);
        const label = trackId === 'custom'
            ? (normalizeMediaFilePath(task?.ambientAudioPath ?? task?.ambient_audio_path ?? '').split(/[\\/]/).pop() || '自定义环境音')
            : (meta?.name || trackId);

        return {
            enabled: Boolean(fsPath || playableUrl) && gain > 0.001,
            trackId,
            fsPath,
            playableUrl,
            volumePct,
            gain,
            label,
        };
    }

    return {
        AMBIENT_AUDIO_TRACKS,
        AMBIENT_AUDIO_TRACK_MAP,
        getAmbientAudioTrackMeta,
        resolveAmbientTrackId,
        normalizeMediaFilePath,
        resolveAmbientAudioFsPath,
        resolveAmbientAudioPlayableUrl,
        resolveEffectiveAmbientSpec,
    };
}));
