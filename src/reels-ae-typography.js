/**
 * reels-ae-typography.js — 18 Studio-Grade AE Canvas 2D Typography Engines
 *
 * Absorbed & upgraded for VideoKit:
 *  - Pure deterministic frame-stateless rendering (100% reproducible in live preview,
 *    timeline scrubbing, and multi-window parallel FFmpeg rawvideo export).
 *  - Full 107+ multilingual & complex-script shaping compatibility (Arabic/Hebrew RTL
 *    visual word layout + Khmer/Myanmar/Thai/Indic OpenType ligature protection).
 *  - Respects user-configured colors, including pure black (#000000) outlines when desired.
 *
 * 18 Canonical AE Engines:
 *   1. ae_split_curtain       — 中轴激光劈开双帘入场
 *   2. gold_foil_emboss_card  — 3D浮雕扫光金匾字幕卡
 *   3. underline_brush_draw   — 12道旋转圣光柱 + 双色荧光笔刷下划线
 *   4. ae_jelly_cascade       — 果冻瀑布逐词弹跳
 *   5. sticker_word_zoom      — 双层刀模贴纸弹性变焦 + 邻词推挤重排
 *   6. extruded_3d_gold       — 12层3D金属立体挤出翻转
 *   7. saber_light_trace      — Saber光学激光描边追踪
 *   8. magnetic_wave_karaoke  — 磁力波排斥卡拉OK + 火花冲击波
 *   9. particle_morph_gold    — 鎏金粒子聚拢成型 & 金沙散逸
 *  10. liquid_molten_gold     — 液态熔金流光字
 *  11. motion_blur_whip_slam  — 高速鞭甩5重残影重砸
 *  12. whip_streak_sticker    — 8向动感甩入白边贴纸
 *  13. neon_flip_bloom        — 180°镜像霓虹翻转绽放
 *  14. aura_cloud_glow        — 柔云星云光晕羽化擦除
 *  15. gold_bar_editorial_pop — 香槟毛玻璃金条扫光弹出
 *  16. word_stack_radiant     — 海报级多词堆叠 / 烈焰单字爆发
 *  17. ae_prism_wave          — 光学棱镜色散波浪
 *  18. ae_swing_drop          — 顶轴钟摆落定
 */
