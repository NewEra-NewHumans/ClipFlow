/**
 * Reels 在线无版权配乐与音效云库 + 自动 CC-BY 署名管理器
 *
 * 对接 Electron / Web Bridge API (`royalty-audio/*`):
 * - 支持 Incompetech (1443首 CC-BY 4.0)、Openverse (CC0 / CC-BY) 与精选基督教福音/圣诞/木吉他歌单
 * - 支持在线试听、按需下载并缓存在本机文件夹，支持一键应用到单任务/配乐池/批量行/开场自定义音效
 * - 自动记录署名元数据、支持一键复制 Facebook Reels 署名文案，并在导出目录生成 署名清单_credits.txt
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.ReelsRoyaltyAudio = factory();
    }
}(typeof globalThis !== 'undefined' ? globalThis : window, function () {
    'use strict';

    const AUTO_CREDITS_KEY = 'vk_bgm_auto_credits_txt';
    const CORNER_WATERMARK_KEY = 'vk_bgm_corner_watermark';

    function isAutoCreditsTxtEnabled() {
        try {
            const v = localStorage.getItem(AUTO_CREDITS_KEY);
            return v === null ? true : v === 'true';
        } catch {
            return true;
        }
    }

    function setAutoCreditsTxtEnabled(val) {
        try { localStorage.setItem(AUTO_CREDITS_KEY, val ? 'true' : 'false'); } catch {}
    }

    function isCornerAttributionWatermarkEnabled() {
        try {
            return localStorage.getItem(CORNER_WATERMARK_KEY) === 'true';
        } catch {
            return false;
        }
    }

    function setCornerAttributionWatermarkEnabled(val) {
        try { localStorage.setItem(CORNER_WATERMARK_KEY, val ? 'true' : 'false'); } catch {}
    }

    function normalizeAttributionRecord(meta) {
        if (!meta || typeof meta !== 'object') return null;
        const license = String(meta.license || 'cc0').toLowerCase().trim();
        const isCc0 = license === 'cc0' || license === 'pdm' || license === 'public-domain';
        const requiresAttribution = meta.requiresAttribution !== undefined
            ? Boolean(meta.requiresAttribution)
            : !isCc0;
        const title = String(meta.title || '').trim();
        const creator = String(meta.creator || 'Unknown Artist').trim();
        const version = String(meta.licenseVersion || (isCc0 ? '1.0' : '4.0')).trim();
        const source = String(meta.source || '').trim();
        const licenseUrl = meta.licenseUrl || (
            isCc0
                ? 'https://creativecommons.org/publicdomain/zero/1.0/'
                : `https://creativecommons.org/licenses/${license}/${version}/`
        );
        let attributionText = String(meta.attributionText || '').trim();
        if (requiresAttribution && !attributionText && title) {
            attributionText = source === 'incompetech'
                ? `"${title}" Kevin MacLeod (incompetech.com) — Licensed under Creative Commons: By Attribution ${version} License (${licenseUrl})`
                : `"${title}" by ${creator} — CC-${license.toUpperCase()} ${version} (${licenseUrl})`;
        }
        return {
            id: String(meta.id || '').trim(),
            kind: meta.kind === 'sfx' ? 'sfx' : 'bgm',
            title,
            creator,
            license,
            licenseVersion: version,
            licenseUrl,
            source,
            sourceUrl: String(meta.sourceUrl || meta.url || '').trim(),
            localPath: String(meta.localPath || '').trim(),
            requiresAttribution,
            attributionText: requiresAttribution ? attributionText : '',
        };
    }

    function extractTaskAudioAttributions(task) {
        if (!task || typeof task !== 'object') return [];
        const items = [];
        if (task.bgmAttribution) {
            const norm = normalizeAttributionRecord(task.bgmAttribution);
            if (norm && norm.requiresAttribution && norm.attributionText) {
                items.push({ role: 'BGM配乐', ...norm });
            }
        }
        if (Array.isArray(task.bgmPoolAttributions)) {
            for (const entry of task.bgmPoolAttributions) {
                const norm = normalizeAttributionRecord(entry);
                if (norm && norm.requiresAttribution && norm.attributionText) {
                    items.push({ role: 'BGM配乐池', ...norm });
                }
            }
        }
        if (Array.isArray(task.overlays)) {
            for (const ov of task.overlays) {
                if (ov && ov.type === 'intro_countdown' && ov.intro_audio_attribution) {
                    const norm = normalizeAttributionRecord(ov.intro_audio_attribution);
                    if (norm && norm.requiresAttribution && norm.attributionText) {
                        items.push({ role: '开场音效', ...norm });
                    }
                }
            }
        }
        const seen = new Set();
        return items.filter((item) => {
            const k = `${item.title.toLowerCase()}|${item.creator.toLowerCase()}|${item.attributionText}`;
            if (seen.has(k)) return false;
            seen.add(k);
            return true;
        });
    }

    function buildAttributionSummary(tasksInput) {
        const tasks = Array.isArray(tasksInput) ? tasksInput : (tasksInput ? [tasksInput] : []);
        const uniqueMap = new Map();
        const perTask = [];

        for (let i = 0; i < tasks.length; i++) {
            const task = tasks[i];
            if (!task) continue;
            const list = extractTaskAudioAttributions(task);
            if (list.length === 0) continue;
            perTask.push({
                label: task.exportName || task.fileName || task.id || `任务 #${i + 1}`,
                items: list,
            });
            for (const item of list) {
                const key = `${item.title.toLowerCase()}|${item.creator.toLowerCase()}|${item.attributionText}`;
                if (!uniqueMap.has(key)) uniqueMap.set(key, item);
            }
        }

        const uniqueItems = Array.from(uniqueMap.values());
        const plainLines = uniqueItems.map((it) => `Music / Audio: ${it.attributionText}`);
        const plainText = plainLines.join('\n');

        let creditsFileContent = '';
        if (uniqueItems.length > 0) {
            const nowStr = new Date().toISOString().slice(0, 19).replace('T', ' ');
            const lines = [
                '============================================================',
                'VideoKit 免版权音乐 CC-BY 署名清单 (可直接粘贴到 FB Reels 描述区)',
                `生成时间: ${nowStr}`,
                '============================================================',
                '',
                '【汇总去重署名文案 (推荐整段复制粘贴到视频简介末尾)】',
                ...plainLines,
                '',
                '【各视频对应音频明细】',
            ];
            for (const row of perTask) {
                lines.push(`• ${row.label}`);
                for (const item of row.items) {
                    lines.push(`   [${item.role}] ${item.attributionText}`);
                }
            }
            lines.push('');
            creditsFileContent = lines.join('\n');
        }

        return {
            requiresAttributionCount: uniqueItems.length,
            items: uniqueItems,
            perTask,
            plainText,
            creditsFileContent,
        };
    }

    function getCornerWatermarkTextForTask(task) {
        if (!task || !isCornerAttributionWatermarkEnabled()) return '';
        const items = extractTaskAudioAttributions(task);
        if (!items.length) return '';
        const first = items[0];
        const ver = first.licenseVersion ? ` ${first.licenseVersion}` : '';
        return `♪ ${first.title} — ${first.creator} (CC ${String(first.license || 'by').toUpperCase()}${ver})`;
    }

    async function _callRoyaltyApi(endpoint, payload = {}) {
        let resp;
        if (typeof window !== 'undefined' && window.electronAPI && typeof window.electronAPI.apiCall === 'function') {
            resp = await window.electronAPI.apiCall(endpoint, payload);
        } else if (typeof fetch === 'function') {
            const res = await fetch(`/api/${endpoint}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            resp = await res.json();
        } else {
            throw new Error('当前环境不支持后台接口调用');
        }
        if (resp && typeof resp === 'object' && Object.prototype.hasOwnProperty.call(resp, 'success')) {
            if (!resp.success) throw new Error(resp.error || '后台接口调用失败');
            return resp.data !== undefined ? resp.data : resp;
        }
        return resp;
    }

    async function hydrateTaskAttributionsFromCache(tasksInput) {
        const tasks = Array.isArray(tasksInput) ? tasksInput : (tasksInput ? [tasksInput] : []);
        try {
            const localRes = await _callRoyaltyApi('royalty-audio/local-list', {});
            const items = Array.isArray(localRes?.items) ? localRes.items : [];
            if (!items.length) return 0;
            const byPath = new Map();
            for (const it of items) {
                if (it?.localPath) byPath.set(String(it.localPath).replace(/\//g, '\\').toLowerCase(), it);
            }
            let updated = 0;
            for (const t of tasks) {
                if (!t) continue;
                if (t.bgmPath && !t.bgmAttribution) {
                    const hit = byPath.get(String(t.bgmPath).replace(/\//g, '\\').toLowerCase());
                    if (hit) {
                        t.bgmAttribution = normalizeAttributionRecord(hit);
                        updated++;
                    }
                }
            }
            return updated;
        } catch {
            return 0;
        }
    }

    function refreshSelectedTaskAttributionUI(task) {
        if (typeof document === 'undefined') return;
        const bar = document.getElementById('reels-bgm-attribution-bar');
        const badge = document.getElementById('reels-bgm-attribution-badge');
        const copyBtn = document.getElementById('reels-bgm-copy-credit-btn');
        if (!bar || !badge) return;

        const items = extractTaskAudioAttributions(task);
        if (items.length > 0) {
            bar.style.display = 'flex';
            badge.style.color = '#fcd34d';
            badge.style.background = 'rgba(245,158,11,0.16)';
            badge.style.borderColor = 'rgba(251,191,36,0.45)';
            badge.textContent = `🟠 CC-BY 需署名: ${items[0].title}${items.length > 1 ? ` (+${items.length - 1})` : ''}`;
            badge.title = items.map(x => x.attributionText).join('\n');
            if (copyBtn) copyBtn.style.display = 'inline-flex';
        } else if (task?.bgmAttribution && task.bgmAttribution.license === 'cc0') {
            bar.style.display = 'flex';
            badge.style.color = '#6ee7b7';
            badge.style.background = 'rgba(16,185,129,0.16)';
            badge.style.borderColor = 'rgba(16,185,129,0.45)';
            badge.textContent = `🟢 CC0 免署名: ${task.bgmAttribution.title}`;
            badge.title = 'CC0 公有领域音频，可无署名免费商用';
            if (copyBtn) copyBtn.style.display = 'none';
        } else if (task && window.ReelsAmbientAudio?.resolveEffectiveAmbientSpec) {
            const ambSpec = window.ReelsAmbientAudio.resolveEffectiveAmbientSpec(task);
            if (ambSpec && ambSpec.trackId !== 'none' && ambSpec.trackId !== 'custom') {
                bar.style.display = 'flex';
                badge.style.color = '#6ee7b7';
                badge.style.background = 'rgba(16,185,129,0.16)';
                badge.style.borderColor = 'rgba(16,185,129,0.45)';
                badge.textContent = `🟢 CC0 免署名: ${ambSpec.label}（内置环境音 · 无需署名）`;
                badge.title = '内置环境氛围音全部采用 CC0 免署名实地录音，无需在视频或简介中添加任何署名';
                if (copyBtn) copyBtn.style.display = 'none';
            } else {
                bar.style.display = 'none';
            }
        } else {
            bar.style.display = 'none';
        }

        const autoTxtCb = document.getElementById('reels-bgm-auto-credits-cb');
        if (autoTxtCb) autoTxtCb.checked = isAutoCreditsTxtEnabled();
        const wmCb = document.getElementById('reels-bgm-corner-wm-cb');
        if (wmCb) wmCb.checked = isCornerAttributionWatermarkEnabled();
    }

    async function copyCreditsForTasks(tasksInput) {
        const tasks = tasksInput || (window._reelsState?.tasks || []);
        const summary = buildAttributionSummary(tasks);
        if (!summary.plainText) {
            if (typeof window.showToast === 'function') {
                window.showToast('✅ 当前所选配乐均为 CC0 免署名或本地自备文件，无需填写署名', 'info');
            }
            return false;
        }
        try {
            if (navigator?.clipboard?.writeText) {
                await navigator.clipboard.writeText(summary.plainText);
            } else {
                const ta = document.createElement('textarea');
                ta.value = summary.plainText;
                document.body.appendChild(ta);
                ta.select();
                document.execCommand('copy');
                ta.remove();
            }
            if (typeof window.showToast === 'function') {
                window.showToast(`📋 已复制 ${summary.requiresAttributionCount} 条 CC-BY 署名文案，可直接粘贴到 Reels 简介`, 'success', 5000);
            }
            return true;
        } catch (err) {
            if (typeof window.showToast === 'function') {
                window.showToast(`复制失败: ${err?.message || err}`, 'warning');
            }
            return false;
        }
    }

    function _formatDurSec(sec) {
        const s = Math.max(0, Math.round(Number(sec) || 0));
        if (!s) return '--:--';
        const m = Math.floor(s / 60);
        const r = s % 60;
        return `${m}:${String(r).padStart(2, '0')}`;
    }

    function _mountRoyaltyAudioBrowser(hostEl, opts = {}) {
        if (!hostEl || typeof document === 'undefined') return null;

        const compact = Boolean(opts.compact);
        const mode = opts.mode || 'bgm'; // 'bgm' | 'batch_bgm' | 'intro'
        const state = {
            source: 'curated',
            category: 'all',
            licenseFilter: 'cc0',
            kind: mode === 'intro' ? 'sfx' : (mode === 'bgm' ? 'music' : 'all'),
            search: '',
            page: 1,
            loading: false,
            items: [],
            total: 0,
            playingId: '',
            loadingId: '',
            previewToken: 0,
        };

        hostEl.replaceChildren();
        const root = document.createElement('div');
        root.style.cssText = compact
            ? 'display:flex;flex-direction:column;gap:6px;background:rgba(15,23,42,0.55);border:1px solid rgba(56,189,248,0.28);border-radius:8px;overflow:hidden;color:#f1f5f9;'
            : 'display:flex;flex-direction:column;flex:1;min-height:0;overflow:hidden;color:#f1f5f9;';

        // Source & Filter toolbar
        const toolbar = document.createElement('div');
        toolbar.style.cssText = compact
            ? 'padding:8px;display:flex;flex-direction:column;gap:6px;border-bottom:1px solid rgba(255,255,255,0.08);background:rgba(15,20,34,0.85);'
            : 'padding:10px 18px;display:flex;flex-direction:column;gap:8px;border-bottom:1px solid rgba(255,255,255,0.08);background:#0f1422;';

        const sourceRow = document.createElement('div');
        sourceRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px;align-items:center;justify-content:space-between;';
        const sourceTabs = document.createElement('div');
        sourceTabs.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px;';
        const sourceDefs = compact
            ? [
                ['curated', '🌟 精选'],
                ['incompetech', '🎼 Incompetech(1443)'],
                ['openverse', '🌍 全网搜'],
                ['local', '💾 已缓存'],
            ]
            : [
                ['curated', '🌟 精选福音/圣诞/木吉他 (直连)'],
                ['incompetech', '🎼 Incompetech 大片库 (1443首 · CC-BY)'],
                ['openverse', '🌍 Openverse 全网搜 (CC0/BY)'],
                ['local', '💾 已缓存本地文件'],
            ];
        const sourceBtns = new Map();
        for (const [id, label] of sourceDefs) {
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = label;
            b.dataset.sourceId = id;
            b.style.cssText = compact
                ? 'padding:3px 7px;border-radius:5px;font-size:10.5px;cursor:pointer;border:1px solid rgba(255,255,255,0.14);background:rgba(255,255,255,0.04);color:#cbd5e1;'
                : 'padding:5px 10px;border-radius:6px;font-size:11.5px;cursor:pointer;border:1px solid rgba(255,255,255,0.14);background:rgba(255,255,255,0.04);color:#cbd5e1;';
            b.onclick = () => {
                const prevSource = state.source;
                state.source = id;
                state.page = 1;
                if (id === 'incompetech') {
                    state.licenseFilter = 'all';
                    licSelect.value = 'all';
                } else if (prevSource === 'incompetech') {
                    state.licenseFilter = 'cc0';
                    licSelect.value = 'cc0';
                }
                syncToolbarStyles();
                loadCatalog();
            };
            sourceBtns.set(id, b);
            sourceTabs.appendChild(b);
        }

        const utilWrap = document.createElement('div');
        utilWrap.style.cssText = 'display:flex;gap:4px;align-items:center;';
        if (compact) {
            const popBtn = document.createElement('button');
            popBtn.type = 'button';
            popBtn.textContent = '↗ 放大曲库';
            popBtn.title = '在大弹窗中浏览全部 1400+ 首无版权配乐与音效';
            popBtn.style.cssText = 'padding:3px 7px;border-radius:5px;font-size:10px;cursor:pointer;border:1px solid rgba(56,189,248,0.35);background:rgba(14,165,233,0.14);color:#7dd3fc;';
            popBtn.onclick = () => openRoyaltyAudioDialog({ mode });
            utilWrap.appendChild(popBtn);
        }
        const openCacheFolderBtn = document.createElement('button');
        openCacheFolderBtn.type = 'button';
        openCacheFolderBtn.textContent = compact ? '📂 缓存' : '📂 打开本地缓存目录';
        openCacheFolderBtn.style.cssText = compact
            ? 'padding:3px 7px;border-radius:5px;font-size:10px;cursor:pointer;border:1px solid rgba(148,163,184,0.3);background:rgba(255,255,255,0.05);color:#cbd5e1;'
            : 'padding:4px 9px;border-radius:6px;font-size:11px;cursor:pointer;border:1px solid rgba(148,163,184,0.3);background:rgba(255,255,255,0.05);color:#cbd5e1;';
        openCacheFolderBtn.onclick = () => _callRoyaltyApi('royalty-audio/open-folder', {}).catch(() => {});
        utilWrap.appendChild(openCacheFolderBtn);

        sourceRow.appendChild(sourceTabs);
        sourceRow.appendChild(utilWrap);

        const searchRow = document.createElement('div');
        searchRow.style.cssText = compact
            ? 'display:flex;flex-wrap:wrap;gap:4px;align-items:center;'
            : 'display:flex;flex-wrap:wrap;gap:6px;align-items:center;';
        const selectStyle = compact
            ? 'height:24px;border-radius:5px;border:1px solid rgba(255,255,255,0.16);background:#1b2234;color:#f1f5f9;font-size:10.5px;padding:0 5px;flex:1 1 110px;min-width:95px;'
            : 'height:28px;border-radius:6px;border:1px solid rgba(255,255,255,0.16);background:#1b2234;color:#f1f5f9;font-size:11.5px;padding:0 8px;';

        const catSelect = document.createElement('select');
        catSelect.style.cssText = selectStyle;
        for (const [cid, cname] of [
            ['all', '全部分类'],
            ['christian_devotional', '✝️ 敬拜钢琴弦乐 (Atonement风格)'],
            ['warm_acoustic', '🎸 温暖治愈木吉他 (Autumn风格)'],
            ['christmas_holiday', '🎄 圣诞节日欢快'],
            ['epic_cinema', '🎬 史诗大气氛围'],
            ['foley_sfx', '🔊 纯实录物理拟音 (SFX)'],
        ]) {
            const o = document.createElement('option');
            o.value = cid;
            o.textContent = cname;
            catSelect.appendChild(o);
        }
        catSelect.onchange = () => { state.category = catSelect.value; state.page = 1; loadCatalog(); };

        const licSelect = document.createElement('select');
        licSelect.style.cssText = selectStyle;
        for (const [lid, lname] of [
            ['cc0', '🟢 仅看 CC0 免署名 (推荐 · 无需署名)'],
            ['all', '授权: 全部 (CC0 + CC-BY)'],
            ['by', '🟠 仅看 CC-BY 需署名'],
        ]) {
            const o = document.createElement('option');
            o.value = lid;
            o.textContent = lname;
            licSelect.appendChild(o);
        }
        licSelect.value = state.licenseFilter;
        licSelect.onchange = () => { state.licenseFilter = licSelect.value; state.page = 1; loadCatalog(); };

        const kindSelect = document.createElement('select');
        kindSelect.style.cssText = selectStyle;
        for (const [kid, kname] of [
            ['all', '类型: 全部'],
            ['music', '🎵 背景配乐 (BGM)'],
            ['sfx', '🔊 音效/拟音 (SFX)'],
        ]) {
            const o = document.createElement('option');
            o.value = kid;
            o.textContent = kname;
            kindSelect.appendChild(o);
        }
        kindSelect.value = state.kind;
        kindSelect.onchange = () => { state.kind = kindSelect.value; state.page = 1; loadCatalog(); };

        const searchInput = document.createElement('input');
        searchInput.type = 'text';
        searchInput.placeholder = compact ? '搜索英文词: christmas / piano / worship...' : '输入英文关键词搜索，如 christmas / piano / worship / sleigh bells / guitar...';
        searchInput.style.cssText = compact
            ? 'flex:1 1 140px;min-width:110px;height:24px;border-radius:5px;border:1px solid rgba(255,255,255,0.18);background:#1b2234;color:#f8fafc;padding:0 7px;font-size:11px;'
            : 'flex:1;min-width:180px;height:28px;border-radius:6px;border:1px solid rgba(255,255,255,0.18);background:#1b2234;color:#f8fafc;padding:0 10px;font-size:12px;';
        searchInput.onkeydown = (e) => {
            if (e.key === 'Enter') {
                state.search = searchInput.value;
                state.page = 1;
                loadCatalog();
            }
        };

        const searchBtn = document.createElement('button');
        searchBtn.type = 'button';
        searchBtn.textContent = compact ? '🔍 搜索' : '🔍 搜索 / 刷新';
        searchBtn.style.cssText = compact
            ? 'height:24px;padding:0 9px;border-radius:5px;border:none;background:linear-gradient(135deg,#0284c7,#2563eb);color:#fff;font-size:10.5px;font-weight:700;cursor:pointer;'
            : 'height:28px;padding:0 12px;border-radius:6px;border:none;background:linear-gradient(135deg,#0284c7,#2563eb);color:#fff;font-size:11.5px;font-weight:700;cursor:pointer;';
        searchBtn.onclick = () => { state.search = searchInput.value; state.page = 1; loadCatalog(); };

        searchRow.appendChild(catSelect);
        searchRow.appendChild(licSelect);
        searchRow.appendChild(kindSelect);
        searchRow.appendChild(searchInput);
        searchRow.appendChild(searchBtn);

        toolbar.appendChild(sourceRow);
        toolbar.appendChild(searchRow);

        // Audition Audio Element
        const playerBar = document.createElement('div');
        playerBar.style.cssText = compact
            ? 'padding:5px 8px;background:#0b101d;border-bottom:1px solid rgba(255,255,255,0.06);display:flex;flex-direction:column;gap:4px;'
            : 'padding:8px 18px;background:#0b101d;border-bottom:1px solid rgba(255,255,255,0.06);display:flex;align-items:center;gap:10px;';
        const nowPlayingLabel = document.createElement('span');
        nowPlayingLabel.style.cssText = compact
            ? 'font-size:10.5px;color:#94a3b8;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;'
            : 'font-size:11.5px;color:#94a3b8;min-width:180px;max-width:300px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
        nowPlayingLabel.textContent = '🔊 点击列表「试听」即可在线播放';
        const audioEl = document.createElement('audio');
        audioEl.controls = true;
        audioEl.preload = 'auto';
        audioEl.style.cssText = compact ? 'width:100%;height:26px;' : 'flex:1;height:30px;';
        playerBar.appendChild(nowPlayingLabel);
        playerBar.appendChild(audioEl);

        // List body
        const listWrap = document.createElement('div');
        listWrap.style.cssText = compact
            ? 'max-height:420px;overflow-y:auto;padding:6px 8px;display:flex;flex-direction:column;gap:6px;'
            : 'flex:1;overflow-y:auto;padding:10px 18px;display:flex;flex-direction:column;gap:8px;';

        let _stallTimer = null;
        let _currentPreviewTrack = null;
        let _usedProxyFallback = false;

        function _clearStallTimer() {
            if (_stallTimer) {
                clearTimeout(_stallTimer);
                _stallTimer = null;
            }
        }

        function _toPlayableLocalUrl(localPath) {
            if (!localPath) return '';
            if (window.electronAPI?.toFileUrl) return window.electronAPI.toFileUrl(localPath);
            if (/^(file:|local-media:|blob:|data:|https?:)/i.test(localPath)) return localPath;
            return `local-media://local/${encodeURI(String(localPath).replace(/\\/g, '/').replace(/^\/+/, ''))}`;
        }

        function _syncPlayBtnUI() {
            listWrap.querySelectorAll('.rra-play-btn').forEach((btn) => {
                const tid = btn.dataset.trackId || '';
                const isLoad = Boolean(state.loadingId && tid === state.loadingId);
                const isPlay = Boolean(state.playingId && tid === state.playingId && !audioEl.paused);
                if (isLoad) {
                    btn.textContent = '⏳ 缓冲';
                    btn.style.borderColor = 'rgba(251,191,36,0.6)';
                    btn.style.background = 'rgba(245,158,11,0.22)';
                    btn.style.color = '#fde68a';
                } else if (isPlay) {
                    btn.textContent = '⏸ 暂停';
                    btn.style.borderColor = '#38bdf8';
                    btn.style.background = 'rgba(14,165,233,0.34)';
                    btn.style.color = '#ffffff';
                } else {
                    btn.textContent = '🔊 试听';
                    btn.style.borderColor = 'rgba(56,189,248,0.4)';
                    btn.style.background = 'rgba(14,165,233,0.16)';
                    btn.style.color = '#bae6fd';
                }
            });
        }

        async function _fallbackToAuditionProxy(track, token, reasonText) {
            if (!track || _usedProxyFallback || token !== state.previewToken) return false;
            const remoteUrl = track.url || track.sourceUrl;
            if (!remoteUrl || !/^https:/i.test(remoteUrl)) return false;
            _usedProxyFallback = true;
            _clearStallTimer();
            state.loadingId = track.id;
            state.playingId = '';
            nowPlayingLabel.textContent = `⏳ ${reasonText || '正在切换本地代理缓冲试听'}: ${track.title}...`;
            _syncPlayBtnUI();
            try {
                const res = await _callRoyaltyApi('royalty-audio/audition', track);
                if (token !== state.previewToken) return false;
                if (!res?.localPath) throw new Error('未返回本地试听文件路径');
                track._auditionPath = res.localPath;
                audioEl.src = _toPlayableLocalUrl(res.localPath);
                audioEl.load();
                await audioEl.play();
                if (token !== state.previewToken) return false;
                state.loadingId = '';
                state.playingId = track.id;
                nowPlayingLabel.textContent = `🎵 正在试听: ${track.title}`;
                _syncPlayBtnUI();
                return true;
            } catch (err) {
                if (token !== state.previewToken) return false;
                state.loadingId = '';
                state.playingId = '';
                const msg = err?.message || '音频流加载失败';
                nowPlayingLabel.textContent = `❌ 试听失败: ${track.title} (${msg})`;
                window.showToast?.(`❌ 试听失败 (${track.title}): ${msg}`, 'error', 4000);
                _syncPlayBtnUI();
                return false;
            }
        }

        async function toggleTrackAudition(track) {
            if (!track) return;
            const isSameActive = state.playingId === track.id || state.loadingId === track.id;
            if (isSameActive) {
                state.previewToken++;
                _clearStallTimer();
                try { audioEl.pause(); } catch {}
                state.playingId = '';
                state.loadingId = '';
                nowPlayingLabel.textContent = `⏸ 已暂停: ${track.title}`;
                _syncPlayBtnUI();
                return;
            }

            try { window._reelsState?._bgmAudioEl?.pause?.(); } catch {}
            try { if (window.ReelsPreviewV2?.isPlaying?.()) window.ReelsPreviewV2.pause?.(); } catch {}

            const token = ++state.previewToken;
            _clearStallTimer();
            _currentPreviewTrack = track;
            _usedProxyFallback = false;

            const cachedLocalPath = (track.downloaded && track.localPath) ? track.localPath : (track._auditionPath || '');
            const playable = cachedLocalPath
                ? _toPlayableLocalUrl(cachedLocalPath)
                : (track.url || track.sourceUrl || '');
            if (!playable) {
                nowPlayingLabel.textContent = `❌ 无可用音频地址: ${track.title}`;
                return;
            }

            const isRemoteHttps = !cachedLocalPath && /^https:/i.test(playable);
            state.loadingId = track.id;
            state.playingId = '';
            nowPlayingLabel.textContent = `⏳ 正在缓冲试听: ${track.title}...`;
            _syncPlayBtnUI();

            if (isRemoteHttps) {
                _stallTimer = setTimeout(() => {
                    if (token === state.previewToken && _currentPreviewTrack?.id === track.id && audioEl.readyState < 2 && !_usedProxyFallback) {
                        _fallbackToAuditionProxy(track, token, '直连缓冲较慢，正切换本地代理缓冲');
                    }
                }, 3200);
            }

            try {
                audioEl.src = playable;
                audioEl.load();
                await audioEl.play();
                if (token !== state.previewToken) return;
                _clearStallTimer();
                state.loadingId = '';
                state.playingId = track.id;
                nowPlayingLabel.textContent = `🎵 正在试听: ${track.title}`;
                _syncPlayBtnUI();
            } catch (err) {
                if (token !== state.previewToken) return;
                if (err?.name === 'AbortError') return;
                if (isRemoteHttps && !_usedProxyFallback) {
                    await _fallbackToAuditionProxy(track, token, '直连受限，正在通过本地代理缓冲试听');
                    return;
                }
                _clearStallTimer();
                state.loadingId = '';
                state.playingId = '';
                nowPlayingLabel.textContent = `❌ 试听失败: ${track.title} (${err?.message || '播放受阻'})`;
                _syncPlayBtnUI();
            }
        }

        audioEl.addEventListener('playing', () => {
            _clearStallTimer();
            if (_currentPreviewTrack && (state.loadingId === _currentPreviewTrack.id || state.playingId === _currentPreviewTrack.id)) {
                state.loadingId = '';
                state.playingId = _currentPreviewTrack.id;
                nowPlayingLabel.textContent = `🎵 正在试听: ${_currentPreviewTrack.title}`;
                _syncPlayBtnUI();
            }
        });
        audioEl.addEventListener('pause', () => {
            _clearStallTimer();
            if (!audioEl.ended && state.playingId && !state.loadingId) {
                state.playingId = '';
                _syncPlayBtnUI();
            }
        });
        audioEl.addEventListener('ended', () => {
            _clearStallTimer();
            state.playingId = '';
            state.loadingId = '';
            nowPlayingLabel.textContent = '🔊 点击列表「试听」即可在线播放';
            _syncPlayBtnUI();
        });
        audioEl.addEventListener('error', () => {
            _clearStallTimer();
            const track = _currentPreviewTrack;
            const token = state.previewToken;
            const curSrc = audioEl.getAttribute('src') || '';
            if (!track || !curSrc) return;
            if (!_usedProxyFallback && /^https:/i.test(curSrc)) {
                _fallbackToAuditionProxy(track, token, '直连异常，正通过本地代理缓存试听');
                return;
            }
            state.loadingId = '';
            state.playingId = '';
            nowPlayingLabel.textContent = `❌ 无法加载或解码: ${track.title}`;
            _syncPlayBtnUI();
        });

        // Footer with Attribution Automation controls & Copy Credits
        const footer = document.createElement('div');
        footer.style.cssText = compact
            ? 'padding:6px 8px;border-top:1px solid rgba(255,255,255,0.08);background:rgba(15,20,34,0.85);display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:space-between;'
            : 'padding:10px 18px;border-top:1px solid rgba(255,255,255,0.08);background:#0f1422;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;';

        if (!compact) {
            const complianceLeft = document.createElement('div');
            complianceLeft.style.cssText = 'display:flex;flex-wrap:wrap;gap:12px;align-items:center;font-size:11.5px;color:#cbd5e1;';

            const autoCreditsLabel = document.createElement('label');
            autoCreditsLabel.style.cssText = 'display:flex;align-items:center;gap:5px;cursor:pointer;';
            const autoCreditsCb = document.createElement('input');
            autoCreditsCb.type = 'checkbox';
            autoCreditsCb.checked = isAutoCreditsTxtEnabled();
            autoCreditsCb.onchange = () => {
                setAutoCreditsTxtEnabled(autoCreditsCb.checked);
                refreshSelectedTaskAttributionUI(window._reelsState?.tasks?.[window._reelsState?.selectedIdx]);
            };
            const autoCreditsSpan = document.createElement('span');
            autoCreditsSpan.textContent = '导出时自动生成「署名清单_credits.txt」';
            autoCreditsLabel.appendChild(autoCreditsCb);
            autoCreditsLabel.appendChild(autoCreditsSpan);

            const cornerWmLabel = document.createElement('label');
            cornerWmLabel.style.cssText = 'display:flex;align-items:center;gap:5px;cursor:pointer;';
            const cornerWmCb = document.createElement('input');
            cornerWmCb.type = 'checkbox';
            cornerWmCb.checked = isCornerAttributionWatermarkEnabled();
            cornerWmCb.onchange = () => {
                setCornerAttributionWatermarkEnabled(cornerWmCb.checked);
                refreshSelectedTaskAttributionUI(window._reelsState?.tasks?.[window._reelsState?.selectedIdx]);
                if (typeof window.reelsUpdatePreview === 'function') window.reelsUpdatePreview();
            };
            const cornerWmSpan = document.createElement('span');
            cornerWmSpan.textContent = '可选：画面角落极简署名小字水印';
            cornerWmLabel.appendChild(cornerWmCb);
            cornerWmLabel.appendChild(cornerWmSpan);

            complianceLeft.appendChild(autoCreditsLabel);
            complianceLeft.appendChild(cornerWmLabel);
            footer.appendChild(complianceLeft);
        }

        const footerRight = document.createElement('div');
        footerRight.style.cssText = 'display:flex;gap:5px;align-items:center;flex-wrap:wrap;width:' + (compact ? '100%;justify-content:space-between;' : 'auto;');
        const statusInfo = document.createElement('span');
        statusInfo.style.cssText = 'font-size:10.5px;color:#94a3b8;';
        const navGroup = document.createElement('div');
        navGroup.style.cssText = 'display:flex;gap:4px;align-items:center;';
        const prevPageBtn = document.createElement('button');
        prevPageBtn.type = 'button';
        prevPageBtn.textContent = compact ? '◀' : '◀ 上一页';
        prevPageBtn.style.cssText = 'padding:3px 7px;border-radius:5px;border:1px solid rgba(255,255,255,0.16);background:transparent;color:#cbd5e1;font-size:10.5px;cursor:pointer;';
        prevPageBtn.onclick = () => { if (state.page > 1) { state.page--; loadCatalog(); } };
        const nextPageBtn = document.createElement('button');
        nextPageBtn.type = 'button';
        nextPageBtn.textContent = compact ? '▶' : '下一页 ▶';
        nextPageBtn.style.cssText = 'padding:3px 7px;border-radius:5px;border:1px solid rgba(255,255,255,0.16);background:transparent;color:#cbd5e1;font-size:10.5px;cursor:pointer;';
        nextPageBtn.onclick = () => { state.page++; loadCatalog(); };

        const copyAllCreditsBtn = document.createElement('button');
        copyAllCreditsBtn.type = 'button';
        copyAllCreditsBtn.textContent = compact ? '📋 复制本批署名' : '📋 一键复制本批 CC-BY 署名文案';
        copyAllCreditsBtn.style.cssText = compact
            ? 'padding:3px 8px;border-radius:5px;border:1px solid rgba(251,191,36,0.45);background:rgba(245,158,11,0.16);color:#fcd34d;font-size:10.5px;font-weight:700;cursor:pointer;'
            : 'padding:5px 10px;border-radius:6px;border:1px solid rgba(251,191,36,0.45);background:rgba(245,158,11,0.16);color:#fcd34d;font-size:11.5px;font-weight:700;cursor:pointer;';
        copyAllCreditsBtn.onclick = () => copyCreditsForTasks(window._reelsState?.tasks || []);

        navGroup.appendChild(prevPageBtn);
        navGroup.appendChild(nextPageBtn);
        navGroup.appendChild(copyAllCreditsBtn);
        footerRight.appendChild(statusInfo);
        footerRight.appendChild(navGroup);
        footer.appendChild(footerRight);

        root.appendChild(toolbar);
        root.appendChild(playerBar);
        root.appendChild(listWrap);
        root.appendChild(footer);
        hostEl.appendChild(root);

        function syncToolbarStyles() {
            for (const [id, btn] of sourceBtns.entries()) {
                const act = id === state.source;
                btn.style.background = act ? 'linear-gradient(135deg,rgba(14,165,233,0.28),rgba(37,99,235,0.32))' : 'rgba(255,255,255,0.04)';
                btn.style.borderColor = act ? '#38bdf8' : 'rgba(255,255,255,0.14)';
                btn.style.color = act ? '#ffffff' : '#cbd5e1';
                btn.style.fontWeight = act ? '700' : '400';
            }
        }

        function applyDownloadedTrackToTarget(downloadedItem, localPath, applyScope) {
            const attrRecord = normalizeAttributionRecord({ ...downloadedItem, localPath });
            const rs = window._reelsState;
            const currentTask = rs?.tasks?.[rs?.selectedIdx];

            if (applyScope === 'intro') {
                const mgr = rs?.overlayProxy?.overlayMgr;
                const list = mgr?.overlays || currentTask?.overlays || [];
                const introOv = list.find(o => o && o.type === 'intro_countdown')
                    || (window.ReelsOverlay?.createIntroCountdownOverlay ? window.ReelsOverlay.createIntroCountdownOverlay({ intro_style: 'sfx_cinema_boom' }) : null);
                if (introOv) {
                    if (!list.includes(introOv)) list.push(introOv);
                    introOv.intro_audio_preset = 'custom';
                    introOv.intro_audio_custom_path = localPath;
                    introOv.intro_audio_attribution = attrRecord;
                    if (currentTask) currentTask.overlays = [...list];
                    if (rs?.overlayPanel?._syncIntroUI) rs.overlayPanel._syncIntroUI(introOv);
                    window.reelsUpdatePreview?.(true);
                    window.ReelsPreviewV2?.reload?.();
                    if (window.ReelsPreviewV2?.isPlaying?.()) window.ReelsPreviewV2?.syncAudio?.();
                    window.reelsSaveHistory?.();
                }
                window.showToast?.(`✅ 已载入开场音效: ${downloadedItem.title}`, 'success', 4500);
                refreshSelectedTaskAttributionUI(currentTask);
                return;
            }

            if (applyScope === 'pool' && currentTask) {
                currentTask.bgmMode = 'multi';
                if (!Array.isArray(currentTask.bgmClipPool)) currentTask.bgmClipPool = [];
                if (!Array.isArray(currentTask.bgmClipActivePool)) currentTask.bgmClipActivePool = [];
                if (!Array.isArray(currentTask.bgmPoolAttributions)) currentTask.bgmPoolAttributions = [];
                if (!currentTask.bgmClipPool.includes(localPath)) currentTask.bgmClipPool.push(localPath);
                if (!currentTask.bgmClipActivePool.includes(localPath)) currentTask.bgmClipActivePool.push(localPath);
                if (attrRecord) currentTask.bgmPoolAttributions.push(attrRecord);
                window.reelsSyncBackgroundTabUI?.(currentTask);
                window.reelsUpdatePreview?.();
                window.ReelsPreviewV2?.reload?.();
                if (window.ReelsPreviewV2?.isPlaying?.()) window.ReelsPreviewV2?.syncAudio?.();
                window.reelsSaveHistory?.();
                refreshSelectedTaskAttributionUI(currentTask);
                window.showToast?.(`➕ 已添加到多配乐池: ${downloadedItem.title}`, 'success');
                return;
            }

            if (applyScope === 'batch' && rs?.tasks?.length) {
                const checkedIdx = Array.from(document.querySelectorAll('.rbt-bgm-check:checked'))
                    .map(el => parseInt(el.dataset.idx, 10))
                    .filter(Number.isFinite);
                const targets = checkedIdx.length > 0
                    ? checkedIdx.map(i => rs.tasks[i]).filter(Boolean)
                    : rs.tasks.filter(Boolean);
                for (const t of targets) {
                    t.bgmMode = 'single';
                    t.bgmPath = localPath;
                    t.bgmAttribution = attrRecord;
                }
                if (currentTask) window.reelsSyncBackgroundTabUI?.(currentTask);
                if (typeof window._renderBatchTable === 'function') window._renderBatchTable();
                if (typeof window._renderTaskList === 'function') window._renderTaskList({ preserveScroll: true });
                window.reelsUpdatePreview?.();
                window.ReelsPreviewV2?.reload?.();
                if (window.ReelsPreviewV2?.isPlaying?.()) window.ReelsPreviewV2?.syncAudio?.();
                window.reelsSaveHistory?.();
                refreshSelectedTaskAttributionUI(currentTask);
                window.showToast?.(`✅ 已批量设置配乐给 ${targets.length} 个任务 (${attrRecord?.requiresAttribution ? 'CC-BY 已记录署名' : 'CC0 免署名'})`, 'success', 5000);
                return;
            }

            if (currentTask) {
                currentTask.bgmMode = 'single';
                currentTask.bgmPath = localPath;
                currentTask.bgmAttribution = attrRecord;
                const pathInput = document.getElementById('reels-bgm-path-ui');
                if (pathInput) pathInput.value = localPath;
                window.reelsSyncBackgroundTabUI?.(currentTask);
                window.reelsUpdatePreview?.();
                window.ReelsPreviewV2?.reload?.();
                if (window.ReelsPreviewV2?.isPlaying?.()) window.ReelsPreviewV2?.syncAudio?.();
                window.reelsSaveHistory?.();
                refreshSelectedTaskAttributionUI(currentTask);
                window.showToast?.(`✅ 已设置当前配乐: ${downloadedItem.title}`, 'success', 4500);
            }
        }

        async function handleAction(track, scope, btnEl) {
            const origText = btnEl.textContent;
            btnEl.disabled = true;
            btnEl.textContent = '⏳ 缓存中...';
            try {
                let localPath = track.localPath;
                let item = track;
                if (!track.downloaded || !localPath) {
                    const dlRes = await _callRoyaltyApi('royalty-audio/download', track);
                    if (!dlRes?.ok || !dlRes.localPath) throw new Error('下载失败');
                    localPath = dlRes.localPath;
                    item = dlRes.item || track;
                    track.downloaded = true;
                    track.localPath = localPath;
                }
                applyDownloadedTrackToTarget(item, localPath, scope);
                renderItems();
            } catch (err) {
                window.showToast?.(`下载失败: ${err?.message || err}`, 'warning', 5000);
            } finally {
                btnEl.disabled = false;
                btnEl.textContent = origText;
            }
        }

        function renderItems() {
            listWrap.replaceChildren();
            if (state.loading) {
                const msg = document.createElement('div');
                msg.style.cssText = 'padding:40px;text-align:center;color:#94a3b8;font-size:13px;';
                msg.textContent = '⏳ 正在联网获取欧美合规免版权曲库...';
                listWrap.appendChild(msg);
                return;
            }
            if (!state.items.length) {
                const empty = document.createElement('div');
                empty.style.cssText = 'padding:40px;text-align:center;color:#94a3b8;font-size:13px;';
                empty.textContent = '未找到匹配音频，试试换个关键词（如 piano / christmas / acoustic guitar）或切换授权筛选。';
                listWrap.appendChild(empty);
                return;
            }

            for (const track of state.items) {
                const card = document.createElement('div');
                card.style.cssText = compact
                    ? 'display:flex;flex-direction:column;gap:4px;padding:7px 8px;border-radius:7px;background:rgba(255,255,255,0.035);border:1px solid rgba(255,255,255,0.08);'
                    : 'display:flex;flex-direction:column;gap:5px;padding:10px 12px;border-radius:8px;background:rgba(255,255,255,0.035);border:1px solid rgba(255,255,255,0.08);';

                const topRow = document.createElement('div');
                topRow.style.cssText = compact
                    ? 'display:flex;flex-direction:column;gap:5px;'
                    : 'display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;';

                const infoLeft = document.createElement('div');
                infoLeft.style.cssText = 'display:flex;align-items:center;gap:5px;min-width:0;flex:1;flex-wrap:wrap;';

                const licPill = document.createElement('span');
                const isCc0 = !track.requiresAttribution;
                licPill.style.cssText = isCc0
                    ? 'font-size:9.5px;padding:1px 5px;border-radius:999px;font-weight:700;white-space:nowrap;background:rgba(16,185,129,0.2);color:#6ee7b7;border:1px solid rgba(16,185,129,0.45);'
                    : 'font-size:9.5px;padding:1px 5px;border-radius:999px;font-weight:700;white-space:nowrap;background:rgba(245,158,11,0.2);color:#fcd34d;border:1px solid rgba(251,191,36,0.45);';
                licPill.textContent = isCc0 ? '🟢 CC0 免署名' : `🟠 CC-BY ${track.licenseVersion || '4.0'}`;

                const titleEl = document.createElement('span');
                titleEl.style.cssText = compact ? 'font-size:11.5px;font-weight:700;color:#f8fafc;' : 'font-size:13px;font-weight:700;color:#f8fafc;';
                titleEl.textContent = track.title;

                const metaEl = document.createElement('span');
                metaEl.style.cssText = compact ? 'font-size:10px;color:#94a3b8;' : 'font-size:11px;color:#94a3b8;';
                metaEl.textContent = `${track.creator} · ${_formatDurSec(track.durationSec)}${track.feel ? ` · ${track.feel}` : ''}`;

                infoLeft.appendChild(licPill);
                infoLeft.appendChild(titleEl);
                infoLeft.appendChild(metaEl);

                const actionBtns = document.createElement('div');
                actionBtns.style.cssText = 'display:flex;gap:4px;flex-wrap:wrap;align-items:center;';
                const btnPad = compact ? '2px 6px' : '4px 9px';
                const btnFs = compact ? '10px' : '11px';

                const playBtn = document.createElement('button');
                playBtn.type = 'button';
                playBtn.className = 'rra-play-btn';
                playBtn.dataset.trackId = track.id;
                playBtn.textContent = state.loadingId === track.id
                    ? '⏳ 缓冲'
                    : (state.playingId === track.id && !audioEl.paused ? '⏸ 暂停' : '🔊 试听');
                playBtn.style.cssText = `padding:${btnPad};border-radius:5px;border:1px solid rgba(56,189,248,0.4);background:rgba(14,165,233,0.16);color:#bae6fd;font-size:${btnFs};cursor:pointer;`;
                playBtn.onclick = () => toggleTrackAudition(track);
                actionBtns.appendChild(playBtn);

                if (mode === 'intro') {
                    const useIntroBtn = document.createElement('button');
                    useIntroBtn.type = 'button';
                    useIntroBtn.textContent = track.downloaded ? '✅ 设为开场音效' : '⬇️ 缓存并设为开场音效';
                    useIntroBtn.style.cssText = `padding:${btnPad};border-radius:5px;border:none;background:linear-gradient(135deg,#059669,#10b981);color:#fff;font-size:${btnFs};font-weight:700;cursor:pointer;`;
                    useIntroBtn.onclick = () => handleAction(track, 'intro', useIntroBtn);
                    actionBtns.appendChild(useIntroBtn);
                } else {
                    const useCurBtn = document.createElement('button');
                    useCurBtn.type = 'button';
                    useCurBtn.textContent = track.downloaded ? '✅ 设为当前' : '⬇️ 缓存并应用';
                    useCurBtn.style.cssText = `padding:${btnPad};border-radius:5px;border:none;background:linear-gradient(135deg,#0284c7,#2563eb);color:#fff;font-size:${btnFs};font-weight:700;cursor:pointer;`;
                    useCurBtn.onclick = () => handleAction(track, 'single', useCurBtn);
                    actionBtns.appendChild(useCurBtn);

                    const addPoolBtn = document.createElement('button');
                    addPoolBtn.type = 'button';
                    addPoolBtn.textContent = '+ 配乐池';
                    addPoolBtn.style.cssText = `padding:${btnPad};border-radius:5px;border:1px solid rgba(16,185,129,0.45);background:rgba(16,185,129,0.16);color:#6ee7b7;font-size:${btnFs};cursor:pointer;`;
                    addPoolBtn.onclick = () => handleAction(track, 'pool', addPoolBtn);
                    actionBtns.appendChild(addPoolBtn);

                    const batchBtn = document.createElement('button');
                    batchBtn.type = 'button';
                    batchBtn.textContent = '📋 批量';
                    batchBtn.style.cssText = `padding:${btnPad};border-radius:5px;border:1px solid rgba(168,85,247,0.45);background:rgba(168,85,247,0.18);color:#e9d5ff;font-size:${btnFs};cursor:pointer;`;
                    batchBtn.onclick = () => handleAction(track, 'batch', batchBtn);
                    actionBtns.appendChild(batchBtn);
                }

                if (state.source === 'local') {
                    const delBtn = document.createElement('button');
                    delBtn.type = 'button';
                    delBtn.textContent = '🗑';
                    delBtn.title = '删除本地缓存';
                    delBtn.style.cssText = 'padding:4px 7px;border-radius:5px;border:1px solid rgba(248,113,113,0.4);background:rgba(239,68,68,0.16);color:#fca5a5;font-size:11px;cursor:pointer;';
                    delBtn.onclick = async () => {
                        await _callRoyaltyApi('royalty-audio/delete-cached', { id: track.id, localPath: track.localPath });
                        loadCatalog();
                    };
                    actionBtns.appendChild(delBtn);
                }

                topRow.appendChild(infoLeft);
                topRow.appendChild(actionBtns);
                card.appendChild(topRow);

                if (track.requiresAttribution && track.attributionText) {
                    const attrLine = document.createElement('div');
                    attrLine.style.cssText = 'font-size:10.5px;color:#fcd34d;background:rgba(245,158,11,0.08);padding:3px 7px;border-radius:4px;';
                    attrLine.textContent = `署名要求: ${track.attributionText}`;
                    card.appendChild(attrLine);
                }
                listWrap.appendChild(card);
            }
        }

        async function loadCatalog() {
            state.loading = true;
            renderItems();
            try {
                let res;
                if (state.source === 'local') {
                    const localRes = await _callRoyaltyApi('royalty-audio/local-list', {});
                    const q = String(state.search || '').trim().toLowerCase();
                    let list = (localRes?.items || []).map(x => ({ ...x, downloaded: true }));
                    if (state.licenseFilter === 'cc0') list = list.filter(x => x.license === 'cc0');
                    if (state.licenseFilter === 'by') list = list.filter(x => x.license !== 'cc0');
                    if (q) list = list.filter(x => `${x.title} ${x.creator}`.toLowerCase().includes(q));
                    res = { items: list, total: list.length };
                } else {
                    res = await _callRoyaltyApi('royalty-audio/catalog', {
                        source: state.source,
                        category: state.category,
                        licenseFilter: state.licenseFilter,
                        kind: state.kind,
                        search: state.search,
                        page: state.page,
                    });
                }
                state.items = Array.isArray(res?.items) ? res.items : [];
                state.total = Number(res?.total ?? state.items.length) || state.items.length;
                statusInfo.textContent = res?.warning
                    ? `共 ${state.total} 首 · ${res.warning}`
                    : `共 ${state.total} 首 · 第 ${state.page} 页`;
                prevPageBtn.disabled = state.page <= 1;
            } catch (err) {
                state.items = [];
                statusInfo.textContent = `加载失败: ${err?.message || err}`;
            } finally {
                state.loading = false;
                renderItems();
            }
        }

        syncToolbarStyles();
        loadCatalog();
        return {
            reload: loadCatalog,
            stopAudio: () => {
                state.previewToken++;
                _clearStallTimer();
                state.loadingId = '';
                state.playingId = '';
                try {
                    audioEl.pause();
                    audioEl.removeAttribute('src');
                    audioEl.load();
                } catch {}
                _syncPlayBtnUI();
            },
        };
    }

    function mountInlineRoyaltyAudioBrowser(hostEl, opts = {}) {
        if (!hostEl || typeof document === 'undefined') return null;
        if (hostEl.dataset.royaltyMounted === '1') return null;
        hostEl.dataset.royaltyMounted = '1';
        return _mountRoyaltyAudioBrowser(hostEl, { ...opts, compact: true });
    }

    function openRoyaltyAudioDialog(opts = {}) {
        if (typeof document === 'undefined') return;
        const existing = document.getElementById('vk-royalty-audio-modal');
        if (existing) {
            existing.querySelectorAll('audio').forEach((a) => {
                try { a.pause(); a.removeAttribute('src'); a.load(); } catch {}
            });
            existing.remove();
        }

        const mode = opts.mode || 'bgm';
        const overlay = document.createElement('div');
        overlay.id = 'vk-royalty-audio-modal';
        overlay.style.cssText = 'position:fixed;inset:0;z-index:100500;background:rgba(6,10,20,0.82);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;font-family:system-ui,-apple-system,sans-serif;';

        const modal = document.createElement('div');
        modal.style.cssText = 'width:min(960px,94vw);height:min(740px,90vh);background:#121726;border:1px solid rgba(56,189,248,0.35);border-radius:14px;box-shadow:0 24px 70px rgba(0,0,0,0.75);display:flex;flex-direction:column;overflow:hidden;color:#f1f5f9;';

        const header = document.createElement('div');
        header.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:14px 18px;border-bottom:1px solid rgba(255,255,255,0.08);background:rgba(15,23,42,0.85);';
        const titleWrap = document.createElement('div');
        const hTitle = document.createElement('div');
        hTitle.style.cssText = 'font-size:15px;font-weight:700;color:#7dd3fc;';
        hTitle.textContent = mode === 'intro'
            ? '☁️ 无版权在线音库 · 扩展开场音效 & 配乐'
            : '☁️ 无版权在线配乐云库 (Incompetech + Openverse CC0/BY)';
        const hSub = document.createElement('div');
        hSub.style.cssText = 'font-size:11px;color:#94a3b8;margin-top:2px;';
        hSub.textContent = '支持在线试听与按需缓存到本地（不占安装包体积） · 自动标记 CC0 免署名 / CC-BY 需署名并生成导出 credits 清单';
        titleWrap.appendChild(hTitle);
        titleWrap.appendChild(hSub);
        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.textContent = '✕ 关闭';
        closeBtn.style.cssText = 'padding:5px 11px;border-radius:6px;border:1px solid rgba(255,255,255,0.16);background:rgba(255,255,255,0.06);color:#e2e8f0;cursor:pointer;font-size:12px;';
        header.appendChild(titleWrap);
        header.appendChild(closeBtn);

        const bodyWrap = document.createElement('div');
        bodyWrap.style.cssText = 'flex:1;min-height:0;display:flex;flex-direction:column;';
        modal.appendChild(header);
        modal.appendChild(bodyWrap);
        overlay.appendChild(modal);
        document.body.appendChild(overlay);

        const ctrl = _mountRoyaltyAudioBrowser(bodyWrap, { ...opts, compact: false });
        const cleanupModal = () => {
            ctrl?.stopAudio?.();
            overlay.remove();
        };
        closeBtn.onclick = cleanupModal;
        overlay.onclick = (e) => { if (e.target === overlay) cleanupModal(); };
    }

    if (typeof window !== 'undefined') {
        window.openRoyaltyAudioDialog = openRoyaltyAudioDialog;
    }

    return {
        normalizeAttributionRecord,
        extractTaskAudioAttributions,
        buildAttributionSummary,
        getCornerWatermarkTextForTask,
        hydrateTaskAttributionsFromCache,
        refreshSelectedTaskAttributionUI,
        copyCreditsForTasks,
        mountInlineRoyaltyAudioBrowser,
        openRoyaltyAudioDialog,
        isAutoCreditsTxtEnabled,
        setAutoCreditsTxtEnabled,
        isCornerAttributionWatermarkEnabled,
        setCornerAttributionWatermarkEnabled,
    };
}));
