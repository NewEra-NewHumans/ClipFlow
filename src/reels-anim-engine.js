/**
 * reels-anim-engine.js — Stateless per-frame animation computation for subtitles & text overlays.
 * 
 * ✅ 完整移植自 AutoSub_v8/core/anim_engine.py
 * All functions are pure: given current_time and timing parameters,
 * they return a value that the renderer can use directly.
 * No state machines, no caches, no side effects.
 */

// ───────────────────────────────────────────────────────
// 1.  Easing Functions   (input t ∈ [0, 1] → output ∈ [0, 1])
// ───────────────────────────────────────────────────────

function linear(t) { return t; }

function easeInCubic(t) { return t * t * t; }

function easeOutCubic(t) { return 1.0 - Math.pow(1.0 - t, 3); }

function easeInOutCubic(t) {
    return t < 0.5 ? 4.0 * t * t * t : 1.0 - Math.pow(-2.0 * t + 2.0, 3) / 2.0;
}

function easeOutBounce(t) {
    const n1 = 7.5625, d1 = 2.75;
    if (t < 1.0 / d1) return n1 * t * t;
    if (t < 2.0 / d1) { t -= 1.5 / d1; return n1 * t * t + 0.75; }
    if (t < 2.5 / d1) { t -= 2.25 / d1; return n1 * t * t + 0.9375; }
    t -= 2.625 / d1; return n1 * t * t + 0.984375;
}

function easeOutElastic(t) {
    if (t <= 0.0) return 0.0;
    if (t >= 1.0) return 1.0;
    const c4 = (2.0 * Math.PI) / 3.0;
    return Math.pow(2.0, -10.0 * t) * Math.sin((t * 10.0 - 0.75) * c4) + 1.0;
}

function easeOutBack(t) {
    const c1 = 1.70158, c3 = c1 + 1.0;
    return 1.0 + c3 * Math.pow(t - 1.0, 3) + c1 * Math.pow(t - 1.0, 2);
}

function easeInBack(t) {
    const c1 = 1.70158, c3 = c1 + 1.0;
    return c3 * t * t * t - c1 * t * t;
}

function easeInOutBack(t) {
    const c1 = 1.70158, c2 = c1 * 1.525;
    if (t < 0.5) return (Math.pow(2 * t, 2) * ((c2 + 1) * 2 * t - c2)) / 2;
    return (Math.pow(2 * t - 2, 2) * ((c2 + 1) * (t * 2 - 2) + c2) + 2) / 2;
}

function easeInQuad(t) { return t * t; }
function easeOutQuad(t) { return 1.0 - Math.pow(1.0 - t, 2); }

function easeInOutQuad(t) {
    return t < 0.5 ? 2.0 * t * t : 1.0 - Math.pow(-2.0 * t + 2.0, 2) / 2.0;
}

function easeOutExpo(t) {
    return t >= 1.0 ? 1.0 : 1.0 - Math.pow(2.0, -10.0 * t);
}

function easeInOutExpo(t) {
    if (t <= 0.0) return 0.0;
    if (t >= 1.0) return 1.0;
    return t < 0.5
        ? Math.pow(2.0, 20.0 * t - 10.0) / 2.0
        : (2.0 - Math.pow(2.0, -20.0 * t + 10.0)) / 2.0;
}

const EASING_MAP = {
    linear,
    ease_in: easeInCubic,
    ease_out: easeOutCubic,
    ease_in_out: easeInOutCubic,
    ease_in_quad: easeInQuad,
    ease_out_quad: easeOutQuad,
    ease_in_out_quad: easeInOutQuad,
    ease_out_expo: easeOutExpo,
    ease_in_out_expo: easeInOutExpo,
    bounce: easeOutBounce,
    elastic: easeOutElastic,
    back: easeOutBack,
    back_in_out: easeInOutBack,
};

// Chinese labels → internal names (used by UI combo boxes)
const EASING_LABELS = [
    ['线性', 'linear'],
    ['渐出(柔和)', 'ease_out'],
    ['渐入', 'ease_in'],
    ['渐入渐出', 'ease_in_out'],
    ['渐出(轻)', 'ease_out_quad'],
    ['渐入渐出(轻)', 'ease_in_out_quad'],
    ['渐出(快)', 'ease_out_expo'],
    ['渐入渐出(快)', 'ease_in_out_expo'],
    ['弹跳', 'bounce'],
    ['弹性', 'elastic'],
    ['回弹', 'back'],
    ['回弹渐入渐出', 'back_in_out'],
];

// Animation type labels (Chinese → internal)
const ANIM_TYPE_LABELS = [
    ['无', 'none'],
    ['淡入淡出', 'fade'],
    ['上滑', 'slide_up'],
    ['下滑', 'slide_down'],
    ['左滑', 'slide_left'],
    ['右滑', 'slide_right'],
    ['弹出', 'pop'],
    ['打字机', 'typewriter'],
    ['逐字弹跳', 'char_bounce'],
    ['逐字放大', 'letter_jump'],
    ['逐字上浮', 'char_float_up'],
    ['逐字弹性放大', 'char_pop_elastic'],
    ['逐字波浪', 'char_wave'],
    ['逐字落下回弹', 'char_drop_bounce'],
    ['逐字挤压弹跳', 'char_squash_bounce'],
    ['中心扩散', 'char_center_spread'],
    ['逐词弹出(随机)', 'word_pop_random'],
    ['逐词弹出(回弹)', 'word_pop_random_pulse'],
    ['节奏逐词', 'metronome'],
    ['模糊渐清', 'blur_sharp'],
    ['圣光', 'holy_glow'],
    ['漂浮', 'floating'],
    ['逐行出现', 'bullet_reveal'],
    ['底条进度擦除', 'box_wipe'],
    ['远景打字推进', 'zoom_typewriter'],
    ['双行焦点放大', 'line_focus'],
    ['底线扫描显字', 'underline_sweep'],
    ['羽化擦除显字', 'feather_wipe'],
    ['人声逐字羽化', 'speech_feather_wipe'],
    ['三词叠排(中词放大)', 'three_word_focus_stack'],
    ['四行滚词(彩虹跟读)', 'rolling_rainbow_karaoke'],
    ['三行滚词(金羽跟读)', 'rolling_quill_karaoke'],
    ['三词上推递进(白绿放大)', 'rolling_word_escalator'],
    ['✨ 环绕中心·满屏自由出字轮换', 'free_scatter_orbit'],
    ['闪光高亮', 'flash_highlight'],
    ['黄绿辉光逐词叠排', 'kinetic_glow_stack'],
    ['⚡ 中轴激光双帘揭幕 (AE)', 'ae_split_curtain'],
    ['🪙 3D浮雕扫光金匾卡 (AE)', 'gold_foil_emboss_card'],
    ['✨ 圣光柱+荧光笔刷线 (AE)', 'underline_brush_draw'],
    ['🍮 果冻瀑布逐词弹跳 (AE)', 'ae_jelly_cascade'],
    ['🏷️ 贴纸刀模变焦推挤 (AE)', 'sticker_word_zoom'],
    ['🏆 12层3D金属挤出翻转 (AE)', 'extruded_3d_gold'],
    ['⚔️ 光学激光描边追踪 (AE)', 'saber_light_trace'],
    ['🧲 磁力排斥火花跟读 (AE)', 'magnetic_wave_karaoke'],
    ['✨ 鎏金粒子聚拢化沙 (AE)', 'particle_morph_gold'],
    ['🔥 液态熔金斜向流光 (AE)', 'liquid_molten_gold'],
    ['💨 高速鞭甩残影重砸 (AE)', 'motion_blur_whip_slam'],
    ['🚀 8向甩入白边贴纸 (AE)', 'whip_streak_sticker'],
    ['🪩 180°霓虹镜像翻转 (AE)', 'neon_flip_bloom'],
    ['☁️ 柔云星云光晕擦除 (AE)', 'aura_cloud_glow'],
    ['🥂 香槟毛玻璃条弹出 (AE)', 'gold_bar_editorial_pop'],
    ['💥 海报叠词/烈焰爆发 (AE)', 'word_stack_radiant'],
    ['💎 光学棱镜色散波浪 (AE)', 'ae_prism_wave'],
    ['🕰️ 顶轴钟摆悬挂落定 (AE)', 'ae_swing_drop'],
];