(function (root, factory) {
    const api = factory(root);
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
    if (root) {
        root.ReelsAeTypography = api;
    }
    if (typeof window !== 'undefined') {
        window.ReelsAeTypography = api;
    }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {
    'use strict';

    const AE_ENGINE_CATALOG = [
        { id: 'ae_split_curtain',       label: '⚡ 中轴激光双帘揭幕 (AE)',   en: 'AE Laser Split Curtain' },
        { id: 'gold_foil_emboss_card',  label: '🪙 3D浮雕扫光金匾卡 (AE)',   en: 'AE 3D Gold Emboss Card' },
        { id: 'underline_brush_draw',   label: '✨ 圣光柱+荧光笔刷线 (AE)',  en: 'AE Holy Rays & Brush' },
        { id: 'ae_jelly_cascade',       label: '🍮 果冻瀑布逐词弹跳 (AE)',   en: 'AE Jelly Cascade' },
        { id: 'sticker_word_zoom',      label: '🏷️ 贴纸刀模变焦推挤 (AE)',   en: 'AE Sticker Word Zoom' },
        { id: 'extruded_3d_gold',       label: '🏆 12层3D金属挤出翻转 (AE)', en: 'AE 12-Layer 3D Extrude' },
        { id: 'saber_light_trace',      label: '⚔️ 光学激光描边追踪 (AE)',   en: 'AE Saber Light Trace' },
        { id: 'magnetic_wave_karaoke',  label: '🧲 磁力排斥火花跟读 (AE)',   en: 'AE Magnetic Wave Karaoke' },
        { id: 'particle_morph_gold',    label: '✨ 鎏金粒子聚拢化沙 (AE)',   en: 'AE Gold Particle Morph' },
        { id: 'liquid_molten_gold',     label: '🔥 液态熔金斜向流光 (AE)',   en: 'AE Liquid Molten Gold' },
        { id: 'motion_blur_whip_slam',  label: '💨 高速鞭甩残影重砸 (AE)',   en: 'AE Motion Blur Whip Slam' },
        { id: 'whip_streak_sticker',    label: '🚀 8向甩入白边贴纸 (AE)',    en: 'AE 8-Way Whip Sticker' },
        { id: 'neon_flip_bloom',        label: '🪩 180°霓虹镜像翻转 (AE)',   en: 'AE 180° Neon Mirror Flip' },
        { id: 'aura_cloud_glow',        label: '☁️ 柔云星云光晕擦除 (AE)',   en: 'AE Aura Cloud Glow' },
        { id: 'gold_bar_editorial_pop', label: '🥂 香槟毛玻璃条弹出 (AE)',   en: 'AE Champagne Bar Pop' },
        { id: 'word_stack_radiant',     label: '💥 海报叠词/烈焰爆发 (AE)',  en: 'AE Radiant Word Stack' },
        { id: 'ae_prism_wave',          label: '💎 光学棱镜色散波浪 (AE)',   en: 'AE Prism Chromatic Wave' },
        { id: 'ae_swing_drop',          label: '🕰️ 顶轴钟摆悬挂落定 (AE)',   en: 'AE Pendulum Swing Drop' },
    ];

    const AE_ENGINE_ALIASES = {
        // Canonical 18
        ae_split_curtain: 'ae_split_curtain',
        split_curtain_laser: 'ae_split_curtain',
        gold_foil_emboss_card: 'gold_foil_emboss_card',
        ae_gold_plaque: 'gold_foil_emboss_card',
        underline_brush_draw: 'underline_brush_draw',
        ae_brush_reveal: 'underline_brush_draw',
        ae_holy_rays: 'underline_brush_draw',
        ae_jelly_cascade: 'ae_jelly_cascade',
        jelly_waterfall_bounce: 'ae_jelly_cascade',
        sticker_word_zoom: 'sticker_word_zoom',
        ae_sticker_zoom: 'sticker_word_zoom',
        extruded_3d_gold: 'extruded_3d_gold',
        extruded_3d_flip: 'extruded_3d_gold',
        ae_3d_extrude: 'extruded_3d_gold',
        saber_light_trace: 'saber_light_trace',
        ae_saber_glow: 'saber_light_trace',
        magnetic_wave_karaoke: 'magnetic_wave_karaoke',
        ae_magnetic_karaoke: 'magnetic_wave_karaoke',
        particle_morph_gold: 'particle_morph_gold',
        ae_particle_sparkle: 'particle_morph_gold',
        liquid_molten_gold: 'liquid_molten_gold',
        ae_gold_sweep: 'liquid_molten_gold',
        motion_blur_whip_slam: 'motion_blur_whip_slam',
        ae_whip_slam: 'motion_blur_whip_slam',
        whip_streak_sticker: 'whip_streak_sticker',
        ae_whip_streak: 'whip_streak_sticker',
        fb_whip_blur_sticker: 'whip_streak_sticker',
        neon_flip_bloom: 'neon_flip_bloom',
        ae_neon_flip: 'neon_flip_bloom',
        aura_cloud_glow: 'aura_cloud_glow',
        ae_aura_cloud: 'aura_cloud_glow',
        fb_cloud_feather_wipe: 'aura_cloud_glow',
        gold_bar_editorial_pop: 'gold_bar_editorial_pop',
        ae_gold_bar: 'gold_bar_editorial_pop',
        word_stack_radiant: 'word_stack_radiant',
        ae_word_stack: 'word_stack_radiant',
        ae_prism_wave: 'ae_prism_wave',
        prism_chromatic_wave: 'ae_prism_wave',
        ae_swing_drop: 'ae_swing_drop',
        pendulum_swing_drop: 'ae_swing_drop',
    };

    const _COMPLEX_SCRIPT_RE = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF\u0900-\u109F\u0E00-\u0FFF\u1780-\u17FF]/;
    const _UNSPACED_SCRIPT_RE = /[\u0E00-\u0E7F\u0E80-\u0EFF\u1000-\u109F\u1780-\u17FF\u3040-\u30FF\u3400-\u9FFF]/;

    function resolveAeEngine(style) {
        if (!style || typeof style !== 'object') return null;
        const ref = String(style.ae_engine_ref || '').trim();
        if (ref && AE_ENGINE_ALIASES[ref]) return AE_ENGINE_ALIASES[ref];
        const animType = String(style.anim_in_type || '').trim();
        if (animType && AE_ENGINE_ALIASES[animType]) return AE_ENGINE_ALIASES[animType];
        return null;
    }

    function isAeEngineType(type) {
        return Boolean(type && AE_ENGINE_ALIASES[String(type).trim()]);
    }

    function _clamp(v, lo, hi) {
        return Math.max(lo, Math.min(hi, v));
    }

    function _easeOutCubic(t) {
        const u = _clamp(t, 0, 1);
        return 1 - Math.pow(1 - u, 3);
    }

    function _easeOutBack(t, overshoot = 1.70158) {
        const u = _clamp(t, 0, 1);
        const c3 = overshoot + 1;
        return 1 + c3 * Math.pow(u - 1, 3) + overshoot * Math.pow(u - 1, 2);
    }

    function _springEval(t, stiffness = 14, damping = 6.2) {
        const u = Math.max(0, t);
        if (u >= 1.5) return 1;
        return 1 - Math.exp(-damping * u) * Math.cos(stiffness * u);
    }

    function _hash(n) {
        const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
        return s - Math.floor(s);
    }

    function _parseHexRgb(hex, fallback = [255, 215, 0]) {
        const str = String(hex || '').trim();
        const m6 = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(str);
        if (m6) return [parseInt(m6[1], 16), parseInt(m6[2], 16), parseInt(m6[3], 16)];
        const m3 = /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(str);
        if (m3) return [parseInt(m3[1] + m3[1], 16), parseInt(m3[2] + m3[2], 16), parseInt(m3[3] + m3[3], 16)];
        return fallback;
    }

    function _rgba(hex, alpha = 1) {
        const a = _clamp(Number(alpha) || 0, 0, 1);
        const str = String(hex || '').trim();
        if (str.startsWith('rgba(') || str.startsWith('rgb(')) {
            const nums = str.match(/[\d.]+/g);
            if (nums && nums.length >= 3) {
                return `rgba(${nums[0]}, ${nums[1]}, ${nums[2]}, ${a.toFixed(3)})`;
            }
        }
        const [r, g, b] = _parseHexRgb(str);
        return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
    }

    function _lerpColor(hexA, hexB, t) {
        const u = _clamp(t, 0, 1);
        const a = _parseHexRgb(hexA);
        const b = _parseHexRgb(hexB);
        const r = Math.round(a[0] + (b[0] - a[0]) * u);
        const g = Math.round(a[1] + (b[1] - a[1]) * u);
        const bl = Math.round(a[2] + (b[2] - a[2]) * u);
        return `rgb(${r}, ${g}, ${bl})`;
    }

    function _roundRectPath(ctx, x, y, w, h, r) {
        const rad = Math.max(0, Math.min(Number(r) || 0, Math.min(w, h) * 0.5));
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
            ctx.roundRect(x, y, w, h, rad);
            return;
        }
        ctx.moveTo(x + rad, y);
        ctx.lineTo(x + w - rad, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
        ctx.lineTo(x + w, y + h - rad);
        ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
        ctx.lineTo(x + rad, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
        ctx.lineTo(x, y + rad);
        ctx.quadraticCurveTo(x, y, x + rad, y);
        ctx.closePath();
    }

    function _resolveDirection(style, text) {
        const td = root?.ReelsTextDirection || (typeof window !== 'undefined' ? window.ReelsTextDirection : null);
        if (td && typeof td.resolve === 'function') {
            return td.resolve(style?.text_direction, text);
        }
        return /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(String(text || '')) ? 'rtl' : 'ltr';
    }

    function _resolveFontStack(fontFamily) {
        const raw = String(fontFamily || 'Montserrat').trim() || 'Montserrat';
        const complexFallback = '"Noto Sans Arabic", "Noto Sans Khmer", "Noto Sans Myanmar", "Noto Sans Thai", "Noto Sans Devanagari", "Segoe UI", system-ui, sans-serif';
        if (raw.includes(',')) return `${raw}, ${complexFallback}`;
        return `"${raw.replace(/^["']|["']$/g, '')}", ${complexFallback}`;
    }

    function _applyTextCase(text, style) {
        const str = String(text || '');
        if (!str) return '';
        if (_COMPLEX_SCRIPT_RE.test(str)) return str;
        if (style?.uppercase || style?.text_transform === 'uppercase') return str.toUpperCase();
        if (style?.text_transform === 'lowercase') return str.toLowerCase();
        return str;
    }

    function _tokenizeSegmentWords(segment, renderedText, segStart, segEnd, style) {
        const dur = Math.max(0.05, segEnd - segStart);
        const rawWords = Array.isArray(segment?.words) ? segment.words : [];

        // Split renderedText into lines or tokens preserving explicit newlines
        const explicitLines = String(renderedText || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
        let tokens = [];

        const splitLineTokens = (lineStr) => {
            if (/\s/.test(lineStr)) {
                return lineStr.split(/\s+/).filter(Boolean);
            }
            if (_UNSPACED_SCRIPT_RE.test(lineStr) && typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
                try {
                    const seg = new Intl.Segmenter(undefined, { granularity: 'word' });
                    const parts = [];
                    for (const item of seg.segment(lineStr)) {
                        if (item.segment && item.segment.trim()) parts.push(item.segment.trim());
                    }
                    if (parts.length > 0) return parts;
                } catch (_) {}
            }
            return [lineStr];
        };

        if (explicitLines.length > 0) {
            explicitLines.forEach((ln, li) => {
                const lt = splitLineTokens(ln);
                lt.forEach((t, ti) => {
                    tokens.push({
                        text: t,
                        forceNewLine: li > 0 && ti === 0,
                    });
                });
            });
        }

        if (tokens.length === 0) return [];

        if (rawWords.length === tokens.length) {
            return tokens.map((tok, i) => {
                const rw = rawWords[i] || {};
                const ws = Number.isFinite(Number(rw.start)) ? Number(rw.start) : (segStart + dur * (i / tokens.length));
                const we = Number.isFinite(Number(rw.end)) && Number(rw.end) >= ws
                    ? Number(rw.end)
                    : (segStart + dur * ((i + 1) / tokens.length));
                return {
                    text: _applyTextCase(tok.text, style),
                    start: ws,
                    end: Math.max(ws + 0.02, we),
                    index: i,
                    forceNewLine: tok.forceNewLine,
                };
            });
        }

        // Proportional character-weighted timing fallback when word count differs after script edits
        const weights = tokens.map(t => Math.max(1, Array.from(t.text).length));
        const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
        let acc = 0;
        return tokens.map((tok, i) => {
            const w0 = acc / totalWeight;
            acc += weights[i];
            const w1 = acc / totalWeight;
            const ws = segStart + dur * w0;
            const we = segStart + dur * w1;
            return {
                text: _applyTextCase(tok.text, style),
                start: ws,
                end: Math.max(ws + 0.02, we),
                index: i,
                forceNewLine: tok.forceNewLine,
            };
        });
    }

    function _measureWordWidth(ctx, text, letterSpacing) {
        const m = ctx.measureText(text);
        const base = Number(m?.width) || (String(text).length * 24);
        if (!letterSpacing || _COMPLEX_SCRIPT_RE.test(text)) return base;
        const count = Math.max(0, Array.from(String(text)).length - 1);
        return base + count * letterSpacing;
    }

    /**
     * Build wrapped multi-line word layout centered around (anchorX, anchorY).
     */
    function _layoutSubtitleLines(ctx, words, style, videoW, videoH, textDirection) {
        const fontSize = Math.max(16, Number(style.fontsize) || 72);
        const wrapPct = _clamp(Number(style.wrap_width_percent) || 84, 30, 96) / 100;
        const maxLineW = videoW * wrapPct;
        const maxWordsPerLine = Math.max(0, parseInt(style.max_words_per_line, 10) || 0);
        const isComplex = words.some(w => _COMPLEX_SCRIPT_RE.test(w.text));
        const letterSpacing = (textDirection === 'rtl' || isComplex) ? 0 : (Number(style.letter_spacing) || 0);
        const spaceW = Math.max(fontSize * 0.27, _measureWordWidth(ctx, ' ', 0) + (Number(style.word_spacing) || 0));
        const lineSpacing = Number.isFinite(Number(style.line_spacing)) ? Number(style.line_spacing) : Math.round(fontSize * 0.22);
        const lineHeight = Math.max(fontSize * 1.18, fontSize + lineSpacing);

        const measured = words.map(w => ({
            ...w,
            width: _measureWordWidth(ctx, w.text, letterSpacing),
        }));

        const lines = [];
        let cur = [];
        let curW = 0;

        for (let i = 0; i < measured.length; i++) {
            const w = measured[i];
            const joinGap = cur.length > 0 ? spaceW : 0;
            const exceedWidth = cur.length > 0 && (curW + joinGap + w.width > maxLineW);
            const exceedCount = maxWordsPerLine > 0 && cur.length >= maxWordsPerLine;
            if (w.forceNewLine || exceedWidth || exceedCount) {
                if (cur.length > 0) lines.push({ words: cur, width: curW });
                cur = [w];
                curW = w.width;
            } else {
                cur.push(w);
                curW += joinGap + w.width;
            }
        }
        if (cur.length > 0) lines.push({ words: cur, width: curW });

        // Balanced 2-line wrap when enabled or when 2 lines look lopsided
        if (style.balanced_two_line_wrap && lines.length === 2 && measured.length >= 3 && !measured.some(w => w.forceNewLine)) {
            const totalW = measured.reduce((s, w) => s + w.width, 0) + spaceW * (measured.length - 1);
            let bestSplit = 1;
            let bestDiff = Infinity;
            for (let s = 1; s < measured.length; s++) {
                const wA = measured.slice(0, s).reduce((acc, w) => acc + w.width, 0) + spaceW * (s - 1);
                const wB = totalW - wA - spaceW;
                if (wA <= maxLineW * 1.05 && wB <= maxLineW * 1.05) {
                    const diff = Math.abs(wA - wB);
                    if (diff < bestDiff) {
                        bestDiff = diff;
                        bestSplit = s;
                    }
                }
            }
            const lA = measured.slice(0, bestSplit);
            const lB = measured.slice(bestSplit);
            lines[0] = { words: lA, width: lA.reduce((acc, w) => acc + w.width, 0) + spaceW * (lA.length - 1) };
            lines[1] = { words: lB, width: lB.reduce((acc, w) => acc + w.width, 0) + spaceW * (lB.length - 1) };
        }

        const posX = Number.isFinite(Number(style.pos_x)) ? Number(style.pos_x) : 0.5;
        const posY = Number.isFinite(Number(style.pos_y)) ? Number(style.pos_y) : 0.72;
        const anchorX = (posX <= 2 ? posX * videoW : posX);
        const anchorY = (posY <= 2 ? posY * videoH : posY);
        const align = String(style.align || style.text_align || 'center').toLowerCase();

        const totalBlockH = lines.length * lineHeight;
        const blockTopY = anchorY - totalBlockH * 0.5;
        let maxActualW = 0;

        lines.forEach((ln, li) => {
            maxActualW = Math.max(maxActualW, ln.width);
            let startX;
            if (align === 'left') startX = anchorX - maxLineW * 0.5;
            else if (align === 'right') startX = anchorX + maxLineW * 0.5 - ln.width;
            else startX = anchorX - ln.width * 0.5;

            const lineTop = blockTopY + li * lineHeight;
            const orderedWords = textDirection === 'rtl' ? [...ln.words].reverse() : ln.words;
            let cursorX = startX;
            orderedWords.forEach((w) => {
                w.x = cursorX;
                w.y = lineTop;
                w.cx = cursorX + w.width * 0.5;
                w.cy = lineTop + fontSize * 0.52;
                w.baselineY = lineTop + fontSize * 0.86;
                w.lineIndex = li;
                cursorX += w.width + spaceW;
            });
            ln.x = startX;
            ln.y = lineTop;
            ln.height = lineHeight;
        });

        return {
            lines,
            words: measured,
            fontSize,
            lineHeight,
            spaceW,
            letterSpacing,
            anchorX,
            anchorY,
            blockX: anchorX - maxActualW * 0.5,
            blockY: blockTopY,
            blockW: maxActualW,
            blockH: totalBlockH,
        };
    }

    function _findActiveWordIndex(words, currentTime) {
        if (!words.length) return -1;
        for (let i = 0; i < words.length; i++) {
            if (currentTime >= words[i].start - 0.01 && currentTime <= words[i].end + 0.02) {
                return i;
            }
        }
        for (let i = words.length - 1; i >= 0; i--) {
            if (currentTime >= words[i].start) return i;
        }
        return 0;
    }

    function _drawStyledGlyphText(ctx, text, x, baselineY, opts = {}) {
        const useStroke = opts.useStroke !== false && (Number(opts.strokeWidth) || 0) > 0;
        const strokeWidth = Number(opts.strokeWidth) || 0;
        const strokeColor = opts.strokeColor || '#000000';
        const fillStyle = opts.fillStyle || '#FFFFFF';

        if (opts.shadowBlur > 0) {
            ctx.save();
            ctx.shadowColor = opts.shadowColor || 'rgba(0,0,0,0.65)';
            ctx.shadowBlur = opts.shadowBlur;
            ctx.shadowOffsetX = opts.shadowOffsetX || 0;
            ctx.shadowOffsetY = opts.shadowOffsetY || 3;
            if (useStroke) {
                ctx.lineJoin = 'round';
                ctx.lineCap = 'round';
                ctx.miterLimit = 2;
                ctx.strokeStyle = strokeColor;
                ctx.lineWidth = strokeWidth * 2;
                ctx.strokeText(text, x, baselineY);
            } else {
                ctx.fillStyle = fillStyle;
                ctx.fillText(text, x, baselineY);
            }
            ctx.restore();
        }

        if (useStroke) {
            ctx.save();
            ctx.lineJoin = 'round';
            ctx.lineCap = 'round';
            ctx.miterLimit = 2;
            ctx.strokeStyle = strokeColor;
            ctx.lineWidth = strokeWidth * 2;
            ctx.strokeText(text, x, baselineY);
            ctx.restore();
        }

        ctx.fillStyle = fillStyle;
        ctx.fillText(text, x, baselineY);
    }

    function _drawFourPointSpark(ctx, cx, cy, r, color, alpha = 1, rot = 0) {
        if (r <= 0.5 || alpha <= 0.01) return;
        ctx.save();
        ctx.globalAlpha *= _clamp(alpha, 0, 1);
        ctx.translate(cx, cy);
        if (rot) ctx.rotate(rot);
        ctx.fillStyle = color;
        ctx.beginPath();
        const inner = r * 0.22;
        for (let i = 0; i < 8; i++) {
            const ang = (i * Math.PI) / 4;
            const rad = (i % 2 === 0) ? r : inner;
            const px = Math.cos(ang) * rad;
            const py = Math.sin(ang) * rad;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.restore();
    }

    function _baseColors(style) {
        const textCol = style.color_text || '#FFFFFF';
        const highCol = (style.karaoke_highlight !== false && style.highlight_enabled !== false)
            ? (style.color_high || '#FFD700')
            : textCol;
        // Respect user's exact outline color (including #000000 pure black!)
        const outlineCol = style.color_outline || '#000000';
        const borderW = style.use_stroke === false ? 0 : Math.max(0, Number(style.border_width ?? 4));
        const shadowBlur = Math.max(0, Number(style.shadow_blur ?? 6));
        const shadowCol = _rgba(style.color_shadow || '#000000', _clamp((Number(style.opacity_shadow ?? 185)) / 255, 0, 1));
        return { textCol, highCol, outlineCol, borderW, shadowBlur, shadowCol };
    }

    function _drawAeDynamicHighlightBox(ctx, style, w, layout, currentTime, opts = {}) {
        if (!ctx || !style || !style.dynamic_box || !w) return;
        const rawPad = (style.high_padding !== undefined && style.high_padding !== null && style.high_padding !== '')
            ? Number(style.high_padding)
            : 8;
        const padX = Number.isFinite(rawPad) ? rawPad : 8;
        const padY = opts.padY !== undefined ? Number(opts.padY) : Math.max(2, padX * 0.55);
        const offY = (Number(style.high_offset_y) || 0) + (Number(opts.offsetY) || 0);
        let boxX = w.x - padX;
        let boxY = w.y - padY + offY;
        let boxW = Math.max(1, (Number(w.width) || 0) + padX * 2);
        let boxH = Math.max(1, layout.fontSize * 1.06 + padY * 2);

        const animMod = (typeof root !== 'undefined' && root && root.ReelsAnimEngine)
            || (typeof window !== 'undefined' && window.ReelsAnimEngine)
            || null;
        if (style.dyn_box_anim && animMod && typeof animMod.computeDynBoxScale === 'function'
            && currentTime != null && w.start != null) {
            const dscale = animMod.computeDynBoxScale(
                currentTime, w.start, w.end ?? (w.start + 0.3),
                style.dyn_box_anim_overshoot || 1.3, style.dyn_box_anim_duration || 0.15
            );
            if (Math.abs(dscale - 1.0) > 0.01) {
                const dbCx = boxX + boxW * 0.5;
                const dbCy = boxY + boxH * 0.5;
                boxW *= dscale;
                boxH *= dscale;
                boxX = dbCx - boxW * 0.5;
                boxY = dbCy - boxH * 0.5;
            }
        }
        if (boxW <= 0 || boxH <= 0) return;

        const rawOp = style.opacity_high_bg;
        let alpha = 200 / 255;
        if (rawOp !== undefined && rawOp !== null && rawOp !== '') {
            const n = Number(rawOp);
            if (Number.isFinite(n)) alpha = (n > 0 && n < 1) ? _clamp(n, 0, 1) : _clamp(n / 255, 0, 1);
        }
        const preAlpha = Number.isFinite(ctx.globalAlpha) ? ctx.globalAlpha : 1;
        const fillCol = style.color_high_bg || '#FFD700';
        const rad = Math.min(
            Math.max(0, Number(style.dynamic_radius ?? 10)),
            boxW * 0.5,
            boxH * 0.5
        );

        ctx.save();
        ctx.globalAlpha = preAlpha * alpha;
        const glowBlur = Math.max(0, Number(style.dynamic_box_glow_blur) || 0);
        if (glowBlur > 0) {
            ctx.shadowColor = fillCol;
            ctx.shadowBlur = glowBlur;
        }
        _roundRectPath(ctx, boxX, boxY, boxW, boxH, rad);
        if (style.dynamic_box_stroke && typeof ctx.stroke === 'function') {
            ctx.strokeStyle = fillCol;
            ctx.lineWidth = Math.max(0.5, Number(style.dynamic_box_stroke_width) || 3);
            ctx.lineJoin = 'round';
            ctx.stroke();
        } else if (typeof ctx.fill === 'function') {
            ctx.fillStyle = fillCol;
            ctx.fill();
            const extBorderW = Math.max(0, Number(style.dynamic_box_border_width) || 0);
            if (extBorderW > 0 && typeof ctx.stroke === 'function') {
                ctx.shadowBlur = 0;
                ctx.globalAlpha = preAlpha;
                ctx.strokeStyle = style.dynamic_box_border_color || '#FFE600';
                ctx.lineWidth = extBorderW;
                ctx.lineJoin = 'round';
                ctx.stroke();
            }
        }
        ctx.restore();
    }

    // ═══════════════════════════════════════════════════════════════════════
    // 1. ae_split_curtain — 中轴激光劈开双帘入场
    // ═══════════════════════════════════════════════════════════════════════
    function _renderSplitCurtain(ctx, layout, style, currentTime, segStart, segEnd) {
        const c = _baseColors(style);
        const inDur = Math.max(0.18, Number(style.anim_in_duration) || 0.42);
        const outDur = Math.max(0.12, Number(style.anim_out_duration) || 0.22);
        const pIn = _easeOutCubic((currentTime - segStart) / inDur);
        const pOut = (style.anim_out_type && style.anim_out_type !== 'none' && currentTime > segEnd - outDur)
            ? _clamp((segEnd - currentTime) / outDur, 0, 1)
            : 1;

        const padX = layout.fontSize * 0.65;
        const padY = layout.fontSize * 0.45;
        const fullHalfW = Math.max(40, layout.blockW * 0.5 + padX);
        const curHalfW = fullHalfW * pIn * pOut;
        const cx = layout.anchorX;
        const topY = layout.blockY - padY;
        const botY = layout.blockY + layout.blockH + padY;
        const activeIdx = _findActiveWordIndex(layout.words, currentTime);

        ctx.save();
        ctx.beginPath();
        ctx.rect(cx - curHalfW, topY, curHalfW * 2, botY - topY);
        ctx.clip();

        if (style.use_box) {
            ctx.save();
            ctx.fillStyle = _rgba(style.color_bg || '#0B1021', _clamp((Number(style.opacity_bg ?? 190)) / 255, 0, 1));
            _roundRectPath(ctx, layout.blockX - 24, layout.blockY - 14, layout.blockW + 48, layout.blockH + 28, Number(style.box_radius ?? 18));
            ctx.fill();
            ctx.restore();
        }

        layout.words.forEach((w, idx) => {
            const isActive = idx === activeIdx;
            const keepRead = Boolean(style.cumulative_highlight && idx < activeIdx);
            const fill = (isActive || keepRead) ? c.highCol : c.textCol;
            if (isActive && style.dynamic_box) {
                _drawAeDynamicHighlightBox(ctx, style, w, layout, currentTime);
            }
            _drawStyledGlyphText(ctx, w.text, w.x, w.baselineY, {
                fillStyle: fill,
                useStroke: c.borderW > 0,
                strokeWidth: c.borderW,
                strokeColor: c.outlineCol,
                shadowBlur: c.shadowBlur,
                shadowColor: c.shadowCol,
            });
        });
        ctx.restore();

        // Optical parting laser blades along left & right curtain edges during reveal
        const bladeFade = pIn < 0.995 ? (1 - Math.pow(pIn, 2.4)) : 0;
        if (bladeFade > 0.02) {
            const laserColor = style.ae_laser_color || c.highCol || '#38BDF8';
            const bladeTop = layout.blockY - layout.fontSize * 0.28;
            const bladeBot = layout.blockY + layout.blockH + layout.fontSize * 0.22;
            const bladeMid = (bladeTop + bladeBot) * 0.5;
            for (const dir of [-1, 1]) {
                const bx = cx + dir * curHalfW;
                ctx.save();
                ctx.globalAlpha *= bladeFade;
                if (typeof ctx.createLinearGradient === 'function') {
                    const haloG = ctx.createLinearGradient(bx - 22, 0, bx + 22, 0);
                    haloG.addColorStop(0, _rgba(laserColor, 0));
                    haloG.addColorStop(0.5, _rgba(laserColor, 0.58));
                    haloG.addColorStop(1, _rgba(laserColor, 0));
                    ctx.fillStyle = haloG;
                    ctx.fillRect(bx - 22, bladeTop, 44, bladeBot - bladeTop);
                }
                ctx.strokeStyle = laserColor;
                ctx.lineWidth = 5.5;
                ctx.beginPath();
                ctx.moveTo(bx, bladeTop);
                ctx.lineTo(bx, bladeBot);
                ctx.stroke();

                ctx.strokeStyle = '#FFFFFF';
                ctx.lineWidth = 2.2;
                ctx.beginPath();
                ctx.moveTo(bx, bladeTop + 6);
                ctx.lineTo(bx, bladeBot - 6);
                ctx.stroke();

                _drawFourPointSpark(ctx, bx, bladeMid, layout.fontSize * 0.42, '#FFFFFF', bladeFade, currentTime * 3);
                ctx.restore();
            }
        }
    }

    // ═══════════════════════════════════════════════════════════════════════
    // 2. gold_foil_emboss_card — 3D浮雕扫光金匾字幕卡
    // ═══════════════════════════════════════════════════════════════════════
    function _renderGoldFoilEmbossCard(ctx, layout, style, currentTime, segStart) {
        const c = _baseColors(style);
        const inDur = Math.max(0.16, Number(style.anim_in_duration) || 0.30);
        const popS = 0.88 + 0.12 * _easeOutBack(_clamp((currentTime - segStart) / inDur, 0, 1), 1.35);
        const padX = Math.max(34, layout.fontSize * 0.62);
        const padY = Math.max(22, layout.fontSize * 0.36);
        const cardX = layout.blockX - padX;
        const cardY = layout.blockY - padY;
        const cardW = layout.blockW + padX * 2;
        const cardH = layout.blockH + padY * 2;
        const rad = Number(style.box_radius ?? 24);
        const bevelLip = 8;

        ctx.save();
        ctx.translate(layout.anchorX, layout.anchorY);
        ctx.scale(popS, popS);
        ctx.translate(-layout.anchorX, -layout.anchorY);

        // 1) 3D Lower Amber Bevel Lip + Drop Shadow
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.52)';
        ctx.shadowBlur = 22;
        ctx.shadowOffsetY = 10;
        ctx.fillStyle = style.ae_plaque_bevel_color || '#92400E';
        _roundRectPath(ctx, cardX, cardY + bevelLip, cardW, cardH, rad);
        ctx.fill();
        ctx.restore();

        // 2) Ivory-Gold Embossed Surface
        ctx.save();
        if (typeof ctx.createLinearGradient === 'function') {
            const surfG = ctx.createLinearGradient(cardX, cardY, cardX, cardY + cardH);
            const customBg = style.use_box && style.color_bg ? style.color_bg : null;
            if (customBg) {
                surfG.addColorStop(0, _lerpColor(customBg, '#FFFFFF', 0.25));
                surfG.addColorStop(0.5, customBg);
                surfG.addColorStop(1, _lerpColor(customBg, '#78350F', 0.22));
            } else {
                surfG.addColorStop(0, '#FFFDF7');
                surfG.addColorStop(0.52, '#FEF3C7');
                surfG.addColorStop(1, '#FDE68A');
            }
            ctx.fillStyle = surfG;
        } else {
            ctx.fillStyle = '#FEF3C7';
        }
        _roundRectPath(ctx, cardX, cardY, cardW, cardH, rad);
        ctx.fill();

        // 3) Periodic 45° Platinum Specular Light Sweep clipped inside card
        ctx.clip();
        const cycle = ((currentTime * 0.72) % 1.85) / 1.85;
        const sweepCenter = cardX - cardH * 0.6 + cycle * (cardW + cardH * 1.4);
        if (typeof ctx.createLinearGradient === 'function') {
            const bandW = Math.max(70, cardW * 0.24);
            const sg = ctx.createLinearGradient(sweepCenter - bandW, cardY, sweepCenter + bandW, cardY + bandW * 0.9);
            sg.addColorStop(0, 'rgba(255,255,255,0)');
            sg.addColorStop(0.45, 'rgba(255,255,255,0.52)');
            sg.addColorStop(0.55, 'rgba(254,240,138,0.44)');
            sg.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = sg;
            ctx.fillRect(cardX, cardY, cardW, cardH);
        }
        ctx.restore();

        // 4) Double Gold Filigree Border & Corner Rivets
        ctx.save();
        ctx.strokeStyle = style.ae_plaque_border_color || '#D97706';
        ctx.lineWidth = 3.5;
        _roundRectPath(ctx, cardX, cardY, cardW, cardH, rad);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(217, 119, 6, 0.45)';
        ctx.lineWidth = 1.4;
        _roundRectPath(ctx, cardX + 8, cardY + 8, Math.max(10, cardW - 16), Math.max(10, cardH - 16), Math.max(4, rad - 6));
        ctx.stroke();

        const rivetOffset = 16;
        for (const [rx, ry] of [
            [cardX + rivetOffset, cardY + rivetOffset],
            [cardX + cardW - rivetOffset, cardY + rivetOffset],
            [cardX + rivetOffset, cardY + cardH - rivetOffset],
            [cardX + cardW - rivetOffset, cardY + cardH - rivetOffset],
        ]) {
            _drawFourPointSpark(ctx, rx, ry, 6.5, '#B45309', 0.78, Math.PI * 0.25);
        }
        ctx.restore();

        // 5) Plaque Typography + Crimson-Gold Active Capsule
        const activeIdx = _findActiveWordIndex(layout.words, currentTime);
        const baseInk = (style.color_text && style.color_text.toUpperCase() !== '#FFFFFF') ? style.color_text : '#1C1917';
        const activeCapsuleBg = style.color_high_bg || '#B91C1C';
        const activeInk = (style.color_high && style.color_high.toUpperCase() !== baseInk.toUpperCase()) ? style.color_high : '#FEF08A';

        layout.words.forEach((w, idx) => {
            const isActive = idx === activeIdx;
            if (isActive) {
                const wPop = 1 + 0.06 * _springEval((currentTime - w.start) * 5);
                ctx.save();
                ctx.translate(w.cx, w.cy);
                ctx.scale(wPop, wPop);
                ctx.translate(-w.cx, -w.cy);

                const pH = layout.fontSize * 1.10;
                const pY = w.y - layout.fontSize * 0.04;
                if (style.dynamic_box) {
                    _drawAeDynamicHighlightBox(ctx, style, w, layout, currentTime);
                } else {
                    ctx.fillStyle = activeCapsuleBg;
                    ctx.shadowColor = 'rgba(185, 28, 28, 0.35)';
                    ctx.shadowBlur = 10;
                    _roundRectPath(ctx, w.x - 14, pY, w.width + 28, pH, pH * 0.32);
                    ctx.fill();
                    ctx.shadowBlur = 0;
                    ctx.strokeStyle = '#F59E0B';
                    ctx.lineWidth = 2.2;
                    ctx.stroke();
                }

                _drawStyledGlyphText(ctx, w.text, w.x, w.baselineY, {
                    fillStyle: activeInk,
                    useStroke: false,
                    strokeWidth: 0,
                    shadowBlur: 0,
                });
                ctx.restore();
            } else {
                _drawStyledGlyphText(ctx, w.text, w.x, w.baselineY, {
                    fillStyle: baseInk,
                    useStroke: style.use_stroke === true && Number(style.border_width) > 0 && style.color_text !== '#1C1917',
                    strokeWidth: style.use_stroke ? Math.min(3, c.borderW) : 0,
                    strokeColor: c.outlineCol,
                    shadowBlur: 0,
                });
            }
        });

        ctx.restore();
    }

    // ═══════════════════════════════════════════════════════════════════════
    // 3. underline_brush_draw — 12道旋转圣光柱 + 双色荧光笔刷下划线
    // ═══════════════════════════════════════════════════════════════════════
    function _renderUnderlineBrushDraw(ctx, layout, style, currentTime, segStart, segEnd) {
        const c = _baseColors(style);
        const activeIdx = _findActiveWordIndex(layout.words, currentTime);
        const activeWord = layout.words[Math.max(0, activeIdx)] || layout.words[0];
        const rayColor = style.holy_glow_color || style.color_high || '#FDE047';

        // 1) 12 Rotating Golden Holy Light Rays behind active word
        if (activeWord) {
            const rayCx = activeWord.cx;
            const rayCy = activeWord.cy;
            const rayRadius = Math.max(layout.fontSize * 2.35, activeWord.width * 0.95);
            const baseRot = currentTime * 0.42;

            ctx.save();
            if (typeof ctx.createRadialGradient === 'function') {
                const coreG = ctx.createRadialGradient(rayCx, rayCy, 0, rayCx, rayCy, rayRadius * 0.82);
                coreG.addColorStop(0, _rgba(rayColor, 0.44));
                coreG.addColorStop(0.5, _rgba('#F59E0B', 0.18));
                coreG.addColorStop(1, _rgba(rayColor, 0));
                ctx.fillStyle = coreG;
                ctx.beginPath();
                ctx.arc(rayCx, rayCy, rayRadius * 0.82, 0, Math.PI * 2);
                ctx.fill();
            }

            const rayCount = 12;
            for (let ri = 0; ri < rayCount; ri++) {
                const aMid = baseRot + (ri * Math.PI * 2) / rayCount;
                const halfSpread = 0.085 + (ri % 2) * 0.035;
                const len = rayRadius * (ri % 2 === 0 ? 1.05 : 0.78);
                ctx.beginPath();
                ctx.moveTo(rayCx, rayCy);
                ctx.lineTo(rayCx + Math.cos(aMid - halfSpread) * len, rayCy + Math.sin(aMid - halfSpread) * len);
                ctx.lineTo(rayCx + Math.cos(aMid + halfSpread) * len, rayCy + Math.sin(aMid + halfSpread) * len);
                ctx.closePath();
                if (typeof ctx.createRadialGradient === 'function') {
                    const rg = ctx.createRadialGradient(rayCx, rayCy, 0, rayCx, rayCy, len);
                    rg.addColorStop(0, _rgba('#FFFBEB', 0.36));
                    rg.addColorStop(0.55, _rgba(rayColor, 0.16));
                    rg.addColorStop(1, _rgba(rayColor, 0));
                    ctx.fillStyle = rg;
                } else {
                    ctx.fillStyle = _rgba(rayColor, 0.18);
                }
                ctx.fill();
            }
            ctx.restore();
        }

        // 2) Progressive Diacritic-Safe Two-Tone Marker Brush Underline per line
        const segProgress = _clamp((currentTime - segStart) / Math.max(0.08, segEnd - segStart), 0, 1);
        const brushPrimary = style.underline_color || style.color_high_bg || '#F59E0B';
        const brushSecondary = style.color_high || '#FEF08A';

        layout.lines.forEach((ln) => {
            const firstW = ln.words[0];
            const lastW = ln.words[ln.words.length - 1];
            if (!firstW || !lastW) return;
            const lineStart = firstW.start;
            const lineEnd = Math.max(lineStart + 0.05, lastW.end);
            const lineP = _clamp((currentTime - lineStart) / (lineEnd - lineStart), 0, segProgress >= 0.99 ? 1 : 1);
            if (currentTime < lineStart - 0.02) return;

            const drawW = Math.max(8, ln.width * _easeOutCubic(lineP));
            const ux = ln.x - 6;
            // Positioned safely below diacritics & descenders
            const uy = ln.y + layout.fontSize * 0.98;
            const barH = Math.max(8, layout.fontSize * 0.17);

            ctx.save();
            if (typeof ctx.createLinearGradient === 'function') {
                const bg = ctx.createLinearGradient(ux, uy, ux + drawW + 12, uy);
                bg.addColorStop(0, brushPrimary);
                bg.addColorStop(0.7, brushSecondary);
                bg.addColorStop(1, brushPrimary);
                ctx.fillStyle = bg;
            } else {
                ctx.fillStyle = brushPrimary;
            }
            ctx.beginPath();
            ctx.moveTo(ux + 4, uy + barH * 0.2);
            ctx.quadraticCurveTo(ux + drawW * 0.5, uy - barH * 0.18, ux + drawW + 10, uy + barH * 0.12);
            ctx.lineTo(ux + drawW + 6, uy + barH);
            ctx.quadraticCurveTo(ux + drawW * 0.48, uy + barH * 0.78, ux, uy + barH * 0.92);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
        });

        // 3) Crisp Foreground Lyrics
        layout.words.forEach((w, idx) => {
            const isActive = idx === activeIdx;
            const isRead = idx < activeIdx;
            const fill = isActive ? c.highCol : (style.cumulative_highlight && isRead ? c.highCol : c.textCol);
            const scale = isActive ? (1 + 0.08 * _springEval((currentTime - w.start) * 6)) : 1;
            ctx.save();
            if (scale !== 1) {
                ctx.translate(w.cx, w.cy);
                ctx.scale(scale, scale);
                ctx.translate(-w.cx, -w.cy);
            }
            if (isActive && style.dynamic_box) {
                _drawAeDynamicHighlightBox(ctx, style, w, layout, currentTime);
            }
            _drawStyledGlyphText(ctx, w.text, w.x, w.baselineY, {
                fillStyle: fill,
                useStroke: c.borderW > 0,
                strokeWidth: c.borderW,
                strokeColor: c.outlineCol,
                shadowBlur: c.shadowBlur,
                shadowColor: c.shadowCol,
            });
            ctx.restore();
        });
    }

    // ═══════════════════════════════════════════════════════════════════════
    // 4. ae_jelly_cascade — 果冻瀑布逐词弹跳
    // ═══════════════════════════════════════════════════════════════════════
    function _renderJellyCascade(ctx, layout, style, currentTime, segStart) {
        const c = _baseColors(style);
        const activeIdx = _findActiveWordIndex(layout.words, currentTime);
        const stagger = 0.055;

        layout.words.forEach((w, idx) => {
            const triggerT = style.hide_until_spoken ? w.start : (segStart + idx * stagger);
            const elapsed = currentTime - triggerT;
            if (elapsed < -0.005) return;

            const u = Math.max(0, elapsed);
            const dropP = _clamp(u / 0.18, 0, 1);
            const dropY = -(1 - _easeOutCubic(dropP)) * layout.fontSize * 0.82;
            const jOsc = Math.exp(-5.4 * u) * Math.sin(u * Math.PI * 3.4);
            const sx = 1 + 0.22 * jOsc;
            const sy = 1 - 0.16 * jOsc;
            const alpha = _clamp(u / 0.09, 0, 1);
            const isActive = idx === activeIdx;

            ctx.save();
            ctx.globalAlpha *= alpha;
            ctx.translate(w.cx, w.baselineY + dropY);
            ctx.scale(sx, sy);
            ctx.translate(-w.cx, -w.baselineY);

            if (isActive && style.dynamic_box) {
                _drawAeDynamicHighlightBox(ctx, style, w, layout, currentTime);
            }

            _drawStyledGlyphText(ctx, w.text, w.x, w.baselineY, {
                fillStyle: isActive ? c.highCol : c.textCol,
                useStroke: c.borderW > 0,
                strokeWidth: c.borderW,
                strokeColor: c.outlineCol,
                shadowBlur: c.shadowBlur,
                shadowColor: c.shadowCol,
            });
            ctx.restore();
        });
    }

    // ═══════════════════════════════════════════════════════════════════════
    // 5. sticker_word_zoom — 双层刀模贴纸弹性变焦 + 邻词推挤重排
    // ═══════════════════════════════════════════════════════════════════════
    function _renderStickerWordZoom(ctx, layout, style, currentTime, segStart) {
        const c = _baseColors(style);
        const activeIdx = _findActiveWordIndex(layout.words, currentTime);
        const peakZoom = Math.max(1.18, Number(style.highlight_scale || 136) / 100, 1.36);
        const outerStickerCol = style.sticker_outer_color || '#FFFFFF';
        const innerStickerCol = style.sticker_inner_color || c.outlineCol || '#111827';
        const innerW = Math.max(3, c.borderW || 4.5);
        const outerW = innerW * 2.15;

        const renderQueue = [];

        layout.lines.forEach((ln) => {
            // Compute per-word scale first, then reflow horizontal positions so zoomed words push neighbors cleanly
            const scales = ln.words.map((w) => {
                const isAct = w.index === activeIdx;
                if (!isAct) return 1.0;
                const u = Math.max(0, currentTime - w.start);
                return 1 + (peakZoom - 1) * _clamp(_springEval(u * 6.5), 0, 1.15);
            });

            const extraHalfWidths = ln.words.map((w, i) => w.width * (scales[i] - 1) * 0.5);
            const totalExtra = extraHalfWidths.reduce((s, v) => s + v * 2, 0);
            let runShift = -totalExtra * 0.5;

            ln.words.forEach((w, i) => {
                runShift += extraHalfWidths[i];
                const drawShiftX = runShift;
                runShift += extraHalfWidths[i];
                renderQueue.push({
                    word: w,
                    scale: scales[i],
                    shiftX: drawShiftX,
                    isActive: w.index === activeIdx,
                });
            });
        });

        // Entry vertical motion blur fade
        const entryP = _clamp((currentTime - segStart) / Math.max(0.14, Number(style.anim_in_duration) || 0.24), 0, 1);
        const entryDy = (1 - _easeOutCubic(entryP)) * layout.fontSize * 0.42;

        // Sort by scale so the zoomed hero sticker renders cleanly on top
        renderQueue.sort((a, b) => a.scale - b.scale);

        renderQueue.forEach(({ word: w, scale, shiftX, isActive }) => {
            if (style.hide_until_spoken && currentTime < w.start - 0.01) return;

            const cx = w.cx + shiftX;
            const cy = w.cy + entryDy;

            // Shockwave ring behind active zoomed word
            if (isActive) {
                const pulseP = _clamp((currentTime - w.start) / 0.38, 0, 1);
                if (pulseP > 0 && pulseP < 1) {
                    ctx.save();
                    ctx.globalAlpha *= (1 - pulseP) * 0.72;
                    ctx.strokeStyle = c.highCol;
                    ctx.lineWidth = 4 * (1 - pulseP * 0.6);
                    const ringR = Math.max(w.width * 0.45, layout.fontSize * 0.55) * (0.75 + pulseP * 0.95);
                    ctx.beginPath();
                    ctx.ellipse(cx, cy, ringR * 1.25, ringR * 0.78, 0, 0, Math.PI * 2);
                    ctx.stroke();
                    ctx.restore();
                }
            }

            ctx.save();
            ctx.globalAlpha *= entryP;
            ctx.translate(cx, cy);
            ctx.scale(scale, scale);
            ctx.translate(-w.cx, -w.cy);

            if (isActive && style.dynamic_box) {
                _drawAeDynamicHighlightBox(ctx, style, w, layout, currentTime);
            }

            // Outer white die-cut sticker border
            ctx.save();
            ctx.shadowColor = 'rgba(0,0,0,0.45)';
            ctx.shadowBlur = 12;
            ctx.shadowOffsetY = 5;
            ctx.lineJoin = 'round';
            ctx.lineCap = 'round';
            ctx.miterLimit = 2;
            ctx.strokeStyle = outerStickerCol;
            ctx.lineWidth = outerW * 2;
            ctx.strokeText(w.text, w.x, w.baselineY);
            ctx.restore();

            // Inner dark contour + vibrant fill
            _drawStyledGlyphText(ctx, w.text, w.x, w.baselineY, {
                fillStyle: isActive ? c.highCol : c.textCol,
                useStroke: true,
                strokeWidth: innerW,
                strokeColor: innerStickerCol,
                shadowBlur: 0,
            });
            ctx.restore();
        });
    }

    // ═══════════════════════════════════════════════════════════════════════
    // 6. extruded_3d_gold — 12层3D金属立体挤出翻转
    // ═══════════════════════════════════════════════════════════════════════
    function _renderExtruded3dGold(ctx, layout, style, currentTime, segStart) {
        const c = _baseColors(style);
        const activeIdx = _findActiveWordIndex(layout.words, currentTime);
        const depthLayers = 12;
        const extrudeDeep = style.ae_extrude_deep_color || '#8E1022';
        const extrudeMid = style.ae_extrude_mid_color || '#C8192E';
        const extrudeTop = style.ae_extrude_top_color || '#F59E0B';

        layout.words.forEach((w, idx) => {
            const trigger = style.hide_until_spoken ? w.start : (segStart + idx * 0.05);
            const u = currentTime - trigger;
            if (u < -0.01) return;

            const flipP = _clamp(_springEval(Math.max(0, u) * 4.5), 0, 1.12);
            const isActive = idx === activeIdx;
            const scale = (0.78 + 0.22 * flipP) * (isActive ? 1.09 : 1.0);
            const tiltSkew = (1 - _clamp(u / 0.26, 0, 1)) * 0.24;

            ctx.save();
            ctx.globalAlpha *= _clamp(u / 0.08, 0, 1);
            ctx.translate(w.cx, w.cy);
            if (typeof ctx.transform === 'function' && Math.abs(tiltSkew) > 0.002) {
                ctx.transform(scale, 0, -tiltSkew, scale, 0, 0);
            } else {
                ctx.scale(scale, scale);
            }
            ctx.translate(-w.cx, -w.cy);

            if (isActive && style.dynamic_box) {
                _drawAeDynamicHighlightBox(ctx, style, w, layout, currentTime);
            }

            // 12-layer cascading metallic 3D depth extrusion (back to front)
            for (let layer = depthLayers; layer >= 1; layer--) {
                const frac = 1 - layer / depthLayers;
                const dx = layer * 0.65;
                const dy = layer * 1.05;
                const layerCol = frac < 0.5
                    ? _lerpColor(extrudeDeep, extrudeMid, frac * 2)
                    : _lerpColor(extrudeMid, extrudeTop, (frac - 0.5) * 2);
                ctx.save();
                if (layer === depthLayers) {
                    ctx.shadowColor = 'rgba(0,0,0,0.62)';
                    ctx.shadowBlur = 14;
                    ctx.shadowOffsetY = 6;
                }
                ctx.lineJoin = 'round';
                ctx.strokeStyle = layerCol;
                ctx.lineWidth = Math.max(3, c.borderW) * 1.6;
                ctx.strokeText(w.text, w.x + dx, w.baselineY + dy);
                ctx.fillStyle = layerCol;
                ctx.fillText(w.text, w.x + dx, w.baselineY + dy);
                ctx.restore();
            }

            // Front specular metallic face with 45° sweeping gleam
            let faceFill = isActive ? c.highCol : c.textCol;
            if (typeof ctx.createLinearGradient === 'function') {
                const sweep = ((currentTime * 1.15 + idx * 0.18) % 1.6) / 1.6;
                const gx0 = w.x - 20;
                const gx1 = w.x + w.width + 20;
                const fg = ctx.createLinearGradient(gx0, w.y, gx1, w.y + layout.fontSize);
                const baseFace = isActive ? (style.color_high || '#FFE066') : (style.color_text || '#FFF7D6');
                fg.addColorStop(0, baseFace);
                fg.addColorStop(_clamp(sweep - 0.12, 0, 1), baseFace);
                fg.addColorStop(_clamp(sweep, 0, 1), '#FFFFFF');
                fg.addColorStop(_clamp(sweep + 0.14, 0, 1), '#FDE047');
                fg.addColorStop(1, baseFace);
                faceFill = fg;
            }

            _drawStyledGlyphText(ctx, w.text, w.x, w.baselineY, {
                fillStyle: faceFill,
                useStroke: c.borderW > 0,
                strokeWidth: Math.max(2, c.borderW * 0.75),
                strokeColor: c.outlineCol,
                shadowBlur: 0,
            });
            ctx.restore();
        });
    }

    // ═══════════════════════════════════════════════════════════════════════
    // 7. saber_light_trace — Saber光学激光描边追踪
    // ═══════════════════════════════════════════════════════════════════════
    function _renderSaberLightTrace(ctx, layout, style, currentTime, segStart) {
        const c = _baseColors(style);
        const activeIdx = _findActiveWordIndex(layout.words, currentTime);
        const saberColor = style.ae_saber_color || c.highCol || '#F59E0B';
        const inDur = Math.max(0.25, Number(style.anim_in_duration) || 0.48);

        layout.words.forEach((w, idx) => {
            const trigger = style.hide_until_spoken ? w.start : (segStart + idx * 0.045);
            const u = currentTime - trigger;
            if (u < -0.01) return;

            const fillReveal = _clamp((u - 0.08) / (inDur * 0.75), 0, 1);
            const isActive = idx === activeIdx;
            const dashPeriod = Math.max(36, layout.fontSize * 0.85);
            const dashOffset = -currentTime * 190 - idx * 23;

            // Crisp dark base contour + progressive fill
            if (fillReveal > 0.02) {
                ctx.save();
                ctx.globalAlpha *= fillReveal;
                if (isActive && style.dynamic_box) {
                    _drawAeDynamicHighlightBox(ctx, style, w, layout, currentTime);
                }
                _drawStyledGlyphText(ctx, w.text, w.x, w.baselineY, {
                    fillStyle: isActive ? c.highCol : c.textCol,
                    useStroke: c.borderW > 0,
                    strokeWidth: c.borderW,
                    strokeColor: c.outlineCol,
                    shadowBlur: c.shadowBlur,
                    shadowColor: c.shadowCol,
                });
                ctx.restore();
            }

            // 3-Pass Optical Saber Laser Outline (Halo -> Plasma Beam -> White-Hot Core)
            const saberIntensity = isActive ? 1.0 : (u < inDur * 1.3 ? (1 - _clamp((u - inDur * 0.5) / inDur, 0, 0.55)) : 0.45);
            if (saberIntensity > 0.04 && typeof ctx.setLineDash === 'function') {
                ctx.save();
                ctx.globalAlpha *= saberIntensity;
                ctx.lineJoin = 'round';
                ctx.lineCap = 'round';
                ctx.setLineDash([dashPeriod * 0.62, dashPeriod * 0.38]);
                ctx.lineDashOffset = dashOffset;

                // Stage 1: Outer optical plasma halo
                ctx.save();
                ctx.shadowColor = saberColor;
                ctx.shadowBlur = 22;
                ctx.strokeStyle = _rgba(saberColor, 0.72);
                ctx.lineWidth = 7.5;
                ctx.strokeText(w.text, w.x, w.baselineY);
                ctx.restore();

                // Stage 2: High-energy saber beam
                ctx.strokeStyle = saberColor;
                ctx.lineWidth = 3.8;
                ctx.strokeText(w.text, w.x, w.baselineY);

                // Stage 3: White-hot laser core
                ctx.strokeStyle = '#FFFFFF';
                ctx.lineWidth = 1.6;
                ctx.strokeText(w.text, w.x, w.baselineY);

                ctx.setLineDash([]);
                ctx.restore();
            }
        });
    }

    // ═══════════════════════════════════════════════════════════════════════
    // 8. magnetic_wave_karaoke — 磁力波排斥卡拉OK + 火花冲击波
    // ═══════════════════════════════════════════════════════════════════════
    function _renderMagneticWaveKaraoke(ctx, layout, style, currentTime) {
        const c = _baseColors(style);
        const activeIdx = _findActiveWordIndex(layout.words, currentTime);
        const activeWord = layout.words[activeIdx] || null;
        const activePulse = activeWord
            ? Math.sin(_clamp((currentTime - activeWord.start) / Math.max(0.14, activeWord.end - activeWord.start), 0, 1) * Math.PI)
            : 0;

        // Shockwave ring & 10 radial micro-sparks around active spoken word
        if (activeWord) {
            const sparkP = _clamp((currentTime - activeWord.start) / 0.44, 0, 1);
            if (sparkP > 0 && sparkP < 1) {
                const ringR = Math.max(activeWord.width * 0.52, layout.fontSize * 0.62) * (0.55 + sparkP * 0.95);
                ctx.save();
                ctx.globalAlpha *= (1 - sparkP) * 0.75;
                ctx.strokeStyle = c.highCol;
                ctx.lineWidth = 3.2 * (1 - sparkP * 0.5);
                ctx.beginPath();
                ctx.arc(activeWord.cx, activeWord.cy, ringR, 0, Math.PI * 2);
                ctx.stroke();

                const sparkCount = 10;
                for (let si = 0; si < sparkCount; si++) {
                    const ang = (si * Math.PI * 2) / sparkCount + activeWord.index * 0.37;
                    const dist = ringR * (0.82 + _hash(si + activeWord.index * 11) * 0.45);
                    const sx = activeWord.cx + Math.cos(ang) * dist;
                    const sy = activeWord.cy + Math.sin(ang) * dist * 0.72;
                    _drawFourPointSpark(ctx, sx, sy, (6 + (si % 3) * 2.5) * (1 - sparkP * 0.6), si % 2 === 0 ? '#FFFFFF' : c.highCol, 1 - sparkP, ang);
                }
                ctx.restore();
            }
        }

        layout.words.forEach((w, idx) => {
            if (style.hide_until_spoken && currentTime < w.start - 0.01) return;
            const isActive = idx === activeIdx;
            let magPushX = 0;
            let magLiftY = 0;
            let magTilt = 0;
            let scale = 1.0;

            if (activeWord && w.lineIndex === activeWord.lineIndex) {
                const distIdx = idx - activeIdx;
                if (distIdx === 0) {
                    const spring = _clamp(_springEval((currentTime - w.start) * 7), 0, 1.15);
                    scale = 1 + 0.19 * spring;
                    magLiftY = -layout.fontSize * 0.16 * (0.45 + 0.55 * activePulse);
                } else if (Math.abs(distIdx) <= 2) {
                    const falloff = Math.abs(distIdx) === 1 ? 1.0 : 0.42;
                    const dirSign = w.cx >= activeWord.cx ? 1 : -1;
                    magPushX = dirSign * layout.fontSize * 0.22 * falloff * (0.4 + 0.6 * activePulse);
                    magTilt = dirSign * 0.055 * falloff * (0.4 + 0.6 * activePulse);
                    magLiftY = layout.fontSize * 0.04 * falloff;
                }
            }

            ctx.save();
            ctx.translate(w.cx + magPushX, w.cy + magLiftY);
            if (magTilt) ctx.rotate(magTilt);
            if (scale !== 1) ctx.scale(scale, scale);
            ctx.translate(-w.cx, -w.cy);

            if (isActive && style.dynamic_box) {
                _drawAeDynamicHighlightBox(ctx, style, w, layout, currentTime);
            }

            _drawStyledGlyphText(ctx, w.text, w.x, w.baselineY, {
                fillStyle: isActive ? c.highCol : c.textCol,
                useStroke: c.borderW > 0,
                strokeWidth: c.borderW,
                strokeColor: c.outlineCol,
                shadowBlur: isActive ? Math.max(12, c.shadowBlur) : c.shadowBlur,
                shadowColor: isActive ? _rgba(c.highCol, 0.55) : c.shadowCol,
            });
            ctx.restore();
        });
    }

    // ═══════════════════════════════════════════════════════════════════════
    // 9. particle_morph_gold — 鎏金粒子聚拢成型 & 金沙散逸
    // ═══════════════════════════════════════════════════════════════════════
    function _renderParticleMorphGold(ctx, layout, style, currentTime, segStart, segEnd) {
        const c = _baseColors(style);
        const inDur = Math.max(0.28, Number(style.anim_in_duration) || 0.52);
        const outDur = Math.max(0.22, Number(style.anim_out_duration) || 0.34);
        const pIn = _clamp((currentTime - segStart) / inDur, 0, 1);
        const pOut = currentTime > segEnd - outDur ? _clamp((segEnd - currentTime) / outDur, 0, 1) : 1;
        const activeIdx = _findActiveWordIndex(layout.words, currentTime);
        const goldPrimary = style.color_high || '#FDE047';
        const goldWarm = '#F59E0B';

        // Left-to-right golden glow clip reveal for the solid glyphs
        const revealX = layout.blockX - 30 + (layout.blockW + 60) * _easeOutCubic(pIn);
        ctx.save();
        ctx.globalAlpha *= pOut;
        ctx.beginPath();
        ctx.rect(layout.blockX - 40, layout.blockY - 40, Math.max(0, revealX - (layout.blockX - 40)), layout.blockH + 80);
        ctx.clip();

        layout.words.forEach((w, idx) => {
            const isActive = idx === activeIdx;
            if (isActive && style.dynamic_box) {
                _drawAeDynamicHighlightBox(ctx, style, w, layout, currentTime);
            }
            _drawStyledGlyphText(ctx, w.text, w.x, w.baselineY, {
                fillStyle: isActive ? goldPrimary : c.textCol,
                useStroke: c.borderW > 0,
                strokeWidth: c.borderW,
                strokeColor: c.outlineCol,
                shadowBlur: Math.max(8, c.shadowBlur),
                shadowColor: isActive ? _rgba(goldPrimary, 0.55) : c.shadowCol,
            });
        });
        ctx.restore();

        // Curl-Noise Vortex Particle Cloud (converges on entrance, orbits active word, dissolves into drifting gold sand on exit)
        const isDissolving = pOut < 0.99;
        layout.words.forEach((w, wIdx) => {
            const pCount = Math.min(28, Math.max(10, Math.round(w.width / 12)));
            const isActive = wIdx === activeIdx;
            for (let pi = 0; pi < pCount; pi++) {
                const seed = wIdx * 73 + pi * 17 + 5;
                const h1 = _hash(seed);
                const h2 = _hash(seed + 101);
                const h3 = _hash(seed + 211);
                const targetX = w.x + h1 * w.width;
                const targetY = w.y + (0.18 + h2 * 0.72) * layout.fontSize;

                let px = targetX;
                let py = targetY;
                let pAlpha = 0;

                if (pIn < 0.995) {
                    const scatter = Math.pow(1 - pIn, 1.85);
                    const vortexAng = h3 * Math.PI * 2 + scatter * 3.4;
                    const vortexR = (38 + h1 * 95) * scatter;
                    px = targetX + Math.cos(vortexAng) * vortexR;
                    py = targetY + Math.sin(vortexAng) * vortexR - scatter * 22;
                    pAlpha = Math.sin(pIn * Math.PI) * 0.92 + (1 - pIn) * 0.45;
                } else if (isDissolving) {
                    const drift = 1 - pOut;
                    px = targetX + drift * (45 + h1 * 85);
                    py = targetY - drift * (24 + h2 * 56) + Math.sin(drift * 6 + h3 * 6) * 10;
                    pAlpha = pOut * 0.9;
                } else if (isActive && pi % 3 === 0) {
                    px = targetX + Math.sin(currentTime * 3.2 + seed) * 8;
                    py = targetY - ((currentTime * 24 + h2 * 30) % 26);
                    pAlpha = 0.52 * (0.5 + 0.5 * Math.sin(currentTime * 6 + seed));
                }

                if (pAlpha <= 0.03) continue;
                const pr = (1.6 + h3 * 2.8) * (isActive ? 1.15 : 1);
                ctx.save();
                ctx.globalAlpha *= _clamp(pAlpha, 0, 1);
                ctx.fillStyle = pi % 2 === 0 ? '#FFFBEB' : (pi % 3 === 0 ? goldPrimary : goldWarm);
                ctx.beginPath();
                ctx.arc(px, py, pr, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
            }
        });
    }

    // ═══════════════════════════════════════════════════════════════════════
    // 10. liquid_molten_gold — 液态熔金流光字
    // ═══════════════════════════════════════════════════════════════════════
    function _renderLiquidMoltenGold(ctx, layout, style, currentTime, segStart) {
        const c = _baseColors(style);
        const activeIdx = _findActiveWordIndex(layout.words, currentTime);
        const inDur = Math.max(0.18, Number(style.anim_in_duration) || 0.30);
        const pop = 0.86 + 0.14 * _easeOutBack(_clamp((currentTime - segStart) / inDur, 0, 1));

        ctx.save();
        ctx.translate(layout.anchorX, layout.anchorY);
        ctx.scale(pop, pop);
        ctx.translate(-layout.anchorX, -layout.anchorY);

        layout.words.forEach((w, idx) => {
            if (style.hide_until_spoken && currentTime < w.start - 0.01) return;
            const isActive = idx === activeIdx;
            const wScale = isActive ? (1 + 0.10 * _springEval((currentTime - w.start) * 6)) : 1;

            ctx.save();
            if (wScale !== 1) {
                ctx.translate(w.cx, w.cy);
                ctx.scale(wScale, wScale);
                ctx.translate(-w.cx, -w.cy);
            }

            if (isActive && style.dynamic_box) {
                _drawAeDynamicHighlightBox(ctx, style, w, layout, currentTime);
            }

            // Outer royal crimson/espresso rim + inner burnished gold rim
            const outerRim = style.ae_molten_outer_rim || (c.borderW > 0 ? c.outlineCol : '#450A0A');
            ctx.save();
            ctx.shadowColor = 'rgba(0,0,0,0.58)';
            ctx.shadowBlur = 12;
            ctx.shadowOffsetY = 4;
            ctx.lineJoin = 'round';
            ctx.strokeStyle = outerRim;
            ctx.lineWidth = Math.max(4, c.borderW || 5) * 2.1;
            ctx.strokeText(w.text, w.x, w.baselineY);
            ctx.restore();

            ctx.save();
            ctx.lineJoin = 'round';
            ctx.strokeStyle = '#B45309';
            ctx.lineWidth = Math.max(2, (c.borderW || 5) * 0.95);
            ctx.strokeText(w.text, w.x, w.baselineY);
            ctx.restore();

            // Sine-drifting diagonal molten-gold LinearGradient
            let fill = isActive ? c.highCol : '#FDE047';
            if (typeof ctx.createLinearGradient === 'function') {
                const drift = Math.sin(currentTime * 2.6 + idx * 0.7) * 0.25 + 0.5;
                const mg = ctx.createLinearGradient(w.x, w.y, w.x + w.width, w.y + layout.fontSize);
                mg.addColorStop(0, '#B45309');
                mg.addColorStop(_clamp(drift - 0.22, 0.05, 0.9), '#F59E0B');
                mg.addColorStop(_clamp(drift, 0.1, 0.92), isActive ? '#FFFFFF' : '#FEF9C3');
                mg.addColorStop(_clamp(drift + 0.20, 0.15, 0.96), '#FACC15');
                mg.addColorStop(1, '#92400E');
                fill = mg;
            }
            ctx.fillStyle = fill;
            ctx.fillText(w.text, w.x, w.baselineY);
            ctx.restore();
        });

        ctx.restore();
    }

    // ═══════════════════════════════════════════════════════════════════════
    // 11. motion_blur_whip_slam — 高速鞭甩5重残影重砸
    // ═══════════════════════════════════════════════════════════════════════
    function _renderMotionBlurWhipSlam(ctx, layout, style, currentTime, segStart) {
        const c = _baseColors(style);
        const activeIdx = _findActiveWordIndex(layout.words, currentTime);
        const inDur = Math.max(0.18, Number(style.anim_in_duration) || 0.28);
        const u = Math.max(0, currentTime - segStart);
        const flyP = _clamp(u / (inDur * 0.68), 0, 1);
        const whipX = -(1 - Math.pow(flyP, 0.42)) * 560;

        // Damped impact squash-and-stretch rebound right as flyP lands
        const landU = Math.max(0, u - inDur * 0.58);
        const slamOsc = landU > 0 ? Math.exp(-9.5 * landU) * Math.cos(landU * 26) : 0;
        const sx = flyP < 0.95 ? 1.24 : (1 + 0.16 * slamOsc);
        const sy = flyP < 0.95 ? 0.84 : (1 - 0.12 * slamOsc);

        const drawPass = (offsetX, alphaMul, stretchX) => {
            ctx.save();
            ctx.globalAlpha *= alphaMul;
            ctx.translate(layout.anchorX + offsetX, layout.anchorY);
            ctx.scale(sx * stretchX, sy);
            ctx.translate(-layout.anchorX, -layout.anchorY);

            layout.words.forEach((w, idx) => {
                const isActive = idx === activeIdx;
                if (isActive && style.dynamic_box && alphaMul >= 0.8) {
                    _drawAeDynamicHighlightBox(ctx, style, w, layout, currentTime);
                }
                _drawStyledGlyphText(ctx, w.text, w.x, w.baselineY, {
                    fillStyle: isActive ? c.highCol : c.textCol,
                    useStroke: c.borderW > 0,
                    strokeWidth: c.borderW,
                    strokeColor: c.outlineCol,
                    shadowBlur: alphaMul > 0.8 ? c.shadowBlur : 0,
                    shadowColor: c.shadowCol,
                });
            });
            ctx.restore();
        };

        // 5 trailing motion-blur ghosts during high-speed whip fly-in
        if (flyP < 0.98) {
            const ghostTrail = (1 - flyP) * 195;
            for (let g = 5; g >= 1; g--) {
                const frac = g / 5;
                drawPass(whipX - ghostTrail * frac, 0.16 * (1 - frac * 0.65), 1 + frac * 0.28);
            }
        }

        drawPass(whipX, 1.0, 1.0);
    }

    // ═══════════════════════════════════════════════════════════════════════
    // 12. whip_streak_sticker — 8向动感甩入白边贴纸
    // ═══════════════════════════════════════════════════════════════════════
    const _WHIP_DIRS = [
        [-420, 0, 0, 1],       // 0: Left horizontal whip
        [420, 0, 0, 1],        // 1: Right horizontal whip
        [0, 320, 0, 1],        // 2: Rocket upward launch
        [0, -320, 0, 1],       // 3: Hammer downward slam
        [-280, -210, -0.35, 1],// 4: Diagonal spin whip
        [0, 0, 0, 2.35],       // 5: Z-axis zoom dive
        [0, 0, 0, 0.18],       // 6: Center laser expand
        [280, 190, 0.28, 1],   // 7: Bottom-right snap whip
    ];

    function _renderWhipStreakSticker(ctx, layout, style, currentTime, segStart) {
        const c = _baseColors(style);
        const activeIdx = _findActiveWordIndex(layout.words, currentTime);
        const segSeed = Math.round((segStart || 0) * 10);
        const innerW = Math.max(3, c.borderW || 4);
        const outerW = innerW * 2.1;
        const outerSticker = style.sticker_outer_color || '#FFFFFF';

        layout.words.forEach((w, idx) => {
            const trigger = style.hide_until_spoken ? w.start : (segStart + idx * 0.045);
            const u = currentTime - trigger;
            if (u < -0.005) return;

            const dirProto = _WHIP_DIRS[(segSeed + idx) % _WHIP_DIRS.length];
            const p = _clamp(u / 0.22, 0, 1);
            const inv = Math.pow(1 - p, 2.6);
            const dx = dirProto[0] * inv;
            const dy = dirProto[1] * inv + Math.sin(currentTime * 2.5 + idx * 1.4) * 3.2 * p;
            const rot = dirProto[2] * inv;
            const baseScale = dirProto[3] + (1 - dirProto[3]) * _easeOutBack(p, 1.45);
            const isActive = idx === activeIdx;
            const finalScale = baseScale * (isActive ? 1.12 : 1.0);

            // Fast streak ghost on entry
            if (p < 0.85) {
                ctx.save();
                ctx.globalAlpha *= (1 - p) * 0.28;
                ctx.translate(w.cx + dx * 1.45, w.cy + dy * 1.45);
                ctx.scale(finalScale * 1.15, finalScale * 0.9);
                ctx.translate(-w.cx, -w.cy);
                ctx.fillStyle = outerSticker;
                ctx.fillText(w.text, w.x, w.baselineY);
                ctx.restore();
            }

            ctx.save();
            ctx.globalAlpha *= _clamp(u / 0.07, 0, 1);
            ctx.translate(w.cx + dx, w.cy + dy);
            if (rot) ctx.rotate(rot);
            ctx.scale(finalScale, finalScale);
            ctx.translate(-w.cx, -w.cy);

            if (isActive && style.dynamic_box) {
                _drawAeDynamicHighlightBox(ctx, style, w, layout, currentTime);
            }

            ctx.save();
            ctx.shadowColor = 'rgba(0,0,0,0.46)';
            ctx.shadowBlur = 11;
            ctx.shadowOffsetY = 4;
            ctx.lineJoin = 'round';
            ctx.strokeStyle = outerSticker;
            ctx.lineWidth = outerW * 2;
            ctx.strokeText(w.text, w.x, w.baselineY);
            ctx.restore();

            _drawStyledGlyphText(ctx, w.text, w.x, w.baselineY, {
                fillStyle: isActive ? c.highCol : c.textCol,
                useStroke: true,
                strokeWidth: innerW,
                strokeColor: c.outlineCol,
                shadowBlur: 0,
            });
            ctx.restore();
        });
    }

    // ═══════════════════════════════════════════════════════════════════════
    // 13. neon_flip_bloom — 180°镜像霓虹翻转绽放
    // ═══════════════════════════════════════════════════════════════════════
    const _NEON_PALETTE = ['#12F7C4', '#FFE44D', '#FF3B6B', '#38BDF8'];

    function _renderNeonFlipBloom(ctx, layout, style, currentTime, segStart) {
        const c = _baseColors(style);
        const activeIdx = _findActiveWordIndex(layout.words, currentTime);
        const flipDur = Math.max(0.24, Number(style.anim_in_duration) || 0.38);

        layout.words.forEach((w, idx) => {
            const trigger = style.hide_until_spoken ? w.start : (segStart + idx * 0.06);
            const u = currentTime - trigger;
            if (u < -0.01) return;

            const p = _clamp(u / flipDur, 0, 1);
            // True 180° Y-axis mirror flip: cos goes from -1 (mirrored pre-flip) -> 0 (90° edge) -> +1 (front neon)
            const cosTheta = -Math.cos(_easeOutCubic(p) * Math.PI);
            const absScaleX = Math.max(0.06, Math.abs(cosTheta));
            const signX = cosTheta < 0 ? -1 : 1;
            const isPreFlip = cosTheta < 0;
            const isActive = idx === activeIdx;
            const neonCol = (style.color_high && style.color_high.toUpperCase() !== '#FFD700')
                ? style.color_high
                : _NEON_PALETTE[idx % _NEON_PALETTE.length];

            ctx.save();
            ctx.globalAlpha *= _clamp(u / 0.06, 0, 1);
            ctx.translate(w.cx, w.cy);
            ctx.scale(signX * absScaleX * (isActive ? 1.10 : 1), isActive ? 1.10 : 1);
            ctx.translate(-w.cx, -w.cy);

            if (isActive && style.dynamic_box) {
                _drawAeDynamicHighlightBox(ctx, style, w, layout, currentTime);
            }

            _drawStyledGlyphText(ctx, w.text, w.x, w.baselineY, {
                fillStyle: isPreFlip ? '#F8FAFC' : (isActive ? neonCol : c.textCol),
                useStroke: c.borderW > 0,
                strokeWidth: c.borderW,
                strokeColor: c.outlineCol,
                shadowBlur: isPreFlip ? 6 : (isActive ? 22 : Math.max(10, c.shadowBlur)),
                shadowColor: isPreFlip ? 'rgba(255,255,255,0.65)' : _rgba(neonCol, 0.78),
            });
            ctx.restore();

            // 90-degree edge crossing optical bloom flash
            const edgeProximity = 1 - Math.min(1, Math.abs(cosTheta) / 0.28);
            if (edgeProximity > 0.05 && p < 0.98) {
                _drawFourPointSpark(ctx, w.cx, w.cy, layout.fontSize * 0.55 * edgeProximity, neonCol, edgeProximity * 0.85, 0);
            }
        });
    }

    // ═══════════════════════════════════════════════════════════════════════
    // 14. aura_cloud_glow — 柔云星云光晕羽化擦除
    // ═══════════════════════════════════════════════════════════════════════
    function _renderAuraCloudGlow(ctx, layout, style, currentTime, segStart, segEnd) {
        const c = _baseColors(style);
        const activeIdx = _findActiveWordIndex(layout.words, currentTime);
        const auraCol1 = style.ambient_glow_color || '#A855F7';
        const auraCol2 = style.color_high || '#FDE047';
        const wipeDur = Math.max(0.32, Number(style.anim_in_duration) || Math.min(1.1, (segEnd - segStart) * 0.72));
        const wipeP = _clamp((currentTime - segStart) / wipeDur, 0, 1);

        // 1) Multi-layer soft nebula/cloud puffs behind each subtitle line
        if (typeof ctx.createRadialGradient === 'function') {
            layout.lines.forEach((ln, li) => {
                const puffCount = 4;
                for (let pi = 0; pi < puffCount; pi++) {
                    const frac = puffCount > 1 ? pi / (puffCount - 1) : 0.5;
                    const breath = Math.sin(currentTime * 1.8 + li * 1.5 + pi * 1.1) * 8;
                    const px = ln.x + ln.width * (0.12 + frac * 0.76) + breath;
                    const py = ln.y + layout.fontSize * 0.52 + Math.cos(currentTime * 1.5 + pi) * 5;
                    const pr = Math.max(layout.fontSize * 0.95, ln.width * 0.28);
                    const col = pi % 2 === 0 ? auraCol1 : auraCol2;
                    const rg = ctx.createRadialGradient(px, py, 0, px, py, pr);
                    rg.addColorStop(0, _rgba(col, 0.34 * wipeP));
                    rg.addColorStop(0.55, _rgba(col, 0.14 * wipeP));
                    rg.addColorStop(1, _rgba(col, 0));
                    ctx.save();
                    ctx.fillStyle = rg;
                    ctx.beginPath();
                    ctx.arc(px, py, pr, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.restore();
                }
            });
        }

        // 2) Directional soft feather wipe across words
        const totalSpan = Math.max(1, layout.blockW);
        const featherBand = Math.max(36, layout.fontSize * 0.9);
        const sweptX = layout.blockX - featherBand * 0.4 + (totalSpan + featherBand * 1.4) * _easeOutCubic(wipeP);

        layout.words.forEach((w, idx) => {
            const wordAlpha = _clamp((sweptX - (w.x - featherBand * 0.3)) / featherBand, 0, 1);
            if (wordAlpha <= 0.01) return;
            const isActive = idx === activeIdx;
            const liftY = (1 - wordAlpha) * 10;

            ctx.save();
            ctx.globalAlpha *= wordAlpha;
            if (isActive && style.dynamic_box) {
                _drawAeDynamicHighlightBox(ctx, style, { ...w, y: w.y + liftY }, layout, currentTime);
            }
            _drawStyledGlyphText(ctx, w.text, w.x, w.baselineY + liftY, {
                fillStyle: isActive ? c.highCol : c.textCol,
                useStroke: c.borderW > 0,
                strokeWidth: c.borderW,
                strokeColor: c.outlineCol,
                shadowBlur: Math.max(10, c.shadowBlur),
                shadowColor: isActive ? _rgba(auraCol2, 0.6) : c.shadowCol,
            });
            ctx.restore();
        });
    }

    // ═══════════════════════════════════════════════════════════════════════
    // 15. gold_bar_editorial_pop — 香槟毛玻璃金条扫光弹出
    // ═══════════════════════════════════════════════════════════════════════
    function _renderGoldBarEditorialPop(ctx, layout, style, currentTime, segStart) {
        const c = _baseColors(style);
        const activeIdx = _findActiveWordIndex(layout.words, currentTime);
        const barDur = Math.max(0.18, (Number(style.anim_in_duration) || 0.34) * 0.72);
        const padX = 22;
        const padY = 8;

        layout.lines.forEach((ln, li) => {
            const lineTrigger = segStart + li * 0.08;
            const barP = _easeOutCubic(_clamp((currentTime - lineTrigger) / barDur, 0, 1));
            if (barP <= 0.01) return;

            const bx = ln.x - padX;
            const by = ln.y - padY * 0.4;
            const bw = (ln.width + padX * 2) * barP;
            const bh = layout.fontSize * 1.12 + padY;
            const rad = Number(style.box_radius ?? 14);

            // Frosted champagne-gold glass bar + 32° pearlescent sweep + top prism edge
            ctx.save();
            ctx.shadowColor = 'rgba(0,0,0,0.38)';
            ctx.shadowBlur = 14;
            ctx.shadowOffsetY = 4;
            if (typeof ctx.createLinearGradient === 'function') {
                const gg = ctx.createLinearGradient(bx, by, bx + Math.max(40, bw), by + bh);
                gg.addColorStop(0, 'rgba(30, 24, 16, 0.76)');
                gg.addColorStop(0.5, 'rgba(120, 83, 24, 0.68)');
                gg.addColorStop(1, 'rgba(38, 28, 16, 0.80)');
                ctx.fillStyle = gg;
            } else {
                ctx.fillStyle = 'rgba(40, 30, 18, 0.76)';
            }
            _roundRectPath(ctx, bx, by, bw, bh, rad);
            ctx.fill();
            ctx.shadowBlur = 0;

            ctx.clip();
            if (typeof ctx.createLinearGradient === 'function') {
                const sweepPos = bx - 60 + (((currentTime * 0.85 + li * 0.3) % 1.6) / 1.6) * (bw + 160);
                const sg = ctx.createLinearGradient(sweepPos - 45, by, sweepPos + 45, by + 35);
                sg.addColorStop(0, 'rgba(255,255,255,0)');
                sg.addColorStop(0.5, 'rgba(254,243,199,0.34)');
                sg.addColorStop(1, 'rgba(255,255,255,0)');
                ctx.fillStyle = sg;
                ctx.fillRect(bx, by, bw, bh);
            }

            // Top champagne prism hairline
            ctx.strokeStyle = 'rgba(253, 230, 138, 0.85)';
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.moveTo(bx + rad * 0.5, by + 1);
            ctx.lineTo(bx + bw - rad * 0.5, by + 1);
            ctx.stroke();
            ctx.restore();
        });

        // Elastic 4-frame delayed word pop on top of champagne bar
        layout.words.forEach((w, idx) => {
            const wordTrigger = segStart + w.lineIndex * 0.08 + 0.065 + idx * 0.035;
            const u = currentTime - wordTrigger;
            if (u < -0.005) return;
            const popP = _clamp(u / 0.16, 0, 1);
            const sc = 0.72 + 0.28 * _easeOutBack(popP, 1.6);
            const isActive = idx === activeIdx;

            ctx.save();
            ctx.globalAlpha *= popP;
            ctx.translate(w.cx, w.cy);
            ctx.scale(sc, sc);
            ctx.translate(-w.cx, -w.cy);

            if (isActive && style.dynamic_box) {
                _drawAeDynamicHighlightBox(ctx, style, w, layout, currentTime);
            }

            _drawStyledGlyphText(ctx, w.text, w.x, w.baselineY, {
                fillStyle: isActive ? c.highCol : c.textCol,
                useStroke: c.borderW > 0,
                strokeWidth: Math.min(4, c.borderW),
                strokeColor: c.outlineCol,
                shadowBlur: 4,
                shadowColor: 'rgba(0,0,0,0.45)',
            });
            ctx.restore();
        });
    }

    // ═══════════════════════════════════════════════════════════════════════
    // 16. word_stack_radiant — 海报级多词堆叠 / 烈焰单字爆发
    // ═══════════════════════════════════════════════════════════════════════
    function _renderWordStackRadiant(ctx, layout, style, currentTime) {
        const c = _baseColors(style);
        const activeIdx = _findActiveWordIndex(layout.words, currentTime);
        const mode = style.ae_stack_mode || (layout.words.length <= 4 ? 'accumulate' : 'single_burst');

        if (mode === 'single_burst') {
            const hero = layout.words[Math.max(0, activeIdx)] || layout.words[0];
            if (!hero) return;
            const u = Math.max(0, currentTime - hero.start);
            const burstS = (0.76 + 0.24 * _clamp(_springEval(u * 7.5), 0, 1.18)) * 1.28;

            ctx.save();
            ctx.translate(layout.anchorX, layout.anchorY);
            ctx.scale(burstS, burstS);

            let flameFill = c.highCol;
            if (typeof ctx.createLinearGradient === 'function') {
                const fg = ctx.createLinearGradient(0, -layout.fontSize * 0.6, 0, layout.fontSize * 0.5);
                fg.addColorStop(0, '#FFFBEB');
                fg.addColorStop(0.38, style.color_high || '#FDE047');
                fg.addColorStop(0.75, '#F97316');
                fg.addColorStop(1, '#DC2626');
                flameFill = fg;
            }

            const drawX = -hero.width * 0.5;
            const drawBaseY = layout.fontSize * 0.34;

            if (style.dynamic_box) {
                _drawAeDynamicHighlightBox(ctx, style, {
                    x: drawX,
                    y: drawBaseY - layout.fontSize * 0.86,
                    width: hero.width,
                    start: hero.start,
                    end: hero.end,
                }, layout, currentTime);
            }

            ctx.save();
            ctx.shadowColor = 'rgba(249, 115, 22, 0.55)';
            ctx.shadowBlur = 22;
            ctx.lineJoin = 'round';
            ctx.strokeStyle = '#FFFFFF';
            ctx.lineWidth = Math.max(6, c.borderW * 2.2);
            ctx.strokeText(hero.text, drawX, drawBaseY);
            ctx.restore();

            _drawStyledGlyphText(ctx, hero.text, drawX, drawBaseY, {
                fillStyle: flameFill,
                useStroke: true,
                strokeWidth: Math.max(3, c.borderW),
                strokeColor: c.outlineCol,
                shadowBlur: 0,
            });
            ctx.restore();
            return;
        }

        // Accumulate multi-scale poster stack mode
        const tierCount = layout.words.length;
        const tierGap = layout.fontSize * 1.18;
        const stackTop = layout.anchorY - ((tierCount - 1) * tierGap) * 0.5;

        layout.words.forEach((w, idx) => {
            if (currentTime < w.start - 0.02) return;
            const u = Math.max(0, currentTime - w.start);
            const popS = (0.72 + 0.28 * _easeOutBack(_clamp(u / 0.2, 0, 1), 1.55)) * (idx === activeIdx ? 1.18 : (idx % 2 === 1 ? 1.08 : 0.94));
            const ty = stackTop + idx * tierGap;
            const isActive = idx === activeIdx;

            ctx.save();
            ctx.translate(layout.anchorX, ty);
            ctx.scale(popS, popS);

            if (isActive && style.dynamic_box) {
                _drawAeDynamicHighlightBox(ctx, style, {
                    x: -w.width * 0.5,
                    y: layout.fontSize * 0.34 - layout.fontSize * 0.86,
                    width: w.width,
                    start: w.start,
                    end: w.end,
                }, layout, currentTime);
            }

            _drawStyledGlyphText(ctx, w.text, -w.width * 0.5, layout.fontSize * 0.34, {
                fillStyle: isActive ? c.highCol : c.textCol,
                useStroke: c.borderW > 0,
                strokeWidth: c.borderW,
                strokeColor: c.outlineCol,
                shadowBlur: isActive ? 18 : c.shadowBlur,
                shadowColor: isActive ? _rgba(c.highCol, 0.65) : c.shadowCol,
            });
            ctx.restore();
        });
    }

    // ═══════════════════════════════════════════════════════════════════════
    // 17. ae_prism_wave — 光学棱镜色散波浪
    // ═══════════════════════════════════════════════════════════════════════
    function _renderPrismWave(ctx, layout, style, currentTime, segStart) {
        const c = _baseColors(style);
        const activeIdx = _findActiveWordIndex(layout.words, currentTime);
        const inP = _clamp((currentTime - segStart) / Math.max(0.18, Number(style.anim_in_duration) || 0.30), 0, 1);

        layout.words.forEach((w, idx) => {
            if (style.hide_until_spoken && currentTime < w.start - 0.01) return;
            const isActive = idx === activeIdx;
            const waveY = Math.sin(currentTime * 3.6 + idx * 0.85) * (isActive ? 9.5 : 5.5);
            const chromaShift = (isActive ? 4.2 : 2.6) * (0.65 + 0.35 * Math.sin(currentTime * 5 + idx));

            ctx.save();
            ctx.globalAlpha *= inP;
            ctx.translate(0, waveY);

            if (isActive && style.dynamic_box) {
                _drawAeDynamicHighlightBox(ctx, style, w, layout, currentTime);
            }

            // Left cyan & right warm-gold chromatic prism ghosts
            ctx.save();
            ctx.globalAlpha *= isActive ? 0.68 : 0.45;
            ctx.fillStyle = '#38BDF8';
            ctx.fillText(w.text, w.x - chromaShift, w.baselineY - 1);
            ctx.fillStyle = '#FBBF24';
            ctx.fillText(w.text, w.x + chromaShift, w.baselineY + 1);
            ctx.restore();

            _drawStyledGlyphText(ctx, w.text, w.x, w.baselineY, {
                fillStyle: isActive ? c.highCol : c.textCol,
                useStroke: c.borderW > 0,
                strokeWidth: c.borderW,
                strokeColor: c.outlineCol,
                shadowBlur: c.shadowBlur,
                shadowColor: c.shadowCol,
            });
            ctx.restore();
        });
    }

    // ═══════════════════════════════════════════════════════════════════════
    // 18. ae_swing_drop — 顶轴钟摆落定
    // ═══════════════════════════════════════════════════════════════════════
    function _renderSwingDrop(ctx, layout, style, currentTime, segStart) {
        const c = _baseColors(style);
        const activeIdx = _findActiveWordIndex(layout.words, currentTime);
        const swingDur = Math.max(0.36, Number(style.anim_in_duration) || 0.56);

        layout.words.forEach((w, idx) => {
            const trigger = style.hide_until_spoken ? w.start : (segStart + idx * 0.055);
            const u = currentTime - trigger;
            if (u < -0.01) return;

            const p = _clamp(u / swingDur, 0, 1);
            const angle = Math.sin(p * Math.PI * 2.5) * Math.pow(1 - p, 1.55) * 0.26 * (idx % 2 === 0 ? 1 : -1);
            const dropY = -(1 - _easeOutCubic(_clamp(u / 0.16, 0, 1))) * layout.fontSize * 0.55;
            const pivotX = w.cx;
            const pivotY = w.y - layout.fontSize * 0.15;
            const isActive = idx === activeIdx;

            ctx.save();
            ctx.globalAlpha *= _clamp(u / 0.09, 0, 1);
            ctx.translate(pivotX, pivotY + dropY);
            ctx.rotate(angle);
            if (isActive) ctx.scale(1.09, 1.09);
            ctx.translate(-pivotX, -pivotY);

            if (isActive && style.dynamic_box) {
                _drawAeDynamicHighlightBox(ctx, style, w, layout, currentTime);
            }

            _drawStyledGlyphText(ctx, w.text, w.x, w.baselineY, {
                fillStyle: isActive ? c.highCol : c.textCol,
                useStroke: c.borderW > 0,
                strokeWidth: c.borderW,
                strokeColor: c.outlineCol,
                shadowBlur: c.shadowBlur,
                shadowColor: c.shadowCol,
            });
            ctx.restore();
        });
    }

    const _ENGINE_RENDERERS = {
        ae_split_curtain: _renderSplitCurtain,
        gold_foil_emboss_card: _renderGoldFoilEmbossCard,
        underline_brush_draw: _renderUnderlineBrushDraw,
        ae_jelly_cascade: _renderJellyCascade,
        sticker_word_zoom: _renderStickerWordZoom,
        extruded_3d_gold: _renderExtruded3dGold,
        saber_light_trace: _renderSaberLightTrace,
        magnetic_wave_karaoke: _renderMagneticWaveKaraoke,
        particle_morph_gold: _renderParticleMorphGold,
        liquid_molten_gold: _renderLiquidMoltenGold,
        motion_blur_whip_slam: _renderMotionBlurWhipSlam,
        whip_streak_sticker: _renderWhipStreakSticker,
        neon_flip_bloom: _renderNeonFlipBloom,
        aura_cloud_glow: _renderAuraCloudGlow,
        gold_bar_editorial_pop: _renderGoldBarEditorialPop,
        word_stack_radiant: _renderWordStackRadiant,
        ae_prism_wave: _renderPrismWave,
        ae_swing_drop: _renderSwingDrop,
    };

    /**
     * Main AE Typography render entry point invoked by ReelsCanvasRenderer.prototype.renderSubtitle.
     */
    function renderAeSubtitle(rendererInstance, style, segment, currentTime, videoW, videoH) {
        const engineId = resolveAeEngine(style);
        const fn = engineId ? _ENGINE_RENDERERS[engineId] : null;
        if (!fn || !rendererInstance || !rendererInstance.ctx || !segment) return false;

        const ctx = rendererInstance.ctx;
        const rawText = String(segment.edited_text ?? segment.text ?? '').trim();
        if (!rawText) return true;

        const segStart = Number(segment.start) || 0;
        const segEnd = Math.max(segStart + 0.05, Number(segment.end) || (segStart + 2.0));
        if (currentTime < segStart || currentTime > segEnd) return true;

        const renderedText = _applyTextCase(rawText, style);
        const textDirection = _resolveDirection(style, renderedText);
        const fontSize = Math.max(16, Number(style.fontsize) || 72);
        const fontWeight = style.font_weight || (style.bold === false ? 500 : 800);
        const italicStr = style.italic ? 'italic ' : '';
        const fontStack = _resolveFontStack(style.font_family);
        const globalAlphaMul = Number.isFinite(Number(style.opacity_text_global))
            ? _clamp(Number(style.opacity_text_global), 0, 1)
            : 1.0;

        ctx.save();
        ctx.globalAlpha = (ctx.globalAlpha || 1) * globalAlphaMul;
        ctx.direction = textDirection;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.font = `${italicStr}${fontWeight} ${fontSize}px ${fontStack}`;

        const words = _tokenizeSegmentWords(segment, renderedText, segStart, segEnd, style);
        if (!words.length) {
            ctx.restore();
            return true;
        }
        const layout = _layoutSubtitleLines(ctx, words, style, videoW || 1080, videoH || 1920, textDirection);

        if (Number(style.rotation)) {
            ctx.translate(layout.anchorX, layout.anchorY);
            ctx.rotate((Number(style.rotation) * Math.PI) / 180);
            ctx.translate(-layout.anchorX, -layout.anchorY);
        }

        fn(ctx, layout, style, currentTime, segStart, segEnd, videoW || 1080, videoH || 1920);
        ctx.restore();
        return true;
    }

    /**
     * Optional prototype installer (safe & idempotent).
     */
    function install(RendererClass) {
        if (!RendererClass || !RendererClass.prototype || RendererClass.prototype._vkAeTypographyInstalled) {
            return RendererClass;
        }
        const origRenderSubtitle = RendererClass.prototype.renderSubtitle;
        if (typeof origRenderSubtitle === 'function') {
            RendererClass.prototype.renderSubtitle = function (style, segment, currentTime, videoW, videoH, _isSubCall = false, _skipKineticBackdrop = false) {
                const merged = {
                    ...(style || {}),
                    ...(segment?.style_override || segment?.subtitle_style || {}),
                };
                if (!style?._bypassAeTypography && resolveAeEngine(merged) && (!merged.mixed_layout || merged.mixed_layout === 'none') && !merged.fullpage_typewriter && !merged.scrolling_mode) {
                    // Let max_words_per_segment split long segments first via original entry if needed
                    const maxWordsPerSeg = Math.max(0, parseInt(merged.max_words_per_segment, 10) || 0);
                    if (!_isSubCall && maxWordsPerSeg > 0 && typeof this._resolveSubSegmentByWordLimit === 'function') {
                        const subSeg = this._resolveSubSegmentByWordLimit(segment, merged, currentTime, maxWordsPerSeg);
                        if (subSeg && subSeg !== segment) {
                            return renderAeSubtitle(this, merged, subSeg, currentTime, videoW, videoH);
                        }
                    }
                    return renderAeSubtitle(this, merged, segment, currentTime, videoW, videoH);
                }
                return origRenderSubtitle.call(this, style, segment, currentTime, videoW, videoH, _isSubCall, _skipKineticBackdrop);
            };
            RendererClass.prototype._vkAeTypographyInstalled = true;
        }
        return RendererClass;
    }

    if (root?.ReelsCanvasRenderer) {
        install(root.ReelsCanvasRenderer);
    }

    return {
        AE_ENGINE_CATALOG,
        AE_ENGINE_ALIASES,
        resolveAeEngine,
        isAeEngineType,
        renderAeSubtitle,
        install,
    };
});
