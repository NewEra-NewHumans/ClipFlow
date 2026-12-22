/**
 * reels-preset-library.js — Dedicated Animated Subtitle Effect Preview Window
 * + Free/Viral Online & ASS/JSON Preset Reader.
 */
(() => {
    const FAVORITES_STORAGE_KEY = 'vk_subtitle_favorite_presets_v1';
    const ONLINE_CACHE_KEY = 'vk_community_viral_presets_cache_v1';
    const DEFAULT_COMMUNITY_FEED_URL = 'https://raw.githubusercontent.com/golsaysea/videokit-Y/main/presets/community-viral-presets.json';

    const BUILTIN_COMMUNITY_PACKS = [
        {
            id: 'viral-creators-2026',
            name: '🔥 2026 短视频达人免费爆款包',
            description: '灵感源自 Hormozi / Submagic / OpusClip / Iman / Ali Abdaal 高留存口播模板',
            group: '🌐 网络爆款 · 达人同款',
            presets: {
                '🌐 达人_紫电胶囊快剪': {
                    font_family: 'Montserrat', font_weight: 900, fontsize: 70, bold: true, uppercase: true,
                    color_text: '#FFFFFF', color_high: '#FFFFFF', highlight_enabled: true, karaoke_highlight: true,
                    dynamic_box: true, color_high_bg: '#7C3AED', opacity_high_bg: 242, dynamic_radius: 14,
                    use_stroke: true, color_outline: '#1E1B4B', opacity_outline: 255, border_width: 5,
                    pos_x: 0.5, pos_y: 0.60, wrap_width_percent: 82, wrap_lines: 2,
                    max_words_per_segment: 4, max_words_per_line: 2,
                    anim_in_type: 'word_pop_random_pulse', anim_in_duration: 0.18, anim_in_easing: 'back',
                },
                '🌐 达人_荧光酸黄双词冲击': {
                    font_family: 'Anton', font_weight: 900, fontsize: 84, bold: true, uppercase: true,
                    color_text: '#F8FAFC', color_high: '#D9F99D', highlight_enabled: true, karaoke_highlight: true,
                    highlight_scale_enabled: true, highlight_scale: 132, highlight_push_apart: true,
                    use_stroke: true, color_outline: '#052E16', opacity_outline: 255, border_width: 8,
                    shadow_blur: 6, shadow_offset_y: 5, color_shadow: '#000000', opacity_shadow: 240,
                    pos_x: 0.5, pos_y: 0.57, max_words_per_segment: 3, max_words_per_line: 2,
                    anim_in_type: 'word_pop_random', anim_in_duration: 0.18, anim_in_easing: 'back',
                },
                '🌐 达人_琥珀流金高级访谈': {
                    font_family: 'Plus Jakarta Sans', font_weight: 700, fontsize: 58, bold: true,
                    color_text: '#FFFBEB', color_high: '#F59E0B', highlight_enabled: true, karaoke_highlight: true,
                    use_stroke: true, color_outline: '#1C1917', opacity_outline: 235, border_width: 3,
                    shadow_blur: 14, shadow_offset_y: 3, color_shadow: '#000000', opacity_shadow: 210,
                    pos_x: 0.5, pos_y: 0.72, wrap_width_percent: 82, wrap_lines: 2,
                    anim_in_type: 'blur_sharp', anim_in_duration: 0.34, anim_in_easing: 'ease_out',
                },
                '🌐 达人_三词叠加极夜霓虹': {
                    font_family: 'Rubik', font_weight: 900, fontsize: 68, bold: true, uppercase: true,
                    color_text: '#F8FAFC', color_high: '#38BDF8', highlight_enabled: true, karaoke_highlight: true,
                    kinetic_glow_color: '#38BDF8', kinetic_glow_blur: 66,
                    kinetic_background_dim: 0, kinetic_tint_opacity: 0, kinetic_vignette_strength: 0, kinetic_spotlight_opacity: 0.28,
                    use_stroke: true, color_outline: '#082F49', opacity_outline: 255, border_width: 5,
                    pos_x: 0.5, pos_y: 0.50, max_words_per_segment: 3, wrap_lines: 3,
                    anim_in_type: 'kinetic_glow_stack', anim_in_duration: 0.22, anim_in_easing: 'back',
                },
            },
        },
        {
            id: 'free-ass-fansub-pack',
            name: '🎭 开源动漫/ASS 免费特效字幕包',
            description: '兼容开源 Aegisub / Fansub 双色描边、霓虹柔光与四行彩虹卡拉OK',
            group: '🌐 网络爆款 · 开源ASS风格',
            presets: {
                '🎭 ASS_晴空樱粉柔光番剧体': {
                    font_family: 'Poppins', font_weight: 700, fontsize: 60, bold: true,
                    color_text: '#FFF1F2', color_high: '#F472B6', highlight_enabled: true, karaoke_highlight: true,
                    use_stroke: true, color_outline: '#500724', opacity_outline: 255, border_width: 4.5,
                    holy_glow_color: '#FBCFE8', holy_glow_radius: 9,
                    pos_x: 0.5, pos_y: 0.78, wrap_width_percent: 86, wrap_lines: 2,
                    anim_in_type: 'holy_glow', anim_in_duration: 0.26, anim_in_easing: 'ease_out',
                },
                '🎭 ASS_燃系动漫橘红双扩边': {
                    font_family: 'Oswald', font_weight: 800, fontsize: 68, bold: true, uppercase: true,
                    color_text: '#FEF08A', color_high: '#EF4444', highlight_enabled: true, karaoke_highlight: true,
                    use_stroke: true, color_outline: '#09090B', opacity_outline: 255, border_width: 5.5,
                    stroke_expand_enabled: true, stroke_expand_layers: 3, stroke_expand_step: 3,
                    stroke_expand_feather: 3, stroke_expand_colors: '#F97316,#7C2D12,#09090B',
                    pos_x: 0.5, pos_y: 0.74, wrap_width_percent: 84, wrap_lines: 2,
                    anim_in_type: 'char_pop_elastic', anim_in_duration: 0.28, anim_in_easing: 'back',
                },
                '🎭 ASS_OP歌词彩虹渐进卡拉OK': {
                    font_family: 'Outfit', font_weight: 700, fontsize: 58, bold: true,
                    color_text: '#FFFFFF', color_high: '#67E8F9', highlight_enabled: true, karaoke_highlight: true,
                    scrolling_mode: true, scrolling_visible_lines: 4, scrolling_opacity_context: 0.34,
                    rolling_rainbow_colors: '#38BDF8,#818CF8,#C084FC,#F472B6,#FBBF24',
                    use_stroke: true, color_outline: '#0F172A', opacity_outline: 250, border_width: 4,
                    pos_x: 0.5, pos_y: 0.56, wrap_lines: 4,
                    anim_in_type: 'rolling_rainbow_karaoke', anim_in_duration: 0.25, anim_in_easing: 'ease_out',
                },
            },
        },
        {
            id: 'viral-podcast-editorial-free',
            name: '📰 爆款播客 & 杂志剪报免费拓展包',
            description: '适合知识科普、读书金句、商业访谈与手账贴纸风口播',
            group: '🌐 网络爆款 · 知识剪报',
            presets: {
                '📰 社区_复古绿色邮报贴字': {
                    font_family: 'Playfair Display', font_weight: 700, fontsize: 58, bold: true,
                    color_text: '#064E3B', color_high: '#D97706', highlight_enabled: true, karaoke_highlight: true,
                    use_stroke: false, use_box: true, box_adaptive_width: true, box_connected: true,
                    box_brush_style: 'torn_cream_paper', color_bg: '#FAF5EC', opacity_bg: 255,
                    box_padding_x: 24, box_padding_y: 12, box_radius: 10, pos_x: 0.5, pos_y: 0.68,
                    anim_in_type: 'fade', anim_in_duration: 0.2, anim_in_easing: 'ease_out',
                },
                '📰 社区_深海青底金字知识卡': {
                    font_family: 'Bricolage Grotesque', font_weight: 700, fontsize: 56, bold: true,
                    color_text: '#F0FDFA', color_high: '#FACC15', highlight_enabled: true, karaoke_highlight: true,
                    use_stroke: false, use_box: true, box_wipe_enabled: true, box_adaptive_width: true,
                    box_connected: true, color_bg: '#115E59', opacity_bg: 238,
                    box_padding_x: 24, box_padding_y: 12, box_radius: 10, pos_x: 0.5, pos_y: 0.74,
                    anim_in_type: 'box_wipe', anim_in_duration: 0.3, anim_in_easing: 'ease_out',
                },
                '📰 社区_黑金硬核播客金句框': {
                    font_family: 'Space Grotesk', font_weight: 700, fontsize: 56, bold: true,
                    color_text: '#FEF9C3', color_high: '#F97316', highlight_enabled: true, karaoke_highlight: true,
                    use_stroke: false, use_box: true, box_adaptive_width: true, box_connected: true,
                    box_brush_style: 'dark_film_matte', color_bg: '#191A20', opacity_bg: 255,
                    box_padding_x: 24, box_padding_y: 12, box_radius: 10, pos_x: 0.5, pos_y: 0.72,
                    anim_in_type: 'slide_up', anim_in_duration: 0.2, anim_in_easing: 'ease_out',
                },
            },
        },
    ];

    const QUICK_TEXT_SCRIPTS = [
        {
            id: 'en_viral',
            label: '英文爆款',
            text: "Stop scrolling and watch how captions boost retention",
            segments: [
                { start: 0, end: 2.8, text: 'Stop scrolling right now', words: [
                    { word: 'Stop', start: 0, end: 0.7 }, { word: 'scrolling', start: 0.7, end: 1.4 },
                    { word: 'right', start: 1.4, end: 2.1 }, { word: 'now', start: 2.1, end: 2.8 },
                ] },
                { start: 2.8, end: 5.8, text: 'Watch this viral caption', words: [
                    { word: 'Watch', start: 2.8, end: 3.55 }, { word: 'this', start: 3.55, end: 4.3 },
                    { word: 'viral', start: 4.3, end: 5.05 }, { word: 'caption', start: 5.05, end: 5.8 },
                ] },
                { start: 5.8, end: 9.0, text: 'Double your watch time', words: [
                    { word: 'Double', start: 5.8, end: 6.6 }, { word: 'your', start: 6.6, end: 7.4 },
                    { word: 'watch', start: 7.4, end: 8.2 }, { word: 'time', start: 8.2, end: 9.0 },
                ] },
            ],
        },
        {
            id: 'bilingual',
            label: '中英口播',
            text: 'Sample 字幕 效果 实时 预览',
            segments: [
                { start: 0, end: 3, text: 'Sample subtitle font preview', words: [
                    { word: 'Sample', start: 0, end: 0.75 }, { word: 'subtitle', start: 0.75, end: 1.5 },
                    { word: 'font', start: 1.5, end: 2.25 }, { word: 'preview', start: 2.25, end: 3 },
                ] },
                { start: 3, end: 6, text: '无需 点击 实时 看效果', words: [
                    { word: '无需', start: 3, end: 3.75 }, { word: '点击', start: 3.75, end: 4.5 },
                    { word: '实时', start: 4.5, end: 5.25 }, { word: '看效果', start: 5.25, end: 6 },
                ] },
                { start: 6, end: 9, text: '导出 效果 完全 一致', words: [
                    { word: '导出', start: 6, end: 6.75 }, { word: '效果', start: 6.75, end: 7.5 },
                    { word: '完全', start: 7.5, end: 8.25 }, { word: '一致', start: 8.25, end: 9 },
                ] },
            ],
        },
        {
            id: 'faith',
            label: '信仰金句',
            text: 'Thank You God for every blessing',
            segments: [
                { start: 0, end: 3, text: 'Thank You God always', words: [
                    { word: 'Thank', start: 0, end: 0.75 }, { word: 'You', start: 0.75, end: 1.5 },
                    { word: 'God', start: 1.5, end: 2.25 }, { word: 'always', start: 2.25, end: 3 },
                ] },
                { start: 3, end: 6, text: 'Grace surrounds your life', words: [
                    { word: 'Grace', start: 3, end: 3.75 }, { word: 'surrounds', start: 3.75, end: 4.5 },
                    { word: 'your', start: 4.5, end: 5.25 }, { word: 'life', start: 5.25, end: 6 },
                ] },
                { start: 6, end: 9, text: 'Walk in peace today', words: [
                    { word: 'Walk', start: 6, end: 6.75 }, { word: 'in', start: 6.75, end: 7.5 },
                    { word: 'peace', start: 7.5, end: 8.25 }, { word: 'today', start: 8.25, end: 9 },
                ] },
            ],
        },
        {
            id: 'zh_hook',
            label: '中文金句',
            text: '掌握 这三个 底层 逻辑',
            segments: [
                { start: 0, end: 3, text: '掌握 这三个 关键 技巧', words: [
                    { word: '掌握', start: 0, end: 0.75 }, { word: '这三个', start: 0.75, end: 1.5 },
                    { word: '关键', start: 1.5, end: 2.25 }, { word: '技巧', start: 2.25, end: 3 },
                ] },
                { start: 3, end: 6, text: '流量 转化 立刻 翻倍', words: [
                    { word: '流量', start: 3, end: 3.75 }, { word: '转化', start: 3.75, end: 4.5 },
                    { word: '立刻', start: 4.5, end: 5.25 }, { word: '翻倍', start: 5.25, end: 6 },
                ] },
                { start: 6, end: 9, text: '点赞 收藏 慢慢 研究', words: [
                    { word: '点赞', start: 6, end: 6.75 }, { word: '收藏', start: 6.75, end: 7.5 },
                    { word: '慢慢', start: 7.5, end: 8.25 }, { word: '研究', start: 8.25, end: 9 },
                ] },
            ],
        },
        {
            id: 'ph_tagalog',
            label: '🇵🇭 菲律宾语',
            text: 'Pinapaboran ng Diyos ngayong araw',
            segments: [
                { start: 0, end: 3, text: 'Pinapaboran ng Diyos ngayon', words: [
                    { word: 'Pinapaboran', start: 0, end: 0.85 }, { word: 'ng', start: 0.85, end: 1.35 },
                    { word: 'Diyos', start: 1.35, end: 2.15 }, { word: 'ngayon', start: 2.15, end: 3 },
                ] },
                { start: 3, end: 6, text: 'Magbubukas ang Panginoon ng biyaya', words: [
                    { word: 'Magbubukas', start: 3, end: 3.75 }, { word: 'ang', start: 3.75, end: 4.15 },
                    { word: 'Panginoon', start: 4.15, end: 4.95 }, { word: 'ng', start: 4.95, end: 5.35 }, { word: 'biyaya', start: 5.35, end: 6 },
                ] },
                { start: 6, end: 9, text: 'Salamat Panginoong Hesus Amen', words: [
                    { word: 'Salamat', start: 6, end: 6.75 }, { word: 'Panginoong', start: 6.75, end: 7.55 },
                    { word: 'Hesus', start: 7.55, end: 8.25 }, { word: 'Amen', start: 8.25, end: 9 },
                ] },
            ],
        },
        {
            id: 'xmas_blessing',
            label: '🎄 圣诞祝福',
            text: 'Merry Christmas Jesus loves you',
            segments: [
                { start: 0, end: 3, text: 'Merry Christmas Jesus loves you', words: [
                    { word: 'Merry', start: 0, end: 0.55 }, { word: 'Christmas', start: 0.55, end: 1.3 },
                    { word: 'Jesus', start: 1.3, end: 1.95 }, { word: 'loves', start: 1.95, end: 2.5 }, { word: 'you', start: 2.5, end: 3 },
                ] },
                { start: 3, end: 6, text: 'May Emmanuel bless your home', words: [
                    { word: 'May', start: 3, end: 3.45 }, { word: 'Emmanuel', start: 3.45, end: 4.35 },
                    { word: 'bless', start: 4.35, end: 4.95 }, { word: 'your', start: 4.95, end: 5.45 }, { word: 'home', start: 5.45, end: 6 },
                ] },
                { start: 6, end: 9, text: 'Peace joy and grace Amen', words: [
                    { word: 'Peace', start: 6, end: 6.6 }, { word: 'joy', start: 6.6, end: 7.15 },
                    { word: 'and', start: 7.15, end: 7.6 }, { word: 'grace', start: 7.6, end: 8.3 }, { word: 'Amen', start: 8.3, end: 9 },
                ] },
            ],
        },
    ];

    function _esc(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function _sanitizeStyleObject(rawObj) {
        if (!rawObj || typeof rawObj !== 'object') return {};
        const engine = typeof window !== 'undefined' ? window.ReelsStyleEngine : (typeof globalThis !== 'undefined' ? globalThis.ReelsStyleEngine : null);
        if (engine && typeof engine.extractStyleKeys === 'function') {
            return engine.extractStyleKeys(rawObj);
        }
        const safe = {};
        for (const [k, v] of Object.entries(rawObj)) {
            if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
            safe[k] = v;
        }
        return safe;
    }

    /**
     * Convert ASS/SSA color (&HAABBGGRR or &HBBGGRR) to CSS hex and 0..255 opacity.
     */
    function parseAssColorToHex(rawColor, fallbackHex = '#FFFFFF') {
        const cleaned = String(rawColor || '').trim().replace(/^&H/i, '').replace(/&$/g, '');
        if (/^[0-9a-f]{8}$/i.test(cleaned)) {
            const aa = parseInt(cleaned.slice(0, 2), 16);
            const bb = cleaned.slice(2, 4);
            const gg = cleaned.slice(4, 6);
            const rr = cleaned.slice(6, 8);
            const opacity255 = Math.max(0, Math.min(255, 255 - aa));
            return {
                hex: `#${rr}${gg}${bb}`.toUpperCase(),
                opacity255,
                alpha: +(opacity255 / 255).toFixed(3),
            };
        }
        if (/^[0-9a-f]{6}$/i.test(cleaned)) {
            const bb = cleaned.slice(0, 2);
            const gg = cleaned.slice(2, 4);
            const rr = cleaned.slice(4, 6);
            return { hex: `#${rr}${gg}${bb}`.toUpperCase(), opacity255: 255, alpha: 1 };
        }
        if (/^#[0-9a-f]{6}$/i.test(String(rawColor || '').trim())) {
            return { hex: String(rawColor).trim().toUpperCase(), opacity255: 255, alpha: 1 };
        }
        return { hex: fallbackHex, opacity255: 255, alpha: 1 };
    }

    /**
     * Parse Aegisub .ass / .ssa subtitle styles ([V4+ Styles] / [V4 Styles]) + event tag hints
     * into VideoKit subtitle preset objects.
     */
    function parseAssStylesToPresets(assText, prefixLabel = '🎭 ASS') {
        const text = String(assText || '');
        const lines = text.split(/\r?\n/);
        const presets = {};
        const warnings = [];

        const hasKaraokeTags = /\{[^}]*\\k[fo]?\d+/i.test(text);
        const hasFadeTags = /\{[^}]*\\fad(?:e)?\(/i.test(text);
        const hasBlurTags = /\{[^}]*\\(?:blur|be)\d+/i.test(text);

        let inStylesSection = false;
        let columns = [
            'Name', 'Fontname', 'Fontsize', 'PrimaryColour', 'SecondaryColour',
            'OutlineColour', 'BackColour', 'Bold', 'Italic', 'Underline',
            'StrikeOut', 'ScaleX', 'ScaleY', 'Spacing', 'Angle',
            'BorderStyle', 'Outline', 'Shadow', 'Alignment', 'MarginL', 'MarginR', 'MarginV', 'Encoding',
        ];

        for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line || line.startsWith(';')) continue;
            if (/^\[.+\]$/.test(line)) {
                inStylesSection = /^\[V4\+?\s*Styles\]$/i.test(line);
                continue;
            }
            if (!inStylesSection) continue;

            if (/^Format:/i.test(line)) {
                columns = line.slice(7).split(',').map(c => c.trim());
                continue;
            }
            if (!/^Style:/i.test(line)) continue;

            const rawValues = line.slice(6).split(',');
            if (rawValues.length < 3) continue;
            const row = {};
            columns.forEach((col, idx) => {
                row[col.toLowerCase()] = (rawValues[idx] ?? '').trim();
            });

            const styleName = (row.name || `Style_${Object.keys(presets).length + 1}`).replace(/[\r\n]/g, ' ').trim();
            if (!styleName || styleName === '__proto__' || styleName === 'constructor' || styleName === 'prototype') continue;

            const primary = parseAssColorToHex(row.primarycolour, '#FFFFFF');
            const secondary = parseAssColorToHex(row.secondarycolour, '#FFD700');
            const outline = parseAssColorToHex(row.outlinecolour, '#000000');
            const back = parseAssColorToHex(row.backcolour, '#000000');

            const rawFontSize = parseFloat(row.fontsize);
            const fontsize = Number.isFinite(rawFontSize)
                ? Math.max(24, Math.min(120, Math.round(rawFontSize * (rawFontSize < 40 ? 1.45 : 1))))
                : 60;
            const isBold = row.bold === '-1' || row.bold === '1' || parseInt(row.bold, 10) >= 600;
            const isItalic = row.italic === '-1' || row.italic === '1';
            const isUnderline = row.underline === '-1' || row.underline === '1';
            const borderStyle = parseInt(row.borderstyle, 10) || 1;
            const outlineWidth = Math.max(0, Math.min(18, parseFloat(row.outline) || 3));
            const shadowDist = Math.max(0, Math.min(16, parseFloat(row.shadow) || 0));
            const spacing = Number.isFinite(parseFloat(row.spacing)) ? Math.max(-4, Math.min(20, parseFloat(row.spacing))) : 0;
            const alignment = parseInt(row.alignment, 10) || 2;

            let pos_y = 0.76;
            if (alignment >= 7) pos_y = 0.22;
            else if (alignment >= 4) pos_y = 0.50;

            const horiz = (alignment - 1) % 3;
            const text_align = horiz === 0 ? 'left' : (horiz === 2 ? 'right' : 'center');
            const useBox = borderStyle === 3;
            const highlightColor = (secondary.hex !== primary.hex) ? secondary.hex : '#FFD700';

            const mapped = {
                font_family: (row.fontname || 'Montserrat').replace(/^@/, '').trim() || 'Montserrat',
                font_weight: isBold ? 800 : 500,
                fontsize,
                bold: isBold,
                italic: isItalic,
                letter_spacing: spacing,
                text_align,
                color_text: primary.hex,
                color_high: highlightColor,
                highlight_enabled: true,
                karaoke_highlight: hasKaraokeTags || secondary.hex !== primary.hex,
                use_stroke: !useBox && outlineWidth > 0,
                color_outline: outline.hex,
                opacity_outline: outline.opacity255,
                border_width: outlineWidth || 3,
                use_box: useBox,
                box_adaptive_width: useBox,
                box_connected: useBox,
                color_bg: useBox ? (back.hex || outline.hex) : '#000000',
                opacity_bg: useBox ? Math.max(120, back.opacity255) : 180,
                box_padding_x: 22,
                box_padding_y: 12,
                box_radius: 10,
                use_underline: isUnderline,
                color_underline: highlightColor,
                shadow_blur: hasBlurTags ? 10 : Math.min(12, shadowDist * 2.5),
                shadow_offset_x: shadowDist > 0 ? shadowDist : 0,
                shadow_offset_y: shadowDist > 0 ? shadowDist : 2,
                color_shadow: back.hex || '#000000',
                opacity_shadow: shadowDist > 0 ? Math.max(140, back.opacity255) : 160,
                pos_x: 0.5,
                pos_y,
                wrap_width_percent: 84,
                wrap_lines: 2,
                anim_in_type: hasBlurTags ? 'holy_glow' : (hasFadeTags ? 'fade' : (hasKaraokeTags ? 'pop' : 'fade')),
                anim_in_duration: 0.24,
                anim_in_easing: 'ease_out',
                anim_out_type: 'fade',
                anim_out_duration: 0.14,
            };

            const finalName = prefixLabel ? `${prefixLabel}_${styleName}` : styleName;
            presets[finalName] = _sanitizeStyleObject(mapped);
        }

        if (Object.keys(presets).length === 0) {
            warnings.push('未检测到 [V4+ Styles] 中的 Style: 行');
        }
        return { presets, warnings, eventHints: { hasKaraokeTags, hasFadeTags, hasBlurTags } };
    }

    /**
     * Normalize community JSON objects (supporting both VideoKit STYLE_KEYS and camelCase/external field names).
     */
    function normalizeExternalPresetObject(rawStyle) {
        if (!rawStyle || typeof rawStyle !== 'object') return {};
        const src = { ...rawStyle };
        const aliasMap = {
            font: 'font_family',
            fontFamily: 'font_family',
            fontName: 'font_family',
            fontSize: 'fontsize',
            size: 'fontsize',
            fontWeight: 'font_weight',
            color: 'color_text',
            textColor: 'color_text',
            primaryColor: 'color_text',
            highlightColor: 'color_high',
            activeColor: 'color_high',
            secondaryColor: 'color_high',
            strokeColor: 'color_outline',
            outlineColor: 'color_outline',
            strokeWidth: 'border_width',
            outlineWidth: 'border_width',
            backgroundColor: 'color_bg',
            bgColor: 'color_bg',
            boxColor: 'color_bg',
            borderRadius: 'box_radius',
            animation: 'anim_in_type',
            animIn: 'anim_in_type',
            glowColor: 'holy_glow_color',
            glowRadius: 'holy_glow_radius',
            shadowColor: 'color_shadow',
            posY: 'pos_y',
            posX: 'pos_x',
            textAlign: 'text_align',
            align: 'text_align',
        };
        for (const [extKey, targetKey] of Object.entries(aliasMap)) {
            if (extKey in src && src[extKey] !== undefined && !(targetKey in src)) {
                src[targetKey] = src[extKey];
            }
        }
        if ('backgroundColor' in src || 'bgColor' in src || 'boxColor' in src) {
            if (!('use_box' in src)) src.use_box = true;
        }
        if ('strokeWidth' in src && !('use_stroke' in src)) {
            src.use_stroke = Number(src.strokeWidth) > 0;
        }
        return _sanitizeStyleObject(src);
    }

    /**
     * Parse arbitrary preset bundle payloads (.ass/.ssa or .json).
     */
    function parsePresetBundlePayload(rawText, sourceLabel = '导入') {
        const text = String(rawText || '').trim();
        if (!text) return { format: 'empty', packs: [], presets: {} };

        // 1) Detect ASS / SSA format
        if (/\[V4\+?\s*Styles\]/i.test(text) || /^\[Script Info\]/im.test(text)) {
            const parsed = parseAssStylesToPresets(text, '🎭 ASS');
            return {
                format: 'ass',
                packs: [{
                    id: 'ass-import',
                    name: `${sourceLabel} (.ASS 样式)`,
                    group: '🌐 网络爆款 · ASS导入',
                    presets: parsed.presets,
                }],
                presets: parsed.presets,
                warnings: parsed.warnings,
            };
        }

        // 2) JSON format
        const parsedJson = JSON.parse(text);
        if (!parsedJson || typeof parsedJson !== 'object') {
            throw new Error('无效的预设数据结构');
        }

        const packs = [];
        const combinedPresets = {};

        const addEntry = (name, styleObj) => {
            const cleanName = String(name || '').trim();
            if (!cleanName || cleanName === '__proto__' || cleanName === 'constructor' || cleanName === 'prototype') return;
            const norm = normalizeExternalPresetObject(styleObj);
            if (Object.keys(norm).length > 0) combinedPresets[cleanName] = norm;
        };

        if (Array.isArray(parsedJson.packs)) {
            for (const pack of parsedJson.packs) {
                if (!pack || typeof pack !== 'object' || !pack.presets || typeof pack.presets !== 'object') continue;
                const cleanPackPresets = {};
                for (const [k, v] of Object.entries(pack.presets)) {
                    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
                    const norm = normalizeExternalPresetObject(v);
                    if (Object.keys(norm).length > 0) {
                        cleanPackPresets[k] = norm;
                        combinedPresets[k] = norm;
                    }
                }
                if (Object.keys(cleanPackPresets).length > 0) {
                    packs.push({
                        id: String(pack.id || `pack-${packs.length + 1}`),
                        name: String(pack.name || '社区免费效果包'),
                        description: String(pack.description || ''),
                        group: String(pack.group || '🌐 网络爆款导入'),
                        presets: cleanPackPresets,
                    });
                }
            }
            return { format: 'community-packs', packs, presets: combinedPresets };
        }

        if (Array.isArray(parsedJson)) {
            parsedJson.forEach((item, idx) => {
                if (!item || typeof item !== 'object') return;
                const name = item.name || item.title || item.id || `${sourceLabel}_${idx + 1}`;
                addEntry(name, item.style || item);
            });
        } else if (parsedJson.presets && typeof parsedJson.presets === 'object') {
            for (const [name, styleObj] of Object.entries(parsedJson.presets)) addEntry(name, styleObj);
        } else if ('font_family' in parsedJson || 'fontFamily' in parsedJson || 'color_text' in parsedJson || 'color' in parsedJson) {
            addEntry(`${sourceLabel}_预设`, parsedJson);
        } else {
            for (const [name, styleObj] of Object.entries(parsedJson)) addEntry(name, styleObj);
        }

        if (Object.keys(combinedPresets).length > 0) {
            packs.push({
                id: 'json-import',
                name: `${sourceLabel}`,
                group: '🌐 网络爆款导入',
                presets: combinedPresets,
            });
        }

        return { format: 'json', packs, presets: combinedPresets };
    }

    function getEffectFeatureTags(style = {}) {
        const s = style || {};
        const anim = String(s.anim_in_type || 'none');
        const tags = [];
        const keys = new Set();

        if (anim.includes('word_pop') || s.highlight_scale_enabled || s.highlight_cumulative || anim === 'three_word_focus_stack' || anim === 'line_focus' || anim === 'rolling_word_escalator') {
            keys.add('word_pop');
            tags.push(s.highlight_cumulative ? '🔥 累计高亮' : '🔥 逐词焦点');
        }
        if (s.holy_glow_radius > 0 || anim === 'holy_glow' || anim === 'kinetic_glow_stack' || s.ambient_glow_enabled || s.stroke_expand_enabled) {
            keys.add('glow');
            tags.push('✨ 辉光霓虹');
        }
        if (s.scrolling_mode || anim.startsWith('rolling_')) {
            keys.add('rolling');
            tags.push('🎤 多行滚词');
        }
        if (s.box_brush_style && s.box_brush_style !== 'rect') {
            keys.add('cutout');
            tags.push('✂️ 剪报笔刷');
        }
        if (s.extrude_3d_enabled) {
            keys.add('3d');
            tags.push('🧊 3D立体');
        }
        if (anim === 'typewriter' || anim === 'zoom_typewriter' || anim === 'underline_sweep' || anim === 'box_wipe' || anim === 'feather_wipe' || anim === 'speech_feather_wipe' || anim === 'blur_sharp') {
            keys.add('laser_type');
            tags.push('⌨️ 扫字/打字');
        }
        if (s.text_gradient_enabled || s.high_gradient_enabled || s.outline_gradient_enabled) {
            keys.add('gradient');
            tags.push('🎨 渐变');
        }
        if (s.use_box || s.dynamic_box) {
            keys.add('box');
            tags.push('🎯 底框');
        }
        if (anim.startsWith('char_') || anim === 'letter_jump' || s.speed_trail_enabled) {
            keys.add('char_physics');
            tags.push('⚡ 逐字动效');
        }
        if (Math.abs(Number(s.text_arch_curve) || 0) >= 1) {
            keys.add('arch_curve');
            tags.push('🌈 拱形文字');
        }
        return { keys, tags: tags.slice(0, 3) };
    }

    async function fetchRemotePresetSource(rawUrl) {
        const cleanUrl = String(rawUrl || '').trim();
        if (!/^https:\/\//i.test(cleanUrl)) {
            throw new Error('请输入有效的 https:// 公开链接');
        }
        if (/(?:drive|docs)\.google\.com/i.test(cleanUrl) && typeof apiFetch === 'function') {
            const driveResp = await apiFetch('settings/cloud-hub/fetch-presets', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ url: cleanUrl, save_url: false }),
            });
            const driveData = await driveResp?.json?.().catch(() => null);
            if (!driveResp?.ok || !driveData?.ok) {
                throw new Error(driveData?.error || '读取 Google Drive 预设失败');
            }
            const b = driveData.bundle || {};
            const packs = [];
            const combined = {};
            if (b.subtitlePresets && Object.keys(b.subtitlePresets).length > 0) {
                const parsedSub = parsePresetBundlePayload({ presets: b.subtitlePresets }, 'Google Drive 预设库');
                Object.assign(combined, parsedSub.presets || {});
                packs.push(...(parsedSub.packs || []));
            }
            for (const src of (Array.isArray(b.assSources) ? b.assSources : [])) {
                const parsedAss = parsePresetBundlePayload(src.content || '', src.name || 'Drive ASS');
                Object.assign(combined, parsedAss.presets || {});
                packs.push(...(parsedAss.packs || []));
            }
            return {
                format: 'cloud-drive-bundle',
                packs,
                presets: combined,
                bundle: b,
                counts: driveData.counts || {},
            };
        }
        let text = '';
        if (typeof window !== 'undefined' && window.electronAPI && typeof window.electronAPI.fetchRemotePresetPack === 'function') {
            const resp = await window.electronAPI.fetchRemotePresetPack(cleanUrl);
            if (!resp || !resp.ok) throw new Error(resp?.error || '远程读取失败');
            text = resp.text;
        } else {
            const resp = await fetch(cleanUrl, { signal: AbortSignal.timeout(8000) });
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            text = await resp.text();
        }
        const hostName = (() => { try { return new URL(cleanUrl).hostname; } catch { return '在线预设'; } })();
        return parsePresetBundlePayload(text, hostName);
    }

    function _safeJsonParseObject(raw) {
        try {
            const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
            return (obj && typeof obj === 'object' && !Array.isArray(obj)) ? obj : {};
        } catch (_) {
            return {};
        }
    }

    function _triggerJsonDownload(filename, jsonString) {
        if (typeof Blob === 'undefined' || typeof URL === 'undefined' || typeof document === 'undefined') return false;
        const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1200);
        return true;
    }

    /** Collect all user custom presets (excluding built-ins) across all 4 VideoKit preset engines. */
    function collectCustomPresetsBundle() {
        const exportedSub = _safeJsonParseObject(window.ReelsStyleEngine?.exportSubtitlePresets?.() || '{}');
        const subGroupsMap = _safeJsonParseObject(window.ReelsStyleEngine?.loadSubtitlePresets?.()?.presetGroups || {});
        const subtitlePresets = {};
        const subtitlePresetGroups = {};
        for (const [k, v] of Object.entries(exportedSub.presets || {})) {
            if (!k || !v || typeof v !== 'object') continue;
            subtitlePresets[k] = v;
            if (subGroupsMap[k]) subtitlePresetGroups[k] = subGroupsMap[k];
        }

        const scrollStylePresets = _safeJsonParseObject(
            typeof localStorage !== 'undefined' ? localStorage.getItem('reels_scroll_style_presets') : '{}'
        );

        const overlayBuiltinNames = new Set(Object.keys(window.REELS_BUILTIN_OVERLAY_GROUP_PRESETS || {}));
        const allOverlayRaw = _safeJsonParseObject(
            window.electronAPI?.readOverlayGroupPresets?.()
            || (typeof localStorage !== 'undefined' ? localStorage.getItem('reels_overlay_group_presets') : '{}')
        );
        const overlayGroupPresets = {};
        for (const [k, v] of Object.entries(allOverlayRaw)) {
            if (!k || overlayBuiltinNames.has(k) || !v || typeof v !== 'object') continue;
            overlayGroupPresets[k] = v;
        }

        const decorPresets = _safeJsonParseObject(
            window.electronAPI?.readDecorPresets?.()
            || (typeof localStorage !== 'undefined' ? localStorage.getItem('reels_decor_presets') : '{}')
        );

        const counts = {
            subtitle: Object.keys(subtitlePresets).length,
            scroll: Object.keys(scrollStylePresets).length,
            overlay: Object.keys(overlayGroupPresets).length,
            decor: Object.keys(decorPresets).length,
        };
        counts.total = counts.subtitle + counts.scroll + counts.overlay + counts.decor;

        return {
            bundle: {
                version: 1,
                kind: 'videokit_cloud_preset_bundle',
                app: 'VideoKit',
                exportedAt: new Date().toISOString(),
                subtitlePresets,
                subtitlePresetGroups,
                scrollStylePresets,
                overlayGroupPresets,
                decorPresets,
            },
            counts,
        };
    }

    /** Export selected or all user custom presets into one portable `.json` for Google Drive upload. */
    function exportUnifiedCloudPresetBundle(options = {}) {
        const { bundle, counts } = collectCustomPresetsBundle();
        const inc = options.include || { subtitle: true, scroll: true, overlay: true, decor: true };
        const outBundle = {
            version: 1,
            kind: 'videokit_cloud_preset_bundle',
            app: 'VideoKit',
            exportedAt: new Date().toISOString(),
            subtitlePresets: inc.subtitle !== false ? bundle.subtitlePresets : {},
            subtitlePresetGroups: inc.subtitle !== false ? bundle.subtitlePresetGroups : {},
            scrollStylePresets: inc.scroll !== false ? bundle.scrollStylePresets : {},
            overlayGroupPresets: inc.overlay !== false ? bundle.overlayGroupPresets : {},
            decorPresets: inc.decor !== false ? bundle.decorPresets : {},
        };
        const selectedCount =
            Object.keys(outBundle.subtitlePresets).length
            + Object.keys(outBundle.scrollStylePresets).length
            + Object.keys(outBundle.overlayGroupPresets).length
            + Object.keys(outBundle.decorPresets).length;
        if (selectedCount === 0 && !options.allowEmpty) {
            throw new Error('所选分类下暂无用户自定义预设（内置预设软件自带，无需导出）');
        }
        const jsonStr = JSON.stringify(outBundle, null, 2);
        const filename = String(options.filename || `VideoKit_云端预设库_${new Date().toISOString().slice(0, 10)}.vkpreset.json`);
        if (options.download !== false) {
            _triggerJsonDownload(filename, jsonStr);
        }
        return { jsonStr, filename, counts, selectedCount, bundle: outBundle };
    }

    /** Merge a unified cloud preset bundle (T字幕 / 滚动字幕 / 覆层组合 / 点缀 / ASS) into local storage safely. */
    function applyCloudPresetBundle(bundleInput, options = {}) {
        const b = (bundleInput && typeof bundleInput === 'object') ? bundleInput : {};
        const overwrite = Boolean(options.overwrite);
        const stats = {
            subtitleAdded: 0,
            subtitleSkipped: 0,
            scrollAdded: 0,
            overlayAdded: 0,
            decorAdded: 0,
            totalAdded: 0,
        };

        // 1. T字幕预设 (plus optional .ass converted styles)
        const subMap = { ...(b.subtitlePresets || {}) };
        for (const assItem of (Array.isArray(b.assSources) ? b.assSources : [])) {
            try {
                const parsedAss = parseAssStylesToPresets(assItem.content || '', '☁️ 云端ASS');
                Object.assign(subMap, parsedAss.presets || {});
            } catch (_) {}
        }
        const subEntries = Object.entries(subMap);
        if (subEntries.length > 0 && window.ReelsStyleEngine?.importSubtitlePresets) {
            const grouped = {};
            const ungrouped = {};
            const srcGroups = b.subtitlePresetGroups || {};
            for (const [name, st] of subEntries) {
                const gName = String(srcGroups[name] || options.defaultSubtitleGroup || '☁️ 云端预设库').trim();
                const norm = _sanitizeStyleObject(st);
                if (!Object.keys(norm).length) continue;
                (grouped[gName] ||= {})[name] = norm;
            }
            for (const [gName, mapObj] of Object.entries(grouped)) {
                const res = window.ReelsStyleEngine.importSubtitlePresets(JSON.stringify({ presets: mapObj }), overwrite, gName);
                stats.subtitleAdded += (res?.added?.length || 0) + (res?.conflicts?.length || 0);
                stats.subtitleSkipped += (res?.duplicates?.length || 0) + (res?.skipped?.length || 0);
            }
            void ungrouped;
        }

        // 2. 滚动字幕样式预设
        const incomingScroll = b.scrollStylePresets && typeof b.scrollStylePresets === 'object' ? b.scrollStylePresets : {};
        if (Object.keys(incomingScroll).length > 0) {
            const curScroll = _safeJsonParseObject(
                typeof localStorage !== 'undefined' ? localStorage.getItem('reels_scroll_style_presets') : '{}'
            );
            let scrollChanged = false;
            for (const [k, v] of Object.entries(incomingScroll)) {
                const cleanKey = String(k || '').trim();
                if (!cleanKey || cleanKey === '__proto__' || cleanKey === 'constructor' || cleanKey === 'prototype' || !v || typeof v !== 'object') continue;
                if (curScroll[cleanKey] && !overwrite) continue;
                curScroll[cleanKey] = v;
                stats.scrollAdded++;
                scrollChanged = true;
            }
            if (scrollChanged) {
                try {
                    if (window._reelsState?.overlayPanel?._setCustomScrollStylePresets) {
                        window._reelsState.overlayPanel._setCustomScrollStylePresets(curScroll);
                    } else if (typeof localStorage !== 'undefined') {
                        localStorage.setItem('reels_scroll_style_presets', JSON.stringify(curScroll));
                    }
                    window._reelsState?.overlayPanel?._refreshScrollStylePresetSelect?.();
                } catch (_) {}
            }
        }

        // 3. 覆层组合预设
        const incomingOverlay = b.overlayGroupPresets && typeof b.overlayGroupPresets === 'object' ? b.overlayGroupPresets : {};
        if (Object.keys(incomingOverlay).length > 0) {
            const builtinOverlayNames = new Set(Object.keys(window.REELS_BUILTIN_OVERLAY_GROUP_PRESETS || {}));
            const curOverlay = _safeJsonParseObject(
                window.electronAPI?.readOverlayGroupPresets?.()
                || (typeof localStorage !== 'undefined' ? localStorage.getItem('reels_overlay_group_presets') : '{}')
            );
            let ovChanged = false;
            for (const [k, v] of Object.entries(incomingOverlay)) {
                const cleanKey = String(k || '').trim();
                if (!cleanKey || builtinOverlayNames.has(cleanKey) || cleanKey === '__proto__' || cleanKey === 'constructor' || cleanKey === 'prototype' || !v || typeof v !== 'object') continue;
                if (curOverlay[cleanKey] && !overwrite) continue;
                curOverlay[cleanKey] = v;
                stats.overlayAdded++;
                ovChanged = true;
            }
            if (ovChanged) {
                try {
                    if (window._reelsState?.overlayPanel?._setOverlayGroupPresets) {
                        window._reelsState.overlayPanel._setOverlayGroupPresets(curOverlay);
                    } else if (window.electronAPI?.saveOverlayGroupPresets) {
                        window.electronAPI.saveOverlayGroupPresets(JSON.stringify(curOverlay));
                    } else if (typeof localStorage !== 'undefined') {
                        localStorage.setItem('reels_overlay_group_presets', JSON.stringify(curOverlay));
                    }
                    window._reelsState?.overlayPanel?._refreshOverlayGroupPresetSelect?.();
                } catch (_) {}
            }
        }

        // 4. 点缀 / 小图标氛围预设
        const incomingDecor = b.decorPresets && typeof b.decorPresets === 'object' ? b.decorPresets : {};
        if (Object.keys(incomingDecor).length > 0) {
            const curDecor = _safeJsonParseObject(
                window.electronAPI?.readDecorPresets?.()
                || (typeof localStorage !== 'undefined' ? localStorage.getItem('reels_decor_presets') : '{}')
            );
            let decChanged = false;
            for (const [k, v] of Object.entries(incomingDecor)) {
                const cleanKey = String(k || '').trim();
                if (!cleanKey || cleanKey === '__proto__' || cleanKey === 'constructor' || cleanKey === 'prototype' || !v || typeof v !== 'object') continue;
                if (curDecor[cleanKey] && !overwrite) continue;
                curDecor[cleanKey] = v;
                stats.decorAdded++;
                decChanged = true;
            }
            if (decChanged) {
                try {
                    const serializedDecor = JSON.stringify(curDecor);
                    if (window.electronAPI?.saveDecorPresets) {
                        window.electronAPI.saveDecorPresets(serializedDecor);
                    }
                    if (typeof localStorage !== 'undefined') {
                        localStorage.setItem('reels_decor_presets', serializedDecor);
                    }
                    window._reelsState?.decorPanel?._refreshCustomPresetsUI?.();
                } catch (_) {}
            }
        }

        stats.totalAdded = stats.subtitleAdded + stats.scrollAdded + stats.overlayAdded + stats.decorAdded;
        try { if (typeof _reelsRefreshPresetList === 'function') _reelsRefreshPresetList(); } catch (_) {}
        return stats;
    }

    function openCloudPresetExportModal() {
        document.getElementById('vk-cloud-preset-export-modal')?.remove();
        const { counts } = collectCustomPresetsBundle();
        const modal = document.createElement('div');
        modal.id = 'vk-cloud-preset-export-modal';
        modal.style.cssText = 'position:fixed;inset:0;z-index:100500;background:rgba(2,6,23,0.82);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;padding:16px;';
        modal.innerHTML = `
            <div style="width:min(520px,95vw);background:#0f172a;border:1px solid rgba(56,189,248,0.45);border-radius:14px;padding:18px 20px;color:#e2e8f0;box-shadow:0 24px 70px rgba(0,0,0,0.85);">
                <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
                    <strong style="font-size:15px;color:#f8fafc;">📦 一键导出云端预设包（Google Drive 上传用）</strong>
                    <button type="button" class="vkp-exp-close" style="background:none;border:none;color:#94a3b8;font-size:20px;cursor:pointer;">✕</button>
                </div>
                <p style="font-size:12px;color:#94a3b8;margin:0 0 12px;line-height:1.5;">
                    自动打包您在本机保存的全部<b>自定义预设</b>（内置模板无需导出）。导出后上传到您 Google Drive 的共享文件夹（设为「知道链接的任何人可查看」），即可在其他电脑联网一键获取。
                </p>
                <div style="display:flex;flex-direction:column;gap:8px;padding:10px 12px;background:rgba(15,23,42,0.85);border:1px solid rgba(148,163,184,0.2);border-radius:8px;margin-bottom:12px;">
                    <label style="display:flex;align-items:center;justify-content:space-between;font-size:12.5px;cursor:pointer;">
                        <span><input type="checkbox" id="vkp-inc-sub" ${counts.subtitle > 0 ? 'checked' : ''}> 🎨 T字幕自定义预设</span>
                        <span style="color:#7dd3fc;font-weight:700;">${counts.subtitle} 款</span>
                    </label>
                    <label style="display:flex;align-items:center;justify-content:space-between;font-size:12.5px;cursor:pointer;">
                        <span><input type="checkbox" id="vkp-inc-scroll" ${counts.scroll > 0 ? 'checked' : ''}> 📜 滚动字幕/祈祷卡自定义预设</span>
                        <span style="color:#7dd3fc;font-weight:700;">${counts.scroll} 款</span>
                    </label>
                    <label style="display:flex;align-items:center;justify-content:space-between;font-size:12.5px;cursor:pointer;">
                        <span><input type="checkbox" id="vkp-inc-ovl" ${counts.overlay > 0 ? 'checked' : ''}> 🧩 覆层组合自定义预设</span>
                        <span style="color:#7dd3fc;font-weight:700;">${counts.overlay} 款</span>
                    </label>
                    <label style="display:flex;align-items:center;justify-content:space-between;font-size:12.5px;cursor:pointer;">
                        <span><input type="checkbox" id="vkp-inc-decor" ${counts.decor > 0 ? 'checked' : ''}> ✨ 小图标/点缀氛围预设</span>
                        <span style="color:#7dd3fc;font-weight:700;">${counts.decor} 款</span>
                    </label>
                </div>
                <div style="font-size:11.5px;color:#cbd5e1;background:rgba(14,165,233,0.1);border:1px solid rgba(56,189,248,0.25);border-radius:8px;padding:8px 10px;line-height:1.55;margin-bottom:14px;">
                    <b>☁️ 谷歌预设库 3 步用法：</b><br>
                    1️⃣ 点下方按钮导出 <code>.vkpreset.json</code> 文件；<br>
                    2️⃣ 在 Google Drive 新建文件夹（如 <code>VideoKit预设库</code>）传进去，右键共享设为「知道链接的任何人可查看」；<br>
                    3️⃣ 把文件夹链接贴到 <b>「☁️ 云端中控 → 🎨 云端预设库独立链接」</b>，点联网同步即全员秒装！
                </div>
                <div style="display:flex;justify-content:flex-end;gap:8px;">
                    <button type="button" class="vkp-exp-cancel" style="padding:7px 14px;background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.16);color:#cbd5e1;border-radius:7px;cursor:pointer;font-size:12px;">取消</button>
                    <button type="button" class="vkp-exp-go" style="padding:7px 16px;background:linear-gradient(135deg,#0ea5e9,#2563eb);border:1px solid #38bdf8;color:#fff;border-radius:7px;cursor:pointer;font-size:12px;font-weight:700;">📦 一键导出 (${counts.total} 款)</button>
                </div>
            </div>`;
        document.body.appendChild(modal);
        modal.querySelector('.vkp-exp-close')?.addEventListener('click', () => modal.remove());
        modal.querySelector('.vkp-exp-cancel')?.addEventListener('click', () => modal.remove());
        modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });
        modal.querySelector('.vkp-exp-go')?.addEventListener('click', () => {
            try {
                const res = exportUnifiedCloudPresetBundle({
                    include: {
                        subtitle: !!modal.querySelector('#vkp-inc-sub')?.checked,
                        scroll: !!modal.querySelector('#vkp-inc-scroll')?.checked,
                        overlay: !!modal.querySelector('#vkp-inc-ovl')?.checked,
                        decor: !!modal.querySelector('#vkp-inc-decor')?.checked,
                    },
                });
                modal.remove();
                if (typeof showToast === 'function') {
                    showToast(`📦 已导出 ${res.selectedCount} 款自定义预设：${res.filename}`, 'success', 4500);
                }
            } catch (err) {
                alert(err?.message || '暂无自定义预设可导出');
            }
        });
    }

    function _loadFavorites() {
        try {
            const raw = JSON.parse(localStorage.getItem(FAVORITES_STORAGE_KEY) || '[]');
            return new Set(Array.isArray(raw) ? raw : []);
        } catch {
            return new Set();
        }
    }

    function _saveFavorites(favSet) {
        try {
            localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(Array.from(favSet)));
        } catch (_) {}
    }

    function _loadCommunityPacks() {
        try {
            const cached = JSON.parse(localStorage.getItem(ONLINE_CACHE_KEY) || 'null');
            if (cached && Array.isArray(cached.packs) && cached.packs.length > 0) {
                return { packs: cached.packs, syncedAt: cached.syncedAt || 0, source: 'remote-cache' };
            }
        } catch (_) {}
        return { packs: BUILTIN_COMMUNITY_PACKS, syncedAt: 0, source: 'builtin' };
    }

    function _saveCommunityPacks(packs) {
        try {
            localStorage.setItem(ONLINE_CACHE_KEY, JSON.stringify({ packs, syncedAt: Date.now() }));
        } catch (_) {}
    }

    function _buildDynamicPreviewSegments(customSentence) {
        const raw = String(customSentence || '').trim();
        if (!raw) return QUICK_TEXT_SCRIPTS[1].segments;
        const words = raw.split(/\s+/).filter(Boolean);
        if (words.length <= 1) {
            const chars = Array.from(raw);
            const seg1 = chars.slice(0, Math.ceil(chars.length / 2)).join('');
            const seg2 = chars.slice(Math.ceil(chars.length / 2)).join('') || seg1;
            return [
                { start: 0, end: 3, text: raw, words: [{ word: raw, start: 0, end: 3 }] },
                { start: 3, end: 6, text: seg1, words: [{ word: seg1, start: 3, end: 6 }] },
                { start: 6, end: 9, text: seg2, words: [{ word: seg2, start: 6, end: 9 }] },
            ];
        }
        const buildSeg = (chunk, start, end) => {
            const dur = (end - start) / Math.max(1, chunk.length);
            return {
                start,
                end,
                text: chunk.join(' '),
                words: chunk.map((w, i) => ({ word: w, start: start + i * dur, end: start + (i + 1) * dur })),
            };
        };
        const c1 = words.slice(0, Math.min(4, words.length));
        const c2 = words.length > 4 ? words.slice(4, 8) : words.slice(0, Math.min(4, words.length));
        return [buildSeg(c1, 0, 3), buildSeg(c2, 3, 6), buildSeg(c1, 6, 9)];
    }

    function _drawBackdrop(ctx, width, height, sceneId, posterImg) {
        ctx.save();
        if (sceneId === 'video' && posterImg) {
            const ir = posterImg.naturalWidth / Math.max(1, posterImg.naturalHeight);
            const cr = width / height;
            let dw = width, dh = height, dx = 0, dy = 0;
            if (ir > cr) {
                dw = height * ir;
                dx = (width - dw) * 0.5;
            } else {
                dh = width / ir;
                dy = (height - dh) * 0.5;
            }
            ctx.drawImage(posterImg, dx, dy, dw, dh);
            ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
            ctx.fillRect(0, 0, width, height);
            ctx.restore();
            return;
        }
        if (sceneId === 'warm') {
            const g = ctx.createLinearGradient(0, 0, width, height);
            g.addColorStop(0, '#431407');
            g.addColorStop(0.5, '#7c2d12');
            g.addColorStop(1, '#1c1917');
            ctx.fillStyle = g;
        } else if (sceneId === 'daylight') {
            const g = ctx.createLinearGradient(0, 0, 0, height);
            g.addColorStop(0, '#e2e8f0');
            g.addColorStop(0.6, '#cbd5e1');
            g.addColorStop(1, '#94a3b8');
            ctx.fillStyle = g;
        } else if (sceneId === 'cyber') {
            const g = ctx.createLinearGradient(0, 0, width, height);
            g.addColorStop(0, '#0f172a');
            g.addColorStop(0.45, '#3b0764');
            g.addColorStop(1, '#082f49');
            ctx.fillStyle = g;
        } else {
            const g = ctx.createLinearGradient(0, 0, 0, height);
            g.addColorStop(0, '#0b0d17');
            g.addColorStop(1, '#14172b');
            ctx.fillStyle = g;
        }
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
    }

    /**
     * Launch the full-featured Animated Subtitle Effect Preview Window.
     * Supports standalone invocation OR callback `{ currentVal, onSelect, initialGroup }`.
     */
    function reelsOpenSubtitlePresetLibrary(options = {}) {
        if (typeof options === 'function') options = { onSelect: options };
        if (!window.ReelsStyleEngine?.getPresetsByCategory) return;

        // Avoid duplicate open modals
        document.querySelectorAll('.reels-subtitle-preset-library').forEach(el => el.remove());

        const hiddenInput = document.getElementById('reels-preset-select');
        const initialCurrentName = String(options.currentVal ?? hiddenInput?.value ?? '').trim();
        const { categorized = [], presetsMap = {} } = window.ReelsStyleEngine.getPresetsByCategory();
        const myPresetNames = categorized.find(g => g.category === '💾 我的预设')?.names || [];
        const favorites = _loadFavorites();
        const currentAppliedStyle = (typeof _readStyleFromUI === 'function' ? _readStyleFromUI() : null)
            || window.ReelsStyleEngine.mergeStyle({});

        const NEW_VIRAL_CODES = new Set(Array.from({ length: 137 }, (_, i) => `sub-${128 + i}`));

        // Build flat item metadata array
        const items = [];
        categorized.forEach(group => {
            const isCustomGroup = group.category.startsWith('💾');
            group.names.forEach(name => {
                const rawStyle = presetsMap[name] || {};
                const merged = window.ReelsStyleEngine.mergeStyle(rawStyle);
                const code = typeof window.getSubtitlePresetCode === 'function' ? window.getSubtitlePresetCode(name) : '';
                const feat = getEffectFeatureTags(merged);
                const animated = (merged.anim_in_type && merged.anim_in_type !== 'none')
                    || merged.box_wipe_enabled || merged.dynamic_box || merged.karaoke_highlight || merged.highlight_enabled;
                items.push({
                    index: items.length,
                    name,
                    code,
                    category: group.category,
                    isCustom: isCustomGroup,
                    isNewViral: NEW_VIRAL_CODES.has(code),
                    isOnlineImported: group.category.includes('🌐') || name.startsWith('🌐') || name.startsWith('🎭') || name.startsWith('📰 社区_'),
                    style: merged,
                    animated: Boolean(animated),
                    featureKeys: feat.keys,
                    tags: feat.tags,
                    searchBlob: `${code} ${name} ${merged.font_family || ''} ${merged.anim_in_type || ''} ${group.category} ${feat.tags.join(' ')}`.toLowerCase(),
                });
            });
        });

        const modal = document.createElement('div');
        modal.className = 'reels-subtitle-preset-library';

        const countAll = items.length;
        const countPhilippines = items.filter(it => it.category.includes('菲律宾') || it.name.includes('🇵🇭') || /^sub-(38[89]|39\d|40\d|41[0-6])$/i.test(it.code)).length;
        const isChristmasSubtitleItem = (it) => Boolean(
            it && (
                it.category.includes('圣诞')
                || it.category.includes('冬天雪景')
                || /(圣诞|平安夜|冬青|伯利恒|姜饼|拐杖糖|棒棒糖|帆船|灯船|小绵羊|小羔羊|小火车|火漆|马槽|三博士|金毛犬|红皮卡|街灯|驼鹿|泰迪熊|八音盒|雪球|雪人|驯鹿)/.test(it.name)
                || /[🎄🎅⛄🦌🍪⛵🐑🍭🍬🚂💌👶👑🐶🛻🏠🏮🫎🧸🎀🎶]/.test(it.name)
                || /^sub-(5[4-8]|24[5-9]|250|28[89]|29\d|30\d|31[01]|34[5689]|35\d|36[0-27]|396|41[7-9]|42\d|43\d|44\d|45[0-4])$/i.test(it.code)
            )
        );
        const countChristmas = items.filter(isChristmasSubtitleItem).length;
        const countThanksgiving = items.filter(it => it.category.includes('感恩节') || /^sub-(229|23\d|24[0-4])$/i.test(it.code)).length;
        const countNew = items.filter(it => it.isNewViral).length;
        const countFav = items.filter(it => favorites.has(it.name)).length;
        const countOnline = items.filter(it => it.isOnlineImported).length;
        const isNewYearSub = (it) => Boolean(it && (it.category.includes('跨年') || /2027|跨年|新年|元旦|new year/i.test(it.name)));
        const isFaithSub = (it) => Boolean(it && (it.category.includes('祈祷') || it.category.includes('圣经') || it.category.includes('信仰') || /祷告|圣经|神圣|十字|天堂|阿门|amen|prayer|bible|jesus|god|blessing/i.test(it.name)));
        const matchSubTypeGroup = (it, grp) => {
            if (!it) return false;
            if (grp === '__type_word_pop__') return it.featureKeys.has('word_pop');
            if (grp === '__type_box__') return it.featureKeys.has('box') || /底框|胶囊|贴条|底带|丝带|便签|卡片/.test(it.name);
            if (grp === '__type_glow_3d__') return it.featureKeys.has('glow') || it.featureKeys.has('3d') || it.featureKeys.has('gradient');
            if (grp === '__type_brush_type__') return it.featureKeys.has('cutout') || it.featureKeys.has('laser_type') || /手写|笔刷|剪报|打字/.test(it.name);
            if (grp === '__type_clean_roll__') return it.featureKeys.has('rolling') || (!it.featureKeys.has('box') && !it.featureKeys.has('3d') && !it.featureKeys.has('cutout'));
            return true;
        };
        const countTypeWordPop = items.filter(it => matchSubTypeGroup(it, '__type_word_pop__')).length;
        const countTypeBox = items.filter(it => matchSubTypeGroup(it, '__type_box__')).length;
        const countTypeGlow3d = items.filter(it => matchSubTypeGroup(it, '__type_glow_3d__')).length;
        const countTypeBrushType = items.filter(it => matchSubTypeGroup(it, '__type_brush_type__')).length;
        const countTypeCleanRoll = items.filter(it => matchSubTypeGroup(it, '__type_clean_roll__')).length;
        const countNewYear = items.filter(isNewYearSub).length;
        const countFaith = items.filter(isFaithSub).length;
        const SUB_FAV_FOLDERS_KEY = 'reels_subtitle_preset_fav_folders_v1';
        const loadSubFavFolders = () => {
            try {
                const raw = JSON.parse(localStorage.getItem(SUB_FAV_FOLDERS_KEY) || '[]');
                if (!Array.isArray(raw)) return [];
                return raw.filter(f => f && f.id && f.name).map(f => ({
                    id: String(f.id),
                    name: String(f.name).trim(),
                    items: Array.isArray(f.items) ? [...new Set(f.items.map(String))] : [],
                }));
            } catch (_) { return []; }
        };
        const saveSubFavFolders = (list) => {
            try { localStorage.setItem(SUB_FAV_FOLDERS_KEY, JSON.stringify(list)); } catch (_) {}
        };
        let subFavFolders = loadSubFavFolders();
        const maxSubCodeNum = items.reduce((mx, it) => {
            const m = String(it.code || '').match(/^sub-(\d+)$/i);
            return m ? Math.max(mx, Number(m[1])) : mx;
        }, 244);

        const categoryButtonsHtml = categorized.map(g =>
            `<button type="button" class="rsp-nav-btn" data-group="${_esc(g.category)}"><span>${_esc(g.category)}</span><small>${g.names.length}</small></button>`
        ).join('');

        const cardsHtml = items.map(it => {
            const codeBadge = it.code ? `<span class="rsp-code-badge">${_esc(it.code)}</span>` : '';
            const isFav = favorites.has(it.name);
            const tagHtml = it.tags.slice(0, 2).map(t => `<span class="rsp-tag">${_esc(t)}</span>`).join('');
            return `<article class="rsp-card${it.name === initialCurrentName ? ' is-selected' : ''}" data-index="${it.index}" data-name="${_esc(it.name)}" data-group="${_esc(it.category)}" data-animated="${it.animated ? 'true' : 'false'}">
                <div class="rsp-card-media">
                    <canvas class="rsp-preview-canvas" width="270" height="480" data-index="${it.index}" aria-label="${_esc(it.name)}"></canvas>
                    <button type="button" class="rsp-fav-btn${isFav ? ' is-fav' : ''}" title="收藏 / 取消收藏">${isFav ? '★' : '☆'}</button>
                    ${it.animated ? '<span class="rsp-motion-pill">▶ 动效</span>' : ''}
                </div>
                <div class="rsp-name" title="${_esc(it.name)}">${codeBadge}${_esc(it.name)}</div>
                <div class="rsp-tags-row">${tagHtml}<span class="rsp-font-chip">${_esc(it.style.font_family || 'Arimo')}</span></div>
                <div class="rsp-card-actions">
                    <button type="button" class="rsp-use">选用</button>
                    ${it.isCustom ? '<button type="button" class="rsp-move-group">分组</button><button type="button" class="rsp-delete">删除</button>' : ''}
                </div>
            </article>`;
        }).join('');

        modal.innerHTML = `<div class="rsp-shell">
            <header>
                <div class="rsp-header-title">
                    <h2>🎬 字幕效果独立预览窗</h2>
                    <span class="rsp-total-badge">共 ${countAll} 款 · sub-01 ~ sub-${maxSubCodeNum}</span>
                </div>
                <div class="rsp-header-controls">
                    <input type="text" class="rsp-search-input" placeholder="🔍 搜索编号 / 名称 / 字体 (如 sub-128 / Hormozi / 3D / 霓虹)...">
                    <button type="button" class="rsp-action-btn rsp-toggle-online" title="联网读取 Google Drive 云端预设库、免费爆款包、导入 .ASS / JSON">🌐 云端预设库 / 网络爆款</button>
                    <button type="button" class="rsp-action-btn rsp-export-bundle" title="一键导出本机 T字幕/滚动/覆层/点缀自定义预设包（可上传 Google Drive）">📤 导出预设</button>
                    <button type="button" class="rsp-action-btn rsp-quick-import-file" title="直接选择本地 .json 或 .ass / .ssa 特效文件">📥 导入 .JSON / .ASS</button>
                    <button type="button" class="rsp-clear-mine" ${myPresetNames.length ? '' : 'disabled'} title="只删除“我的预设”分组">清空自存</button>
                    <button type="button" class="rsp-close" title="关闭 (ESC)">✕</button>
                </div>
            </header>
            <div class="rsp-online-drawer" hidden></div>
            <div class="rsp-main">
                <aside>
                    <div class="rsp-aside-label">🎭 按效果类型</div>
                    <button type="button" class="rsp-nav-btn active" data-group="all"><span>全部字幕效果</span><small>${countAll}</small></button>
                    <button type="button" class="rsp-nav-btn" data-group="__type_word_pop__"><span>🔥 逐词焦点 / 口播爆款</span><small>${countTypeWordPop}</small></button>
                    <button type="button" class="rsp-nav-btn" data-group="__type_box__"><span>🎯 底框 / 胶囊贴条</span><small>${countTypeBox}</small></button>
                    <button type="button" class="rsp-nav-btn" data-group="__type_glow_3d__"><span>✨ 辉光霓虹 / 3D渐变</span><small>${countTypeGlow3d}</small></button>
                    <button type="button" class="rsp-nav-btn" data-group="__type_brush_type__"><span>✍️ 笔刷剪报 / 激光打字</span><small>${countTypeBrushType}</small></button>
                    <button type="button" class="rsp-nav-btn" data-group="__type_clean_roll__"><span>🎤 多行滚词 / 极简纯净</span><small>${countTypeCleanRoll}</small></button>

                    <div class="rsp-aside-label">🎉 节日与主题专区</div>
                    <button type="button" class="rsp-nav-btn" data-group="__christmas__" style="border-color:rgba(248,113,113,0.55);background:linear-gradient(135deg,rgba(185,28,28,0.18),rgba(21,128,61,0.16));"><span style="color:#fef08a;font-weight:700;">🎄 圣诞节字幕大爆贴</span><small>${countChristmas}</small></button>
                    <button type="button" class="rsp-nav-btn" data-group="__newyear__"><span>🎆 跨年 2027 专区</span><small>${countNewYear}</small></button>
                    <button type="button" class="rsp-nav-btn" data-group="__thanksgiving__"><span>🍂 感恩节 · 极简秋日</span><small>${countThanksgiving}</small></button>
                    <button type="button" class="rsp-nav-btn" data-group="__philippines__" style="border-color:rgba(56,189,248,0.45);background:rgba(14,165,233,0.12);"><span style="color:#bae6fd;font-weight:700;">🇵🇭 菲律宾效果专区</span><small>${countPhilippines}</small></button>
                    <button type="button" class="rsp-nav-btn" data-group="__faith__"><span>🕊️ 祷告 / 圣经信仰</span><small>${countFaith}</small></button>
                    <button type="button" class="rsp-nav-btn" data-group="__new_viral__"><span>✨ 2026新增100款爆款</span><small>${countNew}</small></button>

                    <div class="rsp-aside-label" style="display:flex;justify-content:space-between;align-items:center;">
                        <span>⭐ 我的收藏与文件夹</span>
                        <button type="button" class="rsp-add-fav-folder-btn" title="新建收藏文件夹" style="font-size:10px;padding:1px 6px;border-radius:4px;border:1px solid rgba(250,204,21,0.45);background:rgba(250,204,21,0.14);color:#fde68a;cursor:pointer;">+ 文件夹</button>
                    </div>
                    <div class="rsp-fav-folder-creator" style="display:none;gap:4px;margin-bottom:4px;">
                        <input type="text" class="rsp-fav-folder-input" maxlength="24" placeholder="如：圣诞常用 / 祷告金句" style="flex:1;min-width:0;font-size:11px;padding:3px 6px;border-radius:5px;border:1px solid rgba(250,204,21,0.4);background:rgba(15,23,42,0.7);color:#f8fafc;">
                        <button type="button" class="rsp-fav-folder-confirm" style="font-size:10.5px;padding:3px 7px;border-radius:5px;border:1px solid #22c55e;background:#15803d;color:#fff;cursor:pointer;">建</button>
                    </div>
                    <button type="button" class="rsp-nav-btn" data-group="__favorites__"><span>⭐ 全部收藏</span><small class="rsp-fav-count">${countFav}</small></button>
                    <div class="rsp-fav-folders-list"></div>
                    <button type="button" class="rsp-nav-btn" data-group="__online_imported__"><span>🌐 网络/ASS导入效果</span><small>${countOnline}</small></button>

                    <div class="rsp-aside-label">🎛️ 细节特性叠加筛选</div>
                    <div class="rsp-feature-chips">
                        <button type="button" class="rsp-chip" data-feat="word_pop">🔥 逐词焦点</button>
                        <button type="button" class="rsp-chip" data-feat="glow">✨ 辉光霓虹</button>
                        <button type="button" class="rsp-chip" data-feat="rolling">🎤 多行滚词</button>
                        <button type="button" class="rsp-chip" data-feat="cutout">✂️ 剪报笔刷</button>
                        <button type="button" class="rsp-chip" data-feat="3d">🧊 3D立体</button>
                        <button type="button" class="rsp-chip" data-feat="laser_type">⌨️ 打字激光</button>
                        <button type="button" class="rsp-chip" data-feat="gradient">🎨 渐变色</button>
                        <button type="button" class="rsp-chip" data-feat="box">🎯 底框</button>
                    </div>
                    <details class="rsp-more-cats-details" style="margin-top:6px;">
                        <summary class="rsp-aside-label" style="cursor:pointer;list-style:none;">📂 展开更多细分目录 (${categorized.length}) ▸</summary>
                        <div style="margin-top:4px;">${categoryButtonsHtml}</div>
                    </details>
                </aside>
                <section class="rsp-grid-pane">
                    <div class="rsp-filter-status"></div>
                    <div class="rsp-grid">${cardsHtml || '<p>暂无预设</p>'}</div>
                </section>
                <aside class="rsp-stage" aria-label="右侧高清实时效果预览台">
                    <div class="rsp-stage-header">
                        <div class="rsp-stage-title-wrap">
                            <span class="rsp-stage-code"></span>
                            <h3 class="rsp-stage-name">点击左侧任意效果即时预览</h3>
                        </div>
                        <button type="button" class="rsp-stage-folder" title="归类到收藏文件夹" style="margin-right:4px;padding:3px 7px;border-radius:6px;border:1px solid rgba(250,204,21,0.4);background:rgba(250,204,21,0.12);color:#fde68a;cursor:pointer;font-size:12px;">📁</button>
                        <button type="button" class="rsp-stage-fav" title="收藏当前效果">☆</button>
                    </div>
                    <div class="rsp-stage-viewport">
                        <canvas class="rsp-stage-canvas" width="360" height="640"></canvas>
                        <button type="button" class="rsp-compare-btn" title="按住临时显示当前视频原样式进行对比">👁️ 按住对比当前</button>
                    </div>
                    <div class="rsp-stage-transport">
                        <button type="button" class="rsp-play-toggle">⏸ 暂停</button>
                        <input type="range" class="rsp-scrub" min="0" max="9" step="0.05" value="1.4">
                        <span class="rsp-time-readout">1.4s</span>
                        <select class="rsp-speed-select" title="播放倍速">
                            <option value="0.5">0.5x</option>
                            <option value="1" selected>1.0x</option>
                            <option value="1.5">1.5x</option>
                        </select>
                    </div>
                    <div class="rsp-stage-scenes">
                        <span>背景场景:</span>
                        <button type="button" class="rsp-scene-btn active" data-scene="dark">🌑 暗夜</button>
                        <button type="button" class="rsp-scene-btn" data-scene="warm">🌅 暖色</button>
                        <button type="button" class="rsp-scene-btn" data-scene="daylight">☀️ 白底</button>
                        <button type="button" class="rsp-scene-btn" data-scene="cyber">🌆 霓虹</button>
                        <button type="button" class="rsp-scene-btn" data-scene="video">🖼️ 画面</button>
                    </div>
                    <div class="rsp-stage-script">
                        <input type="text" class="rsp-custom-text" placeholder="输入自定义测试台词 (实时预览)..." value="">
                        <div class="rsp-script-pills">
                            <button type="button" data-script="bilingual" class="active">中英双语</button>
                            <button type="button" data-script="ph_tagalog">🇵🇭 菲律宾语</button>
                            <button type="button" data-script="xmas_blessing">🎄 圣诞祝福</button>
                            <button type="button" data-script="en_viral">英文爆款</button>
                            <button type="button" data-script="zh_hook">中文金句</button>
                            <button type="button" data-script="faith">信仰金句</button>
                        </div>
                    </div>
                    <div class="rsp-stage-specs"></div>
                    <div class="rsp-stage-cta">
                        <button type="button" class="rsp-stage-apply">✅ 立即应用此效果</button>
                        <button type="button" class="rsp-stage-save-copy" title="另存到我的预设并自定义分组">💾 另存</button>
                    </div>
                </aside>
            </div>
        </div>`;

        document.body.appendChild(modal);

        // ── Runtime State & Renderers ──
        let activeGroup = options.initialGroup || 'all';
        let selectedItem = items.find(it => it.name === initialCurrentName) || null;
        if (activeGroup === '__christmas__' && (!selectedItem || !isChristmasSubtitleItem(selectedItem))) {
            selectedItem = items.find(it => it.code === 'sub-417') || items.find(isChristmasSubtitleItem) || selectedItem;
        } else if (activeGroup === '__philippines__' && (!selectedItem || !(selectedItem.category.includes('菲律宾') || selectedItem.name.includes('🇵🇭')))) {
            selectedItem = items.find(it => it.code === 'sub-388') || selectedItem;
        }
        if (!selectedItem) {
            selectedItem = items.find(it => it.code === 'sub-128') || items[0] || null;
        }
        modal.querySelectorAll('.rsp-card').forEach(c => c.classList.toggle('is-selected', Boolean(selectedItem && c.dataset.name === selectedItem.name)));
        let previewOverrideItem = null; // Allows live previewing un-imported community/ASS items!
        let activeFeature = '';
        let stagePlaying = true;
        let stageTime = 1.4;
        let stageSpeed = 1.0;
        let stageScene = 'dark';
        const initialScriptId = activeGroup === '__christmas__'
            ? 'xmas_blessing'
            : (activeGroup === '__philippines__' ? 'ph_tagalog' : 'bilingual');
        const initialScriptObj = QUICK_TEXT_SCRIPTS.find(s => s.id === initialScriptId) || QUICK_TEXT_SCRIPTS[1];
        let stageSegments = initialScriptObj.segments;
        modal.querySelectorAll('.rsp-script-pills button').forEach(b => b.classList.toggle('active', b.dataset.script === initialScriptObj.id));
        let comparingOriginal = false;
        let lastTick = performance.now();
        let stageRafId = null;
        const activeCardRafs = new Set();
        let disposed = false;

        const stageCanvas = modal.querySelector('.rsp-stage-canvas');
        const stageCtx = stageCanvas.getContext('2d');
        const stageRenderer = window.ReelsCanvasRenderer ? new window.ReelsCanvasRenderer(stageCanvas) : null;
        if (stageRenderer) stageRenderer.setContextSegments(stageSegments);

        const posterImg = (() => {
            try {
                const t = typeof _getSelectedTask === 'function' ? _getSelectedTask() : null;
                if (t?.video && typeof window.reelsGetBackgroundPoster === 'function') {
                    return window.reelsGetBackgroundPoster(t.video);
                }
            } catch (_) {}
            return null;
        })();

        const getStaticPreviewTime = (style, seg) => {
            if (style.anim_in_type === 'free_scatter_orbit') {
                const lastSeg = stageSegments[stageSegments.length - 1] || seg;
                return Math.max(0.2, (lastSeg.end || seg.end) - 0.05);
            }
            const isBoxWipe = Boolean(style.box_wipe_enabled || style.anim_in_type === 'box_wipe');
            const isLineFocus = Boolean(style.active_line_focus_enabled || style.anim_in_type === 'line_focus');
            const isUnderline = style.anim_in_type === 'underline_sweep';
            const isStack = ['three_word_focus_stack', 'kinetic_glow_stack', 'rolling_rainbow_karaoke', 'rolling_quill_karaoke', 'rolling_word_escalator'].includes(style.anim_in_type);
            const isFeather = style.anim_in_type === 'feather_wipe' || style.anim_in_type === 'speech_feather_wipe';
            if (isBoxWipe) return seg.start + (seg.end - seg.start) * 0.65;
            if (isLineFocus) return seg.start + (seg.end - seg.start) * 0.35;
            if (isUnderline) return seg.start + 0.24;
            if (isStack) return seg.start + (seg.end - seg.start) * 0.52;
            if (isFeather) return seg.start + (seg.end - seg.start) * 0.72;
            return seg.end - 0.05;
        };

        const buildStaticCardStyle = (style) => {
            const isBoxWipe = Boolean(style.box_wipe_enabled || style.anim_in_type === 'box_wipe');
            const isLineFocus = Boolean(style.active_line_focus_enabled || style.anim_in_type === 'line_focus');
            const isPhDynamic = Boolean(
                style.ph_halo_mask_enabled || style.ph_divine_color_enabled || style.ph_row_follower_enabled
                || Number(style.ph_unread_blur_px) > 0 || style.ph_alternating_glass_chip
            );
            const preserve = isBoxWipe || isLineFocus || isPhDynamic || [
                'underline_sweep', 'three_word_focus_stack', 'kinetic_glow_stack',
                'rolling_rainbow_karaoke', 'rolling_quill_karaoke', 'rolling_word_escalator', 'free_scatter_orbit', 'feather_wipe', 'speech_feather_wipe',
            ].includes(style.anim_in_type);
            return {
                ...style,
                anim_in_type: isBoxWipe ? 'box_wipe' : (isLineFocus ? 'line_focus' : (preserve ? style.anim_in_type : 'none')),
                anim_out_type: 'none',
                dynamic_box: Boolean(style.dynamic_box),
                karaoke_highlight: (preserve || style.highlight_cumulative) ? Boolean(style.karaoke_highlight ?? true) : false,
                highlight_enabled: (preserve || style.highlight_cumulative) ? Boolean(style.highlight_enabled ?? true) : style.highlight_enabled,
                highlight_cumulative: Boolean(style.highlight_cumulative),
                word_pop: false,
                fullpage_typewriter: false,
            };
        };

        const cardRenderers = new WeakMap();
        const renderCardCanvas = (canvas, timeOverride = null, animated = false) => {
            if (!window.ReelsCanvasRenderer) return;
            const item = items[Number(canvas.dataset.index)];
            if (!item) return;
            let entry = cardRenderers.get(canvas);
            if (!entry) {
                const renderer = new window.ReelsCanvasRenderer(canvas);
                renderer.setContextSegments(stageSegments);
                entry = { renderer, ctx: canvas.getContext('2d') };
                cardRenderers.set(canvas, entry);
            }
            const { renderer, ctx } = entry;
            renderer.setContextSegments(stageSegments);
            const firstSeg = stageSegments[0];
            const t = timeOverride !== null ? timeOverride : getStaticPreviewTime(item.style, firstSeg);
            const activeSeg = animated
                ? (stageSegments.find(seg => t >= seg.start && t <= seg.end) || firstSeg)
                : firstSeg;
            ctx.save();
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.fillStyle = '#11111f';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.restore();
            ctx.save();
            ctx.scale(canvas.width / 1080, canvas.height / 1920);
            renderer.renderSubtitle(animated ? item.style : buildStaticCardStyle(item.style), activeSeg, t, 1080, 1920);
            ctx.restore();
            canvas.dataset.rendered = '1';
        };

        // ── Lazy Card Thumbnail Queue via IntersectionObserver (fast startup for 260+ presets) ──
        const lazyQueue = [];
        let lazyScheduled = false;
        const pumpLazyQueue = () => {
            lazyScheduled = false;
            if (disposed || !modal.isConnected) return;
            const batch = lazyQueue.splice(0, 4);
            for (const canvas of batch) {
                if (canvas.isConnected && canvas.closest('.rsp-card')?.style.display !== 'none') {
                    renderCardCanvas(canvas, null, false);
                }
            }
            if (lazyQueue.length > 0 && !lazyScheduled) {
                lazyScheduled = true;
                requestAnimationFrame(pumpLazyQueue);
            }
        };
        const thumbObserver = new IntersectionObserver(entries => {
            for (const ent of entries) {
                if (!ent.isIntersecting) continue;
                const canvas = ent.target;
                if (canvas.dataset.rendered !== '1') {
                    lazyQueue.push(canvas);
                    if (!lazyScheduled) {
                        lazyScheduled = true;
                        requestAnimationFrame(pumpLazyQueue);
                    }
                }
            }
        }, { root: modal.querySelector('.rsp-grid-pane'), rootMargin: '220px' });

        modal.querySelectorAll('.rsp-preview-canvas').forEach(canvas => {
            canvas._subtitlePresetDraw = () => renderCardCanvas(canvas, null, false);
            thumbObserver.observe(canvas);
            const card = canvas.closest('.rsp-card');
            let hoverRaf = null;
            card.addEventListener('mouseenter', () => {
                if (hoverRaf !== null) return;
                const startedAt = performance.now();
                const tick = (now) => {
                    activeCardRafs.delete(hoverRaf);
                    if (disposed || !card.isConnected || !card.getClientRects().length) { hoverRaf = null; return; }
                    const sec = ((now - startedAt) / 1000) % 9;
                    renderCardCanvas(canvas, sec, true);
                    hoverRaf = requestAnimationFrame(tick);
                    activeCardRafs.add(hoverRaf);
                };
                hoverRaf = requestAnimationFrame(tick);
                activeCardRafs.add(hoverRaf);
            });
            card.addEventListener('mouseleave', () => {
                if (hoverRaf !== null) cancelAnimationFrame(hoverRaf);
                activeCardRafs.delete(hoverRaf);
                hoverRaf = null;
                renderCardCanvas(canvas, null, false);
            });
        });

        window.reelsObservePresetFonts?.(
            modal,
            '.rsp-preview-canvas',
            canvas => items[Number(canvas.dataset.index)]?.style?.font_family,
            canvas => {
                canvas.dataset.rendered = '0';
                renderCardCanvas(canvas, null, false);
            }
        );

        // ── Stage Live Loop & Inspector Sync ──
        const syncStageHeaderAndSpecs = () => {
            const active = previewOverrideItem || selectedItem;
            if (!active) return;
            const st = active.style || {};
            const codeEl = modal.querySelector('.rsp-stage-code');
            const nameEl = modal.querySelector('.rsp-stage-name');
            const favBtn = modal.querySelector('.rsp-stage-fav');
            const applyBtn = modal.querySelector('.rsp-stage-apply');
            const specsEl = modal.querySelector('.rsp-stage-specs');

            if (codeEl) codeEl.textContent = active.code || (previewOverrideItem ? '试看未导入' : '自定义');
            if (nameEl) nameEl.textContent = active.name;
            if (favBtn) {
                const isFav = favorites.has(active.name);
                favBtn.textContent = isFav ? '★' : '☆';
                favBtn.classList.toggle('is-fav', isFav);
                favBtn.style.display = previewOverrideItem ? 'none' : '';
            }
            if (applyBtn) {
                applyBtn.textContent = previewOverrideItem ? '📥 导入并应用此免费效果' : '✅ 立即应用此效果';
            }
            if (specsEl) {
                const specPairs = [
                    ['字体', st.font_family || 'Arimo'],
                    ['字号', `${st.fontsize || 74}px`],
                    ['动效', st.anim_in_type || 'none'],
                    ['排版', st.mixed_layout && st.mixed_layout !== 'none' ? st.mixed_layout : `posY ${Math.round((st.pos_y ?? 0.5) * 100)}%`],
                ];
                specsEl.innerHTML = specPairs.map(([k, v]) =>
                    `<div class="rsp-spec-pill"><span>${_esc(k)}</span><strong>${_esc(v)}</strong></div>`
                ).join('');
            }
            // Ensure active font loads immediately for HD stage
            if (st.font_family && typeof window.getFontManager === 'function') {
                window.getFontManager().ensureFontsLoaded([st.font_family]).catch(() => {});
            }
        };

        const renderStageFrame = () => {
            if (!stageRenderer || !stageCtx) return;
            const active = comparingOriginal
                ? { name: '当前原样式', style: currentAppliedStyle }
                : (previewOverrideItem || selectedItem);
            if (!active) return;
            _drawBackdrop(stageCtx, stageCanvas.width, stageCanvas.height, stageScene, posterImg);
            const seg = stageSegments.find(s => stageTime >= s.start && stageTime <= s.end) || stageSegments[0];
            stageCtx.save();
            stageCtx.scale(stageCanvas.width / 1080, stageCanvas.height / 1920);
            stageRenderer.renderSubtitle(active.style, seg, stageTime, 1080, 1920);
            stageCtx.restore();
            const scrub = modal.querySelector('.rsp-scrub');
            const readout = modal.querySelector('.rsp-time-readout');
            if (scrub && Number(scrub.value) !== Number(stageTime.toFixed(2))) scrub.value = stageTime.toFixed(2);
            if (readout) readout.textContent = `${stageTime.toFixed(1)}s`;
        };

        const runStageLoop = (now) => {
            if (disposed || !modal.isConnected) return;
            const dt = Math.min(0.1, (now - lastTick) / 1000);
            lastTick = now;
            if (stagePlaying) {
                stageTime = (stageTime + dt * stageSpeed) % 9.0;
            }
            renderStageFrame();
            stageRafId = requestAnimationFrame(runStageLoop);
        };
        syncStageHeaderAndSpecs();
        stageRafId = requestAnimationFrame(runStageLoop);

        // ── Apply Action Helper ──
        const applyPresetName = (selectedVal, customStyleObj = null) => {
            if (customStyleObj && selectedVal && window.ReelsStyleEngine.saveNamedSubtitlePreset) {
                window.ReelsStyleEngine.saveNamedSubtitlePreset(selectedVal, customStyleObj, '🌐 网络爆款导入');
            }
            if (typeof options.onSelect === 'function') {
                options.onSelect(selectedVal || '');
                closeModal();
                return;
            }
            if (hiddenInput) {
                hiddenInput.value = selectedVal || '';
                const scope = typeof _getSubtitleStyleScope === 'function' ? _getSubtitleStyleScope() : 'task';
                const targets = scope === 'all'
                    ? (_reelsState.tasks || [])
                    : (scope === 'folder' && typeof _getCurrentReelsGroupTasks === 'function'
                        ? _getCurrentReelsGroupTasks()
                        : [typeof _getSelectedTask === 'function' ? _getSelectedTask() : null].filter(Boolean));
                targets.forEach(t => { t._subtitlePreset = ''; });
                if (typeof reelsLoadPresetQuick === 'function') reelsLoadPresetQuick();
                else if (typeof reelsLoadPreset === 'function') reelsLoadPreset();
            }
            const span = document.querySelector('#reels-preset-select-trigger span');
            if (span) {
                const disp = (selectedVal && typeof window.formatSubtitlePresetDisplayName === 'function')
                    ? window.formatSubtitlePresetDisplayName(selectedVal)
                    : selectedVal;
                span.textContent = disp || '-- 改全部样式 --';
            }
            closeModal();
        };

        const closeModal = () => {
            disposed = true;
            if (stageRafId !== null) cancelAnimationFrame(stageRafId);
            activeCardRafs.forEach(id => cancelAnimationFrame(id));
            activeCardRafs.clear();
            thumbObserver.disconnect();
            document.removeEventListener('keydown', onKeyDown);
            modal.remove();
        };

        const onKeyDown = (ev) => {
            if (ev.key === 'Escape') closeModal();
        };
        document.addEventListener('keydown', onKeyDown);

        // ── Filtering Logic ──
        const applyFilters = () => {
            const q = (modal.querySelector('.rsp-search-input')?.value || '').trim().toLowerCase();
            let shown = 0;
            modal.querySelectorAll('.rsp-card').forEach(card => {
                const it = items[Number(card.dataset.index)];
                if (!it) return;
                let matchGroup = true;
                if (activeGroup === '__favorites__') matchGroup = favorites.has(it.name);
                else if (activeGroup.startsWith('__favfolder_:')) {
                    const fid = activeGroup.slice('__favfolder_:'.length);
                    const folder = subFavFolders.find(f => f.id === fid);
                    matchGroup = Boolean(folder && folder.items.includes(it.name));
                }
                else if (activeGroup.startsWith('__type_')) matchGroup = matchSubTypeGroup(it, activeGroup);
                else if (activeGroup === '__philippines__') matchGroup = it.category.includes('菲律宾') || it.name.includes('🇵🇭') || /^sub-(38[89]|39\d|40\d|41[0-6])$/i.test(it.code);
                else if (activeGroup === '__christmas__') matchGroup = isChristmasSubtitleItem(it);
                else if (activeGroup === '__newyear__') matchGroup = isNewYearSub(it);
                else if (activeGroup === '__faith__') matchGroup = isFaithSub(it);
                else if (activeGroup === '__thanksgiving__') matchGroup = it.category.includes('感恩节') || /^sub-(229|23\d|24[0-4])$/i.test(it.code);
                else if (activeGroup === '__new_viral__') matchGroup = it.isNewViral;
                else if (activeGroup === '__online_imported__') matchGroup = it.isOnlineImported;
                else if (activeGroup !== 'all') matchGroup = it.category === activeGroup;

                const matchFeat = !activeFeature || it.featureKeys.has(activeFeature);
                const matchQuery = !q || it.searchBlob.includes(q);
                const visible = matchGroup && matchFeat && matchQuery;
                card.style.display = visible ? '' : 'none';
                if (visible) shown++;
            });
            const statusEl = modal.querySelector('.rsp-filter-status');
            if (statusEl) {
                statusEl.textContent = `当前显示 ${shown} / ${items.length} 款 · 点击卡片看右侧大屏动态，双击直接选用`;
            }
        };
        const activeNavBtn = Array.from(modal.querySelectorAll('aside .rsp-nav-btn')).find(b => b.dataset.group === activeGroup);
        if (activeNavBtn) {
            modal.querySelectorAll('aside .rsp-nav-btn').forEach(b => b.classList.remove('active'));
            activeNavBtn.classList.add('active');
        }
        applyFilters();

        // ── Favorite Folders Sidebar UI ──
        const favFoldersListEl = modal.querySelector('.rsp-fav-folders-list');
        const activateSubNavBtn = (btn) => {
            if (!btn) return;
            modal.querySelectorAll('aside .rsp-nav-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            activeGroup = btn.dataset.group || 'all';
            applyFilters();
        };
        const renderSubFavFolders = () => {
            if (!favFoldersListEl) return;
            favFoldersListEl.innerHTML = subFavFolders.map(f => {
                const grp = `__favfolder_:${f.id}`;
                const act = activeGroup === grp ? ' active' : '';
                return `<div style="display:flex;align-items:center;gap:2px;">
                    <button type="button" class="rsp-nav-btn${act}" data-group="${_esc(grp)}" style="flex:1;min-width:0;"><span>📁 ${_esc(f.name)}</span><small>${f.items.length}</small></button>
                    <button type="button" class="rsp-del-fav-folder" data-fid="${_esc(f.id)}" title="删除文件夹（不删预设）" style="background:none;border:none;color:#94a3b8;cursor:pointer;font-size:11px;padding:2px 4px;">✕</button>
                </div>`;
            }).join('');
            favFoldersListEl.querySelectorAll('.rsp-nav-btn').forEach(btn => {
                btn.addEventListener('click', () => activateSubNavBtn(btn));
            });
            favFoldersListEl.querySelectorAll('.rsp-del-fav-folder').forEach(delBtn => {
                delBtn.addEventListener('click', (ev) => {
                    ev.stopPropagation();
                    const fid = delBtn.dataset.fid;
                    subFavFolders = subFavFolders.filter(f => f.id !== fid);
                    saveSubFavFolders(subFavFolders);
                    if (activeGroup === `__favfolder_:${fid}`) activeGroup = '__favorites__';
                    renderSubFavFolders();
                    applyFilters();
                });
            });
        };
        renderSubFavFolders();

        const openSubFolderAssignPopover = (anchorBtn, presetName) => {
            if (!presetName) return;
            modal.querySelector('.rsp-folder-assign-pop')?.remove();
            const pop = document.createElement('div');
            pop.className = 'rsp-folder-assign-pop';
            pop.style.cssText = 'position:fixed;z-index:1000010;min-width:210px;max-width:260px;padding:10px;border-radius:10px;background:#111827;border:1px solid rgba(250,204,21,0.45);box-shadow:0 12px 30px rgba(0,0,0,0.65);color:#f8fafc;font-size:12px;';
            const rect = anchorBtn.getBoundingClientRect ? anchorBtn.getBoundingClientRect() : { right: 400, bottom: 200 };
            pop.style.top = Math.min(window.innerHeight - 240, Math.max(20, rect.bottom + 6)) + 'px';
            pop.style.left = Math.min(window.innerWidth - 270, Math.max(20, rect.left - 140)) + 'px';
            const renderPop = () => {
                pop.innerHTML = `<div style="font-weight:700;color:#fde68a;margin-bottom:6px;display:flex;justify-content:space-between;align-items:center;"><span>📁 归类到收藏文件夹</span><button type="button" class="pop-x" style="background:none;border:none;color:#94a3b8;cursor:pointer;">✕</button></div>
                    <div style="display:flex;flex-direction:column;gap:4px;max-height:150px;overflow-y:auto;margin-bottom:8px;">
                        ${subFavFolders.length ? subFavFolders.map(f => `<label style="display:flex;align-items:center;gap:6px;cursor:pointer;padding:3px 4px;border-radius:5px;background:rgba(255,255,255,0.04);"><input type="checkbox" class="pop-chk" data-fid="${_esc(f.id)}" ${f.items.includes(presetName) ? 'checked' : ''}><span>📁 ${_esc(f.name)}</span></label>`).join('') : '<div style="color:#94a3b8;font-size:11px;">还没有文件夹，在下方新建一个吧</div>'}
                    </div>
                    <div style="display:flex;gap:4px;">
                        <input type="text" class="pop-new-name" maxlength="24" placeholder="新建文件夹名..." style="flex:1;min-width:0;font-size:11px;padding:4px 6px;border-radius:5px;border:1px solid #334155;background:#0f172a;color:#f8fafc;">
                        <button type="button" class="pop-new-btn" style="padding:4px 8px;border-radius:5px;border:none;background:#16a34a;color:#fff;font-size:11px;cursor:pointer;">新建并加入</button>
                    </div>`;
                pop.querySelector('.pop-x')?.addEventListener('click', () => pop.remove());
                pop.querySelectorAll('.pop-chk').forEach(chk => {
                    chk.addEventListener('change', () => {
                        const f = subFavFolders.find(x => x.id === chk.dataset.fid);
                        if (!f) return;
                        if (chk.checked) {
                            if (!f.items.includes(presetName)) f.items.push(presetName);
                            if (!favorites.has(presetName)) toggleFavorite(presetName);
                        } else {
                            f.items = f.items.filter(x => x !== presetName);
                        }
                        saveSubFavFolders(subFavFolders);
                        renderSubFavFolders();
                        if (activeGroup.startsWith('__favfolder_:')) applyFilters();
                    });
                });
                const createAndAdd = () => {
                    const name = String(pop.querySelector('.pop-new-name')?.value || '').trim();
                    if (!name) return;
                    let f = subFavFolders.find(x => x.name === name);
                    if (!f) { f = { id: 'sf_' + Date.now().toString(36), name, items: [] }; subFavFolders.push(f); }
                    if (!f.items.includes(presetName)) f.items.push(presetName);
                    if (!favorites.has(presetName)) toggleFavorite(presetName);
                    saveSubFavFolders(subFavFolders);
                    renderSubFavFolders();
                    renderPop();
                    if (activeGroup.startsWith('__favfolder_:')) applyFilters();
                };
                pop.querySelector('.pop-new-btn')?.addEventListener('click', createAndAdd);
                pop.querySelector('.pop-new-name')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') createAndAdd(); });
            };
            renderPop();
            modal.appendChild(pop);
        };

        const addFolderBtn = modal.querySelector('.rsp-add-fav-folder-btn');
        const folderCreator = modal.querySelector('.rsp-fav-folder-creator');
        const folderInput = modal.querySelector('.rsp-fav-folder-input');
        const commitNewFolder = () => {
            const name = String(folderInput?.value || '').trim();
            if (!name) return;
            if (!subFavFolders.some(f => f.name === name)) {
                subFavFolders.push({ id: 'sf_' + Date.now().toString(36), name, items: [] });
                saveSubFavFolders(subFavFolders);
                renderSubFavFolders();
            }
            if (folderInput) folderInput.value = '';
            if (folderCreator) folderCreator.style.display = 'none';
        };
        addFolderBtn?.addEventListener('click', () => {
            if (!folderCreator) return;
            const show = folderCreator.style.display === 'none';
            folderCreator.style.display = show ? 'flex' : 'none';
            if (show) folderInput?.focus();
        });
        modal.querySelector('.rsp-fav-folder-confirm')?.addEventListener('click', commitNewFolder);
        folderInput?.addEventListener('keydown', (e) => { if (e.key === 'Enter') commitNewFolder(); });

        modal.querySelector('.rsp-stage-folder')?.addEventListener('click', (e) => {
            e.stopPropagation();
            const curName = (previewOverrideItem || selectedItem)?.name;
            if (curName) openSubFolderAssignPopover(e.currentTarget, curName);
        });

        // ── Wire Card & Sidebar Events ──
        modal.querySelectorAll('aside .rsp-nav-btn').forEach(btn => {
            if (btn.closest && btn.closest('.rsp-fav-folders-list')) return;
            btn.addEventListener('click', () => activateSubNavBtn(btn));
        });

        modal.querySelectorAll('.rsp-chip').forEach(chip => {
            chip.addEventListener('click', () => {
                const feat = chip.dataset.feat || '';
                const wasActive = chip.classList.contains('active');
                modal.querySelectorAll('.rsp-chip').forEach(c => c.classList.remove('active'));
                if (!wasActive) {
                    chip.classList.add('active');
                    activeFeature = feat;
                } else {
                    activeFeature = '';
                }
                const activeNavBtn = Array.from(modal.querySelectorAll('aside .rsp-nav-btn')).find(b => b.dataset.group === activeGroup);
        if (activeNavBtn) {
            modal.querySelectorAll('aside .rsp-nav-btn').forEach(b => b.classList.remove('active'));
            activeNavBtn.classList.add('active');
        }
        applyFilters();
            });
        });

        const searchInput = modal.querySelector('.rsp-search-input');
        if (searchInput) searchInput.addEventListener('input', applyFilters);

        const toggleFavorite = (name) => {
            if (!name) return;
            if (favorites.has(name)) favorites.delete(name);
            else favorites.add(name);
            _saveFavorites(favorites);
            modal.querySelectorAll('.rsp-fav-count').forEach(el => { el.textContent = favorites.size; });
            modal.querySelectorAll('.rsp-card').forEach(card => {
                if (card.dataset.name === name) {
                    const btn = card.querySelector('.rsp-fav-btn');
                    if (btn) {
                        const isFav = favorites.has(name);
                        btn.textContent = isFav ? '★' : '☆';
                        btn.classList.toggle('is-fav', isFav);
                    }
                }
            });
            syncStageHeaderAndSpecs();
            if (activeGroup === '__favorites__') applyFilters();
        };

        modal.querySelector('.rsp-grid')?.addEventListener('click', (ev) => {
            const favBtn = ev.target.closest('.rsp-fav-btn');
            if (favBtn) {
                ev.stopPropagation();
                const card = favBtn.closest('.rsp-card');
                toggleFavorite(card?.dataset.name);
                return;
            }
            const useBtn = ev.target.closest('.rsp-use');
            if (useBtn) {
                ev.stopPropagation();
                applyPresetName(useBtn.closest('.rsp-card')?.dataset.name);
                return;
            }
            const delBtn = ev.target.closest('.rsp-delete');
            if (delBtn) {
                ev.stopPropagation();
                const card = delBtn.closest('.rsp-card');
                const name = card?.dataset.name;
                if (name && confirm(`删除动态字幕预设「${name}」？`)) {
                    window.ReelsStyleEngine.deleteSubtitlePreset(name);
                    card.remove();
                    if (typeof _reelsRefreshPresetList === 'function') _reelsRefreshPresetList();
                }
                return;
            }
            const moveBtn = ev.target.closest('.rsp-move-group');
            if (moveBtn) {
                ev.stopPropagation();
                const card = moveBtn.closest('.rsp-card');
                const currentGroup = String(card.dataset.group || '').replace(/^💾\s*/, '') || '我的预设';
                const savedGroups = categorized.filter(g => g.category.startsWith('💾')).map(g => g.category.replace(/^💾\s*/, ''));
                const promptGroup = typeof reelsChoosePresetGroup === 'function'
                    ? reelsChoosePresetGroup('移动预设分组', currentGroup, savedGroups)
                    : (typeof window.reelsShowInputDialog === 'function'
                        ? window.reelsShowInputDialog('移动预设分组', '输入目标分组名', currentGroup)
                        : Promise.resolve(currentGroup));
                Promise.resolve(promptGroup)
                    .then(nextGroup => {
                        if (!nextGroup || !String(nextGroup).trim()) return;
                        window.ReelsStyleEngine.setSubtitlePresetGroup(card.dataset.name, String(nextGroup).trim());
                        closeModal();
                        reelsOpenSubtitlePresetLibrary(options);
                    });
                return;
            }
            const card = ev.target.closest('.rsp-card');
            if (card) {
                previewOverrideItem = null;
                selectedItem = items[Number(card.dataset.index)] || selectedItem;
                modal.querySelectorAll('.rsp-card').forEach(c => c.classList.remove('is-selected'));
                card.classList.add('is-selected');
                if (selectedItem && (selectedItem.category.includes('菲律宾') || selectedItem.name.includes('🇵🇭'))) {
                    const phScript = QUICK_TEXT_SCRIPTS.find(s => s.id === 'ph_tagalog');
                    const customTxt = modal.querySelector('.rsp-custom-text');
                    if (phScript && (!customTxt || !customTxt.value.trim())) {
                        stageSegments = phScript.segments;
                        if (stageRenderer) stageRenderer.setContextSegments(stageSegments);
                        modal.querySelectorAll('.rsp-script-pills button').forEach(b => b.classList.toggle('active', b.dataset.script === 'ph_tagalog'));
                    }
                } else if (selectedItem && isChristmasSubtitleItem(selectedItem)) {
                    const xmasScript = QUICK_TEXT_SCRIPTS.find(s => s.id === 'xmas_blessing');
                    const customTxt = modal.querySelector('.rsp-custom-text');
                    if (xmasScript && (!customTxt || !customTxt.value.trim())) {
                        stageSegments = xmasScript.segments;
                        if (stageRenderer) stageRenderer.setContextSegments(stageSegments);
                        modal.querySelectorAll('.rsp-script-pills button').forEach(b => b.classList.toggle('active', b.dataset.script === 'xmas_blessing'));
                    }
                }
                stageTime = 0.05;
                stagePlaying = true;
                modal.querySelector('.rsp-play-toggle').textContent = '⏸ 暂停';
                syncStageHeaderAndSpecs();
            }
        });

        modal.querySelector('.rsp-grid')?.addEventListener('dblclick', (ev) => {
            const card = ev.target.closest('.rsp-card');
            if (card) applyPresetName(card.dataset.name);
        });

        // ── Wire Right Stage Controls ──
        modal.querySelector('.rsp-play-toggle').addEventListener('click', (ev) => {
            stagePlaying = !stagePlaying;
            ev.currentTarget.textContent = stagePlaying ? '⏸ 暂停' : '▶ 播放';
        });
        modal.querySelector('.rsp-scrub').addEventListener('input', (ev) => {
            stageTime = Math.max(0, Math.min(8.99, parseFloat(ev.currentTarget.value) || 0));
            renderStageFrame();
        });
        modal.querySelector('.rsp-speed-select').addEventListener('change', (ev) => {
            stageSpeed = parseFloat(ev.currentTarget.value) || 1.0;
        });
        modal.querySelectorAll('.rsp-scene-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                modal.querySelectorAll('.rsp-scene-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                stageScene = btn.dataset.scene || 'dark';
                renderStageFrame();
            });
        });
        modal.querySelectorAll('.rsp-script-pills button').forEach(btn => {
            btn.addEventListener('click', () => {
                modal.querySelectorAll('.rsp-script-pills button').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                const found = QUICK_TEXT_SCRIPTS.find(s => s.id === btn.dataset.script);
                if (found) {
                    stageSegments = found.segments;
                    if (stageRenderer) stageRenderer.setContextSegments(stageSegments);
                    modal.querySelector('.rsp-custom-text').value = '';
                    stageTime = 0.05;
                    modal.querySelectorAll('.rsp-preview-canvas[data-rendered="1"]').forEach(c => renderCardCanvas(c, null, false));
                }
            });
        });
        modal.querySelector('.rsp-custom-text').addEventListener('input', (ev) => {
            stageSegments = _buildDynamicPreviewSegments(ev.currentTarget.value);
            if (stageRenderer) stageRenderer.setContextSegments(stageSegments);
            stageTime = 0.05;
        });
        const compareBtn = modal.querySelector('.rsp-compare-btn');
        if (compareBtn) {
            const setComp = (val) => { comparingOriginal = val; renderStageFrame(); };
            compareBtn.addEventListener('mousedown', () => setComp(true));
            compareBtn.addEventListener('mouseup', () => setComp(false));
            compareBtn.addEventListener('mouseleave', () => setComp(false));
            compareBtn.addEventListener('touchstart', () => setComp(true), { passive: true });
            compareBtn.addEventListener('touchend', () => setComp(false));
        }
        modal.querySelector('.rsp-stage-fav').addEventListener('click', () => {
            if (selectedItem && !previewOverrideItem) toggleFavorite(selectedItem.name);
        });
        modal.querySelector('.rsp-stage-apply').addEventListener('click', () => {
            if (previewOverrideItem) {
                applyPresetName(previewOverrideItem.name, previewOverrideItem.style);
            } else if (selectedItem) {
                applyPresetName(selectedItem.name);
            }
        });
        modal.querySelector('.rsp-stage-save-copy').addEventListener('click', async () => {
            const active = previewOverrideItem || selectedItem;
            if (!active) return;
            const defaultName = `${active.name}_副本`;
            const promptFn = typeof window.reelsShowInputDialog === 'function'
                ? window.reelsShowInputDialog
                : ((title, placeholder, defVal) => new Promise((resolve) => {
                    const ov = document.createElement('div');
                    ov.style.cssText = 'position:fixed;inset:0;z-index:2000000;background:rgba(0,0,0,.66);display:flex;align-items:center;justify-content:center;';
                    const box = document.createElement('div');
                    box.style.cssText = 'width:min(420px,calc(100vw - 36px));box-sizing:border-box;padding:20px;border-radius:12px;background:#1e1e2e;border:1px solid rgba(129,140,248,0.45);box-shadow:0 16px 40px rgba(0,0,0,.6);color:#f8fafc;';
                    const tEl = document.createElement('div');
                    tEl.style.cssText = 'font-size:15px;font-weight:700;margin-bottom:12px;';
                    tEl.textContent = title;
                    const inp = document.createElement('input');
                    inp.type = 'text';
                    inp.placeholder = placeholder || '';
                    inp.value = defVal == null ? '' : String(defVal);
                    inp.style.cssText = 'width:100%;box-sizing:border-box;padding:8px 10px;border-radius:6px;border:1px solid #475569;background:#0f172a;color:#f8fafc;font-size:13px;outline:none;';
                    const row = document.createElement('div');
                    row.style.cssText = 'display:flex;justify-content:flex-end;gap:8px;margin-top:16px;';
                    const cBtn = document.createElement('button');
                    cBtn.type = 'button'; cBtn.textContent = '取消';
                    cBtn.style.cssText = 'padding:6px 14px;border-radius:6px;border:1px solid #475569;background:transparent;color:#cbd5e1;cursor:pointer;font-size:12px;';
                    const oBtn = document.createElement('button');
                    oBtn.type = 'button'; oBtn.textContent = '确定';
                    oBtn.style.cssText = 'padding:6px 14px;border:0;border-radius:6px;background:#6366f1;color:#fff;cursor:pointer;font-size:12px;font-weight:600;';
                    row.appendChild(cBtn); row.appendChild(oBtn);
                    box.appendChild(tEl); box.appendChild(inp); box.appendChild(row);
                    ov.appendChild(box); document.body.appendChild(ov);
                    const done = (v) => { ov.remove(); resolve(v); };
                    cBtn.onclick = () => done(null);
                    oBtn.onclick = () => done(inp.value);
                    ov.onclick = (e) => { if (e.target === ov) done(null); };
                    inp.addEventListener('keydown', (e) => {
                        e.stopPropagation();
                        if (e.key === 'Enter') { e.preventDefault(); done(inp.value); }
                        else if (e.key === 'Escape') { e.preventDefault(); done(null); }
                    });
                    setTimeout(() => { inp.focus(); try { inp.select(); } catch (_) {} }, 25);
                }));
            const nextName = await promptFn('另存为我的字幕预设', '输入预设名称', defaultName);
            if (!nextName || !nextName.trim()) return;
            if (window.ReelsStyleEngine.saveNamedSubtitlePreset(nextName.trim(), active.style, '我的预设')) {
                if (typeof showToast === 'function') showToast(`✅ 已保存为「${nextName.trim()}」`, 'success');
                closeModal();
                reelsOpenSubtitlePresetLibrary(options);
            } else {
                alert(window.ReelsStyleEngine.getLastPresetSaveError?.() || '保存失败');
            }
        });

        // ── Online / Free / ASS Drawer ──
        const drawer = modal.querySelector('.rsp-online-drawer');
        let communityState = _loadCommunityPacks();

        const importParsedPresets = (presetsObj, groupName = '🌐 网络爆款导入') => {
            const existing = window.ReelsStyleEngine.loadSubtitlePresets().presets || {};
            const sanitized = {};
            for (const [k, v] of Object.entries(presetsObj || {})) {
                sanitized[k] = _sanitizeStyleObject(v);
            }
            const payloadStr = JSON.stringify({ presets: sanitized });
            const res = window.ReelsStyleEngine.importSubtitlePresets(payloadStr, false, groupName);
            const addedCount = res.added?.length || 0;
            const dupCount = (res.duplicates?.length || 0) + (res.skipped?.length || 0);
            if (typeof _reelsRefreshPresetList === 'function') _reelsRefreshPresetList();
            if (typeof showToast === 'function') {
                showToast(`✅ 成功导入 ${addedCount} 个效果（归入「${groupName}」${dupCount ? `，跳过重复 ${dupCount} 个` : ''}）`, 'success', 4500);
            }
            if (addedCount > 0 || Object.keys(existing).length) {
                closeModal();
                reelsOpenSubtitlePresetLibrary({ ...options, initialGroup: `💾 ${groupName}` });
            }
        };

        const renderOnlineDrawer = (urlResult = null, statusNote = '') => {
            const packCards = communityState.packs.map((pack, pIdx) => {
                const entries = Object.entries(pack.presets || {});
                const chips = entries.map(([name, st]) =>
                    `<div class="rsp-pack-item">
                        <span title="${_esc(name)}">${_esc(name)}</span>
                        <div style="display:flex;gap:4px;">
                            <button type="button" class="rsp-mini-btn rsp-preview-community" data-pack="${pIdx}" data-preset="${_esc(name)}">👁️ 试看</button>
                            <button type="button" class="rsp-mini-btn rsp-add-single" data-pack="${pIdx}" data-preset="${_esc(name)}">+ 导入</button>
                        </div>
                    </div>`
                ).join('');
                return `<div class="rsp-pack-card">
                    <div class="rsp-pack-head">
                        <div>
                            <strong>${_esc(pack.name)}</strong>
                            <p>${_esc(pack.description || `包含 ${entries.length} 款可免费导入效果`)}</p>
                        </div>
                        <button type="button" class="rsp-action-btn rsp-import-whole-pack" data-pack="${pIdx}">📥 导入整包 (${entries.length})</button>
                    </div>
                    <div class="rsp-pack-items">${chips}</div>
                </div>`;
            }).join('');

            const urlPreviewHtml = urlResult ? (() => {
                const entries = Object.entries(urlResult.presets || {});
                return `<div class="rsp-pack-card" style="border-color:#38bdf8;">
                    <div class="rsp-pack-head">
                        <div><strong>🔍 解析到 ${entries.length} 个免费样式 (${_esc(urlResult.format)})</strong></div>
                        <button type="button" class="rsp-action-btn rsp-import-parsed-url">📥 全部导入</button>
                    </div>
                    <div class="rsp-pack-items">${entries.map(([name]) =>
                        `<div class="rsp-pack-item"><span>${_esc(name)}</span><button type="button" class="rsp-mini-btn rsp-preview-url-item" data-preset="${_esc(name)}">👁️ 试看</button></div>`
                    ).join('')}</div>
                </div>`;
            })() : '';

            drawer.innerHTML = `<div class="rsp-drawer-inner">
                <div class="rsp-drawer-top">
                    <div>
                        <strong>🌐 读取免费效果 & 我的 Google Drive 云端预设库</strong>
                        <span class="rsp-drawer-note">${_esc(statusNote || '支持配置独立 Google Drive 云端预设库链接、联网同步社区爆款包、导入 .ASS / JSON')}</span>
                    </div>
                    <div style="display:flex;gap:8px;align-items:center;">
                        <button type="button" class="rsp-action-btn rsp-export-in-drawer">📤 一键导出我的预设包</button>
                        <button type="button" class="rsp-action-btn rsp-sync-feed-btn">🔄 联网刷新爆款包</button>
                        <button type="button" class="rsp-action-btn rsp-drawer-close">收起 ▲</button>
                    </div>
                </div>
                <div class="rsp-url-row" style="margin-bottom:6px;">
                    <input type="url" class="rsp-drive-lib-input" placeholder="☁️ 独立配置：粘贴 Google Drive 预设库共享文件夹或 .vkpreset.json 文件链接...">
                    <button type="button" class="rsp-action-btn rsp-sync-drive-lib-btn">☁️ 同步我的云端预设库</button>
                </div>
                <div class="rsp-url-row">
                    <input type="url" class="rsp-url-input" placeholder="粘贴任意公开 HTTPS 字幕包/Google Drive/ASS 样式链接...">
                    <button type="button" class="rsp-action-btn rsp-fetch-url-btn">🌐 联网读取并试看</button>
                    <button type="button" class="rsp-action-btn rsp-paste-ass-toggle">📋 粘贴 ASS / JSON 文本</button>
                </div>
                <div class="rsp-paste-box" hidden>
                    <textarea class="rsp-paste-textarea" rows="4" placeholder="粘贴开源 Aegisub .ASS [V4+ Styles] 内容或 JSON 预设包..."></textarea>
                    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:6px;">
                        <button type="button" class="rsp-action-btn rsp-parse-paste-btn">✨ 解析并试看效果</button>
                    </div>
                </div>
                ${urlPreviewHtml}
                <div class="rsp-packs-grid">${packCards}</div>
            </div>`;

            drawer.querySelector('.rsp-drawer-close').onclick = () => { drawer.hidden = true; };
            drawer.querySelector('.rsp-export-in-drawer')?.addEventListener('click', () => openCloudPresetExportModal());
            const driveLibInput = drawer.querySelector('.rsp-drive-lib-input');
            if (driveLibInput && typeof apiFetch === 'function' && !driveLibInput.dataset.loaded) {
                driveLibInput.dataset.loaded = '1';
                apiFetch('settings/cloud-hub').then(r => (r?.ok ? r.json() : null)).then(c => {
                    if (c?.cloud_preset_library_url && !driveLibInput.value) {
                        driveLibInput.value = c.cloud_preset_library_url;
                    }
                }).catch(() => {});
            }
            drawer.querySelector('.rsp-sync-drive-lib-btn')?.addEventListener('click', async (ev) => {
                const url = driveLibInput?.value?.trim() || '';
                if (!url) {
                    alert('请先输入 Google Drive 预设库文件夹或预设文件分享链接');
                    return;
                }
                const btn = ev.currentTarget;
                btn.disabled = true;
                btn.textContent = '⏳ 正在同步云盘预设...';
                try {
                    const resp = await apiFetch('settings/cloud-hub/fetch-presets', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ url, save_url: true }),
                    });
                    const data = await resp?.json?.().catch(() => null);
                    if (!resp?.ok || !data?.ok) throw new Error(data?.error || '云盘读取失败');
                    const applied = applyCloudPresetBundle(data.bundle, { defaultSubtitleGroup: '☁️ 云端预设库' });
                    const summaryText = `✅ 已保存云端预设库链接并导入 ${applied.totalAdded} 款（T字幕 ${applied.subtitleAdded} · 滚动 ${applied.scrollAdded} · 覆层 ${applied.overlayAdded} · 点缀 ${applied.decorAdded}）`;
                    renderOnlineDrawer(null, summaryText);
                    if (typeof showToast === 'function') showToast(summaryText, 'success', 4500);
                } catch (err) {
                    renderOnlineDrawer(null, `❌ 云端预设库读取失败: ${err?.message || err}`);
                }
            });
            drawer.querySelector('.rsp-sync-feed-btn').onclick = async (ev) => {
                const btn = ev.currentTarget;
                btn.disabled = true;
                btn.textContent = '⏳ 正在联网同步...';
                try {
                    const remote = await fetchRemotePresetSource(DEFAULT_COMMUNITY_FEED_URL);
                    if (remote.packs.length > 0) {
                        communityState = { packs: remote.packs, syncedAt: Date.now(), source: 'remote' };
                        _saveCommunityPacks(remote.packs);
                        renderOnlineDrawer(urlResult, `✅ 已联网更新 ${Object.keys(remote.presets).length} 款社区最新爆款`);
                    } else {
                        renderOnlineDrawer(urlResult, 'ℹ️ 已是内置最新社区爆款列表');
                    }
                } catch (err) {
                    renderOnlineDrawer(urlResult, `⚠️ 远程同步暂不可达 (${err.message})，已展示本地免费爆款包`);
                }
            };
            drawer.querySelector('.rsp-paste-ass-toggle').onclick = () => {
                const box = drawer.querySelector('.rsp-paste-box');
                box.hidden = !box.hidden;
            };
            drawer.querySelector('.rsp-parse-paste-btn').onclick = () => {
                try {
                    const txt = drawer.querySelector('.rsp-paste-textarea').value;
                    const parsed = parsePresetBundlePayload(txt, '文本导入');
                    if (Object.keys(parsed.presets).length === 0) {
                        alert('未识别到有效的字幕样式 (.ASS Style 行或 JSON)');
                        return;
                    }
                    renderOnlineDrawer(parsed, `✅ 成功解析 ${Object.keys(parsed.presets).length} 个免费样式`);
                } catch (err) {
                    alert(`解析失败：${err.message}`);
                }
            };
            drawer.querySelector('.rsp-fetch-url-btn').onclick = async (ev) => {
                const url = drawer.querySelector('.rsp-url-input').value.trim();
                const btn = ev.currentTarget;
                btn.disabled = true;
                btn.textContent = '⏳ 读取中...';
                try {
                    const parsed = await fetchRemotePresetSource(url);
                    if (Object.keys(parsed.presets).length === 0) throw new Error('链接中未发现有效样式');
                    renderOnlineDrawer(parsed, `✅ 在线解析成功 (${Object.keys(parsed.presets).length} 个效果)，可先试看或导入`);
                } catch (err) {
                    renderOnlineDrawer(null, `❌ 读取失败: ${err.message}`);
                }
            };
            drawer.querySelectorAll('.rsp-preview-community').forEach(btn => {
                btn.onclick = () => {
                    const pack = communityState.packs[Number(btn.dataset.pack)];
                    const name = btn.dataset.preset;
                    if (!pack?.presets?.[name]) return;
                    previewOverrideItem = {
                        name,
                        code: '在线试看',
                        style: window.ReelsStyleEngine.mergeStyle(pack.presets[name]),
                    };
                    stageTime = 0.05;
                    stagePlaying = true;
                    syncStageHeaderAndSpecs();
                };
            });
            drawer.querySelectorAll('.rsp-add-single').forEach(btn => {
                btn.onclick = () => {
                    const pack = communityState.packs[Number(btn.dataset.pack)];
                    const name = btn.dataset.preset;
                    if (!pack?.presets?.[name]) return;
                    importParsedPresets({ [name]: pack.presets[name] }, pack.group || '🌐 网络爆款导入');
                };
            });
            drawer.querySelectorAll('.rsp-import-whole-pack').forEach(btn => {
                btn.onclick = () => {
                    const pack = communityState.packs[Number(btn.dataset.pack)];
                    if (!pack?.presets) return;
                    importParsedPresets(pack.presets, pack.group || '🌐 网络爆款导入');
                };
            });
            drawer.querySelectorAll('.rsp-preview-url-item').forEach(btn => {
                btn.onclick = () => {
                    const name = btn.dataset.preset;
                    if (!urlResult?.presets?.[name]) return;
                    previewOverrideItem = {
                        name,
                        code: '免费解析试看',
                        style: window.ReelsStyleEngine.mergeStyle(urlResult.presets[name]),
                    };
                    stageTime = 0.05;
                    stagePlaying = true;
                    syncStageHeaderAndSpecs();
                };
            });
            const importUrlAll = drawer.querySelector('.rsp-import-parsed-url');
            if (importUrlAll && urlResult) {
                importUrlAll.onclick = () => importParsedPresets(urlResult.presets, urlResult.packs?.[0]?.group || '🌐 网络爆款导入');
            }
        };

        modal.querySelector('.rsp-toggle-online').addEventListener('click', () => {
            drawer.hidden = !drawer.hidden;
            if (!drawer.hidden) renderOnlineDrawer();
        });
        modal.querySelector('.rsp-export-bundle')?.addEventListener('click', () => openCloudPresetExportModal());

        modal.querySelector('.rsp-quick-import-file').addEventListener('click', () => {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = '.json,.ass,.ssa';
            input.multiple = true;
            input.onchange = async (ev) => {
                const files = Array.from(ev.target.files || []);
                if (!files.length) return;
                const combined = {};
                let lastGroup = '🎭 免费特效导入';
                for (const file of files) {
                    try {
                        const raw = await file.text();
                        const parsed = parsePresetBundlePayload(raw, file.name.replace(/\.[^.]+$/, ''));
                        Object.assign(combined, parsed.presets || {});
                        if (parsed.format === 'ass') lastGroup = '🎭 ASS特效导入';
                        else if (parsed.packs?.[0]?.group) lastGroup = parsed.packs[0].group;
                    } catch (err) {
                        console.error('[PresetImport] 读取失败:', file.name, err);
                    }
                }
                if (Object.keys(combined).length === 0) {
                    alert('所选文件中未找到可用的字幕样式 (.json / .ass)');
                    return;
                }
                importParsedPresets(combined, lastGroup);
            };
            input.click();
        });

        modal.querySelector('.rsp-close').addEventListener('click', closeModal);
        modal.querySelector('.rsp-clear-mine').addEventListener('click', () => {
            if (!myPresetNames.length) return;
            if (!confirm(`确定清空“我的预设”中的 ${myPresetNames.length} 个预设吗？`)) return;
            myPresetNames.forEach(n => window.ReelsStyleEngine.deleteSubtitlePreset(n));
            if (typeof _reelsRefreshPresetList === 'function') _reelsRefreshPresetList();
            closeModal();
            reelsOpenSubtitlePresetLibrary(options);
        });
    }

    const api = {
        BUILTIN_COMMUNITY_PACKS,
        parseAssColorToHex,
        parseAssStylesToPresets,
        normalizeExternalPresetObject,
        parsePresetBundlePayload,
        getEffectFeatureTags,
        fetchRemotePresetSource,
        collectCustomPresetsBundle,
        exportUnifiedCloudPresetBundle,
        applyCloudPresetBundle,
        openCloudPresetExportModal,
        reelsOpenSubtitlePresetLibrary,
    };

    if (typeof window !== 'undefined') {
        window.ReelsPresetLibrary = api;
        window.ReelsPresetOnlineLoader = api;
        window.reelsOpenSubtitlePresetLibrary = reelsOpenSubtitlePresetLibrary;
    }
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})();
