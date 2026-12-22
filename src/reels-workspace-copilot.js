// ═══════════════════════════════════════════════════════════════════════════
// ✨ VideoKit 批量 Reels 常驻右侧 AI 智能对话助手 (ReelsWorkspaceCopilot)
// Antigravity 风格交互：
//   - 常驻 批量 Reels 工作区最右侧可折叠/可拖拽调宽侧栏
//   - 实时感知当前标签、任务数、覆层、空行、画幅、作用域
//   - 支持直接粘贴/拖入参考截图模仿爆款风格、拖入文件夹/CSV 扫盘建套装
//   - 智能分级确认：低风险调样式立即执行 +「↩️ 一键撤销」；高风险/大范围先弹方案确认卡
// ═══════════════════════════════════════════════════════════════════════════
(function (root) {
    'use strict';

    const OPEN_STORAGE_KEY = 'videokit_workspace_copilot_open';
    const WIDTH_STORAGE_KEY = 'videokit_workspace_copilot_width';
    const MIN_WIDTH = 280;
    const MAX_WIDTH = 540;
    const DEFAULT_WIDTH = 356;

    function _escHtml(str) {
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function _renderMarkdownLite(rawText) {
        const escaped = _escHtml(rawText || '');
        const lines = escaped.split(/\r?\n/);
        const htmlLines = [];
        let inList = false;
        for (const rawLine of lines) {
            const line = rawLine.trim();
            const fmt = (s) => s
                .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
                .replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
                .replace(/`([^`]+)`/g, '<code>$1</code>');

            if (/^[-•]\s+/.test(line)) {
                if (!inList) { htmlLines.push('<ul class="rwc-md-list">'); inList = true; }
                htmlLines.push(`<li>${fmt(line.replace(/^[-•]\s+/, ''))}</li>`);
            } else if (/^\d+\.\s+/.test(line)) {
                if (!inList) { htmlLines.push('<ul class="rwc-md-list rwc-md-ol">'); inList = true; }
                htmlLines.push(`<li>${fmt(line)}</li>`);
            } else {
                if (inList) { htmlLines.push('</ul>'); inList = false; }
                if (!line) htmlLines.push('<div class="rwc-md-gap"></div>');
                else htmlLines.push(`<p>${fmt(line)}</p>`);
            }
        }
        if (inList) htmlLines.push('</ul>');
        return htmlLines.join('');
    }

    function _clone(obj) {
        try { return JSON.parse(JSON.stringify(obj)); } catch (_) { return obj; }
    }

    function _isTaskEmpty(t) {
        if (!t || typeof t !== 'object') return true;
        const hasMedia = Boolean(
            String(t.bgPath || '').trim()
            || String(t.audioPath || '').trim()
            || String(t.srtPath || '').trim()
            || String(t.contentVideoPath || '').trim()
            || (Array.isArray(t.bgClipPool) && t.bgClipPool.length > 0)
        );
        const hasText = Boolean(
            String(t.txtContent || '').trim()
            || String(t.ttsText || '').trim()
            || String(t.aiScript || '').trim()
            || (Array.isArray(t.overlays) && t.overlays.some(o => (
                o && (String(o.title_text || '').trim() || String(o.body_text || '').trim() || String(o.content || '').trim())
            )))
        );
        return !hasMedia && !hasText;
    }

    function _collectWorkspaceSnapshot() {
        const state = root._reelsState || {};
        const bt = root._batchTableState || {};
        const tasks = Array.isArray(state.tasks) ? state.tasks : [];
        const tabs = Array.isArray(bt.tabs) && bt.tabs.length ? bt.tabs : [];
        const activeTab = tabs.find(tb => tb.id === bt.activeTabId) || tabs[0] || null;
        const resVal = document.getElementById('reels-resolution-select')?.value || '1080x1920';
        const aspectRatio = resVal === '1920x1080' ? '16:9' : (resVal === '1080x1080' ? '1:1' : (resVal === '1080x1350' || resVal === '800x1000' ? '4:5' : '9:16'));
        const styleScope = document.getElementById('rop-style-scope')?.value
            || document.getElementById('reels-style-scope')?.value
            || 'folder';

        let emptyRowCount = 0;
        let missingBgCount = 0;
        let missingAudioCount = 0;
        let missingSrtCount = 0;
        let hasScrollCount = 0;
        let hasCardCount = 0;
        let hasDecorCount = 0;
        let hasIntroCount = 0;

        for (const t of tasks) {
            if (_isTaskEmpty(t)) emptyRowCount++;
            const hasBg = Boolean(String(t?.bgPath || '').trim() || (Array.isArray(t?.bgClipPool) && t.bgClipPool.length > 0));
            const hasAudio = Boolean(String(t?.audioPath || '').trim());
            const hasSrt = Boolean(String(t?.srtPath || '').trim() || (Array.isArray(t?.subtitles) && t.subtitles.length > 0));
            if (!hasBg) missingBgCount++;
            if (!hasAudio) missingAudioCount++;
            if (hasAudio && !hasSrt) missingSrtCount++;
            const ovs = Array.isArray(t?.overlays) ? t.overlays : [];
            if (ovs.some(o => o && o.type === 'scroll' && !o.disabled)) hasScrollCount++;
            if (ovs.some(o => o && o.type === 'textcard' && !o.is_phone_cta && !o.disabled)) hasCardCount++;
            if (ovs.some(o => o && o.type === 'decor' && !o.disabled)) hasDecorCount++;
            if (ovs.some(o => o && (o.is_intro_countdown || o.type === 'intro_countdown') && !o.disabled)) hasIntroCount++;
        }

        const cardPresetCount = typeof root.ReelsCardPresetCatalog?.getAllItems === 'function'
            ? root.ReelsCardPresetCatalog.getAllItems().length
            : 111;

        return {
            activeTabName: activeTab?.name || '默认标签',
            projectName: bt?.projectName || activeTab?.name || 'project',
            materialDir: activeTab?.materialDir || '',
            tabCount: Math.max(1, tabs.length),
            tabNames: tabs.map(tb => tb.name || '未命名').slice(0, 20),
            taskCount: tasks.length,
            selectedIdx: Number.isInteger(state.selectedIdx) ? state.selectedIdx : -1,
            emptyRowCount,
            missingBgCount,
            missingAudioCount,
            missingSrtCount,
            hasScrollCount,
            hasCardCount,
            hasDecorCount,
            hasIntroCount,
            aspectRatio,
            resolution: resVal,
            quality: document.getElementById('reels-quality')?.value || 'low',
            customBitrate: document.getElementById('reels-custom-bitrate')?.value || '',
            fontsize: document.getElementById('reels-fontsize')?.value || '',
            alignModel: document.getElementById('rbt-align-model')?.value || document.getElementById('reels-align-model')?.value || 'high_accuracy',
            styleScope,
            activeInspectorTab: root._reelsInspectorActiveTab || 'subtitle',
            cardPresetCount,
            tableSummary: {
                activeTabName: activeTab?.name || '默认标签',
                taskCount: tasks.length,
                tabNames: tabs.map(tb => tb.name || '未命名').slice(0, 20),
                selectedCount: 0,
            },
        };
    }

    function _captureUndoSnapshot() {
        const state = root._reelsState || {};
        const bt = root._batchTableState || {};
        const tasks = Array.isArray(state.tasks) ? _clone(state.tasks) : [];
        const selectedIdx = Number.isInteger(state.selectedIdx) ? state.selectedIdx : -1;
        const overlayMgr = state.overlayProxy?.overlayMgr || state.overlayPanel?.videoCanvas?.overlayMgr;
        const activeOverlays = Array.isArray(overlayMgr?.overlays) ? _clone(overlayMgr.overlays) : null;
        const activeTab = Array.isArray(bt.tabs) ? bt.tabs.find(tb => tb.id === bt.activeTabId) : null;
        return {
            ts: Date.now(),
            tasks,
            selectedIdx,
            activeOverlays,
            tabWatermarks: activeTab?.watermarks ? _clone(activeTab.watermarks) : null,
            resolution: document.getElementById('reels-resolution-select')?.value || '1080x1920',
            fontsize: document.getElementById('reels-fontsize')?.value || '',
            uppercase: Boolean(document.getElementById('reels-uppercase')?.checked),
            textColor: document.getElementById('reels-color-text')?.value || '#FFFFFF',
            highColor: document.getElementById('reels-color-high')?.value || '#FFD700',
            ambient: document.getElementById('reels-ambient-preset-ui')?.value || 'none',
            styleScope: document.getElementById('rop-style-scope')?.value || 'folder',
        };
    }

    function _restoreUndoSnapshot(snap) {
        if (!snap) return false;
        const state = root._reelsState;
        if (state && Array.isArray(snap.tasks)) {
            state.tasks = _clone(snap.tasks);
            if (snap.selectedIdx >= 0 && snap.selectedIdx < state.tasks.length) {
                state.selectedIdx = snap.selectedIdx;
            }
            const bt = root._batchTableState;
            const activeTab = Array.isArray(bt?.tabs) ? bt.tabs.find(tb => tb.id === bt.activeTabId) : null;
            if (activeTab) {
                activeTab.tasks = state.tasks;
                if (snap.tabWatermarks !== null) activeTab.watermarks = _clone(snap.tabWatermarks);
            }
            const overlayMgr = state.overlayProxy?.overlayMgr || state.overlayPanel?.videoCanvas?.overlayMgr;
            if (overlayMgr && Array.isArray(snap.activeOverlays)) {
                overlayMgr.overlays = _clone(snap.activeOverlays);
            }
        }
        const setInput = (id, val, isCheck = false) => {
            const el = document.getElementById(id);
            if (!el) return;
            if (isCheck) el.checked = Boolean(val);
            else if (val !== undefined && val !== '') el.value = val;
        };
        setInput('reels-fontsize', snap.fontsize);
        setInput('reels-uppercase', snap.uppercase, true);
        setInput('reels-color-text', snap.textColor);
        setInput('reels-color-high', snap.highColor);
        if (snap.resolution) {
            const resEl = document.getElementById('reels-resolution-select');
            if (resEl && resEl.value !== snap.resolution) {
                resEl.value = snap.resolution;
                if (typeof root.reelsHandleResolutionChange === 'function') {
                    try { root.reelsHandleResolutionChange(snap.resolution); } catch (_) {}
                }
            }
        }
        if (snap.ambient && typeof root.reelsSelectAmbientPresetUI === 'function') {
            try { root.reelsSelectAmbientPresetUI(snap.ambient); } catch (_) {}
        }
        if (snap.styleScope && typeof root.reelsSyncAllStyleScopeValues === 'function') {
            try { root.reelsSyncAllStyleScopeValues(snap.styleScope, 'workspace-copilot-undo'); } catch (_) {}
        }
        try { root._reelsState?.overlayPanel?._refreshList?.(); } catch (_) {}
        try { root._reelsState?.decorPanel?.refresh?.(); } catch (_) {}
        try { root._reelsState?.stickerPanel?.refresh?.(); } catch (_) {}
        try { root._reelsState?.introPanel?.refresh?.(); } catch (_) {}
        try { if (typeof root.reelsRenderTaskList === 'function') root.reelsRenderTaskList(); } catch (_) {}
        try { if (typeof root.reelsRenderBatchTable === 'function') root.reelsRenderBatchTable(); } catch (_) {}
        try { if (typeof root.reelsUpdatePreview === 'function') root.reelsUpdatePreview(); } catch (_) {}
        try { root.ReelsEffectDrawer?.refreshActiveHighlight?.(); } catch (_) {}
        if (typeof root.showToast === 'function') root.showToast('↩️ 已一键撤销上一步 AI 改动', 'info', 2500);
        return true;
    }

    function _triggerDomValue(id, value) {
        const el = document.getElementById(id);
        if (!el) return false;
        if (el.type === 'checkbox') {
            el.checked = Boolean(value);
        } else {
            el.value = String(value);
        }
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
    }

    async function _executeSingleAction(act) {
        if (!act || typeof act !== 'object') return { ok: false, label: '空动作' };
        const state = root._reelsState || {};

        switch (act.type) {
            case 'open_panel': {
                if (act.target === 'card_gallery') {
                    root.ReelsCardPresetCatalog?.openFullGallery?.();
                    return { ok: true, label: '已打开「🃏 卡片与小话可视化大图库」' };
                }
                if (act.target === 'card_drawer') {
                    root.reelsInspectorSwitch?.('overlay');
                    root.ReelsEffectDrawer?.open?.('card', { skipTabSwitch: true });
                    return { ok: true, label: '已展开侧边「🃏 卡片与小话预览库」' };
                }
                if (act.target === 'batch_table') {
                    root.reelsToggleBatchTable?.();
                    return { ok: true, label: '已打开「📊 批量表格」' };
                }
                if (act.target === 'ai_director') {
                    root.openReelsAiDirectorModal?.();
                    return { ok: true, label: '已打开「🎬 AI 制片导演墙」' };
                }
                if (act.target === 'agent_settings') {
                    if (typeof root.AiAgentStudio?.openQuickSettingsModal === 'function') {
                        root.AiAgentStudio.openQuickSettingsModal();
                        return { ok: true, label: '已打开 AI 大模型快速配置' };
                    }
                    return { ok: false, label: '大模型配置弹窗尚未就绪' };
                }
                if (act.target === 'ai_agent_studio') {
                    if (typeof root.AiAgentStudio?.setMode === 'function') {
                        root.AiAgentStudio.setMode('agent', { persist: false });
                        return { ok: true, label: '已展开全屏 AI Agent 工作室视图' };
                    }
                    return { ok: false, label: 'AI Agent 工作室尚未就绪' };
                }
                return { ok: false, label: `未知界面目标 ${act.target}` };
            }

            case 'set_quality': {
                if (act.quality && _triggerDomValue('reels-quality', act.quality)) {
                    try { root.reelsUpdateCustomBitrateUI?.(); } catch (_) {}
                    return { ok: true, label: `已切换导出画质为 ${act.quality}` };
                }
                return { ok: false, label: '未找到画质选择控件' };
            }

            case 'add_overlay': {
                if (act.kind === 'xiaohua') {
                    root.reelsInspectorSwitch?.('overlay', null, { skipAutoDrawer: true });
                    document.getElementById('rop-add-xiaohua-card')?.click();
                    return { ok: true, label: '已新增「💬 爆款小话卡片」图层' };
                }
                if (act.kind === 'textcard') {
                    root.reelsInspectorSwitch?.('overlay', null, { skipAutoDrawer: true });
                    document.getElementById('rop-add-textcard')?.click();
                    return { ok: true, label: '已新增「🙏 祷告词卡片」图层' };
                }
                if (act.kind === 'scroll') {
                    root.reelsInspectorSwitch?.('scroll', null, { skipAutoDrawer: true });
                    document.getElementById('rop-add-scroll')?.click();
                    return { ok: true, label: '已新增「📜 滚动字幕」图层' };
                }
                return { ok: false, label: '未知覆层类型' };
            }

            case 'apply_card_preset': {
                const catalog = root.ReelsCardPresetCatalog;
                if (!catalog || typeof catalog.getAllItems !== 'function') {
                    return { ok: false, label: '卡片预设目录尚未加载' };
                }
                const all = catalog.getAllItems();
                if (!all.length) return { ok: false, label: '暂无可用卡片预设' };
                let chosen = null;
                if (act.random) {
                    let pool = all;
                    if (act.category && act.category !== 'all') {
                        const filtered = all.filter(it => it.category === act.category || it.themes?.includes(act.category));
                        if (filtered.length) pool = filtered;
                    }
                    const curKey = state.overlayPanel?._selectedOv?._cardPresetKey || '';
                    const altPool = pool.length > 1 ? pool.filter(it => it.key !== curKey) : pool;
                    chosen = altPool[Math.floor(Math.random() * altPool.length)] || pool[0];
                } else {
                    chosen = catalog.findBestMatch(act.query || '', act.category || 'all');
                }
                if (!chosen) return { ok: false, label: '未找到匹配的卡片预设' };
                root.reelsInspectorSwitch?.('overlay', null, { skipAutoDrawer: true });
                const res = catalog.applyPresetToWorkspace(chosen, { preserveText: act.preserveText !== false, silent: true });
                return res?.ok
                    ? { ok: true, label: `已套用卡片预设「${chosen.title}」` }
                    : { ok: false, label: res?.error || '套用卡片预设失败' };
            }

            case 'set_decor': {
                if (act.mode === 'clear') {
                    document.getElementById('rdp-clear-layers-btn')?.click();
                    return { ok: true, label: '已移除边框与点缀图层' };
                }
                if (act.cleanBorder !== undefined && root.ReelsEffectDrawer?._setCleanBorderEnabled) {
                    root.ReelsEffectDrawer._setCleanBorderEnabled(Boolean(act.cleanBorder));
                }
                const styles = root.ReelsOverlay?.DECOR_OVERLAY_STYLES || {};
                let entries = Object.entries(styles);
                if (act.theme && act.theme !== 'all') {
                    const byTheme = entries.filter(([, c]) => {
                        const cat = c?.category || '';
                        if (act.theme === 'sacred_stars') return cat === 'sacred_particles' || cat === 'stars';
                        if (act.theme === 'atmosphere') return cat === 'dark_particles' || cat === 'film_grain' || cat === 'clouds';
                        return cat === act.theme;
                    });
                    if (byTheme.length) entries = byTheme;
                }
                if (act.kind && act.kind !== 'all') {
                    const byKind = entries.filter(([id, c]) => {
                        const k = root.ReelsOverlay?.getDecorStyleKind?.(id, c) || c?.decor_kind || 'static_border';
                        return k === act.kind;
                    });
                    if (byKind.length) entries = byKind;
                } else if (act.cleanBorder) {
                    const nonParticles = entries.filter(([id, c]) => {
                        const k = root.ReelsOverlay?.getDecorStyleKind?.(id, c) || c?.decor_kind || 'static_border';
                        return k !== 'particle_fx';
                    });
                    if (nonParticles.length) entries = nonParticles;
                }
                if (!entries.length) return { ok: false, label: '未找到匹配的边框预设' };
                const picked = act.mode === 'random'
                    ? entries[Math.floor(Math.random() * entries.length)]
                    : entries[0];
                const [decorId, decorCfg] = picked;
                const dp = state.decorPanel;
                if (dp && typeof dp.applyPreset === 'function') {
                    dp.applyPreset(decorId);
                    root.ReelsEffectDrawer?.refreshActiveHighlight?.();
                    return { ok: true, label: `已应用边框「${decorCfg?.name || decorId}」` };
                }
                return { ok: false, label: '边框面板未就绪' };
            }

            case 'set_sticker': {
                if (root.ReelsTableCopilot?.executeCopilotActions && (act.scope === 'all_tabs' || act.mode === 'random' || act.mode === 'clear')) {
                    const r = await root.ReelsTableCopilot.executeCopilotActions([{
                        type: 'set_sticker',
                        mode: act.mode,
                        category: act.category || 'ALL',
                        scope: act.scope === 'all_tabs' ? 'all_tabs' : 'all',
                    }]);
                    return { ok: true, label: r?.summary || '已更新贴纸与小图标' };
                }
                const list = Array.isArray(root.HOLIDAY_ICON_CATALOG) ? root.HOLIDAY_ICON_CATALOG.filter(x => x && !x.hiddenFromStickerPicker) : [];
                let pool = list;
                if (act.category && act.category !== 'ALL') {
                    const f = list.filter(x => x.category === act.category);
                    if (f.length) pool = f;
                }
                let picked = null;
                if (act.mode !== 'random' && act.query) {
                    const q = String(act.query).toLowerCase();
                    if (/兔子|小兔|6.*7|把6改成7/.test(q)) {
                        picked = pool.find(x => x.id === 'story_rabbit_swap_67') || pool.find(x => x.id === 'story_rabbit_paint_67');
                    } else if (/小鹿.*撞.*树|撞圣诞树|亮灯/.test(q)) {
                        picked = pool.find(x => x.id === 'story_deer_bump_tree_lights');
                    } else if (/手|捧|托/.test(q)) {
                        picked = pool.find(x => x.id === 'story_fb_hands_cradle_2027');
                    } else if (/11:11|星期五|1月1日|friday/i.test(q)) {
                        picked = pool.find(x => x.id === 'story_fb_jan1_1111_calendar');
                    } else if (/算式|2\+0\+2\+7/.test(q)) {
                        picked = pool.find(x => x.id === 'story_fb_math_2027_11');
                    } else if (/日历|日期|翻页|1845816586504454/.test(q)) {
                        picked = pool.find(x => x.id === 'story_fb_calendar_flip_2027') || pool.find(x => x.id === 'story_fb_jan1_1111_calendar');
                    } else if (/烟囱|雪屋/.test(q)) {
                        picked = pool.find(x => x.id === 'story_santa_chimney_lights');
                    }
                    if (!picked) {
                        picked = pool.find(x => {
                            const hay = `${x.id} ${x.label || ''} ${x.keywords || ''}`.toLowerCase();
                            return hay.includes(q) || q.split(/[\s，,。]+/).some(tok => tok.length >= 2 && hay.includes(tok));
                        }) || null;
                    }
                }
                if (!picked) {
                    picked = pool[Math.floor(Math.random() * pool.length)];
                }
                if (picked && state.stickerPanel?.addOrApplySticker) {
                    state.stickerPanel.addOrApplySticker(picked.id);
                    return { ok: true, label: `已添加贴纸「${picked.label || picked.id}」` };
                }
                return { ok: false, label: '贴纸面板未就绪' };
            }

            case 'set_intro': {
                if (root.ReelsTableCopilot?.executeCopilotActions && (act.scope === 'all_tabs' || act.mode === 'random' || act.mode === 'clear')) {
                    const r = await root.ReelsTableCopilot.executeCopilotActions([{
                        type: 'set_intro',
                        mode: act.mode,
                        category: act.category || 'ALL',
                        scope: act.scope === 'all_tabs' ? 'all_tabs' : 'all',
                    }]);
                    return { ok: true, label: r?.summary || '已更新开场效果' };
                }
                const presets = root.ReelsOverlay?.INTRO_COUNTDOWN_PRESETS || {};
                let entries = Object.entries(presets).filter(([, c]) => c && !c.hiddenFromIntroPicker);
                if (act.category === 'christmas_all') {
                    const f = entries.filter(([id, c]) => /xmas|christmas|圣诞|平安夜/i.test(`${id} ${c.name || ''} ${c.intro_category || ''}`));
                    if (f.length) entries = f;
                } else if (act.category && act.category !== 'ALL') {
                    const f = entries.filter(([, c]) => c.intro_category === act.category);
                    if (f.length) entries = f;
                }
                const picked = entries[Math.floor(Math.random() * entries.length)];
                if (picked && state.introPanel?.applyIntroPreset) {
                    state.introPanel.applyIntroPreset(picked[0]);
                    return { ok: true, label: `已应用开场「${picked[1]?.name || picked[0]}」` };
                }
                return { ok: false, label: '开场面板未就绪' };
            }

            case 'set_cta': {
                if (act.mode === 'clear') {
                    document.getElementById('rdp-cta-delete-btn')?.click();
                    return { ok: true, label: '已移除邀约电话卡片' };
                }
                const styles = root.ReelsOverlay?.PHONE_CTA_STYLES || {};
                const entries = Object.entries(styles);
                const q = String(act.query || '').toLowerCase();
                const hit = (q ? entries.find(([id, c]) => `${id} ${c?.name || ''}`.toLowerCase().includes(q)) : null) || entries[0];
                if (hit && state.decorPanel?.applyCtaPreset) {
                    state.decorPanel.applyCtaPreset(hit[0]);
                    return { ok: true, label: `已套用邀约卡片「${hit[1]?.name || hit[0]}」` };
                }
                return { ok: false, label: '邀约卡片面板未就绪' };
            }

            case 'set_scroll_preset': {
                if (root.ReelsTableCopilot?.executeCopilotActions) {
                    const r = await root.ReelsTableCopilot.executeCopilotActions([{
                        type: 'set_scroll_preset',
                        mode: act.mode || 'random',
                        preset: act.query || '',
                        scope: act.scope === 'all_tabs' ? 'all_tabs' : 'all',
                    }]);
                    return { ok: true, label: r?.summary || '已更新滚动字幕样式（保留正文）' };
                }
                return { ok: false, label: '滚动字幕执行器未就绪' };
            }

            case 'set_subtitle_style': {
                const logs = [];
                if (act.fontsize) {
                    _triggerDomValue('reels-fontsize', act.fontsize);
                    logs.push(`字号→${act.fontsize}`);
                } else if (act.deltaFontsize) {
                    const cur = parseInt(document.getElementById('reels-fontsize')?.value || '56', 10) || 56;
                    const next = Math.max(18, Math.min(150, cur + Number(act.deltaFontsize)));
                    _triggerDomValue('reels-fontsize', next);
                    logs.push(`字号→${next}`);
                }
                if (act.uppercase !== undefined) {
                    _triggerDomValue('reels-uppercase', Boolean(act.uppercase));
                    logs.push(act.uppercase ? '开启全大写' : '关闭全大写');
                }
                if (act.color) {
                    _triggerDomValue('reels-color-text', act.color);
                    logs.push(`字色→${act.color}`);
                }
                if (act.highlightColor) {
                    _triggerDomValue('reels-color-high', act.highlightColor);
                    logs.push(`高亮→${act.highlightColor}`);
                }
                if (act.presetMode && root.ReelsTableCopilot?.executeCopilotActions) {
                    await root.ReelsTableCopilot.executeCopilotActions([{
                        type: 'set_subtitle_preset',
                        mode: act.presetMode,
                        preset: act.presetQuery || '',
                        scope: act.scope === 'all_tabs' ? 'all_tabs' : 'all',
                    }]);
                    logs.push(`${act.presetMode === 'random' ? '随机' : '套用'}T字幕预设`);
                }
                try { root.reelsUpdatePreview?.(); } catch (_) {}
                return { ok: true, label: `已调节 T 字幕（${logs.join('，') || '完成'}）` };
            }

            case 'set_audio_bgm': {
                const logs = [];
                if (act.clearAmbient && typeof root.reelsSelectAmbientPresetUI === 'function') {
                    await root.reelsSelectAmbientPresetUI('none');
                    logs.push('关闭环境音');
                } else if (act.ambientQuery && typeof root.reelsSelectAmbientPresetUI === 'function') {
                    const tracks = Array.isArray(root.ReelsAmbientAudio?.AMBIENT_AUDIO_TRACKS) ? root.ReelsAmbientAudio.AMBIENT_AUDIO_TRACKS : [];
                    const q = String(act.ambientQuery).toLowerCase();
                    const hit = tracks.find(t => `${t.id} ${t.name || ''} ${t.shortLabel || ''} ${t.mood || ''}`.toLowerCase().includes(q)) || tracks[0];
                    if (hit) {
                        await root.reelsSelectAmbientPresetUI(hit.id);
                        logs.push(`环境音→${hit.shortLabel || hit.name}`);
                    }
                }
                const params = {};
                if (act.bgmVolume !== undefined) { params.bgmVolume = act.bgmVolume; logs.push(`配乐音量=${act.bgmVolume}%`); }
                if (act.bgVideoVolume !== undefined) { params.bgVideoVolume = act.bgVideoVolume; logs.push(`背景原声=${act.bgVideoVolume}%`); }
                if (act.voiceVolume !== undefined) { params.voiceVolume = act.voiceVolume; logs.push(`人声音量=${act.voiceVolume}%`); }
                if (Object.keys(params).length > 0 && root.ReelsTableCopilot?.executeCopilotActions) {
                    await root.ReelsTableCopilot.executeCopilotActions([{
                        type: 'batch_set_params',
                        scope: act.scope === 'all_tabs' ? 'all_tabs' : 'all',
                        params,
                    }]);
                }
                return { ok: true, label: `已更新音频（${logs.join('，') || '完成'}）` };
            }

            case 'set_batch_params': {
                const params = act.params || {};
                if (root.ReelsTableCopilot?.executeCopilotActions) {
                    const r = await root.ReelsTableCopilot.executeCopilotActions([{
                        type: 'batch_set_params',
                        scope: act.scope === 'all_tabs' ? 'all_tabs' : 'all',
                        params,
                    }]);
                    return { ok: true, label: r?.summary || '已批量更新画面与时长参数' };
                }
                return { ok: false, label: '批量参数执行器未就绪' };
            }

            case 'set_aspect_ratio': {
                const map = { '16:9': '1920x1080', '1:1': '1080x1080', '4:5': '1080x1350', '9:16': '1080x1920' };
                const res = map[act.ratio] || '1080x1920';
                const sel = document.getElementById('reels-resolution-select');
                if (sel) sel.value = res;
                if (typeof root.reelsHandleResolutionChange === 'function') {
                    root.reelsHandleResolutionChange(res);
                }
                if (typeof root.reelsAutoReflowCurrentTab === 'function') {
                    try { root.reelsAutoReflowCurrentTab(); } catch (_) {}
                }
                return { ok: true, label: `已切换画幅至 ${act.ratio} (${res}) 并智能重排` };
            }

            case 'set_style_scope': {
                if (typeof root.reelsSyncAllStyleScopeValues === 'function') {
                    root.reelsSyncAllStyleScopeValues(act.styleScope || 'folder', 'workspace-copilot');
                    return { ok: true, label: `样式作用域已切换为 ${act.styleScope}` };
                }
                return { ok: false, label: '作用域同步函数未就绪' };
            }

            case 'set_watermark': {
                const bt = root._batchTableState;
                const activeTab = Array.isArray(bt?.tabs) ? bt.tabs.find(tb => tb.id === bt.activeTabId) : null;
                const tasks = Array.isArray(state.tasks) ? state.tasks : [];
                if (act.enabled === false) {
                    if (activeTab && Array.isArray(activeTab.watermarks)) {
                        activeTab.watermarks.forEach(w => { if (w) w.enabled = false; });
                    }
                    tasks.forEach(t => {
                        if (Array.isArray(t?.watermarks)) t.watermarks.forEach(w => { if (w) w.enabled = false; });
                    });
                    try { root.reelsRenderWatermarksUI?.(); } catch (_) {}
                    try { root.reelsUpdatePreview?.(); } catch (_) {}
                    return { ok: true, label: '已关闭当前标签的水印显示' };
                }
                const aiWm = {
                    enabled: true,
                    type: 'text',
                    text: act.text || 'AI-Generated (Audio & Visuals)',
                    fontsize: 20,
                    color: '#FFFFFF',
                    opacity: 100,
                    bgColor: '#000000',
                    bgOpacity: 50,
                    position: 'top-right',
                    offsetX: 20,
                    offsetY: 20,
                };
                if (activeTab) {
                    activeTab.watermarks = Array.isArray(activeTab.watermarks) ? activeTab.watermarks : [];
                    const exist = activeTab.watermarks.find(w => /AI-Generated/i.test(String(w?.text || '')));
                    if (exist) { exist.enabled = true; exist.text = aiWm.text; }
                    else activeTab.watermarks.push(aiWm);
                }
                try { root.reelsRenderWatermarksUI?.(); } catch (_) {}
                try { root.reelsUpdatePreview?.(); } catch (_) {}
                return { ok: true, label: `已开启右上角署名「${aiWm.text}」` };
            }

            case 'apply_imitated_style': {
                const recipe = act.recipe || {};
                const sub = recipe.subtitleStyle || recipe.subtitle || {};
                const logs = [];
                if (sub.fontsize) { _triggerDomValue('reels-fontsize', sub.fontsize); logs.push(`字号=${sub.fontsize}`); }
                if (sub.textColor || sub.color) { _triggerDomValue('reels-color-text', sub.textColor || sub.color); logs.push('更新字色'); }
                if (sub.highlightColor) { _triggerDomValue('reels-color-high', sub.highlightColor); logs.push('更新高亮色'); }
                if (recipe.cardPresetKey && root.ReelsCardPresetCatalog?.applyPresetToWorkspace) {
                    root.ReelsCardPresetCatalog.applyPresetToWorkspace(recipe.cardPresetKey, { preserveText: true, silent: true });
                    logs.push('套用近似卡片模板');
                } else if (recipe.overlayStyle && root.ReelsCardPresetCatalog?.findBestMatch) {
                    const hit = root.ReelsCardPresetCatalog.findBestMatch(String(recipe.overlayStyle), 'all');
                    if (hit) {
                        root.ReelsCardPresetCatalog.applyPresetToWorkspace(hit, { preserveText: true, silent: true });
                        logs.push(`匹配卡片「${hit.title}」`);
                    }
                }
                try { root.reelsUpdatePreview?.(); } catch (_) {}
                return { ok: true, label: `已应用参考截图风格（${logs.join('，') || '已同步色彩与排版'}）` };
            }

            case 'clean_empty_rows':
            case 'clean_empty_tabs':
            case 'trigger_align': {
                if (root.ReelsTableCopilot?.executeCopilotActions) {
                    const r = await root.ReelsTableCopilot.executeCopilotActions([act]);
                    return { ok: true, label: r?.summary || `已完成 ${act.type}` };
                }
                return { ok: false, label: '批量表格执行器未就绪' };
            }

            case 'clean_historical_empty_rows': {
                if (typeof root.apiFetch === 'function') {
                    const resp = await root.apiFetch('templates/clean-historical-empty-rows', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({}),
                    });
                    const data = await resp.json().catch(() => ({}));
                    if (data?.ok) {
                        return { ok: true, label: `已清理历史工程空行 ${data.removedRows || 0} 条（今日工程已自动保护）` };
                    }
                }
                return { ok: false, label: '历史空行清理接口暂不可用' };
            }

            case 'clear_workspace': {
                if (typeof root.reelsClearTasks === 'function') {
                    root.reelsClearTasks();
                    return { ok: true, label: '已触发清空当前工作区任务' };
                }
                return { ok: false, label: '清空函数未就绪' };
            }

            case 'start_export': {
                if (typeof root.reelsStartExport === 'function') {
                    root.reelsStartExport();
                    return { ok: true, label: '已启动批量视频导出渲染' };
                }
                return { ok: false, label: '导出函数未就绪' };
            }

            case 'table_copilot_actions': {
                if (root.ReelsTableCopilot?.executeCopilotActions && Array.isArray(act.actions)) {
                    const r = await root.ReelsTableCopilot.executeCopilotActions(act.actions);
                    return { ok: true, label: r?.summary || `已执行 ${act.actions.length} 项批量表格操作` };
                }
                return { ok: false, label: '批量表格 AI 引擎未就绪' };
            }

            default:
                return { ok: false, label: `暂不支持动作 ${act.type}` };
        }
    }

    async function executeWorkspaceActions(actions = []) {
        const list = Array.isArray(actions) ? actions : [];
        if (!list.length) return { ok: true, results: [], undoSnap: null };
        const hasExportOnly = list.every(a => a.type === 'start_export' || a.type === 'open_panel');
        const undoSnap = hasExportOnly ? null : _captureUndoSnapshot();
        const results = [];
        for (const act of list) {
            try {
                const res = await _executeSingleAction(act);
                results.push(res);
            } catch (err) {
                results.push({ ok: false, label: `执行失败：${err?.message || err}` });
            }
        }
        try { if (typeof root.reelsSaveHistory === 'function') root.reelsSaveHistory(); } catch (_) {}
        return { ok: results.some(r => r.ok), results, undoSnap };
    }

    class ReelsWorkspaceCopilotController {
        constructor() {
            this._root = null;
            this._isOpen = false;
            this._width = DEFAULT_WIDTH;
            this._busy = false;
            this._messages = [];
            this._sessionState = {};
            this._pendingImage = null; // { dataUrl, name }
            this._pendingPaths = [];   // string[]
            this._undoSnapshots = new Map();
            try {
                const savedW = parseInt(localStorage.getItem(WIDTH_STORAGE_KEY) || '', 10);
                if (Number.isFinite(savedW) && savedW >= MIN_WIDTH && savedW <= MAX_WIDTH) {
                    this._width = savedW;
                }
            } catch (_) {}
        }

        _ensureDOM() {
            if (this._root && document.body.contains(this._root)) return this._root;
            const aside = document.createElement('aside');
            aside.id = 'reels-ai-copilot-sidebar';
            aside.className = 'rwc-sidebar';
            aside.style.display = 'none';
            aside.style.width = `${this._width}px`;
            aside.setAttribute('aria-label', 'AI 统一侧边栏调参助手（功能开发中）');

            aside.innerHTML = `
                <div class="rwc-resize-bar" id="rwc-resize-bar" title="拖拽调节 AI 助手侧栏宽度"></div>
                <div class="rwc-shell">
                    <header class="rwc-header">
                        <div class="rwc-header-main">
                            <span class="rwc-logo">🤖</span>
                            <div class="rwc-title-col">
                                <div class="rwc-title">AI 统合助手 <span class="rwc-dev-pill">🧪 功能开发中</span></div>
                                <div class="rwc-subtitle" id="rwc-context-pill">就绪 · 侧边栏调参 / 导演 / CLI</div>
                            </div>
                        </div>
                        <div class="rwc-header-actions">
                            <button type="button" id="rwc-diagnose-btn" class="rwc-icon-btn" title="一键体检当前工程状态">🩺</button>
                            <button type="button" id="rwc-newchat-btn" class="rwc-icon-btn" title="开启新对话">🗑️</button>
                            <button type="button" id="rwc-close-btn" class="rwc-icon-btn" title="收起右侧 AI 助手">✕</button>
                        </div>
                    </header>

                    <div class="rwc-dev-banner">
                        <div class="rwc-dev-banner-title">🚧 功能开发中 · 技术难度高，研究周期长</div>
                        <div class="rwc-dev-banner-sub">已合并 <b>AI Agent · AI 导演 · Reels 助手 · CLI</b>，目前推荐作为<b>侧边栏辅助调参</b>工具使用。</div>
                        <div class="rwc-privacy-bar" id="rwc-privacy-banner">
                            <span id="rwc-privacy-text">🔒 纯本地隐私保护：默认仅用本机规则/Ollama，电脑路径绝不上传外网 API</span>
                            <button type="button" id="rwc-privacy-toggle" class="rwc-privacy-toggle" title="切换纯本地防外传与脱敏云端模式">仅本机 🔒</button>
                        </div>
                    </div>

                    <div class="rwc-tool-strip">
                        <button type="button" id="rwc-director-btn" class="rwc-strip-btn" title="打开 20 宫格 AI 制片导演与看图模仿">🎬 导演墙</button>
                        <button type="button" id="rwc-cli-btn" class="rwc-strip-btn" title="结合当前调参生成可复制的 videokit-cli 命令">⌨️ CLI命令</button>
                        <button type="button" id="rwc-skills-btn" class="rwc-strip-btn" title="查看本地 Skills 专业规范库（纯本地 Markdown，不上传）">📚 技能库</button>
                        <button type="button" id="rwc-memory-btn" class="rwc-strip-btn" title="查看本地持久化记忆与待续跑任务账本">🧠 记忆本</button>
                        <button type="button" id="rwc-eval-btn" class="rwc-strip-btn" title="运行纯本地 5 项质检与自愈反馈闭环（0 API 消耗）">✅ 本地自检</button>
                        <button type="button" id="rwc-agent-cfg-btn" class="rwc-strip-btn" title="配置本地 Ollama / 隐私防外传与语音接口">⚙️ 模型/隐私</button>
                    </div>

                    <div class="rwc-messages" id="rwc-messages"></div>

                    <div class="rwc-drop-mask" id="rwc-drop-mask">
                        <div class="rwc-drop-mask-inner">📥 松开即可附带参考截图（模仿爆款风格）或本地素材/音频/CSV 路径</div>
                    </div>

                    <footer class="rwc-composer">
                        <div class="rwc-attachments" id="rwc-attachments" style="display:none;"></div>
                        <textarea id="rwc-input" class="rwc-input" rows="2" placeholder="发一句话辅助调参：改字号/画幅/边框/配乐、生成 CLI 命令、Ctrl+V 贴截图或拖文件夹... (Enter发送)"></textarea>
                        <div class="rwc-composer-bar">
                            <div class="rwc-composer-tools">
                                <button type="button" id="rwc-attach-img-btn" class="rwc-tool-btn" title="上传参考截图，AI 自动提炼爆款配色与排版">🖼️ 参考图</button>
                                <button type="button" id="rwc-attach-path-btn" class="rwc-tool-btn" title="选择本地文件夹或 CSV 文件路径发给 AI 建表">📁 选路径</button>
                                <button type="button" id="rwc-mic-btn" class="rwc-tool-btn rwc-mic-btn" title="点击开始麦克风语音输入，再点结束识别">🎙️ 说话</button>
                                <input type="file" id="rwc-img-file-input" accept="image/*" style="display:none;">
                            </div>
                            <button type="button" id="rwc-send-btn" class="rwc-send-btn">发送 ↵</button>
                        </div>
                    </footer>
                </div>
            `;

            const workspaceRow = document.getElementById('reels-workspace-columns');
            if (workspaceRow) workspaceRow.appendChild(aside);
            else document.body.appendChild(aside);

            this._root = aside;
            this._bindEvents();
            this._renderMessages();
            return aside;
        }

        _bindEvents() {
            const r = this._root;
            if (!r) return;

            r.querySelector('#rwc-close-btn')?.addEventListener('click', () => this.close());
            r.querySelector('#rwc-newchat-btn')?.addEventListener('click', () => {
                this._messages = [];
                this._sessionState = {};
                this._pendingImage = null;
                this._pendingPaths = [];
                this._undoSnapshots.clear();
                this._renderAttachments();
                this._renderMessages();
            });
            r.querySelector('#rwc-diagnose-btn')?.addEventListener('click', () => {
                this.sendMessage('先帮我体检一下当前工程');
            });
            r.querySelector('#rwc-director-btn')?.addEventListener('click', () => {
                if (typeof root.openReelsAiDirectorModal === 'function') {
                    root.openReelsAiDirectorModal();
                } else {
                    this.sendMessage('打开 AI 制片导演');
                }
            });
            r.querySelector('#rwc-cli-btn')?.addEventListener('click', () => {
                this.generateCli();
            });
            r.querySelector('#rwc-privacy-toggle')?.addEventListener('click', () => {
                this._togglePrivacyMode();
            });
            r.querySelector('#rwc-skills-btn')?.addEventListener('click', () => {
                this.inspectLocalSkills();
            });
            r.querySelector('#rwc-memory-btn')?.addEventListener('click', () => {
                this.inspectLocalMemory();
            });
            r.querySelector('#rwc-eval-btn')?.addEventListener('click', () => {
                this.runLocalEvaluator();
            });
            r.querySelector('#rwc-agent-cfg-btn')?.addEventListener('click', () => {
                if (typeof root.AiAgentStudio?.openQuickSettingsModal === 'function') {
                    root.AiAgentStudio.openQuickSettingsModal();
                } else {
                    this.sendMessage('打开大模型配置');
                }
            });
            this._refreshPrivacyStatus();
            r.querySelector('#rwc-mic-btn')?.addEventListener('click', () => {
                this._toggleVoiceInput();
            });

            const inputEl = r.querySelector('#rwc-input');
            const sendBtn = r.querySelector('#rwc-send-btn');
            const submit = () => {
                const txt = String(inputEl?.value || '').trim();
                if (!txt && !this._pendingImage && this._pendingPaths.length === 0) return;
                if (inputEl) { inputEl.value = ''; inputEl.style.height = 'auto'; }
                this.sendMessage(txt);
            };
            sendBtn?.addEventListener('click', submit);
            inputEl?.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    submit();
                }
            });
            inputEl?.addEventListener('input', () => {
                inputEl.style.height = 'auto';
                inputEl.style.height = `${Math.min(132, Math.max(44, inputEl.scrollHeight))}px`;
            });
            // 支持 Ctrl+V 直接粘贴参考截图！
            inputEl?.addEventListener('paste', (e) => {
                const items = Array.from(e.clipboardData?.items || []);
                const imgItem = items.find(it => it.type && it.type.startsWith('image/'));
                if (!imgItem) return;
                const file = imgItem.getAsFile();
                if (!file) return;
                e.preventDefault();
                this._attachImageFile(file);
            });

            // 上传参考截图按钮
            const imgInput = r.querySelector('#rwc-img-file-input');
            r.querySelector('#rwc-attach-img-btn')?.addEventListener('click', () => imgInput?.click());
            imgInput?.addEventListener('change', (e) => {
                const f = e.target.files?.[0];
                if (f) this._attachImageFile(f);
                imgInput.value = '';
            });

            // 选本地文件夹/CSV 按钮
            r.querySelector('#rwc-attach-path-btn')?.addEventListener('click', async () => {
                try {
                    let picked = null;
                    if (typeof root.electronAPI?.selectDirectory === 'function') {
                        picked = await root.electronAPI.selectDirectory({ title: '选择素材/音频文件夹发给 AI 助手' });
                    } else if (typeof root.electronAPI?.selectFiles === 'function') {
                        const arr = await root.electronAPI.selectFiles({ title: '选择素材/音频/CSV 文件', multiple: true });
                        picked = Array.isArray(arr) ? arr[0] : arr;
                    }
                    if (picked) {
                        const arr = Array.isArray(picked) ? picked : [picked];
                        for (const p of arr) {
                            const clean = String(p || '').trim();
                            if (clean && !this._pendingPaths.includes(clean)) this._pendingPaths.push(clean);
                        }
                        this._renderAttachments();
                        inputEl?.focus();
                    }
                } catch (_) {}
            });

            // 拖拽图片或文件夹进入侧栏
            let dragDepth = 0;
            const dropMask = r.querySelector('#rwc-drop-mask');
            r.addEventListener('dragenter', (e) => {
                e.preventDefault();
                dragDepth++;
                dropMask?.classList.add('is-visible');
            });
            r.addEventListener('dragover', (e) => { e.preventDefault(); });
            r.addEventListener('dragleave', () => {
                dragDepth = Math.max(0, dragDepth - 1);
                if (dragDepth === 0) dropMask?.classList.remove('is-visible');
            });
            r.addEventListener('drop', (e) => {
                e.preventDefault();
                dragDepth = 0;
                dropMask?.classList.remove('is-visible');
                const files = Array.from(e.dataTransfer?.files || []);
                for (const f of files) {
                    if (f.type && f.type.startsWith('image/')) {
                        this._attachImageFile(f);
                        continue;
                    }
                    const localPath = root.electronAPI?.getFilePath?.(f) || f.path || '';
                    if (localPath && !this._pendingPaths.includes(localPath)) {
                        this._pendingPaths.push(localPath);
                    }
                }
                this._renderAttachments();
                inputEl?.focus();
            });

            // 左边缘拖拽调宽
            const resizer = r.querySelector('#rwc-resize-bar');
            if (resizer) {
                let startX = 0;
                let startW = this._width;
                const onMove = (ev) => {
                    const dx = startX - ev.clientX;
                    const nextW = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round(startW + dx)));
                    this._width = nextW;
                    r.style.width = `${nextW}px`;
                    root.ReelsEffectDrawer?.reposition?.();
                };
                const onUp = () => {
                    document.removeEventListener('mousemove', onMove);
                    document.removeEventListener('mouseup', onUp);
                    resizer.classList.remove('is-dragging');
                    try { localStorage.setItem(WIDTH_STORAGE_KEY, String(this._width)); } catch (_) {}
                    try { root.reelsPreviewZoom?.('fit'); } catch (_) {}
                };
                resizer.addEventListener('mousedown', (ev) => {
                    ev.preventDefault();
                    startX = ev.clientX;
                    startW = this._width;
                    resizer.classList.add('is-dragging');
                    document.addEventListener('mousemove', onMove);
                    document.addEventListener('mouseup', onUp);
                });
            }
        }

        _attachImageFile(file) {
            const reader = new FileReader();
            reader.onload = () => {
                const dataUrl = String(reader.result || '');
                if (!dataUrl.startsWith('data:image/')) return;
                this._pendingImage = { dataUrl, name: file.name || '参考截图.png' };
                this._renderAttachments();
            };
            reader.readAsDataURL(file);
        }

        _renderAttachments() {
            const host = this._root?.querySelector('#rwc-attachments');
            if (!host) return;
            if (!this._pendingImage && this._pendingPaths.length === 0) {
                host.style.display = 'none';
                host.innerHTML = '';
                return;
            }
            host.style.display = 'flex';
            const parts = [];
            if (this._pendingImage) {
                parts.push(`
                    <div class="rwc-att-chip rwc-att-img">
                        <img src="${_escHtml(this._pendingImage.dataUrl)}" alt="参考图">
                        <span>${_escHtml(this._pendingImage.name)}</span>
                        <button type="button" class="rwc-att-del" data-del-img="1">✕</button>
                    </div>
                `);
            }
            this._pendingPaths.forEach((p, idx) => {
                const base = p.split(/[/\\]/).filter(Boolean).pop() || p;
                parts.push(`
                    <div class="rwc-att-chip" title="${_escHtml(p)}">
                        <span>📁 ${_escHtml(base)}</span>
                        <button type="button" class="rwc-att-del" data-del-path="${idx}">✕</button>
                    </div>
                `);
            });
            host.innerHTML = parts.join('');
            host.querySelector('[data-del-img]')?.addEventListener('click', () => {
                this._pendingImage = null;
                this._renderAttachments();
            });
            host.querySelectorAll('[data-del-path]').forEach(btn => {
                btn.addEventListener('click', () => {
                    const idx = parseInt(btn.dataset.delPath, 10);
                    if (Number.isFinite(idx)) this._pendingPaths.splice(idx, 1);
                    this._renderAttachments();
                });
            });
        }

        _refreshContextPill() {
            const el = this._root?.querySelector('#rwc-context-pill');
            if (!el) return;
            const snap = _collectWorkspaceSnapshot();
            el.textContent = `📑 ${snap.activeTabName} · ${snap.taskCount}任务 · ${snap.aspectRatio}`;
        }

        _syncToggleButton() {
            const btn = document.getElementById('reels-workspace-copilot-toggle-btn');
            if (btn) btn.classList.toggle('is-active', this._isOpen);
            const topAgentBtn = document.getElementById('vk-mode-btn-agent');
            if (topAgentBtn) topAgentBtn.classList.toggle('is-active', this._isOpen);
        }

        async _toggleVoiceInput() {
            const micBtn = this._root?.querySelector('#rwc-mic-btn');
            const inputEl = this._root?.querySelector('#rwc-input');
            if (this._micRecorder && this._micRecorder.state === 'recording') {
                try { this._micRecorder.stop(); } catch (_) {}
                return;
            }
            if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
                root.showToast?.('当前环境不支持麦克风录音输入', 'warning');
                return;
            }
            try {
                const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                const chunks = [];
                const recorder = new MediaRecorder(stream);
                this._micRecorder = recorder;
                if (micBtn) { micBtn.classList.add('is-recording'); micBtn.textContent = '⏹️ 停止'; }
                recorder.ondataavailable = (ev) => { if (ev.data && ev.data.size > 0) chunks.push(ev.data); };
                recorder.onstop = async () => {
                    stream.getTracks().forEach(t => { try { t.stop(); } catch (_) {} });
                    this._micRecorder = null;
                    if (micBtn) { micBtn.classList.remove('is-recording'); micBtn.textContent = '🎙️ 说话'; }
                    const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
                    if (blob.size < 128) return;
                    try {
                        if (micBtn) micBtn.textContent = '⏳ 识别中';
                        let res;
                        if (typeof root.electronAPI?.apiUpload === 'function') {
                            res = await root.electronAPI.apiUpload('ai-agent/transcribe-voice', await blob.arrayBuffer(), 'sidebar-voice.webm', { language: 'auto', mimeType: blob.type || 'audio/webm' });
                        } else if (typeof root.apiFetch === 'function') {
                            const fd = new FormData();
                            fd.append('file', blob, 'sidebar-voice.webm');
                            fd.append('language', 'auto');
                            const r = await root.apiFetch('ai-agent/transcribe-voice', { method: 'POST', body: fd });
                            res = await r.json();
                        }
                        const txt = String(res?.text || res?.transcript || '').trim();
                        if (txt && inputEl) {
                            inputEl.value = inputEl.value ? `${inputEl.value} ${txt}` : txt;
                            inputEl.dispatchEvent(new Event('input', { bubbles: true }));
                            inputEl.focus();
                        }
                    } catch (err) {
                        root.showToast?.(`语音识别失败：${err?.message || err}`, 'error');
                    } finally {
                        if (micBtn) micBtn.textContent = '🎙️ 说话';
                    }
                };
                recorder.start();
            } catch (err) {
                if (micBtn) { micBtn.classList.remove('is-recording'); micBtn.textContent = '🎙️ 说话'; }
                root.showToast?.(`无法访问麦克风：${err?.message || err}`, 'warning');
            }
        }

        generateCli() {
            if (!this._isOpen) this.open();
            return this.sendMessage('结合当前参数生成 videokit-cli 命令');
        }

        toggleUnified() {
            const batchTabBtn = document.querySelector?.('.tabs .tab[data-tab="batch-reels"]');
            const isBatchActive = batchTabBtn?.classList?.contains?.('active');
            if (!isBatchActive && batchTabBtn && typeof batchTabBtn.click === 'function') {
                batchTabBtn.click();
                return this.open();
            }
            return this.toggle();
        }

        open() {
            this._ensureDOM();
            this._isOpen = true;
            this._root.style.display = 'flex';
            this._root.style.width = `${this._width}px`;
            this._refreshContextPill();
            this._syncToggleButton();
            try { localStorage.setItem(OPEN_STORAGE_KEY, '1'); } catch (_) {}
            requestAnimationFrame(() => {
                this._root?.classList.add('is-open');
                root.ReelsEffectDrawer?.reposition?.();
                try { root.reelsPreviewZoom?.('fit'); } catch (_) {}
                this._root?.querySelector('#rwc-input')?.focus();
            });
            return true;
        }

        close() {
            if (!this._isOpen) return false;
            this._isOpen = false;
            if (this._root) {
                this._root.classList.remove('is-open');
                this._root.style.display = 'none';
            }
            this._syncToggleButton();
            try { localStorage.setItem(OPEN_STORAGE_KEY, '0'); } catch (_) {}
            requestAnimationFrame(() => {
                root.ReelsEffectDrawer?.reposition?.();
                try { root.reelsPreviewZoom?.('fit'); } catch (_) {}
            });
            return true;
        }

        toggle() {
            return this._isOpen ? this.close() : this.open();
        }

        isOpen() {
            return Boolean(this._isOpen);
        }

        _renderMessages() {
            const box = this._root?.querySelector('#rwc-messages');
            if (!box) return;

            if (this._messages.length === 0) {
                box.innerHTML = `
                    <div class="rwc-welcome">
                        <div class="rwc-welcome-title">🤖 AI 统一侧边栏 · 辅助调参（研发中）</div>
                        <div class="rwc-welcome-desc">
                            已合并 <b>AI Agent · AI 导演 · Reels 助手 · CLI 联动</b>。<br>
                            当前优先帮助您在侧边栏用对话调好字幕、卡片、边框、音乐、画幅与导出参数，并生成可复制的 <code>videokit-cli</code> 批跑命令。
                        </div>
                        <div class="rwc-starter-grid">
                            <button type="button" class="rwc-starter-btn" data-prompt="把 T 字幕字号调到 56，配乐音量 20%，背景原声静音">🎛️ 调字号/音量</button>
                            <button type="button" class="rwc-starter-btn" data-prompt="生成当前参数的 CLI 命令">⌨️ 生成 CLI 命令</button>
                            <button type="button" class="rwc-starter-btn" data-prompt="换成奶油小话卡片">💬 换奶油小话卡片</button>
                            <button type="button" class="rwc-starter-btn" data-prompt="加上圣诞纯净静态边框不要粒子">🎄 圣诞纯净边框</button>
                            <button type="button" class="rwc-starter-btn" data-prompt="先帮我体检一下当前工程">🩺 体检当前工程</button>
                            <button type="button" class="rwc-starter-btn" data-prompt="打开 AI 制片导演">🎬 20宫格导演墙</button>
                        </div>
                        <div class="rwc-welcome-tip">💡 支持 <b>Ctrl+V 贴截图</b>反推参数、拖入素材文件夹/CSV、或点击下方 <b>🎙️ 说话</b> 语音调参；高风险操作会先弹窗确认。</div>
                    </div>
                `;
                box.querySelectorAll('.rwc-starter-btn').forEach(btn => {
                    btn.addEventListener('click', () => this.sendMessage(btn.dataset.prompt || ''));
                });
                return;
            }

            const frag = document.createDocumentFragment();
            for (const m of this._messages) {
                const row = document.createElement('div');
                row.className = `rwc-msg rwc-msg-${m.role}`;
                if (m.role === 'user') {
                    const imgHtml = m.imageDataUrl ? `<img class="rwc-msg-img" src="${_escHtml(m.imageDataUrl)}" alt="参考图">` : '';
                    const pathHtml = (m.droppedPaths && m.droppedPaths.length)
                        ? `<div class="rwc-msg-paths">${m.droppedPaths.map(p => `<span class="rwc-path-pill" title="${_escHtml(p)}">📁 ${_escHtml(p.split(/[/\\]/).filter(Boolean).pop() || p)}</span>`).join('')}</div>`
                        : '';
                    row.innerHTML = `<div class="rwc-bubble rwc-bubble-user">${imgHtml}${pathHtml}<div>${_escHtml(m.text || (m.imageDataUrl ? '请参考这张截图模仿风格' : ''))}</div></div>`;
                } else if (m.loading) {
                    row.innerHTML = `<div class="rwc-bubble rwc-bubble-ai"><div class="rwc-thinking"><span class="rwc-dot"></span><span class="rwc-dot"></span><span class="rwc-dot"></span> 正在分析当前工程并规划操作...</div></div>`;
                } else {
                    const bubble = document.createElement('div');
                    bubble.className = 'rwc-bubble rwc-bubble-ai';
                    bubble.innerHTML = `<div class="rwc-md">${_renderMarkdownLite(m.text)}</div>`;

                    // 1. 高风险待确认方案卡
                    if (m.requiresConfirm && m.planStatus === 'pending' && Array.isArray(m.actions) && m.actions.length > 0) {
                        const card = document.createElement('div');
                        card.className = 'rwc-plan-card';
                        const stepsHtml = (m.summarySteps && m.summarySteps.length ? m.summarySteps : m.actions.map(a => a.type))
                            .map(s => `<li>${_escHtml(s)}</li>`).join('');
                        card.innerHTML = `
                            <div class="rwc-plan-head">⚠️ 高影响操作 · 请确认方案</div>
                            ${m.confirmSummary ? `<div class="rwc-plan-reason">影响范围：${_escHtml(m.confirmSummary)}</div>` : ''}
                            <ul class="rwc-plan-steps">${stepsHtml}</ul>
                            <div class="rwc-plan-actions">
                                <button type="button" class="rwc-btn-confirm">✅ 确认执行</button>
                                <button type="button" class="rwc-btn-cancel">取消</button>
                            </div>
                        `;
                        card.querySelector('.rwc-btn-confirm')?.addEventListener('click', () => this._confirmPlanMessage(m.id));
                        card.querySelector('.rwc-btn-cancel')?.addEventListener('click', () => {
                            m.planStatus = 'cancelled';
                            this._renderMessages();
                        });
                        bubble.appendChild(card);
                    } else if (m.planStatus === 'cancelled') {
                        const badge = document.createElement('div');
                        badge.className = 'rwc-exec-cancelled';
                        badge.textContent = '已取消该高风险方案，未改动工程。';
                        bubble.appendChild(badge);
                    }

                    // 1b. CLI 联动命令卡（一键复制）
                    if (Array.isArray(m.cliCommands) && m.cliCommands.length > 0) {
                        const cliCard = document.createElement('div');
                        cliCard.className = 'rwc-cli-card';
                        cliCard.innerHTML = m.cliCommands.map((item, idx) => `
                            <div class="rwc-cli-item">
                                <div class="rwc-cli-row">
                                    <span class="rwc-cli-label">${_escHtml(item.label || `CLI 命令 ${idx + 1}`)}</span>
                                    <button type="button" class="rwc-cli-copy-btn" data-cli-idx="${idx}">📋 复制</button>
                                </div>
                                <code class="rwc-cli-code">${_escHtml(item.cmd || '')}</code>
                            </div>
                        `).join('');
                        cliCard.querySelectorAll('.rwc-cli-copy-btn').forEach(btn => {
                            btn.addEventListener('click', async () => {
                                const cIdx = parseInt(btn.dataset.cliIdx, 10);
                                const cmdText = m.cliCommands?.[cIdx]?.cmd || '';
                                if (!cmdText) return;
                                try {
                                    await navigator.clipboard.writeText(cmdText);
                                    btn.textContent = '✅ 已复制';
                                    setTimeout(() => { btn.textContent = '📋 复制'; }, 1600);
                                } catch (_) {
                                    root.showToast?.(cmdText, 'info', 4000);
                                }
                            });
                        });
                        bubble.appendChild(cliCard);
                    }

                    // 2. 已执行结果清单 + 一键撤销
                    if (Array.isArray(m.execResults) && m.execResults.length > 0) {
                        const log = document.createElement('div');
                        log.className = 'rwc-exec-log';
                        log.innerHTML = m.execResults.map(r =>
                            `<div class="rwc-exec-item ${r.ok ? 'is-ok' : 'is-err'}">${r.ok ? '✅' : '⚠️'} ${_escHtml(r.label)}</div>`
                        ).join('');
                        if (m.undoId && this._undoSnapshots.has(m.undoId)) {
                            const undoBtn = document.createElement('button');
                            undoBtn.type = 'button';
                            undoBtn.className = 'rwc-undo-btn';
                            undoBtn.textContent = m.undone ? '✓ 已撤销' : '↩️ 一键撤销本次修改';
                            undoBtn.disabled = Boolean(m.undone);
                            undoBtn.addEventListener('click', () => {
                                const snap = this._undoSnapshots.get(m.undoId);
                                if (snap && _restoreUndoSnapshot(snap)) {
                                    m.undone = true;
                                    this._refreshContextPill();
                                    this._renderMessages();
                                }
                            });
                            log.appendChild(undoBtn);
                        }
                        bubble.appendChild(log);
                    }

                    // 3. 快捷追问按钮
                    if (Array.isArray(m.quickReplies) && m.quickReplies.length > 0 && m.id === this._messages[this._messages.length - 1]?.id) {
                        const qrWrap = document.createElement('div');
                        qrWrap.className = 'rwc-quick-replies';
                        for (const q of m.quickReplies) {
                            const qb = document.createElement('button');
                            qb.type = 'button';
                            qb.className = 'rwc-qr-btn';
                            qb.textContent = q;
                            qb.addEventListener('click', () => this.sendMessage(q));
                            qrWrap.appendChild(qb);
                        }
                        bubble.appendChild(qrWrap);
                    }
                    row.appendChild(bubble);
                }
                frag.appendChild(row);
            }
            box.innerHTML = '';
            box.appendChild(frag);
            box.scrollTop = box.scrollHeight;
        }

        async _confirmPlanMessage(msgId) {
            const m = this._messages.find(x => x.id === msgId);
            if (!m || m.planStatus !== 'pending') return;
            m.planStatus = 'executing';
            this._renderMessages();
            const execRes = await executeWorkspaceActions(m.actions || []);
            m.planStatus = 'done';
            m.execResults = execRes.results;
            if (execRes.undoSnap) {
                const uid = `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
                this._undoSnapshots.set(uid, execRes.undoSnap);
                m.undoId = uid;
            }
            this._refreshContextPill();
            this._renderMessages();
        }

        async _callBackend(payload) {
            if (typeof root.apiFetch === 'function') {
                const resp = await root.apiFetch('workspace-copilot/chat', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload),
                });
                return await resp.json();
            }
            if (typeof root.electronAPI?.apiCall === 'function') {
                return await root.electronAPI.apiCall('workspace-copilot/chat', payload);
            }
            throw new Error('后端 API 桥接未就绪');
        }

        async sendMessage(text = '') {
            if (this._busy) return;
            const cleanText = String(text || '').trim();
            const imageDataUrl = this._pendingImage?.dataUrl || '';
            const droppedPaths = [...this._pendingPaths];
            if (!cleanText && !imageDataUrl && droppedPaths.length === 0) return;

            this._pendingImage = null;
            this._pendingPaths = [];
            this._renderAttachments();

            this._messages.push({
                id: `m_${Date.now()}_u`,
                role: 'user',
                text: cleanText,
                imageDataUrl,
                droppedPaths,
            });
            const loadingId = `m_${Date.now()}_l`;
            this._messages.push({ id: loadingId, role: 'assistant', loading: true });
            this._busy = true;
            const sendBtn = this._root?.querySelector('#rwc-send-btn');
            if (sendBtn) { sendBtn.disabled = true; sendBtn.textContent = '思考中...'; }
            this._renderMessages();

            try {
                const snapshot = _collectWorkspaceSnapshot();
                const history = this._messages
                    .filter(m => !m.loading && m.text)
                    .slice(-8)
                    .map(m => ({ role: m.role, text: m.text }));
                const data = await this._callBackend({
                    message: cleanText,
                    imageDataUrl,
                    droppedPaths,
                    workspaceSnapshot: snapshot,
                    sessionState: this._sessionState,
                    history,
                });

                this._messages = this._messages.filter(m => m.id !== loadingId);
                if (!data || data.ok === false) {
                    throw new Error(data?.error || 'AI 助手返回异常');
                }
                if (data.state && typeof data.state === 'object') {
                    this._sessionState = data.state;
                }

                const aiMsg = {
                    id: `m_${Date.now()}_a`,
                    role: 'assistant',
                    text: String(data.reply || '已完成处理。'),
                    summarySteps: Array.isArray(data.summarySteps) ? data.summarySteps : [],
                    actions: Array.isArray(data.actions) ? data.actions : [],
                    cliCommands: Array.isArray(data.cliCommands) ? data.cliCommands : [],
                    riskLevel: data.riskLevel || 'none',
                    requiresConfirm: Boolean(data.requiresConfirm),
                    confirmSummary: String(data.confirmSummary || ''),
                    planStatus: data.requiresConfirm ? 'pending' : 'done',
                    quickReplies: Array.isArray(data.quickReplies) ? data.quickReplies : [],
                    execResults: [],
                    undoId: '',
                    undone: false,
                };

                // 低风险指令：立即自动执行 + 保留一键撤销快照！
                if (aiMsg.actions.length > 0 && !aiMsg.requiresConfirm) {
                    const execRes = await executeWorkspaceActions(aiMsg.actions);
                    aiMsg.execResults = execRes.results;
                    if (execRes.undoSnap) {
                        const uid = `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
                        this._undoSnapshots.set(uid, execRes.undoSnap);
                        aiMsg.undoId = uid;
                    }
                }

                this._messages.push(aiMsg);
                this._refreshContextPill();
            } catch (err) {
                this._messages = this._messages.filter(m => m.id !== loadingId);
                this._messages.push({
                    id: `m_${Date.now()}_e`,
                    role: 'assistant',
                    text: `⚠️ 请求失败：\`${err?.message || err}\`\n提示：若刚刚更新本地代码，请重启桌面端一次以激活最新 AI 对话后端接口。`,
                    quickReplies: ['先帮我体检一下当前工程', '打开卡片与小话大图库'],
                });
            } finally {
                this._busy = false;
                if (sendBtn) { sendBtn.disabled = false; sendBtn.textContent = '发送 ↵'; }
                this._renderMessages();
            }
        }

        async _refreshPrivacyStatus() {
            const bar = this._root?.querySelector('#rwc-privacy-banner');
            const textEl = this._root?.querySelector('#rwc-privacy-text');
            const btn = this._root?.querySelector('#rwc-privacy-toggle');
            if (!bar || !textEl || !btn) return;
            try {
                const cfg = await root.electronAPI?.apiCall?.('settings/ai-agent', { _method: 'GET' });
                const isStrict = !cfg || cfg.privacyMode !== 'cloud_redacted';
                this._privacyMode = isStrict ? 'local_strict' : 'cloud_redacted';
                bar.classList.toggle('is-cloud', !isStrict);
                textEl.textContent = isStrict
                    ? '🔒 纯本地隐私保护：默认仅用本机规则/Ollama，电脑路径绝不上传外网 API'
                    : '🛡️ 脱敏云端模式：已自动隐去电脑盘符路径、用户名与内网 IP';
                btn.textContent = isStrict ? '仅本机 🔒' : '脱敏云端 🛡️';
            } catch (_) {}
        }

        async _togglePrivacyMode() {
            const nextMode = this._privacyMode === 'cloud_redacted' ? 'local_strict' : 'cloud_redacted';
            try {
                await root.electronAPI?.apiCall?.('settings/ai-agent', { privacyMode: nextMode });
                await this._refreshPrivacyStatus();
                try { await root.AiAgentStudio?.syncSettingsFromServer?.(); } catch (_) {}
                this._messages.push({
                    id: `m_${Date.now()}_priv`,
                    role: 'assistant',
                    text: nextMode === 'local_strict'
                        ? '🔒 **已锁定为「纯本地隐私模式」**\n所有目录路径、工程内容与对话仅在本机规则引擎或本地 Ollama 处理，严禁发送至外网 API。'
                        : '🛡️ **已切换为「脱敏云端模式」**\n请求外网 API 前会自动将本地盘符路径、电脑用户名与内网 IP 替换为匿名代号，并在本机还原。',
                });
                this._renderMessages();
            } catch (err) {
                root.showToast?.(`隐私策略切换失败: ${err?.message || err}`, 'warning');
            }
        }

        async inspectLocalSkills() {
            if (!this._isOpen) this.open();
            try {
                const res = await root.electronAPI?.apiCall?.('agent-skills/list', { _method: 'POST' });
                const skills = Array.isArray(res?.skills) ? res.skills : [];
                const lines = skills.map(s => `- **${s.name}** (\`${s.id}\`)：触发词 \`${(s.triggers || []).slice(0, 4).join(', ')}\`\n  ${s.goal}`);
                this._messages.push({
                    id: `m_${Date.now()}_sk`,
                    role: 'assistant',
                    text: `📚 **本地专业技能库 (${skills.length} 个 Skill，全部存放在本机硬盘)**\n\n${lines.join('\n') || '暂无自定义 Skill'}\n\n💡 在对话中只需说对应主题词（如“圣诞 2027”、“祷告”、“本地隐私”），AI 会自动挂载对应规范执行。`,
                });
            } catch (err) {
                this._messages.push({ id: `m_${Date.now()}_ske`, role: 'assistant', text: `⚠️ 读取技能库失败: ${err?.message || err}` });
            }
            this._renderMessages();
        }

        async inspectLocalMemory() {
            if (!this._isOpen) this.open();
            try {
                const res = await root.electronAPI?.apiCall?.('agent-memory/summary', { query: '' });
                const rulesTxt = (res?.rules || []).map(r => `- ${r.text}`).join('\n') || '- 暂无额外长期规则（默认严格保护电脑隐私）';
                const lessonsTxt = (res?.lessons || []).map(l => `- ${l.pattern} → **${l.fixApplied}**（${l.count || 1}次）`).join('\n') || '- 尚无待沉淀的质检自愈经验，点击「✅ 本地自检」后会自动累积';
                const runsTxt = (res?.pendingRuns || []).map(r => `- \`${r.runId}\` ${r.goal}（完成 ${r.completedItems?.length || 0}/${r.totalCount || 0}，异常 ${r.failedItems?.length || 0}）`).join('\n') || '- 当前无中断未完任务';
                this._messages.push({
                    id: `m_${Date.now()}_mem`,
                    role: 'assistant',
                    text: `🧠 **本地持久化记忆与任务账本**（隐私策略：\`${res?.privacyMode || 'local_strict'}\`）\n\n**长期规则（${res?.rulesCount || 0}）**\n${rulesTxt}\n\n**自愈避坑经验（${res?.lessonsCount || 0}）**\n${lessonsTxt}\n\n**任务状态账本（累计 ${res?.runsCount || 0} 批）**\n${runsTxt}`,
                });
            } catch (err) {
                this._messages.push({ id: `m_${Date.now()}_meme`, role: 'assistant', text: `⚠️ 读取本地记忆库失败: ${err?.message || err}` });
            }
            this._renderMessages();
        }

        async runLocalEvaluator() {
            if (!this._isOpen) this.open();
            const tasks = Array.isArray(root._reelsState?.tasks) ? root._reelsState.tasks : [];
            if (!tasks.length) {
                this._messages.push({ id: `m_${Date.now()}_ev0`, role: 'assistant', text: '✅ 当前批量队列还没有任务，先添加素材后再运行「本地自检闭环」。' });
                this._renderMessages();
                return;
            }
            try {
                const res = await root.electronAPI?.apiCall?.('agent-evaluator/run', {
                    tasks,
                    maxLoops: 2,
                    goal: `侧边栏纯本地质检 (${tasks.length} 条)`,
                });
                if (Array.isArray(res?.tasks) && root._reelsState?.tasks) {
                    root._reelsState.tasks.forEach((orig, idx) => {
                        if (res.tasks[idx] && orig) Object.assign(orig, res.tasks[idx]);
                    });
                    try { root._reelsState?.overlayPanel?.refresh?.(); } catch (_) {}
                    try { root.renderBatchTable?.(); } catch (_) {}
                    try { root.reelsRequestPreviewRender?.(); } catch (_) {}
                }
                const fixes = (res?.loops || []).flatMap(lp => lp.fixes || []);
                const fixLines = fixes.slice(0, 8).map(f => `- #${f.index} ${f.title}：${f.fix}`).join('\n');
                this._messages.push({
                    id: `m_${Date.now()}_ev1`,
                    role: 'assistant',
                    text: `✅ **纯本地 5 项质检与自愈闭环完成（0 外网 API 调用）**\n- 质检均分：**${res?.avgScore ?? 100} 分**\n- 通过：**${res?.passedCount ?? 0}** / 待补素材：**${res?.failedCount ?? 0}**\n- 本次自愈修正：**${fixes.length}** 处（已写入本地经验记忆）${fixLines ? `\n\n${fixLines}` : ''}`,
                });
            } catch (err) {
                this._messages.push({ id: `m_${Date.now()}_eve`, role: 'assistant', text: `⚠️ 本地质检失败: ${err?.message || err}` });
            }
            this._renderMessages();
        }
    }

    const instance = new ReelsWorkspaceCopilotController();
    root.ReelsWorkspaceCopilot = instance;
    root.ReelsWorkspaceCopilotController = ReelsWorkspaceCopilotController;
    root._executeWorkspaceCopilotActions = executeWorkspaceActions;

    // 若用户上次保持展开状态，在 DOM 就绪后自动恢复
    if (typeof document !== 'undefined') {
        const maybeRestore = () => {
            try {
                if (localStorage.getItem(OPEN_STORAGE_KEY) === '1' && document.getElementById('reels-workspace-columns')) {
                    instance.open();
                }
            } catch (_) {}
        };
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(maybeRestore, 350));
        else setTimeout(maybeRestore, 350);
    }
})(typeof window !== 'undefined' ? window : globalThis);