const CONTINUOUS_ROLLING_ANIMS = [
    'rolling_rainbow_karaoke',
    'rolling_quill_karaoke',
    'rolling_word_escalator',
    'free_scatter_orbit',
];

function isContinuousRollingAnim(type) {
    return CONTINUOUS_ROLLING_ANIMS.includes(type);
}

const CHAR_ANIM_TYPES = [
    'char_float_up',
    'char_pop_elastic',
    'char_wave',
    'char_drop_bounce',
    'char_squash_bounce',
    'char_center_spread',
    'char_mist_blur_dissolve',
];

function isCharAnimType(type) {
    return CHAR_ANIM_TYPES.includes(type);
}

// Transition presets for video/image/text clips
const DEFAULT_TRANSITION_DURATION = 0.35;

const TRANSITION_PRESETS = [
    ['无', 'none'],
    ['淡入淡出(仅开头)', 'fade_in'],
    ['淡入淡出(仅结尾)', 'fade_out'],
    ['淡入淡出(双向)', 'fade_both'],
    ['突入突出(仅开头)', 'pop_in'],
    ['突入突出(仅结尾)', 'pop_out'],
    ['突入突出(双向)', 'pop_both'],
    ['左摇右晃(仅开头)', 'sway_in'],
    ['左摇右晃(仅结尾)', 'sway_out'],
    ['左摇右晃(双向)', 'sway_both'],
    ['左滑(仅开头)', 'slide_left_in'],
    ['右滑(仅开头)', 'slide_right_in'],
    ['上滑(仅开头)', 'slide_up_in'],
    ['下滑(仅开头)', 'slide_down_in'],
    ['左滑(仅结尾)', 'slide_left_out'],
    ['右滑(仅结尾)', 'slide_right_out'],
    ['上滑(仅结尾)', 'slide_up_out'],
    ['下滑(仅结尾)', 'slide_down_out'],
    ['左滑(双向)', 'slide_left_both'],
    ['右滑(双向)', 'slide_right_both'],
    ['上滑(双向)', 'slide_up_both'],
    ['下滑(双向)', 'slide_down_both'],
];

function _getEasing(name) {
    return EASING_MAP[name] || easeOutCubic;
}

// ───────────────────────────────────────────────────────
// 2.  Core progress computation
// ───────────────────────────────────────────────────────

/**
 * Compute a visibility progress value in [0.0, 1.0].
 * @returns {[number, number]} [inProgress, outProgress]
 */
function computeAnimProgress(currentTime, segStart, segEnd,
    animInDur, animOutDur,
    easingIn = 'ease_out', easingOut = 'ease_in_out') {
    animInDur = Math.max(0.0, Number(animInDur));
    animOutDur = Math.max(0.0, Number(animOutDur));

    const dtFromStart = currentTime - segStart;
    const dtToEnd = segEnd - currentTime;

    let inProgress = 1.0;
    if (animInDur > 0 && dtFromStart < animInDur) {
        const raw = Math.max(0.0, Math.min(1.0, dtFromStart / animInDur));
        inProgress = _getEasing(easingIn)(raw);
    }

    let outProgress = 1.0;
    if (animOutDur > 0 && dtToEnd < animOutDur) {
        const raw = Math.max(0.0, Math.min(1.0, dtToEnd / animOutDur));
        outProgress = _getEasing(easingOut)(raw);
    }

    return [inProgress, outProgress];
}

/**
 * Return the number of revealed characters (int) for a typewriter effect.
 */
function computeTypewriterProgress(currentTime, segStart, segEnd, totalChars, twSpeed = 1.0) {
    if (totalChars <= 0 || currentTime < segStart) return 0;
    const segDur = Math.max(0.001, segEnd - segStart);
    const elapsed = Math.max(0.0, currentTime - segStart);
    const revealDur = segDur / Math.max(0.1, twSpeed);
    const frac = Math.min(1.0, elapsed / revealDur);
    return Math.min(totalChars, Math.floor(frac * totalChars) + 1);
}

/**
 * Return a vertical offset (pixels, negative = up) for a single character
 * in a staggered bounce animation.
 */
function computeCharBounceOffset(currentTime, charIndex, segStart, segDur,
    totalChars, bounceHeight = 20, stagger = 0.05, easingName = 'bounce') {
    const bounceDur = 0.3;
    const charStart = segStart + charIndex * stagger;
    const dt = currentTime - charStart;
    if (dt < 0) return 0.0;
    if (dt > bounceDur) return 0.0;
    const raw = dt / bounceDur;
    const eased = _getEasing(easingName)(raw);
    return -bounceHeight * Math.sin(Math.PI * eased);
}

/**
 * Compute per-character animation transform { dx, dy, scaleX, scaleY, alpha }
 * for extended T-subtitle per-char animations:
 * - char_float_up (逐字上浮)
 * - char_pop_elastic (逐字弹性放大)
 * - char_wave (逐字波浪)
 * - char_drop_bounce (逐字落下回弹)
 * - char_squash_bounce (逐字挤压弹跳)
 * - char_center_spread (中心扩散)
 */
