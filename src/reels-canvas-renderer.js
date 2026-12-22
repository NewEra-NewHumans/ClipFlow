/**
 * reels-canvas-renderer.js — Canvas2D subtitle renderer
 * 
 * ✅ 完整移植自 AutoSub_v8 FrameRenderer.draw_subtitle()
 * QPainter → CanvasRenderingContext2D
 * 
 * 核心功能：
 * - 文字绘制 (带描边、阴影、背景框)
 * - 多行自动换行 (按像素宽度)
 * - 当前词高亮 (弹力色块)
 * - 多层扩展描边 (stroke_expand)
 * - 高级文本框 (advanced_textbox)
 * - 文本对齐 (left/center/right)
 * - 字母间距 (letter_spacing)
 * - 背景框模糊羽化 (box_blur)
 * - 渐变背景 (bg_gradient)
 * - 下划线效果
 * - Holy Glow 光晕
 * - Blur→Sharp 模糊到清晰
 * - 音频频谱可视化
 * - 16+种动画效果 (通过 reels-anim-engine.js)
 * - 打字机、逐字弹跳、节奏逐词等特效
 */

// Only the animation that is actually selected may reserve extra layout
// space. The style always carries defaults for every animation (including
// letter_jump_scale=1.5); taking their unconditional maximum made ordinary
// fade/static subtitles taller and left the surplus below the final line.
function _getAeTypographyEngine() {
    if (typeof globalThis !== 'undefined' && globalThis.ReelsAeTypography) return globalThis.ReelsAeTypography;
    if (typeof window !== 'undefined' && window.ReelsAeTypography) return window.ReelsAeTypography;
    if (typeof require === 'function') {
        try {
            return require('./reels-ae-typography.js');
        } catch (_) {}
    }
    return null;
}

function getSubtitleLayoutMaxScale(style) {
    const s = style || {};
    const type = s.anim_in_type || 'none';
    let value = 1;
    if (type === 'word_pop_random') value = Number(s.word_pop_random_max_scale ?? 1.34);
    else if (type === 'word_pop_random_pulse') value = Number(s.word_pop_random_pulse_max_scale ?? 1.38);
    else if (type === 'letter_jump') value = Number(s.letter_jump_scale ?? 1.5);
    else if (type === 'sticker_word_zoom' || type === 'ae_sticker_zoom') value = Math.max(1.36, Number(s.highlight_scale || 136) / 100);
    return Number.isFinite(value) ? Math.max(1, value) : 1;
}

function getTopBaselineGlyphBounds(metrics, fontSize, lineHeight) {
    const safeFontSize = Math.max(1, Number(fontSize) || 1);
    const safeLineHeight = Math.max(1, Number(lineHeight) || safeFontSize * 1.2);
    const actualAscent = Number(metrics?.actualBoundingBoxAscent);
    const actualDescent = Number(metrics?.actualBoundingBoxDescent);

    if (!Number.isFinite(actualAscent) || !Number.isFinite(actualDescent)) {
        return { top: 0, bottom: safeLineHeight, height: safeLineHeight };
    }

    // TextMetrics are relative to the currently selected textBaseline. These
    // subtitles use "top", so glyph top is -ascent and glyph bottom is
    // descent from the draw Y. Re-basing through fontBoundingBoxAscent shifts
    // accented capitals below the box and clips their diacritics.
    const top = Math.max(0, Math.min(safeLineHeight, -actualAscent));
    const bottom = Math.max(top, Math.min(safeLineHeight, actualDescent));
    return { top, bottom, height: Math.max(0, bottom - top) };
}

// Canvas calls the Photoshop-style "Linear Dodge" blend operation "lighter".
// Keep this normalization at the render boundary so preview canvases and the
// off-screen canvas used for MP4 export cannot interpret the UI value
// differently.
function getAmbientGlowCompositeOperation(style) {
    const requested = String(style?.ambient_glow_blend_mode || 'lighter').toLowerCase();
    const aliases = {
        'linear-dodge': 'lighter',
        'linear_dodge': 'lighter',
        'lineardodge': 'lighter',
    };
    const operation = aliases[requested] || requested;
    return ['lighter', 'screen', 'soft-light', 'overlay', 'source-over'].includes(operation)
        ? operation
        : 'lighter';
}

const _GRAPHEME_SEGMENTER = (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function')
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;

// Complex scripts whose OpenType contextual shaping / reordered vowel signs break if drawn 1 char at a time:
// RTL (Arabic/Hebrew/Syriac/Thaana) + Brahmic/Indic/Southeast-Asian (Devanagari..Myanmar, Thai, Lao, Tibetan, Khmer).
const _COMPLEX_SHAPING_SCRIPT_RE = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF\u0900-\u109F\u0E00-\u0FFF\u1780-\u17FF]/;

function requiresComplexScriptShaping(text) {
    return _COMPLEX_SHAPING_SCRIPT_RE.test(String(text || ''));
}

// Split by visible characters so emoji and combining accents/vowels stay intact.
function getWritingGraphemes(text) {
    const str = String(text ?? '');
    if (!str) return [];
    if (_GRAPHEME_SEGMENTER) {
        return Array.from(_GRAPHEME_SEGMENTER.segment(str), item => item.segment);
    }
    const matched = str.match(/\P{M}\p{M}*|\p{M}+/gu);
    return matched ? Array.from(matched) : Array.from(str);
}

// Safe units for independent per-character Canvas draw calls (keeps complex ligature words whole).
function getRenderableCharUnits(word) {
    const str = String(word ?? '');
    if (!str) return [];
    return requiresComplexScriptShaping(str) ? [str] : getWritingGraphemes(str);
}
function repairCollapsedWritingSegments(segments,totalDuration=0) {
    const first=segments.findIndex(seg=>String(seg.edited_text??seg.text??'').trim()&&!(Number(seg.end)>Number(seg.start)+.0001));
    if(first<0)return segments;
    // Only repair a collapsed trailing run; retain every valid earlier timestamp.
    if(segments.slice(first).some(seg=>Number(seg.end)>Number(seg.start)+.0001))return segments;
    const weight=text=>Math.max(1,getWritingGraphemes(String(text)).filter(ch=>!/^\s+$/.test(ch)).length);
    let index=first;
    const prior=segments.slice(0,first).filter(s=>Number(s.end)>Number(s.start));
    const typical=prior.reduce((n,s)=>n+Number(s.end)-Number(s.start),0)/Math.max(1,prior.length);
    if(first>0&&Number(segments[first-1].end)-Number(segments[first-1].start)<typical*.5)index--;
    const tail=segments.slice(index),start=Number(tail[0].start)||0;
    const units=tail.reduce((n,s)=>n+weight(s.edited_text??s.text??''),0);
    const good=segments.slice(0,index),seconds=good.reduce((n,s)=>n+Math.max(0,Number(s.end)-Number(s.start)),0),letters=good.reduce((n,s)=>n+weight(s.edited_text??s.text??''),0);
    const rate=letters?seconds/letters:.075;
    const end=Number(totalDuration)>start+.1?Number(totalDuration):start+Math.max(.1,units*rate);
    let cursor=start;
    return [...good,...tail.map((seg,i)=>{
        const begin=cursor;cursor=i===tail.length-1?end:cursor+(end-start)*weight(seg.edited_text??seg.text??'')/units;
        const words=seg.words?.map(word=>({...word}));
        if(words?.length){const count=words.reduce((n,w)=>n+weight(w.word??w.text??''),0);let t=begin;for(const word of words){word.start=t;t+=(cursor-begin)*weight(word.word??word.text??'')/count;word.end=t;}words[words.length-1].end=cursor;}
        return {...seg,start:begin,end:cursor,...(words?{words}:{}),_writingTimingEstimated:true};
    })];
}
function getSpeechWritingTokens(seg, text, syncSpeech) {
    const glyphs = getWritingGraphemes(text);
    const start = Number(seg.start) || 0;
    const duration = Math.max(.001, (Number(seg.end) || 0) - start);
    const tokens = glyphs.map((text, i) => ({ text, start: start + duration * i / glyphs.length, end: start + duration * (i + 1) / glyphs.length }));
    if (!syncSpeech || !Array.isArray(seg.words) || !seg.words.length) return tokens;
    const normalize = value => String(value || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}\p{M}]/gu, '');
    const words = seg.words.map(w => ({ text: normalize(w.word ?? w.text), start: Number(w.start), end: Number(w.end) })).filter(w => w.text);
    // Only reuse speech timestamps if they still describe the edited script.
    // An SRT or changed script falls back to sentence timing rather than stale words.
    if (!words.length || words.map(w => w.text).join('') !== glyphs.map(normalize).join('') ||
        words.some((w, i) => !Number.isFinite(w.start) || !Number.isFinite(w.end) || w.end < w.start || (i && w.start < words[i-1].end - .001))) return tokens;
    let gi = 0;
    for (const word of words) {
        const indices = [];let collected = '';
        while (gi < glyphs.length && collected.length < word.text.length) {
            const normalized = normalize(glyphs[gi]);
            if (normalized) { indices.push(gi); collected += normalized; }
            gi++;
        }
        if (collected !== word.text) return tokens;
        indices.forEach((index, i) => {
            tokens[index].start = word.start + (word.end - word.start) * i / indices.length;
            tokens[index].end = word.start + (word.end - word.start) * (i + 1) / indices.length;
        });
    }
    let previousEnd = words[0].start;
    for (const tok of tokens) {
        if (!normalize(tok.text)) { tok.start = previousEnd; tok.end = previousEnd; }
        else previousEnd = tok.end;
    }
    return tokens;
}

const HOLIDAY_ICON_CATALOG = [
    // ── 原有 41 款圣诞 / 红雀 / 飞羽核心图标（保持顺序与 ID 兼容） ──
    { id: 'jingle_bell', emoji: '🔔', label: '鎏金双铃结', category: '圣诞经典', accent: '#F59E0B' },
    { id: 'christmas_tree', emoji: '🎄', label: '金星圣诞树', category: '圣诞经典', accent: '#16A34A' },
    { id: 'holly_berry', emoji: '🍒', label: '冬青红果叶', category: '圣诞经典', accent: '#DC2626' },
    { id: 'candy_cane', emoji: '🍬', label: '红白拐杖糖', category: '圣诞经典', accent: '#EF4444' },
    { id: 'snowflake_wand', emoji: '❄️', label: '钻光大雪花', category: '圣诞经典', accent: '#38BDF8' },
    { id: 'xmas_wreath_gold', emoji: '🪩', label: '冬青门环花环', category: '圣诞经典', accent: '#15803D' },
    { id: 'xmas_gift_red_gold', emoji: '🎁', label: '红金圣诞礼盒', category: '圣诞经典', accent: '#DC2626' },
    { id: 'xmas_stocking_plush', emoji: '🧦', label: '壁炉毛绒袜', category: '圣诞经典', accent: '#B91C1C' },
    { id: 'xmas_ornament_red', emoji: '🔴', label: '琉璃红金彩球', category: '圣诞经典', accent: '#DC2626' },
    { id: 'xmas_ornament_pine', emoji: '🟢', label: '祖母绿金纹球', category: '圣诞经典', accent: '#059669' },
    { id: 'xmas_pinecone_frost', emoji: '🌰', label: '覆雪冬青松果', category: '圣诞经典', accent: '#78350F' },
    { id: 'xmas_poinsettia', emoji: '🌺', label: '圣诞一品红花', category: '圣诞经典', accent: '#DC2626' },
    { id: 'xmas_velvet_bow', emoji: '🎀', label: '红丝绒大结', category: '圣诞经典', accent: '#B91C1C' },
    { id: 'xmas_fairy_lights', emoji: '💡', label: '暖金圣诞彩灯', category: '圣诞经典', accent: '#FBBF24' },
    { id: 'xmas_nutcracker_soldier', emoji: '💂', label: '圣诞胡桃夹子', category: '圣诞经典', accent: '#DC2626' },
    { id: 'xmas_carousel_ornament', emoji: '🎠', label: '松枝双铃挂饰', category: '圣诞经典', accent: '#F59E0B' },
    { id: 'santa_feather', emoji: '🎅', label: '红丝绒圣诞帽', category: '萌物人物', accent: '#DC2626' },
    { id: 'xmas_reindeer_rudolph', emoji: '🦌', label: '红鼻驯鹿鲁道夫', category: '萌物人物', accent: '#92400E' },
    { id: 'rudolph_animated_leap', emoji: '🦌', label: '欢跳红鼻驯鹿', category: '萌物人物', accent: '#B45309' },
    { id: 'gentle_lamb_halo', emoji: '🐑', label: '圣光温柔小绵羊', category: '萌物人物', accent: '#FDE047' },
    { id: 'shepherd_lamb_heart', emoji: '🐑', label: '爱心祈祷小羊羔', category: '萌物人物', accent: '#F472B6' },
    { id: 'xmas_snowman_scarf', emoji: '⛄', label: '红围巾雪人', category: '萌物人物', accent: '#38BDF8' },
    { id: 'xmas_sleigh_gold', emoji: '🛷', label: '金饰圣诞雪橇', category: '萌物人物', accent: '#DC2626' },
    { id: 'xmas_mitten_knit', emoji: '🧤', label: '雪花针织手套', category: '萌物人物', accent: '#DC2626' },
    { id: 'xmas_robin_winter', emoji: '🐦', label: '红胸知更鸟', category: '萌物人物', accent: '#EA580C' },
    { id: 'xmas_bethlehem_star', emoji: '🌟', label: '伯利恒圣星', category: '圣夜信仰', accent: '#FDE047' },
    { id: 'xmas_advent_candle', emoji: '🕯️', label: '将临期平安烛', category: '圣夜信仰', accent: '#F59E0B' },
    { id: 'xmas_angel_trumpet', emoji: '👼', label: '报喜金翼天使', category: '圣夜信仰', accent: '#FACC15' },
    { id: 'xmas_nativity_manger', emoji: '⛪', label: '伯利恒马槽光', category: '圣夜信仰', accent: '#D97706' },
    { id: 'xmas_church_steeple', emoji: '🕍', label: '雪顶圣诞钟楼', category: '圣夜信仰', accent: '#F59E0B' },
    { id: 'xmas_carol_music', emoji: '🎼', label: '平安夜圣诗音符', category: '圣夜信仰', accent: '#F59E0B' },
    { id: 'xmas_peace_dove_holly', emoji: '🕊️', label: '冬青和平白鸽', category: '圣夜信仰', accent: '#22C55E' },
    { id: 'white_dove_flap_olive', emoji: '🕊️', label: '振翅衔枝白鸽', category: '圣夜信仰', accent: '#F8FAFC' },
    { id: 'white_dove_pray_heart', emoji: '🕊️', label: '祈祷圣光白鸽', category: '圣夜信仰', accent: '#FDE047' },
    { id: 'golden_cross_3d_spin', emoji: '✝️', label: '3D旋转纯金十字架', category: '圣夜信仰', accent: '#FFDB62' },
    { id: 'golden_cross_halo_rays', emoji: '✝️', label: '圣光万丈金十字', category: '圣夜信仰', accent: '#FACC15' },
    { id: 'golden_cross_dove_bloom', emoji: '🕊️', label: '白鸽金十字徽章', category: '圣夜信仰', accent: '#FDE047' },
    { id: 'cross_light', emoji: '✝️', label: '光芒十字架', category: '圣夜信仰', accent: '#FBBF24' },
    { id: 'dove', emoji: '🕊️', label: '圣洁和平白鸽', category: '圣夜信仰', accent: '#E2E8F0' },
    { id: 'crown', emoji: '👑', label: '璀璨金色皇冠', category: '圣夜信仰', accent: '#FBBF24' },
    { id: 'heart', emoji: '❤️', label: '立体发光红心', category: '圣夜信仰', accent: '#E11D48' },
    { id: 'music_note', emoji: '🎵', label: '律动金色音符', category: '圣夜信仰', accent: '#F59E0B' },
    // ── ✨ 3D 信仰金句逐句配图（支持开场吸睛 + 中间文案语义匹配 + 结尾号召） ──
    { id: 'faith_gold_starburst', emoji: '🌟', label: '璀璨八角金星', category: '圣夜信仰', accent: '#FDE047', spriteKey: 'sticker_faith_gold_starburst' },
    { id: 'faith_shooting_star', emoji: '🌠', label: '金光许愿流星', category: '圣夜信仰', accent: '#FACC15', spriteKey: 'sticker_faith_shooting_star' },
    { id: 'faith_heaven_gates', emoji: '⛩️', label: '圣光天堂金门', category: '圣夜信仰', accent: '#F59E0B', spriteKey: 'sticker_faith_heaven_gates' },
    { id: 'faith_glory_rays', emoji: '☀️', label: '云开日出圣光', category: '圣夜信仰', accent: '#FBBF24', spriteKey: 'sticker_faith_glory_rays' },
    { id: 'faith_praying_hands', emoji: '🙏', label: '3D虔诚祷告手', category: '圣夜信仰', accent: '#F59E0B', spriteKey: 'sticker_faith_praying_hands' },
    { id: 'faith_gold_gift', emoji: '🎁', label: '鎏金祝福礼盒', category: '圣夜信仰', accent: '#EAB308', spriteKey: 'sticker_faith_gold_gift' },
    { id: 'faith_hands_heart', emoji: '🫶', label: '掌心捧护圣心', category: '圣夜信仰', accent: '#E11D48', spriteKey: 'sticker_faith_hands_heart' },
    { id: 'faith_breaking_chain', emoji: '⛓️', label: '断裂破咒金链', category: '圣夜信仰', accent: '#D97706', spriteKey: 'sticker_faith_breaking_chain' },
    { id: 'faith_open_bible', emoji: '📖', label: '启示圣经金十字', category: '圣夜信仰', accent: '#FACC15', spriteKey: 'sticker_faith_open_bible' },
    { id: 'faith_heart_envelope', emoji: '💌', label: '红心福音信封', category: '圣夜信仰', accent: '#DC2626', spriteKey: 'sticker_faith_heart_envelope' },
    { id: 'faith_gold_megaphone', emoji: '📢', label: '鎏金宣讲号角', category: '圣夜信仰', accent: '#F59E0B', spriteKey: 'sticker_faith_gold_megaphone' },
    { id: 'xmas_gingerbread', emoji: '🍪', label: '糖霜姜饼人', category: '冬日美食', accent: '#B45309' },
    { id: 'xmas_snow_globe', emoji: '🔮', label: '雪景水晶球', category: '冬日美食', accent: '#38BDF8' },
    { id: 'xmas_hot_cocoa', emoji: '☕', label: '棉花糖热可可', category: '冬日美食', accent: '#991B1B' },
    { id: 'xmas_north_pole_sign', emoji: '🪧', label: '北极糖果路牌', category: '冬日美食', accent: '#DC2626' },
    { id: 'xmas_cookie_star', emoji: '⭐', label: '糖霜星形饼干', category: '冬日美食', accent: '#D97706' },
    { id: 'cardinal_feather', emoji: '🪶', label: '红雀红褐羽毛', category: '飞羽红雀', accent: '#B93827' },
    { id: 'northern_cardinal', emoji: '🐦', label: '红雀鸟松枝', category: '飞羽红雀', accent: '#DC2626' },
    { id: 'cardinal_smile', emoji: '😊', label: '微笑开心红雀鸟', category: '飞羽红雀', accent: '#EF4444' },
    { id: 'cardinal_pray', emoji: '🙏', label: '虔诚祈祷红雀鸟', category: '飞羽红雀', accent: '#DC2626' },
    { id: 'cardinal_cry', emoji: '😢', label: '感动哭泣红雀鸟', category: '飞羽红雀', accent: '#B91C1C' },
    { id: 'cardinal_sing', emoji: '🎶', label: '欢唱颂赞红雀鸟', category: '飞羽红雀', accent: '#EA580C' },
    { id: 'cardinal_quill_gold', emoji: '✒️', label: '红雀棕羽金笔', category: '飞羽红雀', accent: '#9A3412' },
    { id: 'amber_autumn_feather', emoji: '🍂', label: '焦糖琥珀金羽', category: '飞羽红雀', accent: '#D97706' },
    { id: 'crimson_rose_feather', emoji: '🥀', label: '绯红玫瑰金羽', category: '飞羽红雀', accent: '#E11D48' },
    { id: 'frost_crystal_feather', emoji: '❄️', label: '冰晶银蓝雪羽', category: '飞羽红雀', accent: '#38BDF8' },
    { id: 'peacock_plumage', emoji: '🦚', label: '翡翠孔雀翎羽', category: '飞羽红雀', accent: '#14B8A6' },
    { id: 'dove_white_feather', emoji: '🕊️', label: '圣洁鎏金白羽', category: '飞羽红雀', accent: '#E0F2FE' },
    // ── 新增：美加花卉 & 国旗 & 感恩火鸡 & 全部 T 字幕/滚动字幕手写笔尖互通图标 ──
    { id: 'us_waving_flag', emoji: '🇺🇸', label: '美国飘扬星条旗', category: '美加国旗', accent: '#DC2626' },
    { id: 'us_flag_heart', emoji: '🇺🇸', label: '星条旗爱心徽', category: '美加国旗', accent: '#1D4ED8' },
    { id: 'us_flag_shield', emoji: '🇺🇸', label: '星条旗荣耀盾徽', category: '美加国旗', accent: '#1E3A8A' },
    { id: 'canada_maple_flag', emoji: '🇨🇦', label: '加拿大飘扬枫叶旗', category: '美加国旗', accent: '#DC2626' },
    { id: 'us_canada_friendship_flags', emoji: '🏳️', label: '美加双旗飘扬结', category: '美加国旗', accent: '#B91C1C' },
    { id: 'purple_heart_medal', emoji: '🎖️', label: '紫心英勇勋章', category: '美加国旗', accent: '#7E22CE' },
    { id: 'bald_eagle_crest', emoji: '🦅', label: '白头海雕金章', category: '美加国旗', accent: '#D97706' },
    { id: 'military_dog_tag', emoji: '🏷️', label: '美军银色铭牌', category: '美加国旗', accent: '#94A3B8' },
    { id: 'us_patriotic_rose', emoji: '🌹', label: '美国三色玫瑰花束', category: '美加花卉', accent: '#E11D48' },
    { id: 'us_texas_bluebonnet', emoji: '🪻', label: '美国德州蓝帽花', category: '美加花卉', accent: '#2563EB' },
    { id: 'us_sunflower_liberty', emoji: '🌻', label: '美国自由向日葵', category: '美加花卉', accent: '#FACC15' },
    { id: 'us_dogwood_blossom', emoji: '🌸', label: '美国山茱萸圣花', category: '美加花卉', accent: '#FDE68A' },
    { id: 'rose', emoji: '🌹', label: '红玫瑰花', category: '美加花卉', accent: '#E11D48' },
    { id: 'sakura', emoji: '🌸', label: '浪漫樱花瓣', category: '美加花卉', accent: '#F472B6' },
    { id: 'veteran_poppy', emoji: '🌺', label: '纪念红罂粟花', category: '美加花卉', accent: '#DC2626' },
    { id: 'leaf', emoji: '🍃', label: '清新翠绿嫩叶', category: '美加花卉', accent: '#22C55E' },
    { id: 'butterfly', emoji: '🦋', label: '灵动金粉蝴蝶', category: '美加花卉', accent: '#60A5FA' },
    { id: 'canada_harvest_turkey', emoji: '🦃', label: '加拿大感恩火鸡', category: '感恩秋日', accent: '#B45309' },
    { id: 'roast_turkey_feast', emoji: '🍗', label: '感恩金色烤火鸡', category: '感恩秋日', accent: '#C2410C' },
    { id: 'maple_leaf', emoji: '🍁', label: '北美赤陶秋枫叶', category: '感恩秋日', accent: '#B85A3A' },
    { id: 'wheat_stalk', emoji: '🌾', label: '感恩丰收金麦穗', category: '感恩秋日', accent: '#DFB67E' },
    { id: 'acorn', emoji: '🌰', label: '森系简约橡果', category: '感恩秋日', accent: '#92400E' },
    { id: 'minimal_pumpkin', emoji: '🎃', label: '奶油赤陶南瓜', category: '感恩秋日', accent: '#C96D44' },
    { id: 'warm_mug', emoji: '☕', label: '暖秋手冲咖啡杯', category: '感恩秋日', accent: '#6B5344' },
    { id: 'olive_branch', emoji: '🌿', label: '静谧和平橄榄枝', category: '感恩秋日', accent: '#788972' },
    { id: 'pencil', emoji: '✏️', label: '经典木质铅笔', category: '书写笔尖', accent: '#FBBF24' },
    { id: 'quill', emoji: '🪶', label: '复古羽毛笔', category: '书写笔尖', accent: '#D4AF37' },
    { id: 'fountain_pen', emoji: '🖋️', label: '复古黑金钢笔', category: '书写笔尖', accent: '#F5C542' },
    { id: 'brush', emoji: '🖌️', label: '东方水墨毛笔', category: '书写笔尖', accent: '#C89D54' },
    { id: 'sparkle_wand', emoji: '✨', label: '星光魔法棒', category: '书写笔尖', accent: '#FDE047' },
    { id: 'candle_flame', emoji: '🕯️', label: '温暖摇曳烛火', category: '书写笔尖', accent: '#F97316' },
    { id: 'feather_gold', emoji: '🪽', label: '鎏金神圣金羽', category: '书写笔尖', accent: '#FDE047' },
    // ── ✨ 高清实拍 / 油画阳光去底贴纸（置顶 8 款国家地理实拍级真动态北美红雀 + 圣诞红帽信鸽 & 明亮日光照动物） ──
    { id: 'real_cardinal_flying', emoji: '🐦', label: '实拍展翅悬停红雀', category: '高清写实', alsoInCardinal: true, isRealCardinalIcon: true, accent: '#DC2626' },
    { id: 'real_cardinal_perch_pine', emoji: '🌲', label: '实拍雪松栖枝红雀', category: '高清写实', alsoInCardinal: true, isRealCardinalIcon: true, accent: '#DC2626' },
    { id: 'real_cardinal_singing_glow', emoji: '🎵', label: '实拍仰首欢唱红雀', category: '高清写实', alsoInCardinal: true, isRealCardinalIcon: true, accent: '#F59E0B' },
    { id: 'real_cardinal_angel_halo', emoji: '✨', label: '实拍圣光守护红雀', category: '高清写实', alsoInCardinal: true, isRealCardinalIcon: true, accent: '#FACC15' },
    { id: 'real_cardinal_olive_cross', emoji: '✝️', label: '实拍衔金十字红雀', category: '高清写实', alsoInCardinal: true, isRealCardinalIcon: true, accent: '#FBBF24' },
    { id: 'real_cardinal_couple_heart', emoji: '💑', label: '实拍雌雄双雀依偎', category: '高清写实', alsoInCardinal: true, isRealCardinalIcon: true, accent: '#FB7185' },
    { id: 'real_cardinal_snow_lantern', emoji: '🏮', label: '实拍暖灯雪夜红雀', category: '高清写实', alsoInCardinal: true, isRealCardinalIcon: true, accent: '#F97316' },
    { id: 'real_cardinal_landing_hover', emoji: '🪽', label: '实拍张尾减速降落', category: '高清写实', alsoInCardinal: true, isRealCardinalIcon: true, accent: '#EF4444' },
    { id: 'real_cardinal_santa_holly', emoji: '🎅', label: '实拍圣诞帽冬青飞雀', category: '高清写实', alsoInCardinal: true, isRealCardinalIcon: true, accent: '#DC2626', spriteKey: 'sticker_real_cardinal_santa_holly' },
    { id: 'xmas_mail_dove', emoji: '🕊️', label: '圣诞红帽信鸽', category: '高清写实', accent: '#DC2626', spriteKey: 'sticker_xmas_mail_dove' },
    { id: 'bright_oil_dove', emoji: '🕊️', label: '油画鎏金白鸽', category: '高清写实', accent: '#F59E0B', spriteKey: 'sticker_bright_oil_dove' },
    { id: 'bright_photo_dove', emoji: '🕊️', label: '写实圣光白鸽', category: '高清写实', accent: '#E2E8F0', spriteKey: 'sticker_bright_photo_dove' },
    { id: 'bright_oil_eagle', emoji: '🦅', label: '油画展翅雄鹰', category: '高清写实', accent: '#D97706', spriteKey: 'sticker_bright_oil_eagle' },
    { id: 'bright_oil_reindeer', emoji: '🦌', label: '油画暖冬驯鹿', category: '高清写实', accent: '#B45309', spriteKey: 'sticker_bright_oil_reindeer' },
    { id: 'bright_photo_lamb', emoji: '🐑', label: '写实阳光小羊', category: '高清写实', accent: '#FDE047', spriteKey: 'sticker_bright_photo_lamb' },
    { id: 'bright_oil_bunny', emoji: '🐇', label: '油画雪绒小兔', category: '高清写实', accent: '#F472B6', spriteKey: 'sticker_bright_oil_bunny' },
    // 2026 -> 2027 New Year's Eve Viral Suite (legacy flat-box items hidden from picker, kept for task compatibility)
    { id: 'nye_flip_clock_2027', emoji: '🕰️', label: '2026→2027 复古翻页钟', category: '跨年2027', accent: '#F59E0B', hiddenFromStickerPicker: true },
    { id: 'nye_liquid_chrome_2027', emoji: '⚡', label: '液态铬金 2026→2027', category: '跨年2027', accent: '#E2E8F0', hiddenFromStickerPicker: true },
    { id: 'nye_firework_skyburst', emoji: '🎆', label: '2027 午夜金焰烟花', category: '跨年2027', accent: '#FBBF24' },
    { id: 'nye_champagne_toast', emoji: '🥂', label: '香槟碰杯金气泡', category: '跨年2027', accent: '#FDE68A' },
    { id: 'nye_disco_ball_spin', emoji: '🪩', label: '午夜迪斯科闪球', category: '跨年2027', accent: '#CBD5E1' },
    { id: 'nye_midnight_clock_12', emoji: '🕛', label: '跨年十二点金怀表', category: '跨年2027', accent: '#D4AF37' },
    { id: 'nye_confetti_popper_2027', emoji: '🎉', label: '2027 礼花彩带炮筒', category: '跨年2027', accent: '#FB7185', hiddenFromStickerPicker: true },
    { id: 'nye_faith_2027_crown', emoji: '🕊️', label: '2027 主恩祈愿金冠', category: '跨年2027', accent: '#FCD34D' },
    { id: 'nye_slot_reels_2027', emoji: '🎰', label: '2027 老虎机滚轮', category: '跨年2027', accent: '#F59E0B', hiddenFromStickerPicker: true },
    { id: 'nye_calendar_flip_page', emoji: '📆', label: '撕页日历 DEC31→JAN1', category: '跨年2027', accent: '#EF4444', hiddenFromStickerPicker: true },
    { id: 'nye_cork_balloon_pop', emoji: '🍾', label: '软木塞爆破 2027气球', category: '跨年2027', accent: '#F472B6', hiddenFromStickerPicker: true },
    { id: 'nye_film_polaroid_2027', emoji: '🎞️', label: '胶片闪光显影 2027', category: '跨年2027', accent: '#FBBF24', hiddenFromStickerPicker: true },
];

const _BRIGHT_SPRITE_ICON_ASSETS = {
    xmas_mail_dove: [
        'sticker_xmas_mail_dove',
        'sticker_xmas_mail_dove_f1',
        'sticker_xmas_mail_dove_f2',
        'sticker_xmas_mail_dove_f3',
    ],
    bright_oil_dove: 'sticker_bright_oil_dove',
    bright_photo_dove: 'sticker_bright_photo_dove',
    bright_oil_eagle: 'sticker_bright_oil_eagle',
    bright_oil_reindeer: 'sticker_bright_oil_reindeer',
    bright_photo_lamb: 'sticker_bright_photo_lamb',
    bright_oil_bunny: 'sticker_bright_oil_bunny',
    faith_gold_starburst: 'sticker_faith_gold_starburst',
    faith_shooting_star: 'sticker_faith_shooting_star',
    faith_heaven_gates: 'sticker_faith_heaven_gates',
    faith_glory_rays: 'sticker_faith_glory_rays',
    faith_praying_hands: 'sticker_faith_praying_hands',
    faith_gold_gift: 'sticker_faith_gold_gift',
    faith_hands_heart: 'sticker_faith_hands_heart',
    faith_breaking_chain: 'sticker_faith_breaking_chain',
    faith_open_bible: 'sticker_faith_open_bible',
    faith_heart_envelope: 'sticker_faith_heart_envelope',
    faith_gold_megaphone: 'sticker_faith_gold_megaphone',
    real_cardinal_santa_holly: 'sticker_real_cardinal_santa_holly',
};
const _BRIGHT_SPRITE_FALLBACK_CACHE = Object.create(null);

const _FAITH_HOOK_ICON_POOL = [
    ['faith_gold_starburst'],
    ['faith_shooting_star'],
    ['faith_glory_rays'],
    ['golden_cross_halo_rays'],
    ['faith_open_bible'],
];

const _FAITH_BODY_FALLBACK_POOL = [
    ['faith_open_bible'],
    ['faith_glory_rays'],
    ['faith_hands_heart'],
    ['bright_photo_dove'],
    ['faith_gold_gift'],
    ['faith_praying_hands'],
];

function _hashFaithSeed(str) {
    let h = 2166136261 >>> 0;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
}

/**
 * Resolve structured per-sentence faith companion icon(s):
 * - Role 'hook' (opening): captivating hook icon or duo
 * - Role 'body' (middle): semantic scripture/blessing match (with optional duo pair)
 * - Role 'cta'  (closing): share / envelope / megaphone / amen praying call-to-action
 */
function matchSentenceFaithIcons(segmentText, segIdx = 0, totalSegs = 1, style = {}, segmentObj = null) {
    if (segmentObj && segmentObj.faith_icons) {
        const manual = Array.isArray(segmentObj.faith_icons) ? segmentObj.faith_icons : [segmentObj.faith_icons];
        const filtered = manual.filter((id) => id && HOLIDAY_ICON_SET.has(id));
        if (filtered.length > 0) return { role: 'custom', icons: filtered.slice(0, 2) };
    }
    const text = String(segmentText || segmentObj?.edited_text || segmentObj?.text || '').trim();
    const duoEnabled = style?.sentence_faith_icon_duo_enabled !== false;
    const hookMode = String(style?.sentence_faith_hook_mode || 'auto_random');
    const ctaMode = String(style?.sentence_faith_cta_mode || 'auto');
    const seedBase = Number(style?.random_spacing_seed) || 1;
    const idx = Math.max(0, Number(segIdx) || 0);
    const total = Math.max(1, Number(totalSegs) || 1);

    const hasCtaShare = /\b(pass|share|send|forward|message|letter)\b|传递|转发|分享|发送/i.test(text);
    const hasCtaProclaim = /\b(mind|person|someone|first\s+person|tell|follow|subscribe|proclaim|comment|below)\b|想起|第一个人|告诉|关注|留言|评论/i.test(text);
    const hasAmenPray = /\b(amen|pray|prayer|worship|kneel|interced)\b|阿门|祷告|祈祷|祈求|敬拜/i.test(text);
    const isStrongCtaText = hasCtaShare || hasCtaProclaim;

    // 1) Ending Call-To-Action stage (结尾号召)
    const isFinalCtaSlot = total >= 2 && idx >= total - 1;
    const isPenultimateCtaSlot = total >= 4 && idx === total - 2 && isStrongCtaText;
    const isLateCtaText = total >= 3 && idx >= Math.floor(total * 0.68) && isStrongCtaText;
    if (isFinalCtaSlot || isPenultimateCtaSlot || isLateCtaText) {
        if (ctaMode === 'praying_hands') return { role: 'cta', icons: ['faith_praying_hands'] };
        if (ctaMode === 'hands_heart') return { role: 'cta', icons: ['faith_hands_heart'] };
        if (ctaMode === 'megaphone') return { role: 'cta', icons: ['faith_gold_megaphone'] };
        if (ctaMode === 'envelope_megaphone') {
            return {
                role: 'cta',
                icons: [idx < total - 1 ? 'faith_heart_envelope' : 'faith_gold_megaphone'],
            };
        }
        // 'auto' CTA matching
        if (hasCtaShare && !/\b(mind|comes\s+to\s+your)\b/i.test(text)) {
            return { role: 'cta', icons: ['faith_heart_envelope'] };
        }
        if (hasCtaProclaim) {
            return { role: 'cta', icons: ['faith_gold_megaphone'] };
        }
        if (hasAmenPray) {
            return { role: 'cta', icons: ['faith_praying_hands'] };
        }
        if (total >= 4 && idx === total - 2) {
            return { role: 'cta', icons: ['faith_heart_envelope'] };
        }
        return { role: 'cta', icons: ['faith_gold_megaphone'] };
    }

    // 2) Opening Hook stage (开场吸睛)
    if (idx === 0) {
        if (hookMode === 'gold_starburst') return { role: 'hook', icons: ['faith_gold_starburst'] };
        if (hookMode === 'shooting_star') return { role: 'hook', icons: ['faith_shooting_star'] };
        if (hookMode === 'heaven_gates') return { role: 'hook', icons: duoEnabled ? ['faith_heaven_gates', 'faith_glory_rays'] : ['faith_heaven_gates'] };
        if (hookMode === 'glory_rays') return { role: 'hook', icons: ['faith_glory_rays'] };
        if (hookMode === 'open_bible') return { role: 'hook', icons: ['faith_open_bible'] };
        if (hookMode === 'cross_halo') return { role: 'hook', icons: ['golden_cross_halo_rays'] };
        if (hookMode === 'dove') return { role: 'hook', icons: ['bright_photo_dove'] };

        // auto_random: honor clear opening imagery if present, else pick variably per script + seed
        if (/\b(bible|scripture|psalm|verse)\b|圣经|经文/i.test(text)) {
            return { role: 'hook', icons: ['faith_open_bible'] };
        }
        if (/\b(gate|heaven|kingdom)\b|天堂|天门/i.test(text)) {
            return { role: 'hook', icons: duoEnabled ? ['faith_heaven_gates', 'faith_glory_rays'] : ['faith_heaven_gates'] };
        }
        const h = (_hashFaithSeed(text) + seedBase * 31) % _FAITH_HOOK_ICON_POOL.length;
        const chosen = _FAITH_HOOK_ICON_POOL[h] || ['faith_gold_starburst'];
        return { role: 'hook', icons: duoEnabled ? chosen : [chosen[0]] };
    }

    // 3) Middle Script Semantic Matching stage (中间文案匹配)
    const matchSemantic = (t) => {
        const hasGate = /\b(gate|gates|heaven|kingdom|paradise|doorway|open)\b|天堂|天门|天国|敞开/i.test(t);
        const hasPeaceDove = /\b(peace|dove|calm|stillness|spirit|grace|serenity)\b|平安|和平|白鸽|鸽子|圣灵/i.test(t);
        const hasProsperGift = /\b(prosper|prosperity|gift|blessing|blessings|abund|fortune|reward|seven\s+year)\b|兴盛|丰盛|礼物|祝福|恩典/i.test(t);
        const hasGoodNews = /\b(good\s+news|miracle|miracles|wonder|one\s+after|bright|shooting|star|night|tonight)\b|好消息|奇迹|神迹|今晚|今夜|接连/i.test(t);
        const hasCross = /\b(cross|crucifix|blood|calvary|resurrect)\b|十字架|宝血|复活/i.test(t);
        const hasLoveCleanse = /\b(cleanse|sin|sins|forgive|lord|jesus|christ|god|mercy|heart|love|save|father)\b|主|耶稣|基督|罪|洁净|赦免|怜悯|圣爱|心/i.test(t);
        const hasBreakCurse = /\b(break|curse|curses|chain|chains|bondage|shackle|free|deliver|enemy|victory)\b|打破|诅咒|锁链|捆绑|释放|得胜|仇敌/i.test(t);
        const hasSufferHeal = /\b(suffer|suffering|pain|heal|healing|tear|tears|sorrow|grief|remove|comfort|rest|burden|darkness)\b|苦难|痛苦|忧伤|医治|眼泪|安慰|重担|除去/i.test(t);
        const hasBible = /\b(bible|scripture|psalm|verse|word|truth|wisdom|read)\b|圣经|经文|诗篇|话语|真理|智慧/i.test(t);
        const hasGlory = /\b(glory|shine|crown|king|throne|angel|light|morning)\b|荣耀|光照|皇冠|君王|天使|晨光/i.test(t);

        if (hasGate) {
            return duoEnabled && /\b(open|heaven|glory|light)\b|敞开|天堂/i.test(t)
                ? ['faith_heaven_gates', 'faith_glory_rays']
                : ['faith_heaven_gates'];
        }
        if (hasPeaceDove && hasProsperGift) {
            return duoEnabled ? ['bright_photo_dove', 'faith_gold_gift'] : ['bright_photo_dove'];
        }
        if (hasAmenPray) return ['faith_praying_hands'];
        if (hasBreakCurse) return ['faith_breaking_chain'];
        if (hasSufferHeal) return ['faith_hands_heart'];
        if (hasCross) return ['golden_cross_halo_rays'];
        if (hasLoveCleanse) return ['faith_hands_heart'];
        if (hasGoodNews && hasProsperGift) {
            return duoEnabled ? ['faith_shooting_star', 'faith_gold_gift'] : ['faith_gold_gift'];
        }
        if (hasGoodNews) {
            return /\b(night|nights|star|comet)\b|夜|星/i.test(t)
                ? ['faith_shooting_star']
                : (duoEnabled ? ['faith_shooting_star', 'faith_gold_gift'] : ['faith_shooting_star']);
        }
        if (hasProsperGift) return ['faith_gold_gift'];
        if (hasPeaceDove) return ['bright_photo_dove'];
        if (hasBible) return ['faith_open_bible'];
        if (hasGlory) return ['faith_glory_rays'];
        return null;
    };

    const matched = matchSemantic(text);
    if (matched) return { role: 'body', icons: duoEnabled ? matched : [matched[0]] };

    // Non-repeating middle fallback based on clause seed & index
    const fallbackIdx = (idx + (_hashFaithSeed(text) % _FAITH_BODY_FALLBACK_POOL.length)) % _FAITH_BODY_FALLBACK_POOL.length;
    return { role: 'body', icons: _FAITH_BODY_FALLBACK_POOL[fallbackIdx] };
}
if (typeof window !== 'undefined') {
    window.matchSentenceFaithIcons = matchSentenceFaithIcons;
}

function _resolveBrightSpriteFrame(spec, t, opts = {}) {
    if (!Array.isArray(spec)) {
        return { img: _resolveBrightSpriteImage(spec), phase: 0, animated: false };
    }
    const frames = spec;
    const period = 0.44;
    const rawPhase = (((t % period) + period) % period) / period;
    const idx = Number.isInteger(opts.spriteFrame)
        ? Math.max(0, Math.min(frames.length - 1, opts.spriteFrame))
        : (Math.floor(rawPhase * frames.length) % frames.length);
    for (let i = 0; i < frames.length; i++) {
        _resolveBrightSpriteImage(frames[i]);
    }
    let img = _resolveBrightSpriteImage(frames[idx]);
    if (!img) {
        for (let i = 0; i < frames.length; i++) {
            const candidate = _resolveBrightSpriteImage(frames[i]);
            if (candidate) { img = candidate; break; }
        }
    }
    return { img, phase: rawPhase, animated: !Number.isInteger(opts.spriteFrame) };
}

let _brightSpriteReadyEmitTimer = null;
function _scheduleBrightSpriteAssetsReady() {
    if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function' || typeof CustomEvent !== 'function') return;
    if (_brightSpriteReadyEmitTimer) return;
    const emit = () => {
        _brightSpriteReadyEmitTimer = null;
        try { window.dispatchEvent(new CustomEvent('reels-intro-assets-ready')); } catch (_) {}
    };
    if (typeof setTimeout === 'function') _brightSpriteReadyEmitTimer = setTimeout(emit, 45);
    else emit();
}

function _resolveBrightSpriteImage(spriteKey) {
    if (!spriteKey) return null;
    if (typeof window !== 'undefined' && typeof window._getReelsIntroAssetImage === 'function') {
        const img = window._getReelsIntroAssetImage(spriteKey);
        if (img) return img;
    }
    const rawSrc = (typeof window !== 'undefined' && (
        (window.REELS_INTRO_ASSETS && window.REELS_INTRO_ASSETS[spriteKey])
        || (window.CANVA_XMAS_STATIC_STICKER_SVGS && window.CANVA_XMAS_STATIC_STICKER_SVGS[spriteKey])
    )) || (_CANVA_XMAS_MOD && _CANVA_XMAS_MOD.CANVA_XMAS_STATIC_STICKER_SVGS && _CANVA_XMAS_MOD.CANVA_XMAS_STATIC_STICKER_SVGS[spriteKey]) || '';
    if (rawSrc && typeof Image !== 'undefined') {
        const cached = _BRIGHT_SPRITE_FALLBACK_CACHE[spriteKey];
        if (cached) return (cached.complete && (cached.naturalWidth || cached.width) > 0) ? cached : null;
        const img = new Image();
        img.onload = _scheduleBrightSpriteAssetsReady;
        img.src = rawSrc;
        _BRIGHT_SPRITE_FALLBACK_CACHE[spriteKey] = img;
        return (img.complete && (img.naturalWidth || img.width) > 0) ? img : null;
    }
    return null;
}

const _NEON_DIGIT_STICKER_SPECS = [
    { id: 'neon_digit_1', emoji: '1️⃣', label: '霓虹数字 1', text: '1', glow: '#f59e0b', bulb: '#fef3c7' },
    { id: 'neon_digit_2', emoji: '2️⃣', label: '霓虹数字 2', text: '2', glow: '#38bdf8', bulb: '#e0f2fe' },
    { id: 'neon_digit_3', emoji: '3️⃣', label: '霓虹数字 3', text: '3', glow: '#f43f5e', bulb: '#ffe4e6' },
    { id: 'neon_digit_4', emoji: '4️⃣', label: '霓虹数字 4', text: '4', glow: '#22c55e', bulb: '#dcfce7' },
    { id: 'neon_digit_5', emoji: '5️⃣', label: '霓虹数字 5', text: '5', glow: '#a855f7', bulb: '#f3e8ff' },
    { id: 'neon_digit_6', emoji: '6️⃣', label: '霓虹数字 6', text: '6', glow: '#fb923c', bulb: '#ffedd5' },
    { id: 'neon_digit_7', emoji: '7️⃣', label: '霓虹数字 7', text: '7', glow: '#eab308', bulb: '#fef9c3' },
    { id: 'neon_digit_8', emoji: '8️⃣', label: '霓虹数字 8', text: '8', glow: '#ec4899', bulb: '#fce7f3' },
    { id: 'neon_digit_9', emoji: '9️⃣', label: '霓虹数字 9', text: '9', glow: '#06b6d4', bulb: '#cffafe' },
    { id: 'neon_digit_0', emoji: '0️⃣', label: '霓虹数字 0', text: '0', glow: '#facc15', bulb: '#fef9c3' },
    { id: 'neon_digit_321', emoji: '⏱️', label: '倒计时 3·2·1', text: '321', glow: '#f97316', bulb: '#ffedd5', countdown: true },
    { id: 'neon_digit_year_flip', emoji: '🎊', label: '跨年变数字 2026→2027', text: '2026→2027', from: '2026', to: '2027', glow: '#f59e0b', bulb: '#fff7d6', flip: true },
    // ── 🎄 12 款第一版跑马灯泡同款 · 多节日双色变色 + 烟花粒子霓虹字贴纸（支持换任意节日或自写） ──
    { id: 'neon_word_merry_christmas', emoji: '🎄', label: '圣诞跑马灯 · Merry Christmas', lead: 'Merry', tail: 'Christmas', glow: '#f59e0b', tailGlow: '#ef4444', bulb: '#fffbeb', category: '节日霓虹字' },
    { id: 'neon_word_happy_2027_flip', emoji: '🎊', label: '跨年翻牌灯 · Happy 2026→2027', lead: 'Happy', tail: '2026→2027', glow: '#f59e0b', tailGlow: '#facc15', bulb: '#fffbeb', category: '节日霓虹字' },
    { id: 'neon_word_merry_xmas', emoji: '🌲', label: '绿金圣诞灯 · Merry Xmas', lead: 'Merry', tail: 'Xmas', glow: '#fde68a', tailGlow: '#10b981', bulb: '#fffbeb', category: '节日霓虹字' },
    { id: 'neon_word_holy_night', emoji: '🌟', label: '平安夜霓虹 · Holy Night', lead: 'Holy', tail: 'Night', glow: '#38bdf8', tailGlow: '#facc15', bulb: '#f0f9ff', category: '节日霓虹字' },
    { id: 'neon_word_happy_new_year', emoji: '🎆', label: '新年快乐灯 · Happy New Year', lead: 'Happy', tail: 'New Year', glow: '#fbbf24', tailGlow: '#ec4899', bulb: '#fffbeb', category: '节日霓虹字' },
    { id: 'neon_word_xmas_eve_flip', emoji: '🎅', label: '圣诞夜翻牌 · Eve→Day', lead: 'Christmas', tail: 'Eve→Day', glow: '#f59e0b', tailGlow: '#ef4444', bulb: '#fffbeb', category: '节日霓虹字' },
    { id: 'neon_word_god_bless', emoji: '🙏', label: '日常祝福灯 · God Bless You', lead: 'God Bless', tail: 'You', glow: '#fde68a', tailGlow: '#fb7185', bulb: '#fffbeb', category: '节日霓虹字' },
    { id: 'neon_word_let_it_snow', emoji: '❄️', label: '冰雪圣诞灯 · Let It Snow', lead: 'Let It', tail: 'Snow', glow: '#fbbf24', tailGlow: '#22d3ee', bulb: '#f0f9ff', category: '节日霓虹字' },
    { id: 'neon_word_joy_world', emoji: '🕯️', label: '普世欢腾灯 · Joy to World', lead: 'Joy to the', tail: 'World', glow: '#fef3c7', tailGlow: '#f59e0b', bulb: '#fffbeb', category: '节日霓虹字' },
    { id: 'neon_word_give_thanks', emoji: '🦃', label: '感恩节霓虹 · Give Thanks', lead: 'Give', tail: 'Thanks', glow: '#fde68a', tailGlow: '#ea580c', bulb: '#fffbeb', category: '节日霓虹字' },
    { id: 'neon_word_peace_love', emoji: '🕊️', label: '恩典平安灯 · Grace & Peace', lead: 'Grace &', tail: 'Peace', glow: '#e0f2fe', tailGlow: '#fde047', bulb: '#fffbeb', category: '节日霓虹字' },
    { id: 'neon_word_cn_xmas', emoji: '🧧', label: '中文跑马灯 · 圣诞快乐', lead: '圣诞', tail: '快乐', glow: '#f59e0b', tailGlow: '#ef4444', bulb: '#fffbeb', category: '节日霓虹字' },
];
for (const spec of _NEON_DIGIT_STICKER_SPECS) {
    HOLIDAY_ICON_CATALOG.push({
        id: spec.id,
        emoji: spec.emoji,
        label: spec.label,
        category: spec.category || '霓虹数字',
        alsoInNye2027: Boolean(spec.category === '节日霓虹字' || spec.flip),
        isNeonWordIcon: Boolean(spec.lead || spec.tail),
        defaultLead: spec.lead || '',
        defaultTail: spec.tail || '',
        defaultGlow: spec.glow || '#f59e0b',
        defaultTailGlow: spec.tailGlow || '#ff2a5f',
        accent: spec.tailGlow || spec.glow,
    });
}
const _NEON_DIGIT_SPEC_MAP = Object.fromEntries(_NEON_DIGIT_STICKER_SPECS.map((s) => [s.id, s]));

// ── ✨ 36 款零底框高奢光影动态小图标（无人机编队 / 圣诞串灯 / 卡地亚流金 / 垂柳烟花 / 极光 / 水晶灯 / 高定排版） ──
const _LUXURY_LIGHT_STICKER_SPECS = [
    { id: 'lux_drone_swarm_2027', emoji: '🛸', label: '千架无人机光阵', subStyle: 'drone_swarm', c1: '#38BDF8', c2: '#FDE047', font: 'Montserrat' },
    { id: 'lux_drone_dove_2027', emoji: '🕊️', label: '无人机振翅白鸽', subStyle: 'drone_flapping_dove', c1: '#38BDF8', c2: '#FDE68A', font: 'Montserrat' },
    { id: 'lux_drone_crown_2027', emoji: '👑', label: '无人机3D皇冠', subStyle: 'drone_crown_meteor', c1: '#FBBF24', c2: '#7DD3FC', font: 'Cinzel' },
    { id: 'lux_drone_tree_2027', emoji: '🎄', label: '无人机螺旋圣诞树', subStyle: 'drone_spiral_tree', c1: '#34D399', c2: '#FDE047', font: 'Playfair Display' },
    { id: 'lux_drone_stairway_2027', emoji: '🌌', label: '无人机通天云梯', subStyle: 'drone_heaven_stairway', c1: '#FEF08A', c2: '#BAE6FD', font: 'Cinzel' },
    { id: 'lux_drone_star_2027', emoji: '🌟', label: '无人机伯利恒星', subStyle: 'drone_star_totem', c1: '#FBBF24', c2: '#E0F2FE', font: 'Cinzel' },
    { id: 'lux_fairy_lights', emoji: '💡', label: '圣诞暖金仙女灯', subStyle: 'xmas_fairy_bokeh', c1: '#F59E0B', c2: '#FFFBEB', font: 'Playfair Display' },
    { id: 'lux_aurora_lights', emoji: '❄️', label: '极光冰晶彩灯', subStyle: 'xmas_aurora_crystal', c1: '#67E8F9', c2: '#FEF08A', font: 'Playfair Display' },
    { id: 'lux_sparkler_script', emoji: '🎇', label: '仙女棒流金手写', subStyle: 'sparkler_pyro', c1: '#F59E0B', c2: '#FFFBEB', font: 'Playfair Display' },
    { id: 'lux_vogue_editorial', emoji: '🥂', label: 'Vogue高定眩光', subStyle: 'editorial_flare', c1: '#FDE68A', c2: '#38BDF8', font: 'Cinzel', overline: 'DEC 31 · JAN 01' },
    { id: 'lux_cartier_ribbon', emoji: '🎀', label: '卡地亚流金丝带', subStyle: 'cartier_gold_ribbon', c1: '#F59E0B', c2: '#FFFBEB', font: 'Playfair Display' },
    { id: 'lux_candle_bokeh', emoji: '🕯️', label: '平安夜烛火散景', subStyle: 'sanctuary_candle_bokeh', c1: '#FB923C', c2: '#FEF3C7', font: 'Playfair Display', overline: 'PEACE · LIGHT' },
    { id: 'lux_champagne_bubbles', emoji: '🍾', label: '香槟微距金气泡', subStyle: 'champagne_bubbles', c1: '#FDE68A', c2: '#FFFDF7', font: 'Playfair Display' },
    { id: 'lux_willow_pyro', emoji: '🎆', label: '迪士尼垂柳金烟花', subStyle: 'weeping_willow_pyro', c1: '#FBBF24', c2: '#FFFBEB', font: 'Cinzel' },
    { id: 'lux_eclipse_ring', emoji: '🌒', label: '日冕钻石环破晓', subStyle: 'eclipse_diamond_ring', c1: '#FDE68A', c2: '#38BDF8', font: 'Cinzel' },
    { id: 'lux_a24_kerning', emoji: '🎞️', label: 'A24电影呼吸字距', subStyle: 'a24_kinetic_kerning', c1: '#F8FAFC', c2: '#E2E8F0', font: 'Playfair Display', overline: 'A NEW CHAPTER' },
    { id: 'lux_cartier_24k', emoji: '✨', label: '卡地亚24K金细线', subStyle: 'cartier_24k_hairline', c1: '#F59E0B', c2: '#FEF08A', font: 'Cinzel' },
    { id: 'lux_nordic_aurora', emoji: '🌌', label: '北欧极光丝绸幕', subStyle: 'nordic_aurora_silk', c1: '#34D399', c2: '#A78BFA', font: 'Playfair Display' },
    { id: 'lux_constellation', emoji: '🌠', label: '宝格丽星图连线', subStyle: 'celestial_constellation', c1: '#FDE68A', c2: '#93C5FD', font: 'Cinzel' },
    { id: 'lux_tiffany_prism', emoji: '💎', label: '蒂芙尼钻光色散', subStyle: 'diamond_prism_dispersion', c1: '#E0F2FE', c2: '#67E8F9', font: 'Cinzel' },
    { id: 'lux_tyndall_godrays', emoji: '☀️', label: '圣殿丁达尔神光', subStyle: 'sanctuary_tyndall_rays', c1: '#FDE68A', c2: '#FFFBEB', font: 'Cinzel', overline: '✦ GRACE & LIGHT ✦' },
    { id: 'lux_rolex_astrolabe', emoji: '⌚', label: '劳力士午夜星盘', subStyle: 'rolex_astrolabe_strike', c1: '#F59E0B', c2: '#FDE68A', font: 'Cinzel' },
    { id: 'lux_liquid_mercury', emoji: '🌊', label: '液态铂金水银字', subStyle: 'liquid_platinum_mercury', c1: '#E2E8F0', c2: '#FDE68A', font: 'Montserrat' },
    { id: 'lux_macro_ice_fern', emoji: '❄️', label: '微距六角冰晶羽', subStyle: 'macro_ice_fern', c1: '#7DD3FC', c2: '#FDE68A', font: 'Playfair Display' },
    { id: 'lux_vienna_harp', emoji: '🎻', label: '维也纳鎏金竖琴', subStyle: 'vienna_golden_harp', c1: '#FBBF24', c2: '#FFFBEB', font: 'Playfair Display' },
    { id: 'lux_gilded_petals', emoji: '🌹', label: '金箔丝绒花瓣雨', subStyle: 'gilded_petal_breeze', c1: '#FDA4AF', c2: '#FDE68A', font: 'Playfair Display' },
    { id: 'lux_ysl_lightgate', emoji: '⚡', label: '圣罗兰刀锋光门', subStyle: 'ysl_razor_lightgate', c1: '#F8FAFC', c2: '#94A3B8', font: 'Montserrat', overline: 'EDITION · 2027' },
    { id: 'lux_rose_window', emoji: '🕍', label: '圣母院玫瑰花窗', subStyle: 'cathedral_rose_window', c1: '#F59E0B', c2: '#60A5FA', font: 'Cinzel' },
    { id: 'lux_interstellar_halo', emoji: '🪐', label: '星际穿越引力环', subStyle: 'interstellar_gargantua', c1: '#FDE68A', c2: '#FB923C', font: 'Cinzel' },
    { id: 'lux_swarovski_crystal', emoji: '💎', label: '施华洛世奇垂珠', subStyle: 'swarovski_chandelier', c1: '#E0F2FE', c2: '#FDE68A', font: 'Playfair Display' },
    { id: 'lux_chanel_embroidery', emoji: '🧵', label: '香奈儿金线刺绣', subStyle: 'chanel_gold_embroidery', c1: '#FBBF24', c2: '#FFFBEB', font: 'Playfair Display' },
    { id: 'lux_kintsugi_gold', emoji: '🏺', label: '金缮流金裂脉', subStyle: 'kintsugi_gold_veins', c1: '#F59E0B', c2: '#FEF08A', font: 'Cinzel' },
    { id: 'lux_hermes_veil', emoji: '🌬️', label: '爱马仕流金丝纱', subStyle: 'hermes_silk_veil', c1: '#FDE68A', c2: '#F8FAFC', font: 'Playfair Display' },
    { id: 'lux_sky_lanterns', emoji: '🏮', label: '漫天祈愿孔明灯', subStyle: 'tangled_sky_lanterns', c1: '#FB923C', c2: '#FEF3C7', font: 'Playfair Display' },
    { id: 'lux_leica_bokeh', emoji: '📸', label: '徕卡猫眼旋焦斑', subStyle: 'leica_swirl_bokeh', c1: '#FBBF24', c2: '#7DD3FC', font: 'Playfair Display' },
    { id: 'lux_symphonic_cymatics', emoji: '🎼', label: '柏林交响金涟漪', subStyle: 'symphonic_cymatics', c1: '#FDE047', c2: '#93C5FD', font: 'Cinzel' },
    // ── ✨ 8 款英文圣诞/新年花体手写与高奢光影祝福词贴纸（支持一键换任意节日或自写） ──
    { id: 'lux_en_gold_script_xmas', emoji: '✒️', label: '24K流金手写 · Merry Christmas', subStyle: 'gold_cursive_script', lead: 'Merry', tail: 'Christmas', c1: '#FDE047', c2: '#F43F5E', tailGlow: '#F43F5E', font: 'Dancing Script', category: '节日霓虹字' },
    { id: 'lux_en_sparkler_nye', emoji: '🎇', label: '仙女棒手写 · Happy New Year', subStyle: 'sparkler_cursive_script', lead: 'Happy', tail: 'New Year', c1: '#FEF08A', c2: '#FB923C', tailGlow: '#FB923C', font: 'Dancing Script', category: '节日霓虹字' },
    { id: 'lux_en_drone_nye', emoji: '🛸', label: '无人机英文 · Happy New Year', subStyle: 'drone_swarm', lead: 'Happy', tail: 'New Year', c1: '#38BDF8', c2: '#FDE047', tailGlow: '#FDE047', font: 'Montserrat', category: '节日霓虹字' },
    { id: 'lux_en_drone_dove_xmas', emoji: '🕊️', label: '白鸽化英文 · Merry Christmas', subStyle: 'drone_flapping_dove', lead: 'Merry', tail: 'Christmas', c1: '#7DD3FC', c2: '#F43F5E', tailGlow: '#F43F5E', font: 'Montserrat', category: '节日霓虹字' },
    { id: 'lux_en_fairy_xmas', emoji: '💡', label: '仙女串灯英文 · Merry Christmas', subStyle: 'xmas_fairy_bokeh', lead: 'Merry', tail: 'Christmas', c1: '#FDE68A', c2: '#10B981', tailGlow: '#10B981', font: 'Playfair Display', category: '节日霓虹字' },
    { id: 'lux_en_cartier_xmas', emoji: '🎀', label: '流金丝带英文 · Merry Christmas', subStyle: 'cartier_gold_ribbon', lead: 'Merry', tail: 'Christmas', c1: '#FEF3C7', c2: '#E11D48', tailGlow: '#E11D48', font: 'Playfair Display', category: '节日霓虹字' },
    { id: 'lux_en_willow_nye', emoji: '🎆', label: '垂柳烟花英文 · Happy New Year', subStyle: 'weeping_willow_pyro', lead: 'Happy', tail: 'New Year', c1: '#FFFBEB', c2: '#FBBF24', tailGlow: '#FBBF24', font: 'Cinzel', category: '节日霓虹字' },
    { id: 'lux_en_vogue_nye', emoji: '🥂', label: 'Vogue眩光英文 · HAPPY NEW YEAR', subStyle: 'editorial_flare', lead: 'HAPPY', tail: 'NEW YEAR', c1: '#F8FAFC', c2: '#FDE68A', tailGlow: '#FDE68A', font: 'Cinzel', category: '节日霓虹字' },
];
for (const spec of _LUXURY_LIGHT_STICKER_SPECS) {
    HOLIDAY_ICON_CATALOG.push({
        id: spec.id,
        emoji: spec.emoji,
        label: spec.label,
        category: spec.category || '高奢光影',
        alsoInLux: Boolean(spec.category === '节日霓虹字'),
        alsoInNye2027: true,
        isLuxuryLightIcon: true,
        isNeonWordIcon: Boolean(spec.lead || spec.tail),
        flip: !spec.lead && !spec.tail,
        defaultLead: spec.lead || '',
        defaultTail: spec.tail || '',
        defaultGlow: spec.c1 || '#f59e0b',
        defaultTailGlow: spec.tailGlow || spec.c2 || '#fde047',
        accent: spec.tailGlow || spec.c1,
    });
}
const _LUXURY_LIGHT_SPEC_MAP = Object.fromEntries(_LUXURY_LIGHT_STICKER_SPECS.map((s) => [s.id, s]));

// ── 🔄 16 款零底框「2026→2027 / 任意词蜕变翻转」爆款动态小图标（重锤爆裂 / 车站翻牌 / 流金沙漏 / 破冰重生 / 金蝶破茧 / 凤凰涅槃 / 海浪涤荡 / 吹烛许愿 / 数字雨解码 / 超导强磁 / 雷霆瞬切 / 水晶三棱柱 / 橡皮手写 / 气球升空 / 圣殿金门 / 碎钻折纸） ──
const _VIRAL_MORPH_STICKER_SPECS = [
    { id: 'morph_xmas_holly_mist', emoji: '🎄', label: '圣诞冬青红球2026→2027金雾', subStyle: 'xmas_holly_mist_gold', c1: '#FDE047', c2: '#EF233C', font: 'Playfair Display' },
    { id: 'morph_xmas_fairy_lights', emoji: '💡', label: '圣诞彩灯松枝2026→2027点亮', subStyle: 'xmas_fairy_lights_swap', c1: '#FACC15', c2: '#DC2626', font: 'Cinzel' },
    { id: 'morph_xmas_snowglobe_frost', emoji: '❄️', label: '圣诞冰雪晶体2026→2027融霜', subStyle: 'xmas_snowglobe_frost', c1: '#FDE68A', c2: '#E11D48', font: 'Playfair Display' },
    { id: 'morph_xmas_sleigh_bell', emoji: '🔔', label: '圣诞红缎金铃2026→2027震响', subStyle: 'xmas_sleigh_bell_ring', c1: '#FDE047', c2: '#DC2626', font: 'Cinzel' },
    { id: 'morph_xmas_candy_ribbon', emoji: '🍬', label: '圣诞拐杖糖丝带2026→2027解绑', subStyle: 'xmas_candy_ribbon_unwrap', c1: '#FEF08A', c2: '#E11D48', font: 'Playfair Display' },
    { id: 'morph_xmas_candle_advent', emoji: '🕯️', label: '圣诞圣夜烛光2026→2027熔铸', subStyle: 'xmas_candle_advent_glow', c1: '#FDE047', c2: '#B91C1C', font: 'Playfair Display' },
    { id: 'morph_smash_hammer', emoji: '🔨', label: '流星重锤砸碎6→迸金7', subStyle: 'smash_hammer_tail', c1: '#FDE047', c2: '#38BDF8', font: 'Cinzel' },
    { id: 'morph_split_flap', emoji: '🚂', label: '车站机械翻页牌连翻', subStyle: 'split_flap_solari', c1: '#FBBF24', c2: '#F8FAFC', font: 'Montserrat' },
    { id: 'morph_golden_sand', emoji: '⏳', label: '流金沙漏风化重聚', subStyle: 'golden_sand_wind', c1: '#FCD34D', c2: '#F59E0B', font: 'Cinzel' },
    { id: 'morph_ice_shatter', emoji: '🧊', label: '寒冰龟裂破冰显金字', subStyle: 'ice_shatter_rebirth', c1: '#7DD3FC', c2: '#FACC15', font: 'Cinzel' },
    { id: 'morph_butterfly_bloom', emoji: '🦋', label: '破茧化金蝶聚新字', subStyle: 'butterfly_chrysalis_bloom', c1: '#FDE68A', c2: '#F472B6', font: 'Playfair Display' },
    { id: 'morph_phoenix_rebirth', emoji: '🔥', label: '浴火凤凰双翼重生', subStyle: 'phoenix_wing_rebirth', c1: '#FB923C', c2: '#FEF08A', font: 'Cinzel' },
    { id: 'morph_golden_wave', emoji: '🌊', label: '星芒海浪冲刷显金字', subStyle: 'golden_wave_wash', c1: '#38BDF8', c2: '#FDE047', font: 'Playfair Display' },
    { id: 'morph_candle_wish', emoji: '🕯️', label: '吹熄旧岁烛烟化新岁', subStyle: 'candle_smoke_wish', c1: '#FDBA74', c2: '#FEF9C3', font: 'Playfair Display' },
    { id: 'morph_matrix_decode', emoji: '🧬', label: '流金数字雨逐位解码', subStyle: 'matrix_gold_decode', c1: '#FDE047', c2: '#2DD4BF', font: 'Montserrat' },
    { id: 'morph_magnetic_snap', emoji: '🧲', label: '超导微珠爆散强磁吸回', subStyle: 'magnetic_particle_snap', c1: '#E2E8F0', c2: '#FBBF24', font: 'Montserrat' },
    { id: 'morph_thunder_strike', emoji: '⚡', label: '紫金雷霆劈落爆闪瞬切', subStyle: 'thunderbolt_strike_morph', c1: '#C084FC', c2: '#FEF08A', font: 'Cinzel' },
    { id: 'morph_crystal_prism', emoji: '🪞', label: '3D水晶三棱柱旋转翻面', subStyle: 'crystal_prism_spin', c1: '#BAE6FD', c2: '#FDE68A', font: 'Cinzel' },
    { id: 'morph_eraser_write', emoji: '✏️', label: '橡皮擦旧字→金笔手写', subStyle: 'eraser_handwrite_fix', c1: '#F8FAFC', c2: '#FACC15', font: 'Playfair Display' },
    { id: 'morph_balloon_swap', emoji: '🎈', label: '旧岁气球飞走→新气球升', subStyle: 'helium_balloon_swap', c1: '#FCA5A5', c2: '#FDE047', font: 'Montserrat' },
    { id: 'morph_portal_doors', emoji: '🚪', label: '圣殿流金双门推门见光', subStyle: 'portal_golden_doors', c1: '#F59E0B', c2: '#FFFBEB', font: 'Cinzel' },
    { id: 'morph_origami_diamond', emoji: '💎', label: '碎钻几何折片旋展拼合', subStyle: 'origami_diamond_fold', c1: '#F9A8D4', c2: '#FDE68A', font: 'Cinzel' },
];
for (const spec of _VIRAL_MORPH_STICKER_SPECS) {
    HOLIDAY_ICON_CATALOG.push({
        id: spec.id,
        emoji: spec.emoji,
        label: spec.label,
        category: '爆款蜕变',
        alsoInLux: true,
        alsoInNye2027: true,
        isViralMorphIcon: true,
        isLuxuryLightIcon: true,
        flip: true,
        defaultFrom: '2026',
        defaultTo: '2027',
        defaultGlow: spec.c1 || '#FDE047',
        defaultTailGlow: spec.c2 || '#F59E0B',
        accent: spec.c1 || '#FDE047',
    });
}
const _VIRAL_MORPH_SPEC_MAP = Object.fromEntries(_VIRAL_MORPH_STICKER_SPECS.map((s) => [s.id, s]));

// ── 🚨 15 款零底框「灾难警示 · 启示录神圣异象」动态小图标（飓风 / 龙卷闪电 / 血月陨星 / 警报灯 / 雷达 / 天使吹号 / 天使审判 / 末日四骑士） ──
const _WARNING_APOCALYPSE_STICKER_SPECS = [
    { id: 'warn_hurricane_eye', emoji: '🌀', label: '超级飓风眼 · 雷暴云旋', accent: '#38bdf8' },
    { id: 'warn_tornado_lightning', emoji: '🌪️', label: '末日龙卷风 · 雷霆电弧', accent: '#facc15' },
    { id: 'warn_blood_moon_meteor', emoji: '☄️', label: '血月全食 · 天火陨星', accent: '#ef4444' },
    { id: 'warn_crimson_beacon', emoji: '🚨', label: '3D红光爆闪警报灯', accent: '#ef4444' },
    { id: 'warn_radar_hazard', emoji: '⚠️', label: '紧急雷达脉冲警报标', accent: '#f59e0b' },
    { id: 'warn_siren_horn_blast', emoji: '📢', label: '防空警报号角 · 震荡波', accent: '#ef4444' },
    { id: 'warn_angel_trumpet', emoji: '🎺', label: '炽天使振翅吹响金号', accent: '#fbbf24' },
    { id: 'warn_seven_trumpets_sky', emoji: '📯', label: '天裂神光 · 启示录七号', accent: '#fde047' },
    { id: 'warn_angel_flaming_sword', emoji: '⚔️', label: '审判天使 · 烈焰圣剑', accent: '#fb923c' },
    { id: 'warn_angel_scales_judgment', emoji: '⚖️', label: '神圣审判 · 圣翼天平', accent: '#fde047' },
    { id: 'warn_four_horsemen_charge', emoji: '🐎', label: '末日四骑士 · 血月齐驰', accent: '#ef4444' },
    { id: 'warn_horseman_white_bow', emoji: '👑', label: '第一印 · 白马冠冕神弓', accent: '#fde047' },
    { id: 'warn_horseman_red_war', emoji: '🔥', label: '第二印 · 红马烈焰巨剑', accent: '#ef4444' },
    { id: 'warn_horseman_black_famine', emoji: '⚖️', label: '第三印 · 黑马暗夜天平', accent: '#c084fc' },
    { id: 'warn_horseman_pale_death', emoji: '💀', label: '第四印 · 灰马死神巨镰', accent: '#5eead4' },
];
for (const spec of _WARNING_APOCALYPSE_STICKER_SPECS) {
    HOLIDAY_ICON_CATALOG.push({
        id: spec.id,
        emoji: spec.emoji,
        label: spec.label,
        category: '灾难启示',
        isWarningApocalypseIcon: true,
        defaultGlow: spec.accent,
        accent: spec.accent,
    });
}
const _WARNING_APOCALYPSE_SPEC_MAP = Object.fromEntries(_WARNING_APOCALYPSE_STICKER_SPECS.map((s) => [s.id, s]));

// ── 🎄 2026圣诞新潮 · 手账邮票/火漆/北欧麦秆/热饮/音乐/微缩木屋小图标 (10款 · 贴纸+光标全互通) ──
const _XMAS_2026_TREND_ICONS = [
    { id: 'xmas_vinyl_carol', emoji: '💿', label: '圣诞红绿黑胶颂歌', category: '圣诞经典', accent: '#DC2626' },
    { id: 'xmas_wax_seal_holly', emoji: '💮', label: '圣诞火漆圣印徽', category: '圣夜信仰', accent: '#991B1B' },
    { id: 'xmas_nordic_straw_star', emoji: '✨', label: '北欧麦秆八芒星', category: '圣夜信仰', accent: '#EAB308' },
    { id: 'xmas_vintage_post_stamp', emoji: '📮', label: '北极圣诞航空邮票', category: '圣诞经典', accent: '#B91C1C' },
    { id: 'xmas_cinnamon_orange', emoji: '🍊', label: '肉桂干橙片花环', category: '冬日美食', accent: '#EA580C' },
    { id: 'xmas_champagne_cranberry', emoji: '🥂', label: '蔓越莓微醺香槟杯', category: '冬日美食', accent: '#E11D48' },
    { id: 'xmas_starlight_lantern', emoji: '🏮', label: '黄铜星光平安提灯', category: '圣夜信仰', accent: '#F59E0B' },
    { id: 'xmas_sugar_plum_bow', emoji: '🎀', label: '香槟丝绒芭蕾结', category: '圣诞经典', accent: '#FB7185' },
    { id: 'xmas_snowy_cabin', emoji: '🏔️', label: '雪顶暖灯小木屋', category: '萌物人物', accent: '#F97316' },
    { id: 'xmas_nutcracker_drum', emoji: '🥁', label: '胡桃夹子金红军鼓', category: '圣诞经典', accent: '#B91C1C' },
    { id: 'santa_hat', emoji: '🎅', label: '绒边圣诞帽游标', category: '萌物人物', accent: '#E11D48' },
    // ── ⛵ 圣诞船 / 🐑 圣诞羊 / 🍬 圣诞糖 / 🎅 圣诞帽 全新 8 款动态爆贴图标（贴纸+笔尖+逐行跟随+开场四模块互通） ──
    { id: 'xmas_grace_sailboat', emoji: '⛵', label: '圣夜彩灯恩典帆船', category: '圣夜信仰', accent: '#FACC15' },
    { id: 'xmas_noah_peace_ark', emoji: '🚢', label: '诺亚圣诞和平灯船', category: '圣夜信仰', accent: '#38BDF8' },
    { id: 'xmas_santa_bell_lamb', emoji: '🐑', label: '圣诞红帽金铃小绵羊', category: '萌物人物', accent: '#EF4444' },
    { id: 'xmas_bethlehem_scarf_lamb', emoji: '🐑', label: '伯利恒围巾牧羊小羔羊', category: '圣夜信仰', accent: '#FDE047' },
    { id: 'xmas_swirl_lollipop', emoji: '🍭', label: '圣诞红绿漩涡棒棒糖', category: '冬日美食', accent: '#EC4899' },
    { id: 'xmas_double_candy_heart', emoji: '🍬', label: '冬青蝴蝶结双拐杖糖', category: '圣诞经典', accent: '#DC2626' },
    { id: 'xmas_pom_bell_santa_hat', emoji: '🎅', label: '金铃摇摆毛球大圣诞帽', category: '圣诞经典', accent: '#DC2626' },
    { id: 'xmas_candy_surprise_sack', emoji: '🎁', label: '圣诞帽惊喜糖果礼袋', category: '圣诞经典', accent: '#F59E0B' },
    // ── 🇺🇸🇨🇦 北美圣诞家庭与信仰爆款吸收包 (6款：教堂彩窗星灯 / 圣婴马槽 / 三博士金宝盒 / 极地蒸汽小火车 / 天堂火漆来信 / 鹿角金毛犬) ──
    { id: 'xmas_na_cathedral_star_lantern', emoji: '🌟', label: '北美教堂彩窗伯利恒星灯', category: '圣夜信仰', accent: '#FACC15' },
    { id: 'xmas_na_nativity_holy_manger', emoji: '👶', label: '伯利恒圣婴圣光马槽', category: '圣夜信仰', accent: '#FDE047' },
    { id: 'xmas_na_magi_gold_chest', emoji: '👑', label: '东方三博士黄金圣礼宝盒', category: '圣夜信仰', accent: '#EAB308' },
    { id: 'xmas_na_polar_express_train', emoji: '🚂', label: '北美极地圣诞蒸汽小火车', category: '圣诞经典', accent: '#DC2626' },
    { id: 'xmas_na_heaven_wax_letter', emoji: '💌', label: '天堂火漆金十字圣诞来信', category: '圣夜信仰', accent: '#B91C1C' },
    { id: 'xmas_na_golden_retriever_pup', emoji: '🐶', label: '圣诞鹿角金铃小金毛犬', category: '萌物人物', accent: '#F59E0B' },
    // ── 🇺🇸🇨🇦 北美老钱格纹与国民级怀旧爆款第二波 (10款：复古红皮卡拉树 / 糖霜姜饼屋 / 雪夜暖光街灯 / 加拿大围巾驼鹿 / 格纹泰迪熊 / 牛奶曲奇盘 / 长飘带丝绒蝴蝶结 / 皮带黄铜马铃 / 冬青翻开圣经 / 旋转圣诞八音盒) ──
    { id: 'xmas_red_truck_pine_tree', emoji: '🛻', label: '美式复古红皮卡载圣诞树', category: '圣诞经典', accent: '#DC2626' },
    { id: 'xmas_gingerbread_candy_house', emoji: '🏠', label: '厚糖霜彩糖圣诞姜饼屋', category: '圣诞经典', accent: '#D97706' },
    { id: 'xmas_victorian_snow_streetlamp', emoji: '🏮', label: '雪夜花环铸铁暖光街灯', category: '圣夜信仰', accent: '#FBBF24' },
    { id: 'xmas_canadian_scarf_moose', emoji: '🫎', label: '加拿大红白围巾呆萌驼鹿', category: '萌物人物', accent: '#B91C1C' },
    { id: 'xmas_tartan_sweater_bear', emoji: '🧸', label: '格纹毛衣圣诞帽泰迪小熊', category: '萌物人物', accent: '#991B1B' },
    { id: 'xmas_milk_cookies_plate', emoji: '🍪', label: '平安夜热牛奶与曲奇盘', category: '圣诞经典', accent: '#F59E0B' },
    { id: 'xmas_oversized_cascading_bow', emoji: '🎀', label: '酒红丝绒长飘带大蝴蝶结', category: '圣诞经典', accent: '#881337' },
    { id: 'xmas_leather_brass_bells', emoji: '🔔', label: '复古棕皮带三联黄铜马铃', category: '圣诞经典', accent: '#EAB308' },
    { id: 'xmas_holly_open_bible', emoji: '📖', label: '冬青红丝带翻开金光圣经', category: '圣夜信仰', accent: '#FACC15' },
    { id: 'xmas_spinning_music_box', emoji: '🎶', label: '发条旋转圣诞树水晶八音盒', category: '圣诞经典', accent: '#38BDF8' },
];
for (const xItem of _XMAS_2026_TREND_ICONS) {
    HOLIDAY_ICON_CATALOG.push(xItem);
}

// ── 🐱 萌宠标题卡 · 云朵耳朵标题牌 + 大眼萌猫可改标题大图标 (FB 968796438953559同款 · 可翻版多个) ──
const _PET_TITLE_CARD_SPECS = [
    {
        id: 'pet_cloud_cat_tuxedo',
        mode: 'cloud',
        emoji: '🐱',
        label: '奶牛猫·云朵标题卡 (可改字)',
        category: '萌宠标题卡',
        defaultText: 'OREO|TIME',
        accent: '#38BDF8',
        furMain: '#1E293B',
        furPatch: '#FFFFFF',
        earInner: '#FDA4AF',
        eyeColor: '#22C55E',
        hasSantaHat: false,
    },
    {
        id: 'pet_cloud_cat_orange',
        mode: 'cloud',
        emoji: '🐈',
        label: '橘猫·云朵标题卡 (可改字)',
        category: '萌宠标题卡',
        defaultText: 'COZY|MEOW',
        accent: '#F59E0B',
        furMain: '#EA580C',
        furPatch: '#FFFBEB',
        earInner: '#FDBA74',
        eyeColor: '#16A34A',
        hasSantaHat: false,
    },
    {
        id: 'pet_cloud_cat_calico',
        mode: 'cloud',
        emoji: '🐾',
        label: '三花甜心·云朵标题卡 (可改字)',
        category: '萌宠标题卡',
        defaultText: 'PURR|BLESSED',
        accent: '#EC4899',
        furMain: '#FFFDF7',
        furPatch: '#EA580C',
        earInner: '#F9A8D4',
        eyeColor: '#D97706',
        hasSantaHat: false,
    },
    {
        id: 'pet_cloud_cat_santa',
        mode: 'cloud',
        emoji: '🎅',
        label: '圣诞帽萌猫·云朵标题卡 (可改字)',
        category: '萌宠标题卡',
        defaultText: 'MERRY|MEOWMAS',
        accent: '#EF4444',
        furMain: '#334155',
        furPatch: '#FFFFFF',
        earInner: '#FDA4AF',
        eyeColor: '#0EA5E9',
        hasSantaHat: true,
    },
    {
        id: 'pet_badge_tuxedo_kitty',
        mode: 'badge',
        emoji: '🐱',
        label: 'Oreo奶牛猫大头像+标题 (可翻版)',
        category: '萌宠标题卡',
        defaultText: 'OREO|KITTY',
        accent: '#38BDF8',
        furMain: '#18181B',
        furPatch: '#FFFFFF',
        earInner: '#FDA4AF',
        eyeColor: '#22C55E',
        hasSantaHat: false,
    },
    {
        id: 'pet_badge_ginger_kitty',
        mode: 'badge',
        emoji: '🧡',
        label: '胖橘奶猫大头像+标题 (可翻版)',
        category: '萌宠标题卡',
        defaultText: 'GINGER|BABY',
        accent: '#FB923C',
        furMain: '#EA580C',
        furPatch: '#FFF7ED',
        earInner: '#FDBA74',
        eyeColor: '#D97706',
        hasSantaHat: false,
    },
    {
        id: 'pet_badge_ragdoll_kitty',
        mode: 'badge',
        emoji: '🌸',
        label: '布偶蓝眼猫大头像+标题 (可翻版)',
        category: '萌宠标题卡',
        defaultText: 'MOCHI|LOVE',
        accent: '#A855F7',
        furMain: '#F8FAFC',
        furPatch: '#64748B',
        earInner: '#FBCFE8',
        eyeColor: '#0EA5E9',
        hasSantaHat: false,
    },
    {
        id: 'pet_badge_santa_kitten',
        mode: 'badge',
        emoji: '🎄',
        label: '圣诞帽小奶猫大头像+标题 (可翻版)',
        category: '萌宠标题卡',
        defaultText: 'SANTA|PAWS',
        accent: '#DC2626',
        furMain: '#FFFDF7',
        furPatch: '#C2410C',
        earInner: '#FDA4AF',
        eyeColor: '#0284C7',
        hasSantaHat: true,
    },
];
for (const pItem of _PET_TITLE_CARD_SPECS) {
    HOLIDAY_ICON_CATALOG.push({
        id: pItem.id,
        emoji: pItem.emoji,
        label: pItem.label,
        category: pItem.category,
        isPetTitleCard: true,
        petMode: pItem.mode,
        defaultText: pItem.defaultText,
        defaultGlow: pItem.accent,
        accent: pItem.accent,
    });
}
const _PET_TITLE_CARD_SPEC_MAP = Object.fromEntries(_PET_TITLE_CARD_SPECS.map((s) => [s.id, s]));

// ── 🎁 FB 1731465578313598 同款四角圣诞小图标 · 漫画圣诞帽 / 鎏金剪影挂饰 / 等轴绿礼盒 / 卷曲线串灯 ──
const _XMAS_FB_PERIMETER_STICKER_SPECS = [
    { id: 'xmas_comic_santa_hat', emoji: '🎅', label: '黑边左倾漫画圣诞帽 (FB同款)', category: '圣诞经典', accent: '#DC2626' },
    { id: 'xmas_gold_hanging_silhouettes', emoji: '🌟', label: '鎏金悬垂剪影挂饰串 (树+盒+星+球)', category: '圣诞经典', accent: '#EAB308' },
    { id: 'xmas_isometric_gift_box', emoji: '🎁', label: '松绿红结等轴圣诞礼盒 (可对称翻版)', category: '圣诞经典', accent: '#265B33' },
    { id: 'xmas_curly_fairy_lights', emoji: '💡', label: '手绘卷曲线彩色串灯 (底部横幅)', category: '圣诞经典', accent: '#FACC15' },
];
for (const xfItem of _XMAS_FB_PERIMETER_STICKER_SPECS) {
    HOLIDAY_ICON_CATALOG.push({
        id: xfItem.id,
        emoji: xfItem.emoji,
        label: xfItem.label,
        category: xfItem.category,
        isXmasPerimeterIcon: true,
        defaultGlow: xfItem.accent,
        accent: xfItem.accent,
    });
}
const _XMAS_FB_PERIMETER_SPEC_MAP = Object.fromEntries(_XMAS_FB_PERIMETER_STICKER_SPECS.map((s) => [s.id, s]));

// ── 🇵🇭 菲律宾爆款宗教圣像与倒数贴纸库 (常规reels表格 1:1 复刻 · 支持发光色自由改色) ──
const _PHILIPPINE_SACRED_STICKER_SPECS = [
    { id: 'ph_cross_red_candle', emoji: '🕯️', label: '燃烧十字红蜡烛 (PH-04)', category: '菲律宾圣像', accent: '#DC2626' },
    { id: 'ph_praying_rosary_amen', emoji: '🙏', label: '合十念珠闪金AMEN (PH-04)', category: '菲律宾圣像', accent: '#FACC15' },
    { id: 'ph_dove_gift_box', emoji: '🕊️', label: '白鸽叼红结绿礼盒 (PH-02)', category: '菲律宾圣像', accent: '#16A34A' },
    { id: 'ph_neon_kneel_lime', emoji: '🧎', label: '黄绿霓虹线条跪祷人 (PH-07)', category: '菲律宾圣像', accent: '#A3E635' },
    { id: 'ph_chalk_prostrate_white', emoji: '🤍', label: '粉白线条俯伏跪祷人 (PH-08)', category: '菲律宾圣像', accent: '#F8FAFC' },
    { id: 'ph_neon_prostrate_magenta', emoji: '💜', label: '紫粉霓虹俯伏祈祷女 (PH-09)', category: '菲律宾圣像', accent: '#E879F9' },
    { id: 'ph_beach_blue_kneel_boy', emoji: '🌊', label: '宝蓝紫线条跪祷少年 (PH-21)', category: '菲律宾圣像', accent: '#3B82F6' },
    { id: 'ph_floral_pink_num_4', emoji: '🌸', label: '粉花立体倒数数字 4 (PH-01)', category: '菲律宾圣像', accent: '#F472B6' },
    { id: 'ph_emerald_weave_num_3', emoji: '🌿', label: '翠绿金丝倒数数字 3 (PH-03)', category: '菲律宾圣像', accent: '#10B981' },
];
for (const phItem of _PHILIPPINE_SACRED_STICKER_SPECS) {
    HOLIDAY_ICON_CATALOG.push({
        id: phItem.id,
        emoji: phItem.emoji,
        label: phItem.label,
        category: phItem.category,
        isPhilippineSacredIcon: true,
        defaultGlow: phItem.accent,
        accent: phItem.accent,
    });
}
const _PHILIPPINE_SACRED_SPEC_MAP = Object.fromEntries(_PHILIPPINE_SACRED_STICKER_SPECS.map((s) => [s.id, s]));

// ── 🎁 100 款 Canva 爆款圣诞静态贴纸 / 圣诞元素小图标 / 圣诞迷你边框（离线高清矢量 · 默认静止不动）──
const _CANVA_XMAS_MOD = (typeof window !== 'undefined' && Array.isArray(window.CANVA_XMAS_STATIC_STICKERS))
    ? {
        CANVA_XMAS_STATIC_STICKERS: window.CANVA_XMAS_STATIC_STICKERS,
        CANVA_XMAS_STATIC_STICKER_SVGS: window.CANVA_XMAS_STATIC_STICKER_SVGS || {},
    }
    : ((typeof module !== 'undefined' && typeof require === 'function')
        ? (() => { try { return require('./reels-xmas-canva-stickers.js'); } catch (_) { return null; } })()
        : null);
if (_CANVA_XMAS_MOD && Array.isArray(_CANVA_XMAS_MOD.CANVA_XMAS_STATIC_STICKERS)) {
    for (const cItem of _CANVA_XMAS_MOD.CANVA_XMAS_STATIC_STICKERS) {
        if (!cItem || !cItem.id) continue;
        HOLIDAY_ICON_CATALOG.push({
            id: cItem.id,
            emoji: cItem.emoji || '🎄',
            label: cItem.label || cItem.id,
            category: cItem.category || '圣诞静态贴纸',
            subGroup: cItem.subGroup || '3D立体贴纸',
            accent: cItem.accent || '#DC2626',
            spriteKey: cItem.spriteKey || `canva_xmas_svg_${cItem.id}`,
            isStaticCanvaXmas: true,
            defaultStatic: true,
            isCanvaMiniFrame: Boolean(cItem.isCanvaMiniFrame),
        });
        _BRIGHT_SPRITE_ICON_ASSETS[cItem.id] = cItem.spriteKey || `canva_xmas_svg_${cItem.id}`;
    }
}

const HOLIDAY_ICON_SET = new Set(HOLIDAY_ICON_CATALOG.map((item) => item.id));
const HOLIDAY_ICON_MAP = Object.fromEntries(HOLIDAY_ICON_CATALOG.map((item) => [item.id, item]));

const BUILTIN_WRITING_TIP_KINDS = new Set([
    ...HOLIDAY_ICON_CATALOG.map((item) => item.id),
    'crimson_laser_wand',
]);

// ── 🐰🦌 创意互动变化小动画扩展（2026→2027 换数字 / 小鹿撞圣诞树亮灯等）──
const _STORY_STICKER_SPEC_MAP = {};
let _STORY_DRAW_FN = null;
function _registerStoryStickerExtension(mod) {
    if (!mod || !Array.isArray(mod.STORY_ANIM_STICKER_SPECS)) return false;
    if (typeof mod.drawStoryAnimatedSticker === 'function') {
        _STORY_DRAW_FN = mod.drawStoryAnimatedSticker;
    }
    for (const sItem of mod.STORY_ANIM_STICKER_SPECS) {
        if (!sItem || !sItem.id) continue;
        const entry = {
            id: sItem.id,
            emoji: sItem.emoji || '✨',
            label: sItem.label || sItem.id,
            category: sItem.category || '创意动画',
            subGroup: sItem.subGroup || '创意互动变化动画',
            accent: sItem.accent || '#FACC15',
            from: sItem.from || '',
            to: sItem.to || '',
            supportsFromTo: Boolean(sItem.supportsFromTo),
            alsoInNye2027: Boolean(sItem.alsoInNye2027),
            alsoInXmas: Boolean(sItem.alsoInXmas),
            keywords: sItem.keywords || '',
            isStoryAnimIcon: true,
        };
        if (!HOLIDAY_ICON_SET.has(entry.id)) {
            HOLIDAY_ICON_CATALOG.push(entry);
            HOLIDAY_ICON_SET.add(entry.id);
        } else {
            const idx = HOLIDAY_ICON_CATALOG.findIndex((it) => it && it.id === entry.id);
            if (idx >= 0) HOLIDAY_ICON_CATALOG[idx] = entry;
        }
        HOLIDAY_ICON_MAP[entry.id] = entry;
        BUILTIN_WRITING_TIP_KINDS.add(entry.id);
        _STORY_STICKER_SPEC_MAP[entry.id] = entry;
    }
    return true;
}
const _STORY_INIT_MOD = (typeof window !== 'undefined' && Array.isArray(window.STORY_ANIM_STICKERS))
    ? {
        STORY_ANIM_STICKER_SPECS: window.STORY_ANIM_STICKERS,
        drawStoryAnimatedSticker: window.drawStoryAnimatedSticker,
    }
    : ((typeof window === 'undefined' && typeof module !== 'undefined' && typeof require === 'function')
        ? (() => { try { return require('./reels-story-stickers.js'); } catch (_) { return null; } })()
        : null);
if (_STORY_INIT_MOD) {
    _registerStoryStickerExtension(_STORY_INIT_MOD);
}

// ── 🎄 20 款 3D 粘土白边圣诞动态贴纸扩展 ──
const _CLAY_STICKER_SPEC_MAP = {};
let _CLAY_DRAW_FN = null;
function _registerXmasClayStickerExtension(mod) {
    if (!mod || !Array.isArray(mod.XMAS_CLAY_ANIM_STICKER_SPECS)) return false;
    if (typeof mod.drawXmasClayAnimatedSticker === 'function') {
        _CLAY_DRAW_FN = mod.drawXmasClayAnimatedSticker;
    }
    for (const cItem of mod.XMAS_CLAY_ANIM_STICKER_SPECS) {
        if (!cItem || !cItem.id) continue;
        const entry = {
            id: cItem.id,
            emoji: cItem.emoji || '🎄',
            label: cItem.label || cItem.id,
            category: cItem.category || '圣诞3D粘土动图',
            subGroup: cItem.subGroup || '3D立体粘土动效',
            accent: cItem.accent || '#FACC15',
            animKind: cItem.animKind || '',
            alsoInXmas: cItem.alsoInXmas !== false,
            alsoInFaith: Boolean(cItem.alsoInFaith),
            alsoInCardinal: Boolean(cItem.alsoInCardinal),
            keywords: cItem.keywords || '',
            isXmasClayAnimIcon: true,
        };
        if (!HOLIDAY_ICON_SET.has(entry.id)) {
            HOLIDAY_ICON_CATALOG.push(entry);
            HOLIDAY_ICON_SET.add(entry.id);
        } else {
            const idx = HOLIDAY_ICON_CATALOG.findIndex((it) => it && it.id === entry.id);
            if (idx >= 0) HOLIDAY_ICON_CATALOG[idx] = entry;
        }
        HOLIDAY_ICON_MAP[entry.id] = entry;
        BUILTIN_WRITING_TIP_KINDS.add(entry.id);
        _CLAY_STICKER_SPEC_MAP[entry.id] = entry;
    }
    return true;
}
const _CLAY_INIT_MOD = (typeof window !== 'undefined' && Array.isArray(window.XMAS_CLAY_ANIM_STICKERS))
    ? {
        XMAS_CLAY_ANIM_STICKER_SPECS: window.XMAS_CLAY_ANIM_STICKERS,
        drawXmasClayAnimatedSticker: window.drawXmasClayAnimatedSticker,
    }
    : ((typeof window === 'undefined' && typeof module !== 'undefined' && typeof require === 'function')
        ? (() => { try { return require('./reels-xmas-clay-stickers.js'); } catch (_) { return null; } })()
        : null);
if (_CLAY_INIT_MOD) {
    _registerXmasClayStickerExtension(_CLAY_INIT_MOD);
}
function isImageOrVectorWritingTip(kind) {
    return kind === 'image' || BUILTIN_WRITING_TIP_KINDS.has(kind);
}
function _holidayLinGrad(ctx, x0, y0, x1, y1, stops, fallback) {
    try {
        if (typeof ctx.createLinearGradient === 'function') {
            const g = ctx.createLinearGradient(x0, y0, x1, y1);
            if (g && typeof g.addColorStop === 'function') {
                for (const [offset, color] of stops) g.addColorStop(offset, color);
                return g;
            }
        }
    } catch (_) {}
    return fallback;
}
function _holidayRadGrad(ctx, x0, y0, r0, x1, y1, r1, stops, fallback) {
    try {
        if (typeof ctx.createRadialGradient === 'function') {
            const g = ctx.createRadialGradient(x0, y0, r0, x1, y1, r1);
            if (g && typeof g.addColorStop === 'function') {
                for (const [offset, color] of stops) g.addColorStop(offset, color);
                return g;
            }
        }
    } catch (_) {}
    return fallback;
}
function _holidayPineSprig(ctx, cx, cy, angleRad, len = 0.24) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angleRad);
    ctx.strokeStyle = '#0f3d23';
    ctx.lineWidth = 0.024;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -len);
    ctx.stroke();
    const steps = 6;
    for (let i = 1; i <= steps; i++) {
        const y = -(len * i) / steps;
        const w = (0.095 - i * 0.008);
        ctx.strokeStyle = i % 2 === 0 ? '#15803d' : '#166534';
        ctx.lineWidth = 0.017;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(-w, y - 0.036);
        ctx.moveTo(0, y);
        ctx.lineTo(w, y - 0.036);
        ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(236, 253, 245, 0.72)';
    ctx.lineWidth = 0.011;
    ctx.beginPath();
    ctx.moveTo(-0.045, -len * 0.75);
    ctx.lineTo(0.038, -len * 0.92);
    ctx.stroke();
    ctx.restore();
}
function _holidayGlossyBerry(ctx, x, y, r = 0.045) {
    ctx.fillStyle = _holidayRadGrad(ctx, x - r * 0.3, y - r * 0.35, r * 0.1, x, y, r, [
        [0, '#fca5a5'], [0.35, '#dc2626'], [1, '#7f1d1d'],
    ], '#dc2626');
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.arc(x - r * 0.32, y - r * 0.32, r * 0.28, 0, Math.PI * 2);
    ctx.fill();
}
function _holidayVelvetBow(ctx, cx, cy, scale = 1.0) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.fillStyle = _holidayLinGrad(ctx, -0.18, 0, 0.18, 0.24, [
        [0, '#b91c1c'], [0.5, '#dc2626'], [1, '#7f1d1d'],
    ], '#b91c1c');
    // Hanging ribbon tails
    ctx.beginPath();
    ctx.moveTo(-0.03, 0.02);
    ctx.quadraticCurveTo(-0.14, 0.12, -0.22, 0.24);
    ctx.lineTo(-0.14, 0.26);
    ctx.quadraticCurveTo(-0.07, 0.15, -0.01, 0.05);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0.03, 0.02);
    ctx.quadraticCurveTo(0.14, 0.12, 0.22, 0.24);
    ctx.lineTo(0.14, 0.26);
    ctx.quadraticCurveTo(0.07, 0.15, 0.01, 0.05);
    ctx.closePath();
    ctx.fill();
    // Side velvet loops with gold piping
    for (const dir of [-1, 1]) {
        ctx.fillStyle = _holidayLinGrad(ctx, 0, -0.14, dir * 0.28, 0.08, [
            [0, '#ef4444'], [0.55, '#b91c1c'], [1, '#7f1d1d'],
        ], '#b91c1c');
        ctx.strokeStyle = '#7f1d1d';
        ctx.lineWidth = 0.014;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(dir * 0.12, -0.19, dir * 0.31, -0.13, dir * 0.26, 0.04);
        ctx.bezierCurveTo(dir * 0.21, 0.13, dir * 0.08, 0.07, 0, 0.02);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Inner velvet fold shadow
        ctx.strokeStyle = 'rgba(254, 202, 202, 0.45)';
        ctx.lineWidth = 0.01;
        ctx.beginPath();
        ctx.moveTo(dir * 0.05, -0.02);
        ctx.quadraticCurveTo(dir * 0.17, -0.07, dir * 0.21, 0.01);
        ctx.stroke();
    }
    // Center velvet knot
    ctx.fillStyle = _holidayRadGrad(ctx, -0.015, -0.02, 0.01, 0, 0, 0.06, [
        [0, '#fca5a5'], [0.45, '#dc2626'], [1, '#7f1d1d'],
    ], '#dc2626');
    ctx.beginPath();
    ctx.ellipse(0, 0, 0.055, 0.048, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
}
function _holidayGoldBellBody(ctx, cx, cy, scale = 1.0, rotRad = 0) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rotRad);
    ctx.scale(scale, scale);
    // Clapper pearl under bell
    ctx.fillStyle = _holidayRadGrad(ctx, -0.01, 0.20, 0.01, 0, 0.22, 0.055, [
        [0, '#fef9c3'], [0.4, '#d97706'], [1, '#78350f'],
    ], '#b45309');
    ctx.beginPath();
    ctx.arc(0, 0.21, 0.05, 0, Math.PI * 2);
    ctx.fill();
    // Bell cavity rim underside
    ctx.fillStyle = '#78350f';
    ctx.beginPath();
    ctx.ellipse(0, 0.175, 0.21, 0.048, 0, 0, Math.PI * 2);
    ctx.fill();
    // Metallic brushed-gold bell dome
    ctx.fillStyle = _holidayLinGrad(ctx, -0.22, -0.18, 0.22, 0.18, [
        [0, '#92400e'], [0.22, '#f59e0b'], [0.42, '#fef9c3'], [0.65, '#facc15'], [0.85, '#d97706'], [1, '#78350f'],
    ], '#f59e0b');
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 0.016;
    ctx.beginPath();
    ctx.moveTo(-0.11, -0.14);
    ctx.bezierCurveTo(-0.13, 0.02, -0.18, 0.11, -0.22, 0.165);
    ctx.quadraticCurveTo(0, 0.225, 0.22, 0.165);
    ctx.bezierCurveTo(0.18, 0.11, 0.13, 0.02, 0.11, -0.14);
    ctx.arc(0, -0.14, 0.11, 0, Math.PI, true);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Specular metallic highlight ridge
    ctx.strokeStyle = 'rgba(255, 253, 240, 0.78)';
    ctx.lineWidth = 0.024;
    ctx.beginPath();
    ctx.moveTo(-0.045, -0.17);
    ctx.quadraticCurveTo(-0.065, 0.02, -0.11, 0.14);
    ctx.stroke();
    // Rim highlight ring
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 0.012;
    ctx.beginPath();
    ctx.moveTo(-0.19, 0.15);
    ctx.quadraticCurveTo(0, 0.20, 0.19, 0.15);
    ctx.stroke();
    ctx.restore();
}
function _holidayStarPolygon(ctx, cx, cy, points, outerR, innerR, rot = -Math.PI / 2) {
    ctx.beginPath();
    for (let i = 0; i < points * 2; i++) {
        const rad = rot + (i * Math.PI) / points;
        const r = i % 2 === 0 ? outerR : innerR;
        const px = cx + Math.cos(rad) * r;
        const py = cy + Math.sin(rad) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
    }
    ctx.closePath();
}
function _holidayHollyLeaf(ctx, cx, cy, angle, scale = 1.0, dark = false) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.scale(scale, scale);
    ctx.fillStyle = _holidayLinGrad(ctx, -0.1, 0, 0.1, -0.26, [
        [0, dark ? '#14532d' : '#166534'],
        [0.55, dark ? '#15803d' : '#16a34a'],
        [1, dark ? '#22c55e' : '#4ade80'],
    ], '#15803d');
    ctx.strokeStyle = '#052e16';
    ctx.lineWidth = 0.015;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-0.12, -0.05, -0.08, -0.11);
    ctx.quadraticCurveTo(-0.13, -0.16, -0.06, -0.20);
    ctx.quadraticCurveTo(-0.08, -0.26, 0, -0.30);
    ctx.quadraticCurveTo(0.08, -0.26, 0.06, -0.20);
    ctx.quadraticCurveTo(0.13, -0.16, 0.08, -0.11);
    ctx.quadraticCurveTo(0.12, -0.05, 0, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(187, 247, 208, 0.65)';
    ctx.lineWidth = 0.012;
    ctx.beginPath();
    ctx.moveTo(0, -0.02);
    ctx.lineTo(0, -0.25);
    ctx.stroke();
    ctx.restore();
}

const _REAL_CARDINAL_ICON_IDS = new Set([
    'real_cardinal_flying',
    'real_cardinal_perch_pine',
    'real_cardinal_singing_glow',
    'real_cardinal_angel_halo',
    'real_cardinal_olive_cross',
    'real_cardinal_couple_heart',
    'real_cardinal_snow_lantern',
    'real_cardinal_landing_hover',
    'real_cardinal_santa_holly',
]);

const _REAL_CARDINAL_PIVOTS = {
    sticker_real_cardinal_fly_up:   { anchorX: 0.208, anchorY: 0.519, bodyScale: 0.90 },
    sticker_real_cardinal_fly_mid:  { anchorX: 0.396, anchorY: 0.438, bodyScale: 1.06 },
    sticker_real_cardinal_fly_down: { anchorX: 0.257, anchorY: 0.294, bodyScale: 0.88 },
};

function _drawFlappingRealCardinalUnit(ctx, ox, oy, unitScale, t, fps, circleFallback) {
    const cycleKeys = [
        'sticker_real_cardinal_fly_up',
        'sticker_real_cardinal_fly_mid',
        'sticker_real_cardinal_fly_down',
        'sticker_real_cardinal_fly_mid',
    ];
    for (let i = 0; i < cycleKeys.length; i++) _resolveBrightSpriteImage(cycleKeys[i]);
    const rawPos = Math.max(0, t * (fps || 8.8));
    const idx0 = Math.floor(rawPos) % 4;
    const idx1 = (idx0 + 1) % 4;
    const frac = rawPos - Math.floor(rawPos);
    const liftY = Math.sin(rawPos * Math.PI * 0.5) * 0.028;

    let drewAny = false;
    const drawPose = (key, alpha) => {
        const im = _resolveBrightSpriteImage(key);
        if (!im || typeof ctx.drawImage !== 'function' || alpha <= 0.01) return;
        const iw = Number(im.naturalWidth || im.width || 480);
        const ih = Number(im.naturalHeight || im.height || 480);
        const meta = _REAL_CARDINAL_PIVOTS[key] || { anchorX: 0.35, anchorY: 0.45, bodyScale: 1 };
        const w = unitScale * meta.bodyScale;
        const h = w * (ih / Math.max(1, iw));
        ctx.save();
        ctx.globalAlpha = (ctx.globalAlpha ?? 1) * alpha;
        ctx.drawImage(im, -w * meta.anchorX, -h * meta.anchorY, w, h);
        ctx.restore();
        drewAny = true;
    };

    ctx.save();
    ctx.translate(ox, oy + liftY);
    if (frac > 0.72) {
        const blend = (frac - 0.72) / 0.28;
        drawPose(cycleKeys[idx0], 1 - blend * 0.45);
        drawPose(cycleKeys[idx1], blend * 0.85);
    } else {
        drawPose(cycleKeys[idx0], 1);
    }
    if (!drewAny && typeof circleFallback === 'function') {
        circleFallback(0, 0, 0.26, '#DC2626', '#FEF08A', 0.02);
        circleFallback(-0.08, -0.06, 0.05, '#111827');
    }
    ctx.restore();
}

function _drawTumblingRealFeatherUnit(ctx, fx, fy, fSize, rotRad, flipPhase, alpha) {
    const im = _resolveBrightSpriteImage('sticker_real_cardinal_feather');
    if (!im || typeof ctx.drawImage !== 'function' || alpha <= 0.01) return;
    const iw = Number(im.naturalWidth || im.width || 320);
    const ih = Number(im.naturalHeight || im.height || 314);
    const fh = fSize * (ih / Math.max(1, iw));
    ctx.save();
    ctx.globalAlpha = (ctx.globalAlpha ?? 1) * alpha;
    ctx.translate(fx, fy);
    ctx.rotate(rotRad);
    const cosFlip = Math.cos(flipPhase);
    ctx.scale(Math.max(0.24, Math.abs(cosFlip)) * (cosFlip < 0 ? -1 : 1), 1);
    ctx.drawImage(im, -fSize * 0.5, -fh * 0.5, fSize, fh);
    ctx.restore();
}

function _drawPhotorealCardinalSticker(ctx, kind, t, opts, circle) {
    const isThumb = Boolean(opts && opts.thumbnail);
    switch (kind) {
        case 'real_cardinal_flying': {
            const glow = _holidayRadGrad(ctx, 0, 0, 0.03, 0, 0, 0.48, [
                [0, 'rgba(254, 240, 138, 0.34)'],
                [0.6, 'rgba(239, 68, 68, 0.12)'],
                [1, 'rgba(239, 68, 68, 0)'],
            ], 'rgba(254, 240, 138, 0.18)');
            circle(0, 0, 0.48, glow);
            _drawFlappingRealCardinalUnit(ctx, -0.06, 0.02, 0.86, isThumb ? 0.12 : t, 8.8, circle);
            if (!isThumb) {
                for (let i = 0; i < 5; i++) {
                    const a = t * 2.2 + i * 1.25;
                    circle(Math.cos(a) * 0.35, Math.sin(a * 1.3) * 0.23 + 0.08, 0.017, i % 2 === 0 ? 'rgba(254,240,138,0.88)' : 'rgba(255,255,255,0.88)');
                }
            }
            break;
        }
        case 'real_cardinal_perch_pine': {
            const im = _resolveBrightSpriteImage('sticker_real_cardinal_perch_pine');
            if (im && typeof ctx.drawImage === 'function') {
                const iw = Number(im.naturalWidth || im.width || 416);
                const ih = Number(im.naturalHeight || im.height || 480);
                const fit = 0.94 / Math.max(iw, ih, 1);
                const dw = iw * fit, dh = ih * fit;
                const breath = isThumb ? 1 : (1 + Math.sin(t * 3.4) * 0.022);
                const sway = isThumb ? 0 : (Math.sin(t * 1.9) * 0.032);
                ctx.save();
                ctx.rotate(sway);
                ctx.scale(1, breath);
                ctx.drawImage(im, -dw * 0.5, -dh * 0.5, dw, dh);
                ctx.restore();
            } else {
                circle(0, 0, 0.30, '#DC2626', '#16A34A', 0.03);
            }
            if (!isThumb) {
                for (let i = 0; i < 6; i++) {
                    const sx = Math.sin(i * 4.1 + t * 1.2) * 0.36;
                    const sy = ((t * 0.28 + i * 0.17) % 1 - 0.5) * 0.82;
                    circle(sx, sy, 0.018, 'rgba(255,255,255,0.88)');
                }
            }
            break;
        }
        case 'real_cardinal_singing_glow': {
            const im = _resolveBrightSpriteImage('sticker_real_cardinal_singing_up');
            if (im && typeof ctx.drawImage === 'function') {
                const iw = Number(im.naturalWidth || im.width || 264);
                const ih = Number(im.naturalHeight || im.height || 460);
                const fit = 0.94 / Math.max(iw, ih, 1);
                const dw = iw * fit, dh = ih * fit;
                const bob = isThumb ? 0 : (Math.sin(t * 6.5) * 0.03);
                ctx.save();
                ctx.rotate(bob);
                ctx.scale(1 + (isThumb ? 0 : Math.abs(Math.sin(t * 6.5)) * 0.025), 1);
                ctx.drawImage(im, -dw * 0.55, -dh * 0.48, dw, dh);
                ctx.restore();
            } else {
                circle(0, 0, 0.28, '#DC2626', '#F59E0B', 0.03);
            }
            const beakX = 0.08, beakY = -0.27;
            for (let k = 0; k < 3; k++) {
                const p = ((isThumb ? 0.25 : t * 1.35) + k * 0.33) % 1;
                ctx.save();
                ctx.strokeStyle = `rgba(253, 224, 71, ${((1 - p) * 0.85).toFixed(2)})`;
                ctx.lineWidth = 0.018;
                ctx.beginPath();
                ctx.arc(beakX, beakY, 0.065 + p * 0.24, -0.95, 0.25);
                ctx.stroke();
                ctx.restore();
            }
            if (!isThumb && typeof ctx.fillText === 'function') {
                const notes = ['♪', '♫'];
                for (let n = 0; n < 2; n++) {
                    const np = (t * 0.85 + n * 0.5) % 1;
                    ctx.save();
                    ctx.fillStyle = `rgba(254, 240, 138, ${((1 - np) * 0.95).toFixed(2)})`;
                    ctx.font = 'bold 0.13px serif';
                    ctx.fillText(notes[n], beakX + 0.10 + np * 0.20, beakY - 0.04 - np * 0.18);
                    ctx.restore();
                }
            }
            break;
        }
        case 'real_cardinal_angel_halo': {
            const pulse = isThumb ? 0.95 : (0.78 + 0.22 * Math.sin(t * 3.0));
            const aura = _holidayRadGrad(ctx, 0, -0.04, 0.03, 0, 0, 0.48, [
                [0, `rgba(254, 249, 195, ${(0.58 * pulse).toFixed(2)})`],
                [0.55, `rgba(251, 191, 36, ${(0.24 * pulse).toFixed(2)})`],
                [1, 'rgba(251, 191, 36, 0)'],
            ], 'rgba(254, 249, 195, 0.35)');
            circle(0, 0, 0.48, aura);
            const im = _resolveBrightSpriteImage('sticker_real_cardinal_perch_pine');
            _resolveBrightSpriteImage('sticker_real_cardinal_feather');
            if (im && typeof ctx.drawImage === 'function') {
                const iw = Number(im.naturalWidth || im.width || 416);
                const ih = Number(im.naturalHeight || im.height || 480);
                const fit = 0.88 / Math.max(iw, ih, 1);
                const dw = iw * fit, dh = ih * fit;
                ctx.drawImage(im, -dw * 0.5, -dh * 0.46, dw, dh);
            } else {
                circle(0, 0, 0.28, '#DC2626', '#FACC15', 0.03);
            }
            ctx.save();
            ctx.translate(0.03, -0.40 + (isThumb ? 0 : Math.sin(t * 2.6) * 0.012));
            ctx.strokeStyle = `rgba(254, 240, 138, ${(0.94 * pulse).toFixed(2)})`;
            ctx.lineWidth = 0.026;
            ctx.beginPath();
            ctx.ellipse(0, 0, 0.14, 0.042, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
            if (!isThumb) {
                for (let f = 0; f < 2; f++) {
                    const fp = (t * 0.42 + f * 0.5) % 1;
                    const fx = (f === 0 ? -1 : 1) * 0.25 + Math.sin(t * 2.4 + f) * 0.05;
                    const fy = -0.10 + fp * 0.52;
                    _drawTumblingRealFeatherUnit(ctx, fx, fy, 0.18, fp * 2.2 + f, t * 2.2 + f, (1 - fp) * 0.92);
                }
            }
            break;
        }
        case 'real_cardinal_olive_cross': {
            _drawFlappingRealCardinalUnit(ctx, 0.02, -0.03, 0.82, isThumb ? 0.12 : t, 8.4, circle);
            const bx = -0.23;
            const by = -0.02 + (isThumb ? 0 : Math.sin(t * 8.4 * Math.PI * 0.5) * 0.022);
            ctx.save();
            ctx.translate(bx, by);
            ctx.rotate(isThumb ? 0 : Math.sin(t * 3.8) * 0.18);
            ctx.fillStyle = '#16A34A';
            ctx.beginPath(); ctx.ellipse(-0.035, 0, 0.038, 0.017, -0.4, 0, Math.PI * 2); ctx.fill();
            ctx.beginPath(); ctx.ellipse(0.035, 0, 0.038, 0.017, 0.4, 0, Math.PI * 2); ctx.fill();
            circle(0, 0, 0.018, '#DC2626');
            ctx.strokeStyle = '#FEF08A';
            ctx.lineWidth = 0.032;
            ctx.beginPath();
            ctx.moveTo(0, 0.02); ctx.lineTo(0, 0.23);
            ctx.moveTo(-0.072, 0.09); ctx.lineTo(0.072, 0.09);
            ctx.stroke();
            ctx.restore();
            break;
        }
        case 'real_cardinal_couple_heart': {
            const im = _resolveBrightSpriteImage('sticker_real_cardinal_couple_branch');
            if (im && typeof ctx.drawImage === 'function') {
                const iw = Number(im.naturalWidth || im.width || 520);
                const ih = Number(im.naturalHeight || im.height || 378);
                const fit = 0.96 / Math.max(iw, ih, 1);
                const dw = iw * fit, dh = ih * fit;
                ctx.save();
                if (!isThumb) {
                    ctx.rotate(Math.sin(t * 2.1) * 0.024);
                    ctx.scale(1 + Math.sin(t * 3.2) * 0.016, 1 + Math.cos(t * 3.2) * 0.016);
                }
                ctx.drawImage(im, -dw * 0.5, -dh * 0.45, dw, dh);
                ctx.restore();
            } else {
                circle(-0.12, 0, 0.20, '#DC2626');
                circle(0.12, 0.02, 0.19, '#B45309');
            }
            for (let k = 0; k < (isThumb ? 1 : 3); k++) {
                const p = isThumb ? 0.2 : ((t * 0.65 + k * 0.33) % 1);
                const hx = (isThumb ? 0 : Math.sin(t * 2.5 + k * 2) * 0.05) - 0.02;
                const hy = -0.14 - p * 0.26;
                const s = 0.042 + (1 - p) * 0.022;
                ctx.save();
                ctx.translate(hx, hy);
                ctx.globalAlpha = (ctx.globalAlpha ?? 1) * (1 - p) * 0.92;
                ctx.fillStyle = k % 2 === 0 ? '#FB7185' : '#FDE047';
                ctx.beginPath();
                ctx.moveTo(0, s * 0.4);
                ctx.bezierCurveTo(-s, -s * 0.4, -s * 0.5, -s * 1.1, 0, -s * 0.45);
                ctx.bezierCurveTo(s * 0.5, -s * 1.1, s, -s * 0.4, 0, s * 0.4);
                ctx.fill();
                ctx.restore();
            }
            break;
        }
        case 'real_cardinal_snow_lantern': {
            const flicker = isThumb ? 0.95 : (0.84 + 0.16 * Math.sin(t * 9.5) * Math.cos(t * 4.3));
            const swing = isThumb ? 0 : (Math.sin(t * 2.4) * 0.045);
            const lx = -0.24, ly = -0.04;
            const lGlow = _holidayRadGrad(ctx, lx, ly, 0.02, lx, ly, 0.44 + (isThumb ? 0 : flicker * 0.04), [
                [0, `rgba(254, 243, 199, ${(0.95 * flicker).toFixed(2)})`],
                [0.45, `rgba(245, 158, 11, ${(0.42 * flicker).toFixed(2)})`],
                [1, 'rgba(245, 158, 11, 0)'],
            ], 'rgba(245, 158, 11, 0.35)');
            circle(lx, ly, 0.44, lGlow);
            ctx.save();
            ctx.translate(lx, ly - 0.16);
            if (swing) ctx.rotate(swing);
            ctx.translate(0, 0.16);
            ctx.fillStyle = `rgba(253, 224, 71, ${(0.90 * flicker).toFixed(2)})`;
            ctx.strokeStyle = '#334155';
            ctx.lineWidth = 0.016;
            ctx.beginPath();
            ctx.moveTo(-0.068, -0.095); ctx.lineTo(0.068, -0.095);
            ctx.lineTo(0.052, 0.105); ctx.lineTo(-0.052, 0.105);
            ctx.closePath();
            ctx.fill(); ctx.stroke();
            ctx.fillStyle = '#0F172A';
            ctx.fillRect(-0.082, -0.12, 0.164, 0.028);
            ctx.fillRect(-0.072, 0.10, 0.144, 0.028);
            ctx.beginPath(); ctx.moveTo(-0.088, -0.12); ctx.lineTo(0, -0.185); ctx.lineTo(0.088, -0.12); ctx.closePath(); ctx.fill();
            ctx.restore();
            const im = _resolveBrightSpriteImage('sticker_real_cardinal_perch_pine');
            if (im && typeof ctx.drawImage === 'function') {
                const iw = Number(im.naturalWidth || im.width || 416);
                const ih = Number(im.naturalHeight || im.height || 480);
                const fit = 0.82 / Math.max(iw, ih, 1);
                const dw = iw * fit, dh = ih * fit;
                ctx.save();
                if (!isThumb) {
                    ctx.rotate(Math.sin(t * 2.0 + 0.6) * 0.026);
                    ctx.scale(1, 1 + Math.sin(t * 3.6) * 0.022);
                }
                ctx.drawImage(im, -dw * 0.32, -dh * 0.45, dw, dh);
                ctx.restore();
            } else {
                circle(0.10, 0, 0.24, '#DC2626');
            }
            if (!isThumb) {
                for (let i = 0; i < 5; i++) {
                    const sx = Math.sin(i * 3.7 + t * 1.1) * 0.38;
                    const sy = ((t * 0.26 + i * 0.2) % 1 - 0.5) * 0.80;
                    circle(sx, sy, 0.016, i % 2 === 0 ? 'rgba(254,243,199,0.9)' : 'rgba(255,255,255,0.86)');
                }
            }
            break;
        }
        case 'real_cardinal_landing_hover': {
            const im = _resolveBrightSpriteImage('sticker_real_cardinal_hover_brake');
            if (im && typeof ctx.drawImage === 'function') {
                const iw = Number(im.naturalWidth || im.width || 520);
                const ih = Number(im.naturalHeight || im.height || 472);
                const fit = 0.96 / Math.max(iw, ih, 1);
                const dw = iw * fit, dh = ih * fit;
                const flare = isThumb ? 1 : (1 + Math.sin(t * 7.5) * 0.042);
                const hoverY = isThumb ? 0 : (Math.cos(t * 7.5) * 0.022);
                ctx.save();
                ctx.translate(0, hoverY);
                ctx.scale(flare, 2 - flare * 0.98);
                ctx.drawImage(im, -dw * 0.5, -dh * 0.48, dw, dh);
                ctx.restore();
            } else {
                circle(0, 0, 0.30, '#DC2626', '#FEF08A', 0.025);
            }
            if (!isThumb) {
                for (let s = 0; s < 8; s++) {
                    const p = (t * 1.4 + s * 0.125) % 1;
                    const dir = s % 2 === 0 ? 1 : -1;
                    const sx = dir * (0.06 + p * 0.32);
                    const sy = 0.29 - Math.sin(p * Math.PI) * 0.09;
                    circle(sx, sy, 0.024 * (1 - p * 0.5), `rgba(255,255,255,${((1 - p) * 0.78).toFixed(2)})`);
                }
            }
            break;
        }
        case 'real_cardinal_santa_holly': {
            const im = _resolveBrightSpriteImage('sticker_real_cardinal_santa_holly');
            if (im && typeof ctx.drawImage === 'function') {
                const iw = Number(im.naturalWidth || im.width || 512);
                const ih = Number(im.naturalHeight || im.height || 512);
                const fit = 0.96 / Math.max(iw, ih, 1);
                const dw = iw * fit, dh = ih * fit;
                const flutter = isThumb ? 1 : (1 + Math.sin(t * 7.8) * 0.045);
                const hoverY = isThumb ? 0 : (Math.sin(t * 4.2) * 0.032);
                const tilt = isThumb ? 0 : (Math.sin(t * 3.4) * 0.04);
                ctx.save();
                ctx.translate(0, hoverY);
                ctx.rotate(tilt);
                ctx.scale(flutter, 2 - flutter * 0.96);
                ctx.drawImage(im, -dw * 0.5, -dh * 0.5, dw, dh);
                ctx.restore();
            } else {
                circle(0, 0, 0.30, '#DC2626', '#16A34A', 0.03);
            }
            if (!isThumb) {
                for (let i = 0; i < 6; i++) {
                    const a = t * 1.9 + i * 1.05;
                    circle(Math.cos(a) * 0.38, Math.sin(a * 1.2) * 0.28, 0.017, i % 2 === 0 ? 'rgba(254,240,138,0.88)' : 'rgba(255,255,255,0.88)');
                }
            }
            break;
        }
    }
}

/**
 * Draw any of the 32 high-craft shaded Christmas/Holiday icons centered around (cx, cy).
 * Used cleanly by both standalone draggable sticker overlays AND subtitle companion/thumb badges.
 */
function drawHolidayStickerIcon(ctx, rawKind, cx, cy, size = 120, opts = {}) {
    if (!ctx || !rawKind || size <= 0) return false;
    const kind = String(rawKind).trim();
    if (!HOLIDAY_ICON_SET.has(kind)) return false;

    const t = Number(opts.time ?? opts.timeSec) || 0;
    const angleDeg = Number(opts.angleDeg) || 0;
    ctx.save();
    ctx.translate(cx, cy);
    if (angleDeg) ctx.rotate((angleDeg * Math.PI) / 180);
    ctx.scale(size, size);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const circle = (x, y, r, fill, stroke, lw = 0.015) => {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        if (fill) { ctx.fillStyle = fill; ctx.fill(); }
        if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
    };
    const roundBox = (x, y, w, h, r = 0, fill = null, stroke = null, lw = 0.015) => {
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
    };

    if (_CLAY_STICKER_SPEC_MAP[kind] && typeof _CLAY_DRAW_FN === 'function') {
        _CLAY_DRAW_FN(ctx, kind, t, opts);
        ctx.restore();
        return true;
    }

    if (_REAL_CARDINAL_ICON_IDS.has(kind)) {
        _drawPhotorealCardinalSticker(ctx, kind, t, opts, circle);
        ctx.restore();
        return true;
    }

    const spriteSpec = _BRIGHT_SPRITE_ICON_ASSETS[kind];
    if (spriteSpec) {
        const { img: spriteImg, phase, animated } = _resolveBrightSpriteFrame(spriteSpec, t, opts);
        if (spriteImg && typeof ctx.drawImage === 'function') {
            const iw = Number(spriteImg.naturalWidth || spriteImg.width || 400);
            const ih = Number(spriteImg.naturalHeight || spriteImg.height || 400);
            const box = HOLIDAY_ICON_MAP[kind]?.isCanvaMiniFrame ? 0.98 : 0.94;
            const fit = box / Math.max(iw, ih, 1);
            const dw = iw * fit;
            const dh = ih * fit;
            // Synchronize subtle aerodynamic lift with wing downstroke
            const liftY = animated ? Math.cos(phase * Math.PI * 2) * 0.014 : 0;
            const pitchRad = animated ? Math.cos(phase * Math.PI * 2) * 0.024 : 0;
            ctx.save();
            ctx.translate(0, liftY);
            if (pitchRad) ctx.rotate(pitchRad);
            ctx.drawImage(spriteImg, -dw / 2, -dh / 2, dw, dh);
            ctx.restore();
        } else {
            // Headless / 尚未解码时的温暖干净兜底徽章
            const accent = HOLIDAY_ICON_MAP[kind]?.accent || '#F59E0B';
            circle(0, 0, 0.38, 'rgba(255, 252, 245, 0.92)', accent, 0.03);
            circle(-0.08, -0.05, 0.12, '#FFFDF9');
            circle(0.11, -0.09, 0.09, '#FFFDF9');
        }
        ctx.restore();
        return true;
    }

    switch (kind) {
        case 'jingle_bell': {
            // Rockefeller Twin Golden Bells with frosted spruce sprigs, crimson velvet bow & berries
            _holidayPineSprig(ctx, -0.05, -0.16, -0.95, 0.30);
            _holidayPineSprig(ctx, 0.05, -0.16, 0.95, 0.30);
            _holidayPineSprig(ctx, 0, -0.18, 0, 0.25);
            _holidayHollyLeaf(ctx, -0.12, -0.14, -1.05, 0.85, false);
            _holidayHollyLeaf(ctx, 0.12, -0.14, 1.05, 0.85, true);
            _holidayGoldBellBody(ctx, -0.145, 0.09, 0.92, 0.24);
            _holidayGoldBellBody(ctx, 0.145, 0.09, 0.92, -0.24);
            _holidayVelvetBow(ctx, 0, -0.16, 0.98);
            _holidayGlossyBerry(ctx, -0.06, -0.10, 0.036);
            _holidayGlossyBerry(ctx, 0.06, -0.10, 0.036);
            _holidayGlossyBerry(ctx, 0, -0.145, 0.038);
            break;
        }
        case 'christmas_tree': {
            ctx.fillStyle = '#78350f';
            ctx.fillRect(-0.07, 0.28, 0.14, 0.14);
            roundBox(-0.10, 0.34, 0.20, 0.10, 0.02, '#dc2626');
            const tiers = [
                [-0.36, 0.28, 0.36, 0.28, 0, -0.04],
                [-0.29, 0.09, 0.29, 0.09, 0, -0.20],
                [-0.22, -0.09, 0.22, -0.09, 0, -0.34],
            ];
            for (const [x1, y1, x2, y2, tx, ty] of tiers) {
                ctx.fillStyle = _holidayLinGrad(ctx, 0, ty, 0, y1, [
                    [0, '#22c55e'], [0.55, '#15803d'], [1, '#052e16'],
                ], '#15803d');
                ctx.strokeStyle = '#052e16';
                ctx.lineWidth = 0.015;
                ctx.beginPath();
                ctx.moveTo(tx, ty);
                ctx.lineTo(x1, y1);
                ctx.quadraticCurveTo(0, y1 + 0.04, x2, y2);
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
            }
            // Golden garlands
            ctx.strokeStyle = '#fde047';
            ctx.lineWidth = 0.016;
            ctx.beginPath();
            ctx.moveTo(-0.14, -0.14);
            ctx.quadraticCurveTo(0, -0.05, 0.19, -0.06);
            ctx.moveTo(-0.22, 0.06);
            ctx.quadraticCurveTo(0, 0.16, 0.29, 0.15);
            ctx.stroke();
            // Baubles & fairy glow
            circle(-0.10, 0.01, 0.032, '#ef4444', '#7f1d1d', 0.01);
            circle(0.11, 0.20, 0.035, '#ef4444', '#7f1d1d', 0.01);
            circle(0.08, -0.01, 0.028, '#38bdf8', '#0284c7', 0.01);
            circle(-0.15, 0.20, 0.030, '#facc15', '#a16207', 0.01);
            circle(0.01, 0.10, 0.028, '#fef08a', '#ca8a04', 0.01);
            // Glowing topper star
            circle(0, -0.36, 0.11, 'rgba(253, 224, 71, 0.28)');
            ctx.fillStyle = _holidayRadGrad(ctx, -0.01, -0.37, 0.01, 0, -0.36, 0.09, [
                [0, '#ffffff'], [0.4, '#fde047'], [1, '#d97706'],
            ], '#facc15');
            _holidayStarPolygon(ctx, 0, -0.36, 5, 0.095, 0.042);
            ctx.fill();
            break;
        }
        case 'holly_berry': {
            _holidayHollyLeaf(ctx, 0, -0.02, -0.68, 1.35, false);
            _holidayHollyLeaf(ctx, 0, -0.02, 0.68, 1.35, true);
            _holidayHollyLeaf(ctx, 0, 0.02, 3.05, 1.15, false);
            _holidayGlossyBerry(ctx, -0.06, -0.02, 0.065);
            _holidayGlossyBerry(ctx, 0.065, -0.01, 0.065);
            _holidayGlossyBerry(ctx, 0, -0.095, 0.070);
            break;
        }
        case 'candy_cane': {
            const pathStr = 'M -0.07 0.36 L -0.07 -0.14 C -0.07 -0.36 0.22 -0.36 0.22 -0.14 C 0.22 -0.06 0.18 -0.02 0.14 -0.02';
            const p = typeof Path2D !== 'undefined' ? new Path2D(pathStr) : null;
            if (p) {
                ctx.strokeStyle = '#7f1d1d';
                ctx.lineWidth = 0.145;
                ctx.stroke(p);
                ctx.strokeStyle = '#fffdf8';
                ctx.lineWidth = 0.115;
                ctx.stroke(p);
                ctx.save();
                ctx.strokeStyle = '#dc2626';
                ctx.lineWidth = 0.115;
                ctx.setLineDash([0.07, 0.075]);
                ctx.stroke(p);
                ctx.restore();
            }
            _holidayHollyLeaf(ctx, -0.08, 0.04, -0.9, 0.65, false);
            _holidayVelvetBow(ctx, -0.07, 0.06, 0.72);
            break;
        }
        case 'snowflake_wand': {
            circle(0, 0, 0.44, _holidayRadGrad(ctx, 0, 0, 0.02, 0, 0, 0.44, [
                [0, 'rgba(186, 230, 253, 0.42)'], [1, 'rgba(56, 189, 248, 0)'],
            ], 'rgba(186, 230, 253, 0.2)'));
            for (let k = 0; k < 6; k++) {
                ctx.save();
                ctx.rotate((k * Math.PI) / 3);
                ctx.strokeStyle = '#0ea5e9';
                ctx.lineWidth = 0.044;
                ctx.beginPath();
                ctx.moveTo(0, 0); ctx.lineTo(0, -0.38);
                ctx.moveTo(0, -0.18); ctx.lineTo(-0.09, -0.26);
                ctx.moveTo(0, -0.18); ctx.lineTo(0.09, -0.26);
                ctx.moveTo(0, -0.29); ctx.lineTo(-0.06, -0.34);
                ctx.moveTo(0, -0.29); ctx.lineTo(0.06, -0.34);
                ctx.stroke();
                ctx.strokeStyle = '#f8fafc';
                ctx.lineWidth = 0.022;
                ctx.beginPath();
                ctx.moveTo(0, 0); ctx.lineTo(0, -0.38);
                ctx.moveTo(0, -0.18); ctx.lineTo(-0.09, -0.26);
                ctx.moveTo(0, -0.18); ctx.lineTo(0.09, -0.26);
                ctx.stroke();
                ctx.restore();
            }
            circle(0, 0, 0.065, '#ffffff', '#38bdf8', 0.018);
            break;
        }
        case 'santa_feather': {
            // Plush scarlet Santa hat with white fur band and pom-pom
            ctx.fillStyle = _holidayLinGrad(ctx, -0.25, -0.35, 0.30, 0.25, [
                [0, '#ef4444'], [0.55, '#dc2626'], [1, '#7f1d1d'],
            ], '#dc2626');
            ctx.strokeStyle = '#7f1d1d';
            ctx.lineWidth = 0.015;
            ctx.beginPath();
            ctx.moveTo(-0.28, 0.16);
            ctx.bezierCurveTo(-0.20, -0.22, 0.02, -0.38, 0.24, -0.26);
            ctx.bezierCurveTo(0.32, -0.20, 0.34, -0.05, 0.28, 0.02);
            ctx.quadraticCurveTo(0.18, -0.06, 0.14, 0.16);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            // White faux-fur scalloped brim
            roundBox(-0.34, 0.12, 0.56, 0.17, 0.085, _holidayLinGrad(ctx, 0, 0.10, 0, 0.30, [
                [0, '#ffffff'], [1, '#e2e8f0'],
            ], '#ffffff'), '#cbd5e1', 0.015);
            // Fluffy pom-pom
            circle(0.30, 0.02, 0.095, '#ffffff', '#cbd5e1', 0.015);
            break;
        }
        case 'xmas_wreath_gold': {
            circle(0, 0, 0.31, null, '#064e3b', 0.17);
            circle(0, 0, 0.31, null, '#15803d', 0.12);
            ctx.save();
            ctx.strokeStyle = '#22c55e';
            ctx.lineWidth = 0.055;
            ctx.setLineDash([0.04, 0.06]);
            ctx.beginPath();
            ctx.arc(0, 0, 0.31, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
            // Gold ornament beads around wreath
            for (let k = 0; k < 8; k++) {
                const rad = (k * Math.PI) / 4;
                circle(Math.cos(rad) * 0.30, Math.sin(rad) * 0.30, 0.032, '#fde047', '#a16207', 0.01);
            }
            _holidayGlossyBerry(ctx, -0.22, -0.18, 0.036);
            _holidayGlossyBerry(ctx, 0.24, -0.16, 0.036);
            _holidayGlossyBerry(ctx, -0.26, 0.14, 0.036);
            _holidayVelvetBow(ctx, 0, 0.28, 0.92);
            break;
        }
        case 'xmas_bethlehem_star': {
            circle(0, 0, 0.44, _holidayRadGrad(ctx, 0, 0, 0.02, 0, 0, 0.44, [
                [0, 'rgba(253, 224, 71, 0.65)'], [0.55, 'rgba(251, 191, 36, 0.20)'], [1, 'rgba(251, 191, 36, 0)'],
            ], 'rgba(253, 224, 71, 0.3)'));
            // Tall cross rays
            ctx.fillStyle = '#fef9c3';
            _holidayStarPolygon(ctx, 0, 0.02, 4, 0.42, 0.065);
            ctx.fill();
            // Diagonal rays
            ctx.fillStyle = _holidayRadGrad(ctx, 0, 0, 0.02, 0, 0, 0.28, [
                [0, '#ffffff'], [0.45, '#fde047'], [1, '#d97706'],
            ], '#facc15');
            _holidayStarPolygon(ctx, 0, 0, 4, 0.24, 0.055, -Math.PI / 4);
            ctx.fill();
            circle(0, 0, 0.075, '#ffffff');
            break;
        }
        case 'xmas_advent_candle': {
            _holidayPineSprig(ctx, -0.14, 0.32, -1.1, 0.22);
            _holidayPineSprig(ctx, 0.14, 0.32, 1.1, 0.22);
            // Brass saucer
            ctx.fillStyle = _holidayLinGrad(ctx, -0.26, 0.30, 0.26, 0.38, [
                [0, '#92400e'], [0.5, '#facc15'], [1, '#92400e'],
            ], '#d97706');
            ctx.beginPath();
            ctx.ellipse(0, 0.33, 0.26, 0.065, 0, 0, Math.PI * 2);
            ctx.fill();
            // Pillar candle
            roundBox(-0.11, -0.02, 0.22, 0.35, 0.03, _holidayLinGrad(ctx, -0.11, 0, 0.11, 0, [
                [0, '#cbd5e1'], [0.35, '#fffdf5'], [1, '#fef3c7'],
            ], '#fef3c7'));
            // Flickering glow & teardrop flame
            const pulse = 1 + 0.06 * Math.sin(t * 7);
            circle(0, -0.22, 0.22 * pulse, _holidayRadGrad(ctx, 0, -0.22, 0.01, 0, -0.22, 0.22, [
                [0, 'rgba(253, 224, 71, 0.65)'], [1, 'rgba(249, 115, 22, 0)'],
            ], 'rgba(251, 191, 36, 0.3)'));
            ctx.strokeStyle = '#78350f';
            ctx.lineWidth = 0.016;
            ctx.beginPath(); ctx.moveTo(0, -0.02); ctx.lineTo(0, -0.08); ctx.stroke();
            ctx.fillStyle = '#f97316';
            ctx.beginPath();
            ctx.moveTo(0, -0.34);
            ctx.bezierCurveTo(0.09, -0.20, 0.08, -0.07, 0, -0.07);
            ctx.bezierCurveTo(-0.08, -0.07, -0.09, -0.20, 0, -0.34);
            ctx.fill();
            ctx.fillStyle = '#fef08a';
            ctx.beginPath();
            ctx.ellipse(0, -0.16, 0.036, 0.075, 0, 0, Math.PI * 2);
            ctx.fill();
            _holidayGlossyBerry(ctx, -0.11, 0.34, 0.035);
            _holidayGlossyBerry(ctx, 0.11, 0.34, 0.035);
            break;
        }
        case 'xmas_gift_red_gold': {
            roundBox(-0.26, -0.06, 0.52, 0.42, 0.04, _holidayLinGrad(ctx, -0.28, -0.08, 0.28, 0.34, [
                [0, '#ef4444'], [0.6, '#dc2626'], [1, '#7f1d1d'],
            ], '#dc2626'), '#7f1d1d', 0.015);
            // Lid
            roundBox(-0.29, -0.15, 0.58, 0.12, 0.03, _holidayLinGrad(ctx, -0.30, -0.14, 0.30, -0.02, [
                [0, '#f87171'], [0.5, '#dc2626'], [1, '#991b1b'],
            ], '#b91c1c'), '#7f1d1d', 0.015);
            // Gold cross ribbons
            ctx.fillStyle = '#facc15';
            ctx.fillRect(-0.055, -0.15, 0.11, 0.51);
            ctx.fillRect(-0.26, 0.11, 0.52, 0.095);
            // Gold bow on top
            for (const dir of [-1, 1]) {
                ctx.fillStyle = '#fde047';
                ctx.strokeStyle = '#b45309';
                ctx.lineWidth = 0.015;
                ctx.beginPath();
                ctx.moveTo(0, -0.15);
                ctx.bezierCurveTo(dir * 0.12, -0.36, dir * 0.28, -0.26, dir * 0.18, -0.14);
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
            }
            circle(0, -0.15, 0.05, '#fde047', '#b45309', 0.014);
            break;
        }
        case 'xmas_stocking_plush': {
            ctx.fillStyle = _holidayLinGrad(ctx, -0.18, -0.20, 0.22, 0.38, [
                [0, '#ef4444'], [0.6, '#b91c1c'], [1, '#7f1d1d'],
            ], '#dc2626');
            ctx.strokeStyle = '#7f1d1d';
            ctx.lineWidth = 0.016;
            ctx.beginPath();
            ctx.moveTo(-0.14, -0.18);
            ctx.lineTo(0.18, -0.18);
            ctx.lineTo(0.18, 0.14);
            ctx.bezierCurveTo(0.20, 0.38, -0.02, 0.42, -0.20, 0.38);
            ctx.bezierCurveTo(-0.34, 0.34, -0.34, 0.16, -0.14, 0.12);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            // Cream sheepskin cuff
            roundBox(-0.18, -0.28, 0.40, 0.15, 0.065, '#fffdf7', '#cbd5e1', 0.016);
            // Mini candy cane peeking
            ctx.strokeStyle = '#dc2626';
            ctx.lineWidth = 0.045;
            ctx.beginPath(); ctx.moveTo(0.08, -0.28); ctx.arc(0.14, -0.32, 0.06, Math.PI, 0, false); ctx.stroke();
            _holidayHollyLeaf(ctx, -0.10, -0.20, -0.5, 0.55, false);
            _holidayGlossyBerry(ctx, -0.06, -0.16, 0.032);
            break;
        }
        case 'xmas_gingerbread': {
            ctx.fillStyle = _holidayRadGrad(ctx, -0.04, -0.04, 0.04, 0, 0, 0.40, [
                [0, '#d97706'], [0.65, '#b45309'], [1, '#78350f'],
            ], '#b45309');
            ctx.strokeStyle = '#451a03';
            ctx.lineWidth = 0.015;
            const gingerGrad = _holidayLinGrad(ctx, -0.15, -0.25, 0.15, 0.35, [
                [0, '#d97706'], [0.65, '#b45309'], [1, '#78350f'],
            ], '#b45309');
            // Head
            circle(0, -0.22, 0.14, gingerGrad, '#451a03', 0.015);
            // Body & limbs
            roundBox(-0.28, -0.09, 0.56, 0.12, 0.06, gingerGrad, '#451a03', 0.015);
            roundBox(-0.14, 0.15, 0.12, 0.23, 0.055, gingerGrad, '#451a03', 0.015);
            roundBox(0.02, 0.15, 0.12, 0.23, 0.055, gingerGrad, '#451a03', 0.015);
            roundBox(-0.13, -0.09, 0.26, 0.30, 0.06, gingerGrad, '#451a03', 0.015);
            // White icing squiggles & smile
            circle(-0.05, -0.24, 0.022, '#fffdf5');
            circle(0.05, -0.24, 0.022, '#fffdf5');
            ctx.strokeStyle = '#fffdf5';
            ctx.lineWidth = 0.018;
            ctx.beginPath();
            ctx.arc(0, -0.19, 0.055, 0.15 * Math.PI, 0.85 * Math.PI);
            ctx.moveTo(-0.23, -0.08); ctx.lineTo(-0.23, 0.02);
            ctx.moveTo(0.23, -0.08); ctx.lineTo(0.23, 0.02);
            ctx.stroke();
            circle(0, 0.02, 0.032, '#ef4444', '#7f1d1d', 0.008);
            circle(0, 0.11, 0.032, '#22c55e', '#14532d', 0.008);
            break;
        }
        case 'xmas_reindeer_rudolph': {
            // Antlers
            ctx.strokeStyle = '#d97706';
            ctx.lineWidth = 0.035;
            ctx.beginPath();
            ctx.moveTo(-0.10, -0.14); ctx.lineTo(-0.25, -0.38);
            ctx.moveTo(-0.18, -0.27); ctx.lineTo(-0.28, -0.27);
            ctx.moveTo(-0.16, -0.24); ctx.lineTo(-0.14, -0.36);
            ctx.moveTo(0.10, -0.14); ctx.lineTo(0.25, -0.38);
            ctx.moveTo(0.18, -0.27); ctx.lineTo(0.28, -0.27);
            ctx.moveTo(0.16, -0.24); ctx.lineTo(0.14, -0.36);
            ctx.stroke();
            // Ears
            for (const d of [-1, 1]) {
                ctx.fillStyle = '#92400e';
                ctx.beginPath(); ctx.ellipse(d * 0.21, -0.09, 0.085, 0.045, d * -0.4, 0, Math.PI * 2); ctx.fill();
            }
            // Head & muzzle
            ctx.fillStyle = _holidayLinGrad(ctx, 0, -0.18, 0, 0.28, [
                [0, '#b45309'], [1, '#78350f'],
            ], '#92400e');
            ctx.beginPath(); ctx.ellipse(0, 0.06, 0.21, 0.23, 0, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#fde68a';
            ctx.beginPath(); ctx.ellipse(0, 0.14, 0.15, 0.11, 0, 0, Math.PI * 2); ctx.fill();
            // Eyes & glossy cherry red nose
            circle(-0.08, 0, 0.026, '#0f172a');
            circle(0.08, 0, 0.026, '#0f172a');
            _holidayGlossyBerry(ctx, 0, 0.11, 0.068);
            // Green collar with gold bell
            ctx.strokeStyle = '#16a34a'; ctx.lineWidth = 0.055;
            ctx.beginPath(); ctx.moveTo(-0.14, 0.27); ctx.quadraticCurveTo(0, 0.34, 0.14, 0.27); ctx.stroke();
            circle(0, 0.33, 0.048, '#facc15', '#854d0e', 0.012);
            break;
        }
        case 'xmas_snowman_scarf': {
            // Shaded bottom & head snowballs
            circle(0, 0.19, 0.21, _holidayRadGrad(ctx, -0.06, 0.13, 0.02, 0, 0.19, 0.21, [
                [0, '#ffffff'], [0.7, '#f1f5f9'], [1, '#cbd5e1'],
            ], '#f8fafc'), '#94a3b8', 0.014);
            circle(0, -0.09, 0.15, _holidayRadGrad(ctx, -0.05, -0.14, 0.02, 0, -0.09, 0.15, [
                [0, '#ffffff'], [0.75, '#f1f5f9'], [1, '#cbd5e1'],
            ], '#f8fafc'), '#94a3b8', 0.014);
            // Top hat with crimson band
            roundBox(-0.18, -0.24, 0.36, 0.045, 0.02, '#1e293b');
            roundBox(-0.11, -0.40, 0.22, 0.17, 0.025, '#1e293b');
            ctx.fillStyle = '#dc2626'; ctx.fillRect(-0.11, -0.28, 0.22, 0.045);
            // Eyes & carrot nose
            circle(-0.05, -0.13, 0.02, '#0f172a');
            circle(0.05, -0.13, 0.02, '#0f172a');
            ctx.fillStyle = '#f97316';
            ctx.beginPath(); ctx.moveTo(0, -0.10); ctx.lineTo(0.14, -0.065); ctx.lineTo(0, -0.04); ctx.closePath(); ctx.fill();
            // Red knit scarf
            roundBox(-0.14, 0.01, 0.28, 0.07, 0.035, '#dc2626');
            roundBox(0.03, 0.04, 0.08, 0.18, 0.03, '#dc2626');
            circle(0, 0.17, 0.022, '#0f172a');
            circle(0, 0.26, 0.022, '#0f172a');
            break;
        }
        case 'xmas_sleigh_gold': {
            ctx.strokeStyle = '#facc15';
            ctx.lineWidth = 0.036;
            ctx.beginPath();
            ctx.moveTo(-0.32, 0.26); ctx.lineTo(0.24, 0.26);
            ctx.bezierCurveTo(0.36, 0.26, 0.40, 0.14, 0.30, 0.08);
            ctx.moveTo(-0.16, 0.15); ctx.lineTo(-0.16, 0.26);
            ctx.moveTo(0.14, 0.15); ctx.lineTo(0.14, 0.26);
            ctx.stroke();
            // Gifts inside sleigh
            ctx.fillStyle = '#16a34a'; ctx.fillRect(-0.18, -0.18, 0.16, 0.16);
            ctx.fillStyle = '#facc15'; ctx.fillRect(-0.12, -0.18, 0.04, 0.16);
            circle(-0.01, -0.14, 0.09, '#92400e');
            // Scarlet sleigh carriage
            ctx.fillStyle = _holidayLinGrad(ctx, -0.32, -0.12, 0.28, 0.20, [
                [0, '#ef4444'], [0.6, '#b91c1c'], [1, '#7f1d1d'],
            ], '#dc2626');
            ctx.strokeStyle = '#fde047';
            ctx.lineWidth = 0.02;
            ctx.beginPath();
            ctx.moveTo(-0.34, -0.12);
            ctx.bezierCurveTo(-0.24, -0.02, -0.04, 0.02, 0.12, -0.02);
            ctx.quadraticCurveTo(0.24, -0.06, 0.30, 0.02);
            ctx.lineTo(0.24, 0.17);
            ctx.lineTo(-0.26, 0.17);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            break;
        }
        case 'xmas_ornament_red':
        case 'xmas_ornament_pine': {
            const isPine = kind === 'xmas_ornament_pine';
            ctx.strokeStyle = '#fde047';
            ctx.lineWidth = 0.022;
            ctx.beginPath(); ctx.arc(0, -0.34, 0.055, 0, Math.PI * 2); ctx.stroke();
            roundBox(-0.075, -0.29, 0.15, 0.08, 0.02, '#f59e0b');
            circle(0, 0.07, 0.30, _holidayRadGrad(ctx, -0.11, -0.05, 0.03, 0, 0.07, 0.31,
                isPine
                    ? [[0, '#6ee7b7'], [0.4, '#059669'], [1, '#064e3b']]
                    : [[0, '#fca5a5'], [0.4, '#dc2626'], [1, '#7f1d1d']],
                isPine ? '#059669' : '#dc2626'
            ), isPine ? '#064e3b' : '#7f1d1d', 0.015);
            // Gold decorative band or etched star
            ctx.strokeStyle = '#fde047';
            ctx.lineWidth = 0.022;
            ctx.beginPath();
            ctx.moveTo(-0.27, 0.06);
            ctx.quadraticCurveTo(0, 0.16, 0.27, 0.06);
            ctx.stroke();
            circle(-0.11, -0.05, 0.05, 'rgba(255,255,255,0.65)');
            break;
        }
        case 'xmas_angel_trumpet': {
            // Halo
            ctx.strokeStyle = '#fde047';
            ctx.lineWidth = 0.03;
            ctx.beginPath(); ctx.ellipse(0, -0.33, 0.12, 0.035, 0, 0, Math.PI * 2); ctx.stroke();
            // Feathered wings
            for (const dir of [-1, 1]) {
                ctx.fillStyle = '#fffdf5';
                ctx.strokeStyle = '#cbd5e1';
                ctx.lineWidth = 0.014;
                ctx.beginPath();
                ctx.moveTo(0, -0.04);
                ctx.bezierCurveTo(dir * 0.22, -0.24, dir * 0.42, -0.10, dir * 0.32, 0.14);
                ctx.bezierCurveTo(dir * 0.20, 0.18, dir * 0.08, 0.10, 0, 0.04);
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
            }
            // Gown
            ctx.fillStyle = _holidayLinGrad(ctx, 0, -0.10, 0, 0.36, [
                [0, '#ffffff'], [1, '#fde68a'],
            ], '#fef3c7');
            ctx.beginPath();
            ctx.moveTo(-0.07, -0.06); ctx.lineTo(-0.18, 0.36); ctx.lineTo(0.18, 0.36); ctx.lineTo(0.07, -0.06);
            ctx.closePath(); ctx.fill();
            // Head
            circle(0, -0.16, 0.095, '#fde68a', '#d97706', 0.012);
            // Golden trumpet
            ctx.fillStyle = '#f59e0b';
            ctx.beginPath();
            ctx.moveTo(0.06, -0.12); ctx.lineTo(0.32, -0.20); ctx.lineTo(0.32, -0.08); ctx.closePath(); ctx.fill();
            break;
        }
        case 'xmas_nativity_manger': {
            circle(0, 0.02, 0.38, _holidayRadGrad(ctx, 0, -0.04, 0.02, 0, 0.02, 0.38, [
                [0, 'rgba(253, 224, 71, 0.48)'], [1, 'rgba(30, 58, 138, 0.12)'],
            ], 'rgba(253,224,71,0.2)'));
            ctx.strokeStyle = '#92400e';
            ctx.lineWidth = 0.048;
            ctx.beginPath();
            ctx.moveTo(-0.30, 0.32); ctx.lineTo(-0.30, -0.04);
            ctx.lineTo(0, -0.26); ctx.lineTo(0.30, -0.04); ctx.lineTo(0.30, 0.32);
            ctx.stroke();
            ctx.fillStyle = '#fde047';
            _holidayStarPolygon(ctx, 0, -0.34, 4, 0.12, 0.032);
            ctx.fill();
            ctx.fillStyle = '#d97706';
            ctx.beginPath(); ctx.moveTo(-0.12, 0.32); ctx.lineTo(-0.08, 0.18); ctx.lineTo(0.08, 0.18); ctx.lineTo(0.12, 0.32); ctx.closePath(); ctx.fill();
            circle(0, 0.15, 0.065, '#fffbeb', '#f59e0b', 0.015);
            break;
        }
        case 'xmas_snow_globe': {
            // Mahogany wood base
            roundBox(-0.22, 0.20, 0.44, 0.16, 0.05, _holidayLinGrad(ctx, -0.24, 0.22, 0.24, 0.38, [
                [0, '#b45309'], [0.5, '#78350f'], [1, '#451a03'],
            ], '#78350f'));
            // Glass sphere
            circle(0, -0.04, 0.31, _holidayRadGrad(ctx, -0.08, -0.14, 0.04, 0, -0.04, 0.31, [
                [0, '#e0f2fe'], [0.65, '#38bdf8'], [1, '#0369a1'],
            ], '#7dd3fc'), '#bae6fd', 0.018);
            // Tiny snowy pine inside dome
            ctx.fillStyle = '#15803d';
            ctx.beginPath(); ctx.moveTo(0, -0.22); ctx.lineTo(-0.14, 0.12); ctx.lineTo(0.14, 0.12); ctx.closePath(); ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.beginPath(); ctx.ellipse(0, 0.14, 0.22, 0.07, 0, 0, Math.PI * 2); ctx.fill();
            for (const [sx, sy] of [[-0.14, -0.10], [0.15, -0.06], [-0.08, 0.04], [0.12, 0.06]]) {
                circle(sx, sy, 0.018, '#ffffff');
            }
            ctx.strokeStyle = 'rgba(255,255,255,0.65)';
            ctx.lineWidth = 0.022;
            ctx.beginPath(); ctx.arc(0, -0.04, 0.25, Math.PI * 1.12, Math.PI * 1.42); ctx.stroke();
            break;
        }
        case 'xmas_hot_cocoa': {
            // Candy cane stirrer
            ctx.strokeStyle = '#dc2626';
            ctx.lineWidth = 0.055;
            ctx.beginPath(); ctx.moveTo(0.12, -0.08); ctx.lineTo(0.22, -0.28); ctx.arc(0.26, -0.28, 0.045, Math.PI, 0, false); ctx.stroke();
            // Mug handle & body
            ctx.strokeStyle = '#dc2626'; ctx.lineWidth = 0.055;
            ctx.beginPath(); ctx.arc(0.24, 0.12, 0.11, -Math.PI / 2, Math.PI / 2); ctx.stroke();
            roundBox(-0.24, -0.08, 0.46, 0.42, [0.03, 0.03, 0.12, 0.12], _holidayLinGrad(ctx, -0.24, -0.06, 0.22, 0.36, [
                [0, '#ef4444'], [0.7, '#b91c1c'], [1, '#7f1d1d'],
            ], '#dc2626'));
            // Cocoa rim & marshmallow puffs
            ctx.fillStyle = '#451a03';
            ctx.beginPath(); ctx.ellipse(-0.01, -0.08, 0.21, 0.06, 0, 0, Math.PI * 2); ctx.fill();
            for (const [mx, my] of [[-0.08, -0.10], [0.02, -0.12], [0.09, -0.08]]) {
                circle(mx, my, 0.052, '#fffdf5', '#e2e8f0', 0.01);
            }
            circle(-0.01, 0.14, 0.065, 'rgba(255,255,255,0.28)');
            break;
        }
        case 'xmas_pinecone_frost': {
            _holidayPineSprig(ctx, 0, -0.10, -0.8, 0.28);
            _holidayPineSprig(ctx, 0, -0.10, 0.8, 0.28);
            const rows = [
                [0, -0.16, 0.10], [-0.08, -0.06, 0.11], [0.08, -0.06, 0.11],
                [-0.10, 0.06, 0.12], [0.10, 0.06, 0.12], [0, 0.04, 0.12],
                [-0.07, 0.18, 0.11], [0.07, 0.18, 0.11], [0, 0.24, 0.10],
            ];
            for (const [rx, ry, rr] of rows) {
                circle(rx, ry, rr, '#78350f', '#451a03', 0.012);
                ctx.fillStyle = 'rgba(248, 250, 252, 0.80)';
                ctx.beginPath(); ctx.arc(rx, ry - rr * 0.35, rr * 0.55, Math.PI, 0); ctx.fill();
            }
            break;
        }
        case 'xmas_poinsettia': {
            for (let k = 0; k < 5; k++) {
                const ang = (k * Math.PI * 2) / 5 + 0.3;
                _holidayHollyLeaf(ctx, 0, 0, ang, 1.15, true);
            }
            for (let k = 0; k < 6; k++) {
                ctx.save();
                ctx.rotate((k * Math.PI) / 3);
                ctx.fillStyle = _holidayLinGrad(ctx, 0, 0, 0, -0.34, [
                    [0, '#991b1b'], [0.6, '#dc2626'], [1, '#f87171'],
                ], '#dc2626');
                ctx.beginPath();
                ctx.moveTo(0, 0);
                ctx.quadraticCurveTo(-0.12, -0.14, 0, -0.35);
                ctx.quadraticCurveTo(0.12, -0.14, 0, 0);
                ctx.fill();
                ctx.restore();
            }
            for (const [gx, gy] of [[-0.04, 0], [0.04, 0], [0, -0.04], [0, 0.04]]) {
                circle(gx, gy, 0.032, '#fde047', '#b45309', 0.008);
            }
            break;
        }
        case 'xmas_velvet_bow': {
            _holidayPineSprig(ctx, 0, 0, -0.9, 0.24);
            _holidayPineSprig(ctx, 0, 0, 0.9, 0.24);
            _holidayVelvetBow(ctx, 0, -0.04, 1.38);
            _holidayGlossyBerry(ctx, -0.06, 0.04, 0.035);
            _holidayGlossyBerry(ctx, 0.06, 0.04, 0.035);
            break;
        }
        case 'xmas_mitten_knit': {
            const mittenGrad = _holidayLinGrad(ctx, -0.22, -0.28, 0.22, 0.30, [
                [0, '#ef4444'], [0.6, '#dc2626'], [1, '#991b1b'],
            ], '#dc2626');
            roundBox(-0.16, -0.32, 0.28, 0.50, 0.14, mittenGrad, '#7f1d1d', 0.015);
            roundBox(0.06, -0.06, 0.19, 0.12, 0.06, mittenGrad, '#7f1d1d', 0.015);
            roundBox(-0.19, 0.14, 0.34, 0.14, 0.05, '#fffdf7', '#cbd5e1', 0.015);
            // White snowflake pattern on mitten
            ctx.strokeStyle = '#fef2f2'; ctx.lineWidth = 0.018;
            for (let k = 0; k < 3; k++) {
                ctx.save(); ctx.translate(-0.02, -0.10); ctx.rotate((k * Math.PI) / 3);
                ctx.beginPath(); ctx.moveTo(-0.07, 0); ctx.lineTo(0.07, 0); ctx.stroke();
                ctx.restore();
            }
            break;
        }
        case 'xmas_robin_winter': {
            _holidayPineSprig(ctx, -0.26, 0.24, 1.38, 0.52);
            // Robin wings & back
            ctx.fillStyle = '#78350f';
            ctx.beginPath(); ctx.ellipse(-0.02, 0.02, 0.22, 0.16, -0.22, 0, Math.PI * 2); ctx.fill();
            ctx.beginPath(); ctx.moveTo(-0.18, 0.06); ctx.lineTo(-0.34, 0.16); ctx.lineTo(-0.28, 0.04); ctx.closePath(); ctx.fill();
            // Red breast
            circle(0.08, 0.04, 0.125, '#ea580c');
            // Head & beak
            circle(0.11, -0.11, 0.095, '#78350f');
            circle(0.14, -0.13, 0.02, '#0f172a');
            ctx.fillStyle = '#f59e0b';
            ctx.beginPath(); ctx.moveTo(0.19, -0.12); ctx.lineTo(0.30, -0.09); ctx.lineTo(0.19, -0.06); ctx.closePath(); ctx.fill();
            _holidayGlossyBerry(ctx, 0.18, 0.22, 0.036);
            _holidayGlossyBerry(ctx, 0.25, 0.20, 0.032);
            break;
        }
        case 'xmas_church_steeple': {
            ctx.strokeStyle = '#fde047'; ctx.lineWidth = 0.024;
            ctx.beginPath(); ctx.moveTo(0, -0.40); ctx.lineTo(0, -0.28); ctx.moveTo(-0.05, -0.35); ctx.lineTo(0.05, -0.35); ctx.stroke();
            ctx.fillStyle = '#b91c1c';
            ctx.beginPath(); ctx.moveTo(0, -0.28); ctx.lineTo(-0.12, -0.04); ctx.lineTo(0.12, -0.04); ctx.closePath(); ctx.fill();
            roundBox(-0.22, -0.04, 0.44, 0.36, 0.03, '#f8fafc');
            ctx.fillStyle = '#15803d';
            ctx.beginPath(); ctx.moveTo(-0.26, -0.04); ctx.lineTo(0, -0.18); ctx.lineTo(0.26, -0.04); ctx.closePath(); ctx.fill();
            // Glowing stained arch window
            ctx.fillStyle = _holidayRadGrad(ctx, 0, 0.14, 0.01, 0, 0.14, 0.12, [
                [0, '#fef9c3'], [0.6, '#f59e0b'], [1, '#b45309'],
            ], '#f59e0b');
            ctx.beginPath(); ctx.arc(0, 0.10, 0.075, Math.PI, 0); ctx.lineTo(0.075, 0.32); ctx.lineTo(-0.075, 0.32); ctx.closePath(); ctx.fill();
            break;
        }
        case 'xmas_north_pole_sign': {
            ctx.fillStyle = '#fffdf7'; ctx.fillRect(-0.045, -0.22, 0.09, 0.56);
            ctx.fillStyle = '#dc2626';
            for (let y = -0.18; y < 0.30; y += 0.12) ctx.fillRect(-0.045, y, 0.09, 0.055);
            circle(0, -0.26, 0.085, '#dc2626', '#fffdf7', 0.025);
            ctx.fillStyle = '#b45309';
            ctx.beginPath();
            ctx.moveTo(-0.26, -0.12); ctx.lineTo(0.20, -0.12); ctx.lineTo(0.32, -0.04); ctx.lineTo(0.20, 0.04); ctx.lineTo(-0.26, 0.04);
            ctx.closePath(); ctx.fill();
            ctx.strokeStyle = '#fde68a'; ctx.lineWidth = 0.015; ctx.stroke();
            break;
        }
        case 'xmas_carol_music': {
            circle(-0.14, 0.18, 0.085, '#facc15', '#92400e', 0.015);
            circle(0.14, 0.10, 0.085, '#facc15', '#92400e', 0.015);
            ctx.strokeStyle = '#facc15';
            ctx.lineWidth = 0.045;
            ctx.beginPath();
            ctx.moveTo(-0.07, 0.16); ctx.lineTo(-0.07, -0.20);
            ctx.lineTo(0.21, -0.28); ctx.lineTo(0.21, 0.08);
            ctx.stroke();
            _holidayVelvetBow(ctx, 0.06, -0.22, 0.72);
            _holidayHollyLeaf(ctx, -0.16, -0.20, -0.6, 0.65, false);
            break;
        }
        case 'xmas_cookie_star': {
            ctx.fillStyle = _holidayLinGrad(ctx, -0.25, -0.25, 0.25, 0.25, [
                [0, '#f59e0b'], [0.6, '#d97706'], [1, '#92400e'],
            ], '#d97706');
            _holidayStarPolygon(ctx, 0, 0, 5, 0.36, 0.16);
            ctx.fill();
            ctx.strokeStyle = '#fffdf7';
            ctx.lineWidth = 0.032;
            _holidayStarPolygon(ctx, 0, 0, 5, 0.26, 0.11);
            ctx.stroke();
            circle(0, -0.08, 0.025, '#ef4444');
            circle(-0.08, 0.04, 0.025, '#22c55e');
            circle(0.08, 0.04, 0.025, '#38bdf8');
            break;
        }
        case 'xmas_peace_dove_holly': {
            ctx.fillStyle = _holidayLinGrad(ctx, -0.25, -0.25, 0.20, 0.20, [
                [0, '#ffffff'], [1, '#e2e8f0'],
            ], '#ffffff');
            ctx.strokeStyle = '#64748b';
            ctx.lineWidth = 0.014;
            ctx.beginPath();
            ctx.moveTo(-0.18, 0.02);
            ctx.bezierCurveTo(-0.24, -0.26, 0.06, -0.34, 0.20, -0.16);
            ctx.bezierCurveTo(0.14, -0.02, 0.24, 0.08, 0.32, 0.06);
            ctx.bezierCurveTo(0.16, 0.24, -0.12, 0.24, -0.28, 0.14);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#f59e0b';
            ctx.beginPath(); ctx.moveTo(0.20, -0.14); ctx.lineTo(0.30, -0.12); ctx.lineTo(0.20, -0.08); ctx.closePath(); ctx.fill();
            _holidayPineSprig(ctx, 0.28, -0.10, 0.65, 0.20);
            _holidayGlossyBerry(ctx, 0.28, -0.08, 0.030);
            break;
        }
        case 'xmas_fairy_lights': {
            ctx.strokeStyle = '#14532d';
            ctx.lineWidth = 0.032;
            ctx.beginPath();
            ctx.moveTo(-0.38, -0.14);
            ctx.bezierCurveTo(-0.16, 0.06, 0.16, -0.18, 0.38, -0.04);
            ctx.stroke();
            const bulbs = [
                [-0.26, -0.03, '#ef4444', 'rgba(239,68,68,0.45)'],
                [-0.08, -0.02, '#fde047', 'rgba(253,224,71,0.52)'],
                [0.10, -0.08, '#22c55e', 'rgba(34,197,94,0.45)'],
                [0.27, -0.04, '#38bdf8', 'rgba(56,189,248,0.45)'],
            ];
            for (const [bx, by, cFill, cGlow] of bulbs) {
                circle(bx, by + 0.11, 0.14, cGlow);
                ctx.fillStyle = '#1e293b'; ctx.fillRect(bx - 0.03, by - 0.01, 0.06, 0.05);
                ctx.fillStyle = cFill;
                ctx.beginPath(); ctx.ellipse(bx, by + 0.12, 0.065, 0.095, 0, 0, Math.PI * 2); ctx.fill();
                circle(bx - 0.02, by + 0.09, 0.02, 'rgba(255,255,255,0.8)');
            }
            break;
        }
        case 'cardinal_feather':
        case 'cardinal_quill_gold':
        case 'amber_autumn_feather':
        case 'crimson_rose_feather':
        case 'frost_crystal_feather':
        case 'peacock_plumage':
        case 'dove_white_feather': {
            const palettes = {
                cardinal_feather: {
                    upper: [[0, '#5c1d16'], [0.42, '#8b2e20'], [0.80, '#b93827'], [1, '#df7857']],
                    lower: [[0, '#3a100c'], [0.5, '#681f16'], [1, '#9a2f22']],
                    outline: '#2e0d09',
                    rachis: '#2b0b07',
                    rachisSheen: '#f6d2be',
                    barb: 'rgba(253, 224, 206, 0.36)',
                    tipGlint: '#f5b895',
                },
                cardinal_quill_gold: {
                    upper: [[0, '#4a1811'], [0.45, '#82291d'], [0.84, '#b83726'], [1, '#d87a56']],
                    lower: [[0, '#320d09'], [0.55, '#5d1c13'], [1, '#8c281c']],
                    outline: '#2b0b08',
                    rachis: '#3d150e',
                    rachisSheen: '#fde68a',
                    barb: 'rgba(253, 230, 138, 0.34)',
                    tipGlint: '#fbbf24',
                    goldNib: true,
                },
                amber_autumn_feather: {
                    upper: [[0, '#5a2b0c'], [0.45, '#9a4714'], [0.82, '#d97706'], [1, '#fde68a']],
                    lower: [[0, '#421d08'], [0.55, '#78350f'], [1, '#b45309']],
                    outline: '#422006',
                    rachis: '#451a03',
                    rachisSheen: '#fef3c7',
                    barb: 'rgba(254, 243, 199, 0.35)',
                    tipGlint: '#fde047',
                },
                crimson_rose_feather: {
                    upper: [[0, '#500724'], [0.45, '#9f1239'], [0.82, '#e11d48'], [1, '#fda4af']],
                    lower: [[0, '#380519'], [0.55, '#881337'], [1, '#be123c']],
                    outline: '#4c0519',
                    rachis: '#4c0519',
                    rachisSheen: '#fde047',
                    barb: 'rgba(253, 224, 71, 0.42)',
                    tipGlint: '#fef08a',
                    goldVeins: true,
                },
                frost_crystal_feather: {
                    upper: [[0, '#075985'], [0.42, '#0284c7'], [0.78, '#7dd3fc'], [1, '#f8fafc']],
                    lower: [[0, '#0c4a6e'], [0.55, '#0369a1'], [1, '#38bdf8']],
                    outline: '#0c4a6e',
                    rachis: '#0369a1',
                    rachisSheen: '#ffffff',
                    barb: 'rgba(255, 255, 255, 0.56)',
                    tipGlint: '#e0f2fe',
                    frostGlints: true,
                },
                peacock_plumage: {
                    upper: [[0, '#064e3b'], [0.45, '#047857'], [0.82, '#14b8a6'], [1, '#99f6e4']],
                    lower: [[0, '#022c22'], [0.55, '#065f46'], [1, '#0d9488']],
                    outline: '#042f2e',
                    rachis: '#022c22',
                    rachisSheen: '#fde68a',
                    barb: 'rgba(167, 243, 208, 0.42)',
                    tipGlint: '#fde047',
                    peacockEye: true,
                },
                dove_white_feather: {
                    upper: [[0, '#cbd5e1'], [0.42, '#e2e8f0'], [0.78, '#f8fafc'], [1, '#ffffff']],
                    lower: [[0, '#94a3b8'], [0.55, '#cbd5e1'], [1, '#e0f2fe']],
                    outline: '#64748b',
                    rachis: '#d97706',
                    rachisSheen: '#fef9c3',
                    barb: 'rgba(255, 255, 255, 0.72)',
                    tipGlint: '#fde047',
                },
            };
            const pal = palettes[kind] || palettes.cardinal_feather;
            // Upper vane with subtle natural feather notches
            ctx.fillStyle = _holidayLinGrad(ctx, -0.26, 0.24, 0.38, -0.38, pal.upper, pal.upper[1][1]);
            ctx.strokeStyle = pal.outline;
            ctx.lineWidth = 0.016;
            ctx.beginPath();
            ctx.moveTo(-0.30, 0.26);
            ctx.bezierCurveTo(-0.32, 0.02, -0.20, -0.18, -0.02, -0.26);
            ctx.lineTo(-0.07, -0.17);
            ctx.lineTo(0.02, -0.28);
            ctx.bezierCurveTo(0.16, -0.38, 0.30, -0.44, 0.42, -0.42);
            ctx.bezierCurveTo(0.32, -0.24, 0.14, -0.06, -0.30, 0.26);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            // Lower vane
            ctx.fillStyle = _holidayLinGrad(ctx, -0.26, 0.26, 0.38, -0.36, pal.lower, pal.lower[1][1]);
            ctx.beginPath();
            ctx.moveTo(-0.28, 0.28);
            ctx.bezierCurveTo(-0.04, 0.24, 0.16, 0.12, 0.28, -0.04);
            ctx.lineTo(0.18, -0.04);
            ctx.lineTo(0.31, -0.09);
            ctx.bezierCurveTo(0.39, -0.20, 0.43, -0.33, 0.42, -0.42);
            ctx.bezierCurveTo(0.20, -0.18, -0.02, 0.04, -0.28, 0.28);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            // Fine feather barb texture & golden veins
            ctx.strokeStyle = pal.goldVeins ? 'rgba(253, 224, 71, 0.55)' : pal.barb;
            ctx.lineWidth = pal.goldVeins ? 0.012 : 0.010;
            for (let bi = 0; bi < 7; bi++) {
                const bx = -0.20 + bi * 0.082;
                const by = 0.18 - bi * 0.082;
                ctx.beginPath();
                ctx.moveTo(bx, by);
                ctx.quadraticCurveTo(bx - 0.03, by - 0.09, bx - 0.09, by - 0.15);
                ctx.moveTo(bx, by);
                ctx.quadraticCurveTo(bx + 0.09, by - 0.01, bx + 0.15, by - 0.06);
                ctx.stroke();
            }

            // Sculpted central rachis / quill spine down to (-0.43, 0.43)
            ctx.lineCap = 'round';
            ctx.strokeStyle = pal.rachis;
            ctx.lineWidth = 0.030;
            ctx.beginPath();
            ctx.moveTo(-0.42, 0.42);
            ctx.quadraticCurveTo(-0.06, 0.04, 0.36, -0.36);
            ctx.stroke();
            ctx.strokeStyle = pal.rachisSheen;
            ctx.lineWidth = 0.011;
            ctx.beginPath();
            ctx.moveTo(-0.36, 0.36);
            ctx.quadraticCurveTo(-0.04, 0.02, 0.34, -0.34);
            ctx.stroke();

            if (pal.goldNib) {
                // Engraved 24k gold nib + collar ferrule at (-0.43, 0.43)
                ctx.fillStyle = _holidayLinGrad(ctx, -0.45, 0.45, -0.26, 0.26, [
                    [0, '#fef08a'], [0.5, '#f59e0b'], [1, '#92400e'],
                ], '#f59e0b');
                ctx.strokeStyle = '#78350f';
                ctx.lineWidth = 0.013;
                ctx.beginPath();
                ctx.moveTo(-0.44, 0.44);
                ctx.lineTo(-0.39, 0.27);
                ctx.lineTo(-0.31, 0.35);
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
                ctx.strokeStyle = '#451a03';
                ctx.lineWidth = 0.008;
                ctx.beginPath(); ctx.moveTo(-0.44, 0.44); ctx.lineTo(-0.35, 0.35); ctx.stroke();
                circle(-0.35, 0.35, 0.016, '#451a03');
            }
            if (pal.peacockEye) {
                // Iridescent sapphire + violet + gold peacock ocellus
                ctx.fillStyle = _holidayRadGrad(ctx, 0.22, -0.22, 0.01, 0.22, -0.22, 0.14, [
                    [0, '#0f172a'], [0.35, '#1d4ed8'], [0.68, '#14b8a6'], [0.92, '#fde047'], [1, 'rgba(253,224,71,0)'],
                ], '#1d4ed8');
                ctx.beginPath();
                ctx.ellipse(0.22, -0.22, 0.12, 0.085, -0.78, 0, Math.PI * 2);
                ctx.fill();
                circle(0.22, -0.22, 0.038, '#1e1b4b', '#fde047', 0.010);
            }
            if (pal.frostGlints) {
                circle(0.18, -0.26, 0.028, '#ffffff');
                circle(-0.08, 0.02, 0.022, '#e0f2fe');
                circle(0.32, -0.34, 0.022, '#ffffff');
            }
            // Tip sheen highlight
            circle(0.36, -0.36, 0.024, pal.tipGlint);
            break;
        }
        case 'northern_cardinal': {
            // 🐦 Vivid Northern Cardinal perched on snow-dusted evergreen branch
            _holidayPineSprig(ctx, -0.32, 0.28, 1.32, 0.62);
            // Cardinal long scarlet tail feathers extending bottom-left
            ctx.fillStyle = _holidayLinGrad(ctx, -0.05, 0.08, -0.36, 0.32, [
                [0, '#b91c1c'], [1, '#6b1414'],
            ], '#991b1b');
            ctx.beginPath();
            ctx.moveTo(-0.04, 0.04);
            ctx.lineTo(-0.34, 0.30);
            ctx.lineTo(-0.24, 0.35);
            ctx.lineTo(0.02, 0.10);
            ctx.closePath();
            ctx.fill();
            // Rich scarlet body
            const bodyGrad = _holidayRadGrad(ctx, 0.06, -0.02, 0.02, 0.04, 0.02, 0.22, [
                [0, '#ef4444'], [0.65, '#dc2626'], [1, '#991b1b'],
            ], '#dc2626');
            ctx.fillStyle = bodyGrad;
            ctx.strokeStyle = '#7f1d1d';
            ctx.lineWidth = 0.015;
            ctx.beginPath();
            ctx.ellipse(0.04, 0.04, 0.19, 0.15, -0.35, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            // Reddish-brown layered primary wing feather (Signature Cardinal wing plumage!)
            ctx.fillStyle = _holidayLinGrad(ctx, -0.10, -0.04, 0.10, 0.14, [
                [0, '#9a3412'], [0.55, '#7c2d12'], [1, '#451a03'],
            ], '#7c2d12');
            ctx.beginPath();
            ctx.ellipse(-0.02, 0.04, 0.14, 0.085, -0.42, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#b91c1c';
            ctx.lineWidth = 0.012;
            ctx.stroke();
            // Iconic Cardinal head + raised tall scarlet crest
            ctx.fillStyle = '#dc2626';
            ctx.beginPath();
            ctx.arc(0.11, -0.14, 0.105, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.moveTo(0.02, -0.17);
            ctx.lineTo(-0.06, -0.37);
            ctx.lineTo(0.14, -0.22);
            ctx.closePath();
            ctx.fill();
            // Black cardinal face mask + eye + bright orange-coral conical beak
            ctx.fillStyle = '#111827';
            ctx.beginPath();
            ctx.ellipse(0.16, -0.13, 0.062, 0.055, 0, 0, Math.PI * 2);
            ctx.fill();
            circle(0.155, -0.148, 0.020, '#0f172a', '#ffffff', 0.008);
            circle(0.161, -0.154, 0.007, '#ffffff');
            ctx.fillStyle = _holidayLinGrad(ctx, 0.19, -0.16, 0.34, -0.12, [
                [0, '#fb923c'], [1, '#ea580c'],
            ], '#f97316');
            ctx.beginPath();
            ctx.moveTo(0.20, -0.175);
            ctx.lineTo(0.35, -0.125);
            ctx.lineTo(0.20, -0.085);
            ctx.closePath();
            ctx.fill();
            // Glossy red holly berries beneath branch
            _holidayGlossyBerry(ctx, 0.18, 0.24, 0.036);
            _holidayGlossyBerry(ctx, 0.25, 0.22, 0.030);
            break;
        }
        case 'golden_cross_3d_spin': {
            // Extruded Y-axis 3D spinning metallic gold Latin cross (FB reel 2073541946660889 / 122112000699541613 style)
            const theta = 0.36 + t * 1.15;
            const cosA = Math.cos(theta);
            const sinA = Math.sin(theta);
            const persp = 3.2;
            const proj = (x, y, z) => {
                const xr = x * cosA + z * sinA;
                const zr = -x * sinA + z * cosA;
                const pScale = persp / Math.max(0.6, persp - zr);
                return [xr * pScale, y * pScale];
            };
            const shadeColor = (nx, ny, nz, isSide) => {
                const rx = nx * cosA + nz * sinA;
                const rz = -nx * sinA + nz * cosA;
                const lum = Math.max(0, Math.min(1, rx * -0.45 + ny * -0.42 + rz * 0.78));
                if (isSide) {
                    const r = Math.round(146 + lum * 95);
                    const g = Math.round(82 + lum * 88);
                    const b = Math.round(8 + lum * 42);
                    return `rgb(${r},${g},${b})`;
                }
                const cTop = lum > 0.62 ? '#FFF7B2' : (lum > 0.38 ? '#FFE066' : '#FBBF24');
                const cMid = lum > 0.50 ? '#FFDB62' : '#F59E0B';
                const cBot = lum > 0.45 ? '#F59E0B' : '#B4690E';
                return [cTop, cMid, cBot];
            };
            const drawQuad = (pts3d, fillStyle, strokeStyle = null, lw = 0.008) => {
                const pts = pts3d.map(([x, y, z]) => proj(x, y, z));
                ctx.beginPath();
                ctx.moveTo(pts[0][0], pts[0][1]);
                ctx.lineTo(pts[1][0], pts[1][1]);
                ctx.lineTo(pts[2][0], pts[2][1]);
                ctx.lineTo(pts[3][0], pts[3][1]);
                ctx.closePath();
                if (Array.isArray(fillStyle)) {
                    ctx.fillStyle = _holidayLinGrad(ctx, 0, -0.42, 0, 0.42, [
                        [0, fillStyle[0]], [0.52, fillStyle[1]], [1, fillStyle[2]],
                    ], fillStyle[1]);
                } else {
                    ctx.fillStyle = fillStyle;
                }
                ctx.fill();
                if (strokeStyle) {
                    ctx.strokeStyle = strokeStyle;
                    ctx.lineWidth = lw;
                    ctx.stroke();
                }
            };
            const drawPrism = (x0, x1, y0, y1, z0, z1, skipLeft, skipRight) => {
                // Back & Front faces (outward normals +/- Z)
                if (cosA >= 0) {
                    drawQuad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], shadeColor(0, 0, 1, false));
                } else {
                    drawQuad([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], shadeColor(0, 0, -1, false));
                }
                // Left & Right side extruded bevel faces
                if (!skipLeft && sinA > 0.001) {
                    drawQuad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], shadeColor(-1, 0, 0, true), '#92400E', 0.006);
                }
                if (!skipRight && sinA < -0.001) {
                    drawQuad([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], shadeColor(1, 0, 0, true), '#92400E', 0.006);
                }
                // Subtle top horizontal gold cap chamfer
                drawQuad([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], '#FEF08A');
            };

            const vw = 0.076, hw = 0.305, d = 0.048;
            const yTop = -0.42, yBot = 0.42, armY0 = -0.21, armY1 = -0.06;
            ctx.save();
            ctx.shadowColor = 'rgba(245, 158, 11, 0.38)';
            ctx.shadowBlur = 0.08;
            if (sinA >= 0) {
                drawPrism(vw, hw, armY0, armY1, -d, d, true, false);
                drawPrism(-vw, vw, yTop, yBot, -d, d, false, false);
                drawPrism(-hw, -vw, armY0, armY1, -d, d, false, true);
            } else {
                drawPrism(-hw, -vw, armY0, armY1, -d, d, false, true);
                drawPrism(-vw, vw, yTop, yBot, -d, d, false, false);
                drawPrism(vw, hw, armY0, armY1, -d, d, true, false);
            }
            ctx.restore();
            break;
        }
        case 'us_patriotic_rose': {
            // 🌹 American Tricolor Patriotic Rose Bouquet w/ gentle sway & sparkles
            const sway = Math.sin(t * 2.6) * 0.06;
            ctx.save();
            ctx.rotate(sway);
            // Green stems & leaves
            ctx.strokeStyle = '#15803d';
            ctx.lineWidth = 0.032;
            ctx.beginPath();
            ctx.moveTo(0, 0.36); ctx.quadraticCurveTo(-0.04, 0.14, -0.14, -0.06);
            ctx.moveTo(0, 0.36); ctx.quadraticCurveTo(0.02, 0.12, 0.0, -0.18);
            ctx.moveTo(0, 0.36); ctx.quadraticCurveTo(0.08, 0.14, 0.17, -0.04);
            ctx.stroke();
            for (const [lx, ly, lr] of [[-0.12, 0.18, -0.7], [0.13, 0.19, 0.75]]) {
                ctx.save();
                ctx.translate(lx, ly); ctx.rotate(lr);
                ctx.fillStyle = '#22c55e';
                ctx.beginPath();
                ctx.ellipse(0, 0, 0.09, 0.042, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
            }
            const drawLayeredRose = (rx, ry, rRad, cOuter, cInner, cRim) => {
                ctx.save();
                ctx.translate(rx, ry);
                for (let k = 0; k < 5; k++) {
                    const a = (k * Math.PI * 2) / 5 + 0.2;
                    circle(Math.cos(a) * rRad * 0.38, Math.sin(a) * rRad * 0.38, rRad * 0.56, cOuter, cRim, 0.01);
                }
                circle(0, 0, rRad * 0.55, cInner, cRim, 0.01);
                ctx.strokeStyle = 'rgba(255,255,255,0.45)';
                ctx.lineWidth = 0.012;
                ctx.beginPath();
                ctx.arc(0, 0, rRad * 0.26, 0.3, Math.PI * 1.65);
                ctx.stroke();
                ctx.restore();
            };
            // Royal navy blue rose (left), pure ivory white rose (top), crimson red rose (right)
            drawLayeredRose(-0.16, -0.08, 0.135, '#1e3a8a', '#2563eb', '#172554');
            drawLayeredRose(0.16, -0.06, 0.135, '#be123c', '#f43f5e', '#881337');
            drawLayeredRose(0.0, -0.20, 0.155, '#e2e8f0', '#ffffff', '#94a3b8');
            // Golden ribbon bow at base
            _holidayVelvetBow(ctx, 0, 0.24, 0.78);
            const tw = 0.65 + 0.35 * Math.sin(t * 5.0);
            ctx.fillStyle = `rgba(253, 224, 71, ${tw.toFixed(2)})`;
            _holidayStarPolygon(ctx, -0.22, -0.26, 5, 0.048, 0.018, -Math.PI / 2);
            ctx.fill();
            _holidayStarPolygon(ctx, 0.24, -0.24, 5, 0.042, 0.016, -Math.PI / 2);
            ctx.fill();
            ctx.restore();
            break;
        }
        case 'us_texas_bluebonnet': {
            // 🪻 US Wildflower / Texas Bluebonnet cluster gently swaying
            const sway = Math.sin(t * 2.4) * 0.065;
            ctx.save();
            ctx.rotate(sway);
            ctx.strokeStyle = '#15803d';
            ctx.lineWidth = 0.026;
            ctx.beginPath();
            ctx.moveTo(0, 0.38); ctx.quadraticCurveTo(0.03, 0.12, 0, -0.28);
            ctx.moveTo(-0.08, 0.36); ctx.quadraticCurveTo(-0.14, 0.16, -0.18, -0.06);
            ctx.stroke();
            for (const [lx, ly, rot] of [[0.10, 0.22, 0.55], [-0.14, 0.24, -0.6]]) {
                ctx.save(); ctx.translate(lx, ly); ctx.rotate(rot);
                ctx.fillStyle = '#4ade80';
                ctx.beginPath(); ctx.ellipse(0, 0, 0.095, 0.032, 0, 0, Math.PI * 2); ctx.fill();
                ctx.restore();
            }
            const florets = [
                [0, -0.34, '#e0f2fe', 0.042], [-0.045, -0.27, '#60a5fa', 0.048], [0.045, -0.26, '#3b82f6', 0.048],
                [-0.065, -0.18, '#2563eb', 0.056], [0.065, -0.17, '#1d4ed8', 0.056], [0, -0.20, '#93c5fd', 0.045],
                [-0.075, -0.08, '#1e40af', 0.062], [0.075, -0.08, '#2563eb', 0.062], [0, -0.08, '#60a5fa', 0.05],
                [-0.065, 0.02, '#1e3a8a', 0.058], [0.065, 0.02, '#1d4ed8', 0.058],
                [-0.19, -0.08, '#3b82f6', 0.048], [-0.16, -0.01, '#1d4ed8', 0.052], [-0.17, -0.14, '#bfdbfe', 0.038],
            ];
            for (const [fx, fy, col, fr] of florets) {
                circle(fx, fy, fr, col, '#172554', 0.008);
                circle(fx + 0.006, fy - 0.008, fr * 0.35, 'rgba(255,255,255,0.65)');
            }
            ctx.restore();
            break;
        }
        case 'us_sunflower_liberty': {
            // 🌻 American Golden Sunflower w/ rotating warm corona & patriotic bow
            const rot = t * 0.35;
            ctx.strokeStyle = '#15803d';
            ctx.lineWidth = 0.034;
            ctx.beginPath();
            ctx.moveTo(0, 0.05); ctx.quadraticCurveTo(0.03, 0.24, -0.02, 0.42);
            ctx.stroke();
            ctx.save();
            ctx.translate(0, -0.08);
            ctx.rotate(rot);
            for (let i = 0; i < 16; i++) {
                ctx.save();
                ctx.rotate((i * Math.PI * 2) / 16);
                ctx.fillStyle = _holidayLinGrad(ctx, 0, -0.10, 0, -0.34, [
                    [0, '#f59e0b'], [0.65, '#facc15'], [1, '#fef08a'],
                ], '#facc15');
                ctx.beginPath();
                ctx.ellipse(0, -0.22, 0.044, 0.115, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
            }
            ctx.restore();
            circle(0, -0.08, 0.12, '#451a03', '#78350f', 0.014);
            circle(0, -0.08, 0.078, '#78350f');
            // Seed golden sparkles
            for (let i = 0; i < 6; i++) {
                const a = (i * Math.PI) / 3 + rot;
                circle(Math.cos(a) * 0.055, -0.08 + Math.sin(a) * 0.055, 0.012, '#fde047');
            }
            // Patriotic blue/red bow under bloom
            ctx.fillStyle = '#1e3a8a';
            ctx.beginPath(); ctx.ellipse(-0.08, 0.22, 0.075, 0.042, -0.3, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#dc2626';
            ctx.beginPath(); ctx.ellipse(0.08, 0.22, 0.075, 0.042, 0.3, 0, Math.PI * 2); ctx.fill();
            circle(0, 0.22, 0.028, '#facc15');
            break;
        }
        case 'us_dogwood_blossom': {
            // 🌸 American Dogwood 4-bract Blossom w/ soft spring shimmer
            const pulse = 1 + Math.sin(t * 2.5) * 0.035;
            ctx.save();
            ctx.scale(pulse, pulse);
            _holidayPineSprig(ctx, -0.18, 0.22, -0.7, 0.28);
            for (let i = 0; i < 4; i++) {
                ctx.save();
                ctx.rotate((i * Math.PI) / 2 + Math.PI / 4);
                ctx.fillStyle = _holidayLinGrad(ctx, 0, 0, 0, -0.36, [
                    [0, '#fef2f2'], [0.7, '#ffffff'], [1, '#fbcfe8'],
                ], '#ffffff');
                ctx.strokeStyle = '#f472b6';
                ctx.lineWidth = 0.012;
                ctx.beginPath();
                ctx.moveTo(0, 0);
                ctx.bezierCurveTo(-0.16, -0.08, -0.18, -0.32, -0.04, -0.35);
                ctx.lineTo(0, -0.31);
                ctx.lineTo(0.04, -0.35);
                ctx.bezierCurveTo(0.18, -0.32, 0.16, -0.08, 0, 0);
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
                ctx.restore();
            }
            circle(0, 0, 0.075, '#4ade80', '#16a34a', 0.012);
            for (let i = 0; i < 8; i++) {
                const a = (i * Math.PI) / 4;
                circle(Math.cos(a) * 0.05, Math.sin(a) * 0.05, 0.016, '#facc15');
            }
            ctx.restore();
            break;
        }
        case 'us_waving_flag': {
            // 🇺🇸 Animated Waving US Stars & Stripes Flag on Brass Pole
            const poleX = -0.34;
            ctx.strokeStyle = '#d4af37';
            ctx.lineWidth = 0.032;
            ctx.beginPath(); ctx.moveTo(poleX, -0.38); ctx.lineTo(poleX, 0.42); ctx.stroke();
            circle(poleX, -0.40, 0.042, '#fde047', '#92400e', 0.012);
            const flagW = 0.68, flagH = 0.42, topY = -0.34, strips = 18;
            for (let s = 0; s < strips; s++) {
                const u0 = s / strips, u1 = (s + 1) / strips;
                const x0 = poleX + 0.02 + u0 * flagW;
                const x1 = poleX + 0.02 + u1 * flagW;
                const wy0 = Math.sin(u0 * 4.5 - t * 5.2) * 0.036 * u0;
                const wy1 = Math.sin(u1 * 4.5 - t * 5.2) * 0.036 * u1;
                for (let stripe = 0; stripe < 7; stripe++) {
                    const yA = topY + (stripe / 7) * flagH;
                    const yB = topY + ((stripe + 1) / 7) * flagH;
                    ctx.fillStyle = stripe % 2 === 0 ? '#dc2626' : '#f8fafc';
                    ctx.beginPath();
                    ctx.moveTo(x0, yA + wy0);
                    ctx.lineTo(x1 + 0.004, yA + wy1);
                    ctx.lineTo(x1 + 0.004, yB + wy1);
                    ctx.lineTo(x0, yB + wy0);
                    ctx.closePath();
                    ctx.fill();
                }
                if (u0 < 0.44) {
                    const cBot = topY + flagH * (4 / 7);
                    ctx.fillStyle = '#1e3a8a';
                    ctx.beginPath();
                    ctx.moveTo(x0, topY + wy0);
                    ctx.lineTo(x1 + 0.004, topY + wy1);
                    ctx.lineTo(x1 + 0.004, cBot + wy1);
                    ctx.lineTo(x0, cBot + wy0);
                    ctx.closePath();
                    ctx.fill();
                }
            }
            // Stars inside navy canton
            ctx.fillStyle = '#ffffff';
            for (const [sx, sy] of [[0.11, -0.26], [0.21, -0.26], [0.16, -0.19], [0.11, -0.13], [0.21, -0.13]]) {
                const wy = Math.sin((sx / flagW) * 4.5 - t * 5.2) * 0.024;
                _holidayStarPolygon(ctx, poleX + sx, sy + wy, 5, 0.024, 0.010, -Math.PI / 2);
                ctx.fill();
            }
            break;
        }
        case 'us_flag_heart': {
            // 🇺🇸 Heart Shaped US Flag Emblem w/ gentle pulse & orbit stars
            const beat = 1 + 0.055 * Math.sin(t * 4.2);
            ctx.save();
            ctx.scale(beat, beat);
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(0, 0.34);
            ctx.bezierCurveTo(-0.42, 0.08, -0.44, -0.34, -0.16, -0.34);
            ctx.bezierCurveTo(-0.04, -0.34, 0, -0.24, 0, -0.20);
            ctx.bezierCurveTo(0, -0.24, 0.04, -0.34, 0.16, -0.34);
            ctx.bezierCurveTo(0.44, -0.34, 0.42, 0.08, 0, 0.34);
            ctx.closePath();
            if (typeof ctx.clip === 'function') {
                ctx.clip();
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(-0.45, -0.40, 0.90, 0.80);
                for (let i = 0; i < 7; i += 2) {
                    ctx.fillStyle = '#dc2626';
                    ctx.fillRect(-0.45, -0.36 + i * 0.105, 0.90, 0.058);
                }
                ctx.fillStyle = '#1e3a8a';
                ctx.fillRect(-0.45, -0.38, 0.44, 0.38);
            } else {
                ctx.fillStyle = '#f8fafc';
                ctx.fill();
                for (let i = 0; i < 6; i += 2) {
                    ctx.fillStyle = '#dc2626';
                    ctx.fillRect(-0.28, -0.22 + i * 0.085, 0.56, 0.05);
                }
                ctx.fillStyle = '#1e3a8a';
                ctx.fillRect(-0.28, -0.24, 0.27, 0.23);
            }
            ctx.fillStyle = '#ffffff';
            for (const [sx, sy] of [[-0.24, -0.24], [-0.11, -0.24], [-0.18, -0.15], [-0.26, -0.08], [-0.10, -0.08]]) {
                _holidayStarPolygon(ctx, sx, sy, 5, 0.032, 0.014, -Math.PI / 2);
                ctx.fill();
            }
            ctx.restore();
            ctx.strokeStyle = '#facc15';
            ctx.lineWidth = 0.026;
            ctx.beginPath();
            ctx.moveTo(0, 0.34);
            ctx.bezierCurveTo(-0.42, 0.08, -0.44, -0.34, -0.16, -0.34);
            ctx.bezierCurveTo(-0.04, -0.34, 0, -0.24, 0, -0.20);
            ctx.bezierCurveTo(0, -0.24, 0.04, -0.34, 0.16, -0.34);
            ctx.bezierCurveTo(0.44, -0.34, 0.42, 0.08, 0, 0.34);
            ctx.closePath();
            ctx.stroke();
            ctx.restore();
            break;
        }
        case 'canada_maple_flag': {
            // 🇨🇦 Animated Waving Canadian Maple Leaf Flag
            const poleX = -0.34;
            ctx.strokeStyle = '#cbd5e1';
            ctx.lineWidth = 0.030;
            ctx.beginPath(); ctx.moveTo(poleX, -0.38); ctx.lineTo(poleX, 0.42); ctx.stroke();
            circle(poleX, -0.40, 0.038, '#facc15', '#92400e', 0.010);
            const flagW = 0.68, flagH = 0.42, topY = -0.34, strips = 18;
            for (let s = 0; s < strips; s++) {
                const u0 = s / strips, u1 = (s + 1) / strips;
                const x0 = poleX + 0.02 + u0 * flagW;
                const x1 = poleX + 0.02 + u1 * flagW;
                const wy0 = Math.sin(u0 * 4.5 - t * 5.2) * 0.036 * u0;
                const wy1 = Math.sin(u1 * 4.5 - t * 5.2) * 0.036 * u1;
                ctx.fillStyle = (u0 < 0.25 || u0 >= 0.75) ? '#dc2626' : '#ffffff';
                ctx.beginPath();
                ctx.moveTo(x0, topY + wy0);
                ctx.lineTo(x1 + 0.004, topY + wy1);
                ctx.lineTo(x1 + 0.004, topY + flagH + wy1);
                ctx.lineTo(x0, topY + flagH + wy0);
                ctx.closePath();
                ctx.fill();
            }
            const midY = topY + flagH * 0.5 + Math.sin(2.25 - t * 5.2) * 0.018;
            ctx.save();
            ctx.translate(poleX + 0.02 + flagW * 0.5, midY);
            ctx.scale(0.16, 0.16);
            ctx.fillStyle = '#dc2626';
            ctx.beginPath();
            ctx.moveTo(0, -0.82); ctx.lineTo(0.20, -0.42); ctx.lineTo(0.55, -0.52);
            ctx.lineTo(0.42, -0.10); ctx.lineTo(0.76, 0.04); ctx.lineTo(0.45, 0.32);
            ctx.lineTo(0.50, 0.54); ctx.lineTo(0.10, 0.44); ctx.lineTo(0.06, 0.85);
            ctx.lineTo(-0.06, 0.85); ctx.lineTo(-0.10, 0.44); ctx.lineTo(-0.50, 0.54);
            ctx.lineTo(-0.45, 0.32); ctx.lineTo(-0.76, 0.04); ctx.lineTo(-0.42, -0.10);
            ctx.lineTo(-0.55, -0.52); ctx.lineTo(-0.20, -0.42);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
            break;
        }
        case 'us_canada_friendship_flags': {
            // Crossed US & Canada Flags w/ wave shimmer
            const drawMiniFlag = (dir, isCanada) => {
                ctx.save();
                ctx.rotate(dir * 0.42 + Math.sin(t * 3.8 + dir) * 0.04);
                ctx.strokeStyle = '#eab308';
                ctx.lineWidth = 0.024;
                ctx.beginPath(); ctx.moveTo(0, -0.34); ctx.lineTo(0, 0.36); ctx.stroke();
                const fw = 0.34 * dir;
                if (isCanada) {
                    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, -0.32, fw, 0.22);
                    ctx.fillStyle = '#dc2626'; ctx.fillRect(0, -0.32, fw * 0.25, 0.22); ctx.fillRect(fw * 0.75, -0.32, fw * 0.25, 0.22);
                    circle(fw * 0.5, -0.21, 0.048, '#dc2626');
                } else {
                    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, -0.32, fw, 0.22);
                    for (let i = 0; i < 4; i += 2) {
                        ctx.fillStyle = '#dc2626'; ctx.fillRect(0, -0.32 + i * 0.055, fw, 0.032);
                    }
                    ctx.fillStyle = '#1e3a8a'; ctx.fillRect(0, -0.32, fw * 0.45, 0.12);
                }
                ctx.restore();
            };
            drawMiniFlag(-1, false);
            drawMiniFlag(1, true);
            circle(0, 0.16, 0.052, '#facc15', '#92400e', 0.014);
            break;
        }
        case 'canada_harvest_turkey': {
            // 🦃 Animated Canadian Harvest Turkey w/ fanned maple tail bob & blink
            const tailSway = Math.sin(t * 3.5) * 0.05;
            const blink = Math.sin(t * 2.2) > 0.94;
            ctx.save();
            ctx.rotate(tailSway);
            const fanColors = ['#b91c1c', '#d97706', '#eab308', '#c2410c', '#991b1b', '#f59e0b', '#b91c1c'];
            for (let i = 0; i < fanColors.length; i++) {
                ctx.save();
                ctx.rotate((i - 3) * 0.34);
                ctx.fillStyle = fanColors[i];
                ctx.strokeStyle = '#451a03';
                ctx.lineWidth = 0.012;
                ctx.beginPath();
                ctx.ellipse(0, -0.18, 0.068, 0.20, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
                circle(0, -0.33, 0.025, '#fef08a');
                ctx.restore();
            }
            ctx.restore();
            // Plump mahogany body
            ctx.fillStyle = _holidayRadGrad(ctx, 0, 0.08, 0.02, 0, 0.08, 0.20, [
                [0, '#b45309'], [0.65, '#78350f'], [1, '#451a03'],
            ], '#78350f');
            ctx.beginPath(); ctx.ellipse(0, 0.10, 0.19, 0.16, 0, 0, Math.PI * 2); ctx.fill();
            // Neck & head
            ctx.fillStyle = '#92400e';
            ctx.beginPath(); ctx.ellipse(0.0, -0.08, 0.082, 0.11, 0, 0, Math.PI * 2); ctx.fill();
            circle(0, -0.17, 0.075, '#78350f', '#451a03', 0.01);
            // Red wattle & golden beak
            ctx.fillStyle = '#dc2626';
            ctx.beginPath(); ctx.ellipse(-0.025, -0.10, 0.022, 0.048, 0.15, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#facc15';
            ctx.beginPath(); ctx.moveTo(-0.03, -0.17); ctx.lineTo(0.06, -0.14); ctx.lineTo(-0.03, -0.11); ctx.closePath(); ctx.fill();
            // Eyes
            if (blink) {
                ctx.strokeStyle = '#111827'; ctx.lineWidth = 0.014;
                ctx.beginPath(); ctx.moveTo(-0.055, -0.19); ctx.lineTo(-0.02, -0.19); ctx.moveTo(0.02, -0.19); ctx.lineTo(0.055, -0.19); ctx.stroke();
            } else {
                circle(-0.038, -0.195, 0.018, '#ffffff'); circle(-0.035, -0.195, 0.009, '#0f172a');
                circle(0.038, -0.195, 0.018, '#ffffff'); circle(0.035, -0.195, 0.009, '#0f172a');
            }
            // Canadian maple accent & claws
            ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 0.022;
            ctx.beginPath(); ctx.moveTo(-0.08, 0.25); ctx.lineTo(-0.08, 0.34); ctx.moveTo(0.08, 0.25); ctx.lineTo(0.08, 0.34); ctx.stroke();
            circle(-0.18, 0.14, 0.042, '#dc2626');
            circle(0.18, 0.14, 0.042, '#dc2626');
            break;
        }
        case 'roast_turkey_feast': {
            // 🍗 Golden Roast Turkey Platter w/ rising warm steam animation
            const steamWave = Math.sin(t * 4.2) * 0.035;
            // Porcelain serving platter
            ctx.fillStyle = '#e2e8f0'; ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 0.014;
            ctx.beginPath(); ctx.ellipse(0, 0.22, 0.38, 0.11, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.fillStyle = '#ffffff';
            ctx.beginPath(); ctx.ellipse(0, 0.20, 0.32, 0.08, 0, 0, Math.PI * 2); ctx.fill();
            // Crisp herbs & cranberries on rim
            circle(-0.22, 0.20, 0.026, '#16a34a'); circle(0.22, 0.20, 0.026, '#dc2626');
            circle(0.17, 0.23, 0.022, '#16a34a'); circle(-0.16, 0.23, 0.022, '#dc2626');
            // Caramelized golden-brown roast turkey body
            ctx.fillStyle = _holidayRadGrad(ctx, -0.04, 0.02, 0.02, 0, 0.08, 0.24, [
                [0, '#f59e0b'], [0.55, '#c2410c'], [1, '#7c2d12'],
            ], '#c2410c');
            ctx.beginPath(); ctx.ellipse(-0.02, 0.08, 0.23, 0.14, -0.05, 0, Math.PI * 2); ctx.fill();
            // Drumstick bone & frill
            ctx.fillStyle = '#d97706';
            ctx.beginPath(); ctx.ellipse(0.18, 0.04, 0.09, 0.052, -0.42, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = '#fffbeb'; ctx.lineWidth = 0.032;
            ctx.beginPath(); ctx.moveTo(0.24, -0.01); ctx.lineTo(0.32, -0.06); ctx.stroke();
            circle(0.33, -0.06, 0.028, '#fffbeb');
            // Animated rising steam curls
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)'; ctx.lineWidth = 0.018;
            for (const sx of [-0.10, 0.02, 0.14]) {
                ctx.beginPath();
                ctx.moveTo(sx, -0.08);
                ctx.quadraticCurveTo(sx + steamWave, -0.18, sx - steamWave, -0.28);
                ctx.stroke();
            }
            break;
        }
        case 'xmas_nutcracker_soldier': {
            // 💂 Christmas Nutcracker Guard w/ subtle rhythmic jaw salute
            const jaw = Math.abs(Math.sin(t * 4.5)) * 0.028;
            roundBox(-0.15, -0.36, 0.30, 0.18, 0.04, '#1e293b', '#facc15', 0.016);
            roundBox(-0.17, -0.21, 0.34, 0.04, 0.01, '#facc15');
            circle(0, -0.27, 0.035, '#fde047');
            // Peach face + pink cheeks
            roundBox(-0.13, -0.17, 0.26, 0.20, 0.05, '#fed7aa', '#9a3412', 0.012);
            circle(-0.075, -0.08, 0.024, '#f87171');
            circle(0.075, -0.08, 0.024, '#f87171');
            circle(-0.055, -0.115, 0.016, '#0f172a');
            circle(0.055, -0.115, 0.016, '#0f172a');
            // White mustache & animated jaw teeth
            ctx.fillStyle = '#ffffff';
            ctx.beginPath(); ctx.ellipse(-0.05, -0.045, 0.055, 0.02, -0.2, 0, Math.PI * 2); ctx.fill();
            ctx.beginPath(); ctx.ellipse(0.05, -0.045, 0.055, 0.02, 0.2, 0, Math.PI * 2); ctx.fill();
            roundBox(-0.06, -0.01 + jaw, 0.12, 0.055, 0.01, '#ffffff', '#1e293b', 0.01);
            // Red royal tunic & golden epaulets
            roundBox(-0.16, 0.06, 0.32, 0.26, 0.03, '#dc2626', '#7f1d1d', 0.014);
            circle(-0.16, 0.10, 0.045, '#facc15'); circle(0.16, 0.10, 0.045, '#facc15');
            ctx.fillStyle = '#1e293b'; ctx.fillRect(-0.16, 0.24, 0.32, 0.045);
            roundBox(-0.04, 0.235, 0.08, 0.055, 0.01, '#fde047');
            break;
        }
        case 'xmas_carousel_ornament': {
            // Twin swaying golden Christmas bells under arched pine swag
            const swing = Math.sin(t * 3.8) * 0.12;
            _holidayPineSprig(ctx, -0.02, -0.18, -0.95, 0.34);
            _holidayPineSprig(ctx, 0.02, -0.18, 0.95, 0.34);
            _holidayGoldBellBody(ctx, -0.13, 0.10, 0.88, 0.18 + swing);
            _holidayGoldBellBody(ctx, 0.13, 0.10, 0.88, -0.18 - swing);
            _holidayVelvetBow(ctx, 0, -0.18, 0.96);
            _holidayGlossyBerry(ctx, -0.06, -0.11, 0.034);
            _holidayGlossyBerry(ctx, 0.06, -0.11, 0.034);
            break;
        }
        case 'golden_cross_halo_rays': {
            // ✨✝️ Pulsing Divine Light Rays + Luxury Metallic Gold Cross
            const pulse = 0.88 + 0.12 * Math.sin(t * 3.2);
            ctx.save();
            ctx.rotate(t * 0.28);
            for (let i = 0; i < 12; i++) {
                ctx.save();
                ctx.rotate((i * Math.PI) / 6);
                const rayGrad = _holidayLinGrad(ctx, 0, 0, 0, -0.44 * pulse, [
                    [0, 'rgba(253, 224, 71, 0.65)'], [1, 'rgba(253, 224, 71, 0)'],
                ], 'rgba(253, 224, 71, 0.35)');
                ctx.fillStyle = rayGrad;
                ctx.beginPath();
                ctx.moveTo(-0.022, 0); ctx.lineTo(0.022, 0);
                ctx.lineTo(0.008, -0.44 * pulse); ctx.lineTo(-0.008, -0.44 * pulse);
                ctx.closePath();
                ctx.fill();
                ctx.restore();
            }
            ctx.restore();
            circle(0, -0.06, 0.24 * pulse, 'rgba(254, 240, 138, 0.24)');
            const gold = _holidayLinGrad(ctx, -0.16, -0.34, 0.18, 0.36, [
                [0, '#fef9c3'], [0.42, '#facc15'], [0.8, '#d97706'], [1, '#92400e'],
            ], '#facc15');
            roundBox(-0.065, -0.34, 0.13, 0.68, 0.028, gold, '#fffbeb', 0.014);
            roundBox(-0.23, -0.17, 0.46, 0.12, 0.028, gold, '#fffbeb', 0.014);
            // Specular highlight center
            ctx.strokeStyle = 'rgba(255,255,255,0.65)';
            ctx.lineWidth = 0.014;
            ctx.beginPath();
            ctx.moveTo(-0.028, -0.30); ctx.lineTo(-0.028, 0.30);
            ctx.stroke();
            break;
        }
        case 'golden_cross_dove_bloom': {
            // 🕊️✝️ Golden Cross crowned with fluttering white dove & olive leaves
            const flap = Math.sin(t * 7.2) * 0.25;
            const gold = _holidayLinGrad(ctx, -0.15, -0.25, 0.15, 0.35, [
                [0, '#fef08a'], [0.5, '#eab308'], [1, '#a16207'],
            ], '#eab308');
            roundBox(-0.055, -0.24, 0.11, 0.58, 0.024, gold, '#fef9c3', 0.012);
            roundBox(-0.20, -0.09, 0.40, 0.105, 0.024, gold, '#fef9c3', 0.012);
            // Tiny hovering white dove at cross crown
            ctx.save();
            ctx.translate(0, -0.25 + Math.sin(t * 3.6) * 0.02);
            ctx.save();
            ctx.rotate(-0.2 + flap);
            ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 0.01;
            ctx.beginPath(); ctx.ellipse(-0.09, -0.05, 0.11, 0.048, -0.3, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.restore();
            ctx.save();
            ctx.rotate(0.2 - flap);
            ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 0.01;
            ctx.beginPath(); ctx.ellipse(0.09, -0.05, 0.11, 0.048, 0.3, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.restore();
            circle(0, -0.02, 0.055, '#ffffff', '#cbd5e1', 0.01);
            circle(0.032, -0.03, 0.008, '#0f172a');
            ctx.restore();
            break;
        }
        case 'cardinal_smile':
        case 'cardinal_pray':
        case 'cardinal_cry':
        case 'cardinal_sing': {
            // 🐦 Expressive Animated Northern Cardinals (Smile / Pray / Cry / Sing)
            const bounce = Math.sin(t * 5.2) * (kind === 'cardinal_cry' ? 0.012 : 0.028);
            const tilt = kind === 'cardinal_cry'
                ? (0.08 + Math.sin(t * 3.0) * 0.035)
                : Math.sin(t * 3.5) * 0.045;
            ctx.save();
            ctx.translate(0, bounce);
            ctx.rotate(tilt);

            // Halo glow above praying cardinal
            if (kind === 'cardinal_pray') {
                const haloGlow = 0.72 + 0.28 * Math.sin(t * 3.6);
                ctx.save();
                ctx.strokeStyle = `rgba(253, 224, 71, ${haloGlow.toFixed(2)})`;
                ctx.lineWidth = 0.026;
                ctx.beginPath();
                ctx.ellipse(0.04, -0.34, 0.14, 0.042, 0, 0, Math.PI * 2);
                ctx.stroke();
                ctx.restore();
            }

            // Pine perch behind body
            _holidayPineSprig(ctx, -0.26, 0.28, 1.35, 0.44);

            // Long scarlet tail feathers (wag smoothly!)
            ctx.save();
            ctx.translate(-0.08, 0.08);
            ctx.rotate(Math.sin(t * 6.0) * 0.08);
            ctx.fillStyle = '#991b1b';
            ctx.beginPath();
            ctx.moveTo(0, 0); ctx.lineTo(-0.24, 0.24); ctx.lineTo(-0.14, 0.28); ctx.lineTo(0.04, 0.04);
            ctx.closePath();
            ctx.fill();
            ctx.restore();

            // Plump scarlet body
            ctx.fillStyle = _holidayRadGrad(ctx, 0.02, 0.02, 0.02, 0.02, 0.04, 0.24, [
                [0, '#ef4444'], [0.65, '#dc2626'], [1, '#991b1b'],
            ], '#dc2626');
            ctx.strokeStyle = '#7f1d1d';
            ctx.lineWidth = 0.015;
            ctx.beginPath();
            ctx.ellipse(0.0, 0.06, 0.19, 0.17, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();

            // Head & expressive Scarlet crest
            circle(0.02, -0.14, 0.135, '#dc2626', '#7f1d1d', 0.014);
            ctx.fillStyle = '#dc2626';
            ctx.beginPath();
            ctx.moveTo(-0.06, -0.22);
            ctx.lineTo(-0.12 + Math.sin(t * 5) * 0.015, -0.36);
            ctx.lineTo(0.05, -0.26);
            ctx.closePath();
            ctx.fill();

            // Cardinal black mask around face
            ctx.fillStyle = '#111827';
            ctx.beginPath();
            ctx.ellipse(0.055, -0.125, 0.095, 0.072, 0, 0, Math.PI * 2);
            ctx.fill();

            // Mood-specific eyes & cheeks & beak & wings!
            if (kind === 'cardinal_smile') {
                // Happy smiling crescent eyes + warm rosy blush
                circle(-0.025, -0.095, 0.032, 'rgba(251, 113, 133, 0.72)');
                circle(0.115, -0.095, 0.032, 'rgba(251, 113, 133, 0.72)');
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 0.018;
                ctx.beginPath();
                ctx.arc(0.01, -0.145, 0.026, Math.PI * 1.12, Math.PI * 1.88);
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(0.10, -0.145, 0.026, Math.PI * 1.12, Math.PI * 1.88);
                ctx.stroke();
                // Happy waving wings
                const flap = Math.sin(t * 8.0) * 0.18;
                ctx.save(); ctx.translate(-0.16, 0.02); ctx.rotate(-0.4 + flap);
                ctx.fillStyle = '#9a3412'; ctx.beginPath(); ctx.ellipse(0, 0, 0.09, 0.045, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
                ctx.save(); ctx.translate(0.16, 0.02); ctx.rotate(0.4 - flap);
                ctx.fillStyle = '#9a3412'; ctx.beginPath(); ctx.ellipse(0, 0, 0.09, 0.045, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
            } else if (kind === 'cardinal_pray') {
                // Peaceful closed downward crescent eyes + folded wings pressed together in prayer!
                ctx.strokeStyle = '#fde68a';
                ctx.lineWidth = 0.016;
                ctx.beginPath();
                ctx.arc(0.01, -0.155, 0.024, 0.2, Math.PI - 0.2);
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(0.10, -0.155, 0.024, 0.2, Math.PI - 0.2);
                ctx.stroke();
                // Folded wings touching in front breast
                ctx.fillStyle = '#9a3412'; ctx.strokeStyle = '#7f1d1d'; ctx.lineWidth = 0.012;
                ctx.beginPath(); ctx.ellipse(-0.045, 0.07, 0.055, 0.10, 0.35, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
                ctx.beginPath(); ctx.ellipse(0.065, 0.07, 0.055, 0.10, -0.35, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            } else if (kind === 'cardinal_cry') {
                // Tender sad eyes + animated shimmering falling teardrops
                circle(0.01, -0.145, 0.024, '#ffffff'); circle(0.014, -0.145, 0.012, '#0f172a');
                circle(0.10, -0.145, 0.024, '#ffffff'); circle(0.096, -0.145, 0.012, '#0f172a');
                const tearDropY = (t * 0.22) % 0.14;
                const drawTear = (tx, ty) => {
                    ctx.fillStyle = '#7dd3fc';
                    ctx.beginPath();
                    ctx.moveTo(tx, ty - 0.025);
                    ctx.quadraticCurveTo(tx + 0.025, ty + 0.015, tx, ty + 0.032);
                    ctx.quadraticCurveTo(tx - 0.025, ty + 0.015, tx, ty - 0.025);
                    ctx.fill();
                    circle(tx - 0.006, ty + 0.005, 0.006, '#ffffff');
                };
                drawTear(-0.01, -0.09 + tearDropY);
                drawTear(0.12, -0.09 + ((tearDropY + 0.06) % 0.14));
                ctx.fillStyle = '#9a3412';
                ctx.beginPath(); ctx.ellipse(-0.14, 0.08, 0.05, 0.09, -0.25, 0, Math.PI * 2); ctx.fill();
            } else {
                // cardinal_sing: cheerful eye + floating golden music notes!
                circle(0.06, -0.148, 0.022, '#ffffff'); circle(0.065, -0.148, 0.011, '#0f172a');
                ctx.fillStyle = '#9a3412';
                ctx.beginPath(); ctx.ellipse(-0.08, 0.06, 0.11, 0.065, -0.35 + Math.sin(t * 9) * 0.12, 0, Math.PI * 2); ctx.fill();
                const ny = -0.26 - ((t * 0.14) % 0.12);
                circle(0.24, ny, 0.026, '#facc15', '#92400e', 0.008);
                ctx.strokeStyle = '#facc15'; ctx.lineWidth = 0.016;
                ctx.beginPath(); ctx.moveTo(0.26, ny); ctx.lineTo(0.26, ny - 0.08); ctx.lineTo(0.32, ny - 0.06); ctx.stroke();
            }

            // Conical coral-orange beak (open slightly for singing, smiling curve for smile)
            ctx.fillStyle = '#fb923c'; ctx.strokeStyle = '#c2410c'; ctx.lineWidth = 0.01;
            if (kind === 'cardinal_sing') {
                const open = 0.02 + Math.abs(Math.sin(t * 7)) * 0.03;
                ctx.beginPath(); ctx.moveTo(0.08, -0.13); ctx.lineTo(0.20, -0.14 - open); ctx.lineTo(0.08, -0.10); ctx.closePath(); ctx.fill();
                ctx.beginPath(); ctx.moveTo(0.08, -0.10); ctx.lineTo(0.19, -0.07 + open); ctx.lineTo(0.08, -0.08); ctx.closePath(); ctx.fill();
            } else {
                ctx.beginPath(); ctx.moveTo(0.07, -0.135); ctx.lineTo(0.165, -0.11); ctx.lineTo(0.07, -0.085); ctx.closePath(); ctx.fill(); ctx.stroke();
            }
            ctx.restore();
            break;
        }
        case 'gentle_lamb_halo':
        case 'shepherd_lamb_heart': {
            // 🐑 Fluffy Gentle Little Lamb w/ animated ear wiggle, tail wag, blink & halo/heart
            const bob = Math.sin(t * 3.4) * 0.024;
            const earWag = Math.sin(t * 4.5) * 0.12;
            const blink = Math.sin(t * 2.1) > 0.94;
            ctx.save();
            ctx.translate(0, bob);

            if (kind === 'gentle_lamb_halo') {
                const haloA = 0.72 + 0.28 * Math.sin(t * 3.4);
                ctx.strokeStyle = `rgba(253, 224, 71, ${haloA.toFixed(2)})`;
                ctx.lineWidth = 0.026;
                ctx.beginPath(); ctx.ellipse(-0.08, -0.32, 0.13, 0.038, 0, 0, Math.PI * 2); ctx.stroke();
            }
            // Four slender warm hooves
            ctx.fillStyle = '#78350f';
            roundBox(-0.14, 0.18, 0.055, 0.15, 0.02, '#92400e');
            roundBox(-0.04, 0.18, 0.055, 0.15, 0.02, '#78350f');
            roundBox(0.08, 0.18, 0.055, 0.15, 0.02, '#92400e');
            roundBox(0.17, 0.18, 0.055, 0.15, 0.02, '#78350f');
            // Wagging puff tail
            circle(0.24, 0.04 + Math.sin(t * 9) * 0.025, 0.065, '#f8fafc', '#cbd5e1', 0.012);
            // Fluffy cloud wool puffs
            for (const [wx, wy, wr] of [
                [-0.08, 0.04, 0.13], [0.04, 0.02, 0.15], [0.16, 0.05, 0.13],
                [-0.02, 0.13, 0.12], [0.10, 0.13, 0.12], [-0.14, 0.12, 0.10],
            ]) {
                circle(wx, wy, wr, '#ffffff', '#e2e8f0', 0.01);
            }
            // Floppy ears
            ctx.save(); ctx.translate(-0.22, -0.14); ctx.rotate(-0.4 - earWag);
            ctx.fillStyle = '#fef3c7'; ctx.strokeStyle = '#d97706'; ctx.lineWidth = 0.012;
            ctx.beginPath(); ctx.ellipse(0, 0, 0.09, 0.042, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.restore();
            ctx.save(); ctx.translate(-0.02, -0.14); ctx.rotate(0.4 + earWag);
            ctx.fillStyle = '#fef3c7'; ctx.strokeStyle = '#d97706'; ctx.lineWidth = 0.012;
            ctx.beginPath(); ctx.ellipse(0, 0, 0.09, 0.042, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.restore();
            // Sweet cream face
            ctx.fillStyle = '#fef3c7'; ctx.strokeStyle = '#d97706'; ctx.lineWidth = 0.014;
            ctx.beginPath(); ctx.ellipse(-0.12, -0.07, 0.115, 0.105, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            // Fluffy wool crown bang on forehead
            for (const [hx, hy] of [[-0.17, -0.16], [-0.12, -0.185], [-0.07, -0.16]]) {
                circle(hx, hy, 0.052, '#ffffff');
            }
            circle(-0.18, -0.04, 0.024, 'rgba(251, 113, 133, 0.55)');
            circle(-0.06, -0.04, 0.024, 'rgba(251, 113, 133, 0.55)');
            if (blink) {
                ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 0.014;
                ctx.beginPath(); ctx.moveTo(-0.18, -0.08); ctx.lineTo(-0.14, -0.08); ctx.moveTo(-0.09, -0.08); ctx.lineTo(-0.05, -0.08); ctx.stroke();
            } else {
                circle(-0.16, -0.085, 0.018, '#0f172a'); circle(-0.165, -0.092, 0.006, '#ffffff');
                circle(-0.08, -0.085, 0.018, '#0f172a'); circle(-0.085, -0.092, 0.006, '#ffffff');
            }
            ctx.fillStyle = '#fb7185';
            ctx.beginPath(); ctx.moveTo(-0.135, -0.035); ctx.lineTo(-0.105, -0.035); ctx.lineTo(-0.12, -0.015); ctx.closePath(); ctx.fill();

            if (kind === 'shepherd_lamb_heart') {
                const hp = 1 + 0.12 * Math.sin(t * 4.5);
                ctx.save(); ctx.translate(0.18, -0.18); ctx.scale(0.32 * hp, 0.32 * hp);
                ctx.fillStyle = '#e11d48';
                ctx.beginPath();
                ctx.moveTo(0, 0.3); ctx.bezierCurveTo(-0.4, 0.04, -0.4, -0.32, 0, -0.12);
                ctx.bezierCurveTo(0.4, -0.32, 0.4, 0.04, 0, 0.3); ctx.fill();
                ctx.restore();
            }
            ctx.restore();
            break;
        }
        case 'rudolph_animated_leap': {
            // 🦌 Animated Prancing / Jumping Rudolph w/ glowing pulsing red nose
            const jump = Math.abs(Math.sin(t * 4.8)) * 0.08;
            const noseGlow = 0.45 + 0.55 * Math.abs(Math.sin(t * 5.6));
            ctx.save();
            ctx.translate(0, -jump);
            ctx.rotate(-0.12 + Math.sin(t * 4.8) * 0.08);
            // Galloping legs
            ctx.strokeStyle = '#78350f'; ctx.lineWidth = 0.036;
            const stride = Math.sin(t * 9.6) * 0.08;
            ctx.beginPath();
            ctx.moveTo(-0.14, 0.10); ctx.lineTo(-0.22 - stride, 0.28);
            ctx.moveTo(0.14, 0.10); ctx.lineTo(0.24 + stride, 0.24);
            ctx.stroke();
            // Body & chest cream puff
            ctx.fillStyle = '#92400e';
            ctx.beginPath(); ctx.ellipse(0, 0.05, 0.20, 0.11, -0.1, 0, Math.PI * 2); ctx.fill();
            circle(-0.16, 0.02, 0.075, '#fef3c7');
            // Head & antlers
            ctx.fillStyle = '#b45309';
            ctx.beginPath(); ctx.ellipse(-0.18, -0.13, 0.105, 0.082, -0.25, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = '#451a03'; ctx.lineWidth = 0.022;
            ctx.beginPath();
            ctx.moveTo(-0.15, -0.20); ctx.lineTo(-0.10, -0.36); ctx.moveTo(-0.12, -0.28); ctx.lineTo(-0.04, -0.30);
            ctx.moveTo(-0.20, -0.20); ctx.lineTo(-0.25, -0.35);
            ctx.stroke();
            // Golden bell collar
            ctx.strokeStyle = '#dc2626'; ctx.lineWidth = 0.032;
            ctx.beginPath(); ctx.moveTo(-0.18, -0.03); ctx.lineTo(-0.09, 0.04); ctx.stroke();
            circle(-0.16, 0.04, 0.032, '#facc15');
            // Bright glowing ruby Rudolph nose!
            circle(-0.28, -0.14, 0.068, `rgba(239, 68, 68, ${(noseGlow * 0.42).toFixed(2)})`);
            circle(-0.28, -0.14, 0.042, '#ef4444', '#7f1d1d', 0.01);
            circle(-0.292, -0.152, 0.012, '#ffffff');
            circle(-0.19, -0.16, 0.018, '#0f172a'); circle(-0.195, -0.165, 0.006, '#ffffff');
            ctx.restore();
            break;
        }
        case 'white_dove_flap_olive':
        case 'white_dove_pray_heart': {
            // 🕊️ Luminous Flapping White Dove w/ Olive Branch OR Prayer Gold Heart
            const flap = Math.sin(t * 8.5);
            const bobY = Math.sin(t * 3.4) * 0.03;
            ctx.save();
            ctx.translate(0, bobY);
            circle(0, -0.04, 0.34, 'rgba(255, 250, 230, 0.22)');
            // Far wing
            ctx.save();
            ctx.translate(0.02, -0.06);
            ctx.rotate(-0.35 - flap * 0.42);
            ctx.fillStyle = '#e2e8f0'; ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 0.012;
            ctx.beginPath();
            ctx.moveTo(0, 0); ctx.bezierCurveTo(0.06, -0.24, 0.22, -0.34, 0.32, -0.30);
            ctx.bezierCurveTo(0.28, -0.12, 0.14, 0.02, 0, 0.04);
            ctx.closePath(); ctx.fill(); ctx.stroke();
            ctx.restore();
            // Fanned tail
            ctx.fillStyle = '#f1f5f9'; ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 0.01;
            ctx.beginPath(); ctx.moveTo(0.10, 0.04); ctx.lineTo(0.36, -0.02); ctx.lineTo(0.34, 0.12); ctx.closePath(); ctx.fill(); ctx.stroke();
            // Plump dove breast & head
            ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 0.014;
            ctx.beginPath(); ctx.ellipse(0.0, 0.02, 0.18, 0.11, -0.18, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            circle(-0.15, -0.08, 0.075, '#ffffff', '#cbd5e1', 0.012);
            circle(-0.17, -0.095, 0.014, '#0f172a'); circle(-0.175, -0.10, 0.005, '#ffffff');
            ctx.fillStyle = '#f59e0b';
            ctx.beginPath(); ctx.moveTo(-0.22, -0.08); ctx.lineTo(-0.30, -0.055); ctx.lineTo(-0.22, -0.04); ctx.closePath(); ctx.fill();
            // Foreground flapping primary wing
            ctx.save();
            ctx.translate(0.0, -0.02);
            ctx.rotate(-0.15 - flap * 0.52);
            ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 0.013;
            ctx.beginPath();
            ctx.moveTo(-0.04, 0); ctx.bezierCurveTo(-0.02, -0.26, 0.14, -0.38, 0.28, -0.36);
            ctx.bezierCurveTo(0.24, -0.14, 0.12, 0.04, -0.02, 0.05);
            ctx.closePath(); ctx.fill(); ctx.stroke();
            ctx.restore();
            if (kind === 'white_dove_flap_olive') {
                // Held olive twig
                ctx.save(); ctx.translate(-0.27, -0.05); ctx.rotate(Math.sin(t * 3.8) * 0.08);
                ctx.strokeStyle = '#3f6212'; ctx.lineWidth = 0.018;
                ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(-0.06, 0.08, -0.14, 0.18); ctx.stroke();
                ctx.fillStyle = '#65a30d';
                for (const [ox, oy, oa] of [[-0.06, 0.06, -0.5], [-0.09, 0.12, 0.8], [-0.14, 0.16, -0.4]]) {
                    ctx.save(); ctx.translate(ox, oy); ctx.rotate(oa);
                    ctx.beginPath(); ctx.ellipse(0, 0, 0.042, 0.018, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
                }
                ctx.restore();
            } else {
                // Radiant golden heart beneath dove
                const hp = 1 + 0.10 * Math.sin(t * 4.5);
                ctx.save(); ctx.translate(-0.24, 0.12); ctx.scale(0.32 * hp, 0.32 * hp);
                ctx.fillStyle = '#facc15'; ctx.strokeStyle = '#b45309'; ctx.lineWidth = 0.04;
                ctx.beginPath();
                ctx.moveTo(0, 0.3); ctx.bezierCurveTo(-0.4, 0.04, -0.4, -0.32, 0, -0.12);
                ctx.bezierCurveTo(0.4, -0.32, 0.4, 0.04, 0, 0.3); ctx.fill(); ctx.stroke();
                ctx.restore();
            }
            ctx.restore();
            break;
        }
        case 'nye_flip_clock_2027': {
            // Kinetic split-flap board: 2026 flipping into gold 2027
            const cycle = ((t * 0.85) % 1 + 1) % 1;
            const flipT = Math.min(1, Math.max(0, (cycle - 0.15) / 0.55));
            const topHalfDone = flipT >= 0.5;
            const flapScaleY = Math.cos(flipT * Math.PI);
            // Dark charcoal casing + brass border
            roundBox(-0.44, -0.28, 0.88, 0.56, 0.08, '#16161C', '#D4AF37', 0.024);
            // Subtle warm rim sheen
            roundBox(-0.40, -0.24, 0.80, 0.48, 0.06, '#0E0F14', 'rgba(253, 230, 138, 0.35)', 0.01);
            // Side brass hinge lugs
            roundBox(-0.45, -0.04, 0.06, 0.08, 0.015, '#D97706');
            roundBox(0.39, -0.04, 0.06, 0.08, 0.015, '#D97706');
            // 4 digit tiles for '202' + flipping last digit '6'->'7'
            const digitsStatic = ['2', '0', '2'];
            for (let di = 0; di < 3; di++) {
                const tx = -0.35 + di * 0.175;
                roundBox(tx, -0.17, 0.155, 0.34, 0.03, '#22242E', '#475569', 0.01);
                ctx.fillStyle = '#F8FAFC';
                ctx.font = '800 0.21px "Archivo", "Arial Black", sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                if (typeof ctx.fillText === 'function') ctx.fillText(digitsStatic[di], tx + 0.0775, 0.01);
            }
            // Last slot transitioning 6 -> 7 with split-flap scale + champagne gold highlight
            const fx = 0.175;
            roundBox(fx, -0.17, 0.18, 0.34, 0.03, '#292214', '#F59E0B', 0.018);
            ctx.save();
            ctx.translate(fx + 0.09, 0);
            ctx.scale(1, Math.max(0.14, Math.abs(flapScaleY)));
            ctx.fillStyle = topHalfDone ? '#FDE047' : '#F8FAFC';
            ctx.font = '900 0.22px "Archivo", "Arial Black", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            if (typeof ctx.fillText === 'function') ctx.fillText(topHalfDone ? '7' : '6', 0, 0.008);
            ctx.restore();
            // Horizontal split-flap gap shadow line
            ctx.strokeStyle = 'rgba(0, 0, 0, 0.72)';
            ctx.lineWidth = 0.016;
            ctx.beginPath();
            ctx.moveTo(-0.37, 0);
            ctx.lineTo(0.37, 0);
            ctx.stroke();
            // Tiny golden spark dot pulsing on reveal
            const sparkR = 0.025 + Math.abs(Math.sin(t * 5.2)) * 0.022;
            circle(0.34, -0.22, sparkR, '#FEF08A');
            break;
        }
        case 'nye_liquid_chrome_2027': {
            // 3D liquid chrome morph badge '2026 -> 2027' with animated specular sweep
            const pillGrad = ctx.createLinearGradient(-0.44, -0.26, 0.44, 0.26);
            pillGrad.addColorStop(0, '#090D16');
            pillGrad.addColorStop(0.5, '#1E293B');
            pillGrad.addColorStop(1, '#0B0F1A');
            roundBox(-0.45, -0.26, 0.90, 0.52, 0.22, pillGrad, '#CBD5E1', 0.024);
            // Animated diagonal mirror glint sweep
            const sweepX = ((t * 1.1) % 1.4) - 0.7;
            ctx.save();
            roundBox(-0.43, -0.24, 0.86, 0.48, 0.20, null);
            if (typeof ctx.clip === 'function') ctx.clip();
            ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
            ctx.beginPath();
            ctx.moveTo(sweepX - 0.14, -0.30);
            ctx.lineTo(sweepX + 0.04, -0.30);
            ctx.lineTo(sweepX - 0.06, 0.30);
            ctx.lineTo(sweepX - 0.24, 0.30);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
            // Morph label
            const show2027 = Math.sin(t * 2.6) >= -0.15;
            const chromeGrad = ctx.createLinearGradient(0, -0.15, 0, 0.16);
            chromeGrad.addColorStop(0, '#FFFFFF');
            chromeGrad.addColorStop(0.45, '#CBD5E1');
            chromeGrad.addColorStop(0.55, '#475569');
            chromeGrad.addColorStop(1, '#F8FAFC');
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.font = '900 0.23px "Cinzel", "Bodoni Moda", serif';
            ctx.fillStyle = chromeGrad;
            ctx.strokeStyle = 'rgba(255,255,255,0.72)';
            ctx.lineWidth = 0.008;
            const txt = show2027 ? '2027' : '2026→27';
            if (!show2027) ctx.font = '800 0.165px "Cinzel", "Bodoni Moda", serif';
            if (typeof ctx.fillText === 'function') ctx.fillText(txt, 0, 0.015);
            if (typeof ctx.strokeText === 'function') ctx.strokeText(txt, 0, 0.015);
            // Chromatic 4-point star glint
            const gx = -0.30 + Math.cos(t * 3.1) * 0.06;
            const gy = -0.16;
            const gs = 0.045 + Math.abs(Math.sin(t * 4.5)) * 0.03;
            ctx.fillStyle = '#FFFFFF';
            ctx.beginPath();
            ctx.moveTo(gx, gy - gs);
            ctx.lineTo(gx + gs * 0.28, gy - gs * 0.28);
            ctx.lineTo(gx + gs, gy);
            ctx.lineTo(gx + gs * 0.28, gy + gs * 0.28);
            ctx.lineTo(gx, gy + gs);
            ctx.lineTo(gx - gs * 0.28, gy + gs * 0.28);
            ctx.lineTo(gx - gs, gy);
            ctx.lineTo(gx - gs * 0.28, gy - gs * 0.28);
            ctx.closePath();
            ctx.fill();
            break;
        }
        case 'nye_firework_skyburst': {
            const fwSprite = _resolveBrightSpriteImage('ornament_nye_gold_firework_burst');
            const pulse = 0.94 + Math.sin(t * 4.8) * 0.05;
            if (fwSprite && typeof ctx.drawImage === 'function') {
                ctx.save();
                ctx.scale(pulse, pulse);
                ctx.drawImage(fwSprite, -0.45, -0.45, 0.90, 0.90);
                ctx.restore();
            } else {
                circle(0, 0, 0.12, '#FFFBEB', '#F59E0B', 0.02);
            }
            // Live expanding golden embers (animates in both Chromium & headless Node)
            const burstPhase = ((t * 1.15) % 1 + 1) % 1;
            const rays = 14;
            for (let i = 0; i < rays; i++) {
                const ang = (i / rays) * Math.PI * 2 + Math.sin(t * 0.8) * 0.08;
                const rInner = 0.10 + burstPhase * 0.16;
                const rOuter = 0.22 + burstPhase * 0.22;
                ctx.strokeStyle = i % 2 === 0 ? '#FDE047' : '#F59E0B';
                ctx.lineWidth = 0.016;
                ctx.beginPath();
                ctx.moveTo(Math.cos(ang) * rInner, Math.sin(ang) * rInner);
                ctx.lineTo(Math.cos(ang) * rOuter, Math.sin(ang) * rOuter);
                ctx.stroke();
                circle(Math.cos(ang) * rOuter, Math.sin(ang) * rOuter, 0.020 * (1 - burstPhase * 0.45), i % 3 === 0 ? '#FFFFFF' : '#FBBF24');
            }
            // Crisp center 2027 badge
            roundBox(-0.18, -0.09, 0.36, 0.18, 0.09, 'rgba(18, 12, 6, 0.86)', '#FDE68A', 0.016);
            ctx.fillStyle = '#FEF08A';
            ctx.font = '800 0.105px "Cinzel", serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            if (typeof ctx.fillText === 'function') ctx.fillText('2027', 0, 0.008);
            break;
        }
        case 'nye_champagne_toast': {
            const fluteSprite = _resolveBrightSpriteImage('ornament_nye_champagne_flutes');
            const tilt = Math.sin(t * 4.2) * 0.04;
            if (fluteSprite && typeof ctx.drawImage === 'function') {
                ctx.save();
                ctx.rotate(tilt);
                ctx.drawImage(fluteSprite, -0.45, -0.45, 0.90, 0.90);
                ctx.restore();
            } else {
                // Clean clinking twin crystal flutes vector fallback
                for (const dir of [-1, 1]) {
                    ctx.save();
                    ctx.translate(dir * 0.13, 0.02);
                    ctx.rotate(dir * (0.20 + tilt));
                    roundBox(-0.08, -0.32, 0.16, 0.28, [0.02, 0.02, 0.07, 0.07], 'rgba(254, 240, 138, 0.42)', '#FDE68A', 0.02);
                    ctx.strokeStyle = '#F59E0B';
                    ctx.lineWidth = 0.022;
                    ctx.beginPath();
                    ctx.moveTo(0, -0.04);
                    ctx.lineTo(0, 0.26);
                    ctx.moveTo(-0.09, 0.26);
                    ctx.lineTo(0.09, 0.26);
                    ctx.stroke();
                    ctx.restore();
                }
            }
            // Rising effervescent champagne bubbles animated smoothly over time
            for (let b = 0; b < 6; b++) {
                const prog = ((t * 0.9 + b * 0.17) % 1 + 1) % 1;
                const bx = (b % 2 === 0 ? -0.10 : 0.10) + Math.sin(prog * 8 + b) * 0.035;
                const by = 0.10 - prog * 0.48;
                const br = 0.018 + (b % 3) * 0.007;
                circle(bx, by, br, 'rgba(255, 251, 235, 0.9)', '#F59E0B', 0.006);
            }
            // Rim clink sparkle
            const clinkR = 0.032 + Math.abs(Math.sin(t * 6.0)) * 0.025;
            circle(0, -0.24, clinkR, '#FEF9C3');
            break;
        }
        case 'nye_disco_ball_spin': {
            const discoSprite = _resolveBrightSpriteImage('ornament_nye_disco_mirror_ball');
            // Hanging chain
            ctx.strokeStyle = '#CBD5E1';
            ctx.lineWidth = 0.022;
            ctx.beginPath();
            ctx.moveTo(0, -0.47);
            ctx.lineTo(0, -0.32);
            ctx.stroke();
            if (discoSprite && typeof ctx.drawImage === 'function') {
                ctx.save();
                ctx.rotate(Math.sin(t * 2.2) * 0.06);
                ctx.drawImage(discoSprite, -0.42, -0.38, 0.84, 0.84);
                ctx.restore();
            } else {
                const sphereGrad = ctx.createRadialGradient(-0.10, -0.04, 0.04, 0, 0.04, 0.34);
                sphereGrad.addColorStop(0, '#FFFFFF');
                sphereGrad.addColorStop(0.45, '#CBD5E1');
                sphereGrad.addColorStop(1, '#475569');
                circle(0, 0.04, 0.33, sphereGrad, '#FDE68A', 0.018);
            }
            // Rotating mirror glint beams + orbiting facet sparkles
            for (let beam = 0; beam < 4; beam++) {
                const bAng = t * 1.9 + beam * (Math.PI / 2);
                const bx1 = Math.cos(bAng) * 0.33;
                const by1 = 0.04 + Math.sin(bAng) * 0.33;
                const bx2 = Math.cos(bAng) * 0.47;
                const by2 = 0.04 + Math.sin(bAng) * 0.47;
                ctx.strokeStyle = beam % 2 === 0 ? 'rgba(253, 224, 71, 0.85)' : 'rgba(244, 114, 182, 0.82)';
                ctx.lineWidth = 0.02;
                ctx.beginPath();
                ctx.moveTo(bx1, by1);
                ctx.lineTo(bx2, by2);
                ctx.stroke();
                circle(bx2, by2, 0.022, '#FFFFFF');
            }
            break;
        }
        case 'nye_midnight_clock_12': {
            const clockSprite = _resolveBrightSpriteImage('ornament_nye_midnight_clock');
            if (clockSprite && typeof ctx.drawImage === 'function') {
                ctx.drawImage(clockSprite, -0.44, -0.44, 0.88, 0.88);
            } else {
                circle(0, -0.38, 0.07, null, '#D4AF37', 0.026);
                circle(0, 0.04, 0.37, '#FFFDF7', '#D4AF37', 0.036);
                circle(0, 0.04, 0.31, null, 'rgba(180, 130, 45, 0.5)', 0.01);
            }
            // Live ticking gold hands approaching / sweeping midnight (12:00)
            const cyOff = clockSprite ? 0.03 : 0.04;
            const secAng = -Math.PI / 2 + t * Math.PI * 2;
            const minAng = -Math.PI / 2 - Math.abs(Math.sin(t * 1.6)) * 0.14;
            // Hour hand straight at 12
            ctx.strokeStyle = '#1E1B18';
            ctx.lineWidth = 0.028;
            ctx.beginPath();
            ctx.moveTo(0, cyOff);
            ctx.lineTo(0, cyOff - 0.14);
            ctx.stroke();
            // Minute hand near 11:59 -> 12:00
            ctx.lineWidth = 0.022;
            ctx.beginPath();
            ctx.moveTo(0, cyOff);
            ctx.lineTo(Math.cos(minAng) * 0.20, cyOff + Math.sin(minAng) * 0.20);
            ctx.stroke();
            // Brass second hand sweep
            ctx.strokeStyle = '#DC2626';
            ctx.lineWidth = 0.014;
            ctx.beginPath();
            ctx.moveTo(0, cyOff);
            ctx.lineTo(Math.cos(secAng) * 0.22, cyOff + Math.sin(secAng) * 0.22);
            ctx.stroke();
            circle(0, cyOff, 0.028, '#F59E0B');
            break;
        }
        case 'nye_confetti_popper_2027': {
            // Bold black-and-gold chevron party popper with serpentine streamers + 2027 badge
            ctx.save();
            ctx.translate(-0.18, 0.19);
            ctx.rotate(-0.68);
            ctx.beginPath();
            ctx.moveTo(-0.22, 0.27);
            ctx.lineTo(0.20, -0.15);
            ctx.lineTo(-0.10, -0.25);
            ctx.closePath();
            const coneGrad = ctx.createLinearGradient(-0.20, 0.24, 0.18, -0.20);
            coneGrad.addColorStop(0, '#0F172A');
            coneGrad.addColorStop(0.32, '#D4AF37');
            coneGrad.addColorStop(0.65, '#1E293B');
            coneGrad.addColorStop(1, '#FDE047');
            ctx.fillStyle = coneGrad;
            ctx.fill();
            ctx.strokeStyle = '#FEF08A';
            ctx.lineWidth = 0.02;
            ctx.stroke();
            ctx.restore();
            // Sweeping metallic gold & rose serpentine ribbons
            const sway = Math.sin(t * 4.5) * 0.04;
            ctx.strokeStyle = '#FDE047';
            ctx.lineWidth = 0.022;
            ctx.beginPath();
            ctx.moveTo(-0.02, 0.02);
            ctx.quadraticCurveTo(0.14, -0.22 + sway, 0.36, -0.14 - sway);
            ctx.stroke();
            ctx.strokeStyle = '#FB7185';
            ctx.lineWidth = 0.02;
            ctx.beginPath();
            ctx.moveTo(-0.04, 0.06);
            ctx.quadraticCurveTo(0.20, 0.02 - sway, 0.40, 0.18 + sway);
            ctx.stroke();
            // Erupting animated confetti pieces + streamers
            const confColors = ['#FDE047', '#FB7185', '#38BDF8', '#F59E0B', '#F8FAFC', '#C084FC'];
            for (let c = 0; c < 10; c++) {
                const p = ((t * 1.1 + c * 0.11) % 1 + 1) % 1;
                const cx2 = -0.02 + p * (0.42 - (c % 3) * 0.07);
                const cy2 = -0.02 - Math.sin(p * Math.PI) * 0.32 + (c - 4.5) * 0.055 * p;
                ctx.save();
                ctx.translate(cx2, cy2);
                ctx.rotate(t * 5 + c);
                roundBox(-0.034, -0.018, 0.068, 0.036, 0.008, confColors[c % confColors.length]);
                ctx.restore();
            }
            roundBox(-0.08, -0.40, 0.46, 0.19, 0.08, 'rgba(17, 24, 39, 0.92)', '#FDE047', 0.02);
            ctx.fillStyle = '#FEF08A';
            ctx.font = '900 0.11px "Cinzel", serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            if (typeof ctx.fillText === 'function') ctx.fillText('2027', 0.15, -0.30);
            break;
        }
        case 'nye_faith_2027_crown': {
            // Radiant Christian NYE crown + minimalist cross + warm rising embers
            const glowR = 0.36 + Math.sin(t * 3.2) * 0.025;
            const halo = ctx.createRadialGradient(0, -0.02, 0.04, 0, -0.02, glowR);
            halo.addColorStop(0, 'rgba(254, 243, 199, 0.65)');
            halo.addColorStop(0.6, 'rgba(245, 158, 11, 0.22)');
            halo.addColorStop(1, 'rgba(245, 158, 11, 0)');
            circle(0, -0.02, glowR, halo);
            // Crown silhouette with cross pinnacle
            ctx.beginPath();
            ctx.moveTo(-0.32, 0.14);
            ctx.lineTo(-0.36, -0.14);
            ctx.lineTo(-0.16, -0.02);
            ctx.lineTo(0, -0.24);
            ctx.lineTo(0.16, -0.02);
            ctx.lineTo(0.36, -0.14);
            ctx.lineTo(0.32, 0.14);
            ctx.closePath();
            const crownGrad = ctx.createLinearGradient(-0.3, -0.2, 0.3, 0.14);
            crownGrad.addColorStop(0, '#FEF08A');
            crownGrad.addColorStop(0.5, '#D4AF37');
            crownGrad.addColorStop(1, '#B45309');
            ctx.fillStyle = crownGrad;
            ctx.fill();
            ctx.strokeStyle = '#FFFBEB';
            ctx.lineWidth = 0.018;
            ctx.stroke();
            // Minimalist gold cross atop crown
            ctx.strokeStyle = '#FFFBEB';
            ctx.lineWidth = 0.032;
            ctx.beginPath();
            ctx.moveTo(0, -0.40);
            ctx.lineTo(0, -0.24);
            ctx.moveTo(-0.075, -0.34);
            ctx.lineTo(0.075, -0.34);
            ctx.stroke();
            // Ribbon banner below
            roundBox(-0.34, 0.16, 0.68, 0.18, 0.07, '#1C1917', '#D4AF37', 0.018);
            ctx.fillStyle = '#FEF3C7';
            ctx.font = '800 0.095px "Cinzel", serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            if (typeof ctx.fillText === 'function') ctx.fillText('2027 GRACE', 0, 0.252);
            // Rising golden prayer sparks
            for (let s = 0; s < 4; s++) {
                const sp = ((t * 0.7 + s * 0.25) % 1 + 1) % 1;
                circle(-0.26 + s * 0.17, 0.06 - sp * 0.38, 0.016, 'rgba(254, 240, 138, 0.92)');
            }
            break;
        }
        case 'nye_slot_reels_2027': {
            // Vintage casino slot machine drums rolling 2·0·2·[6->7] with side pull lever
            const cyc = ((t * 0.9) % 1 + 1) % 1;
            const leverY = -0.18 + Math.sin(Math.min(1, cyc * 2.2) * Math.PI) * 0.32;
            // Side lever arm + red knob
            ctx.strokeStyle = '#CBD5E1';
            ctx.lineWidth = 0.032;
            ctx.beginPath();
            ctx.moveTo(0.36, 0.08);
            ctx.lineTo(0.44, leverY);
            ctx.stroke();
            circle(0.44, leverY, 0.055, '#EF4444', '#FEF08A', 0.014);
            // Outer brushed gold casing
            roundBox(-0.46, -0.25, 0.84, 0.50, 0.07, '#1C1917', '#D4AF37', 0.025);
            const digits = ['2', '0', '2', '7'];
            const lockAt = [0.10, 0.22, 0.34, 0.46];
            for (let di = 0; di < 4; di++) {
                const rx = -0.40 + di * 0.185;
                roundBox(rx, -0.16, 0.16, 0.32, 0.025, '#FFFDF5', '#92400E', 0.014);
                const locked = cyc >= lockAt[di];
                const spinRoll = Math.sin(t * 24 + di * 2.1) * 0.055;
                const dChar = locked ? digits[di] : String((di === 3 ? 6 : Math.floor(t * 14 + di * 3)) % 10);
                ctx.save();
                ctx.translate(rx + 0.08, locked ? 0.01 : spinRoll);
                ctx.fillStyle = (di === 3 && locked) ? '#B45309' : '#1E1B18';
                ctx.font = '900 0.20px "Archivo", "Arial Black", sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                if (typeof ctx.fillText === 'function') ctx.fillText(dChar, 0, 0);
                ctx.restore();
            }
            if (cyc >= 0.46) {
                circle(0.24, -0.23, 0.035 + Math.abs(Math.sin(t * 8)) * 0.02, '#FEF08A');
            }
            break;
        }
        case 'nye_calendar_flip_page': {
            // 3D desk calendar sheet DEC 31 2026 curling up to reveal gold JAN 1 2027
            const p = ((t * 0.78) % 1 + 1) % 1;
            const peel = Math.min(1, Math.max(0, (p - 0.15) / 0.55));
            roundBox(-0.36, -0.34, 0.72, 0.72, 0.07, '#FFFDF7', '#B45309', 0.024);
            // Red/gold header strip + twin spiral rings
            roundBox(-0.36, -0.34, 0.72, 0.18, [0.07, 0.07, 0, 0], '#991B1B');
            for (const rx of [-0.18, 0.18]) {
                roundBox(rx - 0.025, -0.42, 0.05, 0.13, 0.02, '#FDE047', '#92400E', 0.012);
            }
            // Underlying revealed 2027 gold sheet
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = '#B45309';
            ctx.font = '800 0.09px "Cinzel", serif';
            if (typeof ctx.fillText === 'function') ctx.fillText('JAN 1', 0, -0.24);
            ctx.fillStyle = '#1E1B18';
            ctx.font = '900 0.22px "Archivo", sans-serif';
            if (typeof ctx.fillText === 'function') ctx.fillText(peel > 0.45 ? '2027' : '2026', 0, 0.10);
            // Peeling curling page corner shadow
            if (peel > 0.04 && peel < 0.96) {
                ctx.save();
                ctx.translate(0, -0.14 * peel);
                ctx.scale(1, Math.max(0.15, 1 - peel));
                roundBox(-0.34, -0.14, 0.68, 0.50, 0.04, 'rgba(245, 232, 200, 0.88)', '#D97706', 0.014);
                ctx.restore();
            }
            circle(0.24, 0.24, 0.032 + Math.abs(Math.sin(t * 5)) * 0.018, '#EF4444');
            break;
        }
        case 'nye_cork_balloon_pop': {
            // Emerald champagne bottleneck on bottom-left shooting golden cork -> floating shiny 2027 foil balloon
            const prog = ((t * 1.15) % 1 + 1) % 1;
            const hover = Math.sin(t * 3.8) * 0.035;
            // Balloon body (shifted right for clean separation from cork & bottleneck)
            const bGrad = ctx.createRadialGradient(0.02, -0.12 + hover, 0.05, 0.10, -0.04 + hover, 0.34);
            bGrad.addColorStop(0, '#FEF9C3');
            bGrad.addColorStop(0.55, '#F59E0B');
            bGrad.addColorStop(1, '#92400E');
            circle(0.10, -0.05 + hover, 0.29, bGrad, '#FEF08A', 0.018);
            ctx.strokeStyle = '#FDE68A';
            ctx.lineWidth = 0.016;
            ctx.beginPath();
            ctx.moveTo(0.10, 0.24 + hover);
            ctx.quadraticCurveTo(0.15, 0.34, 0.07, 0.45);
            ctx.stroke();
            ctx.fillStyle = '#1C1917';
            ctx.font = '900 0.155px "Cinzel", serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            if (typeof ctx.fillText === 'function') ctx.fillText('2027', 0.10, -0.04 + hover);
            // Tilted green champagne bottle neck at bottom-left
            ctx.save();
            ctx.translate(-0.34, 0.28);
            ctx.rotate(-0.42);
            roundBox(-0.07, -0.09, 0.14, 0.26, 0.03, '#166534', '#FDE047', 0.014);
            roundBox(-0.045, -0.17, 0.09, 0.09, 0.02, '#D4AF37');
            ctx.restore();
            // Flying cork & fizz sparks upward-left
            const corkY = 0.04 - prog * 0.34;
            const corkX = -0.34 - prog * 0.06;
            roundBox(corkX - 0.045, corkY - 0.055, 0.09, 0.11, 0.025, '#D97706', '#FEF3C7', 0.012);
            circle(0.32, -0.30 + Math.cos(t * 5) * 0.05, 0.032 + Math.sin(prog * Math.PI) * 0.022, '#FB7185');
            break;
        }
        case 'nye_film_polaroid_2027': {
            // 35mm film sprockets scrolling + tilted Polaroid instant frame developing 2027
            const scrollY = (t * 0.4) % 0.18;
            // Dark film strip column on left
            roundBox(-0.42, -0.42, 0.34, 0.84, 0.03, '#111827', '#475569', 0.014);
            for (let r = -2; r <= 3; r++) {
                const py = -0.34 + r * 0.18 + scrollY;
                if (py >= -0.40 && py <= 0.36) {
                    roundBox(-0.39, py, 0.06, 0.08, 0.01, '#E2E8F0');
                    roundBox(-0.17, py, 0.06, 0.08, 0.01, '#E2E8F0');
                }
            }
            // Angled Polaroid frame on right
            ctx.save();
            ctx.translate(0.10, 0.02);
            ctx.rotate(0.08 + Math.sin(t * 2.5) * 0.02);
            roundBox(-0.26, -0.34, 0.52, 0.68, 0.03, '#FFFDF7', '#CBD5E1', 0.014);
            const devGlow = ctx.createLinearGradient(-0.2, -0.26, 0.2, 0.16);
            devGlow.addColorStop(0, '#0F172A');
            devGlow.addColorStop(1, '#331D0E');
            roundBox(-0.21, -0.28, 0.42, 0.44, 0.02, devGlow, '#F59E0B', 0.01);
            ctx.fillStyle = '#FDE047';
            ctx.font = '900 0.145px "Cinzel", serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            if (typeof ctx.fillText === 'function') ctx.fillText('2027', 0, -0.06);
            ctx.restore();
            circle(0.32, -0.30, 0.038 + Math.abs(Math.sin(t * 6)) * 0.025, '#FEF9C3');
            break;
        }
        case 'xmas_vinyl_carol': {
            // 💿 圣诞红绿黑胶唱片颂歌 + 旋转唱片纹理 + 金属唱臂 + 浮金音符
            const spin = t * 2.2;
            ctx.save();
            ctx.translate(-0.04, 0.03);
            ctx.rotate(spin);
            circle(0, 0, 0.35, _holidayRadGrad(ctx, -0.06, -0.08, 0.04, 0, 0, 0.35, [
                [0, '#1e293b'], [0.65, '#0f172a'], [1, '#020617'],
            ], '#0f172a'), '#334155', 0.015);
            // Concentric vinyl grooves
            for (const gr of [0.29, 0.24, 0.19]) {
                ctx.strokeStyle = 'rgba(248, 250, 252, 0.18)';
                ctx.lineWidth = 0.008;
                ctx.beginPath();
                ctx.arc(0, 0, gr, 0, Math.PI * 2);
                ctx.stroke();
            }
            // Diagonal emerald/crimson festive label sheen
            circle(0, 0, 0.135, _holidayLinGrad(ctx, -0.12, -0.12, 0.12, 0.12, [
                [0, '#dc2626'], [0.5, '#991b1b'], [1, '#14532d'],
            ], '#991b1b'), '#facc15', 0.015);
            circle(0, 0, 0.032, '#fffdf5', '#d97706', 0.008);
            ctx.restore();
            // Brass tonearm + holly tip
            ctx.strokeStyle = '#fde68a';
            ctx.lineWidth = 0.026;
            ctx.beginPath();
            ctx.moveTo(0.31, -0.26);
            ctx.lineTo(0.24, 0.05);
            ctx.lineTo(0.11, 0.14);
            ctx.stroke();
            circle(0.31, -0.26, 0.055, '#d4af37', '#78350f', 0.012);
            _holidayHollyLeaf(ctx, 0.22, -0.32, 0.5, 0.45, true);
            _holidayGlossyBerry(ctx, 0.26, -0.31, 0.03);
            break;
        }
        case 'xmas_wax_seal_holly': {
            // 💮 圣诞勃艮第立体压纹火漆封缄 + 烫金八芒十字徽 + 冬青红果
            const beat = 1 + Math.sin(t * 2.8) * 0.025;
            ctx.save();
            ctx.scale(beat, beat);
            _holidayPineSprig(ctx, -0.18, 0.18, -0.9, 0.30);
            _holidayPineSprig(ctx, 0.18, 0.18, 0.9, 0.30);
            // Wavy outer wax rim
            ctx.fillStyle = _holidayRadGrad(ctx, -0.10, -0.10, 0.04, 0, 0, 0.36, [
                [0, '#ef4444'], [0.45, '#b91c1c'], [0.88, '#7f1d1d'], [1, '#450a0a'],
            ], '#991b1b');
            ctx.beginPath();
            for (let k = 0; k < 24; k++) {
                const a = (k / 24) * Math.PI * 2;
                const wr = 0.31 + Math.sin(k * 3.1) * 0.03 + Math.cos(k * 5) * 0.014;
                const px = Math.cos(a) * wr;
                const py = Math.sin(a) * wr;
                if (k === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
            }
            ctx.closePath();
            ctx.fill();
            circle(0, 0, 0.23, 'rgba(127, 29, 29, 0.72)', '#f59e0b', 0.022);
            // Crisp embossed gold cross/star center
            ctx.fillStyle = '#fde68a';
            roundBox(-0.025, -0.14, 0.05, 0.28, 0.01, '#fde68a');
            roundBox(-0.10, -0.05, 0.20, 0.05, 0.01, '#fde68a');
            circle(0, -0.025, 0.04, '#fffbeb');
            _holidayGlossyBerry(ctx, -0.22, 0.22, 0.042);
            _holidayGlossyBerry(ctx, -0.15, 0.27, 0.036);
            ctx.restore();
            break;
        }
        case 'xmas_nordic_straw_star': {
            // ✨ 斯堪的纳维亚 Quiet Luxury 麦秆八芒星挂饰
            const sway = Math.sin(t * 2.4) * 0.07;
            ctx.save();
            ctx.rotate(sway);
            ctx.strokeStyle = '#dc2626';
            ctx.lineWidth = 0.015;
            ctx.beginPath(); ctx.moveTo(0, -0.42); ctx.lineTo(0, -0.32); ctx.stroke();
            for (let i = 0; i < 8; i++) {
                ctx.save();
                ctx.rotate((i * Math.PI) / 4);
                const len = i % 2 === 0 ? 0.36 : 0.26;
                ctx.fillStyle = _holidayLinGrad(ctx, -0.05, 0, 0.05, -len, [
                    [0, '#b45309'], [0.45, '#fde68a'], [1, '#eab308'],
                ], '#eab308');
                ctx.strokeStyle = '#78350f';
                ctx.lineWidth = 0.011;
                ctx.beginPath();
                ctx.moveTo(0, 0);
                ctx.lineTo(-0.045, -len * 0.65);
                ctx.lineTo(0, -len);
                ctx.lineTo(0.045, -len * 0.65);
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
                ctx.restore();
            }
            // Crimson woven thread ring around core
            circle(0, 0, 0.095, null, '#dc2626', 0.024);
            circle(0, 0, 0.05, '#fef3c7', '#b45309', 0.012);
            ctx.restore();
            break;
        }
        case 'xmas_vintage_post_stamp': {
            // 📮 北极圣诞航空邮票贴纸 (白齿孔+红绿条纹边框+圣诞松+12.25邮戳)
            ctx.save();
            ctx.rotate(-0.06 + Math.sin(t * 2.2) * 0.025);
            const sw = 0.68, sh = 0.78;
            roundBox(-sw / 2, -sh / 2, sw, sh, 0.03, '#fffcf5', '#e2e8f0', 0.015);
            // Dashed candy airmail inner border
            ctx.save();
            ctx.setLineDash([0.05, 0.05]);
            ctx.strokeStyle = '#dc2626';
            ctx.lineWidth = 0.024;
            ctx.beginPath();
            ctx.rect(-0.29, -0.34, 0.58, 0.68);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.restore();
            // Winter stamp inner vignette
            const sg = _holidayLinGrad(ctx, 0, -0.28, 0, 0.22, [
                [0, '#0f2942'], [0.65, '#1e4d6b'], [1, '#7f1d1d'],
            ], '#1e3a5f');
            roundBox(-0.24, -0.28, 0.48, 0.50, 0.02, sg);
            // Tiny golden pine + star inside stamp
            ctx.fillStyle = '#15803d';
            ctx.beginPath(); ctx.moveTo(-0.04, -0.14); ctx.lineTo(-0.17, 0.16); ctx.lineTo(0.09, 0.16); ctx.closePath(); ctx.fill();
            ctx.fillStyle = '#fde047';
            _holidayStarPolygon(ctx, -0.04, -0.17, 4, 0.055, 0.02, -Math.PI / 2);
            ctx.fill();
            // Postmark stamp circle + lines
            circle(0.13, -0.06, 0.11, 'rgba(255,255,255,0.10)', 'rgba(253, 224, 71, 0.85)', 0.014);
            if (typeof ctx.fillText === 'function') {
                ctx.fillStyle = '#991b1b';
                ctx.font = '900 0.09px Georgia, serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText('DEC 25', 0, 0.29);
            }
            ctx.restore();
            break;
        }
        case 'xmas_cinnamon_orange': {
            // 🍊 2026 Cottagecore 肉桂干橙片松枝花环 + 八角麻绳
            _holidayPineSprig(ctx, -0.18, 0.18, -0.75, 0.34);
            _holidayPineSprig(ctx, 0.18, -0.18, 2.35, 0.32);
            // Dried amber orange slice
            circle(0, 0, 0.29, _holidayRadGrad(ctx, -0.05, -0.05, 0.03, 0, 0, 0.29, [
                [0, '#fb923c'], [0.7, '#ea580c'], [1, '#9a3412'],
            ], '#ea580c'), '#fed7aa', 0.026);
            circle(0, 0, 0.24, null, '#fff7ed', 0.014);
            for (let s = 0; s < 8; s++) {
                ctx.save();
                ctx.rotate((s * Math.PI) / 4);
                ctx.fillStyle = 'rgba(255, 237, 213, 0.55)';
                ctx.beginPath();
                ctx.moveTo(0.02, 0.01);
                ctx.lineTo(0.20, 0.04);
                ctx.lineTo(0.20, -0.04);
                ctx.closePath();
                ctx.fill();
                ctx.restore();
            }
            // Crossed cinnamon sticks
            for (const ang of [0.5, -0.45]) {
                ctx.save();
                ctx.translate(0.14, 0.16);
                ctx.rotate(ang + Math.sin(t * 2) * 0.02);
                roundBox(-0.18, -0.038, 0.36, 0.076, 0.02, '#78350f', '#451a03', 0.012);
                ctx.restore();
            }
            _holidayGlossyBerry(ctx, 0.16, 0.16, 0.042);
            break;
        }
        case 'xmas_champagne_cranberry': {
            // 🥂 蔓越莓冬日香槟高脚杯 + 气泡上升 + 迷迭香叶
            const tilt = Math.sin(t * 2.5) * 0.04;
            ctx.save();
            ctx.rotate(tilt);
            // Foot & Stem
            roundBox(-0.15, 0.33, 0.30, 0.04, 0.02, '#e2e8f0', '#94a3b8', 0.01);
            ctx.strokeStyle = '#cbd5e1';
            ctx.lineWidth = 0.032;
            ctx.beginPath(); ctx.moveTo(0, 0.08); ctx.lineTo(0, 0.33); ctx.stroke();
            // Flute bowl + rosé champagne
            ctx.fillStyle = 'rgba(226, 232, 240, 0.35)';
            ctx.strokeStyle = '#f8fafc';
            ctx.lineWidth = 0.02;
            ctx.beginPath();
            ctx.moveTo(-0.22, -0.26);
            ctx.lineTo(0.22, -0.26);
            ctx.quadraticCurveTo(0.20, 0.09, 0, 0.10);
            ctx.quadraticCurveTo(-0.20, 0.09, -0.22, -0.26);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = _holidayLinGrad(ctx, 0, -0.18, 0, 0.09, [
                [0, '#fda4af'], [0.45, '#fde68a'], [1, '#f59e0b'],
            ], '#fde68a');
            ctx.beginPath();
            ctx.moveTo(-0.18, -0.14);
            ctx.lineTo(0.18, -0.14);
            ctx.quadraticCurveTo(0.16, 0.07, 0, 0.08);
            ctx.quadraticCurveTo(-0.16, 0.07, -0.18, -0.14);
            ctx.closePath();
            ctx.fill();
            // Floating ruby cranberries & fizz bubbles
            _holidayGlossyBerry(ctx, -0.06, -0.10, 0.042);
            _holidayGlossyBerry(ctx, 0.06, -0.13, 0.038);
            const bubOff = (t * 0.35) % 0.18;
            circle(0, -0.02 - bubOff * 0.5, 0.018, '#ffffff');
            circle(-0.08, -0.18 - bubOff * 0.8, 0.016, '#fef9c3');
            _holidayPineSprig(ctx, 0.11, -0.12, 0.55, 0.24);
            ctx.restore();
            break;
        }
        case 'xmas_starlight_lantern': {
            // 🏮 黄铜六角星光提灯 + 温暖闪烁烛焰
            const flicker = 0.92 + Math.sin(t * 7.8) * 0.08 + Math.cos(t * 13.1) * 0.04;
            circle(0, -0.34, 0.065, null, '#d97706', 0.022);
            // Peaked brass cap
            ctx.fillStyle = _holidayLinGrad(ctx, -0.22, -0.30, 0.22, -0.14, [
                [0, '#78350f'], [0.5, '#f59e0b'], [1, '#451a03'],
            ], '#b45309');
            ctx.beginPath();
            ctx.moveTo(0, -0.32);
            ctx.lineTo(0.24, -0.14);
            ctx.lineTo(-0.24, -0.14);
            ctx.closePath();
            ctx.fill();
            // Glass glow chamber
            roundBox(-0.19, -0.14, 0.38, 0.42, 0.02, _holidayRadGrad(ctx, 0, 0.04, 0.02, 0, 0.06, 0.28, [
                [0, '#fef08a'], [0.45, '#f59e0b'], [1, '#7c2d12'],
            ], '#f59e0b'), '#d97706', 0.024);
            // Warm flickering flame inside
            ctx.save();
            ctx.translate(0, 0.08);
            ctx.scale(flicker, flicker);
            ctx.fillStyle = '#fffbeb';
            ctx.beginPath();
            ctx.moveTo(0, -0.14);
            ctx.quadraticCurveTo(0.08, -0.02, 0, 0.05);
            ctx.quadraticCurveTo(-0.08, -0.02, 0, -0.14);
            ctx.fill();
            ctx.restore();
            // Lantern mullions & pedestal
            ctx.strokeStyle = '#78350f';
            ctx.lineWidth = 0.018;
            ctx.beginPath(); ctx.moveTo(-0.06, -0.14); ctx.lineTo(-0.06, 0.28); ctx.moveTo(0.06, -0.14); ctx.lineTo(0.06, 0.28); ctx.stroke();
            roundBox(-0.24, 0.28, 0.48, 0.09, 0.025, '#92400e', '#451a03', 0.015);
            break;
        }
        case 'xmas_sugar_plum_bow': {
            // 🎀 Coquette 2026 香槟粉丝绒双层大蝴蝶结 + 金边珍珠结心
            const sway = Math.sin(t * 2.6) * 0.04;
            ctx.save();
            ctx.rotate(sway);
            for (const dir of [-1, 1]) {
                ctx.fillStyle = _holidayLinGrad(ctx, 0, -0.04, dir * 0.24, 0.38, [
                    [0, '#be123c'], [0.5, '#fb7185'], [1, '#fecdd3'],
                ], '#f43f5e');
                ctx.beginPath();
                ctx.moveTo(dir * 0.03, 0.02);
                ctx.quadraticCurveTo(dir * 0.16, 0.18, dir * 0.24, 0.36);
                ctx.lineTo(dir * 0.12, 0.38);
                ctx.quadraticCurveTo(dir * 0.08, 0.20, dir * 0.01, 0.04);
                ctx.closePath();
                ctx.fill();
                // Double layered puffy loops with champagne gold rim
                ctx.fillStyle = _holidayLinGrad(ctx, 0, -0.26, dir * 0.34, 0.14, [
                    [0, '#ffe4e6'], [0.45, '#f43f5e'], [1, '#9f1239'],
                ], '#fb7185');
                ctx.strokeStyle = '#fde68a';
                ctx.lineWidth = 0.018;
                ctx.beginPath();
                ctx.moveTo(0, 0);
                ctx.bezierCurveTo(dir * 0.14, -0.30, dir * 0.38, -0.22, dir * 0.34, 0.04);
                ctx.bezierCurveTo(dir * 0.28, 0.16, dir * 0.10, 0.10, 0, 0.02);
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
            }
            // Pearl center clasp
            circle(0, 0.01, 0.072, _holidayRadGrad(ctx, -0.02, -0.02, 0.01, 0, 0, 0.07, [
                [0, '#ffffff'], [0.65, '#ffe4e6'], [1, '#fda4af'],
            ], '#fff1f2'), '#f59e0b', 0.016);
            ctx.restore();
            break;
        }
        case 'xmas_snowy_cabin': {
            // 🏔️ 雪顶暖灯圣诞小木屋 + 袅袅上升白烟 + 门上冬青花环
            const puff = (t * 0.38) % 0.22;
            // Chimney + drifting warm smoke puffs
            roundBox(0.12, -0.34, 0.09, 0.18, 0.01, '#7f1d1d', '#450a0a', 0.01);
            circle(0.17 + Math.sin(t * 2.5) * 0.03, -0.38 - puff * 0.45, 0.045, 'rgba(255,255,255,0.72)');
            circle(0.22 + Math.cos(t * 2.1) * 0.04, -0.45 - puff * 0.65, 0.034, 'rgba(255,255,255,0.52)');
            // Timber walls
            roundBox(-0.26, -0.02, 0.52, 0.34, 0.02, '#78350f', '#451a03', 0.015);
            // Warm glowing amber window & oak door
            roundBox(-0.19, 0.06, 0.16, 0.14, 0.015, '#fde047', '#451a03', 0.014);
            roundBox(0.05, 0.08, 0.13, 0.24, [0.06, 0.06, 0, 0], '#451a03', '#d97706', 0.012);
            circle(0.115, 0.16, 0.042, '#15803d', '#dc2626', 0.014);
            // Pitched snowy roof
            ctx.fillStyle = '#991b1b';
            ctx.beginPath(); ctx.moveTo(0, -0.34); ctx.lineTo(-0.34, 0.02); ctx.lineTo(0.34, 0.02); ctx.closePath(); ctx.fill();
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 0.065;
            ctx.beginPath(); ctx.moveTo(-0.33, 0.01); ctx.lineTo(0, -0.34); ctx.lineTo(0.33, 0.01); ctx.stroke();
            break;
        }
        case 'xmas_nutcracker_drum': {
            // 🥁 圣诞胡桃夹子红金军鼓 + 交叉金鼓槌
            const tap = Math.sin(t * 6.5) * 0.05;
            // Crossed golden drumsticks
            for (const dir of [-1, 1]) {
                ctx.save();
                ctx.translate(0, -0.18 + (dir < 0 ? tap : -tap));
                ctx.rotate(dir * 0.42);
                ctx.strokeStyle = '#fde68a';
                ctx.lineWidth = 0.028;
                ctx.beginPath(); ctx.moveTo(-0.22, -0.14); ctx.lineTo(0.18, 0.04); ctx.stroke();
                circle(-0.22, -0.14, 0.042, '#fffdf5', '#b45309', 0.012);
                ctx.restore();
            }
            // Drum shell
            roundBox(-0.26, -0.10, 0.52, 0.36, 0.04, _holidayLinGrad(ctx, -0.26, 0, 0.26, 0, [
                [0, '#991b1b'], [0.45, '#dc2626'], [1, '#7f1d1d'],
            ], '#dc2626'), '#d4af37', 0.02);
            // Gold zig-zag tension cords
            ctx.strokeStyle = '#fde047';
            ctx.lineWidth = 0.02;
            ctx.beginPath();
            ctx.moveTo(-0.22, -0.08); ctx.lineTo(-0.11, 0.24); ctx.lineTo(0, -0.08);
            ctx.lineTo(0.11, 0.24); ctx.lineTo(0.22, -0.08);
            ctx.stroke();
            // Cream top & bottom rims
            roundBox(-0.28, -0.13, 0.56, 0.06, 0.025, '#fffdf7', '#d97706', 0.014);
            roundBox(-0.28, 0.22, 0.56, 0.06, 0.025, '#fffdf7', '#d97706', 0.014);
            break;
        }
        case 'xmas_grace_sailboat': {
            // ⛵ 圣夜彩灯恩典帆船：星光水波摇曳 + 船帆圣诞冬青花环 + 桅顶伯利恒八芒金星 + 闪烁暖金圣诞串灯
            const rock = Math.sin(t * 2.2) * 0.065;
            const waveShift = Math.sin(t * 3.1) * 0.03;
            // Shimmering starlight water ripples below hull
            ctx.strokeStyle = 'rgba(125, 211, 252, 0.78)';
            ctx.lineWidth = 0.022;
            ctx.beginPath();
            ctx.moveTo(-0.38 + waveShift, 0.31);
            ctx.quadraticCurveTo(-0.18, 0.26, 0, 0.31);
            ctx.quadraticCurveTo(0.18, 0.36, 0.38 + waveShift, 0.30);
            ctx.stroke();
            ctx.strokeStyle = 'rgba(253, 224, 71, 0.62)';
            ctx.lineWidth = 0.016;
            ctx.beginPath();
            ctx.moveTo(-0.28 - waveShift, 0.37);
            ctx.quadraticCurveTo(0, 0.33, 0.28 - waveShift, 0.37);
            ctx.stroke();

            ctx.save();
            ctx.rotate(rock);
            // Golden mast
            ctx.strokeStyle = '#d97706';
            ctx.lineWidth = 0.028;
            ctx.beginPath(); ctx.moveTo(-0.02, -0.34); ctx.lineTo(-0.02, 0.16); ctx.stroke();
            // Billowing cream-gold main sail + ruby jib sail
            ctx.fillStyle = _holidayLinGrad(ctx, -0.02, -0.30, 0.30, 0.10, [
                [0, '#fffdf7'], [0.65, '#fef3c7'], [1, '#fde68a'],
            ], '#fffbeb');
            ctx.strokeStyle = '#f59e0b';
            ctx.lineWidth = 0.015;
            ctx.beginPath();
            ctx.moveTo(0, -0.30);
            ctx.quadraticCurveTo(0.32, -0.10, 0.27, 0.11);
            ctx.lineTo(0, 0.11);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = _holidayLinGrad(ctx, -0.30, 0.08, -0.04, -0.24, [
                [0, '#fecdd3'], [0.55, '#fff1f2'], [1, '#ffffff'],
            ], '#fff1f2');
            ctx.beginPath();
            ctx.moveTo(-0.04, -0.25);
            ctx.quadraticCurveTo(-0.27, -0.06, -0.29, 0.11);
            ctx.lineTo(-0.04, 0.11);
            ctx.closePath();
            ctx.fill();

            // Holly wreath on main sail
            circle(0.11, -0.05, 0.062, null, '#15803d', 0.028);
            _holidayGlossyBerry(ctx, 0.11, -0.11, 0.024);
            _holidayGlossyBerry(ctx, 0.16, -0.03, 0.022);

            // Mahogany & crimson-gold hull
            ctx.fillStyle = _holidayLinGrad(ctx, -0.34, 0.12, 0.34, 0.28, [
                [0, '#991b1b'], [0.5, '#b91c1c'], [1, '#78350f'],
            ], '#991b1b');
            ctx.strokeStyle = '#fde047';
            ctx.lineWidth = 0.02;
            ctx.beginPath();
            ctx.moveTo(-0.36, 0.13);
            ctx.lineTo(0.36, 0.13);
            ctx.quadraticCurveTo(0.26, 0.28, 0, 0.28);
            ctx.quadraticCurveTo(-0.26, 0.28, -0.36, 0.13);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            // Twinkling Christmas fairy lights strung along hull & rigging
            const bulbPalette = ['#fde047', '#ef4444', '#22c55e', '#38bdf8', '#fde047'];
            for (let b = 0; b < 5; b++) {
                const bx = -0.24 + b * 0.12;
                const by = 0.18 + Math.sin(b * 1.1) * 0.015;
                const pulse = 0.8 + 0.25 * Math.sin(t * 7 + b * 1.4);
                circle(bx, by, 0.026 * pulse, bulbPalette[b], '#ffffff', 0.008);
            }

            // Radiant Bethlehem 8-point star at masthead
            const starPulse = 0.92 + 0.14 * Math.sin(t * 5.2);
            ctx.save();
            ctx.translate(-0.02, -0.37);
            ctx.scale(starPulse, starPulse);
            ctx.fillStyle = '#fde047';
            ctx.beginPath();
            ctx.moveTo(0, -0.10); ctx.lineTo(0.024, -0.024); ctx.lineTo(0.10, 0);
            ctx.lineTo(0.024, 0.024); ctx.lineTo(0, 0.10); ctx.lineTo(-0.024, 0.024);
            ctx.lineTo(-0.10, 0); ctx.lineTo(-0.024, -0.024);
            ctx.closePath();
            ctx.fill();
            circle(0, 0, 0.028, '#ffffff');
            ctx.restore();
            ctx.restore();
            break;
        }
        case 'xmas_noah_peace_ark': {
            // 🚢 诺亚圣诞和平灯船：暖窗木方舟 + 船头松枝红丝绒结 + 金色彩虹圣约弧 + 衔冬青白鸽伴飞
            const bob = Math.sin(t * 2.0) * 0.02;
            const rock = Math.cos(t * 1.8) * 0.045;
            // Golden promise rainbow halo behind ark
            ctx.strokeStyle = 'rgba(253, 224, 71, 0.55)';
            ctx.lineWidth = 0.026;
            ctx.beginPath(); ctx.arc(0, 0.08, 0.36, Math.PI * 1.12, Math.PI * 1.88); ctx.stroke();
            ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
            ctx.lineWidth = 0.02;
            ctx.beginPath(); ctx.arc(0, 0.08, 0.325, Math.PI * 1.14, Math.PI * 1.86); ctx.stroke();

            ctx.save();
            ctx.translate(0, bob);
            ctx.rotate(rock);
            // Cozy wooden cabin + snowy red pitched roof
            roundBox(-0.22, -0.10, 0.44, 0.22, 0.03, '#92400e', '#451a03', 0.016);
            ctx.fillStyle = '#b91c1c';
            ctx.beginPath(); ctx.moveTo(-0.27, -0.08); ctx.lineTo(0, -0.25); ctx.lineTo(0.27, -0.08); ctx.closePath(); ctx.fill();
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 0.038;
            ctx.beginPath(); ctx.moveTo(-0.26, -0.08); ctx.lineTo(0, -0.25); ctx.lineTo(0.26, -0.08); ctx.stroke();
            // Warm glowing cabin porthole windows
            for (const wx of [-0.12, 0, 0.12]) {
                circle(wx, 0.01, 0.042, '#fef08a', '#78350f', 0.014);
            }
            // Ark curved hull with pine garland
            ctx.fillStyle = _holidayLinGrad(ctx, -0.38, 0.08, 0.38, 0.28, [
                [0, '#78350f'], [0.5, '#b45309'], [1, '#451a03'],
            ], '#78350f');
            ctx.strokeStyle = '#fde68a';
            ctx.lineWidth = 0.018;
            ctx.beginPath();
            ctx.moveTo(-0.39, 0.08);
            ctx.quadraticCurveTo(0, 0.13, 0.39, 0.08);
            ctx.quadraticCurveTo(0.29, 0.29, 0, 0.29);
            ctx.quadraticCurveTo(-0.29, 0.29, -0.39, 0.08);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            // Festive green pine swag & red bow at bow
            ctx.strokeStyle = '#15803d';
            ctx.lineWidth = 0.032;
            ctx.beginPath();
            ctx.moveTo(-0.28, 0.15); ctx.quadraticCurveTo(-0.14, 0.22, 0, 0.16); ctx.quadraticCurveTo(0.14, 0.22, 0.28, 0.15);
            ctx.stroke();
            _holidayGlossyBerry(ctx, 0, 0.16, 0.032);
            _holidayGlossyBerry(ctx, -0.14, 0.20, 0.024);
            _holidayGlossyBerry(ctx, 0.14, 0.20, 0.024);
            ctx.restore();

            // Fluttering tiny white peace dove above roof
            const flap = Math.sin(t * 9.0) * 0.05;
            ctx.save();
            ctx.translate(0.18, -0.30 + Math.sin(t * 3.5) * 0.02);
            circle(0, 0, 0.048, '#ffffff', '#bae6fd', 0.01);
            ctx.fillStyle = '#f8fafc';
            ctx.beginPath();
            ctx.moveTo(-0.01, -0.01);
            ctx.quadraticCurveTo(-0.09, -0.10 - flap, -0.02, -0.09);
            ctx.quadraticCurveTo(0.05, -0.11 + flap, 0.04, -0.01);
            ctx.fill();
            circle(0.045, -0.01, 0.018, '#22c55e');
            ctx.restore();
            break;
        }
        case 'xmas_santa_bell_lamb': {
            // 🐑 圣诞红帽金铃小绵羊：蓬松奶油羊毛云团 + 弹跳白绒球圣诞红帽 + 颈间摇摆金铃铛
            const hop = Math.abs(Math.sin(t * 2.8)) * -0.025;
            const bellSwing = Math.sin(t * 6.0) * 0.16;
            ctx.save();
            ctx.translate(0, hop);
            // Little hooves
            roundBox(-0.15, 0.24, 0.065, 0.11, 0.025, '#451a03');
            roundBox(0.085, 0.24, 0.065, 0.11, 0.025, '#451a03');
            // Fluffy scalloped wool body cloud
            const woolPts = [
                [-0.18, 0.10, 0.11], [0.18, 0.10, 0.11], [-0.12, 0.20, 0.105], [0.12, 0.20, 0.105],
                [0, 0.21, 0.115], [-0.14, -0.01, 0.105], [0.14, -0.01, 0.105], [0, 0.08, 0.15],
            ];
            for (const [wx, wy, wr] of woolPts) {
                circle(wx, wy, wr, '#fffdf7', '#fde68a', 0.012);
            }
            // Cute droopy lamb ears
            ctx.fillStyle = '#fed7aa';
            ctx.strokeStyle = '#d97706';
            ctx.lineWidth = 0.012;
            for (const dir of [-1, 1]) {
                ctx.save();
                ctx.translate(dir * 0.19, -0.05);
                ctx.rotate(dir * 0.42);
                ctx.beginPath();
                ctx.ellipse(0, 0, 0.07, 0.036, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
                ctx.restore();
            }
            // Warm cream face + rosy cheeks + gentle smile
            circle(0, -0.04, 0.145, '#ffedd5', '#f59e0b', 0.014);
            for (const wx of [-0.07, 0, 0.07]) {
                circle(wx, -0.16, 0.055, '#ffffff');
            }
            circle(-0.055, -0.04, 0.02, '#1e293b');
            circle(0.055, -0.04, 0.02, '#1e293b');
            circle(-0.09, 0.005, 0.026, 'rgba(251, 113, 133, 0.55)');
            circle(0.09, 0.005, 0.026, 'rgba(251, 113, 133, 0.55)');
            ctx.strokeStyle = '#78350f';
            ctx.lineWidth = 0.015;
            ctx.beginPath();
            ctx.moveTo(-0.03, 0.025); ctx.quadraticCurveTo(0, 0.055, 0.03, 0.025);
            ctx.stroke();

            // Red velvet Santa hat with fluffy brim & bouncing pom-pom
            ctx.fillStyle = _holidayLinGrad(ctx, -0.16, -0.38, 0.22, -0.16, [
                [0, '#ef4444'], [0.55, '#dc2626'], [1, '#991b1b'],
            ], '#dc2626');
            ctx.beginPath();
            ctx.moveTo(-0.17, -0.18);
            ctx.quadraticCurveTo(-0.02, -0.44, 0.23, -0.26);
            ctx.lineTo(0.16, -0.18);
            ctx.closePath();
            ctx.fill();
            roundBox(-0.19, -0.22, 0.38, 0.072, 0.036, '#ffffff', '#e2e8f0', 0.012);
            circle(0.24, -0.25 + Math.sin(t * 5.2) * 0.018, 0.052, '#ffffff', '#cbd5e1', 0.01);

            // Red ribbon collar + swaying golden jingle bell
            roundBox(-0.12, 0.085, 0.24, 0.042, 0.02, '#dc2626', '#fde047', 0.01);
            ctx.save();
            ctx.translate(0, 0.125);
            ctx.rotate(bellSwing);
            circle(0, 0.038, 0.052, _holidayRadGrad(ctx, -0.015, 0.02, 0.01, 0, 0.038, 0.055, [
                [0, '#fef9c3'], [0.55, '#facc15'], [1, '#b45309'],
            ], '#facc15'), '#78350f', 0.012);
            circle(0, 0.055, 0.014, '#78350f');
            ctx.restore();
            ctx.restore();
            break;
        }
        case 'xmas_bethlehem_scarf_lamb': {
            // 🐑 伯利恒围巾牧羊小羔羊：神圣金光环 + 红绿针织暖围巾 + 顶部伯利恒圣星芒
            const breathe = Math.sin(t * 2.4) * 0.015;
            // Sacred golden Nativity halo ring
            circle(0, -0.08, 0.25, 'rgba(254, 240, 138, 0.16)', '#fde047', 0.022);
            ctx.save();
            ctx.translate(0, breathe);
            // Lying cozy wool body
            for (const [wx, wy, wr] of [[-0.17, 0.16, 0.11], [0.17, 0.16, 0.11], [0, 0.18, 0.135], [-0.09, 0.08, 0.11], [0.09, 0.08, 0.11]]) {
                circle(wx, wy, wr, '#fffbeb', '#fcd34d', 0.012);
            }
            // Gentle head & ears
            for (const dir of [-1, 1]) {
                ctx.save();
                ctx.translate(dir * 0.17, -0.05);
                ctx.rotate(dir * 0.35);
                ctx.fillStyle = '#fde68a';
                ctx.beginPath(); ctx.ellipse(0, 0, 0.062, 0.032, 0, 0, Math.PI * 2); ctx.fill();
                ctx.restore();
            }
            circle(0, -0.04, 0.132, '#fff7ed', '#d97706', 0.013);
            circle(-0.05, -0.15, 0.05, '#ffffff');
            circle(0.05, -0.15, 0.05, '#ffffff');
            circle(0, -0.17, 0.056, '#ffffff');
            // Peaceful closed praying eyes
            ctx.strokeStyle = '#451a03';
            ctx.lineWidth = 0.016;
            ctx.beginPath();
            ctx.arc(-0.05, -0.04, 0.024, 0.15 * Math.PI, 0.85 * Math.PI);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(0.05, -0.04, 0.024, 0.15 * Math.PI, 0.85 * Math.PI);
            ctx.stroke();

            // Red & pine-green striped Christmas knit scarf + fluttering tail
            roundBox(-0.145, 0.055, 0.29, 0.062, 0.028, '#dc2626', '#ffffff', 0.01);
            roundBox(-0.07, 0.055, 0.055, 0.062, 0.01, '#15803d');
            roundBox(0.035, 0.055, 0.055, 0.062, 0.01, '#15803d');
            ctx.save();
            ctx.translate(0.09, 0.11);
            ctx.rotate(Math.sin(t * 3.8) * 0.10);
            roundBox(-0.035, 0, 0.07, 0.17, 0.02, '#dc2626', '#fde047', 0.01);
            roundBox(-0.035, 0.06, 0.07, 0.045, 0.006, '#15803d');
            ctx.restore();
            ctx.restore();

            // Overhead Bethlehem star
            const sp = 0.9 + 0.15 * Math.sin(t * 4.8);
            ctx.save();
            ctx.translate(0, -0.34);
            ctx.scale(sp, sp);
            ctx.fillStyle = '#fde047';
            ctx.beginPath();
            ctx.moveTo(0, -0.095); ctx.lineTo(0.022, -0.022); ctx.lineTo(0.095, 0);
            ctx.lineTo(0.022, 0.022); ctx.lineTo(0, 0.095); ctx.lineTo(-0.022, 0.022);
            ctx.lineTo(-0.095, 0); ctx.lineTo(-0.022, -0.022);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
            break;
        }
        case 'xmas_swirl_lollipop': {
            // 🍭 圣诞红绿漩涡棒棒糖：旋转薄荷红白绿风车糖盘 + 琉璃高光 + 丝带金结
            // Candy stick
            roundBox(-0.026, 0.04, 0.052, 0.36, 0.024, '#ffffff', '#cbd5e1', 0.01);
            // Spinning peppermint pinwheel disc
            ctx.save();
            ctx.translate(0, -0.09);
            ctx.rotate(t * 1.15);
            const r = 0.245;
            const wedgeColors = ['#dc2626', '#ffffff', '#16a34a', '#ffffff', '#dc2626', '#ffffff', '#16a34a', '#ffffff'];
            for (let w = 0; w < 8; w++) {
                const a0 = (w * Math.PI) / 4;
                const a1 = a0 + Math.PI / 4;
                ctx.fillStyle = wedgeColors[w];
                ctx.beginPath();
                ctx.moveTo(0, 0);
                ctx.arc(0, 0, r, a0, a1);
                ctx.closePath();
                ctx.fill();
            }
            circle(0, 0, r, null, '#fde047', 0.02);
            circle(0, 0, 0.052, '#fffbeb', '#dc2626', 0.014);
            ctx.restore();
            // Glossy glass highlight arc
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
            ctx.lineWidth = 0.028;
            ctx.beginPath();
            ctx.arc(0, -0.09, 0.19, Math.PI * 1.15, Math.PI * 1.62);
            ctx.stroke();
            // Festive red-gold bow on stick
            for (const dir of [-1, 1]) {
                ctx.fillStyle = '#e11d48';
                ctx.strokeStyle = '#fde047';
                ctx.lineWidth = 0.012;
                ctx.beginPath();
                ctx.moveTo(0, 0.17);
                ctx.quadraticCurveTo(dir * 0.16, 0.09, dir * 0.14, 0.22);
                ctx.quadraticCurveTo(dir * 0.08, 0.26, 0, 0.19);
                ctx.fill();
                ctx.stroke();
            }
            circle(0, 0.18, 0.034, '#facc15', '#991b1b', 0.01);
            break;
        }
        case 'xmas_double_candy_heart': {
            // 🍬 冬青蝴蝶结双拐杖糖：双拐杖糖拼成圣诞爱心 + 松枝红果 + 双金铃摇曳
            const pulse = 1 + Math.sin(t * 3.0) * 0.03;
            ctx.save();
            ctx.scale(pulse, pulse);
            for (const dir of [-1, 1]) {
                ctx.save();
                // Outer red cane heart half
                ctx.strokeStyle = '#dc2626';
                ctx.lineWidth = 0.082;
                ctx.lineCap = 'round';
                ctx.beginPath();
                ctx.moveTo(0, 0.30);
                ctx.bezierCurveTo(dir * 0.34, 0.08, dir * 0.38, -0.28, dir * 0.15, -0.30);
                ctx.quadraticCurveTo(dir * 0.02, -0.30, dir * 0.02, -0.15);
                ctx.stroke();
                // Dashed white peppermint stripes
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 0.072;
                if (typeof ctx.setLineDash === 'function') ctx.setLineDash([0.055, 0.065]);
                ctx.stroke();
                if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
                ctx.restore();
            }
            // Center holly sprigs, red bow & twin golden bells
            _holidayPineSprig(ctx, -0.06, 0.04, -1.1, 0.22);
            _holidayPineSprig(ctx, 0.06, 0.04, 1.1, 0.22);
            for (const dir of [-1, 1]) {
                circle(dir * 0.085, 0.03, 0.055, '#15803d', '#fde047', 0.012);
            }
            circle(-0.04, 0.09, 0.045, '#facc15', '#92400e', 0.012);
            circle(0.04, 0.09, 0.045, '#facc15', '#92400e', 0.012);
            _holidayGlossyBerry(ctx, 0, 0.02, 0.036);
            _holidayGlossyBerry(ctx, -0.035, 0.04, 0.028);
            _holidayGlossyBerry(ctx, 0.035, 0.04, 0.028);
            ctx.restore();
            break;
        }
        case 'xmas_pom_bell_santa_hat': {
            // 🎅 金铃摇摆毛球大圣诞帽：饱满3D红丝绒帽身 + 冬青红果雪绒帽檐 + 帽尖大绒球与摇摆金铃铛
            const nod = Math.sin(t * 3.4) * 0.055;
            ctx.save();
            ctx.rotate(nod);
            // Rich crimson velvet cone drooping right
            ctx.fillStyle = _holidayLinGrad(ctx, -0.28, -0.34, 0.30, 0.16, [
                [0, '#f43f5e'], [0.45, '#dc2626'], [1, '#7f1d1d'],
            ], '#dc2626');
            ctx.strokeStyle = '#fde68a';
            ctx.lineWidth = 0.016;
            ctx.beginPath();
            ctx.moveTo(-0.30, 0.14);
            ctx.bezierCurveTo(-0.24, -0.36, 0.12, -0.40, 0.31, -0.06);
            ctx.quadraticCurveTo(0.24, 0.04, 0.18, -0.08);
            ctx.quadraticCurveTo(0.06, -0.16, 0.24, 0.14);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            // Puffy scalloped white fur brim
            roundBox(-0.33, 0.10, 0.60, 0.13, 0.065, '#ffffff', '#e2e8f0', 0.016);
            for (let p = 0; p < 5; p++) {
                circle(-0.24 + p * 0.105, 0.165, 0.062, '#fffdf9');
            }
            // Holly sprig & ruby berries tucked into brim
            _holidayPineSprig(ctx, -0.18, 0.13, -0.7, 0.18);
            _holidayGlossyBerry(ctx, -0.20, 0.14, 0.032);
            _holidayGlossyBerry(ctx, -0.155, 0.16, 0.026);

            // Bouncy white fur pom-pom + dangling golden jingle bell
            const pomBob = Math.sin(t * 6.0) * 0.022;
            circle(0.31, -0.03 + pomBob, 0.072, '#ffffff', '#cbd5e1', 0.012);
            circle(0.31 + Math.sin(t * 7.5) * 0.02, 0.065 + pomBob, 0.046, '#facc15', '#92400e', 0.012);
            circle(0.31 + Math.sin(t * 7.5) * 0.02, 0.082 + pomBob, 0.013, '#78350f');
            ctx.restore();
            break;
        }
        case 'xmas_candy_surprise_sack': {
            // 🎁 圣诞帽惊喜糖果礼袋：金绳束口红丝绒礼袋 + 冒出棒棒糖/拐杖糖/金礼盒 + 飞升星尘
            const bounce = Math.abs(Math.sin(t * 3.2)) * -0.02;
            ctx.save();
            ctx.translate(0, bounce);
            // Treats peeking out of sack mouth: mini gift box, candy cane & lollipop
            roundBox(-0.18, -0.29, 0.15, 0.15, 0.02, '#16a34a', '#fde047', 0.016);
            ctx.strokeStyle = '#dc2626';
            ctx.lineWidth = 0.048;
            ctx.beginPath();
            ctx.moveTo(0.04, -0.10);
            ctx.lineTo(0.04, -0.28);
            ctx.arc(0.10, -0.28, 0.06, Math.PI, 0, false);
            ctx.stroke();
            circle(0.17, -0.22, 0.072, '#ec4899', '#ffffff', 0.016);

            // Plump crimson velvet gift sack body
            ctx.fillStyle = _holidayRadGrad(ctx, -0.08, 0.06, 0.04, 0, 0.12, 0.34, [
                [0, '#ef4444'], [0.6, '#b91c1c'], [1, '#7f1d1d'],
            ], '#b91c1c');
            ctx.strokeStyle = '#fde047';
            ctx.lineWidth = 0.018;
            ctx.beginPath();
            ctx.moveTo(-0.16, -0.10);
            ctx.bezierCurveTo(-0.34, 0.02, -0.34, 0.34, 0, 0.35);
            ctx.bezierCurveTo(0.34, 0.34, 0.34, 0.02, 0.16, -0.10);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            // Ruffled velvet collar & golden tie cord + jingle bell
            roundBox(-0.19, -0.13, 0.38, 0.065, 0.03, '#ffffff', '#e2e8f0', 0.012);
            roundBox(-0.16, -0.08, 0.32, 0.042, 0.02, '#facc15', '#92400e', 0.01);
            circle(0, -0.03, 0.048, '#fde047', '#92400e', 0.012);
            // Sparkle star on sack belly
            ctx.fillStyle = '#fef08a';
            ctx.beginPath();
            ctx.moveTo(0, 0.06); ctx.lineTo(0.024, 0.13); ctx.lineTo(0.095, 0.155);
            ctx.lineTo(0.024, 0.18); ctx.lineTo(0, 0.25); ctx.lineTo(-0.024, 0.18);
            ctx.lineTo(-0.095, 0.155); ctx.lineTo(-0.024, 0.13);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
            break;
        }
        case 'xmas_na_cathedral_star_lantern': {
            // 🌟 北美哥特大教堂彩绘琉璃伯利恒星灯：旋转八芒彩窗花灯 + 暖金内芯光晕 + 摇曳红金流苏穗
            const spin = t * 0.55;
            const sway = Math.sin(t * 2.8) * 0.06;
            // Warm radiant halo behind lantern
            circle(0, -0.04, 0.34, _holidayRadGrad(ctx, 0, -0.04, 0.03, 0, -0.04, 0.34, [
                [0, 'rgba(254, 240, 138, 0.85)'], [0.55, 'rgba(245, 158, 11, 0.32)'], [1, 'rgba(245, 158, 11, 0)'],
            ], 'rgba(254, 240, 138, 0.28)'));
            // Hanging crimson-gold silk tassels at bottom
            for (const tx of [-0.08, 0.08]) {
                ctx.save();
                ctx.translate(tx, 0.18);
                ctx.rotate(sway);
                ctx.strokeStyle = '#dc2626';
                ctx.lineWidth = 0.024;
                ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 0.19); ctx.stroke();
                circle(0, 0.19, 0.024, '#facc15', '#92400e', 0.008);
                ctx.restore();
            }
            // Rotating 8-point stained-glass star
            ctx.save();
            ctx.translate(0, -0.04);
            ctx.rotate(spin);
            const facetColors = ['#dc2626', '#16a34a', '#f59e0b', '#0284c7', '#dc2626', '#16a34a', '#f59e0b', '#0284c7'];
            for (let i = 0; i < 8; i++) {
                ctx.save();
                ctx.rotate((i * Math.PI) / 4);
                ctx.fillStyle = facetColors[i];
                ctx.strokeStyle = '#fde047';
                ctx.lineWidth = 0.016;
                ctx.beginPath();
                ctx.moveTo(0, 0);
                ctx.lineTo(-0.075, -0.11);
                ctx.lineTo(0, -0.30);
                ctx.lineTo(0.075, -0.11);
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
                ctx.restore();
            }
            // Inner cathedral rose-window gold ring & glowing core
            circle(0, 0, 0.115, '#fffbeb', '#d97706', 0.02);
            circle(0, 0, 0.055, '#fde047', '#b45309', 0.014);
            ctx.restore();
            break;
        }
        case 'xmas_na_nativity_holy_manger': {
            // 👶 伯利恒圣婴圣光马槽：顶射圣光束 + 暖金稻草木马槽 + 襁褓圣婴柔光环
            const pulse = 0.92 + 0.12 * Math.sin(t * 3.4);
            // Descending Bethlehem starlight beam
            ctx.fillStyle = _holidayLinGrad(ctx, 0, -0.36, 0, 0.26, [
                [0, 'rgba(254, 240, 138, 0.62)'], [0.6, 'rgba(253, 224, 71, 0.20)'], [1, 'rgba(253, 224, 71, 0)'],
            ], 'rgba(254, 240, 138, 0.22)');
            ctx.beginPath();
            ctx.moveTo(-0.05, -0.34);
            ctx.lineTo(0.05, -0.34);
            ctx.lineTo(0.30, 0.24);
            ctx.lineTo(-0.30, 0.24);
            ctx.closePath();
            ctx.fill();
            // Overhead Bethlehem 8-point star
            ctx.save();
            ctx.translate(0, -0.33);
            ctx.scale(pulse, pulse);
            ctx.fillStyle = '#fde047';
            ctx.beginPath();
            ctx.moveTo(0, -0.10); ctx.lineTo(0.024, -0.024); ctx.lineTo(0.10, 0);
            ctx.lineTo(0.024, 0.024); ctx.lineTo(0, 0.10); ctx.lineTo(-0.024, 0.024);
            ctx.lineTo(-0.10, 0); ctx.lineTo(-0.024, -0.024);
            ctx.closePath();
            ctx.fill();
            circle(0, 0, 0.028, '#ffffff');
            ctx.restore();
            // Crossed rustic oak manger legs
            ctx.strokeStyle = '#78350f';
            ctx.lineWidth = 0.044;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(-0.24, 0.08); ctx.lineTo(0.20, 0.35);
            ctx.moveTo(0.24, 0.08); ctx.lineTo(-0.20, 0.35);
            ctx.stroke();
            // Manger wooden cradle trough
            ctx.fillStyle = '#92400e';
            ctx.strokeStyle = '#451a03';
            ctx.lineWidth = 0.018;
            ctx.beginPath();
            ctx.moveTo(-0.32, 0.02);
            ctx.lineTo(0.32, 0.02);
            ctx.lineTo(0.22, 0.19);
            ctx.lineTo(-0.22, 0.19);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            // Golden glowing straw wisps
            ctx.strokeStyle = '#facc15';
            ctx.lineWidth = 0.022;
            for (const sx of [-0.24, -0.14, -0.04, 0.06, 0.16, 0.24]) {
                ctx.beginPath();
                ctx.moveTo(sx, 0.03);
                ctx.lineTo(sx * 1.18, -0.035);
                ctx.stroke();
            }
            // Swaddled Baby Jesus & sacred halo
            circle(-0.06, -0.03, 0.095, 'rgba(254, 240, 138, 0.32)', '#fde047', 0.016);
            roundBox(-0.14, -0.05, 0.28, 0.10, 0.05, '#fffdf7', '#fde68a', 0.014);
            circle(-0.07, -0.01, 0.048, '#ffedd5', '#d97706', 0.01);
            break;
        }
        case 'xmas_na_magi_gold_chest': {
            // 👑 东方三博士黄金圣礼宝盒：皇家紫金镶宝石宝箱微启 + 升腾乳香星光金尘 + 三尖皇冠徽记
            const lidLift = Math.abs(Math.sin(t * 2.2)) * 0.045;
            // Rising golden frankincense sparkles from open seam
            for (let s = 0; s < 4; s++) {
                const up = ((t * 0.45 + s * 0.25) % 1) * 0.26;
                circle(-0.12 + s * 0.08, -0.06 - up, 0.022 * (1 - up * 2.2), '#fef08a');
            }
            // Arched royal gold & purple lid (lifts slightly to reveal inner light)
            ctx.save();
            ctx.translate(0, -lidLift);
            roundBox(-0.28, -0.22, 0.56, 0.16, [0.10, 0.10, 0.02, 0.02], _holidayLinGrad(ctx, -0.28, -0.22, 0.28, -0.06, [
                [0, '#b45309'], [0.5, '#facc15'], [1, '#92400e'],
            ], '#eab308'), '#78350f', 0.018);
            // Crown crest atop chest
            ctx.fillStyle = '#fde047';
            ctx.strokeStyle = '#92400e';
            ctx.lineWidth = 0.014;
            ctx.beginPath();
            ctx.moveTo(-0.12, -0.22);
            ctx.lineTo(-0.15, -0.34);
            ctx.lineTo(-0.05, -0.27);
            ctx.lineTo(0, -0.37);
            ctx.lineTo(0.05, -0.27);
            ctx.lineTo(0.15, -0.34);
            ctx.lineTo(0.12, -0.22);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            circle(0, -0.37, 0.022, '#ef4444');
            ctx.restore();

            // Glowing inner treasure slit
            roundBox(-0.25, -0.09, 0.50, 0.06, 0.02, '#fef9c3');

            // Lower royal purple & gold chest body with ruby/emerald jewels
            roundBox(-0.29, -0.05, 0.58, 0.33, 0.04, _holidayLinGrad(ctx, 0, -0.05, 0, 0.28, [
                [0, '#581c87'], [0.5, '#7e22ce'], [1, '#3b0764'],
            ], '#6b21a8'), '#facc15', 0.024);
            roundBox(-0.055, -0.06, 0.11, 0.14, 0.025, '#facc15', '#78350f', 0.014);
            circle(0, 0.01, 0.032, '#dc2626', '#fef08a', 0.01);
            circle(-0.17, 0.11, 0.028, '#16a34a', '#fde047', 0.01);
            circle(0.17, 0.11, 0.028, '#0284c7', '#fde047', 0.01);
            break;
        }
        case 'xmas_na_polar_express_train': {
            // 🚂 北美极地特快圣诞蒸汽小火车：红金复古蒸汽火车头 + 旋转金轮 + 喷薄白烟与暖黄车头灯束
            const chugY = Math.abs(Math.sin(t * 7.0)) * -0.018;
            // Drifting steam puffs from smokestack
            for (let p = 0; p < 3; p++) {
                const prog = (t * 0.55 + p * 0.33) % 1;
                const px = 0.16 - prog * 0.36;
                const py = -0.24 - prog * 0.16;
                circle(px, py, 0.042 + prog * 0.035, `rgba(255, 255, 255, ${(0.82 * (1 - prog)).toFixed(2)})`);
            }
            ctx.save();
            ctx.translate(0, chugY);
            // Warm headlight beam projecting right
            ctx.fillStyle = 'rgba(254, 240, 138, 0.35)';
            ctx.beginPath();
            ctx.moveTo(0.28, -0.04);
            ctx.lineTo(0.44, -0.14);
            ctx.lineTo(0.44, 0.08);
            ctx.closePath();
            ctx.fill();
            // Engineer cab (left) + green holiday roof + golden window
            roundBox(-0.33, -0.18, 0.25, 0.34, 0.025, '#b91c1c', '#fde047', 0.018);
            roundBox(-0.36, -0.22, 0.31, 0.055, 0.025, '#15803d', '#fde047', 0.014);
            roundBox(-0.27, -0.12, 0.13, 0.12, 0.02, '#fef08a', '#78350f', 0.014);
            // Boiler barrel + brass bands + flared smokestack
            roundBox(-0.08, -0.08, 0.34, 0.24, 0.03, '#dc2626', '#991b1b', 0.016);
            roundBox(0.04, -0.08, 0.04, 0.24, 0.008, '#facc15');
            roundBox(0.13, -0.23, 0.08, 0.15, 0.015, '#1e293b', '#facc15', 0.014);
            // Front holly wreath & golden cowcatcher
            circle(0.26, 0.03, 0.055, '#15803d', '#fde047', 0.014);
            _holidayGlossyBerry(ctx, 0.26, -0.02, 0.022);
            ctx.fillStyle = '#facc15';
            ctx.beginPath();
            ctx.moveTo(0.24, 0.16); ctx.lineTo(0.37, 0.26); ctx.lineTo(0.24, 0.26);
            ctx.closePath();
            ctx.fill();
            // Spinning golden wheels & connecting rod
            for (const wx of [-0.21, -0.02, 0.15]) {
                circle(wx, 0.23, 0.082, '#7f1d1d', '#facc15', 0.022);
                circle(wx, 0.23, 0.026, '#fde047');
            }
            const rodX = Math.cos(t * 7.0) * 0.035;
            const rodY = Math.sin(t * 7.0) * 0.022;
            roundBox(-0.22 + rodX, 0.22 + rodY, 0.38, 0.024, 0.012, '#fef08a', '#92400e', 0.008);
            ctx.restore();
            break;
        }
        case 'xmas_na_heaven_wax_letter': {
            // 💌 天堂火漆金十字圣诞来信：奶油羊皮金边信封 + 红丝绒火漆十字圣印 + 飞升恩典金星粉
            const floatY = Math.sin(t * 2.5) * 0.024;
            // Rising golden blessing sparkles above envelope
            for (let k = 0; k < 4; k++) {
                const u = (t * 0.42 + k * 0.25) % 1;
                circle(-0.15 + k * 0.10, -0.16 - u * 0.20, 0.022 * (1 - u * 0.7), '#fde047');
            }
            ctx.save();
            ctx.translate(0, floatY);
            // Warm parchment envelope body
            roundBox(-0.32, -0.14, 0.64, 0.42, 0.035, _holidayLinGrad(ctx, -0.32, -0.14, 0.32, 0.28, [
                [0, '#fffdf7'], [0.6, '#fef3c7'], [1, '#fde68a'],
            ], '#fffbeb'), '#d97706', 0.02);
            // Bottom fold lines
            ctx.strokeStyle = 'rgba(180, 83, 9, 0.38)';
            ctx.lineWidth = 0.014;
            ctx.beginPath();
            ctx.moveTo(-0.31, 0.27); ctx.lineTo(0, 0.05); ctx.lineTo(0.31, 0.27);
            ctx.stroke();
            // Crimson-trimmed top triangular flap
            ctx.fillStyle = '#fff7ed';
            ctx.strokeStyle = '#b91c1c';
            ctx.lineWidth = 0.018;
            ctx.beginPath();
            ctx.moveTo(-0.31, -0.13);
            ctx.lineTo(0, 0.10);
            ctx.lineTo(0.31, -0.13);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            // Holly sprig tucked at top-left corner
            _holidayPineSprig(ctx, -0.22, -0.10, -0.65, 0.18);
            _holidayGlossyBerry(ctx, -0.24, -0.11, 0.028);
            // Embossed crimson wax seal with glowing golden cross
            circle(0, 0.09, 0.092, _holidayRadGrad(ctx, -0.02, 0.07, 0.01, 0, 0.09, 0.095, [
                [0, '#ef4444'], [0.65, '#b91c1c'], [1, '#7f1d1d'],
            ], '#b91c1c'), '#fde047', 0.018);
            roundBox(-0.013, 0.038, 0.026, 0.104, 0.008, '#fde047');
            roundBox(-0.042, 0.068, 0.084, 0.024, 0.008, '#fde047');
            ctx.restore();
            break;
        }
        case 'xmas_na_golden_retriever_pup': {
            // 🐶 圣诞鹿角金铃小金毛犬：北美家庭萌宠蜜金幼犬 + 红绒驯鹿角发箍 + 红绿项圈摇摆金铃铛
            const tilt = Math.sin(t * 3.4) * 0.06;
            const bellSwing = Math.sin(t * 6.4) * 0.16;
            ctx.save();
            ctx.rotate(tilt);
            // Festive reindeer antlers headband with holly berries
            ctx.strokeStyle = '#92400e';
            ctx.lineWidth = 0.036;
            ctx.lineCap = 'round';
            for (const dir of [-1, 1]) {
                ctx.beginPath();
                ctx.moveTo(dir * 0.10, -0.18);
                ctx.lineTo(dir * 0.21, -0.36);
                ctx.moveTo(dir * 0.16, -0.28);
                ctx.lineTo(dir * 0.26, -0.28);
                ctx.moveTo(dir * 0.14, -0.23);
                ctx.lineTo(dir * 0.08, -0.31);
                ctx.stroke();
            }
            roundBox(-0.16, -0.20, 0.32, 0.045, 0.022, '#dc2626', '#fde047', 0.01);
            _holidayGlossyBerry(ctx, 0, -0.19, 0.028);

            // Floppy honey-gold puppy ears
            for (const dir of [-1, 1]) {
                ctx.save();
                ctx.translate(dir * 0.21, -0.02);
                ctx.rotate(dir * 0.22);
                ctx.fillStyle = '#d97706';
                ctx.strokeStyle = '#92400e';
                ctx.lineWidth = 0.014;
                ctx.beginPath();
                ctx.ellipse(0, 0.04, 0.075, 0.14, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
                ctx.restore();
            }
            // Chubby golden retriever puppy head & cream muzzle
            circle(0, -0.02, 0.195, _holidayRadGrad(ctx, -0.04, -0.06, 0.03, 0, -0.02, 0.20, [
                [0, '#fde68a'], [0.6, '#f59e0b'], [1, '#d97706'],
            ], '#f59e0b'), '#92400e', 0.015);
            circle(0, 0.04, 0.095, '#fffbeb');
            // Shiny dark eyes, cute nose & happy pink tongue
            circle(-0.075, -0.045, 0.026, '#1e293b');
            circle(0.075, -0.045, 0.026, '#1e293b');
            circle(-0.082, -0.052, 0.009, '#ffffff');
            circle(0.068, -0.052, 0.009, '#ffffff');
            circle(0, 0.015, 0.034, '#292524');
            roundBox(-0.024, 0.065, 0.048, 0.055, 0.022, '#fb7185', '#be123c', 0.008);

            // Red & green Christmas collar + swaying golden jingle bell
            roundBox(-0.15, 0.155, 0.30, 0.05, 0.024, '#15803d', '#fde047', 0.012);
            ctx.save();
            ctx.translate(0, 0.205);
            ctx.rotate(bellSwing);
            circle(0, 0.045, 0.056, '#facc15', '#92400e', 0.014);
            circle(0, 0.062, 0.015, '#78350f');
            ctx.restore();
            ctx.restore();
            break;
        }
        case 'xmas_red_truck_pine_tree': {
            // 🛻 美式1950s复古大红皮卡车后斗载发光圣诞树：车体轻颠 + 车头暖金光束 + 后斗松树闪彩灯 + 排气雪雾
            const chug = Math.sin(t * 9.0) * 0.012;
            const wheelRot = t * 5.2;
            ctx.save();
            ctx.translate(0, chug);
            // Warm headlight beam ahead (right side)
            ctx.fillStyle = _holidayRadGrad(ctx, 0.30, 0.06, 0.01, 0.42, 0.07, 0.22, [
                [0, 'rgba(254, 240, 138, 0.85)'], [1, 'rgba(254, 240, 138, 0)'],
            ], 'rgba(254, 240, 138, 0.25)');
            ctx.beginPath();
            ctx.moveTo(0.28, 0.04);
            ctx.lineTo(0.49, -0.05);
            ctx.lineTo(0.49, 0.17);
            ctx.closePath();
            ctx.fill();

            // Slanted pine tree in truck bed with twinkling fairy bulbs & golden star
            ctx.save();
            ctx.translate(-0.14, -0.09);
            ctx.rotate(-0.34);
            for (const [ty, tw, th] of [[-0.22, 0.14, 0.13], [-0.14, 0.20, 0.15], [-0.05, 0.26, 0.16]]) {
                ctx.fillStyle = '#15803d';
                ctx.strokeStyle = '#052e16';
                ctx.lineWidth = 0.012;
                ctx.beginPath();
                ctx.moveTo(0, ty);
                ctx.lineTo(-tw * 0.5, ty + th);
                ctx.lineTo(tw * 0.5, ty + th);
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
            }
            circle(0, -0.24, 0.032, '#fde047', '#b45309', 0.008);
            const bulbCols = ['#ef4444', '#fde047', '#38bdf8', '#f97316'];
            for (let bi = 0; bi < 4; bi++) {
                const on = 0.55 + 0.45 * Math.sin(t * 6 + bi * 1.6);
                ctx.globalAlpha = on;
                circle(-0.05 + (bi % 2) * 0.10, -0.12 + Math.floor(bi / 2) * 0.09, 0.020, bulbCols[bi]);
            }
            ctx.globalAlpha = 1;
            ctx.restore();

            // Vintage 1950s rounded red pickup cab & bed + chrome grille + snow roof cap
            roundBox(-0.36, 0.01, 0.42, 0.15, 0.03, '#dc2626', '#7f1d1d', 0.015);
            ctx.fillStyle = _holidayRadGrad(ctx, 0.08, -0.08, 0.03, 0.10, 0.02, 0.26, [
                [0, '#ef4444'], [0.7, '#b91c1c'], [1, '#7f1d1d'],
            ], '#b91c1c');
            ctx.strokeStyle = '#7f1d1d';
            ctx.lineWidth = 0.015;
            ctx.beginPath();
            ctx.moveTo(-0.02, 0.16);
            ctx.lineTo(-0.02, -0.11);
            ctx.quadraticCurveTo(-0.01, -0.17, 0.09, -0.17);
            ctx.lineTo(0.16, -0.04);
            ctx.quadraticCurveTo(0.31, -0.02, 0.32, 0.08);
            ctx.lineTo(0.32, 0.16);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            // Cab window, wreath on door & snow cap
            roundBox(0.02, -0.13, 0.12, 0.09, 0.02, '#bae6fd', '#0369a1', 0.01);
            roundBox(-0.01, -0.19, 0.13, 0.032, 0.016, '#ffffff');
            circle(0.08, 0.05, 0.044, '#15803d', '#fde047', 0.01);
            circle(0.08, 0.05, 0.018, '#dc2626');
            circle(0.31, 0.06, 0.026, '#fef08a', '#cbd5e1', 0.01);
            roundBox(-0.38, 0.13, 0.72, 0.034, 0.016, '#e2e8f0', '#64748b', 0.008);

            // Whitewall spinning tires + snowy exhaust puffs
            for (const wx of [-0.21, 0.19]) {
                ctx.save();
                ctx.translate(wx, 0.18);
                ctx.rotate(wheelRot);
                circle(0, 0, 0.082, '#1e293b', '#0f172a', 0.012);
                circle(0, 0, 0.050, '#f8fafc');
                circle(0, 0, 0.026, '#dc2626');
                ctx.restore();
            }
            const puff = (t * 0.9) % 1;
            ctx.globalAlpha = 1 - puff;
            circle(-0.41 - puff * 0.07, 0.13 - puff * 0.06, 0.028 + puff * 0.02, '#f1f5f9');
            ctx.restore();
            break;
        }
        case 'xmas_gingerbread_candy_house': {
            // 🏠 厚糖霜彩糖圣诞姜饼屋：厚白雪檐 + 彩虹糖豆屋顶 + 拐杖糖门柱 + 暖黄发光窗 + 烟囱爱心甜雾
            const glow = 0.78 + 0.22 * Math.sin(t * 4.2);
            // Chimney & rising heart-like sweet steam puffs
            roundBox(0.13, -0.31, 0.09, 0.16, 0.015, '#92400e', '#78350f', 0.012);
            const steam = (t * 0.65) % 1;
            ctx.save();
            ctx.globalAlpha = (1 - steam) * 0.85;
            circle(0.175 + Math.sin(t * 3) * 0.02, -0.34 - steam * 0.11, 0.026 + steam * 0.018, '#fff1f2');
            ctx.restore();

            // Warm baked gingerbread walls
            roundBox(-0.24, -0.06, 0.48, 0.36, 0.025, _holidayRadGrad(ctx, 0, 0.08, 0.04, 0, 0.10, 0.30, [
                [0, '#d97706'], [0.7, '#b45309'], [1, '#78350f'],
            ], '#b45309'), '#ffffff', 0.018);

            // Candy cane door pillars & rounded icing door + glowing amber windows
            roundBox(-0.065, 0.10, 0.13, 0.20, 0.055, '#7f1d1d', '#ffffff', 0.016);
            circle(0.032, 0.20, 0.016, '#fde047');
            ctx.save();
            ctx.globalAlpha = glow;
            roundBox(-0.19, 0.03, 0.085, 0.085, 0.018, '#fef08a', '#ffffff', 0.014);
            roundBox(0.105, 0.03, 0.085, 0.085, 0.018, '#fef08a', '#ffffff', 0.014);
            ctx.restore();

            // Thick royal-icing pitched snow roof + colorful gumdrop candies
            ctx.fillStyle = '#92400e';
            ctx.beginPath();
            ctx.moveTo(0, -0.33);
            ctx.lineTo(-0.32, -0.04);
            ctx.lineTo(0.32, -0.04);
            ctx.closePath();
            ctx.fill();

            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 0.055;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.beginPath();
            ctx.moveTo(-0.33, -0.04);
            ctx.lineTo(0, -0.34);
            ctx.lineTo(0.33, -0.04);
            ctx.stroke();

            const gumdrops = [[-0.14, -0.12, '#ef4444'], [0, -0.21, '#22c55e'], [0.14, -0.12, '#ec4899'], [0, -0.10, '#facc15']];
            for (const [gx, gy, gcol] of gumdrops) {
                circle(gx, gy, 0.028, gcol, '#ffffff', 0.01);
            }
            break;
        }
        case 'xmas_victorian_snow_streetlamp': {
            // 🏮 维多利亚铸铁雪夜花环街灯：六角暖金玻璃灯笼 + 向下丁达尔暖光锥 + 冬青红结花环 + 漫天微雪
            const flicker = 0.85 + 0.15 * Math.sin(t * 5.6);
            // Downward Tyndall golden light cone
            ctx.save();
            ctx.globalAlpha = 0.42 * flicker;
            ctx.fillStyle = _holidayRadGrad(ctx, 0, -0.14, 0.03, 0, 0.12, 0.38, [
                [0, 'rgba(254, 240, 138, 0.95)'], [0.6, 'rgba(251, 191, 36, 0.35)'], [1, 'rgba(251, 191, 36, 0)'],
            ], 'rgba(254, 240, 138, 0.3)');
            ctx.beginPath();
            ctx.moveTo(-0.08, -0.12);
            ctx.lineTo(-0.30, 0.36);
            ctx.lineTo(0.30, 0.36);
            ctx.lineTo(0.08, -0.12);
            ctx.closePath();
            ctx.fill();
            ctx.restore();

            // Wrought-iron post & crossarm
            roundBox(-0.028, -0.06, 0.056, 0.42, 0.016, '#1e293b', '#475569', 0.01);
            roundBox(-0.14, 0.02, 0.28, 0.028, 0.014, '#1e293b', '#64748b', 0.008);
            roundBox(-0.09, 0.33, 0.18, 0.04, 0.016, '#0f172a', '#fde68a', 0.008);

            // Hexagonal glass lantern head + snow cap
            ctx.fillStyle = _holidayRadGrad(ctx, 0, -0.20, 0.02, 0, -0.20, 0.14, [
                [0, '#ffffff'], [0.45, '#fef08a'], [1, '#f59e0b'],
            ], '#fef08a');
            ctx.strokeStyle = '#1e293b';
            ctx.lineWidth = 0.018;
            ctx.beginPath();
            ctx.moveTo(-0.11, -0.28);
            ctx.lineTo(0.11, -0.28);
            ctx.lineTo(0.08, -0.10);
            ctx.lineTo(-0.08, -0.10);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            // Spire & snow cap
            ctx.fillStyle = '#1e293b';
            ctx.beginPath();
            ctx.moveTo(-0.13, -0.28);
            ctx.lineTo(0, -0.38);
            ctx.lineTo(0.13, -0.28);
            ctx.closePath();
            ctx.fill();
            roundBox(-0.11, -0.30, 0.22, 0.028, 0.014, '#ffffff');

            // Mini evergreen wreath with red ribbon bow hung on lamp neck
            circle(0, 0.05, 0.072, 'transparent', '#15803d', 0.034);
            circle(0, -0.015, 0.024, '#dc2626', '#fde047', 0.008);
            // Drifting snowflakes in light beam
            for (let si = 0; si < 4; si++) {
                const sy = -0.05 + ((t * 0.35 + si * 0.26) % 0.38);
                const sx = Math.sin(t * 2 + si * 1.9) * 0.16;
                circle(sx, sy, 0.014, '#ffffff');
            }
            break;
        }
        case 'xmas_canadian_scarf_moose': {
            // 🫎 加拿大红白围巾呆萌圣诞驼鹿：宽大掌状鹿角挂彩球 + 红白针织围巾 + 大圆鼻头哈暖白气
            const nod = Math.sin(t * 3.0) * 0.05;
            ctx.save();
            ctx.rotate(nod);
            // Wide palmate moose antlers + hanging red/green ornaments
            for (const dir of [-1, 1]) {
                ctx.fillStyle = '#fde68a';
                ctx.strokeStyle = '#92400e';
                ctx.lineWidth = 0.014;
                ctx.beginPath();
                ctx.moveTo(dir * 0.10, -0.12);
                ctx.quadraticCurveTo(dir * 0.34, -0.36, dir * 0.38, -0.16);
                ctx.quadraticCurveTo(dir * 0.32, -0.05, dir * 0.14, -0.06);
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
                circle(dir * 0.30, -0.07 + Math.sin(t * 5 + dir) * 0.015, 0.032, dir < 0 ? '#dc2626' : '#16a34a', '#fde047', 0.009);
            }

            // Warm cocoa-brown moose head & oversized round snout
            circle(0, -0.05, 0.155, '#78350f', '#451a03', 0.015);
            ctx.fillStyle = '#a16207';
            ctx.strokeStyle = '#451a03';
            ctx.lineWidth = 0.014;
            ctx.beginPath();
            ctx.ellipse(0, 0.06, 0.145, 0.105, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            circle(-0.055, -0.08, 0.022, '#0f172a');
            circle(0.055, -0.08, 0.022, '#0f172a');
            circle(-0.06, -0.086, 0.008, '#ffffff');
            circle(0.05, -0.086, 0.008, '#ffffff');
            circle(-0.048, 0.055, 0.020, '#451a03');
            circle(0.048, 0.055, 0.020, '#451a03');

            // Red-and-white Fair Isle knit winter scarf
            roundBox(-0.17, 0.14, 0.34, 0.072, 0.032, '#dc2626', '#ffffff', 0.014);
            roundBox(0.05, 0.19, 0.085, 0.15, 0.024, '#dc2626', '#ffffff', 0.012);
            circle(-0.06, 0.176, 0.016, '#ffffff');
            circle(0.02, 0.176, 0.016, '#ffffff');

            // Frosty winter breath puff
            const breath = (t * 0.7) % 1;
            ctx.globalAlpha = (1 - breath) * 0.75;
            circle(0.17 + breath * 0.08, 0.06 - breath * 0.04, 0.024 + breath * 0.02, '#f8fafc');
            ctx.restore();
            break;
        }
        case 'xmas_tartan_sweater_bear': {
            // 🧸 Ralph老钱风苏格兰格纹毛衣圣诞泰迪熊：红绿金格纹毛衣 + 小圣诞帽 + 挥手小熊掌
            const wave = Math.sin(t * 5.2) * 0.22;
            // Round teddy ears
            circle(-0.15, -0.19, 0.068, '#b45309', '#78350f', 0.014);
            circle(0.15, -0.19, 0.068, '#b45309', '#78350f', 0.014);
            circle(-0.15, -0.19, 0.036, '#fde68a');
            circle(0.15, -0.19, 0.036, '#fde68a');

            // Tartan plaid knit sweater torso & waving paw
            roundBox(-0.18, 0.05, 0.36, 0.27, 0.09, '#991b1b', '#fde047', 0.015);
            roundBox(-0.17, 0.13, 0.34, 0.055, 0.01, '#065f46');
            roundBox(-0.035, 0.06, 0.07, 0.25, 0.01, 'rgba(6, 95, 70, 0.82)');
            ctx.save();
            ctx.translate(0.19, 0.11);
            ctx.rotate(-0.45 + wave);
            roundBox(-0.04, -0.12, 0.085, 0.15, 0.04, '#b45309', '#78350f', 0.012);
            ctx.restore();
            roundBox(-0.24, 0.09, 0.085, 0.14, 0.04, '#b45309', '#78350f', 0.012);

            // Plush teddy head & cream muzzle
            circle(0, -0.07, 0.165, '#d97706', '#78350f', 0.015);
            circle(0, -0.03, 0.072, '#fef3c7');
            circle(-0.062, -0.095, 0.021, '#1e293b');
            circle(0.062, -0.095, 0.021, '#1e293b');
            circle(0, -0.045, 0.026, '#451a03');

            // Tilted velvet Santa cap with white fur trim
            ctx.fillStyle = '#dc2626';
            ctx.beginPath();
            ctx.moveTo(-0.13, -0.20);
            ctx.quadraticCurveTo(0.02, -0.39, 0.21, -0.24);
            ctx.lineTo(0.12, -0.20);
            ctx.closePath();
            ctx.fill();
            roundBox(-0.14, -0.22, 0.27, 0.048, 0.024, '#ffffff', '#e2e8f0', 0.01);
            circle(0.22, -0.23, 0.040, '#ffffff');
            break;
        }
        case 'xmas_milk_cookies_plate': {
            // 🍪 平安夜圣诞老人热牛奶杯与巧克力曲奇瓷盘：红金花边盘 + 双曲奇 + 红白吸管牛奶杯
            // Festive crimson-gold rimmed porcelain plate
            ctx.fillStyle = '#fffbeb';
            ctx.strokeStyle = '#dc2626';
            ctx.lineWidth = 0.028;
            ctx.beginPath();
            ctx.ellipse(-0.04, 0.18, 0.31, 0.13, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();

            // Warm milk glass tumbler + striped peppermint straw on back-right
            roundBox(0.07, -0.17, 0.18, 0.30, 0.035, 'rgba(224, 242, 254, 0.85)', '#94a3b8', 0.014);
            roundBox(0.088, -0.08, 0.144, 0.19, 0.022, '#ffffff');
            ctx.save();
            ctx.strokeStyle = '#dc2626';
            ctx.lineWidth = 0.030;
            ctx.beginPath();
            ctx.moveTo(0.17, -0.08);
            ctx.lineTo(0.23, -0.30);
            ctx.stroke();
            ctx.setLineDash([0.025, 0.025]);
            ctx.strokeStyle = '#ffffff';
            ctx.stroke();
            ctx.restore();

            // Two golden-baked chocolate chip cookies on plate
            for (const [cxC, cyC, rC] of [[-0.14, 0.15, 0.115], [0.03, 0.19, 0.105]]) {
                circle(cxC, cyC, rC, '#d97706', '#92400e', 0.014);
                for (const [dx, dy] of [[-0.04, -0.03], [0.03, -0.02], [-0.01, 0.04], [0.04, 0.03]]) {
                    circle(cxC + dx, cyC + dy, 0.017, '#451a03');
                }
            }
            break;
        }
        case 'xmas_oversized_cascading_bow': {
            // 🎀 2026顶流酒红天鹅绒超大长飘带蝴蝶结：饱满双层丝绒耳结 + 飘逸微摆长缎带 + 24K金珠扣
            const ribbonSway = Math.sin(t * 3.2) * 0.045;
            // Long cascading velvet tails
            for (const dir of [-1, 1]) {
                ctx.fillStyle = _holidayRadGrad(ctx, dir * 0.12, 0.10, 0.02, dir * 0.14, 0.15, 0.30, [
                    [0, '#be123c'], [0.65, '#881337'], [1, '#4c0519'],
                ], '#881337');
                ctx.strokeStyle = '#fde68a';
                ctx.lineWidth = 0.014;
                ctx.beginPath();
                ctx.moveTo(dir * 0.03, -0.06);
                ctx.bezierCurveTo(dir * 0.12, 0.08, dir * (0.24 + ribbonSway), 0.24, dir * (0.20 + ribbonSway), 0.39);
                ctx.lineTo(dir * (0.10 + ribbonSway), 0.33);
                ctx.lineTo(dir * (0.07 + ribbonSway), 0.40);
                ctx.bezierCurveTo(dir * 0.04, 0.22, dir * 0.02, 0.08, 0, -0.04);
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
            }

            // Plush oversized velvet bow loops
            for (const dir of [-1, 1]) {
                ctx.fillStyle = _holidayRadGrad(ctx, dir * 0.16, -0.14, 0.02, dir * 0.18, -0.10, 0.24, [
                    [0, '#e11d48'], [0.6, '#9f1239'], [1, '#4c0519'],
                ], '#9f1239');
                ctx.strokeStyle = '#fde68a';
                ctx.lineWidth = 0.016;
                ctx.beginPath();
                ctx.moveTo(0, -0.08);
                ctx.bezierCurveTo(dir * 0.14, -0.31, dir * 0.38, -0.26, dir * 0.34, -0.07);
                ctx.bezierCurveTo(dir * 0.31, 0.07, dir * 0.12, 0.04, 0, -0.05);
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
            }
            // Gold-piped velvet center knot
            roundBox(-0.065, -0.14, 0.13, 0.12, 0.04, '#be123c', '#facc15', 0.018);
            break;
        }
        case 'xmas_leather_brass_bells': {
            // 🔔 Ralph复古棕真皮挂带三联黄铜马铃：顶部松枝红果 + 缝线皮革带 + 三颗摇摆古董黄铜铃
            const swing = Math.sin(t * 4.5) * 0.08;
            ctx.save();
            ctx.rotate(swing);
            // Brass hanging ring & saddle-brown stitched leather strap
            circle(0, -0.31, 0.062, 'transparent', '#eab308', 0.024);
            roundBox(-0.065, -0.26, 0.13, 0.60, 0.045, '#78350f', '#451a03', 0.015);
            ctx.save();
            ctx.setLineDash([0.025, 0.022]);
            ctx.strokeStyle = '#fcd34d';
            ctx.lineWidth = 0.010;
            ctx.beginPath();
            ctx.rect(-0.045, -0.23, 0.09, 0.54);
            ctx.stroke();
            ctx.restore();

            // Evergreen sprig & holly berries at top
            _holidayPineSprig(ctx, -0.08, -0.24, -0.5, 0.16);
            _holidayPineSprig(ctx, 0.08, -0.24, 0.5, 0.16);
            _holidayGlossyBerry(ctx, 0, -0.24, 0.028);

            // Three gleaming antique brass sleigh bells down the strap
            for (const [by, br, phase] of [[-0.10, 0.068, 0], [0.06, 0.076, 1.4], [0.23, 0.084, 2.8]]) {
                const bx = Math.sin(t * 7 + phase) * 0.015;
                circle(bx, by, br, _holidayRadGrad(ctx, bx - 0.025, by - 0.025, 0.01, bx, by, br, [
                    [0, '#fef9c3'], [0.5, '#eab308'], [1, '#854d0e'],
                ], '#eab308'), '#713f12', 0.014);
                roundBox(bx - br * 0.55, by - 0.008, br * 1.1, 0.016, 0.008, '#451a03');
                circle(bx, by, 0.018, '#292524');
            }
            ctx.restore();
            break;
        }
        case 'xmas_holly_open_bible': {
            // 📖 冬青红丝带书签翻开金光圣经：神圣丁达尔金晕 + 摊开羊皮经卷 + 垂落红丝带书签 + 升腾十字星光
            const pulse = 0.78 + 0.22 * Math.sin(t * 3.6);
            circle(0, -0.06, 0.32, _holidayRadGrad(ctx, 0, -0.06, 0.02, 0, -0.06, 0.32, [
                [0, `rgba(254, 240, 138, ${(0.85 * pulse).toFixed(2)})`], [0.6, 'rgba(245, 158, 11, 0.26)'], [1, 'rgba(245, 158, 11, 0)'],
            ], 'rgba(254, 240, 138, 0.25)'));

            // Burgundy gold-tooled leather cover & arched cream scripture pages
            roundBox(-0.33, -0.06, 0.66, 0.32, 0.03, '#7f1d1d', '#facc15', 0.018);
            for (const dir of [-1, 1]) {
                ctx.fillStyle = '#fffbeb';
                ctx.strokeStyle = '#d97706';
                ctx.lineWidth = 0.012;
                ctx.beginPath();
                ctx.moveTo(0, -0.05);
                ctx.quadraticCurveTo(dir * 0.15, -0.14, dir * 0.30, -0.07);
                ctx.lineTo(dir * 0.30, 0.21);
                ctx.quadraticCurveTo(dir * 0.15, 0.15, 0, 0.22);
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
                // Golden scripture lines
                ctx.strokeStyle = 'rgba(180, 83, 9, 0.48)';
                ctx.lineWidth = 0.010;
                for (let ly = 0.0; ly <= 0.13; ly += 0.042) {
                    ctx.beginPath();
                    ctx.moveTo(dir * 0.05, ly);
                    ctx.lineTo(dir * 0.24, ly - 0.015);
                    ctx.stroke();
                }
            }
            // Crimson bookmark ribbon + holly sprig + glowing cross above pages
            roundBox(-0.022, 0.02, 0.044, 0.31, 0.012, '#dc2626', '#fde047', 0.008);
            _holidayPineSprig(ctx, 0, 0.20, 0.2, 0.14);
            _holidayGlossyBerry(ctx, 0, 0.21, 0.026);
            roundBox(-0.018, -0.31, 0.036, 0.18, 0.01, '#fde047', '#b45309', 0.008);
            roundBox(-0.07, -0.26, 0.14, 0.036, 0.01, '#fde047', '#b45309', 0.008);
            break;
        }
        case 'xmas_spinning_music_box': {
            // 🎶 发条旋转金色圣诞树水晶八音盒：冰晶玻璃罩 + 雕花胡桃木金底座 + 侧面旋转金发条 + 飘升音符
            const keySpin = Math.sin(t * 4.8);
            // Crystal dome over miniature spinning golden tree
            circle(0, -0.07, 0.23, _holidayRadGrad(ctx, -0.07, -0.15, 0.02, 0, -0.07, 0.23, [
                [0, 'rgba(255, 255, 255, 0.55)'], [0.65, 'rgba(186, 230, 253, 0.28)'], [1, 'rgba(56, 189, 248, 0.45)'],
            ], 'rgba(186, 230, 253, 0.3)'), '#bae6fd', 0.016);

            // Mini Christmas tree spinning inside dome
            const treeScaleX = 0.72 + 0.28 * Math.abs(Math.cos(t * 2.4));
            ctx.save();
            ctx.translate(0, -0.04);
            ctx.scale(treeScaleX, 1);
            for (const [ty, tw, th] of [[-0.19, 0.14, 0.11], [-0.11, 0.21, 0.12], [-0.03, 0.27, 0.13]]) {
                ctx.fillStyle = '#059669';
                ctx.beginPath();
                ctx.moveTo(0, ty);
                ctx.lineTo(-tw * 0.5, ty + th);
                ctx.lineTo(tw * 0.5, ty + th);
                ctx.closePath();
                ctx.fill();
            }
            circle(0, -0.21, 0.030, '#fde047');
            ctx.restore();

            // Ornate walnut & gold music-box pedestal + winding key on right
            roundBox(-0.24, 0.13, 0.48, 0.17, 0.035, '#78350f', '#facc15', 0.018);
            roundBox(-0.18, 0.17, 0.36, 0.09, 0.02, '#991b1b', '#fde68a', 0.012);
            roundBox(0.24, 0.19, 0.06, 0.024, 0.01, '#facc15');
            ctx.save();
            ctx.translate(0.32, 0.202);
            ctx.scale(1, Math.max(0.25, Math.abs(keySpin)));
            circle(0, -0.03, 0.028, 'transparent', '#fde047', 0.016);
            circle(0, 0.03, 0.028, 'transparent', '#fde047', 0.016);
            ctx.restore();

            // Floating golden musical note rising
            const noteLift = (t * 0.55) % 1;
            const nx = 0.23 + Math.sin(t * 3.5) * 0.03;
            const ny = -0.16 - noteLift * 0.16;
            ctx.save();
            ctx.globalAlpha = 1 - noteLift * 0.85;
            circle(nx, ny, 0.024, '#fde047');
            roundBox(nx + 0.014, ny - 0.075, 0.014, 0.075, 0.005, '#fde047');
            roundBox(nx + 0.014, ny - 0.075, 0.045, 0.018, 0.005, '#fde047');
            ctx.restore();
            break;
        }
        default: {
            const warnSpec = _WARNING_APOCALYPSE_SPEC_MAP[kind];
            if (warnSpec) {
                _drawWarningApocalypseStickerCanvas(ctx, warnSpec, opts, t, size);
                break;
            }
            const morphSpec = _VIRAL_MORPH_SPEC_MAP[kind];
            if (morphSpec) {
                _drawLuxuryLightStickerCanvas(ctx, morphSpec, opts, t, size);
                break;
            }
            const luxSpec = _LUXURY_LIGHT_SPEC_MAP[kind];
            if (luxSpec) {
                _drawLuxuryLightStickerCanvas(ctx, luxSpec, opts, t, size);
                break;
            }
            const neonSpec = _NEON_DIGIT_SPEC_MAP[kind];
            if (neonSpec) {
                _drawNeonDigitStickerCanvas(ctx, neonSpec, opts, t, size);
                break;
            }
            const petSpec = _PET_TITLE_CARD_SPEC_MAP[kind];
            if (petSpec) {
                _drawPetTitleCardStickerCanvas(ctx, petSpec, opts, t, size);
                break;
            }
            const xmasFbSpec = _XMAS_FB_PERIMETER_SPEC_MAP[kind];
            if (xmasFbSpec) {
                _drawXmasFbPerimeterStickerCanvas(ctx, xmasFbSpec, opts, t, size);
                break;
            }
            const phSacredSpec = _PHILIPPINE_SACRED_SPEC_MAP[kind];
            if (phSacredSpec) {
                _drawPhilippineSacredStickerCanvas(ctx, phSacredSpec, opts, t, size);
                break;
            }
            const storySpec = _STORY_STICKER_SPEC_MAP[kind];
            const storyDrawFn = _STORY_DRAW_FN || (typeof window !== 'undefined' && typeof window.drawStoryAnimatedSticker === 'function' ? window.drawStoryAnimatedSticker : null);
            if (storySpec && storyDrawFn && storyDrawFn(ctx, kind, t, opts, circle, roundBox)) {
                break;
            }
            // Sync any classic T-subtitle / scroll-subtitle writing-tip ID directly into centered animated sticker
            if (typeof _drawClassicWritingTipLocal === 'function') {
                const isTall = kind === 'quill' || kind === 'feather_gold';
                const bob = Math.sin(t * 2.8) * 0.028;
                const sway = Math.sin(t * 2.2) * 0.035;
                ctx.save();
                ctx.translate(0, bob);
                ctx.rotate(sway);
                if (isTall) {
                    ctx.scale(0.62, 0.62);
                    ctx.translate(-0.50, 0.72);
                } else {
                    ctx.scale(0.76, 0.76);
                    ctx.translate(-0.46, 0.50);
                }
                _drawClassicWritingTipLocal(ctx, kind);
                ctx.restore();
                break;
            }
            ctx.restore();
            return false;
        }
    }
    ctx.restore();
    return true;
}

const _NEON_DIGIT_BULB_SPINES = {
    '0': [[0, -32], [12, -28], [19, -16], [21, 0], [19, 16], [12, 28], [0, 32], [-12, 28], [-19, 16], [-21, 0], [-19, -16], [-12, -28]],
    '1': [[-10, -24], [0, -31], [0, -18], [0, -4], [0, 10], [0, 24], [-11, 30], [11, 30]],
    '2': [[-16, -20], [-6, -30], [8, -28], [17, -18], [13, -4], [2, 8], [-10, 18], [-18, 28], [-4, 29], [14, 29]],
    '3': [[-14, -24], [-2, -31], [12, -25], [14, -12], [2, -2], [14, 8], [16, 22], [4, 30], [-11, 28]],
    '4': [[10, -28], [0, -16], [-10, -4], [-18, 8], [-4, 10], [10, 10], [20, 10], [10, -12], [10, 20], [10, 30]],
    '5': [[14, -29], [0, -29], [-12, -29], [-12, -16], [-12, -4], [2, -4], [14, 4], [16, 18], [6, 29], [-12, 27]],
    '6': [[10, -29], [-4, -26], [-15, -14], [-18, 2], [-15, 18], [-4, 29], [10, 28], [18, 16], [12, 3], [-4, 2]],
    '7': [[-18, -29], [-5, -29], [8, -29], [18, -29], [10, -15], [4, 0], [-2, 15], [-6, 29]],
    '8': [[0, -31], [12, -25], [11, -12], [0, -2], [-12, -12], [-12, -25], [14, 10], [12, 24], [0, 31], [-12, 24], [-14, 10]],
    '9': [[2, 29], [12, 22], [18, 8], [18, -10], [11, -24], [0, -31], [-12, -25], [-17, -11], [-11, 1], [3, 2]],
};

const _NEON_BULB_SAMPLE_CACHE = new Map();

function _hexToRgbTuple(hex, fallback = [245, 158, 11]) {
    const raw = String(hex || '').trim().replace(/^#/, '');
    if (/^[0-9a-f]{6}$/i.test(raw)) {
        return [parseInt(raw.slice(0, 2), 16), parseInt(raw.slice(2, 4), 16), parseInt(raw.slice(4, 6), 16)];
    }
    if (/^[0-9a-f]{3}$/i.test(raw)) {
        return [
            parseInt(raw[0] + raw[0], 16),
            parseInt(raw[1] + raw[1], 16),
            parseInt(raw[2] + raw[2], 16),
        ];
    }
    return fallback;
}

function _mixStickerHex(hexA, hexB, frac = 0) {
    const [r1, g1, b1] = _hexToRgbTuple(hexA, [245, 158, 11]);
    const [r2, g2, b2] = _hexToRgbTuple(hexB, [239, 68, 68]);
    const k = Math.max(0, Math.min(1, Number(frac) || 0));
    const toH = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
    return `#${toH(r1 + (r2 - r1) * k)}${toH(g1 + (g2 - g1) * k)}${toH(b1 + (b2 - b1) * k)}`;
}

function _splitStickerHolidayPhrase(rawText, expLead = '', expTail = '') {
    const lExp = String(expLead ?? '').trim();
    const tExp = String(expTail ?? '').trim();
    if (lExp || tExp) {
        return { isPhrase: Boolean(lExp && tExp), lead: lExp, tail: tExp };
    }
    const s = String(rawText ?? '').trim();
    if (!s) return { isPhrase: false, lead: '', tail: '' };
    if (s.includes('|') || s.includes('\n')) {
        const parts = s.split(/[|\r\n]+/).map((p) => p.trim()).filter(Boolean);
        if (parts.length >= 2) return { isPhrase: true, lead: parts[0], tail: parts.slice(1).join(' ') };
    }
    if (!/(->|→|=>|➜)/.test(s) && /\s+/.test(s)) {
        const words = s.split(/\s+/).filter(Boolean);
        if (words.length >= 2) {
            if (words.length === 3 && /^(new|mother'?s|father'?s|4th|saint|st\.?)$/i.test(words[1])) {
                return { isPhrase: true, lead: words[0], tail: `${words[1]} ${words[2]}` };
            }
            return { isPhrase: true, lead: words.slice(0, -1).join(' '), tail: words[words.length - 1] };
        }
    }
    if (/^[\u4e00-\u9fff]{4,8}$/.test(s)) {
        const cut = Math.floor(s.length / 2);
        return { isPhrase: true, lead: s.slice(0, cut), tail: s.slice(cut) };
    }
    return { isPhrase: false, lead: '', tail: s };
}

/**
 * Sample evenly spaced interior/stroke points for any neon digit or custom holiday phrase
 * on a dynamic-width local coordinate grid, falling back to geometric digit spines in VM/SSR.
 */
function _sampleNeonStickerBulbPoints(glyph, fontStr) {
    const cacheKey = `${glyph}|${fontStr}`;
    const cached = _NEON_BULB_SAMPLE_CACHE.get(cacheKey);
    if (cached) return cached;

    let pts = null;
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
        try {
            const c = document.createElement('canvas');
            c.width = 120;
            c.height = 100;
            const x2d = c.getContext?.('2d');
            if (x2d && typeof x2d.getImageData === 'function') {
                x2d.font = fontStr;
                const mw = Number(x2d.measureText?.(glyph)?.width) || (String(glyph).length * 22);
                const cW = Math.max(100, Math.min(260, Math.ceil(mw + 24)));
                if (c.width !== cW) c.width = cW;
                x2d.clearRect(0, 0, cW, 100);
                x2d.font = fontStr;
                x2d.textAlign = 'center';
                x2d.textBaseline = 'middle';
                x2d.fillStyle = '#ffffff';
                x2d.fillText(glyph, cW * 0.5, 52);
                const img = x2d.getImageData(0, 0, cW, 100).data;
                const numBuckets = Math.max(1, Math.min(14, Math.ceil(cW / 16)));
                const buckets = Array.from({ length: numBuckets }, () => []);
                for (let py = 4; py < 96; py += 2) {
                    for (let px = 3; px < cW - 3; px += 2) {
                        if (img[(py * cW + px) * 4 + 3] < 175) continue;
                        const up = img[((py - 2) * cW + px) * 4 + 3] > 160;
                        const dn = img[((py + 2) * cW + px) * 4 + 3] > 160;
                        const lf = img[(py * cW + px - 2) * 4 + 3] > 160;
                        const rt = img[(py * cW + px + 2) * 4 + 3] > 160;
                        const score = (up && dn && lf && rt) ? 2 : 1;
                        const bIdx = Math.min(numBuckets - 1, Math.floor((px / cW) * numBuckets));
                        buckets[bIdx].push({ bx: px - cW * 0.5, by: py - 52, score });
                    }
                }
                buckets.forEach((arr) => arr.sort((a, b) => (b.score - a.score) || (a.bx - b.bx) || (a.by - b.by)));
                const interleaved = [];
                const maxBLen = buckets.reduce((mx, arr) => Math.max(mx, arr.length), 0);
                for (let r = 0; r < maxBLen; r++) {
                    for (let bi = 0; bi < numBuckets; bi++) {
                        if (r < buckets[bi].length) interleaved.push(buckets[bi][r]);
                    }
                }
                const picked = [];
                const len = String(glyph).length;
                const minDistSq = (len >= 7 ? 3.5 : (len > 2 ? 4.5 : 6.4)) ** 2;
                const maxBulbs = len >= 6 ? 44 : (len > 2 ? 34 : 28);
                for (const item of interleaved) {
                    if (picked.every(([qx, qy]) => (item.bx - qx) ** 2 + (item.by - qy) ** 2 >= minDistSq)) {
                        picked.push([item.bx, item.by]);
                        if (picked.length >= maxBulbs) break;
                    }
                }
                if (picked.length >= 4) pts = picked;
            }
        } catch (_) {}
    }

    if (!pts) {
        const chars = Array.from(String(glyph || '1'));
        if (chars.length === 1 && _NEON_DIGIT_BULB_SPINES[chars[0]]) {
            pts = _NEON_DIGIT_BULB_SPINES[chars[0]];
        } else {
            pts = [];
            const span = Math.min(28, 76 / Math.max(1, chars.length));
            const startX = -((chars.length - 1) * span) / 2;
            const scale = chars.length > 1 ? Math.min(0.85, 1.5 / chars.length) : 1;
            chars.forEach((ch, ci) => {
                if (ch === ' ') return;
                const spine = _NEON_DIGIT_BULB_SPINES[ch] || [[0, -18], [-8, 0], [8, 0], [0, 18]];
                const cx = startX + ci * span;
                for (const [sx, sy] of spine) {
                    pts.push([cx + sx * scale, sy * scale]);
                }
            });
        }
    }

    if (_NEON_BULB_SAMPLE_CACHE.size >= 96) {
        _NEON_BULB_SAMPLE_CACHE.delete(_NEON_BULB_SAMPLE_CACHE.keys().next().value);
    }
    _NEON_BULB_SAMPLE_CACHE.set(cacheKey, pts);
    return pts;
}

/**
 * Resolve any "from -> to" transition pair (defaults to '2026' -> '2027').
 */
function _resolveDigitTransitionPair(opts = {}) {
    const fromExplicit = opts.from !== undefined ? String(opts.from).trim() : '';
    const toExplicit = opts.to !== undefined ? String(opts.to).trim() : '';
    const textRaw = opts.text !== undefined ? String(opts.text).trim() : '';
    if (fromExplicit || toExplicit) {
        const f = fromExplicit || '2026';
        let t = toExplicit;
        if (!t) {
            const n = parseInt(f, 10);
            t = String(n) === f ? String(n + 1) : '2027';
        }
        return [f, t];
    }
    if (textRaw) {
        const m = textRaw.match(/^(.+?)\s*(?:->|→|=>|➜)\s*(.+)$/);
        if (m) return [m[1].trim() || '2026', m[2].trim() || '2027'];
        const num = parseInt(textRaw, 10);
        if (String(num) === textRaw && textRaw.length >= 2) {
            return [textRaw, String(num + 1)];
        }
        return [textRaw, '2027'];
    }
    return ['2026', '2027'];
}

/**
 * Keep shared prefix digits (e.g. "202" in "2026"->"2027") locked in place while rolling the changing tail.
 */
function _splitDigitTransitionDiff(fromStr, toStr) {
    const fChars = Array.from(String(fromStr || '2026'));
    const tChars = Array.from(String(toStr || '2027'));
    let common = 0;
    const maxCommon = Math.min(fChars.length, tChars.length) - 1;
    while (common < maxCommon && fChars[common] === tChars[common]) {
        common++;
    }
    return {
        prefix: fChars.slice(0, common).join(''),
        oldSuffix: fChars.slice(common).join(''),
        newSuffix: tChars.slice(common).join(''),
    };
}

function _computeDigitFlipPhases(uRaw) {
    const u = Math.max(0, Math.min(1, Number(uRaw) || 0));
    if (u < 0.36) {
        return { oldAlpha: 1, oldDy: 0, oldScaleY: 1, newAlpha: 0, newDy: 0.5, newScaleY: 0.15, burstP: 0, mix: 0 };
    }
    if (u < 0.46) {
        const k = (u - 0.36) / 0.10;
        const e = k * k;
        return {
            oldAlpha: 1 - e,
            oldDy: -0.58 * e,
            oldScaleY: Math.max(0.08, 1 - 0.88 * e),
            newAlpha: 0,
            newDy: 0.5,
            newScaleY: 0.15,
            burstP: Math.max(0, (u - 0.42) / 0.54),
            mix: e * 0.5,
        };
    }
    if (u < 0.62) {
        const k = (u - 0.46) / 0.16;
        const c1 = 1.70158;
        const c3 = c1 + 1;
        const ovEase = 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2);
        return {
            oldAlpha: 0,
            oldDy: -0.78,
            oldScaleY: 0.12,
            newAlpha: Math.min(1, Math.pow(k, 0.45) * 1.5),
            newDy: 0.42 * (1 - Math.min(1.05, Math.max(0, ovEase))),
            newScaleY: Math.max(0.35, 0.35 + 0.65 * Math.min(1.06, Math.max(0, ovEase))),
            burstP: (u - 0.42) / 0.54,
            mix: 0.5 + 0.5 * Math.min(1, k),
        };
    }
    return {
        oldAlpha: 0,
        oldDy: -0.78,
        oldScaleY: 0.12,
        newAlpha: 1,
        newDy: 0,
        newScaleY: 1,
        burstP: u < 0.96 ? (u - 0.42) / 0.54 : 0,
        mix: 1,
    };
}

function _drawFireworkSparkBurst(ctx, cx, cy, spanR, burstP, glowHex) {
    if (!(burstP > 0 && burstP < 1)) return;
    const [gr, gg, gb] = _hexToRgbTuple(glowHex, [245, 158, 11]);
    const fade = Math.sin(Math.min(1, burstP) * Math.PI);
    ctx.save();
    // Soft luminous flash aura right behind the landing digit
    if (burstP < 0.45 && typeof ctx.createRadialGradient === 'function') {
        const rf = 1 - burstP / 0.45;
        const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, spanR * 0.95);
        glow.addColorStop(0, `rgba(255, 251, 235, ${(0.45 * rf).toFixed(3)})`);
        glow.addColorStop(0.5, `rgba(${gr}, ${gg}, ${gb}, ${(0.22 * rf).toFixed(3)})`);
        glow.addColorStop(1, 'rgba(255, 251, 235, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(cx, cy, spanR * 0.95, 0, Math.PI * 2);
        ctx.fill();
    }
    const rayCount = 16;
    for (let i = 0; i < rayCount; i++) {
        const ang = (i / rayCount) * Math.PI * 2 + (i % 2 ? 0.18 : -0.08);
        const speedMul = (i % 3 === 0) ? 1.18 : ((i % 2 === 0) ? 0.85 : 0.98);
        const dist = spanR * (0.34 + 1.08 * Math.pow(burstP, 0.68) * speedMul);
        const px = cx + Math.cos(ang) * dist;
        const py = cy + Math.sin(ang) * dist + spanR * 0.20 * burstP * burstP;
        const dotR = Math.max(1.3, spanR * (i % 2 === 0 ? 0.048 : 0.032) * fade);
        ctx.fillStyle = (i % 3 === 0)
            ? `rgba(255, 255, 255, ${(0.95 * fade).toFixed(3)})`
            : ((i % 2 === 0)
                ? `rgba(254, 240, 138, ${(0.92 * fade).toFixed(3)})`
                : `rgba(${gr}, ${gg}, ${gb}, ${(0.88 * fade).toFixed(3)})`);
        ctx.beginPath();
        ctx.arc(px, py, dotR, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.restore();
}

function _drawNeonLayeredGlyphText(ctx, text, x, y, fontPx, glowHex, pulse, align = 'center') {
    if (!text) return;
    const [gr, gg, gb] = _hexToRgbTuple(glowHex);
    const hasStrokeText = typeof ctx.strokeText === 'function';
    const hasFillText = typeof ctx.fillText === 'function';
    ctx.save();
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.shadowColor = glowHex;
    ctx.shadowBlur = 16 * pulse;
    ctx.strokeStyle = `rgba(${gr}, ${gg}, ${gb}, 0.52)`;
    ctx.lineWidth = Math.max(3.6, fontPx * 0.13);
    if (hasStrokeText) ctx.strokeText(text, x, y);

    ctx.shadowBlur = 4;
    ctx.strokeStyle = '#3b1c0a';
    ctx.lineWidth = Math.max(2.4, fontPx * 0.085);
    if (hasStrokeText) ctx.strokeText(text, x, y);

    ctx.shadowColor = glowHex;
    ctx.shadowBlur = 9;
    ctx.fillStyle = '#fff9e6';
    if (hasFillText) ctx.fillText(text, x, y);

    ctx.shadowBlur = 0;
    ctx.strokeStyle = glowHex;
    ctx.lineWidth = Math.max(1.0, fontPx * 0.032);
    if (hasStrokeText) ctx.strokeText(text, x, y);
    ctx.restore();
}

function _measureApproxWidth(ctx, str, fontPx) {
    if (!str) return 0;
    if (typeof ctx.measureText === 'function') {
        try {
            const w = Number(ctx.measureText(str)?.width);
            if (w > 0) return w;
        } catch (_) {}
    }
    return str.length * fontPx * 0.58;
}

function _drawNeonCornerGlints(ctx, timeVal, scaleMul = 1.0) {
    for (const [sx, sy, phase] of [[-32, -26, 0.2], [33, -24, 2.1], [30, 26, 3.8]]) {
        const sr = (3.4 + 2.8 * Math.sin(timeVal * 4.8 + phase)) * scaleMul;
        if (sr <= 0.6) continue;
        ctx.fillStyle = `rgba(255, 255, 240, ${(0.55 + 0.35 * Math.sin(timeVal * 4.8 + phase)).toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(sx, sy - sr);
        ctx.lineTo(sx + sr * 0.26, sy - sr * 0.26);
        ctx.lineTo(sx + sr, sy);
        ctx.lineTo(sx + sr * 0.26, sy + sr * 0.26);
        ctx.lineTo(sx, sy + sr);
        ctx.lineTo(sx - sr * 0.26, sy + sr * 0.26);
        ctx.lineTo(sx - sr, sy);
        ctx.lineTo(sx - sr * 0.26, sy - sr * 0.26);
        ctx.closePath();
        ctx.fill();
    }
}

function _splitPetCardLines(rawText, fallbackText) {
    const src = String(rawText ?? '').trim() || String(fallbackText ?? 'OREO|TIME');
    if (/[\n|]/.test(src)) {
        return src.split(/[\n|]+/).map((s) => s.trim()).filter(Boolean).slice(0, 2);
    }
    const words = src.split(/\s+/).filter(Boolean);
    if (words.length >= 2 && src.length > 7) {
        const mid = Math.ceil(words.length / 2);
        return [words.slice(0, mid).join(' '), words.slice(mid).join(' ')];
    }
    return [src];
}

/**
 * Draw cute cat head / ears bust (peeking mode or full kawaii portrait badge).
 */
function _drawKawaiiCatHead(ctx, spec, opts = {}) {
    const cx = opts.cx ?? 0;
    const cy = opts.cy ?? 0;
    const scale = opts.scale ?? 1;
    const wiggle = opts.wiggle ?? 0;
    const peekingOnly = Boolean(opts.peekingOnly);
    const furMain = spec.furMain || '#1E293B';
    const furPatch = spec.furPatch || '#FFFFFF';
    const earInner = spec.earInner || '#FDA4AF';
    const eyeCol = spec.eyeColor || '#22C55E';

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);

    // Left & right triangular ears with inner pink triangle
    for (const dir of [-1, 1]) {
        ctx.save();
        ctx.translate(dir * 0.145, -0.095);
        ctx.rotate(dir * (0.28 + wiggle * dir));
        ctx.fillStyle = furMain;
        ctx.strokeStyle = '#111827';
        ctx.lineWidth = 0.022;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(-0.085, 0.045);
        ctx.quadraticCurveTo(-0.015, -0.145, 0.012, -0.145);
        ctx.quadraticCurveTo(0.065, -0.065, 0.082, 0.055);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = earInner;
        ctx.beginPath();
        ctx.moveTo(-0.045, 0.030);
        ctx.lineTo(0.006, -0.088);
        ctx.lineTo(0.044, 0.032);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
    }

    // Main round cat face / upper dome
    ctx.fillStyle = furMain;
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 0.022;
    ctx.beginPath();
    if (peekingOnly) {
        ctx.arc(0, 0.03, 0.19, Math.PI * 1.02, -Math.PI * 0.02);
        ctx.quadraticCurveTo(0, 0.065, -0.19, 0.03);
    } else {
        ctx.ellipse(0, 0.015, 0.215, 0.175, 0, 0, Math.PI * 2);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Tuxedo / calico blaze patch on cheeks & nose bridge
    ctx.fillStyle = furPatch;
    ctx.beginPath();
    if (peekingOnly) {
        ctx.ellipse(0, 0.025, 0.085, 0.058, 0, Math.PI, Math.PI * 2);
    } else {
        ctx.moveTo(0, -0.095);
        ctx.quadraticCurveTo(0.05, -0.015, 0.165, 0.015);
        ctx.quadraticCurveTo(0.185, 0.145, 0, 0.168);
        ctx.quadraticCurveTo(-0.185, 0.145, -0.165, 0.015);
        ctx.quadraticCurveTo(-0.05, -0.015, 0, -0.095);
    }
    ctx.fill();

    // Optional mini Santa hat on cat head
    if (spec.hasSantaHat) {
        ctx.save();
        ctx.translate(0.04, -0.155);
        ctx.rotate(0.18);
        ctx.fillStyle = '#E11D48';
        ctx.strokeStyle = '#450A0A';
        ctx.lineWidth = 0.016;
        ctx.beginPath();
        ctx.moveTo(-0.11, 0.03);
        ctx.quadraticCurveTo(-0.02, -0.16, 0.15, -0.14);
        ctx.quadraticCurveTo(0.08, -0.04, 0.10, 0.03);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#FFFDF9';
        ctx.beginPath();
        ctx.roundRect?.(-0.125, 0.00, 0.24, 0.052, 0.024);
        if (!ctx.roundRect) ctx.rect(-0.125, 0.00, 0.24, 0.052);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0.16, -0.135, 0.042, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
    }

    // Glossy kawaii eyes + catchlights
    const eyeY = peekingOnly ? -0.015 : 0.008;
    const eyeSpread = peekingOnly ? 0.072 : 0.082;
    const eyeR = peekingOnly ? 0.034 : 0.046;
    for (const dir of [-1, 1]) {
        const ex = dir * eyeSpread;
        ctx.fillStyle = eyeCol;
        ctx.beginPath();
        ctx.ellipse(ex, eyeY, eyeR, eyeR * 1.12, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0F172A';
        ctx.beginPath();
        ctx.ellipse(ex, eyeY, eyeR * 0.72, eyeR * 0.85, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(ex - eyeR * 0.30, eyeY - eyeR * 0.34, eyeR * 0.30, 0, Math.PI * 2);
        ctx.arc(ex + eyeR * 0.24, eyeY + eyeR * 0.24, eyeR * 0.14, 0, Math.PI * 2);
        ctx.fill();
    }

    if (!peekingOnly) {
        // Pink cheeks, tiny triangle nose, ":3" smile
        ctx.fillStyle = 'rgba(244, 114, 182, 0.45)';
        ctx.beginPath();
        ctx.ellipse(-0.12, 0.062, 0.036, 0.020, 0, 0, Math.PI * 2);
        ctx.ellipse(0.12, 0.062, 0.036, 0.020, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#FB7185';
        ctx.beginPath();
        ctx.moveTo(-0.022, 0.056);
        ctx.lineTo(0.022, 0.056);
        ctx.lineTo(0, 0.080);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = '#111827';
        ctx.lineWidth = 0.015;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(0, 0.078);
        ctx.lineTo(0, 0.095);
        ctx.moveTo(-0.034, 0.098);
        ctx.quadraticCurveTo(-0.017, 0.115, 0, 0.095);
        ctx.quadraticCurveTo(0.017, 0.115, 0.034, 0.098);
        ctx.stroke();

        // Whiskers
        ctx.lineWidth = 0.011;
        for (const dir of [-1, 1]) {
            ctx.beginPath();
            ctx.moveTo(dir * 0.15, 0.042); ctx.lineTo(dir * 0.25, 0.026);
            ctx.moveTo(dir * 0.15, 0.068); ctx.lineTo(dir * 0.255, 0.072);
            ctx.stroke();
        }
    }

    ctx.restore();
}

/**
 * Draw compact tilted paw emblem inside pet cloud card.
 */
function _drawMiniPawPrint(ctx, cx, cy, scale, fillCol) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.22);
    ctx.scale(scale, scale);
    ctx.fillStyle = fillCol;
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 0.11;
    ctx.beginPath();
    ctx.ellipse(0, 0.16, 0.30, 0.23, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    for (const [tx, ty] of [[-0.30, -0.12], [-0.10, -0.26], [0.10, -0.26], [0.30, -0.12]]) {
        ctx.beginPath();
        ctx.ellipse(tx, ty, 0.105, 0.135, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
    }
    ctx.restore();
}

/**
 * Draw 5-point mini star helper inside normalized [-0.5, +0.5] coordinates.
 */
function _drawNormalizedStar(ctx, cx, cy, outerR, fillCol) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = fillCol;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
        const ang = -Math.PI / 2 + (i * Math.PI) / 5;
        const r = i % 2 === 0 ? outerR : outerR * 0.42;
        const px = Math.cos(ang) * r;
        const py = Math.sin(ang) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
}

/**
 * Draw mini 6-spoke snowflake helper inside normalized [-0.5, +0.5] coordinates.
 */
function _drawNormalizedSnowflake(ctx, cx, cy, r, strokeCol) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = r * 0.22;
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
        const ang = (i * Math.PI) / 3;
        const dx = Math.cos(ang) * r;
        const dy = Math.sin(ang) * r;
        ctx.beginPath();
        ctx.moveTo(-dx, -dy);
        ctx.lineTo(dx, dy);
        ctx.stroke();
    }
    ctx.restore();
}

/**
 * Render Facebook Reel 1731465578313598 perimeter Christmas stickers in normalized [-0.5, +0.5] coords.
 */
function _drawXmasFbPerimeterStickerCanvas(ctx, spec, opts = {}, t = 0, _drawSize = 120) {
    const id = spec.id;
    const timeVal = Math.max(0, Number(t) || 0);
    const pulse = 0.85 + 0.15 * Math.sin(timeVal * 4.4);
    ctx.save();

    if (id === 'xmas_comic_santa_hat') {
        // Left-leaning comic black-outlined red Santa hat with drooping lower-left pom-pom
        ctx.save();
        ctx.rotate(-0.18);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        // Red cone + folded left tip
        ctx.fillStyle = _holidayLinGrad(ctx, -0.15, -0.35, 0.28, 0.16, [
            [0, '#EF4444'],
            [0.58, '#DC2626'],
            [1, '#991B1B'],
        ], '#DC2626');
        ctx.strokeStyle = '#111827';
        ctx.lineWidth = 0.024;
        ctx.beginPath();
        ctx.moveTo(-0.34, 0.16);
        ctx.quadraticCurveTo(-0.36, -0.20, -0.02, -0.34);
        ctx.quadraticCurveTo(0.28, -0.38, 0.36, -0.02);
        ctx.quadraticCurveTo(0.32, 0.12, 0.26, 0.14);
        ctx.quadraticCurveTo(0.0, 0.08, -0.34, 0.16);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Drooping fold triangle reaching lower-left pom-pom
        ctx.fillStyle = '#B91C1C';
        ctx.beginPath();
        ctx.moveTo(-0.32, 0.04);
        ctx.quadraticCurveTo(-0.42, 0.16, -0.34, 0.25);
        ctx.quadraticCurveTo(-0.22, 0.18, -0.18, 0.08);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Subtle inner crease line
        ctx.strokeStyle = '#7F1D1D';
        ctx.lineWidth = 0.013;
        ctx.beginPath();
        ctx.moveTo(-0.08, -0.22);
        ctx.quadraticCurveTo(-0.12, -0.06, 0.04, 0.02);
        ctx.stroke();

        // Fluffy scalloped white cuff trim
        ctx.fillStyle = _holidayLinGrad(ctx, -0.32, 0.08, 0.34, 0.28, [
            [0, '#FFFFFF'],
            [0.75, '#FAF8F5'],
            [1, '#E2E8F0'],
        ], '#FFFFFF');
        ctx.strokeStyle = '#111827';
        ctx.lineWidth = 0.024;
        ctx.beginPath();
        ctx.moveTo(-0.30, 0.16);
        ctx.bezierCurveTo(-0.33, 0.04, -0.14, 0.02, -0.06, 0.06);
        ctx.bezierCurveTo(0.06, 0.01, 0.22, 0.03, 0.32, 0.10);
        ctx.bezierCurveTo(0.39, 0.17, 0.35, 0.28, 0.22, 0.26);
        ctx.bezierCurveTo(0.08, 0.30, -0.06, 0.28, -0.16, 0.25);
        ctx.bezierCurveTo(-0.27, 0.26, -0.33, 0.22, -0.30, 0.16);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Puffy round white pom-pom hanging on lower-left tip
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(-0.36, 0.27, 0.092, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
    } else if (id === 'xmas_gold_hanging_silhouettes') {
        // Translucent flat matte-gold silhouettes hanging from top edge on thin vertical strings
        const goldCol = 'rgba(220, 166, 30, 0.90)';
        ctx.fillStyle = goldCol;
        ctx.strokeStyle = goldCol;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        const drawString = (sx, topY, botY) => {
            ctx.lineWidth = 0.014;
            ctx.beginPath();
            ctx.moveTo(sx, topY);
            ctx.lineTo(sx, botY);
            ctx.stroke();
        };
        const drawMiniSilhouetteGift = (gx, gy, s) => {
            ctx.fillRect(gx - s * 0.5, gy - s * 0.42, s, s * 0.24);
            ctx.fillRect(gx - s * 0.44, gy - s * 0.12, s * 0.88, s * 0.54);
            ctx.beginPath();
            ctx.ellipse(gx - s * 0.18, gy - s * 0.50, s * 0.18, s * 0.10, -0.45, 0, Math.PI * 2);
            ctx.ellipse(gx + s * 0.18, gy - s * 0.50, s * 0.18, s * 0.10, 0.45, 0, Math.PI * 2);
            ctx.fill();
        };

        // 1) Top-left mini gift box silhouette
        drawString(-0.34, -0.48, -0.14);
        drawMiniSilhouetteGift(-0.34, -0.04, 0.20);

        // 2) Middle-left tiered silhouette Christmas tree on long thread
        drawString(-0.10, -0.48, -0.02);
        ctx.beginPath();
        ctx.moveTo(-0.10, -0.04);
        ctx.lineTo(-0.20, 0.09); ctx.lineTo(-0.14, 0.09);
        ctx.lineTo(-0.24, 0.21); ctx.lineTo(-0.16, 0.21);
        ctx.lineTo(-0.27, 0.34); ctx.lineTo(0.07, 0.34);
        ctx.lineTo(-0.04, 0.21); ctx.lineTo(0.04, 0.21);
        ctx.lineTo(-0.06, 0.09); ctx.lineTo(0.00, 0.09);
        ctx.closePath();
        ctx.fill();
        ctx.fillRect(-0.125, 0.34, 0.05, 0.07);

        // 3) Center-right hanging 5-point gold star silhouette
        drawString(0.11, -0.48, 0.12);
        _drawNormalizedStar(ctx, 0.11, 0.24, 0.135, goldCol);

        // 4) Upper staggered silhouette gift box
        drawString(0.24, -0.48, -0.18);
        drawMiniSilhouetteGift(0.24, -0.10, 0.16);

        // 5) Rightmost round Christmas bauble silhouette
        drawString(0.39, -0.48, -0.06);
        ctx.fillRect(0.365, -0.07, 0.05, 0.04);
        ctx.beginPath();
        ctx.arc(0.39, 0.06, 0.105, 0, Math.PI * 2);
        ctx.fill();
    } else if (id === 'xmas_isometric_gift_box') {
        // 2D Isometric pine-green gift box with cream-white lid, crimson ribbon cross/bow, gold stars & snowflakes
        ctx.lineJoin = 'round';
        // Soft ground oval shadow
        ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
        ctx.beginPath();
        ctx.ellipse(0, 0.42, 0.38, 0.075, 0, 0, Math.PI * 2);
        ctx.fill();

        // Box front-left face (medium pine green) & front-right face (darker forest green)
        ctx.fillStyle = '#3C7A47';
        ctx.beginPath();
        ctx.moveTo(-0.34, -0.02);
        ctx.lineTo(0.0, 0.12);
        ctx.lineTo(0.0, 0.42);
        ctx.lineTo(-0.34, 0.28);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#26532E';
        ctx.beginPath();
        ctx.moveTo(0.0, 0.12);
        ctx.lineTo(0.34, -0.02);
        ctx.lineTo(0.34, 0.28);
        ctx.lineTo(0.0, 0.42);
        ctx.closePath();
        ctx.fill();

        // Vertical crimson ribbon bands down both front faces
        ctx.fillStyle = '#C92434';
        ctx.beginPath();
        ctx.moveTo(-0.20, 0.04); ctx.lineTo(-0.13, 0.07);
        ctx.lineTo(-0.13, 0.365); ctx.lineTo(-0.20, 0.335);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#A31B29';
        ctx.beginPath();
        ctx.moveTo(0.13, 0.07); ctx.lineTo(0.20, 0.04);
        ctx.lineTo(0.20, 0.335); ctx.lineTo(0.13, 0.365);
        ctx.closePath();
        ctx.fill();

        // Tiny gold stars & crisp white snowflakes patterned onto box sides
        _drawNormalizedStar(ctx, -0.265, 0.23, 0.032, '#FACC15');
        _drawNormalizedStar(ctx, -0.065, 0.28, 0.034, '#FACC15');
        _drawNormalizedStar(ctx, 0.07, 0.18, 0.030, '#EAB308');
        _drawNormalizedStar(ctx, 0.27, 0.22, 0.032, '#EAB308');
        _drawNormalizedSnowflake(ctx, -0.07, 0.16, 0.030, 'rgba(255,255,255,0.92)');
        _drawNormalizedSnowflake(ctx, -0.27, 0.11, 0.026, 'rgba(255,255,255,0.85)');
        _drawNormalizedSnowflake(ctx, 0.27, 0.10, 0.028, 'rgba(255,255,255,0.85)');
        _drawNormalizedSnowflake(ctx, 0.07, 0.31, 0.026, 'rgba(255,255,255,0.85)');

        // Overhanging cream-white box lid (top diamond + shaded left/right lid lips)
        ctx.fillStyle = '#E5DFD3';
        ctx.beginPath();
        ctx.moveTo(-0.37, -0.09); ctx.lineTo(0, 0.06);
        ctx.lineTo(0, 0.15); ctx.lineTo(-0.37, 0.00);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#D6CFC1';
        ctx.beginPath();
        ctx.moveTo(0, 0.06); ctx.lineTo(0.37, -0.09);
        ctx.lineTo(0.37, 0.00); ctx.lineTo(0, 0.15);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#FAF6EE';
        ctx.beginPath();
        ctx.moveTo(-0.37, -0.09); ctx.lineTo(0, -0.24);
        ctx.lineTo(0.37, -0.09); ctx.lineTo(0, 0.06);
        ctx.closePath();
        ctx.fill();

        // Diagonal crimson-red cross ribbons over lid + lid lips
        ctx.fillStyle = '#C92434';
        ctx.beginPath();
        ctx.moveTo(-0.21, -0.025); ctx.lineTo(0.15, -0.175);
        ctx.lineTo(0.22, -0.145); ctx.lineTo(-0.14, 0.005);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(-0.22, -0.145); ctx.lineTo(0.14, 0.005);
        ctx.lineTo(0.21, -0.025); ctx.lineTo(-0.15, -0.175);
        ctx.closePath();
        ctx.fill();

        // Red ribbon stripes wrapping down front lid lips
        ctx.fillStyle = '#DC2626';
        ctx.fillRect(-0.21, -0.015, 0.075, 0.09);
        ctx.fillStyle = '#991B1B';
        ctx.fillRect(0.135, -0.015, 0.075, 0.09);

        // Crisp multi-loop crimson ribbon bow + drooping tails atop center
        for (const dir of [-1, 1]) {
            ctx.fillStyle = '#DC2626';
            ctx.beginPath();
            ctx.ellipse(dir * 0.14, -0.22, 0.14, 0.068, dir * 0.25, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#EF4444';
            ctx.beginPath();
            ctx.ellipse(dir * 0.125, -0.23, 0.095, 0.036, dir * 0.22, 0, Math.PI * 2);
            ctx.fill();
            // Ribbon tail
            ctx.fillStyle = '#B91C1C';
            ctx.beginPath();
            ctx.moveTo(dir * 0.03, -0.16);
            ctx.lineTo(dir * 0.20, -0.06);
            ctx.lineTo(dir * 0.16, -0.02);
            ctx.lineTo(0, -0.13);
            ctx.closePath();
            ctx.fill();
        }
        ctx.fillStyle = '#EF4444';
        ctx.beginPath();
        ctx.arc(0, -0.19, 0.048, 0, Math.PI * 2);
        ctx.fill();
    } else if (id === 'xmas_curly_fairy_lights') {
        // Thin charcoal-black wire with playful curly loop-de-loops & alternating red/yellow/cyan/green fairy bulbs
        ctx.strokeStyle = '#1E293B';
        ctx.lineWidth = 0.014;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(-0.48, -0.02);
        ctx.bezierCurveTo(-0.36, 0.06, -0.26, 0.04, -0.23, -0.04);
        ctx.bezierCurveTo(-0.20, -0.11, -0.28, -0.11, -0.26, -0.02);
        ctx.bezierCurveTo(-0.24, 0.07, -0.04, 0.08, 0.05, -0.03);
        ctx.bezierCurveTo(0.11, -0.10, 0.02, -0.11, 0.04, -0.02);
        ctx.bezierCurveTo(0.07, 0.08, 0.24, 0.08, 0.34, -0.02);
        ctx.bezierCurveTo(0.40, -0.07, 0.44, 0.04, 0.48, -0.01);
        ctx.stroke();

        const bulbs = [
            { x: -0.44, y: 0.00, col: '#EF4444', ang: 0.25 },
            { x: -0.35, y: 0.04, col: '#38BDF8', ang: -0.15 },
            { x: -0.24, y: -0.08, col: '#FACC15', ang: -0.35 },
            { x: -0.16, y: 0.05, col: '#4ADE80', ang: 0.2 },
            { x: -0.08, y: 0.04, col: '#EF4444', ang: -0.2 },
            { x: 0.00, y: 0.01, col: '#FACC15', ang: 0.1 },
            { x: 0.07, y: -0.07, col: '#38BDF8', ang: 0.3 },
            { x: 0.16, y: 0.05, col: '#EF4444', ang: -0.22 },
            { x: 0.25, y: 0.04, col: '#4ADE80', ang: 0.18 },
            { x: 0.34, y: -0.02, col: '#FACC15', ang: -0.15 },
            { x: 0.43, y: 0.01, col: '#38BDF8', ang: 0.25 },
        ];
        for (let bi = 0; bi < bulbs.length; bi++) {
            const b = bulbs[bi];
            const bPulse = 0.78 + 0.22 * Math.sin(timeVal * 4.5 + bi * 0.9);
            const [br, bg, bb] = _hexToRgbTuple(b.col);
            ctx.save();
            ctx.translate(b.x, b.y);
            ctx.rotate(b.ang);
            // Subtle warm halo
            const halo = _holidayRadGrad(ctx, 0, -0.032, 0.004, 0, -0.032, 0.065 * pulse, [
                [0, `rgba(${br},${bg},${bb},${(0.55 * bPulse).toFixed(3)})`],
                [1, `rgba(${br},${bg},${bb},0)`],
            ], 'transparent');
            ctx.fillStyle = halo;
            ctx.beginPath();
            ctx.arc(0, -0.032, 0.065 * pulse, 0, Math.PI * 2);
            ctx.fill();
            // Dark socket base
            ctx.fillStyle = '#334155';
            ctx.fillRect(-0.011, -0.014, 0.022, 0.014);
            // Teardrop bulb
            ctx.fillStyle = b.col;
            ctx.beginPath();
            ctx.ellipse(0, -0.036, 0.016, 0.026, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#FFFFFF';
            ctx.beginPath();
            ctx.arc(-0.005, -0.044, 0.005, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }
    }

    ctx.restore();
}

/**
 * Fit & draw 1-2 lines of bold uppercase comic text inside a normalized pet icon.
 */
function _drawPetComicLines(ctx, lines, cfg) {
    if (typeof ctx.fillText !== 'function') return;
    const measureW = (txt, fz) => (typeof ctx.measureText === 'function' ? ctx.measureText(txt).width : txt.length * fz * 0.62);
    const drawTextSafe = (txt, yPos, fillCol, strokeCol, strokeW) => {
        if (strokeCol && strokeW > 0 && typeof ctx.strokeText === 'function') {
            ctx.lineWidth = strokeW;
            ctx.strokeStyle = strokeCol;
            ctx.strokeText(txt, 0, yPos);
        }
        ctx.fillStyle = fillCol;
        ctx.fillText(txt, 0, yPos);
    };
    ctx.save();
    ctx.translate(0, cfg.yOffset);
    ctx.scale(0.01, 0.01);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    const fontStack = '"Fredoka", "Comic Sans MS", "Montserrat", "Arial Black", sans-serif';
    if (lines.length >= 2) {
        for (let li = 0; li < 2; li++) {
            const txt = lines[li].toUpperCase();
            let fz = li === 0 ? cfg.topSize : cfg.botSize;
            ctx.font = `900 ${fz}px ${fontStack}`;
            const m = measureW(txt, fz);
            if (m > cfg.maxWidth && m > 0) {
                fz = Math.max(7.2, fz * (cfg.maxWidth / m));
                ctx.font = `900 ${fz.toFixed(1)}px ${fontStack}`;
            }
            const yy = li === 0 ? cfg.topY : cfg.botY;
            const fillCol = li === 0 ? cfg.topFill : cfg.botFill;
            const strokeCol = li === 0 ? cfg.topOutlineCol : cfg.botOutlineCol;
            const strokeW = li === 0 ? cfg.topOutlineWidth : cfg.botOutlineWidth;
            drawTextSafe(txt, yy, fillCol, strokeCol, strokeW);
        }
    } else {
        const txt = lines[0].toUpperCase();
        let fz = cfg.singleSize;
        ctx.font = `900 ${fz}px ${fontStack}`;
        const m = measureW(txt, fz);
        if (m > cfg.maxWidth && m > 0) {
            fz = Math.max(8, fz * (cfg.maxWidth / m));
            ctx.font = `900 ${fz.toFixed(1)}px ${fontStack}`;
        }
        drawTextSafe(txt, cfg.singleY, cfg.singleFill, cfg.botOutlineCol, cfg.singleOutlineWidth);
    }
    ctx.restore();
}

/**
 * Render Facebook Reel 968796438953559 kawaii pet cloud cards & editable comic kitty badges.
 */
function _drawPetTitleCardStickerCanvas(ctx, spec, opts = {}, t = 0, _drawSize = 120) {
    const timeVal = Math.max(0, Number(t) || 0);
    const accentHex = /^#[0-9a-f]{3,8}$/i.test(String(opts.glowColor || '').trim())
        ? String(opts.glowColor).trim()
        : (spec.accent || '#38BDF8');
    const [ar, ag, ab] = _hexToRgbTuple(accentHex);
    const lines = _splitPetCardLines(opts.text, spec.defaultText);
    const wiggle = Math.sin(timeVal * 3.4) * 0.045;
    const bob = Math.sin(timeVal * 2.8) * 0.015;
    const pulse = 0.92 + 0.08 * Math.sin(timeVal * 4.2);

    ctx.save();
    ctx.translate(0, bob);

    if (spec.mode === 'cloud') {
        // Organic fluffy cloud speech card with peeking kitty ears & paws + editable comic title
        const halo = _holidayRadGrad(ctx, 0, 0.06, 0.04, 0, 0.06, 0.48, [
            [0, `rgba(${ar},${ag},${ab},0.28)`],
            [0.65, `rgba(${ar},${ag},${ab},0.10)`],
            [1, `rgba(${ar},${ag},${ab},0)`],
        ], 'transparent');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(0, 0.05, 0.48, 0, Math.PI * 2);
        ctx.fill();

        // Peeking kitty head sitting atop cloud rim
        _drawKawaiiCatHead(ctx, spec, { cx: 0, cy: -0.22, scale: 0.78, wiggle, peekingOnly: true });

        // Fluffy scalloped cloud contour path
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(-0.34, -0.09);
        ctx.bezierCurveTo(-0.39, -0.20, -0.18, -0.25, -0.08, -0.18);
        ctx.bezierCurveTo(-0.02, -0.23, 0.04, -0.23, 0.10, -0.18);
        ctx.bezierCurveTo(0.22, -0.25, 0.41, -0.19, 0.36, -0.07);
        ctx.bezierCurveTo(0.47, -0.01, 0.47, 0.17, 0.36, 0.23);
        ctx.bezierCurveTo(0.39, 0.34, 0.21, 0.39, 0.11, 0.33);
        ctx.bezierCurveTo(0.03, 0.39, -0.05, 0.39, -0.13, 0.33);
        ctx.bezierCurveTo(-0.24, 0.39, -0.41, 0.33, -0.37, 0.22);
        ctx.bezierCurveTo(-0.47, 0.16, -0.47, -0.03, -0.34, -0.09);
        ctx.closePath();

        // Outer offset shadow/accent ring
        ctx.lineJoin = 'round';
        ctx.strokeStyle = accentHex;
        ctx.lineWidth = 0.048;
        ctx.stroke();

        // Crisp pastel cream fill + dark comic ink border
        ctx.fillStyle = _holidayLinGrad(ctx, 0, -0.22, 0, 0.38, [
            [0, '#FFFFFF'],
            [0.72, '#FFFDF9'],
            [1, _mixStickerHex('#FFFFFF', accentHex, 0.14)],
        ], '#FFFFFF');
        ctx.fill();
        ctx.strokeStyle = '#111827';
        ctx.lineWidth = 0.022;
        ctx.stroke();
        ctx.restore();

        // Peeking tiny paws gripping top edge
        for (const px of [-0.145, 0.145]) {
            ctx.fillStyle = spec.furPatch || '#FFFFFF';
            ctx.strokeStyle = '#111827';
            ctx.lineWidth = 0.016;
            ctx.beginPath();
            ctx.ellipse(px, -0.165, 0.050, 0.032, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
        }

        // Corner paw print top-left, comic spark ticks top-right, heart bottom-right
        _drawMiniPawPrint(ctx, -0.30, -0.055, 0.105, accentHex);
        ctx.save();
        ctx.strokeStyle = accentHex;
        ctx.lineWidth = 0.018;
        ctx.lineCap = 'round';
        for (const [x0, y0, x1, y1] of [
            [0.29, -0.13, 0.34, -0.18],
            [0.34, -0.08, 0.41, -0.10],
            [0.33, -0.02, 0.40, 0.01],
        ]) {
            ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
        }
        // Small cute heart bottom-right
        ctx.translate(0.30, 0.25);
        ctx.scale(0.085 * pulse, 0.085 * pulse);
        ctx.fillStyle = '#FB7185';
        ctx.strokeStyle = '#111827';
        ctx.lineWidth = 0.16;
        ctx.beginPath();
        ctx.moveTo(0, 0.36);
        ctx.bezierCurveTo(-0.55, 0.02, -0.62, -0.52, -0.24, -0.58);
        ctx.bezierCurveTo(-0.08, -0.60, 0, -0.44, 0, -0.34);
        ctx.bezierCurveTo(0, -0.44, 0.08, -0.60, 0.24, -0.58);
        ctx.bezierCurveTo(0.62, -0.52, 0.55, 0.02, 0, 0.36);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        // Cloud comic title lines rendered via x100 sub-coord scale for razor-sharp Canvas2D typography
        _drawPetComicLines(ctx, lines, {
            yOffset: 0.085,
            maxWidth: 64,
            singleSize: 16.5,
            topSize: 12.5,
            botSize: 15,
            topY: -9.5,
            botY: 7.5,
            singleY: -1,
            topFill: '#111827',
            botFill: _mixStickerHex(accentHex, '#FFF7ED', 0.18),
            singleFill: _mixStickerHex(accentHex, '#FFFBEB', 0.18),
            topOutlineCol: null,
            botOutlineCol: '#111827',
            topOutlineWidth: 0,
            botOutlineWidth: 3.8,
            singleOutlineWidth: 3.8,
        });
    } else {
        // Kawaii Kitty Big Icon Badge + 2-Line Stacked Editable Comic Title (Oreo y Bart style)
        const aura = _holidayRadGrad(ctx, 0, -0.09, 0.04, 0, -0.09, 0.44, [
            [0, `rgba(${ar},${ag},${ab},0.34)`],
            [0.58, `rgba(${ar},${ag},${ab},0.12)`],
            [1, `rgba(${ar},${ag},${ab},0)`],
        ], 'transparent');
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.arc(0, -0.09, 0.44, 0, Math.PI * 2);
        ctx.fill();

        // Circular badge backdrop ring + kawaii portrait
        ctx.fillStyle = _holidayLinGrad(ctx, -0.22, -0.32, 0.22, 0.14, [
            [0, _mixStickerHex('#FFFFFF', accentHex, 0.25)],
            [1, _mixStickerHex(accentHex, '#FFFFFF', 0.65)],
        ], '#F8FAFC');
        ctx.strokeStyle = accentHex;
        ctx.lineWidth = 0.024;
        ctx.beginPath();
        ctx.arc(0, -0.10, 0.285, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Cute cat portrait inside + overlapping top ears
        _drawKawaiiCatHead(ctx, spec, { cx: 0, cy: -0.095, scale: 1.05, wiggle, peekingOnly: false });

        // Cute waving tiny paws at rim of badge
        for (const dir of [-1, 1]) {
            ctx.fillStyle = spec.furPatch || '#FFFFFF';
            ctx.strokeStyle = '#111827';
            ctx.lineWidth = 0.016;
            ctx.beginPath();
            ctx.ellipse(dir * 0.155, 0.115, 0.056, 0.038, dir * -0.25, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
        }

        // Stacked heavy outline comic title below portrait (white line 1 + accent line 2)
        _drawPetComicLines(ctx, lines, {
            yOffset: 0.285,
            maxWidth: 86,
            singleSize: 16.5,
            topSize: 15.5,
            botSize: 13.5,
            topY: -7.5,
            botY: 9.0,
            singleY: 0,
            topFill: '#FFFFFF',
            botFill: _mixStickerHex(accentHex, '#FEF08A', 0.25),
            singleFill: _mixStickerHex('#FFFFFF', accentHex, 0.22),
            topOutlineCol: '#090D16',
            botOutlineCol: '#090D16',
            topOutlineWidth: 4.2,
            botOutlineWidth: 4.2,
            singleOutlineWidth: 4.4,
        });
    }

    ctx.restore();
}

/**
 * Draw an animated Broadway/Neon marquee bulb digit or multi-holiday phrase sticker in normalized icon coordinates [-0.5..+0.5].
 * Uses 0.01 internal scale so ~76px serif typography stays crisp and free of Chromium sub-pixel clamping.
 */
function _drawNeonDigitStickerCanvas(ctx, spec, opts = {}, t = 0, drawSize = 120) {
    const customText = String(opts.text ?? '').trim();
    const customFrom = String(opts.from ?? '').trim();
    const customTo = String(opts.to ?? '').trim();
    const customLead = String(opts.lead ?? '').trim();
    const customTail = String(opts.tail ?? '').trim();
    const glowHex = String(opts.glowColor || spec.glow || '#f59e0b').trim() || '#f59e0b';
    const [gr, gg, gb] = _hexToRgbTuple(glowHex);
    const bulbHex = opts.glowColor ? '#fffbeb' : (spec.bulb || '#fef3c7');
    const timeVal = Math.max(0, Number(t) || 0);
    const pulse = 0.88 + 0.12 * Math.sin(timeVal * 4.2);
    const isThumb = Boolean(opts.thumbnail || (drawSize > 0 && drawSize <= 48));

    const haloGrad = _holidayRadGrad(ctx, 0, 0, 0.02, 0, 0, 0.48, [
        [0, `rgba(${gr}, ${gg}, ${gb}, ${(0.42 * pulse).toFixed(3)})`],
        [0.48, `rgba(${gr}, ${gg}, ${gb}, ${(0.18 * pulse).toFixed(3)})`],
        [1, `rgba(${gr}, ${gg}, ${gb}, 0)`],
    ], `rgba(${gr}, ${gg}, ${gb}, 0.25)`);
    ctx.fillStyle = haloGrad;
    ctx.beginPath();
    ctx.arc(0, 0, 0.48, 0, Math.PI * 2);
    ctx.fill();

    const parsedPhrase = (!customFrom && !customTo)
        ? _splitStickerHolidayPhrase(
            customText,
            customLead || (!customText ? (spec.lead || '') : ''),
            customTail || (!customText ? (spec.tail || '') : '')
        )
        : { isPhrase: false, lead: '', tail: '' };

    const useHolidayPhraseMode = Boolean(
        !customFrom && !customTo && (
            customLead || customTail ||
            (!customText && (spec.lead || spec.tail)) ||
            (customText && !/(->|→|=>|➜)/.test(customText) && parsedPhrase.isPhrase)
        )
    );

    if (useHolidayPhraseMode) {
        const leadStr = parsedPhrase.lead;
        const tailRaw = parsedPhrase.tail || customText || 'Christmas';
        const tailFlipMatch = tailRaw.match(/^(.+?)\s*(?:->|→|=>|➜)\s*(.+)$/);
        const tailTargetHex = /^#[0-9a-f]{3,8}$/i.test(String(opts.tailColor || '').trim())
            ? String(opts.tailColor).trim()
            : (spec.tailGlow || '#ef4444');
        const loopCycle = 3.8;
        const u = (isThumb || (opts.pausedPreview && timeVal <= 0.005)) ? 0.54 : ((timeVal % loopCycle) / loopCycle);
        const shiftP = u < 0.36 ? 0 : Math.min(1, (u - 0.36) / 0.18);
        const activeTailHex = glowHex.toUpperCase() === tailTargetHex.toUpperCase()
            ? _mixStickerHex(glowHex, '#fde047', Math.sin(shiftP * Math.PI) * 0.68)
            : _mixStickerHex(glowHex, tailTargetHex, shiftP);
        const tailPop = (u >= 0.38 && u <= 0.60) ? (1 + 0.08 * Math.sin(((u - 0.38) / 0.22) * Math.PI)) : 1;

        ctx.save();
        ctx.scale(0.01, 0.01);

        if (isThumb) {
            ctx.save();
            ctx.fillStyle = 'rgba(7, 11, 24, 0.88)';
            ctx.strokeStyle = `rgba(${gr}, ${gg}, ${gb}, 0.50)`;
            ctx.lineWidth = 2.0;
            ctx.beginPath();
            if (typeof ctx.roundRect === 'function') ctx.roundRect(-47, -38, 94, 76, 16);
            else ctx.rect(-47, -38, 94, 76);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
        }

        const drawNeonWordLine = (wordTxt, lineCx, lineCy, targetPx, maxW, colHex, scaleY = 1, alphaVal = 1, seedOff = 0) => {
            if (!wordTxt || alphaVal <= 0.02) return 20;
            let fPx = targetPx;
            let fStr = `900 ${fPx}px "Georgia", "Times New Roman", serif`;
            ctx.font = fStr;
            const mw = _measureApproxWidth(ctx, wordTxt, fPx);
            if (mw > maxW && mw > 0) {
                fPx = Math.max(12, Math.floor(fPx * (maxW / mw)));
                fStr = `900 ${fPx}px "Georgia", "Times New Roman", serif`;
                ctx.font = fStr;
            }
            const [cr, cg, cb] = _hexToRgbTuple(colHex);
            ctx.save();
            ctx.globalAlpha *= alphaVal;
            ctx.translate(lineCx, lineCy);
            if (Math.abs(scaleY - 1) > 0.002) ctx.scale(1, scaleY);
            ctx.font = fStr;
            _drawNeonLayeredGlyphText(ctx, wordTxt, 0, 0, fPx, colHex, pulse, 'center');
            const bulbs = _sampleNeonStickerBulbPoints(wordTxt, fStr);
            const bScale = Math.max(0.32, Math.min(0.82, fPx / 54));
            for (let i = 0; i < bulbs.length; i++) {
                const [bx, by] = bulbs[i];
                const chase = 0.58 + 0.42 * Math.sin(timeVal * 7.0 - (i + seedOff) * 0.62);
                ctx.fillStyle = `rgba(${cr}, ${cg}, ${cb}, ${(0.42 * chase).toFixed(3)})`;
                ctx.beginPath(); ctx.arc(bx, by, 3.6 * bScale, 0, Math.PI * 2); ctx.fill();
                ctx.fillStyle = '#fffbeb';
                ctx.beginPath(); ctx.arc(bx, by, 1.8 * bScale, 0, Math.PI * 2); ctx.fill();
                ctx.fillStyle = `rgba(255, 255, 255, ${(0.80 + 0.20 * chase).toFixed(3)})`;
                ctx.beginPath(); ctx.arc(bx, by, 1.0 * bScale, 0, Math.PI * 2); ctx.fill();
            }
            ctx.restore();
            return fPx;
        };

        const leadY = leadStr ? -15 : 0;
        const tailY = leadStr ? 14 : 2;
        if (leadStr) {
            drawNeonWordLine(leadStr, 0, leadY, 24, 88, glowHex, 1, 1, 0);
        }

        if (tailFlipMatch) {
            const [tFrom, tTo] = [tailFlipMatch[1].trim(), tailFlipMatch[2].trim()];
            const { prefix, oldSuffix, newSuffix } = _splitDigitTransitionDiff(tFrom, tTo);
            const ph = _computeDigitFlipPhases(u);
            const longest = tFrom.length >= tTo.length ? tFrom : tTo;
            let fPx = 28;
            ctx.font = `900 ${fPx}px "Georgia", "Times New Roman", serif`;
            const mw = _measureApproxWidth(ctx, longest, fPx);
            if (mw > 88 && mw > 0) fPx = Math.max(13, Math.floor(fPx * (88 / mw)));
            ctx.font = `900 ${fPx}px "Georgia", "Times New Roman", serif`;
            const preW = _measureApproxWidth(ctx, prefix, fPx);
            const oldW = _measureApproxWidth(ctx, oldSuffix, fPx);
            const newW = _measureApproxWidth(ctx, newSuffix, fPx);
            const gap = prefix ? Math.max(1.2, fPx * 0.045) : 0;
            const totW = preW + gap + (oldW + (newW - oldW) * ph.mix);
            const sx = -totW * 0.5;
            if (prefix) drawNeonWordLine(prefix, sx + preW * 0.5, tailY, fPx, 88, glowHex, 1, 1, 6);
            if ((isThumb ? 0.36 : ph.oldAlpha) > 0.02 && oldSuffix) {
                drawNeonWordLine(oldSuffix, sx + preW + gap + oldW * 0.5, tailY + (isThumb ? -0.68 : ph.oldDy) * fPx * 0.85, fPx, 88, glowHex, isThumb ? 0.65 : ph.oldScaleY, isThumb ? 0.36 : ph.oldAlpha, 12);
            }
            if ((isThumb ? 1 : ph.newAlpha) > 0.02 && newSuffix) {
                drawNeonWordLine(newSuffix, sx + preW + gap + newW * 0.5, tailY + (isThumb ? 0.05 : ph.newDy) * fPx * 0.85, fPx, 88, activeTailHex, isThumb ? 1.04 : ph.newScaleY, isThumb ? 1 : ph.newAlpha, 20);
            }
            if (opts.particles !== false && (ph.burstP > 0 || isThumb)) {
                _drawFireworkSparkBurst(ctx, sx + preW + gap + newW * 0.5, tailY, 26, isThumb ? 0.38 : ph.burstP, activeTailHex);
            }
        } else {
            drawNeonWordLine(tailRaw, 0, tailY, leadStr ? 30 : 42, 90, activeTailHex, tailPop, 1, 14);
            const burstP = isThumb ? 0.36 : ((u >= 0.38 && u < 0.92) ? (u - 0.38) / 0.54 : 0);
            if (opts.particles !== false && burstP > 0) {
                _drawFireworkSparkBurst(ctx, 0, tailY, 32, burstP, activeTailHex);
            }
        }

        _drawNeonCornerGlints(ctx, timeVal, 0.72);
        ctx.restore();
        return;
    }

    if (spec.flip || customFrom || customTo || /(->|→|=>|➜)/.test(customText)) {
        const [fromStr, toStr] = _resolveDigitTransitionPair({
            from: opts.from !== undefined ? opts.from : spec.from,
            to: opts.to !== undefined ? opts.to : spec.to,
            text: customText,
        });
        const tailFlipHex = /^#[0-9a-f]{3,8}$/i.test(String(opts.tailColor || '').trim())
            ? String(opts.tailColor).trim()
            : glowHex;
        const loopCycle = 3.8;
        const u = (isThumb || (opts.pausedPreview && timeVal <= 0.005)) ? 0.50 : ((timeVal % loopCycle) / loopCycle);
        const { prefix, oldSuffix, newSuffix } = _splitDigitTransitionDiff(fromStr, toStr);
        const ph = _computeDigitFlipPhases(u);

        ctx.save();
        ctx.scale(0.01, 0.01);

        const maxChars = Math.max(fromStr.length, toStr.length, 4);
        let fontPx = Math.max(20, Math.round(70 / Math.pow(maxChars, 0.58)));
        let fontStr = `900 ${fontPx}px "Georgia", "Times New Roman", serif`;
        ctx.font = fontStr;
        const wFromTest = _measureApproxWidth(ctx, fromStr, fontPx);
        const wToTest = _measureApproxWidth(ctx, toStr, fontPx);
        const maxTestW = Math.max(wFromTest, wToTest);
        if (maxTestW > 86) {
            fontPx = Math.max(14, Math.floor(fontPx * (86 / maxTestW)));
            fontStr = `900 ${fontPx}px "Georgia", "Times New Roman", serif`;
            ctx.font = fontStr;
        }

        const preW = _measureApproxWidth(ctx, prefix, fontPx);
        const oldSufW = _measureApproxWidth(ctx, oldSuffix, fontPx);
        const newSufW = _measureApproxWidth(ctx, newSuffix, fontPx);
        const sufGap = prefix ? Math.max(1.5, fontPx * 0.045) : 0;
        const totalW = preW + sufGap + (oldSufW + (newSufW - oldSufW) * ph.mix);
        const startX = -totalW * 0.5;
        const lineH = fontPx * 0.85;

        if (prefix) {
            _drawNeonLayeredGlyphText(ctx, prefix, startX + preW * 0.5, 2, fontPx, glowHex, pulse, 'center');
        }

        const drawOldAlpha = isThumb ? 0.38 : ph.oldAlpha;
        const drawOldDy = isThumb ? -0.74 : ph.oldDy;
        const drawOldScaleY = isThumb ? 0.65 : ph.oldScaleY;
        if (drawOldAlpha > 0.02 && oldSuffix) {
            ctx.save();
            ctx.globalAlpha = drawOldAlpha;
            ctx.translate(startX + preW + sufGap + oldSufW * 0.5, 2 + drawOldDy * lineH);
            ctx.scale(1, drawOldScaleY);
            _drawNeonLayeredGlyphText(ctx, oldSuffix, 0, 0, fontPx, opts.glowColor || '#f43f5e', pulse, 'center');
            ctx.restore();
        }

        const drawNewAlpha = isThumb ? 1.0 : ph.newAlpha;
        const drawNewDy = isThumb ? 0.06 : ph.newDy;
        const drawNewScaleY = isThumb ? 1.04 : ph.newScaleY;
        if (drawNewAlpha > 0.02 && newSuffix) {
            ctx.save();
            ctx.globalAlpha = drawNewAlpha;
            ctx.translate(startX + preW + sufGap + newSufW * 0.5, 2 + drawNewDy * lineH);
            ctx.scale(1, drawNewScaleY);
            _drawNeonLayeredGlyphText(ctx, newSuffix, 0, 0, fontPx, tailFlipHex, pulse * 1.08, 'center');
            ctx.restore();
        }

        if (opts.particles !== false && (ph.burstP > 0 || isThumb)) {
            _drawFireworkSparkBurst(ctx, startX + preW + sufGap + newSufW * 0.5, 2, 34, isThumb ? 0.38 : ph.burstP, tailFlipHex);
        }

        // Lit bulbs synced to whichever value owns the stage
        const activeStr = ph.mix >= 0.5 ? toStr : fromStr;
        const bulbs = _sampleNeonStickerBulbPoints(activeStr, fontStr);
        const bulbScale = fontPx < 56 ? Math.max(0.42, fontPx / 76) : 0.9;
        for (let i = 0; i < bulbs.length; i++) {
            const [bx, by] = bulbs[i];
            const chase = 0.56 + 0.44 * Math.sin(timeVal * 7.2 - i * 0.58);
            ctx.fillStyle = `rgba(${gr}, ${gg}, ${gb}, ${(0.40 * chase).toFixed(3)})`;
            ctx.beginPath(); ctx.arc(bx, by + 2, 3.8 * bulbScale, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = `rgba(255, 255, 255, ${(0.78 + 0.22 * chase).toFixed(3)})`;
            ctx.beginPath(); ctx.arc(bx, by + 2, 1.35 * bulbScale, 0, Math.PI * 2); ctx.fill();
        }
        _drawNeonCornerGlints(ctx, timeVal, bulbScale);
        ctx.restore();
        return;
    }

    const isCountdown = Boolean(spec.countdown && !customText);
    let activeGlyph = customText || spec.text || '1';
    let popScale = 1.0;
    let ringFrac = -1;
    if (isCountdown) {
        const seq = ['3', '2', '1'];
        activeGlyph = seq[Math.floor(timeVal) % seq.length];
        const sub = timeVal % 1;
        popScale = sub < 0.18 ? 1 + Math.sin((sub / 0.18) * Math.PI) * 0.14 : 1.0;
        ringFrac = 1 - sub;
    }

    ctx.save();
    ctx.scale(0.01 * popScale, 0.01 * popScale);

    if (ringFrac >= 0) {
        ctx.save();
        ctx.strokeStyle = `rgba(${gr}, ${gg}, ${gb}, 0.25)`;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(0, 0, 42, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = `rgba(${gr}, ${gg}, ${gb}, 0.88)`;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.arc(0, 0, 42, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.08, ringFrac));
        ctx.stroke();
        ctx.restore();
    }

    let fontPx = activeGlyph.length <= 1 ? 76 : Math.max(26, Math.round(74 / Math.pow(activeGlyph.length, 0.65)));
    let fontStr = `900 ${fontPx}px "Georgia", "Times New Roman", serif`;
    ctx.font = fontStr;
    if (typeof ctx.measureText === 'function') {
        try {
            const measuredW = Number(ctx.measureText(activeGlyph)?.width) || 0;
            if (measuredW > 82) {
                fontPx = Math.max(18, Math.floor(fontPx * (82 / measuredW)));
                fontStr = `900 ${fontPx}px "Georgia", "Times New Roman", serif`;
                ctx.font = fontStr;
            }
        } catch (_) {}
    }

    _drawNeonLayeredGlyphText(ctx, activeGlyph, 0, 2, fontPx, glowHex, pulse, 'center');

    const bulbs = _sampleNeonStickerBulbPoints(activeGlyph, fontStr);
    const bulbScale = fontPx < 56 ? Math.max(0.55, fontPx / 72) : 1.0;
    for (let i = 0; i < bulbs.length; i++) {
        const [bx, by] = bulbs[i];
        const chase = 0.56 + 0.44 * Math.sin(timeVal * 7.2 - i * 0.58);
        const cxBulb = bx;
        const cyBulb = by + 2;

        ctx.fillStyle = `rgba(${gr}, ${gg}, ${gb}, ${(0.45 * chase).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(cxBulb, cyBulb, 4.4 * bulbScale, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = bulbHex;
        ctx.beginPath();
        ctx.arc(cxBulb, cyBulb, 2.35 * bulbScale, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = `rgba(255, 255, 255, ${(0.75 + 0.25 * chase).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(cxBulb, cyBulb, 1.2 * bulbScale, 0, Math.PI * 2);
        ctx.fill();
    }

    _drawNeonCornerGlints(ctx, timeVal, bulbScale);

    ctx.restore();
}

/**
 * Draw any of the 36 luxury zero-box light-show stickers in normalized icon coordinates [-0.5..+0.5].
 * Delegates to ReelsOverlay.drawLuxuryLightShowSticker for full 2,300-line multi-layer optical rendering,
 * with a crisp standalone luminous particle fallback when ReelsCanvasRenderer is invoked standalone.
 */
function _drawLuxuryLightStickerCanvas(ctx, spec, opts = {}, t = 0, drawSize = 120) {
    const ovMod = (typeof window !== 'undefined' && window.ReelsOverlay)
        || (typeof ReelsOverlay !== 'undefined' ? ReelsOverlay : null);
    if (ovMod && typeof ovMod.drawLuxuryLightShowSticker === 'function') {
        if (ovMod.drawLuxuryLightShowSticker(ctx, spec, opts, t, drawSize)) {
            return;
        }
    }

    // Standalone vector/particle fallback (e.g., isolated canvas-renderer unit tests without ReelsOverlay)
    const timeVal = Math.max(0, Number(t) || 0);
    const glowHex = String(opts.glowColor || spec.c1 || '#F59E0B').trim() || '#F59E0B';
    const [gr, gg, gb] = _hexToRgbTuple(glowHex);
    const [fromStr, toStr] = _resolveDigitTransitionPair({
        from: opts.from !== undefined ? opts.from : '2026',
        to: opts.to !== undefined ? opts.to : '2027',
        text: String(opts.text ?? '').trim(),
    });
    const loopU = (((timeVal % 4.0) + 4.0) % 4.0) / 4.0;
    const activeTxt = loopU >= 0.44 ? toStr : fromStr;
    const pulse = 0.85 + 0.15 * Math.sin(timeVal * 4.0);

    ctx.save();
    ctx.scale(0.01, 0.01);
    const aura = _holidayRadGrad(ctx, 0, 0, 2, 0, 0, 46, [
        [0, `rgba(${gr}, ${gg}, ${gb}, ${(0.38 * pulse).toFixed(3)})`],
        [0.6, `rgba(${gr}, ${gg}, ${gb}, ${(0.12 * pulse).toFixed(3)})`],
        [1, 'rgba(0, 0, 0, 0)'],
    ], `rgba(${gr}, ${gg}, ${gb}, 0.22)`);
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, 0, 46, 0, Math.PI * 2);
    ctx.fill();

    for (let i = 0; i < 18; i++) {
        const ang = (i / 18) * Math.PI * 2 + timeVal * 0.9;
        const rad = 26 + (i % 3) * 6 + Math.sin(timeVal * 3 + i) * 3;
        const px = Math.cos(ang) * rad;
        const py = Math.sin(ang) * rad * 0.68;
        ctx.fillStyle = i % 2 === 0 ? glowHex : (spec.c2 || '#FFFBEB');
        ctx.beginPath();
        ctx.arc(px, py, 1.4 + (i % 2) * 0.6, 0, Math.PI * 2);
        ctx.fill();
    }
    _drawNeonLayeredGlyphText(ctx, activeTxt, 0, 2, 28, glowHex, pulse, 'center');
    ctx.restore();
}

function _warnRoundRectPath(ctx, x, y, w, h, r) {
    const rad = Math.max(0, Math.min(r, Math.abs(w) * 0.5, Math.abs(h) * 0.5));
    ctx.beginPath();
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

function _warnEllipsePath(ctx, x, y, rx, ry, rot = 0) {
    ctx.beginPath();
    if (typeof ctx.ellipse === 'function') {
        ctx.ellipse(x, y, Math.max(0.001, rx), Math.max(0.001, ry), rot, 0, Math.PI * 2);
    } else {
        ctx.arc(x, y, Math.max(0.001, Math.max(rx, ry)), 0, Math.PI * 2);
    }
}

function _drawWarnFourPointStar(ctx, x, y, rOut, rIn, rot, color, alpha = 1) {
    if (alpha <= 0.01 || rOut <= 0.001) return;
    ctx.save();
    ctx.translate(x, y);
    if (rot) ctx.rotate(rot);
    ctx.globalAlpha *= alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        const r = i % 2 === 0 ? rOut : rIn;
        if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
}

function _drawWarnJaggedLightning(ctx, pts, coreHex, glowHex, width, alpha = 1) {
    if (alpha <= 0.02 || !Array.isArray(pts) || pts.length < 2) return;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = glowHex;
    ctx.shadowBlur = width * 6;
    ctx.strokeStyle = glowHex;
    ctx.lineWidth = width * 2.1;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
        if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]);
        else ctx.lineTo(pts[i][0], pts[i][1]);
    }
    ctx.stroke();

    ctx.shadowBlur = width * 2;
    ctx.strokeStyle = coreHex || '#ffffff';
    ctx.lineWidth = width * 0.85;
    ctx.stroke();
    ctx.restore();
}

function _drawWarnFeatheredAngelWing(ctx, ox, oy, side, scaleX, scaleY, flapRad, glowHex, tipHex) {
    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(side * scaleX, scaleY);
    ctx.rotate(flapRad);
    ctx.shadowColor = glowHex;
    ctx.shadowBlur = 10;

    ctx.fillStyle = _holidayLinGrad(ctx, 0, 0, -0.34, -0.22, [
        [0, '#fffbeb'],
        [0.55, tipHex],
        [1, glowHex],
    ], tipHex);
    ctx.beginPath();
    ctx.moveTo(0, 0.02);
    ctx.bezierCurveTo(-0.08, -0.18, -0.26, -0.26, -0.40, -0.14);
    ctx.quadraticCurveTo(-0.26, -0.06, 0, 0.06);
    ctx.closePath();
    ctx.fill();

    const feathers = 8;
    for (let i = 0; i < feathers; i++) {
        const f = i / (feathers - 1);
        const len = 0.42 - f * 0.16;
        const ang = -0.34 + f * 1.08;
        ctx.save();
        ctx.rotate(ang);
        ctx.fillStyle = _holidayLinGrad(ctx, 0, 0, -len, 0, [
            [0, '#ffffff'],
            [0.55, tipHex],
            [1, glowHex],
        ], tipHex);
        ctx.strokeStyle = 'rgba(255,255,255,0.65)';
        ctx.lineWidth = 0.006;
        ctx.beginPath();
        ctx.moveTo(0, -0.012);
        ctx.quadraticCurveTo(-len * 0.58, -0.032, -len, -0.004);
        ctx.quadraticCurveTo(-len * 0.55, 0.026, 0, 0.016);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
    }
    ctx.restore();
}

function _drawWarnApocalypticHorseman(ctx, t, theme) {
    const {
        bodyFill = '#140f1d',
        coatGrad = ['#ffffff', '#e2e8f0', '#94a3b8'],
        rimColor = '#fde047',
        auraColor = 'rgba(253, 224, 71, 0.35)',
        maneColor = '#fef08a',
        eyeColor = '#ffffff',
        weapon = 'bow',
        phaseOffset = 0,
        scale = 1,
        ox = 0,
        oy = 0,
        drawAura = true,
    } = theme;

    const gPhase = t * 9.2 + phaseOffset;
    const bobY = Math.sin(gPhase) * 0.022;
    const pitch = Math.cos(gPhase) * 0.065;

    ctx.save();
    ctx.translate(ox, oy + bobY);
    ctx.scale(scale, scale);
    ctx.rotate(pitch);

    if (drawAura) {
        ctx.fillStyle = _holidayRadGrad(ctx, 0, -0.02, 0.02, 0, -0.02, 0.44, [
            [0, auraColor],
            [0.6, 'rgba(0,0,0,0.08)'],
            [1, 'rgba(0,0,0,0)'],
        ], auraColor);
        ctx.beginPath();
        ctx.arc(0, -0.02, 0.44, 0, Math.PI * 2);
        ctx.fill();
    }

    const drawLeg = (hx, hy, a1, l1, a2, l2, wTop, wMid, wHoof, isBackLayer) => {
        const kx = hx + Math.cos(a1) * l1;
        const ky = hy + Math.sin(a1) * l1;
        const fx = kx + Math.cos(a2) * l2;
        const fy = ky + Math.sin(a2) * l2;
        ctx.save();
        ctx.strokeStyle = isBackLayer ? coatGrad[2] : coatGrad[1];
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = wTop;
        ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(kx, ky); ctx.stroke();
        ctx.lineWidth = wMid;
        ctx.beginPath(); ctx.moveTo(kx, ky); ctx.lineTo(fx, fy); ctx.stroke();
        ctx.fillStyle = rimColor;
        ctx.shadowColor = rimColor;
        ctx.shadowBlur = 6;
        ctx.beginPath();
        ctx.arc(fx, fy, wHoof, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    };

    const f1 = 0.55 + Math.sin(gPhase) * 0.62;
    const f1Knee = f1 + 0.48 + Math.max(0, Math.cos(gPhase)) * 0.55;
    const f2 = 0.55 + Math.sin(gPhase + 0.85) * 0.62;
    const f2Knee = f2 + 0.48 + Math.max(0, Math.cos(gPhase + 0.85)) * 0.55;

    const h1 = 2.05 + Math.sin(gPhase + Math.PI * 0.85) * 0.58;
    const h1Hock = h1 - 0.42 - Math.max(0, Math.sin(gPhase)) * 0.45;
    const h2 = 2.05 + Math.sin(gPhase + Math.PI * 0.85 + 0.75) * 0.58;
    const h2Hock = h2 - 0.42 - Math.max(0, Math.sin(gPhase + 0.75)) * 0.45;

    drawLeg(0.14, 0.06, f2, 0.12, f2Knee, 0.11, 0.034, 0.022, 0.016, true);
    drawLeg(-0.15, 0.05, h2, 0.13, h2Hock, 0.12, 0.038, 0.024, 0.016, true);

    // Streaming Horse Tail
    ctx.save();
    ctx.fillStyle = maneColor;
    ctx.shadowColor = rimColor;
    ctx.shadowBlur = 8;
    const tailWave = Math.sin(t * 10 + phaseOffset) * 0.035;
    ctx.beginPath();
    ctx.moveTo(-0.20, -0.01);
    ctx.bezierCurveTo(-0.30, -0.06 + tailWave, -0.39, 0.01 - tailWave, -0.45, 0.08 + tailWave);
    ctx.bezierCurveTo(-0.37, 0.11, -0.28, 0.06, -0.19, 0.03);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Billowing Rider Cape
    ctx.save();
    const capeWave = Math.cos(t * 9.5 + phaseOffset) * 0.03;
    ctx.fillStyle = _holidayLinGrad(ctx, -0.02, -0.18, -0.34, -0.10, [
        [0, bodyFill],
        [0.65, rimColor],
        [1, 'rgba(0,0,0,0.2)'],
    ], bodyFill);
    ctx.strokeStyle = rimColor;
    ctx.lineWidth = 0.008;
    ctx.beginPath();
    ctx.moveTo(-0.02, -0.19);
    ctx.bezierCurveTo(-0.15, -0.25 + capeWave, -0.28, -0.22 - capeWave, -0.37, -0.13 + capeWave);
    ctx.quadraticCurveTo(-0.22, -0.08, -0.05, -0.10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Rider Torso & Crown/Hood
    ctx.save();
    ctx.fillStyle = bodyFill;
    ctx.strokeStyle = rimColor;
    ctx.lineWidth = 0.011;
    ctx.shadowColor = rimColor;
    ctx.shadowBlur = 7;
    ctx.beginPath();
    ctx.moveTo(-0.07, 0.01);
    ctx.lineTo(-0.04, -0.19);
    ctx.lineTo(0.05, -0.17);
    ctx.lineTo(0.03, 0.01);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0.02, -0.235, 0.038, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (weapon === 'bow') {
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.moveTo(-0.015, -0.265);
        ctx.lineTo(-0.022, -0.315);
        ctx.lineTo(0.002, -0.282);
        ctx.lineTo(0.022, -0.325);
        ctx.lineTo(0.040, -0.282);
        ctx.lineTo(0.058, -0.312);
        ctx.lineTo(0.052, -0.265);
        ctx.closePath();
        ctx.fill();
    } else if (weapon === 'scythe') {
        ctx.beginPath();
        ctx.moveTo(-0.03, -0.23);
        ctx.quadraticCurveTo(0.01, -0.31, 0.065, -0.235);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
    }
    ctx.fillStyle = eyeColor;
    ctx.beginPath();
    ctx.arc(0.040, -0.236, 0.008, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Muscular Warhorse Body, Arched Neck & Head
    ctx.save();
    ctx.fillStyle = _holidayLinGrad(ctx, -0.22, -0.16, 0.28, 0.12, [
        [0, coatGrad[2]],
        [0.45, coatGrad[0]],
        [1, coatGrad[1]],
    ], coatGrad[0]);
    ctx.strokeStyle = rimColor;
    ctx.lineWidth = 0.011;
    ctx.shadowColor = rimColor;
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.moveTo(-0.21, 0.01);
    ctx.bezierCurveTo(-0.22, -0.06, -0.14, -0.08, -0.06, -0.05);
    ctx.quadraticCurveTo(0.03, -0.04, 0.10, -0.07);
    ctx.bezierCurveTo(0.15, -0.15, 0.21, -0.22, 0.26, -0.22);
    ctx.lineTo(0.27, -0.265);
    ctx.lineTo(0.295, -0.22);
    ctx.lineTo(0.355, -0.155);
    ctx.quadraticCurveTo(0.345, -0.125, 0.31, -0.13);
    ctx.lineTo(0.25, -0.135);
    ctx.bezierCurveTo(0.23, -0.06, 0.21, 0.03, 0.15, 0.075);
    ctx.bezierCurveTo(0.05, 0.095, -0.08, 0.085, -0.17, 0.065);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = maneColor;
    for (let m = 0; m < 4; m++) {
        const mf = m / 3;
        const mx = 0.12 + mf * 0.11;
        const my = -0.09 - mf * 0.11;
        const mw = Math.sin(t * 11 + m * 1.1 + phaseOffset) * 0.02;
        ctx.beginPath();
        ctx.moveTo(mx, my);
        ctx.quadraticCurveTo(mx - 0.06, my - 0.04 + mw, mx - 0.10, my - 0.01 - mw);
        ctx.quadraticCurveTo(mx - 0.04, my + 0.015, mx + 0.015, my + 0.015);
        ctx.fill();
    }

    ctx.fillStyle = eyeColor;
    ctx.shadowColor = eyeColor;
    ctx.shadowBlur = 6;
    ctx.beginPath();
    ctx.arc(0.285, -0.188, 0.0085, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    drawLeg(0.15, 0.05, f1, 0.125, f1Knee, 0.115, 0.038, 0.024, 0.018, false);
    drawLeg(-0.16, 0.04, h1, 0.135, h1Hock, 0.125, 0.042, 0.026, 0.018, false);

    // Weapon
    ctx.save();
    ctx.shadowColor = rimColor;
    ctx.shadowBlur = 10;
    if (weapon === 'bow') {
        const bx = 0.17, by = -0.17;
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 0.015;
        ctx.beginPath();
        ctx.arc(bx - 0.04, by, 0.14, -1.12, 1.12);
        ctx.stroke();
        const pull = 0.04 * (0.5 + 0.5 * Math.sin(t * 4.5));
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 0.006;
        ctx.beginPath();
        ctx.moveTo(bx - 0.04 + Math.cos(-1.12) * 0.14, by + Math.sin(-1.12) * 0.14);
        ctx.lineTo(bx - 0.02 - pull, by);
        ctx.lineTo(bx - 0.04 + Math.cos(1.12) * 0.14, by + Math.sin(1.12) * 0.14);
        ctx.stroke();
        const shot = (t * 1.4) % 1;
        const arrowX = shot > 0.65 ? bx + (shot - 0.65) * 0.75 : (bx - pull);
        ctx.strokeStyle = '#fffbeb';
        ctx.lineWidth = 0.011;
        ctx.beginPath();
        ctx.moveTo(arrowX - 0.08, by);
        ctx.lineTo(arrowX + 0.13, by);
        ctx.stroke();
        _drawWarnFourPointStar(ctx, arrowX + 0.13, by, 0.042, 0.012, t * 3, '#fef08a', 1);
    } else if (weapon === 'sword') {
        const swAng = -0.75 + Math.sin(t * 5.2) * 0.12;
        ctx.translate(0.04, -0.20);
        ctx.rotate(swAng);
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 0.018;
        ctx.beginPath();
        ctx.moveTo(-0.045, -0.02); ctx.lineTo(0.045, -0.02);
        ctx.stroke();
        ctx.fillStyle = _holidayLinGrad(ctx, 0, -0.02, 0, -0.32, [
            [0, '#fef08a'], [0.5, '#fb923c'], [1, '#ef4444'],
        ], '#fb923c');
        ctx.beginPath();
        ctx.moveTo(-0.020, -0.02);
        ctx.lineTo(-0.012, -0.28);
        ctx.lineTo(0, -0.34);
        ctx.lineTo(0.012, -0.28);
        ctx.lineTo(0.020, -0.02);
        ctx.closePath();
        ctx.fill();
        for (let k = 0; k < 5; k++) {
            const fy = -0.06 - k * 0.052;
            const fx = Math.sin(t * 14 + k * 1.7) * 0.024;
            ctx.fillStyle = k % 2 === 0 ? 'rgba(254,240,138,0.88)' : 'rgba(239,68,68,0.82)';
            ctx.beginPath();
            ctx.arc(fx, fy, 0.019 - k * 0.002, 0, Math.PI * 2);
            ctx.fill();
        }
    } else if (weapon === 'scales') {
        const hx = 0.11, hy = -0.27;
        const tilt = Math.sin(t * 3.8) * 0.24;
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 0.011;
        ctx.beginPath(); ctx.moveTo(0.04, -0.18); ctx.lineTo(hx, hy); ctx.stroke();
        ctx.save();
        ctx.translate(hx, hy);
        ctx.rotate(tilt);
        ctx.beginPath(); ctx.moveTo(-0.09, 0); ctx.lineTo(0.09, 0); ctx.stroke();
        for (const sx of [-0.085, 0.085]) {
            ctx.save();
            ctx.translate(sx, 0);
            ctx.rotate(-tilt);
            ctx.strokeStyle = '#e9d5ff';
            ctx.lineWidth = 0.006;
            ctx.beginPath();
            ctx.moveTo(0, 0); ctx.lineTo(-0.028, 0.065);
            ctx.moveTo(0, 0); ctx.lineTo(0.028, 0.065);
            ctx.stroke();
            ctx.fillStyle = '#c084fc';
            ctx.beginPath();
            ctx.arc(0, 0.065, 0.032, 0, Math.PI);
            ctx.fill();
            ctx.restore();
        }
        ctx.restore();
    } else if (weapon === 'scythe') {
        const slashOsc = Math.sin(t * 4.6);
        ctx.save();
        ctx.translate(0.05, -0.18);
        ctx.rotate(-0.35 + slashOsc * 0.26);
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 0.014;
        ctx.beginPath();
        ctx.moveTo(-0.14, 0.10);
        ctx.quadraticCurveTo(0.0, -0.06, 0.10, -0.23);
        ctx.stroke();
        ctx.fillStyle = _holidayLinGrad(ctx, 0.10, -0.23, 0.32, -0.06, [
            [0, '#ffffff'], [0.55, '#99f6e4'], [1, '#14b8a6'],
        ], '#99f6e4');
        ctx.beginPath();
        ctx.moveTo(0.09, -0.24);
        ctx.bezierCurveTo(0.24, -0.26, 0.34, -0.14, 0.30, -0.02);
        ctx.bezierCurveTo(0.27, -0.12, 0.19, -0.19, 0.08, -0.20);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
    }
    ctx.restore();
    ctx.restore();
}

function _drawWarningApocalypseStickerCanvas(ctx, spec, opts = {}, rawTime = 0, drawSize = 120) {
    const t = Math.max(0, Number(rawTime) || 0);
    const isThumb = Boolean(opts.thumbnail || (drawSize > 0 && drawSize <= 48));
    const customHex = /^#[0-9a-f]{3,8}$/i.test(String(opts.glowColor || '').trim())
        ? String(opts.glowColor).trim()
        : '';

    ctx.save();
    if (isThumb) {
        const [ar, ag, ab] = _hexToRgbTuple(customHex || spec.accent || '#ef4444', [239, 68, 68]);
        ctx.save();
        ctx.fillStyle = 'rgba(7, 10, 20, 0.86)';
        ctx.strokeStyle = `rgba(${ar}, ${ag}, ${ab}, 0.52)`;
        ctx.lineWidth = 0.022;
        _warnRoundRectPath(ctx, -0.47, -0.45, 0.94, 0.90, 0.16);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
    }

    switch (spec.id) {
        case 'warn_hurricane_eye': {
            const rot = -t * 1.65;
            ctx.fillStyle = _holidayRadGrad(ctx, 0, 0, 0.05, 0, 0, 0.48, [
                [0, 'rgba(2, 6, 23, 0.92)'],
                [0.24, 'rgba(56, 189, 248, 0.48)'],
                [0.62, 'rgba(148, 163, 184, 0.26)'],
                [1, 'rgba(15, 23, 42, 0)'],
            ], 'rgba(56, 189, 248, 0.25)');
            ctx.beginPath(); ctx.arc(0, 0, 0.48, 0, Math.PI * 2); ctx.fill();

            const arms = 5;
            const steps = isThumb ? 10 : 18;
            for (let a = 0; a < arms; a++) {
                const baseA = rot + (a * Math.PI * 2) / arms;
                for (let s = 0; s < steps; s++) {
                    const u = s / (steps - 1);
                    const r = 0.095 + u * 0.34;
                    const theta = baseA + u * 2.45;
                    const px = Math.cos(theta) * r;
                    const py = Math.sin(theta) * r;
                    const puffR = (0.042 + (1 - u) * 0.036) * (0.9 + 0.1 * Math.sin(t * 3 + s));
                    const alpha = (1 - u * 0.72) * 0.62;
                    ctx.fillStyle = u < 0.35
                        ? `rgba(224, 242, 254, ${alpha.toFixed(3)})`
                        : (u < 0.7 ? `rgba(148, 197, 235, ${alpha.toFixed(3)})` : `rgba(100, 116, 139, ${(alpha * 0.75).toFixed(3)})`);
                    ctx.beginPath();
                    ctx.arc(px, py, puffR, 0, Math.PI * 2);
                    ctx.fill();
                }
                ctx.strokeStyle = customHex || 'rgba(240, 249, 255, 0.55)';
                ctx.lineWidth = 0.012;
                ctx.beginPath();
                for (let s = 0; s <= 16; s++) {
                    const u = s / 16;
                    const r = 0.09 + u * 0.35;
                    const theta = baseA + 0.18 + u * 2.55;
                    const px = Math.cos(theta) * r, py = Math.sin(theta) * r;
                    if (s === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
                }
                ctx.stroke();
            }

            ctx.fillStyle = _holidayRadGrad(ctx, 0, 0, 0.01, 0, 0, 0.095, [
                [0, '#020617'], [0.72, '#0f172a'], [1, customHex || '#bae6fd'],
            ], '#020617');
            ctx.beginPath(); ctx.arc(0, 0, 0.092, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = customHex || 'rgba(224, 242, 254, 0.88)';
            ctx.lineWidth = 0.014;
            ctx.stroke();

            const flash = Math.pow(Math.max(0, Math.sin(t * 6.4 + 0.8)), 3);
            if (flash > 0.12 && !isThumb) {
                const la = rot * -0.7 + Math.floor(t * 2.2) * 2.1;
                const lx = Math.cos(la) * 0.16, ly = Math.sin(la) * 0.16;
                _drawWarnJaggedLightning(ctx, [
                    [lx, ly], [lx + 0.05, ly - 0.04], [lx + 0.02, ly - 0.09], [lx + 0.09, ly - 0.14],
                ], '#ffffff', customHex || '#38bdf8', 0.010, flash);
            }
            break;
        }

        case 'warn_tornado_lightning': {
            ctx.fillStyle = _holidayRadGrad(ctx, 0, -0.26, 0.04, 0, -0.10, 0.48, [
                [0, 'rgba(56, 189, 248, 0.28)'],
                [0.5, 'rgba(30, 41, 59, 0.45)'],
                [1, 'rgba(0, 0, 0, 0)'],
            ], 'rgba(30, 41, 59, 0.3)');
            ctx.beginPath(); ctx.arc(0, -0.05, 0.48, 0, Math.PI * 2); ctx.fill();

            const b1 = Math.pow(Math.max(0, Math.sin(t * 5.8 + 0.4)), 3);
            const b2 = Math.pow(Math.max(0, Math.sin(t * 4.7 + 2.5)), 3);
            _drawWarnJaggedLightning(ctx, [
                [-0.22, -0.30], [-0.28, -0.16], [-0.20, -0.11], [-0.30, 0.05], [-0.23, 0.20],
            ], '#fef9c3', customHex || '#facc15', 0.011, isThumb ? 0.9 : (0.25 + 0.75 * b1));
            _drawWarnJaggedLightning(ctx, [
                [0.21, -0.28], [0.27, -0.14], [0.19, -0.06], [0.28, 0.12],
            ], '#ffffff', '#38bdf8', 0.010, isThumb ? 0.85 : (0.20 + 0.80 * b2));

            for (const [cxp, cyp, cr] of [[-0.20, -0.33, 0.11], [0, -0.35, 0.14], [0.20, -0.32, 0.11], [-0.10, -0.29, 0.11], [0.11, -0.29, 0.11]]) {
                ctx.fillStyle = _holidayRadGrad(ctx, cxp, cyp - cr * 0.3, cr * 0.1, cxp, cyp, cr, [
                    [0, '#94a3b8'], [0.55, '#334155'], [1, 'rgba(15,23,42,0)'],
                ], '#475569');
                ctx.beginPath(); ctx.arc(cxp, cyp, cr, 0, Math.PI * 2); ctx.fill();
            }

            const rings = isThumb ? 14 : 26;
            for (let i = 0; i < rings; i++) {
                const f = i / (rings - 1);
                const ry = -0.27 + f * 0.63;
                const sway = Math.sin(f * 4.6 - t * 6.2) * (0.055 * Math.sin(f * Math.PI));
                const rx = sway + (f * f) * Math.sin(t * 3.2) * 0.04;
                const rw = (0.25 * Math.pow(1 - f, 0.72) + 0.026) * (0.94 + 0.06 * Math.sin(t * 9 + i));
                const rh = rw * 0.28;
                ctx.fillStyle = `rgba(30, 41, 59, ${(0.55 - f * 0.15).toFixed(3)})`;
                ctx.strokeStyle = i % 2 === 0
                    ? `rgba(226, 232, 240, ${(0.75 - f * 0.25).toFixed(3)})`
                    : `rgba(125, 211, 252, ${(0.52 - f * 0.2).toFixed(3)})`;
                ctx.lineWidth = 0.013;
                _warnEllipsePath(ctx, rx, ry, rw, rh, Math.sin(f * 3 + t * 4) * 0.08);
                ctx.fill();
                ctx.stroke();
            }

            const touchX = Math.sin(t * 3.2) * 0.04;
            ctx.fillStyle = _holidayRadGrad(ctx, touchX, 0.36, 0.01, touchX, 0.36, 0.18, [
                [0, 'rgba(251, 146, 60, 0.55)'],
                [0.5, 'rgba(148, 163, 184, 0.38)'],
                [1, 'rgba(15, 23, 42, 0)'],
            ], 'rgba(251, 146, 60, 0.35)');
            _warnEllipsePath(ctx, touchX, 0.36, 0.18, 0.055, 0);
            ctx.fill();
            if (!isThumb) {
                for (let d = 0; d < 12; d++) {
                    const da = t * 8.5 + d * 1.1;
                    const dh = d / 12;
                    const dr = 0.05 + (1 - dh) * 0.16;
                    const dx = Math.cos(da) * dr;
                    const dy = 0.34 - dh * 0.45 + Math.sin(da) * 0.02;
                    ctx.fillStyle = d % 3 === 0 ? '#fde047' : '#cbd5e1';
                    ctx.beginPath(); ctx.arc(dx, dy, 0.008, 0, Math.PI * 2); ctx.fill();
                }
            }
            break;
        }

        case 'warn_blood_moon_meteor': {
            const pulse = 0.85 + 0.15 * Math.sin(t * 3.2);
            ctx.fillStyle = _holidayRadGrad(ctx, -0.05, -0.05, 0.14, -0.05, -0.05, 0.46, [
                [0, `rgba(239, 68, 68, ${(0.65 * pulse).toFixed(3)})`],
                [0.45, `rgba(185, 28, 28, ${(0.32 * pulse).toFixed(3)})`],
                [1, 'rgba(127, 29, 29, 0)'],
            ], 'rgba(220, 38, 38, 0.35)');
            ctx.beginPath(); ctx.arc(-0.05, -0.05, 0.46, 0, Math.PI * 2); ctx.fill();

            ctx.fillStyle = _holidayRadGrad(ctx, -0.12, -0.13, 0.03, -0.05, -0.05, 0.24, [
                [0, '#fca5a5'], [0.35, customHex || '#dc2626'], [0.78, '#7f1d1d'], [1, '#450a0a'],
            ], customHex || '#dc2626');
            ctx.beginPath(); ctx.arc(-0.05, -0.05, 0.235, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = '#fecaca';
            ctx.lineWidth = 0.010;
            ctx.stroke();

            ctx.fillStyle = 'rgba(69, 10, 10, 0.38)';
            for (const [mx, my, mr] of [[-0.12, -0.08, 0.055], [0.04, -0.12, 0.042], [-0.02, 0.05, 0.065]]) {
                ctx.beginPath(); ctx.arc(mx, my, mr, 0, Math.PI * 2); ctx.fill();
            }

            const meteors = [
                { spd: 0.95, off: 0.0, y0: -0.36, x0: -0.10, sc: 1.0 },
                { spd: 0.95, off: 0.42, y0: -0.16, x0: -0.34, sc: 0.78 },
                { spd: 0.95, off: 0.73, y0: -0.32, x0: 0.12, sc: 0.68 },
            ];
            for (const m of meteors) {
                const u = isThumb ? ((m.off + 0.55) % 1) : ((t * m.spd + m.off) % 1);
                const mx = m.x0 + u * 0.52;
                const my = m.y0 + u * 0.56;
                const fade = Math.sin(u * Math.PI);
                if (fade <= 0.05) continue;
                ctx.save();
                ctx.globalAlpha *= fade;
                const tx = mx - 0.19 * m.sc, ty = my - 0.21 * m.sc;
                ctx.strokeStyle = _holidayLinGrad(ctx, tx, ty, mx, my, [
                    [0, 'rgba(239,68,68,0)'], [0.55, 'rgba(249,115,22,0.75)'], [1, '#fef08a'],
                ], '#fb923c');
                ctx.lineWidth = 0.032 * m.sc;
                ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(mx, my); ctx.stroke();
                ctx.fillStyle = '#ffffff';
                ctx.shadowColor = '#fb923c';
                ctx.shadowBlur = 10;
                ctx.beginPath(); ctx.arc(mx, my, 0.022 * m.sc, 0, Math.PI * 2); ctx.fill();
                ctx.restore();
            }
            break;
        }

        case 'warn_crimson_beacon': {
            const spin = t * 5.2;
            const facing = Math.pow(Math.max(0, Math.cos(spin)), 6);

            for (let rIdx = 0; rIdx < 2; rIdx++) {
                const rp = (t * 1.15 + rIdx * 0.5) % 1;
                ctx.strokeStyle = `rgba(239, 68, 68, ${((1 - rp) * 0.65).toFixed(3)})`;
                ctx.lineWidth = 0.014 * (1 - rp * 0.5);
                ctx.beginPath();
                ctx.arc(0, -0.04, 0.16 + rp * 0.30, 0, Math.PI * 2);
                ctx.stroke();
            }

            const beamSpan = Math.sin(spin);
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            for (const dir of [-1, 1]) {
                const bx = dir * 0.45 * Math.abs(beamSpan);
                if (Math.abs(bx) > 0.04) {
                    ctx.fillStyle = _holidayLinGrad(ctx, 0, -0.05, bx, -0.18, [
                        [0, 'rgba(254, 202, 202, 0.72)'],
                        [0.45, 'rgba(239, 68, 68, 0.38)'],
                        [1, 'rgba(239, 68, 68, 0)'],
                    ], 'rgba(239, 68, 68, 0.32)');
                    ctx.beginPath();
                    ctx.moveTo(0, -0.05);
                    ctx.lineTo(bx, -0.26);
                    ctx.lineTo(bx, 0.14);
                    ctx.closePath();
                    ctx.fill();
                }
            }
            ctx.restore();

            ctx.fillStyle = _holidayLinGrad(ctx, -0.15, -0.26, 0.15, 0.14, [
                [0, '#fca5a5'], [0.35, customHex || '#ef4444'], [0.75, '#b91c1c'], [1, '#7f1d1d'],
            ], customHex || '#ef4444');
            ctx.strokeStyle = '#fecaca';
            ctx.lineWidth = 0.012;
            ctx.beginPath();
            ctx.moveTo(-0.15, 0.14);
            ctx.lineTo(-0.125, -0.12);
            ctx.arc(0, -0.12, 0.125, Math.PI, 0, false);
            ctx.lineTo(0.15, 0.14);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            const refX = Math.sin(spin) * 0.065;
            ctx.fillStyle = _holidayRadGrad(ctx, refX, -0.05, 0.01, refX, -0.05, 0.11, [
                [0, '#ffffff'], [0.35, '#fef08a'], [0.7, 'rgba(251, 146, 60, 0.65)'], [1, 'rgba(239, 68, 68, 0)'],
            ], '#fef08a');
            ctx.beginPath(); ctx.arc(refX, -0.05, 0.11, 0, Math.PI * 2); ctx.fill();

            ctx.strokeStyle = 'rgba(255, 255, 255, 0.62)';
            ctx.lineWidth = 0.018;
            ctx.beginPath();
            ctx.moveTo(-0.085, 0.10);
            ctx.lineTo(-0.072, -0.12);
            ctx.stroke();

            ctx.fillStyle = _holidayLinGrad(ctx, -0.20, 0.14, 0.20, 0.25, [
                [0, '#334155'], [0.3, '#94a3b8'], [0.5, '#f1f5f9'], [0.75, '#475569'], [1, '#0f172a'],
            ], '#475569');
            ctx.strokeStyle = '#cbd5e1';
            ctx.lineWidth = 0.010;
            _warnRoundRectPath(ctx, -0.19, 0.13, 0.38, 0.095, 0.03);
            ctx.fill();
            ctx.stroke();

            if (facing > 0.25) {
                _drawWarnFourPointStar(ctx, 0, -0.05, 0.34 * facing, 0.045 * facing, 0, '#ffffff', facing * 0.95);
                _drawWarnFourPointStar(ctx, 0, -0.05, 0.22 * facing, 0.035 * facing, Math.PI / 4, '#fde047', facing * 0.85);
            }
            break;
        }

        case 'warn_radar_hazard': {
            ctx.fillStyle = 'rgba(15, 23, 42, 0.68)';
            ctx.strokeStyle = 'rgba(248, 113, 113, 0.45)';
            ctx.lineWidth = 0.010;
            ctx.beginPath(); ctx.arc(0, 0.02, 0.34, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

            const sweep = t * 3.4;
            ctx.save();
            ctx.translate(0, 0.02);
            ctx.rotate(sweep);
            ctx.fillStyle = _holidayLinGrad(ctx, 0, 0, 0.32, 0.12, [
                [0, 'rgba(239, 68, 68, 0.50)'], [1, 'rgba(239, 68, 68, 0)'],
            ], 'rgba(239, 68, 68, 0.25)');
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.arc(0, 0, 0.33, -0.55, 0);
            ctx.closePath();
            ctx.fill();
            ctx.restore();

            for (const side of [-1, 1]) {
                for (let k = 0; k < 2; k++) {
                    const wp = (t * 1.6 + k * 0.5) % 1;
                    const r = 0.28 + wp * 0.17;
                    ctx.strokeStyle = `rgba(251, 191, 36, ${((1 - wp) * 0.85).toFixed(3)})`;
                    ctx.lineWidth = 0.016;
                    ctx.beginPath();
                    const a0 = side > 0 ? -0.52 : Math.PI - 0.52;
                    ctx.arc(0, 0.02, r, a0, a0 + 1.04);
                    ctx.stroke();
                }
            }

            const pop = 1 + 0.045 * Math.sin(t * 7.5);
            ctx.save();
            ctx.scale(pop, pop);
            ctx.shadowColor = customHex || '#ef4444';
            ctx.shadowBlur = 14;
            ctx.fillStyle = _holidayLinGrad(ctx, 0, -0.27, 0, 0.23, [
                [0, '#fef08a'], [0.45, customHex || '#f59e0b'], [1, '#dc2626'],
            ], customHex || '#f59e0b');
            ctx.beginPath();
            ctx.moveTo(0, -0.27);
            ctx.lineTo(0.27, 0.21);
            ctx.lineTo(-0.27, 0.21);
            ctx.closePath();
            ctx.lineJoin = 'round';
            ctx.lineWidth = 0.042;
            ctx.strokeStyle = customHex || '#ef4444';
            ctx.stroke();
            ctx.fill();

            ctx.fillStyle = '#18090d';
            ctx.beginPath();
            ctx.moveTo(0, -0.19);
            ctx.lineTo(0.195, 0.165);
            ctx.lineTo(-0.195, 0.165);
            ctx.closePath();
            ctx.fill();

            ctx.fillStyle = '#fef08a';
            ctx.shadowColor = '#fde047';
            ctx.shadowBlur = 8;
            _warnRoundRectPath(ctx, -0.024, -0.10, 0.048, 0.155, 0.022);
            ctx.fill();
            ctx.beginPath();
            ctx.arc(0, 0.112, 0.028, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
            break;
        }

        case 'warn_siren_horn_blast': {
            const blast = Math.abs(Math.sin(t * 4.8));
            const recoil = blast * 0.022;

            for (let w = 0; w < 3; w++) {
                const p = (t * 1.45 + w / 3) % 1;
                const alpha = (1 - p) * 0.82;
                ctx.strokeStyle = w % 2 === 0
                    ? `rgba(239, 68, 68, ${alpha.toFixed(3)})`
                    : `rgba(253, 224, 71, ${alpha.toFixed(3)})`;
                ctx.lineWidth = 0.016 * (1 - p * 0.4);
                ctx.beginPath();
                ctx.arc(0.12, -0.04, 0.12 + p * 0.30, -0.72, 0.72);
                ctx.stroke();
            }

            ctx.save();
            ctx.translate(-recoil, 0);
            ctx.shadowColor = customHex || '#ef4444';
            ctx.shadowBlur = 12;
            ctx.fillStyle = _holidayLinGrad(ctx, -0.26, -0.22, 0.14, 0.18, [
                [0, '#fde047'], [0.35, customHex || '#ef4444'], [0.75, '#991b1b'], [1, '#450a0a'],
            ], customHex || '#ef4444');
            ctx.strokeStyle = '#fef08a';
            ctx.lineWidth = 0.012;
            ctx.beginPath();
            ctx.moveTo(-0.24, -0.09);
            ctx.lineTo(-0.11, -0.09);
            ctx.quadraticCurveTo(0.04, -0.14, 0.14, -0.25);
            ctx.lineTo(0.14, 0.17);
            ctx.quadraticCurveTo(0.04, 0.06, -0.11, 0.01);
            ctx.lineTo(-0.24, 0.01);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = '#1f070b';
            _warnEllipsePath(ctx, 0.14, -0.04, 0.045, 0.21, 0);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = '#fef08a';
            ctx.beginPath();
            ctx.arc(0.12, -0.04, 0.045 * (0.8 + 0.35 * blast), 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = '#cbd5e1';
            _warnRoundRectPath(ctx, -0.19, 0.01, 0.055, 0.15, 0.02);
            ctx.fill();
            ctx.restore();
            break;
        }

        case 'warn_angel_trumpet': {
            const flap = Math.sin(t * 3.8) * 0.22;
            const mainGlow = customHex || '#f59e0b';
            ctx.fillStyle = _holidayRadGrad(ctx, -0.04, -0.02, 0.04, 0, 0, 0.48, [
                [0, 'rgba(254, 249, 195, 0.52)'],
                [0.45, 'rgba(245, 158, 11, 0.22)'],
                [1, 'rgba(245, 158, 11, 0)'],
            ], 'rgba(245, 158, 11, 0.22)');
            ctx.beginPath(); ctx.arc(0, 0, 0.48, 0, Math.PI * 2); ctx.fill();

            _drawWarnFeatheredAngelWing(ctx, -0.10, -0.06, 1, 0.88, 0.88, 0.28 + flap * 0.7, '#d97706', '#fde68a');
            _drawWarnFeatheredAngelWing(ctx, -0.08, -0.04, 1, 1.05, 1.05, 0.05 + flap, mainGlow, '#fef9c3');

            ctx.strokeStyle = '#fef08a';
            ctx.lineWidth = 0.012;
            ctx.beginPath();
            ctx.arc(-0.04, -0.17, 0.072, 0, Math.PI * 2);
            ctx.stroke();

            ctx.save();
            ctx.fillStyle = _holidayLinGrad(ctx, -0.16, -0.18, 0.02, 0.34, [
                [0, '#fffbeb'], [0.45, '#fde68a'], [1, '#b45309'],
            ], '#fde68a');
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 0.010;
            ctx.shadowColor = mainGlow;
            ctx.shadowBlur = 10;
            ctx.beginPath();
            ctx.moveTo(-0.06, -0.11);
            ctx.bezierCurveTo(-0.14, 0.04, -0.22, 0.22, -0.26, 0.34);
            ctx.quadraticCurveTo(-0.10, 0.30, 0.02, 0.33);
            ctx.bezierCurveTo(0.01, 0.16, 0.0, 0.01, -0.01, -0.10);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(-0.035, -0.165, 0.042, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();

            ctx.lineWidth = 0.024;
            ctx.strokeStyle = '#fde68a';
            ctx.beginPath();
            ctx.moveTo(-0.02, -0.09);
            ctx.lineTo(0.08, -0.13);
            ctx.lineTo(0.02, -0.17);
            ctx.stroke();
            ctx.restore();

            ctx.save();
            ctx.translate(0.01, -0.175);
            ctx.rotate(-0.32);
            ctx.shadowColor = '#fbbf24';
            ctx.shadowBlur = 12;
            ctx.fillStyle = _holidayLinGrad(ctx, 0, -0.03, 0.36, 0.03, [
                [0, '#fef9c3'], [0.5, mainGlow], [1, '#fef08a'],
            ], '#fbbf24');
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 0.008;
            ctx.beginPath();
            ctx.moveTo(0, -0.010);
            ctx.lineTo(0.28, -0.016);
            ctx.quadraticCurveTo(0.34, -0.028, 0.37, -0.065);
            ctx.lineTo(0.37, 0.065);
            ctx.quadraticCurveTo(0.34, 0.028, 0.28, 0.016);
            ctx.lineTo(0, 0.010);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            for (let s = 0; s < 3; s++) {
                const sp = (t * 1.25 + s / 3) % 1;
                ctx.strokeStyle = `rgba(254, 240, 138, ${((1 - sp) * 0.88).toFixed(3)})`;
                ctx.lineWidth = 0.012;
                ctx.beginPath();
                ctx.arc(0.37, 0, 0.04 + sp * 0.16, -0.75, 0.75);
                ctx.stroke();
            }
            if (!isThumb) {
                for (let st = 0; st < 7; st++) {
                    const su = (t * 0.85 + st * 0.14) % 1;
                    const ang = (st - 3) * 0.20;
                    const dist = 0.38 + su * 0.14;
                    _drawWarnFourPointStar(ctx, Math.cos(ang) * dist, Math.sin(ang) * dist * 1.4, 0.026 * (1 - su * 0.4), 0.007, t * 2 + st, '#ffffff', 1 - su * 0.7);
                }
            }
            ctx.restore();
            break;
        }

        case 'warn_seven_trumpets_sky': {
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            ctx.fillStyle = _holidayLinGrad(ctx, 0, -0.44, 0, 0.42, [
                [0, 'rgba(254, 249, 195, 0.78)'],
                [0.45, 'rgba(251, 191, 36, 0.32)'],
                [1, 'rgba(245, 158, 11, 0)'],
            ], 'rgba(251, 191, 36, 0.32)');
            ctx.beginPath();
            ctx.moveTo(-0.08, -0.44);
            ctx.lineTo(0.08, -0.44);
            ctx.lineTo(0.32, 0.42);
            ctx.lineTo(-0.32, 0.42);
            ctx.closePath();
            ctx.fill();
            ctx.restore();

            for (const [cxp, cyp, cr] of [[-0.24, -0.34, 0.14], [-0.11, -0.37, 0.11], [0.11, -0.37, 0.11], [0.24, -0.34, 0.14]]) {
                ctx.fillStyle = _holidayRadGrad(ctx, cxp, cyp + cr * 0.3, cr * 0.1, cxp, cyp, cr, [
                    [0, '#fde68a'], [0.35, '#475569'], [1, 'rgba(15,23,42,0)'],
                ], '#475569');
                ctx.beginPath(); ctx.arc(cxp, cyp, cr, 0, Math.PI * 2); ctx.fill();
            }

            for (let i = 0; i < 7; i++) {
                const a = t * 1.1 + (i * Math.PI * 2) / 7;
                const sx = Math.cos(a) * 0.29;
                const sy = 0.04 + Math.sin(a) * 0.15;
                _drawWarnFourPointStar(ctx, sx, sy, 0.044, 0.012, t * 2 + i, i % 2 === 0 ? (customHex || '#fef08a') : '#ffffff', 0.92);
            }

            ctx.save();
            ctx.rotate(-0.45 + Math.sin(t * 6) * 0.03);
            ctx.shadowColor = customHex || '#f59e0b';
            ctx.shadowBlur = 14;
            ctx.fillStyle = _holidayLinGrad(ctx, -0.22, 0, 0.24, 0, [
                [0, '#fef3c7'], [0.5, customHex || '#f59e0b'], [1, '#fffbeb'],
            ], customHex || '#f59e0b');
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 0.011;
            ctx.beginPath();
            ctx.moveTo(-0.22, -0.02);
            ctx.quadraticCurveTo(0.0, 0.06, 0.22, -0.10);
            ctx.lineTo(0.25, 0.05);
            ctx.quadraticCurveTo(0.0, 0.14, -0.22, 0.01);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.restore();
            break;
        }

        case 'warn_angel_flaming_sword': {
            const wingBreath = Math.sin(t * 3.2) * 0.14;
            ctx.fillStyle = _holidayRadGrad(ctx, 0, 0, 0.04, 0, 0, 0.46, [
                [0, 'rgba(251, 146, 60, 0.48)'],
                [0.5, 'rgba(239, 68, 68, 0.18)'],
                [1, 'rgba(0, 0, 0, 0)'],
            ], 'rgba(251, 146, 60, 0.25)');
            ctx.beginPath(); ctx.arc(0, 0, 0.46, 0, Math.PI * 2); ctx.fill();

            _drawWarnFeatheredAngelWing(ctx, -0.05, -0.14, 1, 0.96, 0.96, -0.18 + wingBreath, customHex || '#ea580c', '#fef08a');
            _drawWarnFeatheredAngelWing(ctx, 0.05, -0.14, -1, 0.96, 0.96, -0.18 + wingBreath, customHex || '#ea580c', '#fef08a');
            _drawWarnFeatheredAngelWing(ctx, -0.04, -0.04, 1, 0.68, 0.68, 0.35 - wingBreath * 0.6, '#dc2626', '#fed7aa');
            _drawWarnFeatheredAngelWing(ctx, 0.04, -0.04, -1, 0.68, 0.68, 0.35 - wingBreath * 0.6, '#dc2626', '#fed7aa');

            _drawWarnFourPointStar(ctx, 0, -0.25, 0.13, 0.025, t * 0.8, '#fef08a', 0.85);
            ctx.strokeStyle = '#fde047';
            ctx.lineWidth = 0.011;
            ctx.beginPath(); ctx.arc(0, -0.25, 0.075, 0, Math.PI * 2); ctx.stroke();

            ctx.fillStyle = _holidayLinGrad(ctx, 0, -0.30, 0, 0.18, [
                [0, '#fffbeb'], [0.5, '#fde68a'], [1, '#9a3412'],
            ], '#fde68a');
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 0.009;
            ctx.beginPath();
            ctx.arc(0, -0.25, 0.042, 0, Math.PI * 2);
            ctx.fill(); ctx.stroke();

            ctx.beginPath();
            ctx.moveTo(-0.065, -0.19);
            ctx.lineTo(0.065, -0.19);
            ctx.lineTo(0.095, 0.14);
            ctx.quadraticCurveTo(0, 0.19, -0.095, 0.14);
            ctx.closePath();
            ctx.fill(); ctx.stroke();

            ctx.save();
            ctx.shadowColor = customHex || '#ef4444';
            ctx.shadowBlur = 16;
            ctx.strokeStyle = '#fef08a';
            ctx.lineWidth = 0.022;
            ctx.beginPath();
            ctx.moveTo(-0.11, -0.06); ctx.lineTo(0.11, -0.06);
            ctx.moveTo(0, -0.14); ctx.lineTo(0, -0.05);
            ctx.stroke();

            for (let f = 0; f < 9; f++) {
                const fy = -0.03 + f * 0.042;
                const fx = Math.sin(t * 15 - f * 1.3) * (0.028 * (1 - f / 11));
                const fr = (0.036 - f * 0.0025) * (0.85 + 0.25 * Math.sin(t * 10 + f));
                ctx.fillStyle = f % 2 === 0 ? 'rgba(239, 68, 68, 0.78)' : 'rgba(251, 191, 36, 0.85)';
                ctx.beginPath(); ctx.arc(fx, fy, Math.max(0.008, fr), 0, Math.PI * 2); ctx.fill();
            }

            ctx.fillStyle = _holidayLinGrad(ctx, 0, -0.05, 0, 0.36, [
                [0, '#ffffff'], [0.6, '#fef08a'], [1, customHex || '#fb923c'],
            ], '#fef08a');
            ctx.beginPath();
            ctx.moveTo(-0.022, -0.05);
            ctx.lineTo(0.022, -0.05);
            ctx.lineTo(0.012, 0.30);
            ctx.lineTo(0, 0.37);
            ctx.lineTo(-0.012, 0.30);
            ctx.closePath();
            ctx.fill();
            ctx.restore();

            const swP = (t * 1.1) % 1;
            ctx.strokeStyle = `rgba(254, 240, 138, ${((1 - swP) * 0.85).toFixed(3)})`;
            ctx.lineWidth = 0.013;
            _warnEllipsePath(ctx, 0, 0.36, 0.06 + swP * 0.26, (0.06 + swP * 0.26) * 0.26, 0);
            ctx.stroke();
            break;
        }

        case 'warn_angel_scales_judgment': {
            const tilt = Math.sin(t * 2.4) * 0.20;
            const flap = Math.sin(t * 3.4) * 0.12;

            _drawWarnFeatheredAngelWing(ctx, -0.03, -0.18, 1, 0.78, 0.78, -0.12 + flap, '#d97706', '#fef9c3');
            _drawWarnFeatheredAngelWing(ctx, 0.03, -0.18, -1, 0.78, 0.78, -0.12 + flap, '#d97706', '#fef9c3');

            ctx.shadowColor = customHex || '#f59e0b';
            ctx.shadowBlur = 12;
            ctx.strokeStyle = customHex || '#fde047';
            ctx.lineWidth = 0.024;
            ctx.beginPath();
            ctx.moveTo(0, -0.32); ctx.lineTo(0, 0.32);
            ctx.moveTo(-0.14, 0.32); ctx.lineTo(0.14, 0.32);
            ctx.stroke();
            _drawWarnFourPointStar(ctx, 0, -0.28, 0.095, 0.022, 0, '#ffffff', 0.95);

            ctx.save();
            ctx.translate(0, -0.12);
            ctx.rotate(tilt);
            ctx.strokeStyle = '#fef08a';
            ctx.lineWidth = 0.020;
            ctx.beginPath();
            ctx.moveTo(-0.27, 0);
            ctx.quadraticCurveTo(0, -0.035, 0.27, 0);
            ctx.stroke();

            for (const [sx, flameHex, rimHex] of [[-0.26, '#38bdf8', '#fef08a'], [0.26, '#ef4444', '#fb923c']]) {
                ctx.save();
                ctx.translate(sx, 0);
                ctx.rotate(-tilt);
                ctx.strokeStyle = '#fde68a';
                ctx.lineWidth = 0.008;
                ctx.beginPath();
                ctx.moveTo(0, 0); ctx.lineTo(-0.065, 0.16);
                ctx.moveTo(0, 0); ctx.lineTo(0.065, 0.16);
                ctx.stroke();

                const fh = 0.085 + 0.02 * Math.sin(t * 9 + sx * 10);
                ctx.fillStyle = _holidayRadGrad(ctx, 0, 0.13, 0.01, 0, 0.12, fh, [
                    [0, '#ffffff'], [0.45, rimHex], [1, flameHex],
                ], rimHex);
                ctx.beginPath();
                ctx.moveTo(-0.045, 0.16);
                ctx.quadraticCurveTo(-0.05, 0.10, 0, 0.16 - fh * 1.25);
                ctx.quadraticCurveTo(0.05, 0.10, 0.045, 0.16);
                ctx.closePath();
                ctx.fill();

                ctx.fillStyle = _holidayLinGrad(ctx, -0.08, 0.16, 0.08, 0.21, [
                    [0, '#fef08a'], [0.5, '#d97706'], [1, '#78350f'],
                ], '#d97706');
                ctx.beginPath();
                ctx.arc(0, 0.155, 0.08, 0, Math.PI);
                ctx.closePath();
                ctx.fill();
                ctx.restore();
            }
            ctx.restore();
            break;
        }

        case 'warn_four_horsemen_charge': {
            ctx.fillStyle = _holidayRadGrad(ctx, -0.10, -0.20, 0.03, -0.05, -0.12, 0.44, [
                [0, 'rgba(220, 38, 38, 0.65)'],
                [0.45, 'rgba(153, 27, 27, 0.28)'],
                [1, 'rgba(15, 23, 42, 0)'],
            ], 'rgba(220, 38, 38, 0.32)');
            ctx.beginPath(); ctx.arc(-0.05, -0.12, 0.44, 0, Math.PI * 2); ctx.fill();

            ctx.fillStyle = _holidayRadGrad(ctx, -0.14, -0.22, 0.02, -0.12, -0.20, 0.16, [
                [0, '#fca5a5'], [0.5, customHex || '#dc2626'], [1, '#450a0a'],
            ], customHex || '#dc2626');
            ctx.beginPath(); ctx.arc(-0.12, -0.20, 0.155, 0, Math.PI * 2); ctx.fill();

            const flash = isThumb ? 0.85 : (0.25 + 0.75 * Math.pow(Math.max(0, Math.sin(t * 5.5)), 3));
            _drawWarnJaggedLightning(ctx, [
                [0.06, -0.40], [0.14, -0.28], [0.08, -0.23], [0.20, -0.10],
            ], '#fef08a', '#ef4444', 0.009, flash);

            _drawWarnApocalypticHorseman(ctx, t, {
                bodyFill: '#090612',
                coatGrad: ['#334155', '#1e1b4b', '#020617'],
                rimColor: '#c084fc',
                maneColor: '#a855f7',
                eyeColor: '#e9d5ff',
                weapon: 'scales',
                phaseOffset: 3.4,
                scale: 0.44,
                ox: -0.17,
                oy: -0.07,
                drawAura: false,
            });
            _drawWarnApocalypticHorseman(ctx, t, {
                bodyFill: '#1e293b',
                coatGrad: ['#ffffff', '#f8fafc', '#cbd5e1'],
                rimColor: '#fde047',
                maneColor: '#fef08a',
                eyeColor: '#fef08a',
                weapon: 'bow',
                phaseOffset: 0.0,
                scale: 0.47,
                ox: 0.14,
                oy: -0.04,
                drawAura: false,
            });
            _drawWarnApocalypticHorseman(ctx, t, {
                bodyFill: '#2a0808',
                coatGrad: ['#f87171', '#dc2626', '#7f1d1d'],
                rimColor: '#fb923c',
                maneColor: '#fde047',
                eyeColor: '#fef08a',
                weapon: 'sword',
                phaseOffset: 1.7,
                scale: 0.52,
                ox: -0.09,
                oy: 0.13,
                drawAura: false,
            });
            _drawWarnApocalypticHorseman(ctx, t, {
                bodyFill: '#042f2e',
                coatGrad: ['#ccfbf1', '#5eead4', '#115e59'],
                rimColor: '#99f6e4',
                maneColor: '#ecfeff',
                eyeColor: '#ffffff',
                weapon: 'scythe',
                phaseOffset: 4.9,
                scale: 0.56,
                ox: 0.13,
                oy: 0.20,
                drawAura: false,
            });

            if (!isThumb) {
                for (let e = 0; e < 14; e++) {
                    const eu = (t * 1.4 + e * 0.09) % 1;
                    const ex = 0.36 - eu * 0.78;
                    const ey = 0.30 + Math.sin(e * 2.1 + t * 5) * 0.06;
                    ctx.fillStyle = e % 2 === 0 ? '#fde047' : '#ef4444';
                    ctx.beginPath(); ctx.arc(ex, ey, 0.007 * (1 - eu * 0.5), 0, Math.PI * 2); ctx.fill();
                }
            }
            break;
        }

        case 'warn_horseman_white_bow': {
            _drawWarnApocalypticHorseman(ctx, t, {
                bodyFill: '#1e293b',
                coatGrad: ['#ffffff', '#f1f5f9', '#94a3b8'],
                rimColor: customHex || '#fde047',
                auraColor: 'rgba(254, 240, 138, 0.36)',
                maneColor: '#fef08a',
                eyeColor: '#fef08a',
                weapon: 'bow',
                scale: 0.92,
                ox: -0.02,
                oy: 0.06,
            });
            break;
        }

        case 'warn_horseman_red_war': {
            _drawWarnApocalypticHorseman(ctx, t, {
                bodyFill: '#290707',
                coatGrad: ['#fca5a5', '#dc2626', '#7f1d1d'],
                rimColor: customHex || '#fb923c',
                auraColor: 'rgba(239, 68, 68, 0.42)',
                maneColor: '#fde047',
                eyeColor: '#fef08a',
                weapon: 'sword',
                scale: 0.92,
                ox: 0.0,
                oy: 0.08,
            });
            if (!isThumb) {
                for (let i = 0; i < 12; i++) {
                    const u = (t * 1.2 + i * 0.11) % 1;
                    const ex = 0.25 - u * 0.65;
                    const ey = 0.25 - u * 0.35 + Math.sin(t * 7 + i) * 0.05;
                    ctx.fillStyle = i % 2 === 0 ? '#fde047' : '#ef4444';
                    ctx.beginPath(); ctx.arc(ex, ey, 0.009 * (1 - u * 0.6), 0, Math.PI * 2); ctx.fill();
                }
            }
            break;
        }

        case 'warn_horseman_black_famine': {
            _drawWarnApocalypticHorseman(ctx, t, {
                bodyFill: '#070410',
                coatGrad: ['#475569', '#1e1b4b', '#020617'],
                rimColor: customHex || '#c084fc',
                auraColor: 'rgba(168, 85, 247, 0.36)',
                maneColor: '#e9d5ff',
                eyeColor: '#f3e8ff',
                weapon: 'scales',
                scale: 0.92,
                ox: -0.01,
                oy: 0.07,
            });
            break;
        }

        case 'warn_horseman_pale_death': {
            _drawWarnApocalypticHorseman(ctx, t, {
                bodyFill: '#042f2e',
                coatGrad: ['#ecfeff', '#5eead4', '#134e4a'],
                rimColor: customHex || '#99f6e4',
                auraColor: 'rgba(45, 212, 191, 0.36)',
                maneColor: '#ccfbf1',
                eyeColor: '#ffffff',
                weapon: 'scythe',
                scale: 0.92,
                ox: -0.02,
                oy: 0.07,
            });
            if (!isThumb) {
                for (let i = 0; i < 10; i++) {
                    const u = (t * 0.9 + i * 0.13) % 1;
                    const mx = 0.22 - u * 0.62;
                    const my = 0.22 + Math.sin(t * 4 + i) * 0.04;
                    ctx.fillStyle = `rgba(153, 246, 228, ${((1 - u) * 0.35).toFixed(3)})`;
                    ctx.beginPath(); ctx.arc(mx, my, 0.026 + u * 0.03, 0, Math.PI * 2); ctx.fill();
                }
            }
            break;
        }
    }
    ctx.restore();
}

function _drawPhKneelingLineArt(ctx, mode, strokeHex, secondaryHex, t, isThumb) {
    const breathe = Math.sin(t * 2.6) * 0.012;
    ctx.save();
    ctx.translate(0, breathe);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const grad = secondaryHex
        ? _holidayLinGrad(ctx, -0.35, -0.32, 0.35, 0.36, [[0, strokeHex], [1, secondaryHex]], strokeHex)
        : strokeHex;
    const passes = isThumb ? [[0.068, 0.28], [0.032, 1.0]] : [[0.095, 0.22], [0.056, 0.42], [0.028, 1.0]];
    for (const [lw, alpha] of passes) {
        ctx.save();
        ctx.globalAlpha *= alpha;
        ctx.strokeStyle = grad;
        ctx.lineWidth = lw;
        if (!isThumb && alpha < 0.5) {
            ctx.shadowColor = strokeHex;
            ctx.shadowBlur = 14;
        }
        ctx.beginPath();
        if (mode === 'prostrate') {
            // Prostrate bowing figure in humble prayer (PH-08 / PH-09 / PH-10)
            ctx.arc(-0.18, 0.10, 0.085, 0, Math.PI * 2);
            if (secondaryHex === '#F472B6') {
                // Flowing veil / long hair curve for praying woman (PH-09)
                ctx.moveTo(-0.17, 0.015);
                ctx.quadraticCurveTo(-0.02, -0.08, 0.12, 0.03);
            }
            // Forearms & folded hands stretched forward on ground
            ctx.moveTo(-0.24, 0.17);
            ctx.quadraticCurveTo(-0.37, 0.24, -0.40, 0.20);
            ctx.quadraticCurveTo(-0.35, 0.13, -0.25, 0.15);
            // Curved back arch -> kneeling hip -> tucked legs & feet
            ctx.moveTo(-0.10, 0.06);
            ctx.bezierCurveTo(0.05, -0.10, 0.26, -0.05, 0.32, 0.14);
            ctx.quadraticCurveTo(0.35, 0.25, 0.18, 0.26);
            ctx.lineTo(-0.08, 0.26);
            // Subtle ground reflection line
            ctx.moveTo(-0.42, 0.30);
            ctx.lineTo(0.38, 0.30);
        } else {
            // Upright kneeling worshiper with bowed head & folded praying hands (PH-07 / PH-21)
            ctx.arc(-0.04, -0.24, 0.092, 0, Math.PI * 2);
            // Bowed neck & curved back down to heels
            ctx.moveTo(-0.06, -0.15);
            ctx.bezierCurveTo(-0.18, -0.02, -0.22, 0.16, -0.14, 0.28);
            ctx.quadraticCurveTo(-0.02, 0.34, -0.28, 0.33);
            // Chest & folded hands raised in prayer
            ctx.moveTo(-0.02, -0.13);
            ctx.quadraticCurveTo(0.06, 0.02, 0.19, -0.09);
            ctx.lineTo(0.23, -0.16);
            ctx.lineTo(0.14, -0.01);
            // Kneeling leg & robe hem
            ctx.moveTo(-0.05, 0.09);
            ctx.quadraticCurveTo(0.14, 0.16, 0.12, 0.30);
            ctx.lineTo(-0.14, 0.30);
        }
        ctx.stroke();
        ctx.restore();
    }
    if (!isThumb) {
        for (let i = 0; i < 5; i++) {
            const ang = t * 1.6 + i * 1.25;
            const sx = Math.cos(ang) * 0.34;
            const sy = -0.06 + Math.sin(ang * 1.3) * 0.22;
            ctx.fillStyle = strokeHex;
            ctx.globalAlpha = 0.45 + 0.35 * Math.sin(t * 4 + i);
            ctx.beginPath();
            ctx.arc(sx, sy, 0.014, 0, Math.PI * 2);
            ctx.fill();
        }
    }
    ctx.restore();
}

function _drawPhilippineSacredStickerCanvas(ctx, spec, opts = {}, rawTime = 0, drawSize = 120) {
    const t = Math.max(0, Number(rawTime) || 0);
    const isThumb = Boolean(opts.thumbnail || (drawSize > 0 && drawSize <= 48));
    const customHex = /^#[0-9a-f]{3,8}$/i.test(String(opts.glowColor || '').trim())
        ? String(opts.glowColor).trim()
        : '';
    const accent = customHex || spec.accent || '#FACC15';

    ctx.save();
    switch (spec.id) {
        case 'ph_cross_red_candle': {
            // Warm flame radial aura
            const flicker = 1 + Math.sin(t * 11) * 0.07 + Math.cos(t * 17) * 0.04;
            const halo = _holidayRadGrad(ctx, 0, -0.26, 0.01, 0, -0.26, 0.34 * flicker, [
                [0, 'rgba(254, 240, 138, 0.85)'],
                [0.45, 'rgba(251, 146, 60, 0.38)'],
                [1, 'rgba(251, 146, 60, 0)'],
            ], 'rgba(254, 240, 138, 0.35)');
            ctx.fillStyle = halo;
            ctx.beginPath(); ctx.arc(0, -0.26, 0.34, 0, Math.PI * 2); ctx.fill();

            // Red wax pillar body
            const bodyColor = customHex || '#B91C1C';
            const waxGrad = _holidayLinGrad(ctx, -0.18, 0, 0.18, 0, [
                [0, '#7F1D1D'], [0.35, bodyColor], [0.7, '#EF4444'], [1, '#7F1D1D'],
            ], bodyColor);
            _warnRoundRectPath(ctx, -0.17, -0.10, 0.34, 0.50, 0.05);
            ctx.fillStyle = waxGrad;
            ctx.fill();
            ctx.strokeStyle = 'rgba(254, 202, 202, 0.45)';
            ctx.lineWidth = 0.014;
            ctx.stroke();

            // Melted wax crown drips
            ctx.fillStyle = '#FCA5A5';
            ctx.beginPath();
            ctx.ellipse(0, -0.10, 0.17, 0.042, 0, 0, Math.PI * 2);
            ctx.fill();

            // Embossed glowing Golden Cross on candle front
            ctx.save();
            ctx.shadowColor = '#FDE047';
            ctx.shadowBlur = isThumb ? 4 : 10;
            ctx.fillStyle = '#FACC15';
            _warnRoundRectPath(ctx, -0.026, 0.01, 0.052, 0.27, 0.015);
            ctx.fill();
            _warnRoundRectPath(ctx, -0.095, 0.08, 0.19, 0.050, 0.015);
            ctx.fill();
            ctx.restore();

            // Wick & animated teardrop flame
            ctx.strokeStyle = '#1C1917';
            ctx.lineWidth = 0.016;
            ctx.beginPath(); ctx.moveTo(0, -0.11); ctx.lineTo(0, -0.16); ctx.stroke();

            const swayX = Math.sin(t * 8.5) * 0.018;
            ctx.beginPath();
            ctx.moveTo(0, -0.15);
            ctx.bezierCurveTo(-0.085, -0.22, -0.055, -0.35 * flicker, swayX, -0.41 * flicker);
            ctx.bezierCurveTo(0.055, -0.35 * flicker, 0.085, -0.22, 0, -0.15);
            ctx.fillStyle = '#F97316';
            ctx.fill();
            ctx.beginPath();
            ctx.moveTo(0, -0.16);
            ctx.bezierCurveTo(-0.045, -0.22, -0.03, -0.31 * flicker, swayX * 0.6, -0.35 * flicker);
            ctx.bezierCurveTo(0.03, -0.31 * flicker, 0.045, -0.22, 0, -0.16);
            ctx.fillStyle = '#FEF08A';
            ctx.fill();
            break;
        }
        case 'ph_praying_rosary_amen': {
            // Golden radiance behind praying hands
            const pulse = 0.92 + Math.sin(t * 3.4) * 0.08;
            const gHalo = _holidayRadGrad(ctx, 0, -0.05, 0.02, 0, -0.05, 0.42 * pulse, [
                [0, 'rgba(253, 224, 71, 0.62)'],
                [0.6, 'rgba(245, 158, 11, 0.20)'],
                [1, 'rgba(245, 158, 11, 0)'],
            ], 'rgba(253, 224, 71, 0.3)');
            ctx.fillStyle = gHalo;
            ctx.beginPath(); ctx.arc(0, -0.05, 0.42, 0, Math.PI * 2); ctx.fill();

            // Folded praying hands
            ctx.fillStyle = '#FDBA74';
            ctx.strokeStyle = '#7C2D12';
            ctx.lineWidth = 0.020;
            // Left hand
            ctx.beginPath();
            ctx.moveTo(-0.01, -0.34);
            ctx.quadraticCurveTo(-0.14, -0.18, -0.16, 0.05);
            ctx.lineTo(-0.03, 0.14);
            ctx.closePath();
            ctx.fill(); ctx.stroke();
            // Right hand
            ctx.beginPath();
            ctx.moveTo(0.01, -0.34);
            ctx.quadraticCurveTo(0.14, -0.18, 0.16, 0.05);
            ctx.lineTo(0.03, 0.14);
            ctx.closePath();
            ctx.fill(); ctx.stroke();

            // Draped rosary bead chain + dangling golden cross
            const beadColor = customHex || '#D97706';
            for (let i = 0; i <= 10; i++) {
                const u = i / 10;
                const bx = -0.15 + u * 0.30;
                const by = -0.02 + Math.sin(u * Math.PI) * 0.16;
                ctx.fillStyle = i % 2 === 0 ? '#FEF08A' : beadColor;
                ctx.beginPath(); ctx.arc(bx, by, 0.019, 0, Math.PI * 2); ctx.fill();
            }
            ctx.fillStyle = '#FACC15';
            _warnRoundRectPath(ctx, -0.016, 0.13, 0.032, 0.11, 0.008); ctx.fill();
            _warnRoundRectPath(ctx, -0.045, 0.155, 0.090, 0.028, 0.008); ctx.fill();

            // Sparkling 3D Gold "AMEN" plaque at bottom
            _warnRoundRectPath(ctx, -0.34, 0.21, 0.68, 0.19, 0.06);
            ctx.fillStyle = 'rgba(28, 25, 23, 0.86)';
            ctx.fill();
            ctx.strokeStyle = accent;
            ctx.lineWidth = 0.024;
            ctx.stroke();
            if (typeof ctx.fillText === 'function') {
                ctx.font = '900 0.15px "Montserrat", "Arial Black", sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillStyle = '#FEF08A';
                ctx.fillText('AMEN', 0, 0.312);
            }
            break;
        }
        case 'ph_dove_gift_box': {
            const flap = Math.sin(t * 7.5) * 0.12;
            ctx.save();
            ctx.translate(0, Math.sin(t * 3.2) * 0.02);
            // Green gift box with red ribbon suspended below dove
            const boxC = customHex || '#16A34A';
            _warnRoundRectPath(ctx, -0.13, 0.08, 0.26, 0.24, 0.03);
            ctx.fillStyle = boxC; ctx.fill();
            ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 0.015; ctx.stroke();
            ctx.fillStyle = '#DC2626';
            ctx.fillRect(-0.028, 0.08, 0.056, 0.24);
            ctx.fillRect(-0.13, 0.175, 0.26, 0.050);
            // Red ribbon bow loops
            ctx.beginPath();
            ctx.ellipse(-0.055, 0.065, 0.055, 0.03, -0.35, 0, Math.PI * 2);
            ctx.ellipse(0.055, 0.065, 0.055, 0.03, 0.35, 0, Math.PI * 2);
            ctx.fill();

            // White flying dove body & wings
            ctx.fillStyle = '#FFFFFF';
            ctx.strokeStyle = '#94A3B8';
            ctx.lineWidth = 0.014;
            // Far wing
            ctx.beginPath();
            ctx.moveTo(-0.02, -0.14);
            ctx.quadraticCurveTo(-0.24, -0.38 + flap, -0.34, -0.22 + flap);
            ctx.quadraticCurveTo(-0.18, -0.10, -0.02, -0.10);
            ctx.fill(); ctx.stroke();
            // Near wing
            ctx.beginPath();
            ctx.moveTo(0.04, -0.14);
            ctx.quadraticCurveTo(0.24, -0.40 - flap * 0.8, 0.35, -0.22 - flap * 0.8);
            ctx.quadraticCurveTo(0.20, -0.09, 0.04, -0.10);
            ctx.fill(); ctx.stroke();
            // Body & head
            ctx.beginPath();
            ctx.ellipse(0, -0.11, 0.16, 0.08, -0.12, 0, Math.PI * 2);
            ctx.fill(); ctx.stroke();
            ctx.beginPath();
            ctx.arc(-0.14, -0.16, 0.062, 0, Math.PI * 2);
            ctx.fill(); ctx.stroke();
            // Beak holding red ribbon string
            ctx.fillStyle = '#F59E0B';
            ctx.beginPath();
            ctx.moveTo(-0.20, -0.16); ctx.lineTo(-0.26, -0.14); ctx.lineTo(-0.19, -0.13);
            ctx.closePath(); ctx.fill();
            ctx.strokeStyle = '#DC2626'; ctx.lineWidth = 0.016;
            ctx.beginPath(); ctx.moveTo(-0.22, -0.14); ctx.quadraticCurveTo(-0.14, -0.02, 0, 0.07); ctx.stroke();
            ctx.restore();
            break;
        }
        case 'ph_jesus_gold_medallion': {
            // Double golden halo medallion frame + warm parchment sepia sketch portrait (PH-06)
            const ringC = customHex || '#EAB308';
            ctx.save();
            if (!isThumb) {
                ctx.shadowColor = ringC;
                ctx.shadowBlur = 16;
            }
            ctx.fillStyle = '#FAF3E0';
            ctx.beginPath(); ctx.arc(0, 0, 0.39, 0, Math.PI * 2); ctx.fill();
            ctx.lineWidth = 0.042;
            ctx.strokeStyle = ringC;
            ctx.stroke();
            ctx.shadowBlur = 0;
            ctx.lineWidth = 0.014;
            ctx.strokeStyle = '#FEF08A';
            ctx.beginPath(); ctx.arc(0, 0, 0.34, 0, Math.PI * 2); ctx.stroke();

            // Inner radiant halo behind head
            ctx.strokeStyle = 'rgba(217, 119, 6, 0.45)';
            ctx.lineWidth = 0.014;
            ctx.beginPath(); ctx.arc(0, -0.05, 0.18, 0, Math.PI * 2); ctx.stroke();

            // Reverent sepia sketch lines (shoulders, flowing hair, beard, gentle eyes)
            ctx.strokeStyle = '#451A03';
            ctx.fillStyle = '#78350F';
            ctx.lineWidth = 0.022;
            // Shoulders / robe
            ctx.beginPath();
            ctx.moveTo(-0.26, 0.27);
            ctx.quadraticCurveTo(0, 0.13, 0.26, 0.27);
            ctx.stroke();
            // Hair waves
            ctx.beginPath();
            ctx.moveTo(-0.14, 0.13);
            ctx.bezierCurveTo(-0.17, -0.08, -0.11, -0.22, 0, -0.22);
            ctx.bezierCurveTo(0.11, -0.22, 0.17, -0.08, 0.14, 0.13);
            ctx.stroke();
            // Face oval & beard
            ctx.fillStyle = '#FDE6C4';
            ctx.beginPath();
            ctx.ellipse(0, -0.04, 0.095, 0.125, 0, 0, Math.PI * 2);
            ctx.fill(); ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(-0.075, 0.01);
            ctx.quadraticCurveTo(0, 0.14, 0.075, 0.01);
            ctx.stroke();
            // Gentle closed/serene eyes
            ctx.lineWidth = 0.015;
            ctx.beginPath();
            ctx.moveTo(-0.05, -0.05); ctx.quadraticCurveTo(-0.03, -0.065, -0.015, -0.05);
            ctx.moveTo(0.015, -0.05); ctx.quadraticCurveTo(0.03, -0.065, 0.05, -0.05);
            ctx.stroke();
            ctx.restore();
            break;
        }
        case 'ph_neon_kneel_lime': {
            _drawPhKneelingLineArt(ctx, 'kneel', customHex || '#A3E635', '#FDE047', t, isThumb);
            break;
        }
        case 'ph_chalk_prostrate_white': {
            _drawPhKneelingLineArt(ctx, 'prostrate', customHex || '#FFFFFF', '', t, isThumb);
            break;
        }
        case 'ph_neon_prostrate_magenta': {
            _drawPhKneelingLineArt(ctx, 'prostrate', customHex || '#E879F9', '#F472B6', t, isThumb);
            break;
        }
        case 'ph_beach_blue_kneel_boy': {
            _drawPhKneelingLineArt(ctx, 'kneel', customHex || '#2563EB', '#7C3AED', t, isThumb);
            break;
        }
        case 'ph_floral_pink_num_4':
        case 'ph_emerald_weave_num_3': {
            const isFour = spec.id === 'ph_floral_pink_num_4';
            const digit = isFour ? '4' : '3';
            const mainC = customHex || (isFour ? '#F472B6' : '#10B981');
            const rimC = isFour ? '#FFF1F2' : '#FDE047';
            const deepC = isFour ? '#9D174D' : '#064E3B';
            const bob = Math.sin(t * 3.0) * 0.018;
            ctx.save();
            ctx.translate(0, bob);
            if (typeof ctx.fillText === 'function') {
                ctx.font = '900 0.68px "Montserrat", "Arial Black", sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                // 3D extruded shadow
                ctx.fillStyle = deepC;
                ctx.fillText(digit, 0.03, 0.05);
                if (typeof ctx.strokeText === 'function') {
                    ctx.lineWidth = 0.075;
                    ctx.strokeStyle = rimC;
                    ctx.strokeText(digit, 0, 0.02);
                }
                ctx.fillStyle = mainC;
                ctx.fillText(digit, 0, 0.02);
            } else {
                _warnRoundRectPath(ctx, -0.20, -0.26, 0.40, 0.52, 0.08);
                ctx.fillStyle = mainC;
                ctx.fill();
            }
            // Decorative flowers (PH-01) or golden filigree threads (PH-03/05)
            const spots = [[-0.16, -0.20], [0.17, -0.14], [-0.14, 0.18], [0.16, 0.20]];
            for (const [fx, fy] of spots) {
                if (isFour) {
                    for (let p = 0; p < 5; p++) {
                        const pa = (p * Math.PI * 2) / 5 + t * 0.6;
                        ctx.fillStyle = '#FCE7F3';
                        ctx.beginPath();
                        ctx.arc(fx + Math.cos(pa) * 0.032, fy + Math.sin(pa) * 0.032, 0.024, 0, Math.PI * 2);
                        ctx.fill();
                    }
                    ctx.fillStyle = '#FACC15';
                    ctx.beginPath(); ctx.arc(fx, fy, 0.018, 0, Math.PI * 2); ctx.fill();
                } else {
                    ctx.fillStyle = '#FDE047';
                    ctx.beginPath(); ctx.arc(fx, fy, 0.022, 0, Math.PI * 2); ctx.fill();
                }
            }
            ctx.restore();
            break;
        }
    }
    ctx.restore();
}

if (typeof window !== 'undefined') {
    window.HOLIDAY_ICON_CATALOG = HOLIDAY_ICON_CATALOG;
    window.HOLIDAY_ICON_SET = HOLIDAY_ICON_SET;
    window.HOLIDAY_ICON_MAP = HOLIDAY_ICON_MAP;
    window.LUXURY_LIGHT_STICKER_SPECS = _LUXURY_LIGHT_STICKER_SPECS;
    window.VIRAL_MORPH_STICKER_SPECS = _VIRAL_MORPH_STICKER_SPECS;
    window.WARNING_APOCALYPSE_STICKER_SPECS = _WARNING_APOCALYPSE_STICKER_SPECS;
    window.drawHolidayStickerIcon = drawHolidayStickerIcon;
    window.isImageOrVectorWritingTip = isImageOrVectorWritingTip;
    window._registerStoryStickerExtension = _registerStoryStickerExtension;
    window._registerXmasClayStickerExtension = _registerXmasClayStickerExtension;
    window._reelsDigitFlipHelper = {
        resolvePair: _resolveDigitTransitionPair,
        splitDiff: _splitDigitTransitionDiff,
        computePhases: _computeDigitFlipPhases,
        drawSparkBurst: _drawFireworkSparkBurst,
    };
}

// Shared local-space classic writing tip vector shapes (origin is at nib tip (0, 0)).
function _drawClassicWritingTipLocal(ctx, kind) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const shape = (data, fill, stroke, width = .025) => {
        const p = typeof Path2D !== 'undefined' ? new Path2D(data) : null;
        if (fill) { ctx.fillStyle = fill; p ? ctx.fill(p) : ctx.fill(); }
        if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; p ? ctx.stroke(p) : ctx.stroke(); }
    };
    if (kind === 'rose') {
        shape('M0 0 Q.21-.22 .48-.73', null, '#26743c', .045);
        shape('M.19-.27 Q-.09-.47 .04-.61 Q.29-.56 .27-.38 Z', '#39854b', '#17532b', .015);
        shape('M.31-.46 Q.64-.43 .64-.61 Q.37-.67 .31-.46 Z', '#459853', '#17532b', .015);
        shape('M.35-.7 L.37-.88 L.62-.88 L.65-.7 L.5-.62 Z', '#2b7139', null);
        shape('M.32-.72 C.08-.8 .16-1.09 .37-1.03 C.37-1.24 .7-1.24 .71-1.03 C.97-1.08 1-.78 .78-.7 C.67-.5 .41-.55 .32-.72 Z', '#ba173a', '#780e2b', .018);
        shape('M.26-.95 Q.43-.85 .51-.7 Q.43-1.17 .68-1.13 Q.86-.98 .66-.76 Q.82-.88 .88-.91', null, '#f2667f', .035);
        shape('M.43-.92 Q.53-1.03 .65-.94 Q.68-.81 .52-.78 Q.45-.81 .49-.9', '#dc3653', '#8c1734', .02);
    } else if (kind === 'fountain_pen') {
        // 🖋️ 复古黑金钢笔尖
        shape('M.30-.50 L.88-1.08 C.96-1.14 1.06-1.04 1.00-.96 L.42-.38 Z', '#1e2430', '#d4af37', .022);
        shape('M.23-.43 L.43-.23 L.51-.31 L.31-.51 Z', '#ffd700', '#92400e', .016);
        shape('M0 0 L.09-.33 L.25-.41 L.41-.25 L.33-.09 Z', '#f5c542', '#7a5813', .018);
        shape('M0 0 L.20-.20', null, '#3d2b07', .016);
        shape('M.18-.22 A.035 .035 0 1 1 .22-.18 A.035 .035 0 1 1 .18-.22 Z', '#3d2b07', null);
    } else if (kind === 'brush') {
        // 🖌️ 东方水墨毛笔
        shape('M.34-.54 L.92-1.12 C.99-1.17 1.07-1.09 1.02-1.02 L.44-.44 Z', '#c89d54', '#6b4c1b', .02);
        shape('M.58-.78 L.68-.68 M.74-.94 L.84-.84', null, '#6b4c1b', .022);
        shape('M.23-.43 L.37-.29 L.47-.39 L.33-.53 Z', '#b91c1c', '#fbbf24', .016);
        shape('M0 0 C.04-.19 .11-.36 .25-.44 C.38-.33 .43-.22 .35-.10 C.24-.02 .10 0 0 0 Z', '#f5f0e6', '#6e6558', .016);
        shape('M0 0 C.03-.12 .08-.23 .17-.30 C.24-.24 .26-.15 .20-.07 C.12-.02 .05 0 0 0 Z', '#1f242d', '#111827', .012);
    } else if (kind === 'pencil') {
        // ✏️ 经典木质铅笔
        shape('M.86-1.00 C.94-1.08 1.06-.96 .98-.88 L.90-.80 L.78-.92 Z', '#f472b6', '#be185d', .018);
        shape('M.72-.86 L.80-.94 L.92-.82 L.84-.74 Z', '#cbd5e1', '#475569', .016);
        shape('M.22-.36 L.72-.86 L.84-.74 L.34-.24 Z', '#fbbf24', '#b45309', .018);
        shape('M.28-.30 L.78-.80', null, '#d97706', .016);
        shape('M.09-.23 L.22-.36 L.34-.24 L.23-.09 Z', '#f3d2a2', '#9c7644', .015);
        shape('M0 0 L.09-.23 L.23-.09 Z', '#2d3138', '#111827', .014);
    } else if (kind === 'sparkle_wand') {
        // ✨ 星光魔法棒
        shape('M.24-.24 L.94-.94', null, '#b45309', .06);
        shape('M.24-.24 L.94-.94', null, '#fde047', .028);
        shape('M0 0 L.15-.21 L.03-.35 L.21-.29 L.35-.47 L.29-.27 L.47-.21 L.27-.15 Z', '#fde047', '#ca8a04', .018);
        shape('M.13-.15 L.21-.23 L.29-.15 L.21-.07 Z', '#ffffff', null);
        shape('M.56-.28 L.61-.37 L.70-.32 L.61-.23 Z', '#fef08a', '#eab308', .012);
        shape('M.26-.60 L.31-.71 L.42-.66 L.31-.55 Z', '#fef08a', '#eab308', .012);
    } else if (kind === 'butterfly') {
        // 🦋 灵动金粉蝴蝶
        shape('M.20-.22 C.02-.54 .18-.96 .52-.88 C.78-.82 .82-.44 .46-.28 Z', '#60a5fa', '#1e3a8a', .02);
        shape('M.24-.28 C.14-.48 .26-.76 .48-.72 C.64-.68 .64-.46 .42-.32 Z', '#fbbf24', null);
        shape('M.22-.20 C.48-.34 .88-.28 .84-.04 C.80 .16 .44 .12 .22-.20 Z', '#93c5fd', '#1e3a8a', .018);
        shape('M.30-.18 C.48-.26 .70-.22 .68-.06 C.65 .06 .44 .04 .30-.18 Z', '#f472b6', null);
        shape('M.04-.04 L.36-.36', null, '#451a03', .035);
        shape('M.06-.06 Q-.05-.22 .03-.32 M.06-.06 Q.22 .04 .32-.04', null, '#451a03', .015);
    } else if (kind === 'candle_flame') {
        // 🕯️ 温暖摇曳烛火
        shape('M.18-.03 C-.08-.22 -.06-.64 .22-.95 C.48-.64 .50-.22 .18-.03 Z', 'rgba(251,146,60,0.34)', null);
        shape('M0 0 L.18-.12', null, '#78350f', .028);
        shape('M.18-.08 C.01-.24 .03-.56 .22-.82 C.39-.56 .41-.24 .18-.08 Z', '#f97316', '#c2410c', .018);
        shape('M.18-.12 C.07-.26 .09-.48 .21-.66 C.32-.48 .33-.26 .18-.12 Z', '#fde047', null);
        shape('M.18-.14 C.13-.22 .14-.34 .20-.44 C.26-.34 .26-.22 .18-.14 Z', '#ffffff', null);
    } else if (kind === 'dove') {
        // 🕊️ 圣洁和平白鸽
        shape('M0 0 Q.14-.06 .26-.18', null, '#15803d', .024);
        shape('M.06-.03 Q.04-.13 .13-.11 Q.11-.02 .06-.03 Z M.14-.09 Q.23-.07 .21-.16 Q.13-.15 .14-.09 Z', '#22c55e', null);
        shape('M.38-.26 C.32-.58 .54-.90 .88-.96 C.84-.66 .68-.42 .52-.24 Z', '#e2e8f0', '#64748b', .018);
        shape('M.30-.22 C.18-.50 .34-.80 .66-.86 C.64-.58 .52-.38 .40-.22 Z', '#ffffff', '#64748b', .018);
        shape('M.18-.16 C.12-.24 .18-.36 .28-.34 C.36-.32 .40-.24 .48-.26 C.66-.30 .88-.22 .98-.08 C.82-.05 .68-.07 .56-.01 C.38 .05 .24-.06 .18-.16 Z', '#ffffff', '#64748b', .018);
        shape('M.11-.13 L.19-.19 L.18-.11 Z', '#f59e0b', null);
        shape('M.22-.26 A.02 .02 0 1 1 .24-.24 Z', '#1e293b', null);
    } else if (kind === 'heart') {
        // ❤️ 立体发光红心
        shape('M0 0 C-.08-.34 -.38-.66 -.18-.90 C-.02-1.08 .22-.94 .26-.74 C.42-.92 .72-.94 .80-.70 C.90-.42 .44-.14 0 0 Z', '#e11d48', '#881337', .022);
        shape('M.05-.08 C-.02-.34 -.26-.60 -.11-.79 C.01-.93 .20-.82 .24-.64 C.38-.79 .61-.81 .68-.62 C.76-.39 .39-.17 .05-.08 Z', '#fb7185', null);
        shape('M-.08-.62 C-.12-.72 -.04-.82 .06-.78', null, '#ffe4e6', .038);
    } else if (kind === 'leaf') {
        // 🍃 清新翠绿嫩叶
        shape('M0 0 C.06-.38 .32-.78 .84-.92 C.82-.42 .48-.10 0 0 Z', '#22c55e', '#14532d', .02);
        shape('M0 0 C.06-.38 .32-.78 .84-.92 C.52-.56 .26-.28 0 0 Z', '#4ade80', null);
        shape('M0 0 Q.38-.46 .78-.86 M.24-.26 L.20-.46 M.42-.44 L.38-.66 M.30-.32 L.50-.30', null, '#15803d', .02);
        shape('M.48-.24 A.045 .045 0 1 1 .52-.20 A.045 .045 0 1 1 .48-.24 Z', '#e0f2fe', '#0284c7', .01);
    } else if (kind === 'sakura') {
        // 🌸 浪漫粉白樱花
        shape('M0 0 C.02-.16 .15-.26 .27-.21 L.22-.14 L.28-.10 C.21-.02 .09 .02 0 0 Z', '#fbcfe8', '#db2777', .015);
        shape('M.48-.52 C.30-.62 .26-.84 .40-.92 L.46-.84 L.52-.92 C.64-.84 .62-.62 .48-.52 Z', '#f9a8d4', '#be185d', .016);
        shape('M.48-.52 C.60-.68 .82-.70 .88-.56 L.80-.50 L.88-.44 C.80-.32 .58-.36 .48-.52 Z', '#fbcfe8', '#be185d', .016);
        shape('M.48-.52 C.62-.38 .64-.16 .50-.10 L.46-.18 L.40-.10 C.28-.18 .32-.38 .48-.52 Z', '#f9a8d4', '#be185d', .016);
        shape('M.48-.52 C.34-.38 .14-.36 .08-.50 L.16-.54 L.08-.60 C.16-.72 .36-.66 .48-.52 Z', '#fbcfe8', '#be185d', .016);
        shape('M.44-.52 A.05 .05 0 1 1 .52-.52 A.05 .05 0 1 1 .44-.52 Z', '#fde047', '#ca8a04', .014);
    } else if (kind === 'crown') {
        // 👑 璀璨金色皇冠
        shape('M0 0 L.14-.14', null, '#fbbf24', .03);
        shape('M.12-.18 L.74-.18 L.82-.66 L.58-.44 L.43-.78 L.28-.44 L.04-.66 Z', '#fbbf24', '#92400e', .022);
        shape('M.12-.18 L.74-.18 L.71-.08 L.15-.08 Z', '#d97706', '#78350f', .018);
        shape('M.40-.82 A.04 .04 0 1 1 .46-.82 A.04 .04 0 1 1 .40-.82 Z', '#ef4444', '#7f1d1d', .012);
        shape('M.01-.70 A.035 .035 0 1 1 .07-.70 A.035 .035 0 1 1 .01-.70 Z M.79-.70 A.035 .035 0 1 1 .85-.70 A.035 .035 0 1 1 .79-.70 Z', '#3b82f6', '#1e3a8a', .012);
    } else if (kind === 'music_note') {
        // 🎵 律动金色音符
        shape('M.02-.04 C-.02-.14 .08-.26 .22-.24 C.34-.22 .38-.10 .28-.02 C.18 .06 .06 .04 .02-.04 Z', '#fbbf24', '#92400e', .02);
        shape('M.31-.12 L.48-.88', null, '#fbbf24', .055);
        shape('M.31-.12 L.48-.88', null, '#92400e', .016);
        shape('M.48-.88 C.68-.82 .84-.66 .78-.44 C.74-.58 .62-.68 .46-.70 Z', '#f59e0b', '#92400e', .018);
        shape('M.64-.24 A.06 .045 -20 1 1 .76-.24 A.06 .045 -20 1 1 .64-.24 Z', '#fde047', '#ca8a04', .012);
        shape('M.75-.26 L.82-.54 L.92-.50', null, '#fde047', .024);
    } else if (kind === 'cross_light') {
        // ✝️ 光芒十字架
        shape('M.10-.54 L.64-.54 M.37-.84 L.37-.24 M.19-.72 L.55-.36 M.19-.36 L.55-.72', null, 'rgba(253,224,71,0.45)', .035);
        shape('M0 0 L.52-.92 L.62-.86 L.10 .06 Z', '#fbbf24', '#92400e', .02);
        shape('M.14-.68 L.68-.38 L.62-.28 L.08-.58 Z', '#fde047', '#92400e', .02);
    } else if (kind === 'feather_gold') {
        // 🪽 鎏金神圣金羽
        shape('M.04-.06 C.18-.46 .24-.86 .56-1.16 C.70-1.32 .86-1.40 1.00-1.42 C1.06-.98 .82-.52 .42-.26 Z', '#fde047', '#b45309', .018);
        shape('M.08-.12 C.22-.46 .30-.78 .56-1.04 C.72-.78 .64-.46 .36-.28 Z', '#f59e0b', null);
        shape('M0 0 Q.42-.52 .94-1.36', null, '#fef9c3', .03);
        for (let i = 0; i < 6; i++) {
            const a = .22 + i * .09, b = -.34 - i * .145;
            shape(`M${a} ${b} l-.035 -.18 M${a} ${b} l.19 -.025`, null, '#b45309', .012);
        }
    } else if (kind === 'candy_cane') {
        shape('M0 0 L.08-.20 L.20-.08 Z', '#fbbf24', '#92400e', .016);
        const canePath = 'M.11-.11 L.66-.78 C.82-.98 .60-1.22 .40-1.04 C.30-.95 .26-.84 .32-.78';
        shape(canePath, null, '#7f1d1d', .17);
        shape(canePath, null, '#fffdf9', .13);
        if (typeof Path2D !== 'undefined') {
            ctx.save();
            ctx.strokeStyle = '#dc2626';
            ctx.lineWidth = .055;
            ctx.setLineDash([.075, .075]);
            ctx.stroke(new Path2D(canePath));
            ctx.restore();
        }
        shape('M.36-.44 C.20-.56 .18-.38 .34-.38 Z M.40-.44 C.58-.34 .56-.54 .40-.46 Z', '#16a34a', '#14532d', .016);
        shape('M.35-.44 A.04 .04 0 1 1 .43-.44 A.04 .04 0 1 1 .35-.44 Z', '#ef4444', '#7f1d1d', .012);
    } else if (kind === 'christmas_tree') {
        shape('M0 0 L.14-.18 L.22-.10 Z', '#92400e', '#451a03', .016);
        shape('M.04-.20 L.46-.04 L.42-.38 Z', '#14532d', '#052e16', .018);
        shape('M.16-.36 L.58-.20 L.54-.60 Z', '#15803d', '#052e16', .018);
        shape('M.30-.54 L.70-.38 L.68-.84 Z', '#16a34a', '#052e16', .018);
        shape('M.08-.19 Q.24-.26 .43-.08 M.20-.35 Q.38-.42 .55-.24 M.34-.53 Q.48-.58 .67-.42', null, '#f8fafc', .026);
        shape('M.68-.98 L.73-.86 L.86-.86 L.75-.78 L.79-.66 L.68-.74 L.57-.66 L.61-.78 L.50-.86 L.63-.86 Z', '#fde047', '#b45309', .016);
        shape('M.26-.22 A.038 .038 0 1 1 .33-.22 A.038 .038 0 1 1 .26-.22 Z', '#ef4444', '#7f1d1d', .01);
        shape('M.41-.42 A.036 .036 0 1 1 .48-.42 A.036 .036 0 1 1 .41-.42 Z', '#fde047', '#a16207', .01);
        shape('M.50-.60 A.034 .034 0 1 1 .57-.60 A.034 .034 0 1 1 .50-.60 Z', '#38bdf8', '#0369a1', .01);
    } else if (kind === 'holly_berry') {
        shape('M0 0 L.18-.18', null, '#b45309', .036);
        shape('M.16-.22 C.02-.42 .08-.68 .24-.88 C.34-.70 .38-.44 .22-.22 Z', '#15803d', '#052e16', .02);
        shape('M.19-.24 L.23-.82', null, '#86efac', .016);
        shape('M.22-.18 C.44-.34 .72-.30 .90-.46 C.76-.20 .50-.08 .22-.18 Z', '#16a34a', '#052e16', .02);
        shape('M.24-.19 L.82-.42', null, '#86efac', .016);
        shape('M.12-.18 A.065 .065 0 1 1 .25-.18 A.065 .065 0 1 1 .12-.18 Z', '#dc2626', '#7f1d1d', .016);
        shape('M.22-.28 A.065 .065 0 1 1 .35-.28 A.065 .065 0 1 1 .22-.28 Z', '#ef4444', '#7f1d1d', .016);
        shape('M.24-.13 A.062 .062 0 1 1 .36-.13 A.062 .062 0 1 1 .24-.13 Z', '#b91c1c', '#7f1d1d', .016);
        shape('M.26-.30 A.018 .018 0 1 1 .29-.30 Z M.16-.20 A.018 .018 0 1 1 .19-.20 Z', '#ffffff', null);
    } else if (kind === 'snowflake_wand') {
        shape('M0 0 L.48-.52', null, '#0284c7', .05);
        shape('M0 0 L.48-.52', null, '#e0f2fe', .024);
        const cx = .62, cy = -.68, r = .28;
        for (let i = 0; i < 6; i++) {
            const rad = (i * 60) * Math.PI / 180;
            const ex = cx + Math.cos(rad) * r;
            const ey = cy + Math.sin(rad) * r;
            const mx = cx + Math.cos(rad) * (r * 0.58);
            const my = cy + Math.sin(rad) * (r * 0.58);
            const b1 = rad + 0.55, b2 = rad - 0.55;
            shape(`M${cx} ${cy} L${ex} ${ey} M${mx} ${my} L${mx + Math.cos(b1) * .09} ${my + Math.sin(b1) * .09} M${mx} ${my} L${mx + Math.cos(b2) * .09} ${my + Math.sin(b2) * .09}`, null, '#38bdf8', .034);
            shape(`M${cx} ${cy} L${ex} ${ey}`, null, '#ffffff', .016);
        }
        shape(`M${cx - .06} ${cy} L${cx} ${cy - .06} L${cx + .06} ${cy} L${cx} ${cy + .06} Z`, '#fef08a', '#0284c7', .015);
    } else if (kind === 'santa_feather') {
        shape('M0 0 L.06-.20 L.20-.06 Z', '#fbbf24', '#92400e', .016);
        shape('M.14-.16 C.24-.54 .34-.88 .66-1.12 C.82-.84 .72-.44 .38-.22 Z', '#dc2626', '#7f1d1d', .02);
        shape('M.16-.18 Q.42-.58 .72-1.04', null, '#fde047', .028);
        shape('M.08-.18 C.06-.28 .18-.32 .24-.24 C.32-.28 .36-.16 .26-.10 C.18-.06 .08-.10 .08-.18 Z', '#ffffff', '#cbd5e1', .016);
        shape('M.64-1.10 A.095 .095 0 1 1 .83-1.10 A.095 .095 0 1 1 .64-1.10 Z', '#ffffff', '#cbd5e1', .018);
    } else if (kind === 'us_flag_shield') {
        shape('M0 0 L.09-.20 L.20-.09 Z', '#fbbf24', '#92400e', .016);
        const shieldPath = 'M.10-.14 C.08-.44 .14-.78 .28-.92 L.82-.92 C.84-.56 .68-.22 .10-.14 Z';
        shape(shieldPath, '#ffffff', '#d4af37', .032);
        shape('M.24-.18 L.38-.66 L.48-.66 L.32-.16 Z', '#dc2626', null);
        shape('M.46-.22 L.58-.66 L.68-.66 L.54-.26 Z', '#dc2626', null);
        shape('M.64-.34 L.76-.66 L.81-.66 L.71-.42 Z', '#dc2626', null);
        shape('M.22-.64 L.81-.64 L.82-.92 L.28-.92 Z', '#1e3a8a', '#d4af37', .022);
        shape('M.34-.78 A.032 .032 0 1 1 .40-.78 Z M.50-.78 A.032 .032 0 1 1 .56-.78 Z M.66-.78 A.032 .032 0 1 1 .72-.78 Z', '#ffffff', null);
        shape('M.55-1.08 L.59-.98 L.70-.98 L.61-.91 L.64-.81 L.55-.87 L.46-.81 L.49-.91 L.40-.98 L.51-.98 Z', '#fde047', '#b45309', .015);
    } else if (kind === 'purple_heart_medal') {
        shape('M0 0 L.08-.18 L.18-.08 Z', '#fbbf24', '#92400e', .016);
        shape('M.38-.78 L.82-.78 L.76-1.04 L.44-1.04 Z', '#581c87', '#d4af37', .02);
        shape('M.38-.78 L.45-.78 L.49-1.04 L.44-1.04 Z M.75-.78 L.82-.78 L.76-1.04 L.71-1.04 Z', '#ffffff', null);
        shape('M.54-.74 A.05 .05 0 1 1 .64-.74 A.05 .05 0 1 1 .54-.74 Z', '#fde047', '#92400e', .016);
        shape('M.12-.12 C.04-.40 -.14-.64 .04-.80 C.18-.92 .36-.80 .40-.64 C.54-.80 .78-.82 .86-.62 C.94-.38 .52-.16 .12-.12 Z', '#facc15', '#854d0e', .024);
        shape('M.18-.18 C.11-.40 -.03-.58 .10-.71 C.21-.81 .35-.71 .39-.58 C.50-.71 .69-.72 .75-.56 C.82-.37 .49-.21 .18-.18 Z', '#6b21a8', '#3b0764', .016);
        shape('M.35-.44 A.08 .09 0 1 1 .51-.44 A.08 .09 0 1 1 .35-.44 Z', '#fde047', '#a16207', .012);
    } else if (kind === 'bald_eagle_crest') {
        shape('M0 0 L.10-.18 L.18-.10 Z', '#fbbf24', '#92400e', .016);
        shape('M.14-.20 C.02-.52 .10-.88 .42-1.06 C.40-.76 .34-.48 .24-.22 Z', '#f59e0b', '#78350f', .02);
        shape('M.22-.14 C.54-.04 .90-.12 1.06-.44 C.76-.42 .48-.36 .24-.22 Z', '#fbbf24', '#78350f', .02);
        shape('M.18-.32 L.36-.92 M.24-.40 L.40-.78 M.34-.20 L.92-.38 M.42-.26 L.78-.40', null, '#fef08a', .018);
        shape('M.16-.18 L.38-.32 L.44-.18 L.22-.08 Z', '#dc2626', '#1e3a8a', .02);
        shape('M.30-.42 C.28-.62 .46-.78 .66-.72 C.68-.56 .54-.40 .30-.42 Z', '#ffffff', '#475569', .018);
        shape('M.64-.68 C.78-.68 .86-.56 .74-.48 L.60-.54 Z', '#facc15', '#92400e', .016);
        shape('M.52-.60 A.022 .022 0 1 1 .56-.60 Z', '#0f172a', null);
    } else if (kind === 'veteran_poppy') {
        shape('M0 0 Q.18-.18 .42-.52', null, '#15803d', .042);
        shape('M.14-.18 C.02-.30 .06-.46 .22-.42 C.24-.28 .20-.20 .14-.18 Z', '#22c55e', '#14532d', .015);
        shape('M.48-.58 C.22-.68 .18-.98 .44-1.04 C.64-1.08 .72-.82 .48-.58 Z', '#b91c1c', '#450a0a', .018);
        shape('M.48-.58 C.66-.82 .96-.76 .98-.50 C1.00-.28 .72-.32 .48-.58 Z', '#dc2626', '#450a0a', .018);
        shape('M.48-.58 C.70-.36 .66-.08 .40-.12 C.20-.16 .26-.42 .48-.58 Z', '#ef4444', '#450a0a', .018);
        shape('M.48-.58 C.26-.42 .02-.48 .06-.72 C.10-.92 .34-.78 .48-.58 Z', '#dc2626', '#450a0a', .018);
        shape('M.38-.58 A.11 .11 0 1 1 .60-.58 A.11 .11 0 1 1 .38-.58 Z', '#111827', '#fde047', .024);
        shape('M.45-.58 A.04 .04 0 1 1 .53-.58 A.04 .04 0 1 1 .45-.58 Z', '#fde047', null);
    } else if (kind === 'military_dog_tag') {
        shape('M0 0 L.08-.10 M.12-.15 L.18-.22 M.22-.27 L.28-.34', null, '#cbd5e1', .042);
        shape('M.36-.34 L.76-.74 C.84-.82 .96-.70 .88-.62 L.48-.22 C.40-.14 .28-.26 .36-.34 Z', '#94a3b8', '#334155', .018);
        shape('M.22-.26 L.66-.70 C.76-.80 .92-.64 .82-.54 L.38-.10 C.28 0 .12-.16 .22-.26 Z', '#e2e8f0', '#475569', .022);
        shape('M.28-.24 A.028 .028 0 1 1 .34-.24 A.028 .028 0 1 1 .28-.24 Z', '#1e293b', null);
        shape('M.38-.36 L.64-.62 M.44-.30 L.70-.56', null, '#64748b', .022);
        shape('M.56-.48 L.59-.41 L.66-.41 L.60-.36 L.62-.29 L.56-.34 L.50-.29 L.52-.36 L.46-.41 L.53-.41 Z', '#facc15', '#854d0e', .012);
    } else if (kind === 'maple_leaf') {
        shape('M0 0 Q.14-.14 .28-.28', null, '#6b3a28', .028);
        shape('M.26-.26 L.08-.46 L.22-.50 L.14-.72 L.34-.64 L.46-.96 L.58-.64 L.78-.72 L.70-.50 L.86-.46 L.66-.26 L.74-.14 L.48-.20 L.34-.10 Z', '#b85a3a', '#7c3822', .018);
        shape('M.28-.28 L.46-.78 M.36-.36 L.22-.58 M.42-.38 L.66-.58 M.32-.32 L.56-.36', null, '#f3e7d8', .014);
    } else if (kind === 'wheat_stalk') {
        shape('M0 0 Q.36-.36 .88-.92', null, '#9c6635', .024);
        const grains = [
            ['.24-.26', '.14-.42', '.30-.40', '.22-.22'],
            ['.30-.22', '.46-.14', '.46-.30', '.28-.24'],
            ['.42-.44', '.30-.62', '.48-.58', '.40-.40'],
            ['.48-.40', '.66-.32', '.64-.48', '.46-.42'],
            ['.60-.62', '.48-.80', '.66-.76', '.58-.58'],
            ['.66-.58', '.84-.50', '.82-.66', '.64-.60'],
        ];
        for (const [a, b, c, d] of grains) {
            shape(`M${a} Q${b} ${c} ${d} Z`, '#dfb67e', '#8c5a2b', .014);
        }
        shape('M.76-.78 Q.70-.96 .88-1.02 Q.92-.82 .74-.74 Z', '#e8c997', '#8c5a2b', .014);
        shape('M.48-.58 L.44-.74 M.66-.76 L.62-.94 M.88-1.02 L.96-1.14 M.82-.66 L.96-.72', null, '#b5814b', .01);
    } else if (kind === 'acorn') {
        shape('M.64-.78 Q.76-.92 .88-.98', null, '#5e3c28', .026);
        shape('M.12-.14 C-.04-.32 .04-.62 .30-.66 L.62-.34 C.58-.08 .28 0 .12-.14 Z', '#d29b65', '#7c4e28', .018);
        shape('M0-.02 L.14-.16', null, '#7c4e28', .022);
        shape('M.26-.68 C.44-.84 .72-.82 .80-.62 C.88-.42 .68-.22 .58-.30 L.26-.68 Z', '#6b4732', '#472c1d', .018);
        shape('M.42-.58 L.52-.68 M.54-.46 L.66-.56 M.40-.68 L.60-.50', null, '#9a6e52', .011);
    } else if (kind === 'minimal_pumpkin') {
        shape('M.46-.76 Q.54-.94 .66-.98', null, '#7c8363', .032);
        shape('M.12-.36 C.02-.64 .28-.80 .50-.72 C.72-.80 .98-.64 .88-.36 C.82-.08 .62 0 .50-.06 C.38 0 .18-.08 .12-.36 Z', '#c96d44', '#7a3b22', .018);
        shape('M.32-.38 C.28-.64 .40-.76 .50-.74 C.60-.76 .72-.64 .68-.38 C.64-.12 .56-.04 .50-.06 C.44-.04 .36-.12 .32-.38 Z', '#d8835b', '#7a3b22', .014);
        shape('M.46-.72 Q.50-.38 .48-.06', null, '#7a3b22', .012);
    } else if (kind === 'warm_mug') {
        shape('M.68-.52 C.92-.52 .94-.22 .68-.22', null, '#6b5344', .032);
        shape('M.16-.58 L.70-.58 L.66-.10 C.65-.02 .58 .02 .43 .02 C.28 .02 .21-.02 .20-.10 Z', '#f3ece1', '#6b5344', .018);
        shape('M.18-.58 A.25 .07 0 1 0 .68-.58 A.25 .07 0 1 0 .18-.58 Z', '#6b4732', '#6b5344', .014);
        shape('M.32-.74 Q.24-.88 .34-.98 M.50-.72 Q.42-.86 .52-.98', null, 'rgba(255,252,246,0.85)', .018);
    } else if (kind === 'olive_branch') {
        shape('M0 0 Q.38-.36 .88-.88', null, '#5a6b54', .022);
        const leaves = [
            'M.22-.24 C.08-.34 .06-.52 .20-.54 C.30-.48 .30-.32 .22-.24 Z',
            'M.28-.26 C.38-.40 .56-.42 .58-.28 C.52-.18 .36-.18 .28-.26 Z',
            'M.44-.46 C.30-.56 .28-.74 .42-.76 C.52-.70 .52-.54 .44-.46 Z',
            'M.50-.48 C.60-.62 .78-.64 .80-.50 C.74-.40 .58-.40 .50-.48 Z',
            'M.70-.72 C.66-.90 .82-1.02 .92-.92 C.90-.76 .78-.70 .70-.72 Z',
        ];
        for (const ld of leaves) {
            shape(ld, '#8a9a86', '#4f5e4a', .014);
        }
    } else if (kind === 'crimson_laser_wand') {
        // 🔥 绯红发光光笔 (FB 1673652004204160 同款：左下白黄炽亮接触星芒 + 35°通透霓虹绯红光束笔杆 + 右上晶亮小白光球尾尖)
        ctx.save();
        const x1 = 0.74, y1 = -1.06;
        // 1) 外层宽绯红霓虹光晕
        ctx.strokeStyle = 'rgba(255, 22, 46, 0.28)';
        ctx.lineWidth = 0.24;
        ctx.beginPath();
        ctx.moveTo(0.02, -0.02);
        ctx.lineTo(x1, y1);
        ctx.stroke();

        // 2) 中层炽烈激光红辉光
        ctx.strokeStyle = 'rgba(255, 36, 58, 0.68)';
        ctx.lineWidth = 0.115;
        ctx.beginPath();
        ctx.moveTo(0.02, -0.02);
        ctx.lineTo(x1, y1);
        ctx.stroke();

        // 3) 笔杆主体：底部暖橙红 -> 中段烈焰绯红 -> 上段高亮玫瑰红
        const shaftGrad = _holidayLinGrad(ctx, 0, 0, x1, y1, [
            [0, '#FF6A1A'],
            [0.28, '#FF1E38'],
            [0.82, '#FF1744'],
            [1, '#FF5277'],
        ], '#FF1E38');
        ctx.strokeStyle = shaftGrad;
        ctx.lineWidth = 0.058;
        ctx.beginPath();
        ctx.moveTo(0.01, -0.01);
        ctx.lineTo(x1, y1);
        ctx.stroke();

        // 4) 笔杆白粉炽热内芯高光
        ctx.strokeStyle = 'rgba(255, 236, 238, 0.92)';
        ctx.lineWidth = 0.022;
        ctx.beginPath();
        ctx.moveTo(0.02, -0.02);
        ctx.lineTo(x1 * 0.96, y1 * 0.96);
        ctx.stroke();

        // 5) 左下笔尖接触点：白黄暖橙星芒（贴紧正在书写的字母）
        const nibGlow = _holidayRadGrad(ctx, 0, 0, 0, 0, 0, 0.20, [
            [0, 'rgba(255, 255, 255, 1)'],
            [0.28, 'rgba(255, 238, 130, 0.95)'],
            [0.62, 'rgba(255, 82, 24, 0.48)'],
            [1, 'rgba(255, 24, 48, 0)'],
        ], '#FFF3A0');
        ctx.fillStyle = nibGlow;
        ctx.beginPath();
        ctx.arc(0, 0, 0.20, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(0, 0, 0.044, 0, Math.PI * 2);
        ctx.fill();

        // 6) 右上笔尾晶亮小白光球
        const tailGlow = _holidayRadGrad(ctx, x1, y1, 0, x1, y1, 0.19, [
            [0, 'rgba(255, 255, 255, 1)'],
            [0.34, 'rgba(255, 224, 230, 0.92)'],
            [0.68, 'rgba(255, 42, 74, 0.34)'],
            [1, 'rgba(255, 24, 48, 0)'],
        ], '#FFFFFF');
        ctx.fillStyle = tailGlow;
        ctx.beginPath();
        ctx.arc(x1, y1, 0.19, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(x1, y1, 0.052, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    } else if (kind === 'santa_hat') {
        // 🎅 圣诞帽游标 (FB 1341539294764375 同款：独立微斜绒边圣诞红帽，左沿贴齐当前字尾不遮字)
        ctx.save();
        ctx.translate(0.32, -0.22);
        ctx.rotate(-0.24);
        ctx.scale(1.06, 1.06);
        // 鲜红绒感锥形帽身 + 垂坠帽尖
        shape('M-0.28,0.06 Q-0.18,-0.44 0.14,-0.62 Q0.36,-0.70 0.48,-0.46 Q0.34,-0.46 0.24,-0.28 Q0.24,-0.08 0.28,0.06 Z', '#E11D48', '#450A0A', 0.024);
        // 左侧丝绒受光高光折痕
        shape('M-0.17,-0.02 Q-0.08,-0.34 0.12,-0.50 Q0.02,-0.28 -0.05,-0.02 Z', 'rgba(255,255,255,0.28)', null, 0);
        // 帽尖洁白蓬松大毛球
        ctx.fillStyle = '#FFFDF9';
        ctx.strokeStyle = '#7F1D1D';
        ctx.lineWidth = 0.020;
        ctx.beginPath();
        ctx.arc(0.49, -0.45, 0.125, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.92)';
        ctx.beginPath();
        ctx.arc(0.45, -0.49, 0.048, 0, Math.PI * 2);
        ctx.fill();
        // 底部弧形蓬松白绒帽檐（云朵扇贝感）
        shape('M-0.34,0.02 Q-0.36,0.18 -0.22,0.18 Q-0.10,0.22 0.0,0.19 Q0.12,0.22 0.24,0.18 Q0.36,0.18 0.34,0.02 Q0.16,-0.05 0.0,-0.04 Q-0.16,-0.05 -0.34,0.02 Z', '#FFFDF9', '#7F1D1D', 0.022);
        ctx.restore();
    } else {
        // 🪶 默认复古羽毛笔 (quill)
        shape('M.05-.07 C.2-.48 .23-.87 .54-1.15 C.66-1.32 .82-1.4 .97-1.44 C1.04-1.02 .81-.55 .43-.3 Z', '#eee8d9', '#7e7264', .018);
        shape('M.08-.1 Q.43-.54 .91-1.36', null, '#a78d61', .027);
        for (let i = 0; i < 6; i++) {
            const a = .22 + i * .09, b = -.34 - i * .145;
            shape(`M${a} ${b} l-.035 -.18 M${a} ${b} l.19 -.025`, null, '#baa98b', .01);
        }
        shape('M0 0 L.04-.19 L.17-.13 Z', '#c99c47', '#71572f', .012);
        shape('M0 0 L.11-.16', null, '#30291f', .012);
    }
}

const CLASSIC_TIP_DIRECT_SET = new Set([
    'quill', 'rose', 'fountain_pen', 'brush', 'pencil', 'sparkle_wand',
    'butterfly', 'candle_flame', 'dove', 'heart', 'leaf', 'sakura',
    'crown', 'music_note', 'cross_light', 'feather_gold',
    'candy_cane', 'christmas_tree', 'holly_berry', 'snowflake_wand', 'santa_feather', 'santa_hat',
    'us_flag_shield', 'purple_heart_medal', 'bald_eagle_crest', 'veteran_poppy', 'military_dog_tag',
    'maple_leaf', 'wheat_stalk', 'acorn', 'minimal_pumpkin', 'warm_mug', 'olive_branch', 'crimson_laser_wand',
]);

// The origin is the writing tip. Size/rotation always pivot around that point.
function drawSpeechWritingTip(ctx, kind, x, y, size, angle, time = 0) {
    const t = Number(time) || 0;
    ctx.save();
    ctx.translate(x, y);
    const liveTilt = (t > 0 && (kind === 'pencil' || kind === 'quill' || kind === 'fountain_pen' || kind === 'brush' || kind === 'crimson_laser_wand'))
        ? Math.sin(t * 9.5) * 2.5
        : 0;
    ctx.rotate((angle + liveTilt) * Math.PI / 180);
    ctx.scale(size, size);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (CLASSIC_TIP_DIRECT_SET.has(kind)) {
        _drawClassicWritingTipLocal(ctx, kind);
    } else if (HOLIDAY_ICON_SET.has(kind)) {
        const isMorphBadge = kind.startsWith('morph_');
        const isWideBadge = kind.startsWith('nye_') || kind.startsWith('lux_') || kind.startsWith('warn_');
        if (isMorphBadge) {
            drawHolidayStickerIcon(ctx, kind, 0.82, -0.82, 0.72, { angleDeg: 0, time: t });
        } else {
            drawHolidayStickerIcon(ctx, kind, isWideBadge ? 0.64 : 0.44, isWideBadge ? -0.56 : -0.46, isWideBadge ? 0.90 : 0.94, { angleDeg: 0, time: t });
        }
    } else {
        _drawClassicWritingTipLocal(ctx, 'quill');
    }
    ctx.restore();
}
if (typeof window !== 'undefined') {
    window.drawSpeechWritingTip = drawSpeechWritingTip;
}

function getWritingSentenceSpans(text) {
    const spans=[];
    for (const line of text.matchAll(/[^\n]+(?:\n|$)|\n/g)) {
        const parts = typeof Intl.Segmenter === 'function'
            ? Array.from(new Intl.Segmenter(undefined,{granularity:'sentence'}).segment(line[0]),p=>({text:p.segment,index:p.index}))
            : Array.from(line[0].matchAll(/[^.!?。！？]+(?:[.!?。！？]+|$)/g),p=>({text:p[0],index:p.index}));
        for(const part of parts)if(part.text.trim())spans.push({text:part.text,startIndex:line.index+part.index,endIndex:line.index+part.index+part.text.length});
    }
    const joined=[];
    for(const span of spans){const previous=joined.at(-1);if(previous && /^\s*\d+[.)、]\s*$/u.test(previous.text)){joined[joined.length-1]={...span,text:previous.text+span.text,startIndex:previous.startIndex};}else joined.push(span);}
    return joined;
}
function getSentenceWritingTokens(seg,text,syncSpeech) {
    const tokens=getSpeechWritingTokens(seg,text,syncSpeech);
    let offset=0;const indexed=tokens.map(t=>{const item={...t,index:offset};offset+=t.text.length;return item;});
    for(const sentence of getWritingSentenceSpans(text)) {
        const group=indexed.filter(t=>t.index>=sentence.startIndex&&t.index<sentence.endIndex);
        const spoken=group.filter(t=>!/^[\s\p{P}]+$/u.test(t.text));
        const first=spoken[0]||group[0],last=spoken[spoken.length-1]||group[group.length-1];
        if(!first||!last)continue;
        const start=first.start,end=last.end;
        for(const tok of group){tok.start=start;tok.end=end;tok._sentenceToken=true;}
    }
    return indexed;
}
function mergeWritingSentenceCues(segments) {
    let text='',tokens=[];
    for(const seg of segments){if(text){text+=' ';tokens.push({text:' ',start:tokens.at(-1)?.end||0,end:tokens.at(-1)?.end||0});}const value=String(seg.edited_text??seg.text??'');text+=value;tokens.push(...getSpeechWritingTokens(seg,value,true));}
    let index=0;const indexed=tokens.map(t=>{const v={...t,index};index+=t.text.length;return v;});
    const spans=getWritingSentenceSpans(text),merged=[];
    for(const span of spans){if(merged.length&&/^\s*\d+[.)、]\s*$/u.test(merged.at(-1).text)){const previous=merged.pop();merged.push({...span,text:previous.text+span.text,startIndex:previous.startIndex});}else merged.push(span);}
    return merged.map(span=>{const chars=indexed.filter(t=>t.index>=span.startIndex&&t.index<span.endIndex);const spoken=chars.filter(t=>/[\p{L}\p{N}]/u.test(t.text));return {text:span.text,start:spoken[0]?.start??chars[0]?.start??0,end:spoken.at(-1)?.end??chars.at(-1)?.end??0,words:chars.map(t=>({word:t.text,start:t.start,end:t.end}))};});
}
function getSplitWritingParts(segments,s,originalScript='') {
    const normalize=t=>String(t||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}\p{M}]/gu,'');
    const texts=segments.map(seg=>String(seg.edited_text??seg.text??''));
    const joined=texts.join(' ');
    const spoken=texts.map(normalize).join('');
    const scriptSentence=getWritingSentenceSpans(String(originalScript||''))[0]?.text.trim();
    const custom=s.fullpage_typewriter_title_auto===false?String(s.fullpage_typewriter_title_text??'').trim():null;
    // A sentence can span arbitrary SRT cues. Prefer the complete recording script,
    // and accept a custom heading as the boundary only if it matches spoken words.
    const matchingCustom=custom&&spoken.startsWith(normalize(custom))&&normalize(custom);
    const matchingScript=scriptSentence&&spoken.startsWith(normalize(scriptSentence))&&normalize(scriptSentence);
    const autoTitle=matchingScript?scriptSentence:(getWritingSentenceSpans(joined)[0]?.text.trim()||'');
    const boundary=matchingCustom||matchingScript||normalize(autoTitle);
    if(!boundary)return {title:[],body:segments.map(x=>({...x})),titleEnd:0};
    let consumed=0,titleEnd=0,titleStart=null;const titleWords=[],body=[];
    segments.forEach((seg,index)=>{
        const text=texts[index],timed=getSpeechWritingTokens(seg,text,s.fullpage_typewriter_speech_sync!==false);
        let cut=0,offset=0;
        for(const token of timed){
            if(consumed<boundary.length){
                consumed+=normalize(token.text).length;cut=offset+token.text.length;
                if(normalize(token.text)){titleStart??=token.start;titleEnd=token.end;}
            }else if(cut&&/^[\s\p{P}]+$/u.test(token.text)){cut=offset+token.text.length;}
            else break;
            offset+=token.text.length;
        }
        const titleChars=normalize(text.slice(0,cut)).length;let wordChars=0,wordCut=0;
        for(const word of seg.words||[]){wordChars+=normalize(word.word??word.text).length;if(wordChars<=titleChars)wordCut++;else break;}
        titleWords.push(...(seg.words||[]).slice(0,wordCut).map(w=>({...w})));
        const rest=text.slice(cut).trimStart();
        if(rest){const remainingTokens=getSpeechWritingTokens(seg,text,true);let off=0;const first=remainingTokens.find(t=>{const hit=off>=cut&&normalize(t.text);off+=t.text.length;return hit;});
            body.push({...seg,text:rest,edited_text:rest,start:Math.max(Number(seg.start)||0,cut?(first?.start??titleEnd):Number(seg.start)||0),words:seg.words?.slice(wordCut).map(w=>({...w})),_writingSourceIndex:index,_writingPrefix:text.slice(0,text.length-rest.length)});
        }
    });
    const titleText=custom===null?autoTitle:custom;
    const title=[{text:titleText,edited_text:titleText,start:titleStart??0,end:titleEnd,words:titleWords}];
    const shift=(list,amount)=>list.map(seg=>({...seg,start:Number(seg.start)+amount,end:Number(seg.end)+amount,words:seg.words?.map(w=>({...w,start:Number(w.start)+amount,end:Number(w.end)+amount}))}));
    const titleDelay=Number(s.fullpage_typewriter_title_delay)||0;
    // Automatic mode uses SRT times directly. Old manual offsets must not
    // make the narration drift after enabling the repaired sequential mode.
    const automatic=s.fullpage_typewriter_auto_sequence!==false;
    const shiftedBody=shift(body,automatic?0:Number(s.fullpage_typewriter_body_delay)||0);
    const gate=titleEnd+titleDelay;
    if(automatic)for(const seg of shiftedBody){seg.start=Math.max(seg.start,gate);seg.end=Math.max(seg.end,seg.start);if(seg.words)seg.words=seg.words.map(w=>({...w,start:Math.max(w.start,gate),end:Math.max(w.end,gate)}));}
    return {title:shift(title,titleDelay),body:shiftedBody,titleEnd:gate};
}

function getWritingVisualStyle(style) {
    if(!style?.fullpage_typewriter || style.fullpage_typewriter_keep_background===false)return style;
    return {...style,global_mask_enabled:false,ambient_lighting_enabled:false,ambient_glow_enabled:false};
}
class ReelsCanvasRenderer {
    constructor(canvas) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this._seCache = { key: null, img: null }; // stroke expand cache
        this._ambientLightingLayer = null;
    }

    async _loadWritingCursorGif(source,entry) {
        if(typeof ImageDecoder==='undefined')throw new Error('当前软件无法解码 GIF 动画。');
        const data=window.electronAPI.readWritingCursorImage(source);
        const decoder=new ImageDecoder({data:new Uint8Array(data),type:'image/gif',preferAnimation:true});
        const frames=[];let duration=0;
        try {
            await decoder.tracks.ready;
            await decoder.completed;
            const count=decoder.tracks.selectedTrack?.frameCount||0;
            for(let i=0;i<count;i++) {
                const {image}=await decoder.decode({frameIndex:i});
                try {
                    const canvas=document.createElement('canvas');
                    const scale=Math.min(1,512/Math.max(image.displayWidth,image.displayHeight));
                    canvas.width=Math.max(1,Math.round(image.displayWidth*scale));
                    canvas.height=Math.max(1,Math.round(image.displayHeight*scale));
                    canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
                    duration+=image.duration>0?image.duration/1000000:.1;
                    frames.push({image:canvas,end:duration});
                } finally {image.close();}
            }
            if(!frames.length)throw new Error('GIF 没有可读取的画面，请重新上传。');
            entry.frames=frames;entry.duration=duration;entry.image=frames[0].image;
            window.reelsRefreshSpeechWritingPreview?.();
            return entry.image;
        } finally {decoder.close();}
    }

    _getWritingCursorImage(source) {
        if(!source)return null;
        this._writingCursorImages ||= new Map();
        if(this._writingCursorImages.has(source))return this._writingCursorImages.get(source);
        const entry={image:null,error:null,promise:null};
        this._writingCursorImages.set(source,entry);
        if(/\.gif(?:[?#]|$)/i.test(source)) {
            entry.promise=this._loadWritingCursorGif(source,entry).catch(error=>{entry.error=error;throw error;});
            entry.promise.catch(()=>{});
            return entry;
        }
        entry.promise=new Promise((resolve,reject)=>{
            const img=new Image();
            img.onload=()=>{entry.image=img;resolve(img);window.reelsRefreshSpeechWritingPreview?.();};
            img.onerror=()=>{entry.error=new Error('无法加载出字图片，请重新上传。');reject(entry.error);};
            img.src=window.electronAPI?.toFileUrl?.(source)||source;
        });
        entry.promise.catch(()=>{});
        return entry;
    }
    async prepareWritingCursorImage(style) {
        if(style?.fullpage_typewriter_cursor_kind!=='image')return;
        const source=style.fullpage_typewriter_cursor_image;
        if(!source)throw new Error('请先上传出字图片。');
        await this._getWritingCursorImage(source).promise;
    }
    _drawWritingCursorImage(ctx,style,x,y,size,angle,currentTime=0) {
        const entry=this._getWritingCursorImage(style.fullpage_typewriter_cursor_image);
        let img=entry?.image;
        if(entry?.frames?.length) {
            const t=Math.max(0,Number(currentTime)||0)%entry.duration;
            img=(entry.frames.find(frame=>t<frame.end)||entry.frames[entry.frames.length-1]).image;
        }
        if(!img)return;
        const iw=img.naturalWidth||img.width,ih=img.naturalHeight||img.height;
        if(!iw||!ih)return;
        const factor=size/Math.max(iw,ih),w=iw*factor,h=ih*factor;
        const ax=Math.max(0,Math.min(100,Number(style.fullpage_typewriter_cursor_image_anchor_x??50)))/100;
        const ay=Math.max(0,Math.min(100,Number(style.fullpage_typewriter_cursor_image_anchor_y??50)))/100;
        ctx.save();ctx.translate(x,y);ctx.rotate(angle*Math.PI/180);
        ctx.drawImage(img,-w*ax,-h*ay,w,h);ctx.restore();
    }

    setContextSegments(segments, originalScript = '') {
        const segLen = Array.isArray(segments) ? segments.length : 0;
        const firstSeg = segLen > 0 ? segments[0] : null;
        const lastSeg = segLen > 0 ? segments[segLen - 1] : null;
        if (
            this._rawContextSegmentsRef === segments &&
            this._rawContextSegmentsLen === segLen &&
            this._rawContextFirstSeg === firstSeg &&
            this._rawContextLastSeg === lastSeg &&
            this._writingOriginalScript === originalScript &&
            Array.isArray(this._contextSegments)
        ) {
            return;
        }
        this._rawContextSegmentsRef = segments;
        this._rawContextSegmentsLen = segLen;
        this._rawContextFirstSeg = firstSeg;
        this._rawContextLastSeg = lastSeg;
        this._writingOriginalScript = originalScript;
        this._contextSegments = repairCollapsedWritingSegments(segments || []);
    }

    // 环境光的暗部调色（电影级暗角过渡）：支持暗部颜色、暗部强度、中心暗度与暗角范围实时调节
    renderAmbientLightingBase(style, videoW, videoH) {
        const isEnabled = Boolean(style?.ambient_lighting_enabled);
        if (!isEnabled) return;
        const ctx = this.ctx;
        const outerOpacity = Math.max(0, Math.min(1, Number(style.ambient_dark_opacity ?? .70)));
        const centerOpacity = Math.max(0, Math.min(1, Number(style.ambient_dark_center_opacity ?? .20)));
        if (outerOpacity <= 0.005 && centerOpacity <= 0.005) return;
        
        const darkColor = style.ambient_dark_color || '#000000';
        const hex = String(darkColor).replace('#', '');
        const rVal = parseInt(hex.slice(0, 2), 16) || 0;
        const gVal = parseInt(hex.slice(2, 4), 16) || 0;
        const bVal = parseInt(hex.slice(4, 6), 16) || 0;

        const darkRadiusRatio = Math.max(0.1, Math.min(2.0, Number(style.ambient_dark_radius ?? 0.8)));
        const posY = style.pos_y != null ? style.pos_y : 0.5;
        const centerX = videoW / 2;
        const centerY = videoH * posY;
        const innerR = videoW * (darkRadiusRatio * 0.15);
        const outerR = videoW * (darkRadiusRatio * 0.95);

        // Render the dark environment on its own layer.  This lets the active
        // light aperture lower the *dark layer's* alpha rather than merely
        // painting a brighter colour over a blackened background.
        const layer = this._getAmbientLightingLayer(videoW, videoH);
        if (!layer) return this._renderAmbientLightingDirect(ctx, centerX, centerY, innerR, outerR,
            rVal, gVal, bVal, centerOpacity, outerOpacity, videoW, videoH);
        const layerCtx = layer.getContext('2d');
        layerCtx.clearRect(0, 0, videoW, videoH);
        layerCtx.globalCompositeOperation = 'source-over';
        const vigGrad = layerCtx.createRadialGradient(centerX, centerY, innerR, centerX, centerY, outerR);
        vigGrad.addColorStop(0, `rgba(${rVal}, ${gVal}, ${bVal}, ${centerOpacity.toFixed(3)})`);
        vigGrad.addColorStop(0.35, `rgba(${rVal}, ${gVal}, ${bVal}, ${(centerOpacity + (outerOpacity - centerOpacity) * 0.45).toFixed(3)})`);
        vigGrad.addColorStop(0.70, `rgba(${rVal}, ${gVal}, ${bVal}, ${(centerOpacity + (outerOpacity - centerOpacity) * 0.82).toFixed(3)})`);
        vigGrad.addColorStop(1, `rgba(${rVal}, ${gVal}, ${bVal}, ${outerOpacity.toFixed(3)})`);
        layerCtx.fillStyle = vigGrad;
        layerCtx.fillRect(0, 0, videoW, videoH);

        // The aperture uses the same radius and intensity controls as the
        // optical glow.  At the centre, glow opacity directly determines how
        // much of the dark environment is removed; it smoothly returns to the
        // configured vignette at the edge of the glow range.
        if (style?.ambient_glow_enabled) {
            const glowRadius = Math.max(60, Number(style.ambient_glow_radius) || 360) * 1.35;
            const glowOpacity = Math.max(0, Math.min(1, Number(style.ambient_glow_opacity ?? .55)));
            if (glowOpacity > 0.005) {
                layerCtx.save();
                layerCtx.globalCompositeOperation = 'destination-out';
                const aperture = layerCtx.createRadialGradient(centerX, centerY, 0, centerX, centerY, glowRadius);
                aperture.addColorStop(0, `rgba(0, 0, 0, ${glowOpacity.toFixed(3)})`);
                aperture.addColorStop(0.30, `rgba(0, 0, 0, ${(glowOpacity * .82).toFixed(3)})`);
                aperture.addColorStop(0.65, `rgba(0, 0, 0, ${(glowOpacity * .35).toFixed(3)})`);
                aperture.addColorStop(1, 'rgba(0, 0, 0, 0)');
                layerCtx.fillStyle = aperture;
                layerCtx.fillRect(centerX - glowRadius, centerY - glowRadius, glowRadius * 2, glowRadius * 2);
                layerCtx.restore();
            }
        }

        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        ctx.drawImage(layer, 0, 0, videoW, videoH);
        ctx.restore();
    }

    _getAmbientLightingLayer(width, height) {
        if (typeof document === 'undefined') return null;
        if (!this._ambientLightingLayer) this._ambientLightingLayer = document.createElement('canvas');
        if (this._ambientLightingLayer.width !== width || this._ambientLightingLayer.height !== height) {
            this._ambientLightingLayer.width = width;
            this._ambientLightingLayer.height = height;
        }
        return this._ambientLightingLayer;
    }

    _getAmbientGlowLayer(width, height) {
        if (typeof document === 'undefined') return null;
        if (!this._ambientGlowLayer) this._ambientGlowLayer = document.createElement('canvas');
        if (this._ambientGlowLayer.width !== width || this._ambientGlowLayer.height !== height) {
            this._ambientGlowLayer.width = width;
            this._ambientGlowLayer.height = height;
        }
        return this._ambientGlowLayer;
    }

    /**
     * 物理限幅统一光学大辉光渲染（防止多词叠加 + lighter 线性相加导致画面过曝死白）
     * 原理：
     * 1. 所有已朗读词的辉光发射点先汇入同一张离屏缓冲，使用自限幅 screen 融合并按词数做能量归一化
     *    (1 / N^0.55) + 大半径柔化衰减，避免 6~12 个词的 650px 光斑线性叠加出 600%+ 死白曝光；
     * 2. 合成到主视频画布时，对默认 lighter/linear-dodge 启用电影级高光滚降（screen 主辉光 +
     *    微弱 soft-light 暖色渗透），暗部通透明亮、亮部自然柔和绝不裁剪过曝。
     */
    _renderAmbientGlowUnified(ctx, s, orbs, videoW, videoH) {
        if (!Array.isArray(orbs) || orbs.length === 0) return;
        const ambColor = s.ambient_glow_color || s.color_high || '#FFE600';
        const rawRadius = Number(s.ambient_glow_radius) || 360;
        const baseRadius = Math.max(60, Math.min(900, rawRadius));
        const configuredOpacity = Math.max(0.05, Math.min(1.0, Number(s.ambient_glow_opacity ?? 0.55)));
        const blendOperation = getAmbientGlowCompositeOperation(s);

        const [rVal, gVal, bVal] = this._parseColor(ambColor);
        const coreR = Math.round(rVal + (255 - rVal) * 0.24);
        const coreG = Math.round(gVal + (255 - gVal) * 0.24);
        const coreB = Math.round(bVal + (255 - bVal) * 0.24);

        const orbCount = orbs.length;
        // 多词重叠能量归一化 + 大半径高光保护（避免 400~800px 大半径铺满全屏发白）
        const countAtten = 1 / Math.pow(orbCount, 0.56);
        const radiusTaper = baseRadius > 280
            ? Math.max(0.62, 1 - (baseRadius - 280) / 1350)
            : 1.0;

        const paintOrbsToTarget = (targetCtx, compositeOp, strengthScale) => {
            targetCtx.save();
            targetCtx.globalCompositeOperation = compositeOp;
            const outerR = baseRadius * 1.18;
            const coreRpx = baseRadius * 0.42;
            for (const orb of orbs) {
                const orbBase = Math.max(0, Math.min(1, orb.alpha)) * configuredOpacity * countAtten * radiusTaper * strengthScale;
                if (orbBase <= 0.002) continue;

                // 广域彩色氛围光晕（高色相保真，杜绝发白洗色）
                const outerGrad = targetCtx.createRadialGradient(orb.x, orb.y, 0, orb.x, orb.y, outerR);
                outerGrad.addColorStop(0, `rgba(${rVal}, ${gVal}, ${bVal}, ${Math.min(0.62, orbBase * 0.60).toFixed(3)})`);
                outerGrad.addColorStop(0.28, `rgba(${rVal}, ${gVal}, ${bVal}, ${Math.min(0.38, orbBase * 0.34).toFixed(3)})`);
                outerGrad.addColorStop(0.62, `rgba(${rVal}, ${gVal}, ${bVal}, ${Math.min(0.14, orbBase * 0.11).toFixed(3)})`);
                outerGrad.addColorStop(1, `rgba(${rVal}, ${gVal}, ${bVal}, 0)`);
                targetCtx.fillStyle = outerGrad;
                targetCtx.fillRect(orb.x - outerR, orb.y - outerR, outerR * 2, outerR * 2);

                // 贴近文字的柔美光学内核（低峰值高光滚降，不烧穿底图）
                const innerGrad = targetCtx.createRadialGradient(orb.x, orb.y, 0, orb.x, orb.y, coreRpx);
                innerGrad.addColorStop(0, `rgba(${coreR}, ${coreG}, ${coreB}, ${Math.min(0.30, orbBase * 0.28).toFixed(3)})`);
                innerGrad.addColorStop(0.50, `rgba(${rVal}, ${gVal}, ${bVal}, ${Math.min(0.12, orbBase * 0.10).toFixed(3)})`);
                innerGrad.addColorStop(1, `rgba(${rVal}, ${gVal}, ${bVal}, 0)`);
                targetCtx.fillStyle = innerGrad;
                targetCtx.fillRect(orb.x - coreRpx, orb.y - coreRpx, coreRpx * 2, coreRpx * 2);
            }
            targetCtx.restore();
        };

        const layer = this._getAmbientGlowLayer(videoW, videoH);
        const layerCtx = layer && typeof layer.getContext === 'function' ? layer.getContext('2d') : null;
        const canUseOffscreen = Boolean(
            layer && layerCtx
            && typeof layerCtx.clearRect === 'function'
            && typeof layerCtx.createRadialGradient === 'function'
            && typeof ctx.drawImage === 'function'
        );

        if (canUseOffscreen) {
            layerCtx.clearRect(0, 0, videoW, videoH);
            // 离屏缓冲使用 screen 自限幅累积，无论多少个词重叠都绝不会线性溢出超过 1.0
            paintOrbsToTarget(layerCtx, 'screen', 1.0);

            ctx.save();
            if (blendOperation === 'lighter') {
                // 电影级高光安全滤色：暗部如 linear-dodge 般通透明亮，亮部平滑滚降绝不过曝死白
                ctx.globalCompositeOperation = 'screen';
                ctx.globalAlpha = Math.min(0.86, 0.36 + configuredOpacity * 0.50);
                ctx.drawImage(layer, 0, 0, videoW, videoH);

                // 轻柔色彩渗透层，增强氛围饱和度且不抬爆高光
                ctx.globalCompositeOperation = 'soft-light';
                ctx.globalAlpha = Math.min(0.24, configuredOpacity * 0.24);
                ctx.drawImage(layer, 0, 0, videoW, videoH);
            } else {
                ctx.globalCompositeOperation = blendOperation;
                ctx.globalAlpha = Math.min(0.88, 0.32 + configuredOpacity * 0.56);
                ctx.drawImage(layer, 0, 0, videoW, videoH);
            }
            ctx.restore();
            return;
        }

        // 无离屏画布环境回退：同样采用高光安全 screen 与词数归一化
        const safeOp = blendOperation === 'lighter' ? 'screen' : blendOperation;
        paintOrbsToTarget(ctx, safeOp, 0.85);
    }

    dispose() {
        const shrinkCanvas = (c) => {
            if (!c || typeof c !== 'object') return;
            if (typeof HTMLCanvasElement !== 'undefined' && !(c instanceof HTMLCanvasElement)) return;
            try { c.width = 0; c.height = 0; } catch (_) {}
        };
        shrinkCanvas(this._ambientLightingLayer);
        this._ambientLightingLayer = null;
        shrinkCanvas(this._ambientGlowLayer);
        this._ambientGlowLayer = null;
        shrinkCanvas(this._writingCursorMeasureCanvas);
        this._writingCursorMeasureCanvas = null;
        if (this._writingCursorImages instanceof Map) {
            for (const entry of this._writingCursorImages.values()) {
                if (Array.isArray(entry?.frames)) {
                    for (const f of entry.frames) shrinkCanvas(f?.image);
                    entry.frames = null;
                }
                if (entry?.image && typeof entry.image === 'object') {
                    shrinkCanvas(entry.image);
                    try { if ('src' in entry.image) entry.image.src = ''; } catch (_) {}
                    entry.image = null;
                }
            }
            this._writingCursorImages.clear();
        }
        if (this._seCache) this._seCache = { key: null, img: null };
        this._contextSegments = null;
        this._rawContextSegmentsRef = null;
    }

    _renderAmbientLightingDirect(ctx, centerX, centerY, innerR, outerR,
        rVal, gVal, bVal, centerOpacity, outerOpacity, videoW, videoH) {
        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        const vigGrad = ctx.createRadialGradient(centerX, centerY, innerR, centerX, centerY, outerR);
        vigGrad.addColorStop(0, `rgba(${rVal}, ${gVal}, ${bVal}, ${centerOpacity.toFixed(3)})`);
        vigGrad.addColorStop(0.35, `rgba(${rVal}, ${gVal}, ${bVal}, ${(centerOpacity + (outerOpacity - centerOpacity) * 0.45).toFixed(3)})`);
        vigGrad.addColorStop(0.70, `rgba(${rVal}, ${gVal}, ${bVal}, ${(centerOpacity + (outerOpacity - centerOpacity) * 0.82).toFixed(3)})`);
        vigGrad.addColorStop(1, `rgba(${rVal}, ${gVal}, ${bVal}, ${outerOpacity.toFixed(3)})`);
        ctx.fillStyle = vigGrad;
        ctx.fillRect(0, 0, videoW, videoH);
        ctx.restore();
    }

    /**
     * 主渲染入口
     */
    renderSubtitle(style, segment, currentTime, videoW, videoH, _isSubCall = false, _skipKineticBackdrop = false) {
        if (!segment) return;
        const ctx = this.ctx;
        const s = {
            ...(style || {}),
            ...(segment.style_override || segment.subtitle_style || {})
        };
        // 最后一遍文字清晰层：环境光已经全部叠完，不能再参与光的混合。
        if (style?._ambient_text_final_pass) s.ambient_glow_enabled = false;
        const rawSegmentText = segment.edited_text || segment.text || '';
        const segmentText = this._applyTextTransform(rawSegmentText, s);
        const textDirection = (typeof ReelsTextDirection !== 'undefined')
            ? ReelsTextDirection.resolve(s.text_direction, segmentText)
            : 'ltr';
        ctx.direction = textDirection;
        ctx.textAlign = 'left';

        if (!_isSubCall && s.mixed_layout && s.mixed_layout !== 'none') {
            this._renderMixedLayout(s, segment, currentTime, videoW, videoH);
            return;
        }

        if (!_isSubCall && s.fullpage_typewriter) {
            this._renderFullpageTypewriter(s, currentTime, videoW, videoH);
            return;
        }

        if (!_isSubCall && s.anim_in_type === 'scatter_pop') {
            this._renderScatterPop(s, segment, currentTime, videoW, videoH);
            return;
        }

        if (!_isSubCall && s.anim_in_type === 'word_random_position') {
            this._renderWordRandomPosition(s, segment, currentTime, videoW, videoH);
            return;
        }

        if (!_isSubCall && s.anim_in_type === 'kinetic_glow_stack') {
            if (!_skipKineticBackdrop) {
                this.renderKineticGlowBackdrop(s, videoW, videoH);
            }
            this._renderKineticGlowStack(s, segment, currentTime, videoW, videoH);
            return;
        }

        if (!_isSubCall && s.anim_in_type === 'three_word_focus_stack') {
            this._renderThreeWordFocusStack(s, segment, currentTime, videoW, videoH);
            return;
        }

        if (!_isSubCall && s.anim_in_type === 'rolling_rainbow_karaoke') {
            this._renderRollingRainbowKaraoke(s, segment, currentTime, videoW, videoH);
            return;
        }

        if (!_isSubCall && s.anim_in_type === 'rolling_quill_karaoke') {
            this._renderRollingQuillKaraoke(s, segment, currentTime, videoW, videoH);
            return;
        }

        if (!_isSubCall && s.anim_in_type === 'rolling_word_escalator') {
            this._renderRollingWordEscalator(s, segment, currentTime, videoW, videoH);
            return;
        }

        if (!_isSubCall && s.anim_in_type === 'free_scatter_orbit') {
            this._renderFreeScatterOrbit(s, segment, currentTime, videoW, videoH);
            return;
        }

        const text = segmentText;
        if (!text.trim()) return;

        const segStart = segment.start || 0;
        const segEnd = segment.end || 0;
        
        // Context interception for Scrolling Mode (teleprompter-style)
        if (!_isSubCall && s.scrolling_mode && this._contextSegments && this._contextSegments.length > 1) {
            // Find which segment is active
            let activeIdx = -1;
            for (let si = 0; si < this._contextSegments.length; si++) {
                const seg = this._contextSegments[si];
                if (currentTime >= seg.start && currentTime <= seg.end) {
                    activeIdx = si;
                    break;
                }
            }
            if (activeIdx === -1) {
                for (let si = 0; si < this._contextSegments.length; si++) {
                    if (this._contextSegments[si].start > currentTime) {
                        activeIdx = Math.max(0, si - 1);
                        break;
                    }
                }
                if (activeIdx === -1) activeIdx = this._contextSegments.length - 1;
            }

            const activeSeg = this._contextSegments[activeIdx];
            const fontSize = s.fontsize || 60;
            // Gap between lines: generous spacing for readability
            const extraLineSpacing = Number.isFinite(Number(s.line_spacing)) ? Number(s.line_spacing) : 0;
            const gap = Math.max(Math.round(fontSize * 0.55), fontSize * 1.65 + extraLineSpacing);

            // Smooth transition when switching lines
            const transDur = 0.30;
            let scrollAnim = 0;
            if (currentTime >= activeSeg.start && currentTime < activeSeg.start + transDur && activeIdx > 0) {
                const t = (currentTime - activeSeg.start) / transDur;
                const ease = 1 - Math.pow(1 - t, 3);
                scrollAnim = (1 - ease);
            }
            const centerIdx = activeIdx - scrollAnim;

            const visibleLines = s.scrolling_visible_lines || 5;
            const halfVisible = visibleLines / 2;
            const contextOpacity = s.scrolling_opacity_context ?? 0.25;

            for (let si = 0; si < this._contextSegments.length; si++) {
                const distFromCenter = si - centerIdx;
                if (Math.abs(distFromCenter) > halfVisible + 1) continue;

                const yOffset = distFromCenter * gap;
                const absDist = Math.abs(distFromCenter);

                // Opacity
                let lineAlpha = 1.0;
                if (absDist > 0.5) {
                    lineAlpha = contextOpacity;
                    if (absDist > halfVisible - 0.5) {
                        lineAlpha *= Math.max(0, 1.0 - (absDist - (halfVisible - 0.5)));
                    }
                }
                if (lineAlpha <= 0.01) continue;

                const targetSeg = this._contextSegments[si];
                const targetStyle = { ...s };
                targetStyle.scrolling_mode = false;

                // Determine render time and highlight state
                const isPast = currentTime > targetSeg.end;
                const isFuture = currentTime < targetSeg.start;
                const isPlaying = !isPast && !isFuture;
                let renderTime;
                if (isPlaying) {
                    renderTime = currentTime;
                } else if (isPast) {
                    // Already read: plain text, no highlight
                    renderTime = targetSeg.start;
                    targetStyle.karaoke_highlight = false;
                    targetStyle.color_high = targetStyle.color_text || '#FFFFFF';
                } else {
                    // Future: show static, no highlight
                    renderTime = targetSeg.start;
                    targetStyle.karaoke_highlight = false;
                    targetStyle.color_high = targetStyle.color_text || '#FFFFFF';
                }

                // Scrolling mode: disable ALL animations — scroll handles transitions
                targetStyle.anim_in_type = 'none';
                targetStyle.anim_out_type = 'none';
                targetStyle.dynamic_box = Boolean(s.dynamic_box && isPlaying);
                targetStyle.ph_row_follower_enabled = Boolean(s.ph_row_follower_enabled && isPlaying);
                targetStyle.ph_halo_mask_enabled = Boolean(s.ph_halo_mask_enabled && isPlaying);

                // Apply opacity through style so renderSubtitle respects it
                targetStyle.opacity_text_global = lineAlpha;

                ctx.save();
                ctx.translate(0, yOffset);

                this.renderSubtitle(targetStyle, targetSeg, renderTime, videoW, videoH, true);
                ctx.restore();
            }

            if (s.scrolling_title_text) {
                const titleStyle = { ...s };
                titleStyle.scrolling_mode = false;
                titleStyle.karaoke_highlight = false;
                titleStyle.highlight_enabled = false;
                titleStyle.use_box = false;
                titleStyle.dynamic_box = false;
                titleStyle.anim_in_type = 'none';
                titleStyle.anim_out_type = 'none';
                titleStyle.color_text = s.scrolling_title_color || '#FF2323';
                titleStyle.color_high = s.scrolling_title_color || '#FF2323';
                titleStyle.fontsize = s.scrolling_title_fontsize || Math.round((s.fontsize || 56) * 1.28);
                titleStyle.pos_y = s.scrolling_title_y ?? 0.22;
                titleStyle.opacity_text_global = 1.0;
                const titleSeg = {
                    text: String(s.scrolling_title_text),
                    start: 0,
                    end: 99999,
                    words: []
                };
                ctx.save();
                this.renderSubtitle(titleStyle, titleSeg, currentTime, videoW, videoH, true);
                ctx.restore();
            }
            return;
        }

        const isLineFocus = Boolean(s.active_line_focus_enabled || (s.anim_in_type || 'none') === 'line_focus');
        if (!_isSubCall && isLineFocus && this._contextSegments && this._contextSegments.length > 1) {
            const curTextRaw = String(segment.edited_text || segment.text || '').trim();
            const curWordsRaw = curTextRaw ? curTextRaw.split(/\s+/).filter(Boolean) : [];
            if (curTextRaw && !curTextRaw.includes('\n') && curWordsRaw.length >= 1 && curWordsRaw.length <= 3) {
                const segIdx = this._contextSegments.findIndex(seg =>
                    seg === segment ||
                    (seg.start === segment.start && seg.end === segment.end && (seg.edited_text || seg.text) === (segment.edited_text || segment.text))
                );
                if (segIdx >= 0) {
                    const pairBaseIdx = segIdx - (segIdx % 2);
                    const segA = this._contextSegments[pairBaseIdx];
                    const segB = this._contextSegments[pairBaseIdx + 1];
                    if (segA && segB) {
                        const textA = String(segA.edited_text || segA.text || '').trim();
                        const textB = String(segB.edited_text || segB.text || '').trim();
                        const tokensA = textA ? textA.split(/\s+/).filter(Boolean) : [];
                        const tokensB = textB ? textB.split(/\s+/).filter(Boolean) : [];
                        const gapAB = (Number(segB.start) || 0) - (Number(segA.end) || 0);
                        if (textA && textB && !textA.includes('\n') && !textB.includes('\n') &&
                            tokensA.length <= 3 && tokensB.length <= 3 && gapAB <= 1.5) {
                            const buildSegWords = (segObj, tokens) => {
                                const s0 = Number(segObj.start) || 0;
                                const s1 = Math.max(s0 + 0.001, Number(segObj.end) || (s0 + 1));
                                const dur = s1 - s0;
                                const rawW = Array.isArray(segObj.words) ? segObj.words : [];
                                if (rawW.length === tokens.length && rawW.length > 0) {
                                    return rawW.map((w, i) => ({
                                        word: w?.word ?? w?.text ?? tokens[i],
                                        start: Number.isFinite(Number(w?.start)) ? Number(w.start) : (s0 + dur * (i / tokens.length)),
                                        end: Number.isFinite(Number(w?.end)) ? Number(w.end) : (s0 + dur * ((i + 1) / tokens.length)),
                                    }));
                                }
                                return tokens.map((tok, i) => ({
                                    word: tok,
                                    start: s0 + dur * (i / Math.max(1, tokens.length)),
                                    end: s0 + dur * ((i + 1) / Math.max(1, tokens.length)),
                                }));
                            };
                            const combinedText = `${textA}\n${textB}`;
                            const pairedStart = Number(segA.start) || 0;
                            const pairedEnd = Number(segB.end) || 0;
                            if (currentTime < pairedStart || currentTime > pairedEnd) return;
                            const pairedSeg = {
                                ...segment,
                                start: pairedStart,
                                end: pairedEnd,
                                text: combinedText,
                                edited_text: combinedText,
                                words: [...buildSegWords(segA, tokensA), ...buildSegWords(segB, tokensB)],
                            };
                            this.renderSubtitle(style, pairedSeg, currentTime, videoW, videoH, true);
                            return;
                        }
                    }
                }
            }
        }

        // For non-scrolling lines, we only render if active
        if (!_isSubCall && (currentTime < segStart || currentTime > segEnd)) return;

        // 自动迁移已保存的圣诞徽章/挂旗带旧配置，使其居中显示整句短语并按 5 词双行自然切分
        if (['xmas_gingerbread_tag', 'xmas_velvet_gold', 'xmas_pine_snow'].includes(s.box_brush_style)
            && s.anim_in_type === 'typewriter' && s.hide_until_spoken === true) {
            s.hide_until_spoken = false;
            s.unread_opacity = 100;
            s.anim_in_type = 'pop';
            s.anim_in_duration = 0.16;
            if (!s.max_words_per_segment) {
                s.max_words_per_segment = 5;
                s.max_words_per_line = 3;
                s.balanced_two_line_wrap = true;
                s.wrap_width_percent = 66;
                s.wrap_lines = 2;
            }
        }

        // ── 按每屏词数上限 (max_words_per_segment) 与句尾标点自动切分自然短句屏 ──
        const maxWordsPerSeg = Math.max(0, parseInt(s.max_words_per_segment, 10) || 0);
        if (!_isSubCall && maxWordsPerSeg > 0 && (!segment.styled_ranges || segment.styled_ranges.length === 0)) {
            const subSeg = this._resolveSubSegmentByWordLimit(segment, s, currentTime, maxWordsPerSeg);
            if (subSeg && subSeg !== segment) {
                this.renderSubtitle(style, subSeg, currentTime, videoW, videoH, true, _skipKineticBackdrop);
                return;
            }
        }

        // ── 18 款 AE 级动态字幕渲染引擎拦截 (reels-ae-typography.js) ──
        if (!s._bypassAeTypography) {
            const aeMod = _getAeTypographyEngine();
            if (aeMod && typeof aeMod.resolveAeEngine === 'function' && aeMod.resolveAeEngine(s)) {
                if (aeMod.renderAeSubtitle(this, s, segment, currentTime, videoW, videoH)) {
                    return;
                }
            }
        }

        // 【拦截】如果包含富文本样式范围，或启用了自动着色规则，则进入独立的富文本渲染循环，以此保证旧版 0 损耗
        // 自动着色的字符坐标必须与实际绘制的文本一致。字幕经过编辑后
        // edited_text 与 text 可能不同；此前仍以 text 建立范围，会让命中词
        // 后面的富文本切片错位，进而造成该句排版重叠/混乱。
        const renderedText = segmentText;
        const hasManualStyledRanges = Array.isArray(segment.styled_ranges) && segment.styled_ranges.length > 0;
        const hasRichOnlyAutoRule = Array.isArray(s.auto_color_rules) && s.auto_color_rules.some(
            r => r && (r.type === 'number' || r.type === 'english' || (Number(r.fontsize) > 0) || r.italic || r.bg_color)
        );
        const preferAnimatedPhWordEngine = !hasManualStyledRanges && Boolean(
            s.ph_divine_color_enabled || s.ph_halo_mask_enabled || s.ph_row_follower_enabled
            || Number(s.ph_unread_blur_px) > 0 || s.ph_line_colors || s.ph_line_glow_colors
            || s.ph_line_scales || s.ph_alternating_glass_chip || s.color_high_outline
            || (s.dynamic_box && !hasRichOnlyAutoRule)
            || s.dynamic_box_glow_blur || s.dynamic_box_border_width
        );
        let finalStyledRanges = hasManualStyledRanges ? segment.styled_ranges : [];
        if (!preferAnimatedPhWordEngine && s.auto_color_rules && s.auto_color_rules.length > 0 && typeof ReelsRichText !== 'undefined') {
            const autoRanges = ReelsRichText.getCachedAutoColor(renderedText, s.auto_color_rules);
            finalStyledRanges = ReelsRichText.mergeAutoAndManual(autoRanges, finalStyledRanges);
        }

        // 兼容旧任务中保存的范围：文本被编辑后，丢弃越界部分，避免影响
        // splitByRanges 的分段与换行计算。
        if (finalStyledRanges.length > 0 && typeof ReelsRichText !== 'undefined') {
            finalStyledRanges = ReelsRichText.validateRanges(finalStyledRanges, renderedText.length);
        }

        if (finalStyledRanges && finalStyledRanges.length > 0) {
            const origRanges = segment.styled_ranges;
            segment.styled_ranges = finalStyledRanges;
            this._renderRichTextSubtitle(style, segment, currentTime, videoW, videoH);
            segment.styled_ranges = origRanges; // 恢复原始引用
            return;
        }

        const anim = (typeof ReelsAnimEngine !== 'undefined' ? ReelsAnimEngine : (typeof window !== 'undefined' ? window.ReelsAnimEngine : null));

        // ── 字体设置 ──
        const fontFamily = s.font_family || 'Arial';
        const fallbackFamily = _resolveGenericFallback(fontFamily);
        const fontWeight = _resolveFontWeight(s.font_weight, s.bold !== false ? 700 : 400, s.bold);
        const fontSize = s.fontsize || 70;
        const italic = s.italic || false;
        // Drawing Arabic-family or Brahmic/Southeast-Asian scripts character-by-character breaks OpenType joining & vowel reordering.
        // Preserve shaped glyph runs and ignore manual letter spacing for RTL & complex scripts.
        const letterSpacing = (textDirection === 'rtl' || requiresComplexScriptShaping(renderedText)) ? 0 : (s.letter_spacing || 0);
        const wordSpacing = s.word_spacing || 0;
        const randomWordSpacingMax = Math.max(0, Number(s.random_word_spacing || 0));
        const randomLineSpacingMax = Math.max(0, Number(s.random_line_spacing || 0));
        const fontStr = `${italic ? 'italic ' : ''}${fontWeight} ${fontSize}px "${fontFamily}", ${fallbackFamily}`;
        ctx.font = fontStr;
        ctx.textBaseline = 'top';

        // ── 高级文本框 ──
        const advEnabled = !!s.advanced_textbox_enabled;
        const advAlign = (s.advanced_textbox_align || s.adv_text_align || 'center').toLowerCase();
        const advX = parseFloat(s.advanced_textbox_x) || 0;
        const advY = parseFloat(s.advanced_textbox_y) || 0;
        const advW = Math.max(80, parseFloat(s.advanced_textbox_w) || videoW * 0.8);
        const advH = Math.max(40, parseFloat(s.advanced_textbox_h) || 200);
        const autoWrap = s.auto_wrap !== false;

        // ── 文字换行计算 ──
        let maxWidth;
        if (advEnabled) {
            maxWidth = Math.max(1, advW);
        } else {
            const wrapPercent = Math.max(20, Math.min(120, s.wrap_width_percent || 90));
            maxWidth = Math.max(200, Math.floor(videoW * (wrapPercent / 100)));
        }

        const wordsInfo = segment.words || [];
        const mappedWords = wordsInfo.length > 0
            ? wordsInfo.map(w => this._applyTextTransform(w?.word ?? w?.text ?? '', s)).filter(Boolean)
            : [];
        const flatWords = mappedWords.length > 0
            ? mappedWords
            : text.split(/\s+/).filter(Boolean);
        const words = flatWords;
        const joiner = ' ';

        const paragraphs = text.split('\n');
        const lines = [];
        
        // 建立单词到段落的映射
        const wordParaIndices = [];
        let currentParaIdx = 0;
        let paraCharIdx = 0;

        for (let w = 0; w < flatWords.length; w++) {
            const wordStr = flatWords[w];
            const wordNonSpaces = wordStr.replace(/\s/g, '').length;
            
            while (currentParaIdx < paragraphs.length) {
                const para = paragraphs[currentParaIdx];
                // 跳过段落前面的空白字符
                while (paraCharIdx < para.length && /\s/.test(para[paraCharIdx])) {
                    paraCharIdx++;
                }
                if (paraCharIdx < para.length) {
                    const remaining = para.slice(paraCharIdx);
                    const paraRemainingNonSpaces = remaining.replace(/\s/g, '').length;
                    // 如果当前段落剩下的字符全是空白，且不是最后一个段落，则移到下一个段落
                    if (paraRemainingNonSpaces === 0 && currentParaIdx < paragraphs.length - 1) {
                        currentParaIdx++;
                        paraCharIdx = 0;
                        continue;
                    }
                    
                    wordParaIndices.push(currentParaIdx);
                    
                    // 在当前段落中消耗掉当前单词的所有非空白字符
                    let matchedNonSpaces = 0;
                    while (paraCharIdx < para.length && matchedNonSpaces < wordNonSpaces) {
                        if (!/\s/.test(para[paraCharIdx])) {
                            matchedNonSpaces++;
                        }
                        paraCharIdx++;
                    }
                    break;
                } else {
                    if (currentParaIdx < paragraphs.length - 1) {
                        currentParaIdx++;
                        paraCharIdx = 0;
                    } else {
                        wordParaIndices.push(currentParaIdx);
                        break;
                    }
                }
            }
        }

        // 按段落对单词分组
        const paraWordsGroups = Array.from({ length: paragraphs.length }, () => []);
        for (let w = 0; w < flatWords.length; w++) {
            const pIdx = wordParaIndices[w] !== undefined ? wordParaIndices[w] : (paragraphs.length - 1);
            paraWordsGroups[pIdx].push(flatWords[w]);
        }

        const popMaxScaleGlobal = getSubtitleLayoutMaxScale(s);
        const antiCollisionPaddingGlobal = (popMaxScaleGlobal > 1.05) ? ((ctx.measureText(' ').width + wordSpacing) * (popMaxScaleGlobal - 1.0) * 1.2) : 0;
        const maxWordsPerLine = Math.max(0, parseInt(s.max_words_per_line, 10) || 0);
        const balancedTwoLine = Boolean(s.balanced_two_line_wrap);

        for (let i = 0; i < paragraphs.length; i++) {
            const paraWords = paraWordsGroups[i];
            if (paraWords.length > 0) {
                const wrapWordSpacing = wordSpacing + randomWordSpacingMax + antiCollisionPaddingGlobal;
                let paraLines;
                if (balancedTwoLine && paragraphs.length === 1 && paraWords.length >= 2) {
                    paraLines = this._wrapBalancedTwoLines(
                        paraWords,
                        autoWrap ? maxWidth : Infinity,
                        maxWordsPerLine,
                        joiner,
                        letterSpacing,
                        wrapWordSpacing
                    );
                } else {
                    paraLines = this._wrapTokensByPixelWidth(
                        paraWords,
                        autoWrap ? maxWidth : Infinity,
                        joiner,
                        letterSpacing,
                        wrapWordSpacing,
                        maxWordsPerLine
                    );
                }
                lines.push(...paraLines);
            } else {
                const isLast = (i === paragraphs.length - 1);
                if (!isLast || paragraphs[i].trim() !== '') {
                    lines.push('');
                }
            }
        }
        if (isLineFocus && paragraphs.length === 1 && flatWords.length >= 2) {
            const mid = Math.ceil(flatWords.length / 2);
            const half1 = flatWords.slice(0, mid);
            const half2 = flatWords.slice(mid);
            const wrapWordSpacing = wordSpacing + randomWordSpacingMax + antiCollisionPaddingGlobal;
            const lines1 = this._wrapTokensByPixelWidth(half1, autoWrap ? maxWidth : Infinity, joiner, letterSpacing, wrapWordSpacing);
            const lines2 = this._wrapTokensByPixelWidth(half2, autoWrap ? maxWidth : Infinity, joiner, letterSpacing, wrapWordSpacing);
            if (lines1.length === 1 && lines2.length === 1) {
                lines.length = 0;
                lines.push(lines1[0], lines2[0]);
            } else if (lines.length === 1) {
                lines.length = 0;
                lines.push(...lines1, ...lines2);
            }
        }
        if (lines.length === 0) return;

        // ── 行高与布局 ──
        const lineSpacing = s.line_spacing || 0;
        const lineH = fontSize * 1.2;
        const lineStep = lineH + lineSpacing;
        const blockTypography = s.block_typography_enabled === true;
        const blockScaleMin = Number.isFinite(Number(s.block_scale_min)) ? Number(s.block_scale_min) : 0.78;
        const blockScaleMax = Number.isFinite(Number(s.block_scale_max)) ? Number(s.block_scale_max) : 1.6;
        const blockTargetWidth = maxWidth;

        // If advanced textbox, limit visible lines
        let visibleLines = lines;
        if (advEnabled) {
            const maxVisLines = Math.max(1, Math.floor(advH / Math.max(1, lineStep)));
            visibleLines = lines.slice(0, maxVisLines);
        }

        let maxLineW = 0;
        let widthWordStartIdx = 0;
        const lineWidths = visibleLines.map(line => {
            const measured = this._measureLineWithRandomSpacing(ctx, line, letterSpacing, wordSpacing, s, segStart, widthWordStartIdx);
            const w = measured.width;
            widthWordStartIdx = measured.nextWordIdx;
            maxLineW = Math.max(maxLineW, w);
            return w;
        });
        const lineGlyphBounds = visibleLines.map((line) => {
            if (!line || !line.trim()) return { top: 0, bottom: lineH, height: lineH };
            return getTopBaselineGlyphBounds(ctx.measureText(line), fontSize, lineH);
        });

        // Precompute word timings & active spoken word index so line-level focus scaling and word rendering share it
        const animInType_ = s.anim_in_type || 'none';
        const _isWPR_ = animInType_ === 'word_pop_random';
        const _isWPRP_ = animInType_ === 'word_pop_random_pulse';
        const _isLJ_ = animInType_ === 'letter_jump';
        const totalWordCount = Math.max(1, words.length);
        const segDur = Math.max(0.001, segEnd - segStart);
        const wordPopGroups = (_isWPR_ && words.length > 0)
            ? this._buildWordPopGroups(words.length, segStart, segEnd, wordsInfo)
            : null;
        const resolvedWordTimings = Array.from({ length: totalWordCount }, (_, idx) => {
            const wInfo = idx < wordsInfo.length ? wordsInfo[idx] : null;
            const fbStart = segStart + segDur * (idx / totalWordCount);
            const fbEnd = segStart + segDur * ((idx + 1) / totalWordCount);
            const rawStart = wInfo ? Number(wInfo.start) : NaN;
            const rawEnd = wInfo ? Number(wInfo.end) : NaN;
            let ws = Number.isFinite(rawStart) ? rawStart : fbStart;
            let we = Number.isFinite(rawEnd) ? rawEnd : fbEnd;
            if (wordPopGroups && idx < wordPopGroups.starts.length) {
                ws = wordPopGroups.starts[idx];
                we = wordPopGroups.ends[idx];
            }
            return { start: ws, end: we };
        });
        const highlightEnabled = s.highlight_enabled !== false && s.karaoke_highlight !== false;
        const highlightScaleEnabled = Boolean(s.highlight_scale_enabled);
        const highlightScaleFactor = highlightScaleEnabled
            ? Math.max(0.5, Math.min(3.0, (Number(s.highlight_scale) || 125) / 100))
            : 1.0;
        const hideUntilSpoken = Boolean(s.hide_until_spoken);
        const unreadOpacityFactor = Math.max(0, Math.min(1, Number(s.unread_opacity ?? 0) / 100));
        let activeSpokenIdx = -1;
        if ((highlightEnabled || highlightScaleEnabled || hideUntilSpoken || s.only_show_active_word || s.dynamic_box || isLineFocus || _isWPR_ || _isWPRP_) &&
            currentTime != null && currentTime >= segStart - 1e-6 && currentTime <= segEnd + 1e-6) {
            activeSpokenIdx = resolvedWordTimings.findIndex((wt, idx) =>
                currentTime >= wt.start && (idx === totalWordCount - 1 ? currentTime <= wt.end : currentTime < wt.end)
            );
            if (activeSpokenIdx < 0) {
                for (let k = totalWordCount - 1; k >= 0; k--) {
                    if (currentTime >= resolvedWordTimings[k].start - 1e-6) {
                        activeSpokenIdx = k;
                        break;
                    }
                }
                if (activeSpokenIdx < 0 && totalWordCount > 0) {
                    activeSpokenIdx = 0;
                }
            }
        }
        const lineWordRanges = [];
        let rangeWordCursor = 0;
        for (let li = 0; li < visibleLines.length; li++) {
            const cnt = visibleLines[li].split(/\s+/).filter(Boolean).length;
            lineWordRanges.push({ startWordIdx: rangeWordCursor, endWordIdx: rangeWordCursor + cnt });
            rangeWordCursor += cnt;
        }
        const lineFocusState = (isLineFocus && visibleLines.length > 1 && anim && typeof anim.computeActiveLineFocusScales === 'function')
            ? anim.computeActiveLineFocusScales(lineWordRanges, activeSpokenIdx, 1.0, Number(s.inactive_line_scale ?? 0.62))
            : null;

        const phLineScaleList = s.ph_line_scales
            ? String(s.ph_line_scales).split(',').map(v => parseFloat(v.trim())).map(v => (Number.isFinite(v) && v > 0.2 ? Math.min(2.6, v) : 1.0))
            : null;
        const phLineColorList = s.ph_line_colors
            ? String(s.ph_line_colors).split(',').map(v => v.trim()).filter(Boolean)
            : null;
        const phLineGlowList = s.ph_line_glow_colors
            ? String(s.ph_line_glow_colors).split(',').map(v => v.trim()).filter(Boolean)
            : null;

        const lineScales = lineWidths.map((w, lineIndex) => {
            const customPhScale = phLineScaleList && phLineScaleList.length > 0
                ? (phLineScaleList[Math.min(lineIndex, phLineScaleList.length - 1)] || 1.0)
                : 1.0;
            const lineTokens = visibleLines[lineIndex].split(/\s+/).filter(Boolean);
            let maxAnimatedTokenW = 0;
            for (const token of lineTokens) {
                maxAnimatedTokenW = Math.max(
                    maxAnimatedTokenW,
                    this._measureTextWithSpacing(ctx, token, letterSpacing) * popMaxScaleGlobal * customPhScale,
                );
            }
            const overflowFit = maxAnimatedTokenW > maxWidth ? maxWidth / maxAnimatedTokenW : 1.0;
            const focusScale = lineFocusState ? (lineFocusState.scales[lineIndex] ?? 1.0) : 1.0;
            if (!blockTypography) return Math.min(1.0, overflowFit) * focusScale * customPhScale;
            const safeW = Math.max(1, w);
            const fit = blockTargetWidth / safeW;
            return Math.min(overflowFit, Math.max(blockScaleMin, Math.min(blockScaleMax, fit))) * focusScale * customPhScale;
        });
        const lineHeights = lineScales.map(sc => lineH * sc * popMaxScaleGlobal);
        const lineSpacings = visibleLines.map((_, i) => {
            if (i >= visibleLines.length - 1) return 0;
            const verticalCushion = (popMaxScaleGlobal > 1.05) ? (lineH * (popMaxScaleGlobal - 1.0) * 0.35) : 0;
            return lineSpacing + verticalCushion + this._computeRandomLineSpacing(s, i, segStart);
        });
        const lineTopOffsets = [];
        let accumY = 0;
        for (let i = 0; i < visibleLines.length; i++) {
            lineTopOffsets.push(accumY);
            accumY += lineHeights[i];
            if (i < visibleLines.length - 1) accumY += lineSpacings[i];
        }
        const lineTextTopOffsets = lineTopOffsets.map((slotTop, i) => {
            const renderedLineH = lineH * (lineScales[i] || 1);
            return slotTop + Math.max(0, ((lineHeights[i] || renderedLineH) - renderedLineH) / 2);
        });
        const totalH = accumY;

        // ── 精确计算每行实际渲染宽度（模拟渲染循环的 currX 推进） ──
        const segDur_ = segDur;
        const baseSpaceW_ = ctx.measureText(' ').width + wordSpacing;
        const popMaxScale_ = popMaxScaleGlobal;
        const antiCollisionPadding_ = (popMaxScale_ > 1.05) ? (baseSpaceW_ * (popMaxScale_ - 1.0) * 1.2) : 0;
        const safeBaseSpaceW_ = baseSpaceW_ + antiCollisionPadding_;

        let actualMaxLineW = 0;
        let finalMaxLineW = 0; // 所有词完全展开后的最终宽度（用于稳定居中锚点）
        const actualLineWidths = []; // 每行动画后实际渲染宽度
        const finalLineWidths = [];  // 每行最终宽度（不随时间变化）
        const pushApartEnabled = highlightScaleEnabled && s.highlight_push_apart !== false && highlightScaleFactor > 1.001;
        const pushApartExtraPad = pushApartEnabled
            ? Math.max(4, (s.use_stroke !== false ? (Number(s.border_width) || 3) * 0.9 : 2)) * (highlightScaleFactor - 1.0)
            : 0;
        let simWordIdx = 0;
        for (let li = 0; li < visibleLines.length; li++) {
            const lineTokens = visibleLines[li].split(/\s+/).filter(Boolean);
            const lScale = lineScales[li] || 1.0;
            let lineRenderedW = 0;
            let lineFinalW = 0;

            for (let ti = 0; ti < lineTokens.length; ti++) {
                const ww = this._measureTextWithSpacing(ctx, lineTokens[ti], letterSpacing);
                let allocScale = 1.0;
                let spacingWordStart = segStart + segDur_ * (simWordIdx / Math.max(1, words.length));

                if (_isWPR_) {
                    let ws = segStart;
                    if (wordsInfo.length > 0 && simWordIdx < wordsInfo.length) {
                        ws = wordsInfo[simWordIdx].start || segStart;
                    } else {
                        ws = segStart + segDur_ * (simWordIdx / Math.max(1, words.length));
                    }
                    spacingWordStart = ws;
                    allocScale = this._computeWordRandomFinalScale(
                        simWordIdx, segStart, ws,
                        Number(s.word_pop_random_min_scale ?? 0.7),
                        Number(s.word_pop_random_max_scale ?? 1.34)
                    );
                } else if (_isWPRP_) {
                    const pMax = Number(s.word_pop_random_pulse_max_scale ?? 1.40);
                    allocScale = Math.max(1.0, pMax * 0.85);
                } else if (_isLJ_) {
                    const ljScale = Number(s.letter_jump_scale ?? 1.5);
                    if (ljScale > 1.0) {
                        allocScale = ljScale;
                    }
                }

                let isSimActiveSpoken = false;
                if (activeSpokenIdx >= 0) {
                    if (wordPopGroups) {
                        const activeTiming = resolvedWordTimings[activeSpokenIdx];
                        const simTiming = resolvedWordTimings[simWordIdx];
                        isSimActiveSpoken = activeTiming != null && simTiming != null
                            && Math.abs(simTiming.start - activeTiming.start) < 1e-6
                            && Math.abs(simTiming.end - activeTiming.end) < 1e-6;
                    } else {
                        isSimActiveSpoken = simWordIdx === activeSpokenIdx;
                    }
                }

                const baseSlotW = ww * lScale * allocScale;
                const activeSlotW = (pushApartEnabled && isSimActiveSpoken)
                    ? (ww * Math.max(allocScale, highlightScaleFactor) + pushApartExtraPad * 2) * lScale
                    : baseSlotW;
                const gapW = (safeBaseSpaceW_ + this._computeRandomWordSpacing(s, simWordIdx, segStart, spacingWordStart)) * lScale;
                if (ti < lineTokens.length - 1) {
                    lineRenderedW += activeSlotW + gapW;
                    lineFinalW += baseSlotW + gapW;
                } else {
                    lineRenderedW += activeSlotW;
                    lineFinalW += baseSlotW;
                }
                simWordIdx++;
            }
            actualLineWidths.push(lineRenderedW);
            actualMaxLineW = Math.max(actualMaxLineW, lineRenderedW);
            finalLineWidths.push(lineFinalW);
            finalMaxLineW = Math.max(finalMaxLineW, lineFinalW);
        }

        // 使用最终宽度（所有词完成动画后）来锚定居中位置，避免逐词弹出时文字整体偏移
        let renderMaxLineW = blockTypography ? blockTargetWidth : maxLineW;
        renderMaxLineW = Math.max(renderMaxLineW, finalMaxLineW);

        // ── 位置计算 ──
        let cx, cy;
        if (advEnabled) {
            cx = advX + advW / 2;
            cy = advY + advH / 2;
        } else {
            cx = typeof s.pos_x === 'number' && s.pos_x <= 1
                ? s.pos_x * videoW : (s.pos_x || videoW / 2);
            cy = typeof s.pos_y === 'number' && s.pos_y <= 1
                ? s.pos_y * videoH : (s.pos_y || videoH * 0.85);
        }

        const rawTextAlign = String(
            s.text_align || (advEnabled ? (s.advanced_textbox_align || s.adv_text_align) : '') || 'center'
        ).toLowerCase();

        const resolveLineAlignMode = (lineIdx) => {
            if (rawTextAlign === 'left' || rawTextAlign === 'right' || rawTextAlign === 'center') {
                return rawTextAlign;
            }
            if (rawTextAlign === 'smart_left_center') {
                const lnStr = String(visibleLines[lineIdx] || '').trim();
                const lnWords = lnStr.split(/\s+/).filter(Boolean);
                const lnW = (finalLineWidths[lineIdx] != null && finalLineWidths[lineIdx] > (lineWidths[lineIdx] || 0))
                    ? finalLineWidths[lineIdx]
                    : (lineWidths[lineIdx] || 0);
                const hasExclaim = /[!?\uFF01\uFF1F]["'”’)]*$/.test(lnStr);
                if (visibleLines.length === 1) {
                    const isShortImpact = (lnWords.length <= 3 && lnStr.length <= 16) || (hasExclaim && lnWords.length <= 4);
                    return isShortImpact ? 'center' : 'left';
                }
                const ratio = renderMaxLineW > 1 ? (lnW / renderMaxLineW) : 1;
                const isFocalShortLine = (ratio < 0.68 && lnWords.length <= 3) || (hasExclaim && ratio < 0.76);
                return isFocalShortLine ? 'center' : 'left';
            }
            return advEnabled ? advAlign : 'center';
        };

        const computeAlignedLineX = (lineIdx, lineWForAlign) => {
            const mode = resolveLineAlignMode(lineIdx);
            if (blockTypography) {
                if (advEnabled && mode === 'left') return advX;
                if (advEnabled && mode === 'right') return advX + advW - renderMaxLineW;
                return cx - renderMaxLineW / 2;
            }
            if (mode === 'left') {
                return advEnabled ? advX : (cx - renderMaxLineW / 2);
            }
            if (mode === 'right') {
                return advEnabled ? (advX + advW - lineWForAlign) : (cx + renderMaxLineW / 2 - lineWForAlign);
            }
            return cx - lineWForAlign / 2;
        };

        const parsePadding = (val, fallback) => {
            if (val === undefined || val === null || val === '') return fallback;
            const parsed = parseFloat(val);
            return Number.isFinite(parsed) ? parsed : fallback;
        };

        const padLeft = parsePadding(s.box_padding_left, parsePadding(s.box_padding_x, 12));
        const padRight = parsePadding(s.box_padding_right, parsePadding(s.box_padding_x, 12));
        const padTop = parsePadding(s.box_padding_top, parsePadding(s.box_padding_y, 8));
        const padBottom = parsePadding(s.box_padding_bottom, parsePadding(s.box_padding_y, 8));

        // 描边/扩展描边超出文字边界的额外量
        let strokeExtra = 0;
        // `0` is a deliberate “no outline” setting from the per-subtitle
        // editor.  Using `|| 3` converted it back to a 3px outline reserve,
        // leaving unwanted space beneath a bottom padding of 0.
        const configuredBorderWidth = Number(s.border_width);
        const borderWidth = Number.isFinite(configuredBorderWidth)
            ? Math.max(0, configuredBorderWidth)
            : (s.use_stroke === false ? 0 : 3);
        if (s.use_stroke !== false && borderWidth > 0) {
            strokeExtra = Math.max(strokeExtra, borderWidth);
        }
        if (s.stroke_expand_enabled) {
            const seLayers = parseInt(s.stroke_expand_layers) || 3;
            const seStep = parseFloat(s.stroke_expand_step) || 4;
            const seFeather = parseFloat(s.stroke_expand_feather) || 8;
            strokeExtra = Math.max(strokeExtra, seLayers * seStep + seFeather);
        }
        const effectivePadLeft = padLeft + strokeExtra;
        const effectivePadRight = padRight + strokeExtra;
        const effectivePadTop = padTop + strokeExtra;
        const effectivePadBottom = padBottom + strokeExtra;
        const canTightFitGlyphs = popMaxScaleGlobal <= 1.05
            && !blockTypography
            && randomLineSpacingMax <= 0
            && lineScales.every(scale => Math.abs(scale - 1) < 0.001);
        const textBlockStartY = cy - totalH / 2;
        const tightContentTop = canTightFitGlyphs
            ? textBlockStartY + (lineGlyphBounds[0]?.top || 0)
            : textBlockStartY;
        const lastLineIndex = Math.max(0, visibleLines.length - 1);
        const lastLineTop = textBlockStartY + (lineTextTopOffsets[lastLineIndex] || 0);
        const tightContentBottom = canTightFitGlyphs
            ? lastLineTop + (lineGlyphBounds[lastLineIndex]?.bottom ?? lineH)
            : textBlockStartY + totalH;
        let rectX, rectY, rectW, rectH;
        if (advEnabled) {
            rectX = advX; rectY = advY; rectW = advW; rectH = advH;
        } else {
            rectX = cx - renderMaxLineW / 2 - effectivePadLeft;
            rectY = tightContentTop - effectivePadTop;
            rectW = renderMaxLineW + effectivePadLeft + effectivePadRight;
            rectH = Math.max(1, tightContentBottom - tightContentTop) + effectivePadTop + effectivePadBottom;
        }

        ctx.save();

        // ── 旋转 ──
        const rotation = s.rotation || 0;
        if (rotation !== 0) {
            ctx.translate(cx, cy);
            ctx.rotate(rotation * Math.PI / 180);
            ctx.translate(-cx, -cy);
        }

        // ── 动画进度 ──
        const animInType = s.anim_in_type || 'none';
        const animOutType = s.anim_out_type || 'none';
        let inProg = 1.0, outProg = 1.0;
        let animOpacity = 1.0;

        if (anim && (animInType !== 'none' || animOutType !== 'none')) {
            const inDur = animInType !== 'none' ? (s.anim_in_duration || 0.3) : 0;
            const outDur = animOutType !== 'none' ? (s.anim_out_duration || 0.25) : 0;
            [inProg, outProg] = anim.computeAnimProgress(
                currentTime, segStart, segEnd, inDur, outDur,
                s.anim_in_easing || 'ease_out', s.anim_out_easing || 'ease_in_out'
            );
        }

        // Fade
        if (animInType === 'fade') animOpacity = Math.min(animOpacity, inProg);
        else if (s.sentence_faith_box_fade_in && currentTime != null) {
            const boxFadeDur = Math.max(0.05, Number(s.anim_in_duration) || 0.16);
            animOpacity = Math.min(animOpacity, Math.max(0, Math.min(1, (currentTime - segStart) / boxFadeDur)));
        }
        if (animOutType === 'fade') animOpacity = Math.min(animOpacity, outProg);

        // Slide
        if (anim) {
            if (['slide_up', 'slide_down', 'slide_left', 'slide_right'].includes(animInType)) {
                const [dx, dy] = anim.computeSlideOffset(inProg, animInType, 60, false);
                ctx.translate(dx, dy);
            }
            if (['slide_up', 'slide_down', 'slide_left', 'slide_right'].includes(animOutType)) {
                const [dx, dy] = anim.computeSlideOffset(outProg, animOutType, 60, true);
                ctx.translate(dx, dy);
            }
        }

        // Pop
        if (anim && (animInType === 'pop' || animOutType === 'pop')) {
            let popP = 1.0;
            if (animInType === 'pop') popP = Math.min(popP, anim.computePopScale(inProg));
            if (animOutType === 'pop') popP = Math.min(popP, anim.computePopScale(outProg));
            if (Math.abs(popP - 1.0) > 0.001) {
                ctx.translate(cx, cy);
                ctx.scale(popP, popP);
                ctx.translate(-cx, -cy);
            }
        }

        // Floating
        if (anim && animInType === 'floating') {
            const dyFloat = anim.computeFloatingOffset(
                currentTime, segStart,
                s.floating_amplitude || 8, s.floating_period || 2.0
            );
            ctx.translate(0, dyFloat);
        }

        // Holy glow
        let holyGlowAlpha = 1.0, holyGlowRadius = 0;
        if (anim && animInType === 'holy_glow' && typeof anim.computeHolyGlow === 'function') {
            [holyGlowAlpha, holyGlowRadius] = anim.computeHolyGlow(
                currentTime, segStart, segEnd,
                parseInt(s.holy_glow_radius) || 6,
                parseFloat(s.holy_glow_period) || 3.0
            );
        }

        // Blur→Sharp
        let blurRadius = 0;
        if (anim && animInType === 'blur_sharp' && typeof anim.computeBlurSharpRadius === 'function') {
            blurRadius = anim.computeBlurSharpRadius(
                currentTime, segStart, segEnd,
                parseInt(s.blur_sharp_max) || 20,
                parseFloat(s.blur_sharp_clear_frac) || 0.4
            );
        }

        // Global opacity
        const rawOp = s.opacity_text_global !== undefined ? s.opacity_text_global : 255;
        const normOp = rawOp <= 1.0 && rawOp > 0 ? rawOp : rawOp / 255;
        const globalAlpha = normOp * animOpacity;
        ctx.globalAlpha = globalAlpha;

        // ── Typewriter / Zoom Typewriter ──
        const isZoomTypewriter = animInType === 'zoom_typewriter';
        const isTypewriter = animInType === 'typewriter' || isZoomTypewriter;
        const typewriterRevealType = isZoomTypewriter ? 'char' : (s.typewriter_reveal_type || 'word');
        // Older saved styles may not contain this field at all.  Missing means
        // hidden, not the old implicit 100/255 grey placeholder; otherwise an
        // existing project leaks future words as soon as it uses typewriter.
        // Explicit legacy values in 0–255 remain supported.
        const twUnreadOpacity = isZoomTypewriter ? 0 : (s.tw_unrevealed_opacity === undefined ? 0
            : Math.max(0, Math.min(1, s.tw_unrevealed_opacity > 1
                ? s.tw_unrevealed_opacity / 255 : s.tw_unrevealed_opacity)));
        let twRevealedCount = -1;
        let zoomTwState = null;
        let twWordSentenceGroup = null;
        if (isTypewriter && typewriterRevealType === 'line' && visibleLines.length > 0 && words.length > 0) {
            twWordSentenceGroup = new Array(words.length);
            const lineCount = Math.max(1, visibleLines.length);
            let prevLineStart = segStart;
            for (let li = 0; li < visibleLines.length; li++) {
                const lr = lineWordRanges[li];
                const gStartRaw = (lr && lr.endWordIdx > lr.startWordIdx)
                    ? (resolvedWordTimings[lr.startWordIdx]?.start ?? (segStart + segDur * (li / lineCount)))
                    : (segStart + segDur * (li / lineCount));
                const gStart = Math.max(prevLineStart, gStartRaw);
                const gEndRaw = (lr && lr.endWordIdx > lr.startWordIdx)
                    ? (resolvedWordTimings[lr.endWordIdx - 1]?.end ?? (segStart + segDur * ((li + 1) / lineCount)))
                    : (segStart + segDur * ((li + 1) / lineCount));
                const gEnd = Math.max(gStart + 0.05, gEndRaw);
                prevLineStart = gStart;
                const grpObj = { groupIdx: li, start: gStart, end: gEnd };
                if (lr) {
                    for (let wi = lr.startWordIdx; wi < lr.endWordIdx; wi++) {
                        twWordSentenceGroup[wi] = grpObj;
                    }
                }
            }
        } else if (isTypewriter && typewriterRevealType === 'sentence' && words.length > 0) {
            twWordSentenceGroup = new Array(words.length);
            let grpWords = [];
            let gIdx = 0;
            const flushGrp = () => {
                if (!grpWords.length) return;
                const firstIdx = grpWords[0];
                const lastIdx = grpWords[grpWords.length - 1];
                const gStart = resolvedWordTimings[firstIdx]?.start ?? segStart;
                const gEnd = resolvedWordTimings[lastIdx]?.end ?? segEnd;
                const grpObj = { groupIdx: gIdx++, start: gStart, end: gEnd };
                for (const wi of grpWords) twWordSentenceGroup[wi] = grpObj;
                grpWords = [];
            };
            for (let wi = 0; wi < words.length; wi++) {
                grpWords.push(wi);
                if (/[.!?。！？；;…]+['"”’)\]]*$/.test(String(words[wi] || '').trim())) {
                    flushGrp();
                }
            }
            flushGrp();
        }
        const isTwSentenceRevealed = (wi) => {
            if (!twWordSentenceGroup) return false;
            const grp = twWordSentenceGroup[wi];
            if (!grp) return true;
            if (currentTime != null) {
                return currentTime >= grp.start || grp.groupIdx < twRevealedCount;
            }
            return true;
        };
        if (isZoomTypewriter && anim && typeof anim.computeZoomTypewriterState === 'function') {
            const totalCharsForZoom = words.reduce((count, word) => count + getWritingGraphemes(word).length, 0);
            zoomTwState = anim.computeZoomTypewriterState(currentTime, segStart, segEnd, totalCharsForZoom, {
                startScale: s.zoom_tw_start_scale,
                endScale: s.zoom_tw_end_scale,
            });
            twRevealedCount = zoomTwState.revealedChars;
            if (Math.abs(zoomTwState.blockScale - 1.0) > 0.001) {
                ctx.translate(cx, cy);
                ctx.scale(zoomTwState.blockScale, zoomTwState.blockScale);
                ctx.translate(-cx, -cy);
            }
        } else if (isTypewriter && anim) {
            const isGroupedTw = (typewriterRevealType === 'sentence' || typewriterRevealType === 'line') && twWordSentenceGroup;
            const totalUnits = typewriterRevealType === 'char'
                ? words.reduce((count, word) => count + getWritingGraphemes(word).length, 0)
                : (isGroupedTw
                    ? ((twWordSentenceGroup[words.length - 1]?.groupIdx ?? visibleLines.length - 1) + 1)
                    : words.length);
            twRevealedCount = anim.computeTypewriterProgress(
                currentTime, segStart, segEnd, totalUnits
            );
            if (isGroupedTw && activeSpokenIdx >= 0 && twWordSentenceGroup?.[activeSpokenIdx]) {
                twRevealedCount = Math.max(twRevealedCount, twWordSentenceGroup[activeSpokenIdx].groupIdx + 1);
            } else if (!isGroupedTw && typewriterRevealType !== 'char' && activeSpokenIdx >= 0) {
                twRevealedCount = Math.max(twRevealedCount, activeSpokenIdx + 1);
            }
        }

        // ── Character bounce & Extended Per-Char Animations ──
        const isCharBounce = animInType === 'char_bounce';
        const isExtendedCharAnim = !!(anim && anim.isCharAnimType && anim.isCharAnimType(animInType));
        const isUnderlineSweep = animInType === 'underline_sweep';
        const isFeatherWipe = animInType === 'feather_wipe';
        const isSpeechFeatherWipe = animInType === 'speech_feather_wipe';
        const isAnyFeatherWipe = isFeatherWipe || isSpeechFeatherWipe;
        const cbHeight = s.char_bounce_height || 20;
        const cbStagger = s.char_bounce_stagger || 0.05;

        // ── Metronome / Bullet / Letter Jump flags ──
        const isMetronome = animInType === 'metronome';
        const isWordPopRandom = animInType === 'word_pop_random';
        const isWordPopRandomPulse = animInType === 'word_pop_random_pulse';
        const isBullet = animInType === 'bullet_reveal';
        const isLetterJump = animInType === 'letter_jump';
        const isFlash = animInType === 'flash_highlight';
        const isHolyGlow = animInType === 'holy_glow';

        // ── Advanced textbox background ──
        if (advEnabled && s.adv_bg_enabled) {
            this._drawAdvTextboxBg(ctx, s, advX, advY, advW, advH);
        }

        // ── 背景框绘制 ──
        const unreadBoxMode = String(s.unread_box_mode || 'auto').toLowerCase();
        const unreadBoxOpacityFrac = Math.max(0, Math.min(1, Number(s.unread_box_opacity ?? 100) / 100));
        const rawBoxWipe = Boolean(s.box_wipe_enabled || animInType === 'box_wipe');
        const isBoxWipe = (unreadBoxMode === 'static_full' || unreadBoxMode === 'none') ? false : rawBoxWipe;
        let boxWipeCursorX = null;
        let boxWipeCursorY = null;
        let boxWipeCursorSize = fontSize;
        if (unreadBoxMode !== 'none' && (s.use_box || rawBoxWipe)) {
            ctx.save();
            const bgColor = s.color_bg || '#000000';
            const baseBgAlpha = (s.opacity_bg ?? 150) / 255;
            const bgAlpha = unreadBoxMode === 'static_full' ? (baseBgAlpha * unreadBoxOpacityFrac) : baseBgAlpha;
            ctx.globalAlpha = globalAlpha * bgAlpha;

            // Box blur (feathered edge)
            const boxBlur = s.box_blur || 0;
            const rad = s.box_radius ?? 8;
            const concaveRad = Number.isFinite(Number(s.box_concave_radius))
                ? Math.max(0, Number(s.box_concave_radius))
                : rad;
            const snapThreshold = Number.isFinite(Number(s.box_snap_threshold))
                ? Math.max(0, Number(s.box_snap_threshold))
                : 18;
            
            const isAdaptive = (s.box_adaptive_width || isBoxWipe) && !advEnabled;
            const isConnectedAdaptive = isAdaptive && !isBoxWipe && (s.box_connected !== false) && visibleLines.length > 1;
            let tempStartY;
            if (isAdaptive) {
                tempStartY = cy - totalH / 2;
            }

            const buildBoxPath = (expand) => {
                ctx.beginPath();
                if (isAdaptive) {
                    const slabs = [];
                    const baseSlabWidths = [];
                    for (let i = 0; i < visibleLines.length; i++) {
                        const lineW = lineWidths[i];
                        const effectiveLineW = (actualLineWidths[i] != null && actualLineWidths[i] > lineW) ? actualLineWidths[i] : lineW;
                        const xStart = computeAlignedLineX(i, effectiveLineW);
                        const y = tempStartY + (lineTopOffsets[i] || 0);
                        const lRectX = xStart - effectivePadLeft - expand;
                        const glyphBounds = lineGlyphBounds[i] || { top: 0, bottom: lineH, height: lineH };
                        const tightLine = canTightFitGlyphs;
                        const lRectY = y + (tightLine ? glyphBounds.top : 0) - effectivePadTop - expand;
                        const baseW = effectiveLineW + effectivePadLeft + effectivePadRight;
                        const lRectW = baseW + expand * 2;
                        const contentH = tightLine ? glyphBounds.height : (lineHeights[i] || lineH);
                        const lRectH = contentH + effectivePadTop + effectivePadBottom + expand * 2;
                        baseSlabWidths.push(baseW);
                        slabs.push({
                            left: lRectX,
                            right: lRectX + lRectW,
                            top: lRectY,
                            bottom: lRectY + lRectH,
                        });
                    }
                    if (isBoxWipe && slabs.length > 1) {
                        const minGap = Math.max(4, Math.round(fontSize * 0.10));
                        for (let i = 0; i < slabs.length - 1; i++) {
                            const cur = slabs[i];
                            const nxt = slabs[i + 1];
                            const actualGap = nxt.top - cur.bottom;
                            if (actualGap < minGap) {
                                const mid = (cur.bottom + nxt.top) / 2;
                                const halfGap = minGap / 2;
                                const minHalfH = Math.max(8, fontSize * 0.35);
                                cur.bottom = Math.max(cur.top + minHalfH, mid - halfGap);
                                nxt.top = Math.min(nxt.bottom - minHalfH, mid + halfGap);
                            }
                        }
                    }
                    if (isConnectedAdaptive && slabs.length > 1) {
                        this._buildConnectedAdaptiveBoxPath(
                            ctx,
                            slabs,
                            rad + expand * 0.3,
                            concaveRad + expand * 0.2,
                            snapThreshold
                        );
                    } else {
                        const wipedWidths = (isBoxWipe && anim && typeof anim.computeBoxWipeLineWidths === 'function')
                            ? anim.computeBoxWipeLineWidths(currentTime, segStart, segEnd, baseSlabWidths)
                            : null;
                        for (let i = 0; i < slabs.length; i++) {
                            const sl = slabs[i];
                            let lRectX = sl.left;
                            const lRectY = sl.top;
                            let lRectW = Math.max(1, sl.right - sl.left);
                            if (wipedWidths) {
                                const w = wipedWidths[i] || 0;
                                if (w <= 0.5) continue;
                                lRectW = Math.max(1, w + expand * 2);
                                if (textDirection === 'rtl') {
                                    lRectX = sl.right - lRectW;
                                }
                                boxWipeCursorX = textDirection === 'rtl' ? lRectX : (lRectX + lRectW);
                                boxWipeCursorY = (lRectY + (sl.bottom - lRectY) * 0.5) - fontSize * 0.42;
                                boxWipeCursorSize = fontSize;
                            }
                            const lRectH = Math.max(1, sl.bottom - sl.top);
                            let r = rad + expand * 0.3;
                            r = Math.min(r, lRectW / 2, lRectH / 2);
                            ctx.moveTo(lRectX + r, lRectY);
                            ctx.lineTo(lRectX + lRectW - r, lRectY);
                            ctx.quadraticCurveTo(lRectX + lRectW, lRectY, lRectX + lRectW, lRectY + r);
                            ctx.lineTo(lRectX + lRectW, lRectY + lRectH - r);
                            ctx.quadraticCurveTo(lRectX + lRectW, lRectY + lRectH, lRectX + lRectW - r, lRectY + lRectH);
                            ctx.lineTo(lRectX + r, lRectY + lRectH);
                            ctx.quadraticCurveTo(lRectX, lRectY + lRectH, lRectX, lRectY + lRectH - r);
                            ctx.lineTo(lRectX, lRectY + r);
                            ctx.quadraticCurveTo(lRectX, lRectY, lRectX + r, lRectY);
                            ctx.closePath();
                        }
                    }
                } else {
                    let r = rad + expand * 0.3;
                    let lRectX = rectX - expand;
                    const lRectY = rectY - expand;
                    let lRectW = rectW + expand * 2;
                    if (isBoxWipe && anim && typeof anim.computeBoxWipeLineWidths === 'function') {
                        const [w] = anim.computeBoxWipeLineWidths(currentTime, segStart, segEnd, [rectW]);
                        if (!w || w <= 0.5) return;
                        lRectW = Math.max(1, w + expand * 2);
                        if (textDirection === 'rtl') {
                            lRectX = (rectX + rectW + expand) - lRectW;
                        }
                        boxWipeCursorX = textDirection === 'rtl' ? lRectX : (lRectX + lRectW);
                        boxWipeCursorY = (lRectY + (rectH + expand * 2) * 0.5) - fontSize * 0.42;
                        boxWipeCursorSize = fontSize;
                    }
                    const lRectH = rectH + expand * 2;
                    r = Math.min(r, lRectW / 2, lRectH / 2);
                    ctx.moveTo(lRectX + r, lRectY);
                    ctx.lineTo(lRectX + lRectW - r, lRectY);
                    ctx.quadraticCurveTo(lRectX + lRectW, lRectY, lRectX + lRectW, lRectY + r);
                    ctx.lineTo(lRectX + lRectW, lRectY + lRectH - r);
                    ctx.quadraticCurveTo(lRectX + lRectW, lRectY + lRectH, lRectX + lRectW - r, lRectY + lRectH);
                    ctx.lineTo(lRectX + r, lRectY + lRectH);
                    ctx.quadraticCurveTo(lRectX, lRectY + lRectH, lRectX, lRectY + lRectH - r);
                    ctx.lineTo(lRectX, lRectY + r);
                    ctx.quadraticCurveTo(lRectX, lRectY, lRectX + r, lRectY);
                    ctx.closePath();
                }
            };

            const brushEngine = (typeof window !== 'undefined' && (window.ReelsBrushEngine || window.ReelsOverlay?.ReelsBrushEngine))
                || (typeof globalThis !== 'undefined' && (globalThis.ReelsBrushEngine || globalThis.ReelsOverlay?.ReelsBrushEngine));
            const bStyle = s.box_brush_style;
            const isTextBacking = Boolean(brushEngine && typeof brushEngine.isTextBackingStyle === 'function' && brushEngine.isTextBackingStyle(bStyle));
            const isBrush = brushEngine && bStyle && bStyle !== 'rect' && bStyle !== 'none';

            if (isTextBacking) {
                const bColorMode = s.box_brush_color_mode || 'original';
                const backingLines = [];
                const fullStaticLines = [];
                let backingStartY = cy - totalH / 2;
                if (advEnabled) {
                    const advValign = (s.advanced_textbox_valign || 'center').toLowerCase();
                    if (advValign === 'top') backingStartY = advY;
                    else if (advValign === 'bottom') backingStartY = advY + advH - totalH;
                }
                const baseProgTw = isTypewriter && twRevealedCount >= 0 && twUnreadOpacity <= 0.05;
                const baseProgSpoken = hideUntilSpoken && unreadOpacityFactor <= 0.05 && currentTime != null;
                const progressiveTw = unreadBoxMode === 'static_full'
                    ? (unreadBoxOpacityFrac < 0.995 && (baseProgTw || isTypewriter))
                    : (unreadBoxMode === 'progressive' ? (isTypewriter && twRevealedCount >= 0) : baseProgTw);
                const progressiveSpoken = unreadBoxMode === 'static_full'
                    ? (unreadBoxOpacityFrac < 0.995 && (baseProgSpoken || (hideUntilSpoken && currentTime != null)))
                    : (unreadBoxMode === 'progressive' ? (hideUntilSpoken && currentTime != null) : baseProgSpoken);
                let wCounter = 0;
                let cCounter = 0;

                for (let i = 0; i < visibleLines.length; i++) {
                    const line = visibleLines[i];
                    const lineW = lineWidths[i];
                    const lineScale = lineScales[i] || 1.0;
                    const lineHScaled = lineH * lineScale;
                    const scaledLineW = lineW * lineScale;
                    const hasCustomLineScale = Math.abs(lineScale - 1.0) > 0.001;
                    const lineRange = lineWordRanges[i];
                    const lineHasActiveZoom = pushApartEnabled && activeSpokenIdx >= 0 && lineRange
                        && activeSpokenIdx >= lineRange.startWordIdx && activeSpokenIdx < lineRange.endWordIdx;
                    const anchorLineW = lineHasActiveZoom
                        ? (actualLineWidths[i] ?? scaledLineW)
                        : ((finalLineWidths[i] != null && (hasCustomLineScale || finalLineWidths[i] > lineW))
                            ? finalLineWidths[i] : scaledLineW);
                    const effectiveLineW = (actualLineWidths[i] != null && (hasCustomLineScale || actualLineWidths[i] > lineW || lineHasActiveZoom))
                        ? actualLineWidths[i] : scaledLineW;
                    const lineAlignMode = resolveLineAlignMode(i);
                    const xStart = computeAlignedLineX(i, lineAlignMode === 'right' ? effectiveLineW : anchorLineW);
                    const y = backingStartY + (lineTextTopOffsets[i] || 0);

                    if (unreadBoxMode === 'static_full' && unreadBoxOpacityFrac > 0.005 && unreadBoxOpacityFrac < 0.995) {
                        fullStaticLines.push({
                            text: line,
                            x: xStart,
                            y,
                            w: effectiveLineW,
                            h: lineHScaled,
                            fontSize: fontSize * lineScale,
                            fontStr,
                            letterSpacing,
                            lineIndex: i,
                        });
                    }

                    const lineWords = line.split(/\s+/).filter(Boolean);
                    if (!progressiveTw && !progressiveSpoken && !s.only_show_active_word) {
                        backingLines.push({
                            text: line,
                            x: xStart,
                            y,
                            w: effectiveLineW,
                            h: lineHScaled,
                            fontSize: fontSize * lineScale,
                            fontStr,
                            letterSpacing,
                            lineIndex: i,
                        });
                        wCounter += lineWords.length;
                        continue;
                    }

                    let currX = textDirection === 'rtl' ? xStart + effectiveLineW : xStart;
                    const visWords = [];
                    let minWX = Infinity;
                    let maxWX = -Infinity;

                    for (const wordStr of lineWords) {
                        const wordW = this._measureTextWithSpacing(ctx, wordStr, letterSpacing);
                        const wordIdx = wCounter++;
                        const wt = resolvedWordTimings[wordIdx] || {
                            start: segStart + segDur * (wordIdx / totalWordCount),
                            end: segStart + segDur * ((wordIdx + 1) / totalWordCount),
                        };
                        const wordStart = wt.start;
                        const wordEnd = wt.end;
                        let isWordActiveSpoken = false;
                        if (activeSpokenIdx >= 0) {
                            if (wordPopGroups) {
                                const activeTiming = resolvedWordTimings[activeSpokenIdx];
                                isWordActiveSpoken = activeTiming != null
                                    && Math.abs(wordStart - activeTiming.start) < 1e-6
                                    && Math.abs(wordEnd - activeTiming.end) < 1e-6;
                            } else {
                                isWordActiveSpoken = wordIdx === activeSpokenIdx;
                            }
                        }
                        const isHighlightZoom = highlightScaleEnabled && isWordActiveSpoken;
                        let allocScale = 1.0;
                        if (isWordPopRandom) {
                            allocScale = this._computeWordRandomFinalScale(
                                wordIdx, segStart, wordStart,
                                Number(s.word_pop_random_min_scale ?? 0.7),
                                Number(s.word_pop_random_max_scale ?? 1.34)
                            );
                        } else if (isWordPopRandomPulse) {
                            const pMax = Number(s.word_pop_random_pulse_max_scale ?? 1.40);
                            allocScale = Math.max(1.0, pMax * 0.85);
                        } else if (isLetterJump) {
                            const ljScale = Number(s.letter_jump_scale ?? 1.5);
                            if (ljScale > 1.0) allocScale = ljScale;
                        }
                        const slotW = (pushApartEnabled && isHighlightZoom)
                            ? (wordW * Math.max(allocScale, highlightScaleFactor) + pushApartExtraPad * 2) * lineScale
                            : (wordW * lineScale * allocScale);
                        const slotX = textDirection === 'rtl' ? currX - slotW : currX;
                        const wordDrawX = s.only_show_active_word ? (cx - wordW / 2) : slotX;

                        let visText = wordStr;
                        let visW = slotW;
                        let isVis = true;

                        if (s.only_show_active_word) {
                            isVis = currentTime == null || (currentTime >= wordStart && (wordIdx === totalWordCount - 1 ? currentTime <= wordEnd : currentTime < wordEnd));
                        } else if (progressiveTw) {
                            if ((typewriterRevealType === 'sentence' || typewriterRevealType === 'line') && twWordSentenceGroup) {
                                isVis = isTwSentenceRevealed(wordIdx);
                            } else {
                                const chars = getWritingGraphemes(wordStr);
                                const wordUnits = (isZoomTypewriter || typewriterRevealType === 'char') ? chars.length : 1;
                                const revealedUnits = Math.max(0, Math.min(wordUnits, twRevealedCount - cCounter));
                                cCounter += wordUnits;
                                if (revealedUnits <= 0) {
                                    isVis = false;
                                } else if (typewriterRevealType === 'char' && revealedUnits < wordUnits) {
                                    visText = chars.slice(0, revealedUnits).join('');
                                    visW = this._measureTextWithSpacing(ctx, visText, letterSpacing) * lineScale;
                                }
                            }
                        } else if (progressiveSpoken) {
                            isVis = currentTime >= wordStart || wordIdx === activeSpokenIdx;
                        }

                        if (isVis && visText.trim()) {
                            visWords.push({ text: visText, x: wordDrawX, y, w: visW });
                            if (wordDrawX < minWX) minWX = wordDrawX;
                            if (wordDrawX + visW > maxWX) maxWX = wordDrawX + visW;
                        }
                        const gapW = (safeBaseSpaceW_ + this._computeRandomWordSpacing(s, wordIdx, segStart, wordStart)) * lineScale;
                        currX += textDirection === 'rtl' ? -(slotW + gapW) : (slotW + gapW);
                    }

                    if (visWords.length > 0) {
                        backingLines.push({
                            text: visWords.map(w => w.text).join(' '),
                            x: minWX,
                            y,
                            w: Math.max(1, maxWX - minWX),
                            h: lineHScaled,
                            fontSize: fontSize * lineScale,
                            fontStr,
                            letterSpacing,
                            lineIndex: i,
                            words: visWords,
                        });
                    }
                }

                if (fullStaticLines.length > 0) {
                    ctx.save();
                    ctx.globalAlpha = globalAlpha * baseBgAlpha * unreadBoxOpacityFrac;
                    brushEngine.drawTextCutoutBacking(ctx, fullStaticLines, {
                        style: bStyle,
                        color: bgColor,
                        opacity: 1,
                        colormode: bColorMode,
                        padX: padLeft,
                        padY: (padTop + padBottom) * 0.5,
                        padTop,
                        padBottom,
                        time: Number(currentTime) || 0,
                    });
                    ctx.restore();
                }

                if (backingLines.length > 0 && !(unreadBoxMode === 'static_full' && unreadBoxOpacityFrac <= 0.005 && !progressiveTw && !progressiveSpoken)) {
                    ctx.save();
                    ctx.globalAlpha = globalAlpha * (unreadBoxMode === 'static_full' && fullStaticLines.length > 0 ? baseBgAlpha : bgAlpha);
                    brushEngine.drawTextCutoutBacking(ctx, backingLines, {
                        style: bStyle,
                        color: bgColor,
                        opacity: 1,
                        colormode: bColorMode,
                        padX: padLeft,
                        padY: (padTop + padBottom) * 0.5,
                        padTop,
                        padBottom,
                        time: Number(currentTime) || 0,
                    });
                    ctx.restore();
                }
            } else if (isBrush) {
                let brushColor = bgColor;
                let brushDir = 'horizontal';
                if (s.bg_gradient_enabled) {
                    const colors = typeof s.bg_gradient_colors === 'string'
                        ? s.bg_gradient_colors.split(',').map(c => c.trim())
                        : (Array.isArray(s.bg_gradient_colors) ? s.bg_gradient_colors : [bgColor, '#333333']);
                    if (colors.length >= 2) {
                        brushColor = colors.join(',');
                        brushDir = s.bg_gradient_type === 'linear_v' ? 'vertical' : 'horizontal';
                    }
                } else if (s.box_transition_enabled && anim) {
                    const fromColor = this._parseColor(bgColor);
                    const toColor = this._parseColor(s.box_transition_color_to || '#FF6600');
                    const transColor = anim.computeBoxColorTransition(
                        currentTime, segStart, segEnd, wordsInfo,
                        [...fromColor, Math.round(bgAlpha * 255)],
                        [...toColor, Math.round(bgAlpha * 255)]
                    );
                    brushColor = `rgba(${transColor[0]},${transColor[1]},${transColor[2]},${transColor[3] / 255})`;
                }
                const bColorMode = s.box_brush_color_mode || 'tint';
                const bCustomData = s.box_custom_brush_data || null;
                const bSolid = (s.box_brush_solid != null && !isNaN(s.box_brush_solid)) ? Number(s.box_brush_solid) : 100;
                const brushW = Number(s.box_brush_w) || 0;
                const brushH = Number(s.box_brush_h) || 0;
                const brushX = Number(s.box_brush_x) || 0;
                const brushY = Number(s.box_brush_y) || 0;

                if (isAdaptive) {
                    const brushBoxes = [];
                    const brushBaseWidths = [];
                    for (let i = 0; i < visibleLines.length; i++) {
                        const lineW = lineWidths[i];
                        const effectiveLineW = (actualLineWidths[i] != null && actualLineWidths[i] > lineW) ? actualLineWidths[i] : lineW;
                        let xStart = computeAlignedLineX(i, effectiveLineW);
                        const y = tempStartY + (lineTopOffsets[i] || 0);
                        let lRectX = xStart - effectivePadLeft;
                        const glyphBounds = lineGlyphBounds[i] || { top: 0, bottom: lineH, height: lineH };
                        const tightLine = canTightFitGlyphs;
                        let lRectY = y + (tightLine ? glyphBounds.top : 0) - effectivePadTop;
                        let lRectW = effectiveLineW + effectivePadLeft + effectivePadRight;
                        const contentH = tightLine ? glyphBounds.height : (lineHeights[i] || lineH);
                        let lRectH = contentH + effectivePadTop + effectivePadBottom;

                        if (brushW > 0) {
                            const bcx = lRectX + lRectW / 2;
                            lRectW = brushW;
                            lRectX = bcx - lRectW / 2;
                        }
                        if (brushH > 0) {
                            const bcy = lRectY + lRectH / 2;
                            lRectH = brushH;
                            lRectY = bcy - lRectH / 2;
                        }
                        lRectX += brushX;
                        lRectY += brushY;
                        brushBaseWidths.push(lRectW);
                        brushBoxes.push({ x: lRectX, y: lRectY, w: lRectW, h: lRectH });
                    }
                    const wipedBrushWidths = (isBoxWipe && anim && typeof anim.computeBoxWipeLineWidths === 'function')
                        ? anim.computeBoxWipeLineWidths(currentTime, segStart, segEnd, brushBaseWidths)
                        : null;
                    for (let i = 0; i < brushBoxes.length; i++) {
                        const bb = brushBoxes[i];
                        let drawX = bb.x;
                        let drawW = bb.w;
                        if (wipedBrushWidths) {
                            drawW = wipedBrushWidths[i] || 0;
                            if (drawW <= 0.5) continue;
                            if (textDirection === 'rtl') {
                                drawX = (bb.x + bb.w) - drawW;
                            }
                            boxWipeCursorX = textDirection === 'rtl' ? drawX : (drawX + drawW);
                            boxWipeCursorY = (bb.y + bb.h * 0.5) - fontSize * 0.42;
                            boxWipeCursorSize = fontSize;
                            ctx.save();
                            ctx.beginPath();
                            ctx.rect(drawX, bb.y - 12, drawW, bb.h + 24);
                            ctx.clip();
                            brushEngine.drawBrush(ctx, bb.x, bb.y, bb.w, bb.h, bStyle, brushColor, 1, bColorMode, brushDir, bCustomData, bSolid);
                            ctx.restore();
                            continue;
                        }
                        brushEngine.drawBrush(ctx, drawX, bb.y, drawW, bb.h, bStyle, brushColor, 1, bColorMode, brushDir, bCustomData, bSolid);
                    }
                } else {
                    let bx = rectX, by = rectY, bw = rectW, bh = rectH;
                    if (brushW > 0) {
                        const bcx = bx + bw / 2;
                        bw = brushW;
                        bx = bcx - bw / 2;
                    }
                    if (brushH > 0) {
                        const bcy = by + bh / 2;
                        bh = brushH;
                        by = bcy - bh / 2;
                    }
                    bx += brushX;
                    by += brushY;
                    if (isBoxWipe && anim && typeof anim.computeBoxWipeLineWidths === 'function') {
                        const [w] = anim.computeBoxWipeLineWidths(currentTime, segStart, segEnd, [bw]);
                        if (w && w > 0.5) {
                            if (textDirection === 'rtl') bx = (bx + bw) - w;
                            brushEngine.drawBrush(ctx, bx, by, w, bh, bStyle, brushColor, 1, bColorMode, brushDir, bCustomData, bSolid);
                        }
                    } else {
                        brushEngine.drawBrush(ctx, bx, by, bw, bh, bStyle, brushColor, 1, bColorMode, brushDir, bCustomData, bSolid);
                    }
                }
            } else {
                if (boxBlur > 0) {
                    const steps = Math.min(20, Math.max(6, Math.floor(boxBlur * 0.5)));
                    for (let si = steps; si >= 0; si--) {
                        const t = si / Math.max(1, steps);
                        const expand = t * boxBlur;
                        const alphaFactor = Math.exp(-((t * 2.8) ** 2));
                        const layerAlpha = bgAlpha * alphaFactor / steps * 3.5;
                        if (layerAlpha < 0.004) continue;
                        ctx.save();
                        ctx.globalAlpha = globalAlpha * Math.min(1, layerAlpha);
                        ctx.fillStyle = bgColor;
                        buildBoxPath(expand);
                        ctx.fill();
                        ctx.restore();
                    }
                }

                ctx.fillStyle = bgColor;

                // Box color transition
                if (s.box_transition_enabled && anim) {
                    const fromColor = this._parseColor(bgColor);
                    const toColor = this._parseColor(s.box_transition_color_to || '#FF6600');
                    const transColor = anim.computeBoxColorTransition(
                        currentTime, segStart, segEnd, wordsInfo,
                        [...fromColor, Math.round(bgAlpha * 255)],
                        [...toColor, Math.round(bgAlpha * 255)]
                    );
                    ctx.fillStyle = `rgba(${transColor[0]},${transColor[1]},${transColor[2]},${transColor[3] / 255})`;
                }

                // Gradient background
                if (s.bg_gradient_enabled) {
                    const colors = typeof s.bg_gradient_colors === 'string'
                        ? s.bg_gradient_colors.split(',').map(c => c.trim())
                        : (Array.isArray(s.bg_gradient_colors) ? s.bg_gradient_colors : [bgColor, '#333333']);
                    if (colors.length >= 2) {
                        let grad;
                        const gradType = s.bg_gradient_type || 'linear_h';
                        if (gradType === 'linear_v') {
                            grad = ctx.createLinearGradient(rectX, rectY, rectX, rectY + rectH);
                        } else if (gradType === 'center') {
                            grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(rectW, rectH) / 2);
                        } else if (gradType === 'fresnel') {
                            grad = ctx.createLinearGradient(rectX, rectY, rectX + rectW, rectY);
                            const edgeC = colors[0]; const midC = colors[colors.length - 1];
                            grad.addColorStop(0, edgeC);
                            grad.addColorStop(0.15, midC + '1E'); // alpha ~30
                            grad.addColorStop(0.85, midC + '1E');
                            grad.addColorStop(1.0, edgeC);
                            ctx.fillStyle = grad;
                        } else {
                            grad = ctx.createLinearGradient(rectX, rectY, rectX + rectW, rectY);
                        }
                        if (gradType !== 'fresnel') {
                            colors.forEach((c, i) => {
                                grad.addColorStop(i / Math.max(1, colors.length - 1), c);
                            });
                            ctx.fillStyle = grad;
                        }
                    }
                }

                buildBoxPath(0);
                ctx.fill();

                // Highlight overlay
                if (s.bg_gradient_highlight) {
                    const hlGrad = ctx.createLinearGradient(rectX, rectY, rectX, rectY + rectH * 0.3);
                    hlGrad.addColorStop(0, 'rgba(255,255,255,0.24)');
                    hlGrad.addColorStop(1, 'rgba(255,255,255,0)');
                    ctx.fillStyle = hlGrad;
                    buildBoxPath(0);
                    ctx.fill();
                }

                // Independent outer border/stroke around subtitle background box (full / adaptive / connected)
                const boxBorderW = Math.max(0, Number(s.box_border_width) || 0);
                if (boxBorderW > 0) {
                    ctx.save();
                    ctx.globalAlpha = globalAlpha;
                    ctx.strokeStyle = s.box_border_color || '#FFE600';
                    ctx.lineWidth = boxBorderW;
                    ctx.lineJoin = 'round';
                    buildBoxPath(0);
                    ctx.stroke();
                    ctx.restore();
                }
            }
            ctx.restore();
        }

        // ── Flash highlight ──
        if (isFlash && anim) {
            const flashI = anim.computeFlashHighlight(currentTime, segStart, s.flash_duration || 0.1);
            if (flashI > 0.01) {
                ctx.save();
                ctx.globalAlpha = globalAlpha * flashI * 0.8;
                ctx.fillStyle = s.flash_color || '#FFFF00';
                const rad = s.box_radius || 8;
                this._roundRect(ctx, rectX - 4, rectY - 4, rectW + 8, rectH + 8, rad);
                ctx.fill();
                ctx.restore();
            }
        }

        // ── Clip for advanced textbox ──
        if (advEnabled) {
            ctx.save();
            ctx.beginPath();
            ctx.rect(rectX, rectY, rectW, rectH);
            ctx.clip();
        }

        // ── Multi-layer stroke expand (pre-pass) ──
        // These modes control visibility/clipping/blur per word/line. A whole-line pre-pass
        // would leak a hollow expanded outline for unread/hidden words (e.g. light_point_sweep,
        // spotlight_follow, ambient_glow unread masking, ph_unread_blur_px).
        const hasPerWordHaloReveal = Boolean(
            s.ph_halo_mask_enabled
            && (s.ph_halo_mask_mode === 'light_point_sweep' || s.ph_halo_mask_mode === 'spotlight_follow')
        );
        const hasPerWordUnreadMask = hasPerWordHaloReveal
            || Boolean(s.ambient_glow_enabled || style?._ambient_text_final_pass)
            || (Number(s.ph_unread_blur_px) > 0)
            || isLetterJump;
        const needsPerWordStrokeExpand = s.only_show_active_word || Boolean(s.hide_until_spoken) ||
            Boolean(s.highlight_scale_enabled) || hasPerWordUnreadMask || isTypewriter || isMetronome ||
            isWordPopRandom || isWordPopRandomPulse || isBullet || isExtendedCharAnim ||
            isUnderlineSweep || isAnyFeatherWipe || isLineFocus || lineScales.some(sc => Math.abs(sc - 1.0) > 0.001);
        if (s.stroke_expand_enabled && !needsPerWordStrokeExpand) {
            this._renderStrokeExpand(ctx, s, visibleLines, lineWidths, cx, advEnabled, advAlign, advX, advW,
                cy, totalH, lineStep, fontStr, fontSize, letterSpacing, advY, advH, computeAlignedLineX);
        }

        // ── 文字绘制 ──
        if (blurRadius > 0) {
            ctx.filter = `blur(${blurRadius}px)`;
        }
        const { textColor, highColor } = this._resolveTextAndHighlightColors(s, {
            defaultText: '#FFFFFF',
            defaultHigh: '#FFD700',
        });
        const outlineColor = s.color_outline || '#3E2723';
        const outlineAlpha = (s.opacity_outline ?? 255) / 255;
        const configuredDrawBorderWidth = Number(s.border_width);
        const borderW = Number.isFinite(configuredDrawBorderWidth)
            ? Math.max(0, configuredDrawBorderWidth)
            : (s.use_stroke === false ? 0 : 3);
        const useStroke = s.use_stroke !== false;
        const shadowBlur = s.shadow === false ? 0 : (s.shadow_blur || 0);
        const shadowOffX = s.shadow === false ? 0 : (s.shadow_offset_x || 0);
        const shadowOffY = s.shadow === false ? 0 : (s.shadow_offset_y || 0);
        const shadowColor = s.color_shadow || '#000000';
        const shadowAlpha = (s.opacity_shadow ?? 150) / 255;
        const useUnderline = s.use_underline || false;
        const underlineColor = s.color_underline || '#FFD700';

        let startY;
        if (advEnabled) {
            const advValign = (s.advanced_textbox_valign || 'center').toLowerCase();
            if (advValign === 'top') {
                startY = advY;
            } else if (advValign === 'bottom') {
                startY = advY + advH - totalH;
            } else { // center
                startY = cy - totalH / 2;
            }
        } else {
            startY = cy - totalH / 2;
        }
        s._blockGradBounds = {
            x: cx - maxLineW / 2,
            y: startY - borderW,
            w: Math.max(1, maxLineW),
            h: Math.max(1, totalH + borderW * 2 + Math.max(0, shadowOffY)),
        };

        let wordCounter = 0;
        let twCharCounter = 0;
        let animCharCounter = 0;
        const totalAnimChars = isExtendedCharAnim
            ? visibleLines.reduce((sum, ln) => sum + ln.split(/\s+/).filter(Boolean).reduce((c, w) => c + getRenderableCharUnits(w).length, 0), 0)
            : 0;
        const activeHighlightIdx = highlightEnabled ? activeSpokenIdx : -1;
        const sweepLineWidths = (isUnderlineSweep || isAnyFeatherWipe)
            ? visibleLines.map((_, li) => {
                const lw = lineWidths[li] || 0;
                const ls = lineScales[li] || 1.0;
                return Math.max(lw * ls, actualLineWidths[li] ?? 0, finalLineWidths[li] ?? 0);
            })
            : null;
        const speechWipeWordAnchors = (isSpeechFeatherWipe && sweepLineWidths)
            ? this._buildSpeechWipeWordAnchors(ctx, visibleLines, lineScales, sweepLineWidths, resolvedWordTimings, {
                letterSpacing,
                wordSpacing,
                segStart,
                segEnd,
                totalWordCount,
                style: s,
            })
            : null;
        const underlineSweepState = (isSpeechFeatherWipe && anim && typeof anim.computeSpeechFeatherWipeState === 'function')
            ? anim.computeSpeechFeatherWipeState(currentTime, segStart, segEnd, sweepLineWidths, {
                sweepDuration: s.anim_in_duration,
                fontSize,
                wordAnchors: speechWipeWordAnchors,
            })
            : ((isFeatherWipe && anim && typeof anim.computeFeatherWipeState === 'function')
                ? anim.computeFeatherWipeState(currentTime, segStart, segEnd, sweepLineWidths, {
                    sweepDuration: s.anim_in_duration,
                    fontSize,
                })
                : ((isUnderlineSweep && anim && typeof anim.computeUnderlineSweepState === 'function')
                    ? anim.computeUnderlineSweepState(currentTime, segStart, segEnd, sweepLineWidths, {
                        sweepDuration: s.anim_in_duration,
                        fontSize,
                    })
                    : null));
        const isUnderlineSweepScanning = Boolean(
            underlineSweepState && underlineSweepState.active && (isAnyFeatherWipe || underlineSweepState.sweepProgress < 0.999)
        );
        const sweepCharRevealFn = (isUnderlineSweepScanning && anim)
            ? ((isSpeechFeatherWipe && typeof anim.computeSpeechFeatherWipeCharReveal === 'function')
                ? anim.computeSpeechFeatherWipeCharReveal
                : ((isFeatherWipe && typeof anim.computeFeatherWipeCharReveal === 'function')
                    ? anim.computeFeatherWipeCharReveal
                    : (typeof anim.computeUnderlineSweepCharReveal === 'function'
                        ? anim.computeUnderlineSweepCharReveal
                        : null)))
            : null;
        const underlineSweepLineGeoms = [];
        let lineSweepAccumBefore = 0;
        const archCurveVal = Number(s.text_arch_curve) || 0;
        const isArchedText = Math.abs(archCurveVal) >= 1;
        const archBlockHalfSpan = isArchedText ? Math.max(1, maxLineW / 2) : 0;
        const useUnifiedStrokeFillPasses = Boolean(
            useStroke && !s.stroke_expand_enabled && !s.dynamic_box && !s.ambient_glow_enabled
            && !(Number(s.ph_unread_blur_px) > 0) && !s.ph_alternating_glass_chip
            && borderW >= 3 && !isTypewriter && !isExtendedCharAnim && !isUnderlineSweepScanning && !isArchedText
        );
        const deferredFillPasses = [];
        const pendingAmbientGlowOrbs = [];
        const subtitleCursorEnabled = Boolean(s.subtitle_cursor_enabled && !style?._ambient_text_final_pass);
        let subCursorX = null;
        let subCursorY = null;
        let subCursorSize = fontSize;
        let subCursorFallbackX = null;
        let subCursorFallbackY = null;
        let subCursorFallbackSize = fontSize;
        const phRenderedLineGeoms = [];
        let phSpotlightCenter = null;
        let phLightPointSweep = null;

        // ── 🇵🇭 菲律宾白光晕云团蒙版 / 聚光白晕球 / 精致小光点划过显字 (蒙版颜色/大小/透明度面板可调) ──
        if (s.ph_halo_mask_enabled && !style?._ambient_text_final_pass) {
            const [hr, hg, hb] = this._parseColor(s.ph_halo_mask_color || '#FFFFFF');
            const haloAlpha = Math.max(0, Math.min(1, Number(s.ph_halo_mask_opacity ?? 88) / 100)) * globalAlpha;
            const isLightPointSweep = s.ph_halo_mask_mode === 'light_point_sweep';
            const haloRadius = Math.max(20, Number(s.ph_halo_mask_radius) || (isLightPointSweep ? 65 : 260));
            if (haloAlpha > 0.005) {
                if (isLightPointSweep) {
                    // Collect exact per-word coordinates across visible lines for continuous left->right light-point glide
                    const wordSpots = [];
                    let scanCounter = 0;
                    for (let li = 0; li < visibleLines.length; li++) {
                        const lWords = visibleLines[li].split(/\s+/).filter(Boolean);
                        const lScale = lineScales[li] || 1.0;
                        const lW = lineWidths[li] * lScale;
                        const effLW = (actualLineWidths[li] != null && actualLineWidths[li] > lineWidths[li]) ? actualLineWidths[li] : lW;
                        const xSt = computeAlignedLineX(li, effLW);
                        const ly = startY + (lineTextTopOffsets[li] || 0);
                        let lx = textDirection === 'rtl' ? xSt + effLW : xSt;
                        for (const lwStr of lWords) {
                            const wPx = this._measureTextWithSpacing(ctx, lwStr, letterSpacing) * lScale;
                            const wTiming = resolvedWordTimings[scanCounter] || { start: segStart, end: segEnd };
                            const leftX = textDirection === 'rtl' ? (lx - wPx) : lx;
                            const rightX = textDirection === 'rtl' ? lx : (lx + wPx);
                            wordSpots.push({
                                wordIdx: scanCounter,
                                lineIdx: li,
                                startX: textDirection === 'rtl' ? rightX : leftX,
                                endX: textDirection === 'rtl' ? leftX : rightX,
                                leftX,
                                rightX,
                                width: wPx,
                                centerY: ly + (lineH * lScale) * 0.52,
                                start: wTiming.start,
                                end: Math.max(wTiming.start + 0.05, wTiming.end),
                            });
                            const rGap = this._computeRandomWordSpacing(s, scanCounter, segStart, wTiming.start);
                            const adv = wPx + (safeBaseSpaceW_ + rGap) * lScale;
                            lx += textDirection === 'rtl' ? -adv : adv;
                            scanCounter++;
                        }
                    }

                    if (wordSpots.length > 0) {
                        const sweepDir = textDirection === 'rtl' ? -1 : 1;
                        let spX = wordSpots[0].startX;
                        let spY = wordSpots[0].centerY;
                        let activeLineIdx = wordSpots[0].lineIdx;
                        let orbAlpha = haloAlpha;
                        let doneAll = false;

                        if (currentTime == null) {
                            const previewIdx = Math.min(wordSpots.length - 1, Math.floor(wordSpots.length * 0.65));
                            const spot = wordSpots[previewIdx];
                            spX = spot.endX;
                            spY = spot.centerY;
                            activeLineIdx = spot.lineIdx;
                            orbAlpha = haloAlpha;
                        } else {
                            let hitIdx = -1;
                            for (let k = wordSpots.length - 1; k >= 0; k--) {
                                if (currentTime >= wordSpots[k].start - 1e-6) {
                                    hitIdx = k;
                                    break;
                                }
                            }
                            if (hitIdx < 0) {
                                const first = wordSpots[0];
                                const preLead = Math.max(0, 1 - (first.start - currentTime) / 0.14);
                                spX = first.startX;
                                spY = first.centerY;
                                activeLineIdx = first.lineIdx;
                                orbAlpha = haloAlpha * preLead;
                            } else {
                                const spot = wordSpots[hitIdx];
                                const nextSpot = wordSpots[hitIdx + 1] || null;
                                if (currentTime <= spot.end) {
                                    const frac = Math.max(0.06, Math.min(1, (currentTime - spot.start) / Math.max(0.05, spot.end - spot.start)));
                                    spX = spot.startX + (spot.endX - spot.startX) * frac;
                                    spY = spot.centerY;
                                    activeLineIdx = spot.lineIdx;
                                    orbAlpha = haloAlpha;
                                } else if (nextSpot && nextSpot.lineIdx === spot.lineIdx && nextSpot.start > spot.end) {
                                    const gapFrac = Math.max(0, Math.min(1, (currentTime - spot.end) / Math.max(0.04, nextSpot.start - spot.end)));
                                    spX = spot.endX + (nextSpot.startX - spot.endX) * gapFrac;
                                    spY = spot.centerY;
                                    activeLineIdx = spot.lineIdx;
                                    orbAlpha = haloAlpha * 0.94;
                                } else if (nextSpot && nextSpot.lineIdx !== spot.lineIdx) {
                                    const lineGap = Math.max(0.05, nextSpot.start - spot.end);
                                    const elapsed = currentTime - spot.end;
                                    if (elapsed < lineGap * 0.65) {
                                        const tOut = Math.min(1, elapsed / Math.max(0.05, lineGap * 0.65));
                                        spX = spot.endX + sweepDir * haloRadius * 0.35 * tOut;
                                        spY = spot.centerY;
                                        activeLineIdx = spot.lineIdx;
                                        orbAlpha = haloAlpha * (1 - tOut * 0.65);
                                    } else {
                                        const tIn = Math.min(1, (elapsed - lineGap * 0.65) / Math.max(0.05, lineGap * 0.35));
                                        spX = nextSpot.startX;
                                        spY = nextSpot.centerY;
                                        activeLineIdx = nextSpot.lineIdx;
                                        orbAlpha = haloAlpha * (0.35 + 0.65 * tIn);
                                    }
                                } else {
                                    const after = currentTime - spot.end;
                                    const fadeDur = 0.36;
                                    const fadeP = Math.max(0, 1 - after / fadeDur);
                                    const drift = Math.min(1, after / fadeDur) * haloRadius * 0.55 * sweepDir;
                                    spX = spot.endX + drift;
                                    spY = spot.centerY;
                                    activeLineIdx = spot.lineIdx;
                                    orbAlpha = haloAlpha * fadeP;
                                    doneAll = after >= fadeDur;
                                }
                            }
                        }

                        phLightPointSweep = {
                            spX,
                            spY,
                            activeLineIdx,
                            orbAlpha,
                            doneAll,
                            radius: haloRadius,
                            dir: sweepDir,
                            rgb: [hr, hg, hb],
                        };

                        // Layer 1 (behind text): tight localized soft halo strictly hugging the moving light-point (no screen-wide fog!)
                        if (orbAlpha > 0.01) {
                            const backRx = haloRadius * 1.15;
                            const backRy = haloRadius * 0.62;
                            const backCx = spX - sweepDir * haloRadius * 0.22;
                            ctx.save();
                            ctx.translate(backCx, spY);
                            ctx.scale(backRx / haloRadius, backRy / haloRadius);
                            const lpBack = ctx.createRadialGradient(0, 0, 0, 0, 0, haloRadius);
                            lpBack.addColorStop(0, `rgba(${hr}, ${hg}, ${hb}, ${(orbAlpha * 0.52).toFixed(3)})`);
                            lpBack.addColorStop(0.45, `rgba(${hr}, ${hg}, ${hb}, ${(orbAlpha * 0.18).toFixed(3)})`);
                            lpBack.addColorStop(1, `rgba(${hr}, ${hg}, ${hb}, 0)`);
                            ctx.fillStyle = lpBack;
                            ctx.beginPath();
                            ctx.arc(0, 0, haloRadius, 0, Math.PI * 2);
                            ctx.fill();
                            ctx.restore();
                        }
                    }
                } else if (s.ph_halo_mask_mode === 'spotlight_follow') {
                    // Pre-locate active spoken/revealed word center so the spotlight ball glides smoothly with speech
                    let targetWIdx = activeSpokenIdx >= 0 ? activeSpokenIdx : 0;
                    if (currentTime != null && activeSpokenIdx < 0) {
                        for (let k = resolvedWordTimings.length - 1; k >= 0; k--) {
                            if (currentTime >= resolvedWordTimings[k].start - 1e-6) { targetWIdx = k; break; }
                        }
                    }
                    let scanCounter = 0;
                    for (let li = 0; li < visibleLines.length; li++) {
                        const lWords = visibleLines[li].split(/\s+/).filter(Boolean);
                        const lScale = lineScales[li] || 1.0;
                        const lW = lineWidths[li] * lScale;
                        const effLW = (actualLineWidths[li] != null && actualLineWidths[li] > lineWidths[li]) ? actualLineWidths[li] : lW;
                        const xSt = computeAlignedLineX(li, effLW);
                        const ly = startY + (lineTextTopOffsets[li] || 0);
                        let lx = textDirection === 'rtl' ? xSt + effLW : xSt;
                        for (const lwStr of lWords) {
                            const wPx = this._measureTextWithSpacing(ctx, lwStr, letterSpacing) * lScale;
                            const wTiming = resolvedWordTimings[scanCounter] || { start: segStart, end: segEnd };
                            if (scanCounter === targetWIdx) {
                                const frac = (currentTime != null && wTiming.end > wTiming.start)
                                    ? Math.max(0, Math.min(1, (currentTime - wTiming.start) / (wTiming.end - wTiming.start)))
                                    : 0.5;
                                const sx = textDirection === 'rtl' ? (lx - wPx * frac) : (lx + wPx * (0.25 + 0.55 * frac));
                                phSpotlightCenter = { x: sx, y: ly + (lineH * lScale) * 0.5 };
                                break;
                            }
                            const rGap = this._computeRandomWordSpacing(s, scanCounter, segStart, wTiming.start);
                            const adv = wPx + (safeBaseSpaceW_ + rGap) * lScale;
                            lx += textDirection === 'rtl' ? -adv : adv;
                            scanCounter++;
                        }
                        if (phSpotlightCenter) break;
                    }
                    const spX = phSpotlightCenter ? phSpotlightCenter.x : cx;
                    const spY = phSpotlightCenter ? phSpotlightCenter.y : (startY + totalH * 0.5);
                    ctx.save();
                    const spGrad = ctx.createRadialGradient(spX, spY, 0, spX, spY, haloRadius);
                    spGrad.addColorStop(0, `rgba(${hr}, ${hg}, ${hb}, ${Math.min(1, haloAlpha).toFixed(3)})`);
                    spGrad.addColorStop(0.38, `rgba(${hr}, ${hg}, ${hb}, ${(haloAlpha * 0.78).toFixed(3)})`);
                    spGrad.addColorStop(0.70, `rgba(${hr}, ${hg}, ${hb}, ${(haloAlpha * 0.28).toFixed(3)})`);
                    spGrad.addColorStop(1, `rgba(${hr}, ${hg}, ${hb}, 0)`);
                    ctx.fillStyle = spGrad;
                    ctx.beginPath();
                    ctx.arc(spX, spY, haloRadius, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.restore();
                } else {
                    // Wide elliptical luminous cloud cushion behind the subtitle block
                    const cloudCx = cx;
                    const cloudCy = startY + totalH * 0.5;
                    const rx = Math.max(haloRadius * 1.25, maxLineW * 0.62 + haloRadius * 0.48);
                    const ry = Math.max(haloRadius * 0.68, totalH * 0.65 + haloRadius * 0.34);
                    ctx.save();
                    ctx.translate(cloudCx, cloudCy);
                    ctx.scale(rx / haloRadius, ry / haloRadius);
                    const clGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, haloRadius);
                    clGrad.addColorStop(0, `rgba(${hr}, ${hg}, ${hb}, ${Math.min(1, haloAlpha).toFixed(3)})`);
                    clGrad.addColorStop(0.42, `rgba(${hr}, ${hg}, ${hb}, ${(haloAlpha * 0.80).toFixed(3)})`);
                    clGrad.addColorStop(0.74, `rgba(${hr}, ${hg}, ${hb}, ${(haloAlpha * 0.26).toFixed(3)})`);
                    clGrad.addColorStop(1, `rgba(${hr}, ${hg}, ${hb}, 0)`);
                    ctx.fillStyle = clGrad;
                    ctx.beginPath();
                    ctx.arc(0, 0, haloRadius, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.restore();
                }
            }
        }

        for (let i = 0; i < visibleLines.length; i++) {
            const line = visibleLines[i];
            const lineW = lineWidths[i];
            const lineScale = lineScales[i] || 1.0;
            const lineHScaled = lineH * lineScale;
            const scaledLineW = lineW * lineScale;
            const hasCustomLineScale = Math.abs(lineScale - 1.0) > 0.001;
            const lineRange = lineWordRanges[i];
            const lineHasActiveZoom = pushApartEnabled && activeSpokenIdx >= 0 && lineRange
                && activeSpokenIdx >= lineRange.startWordIdx && activeSpokenIdx < lineRange.endWordIdx;

            // Text alignment — 当行内有放大推开词时按实际展开行宽动态居中，否则使用最终行宽稳定锚定
            const anchorLineW = lineHasActiveZoom
                ? (actualLineWidths[i] ?? scaledLineW)
                : ((finalLineWidths[i] != null && (hasCustomLineScale || finalLineWidths[i] > lineW))
                    ? finalLineWidths[i] : scaledLineW);
            const effectiveLineW = (actualLineWidths[i] != null && (hasCustomLineScale || actualLineWidths[i] > lineW || lineHasActiveZoom))
                ? actualLineWidths[i] : scaledLineW;
            const lineAlignMode = resolveLineAlignMode(i);
            const xStart = computeAlignedLineX(i, lineAlignMode === 'right' ? effectiveLineW : anchorLineW);
            const lineArchCenterX = lineAlignMode === 'center' ? cx : (xStart + effectiveLineW / 2);
            const lineArchCfg = isArchedText
                ? { archCenterX: lineArchCenterX, fontSize, archCurve: archCurveVal, maxHalfSpan: archBlockHalfSpan }
                : null;

            const y = startY + (lineTextTopOffsets[i] || 0);
            const currentSweepLineW = (sweepLineWidths && sweepLineWidths[i] != null)
                ? sweepLineWidths[i]
                : Math.max(1, effectiveLineW || anchorLineW || lineW);
            const currentLineSweepStartDist = lineSweepAccumBefore;
            lineSweepAccumBefore += currentSweepLineW;
            if (isUnderlineSweep) {
                underlineSweepLineGeoms.push({
                    xStart,
                    y,
                    lineW: currentSweepLineW,
                    lineScale,
                    glyphBottom: y + (lineGlyphBounds[i]?.bottom ?? fontSize * 0.88) * lineScale,
                });
            }
            const lineGradBounds = {
                x: xStart,
                y,
                w: Math.max(1, effectiveLineW || anchorLineW || lineW),
                h: Math.max(1, lineHScaled),
            };
            phRenderedLineGeoms.push({
                lineIdx: i,
                xStart,
                y,
                w: Math.max(1, effectiveLineW || anchorLineW || lineW),
                h: Math.max(1, lineHScaled),
                hasActiveWord: Boolean(lineRange && activeSpokenIdx >= lineRange.startWordIdx && activeSpokenIdx < lineRange.endWordIdx),
            });

            // Bullet reveal: per-line alpha
            let lineAlpha = 1.0;
            if (anim && isBullet) {
                lineAlpha = anim.computeBulletRevealLineAlpha(
                    currentTime, segStart, segEnd, i, visibleLines.length,
                    s.bullet_stagger || 0.15
                );
                if (lineAlpha < 0.01) {
                    const lineWords = line.split(/\s+/);
                    wordCounter += lineWords.length;
                    continue;
                }
            }

            const lineWords = line.split(/\s+/).filter(Boolean);
            let currX = textDirection === 'rtl' ? xStart + effectiveLineW : xStart;

            for (const wordStr of lineWords) {
                const wordW = this._measureTextWithSpacing(ctx, wordStr, letterSpacing);
                const baseSpaceW = ctx.measureText(' ').width + wordSpacing;

                // Current word timing & highlight
                wordCounter++;
                const wordIdx = wordCounter - 1;
                const wt = resolvedWordTimings[wordIdx] || {
                    start: segStart + segDur * (wordIdx / totalWordCount),
                    end: segStart + segDur * ((wordIdx + 1) / totalWordCount),
                };
                const wordStart = wt.start;
                const wordEnd = wt.end;

                let isActiveSpoken = false;
                let isCumulativeSpoken = false;
                if (activeSpokenIdx >= 0) {
                    if (wordPopGroups) {
                        const activeTiming = resolvedWordTimings[activeSpokenIdx];
                        isActiveSpoken = activeTiming != null
                            && Math.abs(wordStart - activeTiming.start) < 1e-6
                            && Math.abs(wordEnd - activeTiming.end) < 1e-6;
                        isCumulativeSpoken = activeTiming != null && wordStart <= activeTiming.start + 1e-6;
                    } else {
                        isActiveSpoken = wordIdx === activeSpokenIdx;
                        isCumulativeSpoken = wordIdx <= activeSpokenIdx;
                    }
                }
                const isHighlight = highlightEnabled && (s.highlight_cumulative ? isCumulativeSpoken : isActiveSpoken);
                const isHighlightZoom = highlightScaleEnabled && isActiveSpoken;

                let allocScale = 1.0;
                if (isWordPopRandom) {
                    allocScale = this._computeWordRandomFinalScale(
                        wordIdx, segStart, wordStart,
                        Number(s.word_pop_random_min_scale ?? 0.7),
                        Number(s.word_pop_random_max_scale ?? 1.34)
                    );
                } else if (isWordPopRandomPulse) {
                    const pMax = Number(s.word_pop_random_pulse_max_scale ?? 1.40);
                    allocScale = Math.max(1.0, pMax * 0.85);
                } else if (isLetterJump) {
                    const ljScale = Number(s.letter_jump_scale ?? 1.5);
                    if (ljScale > 1.0) allocScale = ljScale;
                }

                const slotW = (pushApartEnabled && isHighlightZoom)
                    ? (wordW * Math.max(allocScale, highlightScaleFactor) + pushApartExtraPad * 2) * lineScale
                    : (wordW * lineScale * allocScale);
                const slotX = textDirection === 'rtl' ? currX - slotW : currX;

                const isWordActive = !s.only_show_active_word || (currentTime == null || isActiveSpoken || (activeSpokenIdx < 0 && currentTime >= wordStart && (wordIdx === totalWordCount - 1 ? currentTime <= wordEnd : currentTime < wordEnd)));
                const wordCenterX = s.only_show_active_word ? cx : (slotX + slotW / 2);
                const drawX = wordCenterX - (wordW * lineScale) / 2;
                const textDrawX = wordCenterX - wordW / 2;

                const wordCenterY = y + lineHScaled / 2;
                let wordY = y;

                // Word Pop 会在绘制阶段放大当前词。色块也必须采用相同
                // 缩放，否则文字回弹时会跑出色块，或看起来整体错位。
                let dynamicWordScale = 1.0;
                if (anim && (isWordPopRandom || isWordPopRandomPulse) && currentTime >= wordStart) {
                    if (isWordPopRandomPulse && typeof anim.computeWordRandomPulseScale === 'function') {
                        dynamicWordScale = anim.computeWordRandomPulseScale(
                            currentTime, wordStart, wordEnd, wordIdx, segStart,
                            Number(s.word_pop_random_pulse_min_scale ?? 1.08),
                            Number(s.word_pop_random_pulse_max_scale ?? 1.38),
                            Number(s.word_pop_random_pulse_duration ?? 0.22)
                        );
                    } else {
                        dynamicWordScale = anim.computeWordRandomPopScale(
                            currentTime, wordStart, wordEnd, wordIdx, segStart,
                            Number(s.word_pop_random_min_scale ?? 0.7),
                            Number(s.word_pop_random_max_scale ?? 1.34),
                            Number(s.word_pop_random_duration ?? 0.22)
                        );
                    }
                }

                // Metronome visibility
                let metroVisible = true;
                if (anim && isMetronome) {
                    metroVisible = anim.computeMetronomeWordVisible(
                        currentTime, segStart, segEnd,
                        wordIdx, totalWordCount,
                        s.metronome_bpm || 120
                    );
                }

                // ── Alternating warm frosted-glass word chip (PH-15 G11) ──
                if (s.ph_alternating_glass_chip && (wordIdx % 2 === 1) && isWordActive && (currentTime == null || currentTime >= wordStart - 0.02)) {
                    const chipPadX = Math.max(12, fontSize * 0.22) * lineScale;
                    const chipPadY = Math.max(6, fontSize * 0.11) * lineScale;
                    const chipW = wordW * lineScale + chipPadX * 2;
                    const chipH = lineHScaled + chipPadY * 2;
                    const chipX = wordCenterX - chipW / 2;
                    const chipY = wordCenterY - chipH / 2;
                    const [gr, gg, gb] = this._parseColor(s.color_bg || '#FFFBEB');
                    const chipOp = Math.max(0.18, Math.min(0.95, Number(s.opacity_bg ?? 115) / 255));
                    ctx.save();
                    ctx.globalAlpha = globalAlpha * lineAlpha;
                    ctx.shadowColor = `rgba(${gr}, ${gg}, ${gb}, 0.55)`;
                    ctx.shadowBlur = 18;
                    this._roundRect(ctx, chipX, chipY, chipW, chipH, s.box_radius ?? 14);
                    ctx.fillStyle = `rgba(${gr}, ${gg}, ${gb}, ${chipOp.toFixed(3)})`;
                    ctx.fill();
                    ctx.shadowBlur = 0;
                    ctx.lineWidth = 2;
                    ctx.strokeStyle = `rgba(255, 255, 255, ${Math.min(0.9, chipOp + 0.28).toFixed(3)})`;
                    ctx.stroke();
                    ctx.restore();
                }

                // ── Dynamic highlight box ──
                const metroHidden = isMetronome && !metroVisible && Number(s.metro_unread_opacity ?? 100) <= 0;
                if (isActiveSpoken && s.dynamic_box && isWordActive && !metroHidden) {
                    const effectiveBoxScale = dynamicWordScale * (isHighlightZoom ? highlightScaleFactor : 1.0);
                    this._drawDynamicHighlightBox(ctx, s, {
                        x: drawX,
                        y,
                        w: wordW * lineScale,
                        h: lineHScaled,
                    }, {
                        scale: effectiveBoxScale,
                        centerX: wordCenterX,
                        centerY: wordCenterY,
                        baseAlpha: globalAlpha * lineAlpha,
                        wordStart,
                        wordEnd,
                        currentTime,
                        anim,
                    });
                }

                // ── Letter jump scale ──
                let letterJumpScale = 1.0;
                if (anim && isLetterJump && currentTime != null && currentTime >= wordStart && currentTime <= wordEnd) {
                    letterJumpScale = anim.computeLetterJumpScale(
                        currentTime, wordStart, wordEnd,
                        s.letter_jump_scale || 1.5, s.letter_jump_duration || 0.2
                    );
                }

                const effectiveWordGateStart = (isTypewriter && (typewriterRevealType === 'sentence' || typewriterRevealType === 'line') && twWordSentenceGroup?.[wordIdx])
                    ? twWordSentenceGroup[wordIdx].start
                    : wordStart;
                let wordOpacity = lineAlpha;
                let phWordBlurPx = 0;
                let phLightSweepPartial = null;
                const phCfgBlur = Math.max(0, Number(s.ph_unread_blur_px) || 0);
                if (s.only_show_active_word && currentTime != null && !isWordActive) {
                    wordOpacity = 0.0;
                } else if (phLightPointSweep && currentTime != null) {
                    if (phLightPointSweep.doneAll || i < phLightPointSweep.activeLineIdx) {
                        wordOpacity = lineAlpha;
                    } else if (i > phLightPointSweep.activeLineIdx) {
                        wordOpacity = 0.0;
                    } else {
                        const lpFeather = Math.max(24, phLightPointSweep.radius * 0.85);
                        const wordLeftPx = drawX;
                        const wordRightPx = drawX + wordW * lineScale;
                        if (textDirection === 'rtl') {
                            if (wordLeftPx >= phLightPointSweep.spX + lpFeather * 0.25) {
                                wordOpacity = lineAlpha;
                            } else if (wordRightPx <= phLightPointSweep.spX - lpFeather * 0.55) {
                                wordOpacity = 0.0;
                            } else {
                                phLightSweepPartial = {
                                    clipX: phLightPointSweep.spX - lpFeather * 0.12,
                                    clipW: Math.max(4, (wordRightPx + 40) - (phLightPointSweep.spX - lpFeather * 0.12)),
                                    isRtl: true,
                                };
                            }
                        } else {
                            if (wordRightPx <= phLightPointSweep.spX - lpFeather * 0.25) {
                                wordOpacity = lineAlpha;
                            } else if (wordLeftPx >= phLightPointSweep.spX + lpFeather * 0.55) {
                                wordOpacity = 0.0;
                            } else {
                                const clipLeft = wordLeftPx - 40;
                                phLightSweepPartial = {
                                    clipX: clipLeft,
                                    clipW: Math.max(4, (phLightPointSweep.spX + lpFeather * 0.12) - clipLeft),
                                    isRtl: false,
                                };
                            }
                        }
                    }
                } else if (s.ph_halo_mask_enabled && s.ph_halo_mask_mode === 'spotlight_follow' && currentTime != null) {
                    if (currentTime < effectiveWordGateStart) {
                        wordOpacity = 0.0;
                    } else if (currentTime < effectiveWordGateStart + 0.14) {
                        wordOpacity *= Math.max(0.08, (currentTime - effectiveWordGateStart) / 0.14);
                    }
                } else if ((s.ambient_glow_enabled || style?._ambient_text_final_pass)
                    && currentTime != null && currentTime < effectiveWordGateStart) {
                    wordOpacity = 0.0;
                } else if (phCfgBlur > 0 && currentTime != null) {
                    if (currentTime < effectiveWordGateStart) {
                        phWordBlurPx = phCfgBlur;
                        wordOpacity *= Math.max(0.28, unreadOpacityFactor > 0 ? unreadOpacityFactor : 0.42);
                    } else if (currentTime < effectiveWordGateStart + 0.24) {
                        const clearP = (currentTime - effectiveWordGateStart) / 0.24;
                        phWordBlurPx = phCfgBlur * (1 - clearP);
                        const baseMistOp = Math.max(0.28, unreadOpacityFactor > 0 ? unreadOpacityFactor : 0.42);
                        wordOpacity *= (baseMistOp + (1 - baseMistOp) * clearP);
                    }
                } else if (hideUntilSpoken && currentTime != null && currentTime < effectiveWordGateStart && !isActiveSpoken) {
                    wordOpacity *= unreadOpacityFactor;
                }
                const lineTextColor = (phLineColorList && phLineColorList.length > 0)
                    ? (phLineColorList[Math.min(i, phLineColorList.length - 1)] || textColor)
                    : textColor;
                const divineMatch = this._resolvePhDivineWordMatch(wordStr, s);
                let wordColor = isHighlight
                    ? ((divineMatch.matched && String(highColor).toLowerCase() === String(textColor).toLowerCase()) ? divineMatch.color : highColor)
                    : (divineMatch.matched ? divineMatch.color : lineTextColor);
                let wordStrokeColor = (isHighlight && s.color_high_outline)
                    ? s.color_high_outline
                    : (divineMatch.matched && divineMatch.outlineColor ? divineMatch.outlineColor : outlineColor);
                if (s.dim_to_white_karaoke && !isTypewriter && !isMetronome && currentTime != null) {
                    const dimBase = textColor || '#6E6E6E';
                    const dimTarget = highlightEnabled ? (highColor || '#FFFFFF') : dimBase;
                    if (!highlightEnabled || currentTime < wordStart) {
                        wordColor = dimBase;
                    } else {
                        const rampDur = Math.max(0.08, Math.min(0.22, (wordEnd - wordStart) * 0.85 || 0.18));
                        const frac = Math.max(0, Math.min(1, (currentTime - wordStart) / rampDur));
                        const solidHex = (c, fb) => String(c || fb).split(',')[0].trim() || fb;
                        wordColor = frac >= 0.99
                            ? dimTarget
                            : _mixStickerHex(solidHex(dimBase, '#6E6E6E'), solidHex(dimTarget, '#FFFFFF'), frac);
                    }
                }
                let typewriterPartial = null;
                let zoomTwActivePop = null;

                if (isTypewriter) {
                    const chars = getWritingGraphemes(wordStr);
                    const wordUnits = (isZoomTypewriter || typewriterRevealType === 'char') ? chars.length : 1;
                    const wordStartCharIdx = twCharCounter;
                    const revealedUnits = ((typewriterRevealType === 'sentence' || typewriterRevealType === 'line') && twWordSentenceGroup)
                        ? (isTwSentenceRevealed(wordIdx) ? wordUnits : 0)
                        : (twRevealedCount < 0 ? wordUnits
                            : Math.max(0, Math.min(wordUnits, twRevealedCount - twCharCounter)));
                    if (twRevealedCount >= 0) {
                        if (revealedUnits === 0) {
                            wordColor = s.tw_unrevealed_color || '#808080';
                            wordStrokeColor = s.tw_unrevealed_stroke_color || '#404040';
                            wordOpacity *= twUnreadOpacity;
                        } else {
                            // Do not override the user's normal text/stroke
                            // settings with the legacy typewriter defaults.
                            wordColor = isHighlight ? highColor : (s.tw_revealed_color || textColor);
                            wordStrokeColor = s.tw_revealed_stroke_color || outlineColor;
                        }
                        if (isZoomTypewriter && zoomTwState && revealedUnits > 0 &&
                            zoomTwState.activeCharIdx === (wordStartCharIdx + revealedUnits - 1) &&
                            zoomTwState.activeCharProgress < 0.999) {
                            zoomTwActivePop = {
                                prefix: chars.slice(0, revealedUnits - 1).join(''),
                                activeChar: chars[revealedUnits - 1] || '',
                                progress: zoomTwState.activeCharProgress,
                            };
                        } else if (typewriterRevealType === 'char' && revealedUnits > 0 && revealedUnits < wordUnits) {
                            typewriterPartial = {
                                revealed: chars.slice(0, revealedUnits).join(''),
                                unrevealed: chars.slice(revealedUnits).join(''),
                            };
                        }
                    }
                    twCharCounter += wordUnits;
                }

                if (isMetronome) {
                    if (metroVisible) {
                        wordColor = isHighlight ? highColor : (s.metro_read_color || textColor);
                        wordStrokeColor = s.metro_read_stroke_color || outlineColor;
                    } else {
                        wordColor = s.metro_unread_color || '#808080';
                        wordStrokeColor = s.metro_unread_stroke_color || '#404040';
                        // 0 是用户有效设置（完全隐藏未读字），不能用 || 回退到 100。
                        const metroUnreadOpacity = s.metro_unread_opacity ?? 100;
                        wordOpacity *= Math.max(0, Math.min(1, Number(metroUnreadOpacity) / 255));
                    }
                }

                // ── Word pop random (逐词弹出+随机大小) ──
                let randomPopScale = 1.0;
                if (anim && (isWordPopRandom || isWordPopRandomPulse)) {
                    const unreadOpacity = Math.max(0, Math.min(1, Number(s.word_pop_random_unread_opacity ?? 0.0)));
                    const readOpacity = Math.max(0, Math.min(1, Number(s.word_pop_random_read_opacity ?? 1.0)));
                    if (currentTime < wordStart && !isActiveSpoken) {
                        wordOpacity *= unreadOpacity;
                    } else if (!s.only_show_active_word && !(isActiveSpoken && readOpacity <= 0.01)) {
                        wordOpacity *= readOpacity;
                    }

                    if (currentTime >= wordStart || isActiveSpoken) {
                        randomPopScale = dynamicWordScale;
                    }
                }

                // ── Vertical offset for char bounce ──
                if (anim && isCharBounce) {
                    const bounceOff = anim.computeCharBounceOffset(
                        currentTime, wordIdx,
                        segStart, segDur, totalWordCount,
                        cbHeight, cbStagger
                    );
                    wordY = y + bounceOff;
                }

                // ── Bullet reveal alpha ──
                if (isBullet && lineAlpha < 0.999 && isWordActive) {
                    ctx.save();
                    ctx.globalAlpha = ctx.globalAlpha * lineAlpha;
                }

                // ── Holy glow around text (能量归一化高斯柔光，大半径绝不过曝发白成糊块) ──
                if (isHolyGlow && !style?._ambient_text_final_pass && holyGlowRadius > 0 && isWordActive && wordOpacity > 0.001) {
                    ctx.save();
                    const glowColor = s.holy_glow_color || '#FFFFCC';
                    const clampedRadius = Math.max(1, Math.min(90, Number(holyGlowRadius) || 10));
                    const steps = Math.max(3, Math.min(12, Math.round(clampedRadius)));
                    const energyBudget = Math.min(0.68, 0.34 + Math.min(1, clampedRadius / 36) * 0.24) * holyGlowAlpha;
                    ctx.globalCompositeOperation = 'screen';
                    ctx.strokeStyle = glowColor;
                    ctx.lineJoin = 'round';
                    for (let si = steps; si >= 1; si--) {
                        const frac = si / steps; // 1.0 = outer edge, 1/steps = inner halo
                        const ringR = clampedRadius * frac;
                        const weight = Math.exp(-2.2 * frac * frac);
                        const perStepAlpha = Math.min(0.22, (energyBudget * weight) / Math.max(1, steps * 0.42));
                        if (perStepAlpha <= 0.003) continue;
                        ctx.globalAlpha = globalAlpha * wordOpacity * perStepAlpha;
                        ctx.lineWidth = ringR * 2;
                        if (letterSpacing > 0) {
                            this._strokeTextSpaced(ctx, wordStr, drawX, wordY, letterSpacing);
                        } else {
                            ctx.strokeText(wordStr, drawX, wordY);
                        }
                    }
                    ctx.restore();
                }

                // ── Render word ──
                if (isWordActive && wordOpacity > 0.001) {
                    const wordScale = letterJumpScale * randomPopScale * (isHighlightZoom ? highlightScaleFactor : 1.0);
                    const textDrawY = (wordCenterY - lineH / 2) + (wordY - y);

                    // ── Local multi-layer stroke expand ──
                    if (s.stroke_expand_enabled && needsPerWordStrokeExpand) {
                        let seAlphaFactor = 1.0;
                        if (isUnderlineSweepScanning && sweepCharRevealFn) {
                            const wordMidLocal = Math.max(0, (textDrawX - xStart) * lineScale + (wordW * lineScale) * 0.5);
                            const wordRev = sweepCharRevealFn(currentLineSweepStartDist + wordMidLocal, underlineSweepState);
                            seAlphaFactor = wordRev.strokeAlpha;
                        }
                        if (seAlphaFactor > 0.01) {
                            ctx.save();
                            ctx.globalAlpha = globalAlpha * wordOpacity * seAlphaFactor;
                            if (wordScale !== 1.0) {
                                ctx.translate(wordCenterX, wordCenterY);
                                ctx.scale(wordScale, wordScale);
                                ctx.translate(-wordCenterX, -wordCenterY);
                            }
                            if (lineScale !== 1.0) {
                                ctx.translate(wordCenterX, wordCenterY);
                                ctx.scale(lineScale, lineScale);
                                ctx.translate(-wordCenterX, -wordCenterY);
                            }
                            if (phWordBlurPx > 0.2 && 'filter' in ctx) {
                                const prevF = ctx.filter && ctx.filter !== 'none' ? `${ctx.filter} ` : '';
                                ctx.filter = `${prevF}blur(${phWordBlurPx.toFixed(1)}px)`;
                            }
                            if (phLightSweepPartial) {
                                ctx.beginPath();
                                ctx.rect(phLightSweepPartial.clipX, textDrawY - fontSize * 0.8, phLightSweepPartial.clipW, fontSize * 2.8);
                                ctx.clip();
                            }
                            if (zoomTwActivePop) {
                                const seStr = `${zoomTwActivePop.prefix || ''}${zoomTwActivePop.activeChar || ''}`;
                                if (seStr) {
                                    this._renderWordStrokeExpand(ctx, s, seStr, textDrawX, textDrawY, fontStr, letterSpacing);
                                }
                            } else if (typewriterPartial) {
                                this._renderWordStrokeExpand(ctx, s, typewriterPartial.revealed, textDrawX, textDrawY, fontStr, letterSpacing);
                                const revealedW = this._measureTextWithSpacing(ctx, typewriterPartial.revealed, letterSpacing);
                                // The unread half needs its own opacity.  In
                                // particular, opacity 0 must hide both text and
                                // expanded outline.
                                if (twUnreadOpacity > 0.01) {
                                    ctx.globalAlpha = globalAlpha * wordOpacity * twUnreadOpacity * seAlphaFactor;
                                    this._renderWordStrokeExpand(ctx, s, typewriterPartial.unrevealed, textDrawX + revealedW, textDrawY, fontStr, letterSpacing);
                                }
                            } else {
                                this._renderWordStrokeExpand(ctx, s, wordStr, textDrawX, textDrawY, fontStr, letterSpacing);
                            }
                            ctx.restore();
                        }
                    }

                    ctx.save();
                    ctx.globalAlpha = globalAlpha * wordOpacity;

                    // ── 调色级光学大辉光收集（统一在离屏高光安全层渲染，彻底消除多词叠加过曝死白） ──
                    if (s.ambient_glow_enabled && (currentTime == null || currentTime >= wordStart)) {
                        pendingAmbientGlowOrbs.push({
                            x: wordCenterX,
                            y: wordCenterY,
                            alpha: globalAlpha * wordOpacity * animOpacity,
                        });
                    }

                    if (wordScale !== 1.0) {
                        ctx.translate(wordCenterX, wordCenterY);
                        ctx.scale(wordScale, wordScale);
                        ctx.translate(-wordCenterX, -wordCenterY);
                    }
                    if (lineScale !== 1.0) {
                        ctx.translate(wordCenterX, wordCenterY);
                        ctx.scale(lineScale, lineScale);
                        ctx.translate(-wordCenterX, -wordCenterY);
                    }

                    let currentShadowBlur = shadowBlur;
                    let currentShadowColor = (phLineGlowList && phLineGlowList.length > 0)
                        ? (phLineGlowList[Math.min(i, phLineGlowList.length - 1)] || shadowColor)
                        : shadowColor;
                    if (shadowColor && shadowColor.includes(',') && !(phLineGlowList && phLineGlowList.length > 0)) {
                        const shadowColors = shadowColor.split(',').map(c => c.trim());
                        currentShadowColor = isHighlight ? (shadowColors[1] || shadowColors[0]) : shadowColors[0];
                    }
                    if (phWordBlurPx > 0.2 && 'filter' in ctx) {
                        const prevF = ctx.filter && ctx.filter !== 'none' ? `${ctx.filter} ` : '';
                        ctx.filter = `${prevF}blur(${phWordBlurPx.toFixed(1)}px)`;
                    }

                    const wordGradBounds = {
                        x: textDrawX,
                        y: textDrawY,
                        w: Math.max(1, wordW),
                        h: Math.max(1, fontSize * 0.95),
                    };
                    const activeGradBounds = (s.text_gradient_scope === 'word' || (isHighlight && typeof highColor === 'string' && highColor.includes(',') && !String(textColor).includes(',')))
                        ? wordGradBounds
                        : lineGradBounds;

                    const drawTextSpan = (segText, segX, segColor, segStrokeColor, perCharTransform = null) => {
                        if (lineArchCfg) {
                            this._drawArchedWordSegment(
                                ctx, segText, segX, textDrawY, lineArchCfg,
                                segColor, useStroke && !s.stroke_expand_enabled, segStrokeColor, borderW, outlineAlpha,
                                currentShadowBlur, shadowOffX, shadowOffY, currentShadowColor, shadowAlpha,
                                letterSpacing, s, activeGradBounds, perCharTransform
                            );
                            return;
                        }
                        this._drawWord(
                            ctx, segText, segX, textDrawY, segColor,
                            useStroke && !s.stroke_expand_enabled, segStrokeColor, borderW, outlineAlpha,
                            currentShadowBlur, shadowOffX, shadowOffY, currentShadowColor, shadowAlpha,
                            letterSpacing, s, activeGradBounds
                        );
                    };

                    if (phLightSweepPartial) {
                        ctx.save();
                        ctx.beginPath();
                        ctx.rect(phLightSweepPartial.clipX, textDrawY - fontSize * 0.8, phLightSweepPartial.clipW, fontSize * 2.8);
                        ctx.clip();
                        drawTextSpan(wordStr, textDrawX, wordColor, wordStrokeColor);
                        ctx.restore();
                    } else if (zoomTwActivePop) {
                        const revealedColor = s.tw_revealed_color || textColor;
                        const revealedStroke = s.tw_revealed_stroke_color || outlineColor;
                        let activeX = textDrawX;
                        if (zoomTwActivePop.prefix) {
                            drawTextSpan(zoomTwActivePop.prefix, textDrawX, revealedColor, revealedStroke);
                            activeX += this._measureTextWithSpacing(ctx, zoomTwActivePop.prefix, letterSpacing);
                        }
                        if (zoomTwActivePop.activeChar) {
                            const p = zoomTwActivePop.progress;
                            const chScale = 0.72 + 0.28 * p;
                            const chDy = (1 - p) * fontSize * 0.08;
                            if (lineArchCfg) {
                                drawTextSpan(zoomTwActivePop.activeChar, activeX, revealedColor, revealedStroke, () => ({ scale: chScale, dy: chDy }));
                            } else {
                                const chW = this._measureTextWithSpacing(ctx, zoomTwActivePop.activeChar, letterSpacing);
                                const chCx = activeX + chW / 2;
                                const chCy = textDrawY + fontSize * 0.55;
                                ctx.save();
                                ctx.translate(chCx, chCy + chDy);
                                ctx.scale(chScale, chScale);
                                ctx.translate(-chCx, -chCy);
                                drawTextSpan(zoomTwActivePop.activeChar, activeX, revealedColor, revealedStroke);
                                ctx.restore();
                            }
                        }
                    } else if (typewriterPartial) {
                        const revealedColor = s.tw_revealed_color || textColor;
                        const revealedStroke = s.tw_revealed_stroke_color || outlineColor;
                        const unrevealedColor = s.tw_unrevealed_color || '#808080';
                        const unrevealedStroke = s.tw_unrevealed_stroke_color || '#404040';
                        const revealedW = this._measureTextWithSpacing(ctx, typewriterPartial.revealed, letterSpacing);
                        drawTextSpan(typewriterPartial.revealed, textDrawX, revealedColor, revealedStroke);
                        if (twUnreadOpacity > 0.001) {
                            ctx.globalAlpha = globalAlpha * wordOpacity * twUnreadOpacity;
                            drawTextSpan(typewriterPartial.unrevealed, textDrawX + revealedW, unrevealedColor, unrevealedStroke);
                        }
                    } else if (isExtendedCharAnim && anim) {
                        const chars = getRenderableCharUnits(wordStr);
                        let charX = textDrawX;
                        const charAnimOpts = {
                            intensity: s.char_anim_intensity ?? 1.0,
                            duration: s.char_anim_duration ?? 0.28,
                            stagger: s.char_anim_stagger ?? 0.04,
                            fontSize,
                        };
                        for (let ci = 0; ci < chars.length; ci++) {
                            const ch = chars[ci];
                            const chW = ctx.measureText(ch).width;
                            const tf = anim.computeCharAnimTransform(
                                animInType,
                                currentTime,
                                animCharCounter,
                                totalAnimChars,
                                segStart,
                                segEnd,
                                charAnimOpts
                            );
                            animCharCounter++;
                            if (tf.alpha > 0.005) {
                                ctx.save();
                                ctx.globalAlpha *= tf.alpha;
                                const chCx = charX + chW / 2;
                                const chCy = textDrawY + fontSize * 0.55;
                                if (tf.dx !== 0 || tf.dy !== 0) {
                                    ctx.translate(tf.dx, tf.dy);
                                }
                                if (Math.abs(tf.scaleX - 1) > 0.001 || Math.abs(tf.scaleY - 1) > 0.001) {
                                    ctx.translate(chCx, chCy);
                                    ctx.scale(tf.scaleX, tf.scaleY);
                                    ctx.translate(-chCx, -chCy);
                                }
                                if (tf.blurPx > 0.2) {
                                    const prevFilter = ctx.filter || 'none';
                                    ctx.filter = (prevFilter !== 'none' ? `${prevFilter} ` : '') + `blur(${tf.blurPx.toFixed(1)}px)`;
                                }
                                this._drawWord(ctx, ch, charX, textDrawY, wordColor,
                                    useStroke && !s.stroke_expand_enabled, wordStrokeColor, borderW, outlineAlpha,
                                    currentShadowBlur, shadowOffX, shadowOffY, currentShadowColor, shadowAlpha, 0, s, activeGradBounds);
                                ctx.restore();
                            }
                            charX += chW + letterSpacing;
                        }
                    } else if (isUnderlineSweepScanning && anim && (
                        typeof anim.computeUnderlineSweepCharReveal === 'function' ||
                        typeof anim.computeFeatherWipeCharReveal === 'function'
                    )) {
                        const chars = getRenderableCharUnits(wordStr);
                        let charX = textDrawX;
                        const charRevealFn = sweepCharRevealFn || anim.computeUnderlineSweepCharReveal;
                        for (let ci = 0; ci < chars.length; ci++) {
                            const ch = chars[ci];
                            const chW = ctx.measureText(ch).width;
                            const charLocalDist = textDirection === 'rtl'
                                ? Math.max(0, (xStart + currentSweepLineW) - (charX * lineScale + (chW * lineScale) * 0.5))
                                : Math.max(0, (charX - xStart) * lineScale + (chW * lineScale) * 0.5);
                            const rev = charRevealFn(
                                currentLineSweepStartDist + charLocalDist,
                                underlineSweepState
                            );
                            if (rev.fillAlpha > 0.005 || rev.strokeAlpha > 0.005) {
                                if (isAnyFeatherWipe || s.use_unified_stroke_fill || s.extrude_3d_enabled) {
                                    if (useStroke && !s.stroke_expand_enabled && (rev.strokeAlpha > 0.005 || rev.shadowAlpha > 0.005)) {
                                        ctx.save();
                                        ctx.globalAlpha = globalAlpha * wordOpacity;
                                        this._drawWordShadowAndStroke(
                                            ctx, ch, charX, textDrawY + rev.dy,
                                            wordStrokeColor, borderW, outlineAlpha * rev.strokeAlpha,
                                            currentShadowBlur, shadowOffX, shadowOffY, currentShadowColor, shadowAlpha * rev.shadowAlpha,
                                            0, s, activeGradBounds
                                        );
                                        ctx.restore();
                                    }
                                    if (rev.fillAlpha > 0.005) {
                                        const _ch = ch;
                                        const _chX = charX;
                                        const _chY = textDrawY + rev.dy;
                                        const _chFillAlpha = globalAlpha * wordOpacity * rev.fillAlpha;
                                        const _wCx = wordCenterX;
                                        const _wCy = wordCenterY;
                                        const _wScale = wordScale;
                                        const _lScale = lineScale;
                                        const _wordColor = wordColor;
                                        const _wordStrokeColor = wordStrokeColor;
                                        const _currentShadowColor = currentShadowColor;
                                        const _activeGradBounds = activeGradBounds;
                                        deferredFillPasses.push(() => {
                                            ctx.save();
                                            ctx.globalAlpha = _chFillAlpha;
                                            if (_wScale !== 1.0) {
                                                ctx.translate(_wCx, _wCy);
                                                ctx.scale(_wScale, _wScale);
                                                ctx.translate(-_wCx, -_wCy);
                                            }
                                            if (_lScale !== 1.0) {
                                                ctx.translate(_wCx, _wCy);
                                                ctx.scale(_lScale, _lScale);
                                                ctx.translate(-_wCx, -_wCy);
                                            }
                                            this._drawWord(
                                                ctx, _ch, _chX, _chY, _wordColor,
                                                false, _wordStrokeColor, 0, 0,
                                                0, 0, 0, _currentShadowColor, 0,
                                                0, s, _activeGradBounds
                                            );
                                            ctx.restore();
                                        });
                                    }
                                } else if (rev.fillAlpha > 0.005) {
                                    ctx.save();
                                    ctx.globalAlpha = globalAlpha * wordOpacity * rev.fillAlpha;
                                    const drawCharStroke = Boolean(useStroke && !s.stroke_expand_enabled && rev.strokeAlpha > 0.01);
                                    this._drawWord(
                                        ctx, ch, charX, textDrawY + rev.dy, wordColor,
                                        drawCharStroke, wordStrokeColor, borderW, outlineAlpha * rev.strokeAlpha,
                                        currentShadowBlur * rev.shadowAlpha, shadowOffX, shadowOffY, currentShadowColor, shadowAlpha * rev.shadowAlpha,
                                        0, s, activeGradBounds
                                    );
                                    ctx.restore();
                                }
                            }
                            charX += chW + letterSpacing;
                        }
                    } else if (useUnifiedStrokeFillPasses) {
                        this._drawWordShadowAndStroke(
                            ctx, wordStr, textDrawX, textDrawY,
                            wordStrokeColor, borderW, outlineAlpha,
                            currentShadowBlur, shadowOffX, shadowOffY, currentShadowColor, shadowAlpha,
                            letterSpacing, s, activeGradBounds
                        );
                        const _wCx = wordCenterX;
                        const _wCy = wordCenterY;
                        const _wScale = wordScale;
                        const _lScale = lineScale;
                        const _fillAlpha = globalAlpha * wordOpacity * (isBullet && lineAlpha < 0.999 ? lineAlpha : 1);
                        const _wordStr = wordStr;
                        const _textDrawX = textDrawX;
                        const _textDrawY = textDrawY;
                        const _wordColor = wordColor;
                        const _wordStrokeColor = wordStrokeColor;
                        const _currentShadowColor = currentShadowColor;
                        const _activeGradBounds = activeGradBounds;
                        const _isHighlight = isHighlight;
                        deferredFillPasses.push(() => {
                            ctx.save();
                            ctx.globalAlpha = _fillAlpha;
                            if (_wScale !== 1.0) {
                                ctx.translate(_wCx, _wCy);
                                ctx.scale(_wScale, _wScale);
                                ctx.translate(-_wCx, -_wCy);
                            }
                            if (_lScale !== 1.0) {
                                ctx.translate(_wCx, _wCy);
                                ctx.scale(_lScale, _lScale);
                                ctx.translate(-_wCx, -_wCy);
                            }
                            const punctMatch = (_isHighlight && !s.highlight_include_punctuation && _wordColor !== textColor && textDirection !== 'rtl')
                                ? _wordStr.match(/^(.+?)([,.:;!?，。：；！？]+)$/)
                                : null;
                            if (punctMatch) {
                                const [, corePart, punctPart] = punctMatch;
                                const coreW = this._measureTextWithSpacing(ctx, corePart, letterSpacing);
                                this._drawWord(ctx, corePart, _textDrawX, _textDrawY, _wordColor,
                                    false, _wordStrokeColor, 0, outlineAlpha,
                                    0, 0, 0, _currentShadowColor, 0, letterSpacing, s, _activeGradBounds);
                                this._drawWord(ctx, punctPart, _textDrawX + coreW, _textDrawY, textColor,
                                    false, _wordStrokeColor, 0, outlineAlpha,
                                    0, 0, 0, _currentShadowColor, 0, letterSpacing, s, _activeGradBounds);
                            } else {
                                this._drawWord(ctx, _wordStr, _textDrawX, _textDrawY, _wordColor,
                                    false, _wordStrokeColor, 0, outlineAlpha,
                                    0, 0, 0, _currentShadowColor, 0, letterSpacing, s, _activeGradBounds);
                            }
                            ctx.restore();
                        });
                    } else {
                        const punctMatch = (isHighlight && !s.highlight_include_punctuation && wordColor !== textColor && textDirection !== 'rtl')
                            ? wordStr.match(/^(.+?)([,.:;!?，。：；！？]+)$/)
                            : null;
                        if (punctMatch) {
                            const [, corePart, punctPart] = punctMatch;
                            const coreW = this._measureTextWithSpacing(ctx, corePart, letterSpacing);
                            drawTextSpan(corePart, textDrawX, wordColor, wordStrokeColor);
                            drawTextSpan(punctPart, textDrawX + coreW, textColor, wordStrokeColor);
                        } else {
                            drawTextSpan(wordStr, textDrawX, wordColor, wordStrokeColor);
                        }
                    }
                    ctx.restore();
                } else if (isExtendedCharAnim) {
                    animCharCounter += getRenderableCharUnits(wordStr).length;
                }

                // Bullet restore
                if (isBullet && lineAlpha < 0.999 && isWordActive) ctx.restore();

                // Active-word celebratory sparkler / BBQ ember particles
                if (
                    s.active_word_particles &&
                    s.active_word_particles !== 'none' &&
                    isActiveSpoken &&
                    isWordActive &&
                    wordOpacity > 0.05 &&
                    !style?._ambient_text_final_pass
                ) {
                    this._drawActiveWordParticles(
                        ctx,
                        s.active_word_particles,
                        drawX,
                        wordY,
                        wordW * lineScale,
                        lineHScaled,
                        Number(currentTime) || 0
                    );
                }

                // Track standard T-subtitle emerging word/char cursor tip position
                if (subtitleCursorEnabled && isWordActive && wordOpacity > 0.01) {
                    if (subCursorFallbackX === null) {
                        subCursorFallbackX = textDirection === 'rtl' ? drawX : (drawX + wordW * lineScale);
                        subCursorFallbackY = wordY;
                        subCursorFallbackSize = fontSize * lineScale;
                    }
                    if (typewriterPartial) {
                        const revW = this._measureTextWithSpacing(ctx, typewriterPartial.revealed, letterSpacing) * lineScale;
                        subCursorX = textDirection === 'rtl' ? (drawX + wordW * lineScale - revW) : (drawX + revW);
                        subCursorY = wordY;
                        subCursorSize = fontSize * lineScale;
                    } else if (zoomTwActivePop) {
                        const revW = this._measureTextWithSpacing(ctx, (zoomTwActivePop.prefix || '') + (zoomTwActivePop.activeChar || ''), letterSpacing) * lineScale;
                        subCursorX = textDirection === 'rtl' ? (drawX + wordW * lineScale - revW) : (drawX + revW);
                        subCursorY = wordY;
                        subCursorSize = fontSize * lineScale;
                    } else if (currentTime != null) {
                        if (currentTime >= wordStart) {
                            const wp = (wordEnd > wordStart && currentTime < wordEnd)
                                ? Math.max(0.18, Math.min(1, (currentTime - wordStart) / (wordEnd - wordStart)))
                                : 1;
                            subCursorX = textDirection === 'rtl'
                                ? (drawX + wordW * lineScale * (1 - wp))
                                : (drawX + wordW * lineScale * wp);
                            subCursorY = wordY;
                            subCursorSize = fontSize * lineScale;
                        } else if (isTypewriter && (typewriterRevealType === 'sentence' || typewriterRevealType === 'line') && twWordSentenceGroup?.[wordIdx] && currentTime >= twWordSentenceGroup[wordIdx].start) {
                            if (typewriterRevealType === 'sentence') {
                                subCursorX = textDirection === 'rtl' ? drawX : (drawX + wordW * lineScale);
                                subCursorY = wordY;
                                subCursorSize = fontSize * lineScale;
                            } else if (subCursorX === null) {
                                subCursorX = textDirection === 'rtl' ? (drawX + wordW * lineScale) : drawX;
                                subCursorY = wordY;
                                subCursorSize = fontSize * lineScale;
                            }
                        } else if (isBullet && lineAlpha > 0.01) {
                            subCursorX = textDirection === 'rtl' ? drawX : (drawX + wordW * lineScale);
                            subCursorY = wordY;
                            subCursorSize = fontSize * lineScale;
                        }
                    } else if (isHighlight || subCursorX === null) {
                        subCursorX = textDirection === 'rtl' ? drawX : (drawX + wordW * lineScale);
                        subCursorY = wordY;
                        subCursorSize = fontSize * lineScale;
                    }
                }

                // Underline
                if (((isHighlight && useUnderline) || (useUnderline && s.underline_all)) && isWordActive) {
                    ctx.save();
                    ctx.globalAlpha = globalAlpha * lineAlpha;
                    ctx.strokeStyle = underlineColor;
                    ctx.lineWidth = Math.max(2, fontSize * 0.04) * lineScale;
                    ctx.beginPath();
                    const underlineY = wordY + lineHScaled + 2;
                    ctx.moveTo(drawX, underlineY);
                    ctx.lineTo(drawX + wordW * lineScale, underlineY);
                    ctx.stroke();
                    ctx.restore();
                }

                const randomGapW = this._computeRandomWordSpacing(s, wordIdx, segStart, wordStart);
                const advanceW = slotW + (safeBaseSpaceW_ + randomGapW) * lineScale;
                currX += textDirection === 'rtl' ? -advanceW : advanceW;
            }
        }

        if (deferredFillPasses.length > 0) {
            for (const runFillPass of deferredFillPasses) {
                runFillPass();
            }
        }

        // 统一高光安全光学大辉光合成（单次 screen 滚降，随后由 _ambient_text_final_pass 重绘清晰顶层字幕）
        if (pendingAmbientGlowOrbs.length > 0 && !style?._ambient_text_final_pass) {
            this._renderAmbientGlowUnified(ctx, s, pendingAmbientGlowOrbs, videoW, videoH);
        }

        // Layer 2 (on top of text reveal frontier): Compact luminous light point + comet wake + 4-point star glint
        if (phLightPointSweep && phLightPointSweep.orbAlpha > 0.01) {
            const { spX, spY, orbAlpha, radius: lpR, dir: lpDir, rgb } = phLightPointSweep;
            const [hr, hg, hb] = rgb;
            const glintPulse = 0.84 + 0.16 * Math.sin((Number(currentTime) || 0) * 14);
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';

            // 1. Delicate trailing horizontal comet tail
            ctx.save();
            ctx.translate(spX - lpDir * lpR * 0.30, spY);
            ctx.scale(1.18, 0.34);
            const tailGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, lpR);
            tailGrad.addColorStop(0, `rgba(${hr}, ${hg}, ${hb}, ${(orbAlpha * 0.55).toFixed(3)})`);
            tailGrad.addColorStop(0.50, `rgba(${hr}, ${hg}, ${hb}, ${(orbAlpha * 0.18).toFixed(3)})`);
            tailGrad.addColorStop(1, `rgba(${hr}, ${hg}, ${hb}, 0)`);
            ctx.fillStyle = tailGrad;
            ctx.beginPath();
            ctx.arc(0, 0, lpR, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();

            // 2. Compact radiant orb around the light point
            const orbGrad = ctx.createRadialGradient(spX, spY, 0, spX, spY, lpR * 0.62);
            orbGrad.addColorStop(0, `rgba(255, 255, 255, ${Math.min(1, orbAlpha * 0.98).toFixed(3)})`);
            orbGrad.addColorStop(0.28, `rgba(${hr}, ${hg}, ${hb}, ${(orbAlpha * 0.72).toFixed(3)})`);
            orbGrad.addColorStop(0.65, `rgba(${hr}, ${hg}, ${hb}, ${(orbAlpha * 0.22).toFixed(3)})`);
            orbGrad.addColorStop(1, `rgba(${hr}, ${hg}, ${hb}, 0)`);
            ctx.fillStyle = orbGrad;
            ctx.beginPath();
            ctx.arc(spX, spY, lpR * 0.62, 0, Math.PI * 2);
            ctx.fill();

            // 3. Delicate 4-point optical star glint (horizontal + shorter vertical flare)
            const hLen = lpR * 0.92 * glintPulse;
            const vLen = lpR * 0.52 * glintPulse;
            const flareH = ctx.createLinearGradient(spX - hLen, spY, spX + hLen, spY);
            flareH.addColorStop(0, `rgba(${hr}, ${hg}, ${hb}, 0)`);
            flareH.addColorStop(0.5, `rgba(255, 255, 255, ${(orbAlpha * 0.88).toFixed(3)})`);
            flareH.addColorStop(1, `rgba(${hr}, ${hg}, ${hb}, 0)`);
            ctx.fillStyle = flareH;
            ctx.save();
            ctx.translate(spX, spY);
            ctx.scale(Math.max(1, hLen), Math.max(1.8, lpR * 0.065));
            ctx.beginPath();
            ctx.arc(0, 0, 1, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();

            const flareV = ctx.createLinearGradient(spX, spY - vLen, spX, spY + vLen);
            flareV.addColorStop(0, `rgba(${hr}, ${hg}, ${hb}, 0)`);
            flareV.addColorStop(0.5, `rgba(255, 255, 255, ${(orbAlpha * 0.78).toFixed(3)})`);
            flareV.addColorStop(1, `rgba(${hr}, ${hg}, ${hb}, 0)`);
            ctx.fillStyle = flareV;
            ctx.save();
            ctx.translate(spX, spY);
            ctx.scale(Math.max(1.6, lpR * 0.055), Math.max(1, vLen));
            ctx.beginPath();
            ctx.arc(0, 0, 1, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();

            ctx.restore();
        }

        // ── 🇵🇭 菲律宾逐行跟随小图标 (读到哪一行，小圣诞树🎄/红玫瑰🌹/十字架就跳到哪一行 PH-09 / PH-16) ──
        if (s.ph_row_follower_enabled && phRenderedLineGeoms.length > 0 && !style?._ambient_text_final_pass) {
            const activeRowGeom = phRenderedLineGeoms.find(g => g.hasActiveWord) || phRenderedLineGeoms[0];
            if (activeRowGeom) {
                const rowIconKind = s.ph_row_follower_kind || 'christmas_tree';
                const rowIconScale = Math.max(0.4, Math.min(2.4, (Number(s.ph_row_follower_scale) || 100) / 100));
                const iconSz = Math.round(fontSize * 0.92 * rowIconScale);
                const sidePad = (s.use_box ? Math.max(padLeft, padRight, 14) : 10) + iconSz * 0.56;
                const iconCx = s.ph_row_follower_side === 'left'
                    ? (activeRowGeom.xStart - sidePad)
                    : (activeRowGeom.xStart + activeRowGeom.w + sidePad);
                const bobY = Math.sin(((Number(currentTime) || 0.35) * 6.2) + activeRowGeom.lineIdx * 1.4) * Math.max(2, fontSize * 0.045);
                const iconCy = activeRowGeom.y + activeRowGeom.h * 0.5 + bobY;
                if (typeof drawHolidayStickerIcon === 'function') {
                    ctx.save();
                    ctx.globalAlpha = globalAlpha;
                    drawHolidayStickerIcon(ctx, rowIconKind, iconCx, iconCy, iconSz, {
                        time: currentTime ?? 0.35,
                        timeSec: currentTime ?? 0.35,
                        shadow: true,
                    });
                    ctx.restore();
                }
            }
        }

        // ── Standard T-Subtitle Emerging Word/Char Writing Tip Icon (🇺🇸 星条盾 / 🎖️ 紫心勋章 / 🪶 羽毛笔等) ──
        if (subtitleCursorEnabled && isBoxWipe && boxWipeCursorX !== null && boxWipeCursorY !== null) {
            subCursorX = boxWipeCursorX;
            subCursorY = boxWipeCursorY;
            subCursorSize = boxWipeCursorSize;
        }
        if (subtitleCursorEnabled && subCursorX === null && subCursorFallbackX !== null && subCursorFallbackY !== null) {
            subCursorX = subCursorFallbackX;
            subCursorY = subCursorFallbackY;
            subCursorSize = subCursorFallbackSize;
        }
        if (subtitleCursorEnabled && subCursorX !== null && subCursorY !== null) {
            const tipKind = s.fullpage_typewriter_cursor_kind || 'us_flag_shield';
            const imageTip = isImageOrVectorWritingTip(tipKind);
            const scale = Math.max(0.2, Math.min(4, Number(s.fullpage_typewriter_cursor_scale) || 1));
            const offX = Number(s.fullpage_typewriter_cursor_offset_x) || 0;
            const offY = Number(s.fullpage_typewriter_cursor_offset_y) || 0;
            const angle = Number(s.fullpage_typewriter_cursor_angle) || 0;
            if (imageTip) {
                const liveTime = currentTime ?? 0;
                const drawTip = tipKind === 'image'
                    ? (c, k, x, y, sz, ang) => this._drawWritingCursorImage(c, s, x, y, sz, ang, liveTime)
                    : (c, k, x, y, sz, ang) => drawSpeechWritingTip(c, k, x, y, sz, ang, liveTime);
                drawTip(
                    ctx,
                    tipKind,
                    subCursorX + offX,
                    subCursorY + subCursorSize * 0.9 + offY,
                    subCursorSize * scale,
                    angle
                );
            } else if (currentTime == null || Math.floor(currentTime * 2) % 2 === 0) {
                ctx.save();
                ctx.fillStyle = s.fullpage_typewriter_cursor_color || '#FFD700';
                ctx.font = fontStr;
                ctx.fillText(s.fullpage_typewriter_cursor_char || '|', subCursorX + offX, subCursorY + offY);
                ctx.restore();
            }
        }

        // ── Underline Sweep ("底线扫描显字") glowing horizontal scan bar ──
        if (isUnderlineSweep && underlineSweepState && underlineSweepState.active &&
            underlineSweepState.barAlpha > 0.005 && !style?._ambient_text_final_pass) {
            const geom = underlineSweepLineGeoms[underlineSweepState.activeLineIdx] || underlineSweepLineGeoms[0];
            if (geom) {
                this._drawUnderlineSweepBar(ctx, geom, underlineSweepState, s, globalAlpha, textDirection);
            }
        }

        // ── Blur → Sharp post-process ──
        if (blurRadius > 0) {
            ctx.filter = 'none';
        }

        // Restore advanced textbox clip
        if (advEnabled) ctx.restore();

        // ── 逐句结构化信仰配图 (开场吸睛 + 文案语义匹配 + 结尾号召，悬浮在字幕卡上方正中) ──
        if (s.sentence_faith_icons_enabled && !style?._ambient_text_final_pass && !style?._writingPart) {
            this._drawSentenceFaithCompanionIcons(ctx, s, segment, currentTime, videoW, videoH, cx, rectY, globalAlpha);
        }

        // ── 随句大Emoji徽章 (FB 2614781205703005 同款：字幕卡片上方微倾展示1-2个大彩色Emoji) ──
        if ((s.subtitle_phrase_emoji_mode === 'auto' || Array.isArray(segment?.emoji_badge))
            && !style?._ambient_text_final_pass && !style?._writingPart) {
            this._drawSubtitlePhraseEmojiBadge(ctx, s, segment, currentTime, cx, s.use_box ? rectY : tightContentTop, fontSize, globalAlpha);
        }

        ctx.restore();

        // 同一段内后出现单词的环境光可能覆盖先画出的字。再绘制一遍没有
        // 环境光的文字层，使所有光只作用于背景、文字始终位于合成最顶层。
        if (s.ambient_glow_enabled && !style?._ambient_text_final_pass) {
            this.renderSubtitle({ ...s, ambient_glow_enabled: false, _ambient_text_final_pass: true },
                segment, currentTime, videoW, videoH, true);
        }
    }

    _resolvePhDivineWordMatch(wordStr, s) {
        if (!s || !wordStr) return { matched: false, color: '', outlineColor: '' };
        const cleaned = String(wordStr)
            .normalize('NFKC')
            .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
            .toLowerCase();
        if (!cleaned) return { matched: false, color: '', outlineColor: '' };
        if (s.ph_divine_color_enabled) {
            const rawKw = String(s.ph_divine_keywords ?? 'Diyos, Panginoon, Panginoong, Hesus, Jesus, Kristo, Ama, Dios, Señor, God, Lord, Christ, Amen');
            const list = rawKw.split(/[,，\n|]+/).map(w => w.trim().normalize('NFKC').toLowerCase()).filter(Boolean);
            if (list.includes(cleaned)) {
                return {
                    matched: true,
                    color: s.ph_divine_color || '#DC2626',
                    outlineColor: s.ph_divine_outline_color || '',
                };
            }
        }
        if (Array.isArray(s.auto_color_rules) && s.auto_color_rules.length > 0) {
            for (const rule of s.auto_color_rules) {
                if (!rule || (rule.type && rule.type !== 'keyword' && rule.type !== 'custom')) continue;
                const kws = Array.isArray(rule.keywords) ? rule.keywords : [];
                for (const kw of kws) {
                    const normKw = String(kw || '').trim().normalize('NFKC');
                    if (!normKw) continue;
                    const hit = rule.case_sensitive
                        ? String(wordStr).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '') === normKw
                        : cleaned === normKw.toLowerCase();
                    if (hit) {
                        return { matched: true, color: rule.color || '#DC2626', outlineColor: '' };
                    }
                }
            }
        }
        return { matched: false, color: '', outlineColor: '' };
    }

    _resolveSubtitlePhraseEmojis(rawText = '') {
        const t = String(rawText || '').trim().toLowerCase();
        if (!t) return [];
        const rules = [
            [/\b(bank|account|money|overflow|wealth|prosper|blessings?|abundan|rich|gold|miracle|dollar)\b|钱|财富|丰盛|银行/, ['🏦', '💼']],
            [/\b(send|share|video|reel|watch|post|save|forward)\b|转发|视频|分享/, ['📽️', '🚀']],
            [/\b(yes|amen|affirm|type|comment|claim|receive|agree|believe)\b|阿门|回应|留言/, ['👍']],
            [/\b(pray|god|lord|jesus|grace|holy|church|heaven|faith|spirit)\b|祷告|上帝|耶稣|教会|恩典/, ['🙏', '✨']],
            [/\b(christmas|xmas|december|santa|holiday|noel|joy|peace)\b|圣诞|平安/, ['🎄', '🎁']],
            [/\b(2026|2027|new\s*year|november|january|month|today|soon|coming)\b|新年|跨年/, ['🗓️', '📢']],
            [/\b(love|family|home|heart|mother|wife|child)\b|爱|家庭|温暖/, ['❤️', '✨']],
            [/\b(unlimited|power|fire|big|something|great|huge|turnaround)\b|大|奇迹|火/, ['✨', '🚀']],
        ];
        for (const [rx, emojis] of rules) {
            if (rx.test(t)) return emojis;
        }
        return ['✨'];
    }

    _drawSubtitlePhraseEmojiBadge(ctx, style, segment, currentTime, blockCx, blockTopY, fontSize = 60, globalAlpha = 1.0) {
        if (!ctx || typeof ctx.fillText !== 'function') return;
        const custom = Array.isArray(segment?.emoji_badge) && segment.emoji_badge.length
            ? segment.emoji_badge
            : this._resolveSubtitlePhraseEmojis(segment?.edited_text || segment?.text || '');
        if (!custom || !custom.length) return;
        const emojis = custom.slice(0, 2);
        const segStart = Number(segment?.start) || 0;
        const tLoc = currentTime == null ? 0.35 : Math.max(0, Number(currentTime) - segStart);
        const popP = tLoc < 0.16 ? (0.55 + 0.45 * Math.min(1, tLoc / 0.16)) : 1.0;
        const emojiSize = Math.max(38, Math.round(fontSize * 1.18 * popP));
        const anchorY = Math.max(emojiSize * 0.72, Number(blockTopY || 900) - Math.round(fontSize * 0.78));
        const gap = emojis.length > 1 ? emojiSize * 0.68 : 0;

        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, globalAlpha));
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `${emojiSize}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
        ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
        ctx.shadowBlur = 12;
        ctx.shadowOffsetY = 3;
        emojis.forEach((em, idx) => {
            const offsetDir = emojis.length === 1 ? 0 : (idx === 0 ? -1 : 1);
            const ex = blockCx + offsetDir * gap;
            const rot = emojis.length === 1 ? -0.08 : (idx === 0 ? -0.18 : 0.18);
            ctx.save();
            ctx.translate(ex, anchorY);
            ctx.rotate(rot);
            ctx.fillText(em, 0, 0);
            ctx.restore();
        });
        ctx.restore();
    }

    // ─── Structured Per-Sentence Faith Companion Icon Renderer ───
    _resolveSentenceSegmentPosition(segment) {
        const list = Array.isArray(this._contextSegments) ? this._contextSegments : null;
        if (!list || list.length === 0) return { index: 0, total: 1 };
        let idx = list.indexOf(segment);
        if (idx < 0 && segment) {
            const sStart = Number(segment.start) || 0;
            const sTxt = String(segment.text || segment.edited_text || '').trim();
            idx = list.findIndex((item) => item && Math.abs((Number(item.start) || 0) - sStart) < 0.02
                && String(item.text || item.edited_text || '').trim() === sTxt);
            if (idx < 0) {
                idx = list.findIndex((item) => item && Math.abs((Number(item.start) || 0) - sStart) < 0.05);
            }
        }
        return { index: Math.max(0, idx), total: Math.max(1, list.length) };
    }

    _drawSentenceFaithCompanionIcons(ctx, s, segment, currentTime, videoW, videoH, blockCx, blockTopY, globalAlpha = 1.0) {
        if (!ctx || !segment) return;
        const { index, total } = this._resolveSentenceSegmentPosition(segment);
        const plan = matchSentenceFaithIcons(
            segment.edited_text || segment.text || '',
            index,
            total,
            s,
            segment
        );
        const icons = Array.isArray(plan?.icons) ? plan.icons : [];
        if (icons.length === 0) return;

        const shortEdge = Math.min(videoW || 1080, videoH || 1920);
        const resScale = shortEdge / 1080;
        const baseSize = Math.max(36, Math.min(360, (Number(s.sentence_faith_icon_size) || 126) * resScale));
        const offY = (Number(s.sentence_faith_icon_offset_y ?? -12) || 0) * resScale;
        const segStart = Number(segment.start) || 0;
        const segEnd = Number(segment.end) || segStart + 2.0;
        const t = currentTime != null ? Number(currentTime) : segStart + 0.5;
        const elapsed = Math.max(0, t - segStart);
        const remain = Math.max(0, segEnd - t);

        // Smooth pop-in (easeOutBack) and clause fade-out synchronized with sentence transitions
        const inP = Math.min(1, elapsed / 0.16);
        const exitP = Math.min(1, remain / 0.14);
        const c1 = 1.70158;
        const c3 = c1 + 1;
        const popScale = inP >= 1 ? 1 : (0.76 + 0.24 * (1 + c3 * Math.pow(inP - 1, 3) + c1 * Math.pow(inP - 1, 2)));
        const exitScale = 0.90 + 0.10 * exitP;
        const lifeAlpha = Math.min(0.18 + 0.82 * inP, exitP);
        if (lifeAlpha <= 0.01) return;

        const anchorY = blockTopY - baseSize * 0.34 + offY;
        const hoverDy = Math.sin(elapsed * 3.1) * (baseSize * 0.032);
        const baseTilt = Math.sin(elapsed * 2.4) * 3.8;
        const isPair = icons.length >= 2;
        const drawSize = baseSize * (isPair ? 0.88 : 1.0) * popScale * exitScale;
        const gap = isPair ? baseSize * 0.52 : 0;

        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, globalAlpha * lifeAlpha));
        ctx.shadowColor = 'rgba(255, 224, 140, 0.38)';
        ctx.shadowBlur = Math.max(4, drawSize * 0.16);
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = Math.round(drawSize * 0.05);

        icons.slice(0, 2).forEach((iconKind, slotIdx) => {
            const dx = isPair ? (slotIdx === 0 ? -gap : gap) : 0;
            const slotBob = isPair ? (slotIdx === 0 ? hoverDy : -hoverDy * 0.65) : hoverDy;
            const tiltDeg = isPair ? (slotIdx === 0 ? -baseTilt : baseTilt) : baseTilt;
            drawHolidayStickerIcon(ctx, iconKind, blockCx + dx, anchorY + slotBob, drawSize, {
                angleDeg: tiltDeg,
                time: t,
            });
        });
        ctx.restore();
    }

    // ─── Non-destructive uppercase transform ───
    _applyTextTransform(str, s) {
        const raw = String(str ?? '');
        if (!raw || !s) return raw;
        const isUpper = typeof s.uppercase === 'boolean'
            ? s.uppercase
            : (String(s.text_transform || '').toLowerCase() === 'uppercase');
        if (isUpper) {
            return raw.toUpperCase();
        }
        return raw;
    }

    // ─── Underline Sweep ("底线扫描显字") glowing horizontal scan bar ───
    _drawUnderlineSweepBar(ctx, geom, sweepState, s, globalAlpha = 1.0, textDirection = 'ltr') {
        if (!geom || !sweepState || !(sweepState.barW > 0.5) || !(sweepState.barAlpha > 0.005)) return;
        const lineScale = Number(geom.lineScale) || 1.0;
        const fontSize = Math.max(16, Number(sweepState.fontSize) || Number(s?.fontsize) || 54);
        const barW = Math.max(2, sweepState.barW);
        const barH = Math.max(3.5, fontSize * 0.092 * lineScale);
        const barX = textDirection === 'rtl'
            ? (geom.xStart + geom.lineW - sweepState.barX - barW)
            : (geom.xStart + sweepState.barX);
        const barY = geom.glyphBottom + Math.max(4, fontSize * 0.085 * lineScale);
        const rad = barH / 2;

        const barColorHex = (s && (s.use_underline || s.anim_in_type === 'underline_sweep') && s.color_underline) ? s.color_underline : '#FFFFFF';
        const rgb = typeof this._parseColor === 'function' ? this._parseColor(barColorHex) : [255, 255, 255];
        const r = rgb[0] ?? 255;
        const g = rgb[1] ?? 255;
        const b = rgb[2] ?? 255;

        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, globalAlpha * sweepState.barAlpha));

        // 1. Subtle dark contrast backing rim so the white bar pops over bright skies/clouds
        if (typeof ctx.createLinearGradient === 'function') {
            const x0 = textDirection === 'rtl' ? (barX + barW) : barX;
            const x1 = textDirection === 'rtl' ? barX : (barX + barW);
            const rimGrad = ctx.createLinearGradient(x0, barY, x1, barY);
            rimGrad.addColorStop(0.0, 'rgba(0, 0, 0, 0.10)');
            rimGrad.addColorStop(0.35, 'rgba(0, 0, 0, 0.52)');
            rimGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0.68)');
            ctx.fillStyle = rimGrad;
        } else {
            ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
        }
        ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
        ctx.shadowBlur = Math.max(4, fontSize * 0.10);
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 1.5;
        this._roundRect(ctx, barX - 1.5, barY - 1.2, barW + 3.0, barH + 2.4, rad + 1.2);
        ctx.fill();

        // 2. Crisp glowing white/tinted horizontal scan bar with tapered comet tail
        if (typeof ctx.createLinearGradient === 'function') {
            const x0 = textDirection === 'rtl' ? (barX + barW) : barX;
            const x1 = textDirection === 'rtl' ? barX : (barX + barW);
            const coreGrad = ctx.createLinearGradient(x0, barY, x1, barY);
            coreGrad.addColorStop(0.0, `rgba(${r}, ${g}, ${b}, 0.22)`);
            coreGrad.addColorStop(0.32, `rgba(${r}, ${g}, ${b}, 0.88)`);
            coreGrad.addColorStop(0.82, `rgba(${r}, ${g}, ${b}, 1.0)`);
            coreGrad.addColorStop(1.0, 'rgba(255, 255, 255, 1.0)');
            ctx.fillStyle = coreGrad;
        } else {
            ctx.fillStyle = barColorHex;
        }
        ctx.shadowColor = barColorHex;
        ctx.shadowBlur = Math.max(6, fontSize * 0.16);
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 0;
        this._roundRect(ctx, barX, barY, barW, barH, rad);
        ctx.fill();

        ctx.restore();
    }

    // ─── Connected adaptive multi-line background contour with concave fillets & width snapping ───
    _buildConnectedAdaptiveBoxPath(ctx, rawSlabs, outerRadius = 8, concaveRadius = 10, snapThreshold = 18) {
        const slabs = rawSlabs.map(s => ({
            left: Number(s.left) || 0,
            right: Number(s.right) || 0,
            top: Number(s.top) || 0,
            bottom: Number(s.bottom) || 0,
        }));
        const N = slabs.length;
        if (N === 0) return;

        // 1. 相邻行宽度接近时自动对齐，避免产生微小台阶和小凸角
        const thr = Math.max(0, Number(snapThreshold) || 0);
        if (thr > 0) {
            for (let pass = 0; pass < 2; pass++) {
                for (let i = 0; i < N - 1; i++) {
                    const dl = Math.abs(slabs[i].left - slabs[i + 1].left);
                    if (dl > 0 && dl <= thr) {
                        const minL = Math.min(slabs[i].left, slabs[i + 1].left);
                        slabs[i].left = minL;
                        slabs[i + 1].left = minL;
                    }
                    const dr = Math.abs(slabs[i].right - slabs[i + 1].right);
                    if (dr > 0 && dr <= thr) {
                        const maxR = Math.max(slabs[i].right, slabs[i + 1].right);
                        slabs[i].right = maxR;
                        slabs[i + 1].right = maxR;
                    }
                }
            }
        }

        // 2. 相邻行垂直缝隙桥接，形成连续无断缝的上下边界
        for (let i = 0; i < N - 1; i++) {
            const seamY = (slabs[i].bottom + slabs[i + 1].top) / 2;
            slabs[i].bottom = seamY;
            slabs[i + 1].top = seamY;
        }

        // 3. 按顺时针顺序提取正交多边形顶点
        const rawPts = [];
        const pushPt = (x, y) => {
            if (rawPts.length > 0) {
                const prev = rawPts[rawPts.length - 1];
                if (Math.hypot(x - prev.x, y - prev.y) < 0.5) return;
            }
            rawPts.push({ x, y });
        };

        pushPt(slabs[0].left, slabs[0].top);
        pushPt(slabs[0].right, slabs[0].top);
        for (let i = 0; i < N; i++) {
            pushPt(slabs[i].right, slabs[i].bottom);
            if (i < N - 1 && Math.abs(slabs[i + 1].right - slabs[i].right) >= 0.5) {
                pushPt(slabs[i + 1].right, slabs[i].bottom);
            }
        }
        pushPt(slabs[N - 1].left, slabs[N - 1].bottom);
        for (let i = N - 1; i >= 0; i--) {
            pushPt(slabs[i].left, slabs[i].top);
            if (i > 0 && Math.abs(slabs[i - 1].left - slabs[i].left) >= 0.5) {
                pushPt(slabs[i - 1].left, slabs[i].top);
            }
        }
        if (rawPts.length > 1) {
            const first = rawPts[0];
            const last = rawPts[rawPts.length - 1];
            if (Math.hypot(first.x - last.x, first.y - last.y) < 0.5) {
                rawPts.pop();
            }
        }

        // 移除共线冗余点
        const pts = [];
        const M = rawPts.length;
        for (let i = 0; i < M; i++) {
            const prev = rawPts[(i - 1 + M) % M];
            const curr = rawPts[i];
            const next = rawPts[(i + 1) % M];
            const v1x = curr.x - prev.x, v1y = curr.y - prev.y;
            const v2x = next.x - curr.x, v2y = next.y - curr.y;
            const cross = v1x * v2y - v1y * v2x;
            if (Math.abs(cross) > 0.01) {
                pts.push(curr);
            }
        }

        const K = pts.length;
        if (K < 3) return;

        const outR = Math.max(0, Number(outerRadius) || 0);
        const inR = Math.max(0, Number(concaveRadius) || 0);

        // 从第一条边的中点开始，使用 arcTo 绘制外圆角与内凹圆角
        const mid0 = {
            x: (pts[K - 1].x + pts[0].x) / 2,
            y: (pts[K - 1].y + pts[0].y) / 2,
        };
        ctx.moveTo(mid0.x, mid0.y);
        for (let i = 0; i < K; i++) {
            const prev = pts[(i - 1 + K) % K];
            const curr = pts[i];
            const next = pts[(i + 1) % K];
            const v1x = curr.x - prev.x, v1y = curr.y - prev.y;
            const v2x = next.x - curr.x, v2y = next.y - curr.y;
            const len1 = Math.hypot(v1x, v1y);
            const len2 = Math.hypot(v2x, v2y);
            const cross = v1x * v2y - v1y * v2x;
            // 屏幕坐标系顺时针多边形：cross > 0 为外凸角，cross < 0 为内凹角
            const targetR = cross >= 0 ? outR : inR;
            const r = Math.max(0, Math.min(targetR, len1 / 2, len2 / 2));
            if (r > 0.25) {
                ctx.arcTo(curr.x, curr.y, next.x, next.y, r);
            } else {
                ctx.lineTo(curr.x, curr.y);
            }
        }
        ctx.closePath();
    }

    // ─── Advanced textbox background ───
    _drawAdvTextboxBg(ctx, s, x, y, w, h) {
        ctx.save();
        const bgColor = s.adv_bg_color || '#000000';
        const bgAlpha = (s.adv_bg_opacity || 150) / 255;
        ctx.globalAlpha = ctx.globalAlpha * bgAlpha;
        const rad = s.adv_bg_radius || 8;
        const ox = s.adv_bg_offset_x || 0;
        const oy = s.adv_bg_offset_y || 0;
        const bw = s.adv_bg_w || w;
        const bh = s.adv_bg_h || h;

        if (s.adv_bg_gradient_enabled) {
            const colors = typeof s.adv_bg_gradient_colors === 'string'
                ? s.adv_bg_gradient_colors.split(',').map(c => c.trim())
                : (Array.isArray(s.adv_bg_gradient_colors) ? s.adv_bg_gradient_colors : [bgColor, '#333']);
            if (colors.length >= 2) {
                const gradType = s.adv_bg_gradient_type || 'linear_h';
                let grad;
                if (gradType === 'linear_v') {
                    grad = ctx.createLinearGradient(x + ox, y + oy, x + ox, y + oy + bh);
                } else if (gradType === 'center') {
                    grad = ctx.createRadialGradient(x + ox + bw / 2, y + oy + bh / 2, 0,
                        x + ox + bw / 2, y + oy + bh / 2, Math.max(bw, bh) / 2);
                } else {
                    grad = ctx.createLinearGradient(x + ox, y + oy, x + ox + bw, y + oy);
                }
                colors.forEach((c, i) => grad.addColorStop(i / Math.max(1, colors.length - 1), c));
                ctx.fillStyle = grad;
            } else {
                ctx.fillStyle = bgColor;
            }
        } else {
            ctx.fillStyle = bgColor;
        }

        this._roundRect(ctx, x + ox, y + oy, bw, bh, rad);
        ctx.fill();

        if (s.adv_bg_gradient_highlight) {
            const hlGrad = ctx.createLinearGradient(x + ox, y + oy, x + ox, y + oy + bh * 0.3);
            hlGrad.addColorStop(0, 'rgba(255,255,255,0.24)');
            hlGrad.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = hlGrad;
            this._roundRect(ctx, x + ox, y + oy, bw, bh, rad);
            ctx.fill();
        }
        ctx.restore();
    }

    // ─── Independent outline/glow controls ───
    _resolveStrokeExpandLayerMetrics(s, li, seLayers = 3, seStep = 4, seFeather = 8, seLayerWidths = s?.stroke_expand_layer_widths || [], seLayerFeathers = s?.stroke_expand_layer_feathers || []) {
        const fallbackWidth = Number.isFinite(parseFloat(seLayerWidths[li]))
            ? parseFloat(seLayerWidths[li])
            : seStep * (li + 1);
        const fallbackFeather = Number.isFinite(parseFloat(seLayerFeathers[li]))
            ? parseFloat(seLayerFeathers[li])
            : seFeather;
        const controlsEnabled = s.effect_controls_enabled === true || s.effect_controls_enabled === 1 || s.effect_controls_enabled === 'true';
        if (!controlsEnabled) return { width: fallbackWidth, feather: fallbackFeather };

        const parseOr = (value, fallback) => {
            const parsed = parseFloat(value);
            return Number.isFinite(parsed) ? parsed : fallback;
        };
        const innerWidth = Math.max(0, parseOr(s.effect_inner_outline_width, 5));
        const glowRange = Math.max(innerWidth, parseOr(s.effect_glow_range, 22));
        const glowBlur = Math.max(0, parseOr(s.effect_glow_blur, 18));

        if (seLayers <= 1 || li === 0) {
            return { width: innerWidth, feather: Math.min(2, glowBlur * 0.11) };
        }
        if (li === seLayers - 1) {
            return { width: glowRange + innerWidth * 1.6, feather: glowBlur * 0.9 };
        }

        const lastGlowLayer = Math.max(1, seLayers - 2);
        const progress = Math.min(1, li / lastGlowLayer);
        return {
            width: innerWidth + (glowRange - innerWidth) * progress,
            feather: glowBlur * progress,
        };
    }

    _resolveStrokeExpandLayerOpacity(s, li) {
        const controlsEnabled = s.effect_controls_enabled === true || s.effect_controls_enabled === 1 || s.effect_controls_enabled === 'true';
        if (!controlsEnabled || li === 0) return 1;
        const parsed = parseFloat(s.effect_glow_opacity);
        const percent = Number.isFinite(parsed) ? parsed : 70;
        return Math.max(0, Math.min(1, percent / 100));
    }

    // ─── Multi-layer stroke expand ───
    _renderStrokeExpand(ctx, s, lines, lineWidths, cx, advEnabled, advAlign, advX, advW,
        cy, totalH, lineStep, fontStr, fontSize, letterSpacing, advY, advH, computeAlignedLineX = null) {
        const seLayers = parseInt(s.stroke_expand_layers) || 3;
        const seStep = parseFloat(s.stroke_expand_step) || 4;
        const seFeather = parseFloat(s.stroke_expand_feather) || 8;
        const seColorsStr = typeof s.stroke_expand_colors === 'string'
            ? s.stroke_expand_colors : (Array.isArray(s.stroke_expand_colors) ? s.stroke_expand_colors.join(',') : '#FF0000,#00FF00,#0000FF');
        const seColors = seColorsStr.split(',').map(c => c.trim()).filter(Boolean);
        const seLayerWidths = s.stroke_expand_layer_widths || [];
        const seLayerFeathers = s.stroke_expand_layer_feathers || [];

        let startY;
        if (advEnabled) {
            const advValign = (s.advanced_textbox_valign || 'center').toLowerCase();
            if (advValign === 'top') {
                startY = advY;
            } else if (advValign === 'bottom') {
                startY = advY + advH - totalH;
            } else {
                startY = cy - totalH / 2;
            }
        } else {
            startY = cy - totalH / 2;
        }

        ctx.save();
        ctx.font = fontStr;
        ctx.textBaseline = 'top';

        // Draw layers from outermost to innermost
        for (let li = seLayers - 1; li >= 0; li--) {
            const metrics = this._resolveStrokeExpandLayerMetrics(
                s, li, seLayers, seStep, seFeather, seLayerWidths, seLayerFeathers
            );
            const lw = metrics.width;
            const lf = metrics.feather;
            const color = li < seColors.length ? seColors[li] : seColors[seColors.length - 1] || '#000000';
            const layerOpacity = this._resolveStrokeExpandLayerOpacity(s, li);

            if (lf > 0) {
                // Feathered stroke: multiple passes with decreasing alpha
                const featherSteps = Math.min(8, Math.max(3, Math.floor(lf)));
                for (let fi = featherSteps; fi >= 0; fi--) {
                    const t = fi / featherSteps;
                    const expandW = lw + lf * t;
                    const alpha = Math.exp(-((t * 2.5) ** 2));
                    ctx.save();
                    ctx.globalAlpha = ctx.globalAlpha * alpha * 0.4 * layerOpacity;
                    ctx.strokeStyle = color;
                    ctx.lineWidth = expandW * 2;
                    ctx.lineJoin = 'round';
                    for (let i = 0; i < lines.length; i++) {
                        const line = lines[i];
                        const lineW = lineWidths[i];
                        let xS;
                        if (typeof computeAlignedLineX === 'function') xS = computeAlignedLineX(i, lineW);
                        else if (advEnabled && advAlign === 'left') xS = advX;
                        else if (advEnabled && advAlign === 'right') xS = advX + advW - lineW;
                        else xS = cx - lineW / 2;
                        const yS = startY + i * lineStep;
                        ctx.strokeText(line, xS, yS);
                    }
                    ctx.restore();
                }
            } else {
                ctx.save();
                ctx.globalAlpha = ctx.globalAlpha * layerOpacity;
                ctx.strokeStyle = color;
                ctx.lineWidth = lw * 2;
                ctx.lineJoin = 'round';
                for (let i = 0; i < lines.length; i++) {
                    const line = lines[i];
                    const lineW = lineWidths[i];
                    let xS;
                    if (typeof computeAlignedLineX === 'function') xS = computeAlignedLineX(i, lineW);
                    else if (advEnabled && advAlign === 'left') xS = advX;
                    else if (advEnabled && advAlign === 'right') xS = advX + advW - lineW;
                    else xS = cx - lineW / 2;
                    const yS = startY + i * lineStep;
                    ctx.strokeText(line, xS, yS);
                }
                ctx.restore();
            }
        }
        ctx.restore();
    }

    // ─── Single word stroke expand (for only_show_active_word) ───
    _renderWordStrokeExpand(ctx, s, wordStr, x, y, fontStr, letterSpacing) {
        const seLayers = parseInt(s.stroke_expand_layers) || 3;
        const seStep = parseFloat(s.stroke_expand_step) || 4;
        const seFeather = parseFloat(s.stroke_expand_feather) || 8;
        const seColorsStr = typeof s.stroke_expand_colors === 'string'
            ? s.stroke_expand_colors : (Array.isArray(s.stroke_expand_colors) ? s.stroke_expand_colors.join(',') : '#FF0000,#00FF00,#0000FF');
        const seColors = seColorsStr.split(',').map(c => c.trim()).filter(Boolean);
        const seLayerWidths = s.stroke_expand_layer_widths || [];
        const seLayerFeathers = s.stroke_expand_layer_feathers || [];

        ctx.save();
        ctx.font = fontStr;
        ctx.textBaseline = 'top';

        for (let li = seLayers - 1; li >= 0; li--) {
            const metrics = this._resolveStrokeExpandLayerMetrics(
                s, li, seLayers, seStep, seFeather, seLayerWidths, seLayerFeathers
            );
            const lw = metrics.width;
            const lf = metrics.feather;
            const color = li < seColors.length ? seColors[li] : seColors[seColors.length - 1] || '#000000';
            const layerOpacity = this._resolveStrokeExpandLayerOpacity(s, li);

            if (lf > 0) {
                const featherSteps = Math.min(8, Math.max(3, Math.floor(lf)));
                for (let fi = featherSteps; fi >= 0; fi--) {
                    const t = fi / featherSteps;
                    const expandW = lw + lf * t;
                    const alpha = Math.exp(-((t * 2.5) ** 2));
                    ctx.save();
                    ctx.globalAlpha = ctx.globalAlpha * alpha * 0.4 * layerOpacity;
                    ctx.strokeStyle = color;
                    ctx.lineWidth = expandW * 2;
                    ctx.lineJoin = 'round';
                    if (letterSpacing > 0) {
                        this._strokeTextSpaced(ctx, wordStr, x, y, letterSpacing);
                    } else {
                        ctx.strokeText(wordStr, x, y);
                    }
                    ctx.restore();
                }
            } else {
                ctx.save();
                ctx.globalAlpha = ctx.globalAlpha * layerOpacity;
                ctx.strokeStyle = color;
                ctx.lineWidth = lw * 2;
                ctx.lineJoin = 'round';
                if (letterSpacing > 0) {
                    this._strokeTextSpaced(ctx, wordStr, x, y, letterSpacing);
                } else {
                    ctx.strokeText(wordStr, x, y);
                }
                ctx.restore();
            }
        }
        ctx.restore();
    }

    // ─── Helper: resolve solid color or CanvasGradient for outline & 3D extrusion ───
    _resolveOutlineOrExtrudeStyle(ctx, baseColor, x, y, text, letterSpacing = 0, s = null, gradBounds = null) {
        const rawSpec = (s && s.outline_gradient_enabled && s.outline_gradient_colors)
            ? s.outline_gradient_colors
            : baseColor;
        const colors = Array.isArray(rawSpec)
            ? rawSpec.map(c => String(c || '').trim()).filter(Boolean)
            : (typeof rawSpec === 'string' && rawSpec.includes(','))
                ? rawSpec.split(',').map(c => c.trim()).filter(Boolean)
                : [];
        if (colors.length < 2) {
            return baseColor || '#000000';
        }
        const match = ctx.font.match(/(\d+(?:\.\d+)?)px/);
        const fontSize = match ? parseFloat(match[1]) : 52;
        const dir = (s && s.outline_gradient_direction) || 'vertical';
        const scope = (s && s.outline_gradient_scope) || 'block';
        const blockBounds = (scope !== 'line' && s && s._blockGradBounds) ? s._blockGradBounds : gradBounds;
        const useSpan = blockBounds && Number.isFinite(blockBounds.x) && Number.isFinite(blockBounds.w);
        const gx = useSpan ? blockBounds.x : x;
        const gy = useSpan ? blockBounds.y : y;
        const gw = useSpan
            ? Math.max(1, blockBounds.w)
            : ((letterSpacing > 0)
                ? (ctx.measureText(text).width + letterSpacing * Math.max(0, text.length - 1))
                : ctx.measureText(text).width) || (fontSize * 2);
        const gh = useSpan ? Math.max(1, blockBounds.h || fontSize * 1.1) : (fontSize * 1.1);
        let grad;
        if (dir === 'horizontal') {
            grad = ctx.createLinearGradient(gx, gy, gx + gw, gy);
        } else if (dir === 'diagonal') {
            grad = ctx.createLinearGradient(gx, gy, gx + gw, gy + gh);
        } else {
            grad = ctx.createLinearGradient(gx, gy, gx, gy + gh);
        }
        colors.forEach((c, i) => {
            grad.addColorStop(i / Math.max(1, colors.length - 1), c);
        });
        return grad;
    }

    /**
     * Resolve effective base text color/gradient, spoken highlight color/gradient,
     * and whether spoken highlight is active across all subtitle renderers.
     */
    _resolveTextAndHighlightColors(s, opts = {}) {
        const defaultText = opts.defaultText !== undefined ? opts.defaultText : '#FFFFFF';
        const defaultHigh = opts.defaultHigh !== undefined ? opts.defaultHigh : '#FFD700';
        const style = s || {};
        const hasTextGrad = Boolean(
            style.text_gradient_enabled &&
            style.text_gradient_colors &&
            String(style.text_gradient_colors).includes(',')
        );
        const textColor = hasTextGrad
            ? String(style.text_gradient_colors).trim()
            : ((style.color_text && String(style.color_text).trim()) || defaultText);

        const highlightEnabled = style.highlight_enabled !== false && style.karaoke_highlight !== false;
        const hasHighGrad = Boolean(
            style.high_gradient_enabled &&
            style.high_gradient_colors &&
            String(style.high_gradient_colors).includes(',')
        );
        const highColor = hasHighGrad
            ? String(style.high_gradient_colors).trim()
            : ((style.color_high && String(style.color_high).trim()) || defaultHigh);
        return { textColor, highColor, highlightEnabled, hasTextGrad, hasHighGrad };
    }

    /**
     * Resolve a Canvas fillStyle from a solid color string or comma-separated gradient list.
     */
    _resolveWordFillStyle(ctx, fillColor, x, y, text, letterSpacing = 0, s = null, gradBounds = null) {
        if (typeof fillColor === 'string' && fillColor.includes(',')) {
            const colors = fillColor.split(',').map(c => c.trim()).filter(Boolean);
            if (colors.length >= 2) {
                const match = ctx.font.match(/(\d+)px/);
                const fontSize = match ? parseFloat(match[1]) : 80;
                let dir = 'horizontal';
                if (s) {
                    if (fillColor === s.color_high || fillColor === s.high_gradient_colors) {
                        dir = s.high_gradient_direction || s.text_gradient_direction || 'horizontal';
                    } else {
                        dir = s.text_gradient_direction || 'horizontal';
                    }
                }
                const useSpan = gradBounds && Number.isFinite(gradBounds.x) && Number.isFinite(gradBounds.w);
                const gx = useSpan ? gradBounds.x : x;
                const gy = useSpan ? gradBounds.y : y;
                const gw = useSpan
                    ? Math.max(1, gradBounds.w)
                    : ((letterSpacing > 0)
                        ? (ctx.measureText(text).width + letterSpacing * Math.max(0, text.length - 1))
                        : ctx.measureText(text).width) || (fontSize * 2);
                const gh = useSpan ? Math.max(1, gradBounds.h || fontSize * 0.95) : (fontSize * 0.95);
                let grad;
                if (dir === 'horizontal') {
                    grad = ctx.createLinearGradient(gx, gy, gx + gw, gy);
                } else if (dir === 'diagonal') {
                    grad = ctx.createLinearGradient(gx, gy, gx + gw, gy + gh);
                } else {
                    grad = ctx.createLinearGradient(gx, gy, gx, gy + gh);
                }
                colors.forEach((c, i) => {
                    grad.addColorStop(i / Math.max(1, colors.length - 1), c);
                });
                return grad;
            }
        }
        return fillColor;
    }

    /**
     * Resolve word timings and active spoken word index for rich-text subtitle rendering.
     */
    _resolveWordTimingsAndActiveIndex(s, segment, currentTime, totalWords) {
        if (!segment || totalWords <= 0 || currentTime == null) {
            return { timings: [], activeSpokenIdx: -1 };
        }
        const segStart = Number(segment.start) || 0;
        const segEnd = Math.max(segStart + 0.05, Number(segment.end) || (segStart + 2.0));
        const segDur = Math.max(0.05, segEnd - segStart);
        const wordsInfo = typeof this._getTimedWords === 'function'
            ? (this._getTimedWords(segment) || [])
            : (Array.isArray(segment.words) ? segment.words : []);
        const timings = Array.from({ length: totalWords }, (_, idx) => {
            const wInfo = idx < wordsInfo.length ? wordsInfo[idx] : null;
            const fbStart = segStart + segDur * (idx / totalWords);
            const fbEnd = segStart + segDur * ((idx + 1) / totalWords);
            const rawStart = wInfo ? Number(wInfo.start) : NaN;
            const rawEnd = wInfo ? Number(wInfo.end) : NaN;
            const start = Number.isFinite(rawStart) ? rawStart : fbStart;
            const end = Number.isFinite(rawEnd) ? Math.max(start + 0.01, rawEnd) : Math.max(start + 0.01, fbEnd);
            return { start, end };
        });
        let activeSpokenIdx = -1;
        if (currentTime >= segStart - 1e-6 && currentTime <= segEnd + 1e-6) {
            activeSpokenIdx = timings.findIndex((wt, idx) =>
                currentTime >= wt.start && (idx === totalWords - 1 ? currentTime <= wt.end : currentTime < wt.end)
            );
            if (activeSpokenIdx < 0) {
                for (let k = totalWords - 1; k >= 0; k--) {
                    if (currentTime >= timings[k].start - 1e-6) {
                        activeSpokenIdx = k;
                        break;
                    }
                }
                if (activeSpokenIdx < 0) activeSpokenIdx = 0;
            }
        }
        return { timings, activeSpokenIdx };
    }

    _resolveDynamicBoxAlpha(opacityVal, fallback = 200) {
        if (opacityVal === undefined || opacityVal === null || opacityVal === '') return fallback / 255;
        const n = Number(opacityVal);
        if (!Number.isFinite(n)) return fallback / 255;
        if (n > 0 && n < 1) return Math.max(0, Math.min(1, n));
        return Math.max(0, Math.min(1, n / 255));
    }

    /**
     * Draw a rounded highlight box behind the currently spoken word/chunk.
     * Shared across standard karaoke, rich text, custom animations, and mixed layout.
     */
    _drawDynamicHighlightBox(ctx, s, rect, opts = {}) {
        if (!ctx || !s || !s.dynamic_box || !rect || typeof this._roundRect !== 'function') return;
        const sizeRatio = (Number.isFinite(Number(opts.sizeRatio)) && Number(opts.sizeRatio) > 0)
            ? Number(opts.sizeRatio)
            : 1.0;
        const defaultPad = opts.defaultPad !== undefined ? opts.defaultPad : 4;
        const rawPad = (s.high_padding !== undefined && s.high_padding !== null && s.high_padding !== '')
            ? Number(s.high_padding)
            : defaultPad;
        const safePad = Number.isFinite(rawPad) ? rawPad : defaultPad;
        const dynPad = safePad * sizeRatio;
        const dynPadY = (opts.padY !== undefined ? Number(opts.padY) : safePad) * sizeRatio;
        const dynOffY = (Number(s.high_offset_y) || 0) * sizeRatio;
        const effectiveBoxScale = (Number.isFinite(Number(opts.scale)) && Number(opts.scale) > 0)
            ? Number(opts.scale)
            : 1.0;
        let boxW = (rect.w + dynPad * 2) * effectiveBoxScale;
        let boxH = (rect.h + dynPadY * 2) * effectiveBoxScale;
        let boxX = (effectiveBoxScale !== 1.0 && opts.centerX != null)
            ? (opts.centerX - boxW / 2)
            : (rect.x - dynPad * effectiveBoxScale);
        let boxY = (effectiveBoxScale !== 1.0 && opts.centerY != null)
            ? (opts.centerY - boxH / 2 + dynOffY)
            : (rect.y - dynPadY * effectiveBoxScale + dynOffY);

        const anim = opts.anim || (typeof ReelsAnimEngine !== 'undefined'
            ? ReelsAnimEngine
            : (typeof window !== 'undefined' ? window.ReelsAnimEngine : null));
        if (s.dyn_box_anim && anim && typeof anim.computeDynBoxScale === 'function'
            && opts.currentTime != null && opts.wordStart != null) {
            const dscale = anim.computeDynBoxScale(
                opts.currentTime,
                opts.wordStart,
                opts.wordEnd ?? (opts.wordStart + 0.3),
                s.dyn_box_anim_overshoot || 1.3,
                s.dyn_box_anim_duration || 0.15
            );
            if (Math.abs(dscale - 1.0) > 0.01) {
                const dbCx = boxX + boxW / 2;
                const dbCy = boxY + boxH / 2;
                boxW *= dscale;
                boxH *= dscale;
                boxX = dbCx - boxW / 2;
                boxY = dbCy - boxH / 2;
            }
        }
        if (boxW <= 0 || boxH <= 0) return;

        ctx.save();
        const baseAlpha = opts.baseAlpha !== undefined ? opts.baseAlpha : (ctx.globalAlpha ?? 1);
        const dynColor = s.color_high_bg || '#FFD700';
        const dynAlpha = this._resolveDynamicBoxAlpha(s.opacity_high_bg, 200);
        ctx.globalAlpha = Math.max(0, Math.min(1, baseAlpha * dynAlpha));
        const dynGlow = Math.max(0, Number(s.dynamic_box_glow_blur) || 0) * sizeRatio;
        if (dynGlow > 0) {
            ctx.shadowColor = dynColor;
            ctx.shadowBlur = dynGlow;
        }
        const rawRad = (s.dynamic_radius !== undefined && s.dynamic_radius !== null && s.dynamic_radius !== '')
            ? Number(s.dynamic_radius)
            : 6;
        const dynRad = Math.min(Math.max(0, (Number.isFinite(rawRad) ? rawRad : 6) * sizeRatio), boxW / 2, boxH / 2);
        this._roundRect(ctx, boxX, boxY, boxW, boxH, dynRad);
        if (s.dynamic_box_stroke && typeof ctx.stroke === 'function') {
            ctx.strokeStyle = dynColor;
            ctx.lineWidth = Math.max(0.5, (Number(s.dynamic_box_stroke_width) || 3) * sizeRatio);
            ctx.lineJoin = 'round';
            ctx.stroke();
        } else if (typeof ctx.fill === 'function') {
            ctx.fillStyle = dynColor;
            ctx.fill();
            const extBorderW = Math.max(0, Number(s.dynamic_box_border_width) || 0) * sizeRatio;
            if (extBorderW > 0 && typeof ctx.stroke === 'function') {
                ctx.shadowBlur = 0;
                ctx.globalAlpha = Math.max(0, Math.min(1, baseAlpha));
                ctx.strokeStyle = s.dynamic_box_border_color || '#FFE600';
                ctx.lineWidth = extBorderW;
                ctx.lineJoin = 'round';
                ctx.stroke();
            }
        }
        ctx.restore();
    }

    /**
     * Compute vertical arch offset and tangent tilt angle for a character center along a circular arc.
     */
    _computeArchCharTransform(charCenterX, archCenterX, fontSize, archCurve, maxHalfSpan = 0) {
        const curve = Math.max(-100, Math.min(100, Number(archCurve) || 0));
        if (Math.abs(curve) < 1) {
            return { offsetY: 0, angle: 0 };
        }
        const archSign = curve >= 0 ? 1 : -1;
        const mag = Math.abs(curve) / 100;
        const radius = Math.max(fontSize * 5.8 / Math.max(0.05, mag), maxHalfSpan * 1.25);
        const rawDx = (Number(charCenterX) || 0) - (Number(archCenterX) || 0);
        const clampedDx = Math.max(-radius * 0.72, Math.min(radius * 0.72, rawDx));
        const sqrtTerm = Math.sqrt(Math.max(1, radius * radius - clampedDx * clampedDx));
        const sag = radius - sqrtTerm;
        return {
            offsetY: archSign * sag,
            angle: archSign * Math.atan2(clampedDx, sqrtTerm),
        };
    }

    /**
     * Render a word/slice character-by-character along a concentric circular arch curve.
     */
    _drawArchedWordSegment(
        ctx, text, startX, y, archCfg,
        fillColor, useStroke, strokeColor, strokeWidth, strokeAlpha,
        shadowBlur, shadowOffX, shadowOffY, shadowColor, shadowAlpha,
        letterSpacing = 0, s = null, gradBounds = null, perCharTransform = null
    ) {
        const chars = Array.from(String(text || ''));
        if (chars.length === 0) return;
        const { archCenterX, fontSize, archCurve, maxHalfSpan } = archCfg || {};
        const pivotOffsetY = fontSize * 0.55;
        const spacing = Number(letterSpacing) || 0;
        let spacedCursorX = startX;
        let prefixStr = '';
        for (let ci = 0; ci < chars.length; ci++) {
            const ch = chars[ci];
            const chWidth = ctx.measureText(ch).width;
            const charLeftX = spacing !== 0
                ? spacedCursorX
                : (startX + (prefixStr ? ctx.measureText(prefixStr).width : 0));
            const charCenterX = charLeftX + chWidth / 2;
            const charCenterY = y + pivotOffsetY;
            const archT = this._computeArchCharTransform(charCenterX, archCenterX, fontSize, archCurve, maxHalfSpan);
            const extra = typeof perCharTransform === 'function'
                ? perCharTransform(ci, ch, charCenterX, charCenterY)
                : null;
            const extraScale = extra && Number.isFinite(extra.scale) ? extra.scale : 1.0;
            const extraDy = extra && Number.isFinite(extra.dy) ? extra.dy : 0;
            const localGradBounds = gradBounds
                ? {
                    x: gradBounds.x - charCenterX,
                    y: gradBounds.y - charCenterY,
                    w: gradBounds.w,
                    h: gradBounds.h,
                }
                : null;
            ctx.save();
            ctx.translate(charCenterX, charCenterY + archT.offsetY);
            if (Math.abs(archT.angle) > 0.0001) {
                ctx.rotate(archT.angle);
            }
            if (extraDy !== 0) {
                ctx.translate(0, extraDy);
            }
            if (Math.abs(extraScale - 1.0) > 0.001) {
                ctx.scale(extraScale, extraScale);
            }
            this._drawWord(
                ctx, ch, -chWidth / 2, -pivotOffsetY, fillColor,
                useStroke, strokeColor, strokeWidth, strokeAlpha,
                shadowBlur, shadowOffX, shadowOffY, shadowColor, shadowAlpha,
                0, s, localGradBounds
            );
            ctx.restore();
            if (spacing !== 0) {
                spacedCursorX += chWidth + spacing;
            } else {
                prefixStr += ch;
            }
        }
    }

    // ─── Helper: draw word with optional letter spacing ───
    _drawWord(ctx, text, x, y, fillColor,
        useStroke, strokeColor, strokeWidth, strokeAlpha,
        shadowBlur, shadowOffX, shadowOffY, shadowColor, shadowAlpha, letterSpacing = 0, s = null, gradBounds = null) {

        // Speed Trail (motion blur / speed lines)
        if (s && s.speed_trail_enabled) {
            ctx.save();
            const layers = s.speed_trail_layers ?? 5;
            const step = s.speed_trail_step ?? -8;
            const trailColor = s.speed_trail_color || '#FFFFFF';
            const baseAlpha = (s.speed_trail_opacity ?? 80) / 255;
            
            for (let i = 1; i <= layers; i++) {
                ctx.save();
                ctx.globalAlpha = ctx.globalAlpha * baseAlpha * (1 - i / (layers + 1));
                ctx.fillStyle = trailColor;
                if (letterSpacing > 0) {
                    this._fillTextSpaced(ctx, text, x + i * step, y, letterSpacing);
                } else {
                    ctx.fillText(text, x + i * step, y);
                }
                ctx.restore();
            }
            ctx.restore();
        }

        // Shadow / 3D Extrusion
        if (shadowBlur > 0 || shadowOffX !== 0 || shadowOffY !== 0) {
            ctx.save();
            ctx.globalAlpha *= shadowAlpha;
            const isExtrude3D = Boolean(s && s.extrude_3d_enabled && shadowBlur === 0 && (shadowOffX !== 0 || shadowOffY !== 0));
            const resolvedShadowStyle = isExtrude3D
                ? this._resolveOutlineOrExtrudeStyle(ctx, shadowColor, x, y, text, letterSpacing, s, gradBounds)
                : shadowColor;
            ctx.fillStyle = resolvedShadowStyle;
            if (isExtrude3D) {
                const steps = Math.min(20, Math.max(1, Math.ceil(Math.hypot(shadowOffX, shadowOffY))));
                for (let step = 1; step <= steps; step++) {
                    const t = step / steps;
                    const sx = x + shadowOffX * t;
                    const sy = y + shadowOffY * t;
                    if (strokeWidth > 0) {
                        ctx.strokeStyle = resolvedShadowStyle;
                        ctx.lineWidth = strokeWidth * 2;
                        ctx.lineJoin = 'round';
                        ctx.miterLimit = 2;
                        if (letterSpacing > 0) {
                            this._strokeTextSpaced(ctx, text, sx, sy, letterSpacing);
                        } else {
                            ctx.strokeText(text, sx, sy);
                        }
                    }
                    if (letterSpacing > 0) {
                        this._fillTextSpaced(ctx, text, sx, sy, letterSpacing);
                    } else {
                        ctx.fillText(text, sx, sy);
                    }
                }
            } else {
                // 使用 Canvas 原生阴影 API, 产生真正的高斯模糊
                if (shadowBlur > 0) {
                    ctx.shadowColor = shadowColor;
                    ctx.shadowBlur = shadowBlur;
                    ctx.shadowOffsetX = shadowOffX;
                    ctx.shadowOffsetY = shadowOffY;
                }
                if (letterSpacing > 0) {
                    this._fillTextSpaced(ctx, text, x + (shadowBlur > 0 ? 0 : shadowOffX), y + (shadowBlur > 0 ? 0 : shadowOffY), letterSpacing);
                } else {
                    ctx.fillText(text, x + (shadowBlur > 0 ? 0 : shadowOffX), y + (shadowBlur > 0 ? 0 : shadowOffY));
                }
            }
            ctx.restore();
        }

        // Stroke
        if (useStroke && strokeWidth > 0) {
            ctx.save();
            ctx.globalAlpha *= strokeAlpha;
            ctx.strokeStyle = this._resolveOutlineOrExtrudeStyle(ctx, strokeColor, x, y, text, letterSpacing, s, gradBounds);
            ctx.lineWidth = strokeWidth * 2;
            ctx.lineJoin = 'round';
            ctx.miterLimit = 2;
            if (letterSpacing > 0) {
                this._strokeTextSpaced(ctx, text, x, y, letterSpacing);
            } else {
                ctx.strokeText(text, x, y);
            }
            ctx.restore();
        }

        // Fill
        ctx.fillStyle = this._resolveWordFillStyle(ctx, fillColor, x, y, text, letterSpacing, s, gradBounds);
        if (letterSpacing > 0) {
            this._fillTextSpaced(ctx, text, x, y, letterSpacing);
        } else {
            ctx.fillText(text, x, y);
        }
    }

    // ─── Helper: draw word shadow + outer stroke only (Pass 1 of unified sticker outline) ───
    _drawWordShadowAndStroke(ctx, text, x, y,
        strokeColor, strokeWidth, strokeAlpha,
        shadowBlur, shadowOffX, shadowOffY, shadowColor, shadowAlpha, letterSpacing = 0, s = null, gradBounds = null) {
        if (shadowBlur > 0 || shadowOffX !== 0 || shadowOffY !== 0) {
            ctx.save();
            ctx.globalAlpha *= shadowAlpha;
            const isExtrude3D = Boolean(s && s.extrude_3d_enabled && shadowBlur === 0 && (shadowOffX !== 0 || shadowOffY !== 0));
            const resolvedShadowStyle = isExtrude3D
                ? this._resolveOutlineOrExtrudeStyle(ctx, shadowColor, x, y, text, letterSpacing, s, gradBounds)
                : shadowColor;
            ctx.fillStyle = resolvedShadowStyle;
            if (isExtrude3D) {
                const steps = Math.min(20, Math.max(1, Math.ceil(Math.hypot(shadowOffX, shadowOffY))));
                for (let step = 1; step <= steps; step++) {
                    const t = step / steps;
                    const sx = x + shadowOffX * t;
                    const sy = y + shadowOffY * t;
                    if (strokeWidth > 0) {
                        ctx.strokeStyle = resolvedShadowStyle;
                        ctx.lineWidth = strokeWidth * 2;
                        ctx.lineJoin = 'round';
                        ctx.miterLimit = 2;
                        if (letterSpacing > 0) {
                            this._strokeTextSpaced(ctx, text, sx, sy, letterSpacing);
                        } else {
                            ctx.strokeText(text, sx, sy);
                        }
                    }
                    if (letterSpacing > 0) {
                        this._fillTextSpaced(ctx, text, sx, sy, letterSpacing);
                    } else {
                        ctx.fillText(text, sx, sy);
                    }
                }
            } else {
                if (shadowBlur > 0) {
                    ctx.shadowColor = shadowColor;
                    ctx.shadowBlur = shadowBlur;
                    ctx.shadowOffsetX = shadowOffX;
                    ctx.shadowOffsetY = shadowOffY;
                }
                const sx = x + (shadowBlur > 0 ? 0 : shadowOffX);
                const sy = y + (shadowBlur > 0 ? 0 : shadowOffY);
                if (strokeWidth > 0) {
                    ctx.strokeStyle = shadowColor;
                    ctx.lineWidth = strokeWidth * 2;
                    ctx.lineJoin = 'round';
                    ctx.miterLimit = 2;
                    if (letterSpacing > 0) {
                        this._strokeTextSpaced(ctx, text, sx, sy, letterSpacing);
                    } else {
                        ctx.strokeText(text, sx, sy);
                    }
                }
                if (letterSpacing > 0) {
                    this._fillTextSpaced(ctx, text, sx, sy, letterSpacing);
                } else {
                    ctx.fillText(text, sx, sy);
                }
            }
            ctx.restore();
        }

        if (strokeWidth > 0) {
            ctx.save();
            ctx.globalAlpha *= strokeAlpha;
            ctx.strokeStyle = this._resolveOutlineOrExtrudeStyle(ctx, strokeColor, x, y, text, letterSpacing, s, gradBounds);
            ctx.lineWidth = strokeWidth * 2;
            ctx.lineJoin = 'round';
            ctx.miterLimit = 2;
            if (letterSpacing > 0) {
                this._strokeTextSpaced(ctx, text, x, y, letterSpacing);
            } else {
                ctx.strokeText(text, x, y);
            }
            ctx.restore();
        }
    }

    // ─── Render-time sub-paging by max_words_per_segment & sentence/clause breaks ───
    _resolveSubSegmentByWordLimit(segment, s, currentTime, maxWordsPerSeg) {
        if (!segment || !(maxWordsPerSeg > 0)) return segment;
        const rawText = String(segment.edited_text ?? segment.text ?? '').trim();
        if (!rawText) return segment;
        const tokens = rawText.split(/\s+/).filter(Boolean);
        if (tokens.length === 0) return segment;

        const isSentenceEndToken = (tok) => {
            const t = String(tok || '').trim();
            if (!/[.!?。！？]+['"\u201D\u2019）)】\]》」]*$/.test(t)) return false;
            if (/^(mr|mrs|ms|dr|st|prof|sr|jr|vs|etc|no)\.$/i.test(t)) return false;
            return true;
        };
        const isClauseCommaToken = (tok) => /[，,;；]['"\u201D\u2019）)】\]》」]*$/.test(String(tok || '').trim());

        const hasInternalSentenceBreak = tokens.slice(0, -1).some(isSentenceEndToken);
        if (tokens.length <= maxWordsPerSeg && !hasInternalSentenceBreak) {
            return segment;
        }

        const segStart = Number(segment.start) || 0;
        const segEnd = Math.max(segStart + 0.001, Number(segment.end) || (segStart + 0.001));
        const segDur = Math.max(0.001, segEnd - segStart);
        const rawWords = Array.isArray(segment.words) ? segment.words : [];

        let timedWords;
        if (rawWords.length === tokens.length) {
            timedWords = tokens.map((tok, i) => {
                const w = rawWords[i];
                const fbStart = segStart + segDur * (i / tokens.length);
                const fbEnd = segStart + segDur * ((i + 1) / tokens.length);
                const ws = Number(w?.start);
                const we = Number(w?.end);
                return {
                    word: tok,
                    start: Number.isFinite(ws) ? ws : fbStart,
                    end: Number.isFinite(we) ? we : fbEnd,
                };
            });
        } else {
            const weights = tokens.map(tok => {
                let w = Math.max(1, tok.replace(/[^\p{L}\p{N}]/gu, '').length || 1);
                if (isSentenceEndToken(tok)) w += 2.5;
                else if (isClauseCommaToken(tok)) w += 1.2;
                return w;
            });
            const totalW = Math.max(1, weights.reduce((a, b) => a + b, 0));
            let accum = 0;
            timedWords = tokens.map((tok, i) => {
                const ws = segStart + segDur * (accum / totalW);
                accum += weights[i];
                const we = i === tokens.length - 1 ? segEnd : (segStart + segDur * (accum / totalW));
                return { word: tok, start: ws, end: we };
            });
        }

        const chunks = [];
        let curChunk = [];
        let clauseWordCount = 0;

        for (let i = 0; i < timedWords.length; i++) {
            const wObj = timedWords[i];
            curChunk.push(wObj);
            clauseWordCount++;
            const isLast = (i === timedWords.length - 1);
            if (isLast) break;

            const nextObj = timedWords[i + 1];
            const gapToNext = (Number(nextObj?.start) || 0) - (Number(wObj?.end) || 0);
            const sentBreak = isSentenceEndToken(wObj.word);
            const commaBreak = isClauseCommaToken(wObj.word) && (clauseWordCount > maxWordsPerSeg || gapToNext >= 0.22);

            if (sentBreak || commaBreak) {
                chunks.push(curChunk);
                curChunk = [];
                clauseWordCount = 0;
            } else if (curChunk.length >= maxWordsPerSeg) {
                chunks.push(curChunk);
                curChunk = [];
            }
        }
        if (curChunk.length > 0) chunks.push(curChunk);
        if (chunks.length <= 1) return segment;

        const subPages = chunks.map((chunkWords, idx) => {
            const firstW = chunkWords[0];
            const lastW = chunkWords[chunkWords.length - 1];
            const cStart = idx === 0 ? segStart : Math.max(segStart, Number(firstW.start) || segStart);
            const cEnd = idx === chunks.length - 1
                ? segEnd
                : Math.max(cStart + 0.001, Number(chunks[idx + 1][0].start) || Number(lastW.end) || segEnd);
            const subText = chunkWords.map(w => w.word).join(' ');
            return {
                ...segment,
                start: cStart,
                end: cEnd,
                text: subText,
                edited_text: subText,
                words: chunkWords,
            };
        });

        if (currentTime == null) return subPages[0];
        for (let idx = 0; idx < subPages.length; idx++) {
            const sp = subPages[idx];
            const isLast = (idx === subPages.length - 1);
            if (currentTime >= sp.start - 1e-6 && (isLast ? currentTime <= sp.end + 1e-6 : currentTime < sp.end)) {
                return sp;
            }
        }
        return currentTime < subPages[0].start ? subPages[0] : subPages[subPages.length - 1];
    }

    // ─── Balanced 2-Line Wrapper (top-heavy pyramid / balanced 2-line caption layout) ───
    _wrapBalancedTwoLines(words, maxWidth, maxWordsPerLine = 0, joiner = ' ', letterSpacing = 0, wordSpacing = 0) {
        if (!Array.isArray(words) || words.length === 0) return [];
        if (words.length === 1) return [words[0]];

        const ctx = this.ctx;
        let bestK = Math.ceil(words.length / 2);
        let bestCost = Infinity;

        for (let k = 1; k < words.length; k++) {
            const line1Words = words.slice(0, k);
            const line2Words = words.slice(k);
            const line1Str = line1Words.join(joiner);
            const line2Str = line2Words.join(joiner);
            const w1 = this._measureLineWithSpacing(ctx, line1Str, letterSpacing, wordSpacing);
            const w2 = this._measureLineWithSpacing(ctx, line2Str, letterSpacing, wordSpacing);

            let wordCountOverflow = 0;
            if (maxWordsPerLine > 0) {
                wordCountOverflow = (
                    Math.max(0, line1Words.length - maxWordsPerLine) +
                    Math.max(0, line2Words.length - maxWordsPerLine)
                ) * 5000;
            }

            let widthOverflow = 0;
            if (Number.isFinite(maxWidth) && maxWidth > 0) {
                widthOverflow = (Math.max(0, w1 - maxWidth) + Math.max(0, w2 - maxWidth)) * 4.0;
            }

            const diff = Math.abs(w1 - w2);
            // Prefer Line 1 >= Line 2 (top-heavy pyramid, e.g. "3 SIGNS GOD IS / PROTECTING", "YOU FROM / HARM.")
            const bottomHeavyPenalty = w2 > w1 ? (w2 - w1) * 1.8 : 0;

            const cost = wordCountOverflow + widthOverflow + diff + bottomHeavyPenalty;
            if (cost < bestCost) {
                bestCost = cost;
                bestK = k;
            }
        }

        return [
            words.slice(0, bestK).join(joiner),
            words.slice(bestK).join(joiner),
        ];
    }

    // ─── Letter-spaced text rendering ───
    _fillTextSpaced(ctx, text, x, y, spacing) {
        if (!spacing || requiresComplexScriptShaping(text)) {
            ctx.fillText(text, x, y);
            return;
        }
        let cx = x;
        for (const ch of getWritingGraphemes(text)) {
            ctx.fillText(ch, cx, y);
            cx += ctx.measureText(ch).width + spacing;
        }
    }

    _strokeTextSpaced(ctx, text, x, y, spacing) {
        if (!spacing || requiresComplexScriptShaping(text)) {
            ctx.strokeText(text, x, y);
            return;
        }
        let cx = x;
        for (const ch of getWritingGraphemes(text)) {
            ctx.strokeText(ch, cx, y);
            cx += ctx.measureText(ch).width + spacing;
        }
    }

    _measureTextWithSpacing(ctx, text, spacing = 0) {
        if (!spacing || spacing === 0 || requiresComplexScriptShaping(text)) return ctx.measureText(text).width;
        const graphemes = getWritingGraphemes(text);
        if (graphemes.length === 0) return 0;
        let w = 0;
        for (const ch of graphemes) {
            w += ctx.measureText(ch).width + spacing;
        }
        return Math.max(0, w - spacing); // remove last spacing
    }

    /**
     * 测量整行宽度：每个单词内部使用 letterSpacing，单词之间使用 wordSpacing
     * 区别于 _measureTextWithSpacing 对所有字符统一加 spacing
     */
    _measureLineWithSpacing(ctx, line, letterSpacing = 0, wordSpacing = 0) {
        if (!letterSpacing && !wordSpacing) return ctx.measureText(line).width;
        const words = line.split(/\s+/).filter(Boolean);
        if (words.length === 0) return 0;
        let total = 0;
        for (let i = 0; i < words.length; i++) {
            total += this._measureTextWithSpacing(ctx, words[i], letterSpacing);
            if (i < words.length - 1) {
                total += ctx.measureText(' ').width + wordSpacing;
            }
        }
        return total;
    }

    _measureLineWithRandomSpacing(ctx, line, letterSpacing = 0, wordSpacing = 0, style = {}, segStart = 0, startWordIdx = 0) {
        const words = line.split(/\s+/).filter(Boolean);
        if (words.length === 0) return { width: 0, nextWordIdx: startWordIdx };
        let total = 0;
        let wordIdx = startWordIdx;
        const popMax = Math.max(1.0,
            Number(style.word_pop_random_max_scale ?? 1.0),
            Number(style.word_pop_random_pulse_max_scale ?? 1.0),
            Number(style.letter_jump_scale ?? 1.0)
        );
        const baseSpaceW = ctx.measureText(' ').width + wordSpacing;
        const antiCollisionPadding = (popMax > 1.05) ? (baseSpaceW * (popMax - 1.0) * 1.2) : 0;
        const safeSpaceW = baseSpaceW + antiCollisionPadding;

        for (let i = 0; i < words.length; i++) {
            const rawW = this._measureTextWithSpacing(ctx, words[i], letterSpacing);
            let allocScale = 1.0;
            if ((style.anim_in_type || 'none') === 'word_pop_random') {
                allocScale = this._computeWordRandomFinalScale(
                    wordIdx, segStart, segStart,
                    Number(style.word_pop_random_min_scale ?? 0.7),
                    Number(style.word_pop_random_max_scale ?? 1.34)
                );
            } else if ((style.anim_in_type || 'none') === 'word_pop_random_pulse') {
                const pMax = Number(style.word_pop_random_pulse_max_scale ?? 1.40);
                allocScale = Math.max(1.0, pMax * 0.85);
            } else if ((style.anim_in_type || 'none') === 'letter_jump') {
                const ljScale = Number(style.letter_jump_scale ?? 1.5);
                if (ljScale > 1.0) allocScale = ljScale;
            }
            total += rawW * allocScale;
            if (i < words.length - 1) {
                total += safeSpaceW + this._computeRandomWordSpacing(style, wordIdx, segStart, segStart);
            }
            wordIdx++;
        }
        return { width: total, nextWordIdx: wordIdx };
    }

    _seededRand(seed) {
        const raw = (Math.sin(seed) * 43758.5453) % 1;
        return raw < 0 ? raw + 1 : raw;
    }

    _randomSpacingSeed(style) {
        const seed = Number(style && style.random_spacing_seed);
        return Number.isFinite(seed) ? seed : 1;
    }

    _computeRandomWordSpacing(style, wordIdx, segStart = 0, wordStart = 0) {
        const max = Math.max(0, Number(style && style.random_word_spacing) || 0);
        if (max <= 0) return 0;
        const seed = this._randomSpacingSeed(style);
        const key = (Number(wordIdx) + 1) * 19.91 + Number(segStart) * 43.17 + Number(wordStart) * 7.31 + seed * 101.3;
        return this._seededRand(key) * max;
    }

    _computeRandomLineSpacing(style, lineIdx, segStart = 0) {
        const max = Math.max(0, Number(style && style.random_line_spacing) || 0);
        if (max <= 0) return 0;
        const seed = this._randomSpacingSeed(style);
        const key = (Number(lineIdx) + 1) * 29.37 + Number(segStart) * 11.79 + seed * 53.11;
        return this._seededRand(key) * max;
    }

    _computeWordRandomFinalScale(wordIdx, segStart, wordStart, minScale = 0.7, maxScale = 1.34) {
        const key = (Number(wordIdx) + 1.0) * 12.9898 + Number(segStart) * 78.233 + Number(wordStart) * 37.719;
        const rand = this._seededRand(key);
        const minS = Number(minScale) || 0.7;
        const maxS = Math.max(minS, Number(maxScale) || 1.34);
        return minS + (maxS - minS) * rand;
    }

    _buildWordPopGroups(totalWords, segStart, segEnd, wordsInfo = []) {
        const count = Math.max(0, parseInt(totalWords, 10) || 0);
        const starts = new Array(count);
        const ends = new Array(count);
        if (count <= 0) return { starts, ends };

        const segDur = Math.max(0.001, segEnd - segStart);
        const hasWordTimes = Array.isArray(wordsInfo) && wordsInfo.length >= count;

        let i = 0;
        while (i < count) {
            const seed = (i + 1) * 17.17 + segStart * 31.13 + segEnd * 7.19;
            const r = this._seededRand(seed);
            let groupSize = 1;
            if (r > 0.82) groupSize = 3;
            else if (r > 0.48) groupSize = 2;
            const startIdx = i;
            const endIdx = Math.min(count - 1, i + groupSize - 1);

            let gStart = segStart + segDur * (startIdx / count);
            let gEnd = segStart + segDur * ((endIdx + 1) / count);
            if (hasWordTimes) {
                const ws = wordsInfo[startIdx];
                const we = wordsInfo[endIdx];
                const tStart = ws && Number.isFinite(ws.start) ? ws.start : gStart;
                const tEnd = we && Number.isFinite(we.end) ? we.end : gEnd;
                gStart = tStart;
                gEnd = Math.max(gStart + 0.04, tEnd);
            }

            for (let j = startIdx; j <= endIdx; j++) {
                starts[j] = gStart;
                ends[j] = gEnd;
            }
            i = endIdx + 1;
        }
        return { starts, ends };
    }

    /**
     * Build word-level { start, end, startDist, endDist } anchors along each line
     * for `speech_feather_wipe`, keeping lines stationary while syncing feather
     * wipe progress with spoken word timestamps and inter-word pauses.
     */
    _buildSpeechWipeWordAnchors(ctx, visibleLines, lineScales, sweepLineWidths, resolvedWordTimings, opts = {}) {
        if (!ctx || !Array.isArray(visibleLines) || visibleLines.length === 0) return null;
        if (!Array.isArray(resolvedWordTimings) || resolvedWordTimings.length === 0) return null;

        const letterSpacing = Number(opts.letterSpacing) || 0;
        const wordSpacing = Number(opts.wordSpacing) || 0;
        const segStart = Number(opts.segStart) || 0;
        const segEnd = Number(opts.segEnd) || segStart;
        const segDur = Math.max(0.001, segEnd - segStart);
        const totalWordCount = Math.max(1, Number(opts.totalWordCount) || resolvedWordTimings.length);
        const style = opts.style || {};
        const baseSpaceW = (Number(ctx.measureText(' ').width) || 0) + wordSpacing;

        let spaceTokenCount = 0;
        let nonSpaceCharCount = 0;
        for (let li = 0; li < visibleLines.length; li++) {
            const line = visibleLines[li];
            if (!line || !line.trim()) continue;
            const tokens = line.split(/\s+/).filter(Boolean);
            spaceTokenCount += tokens.length;
            for (let ti = 0; ti < tokens.length; ti++) {
                nonSpaceCharCount += Array.from(tokens[ti]).length;
            }
        }
        const useCharGranularity = (
            spaceTokenCount > 0
            && spaceTokenCount < resolvedWordTimings.length
            && nonSpaceCharCount === resolvedWordTimings.length
        );
        if (!useCharGranularity && spaceTokenCount !== resolvedWordTimings.length) {
            return null;
        }

        const anchors = [];
        let lineAccum = 0;
        let timingCursor = 0;
        let lineWordIdx = 0;

        for (let li = 0; li < visibleLines.length; li++) {
            const line = visibleLines[li];
            const lineScale = (lineScales && Number.isFinite(lineScales[li])) ? lineScales[li] : 1.0;
            const sweepW = (sweepLineWidths && Number.isFinite(sweepLineWidths[li])) ? sweepLineWidths[li] : 0;
            if (!line || !line.trim()) {
                lineAccum += sweepW;
                continue;
            }

            const lineWords = line.split(/\s+/).filter(Boolean);
            const lineMaxDist = sweepW > 0 ? (lineAccum + sweepW) : Infinity;
            let localOffset = 0;

            for (let wi = 0; wi < lineWords.length; wi++) {
                const wordStr = lineWords[wi];
                const randSpaceW = this._computeRandomWordSpacing(style, lineWordIdx++, segStart, segStart);
                const scaledGapW = (baseSpaceW + randSpaceW) * lineScale;

                if (useCharGranularity) {
                    const chars = getRenderableCharUnits(wordStr);
                    for (let ci = 0; ci < chars.length; ci++) {
                        const idx = timingCursor++;
                        const wt = resolvedWordTimings[idx] || {
                            start: segStart + segDur * (idx / totalWordCount),
                            end: segStart + segDur * ((idx + 1) / totalWordCount),
                        };
                        const scaledChW = this._measureTextWithSpacing(ctx, chars[ci], 0) * lineScale;
                        const startDist = lineAccum + localOffset;
                        const endDist = Math.min(lineMaxDist, startDist + scaledChW);
                        anchors.push({ start: wt.start, end: wt.end, startDist, endDist });
                        localOffset += scaledChW + (ci < chars.length - 1 ? letterSpacing * lineScale : 0);
                    }
                    localOffset += scaledGapW;
                } else {
                    const idx = timingCursor++;
                    const wt = resolvedWordTimings[idx] || {
                        start: segStart + segDur * (idx / totalWordCount),
                        end: segStart + segDur * ((idx + 1) / totalWordCount),
                    };
                    const scaledWordW = this._measureTextWithSpacing(ctx, wordStr, letterSpacing) * lineScale;
                    const startDist = lineAccum + localOffset;
                    const endDist = Math.min(lineMaxDist, startDist + scaledWordW);
                    anchors.push({ start: wt.start, end: wt.end, startDist, endDist });
                    localOffset += scaledWordW + scaledGapW;
                }
            }

            lineAccum += sweepW;
        }

        return anchors.length > 0 ? anchors : null;
    }

    // ─── Wrap tokens by pixel width ───
    _wrapTokensByPixelWidth(words, maxWidth, joiner = ' ', letterSpacing = 0, wordSpacing = 0, maxWordsPerLine = 0) {
        const ctx = this.ctx;
        const lines = [];
        let currentLine = '';
        let currentLineW = 0;
        let currentLineWordCount = 0;
        const joinerW = ctx.measureText(joiner).width + wordSpacing;

        // A subtitle from Chinese ASR often arrives as one uninterrupted token.
        // It must still obey the selected layout width; otherwise it extends
        // beyond the video instead of becoming multiple subtitle lines.
        const appendOversizeToken = (token) => {
            for (const char of Array.from(token)) {
                const charW = this._measureTextWithSpacing(ctx, char, letterSpacing);
                if (currentLine && currentLineW + charW > maxWidth) {
                    lines.push(currentLine);
                    currentLine = char;
                    currentLineW = charW;
                    currentLineWordCount = 1;
                } else {
                    currentLine += char;
                    currentLineW += charW;
                    if (currentLineWordCount === 0) currentLineWordCount = 1;
                }
            }
        };

        for (const word of words) {
            const wordW = this._measureTextWithSpacing(ctx, word, letterSpacing);
            // Keep normal words intact where possible. Only split a token that
            // cannot fit on an otherwise empty line (notably CJK text without
            // spaces), so very long subtitles wrap automatically without
            // reducing their font size.
            if (wordW > maxWidth) {
                if (currentLine) {
                    lines.push(currentLine);
                    currentLine = '';
                    currentLineW = 0;
                    currentLineWordCount = 0;
                }
                appendOversizeToken(word);
                continue;
            }
            const testW = currentLine ? currentLineW + joinerW + wordW : wordW;
            const exceedsWordLimit = maxWordsPerLine > 0 && currentLineWordCount >= maxWordsPerLine;
            if ((testW > maxWidth || exceedsWordLimit) && currentLine) {
                lines.push(currentLine);
                currentLine = word;
                currentLineW = wordW;
                currentLineWordCount = 1;
            } else {
                currentLine = currentLine ? currentLine + joiner + word : word;
                currentLineW = testW;
                currentLineWordCount++;
            }
        }
        if (currentLine) lines.push(currentLine);
        return lines;
    }

    // ─── Round rect ───
    _roundRect(ctx, x, y, w, h, r) {
        r = Math.min(r, w / 2, h / 2);
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.lineTo(x + w - r, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + r);
        ctx.lineTo(x + w, y + h - r);
        ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
        ctx.lineTo(x + r, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - r);
        ctx.lineTo(x, y + r);
        ctx.quadraticCurveTo(x, y, x + r, y);
        ctx.closePath();
    }

    // ─── Parse color ───
    _parseColor(colorStr) {
        if (!colorStr) return [0, 0, 0];
        if (colorStr.startsWith('#')) {
            const hex = colorStr.slice(1);
            if (hex.length === 3) {
                return [parseInt(hex[0] + hex[0], 16), parseInt(hex[1] + hex[1], 16), parseInt(hex[2] + hex[2], 16)];
            }
            return [parseInt(hex.substr(0, 2), 16), parseInt(hex.substr(2, 2), 16), parseInt(hex.substr(4, 2), 16)];
        }
        return [0, 0, 0];
    }

    clear() {
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }

    renderFrameWithSubtitle(videoEl, style, segment) {
        const ctx = this.ctx;
        const w = this.canvas.width;
        const h = this.canvas.height;
        ctx.drawImage(videoEl, 0, 0, w, h);
        const hasKineticBackdrop = style && style.anim_in_type === 'kinetic_glow_stack';
        if (hasKineticBackdrop) {
            this.renderKineticGlowBackdrop(style, w, h);
        }
        this.renderSubtitle(style, segment, videoEl.currentTime, w, h, false, hasKineticBackdrop);
    }

    // ═══════════════════════════════════════════════
    // 富文本渲染循环 (Phase 4)
    // ═══════════════════════════════════════════════

    _renderRichTextSubtitle(style, segment, currentTime, videoW, videoH) {
        if (!segment) return;
        const ctx = this.ctx;
        const s = {
            ...(style || {}),
            ...(segment.style_override || segment.subtitle_style || {})
        };
        const rawText = segment.edited_text || segment.text || '';
        const text = this._applyTextTransform(rawText, s);
        const textDirection = (typeof ReelsTextDirection !== 'undefined')
            ? ReelsTextDirection.resolve(s.text_direction, text)
            : 'ltr';
        ctx.direction = textDirection;
        ctx.textAlign = 'left';
        // 关键修复：测量与绘制必须统一使用 alphabetic 基线。
        // 若沿用外部遗留的 textBaseline = 'top'，measureText().actualBoundingBoxAscent 会变成负数，
        // 导致折行后的第 2 行（如关键词着色行）maxAscent 为负值，在绘制时与第 1 行基线严重叠压！
        ctx.textBaseline = 'alphabetic';
        
        // 1. 基础配置提取
        const fontFamily = s.font_family || 'Arial';
        const fallbackFamily = (typeof _resolveGenericFallback === 'function') ? _resolveGenericFallback(fontFamily) : 'sans-serif';
        const fw = (typeof _resolveFontWeight === 'function') ? _resolveFontWeight(s.font_weight, s.bold !== false ? 700 : 400, s.bold) : 700;
        
        const { textColor: richBaseTextColor, highColor: richHighColor, highlightEnabled: richHighlightEnabled } =
            this._resolveTextAndHighlightColors(s, { defaultText: s.color || '#FFFFFF', defaultHigh: '#FFD700' });
        const baseStyleConfig = {
            fontsize: s.fontsize || 70,
            color: (s.color && !s.text_gradient_enabled) ? s.color : richBaseTextColor,
            bold: (fw >= 600),
            font_weight: fw,
            italic: !!s.italic
        };
        const letterSpacing = (textDirection === 'rtl' || requiresComplexScriptShaping(text)) ? 0 : (s.letter_spacing || 0);
        const wordSpacing = s.word_spacing || 0;
        const randomLineSpacingMax = Math.max(0, Number(s.random_line_spacing || 0));

        // 高级文本框/布局
        const advEnabled = !!s.advanced_textbox_enabled;
        const advAlign = (s.advanced_textbox_align || s.adv_text_align || 'center').toLowerCase();
        const advX = parseFloat(s.advanced_textbox_x) || 0;
        const advY = parseFloat(s.advanced_textbox_y) || 0;
        const advW = Math.max(80, parseFloat(s.advanced_textbox_w) || videoW * 0.8);
        const advH = Math.max(40, parseFloat(s.advanced_textbox_h) || 200);
        const autoWrap = s.auto_wrap !== false;

        let maxWidth;
        if (advEnabled) {
            maxWidth = Math.max(1, advW);
        } else {
            const wrapPercent = Math.max(20, Math.min(120, s.wrap_width_percent || 90));
            maxWidth = Math.max(200, Math.floor(videoW * (wrapPercent / 100)));
        }

        // 2. 将纯文本切割为样式片段
        const rawChunks = ReelsRichText.splitByRanges(text, segment.styled_ranges, baseStyleConfig);
        
        // 词级细化：为了支持换行，我们将每个 rawChunk 中的文字按空格拆成细粒度的 token (兼顾样式)
        const tokens = [];
        for (const chunk of rawChunks) {
            const regex = /([^ \n]+|[ \n])/g;
            let match;
            while ((match = regex.exec(chunk.text)) !== null) {
                // 如果是换行，我们专门标记
                tokens.push({ text: match[0], style: chunk.style, isNewline: match[0] === '\n' });
            }
        }

        // 辅助：获取段落的完整 ctx.font
        const _getFontStr = (st) => {
            const b = _resolveFontWeight(st.font_weight, st.bold ? 700 : 400, st.bold);
            const sz = st.fontsize || baseStyleConfig.fontsize;
            return `${st.italic ? 'italic ' : ''}${b} ${sz}px "${fontFamily}", ${fallbackFamily}`;
        };

        // 将同一单词内跨样式边界的连续非空 token（如黄色的 "Jesús" + 白色的 "."）合并为原子词组进行折行判断，
        // 防止标点或词尾被单独折到下一行，同时保证每个自然词只增加一次词索引。
        const units = [];
        let pendingWordTokens = [];
        const flushPendingWord = () => {
            if (pendingWordTokens.length > 0) {
                units.push({ type: 'word', tokens: pendingWordTokens });
                pendingWordTokens = [];
            }
        };
        for (const tok of tokens) {
            if (tok.isNewline) {
                flushPendingWord();
                units.push({ type: 'newline', tokens: [tok] });
            } else if (tok.text === ' ') {
                flushPendingWord();
                units.push({ type: 'space', tokens: [tok] });
            } else {
                pendingWordTokens.push(tok);
            }
        }
        flushPendingWord();

        // 3. 换行计算 & 尺寸测量
        const maxWordsPerLine = Math.max(0, parseInt(s.max_words_per_line, 10) || 0);
        const lines = []; // 当前由 { tokens, metrics } 组成
        let currentLine = { tokens: [], w: 0, maxAscent: 0, maxDescent: 0, maxFs: 0, wordCount: 0 };
        let measureWordIdx = 0;
        
        for (const unit of units) {
            if (unit.type === 'newline') {
                lines.push(currentLine);
                currentLine = { tokens: [], w: 0, maxAscent: 0, maxDescent: 0, maxFs: 0, wordCount: 0 };
                continue;
            }

            if (unit.type === 'space') {
                const tok = unit.tokens[0];
                ctx.font = _getFontStr(tok.style);
                const tokFs = tok.style.fontsize || baseStyleConfig.fontsize;
                const mw = ctx.measureText(' ').width + wordSpacing + this._computeRandomWordSpacing(s, Math.max(0, measureWordIdx - 1), segment.start || 0, segment.start || 0);
                currentLine.tokens.push(tok);
                currentLine.w += mw;
                currentLine.maxAscent = Math.max(currentLine.maxAscent, tokFs * 0.82);
                currentLine.maxDescent = Math.max(currentLine.maxDescent, tokFs * 0.22);
                currentLine.maxFs = Math.max(currentLine.maxFs, tokFs);
                continue;
            }

            // unit.type === 'word'
            let unitW = 0;
            let unitAsc = 0;
            let unitDesc = 0;
            let unitFs = 0;
            for (const tok of unit.tokens) {
                ctx.font = _getFontStr(tok.style);
                const tokFs = tok.style.fontsize || baseStyleConfig.fontsize;
                const mw = this._measureTextWithSpacing(ctx, tok.text, letterSpacing);
                let asc = tokFs * 0.85;
                let desc = tokFs * 0.25;
                const metrics = ctx.measureText(tok.text);
                if (Number.isFinite(metrics.actualBoundingBoxAscent) && metrics.actualBoundingBoxAscent > 0) {
                    asc = Math.max(tokFs * 0.82, metrics.actualBoundingBoxAscent);
                }
                if (Number.isFinite(metrics.actualBoundingBoxDescent) && metrics.actualBoundingBoxDescent >= 0) {
                    desc = Math.max(tokFs * 0.22, metrics.actualBoundingBoxDescent);
                }
                tok._wordContinuation = (tok !== unit.tokens[0]);
                const boundaryGap = (tok._wordContinuation && letterSpacing) ? letterSpacing : 0;
                unitW += mw + boundaryGap;
                unitAsc = Math.max(unitAsc, asc);
                unitDesc = Math.max(unitDesc, desc);
                unitFs = Math.max(unitFs, tokFs);
            }

            const exceedsWidth = autoWrap && (currentLine.w + unitW > maxWidth);
            const exceedsWordLimit = maxWordsPerLine > 0 && currentLine.wordCount >= maxWordsPerLine;
            if ((exceedsWidth || exceedsWordLimit) && currentLine.tokens.length > 0) {
                // 折行前，剔除行尾空格
                while (currentLine.tokens.length > 0 && currentLine.tokens[currentLine.tokens.length - 1].text === ' ') {
                    const popSpace = currentLine.tokens.pop();
                    ctx.font = _getFontStr(popSpace.style);
                    currentLine.w = Math.max(0, currentLine.w - (ctx.measureText(' ').width + wordSpacing));
                }

                lines.push(currentLine);
                currentLine = {
                    tokens: [...unit.tokens],
                    w: unitW,
                    maxAscent: unitAsc,
                    maxDescent: unitDesc,
                    maxFs: unitFs,
                    wordCount: 1,
                };
                measureWordIdx++;
            } else {
                currentLine.tokens.push(...unit.tokens);
                currentLine.w += unitW;
                currentLine.maxAscent = Math.max(currentLine.maxAscent, unitAsc);
                currentLine.maxDescent = Math.max(currentLine.maxDescent, unitDesc);
                currentLine.maxFs = Math.max(currentLine.maxFs, unitFs);
                currentLine.wordCount++;
                measureWordIdx++;
            }
        }
        if (currentLine.tokens.length > 0 || tokens.length === 0) {
            lines.push(currentLine);
        }
        if (lines.length === 0) return;

        // 4. 定位与边距计算
        const maxLineW = Math.max(0, ...lines.map(l => l.w || 0));
        const lineSpacing = s.line_spacing || 0;
        const richLineSpacings = lines.map((_, i) => i < lines.length - 1 ? lineSpacing + this._computeRandomLineSpacing(s, i, segment.start || 0) : 0);
        let totalH = 0;
        lines.forEach((l, i) => {
            // 确保每行都有稳定的排版基线与不低于 1.2 倍字号的行高，彻底杜绝多行上下叠压
            const fs = l.maxFs || baseStyleConfig.fontsize;
            l.maxFs = fs;
            l.maxAscent = (Number.isFinite(l.maxAscent) && l.maxAscent > 0) ? Math.max(fs * 0.82, l.maxAscent) : (fs * 0.85);
            l.maxDescent = (Number.isFinite(l.maxDescent) && l.maxDescent >= 0) ? Math.max(fs * 0.22, l.maxDescent) : (fs * 0.25);
            l.lineH = Math.max(fs * 1.2, l.maxAscent + l.maxDescent);
            totalH += l.lineH;
            if (i < lines.length - 1) totalH += richLineSpacings[i];
        });
        if (totalH < 0) totalH = 0;

        let cx, cy;
        if (advEnabled) {
            cx = advX + advW / 2;
            cy = advY + advH / 2;
        } else {
            cx = typeof s.pos_x === 'number' && s.pos_x <= 1 ? s.pos_x * videoW : (s.pos_x || videoW / 2);
            cy = typeof s.pos_y === 'number' && s.pos_y <= 1 ? s.pos_y * videoH : (s.pos_y || videoH * 0.85);
        }

        const parsePadding = (val, fallback) => {
            if (val === undefined || val === null || val === '') return fallback;
            const parsed = parseFloat(val);
            return Number.isFinite(parsed) ? parsed : fallback;
        };

        const padLeft = parsePadding(s.box_padding_left, parsePadding(s.box_padding_x, 12));
        const padRight = parsePadding(s.box_padding_right, parsePadding(s.box_padding_x, 12));
        const padTop = parsePadding(s.box_padding_top, parsePadding(s.box_padding_y, 8));
        const padBottom = parsePadding(s.box_padding_bottom, parsePadding(s.box_padding_y, 8));

        const configuredRichBorderWidth = Number(s.border_width);
        const borderW = Number.isFinite(configuredRichBorderWidth)
            ? Math.max(0, configuredRichBorderWidth)
            : (s.use_stroke === false ? 0 : 3);
        const effectivePadLeft = padLeft + borderW;
        const effectivePadRight = padRight + borderW;
        const effectivePadTop = padTop + borderW;
        const effectivePadBottom = padBottom + borderW;

        ctx.save();
        const rotation = s.rotation || 0;
        if (rotation !== 0) {
            ctx.translate(cx, cy);
            ctx.rotate(rotation * Math.PI / 180);
            ctx.translate(-cx, -cy);
        }

        // 5. 绘制基础背景框
        const isRichBoxWipe = Boolean(s.box_wipe_enabled || s.anim_in_type === 'box_wipe');
        let richBoxWipeCursorX = null;
        let richBoxWipeCursorY = null;
        const richBoxWipeCursorSize = baseStyleConfig.fontsize;
        const richBoxOpacity = (s.use_box || isRichBoxWipe)
            ? (s.box_opacity ?? s.opacity_bg ?? 150)
            : 0;
        if (richBoxOpacity > 0) {
            ctx.save();
            ctx.globalAlpha = Math.min(1, richBoxOpacity / 255);
            ctx.fillStyle = s.bg_color || s.color_bg || '#000000';
            const r = s.box_radius || 0;
            const richAdaptive = Boolean((s.box_adaptive_width || isRichBoxWipe) && !advEnabled);

            if (richAdaptive) {
                const richAnim = (typeof ReelsAnimEngine !== 'undefined' ? ReelsAnimEngine : (typeof window !== 'undefined' ? window.ReelsAnimEngine : null));
                const richSlabs = [];
                const richBaseWidths = [];
                let lineYCursor = cy - totalH / 2;
                const alignSetting = String(
                    s.text_align || (advEnabled ? (s.advanced_textbox_align || s.adv_text_align) : '') || 'center'
                ).toLowerCase();
                for (let li = 0; li < lines.length; li++) {
                    const ln = lines[li];
                    const lw = Math.max(0, ln.w || 0);
                    let lx = cx - lw / 2;
                    if (alignSetting === 'left') lx = cx - maxLineW / 2;
                    else if (alignSetting === 'right') lx = cx + maxLineW / 2 - lw;
                    const bw = lw + effectivePadLeft + effectivePadRight;
                    const bh = (ln.lineH || baseStyleConfig.fontsize) + effectivePadTop + effectivePadBottom;
                    richBaseWidths.push(bw);
                    richSlabs.push({
                        left: lx - effectivePadLeft,
                        right: lx - effectivePadLeft + bw,
                        top: lineYCursor - effectivePadTop,
                        bottom: lineYCursor - effectivePadTop + bh,
                    });
                    lineYCursor += (ln.lineH || 0) + (richLineSpacings[li] || 0);
                }
                if (isRichBoxWipe && richSlabs.length > 1) {
                    const minGap = Math.max(4, Math.round((baseStyleConfig.fontsize || 48) * 0.10));
                    for (let li = 0; li < richSlabs.length - 1; li++) {
                        const cur = richSlabs[li];
                        const nxt = richSlabs[li + 1];
                        if (nxt.top - cur.bottom < minGap) {
                            const mid = (cur.bottom + nxt.top) / 2;
                            cur.bottom = mid - minGap / 2;
                            nxt.top = mid + minGap / 2;
                        }
                    }
                }
                const wipedRichWidths = (isRichBoxWipe && richAnim && typeof richAnim.computeBoxWipeLineWidths === 'function')
                    ? richAnim.computeBoxWipeLineWidths(currentTime, segment.start || 0, segment.end || 0, richBaseWidths)
                    : null;
                for (let li = 0; li < richSlabs.length; li++) {
                    const sl = richSlabs[li];
                    let slW = Math.max(1, sl.right - sl.left);
                    let slX = sl.left;
                    if (wipedRichWidths) {
                        slW = wipedRichWidths[li] || 0;
                        if (slW <= 0.5) continue;
                        if (textDirection === 'rtl') slX = sl.right - slW;
                        richBoxWipeCursorX = textDirection === 'rtl' ? slX : (slX + slW);
                        richBoxWipeCursorY = (sl.top + (sl.bottom - sl.top) * 0.5) - baseStyleConfig.fontsize * 0.42;
                    }
                    const slH = Math.max(1, sl.bottom - sl.top);
                    if (r > 0) {
                        this._roundRect(ctx, slX, sl.top, slW, slH, Math.min(r, slW / 2, slH / 2));
                        ctx.fill();
                    } else {
                        ctx.fillRect(slX, sl.top, slW, slH);
                    }
                }
            } else {
                let bX, bY, bW, bH;
                if (advEnabled) {
                    bX = advX; bY = advY; bW = advW; bH = advH;
                } else {
                    bX = cx - maxLineW / 2 - effectivePadLeft;
                    bY = cy - totalH / 2 - effectivePadTop;
                    bW = maxLineW + effectivePadLeft + effectivePadRight;
                    bH = totalH + effectivePadTop + effectivePadBottom;
                }
                if (isRichBoxWipe && typeof ReelsAnimEngine !== 'undefined' && typeof ReelsAnimEngine.computeBoxWipeLineWidths === 'function') {
                    const [w] = ReelsAnimEngine.computeBoxWipeLineWidths(currentTime, segment.start || 0, segment.end || 0, [bW]);
                    bW = w || 0;
                    if (bW > 0.5) {
                        richBoxWipeCursorX = textDirection === 'rtl' ? bX : (bX + bW);
                        richBoxWipeCursorY = (bY + bH * 0.5) - baseStyleConfig.fontsize * 0.42;
                    }
                }
                if (bW > 0.5) {
                    if (r > 0) {
                        this._roundRect(ctx, bX, bY, bW, bH, Math.min(r, bW / 2, bH / 2));
                        ctx.fill();
                    } else {
                        ctx.fillRect(bX, bY, bW, bH);
                    }
                }
            }
            ctx.restore();
        }

        // 6. 全局属性（透明度、描边、阴影）
        const textAlpha = Math.min(1, Math.max(0, s.opacity !== undefined ? s.opacity / 255 : 1));
        const useStroke = s.use_stroke !== false;
        const outlineColor = s.color_outline || '#3E2723';
        const outlineAlpha = s.opacity_outline !== undefined ? s.opacity_outline / 255 : 1;
        // borderW already declared above (line ~1521)
        
        const shadowBlur = s.shadow_blur || 0;
        const shadowOffX = s.shadow_off_x || 0;
        const shadowOffY = s.shadow_off_y || 0;
        const shadowColor = s.shadow_color || '#000000';
        const shadowAlpha = s.shadow_opacity !== undefined ? s.shadow_opacity / 255 : 0;

        ctx.globalAlpha = ctx.globalAlpha * textAlpha;

        // 7. 处理多行逐行绘制
        let startY;
        if (advEnabled) {
            const valign = (s.advanced_textbox_valign || 'center').toLowerCase();
            if (valign === 'top') startY = advY;
            else if (valign === 'bottom') startY = advY + advH - totalH;
            else startY = cy - totalH / 2;
        } else {
            startY = cy - totalH / 2;
        }

        let currY = startY;
        let renderWordIdx = 0;
        let renderLineIdx = 0;
        const totalRichWords = lines.reduce(
            (sum, ln) => sum + ln.tokens.filter(t => t.text !== ' ' && !t._wordContinuation).length,
            0
        );
        const { timings: richTimings, activeSpokenIdx: richActiveIdx } =
            this._resolveWordTimingsAndActiveIndex(s, segment, currentTime, totalRichWords);
        const richRawAlign = String(
            s.text_align || (advEnabled ? (s.advanced_textbox_align || s.adv_text_align) : '') || 'center'
        ).toLowerCase();
        for (const line of lines) {
            // align
            let lineAlign = richRawAlign;
            if (lineAlign === 'smart_left_center') {
                const lnText = line.tokens.map(t => t.text).join('').trim();
                const lnWords = lnText.split(/\s+/).filter(Boolean);
                const hasExclaim = /[!?\uFF01\uFF1F]["'”’)]*$/.test(lnText);
                if (lines.length === 1) {
                    lineAlign = ((lnWords.length <= 3 && lnText.length <= 16) || (hasExclaim && lnWords.length <= 4)) ? 'center' : 'left';
                } else {
                    const ratio = maxLineW > 1 ? (line.w / maxLineW) : 1;
                    lineAlign = ((ratio < 0.68 && lnWords.length <= 3) || (hasExclaim && ratio < 0.76)) ? 'center' : 'left';
                }
            }
            let renderX = 0;
            if (lineAlign === 'left') renderX = advEnabled ? advX : (cx - maxLineW / 2);
            else if (lineAlign === 'right') renderX = advEnabled ? (advX + advW - line.w) : (cx + maxLineW / 2 - line.w);
            else renderX = cx - line.w / 2;
            if (textDirection === 'rtl') renderX += line.w;

            // 保持 baseline 统一，以这一行最大 ascent 为基线起点
            const baselineY = currY + line.maxAscent;

            if (s.dynamic_box && richActiveIdx >= 0) {
                let scanX = renderX;
                let scanWordIdx = renderWordIdx;
                let curWordIdx = -1;
                let boxMinX = Infinity;
                let boxMaxX = -Infinity;
                for (const tok of line.tokens) {
                    if (tok.text === ' ') {
                        ctx.font = _getFontStr(tok.style);
                        const spaceAdv = ctx.measureText(' ').width + wordSpacing + this._computeRandomWordSpacing(s, Math.max(0, scanWordIdx - 1), segment.start || 0, segment.start || 0);
                        scanX += textDirection === 'rtl' ? -spaceAdv : spaceAdv;
                        continue;
                    }
                    if (!tok._wordContinuation) {
                        curWordIdx = scanWordIdx++;
                    } else if (letterSpacing) {
                        scanX += textDirection === 'rtl' ? -letterSpacing : letterSpacing;
                    }
                    ctx.font = _getFontStr(tok.style);
                    const tokW = this._measureTextWithSpacing(ctx, tok.text, letterSpacing);
                    const tokLeft = textDirection === 'rtl' ? scanX - tokW : scanX;
                    if (curWordIdx === richActiveIdx) {
                        boxMinX = Math.min(boxMinX, tokLeft);
                        boxMaxX = Math.max(boxMaxX, tokLeft + tokW);
                    }
                    scanX += textDirection === 'rtl' ? -tokW : tokW;
                }
                if (boxMaxX > boxMinX) {
                    const wt = richTimings[richActiveIdx];
                    this._drawDynamicHighlightBox(ctx, s, {
                        x: boxMinX,
                        y: currY,
                        w: boxMaxX - boxMinX,
                        h: line.lineH,
                    }, {
                        baseAlpha: textAlpha,
                        currentTime,
                        wordStart: wt?.start,
                        wordEnd: wt?.end,
                    });
                }
            }

            for (const tok of line.tokens) {
                if (tok.text === ' ') {
                    ctx.font = _getFontStr(tok.style);
                    const spaceAdvance = ctx.measureText(' ').width + wordSpacing + this._computeRandomWordSpacing(s, Math.max(0, renderWordIdx - 1), segment.start || 0, segment.start || 0);
                    renderX += textDirection === 'rtl' ? -spaceAdvance : spaceAdvance;
                    continue;
                }

                if (tok._wordContinuation && letterSpacing) {
                    renderX += textDirection === 'rtl' ? -letterSpacing : letterSpacing;
                }
                ctx.font = _getFontStr(tok.style);
                const tokenWidth = this._measureTextWithSpacing(ctx, tok.text, letterSpacing);
                const tokenX = textDirection === 'rtl' ? renderX - tokenWidth : renderX;
                
                // --- 背景高亮（独立的单个文本块高亮处理，如果有设定的独立背景色） ---
                if (tok.style.bg_color) {
                    ctx.save();
                    ctx.fillStyle = tok.style.bg_color;
                    ctx.globalAlpha = textAlpha * (tok.style.bg_opacity !== undefined ? tok.style.bg_opacity : 0.8);
                    const bw = tokenWidth;
                    const fs = tok.style.fontsize || baseStyleConfig.fontsize;
                    ctx.fillRect(tokenX - 2, baselineY - fs * 0.8 - 2, bw + 4, fs + 4);
                    ctx.restore();
                }

                // --- 绘制阴影 ---
                if (shadowAlpha > 0 && (shadowBlur > 0 || shadowOffX !== 0 || shadowOffY !== 0)) {
                    ctx.save();
                    ctx.globalAlpha = textAlpha * shadowAlpha;
                    ctx.fillStyle = shadowColor;
                    if (shadowBlur > 0) {
                        ctx.shadowColor = shadowColor;
                        ctx.shadowBlur = shadowBlur;
                        ctx.shadowOffsetX = shadowOffX;
                        ctx.shadowOffsetY = shadowOffY;
                    }
                    ctx.textBaseline = 'alphabetic';
                    if (letterSpacing > 0) {
                        this._fillTextSpaced(ctx, tok.text, tokenX + (shadowBlur > 0 ? 0 : shadowOffX), baselineY + (shadowBlur > 0 ? 0 : shadowOffY), letterSpacing);
                    } else {
                        ctx.fillText(tok.text, tokenX + (shadowBlur > 0 ? 0 : shadowOffX), baselineY + (shadowBlur > 0 ? 0 : shadowOffY));
                    }
                    ctx.restore();
                }

                // --- 绘制描边 ---
                const tokStrokeC = tok.style.color_outline || outlineColor;
                const tokStrokeW = tok.style.border_width !== undefined ? tok.style.border_width : borderW;
                if (useStroke && tokStrokeW > 0) {
                    ctx.save();
                    ctx.globalAlpha = textAlpha * outlineAlpha;
                    ctx.strokeStyle = tokStrokeC;
                    ctx.lineWidth = tokStrokeW * 2;
                    ctx.lineJoin = 'round';
                    ctx.miterLimit = 2;
                    ctx.textBaseline = 'alphabetic';
                    
                    if (letterSpacing > 0) {
                        this._strokeTextSpaced(ctx, tok.text, tokenX, baselineY, letterSpacing);
                    } else {
                        ctx.strokeText(tok.text, tokenX, baselineY);
                    }
                    ctx.restore();
                }

                // --- 绘制实体文字 ---
                ctx.save();
                const isRichHighlight = richHighlightEnabled && !tok.style._hasCustomColor && richActiveIdx >= 0
                    && (s.highlight_cumulative ? renderWordIdx <= richActiveIdx : renderWordIdx === richActiveIdx);
                const tokFs = tok.style.fontsize || baseStyleConfig.fontsize;
                const tokFillSpec = isRichHighlight ? richHighColor : (tok.style.color || baseStyleConfig.color);
                ctx.fillStyle = this._resolveWordFillStyle(
                    ctx, tokFillSpec, tokenX, baselineY - tokFs * 0.85, tok.text, letterSpacing, s,
                    { x: tokenX, y: baselineY - tokFs * 0.85, w: Math.max(1, tokenWidth), h: Math.max(1, tokFs * 0.95) }
                );
                ctx.textBaseline = 'alphabetic';
                if (letterSpacing > 0) {
                    this._fillTextSpaced(ctx, tok.text, tokenX, baselineY, letterSpacing);
                } else {
                    ctx.fillText(tok.text, tokenX, baselineY);
                }
                
                renderX += textDirection === 'rtl' ? -tokenWidth : tokenWidth;
                if (!tok._wordContinuation) renderWordIdx++;
                ctx.restore();
            }

            currY += line.lineH + (randomLineSpacingMax > 0 ? (richLineSpacings[renderLineIdx] || 0) : lineSpacing);
            renderLineIdx++;
        }

        if (isRichBoxWipe && s.subtitle_cursor_enabled && !style?._ambient_text_final_pass && richBoxWipeCursorX !== null && richBoxWipeCursorY !== null) {
            const tipKind = s.fullpage_typewriter_cursor_kind || 'maple_leaf';
            const scale = Math.max(0.2, Math.min(4, Number(s.fullpage_typewriter_cursor_scale) || 1));
            const offX = Number(s.fullpage_typewriter_cursor_offset_x) || 0;
            const offY = Number(s.fullpage_typewriter_cursor_offset_y) || 0;
            const angle = Number(s.fullpage_typewriter_cursor_angle) || 0;
            if (isImageOrVectorWritingTip(tipKind)) {
                const drawTip = tipKind === 'image'
                    ? (c, k, x, y, sz, ang, t) => this._drawWritingCursorImage(c, s, x, y, sz, ang, t)
                    : drawSpeechWritingTip;
                drawTip(ctx, tipKind, richBoxWipeCursorX + offX, richBoxWipeCursorY + richBoxWipeCursorSize * 0.9 + offY, richBoxWipeCursorSize * scale, angle, currentTime);
            } else {
                ctx.save();
                ctx.fillStyle = s.fullpage_typewriter_cursor_color || '#FFD700';
                ctx.font = `700 ${Math.round(richBoxWipeCursorSize)}px "${baseStyleConfig.fontFamily || 'Arial'}", sans-serif`;
                ctx.fillText(s.fullpage_typewriter_cursor_char || '|', richBoxWipeCursorX + offX, richBoxWipeCursorY + offY);
                ctx.restore();
            }
        }

        ctx.restore();
    }

    _drawSplitWritingCursor(style,parts,time,width,height,bodyStyle) {
        const title=this._writingPartPositions.title,body=this._writingPartPositions.body;
        const titleEnabled=style.fullpage_typewriter_title_cursor!==false;
        const bodyEnabled=style.fullpage_typewriter_body_cursor!==false;
        const hasBody=parts.body.some(seg=>String(seg.edited_text??seg.text??'').trim());
        const bodyStart=hasBody?Math.min(...parts.body.map(seg=>Number(seg.start)||0)):Infinity;
        let position=titleEnabled?title:null;
        if(hasBody&&time>=parts.titleEnd&&bodyEnabled) {
            let target=body;
            if(!target&&titleEnabled&&title) {
                // Measure the body start on a separate canvas without revealing future text.
                const canvas=this._writingCursorMeasureCanvas ||= document.createElement('canvas');
                if(canvas.width!==width)canvas.width=width;
                if(canvas.height!==height)canvas.height=height;
                const previousCtx=this.ctx,previousPosition=this._writingTipPosition;
                try {
                    this.ctx=canvas.getContext('2d');this.ctx.clearRect(0,0,width,height);
                    const firstWordStart=parts.body[0]?.words?.find(word=>String(word.word??word.text??'').trim())?.start;
                    this._renderFullpageTypewriter(bodyStyle,Math.max(bodyStart,Number(firstWordStart)||bodyStart)+.000001,width,height);
                    target=this._writingTipPosition;
                } finally {this.ctx=previousCtx;this._writingTipPosition=previousPosition;}
            }
            if(target) {
                const gap=bodyStart-parts.titleEnd;
                const duration=gap>.02?Math.min(.35,gap):.22;
                let progress=Math.max(0,Math.min(1,(time-parts.titleEnd)/duration));
                progress=progress*progress*(3-2*progress);
                position=titleEnabled&&title?{...target,
                    x:title.x+(target.x-title.x)*progress,
                    y:title.y+(target.y-title.y)*progress,
                    size:title.size+(target.size-title.size)*progress,
                    time,
                }:(time>=bodyStart?body:null);
            } else if(time>=bodyStart)position=null;
        } else if(hasBody&&time>=bodyStart&&!bodyEnabled) {
            position=null;
        }
        this._writingTipPosition=position;
        if(!position)return;
        const ctx=this.ctx,kind=style.fullpage_typewriter_cursor_kind||'char';
        if(isImageOrVectorWritingTip(kind)) {
            const scale=Math.max(.2,Math.min(4,Number(style.fullpage_typewriter_cursor_scale)||1));
            const x=position.x+(Number(style.fullpage_typewriter_cursor_offset_x)||0);
            const y=position.y+position.size*.9+(Number(style.fullpage_typewriter_cursor_offset_y)||0);
            const size=position.size*scale,angle=Number(style.fullpage_typewriter_cursor_angle)||0;
            if(kind==='image')this._drawWritingCursorImage(ctx,style,x,y,size,angle,time);
            else drawSpeechWritingTip(ctx,kind,x,y,size,angle,time);
        } else if(Math.floor(time*2)%2===0) {
            ctx.save();ctx.fillStyle=style.fullpage_typewriter_cursor_color||'#FFD700';
            ctx.font=position.font;ctx.fillText(style.fullpage_typewriter_cursor_char||'|',position.x,position.y);ctx.restore();
        }
    }

    _renderFullpageTypewriter(s, currentTime, videoW, videoH) {
        if (s.fullpage_typewriter_split && !s._writingPart) {
            const original = this._contextSegments;
            const parts = getSplitWritingParts(original || [], s, this._writingOriginalScript);
            const common = { ...s, _writingPart: true, fullpage_typewriter_first_line_scale: 1,
                fullpage_typewriter_first_line_color: '', fullpage_typewriter_first_line_bold: false, tw_unrevealed_opacity: 0, _writingDeferCursor: true };
            this._writingPartPositions = {};
            try {
                this._contextSegments = parts.title.map(seg => ({...seg, style_override: {}, subtitle_style: {}}));
                const titleStyle = { ...common,
                    font_family: s.fullpage_typewriter_title_font_follow !== false ? (s.font_family || 'Arial') : (s.fullpage_typewriter_title_font || s.font_family || 'Arial'),
                    use_stroke: s.fullpage_typewriter_title_stroke_independent ? (s.fullpage_typewriter_title_stroke_enabled !== false && Number(s.fullpage_typewriter_title_stroke_width ?? s.border_width ?? 3)>0) : s.use_stroke,
                    color_outline: s.fullpage_typewriter_title_stroke_independent ? (s.fullpage_typewriter_title_stroke_color || s.color_outline || '#3e2723') : s.color_outline,
                    border_width: s.fullpage_typewriter_title_stroke_independent ? (s.fullpage_typewriter_title_stroke_width ?? s.border_width ?? 3) : s.border_width,
                    opacity_outline: s.fullpage_typewriter_title_stroke_independent ? (s.fullpage_typewriter_title_stroke_opacity ?? s.opacity_outline ?? 255) : s.opacity_outline,
                    stroke_expand_enabled: s.fullpage_typewriter_title_stroke_independent ? false : s.stroke_expand_enabled,
                    use_box: s.fullpage_typewriter_title_box_enabled ?? s.use_box,
                    color_bg: s.fullpage_typewriter_title_box_color || s.color_bg || '#000000',
                    opacity_bg: s.fullpage_typewriter_title_box_opacity ?? s.opacity_bg ?? 180,
                    fontsize: Number(s.fullpage_typewriter_title_size) || 56,
                    font_weight: s.fullpage_typewriter_title_weight || '700',
                    color_text: s.fullpage_typewriter_title_color || '#FFD700',
                    advanced_textbox_enabled: false,
                    pos_x: (Number(s.fullpage_typewriter_title_x) || 50) / 100,
                    pos_y: (Number(s.fullpage_typewriter_title_y) || 20) / 100,
                    auto_wrap: true, wrap_width_percent: Math.min(90, Number(s.wrap_width_percent) || 85),
                    fullpage_typewriter_reveal_type: s.fullpage_typewriter_title_reveal || 'char',
                    fullpage_typewriter_cursor: s.fullpage_typewriter_title_cursor !== false,
                };
                this._renderFullpageTypewriter(titleStyle, currentTime, videoW, videoH);
                this._writingPartPositions.title = this._writingTipPosition;
                this._contextSegments = (s.fullpage_typewriter_body_reveal === 'sentence' || !s.fullpage_typewriter_body_reveal ? mergeWritingSentenceCues(parts.body) : parts.body).map(seg => ({...seg, style_override: {}, subtitle_style: {}}));
                const bodyStyle = { ...common,
                    use_stroke: s.fullpage_typewriter_body_stroke_independent ? (s.fullpage_typewriter_body_stroke_enabled !== false && Number(s.fullpage_typewriter_body_stroke_width ?? s.border_width ?? 3)>0) : s.use_stroke,
                    color_outline: s.fullpage_typewriter_body_stroke_independent ? (s.fullpage_typewriter_body_stroke_color || s.color_outline || '#3e2723') : s.color_outline,
                    border_width: s.fullpage_typewriter_body_stroke_independent ? (s.fullpage_typewriter_body_stroke_width ?? s.border_width ?? 3) : s.border_width,
                    opacity_outline: s.fullpage_typewriter_body_stroke_independent ? (s.fullpage_typewriter_body_stroke_opacity ?? s.opacity_outline ?? 255) : s.opacity_outline,
                    stroke_expand_enabled: s.fullpage_typewriter_body_stroke_independent ? false : s.stroke_expand_enabled,
                    use_box: s.fullpage_typewriter_body_box_enabled ?? s.use_box,
                    color_bg: s.fullpage_typewriter_body_box_color || s.color_bg || '#000000',
                    opacity_bg: s.fullpage_typewriter_body_box_opacity ?? s.opacity_bg ?? 180,
                    advanced_textbox_enabled: false,
                    pos_x: (Number(s.fullpage_typewriter_body_x) || 50) / 100,
                    pos_y: (Number(s.fullpage_typewriter_body_y) || 60) / 100,
                    fullpage_typewriter_reveal_type: s.fullpage_typewriter_body_reveal || 'sentence',
                    fullpage_typewriter_cursor: s.fullpage_typewriter_body_cursor !== false,
                };
                this._renderFullpageTypewriter(bodyStyle, currentTime, videoW, videoH);
                this._writingPartPositions.body = this._writingTipPosition;
                this._drawSplitWritingCursor(s, parts, currentTime, videoW, videoH, bodyStyle);
            } finally { this._contextSegments = original; }
            return;
        }
        this._writingTipPosition = null;
        if(s._writingPart && !(this._contextSegments||[]).some(seg=>Number(seg.start)<=currentTime))return;
        const ctx = this.ctx;
        const segments = this._contextSegments || [];
        if (segments.length === 0) return;
        const directionSample = segments.map(seg => seg.edited_text || seg.text || '').join('\n');
        const textDirection = (typeof ReelsTextDirection !== 'undefined')
            ? ReelsTextDirection.resolve(s.text_direction, directionSample)
            : 'ltr';
        ctx.direction = textDirection;
        ctx.textAlign = 'left';
        const firstSegStyle = segments[0] ? { ...(segments[0].style_override || segments[0].subtitle_style || {}) } : {};

        // 1. Gather all tokens with their target times
        const allTokens = [];
        for (let i = 0; i < segments.length; i++) {
            const seg = segments[i];
            const text = this._applyTextTransform(seg.edited_text || seg.text || '', s);
            if (!text.trim()) continue;

            const segStart = seg.start || 0;
            const segEnd = seg.end || 0;
            const segDur = Math.max(0.001, segEnd - segStart);

            const segTokens = [];
            if (s.fullpage_typewriter_reveal_type === 'sentence') {
                segTokens.push(...getSentenceWritingTokens(seg, text, s.fullpage_typewriter_speech_sync !== false).map(tok => ({
                    ...tok,
                    text: this._applyTextTransform(tok.text || '', s),
                })));
            } else if (s.fullpage_typewriter_reveal_type === 'char' && textDirection !== 'rtl') {
                segTokens.push(...getSpeechWritingTokens(seg, text, s.fullpage_typewriter_speech_sync !== false).map(tok => ({
                    ...tok,
                    text: this._applyTextTransform(tok.text || '', s),
                })));
            } else {
                // Word-by-word
                if (seg.words && seg.words.length > 0) {
                    for (let wi = 0; wi < seg.words.length; wi++) {
                        const w = seg.words[wi];
                        segTokens.push({
                            text: this._applyTextTransform(w.word || '', s),
                            start: w.start,
                            end: w.end
                        });
                        if (wi < seg.words.length - 1) {
                            const nextWord = seg.words[wi + 1];
                            segTokens.push({
                                text: ' ',
                                start: w.end,
                                end: nextWord.start
                            });
                        }
                    }
                } else {
                    const rawWords = text.split(/(\s+)/).filter(Boolean);
                    let charCount = 0;
                    const totalChars = text.length || 1;
                    for (const w of rawWords) {
                        const wLen = w.length;
                        segTokens.push({
                            text: w,
                            start: segStart + segDur * (charCount / totalChars),
                            end: segStart + segDur * ((charCount + wLen) / totalChars)
                        });
                        charCount += wLen;
                    }
                }
            }

            // Insert spacing between segments if needed
            if (i > 0 && allTokens.length > 0 && segTokens.length > 0) {
                const lastTok = allTokens[allTokens.length - 1];
                const firstTok = segTokens[0];
                if (!/\s/.test(lastTok.text[lastTok.text.length - 1]) && !/\s/.test(firstTok.text[0])) {
                    allTokens.push({
                        text: ' ',
                        start: lastTok.end,
                        end: firstTok.start
                    });
                }
            }
            allTokens.push(...segTokens);
        }

        if (allTokens.length === 0) return;

        const firstVisibleTok = allTokens.find(tok => tok && tok.text && tok.text.trim().length > 0);
        const firstTokStart = (firstVisibleTok && Number.isFinite(Number(firstVisibleTok.start)))
            ? Number(firstVisibleTok.start)
            : 0;
        const effectiveTime = (!s._writingPart && currentTime < firstTokStart)
            ? firstTokStart
            : currentTime;

        // 2. Set font properties
        const fontFamily = s.font_family || 'Arial';
        const fallbackFamily = _resolveGenericFallback(fontFamily);
        const fontWeight = _resolveFontWeight(s.font_weight, s.bold !== false ? 700 : 400, s.bold);
        const fontSize = s.fontsize || 58;
        const italic = s.italic || false;
        const letterSpacing = (textDirection === 'rtl' || allTokens.some(t => requiresComplexScriptShaping(t?.text))) ? 0 : (s.letter_spacing || 0);
        const wordSpacing = s.word_spacing || 0;
        const fontStr = `${italic ? 'italic ' : ''}${fontWeight} ${fontSize}px "${fontFamily}", ${fallbackFamily}`;
        ctx.font = fontStr;
        ctx.textBaseline = 'top';

        const getLineFontSize = (li) => {
            let fSize = fontSize;
            if (li === 0) {
                if (s.fullpage_typewriter_first_line_scale) {
                    fSize = fontSize * parseFloat(s.fullpage_typewriter_first_line_scale);
                } else if (firstSegStyle.fontsize) {
                    fSize = firstSegStyle.fontsize;
                }
            }
            return fSize;
        };

        const getLineFontStr = (li) => {
            const fSize = getLineFontSize(li);
            let fWeight = fontWeight;
            let fFamily = fontFamily;
            let fItalic = italic;
            
            if (li === 0) {
                if (s.fullpage_typewriter_first_line_bold !== undefined) {
                    fWeight = s.fullpage_typewriter_first_line_bold ? 900 : fontWeight;
                } else if (firstSegStyle.bold !== undefined) {
                    fWeight = _resolveFontWeight(firstSegStyle.font_weight, firstSegStyle.bold !== false ? 700 : 400, firstSegStyle.bold);
                }
                
                if (firstSegStyle.font_family) {
                    fFamily = firstSegStyle.font_family;
                }
                if (firstSegStyle.italic !== undefined) {
                    fItalic = firstSegStyle.italic;
                }
            }
            
            const fallbackFam = _resolveGenericFallback(fFamily);
            return `${fItalic ? 'italic ' : ''}${fWeight} ${fSize}px "${fFamily}", ${fallbackFam}`;
        };

        const getLineHeight = (li) => getLineFontSize(li) * 1.2;

        // 3. Line wrapping
        const advEnabled = !!s.advanced_textbox_enabled;
        const advAlign = (s.advanced_textbox_align || s.adv_text_align || 'center').toLowerCase();
        const advX = parseFloat(s.advanced_textbox_x) || 0;
        const advY = parseFloat(s.advanced_textbox_y) || 0;
        const advW = Math.max(80, parseFloat(s.advanced_textbox_w) || videoW * 0.8);
        const advH = Math.max(40, parseFloat(s.advanced_textbox_h) || 200);
        const autoWrap = s.auto_wrap !== false;

        let maxWidth;
        if (advEnabled) {
            maxWidth = Math.max(1, advW);
        } else {
            const wrapPercent = Math.max(20, Math.min(120, s.wrap_width_percent || 85));
            maxWidth = Math.max(200, Math.floor(videoW * (wrapPercent / 100)));
        }

        // Group tokens into wrapping units: English words, spaces, or individual CJK characters
        const wrappingTokens = [];
        let currentWrapTok = null;
        const isCjk = (char) => /[\u4e00-\u9fa5\u3040-\u309f\u30a0-\u30ff\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/.test(char);

        for (const tok of allTokens) {
            const hasNewline = tok.text.includes('\n');
            const isSpace = /^\s+$/.test(tok.text);
            const isCjkChar = isCjk(tok.text);
            const isEnglishWordChar = !isSpace && !isCjkChar && !hasNewline;

            if (isEnglishWordChar) {
                if (currentWrapTok && currentWrapTok.isWord) {
                    currentWrapTok.text += tok.text;
                    currentWrapTok.tokens.push(tok);
                } else {
                    if (currentWrapTok) {
                        wrappingTokens.push(currentWrapTok);
                    }
                    currentWrapTok = {
                        text: tok.text,
                        isWord: true,
                        tokens: [tok]
                    };
                }
            } else {
                if (currentWrapTok) {
                    wrappingTokens.push(currentWrapTok);
                }
                currentWrapTok = {
                    text: tok.text,
                    isWord: false,
                    tokens: [tok]
                };
            }
        }
        if (currentWrapTok) {
            wrappingTokens.push(currentWrapTok);
        }

        const maxWordsPerLine = Math.max(0, parseInt(s.max_words_per_line, 10) || 0);
        const wrapLines = [];
        let currentWrapLine = [];
        let currentWrapLineW = 0;
        let currentWrapLineWords = 0;

        for (const wrapTok of wrappingTokens) {
            if (wrapTok.text.includes('\n')) {
                const parts = wrapTok.text.split('\n');
                for (let p = 0; p < parts.length; p++) {
                    if (p > 0) {
                        wrapLines.push(currentWrapLine);
                        currentWrapLine = [];
                        currentWrapLineW = 0;
                        currentWrapLineWords = 0;
                    }
                    const partText = parts[p];
                    if (partText) {
                        const partTokens = wrapTok.tokens.map(tok => ({ ...tok, text: partText }));
                        const partW = this._measureTextWithSpacing(ctx, partText, letterSpacing);
                        currentWrapLine.push({
                            text: partText,
                            isWord: wrapTok.isWord,
                            tokens: partTokens
                        });
                        currentWrapLineW += partW;
                        if (wrapTok.isWord) currentWrapLineWords += 1;
                    }
                }
                continue;
            }

            const wrapTokW = this._measureTextWithSpacing(ctx, wrapTok.text, letterSpacing);
            const isWhitespace = /^\s+$/.test(wrapTok.text);
            const hitWordLimit = maxWordsPerLine > 0 && wrapTok.isWord && currentWrapLineWords >= maxWordsPerLine;

            if (((autoWrap && currentWrapLineW + wrapTokW > maxWidth) || hitWordLimit) && currentWrapLine.length > 0 && !isWhitespace) {
                wrapLines.push(currentWrapLine);
                currentWrapLine = [wrapTok];
                currentWrapLineW = wrapTokW;
                currentWrapLineWords = wrapTok.isWord ? 1 : 0;
            } else {
                currentWrapLine.push(wrapTok);
                currentWrapLineW += wrapTokW;
                if (wrapTok.isWord) currentWrapLineWords += 1;
            }
        }
        if (currentWrapLine.length > 0) {
            wrapLines.push(currentWrapLine);
        }

        const lines = [];
        for (const wrapLine of wrapLines) {
            const lineTokens = [];
            for (const wrapTok of wrapLine) {
                lineTokens.push(...wrapTok.tokens);
            }
            lines.push(lineTokens);
        }

        if (lines.length === 0) return;

        const fpLineReveal = s.fullpage_typewriter_reveal_type === 'line';
        const fpLineRanges = fpLineReveal ? lines.map((lineTokens) => {
            let start = Infinity;
            let end = -Infinity;
            for (const tok of lineTokens) {
                if (!tok || !tok.text || !tok.text.trim()) continue;
                const ts = Number(tok.start);
                const te = Number(tok.end);
                if (Number.isFinite(ts) && ts < start) start = ts;
                if (Number.isFinite(te) && te > end) end = te;
            }
            if (!Number.isFinite(start)) start = 0;
            if (!Number.isFinite(end) || end <= start) end = start + 0.08;
            return { start, end };
        }) : null;

        const parsePadding = (val, fallback) => {
            if (val === undefined || val === null || val === '') return fallback;
            const parsed = parseFloat(val);
            return Number.isFinite(parsed) ? parsed : fallback;
        };

        const padLeft = parsePadding(s.box_padding_left, parsePadding(s.box_padding_x, 24));
        const padRight = parsePadding(s.box_padding_right, parsePadding(s.box_padding_x, 24));
        const padTop = parsePadding(s.box_padding_top, parsePadding(s.box_padding_y, 20));
        const padBottom = parsePadding(s.box_padding_bottom, parsePadding(s.box_padding_y, 20));

        // Paginate wrapped lines into height- and line-count-safe pages so long
        // multi-segment scripts never stack off-screen above/below the canvas.
        let visibleLines = lines;
        let visibleLineIndices = lines.map((_, index) => index);
        let pageStartIdx = 0;
        {
            const lineSpacingForPage = Number.isFinite(Number(s.line_spacing)) ? Number(s.line_spacing) : 8;
            const availablePageH = advEnabled
                ? Math.max(1, advH - padTop - padBottom)
                : Math.max(120, Math.floor(videoH * 0.78) - padTop - padBottom);
            const maxLinesPerPage = advEnabled
                ? Infinity
                : Math.max(1, parseInt(s.fullpage_typewriter_max_lines || s.wrap_lines, 10) || 6);
            const pages = [];
            let pageStart = 0;
            let pageHeight = 0;

            for (let li = 0; li < lines.length; li++) {
                const lineH = getLineHeight(li);
                const nextHeight = pageHeight + (li > pageStart ? lineSpacingForPage : 0) + lineH;
                const exceedsLines = !advEnabled && (li - pageStart) >= maxLinesPerPage;
                if (li > pageStart && (nextHeight > availablePageH || exceedsLines)) {
                    pages.push({ start: pageStart, end: li });
                    pageStart = li;
                    pageHeight = lineH;
                } else {
                    pageHeight = nextHeight;
                }
            }
            pages.push({ start: pageStart, end: lines.length });

            let activePage = pages[0];
            if (s.fullpage_typewriter_auto_page !== false && pages.length > 1) {
                const getPageStartTime = (page) => {
                    for (let li = page.start; li < page.end; li++) {
                        const token = lines[li].find(item => item && item.text && item.text.trim().length > 0);
                        if (token && Number.isFinite(Number(token.start))) return Number(token.start);
                    }
                    return Infinity;
                };

                for (let pi = 1; pi < pages.length; pi++) {
                    if (effectiveTime >= getPageStartTime(pages[pi])) activePage = pages[pi];
                    else break;
                }
            }

            pageStartIdx = activePage.start;
            visibleLineIndices = [];
            for (let li = activePage.start; li < activePage.end; li++) visibleLineIndices.push(li);
            visibleLines = visibleLineIndices.map(li => lines[li]);
        }

        // Measure actual widths of all lines using their specific font size/weight
        const measureTokens = (tokens, li) => {
            ctx.font = getLineFontStr(li);
            let total = 0;
            for (let i = 0; i < tokens.length; i++) {
                total += this._measureTextWithSpacing(ctx, tokens[i].text, letterSpacing);
            }
            return total;
        };

        const lineWidths = visibleLines.map((line, li) => measureTokens(line, visibleLineIndices[li]));
        let maxLineW = 0;
        for (const w of lineWidths) maxLineW = Math.max(maxLineW, w);

        const lineSpacing = Number.isFinite(Number(s.line_spacing)) ? Number(s.line_spacing) : 8;
        let totalH = 0;
        for (let li = 0; li < visibleLines.length; li++) {
            totalH += getLineHeight(visibleLineIndices[li]);
        }
        totalH += (visibleLines.length - 1) * lineSpacing;

        // Position calculation
        let cx, cy;
        if (advEnabled) {
            cx = advX + advW / 2;
            cy = advY + advH / 2;
        } else {
            cx = typeof s.pos_x === 'number' && s.pos_x <= 1 ? s.pos_x * videoW : (s.pos_x || videoW / 2);
            cy = typeof s.pos_y === 'number' && s.pos_y <= 1 ? s.pos_y * videoH : (s.pos_y || videoH * 0.5);
        }

        let rectX, rectY, rectW, rectH;
        if (advEnabled) {
            rectX = advX; rectY = advY; rectW = advW; rectH = advH;
        } else {
            rectX = cx - maxLineW / 2 - padLeft;
            rectY = cy - totalH / 2 - padTop;
            rectW = maxLineW + padLeft + padRight;
            rectH = totalH + padTop + padBottom;
        }

        ctx.save();

        // 4. Background box rendering
        const fpUnreadBoxMode = String(s.unread_box_mode || 'auto').toLowerCase();
        const fpUnreadBoxOpacityFrac = Math.max(0, Math.min(1, Number(s.unread_box_opacity ?? 100) / 100));
        if (s.use_box && fpUnreadBoxMode !== 'none') {
            const brushEngine = (typeof window !== 'undefined' && window.ReelsBrushEngine)
                || (typeof globalThis !== 'undefined' && globalThis.ReelsBrushEngine);
            const brushStyle = s.box_brush_style || 'rect';
            const isTextBacking = brushEngine && typeof brushEngine.isTextBackingStyle === 'function' && brushEngine.isTextBackingStyle(brushStyle);

            if (isTextBacking) {
                const twAlign = (s.fullpage_typewriter_align || 'center').toLowerCase();
                const unrevOpacity = s.fullpage_typewriter_unrevealed_opacity ?? s.tw_unrevealed_opacity ?? 0.0;
                const hideUnrevealedBacking = fpUnreadBoxMode === 'static_full'
                    ? (fpUnreadBoxOpacityFrac <= 0.005)
                    : (fpUnreadBoxMode === 'progressive' ? true : (unrevOpacity <= 0.05));
                const backingLines = [];

                for (let li = 0; li < visibleLines.length; li++) {
                    const globalLi = visibleLineIndices[li];
                    const lineTokens = visibleLines[li];
                    const lineW = lineWidths[li];
                    let startX;
                    if (advEnabled) {
                        if (advAlign === 'left') startX = advX + padLeft;
                        else if (advAlign === 'right') startX = advX + advW - padRight - lineW;
                        else startX = advX + advW / 2 - lineW / 2;
                    } else {
                        if (twAlign === 'left') startX = cx - maxLineW / 2;
                        else if (twAlign === 'right') startX = cx + maxLineW / 2 - lineW;
                        else startX = cx - lineW / 2;
                    }

                    let currX = textDirection === 'rtl' ? startX + lineW : startX;
                    let y = advEnabled ? advY + padTop : cy - totalH / 2;
                    for (let prevLi = 0; prevLi < li; prevLi++) {
                        y += getLineHeight(visibleLineIndices[prevLi]) + lineSpacing;
                    }

                    const lineFontStr = getLineFontStr(globalLi);
                    const lineFs = getLineFontSize(globalLi);
                    const lineH = getLineHeight(globalLi);
                    ctx.font = lineFontStr;

                    const lineSegs = [];
                    let minX = Infinity;
                    let maxX = -Infinity;
                    let revealedText = '';

                    for (const tok of lineTokens) {
                        const tokW = this._measureTextWithSpacing(ctx, tok.text, letterSpacing);
                        const tokenX = textDirection === 'rtl' ? currX - tokW : currX;
                        const isVisibleTok = !hideUnrevealedBacking || (fpLineReveal
                            ? effectiveTime >= (fpLineRanges[globalLi]?.start ?? Infinity)
                            : (effectiveTime >= tok.start));
                        if (isVisibleTok) {
                            revealedText += tok.text;
                            if (tok.text.trim()) {
                                lineSegs.push({ text: tok.text, x: tokenX, w: tokW });
                                if (tokenX < minX) minX = tokenX;
                                if (tokenX + tokW > maxX) maxX = tokenX + tokW;
                            }
                        }
                        currX += textDirection === 'rtl' ? -tokW : tokW;
                    }

                    if (lineSegs.length > 0 && maxX > minX) {
                        backingLines.push({
                            x: minX,
                            y: y,
                            textY: y,
                            w: maxX - minX,
                            h: lineH,
                            padX: padLeft,
                            padY: (padTop + padBottom) * 0.5,
                            text: revealedText,
                            font: lineFontStr,
                            fontStr: lineFontStr,
                            fontSize: lineFs,
                            letterSpacing: letterSpacing,
                            textBaseline: 'top',
                            segments: lineSegs
                        });
                    }
                }

                if (backingLines.length > 0) {
                    const effectiveCutoutOpacity = ((s.opacity_bg ?? 255) / 255)
                        * (fpUnreadBoxMode === 'static_full' && !hideUnrevealedBacking ? fpUnreadBoxOpacityFrac : 1);
                    brushEngine.drawTextCutoutBacking(ctx, backingLines, {
                        style: brushStyle,
                        color: s.color_bg || '#F3EFE6',
                        opacity: effectiveCutoutOpacity,
                        padX: padLeft,
                        padY: (padTop + padBottom) * 0.5,
                        padTop,
                        padBottom,
                        connected: s.box_connected !== false,
                        radius: s.box_radius ?? 14,
                        seed: (typeof pageStartIdx === 'number' ? pageStartIdx : 0) + 17,
                        time: Number(currentTime) || 0
                    });
                }
            } else {
                ctx.save();
                const bgColor = s.color_bg || '#000000';
                const bgAlpha = ((s.opacity_bg ?? 180) / 255) * (fpUnreadBoxMode === 'static_full' ? fpUnreadBoxOpacityFrac : 1);
                ctx.globalAlpha = bgAlpha;
                const rad = s.box_radius || 12;

                ctx.beginPath();
                let r = Math.min(rad, rectW / 2, rectH / 2);
                ctx.moveTo(rectX + r, rectY);
                ctx.lineTo(rectX + rectW - r, rectY);
                ctx.quadraticCurveTo(rectX + rectW, rectY, rectX + rectW, rectY + r);
                ctx.lineTo(rectX + rectW, rectY + rectH - r);
                ctx.quadraticCurveTo(rectX + rectW, rectY + rectH, rectX + rectW - r, rectY + rectH);
                ctx.lineTo(rectX + r, rectY + rectH);
                ctx.quadraticCurveTo(rectX, rectY + rectH, rectX, rectY + rectH - r);
                ctx.lineTo(rectX, rectY + r);
                ctx.quadraticCurveTo(rectX, rectY, rectX + r, rectY);
                ctx.closePath();

                ctx.fillStyle = bgColor;
                ctx.fill();
                const fpBoxBorderW = Math.max(0, Number(s.box_border_width) || 0);
                if (fpBoxBorderW > 0) {
                    ctx.globalAlpha = 1;
                    ctx.strokeStyle = s.box_border_color || '#FFE600';
                    ctx.lineWidth = fpBoxBorderW;
                    ctx.lineJoin = 'round';
                    ctx.stroke();
                }
                ctx.restore();
            }
        }

        // 5. Draw text character/word by character
        let cursorX = null;
        let cursorY = null;
        let cursorLineIdx = 0;
        let hasWritingStarted = false;
        const tipKind = s.fullpage_typewriter_cursor_kind || 'char';
        const imageTip = isImageOrVectorWritingTip(tipKind);
        const twAlign = (s.fullpage_typewriter_align || 'center').toLowerCase();

        // Initialize cursor position to the start of the first line
        if (visibleLines[0] && visibleLines[0].length > 0) {
            const firstLineW = lineWidths[0];
            if (advEnabled) {
                if (advAlign === 'left') cursorX = advX + padLeft;
                else if (advAlign === 'right') cursorX = advX + advW - padRight - firstLineW;
                else cursorX = advX + advW / 2 - firstLineW / 2;
            } else {
                if (twAlign === 'left') cursorX = cx - maxLineW / 2;
                else if (twAlign === 'right') cursorX = cx + maxLineW / 2 - firstLineW;
                else cursorX = cx - firstLineW / 2;
            }
            cursorY = cy - totalH / 2;
        }

        const useStroke = s.use_stroke !== false;
        const outlineColor = s.color_outline || '#3E2723';
        const borderW = s.border_width || 3;
        const outlineAlpha = 1.0;
        const shadowBlur = s.shadow_blur || 0;
        const shadowOffX = s.shadow_offset_x ?? 0;
        const shadowOffY = s.shadow_offset_y ?? 2;
        const shadowColor = s.color_shadow || '#000000';
        const shadowAlpha = (s.opacity_shadow || 150) / 255;

        for (let li = 0; li < visibleLines.length; li++) {
            const globalLi = visibleLineIndices[li];
            const lineTokens = visibleLines[li];
            const lineW = lineWidths[li];
            let startX;
            if (advEnabled) {
                if (advAlign === 'left') startX = advX + padLeft;
                else if (advAlign === 'right') startX = advX + advW - padRight - lineW;
                else startX = advX + advW / 2 - lineW / 2;
            } else {
                if (twAlign === 'left') startX = cx - maxLineW / 2;
                else if (twAlign === 'right') startX = cx + maxLineW / 2 - lineW;
                else startX = cx - lineW / 2;
            }

            let currX = textDirection === 'rtl' ? startX + lineW : startX;
            let y = advEnabled ? advY + padTop : cy - totalH / 2;
            for (let prevLi = 0; prevLi < li; prevLi++) {
                y += getLineHeight(visibleLineIndices[prevLi]) + lineSpacing;
            }

            ctx.font = getLineFontStr(globalLi);
            const lineRange = fpLineReveal ? fpLineRanges[globalLi] : null;
            const lineStarted = lineRange ? effectiveTime >= lineRange.start : false;
            const lineFinished = lineRange ? effectiveTime >= lineRange.end : false;
            let lastLineNonSpaceEndX = null;

            if (s.dynamic_box && (!fpLineReveal || (lineStarted && !lineFinished))) {
                let scanX = currX;
                let activeRun = null;
                let runMinX = Infinity;
                let runMaxX = -Infinity;
                let runStart = Infinity;
                let runEnd = -Infinity;
                let runActive = false;
                const flushRun = () => {
                    if (runActive && runMaxX > runMinX && !activeRun) {
                        activeRun = { x: runMinX, w: runMaxX - runMinX, start: runStart, end: runEnd };
                    }
                    runMinX = Infinity;
                    runMaxX = -Infinity;
                    runStart = Infinity;
                    runEnd = -Infinity;
                    runActive = false;
                };
                for (const tok of lineTokens) {
                    const tokW = this._measureTextWithSpacing(ctx, tok.text, letterSpacing);
                    const tokenX = textDirection === 'rtl' ? scanX - tokW : scanX;
                    if (/^\s+$/.test(tok.text)) {
                        flushRun();
                    } else {
                        runMinX = Math.min(runMinX, tokenX);
                        runMaxX = Math.max(runMaxX, tokenX + tokW);
                        runStart = Math.min(runStart, Number(tok.start) || 0);
                        runEnd = Math.max(runEnd, Number(tok.end) || 0);
                        if (effectiveTime >= tok.start && effectiveTime < tok.end) {
                            runActive = true;
                        }
                    }
                    scanX += textDirection === 'rtl' ? -tokW : tokW;
                }
                flushRun();
                if (activeRun) {
                    this._drawDynamicHighlightBox(ctx, s, {
                        x: activeRun.x,
                        y,
                        w: activeRun.w,
                        h: getLineHeight(globalLi),
                    }, {
                        wordStart: activeRun.start,
                        wordEnd: activeRun.end,
                        currentTime: effectiveTime,
                    });
                }
            }

            for (const tok of lineTokens) {
                const tokW = this._measureTextWithSpacing(ctx, tok.text, letterSpacing);
                const tokenX = textDirection === 'rtl' ? currX - tokW : currX;
                if (!/^\s+$/.test(tok.text)) {
                    lastLineNonSpaceEndX = textDirection === 'rtl' ? tokenX : tokenX + tokW;
                }

                const { textColor: fpTextColor, highColor: fpHighColor, highlightEnabled: fpHighlightEnabled } =
                    this._resolveTextAndHighlightColors(s, { defaultText: '#FFFFFF', defaultHigh: '#FFD700' });
                const baseColor = (globalLi === 0)
                    ? (s.fullpage_typewriter_first_line_color || firstSegStyle.color_text || fpTextColor)
                    : fpTextColor;
                let color, opacity;
                let isHighlight = false;
                if (fpLineReveal) {
                    if (lineFinished) {
                        color = (fpHighlightEnabled && s.highlight_cumulative) ? fpHighColor : baseColor;
                        opacity = 1.0;
                    } else if (lineStarted) {
                        const tokActive = (effectiveTime >= tok.start && effectiveTime < tok.end);
                        const tokCumSpoken = Boolean(s.highlight_cumulative && effectiveTime >= tok.end);
                        const litTok = fpHighlightEnabled && !imageTip && (tokActive || tokCumSpoken);
                        color = litTok ? fpHighColor : baseColor;
                        opacity = 1.0;
                        isHighlight = !imageTip && tokActive;
                    } else {
                        color = baseColor;
                        opacity = s.fullpage_typewriter_unrevealed_opacity ?? s.tw_unrevealed_opacity ?? 0.0;
                    }
                } else if (effectiveTime >= tok.end) {
                    color = (fpHighlightEnabled && s.highlight_cumulative && !imageTip) ? fpHighColor : baseColor;
                    opacity = 1.0;
                } else if (effectiveTime >= tok.start && effectiveTime < tok.end) {
                    color = (!fpHighlightEnabled || imageTip) ? baseColor : fpHighColor;
                    opacity = 1.0;
                    isHighlight = fpHighlightEnabled && !imageTip;
                } else {
                    color = baseColor;
                    opacity = s.fullpage_typewriter_unrevealed_opacity ?? s.tw_unrevealed_opacity ?? 0.0;
                }

                if (!fpLineReveal && effectiveTime >= tok.start && !/^\s+$/.test(tok.text)) {
                    const p = imageTip && !tok._sentenceToken && tok.end > tok.start
                        ? Math.max(0, Math.min(1, (effectiveTime - tok.start) / (tok.end - tok.start))) : 1;
                    cursorX = textDirection === 'rtl' ? tokenX + tokW * (1-p) : tokenX + tokW * p;
                    cursorY = y;
                    cursorLineIdx = globalLi;
                    hasWritingStarted = true;
                }

                if (opacity > 0.001) {
                    ctx.save();
                    ctx.globalAlpha = opacity;
                    let currentShadowColor = shadowColor;
                    if (shadowColor && shadowColor.includes(',')) {
                        const shadowColors = shadowColor.split(',').map(c => c.trim());
                        currentShadowColor = isHighlight ? (shadowColors[1] || shadowColors[0]) : shadowColors[0];
                    }
                    // Full-page typewriter has no whole-line expansion pass:
                    // draw it token-by-token so it remains in sync with reveal.
                    if (s.stroke_expand_enabled) {
                        this._renderWordStrokeExpand(ctx, s, tok.text, tokenX, y,
                            getLineFontStr(globalLi), letterSpacing);
                    }
                    this._drawWord(ctx, tok.text, tokenX, y, color,
                        useStroke && !s.stroke_expand_enabled, outlineColor, borderW, outlineAlpha,
                        shadowBlur, shadowOffX, shadowOffY, currentShadowColor, shadowAlpha, letterSpacing, s);
                    ctx.restore();
                }

                currX += textDirection === 'rtl' ? -tokW : tokW;
            }

            if (fpLineReveal && lineStarted) {
                if (lineFinished && lastLineNonSpaceEndX !== null) {
                    cursorX = lastLineNonSpaceEndX;
                } else {
                    const spanDur = Math.max(0.05, lineRange.end - lineRange.start);
                    const lp = Math.max(0, Math.min(1, (effectiveTime - lineRange.start) / spanDur));
                    cursorX = textDirection === 'rtl' ? (startX + lineW * (1 - lp)) : (startX + lineW * lp);
                }
                cursorY = y;
                cursorLineIdx = globalLi;
                hasWritingStarted = true;
            }
        }

        // Decorative tips hold during speech pauses and never blink out.
        this._writingTipPosition = hasWritingStarted ? { x: cursorX, y: cursorY, line: cursorLineIdx, time: currentTime, size: getLineHeight(cursorLineIdx) / 1.2, font: getLineFontStr(cursorLineIdx) } : null;
        if (s.fullpage_typewriter_cursor && !s._writingDeferCursor && cursorX !== null && cursorY !== null) {
            if (imageTip && hasWritingStarted) {
                const activeSize = getLineHeight(cursorLineIdx) / 1.2;
                const scale = Math.max(.2, Math.min(4, Number(s.fullpage_typewriter_cursor_scale) || 1));
                const drawTip=tipKind==='image' ? (ctx,kind,x,y,size,angle,t)=>this._drawWritingCursorImage(ctx,s,x,y,size,angle,t) : drawSpeechWritingTip;
                drawTip(ctx, tipKind,
                    cursorX + (Number(s.fullpage_typewriter_cursor_offset_x) || 0),
                    cursorY + activeSize * .9 + (Number(s.fullpage_typewriter_cursor_offset_y) || 0),
                    activeSize * scale, Number(s.fullpage_typewriter_cursor_angle) || 0, currentTime);
            } else if (!imageTip && Math.floor(currentTime * 2) % 2 === 0) {
                ctx.save();
                ctx.fillStyle = s.fullpage_typewriter_cursor_color || '#FFD700';
                ctx.font = getLineFontStr(cursorLineIdx);
                ctx.fillText(s.fullpage_typewriter_cursor_char || '|', cursorX, cursorY);
                ctx.restore();
            }
        }

        ctx.restore();
    }

    _getScatterGroups(s, segment, videoW, videoH) {
        const seedVal = parseInt(s.scatter_seed) || 1;
        const minScale = s.scatter_min_scale ?? 0.8;
        const maxScale = s.scatter_max_scale ?? 1.5;
        const minRotate = s.scatter_min_rotate ?? -10;
        const maxRotate = s.scatter_max_rotate ?? 10;
        const key = s.scatter_max_words + '_' + s.scatter_accum_prob + '_' +
                    s.scatter_area_left + '_' + s.scatter_area_right + '_' +
                    s.scatter_area_top + '_' + s.scatter_area_bottom + '_' +
                    seedVal + '_' + minScale + '_' + maxScale + '_' +
                    minRotate + '_' + maxRotate + '_' + videoW + '_' + videoH;

        // Cache groups on the segment object to avoid recalculating every frame (highly optimized!)
        if (segment._scatterGroups && segment._scatterGroupsKey === key) {
            return segment._scatterGroups;
        }

        let words = segment.words;
        if (!words || words.length === 0) {
            const text = segment.edited_text || segment.text || '';
            const rawWords = text.split(/\s+/).filter(Boolean);
            const segStart = segment.start || 0;
            const segEnd = segment.end || 0;
            const dur = Math.max(0.001, segEnd - segStart);
            words = rawWords.map((w, i) => ({
                word: w,
                start: segStart + dur * (i / rawWords.length),
                end: segStart + dur * ((i + 1) / rawWords.length)
            }));
        }

        const maxWords = Math.max(1, parseInt(s.scatter_max_words) || 3);
        const groups = [];
        let i = 0;
        let groupIdx = 0;

        while (i < words.length) {
            const seed = (groupIdx + 1) * 17.31 + (segment.start || 0) * 42.13 + seedVal * 12.37;
            const randVal = this._seededRand(seed);
            const groupSize = Math.floor(randVal * maxWords) + 1;
            const groupWords = words.slice(i, i + groupSize);

            if (groupWords.length === 0) break;

            const gStart = groupIdx === 0
                ? Math.min(Number(segment.start) || 0, groupWords[0].start)
                : groupWords[0].start;
            const gEnd = groupWords[groupWords.length - 1].end;

            const accumSeed = (groupIdx + 1) * 93.71 + (segment.start || 0) * 153.29 + seedVal * 23.41;
            const rAccum = this._seededRand(accumSeed);
            const accumProb = s.scatter_accum_prob ?? 0.5;
            const shouldAccumulate = rAccum < accumProb;

            const xSeed = (groupIdx + 1) * 29.57 + (segment.start || 0) * 101.37 + seedVal * 34.57;
            const ySeed = (groupIdx + 1) * 43.19 + (segment.start || 0) * 89.23 + seedVal * 45.69;
            const rX = this._seededRand(xSeed);
            const rY = this._seededRand(ySeed);

            const leftLimit = (s.scatter_area_left ?? 15) / 100 * videoW;
            const rightLimit = (s.scatter_area_right ?? 85) / 100 * videoW;
            const topLimit = (s.scatter_area_top ?? 25) / 100 * videoH;
            const bottomLimit = (s.scatter_area_bottom ?? 75) / 100 * videoH;

            const posX = leftLimit + rX * (rightLimit - leftLimit);
            const posY = topLimit + rY * (bottomLimit - topLimit);

            const scaleSeed = (groupIdx + 1) * 13.91 + (segment.start || 0) * 64.81 + seedVal * 56.73;
            const rScale = this._seededRand(scaleSeed);
            const scale = minScale + rScale * (maxScale - minScale);

            const rotateSeed = (groupIdx + 1) * 57.23 + (segment.start || 0) * 111.43 + seedVal * 67.89;
            const rRotate = this._seededRand(rotateSeed);
            const angle = minRotate + rRotate * (maxRotate - minRotate);

            groups.push({
                words: groupWords,
                gStart: gStart,
                gEnd: gEnd,
                shouldAccumulate: shouldAccumulate,
                posX: posX,
                posY: posY,
                scale: scale,
                angle: angle,
                clearTime: gEnd // temporary
            });

            i += groupSize;
            groupIdx++;
        }

        // Post-process to calculate clearTime
        for (let g = 0; g < groups.length; g++) {
            let clearTime = groups[g].gEnd;
            for (let next = g; next < groups.length; next++) {
                clearTime = groups[next].gEnd;
                if (!groups[next].shouldAccumulate) {
                    break;
                }
            }
            groups[g].clearTime = clearTime;
        }

        segment._scatterGroups = groups;
        segment._scatterGroupsKey = key;

        return groups;
    }

    _renderScatterPop(s, segment, currentTime, videoW, videoH) {
        const ctx = this.ctx;
        const groups = this._getScatterGroups(s, segment, videoW, videoH);
        const directionSample = segment.edited_text || segment.text || '';
        const textDirection = (typeof ReelsTextDirection !== 'undefined')
            ? ReelsTextDirection.resolve(s.text_direction, directionSample)
            : 'ltr';
        ctx.direction = textDirection;
        ctx.textAlign = 'left';

        const fontFamily = s.font_family || 'Arial';
        const fallbackFamily = _resolveGenericFallback(fontFamily);
        const fontWeight = _resolveFontWeight(s.font_weight, s.bold !== false ? 700 : 400, s.bold);
        const italic = s.italic || false;
        const letterSpacing = (textDirection === 'rtl' || requiresComplexScriptShaping(directionSample)) ? 0 : (s.letter_spacing || 0);
        const wordSpacing = s.word_spacing || 0;

        const useStroke = s.use_stroke !== false;
        const outlineColor = s.color_outline || '#3E2723';
        const borderW = s.border_width || 3;
        const outlineAlpha = 1.0;
        const shadowBlur = s.shadow_blur || 0;
        const shadowOffX = s.shadow_offset_x ?? 0;
        const shadowOffY = s.shadow_offset_y ?? 2;
        const shadowColor = s.color_shadow || '#000000';
        const shadowAlpha = (s.opacity_shadow || 150) / 255;

        for (const group of groups) {
            if (currentTime < group.gStart || currentTime > group.clearTime) {
                continue;
            }

            ctx.save();

            const scaledFontSize = (s.fontsize || 70) * group.scale;
            const fontStr = `${italic ? 'italic ' : ''}${fontWeight} ${scaledFontSize}px "${fontFamily}", ${fallbackFamily}`;
            ctx.font = fontStr;
            ctx.textBaseline = 'top';

            const spaceW = ctx.measureText(' ').width + wordSpacing;
            const wordWidths = group.words.map(w => this._measureTextWithSpacing(ctx, w.word, letterSpacing));
            let groupW = 0;
            for (let i = 0; i < wordWidths.length; i++) {
                groupW += wordWidths[i];
                if (i < wordWidths.length - 1) {
                    groupW += spaceW;
                }
            }

            const padLeft = (s.box_padding_left ?? s.box_padding_x ?? 16) * group.scale;
            const padRight = (s.box_padding_right ?? s.box_padding_x ?? 16) * group.scale;
            const padTop = (s.box_padding_top ?? s.box_padding_y ?? 12) * group.scale;
            const padBottom = (s.box_padding_bottom ?? s.box_padding_y ?? 12) * group.scale;

            const bx = -groupW / 2 - padLeft;
            const by = -(scaledFontSize * 1.2) / 2 - padTop;
            const bw = groupW + padLeft + padRight;
            const bh = (scaledFontSize * 1.2) + padTop + padBottom;

            // Clamp center coordinates to keep the scattered bubble within the video frame
            let renderX = group.posX;
            let renderY = group.posY;
            if (bw < videoW) {
                renderX = Math.max(bw / 2, Math.min(videoW - bw / 2, renderX));
            } else {
                renderX = videoW / 2;
            }
            if (bh < videoH) {
                renderY = Math.max(bh / 2, Math.min(videoH - bh / 2, renderY));
            } else {
                renderY = videoH / 2;
            }

            ctx.translate(renderX, renderY);
            ctx.rotate(group.angle * Math.PI / 180);

            if (s.use_box) {
                ctx.save();
                ctx.fillStyle = s.color_bg || '#6A0DAD';
                ctx.globalAlpha = (s.opacity_bg ?? 220) / 255;
                const rad = (s.box_radius || 12) * group.scale;
                this._roundRect(ctx, bx, by, bw, bh, rad);
                ctx.fill();
                const popBoxBorderW = Math.max(0, Number(s.box_border_width) || 0) * group.scale;
                if (popBoxBorderW > 0) {
                    ctx.globalAlpha = 1;
                    ctx.strokeStyle = s.box_border_color || '#FFE600';
                    ctx.lineWidth = popBoxBorderW;
                    ctx.lineJoin = 'round';
                    ctx.stroke();
                }
                ctx.restore();
            }

            let currX = textDirection === 'rtl' ? groupW / 2 : -groupW / 2;
            const wordY = -(scaledFontSize * 1.2) / 2;

            if (s.dynamic_box) {
                let scanX = currX;
                for (let wi = 0; wi < group.words.length; wi++) {
                    const w = group.words[wi];
                    const wordW = wordWidths[wi];
                    const wordX = textDirection === 'rtl' ? scanX - wordW : scanX;
                    if (currentTime >= w.start && currentTime <= w.end) {
                        this._drawDynamicHighlightBox(ctx, s, {
                            x: wordX,
                            y: wordY,
                            w: wordW,
                            h: scaledFontSize * 1.2,
                        }, {
                            sizeRatio: group.scale,
                            wordStart: w.start,
                            wordEnd: w.end,
                            currentTime,
                        });
                    }
                    scanX += textDirection === 'rtl' ? -(wordW + spaceW) : (wordW + spaceW);
                }
            }

            for (let wi = 0; wi < group.words.length; wi++) {
                const w = group.words[wi];
                const wordStr = w.word;
                const wordW = wordWidths[wi];
                const wordX = textDirection === 'rtl' ? currX - wordW : currX;

                let wordColor = s.color_text || '#FFFFFF';
                let isHighlight = false;
                if (currentTime >= w.start && currentTime <= w.end) {
                    wordColor = s.color_high || '#FFD700';
                    isHighlight = true;
                }

                let currentShadowColor = shadowColor;
                if (shadowColor && shadowColor.includes(',')) {
                    const shadowColors = shadowColor.split(',').map(c => c.trim());
                    currentShadowColor = isHighlight ? (shadowColors[1] || shadowColors[0]) : shadowColors[0];
                }

                this._drawWord(ctx, wordStr, wordX, wordY, wordColor,
                    useStroke && !s.stroke_expand_enabled, outlineColor, borderW * group.scale, outlineAlpha,
                    shadowBlur * group.scale, shadowOffX * group.scale, shadowOffY * group.scale, currentShadowColor, shadowAlpha, letterSpacing * group.scale, s);

                currX += textDirection === 'rtl' ? -(wordW + spaceW) : (wordW + spaceW);
            }

            ctx.restore();
        }
    }

    _getTimedWords(segment) {
        let words = segment.words;
        if (words && words.length > 0) {
            return words.map(w => ({
                word: w.word || '',
                start: Number.isFinite(w.start) ? w.start : (segment.start || 0),
                end: Number.isFinite(w.end) ? w.end : (segment.end || 0)
            })).filter(w => w.word);
        }

        const text = segment.edited_text || segment.text || '';
        const rawWords = text.split(/\s+/).filter(Boolean);
        const segStart = segment.start || 0;
        const segEnd = segment.end || 0;
        const dur = Math.max(0.001, segEnd - segStart);
        return rawWords.map((w, i) => ({
            word: w,
            start: segStart + dur * (i / Math.max(1, rawWords.length)),
            end: segStart + dur * ((i + 1) / Math.max(1, rawWords.length))
        }));
    }

    // ── 智能动态混排 (Smart Copy-Adaptive Mixed Typography Engine) ──
    _scoreMixedLayoutToken(token, idx, total) {
        const raw = String(token?.text || '').trim();
        const clean = raw.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').toLowerCase();
        if (!clean) return 0.1;

        const stopWords = new Set([
            'a', 'an', 'the', 'to', 'of', 'in', 'on', 'at', 'for', 'with', 'by', 'from',
            'and', 'or', 'but', 'so', 'nor', 'yet', 'is', 'am', 'are', 'was', 'were',
            'be', 'been', 'being', 'as', 'if', 'it', 'its', 'that', 'this', 'these', 'those',
            'my', 'your', 'his', 'her', 'our', 'their', 'i', 'you', 'he', 'she', 'we', 'they',
            'me', 'him', 'us', 'them', 'do', 'does', 'did', 'have', 'has', 'had', 'will',
            'would', 'can', 'could', 'should', 'may', 'might', 'must', 'into', 'onto', 'upon',
            '的', '了', '着', '过', '和', '与', '及', '在', '是', '把', '被', '让', '给', '向', '往', '于', '而', '或',
        ]);
        if (stopWords.has(clean)) return 0.25;

        const impactWords = new Set([
            'god', 'jesus', 'lord', 'christ', 'amen', 'pray', 'prayer', 'miracle', 'blessing',
            'blessed', 'faith', 'grace', 'mercy', 'spirit', 'holy', 'heaven', 'angel', 'cross',
            'never', 'always', 'stop', 'watch', 'wait', 'listen', 'warning', 'today', 'tonight',
            'now', 'immediately', 'forever', 'everything', 'nothing', 'everyone', 'no', 'yes',
            'love', 'peace', 'power', 'heal', 'healed', 'healing', 'breakthrough', 'victory',
            'protect', 'saved', 'free', 'danger', 'enemy', 'curse', 'family', 'daughter', 'son',
            'mother', 'father', 'child', 'children', 'heart', 'soul', 'life', 'secret', 'truth',
        ]);

        let score = 1.0;
        if (impactWords.has(clean)) score += 1.5;
        if (/[!?！？]/u.test(raw)) score += 0.9;
        if (/\d/.test(clean)) score += 0.8;
        if (clean.length >= 5 && clean.length <= 10) score += 0.45;
        else if (clean.length >= 11) score += 0.25;
        else if (clean.length <= 2 && !/\p{Script=Han}/u.test(clean)) score -= 0.35;

        // Slight natural emphasis on the opening hook or final punchline word
        if (idx === total - 1 && total >= 2) score += 0.3;
        else if (idx === 0 && total >= 3) score += 0.15;

        return Math.max(0.15, score);
    }

    _partitionMixedLayoutGroups(tokens) {
        if (!Array.isArray(tokens) || tokens.length === 0) return [];
        const isMostlyCjk = tokens.filter(t => t.isCjk).length > tokens.length * 0.5;
        const unpunctuatedMax = isMostlyCjk ? 12 : 10;
        const idealMax = isMostlyCjk ? 10 : 8;
        const hardMax = isMostlyCjk ? 12 : 10;
        const minGroupSize = isMostlyCjk ? 3 : 2;

        const leadConnectors = new Set([
            'and', 'but', 'or', 'so', 'because', 'when', 'while', 'if', 'that', 'which',
            'who', 'where', 'before', 'after', 'until', 'since', 'though', 'although',
            'to', 'for', 'with', 'in', 'on', 'at', 'from', 'by', 'as', 'into', 'through',
        ]);

        // Keep <= 10 words on a single screen unless there is a clear mid-sentence punctuation break
        if (tokens.length <= unpunctuatedMax) {
            const midBreak = tokens.findIndex((t, idx) =>
                idx >= minGroupSize &&
                idx <= tokens.length - minGroupSize - 1 &&
                (t.hasStrongBreak || (tokens.length >= 8 && t.hasClauseBreak))
            );
            if (midBreak >= 0 && tokens.length >= 6) {
                return [
                    tokens.slice(0, midBreak + 1),
                    tokens.slice(midBreak + 1),
                ];
            }
            return [tokens];
        }

        const groups = [];
        let cursor = 0;
        while (cursor < tokens.length) {
            const remaining = tokens.length - cursor;
            if (remaining <= unpunctuatedMax) {
                groups.push(tokens.slice(cursor));
                break;
            }

            // Target a balanced split so the remainder never becomes a 1-word orphan
            const targetLen = remaining <= hardMax + minGroupSize
                ? Math.ceil(remaining / 2)
                : idealMax;
            const searchMin = Math.max(minGroupSize, Math.min(targetLen - 2, remaining - minGroupSize));
            const searchMax = Math.min(hardMax, remaining - minGroupSize);

            let bestSplit = cursor + Math.max(minGroupSize, Math.min(targetLen, searchMax));
            let bestScore = -Infinity;

            for (let i = searchMin; i <= searchMax; i++) {
                const idx = cursor + i - 1;
                const tok = tokens[idx];
                const nextTok = tokens[idx + 1];
                let score = 0;

                // Distance from ideal target length
                score -= Math.abs(i - targetLen) * 0.35;

                // Punctuation & speech pause boundaries
                if (tok.hasStrongBreak) score += 4.0;
                else if (tok.hasClauseBreak) score += 2.6;

                const timeGap = (Number(nextTok?.start) || 0) - (Number(tok?.end) || 0);
                if (timeGap >= 0.25) score += 2.2;
                else if (timeGap >= 0.12) score += 1.0;

                // Prefer breaking right before a connector/preposition, never right after an article/preposition
                if (nextTok && leadConnectors.has(nextTok.clean)) score += 1.1;
                if (tok.weight <= 0.3) score -= 1.8;

                if (score > bestScore) {
                    bestScore = score;
                    bestSplit = cursor + i;
                }
            }

            groups.push(tokens.slice(cursor, bestSplit));
            cursor = bestSplit;
        }

        return groups;
    }

    /**
     * Checks whether a 4-token group consists exclusively of short, visually
     * balanced words (no long word paired with a short word), which is the
     * ONLY case where the 4-row Left-Right-Left-Right interleaved pattern
     *   [词1]
     *          [词2]
     *   [词3]
     *          [词4]
     * looks clean and balanced.
     */
    _isFourShortWordsBalanced(group) {
        if (!Array.isArray(group) || group.length !== 4) return false;
        const lengths = group.map(t => {
            const core = String(t.clean || t.text || '').trim();
            return t.isCjk ? core.length * 2 : core.length;
        });
        const maxLen = Math.max(...lengths);
        const minLen = Math.min(...lengths);
        // Every word must be short (<= 6 letters / <= 3 CJK chars) and no stark long-vs-short mismatch
        return minLen >= 2 && maxLen <= 6 && (maxLen - minLen) <= 3;
    }

    _selectSmartMixedMode(group, requestedMode, seed) {
        const n = group.length;
        if (n <= 1) return 'single';
        if (requestedMode && requestedMode !== 'cycle') return requestedMode;

        // Smart copy-aware mode selection when in 'cycle' (自动轮换) mode
        if (n === 2) {
            const wDiff = Math.abs(group[0].weight - group[1].weight);
            if (wDiff >= 0.55) return 'focus';
            return Math.abs(seed) % 2 === 0 ? 'stack' : 'stairs';
        }

        const weights = group.map(t => t.weight);
        const maxWeight = Math.max(...weights);
        const maxIdx = weights.indexOf(maxWeight);
        const totalChars = group.reduce((sum, t) => sum + t.text.length, 0);

        if (n === 4) {
            // 4 short, balanced words -> prioritize the signature Left-Right-Left-Right interleaved layout
            if (this._isFourShortWordsBalanced(group)) {
                return 'stairs';
            }
            // Long word + short word in a 4-word group -> NEVER use 4-row staggered stairs;
            // pair short words with neighbors using centered focus / collage / stack
            if (maxIdx > 0 && maxIdx < n - 1 && maxWeight >= 1.3) {
                return 'focus';
            }
            const mixedLenModes = ['focus', 'collage', 'stack'];
            return mixedLenModes[Math.abs(seed) % mixedLenModes.length];
        }

        if (n === 3) {
            if (maxIdx > 0 && maxIdx < n - 1 && maxWeight >= 1.35) {
                return Math.abs(seed) % 3 === 0 ? 'collage' : 'focus';
            }
            const shortModes = ['focus', 'stairs', 'collage', 'stack'];
            return shortModes[Math.abs(seed) % shortModes.length];
        }

        if (n >= 5 && n <= 6) {
            // Medium copy (5-6 words): bias toward focus/stack/collage; avoid 4-row alternating stairs when word lengths vary
            const firstLastStrong = (group[0].weight >= 1.25 || group[n - 1].weight >= 1.25);
            const midStrong = maxIdx >= 1 && maxIdx <= n - 2 && maxWeight >= 1.4;
            if (midStrong && Math.abs(seed) % 2 === 0) return 'focus';
            if (firstLastStrong && Math.abs(seed) % 3 === 1) return 'stack';
            const medModes = ['stack', 'focus', 'collage'];
            return medModes[Math.abs(seed) % medModes.length];
        }

        // Longer copy (7+ words): avoid 'stairs' indent waste; prefer structured 3-4 row stack/collage/focus
        const longModes = totalChars > 36
            ? ['stack', 'collage', 'stack', 'focus']
            : ['stack', 'collage', 'focus'];
        return longModes[Math.abs(seed) % longModes.length];
    }

    _splitTokensIntoBalancedRows(tokens, targetRows) {
        const n = tokens.length;
        const k = Math.max(1, Math.min(targetRows, n));
        if (k === 1) return [tokens];
        if (k === n) return tokens.map(t => [t]);

        // Dynamic programming / greedy character-balanced partition that avoids stranding stop words at row ends
        const charWeights = tokens.map(t => Math.max(2, t.text.length));
        const totalW = charWeights.reduce((a, b) => a + b, 0);
        const idealRowW = totalW / k;

        const rows = [];
        let cursor = 0;
        for (let r = 0; r < k - 1; r++) {
            const rowsLeft = k - r;
            const minEnd = cursor + 1;
            const maxEnd = n - (rowsLeft - 1);
            let bestEnd = minEnd;
            let bestCost = Infinity;
            let accumW = 0;

            for (let end = minEnd; end <= maxEnd; end++) {
                accumW += charWeights[end - 1];
                const lastTok = tokens[end - 1];
                let cost = Math.abs(accumW - idealRowW);
                // Penalize ending a row with an article/preposition (e.g. "the", "to", "in", "a")
                if (lastTok.weight <= 0.3 && end < maxEnd) cost += 4.5;
                // Reward breaking at punctuation
                if (lastTok.hasClauseBreak) cost -= 2.5;
                if (cost < bestCost) {
                    bestCost = cost;
                    bestEnd = end;
                }
            }
            rows.push(tokens.slice(cursor, bestEnd));
            cursor = bestEnd;
        }
        rows.push(tokens.slice(cursor));
        return rows.filter(r => r.length > 0);
    }

    _buildSmartMixedRows(group, mode) {
        const n = group.length;
        if (n === 1) {
            return [{
                tokens: group,
                scales: [1.42],
                emphasisFlags: [true],
                align: 'center',
                indent: 0,
                fitTarget: 1.0,
            }];
        }

        if (n === 2) {
            const firstBigger = group[0].weight > group[1].weight + 0.15;
            if (mode === 'stairs') {
                return [
                    { tokens: [group[0]], scales: [firstBigger ? 1.32 : 1.05], emphasisFlags: [firstBigger], align: 'left', indent: 0 },
                    { tokens: [group[1]], scales: [firstBigger ? 1.05 : 1.38], emphasisFlags: [!firstBigger], align: 'left', indent: 0.55 },
                ];
            }
            if (mode === 'collage' && (group[0].text.length + group[1].text.length <= 11)) {
                return [{
                    tokens: group,
                    scales: firstBigger ? [1.48, 0.86] : [0.86, 1.48],
                    emphasisFlags: [firstBigger, !firstBigger],
                    align: 'center',
                    indent: 0,
                }];
            }
            return [
                { tokens: [group[0]], scales: [firstBigger ? 1.45 : 0.94], emphasisFlags: [firstBigger], align: 'center', indent: 0, fitTarget: firstBigger ? 1.0 : 0.82 },
                { tokens: [group[1]], scales: [firstBigger ? 0.94 : 1.48], emphasisFlags: [!firstBigger], align: 'center', indent: 0, fitTarget: firstBigger ? 0.82 : 1.0 },
            ];
        }

        if (mode === 'focus') {
            // Find the strongest focal word (preferring middle positions, or final word for 3-word phrases)
            let focusIdx = Math.floor(n / 2);
            let bestFocusScore = -Infinity;
            const startCand = 1;
            const endCand = n === 3 ? 2 : Math.max(1, n - 2);
            for (let i = startCand; i <= endCand; i++) {
                const centerBias = 1 - Math.abs(i - (n - 1) / 2) * 0.18;
                const sc = group[i].weight * centerBias;
                if (sc > bestFocusScore) {
                    bestFocusScore = sc;
                    focusIdx = i;
                }
            }

            // If the chosen focus word is a tiny stop word, include its neighbor
            let focusStart = focusIdx;
            let focusEnd = focusIdx + 1;
            if (group[focusIdx].text.length <= 3 && n >= 5 && focusIdx + 1 < n - 1) {
                focusEnd = focusIdx + 2;
            }

            const before = group.slice(0, focusStart);
            const focusTokens = group.slice(focusStart, focusEnd);
            const after = group.slice(focusEnd);

            const built = [];
            if (before.length > 0) {
                const beforeChars = before.reduce((s, t) => s + t.text.length, 0);
                let topRows = [before];
                if (before.length >= 5 && beforeChars >= 22) {
                    const candidate = this._splitTokensIntoBalancedRows(before, 2);
                    if (candidate.every(r => r.length >= 2 && r.reduce((s, t) => s + t.text.length, 0) >= 8)) {
                        topRows = candidate;
                    }
                }
                topRows.forEach(r => built.push({
                    tokens: r,
                    scales: r.map(() => 0.86),
                    emphasisFlags: r.map(() => false),
                    align: 'center',
                    indent: 0,
                    fitTarget: 0.96,
                }));
            }
            const focusCharLen = focusTokens.reduce((s, t) => s + t.text.length, 0);
            const focusScale = focusCharLen <= 5 ? 1.78 : focusCharLen <= 9 ? 1.56 : 1.36;
            built.push({
                tokens: focusTokens,
                scales: focusTokens.map(() => focusScale),
                emphasisFlags: focusTokens.map(() => true),
                align: 'center',
                indent: 0,
                fitTarget: 1.02,
            });
            if (after.length > 0) {
                const afterChars = after.reduce((s, t) => s + t.text.length, 0);
                let botRows = [after];
                if (after.length >= 5 && afterChars >= 22) {
                    const candidate = this._splitTokensIntoBalancedRows(after, 2);
                    if (candidate.every(r => r.length >= 2 && r.reduce((s, t) => s + t.text.length, 0) >= 8)) {
                        botRows = candidate;
                    }
                }
                botRows.forEach(r => built.push({
                    tokens: r,
                    scales: r.map(() => 0.88),
                    emphasisFlags: r.map(() => false),
                    align: 'center',
                    indent: 0,
                    fitTarget: 0.96,
                }));
            }
            return built;
        }

        if (mode === 'stack') {
            // 'stack' (首尾大字):
            // Never leave a single short word on a small-font middle row between two big-font edge rows!
            // Pack middle words together onto one compact middle row so its width fills the space between top and bottom.
            if (n === 3) {
                const midLen = group[1].text.length;
                const edgeAvgLen = (group[0].text.length + group[2].text.length) / 2;
                if (midLen < edgeAvgLen + 2) {
                    // Combine the short middle word with the shorter edge so there is no skinny 1-word middle row
                    const attachTop = group[0].text.length <= group[2].text.length;
                    const topRow = attachTop ? [group[0], group[1]] : [group[0]];
                    const botRow = attachTop ? [group[2]] : [group[1], group[2]];
                    return [
                        {
                            tokens: topRow,
                            scales: topRow.map(() => (attachTop ? 0.96 : 1.44)),
                            emphasisFlags: topRow.map(() => !attachTop),
                            align: 'center',
                            indent: 0,
                            fitTarget: 0.98,
                        },
                        {
                            tokens: botRow,
                            scales: botRow.map(() => (attachTop ? 1.46 : 0.96)),
                            emphasisFlags: botRow.map(() => attachTop),
                            align: 'center',
                            indent: 0,
                            fitTarget: 1.0,
                        },
                    ];
                }
                return [
                    { tokens: [group[0]], scales: [1.44], emphasisFlags: [true], align: 'center', indent: 0, fitTarget: 1.0 },
                    { tokens: [group[1]], scales: [0.95], emphasisFlags: [false], align: 'center', indent: 0, fitTarget: 0.96 },
                    { tokens: [group[2]], scales: [1.44], emphasisFlags: [true], align: 'center', indent: 0, fitTarget: 1.0 },
                ];
            }

            // For n >= 4: reserve plenty of words for the middle small-font row(s)
            // Edge rows take 1 word by default; only take 2 words on an edge if n >= 6 and the edge word is a tiny stop word (<= 2 chars)
            const topCount = (n >= 6 && group[0].text.length <= 2 && group[0].weight <= 0.35) ? 2 : 1;
            const botCount = (n - topCount >= 5 && group[n - 1].text.length <= 3 && group[n - 2]?.weight <= 0.35) ? 2 : 1;
            const midTokens = group.slice(topCount, n - botCount);
            const midChars = midTokens.reduce((s, t) => s + t.text.length, 0);

            // Only split midTokens into 2 rows if there are enough words & characters that BOTH middle rows have >= 2 words and >= 10 chars
            let midRows = [midTokens];
            if (midTokens.length >= 5 && midChars >= 22) {
                const candidate = this._splitTokensIntoBalancedRows(midTokens, 2);
                const bothRich = candidate.length === 2 &&
                    candidate.every(r => r.length >= 2 && r.reduce((s, t) => s + t.text.length, 0) >= 9);
                if (bothRich) {
                    midRows = candidate;
                }
            }

            const rawRows = [group.slice(0, topCount), ...midRows, group.slice(n - botCount)];

            return rawRows.filter(r => r.length > 0).map((r, idx, arr) => {
                const isEdge = idx === 0 || idx === arr.length - 1;
                const rowChars = r.reduce((s, t) => s + t.text.length, 0);
                const edgeScale = rowChars <= 5 ? 1.52 : rowChars <= 9 ? 1.36 : 1.20;
                const midScale = rowChars >= 18 ? 0.78 : rowChars >= 12 ? 0.86 : 0.94;
                return {
                    tokens: r,
                    scales: r.map(() => (isEdge ? edgeScale : midScale)),
                    emphasisFlags: r.map(() => isEdge),
                    align: 'center',
                    indent: 0,
                    fitTarget: isEdge ? 1.0 : 0.96,
                };
            });
        }

        if (mode === 'collage') {
            // Adaptive 2 rows (3-4 words), 3 rows (5-7 words), 4 rows (8+ words)
            const targetRows = n <= 4 ? 2 : n <= 7 ? 3 : 4;
            const rawRows = this._splitTokensIntoBalancedRows(group, targetRows);
            return rawRows.map((r, rIdx) => {
                if (r.length === 1) {
                    const sc = r[0].text.length <= 6 ? 1.48 : 1.28;
                    return {
                        tokens: r,
                        scales: [sc],
                        emphasisFlags: [true],
                        align: 'center',
                        indent: 0,
                    };
                }
                // Pick the highest-weight word in the row to be the big word (instead of blindly index 0 if index 0 is a stop word)
                let bigIdx = 0;
                let bestW = -Infinity;
                r.forEach((tok, i) => {
                    const edgeBonus = (i === (rIdx % 2 === 0 ? 0 : r.length - 1)) ? 0.18 : 0;
                    if (tok.weight + edgeBonus > bestW) {
                        bestW = tok.weight + edgeBonus;
                        bigIdx = i;
                    }
                });
                const bigTokLen = r[bigIdx].text.length;
                const bigScale = bigTokLen <= 5 ? (rIdx % 2 === 0 ? 1.56 : 1.44) : bigTokLen <= 9 ? 1.34 : 1.20;
                const smallScale = 0.82;
                return {
                    tokens: r,
                    scales: r.map((_, i) => (i === bigIdx ? bigScale : smallScale)),
                    emphasisFlags: r.map((_, i) => i === bigIdx),
                    align: 'center',
                    indent: 0,
                };
            });
        }

        // 'stairs' (阶梯错位 / 左右穿插):
        // ONLY use 4-row 1-word-per-row Left-Right-Left-Right interleaved zigzag when all 4 words are short & balanced:
        //   [词1]
        //          [词2]
        //   [词3]
        //          [词4]
        // When long words are mixed with short words, group short words with neighbors into 2-3 balanced rows instead.
        if (this._isFourShortWordsBalanced(group)) {
            const leftRightIndents = [0, 1.15, 0, 1.15];
            return group.map((tok, rIdx) => {
                const isEmph = rIdx === 3 || tok.weight >= 1.45;
                return {
                    tokens: [tok],
                    scales: [isEmph ? 1.22 : 1.14],
                    emphasisFlags: [isEmph],
                    align: 'left',
                    indent: leftRightIndents[rIdx],
                    interleavedZigzag: true,
                    zigzagCol: rIdx % 2, // 0 = left col, 1 = right col
                };
            });
        }

        const targetRows = n <= 3 ? n : n === 4 ? 2 : n <= 6 ? 3 : 4;
        const rawRows = this._splitTokensIntoBalancedRows(group, targetRows);
        const indentPattern = rawRows.length === 2
            ? [0, 0.55]
            : rawRows.length === 3
                ? [0, 0.48, 0.96]
                : [0, 0.62, 0.25, 0.88];
        return rawRows.map((r, rIdx) => {
            const isLastRow = rIdx === rawRows.length - 1;
            const hasHighKeyword = r.some(t => t.weight >= 1.45);
            const rowEmph = isLastRow || hasHighKeyword;
            const sc = rowEmph ? 1.24 : (rIdx === 0 ? 1.08 : 0.96);
            return {
                tokens: r,
                scales: r.map(() => sc),
                emphasisFlags: r.map(t => isLastRow || t.weight >= 1.45),
                align: 'left',
                indent: indentPattern[rIdx] || 0,
            };
        });
    }

    // Plan the entire group before revealing words: earlier words never reflow.
    // Both preview and WYSIWYG export enter through renderSubtitle above.
    _renderMixedLayout(s, segment, currentTime, videoW, videoH) {
        if (currentTime < segment.start || currentTime >= segment.end) return;
        const text = this._applyTextTransform(segment.edited_text ?? segment.text ?? '', s);
        const timed = getSpeechWritingTokens(segment, text, true);
        let offset = 0;
        const indexed = timed.map(t => {
            const item = { ...t, offset };
            offset += t.text.length;
            return item;
        });
        // Keep Latin words intact; Han characters can reveal individually.
        const matches = [...text.matchAll(/\p{Script=Han}|[^\s\p{Script=Han}]+/gu)];
        const rawTokens = matches.map((m, idx) => {
            const chars = indexed.filter(t => t.offset >= m.index && t.offset < m.index + m[0].length);
            const spoken = chars.find(t => /[\p{L}\p{N}]/u.test(t.text)) || chars[0];
            const lastChar = chars[chars.length - 1] || spoken;
            const rawStr = m[0];
            return {
                text: rawStr,
                clean: rawStr.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').toLowerCase(),
                start: spoken?.start ?? segment.start,
                end: lastChar?.end ?? spoken?.end ?? segment.end,
                index: m.index,
                isCjk: /\p{Script=Han}/u.test(rawStr),
                hasClauseBreak: /[.!?;:,—–…。！？；：，、]["'”’)]*$/u.test(rawStr),
                hasStrongBreak: /[.!?;—。！？；]["'”’)]*$/u.test(rawStr),
                tokenIdx: idx,
            };
        });
        if (!rawTokens.length) return;
        rawTokens.forEach((tok, idx) => {
            tok.weight = this._scoreMixedLayoutToken(tok, idx, rawTokens.length);
        });

        // Smart clause & length-balanced screen groups (no 1-word orphans, respects punctuation)
        const groups = this._partitionMixedLayoutGroups(rawTokens);
        const groupIndex = groups.findIndex((g, i) => {
            const gStart = i === 0 ? Math.min(segment.start, g[0].start) : g[0].start;
            return currentTime >= gStart && (i === groups.length - 1 || currentTime < groups[i + 1][0].start);
        });
        if (groupIndex < 0) return;
        const group = groups[groupIndex];

        const contextIndex = this._contextSegments?.findIndex(seg => seg === segment ||
            (seg.start === segment.start && seg.end === segment.end && seg.text === segment.text)) ?? -1;
        const seed = (contextIndex >= 0 ? contextIndex : [...text].reduce((n, c) => n + c.codePointAt(0), 0)) + groupIndex;
        const mode = this._selectSmartMixedMode(group, s.mixed_layout, seed);

        const ctx = this.ctx;
        const base = Math.max(12, Number(s.fontsize) || 70);
        const family = s.font_family || 'Arimo';
        const font = (size, isEmph = false) => {
            const baseWeight = _resolveFontWeight(s.font_weight, s.bold === false ? 400 : 700, s.bold);
            const weight = isEmph && typeof baseWeight === 'number' ? Math.min(900, baseWeight + 100) : baseWeight;
            return `${s.italic ? 'italic ' : ''}${weight} ${size}px "${family}", ${_resolveGenericFallback(family)}`;
        };

        const rowSpecs = this._buildSmartMixedRows(group, mode);
        const alignPref = String(
            s.text_align || (s.advanced_textbox_enabled ? (s.advanced_textbox_align || s.adv_text_align) : '') || ''
        ).toLowerCase();
        if (alignPref === 'left') {
            rowSpecs.forEach(r => {
                r.align = 'left';
                r.indent = 0;
                r.interleavedZigzag = false;
            });
        } else if (alignPref === 'right') {
            rowSpecs.forEach(r => {
                r.align = 'right';
                r.indent = 0;
                r.interleavedZigzag = false;
            });
        } else if (alignPref === 'smart_left_center') {
            // 智能对齐（搭配智能混排）：主要左对齐 + 重点/冲击短行居中，禁止右对齐与右侧阶梯缩进
            rowSpecs.forEach((r, idx) => {
                r.indent = 0;
                r.interleavedZigzag = false;
                const rowChars = r.tokens.reduce((sum, t) => sum + (t.text?.length || 0), 0);
                const allEmph = Array.isArray(r.emphasisFlags) && r.emphasisFlags.length > 0 && r.emphasisFlags.every(Boolean);
                const isFocalSingle = r.tokens.length === 1 && allEmph && (rowChars <= 9 || (r.scales?.[0] || 1) >= 1.38);
                const isFocusCenter = mode === 'focus' && allEmph;
                if (rowSpecs.length === 1) {
                    r.align = isFocalSingle ? 'center' : 'left';
                } else if (isFocusCenter || (isFocalSingle && idx > 0)) {
                    r.align = 'center';
                } else {
                    r.align = 'left';
                }
            });
            if (rowSpecs.length >= 2 && rowSpecs.every(r => r.align === 'center')) {
                rowSpecs[0].align = 'left';
            }
        }
        const isZigzag4 = rowSpecs.some(r => r.interleavedZigzag);
        const wordGapRatio = 0.16;
        const rowGapRatio = isZigzag4 ? 0.05 : 0.08;
        const mixedRowGap = Number.isFinite(Number(s.line_spacing))
            ? Math.max(-Math.round(base * 0.35), Number(s.line_spacing))
            : (base * rowGapRatio);
        const extraWordGap = Number.isFinite(Number(s.word_spacing))
            ? Math.max(-base * 0.08, Number(s.word_spacing))
            : 0;

        // First pass: measure each row's natural width and height
        const measuredRows = rowSpecs.map(rowSpec => {
            const sizes = rowSpec.scales.map(sc => base * sc);
            const widths = rowSpec.tokens.map((tok, i) => {
                ctx.font = font(sizes[i], rowSpec.emphasisFlags?.[i]);
                return ctx.measureText(tok.text).width;
            });
            const gap = Math.max(2, base * wordGapRatio + extraWordGap);
            const naturalWidth = widths.reduce((a, b) => a + b, 0) + Math.max(0, widths.length - 1) * gap;
            return {
                ...rowSpec,
                sizes,
                widths,
                gap,
                naturalWidth,
                indentPx: (rowSpec.indent || 0) * base,
            };
        });

        // For 4-short-word Left-Right-Left-Right interleaved zigzag:
        // align [词2] and [词4] to a clean right-hand lane based on the left column's actual pixel width
        if (isZigzag4 && measuredRows.length === 4) {
            const leftColMaxW = Math.max(measuredRows[0].naturalWidth, measuredRows[2].naturalWidth);
            const rightColOffset = Math.max(base * 1.05, leftColMaxW * 0.78);
            measuredRows[0].indentPx = 0;
            measuredRows[1].indentPx = rightColOffset;
            measuredRows[2].indentPx = 0;
            measuredRows[3].indentPx = rightColOffset;
        }

        // Second pass: poster width harmonization for centered modes ('stack' & 'focus')
        // Balances big edge/focus lines and compact middle lines so there are no wide empty gaps on the sides
        if ((mode === 'stack' || mode === 'focus') && measuredRows.length >= 2) {
            const maxNaturalW = Math.max(...measuredRows.map(r => r.naturalWidth));
            const avgNaturalW = measuredRows.reduce((sum, r) => sum + r.naturalWidth, 0) / measuredRows.length;
            const refWidth = avgNaturalW * 0.65 + maxNaturalW * 0.35;
            if (refWidth > 1) {
                measuredRows.forEach(r => {
                    if (!r.fitTarget) return;
                    const desiredW = refWidth * r.fitTarget;
                    const rawFactor = desiredW / Math.max(1, r.naturalWidth);
                    const clampedFactor = Math.max(0.76, Math.min(1.36, Math.pow(rawFactor, 0.65)));
                    r.sizes = r.sizes.map(sz => sz * clampedFactor);
                    r.widths = r.tokens.map((tok, i) => {
                        ctx.font = font(r.sizes[i], r.emphasisFlags?.[i]);
                        return ctx.measureText(tok.text).width;
                    });
                    r.naturalWidth = r.widths.reduce((a, b) => a + b, 0) + Math.max(0, r.widths.length - 1) * r.gap;
                });
            }
        }

        // Third pass: compute final coordinates (x, y) for each token item
        let blockWidth = 0;
        measuredRows.forEach(r => {
            blockWidth = Math.max(blockWidth, r.indentPx + r.naturalWidth);
        });

        const items = [];
        let cursorY = 0;
        measuredRows.forEach((r, rIdx) => {
            const maxRowFont = Math.max(...r.sizes);
            const rowHeight = maxRowFont * (isZigzag4 ? 1.04 : 1.07);
            let cursorX = r.align === 'center'
                ? (blockWidth - r.naturalWidth) / 2
                : r.align === 'right'
                    ? (blockWidth - r.naturalWidth)
                    : r.indentPx;
            const rowStart = r.tokens[0]?.start ?? group.start;

            r.tokens.forEach((tok, i) => {
                const sz = r.sizes[i];
                const w = r.widths[i];
                const isEmph = Boolean(r.emphasisFlags?.[i]);
                items.push({
                    ...tok,
                    rowIndex: rIdx,
                    rowStart,
                    wordIndex: items.length,
                    x: cursorX,
                    // Baseline-align mixed sizes within the same row
                    y: cursorY + (maxRowFont - sz) * 0.88,
                    size: sz,
                    width: w,
                    height: sz * 1.12,
                    isEmphasis: isEmph,
                });
                cursorX += w + r.gap;
            });

            cursorY += rowHeight + (rIdx < measuredRows.length - 1 ? mixedRowGap : 0);
        });

        const totalHeight = Math.max(1, cursorY);
        const availableW = videoW * Math.max(0.2, Math.min(0.95, (Number(s.wrap_width_percent) || 80) / 100));
        const availableH = videoH * 0.65;
        const scale = Math.min(1.08, availableW / Math.max(1, blockWidth), availableH / totalHeight);
        const cx = (Number(s.pos_x ?? 0.5) <= 1 ? Number(s.pos_x ?? 0.5) * videoW : Number(s.pos_x));
        const cy = (Number(s.pos_y ?? 0.48) <= 1 ? Number(s.pos_y ?? 0.48) * videoH : Number(s.pos_y));

        const { textColor: mixedTextColor, highColor: mixedHighColor, highlightEnabled: mixedHighlightEnabled } =
            this._resolveTextAndHighlightColors(s, { defaultText: '#FFFFFF', defaultHigh: '#FFD700' });
        const useHighlightColor = Boolean(
            mixedHighlightEnabled &&
            mixedHighColor &&
            String(mixedHighColor).trim().toLowerCase() !== String(mixedTextColor).trim().toLowerCase()
        );

        const anim = (typeof ReelsAnimEngine !== 'undefined' ? ReelsAnimEngine : (typeof window !== 'undefined' ? window.ReelsAnimEngine : null));
        const animInType = String(s.anim_in_type || 'none').trim() || 'none';
        const animOutType = String(s.anim_out_type || 'none').trim() || 'none';
        const inDur = Math.max(0.08, Number(s.anim_in_duration) || 0.28);
        const outDur = Math.max(0, Number(s.anim_out_duration) || 0.25);
        const groupDur = Math.max(0.01, group.end - group.start);
        const dtToEnd = group.end - currentTime;

        // Group-level exit animation (preserves layout while fading/sliding/shrinking out at group end)
        let groupOutAlpha = 1;
        let groupOutScale = 1;
        let groupOutDx = 0;
        let groupOutDy = 0;
        const effectiveOutDur = Math.min(outDur, groupDur * 0.45);
        if (animOutType !== 'none' && effectiveOutDur > 0 && dtToEnd >= 0 && dtToEnd < effectiveOutDur) {
            const rawOut = Math.max(0, Math.min(1, dtToEnd / effectiveOutDur));
            const easeOutProg = rawOut * rawOut * (3 - 2 * rawOut);
            const exitProg = 1 - easeOutProg;
            groupOutAlpha = Math.max(0.02, easeOutProg);
            if (animOutType === 'pop') {
                groupOutScale = Math.max(0.18, 0.25 + 0.75 * easeOutProg);
            } else if (animOutType === 'slide_up') {
                groupOutDy = -exitProg * (base * 0.45);
            } else if (animOutType === 'slide_down') {
                groupOutDy = exitProg * (base * 0.45);
            } else if (animOutType === 'slide_left') {
                groupOutDx = -exitProg * (base * 0.55);
            } else if (animOutType === 'slide_right') {
                groupOutDx = exitProg * (base * 0.55);
            }
        }

        const isCharAnim = [
            'char_float_up',
            'char_pop_elastic',
            'char_wave',
            'char_drop_bounce',
            'char_squash_bounce',
            'char_center_spread',
        ].includes(animInType);

        ctx.save();
        ctx.translate(cx + groupOutDx, cy + groupOutDy);
        ctx.rotate((Number(s.rotation) || 0) * Math.PI / 180);
        ctx.scale(scale * groupOutScale, scale * groupOutScale);
        ctx.translate(-blockWidth / 2, -totalHeight / 2);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        const baseAlpha = Number(s.opacity_text_global ?? 1);
        ctx.globalAlpha *= baseAlpha * groupOutAlpha;

        const isMixedBoxWipe = Boolean(s.box_wipe_enabled || animInType === 'box_wipe');
        if (s.use_box || isMixedBoxWipe) {
            const padX = Number.isFinite(Number(s.box_padding_x)) ? Number(s.box_padding_x) : 14;
            const padY = Number.isFinite(Number(s.box_padding_y)) ? Number(s.box_padding_y) : 8;
            const bgAlpha = Math.max(0, Math.min(1, Number(s.opacity_bg ?? 200) / 255));
            const bgRad = Math.max(0, Number(s.box_radius ?? 0));
            const rowBoxes = [];
            const rowWidths = [];
            const backingLines = [];
            for (let rIdx = 0; rIdx < measuredRows.length; rIdx++) {
                const rowItems = items.filter(it => it.rowIndex === rIdx);
                if (!rowItems.length) continue;
                const minX = Math.min(...rowItems.map(it => it.x));
                const maxX = Math.max(...rowItems.map(it => it.x + it.width));
                const minY = Math.min(...rowItems.map(it => it.y));
                const maxY = Math.max(...rowItems.map(it => it.y + it.height));
                const rawW = Math.max(1, maxX - minX);
                const rawH = Math.max(1, maxY - minY);
                const boxX = minX - padX;
                const boxY = minY - padY * 0.5;
                const w = rawW + padX * 2;
                rowWidths.push(w);
                rowBoxes.push({ x: boxX, y: boxY, w, h: rawH + padY });
                backingLines.push({
                    text: rowItems.map(it => it.text).join(' '),
                    x: minX,
                    y: minY,
                    w: rawW,
                    h: rawH,
                    fontSize: Math.max(...rowItems.map(it => it.size || base)),
                    lineIndex: rIdx,
                });
            }
            const brushEngine = (typeof window !== 'undefined' && (window.ReelsBrushEngine || window.ReelsOverlay?.ReelsBrushEngine))
                || (typeof globalThis !== 'undefined' && (globalThis.ReelsBrushEngine || globalThis.ReelsOverlay?.ReelsBrushEngine));
            const bStyle = s.box_brush_style;
            const isTextBacking = !isMixedBoxWipe && Boolean(brushEngine && typeof brushEngine.isTextBackingStyle === 'function' && brushEngine.isTextBackingStyle(bStyle));
            if (isTextBacking && backingLines.length > 0) {
                ctx.save();
                ctx.globalAlpha *= bgAlpha;
                brushEngine.drawTextCutoutBacking(ctx, backingLines, {
                    style: bStyle,
                    color: s.color_bg || '#F6F0E4',
                    opacity: 1,
                    colormode: s.box_brush_color_mode || 'original',
                    padX,
                    padY,
                    padTop: padY,
                    padBottom: padY,
                    time: Number(currentTime) || 0,
                });
                ctx.restore();
            } else {
                const wipedRowWidths = (isMixedBoxWipe && anim && typeof anim.computeBoxWipeLineWidths === 'function')
                    ? anim.computeBoxWipeLineWidths(currentTime, group.start, group.end, rowWidths)
                    : rowWidths;
                ctx.save();
                ctx.globalAlpha *= bgAlpha;
                ctx.fillStyle = s.color_bg || '#000000';
                const mixedBoxBorderW = Math.max(0, Number(s.box_border_width) || 0);
                for (let bi = 0; bi < rowBoxes.length; bi++) {
                    const rb = rowBoxes[bi];
                    const drawW = wipedRowWidths[bi] || 0;
                    if (drawW <= 0.5) continue;
                    if (bgRad > 0) {
                        this._roundRect(ctx, rb.x, rb.y, drawW, rb.h, Math.min(bgRad, drawW / 2, rb.h / 2));
                        ctx.fill();
                        if (mixedBoxBorderW > 0) {
                            ctx.save();
                            ctx.globalAlpha = baseAlpha * groupOutAlpha;
                            ctx.strokeStyle = s.box_border_color || '#FFE600';
                            ctx.lineWidth = mixedBoxBorderW;
                            ctx.lineJoin = 'round';
                            ctx.stroke();
                            ctx.restore();
                        }
                    } else {
                        ctx.fillRect(rb.x, rb.y, drawW, rb.h);
                        if (mixedBoxBorderW > 0) {
                            ctx.save();
                            ctx.globalAlpha = baseAlpha * groupOutAlpha;
                            ctx.strokeStyle = s.box_border_color || '#FFE600';
                            ctx.lineWidth = mixedBoxBorderW;
                            ctx.lineJoin = 'round';
                            ctx.strokeRect(rb.x, rb.y, drawW, rb.h);
                            ctx.restore();
                        }
                    }
                }
                ctx.restore();
            }
        }

        // Resolve active spoken word index across the group (bridging inter-word silence/space gaps)
        let activeSpokenIdx = items.findIndex(it => currentTime >= it.start && currentTime < it.end);
        if (activeSpokenIdx < 0) {
            for (let k = items.length - 1; k >= 0; k--) {
                if (currentTime >= items[k].start - 1e-6) {
                    activeSpokenIdx = k;
                    break;
                }
            }
            if (activeSpokenIdx < 0 && items.length > 0) {
                activeSpokenIdx = 0;
            }
        }

        for (const item of items) {
            if (s.only_show_active_word && item.wordIndex !== activeSpokenIdx) {
                continue;
            }

            let triggerStart = (groupIndex === 0 && item.wordIndex === 0)
                ? Math.min(segment.start, item.start)
                : item.start;
            if ((animInType === 'box_wipe' || s.box_wipe_enabled) && !s.hide_until_spoken) {
                triggerStart = groupIndex === 0 ? Math.min(segment.start, group.start) : group.start;
            } else if (animInType === 'bullet_reveal') {
                triggerStart = (groupIndex === 0 && item.rowIndex === 0)
                    ? Math.min(segment.start, item.rowStart ?? item.start)
                    : (item.rowStart ?? item.start);
            } else if (animInType === 'metronome') {
                const bpm = Math.max(30, Number(s.metronome_bpm) || 120);
                triggerStart = group.start + item.wordIndex * (60 / bpm);
            }

            let isUnreadMetronome = false;
            let isUnreadSemiTransparent = false;
            if (currentTime < triggerStart) {
                if (animInType === 'metronome') {
                    const unreadOp = Math.max(0, Math.min(1, Number(s.metro_unread_opacity ?? 0) / 255));
                    if (unreadOp <= 0.01) continue;
                    isUnreadMetronome = true;
                } else if (s.hide_until_spoken && Number(s.unread_opacity ?? 0) > 0) {
                    isUnreadSemiTransparent = true;
                } else {
                    continue;
                }
            }

            const elapsed = Math.max(0, currentTime - triggerStart);
            const sizeRatio = item.size / Math.max(24, base);
            let wordScaleX = 1;
            let wordScaleY = 1;
            let wordAlpha = 1;
            let offsetX = 0;
            let offsetY = 0;
            let rotateDeg = 0;
            let blurPx = 0;
            let flashIntensity = 0;

            if (isUnreadMetronome) {
                wordAlpha = Math.max(0, Math.min(1, Number(s.metro_unread_opacity ?? 0) / 255));
            } else if (isUnreadSemiTransparent) {
                wordAlpha = Math.max(0, Math.min(1, Number(s.unread_opacity ?? 0) / 100));
            } else if (animInType === 'none') {
                const popDur = 0.12;
                if (elapsed < popDur) {
                    const t = elapsed / popDur;
                    const easeOut = 1 - Math.pow(1 - t, 3);
                    const overshoot = item.isEmphasis ? Math.sin(t * Math.PI) * 0.06 : 0;
                    const sc = (item.isEmphasis ? 0.84 : 0.90) + (1 - (item.isEmphasis ? 0.84 : 0.90)) * easeOut + overshoot;
                    wordScaleX = sc;
                    wordScaleY = sc;
                    wordAlpha = 0.45 + 0.55 * easeOut;
                    offsetY = (1 - easeOut) * (base * 0.08);
                }
            } else if (animInType === 'fade') {
                if (elapsed < inDur) {
                    const t = elapsed / inDur;
                    const easeOut = 1 - Math.pow(1 - t, 3);
                    wordAlpha = Math.max(0.05, easeOut);
                    offsetY = (1 - easeOut) * (item.size * 0.06);
                }
            } else if (animInType.startsWith('slide_')) {
                if (elapsed < inDur) {
                    const t = elapsed / inDur;
                    const easeOut = 1 - Math.pow(1 - t, 3);
                    const rem = 1 - easeOut;
                    const dist = Math.max(22, item.size * 0.52);
                    if (animInType === 'slide_up') offsetY = rem * dist;
                    else if (animInType === 'slide_down') offsetY = -rem * dist;
                    else if (animInType === 'slide_left') offsetX = rem * dist;
                    else if (animInType === 'slide_right') offsetX = -rem * dist;
                    wordAlpha = Math.min(1, 0.15 + 0.85 * (1 - Math.pow(1 - t, 2)));
                }
            } else if (animInType === 'pop') {
                if (elapsed < inDur) {
                    const t = elapsed / inDur;
                    const c1 = 1.70158 + (item.isEmphasis ? 0.45 : 0);
                    const c3 = c1 + 1;
                    const easeBack = 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
                    const sc = Math.max(0.12, 0.18 + 0.82 * easeBack);
                    wordScaleX = sc;
                    wordScaleY = sc;
                    wordAlpha = Math.min(1, t * 2.6);
                }
            } else if (animInType === 'word_pop_random' || animInType === 'word_pop_random_pulse') {
                const popDur = Math.max(0.08, Number(s.word_pop_random_duration || s.word_pop_random_pulse_duration || inDur) || 0.22);
                const readOpacity = Math.max(0.1, Math.min(1, Number(s.word_pop_random_read_opacity ?? 1.0)));
                wordAlpha = readOpacity;
                if (elapsed < popDur) {
                    const minS = Math.max(1.06, Number(s.word_pop_random_pulse_min_scale || 1.10));
                    const maxS = Math.max(minS, Math.min(1.48, Number(s.word_pop_random_pulse_max_scale || s.word_pop_random_max_scale || 1.36)));
                    const key = (item.wordIndex + 1) * 12.9898 + group.start * 78.233 + item.start * 37.719;
                    const rand = Math.abs((Math.sin(key) * 43758.5453) % 1);
                    const peak = (minS + (maxS - minS) * rand) * (item.isEmphasis ? 1.05 : 1.0);
                    const inHalf = popDur * 0.45;
                    let sc = 1;
                    if (elapsed <= inHalf) {
                        const p = elapsed / Math.max(0.001, inHalf);
                        const c1 = 1.70158, c3 = c1 + 1;
                        const eb = 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
                        sc = 0.68 + (peak - 0.68) * eb;
                    } else {
                        const p = (elapsed - inHalf) / Math.max(0.001, popDur - inHalf);
                        const ec = 1 - Math.pow(1 - p, 3);
                        sc = peak - (peak - 1) * ec;
                    }
                    wordScaleX = sc;
                    wordScaleY = sc;
                }
            } else if (animInType === 'char_bounce') {
                const bounceDur = Math.max(0.18, inDur);
                const bounceH = (Number(s.char_bounce_height) || 20) * sizeRatio;
                if (elapsed < bounceDur) {
                    const t = elapsed / bounceDur;
                    offsetY = -bounceH * Math.sin(Math.PI * t) * (1 - 0.25 * t);
                    wordAlpha = Math.min(1, 0.25 + t * 2.2);
                }
            } else if (animInType === 'letter_jump') {
                const jumpDur = Math.max(0.12, Math.min(Number(s.letter_jump_duration) || inDur || 0.24, Math.max(0.16, item.end - item.start)));
                const jumpScale = Math.max(1.08, Math.min(2.2, Number(s.letter_jump_scale) || 1.35));
                if (elapsed < jumpDur) {
                    const half = jumpDur / 2;
                    const sc = elapsed < half
                        ? 1 + (jumpScale - 1) * (1 - Math.pow(1 - elapsed / half, 3))
                        : jumpScale - (jumpScale - 1) * (1 - Math.pow(1 - (elapsed - half) / half, 3));
                    wordScaleX = sc;
                    wordScaleY = sc;
                }
            } else if (animInType === 'floating') {
                const enterDur = Math.min(0.18, inDur);
                if (elapsed < enterDur) {
                    const t = elapsed / enterDur;
                    const easeOut = 1 - Math.pow(1 - t, 3);
                    wordAlpha = 0.35 + 0.65 * easeOut;
                    offsetY += (1 - easeOut) * (item.size * 0.12);
                }
                const amp = (Number(s.floating_amplitude) || 8) * sizeRatio * 0.65;
                const period = Math.max(0.4, Number(s.floating_period) || 2.0);
                offsetY += amp * Math.sin((2 * Math.PI * (currentTime - group.start)) / period + item.rowIndex * 0.9 + item.wordIndex * 0.45);
            } else if (animInType === 'bullet_reveal') {
                if (elapsed < inDur) {
                    const t = elapsed / inDur;
                    const easeOut = 1 - Math.pow(1 - t, 3);
                    offsetY = (1 - easeOut) * (item.size * 0.34);
                    wordAlpha = Math.max(0.05, easeOut);
                }
            } else if (animInType === 'flash_highlight') {
                const flashDur = Math.max(0.12, Number(s.flash_duration) || inDur * 0.65 || 0.16);
                if (elapsed < flashDur) {
                    flashIntensity = 1 - elapsed / flashDur;
                    const sc = 1 + 0.10 * flashIntensity;
                    wordScaleX = sc;
                    wordScaleY = sc;
                }
            } else if (animInType === 'holy_glow') {
                if (elapsed < inDur) {
                    const t = elapsed / inDur;
                    const easeOut = 1 - Math.pow(1 - t, 3);
                    wordAlpha = 0.35 + 0.65 * easeOut;
                    offsetY = (1 - easeOut) * (item.size * 0.08);
                }
            } else if (animInType === 'blur_sharp') {
                if (elapsed < inDur) {
                    const t = elapsed / inDur;
                    const easeOut = 1 - Math.pow(1 - t, 3);
                    const maxBlur = Math.max(2, Number(s.blur_sharp_max) || 18);
                    blurPx = Math.round(maxBlur * (1 - easeOut));
                    wordAlpha = 0.25 + 0.75 * easeOut;
                }
            } else if (animInType === 'typewriter') {
                const stampDur = Math.min(0.08, inDur * 0.5);
                if (elapsed < stampDur) {
                    const t = elapsed / Math.max(0.01, stampDur);
                    const sc = 0.92 + 0.08 * t;
                    wordScaleX = sc;
                    wordScaleY = sc;
                }
            } else if (animInType === 'scatter_pop' || animInType === 'word_random_position') {
                if (elapsed < inDur) {
                    const t = elapsed / inDur;
                    const c1 = 1.70158, c3 = c1 + 1;
                    const easeBack = 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
                    const sc = Math.max(0.15, 0.22 + 0.78 * easeBack);
                    wordScaleX = sc;
                    wordScaleY = sc;
                    rotateDeg = (1 - easeBack) * ((item.wordIndex % 2 === 0 ? -1 : 1) * 7);
                    wordAlpha = Math.min(1, t * 2.5);
                }
            }

            const isCurrentSpoken = item.wordIndex === activeSpokenIdx;
            const isHighlightedSpoken = activeSpokenIdx >= 0 && (
                s.highlight_cumulative ? item.wordIndex <= activeSpokenIdx : isCurrentSpoken
            );
            if (s.highlight_scale_enabled && isCurrentSpoken && !isUnreadMetronome && !isUnreadSemiTransparent) {
                const hlZoom = Math.max(0.5, Math.min(3.0, (Number(s.highlight_scale) || 125) / 100));
                wordScaleX *= hlZoom;
                wordScaleY *= hlZoom;
            }
            const mixedPhLineColors = s.ph_line_colors
                ? String(s.ph_line_colors).split(',').map(v => v.trim()).filter(Boolean)
                : null;
            const rowBaseColor = (mixedPhLineColors && mixedPhLineColors.length > 0)
                ? (mixedPhLineColors[Math.min(item.rowIndex || 0, mixedPhLineColors.length - 1)] || mixedTextColor)
                : mixedTextColor;
            const divineMixed = this._resolvePhDivineWordMatch(item.text, s);
            let wordColor = (useHighlightColor && isHighlightedSpoken)
                ? mixedHighColor
                : (divineMixed.matched ? divineMixed.color : rowBaseColor);
            if (animInType === 'metronome') {
                wordColor = isUnreadMetronome
                    ? (s.metro_unread_color || '#808080')
                    : ((useHighlightColor && isHighlightedSpoken) ? mixedHighColor : (s.metro_read_color || rowBaseColor));
            } else if (flashIntensity > 0.35 && s.flash_color) {
                wordColor = s.flash_color;
            }

            ctx.save();
            const centerX = item.x + item.width / 2;
            const centerY = item.y + item.height / 2;
            ctx.translate(centerX + offsetX, centerY + offsetY);
            if (Math.abs(rotateDeg) > 0.01) {
                ctx.rotate((rotateDeg * Math.PI) / 180);
            }
            ctx.scale(wordScaleX, wordScaleY);
            ctx.translate(-centerX, -centerY);
            ctx.globalAlpha *= wordAlpha;
            if (blurPx > 0 && 'filter' in ctx) {
                ctx.filter = `blur(${blurPx}px)`;
            }
            ctx.font = font(item.size, item.isEmphasis);

            if (s.ph_alternating_glass_chip && (item.wordIndex % 2 === 1) && typeof this._roundRect === 'function') {
                const chipPadX = Math.max(10, item.size * 0.22);
                const chipPadY = Math.max(5, item.size * 0.10);
                const [gr, gg, gb] = this._parseColor(s.color_bg || '#FFFBEB');
                const chipOp = Math.max(0.22, Math.min(0.95, Number(s.opacity_bg ?? 120) / 255));
                ctx.save();
                ctx.shadowColor = `rgba(${gr}, ${gg}, ${gb}, 0.52)`;
                ctx.shadowBlur = 16;
                this._roundRect(ctx, item.x - chipPadX, item.y - chipPadY * 0.6, item.width + chipPadX * 2, item.height + chipPadY * 1.2, Number(s.box_radius) || 14);
                ctx.fillStyle = `rgba(${gr}, ${gg}, ${gb}, ${chipOp.toFixed(3)})`;
                ctx.fill();
                ctx.shadowBlur = 0;
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
                ctx.lineWidth = 2;
                ctx.stroke();
                ctx.restore();
            }

            // Optional dynamic word box when enabled
            if (isCurrentSpoken && s.dynamic_box) {
                const basePad = Number(s.high_padding ?? 6);
                this._drawDynamicHighlightBox(ctx, s, {
                    x: item.x,
                    y: item.y,
                    w: item.width,
                    h: item.height,
                }, {
                    defaultPad: 6,
                    padY: (Number.isFinite(basePad) ? basePad : 6) * 0.4,
                    sizeRatio,
                    wordStart: item.start,
                    wordEnd: item.end,
                    currentTime,
                });
            }

            // Optional Holy Glow halo
            if (animInType === 'holy_glow' && typeof ctx.strokeText === 'function') {
                const glowRadius = Math.max(1, Math.min(16, Math.round((Number(s.holy_glow_radius) || 6) * sizeRatio)));
                const glowColor = s.holy_glow_color || '#FFFFAA';
                const pulse = 0.65 + 0.35 * Math.sin((2 * Math.PI * (currentTime - group.start)) / Math.max(0.3, Number(s.holy_glow_period) || 3.0));
                ctx.save();
                for (let gr = glowRadius; gr > 0; gr--) {
                    const ga = (80 * pulse * (gr / glowRadius) * 0.5) / 255;
                    ctx.globalAlpha *= Math.max(0.05, ga);
                    ctx.strokeStyle = glowColor;
                    ctx.lineWidth = gr * 2;
                    ctx.lineJoin = 'round';
                    ctx.strokeText(item.text, item.x, item.y);
                }
                ctx.restore();
            }

            // Per-character entrance animations while active, settling to whole-word draw once complete
            const chars = isCharAnim ? Array.from(item.text) : null;
            const charDur = Math.max(0.06, Number(s.char_anim_duration) || 0.24);
            const charStagger = Math.max(0.005, Number(s.char_anim_stagger) || 0.035);
            const charIntensity = Math.max(0.2, Number(s.char_anim_intensity) || 1.0);
            const totalCharWindow = chars
                ? Math.max(0, chars.length - 1) * charStagger + charDur * (animInType === 'char_wave' ? 1.6 : 1.0)
                : 0;

            if (isCharAnim && chars && chars.length > 1 && (elapsed < totalCharWindow || animInType === 'char_mist_blur_dissolve')) {
                let charX = item.x;
                for (let ci = 0; ci < chars.length; ci++) {
                    const ch = chars[ci];
                    const chW = ctx.measureText(ch).width;
                    const tf = anim && typeof anim.computeCharAnimTransform === 'function'
                        ? anim.computeCharAnimTransform(animInType, currentTime, ci, chars.length, triggerStart, item.end, {
                            intensity: charIntensity,
                            duration: charDur,
                            stagger: charStagger,
                            fontSize: item.size,
                        })
                        : { dx: 0, dy: 0, scaleX: 1, scaleY: 1, alpha: 1 };
                    if (tf.alpha > 0.005) {
                        ctx.save();
                        ctx.globalAlpha *= tf.alpha;
                        const chCx = charX + chW / 2;
                        const chCy = item.y + item.height / 2;
                        if (tf.dx !== 0 || tf.dy !== 0) {
                            ctx.translate(tf.dx, tf.dy);
                        }
                        if (Math.abs(tf.scaleX - 1) > 0.001 || Math.abs(tf.scaleY - 1) > 0.001) {
                            ctx.translate(chCx, chCy);
                            ctx.scale(tf.scaleX, tf.scaleY);
                            ctx.translate(-chCx, -chCy);
                        }
                        if (tf.blurPx > 0.2) {
                            const prevFilter = ctx.filter || 'none';
                            ctx.filter = (prevFilter !== 'none' ? `${prevFilter} ` : '') + `blur(${tf.blurPx.toFixed(1)}px)`;
                        }
                        this._drawWord(ctx, ch, charX, item.y, wordColor,
                            !!s.use_stroke, s.color_outline || '#000000', Number(s.border_width) || 0, 1,
                            Number(s.shadow_blur) || 0, Number(s.shadow_offset_x) || 0, Number(s.shadow_offset_y) || 0,
                            s.color_shadow || '#000000', Number(s.opacity_shadow ?? 210) / 255, 0, s);
                        ctx.restore();
                    }
                    charX += chW;
                }
            } else if (animInType === 'typewriter' && s.typewriter_reveal_type === 'char') {
                const twChars = Array.from(item.text);
                const revealWin = Math.max(0.08, Math.min(inDur, Math.max(0.12, (item.end - item.start) * 0.85)));
                const revealedCount = elapsed >= revealWin
                    ? twChars.length
                    : Math.max(1, Math.min(twChars.length, Math.floor((elapsed / revealWin) * twChars.length) + 1));
                const revealedText = twChars.slice(0, revealedCount).join('');
                this._drawWord(ctx, revealedText, item.x, item.y, wordColor,
                    !!s.use_stroke, s.color_outline || '#000000', Number(s.border_width) || 0, 1,
                    Number(s.shadow_blur) || 0, Number(s.shadow_offset_x) || 0, Number(s.shadow_offset_y) || 0,
                    s.color_shadow || '#000000', Number(s.opacity_shadow ?? 210) / 255, 0, s);
            } else {
                this._drawWord(ctx, item.text, item.x, item.y, wordColor,
                    !!s.use_stroke, s.color_outline || '#000000', Number(s.border_width) || 0, 1,
                    Number(s.shadow_blur) || 0, Number(s.shadow_offset_x) || 0, Number(s.shadow_offset_y) || 0,
                    s.color_shadow || '#000000', Number(s.opacity_shadow ?? 210) / 255, 0, s);
            }
            ctx.restore();
        }
        ctx.restore();
    }

    renderKineticGlowBackdrop(style, videoW, videoH) {
        const s = style || {};
        const ctx = this.ctx;
        const clamp01 = (v) => Math.max(0, Math.min(1, v));
        const cx = (typeof s.pos_x === 'number' && s.pos_x <= 1)
            ? s.pos_x * videoW : (Number(s.pos_x) || videoW * 0.5);
        const cy = (typeof s.pos_y === 'number' && s.pos_y <= 1)
            ? s.pos_y * videoH : (Number(s.pos_y) || videoH * 0.40);

        const glowColor = (s.ambient_glow_enabled && s.ambient_glow_color)
            ? s.ambient_glow_color
            : (s.kinetic_glow_color || s.holy_glow_color || '#E7FF00');
        const [glowR, glowG, glowB] = this._parseColor(glowColor);

        ctx.save();
        const dimOpacity = clamp01(Number(
            (s.ambient_lighting_enabled && s.ambient_dark_center_opacity !== undefined)
                ? s.ambient_dark_center_opacity
                : (s.kinetic_background_dim ?? 0)
        ));
        if (dimOpacity > 0.001) {
            const darkColor = (s.ambient_lighting_enabled && s.ambient_dark_color) ? s.ambient_dark_color : '#000000';
            const [dR, dG, dB] = this._parseColor(darkColor);
            ctx.fillStyle = `rgba(${dR},${dG},${dB},${dimOpacity})`;
            ctx.fillRect(0, 0, videoW, videoH);
        }

        const tintOpacity = clamp01(Number(s.kinetic_tint_opacity ?? 0));
        if (tintOpacity > 0.001) {
            const tR = Math.round(glowR * 0.51);
            const tG = Math.round(glowG * 0.42);
            const tB = Math.round(glowB * 0.48);
            ctx.fillStyle = `rgba(${tR},${tG},${tB},${tintOpacity})`;
            ctx.fillRect(0, 0, videoW, videoH);
        }

        const vignetteStrength = clamp01(Number(
            (s.ambient_lighting_enabled && s.ambient_dark_opacity !== undefined)
                ? s.ambient_dark_opacity
                : (s.kinetic_vignette_strength ?? 0)
        ));
        if (vignetteStrength > 0.001) {
            const vignetteRadiusFactor = Math.max(0.25, Math.min(1.5, Number(
                (s.ambient_lighting_enabled && s.ambient_dark_radius !== undefined)
                    ? s.ambient_dark_radius
                    : (s.kinetic_vignette_radius ?? 0.62)
            )));
            const vignetteRadius = Math.max(videoW, videoH) * vignetteRadiusFactor;
            const vignette = ctx.createRadialGradient(cx, cy, Math.min(videoW, videoH) * 0.10, cx, cy, vignetteRadius);
            vignette.addColorStop(0, 'rgba(0,0,0,0)');
            vignette.addColorStop(0.46, `rgba(0,0,0,${vignetteStrength * 0.20})`);
            vignette.addColorStop(1, `rgba(0,0,0,${vignetteStrength})`);
            ctx.fillStyle = vignette;
            ctx.fillRect(0, 0, videoW, videoH);
        }

        const rawSpotlightOpacity = clamp01(Number(
            (s.ambient_glow_enabled && s.ambient_glow_opacity !== undefined)
                ? s.ambient_glow_opacity
                : (s.kinetic_spotlight_opacity ?? 0.24)
        ));
        if (rawSpotlightOpacity > 0.001) {
            const spotlightRadius = (s.ambient_glow_enabled && Number(s.ambient_glow_radius) > 0)
                ? Math.max(80, Math.min(900, Number(s.ambient_glow_radius)))
                : Math.min(videoW, videoH) * 0.34;
            const radiusTaper = spotlightRadius > 320
                ? Math.max(0.68, 1 - (spotlightRadius - 320) / 1400)
                : 1.0;
            const spotlightOpacity = s.ambient_glow_enabled
                ? Math.min(0.48, rawSpotlightOpacity * 0.56 * radiusTaper)
                : Math.min(0.52, rawSpotlightOpacity);
            ctx.save();
            ctx.globalCompositeOperation = 'screen';
            const spotlight = ctx.createRadialGradient(cx, cy, 0, cx, cy, spotlightRadius);
            spotlight.addColorStop(0, `rgba(${glowR},${glowG},${glowB},${spotlightOpacity.toFixed(3)})`);
            spotlight.addColorStop(0.38, `rgba(${glowR},${glowG},${glowB},${(spotlightOpacity * 0.44).toFixed(3)})`);
            spotlight.addColorStop(0.72, `rgba(${glowR},${glowG},${glowB},${(spotlightOpacity * 0.12).toFixed(3)})`);
            spotlight.addColorStop(1, `rgba(${glowR},${glowG},${glowB},0)`);
            ctx.fillStyle = spotlight;
            ctx.fillRect(0, 0, videoW, videoH);
            ctx.restore();
        }
        ctx.restore();
    }

    _renderKineticGlowStack(s, segment, currentTime, videoW, videoH) {
        const segStart = Number(segment.start) || 0;
        const segEnd = Number(segment.end) || segStart;
        if (currentTime < segStart || currentTime > segEnd) return;

        const words = this._getTimedWords(segment).map(w => ({
            ...w,
            word: this._applyTextTransform(w.word || '', s),
        }));
        if (!words.length) return;

        let activeIdx = -1;
        for (let i = 0; i < words.length; i++) {
            if (currentTime >= words[i].start) activeIdx = i;
            else break;
        }
        if (activeIdx < 0) activeIdx = 0;

        const ctx = this.ctx;
        const clamp01 = (v) => Math.max(0, Math.min(1, v));
        const maxGroupWords = Math.max(2, Math.min(6, parseInt(s.kinetic_group_words, 10) || 4));
        let groupStart = 0;
        let wordsInGroup = 0;
        for (let i = 0; i < activeIdx; i++) {
            wordsInGroup++;
            const endsPhrase = /[.!?;:，。！？；：]$/.test(words[i].word || '');
            if (endsPhrase || wordsInGroup >= maxGroupWords) {
                groupStart = i + 1;
                wordsInGroup = 0;
            }
        }

        const visible = [];
        for (let i = groupStart; i <= activeIdx; i++) {
            visible.push({ ...words[i], globalIndex: i });
        }
        if (!visible.length) return;

        const cx = (typeof s.pos_x === 'number' && s.pos_x <= 1)
            ? s.pos_x * videoW : (Number(s.pos_x) || videoW * 0.5);
        const cy = (typeof s.pos_y === 'number' && s.pos_y <= 1)
            ? s.pos_y * videoH : (Number(s.pos_y) || videoH * 0.40);

        const segIn = clamp01((currentTime - segStart) / 0.12);
        const segOut = clamp01((segEnd - currentTime) / 0.18);
        const overallAlpha = Math.min(segIn, segOut);
        const groupIntro = clamp01((currentTime - words[groupStart].start) / 0.12);

        const kineticDimVal = Number(s.kinetic_background_dim ?? 0);
        if (groupStart > 0 && groupIntro < 1 && kineticDimVal > 0.001) {
            ctx.save();
            ctx.fillStyle = `rgba(0,0,0,${(1 - groupIntro) * 0.72 * Math.min(1, kineticDimVal / 0.68)})`;
            ctx.fillRect(0, 0, videoW, videoH);
            ctx.restore();
        }

        const fontFamily = s.font_family || 'Playfair Display';
        const fallbackFamily = _resolveGenericFallback(fontFamily);
        const fontWeight = _resolveFontWeight(s.font_weight, 800, s.bold);
        const italic = !!s.italic;
        const baseSize = Math.max(22, Number(s.fontsize) || 92);
        const minScale = Number(s.kinetic_scale_min ?? 0.62);
        const maxScale = Math.max(minScale, Number(s.kinetic_scale_max ?? 1.34));
        const maxTextWidth = Math.max(80, videoW * (Number(s.wrap_width_percent ?? 76) / 100));
        const popDuration = Math.max(0.06, Number(s.kinetic_pop_duration ?? 0.22));
        const oldOpacity = clamp01(Number(s.kinetic_old_word_opacity ?? 0.92));
        const letterSpacing = Number(s.letter_spacing) || 0;
        const lineGap = Math.max(-baseSize * 0.45, Math.max(0, Number(s.kinetic_line_gap ?? 0.08)) * baseSize + (Number.isFinite(Number(s.line_spacing)) ? Number(s.line_spacing) : 0));
        const rawGlowBlur = s.kinetic_glow_blur !== undefined
            ? Number(s.kinetic_glow_blur)
            : (s.holy_glow_radius !== undefined ? Number(s.holy_glow_radius) : 38);
        const glowBlur = Math.max(0, Number.isFinite(rawGlowBlur) ? rawGlowBlur : 38);
        const glowColor = (s.ambient_glow_enabled && s.ambient_glow_color)
            ? s.ambient_glow_color
            : (s.kinetic_glow_color || s.holy_glow_color || '#E7FF00');
        const { textColor: baseTextColor, highColor: resolvedActiveColor, highlightEnabled } =
            this._resolveTextAndHighlightColors(s, { defaultText: '#FFFDF2', defaultHigh: '' });
        const activeTextColor = resolvedActiveColor || baseTextColor;
        const useStroke = Boolean(s.use_stroke);
        const outlineColor = s.color_outline || '#000000';
        const borderW = useStroke ? (Number(s.border_width) || 0) : 0;
        const outlineAlpha = (s.opacity_outline ?? 255) / 255;
        const useBox = Boolean(s.use_box);
        const bgColor = s.color_bg || '#000000';
        const bgOpacity = clamp01((Number.isFinite(Number(s.opacity_bg)) ? Number(s.opacity_bg) : 150) / 255);
        const boxRadius = Math.max(0, Number(s.box_radius ?? 12));
        const padX = Math.max(0, Number(s.box_padding_x ?? 18));
        const padY = Math.max(0, Number(s.box_padding_y ?? 8));

        const layout = visible.map((w, localIndex) => {
            // Reference layout: a small lead word, one oversized hero word,
            // then a smaller trailing word with a slight rightward offset.
            const scalePattern = [
                minScale,
                maxScale,
                Math.min(maxScale, minScale * 1.08),
                minScale + (maxScale - minScale) * 0.42,
            ];
            let finalScale = scalePattern[localIndex % scalePattern.length];
            const localT = clamp01((currentTime - w.start) / popDuration);
            const eased = 1 - Math.pow(1 - localT, 3);
            const isActive = w.globalIndex === activeIdx;
            const entranceScale = isActive ? (1.30 - 0.30 * eased) : 1;
            let fontSize = baseSize * finalScale * entranceScale;
            let fontStr = `${italic ? 'italic ' : ''}${fontWeight} ${fontSize}px "${fontFamily}", ${fallbackFamily}`;
            ctx.font = fontStr;
            let width = this._measureTextWithSpacing(ctx, w.word, letterSpacing);
            if (width > maxTextWidth) {
                const fit = maxTextWidth / Math.max(1, width);
                fontSize *= fit;
                fontStr = `${italic ? 'italic ' : ''}${fontWeight} ${fontSize}px "${fontFamily}", ${fallbackFamily}`;
                ctx.font = fontStr;
                width = this._measureTextWithSpacing(ctx, w.word, letterSpacing);
            }
            const xOffsetPattern = [-0.38, 0, 0.42, -0.22];
            return {
                ...w,
                isActive,
                localT,
                eased,
                fontSize,
                fontStr,
                width,
                xOffset: xOffsetPattern[localIndex % xOffsetPattern.length] * baseSize,
                // Reserve the complete visual height of each word before placing
                // the next line. This keeps the deliberately large hero word
                // from colliding with the smaller lead/trailing words.
                advance: Math.max(baseSize * 0.5, fontSize * 0.92 + lineGap),
            };
        });

        const totalH = layout.reduce((sum, item) => sum + item.advance, 0);
        let y = cy - totalH / 2;
        ctx.save();
        ctx.textBaseline = 'top';
        for (const item of layout) {
            ctx.font = item.fontStr;
            const drawX = cx - item.width / 2 + item.xOffset;
            const wordAlpha = item.isActive
                ? (0.24 + 0.76 * item.eased)
                : oldOpacity;
            const wordGlow = item.isActive
                ? (0.35 + 0.65 * item.eased)
                : Number(s.kinetic_old_glow_opacity ?? 0.62);
            const itemColor = (item.isActive && highlightEnabled && activeTextColor)
                ? activeTextColor
                : baseTextColor;

            ctx.save();
            ctx.globalAlpha = overallAlpha * wordAlpha;
            if (useBox && bgOpacity > 0.01) {
                const boxW = item.width + padX * 2;
                const boxH = item.fontSize * 1.05 + padY * 2;
                const boxX = drawX - padX;
                const boxY = y - padY + item.fontSize * 0.04;
                ctx.save();
                ctx.globalAlpha = overallAlpha * wordAlpha * bgOpacity;
                ctx.fillStyle = bgColor;
                this._roundRect(ctx, boxX, boxY, boxW, boxH, Math.min(boxRadius, boxW / 2, boxH / 2));
                ctx.fill();
                ctx.restore();
            }
            if (item.isActive && s.dynamic_box) {
                this._drawDynamicHighlightBox(ctx, s, {
                    x: drawX,
                    y: y + item.fontSize * 0.04,
                    w: item.width,
                    h: item.fontSize * 1.05,
                }, {
                    sizeRatio: item.fontSize / Math.max(1, baseSize),
                    wordStart: item.start,
                    wordEnd: item.end,
                    currentTime,
                });
            }
            if (s.stroke_expand_enabled) {
                this._renderWordStrokeExpand(ctx, s, item.word, drawX, y, item.fontStr, letterSpacing);
            }
            this._drawWord(
                ctx, item.word, drawX, y, itemColor,
                useStroke, outlineColor, borderW, outlineAlpha,
                glowBlur * (item.isActive ? 1 : 0.72),
                Number(s.shadow_offset_x) || 0,
                Number(s.shadow_offset_y) || 0,
                glowColor, clamp01(wordGlow), letterSpacing, s
            );
            ctx.restore();
            y += item.advance;
        }
        ctx.restore();
    }

    _renderThreeWordFocusStack(s, segment, currentTime, videoW, videoH) {
        const segStart = Number(segment.start) || 0;
        const segEnd = Number(segment.end) || segStart;
        if (currentTime < segStart || currentTime > segEnd) return;

        // Collect timed words: when _contextSegments is present and matches segment,
        // group across contiguous segments (unless separated by >1.0s pause) so even
        // 1-word, 2-word, or 4-word segments form seamless 3-word vertical stacks.
        let allWords = [];
        const ctxSegs = Array.isArray(this._contextSegments) && this._contextSegments.length > 0
            ? this._contextSegments
            : null;
        const matchesContext = Boolean(ctxSegs && ctxSegs.some(cs =>
            cs === segment || (Math.abs((cs.start || 0) - segStart) < 1e-3 && Math.abs((cs.end || 0) - segEnd) < 1e-3)
        ));

        if (matchesContext && ctxSegs.length > 1) {
            for (const cs of ctxSegs) {
                const segWords = this._getTimedWords(cs).map(w => ({
                    ...w,
                    word: this._applyTextTransform(w.word || '', s),
                })).filter(w => w.word && w.word.trim());
                allWords.push(...segWords);
            }
        } else {
            allWords = this._getTimedWords(segment).map(w => ({
                ...w,
                word: this._applyTextTransform(w.word || '', s),
            })).filter(w => w.word && w.word.trim());
        }
        if (!allWords.length) return;

        const firstSegStart = (matchesContext && ctxSegs.length > 1)
            ? (Number(ctxSegs[0].start) || 0)
            : segStart;
        const lastSegEnd = (matchesContext && ctxSegs.length > 1)
            ? (Number(ctxSegs[ctxSegs.length - 1].end) || segEnd)
            : segEnd;

        // Partition into 3-word groups (Slot 0: Top Small, Slot 1: Middle Hero ~1.92x, Slot 2: Bottom Small)
        const groups = [];
        let currGroup = [];
        for (let i = 0; i < allWords.length; i++) {
            const w = allWords[i];
            if (currGroup.length > 0) {
                const prev = currGroup[currGroup.length - 1];
                const silenceGap = (Number(w.start) || 0) - (Number(prev.end) || 0);
                if (currGroup.length >= 3 || silenceGap > 1.0) {
                    groups.push(currGroup);
                    currGroup = [];
                }
            }
            currGroup.push(w);
        }
        if (currGroup.length > 0) groups.push(currGroup);
        if (!groups.length) return;

        // Find active 3-word group for currentTime
        let activeGroupIdx = -1;
        for (let gi = 0; gi < groups.length; gi++) {
            const g = groups[gi];
            const gStart = gi === 0 ? Math.min(firstSegStart, g[0].start) : g[0].start;
            const nextG = groups[gi + 1];
            const gLastEnd = g[g.length - 1].end;
            const gEnd = (nextG && (nextG[0].start - gLastEnd) <= 0.85)
                ? nextG[0].start
                : Math.max(gLastEnd, gi === groups.length - 1 ? lastSegEnd : gLastEnd);
            if (currentTime >= gStart - 1e-4 && (gi === groups.length - 1 ? currentTime <= gEnd + 1e-4 : currentTime < gEnd)) {
                activeGroupIdx = gi;
                break;
            }
        }
        if (activeGroupIdx < 0) {
            for (let gi = groups.length - 1; gi >= 0; gi--) {
                if (currentTime >= groups[gi][0].start - 1e-4) {
                    activeGroupIdx = gi;
                    break;
                }
            }
            if (activeGroupIdx < 0) activeGroupIdx = 0;
        }

        const group = groups[activeGroupIdx];
        if (!group || !group.length) return;

        const ctx = this.ctx;
        const clamp01 = (v) => Math.max(0, Math.min(1, v));
        const cx = (typeof s.pos_x === 'number' && s.pos_x <= 1)
            ? s.pos_x * videoW : (Number(s.pos_x) || videoW * 0.5);
        const cy = (typeof s.pos_y === 'number' && s.pos_y <= 1)
            ? s.pos_y * videoH : (Number(s.pos_y) || videoH * 0.68);

        const fontFamily = s.font_family || 'Impact';
        const fallbackFamily = _resolveGenericFallback(fontFamily);
        const fontWeight = _resolveFontWeight(s.font_weight, 900, s.bold !== false);
        const italic = s.italic !== false;
        const baseSize = Math.max(20, Number(s.fontsize) || 46);
        const heroScale = Math.max(1.25, Number(s.three_word_hero_scale) || 1.92);
        const smallScale = 1.0;
        const bottomScale = Math.max(0.5, Number(s.three_word_bottom_scale) || smallScale);
        const bottomOpacity = Math.max(0.1, Math.min(1.0, Number(s.three_word_bottom_opacity ?? 1.0)));
        const staggerOffset = Number(s.three_word_stagger_offset) || 0;
        const slideBlur = Boolean(s.three_word_slide_blur);
        const singleHero = Boolean(s.three_word_single_hero) && group.length === 1;
        const maxTextWidth = Math.max(120, videoW * (Number(s.wrap_width_percent ?? 84) / 100));
        const letterSpacing = Number(s.letter_spacing) || 0;
        const popDur = slideBlur
            ? Math.max(0.12, Math.min(0.45, Number(s.anim_in_duration) || 0.22))
            : Math.max(0.04, Math.min(0.22, Number(s.anim_in_duration) || 0.09));

        // Pre-compute the fixed 3-slot vertical geometry so Slot 0 (top), Slot 1 (middle hero),
        // and Slot 2 (bottom) never shift or jump as words accumulate one by one.
        const slotScales = singleHero ? [heroScale] : [smallScale, heroScale, bottomScale];
        const slotBaseSizes = [smallScale, heroScale, bottomScale].map(sc => baseSize * sc);
        const extraLineSpacing = Number.isFinite(Number(s.line_spacing)) ? Number(s.line_spacing) : 0;
        const gap01 = Math.max(2, Math.round(baseSize * 0.16 + extraLineSpacing * 0.8));
        const gap12 = Math.max(2, Math.round(baseSize * 0.22 + extraLineSpacing));
        const slot0H = slotBaseSizes[0] * 1.04;
        const slot1H = slotBaseSizes[1] * 1.02;
        const slot2H = slotBaseSizes[2] * 1.04;
        const visibleSlots = Math.min(3, group.length);
        const usedH = visibleSlots === 1
            ? slot1H
            : (visibleSlots === 2 ? (slot0H + gap01 + slot1H) : (slot0H + gap01 + slot1H + gap12 + slot2H));
        const topStartY = cy - usedH / 2;
        const slotY = singleHero
            ? [cy - slot1H / 2]
            : [
                topStartY,
                topStartY + slot0H + gap01,
                topStartY + slot0H + gap01 + slot1H + gap12,
            ];
        const slotHeights = singleHero ? [slot1H] : [slot0H, slot1H, slot2H];

        const { textColor: baseTextColor, highColor: activeHighColor, highlightEnabled, hasHighGrad } =
            this._resolveTextAndHighlightColors(s, { defaultText: '#FFFFFF', defaultHigh: '#1CEBFF' });
        const useHighlight = Boolean(highlightEnabled && (hasHighGrad || s.color_high));
        const useStroke = s.use_stroke !== false;
        const outlineColor = s.color_outline || '#000000';
        const outlineAlpha = (Number(s.opacity_outline ?? 255)) / 255;
        const baseBorderW = Number(s.border_width ?? 4.5);
        const shadowBlur = Number(s.shadow_blur ?? 6);
        const shadowOffX = Number(s.shadow_offset_x ?? 0);
        const shadowOffY = Number(s.shadow_offset_y ?? 4);
        const shadowColor = s.color_shadow || '#000000';
        const shadowAlpha = (Number(s.opacity_shadow ?? 230)) / 255;
        const globalAlpha = Number(s.opacity_text_global ?? 1);

        ctx.save();
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';

        for (let slotIdx = 0; slotIdx < group.length && slotIdx < 3; slotIdx++) {
            const wObj = group[slotIdx];
            const triggerStart = (activeGroupIdx === 0 && slotIdx === 0)
                ? Math.min(firstSegStart, wObj.start)
                : wObj.start;

            // Unread words in the 3-word group remain hidden until spoken
            if (currentTime < triggerStart - 1e-4) {
                continue;
            }

            // Determine whether this word is currently being spoken (Electric Cyan)
            // or has already finished speaking (settles to Pure White while staying on screen).
            const nextWord = group[slotIdx + 1];
            const rawWordDur = Math.max(0.05, (Number(wObj.end) || triggerStart) - triggerStart);
            const hasTrailingPausePunct = /[,.;:!?—–，。；：！？]["'”’)]*$/u.test(wObj.word || '');
            const effectiveActiveDur = (hasTrailingPausePunct && rawWordDur > 0.44)
                ? Math.max(0.32, rawWordDur * 0.72)
                : rawWordDur;
            const activeEnd = Math.min(
                Number(wObj.end) || triggerStart + rawWordDur,
                triggerStart + effectiveActiveDur,
                nextWord ? Number(nextWord.start) : Infinity
            );
            const isCurrentlySpoken = currentTime >= triggerStart - 1e-4 && currentTime <= activeEnd + 1e-4 &&
                (!nextWord || currentTime < nextWord.start - 1e-4);

            const isLitFocus = Boolean(
                useHighlight && (s.highlight_cumulative ? (currentTime >= triggerStart - 1e-4) : isCurrentlySpoken)
            );
            const wordColor = isLitFocus ? activeHighColor : baseTextColor;

            // Measure and fit word within maxTextWidth
            const slotScaleRatio = slotScales[slotIdx] ?? smallScale;
            let fontSize = baseSize * slotScaleRatio;
            let fontStr = `${italic ? 'italic ' : ''}${fontWeight} ${fontSize}px "${fontFamily}", ${fallbackFamily}`;
            ctx.font = fontStr;
            let wordW = this._measureTextWithSpacing(ctx, wObj.word, letterSpacing * slotScaleRatio);
            if (wordW > maxTextWidth) {
                const fit = maxTextWidth / Math.max(1, wordW);
                fontSize *= fit;
                fontStr = `${italic ? 'italic ' : ''}${fontWeight} ${fontSize}px "${fontFamily}", ${fallbackFamily}`;
                ctx.font = fontStr;
                wordW = this._measureTextWithSpacing(ctx, wObj.word, letterSpacing * slotScaleRatio * fit);
            }

            // Crisp pop-in or horizontal slide-blur entrance animation
            const elapsed = Math.max(0, currentTime - triggerStart);
            let popScale = 1.0;
            let wordAlpha = slotIdx === 2 ? bottomOpacity : 1.0;
            let slideX = 0;
            let slideY = 0;
            let blurProgress = 0;

            if (slideBlur) {
                const isHeroSlot = (slotIdx === 1 || singleHero);
                if (elapsed < popDur) {
                    const t = clamp01(elapsed / popDur);
                    const ease = 1 - Math.pow(1 - t, 4);
                    if (isHeroSlot) {
                        slideX = -(1 - ease) * videoW * 0.26;
                        wordAlpha = clamp01(0.35 + 0.65 * ease);
                        blurProgress = 1 - t;
                    } else if (slotIdx === 2) {
                        slideY = (1 - ease) * 14;
                        wordAlpha = ease * bottomOpacity;
                    } else {
                        slideY = (1 - ease) * 10;
                        wordAlpha = ease;
                    }
                }
            } else if (elapsed < popDur) {
                const t = clamp01(elapsed / popDur);
                const c1 = 1.70158;
                const c3 = c1 + 1;
                const easeBack = 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
                popScale = 0.84 + 0.16 * easeBack;
                wordAlpha *= clamp01(0.55 + 0.45 * (t * 2.2));
            }

            const staggerX = staggerOffset === 0 ? 0
                : (slotIdx === 0 && !singleHero
                    ? -staggerOffset * ((activeGroupIdx % 3 === 1) ? 0.25 : 0.85)
                    : (slotIdx === 2 ? staggerOffset * 0.55 : 0));

            const drawX = cx + staggerX - wordW / 2 + slideX;
            const drawY = slotY[slotIdx] + (slotHeights[slotIdx] - fontSize * 1.02) * 0.5 + slideY;
            const slotCenterX = cx + staggerX + slideX;
            const slotCenterY = slotY[slotIdx] + slotHeights[slotIdx] * 0.5 + slideY;
            const borderW = baseBorderW * (slotIdx === 1 ? 1.22 : 1.0);

            ctx.save();
            ctx.font = fontStr;
            if (Math.abs(popScale - 1.0) > 0.001) {
                ctx.translate(slotCenterX, slotCenterY);
                ctx.scale(popScale, popScale);
                ctx.translate(-slotCenterX, -slotCenterY);
            }
            if (isCurrentlySpoken && s.dynamic_box) {
                this._drawDynamicHighlightBox(ctx, s, {
                    x: drawX,
                    y: drawY,
                    w: wordW,
                    h: fontSize * 1.06,
                }, {
                    baseAlpha: globalAlpha * wordAlpha,
                    sizeRatio: slotScaleRatio,
                    wordStart: triggerStart,
                    wordEnd: activeEnd,
                    currentTime,
                });
            }
            if (slideBlur && blurProgress > 0.08) {
                const trailOffsets = [-32 * blurProgress, -18 * blurProgress, -7 * blurProgress];
                const trailAlphas = [0.16, 0.24, 0.34];
                for (let gi = 0; gi < trailOffsets.length; gi++) {
                    ctx.globalAlpha = globalAlpha * wordAlpha * trailAlphas[gi];
                    this._drawWord(
                        ctx, wObj.word, drawX + trailOffsets[gi], drawY, wordColor,
                        false, outlineColor, 0, 0,
                        0, 0, 0, shadowColor, 0,
                        letterSpacing * slotScaleRatio, s
                    );
                }
            }
            const useStrokeLayer = useStroke && !s.stroke_expand_enabled && borderW > 0;
            const canIsolateAlpha = wordAlpha < 0.999
                && typeof ctx.drawImage === 'function'
                && typeof document !== 'undefined'
                && typeof document.createElement === 'function';
            const scratchCanvas = canIsolateAlpha
                ? (this._threeWordAlphaCanvas || (this._threeWordAlphaCanvas = document.createElement('canvas')))
                : null;
            const lctx = (scratchCanvas && typeof scratchCanvas.getContext === 'function')
                ? scratchCanvas.getContext('2d')
                : null;
            if (lctx && typeof lctx.clearRect === 'function' && typeof lctx.fillText === 'function') {
                const effShadowBlur = s.shadow === false ? 0 : shadowBlur;
                const effShadowOffX = s.shadow === false ? 0 : shadowOffX;
                const effShadowOffY = s.shadow === false ? 0 : shadowOffY;
                const padLeft = Math.ceil(borderW + effShadowBlur * 2.5 + Math.max(0, -effShadowOffX) + 10);
                const padRight = Math.ceil(borderW + effShadowBlur * 2.5 + Math.max(0, effShadowOffX) + 10);
                const padTop = Math.ceil(borderW + effShadowBlur * 2.5 + Math.max(0, -effShadowOffY) + fontSize * 0.22 + 10);
                const padBottom = Math.ceil(borderW + effShadowBlur * 2.5 + Math.max(0, effShadowOffY) + fontSize * 0.35 + 10);
                const layerW = Math.max(1, Math.ceil(wordW + padLeft + padRight));
                const layerH = Math.max(1, Math.ceil(fontSize * 1.15 + padTop + padBottom));
                if (scratchCanvas.width < layerW) scratchCanvas.width = layerW;
                if (scratchCanvas.height < layerH) scratchCanvas.height = layerH;
                lctx.clearRect(0, 0, layerW, layerH);
                lctx.save();
                lctx.font = fontStr;
                lctx.textAlign = 'left';
                lctx.textBaseline = 'top';
                lctx.globalAlpha = 1.0;
                if (s.stroke_expand_enabled) {
                    this._renderWordStrokeExpand(lctx, s, wObj.word, padLeft, padTop, fontStr, letterSpacing * slotScaleRatio);
                }
                const localGradBounds = { x: padLeft, y: padTop, w: Math.max(1, wordW), h: Math.max(1, fontSize * 1.02) };
                this._drawWord(
                    lctx, wObj.word, padLeft, padTop, wordColor,
                    useStrokeLayer, outlineColor, borderW, outlineAlpha,
                    effShadowBlur, effShadowOffX, effShadowOffY, shadowColor, shadowAlpha,
                    letterSpacing * slotScaleRatio, s, localGradBounds
                );
                lctx.restore();
                ctx.globalAlpha = globalAlpha * wordAlpha;
                ctx.drawImage(scratchCanvas, 0, 0, layerW, layerH, drawX - padLeft, drawY - padTop, layerW, layerH);
            } else {
                ctx.globalAlpha = globalAlpha * wordAlpha;
                if (s.stroke_expand_enabled) {
                    this._renderWordStrokeExpand(ctx, s, wObj.word, drawX, drawY, fontStr, letterSpacing * slotScaleRatio);
                }
                this._drawWord(
                    ctx, wObj.word, drawX, drawY, wordColor,
                    useStrokeLayer, outlineColor, borderW, outlineAlpha,
                    shadowBlur, shadowOffX, shadowOffY, shadowColor, shadowAlpha,
                    letterSpacing * slotScaleRatio, s
                );
            }
            ctx.restore();
        }

        ctx.restore();
    }

    /**
     * 🌈 4-Line Rolling Rainbow Karaoke ("四行滚词(彩虹跟读)" — 成品_01 同款)
     * - Wraps all words across `_contextSegments` (or single `segment`) into centered lines.
     * - Displays a 4-line rolling lyrics window in the lower-middle of the screen.
     * - Unspoken words render in crisp pure white (`color_text`, default `#FFFFFF`) with a thick rounded dark outline.
     * - Spoken & active words light up word-by-word with a continuous full-line horizontal 7-color rainbow gradient
     *   spanning `[lineLeft, lineRight]`, and remain rainbow-colored after being spoken.
     * - As each line is read, the oldest top line smoothly fades out, the next upcoming line fades in below,
     *   and the 4-line block steps upward line-by-line.
     */
    _renderRollingRainbowKaraoke(s, segment, currentTime, videoW, videoH) {
        const ctx = this.ctx;
        const clamp01 = (v) => Math.max(0.0, Math.min(1.0, v));
        const smoothstep = (edge0, edge1, x) => {
            const t = clamp01((x - edge0) / Math.max(1e-4, edge1 - edge0));
            return t * t * (3 - 2 * t);
        };

        const ctxSegs = Array.isArray(this._contextSegments) && this._contextSegments.length > 0
            ? this._contextSegments
            : (segment ? [segment] : []);
        if (ctxSegs.length === 0) return;

        const extractSegWords = (seg) => {
            if (!seg) return [];
            const sStart = Number(seg.start) || 0;
            const sEnd = Math.max(sStart + 0.05, Number(seg.end) || (sStart + 1.5));
            const sDur = Math.max(0.05, sEnd - sStart);
            if (Array.isArray(seg.words) && seg.words.length > 0) {
                const valid = seg.words
                    .map(w => ({
                        word: String(w.word ?? w.text ?? '').trim(),
                        start: Number(w.start),
                        end: Number(w.end),
                    }))
                    .filter(w => w.word.length > 0);
                if (valid.length > 0) {
                    return valid.map((w, idx) => {
                        const fallbackS = sStart + (idx / valid.length) * sDur;
                        const fallbackE = sStart + ((idx + 1) / valid.length) * sDur;
                        const ws = Number.isFinite(w.start) ? w.start : fallbackS;
                        const we = Number.isFinite(w.end) && w.end > ws ? w.end : Math.max(ws + 0.04, fallbackE);
                        return { word: w.word, start: ws, end: we };
                    });
                }
            }
            const rawText = String(seg.edited_text || seg.text || '').trim();
            if (!rawText) return [];
            const parts = rawText.split(/\s+/).filter(Boolean);
            if (parts.length === 0) return [];
            const totalChars = parts.reduce((acc, p) => acc + Math.max(1, p.length), 0);
            let cursor = sStart;
            return parts.map((p, idx) => {
                const weight = Math.max(1, p.length) / totalChars;
                const ws = cursor;
                const we = (idx === parts.length - 1) ? sEnd : (cursor + sDur * weight);
                cursor = we;
                return { word: p, start: ws, end: Math.max(ws + 0.04, we) };
            });
        };

        const allWords = [];
        for (const seg of ctxSegs) {
            const words = extractSegWords(seg);
            for (const w of words) {
                let text = w.word;
                if (s.uppercase) text = text.toUpperCase();
                allWords.push({ text, start: w.start, end: w.end });
            }
        }
        if (allWords.length === 0) return;

        const fontFamily = s.font_family || 'Poppins';
        const fallbackFamily = _resolveGenericFallback(fontFamily);
        const fontWeight = _resolveFontWeight(s.font_weight, s.bold !== false ? 800 : 400, s.bold);
        const fontSize = Math.max(16, Number(s.fontsize) || 54);
        const italic = Boolean(s.italic);
        const letterSpacing = Number(s.letter_spacing) || 0;
        const wordSpacing = Number(s.word_spacing) || 0;
        const fontStr = `${italic ? 'italic ' : ''}${fontWeight} ${fontSize}px "${fontFamily}", ${fallbackFamily}`;

        ctx.save();
        ctx.font = fontStr;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';

        const spaceW = ctx.measureText(' ').width + wordSpacing;
        const wrapPercent = Math.max(35, Math.min(96, Number(s.wrap_width_percent) || 82));
        const maxLineW = videoW * (wrapPercent / 100);
        const maxWordsPerLine = Math.max(0, parseInt(s.max_words_per_line, 10) || 0);

        // Wrap words into visual lines
        const lines = [];
        let curWords = [];
        let curW = 0;

        for (const wObj of allWords) {
            const wWidth = this._measureTextWithSpacing(ctx, wObj.text, letterSpacing);
            const nextW = curWords.length === 0 ? wWidth : (curW + spaceW + wWidth);
            const hitWordCap = maxWordsPerLine > 0 && curWords.length >= maxWordsPerLine;
            if (curWords.length > 0 && (nextW > maxLineW || hitWordCap)) {
                lines.push({
                    words: curWords,
                    totalWidth: curW,
                    lineStart: curWords[0].start,
                    lineEnd: curWords[curWords.length - 1].end,
                });
                curWords = [{ ...wObj, width: wWidth, xOffset: 0 }];
                curW = wWidth;
            } else {
                const xOffset = curWords.length === 0 ? 0 : (curW + spaceW);
                curWords.push({ ...wObj, width: wWidth, xOffset });
                curW = nextW;
            }
        }
        if (curWords.length > 0) {
            lines.push({
                words: curWords,
                totalWidth: curW,
                lineStart: curWords[0].start,
                lineEnd: curWords[curWords.length - 1].end,
            });
        }
        if (lines.length === 0) {
            ctx.restore();
            return;
        }

        // Determine active line index at currentTime
        let activeLineIdx = 0;
        if (currentTime <= lines[0].lineStart) {
            activeLineIdx = 0;
        } else if (currentTime >= lines[lines.length - 1].lineEnd) {
            activeLineIdx = lines.length - 1;
        } else {
            for (let li = 0; li < lines.length; li++) {
                if (currentTime >= lines[li].lineStart && currentTime <= lines[li].lineEnd) {
                    activeLineIdx = li;
                    break;
                }
                if (li < lines.length - 1 && currentTime > lines[li].lineEnd && currentTime < lines[li + 1].lineStart) {
                    activeLineIdx = li + 1;
                    break;
                }
            }
        }

        const lineSpacing = Number.isFinite(Number(s.line_spacing)) ? Number(s.line_spacing) : Math.round(fontSize * 0.42);
        const lineStep = fontSize * 1.12 + lineSpacing;
        const visibleCount = Math.max(2, parseInt(s.scrolling_visible_lines, 10) || 4);

        const cx = (typeof s.pos_x === 'number' && s.pos_x <= 1) ? s.pos_x * videoW : (s.pos_x || videoW / 2);
        const cy = (typeof s.pos_y === 'number' && s.pos_y <= 1) ? s.pos_y * videoH : (s.pos_y || videoH * 0.58);
        const blockHeight = visibleCount * fontSize * 1.12 + (visibleCount - 1) * lineSpacing;
        const topSlotY = cy - blockHeight / 2;

        // Compute base line index and smooth step-up offset
        // Active line sits at slot 0 (line 0), slot 1 (line 1), and slot 2 (lines >= 2) of the 4-line window
        const activeTargetSlot = Math.min(2, visibleCount - 2);
        const baseLineIdx = Math.max(0, activeLineIdx - activeTargetSlot);
        const curLine = lines[activeLineIdx];
        const curLineDur = Math.max(0.15, curLine.lineEnd - curLine.lineStart);
        const curLineProgress = clamp01((currentTime - curLine.lineStart) / curLineDur);

        // Smooth step-scroll when advancing to a new baseLineIdx (activeLineIdx >= activeTargetSlot + 1)
        let stepScrollOffset = 0;
        if (activeLineIdx > activeTargetSlot) {
            const stepTransDur = Math.min(0.20, curLineDur * 0.35);
            const elapsedInLine = Math.max(0, currentTime - curLine.lineStart);
            if (elapsedInLine < stepTransDur) {
                const p = clamp01(elapsedInLine / Math.max(0.04, stepTransDur));
                const easeOut = 1 - Math.pow(1 - p, 3);
                stepScrollOffset = (1 - easeOut) * lineStep;
            }
        }

        // Determine whether a scroll transition will occur at the end of activeLineIdx
        const willStepNext = (activeLineIdx >= activeTargetSlot) && (baseLineIdx + visibleCount < lines.length);

        const { textColor: unspokenColor, highColor: customHighColor, highlightEnabled, hasHighGrad } =
            this._resolveTextAndHighlightColors(s, { defaultText: '#FFFFFF', defaultHigh: '#FFD700' });
        const hasRainbowSpec = Boolean(s.rolling_rainbow_colors && String(s.rolling_rainbow_colors).includes(','));
        const useCustomHighOverRainbow = Boolean(s._colorHighCustomized || (!hasRainbowSpec && !hasHighGrad));
        const rainbowColors = useCustomHighOverRainbow
            ? customHighColor
            : (hasRainbowSpec
                ? String(s.rolling_rainbow_colors)
                : (hasHighGrad ? customHighColor : '#FF3824,#FF8800,#FFD600,#2AD648,#00C2D1,#246BFF,#9B4DFF'));

        const useStroke = s.use_stroke !== false;
        const outlineColor = s.color_outline || '#0D0B18';
        const outlineAlpha = (Number(s.opacity_outline ?? 255)) / 255;
        const borderW = Number(s.border_width ?? 4.8);
        const shadowBlur = Number(s.shadow_blur ?? 6);
        const shadowOffX = Number(s.shadow_offset_x ?? 0);
        const shadowOffY = Number(s.shadow_offset_y ?? 3);
        const shadowColor = s.color_shadow || '#000000';
        const shadowAlpha = (Number(s.opacity_shadow ?? 220)) / 255;
        const globalAlpha = Number(s.opacity_text_global ?? 1);

        // Render lines in [baseLineIdx .. baseLineIdx + visibleCount]
        const maxSlot = willStepNext ? visibleCount : (visibleCount - 1);
        for (let slot = 0; slot <= maxSlot; slot++) {
            const li = baseLineIdx + slot;
            if (li < 0 || li >= lines.length) continue;

            // At the very beginning (activeLineIdx === 0 or 1), progressive bottom lines fade in as narration advances
            let lineAlpha = 1.0;
            if (activeLineIdx === 0) {
                if (slot === 2) {
                    lineAlpha = smoothstep(0.35, 0.90, curLineProgress);
                } else if (slot > 2) {
                    continue;
                }
            } else if (activeLineIdx === 1) {
                if (slot === 3) {
                    lineAlpha = smoothstep(0.35, 0.90, curLineProgress);
                } else if (slot > 3) {
                    continue;
                }
            } else if (willStepNext) {
                if (slot === 0) {
                    // Oldest top line fades out during the second half of activeLineIdx
                    lineAlpha = 1.0 - smoothstep(0.32, 0.92, curLineProgress);
                } else if (slot === visibleCount) {
                    // Incoming bottom line fades in during the second half of activeLineIdx
                    lineAlpha = smoothstep(0.32, 0.92, curLineProgress);
                }
            }

            if (lineAlpha <= 0.01) continue;

            const lineObj = lines[li];
            const lineLeft = cx - lineObj.totalWidth / 2;
            const drawY = topSlotY + slot * lineStep + stepScrollOffset;
            const gradBounds = {
                x: lineLeft,
                y: drawY,
                w: Math.max(1, lineObj.totalWidth),
                h: fontSize,
            };

            ctx.save();
            ctx.globalAlpha = globalAlpha * lineAlpha;
            ctx.font = fontStr;

            if (s.dynamic_box && li === activeLineIdx && lineObj.words.length > 0) {
                let curWordIdx = 0;
                for (let k = 0; k < lineObj.words.length; k++) {
                    if (currentTime >= lineObj.words[k].start - 1e-4) curWordIdx = k;
                }
                const aw = lineObj.words[curWordIdx];
                if (aw) {
                    this._drawDynamicHighlightBox(ctx, s, {
                        x: lineLeft + aw.xOffset,
                        y: drawY,
                        w: aw.width,
                        h: fontSize * 1.08,
                    }, {
                        wordStart: aw.start,
                        wordEnd: aw.end,
                        currentTime,
                    });
                }
            }

            // Pass 1: Unified shadow & thick rounded black stroke for all words on the line
            if (useStroke || shadowBlur > 0 || shadowOffX !== 0 || shadowOffY !== 0) {
                for (const w of lineObj.words) {
                    const wx = lineLeft + w.xOffset;
                    if (s.stroke_expand_enabled) {
                        this._renderWordStrokeExpand(ctx, s, w.text, wx, drawY, fontStr, letterSpacing);
                    } else {
                        this._drawWordShadowAndStroke(
                            ctx, w.text, wx, drawY,
                            outlineColor, useStroke ? borderW : 0, outlineAlpha,
                            shadowBlur, shadowOffX, shadowOffY, shadowColor, shadowAlpha,
                            letterSpacing, s
                        );
                    }
                }
            }

            // Pass 2: Crisp word fills (full-line horizontal rainbow gradient for spoken words, pure white for unspoken words)
            for (const w of lineObj.words) {
                const wx = lineLeft + w.xOffset;
                const isSpoken = (li < activeLineIdx) || (li === activeLineIdx && currentTime >= w.start - 1e-4);
                const isLit = highlightEnabled && isSpoken;
                const fillSpec = isLit ? rainbowColors : unspokenColor;
                const spanBounds = (isLit && String(fillSpec).includes(',')) ? gradBounds : null;
                this._drawWord(
                    ctx, w.text, wx, drawY, fillSpec,
                    false, outlineColor, 0, 0,
                    0, 0, 0, shadowColor, 0,
                    letterSpacing, s, spanBounds
                );
            }

            ctx.restore();
        }

        ctx.restore();
    }

    _renderRollingQuillKaraoke(s, segment, currentTime, videoW, videoH) {
        const ctx = this.ctx;
        const clamp01 = (v) => Math.max(0.0, Math.min(1.0, v));
        const smoothstep = (edge0, edge1, x) => {
            const t = clamp01((x - edge0) / Math.max(1e-4, edge1 - edge0));
            return t * t * (3 - 2 * t);
        };

        const ctxSegs = Array.isArray(this._contextSegments) && this._contextSegments.length > 0
            ? this._contextSegments
            : (segment ? [segment] : []);
        if (ctxSegs.length === 0) return;

        const extractSegWords = (seg) => {
            if (!seg) return [];
            const sStart = Number(seg.start) || 0;
            const sEnd = Math.max(sStart + 0.05, Number(seg.end) || (sStart + 1.5));
            const sDur = Math.max(0.05, sEnd - sStart);
            if (Array.isArray(seg.words) && seg.words.length > 0) {
                const valid = seg.words
                    .map(w => ({
                        word: String(w.word ?? w.text ?? '').trim(),
                        start: Number(w.start),
                        end: Number(w.end),
                    }))
                    .filter(w => w.word.length > 0);
                if (valid.length > 0) {
                    return valid.map((w, idx) => {
                        const fallbackS = sStart + (idx / valid.length) * sDur;
                        const fallbackE = sStart + ((idx + 1) / valid.length) * sDur;
                        const ws = Number.isFinite(w.start) ? w.start : fallbackS;
                        const we = Number.isFinite(w.end) && w.end > ws ? w.end : Math.max(ws + 0.04, fallbackE);
                        return { word: w.word, start: ws, end: we };
                    });
                }
            }
            const rawText = String(seg.edited_text || seg.text || '').trim();
            if (!rawText) return [];
            const parts = rawText.split(/\s+/).filter(Boolean);
            if (parts.length === 0) return [];
            const totalChars = parts.reduce((acc, p) => acc + Math.max(1, p.length), 0);
            let cursor = sStart;
            return parts.map((p, idx) => {
                const weight = Math.max(1, p.length) / totalChars;
                const ws = cursor;
                const we = (idx === parts.length - 1) ? sEnd : (cursor + sDur * weight);
                cursor = we;
                return { word: p, start: ws, end: Math.max(ws + 0.04, we) };
            });
        };

        const allWords = [];
        for (const seg of ctxSegs) {
            const words = extractSegWords(seg);
            for (const w of words) {
                let text = w.word;
                if (s.uppercase) text = text.toUpperCase();
                allWords.push({ text, start: w.start, end: w.end });
            }
        }
        if (allWords.length === 0) return;

        const fontFamily = s.font_family || 'Dancing Script';
        const fallbackFamily = _resolveGenericFallback(fontFamily);
        const fontWeight = _resolveFontWeight(s.font_weight, s.bold !== false ? 700 : 400, s.bold);
        const fontSize = Math.max(16, Number(s.fontsize) || 62);
        const italic = Boolean(s.italic);
        const letterSpacing = Number(s.letter_spacing) || 0;
        const wordSpacing = Number(s.word_spacing) || 0;
        const fontStr = `${italic ? 'italic ' : ''}${fontWeight} ${fontSize}px "${fontFamily}", ${fallbackFamily}`;

        ctx.save();
        ctx.font = fontStr;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';

        const spaceW = ctx.measureText(' ').width + wordSpacing;
        const wrapPercent = Math.max(35, Math.min(96, Number(s.wrap_width_percent) || 78));
        const maxLineW = videoW * (wrapPercent / 100);
        const maxWordsPerLine = Math.max(0, parseInt(s.max_words_per_line, 10) || 3);

        // Wrap words into visual lines (~2-3 words per line, breaking after sentence punctuation)
        const lines = [];
        let curWords = [];
        let curW = 0;

        for (const wObj of allWords) {
            const wWidth = this._measureTextWithSpacing(ctx, wObj.text, letterSpacing);
            const nextW = curWords.length === 0 ? wWidth : (curW + spaceW + wWidth);
            const hitWordCap = maxWordsPerLine > 0 && curWords.length >= maxWordsPerLine;
            const prevEndedSentence = curWords.length > 0 && /[.!?;:]["')\]]*$/.test(curWords[curWords.length - 1].text);
            if (curWords.length > 0 && (nextW > maxLineW || hitWordCap || prevEndedSentence)) {
                lines.push({
                    words: curWords,
                    totalWidth: curW,
                    lineStart: curWords[0].start,
                    lineEnd: curWords[curWords.length - 1].end,
                });
                curWords = [{ ...wObj, width: wWidth, xOffset: 0 }];
                curW = wWidth;
            } else {
                const xOffset = curWords.length === 0 ? 0 : (curW + spaceW);
                curWords.push({ ...wObj, width: wWidth, xOffset });
                curW = nextW;
            }
        }
        if (curWords.length > 0) {
            lines.push({
                words: curWords,
                totalWidth: curW,
                lineStart: curWords[0].start,
                lineEnd: curWords[curWords.length - 1].end,
            });
        }
        if (lines.length === 0) {
            ctx.restore();
            return;
        }

        // Determine active line index at currentTime
        // During pauses between lines, keep activeLineIdx on the just-spoken line until the next line starts
        let activeLineIdx = 0;
        if (currentTime <= lines[0].lineStart) {
            activeLineIdx = 0;
        } else if (currentTime >= lines[lines.length - 1].lineEnd) {
            activeLineIdx = lines.length - 1;
        } else {
            for (let li = 0; li < lines.length; li++) {
                if (currentTime >= lines[li].lineStart && currentTime <= lines[li].lineEnd) {
                    activeLineIdx = li;
                    break;
                }
                if (li < lines.length - 1 && currentTime > lines[li].lineEnd && currentTime < lines[li + 1].lineStart) {
                    activeLineIdx = li;
                    break;
                }
            }
        }

        const padX = Number.isFinite(Number(s.box_padding_x)) ? Number(s.box_padding_x) : 26;
        const padY = Number.isFinite(Number(s.box_padding_y)) ? Number(s.box_padding_y) : 10;
        const boxRadius = Number.isFinite(Number(s.box_radius)) ? Number(s.box_radius) : 22;
        const rawLineSpacing = Number.isFinite(Number(s.line_spacing)) ? Number(s.line_spacing) : 34;
        const effectiveLineGap = Math.max(-Math.round(fontSize * 0.35), rawLineSpacing);
        const lineStep = fontSize * 1.12 + effectiveLineGap;
        const visibleCount = Math.max(2, parseInt(s.scrolling_visible_lines, 10) || 3);

        const cx = (typeof s.pos_x === 'number' && s.pos_x <= 1) ? s.pos_x * videoW : (s.pos_x || videoW / 2);
        const cy = (typeof s.pos_y === 'number' && s.pos_y <= 1) ? s.pos_y * videoH : (s.pos_y || videoH * 0.58);
        const blockHeight = visibleCount * fontSize * 1.12 + (visibleCount - 1) * effectiveLineGap;
        const topSlotY = cy - blockHeight / 2;

        // Progressive 1 -> 2 -> 3 line window, then sliding 3-line window
        const baseLineIdx = Math.max(0, activeLineIdx - (visibleCount - 1));
        const curLine = lines[activeLineIdx];
        const curLineDur = Math.max(0.15, curLine.lineEnd - curLine.lineStart);

        // Smooth upward step-scroll when activeLineIdx >= visibleCount
        let stepScrollOffset = 0;
        let stepP = 1;
        if (activeLineIdx >= visibleCount) {
            const stepTransDur = Math.min(0.18, curLineDur * 0.35);
            stepP = smoothstep(0, stepTransDur, Math.max(0, currentTime - curLine.lineStart));
            stepScrollOffset = (1 - stepP) * lineStep;
        }

        // Resolve active word and sub-word character sweep progress on activeLineIdx
        let activeWordIdx = 0;
        let wordProgress = 0;
        if (curLine.words.length > 0) {
            const firstW = curLine.words[0];
            const lastW = curLine.words[curLine.words.length - 1];
            if (currentTime <= firstW.start) {
                activeWordIdx = 0;
                wordProgress = 0.25;
            } else if (currentTime >= lastW.end) {
                activeWordIdx = curLine.words.length - 1;
                wordProgress = 1.0;
            } else {
                for (let wi = 0; wi < curLine.words.length; wi++) {
                    const w = curLine.words[wi];
                    if (currentTime >= w.start && currentTime <= w.end) {
                        activeWordIdx = wi;
                        wordProgress = clamp01((currentTime - w.start) / Math.max(0.04, w.end - w.start));
                        break;
                    }
                    if (wi < curLine.words.length - 1 && currentTime > w.end && currentTime < curLine.words[wi + 1].start) {
                        activeWordIdx = wi;
                        wordProgress = 1.0;
                        break;
                    }
                }
            }
        }

        const { textColor: baseColor, highColor: activeColor, highlightEnabled } =
            this._resolveTextAndHighlightColors(s, { defaultText: '#FFFFFF', defaultHigh: '#18A84B' });
        const useStroke = s.use_stroke !== false;
        const borderW = Number.isFinite(Number(s.border_width)) ? Number(s.border_width) : 4.5;
        const outlineColor = s.color_outline || '#000000';
        const outlineAlpha = (s.opacity_outline ?? 255) / 255;
        const shadowBlur = Number.isFinite(Number(s.shadow_blur)) ? Number(s.shadow_blur) : 4;
        const shadowOffX = Number(s.shadow_offset_x) || 0;
        const shadowOffY = Number(s.shadow_offset_y) || 2;
        const shadowColor = s.color_shadow || '#000000';
        const shadowAlpha = (s.opacity_shadow ?? 190) / 255;
        const useBox = s.use_box !== false;
        const bgColor = s.color_bg || '#000000';
        const bgOpacity = (Number.isFinite(Number(s.opacity_bg)) ? Number(s.opacity_bg) : 122) / 255;

        const renderStartIdx = (activeLineIdx >= visibleCount && stepScrollOffset > 0.5)
            ? Math.max(0, baseLineIdx - 1)
            : baseLineIdx;
        const renderEndIdx = activeLineIdx;

        let quillTipPos = null;

        for (let li = renderStartIdx; li <= renderEndIdx; li++) {
            const lineObj = lines[li];
            const slotIdx = li - baseLineIdx;
            const drawY = topSlotY + slotIdx * lineStep + stepScrollOffset;
            const lineLeft = cx - lineObj.totalWidth / 2;

            let lineAlpha = 1.0;
            if (li < baseLineIdx) {
                lineAlpha = clamp01(stepScrollOffset / Math.max(1, lineStep));
            } else if (li === activeLineIdx && activeLineIdx > 0) {
                const enterDur = Math.min(0.16, curLineDur * 0.32);
                lineAlpha = smoothstep(0, enterDur, Math.max(0, currentTime - curLine.lineStart));
            }
            if (lineAlpha <= 0.01) continue;

            ctx.save();
            ctx.globalAlpha = lineAlpha;
            ctx.font = fontStr;

            // Per-line adaptive dark semi-transparent rounded pill box
            if (useBox && bgOpacity > 0.01) {
                const boxW = lineObj.totalWidth + padX * 2;
                const boxH = fontSize * 1.12 + padY * 2;
                const boxX = cx - boxW / 2;
                const boxY = drawY - padY + fontSize * 0.04;
                ctx.save();
                ctx.globalAlpha = lineAlpha * bgOpacity;
                ctx.fillStyle = bgColor;
                this._roundRect(ctx, boxX, boxY, boxW, boxH, Math.min(boxRadius, boxW / 2, boxH / 2));
                ctx.fill();
                ctx.restore();
            }

            if (s.dynamic_box && li === activeLineIdx && activeWordIdx >= 0 && lineObj.words[activeWordIdx]) {
                const aw = lineObj.words[activeWordIdx];
                this._drawDynamicHighlightBox(ctx, s, {
                    x: lineLeft + aw.xOffset,
                    y: drawY,
                    w: aw.width,
                    h: fontSize * 1.08,
                }, {
                    wordStart: aw.start,
                    wordEnd: aw.end,
                    currentTime,
                });
            }

            // Pass 1: Unified black outer stroke & drop shadow for all words on this line
            if (useStroke || shadowBlur > 0 || shadowOffX !== 0 || shadowOffY !== 0) {
                for (const w of lineObj.words) {
                    const wx = lineLeft + w.xOffset;
                    if (s.stroke_expand_enabled) {
                        this._renderWordStrokeExpand(ctx, s, w.text, wx, drawY, fontStr, letterSpacing);
                    } else {
                        this._drawWordShadowAndStroke(
                            ctx, w.text, wx, drawY,
                            outlineColor, useStroke ? borderW : 0, outlineAlpha,
                            shadowBlur, shadowOffX, shadowOffY, shadowColor, shadowAlpha,
                            letterSpacing, s
                        );
                    }
                }
            }

            // Pass 2: Base white fill for all words, plus active-word progressive emerald green sweep
            for (let wi = 0; wi < lineObj.words.length; wi++) {
                const w = lineObj.words[wi];
                const wx = lineLeft + w.xOffset;
                const isPrevSpoken = highlightEnabled && Boolean(s.highlight_cumulative)
                    && (li < activeLineIdx || (li === activeLineIdx && wi < activeWordIdx));
                this._drawWord(
                    ctx, w.text, wx, drawY, isPrevSpoken ? activeColor : baseColor,
                    false, outlineColor, 0, 0,
                    0, 0, 0, shadowColor, 0,
                    letterSpacing, s, null
                );

                if (highlightEnabled && li === activeLineIdx && wi === activeWordIdx && wordProgress > 0.001) {
                    const sweepW = w.width * clamp01(wordProgress);
                    ctx.save();
                    ctx.beginPath();
                    ctx.rect(wx - 2, drawY - fontSize * 0.4, sweepW + 4, fontSize * 2.0);
                    ctx.clip();
                    this._drawWord(
                        ctx, w.text, wx, drawY, activeColor,
                        false, outlineColor, 0, 0,
                        0, 0, 0, shadowColor, 0,
                        letterSpacing, s, null
                    );
                    ctx.restore();

                    quillTipPos = {
                        x: wx + sweepW,
                        y: drawY + fontSize * 0.78,
                        alpha: lineAlpha,
                    };
                }
            }

            ctx.restore();
        }

        // Pass 3: Golden feather quill tip at the active word's green sweep edge
        if (quillTipPos && s.fullpage_typewriter_cursor !== false) {
            const tipKind = s.fullpage_typewriter_cursor_kind || 'feather_gold';
            const tipScale = Math.max(0.4, Number(s.fullpage_typewriter_cursor_scale) || 1.38);
            const tipAngle = Number.isFinite(Number(s.fullpage_typewriter_cursor_angle))
                ? Number(s.fullpage_typewriter_cursor_angle)
                : -8;
            const offX = Number(s.fullpage_typewriter_cursor_offset_x) || 0;
            const offY = Number(s.fullpage_typewriter_cursor_offset_y) || 0;
            ctx.save();
            ctx.globalAlpha = quillTipPos.alpha;
            drawSpeechWritingTip(
                ctx,
                tipKind,
                quillTipPos.x + offX,
                quillTipPos.y + offY,
                fontSize * tipScale,
                tipAngle
            );
            ctx.restore();
        }

        ctx.restore();
    }

    /**
     * ✨ Free Scatter Orbit around Center Icon + Stop-Motion Jumping Edge Border + FIFO Eviction
     * (Upgraded from 6.5w-like Facebook Reel 1723784049170130:
     *  - Zero text in center; draws an animated center icon + 5-ray jumping hand-drawn doodle sparkles.
     *  - Optional 7.5fps stop-motion jumping doodle border around screen edges.
     *  - Splits spoken timeline into short 2–3 word 2-line chunks scattered organically around center sanctuary.
     *  - Keeps up to `scatter_max_visible` (default 14, range 6..20) chunks on screen; when full, smoothly hides
     *    the earliest visible chunk (FIFO) to make room for each new chunk.)
     */
    _renderFreeScatterOrbit(s, segment, currentTime, videoW, videoH) {
        const ctx = this.ctx;
        if (!ctx) return;
        const u = Math.min(videoW / 1080, videoH / 1920);
        const nowT = Math.max(0, Number(currentTime) || 0);

        // 1. Optional Stop-Motion Jumping Edge Border
        const borderMode = String(s.scatter_jump_border_style || 'none');
        if (borderMode && borderMode !== 'none') {
            drawJumpingDoodleBorder(ctx, 0, 0, videoW, videoH, nowT, {
                variant: borderMode,
                color: s.scatter_jump_border_color || '#FFFFFF',
            });
        }

        // 2. Center Icon (NO center text) + Stop-Motion 5-Ray Hand-Drawn Doodle Sparkles
        const cx = videoW * 0.5;
        const cy = videoH * 0.49;
        if (s.scatter_center_icon_enabled !== false) {
            const iconKind = s.scatter_center_icon_kind || 'white_dove_flap_olive';
            const iconScalePct = Math.max(40, Math.min(200, Number(s.scatter_center_icon_scale) || 100));
            const iconPx = Math.round(226 * u * (iconScalePct / 100));
            const bobY = Math.sin(nowT * 2.8) * 6 * u;

            ctx.save();
            // Soft ambient center halo so icon pops cleanly against dark street or winter snow footage
            const auraR = iconPx * 0.85;
            const aura = ctx.createRadialGradient(cx, cy + bobY, iconPx * 0.08, cx, cy + bobY, auraR);
            const rayHex = s.scatter_center_rays_color || '#FFFFFF';
            aura.addColorStop(0, 'rgba(255, 250, 235, 0.24)');
            aura.addColorStop(0.55, 'rgba(255, 244, 214, 0.08)');
            aura.addColorStop(1, 'rgba(255, 244, 214, 0)');
            ctx.fillStyle = aura;
            ctx.beginPath();
            ctx.arc(cx, cy + bobY, auraR, 0, Math.PI * 2);
            ctx.fill();

            drawHolidayStickerIcon(ctx, iconKind, cx, cy + bobY, iconPx, {
                time: nowT,
                shadow: true,
                glowColor: rayHex,
            });

            // Original Reel 1723784049170130 signature 5-ray hand-drawn jumping doodle bursts around center icon
            if (s.scatter_center_rays_enabled !== false) {
                const boilTick = Math.floor(nowT * 7.5);
                _drawJumpingFiveRayBurst(ctx, cx + iconPx * 0.56, cy + bobY - iconPx * 0.36, 30 * u, -0.55, boilTick, 11, rayHex, 4.2 * u);
                _drawJumpingFiveRayBurst(ctx, cx - iconPx * 0.56, cy + bobY + iconPx * 0.30, 24 * u, 2.55, boilTick, 29, rayHex, 3.6 * u);
            }
            ctx.restore();
        }

        // 3. Extract timed words across _contextSegments (or single segment) and group into compact 2-3 word chunks
        const ctxSegs = Array.isArray(this._contextSegments) && this._contextSegments.length > 0
            ? this._contextSegments
            : (segment ? [segment] : []);
        if (!ctxSegs.length) return;

        const wordsPerChunk = Math.max(1, Math.min(5, Math.round(Number(s.scatter_words_per_chunk) || 3)));
        const allWords = [];
        for (const seg of ctxSegs) {
            if (!seg) continue;
            const sStart = Number(seg.start) || 0;
            const sEnd = Math.max(sStart + 0.06, Number(seg.end) || (sStart + 1.4));
            const sDur = Math.max(0.06, sEnd - sStart);
            if (Array.isArray(seg.words) && seg.words.length > 0) {
                const valid = seg.words
                    .map(w => ({ word: String(w.word ?? w.text ?? '').trim(), start: Number(w.start), end: Number(w.end) }))
                    .filter(w => w.word.length > 0);
                if (valid.length > 0) {
                    valid.forEach((w, idx) => {
                        const fbS = sStart + (idx / valid.length) * sDur;
                        const fbE = sStart + ((idx + 1) / valid.length) * sDur;
                        const ws = Number.isFinite(w.start) ? w.start : fbS;
                        const we = Number.isFinite(w.end) && w.end > ws ? w.end : Math.max(ws + 0.04, fbE);
                        allWords.push({ word: w.word, start: ws, end: we, segBreak: idx === valid.length - 1 });
                    });
                    continue;
                }
            }
            const rawText = String(seg.edited_text ?? seg.text ?? '').trim();
            if (!rawText) continue;
            let tokens = rawText.split(/\s+/).filter(Boolean);
            // If no-space script (e.g. CJK) with > 5 graphemes, split into 3-4 grapheme mini-tokens so chunks scatter cleanly
            if (tokens.length === 1) {
                const gr = getWritingGraphemes(tokens[0]);
                if (gr.length > 5 && !/[A-Za-z0-9]/.test(tokens[0])) {
                    tokens = [];
                    for (let gi = 0; gi < gr.length; gi += 3) {
                        tokens.push(gr.slice(gi, gi + 3).join(''));
                    }
                }
            }
            const totalLen = tokens.reduce((acc, tk) => acc + Math.max(1, tk.length), 0);
            let curT = sStart;
            tokens.forEach((tk, idx) => {
                const wt = Math.max(1, tk.length) / totalLen;
                const ws = curT;
                const we = idx === tokens.length - 1 ? sEnd : (curT + sDur * wt);
                curT = we;
                allWords.push({ word: tk, start: ws, end: Math.max(ws + 0.04, we), segBreak: idx === tokens.length - 1 });
            });
        }
        if (!allWords.length) return;

        const chunks = [];
        let buf = [];
        const flushChunk = () => {
            if (!buf.length) return;
            const ws = buf[0].start;
            const we = buf[buf.length - 1].end;
            const texts = buf.map(b => (s.uppercase || s.text_transform === 'uppercase') ? b.word.toUpperCase() : b.word);
            let lines;
            if (texts.length === 1) {
                lines = [texts[0]];
            } else if (texts.length === 2) {
                lines = [texts[0], texts[1]];
            } else {
                let bestSplit = 1;
                let bestDiff = Infinity;
                for (let sp = 1; sp < texts.length; sp++) {
                    const l1 = texts.slice(0, sp).join(' ').length;
                    const l2 = texts.slice(sp).join(' ').length;
                    const d = Math.abs(l1 - l2);
                    if (d < bestDiff) { bestDiff = d; bestSplit = sp; }
                }
                lines = [texts.slice(0, bestSplit).join(' '), texts.slice(bestSplit).join(' ')];
            }
            chunks.push({
                index: chunks.length,
                start: ws,
                end: we,
                words: texts,
                lines,
                rawJoined: buf.map(b => b.word).join(' '),
            });
            buf = [];
        };
        for (const wObj of allWords) {
            buf.push(wObj);
            const hasBreakPunct = /[.!?;:,，。！？；：]$/.test(wObj.word);
            if (wObj.segBreak || buf.length >= wordsPerChunk || (hasBreakPunct && buf.length >= Math.min(2, wordsPerChunk))) {
                flushChunk();
            }
        }
        flushChunk();
        if (!chunks.length) return;

        // Find latest chunk whose start <= nowT
        let latestIdx = -1;
        for (let ci = 0; ci < chunks.length; ci++) {
            if (chunks[ci].start <= nowT + 1e-4) latestIdx = ci;
            else break;
        }
        if (latestIdx < 0) return;

        // 20 collision-free normalized slots surrounding center icon sanctuary (x:0.28..0.72, y:0.39..0.59 kept clear)
        const ORBIT_SLOTS = [
            [0.50, 0.118, -2],  [0.24, 0.180, -10], [0.76, 0.174,  9],  [0.26, 0.638, -5],
            [0.57, 0.242, -3],  [0.74, 0.632, -9],  [0.37, 0.302,  2],  [0.59, 0.712,  3],
            [0.77, 0.322,  6],  [0.36, 0.738, -3],  [0.22, 0.348, -6],  [0.76, 0.786,  5],
            [0.58, 0.356,  4],  [0.25, 0.832, -4],  [0.51, 0.862,  2],  [0.21, 0.488, -8],
            [0.79, 0.488,  8],  [0.26, 0.105, -6],  [0.74, 0.105,  6],  [0.50, 0.792, -2],
        ];
        const maxVis = Math.max(6, Math.min(20, Math.round(Number(s.scatter_max_visible) || 14)));
        const maxTiltDeg = Math.max(0, Math.min(25, Number(s.scatter_tilt_deg ?? 10)));
        const firstVisIdx = Math.max(0, latestIdx - maxVis + 1);
        const evictedIdx = firstVisIdx - 1;

        const fontFam = s.font_family || 'Patrick Hand';
        const weight = s.bold ? Math.max(600, Number(s.font_weight) || 700) : (Number(s.font_weight) || 400);
        const italicStr = s.italic ? 'italic ' : '';
        const baseFontPx = Math.max(24, Math.min(92, (Number(s.fontsize) || 54) * u));
        const baseColor = s.color_text || '#FFFFFF';
        const activeColor = (s.highlight_enabled !== false && s.scatter_active_focus !== false)
            ? (s.color_high || '#FEF08A')
            : baseColor;
        const useStroke = Boolean(s.use_stroke && Number(s.border_width) > 0);
        const strokeW = useStroke ? Math.max(1, Number(s.border_width) * u) : 0;
        const strokeCol = s.color_outline || '#000000';
        const hasShadow = Boolean(s.shadow && (Number(s.shadow_blur) > 0 || Number(s.shadow_offset_y) !== 0));
        const divineSet = s.ph_divine_color_enabled
            ? new Set(String(s.ph_divine_keywords || '').split(/[,，\n]+/).map(k => k.trim().toLowerCase()).filter(Boolean))
            : null;
        const divineCol = s.ph_divine_color || '#DC2626';
        const entryDur = Math.max(0.14, Math.min(0.65, Number(s.anim_in_duration) || 0.24));

        const drawScatterChunk = (ch, alphaMul, scaleMul, wipeFrac, isCurrentlyActive) => {
            if (alphaMul <= 0.01 || wipeFrac <= 0.01) return;
            const slotIdx = ch.index % maxVis;
            const slot = ORBIT_SLOTS[slotIdx % ORBIT_SLOTS.length];
            const cycleGen = Math.floor(ch.index / maxVis);
            // Tiny deterministic per-cycle organic micro-shift so recycled slots feel freshly hand-placed
            const jx = (_doodleHashSigned(ch.index, 71) * 0.018 * cycleGen) % 0.022;
            const jy = (_doodleHashSigned(ch.index, 113) * 0.014 * cycleGen) % 0.018;
            const px = (slot[0] + jx) * videoW;
            const py = (slot[1] + jy) * videoH;
            const tiltScale = maxTiltDeg / 10;
            const tiltRad = ((slot[2] * tiltScale) + _doodleHashSigned(ch.index, 37) * 1.8 * tiltScale) * (Math.PI / 180);

            ctx.save();
            ctx.font = `${italicStr}${weight} ${Math.round(baseFontPx)}px "${fontFam}", "Patrick Hand", "Kalam", sans-serif`;
            let maxLineW = 10;
            for (const ln of ch.lines) {
                const mw = ctx.measureText(ln).width;
                if (mw > maxLineW) maxLineW = mw;
            }
            const maxAllowedW = videoW * 0.33;
            const fitScale = maxLineW > maxAllowedW ? (maxAllowedW / maxLineW) : 1;
            const finalScale = fitScale * scaleMul * (isCurrentlyActive && s.scatter_active_focus !== false ? 1.05 : 1.0);
            const lineH = baseFontPx * 1.06;
            const totalH = ch.lines.length * lineH;

            ctx.translate(px, py);
            ctx.rotate(tiltRad);
            ctx.scale(finalScale, finalScale);
            ctx.globalAlpha = Math.max(0, Math.min(1, alphaMul * (Number(s.opacity_text_global) || 1)));

            // Choppy hand-drawn vertical-slice wipe reveal (matches RISE AGAIN mid-reveal in FB 1723784049170130)
            if (wipeFrac < 0.999) {
                const clipW = (maxLineW + 40 * u) * wipeFrac;
                ctx.beginPath();
                ctx.rect(-(maxLineW * 0.5 + 20 * u), -totalH * 0.65, clipW, totalH * 1.45);
                ctx.clip();
            }

            // Optional divine keyword match on this chunk
            let chunkFill = isCurrentlyActive ? activeColor : baseColor;
            if (divineSet && divineSet.size > 0) {
                const hasDivine = ch.rawJoined
                    .split(/[^A-Za-z0-9\u00C0-\u024F']+/)
                    .some(tok => tok && divineSet.has(tok.toLowerCase()));
                if (hasDivine) chunkFill = divineCol;
            }

            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            if (hasShadow) {
                ctx.shadowColor = s.color_shadow || 'rgba(0,0,0,0.75)';
                ctx.shadowBlur = Math.max(0, (Number(s.shadow_blur) || 6) * u);
                ctx.shadowOffsetX = (Number(s.shadow_offset_x) || 0) * u;
                ctx.shadowOffsetY = (Number(s.shadow_offset_y) || 2) * u;
            }
            if (isCurrentlyActive && s.dynamic_box && maxLineW > 0) {
                this._drawDynamicHighlightBox(ctx, s, {
                    x: -maxLineW * 0.5,
                    y: -totalH * 0.5,
                    w: maxLineW,
                    h: totalH,
                }, {
                    sizeRatio: u,
                    wordStart: ch.start,
                    wordEnd: ch.end,
                    currentTime: nowT,
                });
            }
            for (let li = 0; li < ch.lines.length; li++) {
                const ly = (li - (ch.lines.length - 1) * 0.5) * lineH;
                if (useStroke) {
                    ctx.lineJoin = 'round';
                    ctx.lineCap = 'round';
                    ctx.lineWidth = strokeW * 2;
                    ctx.strokeStyle = strokeCol;
                    ctx.strokeText(ch.lines[li], 0, ly);
                }
                ctx.fillStyle = chunkFill;
                ctx.fillText(ch.lines[li], 0, ly);
            }
            ctx.restore();
        };

        // A. If screen just overflowed (`evictedIdx >= 0`), smoothly fade & shrink out the earliest phrase in that slot
        if (evictedIdx >= 0) {
            const evictDt = nowT - chunks[latestIdx].start;
            const evictFadeDur = 0.20;
            if (evictDt >= 0 && evictDt < evictFadeDur) {
                const pOut = evictDt / evictFadeDur;
                drawScatterChunk(chunks[evictedIdx], (1 - pOut) * 0.85, 1 - pOut * 0.25, 1, false);
            }
        }

        // B. Render all currently retained chunks [firstVisIdx .. latestIdx]
        for (let ci = firstVisIdx; ci <= latestIdx; ci++) {
            const ch = chunks[ci];
            const replaceDelay = (ci >= maxVis && ci === latestIdx) ? 0.08 : 0;
            const dt = nowT - ch.start - replaceDelay;
            if (dt < 0) continue;
            const pIn = Math.max(0, Math.min(1, dt / entryDur));
            // Gentle hand-drawn spring pop + vertical-slice wipe
            const easeBack = pIn < 1
                ? (1 + 1.45 * Math.pow(pIn - 1, 3) + 0.45 * Math.pow(pIn - 1, 2))
                : 1;
            const scaleIn = 0.84 + 0.16 * easeBack;
            const isSpeakingNow = (ci === latestIdx) && (nowT <= ch.end + 0.35);
            const settledAlpha = isSpeakingNow ? 1.0 : 0.90;
            drawScatterChunk(ch, Math.min(1, pIn * 1.45) * settledAlpha, scaleIn, pIn, isSpeakingNow);
        }
    }

    _drawActiveWordParticles(ctx, mode, wordX, wordY, wordW, wordH, currentTime) {
        if (!ctx || !mode || mode === 'none') return;
        const cx = wordX + wordW * 0.5;
        const cy = wordY + wordH * 0.48;
        const t = Number(currentTime) || 0;

        ctx.save();
        if (mode === 'sparkler') {
            // 🎆 跨年香槟仙女棒金色星火四射粒子
            const count = 10;
            for (let i = 0; i < count; i++) {
                const phase = ((t * 2.6 + i * 0.31) % 1 + 1) % 1;
                const ang = (i / count) * Math.PI * 2 + Math.sin(t * 2.1 + i) * 0.25;
                const rx = wordW * 0.54 + 12 + phase * 26;
                const ry = wordH * 0.48 + 8 + phase * 22;
                const px = cx + Math.cos(ang) * rx;
                const py = cy + Math.sin(ang) * ry;
                const alpha = Math.sin(phase * Math.PI) * 0.95;
                if (alpha <= 0.03) continue;
                const starR = Math.max(4, Math.min(11, wordH * 0.12)) * (0.65 + 0.55 * (1 - phase));
                ctx.save();
                ctx.globalAlpha = alpha;
                ctx.translate(px, py);
                ctx.rotate(t * 1.8 + i * 0.5);
                // Sparkler ray line
                ctx.strokeStyle = '#FDE047';
                ctx.lineWidth = 1.6;
                ctx.beginPath();
                ctx.moveTo(-starR * 1.4, 0);
                ctx.lineTo(starR * 1.4, 0);
                ctx.moveTo(0, -starR * 1.4);
                ctx.lineTo(0, starR * 1.4);
                ctx.stroke();
                // 4-point diamond core
                ctx.fillStyle = (i % 2 === 0) ? '#FFFBEB' : '#FBBF24';
                ctx.beginPath();
                ctx.moveTo(0, -starR * 0.9);
                ctx.lineTo(starR * 0.28, -starR * 0.28);
                ctx.lineTo(starR * 0.9, 0);
                ctx.lineTo(starR * 0.28, starR * 0.28);
                ctx.lineTo(0, starR * 0.9);
                ctx.lineTo(-starR * 0.28, starR * 0.28);
                ctx.lineTo(-starR * 0.9, 0);
                ctx.lineTo(-starR * 0.28, -starR * 0.28);
                ctx.closePath();
                ctx.fill();
                ctx.restore();
            }
        } else if (mode === 'embers') {
            // 🍖 果木红炽炭火升腾火星粒子
            const count = 11;
            const colors = ['#FEF08A', '#FBBF24', '#FB923C', '#EA580C', '#EF4444'];
            for (let i = 0; i < count; i++) {
                const phase = ((t * 1.9 + i * 0.27) % 1 + 1) % 1;
                const spreadFrac = ((i * 37) % 100) / 100 - 0.5;
                const sway = Math.sin(t * 4.2 + i * 1.7) * 9;
                const px = cx + spreadFrac * (wordW + 24) + sway;
                const py = wordY + wordH * 0.72 - phase * (wordH * 0.95 + 26);
                const alpha = Math.sin(phase * Math.PI) * 0.92;
                if (alpha <= 0.03) continue;
                const r = Math.max(2.2, Math.min(5.8, wordH * 0.058)) * (1.1 - phase * 0.45);
                ctx.save();
                ctx.globalAlpha = alpha;
                ctx.shadowColor = '#EA580C';
                ctx.shadowBlur = 8;
                ctx.fillStyle = colors[i % colors.length];
                ctx.beginPath();
                ctx.ellipse(px, py, r * 0.82, r * 1.35, sway * 0.03, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
            }
        }
        ctx.restore();
    }

    _collectContinuousTimedWords(s, segment) {
        const segStart = Number(segment?.start) || 0;
        const segEnd = Number(segment?.end) || segStart;
        const ctxSegs = Array.isArray(this._contextSegments) && this._contextSegments.length > 0
            ? this._contextSegments
            : null;
        const matchesContext = Boolean(ctxSegs && segment && ctxSegs.some(cs =>
            cs === segment || (Math.abs((Number(cs.start) || 0) - segStart) < 1e-3 && Math.abs((Number(cs.end) || 0) - segEnd) < 1e-3)
        ));
        const sourceSegs = (matchesContext && ctxSegs.length > 1) ? ctxSegs : (segment ? [segment] : []);
        const words = [];
        for (const cs of sourceSegs) {
            const segWords = this._getTimedWords(cs);
            for (const w of segWords) {
                const text = this._applyTextTransform(w.word || '', s).trim();
                if (!text) continue;
                const ws = Number.isFinite(Number(w.start)) ? Number(w.start) : (Number(cs.start) || 0);
                const we = Number.isFinite(Number(w.end)) && Number(w.end) > ws ? Number(w.end) : Math.max(ws + 0.04, Number(cs.end) || ws + 0.04);
                words.push({ word: text, start: ws, end: we });
            }
        }
        return { words, firstStart: sourceSegs.length ? (Number(sourceSegs[0].start) || segStart) : segStart, lastEnd: sourceSegs.length ? (Number(sourceSegs[sourceSegs.length - 1].end) || segEnd) : segEnd };
    }

    /**
     * 🟢 Rolling 3-Word Escalator Stack ("三词上推递进(白绿放大)" — FB reel 1683381336652209 style)
     * - Displays up to 3 vertically stacked words anchored around (pos_x, pos_y).
     * - Bottom active spoken word enters large in vibrant green; prior words shift upward
     *   tier by tier in solid white at progressively smaller scales with crisp dark outline.
     */
    _renderRollingWordEscalator(s, segment, currentTime, videoW, videoH) {
        if (!segment) return;
        const { words, firstStart, lastEnd } = this._collectContinuousTimedWords(s, segment);
        if (!words.length) return;

        const segStart = Number(segment.start) || 0;
        if (currentTime < Math.min(firstStart, segStart) - 1e-4) return;

        const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
        const clamp01 = (v) => clamp(v, 0, 1);
        const lerp = (a, b, t) => a + (b - a) * t;
        const smoothstep = (t) => {
            const u = clamp01(t);
            return u * u * (3 - 2 * u);
        };

        let activeIdx = -1;
        for (let i = 0; i < words.length; i++) {
            if (currentTime >= words[i].start - 1e-4) activeIdx = i;
            else break;
        }
        if (activeIdx < 0) activeIdx = 0;

        const globalLastEnd = Math.max(lastEnd, words[words.length - 1].end);
        let outroAlpha = 1.0;
        if (currentTime > globalLastEnd + 0.38) {
            outroAlpha = clamp01(1 - (currentTime - (globalLastEnd + 0.38)) / 0.18);
            if (outroAlpha <= 0.01) return;
        }

        const ctx = this.ctx;
        const cx = (typeof s.pos_x === 'number' && s.pos_x <= 1) ? s.pos_x * videoW : (Number(s.pos_x) || videoW * 0.5);
        const cy = (typeof s.pos_y === 'number' && s.pos_y <= 1) ? s.pos_y * videoH : (Number(s.pos_y) || videoH * 0.49);

        const fontFamily = s.font_family || 'Poppins';
        const fallbackFamily = _resolveGenericFallback(fontFamily);
        const fontWeight = _resolveFontWeight(s.font_weight, s.bold !== false ? 800 : 400, s.bold);
        const italic = Boolean(s.italic);
        const baseSize = Math.max(20, Number(s.fontsize) || 84);
        const letterSpacing = Number(s.letter_spacing) || 0;
        const slotCount = clamp(parseInt(s.scrolling_visible_lines, 10) || parseInt(s.kinetic_group_words, 10) || 3, 2, 5);
        const minScale = clamp(Number(s.kinetic_scale_min ?? 0.56), 0.25, 1.5);
        const maxScale = Math.max(minScale, Number(s.kinetic_scale_max ?? 1.24));
        const maxLineW = Math.max(120, videoW * ((Number(s.wrap_width_percent) || 86) / 100));
        const baseLineGap = Number.isFinite(Number(s.line_spacing)) ? Math.max(-Math.round(baseSize * 0.35), Number(s.line_spacing)) : Math.round(baseSize * 0.14);

        const slotScales = [];
        for (let k = 0; k < slotCount; k++) {
            slotScales.push(minScale + (maxScale - minScale) * (k / Math.max(1, slotCount - 1)));
        }
        const slotHeights = slotScales.map(sc => baseSize * sc * 1.02);
        const totalH = slotHeights.reduce((sum, h) => sum + h, 0) + (slotCount - 1) * baseLineGap;
        const slotCenterY = [];
        let cursorY = cy - totalH / 2;
        for (let k = 0; k < slotCount; k++) {
            slotCenterY.push(cursorY + slotHeights[k] * 0.5);
            cursorY += slotHeights[k] + baseLineGap;
        }

        const activeW = words[activeIdx];
        const wordSpan = Math.max(0.08, (activeW.end || activeW.start + 0.35) - activeW.start);
        const transDur = clamp(Number(s.kinetic_pop_duration ?? s.anim_in_duration) || 0.11, 0.04, Math.min(0.24, Math.max(0.08, wordSpan * 0.72)));
        const elapsed = Math.max(0, currentTime - activeW.start);
        const tNorm = clamp01(elapsed / transDur);
        const stepP = smoothstep(tNorm);
        const c1 = 1.70158;
        const c3 = c1 + 1;
        const easeBack = 1 + c3 * Math.pow(tNorm - 1, 3) + c1 * Math.pow(tNorm - 1, 2);

        const { textColor: baseTextColor, highColor: activeTextColor, highlightEnabled } =
            this._resolveTextAndHighlightColors(s, { defaultText: '#FFFFFF', defaultHigh: '#24D926' });
        const oldOpacity = clamp01(Number(s.kinetic_old_word_opacity ?? 1));
        const globalAlpha = clamp01(Number(s.opacity_text_global ?? 1)) * outroAlpha;

        const useStroke = s.use_stroke !== false;
        const outlineColor = s.color_outline || '#000000';
        const outlineAlpha = (s.opacity_outline ?? 255) / 255;
        const baseBorderW = Number(s.border_width ?? 10);
        const shadowBlur = (s.shadow === false || (s.opacity_shadow !== undefined && Number(s.opacity_shadow) <= 0)) ? 0 : (Number(s.shadow_blur) || 0);
        const shadowOffX = s.shadow ? (Number(s.shadow_offset_x) || 0) : 0;
        const shadowOffY = s.shadow ? (Number(s.shadow_offset_y) || 0) : 0;
        const shadowColor = s.color_shadow || '#000000';
        const shadowAlpha = s.shadow ? ((Number(s.opacity_shadow ?? 205)) / 255) : 0;

        const startWordIdx = Math.max(0, activeIdx - slotCount);
        ctx.save();
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';

        for (let wi = startWordIdx; wi <= activeIdx; wi++) {
            const targetSlot = (slotCount - 1) - (activeIdx - wi);
            if (targetSlot < 0 && !(activeIdx >= slotCount && tNorm < 0.98)) continue;

            const wObj = words[wi];
            let scale = slotScales[clamp(targetSlot, 0, slotCount - 1)];
            let centerY = slotCenterY[clamp(targetSlot, 0, slotCount - 1)];
            let wordAlpha = oldOpacity;

            if (targetSlot === slotCount - 1) {
                scale *= (0.86 + 0.14 * easeBack);
                centerY += (baseSize * 0.20) * (1 - stepP);
                wordAlpha = 0.28 + 0.72 * stepP;
            } else if (targetSlot >= 0 && activeIdx > 0 && tNorm < 1 && (targetSlot + 1) < slotCount) {
                centerY = lerp(slotCenterY[targetSlot + 1], slotCenterY[targetSlot], stepP);
                scale = lerp(slotScales[targetSlot + 1], slotScales[targetSlot], stepP);
            } else if (targetSlot < 0) {
                centerY = slotCenterY[0] - baseSize * slotScales[0] * 0.92 * stepP;
                scale = slotScales[0] * (1 - 0.18 * stepP);
                wordAlpha = oldOpacity * (1 - stepP);
            }

            if (wordAlpha <= 0.01) continue;

            let fontSize = Math.max(12, baseSize * scale);
            const scaledSpacing = letterSpacing * (fontSize / baseSize);
            let fontStr = `${italic ? 'italic ' : ''}${fontWeight} ${fontSize}px "${fontFamily}", ${fallbackFamily}`;
            ctx.font = fontStr;
            let wordW = this._measureTextWithSpacing(ctx, wObj.word, scaledSpacing);
            if (wordW > maxLineW) {
                const fit = maxLineW / Math.max(1, wordW);
                fontSize *= fit;
                fontStr = `${italic ? 'italic ' : ''}${fontWeight} ${fontSize}px "${fontFamily}", ${fallbackFamily}`;
                ctx.font = fontStr;
                wordW = this._measureTextWithSpacing(ctx, wObj.word, letterSpacing * (fontSize / baseSize));
            }

            const drawX = cx - wordW / 2;
            const drawY = centerY - fontSize * 0.54;
            const isBottomActive = targetSlot === slotCount - 1;
            const wordColor = (isBottomActive && highlightEnabled) ? activeTextColor : baseTextColor;
            const strokeW = useStroke ? baseBorderW * clamp(fontSize / baseSize, 0.52, 1.32) : 0;

            ctx.save();
            ctx.globalAlpha = globalAlpha * wordAlpha;
            ctx.font = fontStr;
            if (isBottomActive && s.dynamic_box) {
                this._drawDynamicHighlightBox(ctx, s, {
                    x: drawX,
                    y: drawY,
                    w: wordW,
                    h: fontSize * 1.06,
                }, {
                    sizeRatio: fontSize / Math.max(1, baseSize),
                    wordStart: wObj.start,
                    wordEnd: wObj.end,
                    currentTime,
                });
            }
            if (s.stroke_expand_enabled) {
                this._renderWordStrokeExpand(ctx, s, wObj.word, drawX, drawY, fontStr, letterSpacing * (fontSize / baseSize));
            }
            this._drawWord(
                ctx, wObj.word, drawX, drawY, wordColor,
                useStroke && !s.stroke_expand_enabled, outlineColor, strokeW, outlineAlpha,
                shadowBlur, shadowOffX, shadowOffY, shadowColor, shadowAlpha,
                letterSpacing * (fontSize / baseSize), s
            );
            ctx.restore();
        }

        ctx.restore();
    }

    _renderWordRandomPosition(s, segment, currentTime, videoW, videoH) {
        const segStart = Number(segment.start) || 0;
        const segEnd = Number(segment.end) || segStart;
        if (currentTime < segStart || currentTime > segEnd) return;
        const ctx = this.ctx;
        const words = this._getTimedWords(segment);
        if (!words.length) return;

        let activeIdx = words.findIndex(w => currentTime >= w.start && currentTime <= w.end);
        if (activeIdx < 0) {
            for (let k = words.length - 1; k >= 0; k--) {
                if (currentTime >= words[k].start - 1e-6) {
                    activeIdx = k;
                    break;
                }
            }
            if (activeIdx < 0) activeIdx = 0;
        }

        const wordInfo = words[activeIdx];
        const wordStr = wordInfo.word;
        const seedVal = parseInt(s.scatter_seed) || 1;

        const fontFamily = s.font_family || 'Arial';
        const fallbackFamily = _resolveGenericFallback(fontFamily);
        const fontWeight = _resolveFontWeight(s.font_weight, s.bold !== false ? 700 : 400, s.bold);
        const italic = s.italic || false;
        const textDirection = (typeof ReelsTextDirection !== 'undefined')
            ? ReelsTextDirection.resolve(s.text_direction, segment.edited_text || segment.text || wordStr)
            : 'ltr';
        ctx.direction = textDirection;
        ctx.textAlign = 'left';
        const letterSpacing = (textDirection === 'rtl' || requiresComplexScriptShaping(wordStr)) ? 0 : (s.letter_spacing || 0);
        const minScale = Number(s.scatter_min_scale ?? 0.95);
        const maxScale = Math.max(minScale, Number(s.scatter_max_scale ?? 1.35));
        const minRotate = Number(s.scatter_min_rotate ?? -6);
        const maxRotate = Math.max(minRotate, Number(s.scatter_max_rotate ?? 6));

        const scaleRand = this._seededRand((activeIdx + 1) * 13.91 + (segment.start || 0) * 64.81 + seedVal * 56.73);
        const rotateRand = this._seededRand((activeIdx + 1) * 57.23 + (segment.start || 0) * 111.43 + seedVal * 67.89);
        const xRand = this._seededRand((activeIdx + 1) * 29.57 + (segment.start || 0) * 101.37 + seedVal * 34.57);
        const yRand = this._seededRand((activeIdx + 1) * 43.19 + (segment.start || 0) * 89.23 + seedVal * 45.69);

        const scale = minScale + scaleRand * (maxScale - minScale);
        const angle = minRotate + rotateRand * (maxRotate - minRotate);
        const scaledFontSize = (s.fontsize || 70) * scale;
        const fontStr = `${italic ? 'italic ' : ''}${fontWeight} ${scaledFontSize}px "${fontFamily}", ${fallbackFamily}`;
        ctx.font = fontStr;
        ctx.textBaseline = 'top';

        const wordW = this._measureTextWithSpacing(ctx, wordStr, letterSpacing * scale);
        const wordH = scaledFontSize * 1.2;
        const padLeft = s.use_box ? (s.box_padding_left ?? s.box_padding_x ?? 16) * scale : 0;
        const padRight = s.use_box ? (s.box_padding_right ?? s.box_padding_x ?? 16) * scale : 0;
        const padTop = s.use_box ? (s.box_padding_top ?? s.box_padding_y ?? 12) * scale : 0;
        const padBottom = s.use_box ? (s.box_padding_bottom ?? s.box_padding_y ?? 12) * scale : 0;
        const boxW = wordW + padLeft + padRight;
        const boxH = wordH + padTop + padBottom;

        let leftLimit;
        let rightLimit;
        let topLimit;
        let bottomLimit;
        if (s.random_position_use_layout_range !== false) {
            const centerX = (typeof s.pos_x === 'number' && s.pos_x <= 1) ? s.pos_x * videoW : (s.pos_x || videoW / 2);
            const centerY = (typeof s.pos_y === 'number' && s.pos_y <= 1) ? s.pos_y * videoH : (s.pos_y || videoH * 0.5);
            const rangeW = Math.max(20, Math.min(120, parseFloat(s.wrap_width_percent) || 70)) / 100 * videoW;
            const rangeH = Math.max(10, Math.min(100, parseFloat(s.random_position_height_percent) || 35)) / 100 * videoH;
            leftLimit = centerX - rangeW / 2;
            rightLimit = centerX + rangeW / 2;
            topLimit = centerY - rangeH / 2;
            bottomLimit = centerY + rangeH / 2;
        } else {
            leftLimit = (s.scatter_area_left ?? 15) / 100 * videoW;
            rightLimit = (s.scatter_area_right ?? 85) / 100 * videoW;
            topLimit = (s.scatter_area_top ?? 25) / 100 * videoH;
            bottomLimit = (s.scatter_area_bottom ?? 75) / 100 * videoH;
        }
        let renderX = leftLimit + xRand * Math.max(0, rightLimit - leftLimit);
        let renderY = topLimit + yRand * Math.max(0, bottomLimit - topLimit);
        if (boxW < videoW) renderX = Math.max(boxW / 2, Math.min(videoW - boxW / 2, renderX));
        if (boxH < videoH) renderY = Math.max(boxH / 2, Math.min(videoH - boxH / 2, renderY));

        const progress = Math.max(0, Math.min(1, (currentTime - wordInfo.start) / Math.max(0.001, wordInfo.end - wordInfo.start)));
        const popDur = Math.max(0.04, Number(s.word_pop_random_duration ?? 0.18));
        const localT = Math.min(1, (currentTime - wordInfo.start) / popDur);
        const ease = 1 - Math.pow(1 - localT, 3);
        const popScale = (0.82 + 0.18 * ease) * (s.highlight_scale_enabled ? Math.max(0.5, Math.min(3.0, (Number(s.highlight_scale) || 125) / 100)) : 1.0);
        const fadeOut = progress > 0.82 ? Math.max(0, 1 - (progress - 0.82) / 0.18) : 1;

        ctx.save();
        ctx.globalAlpha *= fadeOut;
        ctx.translate(renderX, renderY);
        ctx.rotate(angle * Math.PI / 180);
        ctx.scale(popScale, popScale);

        const bx = -boxW / 2;
        const by = -boxH / 2;
        const wordX = -wordW / 2;
        const wordY = -wordH / 2;

        if (s.use_box) {
            ctx.save();
            const preAlpha = ctx.globalAlpha;
            ctx.fillStyle = s.color_bg || '#000000';
            ctx.globalAlpha *= (s.opacity_bg ?? 180) / 255;
            this._roundRect(ctx, bx, by, boxW, boxH, (s.box_radius || 10) * scale);
            ctx.fill();
            const swBoxBorderW = Math.max(0, Number(s.box_border_width) || 0) * scale;
            if (swBoxBorderW > 0) {
                ctx.globalAlpha = preAlpha;
                ctx.strokeStyle = s.box_border_color || '#FFE600';
                ctx.lineWidth = swBoxBorderW;
                ctx.lineJoin = 'round';
                ctx.stroke();
            }
            ctx.restore();
        }

        if (s.dynamic_box) {
            this._drawDynamicHighlightBox(ctx, s, {
                x: wordX,
                y: wordY,
                w: wordW,
                h: wordH,
            }, {
                sizeRatio: scale,
                wordStart: wordInfo.start,
                wordEnd: wordInfo.end,
                currentTime,
            });
        }

        const useStroke = s.use_stroke !== false;
        const outlineColor = s.color_outline || '#3E2723';
        const borderW = (s.border_width || 3) * scale;
        const shadowBlur = s.shadow_blur || 0;
        const shadowOffX = s.shadow_offset_x ?? 0;
        const shadowOffY = s.shadow_offset_y ?? 2;
        const shadowColor = s.color_shadow || '#000000';
        const shadowAlpha = (s.opacity_shadow || 150) / 255;
        const { textColor: singleTextColor, highColor: singleHighColor, highlightEnabled } =
            this._resolveTextAndHighlightColors(s, { defaultText: '#FFFFFF', defaultHigh: s.color_text || '#FFFFFF' });
        const wordColor = highlightEnabled ? singleHighColor : singleTextColor;

        this._drawWord(ctx, wordStr, wordX, wordY, wordColor,
            useStroke && !s.stroke_expand_enabled, outlineColor, borderW, 1,
            shadowBlur * scale, shadowOffX * scale, shadowOffY * scale, shadowColor, shadowAlpha, letterSpacing * scale, s);
        ctx.restore();
    }
}

function _resolveFontWeight(weight, fallback = 700, bold = undefined) {
    const n = parseInt(weight, 10);
    let base = Number.isFinite(n) ? n : fallback;
    if (bold === true && base < 600) base = 700;
    else if (bold === false && base >= 600) base = 400;
    return Math.max(100, Math.min(900, base));
}

const _MULTILINGUAL_SANS_FALLBACK = '"Segoe UI", "Leelawadee UI", "Myanmar Text", "Nirmala UI", "Tahoma", "Noto Sans", "Microsoft YaHei", sans-serif';
const _MULTILINGUAL_SERIF_FALLBACK = '"Segoe UI", "Leelawadee UI", "Myanmar Text", "Nirmala UI", "Tahoma", "Noto Serif", "Microsoft YaHei", serif';

function _resolveGenericFallback(fontFamily) {
    if (typeof window !== 'undefined' && typeof window.getFontManager === 'function') {
        try {
            const meta = window.getFontManager()?._getFontMetadata?.(fontFamily);
            if (meta && (meta.category === 'serif' || meta.subCategory === 'serif')) return _MULTILINGUAL_SERIF_FALLBACK;
        } catch (_) {}
    }
    const f = String(fontFamily || '').toLowerCase();
    const serifHints = [
        'serif', 'times', 'georgia', 'playfair', 'crimson', 'lora', 'gelasio',
        'caslon', 'vidaloka', 'yeseva', 'dm serif', 'young serif', 'rye',
        'song', 'ming', 'mincho', 'cinzel', 'castoro', 'marcellus', 'rozha',
        'gloock', 'bellefair', 'caudex', 'mate sc', 'yuji syuku', 'cormorant',
        'chonburi', 'didone', 'rufina', 'trirong', 'taviraj', 'alike',
        'bentham', 'radley', 'fanwood', 'italiana',
    ];
    return serifHints.some(k => f.includes(k)) ? _MULTILINGUAL_SERIF_FALLBACK : _MULTILINGUAL_SANS_FALLBACK;
}

// ═══════════════════════════════════════════════════════
// SRT Parser
// ═══════════════════════════════════════════════════════

function parseSRT(srtContent) {
    const segments = [];
    const blocks = srtContent.trim().split(/\n\s*\n/);
    for (const block of blocks) {
        const lines = block.trim().split('\n');
        if (lines.length < 3) continue;
        const index = parseInt(lines[0]);
        const timeMatch = lines[1].match(
            /(\d{2}):(\d{2}):(\d{2})[,.](\d{3})\s*-->\s*(\d{2}):(\d{2}):(\d{2})[,.](\d{3})/
        );
        if (!timeMatch) continue;
        const start = +timeMatch[1] * 3600 + +timeMatch[2] * 60 + +timeMatch[3] + +timeMatch[4] / 1000;
        const end = +timeMatch[5] * 3600 + +timeMatch[6] * 60 + +timeMatch[7] + +timeMatch[8] / 1000;
        const text = lines.slice(2).join('\n');
        segments.push({ index, start, end, text, words: [] });
    }
    return segments;
}

function formatSRTTime(seconds) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    const ms = Math.round((seconds % 1) * 1000);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

// ═══════════════════════════════════════════════════════
// ASS Generator (enhanced from AutoSub)
// ═══════════════════════════════════════════════════════

function generateASS(segments, style) {
    const s = style || {};
    const fontFamily = s.font_family || 'Arial';
    const fontSize = s.fontsize || 70;
    const fontWeight = _resolveFontWeight(s.font_weight, s.bold !== false ? 700 : 400, s.bold);
    const bold = fontWeight >= 600 ? -1 : 0;
    const italic = s.italic ? -1 : 0;

    function toASSColor(hex, alpha = 0) {
        if (!hex) hex = '#FFFFFF';
        hex = hex.replace('#', '');
        if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
        const r = hex.substr(0, 2);
        const g = hex.substr(2, 2);
        const b = hex.substr(4, 2);
        const a = String(alpha.toString(16)).padStart(2, '0').toUpperCase();
        return `&H${a}${b}${g}${r}`;
    }

    const primaryColor = toASSColor(s.color_text || '#FFFFFF');
    const outlineColor = toASSColor(s.color_outline || '#3E2723');
    const shadowColor = toASSColor(s.color_shadow || '#000000', Math.round(255 - (s.opacity_shadow || 150)));
    const borderW = s.use_stroke !== false ? (s.border_width || 3) : 0;
    const shadowDist = Math.max(
        Math.abs(s.shadow_offset_x || 0),
        Math.abs(s.shadow_offset_y || 0),
        s.shadow_blur ? Math.min(s.shadow_blur, 4) : 0
    );
    const spacing = s.letter_spacing || 0;

    let alignment = 2;
    const posY = s.pos_y || 0.85;
    if (posY < 0.3) alignment = 8;
    else if (posY < 0.6) alignment = 5;

    const marginV = Math.max(0, Math.round((1 - (typeof posY === 'number' && posY <= 1 ? posY : 0.85)) * 100));

    const header = `[Script Info]
Title: Batch Reels Subtitle
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,${fontFamily},${fontSize},${primaryColor},${primaryColor},${outlineColor},${shadowColor},${bold},${italic},0,0,100,100,${spacing},0,1,${borderW},${shadowDist},${alignment},10,10,${marginV},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text`;

    function toASSTime(sec) {
        const h = Math.floor(sec / 3600);
        const m = Math.floor((sec % 3600) / 60);
        const s = sec % 60;
        return `${h}:${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`;
    }

    function buildSegmentOverrideTags(segStyle = {}) {
        if (!segStyle || typeof segStyle !== 'object') return '';
        let tags = '';
        const color = segStyle.color_text || segStyle.color;
        if (color) tags += `\\1c${toASSColor(color)}`;
        if (segStyle.color_outline) tags += `\\3c${toASSColor(segStyle.color_outline)}`;
        if (segStyle.fontsize) tags += `\\fs${Math.round(parseFloat(segStyle.fontsize) || fontSize)}`;
        if (segStyle.font_family) tags += `\\fn${String(segStyle.font_family).replace(/[{}\\]/g, '')}`;
        if (segStyle.font_weight !== undefined) tags += `\\b${Math.max(100, Math.min(900, parseInt(segStyle.font_weight, 10) || 400))}`;
        else if (segStyle.bold !== undefined) tags += `\\b${segStyle.bold ? 1 : 0}`;
        if (segStyle.italic !== undefined) tags += `\\i${segStyle.italic ? 1 : 0}`;
        if (segStyle.border_width !== undefined) tags += `\\bord${Math.max(0, parseFloat(segStyle.border_width) || 0)}`;
        const sx = typeof segStyle.pos_x === 'number' ? segStyle.pos_x : parseFloat(segStyle.pos_x);
        const sy = typeof segStyle.pos_y === 'number' ? segStyle.pos_y : parseFloat(segStyle.pos_y);
        if (Number.isFinite(sx) || Number.isFinite(sy)) {
            const px = Number.isFinite(sx) ? (sx <= 1 ? sx * 1920 : sx) : 960;
            const py = Number.isFinite(sy) ? (sy <= 1 ? sy * 1080 : sy) : 918;
            tags += `\\an5\\pos(${Math.round(px)},${Math.round(py)})`;
        }
        return tags;
    }

    const events = segments.map(seg => {
        const sourceText = seg.text || '';
        const rawText = sourceText.replace(/\n/g, '\\N');
        const segmentStyle = seg.style_override || seg.subtitle_style || {};
        let segOverrideTags = buildSegmentOverrideTags(segmentStyle);
        const directionSetting = segmentStyle.text_direction || s.text_direction || 'auto';
        const resolvedDirection = (typeof ReelsTextDirection !== 'undefined')
            ? ReelsTextDirection.resolve(directionSetting, sourceText)
            : 'ltr';
        const directionMark = resolvedDirection === 'rtl' ? '\u200F' : '\u200E';
        if (resolvedDirection === 'rtl') segOverrideTags += '\\fsp0';

        // ── 富文本 ASS 内联样式 ──
        if (seg.styled_ranges && seg.styled_ranges.length > 0 && typeof ReelsRichText !== 'undefined') {
            const chunks = ReelsRichText.splitByRanges(seg.text || '', seg.styled_ranges, {
                fontsize: fontSize,
                color: s.color_text || '#FFFFFF',
                bold: bold !== 0,
                font_weight: s.font_weight || (bold !== 0 ? 700 : 400),
                italic: italic !== 0,
            });
            let assText = '';
            for (const c of chunks) {
                let overrides = '';
                // 颜色覆盖
                if (c.style.color && c.style.color !== (s.color_text || '#FFFFFF')) {
                    overrides += `\\c${toASSColor(c.style.color)}`;
                }
                // 字号覆盖
                if (c.style.fontsize && c.style.fontsize !== fontSize) {
                    overrides += `\\fs${c.style.fontsize}`;
                }
                // 粗体覆盖
                if (c.style.bold !== undefined) {
                    const segBold = c.style.bold ? -1 : 0;
                    if (segBold !== bold) overrides += `\\b${segBold === -1 ? 1 : 0}`;
                }
                if (c.style.font_weight !== undefined) {
                    const segWeight = Math.max(100, Math.min(900, parseInt(c.style.font_weight, 10) || 400));
                    if (segWeight !== (parseInt(s.font_weight, 10) || (bold !== 0 ? 700 : 400))) overrides += `\\b${segWeight}`;
                }
                if (c.style.italic !== undefined) {
                    const segItalic = c.style.italic ? -1 : 0;
                    if (segItalic !== italic) {
                        overrides += `\\i${segItalic === -1 ? 1 : 0}`;
                    }
                }
                const segChunkText = c.text.replace(/\n/g, '\\N');
                if (overrides) {
                    assText += `{${overrides}}${segChunkText}`;
                } else {
                    assText += segChunkText;
                }
            }
            return `Dialogue: 0,${toASSTime(seg.start)},${toASSTime(seg.end)},Default,,0,0,0,,${segOverrideTags ? `{${segOverrideTags}}` : ''}${directionMark}${assText}`;
        }

        return `Dialogue: 0,${toASSTime(seg.start)},${toASSTime(seg.end)},Default,,0,0,0,,${segOverrideTags ? `{${segOverrideTags}}` : ''}${directionMark}${rawText}`;
    });

    return header + '\n' + events.join('\n') + '\n';
}

// ═══════════════════════════════════════════════════════
// Canvas 2D Synthetic Bold (Faux-Bold) Support
// ═══════════════════════════════════════════════════════
// Single-weight fonts (e.g. Anton, Bebas Neue, Pacifico, Lobster, Ma Shan Zheng,
// ZCOOL fonts, Impact, or single-file local/uploaded TTF/OTF fonts registered via
// FontFace) render identical glyph bitmaps at weight 400 and 700/900 in Chromium
// 2D Canvas. When Bold [B] (weight >= 600) is active and the font does not
// natively embolden at >=600 vs 400, synthesize faux-bold via micro-offset passes.
const _parsedFontStrCache = new Map();
const _syntheticBoldCache = new Map();
let _syntheticBoldProbeCanvas = null;
let _syntheticBoldProbeCtx = null;

function invalidateSyntheticBoldCache() {
    _syntheticBoldCache.clear();
}

function _parseCanvasFontForSyntheticBold(fontStr) {
    if (!fontStr || typeof fontStr !== 'string') return null;
    if (!/\b(bold|[6-9]00)\b/i.test(fontStr)) return null;
    const cached = _parsedFontStrCache.get(fontStr);
    if (cached !== undefined) return cached;

    const m = fontStr.match(/^(?:(italic|oblique|normal)\s+)*?(bold|[6-9]00)\s+(?:(?:italic|oblique|normal)\s+)*?(\d+(?:\.\d+)?)px\s+(.+)$/i);
    if (!m) {
        _parsedFontStrCache.set(fontStr, null);
        return null;
    }
    const prefix = fontStr.slice(0, fontStr.length - m[4].length);
    const italic = /\b(italic|oblique)\b/i.test(prefix);
    const rawWeight = m[2].toLowerCase();
    const weight = rawWeight === 'bold' ? 700 : (parseInt(rawWeight, 10) || 700);
    const fontSize = parseFloat(m[3]) || 0;
    const familyList = m[4].trim();
    const primaryFamily = familyList.split(',')[0].trim().replace(/^["']|["']$/g, '').trim();
    const res = (fontSize >= 14 && primaryFamily)
        ? { italic, weight, fontSize, familyList, primaryFamily }
        : null;
    if (_parsedFontStrCache.size > 600) _parsedFontStrCache.clear();
    _parsedFontStrCache.set(fontStr, res);
    return res;
}

function _needsCanvasSyntheticBold(parsed, origFillText) {
    if (!parsed || !parsed.primaryFamily || parsed.fontSize < 14) return false;
    const key = `${parsed.primaryFamily.toLowerCase()}|${parsed.italic ? 1 : 0}|${parsed.weight}`;
    if (_syntheticBoldCache.has(key)) {
        return _syntheticBoldCache.get(key);
    }
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
        return false;
    }
    try {
        if (!_syntheticBoldProbeCanvas) {
            _syntheticBoldProbeCanvas = document.createElement('canvas');
            _syntheticBoldProbeCanvas.width = 160;
            _syntheticBoldProbeCanvas.height = 48;
            _syntheticBoldProbeCtx = _syntheticBoldProbeCanvas.getContext('2d', { willReadFrequently: true });
        }
        const pctx = _syntheticBoldProbeCtx;
        if (!pctx || typeof pctx.getImageData !== 'function') return false;

        const stylePrefix = parsed.italic ? 'italic ' : 'normal ';
        const sample = 'HMg国永8';
        const w = _syntheticBoldProbeCanvas.width;
        const h = _syntheticBoldProbeCanvas.height;

        const measurePass = (weightVal) => {
            pctx.clearRect(0, 0, w, h);
            pctx.fillStyle = '#ffffff';
            pctx.textBaseline = 'alphabetic';
            pctx.font = `${stylePrefix}${weightVal} 28px ${parsed.familyList}`;
            const width = typeof pctx.measureText === 'function' ? pctx.measureText(sample).width : 0;
            origFillText.call(pctx, sample, 6, 34);
            const data = pctx.getImageData(0, 0, w, h).data;
            let alphaSum = 0;
            for (let i = 3; i < data.length; i += 4) {
                alphaSum += data[i];
            }
            return { width, alphaSum };
        };

        const normalMetrics = measurePass(400);
        if (normalMetrics.alphaSum <= 0) {
            return false;
        }
        const boldMetrics = measurePass(parsed.weight);
        // If native bold increases ink coverage by >3.5% or changes glyph advance width,
        // the font already has a working bold face in Canvas.
        const hasNativeBold = (boldMetrics.alphaSum > normalMetrics.alphaSum * 1.035) ||
            (Math.abs(boldMetrics.width - normalMetrics.width) > 0.35);
        const needsSynthetic = !hasNativeBold;

        const fontReady = !document.fonts || typeof document.fonts.check !== 'function' ||
            document.fonts.check(`${stylePrefix}${parsed.weight} 28px "${parsed.primaryFamily}"`);
        if (fontReady) {
            if (_syntheticBoldCache.size > 400) _syntheticBoldCache.clear();
            _syntheticBoldCache.set(key, needsSynthetic);
        }
        return needsSynthetic;
    } catch (_) {
        return false;
    }
}

function installCanvasSyntheticBoldSupport(targetProto) {
    const proto = targetProto || (typeof CanvasRenderingContext2D !== 'undefined' ? CanvasRenderingContext2D.prototype : null);
    if (!proto || proto._vkSyntheticBoldInstalled) return;
    const origFillText = proto.fillText;
    const origStrokeText = proto.strokeText;
    if (typeof origFillText !== 'function' || typeof origStrokeText !== 'function') return;

    const callFill = (ctx, text, x, y, maxWidth) => {
        if (maxWidth !== undefined) origFillText.call(ctx, text, x, y, maxWidth);
        else origFillText.call(ctx, text, x, y);
    };
    const callStroke = (ctx, text, x, y, maxWidth) => {
        if (maxWidth !== undefined) origStrokeText.call(ctx, text, x, y, maxWidth);
        else origStrokeText.call(ctx, text, x, y);
    };

    proto.fillText = function vkSyntheticBoldFillText(text, x, y, maxWidth) {
        if (!text || this._vkDisableSyntheticBold) {
            return callFill(this, text, x, y, maxWidth);
        }
        const parsed = _parseCanvasFontForSyntheticBold(this.font);
        if (!parsed || !_needsCanvasSyntheticBold(parsed, origFillText)) {
            return callFill(this, text, x, y, maxWidth);
        }
        const factorX = parsed.weight >= 800 ? 0.036 : 0.026;
        const factorY = parsed.weight >= 800 ? 0.016 : 0.012;
        const dx = Math.max(0.8, Math.min(5.5, parsed.fontSize * factorX));
        const dy = Math.max(0.4, Math.min(2.8, parsed.fontSize * factorY));

        // 1. Center pass (draws shadow if enabled)
        callFill(this, text, x, y, maxWidth);

        // 2. Micro-offset embolden passes with shadow suppressed
        const hasShadow = (this.shadowBlur > 0) || (this.shadowOffsetX !== 0) || (this.shadowOffsetY !== 0);
        let prevShadowColor, prevShadowBlur, prevShadowOx, prevShadowOy;
        if (hasShadow) {
            prevShadowColor = this.shadowColor;
            prevShadowBlur = this.shadowBlur;
            prevShadowOx = this.shadowOffsetX;
            prevShadowOy = this.shadowOffsetY;
            this.shadowColor = 'rgba(0,0,0,0)';
            this.shadowBlur = 0;
            this.shadowOffsetX = 0;
            this.shadowOffsetY = 0;
        }
        try {
            callFill(this, text, x - dx * 0.5, y, maxWidth);
            callFill(this, text, x + dx * 0.5, y, maxWidth);
            if ((this.globalAlpha ?? 1) >= 0.95) {
                callFill(this, text, x, y - dy * 0.5, maxWidth);
                callFill(this, text, x, y + dy * 0.5, maxWidth);
            }
        } finally {
            if (hasShadow) {
                this.shadowColor = prevShadowColor;
                this.shadowBlur = prevShadowBlur;
                this.shadowOffsetX = prevShadowOx;
                this.shadowOffsetY = prevShadowOy;
            }
        }
    };

    proto.strokeText = function vkSyntheticBoldStrokeText(text, x, y, maxWidth) {
        if (!text || this._vkDisableSyntheticBold) {
            return callStroke(this, text, x, y, maxWidth);
        }
        const parsed = _parseCanvasFontForSyntheticBold(this.font);
        if (!parsed || !_needsCanvasSyntheticBold(parsed, origFillText)) {
            return callStroke(this, text, x, y, maxWidth);
        }
        const factorX = parsed.weight >= 800 ? 0.036 : 0.026;
        const factorY = parsed.weight >= 800 ? 0.016 : 0.012;
        const dx = Math.max(0.8, Math.min(5.5, parsed.fontSize * factorX));
        const dy = Math.max(0.4, Math.min(2.8, parsed.fontSize * factorY));

        callStroke(this, text, x - dx * 0.5, y, maxWidth);
        const hasShadow = (this.shadowBlur > 0) || (this.shadowOffsetX !== 0) || (this.shadowOffsetY !== 0);
        let prevShadowColor, prevShadowBlur, prevShadowOx, prevShadowOy;
        if (hasShadow) {
            prevShadowColor = this.shadowColor;
            prevShadowBlur = this.shadowBlur;
            prevShadowOx = this.shadowOffsetX;
            prevShadowOy = this.shadowOffsetY;
            this.shadowColor = 'rgba(0,0,0,0)';
            this.shadowBlur = 0;
            this.shadowOffsetX = 0;
            this.shadowOffsetY = 0;
        }
        try {
            callStroke(this, text, x + dx * 0.5, y, maxWidth);
            callStroke(this, text, x, y - dy * 0.5, maxWidth);
            callStroke(this, text, x, y + dy * 0.5, maxWidth);
        } finally {
            if (hasShadow) {
                this.shadowColor = prevShadowColor;
                this.shadowBlur = prevShadowBlur;
                this.shadowOffsetX = prevShadowOx;
                this.shadowOffsetY = prevShadowOy;
            }
        }
    };

    proto._vkSyntheticBoldInstalled = true;
}

installCanvasSyntheticBoldSupport();
if (typeof document !== 'undefined' && document.fonts && typeof document.fonts.addEventListener === 'function') {
    document.fonts.addEventListener('loadingdone', () => invalidateSyntheticBoldCache());
}

ReelsCanvasRenderer.installCanvasSyntheticBoldSupport = installCanvasSyntheticBoldSupport;
ReelsCanvasRenderer.invalidateSyntheticBoldCache = invalidateSyntheticBoldCache;
ReelsCanvasRenderer._parseCanvasFontForSyntheticBold = _parseCanvasFontForSyntheticBold;

// ═══════════════════════════════════════════════════════════════════════════
// ✨ Stop-Motion Hand-Drawn Jumping Edge Border & 5-Ray Doodle Sparkles
//    (Shared by ReelsCanvasRenderer `free_scatter_orbit` & ReelsOverlay `decor`)
// ═══════════════════════════════════════════════════════════════════════════
function _doodleHashSigned(a, b) {
    let h = (Math.imul((a | 0) + 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x7f4a7c15, 0xc2b2ae35)) >>> 0;
    h ^= h >>> 15;
    h = Math.imul(h, 0x2c1b3c6d) >>> 0;
    h ^= h >>> 12;
    return (h / 2147483647.5) - 1.0; // [-1, 1]
}

function _drawJumpingFiveRayBurst(ctx, bx, by, rayLen, centerAngleRad, boilTick, seed, color, lineWidth) {
    ctx.save();
    ctx.strokeStyle = color || '#FFFFFF';
    ctx.lineWidth = Math.max(1.5, lineWidth || 3.6);
    ctx.lineCap = 'round';
    for (let ri = -2; ri <= 2; ri++) {
        const jAng = _doodleHashSigned(boilTick, seed + ri * 13) * 0.085;
        const jLen = 1 + _doodleHashSigned(boilTick + 7, seed + ri * 29) * 0.22;
        const ang = centerAngleRad + ri * 0.34 + jAng;
        const r0 = rayLen * (0.36 + (Math.abs(ri) % 2) * 0.08);
        const r1 = rayLen * (ri === 0 ? 1.18 : (Math.abs(ri) === 1 ? 1.0 : 0.82)) * jLen;
        ctx.beginPath();
        ctx.moveTo(bx + Math.cos(ang) * r0, by + Math.sin(ang) * r0);
        ctx.lineTo(bx + Math.cos(ang) * r1, by + Math.sin(ang) * r1);
        ctx.stroke();
    }
    ctx.restore();
}

function drawJumpingDoodleBorder(ctx, x, y, w, h, currentTime, opts = {}) {
    if (!ctx || w <= 20 || h <= 20) return;
    const u = Math.min(w / 1080, h / 1920);
    const variant = String(opts.variant || 'chalk_white');
    const boilTick = Math.floor(Math.max(0, Number(currentTime) || 0) * 7.5);
    const inset = Math.max(18, 34 * u);
    const primaryCol = opts.color || (variant === 'sacred_gold' ? '#FDE047' : (variant === 'xmas_lights' ? '#FEF08A' : '#FFFFFF'));
    const secondaryCol = variant === 'sacred_gold'
        ? 'rgba(245, 158, 11, 0.58)'
        : (variant === 'xmas_lights' ? 'rgba(34, 197, 94, 0.78)' : 'rgba(255, 255, 255, 0.52)');

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const left = x + inset;
    const right = x + w - inset;
    const top = y + inset;
    const bottom = y + h - inset;

    // Draw two boiling hand-sketched perimeter passes so edges visibly jump/wiggle like hand-drawn animation
    const drawBoilEdge = (x0, y0, x1, y1, steps, passSeed, strokeCol, lw, amp) => {
        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = lw;
        ctx.beginPath();
        for (let i = 0; i <= steps; i++) {
            const f = i / steps;
            const jx = (i === 0 || i === steps)
                ? _doodleHashSigned(boilTick, passSeed + i) * amp * 0.5
                : _doodleHashSigned(boilTick, passSeed + i * 17) * amp;
            const jy = (i === 0 || i === steps)
                ? _doodleHashSigned(boilTick + 3, passSeed + i) * amp * 0.5
                : _doodleHashSigned(boilTick + 5, passSeed + i * 23) * amp;
            const px = x0 + (x1 - x0) * f + jx;
            const py = y0 + (y1 - y0) * f + jy;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
        }
        ctx.stroke();
    };

    const amp1 = 4.6 * u;
    const amp2 = 6.2 * u;
    // Outer secondary sketch pass
    drawBoilEdge(left, top, right, top, 12, 101, secondaryCol, Math.max(1.5, 2.6 * u), amp2);
    drawBoilEdge(right, top, right, bottom, 20, 211, secondaryCol, Math.max(1.5, 2.6 * u), amp2);
    drawBoilEdge(right, bottom, left, bottom, 12, 307, secondaryCol, Math.max(1.5, 2.6 * u), amp2);
    drawBoilEdge(left, bottom, left, top, 20, 409, secondaryCol, Math.max(1.5, 2.6 * u), amp2);

    // Primary crisp chalk/marker jumping pass
    drawBoilEdge(left + 4 * u, top + 4 * u, right - 4 * u, top + 4 * u, 11, 503, primaryCol, Math.max(2, 4.0 * u), amp1);
    drawBoilEdge(right - 4 * u, top + 4 * u, right - 4 * u, bottom - 4 * u, 19, 607, primaryCol, Math.max(2, 4.0 * u), amp1);
    drawBoilEdge(right - 4 * u, bottom - 4 * u, left + 4 * u, bottom - 4 * u, 11, 709, primaryCol, Math.max(2, 4.0 * u), amp1);
    drawBoilEdge(left + 4 * u, bottom - 4 * u, left + 4 * u, top + 4 * u, 19, 811, primaryCol, Math.max(2, 4.0 * u), amp1);

    // 4 Corner 5-ray jumping hand-drawn doodle bursts pointing inward/outward playfully
    const rayCol = variant === 'xmas_lights' ? '#FDE047' : primaryCol;
    _drawJumpingFiveRayBurst(ctx, left + 18 * u, top + 18 * u, 26 * u, Math.PI * 0.25, boilTick, 901, rayCol, 3.6 * u);
    _drawJumpingFiveRayBurst(ctx, right - 18 * u, top + 18 * u, 26 * u, Math.PI * 0.75, boilTick, 919, rayCol, 3.6 * u);
    _drawJumpingFiveRayBurst(ctx, right - 18 * u, bottom - 18 * u, 26 * u, -Math.PI * 0.75, boilTick, 937, rayCol, 3.6 * u);
    _drawJumpingFiveRayBurst(ctx, left + 18 * u, bottom - 18 * u, 26 * u, -Math.PI * 0.25, boilTick, 953, rayCol, 3.6 * u);

    // Variant-specific jumping accents along the 4 edges
    const drawFourPointStar = (sx, sy, sr, col) => {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(sx, sy - sr);
        ctx.quadraticCurveTo(sx + sr * 0.18, sy - sr * 0.18, sx + sr, sy);
        ctx.quadraticCurveTo(sx + sr * 0.18, sy + sr * 0.18, sx, sy + sr);
        ctx.quadraticCurveTo(sx - sr * 0.18, sy + sr * 0.18, sx - sr, sy);
        ctx.quadraticCurveTo(sx - sr * 0.18, sy - sr * 0.18, sx, sy - sr);
        ctx.closePath();
        ctx.fill();
    };

    if (variant === 'xmas_lights') {
        const bulbPalette = ['#EF4444', '#FACC15', '#22C55E', '#38BDF8', '#FFFBEB'];
        const pts = [];
        for (let i = 1; i <= 5; i++) pts.push([left + ((right - left) * i) / 6, top]);
        for (let i = 1; i <= 8; i++) pts.push([right, top + ((bottom - top) * i) / 9]);
        for (let i = 1; i <= 5; i++) pts.push([right - ((right - left) * i) / 6, bottom]);
        for (let i = 1; i <= 8; i++) pts.push([left, bottom - ((bottom - top) * i) / 9]);
        pts.forEach(([px, py], bi) => {
            const jx = _doodleHashSigned(boilTick, 1200 + bi * 11) * 5.5 * u;
            const jy = _doodleHashSigned(boilTick + 2, 1300 + bi * 17) * 5.5 * u;
            const col = bulbPalette[(bi + boilTick) % bulbPalette.length];
            const br = (7.5 + ((bi + boilTick) % 2) * 2.5) * u;
            ctx.fillStyle = col;
            ctx.beginPath();
            ctx.arc(px + jx, py + jy, br, 0, Math.PI * 2);
            ctx.fill();
            if (bi % 4 === 0) {
                drawFourPointStar(px + jx, py + jy, br * 1.9, '#FFFFFF');
            }
        });
    } else {
        const starCol = variant === 'sacred_gold' ? '#FEF08A' : primaryCol;
        const anchors = [
            [x + w * 0.5, top], [x + w * 0.5, bottom],
            [left, y + h * 0.33], [right, y + h * 0.33],
            [left, y + h * 0.67], [right, y + h * 0.67],
        ];
        anchors.forEach(([ax, ay], ai) => {
            const jx = _doodleHashSigned(boilTick, 1500 + ai * 19) * 5 * u;
            const jy = _doodleHashSigned(boilTick + 4, 1600 + ai * 23) * 5 * u;
            const sr = (11 + ((boilTick + ai) % 3) * 3.5) * u;
            drawFourPointStar(ax + jx, ay + jy, sr, starCol);
        });
    }

    ctx.restore();
}

// ═══════════════════════════════════════════════════════
// Exports
// ═══════════════════════════════════════════════════════

if (typeof window !== 'undefined') {
    window.ReelsCanvasRenderer = ReelsCanvasRenderer;
    window.drawJumpingDoodleBorder = drawJumpingDoodleBorder;
    window.drawHolidayStickerIcon = drawHolidayStickerIcon;
    window.parseSRT = parseSRT;
    window.formatSRTTime = formatSRTTime;
    window.generateASS = generateASS;
    window.installCanvasSyntheticBoldSupport = installCanvasSyntheticBoldSupport;
    window.invalidateSyntheticBoldCache = invalidateSyntheticBoldCache;
}
if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        ReelsCanvasRenderer,
        HOLIDAY_ICON_CATALOG,
        VIRAL_MORPH_STICKER_SPECS: _VIRAL_MORPH_STICKER_SPECS,
        drawJumpingDoodleBorder,
        drawHolidayStickerIcon,
        parseSRT,
        formatSRTTime,
        generateASS,
        getSubtitleLayoutMaxScale,
        getTopBaselineGlyphBounds,
        getAmbientGlowCompositeOperation,
        installCanvasSyntheticBoldSupport,
        invalidateSyntheticBoldCache,
        matchSentenceFaithIcons,
        getWritingGraphemes,
        getRenderableCharUnits,
        requiresComplexScriptShaping,
        _resolveGenericFallback,
    };
}
