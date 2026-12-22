/**
 * reels-hook-panel.js — 独立「🪝 钩子视频系列」拼接开场视频工作台
 *
 * 与「🎬 开场（矢量实时叠加）」彻底分离，专注管理拼接在正文之前的独立开场钩子视频 (.mp4/.mov)：
 * - 0 增大安装包体积：支持本地文件夹/拖拽导入系列分类 + 按需本地渲染内置开场动画为 1080x1920 高清 MP4
 * - 复用底层 task.hookFile / hookTrimStart / hookTrimEnd / hookSpeed 与 V1/V2 预览 + concatVideo 导出拼接
 * - 支持按范围一键套用（仅本页 / 本标签页 / 当前队列 / 全部任务）及队列随机轮换分配不同钩子
 */
(function (root) {
    'use strict';

    const HOOK_LIBRARY_STORAGE_KEY = 'videokit_reels_hook_video_library_v1';
    const HOOK_VIDEO_EXT_RE = /\.(mp4|mov|mkv|webm|m4v)(\?|#|$)/i;

    const BUILTIN_HOOK_VIDEO_TEMPLATES = [
        {
            id: 'hook_tpl_envelope_xmas_ig',
            introStyle: 'intro_envelope_card_xmas_ig',
            name: '💌 圣诞圣光信封拆封贺卡 (IG同款)',
            shortName: '圣诞圣光信封拆封',
            series: '圣诞信封系列',
            tag: 'S弯星尘飞入 + 红火漆金十字爆光 + 圣诞贺卡升起',
            duration: 4.6,
            fileName: 'hook_envelope_card_xmas_ig.mp4',
            accent: '#DC2626',
        },
        {
            id: 'hook_tpl_envelope_faith',
            introStyle: 'intro_envelope_card_faith_blessing',
            name: '✝️ 圣光火漆拆封祝福信封',
            shortName: '圣光祝福信封拆封',
            series: '圣诞信封系列',
            tag: '暖金圣殿光芒 + 火漆金十字破封 + 信仰祝福卡',
            duration: 4.4,
            fileName: 'hook_envelope_card_faith.mp4',
            accent: '#F59E0B',
        },
        {
            id: 'hook_tpl_envelope_nye_2027',
            introStyle: 'intro_envelope_card_nye_2027',
            name: '🎆 跨年 2026→2027 鎏金信封拆封',
            shortName: '跨年2027鎏金信封',
            series: '跨年2027系列',
            tag: '璀璨星夜 + 黑金绸带信封 + 2026→2027鎏金卡',
            duration: 4.4,
            fileName: 'hook_envelope_card_nye_2027.mp4',
            accent: '#FACC15',
        },
        {
            id: 'hook_tpl_ae_gold_foil_card',
            introStyle: 'xmas_ae_051_card3d_gold_foil_flip',
            name: '💌 AE 3D鎏金圣诞贺卡翻开',
            shortName: 'AE 3D鎏金翻卡',
            series: '圣诞信封系列',
            tag: '红金立体压纹贺卡3D绕轴翻开揭幕',
            duration: 3.2,
            fileName: 'hook_ae_3d_gold_foil_card.mp4',
            accent: '#B91C1C',
        },
        {
            id: 'hook_tpl_ae_bethlehem',
            introStyle: 'xmas_ae_001_bethlehem_vortex',
            name: '✨ AE 伯利恒金星旋涡降临',
            shortName: '伯利恒金星旋涡',
            series: '圣光开场系列',
            tag: '3D金色螺旋星尘汇聚 + 圣星光束扫描',
            duration: 3.4,
            fileName: 'hook_ae_bethlehem_vortex.mp4',
            accent: '#FDE047',
        },
        {
            id: 'hook_tpl_curtain_red',
            introStyle: 'curtain_red_reveal',
            name: '🎭 剧场红丝绒幕布拉开',
            shortName: '红丝绒幕布拉开',
            series: '经典揭幕系列',
            tag: '高端剧场红丝绒帷幕对开揭幕',
            duration: 3.2,
            fileName: 'hook_curtain_red_reveal.mp4',
            accent: '#E11D48',
        },
        {
            id: 'hook_tpl_dove_xmas',
            introStyle: 'intro_en_drone_dove_xmas',
            name: '🕊️ 无人机振翅白鸽 Merry Christmas',
            shortName: '无人机白鸽圣诞',
            series: '圣光开场系列',
            tag: '夜空无人机群先拼白鸽再化双色圣诞英文',
            duration: 4.2,
            fileName: 'hook_drone_dove_xmas.mp4',
            accent: '#38BDF8',
        },
        {
            id: 'hook_tpl_willow_nye',
            introStyle: 'intro_en_willow_nye',
            name: '🎆 迪士尼垂柳金烟花 Happy New Year',
            shortName: '垂柳金烟花跨年',
            series: '跨年2027系列',
            tag: '长曝光垂柳金雨烟花点亮高定新年大字',
            duration: 4.0,
            fileName: 'hook_willow_pyro_nye.mp4',
            accent: '#FBBF24',
        },
        {
            id: 'hook_tpl_curtain_crimson_3layer',
            introStyle: 'xmas_viral_01_curtain_crimson_3layer',
            name: '🎄 红金丝绒+白纱圣诞串灯三层拉开',
            shortName: '红金圣诞三层灯帘',
            series: '多层圣诞门帘系列',
            tag: '红金丝绒→白纱彩灯→金色珠帘层层错落拉开',
            duration: 3.8,
            fileName: 'hook_xmas_curtain_crimson_3layer.mp4',
            accent: '#DC2626',
        },
        {
            id: 'hook_tpl_curtain_emerald_3layer',
            introStyle: 'xmas_viral_02_curtain_emerald_3layer',
            name: '🌲 墨绿丝绒+星光珠帘圣诞彩灯三层拉开',
            shortName: '墨绿圣诞三层灯帘',
            series: '多层圣诞门帘系列',
            tag: '圣诞墨绿丝绒→香槟星纱→冰晶珠帘层层揭幕',
            duration: 3.8,
            fileName: 'hook_xmas_curtain_emerald_3layer.mp4',
            accent: '#059669',
        },
        {
            id: 'hook_tpl_angel_wings',
            introStyle: 'xmas_viral_12_angel_wings_unfold',
            name: '🪽 发光天使双翼徐徐展开撒金羽',
            shortName: '圣光天使羽翼展开',
            series: '圣光开场系列',
            tag: '金色天使羽翼振翅展开飘洒星尘揭示正文',
            duration: 3.4,
            fileName: 'hook_xmas_angel_wings.mp4',
            accent: '#F59E0B',
        },
        {
            id: 'hook_tpl_advent_25',
            introStyle: 'xmas_viral_08_advent_25_door',
            name: '🗓️ 降临节日历 25 号金门弹开爆光',
            shortName: '降临日历25号金门',
            series: '圣诞奇观系列',
            tag: '复古红金25号圣诞日历双门对开圣光涌出',
            duration: 3.4,
            fileName: 'hook_xmas_advent_25.mp4',
            accent: '#B91C1C',
        },
    ];

    function _esc(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function _normalizePathKey(p) {
        return String(p || '').trim().replace(/\\/g, '/').toLowerCase();
    }

    function _unwrapApiResponse(raw) {
        if (!raw || typeof raw !== 'object') return { ok: false, reason: '后端未返回有效数据' };
        if (raw.success === false) {
            return { ok: false, reason: raw.error || raw.reason || '接口调用失败' };
        }
        if (raw.success === true && raw.data && typeof raw.data === 'object') {
            return raw.data;
        }
        return raw;
    }

    async function _invokeHookApi(endpoint, payload = {}) {
        if (typeof window === 'undefined' || typeof window.electronAPI?.apiCall !== 'function') {
            return { ok: false, reason: '当前环境不支持桌面端本地钩子接口' };
        }
        try {
            const raw = await window.electronAPI.apiCall(endpoint, payload);
            return _unwrapApiResponse(raw);
        } catch (err) {
            return { ok: false, reason: err?.message || String(err) };
        }
    }

    function _toLocalMediaUrl(absPath) {
        const raw = String(absPath || '').trim();
        if (!raw) return '';
        if (/^(?:local-media|file|https?|blob|data):/i.test(raw)) return raw;
        if (typeof window !== 'undefined' && typeof window.toLocalMediaUrl === 'function') {
            return window.toLocalMediaUrl(raw);
        }
        return `local-media://file?path=${encodeURIComponent(raw)}`;
    }

    function _loadStoredHookLibrary() {
        try {
            const raw = localStorage.getItem(HOOK_LIBRARY_STORAGE_KEY);
            const parsed = raw ? JSON.parse(raw) : [];
            if (!Array.isArray(parsed)) return [];
            return parsed.filter((it) => it && typeof it.path === 'string' && it.path.trim());
        } catch (_) {
            return [];
        }
    }

    function _saveStoredHookLibrary(items) {
        try {
            localStorage.setItem(HOOK_LIBRARY_STORAGE_KEY, JSON.stringify((items || []).slice(0, 400)));
        } catch (_) {}
    }

    function _getSelectedTaskSafe() {
        const rs = typeof window !== 'undefined' ? window._reelsState : null;
        if (!rs || !Array.isArray(rs.tasks) || !rs.tasks.length) return null;
        if (rs.selectedIdx >= 0 && rs.tasks[rs.selectedIdx]) return rs.tasks[rs.selectedIdx];
        return null;
    }

    function _collectHookScopeTasks(scope = 'folder') {
        const rs = typeof window !== 'undefined' ? window._reelsState : null;
        const allTasks = Array.isArray(rs?.tasks) ? rs.tasks.filter(Boolean) : [];
        const selected = _getSelectedTaskSafe() || allTasks[0] || null;
        if (scope === 'task') return selected ? [selected] : [];
        if (scope === 'all') return allTasks;
        if (scope === 'tab') {
            if (selected?._batchTabId) {
                const sameTab = allTasks.filter((t) => t && t._batchTabId === selected._batchTabId);
                return sameTab.length ? sameTab : allTasks;
            }
            return allTasks;
        }
        if (selected?._folderQueueId) {
            const sameFolder = allTasks.filter((t) => t && t._folderQueueId === selected._folderQueueId);
            if (sameFolder.length > 1 || allTasks.length <= 1) return sameFolder;
        }
        if (selected?._batchTabId) {
            const sameTab = allTasks.filter((t) => t && t._batchTabId === selected._batchTabId);
            if (sameTab.length) return sameTab;
        }
        return allTasks;
    }

    function _resolveEffectiveTaskHookPath(task) {
        if (!task) return '';
        if (task.hookFile === '__NONE__') return '';
        if (task.hookFile) return String(task.hookFile);
        if (task.hook && task.hook.path) return String(task.hook.path);
        const globalEl = typeof document !== 'undefined' ? document.getElementById('reels-intro-path') : null;
        return globalEl ? String(globalEl.value || '').trim() : '';
    }

    function _syncHookStateToPreviewAndStore(tasksTouched = [], opts = {}) {
        const rs = typeof window !== 'undefined' ? window._reelsState : null;
        const selected = _getSelectedTaskSafe();
        const touchedIds = new Set((tasksTouched || []).map((t) => t?.id).filter(Boolean));
        if (typeof _batchTableState !== 'undefined' && Array.isArray(_batchTableState?.tabs)) {
            for (const tab of _batchTableState.tabs) {
                let dirty = false;
                for (const t of (tab?.tasks || [])) {
                    if (!t) continue;
                    const match = (tasksTouched || []).find((x) => x && (x === t || (x.id && x.id === t.id)));
                    if (match) {
                        t.hookFile = match.hookFile;
                        t.hook = match.hook ? { ...match.hook } : { enabled: Boolean(match.hookFile && match.hookFile !== '__NONE__'), path: (match.hookFile && match.hookFile !== '__NONE__') ? match.hookFile : '' };
                        t.hookTrimStart = match.hookTrimStart;
                        t.hookTrimEnd = match.hookTrimEnd;
                        t.hookSpeed = match.hookSpeed;
                        t.hookMode = match.hookMode;
                        t.hookKeyType = match.hookKeyType;
                        t.hookKeySimilarity = match.hookKeySimilarity;
                        t.hookKeyBlend = match.hookKeyBlend;
                        t.hookKeyDespill = match.hookKeyDespill;
                        t.hookOverlayOpacity = match.hookOverlayOpacity;
                        t.hookAudioMix = match.hookAudioMix;
                        dirty = true;
                    }
                }
                if (dirty && tab) {
                    tab._dirty = true;
                    if (!tab._fromSealedTemplate) tab._libraryDirty = true;
                }
            }
        }
        if (typeof window._syncTasksToActiveTab === 'function') {
            try { window._syncTasksToActiveTab(); } catch (_) {}
        }
        if (typeof window._batchAutoSave === 'function') {
            try { window._batchAutoSave({ skipSync: true }); } catch (_) {}
        }
        if (typeof window._renderTaskList === 'function') {
            try { window._renderTaskList({ preserveScroll: true }); } catch (_) {}
        }
        if (selected && (touchedIds.size === 0 || touchedIds.has(selected.id) || (tasksTouched || []).includes(selected))) {
            if (opts.seekToStart && rs) {
                rs.mockPausedTime = 0;
            }
            if (typeof window.reelsReloadCurrentHookVideo === 'function') {
                try { window.reelsReloadCurrentHookVideo(selected); } catch (_) {}
            } else if (typeof window.reelsSelectTask === 'function' && rs && rs.selectedIdx >= 0) {
                try { window.reelsSelectTask(rs.selectedIdx, { preserveScroll: true, skipAutoplay: true }); } catch (_) {}
            }
            if (window.ReelsPreviewV2?.isOpen?.()) {
                try {
                    if (opts.seekToStart && typeof window.ReelsPreviewV2.reloadAndSeekStart === 'function') {
                        window.ReelsPreviewV2.reloadAndSeekStart();
                    } else {
                        window.ReelsPreviewV2.reload?.();
                    }
                } catch (_) {}
            }
        }
        if (window.ReelsEffectDrawer?.isOpen?.() && window.ReelsEffectDrawer.getMode?.() === 'hook') {
            window.ReelsEffectDrawer.refreshActiveHighlight?.();
        }
    }

    class ReelsHookPanel {
        constructor(container) {
            this.container = container;
            this._items = _loadStoredHookLibrary();
            this._cachedItems = [];
            this._cacheDir = '';
            this._activeSeries = 'all';
            this._scope = 'folder';
            this._renderingIds = new Set();
            this._lastSyncAt = 0;
            this._renderUI();
            this._bindEvents();
            this.refresh();
            this.syncCachedFromBackend();
        }

        getAllHookItems() {
            const byKey = new Map();
            const add = (it) => {
                if (!it || !it.path) return;
                const key = _normalizePathKey(it.path);
                if (!byKey.has(key)) {
                    byKey.set(key, {
                        id: it.id || `hk_${key.slice(-12)}`,
                        name: it.name || String(it.path).split(/[/\\]/).pop() || 'hook.mp4',
                        displayName: it.displayName || String(it.name || it.path).split(/[/\\]/).pop().replace(/\.[^.]+$/, ''),
                        path: it.path,
                        thumbPath: it.thumbPath || '',
                        series: it.series || '本地钩子',
                        source: it.source || 'local',
                        sizeBytes: Number(it.sizeBytes) || 0,
                        templateId: it.templateId || '',
                    });
                } else if (it.thumbPath && !byKey.get(key).thumbPath) {
                    byKey.get(key).thumbPath = it.thumbPath;
                }
            };
            for (const c of this._cachedItems) add(c);
            for (const u of this._items) add(u);
            return Array.from(byKey.values());
        }

        getBuiltinTemplates({ includeLegacyTemplates = false } = {}) {
            if (!includeLegacyTemplates) return [];
            const cachedByFile = new Map(
                this.getAllHookItems().map((it) => [String(it.name || '').toLowerCase(), it])
            );
            return BUILTIN_HOOK_VIDEO_TEMPLATES.map((tpl) => {
                const hit = cachedByFile.get(tpl.fileName.toLowerCase()) || null;
                return {
                    ...tpl,
                    cached: Boolean(hit),
                    localPath: hit ? hit.path : '',
                    rendering: this._renderingIds.has(tpl.id),
                };
            });
        }

        getSeriesList() {
            const set = new Set();
            for (const it of this.getAllHookItems()) {
                if (it.series) set.add(it.series);
            }
            return Array.from(set);
        }

        getActiveHookPath() {
            const task = _getSelectedTaskSafe();
            return _resolveEffectiveTaskHookPath(task);
        }

        async syncCachedFromBackend({ force = false } = {}) {
            if (typeof window === 'undefined' || typeof window.electronAPI?.apiCall !== 'function') return;
            const now = Date.now();
            if (!force && this._cachedItems.length > 0 && now - this._lastSyncAt < 2500) return;
            try {
                const res = await _invokeHookApi('hook-library/info', {});
                if (res && res.ok) {
                    this._lastSyncAt = Date.now();
                    this._cacheDir = res.cacheDir || '';
                    this._cachedItems = Array.isArray(res.items) ? res.items : [];
                    this.refresh();
                    if (window.ReelsEffectDrawer?.isOpen?.() && window.ReelsEffectDrawer.getMode?.() === 'hook') {
                        window.ReelsEffectDrawer.refreshHookLibrary?.();
                    }
                }
            } catch (_) {}
        }

        _setStatus(text, tone = 'info') {
            const el = this.container?.querySelector('#rhp-status');
            if (!el) return;
            if (!text) {
                el.style.display = 'none';
                el.textContent = '';
                return;
            }
            el.style.display = 'block';
            el.textContent = text;
            if (tone === 'error') {
                el.style.background = 'var(--vk-rose-bg)';
                el.style.color = 'var(--vk-rose-fg)';
                el.style.borderColor = 'var(--vk-rose-border)';
            } else if (tone === 'success') {
                el.style.background = 'var(--vk-emerald-soft-bg)';
                el.style.color = 'var(--vk-emerald-fg)';
                el.style.borderColor = 'var(--vk-emerald-border)';
            } else {
                el.style.background = 'var(--vk-sky-soft-bg)';
                el.style.color = 'var(--vk-sky-fg)';
                el.style.borderColor = 'var(--vk-sky-border)';
            }
        }

        _getEffectiveScope() {
            const sel = this.container?.querySelector('#rhp-style-scope');
            return sel?.value || this._scope || 'folder';
        }

        _readOverlaySettingsFromUI(fallbackTask = null) {
            const chromaMod = (typeof window !== 'undefined' && window.ReelsHookChromakey) || null;
            const base = chromaMod ? chromaMod.normalizeHookOverlayConfig(fallbackTask || {}) : {
                hookMode: fallbackTask?.hookMode || 'concat',
                hookKeyType: fallbackTask?.hookKeyType || 'green',
                hookKeySimilarity: Number(fallbackTask?.hookKeySimilarity ?? 0.26),
                hookKeyBlend: Number(fallbackTask?.hookKeyBlend ?? 0.10),
                hookKeyDespill: Number(fallbackTask?.hookKeyDespill ?? 85),
                hookOverlayOpacity: Number(fallbackTask?.hookOverlayOpacity ?? 1.0),
                hookAudioMix: fallbackTask?.hookAudioMix !== false,
            };
            const q = (sel) => this.container?.querySelector(sel);
            const modeBtn = q('.rhp-mode-btn.is-active');
            const keyBtn = q('.rhp-key-btn.is-active');
            const simEl = q('#rhp-key-sim');
            const blendEl = q('#rhp-key-blend');
            const despillEl = q('#rhp-key-despill');
            const opacityEl = q('#rhp-key-opacity');
            const audioMixEl = q('#rhp-audio-mix');
            const raw = {
                hookMode: modeBtn?.dataset?.hookMode || this._uiHookMode || base.hookMode,
                hookKeyType: keyBtn?.dataset?.keyType || this._uiHookKeyType || base.hookKeyType,
                hookKeySimilarity: simEl ? Number(simEl.value) : base.hookKeySimilarity,
                hookKeyBlend: blendEl ? Number(blendEl.value) : base.hookKeyBlend,
                hookKeyDespill: despillEl ? Number(despillEl.value) : base.hookKeyDespill,
                hookOverlayOpacity: opacityEl ? (Number(opacityEl.value) / 100) : base.hookOverlayOpacity,
                hookAudioMix: audioMixEl ? Boolean(audioMixEl.checked) : base.hookAudioMix,
            };
            return chromaMod ? chromaMod.normalizeHookOverlayConfig(raw) : raw;
        }

        applyOverlayConfigToScope(patch = {}, { toast = false } = {}) {
            const scope = this._getEffectiveScope();
            const tasks = _collectHookScopeTasks(scope);
            const curTask = _getSelectedTaskSafe();
            const merged = this._readOverlaySettingsFromUI(curTask);
            const chromaMod = (typeof window !== 'undefined' && window.ReelsHookChromakey) || null;
            const next = chromaMod ? chromaMod.normalizeHookOverlayConfig({ ...merged, ...patch }) : { ...merged, ...patch };
            this._uiHookMode = next.hookMode;
            this._uiHookKeyType = next.hookKeyType;
            for (const t of tasks) {
                t.hookMode = next.hookMode;
                t.hookKeyType = next.hookKeyType;
                t.hookKeySimilarity = next.hookKeySimilarity;
                t.hookKeyBlend = next.hookKeyBlend;
                t.hookKeyDespill = next.hookKeyDespill;
                t.hookOverlayOpacity = next.hookOverlayOpacity;
                t.hookAudioMix = next.hookAudioMix;
            }
            _syncHookStateToPreviewAndStore(tasks);
            if (window.ReelsPreviewV2?.isOpen?.()) {
                try { window.ReelsPreviewV2.render?.(); } catch (_) {}
            } else if (typeof window.reelsUpdatePreview === 'function') {
                try { window.reelsUpdatePreview(true); } catch (_) {}
            }
            this.refresh();
            if (toast && typeof window.showToast === 'function') {
                const modeLabel = next.hookMode === 'overlay'
                    ? ({ green: '🟢 绿幕抠像叠放', blue: '🔵 蓝幕抠像叠放', black_screen: '⬛ 黑底滤色叠放', alpha: '🔳 透明通道叠放', none: '🎞️ 直接叠放' }[next.hookKeyType] || '🎭 抠像叠放')
                    : '🎬 片头硬拼接';
                window.showToast(`🪝 已切换为「${modeLabel}」（覆盖 ${tasks.length} 个任务）`, 'success');
            }
            return tasks.length;
        }

        applyHookVideo(filePath, { scopeOverride = null, toast = true, autoDetectKey = true } = {}) {
            const cleanPath = String(filePath || '').trim();
            const rs = typeof window !== 'undefined' ? window._reelsState : null;
            if (rs && (!Array.isArray(rs.tasks) || !rs.tasks.length)) {
                if (typeof window.showToast === 'function') {
                    window.showToast('请先在左侧导入至少一个视频任务，再挂载钩子视频', 'warning');
                }
                return 0;
            }
            if (rs && Array.isArray(rs.tasks) && rs.tasks.length && !(rs.selectedIdx >= 0 && rs.tasks[rs.selectedIdx])) {
                if (typeof window.reelsSelectTask === 'function') {
                    try { window.reelsSelectTask(0, { skipAutoplay: true }); } catch (_) {}
                } else {
                    rs.selectedIdx = 0;
                }
            }
            const scope = scopeOverride || this._getEffectiveScope();
            const tasks = _collectHookScopeTasks(scope);
            const globalEl = typeof document !== 'undefined' ? document.getElementById('reels-intro-path') : null;
            const hasGlobal = Boolean(globalEl && String(globalEl.value || '').trim());
            const trimStart = Math.max(0, Number(this.container?.querySelector('#rhp-trim-start')?.value) || 0);
            const trimEnd = Math.max(0, Number(this.container?.querySelector('#rhp-trim-end')?.value) || 0);
            const speed = Math.max(0.5, Math.min(2.5, Number(this.container?.querySelector('#rhp-speed')?.value) || 1.0));
            const inferred = (cleanPath && autoDetectKey && window.ReelsHookChromakey?.inferHookKeyPresetFromFilename)
                ? window.ReelsHookChromakey.inferHookKeyPresetFromFilename(cleanPath)
                : null;
            const curCfg = this._readOverlaySettingsFromUI(_getSelectedTaskSafe());
            const nextRawCfg = inferred
                ? { ...curCfg, ...inferred }
                : (cleanPath && autoDetectKey ? { ...curCfg, hookMode: 'concat' } : curCfg);
            const finalCfg = window.ReelsHookChromakey?.normalizeHookOverlayConfig?.(nextRawCfg) || nextRawCfg;
            if (inferred || (cleanPath && autoDetectKey)) {
                this._uiHookMode = finalCfg.hookMode;
                this._uiHookKeyType = finalCfg.hookKeyType;
            }

            for (const t of tasks) {
                if (!cleanPath) {
                    t.hookFile = hasGlobal ? '__NONE__' : '';
                    t.hook = { ...(t.hook || {}), enabled: false, path: '' };
                } else {
                    t.hookFile = cleanPath;
                    t.hook = { ...(t.hook || {}), enabled: true, path: cleanPath };
                    t.hookTrimStart = trimStart;
                    t.hookTrimEnd = trimEnd;
                    t.hookSpeed = speed;
                    t.hookMode = finalCfg.hookMode;
                    t.hookKeyType = finalCfg.hookKeyType;
                    t.hookKeySimilarity = finalCfg.hookKeySimilarity;
                    t.hookKeyBlend = finalCfg.hookKeyBlend;
                    t.hookKeyDespill = finalCfg.hookKeyDespill;
                    t.hookOverlayOpacity = finalCfg.hookOverlayOpacity;
                    t.hookAudioMix = finalCfg.hookAudioMix;
                }
            }
            if (!cleanPath && scope === 'all' && globalEl) {
                globalEl.value = '';
            }
            _syncHookStateToPreviewAndStore(tasks, { seekToStart: Boolean(cleanPath && toast) });
            this.refresh();

            if (toast && typeof window.showToast === 'function') {
                if (!cleanPath) {
                    window.showToast(`🗑️ 已移除 ${tasks.length} 个任务的开场钩子`, 'info');
                } else {
                    const base = cleanPath.split(/[/\\]/).pop() || cleanPath;
                    const modeTag = finalCfg.hookMode === 'overlay'
                        ? ({ green: '🟢 绿幕抠像叠放', blue: '🔵 蓝幕抠像叠放', black_screen: '⬛ 黑底滤色叠放', alpha: '🔳 透明通道叠放', none: '🎞️ 叠放' }[finalCfg.hookKeyType] || '🎭 抠像叠放')
                        : '🎬 片头拼接';
                    window.showToast(`🪝 已将「${base}」以【${modeTag}】应用到 ${tasks.length} 个任务`, 'success');
                }
            }
            return tasks.length;
        }

        assignRandomHooksFromSeries(seriesName = null) {
            const targetSeries = seriesName || this._activeSeries || 'all';
            const pool = this.getAllHookItems().filter((it) => targetSeries === 'all' || it.series === targetSeries);
            if (!pool.length) {
                this._setStatus('⚠️ 当前系列还没有可用的本地/已生成 MP4 钩子视频，请先导入文件夹或点击生成内置模板', 'error');
                if (typeof window.showToast === 'function') {
                    window.showToast('当前系列暂无可用 MP4 钩子，请先导入视频或生成内置钩子', 'warning');
                }
                return 0;
            }
            const scope = this._getEffectiveScope();
            const tasks = _collectHookScopeTasks(scope);
            if (!tasks.length) {
                if (typeof window.showToast === 'function') window.showToast('请先导入视频任务', 'warning');
                return 0;
            }
            const shuffled = pool.slice();
            for (let i = shuffled.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
            }
            const trimStart = Math.max(0, Number(this.container?.querySelector('#rhp-trim-start')?.value) || 0);
            const trimEnd = Math.max(0, Number(this.container?.querySelector('#rhp-trim-end')?.value) || 0);
            const speed = Math.max(0.5, Math.min(2.5, Number(this.container?.querySelector('#rhp-speed')?.value) || 1.0));
            const baseCfg = this._readOverlaySettingsFromUI(_getSelectedTaskSafe());
            tasks.forEach((t, idx) => {
                const pick = shuffled[idx % shuffled.length];
                const inferred = window.ReelsHookChromakey?.inferHookKeyPresetFromFilename?.(pick.path) || null;
                const cfg = inferred
                    ? (window.ReelsHookChromakey?.normalizeHookOverlayConfig?.({ ...baseCfg, ...inferred }) || { ...baseCfg, ...inferred })
                    : baseCfg;
                t.hookFile = pick.path;
                t.hook = { ...(t.hook || {}), enabled: true, path: pick.path };
                t.hookTrimStart = trimStart;
                t.hookTrimEnd = trimEnd;
                t.hookSpeed = speed;
                t.hookMode = cfg.hookMode;
                t.hookKeyType = cfg.hookKeyType;
                t.hookKeySimilarity = cfg.hookKeySimilarity;
                t.hookKeyBlend = cfg.hookKeyBlend;
                t.hookKeyDespill = cfg.hookKeyDespill;
                t.hookOverlayOpacity = cfg.hookOverlayOpacity;
                t.hookAudioMix = cfg.hookAudioMix;
            });
            _syncHookStateToPreviewAndStore(tasks, { seekToStart: true });
            this.refresh();
            this._setStatus(`🎲 已从「${targetSeries === 'all' ? '全部系列' : targetSeries}」(${pool.length} 条) 随机轮换拼接到 ${tasks.length} 个任务`, 'success');
            if (typeof window.showToast === 'function') {
                window.showToast(`🎲 已为 ${tasks.length} 个任务随机分配 ${Math.min(pool.length, tasks.length)} 款不同钩子视频`, 'success');
            }
            return tasks.length;
        }

        async importLocalFiles(filePaths = [], seriesName = '自定义钩子') {
            const valid = (Array.isArray(filePaths) ? filePaths : [])
                .map((p) => String(p || '').trim())
                .filter((p) => p && HOOK_VIDEO_EXT_RE.test(p));
            if (!valid.length) return 0;
            const existingKeys = new Set(this._items.map((it) => _normalizePathKey(it.path)));
            let added = 0;
            for (const p of valid) {
                const key = _normalizePathKey(p);
                if (existingKeys.has(key)) continue;
                existingKeys.add(key);
                const name = p.split(/[/\\]/).pop() || 'hook.mp4';
                this._items.unshift({
                    id: `hk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
                    name,
                    displayName: name.replace(/\.[^.]+$/, ''),
                    path: p,
                    series: seriesName || '自定义钩子',
                    source: 'local',
                });
                added++;
            }
            if (added > 0) {
                _saveStoredHookLibrary(this._items);
                this.refresh();
                window.ReelsEffectDrawer?.refreshHookLibrary?.();
                this._setStatus(`✅ 已导入 ${added} 条钩子视频到「${seriesName}」系列`, 'success');
            }
            return added;
        }

        async pickLocalHookFiles() {
            let paths = [];
            if (typeof window.electronAPI?.selectFiles === 'function') {
                const res = await window.electronAPI.selectFiles({
                    title: '选择开场钩子视频 (.mp4 / .mov)',
                    filters: [{ name: '视频文件', extensions: ['mp4', 'mov', 'mkv', 'webm', 'm4v'] }],
                });
                if (Array.isArray(res)) paths = res;
                else if (typeof res === 'string' && res) paths = [res];
            } else if (typeof window.electronAPI?.selectFile === 'function') {
                const one = await window.electronAPI.selectFile({
                    title: '选择开场钩子视频',
                    filters: [{ name: '视频文件', extensions: ['mp4', 'mov', 'mkv', 'webm', 'm4v'] }],
                });
                if (one) paths = [one];
            }
            if (!paths.length) return 0;
            const seriesInput = this.container?.querySelector('#rhp-series-input')?.value?.trim() || '';
            const count = await this.importLocalFiles(paths, seriesInput || '自定义钩子');
            if (paths.length === 1) {
                this.applyHookVideo(paths[0]);
            }
            return count;
        }

        async pickLocalHookFolder() {
            const pickFn = window.electronAPI?.localFiles?.pickFolder
                || window.electronAPI?.selectDirectory
                || window.electronAPI?.selectFolder;
            if (typeof pickFn !== 'function' || typeof window.electronAPI?.apiCall !== 'function') {
                this._setStatus('⚠️ 导入系列文件夹需要在桌面端中运行', 'error');
                return 0;
            }
            const res = await pickFn({ title: '选择钩子视频系列文件夹（子文件夹自动分组）' });
            const folderPath = Array.isArray(res) ? res[0] : (res?.path || res || '');
            if (!folderPath || typeof folderPath !== 'string') return 0;
            return this.importFolderPath(folderPath);
        }

        async importFolderPath(folderPath) {
            if (!folderPath || typeof window.electronAPI?.apiCall !== 'function') return 0;
            const customSeries = this.container?.querySelector('#rhp-series-input')?.value?.trim() || '';
            const res = await _invokeHookApi('hook-library/scan-folder', {
                folderPath,
                series: customSeries,
                maxDepth: 3,
            });
            if (!res?.ok || !Array.isArray(res.items) || !res.items.length) {
                this._setStatus(`⚠️ 未在该目录找到 .mp4 / .mov 钩子视频：${res?.reason || folderPath}`, 'error');
                return 0;
            }
            const existingKeys = new Set(this._items.map((it) => _normalizePathKey(it.path)));
            let added = 0;
            for (const item of res.items) {
                const key = _normalizePathKey(item.path);
                if (existingKeys.has(key)) continue;
                existingKeys.add(key);
                this._items.push(item);
                added++;
            }
            _saveStoredHookLibrary(this._items);
            if (res.seriesList?.length === 1) {
                this._activeSeries = res.seriesList[0];
            }
            this.refresh();
            window.ReelsEffectDrawer?.refreshHookLibrary?.();
            this._setStatus(`✅ 已扫描导入 ${added} 条钩子视频（共识别 ${res.seriesList?.length || 1} 个系列）`, 'success');
            return added;
        }

        async renderTemplateToHookVideo(templateId, { autoApply = true } = {}) {
            const tpl = BUILTIN_HOOK_VIDEO_TEMPLATES.find((t) => t.id === templateId);
            if (!tpl) return null;
            if (this._renderingIds.has(tpl.id)) return null;

            const existing = this.getAllHookItems().find((it) => String(it.name || '').toLowerCase() === tpl.fileName.toLowerCase());
            if (existing && (!window.electronAPI?.fileExists || window.electronAPI.fileExists(existing.path))) {
                if (autoApply) this.applyHookVideo(existing.path);
                return existing.path;
            }

            if (typeof window.electronAPI?.isolatedWysiwygExport !== 'function' || typeof window.electronAPI?.apiCall !== 'function') {
                this._setStatus('⚠️ 本地渲染钩子视频仅支持桌面端运行', 'error');
                return null;
            }
            if (!window.ReelsOverlay || typeof window.ReelsOverlay.createIntroCountdownOverlay !== 'function') {
                this._setStatus('⚠️ 开场动画引擎尚未就绪', 'error');
                return null;
            }

            this._renderingIds.add(tpl.id);
            this._setStatus(`⏳ 正在本地渲染高清 MP4 钩子「${tpl.shortName}」(1080×1920 · 30fps)...`, 'info');
            this.refresh();
            window.ReelsEffectDrawer?.refreshHookLibrary?.();

            try {
                const outRes = await _invokeHookApi('hook-library/resolve-output', {
                    fileName: tpl.fileName,
                    series: tpl.series,
                });
                if (!outRes?.ok || !outRes.outputPath) {
                    throw new Error(outRes?.reason || '无法解析本地缓存输出路径');
                }
                const introOv = window.ReelsOverlay.createIntroCountdownOverlay({
                    intro_style: tpl.introStyle,
                    start: 0,
                    end: tpl.duration,
                    intro_duration: tpl.duration,
                    intro_delay_body: false,
                });
                const targetW = Number(window._reelsState?.targetWidth) || 1080;
                const targetH = Number(window._reelsState?.targetHeight) || 1920;
                const reqId = `hook_render_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
                const expRes = await window.electronAPI.isolatedWysiwygExport({
                    requestId: reqId,
                    params: {
                        videoPath: '',
                        voicePath: '',
                        outputPath: outRes.outputPath,
                        width: targetW,
                        height: targetH,
                        fps: 30,
                        crf: 18,
                        qualityPreset: 'fast',
                        customDuration: tpl.duration,
                        noVoiceDuration: tpl.duration,
                        showIntro: true,
                        segments: [],
                        style: {},
                        overlays: [introOv],
                        watermarks: [],
                    },
                });
                if (expRes?.cancelled) throw new Error('渲染已取消');
                const finalPath = expRes?.output_path || outRes.outputPath;
                await this.syncCachedFromBackend();
                this._setStatus(`✅ 高清钩子 MP4 已生成并缓存：${tpl.shortName}`, 'success');
                if (autoApply) {
                    this.applyHookVideo(finalPath);
                }
                return finalPath;
            } catch (err) {
                this._setStatus(`❌ 渲染钩子失败：${err?.message || err}`, 'error');
                if (typeof window.showToast === 'function') {
                    window.showToast(`渲染钩子失败：${err?.message || err}`, 'error');
                }
                return null;
            } finally {
                this._renderingIds.delete(tpl.id);
                this.refresh();
                window.ReelsEffectDrawer?.refreshHookLibrary?.();
            }
        }

        async renderCurrentIntroAsHook() {
            const task = _getSelectedTaskSafe();
            const overlays = window._reelsState?.overlayProxy?.overlayMgr?.overlays || task?.overlays || [];
            const introOv = overlays.find((o) => o && !o.disabled && (o.is_intro_countdown || o.type === 'intro_countdown'));
            if (!introOv) {
                this._setStatus('⚠️ 当前任务还没有添加开场动画，请先去「🎬 开场」里选一个效果再一键转存为钩子 MP4', 'error');
                return null;
            }
            if (typeof window.electronAPI?.isolatedWysiwygExport !== 'function' || typeof window.electronAPI?.apiCall !== 'function') {
                this._setStatus('⚠️ 本地渲染钩子视频仅支持桌面端运行', 'error');
                return null;
            }
            const dur = Math.max(1.0, Number(introOv.end || introOv.intro_duration || 3.5));
            const cleanName = `custom_${String(introOv.intro_style || 'intro').replace(/[^a-zA-Z0-9_-]/g, '_')}_${Date.now().toString(36)}.mp4`;
            this._setStatus('⏳ 正在把当前开场动画渲染成独立 1080×1920 钩子 MP4...', 'info');
            try {
                const outRes = await _invokeHookApi('hook-library/resolve-output', {
                    fileName: cleanName,
                    series: '自制开场钩子',
                });
                if (!outRes?.ok || !outRes.outputPath) throw new Error(outRes?.reason || '输出路径无效');
                const clonedIntro = JSON.parse(JSON.stringify(introOv));
                clonedIntro.start = 0;
                clonedIntro.end = dur;
                clonedIntro.intro_duration = dur;
                clonedIntro.intro_delay_body = false;
                const targetW = Number(window._reelsState?.targetWidth) || 1080;
                const targetH = Number(window._reelsState?.targetHeight) || 1920;
                const expRes = await window.electronAPI.isolatedWysiwygExport({
                    requestId: `hook_custom_${Date.now()}`,
                    params: {
                        videoPath: '',
                        voicePath: '',
                        outputPath: outRes.outputPath,
                        width: targetW,
                        height: targetH,
                        fps: 30,
                        crf: 18,
                        qualityPreset: 'fast',
                        customDuration: dur,
                        noVoiceDuration: dur,
                        showIntro: true,
                        segments: [],
                        style: {},
                        overlays: [clonedIntro],
                        watermarks: [],
                    },
                });
                const finalPath = expRes?.output_path || outRes.outputPath;
                await this.syncCachedFromBackend();
                this.applyHookVideo(finalPath);
                this._setStatus('✅ 已将当前开场动画转存为独立钩子视频并应用！', 'success');
                return finalPath;
            } catch (err) {
                this._setStatus(`❌ 转存钩子失败：${err?.message || err}`, 'error');
                return null;
            }
        }

        _renderUI() {
            if (!this.container) return;
            this.container.innerHTML = `
                <div class="rop-root rdp-root">
                    <div class="rdp-card" style="padding:8px 9px;border:1px solid var(--vk-amber-border);background:var(--vk-amber-soft-bg);border-radius:8px;margin-bottom:8px;">
                        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;">
                            <span style="font-size:12px;font-weight:700;color:var(--vk-amber-fg);">🪝 钩子视频系列 (独立拼接片头)</span>
                            <div style="display:flex;gap:4px;">
                                <button type="button" id="rhp-refresh-lib-btn" class="rop-btn" style="padding:2px 7px;font-size:10.5px;font-weight:700;border-radius:6px;background:var(--vk-neutral-pill-bg);color:var(--vk-neutral-pill-fg);border:1px solid var(--vk-neutral-pill-border);cursor:pointer;" title="重新扫描本地钩子文件夹与缩略图">🔄 刷新</button>
                                <button type="button" id="rhp-open-drawer-btn" class="rop-btn" style="padding:2px 8px;font-size:10.5px;font-weight:700;border-radius:6px;background:var(--vk-amber-bg);color:var(--vk-amber-fg);border:1px solid var(--vk-amber-border);cursor:pointer;">🎨 打开预览库</button>
                            </div>
                        </div>
                        <div style="font-size:10.5px;color:var(--text-secondary);line-height:1.45;">
                            支持<b>片头拼接</b>与<b>🎭 实时绿幕/蓝幕/黑底滤色/透明通道抠像叠放</b>：真实推门、丝绒门帘、拆礼盒视频可直接抠透露出您的正片！
                        </div>
                    </div>

                    <div class="rdp-card" style="padding:8px 9px;border:1px solid var(--border-color);border-radius:8px;margin-bottom:8px;display:flex;flex-direction:column;gap:6px;">
                        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                            <span style="font-size:11px;font-weight:700;">📌 当前任务钩子</span>
                            <select id="rhp-style-scope" class="rop-select" style="width:auto;font-size:10.5px;padding:2px 6px;">
                                <option value="task">📄 仅本页</option>
                                <option value="tab">📑 本标签页</option>
                                <option value="folder" selected>📂 当前队列</option>
                                <option value="all">🌐 全部任务</option>
                            </select>
                        </div>
                        <div id="rhp-active-pill" style="padding:6px 8px;border-radius:6px;background:var(--vk-neutral-pill-bg);border:1px dashed var(--vk-neutral-pill-border);font-size:11px;color:var(--text-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                            未挂载钩子视频（点击左侧预览库或下方导入）
                        </div>
                        <div style="display:grid;grid-template-columns:1fr 1.25fr;gap:5px;">
                            <button type="button" class="rhp-mode-btn rop-btn is-active" data-hook-mode="concat" style="padding:5px 6px;font-size:10.5px;font-weight:700;border-radius:6px;border:1px solid var(--vk-amber-border);background:var(--vk-amber-bg);color:var(--vk-amber-fg);cursor:pointer;">🎬 片头拼接</button>
                            <button type="button" class="rhp-mode-btn rop-btn" data-hook-mode="overlay" style="padding:5px 6px;font-size:10.5px;font-weight:700;border-radius:6px;border:1px solid var(--vk-neutral-pill-border);background:var(--vk-neutral-pill-bg);color:var(--vk-neutral-pill-fg);cursor:pointer;">🎭 抠像叠放开场</button>
                        </div>
                        <div id="rhp-chroma-box" style="display:none;flex-direction:column;gap:6px;padding:7px 8px;border-radius:7px;background:rgba(16,185,129,0.07);border:1px solid rgba(16,185,129,0.32);">
                            <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px;">
                                <button type="button" class="rhp-key-btn rop-btn is-active" data-key-type="green" style="padding:4px 3px;font-size:10px;font-weight:700;border-radius:5px;border:1px solid var(--vk-emerald-border);background:var(--vk-emerald-bg);color:var(--vk-emerald-fg);cursor:pointer;">🟢 绿幕</button>
                                <button type="button" class="rhp-key-btn rop-btn" data-key-type="blue" style="padding:4px 3px;font-size:10px;font-weight:700;border-radius:5px;border:1px solid var(--vk-neutral-pill-border);background:var(--vk-neutral-pill-bg);color:var(--vk-neutral-pill-fg);cursor:pointer;">🔵 蓝幕</button>
                                <button type="button" class="rhp-key-btn rop-btn" data-key-type="black_screen" style="padding:4px 3px;font-size:10px;font-weight:700;border-radius:5px;border:1px solid var(--vk-neutral-pill-border);background:var(--vk-neutral-pill-bg);color:var(--vk-neutral-pill-fg);cursor:pointer;">⬛ 黑底</button>
                                <button type="button" class="rhp-key-btn rop-btn" data-key-type="alpha" style="padding:4px 3px;font-size:10px;font-weight:700;border-radius:5px;border:1px solid var(--vk-neutral-pill-border);background:var(--vk-neutral-pill-bg);color:var(--vk-neutral-pill-fg);cursor:pointer;">🔳 透明</button>
                            </div>
                            <div id="rhp-key-hint" style="font-size:10px;color:var(--text-secondary);line-height:1.4;">
                                🟢 适合红绒帘、木门、红金礼盒、真手拆封等（自带去绿边净化）；带绿松枝请点「🔵 蓝幕」！
                            </div>
                            <div id="rhp-chroma-sliders" style="display:flex;flex-direction:column;gap:4px;">
                                <label style="display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:10px;color:var(--text-secondary);">
                                    <span>抠像灵敏度</span>
                                    <input type="range" id="rhp-key-sim" min="0.05" max="0.55" step="0.01" value="0.26" style="flex:1;">
                                    <span id="rhp-key-sim-val" style="min-width:30px;text-align:right;font-variant-numeric:tabular-nums;">0.26</span>
                                </label>
                                <label style="display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:10px;color:var(--text-secondary);">
                                    <span>边缘柔化</span>
                                    <input type="range" id="rhp-key-blend" min="0" max="0.30" step="0.01" value="0.10" style="flex:1;">
                                    <span id="rhp-key-blend-val" style="min-width:30px;text-align:right;font-variant-numeric:tabular-nums;">0.10</span>
                                </label>
                                <label style="display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:10px;color:var(--text-secondary);">
                                    <span>去溢色净化</span>
                                    <input type="range" id="rhp-key-despill" min="0" max="100" step="5" value="85" style="flex:1;">
                                    <span id="rhp-key-despill-val" style="min-width:30px;text-align:right;font-variant-numeric:tabular-nums;">85%</span>
                                </label>
                            </div>
                            <label style="display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:10px;color:var(--text-secondary);">
                                <span>前景不透明度</span>
                                <input type="range" id="rhp-key-opacity" min="20" max="100" step="5" value="100" style="flex:1;">
                                <span id="rhp-key-opacity-val" style="min-width:30px;text-align:right;font-variant-numeric:tabular-nums;">100%</span>
                            </label>
                            <label style="display:flex;align-items:center;gap:5px;font-size:10.5px;color:var(--text-primary);cursor:pointer;">
                                <input type="checkbox" id="rhp-audio-mix" checked>
                                <span>🔊 保留钩子真实音效（推门/拉帘/拆盒声与正片混音）</span>
                            </label>
                        </div>
                        <div style="display:flex;gap:5px;flex-wrap:wrap;">
                            <button type="button" id="rhp-random-btn" class="rop-btn" style="flex:1;padding:5px 7px;font-size:11px;font-weight:700;border-radius:6px;background:linear-gradient(135deg,#d97706,#f59e0b);color:#fff;border:1px solid #fbbf24;cursor:pointer;" title="按当前选中的系列，给作用域内所有任务随机轮换分配不同钩子视频">🎲 随机轮换分配系列</button>
                            <button type="button" id="rhp-clear-btn" class="rop-btn" style="padding:5px 9px;font-size:11px;border-radius:6px;background:var(--vk-rose-bg);color:var(--vk-rose-fg);border:1px solid var(--vk-rose-border);cursor:pointer;">🗑️ 移除钩子</button>
                        </div>
                        <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;padding-top:4px;border-top:1px dashed var(--border-color);">
                            <label style="display:flex;flex-direction:column;gap:2px;font-size:10px;color:var(--text-secondary);">
                                <span>起始裁剪(秒)</span>
                                <input type="number" id="rhp-trim-start" class="rop-input" min="0" step="0.1" value="0" style="padding:3px 5px;font-size:11px;">
                            </label>
                            <label style="display:flex;flex-direction:column;gap:2px;font-size:10px;color:var(--text-secondary);">
                                <span>结束裁剪(0=全长)</span>
                                <input type="number" id="rhp-trim-end" class="rop-input" min="0" step="0.1" value="0" style="padding:3px 5px;font-size:11px;">
                            </label>
                            <label style="display:flex;flex-direction:column;gap:2px;font-size:10px;color:var(--text-secondary);">
                                <span>钩子变速</span>
                                <input type="number" id="rhp-speed" class="rop-input" min="0.5" max="2.5" step="0.05" value="1" style="padding:3px 5px;font-size:11px;">
                            </label>
                        </div>
                    </div>

                    <div class="rdp-card" style="padding:8px 9px;border:1px solid var(--border-color);border-radius:8px;margin-bottom:8px;display:flex;flex-direction:column;gap:6px;">
                        <div style="font-size:11px;font-weight:700;">📥 导入本地钩子视频 / 系列文件夹</div>
                        <input type="text" id="rhp-series-input" class="rop-input" placeholder="可选：自定义系列名（留空自动用文件夹名）" style="font-size:11px;padding:4px 7px;">
                        <div style="display:flex;gap:5px;flex-wrap:wrap;">
                            <button type="button" id="rhp-pick-files-btn" class="rop-btn" style="flex:1;padding:5px 7px;font-size:11px;font-weight:700;border-radius:6px;background:var(--vk-emerald-bg);color:var(--vk-emerald-fg);border:1px solid var(--vk-emerald-border);cursor:pointer;">📁 选视频文件</button>
                            <button type="button" id="rhp-pick-folder-btn" class="rop-btn" style="flex:1;padding:5px 7px;font-size:11px;font-weight:700;border-radius:6px;background:var(--vk-sky-bg);color:var(--vk-sky-fg);border:1px solid var(--vk-sky-border);cursor:pointer;">📂 本地文件夹</button>
                            <button type="button" id="rhp-cloud-hooks-btn" class="rop-btn" style="flex:1 1 100%;padding:5px 8px;font-size:11px;font-weight:700;border-radius:6px;background:linear-gradient(135deg,rgba(14,165,233,0.22),rgba(99,102,241,0.22));color:#7dd3fc;border:1px solid rgba(56,189,248,0.52);cursor:pointer;" title="连接谷歌网盘文件夹、Cloudflare 中控或 R2 链接，按需下载云端钩子视频到本地">☁️ 连接云端钩子库 / Cloudflare 拉取</button>
                        </div>
                        <div id="rhp-dropzone" style="padding:9px 8px;border-radius:7px;border:1.5px dashed var(--vk-amber-border);background:rgba(245,158,11,0.06);text-align:center;font-size:10.5px;color:var(--text-secondary);cursor:pointer;">
                            🎞️ 直接把 .mp4 / .mov 钩子视频拖到这里快速收录
                        </div>
                        <div style="display:flex;gap:5px;flex-wrap:wrap;">
                            <button type="button" id="rhp-render-current-intro-btn" class="rop-btn" style="flex:1;padding:4px 7px;font-size:10.5px;border-radius:6px;background:var(--vk-neutral-pill-bg);color:var(--vk-neutral-pill-fg);border:1px solid var(--vk-neutral-pill-border);cursor:pointer;" title="将当前任务在「开场」里调好的动画直接渲染成独立 MP4 收录进钩子库">🎬 当前开场转存MP4</button>
                            <button type="button" id="rhp-open-cache-btn" class="rop-btn" style="padding:4px 7px;font-size:10.5px;border-radius:6px;background:var(--vk-neutral-pill-bg);color:var(--vk-neutral-pill-fg);border:1px solid var(--vk-neutral-pill-border);cursor:pointer;" title="打开本地钩子视频缓存目录">📂 缓存目录</button>
                        </div>
                        <div id="rhp-status" style="display:none;font-size:10.5px;padding:5px 7px;border-radius:6px;border:1px solid var(--vk-sky-border);"></div>
                    </div>

                    <details class="rop-scroll-accordion rdp-accordion" id="rhp-acc-series" open>
                        <summary>
                            <span class="rop-acc-title-wrap"><span class="rop-acc-caret">▸</span><span id="rhp-library-title">🪝 已收录钩子视频与内置模板</span></span>
                        </summary>
                        <div class="rop-scroll-acc-body" style="gap:6px;">
                            <div id="rhp-series-chips" style="display:flex;gap:4px;flex-wrap:wrap;"></div>
                            <div id="rhp-items-list" style="display:flex;flex-direction:column;gap:5px;max-height:260px;overflow-y:auto;"></div>
                        </div>
                    </details>
                </div>
            `;
        }

        _bindEvents() {
            const q = (sel) => this.container?.querySelector(sel);
            q('#rhp-refresh-lib-btn')?.addEventListener('click', async (e) => {
                e.preventDefault();
                await this.syncCachedFromBackend({ force: true });
                this._setStatus(`✅ 已刷新钩子视频库（共 ${this.getAllHookItems().length} 条可用）`, 'success');
            });
            q('#rhp-open-drawer-btn')?.addEventListener('click', (e) => {
                e.preventDefault();
                this.syncCachedFromBackend({ force: false });
                window.ReelsEffectDrawer?.open?.('hook', { skipTabSwitch: true });
            });
            q('#rhp-style-scope')?.addEventListener('change', (e) => {
                this._scope = e.target.value || 'folder';
            });
            q('#rhp-random-btn')?.addEventListener('click', (e) => {
                e.preventDefault();
                this.assignRandomHooksFromSeries();
            });
            q('#rhp-clear-btn')?.addEventListener('click', (e) => {
                e.preventDefault();
                this.applyHookVideo('');
            });
            const onParamChange = () => {
                const cur = this.getActiveHookPath();
                if (cur) this.applyHookVideo(cur, { toast: false, autoDetectKey: false });
            };
            q('#rhp-trim-start')?.addEventListener('change', onParamChange);
            q('#rhp-trim-end')?.addEventListener('change', onParamChange);
            q('#rhp-speed')?.addEventListener('change', onParamChange);

            this.container?.querySelectorAll('.rhp-mode-btn').forEach((btn) => {
                btn.addEventListener('click', (e) => {
                    e.preventDefault();
                    const mode = btn.dataset.hookMode || 'concat';
                    this.applyOverlayConfigToScope({ hookMode: mode }, { toast: true });
                });
            });
            this.container?.querySelectorAll('.rhp-key-btn').forEach((btn) => {
                btn.addEventListener('click', (e) => {
                    e.preventDefault();
                    const keyType = btn.dataset.keyType || 'green';
                    this.applyOverlayConfigToScope({ hookMode: 'overlay', hookKeyType: keyType }, { toast: true });
                });
            });
            const onChromaSlider = () => {
                const simEl = q('#rhp-key-sim');
                const blendEl = q('#rhp-key-blend');
                const despillEl = q('#rhp-key-despill');
                const opacityEl = q('#rhp-key-opacity');
                const simVal = q('#rhp-key-sim-val');
                const blendVal = q('#rhp-key-blend-val');
                const despillVal = q('#rhp-key-despill-val');
                const opacityVal = q('#rhp-key-opacity-val');
                if (simEl && simVal) simVal.textContent = Number(simEl.value).toFixed(2);
                if (blendEl && blendVal) blendVal.textContent = Number(blendEl.value).toFixed(2);
                if (despillEl && despillVal) despillVal.textContent = `${Math.round(Number(despillEl.value))}%`;
                if (opacityEl && opacityVal) opacityVal.textContent = `${Math.round(Number(opacityEl.value))}%`;
                this.applyOverlayConfigToScope({}, { toast: false });
            };
            q('#rhp-key-sim')?.addEventListener('input', onChromaSlider);
            q('#rhp-key-blend')?.addEventListener('input', onChromaSlider);
            q('#rhp-key-despill')?.addEventListener('input', onChromaSlider);
            q('#rhp-key-opacity')?.addEventListener('input', onChromaSlider);
            q('#rhp-audio-mix')?.addEventListener('change', onChromaSlider);

            q('#rhp-pick-files-btn')?.addEventListener('click', (e) => {
                e.preventDefault();
                this.pickLocalHookFiles();
            });
            q('#rhp-pick-folder-btn')?.addEventListener('click', (e) => {
                e.preventDefault();
                this.pickLocalHookFolder();
            });
            q('#rhp-cloud-hooks-btn')?.addEventListener('click', (e) => {
                e.preventDefault();
                this.openCloudHookModal();
            });
            q('#rhp-render-current-intro-btn')?.addEventListener('click', (e) => {
                e.preventDefault();
                this.renderCurrentIntroAsHook();
            });
            q('#rhp-open-cache-btn')?.addEventListener('click', (e) => {
                e.preventDefault();
                _invokeHookApi('hook-library/open-cache-dir', {});
            });

            const dz = q('#rhp-dropzone');
            if (dz) {
                dz.addEventListener('click', () => this.pickLocalHookFiles());
                ['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    dz.style.borderColor = '#f59e0b';
                    dz.style.background = 'rgba(245,158,11,0.16)';
                }));
                ['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    dz.style.borderColor = 'var(--vk-amber-border)';
                    dz.style.background = 'rgba(245,158,11,0.06)';
                }));
                dz.addEventListener('drop', async (e) => {
                    const files = Array.from(e.dataTransfer?.files || []);
                    const paths = files
                        .map((f) => window.getFileNativePath?.(f) || window.electronAPI?.getFilePath?.(f) || f.path || '')
                        .filter(Boolean);
                    if (!paths.length) {
                        this._setStatus('⚠️ 未读取到拖入视频的本地路径', 'error');
                        return;
                    }
                    const seriesInput = q('#rhp-series-input')?.value?.trim() || '拖入钩子';
                    const videoPaths = paths.filter((p) => HOOK_VIDEO_EXT_RE.test(p));
                    const folderPaths = paths.filter((p) => !HOOK_VIDEO_EXT_RE.test(p));
                    if (videoPaths.length) {
                        await this.importLocalFiles(videoPaths, seriesInput);
                        if (videoPaths.length === 1 && !folderPaths.length) this.applyHookVideo(videoPaths[0]);
                    }
                    for (const fp of folderPaths) {
                        await this.importFolderPath(fp);
                    }
                });
            }
        }

        refresh() {
            if (!this.container) return;
            const task = _getSelectedTaskSafe();
            const activePath = _resolveEffectiveTaskHookPath(task);
            const activeNorm = _normalizePathKey(activePath);
            const pill = this.container.querySelector('#rhp-active-pill');
            if (pill) {
                if (activePath) {
                    const base = activePath.split(/[/\\]/).pop() || activePath;
                    pill.textContent = `✅ 已挂载：${base}`;
                    pill.title = activePath;
                    pill.style.borderColor = 'var(--vk-emerald-border)';
                    pill.style.background = 'var(--vk-emerald-soft-bg)';
                    pill.style.color = 'var(--vk-emerald-fg)';
                } else {
                    pill.textContent = '未挂载钩子视频（点击侧边预览库或下方导入）';
                    pill.title = '';
                    pill.style.borderColor = 'var(--vk-neutral-pill-border)';
                    pill.style.background = 'var(--vk-neutral-pill-bg)';
                    pill.style.color = 'var(--text-secondary)';
                }
            }
            const trimStartEl = this.container.querySelector('#rhp-trim-start');
            const trimEndEl = this.container.querySelector('#rhp-trim-end');
            const speedEl = this.container.querySelector('#rhp-speed');
            if (trimStartEl && document.activeElement !== trimStartEl) trimStartEl.value = String(Number(task?.hookTrimStart) || 0);
            if (trimEndEl && document.activeElement !== trimEndEl) trimEndEl.value = String(Number(task?.hookTrimEnd) || 0);
            if (speedEl && document.activeElement !== speedEl) speedEl.value = String(Number(task?.hookSpeed) || 1);

            const cfg = window.ReelsHookChromakey?.normalizeHookOverlayConfig?.(task || {
                hookMode: this._uiHookMode || 'concat',
                hookKeyType: this._uiHookKeyType || 'green',
            }) || {
                hookMode: task?.hookMode || this._uiHookMode || 'concat',
                hookKeyType: task?.hookKeyType || this._uiHookKeyType || 'green',
                hookKeySimilarity: 0.26,
                hookKeyBlend: 0.10,
                hookKeyDespill: 85,
                hookOverlayOpacity: 1.0,
                hookAudioMix: true,
            };
            this._uiHookMode = cfg.hookMode;
            this._uiHookKeyType = cfg.hookKeyType;

            this.container.querySelectorAll('.rhp-mode-btn').forEach((btn) => {
                const isAct = (btn.dataset.hookMode || 'concat') === cfg.hookMode;
                btn.classList.toggle('is-active', isAct);
                btn.style.borderColor = isAct ? (cfg.hookMode === 'overlay' ? 'var(--vk-emerald-border)' : 'var(--vk-amber-border)') : 'var(--vk-neutral-pill-border)';
                btn.style.background = isAct ? (cfg.hookMode === 'overlay' ? 'var(--vk-emerald-bg)' : 'var(--vk-amber-bg)') : 'var(--vk-neutral-pill-bg)';
                btn.style.color = isAct ? (cfg.hookMode === 'overlay' ? 'var(--vk-emerald-fg)' : 'var(--vk-amber-fg)') : 'var(--vk-neutral-pill-fg)';
            });
            const chromaBox = this.container.querySelector('#rhp-chroma-box');
            if (chromaBox) {
                chromaBox.style.display = cfg.hookMode === 'overlay' ? 'flex' : 'none';
            }
            this.container.querySelectorAll('.rhp-key-btn').forEach((btn) => {
                const kt = btn.dataset.keyType || 'green';
                const isAct = kt === cfg.hookKeyType;
                btn.classList.toggle('is-active', isAct);
                btn.style.borderColor = isAct ? 'var(--vk-emerald-border)' : 'var(--vk-neutral-pill-border)';
                btn.style.background = isAct ? 'var(--vk-emerald-bg)' : 'var(--vk-neutral-pill-bg)';
                btn.style.color = isAct ? 'var(--vk-emerald-fg)' : 'var(--vk-neutral-pill-fg)';
            });
            const hintMap = {
                green: '🟢 绿幕抠像：适合红绒帘、木门、红金礼盒、真手拆封等（自动去绿边）；带绿色松枝请改用「🔵 蓝幕」！',
                blue: '🔵 蓝幕抠像：专门保护圣诞绿色松枝、墨绿丝绒门帘与冬青叶，绝不误抠松针！',
                black_screen: '⬛ 黑底滤色 (Screen)：适合白纱门帘、真实彩灯串、水晶珠帘、飘雪光斑，零绿边最通透！',
                alpha: '🔳 原生透明通道：直接叠加带 Alpha 通道的 .webm / .mov 专业素材！',
            };
            const hintEl = this.container.querySelector('#rhp-key-hint');
            if (hintEl) hintEl.textContent = hintMap[cfg.hookKeyType] || hintMap.green;
            const slidersWrap = this.container.querySelector('#rhp-chroma-sliders');
            if (slidersWrap) slidersWrap.style.display = (cfg.hookKeyType === 'green' || cfg.hookKeyType === 'blue') ? 'flex' : 'none';

            const simEl = this.container.querySelector('#rhp-key-sim');
            const blendEl = this.container.querySelector('#rhp-key-blend');
            const despillEl = this.container.querySelector('#rhp-key-despill');
            const opacityEl = this.container.querySelector('#rhp-key-opacity');
            const audioMixEl = this.container.querySelector('#rhp-audio-mix');
            if (simEl && document.activeElement !== simEl) simEl.value = String(cfg.hookKeySimilarity);
            if (blendEl && document.activeElement !== blendEl) blendEl.value = String(cfg.hookKeyBlend);
            if (despillEl && document.activeElement !== despillEl) despillEl.value = String(cfg.hookKeyDespill);
            if (opacityEl && document.activeElement !== opacityEl) opacityEl.value = String(Math.round(cfg.hookOverlayOpacity * 100));
            if (audioMixEl) audioMixEl.checked = cfg.hookAudioMix !== false;
            const simVal = this.container.querySelector('#rhp-key-sim-val');
            const blendVal = this.container.querySelector('#rhp-key-blend-val');
            const despillVal = this.container.querySelector('#rhp-key-despill-val');
            const opacityVal = this.container.querySelector('#rhp-key-opacity-val');
            if (simVal) simVal.textContent = Number(cfg.hookKeySimilarity).toFixed(2);
            if (blendVal) blendVal.textContent = Number(cfg.hookKeyBlend).toFixed(2);
            if (despillVal) despillVal.textContent = `${Math.round(cfg.hookKeyDespill)}%`;
            if (opacityVal) opacityVal.textContent = `${Math.round(cfg.hookOverlayOpacity * 100)}%`;
            if (pill && activePath && cfg.hookMode === 'overlay') {
                const base = activePath.split(/[/\\]/).pop() || activePath;
                const badge = { green: '🟢绿幕', blue: '🔵蓝幕', black_screen: '⬛黑底滤色', alpha: '🔳透明通道', none: '🎞️叠放' }[cfg.hookKeyType] || '🎭抠像';
                pill.textContent = `🎭 ${badge}叠放：${base}`;
            }

            const allItems = this.getAllHookItems();
            const seriesList = this.getSeriesList();
            const titleEl = this.container.querySelector('#rhp-library-title');
            if (titleEl) {
                titleEl.textContent = `🪝 钩子视频库 (${allItems.length} 条可用)`;
            }

            const chipsEl = this.container.querySelector('#rhp-series-chips');
            if (chipsEl) {
                if (this._activeSeries !== 'all' && !seriesList.includes(this._activeSeries)) {
                    this._activeSeries = 'all';
                }
                const pills = [['all', `✨ 全部 (${allItems.length})`]]
                    .concat(seriesList.map((s) => [s, `📂 ${s} (${allItems.filter((it) => it.series === s).length})`]));
                chipsEl.innerHTML = pills.map(([k, lbl]) => `
                    <button type="button" class="rop-btn rhp-series-chip ${this._activeSeries === k ? 'is-active' : ''}" data-series="${_esc(k)}" style="font-size:10px;padding:2px 7px;border-radius:999px;border:1px solid ${this._activeSeries === k ? 'var(--vk-amber-border)' : 'var(--vk-neutral-pill-border)'};background:${this._activeSeries === k ? 'var(--vk-amber-bg)' : 'var(--vk-neutral-pill-bg)'};color:${this._activeSeries === k ? 'var(--vk-amber-fg)' : 'var(--vk-neutral-pill-fg)'};cursor:pointer;">${_esc(lbl)}</button>
                `).join('');
                chipsEl.querySelectorAll('.rhp-series-chip').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        this._activeSeries = btn.dataset.series || 'all';
                        this.refresh();
                    });
                });
            }

            const listEl = this.container.querySelector('#rhp-items-list');
            if (listEl) {
                const filteredItems = allItems.filter((it) => this._activeSeries === 'all' || it.series === this._activeSeries);
                const rows = [];

                for (const it of filteredItems) {
                    const isSel = Boolean(activeNorm && _normalizePathKey(it.path) === activeNorm);
                    const thumbSrc = it.thumbPath ? _toLocalMediaUrl(it.thumbPath) : '';
                    const srcLabel = it.source === 'cloud' ? '云端钩子' : (it.source === 'rendered' ? '已缓存MP4' : '本地视频');
                    rows.push(`
                        <div class="rhp-item-row" data-hook-path="${_esc(it.path)}" style="display:flex;align-items:center;justify-content:space-between;gap:7px;padding:4px 7px;border-radius:7px;border:1px solid ${isSel ? 'var(--vk-amber-border)' : 'var(--vk-neutral-pill-border)'};background:${isSel ? 'var(--vk-amber-bg)' : 'var(--vk-neutral-pill-bg)'};cursor:pointer;">
                            <div style="width:28px;height:48px;border-radius:4px;overflow:hidden;flex-shrink:0;background:#0b1120;display:flex;align-items:center;justify-content:center;border:1px solid rgba(255,255,255,0.1);">
                                ${thumbSrc
                                    ? `<img src="${_esc(thumbSrc)}" alt="" loading="lazy" style="width:100%;height:100%;object-fit:cover;display:block;">`
                                    : '<span style="font-size:13px;">🎞️</span>'}
                            </div>
                            <div style="min-width:0;flex:1;">
                                <div style="font-size:11px;font-weight:700;color:${isSel ? 'var(--vk-amber-fg)' : 'var(--text-primary)'};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="${_esc(it.path)}">${_esc(it.displayName)}</div>
                                <div style="font-size:9.5px;color:var(--text-secondary);">📂 ${_esc(it.series)} · ${srcLabel}</div>
                            </div>
                            <button type="button" class="rhp-apply-btn rop-btn" data-hook-path="${_esc(it.path)}" style="padding:3px 8px;font-size:10px;font-weight:700;border-radius:5px;background:var(--vk-emerald-bg);color:var(--vk-emerald-fg);border:1px solid var(--vk-emerald-border);cursor:pointer;white-space:nowrap;">${isSel ? '✓ 已置前' : '放片头'}</button>
                            <button type="button" class="rhp-del-btn" data-hook-path="${_esc(it.path)}" data-hook-source="${_esc(it.source)}" style="padding:2px 5px;font-size:10px;border:none;background:var(--vk-rose-bg);color:var(--vk-rose-fg);border-radius:4px;cursor:pointer;" title="从列表移除">✕</button>
                        </div>
                    `);
                }

                listEl.innerHTML = rows.length
                    ? rows.join('')
                    : '<div style="font-size:11px;color:var(--text-secondary);padding:12px 8px;text-align:center;">暂无本地钩子视频，请点击上方「📂 本地文件夹」或「☁️ 连接云端钩子库」导入</div>';

                listEl.querySelectorAll('.rhp-item-row').forEach((row) => {
                    row.addEventListener('click', (e) => {
                        if (e.target.closest('.rhp-del-btn')) return;
                        this.applyHookVideo(row.dataset.hookPath || '');
                    });
                });
                listEl.querySelectorAll('.rhp-del-btn').forEach((btn) => {
                    btn.addEventListener('click', async (e) => {
                        e.stopPropagation();
                        const p = btn.dataset.hookPath || '';
                        const src = btn.dataset.hookSource || 'local';
                        const norm = _normalizePathKey(p);
                        this._items = this._items.filter((it) => _normalizePathKey(it.path) !== norm);
                        _saveStoredHookLibrary(this._items);
                        if ((src === 'rendered' || src === 'cloud') && window.electronAPI?.apiCall) {
                            try { await _invokeHookApi('hook-library/delete-cached', { filePath: p }); } catch (_) {}
                            await this.syncCachedFromBackend({ force: true });
                        } else {
                            this.refresh();
                            window.ReelsEffectDrawer?.refreshHookLibrary?.();
                        }
                    });
                });
            }
        }

        async openCloudHookModal() {
            if (typeof document === 'undefined') return;
            const existing = document.getElementById('vk-cloud-hook-modal');
            if (existing) existing.remove();

            if (typeof window.electronAPI?.apiCall !== 'function') {
                this._setStatus('⚠️ 云端钩子视频下载需要在桌面端运行', 'error');
                return;
            }

            const modal = document.createElement('div');
            modal.id = 'vk-cloud-hook-modal';
            modal.style.cssText = 'position:fixed;inset:0;z-index:10050;background:rgba(2,6,23,0.74);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;padding:18px;';
            modal.innerHTML = `
                <div style="width:min(860px,96vw);max-height:88vh;display:flex;flex-direction:column;background:#0f172a;color:#f1f5f9;border:1px solid rgba(56,189,248,0.4);border-radius:14px;box-shadow:0 24px 64px rgba(0,0,0,0.65);overflow:hidden;">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:13px 16px;background:rgba(15,23,42,0.96);border-bottom:1px solid rgba(148,163,184,0.2);">
                        <div>
                            <div style="font-size:15px;font-weight:800;color:#7dd3fc;">☁️ 云端钩子视频库（谷歌网盘文件夹 / Cloudflare 中控 / R2 / 直链）</div>
                            <div style="font-size:11.5px;color:#94a3b8;margin-top:2px;">按需拉取下载到本地缓存（0 安装包体积膨胀），已下载的视频自动复用不重复下载</div>
                        </div>
                        <button type="button" id="chm-close-btn" style="background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.16);color:#e2e8f0;border-radius:8px;padding:5px 10px;cursor:pointer;font-size:13px;">✕ 关闭</button>
                    </div>

                    <div style="padding:12px 16px;display:flex;flex-direction:column;gap:10px;border-bottom:1px solid rgba(148,163,184,0.16);background:rgba(30,41,59,0.5);">
                        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                            <button type="button" id="chm-sync-hub-btn" style="padding:6px 12px;border-radius:7px;border:1px solid #38bdf8;background:linear-gradient(135deg,#0284c7,#2563eb);color:#fff;font-size:12px;font-weight:700;cursor:pointer;">☁️ 从 Cloudflare 中控获取链接</button>
                            <span id="chm-hub-hint" style="font-size:11.5px;color:#94a3b8;flex:1;min-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"></span>
                        </div>
                        <div style="display:grid;grid-template-columns:1fr 140px auto;gap:8px;align-items:center;">
                            <input type="text" id="chm-url-input" placeholder="粘贴 Google Drive 公开文件夹链接 / Cloudflare Worker / R2 / MP4 直链..." style="padding:7px 10px;border-radius:7px;border:1px solid #475569;background:#020617;color:#f8fafc;font-size:12px;">
                            <input type="text" id="chm-series-input" placeholder="系列名(可选)" style="padding:7px 10px;border-radius:7px;border:1px solid #475569;background:#020617;color:#f8fafc;font-size:12px;">
                            <button type="button" id="chm-add-scan-btn" style="padding:7px 13px;border-radius:7px;border:1px solid #34d399;background:linear-gradient(135deg,#059669,#10b981);color:#fff;font-size:12px;font-weight:700;cursor:pointer;white-space:nowrap;">➕ 添加并扫描</button>
                        </div>
                        <div id="chm-sources-bar" style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;"></div>
                        <div id="chm-status" style="font-size:12px;color:#7dd3fc;min-height:18px;"></div>
                    </div>

                    <div style="padding:8px 16px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;background:rgba(15,23,42,0.75);border-bottom:1px solid rgba(148,163,184,0.14);">
                        <div id="chm-series-tabs" style="display:flex;gap:5px;flex-wrap:wrap;flex:1;"></div>
                        <button type="button" id="chm-download-all-btn" style="display:none;padding:5px 12px;border-radius:7px;border:1px solid #fbbf24;background:linear-gradient(135deg,#d97706,#f59e0b);color:#fff;font-size:11.5px;font-weight:700;cursor:pointer;white-space:nowrap;">⬇️ 下载全部未缓存</button>
                    </div>

                    <div id="chm-video-list" style="flex:1;overflow-y:auto;padding:12px 16px;display:flex;flex-direction:column;gap:7px;min-height:220px;">
                        <div style="text-align:center;color:#94a3b8;font-size:12.5px;padding:32px 12px;">请点击上方「☁️ 从 Cloudflare 中控获取链接」或粘贴 Google Drive / R2 文件夹链接开始扫描</div>
                    </div>
                </div>
            `;
            document.body.appendChild(modal);

            let sources = [];
            let activeSourceUrl = '';
            let remoteItems = [];
            let activeRemoteSeries = 'all';
            let isBusy = false;

            const statusEl = modal.querySelector('#chm-status');
            const hubHintEl = modal.querySelector('#chm-hub-hint');
            const sourcesBar = modal.querySelector('#chm-sources-bar');
            const seriesTabsEl = modal.querySelector('#chm-series-tabs');
            const listEl = modal.querySelector('#chm-video-list');
            const dlAllBtn = modal.querySelector('#chm-download-all-btn');
            const setModalStatus = (msg, color = '#7dd3fc') => {
                if (statusEl) {
                    statusEl.textContent = msg;
                    statusEl.style.color = color;
                }
            };

            const copyText = async (txt) => {
                try {
                    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(txt);
                    setModalStatus(`📋 已复制链接: ${txt}`, '#4ade80');
                    window.showToast?.('📋 已复制云端链接', 'success');
                } catch (_) {}
            };

            const renderSources = () => {
                if (!sourcesBar) return;
                if (!sources.length) {
                    sourcesBar.innerHTML = '<span style="font-size:11.5px;color:#64748b;">暂无已保存云端钩子源</span>';
                    return;
                }
                sourcesBar.innerHTML = sources.map((s, idx) => {
                    const isAct = s.url === activeSourceUrl;
                    return `
                        <div style="display:inline-flex;align-items:center;gap:4px;padding:3px 7px;border-radius:999px;border:1px solid ${isAct ? '#38bdf8' : '#334155'};background:${isAct ? 'rgba(56,189,248,0.18)' : 'rgba(15,23,42,0.85)'};font-size:11.5px;">
                            <button type="button" class="chm-src-pick" data-idx="${idx}" style="background:none;border:none;color:${isAct ? '#e0f2fe' : '#cbd5e1'};font-weight:${isAct ? '700' : '500'};cursor:pointer;padding:0;">${s.fromHub ? '☁️' : '📂'} ${_esc(s.name || s.series || '云端源')}</button>
                            <button type="button" class="chm-src-copy" data-idx="${idx}" title="复制此云端源链接" style="background:none;border:none;color:#7dd3fc;cursor:pointer;padding:0 2px;font-size:11px;">📋</button>
                            <button type="button" class="chm-src-del" data-idx="${idx}" title="移除此云端源" style="background:none;border:none;color:#f87171;cursor:pointer;padding:0 2px;font-size:11px;">✕</button>
                        </div>
                    `;
                }).join('');

                sourcesBar.querySelectorAll('.chm-src-pick').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        const s = sources[Number(btn.dataset.idx)];
                        if (s) scanSource(s);
                    });
                });
                sourcesBar.querySelectorAll('.chm-src-copy').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        const s = sources[Number(btn.dataset.idx)];
                        if (s?.url) copyText(s.url);
                    });
                });
                sourcesBar.querySelectorAll('.chm-src-del').forEach((btn) => {
                    btn.addEventListener('click', async () => {
                        const idx = Number(btn.dataset.idx);
                        sources.splice(idx, 1);
                        await _invokeHookApi('hook-library/cloud-config', { sources });
                        renderSources();
                    });
                });
            };

            const renderRemoteList = () => {
                if (!listEl) return;
                const seriesList = Array.from(new Set(remoteItems.map(i => i.series || '云端钩子')));
                if (activeRemoteSeries !== 'all' && !seriesList.includes(activeRemoteSeries)) activeRemoteSeries = 'all';

                if (seriesTabsEl) {
                    const tabs = [['all', `✨ 全部 (${remoteItems.length})`]]
                        .concat(seriesList.map(s => [s, `📂 ${s} (${remoteItems.filter(i => i.series === s).length})`]));
                    seriesTabsEl.innerHTML = tabs.map(([k, lbl]) => `
                        <button type="button" class="chm-series-tab" data-s="${_esc(k)}" style="padding:3px 9px;border-radius:999px;border:1px solid ${activeRemoteSeries === k ? '#fbbf24' : '#334155'};background:${activeRemoteSeries === k ? 'rgba(245,158,11,0.22)' : 'rgba(15,23,42,0.75)'};color:${activeRemoteSeries === k ? '#fde68a' : '#cbd5e1'};font-size:11px;font-weight:600;cursor:pointer;">${_esc(lbl)}</button>
                    `).join('');
                    seriesTabsEl.querySelectorAll('.chm-series-tab').forEach((btn) => {
                        btn.addEventListener('click', () => {
                            activeRemoteSeries = btn.dataset.s || 'all';
                            renderRemoteList();
                        });
                    });
                }

                const visible = remoteItems.filter(i => activeRemoteSeries === 'all' || i.series === activeRemoteSeries);
                const uncached = visible.filter(i => !i.cached);
                if (dlAllBtn) {
                    dlAllBtn.style.display = uncached.length > 0 ? 'inline-flex' : 'none';
                    dlAllBtn.textContent = `⬇️ 下载全部未缓存 (${uncached.length} 条)`;
                }

                if (!visible.length) {
                    listEl.innerHTML = '<div style="text-align:center;color:#94a3b8;font-size:12.5px;padding:28px 12px;">该云端链接下未扫描到 .mp4 / .mov / .webm 钩子视频（请确认链接公开可读）</div>';
                    return;
                }

                listEl.innerHTML = visible.map((it, idx) => `
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 11px;border-radius:8px;background:rgba(30,41,59,0.72);border:1px solid ${it.cached ? 'rgba(52,211,153,0.45)' : 'rgba(148,163,184,0.2)'};">
                        <div style="min-width:0;flex:1;">
                            <div style="font-size:12.5px;font-weight:700;color:#f8fafc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">🎞️ ${_esc(it.displayName || it.name)}</div>
                            <div style="font-size:11px;color:#94a3b8;">📂 ${_esc(it.series || '云端钩子')} · ${it.cached ? '<span style="color:#4ade80;">✅ 已缓存到本地</span>' : '☁️ 云端待下载'}</div>
                        </div>
                        <div style="display:flex;gap:6px;flex-shrink:0;">
                            <button type="button" class="chm-copy-item-btn" data-idx="${idx}" title="复制视频链接" style="padding:4px 8px;border-radius:6px;border:1px solid #334155;background:rgba(255,255,255,0.06);color:#cbd5e1;font-size:11px;cursor:pointer;">📋</button>
                            ${it.cached
                                ? `<button type="button" class="chm-apply-item-btn" data-idx="${idx}" style="padding:4px 10px;border-radius:6px;border:1px solid #34d399;background:linear-gradient(135deg,#059669,#10b981);color:#fff;font-size:11.5px;font-weight:700;cursor:pointer;">⚡ 立即套用</button>`
                                : `<button type="button" class="chm-dl-item-btn" data-idx="${idx}" style="padding:4px 10px;border-radius:6px;border:1px solid #38bdf8;background:linear-gradient(135deg,#0284c7,#2563eb);color:#fff;font-size:11.5px;font-weight:700;cursor:pointer;">⬇️ 下载到本地</button>`}
                        </div>
                    </div>
                `).join('');

                listEl.querySelectorAll('.chm-copy-item-btn').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        const it = visible[Number(btn.dataset.idx)];
                        if (it) copyText(it.shareUrl || it.url);
                    });
                });
                listEl.querySelectorAll('.chm-apply-item-btn').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        const it = visible[Number(btn.dataset.idx)];
                        if (it?.localPath) {
                            this.applyHookVideo(it.localPath);
                            modal.remove();
                        }
                    });
                });
                listEl.querySelectorAll('.chm-dl-item-btn').forEach((btn) => {
                    btn.addEventListener('click', async () => {
                        const it = visible[Number(btn.dataset.idx)];
                        if (!it || isBusy) return;
                        btn.disabled = true;
                        btn.textContent = '⏳ 下载中...';
                        setModalStatus(`⬇️ 正在下载「${it.displayName || it.name}」...`, '#38bdf8');
                        const res = await _invokeHookApi('hook-library/cloud-download', {
                            url: it.url,
                            fileName: it.name,
                            series: it.series,
                        });
                        if (res?.ok && res.localPath) {
                            it.cached = true;
                            it.localPath = res.localPath;
                            await this.syncCachedFromBackend({ force: true });
                            setModalStatus(`✅ 已下载并收录进本地钩子库：${it.displayName || it.name}`, '#4ade80');
                        } else {
                            setModalStatus(`❌ 下载失败：${res?.reason || '未知错误'}`, '#f87171');
                        }
                        renderRemoteList();
                    });
                });
            };

            const scanSource = async (src) => {
                if (!src?.url) return;
                activeSourceUrl = src.url;
                renderSources();
                setModalStatus(`🔍 正在扫描云端钩子源「${src.name || src.series}」...`, '#38bdf8');
                const res = await _invokeHookApi('hook-library/cloud-list', {
                    url: src.url,
                    series: src.series || src.name || '云端钩子',
                });
                if (!res?.ok) {
                    remoteItems = [];
                    renderRemoteList();
                    setModalStatus(`❌ ${res?.reason || '扫描失败'}`, '#f87171');
                    return;
                }
                if (Array.isArray(res.nestedFolders) && res.nestedFolders.length > 0 && (!res.items || !res.items.length)) {
                    const existingUrls = new Set(sources.map(s => s.url.toLowerCase()));
                    let added = 0;
                    for (const nf of res.nestedFolders) {
                        if (nf.url && !existingUrls.has(nf.url.toLowerCase())) {
                            existingUrls.add(nf.url.toLowerCase());
                            sources.unshift({ ...nf, fromHub: true });
                            added++;
                        }
                    }
                    if (added > 0) {
                        await _invokeHookApi('hook-library/cloud-config', { sources });
                        renderSources();
                    }
                    setModalStatus(`✅ 从链接中识别出 ${res.nestedFolders.length} 个云端钩子文件夹，已加入上方列表，请点击任一文件夹扫描视频`, '#4ade80');
                    remoteItems = [];
                    renderRemoteList();
                    return;
                }
                remoteItems = Array.isArray(res.items) ? res.items : [];
                renderRemoteList();
                if (remoteItems.length === 0 && res.imageOnlyCount > 0) {
                    setModalStatus(`⚠️ 该文件夹扫描到 ${res.imageOnlyCount} 张静态图片，但未找到 .mp4 / .mov 钩子视频（请确认未粘贴成图片分镜文件夹）`, '#fbbf24');
                } else {
                    setModalStatus(`✅ 扫描完成：共发现 ${remoteItems.length} 条云端钩子视频（${remoteItems.filter(i => i.cached).length} 条已本地缓存）`, '#4ade80');
                }
            };

            modal.querySelector('#chm-close-btn')?.addEventListener('click', () => modal.remove());
            modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });

            modal.querySelector('#chm-sync-hub-btn')?.addEventListener('click', async () => {
                setModalStatus('☁️ 正在连接 Cloudflare 中控拉取钩子视频源...', '#38bdf8');
                const res = await _invokeHookApi('hook-library/cloud-from-hub', {});
                if (!res?.ok) {
                    setModalStatus(`⚠️ ${res?.reason || '连接失败'}`, '#fbbf24');
                    return;
                }
                sources = Array.isArray(res.sources) ? res.sources : sources;
                if (hubHintEl && res.hubUrl) hubHintEl.textContent = `已连接中控: ${res.hubUrl}`;
                renderSources();
                setModalStatus(`✅ ${res.message || '同步完成'}`, '#4ade80');
                if (sources.length > 0) {
                    scanSource(sources[0]);
                }
            });

            modal.querySelector('#chm-add-scan-btn')?.addEventListener('click', async () => {
                const urlVal = modal.querySelector('#chm-url-input')?.value?.trim() || '';
                const seriesVal = modal.querySelector('#chm-series-input')?.value?.trim() || '云端钩子';
                if (!/^https?:\/\//i.test(urlVal)) {
                    setModalStatus('⚠️ 请输入有效的 http:// 或 https:// 云端文件夹或视频链接', '#fbbf24');
                    return;
                }
                const nextEntry = { name: seriesVal, series: seriesVal, url: urlVal, fromHub: false };
                sources = [nextEntry, ...sources.filter(s => s.url.toLowerCase() !== urlVal.toLowerCase())];
                const saved = await _invokeHookApi('hook-library/cloud-config', { sources });
                if (Array.isArray(saved?.sources)) sources = saved.sources;
                modal.querySelector('#chm-url-input').value = '';
                renderSources();
                await scanSource(nextEntry);
            });

            dlAllBtn?.addEventListener('click', async () => {
                const visible = remoteItems.filter(i => (activeRemoteSeries === 'all' || i.series === activeRemoteSeries) && !i.cached);
                if (!visible.length || isBusy) return;
                isBusy = true;
                dlAllBtn.disabled = true;
                let okCount = 0;
                for (let i = 0; i < visible.length; i++) {
                    const it = visible[i];
                    setModalStatus(`⬇️ 批量下载进度 (${i + 1}/${visible.length})：${it.displayName || it.name}...`, '#38bdf8');
                    const res = await _invokeHookApi('hook-library/cloud-download', {
                        url: it.url,
                        fileName: it.name,
                        series: it.series,
                    });
                    if (res?.ok && res.localPath) {
                        it.cached = true;
                        it.localPath = res.localPath;
                        okCount++;
                    }
                    renderRemoteList();
                }
                isBusy = false;
                dlAllBtn.disabled = false;
                await this.syncCachedFromBackend({ force: true });
                setModalStatus(`🎉 批量下载完成：成功收录 ${okCount}/${visible.length} 条云端钩子视频！`, '#4ade80');
            });

            // Initial load
            try {
                const cfg = await _invokeHookApi('hook-library/cloud-config', {});
                sources = Array.isArray(cfg?.sources) ? cfg.sources : [];
                if (hubHintEl) {
                    hubHintEl.textContent = cfg?.hubUrl
                        ? `当前已配中控: ${cfg.hubUrl}`
                        : '提示：在「☁️ 云端中控」配置 Cloudflare 地址后可一键同步钩子源';
                }
                renderSources();
                if (sources.length > 0) {
                    scanSource(sources[0]);
                }
            } catch (_) {}
        }
    }

    ReelsHookPanel.BUILTIN_HOOK_VIDEO_TEMPLATES = BUILTIN_HOOK_VIDEO_TEMPLATES;
    ReelsHookPanel.HOOK_LIBRARY_STORAGE_KEY = HOOK_LIBRARY_STORAGE_KEY;
    ReelsHookPanel.toLocalMediaUrl = _toLocalMediaUrl;
    ReelsHookPanel.unwrapApiResponse = _unwrapApiResponse;

    if (typeof window !== 'undefined') {
        window.ReelsHookPanel = ReelsHookPanel;
        window.BUILTIN_HOOK_VIDEO_TEMPLATES = BUILTIN_HOOK_VIDEO_TEMPLATES;
    }
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = {
            ReelsHookPanel,
            BUILTIN_HOOK_VIDEO_TEMPLATES,
            HOOK_LIBRARY_STORAGE_KEY,
            _unwrapApiResponse,
        };
    }
})(typeof window !== 'undefined' ? window : globalThis);
