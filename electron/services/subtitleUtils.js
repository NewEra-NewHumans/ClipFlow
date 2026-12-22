/**
 * 字幕工具函数 — 完整移植自 core/subtitle_utils.py
 */
const fs = require('fs');
const path = require('path');

// ==================== 语言配置 ====================
const LANGUAGES = {
    "en": { code: "en", language: "english", name: "英语", aliases: ["英文", "美国", "英国", "加拿大", "澳大利亚", "usa", "uk english"] },
    "zh": { code: "zh", language: "chinese", name: "中文", aliases: ["汉语", "普通话", "国语", "简体中文", "繁体中文", "中国", "台湾", "mandarin", "zh-cn", "zh-tw", "zh-hans", "zh-hant"] },
    "de": { code: "de", language: "german", name: "德语", aliases: ["德国", "德文", "奥地利", "deutsch", "germany"] },
    "es": { code: "es", language: "spanish", name: "西班牙语", aliases: ["西语", "西班牙", "拉美", "墨西哥", "español", "espanol", "spain", "mexico"] },
    "ru": { code: "ru", language: "russian", name: "俄语", aliases: ["俄罗斯", "俄文", "russia", "русский"] },
    "ko": { code: "ko", language: "korean", name: "韩语", aliases: ["韩国", "韩文", "朝鲜语", "korea", "한국어"] },
    "fr": { code: "fr", language: "french", name: "法语", aliases: ["法国", "法文", "加拿大法语", "非洲法语", "france", "français", "francais"] },
    "ja": { code: "ja", language: "japanese", name: "日语", aliases: ["日本", "日文", "japan", "日本語"] },
    "pt": { code: "pt", language: "portuguese", name: "葡萄牙语", aliases: ["葡语", "葡萄牙", "巴西", "portugal", "brazil", "português", "pt-br"] },
    "tr": { code: "tr", language: "turkish", name: "土耳其语", aliases: ["土耳其", "土语", "turkey", "türkçe"] },
    "pl": { code: "pl", language: "polish", name: "波兰语", aliases: ["波兰", "poland", "polski"] },
    "ca": { code: "ca", language: "catalan", name: "加泰罗尼亚语", aliases: ["加泰语", "巴塞罗那"] },
    "nl": { code: "nl", language: "dutch", name: "荷兰语", aliases: ["荷兰", "比利时弗拉芒语", "netherlands", "holland", "nederlands"] },
    "ar": { code: "ar", language: "arabic", name: "阿拉伯语", aliases: ["阿语", "阿拉伯", "中东", "沙特", "阿联酋", "埃及", "摩洛哥", "伊拉克", "arab", "العربية"] },
    "sv": { code: "sv", language: "swedish", name: "瑞典语", aliases: ["瑞典", "sweden", "svenska"] },
    "it": { code: "it", language: "italian", name: "意大利语", aliases: ["意语", "意大利", "italy", "italiano"] },
    "id": { code: "id", language: "indonesian", name: "印尼语", aliases: ["印度尼西亚", "印尼", "indonesia", "bahasa indonesia"] },
    "hi": { code: "hi", language: "hindi", name: "印地语", label: "印地语 (印度)", aliases: ["印度", "印度语", "印地文", "北印度", "india", "हिन्दी"] },
    "fi": { code: "fi", language: "finnish", name: "芬兰语", aliases: ["芬兰", "finland", "suomi"] },
    "vi": { code: "vi", language: "vietnamese", name: "越南语", aliases: ["越南", "越语", "越文", "vietnam", "tiếng việt"] },
    "he": { code: "he", language: "hebrew", name: "希伯来语", aliases: ["以色列", "犹太", "希伯来", "israel", "iw", "עברית"] },
    "uk": { code: "uk", language: "ukrainian", name: "乌克兰语", aliases: ["乌克兰", "乌语", "ukraine", "українська"] },
    "el": { code: "el", language: "greek", name: "希腊语", aliases: ["希腊", "greece", "ελληνικά"] },
    "ms": { code: "ms", language: "malay", name: "马来语", aliases: ["马来西亚", "大马", "文莱", "malaysia", "bahasa melayu"] },
    "cs": { code: "cs", language: "czech", name: "捷克语", aliases: ["捷克", "czechia", "čeština"] },
    "ro": { code: "ro", language: "romanian", name: "罗马尼亚语", aliases: ["罗马尼亚", "摩尔多瓦", "romania", "română"] },
    "da": { code: "da", language: "danish", name: "丹麦语", aliases: ["丹麦", "denmark", "dansk"] },
    "hu": { code: "hu", language: "hungarian", name: "匈牙利语", aliases: ["匈牙利", "hungary", "magyar"] },
    "ta": { code: "ta", language: "tamil", name: "泰米尔语", label: "泰米尔语 (印度/新加坡/斯里兰卡)", aliases: ["印度泰米尔", "南印度", "斯里兰卡泰米尔", "新加坡泰米尔", "tamil nadu", "தமிழ்"] },
    "no": { code: "no", language: "norwegian", name: "挪威语", aliases: ["挪威", "norway", "norsk", "nb"] },
    "th": { code: "th", language: "thai", name: "泰语", label: "泰语 (泰国)", aliases: ["泰国", "泰文", "泰国语", "thailand", "ไทย"] },
    "ur": { code: "ur", language: "urdu", name: "乌尔都语", label: "乌尔都语 (巴基斯坦/印度)", aliases: ["巴基斯坦", "巴基斯坦语", "印巴", "pakistan", "india", "اردو"] },
    "hr": { code: "hr", language: "croatian", name: "克罗地亚语", aliases: ["克罗地亚", "croatia", "hrvatski"] },
    "bg": { code: "bg", language: "bulgarian", name: "保加利亚语", aliases: ["保加利亚", "bulgaria"] },
    "lt": { code: "lt", language: "lithuanian", name: "立陶宛语", aliases: ["立陶宛", "lithuania"] },
    "la": { code: "la", language: "latin", name: "拉丁语", aliases: ["拉丁文"] },
    "mi": { code: "mi", language: "maori", name: "毛利语", aliases: ["新西兰毛利", "new zealand"] },
    "ml": { code: "ml", language: "malayalam", name: "马拉雅拉姆语", label: "马拉雅拉姆语 (印度)", aliases: ["印度喀拉拉", "印度", "india", "മലയാളം"] },
    "cy": { code: "cy", language: "welsh", name: "威尔士语", aliases: ["威尔士", "wales"] },
    "sk": { code: "sk", language: "slovak", name: "斯洛伐克语", aliases: ["斯洛伐克", "slovakia"] },
    "te": { code: "te", language: "telugu", name: "泰卢固语", label: "泰卢固语 (印度)", aliases: ["印度泰卢固", "印度", "india", "తెలుగు"] },
    "fa": { code: "fa", language: "persian", name: "波斯语", label: "波斯语 (伊朗)", aliases: ["伊朗", "伊朗语", "波斯", "iran", "farsi", "فارسی"] },
    "lv": { code: "lv", language: "latvian", name: "拉脱维亚语", aliases: ["拉脱维亚", "latvia"] },
    "bn": { code: "bn", language: "bengali", name: "孟加拉语", label: "孟加拉语 (孟加拉/印度)", aliases: ["孟加拉", "孟加拉国", "印度西孟加拉", "bangladesh", "bangla", "india", "বাংলা"] },
    "sr": { code: "sr", language: "serbian", name: "塞尔维亚语", aliases: ["塞尔维亚", "serbia"] },
    "az": { code: "az", language: "azerbaijani", name: "阿塞拜疆语", aliases: ["阿塞拜疆", "azerbaijan"] },
    "sl": { code: "sl", language: "slovenian", name: "斯洛文尼亚语", aliases: ["斯洛文尼亚", "slovenia"] },
    "kn": { code: "kn", language: "kannada", name: "卡纳达语", label: "卡纳达语 (印度)", aliases: ["印度班加罗尔", "印度", "india", "ಕನ್ನಡ"] },
    "et": { code: "et", language: "estonian", name: "爱沙尼亚语", aliases: ["爱沙尼亚", "estonia"] },
    "mk": { code: "mk", language: "macedonian", name: "马其顿语", aliases: ["北马其顿", "macedonia"] },
    "br": { code: "br", language: "breton", name: "布列塔尼语", aliases: ["布列塔尼"] },
    "eu": { code: "eu", language: "basque", name: "巴斯克语", aliases: ["巴斯克"] },
    "is": { code: "is", language: "icelandic", name: "冰岛语", aliases: ["冰岛", "iceland"] },
    "hy": { code: "hy", language: "armenian", name: "亚美尼亚语", aliases: ["亚美尼亚", "armenia"] },
    "ne": { code: "ne", language: "nepali", name: "尼泊尔语", aliases: ["尼泊尔", "nepal", "नेपाली"] },
    "mn": { code: "mn", language: "mongolian", name: "蒙古语", aliases: ["蒙古", "外蒙", "mongolia"] },
    "bs": { code: "bs", language: "bosnian", name: "波斯尼亚语", aliases: ["波黑", "波斯尼亚", "bosnia"] },
    "kk": { code: "kk", language: "kazakh", name: "哈萨克语", aliases: ["哈萨克斯坦", "哈萨克", "kazakhstan"] },
    "sq": { code: "sq", language: "albanian", name: "阿尔巴尼亚语", aliases: ["阿尔巴尼亚", "科索沃", "albania"] },
    "sw": { code: "sw", language: "swahili", name: "斯瓦希里语", label: "斯瓦希里语 (肯尼亚/坦桑尼亚)", aliases: ["东非", "肯尼亚", "坦桑尼亚", "乌干达", "kenya", "tanzania", "kiswahili"] },
    "gl": { code: "gl", language: "galician", name: "加利西亚语", aliases: ["加利西亚"] },
    "mr": { code: "mr", language: "marathi", name: "马拉地语", label: "马拉地语 (印度)", aliases: ["印度孟买", "印度", "india", "मराठी"] },
    "pa": { code: "pa", language: "punjabi", name: "旁遮普语", label: "旁遮普语 (印度/巴基斯坦)", aliases: ["印度旁遮普", "印度", "巴基斯坦", "india", "ਪੰਜਾਬੀ"] },
    "si": { code: "si", language: "sinhala", name: "僧伽罗语", label: "僧伽罗语 (斯里兰卡)", aliases: ["斯里兰卡", "斯里兰卡语", "sri lanka", "සිංහල"] },
    "km": { code: "km", language: "khmer", name: "高棉语", label: "柬埔寨语 (高棉语)", aliases: ["柬埔寨语", "柬埔寨", "柬语", "高棉文", "cambodia", "cambodian", "ខ្មែរ", "ភាសាខ្មែរ"] },
    "sn": { code: "sn", language: "shona", name: "绍纳语", aliases: ["津巴布韦", "zimbabwe"] },
    "yo": { code: "yo", language: "yoruba", name: "约鲁巴语", aliases: ["尼日利亚", "nigeria"] },
    "so": { code: "so", language: "somali", name: "索马里语", aliases: ["索马里", "somalia"] },
    "af": { code: "af", language: "afrikaans", name: "南非荷兰语", label: "南非荷兰语 (南非)", aliases: ["南非", "南非语", "south africa"] },
    "oc": { code: "oc", language: "occitan", name: "奥克语", aliases: ["奥克"] },
    "ka": { code: "ka", language: "georgian", name: "格鲁吉亚语", aliases: ["格鲁吉亚", "georgia"] },
    "be": { code: "be", language: "belarusian", name: "白俄罗斯语", aliases: ["白俄罗斯", "belarus"] },
    "tg": { code: "tg", language: "tajik", name: "塔吉克语", aliases: ["塔吉克斯坦", "塔吉克", "tajikistan"] },
    "sd": { code: "sd", language: "sindhi", name: "信德语", aliases: ["信德", "巴基斯坦", "印度"] },
    "gu": { code: "gu", language: "gujarati", name: "古吉拉特语", label: "古吉拉特语 (印度)", aliases: ["印度古吉拉特", "印度", "india", "ગુજરાતી"] },
    "am": { code: "am", language: "amharic", name: "阿姆哈拉语", label: "阿姆哈拉语 (埃塞俄比亚)", aliases: ["埃塞俄比亚", "埃塞俄比亚语", "ethiopia", "አማርኛ"] },
    "yi": { code: "yi", language: "yiddish", name: "意第绪语", aliases: ["意第绪"] },
    "lo": { code: "lo", language: "lao", name: "老挝语", aliases: ["老挝", "寮国", "laos", "ລາວ"] },
    "uz": { code: "uz", language: "uzbek", name: "乌兹别克语", aliases: ["乌兹别克斯坦", "乌兹别克", "uzbekistan"] },
    "fo": { code: "fo", language: "faroese", name: "法罗语", aliases: ["法罗群岛"] },
    "ht": { code: "ht", language: "haitian creole", name: "海地克里奥尔语", label: "海地语 (海地克里奥尔语)", aliases: ["海地语", "海地", "海底语", "克里奥尔语", "海地克里奥尔", "haiti", "haitian", "kreyòl", "kreyol", "kreyòl ayisyen", "kreyol ayisyen"] },
    "ps": { code: "ps", language: "pashto", name: "普什图语", label: "普什图语 (阿富汗/巴基斯坦)", aliases: ["阿富汗", "阿富汗语", "afghanistan"] },
    "tk": { code: "tk", language: "turkmen", name: "土库曼语", aliases: ["土库曼斯坦", "土库曼", "turkmenistan"] },
    "nn": { code: "nn", language: "nynorsk", name: "新挪威语", aliases: ["新挪威"] },
    "mt": { code: "mt", language: "maltese", name: "马耳他语", aliases: ["马耳他", "malta"] },
    "sa": { code: "sa", language: "sanskrit", name: "梵语", aliases: ["梵文", "印度梵文"] },
    "lb": { code: "lb", language: "luxembourgish", name: "卢森堡语", aliases: ["卢森堡", "luxembourg"] },
    "my": { code: "my", language: "myanmar", name: "缅甸语", label: "缅甸语 (缅甸)", aliases: ["缅甸", "缅语", "缅文", "burmese", "burma", "မြန်မာ"] },
    "bo": { code: "bo", language: "tibetan", name: "藏语", aliases: ["藏文", "西藏"] },
    "tl": { code: "tl", language: "tagalog", name: "他加禄语", label: "菲律宾语 (他加禄语)", aliases: ["菲律宾语", "菲律宾", "菲语", "filipino", "philippines", "fil"] },
    "mg": { code: "mg", language: "malagasy", name: "马达加斯加语", aliases: ["马达加斯加", "madagascar"] },
    "as": { code: "as", language: "assamese", name: "阿萨姆语", label: "阿萨姆语 (印度)", aliases: ["印度阿萨姆", "印度", "india"] },
    "tt": { code: "tt", language: "tatar", name: "鞑靼语", aliases: ["鞑靼"] },
    "haw": { code: "haw", language: "hawaiian", name: "夏威夷语", aliases: ["夏威夷", "hawaii"] },
    "ln": { code: "ln", language: "lingala", name: "林加拉语", aliases: ["刚果", "congo"] },
    "ha": { code: "ha", language: "hausa", name: "豪萨语", aliases: ["尼日利亚", "西非", "nigeria"] },
    "ba": { code: "ba", language: "bashkir", name: "巴什基尔语", aliases: ["巴什基尔"] },
    "jw": { code: "jw", language: "javanese", name: "爪哇语", aliases: ["印尼爪哇", "jv"] },
    "su": { code: "su", language: "sundanese", name: "巽他语", aliases: ["印尼巽他"] },
    "yue": { code: "yue", language: "cantonese", name: "粤语", label: "粤语 (广东话/香港)", aliases: ["广东话", "白话", "香港", "澳门", "hong kong"] },
    "ku": { code: "ku", language: "kurdish", name: "库尔德语", aliases: ["库尔德", "伊拉克库尔德"] },
    "zu": { code: "zu", language: "zulu", name: "祖鲁语", aliases: ["南非祖鲁", "south africa"] },
    "ig": { code: "ig", language: "igbo", name: "伊博语", aliases: ["尼日利亚伊博", "nigeria"] },
    "rw": { code: "rw", language: "kinyarwanda", name: "卢旺达语", aliases: ["卢旺达", "rwanda"] },
    "ky": { code: "ky", language: "kyrgyz", name: "吉尔吉斯语", aliases: ["吉尔吉斯斯坦", "吉尔吉斯", "kyrgyzstan"] },
    "ga": { code: "ga", language: "irish", name: "爱尔兰语", aliases: ["爱尔兰", "ireland"] },
    "ceb": { code: "ceb", language: "cebuano", name: "宿务语", label: "宿务语 (菲律宾)", aliases: ["菲律宾宿务", "philippines"] },
};

