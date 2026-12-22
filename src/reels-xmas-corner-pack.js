// 100 Curated "四角漫画圣诞" Variant Borders (Center-Clear / Clean No-Particle / Static Border)
// Shared across live preview, ReelsEffectDrawer, ReelsDecorPanel, isolated WYSIWYG export, and tests.
(function () {
    'use strict';

    // 10 themed mini-series × 10 bespoke corner combinations = 100 variants
    // Format compactly: [id, name, c1, c2, tlIcon, trIcon, blIcon, brIcon, bcStyle, tcStyle, cornerTrim, opts]
    const RAW_CORNER_SPECS = [
        // ── 系列 1 (001-010): 🎅 四角漫画经典翻版 (直接延续 FB 17314655 爆款基因) ──
        ['xmas_corner_001_classic_bells_swap', '🎅 四角漫画01·圣诞帽+双金铃+双绿礼盒+彩灯串', '#DC2626', '#EAB308', 'xmas_comic_santa_hat', 'jingle_bell', 'xmas_isometric_gift_box', 'xmas_isometric_gift_box', 'curly_lights', 'none', 'none'],
        ['xmas_corner_002_silhouettes_redgifts', '🎁 四角漫画02·红丝绒帽+鎏金剪影+对称红金礼盒+彩灯', '#DC2626', '#FACC15', 'santa_feather', 'xmas_gold_hanging_silhouettes', 'xmas_gift_red_gold', 'xmas_gift_red_gold', 'curly_lights', 'none', 'none'],
        ['xmas_corner_003_tree_candy_corners', '🎄 四角漫画03·圣诞帽+金星圣诞树+绿礼盒+拐杖糖+金灯', '#16A34A', '#DC2626', 'xmas_comic_santa_hat', 'christmas_tree', 'xmas_isometric_gift_box', 'candy_cane', 'gold_bulb_arc', 'none', 'comic_ink'],
        ['xmas_corner_004_wreath_stockings_twist', '🧦 四角漫画04·冬青门环+鎏金剪影+双壁炉毛绒袜+彩灯', '#B91C1C', '#15803D', 'xmas_wreath_gold', 'xmas_gold_hanging_silhouettes', 'xmas_stocking_plush', 'xmas_stocking_plush', 'curly_lights', 'none', 'none'],
        ['xmas_corner_005_baubles_duo_gifts', '🪩 四角漫画05·红金彩球+祖母绿彩球+双等轴绿盒+星芒弧', '#DC2626', '#059669', 'xmas_ornament_red', 'xmas_ornament_pine', 'xmas_isometric_gift_box', 'xmas_isometric_gift_box', 'star_constellation', 'gold_beads', 'gold_filigree_l'],
        ['xmas_corner_006_hat_bow_gifts_pure', '🎀 四角漫画06·漫画圣诞帽+丝绒大蝴蝶结+绿盒+红盒 (无底灯留字)', '#DC2626', '#F59E0B', 'xmas_comic_santa_hat', 'xmas_velvet_bow', 'xmas_isometric_gift_box', 'xmas_gift_red_gold', 'none', 'none', 'none'],
        ['xmas_corner_007_carousel_holly_lights', '🎠 四角漫画07·松枝双铃挂饰+冬青红果+双绿盒+糖果彩灯', '#F59E0B', '#DC2626', 'xmas_carousel_ornament', 'holly_berry', 'xmas_isometric_gift_box', 'xmas_isometric_gift_box', 'candy_bulb_arc', 'none', 'candy_stripe'],
        ['xmas_corner_008_fairylights_tree_gifts', '💡 四角漫画08·暖金彩灯球+漫画圣诞帽+双金星圣诞树+绿花环', '#FBBF24', '#16A34A', 'xmas_fairy_lights', 'xmas_comic_santa_hat', 'christmas_tree', 'christmas_tree', 'pine_holly_swag', 'none', 'pine_l'],
        ['xmas_corner_009_cascading_ribbon_set', '🎗️ 四角漫画09·漫画圣诞帽+长飘带大结+鎏金剪影+等轴绿盒', '#9F1239', '#EAB308', 'xmas_comic_santa_hat', 'xmas_oversized_cascading_bow', 'xmas_gold_hanging_silhouettes', 'xmas_isometric_gift_box', 'gold_bulb_arc', 'none', 'none'],
        ['xmas_corner_010_brass_bells_classic', '🔔 四角漫画10·三联黄铜马铃+冬青花环+对称绿礼盒+彩灯串', '#EAB308', '#15803D', 'xmas_leather_brass_bells', 'xmas_wreath_gold', 'xmas_isometric_gift_box', 'xmas_isometric_gift_box', 'curly_lights', 'tiny_holly', 'gold_filigree_l'],

        // ── 系列 2 (011-020): 🧸 萌趣圣诞动物与角色家族 ──
        ['xmas_corner_011_rudolph_hat_gifts', '🦌 四角萌趣11·红鼻驯鹿+漫画圣诞帽+双绿礼盒+彩色串灯', '#B45309', '#DC2626', 'xmas_reindeer_rudolph', 'xmas_comic_santa_hat', 'xmas_isometric_gift_box', 'xmas_isometric_gift_box', 'curly_lights', 'none', 'none'],
        ['xmas_corner_012_snowman_twins_joy', '⛄ 四角萌趣12·红围巾雪人+冬青双铃+绿盒+钻光大雪花', '#38BDF8', '#DC2626', 'xmas_snowman_scarf', 'jingle_bell', 'xmas_isometric_gift_box', 'xmas_snowman_scarf', 'icicle_scallop', 'none', 'frost_l'],
        ['xmas_corner_013_tartan_bear_robin', '🧸 四角萌趣13·格纹毛衣泰迪熊+红胸知更鸟+双绿礼盒+暖灯', '#991B1B', '#EA580C', 'xmas_tartan_sweater_bear', 'xmas_robin_winter', 'xmas_isometric_gift_box', 'xmas_isometric_gift_box', 'gold_bulb_arc', 'none', 'comic_ink'],
        ['xmas_corner_014_canadian_moose_park', '🫎 四角萌趣14·红白围巾驼鹿+鎏金剪影+针织手套+毛绒袜', '#B91C1C', '#EAB308', 'xmas_canadian_scarf_moose', 'xmas_gold_hanging_silhouettes', 'xmas_mitten_knit', 'xmas_stocking_plush', 'curly_lights', 'none', 'pine_l'],
        ['xmas_corner_015_golden_retriever_pup', '🐶 四角萌趣15·鹿角小金毛犬+漫画圣诞帽+牛奶曲奇+红金礼盒', '#F59E0B', '#DC2626', 'xmas_na_golden_retriever_pup', 'xmas_comic_santa_hat', 'xmas_milk_cookies_plate', 'xmas_gift_red_gold', 'candy_bulb_arc', 'none', 'none'],
        ['xmas_corner_016_lamb_shepherd_warmth', '🐑 四角萌趣16·圣光小绵羊+爱心小羊羔+伯利恒星+平安烛', '#FDE047', '#F472B6', 'gentle_lamb_halo', 'shepherd_lamb_heart', 'xmas_bethlehem_star', 'xmas_advent_candle', 'star_constellation', 'mini_stars', 'gold_filigree_l'],
        ['xmas_corner_017_nutcracker_guards', '💂 四角萌趣17·对称双胡桃夹子+鎏金剪影+红丝绒帽+彩灯', '#DC2626', '#EAB308', 'santa_feather', 'xmas_gold_hanging_silhouettes', 'xmas_nutcracker_soldier', 'xmas_nutcracker_soldier', 'curly_lights', 'none', 'velvet_l'],
        ['xmas_corner_018_robin_pair_holly', '🐦 四角萌趣18·知更鸟双栖冬青+松果松枝+对称绿礼盒+松枝弧', '#EA580C', '#15803D', 'xmas_robin_winter', 'xmas_robin_winter', 'xmas_isometric_gift_box', 'xmas_isometric_gift_box', 'pine_holly_swag', 'tiny_holly', 'pine_l'],
        ['xmas_corner_019_bear_snowman_winter', '❄️ 四角萌趣19·泰迪熊+围巾雪人+圣诞树+红色大礼盒 (无底灯)', '#38BDF8', '#991B1B', 'xmas_tartan_sweater_bear', 'xmas_snowman_scarf', 'christmas_tree', 'xmas_gift_red_gold', 'none', 'none', 'frost_l'],
        ['xmas_corner_020_reindeer_sleigh_ride', '🛷 四角萌趣20·金饰圣诞雪橇+鲁道夫驯鹿+漫画帽+金铃彩灯', '#DC2626', '#F59E0B', 'xmas_reindeer_rudolph', 'xmas_sleigh_gold', 'xmas_comic_santa_hat', 'jingle_bell', 'gold_bulb_arc', 'none', 'none'],

        // ── 系列 3 (021-030): 🌟 伯利恒圣夜与北美教会祈祷爆款 ──
        ['xmas_corner_021_bethlehem_angel_choir', '👼 四角圣夜21·报喜金翼天使+伯利恒圣星+圣光圣经+平和白鸽', '#FACC15', '#F59E0B', 'xmas_angel_trumpet', 'xmas_bethlehem_star', 'xmas_holly_open_bible', 'xmas_peace_dove_holly', 'star_constellation', 'mini_stars', 'gold_filigree_l'],
        ['xmas_corner_022_church_candle_vigil', '⛪ 四角圣夜22·雪顶圣诞钟楼+将临期平安烛+圣光音符+金礼盒', '#F59E0B', '#D97706', 'xmas_church_steeple', 'xmas_advent_candle', 'xmas_carol_music', 'xmas_gift_red_gold', 'gold_bulb_arc', 'none', 'gold_filigree_l'],
        ['xmas_corner_023_nativity_holy_night', '👶 四角圣夜23·伯利恒圣婴马槽+东方三博士宝盒+金翼天使+星星弧', '#FDE047', '#EAB308', 'xmas_na_nativity_holy_manger', 'xmas_bethlehem_star', 'xmas_na_magi_gold_chest', 'xmas_angel_trumpet', 'star_constellation', 'gold_beads', 'none'],
        ['xmas_corner_024_heaven_wax_blessings', '💌 四角圣夜24·天堂火漆金十字信+鎏金剪影+白鸽衔礼+祈祷念珠', '#B91C1C', '#FACC15', 'xmas_na_heaven_wax_letter', 'xmas_gold_hanging_silhouettes', 'ph_dove_gift_box', 'ph_praying_rosary_amen', 'none', 'none', 'gold_filigree_l'],
        ['xmas_corner_025_dove_cross_candles', '🕊️ 四角圣夜25·冬青和平白鸽+伯利恒星+燃烧红烛+绿礼盒', '#22C55E', '#FDE047', 'xmas_peace_dove_holly', 'xmas_bethlehem_star', 'ph_cross_red_candle', 'xmas_isometric_gift_box', 'pine_holly_swag', 'none', 'pine_l'],
        ['xmas_corner_026_manger_carol_grace', '🎼 四角圣夜26·马槽圣光+圣诗音符+翻开金边圣经+双铃结', '#D97706', '#F59E0B', 'xmas_nativity_manger', 'xmas_carol_music', 'xmas_holly_open_bible', 'jingle_bell', 'gold_bulb_arc', 'none', 'none'],
        ['xmas_corner_027_lamb_shepherd_stars', '✝️ 四角圣夜27·金翼天使+温柔小绵羊+三博士金盒+翻开圣经 (留白框)', '#FACC15', '#D97706', 'xmas_angel_trumpet', 'gentle_lamb_halo', 'xmas_na_magi_gold_chest', 'xmas_holly_open_bible', 'none', 'mini_stars', 'gold_filigree_l'],
        ['xmas_corner_028_silent_night_streetlamp', '🏮 四角圣夜28·雪夜暖光街灯+平安钟楼+圣经金卷+暖烛', '#FBBF24', '#1E3A8A', 'xmas_victorian_snow_streetlamp', 'xmas_church_steeple', 'xmas_holly_open_bible', 'xmas_advent_candle', 'star_constellation', 'none', 'none'],
        ['xmas_corner_029_ph_dove_rosary_xmas', '🙏 四角圣夜29·漫画圣诞帽+白鸽叼绿盒+合十念珠+红蜡烛+彩灯', '#DC2626', '#22C55E', 'xmas_comic_santa_hat', 'ph_dove_gift_box', 'ph_praying_rosary_amen', 'ph_cross_red_candle', 'curly_lights', 'none', 'comic_ink'],
        ['xmas_corner_030_royal_stars_bells_faith', '🌟 四角圣夜30·伯利恒圣星对称+鎏金双铃+等轴绿盒+金灯泡弧', '#FDE047', '#EAB308', 'xmas_bethlehem_star', 'xmas_bethlehem_star', 'jingle_bell', 'xmas_isometric_gift_box', 'gold_bulb_arc', 'gold_beads', 'gold_filigree_l'],

        // ── 系列 4 (031-040): 🍪 暖冬甜点、姜饼屋与平安夜下午茶 ──
        ['xmas_corner_031_gingerbread_village', '🏠 四角甜点31·糖霜姜饼屋+牛奶曲奇盘+双拐杖糖+糖果灯串', '#D97706', '#DC2626', 'xmas_gingerbread_candy_house', 'xmas_milk_cookies_plate', 'candy_cane', 'candy_cane', 'candy_bulb_arc', 'none', 'candy_stripe'],
        ['xmas_corner_032_cookies_hat_sweet', '🍪 四角甜点32·漫画圣诞帽+热牛奶曲奇+绿礼盒+糖霜姜饼屋', '#DC2626', '#B45309', 'xmas_comic_santa_hat', 'xmas_milk_cookies_plate', 'xmas_isometric_gift_box', 'xmas_gingerbread_candy_house', 'curly_lights', 'none', 'none'],
        ['xmas_corner_033_candy_twins_musicbox', '🍬 四角甜点33·拐杖糖+水晶八音盒+牛奶曲奇+丝绒大蝴蝶结', '#EC4899', '#EF4444', 'candy_cane', 'xmas_spinning_music_box', 'xmas_milk_cookies_plate', 'xmas_velvet_bow', 'candy_bulb_arc', 'none', 'candy_stripe'],
        ['xmas_corner_034_bakery_hat_stocking', '🧁 四角甜点34·糖霜姜饼屋+鎏金剪影+长筒毛绒袜+曲奇盘', '#B45309', '#F59E0B', 'xmas_gingerbread_candy_house', 'xmas_gold_hanging_silhouettes', 'xmas_stocking_plush', 'xmas_milk_cookies_plate', 'gold_bulb_arc', 'none', 'none'],
        ['xmas_corner_035_peppermint_gifts_dual', '🍭 四角甜点35·红白拐杖糖对称+绿盒与红盒对称+底部无字留白', '#EF4444', '#FFFFFF', 'candy_cane', 'candy_cane', 'xmas_isometric_gift_box', 'xmas_gift_red_gold', 'none', 'none', 'candy_stripe'],
        ['xmas_corner_036_sweet_teddy_cookies', '🧸 四角甜点36·圣诞毛衣小熊+糖霜姜饼屋+曲奇盘+八音盒', '#991B1B', '#D97706', 'xmas_tartan_sweater_bear', 'xmas_gingerbread_candy_house', 'xmas_milk_cookies_plate', 'xmas_spinning_music_box', 'curly_lights', 'none', 'none'],
        ['xmas_corner_037_cocoa_fireplace_night', '☕ 四角甜点37·牛奶曲奇+壁炉红袜+漫画圣诞帽+拐杖糖 (暖光灯)', '#B45309', '#FBBF24', 'xmas_milk_cookies_plate', 'xmas_comic_santa_hat', 'xmas_stocking_plush', 'candy_cane', 'gold_bulb_arc', 'tiny_holly', 'none'],
        ['xmas_corner_038_mint_holly_bakery', '🍒 四角甜点38·冬青红果叶+糖霜姜饼屋+拐杖糖+松绿礼盒', '#16A34A', '#EF4444', 'holly_berry', 'xmas_gingerbread_candy_house', 'candy_cane', 'xmas_isometric_gift_box', 'pine_holly_swag', 'none', 'candy_stripe'],
        ['xmas_corner_039_sugar_plums_carol', '🎶 四角甜点39·旋转八音盒+圣诗音符+曲奇盘+圣诞袜+星芒弧', '#38BDF8', '#F59E0B', 'xmas_spinning_music_box', 'xmas_carol_music', 'xmas_milk_cookies_plate', 'xmas_stocking_plush', 'star_constellation', 'none', 'none'],
        ['xmas_corner_040_sweet_clean_frame', '🎀 四角甜点40·飘带大结+姜饼屋+拐杖糖+曲奇 (纯四角零底饰)', '#DC2626', '#F59E0B', 'xmas_oversized_cascading_bow', 'xmas_gingerbread_candy_house', 'candy_cane', 'xmas_milk_cookies_plate', 'none', 'none', 'candy_stripe'],

        // ── 系列 5 (041-050): ❄️ 冰雪奇缘、冰蓝雪花与北欧冷杉 ──
        ['xmas_corner_041_frost_snowflakes_dual', '❄️ 四角冰雪41·钻光雪花双冠+银绿彩球+冰蓝冰凌弧', '#38BDF8', '#FFFFFF', 'snowflake_wand', 'snowflake_wand', 'xmas_ornament_pine', 'xmas_pinecone_frost', 'icicle_scallop', 'none', 'frost_l'],
        ['xmas_corner_042_winter_snowman_magic', '⛄ 四角冰雪42·红围巾雪人+钻光大雪花+雪花手套+雪景八音盒', '#38BDF8', '#E0F2FE', 'xmas_snowman_scarf', 'snowflake_wand', 'xmas_mitten_knit', 'xmas_spinning_music_box', 'icicle_scallop', 'mini_stars', 'frost_l'],
        ['xmas_corner_043_nordic_pine_silver', '🌲 四角冰雪43·覆盖雪霜松果+金星圣诞树+冰蓝雪花+绿礼盒', '#15803D', '#38BDF8', 'xmas_pinecone_frost', 'christmas_tree', 'snowflake_wand', 'xmas_isometric_gift_box', 'pine_holly_swag', 'none', 'frost_l'],
        ['xmas_corner_044_ice_musicbox_dove', '🔮 四角冰雪44·水晶八音盒+和平白鸽+雪花+银边钟楼+冰凌', '#38BDF8', '#F8FAFC', 'xmas_spinning_music_box', 'xmas_peace_dove_holly', 'snowflake_wand', 'xmas_church_steeple', 'icicle_scallop', 'none', 'frost_l'],
        ['xmas_corner_045_nordic_moose_snow', '🫎 四角冰雪45·北欧驼鹿+雪花对称+红毛线手套+雪人 (留白底)', '#38BDF8', '#B91C1C', 'xmas_canadian_scarf_moose', 'snowflake_wand', 'xmas_mitten_knit', 'xmas_snowman_scarf', 'none', 'none', 'frost_l'],
        ['xmas_corner_046_aurora_baubles_blue', '💎 四角冰雪46·祖母绿彩球+水晶八音盒+钻光雪花+圣星弧', '#059669', '#38BDF8', 'xmas_ornament_pine', 'xmas_spinning_music_box', 'snowflake_wand', 'xmas_bethlehem_star', 'star_constellation', 'mini_stars', 'frost_l'],
        ['xmas_corner_047_winter_street_frost', '🏮 四角冰雪47·雪夜暖灯+雪花对称+围巾雪人+松果+冰凌弧', '#7DD3FC', '#FBBF24', 'xmas_victorian_snow_streetlamp', 'snowflake_wand', 'xmas_snowman_scarf', 'xmas_pinecone_frost', 'icicle_scallop', 'none', 'frost_l'],
        ['xmas_corner_048_knit_mittens_cabin', '🧤 四角冰雪48·红雪花手套+红丝绒帽+覆雪松果+壁炉雪袜+暖灯', '#DC2626', '#7DD3FC', 'xmas_mitten_knit', 'santa_feather', 'xmas_pinecone_frost', 'xmas_stocking_plush', 'gold_bulb_arc', 'none', 'frost_l'],
        ['xmas_corner_049_snowy_lamb_angel', '🕊️ 四角冰雪49·温柔小羊+雪花+和平白鸽+伯利恒星+冰晶垂边', '#E0F2FE', '#FDE047', 'gentle_lamb_halo', 'snowflake_wand', 'xmas_peace_dove_holly', 'xmas_bethlehem_star', 'icicle_scallop', 'mini_stars', 'frost_l'],
        ['xmas_corner_050_pure_frost_corners', '✨ 四角冰雪50·四角极简钻光雪花+冰晶L角边 (纯净护脸不挡字)', '#7DD3FC', '#FFFFFF', 'snowflake_wand', 'snowflake_wand', 'snowflake_wand', 'snowflake_wand', 'none', 'none', 'frost_l'],

        // ── 系列 6 (051-060): 🎀 复古红金丝绒 & 老钱奢华风 ──
        ['xmas_corner_051_velvet_bow_palace', '🎀 四角丝绒51·酒红丝绒大结+鎏金剪影+复古黄铜铃+红金礼盒', '#9F1239', '#D4AF37', 'xmas_oversized_cascading_bow', 'xmas_gold_hanging_silhouettes', 'xmas_leather_brass_bells', 'xmas_gift_red_gold', 'gold_bulb_arc', 'gold_beads', 'velvet_l'],
        ['xmas_corner_052_heirloom_ornaments', '🔴 四角丝绒52·琉璃红金彩球+双铃松枝+三博士金盒+红金礼盒', '#DC2626', '#EAB308', 'xmas_ornament_red', 'jingle_bell', 'xmas_na_magi_gold_chest', 'xmas_gift_red_gold', 'star_constellation', 'none', 'gold_filigree_l'],
        ['xmas_corner_053_royal_nutcracker_arch', '💂 四角丝绒53·红丝绒帽+皇室长飘带结+双胡桃夹子+金弧灯', '#881337', '#FACC15', 'santa_feather', 'xmas_oversized_cascading_bow', 'xmas_nutcracker_soldier', 'xmas_nutcracker_soldier', 'gold_bulb_arc', 'gold_beads', 'velvet_l'],
        ['xmas_corner_054_brass_bells_wreath', '🔔 四角丝绒54·三联黄铜马铃+松枝冬青门环+双红金礼盒+松枝弧', '#B45309', '#15803D', 'xmas_leather_brass_bells', 'xmas_wreath_gold', 'xmas_gift_red_gold', 'xmas_gift_red_gold', 'pine_holly_swag', 'tiny_holly', 'gold_filigree_l'],
        ['xmas_corner_055_vintage_carousel_gala', '🎠 四角丝绒55·双旋转挂饰+鎏金剪影+丝绒大结+绿等轴盒', '#D97706', '#9F1239', 'xmas_carousel_ornament', 'xmas_gold_hanging_silhouettes', 'xmas_velvet_bow', 'xmas_isometric_gift_box', 'gold_bulb_arc', 'none', 'gold_filigree_l'],
        ['xmas_corner_056_poinsettia_velvet', '🌺 四角丝绒56·红一品红+红丝绒长飘带+红金彩球+双绿礼盒', '#DC2626', '#FACC15', 'xmas_poinsettia', 'xmas_oversized_cascading_bow', 'xmas_ornament_red', 'xmas_isometric_gift_box', 'pine_holly_swag', 'none', 'velvet_l'],
        ['xmas_corner_057_emerald_gold_salon', '🟢 四角丝绒57·祖母绿彩球+金铃+松绿红结礼盒对称+金角花框', '#059669', '#D4AF37', 'xmas_ornament_pine', 'jingle_bell', 'xmas_isometric_gift_box', 'xmas_isometric_gift_box', 'none', 'gold_beads', 'gold_filigree_l'],
        ['xmas_corner_058_wax_letter_oldmoney', '💌 四角丝绒58·火漆金十字信+皮带马铃+翻开圣经+红金礼盒', '#991B1B', '#EAB308', 'xmas_na_heaven_wax_letter', 'xmas_leather_brass_bells', 'xmas_holly_open_bible', 'xmas_gift_red_gold', 'none', 'none', 'gold_filigree_l'],
        ['xmas_corner_059_crimson_plush_set', '🧦 四角丝绒59·红丝绒大结+壁炉毛绒袜+冬青门环+金光彩灯', '#B91C1C', '#FBBF24', 'xmas_velvet_bow', 'xmas_stocking_plush', 'xmas_wreath_gold', 'xmas_fairy_lights', 'gold_bulb_arc', 'none', 'velvet_l'],
        ['xmas_corner_060_baroque_gold_corners', '✨ 四角丝绒60·四角双金铃+伯利恒星对称+烫金巴洛克L角框', '#D4AF37', '#FFF6D6', 'jingle_bell', 'jingle_bell', 'xmas_bethlehem_star', 'xmas_bethlehem_star', 'star_constellation', 'gold_beads', 'gold_filigree_l'],

        // ── 系列 7 (061-070): 🛻 美式复古红皮卡 & 极地圣诞小镇 ──
        ['xmas_corner_061_red_truck_express', '🛻 四角小镇61·美式红皮卡圣诞树+漫画圣诞帽+极地火车+绿盒', '#DC2626', '#15803D', 'xmas_red_truck_pine_tree', 'xmas_comic_santa_hat', 'xmas_na_polar_express_train', 'xmas_isometric_gift_box', 'curly_lights', 'none', 'comic_ink'],
        ['xmas_corner_062_polar_train_street', '🚂 四角小镇62·极地小火车+花环铸铁街灯+金饰雪橇+红礼盒', '#B91C1C', '#FBBF24', 'xmas_na_polar_express_train', 'xmas_victorian_snow_streetlamp', 'xmas_sleigh_gold', 'xmas_gift_red_gold', 'gold_bulb_arc', 'none', 'none'],
        ['xmas_corner_063_truck_moose_cozy', '🫎 四角小镇63·复古红皮卡+加拿大驼鹿+冬青花环+针织手套', '#DC2626', '#16A34A', 'xmas_red_truck_pine_tree', 'xmas_canadian_scarf_moose', 'xmas_wreath_gold', 'xmas_mitten_knit', 'pine_holly_swag', 'none', 'pine_l'],
        ['xmas_corner_064_sleigh_santa_midnight', '🛷 四角小镇64·红木金饰雪橇+鎏金剪影+漫画圣诞帽+双绿盒+彩灯', '#DC2626', '#EAB308', 'xmas_sleigh_gold', 'xmas_gold_hanging_silhouettes', 'xmas_comic_santa_hat', 'xmas_isometric_gift_box', 'curly_lights', 'mini_stars', 'none'],
        ['xmas_corner_065_mainstreet_bulbs', '🏮 四角小镇65·暖光铸铁街灯+松枝圣诞树+红皮卡+牛奶曲奇 (弧灯)', '#FBBF24', '#DC2626', 'xmas_victorian_snow_streetlamp', 'christmas_tree', 'xmas_red_truck_pine_tree', 'xmas_milk_cookies_plate', 'gold_bulb_arc', 'none', 'none'],
        ['xmas_corner_066_postoffice_northpole', '📮 四角小镇66·极地邮票+火漆来信+红卡车+牛皮纸礼物吊签', '#DC2626', '#B45309', 'canva_xmas_badge_north_pole_stamp', 'xmas_na_heaven_wax_letter', 'xmas_red_truck_pine_tree', 'canva_xmas_badge_kraft_tag', 'candy_bulb_arc', 'none', 'candy_stripe'],
        ['xmas_corner_067_cozy_scarf_gloves', '🧣 四角小镇67·红纹冬日围巾+针织手套+大金铃+极地火车 (无底饰)', '#DC2626', '#16A34A', 'canva_xmas_3d_scarf', 'xmas_mitten_knit', 'jingle_bell', 'xmas_na_polar_express_train', 'none', 'tiny_holly', 'pine_l'],
        ['xmas_corner_068_ice_skate_rink', '⛸️ 四角小镇68·花样冰鞋+铸铁暖光街灯+围巾雪人+钻光雪花', '#38BDF8', '#FBBF24', 'canva_xmas_3d_ice_skate', 'xmas_victorian_snow_streetlamp', 'xmas_snowman_scarf', 'snowflake_wand', 'icicle_scallop', 'none', 'frost_l'],
        ['xmas_corner_069_market_carousel_fun', '🎡 四角小镇69·旋转木马+玩具小鼓+极地小火车+对称圣诞盒', '#EC4899', '#DC2626', 'canva_xmas_3d_carousel', 'canva_xmas_3d_drum', 'xmas_na_polar_express_train', 'xmas_isometric_gift_box', 'curly_lights', 'none', 'comic_ink'],
        ['xmas_corner_070_truck_pup_home', '🐶 四角小镇70·鹿角小金毛+红皮卡圣诞树+毛绒袜+绿礼盒+暖灯', '#F59E0B', '#DC2626', 'xmas_na_golden_retriever_pup', 'xmas_red_truck_pine_tree', 'xmas_stocking_plush', 'xmas_isometric_gift_box', 'gold_bulb_arc', 'none', 'none'],

        // ── 系列 8 (071-080): 🌺 自然花环、一品红、松枝与冬青植物角落 ──
        ['xmas_corner_071_poinsettia_lush', '🌺 四角花环71·一品红花簇+冬青红果+双松绿等轴盒+松枝冬青弧', '#DC2626', '#15803D', 'xmas_poinsettia', 'holly_berry', 'xmas_isometric_gift_box', 'xmas_isometric_gift_box', 'pine_holly_swag', 'tiny_holly', 'pine_l'],
        ['xmas_corner_072_pinecone_mistletoe', '🌰 四角花环72·覆雪冬青松果+冬青花环+一品红+丝绒红结', '#78350F', '#16A34A', 'xmas_pinecone_frost', 'xmas_wreath_gold', 'xmas_poinsettia', 'xmas_velvet_bow', 'pine_holly_swag', 'none', 'pine_l'],
        ['xmas_corner_073_canva_mistletoe_set', '🌿 四角花环73·手绘槲寄生+奢侈冬青花环+一品红+松果冬青', '#15803D', '#DC2626', 'canva_xmas_el_mistletoe', 'canva_xmas_el_wreath_luxury', 'canva_xmas_el_poinsettia', 'canva_xmas_el_pinecone_holly', 'pine_holly_swag', 'tiny_holly', 'pine_l'],
        ['xmas_corner_074_robin_botanical', '🐦 四角花环74·知更鸟立松枝+一品红+白鸽+冬青红果+绿藤边', '#EA580C', '#15803D', 'xmas_robin_winter', 'xmas_poinsettia', 'xmas_peace_dove_holly', 'holly_berry', 'none', 'tiny_holly', 'pine_l'],
        ['xmas_corner_075_spruce_gold_garden', '🌲 四角花环75·苍翠雪松+金色挂坠+一品红+祖母绿球+星辉弧', '#15803D', '#EAB308', 'canva_xmas_3d_pine', 'canva_xmas_el_finial_gold', 'xmas_poinsettia', 'xmas_ornament_pine', 'star_constellation', 'none', 'pine_l'],
        ['xmas_corner_076_holly_twins_clean', '🍒 四角花环76·四角对称冬青红果+覆雪松果+松枝L角 (纯净留白)', '#16A34A', '#DC2626', 'holly_berry', 'holly_berry', 'xmas_pinecone_frost', 'xmas_pinecone_frost', 'none', 'none', 'pine_l'],
        ['xmas_corner_077_wreath_candles_calm', '🕯️ 四角花环77·冬青花环+将临期暖烛+白鸽+松果 (森林晚祷框)', '#15803D', '#F59E0B', 'xmas_wreath_gold', 'xmas_advent_candle', 'xmas_peace_dove_holly', 'xmas_pinecone_frost', 'pine_holly_swag', 'none', 'pine_l'],
        ['xmas_corner_078_scarlet_garden_party', '🌹 四角花环78·对称红一品红+红丝绒长飘带+红金彩球+双金铃', '#DC2626', '#FACC15', 'xmas_poinsettia', 'xmas_poinsettia', 'xmas_oversized_cascading_bow', 'jingle_bell', 'gold_bulb_arc', 'none', 'velvet_l'],
        ['xmas_corner_079_pine_tree_duo', '🎄 四角花环79·双金星圣诞树+冬青门环+覆雪松果+底部串灯', '#16A34A', '#FACC15', 'christmas_tree', 'christmas_tree', 'xmas_wreath_gold', 'xmas_pinecone_frost', 'curly_lights', 'none', 'pine_l'],
        ['xmas_corner_080_bible_botanical', '📖 四角花环80·冬青红果+槲寄生+翻开金光圣经+和平白鸽', '#15803D', '#FACC15', 'holly_berry', 'canva_xmas_el_mistletoe', 'xmas_holly_open_bible', 'xmas_peace_dove_holly', 'none', 'tiny_holly', 'pine_l'],

        // ── 系列 9 (081-090): 🖍️ 3D 立体微软 Fluent 萌系与 Canva SVG 圣诞玩具盒 ──
        ['xmas_corner_081_3d_santa_mrsclaus', '🎅 四角3D·81·3D圣诞老人+3D老奶奶+3D丝带礼盒对称+彩灯', '#DC2626', '#E11D48', 'canva_xmas_3d_santa', 'canva_xmas_3d_mrs_claus', 'canva_xmas_3d_gift', 'canva_xmas_3d_gift', 'curly_lights', 'none', 'comic_ink'],
        ['xmas_corner_082_3d_polar_friends', '🐧 四角3D·82·3D冬日企鹅+3D雪白北极熊+3D圣诞树+3D雪花', '#38BDF8', '#E0F2FE', 'canva_xmas_3d_penguin', 'canva_xmas_3d_polar_bear', 'canva_xmas_3d_tree', 'canva_xmas_3d_snowflake', 'icicle_scallop', 'none', 'frost_l'],
        ['xmas_corner_083_3d_forest_fox_owl', '🦊 四角3D·83·3D暖冬小狐狸+3D雪夜猫头鹰+3D雪松+3D毛绒熊', '#EA580C', '#92400E', 'canva_xmas_3d_fox', 'canva_xmas_3d_owl', 'canva_xmas_3d_pine', 'canva_xmas_3d_teddy', 'pine_holly_swag', 'none', 'pine_l'],
        ['xmas_corner_084_3d_toys_carousel', '🎠 四角3D·84·3D旋转木马+3D泰迪熊+3D玩具小鼓+3D红礼盒', '#EC4899', '#DC2626', 'canva_xmas_3d_carousel', 'canva_xmas_3d_teddy', 'canva_xmas_3d_drum', 'canva_xmas_3d_gift', 'candy_bulb_arc', 'none', 'none'],
        ['xmas_corner_085_3d_party_sparkles', '✨ 四角3D·85·3D璀璨金星芒+3D礼花+3D香槟碰杯+3D金铃', '#FDE047', '#FACC15', 'canva_xmas_3d_sparkles', 'canva_xmas_3d_fireworks', 'canva_xmas_3d_champagne', 'canva_xmas_3d_bell', 'star_constellation', 'mini_stars', 'gold_filigree_l'],
        ['xmas_corner_086_3d_sweet_cafe', '🧁 四角3D·86·3D热可可杯+3D奶油纸杯糕+3D饼干+3D棒棒糖', '#F472B6', '#991B1B', 'canva_xmas_3d_cocoa', 'canva_xmas_3d_cupcake', 'canva_xmas_3d_cookie', 'canva_xmas_3d_lollipop', 'candy_bulb_arc', 'none', 'candy_stripe'],
        ['xmas_corner_087_3d_faith_book_dove', '📖 四角3D·87·3D尖顶教堂+3D金环天使+3D圣经+3D和平白鸽', '#F59E0B', '#E2E8F0', 'canva_xmas_3d_church', 'canva_xmas_3d_angel', 'canva_xmas_3d_open_book', 'canva_xmas_3d_dove', 'star_constellation', 'gold_beads', 'gold_filigree_l'],
        ['xmas_corner_088_3d_love_letters', '💌 四角3D·88·3D红心封口信+3D星光爱心+3D比心手+3D丝绒结', '#E11D48', '#EC4899', 'canva_xmas_3d_love_letter', 'canva_xmas_3d_sparkle_heart', 'canva_xmas_3d_heart_hands', 'canva_xmas_3d_ribbon', 'none', 'none', 'velvet_l'],
        ['xmas_corner_089_3d_winter_sports', '🛷 四角3D·89·3D红木雪橇+3D花样冰鞋+3D礼帽雪人+3D水晶球', '#B91C1C', '#38BDF8', 'canva_xmas_3d_sled', 'canva_xmas_3d_ice_skate', 'canva_xmas_3d_snowman_snow', 'canva_xmas_3d_snowglobe', 'icicle_scallop', 'none', 'frost_l'],
        ['xmas_corner_090_3d_el_illustrator', '🎨 四角3D·90·Canva姜饼人+红火漆印+翠绿彩球+绯红彩球+彩灯', '#DC2626', '#059669', 'canva_xmas_el_gingerbread_man', 'canva_xmas_badge_wax_seal', 'canva_xmas_el_bauble_emerald', 'canva_xmas_el_bauble_ruby', 'curly_lights', 'none', 'comic_ink'],

        // ── 系列 10 (091-100): ✨ 极简轻奢小角落缀点 (最适合大字幕/口播/卡片留白) ──
        ['xmas_corner_091_mini_hat_box_diag', '🎅 四角极简91·对角小圣诞帽+小绿礼盒 (零遮挡最适合多字)', '#DC2626', '#16A34A', 'xmas_comic_santa_hat', 'none', 'none', 'xmas_isometric_gift_box', 'none', 'none', 'none'],
        ['xmas_corner_092_mini_bell_holly_diag', '🔔 四角极简92·对角小金铃+冬青红果 (清爽优雅)', '#F59E0B', '#DC2626', 'none', 'jingle_bell', 'holly_berry', 'none', 'none', 'none', 'gold_filigree_l'],
        ['xmas_corner_093_mini_stars_only', '⭐ 四角极简93·四角纤巧伯利恒星+顶部微星连线', '#FDE047', '#FACC15', 'xmas_bethlehem_star', 'xmas_bethlehem_star', 'xmas_bethlehem_star', 'xmas_bethlehem_star', 'none', 'mini_stars', 'none'],
        ['xmas_corner_094_mini_ribbon_wax_seals', '🎀 四角极简94·丝绒结+火漆印小标+双角细金边', '#9F1239', '#D4AF37', 'canva_xmas_badge_velvet_bow', 'canva_xmas_badge_wax_seal', 'none', 'none', 'none', 'none', 'gold_filigree_l'],
        ['xmas_corner_095_mini_candy_canes_top', '🍬 四角极简95·左上左下红白拐杖糖+顶部糖果细角标', '#EF4444', '#FFFFFF', 'candy_cane', 'none', 'none', 'candy_cane', 'none', 'none', 'candy_stripe'],
        ['xmas_corner_096_mini_hanging_gold_only', '🌟 四角极简96·仅右上鎏金剪影挂饰+微光星点L角', '#EAB308', '#FDE047', 'none', 'xmas_gold_hanging_silhouettes', 'none', 'none', 'none', 'gold_beads', 'gold_filigree_l'],
        ['xmas_corner_097_mini_fairy_cord_clean', '💡 四角极简97·底部漫画彩灯串+四角空白极简留白框', '#FBBF24', '#DC2626', 'none', 'none', 'none', 'none', 'curly_lights', 'none', 'comic_ink'],
        ['xmas_corner_098_mini_gold_bulbs_pure', '🟡 四角极简98·底部暖金串灯弧+右上小金铃+大面积留白', '#FACC15', '#FDE047', 'none', 'jingle_bell', 'none', 'none', 'gold_bulb_arc', 'none', 'none'],
        ['xmas_corner_099_mini_dove_candle_pray', '🕊️ 四角极简99·白鸽与平安烛对角+超细圣金角标 (祷告卡绝配)', '#FACC15', '#22C55E', 'xmas_peace_dove_holly', 'none', 'none', 'xmas_advent_candle', 'none', 'none', 'gold_filigree_l'],
        ['xmas_corner_100_mini_holly_twins_clean', '🍒 四角极简100·四季冬青迷你对角+暖灯底弧 (万能混搭收官款)', '#15803D', '#DC2626', 'holly_berry', 'none', 'none', 'holly_berry', 'gold_bulb_arc', 'none', 'pine_l'],
    ];

    const XMAS_CORNER_PACK_STYLES = {};
    const XMAS_CORNER_PACK_MAP = {};

    for (const row of RAW_CORNER_SPECS) {
        const [id, name, color1, color2, tl, tr, bl, br, bcStyle, tcStyle, cornerTrim] = row;
        const spec = { id, name, color1, color2, tl, tr, bl, br, bcStyle, tcStyle, cornerTrim };
        XMAS_CORNER_PACK_MAP[id] = spec;
        XMAS_CORNER_PACK_STYLES[id] = {
            name,
            category: 'xmas',
            decor_kind: 'static_border',
            color1,
            color2,
            glow_stars: false,
            snowflakes: false,
            floating_particles: false,
            corner_ornaments: true,
            edge_garland: bcStyle !== 'none' || tcStyle !== 'none',
            layout: 'edges_only',
            center_clear: 82,
        };
    }

    function _drawStar(ctx, cx, cy, r, points, fill, stroke, lw = 1.4) {
        ctx.save();
        ctx.beginPath();
        for (let i = 0; i < points * 2; i++) {
            const rad = (i % 2 === 0) ? r : r * 0.42;
            const ang = (i * Math.PI) / points - Math.PI / 2;
            const px = cx + Math.cos(ang) * rad;
            const py = cy + Math.sin(ang) * rad;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
        }
        ctx.closePath();
        if (fill) { ctx.fillStyle = fill; ctx.fill(); }
        if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
        ctx.restore();
    }

    function _drawCornerBracket(ctx, trimKind, x, y, w, h, s, color1, color2) {
        if (!trimKind || trimKind === 'none') return;
        const m = 22 * s;
        const len = Math.min(w, h) * 0.14;
        const corners = [
            { cx: x + m, cy: y + m, sx: 1, sy: 1 },
            { cx: x + w - m, cy: y + m, sx: -1, sy: 1 },
            { cx: x + m, cy: y + h - m, sx: 1, sy: -1 },
            { cx: x + w - m, cy: y + h - m, sx: -1, sy: -1 },
        ];
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (const c of corners) {
            ctx.beginPath();
            ctx.moveTo(c.cx + c.sx * len, c.cy);
            ctx.lineTo(c.cx, c.cy);
            ctx.lineTo(c.cx, c.cy + c.sy * len);
            if (trimKind === 'candy_stripe') {
                ctx.strokeStyle = '#FFFFFF';
                ctx.lineWidth = 6 * s;
                ctx.stroke();
                ctx.strokeStyle = '#DC2626';
                ctx.setLineDash([8 * s, 8 * s]);
                ctx.lineWidth = 6 * s;
                ctx.stroke();
                ctx.setLineDash([]);
            } else if (trimKind === 'gold_filigree_l' || trimKind === 'velvet_l') {
                ctx.strokeStyle = trimKind === 'velvet_l' ? color1 : '#FACC15';
                ctx.lineWidth = 3.2 * s;
                ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(c.cx + c.sx * (len * 0.72), c.cy + c.sy * 8 * s);
                ctx.lineTo(c.cx + c.sx * 8 * s, c.cy + c.sy * 8 * s);
                ctx.lineTo(c.cx + c.sx * 8 * s, c.cy + c.sy * (len * 0.72));
                ctx.strokeStyle = trimKind === 'velvet_l' ? '#FDE047' : 'rgba(255,248,220,0.75)';
                ctx.lineWidth = 1.4 * s;
                ctx.stroke();
            } else if (trimKind === 'frost_l') {
                ctx.strokeStyle = 'rgba(186,230,253,0.9)';
                ctx.lineWidth = 3.2 * s;
                ctx.stroke();
                _drawStar(ctx, c.cx + c.sx * 4 * s, c.cy + c.sy * 4 * s, 6 * s, 6, '#FFFFFF', '#7DD3FC', 0.8 * s);
            } else if (trimKind === 'pine_l') {
                ctx.strokeStyle = '#15803D';
                ctx.lineWidth = 4.2 * s;
                ctx.stroke();
                ctx.fillStyle = '#DC2626';
                ctx.beginPath(); ctx.arc(c.cx + c.sx * 6 * s, c.cy + c.sy * 6 * s, 4.5 * s, 0, Math.PI * 2); ctx.fill();
            } else {
                // comic_ink
                ctx.strokeStyle = color2 || '#FACC15';
                ctx.lineWidth = 3.2 * s;
                ctx.stroke();
            }
        }
        ctx.restore();
    }

    function _drawTopCenterAccent(ctx, tcStyle, bx, by, bw, s, color1, color2) {
        if (!tcStyle || tcStyle === 'none') return;
        const cx = bx + bw * 0.5;
        const y0 = by + 30 * s;
        ctx.save();
        if (tcStyle === 'mini_stars') {
            for (const dx of [-96, -48, 0, 48, 96]) {
                const rad = dx === 0 ? 13 * s : (Math.abs(dx) === 48 ? 9 * s : 7 * s);
                _drawStar(ctx, cx + dx * s, y0 + (dx === 0 ? 8 * s : 0), rad, 4, '#FEF08A', '#D97706', 1.2 * s);
            }
        } else if (tcStyle === 'gold_beads') {
            ctx.strokeStyle = 'rgba(250,204,21,0.55)';
            ctx.lineWidth = 1.8 * s;
            ctx.beginPath();
            ctx.moveTo(cx - 120 * s, y0 - 8 * s);
            ctx.quadraticCurveTo(cx, y0 + 22 * s, cx + 120 * s, y0 - 8 * s);
            ctx.stroke();
            for (let i = -3; i <= 3; i++) {
                const u = i / 3;
                const px = cx + u * 110 * s;
                const py = y0 - 6 * s + (1 - u * u) * 14 * s;
                ctx.fillStyle = i % 2 === 0 ? '#FACC15' : '#FFFBEB';
                ctx.beginPath(); ctx.arc(px, py, (i === 0 ? 5.5 : 3.8) * s, 0, Math.PI * 2); ctx.fill();
            }
        } else if (tcStyle === 'tiny_holly') {
            for (const side of [-1, 1]) {
                ctx.fillStyle = '#15803D';
                ctx.beginPath();
                ctx.ellipse(cx + side * 14 * s, y0 + 2 * s, 14 * s, 6 * s, side * 0.35, 0, Math.PI * 2);
                ctx.fill();
            }
            for (const [bxOff, byOff] of [[-4, 4], [4, 4], [0, -2]]) {
                ctx.fillStyle = '#DC2626';
                ctx.beginPath(); ctx.arc(cx + bxOff * s, y0 + byOff * s, 4 * s, 0, Math.PI * 2); ctx.fill();
            }
        }
        ctx.restore();
    }

    function _drawBottomGarland(ctx, bcStyle, bx, by, bw, bh, s, t, drawIconFn, color1, color2) {
        if (!bcStyle || bcStyle === 'none') return;
        const cx = bx + bw * 0.5;
        const cy = by + bh - 118 * s;

        if (bcStyle === 'curly_lights' && typeof drawIconFn === 'function') {
            drawIconFn(ctx, 'xmas_curly_fairy_lights', cx, cy, 490 * s, { time: t, shadow: false });
            return;
        }

        ctx.save();
        const span = Math.min(bw * 0.52, 520 * s);
        const x0 = cx - span * 0.5;
        const x1 = cx + span * 0.5;

        if (bcStyle === 'gold_bulb_arc' || bcStyle === 'candy_bulb_arc') {
            ctx.strokeStyle = bcStyle === 'gold_bulb_arc' ? '#92400E' : '#1E293B';
            ctx.lineWidth = 3.2 * s;
            ctx.beginPath();
            ctx.moveTo(x0, cy - 10 * s);
            ctx.quadraticCurveTo(cx, cy + 28 * s, x1, cy - 10 * s);
            ctx.stroke();
            const palette = bcStyle === 'gold_bulb_arc'
                ? ['#FDE047', '#FACC15', '#FFFBEB', '#F59E0B']
                : ['#EF4444', '#FFFFFF', '#22C55E', '#FACC15'];
            const count = 9;
            for (let i = 0; i < count; i++) {
                const u = i / (count - 1);
                const px = x0 + span * u;
                const py = cy - 10 * s + 4 * u * (1 - u) * 19 * s;
                const col = palette[i % palette.length];
                ctx.fillStyle = col;
                ctx.strokeStyle = '#0F172A';
                ctx.lineWidth = 1.6 * s;
                ctx.beginPath();
                ctx.ellipse(px, py + 9 * s, 6.5 * s, 9.5 * s, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
            }
        } else if (bcStyle === 'pine_holly_swag') {
            ctx.strokeStyle = '#064E3B';
            ctx.lineWidth = 7 * s;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(x0, cy - 8 * s);
            ctx.quadraticCurveTo(cx, cy + 26 * s, x1, cy - 8 * s);
            ctx.stroke();
            for (let i = 0; i <= 14; i++) {
                const u = i / 14;
                const px = x0 + span * u;
                const py = cy - 8 * s + 4 * u * (1 - u) * 17 * s;
                ctx.strokeStyle = i % 2 === 0 ? '#15803D' : '#22C55E';
                ctx.lineWidth = 2.4 * s;
                ctx.beginPath();
                ctx.moveTo(px, py);
                ctx.lineTo(px - 6 * s, py + 11 * s);
                ctx.moveTo(px, py);
                ctx.lineTo(px + 6 * s, py + 11 * s);
                ctx.stroke();
            }
            for (const f of [0.22, 0.5, 0.78]) {
                const px = x0 + span * f;
                const py = cy - 8 * s + 4 * f * (1 - f) * 17 * s;
                ctx.fillStyle = '#DC2626';
                ctx.beginPath(); ctx.arc(px - 4 * s, py + 4 * s, 4.5 * s, 0, Math.PI * 2); ctx.fill();
                ctx.beginPath(); ctx.arc(px + 4 * s, py + 4 * s, 4.5 * s, 0, Math.PI * 2); ctx.fill();
            }
        } else if (bcStyle === 'star_constellation') {
            const offsets = [-0.45, -0.22, 0, 0.22, 0.45];
            for (let i = 0; i < offsets.length; i++) {
                const px = cx + offsets[i] * span;
                const py = cy + (1 - Math.abs(offsets[i]) * 1.4) * 14 * s;
                const rad = i === 2 ? 16 * s : (i === 1 || i === 3 ? 12 * s : 9 * s);
                _drawStar(ctx, px, py, rad, i % 2 === 0 ? 4 : 5, '#FEF08A', '#B45309', 1.4 * s);
            }
        } else if (bcStyle === 'icicle_scallop') {
            const peaks = 10;
            const step = span / peaks;
            ctx.fillStyle = 'rgba(224,242,254,0.82)';
            ctx.strokeStyle = '#38BDF8';
            ctx.lineWidth = 1.6 * s;
            ctx.beginPath();
            ctx.moveTo(x0, cy);
            for (let i = 0; i < peaks; i++) {
                const sx = x0 + i * step;
                const drop = (i % 2 === 0 ? 22 : 13) * s;
                ctx.lineTo(sx + step * 0.5, cy + drop);
                ctx.lineTo(sx + step, cy);
            }
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        }
        ctx.restore();
    }

    function _drawSlotIcon(ctx, drawIconFn, iconId, px, py, size, { flipX = false, t = 0 } = {}) {
        if (!iconId || iconId === 'none' || typeof drawIconFn !== 'function') return;
        ctx.save();
        ctx.translate(px, py);
        if (flipX) ctx.scale(-1, 1);
        drawIconFn(ctx, iconId, 0, 0, size, { time: t, shadow: false });
        ctx.restore();
    }

    function drawXmasCornerPackStyle(ctx, styleId, opts = {}) {
        const spec = XMAS_CORNER_PACK_MAP[styleId];
        if (!spec || !ctx) return false;
        const {
            x = 0,
            y = 0,
            w = 1080,
            h = 1920,
            t = 0,
            sizeMul = Math.min(w, h) / 1080,
            showEdgeGarland = true,
            showCornerOrnaments = true,
        } = opts;

        const margin = Math.max(16, Math.round(28 * sizeMul));
        const bx = opts.bx !== undefined ? opts.bx : (x + margin);
        const by = opts.by !== undefined ? opts.by : (y + margin);
        const bw = opts.bw !== undefined ? opts.bw : Math.max(40, w - margin * 2);
        const bh = opts.bh !== undefined ? opts.bh : Math.max(40, h - margin * 2);

        const drawIconFn = opts.drawIconFn
            || (typeof window !== 'undefined' && typeof window.drawHolidayStickerIcon === 'function' ? window.drawHolidayStickerIcon : null);

        _drawCornerBracket(ctx, spec.cornerTrim, x, y, w, h, sizeMul, spec.color1, spec.color2);

        if (showCornerOrnaments && typeof drawIconFn === 'function') {
            const tlSize = spec.tl === 'xmas_gold_hanging_silhouettes' ? 225 * sizeMul : 178 * sizeMul;
            const trSize = spec.tr === 'xmas_gold_hanging_silhouettes' ? 235 * sizeMul : 182 * sizeMul;
            const bSize = 186 * sizeMul;

            _drawSlotIcon(ctx, drawIconFn, spec.tl, bx + 84 * sizeMul, by + 132 * sizeMul, tlSize, { t });
            _drawSlotIcon(ctx, drawIconFn, spec.tr, bx + bw - 102 * sizeMul, by + 96 * sizeMul, trSize, { flipX: spec.tr === spec.tl, t });
            _drawSlotIcon(ctx, drawIconFn, spec.bl, bx + 88 * sizeMul, by + bh - 114 * sizeMul, bSize, { t });
            _drawSlotIcon(ctx, drawIconFn, spec.br, bx + bw - 88 * sizeMul, by + bh - 114 * sizeMul, bSize, { flipX: spec.br === spec.bl, t });
        }

        if (showEdgeGarland) {
            _drawTopCenterAccent(ctx, spec.tcStyle, bx, by, bw, sizeMul, spec.color1, spec.color2);
            _drawBottomGarland(ctx, spec.bcStyle, bx, by, bw, bh, sizeMul, t, drawIconFn, spec.color1, spec.color2);
        }
        return true;
    }

    const api = {
        XMAS_CORNER_PACK_STYLES,
        XMAS_CORNER_PACK_MAP,
        RAW_CORNER_SPECS,
        drawXmasCornerPackStyle,
    };

    if (typeof window !== 'undefined') {
        window.XMAS_CORNER_PACK_STYLES = XMAS_CORNER_PACK_STYLES;
        window.drawXmasCornerPackStyle = drawXmasCornerPackStyle;
        window.ReelsXmasCornerPack = api;
    }
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})();