function computeCharAnimTransform(type, currentTime, charIndex, totalChars, segStart, segEnd, opts = {}) {
    const intensity = Math.max(0.1, Math.min(4.0, Number(opts.intensity ?? 1.0) || 1.0));
    const charDur = Math.max(0.05, Math.min(3.0, Number(opts.duration ?? 0.28) || 0.28));
    const stagger = Math.max(0.0, Math.min(1.0, Number(opts.stagger ?? 0.04) ?? 0.04));
    const fontSize = Math.max(12, Number(opts.fontSize || 74));
    const count = Math.max(1, totalChars || 1);

    if (currentTime == null || !Number.isFinite(currentTime)) {
        return { dx: 0, dy: 0, scaleX: 1, scaleY: 1, alpha: 1, blurPx: 0 };
    }

    if (type === 'char_mist_blur_dissolve') {
        const segDur = Math.max(0.15, (Number(segEnd) || 0) - (Number(segStart) || 0));
        const seed = ((charIndex * 73 + count * 31 + 19) % 97) / 97;
        const revSeed = ((charIndex * 41 + count * 17 + 7) % 89) / 89;
        const maxScatterIn = Math.min(Math.max(0.18, segDur * 0.42), count * stagger + charDur * 0.55);
        const charInStart = segStart + seed * Math.max(0.05, maxScatterIn - charDur * 0.45);
        const dtIn = currentTime - charInStart;
        let alphaIn = 1.0;
        let blurIn = 0;
        if (dtIn <= 0) {
            return { dx: 0, dy: 0, scaleX: 1, scaleY: 1, alpha: 0, blurPx: 11 * intensity };
        }
        if (dtIn < charDur) {
            const p = dtIn / charDur;
            const e = easeOutCubic(p);
            alphaIn = Math.max(0, Math.min(1, easeOutQuad(p)));
            blurIn = 11 * intensity * Math.pow(1 - e, 1.35);
        }

        // Organic closing mist dissolve matching FB 2227207584869393
        let alphaOut = 1.0;
        let blurOut = 0;
        const outWindow = Math.min(0.28, segDur * 0.24);
        const dtToEnd = (Number(segEnd) || 0) - currentTime;
        if (segDur >= 0.65 && dtToEnd < outWindow) {
            const outSpan = Math.max(0.08, outWindow);
            const charExitStart = (Number(segEnd) - outSpan) + revSeed * (outSpan * 0.38);
            const charExitDur = Math.max(0.06, outSpan * 0.62);
            const outElapsed = Math.max(0, currentTime - charExitStart);
            const pOut = Math.max(0, Math.min(1, outElapsed / charExitDur));
            alphaOut = Math.max(0, 1 - easeOutQuad(pOut));
            blurOut = 9.5 * intensity * Math.pow(pOut, 1.2);
        }

        return {
            dx: 0,
            dy: 0,
            scaleX: 1,
            scaleY: 1,
            alpha: Math.max(0, Math.min(1, alphaIn * alphaOut)),
            blurPx: Math.max(blurIn, blurOut),
        };
    }

    if (type === 'char_center_spread') {
        const centerIdx = (count - 1) / 2;
        const distFromCenter = Math.abs(charIndex - centerIdx);
        const signed = charIndex - centerIdx;
        const charStart = segStart + distFromCenter * stagger;
        const dt = currentTime - charStart;
        if (dt <= 0) {
            return { dx: -signed * fontSize * 0.38 * intensity, dy: 0, scaleX: 0.15, scaleY: 0.15, alpha: 0 };
        }
        if (dt >= charDur) {
            return { dx: 0, dy: 0, scaleX: 1, scaleY: 1, alpha: 1 };
        }
        const t = dt / charDur;
        const ePos = easeOutCubic(t);
        const eScale = easeOutBack(t);
        return {
            dx: -signed * (fontSize * 0.38 * intensity) * (1 - ePos),
            dy: 0,
            scaleX: Math.max(0.08, 0.2 + 0.8 * eScale),
            scaleY: Math.max(0.08, 0.2 + 0.8 * eScale),
            alpha: Math.min(1, easeOutQuad(Math.min(1, t * 1.4))),
        };
    }

    const charStart = segStart + charIndex * stagger;
    const dt = currentTime - charStart;

    if (type === 'char_float_up') {
        const offsetPx = fontSize * 0.45 * intensity;
        if (dt <= 0) return { dx: 0, dy: offsetPx, scaleX: 1, scaleY: 1, alpha: 0 };
        if (dt >= charDur) return { dx: 0, dy: 0, scaleX: 1, scaleY: 1, alpha: 1 };
        const t = dt / charDur;
        const e = easeOutCubic(t);
        return {
            dx: 0,
            dy: (1 - e) * offsetPx,
            scaleX: 1,
            scaleY: 1,
            alpha: Math.min(1, easeOutQuad(Math.min(1, t * 1.35))),
        };
    }

    if (type === 'char_pop_elastic') {
        if (dt <= 0) return { dx: 0, dy: 0, scaleX: 0.01, scaleY: 0.01, alpha: 0 };
        if (dt >= charDur) return { dx: 0, dy: 0, scaleX: 1, scaleY: 1, alpha: 1 };
        const t = dt / charDur;
        const base = easeOutQuad(Math.min(1, t * 2.2));
        const overshoot = 1 + 0.42 * intensity * Math.pow(2, -6.5 * t) * Math.sin(t * 2.2 * Math.PI);
        const sc = Math.max(0.05, base * overshoot);
        return {
            dx: 0,
            dy: 0,
            scaleX: sc,
            scaleY: sc,
            alpha: Math.min(1, t * 3.0),
        };
    }

    if (type === 'char_wave') {
        const waveWindow = charDur * 1.6;
        if (dt <= 0 || dt >= waveWindow) return { dx: 0, dy: 0, scaleX: 1, scaleY: 1, alpha: 1 };
        const phase = (dt / Math.max(0.08, charDur)) * Math.PI * 2;
        const env = Math.sin(Math.min(1, dt / waveWindow) * Math.PI);
        const dy = -Math.sin(phase) * (fontSize * 0.30 * intensity) * env;
        return { dx: 0, dy, scaleX: 1, scaleY: 1, alpha: 1 };
    }

    if (type === 'char_drop_bounce') {
        const dropPx = fontSize * 0.65 * intensity;
        if (dt <= 0) return { dx: 0, dy: -dropPx, scaleX: 1, scaleY: 1, alpha: 0 };
        if (dt >= charDur) return { dx: 0, dy: 0, scaleX: 1, scaleY: 1, alpha: 1 };
        const t = dt / charDur;
        const b = easeOutBounce(t);
        return {
            dx: 0,
            dy: -(1 - b) * dropPx,
            scaleX: 1,
            scaleY: 1,
            alpha: Math.min(1, t * 3.2),
        };
    }

    if (type === 'char_squash_bounce') {
        if (dt <= 0) return { dx: 0, dy: fontSize * 0.32 * intensity, scaleX: 1.25, scaleY: 0.65, alpha: 0 };
        if (dt >= charDur) return { dx: 0, dy: 0, scaleX: 1, scaleY: 1, alpha: 1 };
        const t = dt / charDur;
        const dy = -Math.sin(t * Math.PI) * (fontSize * 0.36 * intensity) * (1 - t * 0.35);
        const sq = Math.sin(t * Math.PI * 2.5) * Math.pow(1 - t, 1.4) * 0.32 * intensity;
        return {
            dx: 0,
            dy,
            scaleX: Math.max(0.4, 1 - sq),
            scaleY: Math.max(0.4, 1 + sq),
            alpha: Math.min(1, t * 3.5),
        };
    }

    return { dx: 0, dy: 0, scaleX: 1, scaleY: 1, alpha: 1 };
}

/**
 * Return a scale factor for the dynamic highlight box.
 */
function computeDynBoxScale(currentTime, wordStart, wordEnd,
    overshoot = 1.3, animDuration = 0.15, easingName = 'back') {
    const dt = currentTime - wordStart;
    if (dt < 0) return 0.0;
    if (animDuration <= 0) return 1.0;
    if (dt >= animDuration) return 1.0;
    const raw = dt / animDuration;
    return 0.62 + 0.38 * _getEasing(easingName)(raw);
}

/**
 * Given progress (0→1), return [dx, dy] pixel offset for slide animations.
 * @param {number} progress - Animation progress (0 to 1)
 * @param {string} slideType - 'slide_up' | 'slide_down' | 'slide_left' | 'slide_right'
 * @param {number} distance - Movement distance in pixels
 * @param {boolean} isExit - True if this is an exit animation
 */
function computeSlideOffset(progress, slideType, distance = 80, isExit = false) {
    const p = Math.max(0.0, Math.min(1.0, progress));
    const smooth = p * p * (3.0 - 2.0 * p); // smoothstep
    const remaining = 1.0 - smooth;
    if (isExit) {
        if (slideType === 'slide_up') return [0.0, -remaining * distance];
        if (slideType === 'slide_down') return [0.0, remaining * distance];
        if (slideType === 'slide_left') return [-remaining * distance, 0.0];
        if (slideType === 'slide_right') return [remaining * distance, 0.0];
    } else {
        if (slideType === 'slide_up') return [0.0, remaining * distance];
        if (slideType === 'slide_down') return [0.0, -remaining * distance];
        if (slideType === 'slide_left') return [remaining * distance, 0.0];
        if (slideType === 'slide_right') return [-remaining * distance, 0.0];
    }
    return [0.0, 0.0];
}

