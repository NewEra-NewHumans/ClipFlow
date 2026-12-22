// 100 Curated After-Effects-Grade Christmas Motion Graphics Openers ("圣诞开场 AE高级效果")
// 10 Procedural AE Compositing Engines × 10 Bespoke Choreographies = 100 Variants
// Shared across live preview, ReelsEffectDrawer, ReelsOverlayPanel, BatchTable, AI Director, WYSIWYG export, and tests.
(function () {
    'use strict';

    // Compact spec rows:
    // [id, name, tag, engine, motionIdx, topTxt, heroTxt, botTxt, fontFam, c1, c2, accent, iconId, audioId, dur, centerMode]
    const RAW_AE_XMAS_SPECS = [
        // ═══════════════════════════════════════════════════════════════════════════════
        // Engine 1 (001-010): ae_vortex — 3D粒子旋涡聚字 / Lux Spire & Optical Rays
        // ═══════════════════════════════════════════════════════════════════════════════
        ['xmas_ae_001_bethlehem_vortex', '✨ AE粒子01·伯利恒金星旋涡降临', '3D金色螺旋星尘汇聚+圣星光束扫描+花体大字', 'ae_vortex', 0, 'THE LIGHT HAS COME', 'Christmas', 'Peace On Earth', 'Cinzel', '#FDE047', '#F59E0B', '#FFFBEB', 'xmas_bethlehem_star', 'sacred_angelic_choir', 3.4, 'fixed'],
        ['xmas_ae_002_ribbon_helix_gala', '🎀 AE粒子02·流金红丝带双螺旋开幕', '红金3D螺旋粒子缠绕升腾+大光圈奶油散景', 'ae_vortex', 1, 'SEASON OF JOY', 'Merry Xmas', 'With Love & Grace', 'Playfair Display', '#FB7185', '#FDE047', '#FFE4E6', 'xmas_oversized_cascading_bow', 'xmas_wonder_glockenspiel', 3.2, 'fixed'],
        ['xmas_ae_003_cathedral_crest_halo', '⛪ AE粒子03·大教堂圣辉徽章聚光', '哥特金光丁达尔射线下旋汇聚+琉璃徽章落位', 'ae_vortex', 2, 'O HOLY NIGHT', 'Sacred', 'Christmas Eve', 'Cormorant Garamond', '#FBBF24', '#38BDF8', '#FEF9C3', 'xmas_church_steeple', 'sacred_prayer_organ', 3.6, 'fixed'],
        ['xmas_ae_004_frost_diamond_orbit', '❄️ AE粒子04·极地冰钻轨道旋涡开场', '青白冰晶轨道环绕加速缩放+钻石星芒瞬闪', 'ae_vortex', 3, 'WINTER WONDER', 'Silent Night', 'Pure & Bright', 'Montserrat', '#7DD3FC', '#E0F2FE', '#FFFFFF', 'snowflake_wand', 'winter_crystal_bells', 3.0, 'fixed'],
        ['xmas_ae_005_candleglow_spiral', '🕯️ AE粒子05·平安夜烛火螺旋暖光', '2700K暖橙散景光斑螺旋上升+圣光蜡烛点亮', 'ae_vortex', 4, 'NIGHT OF PRAYER', 'Amen', 'Glory In Highest', 'Playfair Display', '#FDBA74', '#FEF08A', '#FFF7ED', 'xmas_advent_candle', 'warm_piano_strings_atonement', 3.5, 'fixed'],
        ['xmas_ae_006_velvet_emerald_halos', '🌲 AE粒子06·祖母绿金箔双环旋入', '深森翠绿光环叠鎏金碎箔旋转落定+冬青红果', 'ae_vortex', 5, 'FESTIVE GREETINGS', 'Christmas', 'Evergreen Joy', 'Cinzel', '#34D399', '#FACC15', '#ECFDF5', 'xmas_wreath_gold', 'xmas_festive_sleigh_orchestra', 3.2, 'fixed'],
        ['xmas_ae_007_aurora_northern_swirl', '🌌 AE粒子07·极光翡冷翠极星涡旋', '极光青紫渐变粒子潮汐卷动+天使金号落标', 'ae_vortex', 6, 'NORTHERN LIGHTS', 'Rejoice', 'Under His Wings', 'Cinzel', '#22D3EE', '#C084FC', '#F0FDFA', 'xmas_angel_trumpet', 'cloud_part_heavenly_breeze', 3.6, 'fixed'],
        ['xmas_ae_008_countdown_days_vortex', '📅 AE粒子08·圣诞自动倒计时星尘环', '动态距12/25天数居中放大+金色旋涡脉冲光圈', 'ae_vortex', 7, 'DAYS TO CHRISTMAS', '25', 'Get Ready', 'Anton', '#FDE047', '#EF4444', '#FFFBEB', 'jingle_bell', 'countdown_321_tension', 3.2, 'days_to_date'],
        ['xmas_ae_009_ruby_gift_spire', '🎁 AE粒子09·绯红丝绒礼盒粒子爆发', '红宝石粒子涡旋聚焦中心+金色丝带结冲屏揭幕', 'ae_vortex', 8, 'GIFT FROM HEAVEN', 'Blessed', 'Christmas Morning', 'Playfair Display', '#F43F5E', '#FDE68A', '#FFF1F2', 'xmas_gift_red_gold', 'holiday_gift_sparkle', 3.1, 'fixed'],
        ['xmas_ae_010_dove_star_constellation', '🕊️ AE粒子10·白鸽星宿连线圣光开屏', '金色星座点阵螺旋连线聚成和平白鸽+圣光绽放', 'ae_vortex', 9, 'PEACE BE WITH YOU', 'Holy', 'December Blessing', 'Cormorant Garamond', '#F8FAFC', '#FACC15', '#BAE6FD', 'xmas_peace_dove_holly', 'sacred_worship_strings_swell', 3.5, 'fixed'],

        // ═══════════════════════════════════════════════════════════════════════════════
        // Engine 2 (011-020): ae_kinetic_grid — AE动力学分屏排版 / Stagger Matte & Echo Type
        // ═══════════════════════════════════════════════════════════════════════════════
        ['xmas_ae_011_kinetic_merry_stagger', '📐 AE排版11·动力学错层滑入 Merry Xmas', '三栏黑色/鎏金蒙版错拍划出+巨幕大字高速急停', 'ae_kinetic_grid', 0, 'DECEMBER SEASON', 'MERRY', 'CHRISTMAS', 'Montserrat', '#FACC15', '#DC2626', '#FFFFFF', 'xmas_comic_santa_hat', 'viral_hook_punch', 2.6, 'fixed'],
        ['xmas_ae_012_kinetic_holy_split', '✝️ AE排版12·圣夜极简横条推拉字效', '上下电影金线拉框+对向错位滑出 Holy Night', 'ae_kinetic_grid', 1, 'SACRED VIGIL', 'HOLY', 'NIGHT', 'Cinzel', '#FDE68A', '#E2E8F0', '#F59E0B', 'xmas_bethlehem_star', 'impact_piano_deep_chord', 2.8, 'fixed'],
        ['xmas_ae_013_kinetic_joy_world', '🌍 AE排版13·普世欢腾多层残影脉冲字', '多重金色残影重影推近+底纹斜切揭晓正片', 'ae_kinetic_grid', 2, 'TIDINGS OF COMFORT', 'JOY', 'To The World', 'Anton', '#FBBF24', '#16A34A', '#FFFBEB', 'christmas_tree', 'impact_news_breaking_hit', 2.5, 'fixed'],
        ['xmas_ae_014_kinetic_321_christmas', '⏱️ AE排版14·紧凑 3·2·1 AE格栅冲击字', '分帧3-2-1读秒叠加斜切矩形色块快节奏切入', 'ae_kinetic_grid', 3, 'WATCH THIS', '3', 'Christmas Grace', 'Anton', '#EF4444', '#FDE047', '#FFFFFF', 'jingle_bell', 'countdown_321_tension', 3.0, 'countdown_sec'],
        ['xmas_ae_015_kinetic_editorial_noel', '📰 AE排版15·Vogue杂志感 NOEL 拉丝排印', '极细银金十字准星线+错层衬线字符滑窗显影', 'ae_kinetic_grid', 4, 'WINTER ISSUE · 2026', 'NOEL', 'Holiday Devotion', 'Playfair Display', '#F8FAFC', '#D4AF37', '#94A3B8', 'xmas_poinsettia', 'prism_glass_shimmer', 2.9, 'fixed'],
        ['xmas_ae_016_kinetic_emmanuel', '🌟 AE排版16·以马内利双色对撞字阵', '左右镜像双柱排版撞击迸发金星+居中大十字', 'ae_kinetic_grid', 5, 'GOD WITH US', 'EMMANUEL', 'Glory Forever', 'Cinzel', '#FEF08A', '#38BDF8', '#FFFFFF', 'xmas_angel_trumpet', 'sacred_glory_celestial_horn', 3.0, 'fixed'],
        ['xmas_ae_017_kinetic_snow_drift_type', '🌨️ AE排版17·暴雪寒风动力学斜体排版', '15°倾斜动能字体+横向风雪拖尾高速扫屏', 'ae_kinetic_grid', 6, 'LET IT SNOW', 'BELIEVE', 'Miracles Happen', 'Montserrat', '#BAE6FD', '#FFFFFF', '#38BDF8', 'snowflake_wand', 'impact_whip_whoosh', 2.6, 'fixed'],
        ['xmas_ae_018_kinetic_date_flip_grid', '🗓️ AE排版18·当日日期 AE 动感格栅定格', '自动读取当日月日+金红分屏百叶窗快切入画', 'ae_kinetic_grid', 7, 'TODAY BLESSING', '1225', 'Daily Prayer', 'Anton', '#FACC15', '#FB7185', '#FFFBEB', 'xmas_advent_candle', 'warm_piano_strings_atonement', 2.8, 'today_date'],
        ['xmas_ae_019_kinetic_candy_pop_grid', '🍬 AE排版19·美式复古糖果色块弹跳字', '红绿白斜纹色块节奏弹出+可爱拐杖糖旋转落位', 'ae_kinetic_grid', 8, 'SWEET HOLIDAY', 'HO HO', 'Candy & Joy', 'Pacifico', '#EF4444', '#22C55E', '#FFFFFF', 'candy_cane', 'holiday_gift_sparkle', 2.7, 'fixed'],
        ['xmas_ae_020_kinetic_hope_peace_flip', '🔄 AE排版20·2026→2027/词组滑窗蜕变字', '格栅掩膜遮罩平滑上翻+金色高光扫字', 'ae_kinetic_grid', 9, 'FROM FEAR TO FAITH', '2026→2027', 'New Season', 'Archivo', '#FDE047', '#FB923C', '#FFFFFF', 'xmas_peace_dove_holly', 'impact_riser_slam', 3.2, 'transition_flip'],

        // ═══════════════════════════════════════════════════════════════════════════════
        // Engine 3 (021-030): ae_anamorphic_flare — 好莱坞变形宽银幕光晕 / Lens Flare Sweep
        // ═══════════════════════════════════════════════════════════════════════════════
        ['xmas_ae_021_flare_gold_cinema', '🌟 AE光晕21·好莱坞暖金变形光学眩光', '水平16:9蓝金光学拉丝眩光扫过+金属斜角文字点亮', 'ae_anamorphic_flare', 0, 'A CHRISTMAS STORY', 'Glory', 'Hope Is Born', 'Cinzel', '#FDE68A', '#38BDF8', '#FFFFFF', 'xmas_bethlehem_star', 'cinema_dark_braam', 3.2, 'fixed'],
        ['xmas_ae_022_flare_cyan_angelic', '😇 AE光晕22·冰蓝圣光七彩菱形鬼影炫耀', '六边形光学镜头光斑串排移+圣洁天使羽翼扫光', 'ae_anamorphic_flare', 1, 'HEAVEN SENT', 'Angelic', 'Peaceful Night', 'Playfair Display', '#67E8F9', '#FDE047', '#E0F2FE', 'xmas_angel_trumpet', 'sacred_angelic_choir', 3.4, 'fixed'],
        ['xmas_ae_023_flare_crimson_premier', '❤️ AE光晕23·红丝绒首映礼激光扫字光束', '深红霓虹变形光柱横扫+香槟金粉斜射散焦', 'ae_anamorphic_flare', 2, 'SPECIAL FEATURE', 'Christmas', 'Season Finale', 'Montserrat', '#FB7185', '#FBBF24', '#FFE4E6', 'xmas_velvet_bow', 'curtain_grand_fanfare', 3.1, 'fixed'],
        ['xmas_ae_024_flare_sunrise_manger', '🌅 AE光晕24·伯利恒清晨第一缕破晓光束', '暖琥珀强光轴自中心绽放过曝白闪过渡出正片', 'ae_anamorphic_flare', 3, 'UNTO US A CHILD', 'Born', 'King Of Kings', 'Cormorant Garamond', '#FBBF24', '#FFFBEB', '#F97316', 'xmas_nativity_manger', 'cloud_dawn_angelic_swoosh', 3.5, 'fixed'],
        ['xmas_ae_025_flare_emerald_starlight', '🎄 AE光晕25·祖母绿宝石折射冷暖光晕', '翡翠光学耀斑配金星高光+柔焦大光圈光斑呼吸', 'ae_anamorphic_flare', 4, 'EVERGREEN GRACE', 'Blessings', 'Joyful Heart', 'Playfair Display', '#10B981', '#FDE047', '#D1FAE5', 'xmas_ornament_pine', 'xmas_wonder_glockenspiel', 3.2, 'fixed'],
        ['xmas_ae_026_flare_rose_gold_vogue', '🥂 AE光晕26·玫瑰香槟金高奢光斑轻扫', '柔粉香槟双光束十字扫光+高质感柔光晕散开', 'ae_anamorphic_flare', 5, 'WINTER ELEGANCE', 'Cherish', 'Warm Memories', 'Cinzel', '#F9A8D4', '#FEF08A', '#FFF1F2', 'xmas_spinning_music_box', 'morning_sheer_harp', 3.3, 'fixed'],
        ['xmas_ae_027_flare_thunder_glory', '⚡ AE光晕27·雷霆荣耀银白电弧闪光破黑', '高对比极白激光闪烁两次后爆开全景正片', 'ae_anamorphic_flare', 6, 'AWAKEN FAITH', 'Miracle', 'Stand In Faith', 'Anton', '#E0F2FE', '#FACC15', '#FFFFFF', 'xmas_bethlehem_star', 'impact_thunder_crack', 2.6, 'fixed'],
        ['xmas_ae_028_flare_fireplace_amber', '🔥 AE光晕28·炉火余烬暖橙微距镜头炫光', '炉火质感橘金暖光斑呼吸起伏+复古圣诞铃音', 'ae_anamorphic_flare', 7, 'COZY CHRISTMAS', 'Warmth', 'Home Sweet Home', 'Pacifico', '#FB923C', '#FEF08A', '#FFEDD5', 'xmas_stocking_plush', 'warm_acoustic_guitar_autumn', 3.4, 'fixed'],
        ['xmas_ae_029_flare_midnight_prayer', '🕯️ AE光晕29·午夜圣殿紫金丁达尔神光', '紫罗兰深邃暗夜配圣金十字炫光垂直降落', 'ae_anamorphic_flare', 8, 'MIDNIGHT MASS', 'Amen', 'Trust In Him', 'Cinzel', '#C084FC', '#FDE047', '#F3E8FF', 'xmas_holly_open_bible', 'sacred_orthodox_sanctuary', 3.6, 'fixed'],
        ['xmas_ae_030_flare_silver_bell_ring', '🔔 AE光晕30·银白铃铛音浪波纹与镜头反光', '每次钟响同步扩散银金光圈与横向透镜拉丝', 'ae_anamorphic_flare', 9, 'HEAR THE BELLS', 'Jingle', 'Festive Cheer', 'Montserrat', '#E2E8F0', '#FACC15', '#FFFFFF', 'xmas_leather_brass_bells', 'impact_sacred_cathedral_bell', 3.1, 'fixed'],

        // ═══════════════════════════════════════════════════════════════════════════════
        // Engine 4 (031-040): ae_prism_shatter — AE多面体棱镜折射碎片 / Faceted Crystal Kaleidoscope
        // ═══════════════════════════════════════════════════════════════════════════════
        ['xmas_ae_031_prism_diamond_burst', '💎 AE棱镜31·圣诞冰钻多面体破碎揭幕', '24片多面体水晶折射面依次旋转飞散透出正片', 'ae_prism_shatter', 0, 'CHRISTMAS CRYSTAL', 'Shine', 'Pure Radiance', 'Cinzel', '#7DD3FC', '#F8FAFC', '#BAE6FD', 'snowflake_wand', 'prism_glass_shimmer', 2.9, 'fixed'],
        ['xmas_ae_032_prism_stained_glass', '⛪ AE棱镜32·教堂玫瑰彩窗玻璃旋转开屏', '红金蓝三色教堂花窗玻璃切块错落缩放透光', 'ae_prism_shatter', 1, 'SACRED STAINED GLASS', 'Grace', 'Hallelujah', 'Cormorant Garamond', '#F59E0B', '#EF4444', '#38BDF8', 'xmas_church_steeple', 'sacred_prayer_organ', 3.3, 'fixed'],
        ['xmas_ae_033_prism_ruby_jewel', '❤️ AE棱镜33·绯红宝石切面万花筒绽放', '宝石红与香槟金多边形花瓣自中心旋转展开', 'ae_prism_shatter', 2, 'PRECIOUS GIFT', 'Loved', 'Heart Of Christmas', 'Playfair Display', '#E11D48', '#FDE047', '#FFE4E6', 'xmas_ornament_red', 'holiday_gift_sparkle', 3.0, 'fixed'],
        ['xmas_ae_034_prism_emerald_facets', '🟢 AE棱镜34·祖母绿水晶几何切片滑开', '森林祖母绿+烫金边框三角晶体逐格收缩退场', 'ae_prism_shatter', 3, 'WINTER EMERALD', 'Believe', 'Evergreen Faith', 'Montserrat', '#059669', '#FACC15', '#ECFDF5', 'xmas_ornament_pine', 'xmas_wonder_glockenspiel', 2.9, 'fixed'],
        ['xmas_ae_035_prism_star_shatter', '⭐ AE棱镜35·伯利恒星芒裂变碎片冲击', '十二道放射星晶碎片由内向外爆裂飞出揭示画面', 'ae_prism_shatter', 4, 'STAR OF WONDER', 'Behold', 'The King', 'Cinzel', '#FDE047', '#FB923C', '#FFFFFF', 'xmas_bethlehem_star', 'impact_riser_slam', 2.7, 'fixed'],
        ['xmas_ae_036_prism_ice_mirror_split', '🧊 AE棱镜36·镜面冰川棱柱错位对切开屏', '斜向冰晶镜像分屏滑动+虹彩高光边缘描边', 'ae_prism_shatter', 5, 'FROZEN BEAUTY', 'Winter', 'December Magic', 'Montserrat', '#38BDF8', '#C084FC', '#FFFFFF', 'xmas_pinecone_frost', 'winter_crystal_bells', 2.8, 'fixed'],
        ['xmas_ae_037_prism_gold_leaf_mosaic', '✨ AE棱镜37·24K流金箔几何马赛克飘散', '高低明暗金箔三角片立体翻转飘落消失', 'ae_prism_shatter', 6, 'GOLDEN BLESSING', 'Abundant', 'Christmas Joy', 'Playfair Display', '#D4AF37', '#FEF08A', '#78350F', 'xmas_gold_hanging_silhouettes', 'curtain_grand_fanfare', 3.2, 'fixed'],
        ['xmas_ae_038_prism_midnight_indigo', '🌌 AE棱镜38·午夜靛蓝圣光钻石聚焦窗', '深邃夜空几何切片聚拢为菱形观景窗再全屏撑开', 'ae_prism_shatter', 7, 'STILL NIGHT', 'Silent', 'Holy Peace', 'Cinzel', '#1E3A8A', '#FDE047', '#93C5FD', 'xmas_peace_dove_holly', 'dark_cinema_pulse', 3.3, 'fixed'],
        ['xmas_ae_039_prism_candy_kaleido', '🍭 AE棱镜39·节日糖果粉彩万花筒旋展', '圣诞红/薄荷绿/雪白三角波普色块欢快旋转开合', 'ae_prism_shatter', 8, 'MERRY & BRIGHT', 'Joyful', 'Party Time', 'Pacifico', '#F43F5E', '#34D399', '#FFFFFF', 'candy_cane', 'xmas_festive_sleigh_orchestra', 2.6, 'fixed'],
        ['xmas_ae_040_prism_aurora_curtain', '💎 AE棱镜40·极光琉璃竖条纹折射推开', '半透明极光色水晶竖条依次错落放大透明化', 'ae_prism_shatter', 9, 'HEAVENLY GLOW', 'Radiant', 'Christmastime', 'Playfair Display', '#22D3EE', '#FDE68A', '#F472B6', 'xmas_carousel_ornament', 'prism_glass_shimmer', 3.0, 'fixed'],

        // ═══════════════════════════════════════════════════════════════════════════════
        // Engine 5 (041-050): ae_cinema_matte — 35mm 电影宽银幕遮幅胶片灼烧 / Gate Weave & Sprockets
        // ═══════════════════════════════════════════════════════════════════════════════
        ['xmas_ae_041_cinema_kodak_holiday', '🎞️ AE电影41·柯达35mm宽银幕圣诞片头', '2.39:1电影黑边推进+两侧胶片齿孔滚动+温暖漏光', 'ae_cinema_matte', 0, 'REEL ARCHIVE · DEC 25', 'Christmas', 'Memories Forever', 'Cinzel', '#F59E0B', '#DC2626', '#FFFBEB', 'xmas_victorian_snow_streetlamp', 'film_burn_whoosh', 3.2, 'fixed'],
        ['xmas_ae_042_cinema_8mm_home_xmas', '📽️ AE电影42·8mm复古家庭平安夜录像机', '柔和抖动取景框+暖橘老胶片灼烧闪白转场', 'ae_cinema_matte', 1, 'HOME FOR CHRISTMAS', '1990s', 'Family Warmth', 'Cormorant Garamond', '#FB923C', '#FEF08A', '#78350F', 'xmas_stocking_plush', 'warm_acoustic_guitar_autumn', 3.4, 'fixed'],
        ['xmas_ae_043_cinema_noir_holly_gate', '🖤 AE电影43·黑白影院强对比金字揭幕', '纯黑上下快门遮幅+黄金比例分割线与雪尘划痕', 'ae_cinema_matte', 2, 'A SPECIAL MESSAGE', 'Listen', 'Before Midnight', 'Montserrat', '#F8FAFC', '#FACC15', '#1E293B', 'xmas_holly_open_bible', 'impact_cinema_boom', 2.8, 'fixed'],
        ['xmas_ae_044_cinema_leader_321_xmas', '🎬 AE电影44·好莱坞 3·2·1 电影片头读秒', '经典胶片圆环雷达扫针+3·2·1重音切出正片', 'ae_cinema_matte', 3, 'PROJECTOR READY', '3', 'Christmas Reel', 'Anton', '#FEF08A', '#EF4444', '#FFFFFF', 'jingle_bell', 'countdown_321_tension', 3.0, 'countdown_sec'],
        ['xmas_ae_045_cinema_ruby_halation', '🌹 AE电影45·35mm绯红晕光复古圣诞片名', '强烈电影红色溢光Bloom+胶片时间码跳动字幕', 'ae_cinema_matte', 4, 'DECEMBER EVENING', 'Devotion', 'Faithful Heart', 'Playfair Display', '#E11D48', '#FDE68A', '#FFF1F2', 'xmas_poinsettia', 'warm_piano_strings_atonement', 3.3, 'fixed'],
        ['xmas_ae_046_cinema_polar_express', '🚂 AE电影46·极地特快电影片头遮幅拉幕', '复古铁路火车票锯齿边框+蒸汽白雾暖灯扫过', 'ae_cinema_matte', 5, 'POLAR EXPRESS · BOARDING', 'Believe', 'Next Stop: Joy', 'Cinzel', '#F59E0B', '#B91C1C', '#FFFBEB', 'xmas_na_polar_express_train', 'curtain_grand_fanfare', 3.5, 'fixed'],
        ['xmas_ae_047_cinema_rec_camcorder', '📹 AE电影47·平安夜DV摄像机绿标取景开屏', '经典REC闪红点+十字对焦框+雪夜微粒扫码开屏', 'ae_cinema_matte', 6, 'REC • DEC 24 23:59', 'Magic', 'Live Blessing', 'Montserrat', '#22C55E', '#EF4444', '#F8FAFC', 'xmas_fairy_lights', 'crt_glitch_powerup', 2.7, 'fixed'],
        ['xmas_ae_048_cinema_golden_reel_burn', '🔥 AE电影48·高光琥珀胶片熔灼转场片头', '有机火光灼烧波浪吞没片头卡+圣经金色开篇', 'ae_cinema_matte', 7, 'GOD BLESS YOU', 'Amen', 'Scripture & Hope', 'Playfair Display', '#FBBF24', '#EA580C', '#FFFBEB', 'xmas_na_heaven_wax_letter', 'film_burn_whoosh', 3.1, 'fixed'],
        ['xmas_ae_049_cinema_snow_projector', '🎞️ AE电影49·冬日老放映机雪花银幕展开', '复古银灰放映光柱束+圣诞雪景剪影拉幅开场', 'ae_cinema_matte', 8, 'WINTER ARCHIVE', 'Serene', 'Snowy Peace', 'Cormorant Garamond', '#CBD5E1', '#38BDF8', '#FFFFFF', 'xmas_snow_globe', 'winter_crystal_bells', 3.4, 'fixed'],
        ['xmas_ae_050_cinema_wide_bible_title', '📖 AE电影50·史诗福音电影级宽银幕卡', '慢推拉丝金边配居中大标题+教堂铜钟深沉一击', 'ae_cinema_matte', 9, 'GOSPEL GREETING', 'Emmanuel', 'Light Of World', 'Cinzel', '#FDE047', '#F8FAFC', '#B45309', 'xmas_nativity_manger', 'impact_sacred_cathedral_bell', 3.6, 'fixed'],

        // ═══════════════════════════════════════════════════════════════════════════════
        // Engine 6 (051-060): ae_card_flip_3d — AE 3D 透视贺卡翻转与丝带拆封
        // ═══════════════════════════════════════════════════════════════════════════════
        ['xmas_ae_051_card3d_gold_foil_flip', '💌 AE 3D卡51·鎏金压纹圣诞贺卡3D翻开', '红金立体贺卡伴随动态阴影3D绕Y轴翻开露正片', 'ae_card_flip_3d', 0, 'SEASON GREETINGS', 'For You', 'With Prayers', 'Playfair Display', '#991B1B', '#FACC15', '#FFFBEB', 'xmas_gift_red_gold', 'parchment_paper_quill', 3.2, 'fixed'],
        ['xmas_ae_052_card3d_velvet_ribbon', '🎀 AE 3D卡52·红丝绒十字缎带解扣掀卡', '立体丝带交叉系扣先解开，双开贺卡门对称翻开', 'ae_card_flip_3d', 1, 'SPECIAL DELIVERY', 'Blessed', 'Merry Christmas', 'Cinzel', '#881337', '#FDE047', '#FFE4E6', 'xmas_velvet_bow', 'holiday_gift_sparkle', 3.3, 'fixed'],
        ['xmas_ae_053_card3d_ivory_wax_seal', '🕯️ AE 3D卡53·象牙白羊皮火漆圣印开启', '羊皮纸质感卡片+金色火漆十字印按压裂开翻转', 'ae_card_flip_3d', 2, 'FROM HEAVEN', 'Grace', 'Amen Today', 'Cormorant Garamond', '#FEF3C7', '#B91C1C', '#D97706', 'xmas_na_heaven_wax_letter', 'foley_gospel_scroll_unroll', 3.4, 'fixed'],
        ['xmas_ae_054_card3d_emerald_plaid', '🧣 AE 3D卡54·苏格兰格纹圣诞卡片翻页', '暖松绿苏格兰红格子立卡3D旋转飞出揭示画面', 'ae_card_flip_3d', 3, 'WARM WISHES', 'Joy', 'Cozy Holidays', 'Pacifico', '#14532D', '#DC2626', '#FDE68A', 'xmas_tartan_sweater_bear', 'xmas_wonder_glockenspiel', 3.0, 'fixed'],
        ['xmas_ae_055_card3d_snowglobe_pop', '🔮 AE 3D卡55·立体雪景水晶球弹出贺卡', '卡片自底3D弹性抬头弹出+摇晃雪景水晶球图标', 'ae_card_flip_3d', 4, 'WINTER WISH', 'Believe', 'Wonder & Peace', 'Montserrat', '#0369A1', '#F8FAFC', '#7DD3FC', 'xmas_snow_globe', 'winter_crystal_bells', 3.1, 'fixed'],
        ['xmas_ae_056_card3d_calendar_advent', '📅 AE 3D卡56·立式圣诞日历卡片撕页揭幕', '今天日期日历卡向上3D卷曲翻页飞离显露主视频', 'ae_card_flip_3d', 5, 'DAILY DEVOTION', 'DEC 25', 'Unwrap Today', 'Anton', '#B91C1C', '#FFFBEB', '#FACC15', 'xmas_isometric_gift_box', 'polaroid_shutter_snap', 3.2, 'today_date'],
        ['xmas_ae_057_card3d_polaroid_stack', '📸 AE 3D卡57·三张拍立得圣诞相片甩出揭幕', '三张圣诞边框相片依次旋转甩落，最后聚焦正片', 'ae_card_flip_3d', 6, 'MEMORIES 2026', 'Cherished', 'Forever & Always', 'Caveat', '#F8FAFC', '#DC2626', '#16A34A', 'xmas_red_truck_pine_tree', 'polaroid_shutter_snap', 3.1, 'fixed'],
        ['xmas_ae_058_card3d_nutcracker_stage', '💂 AE 3D卡58·胡桃夹子立体折纸剧场展开', '三折立体纸卡舞台向外平铺展开+胡桃夹子卫兵', 'ae_card_flip_3d', 7, 'CHRISTMAS BALLET', 'Stage', 'Holiday Magic', 'Cinzel', '#7F1D1D', '#FACC15', '#15803D', 'xmas_nutcracker_soldier', 'curtain_grand_fanfare', 3.3, 'fixed'],
        ['xmas_ae_059_card3d_gingerbread_card', '🏠 AE 3D卡59·糖霜姜饼屋折卡甜雾打开', '姜饼烤色卡片配白色奶油花边折页翻开', 'ae_card_flip_3d', 8, 'SWEET SEASON', 'Sweet', 'Gingerbread Joy', 'Pacifico', '#B45309', '#FFFDF7', '#EF4444', 'xmas_gingerbread_candy_house', 'xmas_festive_sleigh_orchestra', 3.0, 'fixed'],
        ['xmas_ae_060_card3d_gold_arch_invite', '🏛️ AE 3D卡60·鎏金拱门平安夜邀请函对开', '双扇拱形烫金请柬优雅向外平推露出画面', 'ae_card_flip_3d', 9, 'YOU ARE INVITED', 'Gather', 'Christmas Feast', 'Playfair Display', '#1C1917', '#D4AF37', '#FEF3C7', 'xmas_leather_brass_bells', 'wooden_doors_sanctuary', 3.4, 'fixed'],

        // ═══════════════════════════════════════════════════════════════════════════════
        // Engine 7 (061-070): ae_gold_ink_brush — AE 流体鎏金墨韵笔刷 & 植物生长划屏
        // ═══════════════════════════════════════════════════════════════════════════════
        ['xmas_ae_061_brush_gold_calligraphy', '🖌️ AE笔刷61·24K流金狂草笔刷一笔划亮', '多道金色液态书法笔触交错横扫擦出正片光影', 'ae_gold_ink_brush', 0, 'WRITTEN IN GRACE', 'blessed', 'This Christmas', 'Dancing Script', '#FDE047', '#D97706', '#FFFBEB', 'xmas_bethlehem_star', 'morning_sheer_harp', 3.1, 'fixed'],
        ['xmas_ae_062_brush_holly_vines_bloom', '🌿 AE笔刷62·冬青藤蔓植物生长划开画面', '鲜绿松枝与红冬青果沿S型曲线生长绽放后再退场', 'ae_gold_ink_brush', 1, 'EVERGREEN LOVE', 'Growing', 'Faith & Hope', 'Playfair Display', '#15803D', '#DC2626', '#FDE68A', 'holly_berry', 'cardinal_woodland_chime', 3.3, 'fixed'],
        ['xmas_ae_063_brush_crimson_silk_sweep', '🌹 AE笔刷63·绯红丝绸水彩泼墨洗屏', '饱和圣诞红水墨泼洒晕染后中心水滴化开透底', 'ae_gold_ink_brush', 2, 'REDEMPTION SONG', 'Loved', 'Crimson Grace', 'Cormorant Garamond', '#BE123C', '#FDA4AF', '#FFF1F2', 'xmas_poinsettia', 'sacred_worship_strings_swell', 3.2, 'fixed'],
        ['xmas_ae_064_brush_frost_calligraphy', '❄️ AE笔刷64·冰蓝液态冰霜手写笔画扫除', '剔透冰蓝与珍珠白笔刷曲线化开屏幕冰雪薄雾', 'ae_gold_ink_brush', 3, 'WINTER BLESSING', 'Peace', 'Clear & Bright', 'Dancing Script', '#38BDF8', '#E0F2FE', '#FFFFFF', 'snowflake_wand', 'winter_crystal_bells', 3.0, 'fixed'],
        ['xmas_ae_065_brush_cardinal_feather', '🐦 AE笔刷65·红雀朱砂飞羽笔锋斜切画屏', '三道朱红金边羽毛笔迹斜劈出北国雪景红雀', 'ae_gold_ink_brush', 4, 'MESSENGER OF HOPE', 'Faithful', 'Cardinal Song', 'Playfair Display', '#DC2626', '#F59E0B', '#FEF3C7', 'xmas_robin_winter', 'cardinal_woodland_chime', 3.1, 'fixed'],
        ['xmas_ae_066_brush_angel_wings_gold', '🕊️ AE笔刷66·天使双翼流金羽迹对称拭亮', '左右对称流金弧形翅膀笔触由中线扇动擦亮画面', 'ae_gold_ink_brush', 5, 'UNDER HIS WINGS', 'Protected', 'Grace Abounds', 'Cinzel', '#FEF08A', '#F59E0B', '#FFFFFF', 'xmas_angel_trumpet', 'cloud_part_heavenly_breeze', 3.4, 'fixed'],
        ['xmas_ae_067_brush_emerald_gold_foil', '🌲 AE笔刷67·松绿金箔现代肌理画笔拭开', '粗犷厚涂松绿刷痕叠碎金点缀推开揭示底片', 'ae_gold_ink_brush', 6, 'JOYFUL TIDINGS', 'Merry', 'Festive Spirit', 'Montserrat', '#065F46', '#FACC15', '#ECFDF5', 'christmas_tree', 'warm_acoustic_guitar_autumn', 2.9, 'fixed'],
        ['xmas_ae_068_brush_midnight_silver_ink', '🌙 AE笔刷68·夜空月银星河墨水流淌抹开', '午夜蓝与银白液体笔触流淌化作星空点点', 'ae_gold_ink_brush', 7, 'STARRY NIGHT', 'Serene', 'Silent Prayer', 'Cormorant Garamond', '#93C5FD', '#E2E8F0', '#1E3A8A', 'xmas_church_steeple', 'warm_piano_strings_atonement', 3.3, 'fixed'],
        ['xmas_ae_069_brush_candy_swirl_paint', '🍭 AE笔刷69·糖果红白双色螺旋彩漆刮屏', '欢快红白奶油质感双股刷痕斜卷过屏幕后清屏', 'ae_gold_ink_brush', 8, 'CANDY SEASON', 'Sweet', 'Holiday Cheer', 'Pacifico', '#EF4444', '#FFFFFF', '#22C55E', 'candy_cane', 'holiday_gift_sparkle', 2.7, 'fixed'],
        ['xmas_ae_070_brush_scripture_ink_gold', '📜 AE笔刷70·金色经卷墨线框选聚光开场', '手绘金墨直线边框描边成型+核心神恩字样亮起', 'ae_gold_ink_brush', 9, 'PROMISE KEPT', 'Amen', 'Word Of Life', 'Cinzel', '#D4AF37', '#FFFDF5', '#92400E', 'xmas_holly_open_bible', 'sacred_prayer_organ', 3.4, 'fixed'],

        // ═══════════════════════════════════════════════════════════════════════════════
        // Engine 8 (071-080): ae_holo_hud — 现代科技霓虹/HUD 精密雷达瞄准倒计时开屏
        // ═══════════════════════════════════════════════════════════════════════════════
        ['xmas_ae_071_hud_north_pole_radar', '🛸 AE科技71·北极圣诞雷达全息扫描解锁', '青金双圈刻度雷达旋转锁定+12/25坐标完成解锁', 'ae_holo_hud', 0, 'NORTH POLE TELEMETRY', 'DEC 25', 'Target Locked', 'Montserrat', '#22D3EE', '#EF4444', '#F8FAFC', 'xmas_sleigh_gold', 'crt_glitch_powerup', 2.9, 'fixed'],
        ['xmas_ae_072_hud_neon_countdown_321', '⚡ AE科技72·赛博霓虹HUD 3·2·1 倒数破屏', '多层同心准星高速旋转+霓虹数字3·2·1脉冲爆闪', 'ae_holo_hud', 1, 'SYSTEM COUNTDOWN', '3', 'Activate Joy', 'Anton', '#FACC15', '#38BDF8', '#FFFFFF', 'xmas_bethlehem_star', 'countdown_321_tension', 3.0, 'countdown_sec'],
        ['xmas_ae_073_hud_2026_2027_glitch', '🔄 AE科技73·全息数字 2026→2027 跃迁扫描', '激光扫描线上下刷过数字并触发RGB错位切换', 'ae_holo_hud', 2, 'UPGRADING BLESSING', '2026→2027', 'New Era Ready', 'Archivo', '#38BDF8', '#FDE047', '#FB7185', 'jingle_bell', 'viral_hook_punch', 3.2, 'transition_flip'],
        ['xmas_ae_074_hud_santa_gps_tracker', '🛷 AE科技74·圣诞雪橇GPS航线定位片头', '极光航线弧度绘出坐标十字+红鼻驯鹿光标闪烁', 'ae_holo_hud', 3, 'SLEIGH TRACKER LIVE', 'ARRIVING', 'Merry Xmas', 'Montserrat', '#EF4444', '#22C55E', '#FEF08A', 'xmas_reindeer_rudolph', 'xmas_festive_sleigh_orchestra', 3.0, 'fixed'],
        ['xmas_ae_075_hud_gold_luxury_timer', '⏱️ AE科技75·黑金机械精密腕表计时圈', '奢侈腕表式60齿精密刻度盘高速走针定格揭幕', 'ae_holo_hud', 4, 'PRECISION MOMENT', 'NOW', 'Golden Hour', 'Cinzel', '#FACC15', '#FFFBEB', '#B45309', 'xmas_leather_brass_bells', 'impact_news_breaking_hit', 2.8, 'fixed'],
        ['xmas_ae_076_hud_aurora_spectrum', '🎵 AE科技76·极光音频频谱环律动片头', '环形彩色圣诞音律波形条随脉冲跳动后向四周散开', 'ae_holo_hud', 5, 'CAROL FREQUENCY', 'LISTEN', 'Sound Of Joy', 'Montserrat', '#34D399', '#38BDF8', '#F43F5E', 'xmas_carol_music', 'xmas_wonder_glockenspiel', 3.0, 'fixed'],
        ['xmas_ae_077_hud_days_left_digital', '📅 AE科技77·极客霓虹圣诞剩余天数表盘', '实时计算距12/25天数+赛博绿金HUD加载进度条', 'ae_holo_hud', 6, 'CHRISTMAS ETA', '25', 'Days Left', 'Anton', '#10B981', '#FDE047', '#FFFFFF', 'christmas_tree', 'crt_glitch_powerup', 3.1, 'days_to_date'],
        ['xmas_ae_078_hud_cyber_snowflake', '❄️ AE科技78·激光全息六角雪花矢量建模', '线框几何雪花逐笔扫描构图完成后瞬闪展开画面', 'ae_holo_hud', 7, 'CRYSTAL MATRIX', 'FROST', 'Winter Edition', 'Montserrat', '#67E8F9', '#F8FAFC', '#818CF8', 'snowflake_wand', 'prism_glass_shimmer', 2.9, 'fixed'],
        ['xmas_ae_079_hud_faith_light_beacon', '✝️ AE科技79·现代圣光信标极简几何展开', '纯白极细同心准星扩散+温暖金十字信号脉冲', 'ae_holo_hud', 8, 'SIGNAL OF HOPE', 'FAITH', 'Never Alone', 'Cinzel', '#FEF08A', '#FFFFFF', '#38BDF8', 'xmas_peace_dove_holly', 'impact_piano_deep_chord', 3.0, 'fixed'],
        ['xmas_ae_080_hud_today_live_stamp', '📡 AE科技80·今日实时直播日期HUD角标', '自动生成当天日期+角标扫描框稳定锁定后退隐', 'ae_holo_hud', 9, 'DAILY BROADCAST', '1225', 'Live Today', 'Montserrat', '#FB7185', '#FDE047', '#FFFFFF', 'xmas_comic_santa_hat', 'impact_camera_flash_shutter', 2.7, 'today_date'],

        // ═══════════════════════════════════════════════════════════════════════════════
        // Engine 9 (081-090): ae_snow_tunnel — AE Z轴景深雪景拱门穿梭开场
        // ═══════════════════════════════════════════════════════════════════════════════
        ['xmas_ae_081_tunnel_pine_archway', '🌲 AE穿梭81·Z轴雪杉拱门无限纵深穿入', '四层雪白松枝画框由远及近穿镜头飞过揭示正片', 'ae_snow_tunnel', 0, 'INTO THE WONDER', 'Christmas', 'Step Inside Joy', 'Playfair Display', '#15803D', '#FFFFFF', '#FACC15', 'christmas_tree', 'winter_crystal_bells', 3.2, 'fixed'],
        ['xmas_ae_082_tunnel_cathedral_light', '⛪ AE穿梭82·圣殿金拱走廊穿光祈祷开场', '层层圣殿金色拱门飞速迎面略过+漫天温暖圣光星', 'ae_snow_tunnel', 1, 'ENTER HIS GATES', 'Welcome', 'Peace & Praise', 'Cinzel', '#FDE047', '#F59E0B', '#FFFBEB', 'xmas_church_steeple', 'sacred_angelic_choir', 3.5, 'fixed'],
        ['xmas_ae_083_tunnel_blizzard_warp', '❄️ AE穿梭83·暴雪星际穿越极速雪流镜头', '近景大柔焦雪花与远景星屑呈放射状高速迎面冲来', 'ae_snow_tunnel', 2, 'WINTER RUSH', 'Believe', 'Through The Storm', 'Montserrat', '#E0F2FE', '#38BDF8', '#FFFFFF', 'snowflake_wand', 'cloud_part_heavenly_breeze', 2.9, 'fixed'],
        ['xmas_ae_084_tunnel_crimson_rings', '🎀 AE穿梭84·红金圣诞花环套环景深穿梭', '多重冬青松枝红结门环依次放大穿过镜头中心', 'ae_snow_tunnel', 3, 'DECK THE HALLS', 'Joy', 'Holiday Season', 'Playfair Display', '#DC2626', '#16A34A', '#FDE047', 'xmas_wreath_gold', 'xmas_festive_sleigh_orchestra', 3.1, 'fixed'],
        ['xmas_ae_085_tunnel_star_portal', '🌟 AE穿梭85·伯利恒五星传送门无限穿梭', '一层层旋转五角星光门向镜头扩张引出神圣正片', 'ae_snow_tunnel', 4, 'GUIDING STAR', 'Follow', 'Light Of Hope', 'Cinzel', '#FEF08A', '#3B82F6', '#FFFFFF', 'xmas_bethlehem_star', 'sacred_glory_celestial_horn', 3.3, 'fixed'],
        ['xmas_ae_086_tunnel_fairy_bokeh_fly', '💡 AE穿梭86·暖金灯海大光圈隧道漂浮穿行', '2700K暖灯泡光斑从画面深处飘近擦肩散开', 'ae_snow_tunnel', 5, 'NIGHT OF LIGHTS', 'Glow', 'Warmth Inside', 'Pacifico', '#FBBF24', '#FDE68A', '#FB7185', 'xmas_fairy_lights', 'warm_piano_strings_atonement', 3.4, 'fixed'],
        ['xmas_ae_087_tunnel_victorian_lane', '🏮 AE穿梭87·雪夜街头提灯走廊景深推进', '古铜提灯框与飘落微雪形成深邃冬夜街景穿屏感', 'ae_snow_tunnel', 6, 'SILENT STREET', 'Peace', 'Midnight Calm', 'Cormorant Garamond', '#F59E0B', '#1E293B', '#BAE6FD', 'xmas_victorian_snow_streetlamp', 'morning_sheer_harp', 3.5, 'fixed'],
        ['xmas_ae_088_tunnel_gift_box_zoom', '🎁 AE穿梭88·钻石矩形礼盒隧道连环破屏', '金边方框如连环圣诞礼盒嵌套穿过揭开中心画面', 'ae_snow_tunnel', 7, 'UNWRAP WONDER', 'Open', 'Blessings Await', 'Montserrat', '#E11D48', '#FACC15', '#FFFFFF', 'xmas_isometric_gift_box', 'holiday_gift_sparkle', 2.9, 'fixed'],
        ['xmas_ae_089_tunnel_polar_night_sky', '🌌 AE穿梭89·极地星辰银河倒流圣诞穿梭', '星云微粒与冰蓝极光环迎面扩张透出深邃圣诞夜', 'ae_snow_tunnel', 8, 'STARS SHINE BRIGHT', 'Grace', 'Wonderland', 'Cinzel', '#67E8F9', '#C084FC', '#FFFBEB', 'xmas_angel_trumpet', 'cloud_dawn_angelic_swoosh', 3.4, 'fixed'],
        ['xmas_ae_090_tunnel_hearts_warmth', '💖 AE穿梭90·感恩圣诞金色光环爱心隧道', '柔和暖金光环交替穿梭，温馨开启亲情祝福时刻', 'ae_snow_tunnel', 9, 'LOVE NEVER FAILS', 'Love', 'Family & Faith', 'Playfair Display', '#FB7185', '#FDE047', '#FFF1F2', 'shepherd_lamb_heart', 'sacred_worship_strings_swell', 3.3, 'fixed'],

        // ═══════════════════════════════════════════════════════════════════════════════
        // Engine 10 (091-100): ae_scrapbook_stopmotion — 手作剪纸定格拼贴 / Paper Cutout 12fps
        // ═══════════════════════════════════════════════════════════════════════════════
        ['xmas_ae_091_paper_cutout_santa', '🎨 AE手作91·12fps圣诞剪纸拼贴定格开场', '牛皮纸与红绿波浪剪纸带缝线抖动抽拉露出正片', 'ae_scrapbook_stopmotion', 0, 'HANDMADE WISHES', 'Merry!', 'Ho Ho Ho', 'Pacifico', '#DC2626', '#16A34A', '#FEF3C7', 'xmas_comic_santa_hat', 'xmas_festive_sleigh_orchestra', 2.8, 'fixed'],
        ['xmas_ae_092_paper_gingerbread_craft', '🍪 AE手作92·姜饼屋牛皮纸绣线手账开屏', '焦糖卡纸配奶油锯齿虚线+姜饼屋定格跳出', 'ae_scrapbook_stopmotion', 1, 'BAKED WITH LOVE', 'Sweet!', 'Holiday Treats', 'Pacifico', '#B45309', '#FFFDF7', '#EF4444', 'xmas_gingerbread_candy_house', 'holiday_gift_sparkle', 2.9, 'fixed'],
        ['xmas_ae_093_paper_felt_stockings', '🧦 AE手作93·毛毡缝线波浪剪纸上下掀开', '圣诞红/松绿波浪纸帘配金色锁边针脚向两侧拉开', 'ae_scrapbook_stopmotion', 2, 'HUNG WITH CARE', 'Cozy', 'By The Fire', 'Caveat', '#991B1B', '#15803D', '#FACC15', 'xmas_stocking_plush', 'warm_acoustic_guitar_autumn', 3.0, 'fixed'],
        ['xmas_ae_094_paper_reindeer_craft', '🦌 AE手作94·驯鹿牛奶曲奇可爱拼贴手账卡', '定格微震效果+手工圆角贴纸卡框展开正面视频', 'ae_scrapbook_stopmotion', 3, 'NORTH POLE NOTE', 'Rudolph', 'Cookies Ready', 'Pacifico', '#D97706', '#DC2626', '#FFFBEB', 'xmas_reindeer_rudolph', 'xmas_wonder_glockenspiel', 2.8, 'fixed'],
        ['xmas_ae_095_paper_bible_botanical', '🌿 AE手作95·森系押花祷告书签手工片头', '奶油压纹纸+松枝红果压花贴纸定格翻页入画', 'ae_scrapbook_stopmotion', 4, 'MORNING DEVOTION', 'Amen', 'Scripture Note', 'Cormorant Garamond', '#FEF3C7', '#15803D', '#B91C1C', 'xmas_holly_open_bible', 'parchment_paper_quill', 3.2, 'fixed'],
        ['xmas_ae_096_paper_snowy_lamb_felt', '🐑 AE手作96·圣夜羊毛毡小绵羊绘本折页', '天蓝星空卡纸配棉花云朵剪影定格滑动打开', 'ae_scrapbook_stopmotion', 5, 'GENTLE SAVIOR', 'Peace', 'Silent Meadow', 'Playfair Display', '#38BDF8', '#FEF08A', '#FFFFFF', 'gentle_lamb_halo', 'morning_sheer_harp', 3.1, 'fixed'],
        ['xmas_ae_097_paper_red_truck_post', '🛻 AE手作97·邮票锯齿边框红皮卡圣诞明信片', '邮票齿孔牛皮明信片+极地邮戳印章落章滑开', 'ae_scrapbook_stopmotion', 6, 'POSTCARD FROM HOME', 'Dec 25', 'Merry & Safe', 'Montserrat', '#B91C1C', '#FEF3C7', '#16A34A', 'xmas_red_truck_pine_tree', 'polaroid_shutter_snap', 3.0, 'fixed'],
        ['xmas_ae_098_paper_canva_3d_party', '🧸 AE手作98·3D圣诞萌宠玩具手账弹出框', '彩色波普纸层配圣诞萌宠帽贴纸跳出', 'ae_scrapbook_stopmotion', 7, 'FUN HOLIDAY', 'Celebrate', 'Smile Today', 'Pacifico', '#E11D48', '#38BDF8', '#FDE047', 'pet_badge_santa_kitten', 'holiday_gift_sparkle', 2.8, 'fixed'],
        ['xmas_ae_099_paper_cocoa_mug_morning', '☕ AE手作99·热可可棉布刺绣质感暖冬开场', '亚麻浅米卡纸+拐杖糖与双金铃定格波浪掀幕', 'ae_scrapbook_stopmotion', 8, 'MORNING COCOA', 'Warmth', 'Bless This Day', 'Playfair Display', '#92400E', '#FFFBEB', '#DC2626', 'xmas_milk_cookies_plate', 'warm_piano_strings_atonement', 3.0, 'fixed'],
        ['xmas_ae_100_paper_grand_finale', '🎉 AE手作100·圣诞金色绣线大礼花拼贴收官', '多层波浪鎏金卡纸配圣诞树与双铃结欢庆绽放', 'ae_scrapbook_stopmotion', 9, 'GOD BLESS YOU ALL', 'MERRY XMAS', 'Joyful Finale', 'Montserrat', '#DC2626', '#FACC15', '#15803D', 'christmas_tree', 'curtain_grand_fanfare', 3.2, 'fixed'],
    ];

    const XMAS_AE_INTRO_PRESETS = {};
    const XMAS_AE_SPEC_MAP = {};

    for (const row of RAW_AE_XMAS_SPECS) {
        const [
            id, name, tag, engine, motionIdx,
            topTxt, heroTxt, botTxt, fontFam,
            c1, c2, accent, iconId, audioId, dur, centerMode,
        ] = row;
        const spec = {
            id, name, tag, engine, motionIdx,
            topTxt, heroTxt, botTxt, fontFam,
            c1, c2, accent, iconId, audioId, dur, centerMode,
        };
        XMAS_AE_SPEC_MAP[id] = spec;
        XMAS_AE_INTRO_PRESETS[id] = {
            id,
            name,
            tag,
            intro_style: id,
            intro_name: name,
            intro_desc: tag,
            intro_category: 'xmas_ae',
            intro_layout: 'xmas_ae_motion',
            intro_is_new: true,
            duration: dur,
            intro_duration: dur,
            intro_delay_body: true,
            intro_curtain_theme: 'midnight_star',
            intro_curtain_style: engine,
            intro_color1: c1,
            intro_color2: c2,
            intro_tail_color: accent,
            intro_top_text: topTxt,
            intro_center_mode: centerMode || 'fixed',
            intro_center_text: heroTxt,
            intro_bottom_text: botTxt,
            intro_transition_from: centerMode === 'transition_flip' ? '2026' : topTxt,
            intro_transition_to: centerMode === 'transition_flip' ? '2027' : botTxt,
            intro_target_date: '12-25',
            intro_day_offset: 0,
            intro_top_font_family: 'Montserrat',
            intro_center_font_family: fontFam || 'Cinzel',
            intro_bottom_font_family: 'Playfair Display',
            intro_center_fontsize: 136,
            intro_center_color: c1,
            intro_center_stroke_color: '#0A0A0C',
            intro_ring_theme: 'gold_ivory',
            intro_snow_enabled: true,
            intro_snow_density: 28,
            intro_backdrop_scrim: 28,
            intro_offset_y: 0,
            intro_audio_preset: audioId,
            _aeSpec: spec,
        };
    }

    // ─── Math & Easing Helpers ────────────────────────────────────────────────────────
    const clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));
    const lerp = (a, b, t) => a + (b - a) * t;
    const easeOutCubic = (t) => 1 - Math.pow(1 - clamp01(t), 3);
    const easeInOutCubic = (t) => {
        const x = clamp01(t);
        return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    };
    const easeOutBack = (t) => {
        const x = clamp01(t);
        const c1 = 1.70158;
        const c3 = c1 + 1;
        return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
    };
    const hash01 = (seed) => {
        const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
        return s - Math.floor(s);
    };

    function withAlpha(hex, alpha) {
        const a = Math.max(0, Math.min(1, Number(alpha) || 0));
        if (typeof hex !== 'string' || !hex.startsWith('#')) return `rgba(255,255,255,${a.toFixed(3)})`;
        let raw = hex.slice(1).trim();
        if (raw.length === 3) raw = raw.split('').map(ch => ch + ch).join('');
        if (raw.length < 6) return `rgba(255,255,255,${a.toFixed(3)})`;
        const r = parseInt(raw.slice(0, 2), 16) || 0;
        const g = parseInt(raw.slice(2, 4), 16) || 0;
        const b = parseInt(raw.slice(4, 6), 16) || 0;
        return `rgba(${r},${g},${b},${a.toFixed(3)})`;
    }

    function roundRectPath(ctx, x, y, w, h, r) {
        const rr = Math.max(0, Math.min(r, Math.min(w, h) * 0.5));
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

    function drawFourPointStar(ctx, cx, cy, r, fill, stroke, lw = 1) {
        ctx.save();
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
            const rad = i % 2 === 0 ? r : r * 0.28;
            const ang = (i * Math.PI) / 4;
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

    function fitTextFont(ctx, text, weight, basePx, family, maxW, minPx = 18) {
        let px = basePx;
        ctx.font = `${weight} ${Math.round(px)}px "${family}", "Playfair Display", Georgia, sans-serif`;
        if (typeof ctx.measureText === 'function' && text) {
            const measured = ctx.measureText(text)?.width || 0;
            if (measured > maxW && measured > 0) {
                px = Math.max(minPx, px * (maxW / measured));
                ctx.font = `${weight} ${Math.round(px)}px "${family}", "Playfair Display", Georgia, sans-serif`;
            }
        }
        return px;
    }

    function drawSafeStrokedText(ctx, text, x, y, fill, stroke, lw, shadowBlur = 0, shadowCol = 'rgba(0,0,0,0.65)') {
        if (!text || typeof ctx.fillText !== 'function') return;
        ctx.save();
        if (shadowBlur > 0) {
            ctx.shadowColor = shadowCol;
            ctx.shadowBlur = shadowBlur;
        }
        if (stroke && lw > 0 && typeof ctx.strokeText === 'function') {
            ctx.strokeStyle = stroke;
            ctx.lineWidth = lw;
            ctx.lineJoin = 'round';
            ctx.strokeText(text, x, y);
        }
        ctx.fillStyle = fill;
        ctx.fillText(text, x, y);
        ctx.restore();
    }

    function resolveDynamicHeroStrings(ov, spec, dur, rawElapsed, isSnapshotPausedAtZero, helpers) {
        const topStr = String(ov.intro_top_text ?? spec.topTxt ?? '').trim().toUpperCase();
        const botStr = String(ov.intro_bottom_text ?? spec.botTxt ?? '').trim();
        const mode = ov.intro_center_mode || spec.centerMode || 'fixed';
        let heroStr = String(ov.intro_center_text ?? spec.heroTxt ?? 'Christmas').trim();

        if (mode === 'days_to_date') {
            if (typeof helpers.computeIntroDaysRemaining === 'function') {
                heroStr = String(helpers.computeIntroDaysRemaining(ov.intro_target_date || '12-25', ov.intro_day_offset || 0));
            }
        } else if (mode === 'today_date') {
            if (typeof helpers.formatIntroDateDisplay === 'function') {
                heroStr = helpers.formatIntroDateDisplay(ov.intro_date_format || 'mmdd', ov.intro_day_offset || 0, ov.intro_target_date || '');
            }
        } else if (mode === 'countdown_sec') {
            const sampleT = isSnapshotPausedAtZero ? 0.1 : rawElapsed;
            heroStr = String(Math.max(1, Math.ceil(Math.max(0.05, dur - sampleT))));
        } else if (mode === 'countup_sec') {
            const sampleT = isSnapshotPausedAtZero ? 0.5 : rawElapsed;
            heroStr = String(1 + Math.floor(Math.max(0, sampleT)));
        } else if (mode === 'holiday_phrase') {
            const lead = String(ov.intro_phrase_lead || 'Merry').trim();
            const tail = String(ov.intro_phrase_tail || 'Christmas').trim();
            heroStr = tail || lead;
        }
        return { topStr, heroStr, botStr };
    }

    function drawTypographyLockup(ctx, {
        cx, cy, s, maxTextW, topStr, heroStr, botStr, fontFam,
        c1, c2, accent, enterP, exitP, motionShiftX = 0, motionShiftY = 0, scaleMul = 1,
        drawIconFn, iconId, iconPos = 'top', tAnim = 0, iconAlpha = 1,
    }) {
        const textVis = clamp01(enterP) * (1 - clamp01(exitP));
        if (textVis <= 0.01) return;

        ctx.save();
        ctx.translate(cx + motionShiftX, cy + motionShiftY);
        ctx.scale(scaleMul, scaleMul);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        // Icon medallion (above or behind hero title)
        if (iconId && typeof drawIconFn === 'function' && iconAlpha > 0.02) {
            ctx.save();
            ctx.globalAlpha *= textVis * iconAlpha;
            const iconY = iconPos === 'behind' ? -18 * s : -148 * s;
            const iconSz = (iconPos === 'behind' ? 210 : 124) * s;
            drawIconFn(ctx, iconId, 0, iconY, iconSz, { time: tAnim, shadow: true });
            ctx.restore();
        }

        // Top kicker with animated flanking hairlines
        if (topStr) {
            ctx.save();
            ctx.globalAlpha *= textVis * 0.94;
            const topY = iconPos === 'behind' ? -92 * s : -58 * s;
            fitTextFont(ctx, topStr, 700, 28 * s, 'Montserrat', maxTextW * 0.85, 13 * s);
            const tw = typeof ctx.measureText === 'function' ? (ctx.measureText(topStr)?.width || 160 * s) : 160 * s;
            const lineLen = Math.max(14 * s, Math.min(72 * s, (maxTextW - tw) * 0.25)) * enterP;
            ctx.strokeStyle = withAlpha(c2, 0.72);
            ctx.lineWidth = 1.6 * s;
            ctx.beginPath();
            ctx.moveTo(-tw * 0.5 - 12 * s, topY);
            ctx.lineTo(-tw * 0.5 - 12 * s - lineLen, topY);
            ctx.moveTo(tw * 0.5 + 12 * s, topY);
            ctx.lineTo(tw * 0.5 + 12 * s + lineLen, topY);
            ctx.stroke();
            drawSafeStrokedText(ctx, topStr, 0, topY, accent, 'rgba(0,0,0,0.65)', 2.4 * s, 8 * s);
            ctx.restore();
        }

        // Hero headline
        if (heroStr) {
            ctx.save();
            ctx.globalAlpha *= textVis;
            const baseHeroPx = Math.min(144 * s, 128 * s);
            fitTextFont(ctx, heroStr, 900, baseHeroPx, fontFam, maxTextW * 0.92, 34 * s);
            let heroFill = c1;
            if (typeof ctx.createLinearGradient === 'function') {
                const hg = ctx.createLinearGradient(-maxTextW * 0.35, -30 * s, maxTextW * 0.35, 34 * s);
                hg.addColorStop(0, accent);
                hg.addColorStop(0.5, c1);
                hg.addColorStop(1, c2);
                heroFill = hg;
            }
            drawSafeStrokedText(ctx, heroStr, 0, 12 * s, heroFill, 'rgba(10,12,22,0.88)', 5.2 * s, 18 * s, withAlpha(c1, 0.75));
            ctx.restore();
        }

        // Bottom calligraphic / subtitle tagline pill
        if (botStr) {
            ctx.save();
            ctx.globalAlpha *= textVis * 0.95;
            const botY = 92 * s;
            fitTextFont(ctx, botStr, 700, 42 * s, 'Playfair Display', maxTextW * 0.86, 18 * s);
            drawSafeStrokedText(ctx, botStr, 0, botY, '#FFFFFF', withAlpha(c2, 0.75), 2.8 * s, 10 * s);
            ctx.restore();
        }

        ctx.restore();
    }

    // ─── 10 AE Compositor Engines ─────────────────────────────────────────────────────

    // 1. ae_vortex — 3D cylindrical particle swirl converging into optical centerpiece
    function renderVortexEngine(ctx, params) {
        const { cW, cH, cx, cy, s, p, tAnim, mIdx, c1, c2, accent, alpha } = params;
        const revOut = p > 0.74 ? easeInOutCubic((p - 0.74) / 0.26) : 0;
        const bgAlpha = (1 - revOut) * 0.82 * alpha;

        if (bgAlpha > 0.01 && typeof ctx.createRadialGradient === 'function') {
            ctx.save();
            ctx.globalAlpha = bgAlpha;
            const rg = ctx.createRadialGradient(cx, cy, 10 * s, cx, cy, Math.hypot(cW, cH) * 0.56);
            rg.addColorStop(0, withAlpha(c1, 0.26));
            rg.addColorStop(0.5, 'rgba(8,12,26,0.68)');
            rg.addColorStop(1, 'rgba(4,6,14,0.92)');
            ctx.fillStyle = rg;
            ctx.fillRect(0, 0, cW, cH);
            ctx.restore();
        }

        const dir = mIdx % 2 === 0 ? 1 : -1;
        const converge = easeOutCubic(Math.min(1, p * 1.45));
        const expandOut = easeInOutCubic(revOut);
        const radiusMul = lerp(1.65, 1.0, converge) + expandOut * 1.45;
        const partCount = 54;

        ctx.save();
        ctx.globalAlpha = alpha * (1 - revOut * 0.9);
        for (let i = 0; i < partCount; i++) {
            const h1 = hash01(i + mIdx * 17 + 1);
            const h2 = hash01(i * 3.1 + 7);
            const baseAng = i * ((Math.PI * 2) / partCount) * 3 + dir * tAnim * (0.9 + h1 * 1.1);
            const ringR = (95 + h1 * 340) * s * radiusMul;
            const zPerspective = 0.72 + 0.28 * Math.sin(baseAng);
            const px = cx + Math.cos(baseAng) * ringR;
            const py = cy + Math.sin(baseAng) * ringR * (0.58 + (mIdx % 3) * 0.14);
            const pSize = (3 + h2 * 7) * s * zPerspective;
            const pCol = i % 3 === 0 ? accent : (i % 2 === 0 ? c1 : c2);
            // Motion trail arc
            ctx.strokeStyle = withAlpha(pCol, 0.38 * zPerspective);
            ctx.lineWidth = Math.max(1.2, pSize * 0.45);
            ctx.beginPath();
            ctx.arc(cx, cy, Math.hypot(px - cx, py - cy), baseAng - dir * 0.18, baseAng);
            ctx.stroke();

            ctx.fillStyle = withAlpha(pCol, 0.85 * zPerspective);
            ctx.beginPath();
            ctx.arc(px, py, pSize, 0, Math.PI * 2);
            ctx.fill();
            if (i % 6 === 0) {
                drawFourPointStar(ctx, px, py, pSize * 2.1, accent);
            }
        }
        // Central glowing optical orb pulse
        if (typeof ctx.createRadialGradient === 'function') {
            const pulseR = (140 + 40 * Math.sin(tAnim * 3)) * s * (1 + expandOut * 1.6);
            const og = ctx.createRadialGradient(cx, cy - 20 * s, 0, cx, cy - 20 * s, pulseR);
            og.addColorStop(0, withAlpha(accent, 0.42 * (1 - expandOut)));
            og.addColorStop(0.5, withAlpha(c1, 0.16 * (1 - expandOut)));
            og.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = og;
            ctx.fillRect(0, 0, cW, cH);
        }
        ctx.restore();

        drawTypographyLockup(ctx, {
            ...params,
            enterP: easeOutBack(clamp01(p / 0.34)),
            exitP: revOut,
            scaleMul: lerp(0.76, 1.0, converge) * (1 + expandOut * 0.25),
            iconPos: 'top',
        });
    }

    // 2. ae_kinetic_grid — AE asymmetric matte splits + staggered motion-blur typography
    function renderKineticGridEngine(ctx, params) {
        const { cW, cH, cx, cy, s, p, mIdx, c1, c2, accent, alpha } = params;
        const bars = 4 + (mIdx % 3);
        const exitP = p > 0.70 ? easeInOutCubic((p - 0.70) / 0.30) : 0;
        const enterP = easeOutCubic(clamp01(p / 0.28));

        ctx.save();
        ctx.globalAlpha = alpha;
        const slotH = cH / bars;
        for (let i = 0; i < bars; i++) {
            const dir = i % 2 === 0 ? 1 : -1;
            const stagger = clamp01((exitP - i * 0.06) / 0.72);
            const cover = 1 - easeInOutCubic(stagger);
            if (cover <= 0.01) continue;
            const wBar = cW * cover;
            const xBar = dir > 0 ? 0 : (cW - wBar);
            const yBar = i * slotH;
            ctx.fillStyle = i % 2 === 0 ? 'rgba(9,13,26,0.92)' : withAlpha(c2, 0.88);
            ctx.fillRect(xBar, yBar, wBar, slotH + 1);
            // Edge trim stripe
            ctx.fillStyle = i % 2 === 0 ? c1 : accent;
            ctx.fillRect(dir > 0 ? wBar - 5 * s : xBar, yBar, 5 * s, slotH + 1);
        }

        // Dynamic ghost echo behind kinetic lockup
        if (enterP < 0.99 && exitP < 0.5) {
            const echoDx = (1 - enterP) * 90 * s * (mIdx % 2 === 0 ? 1 : -1);
            ctx.save();
            ctx.globalAlpha = alpha * 0.24 * (1 - exitP);
            ctx.translate(cx + echoDx, cy + 12 * s);
            fitTextFont(ctx, params.heroStr, 900, 128 * s, params.fontFam, params.maxTextW * 0.92, 34 * s);
            ctx.fillStyle = c2;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            if (typeof ctx.fillText === 'function') ctx.fillText(params.heroStr, 0, 0);
            ctx.restore();
        }
        ctx.restore();

        drawTypographyLockup(ctx, {
            ...params,
            enterP,
            exitP,
            motionShiftX: (1 - enterP) * -48 * s * (mIdx % 2 === 0 ? 1 : -1),
            iconPos: 'top',
        });
    }

    // 3. ae_anamorphic_flare — Hollywood wide horizontal streak + hexagonal iris ghosts
    function renderAnamorphicFlareEngine(ctx, params) {
        const { cW, cH, cx, cy, s, p, mIdx, c1, c2, accent, alpha } = params;
        const exitP = p > 0.72 ? easeInOutCubic((p - 0.72) / 0.28) : 0;
        const sweepX = lerp(-cW * 0.2, cW * 1.2, easeInOutCubic(clamp01(p * 1.1)));
        const bgVis = (1 - exitP) * 0.76 * alpha;

        if (bgVis > 0.01) {
            ctx.save();
            ctx.globalAlpha = bgVis;
            ctx.fillStyle = '#060913';
            ctx.fillRect(0, 0, cW, cH);
            ctx.restore();
        }

        ctx.save();
        ctx.globalAlpha = alpha * (1 - exitP);
        // Horizontal anamorphic flare streak
        if (typeof ctx.createLinearGradient === 'function') {
            const bandH = (44 + 28 * Math.sin(p * Math.PI)) * s;
            const fg = ctx.createLinearGradient(0, cy - bandH, 0, cy + bandH);
            fg.addColorStop(0, 'rgba(0,0,0,0)');
            fg.addColorStop(0.5, withAlpha(c1, 0.72));
            fg.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = fg;
            ctx.fillRect(0, cy - bandH, cW, bandH * 2);

            ctx.fillStyle = withAlpha(accent, 0.85);
            ctx.fillRect(0, cy - 2.5 * s, cW, 5 * s);
        }

        // Hexagonal optical iris ghosts along axis
        for (let i = -3; i <= 3; i++) {
            const gx = cx + (sweepX - cx) * (i * 0.35);
            const gy = cy + i * (18 + (mIdx % 3) * 8) * s;
            const gr = (24 + Math.abs(i) * 14) * s;
            ctx.fillStyle = withAlpha(i % 2 === 0 ? c2 : c1, 0.22);
            ctx.strokeStyle = withAlpha(accent, 0.42);
            ctx.lineWidth = 1.4 * s;
            ctx.beginPath();
            for (let k = 0; k < 6; k++) {
                const a = (k * Math.PI) / 3;
                const vx = gx + Math.cos(a) * gr;
                const vy = gy + Math.sin(a) * gr;
                if (k === 0) ctx.moveTo(vx, vy);
                else ctx.lineTo(vx, vy);
            }
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        }
        drawFourPointStar(ctx, sweepX, cy, 42 * s, accent);
        ctx.restore();

        drawTypographyLockup(ctx, {
            ...params,
            enterP: easeOutCubic(clamp01(p / 0.32)),
            exitP,
            iconPos: 'top',
        });
    }

    // 4. ae_prism_shatter — Faceted diamond/triangular crystal shards revealing footage
    function renderPrismShatterEngine(ctx, params) {
        const { cW, cH, cx, cy, s, p, mIdx, c1, c2, accent, alpha } = params;
        const exitP = p > 0.68 ? easeInOutCubic((p - 0.68) / 0.32) : 0;
        const cols = 4;
        const rows = 5;
        const cellW = cW / cols;
        const cellH = cH / rows;

        ctx.save();
        ctx.globalAlpha = alpha;
        for (let r = 0; r < rows; r++) {
            for (let col = 0; col < cols; col++) {
                const idx = r * cols + col;
                const dist = Math.hypot((col + 0.5) / cols - 0.5, (r + 0.5) / rows - 0.5);
                const shardExit = easeOutCubic(clamp01((p - 0.52 - dist * 0.25) / 0.38));
                const shardScale = Math.max(0, 1 - shardExit);
                if (shardScale <= 0.02) continue;

                const px = col * cellW + cellW * 0.5;
                const py = r * cellH + cellH * 0.5;
                ctx.save();
                ctx.translate(px, py);
                ctx.rotate(shardExit * (idx % 2 === 0 ? 0.55 : -0.55));
                ctx.scale(shardScale, shardScale);

                const colFill = idx % 3 === 0 ? withAlpha(c1, 0.84) : (idx % 2 === 0 ? withAlpha(c2, 0.82) : 'rgba(12,18,36,0.90)');
                ctx.fillStyle = colFill;
                ctx.strokeStyle = withAlpha(accent, 0.72);
                ctx.lineWidth = 2 * s;
                ctx.beginPath();
                if ((idx + mIdx) % 2 === 0) {
                    ctx.moveTo(-cellW * 0.52, -cellH * 0.52);
                    ctx.lineTo(cellW * 0.52, -cellH * 0.32);
                    ctx.lineTo(cellW * 0.38, cellH * 0.52);
                    ctx.lineTo(-cellW * 0.48, cellH * 0.42);
                } else {
                    ctx.moveTo(0, -cellH * 0.54);
                    ctx.lineTo(cellW * 0.54, 0);
                    ctx.lineTo(0, cellH * 0.54);
                    ctx.lineTo(-cellW * 0.54, 0);
                }
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
                ctx.restore();
            }
        }
        ctx.restore();

        drawTypographyLockup(ctx, {
            ...params,
            enterP: easeOutBack(clamp01(p / 0.30)),
            exitP,
            iconPos: 'top',
        });
    }

    // 5. ae_cinema_matte — 35mm cinema letterbox + gate weave + sprocket perforations + film burn
    function renderCinemaMatteEngine(ctx, params) {
        const { cW, cH, cx, cy, s, p, tAnim, mIdx, c1, c2, accent, alpha } = params;
        const exitP = p > 0.72 ? easeInOutCubic((p - 0.72) / 0.28) : 0;
        const openBars = exitP;

        ctx.save();
        ctx.globalAlpha = alpha * (1 - exitP * 0.85);
        // Dark cinema body + 2.39:1 matte opening
        const matteH = cH * lerp(0.50, 0.0, openBars);
        ctx.fillStyle = '#07090F';
        ctx.fillRect(0, 0, cW, matteH);
        ctx.fillRect(0, cH - matteH, cW, matteH);

        // Film sprocket holes along left & right edges
        const stripW = 34 * s;
        ctx.fillStyle = withAlpha(c1, 0.34);
        const scrollOff = (tAnim * 180 * s) % (46 * s);
        for (let py = -46 * s + scrollOff; py < cH; py += 46 * s) {
            roundRectPath(ctx, 8 * s, py, stripW - 12 * s, 24 * s, 4 * s);
            ctx.fill();
            roundRectPath(ctx, cW - stripW + 4 * s, py, stripW - 12 * s, 24 * s, 4 * s);
            ctx.fill();
        }

        // Warm amber/crimson edge halation glow wash
        if (typeof ctx.createRadialGradient === 'function') {
            const burnA = (0.35 + 0.25 * Math.sin(p * Math.PI)) * (1 - exitP * 0.6);
            const fg = ctx.createRadialGradient(cW * (mIdx % 2 === 0 ? 0.15 : 0.85), cH * 0.22, 0, cW * 0.5, cH * 0.5, cW * 0.85);
            fg.addColorStop(0, withAlpha(c2, burnA));
            fg.addColorStop(0.55, withAlpha(c1, burnA * 0.45));
            fg.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = fg;
            ctx.fillRect(0, 0, cW, cH);
        }
        ctx.restore();

        const gateJitX = Math.sin(tAnim * 21) * 1.4 * s * (1 - exitP);
        const gateJitY = Math.cos(tAnim * 17) * 1.2 * s * (1 - exitP);
        drawTypographyLockup(ctx, {
            ...params,
            motionShiftX: gateJitX,
            motionShiftY: gateJitY,
            enterP: easeOutCubic(clamp01(p / 0.32)),
            exitP,
            iconPos: 'top',
        });
    }

    // 6. ae_card_flip_3d — 3D perspective card flip & velvet ribbon untie
    function renderCardFlipEngine(ctx, params) {
        const { cW, cH, cx, cy, s, p, mIdx, c1, c2, accent, alpha } = params;
        const flipOut = p > 0.66 ? easeInOutCubic((p - 0.66) / 0.34) : 0;
        const enterScale = easeOutBack(clamp01(p / 0.34));
        const angle = flipOut * (Math.PI * 0.52);
        const flipCos = Math.max(0, Math.cos(angle));
        if (flipCos <= 0.02) return;

        const cardW = Math.min(cW * 0.78, 700 * s);
        const cardH = Math.min(cH * 0.54, 920 * s);
        const tilt = (1 - enterScale) * 0.14 * (mIdx % 2 === 0 ? 1 : -1);

        ctx.save();
        ctx.globalAlpha = alpha * Math.min(1, flipCos * 1.6);
        ctx.translate(cx, cy);
        ctx.rotate(tilt);
        ctx.scale(enterScale * (mIdx % 2 === 0 ? flipCos : 1), enterScale * (mIdx % 2 === 1 ? flipCos : 1));

        // Drop shadow
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        roundRectPath(ctx, -cardW * 0.5 + 14 * s, -cardH * 0.5 + 18 * s, cardW, cardH, 28 * s);
        ctx.fill();

        // Rich festive card plate
        ctx.fillStyle = withAlpha(c1, 0.94);
        ctx.strokeStyle = c2;
        ctx.lineWidth = 4 * s;
        roundRectPath(ctx, -cardW * 0.5, -cardH * 0.5, cardW, cardH, 28 * s);
        ctx.fill();
        ctx.stroke();

        // Inner double foil frame
        ctx.strokeStyle = withAlpha(accent, 0.78);
        ctx.lineWidth = 1.8 * s;
        roundRectPath(ctx, -cardW * 0.5 + 18 * s, -cardH * 0.5 + 18 * s, cardW - 36 * s, cardH - 36 * s, 18 * s);
        ctx.stroke();

        // Velvet ribbon cross-wrap that slides/shrinks off before flip
        const ribVis = Math.max(0, 1 - easeOutCubic(clamp01((p - 0.35) / 0.28)));
        if (ribVis > 0.02) {
            ctx.fillStyle = withAlpha(c2, 0.88 * ribVis);
            ctx.fillRect(-16 * s, -cardH * 0.5, 32 * s, cardH);
            ctx.fillRect(-cardW * 0.5, -16 * s, cardW, 32 * s);
        }
        ctx.restore();

        drawTypographyLockup(ctx, {
            ...params,
            enterP: clamp01(p / 0.30),
            exitP: flipOut,
            scaleMul: enterScale * Math.max(0.45, flipCos),
            iconPos: 'top',
        });
    }

    // 7. ae_gold_ink_brush — Liquid gold/crimson ink sweeps & botanical vine curls
    function renderGoldInkBrushEngine(ctx, params) {
        const { cW, cH, cx, cy, s, p, mIdx, c1, c2, accent, alpha } = params;
        const exitP = p > 0.72 ? easeInOutCubic((p - 0.72) / 0.28) : 0;
        const drawProg = easeOutCubic(clamp01(p / 0.58));

        ctx.save();
        ctx.globalAlpha = alpha * (1 - exitP);
        // Translucent dark silk wash so ink gleams
        ctx.fillStyle = `rgba(6, 10, 20, ${(0.76 * (1 - exitP)).toFixed(3)})`;
        ctx.fillRect(0, 0, cW, cH);

        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        const strokes = 5;
        for (let i = 0; i < strokes; i++) {
            const stProg = clamp01((drawProg - i * 0.08) / 0.65);
            if (stProg <= 0.01) continue;
            const yBand = cy + (i - 2) * 145 * s;
            const dir = (i + mIdx) % 2 === 0 ? 1 : -1;
            const xStart = dir > 0 ? -40 * s : cW + 40 * s;
            const xEnd = xStart + dir * (cW + 80 * s) * stProg;
            ctx.strokeStyle = i % 2 === 0 ? withAlpha(c1, 0.78) : withAlpha(c2, 0.72);
            ctx.lineWidth = (42 - i * 4) * s * (1 - exitP * 0.6);
            ctx.beginPath();
            ctx.moveTo(xStart, yBand);
            ctx.quadraticCurveTo(cx, yBand + Math.sin(i + mIdx) * 90 * s, xEnd, yBand - dir * 28 * s);
            ctx.stroke();

            // Sparkle tip at leading brush edge
            drawFourPointStar(ctx, xEnd, yBand - dir * 28 * s * stProg, 16 * s, accent);
        }
        ctx.restore();

        drawTypographyLockup(ctx, {
            ...params,
            enterP: easeOutCubic(clamp01(p / 0.34)),
            exitP,
            iconPos: 'top',
        });
    }

    // 8. ae_holo_hud — Tech holographic reticle scanner & precision ring telemetry
    function renderHoloHudEngine(ctx, params) {
        const { cW, cH, cx, cy, s, p, tAnim, mIdx, c1, c2, accent, alpha } = params;
        const exitP = p > 0.74 ? easeInOutCubic((p - 0.74) / 0.26) : 0;
        const rotSpeed = (mIdx % 2 === 0 ? 1 : -1) * tAnim;

        ctx.save();
        ctx.globalAlpha = alpha * (1 - exitP);
        ctx.fillStyle = `rgba(4, 10, 22, ${(0.72 * (1 - exitP)).toFixed(3)})`;
        ctx.fillRect(0, 0, cW, cH);

        // Scanline sweep across screen
        const scanY = (p * cH * 1.4) % cH;
        ctx.fillStyle = withAlpha(c1, 0.22);
        ctx.fillRect(0, scanY - 12 * s, cW, 24 * s);
        ctx.fillStyle = withAlpha(accent, 0.68);
        ctx.fillRect(0, scanY - 1.5 * s, cW, 3 * s);

        // Concentric segmented radar rings
        const ringRadii = [195 * s, 260 * s, 328 * s];
        ringRadii.forEach((r, ri) => {
            ctx.save();
            ctx.translate(cx, cy - 20 * s);
            ctx.rotate(rotSpeed * (ri % 2 === 0 ? 0.65 : -0.85));
            ctx.strokeStyle = ri === 1 ? withAlpha(c2, 0.8) : withAlpha(c1, 0.65);
            ctx.lineWidth = (ri === 0 ? 3 : 2) * s;
            const segs = 4 + ri * 2;
            const step = (Math.PI * 2) / segs;
            for (let k = 0; k < segs; k++) {
                ctx.beginPath();
                ctx.arc(0, 0, r * (1 + exitP * 0.6), k * step + 0.08, k * step + step * 0.62);
                ctx.stroke();
            }
            ctx.restore();
        });

        // Corner targeting brackets
        const m = 44 * s;
        const arm = 54 * s;
        ctx.strokeStyle = withAlpha(accent, 0.88);
        ctx.lineWidth = 3 * s;
        for (const [bx, by, sx, sy] of [
            [m, m, 1, 1], [cW - m, m, -1, 1], [m, cH - m, 1, -1], [cW - m, cH - m, -1, -1],
        ]) {
            ctx.beginPath();
            ctx.moveTo(bx + sx * arm, by);
            ctx.lineTo(bx, by);
            ctx.lineTo(bx, by + sy * arm);
            ctx.stroke();
        }
        ctx.restore();

        drawTypographyLockup(ctx, {
            ...params,
            enterP: easeOutCubic(clamp01(p / 0.25)),
            exitP,
            iconPos: 'top',
        });
    }

    // 9. ae_snow_tunnel — Multi-plane Z-depth zooming arches + radial snow streaks
    function renderSnowTunnelEngine(ctx, params) {
        const { cW, cH, cx, cy, s, p, tAnim, mIdx, c1, c2, accent, alpha } = params;
        const exitP = p > 0.74 ? easeInOutCubic((p - 0.74) / 0.26) : 0;

        ctx.save();
        ctx.globalAlpha = alpha * (1 - exitP);
        ctx.fillStyle = `rgba(6, 13, 28, ${(0.78 * (1 - exitP)).toFixed(3)})`;
        ctx.fillRect(0, 0, cW, cH);

        // Zooming arched tunnel frames
        const archCount = 5;
        for (let i = 0; i < archCount; i++) {
            const zProg = ((p * 1.4 + i / archCount) % 1);
            const zoom = Math.pow(zProg, 1.8) * 2.4;
            const fw = Math.min(cW, cH) * 0.65 * zoom;
            const fh = fw * 1.32;
            const fadeArch = Math.sin(zProg * Math.PI);
            if (fadeArch <= 0.02) continue;

            ctx.strokeStyle = i % 2 === 0 ? withAlpha(c1, 0.75 * fadeArch) : withAlpha(c2, 0.68 * fadeArch);
            ctx.lineWidth = Math.max(2, 6 * zoom) * s;
            roundRectPath(ctx, cx - fw * 0.5, cy - fh * 0.5, fw, fh, fw * (mIdx % 2 === 0 ? 0.5 : 0.14));
            ctx.stroke();
        }

        // Radial perspective snow streaks flying past virtual lens
        const flakeN = 48;
        for (let i = 0; i < flakeN; i++) {
            const ang = hash01(i * 11.3 + mIdx) * Math.PI * 2;
            const phase = ((tAnim * 0.9 + hash01(i * 5.7)) % 1);
            const r0 = phase * Math.hypot(cW, cH) * 0.62;
            const r1 = Math.min(Math.hypot(cW, cH) * 0.7, r0 + (18 + phase * 48) * s);
            ctx.strokeStyle = withAlpha(i % 4 === 0 ? accent : '#FFFFFF', (0.35 + phase * 0.55));
            ctx.lineWidth = (1.5 + phase * 3.5) * s;
            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
            ctx.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
            ctx.stroke();
        }
        ctx.restore();

        drawTypographyLockup(ctx, {
            ...params,
            enterP: easeOutCubic(clamp01(p / 0.30)),
            exitP,
            scaleMul: lerp(0.84, 1.08, p),
            iconPos: 'top',
        });
    }

    // 10. ae_scrapbook_stopmotion — 12fps tactile paper cutout waves & stitched embroidery border
    function renderScrapbookEngine(ctx, params) {
        const { cW, cH, cx, cy, s, p, mIdx, c1, c2, accent, alpha } = params;
        // Quantize to ~12fps stop-motion posterize-time rhythm!
        const posterizedP = Math.round(p * 32) / 32;
        const exitP = posterizedP > 0.70 ? easeInOutCubic((posterizedP - 0.70) / 0.30) : 0;
        const stepTick = Math.floor(posterizedP * 16);
        const jitterRot = (hash01(stepTick + mIdx * 3) - 0.5) * 0.028;

        ctx.save();
        ctx.globalAlpha = alpha * (1 - exitP * 0.85);
        // Split craft cardstock halves sliding horizontally with crimped scallop edge
        const halfSplit = exitP * (cW * 0.58);
        for (const side of [-1, 1]) {
            ctx.save();
            const baseX = side < 0 ? -halfSplit : (cW * 0.5 + halfSplit);
            ctx.fillStyle = side < 0 ? withAlpha(c1, 0.94) : withAlpha(c2, 0.94);
            ctx.fillRect(baseX, 0, cW * 0.52, cH);

            // Stitched gold dash craft seam
            ctx.strokeStyle = accent;
            ctx.lineWidth = 3 * s;
            if (typeof ctx.setLineDash === 'function') ctx.setLineDash([12 * s, 9 * s]);
            const seamX = side < 0 ? (baseX + cW * 0.50 - 18 * s) : (baseX + 18 * s);
            ctx.beginPath();
            ctx.moveTo(seamX, 24 * s);
            ctx.lineTo(seamX, cH - 24 * s);
            ctx.stroke();
            if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
            ctx.restore();
        }
        ctx.restore();

        // Central tactile badge card
        const cardVis = 1 - exitP;
        if (cardVis > 0.02) {
            ctx.save();
            ctx.globalAlpha = alpha * cardVis;
            ctx.translate(cx, cy);
            ctx.rotate(jitterRot);
            const bw = Math.min(cW * 0.80, 680 * s);
            const bh = 460 * s;
            ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
            ctx.strokeStyle = accent;
            ctx.lineWidth = 4 * s;
            roundRectPath(ctx, -bw * 0.5, -bh * 0.5, bw, bh, 32 * s);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
        }

        drawTypographyLockup(ctx, {
            ...params,
            enterP: easeOutBack(clamp01(posterizedP / 0.28)),
            exitP,
            iconPos: 'top',
        });
    }

    const ENGINE_RENDERERS = {
        ae_vortex: renderVortexEngine,
        ae_kinetic_grid: renderKineticGridEngine,
        ae_anamorphic_flare: renderAnamorphicFlareEngine,
        ae_prism_shatter: renderPrismShatterEngine,
        ae_cinema_matte: renderCinemaMatteEngine,
        ae_card_flip_3d: renderCardFlipEngine,
        ae_gold_ink_brush: renderGoldInkBrushEngine,
        ae_holo_hud: renderHoloHudEngine,
        ae_snow_tunnel: renderSnowTunnelEngine,
        ae_scrapbook_stopmotion: renderScrapbookEngine,
    };

    function drawXmasAeIntroOverlay(
        ctx,
        ov,
        currentTime,
        start,
        end,
        dur,
        rawElapsed,
        isSnapshotPausedAtZero,
        baseOpacity,
        unitScale,
        canvasW,
        canvasH,
        helpers = {}
    ) {
        if (!ctx || !ov) return false;
        const spec = XMAS_AE_SPEC_MAP[ov.intro_style];
        if (!spec) return false;

        const cW = Number(canvasW) > 10 ? Number(canvasW) : 1080;
        const cH = Number(canvasH) > 10 ? Number(canvasH) : 1920;
        const s = Math.max(0.32, Number(unitScale) || (Math.min(cW, cH) / 1080));
        const cx = cW * 0.5 + (Number(ov.intro_offset_x) || 0) * (cW / 1080);
        const cy = cH * 0.48 + (Number(ov.intro_offset_y) || 0) * (cH / 1920);
        const safeDur = Math.max(0.5, Number(dur) || Number(spec.dur) || 3.0);
        const p = isSnapshotPausedAtZero ? 0.45 : clamp01(rawElapsed / safeDur);
        const tAnim = isSnapshotPausedAtZero ? (safeDur * 0.45) : Math.max(0, Number(rawElapsed) || 0);

        if (!isSnapshotPausedAtZero && rawElapsed >= safeDur) return true;

        const c1 = (ov.intro_center_color && ov.intro_center_color.startsWith('#'))
            ? ov.intro_center_color
            : ((ov.intro_color1 && ov.intro_color1.startsWith('#')) ? ov.intro_color1 : spec.c1);
        const c2 = (ov.intro_bottom_color && ov.intro_bottom_color.startsWith('#') && ov.intro_bottom_color !== '#FFFFFF')
            ? ov.intro_bottom_color
            : ((ov.intro_color2 && ov.intro_color2.startsWith('#')) ? ov.intro_color2 : spec.c2);
        const accent = (ov.intro_tail_color && ov.intro_tail_color.startsWith('#')) ? ov.intro_tail_color : spec.accent;
        const fontFam = ov.intro_center_font_family || spec.fontFam || 'Cinzel';
        const drawIconFn = helpers.drawHolidayStickerIcon
            || (typeof window !== 'undefined' && typeof window.drawHolidayStickerIcon === 'function' ? window.drawHolidayStickerIcon : null);

        const { topStr, heroStr, botStr } = resolveDynamicHeroStrings(
            ov, spec, safeDur, rawElapsed, isSnapshotPausedAtZero, helpers
        );

        const engineFn = ENGINE_RENDERERS[spec.engine] || renderVortexEngine;
        engineFn(ctx, {
            cW,
            cH,
            cx,
            cy,
            s,
            p,
            tAnim,
            mIdx: spec.motionIdx || 0,
            maxTextW: cW * 0.88,
            topStr,
            heroStr,
            botStr,
            fontFam,
            c1,
            c2,
            accent,
            alpha: clamp01(baseOpacity),
            drawIconFn,
            iconId: spec.iconId,
        });
        return true;
    }

    const api = {
        XMAS_AE_INTRO_PRESETS,
        XMAS_AE_SPEC_MAP,
        RAW_AE_XMAS_SPECS,
        drawXmasAeIntroOverlay,
    };

    if (typeof window !== 'undefined') {
        window.XMAS_AE_INTRO_PRESETS = XMAS_AE_INTRO_PRESETS;
        window.drawXmasAeIntroOverlay = drawXmasAeIntroOverlay;
        window.ReelsXmasAeIntros = api;
    }
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})();
