/**
 * Reels 開場效果智能配樂 / 音效庫與路徑解析器
 * 統一服務於：預覽 V1 / V2 播放器、開場面闆試聽與上傳、Electron WYSIWYG / CLI / 網頁版混音導出
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.ReelsIntroAudio = factory();
    }
}(typeof globalThis !== 'undefined' ? globalThis : window, function () {
    'use strict';

    // Curated 40 CC0 real-recorded & cathedral-convolved intro audio tracks
    // Sources: BigSoundBank (CC0), VSCO-2-CE (CC0), Freesound CC0 Public Domain stems
    const INTRO_AUDIO_TRACKS = [
        {
            id: 'curtain_grand_fanfare',
            fileName: 'curtain_grand_fanfare.mp3',
            name: '🎭 剧院庄严开幕·实录圆号大提琴定音鼓',
            group: '交响 / 开幕',
            mood: '大气 · 庄重仪式感',
            durationSec: 3.8,
            defaultVolume: 84,
        },
        {
            id: 'morning_sheer_harp',
            fileName: 'morning_sheer_harp.mp3',
            name: '🕯️ 晨光温润钢琴·小提琴竖琴晨祷',
            group: '✝️ 温暖耐听 · 福音钢琴弦乐',
            mood: '温润 · 明亮耐听',
            durationSec: 3.8,
            defaultVolume: 88,
        },
        {
            id: 'patriotic_freedom_anthem',
            fileName: 'patriotic_freedom_anthem.mp3',
            name: '🇺🇸 荣耀礼赞·定音鼓大号圆号齐鸣',
            group: '交响 / 开幕',
            mood: '庄严 · 宏大荣耀',
            durationSec: 3.6,
            defaultVolume: 84,
        },
        {
            id: 'eagle_canyon_drum',
            fileName: 'eagle_canyon_drum.mp3',
            name: '🦅 峡谷太古战鼓·深谷疾风震撼一击',
            group: '震撼 / 自然实录',
            mood: '磅礴 · 低频破空',
            durationSec: 3.6,
            defaultVolume: 86,
        },
        {
            id: 'cardinal_woodland_chime',
            fileName: 'cardinal_woodland_chime.mp3',
            name: '🌲 暖阳原声木吉他·森林轻弦与竖琴',
            group: '🎸 温暖木吉他 · 清新耐听',
            mood: '治愈 · 清亮舒服',
            durationSec: 3.6,
            defaultVolume: 88,
        },
        {
            id: 'parchment_paper_quill',
            fileName: 'parchment_paper_quill.mp3',
            name: '📜 纯实录·书页翻动与羊皮纸动作音 (无钢琴)',
            group: '🚪 纯物理拟音 · 开门/翻页无乐声',
            mood: '纯粹 · 真实翻页',
            durationSec: 3.0,
            defaultVolume: 90,
        },
        {
            id: 'dark_cinema_pulse',
            fileName: 'dark_cinema_pulse.mp3',
            name: '🖤 深邃影院暗涌·低音提琴与心跳重坠',
            group: '🎬 FB Reels 电影纯重低音',
            mood: '极低 · 高级暗场',
            durationSec: 3.6,
            defaultVolume: 90,
        },
        {
            id: 'wooden_doors_sanctuary',
            fileName: 'wooden_doors_sanctuary.mp3',
            name: '🚪 纯实录·沉稳木门叩门推开动作音 (无钢琴)',
            group: '🚪 纯物理拟音 · 开门/翻页无乐声',
            mood: '纯粹 · 真实开门',
            durationSec: 3.2,
            defaultVolume: 92,
        },
        {
            id: 'winter_crystal_bells',
            fileName: 'winter_crystal_bells.mp3',
            name: '❄️ 银冬平安钟声·雪橇铃配温暖钢琴',
            group: '🎄 温暖圣诞 · 节日欢快氛围',
            mood: '清新 · 冬日圣诞',
            durationSec: 3.6,
            defaultVolume: 88,
        },
        {
            id: 'countdown_321_tension',
            fileName: 'countdown_321_tension.mp3',
            name: '⏱️ 电影低音读秒·三声定音重击接Sub下潜',
            group: '🎬 FB Reels 电影纯重低音',
            mood: '沉稳 · 悬念拉满',
            durationSec: 3.6,
            defaultVolume: 90,
        },
        {
            id: 'xmas_wonder_glockenspiel',
            fileName: 'xmas_wonder_glockenspiel.mp3',
            name: '🎄 圣诞欢快音乐盒·雪橇铃与温暖弦乐',
            group: '🎄 温暖圣诞 · 节日欢快氛围',
            mood: '欢快 · 节日喜庆',
            durationSec: 3.8,
            defaultVolume: 88,
        },
        {
            id: 'sacred_prayer_organ',
            fileName: 'sacred_prayer_organ.mp3',
            name: '✝️ 维也纳圣殿管风琴·深沉32尺祈祷低音',
            group: '✝️ 基督教神圣 · 圣殿天籁',
            mood: '神圣 · 敬畏祷告',
            durationSec: 3.8,
            defaultVolume: 90,
        },
        {
            id: 'holiday_gift_sparkle',
            fileName: 'holiday_gift_sparkle.mp3',
            name: '🎁 圣诞拆礼惊喜·雪橇欢铃与大钢琴弦乐',
            group: '🎄 温暖圣诞 · 节日欢快氛围',
            mood: '喜悦 · 温暖亮堂',
            durationSec: 3.6,
            defaultVolume: 88,
        },
        {
            id: 'viral_hook_punch',
            fileName: 'viral_hook_punch.mp3',
            name: '⚡ 爆款强力重锤·实录大鼓轰击接Sub下潜',
            group: '🎬 FB Reels 电影纯重低音',
            mood: '干脆 · 强力吸睛',
            durationSec: 3.25,
            defaultVolume: 94,
        },
        {
            id: 'crt_glitch_powerup',
            fileName: 'crt_glitch_powerup.mp3',
            name: '📼 机械电路通电·暗调电流与极低倍大提琴',
            group: '电影 / 复古机械',
            mood: '低沉 · 科技唤醒',
            durationSec: 3.4,
            defaultVolume: 86,
        },
        {
            id: 'film_burn_whoosh',
            fileName: 'film_burn_whoosh.mp3',
            name: '🎞️ 35mm胶片暗涌·温暖风浪配大提琴共鸣',
            group: '🎬 FB Reels 电影纯重低音',
            mood: '胶片 · 温暖厚实',
            durationSec: 3.6,
            defaultVolume: 88,
        },
        {
            id: 'polaroid_shutter_snap',
            fileName: 'polaroid_shutter_snap.mp3',
            name: '📸 纯实录·柯达机械快门与相纸抽出音 (无钢琴)',
            group: '🚪 纯物理拟音 · 开门/翻页无乐声',
            mood: '纯粹 · 复古快门',
            durationSec: 3.2,
            defaultVolume: 90,
        },
        {
            id: 'prism_glass_shimmer',
            fileName: 'prism_glass_shimmer.mp3',
            name: '💎 黑曜石铜钵共鸣·低频大提琴与教堂余韵',
            group: '✝️ 基督教神圣 · 圣殿天籁',
            mood: '通透 · 冥想静谧',
            durationSec: 3.6,
            defaultVolume: 88,
        },
        {
            id: 'cloud_part_heavenly_breeze',
            fileName: 'cloud_part_heavenly_breeze.mp3',
            name: '☁️ 穿云见天·天风涌动配天使圣咏合唱',
            group: '✝️ 基督教神圣 · 圣殿天籁',
            mood: '神圣 · 破云圣光',
            durationSec: 3.8,
            defaultVolume: 90,
        },
        {
            id: 'cloud_dawn_angelic_swoosh',
            fileName: 'cloud_dawn_angelic_swoosh.mp3',
            name: '🌅 天使圣咏穿云·深沉大提琴与天界和声',
            group: '✝️ 基督教神圣 · 圣殿天籁',
            mood: '天籁 · 晨祷震撼',
            durationSec: 3.8,
            defaultVolume: 90,
        },
        {
            id: 'impact_cinema_boom',
            fileName: 'impact_cinema_boom.mp3',
            name: '💥 影院胸腔重低音·Sub下潜重击开篇',
            group: '🎬 FB Reels 电影纯重低音',
            mood: '超低 · 电影震撼',
            durationSec: 3.2,
            defaultVolume: 98,
        },
        {
            id: 'impact_riser_slam',
            fileName: 'impact_riser_slam.mp3',
            name: '⚡ 交响蓄力撞击·实录大鼓太古重锤落地',
            group: '🎬 FB Reels 电影纯重低音',
            mood: '爆发 · 蓄力砸屏',
            durationSec: 3.2,
            defaultVolume: 96,
        },
        {
            id: 'impact_whip_whoosh',
            fileName: 'impact_whip_whoosh.mp3',
            name: '💨 暗黑电影甩屏风·低频推涌破空',
            group: '🎬 FB Reels 电影纯重低音',
            mood: '利落 · 低沉切入',
            durationSec: 3.25,
            defaultVolume: 94,
        },
        {
            id: 'impact_sacred_cathedral_bell',
            fileName: 'impact_sacred_cathedral_bell.mp3',
            name: '🔔 百年圣殿巨型铜钟·单响低频灵魂震颤',
            group: '✝️ 基督教神圣 · 圣殿天籁',
            mood: '敬畏 · 纯正教堂钟',
            durationSec: 3.4,
            defaultVolume: 95,
        },
        {
            id: 'impact_heartbeat_double',
            fileName: 'impact_heartbeat_double.mp3',
            name: '💓 真实沉重双心跳·胸腔Sub悸动',
            group: '🎬 FB Reels 电影纯重低音',
            mood: '走心 · 生命感低频',
            durationSec: 3.25,
            defaultVolume: 98,
        },
        {
            id: 'impact_thunder_crack',
            fileName: 'impact_thunder_crack.mp3',
            name: '⛈️ 远山惊雷低频轰鸣·真实暴风雷声',
            group: '🚪 真实物理拟音 (Real Foley)',
            mood: '震撼 · 真雷压迫',
            durationSec: 3.4,
            defaultVolume: 96,
        },
        {
            id: 'impact_camera_flash_shutter',
            fileName: 'impact_camera_flash_shutter.mp3',
            name: '📸 机械单反快门一击·叠加低频实底',
            group: '🚪 真实物理拟音 (Real Foley)',
            mood: '真实 · 瞬间定格',
            durationSec: 3.25,
            defaultVolume: 94,
        },
        {
            id: 'impact_piano_deep_chord',
            fileName: 'impact_piano_deep_chord.mp3',
            name: '🎹 极低八度大钢琴重音·C1/C2与大提琴共鸣',
            group: '🎬 FB Reels 电影纯重低音',
            mood: '深沉 · 宿命感泪目',
            durationSec: 3.4,
            defaultVolume: 94,
        },
        {
            id: 'impact_sword_metallic_ring',
            fileName: 'impact_sword_metallic_ring.mp3',
            name: '⚔️ 真钢利刃破空·暗黑铜锣低频尾韵',
            group: '🚪 真实物理拟音 (Real Foley)',
            mood: '凌厉 · 真器质感',
            durationSec: 3.25,
            defaultVolume: 94,
        },
        {
            id: 'impact_news_breaking_hit',
            fileName: 'impact_news_breaking_hit.mp3',
            name: '🥁 交响定音鼓双响重击·沉稳圆号定调',
            group: '🎬 FB Reels 电影纯重低音',
            mood: '权威 · 真交响打击',
            durationSec: 3.25,
            defaultVolume: 96,
        },
        // —— 新增 10 首重磅专属：基督教神圣合唱 + 真实重木门 + FB Reels 电影超低音 ——
        {
            id: 'sacred_angelic_choir',
            fileName: 'sacred_angelic_choir.mp3',
            name: '😇 天使圣咏合唱·天界光辉降临长音',
            group: '✝️ 基督教神圣 · 圣殿天籁',
            mood: '圣洁 · 天使降临',
            durationSec: 3.8,
            defaultVolume: 92,
        },
        {
            id: 'sacred_orthodox_sanctuary',
            fileName: 'sacred_orthodox_sanctuary.mp3',
            name: '🕯️ 千年教堂圣咏诗班·石殿混响颂唱',
            group: '✝️ 基督教神圣 · 圣殿天籁',
            mood: '庄严 · 真人诗班',
            durationSec: 3.8,
            defaultVolume: 92,
        },
        {
            id: 'sacred_glory_celestial_horn',
            fileName: 'sacred_glory_celestial_horn.mp3',
            name: '🎺 荣耀天界号角齐鸣·圣殿大号震撼起调',
            group: '✝️ 基督教神圣 · 圣殿天籁',
            mood: '宏伟 · 天国荣耀',
            durationSec: 3.6,
            defaultVolume: 94,
        },
        {
            id: 'sacred_worship_strings_swell',
            fileName: 'sacred_worship_strings_swell.mp3',
            name: '🎻 温暖敬拜钢琴弦乐·大提琴小提琴感人涌动',
            group: '✝️ 温暖耐听 · 福音钢琴弦乐',
            mood: '深情 · 清朗耐听',
            durationSec: 3.8,
            defaultVolume: 90,
        },
        {
            id: 'cinema_dark_braam',
            fileName: 'cinema_dark_braam.mp3',
            name: '📽️ 电影预告黑暗铜管(Braam)·史诗压迫轰鸣',
            group: '🎬 FB Reels 电影纯重低音',
            mood: '大片 · 极致震撼',
            durationSec: 3.2,
            defaultVolume: 96,
        },
        {
            id: 'cinema_808_sub_drop',
            fileName: 'cinema_808_sub_drop.mp3',
            name: '🔉 808胸腔超低重坠·极简纯低音黑屏切入',
            group: '🎬 FB Reels 电影纯重低音',
            mood: '超低 · 绝无高频',
            durationSec: 3.25,
            defaultVolume: 98,
        },
        {
            id: 'cinema_epic_taiko_slam',
            fileName: 'cinema_epic_taiko_slam.mp3',
            name: '🥁 太古巨鼓一槌定音·实录交响大鼓轰炸',
            group: '🎬 FB Reels 电影纯重低音',
            mood: '爆棚 · 战鼓低频',
            durationSec: 3.2,
            defaultVolume: 96,
        },
        {
            id: 'cinema_orchestra_tuba_impact',
            fileName: 'cinema_orchestra_tuba_impact.mp3',
            name: '🖤 深渊大号与定音鼓·暗黑宿命交响重击',
            group: '🎬 FB Reels 电影纯重低音',
            mood: '厚重 · 大片开篇',
            durationSec: 3.2,
            defaultVolume: 95,
        },
        {
            id: 'foley_oak_doors_slam_echo',
            fileName: 'foley_oak_doors_slam_echo.mp3',
            name: '🏛️ 纯实录·教堂橡木大门推开与闭合 (无钢琴)',
            group: '🚪 纯物理拟音 · 开门/翻页无乐声',
            mood: '纯粹 · 真实门响',
            durationSec: 3.2,
            defaultVolume: 94,
        },
        {
            id: 'foley_gospel_scroll_unroll',
            fileName: 'foley_gospel_scroll_unroll.mp3',
            name: '📖 纯实录·圣经羊皮经卷展开与翻页音 (无钢琴)',
            group: '🚪 纯物理拟音 · 开门/翻页无乐声',
            mood: '纯粹 · 真实书卷',
            durationSec: 3.2,
            defaultVolume: 92,
        },
        {
            id: 'foley_blinds_slat_pull',
            fileName: 'foley_blinds_slat_pull.mp3',
            name: '🪟 纯实录·百叶窗拉绳翻转木叶动作音 (无钢琴)',
            group: '🚪 纯物理拟音 · 开门/翻页无乐声',
            mood: '纯粹 · 真实百叶窗',
            durationSec: 3.2,
            defaultVolume: 90,
        },
        {
            id: 'warm_piano_strings_atonement',
            fileName: 'warm_piano_strings_atonement.mp3',
            name: '🎹 感人灵魂钢琴弦乐·Atonement同款温暖开篇',
            group: '✝️ 温暖耐听 · 福音钢琴弦乐',
            mood: '耐听 · 感人高级',
            durationSec: 3.8,
            defaultVolume: 90,
        },
        {
            id: 'warm_acoustic_guitar_autumn',
            fileName: 'warm_acoustic_guitar_autumn.mp3',
            name: '🎸 治愈暖心木吉他·Autumn风格温柔晨光',
            group: '🎸 温暖木吉他 · 清新耐听',
            mood: '非常耐听 · 治愈舒心',
            durationSec: 3.8,
            defaultVolume: 88,
        },
        {
            id: 'xmas_festive_sleigh_orchestra',
            fileName: 'xmas_festive_sleigh_orchestra.mp3',
            name: '🎅 圣诞欢庆雪橇铃管弦·节日氛围温暖开场',
            group: '🎄 温暖圣诞 · 节日欢快氛围',
            mood: '喜庆 · 节日仪式感',
            durationSec: 3.8,
            defaultVolume: 90,
        },
    ];

    const INTRO_AUDIO_TRACK_MAP = Object.create(null);
    for (const item of INTRO_AUDIO_TRACKS) {
        INTRO_AUDIO_TRACK_MAP[item.id] = item;
    }

    // Complete 1-to-1 curated audio mapping for every built-in intro preset ID.
    const INTRO_PRESET_AUDIO_MAP = {
        // Countdown / Ring / Prayer / Hook
        xmas_cp01: 'xmas_festive_sleigh_orchestra',
        xmas_auto_days: 'xmas_festive_sleigh_orchestra',
        thx_auto_days: 'warm_piano_strings_atonement',
        newyear_countdown: 'holiday_gift_sparkle',
        ready_321: 'countdown_321_tension',
        morning_prayer_gold: 'warm_piano_strings_atonement',
        fb_yellow_stack_hook: 'viral_hook_punch',

        // Theater velvet & sheer curtains
        curtain_red_reveal: 'curtain_grand_fanfare',
        curtain_burgundy_opera: 'curtain_grand_fanfare',
        curtain_emerald_xmas: 'xmas_festive_sleigh_orchestra',
        curtain_navy_chapel: 'curtain_grand_fanfare',
        curtain_ivory_linen: 'warm_acoustic_guitar_autumn',
        curtain_blush_satin: 'warm_piano_strings_atonement',
        curtain_champagne_pearl: 'morning_sheer_harp',
        curtain_midnight_star: 'sacred_prayer_organ',
        curtain_red_sweep_up: 'curtain_grand_fanfare',
        curtain_gold_sweep_up: 'curtain_grand_fanfare',
        curtain_sheer_white: 'morning_sheer_harp',
        curtain_sheer_amber: 'morning_sheer_harp',

        // Window blinds & shutters — pure physical action Foley ONLY (NO piano/harp/bells!)
        blinds_plantation_white: 'foley_blinds_slat_pull',
        blinds_espresso_walnut: 'foley_blinds_slat_pull',
        blinds_golden_morning: 'foley_blinds_slat_pull',
        blinds_sage_cottage: 'foley_blinds_slat_pull',
        blinds_frost_birch: 'foley_blinds_slat_pull',
        blinds_vertical_ivory: 'foley_blinds_slat_pull',
        blinds_midnight_louver: 'foley_blinds_slat_pull',
        blinds_autumn_maple: 'foley_blinds_slat_pull',

        // Barn / Chapel / Christmas doors — pure physical door action Foley ONLY (NO piano/organ/music!)
        doors_rustic_barn_cedar: 'wooden_doors_sanctuary',
        doors_whitewash_barn: 'wooden_doors_sanctuary',
        doors_chapel_mahogany: 'foley_oak_doors_slam_echo',
        doors_xmas_wreath: 'wooden_doors_sanctuary',
        doors_french_black_glass: 'wooden_doors_sanctuary',
        doors_navy_executive: 'foley_oak_doors_slam_echo',
        doors_autumn_maple: 'wooden_doors_sanctuary',
        doors_frost_cabin: 'wooden_doors_sanctuary',

        // Frost / Snow / Glass wipe
        frost_canadian_thaw: 'winter_crystal_bells',
        frost_morning_dew: 'morning_sheer_harp',
        frost_xmas_snow_sweep: 'winter_crystal_bells',
        frost_aurora_ice: 'winter_crystal_bells',
        frost_fireplace_haze: 'warm_acoustic_guitar_autumn',
        frost_lavender_mist: 'warm_piano_strings_atonement',

        // Iris / Shutter / Film Leader / Cross
        iris_hollywood_gold: 'curtain_grand_fanfare',
        iris_film_321_leader: 'countdown_321_tension',
        iris_sunrise_glow: 'morning_sheer_harp',
        iris_bethlehem_star: 'xmas_festive_sleigh_orchestra',
        iris_chapel_cross: 'sacred_prayer_organ',
        iris_white_bloom_cross: 'sacred_worship_strings_swell',
        iris_camera_shutter: 'impact_camera_flash_shutter',
        iris_diamond_luxury: 'countdown_321_tension',
        iris_midnight_keyhole: 'curtain_grand_fanfare',

        // Gift & Scroll
        gift_xmas_red_gold: 'holiday_gift_sparkle',
        gift_canadian_plaid: 'holiday_gift_sparkle',
        gift_champagne_bow: 'holiday_gift_sparkle',
        gift_emerald_ribbon: 'xmas_festive_sleigh_orchestra',
        scroll_parchment_unroll: 'foley_gospel_scroll_unroll',
        scroll_royal_wax_seal: 'parchment_paper_quill',

        // Black screen reveals
        black_slit_fb: 'dark_cinema_pulse',
        black_slit_delay: 'dark_cinema_pulse',
        black_fade_zero: 'dark_cinema_pulse',
        black_fade_in: 'dark_cinema_pulse',
        black_letterbox_open: 'dark_cinema_pulse',
        black_spotlight_wake: 'dark_cinema_pulse',
        black_film_flash: 'countdown_321_tension',
        black_blinds_matte: 'dark_cinema_pulse',

        // Bald eagle ink reveals
        eagle_ink_slash: 'eagle_canyon_drum',
        eagle_wings_split: 'eagle_canyon_drum',
        eagle_gold_obsidian: 'eagle_canyon_drum',
        eagle_morning_grace: 'eagle_canyon_drum',
        eagle_ink_zero: 'eagle_canyon_drum',

        // Patriotic US / Canada flags
        flag_usa_wave: 'patriotic_freedom_anthem',
        flag_usa_part: 'patriotic_freedom_anthem',
        flag_canada_maple: 'patriotic_freedom_anthem',
        flag_usa_zero: 'patriotic_freedom_anthem',

        // Northern Cardinal birds
        cardinal_snow_pine: 'cardinal_woodland_chime',
        cardinal_gold_angel: 'cardinal_woodland_chime',
        cardinal_ink_slash: 'cardinal_woodland_chime',
        cardinal_dawn_split: 'cardinal_woodland_chime',
        cardinal_zero_start: 'cardinal_woodland_chime',

        // Parchment / Newspaper / Morandi watercolor / Frosted paper (all paper/page turns = pure Foley!)
        paper_parchment_turn: 'parchment_paper_quill',
        paper_parchment_zero: 'parchment_paper_quill',
        paper_newspaper_flip: 'parchment_paper_quill',
        paper_newspaper_tear: 'parchment_paper_quill',
        paper_linen_minimal: 'parchment_paper_quill',
        paper_frosted_glass: 'parchment_paper_quill',
        watercolor_morandi_sage: 'warm_acoustic_guitar_autumn',
        watercolor_dusty_rose: 'warm_piano_strings_atonement',
        watercolor_slate_mist: 'morning_sheer_harp',
        watercolor_oatmeal_zero: 'warm_acoustic_guitar_autumn',
        watercolor_clay_drift: 'warm_acoustic_guitar_autumn',
        watercolor_mint_porcelain: 'morning_sheer_harp',

        // 2026 Novel Openers: CRT/VHS Glitch, 35mm Film Burn, Polaroid/Magazine, Prism Split
        glitch_crt_power_on: 'crt_glitch_powerup',
        glitch_vhs_tracking: 'crt_glitch_powerup',
        glitch_cyber_rgb_slice: 'viral_hook_punch',
        film_burn_amber_flash: 'film_burn_whoosh',
        film_burn_dreamy_rose: 'film_burn_whoosh',
        polaroid_snap_toss: 'polaroid_shutter_snap',
        magazine_cutout_peel: 'polaroid_shutter_snap',
        polaroid_zero_memory: 'polaroid_shutter_snap',
        prism_triple_panel: 'prism_glass_shimmer',
        prism_diagonal_slice: 'prism_glass_shimmer',

        // Volumetric 2D FBM cloud noise parting reveals
        cloud_part_white_iris: 'cloud_part_heavenly_breeze',
        cloud_part_golden_dawn: 'cloud_dawn_angelic_swoosh',
        cloud_part_rose_heaven: 'cloud_dawn_angelic_swoosh',
        cloud_part_blue_storm_clear: 'cloud_part_heavenly_breeze',

        // Pure audio-only impact SFX openers (zero visual overlay)
        sfx_cinema_boom: 'impact_cinema_boom',
        sfx_riser_slam: 'impact_riser_slam',
        sfx_whip_whoosh: 'impact_whip_whoosh',
        sfx_sacred_bell: 'impact_sacred_cathedral_bell',
        sfx_heartbeat_drop: 'impact_heartbeat_double',
        sfx_thunder_crack: 'impact_thunder_crack',
        sfx_shutter_freeze: 'impact_camera_flash_shutter',
        sfx_piano_deep_drop: 'impact_piano_deep_chord',
        sfx_sword_ring: 'impact_sword_metallic_ring',
        sfx_news_breaking_hit: 'impact_news_breaking_hit',
        sfx_boom_zero_sync: 'impact_cinema_boom',
        sfx_angelic_choir: 'sacred_angelic_choir',
        sfx_orthodox_sanctuary: 'sacred_orthodox_sanctuary',
        sfx_celestial_horn: 'sacred_glory_celestial_horn',
        sfx_worship_strings: 'sacred_worship_strings_swell',
        sfx_dark_braam: 'cinema_dark_braam',
        sfx_808_sub_drop: 'cinema_808_sub_drop',
        sfx_epic_taiko: 'cinema_epic_taiko_slam',
        sfx_tuba_impact: 'cinema_orchestra_tuba_impact',
        sfx_oak_doors_foley: 'foley_oak_doors_slam_echo',
        sfx_gospel_scroll: 'foley_gospel_scroll_unroll',
        sfx_blinds_pull: 'foley_blinds_slat_pull',
        sfx_atonement_piano: 'warm_piano_strings_atonement',
        sfx_autumn_guitar: 'warm_acoustic_guitar_autumn',
        sfx_xmas_sleigh: 'xmas_festive_sleigh_orchestra',
        neon_bulb_1_day: 'warm_piano_strings_atonement',
        neon_bulb_321_count: 'countdown_321_tension',
        neon_bulb_7_gold: 'sacred_worship_strings_swell',
        neon_year_2026_2027: 'countdown_321_tension',
        neon_date_mmdd: 'warm_piano_strings_atonement',
        neon_date_yyyy_mmdd: 'countdown_321_tension',
        neon_date_english: 'sacred_worship_strings_swell',
        neon_date_yesterday_flip: 'countdown_321_tension',
        newyear_2026_2027_ring: 'curtain_grand_fanfare',
        black_text_fly_through: 'impact_cinema_boom',
        black_mirror_slit: 'impact_riser_slam',
        black_bw_five_panels: 'cinema_808_sub_drop',
        black_top_down_curtain: 'impact_whip_whoosh',
        dove_xmas_mail_reveal: 'xmas_wonder_glockenspiel',
        dove_grace_light_reveal: 'sacred_angelic_choir',
        nye_slot_reel_2027: 'countdown_321_tension',
        nye_ember_burn_2027: 'impact_cinema_boom',
        nye_scratch_foil_2027: 'holiday_gift_sparkle',
        nye_laser_outline_2027: 'impact_riser_slam',
        nye_calendar_tear_2027: 'parchment_paper_quill',
        nye_polaroid_flash_2027: 'impact_camera_flash_shutter',
        nye_drone_swarm_2027: 'countdown_321_tension',
        nye_drone_star_dove_2027: 'sacred_angelic_choir',
        xmas_fairy_lights_2027: 'xmas_wonder_glockenspiel',
        xmas_aurora_crystal_lights: 'winter_crystal_bells',
        nye_sparkler_script_2027: 'holiday_gift_sparkle',
        nye_editorial_serif_2027: 'prism_glass_shimmer',
        nye_drone_dove_2027: 'sacred_angelic_choir',
        nye_drone_cathedral_crown_2027: 'sacred_glory_celestial_horn',
        xmas_drone_tree_star_2027: 'xmas_festive_sleigh_orchestra',
        xmas_cartier_ribbon_lights: 'morning_sheer_harp',
        xmas_warm_candle_halo_2027: 'sacred_worship_strings_swell',
        nye_champagne_effervescence_2027: 'holiday_gift_sparkle',
        nye_chrysanthemum_pyro_2027: 'curtain_grand_fanfare',
        nye_eclipse_diamond_ring_2027: 'impact_piano_deep_chord',
        nye_a24_kinetic_kerning_2027: 'warm_piano_strings_atonement',
        nye_liquid_24k_hairline_2027: 'impact_sacred_cathedral_bell',
        xmas_nordic_aurora_curtain_2027: 'cloud_dawn_angelic_swoosh',
        nye_celestial_constellation_2027: 'prism_glass_shimmer',
        xmas_diamond_prism_refraction: 'winter_crystal_bells',
        faith_tyndall_godrays_2027: 'cloud_part_heavenly_breeze',
        nye_horology_astrolabe_2027: 'countdown_321_tension',
        nye_liquid_platinum_mercury_2027: 'dark_cinema_pulse',
        xmas_macro_ice_fern_2027: 'winter_crystal_bells',
        nye_golden_harp_strings_2027: 'morning_sheer_harp',
        faith_gilded_petal_breeze_2027: 'warm_piano_strings_atonement',
        nye_ysl_blade_monolith_2027: 'impact_whip_whoosh',
        faith_cathedral_rose_stain_2027: 'sacred_orthodox_sanctuary',
        nye_interstellar_halo_lens_2027: 'cinema_dark_braam',
        xmas_swarovski_chandelier_2027: 'xmas_wonder_glockenspiel',
        faith_drone_heaven_stairway_2027: 'sacred_prayer_organ',
        nye_chanel_gold_embroidery_2027: 'warm_acoustic_guitar_autumn',
        nye_kintsugi_gold_veins_2027: 'impact_piano_deep_chord',
        nye_silk_chiffon_veil_2027: 'morning_sheer_harp',
        nye_sky_lantern_ascension_2027: 'sacred_worship_strings_swell',
        nye_leica_swirl_bokeh_2027: 'film_burn_whoosh',
        nye_symphonic_cymatics_halo_2027: 'curtain_grand_fanfare',
        intro_en_gold_script_xmas: 'xmas_wonder_glockenspiel',
        intro_en_sparkler_nye: 'holiday_gift_sparkle',
        intro_en_v1_bulbs_xmas: 'xmas_festive_sleigh_orchestra',
        intro_en_v1_bulbs_nye: 'curtain_grand_fanfare',
        intro_en_fairy_xmas: 'xmas_wonder_glockenspiel',
        intro_en_drone_nye: 'countdown_321_tension',
        intro_en_drone_dove_xmas: 'sacred_angelic_choir',
        intro_en_cartier_xmas: 'morning_sheer_harp',
        intro_en_willow_nye: 'curtain_grand_fanfare',
        intro_en_aurora_holy_night: 'winter_crystal_bells',
        intro_en_vogue_nye: 'prism_glass_shimmer',
        intro_en_bless_daily: 'sacred_worship_strings_swell',
        morph_open_smash_hammer: 'impact_riser_slam',
        morph_open_split_flap: 'countdown_321_tension',
        morph_open_golden_sand: 'cloud_part_heavenly_breeze',
        morph_open_ice_shatter: 'winter_crystal_bells',
        morph_open_butterfly_bloom: 'morning_sheer_harp',
        morph_open_phoenix_rebirth: 'film_burn_whoosh',
        morph_open_golden_wave: 'cloud_dawn_angelic_swoosh',
        morph_open_candle_wish: 'warm_piano_strings_atonement',
        morph_open_matrix_decode: 'crt_glitch_powerup',
        morph_open_magnetic_snap: 'cinema_dark_braam',
        morph_open_thunder_strike: 'impact_thunder_crack',
        morph_open_crystal_prism: 'prism_glass_shimmer',
        morph_open_eraser_write: 'parchment_paper_quill',
        morph_open_balloon_swap: 'xmas_wonder_glockenspiel',
        morph_open_portal_doors: 'impact_sacred_cathedral_bell',
        morph_open_origami_diamond: 'curtain_grand_fanfare',
        morph_open_xmas_holly_mist: 'xmas_wonder_glockenspiel',
        morph_open_xmas_fairy_lights: 'xmas_festive_sleigh_orchestra',
        morph_open_xmas_snowglobe_frost: 'winter_crystal_bells',
        morph_open_xmas_sleigh_bell: 'holiday_gift_sparkle',
        morph_open_xmas_candy_ribbon: 'morning_sheer_harp',
        morph_open_xmas_candle_advent: 'warm_piano_strings_atonement',
    };

    function getIntroAudioTrackMeta(trackId) {
        if (!trackId || typeof trackId !== 'string') return null;
        return INTRO_AUDIO_TRACK_MAP[trackId] || null;
    }

    function getDefaultIntroAudioForPreset(presetOrId) {
        if (typeof presetOrId === 'string') {
            if (INTRO_PRESET_AUDIO_MAP[presetOrId]) return INTRO_PRESET_AUDIO_MAP[presetOrId];
            return 'curtain_grand_fanfare';
        }
        const preset = presetOrId || {};
        const id = preset.intro_style || preset.id || '';
        if (id && INTRO_PRESET_AUDIO_MAP[id]) return INTRO_PRESET_AUDIO_MAP[id];

        const cat = preset.intro_category || '';
        const layout = preset.intro_layout || '';
        const style = preset.intro_curtain_style || '';
        const theme = preset.intro_curtain_theme || '';

        if (cat === 'flag' || layout === 'flag_reveal') return 'patriotic_freedom_anthem';
        if (cat === 'dove' || layout === 'dove_flight_reveal') {
            return style === 'dove_xmas_mail' ? 'xmas_wonder_glockenspiel' : 'sacred_angelic_choir';
        }
        if (cat === 'eagle' || layout === 'eagle_ink_reveal') return 'eagle_canyon_drum';
        if (cat === 'cardinal' || layout === 'cardinal_reveal') return 'cardinal_woodland_chime';
        if (cat === 'glitch' || layout === 'glitch_reveal') {
            return style === 'cyber_rgb_slice' ? 'viral_hook_punch' : 'crt_glitch_powerup';
        }
        if (cat === 'film_burn' || layout === 'film_burn_reveal') return 'film_burn_whoosh';
        if (cat === 'polaroid' || layout === 'polaroid_reveal') return 'polaroid_shutter_snap';
        if (cat === 'prism' || layout === 'prism_reveal') return 'prism_glass_shimmer';
        if (cat === 'sfx_only' || layout === 'audio_only') return 'impact_cinema_boom';
        if (cat === 'clouds' || layout === 'cloud_reveal') {
            return (theme === 'cloud_golden_dawn' || theme === 'cloud_rose_heaven' || style === 'cloud_part_golden' || style === 'cloud_part_rose')
                ? 'cloud_dawn_angelic_swoosh'
                : 'cloud_part_heavenly_breeze';
        }
        if (cat === 'paper' || layout === 'paper_reveal') {
            return (style === 'watercolor_wash') ? 'warm_acoustic_guitar_autumn' : 'parchment_paper_quill';
        }
        if (cat === 'black' || layout === 'black_reveal') {
            if (style === 'text_fly_through') return 'impact_cinema_boom';
            if (style === 'mirror_slit') return 'impact_riser_slam';
            if (style === 'bw_five_panels') return 'cinema_808_sub_drop';
            if (style === 'top_down_wipe') return 'impact_whip_whoosh';
            return style === 'film_wake' ? 'countdown_321_tension' : 'dark_cinema_pulse';
        }
        if (cat === 'frost' || layout === 'frost_wipe') return 'winter_crystal_bells';
        if (cat === 'blinds' || layout === 'blinds_reveal') {
            return 'foley_blinds_slat_pull';
        }
        if (cat === 'doors' || layout === 'doors_reveal') {
            return 'wooden_doors_sanctuary';
        }
        if (cat === 'iris' || layout === 'iris_spotlight') {
            if (style === 'cross_light') return 'sacred_prayer_organ';
            if (style === 'white_bloom_cross') return 'sacred_worship_strings_swell';
            if (style === 'star_iris') return 'xmas_festive_sleigh_orchestra';
            if (style === 'film_leader') return 'countdown_321_tension';
            if (style === 'shutter_blades') return 'impact_camera_flash_shutter';
            return 'curtain_grand_fanfare';
        }
        if (layout === 'neon_bulb_digit') {
            return (preset.intro_center_mode === 'countdown_sec' || preset.intro_center_mode === 'transition_flip')
                ? 'countdown_321_tension'
                : 'warm_piano_strings_atonement';
        }
        if (layout === 'luxury_light_show') {
            if (style === 'drone_star_totem') return 'sacred_angelic_choir';
            if (style === 'xmas_fairy_bokeh' || style === 'helium_balloon_swap') return 'xmas_wonder_glockenspiel';
            if (style === 'xmas_aurora_crystal' || style === 'ice_shatter_rebirth') return 'winter_crystal_bells';
            if (style === 'sparkler_pyro') return 'holiday_gift_sparkle';
            if (style === 'editorial_flare' || style === 'crystal_prism_spin') return 'prism_glass_shimmer';
            if (style === 'smash_hammer_tail') return 'impact_riser_slam';
            if (style === 'golden_sand_wind') return 'cloud_part_heavenly_breeze';
            if (style === 'butterfly_chrysalis_bloom') return 'morning_sheer_harp';
            if (style === 'phoenix_wing_rebirth') return 'film_burn_whoosh';
            if (style === 'golden_wave_wash') return 'cloud_dawn_angelic_swoosh';
            if (style === 'candle_smoke_wish') return 'warm_piano_strings_atonement';
            if (style === 'matrix_gold_decode') return 'crt_glitch_powerup';
            if (style === 'magnetic_particle_snap') return 'cinema_dark_braam';
            if (style === 'thunderbolt_strike_morph') return 'impact_thunder_crack';
            if (style === 'eraser_handwrite_fix') return 'parchment_paper_quill';
            if (style === 'portal_golden_doors') return 'impact_sacred_cathedral_bell';
            if (style === 'origami_diamond_fold') return 'curtain_grand_fanfare';
            return 'countdown_321_tension';
        }
        if (cat === 'nye_2027' || layout === 'nye_kinetic_reveal') {
            if (style === 'nye_ember_burn') return 'impact_cinema_boom';
            if (style === 'nye_scratch_foil') return 'holiday_gift_sparkle';
            if (style === 'nye_laser_outline') return 'impact_riser_slam';
            if (style === 'nye_calendar_tear') return 'parchment_paper_quill';
            if (style === 'nye_polaroid_flash') return 'impact_camera_flash_shutter';
            return 'countdown_321_tension';
        }
        if (cat === 'capcut_pro' || layout === 'capcut_pro_motion') {
            if (preset && preset.intro_audio_preset) return preset.intro_audio_preset;
            return 'impact_whip_whoosh';
        }
        if (cat === 'xmas_viral' || layout === 'xmas_viral_motion') {
            if (preset && preset.intro_audio_preset) return preset.intro_audio_preset;
            return 'xmas_festive_sleigh_orchestra';
        }
        if (cat === 'envelope_card' || layout === 'envelope_card_fly_open') {
            if (preset && preset.intro_audio_preset) return preset.intro_audio_preset;
            if (style === 'envelope_card_faith') return 'sacred_angelic_choir';
            if (style === 'envelope_card_nye_2027') return 'holiday_gift_sparkle';
            return 'xmas_wonder_glockenspiel';
        }
        if (cat === 'xmas_ae' || layout === 'xmas_ae_motion') {
            if (preset && preset.intro_audio_preset) return preset.intro_audio_preset;
            return 'xmas_festive_sleigh_orchestra';
        }
        if (cat === 'gift' || layout === 'gift_scroll_reveal') {
            return (style === 'wax_scroll' || style === 'envelope_flap') ? 'parchment_paper_quill' : 'holiday_gift_sparkle';
        }
        if (cat === 'curtain' || layout === 'curtain_reveal') {
            if (style === 'sheer_breeze' || theme === 'ivory_linen' || theme === 'blush_rose_gold') return 'morning_sheer_harp';
            if (theme === 'emerald_xmas') return 'xmas_wonder_glockenspiel';
            return 'curtain_grand_fanfare';
        }
        if (layout === 'kinetic_stack') return 'viral_hook_punch';
        if (preset.intro_center_mode === 'countdown_sec') return 'countdown_321_tension';
        return 'xmas_wonder_glockenspiel';
    }

    function resolveIntroAudioPresetId(ov) {
        if (!ov || typeof ov !== 'object') return 'curtain_grand_fanfare';
        const raw = ov.intro_audio_preset;
        if (raw === 'none') return 'none';
        if (raw === 'custom') return 'custom';
        if (raw && raw !== 'auto' && INTRO_AUDIO_TRACK_MAP[raw]) return raw;
        return getDefaultIntroAudioForPreset(ov);
    }

    function normalizeMediaFilePath(rawPath) {
        if (!rawPath || typeof rawPath !== 'string') return '';
        const trimmed = rawPath.trim();
        if (!trimmed) return '';
        if (/^(https?|blob|data):/i.test(trimmed)) return trimmed;
        if (/^(?:local-media|file):\/\//i.test(trimmed)) {
            const asFileUrl = trimmed.replace(/^local-media:/i, 'file:');
            if (typeof require === 'function') {
                try {
                    const { fileURLToPath } = require('url');
                    let p = fileURLToPath(asFileUrl);
                    if (typeof process !== 'undefined' && process.platform === 'win32' && /^\/+[a-zA-Z]:/.test(p)) {
                        p = p.replace(/^\/+([a-zA-Z]:)/, '$1');
                    }
                    return p;
                } catch (_) {}
            }
            try {
                let decoded = decodeURIComponent(asFileUrl.replace(/^file:\/\//i, ''));
                if (/^\/+[a-zA-Z]:/.test(decoded)) decoded = decoded.replace(/^\/+([a-zA-Z]:)/, '$1');
                return decoded;
            } catch (_) {}
        }
        return trimmed;
    }

    function _getNodeRequire() {
        try {
            if (typeof require === 'function') return require;
            if (typeof window !== 'undefined' && typeof window.require === 'function') return window.require;
        } catch (_) {}
        return null;
    }

    function resolveIntroAudioFsPath(ovOrId, opts = {}) {
        const req = _getNodeRequire();
        let fs = null;
        let path = null;
        if (req) {
            try {
                fs = req('fs');
                path = req('path');
            } catch (_) {}
        }

        let trackId = '';
        let customPath = '';
        if (typeof ovOrId === 'string') {
            trackId = ovOrId;
        } else if (ovOrId && typeof ovOrId === 'object') {
            trackId = resolveIntroAudioPresetId(ovOrId);
            customPath = ovOrId.intro_audio_custom_path || '';
        }
        if (trackId === 'none') return '';
        if (trackId === 'custom') {
            const cleaned = normalizeMediaFilePath(customPath);
            if (!cleaned) return '';
            if (/^https?:/i.test(cleaned) || /^blob:/i.test(cleaned)) return cleaned;
            if (fs && !fs.existsSync(cleaned)) return '';
            return cleaned;
        }

        const meta = getIntroAudioTrackMeta(trackId);
        if (!meta) return '';

        const rel = `intro-audio/${meta.fileName}`;
        if (fs && path) {
            const candidates = [];
            if (opts.assetsDir) candidates.push(path.join(opts.assetsDir, 'intro-audio', meta.fileName));
            if (typeof process !== 'undefined' && typeof process.resourcesPath === 'string' && process.resourcesPath) {
                candidates.push(path.join(process.resourcesPath, 'assets', 'intro-audio', meta.fileName));
            }
            if (typeof __dirname === 'string') {
                candidates.push(path.join(__dirname, '..', 'assets', 'intro-audio', meta.fileName));
                candidates.push(path.join(__dirname, 'assets', 'intro-audio', meta.fileName));
            }
            if (typeof process !== 'undefined' && typeof process.cwd === 'function') {
                candidates.push(path.join(process.cwd(), 'assets', 'intro-audio', meta.fileName));
                candidates.push(path.join(process.cwd(), 'dist', 'assets', 'intro-audio', meta.fileName));
            }
            for (const cand of candidates) {
                try {
                    if (cand && fs.existsSync(cand)) return cand;
                } catch (_) {}
            }
        }
        return rel;
    }

    function resolveIntroAudioPlayableUrl(ovOrId) {
        let trackId = '';
        let customPath = '';
        if (typeof ovOrId === 'string') {
            trackId = ovOrId;
        } else if (ovOrId && typeof ovOrId === 'object') {
            trackId = resolveIntroAudioPresetId(ovOrId);
            customPath = ovOrId.intro_audio_custom_path || '';
        }
        if (!trackId || trackId === 'none') return '';

        const toUrl = (raw) => {
            if (!raw) return '';
            if (/^(https?|blob|data|local-media):/i.test(raw)) return raw;
            if (typeof window !== 'undefined' && typeof window.electronAPI?.toFileUrl === 'function') {
                return window.electronAPI.toFileUrl(raw);
            }
            if (/^file:\/\//i.test(raw)) return raw;
            return raw;
        };

        if (trackId === 'custom') {
            return customPath ? toUrl(customPath) : '';
        }

        const meta = getIntroAudioTrackMeta(trackId);
        if (!meta) return '';
        const rel = `intro-audio/${meta.fileName}`;

        if (typeof window !== 'undefined' && typeof window.electronAPI?.resolveAssetUrl === 'function') {
            try {
                const resolved = window.electronAPI.resolveAssetUrl(rel);
                if (resolved) return resolved;
            } catch (_) {}
        }

        const fsPath = resolveIntroAudioFsPath(trackId);
        if (fsPath && fsPath !== rel) {
            return toUrl(fsPath);
        }

        if (typeof window !== 'undefined' && window.location) {
            if (window.location.protocol === 'http:' || window.location.protocol === 'https:') {
                return `/assets/${rel}`;
            }
            return `./assets/${rel}`;
        }
        return `/assets/${rel}`;
    }

    function findActiveIntroOverlay(overlays, options = {}) {
        if (!Array.isArray(overlays) || !overlays.length) return null;
        if (options.showIntro === false) return null;
        for (let i = overlays.length - 1; i >= 0; i--) {
            const ov = overlays[i];
            if (ov && !ov.disabled && (ov.type === 'intro_countdown' || ov.is_intro_countdown)) {
                return ov;
            }
        }
        return null;
    }

    function getIntroAudioDefaultVolume(ov) {
        const trackId = resolveIntroAudioPresetId(ov);
        if (trackId === 'none') return 0;
        const meta = getIntroAudioTrackMeta(trackId);
        const baseVol = meta?.defaultVolume ?? 85;
        return ov && ov.intro_delay_body === false ? Math.round(baseVol * 0.65) : baseVol;
    }

    function buildIntroAudioClipForTask({ task, overlays, showIntro = true, assetsDir = '', timelineStart = 0 } = {}) {
        const ovList = Array.isArray(overlays) ? overlays : (Array.isArray(task?.overlays) ? task.overlays : []);
        const introOv = findActiveIntroOverlay(ovList, { showIntro });
        if (!introOv) return null;

        const trackId = resolveIntroAudioPresetId(introOv);
        if (!trackId || trackId === 'none') return null;

        const sourcePath = resolveIntroAudioFsPath(introOv, { assetsDir });
        if (!sourcePath || (!/^https?:/i.test(sourcePath) && !sourcePath.includes('/') && !sourcePath.includes('\\'))) {
            // Unresolved relative fallback on disk when missing
            if (!sourcePath || sourcePath.startsWith('intro-audio/')) {
                const req = _getNodeRequire();
                if (req) return null;
            }
        }
        if (!sourcePath) return null;

        const startSec = Math.max(0, Number(introOv.start) || 0);
        const endSec = Math.max(startSec + 0.4, Number(introOv.end) || 2.5);
        const durSec = Math.max(0.4, endSec - startSec);
        const rawVol = introOv.intro_audio_volume;
        const volume = Number.isFinite(Number(rawVol))
            ? Math.max(0, Math.min(200, Number(rawVol)))
            : getIntroAudioDefaultVolume(introOv);
        if (volume <= 0) return null;

        const rawFade = introOv.intro_audio_fade_out;
        const fadeOut = Number.isFinite(Number(rawFade))
            ? Math.max(0, Math.min(durSec * 0.75, Number(rawFade)))
            : Math.min(0.45, durSec * 0.3);

        return {
            sourcePath,
            audioMode: 'mix',
            timelineStart: Math.max(0, (Number(timelineStart) || 0) + startSec),
            duration: durSec,
            sourceTrimStart: 0,
            volume,
            fadeOut,
            isIntroAudio: true,
            trackId,
        };
    }

    function computeIntroAudioPlaybackState(overlays, mainTime, options = {}) {
        const showIntro = options.showIntro !== undefined ? Boolean(options.showIntro) : true;
        const introOv = findActiveIntroOverlay(overlays, { showIntro });
        if (!introOv) {
            return { url: '', active: false, localTime: 0, gain: 0, ovStart: 0, ovEnd: 0, trackId: 'none' };
        }
        const trackId = resolveIntroAudioPresetId(introOv);
        if (!trackId || trackId === 'none') {
            return { url: '', active: false, localTime: 0, gain: 0, ovStart: 0, ovEnd: 0, trackId: 'none' };
        }
        const url = resolveIntroAudioPlayableUrl(introOv);
        if (!url) {
            return { url: '', active: false, localTime: 0, gain: 0, ovStart: 0, ovEnd: 0, trackId };
        }
        const ovStart = Math.max(0, Number(introOv.start) || 0);
        const ovEnd = Math.max(ovStart + 0.4, Number(introOv.end) || 2.5);
        const dur = Math.max(0.4, ovEnd - ovStart);
        const rawVol = introOv.intro_audio_volume;
        const baseVolPct = Number.isFinite(Number(rawVol))
            ? Math.max(0, Math.min(200, Number(rawVol)))
            : getIntroAudioDefaultVolume(introOv);
        const rawFade = introOv.intro_audio_fade_out;
        const fadeOut = Number.isFinite(Number(rawFade))
            ? Math.max(0, Math.min(dur * 0.75, Number(rawFade)))
            : Math.min(0.45, dur * 0.3);

        const t = Number(mainTime);
        const active = Number.isFinite(t) && t >= ovStart && t < ovEnd;
        const localTime = active ? Math.max(0, t - ovStart) : 0;
        let env = 1;
        if (!active) {
            env = 0;
        } else if (fadeOut > 0.01 && localTime > dur - fadeOut) {
            env = Math.max(0, (dur - localTime) / fadeOut);
        }
        const gain = Math.max(0, (baseVolPct / 100) * env);

        return {
            url,
            active,
            localTime,
            gain,
            baseVolPct,
            fadeOut,
            ovStart,
            ovEnd,
            trackId,
        };
    }

    return {
        INTRO_AUDIO_TRACKS,
        INTRO_AUDIO_TRACK_MAP,
        INTRO_PRESET_AUDIO_MAP,
        getIntroAudioTrackMeta,
        getDefaultIntroAudioForPreset,
        getIntroAudioDefaultVolume,
        resolveIntroAudioPresetId,
        normalizeMediaFilePath,
        resolveIntroAudioFsPath,
        resolveIntroAudioPlayableUrl,
        findActiveIntroOverlay,
        buildIntroAudioClipForTask,
        computeIntroAudioPlaybackState,
    };
}));