/**
 * Given progress 0→1, return a scale factor for pop/zoom animation.
 */
function computePopScale(progress, overshoot = 1.15) {
    if (progress >= 1.0) return 1.0;
    if (progress <= 0.0) return 0.0;
    return easeOutBack(progress);
}

function _parseTransitionPreset(preset) {
    if (!preset || preset === 'none') return [null, null];
    const parts = String(preset).split('_');
    if (parts.length >= 2 && ['in', 'out', 'both'].includes(parts[parts.length - 1])) {
        const scope = parts[parts.length - 1];
        const typeName = parts.slice(0, -1).join('_');
        return [typeName, scope];
    }
    return [String(preset), 'both'];
}

/**
 * Return an inertial left-right sway offset (pixels).
 */
function computeSwayOffset(progress, amplitude = 24.0, cycles = 2.5, decay = 4.0) {
    const p = Math.max(0.0, Math.min(1.0, Number(progress)));
    if (p >= 1.0) return 0.0;
    const phase = Math.PI / 2.0;
    return amplitude * Math.sin(2.0 * Math.PI * cycles * p + phase) * Math.exp(-decay * p);
}

/**
 * Compute transition parameters for a clip/overlay.
 * @returns {[number, number, number, number]} [opacityFactor, scale, dx, dy]
 */
function computeTransitionParams(currentTime, segStart, segEnd,
    preset, duration = DEFAULT_TRANSITION_DURATION,
    slideDistance = 80.0) {
    if (currentTime == null) return [1.0, 1.0, 0.0, 0.0];
    const [typeName, scope] = _parseTransitionPreset(preset);
    if (!typeName) return [1.0, 1.0, 0.0, 0.0];

    const dur = Math.max(0.0, Number(duration));
    const inDur = (scope === 'in' || scope === 'both') ? dur : 0.0;
    const outDur = (scope === 'out' || scope === 'both') ? dur : 0.0;
    const [inProg, outProg] = computeAnimProgress(
        Number(currentTime), Number(segStart), Number(segEnd),
        inDur, outDur, 'ease_out', 'ease_out'
    );

    let opacityFactor = 1.0, scale = 1.0, dx = 0.0, dy = 0.0;

    if (typeName === 'fade') {
        if (scope === 'in' || scope === 'both') opacityFactor = Math.min(opacityFactor, inProg);
        if (scope === 'out' || scope === 'both') opacityFactor = Math.min(opacityFactor, outProg);
    }

    if (typeName === 'pop') {
        let popP = 1.0;
        if (scope === 'in' || scope === 'both') popP = Math.min(popP, computePopScale(inProg));
        if (scope === 'out' || scope === 'both') popP = Math.min(popP, computePopScale(outProg));
        scale *= popP;
    }

    if (typeName.startsWith('slide_')) {
        if (scope === 'in' || scope === 'both') {
            const [sx, sy] = computeSlideOffset(inProg, typeName, slideDistance, false);
            dx += sx; dy += sy;
        }
        if (scope === 'out' || scope === 'both') {
            const [sx, sy] = computeSlideOffset(outProg, typeName, slideDistance, true);
            dx += sx; dy += sy;
        }
    }

    if (typeName === 'sway') {
        if (scope === 'in' || scope === 'both') dx += computeSwayOffset(inProg);
        if (scope === 'out' || scope === 'both') dx += computeSwayOffset(1.0 - outProg);
    }

    return [opacityFactor, scale, dx, dy];
}

// ───────────────────────────────────────────────────────
// 3.  Phase 2 animation helpers
// ───────────────────────────────────────────────────────

/** Sinusoidal vertical float. Returns dy in pixels. */
function computeFloatingOffset(currentTime, segStart, amplitude = 8.0, period = 2.0) {
    const dt = currentTime - segStart;
    return amplitude * Math.sin(2.0 * Math.PI * dt / Math.max(0.1, period));
}

/** Return opacity 0.0~1.0 for a specific line in bullet-reveal mode. */
function computeBulletRevealLineAlpha(currentTime, segStart, segEnd,
    lineIndex, totalLines, stagger = 0.15) {
    if (totalLines <= 0) return 1.0;
    const segDur = Math.max(0.001, segEnd - segStart);
    const lineStart = segStart + lineIndex * stagger;
    const fadeDur = Math.min(0.3, segDur / Math.max(1, totalLines));
    const dt = currentTime - lineStart;
    if (dt < 0) return 0.0;
    if (dt >= fadeDur) return 1.0;
    return easeOutCubic(dt / fadeDur);
}

/** Return true if word should be visible based on fixed BPM cadence. */
function computeMetronomeWordVisible(currentTime, segStart, segEnd,
    wordIndex, totalWords, bpm = 120.0) {
    if (totalWords <= 0) return true;
    const beatInterval = 60.0 / Math.max(1.0, bpm);
    const wordAppearTime = segStart + wordIndex * beatInterval;
    return currentTime >= wordAppearTime;
}

/** Return flash intensity 0.0~1.0. */
function computeFlashHighlight(currentTime, segStart, flashDuration = 0.1) {
    const dt = currentTime - segStart;
    if (dt < 0 || dt > flashDuration) return 0.0;
    return 1.0 - (dt / flashDuration);
}

/** Return [glowAlphaFactor, glowExpansion]. */
function computeHolyGlow(currentTime, segStart, segEnd,
    glowRadius = 6, fadePeriod = 3.0) {
    const dt = currentTime - segStart;
    const pulse = 0.65 + 0.35 * Math.sin(2.0 * Math.PI * dt / Math.max(0.1, fadePeriod));
    return [pulse, glowRadius];
}

/** Return scale factor for the currently-spoken word in letter-jump mode. */
function computeLetterJumpScale(currentTime, wordStart, wordEnd,
    jumpScale = 1.5, animDuration = 0.2) {
    const dt = currentTime - wordStart;
    const wordDur = Math.max(0.001, wordEnd - wordStart);
    if (dt < 0 || dt > wordDur) return 1.0;
    const half = animDuration / 2.0;
    if (dt < half) {
        const raw = dt / half;
        return 1.0 + (jumpScale - 1.0) * easeOutCubic(raw);
    } else if (dt < animDuration) {
        const raw = (dt - half) / half;
        return jumpScale - (jumpScale - 1.0) * easeOutCubic(raw);
    }
    return 1.0;
}

/** Return scale factor for per-word print-in with deterministic random final size. */
function computeWordRandomPopScale(currentTime, wordStart, wordEnd, wordIndex = 0, segStart = 0,
    minScale = 0.7, maxScale = 1.34, animDuration = 0.22) {
    const dt = currentTime - wordStart;
    if (dt < 0) return 0.0;

    const dur = Math.max(0.06, Number(animDuration) || 0.22);
    const minS = Number(minScale) || 0.7;
    const maxS = Math.max(minS, Number(maxScale) || 1.34);
    const key = (Number(wordIndex) + 1.0) * 12.9898 + Number(segStart) * 78.233 + Number(wordStart) * 37.719;
    const rand = (Math.sin(key) * 43758.5453) % 1;
    const rand01 = rand < 0 ? rand + 1 : rand;
    const finalScale = minS + (maxS - minS) * rand01;

    if (dt >= dur) return finalScale;
    const p = Math.max(0.0, Math.min(1.0, dt / dur));
    const startScale = 0.56;
    return startScale + (finalScale - startScale) * easeOutBack(p);
}

