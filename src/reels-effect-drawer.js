// ═══════════════════════════════════════════════════════════════════════════
// 🎨 VideoKit 统一九合一侧边可视化预览库 (ReelsEffectDrawer)
// 统一承接「🖼️ 边框点缀 / 🎁 贴纸图标 / 🎬 开场效果 / 🪝 钩子视频 / 🎵 配乐音效 / 📞 邀约卡片 / 🃏 卡片与小话 / 🔤 T字幕预设 / 📜 滚动字幕」
// 点击顶部或二级标签即自动展开，紧贴参数调节栏右侧/左侧，并支持任意模块一键「⛶ 窗口预览」。
// ═══════════════════════════════════════════════════════════════════════════
(function () {
    'use strict';

    const DOCK_STORAGE_KEY = 'videokit_effect_drawer_dock';
    const CLEAN_BORDER_STORAGE_KEY = 'videokit_decor_clean_border_mode';
    const VALID_MODES = ['decor', 'sticker', 'intro', 'hook', 'bgm', 'cta', 'card', 'subtitle', 'scroll'];
    const SUBTITLE_FAV_STORAGE_KEY = 'vk_subtitle_favorite_presets_v1';
    const SCROLL_FAV_STORAGE_KEY = 'reels_scroll_style_favorites';

    const DECOR_THEME_MAP = {
        all: '全部主题',
        xmas: '🎄 圣诞',
        frame: '⚜️ 复古画框',
        dynamic_frame: '🖼️ 护脸动框',
        sacred_stars: '🕊️ 圣光/星芒',
        atmosphere: '🎞️ 胶片/暗黑/云雾',
        veterans: '🇺🇸 退伍军人节',
    };

    const DECOR_KIND_META = {
        static_border: { label: '🖼️ 纯静态边框', badge: '纯边框', order: 0 },
        animated_border: { label: '🎬 动画边框', badge: '动效框', order: 1 },
        particle_fx: { label: '✨ 粒子/胶片', badge: '粒子', order: 2 },
    };

    const STICKER_TYPES = [
        ['all', '全部'],
        ['static_sticker', '🎁 纯静态贴纸'],
        ['static_frame', '🖼️ 静态小边框'],
        ['anim_icon', '🎬 动态小图标'],
        ['neon_fx', '✨ 霓虹/光影'],
        ['writing_tip', '✏️ 书写笔尖'],
    ];

    const STICKER_THEMES = [
        ['all', '全部主题'],
        ['xmas', '🎄 圣诞节'],
        ['nye', '🎆 跨年2027'],
        ['faith', '🙏 信仰/菲律宾'],
        ['usa_autumn', '🇺🇸 美加/感恩'],
        ['cute_food', '🐾 萌物/红雀/美食'],
        ['neon_text', '💡 霓虹/数字'],
    ];

    const INTRO_CATEGORIES = [
        ['all', '✨ 全部'],
        ['capcut_pro', '🎬 剪映风爆款'],
        ['xmas_viral', '🎄 圣诞爆款2026'],
        ['envelope_card', '💌 拆封贺卡'],
        ['christmas_all', '🎄 圣诞开场'],
        ['xmas_ae', '🎬 AE高级圣诞'],
        ['xmas_story', '🎅 糖/帽/船/羊'],
        ['featured_new', '🆕 近期上新'],
        ['nye_2027', '✨ 高奢跨年'],
        ['black', '🖤 黑场'],
        ['dove', '🕊️ 白鸽'],
        ['neon_digit', '💡 霓虹数字'],
        ['sfx_only', '💥 纯音效'],
        ['clouds', '☁️ 云雾'],
        ['glitch', '📼 故障'],
        ['film_burn', '🎞️ 胶片'],
        ['polaroid', '📸 拍立得'],
        ['prism', '💎 棱镜'],
        ['flag', '🇺🇸 国旗'],
        ['cardinal', '🐦 红雀'],
        ['paper', '📜 纸张'],
        ['eagle', '🦅 白头鹰'],
        ['curtain', '🎭 幕布'],
        ['blinds', '🪟 百叶窗'],
        ['doors', '🚪 教堂门'],
        ['frost', '❄️ 冰雪'],
        ['iris', '🎬 聚光'],
        ['gift', '🎁 礼盒'],
        ['ring', '⏱️ 倒数环'],
    ];

    const AMBIENT_GROUPS = [
        ['all', '全部 (12)'],
        ['snow', '❄️ 风雪'],
        ['rain', '🌧️ 雨声'],
        ['water', '🌊 海岸/溪流'],
        ['cozy', '🔥 壁炉/风铃'],
        ['nature', '🌲 森林/夜声'],
    ];

    const CTA_CATEGORIES = [
        ['all', '全部'],
        ['inline_viral', '💬 逐行爆款条'],
        ['holiday_faith', '🎄 圣诞/信仰邀约'],
        ['banner_classic', '📞 经典热线卡'],
        ['minimal_glass', '✨ 磨砂/极简'],
    ];

    const CTA_ANIM_BADGES = {
        ring_shake: '📳 来电震动',
        elastic_pop: '🍮 果冻弹入',
        slide_up: '⬆️ 上滑推入',
        zoom_bounce: '🚀 缩放回弹',
        fade: '✨ 柔光渐显',
        pop: '💥 弹跳放大',
    };

    function _escHtml(str) {
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function _getDecorKind(id, cfg) {
        if (typeof window.ReelsOverlay?.getDecorStyleKind === 'function') {
            return window.ReelsOverlay.getDecorStyleKind(id, cfg);
        }
        return cfg?.decor_kind || 'static_border';
    }

    function _decorMatchesTheme(cat, theme) {
        if (!theme || theme === 'all') return true;
        if (theme === 'sacred_stars') return cat === 'sacred_particles' || cat === 'stars';
        if (theme === 'atmosphere') return cat === 'dark_particles' || cat === 'film_grain' || cat === 'clouds';
        return cat === theme;
    }

    function _isChristmasIntroEntry(id, cfg) {
        return Boolean(
            cfg && (
                cfg.intro_category === 'xmas_story'
                || cfg.intro_category === 'xmas_ae'
                || cfg.intro_category === 'xmas_viral'
                || cfg.intro_category === 'envelope_card'
                || /(?:xmas|christmas|圣诞|平安夜|冬青|雪橇|伯利恒)/i.test(`${id} ${cfg.name || ''} ${cfg.tag || ''} ${cfg.intro_curtain_theme || ''}`)
            )
        );
    }

    function _classifySticker(item) {
        if (typeof window._classifyStickerCatalogItem === 'function') {
            return window._classifyStickerCatalogItem(item);
        }
        const id = String(item?.id || '');
        const cat = String(item?.category || '');
        let typeGroup = 'anim_icon';
        if (item?.isCanvaMiniFrame || id.startsWith('canva_xmas_frame_')) typeGroup = 'static_frame';
        else if (item?.isStaticCanvaXmas || cat === '圣诞静态贴纸' || id.startsWith('canva_xmas_')) typeGroup = 'static_sticker';
        else if (item?.isXmasClayAnimIcon || cat === '圣诞3D粘土动图' || id.startsWith('xmas_clay_')) typeGroup = 'anim_icon';
        else if (item?.isStoryAnimIcon || cat === '创意动画' || id.startsWith('story_')) typeGroup = 'anim_icon';
        else if (cat === '书写笔尖') typeGroup = 'writing_tip';
        else if (item?.isLuxuryLightIcon || item?.isNeonWordIcon || item?.isWarningApocalypseIcon || item?.isPetTitleCard) typeGroup = 'neon_fx';
        return { typeGroup, themes: [] };
    }

    function _classifyCtaStyle(id, cfg) {
        if (cfg?.cta_category) return cfg.cta_category;
        if (id.includes('inline') || id.includes('whatsapp') || cfg?.cta_mask_mode === 'inline-joined' || cfg?.cta_mask_mode === 'inline') {
            return 'inline_viral';
        }
        if (id.includes('xmas') || id.includes('sacred') || id.includes('midnight')) {
            return 'holiday_faith';
        }
        if (id.includes('frosted') || id.includes('pure_text') || cfg?.cta_mask_mode === 'none' || cfg?.card_blur_enabled) {
            return 'minimal_glass';
        }
        return 'banner_classic';
    }

    function _classifyAmbientTrack(track) {
        const cat = String(track?.category || '');
        const id = String(track?.id || '');
        if (cat === 'snow' || id.includes('snow')) return 'snow';
        if (cat === 'rain' || id.includes('rain') || id.includes('thunder')) return 'rain';
        if (cat === 'water' || id.includes('ocean') || id.includes('stream')) return 'water';
        if (cat === 'fire' || cat === 'chime' || id.includes('fireplace') || id.includes('chime')) return 'cozy';
        return 'nature';
    }

    class ReelsEffectDrawerController {
        constructor() {
            this._root = null;
            this._isOpen = false;
            this._mode = 'decor'; // 'decor' | 'sticker' | 'intro' | 'bgm' | 'cta'
            this._dockMode = 'right-dock'; // 'right-dock' (默认紧贴右侧参数栏停靠，绝不遮挡左侧工程素材) | 'right-float'
            try {
                const savedDock = localStorage.getItem(DOCK_STORAGE_KEY);
                if (savedDock === 'right-dock' || savedDock === 'right-float') {
                    this._dockMode = savedDock;
                }
            } catch (_) {}

            this._searchQuery = '';
            this._decorKind = 'all';
            this._decorTheme = 'all';
            this._stickerType = 'all';
            this._stickerTheme = 'all';
            this._introCat = 'all';
            this._hookSeries = 'all';
            this._bgmView = 'ambient'; // 'ambient' | 'royalty'
            this._ambientCat = 'all';
            this._ctaCat = 'all';
            this._cardCat = 'all';
            this._cardFavFolder = '';
            this._subtitleCat = 'all';
            this._scrollCat = 'all';
            this._isWindowPopout = false;
            this._popoutBackdrop = null;
            this._sharedSubPreviewCanvas = null;
            this._sharedSubPreviewRenderer = null;

            this._io = null;
            this._renderQueue = [];
            this._renderRaf = null;
            this._repaintTimers = [];
            this._thumbCache = new Map();
            this._boundResize = () => { if (this._isOpen) this.reposition(); };
            this._boundKeydown = (e) => {
                if (e.key === 'Escape' && this._isOpen) {
                    const activeTag = document.activeElement?.tagName;
                    if (activeTag === 'INPUT' && document.activeElement?.id === 'red-search-input' && this._searchQuery) {
                        this._searchQuery = '';
                        document.activeElement.value = '';
                        this._renderGrid();
                        return;
                    }
                    if (this._isWindowPopout) {
                        this.setPopoutWindow(false);
                        return;
                    }
                    this.close();
                }
            };
        }

        _ensureDOM() {
            if (this._root && document.body.contains(this._root)) return this._root;
            const root = document.createElement('aside');
            root.id = 'reels-effect-drawer';
            root.className = 'red-drawer red-drawer-docked';
            root.setAttribute('aria-label', '统一五合一侧边可视化预览库');
            root.style.display = 'none';
            root.innerHTML = `
                <div class="red-header">
                    <div class="red-header-title">
                        <span id="red-header-label">🖼️ 边框与点缀</span>
                        <span class="red-count" id="red-header-count">0</span>
                    </div>
                    <div class="red-header-actions">
                        <button type="button" id="red-expand-card-gallery-btn" class="red-mini-btn red-mini-accent" style="padding:3px 7px;font-size:11px;white-space:nowrap;" title="切换为独立大窗口可视化预览（支持宽屏多列浏览）">⛶ 窗口预览</button>
                        <button type="button" id="red-close-btn" class="red-icon-btn" title="收起预览库 (ESC)">✕</button>
                    </div>
                </div>
                <div class="red-search-row" id="red-search-row">
                    <div class="red-search-box">
                        <span class="red-search-icon">🔍</span>
                        <input type="text" id="red-search-input" class="red-search-input" placeholder="搜索边框、贴纸、开场、环境音或邀约卡片..." autocomplete="off">
                        <button type="button" id="red-search-clear" class="red-search-clear" style="display:none;" title="清空搜索">✕</button>
                    </div>
                </div>
                <div id="red-toolbar" class="red-toolbar"></div>
                <div id="red-filters" class="red-filters"></div>
                <div id="red-body" class="red-body">
                    <div id="red-grid" class="red-grid"></div>
                    <div id="red-bgm-royalty-host" class="red-bgm-royalty-host" style="display:none;"></div>
                    <div id="red-empty" class="red-empty" style="display:none;">没有找到匹配的效果，请切换分类或清空搜索词。</div>
                </div>
                <div class="red-footer">
                    <span id="red-footer-status">点选效果立即应用，右侧直接微调参数 · ESC 收起</span>
                </div>
            `;
            const workspaceRow = document.getElementById('reels-workspace-columns');
            if (workspaceRow) {
                workspaceRow.appendChild(root);
            } else {
                document.body.appendChild(root);
            }
            this._root = root;
            this._bindShellEvents();
            return root;
        }

        _bindShellEvents() {
            const root = this._root;
            if (!root) return;
            root.querySelectorAll('.red-mode-tab').forEach((btn) => {
                btn.addEventListener('click', (e) => {
                    e.preventDefault();
                    this.setMode(btn.dataset.mode || 'decor');
                });
            });
            root.querySelector('#red-expand-card-gallery-btn')?.addEventListener('click', (e) => {
                e.preventDefault();
                this.openWindowPreview();
            });
            root.querySelector('#red-close-btn')?.addEventListener('click', (e) => {
                e.preventDefault();
                this.close();
            });
            root.querySelector('#red-dock-btn')?.addEventListener('click', (e) => {
                e.preventDefault();
                this._dockMode = this._dockMode === 'right-dock' ? 'right-float' : 'right-dock';
                try { localStorage.setItem(DOCK_STORAGE_KEY, this._dockMode); } catch (_) {}
                this.reposition();
            });
            const searchEl = root.querySelector('#red-search-input');
            const clearEl = root.querySelector('#red-search-clear');
            if (searchEl) {
                searchEl.addEventListener('input', () => {
                    this._searchQuery = searchEl.value || '';
                    if (clearEl) clearEl.style.display = this._searchQuery ? 'inline-flex' : 'none';
                    this._renderGrid();
                });
            }
            if (clearEl) {
                clearEl.addEventListener('click', () => {
                    this._searchQuery = '';
                    if (searchEl) {
                        searchEl.value = '';
                        searchEl.focus();
                    }
                    clearEl.style.display = 'none';
                    this._renderGrid();
                });
            }
        }

        isOpen() {
            return Boolean(this._isOpen);
        }

        getMode() {
            return this._mode;
        }

        open(mode = null, opts = {}) {
            this._ensureDOM();
            if (mode && VALID_MODES.includes(mode)) {
                this._mode = mode;
            }
            const wasOpen = this._isOpen;
            this._isOpen = true;
            this._root.style.display = 'flex';
            if (this._mode === 'hook') {
                window._reelsState?.hookPanel?.syncCachedFromBackend?.({ force: false });
            }
            this._updateModeCounts();
            this._syncModeTabs();
            this._renderToolbarAndFilters();
            this._renderGrid();
            this.reposition();
            requestAnimationFrame(() => {
                this._root?.classList.add('is-open');
                if (typeof window.reelsPreviewZoom === 'function') {
                    try { window.reelsPreviewZoom('fit'); } catch (_) {}
                }
            });
            if (!wasOpen) {
                window.addEventListener('resize', this._boundResize);
                window.addEventListener('keydown', this._boundKeydown);
            }
            if (!opts.skipTabSwitch && typeof window.reelsInspectorSwitch === 'function') {
                const targetTab = this._mode === 'card' ? 'overlay' : this._mode;
                if (window._reelsInspectorActiveTab !== targetTab) {
                    window.reelsInspectorSwitch(targetTab, null, { skipAutoDrawer: true });
                }
            }
            this._syncTriggerButtonStates();
            return true;
        }

        openWindowPreview() {
            if (this._mode === 'subtitle') {
                if (typeof window.reelsOpenSubtitlePresetLibrary === 'function') {
                    const grpMap = {
                        christmas: '__christmas__',
                        philippines: '__philippines__',
                        favorites: '__favorites__',
                        custom: '__custom__',
                    };
                    const initialGroup = grpMap[this._subtitleCat] || undefined;
                    window.reelsOpenSubtitlePresetLibrary(initialGroup ? { initialGroup } : undefined);
                    return true;
                }
            } else if (this._mode === 'scroll') {
                const op = window._reelsState?.overlayPanel;
                const grpMap = {
                    christmas: '__christmas__',
                    newyear: '__newyear__',
                    prayer: '__prayer_boards__',
                    capsule: '__type_capsule__',
                    favorites: '__favorites__',
                    custom: '__custom__',
                };
                const initialGroup = grpMap[this._scrollCat] || 'all';
                if (op && typeof op.openScrollStyleLibraryWindow === 'function') {
                    op.openScrollStyleLibraryWindow(initialGroup);
                    return true;
                }
                if (op && typeof op._openScrollStylePresetPicker === 'function') {
                    op._openScrollStylePresetPicker(this._root?.querySelector('#red-expand-card-gallery-btn'), initialGroup);
                    return true;
                }
            } else if (this._mode === 'card') {
                if (typeof window.ReelsCardPresetCatalog?.openFullGallery === 'function') {
                    const initialGroup = this._cardFavFolder
                        ? `favfolder:${this._cardFavFolder}`
                        : (this._cardCat === 'favorites' ? '__favorites__' : this._cardCat);
                    window.ReelsCardPresetCatalog.openFullGallery({ initialGroup });
                    return true;
                }
            }
            this.setPopoutWindow(!this._isWindowPopout);
            return true;
        }

        setPopoutWindow(enabled) {
            const next = Boolean(enabled);
            this._isWindowPopout = next;
            if (!this._root) return;
            if (next) {
                if (!this._popoutBackdrop || !document.body.contains(this._popoutBackdrop)) {
                    const bd = document.createElement('div');
                    bd.id = 'reels-effect-drawer-backdrop';
                    bd.className = 'red-drawer-backdrop';
                    bd.addEventListener('click', () => this.setPopoutWindow(false));
                    document.body.appendChild(bd);
                    this._popoutBackdrop = bd;
                }
                this._popoutBackdrop.style.display = 'block';
                if (this._root.parentElement !== document.body) {
                    document.body.appendChild(this._root);
                }
                this._root.classList.remove('red-drawer-docked', 'red-drawer-float');
                this._root.classList.add('red-drawer-window', 'is-open');
                this._root.style.position = 'fixed';
                this._root.style.top = '';
                this._root.style.left = '';
                this._root.style.right = '';
                this._root.style.width = '';
                this._root.style.height = '';
            } else {
                if (this._popoutBackdrop) {
                    this._popoutBackdrop.style.display = 'none';
                }
                this._root.classList.remove('red-drawer-window');
                if (this._isOpen) {
                    this.reposition();
                }
            }
            this._updateModeCounts();
        }

        close() {
            if (!this._isOpen) return false;
            this._isOpen = false;
            this._isWindowPopout = false;
            if (this._popoutBackdrop) {
                this._popoutBackdrop.style.display = 'none';
            }
            this._clearPendingRenders();
            if (this._root) {
                this._root.classList.remove('is-open', 'red-drawer-window');
                this._root.style.display = 'none';
            }
            window.removeEventListener('resize', this._boundResize);
            window.removeEventListener('keydown', this._boundKeydown);
            this._syncTriggerButtonStates();
            requestAnimationFrame(() => {
                if (typeof window.reelsPreviewZoom === 'function') {
                    try { window.reelsPreviewZoom('fit'); } catch (_) {}
                }
            });
            return true;
        }

        toggle(mode = 'decor', opts = {}) {
            const targetMode = (mode && VALID_MODES.includes(mode)) ? mode : this._mode;
            if (this._isOpen && (!mode || this._mode === targetMode)) {
                return this.close();
            }
            return this.open(targetMode, opts);
        }

        setMode(mode, opts = {}) {
            if (!VALID_MODES.includes(mode)) return;
            const changed = this._mode !== mode;
            this._mode = mode;
            if (!this._isOpen) {
                this.open(mode, opts);
                return;
            }
            if (changed) {
                this._searchQuery = '';
                const searchEl = this._root?.querySelector('#red-search-input');
                const clearEl = this._root?.querySelector('#red-search-clear');
                if (searchEl) searchEl.value = '';
                if (clearEl) clearEl.style.display = 'none';
            }
            if (this._mode === 'hook') {
                window._reelsState?.hookPanel?.syncCachedFromBackend?.({ force: false });
            }
            this._updateModeCounts();
            this._syncModeTabs();
            this._renderToolbarAndFilters();
            this._renderGrid();
            if (!opts.skipTabSwitch && typeof window.reelsInspectorSwitch === 'function') {
                const targetTab = this._mode === 'card' ? 'overlay' : this._mode;
                if (window._reelsInspectorActiveTab !== targetTab) {
                    window.reelsInspectorSwitch(targetTab, null, { skipAutoDrawer: true });
                }
            }
            this._syncTriggerButtonStates();
        }

        _syncTriggerButtonStates() {
            const studioBtn = document.getElementById('inspector-subbar-studio-drawer-btn');
            if (studioBtn) {
                studioBtn.classList.toggle('is-active', this._isOpen && ['decor', 'sticker', 'intro', 'hook', 'bgm', 'cta'].includes(this._mode));
            }
            const subBtn = document.getElementById('inspector-subbar-subtitles-drawer-btn');
            if (subBtn) {
                subBtn.classList.toggle('is-active', this._isOpen && (this._mode === 'subtitle' || this._mode === 'scroll'));
            }
        }

        reposition() {
            if (!this._root) return;
            if (this._isWindowPopout) return;
            const workspaceRow = document.getElementById('reels-workspace-columns');
            const inspectorEl = document.getElementById('reels-col-subtitle');
            const tasksEl = document.getElementById('reels-col-tasks');
            const vw = window.innerWidth || 1280;
            const vh = window.innerHeight || 800;
            const rowW = workspaceRow?.clientWidth || vw;
            const tasksW = tasksEl?.offsetWidth || 200;
            const inspectorW = inspectorEl?.offsetWidth || 320;
            const aiSidebarEl = document.getElementById('reels-ai-copilot-sidebar');
            const aiSidebarW = (aiSidebarEl && aiSidebarEl.style.display !== 'none') ? (aiSidebarEl.offsetWidth || 0) : 0;

            const drawerW = Math.round(Math.max(312, Math.min(386, rowW * 0.27)));
            const remainingForPreview = rowW - tasksW - inspectorW - drawerW - aiSidebarW;
            const canInlineDock = Boolean(workspaceRow) && this._dockMode === 'right-dock' && remainingForPreview >= 240;

            if (canInlineDock) {
                if (this._root.parentElement !== workspaceRow) {
                    workspaceRow.appendChild(this._root);
                }
                this._root.classList.add('red-drawer-docked');
                this._root.classList.remove('red-drawer-float');
                this._root.dataset.dockSide = 'right-dock';
                this._root.style.position = '';
                this._root.style.top = '';
                this._root.style.left = '';
                this._root.style.right = '';
                this._root.style.height = '';
                this._root.style.width = `${drawerW}px`;
            } else {
                if (this._root.parentElement !== document.body) {
                    document.body.appendChild(this._root);
                }
                const inspectorRect = inspectorEl ? inspectorEl.getBoundingClientRect() : null;
                const tasksRect = tasksEl ? tasksEl.getBoundingClientRect() : null;
                const top = Math.max(46, Math.round(inspectorRect?.top || 82));
                const height = Math.max(320, vh - top - 14);
                const minLeft = Math.round((tasksRect?.right || 200) + 8);
                const idealLeft = inspectorRect ? Math.round(inspectorRect.left - drawerW - 6) : Math.round(vw - drawerW - 330);
                const left = Math.max(minLeft, idealLeft);

                this._root.classList.remove('red-drawer-docked');
                this._root.classList.add('red-drawer-float');
                this._root.dataset.dockSide = 'right-float';
                this._root.style.position = 'fixed';
                this._root.style.top = `${top}px`;
                this._root.style.height = `${height}px`;
                this._root.style.width = `${drawerW}px`;
                this._root.style.left = `${left}px`;
                this._root.style.right = '';
            }

            const dockBtn = this._root.querySelector('#red-dock-btn');
            if (dockBtn) {
                dockBtn.textContent = canInlineDock ? '📌' : '🪟';
                dockBtn.title = canInlineDock
                    ? '当前为并排停靠（不挡左侧工程素材与中间视频），点击切为悬浮贴边'
                    : '当前为悬浮贴边，点击切为并排停靠';
            }
        }

        _getDecorEntries() {
            const styles = window.ReelsOverlay?.DECOR_OVERLAY_STYLES || {};
            return Object.entries(styles).sort((a, b) => {
                const ka = DECOR_KIND_META[_getDecorKind(a[0], a[1])]?.order ?? 9;
                const kb = DECOR_KIND_META[_getDecorKind(b[0], b[1])]?.order ?? 9;
                return ka - kb;
            });
        }

        _getStickerEntries() {
            const raw = Array.isArray(window.HOLIDAY_ICON_CATALOG) ? window.HOLIDAY_ICON_CATALOG : [];
            const visible = raw.filter(item => item && !item.hiddenFromStickerPicker);
            return [
                ...visible.filter(item => item.isXmasClayAnimIcon || item.category === '圣诞3D粘土动图'),
                ...visible.filter(item => item.isStoryAnimIcon || item.category === '创意动画'),
                ...visible.filter(item => item.category === '圣诞静态贴纸'),
                ...visible.filter(item => item.category === '菲律宾圣像'),
                ...visible.filter(item => item.isRealCardinalIcon),
                ...visible.filter(item => item.category === '萌宠标题卡'),
                ...visible.filter(item => item.category === '爆款蜕变'),
                ...visible.filter(item => item.category === '灾难启示'),
                ...visible.filter(item => item.category === '节日霓虹字'),
                ...visible.filter(item => item.category === '高奢光影'),
                ...visible.filter(item => !item.isXmasClayAnimIcon && item.category !== '圣诞3D粘土动图' && !item.isStoryAnimIcon && item.category !== '创意动画' && item.category !== '圣诞静态贴纸' && !item.isRealCardinalIcon && item.category !== '菲律宾圣像' && item.category !== '萌宠标题卡' && item.category !== '爆款蜕变' && item.category !== '灾难启示' && item.category !== '节日霓虹字' && item.category !== '高奢光影'),
            ];
        }

        _getIntroEntries() {
            const presets = window.ReelsOverlay?.INTRO_COUNTDOWN_PRESETS || {};
            const list = Object.entries(presets).filter(([, cfg]) => cfg && !cfg.hiddenFromIntroPicker);
            return list.sort((a, b) => {
                const aNew = a[1]?.intro_is_new ? 1 : 0;
                const bNew = b[1]?.intro_is_new ? 1 : 0;
                if (aNew !== bNew) return bNew - aNew;
                return 0;
            });
        }

        _getAmbientEntries() {
            const tracks = window.ReelsAmbientAudio?.AMBIENT_AUDIO_TRACKS;
            return Array.isArray(tracks) ? tracks : [];
        }

        _getCtaEntries() {
            const styles = window.ReelsOverlay?.PHONE_CTA_STYLES || {};
            return Object.entries(styles);
        }

        _getCardEntries() {
            if (typeof window.ReelsCardPresetCatalog?.getAllItems === 'function') {
                return window.ReelsCardPresetCatalog.getAllItems();
            }
            return [];
        }

        _getSubtitleFavorites() {
            try {
                const parsed = JSON.parse(localStorage.getItem(SUBTITLE_FAV_STORAGE_KEY) || '[]');
                return new Set(Array.isArray(parsed) ? parsed : []);
            } catch (_) {
                return new Set();
            }
        }

        _toggleSubtitleFavorite(name) {
            const favs = this._getSubtitleFavorites();
            if (favs.has(name)) favs.delete(name);
            else favs.add(name);
            try { localStorage.setItem(SUBTITLE_FAV_STORAGE_KEY, JSON.stringify([...favs])); } catch (_) {}
            return favs.has(name);
        }

        _getSubtitlePresetEntries() {
            const builtins = window.REELS_BUILTIN_PRESETS || window.ReelsStyleEngine?.BUILTIN_PRESETS || {};
            const customs = (typeof window.ReelsStyleEngine?.getCustomPresets === 'function')
                ? (window.ReelsStyleEngine.getCustomPresets() || {})
                : {};
            const idMap = window.REELS_PRESET_ID_MAP || {};
            const codeByName = new Map();
            for (const [code, nm] of Object.entries(idMap)) {
                if (nm && !codeByName.has(nm)) codeByName.set(nm, code);
            }
            const items = [];
            const pushEntry = (name, style, isCustom) => {
                if (!style || typeof style !== 'object') return;
                const hay = `${name} ${style.box_brush_style || ''} ${style.anim_in_type || ''} ${style.font_family || ''}`.toLowerCase();
                const isChristmas = /(?:圣诞|平安夜|xmas|christmas|冬青|雪人|驯鹿|糖果|伯利恒|姜饼|snow|frost)/i.test(hay);
                const isPhilippines = /(?:菲律宾|philippines|tagalog|ph_|🇵🇭)/i.test(hay) || Boolean(style.ph_halo_mask_enabled || style.ph_divine_color_enabled);
                const isGlow = Boolean(style.ambient_glow_enabled || style.anim_in_type === 'holy_glow' || style.anim_in_type === 'kinetic_glow_stack' || /辉光|圣光|霓虹|glow/.test(hay));
                const isBox = Boolean(style.use_box || style.dynamic_box || style.box_brush_style);
                items.push({
                    name,
                    code: codeByName.get(name) || '',
                    style,
                    isCustom,
                    isChristmas,
                    isPhilippines,
                    isGlow,
                    isBox,
                });
            };
            for (const [name, st] of Object.entries(customs)) pushEntry(name, st, true);
            for (const [name, st] of Object.entries(builtins)) {
                if (!customs[name]) pushEntry(name, st, false);
            }
            return items;
        }

        _getScrollFavorites() {
            try {
                const parsed = JSON.parse(localStorage.getItem(SCROLL_FAV_STORAGE_KEY) || '[]');
                return new Set(Array.isArray(parsed) ? parsed : []);
            } catch (_) {
                return new Set();
            }
        }

        _toggleScrollFavorite(key) {
            const favs = this._getScrollFavorites();
            if (favs.has(key)) favs.delete(key);
            else favs.add(key);
            try { localStorage.setItem(SCROLL_FAV_STORAGE_KEY, JSON.stringify([...favs])); } catch (_) {}
            return favs.has(key);
        }

        _getScrollPresetEntries() {
            const builtins = window.REELS_BUILTIN_SCROLL_STYLE_PRESETS || {};
            const op = window._reelsState?.overlayPanel;
            const customs = (op && typeof op._getCustomScrollStylePresets === 'function')
                ? (op._getCustomScrollStylePresets() || {})
                : {};
            const items = [];
            const pushEntry = (key, id, name, category, style, isCustom) => {
                if (!style || typeof style !== 'object') return;
                const hay = `${id} ${name} ${category || ''} ${style.bg_style || ''} ${style.bg_bookmark_style || ''}`.toLowerCase();
                const isChristmas = /(?:xmas|christmas|圣诞|冬青|雪橇|伯利恒|将临期)/i.test(hay);
                const isNewyear = /(?:nye_|2026|2027|跨年|香槟|烟花|彩带)/i.test(hay);
                const isCapsule = Boolean(style.scroll_body_bg_enabled && style.scroll_body_bg_mode === 'inline' && !style.bg_enabled);
                const isVintage = /(?:vintage|newspaper|parchment|kraft|old_photo|复古|报刊|牛皮|羊皮|老照片)/i.test(hay);
                const isPrayer = Boolean(style.bg_enabled) && !isChristmas && !isNewyear;
                items.push({
                    key,
                    id,
                    name: name || id,
                    category: category || (isCustom ? '自定义' : '滚动样式'),
                    style,
                    isCustom,
                    isChristmas,
                    isNewyear,
                    isCapsule,
                    isVintage,
                    isPrayer,
                });
            };
            for (const [cName, st] of Object.entries(customs)) {
                pushEntry(`custom:${cName}`, cName, cName, '💾 自定义', st, true);
            }
            for (const [id, entry] of Object.entries(builtins)) {
                const st = entry?.style || entry;
                pushEntry(id, id, entry?.name || id, entry?.category || '滚动样式', st, false);
            }
            return items;
        }

        _getHookEntries() {
            const hp = window._reelsState?.hookPanel;
            const localItems = (hp && typeof hp.getAllHookItems === 'function') ? hp.getAllHookItems() : [];
            const seriesSet = new Set();
            for (const it of localItems) if (it.series) seriesSet.add(it.series);
            return { localItems, templates: [], unrenderedTpls: [], seriesList: Array.from(seriesSet) };
        }

        refreshHookLibrary() {
            if (!this._isOpen || this._mode !== 'hook') return;
            this._updateModeCounts();
            this._renderToolbarAndFilters();
            this._renderGrid();
        }

        _updateModeCounts() {
            if (!this._root) return;
            const hookData = this._getHookEntries();
            const labelMap = {
                decor: '🖼️ 边框与点缀',
                sticker: '🎁 贴纸与小图标',
                intro: '🎬 开场效果',
                hook: '🪝 钩子视频系列',
                bgm: '🎵 配乐与环境音',
                cta: '📞 邀约动画卡片',
                card: '🃏 卡片与小话预览库',
                subtitle: '🔤 T字幕默认效果库',
                scroll: '📜 滚动字幕效果库',
            };
            const countMap = {
                decor: this._getDecorEntries().length,
                sticker: this._getStickerEntries().length,
                intro: this._getIntroEntries().length,
                hook: hookData.localItems.length + hookData.unrenderedTpls.length,
                bgm: this._getAmbientEntries().length || 12,
                cta: this._getCtaEntries().length,
                card: this._getCardEntries().length,
                subtitle: this._getSubtitlePresetEntries().length,
                scroll: this._getScrollPresetEntries().length,
            };
            const lblEl = this._root.querySelector('#red-header-label');
            const cntEl = this._root.querySelector('#red-header-count');
            const expandBtn = this._root.querySelector('#red-expand-card-gallery-btn');
            const searchEl = this._root.querySelector('#red-search-input');
            if (lblEl) lblEl.textContent = labelMap[this._mode] || '🎨 预览库';
            if (cntEl) cntEl.textContent = `${countMap[this._mode] ?? 0}款`;
            if (expandBtn) {
                expandBtn.style.display = 'inline-flex';
                expandBtn.textContent = this._isWindowPopout ? '📌 回侧边栏' : '⛶ 窗口预览';
                expandBtn.title = this._isWindowPopout
                    ? '退出大窗口模式，回到侧边停靠预览库'
                    : (this._mode === 'subtitle'
                        ? '打开原来的独立大窗口「🎬 T字幕效果预览窗」（支持实时动画与对比）'
                        : (this._mode === 'scroll'
                            ? '打开原来的独立大窗口「📜 300+ 滚动字幕样式库」（支持高清实时滚动与改字）'
                            : (this._mode === 'card'
                                ? '打开原来的独立大窗口「🃏 卡片与小话大图库」（支持自定义试看文案与收藏夹）'
                                : '一键展开居中大窗口多列可视化预览（ESC 或点空白处回到侧边栏）')));
            }
            if (searchEl) {
                searchEl.placeholder = this._mode === 'subtitle'
                    ? '搜索 T字幕预设：圣诞、菲律宾、辉光、贴字、描边、编号...'
                    : (this._mode === 'scroll'
                        ? '搜索滚动字幕样式：圣诞、跨年、祷告画板、胶囊、复古、羊皮纸...'
                        : (this._mode === 'card'
                            ? '搜索小话、祷告词卡片、团队平铺、圣诞、菲律宾、奶油、羊皮纸...'
                            : (this._mode === 'hook'
                                ? '搜索钩子视频、圣诞信封、跨年2027、系列名称...'
                                : '搜索边框、贴纸、开场、钩子、环境音或邀约卡片...')));
            }
        }

        _syncModeTabs() {
            this._updateModeCounts();
        }

        _isCleanBorderEnabled() {
            const panel = window._reelsState?.decorPanel;
            if (panel && typeof panel._cleanBorderMode === 'boolean') return panel._cleanBorderMode;
            try { return localStorage.getItem(CLEAN_BORDER_STORAGE_KEY) !== '0'; } catch (_) { return true; }
        }

        _setCleanBorderEnabled(val) {
            const enabled = Boolean(val);
            try { localStorage.setItem(CLEAN_BORDER_STORAGE_KEY, enabled ? '1' : '0'); } catch (_) {}
            const panel = window._reelsState?.decorPanel;
            if (panel) {
                panel._cleanBorderMode = enabled;
                const cb = panel.container?.querySelector('#rdp-clean-border-mode');
                if (cb) cb.checked = enabled;
            }
            for (const key of Array.from(this._thumbCache.keys())) {
                if (key.startsWith('decor:')) this._thumbCache.delete(key);
            }
            this._renderGrid();
        }

        _renderToolbarAndFilters() {
            const searchRow = this._root?.querySelector('#red-search-row');
            const toolbar = this._root?.querySelector('#red-toolbar');
            const filters = this._root?.querySelector('#red-filters');
            if (!toolbar || !filters) return;
            if (searchRow) {
                searchRow.style.display = (this._mode === 'bgm' && this._bgmView === 'royalty') ? 'none' : '';
            }

            if (this._mode === 'decor') {
                const entries = this._getDecorEntries();
                const staticCount = entries.filter(([id, c]) => _getDecorKind(id, c) === 'static_border').length;
                const animCount = entries.filter(([id, c]) => _getDecorKind(id, c) === 'animated_border').length;
                const particleCount = entries.filter(([id, c]) => _getDecorKind(id, c) === 'particle_fx').length;
                const cleanOn = this._isCleanBorderEnabled();

                toolbar.innerHTML = `
                    <label class="red-toggle-pill" title="开启后点击纯静态边框或动画边框时自动关闭多余飘浮粒子/满屏星芒/飘雪">
                        <input type="checkbox" id="red-clean-border-cb" ${cleanOn ? 'checked' : ''}>
                        <span>🧹 纯净边框（无多余粒子）</span>
                    </label>
                    <button type="button" id="red-decor-clear-btn" class="red-mini-btn red-mini-danger" title="清空当前任务边框与点缀">🗑️ 清空</button>
                `;
                toolbar.querySelector('#red-clean-border-cb')?.addEventListener('change', (e) => {
                    this._setCleanBorderEnabled(e.target.checked);
                });
                toolbar.querySelector('#red-decor-clear-btn')?.addEventListener('click', () => {
                    document.getElementById('rdp-clear-layers-btn')?.click();
                    this.refreshActiveHighlight();
                });

                const kindRow = [
                    ['all', `全部 (${entries.length})`],
                    ['static_border', `🖼️ 纯静态边框 (${staticCount})`],
                    ['animated_border', `🎬 动画边框 (${animCount})`],
                    ['particle_fx', `✨ 粒子/胶片 (${particleCount})`],
                ].map(([k, lbl]) => `
                    <button type="button" class="red-chip red-chip-primary ${this._decorKind === k ? 'is-active' : ''}" data-kind="${k}">${lbl}</button>
                `).join('');

                const themeRow = Object.entries(DECOR_THEME_MAP).map(([t, lbl]) => `
                    <button type="button" class="red-chip ${this._decorTheme === t ? 'is-active' : ''}" data-theme="${t}">${lbl}</button>
                `).join('');

                filters.style.display = '';
                filters.innerHTML = `
                    <div class="red-chip-row">${kindRow}</div>
                    <div class="red-chip-row red-chip-row-sub">${themeRow}</div>
                `;
                filters.querySelectorAll('[data-kind]').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        this._decorKind = btn.dataset.kind || 'all';
                        this._renderToolbarAndFilters();
                        this._renderGrid();
                    });
                });
                filters.querySelectorAll('[data-theme]').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        this._decorTheme = btn.dataset.theme || 'all';
                        this._renderToolbarAndFilters();
                        this._renderGrid();
                    });
                });
                return;
            }

            if (this._mode === 'sticker') {
                const entries = this._getStickerEntries();
                const typeCounts = { all: entries.length, static_sticker: 0, static_frame: 0, anim_icon: 0, neon_fx: 0, writing_tip: 0 };
                for (const item of entries) {
                    const tg = _classifySticker(item).typeGroup;
                    if (typeCounts[tg] !== undefined) typeCounts[tg]++;
                }
                const clickMode = window._reelsState?.stickerPanel?._clickMode || 'replace';

                toolbar.innerHTML = `
                    <div class="red-seg-mini">
                        <button type="button" class="red-seg-btn ${clickMode !== 'add' ? 'is-active' : ''}" data-click-mode="replace">切换当前图标</button>
                        <button type="button" class="red-seg-btn ${clickMode === 'add' ? 'is-active' : ''}" data-click-mode="add">➕ 叠加新图标</button>
                    </div>
                    <button type="button" id="red-sticker-import-btn" class="red-mini-btn" title="导入本地 GIF / PNG / 绿幕素材">📥 导入GIF</button>
                `;
                toolbar.querySelectorAll('[data-click-mode]').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        const mode = btn.dataset.clickMode || 'replace';
                        const sp = window._reelsState?.stickerPanel;
                        if (sp) {
                            sp._clickMode = mode;
                            sp.container?.querySelector('#rsp-mode-replace')?.classList.toggle('is-active', mode !== 'add');
                            sp.container?.querySelector('#rsp-mode-add')?.classList.toggle('is-active', mode === 'add');
                        }
                        this._renderToolbarAndFilters();
                    });
                });
                toolbar.querySelector('#red-sticker-import-btn')?.addEventListener('click', () => {
                    document.getElementById('rsp-import-media-btn')?.click();
                });

                const typeRow = STICKER_TYPES.map(([t, lbl]) => `
                    <button type="button" class="red-chip red-chip-primary ${this._stickerType === t ? 'is-active' : ''}" data-stype="${t}">${lbl} (${typeCounts[t] ?? 0})</button>
                `).join('');
                const themeRow = STICKER_THEMES.map(([t, lbl]) => `
                    <button type="button" class="red-chip ${this._stickerTheme === t ? 'is-active' : ''}" data-stheme="${t}">${lbl}</button>
                `).join('');
                filters.style.display = '';
                filters.innerHTML = `
                    <div class="red-chip-row">${typeRow}</div>
                    <div class="red-chip-row red-chip-row-sub">${themeRow}</div>
                `;
                filters.querySelectorAll('[data-stype]').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        this._stickerType = btn.dataset.stype || 'all';
                        this._renderToolbarAndFilters();
                        this._renderGrid();
                    });
                });
                filters.querySelectorAll('[data-stheme]').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        this._stickerTheme = btn.dataset.stheme || 'all';
                        this._renderToolbarAndFilters();
                        this._renderGrid();
                    });
                });
                return;
            }

            if (this._mode === 'intro') {
                const entries = this._getIntroEntries();
                const counts = { all: entries.length, featured_new: 0, christmas_all: 0 };
                for (const [id, cfg] of entries) {
                    if (cfg.intro_is_new) counts.featured_new++;
                    if (_isChristmasIntroEntry(id, cfg)) counts.christmas_all++;
                    const cat = cfg.intro_category || (cfg.intro_layout === 'ring' ? 'ring' : 'curtain');
                    counts[cat] = (counts[cat] || 0) + 1;
                }
                toolbar.innerHTML = `
                    <button type="button" id="red-intro-play-btn" class="red-mini-btn red-mini-accent">▶ 从 0s 预览开场</button>
                    <button type="button" id="red-intro-clear-btn" class="red-mini-btn red-mini-danger">🗑️ 移除开场</button>
                `;
                toolbar.querySelector('#red-intro-play-btn')?.addEventListener('click', () => {
                    const ip = window._reelsState?.introPanel;
                    if (ip && typeof ip._previewIntroCountdown === 'function') ip._previewIntroCountdown();
                    else document.getElementById('rdp-intro-preview-btn')?.click();
                });
                toolbar.querySelector('#red-intro-clear-btn')?.addEventListener('click', () => {
                    document.getElementById('rdp-intro-delete-btn')?.click();
                    this.refreshActiveHighlight();
                });

                const chips = INTRO_CATEGORIES
                    .filter(([catId]) => catId === 'all' || (counts[catId] || 0) > 0)
                    .map(([catId, lbl]) => `
                        <button type="button" class="red-chip ${this._introCat === catId ? 'is-active' : ''}" data-icat="${catId}">${lbl} (${counts[catId] || 0})</button>
                    `).join('');
                filters.style.display = '';
                filters.innerHTML = `<div class="red-chip-row red-chip-row-scroll">${chips}</div>`;
                filters.querySelectorAll('[data-icat]').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        this._introCat = btn.dataset.icat || 'all';
                        this._renderToolbarAndFilters();
                        this._renderGrid();
                    });
                });
                return;
            }

            if (this._mode === 'hook') {
                const { localItems, unrenderedTpls, seriesList } = this._getHookEntries();
                const seriesCounts = { all: localItems.length + unrenderedTpls.length };
                for (const it of localItems) {
                    const s = it.series || '本地钩子';
                    seriesCounts[s] = (seriesCounts[s] || 0) + 1;
                }
                for (const tpl of unrenderedTpls) {
                    const s = tpl.series || '内置模板';
                    seriesCounts[s] = (seriesCounts[s] || 0) + 1;
                }
                if (this._hookSeries !== 'all' && !seriesList.includes(this._hookSeries)) {
                    this._hookSeries = 'all';
                }

                toolbar.innerHTML = `
                    <div style="display:flex;gap:4px;flex-wrap:wrap;">
                        <button type="button" id="red-hook-cloud-btn" class="red-mini-btn red-mini-accent" title="连接谷歌网盘文件夹、Cloudflare 中控或 R2 链接，按需下载云端钩子视频">☁️ 云端钩子</button>
                        <button type="button" id="red-hook-import-files-btn" class="red-mini-btn" title="导入本地钩子视频文件 (MP4/MOV)">📁 视频</button>
                        <button type="button" id="red-hook-import-folder-btn" class="red-mini-btn" title="扫描本地文件夹，按子文件夹自动分组为不同钩子系列">📂 系列</button>
                        <button type="button" id="red-hook-random-btn" class="red-mini-btn" title="从当前筛选系列随机轮换分配不同钩子到作用范围任务">🎲 随机</button>
                    </div>
                    <button type="button" id="red-hook-clear-btn" class="red-mini-btn red-mini-danger" title="移除当前作用范围任务的开场拼接钩子">🗑️ 移除</button>
                `;
                toolbar.querySelector('#red-hook-cloud-btn')?.addEventListener('click', () => {
                    window._reelsState?.hookPanel?.openCloudHookModal?.();
                });
                toolbar.querySelector('#red-hook-import-files-btn')?.addEventListener('click', () => {
                    window._reelsState?.hookPanel?.pickLocalHookFiles?.();
                });
                toolbar.querySelector('#red-hook-import-folder-btn')?.addEventListener('click', () => {
                    window._reelsState?.hookPanel?.pickLocalHookFolder?.();
                });
                toolbar.querySelector('#red-hook-random-btn')?.addEventListener('click', () => {
                    window._reelsState?.hookPanel?.assignRandomHooksFromSeries?.(this._hookSeries);
                    this.refreshActiveHighlight();
                });
                toolbar.querySelector('#red-hook-clear-btn')?.addEventListener('click', () => {
                    window._reelsState?.hookPanel?.applyHookVideo?.('');
                    this.refreshActiveHighlight();
                });

                const chips = [['all', `✨ 全部 (${seriesCounts.all})`]]
                    .concat(seriesList.map((s) => [s, `📂 ${s} (${seriesCounts[s] || 0})`]))
                    .map(([sKey, lbl]) => `
                        <button type="button" class="red-chip red-chip-primary ${this._hookSeries === sKey ? 'is-active' : ''}" data-hseries="${_escHtml(sKey)}">${_escHtml(lbl)}</button>
                    `).join('');
                filters.style.display = '';
                filters.innerHTML = `<div class="red-chip-row red-chip-row-scroll">${chips}</div>`;
                filters.querySelectorAll('[data-hseries]').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        this._hookSeries = btn.dataset.hseries || 'all';
                        const hp = window._reelsState?.hookPanel;
                        if (hp) hp._activeSeries = this._hookSeries;
                        this._renderToolbarAndFilters();
                        this._renderGrid();
                    });
                });
                return;
            }

            if (this._mode === 'bgm') {
                toolbar.innerHTML = `
                    <div class="red-seg-mini">
                        <button type="button" class="red-seg-btn ${this._bgmView === 'ambient' ? 'is-active' : ''}" data-bgm-view="ambient">🌿 环境氛围音 (12)</button>
                        <button type="button" class="red-seg-btn ${this._bgmView === 'royalty' ? 'is-active' : ''}" data-bgm-view="royalty">☁️ 联网免版权曲库</button>
                    </div>
                    <div style="display:flex;gap:4px;">
                        <button type="button" id="red-bgm-local-btn" class="red-mini-btn" title="选择本地配乐文件">📁 本地</button>
                        <button type="button" id="red-bgm-clear-amb-btn" class="red-mini-btn red-mini-danger" title="关闭当前环境氛围音">🔕 关环境音</button>
                    </div>
                `;
                toolbar.querySelectorAll('[data-bgm-view]').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        this._bgmView = btn.dataset.bgmView || 'ambient';
                        this._renderToolbarAndFilters();
                        this._renderGrid();
                    });
                });
                toolbar.querySelector('#red-bgm-local-btn')?.addEventListener('click', () => {
                    if (typeof window.reelsSelectBgmPathUI === 'function') window.reelsSelectBgmPathUI();
                });
                toolbar.querySelector('#red-bgm-clear-amb-btn')?.addEventListener('click', () => {
                    if (typeof window.reelsSelectAmbientPresetUI === 'function') window.reelsSelectAmbientPresetUI('none');
                    this.refreshActiveHighlight();
                });

                if (this._bgmView === 'ambient') {
                    filters.style.display = '';
                    filters.innerHTML = `<div class="red-chip-row">${AMBIENT_GROUPS.map(([k, lbl]) => `
                        <button type="button" class="red-chip red-chip-primary ${this._ambientCat === k ? 'is-active' : ''}" data-ambcat="${k}">${lbl}</button>
                    `).join('')}</div>`;
                    filters.querySelectorAll('[data-ambcat]').forEach((btn) => {
                        btn.addEventListener('click', () => {
                            this._ambientCat = btn.dataset.ambcat || 'all';
                            this._renderToolbarAndFilters();
                            this._renderGrid();
                        });
                    });
                } else {
                    filters.style.display = 'none';
                    filters.innerHTML = '';
                }
                return;
            }

            if (this._mode === 'card') {
                const entries = this._getCardEntries();
                const catalog = window.ReelsCardPresetCatalog;
                const favs = new Set(catalog?.getFavorites?.() || []);
                const favFolders = catalog?.getFavoriteFolders?.() || [];
                const countCat = (catId) => {
                    if (catId === 'all') return entries.length;
                    if (catId === 'favorites') return entries.filter(it => favs.has(it.key)).length;
                    if (catId === 'christmas') return entries.filter(it => it.category === 'christmas' || it.themes?.includes('christmas')).length;
                    if (catId === 'ph') return entries.filter(it => it.category === 'ph' || it.themes?.includes('ph')).length;
                    if (catId === 'brush') return entries.filter(it => it.category === 'brush' || it.themes?.includes('brush')).length;
                    return entries.filter(it => it.category === catId).length;
                };

                toolbar.innerHTML = `
                    <div style="display:flex;gap:4px;flex-wrap:wrap;">
                        <button type="button" id="red-card-open-full-btn" class="red-mini-btn red-mini-accent" title="一键展开全屏大网格图库（支持实时自定义试看文案与收藏夹管理）">⛶ 大网格图库</button>
                        <button type="button" id="red-card-add-xh-btn" class="red-mini-btn" title="新增一个爆款小话卡片图层">💬 +小话</button>
                    </div>
                    <button type="button" id="red-card-save-tpl-btn" class="red-mini-btn" title="把当前选中的文字卡片样式存为我的模板">💾 存模板</button>
                `;
                toolbar.querySelector('#red-card-open-full-btn')?.addEventListener('click', () => {
                    const initialGroup = this._cardFavFolder
                        ? `favfolder:${this._cardFavFolder}`
                        : (this._cardCat === 'favorites' ? '__favorites__' : this._cardCat);
                    catalog?.openFullGallery?.({ initialGroup });
                });
                toolbar.querySelector('#red-card-add-xh-btn')?.addEventListener('click', () => {
                    document.getElementById('rop-add-xiaohua-card')?.click();
                    this.refreshActiveHighlight();
                });
                toolbar.querySelector('#red-card-save-tpl-btn')?.addEventListener('click', () => {
                    document.getElementById('rop-card-save-tpl')?.click();
                });

                const cardTabs = [
                    ['all', `全部 (${countCat('all')})`],
                    ['xiaohua', `💬 小话 (${countCat('xiaohua')})`],
                    ['prayer', `🙏 祷告 (${countCat('prayer')})`],
                    ['team_flat', `📚 平铺 (${countCat('team_flat')})`],
                    ['christmas', `🎄 圣诞 (${countCat('christmas')})`],
                    ['ph', `🇵🇭 菲律宾 (${countCat('ph')})`],
                    ['brush', `🎨 笔刷 (${countCat('brush')})`],
                    ['favorites', `⭐ 收藏 (${countCat('favorites')})`],
                    ['custom', `💾 我的 (${countCat('custom')})`],
                ];
                const catRow = cardTabs.map(([k, lbl]) => `
                    <button type="button" class="red-chip red-chip-primary ${!this._cardFavFolder && this._cardCat === k ? 'is-active' : ''}" data-cardcat="${k}">${lbl}</button>
                `).join('');
                const folderRow = favFolders.length
                    ? `<div class="red-chip-row red-chip-row-sub">${favFolders.map(f => `
                        <button type="button" class="red-chip ${this._cardFavFolder === f.id ? 'is-active' : ''}" data-cardfolder="${_escHtml(f.id)}">📁 ${_escHtml(f.name)} (${f.keys.length})</button>
                    `).join('')}</div>`
                    : '';

                filters.style.display = '';
                filters.innerHTML = `<div class="red-chip-row">${catRow}</div>${folderRow}`;
                filters.querySelectorAll('[data-cardcat]').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        this._cardCat = btn.dataset.cardcat || 'all';
                        this._cardFavFolder = '';
                        this._renderToolbarAndFilters();
                        this._renderGrid();
                    });
                });
                filters.querySelectorAll('[data-cardfolder]').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        const fid = btn.dataset.cardfolder || '';
                        this._cardFavFolder = (this._cardFavFolder === fid) ? '' : fid;
                        this._renderToolbarAndFilters();
                        this._renderGrid();
                    });
                });
                return;
            }

            if (this._mode === 'subtitle') {
                const entries = this._getSubtitlePresetEntries();
                const favs = this._getSubtitleFavorites();
                const counts = {
                    all: entries.length,
                    christmas: entries.filter(i => i.isChristmas).length,
                    philippines: entries.filter(i => i.isPhilippines).length,
                    glow: entries.filter(i => i.isGlow).length,
                    box: entries.filter(i => i.isBox).length,
                    favorites: entries.filter(i => favs.has(i.name)).length,
                    custom: entries.filter(i => i.isCustom).length,
                };
                toolbar.innerHTML = `
                    <button type="button" id="red-sub-open-win-btn" class="red-mini-btn red-mini-accent" title="打开独立大窗口实时动画预览与效果对比">⛶ 打开效果预览窗</button>
                    <button type="button" id="red-sub-save-btn" class="red-mini-btn" title="将当前 T字幕样式保存为自定义预设">💾 保存预设</button>
                `;
                toolbar.querySelector('#red-sub-open-win-btn')?.addEventListener('click', () => this.openWindowPreview());
                toolbar.querySelector('#red-sub-save-btn')?.addEventListener('click', () => window.reelsSavePreset?.());

                const subCats = [
                    ['all', `全部 (${counts.all})`],
                    ['christmas', `🎄 圣诞爆贴 (${counts.christmas})`],
                    ['philippines', `🇵🇭 菲律宾 (${counts.philippines})`],
                    ['glow', `✨ 辉光/圣光 (${counts.glow})`],
                    ['box', `🪧 贴字/底框 (${counts.box})`],
                    ['favorites', `⭐ 收藏 (${counts.favorites})`],
                    ['custom', `💾 自定义 (${counts.custom})`],
                ];
                filters.style.display = '';
                filters.innerHTML = `<div class="red-chip-row">${subCats.map(([k, lbl]) => `
                    <button type="button" class="red-chip red-chip-primary ${this._subtitleCat === k ? 'is-active' : ''}" data-subcat="${k}">${lbl}</button>
                `).join('')}</div>`;
                filters.querySelectorAll('[data-subcat]').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        this._subtitleCat = btn.dataset.subcat || 'all';
                        this._renderToolbarAndFilters();
                        this._renderGrid();
                    });
                });
                return;
            }

            if (this._mode === 'scroll') {
                const entries = this._getScrollPresetEntries();
                const favs = this._getScrollFavorites();
                const counts = {
                    all: entries.length,
                    christmas: entries.filter(i => i.isChristmas).length,
                    newyear: entries.filter(i => i.isNewyear).length,
                    prayer: entries.filter(i => i.isPrayer).length,
                    capsule: entries.filter(i => i.isCapsule).length,
                    vintage: entries.filter(i => i.isVintage).length,
                    favorites: entries.filter(i => favs.has(i.key)).length,
                    custom: entries.filter(i => i.isCustom).length,
                };
                toolbar.innerHTML = `
                    <button type="button" id="red-scroll-open-win-btn" class="red-mini-btn red-mini-accent" title="打开原来的 300+ 滚动字幕独立大窗口（支持实时滚动与改字）">⛶ 打开滚动样式大窗</button>
                    <button type="button" id="red-scroll-add-layer-btn" class="red-mini-btn" title="添加一个滚动字幕图层">+ 滚动图层</button>
                `;
                toolbar.querySelector('#red-scroll-open-win-btn')?.addEventListener('click', () => this.openWindowPreview());
                toolbar.querySelector('#red-scroll-add-layer-btn')?.addEventListener('click', () => {
                    document.getElementById('rop-add-scroll')?.click();
                });

                const scrollCats = [
                    ['all', `全部 (${counts.all})`],
                    ['christmas', `🎄 圣诞 (${counts.christmas})`],
                    ['newyear', `🎆 跨年2027 (${counts.newyear})`],
                    ['prayer', `🕊️ 祷告画板 (${counts.prayer})`],
                    ['capsule', `💊 逐行胶囊 (${counts.capsule})`],
                    ['vintage', `📜 复古纸张 (${counts.vintage})`],
                    ['favorites', `⭐ 收藏 (${counts.favorites})`],
                    ['custom', `💾 自定义 (${counts.custom})`],
                ];
                filters.style.display = '';
                filters.innerHTML = `<div class="red-chip-row">${scrollCats.map(([k, lbl]) => `
                    <button type="button" class="red-chip red-chip-primary ${this._scrollCat === k ? 'is-active' : ''}" data-scrollcat="${k}">${lbl}</button>
                `).join('')}</div>`;
                filters.querySelectorAll('[data-scrollcat]').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        this._scrollCat = btn.dataset.scrollcat || 'all';
                        this._renderToolbarAndFilters();
                        this._renderGrid();
                    });
                });
                return;
            }

            // cta mode
            const entries = this._getCtaEntries();
            const catCounts = { all: entries.length, inline_viral: 0, holiday_faith: 0, banner_classic: 0, minimal_glass: 0 };
            for (const [id, cfg] of entries) {
                const c = _classifyCtaStyle(id, cfg);
                if (catCounts[c] !== undefined) catCounts[c]++;
            }
            toolbar.innerHTML = `
                <div style="display:flex;gap:4px;">
                    <button type="button" id="red-cta-play-btn" class="red-mini-btn red-mini-accent">▶ 预览动画</button>
                    <button type="button" id="red-cta-upload-img-btn" class="red-mini-btn">📁 上传邀约图</button>
                </div>
                <button type="button" id="red-cta-clear-btn" class="red-mini-btn red-mini-danger">🗑️ 移除邀约</button>
            `;
            toolbar.querySelector('#red-cta-play-btn')?.addEventListener('click', () => {
                document.getElementById('rdp-cta-preview-btn')?.click();
            });
            toolbar.querySelector('#red-cta-upload-img-btn')?.addEventListener('click', () => {
                document.getElementById('rdp-cta-mode-image')?.click();
                document.getElementById('rdp-cta-upload-btn')?.click();
            });
            toolbar.querySelector('#red-cta-clear-btn')?.addEventListener('click', () => {
                document.getElementById('rdp-cta-delete-btn')?.click();
                this.refreshActiveHighlight();
            });

            filters.style.display = '';
            filters.innerHTML = `<div class="red-chip-row">${CTA_CATEGORIES.map(([k, lbl]) => `
                <button type="button" class="red-chip red-chip-primary ${this._ctaCat === k ? 'is-active' : ''}" data-ctacat="${k}">${lbl} (${catCounts[k] ?? 0})</button>
            `).join('')}</div>`;
            filters.querySelectorAll('[data-ctacat]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    this._ctaCat = btn.dataset.ctacat || 'all';
                    this._renderToolbarAndFilters();
                    this._renderGrid();
                });
            });
        }

        _clearPendingRenders() {
            if (this._io) {
                try { this._io.disconnect(); } catch (_) {}
                this._io = null;
            }
            this._renderQueue = [];
            if (this._renderRaf) {
                cancelAnimationFrame(this._renderRaf);
                this._renderRaf = null;
            }
            while (this._repaintTimers.length) {
                clearTimeout(this._repaintTimers.pop());
            }
        }

        _enqueueCanvasPaint(canvas, paintFn) {
            if (!canvas || typeof paintFn !== 'function') return;
            this._renderQueue.push({ canvas, paintFn });
            if (!this._renderRaf) {
                const pump = () => {
                    const batch = this._renderQueue.splice(0, 6);
                    for (const job of batch) {
                        if (!job.canvas.isConnected) continue;
                        try { job.paintFn(job.canvas); } catch (_) {}
                    }
                    if (this._renderQueue.length > 0 && this._isOpen) {
                        this._renderRaf = requestAnimationFrame(pump);
                    } else {
                        this._renderRaf = null;
                    }
                };
                this._renderRaf = requestAnimationFrame(pump);
            }
        }

        _getActiveStyleId() {
            if (this._mode === 'decor') {
                const ov = window._reelsState?.decorPanel?._getSelectedDecor?.();
                return (ov && !ov.disabled) ? ov.decor_style : '';
            }
            if (this._mode === 'sticker') {
                const ov = window._reelsState?.stickerPanel?._getSelectedSticker?.();
                return (ov && !ov.disabled) ? ov.sticker_kind : '';
            }
            if (this._mode === 'intro') {
                const ov = window._reelsState?.introPanel?._getIntroCountdown?.();
                return (ov && !ov.disabled) ? ov.intro_style : '';
            }
            if (this._mode === 'hook') {
                const p = window._reelsState?.hookPanel?.getActiveHookPath?.() || '';
                return p ? String(p).trim().replace(/\\/g, '/').toLowerCase() : '';
            }
            if (this._mode === 'bgm') {
                const sel = document.getElementById('reels-ambient-preset-ui');
                return sel ? String(sel.value || '') : '';
            }
            if (this._mode === 'cta') {
                const ov = window._reelsState?.decorPanel?._getPhoneCta?.();
                return (ov && !ov.disabled && ov.cta_mode !== 'image') ? (ov.cta_style_id || '') : '';
            }
            if (this._mode === 'card') {
                const selOv = window._reelsState?.overlayPanel?._selectedOv;
                if (selOv && selOv._cardPresetKey) return String(selOv._cardPresetKey);
                const curTask = window._reelsState?.tasks?.[window._reelsState?.selectedIdx];
                return curTask?._cardPresetKey ? String(curTask._cardPresetKey) : '';
            }
            if (this._mode === 'subtitle') {
                const sel = document.getElementById('reels-preset-select');
                if (sel?.value) return String(sel.value);
                const curTask = window._reelsState?.tasks?.[window._reelsState?.selectedIdx];
                return curTask?._subtitlePreset ? String(curTask._subtitlePreset) : '';
            }
            if (this._mode === 'scroll') {
                const selOv = window._reelsState?.overlayPanel?._selectedOv;
                if (selOv && selOv.type === 'scroll' && selOv.scroll_style_preset) return String(selOv.scroll_style_preset);
                const sel = document.getElementById('rop-scroll-style-preset');
                return sel?.value ? String(sel.value) : '';
            }
            return '';
        }

        refreshActiveHighlight() {
            if (!this._root || !this._isOpen) return;
            const activeId = this._getActiveStyleId();
            this._root.querySelectorAll('.red-card').forEach((card) => {
                card.classList.toggle('is-active', Boolean(activeId && card.dataset.itemId === activeId));
            });
        }

        _renderGrid() {
            const grid = this._root?.querySelector('#red-grid');
            const royaltyHost = this._root?.querySelector('#red-bgm-royalty-host');
            const emptyEl = this._root?.querySelector('#red-empty');
            const statusEl = this._root?.querySelector('#red-footer-status');
            if (!grid) return;

            this._clearPendingRenders();

            // 联网免版权配乐库视图：直接挂载在侧栏主区内
            if (this._mode === 'bgm' && this._bgmView === 'royalty') {
                grid.style.display = 'none';
                grid.innerHTML = '';
                if (emptyEl) emptyEl.style.display = 'none';
                if (royaltyHost) {
                    royaltyHost.style.display = 'block';
                    if (window.ReelsRoyaltyAudio && typeof window.ReelsRoyaltyAudio.mountInlineRoyaltyAudioBrowser === 'function') {
                        window.ReelsRoyaltyAudio.mountInlineRoyaltyAudioBrowser(royaltyHost, { mode: 'bgm' });
                    } else {
                        royaltyHost.innerHTML = '<div class="red-empty">免版权云库模块加载中...</div>';
                    }
                }
                if (statusEl) statusEl.textContent = '☁️ 联网免版权配乐库 (CC0 / CC-BY) · 点试听或一键设为当前配乐';
                return;
            }

            if (royaltyHost) royaltyHost.style.display = 'none';
            grid.style.display = '';
            grid.innerHTML = '';
            grid.className = `red-grid red-grid-${this._mode}`;

            const query = String(this._searchQuery || '').trim().toLowerCase();
            const tokens = query ? query.split(/\s+/).filter(Boolean) : [];
            const activeId = this._getActiveStyleId();

            const paintMap = new WeakMap();
            const scrollRoot = this._root.querySelector('#red-body');

            if (typeof IntersectionObserver === 'function') {
                this._io = new IntersectionObserver((obsEntries) => {
                    for (const ent of obsEntries) {
                        if (!ent.isIntersecting) continue;
                        const cvs = ent.target;
                        const fn = paintMap.get(cvs);
                        if (fn) {
                            this._io.unobserve(cvs);
                            this._enqueueCanvasPaint(cvs, fn);
                        }
                    }
                }, { root: scrollRoot, rootMargin: '140px 0px' });
            }

            const registerCanvas = (cvs, fn) => {
                if (this._io) {
                    paintMap.set(cvs, fn);
                    this._io.observe(cvs);
                } else {
                    this._enqueueCanvasPaint(cvs, fn);
                }
            };

            let shownCount = 0;
            let hasAsyncSvg = false;

            if (this._mode === 'decor') {
                const entries = this._getDecorEntries();
                const cleanOn = this._isCleanBorderEnabled();
                if (typeof window.ReelsXmasCanvaFrames?.primeCanvaXmasFrames === 'function') {
                    try { window.ReelsXmasCanvaFrames.primeCanvaXmasFrames(); } catch (_) {}
                }
                const frag = document.createDocumentFragment();
                for (const [id, cfg] of entries) {
                    const kind = _getDecorKind(id, cfg);
                    const cat = cfg.category || 'stars';
                    if (this._decorKind !== 'all' && kind !== this._decorKind) continue;
                    if (!_decorMatchesTheme(cat, this._decorTheme)) continue;
                    if (tokens.length) {
                        const hay = `${id} ${cfg.name || ''} ${cat} ${kind}`.toLowerCase();
                        if (!tokens.every(tok => hay.includes(tok))) continue;
                    }
                    shownCount++;
                    if (id.startsWith('canva_') || id.startsWith('xmas_corner_')) hasAsyncSvg = true;

                    const kMeta = DECOR_KIND_META[kind] || DECOR_KIND_META.static_border;
                    const card = document.createElement('button');
                    card.type = 'button';
                    card.className = `red-card red-card-decor${activeId === id ? ' is-active' : ''}`;
                    card.dataset.itemId = id;
                    card.title = `${cfg.name}（点击立即预览与应用）`;

                    const thumbWrap = document.createElement('div');
                    thumbWrap.className = 'red-thumb-wrap red-thumb-916';
                    const cvs = document.createElement('canvas');
                    cvs.width = 108;
                    cvs.height = 172;
                    cvs.className = 'red-thumb-canvas';
                    cvs.dataset.decorId = id;
                    thumbWrap.appendChild(cvs);

                    const badge = document.createElement('span');
                    badge.className = `red-card-badge red-badge-${kind}`;
                    badge.textContent = kMeta.badge;
                    thumbWrap.appendChild(badge);

                    const title = document.createElement('div');
                    title.className = 'red-card-title';
                    title.textContent = cfg.name || id;

                    card.appendChild(thumbWrap);
                    card.appendChild(title);
                    card.addEventListener('click', (e) => {
                        e.preventDefault();
                        const panel = window._reelsState?.decorPanel;
                        if (panel && typeof panel.applyPreset === 'function') {
                            panel.applyPreset(id);
                            if (window._reelsInspectorActiveTab !== 'decor' && typeof window.reelsInspectorSwitch === 'function') {
                                window.reelsInspectorSwitch('decor', null, { skipAutoDrawer: true });
                            }
                            this.refreshActiveHighlight();
                        }
                    });
                    frag.appendChild(card);

                    registerCanvas(cvs, (c) => this._paintDecorThumb(c, id, cfg, kind, cleanOn));
                }
                grid.appendChild(frag);
            } else if (this._mode === 'sticker') {
                const entries = this._getStickerEntries();
                const frag = document.createDocumentFragment();
                for (const item of entries) {
                    const cls = _classifySticker(item);
                    if (this._stickerType !== 'all' && cls.typeGroup !== this._stickerType) continue;
                    if (this._stickerTheme !== 'all' && !cls.themes.includes(this._stickerTheme)) continue;
                    if (tokens.length) {
                        const hay = `${item.id} ${item.label || ''} ${item.category || ''} ${item.subGroup || ''} ${item.keywords || ''} ${cls.typeGroup} ${cls.themes.join(' ')}`.toLowerCase();
                        if (!tokens.every(tok => hay.includes(tok))) continue;
                    }
                    shownCount++;
                    if (String(item.id || '').startsWith('canva_xmas_')) hasAsyncSvg = true;

                    const card = document.createElement('button');
                    card.type = 'button';
                    card.className = `red-card red-card-sticker${activeId === item.id ? ' is-active' : ''}`;
                    card.dataset.itemId = item.id;
                    card.title = `${item.emoji || ''} ${item.label}（点击应用到画面）`;

                    const cvs = document.createElement('canvas');
                    cvs.width = 64;
                    cvs.height = 64;
                    cvs.className = 'red-sticker-canvas';
                    cvs.dataset.stickerId = item.id;

                    const title = document.createElement('div');
                    title.className = 'red-card-title';
                    title.textContent = item.label || item.id;

                    card.appendChild(cvs);
                    card.appendChild(title);
                    card.addEventListener('click', (e) => {
                        e.preventDefault();
                        const panel = window._reelsState?.stickerPanel;
                        if (panel && typeof panel.addOrApplySticker === 'function') {
                            panel.addOrApplySticker(item.id);
                            if (window._reelsInspectorActiveTab !== 'sticker' && typeof window.reelsInspectorSwitch === 'function') {
                                window.reelsInspectorSwitch('sticker', null, { skipAutoDrawer: true });
                            }
                            this.refreshActiveHighlight();
                        }
                    });
                    frag.appendChild(card);

                    registerCanvas(cvs, (c) => this._paintStickerThumb(c, item));
                }
                grid.appendChild(frag);
            } else if (this._mode === 'intro') {
                const entries = this._getIntroEntries();
                const frag = document.createDocumentFragment();
                for (const [id, cfg] of entries) {
                    const cat = cfg.intro_category || (cfg.intro_layout === 'ring' ? 'ring' : 'curtain');
                    const isNew = Boolean(cfg.intro_is_new);
                    const isXmas = _isChristmasIntroEntry(id, cfg);
                    const catOk = this._introCat === 'all'
                        || (this._introCat === 'featured_new' ? isNew : (this._introCat === 'christmas_all' ? isXmas : cat === this._introCat));
                    if (!catOk) continue;
                    if (tokens.length) {
                        const hay = `${id} ${cfg.name || ''} ${cfg.tag || ''} ${cat}`.toLowerCase();
                        if (!tokens.every(tok => hay.includes(tok))) continue;
                    }
                    shownCount++;

                    const card = document.createElement('button');
                    card.type = 'button';
                    card.className = `red-card red-card-intro${activeId === id ? ' is-active' : ''}`;
                    card.dataset.itemId = id;
                    card.title = `${cfg.name} — ${cfg.tag || ''}`;

                    const thumbWrap = document.createElement('div');
                    thumbWrap.className = 'red-thumb-wrap red-thumb-intro';
                    const cvs = document.createElement('canvas');
                    cvs.width = 72;
                    cvs.height = 114;
                    cvs.className = 'red-thumb-canvas';
                    cvs.dataset.introId = id;
                    thumbWrap.appendChild(cvs);

                    const info = document.createElement('div');
                    info.className = 'red-intro-info';
                    const newTag = isNew ? '<span class="red-new-pill">NEW</span>' : '';
                    info.innerHTML = `
                        <div class="red-intro-name">${_escHtml(cfg.name || id)}${newTag}</div>
                        <div class="red-intro-tag">${_escHtml(cfg.tag || '开场动效')}</div>
                    `;

                    card.appendChild(thumbWrap);
                    card.appendChild(info);
                    card.addEventListener('click', (e) => {
                        e.preventDefault();
                        const panel = window._reelsState?.introPanel;
                        if (panel && typeof panel.applyIntroPreset === 'function') {
                            panel.applyIntroPreset(id);
                            if (window._reelsInspectorActiveTab !== 'intro' && typeof window.reelsInspectorSwitch === 'function') {
                                window.reelsInspectorSwitch('intro', null, { skipAutoDrawer: true });
                            }
                            this.refreshActiveHighlight();
                        }
                    });
                    frag.appendChild(card);

                    registerCanvas(cvs, (c) => this._paintIntroThumb(c, id, cfg));
                }
                grid.appendChild(frag);
            } else if (this._mode === 'hook') {
                const { localItems } = this._getHookEntries();
                const toMediaUrl = window.ReelsHookPanel?.toLocalMediaUrl
                    || window.toLocalMediaUrl
                    || ((p) => `local-media://file?path=${encodeURIComponent(p)}`);
                const unwrapApi = window.ReelsHookPanel?.unwrapApiResponse || ((r) => (r?.success && r?.data ? r.data : r));
                const frag = document.createDocumentFragment();

                for (const it of localItems) {
                    if (this._hookSeries !== 'all' && it.series !== this._hookSeries) continue;
                    if (tokens.length) {
                        const hay = `${it.displayName || ''} ${it.name || ''} ${it.series || ''} ${it.path || ''}`.toLowerCase();
                        if (!tokens.every(tok => hay.includes(tok))) continue;
                    }
                    shownCount++;
                    const normKey = String(it.path || '').trim().replace(/\\/g, '/').toLowerCase();
                    const card = document.createElement('button');
                    card.type = 'button';
                    card.className = `red-card red-card-hook${activeId === normKey ? ' is-active' : ''}`;
                    card.dataset.itemId = normKey;
                    card.title = `${it.displayName} [${it.series}]（悬停播放预览，点击直接拼在当前素材开头）`;

                    const thumbWrap = document.createElement('div');
                    thumbWrap.className = 'red-thumb-wrap red-thumb-916 red-hook-video-wrap';

                    const posterImg = document.createElement('img');
                    posterImg.className = 'red-hook-poster';
                    posterImg.alt = it.displayName || '';
                    posterImg.loading = 'lazy';
                    posterImg.decoding = 'async';
                    if (it.thumbPath) {
                        posterImg.src = toMediaUrl(it.thumbPath);
                    } else {
                        posterImg.style.display = 'none';
                        // Lazily generate & cache crisp poster thumbnail in background for newly imported hooks
                        if (window.electronAPI?.apiCall && !it._thumbRequested) {
                            it._thumbRequested = true;
                            window.electronAPI.apiCall('hook-library/ensure-thumb', { filePath: it.path })
                                .then((raw) => {
                                    const res = unwrapApi(raw);
                                    if (res?.ok && res.thumbPath) {
                                        it.thumbPath = res.thumbPath;
                                        posterImg.src = toMediaUrl(res.thumbPath);
                                        posterImg.style.display = 'block';
                                    }
                                })
                                .catch(() => {});
                        }
                    }
                    thumbWrap.appendChild(posterImg);

                    const badge = document.createElement('span');
                    badge.className = 'red-card-badge red-badge-hook';
                    badge.textContent = it.source === 'cloud' ? '🎬 精选钩子' : '📁 本地钩子';
                    thumbWrap.appendChild(badge);

                    const seriesTag = document.createElement('span');
                    seriesTag.className = 'red-hook-series-pill';
                    seriesTag.textContent = it.series || '开场钩子';
                    thumbWrap.appendChild(seriesTag);

                    const title = document.createElement('div');
                    title.className = 'red-card-title';
                    title.textContent = it.displayName || it.name;

                    card.appendChild(thumbWrap);
                    card.appendChild(title);

                    // Zero-lag lazy hover preview: only mount <video> while pointer hovers the card
                    let hoverVid = null;
                    card.addEventListener('mouseenter', () => {
                        try {
                            if (!hoverVid) {
                                hoverVid = document.createElement('video');
                                hoverVid.className = 'red-hook-video';
                                hoverVid.muted = true;
                                hoverVid.loop = true;
                                hoverVid.playsInline = true;
                                hoverVid.preload = 'auto';
                                hoverVid.src = toMediaUrl(it.path);
                                thumbWrap.insertBefore(hoverVid, badge);
                            }
                            hoverVid.currentTime = 0;
                            hoverVid.play()?.catch?.(() => {});
                        } catch (_) {}
                    });
                    card.addEventListener('mouseleave', () => {
                        try {
                            if (hoverVid) {
                                hoverVid.pause();
                                hoverVid.removeAttribute('src');
                                hoverVid.load();
                                hoverVid.remove();
                                hoverVid = null;
                            }
                        } catch (_) {}
                    });
                    card.addEventListener('click', (e) => {
                        e.preventDefault();
                        const hp = window._reelsState?.hookPanel;
                        if (hp && typeof hp.applyHookVideo === 'function') {
                            hp.applyHookVideo(it.path);
                            if (window._reelsInspectorActiveTab !== 'hook' && typeof window.reelsInspectorSwitch === 'function') {
                                window.reelsInspectorSwitch('hook', null, { skipAutoDrawer: true });
                            }
                            this.refreshActiveHighlight();
                        }
                    });
                    frag.appendChild(card);
                }
                grid.appendChild(frag);
            } else if (this._mode === 'bgm') {
                const tracks = this._getAmbientEntries();
                const frag = document.createDocumentFragment();
                for (const track of tracks) {
                    const grp = _classifyAmbientTrack(track);
                    if (this._ambientCat !== 'all' && grp !== this._ambientCat) continue;
                    if (tokens.length) {
                        const hay = `${track.id} ${track.name || ''} ${track.shortLabel || ''} ${track.mood || ''} ${track.group || ''}`.toLowerCase();
                        if (!tokens.every(tok => hay.includes(tok))) continue;
                    }
                    shownCount++;

                    const card = document.createElement('div');
                    card.className = `red-card red-card-audio${activeId === track.id ? ' is-active' : ''}`;
                    card.dataset.itemId = track.id;
                    card.setAttribute('role', 'button');
                    card.tabIndex = 0;
                    card.title = `${track.name}（点击叠加到当前视频，点喇叭试听）`;
                    card.innerHTML = `
                        <div class="red-audio-top">
                            <span class="red-audio-icon">${_escHtml(track.icon || '🌿')}</span>
                            <div class="red-audio-meta">
                                <div class="red-audio-title">${_escHtml(track.shortLabel || track.name)}</div>
                                <div class="red-audio-mood">${_escHtml(track.mood || 'CC0 无缝循环')}</div>
                            </div>
                        </div>
                        <div class="red-audio-actions">
                            <span class="red-cc0-pill">CC0 免署名</span>
                            <button type="button" class="red-audio-audition-btn" data-audition-id="${_escHtml(track.id)}" title="试听该环境音">🔊 试听</button>
                        </div>
                    `;
                    card.addEventListener('click', (e) => {
                        const audBtn = e.target?.closest?.('.red-audio-audition-btn');
                        if (typeof window.reelsSelectAmbientPresetUI === 'function') {
                            window.reelsSelectAmbientPresetUI(track.id);
                        }
                        if (audBtn && typeof window.reelsToggleAmbientAuditionUI === 'function') {
                            e.stopPropagation();
                            window.reelsToggleAmbientAuditionUI();
                        }
                        this.refreshActiveHighlight();
                    });
                    frag.appendChild(card);
                }
                grid.appendChild(frag);
            } else if (this._mode === 'cta') {
                const entries = this._getCtaEntries();
                const frag = document.createDocumentFragment();
                for (const [id, cfg] of entries) {
                    const ctaCat = _classifyCtaStyle(id, cfg);
                    if (this._ctaCat !== 'all' && ctaCat !== this._ctaCat) continue;
                    if (tokens.length) {
                        const hay = `${id} ${cfg.name || ''} ${ctaCat} ${cfg.default_anim_in || ''}`.toLowerCase();
                        if (!tokens.every(tok => hay.includes(tok))) continue;
                    }
                    shownCount++;

                    const animTag = CTA_ANIM_BADGES[cfg.default_anim_in || 'ring_shake'] || '📳 来电震动';
                    const card = document.createElement('button');
                    card.type = 'button';
                    card.className = `red-card red-card-cta${activeId === id ? ' is-active' : ''}`;
                    card.dataset.itemId = id;
                    card.title = `${cfg.name}（点击立即应用并在画面演示动画）`;

                    const thumbWrap = document.createElement('div');
                    thumbWrap.className = 'red-thumb-wrap red-thumb-cta';
                    const cvs = document.createElement('canvas');
                    cvs.width = 160;
                    cvs.height = 104;
                    cvs.className = 'red-thumb-canvas';
                    cvs.dataset.ctaId = id;
                    thumbWrap.appendChild(cvs);

                    const badge = document.createElement('span');
                    badge.className = 'red-card-badge red-badge-cta';
                    badge.textContent = animTag;
                    thumbWrap.appendChild(badge);

                    const title = document.createElement('div');
                    title.className = 'red-card-title';
                    title.textContent = cfg.name || id;

                    card.appendChild(thumbWrap);
                    card.appendChild(title);
                    card.addEventListener('click', (e) => {
                        e.preventDefault();
                        const dp = window._reelsState?.decorPanel;
                        if (dp && typeof dp.applyCtaPreset === 'function') {
                            dp.applyCtaPreset(id);
                            if (window._reelsInspectorActiveTab !== 'cta' && typeof window.reelsInspectorSwitch === 'function') {
                                window.reelsInspectorSwitch('cta', null, { skipAutoDrawer: true });
                            }
                            this.refreshActiveHighlight();
                        }
                    });
                    frag.appendChild(card);

                    registerCanvas(cvs, (c) => this._paintCtaThumb(c, id, cfg));
                }
                grid.appendChild(frag);
            } else if (this._mode === 'card') {
                const entries = this._getCardEntries();
                const catalog = window.ReelsCardPresetCatalog;
                const favs = new Set(catalog?.getFavorites?.() || []);
                const favFolders = catalog?.getFavoriteFolders?.() || [];
                const activeFolder = this._cardFavFolder ? favFolders.find(f => f.id === this._cardFavFolder) : null;
                const frag = document.createDocumentFragment();
                for (const it of entries) {
                    if (activeFolder) {
                        if (!activeFolder.keys.includes(it.key)) continue;
                    } else if (this._cardCat === 'favorites') {
                        if (!favs.has(it.key)) continue;
                    } else if (this._cardCat === 'christmas') {
                        if (it.category !== 'christmas' && !it.themes?.includes('christmas')) continue;
                    } else if (this._cardCat === 'ph') {
                        if (it.category !== 'ph' && !it.themes?.includes('ph')) continue;
                    } else if (this._cardCat === 'brush') {
                        if (it.category !== 'brush' && !it.themes?.includes('brush')) continue;
                    } else if (this._cardCat !== 'all') {
                        if (it.category !== this._cardCat) continue;
                    }
                    if (tokens.length) {
                        const hay = `${it.code} ${it.title} ${it.categoryLabel} ${it.fontFamily} ${(it.themes || []).join(' ')}`.toLowerCase();
                        if (!tokens.every(tok => hay.includes(tok))) continue;
                    }
                    shownCount++;

                    const isFav = favs.has(it.key);
                    const card = document.createElement('div');
                    card.className = `red-card red-card-preset${activeId === it.key ? ' is-active' : ''}`;
                    card.dataset.itemId = it.key;
                    card.setAttribute('role', 'button');
                    card.tabIndex = 0;
                    card.title = `[${it.code}] ${it.title}（点击立即套用，保留现有文字）`;

                    const thumbWrap = document.createElement('div');
                    thumbWrap.className = 'red-thumb-wrap red-thumb-916';
                    const cvs = document.createElement('canvas');
                    cvs.width = 120;
                    cvs.height = 212;
                    cvs.className = 'red-thumb-canvas';
                    thumbWrap.appendChild(cvs);

                    const badge = document.createElement('span');
                    badge.className = 'red-card-badge red-badge-card';
                    badge.textContent = it.categoryLabel || '卡片';
                    thumbWrap.appendChild(badge);

                    const favBtn = document.createElement('button');
                    favBtn.type = 'button';
                    favBtn.className = `red-card-fav-btn${isFav ? ' is-fav' : ''}`;
                    favBtn.title = isFav ? '取消收藏' : '加入收藏';
                    favBtn.textContent = isFav ? '★' : '☆';
                    favBtn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        const nowFav = catalog?.toggleFavorite?.(it.key);
                        favBtn.classList.toggle('is-fav', Boolean(nowFav));
                        favBtn.textContent = nowFav ? '★' : '☆';
                        this._renderToolbarAndFilters();
                        if (this._cardCat === 'favorites' && !nowFav) this._renderGrid();
                    });
                    thumbWrap.appendChild(favBtn);

                    const title = document.createElement('div');
                    title.className = 'red-card-title';
                    title.textContent = it.title || it.code;

                    card.appendChild(thumbWrap);
                    card.appendChild(title);

                    const applyCard = (e) => {
                        e.preventDefault();
                        if (typeof catalog?.applyPresetToWorkspace === 'function') {
                            catalog.applyPresetToWorkspace(it, { preserveText: true });
                            if (window._reelsInspectorActiveTab !== 'overlay' && typeof window.reelsInspectorSwitch === 'function') {
                                window.reelsInspectorSwitch('overlay', null, { skipAutoDrawer: true });
                            }
                            this.refreshActiveHighlight();
                        }
                    };
                    card.addEventListener('click', applyCard);
                    card.addEventListener('keydown', (e) => {
                        if (e.key === 'Enter' || e.key === ' ') applyCard(e);
                    });
                    frag.appendChild(card);

                    registerCanvas(cvs, (c) => this._paintCardPresetThumb(c, it));
                }
                grid.appendChild(frag);
            } else if (this._mode === 'subtitle') {
                const entries = this._getSubtitlePresetEntries();
                const favs = this._getSubtitleFavorites();
                const frag = document.createDocumentFragment();
                for (const it of entries) {
                    if (this._subtitleCat === 'christmas' && !it.isChristmas) continue;
                    if (this._subtitleCat === 'philippines' && !it.isPhilippines) continue;
                    if (this._subtitleCat === 'glow' && !it.isGlow) continue;
                    if (this._subtitleCat === 'box' && !it.isBox) continue;
                    if (this._subtitleCat === 'favorites' && !favs.has(it.name)) continue;
                    if (this._subtitleCat === 'custom' && !it.isCustom) continue;
                    if (tokens.length) {
                        const hay = `${it.code} ${it.name} ${it.style?.font_family || ''} ${it.style?.anim_in_type || ''} ${it.style?.box_brush_style || ''}`.toLowerCase();
                        if (!tokens.every(tok => hay.includes(tok))) continue;
                    }
                    shownCount++;
                    const isFav = favs.has(it.name);
                    const card = document.createElement('div');
                    card.className = `red-card red-card-subtitle${activeId === it.name ? ' is-active' : ''}`;
                    card.dataset.itemId = it.name;
                    card.setAttribute('role', 'button');
                    card.tabIndex = 0;
                    card.title = `${it.code ? `[${it.code}] ` : ''}${it.name}（点击立即套用 T字幕样式）`;

                    const thumbWrap = document.createElement('div');
                    thumbWrap.className = 'red-thumb-wrap red-thumb-sub';
                    const cvs = document.createElement('canvas');
                    cvs.width = 160;
                    cvs.height = 98;
                    cvs.className = 'red-thumb-canvas';
                    thumbWrap.appendChild(cvs);

                    if (it.code || it.isCustom) {
                        const badge = document.createElement('span');
                        badge.className = 'red-card-badge red-badge-card';
                        badge.textContent = it.isCustom ? '自定义' : it.code;
                        thumbWrap.appendChild(badge);
                    }

                    const favBtn = document.createElement('button');
                    favBtn.type = 'button';
                    favBtn.className = `red-card-fav-btn${isFav ? ' is-fav' : ''}`;
                    favBtn.title = isFav ? '取消收藏' : '加入收藏';
                    favBtn.textContent = isFav ? '★' : '☆';
                    favBtn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        const nowFav = this._toggleSubtitleFavorite(it.name);
                        favBtn.classList.toggle('is-fav', nowFav);
                        favBtn.textContent = nowFav ? '★' : '☆';
                        this._renderToolbarAndFilters();
                        if (this._subtitleCat === 'favorites' && !nowFav) this._renderGrid();
                    });
                    thumbWrap.appendChild(favBtn);

                    const title = document.createElement('div');
                    title.className = 'red-card-title';
                    title.textContent = it.name;

                    card.appendChild(thumbWrap);
                    card.appendChild(title);

                    const applySub = (e) => {
                        e.preventDefault();
                        const hiddenInput = document.getElementById('reels-preset-select');
                        if (hiddenInput) {
                            hiddenInput.value = it.name;
                            if (typeof window.reelsLoadPresetQuick === 'function') window.reelsLoadPresetQuick();
                            else if (typeof window.reelsLoadPreset === 'function') window.reelsLoadPreset();
                        }
                        const span = document.querySelector('#reels-preset-select-trigger span');
                        if (span) {
                            const disp = typeof window.formatSubtitlePresetDisplayName === 'function'
                                ? window.formatSubtitlePresetDisplayName(it.name)
                                : it.name;
                            span.textContent = disp || it.name;
                        }
                        this.refreshActiveHighlight();
                    };
                    card.addEventListener('click', applySub);
                    card.addEventListener('keydown', (e) => {
                        if (e.key === 'Enter' || e.key === ' ') applySub(e);
                    });
                    frag.appendChild(card);

                    registerCanvas(cvs, (c) => this._paintSubtitlePresetThumb(c, it));
                }
                grid.appendChild(frag);
            } else if (this._mode === 'scroll') {
                const entries = this._getScrollPresetEntries();
                const favs = this._getScrollFavorites();
                const frag = document.createDocumentFragment();
                for (const it of entries) {
                    if (this._scrollCat === 'christmas' && !it.isChristmas) continue;
                    if (this._scrollCat === 'newyear' && !it.isNewyear) continue;
                    if (this._scrollCat === 'prayer' && !it.isPrayer) continue;
                    if (this._scrollCat === 'capsule' && !it.isCapsule) continue;
                    if (this._scrollCat === 'vintage' && !it.isVintage) continue;
                    if (this._scrollCat === 'favorites' && !favs.has(it.key)) continue;
                    if (this._scrollCat === 'custom' && !it.isCustom) continue;
                    if (tokens.length) {
                        const hay = `${it.id} ${it.name} ${it.category} ${it.style?.bg_style || ''}`.toLowerCase();
                        if (!tokens.every(tok => hay.includes(tok))) continue;
                    }
                    shownCount++;
                    const isFav = favs.has(it.key);
                    const card = document.createElement('div');
                    card.className = `red-card red-card-scroll${activeId === it.key ? ' is-active' : ''}`;
                    card.dataset.itemId = it.key;
                    card.setAttribute('role', 'button');
                    card.tabIndex = 0;
                    card.title = `[${it.id}] ${it.name}（点击立即套用到滚动字幕）`;

                    const thumbWrap = document.createElement('div');
                    thumbWrap.className = 'red-thumb-wrap red-thumb-916';
                    const cvs = document.createElement('canvas');
                    cvs.width = 114;
                    cvs.height = 186;
                    cvs.className = 'red-thumb-canvas';
                    thumbWrap.appendChild(cvs);

                    const badge = document.createElement('span');
                    badge.className = 'red-card-badge red-badge-card';
                    badge.textContent = it.isCustom ? '自定义' : it.id;
                    thumbWrap.appendChild(badge);

                    const favBtn = document.createElement('button');
                    favBtn.type = 'button';
                    favBtn.className = `red-card-fav-btn${isFav ? ' is-fav' : ''}`;
                    favBtn.title = isFav ? '取消收藏' : '加入收藏';
                    favBtn.textContent = isFav ? '★' : '☆';
                    favBtn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        const nowFav = this._toggleScrollFavorite(it.key);
                        favBtn.classList.toggle('is-fav', nowFav);
                        favBtn.textContent = nowFav ? '★' : '☆';
                        this._renderToolbarAndFilters();
                        if (this._scrollCat === 'favorites' && !nowFav) this._renderGrid();
                    });
                    thumbWrap.appendChild(favBtn);

                    const title = document.createElement('div');
                    title.className = 'red-card-title';
                    title.textContent = it.name;

                    card.appendChild(thumbWrap);
                    card.appendChild(title);

                    const applyScroll = (e) => {
                        e.preventDefault();
                        const op = window._reelsState?.overlayPanel;
                        if (op) {
                            const raw = op.videoCanvas?.overlayMgr?.overlays || [];
                            let targetScroll = (op._selectedOv && op._selectedOv.type === 'scroll')
                                ? op._selectedOv
                                : raw.find(o => o && o.type === 'scroll');
                            if (!targetScroll && typeof op._addScrollOverlay === 'function') {
                                op._addScrollOverlay();
                                targetScroll = op._selectedOv;
                            } else if (targetScroll && op._selectedOv?.id !== targetScroll.id && typeof op.selectOverlay === 'function') {
                                op.selectOverlay(targetScroll, { allowAutoSwitch: false });
                            }
                            if (typeof op._applyScrollStylePresetByKey === 'function') {
                                op._applyScrollStylePresetByKey(it.key);
                            }
                            this.refreshActiveHighlight();
                        }
                    };
                    card.addEventListener('click', applyScroll);
                    card.addEventListener('keydown', (e) => {
                        if (e.key === 'Enter' || e.key === ' ') applyScroll(e);
                    });
                    frag.appendChild(card);

                    registerCanvas(cvs, (c) => this._paintScrollPresetThumb(c, it));
                }
                grid.appendChild(frag);
            }

            if (emptyEl) emptyEl.style.display = shownCount === 0 ? 'block' : 'none';
            if (statusEl) {
                const labelMap = {
                    decor: '边框与点缀',
                    sticker: '贴纸与小图标',
                    intro: '开场效果',
                    hook: '钩子视频系列',
                    bgm: '内置环境音',
                    cta: '邀约动画卡片',
                    card: '卡片与小话预设',
                    subtitle: 'T字幕默认效果',
                    scroll: '滚动字幕样式',
                };
                statusEl.textContent = `当前筛选：${labelMap[this._mode] || ''} 共 ${shownCount} 款 · 点击套用 · 点右上「⛶ 窗口预览」展开大窗`;
            }

            if (hasAsyncSvg) {
                const repaintLater = () => {
                    if (!this._isOpen || !this._root) return;
                    if (this._mode === 'decor') {
                        const cleanOn = this._isCleanBorderEnabled();
                        const styles = window.ReelsOverlay?.DECOR_OVERLAY_STYLES || {};
                        this._root.querySelectorAll('canvas[data-decor-id^="canva_"]').forEach((cvs) => {
                            const id = cvs.dataset.decorId;
                            if (id && styles[id]) {
                                this._paintDecorThumb(cvs, id, styles[id], _getDecorKind(id, styles[id]), cleanOn, true);
                            }
                        });
                    } else if (this._mode === 'sticker') {
                        const map = window.HOLIDAY_ICON_MAP || {};
                        this._root.querySelectorAll('canvas[data-sticker-id^="canva_xmas_"]').forEach((cvs) => {
                            const id = cvs.dataset.stickerId;
                            if (id && map[id]) {
                                this._paintStickerThumb(cvs, map[id]);
                            }
                        });
                    }
                };
                this._repaintTimers.push(setTimeout(repaintLater, 360));
                this._repaintTimers.push(setTimeout(repaintLater, 950));
            }
        }

        _paintDecorThumb(cvs, id, cfg, kind, cleanOn, forceRedraw = false) {
            const ctx = cvs.getContext('2d');
            if (!ctx) return;
            const W = cvs.width;
            const H = cvs.height;
            const cacheKey = `decor:${id}:${cleanOn ? 1 : 0}`;
            if (!forceRedraw && this._thumbCache.has(cacheKey) && !id.startsWith('canva_')) {
                try {
                    ctx.clearRect(0, 0, W, H);
                    ctx.drawImage(this._thumbCache.get(cacheKey), 0, 0);
                    return;
                } catch (_) {}
            }

            const grad = ctx.createLinearGradient(0, 0, W, H);
            grad.addColorStop(0, '#0f172a');
            grad.addColorStop(0.55, '#1e293b');
            grad.addColorStop(1, '#0b1120');
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, W, H);

            ctx.save();
            ctx.strokeStyle = 'rgba(255,255,255,0.12)';
            ctx.lineWidth = 1;
            ctx.setLineDash([3, 3]);
            ctx.strokeRect(W * 0.16, H * 0.24, W * 0.68, H * 0.52);
            ctx.restore();

            const ReelsOverlay = window.ReelsOverlay;
            if (ReelsOverlay && typeof ReelsOverlay.createDecorOverlay === 'function' && typeof ReelsOverlay.drawOverlay === 'function') {
                const fakeOv = ReelsOverlay.createDecorOverlay({
                    decor_style: id,
                    x: 0,
                    y: 0,
                    w: 1080,
                    h: 1920,
                    start: 0,
                    end: 9999,
                });
                if (cleanOn && kind !== 'particle_fx') {
                    fakeOv.decor_floating_particles = false;
                    fakeOv.decor_glow_stars = false;
                    fakeOv.decor_snowflakes = false;
                }
                ctx.save();
                ctx.scale(W / 1080, H / 1920);
                try {
                    ReelsOverlay.drawOverlay(ctx, fakeOv, 1.35, 1080, 1920);
                } catch (_) {}
                ctx.restore();
            }

            if (!id.startsWith('canva_')) {
                try {
                    const snap = document.createElement('canvas');
                    snap.width = W;
                    snap.height = H;
                    snap.getContext('2d')?.drawImage(cvs, 0, 0);
                    this._thumbCache.set(cacheKey, snap);
                } catch (_) {}
            }
        }

        _paintStickerThumb(cvs, item) {
            const ctx = cvs.getContext('2d');
            if (!ctx) return;
            ctx.clearRect(0, 0, cvs.width, cvs.height);
            if (typeof window.drawHolidayStickerIcon === 'function') {
                try {
                    window.drawHolidayStickerIcon(ctx, item.id, cvs.width / 2, cvs.height / 2, 50, {
                        angleDeg: 0,
                        timeSec: 0.42,
                        shadow: !(item.isLuxuryLightIcon || item.isNeonWordIcon || item.isWarningApocalypseIcon || item.isPetTitleCard || item.isXmasPerimeterIcon || item.isCanvaMiniFrame),
                        thumbnail: true,
                    });
                } catch (_) {}
            }
        }

        _paintIntroThumb(cvs, id, cfg) {
            const ctx = cvs.getContext('2d');
            if (!ctx) return;
            const W = cvs.width;
            const H = cvs.height;

            const bg = ctx.createLinearGradient(0, 0, 0, H);
            bg.addColorStop(0, '#1e3a5f');
            bg.addColorStop(0.5, '#0f172a');
            bg.addColorStop(1, '#1e1b4b');
            ctx.fillStyle = bg;
            ctx.fillRect(0, 0, W, H);

            if (cfg.intro_layout === 'audio_only') {
                ctx.save();
                ctx.strokeStyle = '#fbbf24';
                ctx.lineWidth = 2;
                const bars = [14, 28, 44, 62, 38, 54, 24, 16];
                const gap = W / (bars.length + 1);
                bars.forEach((bh, i) => {
                    const bx = gap * (i + 1);
                    ctx.beginPath();
                    ctx.moveTo(bx, H / 2 - bh / 2);
                    ctx.lineTo(bx, H / 2 + bh / 2);
                    ctx.stroke();
                });
                ctx.restore();
                return;
            }

            if (cfg.intro_layout === 'capcut_pro_motion') {
                // Warm cinema scenic preview backdrop so optical blur / glass / knockout / split-3 thumbnails shine crisply!
                const sc = ctx.createLinearGradient(0, 0, W, H);
                sc.addColorStop(0, '#1B2A4A');
                sc.addColorStop(0.45, '#5C2C38');
                sc.addColorStop(0.8, '#9A4B26');
                sc.addColorStop(1, '#1E1B2E');
                ctx.fillStyle = sc;
                ctx.fillRect(0, 0, W, H);
                const sun = ctx.createRadialGradient(W * 0.52, H * 0.44, 2, W * 0.52, H * 0.44, W * 0.55);
                sun.addColorStop(0, 'rgba(254, 240, 138, 0.85)');
                sun.addColorStop(0.5, 'rgba(249, 115, 22, 0.35)');
                sun.addColorStop(1, 'rgba(249, 115, 22, 0)');
                ctx.fillStyle = sun;
                ctx.fillRect(0, 0, W, H);
            }

            const ReelsOverlay = window.ReelsOverlay;
            if (ReelsOverlay && typeof ReelsOverlay.createIntroCountdownOverlay === 'function' && typeof ReelsOverlay.drawOverlay === 'function') {
                try {
                    const ov = ReelsOverlay.createIntroCountdownOverlay({ intro_style: id });
                    const dur = Math.max(0.8, Number(ov.end || 2.6));
                    const capcutSnapFrac = {
                        capcut_08_knockout_zoom_through: 0.28,
                        capcut_06_dslr_viewfinder: 0.48,
                        capcut_05_ios_notification: 0.45,
                        capcut_07_voice_wave_bar: 0.46,
                        capcut_04_split3_assemble: 0.32,
                        capcut_10_whip_swirl_zoom: 0.22,
                    };
                    const sampleT = capcutSnapFrac[id]
                        ? dur * capcutSnapFrac[id]
                        : Math.min(dur * 0.42, 0.95);
                    ctx.save();
                    ctx.scale(W / 1080, H / 1920);
                    ReelsOverlay.drawOverlay(ctx, ov, sampleT, 1080, 1920);
                    ctx.restore();
                } catch (_) {}
            }
        }

        _paintCtaThumb(cvs, id) {
            const ctx = cvs.getContext('2d');
            if (!ctx) return;
            const W = cvs.width;
            const H = cvs.height;
            const cacheKey = `cta:${id}`;
            if (this._thumbCache.has(cacheKey)) {
                try {
                    ctx.clearRect(0, 0, W, H);
                    ctx.drawImage(this._thumbCache.get(cacheKey), 0, 0);
                    return;
                } catch (_) {}
            }

            // 模拟暖夜视频底片
            const bg = ctx.createLinearGradient(0, 0, W, H);
            bg.addColorStop(0, '#1e293b');
            bg.addColorStop(0.5, '#0f172a');
            bg.addColorStop(1, '#1e1b4b');
            ctx.fillStyle = bg;
            ctx.fillRect(0, 0, W, H);

            const ReelsOverlay = window.ReelsOverlay;
            if (ReelsOverlay && typeof ReelsOverlay.createPhoneCtaOverlay === 'function' && typeof ReelsOverlay.drawOverlay === 'function') {
                try {
                    const fakeOv = ReelsOverlay.createPhoneCtaOverlay({
                        cta_style_id: id,
                        cta_mode: 'text',
                        x: 60,
                        y: 120,
                        w: 960,
                        h: 360,
                        start: 0,
                        end: 9999,
                        anim_in_type: 'none',
                        cta_loop_anim: 'none',
                        body_text: 'Message WhatsApp\nat +1 (315) 277-2179\nFree Bible Study',
                    });
                    const scale = W / 1080;
                    ctx.save();
                    ctx.scale(scale, scale);
                    ReelsOverlay.drawOverlay(ctx, fakeOv, 1.0, 1080, 702);
                    ctx.restore();
                } catch (_) {}
            }

            try {
                const snap = document.createElement('canvas');
                snap.width = W;
                snap.height = H;
                snap.getContext('2d')?.drawImage(cvs, 0, 0);
                this._thumbCache.set(cacheKey, snap);
            } catch (_) {}
        }

        _paintCardPresetThumb(cvs, item) {
            const ctx = cvs.getContext('2d');
            if (!ctx || !item) return;
            const W = cvs.width;
            const H = cvs.height;
            const cacheKey = `card:${item.key}`;
            if (!item.isCustom && this._thumbCache.has(cacheKey)) {
                try {
                    ctx.clearRect(0, 0, W, H);
                    ctx.drawImage(this._thumbCache.get(cacheKey), 0, 0);
                    return;
                } catch (_) {}
            }
            if (typeof window.ReelsCardPresetCatalog?.paintCardThumb === 'function') {
                window.ReelsCardPresetCatalog.paintCardThumb(cvs, item, null);
            }
            if (!item.isCustom) {
                try {
                    const snap = document.createElement('canvas');
                    snap.width = W;
                    snap.height = H;
                    snap.getContext('2d')?.drawImage(cvs, 0, 0);
                    this._thumbCache.set(cacheKey, snap);
                } catch (_) {}
            }
        }

        _paintSubtitlePresetThumb(cvs, item) {
            const ctx = cvs.getContext('2d');
            if (!ctx || !item) return;
            const W = cvs.width;
            const H = cvs.height;
            const cacheKey = `subtitle:${item.name}`;
            if (!item.isCustom && this._thumbCache.has(cacheKey)) {
                try {
                    ctx.clearRect(0, 0, W, H);
                    ctx.drawImage(this._thumbCache.get(cacheKey), 0, 0);
                    return;
                } catch (_) {}
            }

            const bg = ctx.createLinearGradient(0, 0, W, H);
            bg.addColorStop(0, item.isChristmas ? '#2a1218' : '#111827');
            bg.addColorStop(0.55, item.isChristmas ? '#142922' : '#1e293b');
            bg.addColorStop(1, '#0b1120');
            ctx.fillStyle = bg;
            ctx.fillRect(0, 0, W, H);

            if (typeof window.ReelsCanvasRenderer === 'function') {
                try {
                    if (!this._sharedSubPreviewCanvas) {
                        this._sharedSubPreviewCanvas = document.createElement('canvas');
                        this._sharedSubPreviewCanvas.width = 540;
                        this._sharedSubPreviewCanvas.height = 330;
                        this._sharedSubPreviewRenderer = new window.ReelsCanvasRenderer(this._sharedSubPreviewCanvas);
                    }
                    const sCvs = this._sharedSubPreviewCanvas;
                    const sCtx = sCvs.getContext('2d');
                    sCtx.clearRect(0, 0, sCvs.width, sCvs.height);
                    const merged = (typeof window.ReelsStyleEngine?.mergeStyle === 'function')
                        ? window.ReelsStyleEngine.mergeStyle(item.style)
                        : { ...item.style };
                    const previewStyle = {
                        ...merged,
                        pos_x: 0.5,
                        pos_y: 0.50,
                        fontsize: Math.min(96, Math.max(46, Number(merged.fontsize) || 68)),
                        wrap_width_percent: 88,
                        ambient_lighting_enabled: false,
                        global_mask_enabled: false,
                    };
                    const sampleSeg = item.isChristmas
                        ? { start: 0, end: 3, text: 'Merry Christmas', words: [{ word: 'Merry', start: 0, end: 1.2 }, { word: 'Christmas', start: 1.2, end: 3 }] }
                        : (item.isPhilippines
                            ? { start: 0, end: 3, text: 'Salamat Diyos', words: [{ word: 'Salamat', start: 0, end: 1.2 }, { word: 'Diyos', start: 1.2, end: 3 }] }
                            : { start: 0, end: 3, text: 'Grace & Peace', words: [{ word: 'Grace', start: 0, end: 1.0 }, { word: '&', start: 1.0, end: 1.6 }, { word: 'Peace', start: 1.6, end: 3 }] });
                    sCtx.save();
                    sCtx.scale(0.5, 0.5);
                    this._sharedSubPreviewRenderer.setContextSegments?.([sampleSeg]);
                    this._sharedSubPreviewRenderer.renderSubtitle(previewStyle, sampleSeg, 1.55, 1080, 660);
                    sCtx.restore();
                    ctx.drawImage(sCvs, 0, 0, W, H);
                } catch (_) {}
            }

            if (!item.isCustom) {
                try {
                    const snap = document.createElement('canvas');
                    snap.width = W;
                    snap.height = H;
                    snap.getContext('2d')?.drawImage(cvs, 0, 0);
                    this._thumbCache.set(cacheKey, snap);
                } catch (_) {}
            }
        }

        _paintScrollPresetThumb(cvs, item) {
            const ctx = cvs.getContext('2d');
            if (!ctx || !item) return;
            const W = cvs.width;
            const H = cvs.height;
            const cacheKey = `scroll:${item.key}`;
            if (!item.isCustom && this._thumbCache.has(cacheKey)) {
                try {
                    ctx.clearRect(0, 0, W, H);
                    ctx.drawImage(this._thumbCache.get(cacheKey), 0, 0);
                    return;
                } catch (_) {}
            }

            const bg = ctx.createLinearGradient(0, 0, 0, H);
            bg.addColorStop(0, '#090d16');
            bg.addColorStop(0.5, '#1e1b2e');
            bg.addColorStop(1, '#2d1c16');
            ctx.fillStyle = bg;
            ctx.fillRect(0, 0, W, H);

            if (window.ReelsOverlay && typeof window.ReelsOverlay.drawOverlay === 'function') {
                try {
                    const base = typeof window.ReelsOverlay.createScrollOverlay === 'function'
                        ? window.ReelsOverlay.createScrollOverlay()
                        : {};
                    const sampleOv = {
                        ...base,
                        ...(item.style || {}),
                        id: '__scroll_drawer_thumb__',
                        type: 'scroll',
                        scroll_title: item.isChristmas ? 'Christmas Prayer' : 'Daily Prayer',
                        content: 'Lord Jesus,\nBless this home\nwith peace and joy.\nAmen.',
                        x: 40,
                        y: 440,
                        w: 1000,
                        h: 980,
                        scroll_from_y: 880,
                        scroll_to_y: -240,
                        start: 0,
                        end: 12,
                        scroll_speed: 0.75,
                        scroll_end_y_auto: false,
                        scroll_static: false,
                        opacity: 255,
                    };
                    ctx.save();
                    ctx.scale(W / 1080, H / 1920);
                    window.ReelsOverlay.drawOverlay(ctx, sampleOv, 3.0, 1080, 1920);
                    ctx.restore();
                } catch (_) {}
            }

            if (!item.isCustom) {
                try {
                    const snap = document.createElement('canvas');
                    snap.width = W;
                    snap.height = H;
                    snap.getContext('2d')?.drawImage(cvs, 0, 0);
                    this._thumbCache.set(cacheKey, snap);
                } catch (_) {}
            }
        }
    }

    const drawerInstance = new ReelsEffectDrawerController();
    window.ReelsEffectDrawer = drawerInstance;
    window.ReelsEffectDrawerController = ReelsEffectDrawerController;
})();
