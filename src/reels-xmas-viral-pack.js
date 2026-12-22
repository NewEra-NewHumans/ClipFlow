// ═══════════════════════════════════════════════════════════════════════════
// 🎄 VideoKit 圣诞爆款 2026 合集引擎 (reels-xmas-viral-pack.js)
// 内含：
//  - 20 款圣诞爆款全屏开场预设 (XMAS_VIRAL_INTRO_PRESETS · intro_layout='xmas_viral_motion')
//    覆盖多层圣诞门帘彩灯拉开 / 除霜冰窗 / 花环洞开 / 降临节日历 / 彩绘花窗 / 天使双翼 / 伯利恒马槽 / 挂球等
//  - 15 款圣诞精致装饰边框 & 挂灯 (XMAS_VIRAL_DECOR_STYLES · 护脸留白不挡字幕)
// ═══════════════════════════════════════════════════════════════════════════
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
    }
    if (root && typeof root === 'object') {
        root.ReelsXmasViralPack = api;
        root.XMAS_VIRAL_INTRO_PRESETS = api.XMAS_VIRAL_INTRO_PRESETS;
        root.XMAS_VIRAL_DECOR_STYLES = api.XMAS_VIRAL_DECOR_STYLES;
        root.drawXmasViralIntroOverlay = api.drawXmasViralIntroOverlay;
        root.drawXmasViralDecorStyle = api.drawXmasViralDecorStyle;
    }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
    'use strict';

    function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }
    function lerp(a, b, t) { return a + (b - a) * t; }
    function easeOutCubic(t) { const x = clamp01(t); return 1 - Math.pow(1 - x, 3); }
    function easeInOutCubic(t) { const x = clamp01(t); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; }
    function easeOutBack(t) {
        const x = clamp01(t);
        const c1 = 1.70158, c3 = c1 + 1;
        return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
    }
    function hash1(n) {
        const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
        return s - Math.floor(s);
    }
    function drawStar4(ctx, x, y, r, color, alpha, rot = 0) {
        if (r <= 0.4 || alpha <= 0.008) return;
        ctx.save();
        ctx.globalAlpha = clamp01(alpha);
        ctx.translate(x, y);
        if (rot) ctx.rotate(rot);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(0, -r);
        ctx.quadraticCurveTo(r * 0.14, -r * 0.14, r, 0);
        ctx.quadraticCurveTo(r * 0.14, r * 0.14, 0, r);
        ctx.quadraticCurveTo(-r * 0.14, r * 0.14, -r, 0);
        ctx.quadraticCurveTo(-r * 0.14, -r * 0.14, 0, -r);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
    }
    function drawBulbGlow(ctx, x, y, r, alpha, warm = true) {
        if (r <= 0.5 || alpha <= 0.01) return;
        ctx.save();
        ctx.globalAlpha = clamp01(alpha);
        if (typeof ctx.createRadialGradient === 'function') {
            const g = ctx.createRadialGradient(x, y, 0, x, y, r);
            g.addColorStop(0, '#FFFDF5');
            g.addColorStop(0.35, warm ? 'rgba(253, 224, 71, 0.78)' : 'rgba(186, 230, 253, 0.78)');
            g.addColorStop(1, warm ? 'rgba(245, 158, 11, 0)' : 'rgba(56, 189, 248, 0)');
            ctx.fillStyle = g;
        } else {
            ctx.fillStyle = warm ? '#FDE047' : '#BAE6FD';
        }
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }
    function drawSnowflake(ctx, x, y, r, color, alpha, rot = 0) {
        if (r <= 1 || alpha <= 0.01) return;
        ctx.save();
        ctx.globalAlpha = clamp01(alpha);
        ctx.translate(x, y);
        ctx.rotate(rot);
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(1.2, r * 0.11);
        ctx.lineCap = 'round';
        for (let i = 0; i < 6; i++) {
            const a = (i * Math.PI) / 3;
            const c = Math.cos(a), sn = Math.sin(a);
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(c * r, sn * r);
            const mx = c * r * 0.58, my = sn * r * 0.58;
            const br = r * 0.28;
            ctx.moveTo(mx, my);
            ctx.lineTo(mx + Math.cos(a + 0.65) * br, my + Math.sin(a + 0.65) * br);
            ctx.moveTo(mx, my);
            ctx.lineTo(mx + Math.cos(a - 0.65) * br, my + Math.sin(a - 0.65) * br);
            ctx.stroke();
        }
        ctx.restore();
    }
    function drawHollyCluster(ctx, x, y, sc, rot = 0) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rot);
        ctx.scale(sc, sc);
        const leaf = (ang, len) => {
            ctx.save();
            ctx.rotate(ang);
            ctx.fillStyle = '#15803D';
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.quadraticCurveTo(len * 0.4, -18, len, 0);
            ctx.quadraticCurveTo(len * 0.4, 18, 0, 0);
            ctx.closePath();
            ctx.fill();
            ctx.strokeStyle = 'rgba(253, 224, 71, 0.5)';
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(4, 0);
            ctx.lineTo(len * 0.85, 0);
            ctx.stroke();
            ctx.restore();
        };
        leaf(-0.5, 48);
        leaf(0.5, 46);
        leaf(1.35, 38);
        for (const [bx, by, br] of [[0, 0, 7.5], [10, -5, 6.2], [9, 7, 6.5]]) {
            ctx.fillStyle = '#DC2626';
            ctx.beginPath();
            ctx.arc(bx, by, br, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = 'rgba(255,255,255,0.55)';
            ctx.beginPath();
            ctx.arc(bx - 2, by - 2, br * 0.28, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    }
    function drawRoundRect(ctx, x, y, w, h, r) {
        const rr = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
            ctx.roundRect(x, y, w, h, rr);
        } else {
            ctx.moveTo(x + rr, y);
            ctx.lineTo(x + w - rr, y);
            ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
            ctx.lineTo(x + w, y + h - rr);
            ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
            ctx.lineTo(x + rr, y + h);
            ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
            ctx.lineTo(x, y + rr);
            ctx.quadraticCurveTo(x, y, x + rr, y);
            ctx.closePath();
        }
    }

    // ═══════════════════════════════════════════════════════════════════════
    // A. 20 款圣诞爆款开场预设元数据 (XMAS_VIRAL_INTRO_PRESETS)
    // ═══════════════════════════════════════════════════════════════════════
    const RAW_XMAS_VIRAL_INTROS = [
        // 1-5: 多层圣诞门帘彩灯拉开系列 (直叠用户视频，层层揭幕!)
        ['xmas_viral_01_curtain_crimson_3layer', '🎄 红金丝绒+白纱串灯三层门帘拉开', '红金丝绒→白纱彩灯→金色珠帘三层依次拉开，直露正文视频', 'curtain_3layer', '#991B1B', '#FDE047', 3.6, 'xmas_festive_sleigh_orchestra', 'crimson'],
        ['xmas_viral_02_curtain_emerald_3layer', '🌲 墨绿丝绒+星光珠帘圣诞彩灯三层拉开', '圣诞墨绿丝绒→香槟星纱→冰晶珠帘层层揭幕，松枝彩球顶帘', 'curtain_3layer', '#065F46', '#FDE047', 3.6, 'winter_crystal_bells', 'emerald'],
        ['xmas_viral_03_curtain_champagne_4layer', '✨ 香槟白纱+暖金灯串四层梦幻门帘', '四层轻盈香槟白纱配暖金串灯逐层拉开，圣诞与祷告百搭', 'curtain_3layer', '#92400E', '#FFFBEB', 3.6, 'morning_sheer_harp', 'champagne'],
        ['xmas_viral_04_curtain_frost_lace_3layer', '❄️ 雪白蕾丝+冰晶蓝金彩灯三层门帘', '冰雪蕾丝白帘→星夜蓝金灯串→雪花珠帘错落对开', 'curtain_3layer', '#1E3A8A', '#E0F2FE', 3.6, 'winter_crystal_bells', 'frost'],
        ['xmas_viral_05_curtain_cathedral_arch', '⛪ 教堂红金拱门双层丝绒+暖烛灯帘', '哥特拱门金边帷幕配顶部垂挂圣诞灯串缓缓对开揭示视频', 'curtain_3layer', '#7F1D1D', '#F59E0B', 3.6, 'wooden_doors_sanctuary', 'cathedral'],

        // 6-10: 爆款视觉抓停转场
        ['xmas_viral_06_frost_window_wipe', '🧊 结霜冰窗拂去霜花揭示画面 (Frost Wipe)', '全屏晶莹冰霜从中央柔和拂去化雾，丝滑透出你的正文视频', 'frost_wipe', '#BAE6FD', '#FFFFFF', 3.0, 'winter_crystal_bells', 'ice'],
        ['xmas_viral_07_wreath_iris_portal', '🎀 圣诞松枝花环中心光圈洞开转场', '立体松枝红果金铃大花环旋转放大，从圆心洞开穿入正文', 'wreath_portal', '#166534', '#DC2626', 3.2, 'xmas_wonder_glockenspiel', 'classic'],
        ['xmas_viral_08_advent_25_door', '🗓️ 降临节日历 25 号金门弹开爆光', '精致复古红金圣诞日历“25”号双扇金门弹开并涌出圣光', 'advent_door', '#7F1D1D', '#FACC15', 3.4, 'holiday_gift_sparkle', 'advent'],
        ['xmas_viral_09_ice_crystal_sweep', '💎 冰雪水晶雪花星尘扫屏揭示', '六瓣巨型冰晶雪花伴随银蓝星尘从左上斜扫全屏揭示画面', 'crystal_sweep', '#38BDF8', '#FFFBEB', 2.8, 'prism_glass_shimmer', 'crystal'],
        ['xmas_viral_10_polar_express_pass', '🚂 北极特快蒸汽列车金雪拂屏揭幕', '雪夜金光蒸汽与圣诞特快剪影呼啸横穿镜头，带出正文画面', 'polar_pass', '#1E3A8A', '#FDE047', 3.2, 'xmas_festive_sleigh_orchestra', 'train'],

        // 11-15: 圣诞信仰圣光叙事
        ['xmas_viral_11_stained_glass_glow', '⛪ 哥特圣诞彩绘花窗透光揭幕', '宝石红蓝金玫瑰彩绘花窗点亮万丈光束，缓缓透出你的视频', 'stained_glass', '#D97706', '#FEF08A', 3.4, 'sacred_prayer_organ', 'rose'],
        ['xmas_viral_12_angel_wings_unfold', '🪽 发光天使双翼徐徐展开撒金羽', '圣洁金色羽翼从画面中央振翅展开、飘洒星尘羽毛揭示正文', 'angel_wings', '#FFFBEB', '#F59E0B', 3.4, 'sacred_angelic_choir', 'gold'],
        ['xmas_viral_13_bethlehem_nativity_beam', '🌟 伯利恒圣星光束照亮马槽剪影', '深蓝平安夜上空伯利恒圣星闪耀，垂落金色光柱渐隐切入正文', 'nativity_star', '#0F172A', '#FDE047', 3.6, 'sacred_worship_strings_swell', 'bethlehem'],
        ['xmas_viral_14_golden_bells_ripple', '🔔 圣诞双金铃摇响声波金环荡开', '顶部系着红蝴蝶结的圣诞双金铃摇摆撞响，金色光环层层荡开', 'bells_ripple', '#F59E0B', '#DC2626', 3.0, 'impact_sacred_cathedral_bell', 'bells'],
        ['xmas_viral_15_silent_night_candle_stars', '🕯️ 平安夜圣烛点亮星火化满天星', '暗夜中圣烛瞬间点燃暖光，火苗化作旋转满天星辉展开画面', 'candle_stars', '#F59E0B', '#FFFBEB', 3.4, 'warm_piano_strings_atonement', 'candle'],

        // 16-20: 高奢礼物与氛围
        ['xmas_viral_16_vintage_airmail_flip', '📮 复古圣诞航空明信片3D翻转揭幕', '红绿邮戳锯齿边圣诞明信片3D旋转翻面，光影绽放切入正文', 'airmail_flip', '#B91C1C', '#15803D', 3.2, 'parchment_paper_quill', 'airmail'],
        ['xmas_viral_17_satin_ribbon_untie', '🎀 红绸金丝带交叉解开揭幕', '斜向奢华红金缎带在中心系结，丝带拉松飘散揭开完整画面', 'ribbon_untie', '#B91C1C', '#FACC15', 3.0, 'holiday_gift_sparkle', 'ribbon'],
        ['xmas_viral_18_glowing_snow_footprints', '👣 雪地发光星尘脚印延伸点亮画面', '柔软雪幕上亮起一路金色发光星尘，随后暖光涟漪散开揭示视频', 'snow_footprints', '#E0F2FE', '#FDE047', 3.2, 'cardinal_woodland_chime', 'steps'],
        ['xmas_viral_19_fireplace_embers_rise', '🔥 壁炉暖光金红火星升腾转场', '底部壁炉琥珀暖焰伴随无数金红火星升腾掠过全屏丝滑转场', 'hearth_embers', '#EA580C', '#FDE047', 3.0, 'film_burn_whoosh', 'hearth'],
        ['xmas_viral_20_ornament_bauble_zoom', '🔮 3D 金红圣诞挂球旋转放大揭幕', '垂挂在画面中央的红金圣诞星芒球缓缓旋转推进、爆光进入正文', 'bauble_zoom', '#DC2626', '#FDE047', 3.2, 'xmas_wonder_glockenspiel', 'bauble'],
    ];

    const XMAS_VIRAL_INTRO_PRESETS = {};
    const XMAS_VIRAL_INTRO_META = {};
    for (const [id, name, tag, engine, c1, c2, dur, audioId, variant] of RAW_XMAS_VIRAL_INTROS) {
        XMAS_VIRAL_INTRO_META[id] = { id, name, tag, engine, c1, c2, dur, audioId, variant };
        XMAS_VIRAL_INTRO_PRESETS[id] = {
            id,
            name,
            tag,
            intro_style: id,
            intro_name: name,
            intro_desc: tag,
            intro_category: 'xmas_viral',
            intro_layout: 'xmas_viral_motion',
            intro_viral_engine: engine,
            intro_viral_variant: variant,
            intro_is_new: true,
            intro_backdrop_scrim: 0,
            duration: dur,
            intro_duration: dur,
            intro_delay_body: false,
            intro_color1: c1,
            intro_color2: c2,
            intro_top_text: '',
            intro_center_text: '',
            intro_bottom_text: '',
            intro_audio_preset: audioId,
            intro_snow_enabled: false,
            intro_snow_density: 0,
        };
    }

    // ── Shared Layered Curtain Intro Engine (transparent reveal of user's real video!) ──
    function drawLayeredCurtainIntro(ctx, cW, cH, p, tAnim, s, masterA, variant, c1, c2) {
        const palettes = {
            crimson:   { b1: '#88131B', h1: '#C81E2B', s1: '#3B070B', b2: 'rgba(255,250,240,0.72)', h2: 'rgba(255,255,255,0.9)', s2: 'rgba(217,179,118,0.52)', trim: '#FACC15', warm: true },
            emerald:   { b1: '#065F46', h1: '#0D946E', s1: '#022C22', b2: 'rgba(253,230,138,0.62)', h2: 'rgba(255,252,235,0.88)', s2: 'rgba(180,130,48,0.48)', trim: '#FDE047', warm: true },
            champagne: { b1: '#92400E', h1: '#D97706', s1: '#451A03', b2: 'rgba(254,243,199,0.72)', h2: 'rgba(255,255,255,0.92)', s2: 'rgba(217,179,118,0.5)', trim: '#FEF08A', warm: true },
            frost:     { b1: '#1E3A8A', h1: '#3B82F6', s1: '#0F172A', b2: 'rgba(240,249,255,0.76)', h2: 'rgba(255,255,255,0.94)', s2: 'rgba(147,197,253,0.55)', trim: '#E0F2FE', warm: false },
            cathedral: { b1: '#6B0F1A', h1: '#991B1B', s1: '#2D0609', b2: 'rgba(254,243,199,0.68)', h2: 'rgba(255,251,235,0.88)', s2: 'rgba(180,130,52,0.5)', trim: '#F59E0B', warm: true },
        };
        const pal = palettes[variant] || palettes.crimson;

        const l1 = easeInOutCubic(clamp01((p - 0.04) / 0.42));
        const l2 = easeInOutCubic(clamp01((p - 0.22) / 0.44));
        const l3 = easeInOutCubic(clamp01((p - 0.40) / 0.42));

        // Innermost fairy-light bead strands parting outward
        const strandFade = clamp01(1 - Math.max(0, (l3 - 0.72) / 0.28));
        if (strandFade > 0.01) {
            ctx.save();
            ctx.globalAlpha = clamp01(masterA * strandFade);
            const strands = 18;
            for (let i = 0; i < strands; i++) {
                const frac = (i + 0.5) / strands;
                const side = frac < 0.5 ? -1 : 1;
                const dist = Math.abs(frac - 0.5) * 2;
                const sx = lerp(frac * cW, side < 0 ? lerp(18 * s, cW * 0.16, 1 - dist) : lerp(cW - 18 * s, cW * 0.84, 1 - dist), l3);
                const len = cH * (0.58 + 0.26 * (1 - dist));
                const sway = Math.sin(tAnim * 2.4 + i) * 14 * s + side * l3 * 30 * s;
                ctx.strokeStyle = pal.warm ? 'rgba(254,243,199,0.38)' : 'rgba(224,242,254,0.42)';
                ctx.lineWidth = Math.max(1, 1.5 * s);
                ctx.beginPath();
                ctx.moveTo(sx, 56 * s);
                ctx.quadraticCurveTo(sx + sway * 0.5, 56 * s + len * 0.5, sx + sway, 56 * s + len);
                ctx.stroke();
                for (let b = 1; b <= 6; b++) {
                    const u = b / 6;
                    const bx = sx + sway * u * u;
                    const by = 56 * s + len * u;
                    const tw = 0.55 + 0.45 * Math.sin(tAnim * 4.5 + i + b * 1.9);
                    drawBulbGlow(ctx, bx, by, (b === 6 ? 20 : 12) * s * tw, masterA * strandFade, pal.warm);
                }
            }
            ctx.restore();
        }

        const drawPair = (openVal, isSheer, bCol, hCol, sCol, minW, topY, folds) => {
            const curW = lerp(cW * 0.53, minW * s, openVal);
            if (curW <= 4) return;
            for (const side of [-1, 1]) {
                ctx.save();
                ctx.globalAlpha = clamp01(masterA * (isSheer ? 0.92 : 1));
                const waist = openVal * 72 * s;
                const edgeAt = (yr) => {
                    const lw = Math.max(18 * s, curW - Math.sin(yr * Math.PI) * waist * 0.52 + Math.sin(yr * Math.PI * 3 - tAnim * 2.2) * 7 * s);
                    return side < 0 ? lw : cW - lw;
                };
                ctx.beginPath();
                if (side < 0) {
                    ctx.moveTo(0, topY);
                    ctx.lineTo(edgeAt(0), topY);
                    for (let k = 1; k <= 16; k++) { const yr = k / 16; ctx.lineTo(edgeAt(yr), topY + yr * (cH - topY)); }
                    ctx.lineTo(0, cH);
                } else {
                    ctx.moveTo(cW, topY);
                    ctx.lineTo(edgeAt(0), topY);
                    for (let k = 1; k <= 16; k++) { const yr = k / 16; ctx.lineTo(edgeAt(yr), topY + yr * (cH - topY)); }
                    ctx.lineTo(cW, cH);
                }
                ctx.closePath();
                ctx.save();
                ctx.clip();
                const sx0 = side < 0 ? 0 : cW - curW - 40 * s;
                const fw = (curW + 40 * s) / folds;
                for (let f = 0; f < folds; f++) {
                    const fx = sx0 + f * fw;
                    if (typeof ctx.createLinearGradient === 'function') {
                        const g = ctx.createLinearGradient(fx, topY, fx + fw, topY);
                        g.addColorStop(0, sCol);
                        g.addColorStop(0.5, hCol);
                        g.addColorStop(1, sCol);
                        ctx.fillStyle = g;
                    } else {
                        ctx.fillStyle = bCol;
                    }
                    ctx.fillRect(fx - 1, topY, fw + 2, cH - topY);
                }
                // Draped fairy lights on curtain folds
                for (let st = 0; st < 3; st++) {
                    const ratio = (st + 0.5) / 3;
                    const lx = side < 0 ? lerp(20 * s, curW - 18 * s, ratio) : lerp(cW - 20 * s, cW - curW + 18 * s, ratio);
                    for (let b = 1; b <= 7; b++) {
                        const yr = b / 8;
                        const bx = lx - side * Math.sin(yr * Math.PI) * waist * ratio * 0.42;
                        const by = topY + yr * (cH - topY);
                        const tw = 0.55 + 0.45 * Math.sin(tAnim * 4 + st * 2 + b * 1.6);
                        drawBulbGlow(ctx, bx, by, 16 * s * tw, masterA, pal.warm);
                    }
                }
                ctx.restore();
                // Gold bullion edge trim
                ctx.strokeStyle = pal.trim;
                ctx.lineWidth = Math.max(1.5, (isSheer ? 2.5 : 5.5) * s);
                ctx.beginPath();
                for (let k = 0; k <= 16; k++) {
                    const yr = k / 16;
                    const ex = edgeAt(yr), ey = topY + yr * (cH - topY);
                    if (k === 0) ctx.moveTo(ex, ey); else ctx.lineTo(ex, ey);
                }
                ctx.stroke();
                ctx.restore();
            }
        };

        // Layer 2 (mid sheer) & Layer 1 (outer velvet)
        drawPair(l2, true, pal.b2, pal.h2, pal.s2, 54, 48 * s, 7);
        drawPair(l1, false, pal.b1, pal.h1, pal.s1, 34, 34 * s, 6);

        // Top scalloped Christmas garland valance + warm fairy lights
        ctx.save();
        ctx.globalAlpha = masterA;
        const swags = 4;
        const swW = cW / swags;
        for (let i = 0; i < swags; i++) {
            const x0 = i * swW, x1 = x0 + swW;
            ctx.fillStyle = pal.b1;
            ctx.beginPath();
            ctx.moveTo(x0 - 4, 0);
            ctx.lineTo(x1 + 4, 0);
            ctx.lineTo(x1 + 4, 58 * s);
            ctx.quadraticCurveTo(x0 + swW * 0.5, 132 * s, x0 - 4, 58 * s);
            ctx.closePath();
            ctx.fill();
            ctx.strokeStyle = pal.trim;
            ctx.lineWidth = Math.max(1.5, 3.2 * s);
            ctx.beginPath();
            ctx.moveTo(x0, 58 * s);
            ctx.quadraticCurveTo(x0 + swW * 0.5, 132 * s, x1, 58 * s);
            ctx.stroke();
        }
        // Hanging ornaments & fairy lights across top valance
        for (let i = 0; i < 16; i++) {
            const lx = 26 * s + (i / 15) * (cW - 52 * s);
            const u = ((lx / cW) * swags) % 1;
            const ly = 54 * s + Math.sin(u * Math.PI) * 62 * s;
            const tw = 0.6 + 0.4 * Math.sin(tAnim * 4.8 + i * 1.3);
            drawBulbGlow(ctx, lx, ly, 22 * s * tw, masterA, pal.warm);
            if (i % 2 === 0) {
                const swing = Math.sin(tAnim * 2 + i) * 5 * s;
                const by = ly + 42 * s;
                ctx.strokeStyle = pal.trim;
                ctx.lineWidth = Math.max(1, 1.5 * s);
                ctx.beginPath();
                ctx.moveTo(lx, ly);
                ctx.lineTo(lx + swing, by - 12 * s);
                ctx.stroke();
                ctx.fillStyle = i % 4 === 0 ? c2 : c1;
                ctx.beginPath();
                ctx.arc(lx + swing, by, 13 * s, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        ctx.restore();
    }

    // ── Main 20-Intro Dispatcher (renders cleanly over user's video OR dark canvas) ──
    function drawXmasViralIntroOverlay(
        ctx, ov, currentTime, start, end, dur, rawElapsed,
        isSnapshotPausedAtZero, baseOpacity, unitScale, canvasW, canvasH
    ) {
        const cW = Number(canvasW) > 10 ? Number(canvasW) : 1080;
        const cH = Number(canvasH) > 10 ? Number(canvasH) : 1920;
        const safeDur = Math.max(0.8, Number(dur) || Number(ov.intro_duration) || 3.4);
        const s = Math.max(0.28, Number(unitScale) || (Math.min(cW, cH) / 1080));
        if (!isSnapshotPausedAtZero && rawElapsed >= safeDur) return true;

        const p = isSnapshotPausedAtZero ? 0.36 : clamp01(rawElapsed / safeDur);
        const tAnim = isSnapshotPausedAtZero ? (safeDur * 0.36) : Math.max(0, Number(rawElapsed) || 0);
        const exitFade = isSnapshotPausedAtZero ? 1 : clamp01(1 - Math.max(0, (p - 0.84) / 0.16));
        const masterA = clamp01((Number(baseOpacity) || 1) * exitFade);
        if (masterA <= 0.005) return true;

        const meta = XMAS_VIRAL_INTRO_META[ov.intro_style] || {};
        const engine = ov.intro_viral_engine || meta.engine || 'curtain_3layer';
        const variant = ov.intro_viral_variant || meta.variant || 'crimson';
        const c1 = ov.intro_color1 || meta.c1 || '#B91C1C';
        const c2 = ov.intro_color2 || meta.c2 || '#FDE047';
        const cx = cW * 0.5, cy = cH * 0.5;

        ctx.save();
        if (engine === 'curtain_3layer') {
            drawLayeredCurtainIntro(ctx, cW, cH, p, tAnim, s, masterA, variant, c1, c2);
        } else if (engine === 'frost_wipe') {
            // Icy frosted window pane clearing radially from center with crystalline snowflakes!
            const clearP = easeInOutCubic(clamp01((p - 0.06) / 0.72));
            const holeR = lerp(0, Math.hypot(cW, cH) * 0.72, clearP);
            ctx.save();
            ctx.globalAlpha = masterA * clamp01(1 - clearP * 0.55);
            ctx.beginPath();
            ctx.rect(0, 0, cW, cH);
            if (holeR > 4) ctx.arc(cx, cy, holeR, 0, Math.PI * 2, true);
            ctx.fillStyle = 'rgba(219, 234, 254, 0.86)';
            ctx.fill('evenodd');
            ctx.restore();

            // Delicate corner & edge ice crystal ferns visible right from frame 0, melting away as frost clears
            const crystalA = masterA * clamp01(1 - clearP * 0.85);
            if (crystalA > 0.02) {
                for (let k = 0; k < 8; k++) {
                    const a = (k / 8) * Math.PI * 2 + 0.25;
                    const rx = cx + Math.cos(a) * Math.min(cW, cH) * 0.42;
                    const ry = cy + Math.sin(a) * Math.min(cW, cH) * 0.42;
                    drawSnowflake(ctx, rx, ry, (46 + (k % 3) * 18) * s, '#FFFFFF', crystalA * 0.85, k * 0.4);
                }
            }

            // Shimmering crystal rim expanding outward
            if (holeR > 10 && clearP < 0.96) {
                ctx.save();
                ctx.globalAlpha = masterA * (1 - clearP);
                ctx.strokeStyle = '#FFFFFF';
                ctx.lineWidth = Math.max(2, 16 * s * (1 - clearP * 0.6));
                ctx.beginPath();
                ctx.arc(cx, cy, holeR, 0, Math.PI * 2);
                ctx.stroke();
                for (let i = 0; i < 12; i++) {
                    const a = (i / 12) * Math.PI * 2 + tAnim * 0.4;
                    drawSnowflake(ctx, cx + Math.cos(a) * holeR, cy + Math.sin(a) * holeR, (28 + (i % 3) * 14) * s, '#FFFFFF', masterA * (1 - clearP * 0.7), tAnim + i);
                }
                ctx.restore();
            }
        } else if (engine === 'wreath_portal') {
            // Lush evergreen Christmas wreath portal expanding & rotating open from center
            const openP = easeInOutCubic(clamp01((p - 0.08) / 0.72));
            const holeR = lerp(80 * s, Math.hypot(cW, cH) * 0.68, openP);
            ctx.save();
            ctx.globalAlpha = masterA * clamp01(1 - Math.max(0, (openP - 0.7) / 0.3));
            ctx.beginPath();
            ctx.rect(0, 0, cW, cH);
            ctx.arc(cx, cy, holeR, 0, Math.PI * 2, true);
            ctx.fillStyle = 'rgba(6, 36, 22, 0.92)';
            ctx.fill('evenodd');

            // Pine needle ring + berries + fairy lights orbiting the portal rim!
            const count = 36;
            for (let i = 0; i < count; i++) {
                const a = (i / count) * Math.PI * 2 + openP * 0.75;
                const rx = cx + Math.cos(a) * (holeR + 28 * s);
                const ry = cy + Math.sin(a) * (holeR + 28 * s);
                ctx.save();
                ctx.translate(rx, ry);
                ctx.rotate(a + Math.PI * 0.5);
                ctx.fillStyle = i % 2 === 0 ? '#15803D' : '#166534';
                ctx.beginPath();
                ctx.ellipse(0, 0, 56 * s, 26 * s, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
                if (i % 3 === 0) {
                    drawBulbGlow(ctx, cx + Math.cos(a) * (holeR + 18 * s), cy + Math.sin(a) * (holeR + 18 * s), 20 * s, masterA, true);
                } else if (i % 3 === 1) {
                    ctx.fillStyle = '#DC2626';
                    ctx.beginPath();
                    ctx.arc(cx + Math.cos(a) * (holeR + 22 * s), cy + Math.sin(a) * (holeR + 22 * s), 10 * s, 0, Math.PI * 2);
                    ctx.fill();
                }
            }
            ctx.restore();
        } else if (engine === 'advent_door') {
            // Luxury Advent Calendar #25 double golden-trimmed wooden doors swinging open
            const openP = easeInOutCubic(clamp01((p - 0.16) / 0.60));
            const doorW = cW * 0.5 * Math.cos(openP * 1.48);
            if (doorW > 4) {
                for (const side of [-1, 1]) {
                    const x0 = side < 0 ? 0 : cW - doorW;
                    ctx.save();
                    ctx.globalAlpha = masterA;
                    ctx.fillStyle = c1;
                    ctx.fillRect(x0, 0, doorW, cH);
                    ctx.strokeStyle = c2;
                    ctx.lineWidth = Math.max(2, 6 * s);
                    ctx.strokeRect(x0 + 18 * s, 24 * s, Math.max(4, doorW - 36 * s), cH - 48 * s);
                    ctx.restore();
                }
            }
            // Gold "25" medallion crest splits/fades as doors pop open
            const badgeA = clamp01(1 - openP * 1.9);
            if (badgeA > 0.02) {
                ctx.save();
                ctx.globalAlpha = masterA * badgeA;
                ctx.fillStyle = '#7F1D1D';
                ctx.strokeStyle = '#FACC15';
                ctx.lineWidth = 7 * s;
                ctx.beginPath();
                ctx.arc(cx, cy, 130 * s, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
                ctx.fillStyle = '#FEF08A';
                ctx.font = `800 ${(116 * s).toFixed(1)}px Georgia, serif`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText('25', cx, cy + 6 * s);
                ctx.restore();
            }
            const flash = Math.exp(-Math.pow((p - 0.34) / 0.08, 2));
            if (flash > 0.02) drawBulbGlow(ctx, cx, cy, 420 * s, masterA * flash, true);
        } else if (engine === 'crystal_sweep') {
            // Diagonal giant crystal snowflake sweeping across screen with sparkling frost trail
            const sp = easeInOutCubic(clamp01(p / 0.85));
            const fx = lerp(-240 * s, cW + 240 * s, sp);
            const fy = lerp(-180 * s, cH + 180 * s, sp);
            for (let i = 0; i < 18; i++) {
                const lag = clamp01(sp - i * 0.025);
                const tx = lerp(-240 * s, cW + 240 * s, lag) + Math.sin(i * 3.1) * 140 * s;
                const ty = lerp(-180 * s, cH + 180 * s, lag) + Math.cos(i * 2.7) * 140 * s;
                drawSnowflake(ctx, tx, ty, (24 + (i % 4) * 14) * s, i % 2 ? '#FFFFFF' : c1, masterA * (1 - i / 18), tAnim * 1.4 + i);
            }
            drawBulbGlow(ctx, fx, fy, 260 * s, masterA * 0.85, false);
            drawSnowflake(ctx, fx, fy, 190 * s, '#FFFFFF', masterA, tAnim * 2.2);
        } else if (engine === 'polar_pass') {
            // Polar Express golden headlight & swirling magical steam wiping across screen
            const tp = easeInOutCubic(clamp01(p / 0.84));
            const tx = lerp(-340 * s, cW + 340 * s, tp);
            const ty = cH * 0.56;
            // Trailing golden steam clouds
            for (let i = 0; i < 20; i++) {
                const lag = clamp01(tp - i * 0.025);
                const px = lerp(-340 * s, cW + 340 * s, lag);
                const py = ty - 60 * s - i * 24 * s + Math.sin(i * 2.1 + tAnim * 4) * 35 * s;
                const r = (75 + i * 16) * s;
                drawBulbGlow(ctx, px, py, r, masterA * (1 - i / 20) * 0.65, i % 2 === 0);
            }
            // Bright locomotive golden headlight cone
            ctx.save();
            ctx.globalAlpha = masterA * 0.82;
            ctx.fillStyle = 'rgba(254, 240, 138, 0.36)';
            ctx.beginPath();
            ctx.moveTo(tx + 90 * s, ty - 24 * s);
            ctx.lineTo(tx + 540 * s, ty - 220 * s);
            ctx.lineTo(tx + 540 * s, ty + 160 * s);
            ctx.closePath();
            ctx.fill();
            // Stylized classic locomotive silhouette
            ctx.fillStyle = '#0F172A';
            drawRoundRect(ctx, tx - 140 * s, ty - 68 * s, 230 * s, 110 * s, 14 * s);
            ctx.fill();
            ctx.strokeStyle = c2;
            ctx.lineWidth = 4 * s;
            ctx.stroke();
            drawBulbGlow(ctx, tx + 96 * s, ty - 22 * s, 68 * s, masterA, true);
            ctx.restore();
        } else if (engine === 'stained_glass') {
            // Glowing Gothic Rose Stained Glass Window dissolving with jewel-toned light rays
            const openP = easeInOutCubic(clamp01((p - 0.15) / 0.68));
            const veilA = masterA * clamp01(1 - openP);
            if (veilA > 0.01) {
                ctx.save();
                ctx.globalAlpha = veilA;
                const r = Math.min(cW, cH) * (0.42 + openP * 0.35);
                const jewelCols = ['#DC2626', '#2563EB', '#F59E0B', '#059669', '#9333EA', '#FACC15'];
                for (let i = 0; i < 12; i++) {
                    const a0 = (i / 12) * Math.PI * 2 + openP * 0.35;
                    const a1 = ((i + 1) / 12) * Math.PI * 2 + openP * 0.35;
                    ctx.fillStyle = jewelCols[i % jewelCols.length];
                    ctx.beginPath();
                    ctx.moveTo(cx, cy);
                    ctx.arc(cx, cy, r, a0, a1);
                    ctx.closePath();
                    ctx.fill();
                    ctx.strokeStyle = '#1F2937';
                    ctx.lineWidth = Math.max(2, 5 * s);
                    ctx.stroke();
                }
                ctx.strokeStyle = '#FACC15';
                ctx.lineWidth = Math.max(3, 10 * s);
                ctx.beginPath();
                ctx.arc(cx, cy, r, 0, Math.PI * 2);
                ctx.stroke();
                ctx.restore();
            }
            drawBulbGlow(ctx, cx, cy, lerp(160, 620, openP) * s, masterA * Math.sin(clamp01(p) * Math.PI), true);
        } else if (engine === 'angel_wings') {
            // Radiant golden Angel Wings unfolding from center + drifting luminous feathers!
            const spread = easeOutBack(clamp01(p / 0.56));
            const liftFade = clamp01(1 - Math.max(0, (p - 0.62) / 0.38));
            drawBulbGlow(ctx, cx, cy, 420 * s, masterA * liftFade * 0.85, true);
            for (const side of [-1, 1]) {
                ctx.save();
                ctx.globalAlpha = masterA * liftFade;
                ctx.translate(cx + side * 26 * s, cy + 40 * s);
                ctx.scale(side, 1);
                ctx.rotate(lerp(-0.95, 0.08, spread));
                for (let f = 0; f < 5; f++) {
                    const len = (360 - f * 48) * s;
                    const ang = -0.35 + f * 0.24;
                    ctx.save();
                    ctx.rotate(ang);
                    ctx.fillStyle = f % 2 === 0 ? '#FFFBEB' : '#FDE68A';
                    ctx.beginPath();
                    ctx.moveTo(0, 0);
                    ctx.quadraticCurveTo(len * 0.45, -52 * s, len, -8 * s);
                    ctx.quadraticCurveTo(len * 0.45, 36 * s, 0, 12 * s);
                    ctx.closePath();
                    ctx.fill();
                    ctx.restore();
                }
                ctx.restore();
            }
            for (let i = 0; i < 14; i++) {
                const px = cx + (hash1(i * 4.7) - 0.5) * cW * 0.85;
                const py = cy + (hash1(i * 9.3) - 0.5) * cH * 0.6 + p * 180 * s;
                drawStar4(ctx, px, py, (10 + (i % 3) * 6) * s, '#FFFBEB', masterA * liftFade, tAnim + i);
            }
        } else if (engine === 'nativity_star') {
            // Luminous Star of Bethlehem & descending golden light pillar over peaceful Nativity silhouette
            const beamP = easeOutCubic(clamp01(p / 0.45));
            const fadeOut = clamp01(1 - Math.max(0, (p - 0.68) / 0.32));
            ctx.save();
            ctx.globalAlpha = masterA * fadeOut;
            // Volumetric light cone from Star down to manger
            if (typeof ctx.createLinearGradient === 'function') {
                const bg = ctx.createLinearGradient(cx, cH * 0.2, cx, cH * 0.88);
                bg.addColorStop(0, 'rgba(255, 253, 240, 0.92)');
                bg.addColorStop(0.55, 'rgba(253, 224, 71, 0.38)');
                bg.addColorStop(1, 'rgba(245, 158, 11, 0)');
                ctx.fillStyle = bg;
            } else {
                ctx.fillStyle = 'rgba(253, 224, 71, 0.4)';
            }
            ctx.beginPath();
            ctx.moveTo(cx - 18 * s, cH * 0.20);
            ctx.lineTo(cx + 18 * s, cH * 0.20);
            ctx.lineTo(cx + 340 * s * beamP, cH * 0.88);
            ctx.lineTo(cx - 340 * s * beamP, cH * 0.88);
            ctx.closePath();
            ctx.fill();
            // Radiant Bethlehem 4-point star
            drawBulbGlow(ctx, cx, cH * 0.20, 220 * s * beamP, masterA * fadeOut, true);
            drawStar4(ctx, cx, cH * 0.20, 145 * s * beamP, '#FFFBEB', masterA * fadeOut, 0);
            drawStar4(ctx, cx, cH * 0.20, 72 * s * beamP, '#FDE047', masterA * fadeOut, Math.PI * 0.25);
            // Stylized golden-rimmed stable gable at bottom
            ctx.strokeStyle = '#FDE047';
            ctx.lineWidth = Math.max(2, 5 * s);
            ctx.beginPath();
            ctx.moveTo(cx - 180 * s, cH * 0.78);
            ctx.lineTo(cx, cH * 0.69);
            ctx.lineTo(cx + 180 * s, cH * 0.78);
            ctx.stroke();
            ctx.restore();
        } else if (engine === 'bells_ripple') {
            // Twin golden Christmas bells ringing at top-center + concentric golden soundwave rings!
            const swing = Math.sin(tAnim * 12) * 0.28 * (1 - p * 0.6);
            const ringCy = cH * 0.34;
            for (let k = 0; k < 3; k++) {
                const rp = clamp01((p - k * 0.14) / 0.58);
                if (rp <= 0.01) continue;
                ctx.save();
                ctx.globalAlpha = masterA * (1 - rp) * 0.85;
                ctx.strokeStyle = k % 2 === 0 ? '#FDE047' : '#FFFBEB';
                ctx.lineWidth = Math.max(2, (12 - rp * 9) * s);
                ctx.beginPath();
                ctx.arc(cx, ringCy, lerp(90, 560, easeOutCubic(rp)) * s, 0, Math.PI * 2);
                ctx.stroke();
                ctx.restore();
            }
            const bellFade = clamp01(1 - Math.max(0, (p - 0.68) / 0.32));
            for (const side of [-1, 1]) {
                ctx.save();
                ctx.globalAlpha = masterA * bellFade;
                ctx.translate(cx + side * 44 * s, ringCy - 35 * s);
                ctx.rotate(side * 0.32 + swing);
                ctx.fillStyle = '#F59E0B';
                ctx.beginPath();
                ctx.moveTo(-18 * s, 0);
                ctx.quadraticCurveTo(-64 * s, 80 * s, -72 * s, 128 * s);
                ctx.lineTo(72 * s, 128 * s);
                ctx.quadraticCurveTo(64 * s, 80 * s, 18 * s, 0);
                ctx.closePath();
                ctx.fill();
                ctx.strokeStyle = '#FFFBEB';
                ctx.lineWidth = 3 * s;
                ctx.stroke();
                ctx.fillStyle = '#FEF08A';
                ctx.beginPath();
                ctx.arc(0, 134 * s, 18 * s, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
            }
            // Crimson velvet ribbon bow uniting the twin bells
            ctx.save();
            ctx.globalAlpha = masterA * bellFade;
            ctx.fillStyle = c2;
            ctx.beginPath();
            ctx.ellipse(cx - 46 * s, ringCy - 42 * s, 46 * s, 26 * s, -0.3, 0, Math.PI * 2);
            ctx.ellipse(cx + 46 * s, ringCy - 42 * s, 46 * s, 26 * s, 0.3, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        } else if (engine === 'candle_stars') {
            // Candle spark rising & bursting into swirling constellation of golden Christmas stars
            const riseP = easeOutCubic(clamp01(p / 0.45));
            const burstP = easeOutCubic(clamp01((p - 0.38) / 0.52));
            const fy = lerp(cH * 0.72, cH * 0.42, riseP);
            if (burstP < 0.85) {
                const cFade = masterA * (1 - burstP);
                // Ornate brass holder + wax candle body below rising flame
                ctx.save();
                ctx.globalAlpha = cFade;
                ctx.fillStyle = '#FDF6E3';
                drawRoundRect(ctx, cx - 34 * s, fy + 24 * s, 68 * s, 165 * s, 10 * s);
                ctx.fill();
                ctx.fillStyle = '#D97706';
                drawRoundRect(ctx, cx - 64 * s, fy + 186 * s, 128 * s, 22 * s, 8 * s);
                ctx.fill();
                ctx.restore();

                drawBulbGlow(ctx, cx, fy - 18 * s, 190 * s * (1 - burstP * 0.5), cFade, true);
                ctx.save();
                ctx.globalAlpha = cFade;
                ctx.fillStyle = '#F59E0B';
                ctx.beginPath();
                ctx.moveTo(cx, fy + 26 * s);
                ctx.bezierCurveTo(cx - 32 * s, fy, cx - 26 * s, fy - 54 * s, cx, fy - 86 * s);
                ctx.bezierCurveTo(cx + 26 * s, fy - 54 * s, cx + 32 * s, fy, cx, fy + 26 * s);
                ctx.closePath();
                ctx.fill();
                ctx.fillStyle = '#FFFBEB';
                ctx.beginPath();
                ctx.moveTo(cx, fy + 16 * s);
                ctx.bezierCurveTo(cx - 16 * s, fy, cx - 12 * s, fy - 36 * s, cx, fy - 58 * s);
                ctx.bezierCurveTo(cx + 12 * s, fy - 36 * s, cx + 16 * s, fy, cx, fy + 16 * s);
                ctx.closePath();
                ctx.fill();
                ctx.restore();
            }
            for (let i = 0; i < 28; i++) {
                const a = (i / 28) * Math.PI * 2 + burstP * 1.1;
                const dist = burstP * (120 + hash1(i * 7.1) * 460) * s;
                const sx = cx + Math.cos(a) * dist;
                const sy = fy + Math.sin(a) * dist;
                drawStar4(ctx, sx, sy, (10 + (i % 3) * 8) * s * (1 - burstP * 0.35), i % 2 ? '#FFFBEB' : '#FDE047', masterA * clamp01(burstP * 2), tAnim + i);
            }
        } else if (engine === 'airmail_flip') {
            // Vintage Christmas Airmail Postcard 3D horizontal flip & dissolve
            const flipP = easeInOutCubic(clamp01(p / 0.72));
            const scX = Math.cos(flipP * Math.PI);
            const fade = clamp01(1 - Math.max(0, (p - 0.65) / 0.35));
            const cw = 720 * s, ch = 480 * s;
            ctx.save();
            ctx.globalAlpha = masterA * fade;
            ctx.translate(cx, cy);
            ctx.scale(Math.max(0.04, Math.abs(scX)), 1 + flipP * 0.14);
            ctx.fillStyle = '#FDF6E3';
            drawRoundRect(ctx, -cw * 0.5, -ch * 0.5, cw, ch, 18 * s);
            ctx.fill();
            // Red & green airmail striped border
            const stripes = 18;
            const sw = cw / stripes;
            for (let i = 0; i < stripes; i++) {
                ctx.fillStyle = i % 2 === 0 ? c1 : c2;
                ctx.fillRect(-cw * 0.5 + i * sw, -ch * 0.5, sw * 0.65, 16 * s);
                ctx.fillRect(-cw * 0.5 + i * sw, ch * 0.5 - 16 * s, sw * 0.65, 16 * s);
            }
            ctx.strokeStyle = '#D4AF37';
            ctx.lineWidth = 4 * s;
            ctx.strokeRect(-cw * 0.5 + 24 * s, -ch * 0.5 + 28 * s, cw - 48 * s, ch - 56 * s);
            drawHollyCluster(ctx, -cw * 0.5 + 54 * s, -ch * 0.5 + 56 * s, 0.85 * s, 0.2);
            drawHollyCluster(ctx, cw * 0.5 - 54 * s, ch * 0.5 - 56 * s, 0.85 * s, Math.PI + 0.2);
            ctx.restore();
        } else if (engine === 'ribbon_untie') {
            // Luxury crossed crimson & gold ribbons pulling untied off the frame!
            const pull = easeInOutCubic(clamp01((p - 0.12) / 0.66));
            const fade = clamp01(1 - Math.max(0, (pull - 0.7) / 0.3));
            const rw = 82 * s;
            ctx.save();
            ctx.globalAlpha = masterA * fade;
            // Vertical & horizontal ribbons sliding away
            ctx.fillStyle = c1;
            ctx.fillRect(cx - rw * 0.5, -pull * cH, rw, cH);
            ctx.fillRect(-pull * cW, cy - rw * 0.5, cW, rw);
            ctx.strokeStyle = c2;
            ctx.lineWidth = 4 * s;
            ctx.strokeRect(cx - rw * 0.5 + 8 * s, -pull * cH, rw - 16 * s, cH);
            ctx.strokeRect(-pull * cW, cy - rw * 0.5 + 8 * s, cW, rw - 16 * s);
            // Center bow expanding & fading as ribbons untie
            const bowSc = (1 + pull * 0.65) * (1 - pull);
            if (bowSc > 0.04) {
                ctx.translate(cx, cy);
                ctx.scale(bowSc, bowSc);
                ctx.fillStyle = c2;
                ctx.beginPath();
                ctx.ellipse(-78 * s, -22 * s, 82 * s, 44 * s, -0.35, 0, Math.PI * 2);
                ctx.ellipse(78 * s, -22 * s, 82 * s, 44 * s, 0.35, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = c1;
                ctx.beginPath();
                ctx.arc(0, 0, 34 * s, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.restore();
        } else if (engine === 'snow_footprints') {
            // Glowing golden stardust trail stepping upward across frosted veil then dissolving
            const trailP = clamp01(p / 0.72);
            const steps = 10;
            for (let i = 0; i < steps; i++) {
                const sp = clamp01((trailP * steps - i));
                if (sp <= 0.01) continue;
                const u = i / (steps - 1);
                const sx = cx + (i % 2 === 0 ? -52 : 52) * s + Math.sin(u * Math.PI * 2) * 70 * s;
                const sy = lerp(cH * 0.84, cH * 0.20, u);
                const a = masterA * Math.sin(clamp01(sp) * Math.PI * 0.5) * (1 - Math.max(0, (p - 0.72) / 0.28));
                drawBulbGlow(ctx, sx, sy, 62 * s, a * 0.85, true);
                drawStar4(ctx, sx, sy, 28 * s * sp, '#FFFBEB', a, tAnim + i);
            }
        } else if (engine === 'hearth_embers') {
            // Warm fireplace golden-amber embers & soft orange glow sweeping upward
            const rise = clamp01(p / 0.9);
            ctx.save();
            ctx.globalAlpha = masterA * Math.sin(rise * Math.PI) * 0.55;
            if (typeof ctx.createLinearGradient === 'function') {
                const g = ctx.createLinearGradient(0, cH, 0, cH * 0.35);
                g.addColorStop(0, 'rgba(234, 88, 12, 0.88)');
                g.addColorStop(0.5, 'rgba(251, 146, 60, 0.35)');
                g.addColorStop(1, 'rgba(251, 146, 60, 0)');
                ctx.fillStyle = g;
                ctx.fillRect(0, 0, cW, cH);
            }
            ctx.restore();
            for (let i = 0; i < 42; i++) {
                const bx = hash1(i * 5.7) * cW;
                const py = cH + 80 * s - ((rise * 1.45 + hash1(i * 11.3) * 0.5) * cH * 1.25);
                const px = bx + Math.sin(tAnim * 4 + i) * 42 * s;
                const r = (6 + hash1(i * 17.1) * 14) * s;
                drawBulbGlow(ctx, px, py, r * 2.4, masterA * 0.9, true);
            }
        } else if (engine === 'bauble_zoom') {
            // 3D Crimson & Gold Ornament Bauble rotating & zooming forward into starburst reveal
            const zoomP = easeInOutCubic(clamp01((p - 0.14) / 0.68));
            const fade = clamp01(1 - Math.max(0, (zoomP - 0.65) / 0.35));
            const r = lerp(175 * s, 680 * s, zoomP);
            ctx.save();
            ctx.globalAlpha = masterA * fade;
            // Hanging gold string
            ctx.strokeStyle = '#FACC15';
            ctx.lineWidth = 4 * s;
            ctx.beginPath();
            ctx.moveTo(cx, 0);
            ctx.lineTo(cx, cy - r);
            ctx.stroke();
            // Gold cap
            ctx.fillStyle = '#D97706';
            drawRoundRect(ctx, cx - r * 0.22, cy - r - r * 0.18, r * 0.44, r * 0.22, 8 * s);
            ctx.fill();
            // Spherical crimson bauble
            if (typeof ctx.createRadialGradient === 'function') {
                const bg = ctx.createRadialGradient(cx - r * 0.28, cy - r * 0.28, r * 0.08, cx, cy, r);
                bg.addColorStop(0, '#FCA5A5');
                bg.addColorStop(0.32, '#DC2626');
                bg.addColorStop(0.8, '#7F1D1D');
                bg.addColorStop(1, '#3B080A');
                ctx.fillStyle = bg;
            } else {
                ctx.fillStyle = c1;
            }
            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, Math.PI * 2);
            ctx.fill();
            // Decorative gold equator stars rotating across bauble
            for (let k = -2; k <= 2; k++) {
                const ox = Math.sin(tAnim * 1.4 + k * 0.55) * r * 0.72;
                drawStar4(ctx, cx + ox, cy, r * 0.16, '#FDE047', masterA * fade, tAnim * 0.5);
            }
            ctx.restore();
            const burst = Math.exp(-Math.pow((p - 0.72) / 0.08, 2));
            if (burst > 0.02) drawBulbGlow(ctx, cx, cy, 520 * s, masterA * burst, true);
        }

        // Optional custom user title text (if user types text in intro panel!)
        const userTxt = String(ov.intro_center_text || ov.intro_top_text || '').trim();
        if (userTxt) {
            const txtA = masterA * easeOutCubic(clamp01(p / 0.28)) * clamp01(1 - Math.max(0, (p - 0.76) / 0.24));
            if (txtA > 0.02) {
                ctx.save();
                ctx.globalAlpha = txtA;
                ctx.font = `800 ${Math.max(24, 68 * s).toFixed(1)}px "${ov.intro_center_font_family || 'Playfair Display'}", Georgia, serif`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.lineWidth = Math.max(3, 8 * s);
                ctx.strokeStyle = 'rgba(0,0,0,0.68)';
                ctx.fillStyle = '#FFFBEB';
                ctx.strokeText(userTxt, cx, cy);
                ctx.fillText(userTxt, cx, cy);
                ctx.restore();
            }
        }

        ctx.restore();
        return true;
    }

    // ═══════════════════════════════════════════════════════════════════════
    // B. 15 款圣诞精致装饰边框 & 挂灯 (XMAS_VIRAL_DECOR_STYLES · 护脸不遮字幕)
    // ═══════════════════════════════════════════════════════════════════════
    const RAW_XMAS_VIRAL_DECORS = [
        // 1-5: 圣诞门帘与窗景框
        ['xmas_viral_decor_01_top_fairy_drape', '💡 顶部多层圣诞暖灯串垂帘 (不挡中区)', 'animated_border', '#FDE047', '#DC2626'],
        ['xmas_viral_decor_02_frosted_cabin_arch', '🪟 木屋结霜拱窗+四角暖灯边框', 'static_border', '#E0F2FE', '#FDE047'],
        ['xmas_viral_decor_03_gothic_stained_arch', '⛪ 哥特玫瑰彩绘花窗金拱边框', 'static_border', '#F59E0B', '#DC2626'],
        ['xmas_viral_decor_04_holly_pine_lights', '🌿 冬青红浆果+暖光松枝四边花环框', 'animated_border', '#15803D', '#FDE047'],
        ['xmas_viral_decor_05_champagne_bead_sides', '✨ 香槟金流苏珠帘两侧垂坠框', 'animated_border', '#FDE68A', '#FFFBEB'],

        // 6-10: 复古画框与极简框
        ['xmas_viral_decor_06_royal_velvet_baroque', '👑 皇家红绒巴洛克金箔圆角画框', 'static_border', '#991B1B', '#FACC15'],
        ['xmas_viral_decor_07_tartan_bow_corners', '🎀 圣诞红白格纹丝带蝴蝶结角框', 'static_border', '#DC2626', '#166534'],
        ['xmas_viral_decor_08_kraft_postmark_frame', '📮 复古牛皮纸圣诞邮戳齿孔边框', 'static_border', '#D97706', '#B91C1C'],
        ['xmas_viral_decor_09_crescent_star_gold', '🌙 平安夜星辰月牙鎏金极细边框', 'static_border', '#FDE047', '#FFFBEB'],
        ['xmas_viral_decor_10_nordic_lace_snow', '❄️ 北欧白蕾丝雪花冰晶四角框', 'static_border', '#F8FAFC', '#BAE6FD'],

        // 11-15: 动态圣诞氛围光影
        ['xmas_viral_decor_11_tree_bokeh_halo', '🌟 四周圣诞树暖金散景呼吸光环', 'animated_border', '#FDE047', '#F59E0B'],
        ['xmas_viral_decor_12_swinging_bells_top', '🔔 顶部摇曳圣诞金铃与星坠挂饰', 'animated_border', '#F59E0B', '#DC2626'],
        ['xmas_viral_decor_13_crimson_gold_chase', '💫 四边缓呼吸红金流光彩灯带', 'animated_border', '#DC2626', '#FDE047'],
        ['xmas_viral_decor_14_hearth_ember_glow', '🔥 炉火底部微暖余烬红金光边', 'animated_border', '#EA580C', '#FDE047'],
        ['xmas_viral_decor_15_heaven_top_feathers', '🪽 顶部圣光倾泻+边缘飘落金羽', 'animated_border', '#FFFBEB', '#F59E0B'],
    ];

    const XMAS_VIRAL_DECOR_STYLES = {};
    for (const [id, name, kind, c1, c2] of RAW_XMAS_VIRAL_DECORS) {
        XMAS_VIRAL_DECOR_STYLES[id] = {
            name,
            category: 'xmas',
            decor_kind: kind,
            color1: c1,
            color2: c2,
            glow_stars: false,
            snowflakes: false,
            corner_ornaments: false,
            edge_garland: true,
            floating_particles: false,
            layout: 'full_border',
            center_clear: 78,
            isXmasViralDecor: true,
        };
    }

    function drawXmasViralDecorStyle(ctx, styleId, params = {}) {
        const x = Number(params.x) || 0;
        const y = Number(params.y) || 0;
        const w = Math.max(40, Number(params.w) || 1080);
        const h = Math.max(40, Number(params.h) || 1920);
        const t = Number(params.t) || 0;
        const s = Math.max(0.12, Number(params.sizeMul) || (Math.min(w, h) / 1080));
        const c1 = params.color1 || XMAS_VIRAL_DECOR_STYLES[styleId]?.color1 || '#FDE047';
        const c2 = params.color2 || XMAS_VIRAL_DECOR_STYLES[styleId]?.color2 || '#DC2626';
        const pad = 28 * s;

        ctx.save();
        if (styleId === 'xmas_viral_decor_01_top_fairy_drape') {
            // Layered scalloped top warm fairy-light drapery (pure top canopy, never touches center!)
            const swags = 4;
            const swW = w / swags;
            for (let layer = 0; layer < 2; layer++) {
                const sagBase = (layer === 0 ? 110 : 185) * s;
                ctx.strokeStyle = layer === 0 ? 'rgba(254, 240, 138, 0.78)' : 'rgba(253, 224, 71, 0.55)';
                ctx.lineWidth = Math.max(1.2, 2.4 * s);
                for (let i = 0; i < swags; i++) {
                    const x0 = x + i * swW, x1 = x0 + swW;
                    ctx.beginPath();
                    ctx.moveTo(x0, y + 6 * s);
                    ctx.quadraticCurveTo(x0 + swW * 0.5, y + sagBase, x1, y + 6 * s);
                    ctx.stroke();
                    for (let b = 1; b <= 5; b++) {
                        const u = b / 6;
                        const bx = lerp(x0, x1, u);
                        const by = y + 6 * s + 4 * u * (1 - u) * (sagBase - 6 * s);
                        const drop = (layer === 1 && b % 2 === 1) ? 46 * s : 14 * s;
                        const tw = 0.62 + 0.38 * Math.sin(t * 3.8 + i * 2.1 + b * 1.4 + layer);
                        if (drop > 20 * s) {
                            ctx.strokeStyle = 'rgba(254,243,199,0.5)';
                            ctx.beginPath();
                            ctx.moveTo(bx, by);
                            ctx.lineTo(bx, by + drop);
                            ctx.stroke();
                        }
                        drawBulbGlow(ctx, bx, by + drop, (layer === 1 ? 24 : 18) * s * tw, 0.95, true);
                        if (layer === 1 && b === 3) drawStar4(ctx, bx, by + drop, 16 * s * tw, '#FFFBEB', 0.9, t * 0.4 + i);
                    }
                }
            }
        } else if (styleId === 'xmas_viral_decor_02_frosted_cabin_arch') {
            // Frosted wooden cabin arched window border with corner warm lanterns
            ctx.strokeStyle = '#78350F';
            ctx.lineWidth = Math.max(3, 22 * s);
            drawRoundRect(ctx, x + 12 * s, y + 12 * s, w - 24 * s, h - 24 * s, 44 * s);
            ctx.stroke();
            ctx.strokeStyle = 'rgba(224, 242, 254, 0.72)';
            ctx.lineWidth = Math.max(2, 10 * s);
            drawRoundRect(ctx, x + 26 * s, y + 26 * s, w - 52 * s, h - 52 * s, 36 * s);
            ctx.stroke();
            for (const [cx0, cy0] of [[x + 56 * s, y + 56 * s], [x + w - 56 * s, y + 56 * s], [x + 56 * s, y + h - 56 * s], [x + w - 56 * s, y + h - 56 * s]]) {
                drawSnowflake(ctx, cx0, cy0, 32 * s, '#E0F2FE', 0.85, 0.3);
                drawBulbGlow(ctx, cx0, cy0, 36 * s, 0.72, true);
            }
        } else if (styleId === 'xmas_viral_decor_03_gothic_stained_arch') {
            // Gothic stained-glass gold pointed arch rim framing edges cleanly
            const m = 24 * s;
            ctx.strokeStyle = '#D97706';
            ctx.lineWidth = Math.max(3, 14 * s);
            ctx.beginPath();
            ctx.moveTo(x + m, y + h - m);
            ctx.lineTo(x + m, y + h * 0.22);
            ctx.quadraticCurveTo(x + m, y + m * 1.4, x + w * 0.5, y + m);
            ctx.quadraticCurveTo(x + w - m, y + m * 1.4, x + w - m, y + h * 0.22);
            ctx.lineTo(x + w - m, y + h - m);
            ctx.closePath();
            ctx.stroke();
            // Jewel accents along top arch
            const jewelCols = ['#DC2626', '#2563EB', '#FACC15', '#10B981'];
            for (let i = 0; i < 9; i++) {
                const u = (i + 1) / 10;
                const ax = lerp(x + m * 2.2, x + w - m * 2.2, u);
                const ay = y + m * 1.3 + Math.pow((u - 0.5) * 2, 2) * (h * 0.14);
                ctx.fillStyle = jewelCols[i % jewelCols.length];
                ctx.beginPath();
                ctx.arc(ax, ay, 11 * s, 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = '#FEF08A';
                ctx.lineWidth = Math.max(1, 2 * s);
                ctx.stroke();
            }
        } else if (styleId === 'xmas_viral_decor_04_holly_pine_lights') {
            // Four-sided evergreen pine & holly wreath perimeter with twinkling warm lights
            ctx.strokeStyle = '#14532D';
            ctx.lineWidth = Math.max(3, 16 * s);
            drawRoundRect(ctx, x + 22 * s, y + 22 * s, w - 44 * s, h - 44 * s, 28 * s);
            ctx.stroke();
            const perimN = 28;
            for (let i = 0; i < perimN; i++) {
                const side = Math.floor((i / perimN) * 4);
                const u = ((i / perimN) * 4) % 1;
                let px = x + 24 * s, py = y + 24 * s;
                if (side === 0) { px = lerp(x + 36 * s, x + w - 36 * s, u); py = y + 24 * s; }
                else if (side === 1) { px = x + w - 24 * s; py = lerp(y + 36 * s, y + h - 36 * s, u); }
                else if (side === 2) { px = lerp(x + w - 36 * s, x + 36 * s, u); py = y + h - 24 * s; }
                else { px = x + 24 * s; py = lerp(y + h - 36 * s, y + 36 * s, u); }
                const tw = 0.6 + 0.4 * Math.sin(t * 3.6 + i * 1.5);
                drawBulbGlow(ctx, px, py, 20 * s * tw, 0.9, true);
            }
            drawHollyCluster(ctx, x + 46 * s, y + 46 * s, 1.05 * s, 0.35);
            drawHollyCluster(ctx, x + w - 46 * s, y + 46 * s, 1.05 * s, Math.PI - 0.35);
            drawHollyCluster(ctx, x + 46 * s, y + h - 46 * s, 1.0 * s, -0.45);
            drawHollyCluster(ctx, x + w - 46 * s, y + h - 46 * s, 1.0 * s, Math.PI + 0.45);
        } else if (styleId === 'xmas_viral_decor_05_champagne_bead_sides') {
            // Left & right cascading champagne-gold pearl bead & fairy-light side curtains (center 75% 100% open!)
            for (const side of [-1, 1]) {
                for (let st = 0; st < 4; st++) {
                    const sx = side < 0 ? x + (24 + st * 28) * s : x + w - (24 + st * 28) * s;
                    const len = h * (0.86 - st * 0.14);
                    const sway = Math.sin(t * 1.8 + st + (side > 0 ? 2 : 0)) * 10 * s;
                    ctx.strokeStyle = 'rgba(254, 243, 199, 0.48)';
                    ctx.lineWidth = Math.max(1, 1.8 * s);
                    ctx.beginPath();
                    ctx.moveTo(sx, y);
                    ctx.quadraticCurveTo(sx + sway * 0.5, y + len * 0.5, sx + sway, y + len);
                    ctx.stroke();
                    for (let b = 1; b <= 7; b++) {
                        const u = b / 7;
                        const bx = sx + sway * u * u;
                        const by = y + len * u;
                        const tw = 0.58 + 0.42 * Math.sin(t * 3.6 + st * 2 + b * 1.3);
                        drawBulbGlow(ctx, bx, by, (b === 7 ? 20 : 12) * s * tw, 0.9, true);
                        if (b === 7) drawStar4(ctx, bx, by, 14 * s, '#FFFBEB', 0.92, t * 0.5 + st);
                    }
                }
            }
        } else if (styleId === 'xmas_viral_decor_06_royal_velvet_baroque') {
            // Royal crimson velvet mat edge + double Baroque gold foil rounded frame
            ctx.strokeStyle = c1;
            ctx.lineWidth = Math.max(4, 28 * s);
            drawRoundRect(ctx, x + 14 * s, y + 14 * s, w - 28 * s, h - 28 * s, 42 * s);
            ctx.stroke();
            ctx.strokeStyle = c2;
            ctx.lineWidth = Math.max(2, 5.5 * s);
            drawRoundRect(ctx, x + 30 * s, y + 30 * s, w - 60 * s, h - 60 * s, 32 * s);
            ctx.stroke();
            ctx.strokeStyle = 'rgba(253, 224, 71, 0.55)';
            ctx.lineWidth = Math.max(1, 2.2 * s);
            drawRoundRect(ctx, x + 42 * s, y + 42 * s, w - 84 * s, h - 84 * s, 26 * s);
            ctx.stroke();
            for (const [cx0, cy0] of [[x + 56 * s, y + 56 * s], [x + w - 56 * s, y + 56 * s], [x + 56 * s, y + h - 56 * s], [x + w - 56 * s, y + h - 56 * s]]) {
                drawStar4(ctx, cx0, cy0, 22 * s, '#FDE047', 0.95, 0);
            }
        } else if (styleId === 'xmas_viral_decor_07_tartan_bow_corners') {
            // Festive red-green-gold tartan plaid ribbon border with sculpted top-center velvet bow
            ctx.strokeStyle = '#991B1B';
            ctx.lineWidth = Math.max(4, 24 * s);
            drawRoundRect(ctx, x + 16 * s, y + 16 * s, w - 32 * s, h - 32 * s, 24 * s);
            ctx.stroke();
            ctx.strokeStyle = '#166534';
            ctx.setLineDash([28 * s, 24 * s]);
            ctx.lineWidth = Math.max(2, 10 * s);
            drawRoundRect(ctx, x + 16 * s, y + 16 * s, w - 32 * s, h - 32 * s, 24 * s);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.strokeStyle = '#FACC15';
            ctx.lineWidth = Math.max(1.2, 2.6 * s);
            drawRoundRect(ctx, x + 30 * s, y + 30 * s, w - 60 * s, h - 60 * s, 18 * s);
            ctx.stroke();
            // Top center crimson velvet bow
            const bx = x + w * 0.5, by = y + 36 * s;
            ctx.fillStyle = '#DC2626';
            ctx.beginPath();
            ctx.ellipse(bx - 42 * s, by, 44 * s, 22 * s, -0.25, 0, Math.PI * 2);
            ctx.ellipse(bx + 42 * s, by, 44 * s, 22 * s, 0.25, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#FACC15';
            ctx.beginPath();
            ctx.arc(bx, by, 14 * s, 0, Math.PI * 2);
            ctx.fill();
        } else if (styleId === 'xmas_viral_decor_08_kraft_postmark_frame') {
            // Vintage perforated Christmas Airmail postage stamp border
            const m = 22 * s;
            ctx.strokeStyle = '#F5E6C8';
            ctx.lineWidth = Math.max(3, 18 * s);
            ctx.strokeRect(x + m, y + m, w - m * 2, h - m * 2);
            // Red & green dashed airmail trim
            ctx.lineWidth = Math.max(2, 6 * s);
            ctx.strokeStyle = '#B91C1C';
            ctx.setLineDash([22 * s, 22 * s]);
            ctx.strokeRect(x + m, y + m, w - m * 2, h - m * 2);
            ctx.lineDashOffset = 22 * s;
            ctx.strokeStyle = '#15803D';
            ctx.strokeRect(x + m, y + m, w - m * 2, h - m * 2);
            ctx.setLineDash([]);
            ctx.lineDashOffset = 0;
            // Subtle round postmark stamp top-right corner
            ctx.strokeStyle = 'rgba(185, 28, 28, 0.72)';
            ctx.lineWidth = Math.max(1.5, 3 * s);
            ctx.beginPath();
            ctx.arc(x + w - 78 * s, y + 78 * s, 36 * s, 0, Math.PI * 2);
            ctx.stroke();
            drawStar4(ctx, x + w - 78 * s, y + 78 * s, 16 * s, '#B91C1C', 0.8, 0);
        } else if (styleId === 'xmas_viral_decor_09_crescent_star_gold') {
            // Minimalist Holy Night fine gold foil double hairline with crescent moon & hanging stars
            ctx.strokeStyle = '#FDE047';
            ctx.lineWidth = Math.max(1.5, 3.2 * s);
            drawRoundRect(ctx, x + pad, y + pad, w - pad * 2, h - pad * 2, 26 * s);
            ctx.stroke();
            ctx.strokeStyle = 'rgba(255, 251, 235, 0.45)';
            ctx.lineWidth = Math.max(1, 1.5 * s);
            drawRoundRect(ctx, x + pad + 11 * s, y + pad + 11 * s, w - (pad + 11 * s) * 2, h - (pad + 11 * s) * 2, 20 * s);
            ctx.stroke();
            // Hanging minimalist stars along top bar
            for (const [fx, dl] of [[0.18, 72], [0.5, 52], [0.82, 72]]) {
                const sx = x + w * fx;
                ctx.strokeStyle = 'rgba(253,224,71,0.65)';
                ctx.lineWidth = Math.max(1, 1.8 * s);
                ctx.beginPath();
                ctx.moveTo(sx, y + pad);
                ctx.lineTo(sx, y + pad + dl * s);
                ctx.stroke();
                drawStar4(ctx, sx, y + pad + dl * s, (fx === 0.5 ? 24 : 16) * s, '#FFFBEB', 0.95, 0);
            }
        } else if (styleId === 'xmas_viral_decor_10_nordic_lace_snow') {
            // Nordic crisp white lace scalloped border with crystalline corner snowflakes
            ctx.strokeStyle = 'rgba(248, 250, 252, 0.85)';
            ctx.lineWidth = Math.max(1.5, 4 * s);
            ctx.setLineDash([6 * s, 8 * s]);
            drawRoundRect(ctx, x + pad, y + pad, w - pad * 2, h - pad * 2, 30 * s);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.strokeStyle = 'rgba(186, 230, 253, 0.65)';
            ctx.lineWidth = Math.max(1, 2 * s);
            drawRoundRect(ctx, x + pad + 12 * s, y + pad + 12 * s, w - (pad + 12 * s) * 2, h - (pad + 12 * s) * 2, 24 * s);
            ctx.stroke();
            for (const [cx0, cy0] of [[x + 62 * s, y + 62 * s], [x + w - 62 * s, y + 62 * s], [x + 62 * s, y + h - 62 * s], [x + w - 62 * s, y + h - 62 * s]]) {
                drawSnowflake(ctx, cx0, cy0, 38 * s, '#FFFFFF', 0.92, 0.2);
            }
        } else if (styleId === 'xmas_viral_decor_11_tree_bokeh_halo') {
            // Perimeter warm Christmas tree bokeh breathing lights (zero center obstruction!)
            const count = 26;
            for (let i = 0; i < count; i++) {
                const u = i / count;
                let bx, by;
                if (u < 0.25) { bx = lerp(x + 40 * s, x + w - 40 * s, u * 4); by = y + (38 + (i % 3) * 24) * s; }
                else if (u < 0.5) { bx = x + w - (38 + (i % 3) * 24) * s; by = lerp(y + 40 * s, y + h - 40 * s, (u - 0.25) * 4); }
                else if (u < 0.75) { bx = lerp(x + w - 40 * s, x + 40 * s, (u - 0.5) * 4); by = y + h - (38 + (i % 3) * 24) * s; }
                else { bx = x + (38 + (i % 3) * 24) * s; by = lerp(y + h - 40 * s, y + 40 * s, (u - 0.75) * 4); }
                const pulse = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 2.4 + i * 1.7));
                drawBulbGlow(ctx, bx, by, (38 + (i % 4) * 18) * s * pulse, 0.65 * pulse, true);
            }
        } else if (styleId === 'xmas_viral_decor_12_swinging_bells_top') {
            // Top swaying Christmas golden bells & hanging star pendants
            const slots = [0.14, 0.32, 0.50, 0.68, 0.86];
            for (let i = 0; i < slots.length; i++) {
                const bx = x + w * slots[i];
                const drop = (i % 2 === 0 ? 112 : 76) * s;
                const sway = Math.sin(t * 2.2 + i * 1.1) * 12 * s;
                const px = bx + sway, py = y + drop;
                ctx.strokeStyle = 'rgba(253, 224, 71, 0.78)';
                ctx.lineWidth = Math.max(1.2, 2.4 * s);
                ctx.beginPath();
                ctx.moveTo(bx, y);
                ctx.lineTo(px, py);
                ctx.stroke();
                if (i % 2 === 0) {
                    ctx.fillStyle = '#F59E0B';
                    ctx.beginPath();
                    ctx.moveTo(px - 10 * s, py - 6 * s);
                    ctx.quadraticCurveTo(px - 28 * s, py + 22 * s, px - 30 * s, py + 40 * s);
                    ctx.lineTo(px + 30 * s, py + 40 * s);
                    ctx.quadraticCurveTo(px + 28 * s, py + 22 * s, px + 10 * s, py - 6 * s);
                    ctx.closePath();
                    ctx.fill();
                    drawBulbGlow(ctx, px, py + 44 * s, 22 * s, 0.88, true);
                } else {
                    drawBulbGlow(ctx, px, py, 26 * s, 0.88, true);
                    drawStar4(ctx, px, py, 20 * s, '#FFFBEB', 0.95, t * 0.6 + i);
                }
            }
        } else if (styleId === 'xmas_viral_decor_13_crimson_gold_chase') {
            // Smooth breathing crimson & gold light-strip perimeter
            const m = 22 * s;
            const pulse = 0.65 + 0.35 * Math.sin(t * 2.6);
            ctx.strokeStyle = c1;
            ctx.lineWidth = Math.max(2.5, 8 * s);
            ctx.globalAlpha = 0.85 * pulse;
            drawRoundRect(ctx, x + m, y + m, w - m * 2, h - m * 2, 30 * s);
            ctx.stroke();
            ctx.globalAlpha = 1;
            const n = 32;
            for (let i = 0; i < n; i++) {
                const u = i / n;
                let px, py;
                if (u < 0.25) { px = lerp(x + m, x + w - m, u * 4); py = y + m; }
                else if (u < 0.5) { px = x + w - m; py = lerp(y + m, y + h - m, (u - 0.25) * 4); }
                else if (u < 0.75) { px = lerp(x + w - m, x + m, (u - 0.5) * 4); py = y + h - m; }
                else { px = x + m; py = lerp(y + h - m, y + m, (u - 0.75) * 4); }
                const wave = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 4 - i * 0.55));
                drawBulbGlow(ctx, px, py, 20 * s * wave, wave, true);
            }
        } else if (styleId === 'xmas_viral_decor_14_hearth_ember_glow') {
            // Cozy warm amber fireplace hearth glow along bottom edge + subtle rising golden embers
            const flick = 0.82 + 0.18 * Math.sin(t * 7.5);
            if (typeof ctx.createLinearGradient === 'function') {
                const g = ctx.createLinearGradient(0, y + h, 0, y + h - 280 * s);
                g.addColorStop(0, `rgba(234, 88, 12, ${(0.52 * flick).toFixed(3)})`);
                g.addColorStop(0.5, `rgba(251, 146, 60, ${(0.20 * flick).toFixed(3)})`);
                g.addColorStop(1, 'rgba(251, 146, 60, 0)');
                ctx.fillStyle = g;
                ctx.fillRect(x, y + h - 280 * s, w, 280 * s);
            }
            for (let i = 0; i < 18; i++) {
                const ex = x + hash1(i * 6.7) * w;
                const progress = ((t * 0.28 + hash1(i * 11.1)) % 1);
                const ey = y + h - progress * 240 * s;
                const ea = Math.sin(progress * Math.PI) * 0.85;
                drawBulbGlow(ctx, ex + Math.sin(t * 3 + i) * 14 * s, ey, (10 + (i % 3) * 5) * s, ea, true);
            }
        } else if (styleId === 'xmas_viral_decor_15_heaven_top_feathers') {
            // Soft divine golden top halo + drifting angel feathers strictly along left/right margins
            if (typeof ctx.createRadialGradient === 'function') {
                const g = ctx.createRadialGradient(x + w * 0.5, y, 0, x + w * 0.5, y, w * 0.65);
                g.addColorStop(0, 'rgba(255, 253, 240, 0.52)');
                g.addColorStop(0.5, 'rgba(253, 224, 71, 0.20)');
                g.addColorStop(1, 'rgba(245, 158, 11, 0)');
                ctx.fillStyle = g;
                ctx.fillRect(x, y, w, h * 0.35);
            }
            for (let i = 0; i < 12; i++) {
                const isLeft = i % 2 === 0;
                const fx = isLeft ? x + (42 + hash1(i * 5.3) * 84) * s : x + w - (42 + hash1(i * 5.3) * 84) * s;
                const fy = y + (((t * 48 + hash1(i * 13.7) * h) % h));
                const rot = Math.sin(t * 1.8 + i) * 0.45 + (isLeft ? 0.35 : -0.35);
                ctx.save();
                ctx.translate(fx + Math.sin(t * 1.4 + i) * 18 * s, fy);
                ctx.rotate(rot);
                ctx.globalAlpha = 0.72;
                ctx.fillStyle = '#FFFBEB';
                ctx.beginPath();
                ctx.ellipse(0, 0, 26 * s, 9 * s, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
            }
        }
        ctx.restore();
        return true;
    }

    return {
        RAW_XMAS_VIRAL_INTROS,
        RAW_XMAS_VIRAL_DECORS,
        XMAS_VIRAL_INTRO_PRESETS,
        XMAS_VIRAL_INTRO_META,
        XMAS_VIRAL_DECOR_STYLES,
        drawXmasViralIntroOverlay,
        drawXmasViralDecorStyle,
    };
});
