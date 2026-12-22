/**
 * Creative Storytelling Animated Stickers (2026 -> 2027 Swaps & Interactive Christmas Transformations)
 * Pure procedural Canvas 2D normalized [-0.5, +0.5] choreography for browser preview,
 * drawer thumbnails, writing tips, and headless WYSIWYG export.
 */
(function (root) {
    'use strict';

    const STORY_ANIM_STICKER_SPECS = [
        // ── Part A: 2026 → 2027 创意动态变字动画 (支持自定义 from / to) ──
        {
            id: 'story_rabbit_swap_67',
            emoji: '🐰',
            label: '小兔子把6改成7 (2026→2027)',
            category: '创意动画',
            subGroup: '2026变2027故事动画',
            accent: '#FACC15',
            from: '2026',
            to: '2027',
            supportsFromTo: true,
            alsoInNye2027: true,
            alsoInXmas: true,
            keywords: '兔子 小白兔 换数字 6改7 把6改成7 2026 2027 跨年 创意动画',
        },
        {
            id: 'story_rabbit_paint_67',
            emoji: '🐇',
            label: '小兔画笔擦6描7 (2026→2027)',
            category: '创意动画',
            subGroup: '2026变2027故事动画',
            accent: '#F59E0B',
            from: '2026',
            to: '2027',
            supportsFromTo: true,
            alsoInNye2027: true,
            alsoInXmas: true,
            keywords: '兔子 画笔 魔法擦 6改7 2026 2027 跨年',
        },
        {
            id: 'story_deer_knock_67',
            emoji: '🦌',
            label: '小鹿顶飞6弹出7 (2026→2027)',
            category: '创意动画',
            subGroup: '2026变2027故事动画',
            accent: '#EF4444',
            from: '2026',
            to: '2027',
            supportsFromTo: true,
            alsoInNye2027: true,
            alsoInXmas: true,
            keywords: '小鹿 驯鹿 撞飞 顶飞 6改7 2026 2027',
        },
        {
            id: 'story_santa_sack_2027',
            emoji: '🎅',
            label: '圣诞老人礼袋换 2026→2027',
            category: '创意动画',
            subGroup: '2026变2027故事动画',
            accent: '#DC2626',
            from: '2026',
            to: '2027',
            supportsFromTo: true,
            alsoInNye2027: true,
            alsoInXmas: true,
            keywords: '圣诞老人 礼物袋 2026 2027 跨年 6改7',
        },
        {
            id: 'story_cardinal_swap_67',
            emoji: '🐦',
            label: '红雀衔走6叼来7 (2026→2027)',
            category: '创意动画',
            subGroup: '2026变2027故事动画',
            accent: '#E11D48',
            from: '2026',
            to: '2027',
            supportsFromTo: true,
            alsoInNye2027: true,
            alsoInXmas: true,
            keywords: '红雀 小鸟 衔走 叼来 2026 2027 6改7',
        },
        {
            id: 'story_snowman_roll_2027',
            emoji: '⛄',
            label: '雪人滚雪球翻出 2027',
            category: '创意动画',
            subGroup: '2026变2027故事动画',
            accent: '#38BDF8',
            from: '2026',
            to: '2027',
            supportsFromTo: true,
            alsoInNye2027: true,
            alsoInXmas: true,
            keywords: '雪人 雪球 翻牌 2026 2027 圣诞 跨年',
        },
        {
            id: 'story_penguin_slide_2027',
            emoji: '🐧',
            label: '企鹅滑冰撞碎6变7',
            category: '创意动画',
            subGroup: '2026变2027故事动画',
            accent: '#22D3EE',
            from: '2026',
            to: '2027',
            supportsFromTo: true,
            alsoInNye2027: true,
            alsoInXmas: true,
            keywords: '企鹅 滑冰 冰块 2026 2027 6改7',
        },
        {
            id: 'story_train_banner_2027',
            emoji: '🚂',
            label: '圣诞小火车翻牌 2026→2027',
            category: '创意动画',
            subGroup: '2026变2027故事动画',
            accent: '#FBBF24',
            from: '2026',
            to: '2027',
            supportsFromTo: true,
            alsoInNye2027: true,
            alsoInXmas: true,
            keywords: '小火车 列车 横幅 翻牌 2026 2027 圣诞',
        },

        // ── Part B: 圣诞节带变化创意互动动画 ──
        {
            id: 'story_deer_bump_tree_lights',
            emoji: '🦌',
            label: '小鹿撞圣诞树 · 全树爆闪亮灯',
            category: '创意动画',
            subGroup: '圣诞互动变化动画',
            accent: '#22C55E',
            alsoInXmas: true,
            keywords: '小鹿 驯鹿 撞圣诞树 圣诞树 亮灯 彩灯 创意动画',
        },
        {
            id: 'story_santa_chimney_lights',
            emoji: '🏠',
            label: '圣诞老人钻烟囱 · 雪屋暖灯亮起',
            category: '创意动画',
            subGroup: '圣诞互动变化动画',
            accent: '#F59E0B',
            alsoInXmas: true,
            keywords: '圣诞老人 烟囱 雪屋 小屋 亮灯 壁炉 圣诞',
        },
        {
            id: 'story_snowman_magic_hat',
            emoji: '🎩',
            label: '雪人戴圣诞帽 · 雪花绽放亮灯',
            category: '创意动画',
            subGroup: '圣诞互动变化动画',
            accent: '#EF4444',
            alsoInXmas: true,
            keywords: '雪人 戴帽 圣诞帽 变化 雪花 亮灯 圣诞',
        },
        {
            id: 'story_gift_box_explode_joy',
            emoji: '🎁',
            label: '丝带礼盒弹开 · 飞出圣诞树与星',
            category: '创意动画',
            subGroup: '圣诞互动变化动画',
            accent: '#F43F5E',
            alsoInXmas: true,
            keywords: '礼盒 爆开 惊喜 礼物 星星 圣诞',
        },
        {
            id: 'story_penguin_ring_bells',
            emoji: '🔔',
            label: '企鹅撞响金铃铛 · 音波闪耀',
            category: '创意动画',
            subGroup: '圣诞互动变化动画',
            accent: '#EAB308',
            alsoInXmas: true,
            keywords: '企鹅 铃铛 金铃铛 敲响 发光 圣诞',
        },
        {
            id: 'story_angel_wand_starlight',
            emoji: '👼',
            label: '小天使挥星杖 · 点亮冰晶圣树',
            category: '创意动画',
            subGroup: '圣诞互动变化动画',
            accent: '#FDE047',
            alsoInXmas: true,
            keywords: '天使 魔法棒 星杖 点亮 圣诞树 圣光',
        },
        {
            id: 'story_fireplace_stocking_pop',
            emoji: '🧦',
            label: '圣诞长袜鼓起 · 爆出糖果礼物',
            category: '创意动画',
            subGroup: '圣诞互动变化动画',
            accent: '#FB7185',
            alsoInXmas: true,
            keywords: '圣诞袜 长袜 壁炉 糖果 礼物 变化',
        },
        {
            id: 'story_candle_match_ignite',
            emoji: '🕯️',
            label: '魔法火柴划亮 · 三支平安夜圣烛',
            category: '创意动画',
            subGroup: '圣诞互动变化动画',
            accent: '#FACC15',
            alsoInXmas: true,
            keywords: '火柴 点蜡烛 蜡烛 点亮 平安夜 圣诞',
        },

        // ── Part C: FB Reel 1845816586504454 同款 · 鎏金点阵日历/日期/捧手/2027 ──
        {
            id: 'story_fb_calendar_flip_2027',
            emoji: '📅',
            label: 'FB点阵翻页日历 · JAN 01 2027→1·1·11',
            category: '创意动画',
            subGroup: 'FB 2027日历双手系列',
            accent: '#FACC15',
            from: '2027',
            to: '1·1·11',
            supportsFromTo: true,
            alsoInNye2027: true,
            alsoInXmas: true,
            keywords: '日历 翻页日历 日期 JAN 01 2027 1111 1845816586504454 点阵 鎏金 跨年',
        },
        {
            id: 'story_fb_jan1_1111_calendar',
            emoji: '📆',
            label: 'FB 11:11时钟 + 1月1日星期五日历',
            category: '创意动画',
            subGroup: 'FB 2027日历双手系列',
            accent: '#FBBF24',
            alsoInNye2027: true,
            alsoInXmas: true,
            keywords: '日历 日期 11:11 1月1日 星期五 JANUARY FRIDAY 2027 1845816586504454',
        },
        {
            id: 'story_fb_hands_cradle_2027',
            emoji: '🤲',
            label: 'FB鎏金点阵双手捧起 2027 圣光球',
            category: '创意动画',
            subGroup: 'FB 2027日历双手系列',
            accent: '#FDE047',
            from: '2026',
            to: '2027',
            supportsFromTo: true,
            alsoInNye2027: true,
            alsoInXmas: true,
            keywords: '手 双手 捧手 托起 光球 2027 1845816586504454 点阵 鎏金',
        },
        {
            id: 'story_fb_math_2027_11',
            emoji: '🔢',
            label: 'FB 2+0+2+7=11 点阵跨年日历算式',
            category: '创意动画',
            subGroup: 'FB 2027日历双手系列',
            accent: '#FACC15',
            alsoInNye2027: true,
            alsoInXmas: true,
            keywords: '2027 算式 2+0+2+7=11 日期牌 1 1 2027 1845816586504454 点阵 鎏金',
        },
        // ── Part D: IG 爆款「圣光信封飞来拆封打开贺卡」创意故事动画小图标 (3款) ──
        {
            id: 'story_envelope_card_xmas',
            emoji: '💌',
            label: '飞来拆封圣诞贺卡 (IG同款)',
            category: '创意动画',
            subGroup: '飞来打开贺卡系列',
            accent: '#DC2626',
            alsoInXmas: true,
            alsoInNye2027: true,
            keywords: '信封 贺卡 飞过来 打开贺卡 火漆 丝带 圣光 圣诞 拆封 祝福 IG DhLAuExxz_z',
        },
        {
            id: 'story_envelope_card_faith',
            emoji: '✝️',
            label: '圣光十字拆封祝福信封',
            category: '创意动画',
            subGroup: '飞来打开贺卡系列',
            accent: '#F59E0B',
            alsoInXmas: true,
            keywords: '信封 贺卡 飞过来 打开 十字架 火漆 圣光 信仰 祝福 祷告 天堂来信',
        },
        {
            id: 'story_envelope_card_2027',
            emoji: '🎆',
            label: '跨年 2026→2027 飞来拆封贺卡',
            category: '创意动画',
            subGroup: '飞来打开贺卡系列',
            accent: '#FACC15',
            from: '2026',
            to: '2027',
            supportsFromTo: true,
            alsoInNye2027: true,
            alsoInXmas: true,
            keywords: '信封 贺卡 飞过来 打开 2026 2027 跨年 新年 鎏金 拆封',
        },
    ];

    const STORY_ANIM_STICKER_MAP = Object.fromEntries(STORY_ANIM_STICKER_SPECS.map((s) => [s.id, s]));

    // ── Easing & Math Helpers ──
    function clamp01(v) {
        const n = Number(v);
        if (!Number.isFinite(n)) return 0;
        return n < 0 ? 0 : (n > 1 ? 1 : n);
    }

    function seg(p, a, b) {
        if (b <= a) return p >= b ? 1 : 0;
        return clamp01((p - a) / (b - a));
    }

    function easeOutCubic(x) {
        const t = clamp01(x);
        return 1 - Math.pow(1 - t, 3);
    }

    function easeInCubic(x) {
        const t = clamp01(x);
        return t * t * t;
    }

    function easeInOutCubic(x) {
        const t = clamp01(x);
        return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    }

    function easeOutBack(x) {
        const t = clamp01(x);
        const c1 = 1.70158;
        const c3 = c1 + 1;
        return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
    }

    function splitSwapPair(opts, spec) {
        const rawFrom = String(opts?.from ?? spec?.from ?? '2026').trim() || '2026';
        const rawTo = String(opts?.to ?? spec?.to ?? '2027').trim() || '2027';
        if (rawFrom.length === rawTo.length && rawFrom.length >= 2) {
            let i = 0;
            while (i < rawFrom.length - 1 && rawFrom[i] === rawTo[i]) i++;
            if (i > 0) {
                return {
                    fromFull: rawFrom,
                    toFull: rawTo,
                    prefix: rawFrom.slice(0, i),
                    oldTail: rawFrom.slice(i),
                    newTail: rawTo.slice(i),
                };
            }
        }
        return {
            fromFull: rawFrom,
            toFull: rawTo,
            prefix: '',
            oldTail: rawFrom,
            newTail: rawTo,
        };
    }

    // ── Shared Vector Primitives (Normalized [-0.5, +0.5] space) ──
    function drawStar(ctx, cx, cy, r, fill, points = 4, innerRatio = 0.36) {
        if (!ctx || r <= 0.0005) return;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.beginPath();
        const total = points * 2;
        for (let i = 0; i < total; i++) {
            const rad = i % 2 === 0 ? r : r * innerRatio;
            const ang = (i * Math.PI) / points - Math.PI / 2;
            const px = Math.cos(ang) * rad;
            const py = Math.sin(ang) * rad;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.restore();
    }

    function drawSparkleField(ctx, cx, cy, radius, phase, colors, count = 8, seed = 1) {
        const cols = Array.isArray(colors) && colors.length ? colors : ['#FEF08A', '#FFFFFF', '#F59E0B'];
        for (let i = 0; i < count; i++) {
            const a = ((i / count) * Math.PI * 2) + seed * 0.7 + phase * 0.9;
            const dist = radius * (0.45 + 0.55 * ((Math.sin(phase * Math.PI * 2 + i * 1.9) + 1) * 0.5));
            const sx = cx + Math.cos(a) * dist;
            const sy = cy + Math.sin(a) * dist * 0.86;
            const sr = 0.012 + 0.014 * Math.max(0, Math.sin(phase * Math.PI * 4 + i * 1.3));
            drawStar(ctx, sx, sy, sr, cols[i % cols.length], 4, 0.35);
        }
    }

    function drawGlowingHalos(ctx, cx, cy, r, color) {
        try {
            if (typeof ctx.createRadialGradient === 'function') {
                const g = ctx.createRadialGradient(cx, cy, r * 0.05, cx, cy, r);
                g.addColorStop(0, color);
                g.addColorStop(1, 'rgba(0,0,0,0)');
                ctx.fillStyle = g;
                ctx.beginPath();
                ctx.arc(cx, cy, r, 0, Math.PI * 2);
                ctx.fill();
                return;
            }
        } catch (_) {}
        ctx.save();
        ctx.globalAlpha *= 0.28;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.7, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }

    function drawSnowGround(ctx, y = 0.34, width = 0.86, circle) {
        ctx.save();
        ctx.fillStyle = 'rgba(226, 232, 240, 0.22)';
        ctx.beginPath();
        ctx.ellipse(0, y + 0.03, width * 0.48, 0.048, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#F8FAFC';
        ctx.beginPath();
        ctx.ellipse(0, y, width * 0.45, 0.038, 0, 0, Math.PI * 2);
        ctx.fill();
        if (circle) {
            circle(-width * 0.25, y - 0.005, 0.022, '#FFFFFF');
            circle(width * 0.22, y + 0.002, 0.018, '#F1F5F9');
        }
        ctx.restore();
    }

    function drawStyledText(ctx, text, x, y, fontPx, fill, stroke = '#1E293B', strokeW = 0.014, shadowColor = null) {
        ctx.save();
        ctx.font = `900 ${fontPx}px "Segoe UI","Arial Black","Microsoft YaHei",sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (shadowColor) {
            drawGlowingHalos(ctx, x, y, fontPx * 1.15, shadowColor);
        }
        if (stroke && strokeW > 0) {
            ctx.lineWidth = strokeW;
            ctx.lineJoin = 'round';
            ctx.strokeStyle = stroke;
            ctx.strokeText(text, x, y);
        }
        ctx.fillStyle = fill;
        ctx.fillText(text, x, y);
        ctx.restore();
    }

    // ── Cute Reusable Characters (Bunny, Reindeer, Santa, Cardinal, Snowman, Penguin, Angel) ──
    function drawCuteBunny(ctx, cx, cy, scale, opts, circle) {
        const earWave = Number(opts?.earWave) || 0;
        const happy = Boolean(opts?.happy);
        const hopTilt = Number(opts?.tilt) || 0;
        const reachAngle = Number(opts?.reachAngle) || 0;
        const hasBrush = Boolean(opts?.hasBrush);
        const scarfColor = opts?.scarfColor || '#EF4444';

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(hopTilt);
        ctx.scale(scale, scale);

        // Ears
        for (const side of [-1, 1]) {
            ctx.save();
            ctx.translate(side * 0.075, -0.14);
            ctx.rotate(side * (0.18 + earWave));
            ctx.fillStyle = '#FFFFFF';
            ctx.strokeStyle = '#334155';
            ctx.lineWidth = 0.022;
            ctx.beginPath();
            ctx.ellipse(0, -0.12, 0.045, 0.14, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#FBCFE8';
            ctx.beginPath();
            ctx.ellipse(0, -0.11, 0.023, 0.095, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        // Body
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 0.022;
        ctx.beginPath();
        ctx.ellipse(0, 0.11, 0.13, 0.145, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Cozy belly patch
        ctx.fillStyle = '#FEF3C7';
        ctx.beginPath();
        ctx.ellipse(0, 0.13, 0.078, 0.095, 0, 0, Math.PI * 2);
        ctx.fill();

        // Tail puff
        circle(0.13, 0.17, 0.045, '#FFFFFF', '#334155', 0.018);

        // Feet
        circle(-0.065, 0.24, 0.045, '#FFFFFF', '#334155', 0.02);
        circle(0.065, 0.24, 0.045, '#FFFFFF', '#334155', 0.02);

        // Scarf
        ctx.fillStyle = scarfColor;
        ctx.strokeStyle = '#7F1D1D';
        ctx.lineWidth = 0.016;
        ctx.beginPath();
        ctx.ellipse(0, 0.01, 0.115, 0.036, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0.05, 0.01);
        ctx.quadraticCurveTo(0.14, 0.06, 0.12, 0.12);
        ctx.lineTo(0.06, 0.11);
        ctx.quadraticCurveTo(0.07, 0.05, 0.02, 0.02);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Head
        circle(0, -0.09, 0.135, '#FFFFFF', '#334155', 0.022);
        // Rosy cheeks
        circle(-0.078, -0.065, 0.026, '#FDA4AF');
        circle(0.078, -0.065, 0.026, '#FDA4AF');

        // Expressive eyes
        if (happy) {
            ctx.strokeStyle = '#0F172A';
            ctx.lineWidth = 0.022;
            for (const sx of [-0.048, 0.048]) {
                ctx.beginPath();
                ctx.arc(sx, -0.095, 0.024, Math.PI * 1.15, Math.PI * 1.85);
                ctx.stroke();
            }
        } else {
            circle(-0.048, -0.10, 0.022, '#0F172A');
            circle(0.048, -0.10, 0.022, '#0F172A');
            circle(-0.055, -0.108, 0.008, '#FFFFFF');
            circle(0.041, -0.108, 0.008, '#FFFFFF');
        }
        // Pink nose + bunny mouth
        circle(0, -0.07, 0.016, '#FB7185');
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 0.014;
        ctx.beginPath();
        ctx.moveTo(-0.02, -0.052);
        ctx.quadraticCurveTo(0, -0.036, 0.02, -0.052);
        ctx.stroke();

        // Active reaching paw (optionally holding golden brush)
        ctx.save();
        ctx.translate(-0.10, 0.05);
        ctx.rotate(reachAngle);
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 0.02;
        ctx.beginPath();
        ctx.ellipse(-0.06, -0.02, 0.065, 0.034, -0.35, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        if (hasBrush) {
            ctx.strokeStyle = '#B45309';
            ctx.lineWidth = 0.026;
            ctx.beginPath();
            ctx.moveTo(-0.08, -0.03);
            ctx.lineTo(-0.22, -0.12);
            ctx.stroke();
            circle(-0.24, -0.135, 0.032, '#FACC15', '#B45309', 0.012);
        }
        ctx.restore();

        ctx.restore();
    }

    function drawCuteReindeer(ctx, cx, cy, scale, opts, circle) {
        const lean = Number(opts?.lean) || 0;
        const step = Number(opts?.step) || 0;
        const facingRight = opts?.facingRight !== false;
        const dizzy = Boolean(opts?.dizzy);
        const noseGlow = Number(opts?.noseGlow ?? 1);

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(lean);
        ctx.scale(facingRight ? scale : -scale, scale);

        // Legs (animated gallop/step)
        ctx.strokeStyle = '#78350F';
        ctx.lineWidth = 0.028;
        const legAngles = [Math.sin(step) * 0.36, -Math.sin(step) * 0.36];
        for (let i = 0; i < 2; i++) {
            ctx.save();
            ctx.translate(-0.07 + i * 0.14, 0.10);
            ctx.rotate(legAngles[i]);
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(0, 0.12);
            ctx.stroke();
            circle(0, 0.13, 0.022, '#1E293B');
            ctx.restore();
        }

        // Body
        ctx.fillStyle = '#B45309';
        ctx.strokeStyle = '#451A03';
        ctx.lineWidth = 0.022;
        ctx.beginPath();
        ctx.ellipse(-0.02, 0.04, 0.145, 0.105, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Tan chest tuft
        ctx.fillStyle = '#FDE68A';
        ctx.beginPath();
        ctx.ellipse(0.08, 0.04, 0.055, 0.075, -0.25, 0, Math.PI * 2);
        ctx.fill();

        // Tail
        circle(-0.165, 0.01, 0.032, '#FEF3C7', '#451A03', 0.016);

        // Scarf
        ctx.strokeStyle = '#16A34A';
        ctx.lineWidth = 0.038;
        ctx.beginPath();
        ctx.moveTo(0.02, -0.02);
        ctx.lineTo(0.11, 0.01);
        ctx.stroke();

        // Head
        ctx.fillStyle = '#C26D27';
        ctx.strokeStyle = '#451A03';
        ctx.lineWidth = 0.022;
        ctx.beginPath();
        ctx.ellipse(0.11, -0.09, 0.115, 0.098, -0.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Antlers
        ctx.strokeStyle = '#FDE68A';
        ctx.lineWidth = 0.024;
        for (const side of [-1, 1]) {
            ctx.save();
            ctx.translate(0.07 + side * 0.04, -0.17);
            ctx.rotate(side * 0.25);
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(0.01, -0.12);
            ctx.moveTo(0.005, -0.055);
            ctx.lineTo(-0.045, -0.095);
            ctx.moveTo(0.005, -0.08);
            ctx.lineTo(0.05, -0.12);
            ctx.stroke();
            ctx.restore();
        }

        // Eye
        if (dizzy) {
            ctx.strokeStyle = '#0F172A';
            ctx.lineWidth = 0.02;
            ctx.beginPath();
            ctx.arc(0.13, -0.105, 0.022, 0.2, Math.PI * 1.4);
            ctx.stroke();
        } else {
            circle(0.135, -0.105, 0.02, '#0F172A');
            circle(0.141, -0.112, 0.007, '#FFFFFF');
        }

        // Glowing Rudolph Red Nose!
        if (noseGlow > 0.1) {
            drawGlowingHalos(ctx, 0.23, -0.075, 0.08 * noseGlow, 'rgba(239, 68, 68, 0.72)');
        }
        circle(0.225, -0.075, 0.032, '#EF4444', '#7F1D1D', 0.015);
        circle(0.234, -0.086, 0.01, '#FECACA');

        ctx.restore();
    }

    function drawMiniSanta(ctx, cx, cy, scale, opts, circle) {
        const tilt = Number(opts?.tilt) || 0;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(tilt);
        ctx.scale(scale, scale);

        // Coat body
        ctx.fillStyle = '#DC2626';
        ctx.strokeStyle = '#7F1D1D';
        ctx.lineWidth = 0.022;
        ctx.beginPath();
        ctx.ellipse(0, 0.09, 0.15, 0.145, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Black belt & gold buckle
        ctx.fillStyle = '#0F172A';
        ctx.fillRect(-0.145, 0.085, 0.29, 0.042);
        ctx.strokeStyle = '#FACC15';
        ctx.lineWidth = 0.018;
        ctx.strokeRect(-0.04, 0.078, 0.08, 0.056);

        // Head & fluffy beard
        circle(0, -0.075, 0.108, '#FDBA74', '#78350F', 0.018);
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(0, -0.03, 0.105, 0, Math.PI);
        ctx.fill();
        circle(-0.04, -0.095, 0.016, '#0F172A');
        circle(0.04, -0.095, 0.016, '#0F172A');
        circle(0, -0.07, 0.02, '#EF4444');

        // Santa hat
        ctx.fillStyle = '#DC2626';
        ctx.beginPath();
        ctx.moveTo(-0.11, -0.13);
        ctx.quadraticCurveTo(0, -0.32, 0.14, -0.19);
        ctx.lineTo(0.11, -0.13);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(-0.125, -0.145, 0.25, 0.038);
        circle(0.15, -0.19, 0.032, '#FFFFFF');

        ctx.restore();
    }

    function drawCuteSnowman(ctx, cx, cy, scale, opts, circle) {
        const tilt = Number(opts?.tilt) || 0;
        const hasHat = opts?.hasHat !== false;
        const scarfColor = opts?.scarfColor || '#EF4444';
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(tilt);
        ctx.scale(scale, scale);

        // Snowballs
        circle(0, 0.14, 0.145, '#FFFFFF', '#94A3B8', 0.018);
        circle(0, -0.04, 0.108, '#FFFFFF', '#94A3B8', 0.018);
        // Coal buttons
        circle(0, 0.10, 0.016, '#1E293B');
        circle(0, 0.17, 0.016, '#1E293B');
        // Scarf
        ctx.strokeStyle = scarfColor;
        ctx.lineWidth = 0.038;
        ctx.beginPath();
        ctx.moveTo(-0.09, 0.045);
        ctx.lineTo(0.09, 0.045);
        ctx.stroke();
        // Eyes & Carrot nose
        circle(-0.038, -0.062, 0.015, '#0F172A');
        circle(0.038, -0.062, 0.015, '#0F172A');
        ctx.fillStyle = '#F97316';
        ctx.beginPath();
        ctx.moveTo(0, -0.04);
        ctx.lineTo(0.095, -0.025);
        ctx.lineTo(0, -0.015);
        ctx.closePath();
        ctx.fill();

        // Twig arms
        ctx.strokeStyle = '#78350F';
        ctx.lineWidth = 0.018;
        ctx.beginPath();
        ctx.moveTo(-0.12, 0.09);
        ctx.lineTo(-0.22, 0.02);
        ctx.moveTo(0.12, 0.09);
        ctx.lineTo(0.22, 0.02);
        ctx.stroke();

        if (hasHat) {
            ctx.fillStyle = '#DC2626';
            ctx.beginPath();
            ctx.moveTo(-0.095, -0.13);
            ctx.quadraticCurveTo(0, -0.31, 0.10, -0.16);
            ctx.lineTo(0.095, -0.13);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(-0.11, -0.145, 0.22, 0.034);
            circle(0.105, -0.165, 0.028, '#FFFFFF');
        }
        ctx.restore();
    }

    function drawCutePenguin(ctx, cx, cy, scale, opts, circle) {
        const tilt = Number(opts?.tilt) || 0;
        const flap = Number(opts?.flap) || 0;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(tilt);
        ctx.scale(scale, scale);

        // Flippers
        ctx.fillStyle = '#1E293B';
        for (const side of [-1, 1]) {
            ctx.save();
            ctx.translate(side * 0.12, 0.03);
            ctx.rotate(side * (-0.35 + flap));
            ctx.beginPath();
            ctx.ellipse(0, 0.05, 0.038, 0.10, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }
        // Dark torso
        ctx.fillStyle = '#0F172A';
        ctx.beginPath();
        ctx.ellipse(0, 0.03, 0.135, 0.185, 0, 0, Math.PI * 2);
        ctx.fill();
        // White belly
        ctx.fillStyle = '#F8FAFC';
        ctx.beginPath();
        ctx.ellipse(0, 0.06, 0.095, 0.13, 0, 0, Math.PI * 2);
        ctx.fill();
        // Eyes + Orange beak + feet
        circle(-0.042, -0.065, 0.02, '#FFFFFF');
        circle(0.042, -0.065, 0.02, '#FFFFFF');
        circle(-0.042, -0.065, 0.011, '#0F172A');
        circle(0.042, -0.065, 0.011, '#0F172A');
        ctx.fillStyle = '#F97316';
        ctx.beginPath();
        ctx.moveTo(-0.032, -0.038);
        ctx.lineTo(0.032, -0.038);
        ctx.lineTo(0, -0.004);
        ctx.closePath();
        ctx.fill();
        // Festive scarf
        ctx.strokeStyle = '#EF4444';
        ctx.lineWidth = 0.034;
        ctx.beginPath();
        ctx.moveTo(-0.095, -0.01);
        ctx.lineTo(0.095, -0.01);
        ctx.stroke();
        circle(-0.055, 0.215, 0.034, '#F97316');
        circle(0.055, 0.215, 0.034, '#F97316');

        ctx.restore();
    }

    function drawFestiveTree(ctx, cx, cy, scale, opts, circle) {
        const sway = Number(opts?.sway) || 0;
        const litProgress = clamp01(opts?.litProgress ?? 1);
        const phase = Number(opts?.phase) || 0;
        const shakeAmp = Number(opts?.shakeAmp) || 0;

        ctx.save();
        ctx.translate(cx, cy + 0.26);
        ctx.rotate(sway);
        ctx.translate(0, -0.26);
        ctx.scale(scale, scale);

        // Trunk
        ctx.fillStyle = '#78350F';
        ctx.strokeStyle = '#451A03';
        ctx.lineWidth = 0.018;
        ctx.fillRect(-0.045, 0.16, 0.09, 0.11);
        ctx.strokeRect(-0.045, 0.16, 0.09, 0.11);

        // Three Pine Tiers
        const tiers = [
            { yTop: -0.02, yBot: 0.19, halfW: 0.25, col: '#15803D', rim: '#166534' },
            { yTop: -0.15, yBot: 0.05, halfW: 0.20, col: '#16A34A', rim: '#14532D' },
            { yTop: -0.27, yBot: -0.08, halfW: 0.145, col: '#22C55E', rim: '#15803D' },
        ];
        for (const tr of tiers) {
            ctx.fillStyle = tr.col;
            ctx.strokeStyle = tr.rim;
            ctx.lineWidth = 0.018;
            ctx.beginPath();
            ctx.moveTo(0, tr.yTop);
            ctx.lineTo(tr.halfW, tr.yBot);
            ctx.quadraticCurveTo(0, tr.yBot + 0.035, -tr.halfW, tr.yBot);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            // Fresh snow dusting along lower edge
            ctx.strokeStyle = 'rgba(255,255,255,0.72)';
            ctx.lineWidth = 0.012;
            ctx.beginPath();
            ctx.moveTo(-tr.halfW * 0.85, tr.yBot);
            ctx.quadraticCurveTo(0, tr.yBot + 0.026, tr.halfW * 0.85, tr.yBot);
            ctx.stroke();
        }

        // Fairy light garland wires
        ctx.strokeStyle = litProgress > 0.1 ? 'rgba(250, 204, 21, 0.82)' : 'rgba(71, 85, 105, 0.6)';
        ctx.lineWidth = 0.01;
        for (const gy of [0.10, -0.03, -0.14]) {
            const w = gy > 0 ? 0.19 : (gy > -0.1 ? 0.145 : 0.095);
            ctx.beginPath();
            ctx.moveTo(-w, gy);
            ctx.quadraticCurveTo(0, gy + 0.04, w, gy);
            ctx.stroke();
        }

        // Cascading fairy bulbs from bottom -> top
        const bulbs = [
            // Bottom tier (height 0.0..0.33 threshold)
            { x: -0.14, y: 0.125, col: '#EF4444', thr: 0.05 },
            { x: -0.045, y: 0.14, col: '#FACC15', thr: 0.12 },
            { x: 0.055, y: 0.14, col: '#38BDF8', thr: 0.20 },
            { x: 0.15, y: 0.12, col: '#EC4899', thr: 0.28 },
            // Middle tier (0.33..0.66 threshold)
            { x: -0.11, y: -0.01, col: '#22D3EE', thr: 0.36 },
            { x: 0.0, y: 0.005, col: '#FB923C', thr: 0.44 },
            { x: 0.11, y: -0.015, col: '#EF4444', thr: 0.54 },
            // Top tier (0.66..0.9 threshold)
            { x: -0.065, y: -0.125, col: '#FACC15', thr: 0.66 },
            { x: 0.06, y: -0.125, col: '#A855F7', thr: 0.76 },
        ];

        for (let i = 0; i < bulbs.length; i++) {
            const b = bulbs[i];
            const litAmt = clamp01((litProgress - b.thr) / 0.12);
            const twinkle = litAmt > 0 ? (0.72 + 0.28 * Math.sin(phase * 14 + i * 1.7)) : 0;
            if (litAmt > 0.05) {
                drawGlowingHalos(ctx, b.x, b.y, 0.08 * litAmt * twinkle, b.col);
                circle(b.x, b.y, 0.024, b.col, '#FFFFFF', 0.008);
            } else {
                circle(b.x, b.y, 0.021, '#334155', '#64748B', 0.008);
            }
        }

        // Top Star (lights up at litProgress >= 0.85)
        const starLit = clamp01((litProgress - 0.82) / 0.18);
        if (starLit > 0.05) {
            drawGlowingHalos(ctx, 0, -0.30, 0.14 * starLit, 'rgba(250, 204, 21, 0.85)');
            drawStar(ctx, 0, -0.30, 0.068 * (0.85 + 0.15 * starLit), '#FEF08A', 5, 0.42);
            drawStar(ctx, 0, -0.30, 0.045, '#FACC15', 5, 0.42);
        } else {
            drawStar(ctx, 0, -0.30, 0.052, '#64748B', 5, 0.42);
        }

        // Falling snow dust particles shaken off tree
        if (shakeAmp > 0.08) {
            for (let s = 0; s < 6; s++) {
                const fx = -0.22 + (s / 5) * 0.44 + Math.sin(phase * 9 + s) * 0.03;
                const fy = -0.18 + ((phase * 1.5 + s * 0.17) % 1) * 0.42;
                circle(fx, fy, 0.011, 'rgba(255,255,255,0.85)');
            }
        }

        ctx.restore();
    }

    // ── Word-Swap Marquee Base Helper (renders 202 and animated 6->7 slot) ──
    function drawPrefixSlotRow(ctx, prefix, slotX, rowY, fontPx) {
        if (prefix) {
            drawStyledText(ctx, prefix, slotX - fontPx * 0.72 * (prefix.length * 0.48 + 0.35), rowY, fontPx, '#FEF3C7', '#1E293B', 0.014, 'rgba(250, 204, 21, 0.35)');
        }
    }

    function computeNumeralSlotMetrics(prefix) {
        const len = String(prefix || '').length;
        const fontPx = len >= 3 ? 0.148 : 0.132;
        const slotX = len > 0 ? 0.13 : 0.02;
        const rowY = 0.05;
        return { fontPx, slotX, rowY };
    }

    // ── Main Dispatch Renderer ──
    function drawStoryAnimatedSticker(ctx, kind, t, opts = {}, circle, roundBox) {
        const spec = STORY_ANIM_STICKER_MAP[kind];
        if (!spec || !ctx) return false;

        const safeCircle = circle || ((x, y, r, fill, stroke, lw = 0.015) => {
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            if (fill) { ctx.fillStyle = fill; ctx.fill(); }
            if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
        });
        const safeRoundBox = roundBox || ((x, y, w, h, r = 0, fill = null, stroke = null, lw = 0.015) => {
            const rr = Array.isArray(r) ? r : [r, r, r, r];
            const [rtl = 0, rtr = 0, rbr = 0, rbl = 0] = rr;
            ctx.beginPath();
            ctx.moveTo(x + rtl, y);
            ctx.lineTo(x + w - rtr, y);
            ctx.quadraticCurveTo(x + w, y, x + w, y + rtr);
            ctx.lineTo(x + w, y + h - rbr);
            ctx.quadraticCurveTo(x + w, y + h, x + w - rbr, y + h);
            ctx.lineTo(x + rbl, y + h);
            ctx.quadraticCurveTo(x, y + h, x, y + h - rbl);
            ctx.lineTo(x, y + rtl);
            ctx.quadraticCurveTo(x, y, x + rtl, y);
            ctx.closePath();
            if (fill) { ctx.fillStyle = fill; ctx.fill(); }
            if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
        });

        const cycle = 4.0;
        const isStaticSnap = Boolean(opts?.thumbnail || opts?.pausedPreview);
        const p = isStaticSnap ? 0.74 : (((Math.max(0, Number(t) || 0)) % cycle) / cycle);
        const phase = isStaticSnap ? 0.74 : (Number(t) || 0);

        switch (kind) {
            case 'story_rabbit_swap_67': {
                const { prefix, oldTail, newTail } = splitSwapPair(opts, spec);
                const { fontPx, slotX, rowY } = computeNumeralSlotMetrics(prefix);
                drawSnowGround(ctx, 0.34, 0.86, safeCircle);
                drawPrefixSlotRow(ctx, prefix, slotX, rowY, fontPx);

                // Phase breakdown:
                // 0.00-0.22 bunny hops in from right
                // 0.22-0.46 bunny yanks oldTail ('6') off & tosses it away
                // 0.46-0.70 bunny carries golden newTail ('7') & slams it into slot
                // 0.70-1.00 celebratory hop + glowing 2027 sparkles!
                const hopInP = easeOutCubic(seg(p, 0.0, 0.22));
                const yankP = easeInOutCubic(seg(p, 0.22, 0.46));
                const placeP = easeOutBack(seg(p, 0.46, 0.70));
                const cheerP = seg(p, 0.70, 1.0);

                // Old digit '6'
                if (p < 0.48) {
                    const dropY = yankP > 0 ? Math.pow(yankP, 1.4) * 0.32 : 0;
                    const dropX = yankP * -0.18;
                    const oldScale = 1 - yankP * 0.45;
                    ctx.save();
                    ctx.translate(slotX + dropX, rowY + dropY);
                    ctx.rotate(-yankP * 1.45);
                    ctx.scale(oldScale, oldScale);
                    ctx.globalAlpha = 1 - seg(yankP, 0.55, 1.0);
                    drawStyledText(ctx, oldTail, 0, 0, fontPx, '#FCA5A5', '#7F1D1D', 0.014, null);
                    ctx.restore();
                }

                // New digit '7'
                if (p >= 0.44) {
                    const dropOffset = (1 - Math.min(1, placeP)) * -0.22;
                    const popScale = p < 0.72 ? (0.4 + 0.65 * Math.min(1.12, placeP)) : (1 + Math.sin(cheerP * Math.PI * 4) * 0.04);
                    ctx.save();
                    ctx.translate(slotX, rowY + dropOffset);
                    ctx.scale(popScale, popScale);
                    drawStyledText(ctx, newTail, 0, 0, fontPx * 1.08, '#FACC15', '#78350F', 0.016, 'rgba(250, 204, 21, 0.85)');
                    ctx.restore();
                }

                // Impact burst + sparkles on payoff
                if (p >= 0.62) {
                    drawSparkleField(ctx, slotX, rowY - 0.02, 0.24, p, ['#FEF08A', '#FFFFFF', '#F59E0B'], 8, 2);
                }

                // Bunny position
                const bunnyX = 0.44 - hopInP * 0.16 + (p > 0.70 ? Math.sin(cheerP * Math.PI * 2) * 0.02 : -yankP * 0.05);
                const bunnyY = 0.14 - Math.abs(Math.sin(p * Math.PI * 6)) * 0.045 - (cheerP > 0 ? Math.abs(Math.sin(cheerP * Math.PI * 3)) * 0.06 : 0);
                const reach = p < 0.46 ? -0.45 * yankP : (p < 0.70 ? -0.9 + placeP * 0.6 : -0.4);
                drawCuteBunny(ctx, bunnyX, bunnyY, 0.72, {
                    earWave: Math.sin(phase * 7) * 0.12,
                    happy: p >= 0.68,
                    tilt: (p >= 0.22 && p <= 0.46) ? -0.14 : (cheerP > 0 ? Math.sin(cheerP * Math.PI * 4) * 0.08 : 0),
                    reachAngle: reach,
                    scarfColor: '#DC2626',
                }, safeCircle);
                break;
            }

            case 'story_rabbit_paint_67': {
                const { prefix, oldTail, newTail } = splitSwapPair(opts, spec);
                const { fontPx, slotX, rowY } = computeNumeralSlotMetrics(prefix);
                drawSnowGround(ctx, 0.34, 0.86, safeCircle);
                drawPrefixSlotRow(ctx, prefix, slotX, rowY, fontPx);

                const eraseP = easeInOutCubic(seg(p, 0.12, 0.44));
                const paintP = easeOutCubic(seg(p, 0.46, 0.78));

                if (p < 0.46) {
                    ctx.save();
                    ctx.globalAlpha = 1 - eraseP;
                    drawStyledText(ctx, oldTail, slotX, rowY, fontPx, '#CBD5E1', '#334155', 0.014, null);
                    ctx.restore();
                }
                if (eraseP > 0.1 && eraseP < 0.95) {
                    safeCircle(slotX, rowY, 0.075 * Math.sin(eraseP * Math.PI), 'rgba(255,255,255,0.85)');
                }
                if (p >= 0.46) {
                    ctx.save();
                    ctx.globalAlpha = clamp01(paintP * 1.25);
                    drawStyledText(ctx, newTail, slotX, rowY, fontPx * 1.08, '#FEF08A', '#92400E', 0.015, 'rgba(245, 158, 11, 0.85)');
                    ctx.restore();
                    drawSparkleField(ctx, slotX, rowY, 0.20, p, ['#FACC15', '#38BDF8', '#FFFFFF'], 7, 5);
                }

                const sweep = Math.sin(p * Math.PI * 6) * 0.45;
                drawCuteBunny(ctx, 0.28, 0.15 - Math.abs(Math.sin(p * Math.PI * 4)) * 0.03, 0.72, {
                    hasBrush: true,
                    reachAngle: p < 0.45 ? -0.3 + sweep : -0.7 + sweep * 0.6,
                    earWave: Math.cos(phase * 6) * 0.14,
                    happy: p >= 0.72,
                    scarfColor: '#16A34A',
                }, safeCircle);
                break;
            }

            case 'story_deer_knock_67': {
                const { prefix, oldTail, newTail } = splitSwapPair(opts, spec);
                const { fontPx, slotX, rowY } = computeNumeralSlotMetrics(prefix);
                drawSnowGround(ctx, 0.34, 0.88, safeCircle);
                drawPrefixSlotRow(ctx, prefix, slotX, rowY, fontPx);

                const chargeP = easeInOutCubic(seg(p, 0.08, 0.38));
                const flyP = easeOutCubic(seg(p, 0.36, 0.70));
                const popP = easeOutBack(seg(p, 0.42, 0.74));

                if (p < 0.72) {
                    ctx.save();
                    ctx.translate(slotX + flyP * 0.36, rowY - Math.sin(flyP * Math.PI) * 0.24);
                    ctx.rotate(flyP * 4.2);
                    ctx.globalAlpha = 1 - seg(flyP, 0.5, 1.0);
                    drawStyledText(ctx, oldTail, 0, 0, fontPx, '#FCA5A5', '#7F1D1D', 0.014, null);
                    ctx.restore();
                }

                if (p >= 0.42) {
                    ctx.save();
                    ctx.translate(slotX, rowY + (1 - Math.min(1, popP)) * 0.18);
                    ctx.scale(Math.max(0.2, popP), Math.max(0.2, popP));
                    drawStyledText(ctx, newTail, 0, 0, fontPx * 1.08, '#FACC15', '#78350F', 0.016, 'rgba(250, 204, 21, 0.85)');
                    ctx.restore();
                    drawSparkleField(ctx, slotX, rowY, 0.22, p, ['#FEF08A', '#EF4444', '#FFFFFF'], 7, 3);
                }

                const deerX = p < 0.38 ? (-0.36 + chargeP * 0.34) : (-0.02 - seg(p, 0.38, 0.65) * 0.10);
                const deerY = 0.20 - (p < 0.38 ? Math.abs(Math.sin(chargeP * Math.PI * 3)) * 0.035 : 0);
                drawCuteReindeer(ctx, deerX, deerY, 0.68, {
                    facingRight: true,
                    step: p < 0.38 ? chargeP * 14 : 0,
                    lean: (p > 0.22 && p < 0.42) ? 0.18 : 0,
                    noseGlow: p >= 0.36 ? 1.4 : 0.8,
                }, safeCircle);
                break;
            }

            case 'story_santa_sack_2027': {
                const { prefix, oldTail, newTail } = splitSwapPair(opts, spec);
                const { fontPx, slotX, rowY } = computeNumeralSlotMetrics(prefix);
                drawSnowGround(ctx, 0.35, 0.86, safeCircle);
                drawPrefixSlotRow(ctx, prefix, slotX, rowY, fontPx);

                const suckP = easeInOutCubic(seg(p, 0.14, 0.44));
                const burstP = easeOutBack(seg(p, 0.46, 0.78));

                if (p < 0.48) {
                    const sc = 1 - suckP * 0.75;
                    ctx.save();
                    ctx.translate(slotX + suckP * 0.12, rowY + suckP * 0.12);
                    ctx.scale(sc, sc);
                    ctx.globalAlpha = 1 - suckP;
                    drawStyledText(ctx, oldTail, 0, 0, fontPx, '#F87171', '#7F1D1D', 0.014, null);
                    ctx.restore();
                }

                // Velvet Sack between slot and Santa
                const sackPulse = (p >= 0.38 && p <= 0.56) ? Math.sin((p - 0.38) * 35) * 0.018 : 0;
                ctx.save();
                ctx.translate(0.19, 0.23 + sackPulse);
                ctx.fillStyle = '#B91C1C';
                ctx.strokeStyle = '#FACC15';
                ctx.lineWidth = 0.016;
                ctx.beginPath();
                ctx.ellipse(0, 0.04, 0.085, 0.075, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
                ctx.restore();

                if (p >= 0.46) {
                    const lift = (1 - Math.min(1, burstP)) * 0.18;
                    ctx.save();
                    ctx.translate(slotX, rowY + lift);
                    ctx.scale(Math.max(0.25, burstP), Math.max(0.25, burstP));
                    drawStyledText(ctx, newTail, 0, 0, fontPx * 1.1, '#FEF08A', '#92400E', 0.016, 'rgba(250, 204, 21, 0.9)');
                    ctx.restore();
                    drawSparkleField(ctx, slotX, rowY - 0.04, 0.24, p, ['#FACC15', '#4ADE80', '#FFFFFF'], 9, 4);
                }

                drawMiniSanta(ctx, 0.29, 0.14 - Math.abs(Math.sin(p * Math.PI * 4)) * 0.025, 0.72, {
                    tilt: (p >= 0.46 && p <= 0.75) ? -0.10 : 0.04,
                }, safeCircle);
                break;
            }

            case 'story_cardinal_swap_67': {
                const { prefix, oldTail, newTail } = splitSwapPair(opts, spec);
                const { fontPx, slotX, rowY } = computeNumeralSlotMetrics(prefix);
                drawSnowGround(ctx, 0.34, 0.86, safeCircle);
                drawPrefixSlotRow(ctx, prefix, slotX, rowY, fontPx);

                const grabP = easeInOutCubic(seg(p, 0.0, 0.42));
                const bringP = easeOutCubic(seg(p, 0.44, 0.82));

                if (p < 0.44) {
                    const carryAway = seg(p, 0.20, 0.44);
                    ctx.save();
                    ctx.translate(slotX - carryAway * 0.46, rowY - carryAway * 0.28);
                    ctx.globalAlpha = 1 - carryAway;
                    drawStyledText(ctx, oldTail, 0, 0, fontPx, '#FCA5A5', '#7F1D1D', 0.014, null);
                    ctx.restore();
                }

                if (p >= 0.44) {
                    const dropY = (1 - bringP) * -0.30;
                    const dropX = (1 - bringP) * 0.26;
                    drawStyledText(ctx, newTail, slotX + dropX, rowY + dropY, fontPx * 1.08, '#FACC15', '#78350F', 0.015, 'rgba(250, 204, 21, 0.85)');
                    if (bringP > 0.7) {
                        drawSparkleField(ctx, slotX, rowY, 0.22, p, ['#FEF08A', '#F43F5E', '#FFFFFF'], 8, 6);
                    }
                }

                // Animated Red Cardinal silhouette flapping
                const birdX = p < 0.44 ? (-0.30 + seg(p, 0, 0.2) * 0.43 - seg(p, 0.2, 0.44) * 0.50) : (0.36 - bringP * 0.14);
                const birdY = (p < 0.44 ? (-0.22 + seg(p, 0, 0.2) * 0.16 - seg(p, 0.2, 0.44) * 0.18) : (-0.26 + bringP * 0.12)) + Math.sin(phase * 10) * 0.025;
                const wingAngle = Math.sin(phase * 22) * 0.65;
                ctx.save();
                ctx.translate(birdX, birdY);
                ctx.scale(p < 0.44 && p >= 0.2 ? -1 : 1, 1);
                ctx.fillStyle = '#DC2626';
                ctx.beginPath();
                ctx.ellipse(0, 0, 0.085, 0.055, -0.15, 0, Math.PI * 2);
                ctx.fill();
                // Crest + wing + beak
                ctx.beginPath();
                ctx.moveTo(0.03, -0.05);
                ctx.lineTo(0.01, -0.105);
                ctx.lineTo(-0.02, -0.045);
                ctx.closePath();
                ctx.fill();
                ctx.save();
                ctx.rotate(wingAngle);
                ctx.fillStyle = '#991B1B';
                ctx.beginPath();
                ctx.ellipse(-0.02, -0.035, 0.055, 0.028, -0.5, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
                ctx.fillStyle = '#F97316';
                ctx.beginPath();
                ctx.moveTo(0.08, -0.02);
                ctx.lineTo(0.13, -0.005);
                ctx.lineTo(0.08, 0.015);
                ctx.closePath();
                ctx.fill();
                ctx.restore();
                break;
            }

            case 'story_snowman_roll_2027': {
                const { prefix, oldTail, newTail } = splitSwapPair(opts, spec);
                const { fontPx, slotX, rowY } = computeNumeralSlotMetrics(prefix);
                drawSnowGround(ctx, 0.34, 0.88, safeCircle);
                drawPrefixSlotRow(ctx, prefix, slotX, rowY, fontPx);

                const rollP = easeInOutCubic(seg(p, 0.14, 0.68));
                if (rollP < 0.45) {
                    drawStyledText(ctx, oldTail, slotX, rowY, fontPx, '#CBD5E1', '#334155', 0.014, null);
                } else {
                    const reveal = easeOutBack(seg(rollP, 0.45, 0.90));
                    ctx.save();
                    ctx.translate(slotX, rowY);
                    ctx.scale(reveal, reveal);
                    drawStyledText(ctx, newTail, 0, 0, fontPx * 1.08, '#FACC15', '#0E7490', 0.015, 'rgba(56, 189, 248, 0.78)');
                    ctx.restore();
                    drawSparkleField(ctx, slotX, rowY, 0.22, p, ['#E0F2FE', '#FEF08A', '#FFFFFF'], 8, 7);
                }

                // Rolling snowball
                if (p >= 0.10 && p <= 0.72) {
                    const bx = -0.08 + rollP * 0.34;
                    const by = 0.18;
                    ctx.save();
                    ctx.translate(bx, by);
                    ctx.rotate(rollP * Math.PI * 3);
                    safeCircle(0, 0, 0.075, '#FFFFFF', '#BAE6FD', 0.016);
                    safeCircle(-0.025, -0.02, 0.015, '#E0F2FE');
                    ctx.restore();
                }

                drawCuteSnowman(ctx, -0.28 + Math.sin(rollP * Math.PI) * 0.10, 0.14, 0.68, {
                    tilt: Math.sin(phase * 4) * 0.06,
                    hasHat: true,
                    scarfColor: '#0EA5E9',
                }, safeCircle);
                break;
            }

            case 'story_penguin_slide_2027': {
                const { prefix, oldTail, newTail } = splitSwapPair(opts, spec);
                const { fontPx, slotX, rowY } = computeNumeralSlotMetrics(prefix);
                drawSnowGround(ctx, 0.34, 0.88, safeCircle);
                drawPrefixSlotRow(ctx, prefix, slotX, rowY, fontPx);

                const slideP = easeOutCubic(seg(p, 0.08, 0.45));
                const shatterP = easeOutCubic(seg(p, 0.42, 0.72));
                const shineP = seg(p, 0.50, 1.0);

                if (p < 0.46) {
                    drawStyledText(ctx, oldTail, slotX, rowY, fontPx, '#93C5FD', '#1E3A8A', 0.014, null);
                } else {
                    if (shatterP < 0.9) {
                        for (let k = 0; k < 5; k++) {
                            const ka = (k / 5) * Math.PI * 2;
                            safeCircle(slotX + Math.cos(ka) * shatterP * 0.18, rowY + Math.sin(ka) * shatterP * 0.16, 0.018 * (1 - shatterP), '#BAE6FD');
                        }
                    }
                    const sc = easeOutBack(seg(p, 0.46, 0.72));
                    ctx.save();
                    ctx.translate(slotX, rowY);
                    ctx.scale(Math.max(0.25, sc), Math.max(0.25, sc));
                    drawStyledText(ctx, newTail, 0, 0, fontPx * 1.1, '#FDE047', '#0369A1', 0.016, 'rgba(34, 211, 238, 0.88)');
                    ctx.restore();
                    drawSparkleField(ctx, slotX, rowY, 0.22, p, ['#67E8F9', '#FEF08A', '#FFFFFF'], 7, 8);
                }

                const pX = -0.36 + slideP * 0.28 + (p >= 0.45 ? Math.sin(shineP * Math.PI * 4) * 0.02 : 0);
                drawCutePenguin(ctx, pX, 0.16 - (p >= 0.55 ? Math.abs(Math.sin(shineP * Math.PI * 3)) * 0.04 : 0), 0.70, {
                    tilt: p < 0.45 ? 0.55 * (1 - seg(p, 0.35, 0.45)) : 0,
                    flap: p >= 0.55 ? Math.sin(phase * 18) * 0.55 : 0.2,
                }, safeCircle);
                break;
            }

            case 'story_train_banner_2027': {
                const fromTxt = String(opts?.from || spec.from || '2026');
                const toTxt = String(opts?.to || spec.to || '2027');
                const chugX = -0.18 + easeInOutCubic(seg(p, 0.0, 0.6)) * 0.14;
                const flipP = easeInOutCubic(seg(p, 0.35, 0.68));
                const showNew = flipP >= 0.5;

                // Track rails
                ctx.strokeStyle = '#64748B';
                ctx.lineWidth = 0.016;
                ctx.beginPath();
                ctx.moveTo(-0.44, 0.28);
                ctx.lineTo(0.44, 0.28);
                ctx.stroke();

                ctx.save();
                ctx.translate(chugX, 0);

                // Steam puffs
                for (let sp = 0; sp < 4; sp++) {
                    const lift = ((phase * 0.7 + sp * 0.25) % 1);
                    safeCircle(-0.18 - lift * 0.16, -0.09 - lift * 0.20, 0.022 + lift * 0.032, `rgba(255,255,255,${0.8 - lift * 0.7})`);
                }

                // Engine cab
                safeRoundBox(-0.24, 0.05, 0.22, 0.16, 0.03, '#DC2626', '#7F1D1D', 0.015);
                safeRoundBox(-0.08, -0.03, 0.09, 0.09, 0.02, '#B91C1C', '#7F1D1D', 0.015);
                safeRoundBox(-0.21, -0.06, 0.045, 0.11, 0.015, '#1E293B', '#FACC15', 0.012);
                for (const wx of [-0.18, -0.07]) {
                    safeCircle(wx, 0.23, 0.045, '#FACC15', '#78350F', 0.015);
                }

                // Marquee Trailer Car showing 2026 -> 2027 flip!
                safeRoundBox(0.02, -0.01, 0.36, 0.22, 0.035, '#1E293B', '#FACC15', 0.018);
                for (const wx of [0.10, 0.30]) {
                    safeCircle(wx, 0.23, 0.042, '#FACC15', '#78350F', 0.014);
                }
                const flipScaleY = Math.max(0.1, Math.abs(Math.cos(flipP * Math.PI)));
                ctx.save();
                ctx.translate(0.20, 0.10);
                ctx.scale(1, flipScaleY);
                drawStyledText(ctx, showNew ? toTxt : fromTxt, 0, 0, 0.112, showNew ? '#FEF08A' : '#E2E8F0', '#0F172A', 0.012, showNew ? 'rgba(250, 204, 21, 0.85)' : null);
                ctx.restore();

                if (showNew) {
                    drawSparkleField(ctx, 0.20, 0.0, 0.20, p, ['#FACC15', '#FFFFFF', '#F43F5E'], 7, 9);
                }
                ctx.restore();
                break;
            }

            // ── Part B: 圣诞节带变化创意互动动画 ──
            case 'story_deer_bump_tree_lights': {
                drawSnowGround(ctx, 0.36, 0.90, safeCircle);
                // Choreography:
                // 0.00-0.28 reindeer sprints right toward tree
                // 0.28-0.36 impact bump + shockwave burst
                // 0.36-0.82 tree wobbles with damped spring + bulbs light bottom->top + star blazes!
                // 0.82-1.00 warm illuminated celebration
                const rushP = easeInOutCubic(seg(p, 0.0, 0.30));
                const hitWindow = p >= 0.28;
                const sinceHit = hitWindow ? clamp01((p - 0.28) / 0.56) : 0;
                const litProgress = hitWindow ? easeOutCubic(seg(p, 0.30, 0.78)) : 0;
                const sway = hitWindow ? Math.sin(sinceHit * Math.PI * 5) * Math.exp(-sinceHit * 3.2) * 0.14 : 0;
                const shakeAmp = hitWindow ? Math.exp(-sinceHit * 2.5) : 0;

                drawFestiveTree(ctx, 0.14, -0.02, 1.05, {
                    sway,
                    litProgress,
                    phase,
                    shakeAmp,
                }, safeCircle);

                // Impact spark lines at bump moment (0.28-0.46)
                if (p >= 0.28 && p <= 0.48) {
                    const ringP = seg(p, 0.28, 0.48);
                    ctx.save();
                    ctx.strokeStyle = `rgba(254, 240, 138, ${1 - ringP})`;
                    ctx.lineWidth = 0.016;
                    ctx.beginPath();
                    ctx.arc(-0.02, 0.14, 0.03 + ringP * 0.11, 0, Math.PI * 2);
                    ctx.stroke();
                    ctx.restore();
                    drawStar(ctx, -0.02, 0.14, 0.06 * (1 - ringP * 0.5), '#FEF08A', 6, 0.35);
                }

                // Celebration sparkles around fully-lit tree
                if (litProgress > 0.75) {
                    drawSparkleField(ctx, 0.14, -0.08, 0.30, p, ['#FEF08A', '#EF4444', '#22D3EE', '#FFFFFF'], 9, 10);
                }

                // Reindeer dash -> bonk -> step back proudly
                const recoilP = easeOutCubic(seg(p, 0.30, 0.48));
                const deerX = p < 0.30 ? (-0.37 + rushP * 0.25) : (-0.12 - recoilP * 0.14);
                const deerY = 0.21 - (p < 0.30 ? Math.abs(Math.sin(rushP * Math.PI * 3)) * 0.035 : 0);
                drawCuteReindeer(ctx, deerX, deerY, 0.66, {
                    facingRight: true,
                    step: p < 0.30 ? rushP * 14 : 0,
                    lean: (p > 0.22 && p < 0.34) ? 0.20 : 0,
                    dizzy: p >= 0.30 && p <= 0.46,
                    noseGlow: litProgress > 0.5 ? 1.5 : 0.9,
                }, safeCircle);
                break;
            }

            case 'story_santa_chimney_lights': {
                drawSnowGround(ctx, 0.36, 0.90, safeCircle);
                const diveP = easeInCubic(seg(p, 0.05, 0.42));
                const glowP = easeOutCubic(seg(p, 0.42, 0.80));

                // Chimney & Cottage House
                safeRoundBox(-0.24, -0.02, 0.48, 0.36, 0.025, '#991B1B', '#450A0A', 0.016);
                // Chimney
                safeRoundBox(0.08, -0.24, 0.11, 0.18, 0.01, '#B91C1C', '#450A0A', 0.015);
                // Snowy pitched roof
                ctx.fillStyle = '#F8FAFC';
                ctx.strokeStyle = '#94A3B8';
                ctx.lineWidth = 0.016;
                ctx.beginPath();
                ctx.moveTo(-0.30, -0.01);
                ctx.lineTo(0, -0.24);
                ctx.lineTo(0.30, -0.01);
                ctx.closePath();
                ctx.fill();
                ctx.stroke();

                // Windows transition dark -> glowing warm gold!
                for (const wx of [-0.14, 0.10]) {
                    const winCol = glowP > 0.1 ? '#FDE047' : '#1E293B';
                    if (glowP > 0.1) {
                        drawGlowingHalos(ctx, wx, 0.14, 0.11 * glowP, 'rgba(250, 204, 21, 0.78)');
                    }
                    safeRoundBox(wx - 0.055, 0.08, 0.11, 0.11, 0.015, winCol, '#78350F', 0.014);
                }

                // Door + lit wreath
                safeRoundBox(-0.045, 0.18, 0.09, 0.16, 0.015, '#78350F', '#451A03', 0.014);
                safeCircle(0, 0.24, 0.03, '#16A34A', glowP > 0.3 ? '#EF4444' : '#14532D', 0.012);

                // Santa boots diving down chimney (0.00-0.44)
                if (p < 0.45) {
                    const sy = -0.38 + diveP * 0.18;
                    drawMiniSanta(ctx, 0.135, sy, 0.42, { tilt: 0.1 }, safeCircle);
                }

                // Warm heart-smoke puffs rising from chimney after Santa lands!
                if (p >= 0.42) {
                    for (let k = 0; k < 4; k++) {
                        const m = ((phase * 0.6 + k * 0.25) % 1);
                        safeCircle(0.135 + Math.sin(m * 6) * 0.03, -0.27 - m * 0.18, 0.02 + m * 0.022, `rgba(254, 240, 138, ${0.85 - m * 0.75})`);
                    }
                    drawSparkleField(ctx, 0, 0.06, 0.32, p, ['#FEF08A', '#F97316', '#FFFFFF'], 8, 11);
                }
                break;
            }

            case 'story_snowman_magic_hat': {
                drawSnowGround(ctx, 0.35, 0.86, safeCircle);
                const hatDrop = easeOutBack(seg(p, 0.10, 0.46));
                const magicGlow = easeOutCubic(seg(p, 0.44, 0.80));

                if (magicGlow > 0.05) {
                    drawGlowingHalos(ctx, 0, 0.02, 0.34 * magicGlow, 'rgba(56, 189, 248, 0.55)');
                }

                // Snowman (hatless until hat lands)
                drawCuteSnowman(ctx, 0, 0.10, 0.92, {
                    hasHat: false,
                    tilt: magicGlow > 0.2 ? Math.sin(phase * 5) * 0.08 : 0,
                    scarfColor: magicGlow > 0.2 ? '#DC2626' : '#64748B',
                }, safeCircle);

                // Floating magical Santa hat descending onto head
                const hatY = -0.34 + hatDrop * 0.24;
                ctx.save();
                ctx.translate(0, hatY);
                ctx.fillStyle = '#DC2626';
                ctx.beginPath();
                ctx.moveTo(-0.09, 0.02);
                ctx.quadraticCurveTo(0, -0.16, 0.10, -0.01);
                ctx.lineTo(0.09, 0.02);
                ctx.closePath();
                ctx.fill();
                ctx.fillStyle = '#FFFFFF';
                ctx.fillRect(-0.105, 0, 0.21, 0.032);
                safeCircle(0.105, -0.015, 0.026, '#FFFFFF');
                ctx.restore();

                if (magicGlow > 0.1) {
                    drawSparkleField(ctx, 0, 0, 0.32, p, ['#38BDF8', '#FEF08A', '#FFFFFF'], 10, 12);
                }
                break;
            }

            case 'story_gift_box_explode_joy': {
                drawSnowGround(ctx, 0.35, 0.82, safeCircle);
                const wiggle = p < 0.36 ? Math.sin(p * 65) * 0.08 : 0;
                const popP = easeOutBack(seg(p, 0.36, 0.72));

                // Box Base
                ctx.save();
                ctx.translate(0, 0.14);
                ctx.rotate(wiggle);
                safeRoundBox(-0.15, -0.09, 0.30, 0.22, 0.025, '#DC2626', '#7F1D1D', 0.016);
                ctx.fillStyle = '#16A34A';
                ctx.fillRect(-0.03, -0.09, 0.06, 0.22);
                // Box Lid pops up
                const lidY = -0.11 - popP * 0.16;
                const lidRot = -popP * 0.32;
                ctx.save();
                ctx.translate(0, lidY);
                ctx.rotate(lidRot);
                safeRoundBox(-0.165, -0.04, 0.33, 0.065, 0.02, '#EF4444', '#7F1D1D', 0.016);
                ctx.fillStyle = '#FACC15';
                ctx.fillRect(-0.032, -0.04, 0.064, 0.065);
                ctx.restore();
                ctx.restore();

                // Miniature Glowing Christmas Tree + Stars Popping Out!
                if (p >= 0.36) {
                    const outScale = Math.max(0.1, popP * 0.62);
                    drawFestiveTree(ctx, 0, 0.05 - popP * 0.18, outScale, {
                        litProgress: clamp01(popP * 1.15),
                        phase,
                        sway: Math.sin(phase * 6) * 0.06,
                    }, safeCircle);
                    drawSparkleField(ctx, 0, -0.06, 0.30, p, ['#FACC15', '#EF4444', '#4ADE80', '#FFFFFF'], 10, 13);
                }
                break;
            }

            case 'story_penguin_ring_bells': {
                drawSnowGround(ctx, 0.35, 0.88, safeCircle);
                const bumpP = seg(p, 0.28, 0.90);
                const swing = p >= 0.28 ? Math.sin(bumpP * Math.PI * 6) * Math.exp(-bumpP * 2.2) * 0.42 : 0;

                // Dual Hanging Golden Bells
                for (const bSide of [-1, 1]) {
                    ctx.save();
                    ctx.translate(0.12 + bSide * 0.075, -0.26);
                    ctx.rotate(swing * (bSide === -1 ? 1 : -0.85));
                    if (p >= 0.28) {
                        drawGlowingHalos(ctx, 0, 0.12, 0.14, 'rgba(250, 204, 21, 0.52)');
                    }
                    ctx.fillStyle = '#FACC15';
                    ctx.strokeStyle = '#92400E';
                    ctx.lineWidth = 0.014;
                    ctx.beginPath();
                    ctx.moveTo(-0.04, 0.02);
                    ctx.quadraticCurveTo(-0.08, 0.14, -0.10, 0.16);
                    ctx.lineTo(0.10, 0.16);
                    ctx.quadraticCurveTo(0.08, 0.14, 0.04, 0.02);
                    ctx.closePath();
                    ctx.fill();
                    ctx.stroke();
                    safeCircle(0, 0.175, 0.022, '#FEF08A', '#92400E', 0.01);
                    ctx.restore();
                }

                // Glowing Soundwaves on Ring!
                if (p >= 0.28) {
                    const wave = (p - 0.28) * 3;
                    for (let w = 0; w < 2; w++) {
                        const r = ((wave + w * 0.5) % 1) * 0.24 + 0.06;
                        ctx.save();
                        ctx.strokeStyle = `rgba(250, 204, 21, ${Math.max(0, 0.85 - r * 2.4)})`;
                        ctx.lineWidth = 0.012;
                        ctx.beginPath();
                        ctx.arc(0.12, -0.12, r, -0.6, 0.9);
                        ctx.stroke();
                        ctx.restore();
                    }
                    drawSparkleField(ctx, 0.12, -0.14, 0.26, p, ['#FEF08A', '#38BDF8', '#FFFFFF'], 7, 14);
                }

                // Skating Penguin bumping bell rope
                const skateX = p < 0.30 ? (-0.36 + easeInOutCubic(seg(p, 0, 0.30)) * 0.30) : (-0.06 - seg(p, 0.30, 0.65) * 0.16);
                drawCutePenguin(ctx, skateX, 0.15, 0.68, {
                    tilt: p < 0.30 ? 0.18 : -0.06,
                    flap: p >= 0.28 ? Math.sin(phase * 20) * 0.55 : 0.1,
                }, safeCircle);
                break;
            }

            case 'story_angel_wand_starlight': {
                drawSnowGround(ctx, 0.35, 0.88, safeCircle);
                const sweepP = easeInOutCubic(seg(p, 0.14, 0.80));
                drawFestiveTree(ctx, 0.12, -0.01, 0.98, {
                    litProgress: sweepP,
                    phase,
                    sway: 0,
                }, safeCircle);

                // Flying Winged Angel
                const ax = -0.25 + Math.sin(p * Math.PI) * 0.06;
                const ay = -0.14 + Math.cos(phase * 5) * 0.03;
                ctx.save();
                ctx.translate(ax, ay);
                // Glowing Halo + Feathered Wings
                ctx.strokeStyle = '#FEF08A';
                ctx.lineWidth = 0.014;
                ctx.beginPath();
                ctx.ellipse(0, -0.11, 0.052, 0.016, 0, 0, Math.PI * 2);
                ctx.stroke();
                ctx.fillStyle = 'rgba(248, 250, 252, 0.92)';
                const flap = Math.sin(phase * 14) * 0.25;
                ctx.save();
                ctx.rotate(-0.3 + flap);
                ctx.beginPath();
                ctx.ellipse(-0.08, -0.01, 0.085, 0.04, -0.35, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
                // Gown & Head
                ctx.fillStyle = '#F8FAFC';
                ctx.beginPath();
                ctx.moveTo(0, -0.02);
                ctx.lineTo(0.085, 0.17);
                ctx.lineTo(-0.085, 0.17);
                ctx.closePath();
                ctx.fill();
                safeCircle(0, -0.055, 0.052, '#FDE68A');
                // Wand sweeping golden stardust trail
                ctx.strokeStyle = '#F59E0B';
                ctx.lineWidth = 0.014;
                ctx.beginPath();
                ctx.moveTo(0.04, 0.03);
                ctx.lineTo(0.19, -0.03 + Math.sin(sweepP * Math.PI * 2) * 0.04);
                ctx.stroke();
                drawStar(ctx, 0.19, -0.03 + Math.sin(sweepP * Math.PI * 2) * 0.04, 0.04, '#FEF08A', 5, 0.4);
                ctx.restore();

                if (sweepP > 0.25) {
                    drawSparkleField(ctx, 0.12, -0.04, 0.28, p, ['#FEF08A', '#FFFFFF', '#BAE6FD'], 9, 15);
                }
                break;
            }

            case 'story_fireplace_stocking_pop': {
                // Warm mantel shelf + puffed red knit stocking bursting with candy & stars
                const puff = 1 + Math.sin(seg(p, 0.10, 0.44) * Math.PI) * 0.20;
                const popP = easeOutBack(seg(p, 0.40, 0.78));

                // Mantel wood ledge
                safeRoundBox(-0.34, -0.25, 0.68, 0.055, 0.02, '#92400E', '#451A03', 0.015);
                // Knit Stocking
                ctx.save();
                ctx.translate(0, -0.02);
                ctx.scale(puff, 1 / Math.sqrt(puff));
                ctx.fillStyle = '#DC2626';
                ctx.strokeStyle = '#7F1D1D';
                ctx.lineWidth = 0.016;
                ctx.beginPath();
                ctx.moveTo(-0.08, -0.17);
                ctx.lineTo(0.08, -0.17);
                ctx.lineTo(0.08, 0.08);
                ctx.quadraticCurveTo(0.08, 0.22, -0.08, 0.22);
                ctx.quadraticCurveTo(-0.19, 0.22, -0.17, 0.12);
                ctx.quadraticCurveTo(-0.15, 0.04, -0.08, 0.04);
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
                safeRoundBox(-0.095, -0.195, 0.19, 0.065, 0.02, '#FFFFFF', '#CBD5E1', 0.014);
                ctx.restore();

                // Candy cane + Gift Stars popping out from top of stocking!
                if (p >= 0.40) {
                    ctx.save();
                    ctx.translate(0, -0.22 - popP * 0.10);
                    ctx.rotate(0.28);
                    ctx.strokeStyle = '#EF4444';
                    ctx.lineWidth = 0.026;
                    ctx.beginPath();
                    ctx.moveTo(-0.03, 0.09);
                    ctx.lineTo(-0.03, -0.04);
                    ctx.arc(0.015, -0.04, 0.045, Math.PI, 0);
                    ctx.stroke();
                    ctx.restore();
                    drawSparkleField(ctx, 0, -0.22, 0.26, p, ['#FEF08A', '#FB7185', '#4ADE80'], 8, 16);
                }
                break;
            }

            case 'story_candle_match_ignite': {
                drawSnowGround(ctx, 0.35, 0.86, safeCircle);
                const candles = [
                    { x: -0.19, h: 0.22, col: '#DC2626', thr: 0.18 },
                    { x: 0.0, h: 0.30, col: '#16A34A', thr: 0.42 },
                    { x: 0.19, h: 0.24, col: '#EAB308', thr: 0.66 },
                ];

                for (const c of candles) {
                    const topY = 0.28 - c.h;
                    safeRoundBox(c.x - 0.055, topY, 0.11, c.h, 0.016, c.col, '#1E293B', 0.014);
                    // Wax drip rim
                    safeRoundBox(c.x - 0.055, topY, 0.11, 0.035, 0.014, '#FFFFFF');
                    // Wick
                    ctx.strokeStyle = '#1E293B';
                    ctx.lineWidth = 0.01;
                    ctx.beginPath();
                    ctx.moveTo(c.x, topY);
                    ctx.lineTo(c.x, topY - 0.035);
                    ctx.stroke();

                    const litAmt = clamp01((p - c.thr) / 0.10);
                    if (litAmt > 0.05) {
                        const fy = topY - 0.065;
                        const flicker = Math.sin(phase * 18 + c.x * 10) * 0.008;
                        drawGlowingHalos(ctx, c.x, fy, 0.14 * litAmt, 'rgba(250, 204, 21, 0.72)');
                        ctx.fillStyle = '#F97316';
                        ctx.beginPath();
                        ctx.ellipse(c.x + flicker, fy, 0.025 * litAmt, 0.052 * litAmt, 0, 0, Math.PI * 2);
                        ctx.fill();
                        ctx.fillStyle = '#FEF08A';
                        ctx.beginPath();
                        ctx.ellipse(c.x + flicker * 0.5, fy + 0.008, 0.013 * litAmt, 0.030 * litAmt, 0, 0, Math.PI * 2);
                        ctx.fill();
                    }
                }

                // Sweeping glowing matchstick moving across wicks 1 -> 2 -> 3
                if (p < 0.78) {
                    const mSweep = easeInOutCubic(seg(p, 0.05, 0.74));
                    const mx = -0.28 + mSweep * 0.54;
                    const my = -0.08 - Math.sin(mSweep * Math.PI * 3) * 0.04;
                    ctx.save();
                    ctx.strokeStyle = '#D97706';
                    ctx.lineWidth = 0.016;
                    ctx.beginPath();
                    ctx.moveTo(mx + 0.12, my - 0.06);
                    ctx.lineTo(mx, my);
                    ctx.stroke();
                    safeCircle(mx, my, 0.024, '#FEF08A', '#F97316', 0.012);
                    ctx.restore();
                } else {
                    drawSparkleField(ctx, 0, -0.10, 0.30, p, ['#FEF08A', '#F97316', '#FFFFFF'], 8, 17);
                }
                break;
            }

            // ── Part C: FB Reel 1845816586504454 Dot-Matrix Gold Calendar / Date / Cupped Hands / 2027 ──
            case 'story_fb_calendar_flip_2027': {
                const drawFlapTile = (tx, ty, tw, th, labelTxt, lit = true, flipAmt = 0) => {
                    ctx.save();
                    ctx.translate(tx, ty);
                    // Top calendar hanger rings
                    ctx.strokeStyle = 'rgba(226, 232, 240, 0.72)';
                    ctx.lineWidth = 0.011;
                    for (const rx of [-tw * 0.25, tw * 0.25]) {
                        ctx.beginPath();
                        ctx.arc(rx, -th * 0.52, 0.018, 0, Math.PI * 2);
                        ctx.stroke();
                    }
                    // Dark halftone card backing
                    safeRoundBox(-tw / 2, -th / 2, tw, th, 0.022, 'rgba(11, 14, 22, 0.90)', lit ? 'rgba(250, 204, 21, 0.85)' : 'rgba(148, 163, 184, 0.65)', 0.011);
                    // Perforated stipple dots along card corners
                    for (const dx of [-tw * 0.36, tw * 0.36]) {
                        for (const dy of [-th * 0.34, th * 0.34]) {
                            safeCircle(dx, dy, 0.0055, 'rgba(250, 204, 21, 0.48)');
                        }
                    }
                    // Split-flap fold animation
                    const ySquash = Math.max(0.12, Math.abs(Math.cos(flipAmt * Math.PI)));
                    ctx.save();
                    ctx.scale(1, ySquash);
                    drawStyledText(ctx, labelTxt, 0, 0.004, Math.min(0.088, tw * 0.44), lit ? '#FDE047' : '#F8FAFC', '#0F172A', 0.008, lit ? 'rgba(250, 204, 21, 0.65)' : null);
                    ctx.restore();
                    // Central horizontal flip seam
                    ctx.strokeStyle = 'rgba(255, 255, 255, 0.30)';
                    ctx.lineWidth = 0.006;
                    ctx.beginPath();
                    ctx.moveTo(-tw * 0.44, 0);
                    ctx.lineTo(tw * 0.44, 0);
                    ctx.stroke();
                    ctx.restore();
                };

                const flipProgress = easeInOutCubic(seg(p, 0.28, 0.56));
                const showConverted = flipProgress >= 0.5;
                const pairFrom = String(opts?.from || '').trim();
                const pairTo = String(opts?.to || '').trim();
                const topTiles = showConverted
                    ? [pairTo ? pairTo.slice(0, 2) : '1', pairTo ? (pairTo.slice(2, 4) || '1') : '1', pairTo ? (pairTo.slice(4) || '11') : '11']
                    : ['JAN', '01', pairFrom || '2027'];

                // Top suspending bar
                ctx.strokeStyle = 'rgba(203, 213, 225, 0.55)';
                ctx.lineWidth = 0.008;
                ctx.beginPath();
                ctx.moveTo(-0.37, -0.35);
                ctx.lineTo(0.37, -0.35);
                ctx.stroke();

                drawFlapTile(-0.23, -0.23, 0.19, 0.18, topTiles[0], !showConverted, flipProgress);
                drawFlapTile(0.00, -0.23, 0.19, 0.18, topTiles[1], true, flipProgress);
                drawFlapTile(0.23, -0.23, 0.20, 0.18, topTiles[2], showConverted, flipProgress);

                // Monthly grid card: JANUARY 2027
                safeRoundBox(-0.35, -0.07, 0.70, 0.38, 0.025, 'rgba(11, 14, 22, 0.88)', 'rgba(250, 204, 21, 0.42)', 0.01);
                drawStyledText(ctx, 'JANUARY 2027', 0, -0.018, 0.056, '#FEF08A', '#0F172A', 0.006, 'rgba(250, 204, 21, 0.45)');

                const wkCols = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
                for (let c = 0; c < 7; c++) {
                    const cx = -0.24 + c * 0.08;
                    const isFri = c === 5;
                    drawStyledText(ctx, wkCols[c], cx, 0.048, 0.036, isFri ? '#FACC15' : '#94A3B8', null, 0, null);
                }

                // Highlight Day 1 (Friday column = idx 5) + subtle day grid rows
                const dayPulse = 1 + Math.sin(phase * 6) * 0.08;
                for (let row = 0; row < 2; row++) {
                    for (let col = 0; col < 7; col++) {
                        const dx = -0.24 + col * 0.08;
                        const dy = 0.115 + row * 0.07;
                        const num = row === 0 ? (col >= 5 ? col - 4 : '') : (col + 3);
                        if (!num) continue;
                        if (num === 1) {
                            drawGlowingHalos(ctx, dx, dy, 0.058 * dayPulse, 'rgba(250, 204, 21, 0.82)');
                            safeCircle(dx, dy, 0.032, 'rgba(250, 204, 21, 0.22)', '#FACC15', 0.01);
                            drawStyledText(ctx, '1', dx, dy + 0.002, 0.044, '#FEF08A', '#0F172A', 0.005, null);
                        } else {
                            drawStyledText(ctx, String(num), dx, dy + 0.002, 0.034, '#CBD5E1', null, 0, null);
                        }
                    }
                }

                const dayLabelAlpha = showConverted ? clamp01(seg(p, 0.50, 0.82)) : 0.45;
                ctx.save();
                ctx.globalAlpha = dayLabelAlpha;
                drawStyledText(ctx, 'DAY 1 OF 31', 0, 0.265, 0.046, '#FACC15', '#0F172A', 0.006, 'rgba(250, 204, 21, 0.55)');
                ctx.restore();

                if (showConverted) {
                    drawSparkleField(ctx, 0.16, 0.115, 0.24, p, ['#FEF08A', '#FFFFFF', '#F59E0B'], 8, 21);
                }
                break;
            }

            case 'story_fb_jan1_1111_calendar': {
                const tickP = easeInOutCubic(seg(p, 0.22, 0.48));
                const rightTime = tickP >= 0.5 ? '11' : '10';
                const squashY = Math.max(0.14, Math.abs(Math.cos(tickP * Math.PI)));

                // Top 11 : 11 split-flap tiles
                for (const [tx, val, sq] of [[-0.14, '11', 1], [0.14, rightTime, squashY]]) {
                    safeRoundBox(tx - 0.095, -0.37, 0.19, 0.14, 0.02, 'rgba(11, 14, 22, 0.90)', 'rgba(250, 204, 21, 0.78)', 0.01);
                    ctx.save();
                    ctx.translate(tx, -0.30);
                    ctx.scale(1, sq);
                    drawStyledText(ctx, val, 0, 0.003, 0.088, '#FDE047', '#0F172A', 0.008, 'rgba(250, 204, 21, 0.70)');
                    ctx.restore();
                }
                drawStyledText(ctx, ':', 0, -0.30, 0.08, '#FACC15', null, 0, null);

                // Dotted sweeping orbit arc when 11:11 locks in
                const arcSweep = easeOutCubic(seg(p, 0.38, 0.85));
                ctx.save();
                ctx.strokeStyle = 'rgba(250, 204, 21, 0.65)';
                ctx.lineWidth = 0.009;
                ctx.setLineDash([0.015, 0.022]);
                ctx.beginPath();
                ctx.arc(0, 0.06, 0.33, -Math.PI * 0.85, -Math.PI * 0.85 + arcSweep * Math.PI * 1.7);
                ctx.stroke();
                ctx.setLineDash([]);
                ctx.restore();

                // Centerpiece JANUARY 1 FRIDAY binder calendar card
                safeRoundBox(-0.24, -0.17, 0.48, 0.50, 0.04, 'rgba(12, 16, 26, 0.92)', 'rgba(250, 204, 21, 0.82)', 0.014);
                for (const rx of [-0.12, 0.12]) {
                    safeRoundBox(rx - 0.018, -0.21, 0.036, 0.07, 0.014, '#1E293B', '#E2E8F0', 0.01);
                }
                drawStyledText(ctx, 'JANUARY', 0, -0.09, 0.056, '#FEF08A', '#0F172A', 0.007, null);
                drawGlowingHalos(ctx, 0, 0.08, 0.16, 'rgba(250, 204, 21, 0.65)');
                // Curved highlight arc behind large 1
                ctx.save();
                ctx.strokeStyle = '#FACC15';
                ctx.lineWidth = 0.012;
                ctx.beginPath();
                ctx.arc(0, 0.08, 0.115, -Math.PI * 0.25, Math.PI * 0.85);
                ctx.stroke();
                ctx.restore();
                drawStyledText(ctx, '1', 0, 0.085, 0.20, '#FDE047', '#78350F', 0.014, 'rgba(250, 204, 21, 0.85)');
                drawStyledText(ctx, 'FRIDAY', 0, 0.255, 0.052, '#67E8F9', '#0F172A', 0.006, 'rgba(34, 211, 238, 0.45)');

                drawSparkleField(ctx, 0, 0.06, 0.30, p, ['#FEF08A', '#67E8F9', '#FFFFFF'], 8, 22);
                break;
            }

            case 'story_fb_hands_cradle_2027': {
                const targetYear = String(opts?.to || spec.to || '2027').trim() || '2027';
                const liftP = easeOutCubic(seg(p, 0.0, 0.36));
                const orbP = easeOutBack(seg(p, 0.18, 0.54));
                const yearP = easeOutBack(seg(p, 0.40, 0.78));

                // Dark ambient radial halo backing so gold stippling stays readable over any video
                drawGlowingHalos(ctx, 0, 0.04, 0.46, 'rgba(15, 23, 42, 0.76)');

                // Draw cupped symmetrical halftone-gold hands
                const handY = (1 - liftP) * 0.10;
                ctx.save();
                ctx.translate(0, handY);
                for (const side of [-1, 1]) {
                    ctx.save();
                    ctx.scale(side, 1);
                    // Wrist & outer cupped palm silhouette
                    ctx.fillStyle = 'rgba(245, 158, 11, 0.22)';
                    ctx.strokeStyle = '#FACC15';
                    ctx.lineWidth = 0.014;
                    ctx.beginPath();
                    ctx.moveTo(0.02, 0.33);
                    ctx.quadraticCurveTo(0.18, 0.30, 0.29, 0.15);
                    ctx.quadraticCurveTo(0.38, 0.02, 0.36, -0.14);
                    ctx.quadraticCurveTo(0.32, -0.18, 0.27, -0.05);
                    ctx.quadraticCurveTo(0.22, 0.08, 0.13, 0.17);
                    ctx.quadraticCurveTo(0.06, 0.22, 0.01, 0.23);
                    ctx.closePath();
                    ctx.fill();
                    ctx.stroke();

                    // Gold halftone stippling dots along palm contour
                    for (let d = 0; d < 10; d++) {
                        const tDot = d / 9;
                        const dx = 0.06 + tDot * 0.27;
                        const dy = 0.25 - Math.pow(tDot, 1.35) * 0.34;
                        safeCircle(dx, dy, 0.0085 - tDot * 0.002, '#FEF08A');
                        safeCircle(dx - 0.025, dy + 0.035, 0.006, 'rgba(250, 204, 21, 0.7)');
                    }
                    ctx.restore();
                }
                ctx.restore();

                // Luminous Golden Orb resting centered between the cupped palms
                if (orbP > 0.05) {
                    const orbR = 0.072 * Math.min(1.1, orbP);
                    drawGlowingHalos(ctx, 0, 0.06, 0.24 * orbP, 'rgba(250, 204, 21, 0.88)');
                    safeCircle(0, 0.06, orbR, '#FEF08A', '#F59E0B', 0.01);
                    safeCircle(-0.018, 0.042, orbR * 0.38, '#FFFFFF');
                }

                // Glowing '2027' cradling inside the fingertips above the orb
                if (p >= 0.38) {
                    const popScale = Math.max(0.2, Math.min(1.12, yearP));
                    ctx.save();
                    ctx.translate(0, -0.15 - (1 - Math.min(1, yearP)) * 0.08);
                    ctx.scale(popScale, popScale);
                    drawStyledText(ctx, targetYear, 0, 0, 0.165, '#FDE047', '#78350F', 0.015, 'rgba(250, 204, 21, 0.92)');
                    ctx.restore();
                    drawSparkleField(ctx, 0, -0.05, 0.34, p, ['#FEF08A', '#FFFFFF', '#F59E0B'], 10, 23);
                }
                break;
            }

            case 'story_fb_math_2027_11': {
                drawGlowingHalos(ctx, 0, 0.02, 0.45, 'rgba(11, 14, 22, 0.82)');
                // Top miniature [1] [1] [2027] split-flap date bar matching Reel 1845816586504454
                const hdrTiles = [
                    { x: -0.16, w: 0.11, txt: '1' },
                    { x: -0.03, w: 0.11, txt: '1' },
                    { x: 0.14, w: 0.19, txt: '2027' },
                ];
                for (const ht of hdrTiles) {
                    safeRoundBox(ht.x - ht.w / 2, -0.34, ht.w, 0.115, 0.016, 'rgba(15, 23, 42, 0.92)', 'rgba(250, 204, 21, 0.78)', 0.009);
                    drawStyledText(ctx, ht.txt, ht.x, -0.28, 0.058, '#FDE047', '#0F172A', 0.006, null);
                }

                // Sequential kinetic equation: 2 + 0 + 2 + 7 = 11
                const tokens = [
                    { txt: '2', x: -0.30, thr: 0.05, gold: true },
                    { txt: '+', x: -0.20, thr: 0.12, gold: false },
                    { txt: '0', x: -0.10, thr: 0.19, gold: true },
                    { txt: '+', x: 0.00, thr: 0.26, gold: false },
                    { txt: '2', x: 0.10, thr: 0.33, gold: true },
                    { txt: '+', x: 0.20, thr: 0.40, gold: false },
                    { txt: '7', x: 0.30, thr: 0.47, gold: true },
                ];
                for (const tk of tokens) {
                    const reveal = easeOutBack(seg(p, tk.thr, tk.thr + 0.16));
                    if (reveal <= 0.05) continue;
                    ctx.save();
                    ctx.translate(tk.x, -0.04);
                    ctx.scale(reveal, reveal);
                    drawStyledText(ctx, tk.txt, 0, 0, tk.gold ? 0.135 : 0.095, tk.gold ? '#FDE047' : '#CBD5E1', '#0F172A', 0.01, tk.gold ? 'rgba(250, 204, 21, 0.72)' : null);
                    ctx.restore();
                }

                // '= 11' grand glowing reveal
                const eqP = easeOutBack(seg(p, 0.56, 0.84));
                if (eqP > 0.05) {
                    ctx.save();
                    ctx.translate(0, 0.18);
                    ctx.scale(eqP, eqP);
                    drawStyledText(ctx, '= 11', 0, 0, 0.175, '#FEF08A', '#78350F', 0.014, 'rgba(250, 204, 21, 0.90)');
                    ctx.restore();
                    drawSparkleField(ctx, 0, 0.16, 0.28, p, ['#FEF08A', '#FFFFFF', '#F59E0B'], 9, 24);
                }
                break;
            }

            case 'story_envelope_card_xmas':
            case 'story_envelope_card_faith':
            case 'story_envelope_card_2027': {
                const mode = kind === 'story_envelope_card_faith'
                    ? 'faith'
                    : (kind === 'story_envelope_card_2027' ? 'nye' : 'xmas');
                const phase = opts && opts.thumbnail ? 0.78 : p;

                const flyU = easeInOutCubic(seg(phase, 0.0, 0.30));
                const popU = seg(phase, 0.28, 0.46);
                const openU = easeOutCubic(seg(phase, 0.42, 0.72));
                const riseU = easeOutBack(seg(phase, 0.50, 0.84));

                const evalCurve = (u) => {
                    const omt = 1 - u;
                    const x = omt * omt * omt * 0.36 + 3 * omt * omt * u * (-0.28) + 3 * omt * u * u * (-0.16) + u * u * u * 0.0;
                    const y = omt * omt * omt * (-0.34) + 3 * omt * omt * u * (-0.16) + 3 * omt * u * u * 0.16 + u * u * u * 0.15;
                    return { x, y };
                };

                // 1) Golden S-curve comet stardust trail behind flying envelope
                if (phase < 0.52 || (opts && opts.thumbnail)) {
                    const trailHead = (opts && opts.thumbnail) ? 0.96 : flyU;
                    const trailAlpha = (opts && opts.thumbnail) ? 0.52 : clamp01(1 - seg(phase, 0.30, 0.52));
                    const steps = 14;
                    for (let i = 0; i < steps; i++) {
                        const f = i / steps;
                        const u = Math.max(0, trailHead - f * 0.65);
                        const pt = evalCurve(u);
                        const a = trailAlpha * (1 - f) * 0.85;
                        if (a <= 0.02) continue;
                        safeCircle(pt.x, pt.y, (0.042 * (1 - f * 0.7)), `rgba(253, 224, 71, ${(a * 0.55).toFixed(3)})`);
                        drawStar(ctx, pt.x + Math.sin(i * 2.1) * 0.025, pt.y + Math.cos(i * 1.7) * 0.02, 0.022 * (1 - f * 0.55), '#FEF08A', 4, 0.34);
                    }
                }

                // Envelope position & scale
                const ptNow = evalCurve(flyU);
                const envCx = phase <= 0.30 ? ptNow.x : 0;
                const envCy = (phase <= 0.30 ? ptNow.y : 0.15) + openU * 0.06;
                const envScale = phase <= 0.30 ? (0.34 + 0.66 * flyU) : 1.0;
                const envRot = phase <= 0.30 ? (-0.36 * (1 - flyU)) : (Math.sin(phase * Math.PI * 2) * 0.02);

                const envW = 0.66;
                const envH = 0.42;
                const left = -envW * 0.5;
                const right = envW * 0.5;
                const top = -envH * 0.5;
                const bottom = envH * 0.5;

                const themePaperTop = mode === 'nye' ? '#1E293B' : '#FFFDF6';
                const themePaperBot = mode === 'nye' ? '#0F172A' : '#ECE0C6';
                const themeRibbon = mode === 'faith' ? '#B45309' : (mode === 'nye' ? '#D97706' : '#B91C1C');
                const themeTrim = '#D4AF37';
                const themeText = mode === 'nye' ? '#FDE047' : (mode === 'faith' ? '#92400E' : '#B91C1C');

                ctx.save();
                ctx.translate(envCx, envCy);
                ctx.rotate(envRot);
                ctx.scale(envScale, envScale);

                // Fluttering ribbons behind opened flap
                if (openU > 0.12) {
                    const wave = Math.sin(phase * Math.PI * 4) * 0.03;
                    ctx.save();
                    ctx.globalAlpha = clamp01(openU * 1.2);
                    ctx.fillStyle = themeRibbon;
                    for (const dir of [-1, 1]) {
                        ctx.beginPath();
                        ctx.moveTo(dir * 0.04, top - 0.10);
                        ctx.quadraticCurveTo(dir * 0.22, top - 0.22 + wave, dir * 0.38, top - 0.28 - wave);
                        ctx.lineTo(dir * 0.36, top - 0.21 - wave);
                        ctx.quadraticCurveTo(dir * 0.20, top - 0.15 + wave, dir * 0.03, top - 0.05);
                        ctx.closePath();
                        ctx.fill();
                    }
                    ctx.restore();
                }

                // Envelope back pocket
                safeRoundBox(left, top, envW, envH, 0.026, themePaperBot, themeTrim, 0.012);

                // Top flap geometry (swings open 0 -> PI)
                const flapAngle = openU * Math.PI;
                const flapTipY = top + Math.cos(flapAngle) * (envH * 0.58);
                const drawFlap = () => {
                    ctx.save();
                    ctx.beginPath();
                    ctx.moveTo(left + 0.01, top + 0.01);
                    ctx.lineTo(right - 0.01, top + 0.01);
                    ctx.lineTo(0, flapTipY);
                    ctx.closePath();
                    ctx.fillStyle = flapAngle < Math.PI * 0.5 ? themePaperTop : '#F7EEDB';
                    ctx.fill();
                    ctx.strokeStyle = themeTrim;
                    ctx.lineWidth = 0.014;
                    ctx.stroke();
                    ctx.restore();
                };

                if (flapAngle >= Math.PI * 0.5) drawFlap();

                // Volumetric golden light rays bursting from opened pocket
                if (openU > 0.10) {
                    const rayA = clamp01(openU * 1.1);
                    drawGlowingHalos(ctx, 0, top + 0.04, 0.42 * rayA, 'rgba(253, 224, 71, 0.72)');
                    ctx.save();
                    ctx.globalAlpha = rayA * 0.55;
                    ctx.fillStyle = '#FEF08A';
                    for (let r = 0; r < 9; r++) {
                        const ang = -Math.PI + (r / 8) * Math.PI;
                        const len = 0.38 + (r % 2) * 0.10;
                        ctx.beginPath();
                        ctx.moveTo(0, top + 0.04);
                        ctx.lineTo(Math.cos(ang - 0.07) * len, top + 0.04 + Math.sin(ang - 0.07) * len);
                        ctx.lineTo(Math.cos(ang + 0.07) * len, top + 0.04 + Math.sin(ang + 0.07) * len);
                        ctx.closePath();
                        ctx.fill();
                    }
                    ctx.restore();
                }

                // Rising double-gold-framed greeting card
                if (openU > 0.16) {
                    const cardW = envW * 0.84;
                    const cardH = 0.48;
                    const cardY = (top + 0.04) - Math.min(1.06, riseU) * 0.35;
                    ctx.save();
                    ctx.beginPath();
                    ctx.rect(-0.55, -0.75, 1.10, (bottom + 0.75) - 0.02);
                    ctx.clip();

                    safeRoundBox(-cardW * 0.5, cardY, cardW, cardH, 0.022, mode === 'nye' ? '#0F172A' : '#FFFDF7', themeTrim, 0.015);
                    safeRoundBox(-cardW * 0.5 + 0.024, cardY + 0.024, cardW - 0.048, cardH - 0.048, 0.014, null, '#FDE047', 0.007);

                    // Top holly corner berries on Xmas/Faith cards, stars on NYE
                    if (mode !== 'nye') {
                        for (const sx of [-1, 1]) {
                            safeCircle(sx * (cardW * 0.38), cardY + 0.055, 0.026, '#15803D');
                            safeCircle(sx * (cardW * 0.35), cardY + 0.058, 0.014, '#DC2626');
                        }
                    } else {
                        drawStar(ctx, -cardW * 0.36, cardY + 0.06, 0.026, '#FDE047', 4, 0.36);
                        drawStar(ctx, cardW * 0.36, cardY + 0.06, 0.026, '#FDE047', 4, 0.36);
                    }

                    // Card text lines
                    const customTxt = String(opts?.text || '').trim();
                    let line1, line2;
                    if (mode === 'nye') {
                        const pair = splitSwapPair(opts, spec);
                        line1 = customTxt ? customTxt.split(/[|\n]/)[0] : 'HAPPY';
                        line2 = customTxt && customTxt.includes('|') ? customTxt.split(/[|\n]/)[1] : (phase < 0.72 ? pair.fromFull : pair.toFull);
                    } else if (mode === 'faith') {
                        const parts = customTxt ? customTxt.split(/[|\n]/) : ['GOD', 'BLESS'];
                        line1 = parts[0] || 'GOD';
                        line2 = parts[1] || 'YOU';
                    } else {
                        const parts = customTxt ? customTxt.split(/[|\n]/) : ['MERRY', 'XMAS!'];
                        line1 = parts[0] || 'MERRY';
                        line2 = parts[1] || 'XMAS!';
                    }
                    drawStyledText(ctx, line1, 0, cardY + 0.135, 0.088, themeText, mode === 'nye' ? '#020617' : '#FFFBEB', 0.006, null);
                    drawStyledText(ctx, line2, 0, cardY + 0.235, 0.105, themeText, mode === 'nye' ? '#020617' : '#FFFBEB', 0.007, mode === 'nye' ? 'rgba(250, 204, 21, 0.8)' : null);

                    // Golden star / cross emblem below headline on card
                    drawStar(ctx, 0, cardY + 0.335, 0.036, '#F59E0B', 4, 0.34);
                    ctx.restore();
                }

                // Front envelope pocket folds (V-folds + curved lower lip)
                ctx.beginPath();
                ctx.moveTo(left, bottom);
                ctx.lineTo(-0.07, top + envH * 0.45);
                ctx.quadraticCurveTo(0, top + envH * 0.36, 0.07, top + envH * 0.45);
                ctx.lineTo(right, bottom);
                ctx.closePath();
                ctx.fillStyle = themePaperTop;
                ctx.fill();
                ctx.strokeStyle = themeTrim;
                ctx.lineWidth = 0.009;
                ctx.stroke();

                // Closed satin cross ribbons & holly sprig (fade as wax seal pops)
                const closedRibAlpha = clamp01(1 - popU * 1.5);
                if (closedRibAlpha > 0.02) {
                    ctx.save();
                    ctx.globalAlpha = closedRibAlpha;
                    ctx.fillStyle = themeRibbon;
                    ctx.fillRect(left, -0.022, envW, 0.048);
                    ctx.fillRect(-0.024, top, 0.048, envH);
                    // Holly sprig upper-left
                    safeCircle(left + 0.11, top + 0.09, 0.036, '#15803D');
                    safeCircle(left + 0.15, top + 0.07, 0.032, '#166534');
                    safeCircle(left + 0.125, top + 0.085, 0.017, '#DC2626');
                    ctx.restore();
                }

                if (flapAngle < Math.PI * 0.5) drawFlap();

                // Burgundy Wax Seal with Gold Cross (lifts & bursts with golden flash!)
                if (popU < 0.96) {
                    const liftY = -easeInCubic(popU) * 0.16;
                    const sealA = clamp01(1 - seg(popU, 0.45, 0.95));
                    if (popU > 0.06) {
                        drawGlowingHalos(ctx, 0, 0.01, 0.28 * Math.sin(popU * Math.PI), 'rgba(253, 224, 71, 0.95)');
                    }
                    ctx.save();
                    ctx.globalAlpha = sealA;
                    ctx.translate(0, 0.01 + liftY);
                    safeCircle(0, 0, 0.078, '#7F1D1D', '#450A0E', 0.012);
                    safeCircle(0, 0, 0.060, '#991B1B', 'rgba(254, 202, 202, 0.35)', 0.006);
                    // Embossed gold cross on wax seal
                    ctx.fillStyle = '#FDE047';
                    ctx.fillRect(-0.010, -0.038, 0.020, 0.078);
                    ctx.fillRect(-0.028, -0.016, 0.056, 0.018);
                    ctx.restore();
                }

                // Sparkling gold particles when open
                if (openU > 0.25) {
                    drawSparkleField(ctx, 0, -0.08, 0.38, phase, ['#FEF08A', '#FFFFFF', '#F59E0B'], 10, 31);
                }

                ctx.restore();
                break;
            }

            default:
                return false;
        }
        return true;
    }

    function registerStoryStickers(targetWindow) {
        const w = targetWindow || root;
        if (!w || typeof w !== 'object') return false;
        w.STORY_ANIM_STICKERS = STORY_ANIM_STICKER_SPECS;
        w.STORY_ANIM_STICKER_MAP = STORY_ANIM_STICKER_MAP;
        w.drawStoryAnimatedSticker = drawStoryAnimatedSticker;
        w.registerStoryStickers = registerStoryStickers;
        if (typeof w._registerStoryStickerExtension === 'function') {
            w._registerStoryStickerExtension({
                STORY_ANIM_STICKER_SPECS,
                STORY_ANIM_STICKER_MAP,
                drawStoryAnimatedSticker,
            });
        }
        return true;
    }

    registerStoryStickers(root);

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = {
            STORY_ANIM_STICKER_SPECS,
            STORY_ANIM_STICKER_MAP,
            drawStoryAnimatedSticker,
            registerStoryStickers,
        };
    }
})(typeof window !== 'undefined' ? window : globalThis);