const wordSplitBy = {
    my: " ", ko: " ", vi: " ", es: " ", mn: " ", en: " ", fr: " ",
};

// 包含无空格连写文字体系：中日韩、泰文、老挝文、缅甸文、柬埔寨高棉文、藏文
const NO_SPACE_SCRIPT_REGEX = /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af\u0E00-\u0E7F\u0E80-\u0EFF\u1000-\u109F\u1780-\u17FF\u0F00-\u0FFF]/;

// ==================== 标点符号 ====================
const symbols = [
    '.', ',', ';', ':', '?', '!', '-', '(', ')', '[', ']', '{', '}', '`', '~', "'", '„', '"',
    '"', '"', '\u2018', '\u2019', '…', '—', '_', '、', '￥', '《', '》', '「', '」', '『', '』',
    '【', '】', '。', '・', 'ー', '（', '）', '·', '……', '——', '–', ': „',
    '！', '？', '；', '：', '［', '］', '｛', '｝', '｜', '／',
    '＊', '＆', '％', '＃', '＠', '＋', '＝', '＄', '＾', '＿', '｀', '〜', '＼',
    '．', '＜', '＞', '⟨', '⟩', '«', '»', '‹', '›', '‚', '•', '‣', '⁃', '․', '′', '″',
    '‴', '‵', '‶', '‷', '§', '¶', '⁋', '†', '‡', '⸺', '⸻', '❛', '❜', '❝', '❞',
    '❡', '❢', '❣', '❯', '❮', '❭', '❬', '❱', '❲', '❳', '❴', '❵', '¿', '¡', ',', ' ',
    '\u00A0', '\u202F',
    // 柬埔寨高棉文标点 (Khmer)
    '។', '៕', '៖', 'ៗ', '៘', '៙', '៚',
    // 缅甸文标点 (Myanmar)
    '၊', '။',
    // 阿拉伯语 / 波斯语 / 乌尔都语标点
    '،', '؛', '؟', '۔',
    // 印地语 / 梵文 / 孟加拉语天城文句号 (Danda)
    '।', '॥',
    // 泰文 / 藏文 / 阿姆哈拉文标点
    'ฯ', 'ๆ', '།', '༎', '።', '፣', '፤',
];

