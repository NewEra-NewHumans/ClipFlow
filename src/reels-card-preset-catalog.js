// ═══════════════════════════════════════════════════════════════════════════
// 🃏 VideoKit 卡片与小话专属预设目录 & 全屏可视化图库 (ReelsCardPresetCatalog)
// 统一收编：
//   - 💬 爆款小话卡片 (BUILTIN_XIAOHUA_PRESETS, 18款)
//   - 🙏 精调祷告词卡片 (BUILTIN_REELS_PRAYER_PRESETS, 15款)
//   - 📚 团队平铺祈祷模板 / 经典卡片 / 菲律宾 / 圣诞 / 笔刷 (REELS_BUILTIN_OVERLAY_GROUP_PRESETS 中全部非滚动卡片, 78款)
//   - 💾 我的自定义卡片模板 & 非滚动覆层组预设 + ⭐ 收藏与自定义收藏夹
// ═══════════════════════════════════════════════════════════════════════════
(function (root) {
    'use strict';

    const FAV_STORAGE_KEY = 'reels_card_preset_favorites_v1';
    const FAV_FOLDERS_STORAGE_KEY = 'reels_card_preset_fav_folders_v1';

    const CATEGORY_META = [
        { id: 'all', label: '🃏 全部卡片与小话' },
        { id: 'xiaohua', label: '💬 爆款小话卡片' },
        { id: 'prayer', label: '🙏 祷告词卡片' },
        { id: 'team_flat', label: '📚 团队平铺祈祷' },
        { id: 'christmas', label: '🎄 圣诞大爆贴' },
        { id: 'ph', label: '🇵🇭 菲律宾效果' },
        { id: 'brush', label: '🎨 笔刷 / 纸张' },
        { id: 'custom', label: '💾 我的模板' },
    ];

    const CATEGORY_LABEL_MAP = {
        xiaohua: '💬 爆款小话',
        prayer: '🙏 祷告词卡',
        team_flat: '📚 团队平铺',
        christmas: '🎄 圣诞大爆贴',
        ph: '🇵🇭 菲律宾',
        brush: '🎨 笔刷/纸张',
        custom: '💾 我的模板',
    };

    function _escHtml(str) {
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function _clone(obj) {
        try { return JSON.parse(JSON.stringify(obj)); } catch (_) { return obj; }
    }

    function _sanitizeCardLayer(rawLayer) {
        if (!rawLayer || typeof rawLayer !== 'object') return null;
        const layer = _clone(rawLayer);
        // 统一剥离旧双分支隐藏标记，使之在「🃏 卡片与小话」主栏中完全可编辑、可同步、可导出
        delete layer._branch_kind;
        delete layer._allOverlays;
        if (!layer.type) layer.type = 'textcard';
        return layer;
    }

    function _hasScrollLayer(layers) {
        return Array.isArray(layers) && layers.some(l => l && l.type === 'scroll');
    }

    function _extractPrimaryTextCard(layers) {
        if (!Array.isArray(layers)) return null;
        return layers.find(l => l && l.type === 'textcard') || layers.find(l => l && l.type === 'text') || layers[0] || null;
    }

    function _detectThemes(name, layers, metaCat = '') {
        const themes = new Set();
        const text = `${name || ''} ${metaCat || ''}`;
        if (/圣诞|平安夜|雪人|驯鹿|姜饼|拐杖糖|冬青|xmas|christmas|santa|holly/i.test(text)) themes.add('christmas');
        if (/2027|2026|跨年|新年|烟花|nye/i.test(text)) themes.add('newyear');
        if (/菲律宾|🇵🇭|\bPH-\d+/i.test(text) || layers.some(l => l?.ph_card_deco && l.ph_card_deco !== 'none')) themes.add('ph');
        if (/笔刷|水彩|画笔|剪报|羊皮|宣纸|牛皮纸/i.test(text) || layers.some(l => l && (l.title_bg_brush || l.body_bg_brush || l.card_brush || l.box_brush))) themes.add('brush');
        if (/连体|胶囊|贴条|行内|inline/i.test(text) || layers.some(l => l && (l.body_bg_mode === 'inline-joined' || l.body_bg_mode === 'inline' || l.title_bg_mode === 'inline-joined'))) themes.add('capsule');
        if (/磨砂|玻璃|glass|blur/i.test(text) || layers.some(l => l && l.card_blur_enabled)) themes.add('glass');
        if (/团队平铺/i.test(text) || layers.some(l => l?._teamTemplateMeta)) themes.add('team_flat');
        return Array.from(themes);
    }

    function _classifyBuiltinOverlay(name, presetData, layers) {
        const metaCat = String(presetData?.meta?.category || presetData?.category || '');
        const n = String(name || '');
        if (n.includes('团队平铺') || metaCat.includes('团队平铺') || layers.some(l => l?._teamTemplateMeta)) {
            return 'team_flat';
        }
        if (n.includes('🇵🇭') || /^PH-\d+/i.test(n) || metaCat.includes('菲律宾')) {
            return 'ph';
        }
        if (/圣诞|平安夜|圣诞节|xmas|christmas/i.test(`${n} ${metaCat}`)) {
            return 'christmas';
        }
        if (/笔刷|水彩|画笔/i.test(`${n} ${metaCat}`) || layers.some(l => l && (l.title_bg_brush || l.body_bg_brush || l.card_brush))) {
            return 'brush';
        }
        if (/小话|短句|金句/i.test(n)) {
            return 'xiaohua';
        }
        return 'prayer';
    }

    function _readFavoritesSet() {
        try {
            const raw = JSON.parse(localStorage.getItem(FAV_STORAGE_KEY) || '[]');
            return new Set(Array.isArray(raw) ? raw.map(String) : []);
        } catch (_) {
            return new Set();
        }
    }

    function _writeFavoritesSet(set) {
        try { localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify([...set])); } catch (_) {}
    }

    function _readFavFolders() {
        try {
            const raw = JSON.parse(localStorage.getItem(FAV_FOLDERS_STORAGE_KEY) || '[]');
            if (!Array.isArray(raw)) return [];
            return raw
                .filter(f => f && typeof f === 'object' && f.id && f.name)
                .map(f => ({
                    id: String(f.id),
                    name: String(f.name).trim(),
                    keys: Array.isArray(f.keys) ? [...new Set(f.keys.map(String))] : [],
                }));
        } catch (_) {
            return [];
        }
    }

    function _writeFavFolders(folders) {
        try { localStorage.setItem(FAV_FOLDERS_STORAGE_KEY, JSON.stringify(folders)); } catch (_) {}
    }

    function getAllItems() {
        const items = [];
        const seenNames = new Set();

        // 1. 💬 爆款小话卡片 (BUILTIN_XIAOHUA_PRESETS)
        const xhSrc = (typeof root !== 'undefined' && root.BUILTIN_XIAOHUA_PRESETS) || {};
        let xhIdx = 1;
        for (const [name, cfg] of Object.entries(xhSrc)) {
            if (!cfg || typeof cfg !== 'object') continue;
            const layer = _sanitizeCardLayer(cfg);
            if (!layer || layer.type === 'scroll') continue;
            const layers = [layer];
            const themes = _detectThemes(name, layers, '小话');
            items.push({
                key: `xh::${name}`,
                source: 'xiaohua',
                rawName: name,
                title: name,
                code: `XH-${String(xhIdx++).padStart(2, '0')}`,
                category: 'xiaohua',
                categoryLabel: CATEGORY_LABEL_MAP.xiaohua,
                themes,
                fontFamily: layer.body_font_family || layer.title_font_family || 'Inter',
                layers,
                isCustom: false,
            });
            seenNames.add(name);
        }

        // 2. 🙏 精调祷告词卡片 (BUILTIN_REELS_PRAYER_PRESETS)
        const prSrc = (typeof root !== 'undefined' && root.BUILTIN_REELS_PRAYER_PRESETS) || {};
        let prIdx = 1;
        for (const [name, cfg] of Object.entries(prSrc)) {
            if (!cfg || typeof cfg !== 'object') continue;
            const layer = _sanitizeCardLayer(cfg);
            if (!layer || layer.type === 'scroll') continue;
            const layers = [layer];
            const themes = _detectThemes(name, layers, '祷告卡片');
            let cat = 'prayer';
            if (themes.includes('ph')) cat = 'ph';
            else if (themes.includes('christmas')) cat = 'christmas';
            items.push({
                key: `pr::${name}`,
                source: 'prayer',
                rawName: name,
                title: name,
                code: `PR-${String(prIdx++).padStart(2, '0')}`,
                category: cat,
                categoryLabel: CATEGORY_LABEL_MAP[cat] || CATEGORY_LABEL_MAP.prayer,
                themes: [...new Set(['prayer', ...themes])],
                fontFamily: layer.title_font_family || layer.body_font_family || 'Crimson Pro',
                layers,
                isCustom: false,
            });
            seenNames.add(name);
        }

        // 3. 🃏 内置卡片 / 团队平铺 / 菲律宾 / 圣诞 / 艺术笔刷 (REELS_BUILTIN_OVERLAY_GROUP_PRESETS 非滚动项)
        const ovBuiltins = (typeof root !== 'undefined' && root.REELS_BUILTIN_OVERLAY_GROUP_PRESETS) || {};
        let ovIdx = 1;
        let tmIdx = 1;
        for (const [name, data] of Object.entries(ovBuiltins)) {
            if (seenNames.has(name)) continue;
            const rawLayers = Array.isArray(data) ? data : (Array.isArray(data?.layers) ? data.layers : []);
            if (!rawLayers.length || _hasScrollLayer(rawLayers)) continue;
            const layers = rawLayers.map(_sanitizeCardLayer).filter(Boolean);
            if (!layers.length) continue;
            // 至少包含一个文本/卡片/纯色蒙版，排除纯图片空壳
            if (!layers.some(l => l.type === 'textcard' || l.type === 'text' || l.type === 'solid_mask')) continue;
            const cat = _classifyBuiltinOverlay(name, data, layers);
            const themes = _detectThemes(name, layers, data?.meta?.category || data?.category || '');
            const primary = _extractPrimaryTextCard(layers);
            const code = cat === 'team_flat'
                ? `TM-${String(tmIdx++).padStart(2, '0')}`
                : `CD-${String(ovIdx++).padStart(2, '0')}`;
            items.push({
                key: `ov::${name}`,
                source: 'builtin_overlay',
                rawName: name,
                title: name,
                code,
                category: cat,
                categoryLabel: CATEGORY_LABEL_MAP[cat] || CATEGORY_LABEL_MAP.prayer,
                themes,
                fontFamily: primary?.body_font_family || primary?.title_font_family || primary?.font_family || 'Lora',
                layers,
                isCustom: false,
            });
            seenNames.add(name);
        }

        // 4. 💾 用户自定义卡片模板 (reels_card_templates 为主，兼收旧版 reels_textcard_templates)
        let myIdx = 1;
        try {
            const legacyTpls = JSON.parse(localStorage.getItem('reels_textcard_templates') || '{}');
            const primaryTpls = JSON.parse(localStorage.getItem('reels_card_templates') || '{}');
            const savedCardTpls = Object.assign(
                {},
                (legacyTpls && typeof legacyTpls === 'object' && !Array.isArray(legacyTpls)) ? legacyTpls : {},
                (primaryTpls && typeof primaryTpls === 'object' && !Array.isArray(primaryTpls)) ? primaryTpls : {}
            );
            for (const [name, styleObj] of Object.entries(savedCardTpls)) {
                if (!styleObj || typeof styleObj !== 'object') continue;
                const base = (typeof root !== 'undefined' && typeof root.ReelsOverlay?.createTextCardOverlay === 'function')
                    ? root.ReelsOverlay.createTextCardOverlay({})
                    : { type: 'textcard' };
                const layer = _sanitizeCardLayer(Object.assign(base, styleObj, {
                    type: 'textcard',
                    title_text: styleObj.title_text ?? 'DAILY PRAYER',
                    body_text: styleObj.body_text ?? 'Lord, bless this home with peace and grace today. Amen.',
                    footer_text: styleObj.footer_text ?? '',
                }));
                items.push({
                    key: `tpl::${name}`,
                    source: 'card_tpl',
                    rawName: name,
                    title: name,
                    code: `MY-${String(myIdx++).padStart(2, '0')}`,
                    category: 'custom',
                    categoryLabel: CATEGORY_LABEL_MAP.custom,
                    themes: _detectThemes(name, [layer], '自定义'),
                    fontFamily: layer.body_font_family || layer.title_font_family || 'Crimson Pro',
                    layers: [layer],
                    isCustom: true,
                });
            }
        } catch (_) {}

        // 5. 💾 用户自定义非滚动覆层组预设 (reels_overlay_group_presets 中不在内置里的非滚动项)
        try {
            const savedGroups = JSON.parse(localStorage.getItem('reels_overlay_group_presets') || '{}');
            if (savedGroups && typeof savedGroups === 'object') {
                for (const [name, data] of Object.entries(savedGroups)) {
                    if (ovBuiltins[name]) continue;
                    const rawLayers = Array.isArray(data) ? data : (Array.isArray(data?.layers) ? data.layers : []);
                    if (!rawLayers.length || _hasScrollLayer(rawLayers)) continue;
                    const layers = rawLayers.map(_sanitizeCardLayer).filter(Boolean);
                    if (!layers.some(l => l.type === 'textcard' || l.type === 'text' || l.type === 'solid_mask')) continue;
                    const primary = _extractPrimaryTextCard(layers);
                    items.push({
                        key: `custom::${name}`,
                        source: 'custom_group',
                        rawName: name,
                        title: name,
                        code: `MY-${String(myIdx++).padStart(2, '0')}`,
                        category: 'custom',
                        categoryLabel: CATEGORY_LABEL_MAP.custom,
                        themes: _detectThemes(name, layers, data?.meta?.category || ''),
                        fontFamily: primary?.body_font_family || primary?.title_font_family || primary?.font_family || 'Lora',
                        layers,
                        isCustom: true,
                    });
                }
            }
        } catch (_) {}

        return items;
    }

    function getItemByKey(key) {
        if (!key) return null;
        const k = String(key);
        const all = getAllItems();
        return all.find(it => it.key === k || it.rawName === k || it.code.toLowerCase() === k.toLowerCase()) || null;
    }

    function findBestMatch(query = '', preferredCategory = '') {
        const all = getAllItems();
        if (!all.length) return null;
        const q = String(query || '').trim().toLowerCase();
        let pool = all;
        if (preferredCategory && preferredCategory !== 'all') {
            const filtered = all.filter(it => it.category === preferredCategory || it.themes.includes(preferredCategory));
            if (filtered.length) pool = filtered;
        }
        if (!q) return pool[0];
        const exact = pool.find(it => it.key.toLowerCase() === q || it.rawName.toLowerCase() === q || it.code.toLowerCase() === q);
        if (exact) return exact;
        const tokens = q.split(/\s+/).filter(Boolean);
        let best = null;
        let bestScore = -1;
        for (const it of pool) {
            const hay = `${it.code} ${it.title} ${it.categoryLabel} ${it.fontFamily} ${it.themes.join(' ')}`.toLowerCase();
            let score = 0;
            for (const tok of tokens) {
                if (hay.includes(tok)) score += 10;
            }
            if (score > bestScore) {
                bestScore = score;
                best = it;
            }
        }
        return bestScore > 0 ? best : pool[0];
    }

    function paintCardThumb(cvs, item, customCopy = null) {
        if (!cvs || !item) return;
        const ctx = cvs.getContext && cvs.getContext('2d');
        if (!ctx) return;
        const W = cvs.width || 180;
        const H = cvs.height || 320;

        // 柔和电影感深色渐变底图（便于清晰对比奶油白/黑底/玻璃/烫金各类卡片）
        const bg = ctx.createLinearGradient(0, 0, W * 0.4, H);
        if (item.themes?.includes('christmas')) {
            bg.addColorStop(0, '#1e293b');
            bg.addColorStop(0.5, '#1f1625');
            bg.addColorStop(1, '#12211d');
        } else if (item.category === 'xiaohua') {
            bg.addColorStop(0, '#1c2536');
            bg.addColorStop(0.55, '#182230');
            bg.addColorStop(1, '#111827');
        } else {
            bg.addColorStop(0, '#1a2338');
            bg.addColorStop(0.5, '#131926');
            bg.addColorStop(1, '#1c1829');
        }
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, W, H);

        // 微弱暖光晕模拟真实背景画面层次
        try {
            const glow = ctx.createRadialGradient(W * 0.5, H * 0.32, 4, W * 0.5, H * 0.32, W * 0.72);
            glow.addColorStop(0, 'rgba(251, 191, 36, 0.14)');
            glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
            ctx.fillStyle = glow;
            ctx.fillRect(0, 0, W, H);
        } catch (_) {}

        const ReelsOverlay = root.ReelsOverlay;
        if (!ReelsOverlay || typeof ReelsOverlay.drawOverlay !== 'function') return;

        const layers = Array.isArray(item.layers) ? item.layers : [];
        const scaleX = W / 1080;
        const scaleY = H / 1920;
        ctx.save();
        ctx.scale(scaleX, scaleY);
        for (const rawL of layers) {
            if (!rawL || rawL.disabled) continue;
            try {
                let ov = _clone(rawL);
                if (ov.type === 'textcard' && typeof ReelsOverlay.createTextCardOverlay === 'function') {
                    const base = ReelsOverlay.createTextCardOverlay({});
                    ov = Object.assign(base, ov);
                } else if (ov.type === 'text' && typeof ReelsOverlay.createTextOverlay === 'function') {
                    const base = ReelsOverlay.createTextOverlay({});
                    ov = Object.assign(base, ov);
                } else if (ov.type === 'solid_mask' && typeof ReelsOverlay.createSolidMaskOverlay === 'function') {
                    const base = ReelsOverlay.createSolidMaskOverlay({});
                    ov = Object.assign(base, ov);
                }
                ov.start = 0;
                ov.end = 9999;
                ov.anim_in_type = 'none';
                ov.anim_out_type = 'none';
                ov.transition_preset = 'none';

                if (ov.type === 'textcard') {
                    if (customCopy) {
                        if (customCopy.title !== undefined && String(ov.title_text || '').trim()) {
                            ov.title_text = String(customCopy.title);
                        }
                        if (customCopy.body !== undefined && String(customCopy.body).trim()) {
                            ov.body_text = String(customCopy.body);
                        }
                        if (customCopy.footer !== undefined && String(ov.footer_text || '').trim()) {
                            ov.footer_text = String(customCopy.footer);
                        }
                    }
                    if (!String(ov.title_text || '').trim() && !String(ov.body_text || '').trim() && !String(ov.footer_text || '').trim()) {
                        if (item.category === 'xiaohua') {
                            ov.body_text = 'Stop scrolling.\nGod is answering your\nsilent prayer today.\nAmen.';
                        } else {
                            ov.title_text = 'DAILY PRAYER';
                            ov.body_text = 'Lord Jesus, cover my family with peace, protection, and joy today. Amen.';
                        }
                    }
                } else if (ov.type === 'text') {
                    if (customCopy?.body && String(customCopy.body).trim()) {
                        ov.content = String(customCopy.body);
                    } else if (!String(ov.content || '').trim()) {
                        ov.content = 'God Bless You Today';
                    }
                }
                ReelsOverlay.drawOverlay(ctx, ov, 1.0, 1080, 1920);
            } catch (_) {}
        }
        ctx.restore();
    }

    function applyPresetToWorkspace(keyOrItem, options = {}) {
        const item = (typeof keyOrItem === 'object' && keyOrItem && Array.isArray(keyOrItem.layers))
            ? keyOrItem
            : getItemByKey(keyOrItem);
        if (!item || !item.layers?.length) return { ok: false, error: '未找到指定卡片预设' };

        const panel = root._reelsState?.overlayPanel;
        const videoCanvas = panel?.videoCanvas || root._reelsState?.overlayProxy;
        const mgr = videoCanvas?.overlayMgr;
        if (!panel || !mgr) return { ok: false, error: '覆层面板尚未初始化' };

        const preserveText = options.preserveText !== false;
        const ReelsOverlay = root.ReelsOverlay;

        // 保留非卡片专用图层（滚动字幕 / 边框点缀 / 小图标 / 开场 / 邀约电话），仅替换或更新卡片覆层
        const existingAll = Array.isArray(mgr.overlays) ? mgr.overlays : [];
        const preservedNonCardLayers = existingAll.filter(o =>
            o && (
                o.type === 'scroll'
                || o.type === 'decor'
                || o.type === 'sticker'
                || o.is_phone_cta
                || o.is_intro_countdown
                || o.type === 'intro_countdown'
                || o._branch_kind === 'xiaohua'
                || o._branch_kind === 'reels_prayer'
            )
        );
        const existingCardLayers = existingAll.filter(o => !preservedNonCardLayers.includes(o));
        const activeCardRef = (panel._selectedOv && panel._selectedOv.type === 'textcard' && !panel._selectedOv.is_phone_cta)
            ? panel._selectedOv
            : existingCardLayers.find(o => o && o.type === 'textcard' && !o.fixed_text)
              || existingCardLayers.find(o => o && o.type === 'textcard')
              || null;

        const savedCopy = activeCardRef ? {
            title_text: activeCardRef.title_text || '',
            body_text: activeCardRef.body_text || '',
            footer_text: activeCardRef.footer_text || '',
            title_styled_ranges: activeCardRef.title_styled_ranges || null,
            body_styled_ranges: activeCardRef.body_styled_ranges || null,
            footer_styled_ranges: activeCardRef.footer_styled_ranges || null,
            start: activeCardRef.start,
            end: activeCardRef.end,
        } : null;

        // 构造干净的新卡片图层组
        const buildLayerInstance = (rawL) => {
            const clean = _sanitizeCardLayer(rawL);
            let ov = clean;
            if (clean.type === 'textcard' && ReelsOverlay?.createTextCardOverlay) {
                const base = ReelsOverlay.createTextCardOverlay({});
                ov = Object.assign(base, clean);
                // 显式保留 card_enabled: false（如小话无外框胶囊）
                if (clean.card_enabled !== undefined) ov.card_enabled = clean.card_enabled;
            } else if (clean.type === 'text' && ReelsOverlay?.createTextOverlay) {
                ov = Object.assign(ReelsOverlay.createTextOverlay({}), clean);
            } else if (clean.type === 'solid_mask' && ReelsOverlay?.createSolidMaskOverlay) {
                ov = Object.assign(ReelsOverlay.createSolidMaskOverlay({}), clean);
            }
            ov.id = 'ov_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
            ov._cardPresetKey = item.key;
            ov._cardPresetName = item.title;
            return ov;
        };

        const isSingleTextcardPreset = item.layers.length === 1 && item.layers[0].type === 'textcard';
        let selectedTarget = null;

        if (isSingleTextcardPreset && activeCardRef && !options.replaceAllCardLayers) {
            // 原地套用样式到当前卡片，完美保留现有文字、时间与同组其他蒙版/图片层！
            const fresh = buildLayerInstance(item.layers[0]);
            const keepId = activeCardRef.id;
            const keepTplId = activeCardRef._templateOverlayId;
            const keepText = preserveText && savedCopy && (savedCopy.title_text || savedCopy.body_text || savedCopy.footer_text);
            const hasPresetTitle = Boolean(String(item.layers[0].title_text || '').trim());
            Object.assign(activeCardRef, fresh);
            activeCardRef.id = keepId;
            if (keepTplId) activeCardRef._templateOverlayId = keepTplId;
            if (keepText) {
                // 小话单句卡（预设本身无标题）若用户原本只有正文或标题+正文，自动合并保留不丢字
                if (!hasPresetTitle && savedCopy.title_text && !savedCopy.body_text) {
                    activeCardRef.title_text = '';
                    activeCardRef.body_text = savedCopy.title_text;
                } else {
                    activeCardRef.title_text = hasPresetTitle ? savedCopy.title_text : (savedCopy.body_text ? '' : savedCopy.title_text);
                    activeCardRef.body_text = savedCopy.body_text || savedCopy.title_text;
                }
                activeCardRef.footer_text = savedCopy.footer_text || '';
                activeCardRef.title_styled_ranges = null;
                activeCardRef.body_styled_ranges = null;
                activeCardRef.footer_styled_ranges = null;
                if (Number.isFinite(savedCopy.start)) activeCardRef.start = savedCopy.start;
                if (Number.isFinite(savedCopy.end)) activeCardRef.end = savedCopy.end;
            }
            selectedTarget = activeCardRef;
        } else {
            // 新建或替换卡片图层组（绝不碰滚动字幕/点缀/贴纸/开场/邀约）
            const newCardLayers = item.layers.map(buildLayerInstance);
            const firstNewCard = newCardLayers.find(l => l.type === 'textcard' && !l.fixed_text)
                || newCardLayers.find(l => l.type === 'textcard')
                || newCardLayers[0];
            if (preserveText && savedCopy && firstNewCard && firstNewCard.type === 'textcard'
                && (savedCopy.title_text || savedCopy.body_text || savedCopy.footer_text)) {
                const hasPresetTitle = Boolean(String(firstNewCard.title_text || '').trim());
                if (!hasPresetTitle && savedCopy.title_text && !savedCopy.body_text) {
                    firstNewCard.title_text = '';
                    firstNewCard.body_text = savedCopy.title_text;
                } else {
                    firstNewCard.title_text = hasPresetTitle ? savedCopy.title_text : (savedCopy.body_text ? '' : savedCopy.title_text);
                    firstNewCard.body_text = savedCopy.body_text || savedCopy.title_text;
                }
                firstNewCard.footer_text = savedCopy.footer_text || '';
                if (Number.isFinite(savedCopy.start)) firstNewCard.start = savedCopy.start;
                if (Number.isFinite(savedCopy.end)) firstNewCard.end = savedCopy.end;
            }
            // 保留已有的图片/媒体层，仅替换旧卡片/蒙版层
            const keptMediaLayers = options.replaceAllCardLayers
                ? []
                : existingCardLayers.filter(l => l && (l.type === 'image' || l.type === 'video'));
            mgr.overlays = [...preservedNonCardLayers, ...keptMediaLayers, ...newCardLayers];
            selectedTarget = firstNewCard || newCardLayers[0];
        }

        // 同步到当前任务 & 作用域内其他任务（仅同步卡片样式，保留每条任务的文案与滚动字幕）
        const state = root._reelsState;
        const curTask = state && state.selectedIdx >= 0 ? state.tasks?.[state.selectedIdx] : null;
        if (curTask) {
            curTask.overlays = _clone(mgr.overlays);
            curTask._cardPresetKey = item.key;
        }
        if (selectedTarget) {
            if (typeof panel.setViewMode === 'function' && panel.getViewMode?.() !== 'all') {
                panel.setViewMode('card', { skipAutoSelect: true });
            }
            panel.selectOverlay(selectedTarget, { allowAutoSwitch: false });
            if (selectedTarget.type === 'textcard' && typeof panel._shouldSyncStyleToScope === 'function' && panel._shouldSyncStyleToScope(selectedTarget)) {
                try {
                    if (isSingleTextcardPreset && typeof panel._applyTextcardStyleToAllTasks === 'function') {
                        panel._applyTextcardStyleToAllTasks(selectedTarget);
                    } else if (typeof panel._syncOverlayStyleToScopeTasks === 'function') {
                        panel._syncOverlayStyleToScopeTasks(selectedTarget);
                    }
                } catch (_) {}
            }
            if (typeof panel._commitAutoColorRules === 'function') {
                try { panel._commitAutoColorRules(); } catch (_) {}
            }
        }

        try { panel._refreshList?.(); } catch (_) {}
        try { videoCanvas?.render?.(); } catch (_) {}
        try { if (typeof root.reelsUpdatePreview === 'function') root.reelsUpdatePreview(); } catch (_) {}
        try { if (typeof root.reelsSaveHistory === 'function') root.reelsSaveHistory(); } catch (_) {}
        try { root.ReelsEffectDrawer?.refreshActiveHighlight?.(); } catch (_) {}

        if (!options.silent && typeof root.showToast === 'function') {
            root.showToast(`🃏 已套用卡片预设「${item.title}」`, 'success', 2600);
        }
        return { ok: true, item, overlay: selectedTarget };
    }

    function openFullGallery(options = {}) {
        const existing = document.getElementById('rop-card-preset-gallery-modal');
        if (existing) existing.remove();

        const allItems = getAllItems();
        let activeGroup = options.initialGroup || 'all';
        let searchQuery = '';
        let favorites = _readFavoritesSet();
        let favFolders = _readFavFolders();
        let previewCopy = {
            title: options.title || '',
            body: options.body || '',
        };

        // 如果当前选中了 textcard，默认拿它的前几行当试看文案参考
        const curOv = root._reelsState?.overlayPanel?._selectedOv;
        if (curOv && curOv.type === 'textcard') {
            if (!previewCopy.title && curOv.title_text) previewCopy.title = String(curOv.title_text).slice(0, 80);
            if (!previewCopy.body && curOv.body_text) previewCopy.body = String(curOv.body_text).slice(0, 140);
        }

        const countByCat = (catId) => {
            if (catId === 'all') return allItems.length;
            if (catId === 'christmas') return allItems.filter(it => it.category === 'christmas' || it.themes.includes('christmas')).length;
            if (catId === 'ph') return allItems.filter(it => it.category === 'ph' || it.themes.includes('ph')).length;
            if (catId === 'brush') return allItems.filter(it => it.category === 'brush' || it.themes.includes('brush')).length;
            return allItems.filter(it => it.category === catId).length;
        };

        const modal = document.createElement('div');
        modal.id = 'rop-card-preset-gallery-modal';
        modal.className = 'rsl-backdrop rcpg-backdrop';
        modal.style.cssText = 'position:fixed;inset:0;z-index:1200000;background:rgba(4,8,18,0.82);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;padding:18px;box-sizing:border-box;';

        const activeKey = curOv?._cardPresetKey || '';

        modal.innerHTML = `
            <div class="rsl-dialog rcpg-dialog" role="dialog" aria-modal="true" aria-label="卡片与小话可视化预设库">
                <header class="rsl-header">
                    <div class="rsl-title-group">
                        <h2>🃏 卡片与小话可视化预设库</h2>
                        <span class="rsl-badge">共 ${allItems.length} 款 · 祷告词卡片 / 爆款小话 / 团队平铺 / 圣诞 / 菲律宾</span>
                    </div>
                    <div class="rsl-header-actions" style="gap:8px;">
                        <input type="text" id="rcpg-search" class="rsl-search" placeholder="🔍 搜索小话 / 奶油 / 圣诞 / 菲律宾 / 团队平铺 / 羊皮纸 / 字体...">
                        <button type="button" id="rcpg-save-current" class="btn btn-secondary" style="padding:5px 10px;font-size:11.5px;border-radius:7px;white-space:nowrap;" title="将当前选中的文字卡片保存到我的模板">💾 存当前卡片</button>
                        <button type="button" id="rcpg-close" class="rsl-close" title="关闭 (ESC)">✕</button>
                    </div>
                </header>
                <div class="rsl-body">
                    <aside class="rsl-aside" id="rcpg-aside"></aside>
                    <main class="rsl-main" style="display:flex;flex-direction:column;min-width:0;flex:1;">
                        <div class="rcpg-copy-bar">
                            <span class="rcpg-copy-label">✍️ 实时试看文案（留空显示预设示例）：</span>
                            <input type="text" id="rcpg-copy-title" class="rcpg-copy-input" style="max-width:210px;" placeholder="自定义标题（可选）" value="${_escHtml(previewCopy.title)}">
                            <input type="text" id="rcpg-copy-body" class="rcpg-copy-input" style="flex:1;" placeholder="自定义小话 / 祷告正文（实时刷新缩略图预览）" value="${_escHtml(previewCopy.body)}">
                            <button type="button" id="rcpg-copy-clear" class="btn btn-secondary" style="padding:3px 8px;font-size:11px;">清空试看</button>
                        </div>
                        <div class="rsl-grid rcpg-grid" id="rcpg-grid"></div>
                        <div id="rcpg-empty" style="display:none;padding:48px 20px;text-align:center;color:#94a3b8;font-size:13px;">没有匹配的卡片或小话预设，请切换左侧分类或清空搜索词。</div>
                    </main>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        const closeModal = () => {
            if (io) { try { io.disconnect(); } catch (_) {} }
            document.removeEventListener('keydown', onEsc);
            modal.remove();
        };
        const onEsc = (e) => { if (e.key === 'Escape') closeModal(); };
        document.addEventListener('keydown', onEsc);
        modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
        modal.querySelector('#rcpg-close')?.addEventListener('click', closeModal);
        modal.querySelector('#rcpg-save-current')?.addEventListener('click', async () => {
            const panel = root._reelsState?.overlayPanel;
            if (!panel || !panel._selectedOv || panel._selectedOv.type !== 'textcard') {
                if (typeof root.showToast === 'function') root.showToast('请先在画布中选中一个文字卡片后再保存为模板', 'info');
                return;
            }
            await panel._saveCardTemplate();
            closeModal();
            openFullGallery({ initialGroup: 'custom' });
        });

        let io = null;

        const renderAside = () => {
            const aside = modal.querySelector('#rcpg-aside');
            if (!aside) return;
            const catBtns = CATEGORY_META.map(c =>
                `<button type="button" class="rsl-nav-btn${activeGroup === c.id ? ' active' : ''}" data-group="${_escHtml(c.id)}"><span>${_escHtml(c.label)}</span><small>${countByCat(c.id)}</small></button>`
            ).join('');
            const folderBtns = favFolders.map(f => `
                <div class="rcpg-folder-row">
                    <button type="button" class="rsl-nav-btn${activeGroup === 'favfolder:' + f.id ? ' active' : ''}" data-group="favfolder:${_escHtml(f.id)}" style="flex:1;">
                        <span>📁 ${_escHtml(f.name)}</span><small>${f.keys.length}</small>
                    </button>
                    <button type="button" class="rcpg-folder-del" data-del-folder="${_escHtml(f.id)}" title="删除此收藏夹（保留收藏）">✕</button>
                </div>
            `).join('');
            aside.innerHTML = `
                <div class="rsl-aside-label">📂 卡片与小话分类</div>
                ${catBtns}
                <div class="rsl-aside-label" style="margin-top:12px;">⭐ 我的收藏与收藏夹</div>
                <button type="button" class="rsl-nav-btn${activeGroup === '__favorites__' ? ' active' : ''}" data-group="__favorites__"><span>⭐ 全部收藏</span><small>${favorites.size}</small></button>
                ${folderBtns}
                <div class="rcpg-new-folder-wrap">
                    <input type="text" id="rcpg-new-folder-input" class="rsl-fav-folder-input" maxlength="24" placeholder="新建收藏夹名...">
                    <button type="button" id="rcpg-new-folder-btn" class="btn btn-secondary" style="padding:3px 8px;font-size:11px;">+ 新建</button>
                </div>
            `;
            aside.querySelectorAll('.rsl-nav-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    activeGroup = btn.dataset.group || 'all';
                    renderAside();
                    renderGrid();
                });
            });
            aside.querySelectorAll('.rcpg-folder-del').forEach(btn => {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const fid = btn.dataset.delFolder;
                    favFolders = favFolders.filter(f => f.id !== fid);
                    _writeFavFolders(favFolders);
                    if (activeGroup === 'favfolder:' + fid) activeGroup = '__favorites__';
                    renderAside();
                    renderGrid();
                });
            });
            const addFolder = () => {
                const inp = aside.querySelector('#rcpg-new-folder-input');
                const name = String(inp?.value || '').trim();
                if (!name) return;
                if (favFolders.some(f => f.name === name)) {
                    if (typeof root.showToast === 'function') root.showToast('已存在同名收藏夹', 'info');
                    return;
                }
                const nf = { id: 'cf_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6), name, keys: [] };
                favFolders.push(nf);
                _writeFavFolders(favFolders);
                activeGroup = 'favfolder:' + nf.id;
                renderAside();
                renderGrid();
            };
            aside.querySelector('#rcpg-new-folder-btn')?.addEventListener('click', addFolder);
            aside.querySelector('#rcpg-new-folder-input')?.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') { e.preventDefault(); addFolder(); }
            });
        };

        const filterItems = () => {
            const tokens = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
            return allItems.filter(it => {
                if (activeGroup === '__favorites__') {
                    if (!favorites.has(it.key)) return false;
                } else if (activeGroup.startsWith('favfolder:')) {
                    const fid = activeGroup.slice('favfolder:'.length);
                    const folder = favFolders.find(f => f.id === fid);
                    if (!folder || !folder.keys.includes(it.key)) return false;
                } else if (activeGroup === 'christmas') {
                    if (it.category !== 'christmas' && !it.themes.includes('christmas')) return false;
                } else if (activeGroup === 'ph') {
                    if (it.category !== 'ph' && !it.themes.includes('ph')) return false;
                } else if (activeGroup === 'brush') {
                    if (it.category !== 'brush' && !it.themes.includes('brush')) return false;
                } else if (activeGroup !== 'all') {
                    if (it.category !== activeGroup) return false;
                }
                if (tokens.length) {
                    const hay = `${it.code} ${it.title} ${it.categoryLabel} ${it.fontFamily} ${it.themes.join(' ')}`.toLowerCase();
                    if (!tokens.every(t => hay.includes(t))) return false;
                }
                return true;
            });
        };

        const renderGrid = () => {
            const grid = modal.querySelector('#rcpg-grid');
            const emptyEl = modal.querySelector('#rcpg-empty');
            if (!grid) return;
            if (io) { try { io.disconnect(); } catch (_) {} }
            const list = filterItems();
            if (emptyEl) emptyEl.style.display = list.length ? 'none' : 'block';
            grid.innerHTML = '';

            const copyObj = (previewCopy.title.trim() || previewCopy.body.trim())
                ? { title: previewCopy.title.trim(), body: previewCopy.body.trim() }
                : null;

            const paintMap = new WeakMap();
            if (typeof IntersectionObserver !== 'undefined') {
                io = new IntersectionObserver((entries) => {
                    for (const ent of entries) {
                        if (!ent.isIntersecting) continue;
                        const fn = paintMap.get(ent.target);
                        if (fn) {
                            paintMap.delete(ent.target);
                            io.unobserve(ent.target);
                            fn();
                        }
                    }
                }, { root: grid, rootMargin: '220px' });
            }

            const frag = document.createDocumentFragment();
            for (const it of list) {
                const isFav = favorites.has(it.key);
                const isSel = activeKey && activeKey === it.key;
                const card = document.createElement('article');
                card.className = `rsl-card rcpg-card${isSel ? ' is-selected' : ''}`;
                card.innerHTML = `
                    <div class="rsl-card-media">
                        <canvas class="rsl-canvas" width="216" height="384"></canvas>
                        <span class="rcpg-cat-badge">${_escHtml(it.categoryLabel)}</span>
                        <button type="button" class="rsl-fav-btn${isFav ? ' is-fav' : ''}" title="${isFav ? '取消收藏' : '加入收藏'}">${isFav ? '★' : '☆'}</button>
                        ${favFolders.length > 0 ? `<button type="button" class="rcpg-assign-btn" title="归类到收藏夹">📁</button>` : ''}
                    </div>
                    <div class="rsl-card-head">
                        <span class="rsl-code">${_escHtml(it.code)}</span>
                        <span class="rsl-card-title" title="${_escHtml(it.title)}">${_escHtml(it.title)}</span>
                    </div>
                    <div class="rsl-card-tags">
                        <span class="rsl-tag">${_escHtml(it.fontFamily)}</span>
                        ${it.layers.length > 1 ? `<span class="rsl-tag">${it.layers.length}层组合</span>` : ''}
                    </div>
                    <button type="button" class="rsl-use-btn">✅ 立即应用（保留文案）</button>
                `;
                const cvs = card.querySelector('canvas');
                const paintFn = () => paintCardThumb(cvs, it, copyObj);
                if (io) {
                    paintMap.set(cvs, paintFn);
                    io.observe(cvs);
                } else {
                    paintFn();
                }

                card.querySelector('.rsl-fav-btn')?.addEventListener('click', (e) => {
                    e.stopPropagation();
                    if (favorites.has(it.key)) favorites.delete(it.key);
                    else favorites.add(it.key);
                    _writeFavoritesSet(favorites);
                    renderAside();
                    const b = e.currentTarget;
                    const nowFav = favorites.has(it.key);
                    b.classList.toggle('is-fav', nowFav);
                    b.textContent = nowFav ? '★' : '☆';
                    if (activeGroup === '__favorites__' && !nowFav) renderGrid();
                });

                card.querySelector('.rcpg-assign-btn')?.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const names = favFolders.map((f, i) => `${i + 1}. ${f.name}`).join('\n');
                    const chosen = typeof root.prompt === 'function'
                        ? root.prompt(`将「${it.title}」加入哪个收藏夹？请输入编号（如 1）：\n${names}`, '1')
                        : '1';
                    const idx = parseInt(String(chosen || ''), 10) - 1;
                    if (Number.isFinite(idx) && favFolders[idx]) {
                        if (!favFolders[idx].keys.includes(it.key)) favFolders[idx].keys.push(it.key);
                        favorites.add(it.key);
                        _writeFavoritesSet(favorites);
                        _writeFavFolders(favFolders);
                        renderAside();
                        if (typeof root.showToast === 'function') {
                            root.showToast(`📁 已收藏到「${favFolders[idx].name}」`, 'success', 2000);
                        }
                    }
                });

                const applyThis = () => {
                    applyPresetToWorkspace(it, { preserveText: true });
                    closeModal();
                };
                card.querySelector('.rsl-use-btn')?.addEventListener('click', (e) => { e.stopPropagation(); applyThis(); });
                card.querySelector('.rsl-card-media')?.addEventListener('click', applyThis);
                frag.appendChild(card);
            }
            grid.appendChild(frag);
        };

        const searchEl = modal.querySelector('#rcpg-search');
        searchEl?.addEventListener('input', () => {
            searchQuery = searchEl.value || '';
            renderGrid();
        });
        let copyTimer = null;
        const scheduleCopyRefresh = () => {
            clearTimeout(copyTimer);
            copyTimer = setTimeout(() => renderGrid(), 180);
        };
        modal.querySelector('#rcpg-copy-title')?.addEventListener('input', (e) => {
            previewCopy.title = e.target.value || '';
            scheduleCopyRefresh();
        });
        modal.querySelector('#rcpg-copy-body')?.addEventListener('input', (e) => {
            previewCopy.body = e.target.value || '';
            scheduleCopyRefresh();
        });
        modal.querySelector('#rcpg-copy-clear')?.addEventListener('click', () => {
            previewCopy.title = '';
            previewCopy.body = '';
            const tEl = modal.querySelector('#rcpg-copy-title');
            const bEl = modal.querySelector('#rcpg-copy-body');
            if (tEl) tEl.value = '';
            if (bEl) bEl.value = '';
            renderGrid();
        });

        renderAside();
        renderGrid();
        setTimeout(() => { try { searchEl?.focus(); } catch (_) {} }, 40);
        return true;
    }

    const api = {
        CATEGORY_META,
        CATEGORY_LABEL_MAP,
        getAllItems,
        getItemByKey,
        findBestMatch,
        getFavorites: () => [..._readFavoritesSet()],
        isFavorite: (key) => _readFavoritesSet().has(String(key || '')),
        toggleFavorite(key) {
            const set = _readFavoritesSet();
            const k = String(key || '');
            if (!k) return false;
            let nowFav = false;
            if (set.has(k)) set.delete(k);
            else { set.add(k); nowFav = true; }
            _writeFavoritesSet(set);
            return nowFav;
        },
        getFavoriteFolders: _readFavFolders,
        createFavoriteFolder(name) {
            const clean = String(name || '').trim();
            if (!clean) return null;
            const list = _readFavFolders();
            const hit = list.find(f => f.name === clean);
            if (hit) return hit;
            const nf = { id: 'cf_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6), name: clean, keys: [] };
            list.push(nf);
            _writeFavFolders(list);
            return nf;
        },
        assignItemToFolder(key, folderId) {
            const k = String(key || '');
            const list = _readFavFolders();
            const target = list.find(f => f.id === folderId);
            if (!target || !k) return false;
            if (!target.keys.includes(k)) target.keys.push(k);
            _writeFavFolders(list);
            const favs = _readFavoritesSet();
            favs.add(k);
            _writeFavoritesSet(favs);
            return true;
        },
        paintCardThumb,
        applyPresetToWorkspace,
        openFullGallery,
    };

    root.ReelsCardPresetCatalog = api;
})(typeof window !== 'undefined' ? window : globalThis);
