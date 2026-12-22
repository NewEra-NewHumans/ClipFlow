// 20 Bespoke Canva-Grade Full-Screen Christmas Borders (Center-Clear / Face-Guard)
// Shared between live preview, ReelsDecorPanel, isolated WYSIWYG export, and Node tests.
(function () {
    'use strict';

    const CANVA_XMAS_BORDER_STYLES = {
        xmas_canva_pine_redbow_arch: {
            name: '🎀 Canva松枝浆果大红蝴蝶结拱门框',
            category: 'xmas',
            decor_kind: 'static_border',
            color1: '#DC2626',
            color2: '#15803D',
            glow_stars: false,
            snowflakes: false,
            floating_particles: false,
            corner_ornaments: false,
            edge_garland: true,
            layout: 'full_border',
            center_clear: 76,
        },
        xmas_canva_gold_starlight_filigree: {
            name: '✨ Canva香槟鎏金星辰巴洛克细框',
            category: 'xmas',
            decor_kind: 'static_border',
            color1: '#FACC15',
            color2: '#FFFBEB',
            glow_stars: false,
            snowflakes: false,
            floating_particles: false,
            corner_ornaments: false,
            edge_garland: true,
            layout: 'full_border',
            center_clear: 80,
        },
        xmas_canva_gingerbread_icing_scallop: {
            name: '🍪 Canva姜饼屋白糖霜波浪裱花框',
            category: 'xmas',
            decor_kind: 'static_border',
            color1: '#B45309',
            color2: '#FFFFFF',
            glow_stars: false,
            snowflakes: false,
            floating_particles: false,
            corner_ornaments: false,
            edge_garland: true,
            layout: 'full_border',
            center_clear: 76,
        },
        xmas_canva_nordic_knit_sweater: {
            name: '🧶 Canva北欧红白费尔岛毛衣提花框',
            category: 'xmas',
            decor_kind: 'static_border',
            color1: '#B91C1C',
            color2: '#FFFDF7',
            glow_stars: false,
            snowflakes: false,
            floating_particles: false,
            corner_ornaments: false,
            edge_garland: true,
            layout: 'top_bottom',
            center_clear: 74,
        },
        xmas_canva_poinsettia_velvet_corners: {
            name: '🌺 Canva圣诞一品红丝绒花簇四角框',
            category: 'xmas',
            decor_kind: 'static_border',
            color1: '#DC2626',
            color2: '#FACC15',
            glow_stars: false,
            snowflakes: false,
            floating_particles: false,
            corner_ornaments: false,
            edge_garland: true,
            layout: 'corners_only',
            center_clear: 78,
        },
        xmas_canva_icicle_crystal_curtain: {
            name: '🧊 Canva水晶冰凌垂帘+雪花蕾丝框',
            category: 'xmas',
            decor_kind: 'static_border',
            color1: '#7DD3FC',
            color2: '#FFFFFF',
            glow_stars: false,
            snowflakes: false,
            floating_particles: false,
            corner_ornaments: false,
            edge_garland: true,
            layout: 'full_border',
            center_clear: 76,
        },
        xmas_canva_peppermint_candy_frame: {
            name: '🍬 Canva薄荷拐杖糖斜纹彩带四边框',
            category: 'xmas',
            decor_kind: 'static_border',
            color1: '#EF4444',
            color2: '#FFFFFF',
            glow_stars: false,
            snowflakes: false,
            floating_particles: false,
            corner_ornaments: false,
            edge_garland: true,
            layout: 'full_border',
            center_clear: 78,
        },
        xmas_canva_gold_bell_garland_swags: {
            name: '🔔 Canva圣诞双铃金穗波浪花环框',
            category: 'xmas',
            decor_kind: 'static_border',
            color1: '#F59E0B',
            color2: '#15803D',
            glow_stars: false,
            snowflakes: false,
            floating_particles: false,
            corner_ornaments: false,
            edge_garland: true,
            layout: 'top_bottom',
            center_clear: 75,
        },
        xmas_canva_north_pole_stamp_border: {
            name: '📮 Canva北极特快红绿航空邮票齿孔框',
            category: 'xmas',
            decor_kind: 'static_border',
            color1: '#DC2626',
            color2: '#15803D',
            glow_stars: false,
            snowflakes: false,
            floating_particles: false,
            corner_ornaments: false,
            edge_garland: true,
            layout: 'full_border',
            center_clear: 78,
        },
        xmas_canva_polar_aurora_pines: {
            name: '🌌 Canva极光松林剪影+漫天星辰框',
            category: 'xmas',
            decor_kind: 'static_border',
            color1: '#34D399',
            color2: '#38BDF8',
            glow_stars: false,
            snowflakes: false,
            floating_particles: false,
            corner_ornaments: false,
            edge_garland: true,
            layout: 'top_bottom',
            center_clear: 74,
        },
        xmas_canva_stained_glass_nativity: {
            name: '⛪ Canva圣诞彩绘花窗哥特金拱框',
            category: 'xmas',
            decor_kind: 'static_border',
            color1: '#F59E0B',
            color2: '#E11D48',
            glow_stars: false,
            snowflakes: false,
            floating_particles: false,
            corner_ornaments: false,
            edge_garland: true,
            layout: 'full_border',
            center_clear: 76,
        },
        xmas_canva_watercolor_eucalyptus_gold: {
            name: '🌿 Canva水彩尤加利冬青金箔细框',
            category: 'xmas',
            decor_kind: 'static_border',
            color1: '#10B981',
            color2: '#FACC15',
            glow_stars: false,
            snowflakes: false,
            floating_particles: false,
            corner_ornaments: false,
            edge_garland: true,
            layout: 'full_border',
            center_clear: 80,
        },
        xmas_canva_retro_christmas_baubles: {
            name: '🔴 Canva美式复古圣诞彩球丝带垂坠框',
            category: 'xmas',
            decor_kind: 'static_border',
            color1: '#DC2626',
            color2: '#FDE047',
            glow_stars: false,
            snowflakes: false,
            floating_particles: false,
            corner_ornaments: false,
            edge_garland: true,
            layout: 'top_bottom',
            center_clear: 76,
        },
        xmas_canva_cozy_plaid_ribbon_mat: {
            name: '🧣 Canva复古红绿格纹相框+金钉角扣',
            category: 'xmas',
            decor_kind: 'static_border',
            color1: '#991B1B',
            color2: '#065F46',
            glow_stars: false,
            snowflakes: false,
            floating_particles: false,
            corner_ornaments: false,
            edge_garland: true,
            layout: 'full_border',
            center_clear: 78,
        },
        xmas_canva_snowflake_lace_doily: {
            name: '❄️ Canva剪纸雪花蕾丝镂空角花框',
            category: 'xmas',
            decor_kind: 'static_border',
            color1: '#FFFFFF',
            color2: '#BAE6FD',
            glow_stars: false,
            snowflakes: false,
            floating_particles: false,
            corner_ornaments: false,
            edge_garland: true,
            layout: 'corners_only',
            center_clear: 78,
        },
        xmas_canva_mistletoe_champagne_glow: {
            name: '🥂 Canva槲寄生珍珠丝带香槟暖光框',
            category: 'xmas',
            decor_kind: 'static_border',
            color1: '#FDE68A',
            color2: '#16A34A',
            glow_stars: false,
            snowflakes: false,
            floating_particles: false,
            corner_ornaments: false,
            edge_garland: true,
            layout: 'full_border',
            center_clear: 78,
        },
        xmas_canva_kraft_gift_wrap_twine: {
            name: '🎁 Canva手账牛皮纸红白麻绳礼盒框',
            category: 'xmas',
            decor_kind: 'static_border',
            color1: '#D6B07E',
            color2: '#DC2626',
            glow_stars: false,
            snowflakes: false,
            floating_particles: false,
            corner_ornaments: false,
            edge_garland: true,
            layout: 'full_border',
            center_clear: 78,
        },
        xmas_canva_angel_choir_gold_wreath: {
            name: '👼 Canva圣洁金色橄榄松枝荣耀花环框',
            category: 'xmas',
            decor_kind: 'static_border',
            color1: '#FACC15',
            color2: '#FFFBEB',
            glow_stars: false,
            snowflakes: false,
            floating_particles: false,
            corner_ornaments: false,
            edge_garland: true,
            layout: 'full_border',
            center_clear: 76,
        },
        xmas_canva_chalkboard_doodle_merry: {
            name: '✏️ Canva黑板粉笔手绘圣诞涂鸦花边框',
            category: 'xmas',
            decor_kind: 'static_border',
            color1: '#FFFFFF',
            color2: '#FDE047',
            glow_stars: false,
            snowflakes: false,
            floating_particles: false,
            corner_ornaments: false,
            edge_garland: true,
            layout: 'full_border',
            center_clear: 78,
        },
        xmas_canva_velvet_stage_curtain_lights: {
            name: '🎭 Canva圣诞红丝绒剧场帷幕+暖灯串框',
            category: 'xmas',
            decor_kind: 'static_border',
            color1: '#9F1239',
            color2: '#FDE047',
            glow_stars: false,
            snowflakes: false,
            floating_particles: false,
            corner_ornaments: false,
            edge_garland: true,
            layout: 'top_bottom',
            center_clear: 74,
        },
    };

    const CANVA_XMAS_BORDER_ID_SET = new Set(Object.keys(CANVA_XMAS_BORDER_STYLES));

    // ── Vector Drawing Primitives ──
    function _alpha(hex, a) {
        const s = (typeof hex === 'string' && hex.startsWith('#') && hex.length >= 7) ? hex : '#FACC15';
        const r = parseInt(s.slice(1, 3), 16) || 0;
        const g = parseInt(s.slice(3, 5), 16) || 0;
        const b = parseInt(s.slice(5, 7), 16) || 0;
        return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
    }

    function _rrect(ctx, x, y, w, h, r) {
        const rr = Math.max(0, Math.min(r, w / 2, h / 2));
        ctx.beginPath();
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

    function _star4(ctx, cx, cy, r, fill, alpha = 1) {
        ctx.save();
        ctx.globalAlpha *= alpha;
        ctx.fillStyle = fill;
        const ir = r * 0.24;
        ctx.beginPath();
        ctx.moveTo(cx, cy - r);
        ctx.quadraticCurveTo(cx + ir * 0.4, cy - ir * 0.4, cx + r, cy);
        ctx.quadraticCurveTo(cx + ir * 0.4, cy + ir * 0.4, cx, cy + r);
        ctx.quadraticCurveTo(cx - ir * 0.4, cy + ir * 0.4, cx - r, cy);
        ctx.quadraticCurveTo(cx - ir * 0.4, cy - ir * 0.4, cx, cy - r);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
    }

    function _star5(ctx, cx, cy, r1, r2, fill, stroke = null, lw = 2) {
        ctx.beginPath();
        for (let i = 0; i < 10; i++) {
            const a = -Math.PI / 2 + (i * Math.PI) / 5;
            const r = i % 2 === 0 ? r1 : r2;
            const px = cx + Math.cos(a) * r;
            const py = cy + Math.sin(a) * r;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
        }
        ctx.closePath();
        if (fill) { ctx.fillStyle = fill; ctx.fill(); }
        if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
    }

    function _snowflake(ctx, cx, cy, r, stroke, lw = 2.4) {
        ctx.save();
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lw;
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
            const a = (i * Math.PI) / 3;
            const c = Math.cos(a), s = Math.sin(a);
            ctx.moveTo(cx, cy);
            ctx.lineTo(cx + c * r, cy + s * r);
            for (const f of [0.5, 0.78]) {
                const bx = cx + c * r * f, by = cy + s * r * f;
                const br = r * (f < 0.65 ? 0.30 : 0.19);
                ctx.moveTo(bx + Math.cos(a + 0.95) * br, by + Math.sin(a + 0.95) * br);
                ctx.lineTo(bx, by);
                ctx.lineTo(bx + Math.cos(a - 0.95) * br, by + Math.sin(a - 0.95) * br);
            }
        }
        ctx.stroke();
        ctx.restore();
    }

    function _holly(ctx, cx, cy, s, rotRad = 0, berryCol = '#DC2626', leafCol = '#15803D') {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rotRad);
        ctx.scale(s, s);
        for (const dir of [-1, 1]) {
            ctx.fillStyle = dir < 0 ? leafCol : '#16A34A';
            ctx.strokeStyle = '#052E16';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.bezierCurveTo(dir * 14, -18, dir * 36, -16, dir * 42, -2);
            ctx.bezierCurveTo(dir * 32, 2, dir * 30, 12, dir * 18, 12);
            ctx.bezierCurveTo(dir * 10, 12, dir * 4, 6, 0, 0);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        }
        for (const [bx, by, br] of [[-7, 4, 6.5], [7, 4, 6.5], [0, -4, 7.2]]) {
            ctx.fillStyle = berryCol;
            ctx.strokeStyle = '#7F1D1D';
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.arc(bx, by, br, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = 'rgba(255,255,255,0.65)';
            ctx.beginPath();
            ctx.arc(bx - br * 0.3, by - br * 0.3, br * 0.28, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    }

    function _pineSprig(ctx, x1, y1, x2, y2, s, col1 = '#14532D', col2 = '#22C55E') {
        const dx = x2 - x1, dy = y2 - y1;
        const len = Math.hypot(dx, dy);
        if (len < 2) return;
        const ang = Math.atan2(dy, dx);
        const steps = Math.max(5, Math.floor(len / (9 * s)));
        ctx.save();
        ctx.lineCap = 'round';
        ctx.strokeStyle = '#5C3A21';
        ctx.lineWidth = 3 * s;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        for (let i = 1; i <= steps; i++) {
            const frac = i / steps;
            const px = x1 + dx * frac;
            const py = y1 + dy * frac;
            const nLen = (24 - frac * 10) * s;
            for (const side of [-1, 1]) {
                ctx.strokeStyle = (i + (side > 0 ? 1 : 0)) % 2 ? col2 : col1;
                ctx.lineWidth = 3.2 * s;
                const na = ang + side * 0.85;
                ctx.beginPath();
                ctx.moveTo(px, py);
                ctx.lineTo(px + Math.cos(na) * nLen, py + Math.sin(na) * nLen);
                ctx.stroke();
            }
        }
        ctx.restore();
    }

    function _ribbonBow(ctx, cx, cy, s, col = '#DC2626', dark = '#881337', gold = '#FDE047', sway = 0) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(s, s);
        ctx.lineJoin = 'round';
        for (const dir of [-1, 1]) {
            ctx.fillStyle = dark;
            ctx.strokeStyle = gold;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(dir * 6, 4);
            ctx.bezierCurveTo(dir * 32, 30, dir * 56 + sway, 72, dir * 42 + sway, 108);
            ctx.lineTo(dir * 22 + sway, 92);
            ctx.bezierCurveTo(dir * 28, 60, dir * 14, 26, 0, 8);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = col;
            ctx.strokeStyle = gold;
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.bezierCurveTo(dir * 32, -34, dir * 82, -22, dir * 74, 12);
            ctx.bezierCurveTo(dir * 66, 36, dir * 24, 24, 0, 6);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        }
        _rrect(ctx, -14, -12, 28, 24, 8);
        ctx.fillStyle = col;
        ctx.fill();
        ctx.strokeStyle = gold;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
    }

    function _poinsettia(ctx, cx, cy, r, petalCol = '#DC2626', leafCol = '#15803D', goldCol = '#FDE047') {
        ctx.save();
        ctx.translate(cx, cy);
        for (let i = 0; i < 6; i++) {
            ctx.save();
            ctx.rotate((i * Math.PI) / 3 + Math.PI / 6);
            ctx.fillStyle = leafCol;
            ctx.strokeStyle = '#052E16';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.bezierCurveTo(-r * 0.28, -r * 0.34, -r * 0.30, -r * 0.78, 0, -r * 1.06);
            ctx.bezierCurveTo(r * 0.30, -r * 0.78, r * 0.28, -r * 0.34, 0, 0);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
        }
        for (let i = 0; i < 6; i++) {
            ctx.save();
            ctx.rotate((i * Math.PI) / 3);
            ctx.fillStyle = petalCol;
            ctx.strokeStyle = '#7F1D1D';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.bezierCurveTo(-r * 0.28, -r * 0.32, -r * 0.32, -r * 0.76, 0, -r * 0.96);
            ctx.bezierCurveTo(r * 0.32, -r * 0.76, r * 0.28, -r * 0.32, 0, 0);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
        }
        for (let i = 0; i < 6; i++) {
            ctx.save();
            ctx.rotate((i * Math.PI) / 3 + Math.PI / 6);
            ctx.fillStyle = '#EF4444';
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.bezierCurveTo(-r * 0.16, -r * 0.20, -r * 0.18, -r * 0.48, 0, -r * 0.62);
            ctx.bezierCurveTo(r * 0.18, -r * 0.48, r * 0.16, -r * 0.20, 0, 0);
            ctx.fill();
            ctx.restore();
        }
        for (const [dx, dy] of [[0, 0], [-0.11, -0.07], [0.11, -0.07], [-0.11, 0.08], [0.11, 0.08], [0, -0.12], [0, 0.12]]) {
            ctx.fillStyle = goldCol;
            ctx.beginPath();
            ctx.arc(dx * r, dy * r, Math.max(2.5, r * 0.07), 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    }

    function _goldBell(ctx, cx, cy, s, rot = 0, gold = '#F59E0B') {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rot);
        ctx.scale(s, s);
        ctx.fillStyle = '#B45309';
        ctx.beginPath();
        ctx.arc(0, 34, 9, 0, Math.PI * 2);
        ctx.fill();
        const grad = ctx.createLinearGradient(-24, -18, 26, 26);
        grad.addColorStop(0, '#FEF08A');
        grad.addColorStop(0.5, gold);
        grad.addColorStop(1, '#92400E');
        ctx.fillStyle = grad;
        ctx.strokeStyle = '#78350F';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(0, -24);
        ctx.bezierCurveTo(20, -24, 24, 8, 34, 26);
        ctx.quadraticCurveTo(0, 36, -34, 26);
        ctx.bezierCurveTo(-24, 8, -20, -24, 0, -24);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
    }

    function drawCanvaXmasBorderStyle(ctx, styleId, env) {
        if (!ctx || !CANVA_XMAS_BORDER_ID_SET.has(styleId)) return false;
        const { x, y, w, h, t = 0, sizeMul = 1, color1, color2 } = env || {};
        const c1 = color1 || CANVA_XMAS_BORDER_STYLES[styleId].color1 || '#DC2626';
        const c2 = color2 || CANVA_XMAS_BORDER_STYLES[styleId].color2 || '#FACC15';
        const s = Math.max(0.45, Math.min(2.2, Number(sizeMul) || 1));

        ctx.save();
        switch (styleId) {
            case 'xmas_canva_pine_redbow_arch': {
                const pad = 26 * s;
                ctx.strokeStyle = _alpha('#FACC15', 0.85);
                ctx.lineWidth = 3 * s;
                _rrect(ctx, x + pad, y + pad, w - pad * 2, h - pad * 2, 26 * s);
                ctx.stroke();
                ctx.strokeStyle = _alpha('#FEF08A', 0.55);
                ctx.lineWidth = 1.5 * s;
                _rrect(ctx, x + pad + 10 * s, y + pad + 10 * s, w - (pad + 10 * s) * 2, h - (pad + 10 * s) * 2, 20 * s);
                ctx.stroke();
                // Lush spruce garland across top arch & descending sides
                const steps = 14;
                for (let i = 0; i <= steps; i++) {
                    const f = i / steps;
                    const px = x + pad + f * (w - pad * 2);
                    const sag = Math.sin(f * Math.PI) * 34 * s;
                    _pineSprig(ctx, px, y + pad + sag, px + (f < 0.5 ? -36 : 36) * s, y + pad + sag + 24 * s, s * 0.9, '#14532D', c2);
                    if (i % 2 === 1) {
                        ctx.fillStyle = i % 4 === 1 ? c1 : '#FACC15';
                        ctx.beginPath();
                        ctx.arc(px, y + pad + sag + 14 * s, 7 * s, 0, Math.PI * 2);
                        ctx.fill();
                    }
                }
                _pineSprig(ctx, x + pad, y + pad + 20 * s, x + pad + 18 * s, y + pad + 240 * s, s, '#14532D', c2);
                _pineSprig(ctx, x + w - pad, y + pad + 20 * s, x + w - pad - 18 * s, y + pad + 240 * s, s, '#14532D', c2);
                _holly(ctx, x + pad + 20 * s, y + h - pad - 20 * s, s * 1.05, -0.6, c1, c2);
                _holly(ctx, x + w - pad - 20 * s, y + h - pad - 20 * s, s * 1.05, 0.6, c1, c2);
                _ribbonBow(ctx, x + w * 0.5, y + pad + 44 * s, s * 1.35, c1, '#881337', '#FDE047', Math.sin(t * 2.2) * 5);
                break;
            }
            case 'xmas_canva_gold_starlight_filigree': {
                const pad = 28 * s;
                ctx.strokeStyle = c1;
                ctx.lineWidth = 3.5 * s;
                _rrect(ctx, x + pad, y + pad, w - pad * 2, h - pad * 2, 22 * s);
                ctx.stroke();
                ctx.strokeStyle = _alpha(c2, 0.8);
                ctx.lineWidth = 1.6 * s;
                _rrect(ctx, x + pad + 12 * s, y + pad + 12 * s, w - (pad + 12 * s) * 2, h - (pad + 12 * s) * 2, 16 * s);
                ctx.stroke();
                const corners = [
                    [x + pad + 12 * s, y + pad + 12 * s, 1, 1],
                    [x + w - pad - 12 * s, y + pad + 12 * s, -1, 1],
                    [x + pad + 12 * s, y + h - pad - 12 * s, 1, -1],
                    [x + w - pad - 12 * s, y + h - pad - 12 * s, -1, -1],
                ];
                for (const [cx, cy, sx, sy] of corners) {
                    ctx.strokeStyle = c1;
                    ctx.lineWidth = 3 * s;
                    ctx.beginPath();
                    ctx.moveTo(cx, cy + sy * 92 * s);
                    ctx.quadraticCurveTo(cx + sx * 12 * s, cy + sy * 12 * s, cx + sx * 92 * s, cy);
                    ctx.stroke();
                    _star4(ctx, cx + sx * 18 * s, cy + sy * 18 * s, 18 * s, c2, 0.95);
                }
                // Hanging celestial star charms from top bar
                const charms = [0.22, 0.35, 0.5, 0.65, 0.78];
                charms.forEach((f, idx) => {
                    const cx = x + w * f;
                    const drop = (idx === 2 ? 128 : (idx % 2 === 1 ? 84 : 58)) * s;
                    ctx.strokeStyle = _alpha(c1, 0.78);
                    ctx.lineWidth = 1.8 * s;
                    ctx.beginPath();
                    ctx.moveTo(cx, y + pad);
                    ctx.lineTo(cx, y + pad + drop);
                    ctx.stroke();
                    const tw = 0.8 + 0.2 * Math.sin(t * 3.4 + idx);
                    _star4(ctx, cx, y + pad + drop, (idx === 2 ? 24 : 15) * s, c2, tw);
                    _star5(ctx, cx, y + pad + drop, (idx === 2 ? 13 : 8) * s, (idx === 2 ? 5.5 : 3.5) * s, c1);
                });
                break;
            }
            case 'xmas_canva_gingerbread_icing_scallop': {
                const rim = 28 * s;
                ctx.fillStyle = _alpha(c1, 0.90);
                ctx.fillRect(x, y, w, rim);
                ctx.fillRect(x, y + h - rim, w, rim);
                ctx.fillRect(x, y, rim, h);
                ctx.fillRect(x + w - rim, y, rim, h);
                // Scalloped royal-icing lace loops along inner perimeter
                ctx.strokeStyle = c2;
                ctx.fillStyle = c2;
                ctx.lineWidth = 5 * s;
                const step = 36 * s;
                for (let px = x + rim; px <= x + w - rim; px += step) {
                    ctx.beginPath();
                    ctx.arc(px, y + rim, 15 * s, 0, Math.PI);
                    ctx.fill();
                    ctx.beginPath();
                    ctx.arc(px, y + h - rim, 15 * s, Math.PI, Math.PI * 2);
                    ctx.fill();
                }
                for (let py = y + rim; py <= y + h - rim; py += step) {
                    ctx.beginPath();
                    ctx.arc(x + rim, py, 14 * s, -Math.PI / 2, Math.PI / 2);
                    ctx.fill();
                    ctx.beginPath();
                    ctx.arc(x + w - rim, py, 14 * s, Math.PI / 2, Math.PI * 1.5);
                    ctx.fill();
                }
                // Gumdrops along top & bottom
                const gumColors = ['#EF4444', '#22C55E', '#FACC15', '#38BDF8'];
                for (let i = 0, px = x + 48 * s; px < x + w - 40 * s; px += 76 * s, i++) {
                    for (const py of [y + rim * 0.52, y + h - rim * 0.52]) {
                        ctx.fillStyle = gumColors[i % gumColors.length];
                        ctx.strokeStyle = '#FFFFFF';
                        ctx.lineWidth = 2.2 * s;
                        ctx.beginPath();
                        ctx.arc(px, py, 8 * s, 0, Math.PI * 2);
                        ctx.fill();
                        ctx.stroke();
                    }
                }
                break;
            }
            case 'xmas_canva_nordic_knit_sweater': {
                const bandH = 96 * s;
                for (const by of [y, y + h - bandH]) {
                    ctx.fillStyle = _alpha(c1, 0.92);
                    ctx.fillRect(x, by, w, bandH);
                    // Stitched white diamond Fair Isle band
                    ctx.strokeStyle = c2;
                    ctx.lineWidth = 3 * s;
                    ctx.setLineDash([8 * s, 6 * s]);
                    ctx.beginPath();
                    ctx.moveTo(x, by + 12 * s); ctx.lineTo(x + w, by + 12 * s);
                    ctx.moveTo(x, by + bandH - 12 * s); ctx.lineTo(x + w, by + bandH - 12 * s);
                    ctx.stroke();
                    ctx.setLineDash([]);
                    const cell = 64 * s;
                    for (let cx = x + cell * 0.5, idx = 0; cx < x + w; cx += cell, idx++) {
                        const midY = by + bandH * 0.5;
                        if (idx % 2 === 0) {
                            _snowflake(ctx, cx, midY, 20 * s, c2, 2.6 * s);
                        } else {
                            // Nordic stitched pine tree
                            ctx.fillStyle = '#15803D';
                            ctx.strokeStyle = c2;
                            ctx.lineWidth = 2 * s;
                            ctx.beginPath();
                            ctx.moveTo(cx, midY - 22 * s);
                            ctx.lineTo(cx - 18 * s, midY + 14 * s);
                            ctx.lineTo(cx + 18 * s, midY + 14 * s);
                            ctx.closePath();
                            ctx.fill();
                            ctx.stroke();
                            ctx.fillStyle = '#FACC15';
                            ctx.beginPath();
                            ctx.arc(cx, midY - 22 * s, 4 * s, 0, Math.PI * 2);
                            ctx.fill();
                        }
                    }
                }
                // Slim red stitched side tracks
                ctx.strokeStyle = _alpha(c1, 0.72);
                ctx.lineWidth = 6 * s;
                ctx.strokeRect(x + 12 * s, y + bandH, w - 24 * s, h - bandH * 2);
                break;
            }
            case 'xmas_canva_poinsettia_velvet_corners': {
                const pad = 28 * s;
                ctx.strokeStyle = _alpha(c2, 0.85);
                ctx.lineWidth = 3 * s;
                _rrect(ctx, x + pad, y + pad, w - pad * 2, h - pad * 2, 18 * s);
                ctx.stroke();
                const pts = [
                    [x + 62 * s, y + 66 * s, 56 * s],
                    [x + w - 62 * s, y + 66 * s, 56 * s],
                    [x + 62 * s, y + h - 66 * s, 56 * s],
                    [x + w - 62 * s, y + h - 66 * s, 56 * s],
                ];
                for (const [cx, cy, r] of pts) {
                    _poinsettia(ctx, cx, cy, r, c1, '#15803D', c2);
                }
                _holly(ctx, x + 132 * s, y + 40 * s, s * 0.75, 0.2, c1, '#15803D');
                _holly(ctx, x + w - 132 * s, y + 40 * s, s * 0.75, -0.2, c1, '#15803D');
                _holly(ctx, x + 132 * s, y + h - 40 * s, s * 0.75, -0.2, c1, '#15803D');
                _holly(ctx, x + w - 132 * s, y + h - 40 * s, s * 0.75, 0.2, c1, '#15803D');
                break;
            }
            case 'xmas_canva_icicle_crystal_curtain': {
                // Soft frost aura along top
                const topG = ctx.createLinearGradient(0, y, 0, y + 180 * s);
                topG.addColorStop(0, _alpha(c1, 0.55));
                topG.addColorStop(1, _alpha(c1, 0));
                ctx.fillStyle = topG;
                ctx.fillRect(x, y, w, 180 * s);
                // Faceted hanging crystal icicles
                const icCount = 26;
                const step = w / icCount;
                for (let i = 0; i < icCount; i++) {
                    const ix = x + (i + 0.5) * step;
                    const seed = Math.abs(Math.sin(i * 12.7 + 3.1));
                    const edgeBoost = (i < 4 || i > icCount - 5) ? 1.45 : 0.85;
                    const iLen = (48 + seed * 96) * edgeBoost * s;
                    const iw = (10 + seed * 10) * s;
                    const grad = ctx.createLinearGradient(ix, y, ix, y + iLen);
                    grad.addColorStop(0, _alpha(c2, 0.92));
                    grad.addColorStop(0.55, _alpha(c1, 0.72));
                    grad.addColorStop(1, _alpha(c2, 0.25));
                    ctx.fillStyle = grad;
                    ctx.beginPath();
                    ctx.moveTo(ix - iw, y);
                    ctx.lineTo(ix + iw, y);
                    ctx.lineTo(ix, y + iLen);
                    ctx.closePath();
                    ctx.fill();
                }
                // Delicate frosted side snowflakes
                for (let sy = y + 260 * s; sy < y + h - 180 * s; sy += 210 * s) {
                    _snowflake(ctx, x + 36 * s, sy, 22 * s, _alpha(c2, 0.82), 2.2 * s);
                    _snowflake(ctx, x + w - 36 * s, sy + 70 * s, 22 * s, _alpha(c2, 0.82), 2.2 * s);
                }
                ctx.strokeStyle = _alpha(c2, 0.65);
                ctx.lineWidth = 2.4 * s;
                _rrect(ctx, x + 20 * s, y + 20 * s, w - 40 * s, h - 40 * s, 24 * s);
                ctx.stroke();
                break;
            }
            case 'xmas_canva_peppermint_candy_frame': {
                const bw = 24 * s;
                ctx.lineWidth = bw;
                ctx.strokeStyle = c2;
                ctx.strokeRect(x + bw / 2, y + bw / 2, w - bw, h - bw);
                ctx.strokeStyle = c1;
                ctx.setLineDash([28 * s, 28 * s]);
                ctx.strokeRect(x + bw / 2, y + bw / 2, w - bw, h - bw);
                ctx.setLineDash([]);
                ctx.strokeStyle = '#15803D';
                ctx.lineWidth = 4 * s;
                ctx.strokeRect(x + bw + 4 * s, y + bw + 4 * s, w - (bw + 4 * s) * 2, h - (bw + 4 * s) * 2);
                // Peppermint swirl candies at 4 corners
                for (const [cx, cy] of [[x + 32 * s, y + 32 * s], [x + w - 32 * s, y + 32 * s], [x + 32 * s, y + h - 32 * s], [x + w - 32 * s, y + h - 32 * s]]) {
                    ctx.fillStyle = c2;
                    ctx.strokeStyle = c1;
                    ctx.lineWidth = 4 * s;
                    ctx.beginPath();
                    ctx.arc(cx, cy, 22 * s, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.stroke();
                    for (let k = 0; k < 6; k++) {
                        const a = (k * Math.PI) / 3;
                        ctx.fillStyle = c1;
                        ctx.beginPath();
                        ctx.moveTo(cx, cy);
                        ctx.arc(cx, cy, 19 * s, a, a + 0.45);
                        ctx.closePath();
                        ctx.fill();
                    }
                }
                break;
            }
            case 'xmas_canva_gold_bell_garland_swags': {
                const swags = 3;
                const sw = w / swags;
                for (let i = 0; i < swags; i++) {
                    const sx = x + i * sw;
                    const mx = sx + sw * 0.5;
                    const ex = sx + sw;
                    // Draped spruce swag
                    ctx.strokeStyle = '#064E3B';
                    ctx.lineWidth = 26 * s;
                    ctx.lineCap = 'round';
                    ctx.beginPath();
                    ctx.moveTo(sx + 8 * s, y + 26 * s);
                    ctx.quadraticCurveTo(mx, y + 118 * s, ex - 8 * s, y + 26 * s);
                    ctx.stroke();
                    ctx.strokeStyle = c2;
                    ctx.lineWidth = 14 * s;
                    ctx.setLineDash([12 * s, 10 * s]);
                    ctx.stroke();
                    ctx.setLineDash([]);
                    // Gold bead chain below swag
                    ctx.strokeStyle = c1;
                    ctx.lineWidth = 4 * s;
                    ctx.setLineDash([2 * s, 12 * s]);
                    ctx.beginPath();
                    ctx.moveTo(sx + 16 * s, y + 40 * s);
                    ctx.quadraticCurveTo(mx, y + 138 * s, ex - 16 * s, y + 40 * s);
                    ctx.stroke();
                    ctx.setLineDash([]);
                    // Twin bells at each swag center
                    const sway = Math.sin(t * 2.6 + i) * 0.1;
                    _goldBell(ctx, mx - 18 * s, y + 102 * s, s * 0.65, 0.22 + sway, c1);
                    _goldBell(ctx, mx + 18 * s, y + 102 * s, s * 0.65, -0.22 + sway, c1);
                    _ribbonBow(ctx, mx, y + 74 * s, s * 0.55, '#DC2626', '#881337', '#FDE047');
                }
                // Matching slim gold & holly bottom trim
                ctx.strokeStyle = _alpha(c1, 0.8);
                ctx.lineWidth = 3 * s;
                ctx.beginPath();
                ctx.moveTo(x + 42 * s, y + h - 34 * s);
                ctx.lineTo(x + w - 42 * s, y + h - 34 * s);
                ctx.stroke();
                _holly(ctx, x + w * 0.5, y + h - 34 * s, s * 0.9, 0, '#DC2626', c2);
                break;
            }
            case 'xmas_canva_north_pole_stamp_border': {
                const rim = 26 * s;
                // Perforated cream postage rim + alternating red/green diagonal airmail bars
                ctx.fillStyle = '#FFFDF7';
                ctx.fillRect(x, y, w, rim);
                ctx.fillRect(x, y + h - rim, w, rim);
                ctx.fillRect(x, y, rim, h);
                ctx.fillRect(x + w - rim, y, rim, h);
                const stripeStep = 44 * s;
                for (let idx = 0, px = x; px < x + w; px += stripeStep, idx++) {
                    ctx.fillStyle = idx % 2 === 0 ? c1 : c2;
                    ctx.fillRect(px + 6 * s, y + 5 * s, 22 * s, rim - 10 * s);
                    ctx.fillRect(px + 6 * s, y + h - rim + 5 * s, 22 * s, rim - 10 * s);
                }
                for (let idx = 0, py = y + rim; py < y + h - rim; py += stripeStep, idx++) {
                    ctx.fillStyle = idx % 2 === 0 ? c2 : c1;
                    ctx.fillRect(x + 5 * s, py + 6 * s, rim - 10 * s, 22 * s);
                    ctx.fillRect(x + w - rim + 5 * s, py + 6 * s, rim - 10 * s, 22 * s);
                }
                // Wax seal stamp in top-right corner
                const sx = x + w - 82 * s, sy = y + 86 * s;
                ctx.fillStyle = '#991B1B';
                ctx.strokeStyle = '#FDE047';
                ctx.lineWidth = 3.5 * s;
                ctx.beginPath();
                ctx.arc(sx, sy, 42 * s, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
                if (typeof ctx.fillText === 'function') {
                    ctx.fillStyle = '#FFFBEB';
                    ctx.font = `700 ${Math.round(14 * s)}px Georgia, serif`;
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    ctx.fillText('NORTH POLE', sx, sy - 10 * s);
                    ctx.fillStyle = '#FDE047';
                    ctx.font = `800 ${Math.round(18 * s)}px Georgia, serif`;
                    ctx.fillText('DEC 25', sx, sy + 12 * s);
                }
                break;
            }
            case 'xmas_canva_polar_aurora_pines': {
                // Northern lights top ribbon glow
                const au = ctx.createLinearGradient(x, y, x + w, y + 260 * s);
                au.addColorStop(0, _alpha(c1, 0.42));
                au.addColorStop(0.5, _alpha(c2, 0.36));
                au.addColorStop(1, _alpha('#A855F7', 0.34));
                ctx.fillStyle = au;
                ctx.beginPath();
                ctx.moveTo(x, y);
                ctx.lineTo(x + w, y);
                ctx.lineTo(x + w, y + 170 * s);
                ctx.bezierCurveTo(x + w * 0.7, y + 240 * s, x + w * 0.3, y + 90 * s, x, y + 190 * s);
                ctx.closePath();
                ctx.fill();
                // Snowy alpine pine silhouettes along bottom edge
                const treeCount = 15;
                for (let i = 0; i < treeCount; i++) {
                    const tx = x + ((i + 0.5) / treeCount) * w;
                    const sideBoost = (i < 3 || i > treeCount - 4) ? 1.55 : 0.72;
                    const th = (95 + ((i * 37) % 45)) * sideBoost * s;
                    const tw = th * 0.48;
                    ctx.fillStyle = i % 2 === 0 ? '#064E3B' : '#0F172A';
                    ctx.beginPath();
                    ctx.moveTo(tx, y + h - th);
                    ctx.lineTo(tx - tw, y + h);
                    ctx.lineTo(tx + tw, y + h);
                    ctx.closePath();
                    ctx.fill();
                    // Snow cap highlight
                    ctx.fillStyle = 'rgba(240,249,255,0.75)';
                    ctx.beginPath();
                    ctx.moveTo(tx, y + h - th);
                    ctx.lineTo(tx - tw * 0.35, y + h - th * 0.65);
                    ctx.lineTo(tx + tw * 0.35, y + h - th * 0.65);
                    ctx.closePath();
                    ctx.fill();
                }
                ctx.strokeStyle = _alpha('#FDE68A', 0.55);
                ctx.lineWidth = 2 * s;
                _rrect(ctx, x + 20 * s, y + 20 * s, w - 40 * s, h - 40 * s, 20 * s);
                ctx.stroke();
                break;
            }
            case 'xmas_canva_stained_glass_nativity': {
                const pad = 22 * s;
                // Pointed Gothic cathedral arch + jewel-toned stained glass spandrels
                ctx.fillStyle = _alpha('#1E3A8A', 0.55);
                ctx.beginPath();
                ctx.moveTo(x, y);
                ctx.lineTo(x + w * 0.5, y);
                ctx.quadraticCurveTo(x + 90 * s, y + 40 * s, x + pad, y + 290 * s);
                ctx.lineTo(x, y + 290 * s);
                ctx.closePath();
                ctx.fill();
                ctx.fillStyle = _alpha(c2, 0.52);
                ctx.beginPath();
                ctx.moveTo(x + w, y);
                ctx.lineTo(x + w * 0.5, y);
                ctx.quadraticCurveTo(x + w - 90 * s, y + 40 * s, x + w - pad, y + 290 * s);
                ctx.lineTo(x + w, y + 290 * s);
                ctx.closePath();
                ctx.fill();
                // Gold leading arch outline
                ctx.strokeStyle = c1;
                ctx.lineWidth = 6 * s;
                ctx.beginPath();
                ctx.moveTo(x + pad, y + h - pad);
                ctx.lineTo(x + pad, y + 260 * s);
                ctx.quadraticCurveTo(x + pad, y + 40 * s, x + w * 0.5, y + pad);
                ctx.quadraticCurveTo(x + w - pad, y + 40 * s, x + w - pad, y + 260 * s);
                ctx.lineTo(x + w - pad, y + h - pad);
                ctx.closePath();
                ctx.stroke();
                // Radiant Bethlehem star at apex
                _star4(ctx, x + w * 0.5, y + 54 * s, 38 * s, '#FFFBEB', 0.95);
                _star5(ctx, x + w * 0.5, y + 54 * s, 18 * s, 8 * s, c1);
                break;
            }
            case 'xmas_canva_watercolor_eucalyptus_gold': {
                const pad = 34 * s;
                ctx.strokeStyle = c2;
                ctx.lineWidth = 2.6 * s;
                ctx.strokeRect(x + pad, y + pad, w - pad * 2, h - pad * 2);
                ctx.strokeStyle = _alpha(c2, 0.55);
                ctx.lineWidth = 1.4 * s;
                ctx.strokeRect(x + pad + 10 * s, y + pad + 10 * s, w - (pad + 10 * s) * 2, h - (pad + 10 * s) * 2);
                // Delicate sage-eucalyptus botanical clusters on opposite corners
                const clusters = [
                    [x + pad + 4 * s, y + pad + 4 * s, 0.45],
                    [x + w - pad - 4 * s, y + h - pad - 4 * s, Math.PI + 0.45],
                ];
                for (const [cx, cy, baseA] of clusters) {
                    ctx.save();
                    ctx.translate(cx, cy);
                    ctx.rotate(baseA);
                    for (let i = 0; i < 9; i++) {
                        const d = i * 24 * s;
                        for (const side of [-1, 1]) {
                            ctx.save();
                            ctx.translate(d, side * 14 * s);
                            ctx.rotate(side * 0.55);
                            ctx.fillStyle = _alpha(i % 2 === 0 ? c1 : '#34D399', 0.85);
                            ctx.beginPath();
                            ctx.ellipse(0, 0, 16 * s, 9 * s, 0, 0, Math.PI * 2);
                            ctx.fill();
                            ctx.restore();
                        }
                    }
                    // Tiny golden berry accents
                    for (const [gx, gy] of [[24, -18], [52, 20], [88, -14], [122, 16]]) {
                        ctx.fillStyle = c2;
                        ctx.beginPath();
                        ctx.arc(gx * s, gy * s, 5 * s, 0, Math.PI * 2);
                        ctx.fill();
                    }
                    ctx.restore();
                }
                _star4(ctx, x + w - pad, y + pad, 16 * s, c2, 0.9);
                _star4(ctx, x + pad, y + h - pad, 16 * s, c2, 0.9);
                break;
            }
            case 'xmas_canva_retro_christmas_baubles': {
                const baubles = [
                    { f: 0.12, drop: 175, r: 34, col: c1 },
                    { f: 0.24, drop: 112, r: 24, col: '#10B981' },
                    { f: 0.37, drop: 82, r: 20, col: c2 },
                    { f: 0.63, drop: 88, r: 22, col: '#0EA5E9' },
                    { f: 0.76, drop: 126, r: 28, col: c1 },
                    { f: 0.88, drop: 185, r: 36, col: c2 },
                ];
                baubles.forEach((b, i) => {
                    const bx = x + w * b.f;
                    const sway = Math.sin(t * 2.1 + i * 1.1) * 4 * s;
                    const by = y + b.drop * s;
                    ctx.strokeStyle = _alpha('#FDE68A', 0.85);
                    ctx.lineWidth = 2.2 * s;
                    ctx.beginPath();
                    ctx.moveTo(bx, y);
                    ctx.lineTo(bx + sway, by - b.r * s);
                    ctx.stroke();
                    // Gold cap
                    ctx.fillStyle = '#F59E0B';
                    ctx.fillRect(bx + sway - 8 * s, by - b.r * s - 7 * s, 16 * s, 10 * s);
                    // Glossy reflector bauble
                    const g = ctx.createRadialGradient(bx + sway - b.r * 0.3 * s, by - b.r * 0.3 * s, 2, bx + sway, by, b.r * s);
                    g.addColorStop(0, '#FFFFFF');
                    g.addColorStop(0.28, b.col);
                    g.addColorStop(1, '#111827');
                    ctx.fillStyle = g;
                    ctx.beginPath();
                    ctx.arc(bx + sway, by, b.r * s, 0, Math.PI * 2);
                    ctx.fill();
                    _star4(ctx, bx + sway, by, b.r * 0.48 * s, '#FFFBEB', 0.85);
                });
                ctx.strokeStyle = _alpha(c2, 0.72);
                ctx.lineWidth = 2.5 * s;
                _rrect(ctx, x + 22 * s, y + 22 * s, w - 44 * s, h - 44 * s, 18 * s);
                ctx.stroke();
                break;
            }
            case 'xmas_canva_cozy_plaid_ribbon_mat': {
                const mat = 30 * s;
                ctx.fillStyle = _alpha(c1, 0.92);
                ctx.fillRect(x, y, w, mat);
                ctx.fillRect(x, y + h - mat, w, mat);
                ctx.fillRect(x, y, mat, h);
                ctx.fillRect(x + w - mat, y, mat, h);
                ctx.fillStyle = _alpha(c2, 0.78);
                for (let px = x; px < x + w; px += 46 * s) {
                    ctx.fillRect(px, y, 20 * s, mat);
                    ctx.fillRect(px, y + h - mat, 20 * s, mat);
                }
                for (let py = y; py < y + h; py += 46 * s) {
                    ctx.fillRect(x, py, mat, 20 * s);
                    ctx.fillRect(x + w - mat, py, mat, 20 * s);
                }
                // Cream inner bevel + antique brass corner studs
                ctx.strokeStyle = '#FFFDF7';
                ctx.lineWidth = 4 * s;
                ctx.strokeRect(x + mat, y + mat, w - mat * 2, h - mat * 2);
                ctx.strokeStyle = '#FACC15';
                ctx.lineWidth = 2 * s;
                ctx.strokeRect(x + mat + 7 * s, y + mat + 7 * s, w - (mat + 7 * s) * 2, h - (mat + 7 * s) * 2);
                for (const [cx, cy] of [[x + mat / 2, y + mat / 2], [x + w - mat / 2, y + mat / 2], [x + mat / 2, y + h - mat / 2], [x + w - mat / 2, y + h - mat / 2]]) {
                    ctx.fillStyle = '#FACC15';
                    ctx.strokeStyle = '#78350F';
                    ctx.lineWidth = 2 * s;
                    ctx.beginPath();
                    ctx.arc(cx, cy, 8 * s, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.stroke();
                }
                break;
            }
            case 'xmas_canva_snowflake_lace_doily': {
                const pad = 28 * s;
                ctx.strokeStyle = _alpha(c1, 0.85);
                ctx.lineWidth = 2.4 * s;
                ctx.setLineDash([4 * s, 8 * s]);
                _rrect(ctx, x + pad, y + pad, w - pad * 2, h - pad * 2, 26 * s);
                ctx.stroke();
                ctx.setLineDash([]);
                for (const [cx, cy] of [[x + 56 * s, y + 56 * s], [x + w - 56 * s, y + 56 * s], [x + 56 * s, y + h - 56 * s], [x + w - 56 * s, y + h - 56 * s]]) {
                    ctx.fillStyle = _alpha(c2, 0.24);
                    ctx.beginPath();
                    ctx.arc(cx, cy, 56 * s, 0, Math.PI * 2);
                    ctx.fill();
                    _snowflake(ctx, cx, cy, 48 * s, c1, 3 * s);
                    _snowflake(ctx, cx, cy, 24 * s, c2, 2 * s);
                }
                _snowflake(ctx, x + w * 0.5, y + 36 * s, 24 * s, c1, 2.2 * s);
                _snowflake(ctx, x + w * 0.5, y + h - 36 * s, 24 * s, c1, 2.2 * s);
                break;
            }
            case 'xmas_canva_mistletoe_champagne_glow': {
                const pad = 28 * s;
                // Warm champagne corner bokeh halos
                for (const [cx, cy] of [[x + 40 * s, y + 40 * s], [x + w - 40 * s, y + 40 * s], [x + 40 * s, y + h - 40 * s], [x + w - 40 * s, y + h - 40 * s]]) {
                    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, 140 * s);
                    g.addColorStop(0, _alpha(c1, 0.42));
                    g.addColorStop(1, _alpha(c1, 0));
                    ctx.fillStyle = g;
                    ctx.beginPath();
                    ctx.arc(cx, cy, 140 * s, 0, Math.PI * 2);
                    ctx.fill();
                }
                // Pearl dotted frame
                ctx.strokeStyle = c1;
                ctx.lineWidth = 3 * s;
                _rrect(ctx, x + pad, y + pad, w - pad * 2, h - pad * 2, 24 * s);
                ctx.stroke();
                // Hanging mistletoe sprigs top-center + bottom corners
                const drawMistletoe = (mx, my, ms) => {
                    ctx.save();
                    ctx.translate(mx, my);
                    ctx.scale(ms, ms);
                    for (const ang of [-0.7, -0.25, 0.25, 0.7]) {
                        ctx.save();
                        ctx.rotate(ang);
                        ctx.fillStyle = c2;
                        ctx.beginPath();
                        ctx.ellipse(0, 32, 11, 24, 0, 0, Math.PI * 2);
                        ctx.fill();
                        ctx.restore();
                    }
                    for (const [bx, by] of [[0, 24], [-10, 36], [10, 36], [0, 44]]) {
                        ctx.fillStyle = '#FFFDF9';
                        ctx.strokeStyle = '#CBD5E1';
                        ctx.lineWidth = 1.5;
                        ctx.beginPath();
                        ctx.arc(bx, by, 6, 0, Math.PI * 2);
                        ctx.fill();
                        ctx.stroke();
                    }
                    _ribbonBow(ctx, 0, 4, 0.55, '#E11D48', '#881337', c1);
                    ctx.restore();
                };
                drawMistletoe(x + w * 0.5, y + pad + 8 * s, s * 1.1);
                drawMistletoe(x + 76 * s, y + h - 98 * s, s * 0.8);
                drawMistletoe(x + w - 76 * s, y + h - 98 * s, s * 0.8);
                break;
            }
            case 'xmas_canva_kraft_gift_wrap_twine': {
                const pad = 26 * s;
                // Cozy kraft corner triangles
                ctx.fillStyle = _alpha(c1, 0.92);
                const tri = 110 * s;
                for (const [px, py, dx, dy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]]) {
                    ctx.beginPath();
                    ctx.moveTo(px, py);
                    ctx.lineTo(px + dx * tri, py);
                    ctx.lineTo(px, py + dy * tri);
                    ctx.closePath();
                    ctx.fill();
                }
                // Red & white baker's twine border
                ctx.strokeStyle = '#FFFFFF';
                ctx.lineWidth = 6 * s;
                ctx.strokeRect(x + pad, y + pad, w - pad * 2, h - pad * 2);
                ctx.strokeStyle = c2;
                ctx.lineWidth = 6 * s;
                ctx.setLineDash([12 * s, 12 * s]);
                ctx.strokeRect(x + pad, y + pad, w - pad * 2, h - pad * 2);
                ctx.setLineDash([]);
                // Cute kraft gift tag top-right
                ctx.save();
                ctx.translate(x + w - 76 * s, y + 86 * s);
                ctx.rotate(0.18);
                _rrect(ctx, -34 * s, -44 * s, 68 * s, 96 * s, 8 * s);
                ctx.fillStyle = c1;
                ctx.fill();
                ctx.strokeStyle = '#78350F';
                ctx.lineWidth = 3 * s;
                ctx.stroke();
                ctx.fillStyle = '#FFFDF7';
                ctx.beginPath();
                ctx.arc(0, -28 * s, 6 * s, 0, Math.PI * 2);
                ctx.fill();
                _holly(ctx, 0, 8 * s, s * 0.65, 0, c2, '#15803D');
                ctx.restore();
                break;
            }
            case 'xmas_canva_angel_choir_gold_wreath': {
                // Symmetrical sweeping golden laurel arches framing left & right edges
                for (const side of [-1, 1]) {
                    const edgeX = side < 0 ? x + 36 * s : x + w - 36 * s;
                    ctx.strokeStyle = c1;
                    ctx.lineWidth = 3.5 * s;
                    ctx.beginPath();
                    ctx.moveTo(edgeX, y + 180 * s);
                    ctx.quadraticCurveTo(edgeX + side * 24 * s, y + h * 0.5, edgeX, y + h - 180 * s);
                    ctx.stroke();
                    for (let i = 0; i < 16; i++) {
                        const f = i / 15;
                        const ly = y + 200 * s + f * (h - 400 * s);
                        const lx = edgeX + side * Math.sin(f * Math.PI) * 12 * s;
                        ctx.save();
                        ctx.translate(lx, ly);
                        ctx.rotate(side * (-0.5 + f * 0.25));
                        ctx.fillStyle = i % 2 === 0 ? c1 : c2;
                        ctx.beginPath();
                        ctx.ellipse(0, 0, 16 * s, 7 * s, 0, 0, Math.PI * 2);
                        ctx.fill();
                        ctx.restore();
                    }
                }
                // Radiant Bethlehem crown star top center
                const sx = x + w * 0.5, sy = y + 66 * s;
                _star4(ctx, sx, sy, 42 * s, c2, 0.96);
                _star5(ctx, sx, sy, 20 * s, 9 * s, c1);
                ctx.strokeStyle = _alpha(c1, 0.72);
                ctx.lineWidth = 2.2 * s;
                ctx.beginPath();
                ctx.moveTo(x + 120 * s, sy); ctx.lineTo(sx - 56 * s, sy);
                ctx.moveTo(sx + 56 * s, sy); ctx.lineTo(x + w - 120 * s, sy);
                ctx.stroke();
                break;
            }
            case 'xmas_canva_chalkboard_doodle_merry': {
                const pad = 28 * s;
                ctx.strokeStyle = c1;
                ctx.lineWidth = 3.6 * s;
                ctx.lineCap = 'round';
                _rrect(ctx, x + pad, y + pad, w - pad * 2, h - pad * 2, 20 * s);
                ctx.stroke();
                ctx.strokeStyle = _alpha(c2, 0.85);
                ctx.lineWidth = 2 * s;
                ctx.setLineDash([12 * s, 9 * s]);
                _rrect(ctx, x + pad + 11 * s, y + pad + 11 * s, w - (pad + 11 * s) * 2, h - (pad + 11 * s) * 2, 14 * s);
                ctx.stroke();
                ctx.setLineDash([]);
                // Hand-sketched corner stars & mini doodle pines
                for (const [cx, cy] of [[x + pad, y + pad], [x + w - pad, y + pad], [x + pad, y + h - pad], [x + w - pad, y + h - pad]]) {
                    _star4(ctx, cx, cy, 20 * s, c2, 0.95);
                }
                // Mini sketchy Christmas trees on top left/right & bottom center
                const drawDoodleTree = (tx, ty, ts) => {
                    ctx.strokeStyle = '#86EFAC';
                    ctx.lineWidth = 3 * ts;
                    ctx.beginPath();
                    ctx.moveTo(tx, ty - 28 * ts);
                    ctx.lineTo(tx - 18 * ts, ty + 10 * ts);
                    ctx.lineTo(tx + 18 * ts, ty + 10 * ts);
                    ctx.closePath();
                    ctx.stroke();
                    _star4(ctx, tx, ty - 32 * ts, 10 * ts, c2, 0.95);
                };
                drawDoodleTree(x + 92 * s, y + 66 * s, s);
                drawDoodleTree(x + w - 92 * s, y + 66 * s, s);
                drawDoodleTree(x + w * 0.5, y + h - 52 * s, s);
                break;
            }
            case 'xmas_canva_velvet_stage_curtain_lights': {
                // Draped royal crimson velvet corner curtains (strictly framing corners, center 100% open)
                for (const side of [-1, 1]) {
                    const gx = side < 0 ? x : x + w;
                    const grad = ctx.createLinearGradient(gx, y, gx - side * 240 * s, y + 320 * s);
                    grad.addColorStop(0, '#4C0519');
                    grad.addColorStop(0.55, c1);
                    grad.addColorStop(1, '#881337');
                    ctx.fillStyle = grad;
                    ctx.beginPath();
                    ctx.moveTo(gx, y);
                    ctx.lineTo(gx - side * 340 * s, y);
                    ctx.quadraticCurveTo(gx - side * 210 * s, y + 210 * s, gx - side * 52 * s, y + 360 * s);
                    ctx.quadraticCurveTo(gx - side * 26 * s, y + 480 * s, gx, y + 540 * s);
                    ctx.closePath();
                    ctx.fill();
                    // Gold fringe edge
                    ctx.strokeStyle = c2;
                    ctx.lineWidth = 4 * s;
                    ctx.beginPath();
                    ctx.moveTo(gx - side * 340 * s, y);
                    ctx.quadraticCurveTo(gx - side * 210 * s, y + 210 * s, gx - side * 52 * s, y + 360 * s);
                    ctx.stroke();
                }
                // Warm fairy-light garland arcing gently across top
                ctx.strokeStyle = _alpha('#FEF08A', 0.65);
                ctx.lineWidth = 2.4 * s;
                ctx.beginPath();
                ctx.moveTo(x + 40 * s, y + 54 * s);
                ctx.quadraticCurveTo(x + w * 0.5, y + 148 * s, x + w - 40 * s, y + 54 * s);
                ctx.stroke();
                const bulbs = 13;
                for (let i = 1; i < bulbs; i++) {
                    const f = i / bulbs;
                    const bx = x + 40 * s + f * (w - 80 * s);
                    const by = y + 54 * s + 4 * f * (1 - f) * 47 * s;
                    const tw = 0.72 + 0.28 * Math.sin(t * 3.8 + i * 0.9);
                    const hg = ctx.createRadialGradient(bx, by, 1, bx, by, 24 * s);
                    hg.addColorStop(0, _alpha('#FFFBEB', 0.9 * tw));
                    hg.addColorStop(0.45, _alpha(c2, 0.35 * tw));
                    hg.addColorStop(1, _alpha(c2, 0));
                    ctx.fillStyle = hg;
                    ctx.beginPath();
                    ctx.arc(bx, by, 24 * s, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.fillStyle = '#FFFBEB';
                    ctx.beginPath();
                    ctx.arc(bx, by, 4.5 * s, 0, Math.PI * 2);
                    ctx.fill();
                }
                break;
            }
            default:
                ctx.restore();
                return false;
        }
        ctx.restore();
        return true;
    }

    const api = {
        CANVA_XMAS_BORDER_STYLES,
        CANVA_XMAS_BORDER_ID_SET,
        drawCanvaXmasBorderStyle,
    };

    if (typeof window !== 'undefined') {
        window.CANVA_XMAS_BORDER_STYLES = CANVA_XMAS_BORDER_STYLES;
        window.drawCanvaXmasBorderStyle = drawCanvaXmasBorderStyle;
        window.ReelsCanvaXmasFrames = api;
    }
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})();