// 构建匹配正则（排除空格）
const _symbolsEscaped = symbols.filter(s => s.trim() !== '').map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
const _symbolsPattern = new RegExp(_symbolsEscaped.join('|'), 'g');

/** 检查文本是否只包含符号 */
function isOnlySymbols(text) {
    for (const ch of text) {
        if (!symbols.includes(ch)) return false;
    }
    return true;
}

/** 移除所有符号 */
function removeSymbols(text) {
    return text.replace(_symbolsPattern, '');
}

/** 把所有标点符号替换成句号 */
function replaceSymbolsToOne(text) {
    return text.replace(_symbolsPattern, '.');
}

/** 检查是否为标点（兼容全球所有文字字母及组合音标符号 \p{L}\p{M}\p{N}） */
function isPunctuation(text) {
    for (const ch of String(text || '')) {
        if (/[\p{L}\p{M}\p{N}]/u.test(ch)) return false;
    }
    return true;
}

// ==================== 语言处理 ====================

const AUTO_LANG_TOKENS = new Set(['auto', 'automatic', 'detect', '自动', '自动识别', '自动检测', '🌐 自动识别']);

/**
 * 统一把任意输入（ISO 代码 / 中文名 / 俗称国家名 / 英文名 / auto）解析为规范语言代码
 * 例如：'柬埔寨语' -> 'km', '海地语' / '海底语' -> 'ht', '印度' -> 'hi', '自动识别' -> 'auto'
 */