/** Return scale factor for per-word pop pulse that settles back to 1.0. */
function computeWordRandomPulseScale(currentTime, wordStart, wordEnd, wordIndex = 0, segStart = 0,
    minScale = 1.08, maxScale = 1.38, animDuration = 0.22) {
    const dt = currentTime - wordStart;
    if (dt < 0) return 0.0;

    const dur = Math.max(0.06, Number(animDuration) || 0.22);
    const minS = Number(minScale) || 1.08;
    const maxS = Math.max(minS, Number(maxScale) || 1.38);
    const key = (Number(wordIndex) + 1.0) * 12.9898 + Number(segStart) * 78.233 + Number(wordStart) * 37.719;
    const rand = (Math.sin(key) * 43758.5453) % 1;
    const rand01 = rand < 0 ? rand + 1 : rand;
    const peak = minS + (maxS - minS) * rand01;

    const inDur = dur * 0.45;
    if (dt <= inDur) {
        const p = Math.max(0.0, Math.min(1.0, dt / inDur));
        return 0.72 + (peak - 0.72) * easeOutBack(p);
    }
    if (dt <= dur) {
        const p = Math.max(0.0, Math.min(1.0, (dt - inDur) / Math.max(0.001, dur - inDur)));
        return peak - (peak - 1.0) * easeOutCubic(p);
    }
    return 1.0;
}

/** Return blur radius (int). Starts at maxBlur, reaches 0 at clearFrac of duration. */
function computeBlurSharpRadius(currentTime, segStart, segEnd,
    maxBlur = 20, clearFrac = 0.4) {
    const segDur = Math.max(0.001, segEnd - segStart);
    const dt = currentTime - segStart;
    const clearTime = segDur * clearFrac;
    if (dt >= clearTime) return 0;
    const frac = dt / clearTime;
    return Math.round(maxBlur * (1.0 - easeOutCubic(frac)));
}

/** Return list of [strokeWidth, alphaFactor] for multi-layer stroke expansion. */
function computeMultiStrokeLayers(baseWidth, layerCount, expansionStep, featherWidth) {
    const layers = [];
    for (let i = 0; i < layerCount; i++) {
        const w = baseWidth + i * expansionStep;
        let alpha = 1.0;
        if (featherWidth > 0 && layerCount > 1) {
            alpha = 1.0 - (i / (layerCount - 1));
        }
        layers.push([w, alpha]);
    }
    return layers;
}

// ───────────────────────────────────────────────────────
// 4.  Audio spectrum animation helpers
// ───────────────────────────────────────────────────────

function computeSpectrumBarHeights(bars, maxHeight, smoothing = 0.7) {
    return bars.map(b => Math.min(maxHeight, b * maxHeight));
}

function computeSpectrumColors(numBars, baseHue = 0.55, saturation = 0.8,
    lightness = 0.6, hueSpread = 0.3) {
    const colors = [];
    for (let i = 0; i < numBars; i++) {
        const h = ((baseHue + (i / Math.max(1, numBars - 1)) * hueSpread) % 1.0) * 360;
        colors.push(`hsl(${h}, ${saturation * 100}%, ${lightness * 100}%)`);
    }
    return colors;
}

// ───────────────────────────────────────────────────────
// 5.  Dynamic image attachment effects
// ───────────────────────────────────────────────────────

/** Return [angleDeg, dx, dy] for subtle wobble/shake animation. */
function computeDynImgWobble(currentTime, period = 0.8, amplitude = 3.0) {
    const t = currentTime * 2 * Math.PI / Math.max(0.1, period);
    const angle = amplitude * Math.sin(t) * 0.5;
    const dx = amplitude * Math.sin(t * 1.3) * 0.3;
    const dy = amplitude * Math.cos(t * 0.9) * 0.3;
    return [angle, dx, dy];
}

/** Return scale factor for breathing/pulse effect. */
function computeDynImgPulse(currentTime, period = 1.0, minScale = 0.9, maxScale = 1.1) {
    const t = currentTime * 2 * Math.PI / Math.max(0.1, period);
    const frac = (Math.sin(t) + 1.0) / 2.0;
    return minScale + frac * (maxScale - minScale);
}

/** Return alpha factor for breathing opacity effect. */
function computeDynImgBreatheAlpha(currentTime, period = 1.5, minAlpha = 0.4, maxAlpha = 1.0) {
    const t = currentTime * 2 * Math.PI / Math.max(0.1, period);
    const frac = (Math.sin(t) + 1.0) / 2.0;
    return minAlpha + frac * (maxAlpha - minAlpha);
}

/** Return [r, g, b, a] for box color that transitions based on reading progress. */
function computeBoxColorTransition(currentTime, segStart, segEnd,
    wordsInfo, colorFrom, colorTo) {
    if (!wordsInfo || wordsInfo.length === 0) return colorFrom;
    const segDur = Math.max(0.001, segEnd - segStart);
    const progress = Math.max(0.0, Math.min(1.0, (currentTime - segStart) / segDur));
    return [
        Math.round(colorFrom[0] + (colorTo[0] - colorFrom[0]) * progress),
        Math.round(colorFrom[1] + (colorTo[1] - colorFrom[1]) * progress),
        Math.round(colorFrom[2] + (colorTo[2] - colorFrom[2]) * progress),
        Math.round(colorFrom[3] + (colorTo[3] - colorFrom[3]) * progress),
    ];
}

/**
 * Compute per-line visible background bar widths for progressive left-to-right
 * line-by-line background bar wipe ("底条进度擦除").
 * Line 0 wipes 0→100% first; once Line 0 reaches 100%, it stays full while
 * Line 1 wipes 0→100% at the same constant horizontal sweep speed, etc.
 *
 * @param {number|null} currentTime
 * @param {number} segStart
 * @param {number} segEnd
 * @param {number[]} lineWidths - Full box width of each visible line
 * @param {object} [opts]
 * @returns {number[]} Visible width for each line in [0, lineWidths[i]]
 */
function computeBoxWipeLineWidths(currentTime, segStart, segEnd, lineWidths, opts = {}) {
    if (!Array.isArray(lineWidths) || lineWidths.length === 0) return [];
    const widths = lineWidths.map(w => Math.max(0, Number(w) || 0));
    const totalW = widths.reduce((sum, w) => sum + w, 0);
    if (totalW <= 0) return widths.map(() => 0);

    if (currentTime == null || !Number.isFinite(currentTime)) {
        return widths.slice();
    }

    const segDur = Math.max(0.001, (Number(segEnd) || 0) - (Number(segStart) || 0));
    const rawFrac = Math.max(0.0, Math.min(1.0, (currentTime - (Number(segStart) || 0)) / segDur));
    const minStartFrac = Number.isFinite(Number(opts.minStartFrac))
        ? Math.max(0.0, Math.min(0.25, Number(opts.minStartFrac)))
        : 0.04;
    const frac = minStartFrac + (1.0 - minStartFrac) * rawFrac;
    const sweptDist = frac * totalW;

    let accumBefore = 0;
    return widths.map((w) => {
        const visW = Math.max(0, Math.min(w, sweptDist - accumBefore));
        accumBefore += w;
        return visW;
    });
}

