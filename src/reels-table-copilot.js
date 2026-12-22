/**
 * reels-table-copilot.js — 批量表格底栏「🤖 AI 智能操盘手」
 *
 * 挂载在批量表格底部 `.rbt-footer` (`#rbt-copilot-footer-slot`)：
 *   - 精通批量表格全部 40 列参数（含 🎬 开场效果、🎄 小图标/本地GIF、34套团队平铺模板、滚动/T字幕、配乐/素材池、听译对齐）
 *   - 支持直接拖入音频/素材文件夹路径 → 扫盘体检 → 数量不匹配主动追问（顺序复用 / 随机混音保文案顺序 / 指定混音 / 单一声音 / 对齐截断）
 *   - 支持直接拖入或导入 .csv / .tsv / .txt 文件、或直接粘贴多行文案/Google 表格两列 → 自动列映射按顺序/关键词匹配填表
 *   - 先预览确认 + 全工作区快照一键撤销（↩️ 撤销AI）
 */
(function () {
    'use strict';

    const _state = {
        drawerOpen: false,
        busy: false,
        messages: [],
        sessionState: {},
        pendingConfirm: null, // { actions, previewSummary }
        undoStack: [],
        draftInput: '',
        mountedContainer: null,
    };

    function _esc(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function _renderRichText(raw) {
        const escaped = _esc(raw);
        return escaped
            .replace(/\*\*([^*]+)\*\*/g, '<strong style="color:#f8fafc;">$1</strong>')
            .replace(/\*([^*]+)\*/g, '<em style="color:#bae6fd;">$1</em>')
            .replace(/\n/g, '<br>');
    }

    function _api() {
        return (typeof window !== 'undefined' && window._reelsBatchTableApi) ? window._reelsBatchTableApi : null;
    }

    function _buildTableSummary() {
        const api = _api();
        if (!api) return {};
        const tasks = api.getTasks() || [];
        const tabs = api.getTabs() || [];
        const activeTab = api.getActiveTab();
        const selected = api.getSelectedIndices ? api.getSelectedIndices() : [];
        const sampleOverlays = tasks[0]?.overlays || [];
        const hasScrollLayer = sampleOverlays.some(o => o && o.type === 'scroll');
        const hasTextCardLayer = sampleOverlays.some(o => o && o.type === 'textcard');
        const introOpts = api.getIntroOptions ? api.getIntroOptions() : [];
        const stickerOpts = api.getStickerOptions ? api.getStickerOptions() : [];
        const introCategories = api.getIntroCategories ? api.getIntroCategories() : [];
        const stickerCategories = api.getStickerCategories ? api.getStickerCategories() : [];
        return {
            activeTabName: activeTab?.name || '默认',
            taskCount: tasks.length,
            selectedCount: selected.length,
            tabNames: tabs.map(t => t?.name || '').filter(Boolean),
            hasScrollLayer,
            hasTextCardLayer,
            introCategories,
            stickerCategories,
            introSample: introOpts.slice(0, 14).map(o => `${o.id}(${o.label})`),
            stickerSample: stickerOpts.slice(0, 14).map(o => `${o.value}(${o.label})`),
        };
    }

    function _resolveTargetIndices(scope = 'all') {
        const api = _api();
        if (!api) return [];
        const tasks = api.getTasks() || [];
        if (scope === 'selected') {
            const sel = api.getSelectedIndices ? api.getSelectedIndices() : [];
            if (sel.length > 0) return sel;
        }
        return tasks.map((_, i) => i);
    }

    function _ensureScrollOverlayOnTask(task, templateOverlays = []) {
        if (!Array.isArray(task.overlays)) task.overlays = [];
        let sc = task.overlays.find(o => o && o.type === 'scroll');
        if (!sc) {
            const tplSc = (templateOverlays || []).find(o => o && o.type === 'scroll');
            if (tplSc) {
                sc = JSON.parse(JSON.stringify(tplSc));
                sc.id = `ov_sc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
                task.overlays.push(sc);
            } else if (typeof window.ReelsOverlay?.createScrollOverlay === 'function') {
                sc = window.ReelsOverlay.createScrollOverlay({ content: '', start: 0, end: 9999 });
                task.overlays.push(sc);
            } else {
                sc = { id: `ov_sc_${Date.now().toString(36)}`, type: 'scroll', content: '', start: 0, end: 9999 };
                task.overlays.push(sc);
            }
        }
        return sc;
    }

    function _applyRecordFieldsToTask(task, rec, api) {
        if (!task || !rec) return;
        if (rec.exportName) task.exportName = rec.exportName;
        if (rec.bgPath) { task.bgPath = rec.bgPath; task.videoPath = rec.bgPath; task.bgMode = 'single'; }
        if (rec.audioPath) task.audioPath = rec.audioPath;
        if (rec.bgmPath) { task.bgmPath = rec.bgmPath; task.bgmEnabled = true; }
        if (rec.hookFile) task.hookFile = rec.hookFile;
        if (rec.customDuration !== undefined && rec.customDuration !== '') {
            const num = parseFloat(rec.customDuration);
            if (Number.isFinite(num) && num > 0) task.customDuration = num;
        }
        if (rec.ttsVoiceId) task.ttsVoiceId = rec.ttsVoiceId;
        if (rec.aiScript) task.aiScript = rec.aiScript;
        if (rec.ttsText) task.ttsText = rec.ttsText;
        if (rec.txtContent) task.txtContent = rec.txtContent;
        if (rec.subtitlePreset) api.applySubtitlePresetToTask(task, rec.subtitlePreset);
        if (rec.scrollPreset) api.applyScrollStylePresetToTask(task, rec.scrollPreset, { createIfMissing: true });
        if (rec.overlayPreset) api.applyOverlayPresetToTask(task, rec.overlayPreset, { loadMode: 'replace', textMode: 'keep' });
        if (rec.intro_preset !== undefined) api.applyIntroPresetToTask(task, rec.intro_preset);
        if (rec.sticker_kind !== undefined) api.applyStickerChoiceToTask(task, rec.sticker_kind);
        if (rec.scroll_title !== undefined) {
            _ensureScrollOverlayOnTask(task);
            api.applyOverlayField(task, 'scroll_title', rec.scroll_title, '', 0, 'scroll');
        }
        if (rec.scroll_body !== undefined) {
            _ensureScrollOverlayOnTask(task);
            api.applyOverlayField(task, 'scroll_body', rec.scroll_body, '', 0, 'scroll');
        }
        if (rec.overlay_title !== undefined) api.applyOverlayField(task, 'overlay_title', rec.overlay_title, '', 0, 'textcard');
        if (rec.overlay_body !== undefined) api.applyOverlayField(task, 'overlay_body', rec.overlay_body, '', 0, 'textcard');
        if (rec.overlay_footer !== undefined) api.applyOverlayField(task, 'overlay_footer', rec.overlay_footer, '', 0, 'textcard');
    }

    function executeCopilotActions(actions = []) {
        const api = _api();
        if (!api) return { ok: false, report: '⚠️ 批量表格尚未就绪' };
        if (!Array.isArray(actions) || actions.length === 0) return { ok: true, report: '' };

        // Snapshot before mutating so ↩️ 撤销AI can always restore cleanly
        try {
            const snap = api.snapshotWorkspace();
            if (snap) {
                _state.undoStack.push(snap);
                if (_state.undoStack.length > 15) _state.undoStack.shift();
            }
        } catch (_) {}

        const reports = [];
        let shouldSyncAndRender = false;
        let alignOffer = null;

        for (const act of actions) {
            if (!act || !act.type) continue;

            if (act.type === 'build_multi_tab_sets' && act.plan?.tabs?.length) {
                const templateTask = (api.getTasks() || [])[0] || null;
                const templateOverlays = Array.isArray(templateTask?.overlays)
                    ? JSON.parse(JSON.stringify(templateTask.overlays))
                    : [];
                const templateSubStyle = templateTask?.subtitleStyle ? JSON.parse(JSON.stringify(templateTask.subtitleStyle)) : null;
                const templateSubName = templateTask?._subtitlePreset || '';
                const createdTabNames = [];
                const createdTabIds = [];
                let totalRowsCreated = 0;
                let unalignedAudioCount = 0;
                let unalignedVideoCount = 0;

                const devPrefs = api.getDevBuilderPresetPrefs ? api.getDevBuilderPresetPrefs() : {};
                const syncedSummaryParts = [];
                const tabSubPool = devPrefs.subtitleAssign?.mode === 'random_per_tab' && api.getPresetCandidatePool
                    ? api.getPresetCandidatePool('subtitle', devPrefs.subtitleAssign.category || 'ALL') : [];
                const tabScrollPool = devPrefs.scrollAssign?.mode === 'random_per_tab' && api.getPresetCandidatePool
                    ? api.getPresetCandidatePool('scroll', devPrefs.scrollAssign.category || 'ALL') : [];
                const tabIntroPool = devPrefs.introAssign?.mode === 'random_per_tab' && api.getPresetCandidatePool
                    ? api.getPresetCandidatePool('intro', devPrefs.introAssign.category || 'ALL') : [];
                const tabStickerPool = devPrefs.stickerAssign?.mode === 'random_per_tab' && api.getPresetCandidatePool
                    ? api.getPresetCandidatePool('sticker', devPrefs.stickerAssign.category || 'ALL') : [];
                const usedTabSub = new Set();
                const usedTabScroll = new Set();
                const usedTabIntro = new Set();
                const usedTabSticker = new Set();
                const pickDistinct = (pool, used) => {
                    if (!Array.isArray(pool) || pool.length === 0) return null;
                    const avail = pool.filter(it => !used.has(it.key));
                    const src = avail.length > 0 ? avail : pool;
                    const picked = src[Math.floor(Math.random() * src.length)] || src[0];
                    if (picked) used.add(picked.key);
                    return picked;
                };
                if (devPrefs.introAssign?.mode && devPrefs.introAssign.mode !== 'keep') {
                    syncedSummaryParts.push(`开场(${devPrefs.introAssign.mode === 'random_per_tab' ? `随机·${devPrefs.introAssign.category || '全部分类'}` : (devPrefs.introAssign.mode === 'clear' ? '清空' : '统一指定')})`);
                }
                if (devPrefs.stickerAssign?.mode && devPrefs.stickerAssign.mode !== 'keep') {
                    syncedSummaryParts.push(`小图标(${devPrefs.stickerAssign.mode === 'random_per_tab' ? `随机·${devPrefs.stickerAssign.category === '__local_gif__' ? '本地GIF库' : (devPrefs.stickerAssign.category || '全部分类')}` : (devPrefs.stickerAssign.mode === 'clear' ? '清空' : '统一指定')})`);
                }

                for (const tabSpec of act.plan.tabs) {
                    const newTab = api.addTab(tabSpec.tabName || `套装_${tabSpec.setIndex}`, '', { live: true });
                    if (newTab?.id) createdTabIds.push(newTab.id);
                    if (tabSpec.materialDir) newTab.materialDir = tabSpec.materialDir;
                    const tabSubKey = devPrefs.subtitleAssign?.mode === 'fixed'
                        ? (devPrefs.subtitleAssign.preset || '')
                        : (devPrefs.subtitleAssign?.mode === 'random_per_tab' ? (pickDistinct(tabSubPool, usedTabSub)?.key || '') : '');
                    const tabScrollKey = devPrefs.scrollAssign?.mode === 'fixed'
                        ? (devPrefs.scrollAssign.preset || '')
                        : (devPrefs.scrollAssign?.mode === 'random_per_tab' ? (pickDistinct(tabScrollPool, usedTabScroll)?.key || '') : '');
                    const tabIntroKey = devPrefs.introAssign?.mode === 'clear'
                        ? '__clear__'
                        : (devPrefs.introAssign?.mode === 'fixed'
                            ? (devPrefs.introAssign.preset || '')
                            : (devPrefs.introAssign?.mode === 'random_per_tab' ? (pickDistinct(tabIntroPool, usedTabIntro)?.key || '') : ''));
                    const tabStickerKey = devPrefs.stickerAssign?.mode === 'clear'
                        ? '__clear__'
                        : (devPrefs.stickerAssign?.mode === 'fixed'
                            ? (devPrefs.stickerAssign.preset || '')
                            : (devPrefs.stickerAssign?.mode === 'random_per_tab' ? (pickDistinct(tabStickerPool, usedTabSticker)?.key || '') : ''));
                    const newTasks = [];
                    for (const rSpec of (tabSpec.rows || [])) {
                        const task = api.createEmptyTask();
                        task.overlays = templateOverlays.length
                            ? JSON.parse(JSON.stringify(templateOverlays)).map((o, oi) => ({
                                ...o,
                                id: `${o.type || 'ov'}_${Date.now().toString(36)}_${tabSpec.setIndex}_${rSpec.rowIndex}_${oi}`,
                            }))
                            : [];
                        if (templateSubStyle) {
                            task.subtitleStyle = JSON.parse(JSON.stringify(templateSubStyle));
                            task._subtitlePreset = templateSubName;
                        }
                        if (rSpec.bgMode === 'multi' && Array.isArray(rSpec.bgClipPool) && rSpec.bgClipPool.length > 1) {
                            task.bgMode = 'multi';
                            task.bgPath = rSpec.bgPath || rSpec.bgClipPool[0];
                            task.videoPath = task.bgPath;
                            task.bgClipPool = [...rSpec.bgClipPool];
                            task.clipPoolDir = rSpec.clipPoolDir || '';
                            task.bgClipOrder = 'sequence';
                        } else if (rSpec.bgPath) {
                            task.bgMode = 'single';
                            task.bgPath = rSpec.bgPath;
                            task.videoPath = rSpec.bgPath;
                        }
                        if (rSpec.audioPath) task.audioPath = rSpec.audioPath;
                        if (rSpec.srtPath) task.srtPath = rSpec.srtPath;
                        if (rSpec.txtPath) task.txtPath = rSpec.txtPath;
                        if (rSpec.ttsVoiceId) task.ttsVoiceId = rSpec.ttsVoiceId;
                        if (act.mode === 'scroll') {
                            const sc = _ensureScrollOverlayOnTask(task, templateOverlays);
                            if (rSpec.text) {
                                sc.content = rSpec.text;
                                task.txtContent = rSpec.text;
                            }
                        } else if (rSpec.text) {
                            task.txtContent = rSpec.text;
                            api.applyOverlayField(task, 'overlay_body', rSpec.text, '', 0, 'textcard');
                        }
                        if (tabSubKey) api.applySubtitlePresetToTask(task, tabSubKey);
                        if (tabScrollKey) api.applyScrollStylePresetToTask(task, tabScrollKey, { createIfMissing: true });
                        if (tabIntroKey === '__clear__') api.applyIntroPresetToTask(task, '');
                        else if (tabIntroKey) api.applyIntroPresetToTask(task, tabIntroKey);
                        if (tabStickerKey === '__clear__') api.applyStickerChoiceToTask(task, '');
                        else if (tabStickerKey) api.applyStickerChoiceToTask(task, tabStickerKey);
                        if (!task.srtPath) {
                            if (task.audioPath) unalignedAudioCount++;
                            else if (task.bgPath) unalignedVideoCount++;
                        }
                        newTasks.push(task);
                    }
                    window._reelsState.tasks = newTasks;
                    api.syncTasksToActiveTab();
                    createdTabNames.push(newTab.name);
                    totalRowsCreated += newTasks.length;
                }
                shouldSyncAndRender = true;
                reports.push(`已一键创建 **${createdTabNames.length} 个套装标签页**（共 **${totalRowsCreated} 条任务**）${syncedSummaryParts.length ? `，并同步应用开发者预设：${syncedSummaryParts.join(' + ')}` : ''}`);
                if (unalignedAudioCount > 0 || unalignedVideoCount > 0) {
                    alignOffer = {
                        tabCount: createdTabIds.length || createdTabNames.length,
                        createdTabIds,
                        audioCount: unalignedAudioCount,
                        videoCount: unalignedVideoCount,
                        alignSource: unalignedAudioCount > 0 ? 'audio' : 'video',
                        defaultMode: createdTabNames.length > 1 ? 'all_tabs' : 'current',
                        targetCol: act.mode === 'scroll' ? 'scroll_body' : (act.mode === 'textcard' ? 'overlay_body' : 'txtContent'),
                    };
                }
            } else if (act.type === 'apply_csv_records' && Array.isArray(act.records)) {
                const records = act.records;
                const hasGroups = records.some(r => r.tabGroup);
                const touchedTasks = [];
                const createdTabIds = [];
                let filledScroll = false;
                let filledCard = false;
                if (hasGroups) {
                    const byGroup = new Map();
                    for (const rec of records) {
                        const g = String(rec.tabGroup || '默认分组').trim() || '默认分组';
                        if (!byGroup.has(g)) byGroup.set(g, []);
                        byGroup.get(g).push(rec);
                    }
                    let tabCnt = 0, rowCnt = 0;
                    for (const [gName, gRecs] of byGroup.entries()) {
                        const tb = api.addTab(gName, '', { live: true });
                        if (tb?.id) createdTabIds.push(tb.id);
                        const tasks = [];
                        for (const rec of gRecs) {
                            const t = api.createEmptyTask();
                            _applyRecordFieldsToTask(t, rec, api);
                            if (rec.scroll_body || rec.scroll_title) filledScroll = true;
                            if (rec.overlay_body || rec.overlay_title) filledCard = true;
                            tasks.push(t);
                            touchedTasks.push(t);
                            rowCnt++;
                        }
                        window._reelsState.tasks = tasks;
                        api.syncTasksToActiveTab();
                        tabCnt++;
                    }
                    shouldSyncAndRender = true;
                    reports.push(`已按分组列拆建 **${tabCnt} 个标签页**并填入 **${rowCnt} 条数据**`);
                } else {
                    const tasks = api.getTasks();
                    let filled = 0, added = 0;
                    const stemOf = (p) => String(p || '').split(/[/\\]/).pop().replace(/\.[^.]+$/, '').toLowerCase();
                    for (let i = 0; i < records.length; i++) {
                        const rec = records[i];
                        let targetTask = null;
                        if (act.matchMode === 'match_by_name' && (rec.exportName || rec.audioPath || rec.bgPath)) {
                            const keyStem = stemOf(rec.exportName || rec.audioPath || rec.bgPath);
                            if (keyStem) {
                                targetTask = tasks.find(t => (
                                    stemOf(t.audioPath) === keyStem
                                    || stemOf(t.bgPath || t.videoPath) === keyStem
                                    || stemOf(t.exportName) === keyStem
                                ));
                            }
                        }
                        if (!targetTask) {
                            if (i < tasks.length) {
                                targetTask = tasks[i];
                            } else if (act.createMissingRows !== false) {
                                targetTask = api.createEmptyTask();
                                tasks.push(targetTask);
                                added++;
                            }
                        }
                        if (targetTask) {
                            _applyRecordFieldsToTask(targetTask, rec, api);
                            if (rec.scroll_body || rec.scroll_title) filledScroll = true;
                            if (rec.overlay_body || rec.overlay_title) filledCard = true;
                            touchedTasks.push(targetTask);
                            filled++;
                        }
                    }
                    shouldSyncAndRender = true;
                    reports.push(`已从「${act.sourceName || '文案/CSV'}」自动匹配填入 **${filled} 行**${added > 0 ? `（自动补建 ${added} 行）` : ''}`);
                }
                const csvAudioCnt = touchedTasks.filter(t => t && t.audioPath && !t.srtPath).length;
                const csvVideoCnt = touchedTasks.filter(t => t && !t.audioPath && (t.bgPath || t.videoPath) && !t.srtPath).length;
                if (csvAudioCnt > 0 || csvVideoCnt > 0) {
                    const tabCntForOffer = createdTabIds.length > 0 ? createdTabIds.length : 1;
                    alignOffer = {
                        tabCount: tabCntForOffer,
                        createdTabIds,
                        audioCount: csvAudioCnt,
                        videoCount: csvVideoCnt,
                        alignSource: csvAudioCnt > 0 ? 'audio' : 'video',
                        defaultMode: tabCntForOffer > 1 ? 'all_tabs' : 'current',
                        targetCol: filledScroll ? 'scroll_body' : (filledCard ? 'overlay_body' : 'txtContent'),
                    };
                }
            } else if (act.type === 'open_dev_builder') {
                const ok = api.openDevBatchBuilder ? api.openDevBatchBuilder({ initialAiPrompt: act.initialPrompt || '' }) : false;
                reports.push(ok ? `已打开「🛠️ 开发者填表建页」面板${act.initialPrompt ? '并生成智能搭配规划' : ''}` : `未能打开开发者填表建页`);
            } else if (act.type === 'set_intro') {
                const pool = api.getPresetCandidatePool
                    ? api.getPresetCandidatePool('intro', act.category || 'ALL')
                    : (api.getIntroOptions ? api.getIntroOptions().map(o => ({ key: o.id, label: o.label })) : []);
                const used = new Set();
                const pickFromPool = () => {
                    if (!pool.length) return null;
                    const avail = pool.filter(o => !used.has(o.key));
                    const src = avail.length ? avail : pool;
                    const picked = src[Math.floor(Math.random() * src.length)] || src[0];
                    if (picked) used.add(picked.key);
                    return picked;
                };
                if (act.scope === 'all_tabs') {
                    api.syncTasksToActiveTab();
                    const tabs = api.getTabs() || [];
                    const activeTabId = api.getActiveTab()?.id;
                    let totalRows = 0;
                    for (const tb of tabs) {
                        const tabTasks = tb.id === activeTabId ? (api.getTasks() || []) : (tb.tasks || []);
                        const tabChoice = act.mode === 'clear'
                            ? ''
                            : (act.mode === 'random' ? (pickFromPool()?.key || '') : (act.preset || pool[0]?.key || ''));
                        for (const t of tabTasks) {
                            if (!t) continue;
                            api.applyIntroPresetToTask(t, tabChoice);
                            totalRows++;
                        }
                        tb._introPresetId = tabChoice;
                    }
                    shouldSyncAndRender = true;
                    reports.push(`已为全部 **${tabs.length} 个标签页（共 ${totalRows} 行）**同步开场效果${act.category && act.category !== 'ALL' ? `（分类：${act.category}）` : ''}`);
                } else {
                    const indices = _resolveTargetIndices(act.scope);
                    const tasks = api.getTasks();
                    let lastLabel = '';
                    for (const idx of indices) {
                        const t = tasks[idx];
                        if (!t) continue;
                        if (act.mode === 'clear') {
                            api.applyIntroPresetToTask(t, '');
                            lastLabel = '清空开场';
                        } else if (act.mode === 'random' && pool.length) {
                            const pick = pickFromPool();
                            if (pick) api.applyIntroPresetToTask(t, pick.key);
                            lastLabel = act.category && act.category !== 'ALL' ? `随机开场·${act.category}` : '随机开场';
                        } else {
                            const r = api.applyIntroPresetToTask(t, act.preset || pool[0]?.key || '');
                            if (r?.label) lastLabel = r.label;
                        }
                    }
                    shouldSyncAndRender = true;
                    reports.push(`已为 **${indices.length} 行**同步开场效果（${lastLabel || '完成'}）`);
                }
            } else if (act.type === 'set_sticker') {
                const pool = api.getPresetCandidatePool
                    ? api.getPresetCandidatePool('sticker', act.category || 'ALL')
                    : (api.getStickerOptions ? api.getStickerOptions().map(o => ({ key: o.value, label: o.label })) : []);
                const used = new Set();
                const pickFromPool = () => {
                    if (!pool.length) return null;
                    const avail = pool.filter(o => !used.has(o.key));
                    const src = avail.length ? avail : pool;
                    const picked = src[Math.floor(Math.random() * src.length)] || src[0];
                    if (picked) used.add(picked.key);
                    return picked;
                };
                if (act.mode === 'random' && act.category === '__local_gif__' && pool.length === 0) {
                    reports.push(`⚠️ 你的「本地 GIF 收藏库」里还没有导入 GIF，请先在小图标面板拖入本地 GIF 动图！`);
                } else if (act.scope === 'all_tabs') {
                    api.syncTasksToActiveTab();
                    const tabs = api.getTabs() || [];
                    const activeTabId = api.getActiveTab()?.id;
                    let totalRows = 0;
                    for (const tb of tabs) {
                        const tabTasks = tb.id === activeTabId ? (api.getTasks() || []) : (tb.tasks || []);
                        const tabChoice = act.mode === 'clear'
                            ? ''
                            : (act.mode === 'random' ? (pickFromPool()?.key || '') : (act.preset || pool[0]?.key || ''));
                        for (const t of tabTasks) {
                            if (!t) continue;
                            api.applyStickerChoiceToTask(t, tabChoice);
                            totalRows++;
                        }
                        tb._stickerKind = tabChoice;
                    }
                    shouldSyncAndRender = true;
                    reports.push(`已为全部 **${tabs.length} 个标签页（共 ${totalRows} 行）**同步画面小图标${act.category && act.category !== 'ALL' ? `（分类：${act.category === '__local_gif__' ? '本地GIF库' : act.category}）` : ''}`);
                } else {
                    const indices = _resolveTargetIndices(act.scope);
                    const tasks = api.getTasks();
                    let lastLabel = '';
                    for (const idx of indices) {
                        const t = tasks[idx];
                        if (!t) continue;
                        if (act.mode === 'clear') {
                            api.applyStickerChoiceToTask(t, '');
                            lastLabel = '清空小图标';
                        } else if (act.mode === 'random' && pool.length) {
                            const pick = pickFromPool();
                            if (pick) api.applyStickerChoiceToTask(t, pick.key);
                            lastLabel = act.category && act.category !== 'ALL' ? `随机小图标·${act.category === '__local_gif__' ? '本地GIF库' : act.category}` : '随机小图标';
                        } else {
                            const r = api.applyStickerChoiceToTask(t, act.preset || pool[0]?.key || '');
                            if (r?.label) lastLabel = r.label;
                        }
                    }
                    shouldSyncAndRender = true;
                    reports.push(`已为 **${indices.length} 行**同步画面小图标（${lastLabel || '完成'}）`);
                }
            } else if (act.type === 'set_scroll_preset') {
                const pool = api.getPresetCandidatePool
                    ? api.getPresetCandidatePool('scroll', act.category || 'ALL')
                    : (api.getScrollPresetNames ? api.getScrollPresetNames().map(n => ({ key: n, label: n })) : []);
                const used = new Set();
                const pickFromPool = () => {
                    if (!pool.length) return null;
                    const avail = pool.filter(o => !used.has(o.key));
                    const src = avail.length ? avail : pool;
                    const picked = src[Math.floor(Math.random() * src.length)] || src[0];
                    if (picked) used.add(picked.key);
                    return picked;
                };
                if (act.scope === 'all_tabs') {
                    api.syncTasksToActiveTab();
                    const tabs = api.getTabs() || [];
                    const activeTabId = api.getActiveTab()?.id;
                    let totalRows = 0;
                    for (const tb of tabs) {
                        const tabTasks = tb.id === activeTabId ? (api.getTasks() || []) : (tb.tasks || []);
                        const chosen = act.mode === 'random'
                            ? (pickFromPool()?.key || '')
                            : (pool.find(o => o.label.toLowerCase().includes(String(act.preset || '').toLowerCase()))?.key || act.preset);
                        if (chosen) {
                            for (const t of tabTasks) {
                                if (!t) continue;
                                api.applyScrollStylePresetToTask(t, chosen, { createIfMissing: true });
                                totalRows++;
                            }
                            tb._scrollStylePreset = chosen;
                        }
                    }
                    shouldSyncAndRender = true;
                    reports.push(`已为全部 **${tabs.length} 个标签页（共 ${totalRows} 行）**分配滚动字幕效果（保留各自正文）`);
                } else {
                    const indices = _resolveTargetIndices(act.scope);
                    const tasks = api.getTasks();
                    let applied = 0;
                    for (const idx of indices) {
                        const t = tasks[idx];
                        if (!t) continue;
                        const chosen = act.mode === 'random'
                            ? (pickFromPool()?.key || '')
                            : (pool.find(o => o.label.toLowerCase().includes(String(act.preset || '').toLowerCase()) || o.key.toLowerCase().includes(String(act.preset || '').toLowerCase()))?.key || act.preset);
                        if (chosen) {
                            api.applyScrollStylePresetToTask(t, chosen, { createIfMissing: true });
                            applied++;
                        }
                    }
                    shouldSyncAndRender = true;
                    reports.push(`已为 **${applied} 行**应用滚动字幕效果（保留各自正文）`);
                }
            } else if (act.type === 'set_subtitle_preset') {
                const pool = api.getPresetCandidatePool
                    ? api.getPresetCandidatePool('subtitle', act.category || 'ALL')
                    : (api.getSubtitlePresetNames ? api.getSubtitlePresetNames().map(n => ({ key: n, label: n })) : []);
                const used = new Set();
                const pickFromPool = () => {
                    if (!pool.length) return null;
                    const avail = pool.filter(o => !used.has(o.key));
                    const src = avail.length ? avail : pool;
                    const picked = src[Math.floor(Math.random() * src.length)] || src[0];
                    if (picked) used.add(picked.key);
                    return picked;
                };
                if (act.scope === 'all_tabs') {
                    api.syncTasksToActiveTab();
                    const tabs = api.getTabs() || [];
                    const activeTabId = api.getActiveTab()?.id;
                    let totalRows = 0;
                    for (const tb of tabs) {
                        const tabTasks = tb.id === activeTabId ? (api.getTasks() || []) : (tb.tasks || []);
                        const chosen = act.mode === 'random'
                            ? (pickFromPool()?.key || '')
                            : (pool.find(o => o.key.toLowerCase().includes(String(act.preset || '').toLowerCase()))?.key || act.preset);
                        if (chosen) {
                            for (const t of tabTasks) {
                                if (!t) continue;
                                if (api.applySubtitlePresetToTask(t, chosen)) totalRows++;
                            }
                            tb._subtitlePreset = chosen;
                        }
                    }
                    shouldSyncAndRender = true;
                    reports.push(`已为全部 **${tabs.length} 个标签页（共 ${totalRows} 行）**分配 T 字幕预设`);
                } else {
                    const indices = _resolveTargetIndices(act.scope);
                    const tasks = api.getTasks();
                    let applied = 0;
                    for (const idx of indices) {
                        const t = tasks[idx];
                        if (!t) continue;
                        const chosen = act.mode === 'random'
                            ? (pickFromPool()?.key || '')
                            : (pool.find(o => o.key.toLowerCase().includes(String(act.preset || '').toLowerCase()))?.key || act.preset);
                        if (chosen && api.applySubtitlePresetToTask(t, chosen)) applied++;
                    }
                    shouldSyncAndRender = true;
                    reports.push(`已为 **${applied} 行**应用 T 字幕预设`);
                }
            } else if (act.type === 'set_overlay_preset') {
                const indices = _resolveTargetIndices(act.scope);
                const tasks = api.getTasks();
                const names = api.getOverlayPresetNames ? api.getOverlayPresetNames() : [];
                const resolved = window.resolveBuiltinPreset?.(act.preset);
                const targetName = resolved?.kind === 'overlay'
                    ? resolved.name
                    : (names.find(n => n.toLowerCase().includes(String(act.preset || '').toLowerCase())) || act.preset);
                let applied = 0;
                for (const idx of indices) {
                    const t = tasks[idx];
                    if (!t || !targetName) continue;
                    const r = api.applyOverlayPresetToTask(t, targetName, { loadMode: 'replace', textMode: 'keep' });
                    if (r?.ok !== false) applied++;
                }
                shouldSyncAndRender = true;
                reports.push(`已为 **${applied} 行**套用覆层/平铺模板「${targetName}」`);
            } else if (act.type === 'batch_set_params' && act.params) {
                const indices = _resolveTargetIndices(act.scope);
                const tasks = api.getTasks();
                const p = act.params;
                for (const idx of indices) {
                    const t = tasks[idx];
                    if (!t) continue;
                    if (p.customDuration !== undefined) t.customDuration = Number(p.customDuration) || 0;
                    if (p.bgmVolume !== undefined) t.bgmVolume = Number(p.bgmVolume);
                    if (p.bgVideoVolume !== undefined) t.bgVideoVolume = Number(p.bgVideoVolume);
                    if (p.voiceVolume !== undefined) t.voiceVolume = Number(p.voiceVolume);
                    if (p.bgScale !== undefined) t.bgScale = Number(p.bgScale);
                    if (p.bgDurScale !== undefined) t.bgDurScale = Number(p.bgDurScale);
                    if (p.audioDurScale !== undefined) t.audioDurScale = Number(p.audioDurScale);
                    if (p.ttsVoiceId !== undefined) t.ttsVoiceId = String(p.ttsVoiceId);
                }
                shouldSyncAndRender = true;
                reports.push(`已批量更新 **${indices.length} 行**参数`);
            } else if (act.type === 'clean_empty_rows') {
                const tasks = api.getTasks();
                const before = tasks.length;
                const kept = tasks.filter(t => t && (t.bgPath || t.videoPath || (Array.isArray(t.bgClipPool) && t.bgClipPool.length > 0)));
                window._reelsState.tasks = kept;
                shouldSyncAndRender = true;
                reports.push(`已清理 **${Math.max(0, before - kept.length)} 条**无背景素材的空行`);
            } else if (act.type === 'clean_empty_tabs') {
                const tabs = api.getTabs();
                let removed = 0;
                for (const tb of [...tabs]) {
                    if (api.getTabs().length <= 1) break;
                    if (!Array.isArray(tb.tasks) || tb.tasks.length === 0) {
                        api.removeTab(tb.id, { skipConfirm: true });
                        removed++;
                    }
                }
                shouldSyncAndRender = true;
                reports.push(`已清理 **${removed} 个**空标签页`);
            } else if (act.type === 'create_tab') {
                const tb = api.addTab(act.name || '', '', { live: true });
                shouldSyncAndRender = true;
                reports.push(`已新建标签页「${tb?.name || '新标签'}」`);
            } else if (act.type === 'trigger_align') {
                const ok = api.triggerAlign({
                    mode: act.mode,
                    lang: act.lang,
                    targetCol: act.targetCol,
                    alignSource: act.alignSource,
                    targetTabIds: act.targetTabIds,
                });
                reports.push(ok ? `已启动字幕听译对齐任务` : `未能找到对齐按钮，请手动点击顶部对齐`);
            }
        }

        if (shouldSyncAndRender) {
            api.syncSelectedPreview();
        }
        return { ok: true, report: reports.join('；'), alignOffer };
    }

    function _buildAlignFollowUpPrompt(offer) {
        if (!offer) return null;
        const totalMedia = (offer.audioCount || 0) + (offer.videoCount || 0);
        if (totalMedia <= 0) return null;
        const colLabelMap = {
            scroll_body: '滚动字幕正文',
            scroll_title: '滚动标题',
            txtContent: '人声-断行文案',
            ttsText: '人声-配音文案',
            overlay_body: '覆层内容',
            overlay_title: '覆层标题',
        };
        const colLabel = colLabelMap[offer.targetCol] || '滚动字幕正文';
        const modeLabel = offer.defaultMode === 'all_tabs' ? '全部标签自动听译对齐' : '当前标签一键听译对齐';
        const mediaLabel = offer.audioCount > 0 ? `**${offer.audioCount} 条待听译音频**` : `**${offer.videoCount} 条待听译视频**`;
        const tabHint = offer.tabCount > 1 ? `（共 **${offer.tabCount} 个标签页**）` : '';
        const text = `\n\n🎙️ 检测到新工程共有 ${mediaLabel}${tabHint}，需要现在立即开始 **自动听译 / 对齐字幕** 吗？\n直接回复 **「可以」** 即默认按「${modeLabel} · 选列：${colLabel}」开跑，也可以直接指定语种（如 *“可以，用菲律宾语听译”*）！`;
        const quickReplies = offer.tabCount > 1
            ? ['✅ 可以，全部标签自动听译', '🎙️ 仅当前标签听译', '⚡ 并发对齐', '暂不听译', '↩️ 撤销上一步']
            : ['✅ 可以，自动听译对齐', '⚡ 并发对齐', '暂不听译', '↩️ 撤销上一步'];
        return { text, quickReplies };
    }

    function undoLastCopilotAction() {
        const api = _api();
        if (!api || _state.undoStack.length === 0) return false;
        const snap = _state.undoStack.pop();
        const ok = api.restoreWorkspaceSnapshot(snap);
        if (ok) {
            delete _state.sessionState.pendingAlignOffer;
            _state.messages.push({ role: 'assistant', text: '↩️ 已撤销上一步 AI 表格操作，工程已完整还原！' });
            _renderDrawerContents();
            _syncUndoButton();
            if (typeof window.showToast === 'function') window.showToast('↩️ 已撤销上一步 AI 表格操作', 'info');
        }
        return ok;
    }

    async function _sendMessage(rawText) {
        const msg = String(rawText || '').trim();
        if (!msg || _state.busy) return;
        _state.drawerOpen = true;

        // Allow direct reply "可以 / 确认 / 执行" when a preview confirmation is waiting!
        if (_state.pendingConfirm && /^(?:✅\s*)?(?:确认执行|确认|可以|好的|执行|开始|行|ok|yes)$/i.test(msg)) {
            _state.messages.push({ role: 'user', text: msg });
            const pending = _state.pendingConfirm;
            _state.pendingConfirm = null;
            const execRes = executeCopilotActions(pending.actions);
            const followUp = _buildAlignFollowUpPrompt(execRes.alignOffer);
            if (followUp) {
                _state.sessionState.pendingAlignOffer = execRes.alignOffer;
            }
            _state.messages.push({
                role: 'assistant',
                text: `✅ 执行完毕！${execRes.report || ''}${followUp ? followUp.text : ''}`,
                quickReplies: followUp ? followUp.quickReplies : ['↩️ 撤销上一步', '随机分配开场效果和小图标', '一键对齐字幕'],
            });
            _renderDrawerContents();
            _syncUndoButton();
            return;
        }
        if (_state.pendingConfirm && /^(?:取消|算了|不要|cancel)$/i.test(msg)) {
            _state.messages.push({ role: 'user', text: msg });
            _state.pendingConfirm = null;
            _state.messages.push({ role: 'assistant', text: '好的，已取消本次待执行方案。' });
            _renderDrawerContents();
            return;
        }
        if (/^(?:↩️\s*)?撤销上一步/.test(msg)) {
            undoLastCopilotAction();
            return;
        }

        _state.messages.push({ role: 'user', text: msg });
        _state.busy = true;
        _renderDrawerContents();

        try {
            let res = null;
            if (typeof window.apiFetch === 'function') {
                const resp = await window.apiFetch('table-copilot/chat', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        message: msg,
                        tableSummary: _buildTableSummary(),
                        sessionState: _state.sessionState,
                        history: _state.messages.slice(-8).map(m => ({ role: m.role, text: m.text })),
                    }),
                });
                if (resp?.ok) res = await resp.json().catch(() => null);
            } else if (typeof window.electronAPI?.apiCall === 'function') {
                res = await window.electronAPI.apiCall('table-copilot/chat', {
                    message: msg,
                    tableSummary: _buildTableSummary(),
                    sessionState: _state.sessionState,
                    history: _state.messages.slice(-8).map(m => ({ role: m.role, text: m.text })),
                });
            }

            if (!res || !res.ok) {
                throw new Error(res?.error || 'AI 表格操盘手服务暂未响应');
            }
            if (res.state && typeof res.state === 'object') {
                _state.sessionState = res.state;
            }

            if (res.needsConfirm && Array.isArray(res.actions) && res.actions.length > 0) {
                _state.pendingConfirm = {
                    actions: res.actions,
                    previewSummary: res.previewSummary || '执行待确认的批量表格操作',
                };
                _state.messages.push({
                    role: 'assistant',
                    text: res.reply || '请确认执行方案：',
                    quickReplies: res.quickReplies || [],
                    confirmCard: _state.pendingConfirm,
                });
            } else if (Array.isArray(res.actions) && res.actions.length > 0) {
                const execRes = executeCopilotActions(res.actions);
                const followUp = _buildAlignFollowUpPrompt(execRes.alignOffer);
                if (followUp) {
                    _state.sessionState.pendingAlignOffer = execRes.alignOffer;
                }
                const combined = [
                    res.reply,
                    execRes.report ? `\n✨ **结果**：${execRes.report}` : '',
                    followUp ? followUp.text : '',
                ].filter(Boolean).join('');
                _state.messages.push({
                    role: 'assistant',
                    text: combined,
                    quickReplies: followUp ? followUp.quickReplies : (res.quickReplies || []),
                });
            } else {
                _state.messages.push({
                    role: 'assistant',
                    text: res.reply || '收到！',
                    quickReplies: res.quickReplies || [],
                });
            }
        } catch (err) {
            _state.messages.push({
                role: 'assistant',
                text: `❌ 执行出错：${err?.message || err}`,
            });
        } finally {
            _state.busy = false;
            _renderDrawerContents();
            _syncUndoButton();
        }
    }

    async function _handleDroppedOrPickedCsvOrFolder(e, inputEl) {
        const api = window.electronAPI;
        let paths = [];
        if (e?.dataTransfer) {
            if (typeof api?.consumeDroppedFilePaths === 'function') {
                try { paths = api.consumeDroppedFilePaths() || []; } catch (_) {}
            }
            if (!paths.length && e.dataTransfer.files?.length) {
                for (const f of Array.from(e.dataTransfer.files)) {
                    const p = api?.getFilePath?.(f) || window.bridge?.getPathForFile?.(f) || f.path || '';
                    if (p) paths.push(p);
                }
            }
            // Web fallback if user dropped a CSV/TXT file without native path
            if (!paths.length && e.dataTransfer.files?.length === 1 && /\.(csv|tsv|txt)$/i.test(e.dataTransfer.files[0].name || '')) {
                const txt = await e.dataTransfer.files[0].text();
                if (txt.trim()) {
                    _sendMessage(`导入文案：\n${txt}`);
                    return;
                }
            }
        }
        if (!paths.length) return;
        // Single CSV/TSV file -> inspect & preview immediately!
        if (paths.length === 1 && /\.(csv|tsv|txt)$/i.test(paths[0]) && !api?.isDirectory?.(paths[0])) {
            _sendMessage(`请识别并自动匹配填写这个文件：${paths[0]}`);
            return;
        }
        // Folders or mixed paths -> cleanly insert into input box so user can drop both audio & material folders then hit Enter!
        const cur = String(inputEl?.value || '').trim();
        const appended = [cur, ...paths].filter(Boolean).join('  ');
        if (inputEl) {
            inputEl.value = appended;
            _state.draftInput = appended;
            inputEl.focus();
        }
        if (typeof window.showToast === 'function') {
            window.showToast(`📂 已识别 ${paths.length} 个本地路径填入 AI 输入框，按回车立即分析！`, 'info', 3000);
        }
    }

    function _syncUndoButton() {
        const btn = _state.mountedContainer?.querySelector('#rbt-copilot-undo-btn');
        if (!btn) return;
        const n = _state.undoStack.length;
        btn.style.display = n > 0 ? 'inline-flex' : 'none';
        btn.textContent = `↩️ 撤销AI(${n})`;
    }

    function _ensureDrawerElement(container) {
        const panel = container?.querySelector('.rbt-panel');
        if (!panel) return null;
        let drawer = panel.querySelector('#rbt-copilot-drawer');
        if (!drawer) {
            drawer = document.createElement('div');
            drawer.id = 'rbt-copilot-drawer';
            drawer.style.cssText = 'position:absolute;left:14px;right:14px;bottom:48px;z-index:9600;display:none;flex-direction:column;max-height:46vh;background:rgba(10,16,32,0.96);border:1px solid rgba(56,189,248,0.55);border-radius:12px;box-shadow:0 -10px 40px rgba(0,0,0,0.65);backdrop-filter:blur(10px);color:#f1f5f9;overflow:hidden;';
            drawer.innerHTML = `
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 12px;background:rgba(15,23,42,0.95);border-bottom:1px solid rgba(56,189,248,0.25);">
                    <div style="display:flex;align-items:center;gap:7px;font-size:12px;font-weight:800;color:#7dd3fc;flex-wrap:wrap;">
                        <span>🤖 批量表格 AI 操盘手</span>
                        <span style="font-size:10px;font-weight:700;padding:1px 7px;border-radius:999px;background:rgba(245,158,11,0.2);border:1px solid rgba(251,191,36,0.45);color:#fde68a;">🚧 功能开发中 · 辅助批量调参</span>
                        <span style="font-size:10px;font-weight:600;padding:1px 7px;border-radius:999px;background:rgba(16,185,129,0.18);border:1px solid rgba(52,211,153,0.4);color:#86efac;">扫盘/混音/CSV/开场/小图标</span>
                    </div>
                    <div style="display:flex;align-items:center;gap:6px;">
                        <button type="button" id="rbt-copilot-clear-chat" style="padding:2px 8px;font-size:10.5px;border-radius:5px;border:1px solid rgba(148,163,184,0.3);background:rgba(255,255,255,0.06);color:#cbd5e1;cursor:pointer;">清空对话</button>
                        <button type="button" id="rbt-copilot-close-drawer" style="padding:2px 8px;font-size:11px;border-radius:5px;border:1px solid rgba(148,163,184,0.3);background:rgba(255,255,255,0.06);color:#cbd5e1;cursor:pointer;">▾ 收起</button>
                    </div>
                </div>
                <div id="rbt-copilot-messages" style="flex:1;overflow-y:auto;padding:10px 12px;display:flex;flex-direction:column;gap:8px;font-size:12px;line-height:1.55;"></div>
            `;
            panel.style.position = panel.style.position || 'relative';
            panel.appendChild(drawer);
            drawer.querySelector('#rbt-copilot-close-drawer')?.addEventListener('click', () => {
                _state.drawerOpen = false;
                drawer.style.display = 'none';
            });
            drawer.querySelector('#rbt-copilot-clear-chat')?.addEventListener('click', () => {
                _state.messages = [];
                _state.sessionState = {};
                _state.pendingConfirm = null;
                _renderDrawerContents();
            });
        }
        return drawer;
    }

    function _renderDrawerContents() {
        const container = _state.mountedContainer;
        if (!container) return;
        const drawer = _ensureDrawerElement(container);
        if (!drawer) return;
        drawer.style.display = _state.drawerOpen ? 'flex' : 'none';
        const listEl = drawer.querySelector('#rbt-copilot-messages');
        if (!listEl) return;

        if (_state.messages.length === 0) {
            listEl.innerHTML = `
                <div style="padding:8px 10px;border-radius:8px;background:rgba(30,41,59,0.75);border:1px solid rgba(56,189,248,0.22);color:#cbd5e1;">
                    <div style="font-weight:700;color:#bae6fd;margin-bottom:4px;">👋 你好！直接告诉我你想怎么操盘批量表格：</div>
                    <div>• <b>扫盘建套（自动检测音频与素材差额）</b>：<i>“音频在这：C:\\...\\1212 测试文案 素材13套在这：D:\\...\\新素材 帮我作套装滚动字幕工程”</i></div>
                    <div>• <b>CSV / 贴文案秒填表</b>：把 <code>.csv</code> / <code>.tsv</code> 拖进下方输入框，或直接贴多行文案/Google表格两列，自动按序映射填写</div>
                    <div>• <b>全表格细节操盘</b>：<i>“随机分配开场效果和小图标”</i> · <i>“全部套用 01 墨绿书卷平铺模板”</i> · <i>“配乐音量20% 背景静音 切菲律宾语全部标签对齐”</i></div>
                </div>
            `;
            return;
        }

        listEl.innerHTML = _state.messages.map((m, idx) => {
            const isUser = m.role === 'user';
            const isLast = idx === _state.messages.length - 1;
            const confirmHtml = (isLast && m.confirmCard && _state.pendingConfirm) ? `
                <div style="margin-top:8px;padding:7px 9px;border-radius:7px;background:rgba(16,185,129,0.14);border:1px solid rgba(52,211,153,0.48);display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                    <span style="font-size:11.5px;font-weight:700;color:#a7f3d0;">📋 待确认：${_esc(m.confirmCard.previewSummary || '')}</span>
                    <div style="display:flex;gap:6px;">
                        <button type="button" class="rbt-copilot-confirm-btn" style="padding:4px 12px;border-radius:6px;border:none;background:linear-gradient(135deg,#16a34a,#22c55e);color:#fff;font-size:11.5px;font-weight:700;cursor:pointer;">✅ 确认执行</button>
                        <button type="button" class="rbt-copilot-cancel-btn" style="padding:4px 10px;border-radius:6px;border:1px solid rgba(148,163,184,0.35);background:rgba(255,255,255,0.06);color:#cbd5e1;font-size:11px;cursor:pointer;">取消</button>
                    </div>
                </div>
            ` : '';
            const chipsHtml = (isLast && Array.isArray(m.quickReplies) && m.quickReplies.length > 0) ? `
                <div style="margin-top:7px;display:flex;flex-wrap:wrap;gap:5px;">
                    ${m.quickReplies.map(q => `<button type="button" class="rbt-copilot-chip" data-msg="${_esc(q)}" style="padding:3px 9px;border-radius:999px;font-size:11px;border:1px solid rgba(56,189,248,0.45);background:rgba(14,165,233,0.16);color:#bae6fd;cursor:pointer;">${_esc(q)}</button>`).join('')}
                </div>
            ` : '';
            return `
                <div style="align-self:${isUser ? 'flex-end' : 'flex-start'};max-width:${isUser ? '82%' : '94%'};padding:7px 11px;border-radius:9px;background:${isUser ? 'linear-gradient(135deg,rgba(37,99,235,0.45),rgba(14,165,233,0.38))' : 'rgba(30,41,59,0.88)'};border:1px solid ${isUser ? 'rgba(96,165,250,0.5)' : 'rgba(148,163,184,0.22)'};word-break:break-word;">
                    ${_renderRichText(m.text)}
                    ${confirmHtml}
                    ${chipsHtml}
                </div>
            `;
        }).join('') + (_state.busy ? `<div style="align-self:flex-start;padding:6px 10px;border-radius:8px;background:rgba(30,41,59,0.7);color:#7dd3fc;font-size:11.5px;">⏳ AI 操盘手正在扫描/分析表格方案...</div>` : '');

        listEl.querySelectorAll('.rbt-copilot-chip').forEach(btn => {
            btn.addEventListener('click', () => _sendMessage(btn.dataset.msg || ''));
        });
        listEl.querySelector('.rbt-copilot-confirm-btn')?.addEventListener('click', () => _sendMessage('确认执行'));
        listEl.querySelector('.rbt-copilot-cancel-btn')?.addEventListener('click', () => _sendMessage('取消'));
        listEl.scrollTop = listEl.scrollHeight;
    }

    function mountFooter(container) {
        if (!container) return;
        _state.mountedContainer = container;
        const slot = container.querySelector('#rbt-copilot-footer-slot');
        if (!slot) return;

        slot.innerHTML = `
            <div id="rbt-copilot-bar" style="display:flex;align-items:center;gap:6px;width:100%;background:rgba(15,23,42,0.82);border:1px solid rgba(56,189,248,0.45);border-radius:8px;padding:3px 6px;box-sizing:border-box;">
                <button type="button" id="rbt-copilot-toggle-btn" title="展开/收起批量表格 AI 辅助调参面板（功能开发中，已与右侧 AI 统一侧栏联动）" style="padding:3px 8px;border-radius:6px;border:1px solid rgba(56,189,248,0.5);background:linear-gradient(135deg,rgba(14,165,233,0.3),rgba(99,102,241,0.3));color:#e0f2fe;font-size:11.5px;font-weight:700;cursor:pointer;white-space:nowrap;">🤖 AI管家 🧪</button>
                <input type="text" id="rbt-copilot-input" value="${_esc(_state.draftInput)}" placeholder="🤖 输入指令、贴文案、或拖入 CSV / 音频与素材文件夹（例：随机加开场与小图标 / 音频在这 C:\\... 素材在这 D:\\...）" style="flex:1;min-width:140px;height:26px;background:rgba(2,6,23,0.55);border:1px solid rgba(148,163,184,0.25);border-radius:6px;color:#f8fafc;padding:0 9px;font-size:11.5px;outline:none;">
                <button type="button" id="rbt-copilot-csv-btn" title="选择本地 .csv / .tsv / .txt 文案表自动识别列并匹配填表" style="padding:3px 7px;border-radius:6px;border:1px solid rgba(74,222,128,0.42);background:rgba(16,185,129,0.16);color:#86efac;font-size:11px;font-weight:600;cursor:pointer;white-space:nowrap;">📊 CSV</button>
                <button type="button" id="rbt-copilot-send-btn" style="padding:3px 10px;border-radius:6px;border:none;background:linear-gradient(135deg,#0284c7,#2563eb);color:#fff;font-size:11.5px;font-weight:700;cursor:pointer;white-space:nowrap;">发送</button>
                <button type="button" id="rbt-copilot-undo-btn" title="一键撤销上一步 AI 表格操作" style="display:none;padding:3px 7px;border-radius:6px;border:1px solid rgba(251,191,36,0.45);background:rgba(245,158,11,0.18);color:#fde68a;font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap;">↩️ 撤销AI</button>
            </div>
        `;

        const bar = slot.querySelector('#rbt-copilot-bar');
        const inputEl = slot.querySelector('#rbt-copilot-input');
        const sendCurrent = () => {
            const val = String(inputEl?.value || '').trim();
            if (!val) {
                _state.drawerOpen = !_state.drawerOpen;
                _renderDrawerContents();
                return;
            }
            if (inputEl) inputEl.value = '';
            _state.draftInput = '';
            _sendMessage(val);
        };

        slot.querySelector('#rbt-copilot-toggle-btn')?.addEventListener('click', () => {
            _state.drawerOpen = !_state.drawerOpen;
            _renderDrawerContents();
        });
        slot.querySelector('#rbt-copilot-send-btn')?.addEventListener('click', sendCurrent);
        slot.querySelector('#rbt-copilot-undo-btn')?.addEventListener('click', () => undoLastCopilotAction());
        slot.querySelector('#rbt-copilot-csv-btn')?.addEventListener('click', async () => {
            if (typeof window.electronAPI?.selectFiles === 'function') {
                const picked = await window.electronAPI.selectFiles({
                    title: '选择 CSV / TSV / TXT 文案表格文件（AI 自动识别列并匹配填写）',
                    multiple: false,
                    filters: [{ name: 'CSV / 文案表格', extensions: ['csv', 'tsv', 'txt'] }],
                });
                if (Array.isArray(picked) && picked[0]) {
                    _sendMessage(`请识别并自动匹配填写这个文件：${picked[0]}`);
                }
                return;
            }
            const inp = document.createElement('input');
            inp.type = 'file';
            inp.accept = '.csv,.tsv,.txt';
            inp.onchange = async () => {
                const f = inp.files?.[0];
                if (!f) return;
                const txt = await f.text();
                if (txt.trim()) _sendMessage(`导入文案：\n${txt}`);
            };
            inp.click();
        });

        if (inputEl) {
            inputEl.addEventListener('input', () => { _state.draftInput = inputEl.value; });
            inputEl.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    sendCurrent();
                }
            });
            // Handle multi-line paste (e.g. copied from Google Sheets, Word prayer list, or two folder paths) cleanly!
            inputEl.addEventListener('paste', (e) => {
                const clip = e.clipboardData?.getData('text/plain') || '';
                if (clip.includes('\n') || clip.includes('\t')) {
                    e.preventDefault();
                    const trimmed = clip.trim();
                    if (!trimmed) return;
                    if (/[a-zA-Z]:[\\/]/.test(trimmed)) {
                        _sendMessage(trimmed);
                    } else {
                        _sendMessage(`导入文案：\n${trimmed}`);
                    }
                }
            });
        }

        if (bar) {
            bar.addEventListener('dragover', (e) => {
                e.preventDefault();
                bar.style.borderColor = '#4ade80';
                bar.style.boxShadow = '0 0 0 2px rgba(74,222,128,0.3)';
            });
            bar.addEventListener('dragleave', () => {
                bar.style.borderColor = 'rgba(56,189,248,0.45)';
                bar.style.boxShadow = 'none';
            });
            bar.addEventListener('drop', (e) => {
                e.preventDefault();
                e.stopPropagation();
                bar.style.borderColor = 'rgba(56,189,248,0.45)';
                bar.style.boxShadow = 'none';
                _handleDroppedOrPickedCsvOrFolder(e, inputEl);
            });
        }

        _syncUndoButton();
        if (_state.drawerOpen) _renderDrawerContents();
    }

    if (typeof window !== 'undefined') {
        window.ReelsTableCopilot = {
            mountFooter,
            sendMessage: _sendMessage,
            executeCopilotActions,
            undoLastCopilotAction,
            getState: () => _state,
        };
    }
})();