function resolveLanguageCode(selected, { fallback = '' } = {}) {
    if (selected === undefined || selected === null) return fallback;
    const raw = String(selected).trim();
    if (!raw) return fallback;
    const lower = raw.toLowerCase();
    if (AUTO_LANG_TOKENS.has(lower) || AUTO_LANG_TOKENS.has(raw)) return 'auto';

    if (LANGUAGES[lower]) return lower;
    // 兼容常见 ISO 变体，如 zh-Hans / pt-BR / fil / jv / nb / iw
    const baseIso = lower.split(/[-_]/)[0];
    if (lower === 'fil') return 'tl';
    if (lower === 'jv') return 'jw';
    if (lower === 'iw') return 'he';
    if (lower === 'nb') return 'no';

    for (const [code, info] of Object.entries(LANGUAGES)) {
        if (
            info.name === raw ||
            info.label === raw ||
            info.language?.toLowerCase() === lower ||
            (Array.isArray(info.aliases) && info.aliases.some(a => String(a).toLowerCase() === lower))
        ) {
            return code;
        }
    }
    // 兼容带括号补充说明的界面显示名，如 "海地语 (克里奥尔)" / "菲律宾语 (他加禄)"
    const strippedParen = raw.replace(/\s*[（(][^）)]*[）)]\s*/g, '').trim();
    if (strippedParen && strippedParen !== raw) {
        const resolvedStripped = resolveLanguageCode(strippedParen);
        if (LANGUAGES[resolvedStripped] || resolvedStripped === 'auto') return resolvedStripped;
    }
    if (LANGUAGES[baseIso]) return baseIso;
    return fallback || raw;
}

