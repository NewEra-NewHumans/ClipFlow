/**
 * reels-branch-panels.js — 顶部属性栏「覆层业务双分支」专属独立工作台
 *
 * 分支 1：💬 小话视频 (ReelsXiaohuaPanel)
 *   - 专攻“画面中只有一句话 / 短金句”的爆款小话类视频（1:1 还原奶油白紧贴连体圆角框 + 粗黑字 + 关键词深红高亮）
 *   - 独立专属「小话模板库」(localStorage: reels_xiaohua_presets_v1)，不与老「🖼️ 覆层」混杂
 *   - 支持批量粘贴多条小话自动分发到队列、一键套模板不丢文案、免 Key 多语种 Edge Neural 自动配语音（单条 & 队列批量）
 *
 * 分支 2：🙏 Reels (ReelsPrayerCardPanel)
 *   - 专攻“标题 + 正文 (+ 结尾引导)”的结构化祷告卡片视频（自动过滤排除滚动字幕，滚动字幕与老牌子保留在原「🖼️ 覆层」）
 *   - 独立专属「Reels 祷告卡模板库」(localStorage: reels_prayer_card_presets_v1) + 自动收录现有纯 textcard 祈祷卡
 *   - 支持批量粘贴多篇祷告词自动拆首行标题+正文、一键套卡片模板保留各视频祷告词、可选一键自动配语音
 */