/**
 * Compute continuous 3D forward zoom scale + rapid character-by-character
 * typewriter reveal state ("远景打字推进").
 *
 * @param {number|null} currentTime
 * @param {number} segStart
 * @param {number} segEnd
 * @param {number} totalChars
 * @param {object} [opts]
 * @returns {{ blockScale: number, revealedChars: number, activeCharIdx: number, activeCharProgress: number }}
 */
function computeZoomTypewriterState(currentTime, segStart, segEnd, totalChars, opts = {}) {
    const count = Math.max(1, Number(totalChars) || 1);
    if (currentTime == null || !Number.isFinite(Number(currentTime))) {
        return { blockScale: 1.0, revealedChars: count, activeCharIdx: -1, activeCharProgress: 1.0 };
    }
    const segDur = Math.max(0.001, Number(segEnd) - Number(segStart));
    const elapsed = Math.max(0.0, Number(currentTime) - Number(segStart));
    const segFrac = Math.max(0.0, Math.min(1.0, elapsed / segDur));

    const startScale = Number.isFinite(Number(opts.startScale)) ? Number(opts.startScale) : 0.42;
    const endScale = Number.isFinite(Number(opts.endScale)) ? Number(opts.endScale) : 1.26;
    const blockScale = startScale + (endScale - startScale) * Math.pow(segFrac, 1.12);

    const revealDur = Math.min(segDur * 0.36, Math.max(0.18, count * 0.036));
    if (elapsed >= revealDur) {
        return { blockScale, revealedChars: count, activeCharIdx: -1, activeCharProgress: 1.0 };
    }
    const rawUnits = Math.max(0.35, (elapsed / Math.max(0.001, revealDur)) * count);
    const revealedChars = Math.max(1, Math.min(count, Math.ceil(rawUnits)));
    const fracInChar = rawUnits - Math.floor(rawUnits);
    const activeCharProgress = fracInChar > 0.001 ? Math.max(0.35, Math.min(1.0, fracInChar)) : 1.0;
    return {
        blockScale,
        revealedChars,
        activeCharIdx: revealedChars - 1,
        activeCharProgress,
    };
}

/**
 * Compute per-line scale factors for the Active Line Focus ("双行焦点放大") effect.
 * The line containing the currently spoken word renders at activeScale (1.0x),
 * while all other visible lines render at inactiveScale (~0.62x).
 *
 * @param {Array<{startWordIdx: number, endWordIdx: number}>} lineWordRanges
 * @param {number} activeWordIdx
 * @param {number} [activeScale=1.0]
 * @param {number} [inactiveScale=0.62]
 * @returns {{ activeLineIdx: number, scales: number[] }}
 */
function computeActiveLineFocusScales(lineWordRanges, activeWordIdx, activeScale = 1.0, inactiveScale = 0.62) {
    const ranges = Array.isArray(lineWordRanges) ? lineWordRanges : [];
    const actS = Number.isFinite(Number(activeScale)) ? Number(activeScale) : 1.0;
    const inactS = Math.max(0.35, Math.min(0.95, Number.isFinite(Number(inactiveScale)) ? Number(inactiveScale) : 0.62));
    if (ranges.length === 0) {
        return { activeLineIdx: 0, scales: [] };
    }
    if (ranges.length === 1) {
        return { activeLineIdx: 0, scales: [actS] };
    }
    let activeLineIdx = 0;
    if (Number.isFinite(activeWordIdx) && activeWordIdx >= 0) {
        const found = ranges.findIndex(r => activeWordIdx >= r.startWordIdx && activeWordIdx < r.endWordIdx);
        if (found >= 0) {
            activeLineIdx = found;
        } else if (activeWordIdx >= ranges[ranges.length - 1].endWordIdx) {
            activeLineIdx = ranges.length - 1;
        }
    }
    return {
        activeLineIdx,
        scales: ranges.map((_, idx) => (idx === activeLineIdx ? actS : inactS)),
    };
}

/**
 * Compute horizontal underline-sweep scan state ("底线扫描显字" / underline_sweep).
 *
 * A glowing white horizontal cursor bar sweeps from left to right underneath the
 * baseline of the text over `sweepDuration` (~0.46s). While sweeping:
 * - Characters to the right of the scan bar are pre-visible as a soft semi-transparent
 *   ghost silhouette (fill alpha ~0.26, stroke alpha 0).
 * - Characters at the scan bar smoothly crystallize into 100% crisp fill + full stroke.
 * - Characters to the left of the scan bar stand at 100% crisp fill + full stroke.
 * - Once the bar reaches the right end of the text, the bar shrinks and fades out
 *   cleanly while the solidified phrase remains on screen.
 *
 * @param {number|null} currentTime
 * @param {number} segStart
 * @param {number} segEnd
 * @param {number[]} lineWidths
 * @param {object} [opts]
 * @returns {{
 *   active: boolean,
 *   sweepProgress: number,
 *   sweptDist: number,
 *   totalWidth: number,
 *   activeLineIdx: number,
 *   barX: number,
 *   barW: number,
 *   barAlpha: number,
 *   ghostAlpha: number,
 *   transitionWindow: number,
 *   fontSize: number
 * }}
 */
function computeUnderlineSweepState(currentTime, segStart, segEnd, lineWidths, opts = {}) {
    const widths = Array.isArray(lineWidths) ? lineWidths.map(w => Math.max(0, Number(w) || 0)) : [];
    const totalWidth = widths.reduce((sum, w) => sum + w, 0);
    const fontSize = Math.max(16, Number(opts.fontSize) || 54);
    const ghostAlpha = Number.isFinite(Number(opts.ghostAlpha))
        ? Math.max(0.08, Math.min(0.65, Number(opts.ghostAlpha)))
        : 0.26;
    const transitionWindow = Math.max(22, fontSize * 1.08);

    if (currentTime == null || !Number.isFinite(Number(currentTime)) || totalWidth <= 0) {
        return {
            active: false,
            sweepProgress: 1.0,
            sweptDist: totalWidth,
            totalWidth,
            activeLineIdx: -1,
            barX: 0,
            barW: 0,
            barAlpha: 0,
            ghostAlpha,
            transitionWindow,
            fontSize,
        };
    }

    const segDur = Math.max(0.001, (Number(segEnd) || 0) - (Number(segStart) || 0));
    const elapsed = Math.max(0.0, Number(currentTime) - (Number(segStart) || 0));
    const reqDur = Number(opts.sweepDuration);
    const baseSweepDur = (Number.isFinite(reqDur) && reqDur > 0.08) ? reqDur : 0.46;
    const sweepDur = Math.min(segDur * 0.78, Math.max(0.18, baseSweepDur));
    const fadeOutTailDur = Math.min(0.14, sweepDur * 0.30);

    if (elapsed >= sweepDur + fadeOutTailDur) {
        return {
            active: false,
            sweepProgress: 1.0,
            sweptDist: totalWidth,
            totalWidth,
            activeLineIdx: widths.length - 1,
            barX: widths[widths.length - 1] || 0,
            barW: 0,
            barAlpha: 0,
            ghostAlpha,
            transitionWindow,
            fontSize,
        };
    }

    const rawT = Math.max(0.0, Math.min(1.0, elapsed / sweepDur));
    // Smooth steady left-to-right glide with gentle ease-out at the right edge
    const sweepProgress = 0.38 * rawT + 0.62 * easeOutCubic(rawT);
    const sweptDist = sweepProgress * totalWidth;

    let activeLineIdx = widths.length - 1;
    let accumBefore = 0;
    for (let i = 0; i < widths.length; i++) {
        const w = widths[i];
        if (sweptDist <= accumBefore + w || i === widths.length - 1) {
            activeLineIdx = i;
            break;
        }
        accumBefore += w;
    }

    const lineW = Math.max(1, widths[activeLineIdx] || 1);
    const localSwept = Math.max(0, Math.min(lineW, sweptDist - accumBefore));
    const maxBarW = Math.max(fontSize * 1.15, Math.min(lineW * 0.44, fontSize * 2.35));

    let barX = 0;
    let barW = 0;
    let barAlpha = 0;

    if (elapsed <= sweepDur) {
        const headX = localSwept;
        const tailCatchup = rawT > 0.75 ? ((rawT - 0.75) / 0.25) * 0.28 : 0;
        const curTargetW = maxBarW * (1.0 - tailCatchup);
        const tailX = Math.max(0, headX - curTargetW);
        barX = tailX;
        barW = Math.max(fontSize * 0.35, Math.min(lineW - barX, headX - tailX));
        barAlpha = rawT < 0.06 ? Math.max(0.25, rawT / 0.06) : 1.0;
    } else {
        const outT = Math.max(0.0, Math.min(1.0, (elapsed - sweepDur) / Math.max(0.001, fadeOutTailDur)));
        const easedOut = easeOutQuad(outT);
        barW = Math.max(4, maxBarW * 0.72 * (1.0 - easedOut * 0.78));
        barX = Math.max(0, lineW - barW);
        barAlpha = Math.max(0.0, 1.0 - easedOut);
    }

    return {
        active: true,
        sweepProgress,
        sweptDist,
        totalWidth,
        activeLineIdx,
        barX,
        barW,
        barAlpha,
        ghostAlpha,
        transitionWindow,
        fontSize,
    };
}