/** 根据中文名称或别名获取语言代码 */
function changeLanguage(selected) {
    return resolveLanguageCode(selected);
}

/** 根据语言代码或名称获取语言英文名（auto 原样返回 'auto'） */
function getLanguage(currentLanguage) {
    const resolved = resolveLanguageCode(currentLanguage);
    if (resolved === 'auto') return 'auto';
    const info = LANGUAGES[resolved];
    return info ? info.language : currentLanguage;
}

/**
 * 多语种智能逐词/逐音节切分（支持无空格书写体系：高棉文/泰文/老挝文/缅文/藏文/中日韩，
 * 同时保留组合元音与声调符号 \p{M}，避免把一个带音标的词拆碎）
 */
function segmentMultilingualWords(text, langInput = 'auto') {
    const clean = String(text || '').trim();
    if (!clean) return [];
    const code = resolveLanguageCode(langInput);
    const hasNoSpaceScript = NO_SPACE_SCRIPT_REGEX.test(clean);

    if (!hasNoSpaceScript) {
        const spaceTokens = clean.split(/\s+/).filter(Boolean);
        if (spaceTokens.length > 0) return spaceTokens;
    }

    const locale = (code && code !== 'auto' && code !== 'jw') ? code : (
        /[\u1780-\u17FF]/.test(clean) ? 'km' :
        /[\u1000-\u109F]/.test(clean) ? 'my' :
        /[\u0E00-\u0E7F]/.test(clean) ? 'th' :
        /[\u0E80-\u0EFF]/.test(clean) ? 'lo' :
        /[\u3040-\u30FF]/.test(clean) ? 'ja' :
        /[\uAC00-\uD7AF]/.test(clean) ? 'ko' :
        /[\u4E00-\u9FFF]/.test(clean) ? 'zh' : 'en'
    );

    if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
        try {
            const wordSeg = new Intl.Segmenter(locale, { granularity: 'word' });
            const out = [];
            for (const part of wordSeg.segment(clean)) {
                const s = String(part.segment || '').trim();
                if (!s) continue;
                if (part.isWordLike || !out.length) {
                    out.push(s);
                } else {
                    // 把紧跟的句末标点附着在前一个词上，保持与 Whisper / Deepgram punctuated_word 一致
                    out[out.length - 1] += s;
                }
            }
            if (out.length > 0) return out;
        } catch (_) {}

        try {
            const graphSeg = new Intl.Segmenter(locale, { granularity: 'grapheme' });
            const graphemes = Array.from(graphSeg.segment(clean), g => g.segment.trim()).filter(Boolean);
            if (graphemes.length > 0) return graphemes;
        } catch (_) {}
    }

    // 兜底：按完整字素（基础字母 + 紧随的所有组合音标 \p{M}）切分，绝不拆散组合元音
    return clean.match(/\P{M}\p{M}*/gu)?.map(s => s.trim()).filter(Boolean) || [clean];
}