(function initReelsBranchPanels(root) {
    'use strict';

    const XIAOHUA_STORAGE_KEY = 'reels_xiaohua_presets_v1';
    const PRAYER_STORAGE_KEY = 'reels_prayer_card_presets_v1';
    const DEFAULT_CORE_KEYWORDS = ['God', 'Jesus', 'Lord', 'Christ', 'Holy Spirit', 'Amen', 'Miracle', 'Praise'];

    const FALLBACK_EDGE_VOICES = [
        { voice_id: 'edge:en-US-AvaMultilingualNeural', label: 'Ava · 多语种自然女声 (推荐)' },
        { voice_id: 'edge:en-US-AndrewMultilingualNeural', label: 'Andrew · 多语种沉稳男声 (推荐)' },
        { voice_id: 'edge:en-US-EmmaMultilingualNeural', label: 'Emma · 多语种温柔女声' },
        { voice_id: 'edge:en-US-AriaNeural', label: 'Aria · 美式亲切女声' },
        { voice_id: 'edge:en-US-GuyNeural', label: 'Guy · 美式叙事男声' },
        { voice_id: 'edge:en-GB-SoniaNeural', label: 'Sonia · 英式知性女声' },
        { voice_id: 'edge:en-GB-RyanNeural', label: 'Ryan · 英式浑厚男声' },
        { voice_id: 'edge:fr-FR-VivienneMultilingualNeural', label: 'Vivienne · 法语/多语种女声' },
        { voice_id: 'edge:fr-FR-RemyMultilingualNeural', label: 'Remy · 法语/多语种男声' },
        { voice_id: 'edge:es-ES-ElviraNeural', label: 'Elvira · 西班牙语女声' },
        { voice_id: 'edge:pt-BR-FranciscaNeural', label: 'Francisca · 葡萄牙语女声' },
        { voice_id: 'edge:ar-SA-ZariyahNeural', label: 'Zariyah · 阿拉伯语女声' },
        { voice_id: 'edge:uk-UA-PolinaNeural', label: 'Polina · 乌克兰语女声' },
        { voice_id: 'edge:vi-VN-HoaiMyNeural', label: 'HoaiMy · 越南语女声' },
        { voice_id: 'edge:th-TH-PremwadeeNeural', label: 'Premwadee · 泰语女声' },
        { voice_id: 'edge:my-MM-NilarNeural', label: 'Nilar · 缅甸语女声' },
        { voice_id: 'edge:km-KH-SreymomNeural', label: 'Sreymom · 柬埔寨高棉语女声' },
        { voice_id: 'edge:hi-IN-SwaraNeural', label: 'Swara · 印地语女声' },
        { voice_id: 'edge:zh-CN-XiaoxiaoNeural', label: '晓晓 · 中文自然女声' },
        { voice_id: 'edge:zh-CN-YunxiNeural', label: '云希 · 中文清朗男声' },
        { voice_id: 'edge:zh-CN-YunjianNeural', label: '云健 · 中文磁性男声' },
    ];

    function _escHtml(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function _deepClone(obj) {
        return JSON.parse(JSON.stringify(obj));
    }

    function _parseKeywordsList(raw) {
        return String(raw ?? '')
            .split(/[,，;；\n|]+/)
            .map(s => s.trim())
            .filter(Boolean);
    }

    function _buildKeywordRules(keywords, color, enabled = true) {
        if (!enabled) return [];
        const list = Array.isArray(keywords) ? keywords.filter(Boolean) : _parseKeywordsList(keywords);
        if (!list.length) return [];
        return [{
            type: 'keyword',
            keywords: list,
            color: color || '#8B1A1A',
            bold: true,
            case_sensitive: false,
        }];
    }

    function _extractKeywordMeta(ov, defaultColor = '#8B1A1A') {
        const rules = Array.isArray(ov?.auto_color_rules) ? ov.auto_color_rules : [];
        const first = rules.find(r => r && Array.isArray(r.keywords) && r.keywords.length > 0);
        if (!first) {
            return {
                enabled: false,
                color: ov?._branch_kw_color || defaultColor,
                words: ov?._branch_kw_words || DEFAULT_CORE_KEYWORDS.join(', '),
            };
        }
        return {
            enabled: true,
            color: first.color || defaultColor,
            words: first.keywords.join(', '),
        };
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // 1. 分支 1：💬 小话视频 内置专属单句模板库 (1:1 还原截图奶油白紧贴连体圆角框 + 关键词深红)
    // ═══════════════════════════════════════════════════════════════════════════
    const BUILTIN_XIAOHUA_PRESETS = {
        '01-FB爆款同款_奶油紧贴连体框+关键词深红': {
            _branch_kind: 'xiaohua',
            type: 'textcard',
            x: 60, y: 1080, w: 960, h: 0,
            rotation: 0, opacity: 255,
            start: 0, end: 9999,
            title_text: '',
            body_text: 'Death is hitting all\nfamilies. If you feel that\nGod is protecting you,\nPraise Him. Amen.',
            footer_text: '',
            fixed_text: false,
            card_enabled: false,
            body_font_family: 'Inter',
            body_fontsize: 58,
            body_font_weight: 800,
            body_bold: true,
            body_italic: false,
            body_uppercase: false,
            body_color: '#111111',
            body_align: 'center',
            body_valign: 'top',
            body_letter_spacing: 0,
            body_line_spacing: 12,
            body_bg_enabled: true,
            body_bg_mode: 'inline-joined',
            body_bg_color: '#EFECE6',
            body_bg_opacity: 96,
            body_bg_radius: 22,
            body_bg_pad_h: 26,
            body_bg_pad_top: 14,
            body_bg_pad_bottom: 14,
            independent_effects: true,
            text_stroke_width: 0,
            text_shadow_blur: 0,
            body_stroke_width: 0,
            body_shadow_blur: 0,
            auto_fit: true,
            auto_center_v: false,
            padding_top: 16, padding_bottom: 16, padding_left: 20, padding_right: 20,
            auto_color_targets: ['body'],
            auto_color_rules: _buildKeywordRules(['God', 'Jesus', 'Lord', 'Christ', 'Amen'], '#8B1A1A', true),
            anim_in_type: 'fade',
            anim_in_duration: 0.25,
            anim_out_type: 'none',
        },
        '02-纯白高亮连体胶囊_粗黑字+正红重点词': {
            _branch_kind: 'xiaohua',
            type: 'textcard',
            x: 60, y: 1060, w: 960, h: 0,
            rotation: 0, opacity: 255,
            start: 0, end: 9999,
            title_text: '',
            body_text: 'Stop scrolling right now.\nGod saw your silent tears\nand your breakthrough\nis arriving today. Amen.',
            footer_text: '',
            fixed_text: false,
            card_enabled: false,
            body_font_family: 'Montserrat',
            body_fontsize: 56,
            body_font_weight: 800,
            body_bold: true,
            body_italic: false,
            body_uppercase: false,
            body_color: '#0F172A',
            body_align: 'center',
            body_valign: 'top',
            body_letter_spacing: 0,
            body_line_spacing: 12,
            body_bg_enabled: true,
            body_bg_mode: 'inline-joined',
            body_bg_color: '#FFFFFF',
            body_bg_opacity: 98,
            body_bg_radius: 24,
            body_bg_pad_h: 28,
            body_bg_pad_top: 14,
            body_bg_pad_bottom: 14,
            independent_effects: true,
            body_stroke_width: 0,
            body_shadow_blur: 0,
            auto_fit: true,
            auto_center_v: false,
            padding_top: 16, padding_bottom: 16, padding_left: 20, padding_right: 20,
            auto_color_targets: ['body'],
            auto_color_rules: _buildKeywordRules(['God', 'Jesus', 'Lord', 'Amen', 'breakthrough'], '#DC2626', true),
            anim_in_type: 'fade',
            anim_in_duration: 0.25,
            anim_out_type: 'none',
        },
        '03-暗夜黑透连体胶囊_纯白字+金黄重点词': {
            _branch_kind: 'xiaohua',
            type: 'textcard',
            x: 60, y: 1080, w: 960, h: 0,
            rotation: 0, opacity: 255,
            start: 0, end: 9999,
            title_text: '',
            body_text: 'May God close every door\nmeant to harm you and open\nevery door of peace and\nblessing this week. Amen.',
            footer_text: '',
            fixed_text: false,
            card_enabled: false,
            body_font_family: 'Poppins',
            body_fontsize: 56,
            body_font_weight: 800,
            body_bold: true,
            body_italic: false,
            body_uppercase: false,
            body_color: '#FFFFFF',
            body_align: 'center',
            body_valign: 'top',
            body_letter_spacing: 0,
            body_line_spacing: 12,
            body_bg_enabled: true,
            body_bg_mode: 'inline-joined',
            body_bg_color: '#111318',
            body_bg_opacity: 86,
            body_bg_radius: 22,
            body_bg_pad_h: 26,
            body_bg_pad_top: 14,
            body_bg_pad_bottom: 14,
            independent_effects: true,
            body_stroke_width: 0,
            body_shadow_blur: 0,
            auto_fit: true,
            auto_center_v: false,
            padding_top: 16, padding_bottom: 16, padding_left: 20, padding_right: 20,
            auto_color_targets: ['body'],
            auto_color_rules: _buildKeywordRules(['God', 'Jesus', 'Lord', 'peace', 'blessing', 'Amen'], '#FACC15', true),
            anim_in_type: 'fade',
            anim_in_duration: 0.25,
            anim_out_type: 'none',
        },
        '04-暖杏羊皮连体贴条_深褐字+朱砂红重点词': {
            _branch_kind: 'xiaohua',
            type: 'textcard',
            x: 60, y: 1060, w: 960, h: 0,
            rotation: 0, opacity: 255,
            start: 0, end: 9999,
            title_text: '',
            body_text: 'Before this day ends,\nLord, place a hedge of\nprotection around my family\nand everyone reading this.',
            footer_text: '',
            fixed_text: false,
            card_enabled: false,
            body_font_family: 'Merriweather',
            body_fontsize: 52,
            body_font_weight: 700,
            body_bold: true,
            body_italic: false,
            body_uppercase: false,
            body_color: '#2B1B10',
            body_align: 'center',
            body_valign: 'top',
            body_letter_spacing: 0,
            body_line_spacing: 14,
            body_bg_enabled: true,
            body_bg_mode: 'inline-joined',
            body_bg_color: '#F6EAD7',
            body_bg_opacity: 95,
            body_bg_radius: 20,
            body_bg_pad_h: 26,
            body_bg_pad_top: 14,
            body_bg_pad_bottom: 14,
            independent_effects: true,
            body_stroke_width: 0,
            body_shadow_blur: 0,
            auto_fit: true,
            auto_center_v: false,
            padding_top: 16, padding_bottom: 16, padding_left: 20, padding_right: 20,
            auto_color_targets: ['body'],
            auto_color_rules: _buildKeywordRules(['Lord', 'God', 'Jesus', 'protection', 'family', 'Amen'], '#991B1B', true),
            anim_in_type: 'fade',
            anim_in_duration: 0.25,
            anim_out_type: 'none',
        },
        '05-酒红神示紧贴连体框_奶油白字+暖金词': {
            _branch_kind: 'xiaohua',
            type: 'textcard',
            x: 60, y: 1080, w: 960, h: 0,
            rotation: 0, opacity: 255,
            start: 0, end: 9999,
            title_text: '',
            body_text: 'No weapon formed against\nyour home shall prosper.\nTrust God and whisper\nAmen in faith.',
            footer_text: '',
            fixed_text: false,
            card_enabled: false,
            body_font_family: 'Inter',
            body_fontsize: 56,
            body_font_weight: 800,
            body_bold: true,
            body_italic: false,
            body_uppercase: false,
            body_color: '#FFFBEB',
            body_align: 'center',
            body_valign: 'top',
            body_letter_spacing: 0,
            body_line_spacing: 12,
            body_bg_enabled: true,
            body_bg_mode: 'inline-joined',
            body_bg_color: '#5C161E',
            body_bg_opacity: 93,
            body_bg_radius: 22,
            body_bg_pad_h: 26,
            body_bg_pad_top: 14,
            body_bg_pad_bottom: 14,
            independent_effects: true,
            body_stroke_width: 0,
            body_shadow_blur: 0,
            auto_fit: true,
            auto_center_v: false,
            padding_top: 16, padding_bottom: 16, padding_left: 20, padding_right: 20,
            auto_color_targets: ['body'],
            auto_color_rules: _buildKeywordRules(['God', 'Jesus', 'Lord', 'Amen', 'faith'], '#FDE047', true),
            anim_in_type: 'fade',
            anim_in_duration: 0.25,
            anim_out_type: 'none',
        },
        '06-磨砂毛玻璃居中短句卡_白字冰蓝重点词': {
            _branch_kind: 'xiaohua',
            type: 'textcard',
            x: 80, y: 760, w: 920, h: 460,
            rotation: 0, opacity: 255,
            start: 0, end: 9999,
            title_text: '',
            body_text: 'Take a deep breath.\nGod is already working out\nwhat you are worried about.\nRest in Him tonight.',
            footer_text: '',
            fixed_text: false,
            card_enabled: true,
            card_color: '#0F172A',
            card_opacity: 58,
            card_radius: 34,
            card_blur_enabled: true,
            card_blur_amount: 14,
            card_border_enabled: true,
            card_border_color: '#E2E8F0',
            card_border_width: 2,
            card_border_opacity: 45,
            body_font_family: 'Plus Jakarta Sans',
            body_fontsize: 52,
            body_font_weight: 700,
            body_bold: true,
            body_color: '#F8FAFC',
            body_align: 'center',
            body_line_spacing: 16,
            body_bg_enabled: false,
            independent_effects: true,
            auto_fit: true,
            auto_center_v: true,
            padding_top: 44, padding_bottom: 44, padding_left: 40, padding_right: 40,
            auto_color_targets: ['body'],
            auto_color_rules: _buildKeywordRules(['God', 'Jesus', 'Lord', 'Rest', 'Amen'], '#38BDF8', true),
            anim_in_type: 'fade',
            anim_in_duration: 0.3,
            anim_out_type: 'none',
        },
        '07-电影无底粗黑描边金句_纯白字+暖金词': {
            _branch_kind: 'xiaohua',
            type: 'textcard',
            x: 60, y: 1080, w: 960, h: 0,
            rotation: 0, opacity: 255,
            start: 0, end: 9999,
            title_text: '',
            body_text: 'When you cannot find the words,\nGod still understands\nevery heartbeat of your prayer.',
            footer_text: '',
            fixed_text: false,
            card_enabled: false,
            body_font_family: 'Montserrat',
            body_fontsize: 58,
            body_font_weight: 900,
            body_bold: true,
            body_color: '#FFFFFF',
            body_align: 'center',
            body_line_spacing: 14,
            body_bg_enabled: false,
            independent_effects: false,
            text_stroke_width: 6,
            text_stroke_color: '#000000',
            text_shadow_blur: 14,
            text_shadow_color: '#000000',
            text_shadow_x: 0,
            text_shadow_y: 4,
            auto_fit: true,
            auto_center_v: false,
            padding_top: 16, padding_bottom: 16, padding_left: 24, padding_right: 24,
            auto_color_targets: ['body'],
            auto_color_rules: _buildKeywordRules(['God', 'Jesus', 'Lord', 'prayer', 'Amen'], '#FACC15', true),
            anim_in_type: 'fade',
            anim_in_duration: 0.25,
            anim_out_type: 'none',
        },
        '🎄 北美圣诞01_奶油紧贴连体云朵_深松绿衬线+Jesus圣诞红': {
            _branch_kind: 'xiaohua',
            type: 'textcard',
            x: 60, y: 1040, w: 960, h: 0,
            rotation: 0, opacity: 255, start: 0, end: 9999,
            title_text: '',
            body_text: 'Before December ends,\nGod is sending a Christmas miracle\nstraight to your home.\nClaim it in faith. Amen.',
            footer_text: '',
            fixed_text: false, card_enabled: false,
            body_font_family: 'Playfair Display', body_fontsize: 56, body_font_weight: 800, body_bold: true,
            body_color: '#064E3B', body_align: 'center', body_valign: 'top', body_line_spacing: 12,
            body_bg_enabled: true, body_bg_mode: 'inline-joined', body_bg_color: '#FFFFFF', body_bg_opacity: 98,
            body_bg_radius: 24, body_bg_pad_h: 28, body_bg_pad_top: 14, body_bg_pad_bottom: 14,
            independent_effects: true, auto_fit: true, auto_center_v: false,
            padding_top: 16, padding_bottom: 16, padding_left: 20, padding_right: 20,
            auto_color_targets: ['body'],
            auto_color_rules: _buildKeywordRules(['God', 'Jesus', 'Lord', 'Christmas', 'miracle', 'Amen'], '#B91C1C', true),
            anim_in_type: 'fade', anim_in_duration: 0.25, anim_out_type: 'none',
        },
        '🎄 北美圣诞02_皇家红丝绒烫金连体框_香槟金重点词': {
            _branch_kind: 'xiaohua',
            type: 'textcard',
            x: 60, y: 1050, w: 960, h: 0,
            rotation: 0, opacity: 255, start: 0, end: 9999,
            title_text: '',
            body_text: 'This Christmas Eve,\nmay Jesus wrap your family\nin peace, warmth, and\nunexpected joy. Amen.',
            footer_text: '',
            fixed_text: false, card_enabled: false,
            body_font_family: 'Playfair Display', body_fontsize: 56, body_font_weight: 800, body_bold: true,
            body_color: '#FFFBEB', body_align: 'center', body_valign: 'top', body_line_spacing: 12,
            body_bg_enabled: true, body_bg_mode: 'inline-joined', body_bg_color: '#7F1D1D', body_bg_opacity: 95,
            body_bg_radius: 22, body_bg_pad_h: 28, body_bg_pad_top: 14, body_bg_pad_bottom: 14,
            independent_effects: true, auto_fit: true, auto_center_v: false,
            padding_top: 16, padding_bottom: 16, padding_left: 20, padding_right: 20,
            auto_color_targets: ['body'],
            auto_color_rules: _buildKeywordRules(['Christmas', 'Jesus', 'God', 'Lord', 'peace', 'joy', 'Amen'], '#FDE047', true),
            anim_in_type: 'fade', anim_in_duration: 0.25, anim_out_type: 'none',
        },
        '🎄 北美圣诞03_雪夜木屋毛玻璃居中治愈卡_冰蓝重点词': {
            _branch_kind: 'xiaohua',
            type: 'textcard',
            x: 70, y: 740, w: 940, h: 0,
            rotation: 0, opacity: 255, start: 0, end: 9999,
            title_text: '',
            body_text: 'If this Christmas feels heavy,\nremember Emmanuel means\nGod is right here with you.\nYou are deeply loved. Amen.',
            footer_text: '',
            fixed_text: false,
            card_enabled: true, card_color: '#0F172A', card_opacity: 68, card_radius: 34,
            card_blur_enabled: true, card_blur_amount: 16,
            card_border_enabled: true, card_border_color: '#BAE6FD', card_border_width: 3, card_border_opacity: 85,
            body_font_family: 'Plus Jakarta Sans', body_fontsize: 50, body_font_weight: 700, body_bold: true,
            body_color: '#F8FAFC', body_align: 'center', body_valign: 'center', body_line_spacing: 16,
            body_bg_enabled: false,
            independent_effects: true, auto_fit: true, auto_center_v: true,
            padding_top: 44, padding_bottom: 44, padding_left: 40, padding_right: 40,
            auto_color_targets: ['body'],
            auto_color_rules: _buildKeywordRules(['Christmas', 'Emmanuel', 'God', 'Jesus', 'loved', 'Amen'], '#7DD3FC', true),
            anim_in_type: 'fade', anim_in_duration: 0.3, anim_out_type: 'none',
        },
        '🎄 北美圣诞04_天堂火漆羊皮金框_手写感温情短句': {
            _branch_kind: 'xiaohua',
            type: 'textcard',
            x: 75, y: 980, w: 930, h: 0,
            rotation: 0, opacity: 255, start: 0, end: 9999,
            title_text: '',
            body_text: 'A Christmas whisper from Heaven:\nEvery empty chair at your table\nis held in God’s eternal love.\nPeace be with your heart. Amen.',
            footer_text: '',
            fixed_text: false,
            card_enabled: true, card_color: '#FAF3E0', card_opacity: 96, card_radius: 26,
            card_border_enabled: true, card_border_color: '#B45309', card_border_width: 4, card_border_opacity: 88,
            body_font_family: 'Lora', body_fontsize: 48, body_font_weight: 700, body_bold: true,
            body_color: '#291D12', body_align: 'center', body_valign: 'center', body_line_spacing: 16,
            body_bg_enabled: false,
            independent_effects: true, auto_fit: true, auto_center_v: true,
            padding_top: 40, padding_bottom: 40, padding_left: 38, padding_right: 38,
            auto_color_targets: ['body'],
            auto_color_rules: _buildKeywordRules(['Christmas', 'Heaven', 'God’s', 'God', 'Jesus', 'Peace', 'Amen'], '#991B1B', true),
            anim_in_type: 'fade', anim_in_duration: 0.3, anim_out_type: 'none',
        },
        '🎄 北美圣诞05_美式大引号左竖框三白条_圣诞金句钩子': {
            _branch_kind: 'xiaohua',
            type: 'textcard',
            x: 65, y: 260, w: 950, h: 0,
            rotation: 0, opacity: 255, start: 0, end: 9999,
            title_text: '',
            body_text: 'Don’t scroll past this blessing:\nGod is crowning your year\nwith a Christmas miracle ✨🎄',
            footer_text: '',
            fixed_text: false, card_enabled: false, ph_card_deco: 'orange_quote_lframe',
            card_border_color: '#DC2626', card_border_width: 7,
            body_font_family: 'Montserrat', body_fontsize: 52, body_font_weight: 900, body_bold: true,
            body_color: '#0F172A', body_align: 'left', body_valign: 'top', body_line_spacing: 16,
            body_bg_enabled: true, body_bg_mode: 'inline', body_bg_color: '#FFFFFF', body_bg_opacity: 98,
            body_bg_radius: 6, body_bg_pad_h: 22, body_bg_pad_top: 10, body_bg_pad_bottom: 10,
            independent_effects: true, auto_fit: true, auto_center_v: false,
            padding_top: 56, padding_bottom: 28, padding_left: 52, padding_right: 24,
            auto_color_targets: ['body'],
            auto_color_rules: _buildKeywordRules(['God', 'Jesus', 'Christmas', 'miracle', 'blessing', 'Amen'], '#B91C1C', true),
            anim_in_type: 'fade', anim_in_duration: 0.25, anim_out_type: 'none',
        },
        '🎄 北美圣诞06_暖金白双层发光云团_圣诞家庭祝福签': {
            _branch_kind: 'xiaohua',
            type: 'textcard',
            x: 60, y: 980, w: 960, h: 0,
            rotation: 0, opacity: 255, start: 0, end: 9999,
            title_text: '',
            body_text: 'May the light of Bethlehem\nfill your home with laughter,\nhealing, and God’s favor\nthis Christmas season. Amen.',
            footer_text: '',
            fixed_text: false, card_enabled: false, ph_card_deco: 'dual_glow_cloud',
            card_color: '#FFFFFF', card_border_color: '#F59E0B', card_opacity: 95,
            body_font_family: 'Playfair Display', body_fontsize: 54, body_font_weight: 800, body_bold: true,
            body_color: '#1C1008', body_align: 'center', body_valign: 'top', body_line_spacing: 14,
            body_bg_enabled: false,
            independent_effects: true, auto_fit: true, auto_center_v: false,
            padding_top: 38, padding_bottom: 38, padding_left: 36, padding_right: 36,
            auto_color_targets: ['body'],
            auto_color_rules: _buildKeywordRules(['Bethlehem', 'God’s', 'God', 'Jesus', 'Christmas', 'Amen'], '#B91C1C', true),
            anim_in_type: 'fade', anim_in_duration: 0.28, anim_out_type: 'none',
        },
        '🎄 北美圣诞07_Ralph老钱苏格兰红绿金格纹镶边卡': {
            _branch_kind: 'xiaohua',
            type: 'textcard',
            x: 65, y: 950, w: 950, h: 0,
            rotation: 0, opacity: 255, start: 0, end: 9999,
            title_text: '',
            body_text: 'May old-fashioned peace,\nwarm candlelight, and God’s grace\nfill every corner of your home\nthis Christmas. Amen.',
            footer_text: '',
            fixed_text: false, card_enabled: false, ph_card_deco: 'xmas_tartan_plaid',
            card_color: '#FAF6EE', card_border_color: '#D97706', card_opacity: 97, card_radius: 28,
            body_font_family: 'Playfair Display', body_fontsize: 48, body_font_weight: 800, body_bold: true,
            body_color: '#064E3B', body_align: 'center', body_valign: 'center', body_line_spacing: 15,
            body_bg_enabled: false,
            independent_effects: true, auto_fit: true, auto_center_v: true,
            padding_top: 52, padding_bottom: 50, padding_left: 52, padding_right: 52,
            auto_color_targets: ['body'],
            auto_color_rules: _buildKeywordRules(['God’s', 'God', 'Jesus', 'Christmas', 'peace', 'grace', 'Amen'], '#991B1B', true),
            anim_in_type: 'fade', anim_in_duration: 0.28, anim_out_type: 'none',
        },
        '🎄 北美圣诞08_北极航空信封邮票DEC25邮戳明信片': {
            _branch_kind: 'xiaohua',
            type: 'textcard',
            x: 65, y: 950, w: 950, h: 0,
            rotation: 0, opacity: 255, start: 0, end: 9999,
            title_text: '',
            body_text: 'Special Delivery from Heaven:\nYour prayers were heard,\nand a Christmas blessing\nis on your doorstep. Amen.',
            footer_text: '',
            fixed_text: false, card_enabled: false, ph_card_deco: 'xmas_airmail_postmark',
            card_color: '#FFFDF7', card_border_color: '#B45309', card_opacity: 98, card_radius: 20,
            body_font_family: 'Lora', body_fontsize: 46, body_font_weight: 700, body_bold: true,
            body_color: '#1E293B', body_align: 'center', body_valign: 'center', body_line_spacing: 15,
            body_bg_enabled: false,
            independent_effects: true, auto_fit: true, auto_center_v: true,
            padding_top: 56, padding_bottom: 48, padding_left: 46, padding_right: 54,
            auto_color_targets: ['body'],
            auto_color_rules: _buildKeywordRules(['Heaven', 'Christmas', 'blessing', 'God', 'Jesus', 'Amen'], '#B91C1C', true),
            anim_in_type: 'fade', anim_in_duration: 0.28, anim_out_type: 'none',
        },
        '🎄 北美圣诞09_圣诞格纹和纸胶带拍立得手账便签卡': {
            _branch_kind: 'xiaohua',
            type: 'textcard',
            x: 70, y: 960, w: 940, h: 0,
            rotation: 0, opacity: 255, start: 0, end: 9999,
            title_text: '',
            body_text: 'Dear Lord, thank You for family,\nfor warm lights in December,\nand for carrying us safely\nthrough another year. Amen.',
            footer_text: '',
            fixed_text: false, card_enabled: false, ph_card_deco: 'xmas_washi_polaroid',
            card_color: '#FCFBF7', card_opacity: 98, card_radius: 14,
            body_font_family: 'Merriweather', body_fontsize: 46, body_font_weight: 700, body_bold: true,
            body_color: '#291D12', body_align: 'center', body_valign: 'center', body_line_spacing: 16,
            body_bg_enabled: false,
            independent_effects: true, auto_fit: true, auto_center_v: true,
            padding_top: 50, padding_bottom: 46, padding_left: 44, padding_right: 44,
            auto_color_targets: ['body'],
            auto_color_rules: _buildKeywordRules(['Dear Lord', 'Lord', 'God', 'Jesus', 'December', 'family', 'Amen'], '#991B1B', true),
            anim_in_type: 'fade', anim_in_duration: 0.28, anim_out_type: 'none',
        },
        '🇵🇭 菲律宾_连体白云朵底_墨绿衬线+Diyos深红 (PH-10)': {
            _branch_kind: 'xiaohua',
            type: 'textcard',
            x: 60, y: 1020, w: 960, h: 0,
            rotation: 0, opacity: 255, start: 0, end: 9999,
            title_text: '',
            body_text: 'Isa ka sa pinapaboran\nng Diyos ngayong araw.\nMagbubukas ang Panginoon\nng malaking biyaya. Amen.',
            footer_text: '',
            fixed_text: false, card_enabled: false,
            body_font_family: 'Playfair Display', body_fontsize: 58, body_font_weight: 800, body_bold: true,
            body_color: '#064E3B', body_align: 'center', body_valign: 'top', body_line_spacing: 12,
            body_bg_enabled: true, body_bg_mode: 'inline-joined', body_bg_color: '#FFFFFF', body_bg_opacity: 98,
            body_bg_radius: 24, body_bg_pad_h: 28, body_bg_pad_top: 14, body_bg_pad_bottom: 14,
            independent_effects: true, auto_fit: true, auto_center_v: false,
            padding_top: 16, padding_bottom: 16, padding_left: 20, padding_right: 20,
            auto_color_targets: ['body'],
            auto_color_rules: _buildKeywordRules(['Diyos', 'Panginoon', 'Hesus', 'Jesus', 'God', 'Lord', 'Amen'], '#B91C1C', true),
            anim_in_type: 'fade', anim_in_duration: 0.25, anim_out_type: 'none',
        },
        '🇵🇭 菲律宾_12万赞橙色大引号+左竖框三白条 (PH-27)': {
            _branch_kind: 'xiaohua',
            type: 'textcard',
            x: 65, y: 240, w: 950, h: 0,
            rotation: 0, opacity: 255, start: 0, end: 9999,
            title_text: '',
            body_text: 'Huwag mo itong i-skip\nmay darating na biyaya\nmula sa Diyos ngayon ✨🙏',
            footer_text: '',
            fixed_text: false, card_enabled: false, ph_card_deco: 'orange_quote_lframe',
            card_border_color: '#F97316', card_border_width: 7,
            body_font_family: 'Montserrat', body_fontsize: 54, body_font_weight: 900, body_bold: true,
            body_color: '#0F172A', body_align: 'left', body_valign: 'top', body_line_spacing: 16,
            body_bg_enabled: true, body_bg_mode: 'inline', body_bg_color: '#FFFFFF', body_bg_opacity: 98,
            body_bg_radius: 4, body_bg_pad_h: 22, body_bg_pad_top: 10, body_bg_pad_bottom: 10,
            independent_effects: true, auto_fit: true, auto_center_v: false,
            padding_top: 56, padding_bottom: 28, padding_left: 52, padding_right: 24,
            auto_color_targets: ['body'],
            auto_color_rules: _buildKeywordRules(['Diyos', 'Panginoon', 'Hesus', 'biyaya', 'Amen'], '#B91C1C', true),
            anim_in_type: 'fade', anim_in_duration: 0.25, anim_out_type: 'none',
        },
    };

    // ═══════════════════════════════════════════════════════════════════════════
    // 2. 分支 2：🙏 Reels 祷告卡 内置专属「标题 + 正文」结构化模板库（不含任何滚动字幕）
    // ═══════════════════════════════════════════════════════════════════════════
    const BUILTIN_REELS_PRAYER_PRESETS = {
        '🙏 01-金黄横幅标题+纯白圆角祈祷卡': {
            _branch_kind: 'reels_prayer',
            type: 'textcard',
            x: 75, y: 260, w: 930, h: 1320,
            rotation: 0, opacity: 255,
            start: 0, end: 9999,
            title_text: "TODAY'S\nMIRACLE PRAYER",
            body_text: 'Dear Heavenly Father,\nThank You for watching over my family today. Please remove every worry, heal every hidden pain, and fill our home with Your peace, provision, and unshakable joy.\nIn Jesus’ mighty name, Amen.',
            footer_text: 'Type AMEN & Share with someone you love 🙏',
            fixed_text: false,
            card_enabled: true,
            card_color: '#FFFFFF',
            card_opacity: 94,
            card_radius: 36,
            card_border_enabled: true,
            card_border_color: '#F59E0B',
            card_border_width: 4,
            card_border_opacity: 90,
            title_font_family: 'Montserrat',
            title_fontsize: 62,
            title_font_weight: 900,
            title_bold: true,
            title_uppercase: true,
            title_color: '#1E1B18',
            title_align: 'center',
            title_line_spacing: 10,
            title_bg_enabled: true,
            title_bg_mode: 'block',
            title_bg_color: '#FACC15',
            title_bg_opacity: 100,
            title_bg_radius: 22,
            title_bg_pad_h: 28, title_bg_pad_top: 16, title_bg_pad_bottom: 16,
            body_font_family: 'Merriweather',
            body_fontsize: 46,
            body_font_weight: 700,
            body_bold: true,
            body_color: '#1F2937',
            body_align: 'center',
            body_line_spacing: 16,
            body_bg_enabled: false,
            footer_font_family: 'Inter',
            footer_fontsize: 36,
            footer_font_weight: 700,
            footer_bold: true,
            footer_color: '#92400E',
            footer_align: 'center',
            footer_bg_enabled: false,
            independent_effects: true,
            auto_fit: true,
            auto_shrink: true,
            auto_center_v: true,
            max_height: 1320,
            min_fontsize: 22,
            title_body_gap: 40,
            body_footer_gap: 34,
            padding_top: 52, padding_bottom: 52, padding_left: 46, padding_right: 46,
            auto_color_targets: ['body'],
            auto_color_rules: _buildKeywordRules(['Heavenly Father', 'God', 'Jesus', 'Amen', 'peace'], '#B91C1C', true),
            anim_in_type: 'fade',
            anim_in_duration: 0.3,
            anim_out_type: 'none',
        },
        '🇵🇭 菲律宾_电光紫连体标题+纯白胶囊Diyos标红祈祷卡 (PH-06/20)': {
            _branch_kind: 'reels_prayer',
            type: 'textcard',
            x: 55, y: 210, w: 970, h: 0,
            rotation: 0, opacity: 255, start: 0, end: 9999,
            title_text: 'HUWAG MO ITONG I-SKIP\nBIYAYA MULA SA DIYOS',
            body_text: 'Panginoong Hesus, basbasan Mo\nang aming pamilya at tahanan.\nIlayo kami sa lahat ng panganib\nat punuin ng kapayapaan ngayon.',
            footer_text: 'Mag-type ng Amen kung nananalig ka.',
            fixed_text: false, card_enabled: false,
            title_font_family: 'Montserrat', title_fontsize: 58, title_font_weight: 900, title_bold: true, title_uppercase: true,
            title_color: '#FFFFFF', title_align: 'center', title_line_spacing: 10,
            title_bg_enabled: true, title_bg_mode: 'inline-joined', title_bg_color: '#7C1FFF', title_bg_opacity: 98,
            title_bg_radius: 22, title_bg_pad_h: 28, title_bg_pad_top: 14, title_bg_pad_bottom: 14,
            body_font_family: 'Inter', body_fontsize: 46, body_font_weight: 800, body_bold: true,
            body_color: '#111827', body_align: 'center', body_line_spacing: 14,
            body_bg_enabled: true, body_bg_mode: 'inline', body_bg_color: '#FFFFFF', body_bg_opacity: 96,
            body_bg_radius: 26, body_bg_pad_h: 24, body_bg_pad_top: 8, body_bg_pad_bottom: 8,
            footer_font_family: 'Kalam', footer_fontsize: 38, footer_font_weight: 700, footer_bold: true,
            footer_color: '#FDE047', footer_align: 'center', footer_bg_enabled: false,
            footer_shadow_color: '#000000', footer_shadow_blur: 8,
            independent_effects: true, auto_fit: true, auto_shrink: true, auto_center_v: true,
            max_height: 1380, min_fontsize: 22, title_body_gap: 38, body_footer_gap: 32,
            padding_top: 32, padding_bottom: 32, padding_left: 32, padding_right: 32,
            auto_color_targets: ['body'],
            auto_color_rules: _buildKeywordRules(['Panginoong', 'Panginoon', 'Hesus', 'Jesus', 'Diyos', 'God', 'Amen'], '#B91C1C', true),
            anim_in_type: 'fade', anim_in_duration: 0.28, anim_out_type: 'none',
        },
        '🙏 02-奶油连体标题+紧贴白底正文三段祈祷卡': {
            _branch_kind: 'reels_prayer',
            type: 'textcard',
            x: 55, y: 240, w: 970, h: 0,
            rotation: 0, opacity: 255,
            start: 0, end: 9999,
            title_text: 'PRAY THIS SHORT\nPRAYER BEFORE SLEEP',
            body_text: 'Lord, thank You for carrying me\nthrough every battle today.\nGuard my mind, bless my family,\nand wake us up with new strength.',
            footer_text: 'Whisper Amen 3 times in faith.',
            fixed_text: false,
            card_enabled: false,
            title_font_family: 'Montserrat',
            title_fontsize: 58,
            title_font_weight: 900,
            title_bold: true,
            title_uppercase: true,
            title_color: '#FFFFFF',
            title_align: 'center',
            title_line_spacing: 10,
            title_bg_enabled: true,
            title_bg_mode: 'inline-joined',
            title_bg_color: '#7F1D1D',
            title_bg_opacity: 96,
            title_bg_radius: 20,
            title_bg_pad_h: 26, title_bg_pad_top: 14, title_bg_pad_bottom: 14,
            body_font_family: 'Inter',
            body_fontsize: 50,
            body_font_weight: 800,
            body_bold: true,
            body_color: '#111111',
            body_align: 'center',
            body_line_spacing: 12,
            body_bg_enabled: true,
            body_bg_mode: 'inline-joined',
            body_bg_color: '#EFECE6',
            body_bg_opacity: 96,
            body_bg_radius: 20,
            body_bg_pad_h: 24, body_bg_pad_top: 13, body_bg_pad_bottom: 13,
            footer_font_family: 'Inter',
            footer_fontsize: 42,
            footer_font_weight: 800,
            footer_bold: true,
            footer_color: '#1E1B18',
            footer_align: 'center',
            footer_bg_enabled: true,
            footer_bg_mode: 'inline-joined',
            footer_bg_color: '#FDE047',
            footer_bg_opacity: 96,
            footer_bg_radius: 18,
            footer_bg_pad_h: 22, footer_bg_pad_top: 10, footer_bg_pad_bottom: 10,
            independent_effects: true,
            auto_fit: true,
            auto_center_v: true,
            title_body_gap: 32,
            body_footer_gap: 28,
            padding_top: 24, padding_bottom: 24, padding_left: 20, padding_right: 20,
            auto_color_targets: ['body'],
            auto_color_rules: _buildKeywordRules(['Lord', 'God', 'Jesus', 'family', 'Amen'], '#8B1A1A', true),
            anim_in_type: 'fade',
            anim_in_duration: 0.25,
            anim_out_type: 'none',
        },
        '🙏 03-圣经羊皮宣纸金框_古典衬线祷告卡': {
            _branch_kind: 'reels_prayer',
            type: 'textcard',
            x: 80, y: 250, w: 920, h: 1340,
            rotation: 0, opacity: 255,
            start: 0, end: 9999,
            title_text: 'MORNING BLESSING\n& PROTECTION',
            body_text: 'Gracious God,\nGo before me and my loved ones today. Make crooked paths straight, surround us with Your angels, and let every work of our hands prosper under Your grace.\nAmen.',
            footer_text: 'Psalm 91 · God Is Our Refuge',
            fixed_text: false,
            card_enabled: true,
            card_color: '#F7EEDB',
            card_opacity: 95,
            card_radius: 28,
            card_border_enabled: true,
            card_border_color: '#B45309',
            card_border_width: 4,
            card_border_opacity: 85,
            title_font_family: 'Cinzel',
            title_fontsize: 56,
            title_font_weight: 800,
            title_bold: true,
            title_color: '#7C2D12',
            title_align: 'center',
            title_line_spacing: 12,
            title_bg_enabled: false,
            body_font_family: 'Lora',
            body_fontsize: 46,
            body_font_weight: 700,
            body_bold: true,
            body_color: '#291D12',
            body_align: 'center',
            body_line_spacing: 18,
            body_bg_enabled: false,
            footer_font_family: 'Cinzel',
            footer_fontsize: 34,
            footer_font_weight: 700,
            footer_bold: true,
            footer_color: '#92400E',
            footer_align: 'center',
            footer_bg_enabled: false,
            independent_effects: true,
            auto_fit: true,
            auto_shrink: true,
            auto_center_v: true,
            max_height: 1340,
            min_fontsize: 22,
            title_body_gap: 42,
            body_footer_gap: 36,
            padding_top: 56, padding_bottom: 56, padding_left: 50, padding_right: 50,
            auto_color_targets: ['body'],
            auto_color_rules: _buildKeywordRules(['God', 'Lord', 'Jesus', 'angels', 'grace', 'Amen'], '#991B1B', true),
            anim_in_type: 'fade',
            anim_in_duration: 0.3,
            anim_out_type: 'none',
        },
        '🙏 04-圣夜磨砂毛玻璃金边_高雅白字祷告卡': {
            _branch_kind: 'reels_prayer',
            type: 'textcard',
            x: 75, y: 260, w: 930, h: 1320,
            rotation: 0, opacity: 255,
            start: 0, end: 9999,
            title_text: 'NIGHTLY PRAYER\nFOR FAMILY PEACE',
            body_text: 'Heavenly Father,\nAs the night settles in, I place every person I love into Your hands. Quiet our anxious thoughts, restore our bodies, and let Your light shine over our home.\nAmen.',
            footer_text: 'Share this blessing tonight ✨',
            fixed_text: false,
            card_enabled: true,
            card_color: '#0F172A',
            card_opacity: 64,
            card_radius: 38,
            card_blur_enabled: true,
            card_blur_amount: 16,
            card_border_enabled: true,
            card_border_color: '#FBBF24',
            card_border_width: 3,
            card_border_opacity: 85,
            title_font_family: 'Playfair Display',
            title_fontsize: 58,
            title_font_weight: 800,
            title_bold: true,
            title_color: '#FDE68A',
            title_align: 'center',
            title_line_spacing: 12,
            title_bg_enabled: false,
            body_font_family: 'Plus Jakarta Sans',
            body_fontsize: 46,
            body_font_weight: 600,
            body_bold: false,
            body_color: '#F8FAFC',
            body_align: 'center',
            body_line_spacing: 18,
            body_bg_enabled: false,
            footer_font_family: 'Inter',
            footer_fontsize: 34,
            footer_font_weight: 700,
            footer_bold: true,
            footer_color: '#FCD34D',
            footer_align: 'center',
            footer_bg_enabled: false,
            independent_effects: true,
            auto_fit: true,
            auto_shrink: true,
            auto_center_v: true,
            max_height: 1320,
            min_fontsize: 22,
            title_body_gap: 42,
            body_footer_gap: 36,
            padding_top: 56, padding_bottom: 56, padding_left: 48, padding_right: 48,
            auto_color_targets: ['body'],
            auto_color_rules: _buildKeywordRules(['Heavenly Father', 'God', 'Jesus', 'love', 'light', 'Amen'], '#FDE047', true),
            anim_in_type: 'fade',
            anim_in_duration: 0.3,
            anim_out_type: 'none',
        },
        '🙏 05-神示酒红横幅+暗咖暖金胶囊祈祷卡': {
            _branch_kind: 'reels_prayer',
            type: 'textcard',
            x: 75, y: 260, w: 930, h: 1320,
            rotation: 0, opacity: 255,
            start: 0, end: 9999,
            title_text: 'URGENT PRAYER\nFOR BREAKTHROUGH',
            body_text: 'Lord Jesus,\nStep into every impossible situation in my life right now. Turn sorrow into joy, debt into abundance, and fear into unshakable faith.\nI receive Your miracle. Amen.',
            footer_text: 'Declare AMEN in faith 🙏',
            fixed_text: false,
            card_enabled: true,
            card_color: '#231712',
            card_opacity: 88,
            card_radius: 34,
            card_border_enabled: true,
            card_border_color: '#D97706',
            card_border_width: 3,
            card_border_opacity: 90,
            title_font_family: 'Montserrat',
            title_fontsize: 58,
            title_font_weight: 900,
            title_bold: true,
            title_uppercase: true,
            title_color: '#FFFBEB',
            title_align: 'center',
            title_line_spacing: 10,
            title_bg_enabled: true,
            title_bg_mode: 'block',
            title_bg_color: '#7F1D1D',
            title_bg_opacity: 100,
            title_bg_radius: 20,
            title_bg_pad_h: 26, title_bg_pad_top: 15, title_bg_pad_bottom: 15,
            body_font_family: 'Lora',
            body_fontsize: 46,
            body_font_weight: 700,
            body_bold: true,
            body_color: '#FEF3C7',
            body_align: 'center',
            body_line_spacing: 17,
            body_bg_enabled: false,
            footer_font_family: 'Inter',
            footer_fontsize: 36,
            footer_font_weight: 700,
            footer_bold: true,
            footer_color: '#FBBF24',
            footer_align: 'center',
            footer_bg_enabled: false,
            independent_effects: true,
            auto_fit: true,
            auto_shrink: true,
            auto_center_v: true,
            max_height: 1320,
            min_fontsize: 22,
            title_body_gap: 40,
            body_footer_gap: 34,
            padding_top: 50, padding_bottom: 50, padding_left: 46, padding_right: 46,
            auto_color_targets: ['body'],
            auto_color_rules: _buildKeywordRules(['Lord Jesus', 'Jesus', 'God', 'miracle', 'faith', 'Amen'], '#FDE047', true),
            anim_in_type: 'fade',
            anim_in_duration: 0.3,
            anim_out_type: 'none',
        },
        '🎄 圣诞祷告01_松绿烫金标题+雪白连体家庭平安夜祷告卡': {
            _branch_kind: 'reels_prayer',
            type: 'textcard',
            x: 60, y: 230, w: 960, h: 1360,
            rotation: 0, opacity: 255, start: 0, end: 9999,
            title_text: 'CHRISTMAS EVE\nFAMILY BLESSING',
            body_text: 'Heavenly Father,\nThank You for the gift of Jesus tonight. Wrap our home in Your peace, protect every loved one near and far, and fill our hearts with Christmas joy and gratitude.\nIn Jesus’ holy name, Amen.',
            footer_text: 'Type AMEN to bless your family 🎄🙏',
            fixed_text: false,
            card_enabled: true, card_color: '#FFFFFF', card_opacity: 95, card_radius: 36,
            card_border_enabled: true, card_border_color: '#D97706', card_border_width: 4, card_border_opacity: 90,
            title_font_family: 'Cinzel', title_fontsize: 58, title_font_weight: 900, title_bold: true, title_uppercase: true,
            title_color: '#FDE68A', title_align: 'center', title_line_spacing: 10,
            title_bg_enabled: true, title_bg_mode: 'block', title_bg_color: '#064E3B', title_bg_opacity: 100,
            title_bg_radius: 22, title_bg_pad_h: 28, title_bg_pad_top: 16, title_bg_pad_bottom: 16,
            body_font_family: 'Merriweather', body_fontsize: 45, body_font_weight: 700, body_bold: true,
            body_color: '#1E293B', body_align: 'center', body_line_spacing: 16, body_bg_enabled: false,
            footer_font_family: 'Inter', footer_fontsize: 35, footer_font_weight: 800, footer_bold: true,
            footer_color: '#991B1B', footer_align: 'center', footer_bg_enabled: false,
            independent_effects: true, auto_fit: true, auto_shrink: true, auto_center_v: true,
            max_height: 1360, min_fontsize: 22, title_body_gap: 38, body_footer_gap: 32,
            padding_top: 50, padding_bottom: 50, padding_left: 46, padding_right: 46,
            auto_color_targets: ['body'],
            auto_color_rules: _buildKeywordRules(['Heavenly Father', 'Jesus’', 'Jesus', 'Christmas', 'peace', 'Amen'], '#B91C1C', true),
            anim_in_type: 'fade', anim_in_duration: 0.3, anim_out_type: 'none',
        },
        '🎄 圣诞祷告02_皇家红丝绒横幅+奶油连体三段式圣诞祝福卡': {
            _branch_kind: 'reels_prayer',
            type: 'textcard',
            x: 55, y: 230, w: 970, h: 0,
            rotation: 0, opacity: 255, start: 0, end: 9999,
            title_text: 'A CHRISTMAS MIRACLE\nPRAYER FOR YOUR HOME',
            body_text: 'Lord Jesus, step into our home\nthis Christmas season.\nHeal every weary heart, restore\nour joy, and bless our new year.',
            footer_text: 'Whisper AMEN & Share the Joy ✨',
            fixed_text: false, card_enabled: false,
            title_font_family: 'Montserrat', title_fontsize: 56, title_font_weight: 900, title_bold: true, title_uppercase: true,
            title_color: '#FFFBEB', title_align: 'center', title_line_spacing: 10,
            title_bg_enabled: true, title_bg_mode: 'inline-joined', title_bg_color: '#991B1B', title_bg_opacity: 98,
            title_bg_radius: 22, title_bg_pad_h: 28, title_bg_pad_top: 14, title_bg_pad_bottom: 14,
            body_font_family: 'Playfair Display', body_fontsize: 48, body_font_weight: 800, body_bold: true,
            body_color: '#1C1008', body_align: 'center', body_line_spacing: 13,
            body_bg_enabled: true, body_bg_mode: 'inline-joined', body_bg_color: '#FFFBEB', body_bg_opacity: 97,
            body_bg_radius: 22, body_bg_pad_h: 26, body_bg_pad_top: 13, body_bg_pad_bottom: 13,
            footer_font_family: 'Inter', footer_fontsize: 38, footer_font_weight: 800, footer_bold: true,
            footer_color: '#FFFBEB', footer_align: 'center',
            footer_bg_enabled: true, footer_bg_mode: 'inline-joined', footer_bg_color: '#14532D', footer_bg_opacity: 96,
            footer_bg_radius: 18, footer_bg_pad_h: 22, footer_bg_pad_top: 10, footer_bg_pad_bottom: 10,
            independent_effects: true, auto_fit: true, auto_center_v: true,
            title_body_gap: 32, body_footer_gap: 28,
            padding_top: 24, padding_bottom: 24, padding_left: 20, padding_right: 20,
            auto_color_targets: ['body'],
            auto_color_rules: _buildKeywordRules(['Lord Jesus', 'Jesus', 'Christmas', 'Heal', 'joy', 'Amen'], '#B91C1C', true),
            anim_in_type: 'fade', anim_in_duration: 0.25, anim_out_type: 'none',
        },
        '🎄 圣诞祷告03_天堂火漆羊皮金框_圣诞守夜庇护代祷卡': {
            _branch_kind: 'reels_prayer',
            type: 'textcard',
            x: 75, y: 245, w: 930, h: 1340,
            rotation: 0, opacity: 255, start: 0, end: 9999,
            title_text: 'CHRISTMAS PRAYER\nOF COMFORT & HOPE',
            body_text: 'Loving Father,\nHold close everyone missing someone at the Christmas table this year. Replace every tear with gentle comfort, surround us with Your angels, and remind us that Emmanuel is near.\nAmen.',
            footer_text: 'Luke 2:14 · Peace on Earth 🕯️',
            fixed_text: false,
            card_enabled: true, card_color: '#FAF3E0', card_opacity: 96, card_radius: 28,
            card_border_enabled: true, card_border_color: '#991B1B', card_border_width: 4, card_border_opacity: 88,
            title_font_family: 'Cinzel', title_fontsize: 54, title_font_weight: 800, title_bold: true,
            title_color: '#7F1D1D', title_align: 'center', title_line_spacing: 12, title_bg_enabled: false,
            body_font_family: 'Lora', body_fontsize: 45, body_font_weight: 700, body_bold: true,
            body_color: '#291D12', body_align: 'center', body_line_spacing: 18, body_bg_enabled: false,
            footer_font_family: 'Cinzel', footer_fontsize: 34, footer_font_weight: 700, footer_bold: true,
            footer_color: '#92400E', footer_align: 'center', footer_bg_enabled: false,
            independent_effects: true, auto_fit: true, auto_shrink: true, auto_center_v: true,
            max_height: 1340, min_fontsize: 22, title_body_gap: 40, body_footer_gap: 34,
            padding_top: 54, padding_bottom: 54, padding_left: 48, padding_right: 48,
            auto_color_targets: ['body'],
            auto_color_rules: _buildKeywordRules(['Loving Father', 'Christmas', 'angels', 'Emmanuel', 'Jesus', 'Amen'], '#991B1B', true),
            anim_in_type: 'fade', anim_in_duration: 0.3, anim_out_type: 'none',
        },
        '🎄 圣诞祷告04_圣夜教堂毛玻璃金边_以马内利恩典祷告卡': {
            _branch_kind: 'reels_prayer',
            type: 'textcard',
            x: 75, y: 250, w: 930, h: 1340,
            rotation: 0, opacity: 255, start: 0, end: 9999,
            title_text: 'SILENT NIGHT\nPRAYER OF PEACE',
            body_text: 'Prince of Peace,\nAs Christmas lights glow softly tonight, calm every anxious mind in this house. Let the light of Bethlehem guide our steps and guard our sleep until morning.\nAmen.',
            footer_text: 'Share this Christmas Peace 🌟',
            fixed_text: false,
            card_enabled: true, card_color: '#0B132B', card_opacity: 68, card_radius: 38,
            card_blur_enabled: true, card_blur_amount: 16,
            card_border_enabled: true, card_border_color: '#FBBF24', card_border_width: 3, card_border_opacity: 88,
            title_font_family: 'Playfair Display', title_fontsize: 58, title_font_weight: 800, title_bold: true,
            title_color: '#FDE68A', title_align: 'center', title_line_spacing: 12, title_bg_enabled: false,
            body_font_family: 'Plus Jakarta Sans', body_fontsize: 45, body_font_weight: 600, body_bold: false,
            body_color: '#F8FAFC', body_align: 'center', body_line_spacing: 18, body_bg_enabled: false,
            footer_font_family: 'Inter', footer_fontsize: 34, footer_font_weight: 700, footer_bold: true,
            footer_color: '#FCD34D', footer_align: 'center', footer_bg_enabled: false,
            independent_effects: true, auto_fit: true, auto_shrink: true, auto_center_v: true,
            max_height: 1340, min_fontsize: 22, title_body_gap: 40, body_footer_gap: 34,
            padding_top: 54, padding_bottom: 54, padding_left: 48, padding_right: 48,
            auto_color_targets: ['body'],
            auto_color_rules: _buildKeywordRules(['Prince of Peace', 'Christmas', 'Bethlehem', 'Jesus', 'Amen'], '#FDE047', true),
            anim_in_type: 'fade', anim_in_duration: 0.3, anim_out_type: 'none',
        },
        '🎄 圣诞祷告05_美式高赞钩子红标+紧贴白条快读圣诞祷告': {
            _branch_kind: 'reels_prayer',
            type: 'textcard',
            x: 55, y: 215, w: 970, h: 0,
            rotation: 0, opacity: 255, start: 0, end: 9999,
            title_text: 'STOP & PRAY THIS\nBEFORE CHRISTMAS DAY',
            body_text: 'Father God, thank You for carrying us\nthrough every storm this year.\nOpen doors of favor, health, and\nabundant grace for my family. Amen.',
            footer_text: 'Comment AMEN if you believe 🙏🎄',
            fixed_text: false, card_enabled: false,
            title_font_family: 'Montserrat', title_fontsize: 56, title_font_weight: 900, title_bold: true, title_uppercase: true,
            title_color: '#FFFFFF', title_align: 'center', title_line_spacing: 10,
            title_bg_enabled: true, title_bg_mode: 'inline-joined', title_bg_color: '#DC2626', title_bg_opacity: 98,
            title_bg_radius: 22, title_bg_pad_h: 28, title_bg_pad_top: 14, title_bg_pad_bottom: 14,
            body_font_family: 'Inter', body_fontsize: 46, body_font_weight: 800, body_bold: true,
            body_color: '#0F172A', body_align: 'center', body_line_spacing: 14,
            body_bg_enabled: true, body_bg_mode: 'inline', body_bg_color: '#FFFFFF', body_bg_opacity: 97,
            body_bg_radius: 24, body_bg_pad_h: 24, body_bg_pad_top: 8, body_bg_pad_bottom: 8,
            footer_font_family: 'Kalam', footer_fontsize: 38, footer_font_weight: 700, footer_bold: true,
            footer_color: '#FDE047', footer_align: 'center', footer_bg_enabled: false,
            footer_shadow_color: '#000000', footer_shadow_blur: 8,
            independent_effects: true, auto_fit: true, auto_shrink: true, auto_center_v: true,
            max_height: 1380, min_fontsize: 22, title_body_gap: 36, body_footer_gap: 30,
            padding_top: 30, padding_bottom: 30, padding_left: 30, padding_right: 30,
            auto_color_targets: ['body'],
            auto_color_rules: _buildKeywordRules(['Father God', 'God', 'Jesus', 'favor', 'grace', 'Amen'], '#B91C1C', true),
            anim_in_type: 'fade', anim_in_duration: 0.28, anim_out_type: 'none',
        },
        '🎄 圣诞祷告06_主教紫金将临期与新年盼望祝福祷告卡': {
            _branch_kind: 'reels_prayer',
            type: 'textcard',
            x: 75, y: 250, w: 930, h: 1340,
            rotation: 0, opacity: 255, start: 0, end: 9999,
            title_text: 'ADVENT & NEW YEAR\nBLESSING PRAYER',
            body_text: 'Almighty God,\nCrown the closing days of this year with Your goodness. Let the Star of Bethlehem lead our household into a brand-new season of hope, healing, and divine protection.\nIn Jesus’ name, Amen.',
            footer_text: 'Declare AMEN for 2027 Blessings ✨👑',
            fixed_text: false,
            card_enabled: true, card_color: '#1E1035', card_opacity: 90, card_radius: 34,
            card_border_enabled: true, card_border_color: '#F59E0B', card_border_width: 3, card_border_opacity: 92,
            title_font_family: 'Cinzel', title_fontsize: 54, title_font_weight: 900, title_bold: true, title_uppercase: true,
            title_color: '#1E1035', title_align: 'center', title_line_spacing: 10,
            title_bg_enabled: true, title_bg_mode: 'block', title_bg_color: '#FACC15', title_bg_opacity: 100,
            title_bg_radius: 20, title_bg_pad_h: 26, title_bg_pad_top: 14, title_bg_pad_bottom: 14,
            body_font_family: 'Lora', body_fontsize: 45, body_font_weight: 700, body_bold: true,
            body_color: '#FEF3C7', body_align: 'center', body_line_spacing: 17, body_bg_enabled: false,
            footer_font_family: 'Inter', footer_fontsize: 35, footer_font_weight: 700, footer_bold: true,
            footer_color: '#FDE047', footer_align: 'center', footer_bg_enabled: false,
            independent_effects: true, auto_fit: true, auto_shrink: true, auto_center_v: true,
            max_height: 1340, min_fontsize: 22, title_body_gap: 38, body_footer_gap: 32,
            padding_top: 50, padding_bottom: 50, padding_left: 46, padding_right: 46,
            auto_color_targets: ['body'],
            auto_color_rules: _buildKeywordRules(['Almighty God', 'Star of Bethlehem', 'Jesus’', 'Jesus', 'hope', 'Amen'], '#FDE047', true),
            anim_in_type: 'fade', anim_in_duration: 0.3, anim_out_type: 'none',
        },
        '🎄 圣诞祷告07_Ralph老钱苏格兰红绿金格纹庄园平安祷告卡': {
            _branch_kind: 'reels_prayer',
            type: 'textcard',
            x: 60, y: 230, w: 960, h: 1360,
            rotation: 0, opacity: 255, start: 0, end: 9999,
            title_text: 'HERITAGE CHRISTMAS\nHOUSEHOLD PRAYER',
            body_text: 'Gracious Heavenly Father,\nAs candles glow and loved ones gather, crown our home with timeless peace. Guard every generation of our family, heal every weary heart, and let Christ remain the center of our joy.\nIn Jesus’ name, Amen.',
            footer_text: 'Type AMEN to claim peace over your home 🎄',
            fixed_text: false,
            card_enabled: false, ph_card_deco: 'xmas_tartan_plaid',
            card_color: '#FAF6EE', card_border_color: '#D97706', card_opacity: 97, card_radius: 30,
            title_font_family: 'Cinzel', title_fontsize: 52, title_font_weight: 900, title_bold: true, title_uppercase: true,
            title_color: '#FFFBEB', title_align: 'center', title_line_spacing: 10,
            title_bg_enabled: true, title_bg_mode: 'block', title_bg_color: '#064E3B', title_bg_opacity: 100,
            title_bg_radius: 18, title_bg_pad_h: 24, title_bg_pad_top: 14, title_bg_pad_bottom: 14,
            body_font_family: 'Playfair Display', body_fontsize: 44, body_font_weight: 700, body_bold: true,
            body_color: '#1C1008', body_align: 'center', body_line_spacing: 17, body_bg_enabled: false,
            footer_font_family: 'Inter', footer_fontsize: 34, footer_font_weight: 800, footer_bold: true,
            footer_color: '#881337', footer_align: 'center', footer_bg_enabled: false,
            independent_effects: true, auto_fit: true, auto_shrink: true, auto_center_v: true,
            max_height: 1360, min_fontsize: 22, title_body_gap: 36, body_footer_gap: 30,
            padding_top: 64, padding_bottom: 60, padding_left: 60, padding_right: 60,
            auto_color_targets: ['body'],
            auto_color_rules: _buildKeywordRules(['Heavenly Father', 'Christ', 'Jesus’', 'Jesus', 'peace', 'joy', 'Amen'], '#991B1B', true),
            anim_in_type: 'fade', anim_in_duration: 0.3, anim_out_type: 'none',
        },
        '🎄 圣诞祷告08_北极航空信封邮票邮戳圣诞明信片祷告卡': {
            _branch_kind: 'reels_prayer',
            type: 'textcard',
            x: 60, y: 235, w: 960, h: 1350,
            rotation: 0, opacity: 255, start: 0, end: 9999,
            title_text: 'A CHRISTMAS LETTER\nOF BLESSING FOR YOU',
            body_text: 'Dear Lord Jesus,\nBless the person reading this Christmas card right now. Deliver fresh hope to their doorstep, lift every financial and emotional burden, and surprise their household with miracles before New Year’s Day.\nAmen.',
            footer_text: 'Pass this Christmas card to someone you love 📮',
            fixed_text: false,
            card_enabled: false, ph_card_deco: 'xmas_airmail_postmark',
            card_color: '#FFFDF7', card_border_color: '#B45309', card_opacity: 98, card_radius: 22,
            title_font_family: 'Playfair Display', title_fontsize: 50, title_font_weight: 900, title_bold: true, title_uppercase: true,
            title_color: '#991B1B', title_align: 'center', title_line_spacing: 10, title_bg_enabled: false,
            body_font_family: 'Lora', body_fontsize: 44, body_font_weight: 700, body_bold: true,
            body_color: '#1E293B', body_align: 'center', body_line_spacing: 17, body_bg_enabled: false,
            footer_font_family: 'Inter', footer_fontsize: 34, footer_font_weight: 700, footer_bold: true,
            footer_color: '#065F46', footer_align: 'center', footer_bg_enabled: false,
            independent_effects: true, auto_fit: true, auto_shrink: true, auto_center_v: true,
            max_height: 1350, min_fontsize: 22, title_body_gap: 36, body_footer_gap: 30,
            padding_top: 72, padding_bottom: 58, padding_left: 56, padding_right: 64,
            auto_color_targets: ['body'],
            auto_color_rules: _buildKeywordRules(['Lord Jesus', 'Jesus', 'Christmas', 'hope', 'miracles', 'Amen'], '#B91C1C', true),
            anim_in_type: 'fade', anim_in_duration: 0.3, anim_out_type: 'none',
        },
        '🎄 圣诞祷告09_圣诞和纸胶带拍立得手账家庭感恩祷告卡': {
            _branch_kind: 'reels_prayer',
            type: 'textcard',
            x: 65, y: 240, w: 950, h: 1340,
            rotation: 0, opacity: 255, start: 0, end: 9999,
            title_text: 'DECEMBER GRATITUDE\n& FAMILY PROTECTION',
            body_text: 'Loving Father,\nThank You for every memory we shared this year and for every storm You quietly carried us through. Keep our family safe on winter roads, warm our table with kindness, and lead us joyfully into a blessed new year.\nAmen.',
            footer_text: 'Whisper AMEN in gratitude 🙏✨',
            fixed_text: false,
            card_enabled: false, ph_card_deco: 'xmas_washi_polaroid',
            card_color: '#FCFBF7', card_opacity: 98, card_radius: 16,
            title_font_family: 'Montserrat', title_fontsize: 50, title_font_weight: 900, title_bold: true, title_uppercase: true,
            title_color: '#FFFBEB', title_align: 'center', title_line_spacing: 10,
            title_bg_enabled: true, title_bg_mode: 'block', title_bg_color: '#991B1B', title_bg_opacity: 100,
            title_bg_radius: 14, title_bg_pad_h: 22, title_bg_pad_top: 13, title_bg_pad_bottom: 13,
            body_font_family: 'Merriweather', body_fontsize: 43, body_font_weight: 700, body_bold: true,
            body_color: '#291D12', body_align: 'center', body_line_spacing: 17, body_bg_enabled: false,
            footer_font_family: 'Inter', footer_fontsize: 34, footer_font_weight: 700, footer_bold: true,
            footer_color: '#065F46', footer_align: 'center', footer_bg_enabled: false,
            independent_effects: true, auto_fit: true, auto_shrink: true, auto_center_v: true,
            max_height: 1340, min_fontsize: 22, title_body_gap: 36, body_footer_gap: 30,
            padding_top: 62, padding_bottom: 56, padding_left: 52, padding_right: 52,
            auto_color_targets: ['body'],
            auto_color_rules: _buildKeywordRules(['Loving Father', 'family', 'blessed', 'Jesus', 'Amen'], '#991B1B', true),
            anim_in_type: 'fade', anim_in_duration: 0.3, anim_out_type: 'none',
        },
    };

    // ═══════════════════════════════════════════════════════════════════════════
    // 3. 公共工具：预设读写、任务作用域收集、覆层查找与样式无损套用、Edge 自动配音
    // ═══════════════════════════════════════════════════════════════════════════
    function _loadCustomPresets(storageKey) {
        try {
            if (typeof localStorage === 'undefined') return {};
            const raw = localStorage.getItem(storageKey);
            const parsed = raw ? JSON.parse(raw) : {};
            return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
        } catch (_) {
            return {};
        }
    }

    function _saveCustomPresets(storageKey, dict) {
        try {
            if (typeof localStorage !== 'undefined') {
                localStorage.setItem(storageKey, JSON.stringify(dict || {}));
            }
        } catch (e) {
            console.warn('[BranchPanels] Failed saving custom presets:', e);
        }
    }

    function _getInheritedPurePrayerCardPresets() {
        const out = {};
        const groupMap = (typeof REELS_BUILTIN_OVERLAY_GROUP_PRESETS !== 'undefined' && REELS_BUILTIN_OVERLAY_GROUP_PRESETS)
            || (typeof root !== 'undefined' && (root.REELS_BUILTIN_OVERLAY_GROUP_PRESETS || root.BUILTIN_OVERLAY_GROUP_PRESETS))
            || {};
        for (const [name, layers] of Object.entries(groupMap)) {
            if (!Array.isArray(layers) || !layers.length) continue;
            // 严格排除含滚动字幕 (scroll) 的预设 — 滚动字幕与老牌子保留在原「🖼️ 覆层」
            if (layers.some(l => l && l.type === 'scroll')) continue;
            const cardLayer = layers.find(l => l && l.type === 'textcard' && (l.title_text || l.body_text));
            if (!cardLayer) continue;
            out[`📦 ${name}`] = {
                ..._deepClone(cardLayer),
                _branch_kind: 'reels_prayer',
                // 若原组合含多层（如背景暗幕 + 文字卡片），一并携带附属装饰背景层以便完整还原
                _companion_layers: layers.filter(l => l !== cardLayer).map(l => _deepClone(l)),
            };
        }
        return out;
    }

    function _collectScopedTasks(linkedOverlayPanel, scope = 'folder') {
        const state = root._reelsState || null;
        const allTasks = Array.isArray(state?.tasks) ? state.tasks.filter(Boolean) : [];
        const selectedTask = (state && state.selectedIdx >= 0 ? state.tasks?.[state.selectedIdx] : null) || allTasks[0] || null;
        if (scope === 'task') return selectedTask ? [selectedTask] : [];
        if (scope === 'tab') {
            if (linkedOverlayPanel && typeof linkedOverlayPanel._collectTabScopeTasks === 'function') {
                return linkedOverlayPanel._collectTabScopeTasks(selectedTask, allTasks, { includeHiddenBatchTasks: true });
            }
            const tabId = selectedTask?._batchTabId || '';
            return tabId ? allTasks.filter(t => t && t._batchTabId === tabId) : (selectedTask ? [selectedTask] : []);
        }
        if (scope === 'all') return allTasks;
        // default 'folder'
        if (linkedOverlayPanel && typeof linkedOverlayPanel._collectFolderScopeTasks === 'function') {
            return linkedOverlayPanel._collectFolderScopeTasks(selectedTask, allTasks);
        }
        if (state?.overlayProxy && typeof state.overlayProxy.getTaskGroupTasks === 'function') {
            const grp = state.overlayProxy.getTaskGroupTasks();
            if (Array.isArray(grp) && grp.length) return grp;
        }
        const qId = selectedTask?._folderQueueId || '';
        if (qId) return allTasks.filter(t => t && t._folderQueueId === qId);
        return selectedTask ? [selectedTask] : allTasks;
    }

    function _getSelectedTask() {
        const state = root._reelsState;
        if (!state || !Array.isArray(state.tasks) || !state.tasks.length) return null;
        const idx = state.selectedIdx >= 0 && state.selectedIdx < state.tasks.length ? state.selectedIdx : 0;
        return state.tasks[idx] || null;
    }

    function _getTaskOverlaysArray(task) {
        const state = root._reelsState;
        const selected = _getSelectedTask();
        if (task && task === selected && state?.overlayProxy?.overlayMgr && Array.isArray(state.overlayProxy.overlayMgr.overlays)) {
            return state.overlayProxy.overlayMgr.overlays;
        }
        if (!task) return [];
        if (state?._coverEditMode && task.cover) {
            if (!Array.isArray(task.cover.overlays)) task.cover.overlays = [];
            return task.cover.overlays;
        }
        if (!Array.isArray(task.overlays)) task.overlays = [];
        return task.overlays;
    }

    function _commitTaskOverlays(task, overlays) {
        if (!task) return;
        const state = root._reelsState;
        const selected = _getSelectedTask();
        if (state?._coverEditMode && task.cover) {
            task.cover.overlays = [...overlays];
        } else {
            task.overlays = [...overlays];
        }
        if (task === selected && state?.overlayProxy?.overlayMgr) {
            state.overlayProxy.overlayMgr.overlays = [...overlays];
            if (typeof state.overlayProxy.onOverlayChange === 'function') {
                state.overlayProxy.onOverlayChange(null);
            }
            if (state.overlayPanel && typeof state.overlayPanel._refreshList === 'function') {
                state.overlayPanel._refreshList();
            }
        }
    }

    function _setBranchChannelEnabled(branchKind, enabled) {
        if (typeof document === 'undefined') return;
        const v1Id = branchKind === 'reels_prayer' ? 'reels-prayer-toggle' : 'reels-xiaohua-toggle';
        const handler = branchKind === 'reels_prayer' ? root.reelsOnPrayerToggleChange : root.reelsOnXiaohuaToggleChange;
        const el = document.getElementById(v1Id);
        if (el) {
            el.checked = Boolean(enabled);
            if (typeof handler === 'function') handler(el);
        }
    }

    function _isBranchChannelEnabled(branchKind) {
        if (branchKind === 'reels_prayer' && typeof root._isReelsPrayerToggleEnabled === 'function') {
            return Boolean(root._isReelsPrayerToggleEnabled());
        }
        if (branchKind === 'xiaohua' && typeof root._isReelsXiaohuaToggleEnabled === 'function') {
            return Boolean(root._isReelsXiaohuaToggleEnabled());
        }
        return false;
    }

    function _createCardFromSpec(spec) {
        const cleanSpec = _deepClone(spec || {});
        delete cleanSpec._companion_layers;
        delete cleanSpec.id;
        if (root.ReelsOverlay && typeof root.ReelsOverlay.createTextCardOverlay === 'function') {
            const created = root.ReelsOverlay.createTextCardOverlay(cleanSpec);
            // Preserve custom branch metadata & auto_color_rules
            created._branch_kind = spec._branch_kind || 'xiaohua';
            if (Array.isArray(cleanSpec.auto_color_rules)) created.auto_color_rules = _deepClone(cleanSpec.auto_color_rules);
            if (Array.isArray(cleanSpec.auto_color_targets)) created.auto_color_targets = [...cleanSpec.auto_color_targets];
            return created;
        }
        return {
            id: `ov_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            ...cleanSpec,
        };
    }

    function _findBranchCardOverlay(overlays, branchKind) {
        if (!Array.isArray(overlays)) return null;
        return overlays.find(o => o && o.type === 'textcard' && o._branch_kind === branchKind) || null;
    }

    function ensureTaskBranchOverlay(task, branchKind = 'xiaohua') {
        if (!task) return null;
        const list = _getTaskOverlaysArray(task);
        let ov = _findBranchCardOverlay(list, branchKind);
        if (!ov) {
            const spec = branchKind === 'reels_prayer'
                ? Object.values(BUILTIN_REELS_PRAYER_PRESETS)[0]
                : Object.values(BUILTIN_XIAOHUA_PRESETS)[0];
            ov = _createCardFromSpec(spec);
            ov.title_text = '';
            ov.body_text = '';
            ov.footer_text = '';
            list.push(ov);
            _commitTaskOverlays(task, list);
        }
        return ov;
    }

    function getTaskBranchOverlay(task, branchKind = 'xiaohua') {
        if (!task) return null;
        return _findBranchCardOverlay(_getTaskOverlaysArray(task), branchKind);
    }

    const TEXT_KEYS_TO_PRESERVE = new Set([
        'id', 'title_text', 'body_text', 'footer_text',
        'title_styled_ranges', 'body_styled_ranges', 'footer_styled_ranges',
    ]);

    function _applyTemplateStylePreservingText(existingOv, templateSpec, { forceTemplateTextIfEmpty = true } = {}) {
        const fresh = _createCardFromSpec(templateSpec);
        const prevTitle = String(existingOv?.title_text ?? '');
        const prevBody = String(existingOv?.body_text ?? '');
        const prevFooter = String(existingOv?.footer_text ?? '');
        const hadAnyText = Boolean(prevTitle.trim() || prevBody.trim() || prevFooter.trim());

        for (const [k, v] of Object.entries(fresh)) {
            if (TEXT_KEYS_TO_PRESERVE.has(k)) continue;
            existingOv[k] = _deepClone(v);
        }
        existingOv._branch_kind = templateSpec._branch_kind || existingOv._branch_kind;
        if (!hadAnyText && forceTemplateTextIfEmpty) {
            existingOv.title_text = fresh.title_text || '';
            existingOv.body_text = fresh.body_text || '';
            existingOv.footer_text = fresh.footer_text || '';
        }
        return existingOv;
    }

    function _populateFontSelect(selectEl, preferredValue) {
        if (!selectEl) return;
        const fm = typeof root.getFontManager === 'function' ? root.getFontManager() : null;
        if (fm && typeof fm.refreshFontSelect === 'function') {
            fm.refreshFontSelect(selectEl, preferredValue || 'Inter');
            return;
        }
        const fallbackFonts = [
            'Inter', 'Montserrat', 'Poppins', 'Plus Jakarta Sans', 'Arial',
            'Merriweather', 'Lora', 'Playfair Display', 'Cinzel',
            'Microsoft YaHei', 'Noto Sans', 'Noto Sans Arabic', 'Noto Sans Khmer',
            'Noto Sans Myanmar', 'Noto Sans Thai', 'Noto Sans Devanagari',
        ];
        selectEl.innerHTML = '';
        for (const f of fallbackFonts) {
            const opt = document.createElement('option');
            opt.value = f;
            opt.textContent = f;
            if (f === preferredValue) opt.selected = true;
            selectEl.appendChild(opt);
        }
    }

    // ── Edge Neural TTS 自动配音核心引擎 ──
    let _sharedPreviewAudio = null;
    let _sharedPreviewUrl = '';
    let _cachedEdgeVoices = null;

    function _stopTtsPreview() {
        if (_sharedPreviewAudio) {
            try { _sharedPreviewAudio.pause(); _sharedPreviewAudio.currentTime = 0; } catch (_) {}
            _sharedPreviewAudio = null;
        }
        if (_sharedPreviewUrl) {
            try { URL.revokeObjectURL(_sharedPreviewUrl); } catch (_) {}
            _sharedPreviewUrl = '';
        }
    }

    async function _callBackendApi(endpoint, payload = {}) {
        const fn = root.apiFetch || (typeof fetch === 'function' ? fetch.bind(root) : null);
        if (!fn) throw new Error('当前环境不支持语音接口调用');
        const base = typeof root.API_BASE === 'string' ? root.API_BASE : 'http://127.0.0.1:5000/api';
        const res = await fn(`${base}/${endpoint}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok || data?.error) throw new Error(data?.error || `请求失败 (${res.status})`);
        return data;
    }

    async function _hydrateVoiceSelect(selectEl) {
        if (!selectEl) return;
        const curVal = selectEl.value || FALLBACK_EDGE_VOICES[0].voice_id;
        if (!selectEl.options.length) {
            for (const v of FALLBACK_EDGE_VOICES) {
                const opt = document.createElement('option');
                opt.value = v.voice_id;
                opt.textContent = v.label;
                selectEl.appendChild(opt);
            }
            selectEl.value = curVal;
        }
        if (_cachedEdgeVoices) return;
        try {
            const res = await _callBackendApi('edge-tts/voices', { refresh: false });
            if (Array.isArray(res?.voices) && res.voices.length > 0) {
                _cachedEdgeVoices = res.voices;
                const existing = new Set(Array.from(selectEl.options, o => o.value));
                for (const v of res.voices.slice(0, 160)) {
                    const id = v.voice_id || (v.ShortName ? `edge:${v.ShortName}` : '');
                    if (!id || existing.has(id)) continue;
                    const opt = document.createElement('option');
                    opt.value = id;
                    opt.textContent = `${v.LocalName || v.DisplayName || v.ShortName} · ${v.Locale || ''} (${v.Gender === 'Male' ? '男' : '女'})`;
                    selectEl.appendChild(opt);
                    existing.add(id);
                }
                selectEl.value = curVal;
            }
        } catch (_) {}
    }

    async function _previewTtsText(text, voice, rate, statusEl) {
        const clean = String(text || '').trim();
        if (!clean) {
            if (statusEl) statusEl.textContent = '⚠️ 请先输入要试听的文案';
            return;
        }
        _stopTtsPreview();
        if (statusEl) statusEl.textContent = '⏳ 正在合成试听语音...';
        const data = await _callBackendApi('edge-tts/preview', {
            text: clean.slice(0, 500),
            voice: voice || FALLBACK_EDGE_VOICES[0].voice_id,
            rate: rate || '+0%',
            pitch: '+0Hz',
        });
        if (!data?.audio_base64) throw new Error('未返回音频数据');
        const bin = atob(data.audio_base64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        _sharedPreviewUrl = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }));
        _sharedPreviewAudio = new Audio(_sharedPreviewUrl);
        if (statusEl) statusEl.textContent = '🔊 正在播放试听...';
        _sharedPreviewAudio.onended = () => {
            if (statusEl) statusEl.textContent = '✅ 试听完成';
        };
        await _sharedPreviewAudio.play();
    }

    function _parseSrtEndDuration(srtText) {
        if (!srtText) return 0;
        const matches = [...String(srtText).matchAll(/-->\s*(\d{2}):(\d{2}):(\d{2})[,.](\d{3})/g)];
        if (!matches.length) return 0;
        const last = matches[matches.length - 1];
        return (+last[1]) * 3600 + (+last[2]) * 60 + (+last[3]) + (+last[4]) / 1000;
    }

    async function _assignGeneratedVoiceToTask(task, ttsResult, { hideDynamicSubtitles = false } = {}) {
        if (!task || !ttsResult?.paths?.mp3) return;
        const mp3Path = ttsResult.paths.mp3;
        if (root.ReelsRenderPlan && typeof root.ReelsRenderPlan.setVoice === 'function') {
            root.ReelsRenderPlan.setVoice(task, mp3Path);
        } else {
            task.audioPath = mp3Path;
        }
        if (root.electronAPI && typeof root.electronAPI.toFileUrl === 'function') {
            task.audioSrcUrl = root.electronAPI.toFileUrl(mp3Path);
        }
        const srtDur = _parseSrtEndDuration(ttsResult.srt);
        if (srtDur > 0.3) {
            task.audioDuration = Number((srtDur + 0.35).toFixed(2));
            if (!task.customDuration || Number(task.duration || 0) < task.audioDuration) {
                task.duration = Math.max(Number(task.duration || 0), task.audioDuration);
            }
        }
        if (ttsResult.srt && !hideDynamicSubtitles && typeof root.parseSRT === 'function') {
            task.srtPath = ttsResult.paths.srt || '';
            task.segments = root.parseSRT(ttsResult.srt);
            task.aligned = true;
        }
    }

    function _clearTaskVoice(task) {
        if (!task) return;
        if (root.ReelsRenderPlan && typeof root.ReelsRenderPlan.resetVoice === 'function') {
            root.ReelsRenderPlan.resetVoice(task);
        }
        task.audioPath = '';
        task._voicePathAuthoritative = true;
        for (const k of ['voicePath', 'voice_path', 'audio_path', 'audio', 'audioSrcUrl', 'audioUrl', 'audioDuration', 'renderedAudioPath']) {
            delete task[k];
        }
    }

    function _refreshHostReelsUI() {
        const state = root._reelsState;
        if (state && state.selectedIdx >= 0 && typeof root.reelsSelectTask === 'function') {
            root.reelsSelectTask(state.selectedIdx, { preservePreviewTime: true });
        } else if (typeof root.reelsUpdatePreview === 'function') {
            root.reelsUpdatePreview(true);
        }
        if (typeof root._renderBatchTable === 'function') root._renderBatchTable();
        if (typeof root._renderTaskList === 'function') root._renderTaskList({ preserveScroll: true });
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // 4. 分支 1 工作台：ReelsXiaohuaPanel（💬 小话视频）
    // ═══════════════════════════════════════════════════════════════════════════
    class ReelsXiaohuaPanel {
        constructor(container, videoCanvas, linkedOverlayPanel) {
            this.container = container;
            this.videoCanvas = videoCanvas;
            this.linkedOverlayPanel = linkedOverlayPanel;
            this._isSyncing = false;
            this._init();
        }

        getAllPresets() {
            return {
                ...BUILTIN_XIAOHUA_PRESETS,
                ..._loadCustomPresets(XIAOHUA_STORAGE_KEY),
            };
        }

        _init() {
            if (!this.container) return;
            this.container.innerHTML = `
            <div class="rop-panel" style="display:flex;flex-direction:column;gap:10px;">
                <div style="padding:9px 10px;border-radius:8px;background:linear-gradient(135deg,rgba(245,158,11,0.16),rgba(239,68,68,0.09));border:1px solid var(--vk-amber-border);">
                    <label style="display:flex;align-items:center;justify-content:space-between;gap:8px;cursor:pointer;margin:0;">
                        <span style="display:flex;align-items:center;gap:7px;font-size:13px;font-weight:700;color:var(--vk-amber-fg);">
                            <input type="checkbox" id="xh-master-enable" style="width:16px;height:16px;accent-color:#f59e0b;cursor:pointer;">
                            <span>💬 启用小话独立显示（勾选才呈现）</span>
                        </span>
                        <span id="xh-master-badge" style="font-size:10.5px;padding:2px 7px;border-radius:999px;background:var(--vk-neutral-pill-bg);color:var(--vk-neutral-pill-fg);border:1px solid var(--vk-neutral-pill-border);">默认关闭 · 未显示</span>
                    </label>
                    <div style="font-size:11px;color:var(--text-secondary);margin-top:5px;line-height:1.45;">
                        默认不打勾不显示，与原「🖼️ 覆层」完全独立互不干扰；批量表格中已同步提供专属「💬 小话正文」列。
                    </div>
                </div>

                <!-- 作用域 & 专属模板库 -->
                <div class="rop-section">
                    <div class="rop-group">
                        <div style="display:flex;align-items:center;gap:6px;margin-bottom:8px;">
                            <label style="font-size:12px;font-weight:600;white-space:nowrap;">作用范围:</label>
                            <select id="xh-scope" class="rop-select" style="flex:1;font-size:11px;">
                                <option value="task">📄 仅本页 (当前视频)</option>
                                <option value="tab">📑 本标签页</option>
                                <option value="folder" selected>📂 当前队列 / 分组</option>
                                <option value="all">🌐 全部标签页</option>
                            </select>
                        </div>
                        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:5px;flex-wrap:wrap;">
                            <div class="rop-group-title" style="margin:0;">🎨 小话专属样式模板</div>
                            <button type="button" class="btn btn-secondary rop-btn" id="xh-quick-xmas" style="padding:2px 8px;font-size:10.5px;font-weight:700;background:linear-gradient(135deg,rgba(185,28,28,0.18),rgba(21,128,61,0.18));color:var(--vk-amber-fg);border:1px solid var(--vk-amber-border);" title="一键切换并套用北美圣诞节大爆贴小话模板（连续点击可轮换6款）">🎄 圣诞节大爆贴</button>
                        </div>
                        <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;">
                            <select id="xh-preset-select" class="rop-select" style="flex:1;min-width:140px;"></select>
                            <button type="button" class="btn btn-primary rop-btn" id="xh-apply-preset" style="padding:4px 10px;font-weight:700;" title="将所选小话模板应用到作用范围（自动保留各视频已有文案）">套用模板</button>
                        </div>
                        <div class="rop-btn-grid" style="margin-top:6px;">
                            <button type="button" class="btn btn-secondary rop-btn" id="xh-save-preset">另存新模板</button>
                            <button type="button" class="btn btn-secondary rop-btn" id="xh-update-preset">更新模板</button>
                            <button type="button" class="btn btn-secondary rop-btn" id="xh-delete-preset">删除模板</button>
                            <button type="button" class="btn btn-secondary rop-btn" id="xh-export-presets">导出</button>
                            <button type="button" class="btn btn-secondary rop-btn" id="xh-import-presets">导入</button>
                            <button type="button" class="btn btn-secondary rop-btn" id="xh-remove-card" style="color:var(--vk-rose-fg);">移除此层</button>
                        </div>
                    </div>
                </div>

                <!-- 一句话文案 & 批量分发 -->
                <div class="rop-section">
                    <div class="rop-group">
                        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;flex-wrap:wrap;gap:4px;">
                            <span class="rop-group-title" style="margin:0;">✍️ 画面一句话文案（支持换行控制行宽）</span>
                            <div style="display:flex;gap:4px;">
                                <button type="button" class="btn btn-secondary rop-btn" id="xh-pull-from-srt" style="padding:2px 7px;font-size:10.5px;" title="把当前视频的字幕合并带入这句话卡片">📝 从字幕带入</button>
                                <button type="button" class="btn btn-secondary rop-btn" id="xh-toggle-batch-drawer" style="padding:2px 7px;font-size:10.5px;background:var(--vk-sky-bg);color:var(--vk-sky-fg);border:1px solid var(--vk-sky-border);">📋 批量分发多句</button>
                            </div>
                        </div>
                        <textarea id="xh-quote-text" class="rop-textarea" rows="4" placeholder="输入画面中展示的这一句话，例如：&#10;Death is hitting all&#10;families. If you feel that&#10;God is protecting you,&#10;Praise Him. Amen." style="font-size:13px;line-height:1.45;"></textarea>

                        <label style="display:flex;align-items:center;gap:6px;margin-top:6px;font-size:11.5px;color:var(--vk-amber-fg);cursor:pointer;">
                            <input type="checkbox" id="xh-only-show-card">
                            <span>同时隐藏底部动态 T 字幕（画面只留小话）</span>
                        </label>

                        <!-- 批量粘贴多句小话抽屉 -->
                        <div id="xh-batch-drawer" style="display:none;margin-top:8px;padding:8px;border-radius:7px;background:var(--vk-sky-soft-bg);border:1px solid var(--vk-sky-border);">
                            <div style="font-size:11px;color:var(--vk-sky-fg);font-weight:600;margin-bottom:4px;">📋 批量粘贴多条小话（自动按顺序一对一分发给当前范围视频）</div>
                            <textarea id="xh-batch-input" class="rop-textarea" rows="5" placeholder="粘贴多条小话文案...&#10;• 按空行分段：每段（可含多行）分配给 1 个视频&#10;• 或切换“每行一条”：每 1 行分配给 1 个视频"></textarea>
                            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:6px;flex-wrap:wrap;">
                                <select id="xh-batch-split-mode" class="rop-select" style="font-size:11px;">
                                    <option value="paragraph" selected>按空行分段 (每段可多行)</option>
                                    <option value="line">按单行切分 (一行配一个视频)</option>
                                </select>
                                <button type="button" class="btn btn-primary rop-btn" id="xh-batch-apply-btn" style="padding:4px 10px;">⚡ 一键分发并套用当前模板</button>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- 重点词自动变色（截图 God 标深红同款） -->
                <div class="rop-section">
                    <div class="rop-group">
                        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
                            <label style="display:flex;align-items:center;gap:5px;font-size:12px;font-weight:700;cursor:pointer;margin:0;">
                                <input type="checkbox" id="xh-kw-enabled" checked>
                                <span>🎯 重点词自动高亮变色（如 God 标深红）</span>
                            </label>
                            <input type="color" id="xh-kw-color" class="rop-color" value="#8B1A1A" title="重点词高亮颜色">
                        </div>
                        <div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:6px;">
                            <button type="button" class="btn btn-secondary rop-btn xh-kw-swatch" data-color="#8B1A1A" style="padding:1px 7px;font-size:10.5px;border-left:8px solid #8B1A1A;">截图深红</button>
                            <button type="button" class="btn btn-secondary rop-btn xh-kw-swatch" data-color="#DC2626" style="padding:1px 7px;font-size:10.5px;border-left:8px solid #DC2626;">醒目正红</button>
                            <button type="button" class="btn btn-secondary rop-btn xh-kw-swatch" data-color="#FACC15" style="padding:1px 7px;font-size:10.5px;border-left:8px solid #FACC15;">神圣金黄</button>
                            <button type="button" class="btn btn-secondary rop-btn xh-kw-swatch" data-color="#2563EB" style="padding:1px 7px;font-size:10.5px;border-left:8px solid #2563EB;">皇家深蓝</button>
                            <button type="button" class="btn btn-secondary rop-btn xh-kw-swatch" data-color="#059669" style="padding:1px 7px;font-size:10.5px;border-left:8px solid #059669;">翡翠深绿</button>
                        </div>
                        <input type="text" id="xh-kw-words" class="rop-input" value="God, Jesus, Lord, Christ, Amen" placeholder="用逗号分隔重点词，例如: God, Jesus, Lord, Amen" style="width:100%;box-sizing:border-box;font-size:12px;">
                    </div>
                </div>

                <!-- 字体、连体底框与画面位置微调 -->
                <div class="rop-section">
                    <div class="rop-group">
                        <div class="rop-group-title">🖌️ 字体、连体圆角框与位置</div>
                        <div class="rop-grid" style="margin-top:6px;">
                            <label>字体</label>
                            <select id="xh-font-family" class="rop-select"></select>

                            <label>字号</label>
                            <div style="display:flex;align-items:center;gap:6px;">
                                <input type="range" id="xh-fontsize" class="rop-range" min="26" max="110" value="58" style="flex:1;">
                                <input type="number" id="xh-fontsize-num" class="rop-input" min="26" max="110" value="58" style="width:54px;">
                            </div>

                            <label>文字颜色</label>
                            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                                <input type="color" id="xh-text-color" class="rop-color" value="#111111">
                                <label style="font-size:11px;display:flex;align-items:center;gap:3px;cursor:pointer;"><input type="checkbox" id="xh-bold" checked> 粗体</label>
                                <label style="font-size:11px;display:flex;align-items:center;gap:3px;cursor:pointer;"><input type="checkbox" id="xh-uppercase"> 全大写</label>
                            </div>

                            <label>底框样式</label>
                            <select id="xh-bg-mode" class="rop-select">
                                <option value="inline-joined" selected>紧贴连体圆角框 (截图爆款同款)</option>
                                <option value="card">整块圆角卡片底板</option>
                                <option value="none">无底框 (纯文字+描边阴影)</option>
                            </select>

                            <label>圣诞新皮肤</label>
                            <select id="xh-card-deco" class="rop-select" title="一键切换北美实体感圣诞卡片皮肤">
                                <option value="none" selected>关闭 (使用上方底框样式)</option>
                                <option value="xmas_tartan_plaid">🧣 Ralph老钱苏格兰红绿金格纹镶边卡</option>
                                <option value="xmas_airmail_postmark">📮 北极航空信封斜纹+邮票DEC25邮戳卡</option>
                                <option value="xmas_washi_polaroid">🩹 圣诞格纹和纸胶带+拍立得手账便签卡</option>
                                <option value="orange_quote_lframe">” 美式大引号+左L竖框</option>
                                <option value="dual_glow_cloud">☁️ 暖金双层发光柔雾云团</option>
                            </select>

                            <label>底框颜色</label>
                            <div style="display:flex;align-items:center;gap:6px;">
                                <input type="color" id="xh-bg-color" class="rop-color" value="#EFECE6">
                                <span style="font-size:11px;color:var(--text-secondary);">不透明%</span>
                                <input type="number" id="xh-bg-opacity" class="rop-input" min="0" max="100" value="96" style="width:56px;">
                            </div>

                            <label>圆角 / 行距</label>
                            <div style="display:flex;align-items:center;gap:6px;">
                                <input type="number" id="xh-bg-radius" class="rop-input" min="0" max="80" value="22" style="width:58px;" title="连体底框圆角">
                                <span style="font-size:11px;color:var(--text-secondary);">行距</span>
                                <input type="number" id="xh-line-spacing" class="rop-input" min="-10" max="80" value="12" style="width:58px;" title="行间距">
                            </div>

                            <label>上下位置Y</label>
                            <div style="display:flex;flex-direction:column;gap:4px;">
                                <div style="display:flex;align-items:center;gap:6px;">
                                    <input type="range" id="xh-pos-y" class="rop-range" min="100" max="1600" value="1080" style="flex:1;">
                                    <input type="number" id="xh-pos-y-num" class="rop-input" min="0" max="1800" value="1080" style="width:62px;">
                                </div>
                                <div style="display:flex;gap:4px;">
                                    <button type="button" class="btn btn-secondary rop-btn xh-pos-preset" data-y="320" style="flex:1;padding:2px 4px;font-size:10.5px;">⬆️ 偏上</button>
                                    <button type="button" class="btn btn-secondary rop-btn xh-pos-preset" data-y="740" style="flex:1;padding:2px 4px;font-size:10.5px;">⏺️ 居中</button>
                                    <button type="button" class="btn btn-secondary rop-btn xh-pos-preset" data-y="1080" style="flex:1;padding:2px 4px;font-size:10.5px;">⬇️ 中下(截图黄金位)</button>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- 🎙️ 自动配语音 (免 Key 多语种 Edge Neural) -->
                <div class="rop-section">
                    <div class="rop-group" style="border:1px solid var(--vk-emerald-border);background:var(--vk-emerald-soft-bg);">
                        <div class="rop-group-title" style="color:var(--vk-emerald-fg);">🎙️ 自动配语音（免 Key 多语种朗读这句话）</div>
                        <div class="rop-grid" style="margin-top:6px;">
                            <label>配音音色</label>
                            <select id="xh-tts-voice" class="rop-select"></select>

                            <label>朗读语速</label>
                            <select id="xh-tts-rate" class="rop-select">
                                <option value="-15%">-15% (深情舒缓)</option>
                                <option value="-5%" selected>-5% (自然沉稳 · 推荐)</option>
                                <option value="+0%">+0% (标准语速)</option>
                                <option value="+10%">+10% (轻快紧凑)</option>
                            </select>
                        </div>
                        <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:8px;">
                            <button type="button" class="btn btn-secondary rop-btn" id="xh-tts-preview" style="padding:4px 9px;">🔊 试听这句</button>
                            <button type="button" class="btn btn-primary rop-btn" id="xh-tts-single" style="padding:4px 10px;background:#059669;border-color:#10b981;">🎙️ 当前视频配音</button>
                            <button type="button" class="btn btn-primary rop-btn" id="xh-tts-batch" style="padding:4px 10px;background:#0284c7;border-color:#38bdf8;" title="按上方“作用范围”为队列里每条视频的小话文案批量生成独立语音">⚡ 批量为队列配音</button>
                            <button type="button" class="btn btn-secondary rop-btn" id="xh-tts-clear" style="padding:4px 8px;color:var(--vk-rose-fg);" title="清除人声配音，只用背景音乐+小话卡片">🔇 纯配乐(清配音)</button>
                        </div>
                        <div id="xh-tts-status" style="font-size:11px;color:var(--text-secondary);margin-top:6px;min-height:16px;"></div>
                    </div>
                </div>
            </div>`;

            _populateFontSelect(this.container.querySelector('#xh-font-family'), 'Inter');
            _hydrateVoiceSelect(this.container.querySelector('#xh-tts-voice'));
            this._refreshPresetSelect();
            this._bindEvents();
            this.refresh();
        }

        _refreshPresetSelect(preferredName) {
            const sel = this.container?.querySelector('#xh-preset-select');
            if (!sel) return;
            const prev = preferredName || sel.value;
            const custom = _loadCustomPresets(XIAOHUA_STORAGE_KEY);
            sel.innerHTML = '';

            const allBuiltinKeys = Object.keys(BUILTIN_XIAOHUA_PRESETS);
            const xmasKeys = allBuiltinKeys.filter(k => k.startsWith('🎄'));
            const globalAbsorbedKeys = allBuiltinKeys.filter(k => k.startsWith('🇵🇭'));
            const coreKeys = allBuiltinKeys.filter(k => !k.startsWith('🎄') && !k.startsWith('🇵🇭'));

            const appendGroup = (label, keys) => {
                if (!keys.length) return;
                const grp = document.createElement('optgroup');
                grp.label = label;
                for (const name of keys) {
                    const opt = document.createElement('option');
                    opt.value = name;
                    opt.textContent = name;
                    grp.appendChild(opt);
                }
                sel.appendChild(grp);
            };

            appendGroup('✨ 北美爆款经典小话模板', coreKeys);
            appendGroup(`🎄 圣诞节大爆贴 · 北美小话专区 (${xmasKeys.length}款)`, xmasKeys);
            appendGroup(`🌍 海外高赞视觉吸收专区 (${globalAbsorbedKeys.length}款)`, globalAbsorbedKeys);

            const customKeys = Object.keys(custom);
            if (customKeys.length) {
                const grpCustom = document.createElement('optgroup');
                grpCustom.label = '💾 我的小话专属模板';
                for (const name of customKeys) {
                    const opt = document.createElement('option');
                    opt.value = name;
                    opt.textContent = `⭐ ${name}`;
                    grpCustom.appendChild(opt);
                }
                sel.appendChild(grpCustom);
            }
            if (prev && (BUILTIN_XIAOHUA_PRESETS[prev] || custom[prev])) {
                sel.value = prev;
            }
        }

        _getScope() {
            return this.container?.querySelector('#xh-scope')?.value || 'folder';
        }

        _syncMasterEnableUI(checked) {
            const box = this.container?.querySelector('#xh-master-enable');
            const badge = this.container?.querySelector('#xh-master-badge');
            const isOn = Boolean(checked);
            if (box && box.checked !== isOn) box.checked = isOn;
            if (badge) {
                badge.textContent = isOn ? '✅ 已启用 · 单独呈现中' : '默认关闭 · 未显示';
                badge.style.color = isOn ? 'var(--vk-emerald-fg)' : 'var(--vk-neutral-pill-fg)';
                badge.style.background = isOn ? 'var(--vk-emerald-bg)' : 'var(--vk-neutral-pill-bg)';
                badge.style.borderColor = isOn ? 'var(--vk-emerald-border)' : 'var(--vk-neutral-pill-border)';
            }
        }

        _ensureCurrentTaskOverlay({ createIfMissing = false } = {}) {
            const task = _getSelectedTask();
            if (!task) return null;
            const list = _getTaskOverlaysArray(task);
            let ov = _findBranchCardOverlay(list, 'xiaohua');
            if (!ov && createIfMissing) {
                const presetName = this.container?.querySelector('#xh-preset-select')?.value || Object.keys(BUILTIN_XIAOHUA_PRESETS)[0];
                const allPresets = this.getAllPresets();
                const spec = allPresets[presetName] || Object.values(BUILTIN_XIAOHUA_PRESETS)[0];
                ov = _createCardFromSpec(spec);
                list.push(ov);
                _commitTaskOverlays(task, list);
            }
            return ov;
        }

        _applyOnlyShowCardToggle(onlyCard) {
            if (typeof document === 'undefined') return;
            const subToggle = document.getElementById('reels-subtitle-toggle');
            if (subToggle && subToggle.checked === Boolean(onlyCard)) {
                subToggle.checked = !onlyCard;
                if (typeof root.reelsOnSubtitleToggleChange === 'function') {
                    root.reelsOnSubtitleToggleChange(subToggle);
                }
            }
        }

        _mutateStyleAcrossScope(mutatorFn) {
            const scope = this._getScope();
            const tasks = _collectScopedTasks(this.linkedOverlayPanel, scope);
            if (!tasks.length) return;
            const selected = _getSelectedTask();
            for (const task of tasks) {
                const list = _getTaskOverlaysArray(task);
                let ov = _findBranchCardOverlay(list, 'xiaohua');
                if (!ov && task === selected) {
                    ov = this._ensureCurrentTaskOverlay({ createIfMissing: true });
                }
                if (!ov) continue;
                ov._branch_kind = 'xiaohua';
                mutatorFn(ov, task === selected);
                _commitTaskOverlays(task, list);
            }
            if (this.videoCanvas && typeof this.videoCanvas.render === 'function') {
                this.videoCanvas.render();
            }
        }

        applySelectedPresetToScope() {
            const presetName = this.container?.querySelector('#xh-preset-select')?.value;
            const allPresets = this.getAllPresets();
            const spec = allPresets[presetName] || Object.values(BUILTIN_XIAOHUA_PRESETS)[0];
            if (!spec) return;

            const scope = this._getScope();
            const tasks = _collectScopedTasks(this.linkedOverlayPanel, scope);
            for (const task of tasks) {
                const list = _getTaskOverlaysArray(task);
                const existing = _findBranchCardOverlay(list, 'xiaohua');
                if (existing) {
                    _applyTemplateStylePreservingText(existing, spec);
                } else {
                    const created = _createCardFromSpec(spec);
                    // 若该任务已有字幕而无小话文字，优先用任务自身字幕合成一句话，避免冲掉原有内容
                    if (Array.isArray(task.segments) && task.segments.length > 0) {
                        const joined = task.segments.map(s => String(s?.edited_text ?? s?.text ?? '').trim()).filter(Boolean).join(' ');
                        if (joined) created.body_text = joined;
                    }
                    list.push(created);
                }
                _commitTaskOverlays(task, list);
            }
            const onlyCardCheckbox = this.container?.querySelector('#xh-only-show-card');
            if (onlyCardCheckbox?.checked) this._applyOnlyShowCardToggle(true);
            this.refresh();
            if (this.videoCanvas && typeof this.videoCanvas.render === 'function') this.videoCanvas.render();
            if (typeof root.showToast === 'function') {
                const tip = _isBranchChannelEnabled('xiaohua') ? '' : '（提示：勾选顶部“启用小话独立显示”即可在画面呈现）';
                root.showToast(`已套用小话模板「${presetName}」（共 ${tasks.length} 条任务）${tip}`, 'success');
            }
        }

        _bindEvents() {
            const q = sel => this.container.querySelector(sel);

            q('#xh-master-enable')?.addEventListener('change', (e) => {
                const on = Boolean(e.target.checked);
                if (on) this._ensureCurrentTaskOverlay({ createIfMissing: true });
                this._syncMasterEnableUI(on);
                _setBranchChannelEnabled('xiaohua', on);
            });

            q('#xh-apply-preset')?.addEventListener('click', () => this.applySelectedPresetToScope());

            q('#xh-quick-xmas')?.addEventListener('click', () => {
                const sel = q('#xh-preset-select');
                const xmasKeys = Object.keys(BUILTIN_XIAOHUA_PRESETS).filter(k => k.startsWith('🎄'));
                if (!sel || !xmasKeys.length) return;
                const curIdx = xmasKeys.indexOf(sel.value);
                sel.value = xmasKeys[(curIdx + 1) % xmasKeys.length];
                this.applySelectedPresetToScope();
            });

            q('#xh-save-preset')?.addEventListener('click', () => {
                const ov = this._ensureCurrentTaskOverlay({ createIfMissing: true });
                if (!ov) return;
                const name = (typeof root.prompt === 'function' ? root.prompt('请输入新「小话模板」名称：', '我的小话模板_01') : '')?.trim();
                if (!name) return;
                const custom = _loadCustomPresets(XIAOHUA_STORAGE_KEY);
                custom[name] = { ..._deepClone(ov), _branch_kind: 'xiaohua' };
                delete custom[name].id;
                _saveCustomPresets(XIAOHUA_STORAGE_KEY, custom);
                this._refreshPresetSelect(name);
                if (typeof root.showToast === 'function') root.showToast(`已保存小话模板：${name}`, 'success');
            });

            q('#xh-update-preset')?.addEventListener('click', () => {
                const name = q('#xh-preset-select')?.value;
                const ov = this._ensureCurrentTaskOverlay({ createIfMissing: false });
                if (!name || !ov) return;
                const custom = _loadCustomPresets(XIAOHUA_STORAGE_KEY);
                custom[name] = { ..._deepClone(ov), _branch_kind: 'xiaohua' };
                delete custom[name].id;
                _saveCustomPresets(XIAOHUA_STORAGE_KEY, custom);
                this._refreshPresetSelect(name);
                if (typeof root.showToast === 'function') root.showToast(`已更新小话模板：${name}`, 'success');
            });

            q('#xh-delete-preset')?.addEventListener('click', () => {
                const name = q('#xh-preset-select')?.value;
                const custom = _loadCustomPresets(XIAOHUA_STORAGE_KEY);
                if (!name || !custom[name]) {
                    if (typeof root.showToast === 'function') root.showToast('内置模板不可删除，仅可删除自定义保存的模板', 'warning');
                    return;
                }
                delete custom[name];
                _saveCustomPresets(XIAOHUA_STORAGE_KEY, custom);
                this._refreshPresetSelect();
                if (typeof root.showToast === 'function') root.showToast(`已删除模板：${name}`, 'success');
            });

            q('#xh-export-presets')?.addEventListener('click', () => {
                const custom = _loadCustomPresets(XIAOHUA_STORAGE_KEY);
                const payload = Object.keys(custom).length ? custom : this.getAllPresets();
                const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
                const a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = `videokit_xiaohua_presets_${Date.now()}.json`;
                a.click();
                setTimeout(() => URL.revokeObjectURL(a.href), 1500);
            });

            q('#xh-import-presets')?.addEventListener('click', () => {
                const inp = document.createElement('input');
                inp.type = 'file';
                inp.accept = '.json,application/json';
                inp.onchange = async () => {
                    const file = inp.files?.[0];
                    if (!file) return;
                    try {
                        const parsed = JSON.parse(await file.text());
                        const custom = _loadCustomPresets(XIAOHUA_STORAGE_KEY);
                        let count = 0;
                        for (const [k, v] of Object.entries(parsed || {})) {
                            const layer = Array.isArray(v) ? v.find(x => x && x.type === 'textcard') : v;
                            if (layer && typeof layer === 'object') {
                                custom[k] = { ..._deepClone(layer), _branch_kind: 'xiaohua' };
                                count++;
                            }
                        }
                        _saveCustomPresets(XIAOHUA_STORAGE_KEY, custom);
                        this._refreshPresetSelect();
                        if (typeof root.showToast === 'function') root.showToast(`成功导入 ${count} 款小话模板`, 'success');
                    } catch (err) {
                        if (typeof root.showToast === 'function') root.showToast(`导入失败：${err.message}`, 'error');
                    }
                };
                inp.click();
            });

            q('#xh-remove-card')?.addEventListener('click', () => {
                const scope = this._getScope();
                const tasks = _collectScopedTasks(this.linkedOverlayPanel, scope);
                for (const task of tasks) {
                    const list = _getTaskOverlaysArray(task);
                    const next = list.filter(o => !(o && o.type === 'textcard' && o._branch_kind === 'xiaohua'));
                    _commitTaskOverlays(task, next);
                }
                this.refresh();
                if (this.videoCanvas && typeof this.videoCanvas.render === 'function') this.videoCanvas.render();
            });

            // 单句文案实时编辑（仅修改当前选中任务的文案，不误覆盖队列其他视频文案）
            q('#xh-quote-text')?.addEventListener('input', (e) => {
                if (this._isSyncing) return;
                const task = _getSelectedTask();
                if (!task) return;
                const ov = this._ensureCurrentTaskOverlay({ createIfMissing: true });
                if (!ov) return;
                ov.title_text = '';
                ov.footer_text = '';
                ov.body_text = e.target.value;
                _commitTaskOverlays(task, _getTaskOverlaysArray(task));
                if (this.videoCanvas && typeof this.videoCanvas.render === 'function') this.videoCanvas.render();
            });

            q('#xh-pull-from-srt')?.addEventListener('click', () => {
                const task = _getSelectedTask();
                if (!task) return;
                const text = Array.isArray(task.segments)
                    ? task.segments.map(s => String(s?.edited_text ?? s?.text ?? '').trim()).filter(Boolean).join('\n')
                    : '';
                if (!text) {
                    if (typeof root.showToast === 'function') root.showToast('当前视频暂无可带入的字幕文本', 'warning');
                    return;
                }
                const ov = this._ensureCurrentTaskOverlay({ createIfMissing: true });
                if (!ov) return;
                ov.body_text = text;
                if (q('#xh-quote-text')) q('#xh-quote-text').value = text;
                _commitTaskOverlays(task, _getTaskOverlaysArray(task));
                if (this.videoCanvas && typeof this.videoCanvas.render === 'function') this.videoCanvas.render();
            });

            q('#xh-only-show-card')?.addEventListener('change', (e) => {
                this._applyOnlyShowCardToggle(e.target.checked);
            });

            q('#xh-toggle-batch-drawer')?.addEventListener('click', () => {
                const drawer = q('#xh-batch-drawer');
                if (drawer) drawer.style.display = drawer.style.display === 'none' ? '' : 'none';
            });

            q('#xh-batch-apply-btn')?.addEventListener('click', () => {
                const raw = String(q('#xh-batch-input')?.value || '').trim();
                if (!raw) {
                    if (typeof root.showToast === 'function') root.showToast('请先粘贴要分发的小话文案', 'warning');
                    return;
                }
                const splitMode = q('#xh-batch-split-mode')?.value || 'paragraph';
                const quotes = splitMode === 'line'
                    ? raw.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
                    : raw.split(/\r?\n\s*\r?\n+/).map(s => s.trim()).filter(Boolean);
                const tasks = _collectScopedTasks(this.linkedOverlayPanel, this._getScope());
                if (!tasks.length) {
                    if (typeof root.showToast === 'function') root.showToast('请先导入视频任务到列表', 'warning');
                    return;
                }
                const presetName = q('#xh-preset-select')?.value;
                const spec = this.getAllPresets()[presetName] || Object.values(BUILTIN_XIAOHUA_PRESETS)[0];
                const count = Math.min(tasks.length, quotes.length);
                for (let i = 0; i < count; i++) {
                    const task = tasks[i];
                    const list = _getTaskOverlaysArray(task);
                    let ov = _findBranchCardOverlay(list, 'xiaohua');
                    if (ov) {
                        _applyTemplateStylePreservingText(ov, spec, { forceTemplateTextIfEmpty: false });
                    } else {
                        ov = _createCardFromSpec(spec);
                        list.push(ov);
                    }
                    ov.title_text = '';
                    ov.footer_text = '';
                    ov.body_text = quotes[i];
                    _commitTaskOverlays(task, list);
                }
                if (q('#xh-only-show-card')?.checked) this._applyOnlyShowCardToggle(true);
                this.refresh();
                if (this.videoCanvas && typeof this.videoCanvas.render === 'function') this.videoCanvas.render();
                if (typeof root.showToast === 'function') {
                    root.showToast(`已成功将 ${count} 条小话分发到对应视频并套用模板`, 'success');
                }
            });

            // 重点词自动变色联动
            const syncKeywords = () => {
                if (this._isSyncing) return;
                const enabled = Boolean(q('#xh-kw-enabled')?.checked);
                const color = q('#xh-kw-color')?.value || '#8B1A1A';
                const words = q('#xh-kw-words')?.value || '';
                this._mutateStyleAcrossScope((ov) => {
                    ov._branch_kw_color = color;
                    ov._branch_kw_words = words;
                    ov.auto_color_targets = ['body'];
                    ov.auto_color_rules = _buildKeywordRules(words, color, enabled);
                });
            };
            q('#xh-kw-enabled')?.addEventListener('change', syncKeywords);
            q('#xh-kw-color')?.addEventListener('input', syncKeywords);
            q('#xh-kw-words')?.addEventListener('input', syncKeywords);
            this.container.querySelectorAll('.xh-kw-swatch').forEach(btn => {
                btn.addEventListener('click', () => {
                    if (q('#xh-kw-color')) q('#xh-kw-color').value = btn.dataset.color || '#8B1A1A';
                    if (q('#xh-kw-enabled')) q('#xh-kw-enabled').checked = true;
                    syncKeywords();
                });
            });

            // 字体、颜色、底框与位置联动
            q('#xh-font-family')?.addEventListener('change', (e) => {
                if (this._isSyncing) return;
                const fam = e.target.value || 'Inter';
                const fm = typeof root.getFontManager === 'function' ? root.getFontManager() : null;
                if (fm && typeof fm.loadGoogleFont === 'function') fm.loadGoogleFont(fam);
                this._mutateStyleAcrossScope(ov => { ov.body_font_family = fam; });
            });

            const bindSize = (val) => {
                const sz = Math.max(18, Math.min(140, Number(val) || 58));
                if (q('#xh-fontsize')) q('#xh-fontsize').value = sz;
                if (q('#xh-fontsize-num')) q('#xh-fontsize-num').value = sz;
                this._mutateStyleAcrossScope(ov => { ov.body_fontsize = sz; });
            };
            q('#xh-fontsize')?.addEventListener('input', e => { if (!this._isSyncing) bindSize(e.target.value); });
            q('#xh-fontsize-num')?.addEventListener('change', e => { if (!this._isSyncing) bindSize(e.target.value); });

            q('#xh-text-color')?.addEventListener('input', e => {
                if (!this._isSyncing) this._mutateStyleAcrossScope(ov => { ov.body_color = e.target.value; });
            });
            q('#xh-bold')?.addEventListener('change', e => {
                if (!this._isSyncing) {
                    const b = Boolean(e.target.checked);
                    this._mutateStyleAcrossScope(ov => {
                        ov.body_bold = b;
                        ov.body_font_weight = b ? 800 : 400;
                    });
                }
            });
            q('#xh-uppercase')?.addEventListener('change', e => {
                if (!this._isSyncing) this._mutateStyleAcrossScope(ov => { ov.body_uppercase = Boolean(e.target.checked); });
            });

            const syncBg = () => {
                if (this._isSyncing) return;
                const mode = q('#xh-bg-mode')?.value || 'inline-joined';
                const col = q('#xh-bg-color')?.value || '#EFECE6';
                const op = Math.max(0, Math.min(100, Number(q('#xh-bg-opacity')?.value ?? 96)));
                const rad = Math.max(0, Math.min(100, Number(q('#xh-bg-radius')?.value ?? 22)));
                const lineSp = Number(q('#xh-line-spacing')?.value ?? 12);
                this._mutateStyleAcrossScope(ov => {
                    ov.body_line_spacing = lineSp;
                    if (mode === 'inline-joined') {
                        ov.card_enabled = false;
                        ov.body_bg_enabled = true;
                        ov.body_bg_mode = 'inline-joined';
                        ov.body_bg_color = col;
                        ov.body_bg_opacity = op;
                        ov.body_bg_radius = rad;
                        ov.independent_effects = true;
                        ov.text_stroke_width = 0;
                    } else if (mode === 'card') {
                        ov.body_bg_enabled = false;
                        ov.card_enabled = true;
                        ov.card_color = col;
                        ov.card_opacity = op;
                        ov.card_radius = rad;
                        ov.padding_top = 36; ov.padding_bottom = 36;
                        ov.padding_left = 36; ov.padding_right = 36;
                    } else {
                        ov.card_enabled = false;
                        ov.body_bg_enabled = false;
                        ov.independent_effects = false;
                        ov.text_stroke_width = 6;
                        ov.text_stroke_color = '#000000';
                        ov.text_shadow_blur = 12;
                        ov.text_shadow_color = '#000000';
                    }
                });
            };
            q('#xh-bg-mode')?.addEventListener('change', syncBg);
            q('#xh-bg-color')?.addEventListener('input', syncBg);
            q('#xh-bg-opacity')?.addEventListener('change', syncBg);
            q('#xh-bg-radius')?.addEventListener('change', syncBg);
            q('#xh-line-spacing')?.addEventListener('change', syncBg);
            q('#xh-card-deco')?.addEventListener('change', e => {
                if (this._isSyncing) return;
                const deco = e.target.value || 'none';
                this._mutateStyleAcrossScope(ov => {
                    ov.ph_card_deco = deco;
                    if (deco === 'xmas_tartan_plaid' || deco === 'xmas_airmail_postmark' || deco === 'xmas_washi_polaroid') {
                        ov.card_enabled = false;
                        ov.body_bg_enabled = false;
                        ov.padding_top = Math.max(50, Number(ov.padding_top) || 0);
                        ov.padding_bottom = Math.max(46, Number(ov.padding_bottom) || 0);
                        ov.padding_left = Math.max(46, Number(ov.padding_left) || 0);
                        ov.padding_right = Math.max(46, Number(ov.padding_right) || 0);
                    }
                });
            });

            const bindPosY = (val) => {
                const py = Math.max(0, Math.min(1820, Number(val) || 1080));
                if (q('#xh-pos-y')) q('#xh-pos-y').value = py;
                if (q('#xh-pos-y-num')) q('#xh-pos-y-num').value = py;
                this._mutateStyleAcrossScope(ov => { ov.y = py; });
            };
            q('#xh-pos-y')?.addEventListener('input', e => { if (!this._isSyncing) bindPosY(e.target.value); });
            q('#xh-pos-y-num')?.addEventListener('change', e => { if (!this._isSyncing) bindPosY(e.target.value); });
            this.container.querySelectorAll('.xh-pos-preset').forEach(btn => {
                btn.addEventListener('click', () => bindPosY(btn.dataset.y));
            });

            // 🎙️ 自动配语音事件
            const statusEl = q('#xh-tts-status');
            q('#xh-tts-voice')?.addEventListener('focus', () => _hydrateVoiceSelect(q('#xh-tts-voice')));

            q('#xh-tts-preview')?.addEventListener('click', async () => {
                try {
                    const txt = q('#xh-quote-text')?.value || '';
                    await _previewTtsText(txt, q('#xh-tts-voice')?.value, q('#xh-tts-rate')?.value, statusEl);
                } catch (err) {
                    if (statusEl) statusEl.textContent = `❌ 试听失败：${err.message}`;
                }
            });

            q('#xh-tts-single')?.addEventListener('click', async () => {
                const task = _getSelectedTask();
                if (!task) {
                    if (statusEl) statusEl.textContent = '⚠️ 请先在左侧导入并选中一个视频任务';
                    return;
                }
                const ov = this._ensureCurrentTaskOverlay({ createIfMissing: true });
                const text = String(ov?.body_text || q('#xh-quote-text')?.value || '').trim();
                if (!text) {
                    if (statusEl) statusEl.textContent = '⚠️ 请先输入小话文案';
                    return;
                }
                try {
                    if (statusEl) statusEl.textContent = '⏳ 正在自动合成语音并绑定到当前视频...';
                    const res = await _callBackendApi('edge-tts/save-item', {
                        text: text.replace(/\s*\n+\s*/g, ' '),
                        voice: q('#xh-tts-voice')?.value || FALLBACK_EDGE_VOICES[0].voice_id,
                        rate: q('#xh-tts-rate')?.value || '-5%',
                        pitch: '+0Hz',
                        taskName: 'VideoKit_Xiaohua_AutoVoice',
                        fileName: `xiaohua_${Date.now()}.mp3`,
                    });
                    const hideSub = Boolean(q('#xh-only-show-card')?.checked);
                    await _assignGeneratedVoiceToTask(task, res, { hideDynamicSubtitles: hideSub });
                    if (hideSub) this._applyOnlyShowCardToggle(true);
                    _refreshHostReelsUI();
                    if (statusEl) statusEl.textContent = `✅ 已配音并绑定：${res.fileName || 'voice.mp3'}`;
                } catch (err) {
                    if (statusEl) statusEl.textContent = `❌ 配音失败：${err.message}`;
                }
            });

            q('#xh-tts-batch')?.addEventListener('click', async () => {
                const tasks = _collectScopedTasks(this.linkedOverlayPanel, this._getScope());
                if (!tasks.length) {
                    if (statusEl) statusEl.textContent = '⚠️ 当前范围内没有视频任务';
                    return;
                }
                const voice = q('#xh-tts-voice')?.value || FALLBACK_EDGE_VOICES[0].voice_id;
                const rate = q('#xh-tts-rate')?.value || '-5%';
                const hideSub = Boolean(q('#xh-only-show-card')?.checked);
                let ok = 0, fail = 0;
                for (let i = 0; i < tasks.length; i++) {
                    const t = tasks[i];
                    const ov = _findBranchCardOverlay(_getTaskOverlaysArray(t), 'xiaohua');
                    const text = String(ov?.body_text || '').trim();
                    if (!text) continue;
                    if (statusEl) statusEl.textContent = `⏳ 正在批量配音 (${i + 1}/${tasks.length})...`;
                    try {
                        const res = await _callBackendApi('edge-tts/save-item', {
                            text: text.replace(/\s*\n+\s*/g, ' '),
                            voice,
                            rate,
                            pitch: '+0Hz',
                            taskName: 'VideoKit_Xiaohua_AutoVoice',
                            fileName: `xiaohua_${String(i + 1).padStart(2, '0')}_${Date.now()}.mp3`,
                        });
                        await _assignGeneratedVoiceToTask(t, res, { hideDynamicSubtitles: hideSub });
                        ok++;
                    } catch (_) {
                        fail++;
                    }
                }
                if (hideSub) this._applyOnlyShowCardToggle(true);
                _refreshHostReelsUI();
                if (statusEl) statusEl.textContent = `✅ 批量配音完成：成功 ${ok} 条${fail ? `，失败 ${fail} 条` : ''}`;
            });

            q('#xh-tts-clear')?.addEventListener('click', () => {
                const tasks = _collectScopedTasks(this.linkedOverlayPanel, this._getScope());
                for (const t of tasks) _clearTaskVoice(t);
                _refreshHostReelsUI();
                if (statusEl) statusEl.textContent = `🔇 已清除 ${tasks.length} 条任务的人声配音（仅保留背景配乐）`;
            });
        }

        refresh() {
            if (!this.container) return;
            this._isSyncing = true;
            try {
                const q = sel => this.container.querySelector(sel);
                this._syncMasterEnableUI(_isBranchChannelEnabled('xiaohua'));
                const task = _getSelectedTask();
                const ov = task ? _findBranchCardOverlay(_getTaskOverlaysArray(task), 'xiaohua') : null;
                const ref = ov || Object.values(BUILTIN_XIAOHUA_PRESETS)[0];

                if (q('#xh-quote-text')) q('#xh-quote-text').value = ov ? (ov.body_text || '') : (ref.body_text || '');
                const kw = _extractKeywordMeta(ref, '#8B1A1A');
                if (q('#xh-kw-enabled')) q('#xh-kw-enabled').checked = ov ? kw.enabled : true;
                if (q('#xh-kw-color')) q('#xh-kw-color').value = kw.color || '#8B1A1A';
                if (q('#xh-kw-words')) q('#xh-kw-words').value = kw.words;

                _populateFontSelect(q('#xh-font-family'), ref.body_font_family || 'Inter');
                const fSize = Number(ref.body_fontsize) || 58;
                if (q('#xh-fontsize')) q('#xh-fontsize').value = fSize;
                if (q('#xh-fontsize-num')) q('#xh-fontsize-num').value = fSize;
                if (q('#xh-text-color')) q('#xh-text-color').value = ref.body_color || '#111111';
                if (q('#xh-bold')) q('#xh-bold').checked = ref.body_bold !== false;
                if (q('#xh-uppercase')) q('#xh-uppercase').checked = Boolean(ref.body_uppercase);

                const bgMode = ref.body_bg_enabled && ref.body_bg_mode === 'inline-joined'
                    ? 'inline-joined'
                    : (ref.card_enabled ? 'card' : 'none');
                if (q('#xh-bg-mode')) q('#xh-bg-mode').value = bgMode;
                if (q('#xh-bg-color')) q('#xh-bg-color').value = (bgMode === 'card' ? ref.card_color : ref.body_bg_color) || '#EFECE6';
                if (q('#xh-bg-opacity')) q('#xh-bg-opacity').value = Number((bgMode === 'card' ? ref.card_opacity : ref.body_bg_opacity) ?? 96);
                if (q('#xh-bg-radius')) q('#xh-bg-radius').value = Number((bgMode === 'card' ? ref.card_radius : ref.body_bg_radius) ?? 22);
                if (q('#xh-line-spacing')) q('#xh-line-spacing').value = Number(ref.body_line_spacing ?? 12);
                if (q('#xh-card-deco')) q('#xh-card-deco').value = ref.ph_card_deco || 'none';

                const py = Number(ref.y ?? 1080);
                if (q('#xh-pos-y')) q('#xh-pos-y').value = py;
                if (q('#xh-pos-y-num')) q('#xh-pos-y-num').value = py;

                if (typeof document !== 'undefined') {
                    const subToggle = document.getElementById('reels-subtitle-toggle');
                    if (subToggle && q('#xh-only-show-card')) {
                        q('#xh-only-show-card').checked = !subToggle.checked;
                    }
                }
            } finally {
                this._isSyncing = false;
            }
        }
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // 5. 分支 2 工作台：ReelsPrayerCardPanel（🙏 Reels 标题 + 正文祷告卡）
    // ═══════════════════════════════════════════════════════════════════════════
    class ReelsPrayerCardPanel {
        constructor(container, videoCanvas, linkedOverlayPanel) {
            this.container = container;
            this.videoCanvas = videoCanvas;
            this.linkedOverlayPanel = linkedOverlayPanel;
            this._isSyncing = false;
            this._init();
        }

        getAllPresets() {
            return {
                ...BUILTIN_REELS_PRAYER_PRESETS,
                ..._getInheritedPurePrayerCardPresets(),
                ..._loadCustomPresets(PRAYER_STORAGE_KEY),
            };
        }

        _init() {
            if (!this.container) return;
            this.container.innerHTML = `
            <div class="rop-panel" style="display:flex;flex-direction:column;gap:10px;">
                <div style="padding:9px 10px;border-radius:8px;background:linear-gradient(135deg,rgba(139,92,246,0.15),rgba(217,119,6,0.10));border:1px solid var(--vk-violet-border);">
                    <label style="display:flex;align-items:center;justify-content:space-between;gap:8px;cursor:pointer;margin:0;">
                        <span style="display:flex;align-items:center;gap:7px;font-size:13px;font-weight:700;color:var(--vk-violet-fg);">
                            <input type="checkbox" id="rpc-master-enable" style="width:16px;height:16px;accent-color:#7c3aed;cursor:pointer;">
                            <span>🙏 启用 Reels 祷告卡独立显示（勾选才呈现）</span>
                        </span>
                        <span id="rpc-master-badge" style="font-size:10.5px;padding:2px 7px;border-radius:999px;background:var(--vk-neutral-pill-bg);color:var(--vk-neutral-pill-fg);border:1px solid var(--vk-neutral-pill-border);">默认关闭 · 未显示</span>
                    </label>
                    <div style="font-size:11px;color:var(--text-secondary);margin-top:5px;line-height:1.45;">
                        默认不打勾不显示，与原「🖼️ 覆层」完全独立互不干扰；批量表格中已同步提供专属「🙏 Reels标题 / Reels正文」列。
                    </div>
                </div>

                <!-- 作用范围 & 专属祷告卡预设库 -->
                <div class="rop-section">
                    <div class="rop-group">
                        <div style="display:flex;align-items:center;gap:6px;margin-bottom:8px;">
                            <label style="font-size:12px;font-weight:600;white-space:nowrap;">作用范围:</label>
                            <select id="rpc-scope" class="rop-select" style="flex:1;font-size:11px;">
                                <option value="task">📄 仅本页 (当前视频)</option>
                                <option value="tab">📑 本标签页</option>
                                <option value="folder" selected>📂 当前队列 / 分组</option>
                                <option value="all">🌐 全部标签页</option>
                            </select>
                        </div>
                        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:5px;flex-wrap:wrap;">
                            <div class="rop-group-title" style="margin:0;">🙏 Reels 标题+正文祷告卡模板</div>
                            <button type="button" class="btn btn-secondary rop-btn" id="rpc-quick-xmas" style="padding:2px 8px;font-size:10.5px;font-weight:700;background:linear-gradient(135deg,rgba(185,28,28,0.18),rgba(21,128,61,0.18));color:var(--vk-amber-fg);border:1px solid var(--vk-amber-border);" title="一键切换并套用北美圣诞节大爆贴祷告卡模板（连续点击可轮换6款）">🎄 圣诞节大爆贴</button>
                        </div>
                        <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;">
                            <select id="rpc-preset-select" class="rop-select" style="flex:1;min-width:140px;"></select>
                            <button type="button" class="btn btn-primary rop-btn" id="rpc-apply-preset" style="padding:4px 10px;font-weight:700;" title="套用祷告卡外观模板，自动保留每条视频各自的标题与正文文案">套用卡片</button>
                        </div>
                        <div class="rop-btn-grid" style="margin-top:6px;">
                            <button type="button" class="btn btn-secondary rop-btn" id="rpc-save-preset">另存新卡片</button>
                            <button type="button" class="btn btn-secondary rop-btn" id="rpc-update-preset">更新卡片</button>
                            <button type="button" class="btn btn-secondary rop-btn" id="rpc-delete-preset">删除卡片</button>
                            <button type="button" class="btn btn-secondary rop-btn" id="rpc-export-presets">导出</button>
                            <button type="button" class="btn btn-secondary rop-btn" id="rpc-import-presets">导入</button>
                            <button type="button" class="btn btn-secondary rop-btn" id="rpc-remove-card" style="color:var(--vk-rose-fg);">移除此卡</button>
                        </div>
                    </div>
                </div>

                <!-- 标题 + 正文 + 结尾 三段结构化编辑 -->
                <div class="rop-section">
                    <div class="rop-group">
                        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;flex-wrap:wrap;gap:4px;">
                            <span class="rop-group-title" style="margin:0;">📖 祷告词三段内容（当前视频）</span>
                            <button type="button" class="btn btn-secondary rop-btn" id="rpc-toggle-batch-drawer" style="padding:2px 8px;font-size:10.5px;background:var(--vk-violet-bg);color:var(--vk-violet-fg);border:1px solid var(--vk-violet-border);">📋 批量祷告词智能拆卡</button>
                        </div>

                        <label style="font-size:11.5px;font-weight:700;color:var(--vk-amber-fg);display:block;margin-bottom:3px;">① 祷告标题 (Title)</label>
                        <textarea id="rpc-title-text" class="rop-textarea" rows="2" placeholder="例如：TODAY'S MIRACLE PRAYER"></textarea>

                        <label style="font-size:11.5px;font-weight:700;color:var(--vk-sky-fg);display:block;margin:7px 0 3px;">② 祷告正文 (Body)</label>
                        <textarea id="rpc-body-text" class="rop-textarea" rows="5" placeholder="例如：Dear Heavenly Father, thank You for watching over my family today... Amen."></textarea>

                        <label style="font-size:11.5px;font-weight:600;color:var(--text-secondary);display:block;margin:7px 0 3px;">③ 结尾阿门引导 (Footer · 可留空)</label>
                        <input type="text" id="rpc-footer-text" class="rop-input" placeholder="例如：Type AMEN & Share with 3 people 🙏" style="width:100%;box-sizing:border-box;">

                        <!-- 批量祷告词拆卡抽屉 -->
                        <div id="rpc-batch-drawer" style="display:none;margin-top:8px;padding:8px;border-radius:7px;background:var(--vk-violet-bg);border:1px solid var(--vk-violet-border);">
                            <div style="font-size:11px;color:var(--vk-violet-fg);font-weight:600;margin-bottom:4px;">📋 批量粘贴多篇祷告词（每篇之间用 <code>---</code> 或两个空行分隔；第 1 行自动作为标题，其余行作为祷告正文）</div>
                            <textarea id="rpc-batch-input" class="rop-textarea" rows="6" placeholder="MORNING PRAYER&#10;Dear God, bless my family and guide my steps today. Amen.&#10;---&#10;NIGHTLY PRAYER&#10;Heavenly Father, grant us peaceful sleep tonight. Amen."></textarea>
                            <div style="display:flex;justify-content:flex-end;margin-top:6px;">
                                <button type="button" class="btn btn-primary rop-btn" id="rpc-batch-apply-btn" style="padding:4px 10px;">⚡ 智能拆标题+正文并分发到队列</button>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- 1. 标题样式 -->
                <div class="rop-section">
                    <div class="rop-group">
                        <div class="rop-group-title">🏷️ 标题样式与横幅底条</div>
                        <div class="rop-grid" style="margin-top:6px;">
                            <label>标题字体</label>
                            <select id="rpc-title-font" class="rop-select"></select>

                            <label>标题字号</label>
                            <div style="display:flex;align-items:center;gap:6px;">
                                <input type="range" id="rpc-title-size" class="rop-range" min="24" max="110" value="60" style="flex:1;">
                                <input type="number" id="rpc-title-size-num" class="rop-input" min="24" max="110" value="60" style="width:54px;">
                            </div>

                            <label>标题字色</label>
                            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                                <input type="color" id="rpc-title-color" class="rop-color" value="#1E1B18">
                                <label style="font-size:11px;display:flex;align-items:center;gap:3px;cursor:pointer;"><input type="checkbox" id="rpc-title-bold" checked> 粗体</label>
                                <label style="font-size:11px;display:flex;align-items:center;gap:3px;cursor:pointer;"><input type="checkbox" id="rpc-title-upper" checked> 全大写</label>
                            </div>

                            <label>标题底条</label>
                            <select id="rpc-title-bg-mode" class="rop-select">
                                <option value="block">横幅块底条 (经典黄标/红标)</option>
                                <option value="inline-joined">逐行紧贴连体底条</option>
                                <option value="none">无底条 (纯标题文字)</option>
                            </select>

                            <label>底条颜色</label>
                            <div style="display:flex;align-items:center;gap:6px;">
                                <input type="color" id="rpc-title-bg-color" class="rop-color" value="#FACC15">
                                <span style="font-size:11px;color:var(--text-secondary);">圆角</span>
                                <input type="number" id="rpc-title-bg-radius" class="rop-input" min="0" max="60" value="20" style="width:54px;">
                            </div>
                        </div>
                    </div>
                </div>

                <!-- 2. 正文样式与重点词高亮 -->
                <div class="rop-section">
                    <div class="rop-group">
                        <div class="rop-group-title">📜 正文排版、重点词变色与自动缩字</div>
                        <div class="rop-grid" style="margin-top:6px;">
                            <label>正文字体</label>
                            <select id="rpc-body-font" class="rop-select"></select>

                            <label>正文字号</label>
                            <div style="display:flex;align-items:center;gap:6px;">
                                <input type="range" id="rpc-body-size" class="rop-range" min="20" max="90" value="46" style="flex:1;">
                                <input type="number" id="rpc-body-size-num" class="rop-input" min="20" max="90" value="46" style="width:54px;">
                            </div>

                            <label>正文字色</label>
                            <div style="display:flex;align-items:center;gap:8px;">
                                <input type="color" id="rpc-body-color" class="rop-color" value="#1F2937">
                                <select id="rpc-body-align" class="rop-select" style="flex:1;">
                                    <option value="center">居中对齐</option>
                                    <option value="left">左对齐 (书信感)</option>
                                </select>
                            </div>

                            <label>行距 / 段距</label>
                            <div style="display:flex;align-items:center;gap:6px;">
                                <input type="number" id="rpc-body-linesp" class="rop-input" min="-5" max="60" value="16" style="width:56px;" title="正文行距">
                                <span style="font-size:11px;color:var(--text-secondary);">标正间距</span>
                                <input type="number" id="rpc-title-body-gap" class="rop-input" min="0" max="200" value="40" style="width:58px;" title="标题与正文间距">
                            </div>

                            <label>正文底框</label>
                            <div style="display:flex;align-items:center;gap:6px;">
                                <select id="rpc-body-bg-mode" class="rop-select" style="flex:1;">
                                    <option value="none">跟随大卡片底板</option>
                                    <option value="inline-joined">逐行紧贴连体胶囊</option>
                                </select>
                                <input type="color" id="rpc-body-bg-color" class="rop-color" value="#EFECE6" title="连体胶囊颜色">
                            </div>
                        </div>

                        <label style="display:flex;align-items:center;gap:6px;margin-top:8px;font-size:11.5px;color:var(--vk-sky-fg);cursor:pointer;">
                            <input type="checkbox" id="rpc-auto-shrink" checked>
                            <span>长祷告词自动缩字防溢出卡片（自动适配高度）</span>
                        </label>

                        <div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--border-color);">
                            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:5px;">
                                <label style="font-size:11.5px;font-weight:600;display:flex;align-items:center;gap:5px;cursor:pointer;margin:0;">
                                    <input type="checkbox" id="rpc-kw-enabled" checked>
                                    <span>重点信仰词自动标色</span>
                                </label>
                                <input type="color" id="rpc-kw-color" class="rop-color" value="#B91C1C">
                            </div>
                            <input type="text" id="rpc-kw-words" class="rop-input" value="Heavenly Father, God, Lord, Jesus, Amen, peace, miracle" style="width:100%;box-sizing:border-box;font-size:11.5px;">
                        </div>
                    </div>
                </div>

                <!-- 3. 卡片底板、毛玻璃、金线边框与位置 -->
                <div class="rop-section">
                    <div class="rop-group">
                        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
                            <span class="rop-group-title" style="margin:0;">🖼️ 卡片底板、毛玻璃与金边</span>
                            <label style="font-size:11.5px;display:flex;align-items:center;gap:4px;cursor:pointer;">
                                <input type="checkbox" id="rpc-card-enabled" checked> 启用卡片底板
                            </label>
                        </div>
                        <div class="rop-grid">
                            <label>卡片颜色</label>
                            <div style="display:flex;align-items:center;gap:6px;">
                                <input type="color" id="rpc-card-color" class="rop-color" value="#FFFFFF">
                                <span style="font-size:11px;color:var(--text-secondary);">不透明%</span>
                                <input type="number" id="rpc-card-opacity" class="rop-input" min="0" max="100" value="94" style="width:54px;">
                            </div>

                            <label>圆角 / 毛玻璃</label>
                            <div style="display:flex;align-items:center;gap:8px;">
                                <input type="number" id="rpc-card-radius" class="rop-input" min="0" max="120" value="36" style="width:56px;">
                                <label style="font-size:11px;display:flex;align-items:center;gap:4px;cursor:pointer;">
                                    <input type="checkbox" id="rpc-card-blur"> 磨砂毛玻璃
                                </label>
                            </div>

                            <label>金线边框</label>
                            <div style="display:flex;align-items:center;gap:6px;">
                                <input type="checkbox" id="rpc-border-enabled" checked>
                                <input type="color" id="rpc-border-color" class="rop-color" value="#F59E0B">
                                <span style="font-size:11px;color:var(--text-secondary);">粗细</span>
                                <input type="number" id="rpc-border-width" class="rop-input" min="1" max="20" value="4" style="width:50px;">
                            </div>

                            <label>圣诞新皮肤</label>
                            <select id="rpc-card-deco" class="rop-select" title="一键切换北美实体感圣诞祷告卡皮肤">
                                <option value="none" selected>关闭 (标准纯色/毛玻璃卡片)</option>
                                <option value="xmas_tartan_plaid">🧣 Ralph老钱苏格兰红绿金格纹镶边卡</option>
                                <option value="xmas_airmail_postmark">📮 北极航空信封斜纹+邮票DEC25邮戳卡</option>
                                <option value="xmas_washi_polaroid">🩹 圣诞格纹和纸胶带+拍立得手账便签卡</option>
                                <option value="dual_glow_cloud">☁️ 暖金双层发光柔雾云团</option>
                            </select>

                            <label>卡片上下Y</label>
                            <div style="display:flex;align-items:center;gap:6px;">
                                <input type="range" id="rpc-pos-y" class="rop-range" min="40" max="1200" value="260" style="flex:1;">
                                <input type="number" id="rpc-pos-y-num" class="rop-input" min="0" max="1600" value="260" style="width:60px;">
                            </div>
                        </div>
                    </div>
                </div>

                <!-- 🎙️ 祷告词自动配语音 -->
                <div class="rop-section">
                    <div class="rop-group" style="border:1px solid var(--vk-emerald-border);background:var(--vk-emerald-soft-bg);">
                        <div class="rop-group-title" style="color:var(--vk-emerald-fg);">🎙️ 祷告词自动配语音（可选朗读）</div>
                        <div class="rop-grid" style="margin-top:6px;">
                            <label>配音音色</label>
                            <select id="rpc-tts-voice" class="rop-select"></select>

                            <label>朗读范围</label>
                            <select id="rpc-tts-part" class="rop-select">
                                <option value="title_body" selected>朗读 标题 + 祷告正文</option>
                                <option value="body_only">仅朗读 祷告正文</option>
                            </select>
                        </div>
                        <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:8px;">
                            <button type="button" class="btn btn-secondary rop-btn" id="rpc-tts-preview" style="padding:4px 9px;">🔊 试听</button>
                            <button type="button" class="btn btn-primary rop-btn" id="rpc-tts-single" style="padding:4px 10px;background:#059669;border-color:#10b981;">🎙️ 当前卡片配音</button>
                            <button type="button" class="btn btn-primary rop-btn" id="rpc-tts-batch" style="padding:4px 10px;background:#0284c7;border-color:#38bdf8;">⚡ 批量队列配音</button>
                            <button type="button" class="btn btn-secondary rop-btn" id="rpc-tts-clear" style="padding:4px 8px;color:var(--vk-rose-fg);">🔇 纯配乐(清配音)</button>
                        </div>
                        <div id="rpc-tts-status" style="font-size:11px;color:var(--text-secondary);margin-top:6px;min-height:16px;"></div>
                    </div>
                </div>
            </div>`;

            _populateFontSelect(this.container.querySelector('#rpc-title-font'), 'Montserrat');
            _populateFontSelect(this.container.querySelector('#rpc-body-font'), 'Merriweather');
            _hydrateVoiceSelect(this.container.querySelector('#rpc-tts-voice'));
            this._refreshPresetSelect();
            this._bindEvents();
            this.refresh();
        }

        _refreshPresetSelect(preferredName) {
            const sel = this.container?.querySelector('#rpc-preset-select');
            if (!sel) return;
            const prev = preferredName || sel.value;
            const inherited = _getInheritedPurePrayerCardPresets();
            const custom = _loadCustomPresets(PRAYER_STORAGE_KEY);
            sel.innerHTML = '';

            const allBuiltinKeys = Object.keys(BUILTIN_REELS_PRAYER_PRESETS);
            const xmasKeys = allBuiltinKeys.filter(k => k.startsWith('🎄'));
            const globalAbsorbedKeys = allBuiltinKeys.filter(k => k.startsWith('🇵🇭'));
            const coreKeys = allBuiltinKeys.filter(k => !k.startsWith('🎄') && !k.startsWith('🇵🇭'));

            const appendGroup = (label, keys) => {
                if (!keys.length) return;
                const grp = document.createElement('optgroup');
                grp.label = label;
                for (const name of keys) {
                    const opt = document.createElement('option');
                    opt.value = name;
                    opt.textContent = name;
                    grp.appendChild(opt);
                }
                sel.appendChild(grp);
            };

            appendGroup('🙏 北美精选标题+正文祷告卡', coreKeys);
            appendGroup(`🎄 圣诞节大爆贴 · 北美圣诞祷告卡专区 (${xmasKeys.length}款)`, xmasKeys);
            appendGroup(`🌍 海外高赞视觉吸收专区 (${globalAbsorbedKeys.length}款)`, globalAbsorbedKeys);

            const customKeys = Object.keys(custom);
            if (customKeys.length) {
                const grpCustom = document.createElement('optgroup');
                grpCustom.label = '💾 我的专属祷告卡模板';
                for (const name of customKeys) {
                    const opt = document.createElement('option');
                    opt.value = name;
                    opt.textContent = `⭐ ${name}`;
                    grpCustom.appendChild(opt);
                }
                sel.appendChild(grpCustom);
            }

            const inheritedKeys = Object.keys(inherited);
            if (inheritedKeys.length) {
                const grpInherited = document.createElement('optgroup');
                grpInherited.label = '📦 经典静态祈祷卡库 (已过滤滚动字幕)';
                for (const name of inheritedKeys) {
                    const opt = document.createElement('option');
                    opt.value = name;
                    opt.textContent = name;
                    grpInherited.appendChild(opt);
                }
                sel.appendChild(grpInherited);
            }

            const all = this.getAllPresets();
            if (prev && all[prev]) sel.value = prev;
        }

        _getScope() {
            return this.container?.querySelector('#rpc-scope')?.value || 'folder';
        }

        _syncMasterEnableUI(checked) {
            const box = this.container?.querySelector('#rpc-master-enable');
            const badge = this.container?.querySelector('#rpc-master-badge');
            const isOn = Boolean(checked);
            if (box && box.checked !== isOn) box.checked = isOn;
            if (badge) {
                badge.textContent = isOn ? '✅ 已启用 · 单独呈现中' : '默认关闭 · 未显示';
                badge.style.color = isOn ? 'var(--vk-emerald-fg)' : 'var(--vk-neutral-pill-fg)';
                badge.style.background = isOn ? 'var(--vk-emerald-bg)' : 'var(--vk-neutral-pill-bg)';
                badge.style.borderColor = isOn ? 'var(--vk-emerald-border)' : 'var(--vk-neutral-pill-border)';
            }
        }

        _ensureCurrentTaskOverlay({ createIfMissing = false } = {}) {
            const task = _getSelectedTask();
            if (!task) return null;
            const list = _getTaskOverlaysArray(task);
            let ov = _findBranchCardOverlay(list, 'reels_prayer');
            if (!ov && createIfMissing) {
                const presetName = this.container?.querySelector('#rpc-preset-select')?.value || Object.keys(BUILTIN_REELS_PRAYER_PRESETS)[0];
                const spec = this.getAllPresets()[presetName] || Object.values(BUILTIN_REELS_PRAYER_PRESETS)[0];
                ov = _createCardFromSpec(spec);
                list.push(ov);
                _commitTaskOverlays(task, list);
            }
            return ov;
        }

        _mutateStyleAcrossScope(mutatorFn) {
            const tasks = _collectScopedTasks(this.linkedOverlayPanel, this._getScope());
            if (!tasks.length) return;
            const selected = _getSelectedTask();
            for (const task of tasks) {
                const list = _getTaskOverlaysArray(task);
                let ov = _findBranchCardOverlay(list, 'reels_prayer');
                if (!ov && task === selected) {
                    ov = this._ensureCurrentTaskOverlay({ createIfMissing: true });
                }
                if (!ov) continue;
                ov._branch_kind = 'reels_prayer';
                mutatorFn(ov, task === selected);
                _commitTaskOverlays(task, list);
            }
            if (this.videoCanvas && typeof this.videoCanvas.render === 'function') this.videoCanvas.render();
        }

        applySelectedPresetToScope() {
            const presetName = this.container?.querySelector('#rpc-preset-select')?.value;
            const spec = this.getAllPresets()[presetName] || Object.values(BUILTIN_REELS_PRAYER_PRESETS)[0];
            if (!spec) return;
            const tasks = _collectScopedTasks(this.linkedOverlayPanel, this._getScope());
            for (const task of tasks) {
                const list = _getTaskOverlaysArray(task);
                const existing = _findBranchCardOverlay(list, 'reels_prayer');
                if (existing) {
                    _applyTemplateStylePreservingText(existing, spec);
                } else {
                    const created = _createCardFromSpec(spec);
                    list.push(created);
                }
                _commitTaskOverlays(task, list);
            }
            this.refresh();
            if (this.videoCanvas && typeof this.videoCanvas.render === 'function') this.videoCanvas.render();
            if (typeof root.showToast === 'function') {
                const tip = _isBranchChannelEnabled('reels_prayer') ? '' : '（提示：勾选顶部“启用 Reels 祷告卡独立显示”即可在画面呈现）';
                root.showToast(`已套用祷告卡模板「${presetName}」（共 ${tasks.length} 条任务）${tip}`, 'success');
            }
        }

        _bindEvents() {
            const q = sel => this.container.querySelector(sel);

            q('#rpc-master-enable')?.addEventListener('change', (e) => {
                const on = Boolean(e.target.checked);
                if (on) this._ensureCurrentTaskOverlay({ createIfMissing: true });
                this._syncMasterEnableUI(on);
                _setBranchChannelEnabled('reels_prayer', on);
            });

            q('#rpc-apply-preset')?.addEventListener('click', () => this.applySelectedPresetToScope());

            q('#rpc-quick-xmas')?.addEventListener('click', () => {
                const sel = q('#rpc-preset-select');
                const xmasKeys = Object.keys(BUILTIN_REELS_PRAYER_PRESETS).filter(k => k.startsWith('🎄'));
                if (!sel || !xmasKeys.length) return;
                const curIdx = xmasKeys.indexOf(sel.value);
                sel.value = xmasKeys[(curIdx + 1) % xmasKeys.length];
                this.applySelectedPresetToScope();
            });

            q('#rpc-save-preset')?.addEventListener('click', () => {
                const ov = this._ensureCurrentTaskOverlay({ createIfMissing: true });
                if (!ov) return;
                const name = (typeof root.prompt === 'function' ? root.prompt('请输入新「Reels 祷告卡」模板名称：', '我的祷告卡_01') : '')?.trim();
                if (!name) return;
                const custom = _loadCustomPresets(PRAYER_STORAGE_KEY);
                custom[name] = { ..._deepClone(ov), _branch_kind: 'reels_prayer' };
                delete custom[name].id;
                _saveCustomPresets(PRAYER_STORAGE_KEY, custom);
                this._refreshPresetSelect(name);
                if (typeof root.showToast === 'function') root.showToast(`已保存祷告卡模板：${name}`, 'success');
            });

            q('#rpc-update-preset')?.addEventListener('click', () => {
                const name = q('#rpc-preset-select')?.value;
                const ov = this._ensureCurrentTaskOverlay({ createIfMissing: false });
                if (!name || !ov) return;
                const custom = _loadCustomPresets(PRAYER_STORAGE_KEY);
                const cleanName = name.replace(/^📦\s*/, '');
                custom[cleanName] = { ..._deepClone(ov), _branch_kind: 'reels_prayer' };
                delete custom[cleanName].id;
                _saveCustomPresets(PRAYER_STORAGE_KEY, custom);
                this._refreshPresetSelect(cleanName);
                if (typeof root.showToast === 'function') root.showToast(`已更新保存祷告卡模板：${cleanName}`, 'success');
            });

            q('#rpc-delete-preset')?.addEventListener('click', () => {
                const name = q('#rpc-preset-select')?.value;
                const custom = _loadCustomPresets(PRAYER_STORAGE_KEY);
                if (!name || !custom[name]) {
                    if (typeof root.showToast === 'function') root.showToast('内置模板不可删除，仅可删除自定义保存的祷告卡模板', 'warning');
                    return;
                }
                delete custom[name];
                _saveCustomPresets(PRAYER_STORAGE_KEY, custom);
                this._refreshPresetSelect();
                if (typeof root.showToast === 'function') root.showToast(`已删除模板：${name}`, 'success');
            });

            q('#rpc-export-presets')?.addEventListener('click', () => {
                const custom = _loadCustomPresets(PRAYER_STORAGE_KEY);
                const payload = Object.keys(custom).length ? custom : BUILTIN_REELS_PRAYER_PRESETS;
                const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
                const a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = `videokit_reels_prayer_presets_${Date.now()}.json`;
                a.click();
                setTimeout(() => URL.revokeObjectURL(a.href), 1500);
            });

            q('#rpc-import-presets')?.addEventListener('click', () => {
                const inp = document.createElement('input');
                inp.type = 'file';
                inp.accept = '.json,application/json';
                inp.onchange = async () => {
                    const file = inp.files?.[0];
                    if (!file) return;
                    try {
                        const parsed = JSON.parse(await file.text());
                        const custom = _loadCustomPresets(PRAYER_STORAGE_KEY);
                        let count = 0;
                        for (const [k, v] of Object.entries(parsed || {})) {
                            const layer = Array.isArray(v) ? v.find(x => x && x.type === 'textcard') : v;
                            if (layer && typeof layer === 'object') {
                                custom[k] = { ..._deepClone(layer), _branch_kind: 'reels_prayer' };
                                count++;
                            }
                        }
                        _saveCustomPresets(PRAYER_STORAGE_KEY, custom);
                        this._refreshPresetSelect();
                        if (typeof root.showToast === 'function') root.showToast(`成功导入 ${count} 款祷告卡模板`, 'success');
                    } catch (err) {
                        if (typeof root.showToast === 'function') root.showToast(`导入失败：${err.message}`, 'error');
                    }
                };
                inp.click();
            });

            q('#rpc-remove-card')?.addEventListener('click', () => {
                const tasks = _collectScopedTasks(this.linkedOverlayPanel, this._getScope());
                for (const task of tasks) {
                    const list = _getTaskOverlaysArray(task);
                    const next = list.filter(o => !(o && o.type === 'textcard' && o._branch_kind === 'reels_prayer'));
                    _commitTaskOverlays(task, next);
                }
                this.refresh();
                if (this.videoCanvas && typeof this.videoCanvas.render === 'function') this.videoCanvas.render();
            });

            // 标题 / 正文 / 结尾 实时编辑（仅改当前任务文案）
            const bindTextSection = (selector, field) => {
                q(selector)?.addEventListener('input', (e) => {
                    if (this._isSyncing) return;
                    const task = _getSelectedTask();
                    if (!task) return;
                    const ov = this._ensureCurrentTaskOverlay({ createIfMissing: true });
                    if (!ov) return;
                    ov[field] = e.target.value;
                    _commitTaskOverlays(task, _getTaskOverlaysArray(task));
                    if (this.videoCanvas && typeof this.videoCanvas.render === 'function') this.videoCanvas.render();
                });
            };
            bindTextSection('#rpc-title-text', 'title_text');
            bindTextSection('#rpc-body-text', 'body_text');
            bindTextSection('#rpc-footer-text', 'footer_text');

            q('#rpc-toggle-batch-drawer')?.addEventListener('click', () => {
                const drawer = q('#rpc-batch-drawer');
                if (drawer) drawer.style.display = drawer.style.display === 'none' ? '' : 'none';
            });

            q('#rpc-batch-apply-btn')?.addEventListener('click', () => {
                const raw = String(q('#rpc-batch-input')?.value || '').trim();
                if (!raw) {
                    if (typeof root.showToast === 'function') root.showToast('请先粘贴多篇祷告词文案', 'warning');
                    return;
                }
                const blocks = /\n\s*---+\s*\n/.test(raw)
                    ? raw.split(/\n\s*---+\s*\n/).map(s => s.trim()).filter(Boolean)
                    : raw.split(/\r?\n\s*\r?\n\s*\r?\n+/).length > 1
                        ? raw.split(/\r?\n\s*\r?\n\s*\r?\n+/).map(s => s.trim()).filter(Boolean)
                        : raw.split(/\r?\n\s*\r?\n+/).map(s => s.trim()).filter(Boolean);
                const tasks = _collectScopedTasks(this.linkedOverlayPanel, this._getScope());
                if (!tasks.length) {
                    if (typeof root.showToast === 'function') root.showToast('请先在左侧列表导入视频任务', 'warning');
                    return;
                }
                const presetName = q('#rpc-preset-select')?.value;
                const spec = this.getAllPresets()[presetName] || Object.values(BUILTIN_REELS_PRAYER_PRESETS)[0];
                const count = Math.min(tasks.length, blocks.length);
                for (let i = 0; i < count; i++) {
                    const lines = blocks[i].split(/\r?\n/).map(s => s.trim()).filter(Boolean);
                    const titleLine = lines.length > 1 ? lines[0] : (spec.title_text || "TODAY'S PRAYER");
                    const bodyLines = lines.length > 1 ? lines.slice(1).join('\n') : lines[0];
                    const task = tasks[i];
                    const list = _getTaskOverlaysArray(task);
                    let ov = _findBranchCardOverlay(list, 'reels_prayer');
                    if (ov) {
                        _applyTemplateStylePreservingText(ov, spec, { forceTemplateTextIfEmpty: false });
                    } else {
                        ov = _createCardFromSpec(spec);
                        list.push(ov);
                    }
                    ov.title_text = titleLine;
                    ov.body_text = bodyLines;
                    _commitTaskOverlays(task, list);
                }
                this.refresh();
                if (this.videoCanvas && typeof this.videoCanvas.render === 'function') this.videoCanvas.render();
                if (typeof root.showToast === 'function') {
                    root.showToast(`已成功智能拆卡并分发 ${count} 篇祷告词`, 'success');
                }
            });

            // 标题样式事件
            q('#rpc-title-font')?.addEventListener('change', e => {
                if (this._isSyncing) return;
                const fam = e.target.value || 'Montserrat';
                const fm = typeof root.getFontManager === 'function' ? root.getFontManager() : null;
                if (fm && typeof fm.loadGoogleFont === 'function') fm.loadGoogleFont(fam);
                this._mutateStyleAcrossScope(ov => { ov.title_font_family = fam; });
            });
            const bindTitleSize = (val) => {
                const sz = Math.max(18, Math.min(140, Number(val) || 60));
                if (q('#rpc-title-size')) q('#rpc-title-size').value = sz;
                if (q('#rpc-title-size-num')) q('#rpc-title-size-num').value = sz;
                this._mutateStyleAcrossScope(ov => { ov.title_fontsize = sz; });
            };
            q('#rpc-title-size')?.addEventListener('input', e => { if (!this._isSyncing) bindTitleSize(e.target.value); });
            q('#rpc-title-size-num')?.addEventListener('change', e => { if (!this._isSyncing) bindTitleSize(e.target.value); });
            q('#rpc-title-color')?.addEventListener('input', e => {
                if (!this._isSyncing) this._mutateStyleAcrossScope(ov => { ov.title_color = e.target.value; });
            });
            q('#rpc-title-bold')?.addEventListener('change', e => {
                if (!this._isSyncing) {
                    const b = Boolean(e.target.checked);
                    this._mutateStyleAcrossScope(ov => { ov.title_bold = b; ov.title_font_weight = b ? 800 : 400; });
                }
            });
            q('#rpc-title-upper')?.addEventListener('change', e => {
                if (!this._isSyncing) this._mutateStyleAcrossScope(ov => { ov.title_uppercase = Boolean(e.target.checked); });
            });
            const syncTitleBg = () => {
                if (this._isSyncing) return;
                const mode = q('#rpc-title-bg-mode')?.value || 'block';
                const col = q('#rpc-title-bg-color')?.value || '#FACC15';
                const rad = Math.max(0, Math.min(80, Number(q('#rpc-title-bg-radius')?.value ?? 20)));
                this._mutateStyleAcrossScope(ov => {
                    if (mode === 'none') {
                        ov.title_bg_enabled = false;
                    } else {
                        ov.title_bg_enabled = true;
                        ov.title_bg_mode = mode;
                        ov.title_bg_color = col;
                        ov.title_bg_opacity = 100;
                        ov.title_bg_radius = rad;
                    }
                });
            };
            q('#rpc-title-bg-mode')?.addEventListener('change', syncTitleBg);
            q('#rpc-title-bg-color')?.addEventListener('input', syncTitleBg);
            q('#rpc-title-bg-radius')?.addEventListener('change', syncTitleBg);

            // 正文样式事件
            q('#rpc-body-font')?.addEventListener('change', e => {
                if (this._isSyncing) return;
                const fam = e.target.value || 'Merriweather';
                const fm = typeof root.getFontManager === 'function' ? root.getFontManager() : null;
                if (fm && typeof fm.loadGoogleFont === 'function') fm.loadGoogleFont(fam);
                this._mutateStyleAcrossScope(ov => { ov.body_font_family = fam; });
            });
            const bindBodySize = (val) => {
                const sz = Math.max(16, Math.min(110, Number(val) || 46));
                if (q('#rpc-body-size')) q('#rpc-body-size').value = sz;
                if (q('#rpc-body-size-num')) q('#rpc-body-size-num').value = sz;
                this._mutateStyleAcrossScope(ov => { ov.body_fontsize = sz; });
            };
            q('#rpc-body-size')?.addEventListener('input', e => { if (!this._isSyncing) bindBodySize(e.target.value); });
            q('#rpc-body-size-num')?.addEventListener('change', e => { if (!this._isSyncing) bindBodySize(e.target.value); });
            q('#rpc-body-color')?.addEventListener('input', e => {
                if (!this._isSyncing) this._mutateStyleAcrossScope(ov => { ov.body_color = e.target.value; });
            });
            q('#rpc-body-align')?.addEventListener('change', e => {
                if (!this._isSyncing) this._mutateStyleAcrossScope(ov => { ov.body_align = e.target.value || 'center'; });
            });
            q('#rpc-body-linesp')?.addEventListener('change', e => {
                if (!this._isSyncing) this._mutateStyleAcrossScope(ov => { ov.body_line_spacing = Number(e.target.value || 16); });
            });
            q('#rpc-title-body-gap')?.addEventListener('change', e => {
                if (!this._isSyncing) this._mutateStyleAcrossScope(ov => { ov.title_body_gap = Math.max(0, Number(e.target.value || 40)); });
            });
            const syncBodyBg = () => {
                if (this._isSyncing) return;
                const mode = q('#rpc-body-bg-mode')?.value || 'none';
                const col = q('#rpc-body-bg-color')?.value || '#EFECE6';
                this._mutateStyleAcrossScope(ov => {
                    if (mode === 'inline-joined') {
                        ov.body_bg_enabled = true;
                        ov.body_bg_mode = 'inline-joined';
                        ov.body_bg_color = col;
                        ov.body_bg_opacity = 96;
                        ov.body_bg_radius = 20;
                    } else {
                        ov.body_bg_enabled = false;
                    }
                });
            };
            q('#rpc-body-bg-mode')?.addEventListener('change', syncBodyBg);
            q('#rpc-body-bg-color')?.addEventListener('input', syncBodyBg);

            q('#rpc-auto-shrink')?.addEventListener('change', e => {
                if (this._isSyncing) return;
                const on = Boolean(e.target.checked);
                this._mutateStyleAcrossScope(ov => {
                    ov.auto_fit = on;
                    ov.auto_shrink = on;
                    if (on && !ov.max_height) ov.max_height = 1360;
                });
            });

            const syncKeywords = () => {
                if (this._isSyncing) return;
                const enabled = Boolean(q('#rpc-kw-enabled')?.checked);
                const color = q('#rpc-kw-color')?.value || '#B91C1C';
                const words = q('#rpc-kw-words')?.value || '';
                this._mutateStyleAcrossScope(ov => {
                    ov._branch_kw_color = color;
                    ov._branch_kw_words = words;
                    ov.auto_color_targets = ['body'];
                    ov.auto_color_rules = _buildKeywordRules(words, color, enabled);
                });
            };
            q('#rpc-kw-enabled')?.addEventListener('change', syncKeywords);
            q('#rpc-kw-color')?.addEventListener('input', syncKeywords);
            q('#rpc-kw-words')?.addEventListener('input', syncKeywords);

            // 卡片底板与金边
            const syncCardBox = () => {
                if (this._isSyncing) return;
                const enabled = Boolean(q('#rpc-card-enabled')?.checked);
                const col = q('#rpc-card-color')?.value || '#FFFFFF';
                const op = Math.max(0, Math.min(100, Number(q('#rpc-card-opacity')?.value ?? 94)));
                const rad = Math.max(0, Math.min(140, Number(q('#rpc-card-radius')?.value ?? 36)));
                const blur = Boolean(q('#rpc-card-blur')?.checked);
                const borderOn = Boolean(q('#rpc-border-enabled')?.checked);
                const borderCol = q('#rpc-border-color')?.value || '#F59E0B';
                const borderW = Math.max(1, Math.min(24, Number(q('#rpc-border-width')?.value ?? 4)));
                this._mutateStyleAcrossScope(ov => {
                    ov.card_enabled = enabled;
                    ov.card_color = col;
                    ov.card_opacity = op;
                    ov.card_radius = rad;
                    ov.card_blur_enabled = blur;
                    if (blur && !ov.card_blur_amount) ov.card_blur_amount = 15;
                    ov.card_border_enabled = borderOn;
                    ov.card_border_color = borderCol;
                    ov.card_border_width = borderW;
                });
            };
            ['#rpc-card-enabled', '#rpc-card-blur', '#rpc-border-enabled', '#rpc-card-opacity', '#rpc-card-radius', '#rpc-border-width'].forEach(id => {
                q(id)?.addEventListener('change', syncCardBox);
            });
            ['#rpc-card-color', '#rpc-border-color'].forEach(id => {
                q(id)?.addEventListener('input', syncCardBox);
            });
            q('#rpc-card-deco')?.addEventListener('change', e => {
                if (this._isSyncing) return;
                const deco = e.target.value || 'none';
                this._mutateStyleAcrossScope(ov => {
                    ov.ph_card_deco = deco;
                    if (deco === 'xmas_tartan_plaid' || deco === 'xmas_airmail_postmark' || deco === 'xmas_washi_polaroid') {
                        ov.card_enabled = false;
                        ov.padding_top = Math.max(60, Number(ov.padding_top) || 0);
                        ov.padding_bottom = Math.max(56, Number(ov.padding_bottom) || 0);
                        ov.padding_left = Math.max(54, Number(ov.padding_left) || 0);
                        ov.padding_right = Math.max(54, Number(ov.padding_right) || 0);
                    } else if (deco === 'none' && Boolean(q('#rpc-card-enabled')?.checked)) {
                        ov.card_enabled = true;
                    }
                });
            });

            const bindPosY = (val) => {
                const py = Math.max(0, Math.min(1650, Number(val) || 260));
                if (q('#rpc-pos-y')) q('#rpc-pos-y').value = py;
                if (q('#rpc-pos-y-num')) q('#rpc-pos-y-num').value = py;
                this._mutateStyleAcrossScope(ov => { ov.y = py; });
            };
            q('#rpc-pos-y')?.addEventListener('input', e => { if (!this._isSyncing) bindPosY(e.target.value); });
            q('#rpc-pos-y-num')?.addEventListener('change', e => { if (!this._isSyncing) bindPosY(e.target.value); });

            // 🎙️ 祷告词自动配语音
            const statusEl = q('#rpc-tts-status');
            q('#rpc-tts-voice')?.addEventListener('focus', () => _hydrateVoiceSelect(q('#rpc-tts-voice')));

            const buildSpokenPrayer = (ov) => {
                const part = q('#rpc-tts-part')?.value || 'title_body';
                const t = String(ov?.title_text ?? q('#rpc-title-text')?.value ?? '').trim();
                const b = String(ov?.body_text ?? q('#rpc-body-text')?.value ?? '').trim();
                return (part === 'title_body' ? [t, b] : [b]).filter(Boolean).join('. ').replace(/\s*\n+\s*/g, ' ').trim();
            };

            q('#rpc-tts-preview')?.addEventListener('click', async () => {
                try {
                    const task = _getSelectedTask();
                    const ov = task ? _findBranchCardOverlay(_getTaskOverlaysArray(task), 'reels_prayer') : null;
                    await _previewTtsText(buildSpokenPrayer(ov), q('#rpc-tts-voice')?.value, '-5%', statusEl);
                } catch (err) {
                    if (statusEl) statusEl.textContent = `❌ 试听失败：${err.message}`;
                }
            });

            q('#rpc-tts-single')?.addEventListener('click', async () => {
                const task = _getSelectedTask();
                if (!task) {
                    if (statusEl) statusEl.textContent = '⚠️ 请先在左侧选中一个视频任务';
                    return;
                }
                const ov = this._ensureCurrentTaskOverlay({ createIfMissing: true });
                const spoken = buildSpokenPrayer(ov);
                if (!spoken) {
                    if (statusEl) statusEl.textContent = '⚠️ 请先填写祷告词内容';
                    return;
                }
                try {
                    if (statusEl) statusEl.textContent = '⏳ 正在合成祷告词语音...';
                    const res = await _callBackendApi('edge-tts/save-item', {
                        text: spoken,
                        voice: q('#rpc-tts-voice')?.value || FALLBACK_EDGE_VOICES[0].voice_id,
                        rate: '-5%',
                        pitch: '+0Hz',
                        taskName: 'VideoKit_Prayer_AutoVoice',
                        fileName: `prayer_${Date.now()}.mp3`,
                    });
                    await _assignGeneratedVoiceToTask(task, res, { hideDynamicSubtitles: true });
                    _refreshHostReelsUI();
                    if (statusEl) statusEl.textContent = `✅ 已为当前祷告卡生成配音：${res.fileName}`;
                } catch (err) {
                    if (statusEl) statusEl.textContent = `❌ 配音失败：${err.message}`;
                }
            });

            q('#rpc-tts-batch')?.addEventListener('click', async () => {
                const tasks = _collectScopedTasks(this.linkedOverlayPanel, this._getScope());
                if (!tasks.length) {
                    if (statusEl) statusEl.textContent = '⚠️ 当前范围内没有视频任务';
                    return;
                }
                const voice = q('#rpc-tts-voice')?.value || FALLBACK_EDGE_VOICES[0].voice_id;
                let ok = 0, fail = 0;
                for (let i = 0; i < tasks.length; i++) {
                    const t = tasks[i];
                    const ov = _findBranchCardOverlay(_getTaskOverlaysArray(t), 'reels_prayer');
                    if (!ov) continue;
                    const spoken = buildSpokenPrayer(ov);
                    if (!spoken) continue;
                    if (statusEl) statusEl.textContent = `⏳ 正在批量配音 (${i + 1}/${tasks.length})...`;
                    try {
                        const res = await _callBackendApi('edge-tts/save-item', {
                            text: spoken,
                            voice,
                            rate: '-5%',
                            pitch: '+0Hz',
                            taskName: 'VideoKit_Prayer_AutoVoice',
                            fileName: `prayer_${String(i + 1).padStart(2, '0')}_${Date.now()}.mp3`,
                        });
                        await _assignGeneratedVoiceToTask(t, res, { hideDynamicSubtitles: true });
                        ok++;
                    } catch (_) {
                        fail++;
                    }
                }
                _refreshHostReelsUI();
                if (statusEl) statusEl.textContent = `✅ 批量祷告配音完成：成功 ${ok} 条${fail ? `，失败 ${fail} 条` : ''}`;
            });

            q('#rpc-tts-clear')?.addEventListener('click', () => {
                const tasks = _collectScopedTasks(this.linkedOverlayPanel, this._getScope());
                for (const t of tasks) _clearTaskVoice(t);
                _refreshHostReelsUI();
                if (statusEl) statusEl.textContent = `🔇 已清除 ${tasks.length} 条任务的人声配音`;
            });
        }

        refresh() {
            if (!this.container) return;
            this._isSyncing = true;
            try {
                const q = sel => this.container.querySelector(sel);
                this._syncMasterEnableUI(_isBranchChannelEnabled('reels_prayer'));
                const task = _getSelectedTask();
                const ov = task ? _findBranchCardOverlay(_getTaskOverlaysArray(task), 'reels_prayer') : null;
                const ref = ov || Object.values(BUILTIN_REELS_PRAYER_PRESETS)[0];

                if (q('#rpc-title-text')) q('#rpc-title-text').value = ref.title_text || '';
                if (q('#rpc-body-text')) q('#rpc-body-text').value = ref.body_text || '';
                if (q('#rpc-footer-text')) q('#rpc-footer-text').value = ref.footer_text || '';

                _populateFontSelect(q('#rpc-title-font'), ref.title_font_family || 'Montserrat');
                const tSize = Number(ref.title_fontsize) || 60;
                if (q('#rpc-title-size')) q('#rpc-title-size').value = tSize;
                if (q('#rpc-title-size-num')) q('#rpc-title-size-num').value = tSize;
                if (q('#rpc-title-color')) q('#rpc-title-color').value = ref.title_color || '#1E1B18';
                if (q('#rpc-title-bold')) q('#rpc-title-bold').checked = ref.title_bold !== false;
                if (q('#rpc-title-upper')) q('#rpc-title-upper').checked = Boolean(ref.title_uppercase);
                const tBgMode = ref.title_bg_enabled ? (ref.title_bg_mode || 'block') : 'none';
                if (q('#rpc-title-bg-mode')) q('#rpc-title-bg-mode').value = tBgMode;
                if (q('#rpc-title-bg-color')) q('#rpc-title-bg-color').value = ref.title_bg_color || '#FACC15';
                if (q('#rpc-title-bg-radius')) q('#rpc-title-bg-radius').value = Number(ref.title_bg_radius ?? 20);

                _populateFontSelect(q('#rpc-body-font'), ref.body_font_family || 'Merriweather');
                const bSize = Number(ref.body_fontsize) || 46;
                if (q('#rpc-body-size')) q('#rpc-body-size').value = bSize;
                if (q('#rpc-body-size-num')) q('#rpc-body-size-num').value = bSize;
                if (q('#rpc-body-color')) q('#rpc-body-color').value = ref.body_color || '#1F2937';
                if (q('#rpc-body-align')) q('#rpc-body-align').value = ref.body_align || 'center';
                if (q('#rpc-body-linesp')) q('#rpc-body-linesp').value = Number(ref.body_line_spacing ?? 16);
                if (q('#rpc-title-body-gap')) q('#rpc-title-body-gap').value = Number(ref.title_body_gap ?? 40);
                if (q('#rpc-body-bg-mode')) q('#rpc-body-bg-mode').value = (ref.body_bg_enabled && ref.body_bg_mode === 'inline-joined') ? 'inline-joined' : 'none';
                if (q('#rpc-body-bg-color')) q('#rpc-body-bg-color').value = ref.body_bg_color || '#EFECE6';
                if (q('#rpc-auto-shrink')) q('#rpc-auto-shrink').checked = ref.auto_fit !== false;

                const kw = _extractKeywordMeta(ref, '#B91C1C');
                if (q('#rpc-kw-enabled')) q('#rpc-kw-enabled').checked = ov ? kw.enabled : true;
                if (q('#rpc-kw-color')) q('#rpc-kw-color').value = kw.color || '#B91C1C';
                if (q('#rpc-kw-words')) q('#rpc-kw-words').value = kw.words;

                if (q('#rpc-card-enabled')) q('#rpc-card-enabled').checked = Boolean(ref.card_enabled);
                if (q('#rpc-card-color')) q('#rpc-card-color').value = ref.card_color || '#FFFFFF';
                if (q('#rpc-card-opacity')) q('#rpc-card-opacity').value = Number(ref.card_opacity ?? 94);
                if (q('#rpc-card-radius')) q('#rpc-card-radius').value = Number(ref.card_radius ?? 36);
                if (q('#rpc-card-blur')) q('#rpc-card-blur').checked = Boolean(ref.card_blur_enabled);
                if (q('#rpc-border-enabled')) q('#rpc-border-enabled').checked = Boolean(ref.card_border_enabled);
                if (q('#rpc-border-color')) q('#rpc-border-color').value = ref.card_border_color || '#F59E0B';
                if (q('#rpc-border-width')) q('#rpc-border-width').value = Number(ref.card_border_width ?? 4);
                if (q('#rpc-card-deco')) q('#rpc-card-deco').value = ref.ph_card_deco || 'none';

                const py = Number(ref.y ?? 260);
                if (q('#rpc-pos-y')) q('#rpc-pos-y').value = py;
                if (q('#rpc-pos-y-num')) q('#rpc-pos-y-num').value = py;
            } finally {
                this._isSyncing = false;
            }
        }
    }

    root.BUILTIN_XIAOHUA_PRESETS = BUILTIN_XIAOHUA_PRESETS;
    root.BUILTIN_REELS_PRAYER_PRESETS = BUILTIN_REELS_PRAYER_PRESETS;
    root.ReelsXiaohuaPanel = ReelsXiaohuaPanel;
    root.ReelsPrayerCardPanel = ReelsPrayerCardPanel;
    root.ReelsBranchPanels = {
        ensureTaskBranchOverlay,
        getTaskBranchOverlay,
        setBranchChannelEnabled: _setBranchChannelEnabled,
        isBranchChannelEnabled: _isBranchChannelEnabled,
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = {
            XIAOHUA_STORAGE_KEY,
            PRAYER_STORAGE_KEY,
            BUILTIN_XIAOHUA_PRESETS,
            BUILTIN_REELS_PRAYER_PRESETS,
            ReelsXiaohuaPanel,
            ReelsPrayerCardPanel,
            ensureTaskBranchOverlay,
            getTaskBranchOverlay,
            _buildKeywordRules,
            _getInheritedPurePrayerCardPresets,
            _applyTemplateStylePreservingText,
            _escHtml,
        };
    }
})(typeof window !== 'undefined' ? window : globalThis);