/**
 * Compute per-character reveal factors { fillAlpha, strokeAlpha, shadowAlpha, dy }
 * given a character's horizontal center distance along the total line width and
 * the current `underlineSweepState`.
 *
 * @param {number} charCenterDist
 * @param {object} sweepState
 * @returns {{ revealProgress: number, fillAlpha: number, strokeAlpha: number, shadowAlpha: number, dy: number }}
 */
function computeUnderlineSweepCharReveal(charCenterDist, sweepState) {
    if (!sweepState || !sweepState.active || sweepState.sweepProgress >= 0.999) {
        return { revealProgress: 1.0, fillAlpha: 1.0, strokeAlpha: 1.0, shadowAlpha: 1.0, dy: 0 };
    }
    const ghostAlpha = Number.isFinite(sweepState.ghostAlpha) ? sweepState.ghostAlpha : 0.26;
    const win = Math.max(16, Number(sweepState.transitionWindow) || 48);
    const swept = Number(sweepState.sweptDist) || 0;
    const fontSize = Math.max(16, Number(sweepState.fontSize) || 54);

    // Characters begin solidifying slightly as the leading edge of the bar reaches them
    const raw = (swept - (charCenterDist - win * 0.58)) / win;
    const clamped = Math.max(0.0, Math.min(1.0, raw));
    const revealProgress = easeOutCubic(clamped);

    return {
        revealProgress,
        fillAlpha: ghostAlpha + (1.0 - ghostAlpha) * revealProgress,
        strokeAlpha: Math.pow(revealProgress, 1.25),
        shadowAlpha: 0.12 + 0.88 * revealProgress,
        dy: (1.0 - revealProgress) * (fontSize * 0.032),
    };
}

/**
 * Feather Wipe Reveal (`feather_wipe` / 羽化擦除显字)
 * Matches the Facebook Reel 1918205892888012 ("I am blessed, I am grateful" / "Thank you God"):
 * - Full line layout is fixed and centered at its final X position (no text jumping/shifting).
 * - Sweeps horizontally from left to right across Line 1 first, then Line 2.
 * - Unrevealed characters ahead of the wipe front are 100% invisible (ghostAlpha = 0, no underline bar).
 * - At the leading edge of the wipe, white fill feathers in slightly ahead of the 3D orange-red outline/extrusion,
 *   producing a soft translucent white mist that solidifies into crisp 3D gradient-extruded letters.
 */
function computeFeatherWipeState(currentTime, segStart, segEnd, lineWidths, opts = {}) {
    const safeWidths = Array.isArray(lineWidths)
        ? lineWidths.map(w => Math.max(0, Number(w) || 0))
        : [];
    const totalWidth = safeWidths.reduce((acc, w) => acc + w, 0);
    const segDur = Math.max(0.05, (Number(segEnd) || 0) - (Number(segStart) || 0));
    const elapsed = Math.max(0, (Number(currentTime) || 0) - (Number(segStart) || 0));

    const baseDur = Number(opts.sweepDuration) > 0 ? Number(opts.sweepDuration) : 1.15;
    const lineCount = Math.max(1, safeWidths.filter(w => w > 0).length);
    const multiLineScale = 1 + Math.max(0, lineCount - 1) * 0.78;
    const effectiveDur = Math.min(segDur * 0.88, Math.max(0.28, baseDur * multiLineScale));

    const rawP = effectiveDur > 0 ? Math.min(1.0, Math.max(0.0, elapsed / effectiveDur)) : 1.0;
    // Smooth natural sweep curve (gentle acceleration and soft landing)
    const sweepProgress = rawP < 1.0 ? (0.45 * rawP + 0.55 * easeOutCubic(rawP)) : 1.0;
    const fontSize = Math.max(16, Number(opts.fontSize) || 52);
    const transitionWindow = Math.max(36, fontSize * 2.15);
    // Include transitionWindow at the tail so the last character's 3D outline finishes 100% at rawP = 1.0
    const sweptDist = sweepProgress * (totalWidth + transitionWindow * 0.55);

    return {
        active: true,
        isFeatherWipe: true,
        sweepProgress,
        rawProgress: rawP,
        sweptDist,
        totalWidth,
        transitionWindow,
        ghostAlpha: 0.0,
        activeLineIdx: -1,
        barLocalLeft: 0,
        barLocalRight: 0,
        barAlpha: 0,
        fontSize,
    };
}

function _computeLinearFeatherReveal(charCenterDist, sweepState, opts = {}) {
    if (!sweepState || !sweepState.active || sweepState.sweepProgress >= 0.999) {
        return { revealProgress: 1.0, fillAlpha: 1.0, strokeAlpha: 1.0, shadowAlpha: 1.0, dy: 0 };
    }
    const win = Math.max(16, Number(sweepState.transitionWindow) || 96);
    const swept = Number(sweepState.sweptDist) || 0;
    const leadRatio = opts.leadRatio ?? 0.55;
    const strokeShift = opts.strokeShift ?? 0.10;
    const fillPower = opts.fillPower ?? 0.70;
    const strokePower = opts.strokePower ?? 1.65;
    const shadowPower = opts.shadowPower ?? 1.75;

    const raw = (swept - (charCenterDist - win * leadRatio)) / win;
    if (raw <= 0.001) {
        return { revealProgress: 0.0, fillAlpha: 0.0, strokeAlpha: 0.0, shadowAlpha: 0.0, dy: 0 };
    }
    const clamped = Math.max(0.0, Math.min(1.0, raw));
    const revealProgress = easeOutCubic(clamped);

    const fillAlpha = Math.min(1.0, Math.pow(revealProgress, fillPower));
    const strokeDenom = Math.max(0.1, 1.0 - strokeShift);
    const strokeRaw = Math.max(0.0, Math.min(1.0, (clamped - strokeShift) / strokeDenom));
    const strokeBase = opts.useEasedStroke ? easeOutCubic(strokeRaw) : strokeRaw;
    const strokeAlpha = Math.pow(strokeBase, strokePower);
    const shadowAlpha = Math.pow(strokeBase, shadowPower);

    return {
        revealProgress,
        fillAlpha,
        strokeAlpha,
        shadowAlpha,
        dy: 0,
    };
}