/**
 * 针对无空格文字（高棉文/泰文/缅文/老挝文/藏文）：
 * Whisper 等接口有时会把整句不带空格的短语当作单个“超长 word”返回，导致字幕无法自动换行且无法逐词高亮。
 * 此函数自动对粘连的无空格长词使用 Intl.Segmenter 细分为真实词级时间码。
 */
function refineNoSpaceWordTimestamps(words = [], langInput = 'auto') {
    if (!Array.isArray(words) || !words.length) return [];
    const refined = [];
    for (const item of words) {
        if (!item) continue;
        const text = String(item.word || '').trim();
        if (!text) continue;
        // 仅在包含无空格东南亚/藏文脚本且单 token 明显粘连多词时细分（中日韩通常已是单字或短词，>4 字粘连时同样细分）
        if (NO_SPACE_SCRIPT_REGEX.test(text) && Array.from(text).length > 4) {
            const subWords = segmentMultilingualWords(text, langInput);
            if (subWords.length > 1) {
                const tStart = Number(item.start || 0);
                const tEnd = Math.max(tStart + 0.04, Number(item.end ?? tStart));
                const totalDur = tEnd - tStart;
                const weights = subWords.map(sw => Math.max(1, Array.from(sw).length));
                const totalWeight = weights.reduce((a, b) => a + b, 0) || subWords.length;
                let acc = 0;
                for (let i = 0; i < subWords.length; i++) {
                    const segStart = tStart + totalDur * (acc / totalWeight);
                    acc += weights[i];
                    const segEnd = i === subWords.length - 1 ? tEnd : (tStart + totalDur * (acc / totalWeight));
                    refined.push({
                        ...item,
                        word: subWords[i],
                        start: Number(segStart.toFixed(3)),
                        end: Number(segEnd.toFixed(3)),
                    });
                }
                continue;
            }
        }
        refined.push(item);
    }
    return refined;
}

