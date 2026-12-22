/**
 * reels-hook-chromakey.js — 真实绿幕 / 蓝幕 / 黑底滤色 / 透明通道 钩子叠放抠像核心引擎
 *
 * 同时被浏览器实时预览 (V1 & V2 Canvas) 与 Electron/FFmpeg 导出管线复用，确保：
 * 1. 预览窗口所见即导出所得（绿幕/蓝幕 YUV 色度距离 + 柔边羽化 + Despill 去溢色净化、黑底滤色 Screen、原生透明 Alpha）
 * 2. 导出链路直接读取原始钩子视频单次滤波合成，不破坏透明通道、不引入二次压制绿边振铃
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.ReelsHookChromakey = factory();
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const HOOK_MODES = ['concat', 'overlay'];
    const VALID_KEY_TYPES = ['green', 'blue', 'black_screen', 'alpha', 'none'];

    const HOOK_OVERLAY_DEFAULTS = Object.freeze({
        hookMode: 'concat',          // 'concat' = 片头拼接 | 'overlay' = 抠像叠放开场 (直接叠在正文 0~N 秒上)
        hookKeyType: 'green',        // 'green' | 'blue' | 'black_screen' | 'alpha' | 'none'
        hookKeySimilarity: 0.26,     // 0.01 ~ 0.65 抠像色度灵敏度
        hookKeyBlend: 0.10,          // 0.00 ~ 0.45 边缘柔和羽化
        hookKeyDespill: 85,          // 0 ~ 100 去绿边/蓝边溢色净化强度 (%)
        hookOverlayOpacity: 1.0,     // 0.10 ~ 1.00 前景不透明度
        hookAudioMix: true,          // true = 保留钩子真实音效并与正片混音
    });

    const HOOK_KEY_TYPE_SPECS = Object.freeze([
        {
            id: 'green',
            icon: '🟢',
            label: '绿幕抠像',
            shortLabel: '绿幕',
            hint: '适合红绒帘、木门、红金礼盒、真手拆封等（自动去绿边）',
            colorHex: '0x00FF00',
            needsSliders: true,
            needsDespill: true,
        },
        {
            id: 'blue',
            icon: '🔵',
            label: '蓝幕抠像',
            shortLabel: '蓝幕',
            hint: '适合带绿色松枝花环、墨绿丝绒门帘等（绝不误抠松针）',
            colorHex: '0x0000FF',
            needsSliders: true,
            needsDespill: true,
        },
        {
            id: 'black_screen',
            icon: '⬛',
            label: '黑底滤色',
            shortLabel: '黑底滤色',
            hint: '适合白纱帘、真实彩灯串、水晶珠帘、飘雪光斑（0绿边最通透）',
            colorHex: '0x000000',
            needsSliders: false,
            needsDespill: false,
        },
        {
            id: 'alpha',
            icon: '🔳',
            label: '透明通道',
            shortLabel: '透明通道',
            hint: '直接读取带 Alpha 透明通道的 .webm / .mov 特效素材',
            colorHex: '',
            needsSliders: false,
            needsDespill: false,
        },
        {
            id: 'none',
            icon: '🎞️',
            label: '不抠像叠放',
            shortLabel: '直接叠放',
            hint: '保留完整画面按透明度叠在开头',
            colorHex: '',
            needsSliders: false,
            needsDespill: false,
        },
    ]);

    function clamp(val, min, max, fallback) {
        const n = Number(val);
        if (!Number.isFinite(n)) return fallback;
        return Math.min(max, Math.max(min, n));
    }

    function normalizeHookOverlayConfig(src = {}) {
        const s = src && typeof src === 'object' ? src : {};
        const rawMode = String(s.hookMode ?? s.mode ?? HOOK_OVERLAY_DEFAULTS.hookMode).trim().toLowerCase();
        const hookMode = HOOK_MODES.includes(rawMode) ? rawMode : 'concat';

        const rawKey = String(s.hookKeyType ?? s.keyType ?? HOOK_OVERLAY_DEFAULTS.hookKeyType).trim().toLowerCase();
        const hookKeyType = VALID_KEY_TYPES.includes(rawKey) ? rawKey : 'green';

        return {
            hookMode,
            hookKeyType,
            hookKeySimilarity: Number(clamp(s.hookKeySimilarity ?? s.similarity, 0.01, 0.65, HOOK_OVERLAY_DEFAULTS.hookKeySimilarity).toFixed(3)),
            hookKeyBlend: Number(clamp(s.hookKeyBlend ?? s.blend, 0.0, 0.45, HOOK_OVERLAY_DEFAULTS.hookKeyBlend).toFixed(3)),
            hookKeyDespill: Math.round(clamp(s.hookKeyDespill ?? s.despill, 0, 100, HOOK_OVERLAY_DEFAULTS.hookKeyDespill)),
            hookOverlayOpacity: Number(clamp(s.hookOverlayOpacity ?? s.opacity, 0.1, 1.0, HOOK_OVERLAY_DEFAULTS.hookOverlayOpacity).toFixed(3)),
            hookAudioMix: s.hookAudioMix !== undefined ? Boolean(s.hookAudioMix) : (s.audioMix !== undefined ? Boolean(s.audioMix) : HOOK_OVERLAY_DEFAULTS.hookAudioMix),
        };
    }

    function isHookOverlayActive(task) {
        if (!task || typeof task !== 'object') return false;
        return String(task.hookMode || '').trim().toLowerCase() === 'overlay';
    }

    function inferHookKeyPresetFromFilename(filePath) {
        const base = String(filePath || '').split(/[/\\]/).pop() || '';
        if (!base) return null;
        if (/蓝幕|blue[\s_-]*screen|chroma[\s_-]*blue|\bbs\b/i.test(base)) {
            return { hookMode: 'overlay', hookKeyType: 'blue' };
        }
        if (/绿幕|green[\s_-]*screen|chroma[\s_-]*green|\bgs\b/i.test(base)) {
            return { hookMode: 'overlay', hookKeyType: 'green' };
        }
        if (/黑底|滤色|black[\s_-]*screen|screen[\s_-]*blend|luma[\s_-]*black|黑幕/i.test(base)) {
            return { hookMode: 'overlay', hookKeyType: 'black_screen' };
        }
        if (/透明|alpha|prores[\s_-]*4444|vp9[\s_-]*alpha/i.test(base) || /\.webm$/i.test(base)) {
            return { hookMode: 'overlay', hookKeyType: 'alpha' };
        }
        return null;
    }

    // ── Real-time Canvas Chroma Key + Despill (matches FFmpeg chromakey + despill) ──
    // Key U/V in normalized BT.601 chroma plane [-0.5, 0.5]:
    // U = (-0.168736 * R - 0.331264 * G + 0.500000 * B) / 255
    // V = ( 0.500000 * R - 0.418688 * G - 0.081312 * B) / 255
    const KEY_UV = {
        green: { u: -0.331264, v: -0.418688 },
        blue:  { u:  0.500000, v: -0.081312 },
    };

    function processChromaKeyImageData(imageData, config = {}) {
        if (!imageData || !imageData.data) return imageData;
        const cfg = normalizeHookOverlayConfig(config);
        const keyType = cfg.hookKeyType;
        if (keyType !== 'green' && keyType !== 'blue') return imageData;

        const keyUv = KEY_UV[keyType];
        const sim = cfg.hookKeySimilarity;
        const blend = cfg.hookKeyBlend;
        const despillFactor = cfg.hookKeyDespill / 100;
        const isGreen = keyType === 'green';
        const data = imageData.data;
        const len = data.length;

        const inv255 = 1 / 255;
        const simSq = sim * sim;
        const outer = sim + blend;
        const outerSq = outer * outer;
        const invBlend = blend > 1e-6 ? (1 / blend) : 0;

        for (let i = 0; i < len; i += 4) {
            const origA = data[i + 3];
            if (origA === 0) continue;

            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];

            const u = (-0.168736 * r - 0.331264 * g + 0.500000 * b) * inv255;
            const v = ( 0.500000 * r - 0.418688 * g - 0.081312 * b) * inv255;
            const du = u - keyUv.u;
            const dv = v - keyUv.v;
            const distSq = du * du + dv * dv;

            let aMul = 1;
            if (distSq <= simSq) {
                data[i + 3] = 0;
                continue;
            } else if (invBlend > 0 && distSq < outerSq) {
                aMul = (Math.sqrt(distSq) - sim) * invBlend;
                if (aMul <= 0) {
                    data[i + 3] = 0;
                    continue;
                }
                if (aMul > 1) aMul = 1;
            }

            if (despillFactor > 0) {
                if (isGreen) {
                    const maxOther = r > b ? r : b;
                    const avgOther = (r + b) * 0.5;
                    const limit = maxOther * 0.5 + avgOther * 0.5;
                    if (g > limit) {
                        data[i + 1] = Math.round(g - (g - limit) * despillFactor);
                    }
                } else {
                    const maxOther = r > g ? r : g;
                    const avgOther = (r + g) * 0.5;
                    const limit = maxOther * 0.5 + avgOther * 0.5;
                    if (b > limit) {
                        data[i + 2] = Math.round(b - (b - limit) * despillFactor);
                    }
                }
            }

            if (aMul < 1) {
                data[i + 3] = Math.round(origA * aMul);
            }
        }
        return imageData;
    }

    let _scratchCanvas = null;
    let _scratchCtx = null;

    function _getScratchCanvas(tw, th) {
        if (typeof document === 'undefined') return null;
        if (!_scratchCanvas) {
            _scratchCanvas = document.createElement('canvas');
            _scratchCtx = _scratchCanvas.getContext('2d', { willReadFrequently: true });
        }
        if (_scratchCanvas.width !== tw || _scratchCanvas.height !== th) {
            _scratchCanvas.width = tw;
            _scratchCanvas.height = th;
        }
        return { canvas: _scratchCanvas, ctx: _scratchCtx };
    }

    function _drawCoverRect(ctx, media, sw, sh, dw, dh) {
        const scale = Math.max(dw / sw, dh / sh);
        const rw = sw * scale;
        const rh = sh * scale;
        const dx = (dw - rw) / 2;
        const dy = (dh - rh) / 2;
        ctx.drawImage(media, dx, dy, rw, rh);
    }

    function drawKeyedHookFrame(ctx, media, w, h, config = {}, opts = {}) {
        if (!ctx || !media) return false;
        const sw = Number(media.videoWidth || media.naturalWidth || media.width || 0);
        const sh = Number(media.videoHeight || media.naturalHeight || media.height || 0);
        if (!(sw > 0 && sh > 0 && w > 0 && h > 0)) return false;

        const cfg = normalizeHookOverlayConfig(config);
        const opacity = cfg.hookOverlayOpacity;

        if (cfg.hookKeyType === 'black_screen') {
            ctx.save();
            ctx.globalCompositeOperation = 'screen';
            ctx.globalAlpha = opacity;
            _drawCoverRect(ctx, media, sw, sh, w, h);
            ctx.restore();
            return true;
        }

        if (cfg.hookKeyType === 'alpha' || cfg.hookKeyType === 'none') {
            ctx.save();
            ctx.globalAlpha = opacity;
            _drawCoverRect(ctx, media, sw, sh, w, h);
            ctx.restore();
            return true;
        }

        // Green / Blue chroma key via pooled offscreen scratch canvas
        const maxPreviewW = Number(opts.maxKeyWidth) > 0 ? Number(opts.maxKeyWidth) : 480;
        const ratio = Math.min(1, maxPreviewW / Math.max(1, w));
        const kw = Math.max(2, Math.round(w * ratio));
        const kh = Math.max(2, Math.round(h * ratio));
        const scratch = _getScratchCanvas(kw, kh);
        if (!scratch || !scratch.ctx) {
            ctx.save();
            ctx.globalAlpha = opacity;
            _drawCoverRect(ctx, media, sw, sh, w, h);
            ctx.restore();
            return true;
        }

        try {
            scratch.ctx.clearRect(0, 0, kw, kh);
            _drawCoverRect(scratch.ctx, media, sw, sh, kw, kh);
            const imgData = scratch.ctx.getImageData(0, 0, kw, kh);
            processChromaKeyImageData(imgData, cfg);
            scratch.ctx.putImageData(imgData, 0, 0);

            ctx.save();
            ctx.globalAlpha = opacity;
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(scratch.canvas, 0, 0, kw, kh, 0, 0, w, h);
            ctx.restore();
            return true;
        } catch (_) {
            ctx.save();
            ctx.globalAlpha = opacity;
            _drawCoverRect(ctx, media, sw, sh, w, h);
            ctx.restore();
            return false;
        }
    }

    function _buildAtempoChain(speedRatio) {
        const s = clamp(speedRatio, 0.25, 4.0, 1.0);
        if (Math.abs(s - 1.0) < 0.001) return '';
        if (s >= 0.5 && s <= 2.0) return `atempo=${s.toFixed(4)}`;
        if (s > 2.0) return `atempo=2.0,atempo=${(s / 2.0).toFixed(4)}`;
        return `atempo=0.5,atempo=${(s / 0.5).toFixed(4)}`;
    }

    /**
     * Build single-pass FFmpeg filter_complex graph for overlayHookVideo:
     *   Input 0 = mainPath (exported subtitled main video)
     *   Input 1 = introPath (raw green/blue/black-screen or alpha hook video)
     */
    function buildFfmpegHookOverlayFilterPlan(opts = {}) {
        const cfg = normalizeHookOverlayConfig(opts);
        const targetWidth = Math.max(2, Math.round(Number(opts.targetWidth) || 1080));
        const targetHeight = Math.max(2, Math.round(Number(opts.targetHeight) || 1920));
        const fps = Math.max(1, Math.round(Number(opts.fps) || 30));
        const trimStart = Math.max(0, Number(opts.trimStart) || 0);
        const trimEndRaw = Number(opts.trimEnd);
        const trimEnd = Number.isFinite(trimEndRaw) && trimEndRaw > trimStart ? trimEndRaw : null;
        const speed = clamp(opts.speed, 0.25, 4.0, 1.0);
        const vPts = (1.0 / speed).toFixed(5);
        const hookHasAudio = Boolean(opts.hookHasAudio);
        const mainHasAudio = Boolean(opts.mainHasAudio);

        const hookTrimPart = (trimStart > 0 || trimEnd != null)
            ? `trim=start=${trimStart.toFixed(3)}${trimEnd != null ? `:end=${trimEnd.toFixed(3)}` : ''},setpts=PTS-STARTPTS,`
            : 'setpts=PTS-STARTPTS,';
        const hookSpeedPart = Math.abs(speed - 1.0) >= 0.001 ? `setpts=${vPts}*PTS,` : '';
        const hookScalePart = `scale=${targetWidth}:${targetHeight}:force_original_aspect_ratio=increase,crop=${targetWidth}:${targetHeight},setsar=1,fps=${fps},settb=AVTB`;

        const mainScalePart = `[0:v]scale=${targetWidth}:${targetHeight}:force_original_aspect_ratio=decrease,pad=${targetWidth}:${targetHeight}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${fps},settb=AVTB`;

        let videoFilter = '';
        const opacity = cfg.hookOverlayOpacity;
        const opacityAlphaFilter = opacity < 0.999 ? `,colorchannelmixer=aa=${opacity.toFixed(3)}` : '';

        if (cfg.hookKeyType === 'green' || cfg.hookKeyType === 'blue') {
            const colorHex = cfg.hookKeyType === 'blue' ? '0x0000FF' : '0x00FF00';
            const sim = cfg.hookKeySimilarity.toFixed(3);
            const blend = cfg.hookKeyBlend.toFixed(3);
            const despillScale = (cfg.hookKeyDespill / 100).toFixed(2);
            const despillFilter = cfg.hookKeyDespill > 0
                ? (cfg.hookKeyType === 'blue'
                    ? `,despill=type=blue:mix=0.5:expand=0:green=0:blue=-${despillScale}`
                    : `,despill=type=green:mix=0.5:expand=0:green=-${despillScale}:blue=0`)
                : '';

            videoFilter = [
                `${mainScalePart},format=rgba[main_v]`,
                `[1:v]${hookTrimPart}${hookSpeedPart}${hookScalePart},format=rgba,chromakey=color=${colorHex}:similarity=${sim}:blend=${blend}${despillFilter}${opacityAlphaFilter}[hk_v]`,
                `[main_v][hk_v]overlay=0:0:eof_action=pass:shortest=0,format=yuv420p[vout]`,
            ].join(';');
        } else if (cfg.hookKeyType === 'black_screen') {
            // Pure Screen blend in RGB (gbrp) so black (#000000) contributes zero and fairy-lights/lace glow cleanly with eof_action=pass!
            videoFilter = [
                `${mainScalePart},format=gbrp[main_v]`,
                `[1:v]${hookTrimPart}${hookSpeedPart}${hookScalePart},format=gbrp[hk_v]`,
                `[main_v][hk_v]blend=all_mode=screen:all_opacity=${opacity.toFixed(3)}:eof_action=pass:shortest=0,format=yuv420p[vout]`,
            ].join(';');
        } else {
            // 'alpha' (native WebM/MOV alpha) or 'none' (direct cover overlay)
            videoFilter = [
                `${mainScalePart},format=rgba[main_v]`,
                `[1:v]${hookTrimPart}${hookSpeedPart}${hookScalePart},format=rgba${opacityAlphaFilter}[hk_v]`,
                `[main_v][hk_v]overlay=0:0:eof_action=pass:shortest=0,format=yuv420p[vout]`,
            ].join(';');
        }

        // Audio plan: keep main audio crisp; optionally mix hook's real-world SFX at t=0
        let audioFilter = '';
        let audioMap = null;
        const shouldMixHookAudio = Boolean(cfg.hookAudioMix && hookHasAudio);
        if (mainHasAudio && shouldMixHookAudio) {
            const aTrim = (trimStart > 0 || trimEnd != null)
                ? `atrim=start=${trimStart.toFixed(3)}${trimEnd != null ? `:end=${trimEnd.toFixed(3)}` : ''},asetpts=PTS-STARTPTS,`
                : 'asetpts=PTS-STARTPTS,';
            const aTempo = _buildAtempoChain(speed);
            const aTempoPart = aTempo ? `${aTempo},` : '';
            audioFilter = `[0:a]aformat=sample_rates=48000:channel_layouts=stereo[ma];[1:a]${aTrim}${aTempoPart}aformat=sample_rates=48000:channel_layouts=stereo,volume=0.85[ha];[ma][ha]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[aout]`;
            audioMap = '[aout]';
        } else if (mainHasAudio) {
            audioMap = '0:a';
        } else if (shouldMixHookAudio) {
            const aTrim = (trimStart > 0 || trimEnd != null)
                ? `atrim=start=${trimStart.toFixed(3)}${trimEnd != null ? `:end=${trimEnd.toFixed(3)}` : ''},asetpts=PTS-STARTPTS,`
                : 'asetpts=PTS-STARTPTS,';
            const aTempo = _buildAtempoChain(speed);
            const aTempoPart = aTempo ? `${aTempo},` : '';
            audioFilter = `[1:a]${aTrim}${aTempoPart}aformat=sample_rates=48000:channel_layouts=stereo[aout]`;
            audioMap = '[aout]';
        }

        const filterComplex = audioFilter ? `${videoFilter};${audioFilter}` : videoFilter;
        return {
            config: cfg,
            filterComplex,
            videoMap: '[vout]',
            audioMap,
            copyMainAudio: audioMap === '0:a',
        };
    }

    return {
        HOOK_MODES,
        VALID_KEY_TYPES,
        HOOK_OVERLAY_DEFAULTS,
        HOOK_KEY_TYPE_SPECS,
        normalizeHookOverlayConfig,
        isHookOverlayActive,
        inferHookKeyPresetFromFilename,
        processChromaKeyImageData,
        drawKeyedHookFrame,
        buildFfmpegHookOverlayFilterPlan,
    };
}));