/**
 * Per-character reveal state for `feather_wipe`.
 * - White fill (`fillAlpha`) leads slightly at the feather front as a soft white mist.
 * - 3D extrusion & stroke (`strokeAlpha`, `shadowAlpha`) solidify right behind the white mist.
 */
function computeFeatherWipeCharReveal(charCenterDist, sweepState) {
    return _computeLinearFeatherReveal(charCenterDist, sweepState, {
        leadRatio: 0.55,
        strokeShift: 0.10,
        fillPower: 0.70,
        strokePower: 1.65,
        shadowPower: 1.75,
    });
}

/**
 * Speech-Synced Character Feather Reveal (`speech_feather_wipe` / 人声逐字羽化).
 * Matches viral bold-italic scripture Reels (e.g., Facebook Reel 1109400195335683):
 * - Follows per-word spoken timestamps across fixed centered lines (falls back to smooth full-segment pace).
 * - Uses a tight ~1-char transition band with synchronized white fill + thick black outline (no blurry white haze).
 */
function computeSpeechFeatherWipeState(currentTime, segStart, segEnd, lineWidths, opts = {}) {
    const safeWidths = Array.isArray(lineWidths)
        ? lineWidths.map(w => Math.max(0, Number(w) || 0))
        : [];
    const totalWidth = safeWidths.reduce((acc, w) => acc + w, 0);
    const segDur = Math.max(0.05, (Number(segEnd) || 0) - (Number(segStart) || 0));
    const now = Number(currentTime) || 0;
    const elapsed = Math.max(0, now - (Number(segStart) || 0));

    const fontSize = Math.max(16, Number(opts.fontSize) || 52);
    const featherScale = Number(opts.featherWidth) > 0
        ? Math.max(0.4, Math.min(2.2, Number(opts.featherWidth) * 3.0))
        : 1.0;
    const transitionWindow = Math.max(18, Math.min(56, fontSize * 0.72 * featherScale));

    const anchors = Array.isArray(opts.wordAnchors) ? opts.wordAnchors : [];
    let anchorDist = 0;
    let sweepProgress = 0;

    if (anchors.length > 0 && totalWidth > 0) {
        const first = anchors[0];
        const last = anchors[anchors.length - 1];
        const tailSettling = Math.min(segEnd, last.end + 0.08);
        if (now <= first.start) {
            anchorDist = 0;
            sweepProgress = 0;
        } else if (now >= tailSettling || now >= segEnd - 1e-4) {
            anchorDist = totalWidth;
            sweepProgress = 1.0;
        } else {
            let matched = false;
            for (let i = 0; i < anchors.length; i++) {
                const a = anchors[i];
                if (now >= a.start && now <= a.end) {
                    const wf = a.end > a.start ? Math.max(0, Math.min(1, (now - a.start) / (a.end - a.start))) : 1;
                    anchorDist = a.startDist + wf * Math.max(0, a.endDist - a.startDist);
                    matched = true;
                    break;
                }
                if (i < anchors.length - 1 && now > a.end && now < anchors[i + 1].start) {
                    anchorDist = a.endDist;
                    matched = true;
                    break;
                }
            }
            if (!matched) {
                anchorDist = totalWidth;
            }
            sweepProgress = Math.max(0, Math.min(0.998, anchorDist / totalWidth));
        }
    } else {
        const customDur = Number(opts.sweepDuration);
        const effectiveDur = (Number.isFinite(customDur) && customDur > 0)
            ? Math.min(segDur, Math.max(0.2, customDur))
            : Math.max(0.2, segDur * 0.92);
        sweepProgress = effectiveDur > 0 ? Math.min(1.0, Math.max(0.0, elapsed / effectiveDur)) : 1.0;
        anchorDist = sweepProgress * totalWidth;
    }

    const sweptDist = anchorDist
        + sweepProgress * (transitionWindow * 0.55)
        - (1 - sweepProgress) * (transitionWindow * 0.45);

    return {
        active: true,
        isFeatherWipe: true,
        isSpeechFeatherWipe: true,
        sweepProgress,
        rawProgress: sweepProgress,
        sweptDist,
        totalWidth,
        transitionWindow,
        ghostAlpha: 0.0,
        activeLineIdx: -1,
        barLocalLeft: 0,
        barLocalRight: 0,
        barAlpha: 0,
        fontSize,
    };
}

function computeSpeechFeatherWipeCharReveal(charCenterDist, sweepState) {
    return _computeLinearFeatherReveal(charCenterDist, sweepState, {
        leadRatio: 0.45,
        strokeShift: 0.0,
        useEasedStroke: true,
        fillPower: 0.95,
        strokePower: 1.0,
        shadowPower: 1.08,
    });
}

// Spectrum shape types
const SPECTRUM_SHAPES = [
    ['频谱条', 'bars'],
    ['曲线', 'curve'],
    ['折线', 'zigzag'],
    ['圆点', 'dots'],
    ['爱心', 'hearts'],
];

// ───────────────────────────────────────────────────────
// Exports (global scope for browser, or module.exports for Node)
// ───────────────────────────────────────────────────────

const ReelsAnimEngine = {
    // Easing
    EASING_MAP, EASING_LABELS, ANIM_TYPE_LABELS,
    CHAR_ANIM_TYPES, isCharAnimType,
    CONTINUOUS_ROLLING_ANIMS, isContinuousRollingAnim,
    TRANSITION_PRESETS, DEFAULT_TRANSITION_DURATION, SPECTRUM_SHAPES,
    // Core
    computeAnimProgress,
    computeTypewriterProgress,
    computeCharBounceOffset,
    computeCharAnimTransform,
    computeDynBoxScale,
    computeSlideOffset,
    computePopScale,
    computeSwayOffset,
    computeTransitionParams,
    // Phase 2
    computeFloatingOffset,
    computeBulletRevealLineAlpha,
    computeMetronomeWordVisible,
    computeFlashHighlight,
    computeHolyGlow,
    computeLetterJumpScale,
    computeWordRandomPopScale,
    computeWordRandomPulseScale,
    computeBlurSharpRadius,
    computeMultiStrokeLayers,
    // Spectrum
    computeSpectrumBarHeights,
    computeSpectrumColors,
    // Dynamic image
    computeDynImgWobble,
    computeDynImgPulse,
    computeDynImgBreatheAlpha,
    computeBoxColorTransition,
    computeBoxWipeLineWidths,
    computeZoomTypewriterState,
    computeActiveLineFocusScales,
    computeUnderlineSweepState,
    computeUnderlineSweepCharReveal,
    computeFeatherWipeState,
    computeFeatherWipeCharReveal,
    computeSpeechFeatherWipeState,
    computeSpeechFeatherWipeCharReveal,
};

// Browser global
if (typeof window !== 'undefined') window.ReelsAnimEngine = ReelsAnimEngine;
// Node.js module
if (typeof module !== 'undefined' && module.exports) module.exports = ReelsAnimEngine;