// ==================== 文件操作 ====================

/** 写入文件到指定路径 */
function writeToPath(content, dirPath, name = 'file', ext = 'srt') {
    const filePath = path.join(dirPath, `${name}.${ext}`);
    fs.writeFileSync(filePath, content, 'utf-8');
}

/** 读取 JSON 文件 */
function readObjectFromJson(filePath) {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
}

/** 读取文本文件并移除换行 */
function readTextFileRemoveBreak(filePath) {
    const lines = fs.readFileSync(filePath, 'utf-8').split('\n');
    let result = '';
    for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed) {
            result += wordSplitBy.en + trimmed;
        }
    }
    return result.trimStart();
}

/**
 * 读取 Google Doc 格式的文本文件
 * 支持 ## 标记的段落结尾，文本替换规则
 */
function readTextWithGoogleDoc(filePath, textReplaceDict = {}, ignoreCase = true, preserveFullWidthSpaces = false) {
    const document = {
        title: '',
        language: '',
        chapter: '',
        contents: [],
    };

    // 查找匹配的替换规则
    let textReplacesDict = {};
    const fileName = path.basename(filePath);
    for (const [k, v] of Object.entries(textReplaceDict)) {
        const langName = k;
        const code = v.Code || '';
        if (fileName.startsWith(langName) || (code !== '' && fileName.toLowerCase().startsWith(code.toLowerCase()))) {
            textReplacesDict = v.Text || {};
            break;
        }
    }

    let paragraphCounter = 1;
    const fileContent = fs.readFileSync(filePath, 'utf-8');
    const lines = fileContent.split('\n');

    for (let rawLine of lines) {
        let line = rawLine.trim();
        if (!line) continue;

        let contentType = 'text';

        if (line.startsWith('##') || line.endsWith('##')) {
            line = line.replace(/##/g, '').replace(/\n/g, '').replace(/\r/g, '');
            if (preserveFullWidthSpaces) {
                line = line.replace(/[ \t\r\n\f\v]/g, wordSplitBy.en);
            } else {
                line = line.replace(/\s+/g, wordSplitBy.en);
            }
            contentType = 'end';
        } else {
            line = line.replace(/##/g, '').replace(/\n/g, '').replace(/\r/g, '');
            if (preserveFullWidthSpaces) {
                line = line.replace(/[ \t\r\n\f\v]/g, wordSplitBy.en);
            } else {
                line = line.replace(/\s+/g, wordSplitBy.en);
            }
        }

        line = line.trim();

        // 应用字符替换规则（使用 Unicode 词边界，支持法语/越南语/阿语/乌语/缅语/高棉语等非 ASCII 文字）
        for (const [k, v] of Object.entries(textReplacesDict)) {
            if (isPunctuation(k)) {
                // 标点替换：直接替换
                line = line.split(k).join(v);
            } else {
                try {
                    const escaped = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                    const flags = ignoreCase ? 'giu' : 'gu';
                    const regex = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}_])${escaped}(?![\\p{L}\\p{M}\\p{N}_])`, flags);
                    line = line.replace(regex, v);
                } catch { /* 忽略无效正则 */ }
            }
        }

        document.contents.push({
            paragraph: paragraphCounter,
            type: contentType,
            css: '',
            content: line,
        });

        if (contentType === 'end') {
            paragraphCounter++;
        }
    }

    return document;
}

/** 格式化时间戳为 SRT 格式 (HH:MM:SS,mmm) */
function formatTimestamp(seconds, alwaysIncludeHours = false, decimalMarker = '.') {
    if (seconds < 0) seconds = 0;
    let milliseconds = Math.round(seconds * 1000);
    const hours = Math.floor(milliseconds / 3600000);
    milliseconds -= hours * 3600000;
    const minutes = Math.floor(milliseconds / 60000);
    milliseconds -= minutes * 60000;
    const secs = Math.floor(milliseconds / 1000);
    milliseconds -= secs * 1000;

    const hoursMarker = (alwaysIncludeHours || hours > 0)
        ? `${String(hours).padStart(2, '0')}:` : '';
    return `${hoursMarker}${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}${decimalMarker}${String(milliseconds).padStart(3, '0')}`;
}

module.exports = {
    LANGUAGES,
    NO_SPACE_SCRIPT_REGEX,
    wordSplitBy,
    symbols,
    isOnlySymbols,
    removeSymbols,
    replaceSymbolsToOne,
    isPunctuation,
    resolveLanguageCode,
    changeLanguage,
    getLanguage,
    segmentMultilingualWords,
    refineNoSpaceWordTimestamps,
    writeToPath,
    readObjectFromJson,
    readTextFileRemoveBreak,
    readTextWithGoogleDoc,
    formatTimestamp,
};
