/**
 * reels-nle-editor.js — Reels 简易 NLE 视频编辑模式 + 素材预览池 + 文件夹拖入 + 时间线视频剪辑
 *
 * 功能定位（与批量表「拖文件夹建任务」完全隔离，互不干扰）：
 * 1. 右键任务/表格行/预览画面 -> 「✂️ 进入视频编辑模式」
 * 2. 独立停靠的「🎞️ NLE 素材预览池」面板（#reels-nle-media-pool-panel）：
 *    - 支持直接拖入整个文件夹（仅扫描素材入池，绝不误触发批量队列建任务）
 *    - 支持搜索、分类过滤（全部/视频/图片/音频）、文件夹标签切换
 *    - 卡片支持鼠标左右滑动实时擦洗（Hover Scrubbing）预览帧 + 双击打开源监视器设入/出点 (I/O)
 *    - 支持拖拽卡片或外部文件直接落到时间线任意位置（或一键插入播放头/追加主背景拼接）
 * 3. 时间线视频片段简易剪辑（与 ReelsRenderPlan / PreviewV2 / 导出链路完全互通）：
 *    - 切分 Split (S / 切刀)、删除 (Del)、波纹删除 Ripple Delete (Shift+Del)
 *    - 倍速 (0.5x ~ 2x)、静音/混音切换、复制片段、发送到插片轨精剪
 */
(function (global) {
    'use strict';

    const VIDEO_EXTS = new Set(['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v', 'flv', 'wmv', 'ts']);
    const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp']);
    const AUDIO_EXTS = new Set(['mp3', 'wav', 'aac', 'm4a', 'ogg', 'flac', 'opus']);
    const DROP_PAYLOAD_MIME = 'application/x-reels-nle-asset';
    const IGNORED_SCAN_DIRS = new Set([
        'node_modules', '.git', '.svn', '审核批次', '_auto_edit', 'backup_clips', '已排除素材', '已排除',
    ]);

    function _escapeHtml(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function _baseName(filePath) {
        const clean = String(filePath || '').replace(/[\\/]+$/, '');
        const parts = clean.split(/[\\/]/).filter(Boolean);
        return parts.length ? parts[parts.length - 1] : clean;
    }

    function _dirName(filePath) {
        const clean = String(filePath || '').replace(/[\\/]+$/, '');
        const idx = Math.max(clean.lastIndexOf('/'), clean.lastIndexOf('\\'));
        return idx > 0 ? clean.slice(0, idx) : clean;
    }

    function _toFileUrl(filePath) {
        if (!filePath) return '';
        const str = String(filePath);
        if (/^(file|https?|blob|data):/i.test(str)) return str;
        const normalized = str.replace(/\\/g, '/');
        if (/^[a-zA-Z]:\//.test(normalized)) {
            return 'file:///' + encodeURI(normalized);
        }
        return 'file://' + encodeURI(normalized);
    }

    function _formatDuration(sec) {
        const val = Math.max(0, Number(sec) || 0);
        if (!Number.isFinite(val) || val <= 0) return '--:--';
        const mins = Math.floor(val / 60);
        const secs = val % 60;
        return `${String(mins).padStart(2, '0')}:${secs.toFixed(1).padStart(4, '0')}`;
    }

    function classifyMediaPath(filePath) {
        const name = _baseName(filePath);
        const dotIdx = name.lastIndexOf('.');
        if (dotIdx < 0) return null;
        const ext = name.slice(dotIdx + 1).toLowerCase();
        if (VIDEO_EXTS.has(ext)) return 'video';
        if (IMAGE_EXTS.has(ext)) return 'image';
        if (AUDIO_EXTS.has(ext)) return 'audio';
        return null;
    }

    function parseMediaDropPayload(rawOrTransfer) {
        if (!rawOrTransfer) return null;
        let raw = '';
        if (typeof rawOrTransfer === 'string') {
            raw = rawOrTransfer;
        } else if (typeof rawOrTransfer.getData === 'function') {
            raw = rawOrTransfer.getData(DROP_PAYLOAD_MIME) || '';
        }
        if (!raw) return null;
        try {
            const data = JSON.parse(raw);
            if (!data || !data.sourcePath) return null;
            return {
                sourcePath: String(data.sourcePath),
                mediaType: data.mediaType || classifyMediaPath(data.sourcePath) || 'video',
                duration: Number(data.duration) > 0 ? Number(data.duration) : 0,
                inPoint: Math.max(0, Number(data.inPoint) || 0),
                outPoint: Number(data.outPoint) > 0 ? Number(data.outPoint) : 0,
                label: String(data.label || _baseName(data.sourcePath)),
            };
        } catch (_) {
            return null;
        }
    }

    function _resolveRenderPlan(deps) {
        if (deps && deps.renderPlan) return deps.renderPlan;
        if (typeof global !== 'undefined' && global.ReelsRenderPlan) return global.ReelsRenderPlan;
        return null;
    }

    function _newInsertId(prefix = 'ins_nle') {
        return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    }

    /**
     * 把素材插入当前任务的插片轨或主背景序列。
     */
    function insertMediaToTask(task, payload, options = {}, deps = {}) {
        if (!task || !payload || !payload.sourcePath) return null;
        const renderPlan = _resolveRenderPlan(deps);
        const mediaType = payload.mediaType || classifyMediaPath(payload.sourcePath) || 'video';
        const targetMode = options.targetMode === 'bg_seq' ? 'bg_seq' : 'insert';
        const timelineStart = Math.max(0, Number(options.timeSec ?? options.timelineStart) || 0);
        const inPoint = Math.max(0, Number(payload.inPoint) || 0);
        const rawSourceDur = Number(payload.duration) > 0 ? Number(payload.duration) : 0;
        const outPoint = Number(payload.outPoint) > inPoint + 0.05
            ? Number(payload.outPoint)
            : (rawSourceDur > inPoint ? rawSourceDur : 0);

        if (targetMode === 'bg_seq' && mediaType !== 'audio') {
            task.bgClipPool = Array.isArray(task.bgClipPool) ? [...task.bgClipPool] : [];
            if (task.bgClipPool.length === 0) {
                const currentBg = task.bgPath || task.videoPath || '';
                if (currentBg && currentBg !== payload.sourcePath) {
                    task.bgClipPool.push(currentBg);
                }
            }
            task.bgClipPool.push(payload.sourcePath);
            task.bgMode = 'multi';
            task.bgClipOrder = 'sequence';
            if (!task.bgPath && !task.videoPath) {
                task.bgPath = payload.sourcePath;
                task.videoPath = payload.sourcePath;
            }
            if (inPoint > 0 || outPoint > 0) {
                task.bgClipSettings = task.bgClipSettings && typeof task.bgClipSettings === 'object'
                    ? { ...task.bgClipSettings }
                    : {};
                task.bgClipSettings[payload.sourcePath] = {
                    ...(task.bgClipSettings[payload.sourcePath] || {}),
                    trimStart: inPoint,
                    ...(outPoint > inPoint ? { trimEnd: outPoint } : {}),
                };
            }
            if (task.timeline?._extra) delete task.timeline._extra.backgroundSegmentKey;
            return { mode: 'bg_seq', sourcePath: payload.sourcePath, poolLength: task.bgClipPool.length };
        }

        if (mediaType === 'audio') {
            return null;
        }

        if (!renderPlan || typeof renderPlan.addInsertClip !== 'function') {
            return null;
        }
        const defaultDur = mediaType === 'image' ? 3 : 4;
        const clipDur = outPoint > inPoint + 0.05
            ? (outPoint - inPoint)
            : (rawSourceDur > 0.05 ? rawSourceDur : defaultDur);
        const sourceType = mediaType === 'image'
            ? (String(payload.sourcePath).toLowerCase().endsWith('.gif') ? 'gif' : 'image')
            : 'video';
        const added = renderPlan.addInsertClip(task, {
            id: _newInsertId(),
            sourcePath: payload.sourcePath,
            sourceType,
            sourceDuration: rawSourceDur || clipDur,
            sourceTrimStart: inPoint,
            sourceTrimEnd: outPoint > inPoint + 0.05 ? outPoint : undefined,
            timelineStart,
            duration: clipDur,
            audioMode: options.audioMode || 'keep-main',
            fullScreen: options.fullScreen !== undefined ? options.fullScreen : true,
        });
        return { mode: 'insert', clip: added };
    }

    /**
     * 切分时间线中的视频片段：
     * - `insert_video`: 精确一分为二，左右两段保留连续 sourceTrimStart/End 并同步 ReelsRenderPlan
     * - `background`: 在 Timeline 对象中把背景轨/联动原声轨按 cut point 一分为二并标记 manualTrim
     */
    function splitVideoClipInTask(task, editorClip, timeSec, deps = {}) {
        if (!task || !editorClip) return false;
        const t = Number(timeSec);
        const clipStart = Number(editorClip.start);
        const clipEnd = Number(editorClip.end);
        if (!Number.isFinite(t) || t <= clipStart + 0.05 || t >= clipEnd - 0.05) return false;

        const renderPlan = _resolveRenderPlan(deps);
        const role = editorClip._timelineRole || editorClip._extra?.role || '';

        if (role === 'insert_video') {
            const items = Array.isArray(task.insertClips) ? task.insertClips : [];
            const insertId = editorClip._extra?.insertId || editorClip._insertId;
            let idx = insertId ? items.findIndex(item => item && item.id === insertId) : -1;
            if (idx < 0) {
                idx = items.findIndex(item => item && Math.abs((Number(item.timelineStart) || 0) - clipStart) < 0.05);
            }
            if (idx < 0) return false;
            const orig = items[idx];
            const origStart = Number(orig.timelineStart) || 0;
            const origDur = Math.max(0.1, Number(orig.duration) || (clipEnd - clipStart));
            if (t <= origStart + 0.05 || t >= origStart + origDur - 0.05) return false;

            const speed = Math.max(0.25, Math.min(4, Number(orig.speed) || 1));
            const leftDur = t - origStart;
            const rightDur = origDur - leftDur;
            const trimStart = Math.max(0, Number(orig.sourceTrimStart) || 0);
            const splitSourceT = trimStart + leftDur * speed;
            const rightEndTrim = orig.sourceTrimEnd !== undefined && orig.sourceTrimEnd !== null
                ? Number(orig.sourceTrimEnd)
                : (Number(orig.sourceDuration) > 0 ? Number(orig.sourceDuration) : (trimStart + origDur * speed));

            const leftItem = {
                ...orig,
                timelineStart: origStart,
                duration: leftDur,
                sourceTrimStart: trimStart,
                sourceTrimEnd: splitSourceT,
            };
            const rightItem = {
                ...orig,
                id: _newInsertId(),
                timelineStart: t,
                duration: rightDur,
                sourceTrimStart: splitSourceT,
                sourceTrimEnd: rightEndTrim,
            };
            items.splice(idx, 1, leftItem, rightItem);
            task.insertClips = items;
            if (renderPlan && typeof renderPlan.ensureTimeline === 'function') {
                const timeline = renderPlan.ensureTimeline(task);
                if (timeline && timeline._extra) delete timeline._extra.insertClipKey;
                renderPlan.ensureTimeline(task);
                renderPlan.syncLegacyFields(task);
            }
            return { role: 'insert_video', left: leftItem, right: rightItem };
        }

        if (role === 'background') {
            if (!renderPlan || typeof renderPlan.ensureTimeline !== 'function') return false;
            const timeline = renderPlan.ensureTimeline(task);
            const found = timeline?.findClip?.(editorClip._timelineClipId);
            if (!found || !found.track) return false;
            const linked = timeline.linkedClips(found.clip);
            let leftClip = null;
            let rightClip = null;
            for (const item of linked) {
                const track = timeline.tracks.find(tr => Array.isArray(tr.clips) && tr.clips.includes(item));
                if (!track) continue;
                const offsetTimeline = t - item.startT;
                if (offsetTimeline <= 0.05 || offsetTimeline >= item.effectiveDuration - 0.05) continue;
                const splitSourcePoint = item.inT + offsetTimeline * (item.speed || 1);
                const origOut = item.outT;
                item.outT = splitSourcePoint;
                item._extra = { ...(item._extra || {}), manualTrim: true };
                const Cls = item.constructor;
                const clone = Cls ? new Cls(item.sourceId, {
                    id: `${item.id}_split_${Math.random().toString(36).slice(2, 6)}`,
                    trackId: item.trackId,
                    startT: t,
                    inT: splitSourcePoint,
                    outT: origOut,
                    speed: item.speed,
                    gain: item.gain,
                    linkGroupId: item.linkGroupId ? `${item.linkGroupId}_R` : undefined,
                    _extra: { ...(item._extra || {}), manualTrim: true },
                }) : {
                    ...item,
                    id: `${item.id}_split_${Math.random().toString(36).slice(2, 6)}`,
                    startT: t,
                    inT: splitSourcePoint,
                    outT: origOut,
                    _extra: { ...(item._extra || {}), manualTrim: true },
                };
                const clipPos = track.clips.indexOf(item);
                track.clips.splice(clipPos + 1, 0, clone);
                if (item.id === found.clip.id) {
                    leftClip = item;
                    rightClip = clone;
                }
            }
            if (!leftClip) return false;
            renderPlan.syncLegacyFields(task);
            return { role: 'background', left: leftClip, right: rightClip };
        }

        return false;
    }

    /**
     * 删除时间线中的视频片段；当 `options.ripple` 为 true 时执行波纹删除（后续片段自动前移填补空位）。
     */
    function deleteVideoClipInTask(task, editorClip, options = {}, deps = {}) {
        if (!task || !editorClip) return false;
        const renderPlan = _resolveRenderPlan(deps);
        const role = editorClip._timelineRole || editorClip._extra?.role || '';
        const ripple = Boolean(options.ripple);

        if (role === 'insert_video') {
            const items = Array.isArray(task.insertClips) ? task.insertClips : [];
            const insertId = editorClip._extra?.insertId || editorClip._insertId;
            let idx = insertId ? items.findIndex(item => item && item.id === insertId) : -1;
            if (idx < 0) {
                idx = items.findIndex(item => item && Math.abs((Number(item.timelineStart) || 0) - Number(editorClip.start)) < 0.05);
            }
            if (idx < 0) return false;
            const removed = items[idx];
            const removedStart = Number(removed.timelineStart) || 0;
            const removedDur = Math.max(0.05, Number(removed.duration) || (Number(editorClip.end) - Number(editorClip.start)));
            items.splice(idx, 1);
            if (ripple && items.length > 0) {
                for (const item of items) {
                    if (!item) continue;
                    const st = Number(item.timelineStart) || 0;
                    if (st >= removedStart + removedDur - 0.05) {
                        item.timelineStart = Math.max(removedStart, st - removedDur);
                    }
                }
            }
            task.insertClips = items;
            if (renderPlan && typeof renderPlan.ensureTimeline === 'function') {
                const timeline = renderPlan.ensureTimeline(task);
                if (timeline && timeline._extra) delete timeline._extra.insertClipKey;
                renderPlan.ensureTimeline(task);
                renderPlan.syncLegacyFields(task);
            }
            return { role: 'insert_video', removed, ripple };
        }

        if (role === 'background') {
            if (!renderPlan || typeof renderPlan.ensureTimeline !== 'function') return false;
            const timeline = renderPlan.ensureTimeline(task);
            const found = timeline?.findClip?.(editorClip._timelineClipId);
            if (!found) return false;
            const bgCount = timeline.tracks.reduce(
                (acc, tr) => acc + (tr.clips || []).filter(c => c?._extra?.role === 'background').length,
                0
            );
            if (bgCount <= 1) {
                return false;
            }
            const removedStart = found.clip.startT;
            const removedDur = found.clip.effectiveDuration;
            const linkedIds = new Set(timeline.linkedClips(found.clip).map(c => c.id));
            for (const tr of timeline.tracks) {
                tr.clips = (tr.clips || []).filter(c => !linkedIds.has(c.id));
            }
            if (ripple) {
                for (const tr of timeline.tracks) {
                    for (const c of (tr.clips || [])) {
                        if ((c._extra?.role === 'background' || c._extra?.role === 'source_audio') && c.startT >= removedStart + removedDur - 0.05) {
                            c.startT = Math.max(removedStart, c.startT - removedDur);
                        }
                    }
                }
            }
            found.clip._extra = { ...(found.clip._extra || {}), manualTrim: true };
            const remainingBg = [];
            for (const tr of timeline.tracks) {
                for (const c of (tr.clips || [])) {
                    if (c._extra?.role === 'background') {
                        c._extra.manualTrim = true;
                        const srcPath = timeline.sources?.[c.sourceId]?.path || '';
                        if (srcPath) remainingBg.push(srcPath);
                    }
                }
            }
            if (task.bgMode === 'multi' && remainingBg.length > 0) {
                task.bgClipPool = remainingBg;
            }
            renderPlan.syncLegacyFields(task);
            return { role: 'background', removed: found.clip, ripple };
        }

        return false;
    }

    function duplicateInsertClipInTask(task, editorClip, deps = {}) {
        if (!task || !editorClip || editorClip._timelineRole !== 'insert_video') return null;
        const renderPlan = _resolveRenderPlan(deps);
        const items = Array.isArray(task.insertClips) ? task.insertClips : [];
        const insertId = editorClip._extra?.insertId || editorClip._insertId;
        const orig = items.find(item => item && item.id === insertId);
        if (!orig) return null;
        const copy = {
            ...orig,
            id: _newInsertId(),
            timelineStart: (Number(orig.timelineStart) || 0) + Math.max(0.1, Number(orig.duration) || 1),
        };
        items.push(copy);
        task.insertClips = items;
        if (renderPlan && typeof renderPlan.ensureTimeline === 'function') {
            const timeline = renderPlan.ensureTimeline(task);
            if (timeline?._extra) delete timeline._extra.insertClipKey;
            renderPlan.ensureTimeline(task);
            renderPlan.syncLegacyFields(task);
        }
        return copy;
    }

    function updateInsertClipPropsInTask(task, editorClip, patch = {}, deps = {}) {
        if (!task || !editorClip || editorClip._timelineRole !== 'insert_video') return null;
        const renderPlan = _resolveRenderPlan(deps);
        const items = Array.isArray(task.insertClips) ? task.insertClips : [];
        const insertId = editorClip._extra?.insertId || editorClip._insertId;
        const item = items.find(v => v && v.id === insertId);
        if (!item) return null;

        if (patch.speed !== undefined) {
            const oldSpeed = Math.max(0.25, Math.min(4, Number(item.speed) || 1));
            const newSpeed = Math.max(0.25, Math.min(4, Number(patch.speed) || 1));
            const curDur = Math.max(0.1, Number(item.duration) || 1);
            const rawSpan = curDur * oldSpeed;
            item.speed = newSpeed;
            item.duration = Math.max(0.1, rawSpan / newSpeed);
        }
        if (patch.audioMode !== undefined) item.audioMode = patch.audioMode;
        if (patch.volume !== undefined) item.volume = Math.max(0, Math.min(200, Number(patch.volume) || 0));
        if (patch.fullScreen !== undefined) item.fullScreen = Boolean(patch.fullScreen);

        if (renderPlan && typeof renderPlan.ensureTimeline === 'function') {
            const timeline = renderPlan.ensureTimeline(task);
            if (timeline?._extra) delete timeline._extra.insertClipKey;
            renderPlan.ensureTimeline(task);
            renderPlan.syncLegacyFields(task);
        }
        return item;
    }

    function sendBackgroundClipToInsertTrack(task, editorClip, deps = {}) {
        if (!task || !editorClip || editorClip._timelineRole !== 'background') return null;
        const renderPlan = _resolveRenderPlan(deps);
        const timeline = renderPlan?.ensureTimeline?.(task);
        const found = timeline?.findClip?.(editorClip._timelineClipId);
        const sourcePath = (found && timeline?.sources?.[found.clip.sourceId]?.path)
            || task.bgPath || task.videoPath || '';
        if (!sourcePath) return null;
        const inPoint = found ? Math.max(0, Number(found.clip.inT) || 0) : 0;
        const outPoint = found ? Math.max(inPoint + 0.1, Number(found.clip.outT) || 0) : 0;
        const sourceDur = found ? (Number(timeline?.sources?.[found.clip.sourceId]?.duration) || outPoint) : 0;
        return insertMediaToTask(task, {
            sourcePath,
            mediaType: classifyMediaPath(sourcePath) || 'video',
            duration: sourceDur || Math.max(0.5, Number(editorClip.end) - Number(editorClip.start)),
            inPoint,
            outPoint,
        }, {
            targetMode: 'insert',
            timeSec: Number(editorClip.start) || 0,
        }, deps);
    }

    // ═══════════════════════════════════════════════
    // UI 控制器状态（仅在浏览器 DOM 环境激活）
    // ═══════════════════════════════════════════════

    const PAGE_SIZE = 48;
    const MAX_THUMB_CACHE = 300;

    function _toPlayableMediaUrl(filePath) {
        if (!filePath) return '';
        const api = global.electronAPI;
        if (api && typeof api.toPlayablePath === 'function') {
            try { return api.toPlayablePath(filePath); } catch (_) {}
        }
        if (api && typeof api.toFileUrl === 'function') {
            try { return api.toFileUrl(filePath); } catch (_) {}
        }
        return _toFileUrl(filePath);
    }

    const _state = {
        editMode: false,
        poolOpen: false,
        dropMode: 'insert', // 'insert' | 'bg_seq'
        folders: [],        // [{ path, name, itemCount }]
        activeFolder: 'all',
        typeFilter: 'all',  // 'all' | 'video' | 'image' | 'audio'
        searchQuery: '',
        items: [],          // [{ path, name, folder, mediaType, duration }]
        pageLimit: PAGE_SIZE,
        selectedAssetPath: '',
        monitorAsset: null, // { item, inPoint, outPoint }
        _boundPreviewCtx: false,
        _probeQueue: new Set(),
        _thumbCache: new Map(),   // path -> dataUrl | ''
        _thumbPending: [],
        _thumbWorking: false,
        _poolGeneration: 0,
        _hoverVideo: null,
        _hoverCard: null,
        _searchTimer: null,
    };

    function _syncUIState(updateTimeline = true) {
        const task = typeof global._getSelectedTask === 'function' ? global._getSelectedTask() : null;
        if (updateTimeline && task && typeof global._updateTimelineForTask === 'function') {
            global._updateTimelineForTask(task);
        }
        if (typeof global.reelsUpdatePreview === 'function') global.reelsUpdatePreview();
        else if (typeof global.ReelsPreviewV2?.render === 'function') global.ReelsPreviewV2.render();
        setTimeout(() => {
            if (typeof global.reelsSaveHistory === 'function') global.reelsSaveHistory();
            if (typeof global._renderTaskList === 'function') global._renderTaskList({ preserveScroll: true });
        }, 0);
    }

    function _escapeSelectorAttr(val) {
        return typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
            ? CSS.escape(String(val))
            : String(val).replace(/["\\]/g, '\\$&');
    }

    function _stopHoverScrub() {
        const hv = _state._hoverVideo;
        if (hv) {
            try {
                hv.pause();
                hv.removeAttribute('src');
                hv.load();
            } catch (_) {}
            if (hv.parentNode) hv.parentNode.removeChild(hv);
        }
        _state._hoverCard = null;
    }

    function _startHoverScrub(card, item) {
        if (!card || !item || item.mediaType !== 'video' || typeof document === 'undefined') return;
        if (_state._hoverCard === card) return;
        _stopHoverScrub();
        const thumbBox = card.querySelector('.rnle-thumb');
        if (!thumbBox) return;

        if (!_state._hoverVideo) {
            const vid = document.createElement('video');
            vid.muted = true;
            vid.playsInline = true;
            vid.preload = 'metadata';
            vid.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;pointer-events:none;background:#090b10;';
            _state._hoverVideo = vid;
        }
        const vid = _state._hoverVideo;
        _state._hoverCard = card;
        vid.onloadedmetadata = () => {
            if (_state._hoverCard === card && Number.isFinite(vid.duration) && vid.duration > 0) {
                item.duration = vid.duration;
                const badge = card.querySelector('.rnle-badge-dur');
                if (badge) badge.textContent = _formatDuration(vid.duration);
            }
        };
        vid.onerror = () => {
            if (_state._hoverCard === card) _stopHoverScrub();
        };
        vid.src = _toPlayableMediaUrl(item.path);
        const firstChild = thumbBox.firstChild;
        if (firstChild) thumbBox.insertBefore(vid, firstChild.nextSibling);
        else thumbBox.appendChild(vid);
    }

    function _captureSingleThumb(videoPath) {
        return new Promise((resolve) => {
            if (typeof document === 'undefined') { resolve(''); return; }
            const video = document.createElement('video');
            video.muted = true;
            video.playsInline = true;
            video.preload = 'metadata';
            let finished = false;
            const finish = (url) => {
                if (finished) return;
                finished = true;
                clearTimeout(timer);
                try {
                    video.pause();
                    video.removeAttribute('src');
                    video.load();
                } catch (_) {}
                resolve(url || '');
            };
            const timer = setTimeout(() => finish(''), 3500);
            video.addEventListener('loadedmetadata', () => {
                if (Number.isFinite(video.duration) && video.duration > 0) {
                    const found = _state.items.find(i => i.path === videoPath);
                    if (found && !found.duration) {
                        found.duration = video.duration;
                        const badge = document.querySelector(`.rnle-card[data-path="${_escapeSelectorAttr(videoPath)}"] .rnle-badge-dur`);
                        if (badge) badge.textContent = _formatDuration(video.duration);
                    }
                    try {
                        video.currentTime = Math.min(0.5, Math.max(0.05, video.duration * 0.1));
                    } catch (_) {
                        finish('');
                    }
                } else {
                    finish('');
                }
            }, { once: true });
            video.addEventListener('seeked', () => {
                try {
                    const w0 = Math.max(1, video.videoWidth || 192);
                    const h0 = Math.max(1, video.videoHeight || 120);
                    const scale = Math.min(192 / w0, 120 / h0);
                    const canvas = document.createElement('canvas');
                    canvas.width = Math.max(1, Math.round(w0 * scale));
                    canvas.height = Math.max(1, Math.round(h0 * scale));
                    const ctx = canvas.getContext('2d');
                    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                    finish(canvas.toDataURL('image/jpeg', 0.72));
                } catch (_) {
                    finish('');
                }
            }, { once: true });
            video.addEventListener('error', () => finish(''), { once: true });
            video.src = _toPlayableMediaUrl(videoPath);
        });
    }

    async function _pumpThumbWorker(gen) {
        if (_state._thumbWorking) return;
        _state._thumbWorking = true;
        try {
            while (_state._thumbPending.length > 0 && _state._poolGeneration === gen && _state.poolOpen) {
                const path = _state._thumbPending.shift();
                if (!path || _state._thumbCache.has(path)) continue;
                const dataUrl = await _captureSingleThumb(path);
                if (_state._poolGeneration !== gen) break;
                if (_state._thumbCache.size >= MAX_THUMB_CACHE) {
                    const firstKey = _state._thumbCache.keys().next().value;
                    if (firstKey) _state._thumbCache.delete(firstKey);
                }
                _state._thumbCache.set(path, dataUrl);
                if (dataUrl) {
                    const card = document.querySelector(`.rnle-card[data-path="${_escapeSelectorAttr(path)}"] .rnle-thumb`);
                    if (card) {
                        const existingImg = card.querySelector('img.rnle-poster');
                        const placeholder = card.querySelector('.rnle-poster-ph');
                        if (existingImg) {
                            existingImg.src = dataUrl;
                        } else if (placeholder) {
                            const img = document.createElement('img');
                            img.className = 'rnle-poster';
                            img.src = dataUrl;
                            img.alt = '';
                            placeholder.replaceWith(img);
                        }
                    }
                }
                // 让出主线程事件循环，防止连续解码造成界面卡顿
                await new Promise(r => setTimeout(r, 24));
            }
        } finally {
            _state._thumbWorking = false;
        }
    }

    function _enqueueVisibleThumbs(visibleItems) {
        const gen = _state._poolGeneration;
        let queued = false;
        for (const item of visibleItems) {
            if (!item || item.mediaType !== 'video') continue;
            if (_state._thumbCache.has(item.path)) continue;
            if (!_state._thumbPending.includes(item.path)) {
                _state._thumbPending.push(item.path);
                queued = true;
            }
        }
        if (queued) _pumpThumbWorker(gen);
    }

    function _injectStylesOnce() {
        if (typeof document === 'undefined' || document.getElementById('reels-nle-editor-styles')) return;
        const style = document.createElement('style');
        style.id = 'reels-nle-editor-styles';
        style.textContent = `
          #reels-nle-media-pool-panel {
            width: 272px;
            min-width: 220px;
            max-width: 360px;
            display: none;
            flex-direction: column;
            background: #131622;
            border-right: 1px solid rgba(148, 163, 184, 0.22);
            color: #e2e8f0;
            font-size: 12px;
            overflow: hidden;
            flex-shrink: 0;
          }
          #reels-nle-media-pool-panel.open {
            display: flex;
          }
          #reels-nle-media-pool-panel.drag-over {
            box-shadow: inset 0 0 0 2px #22d3ee;
            background: #141c2c;
          }
          .rnle-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 6px;
            padding: 8px 10px;
            border-bottom: 1px solid rgba(148, 163, 184, 0.16);
            background: rgba(15, 23, 42, 0.85);
          }
          .rnle-dropzone {
            margin: 8px 8px 6px;
            padding: 8px 10px;
            border: 1.5px dashed rgba(34, 211, 238, 0.45);
            border-radius: 7px;
            background: rgba(8, 145, 178, 0.08);
            text-align: center;
            color: #a5f3fc;
            font-size: 11px;
            line-height: 1.45;
            cursor: pointer;
          }
          .rnle-dropzone:hover {
            border-color: #22d3ee;
            background: rgba(8, 145, 178, 0.16);
          }
          .rnle-folders {
            display: flex;
            flex-wrap: wrap;
            gap: 4px;
            padding: 0 8px 6px;
          }
          .rnle-folder-chip {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            padding: 2px 7px;
            border-radius: 999px;
            background: rgba(255, 255, 255, 0.07);
            color: #cbd5e1;
            font-size: 10px;
            cursor: pointer;
            border: 1px solid rgba(255, 255, 255, 0.1);
            max-width: 145px;
          }
          .rnle-folder-chip.active {
            background: rgba(34, 211, 238, 0.22);
            border-color: rgba(34, 211, 238, 0.6);
            color: #ecfeff;
          }
          .rnle-grid {
            flex: 1;
            overflow-y: auto;
            padding: 6px 8px 10px;
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 7px;
            align-content: start;
          }
          .rnle-card {
            position: relative;
            display: flex;
            flex-direction: column;
            background: rgba(15, 23, 42, 0.9);
            border: 1px solid rgba(148, 163, 184, 0.2);
            border-radius: 6px;
            overflow: hidden;
            cursor: grab;
            transition: border-color 0.12s ease, transform 0.1s ease;
          }
          .rnle-card:hover {
            border-color: #38bdf8;
          }
          .rnle-thumb {
            position: relative;
            width: 100%;
            aspect-ratio: 16 / 10;
            background: #090b10;
            overflow: hidden;
            display: flex;
            align-items: center;
            justify-content: center;
          }
          .rnle-thumb video, .rnle-thumb img {
            width: 100%;
            height: 100%;
            object-fit: cover;
            pointer-events: none;
          }
          .rnle-scrub-bar {
            position: absolute;
            left: 0;
            right: 0;
            bottom: 0;
            height: 3px;
            background: rgba(255, 255, 255, 0.18);
            opacity: 0;
            transition: opacity 0.1s ease;
          }
          .rnle-card:hover .rnle-scrub-bar {
            opacity: 1;
          }
          .rnle-scrub-fill {
            height: 100%;
            width: 0%;
            background: #22d3ee;
          }
          .rnle-badge-dur {
            position: absolute;
            right: 4px;
            bottom: 5px;
            padding: 1px 4px;
            border-radius: 3px;
            background: rgba(0, 0, 0, 0.78);
            color: #f8fafc;
            font-size: 9px;
            font-family: monospace;
          }
          .rnle-card-actions {
            position: absolute;
            top: 4px;
            right: 4px;
            display: flex;
            gap: 3px;
            opacity: 0;
            transition: opacity 0.12s ease;
          }
          .rnle-card:hover .rnle-card-actions {
            opacity: 1;
          }
          .rnle-card-btn {
            padding: 2px 5px;
            border-radius: 4px;
            border: 1px solid rgba(255, 255, 255, 0.25);
            background: rgba(15, 23, 42, 0.88);
            color: #e2e8f0;
            font-size: 9px;
            cursor: pointer;
          }
          .rnle-card-btn:hover {
            background: #0891b2;
            color: #fff;
          }
          .rnle-meta {
            padding: 4px 6px;
            font-size: 10px;
            color: #cbd5e1;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
          }
          body.reels-nle-edit-mode #reels-nle-edit-btn {
            background: rgba(34, 211, 238, 0.28) !important;
            border-color: rgba(34, 211, 238, 0.8) !important;
            color: #ecfeff !important;
          }
        `;
        document.head.appendChild(style);
    }

    async function _scanFolderRecursive(folderPath, maxDepth = 3) {
        if (!folderPath) return [];
        const api = global.electronAPI;
        if (api && typeof api.scanDirectoryRecursive === 'function') {
            try {
                const entries = await api.scanDirectoryRecursive(folderPath, {
                    maxDepth,
                    excludedNames: Array.from(IGNORED_SCAN_DIRS),
                });
                if (Array.isArray(entries)) {
                    return entries
                        .filter(e => e && !e.isDirectory && e.path)
                        .map(e => ({
                            path: e.path,
                            name: e.name || _baseName(e.path),
                            folder: folderPath,
                            mediaType: classifyMediaPath(e.path),
                            duration: 0,
                        }))
                        .filter(e => Boolean(e.mediaType));
                }
            } catch (_) {
                // fallback to single-level scanDirectory below
            }
        }
        if (api && typeof api.scanDirectory === 'function') {
            const collected = [];
            const queue = [{ dir: folderPath, depth: 0 }];
            while (queue.length > 0) {
                const cur = queue.shift();
                try {
                    const list = await api.scanDirectory(cur.dir);
                    for (const entry of (list || [])) {
                        if (!entry || !entry.path) continue;
                        if (entry.isDirectory) {
                            const name = _baseName(entry.path);
                            if (cur.depth < maxDepth && !IGNORED_SCAN_DIRS.has(name) && !name.startsWith('.')) {
                                queue.push({ dir: entry.path, depth: cur.depth + 1 });
                            }
                        } else {
                            const mediaType = classifyMediaPath(entry.path);
                            if (mediaType) {
                                collected.push({
                                    path: entry.path,
                                    name: entry.name || _baseName(entry.path),
                                    folder: folderPath,
                                    mediaType,
                                    duration: 0,
                                });
                            }
                        }
                    }
                } catch (_) {}
            }
            return collected;
        }
        return [];
    }

    async function _probeItemDurations(items, gen = _state._poolGeneration) {
        const api = global.electronAPI;
        if (!api || typeof api.getMediaDuration !== 'function') return;
        const targets = items.slice(0, PAGE_SIZE);
        for (const item of targets) {
            if (_state._poolGeneration !== gen || !_state.poolOpen) break;
            if (!item || item.duration > 0 || item.mediaType === 'image' || _state._probeQueue.has(item.path)) continue;
            _state._probeQueue.add(item.path);
            try {
                const dur = Number(await api.getMediaDuration(item.path));
                if (_state._poolGeneration !== gen) break;
                if (Number.isFinite(dur) && dur > 0) {
                    item.duration = dur;
                    const badge = document.querySelector(`.rnle-card[data-path="${_escapeSelectorAttr(item.path)}"] .rnle-badge-dur`);
                    if (badge) badge.textContent = _formatDuration(dur);
                }
            } catch (_) {}
            await new Promise(r => setTimeout(r, 15));
        }
    }

    async function addFoldersAndFilesToPool({ folders = [], filePaths = [] } = {}) {
        const added = [];
        const existingPaths = new Set(_state.items.map(i => i.path));

        for (const dir of folders) {
            if (!dir) continue;
            const scanned = await _scanFolderRecursive(dir, 3);
            let dirAddedCount = 0;
            for (const entry of scanned) {
                if (existingPaths.has(entry.path)) continue;
                existingPaths.add(entry.path);
                _state.items.push(entry);
                added.push(entry);
                dirAddedCount++;
            }
            const existFolder = _state.folders.find(f => f.path === dir);
            if (existFolder) {
                existFolder.itemCount = _state.items.filter(i => i.folder === dir).length;
            } else if (dirAddedCount > 0 || scanned.length === 0) {
                _state.folders.push({ path: dir, name: _baseName(dir), itemCount: scanned.length });
            }
            if (scanned.length > 0) {
                _state.activeFolder = dir;
            }
        }

        for (const fp of filePaths) {
            if (!fp || existingPaths.has(fp)) continue;
            const mediaType = classifyMediaPath(fp);
            if (!mediaType) continue;
            existingPaths.add(fp);
            const item = {
                path: fp,
                name: _baseName(fp),
                folder: _dirName(fp),
                mediaType,
                duration: 0,
            };
            _state.items.push(item);
            added.push(item);
        }

        renderMediaPool();

        if (typeof global.showToast === 'function') {
            if (added.length > 0) {
                global.showToast(`🎞️ 素材池已载入 ${added.length} 个素材，可鼠标滑动预览或直接拖入时间线`, 'success');
            } else {
                global.showToast('未检测到新的视频/图片/音频素材', 'warning');
            }
        }
        return added;
    }

    async function pickFolderForPool() {
        const api = global.electronAPI;
        let selected = null;
        if (api && typeof api.selectDirectory === 'function') {
            selected = await api.selectDirectory();
        } else if (api && typeof api.selectFolder === 'function') {
            selected = await api.selectFolder();
        }
        if (!selected) return [];
        const list = Array.isArray(selected) ? selected : [selected];
        return addFoldersAndFilesToPool({ folders: list });
    }

    function _renderSourceMonitorModal() {
        const existing = document.getElementById('reels-nle-monitor-modal');
        if (existing) existing.remove();
        const mon = _state.monitorAsset;
        if (!mon || !mon.item) return;
        const item = mon.item;

        const overlay = document.createElement('div');
        overlay.id = 'reels-nle-monitor-modal';
        Object.assign(overlay.style, {
            position: 'fixed',
            inset: '0',
            background: 'rgba(2, 6, 23, 0.78)',
            backdropFilter: 'blur(6px)',
            zIndex: '100020',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
        });

        const isVideo = item.mediaType === 'video';
        const srcUrl = _toPlayableMediaUrl(item.path);
        const mediaHtml = isVideo
            ? `<video id="rnle-mon-video" src="${_escapeHtml(srcUrl)}" controls style="width:100%;max-height:360px;background:#000;border-radius:6px;"></video>`
            : item.mediaType === 'audio'
                ? `<audio id="rnle-mon-audio" src="${_escapeHtml(srcUrl)}" controls style="width:100%;margin:24px 0;"></audio>`
                : `<img src="${_escapeHtml(srcUrl)}" style="max-width:100%;max-height:360px;object-fit:contain;border-radius:6px;display:block;margin:0 auto;">`;

        overlay.innerHTML = `
          <div style="width:min(640px,92vw);background:#0f172a;border:1px solid rgba(56,189,248,0.35);border-radius:10px;padding:14px;color:#e2e8f0;box-shadow:0 24px 48px rgba(0,0,0,0.65);">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
              <strong style="font-size:13px;">🎞️ 源素材监视器 · ${_escapeHtml(item.name)}</strong>
              <button type="button" id="rnle-mon-close" class="btn btn-secondary" style="padding:2px 8px;font-size:11px;">关闭</button>
            </div>
            <div style="background:#020617;border-radius:8px;padding:8px;">${mediaHtml}</div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:10px;font-size:11px;">
              <span>入点 (In): <strong id="rnle-mon-in" style="color:#22d3ee;">${_formatDuration(mon.inPoint)}</strong></span>
              <span>出点 (Out): <strong id="rnle-mon-out" style="color:#fbbf24;">${mon.outPoint > 0 ? _formatDuration(mon.outPoint) : _formatDuration(item.duration)}</strong></span>
              <span style="flex:1;"></span>
              ${isVideo ? `
                <button type="button" id="rnle-mon-set-in" class="btn btn-secondary" style="padding:3px 9px;font-size:11px;">[ I ] 设入点</button>
                <button type="button" id="rnle-mon-set-out" class="btn btn-secondary" style="padding:3px 9px;font-size:11px;">[ O ] 设出点</button>
                <button type="button" id="rnle-mon-reset-io" class="btn btn-secondary" style="padding:3px 9px;font-size:11px;">重置</button>
              ` : ''}
            </div>
            <div style="display:flex;align-items:center;justify-content:flex-end;gap:8px;margin-top:12px;">
              ${item.mediaType !== 'audio' ? `
                <button type="button" id="rnle-mon-insert-playhead" class="btn" style="padding:5px 12px;font-size:11px;background:#0891b2;color:#fff;border:none;border-radius:5px;cursor:pointer;">＋ 插入到当前播放头</button>
                <button type="button" id="rnle-mon-append-bg" class="btn" style="padding:5px 12px;font-size:11px;background:#334155;color:#e2e8f0;border:none;border-radius:5px;cursor:pointer;">🎬 追加到主背景拼接</button>
              ` : ''}
            </div>
          </div>
        `;

        document.body.appendChild(overlay);
        const close = () => {
            const mv = overlay.querySelector('#rnle-mon-video, #rnle-mon-audio');
            if (mv) {
                try { mv.pause(); mv.removeAttribute('src'); mv.load(); } catch (_) {}
            }
            _state.monitorAsset = null;
            overlay.remove();
        };
        overlay.addEventListener('click', (ev) => {
            if (ev.target === overlay) close();
        });
        overlay.querySelector('#rnle-mon-close')?.addEventListener('click', close);

        const videoEl = overlay.querySelector('#rnle-mon-video');
        if (videoEl) {
            videoEl.addEventListener('loadedmetadata', () => {
                if (Number.isFinite(videoEl.duration) && videoEl.duration > 0) {
                    item.duration = videoEl.duration;
                    if (!mon.outPoint || mon.outPoint <= 0) mon.outPoint = videoEl.duration;
                    const outSpan = overlay.querySelector('#rnle-mon-out');
                    if (outSpan) outSpan.textContent = _formatDuration(mon.outPoint);
                }
            });
            overlay.querySelector('#rnle-mon-set-in')?.addEventListener('click', () => {
                mon.inPoint = Math.max(0, Math.min(videoEl.currentTime || 0, (mon.outPoint || item.duration || 999) - 0.1));
                const inSpan = overlay.querySelector('#rnle-mon-in');
                if (inSpan) inSpan.textContent = _formatDuration(mon.inPoint);
            });
            overlay.querySelector('#rnle-mon-set-out')?.addEventListener('click', () => {
                mon.outPoint = Math.max((mon.inPoint || 0) + 0.1, videoEl.currentTime || item.duration || 0.2);
                const outSpan = overlay.querySelector('#rnle-mon-out');
                if (outSpan) outSpan.textContent = _formatDuration(mon.outPoint);
            });
            overlay.querySelector('#rnle-mon-reset-io')?.addEventListener('click', () => {
                mon.inPoint = 0;
                mon.outPoint = item.duration || 0;
                const inSpan = overlay.querySelector('#rnle-mon-in');
                const outSpan = overlay.querySelector('#rnle-mon-out');
                if (inSpan) inSpan.textContent = _formatDuration(0);
                if (outSpan) outSpan.textContent = _formatDuration(mon.outPoint);
            });
        }

        const commit = (mode) => {
            const task = typeof global._getSelectedTask === 'function' ? global._getSelectedTask() : null;
            if (!task) {
                if (typeof global.showToast === 'function') global.showToast('请先选择一条任务', 'warning');
                return;
            }
            const playhead = Number(global._reelsState?.timelineEditor?._playheadPos) || 0;
            const res = insertMediaToTask(task, {
                sourcePath: item.path,
                mediaType: item.mediaType,
                duration: item.duration,
                inPoint: mon.inPoint,
                outPoint: mon.outPoint,
                label: item.name,
            }, {
                targetMode: mode,
                timeSec: playhead,
            });
            if (res) {
                _syncUIState(true);
                close();
                if (typeof global.showToast === 'function') {
                    global.showToast(mode === 'bg_seq' ? `🎬 已追加「${item.name}」到主背景拼接序列` : `＋ 已插入「${item.name}」到播放头`, 'success');
                }
            }
        };
        overlay.querySelector('#rnle-mon-insert-playhead')?.addEventListener('click', () => commit('insert'));
        overlay.querySelector('#rnle-mon-append-bg')?.addEventListener('click', () => commit('bg_seq'));
    }

    function openSourceMonitor(item) {
        if (!item) return;
        _state.monitorAsset = {
            item,
            inPoint: 0,
            outPoint: item.duration || 0,
        };
        _renderSourceMonitorModal();
    }

    function _handlePanelFolderDrop(e) {
        e.preventDefault();
        e.stopPropagation();
        const panel = document.getElementById('reels-nle-media-pool-panel');
        if (panel) panel.classList.remove('drag-over');

        const api = global.electronAPI;
        const droppedPaths = api?.consumeDroppedFilePaths?.() || [];
        const dtFiles = Array.from(e.dataTransfer?.files || []);
        const rawPaths = [];
        const seen = new Set();
        for (const p of droppedPaths) {
            if (p && !seen.has(p)) { seen.add(p); rawPaths.push(p); }
        }
        for (const f of dtFiles) {
            const p = f.path || (typeof global.getFileNativePath === 'function' ? global.getFileNativePath(f) : '');
            if (p && !seen.has(p)) { seen.add(p); rawPaths.push(p); }
        }

        const folders = [];
        const files = [];
        for (const p of rawPaths) {
            if (api?.isDirectory?.(p)) folders.push(p);
            else files.push(p);
        }
        addFoldersAndFilesToPool({ folders, filePaths: files });
    }

    function _ensurePoolSkeleton(panel) {
        if (panel.dataset.rnleSkeleton === '1') return;
        panel.dataset.rnleSkeleton = '1';
        panel.innerHTML = `
          <div class="rnle-header">
            <span id="rnle-pool-title" style="font-weight:700;font-size:12px;color:#ecfeff;">🎞️ 素材预览池 (0)</span>
            <div style="display:flex;align-items:center;gap:4px;">
              <button type="button" id="rnle-pick-folder-btn" class="btn btn-secondary" style="padding:2px 7px;font-size:10px;" title="选择文件夹载入素材预览池">📂 导入</button>
              <button type="button" id="rnle-clear-pool-btn" class="btn btn-secondary" style="padding:2px 6px;font-size:10px;" title="清空预览池列表（不删原文件）">🧹</button>
              <button type="button" id="rnle-close-pool-btn" class="btn btn-secondary" style="padding:2px 6px;font-size:10px;" title="收起素材预览池">✕</button>
            </div>
          </div>
          <div id="rnle-dropzone-box" class="rnle-dropzone">
            📥 直接拖入<strong>素材文件夹</strong>或视频文件<br>
            <span style="font-size:10px;color:#94a3b8;">（仅入素材池，绝不会误建批量任务）</span>
          </div>
          <div style="display:flex;align-items:center;gap:4px;padding:0 8px 6px;">
            <input id="rnle-search-input" type="text" value="" placeholder="搜索文件名…"
              style="flex:1;min-width:0;padding:3px 7px;font-size:11px;border-radius:4px;border:1px solid rgba(148,163,184,0.25);background:#0b1120;color:#e2e8f0;">
            <select id="rnle-type-select" style="padding:3px 4px;font-size:10px;border-radius:4px;border:1px solid rgba(148,163,184,0.25);background:#0b1120;color:#e2e8f0;">
              <option value="all">全部</option>
              <option value="video">🎬 视频</option>
              <option value="image">🖼️ 图片</option>
              <option value="audio">🎵 音频</option>
            </select>
          </div>
          <div class="rnle-folders"></div>
          <div class="rnle-grid"></div>
        `;

        panel.querySelector('#rnle-pick-folder-btn')?.addEventListener('click', pickFolderForPool);
        panel.querySelector('#rnle-dropzone-box')?.addEventListener('click', pickFolderForPool);
        panel.querySelector('#rnle-clear-pool-btn')?.addEventListener('click', () => {
            _stopHoverScrub();
            _state._poolGeneration++;
            _state._thumbPending = [];
            _state.folders = [];
            _state.items = [];
            _state.activeFolder = 'all';
            _state.pageLimit = PAGE_SIZE;
            renderMediaPool();
        });
        panel.querySelector('#rnle-close-pool-btn')?.addEventListener('click', () => {
            _stopHoverScrub();
            _state.poolOpen = false;
            renderMediaPool();
        });
        panel.querySelector('#rnle-search-input')?.addEventListener('input', (ev) => {
            _state.searchQuery = ev.target.value || '';
            _state.pageLimit = PAGE_SIZE;
            clearTimeout(_state._searchTimer);
            _state._searchTimer = setTimeout(() => {
                renderMediaPool();
            }, 140);
        });
        panel.querySelector('#rnle-type-select')?.addEventListener('change', (ev) => {
            _state.typeFilter = ev.target.value || 'all';
            _state.pageLimit = PAGE_SIZE;
            renderMediaPool();
        });
    }

    function renderMediaPool() {
        const panel = document.getElementById('reels-nle-media-pool-panel');
        if (!panel) return;
        _injectStylesOnce();

        panel.classList.toggle('open', Boolean(_state.poolOpen));
        if (!_state.poolOpen) {
            _stopHoverScrub();
            _state._poolGeneration++;
            return;
        }

        if (!panel.dataset.rnleDropBound) {
            panel.dataset.rnleDropBound = '1';
            panel.addEventListener('dragover', (e) => {
                const types = Array.from(e.dataTransfer?.types || []);
                if (!types.includes('Files')) return;
                e.preventDefault();
                e.stopPropagation();
                panel.classList.add('drag-over');
            });
            panel.addEventListener('dragleave', (e) => {
                if (!panel.contains(e.relatedTarget)) {
                    panel.classList.remove('drag-over');
                }
            });
            panel.addEventListener('drop', _handlePanelFolderDrop);
        }

        _stopHoverScrub();
        _ensurePoolSkeleton(panel);
        _state._poolGeneration++;

        const titleEl = panel.querySelector('#rnle-pool-title');
        if (titleEl) titleEl.textContent = `🎞️ 素材预览池 (${_state.items.length})`;
        const typeSelect = panel.querySelector('#rnle-type-select');
        if (typeSelect && typeSelect.value !== _state.typeFilter) typeSelect.value = _state.typeFilter;

        const filtered = _state.items.filter(item => {
            if (_state.activeFolder !== 'all' && item.folder !== _state.activeFolder) return false;
            if (_state.typeFilter !== 'all' && item.mediaType !== _state.typeFilter) return false;
            if (_state.searchQuery) {
                return item.name.toLowerCase().includes(_state.searchQuery.toLowerCase());
            }
            return true;
        });

        const foldersBox = panel.querySelector('.rnle-folders');
        if (foldersBox) {
            foldersBox.innerHTML = [
                `<span class="rnle-folder-chip ${_state.activeFolder === 'all' ? 'active' : ''}" data-folder="all">全部 (${_state.items.length})</span>`,
                ..._state.folders.map(f => (
                    `<span class="rnle-folder-chip ${_state.activeFolder === f.path ? 'active' : ''}" data-folder="${_escapeHtml(f.path)}" title="${_escapeHtml(f.path)}">
                      <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">📁 ${_escapeHtml(f.name)}</span>
                      <span class="rnle-folder-remove" data-remove-folder="${_escapeHtml(f.path)}" style="opacity:.7;margin-left:2px;">×</span>
                    </span>`
                )),
            ].join('');

            foldersBox.querySelectorAll('.rnle-folder-chip').forEach(chip => {
                chip.addEventListener('click', (ev) => {
                    const rm = ev.target.closest('.rnle-folder-remove');
                    if (rm) {
                        ev.stopPropagation();
                        const dir = rm.dataset.removeFolder;
                        _state.folders = _state.folders.filter(f => f.path !== dir);
                        _state.items = _state.items.filter(i => i.folder !== dir);
                        if (_state.activeFolder === dir) _state.activeFolder = 'all';
                        _state.pageLimit = PAGE_SIZE;
                        renderMediaPool();
                        return;
                    }
                    _state.activeFolder = chip.dataset.folder || 'all';
                    _state.pageLimit = PAGE_SIZE;
                    renderMediaPool();
                });
            });
        }

        const pageLimit = Math.max(PAGE_SIZE, _state.pageLimit || PAGE_SIZE);
        const visibleItems = filtered.slice(0, pageLimit);
        const remainingCount = Math.max(0, filtered.length - visibleItems.length);

        const gridBox = panel.querySelector('.rnle-grid');
        if (!gridBox) return;

        if (visibleItems.length > 0) {
            const cardsHtml = visibleItems.map(item => {
                let thumbMedia = '';
                if (item.mediaType === 'video') {
                    const cachedPoster = _state._thumbCache.get(item.path);
                    thumbMedia = cachedPoster
                        ? `<img class="rnle-poster" src="${_escapeHtml(cachedPoster)}" alt="" loading="lazy">`
                        : `<span class="rnle-poster-ph" style="font-size:20px;opacity:.72;">🎬</span>`;
                } else if (item.mediaType === 'image') {
                    thumbMedia = `<img src="${_escapeHtml(_toPlayableMediaUrl(item.path))}" alt="${_escapeHtml(item.name)}" loading="lazy">`;
                } else {
                    thumbMedia = `<span style="font-size:22px;">🎵</span>`;
                }
                return `
                  <div class="rnle-card" draggable="true" data-path="${_escapeHtml(item.path)}" title="${_escapeHtml(item.name)}&#10;悬停并左右滑鼠实时预览 · 双击打开监视器 · 拖入时间线即可剪辑">
                    <div class="rnle-thumb">
                      ${thumbMedia}
                      <span class="rnle-badge-dur">${item.mediaType === 'image' ? 'IMG' : _formatDuration(item.duration)}</span>
                      <div class="rnle-scrub-bar"><div class="rnle-scrub-fill"></div></div>
                      <div class="rnle-card-actions">
                        <button type="button" class="rnle-card-btn rnle-act-insert" title="插入到当前播放头">＋插</button>
                        <button type="button" class="rnle-card-btn rnle-act-monitor" title="打开源监视器">🔍</button>
                      </div>
                    </div>
                    <div class="rnle-meta">${_escapeHtml(item.name)}</div>
                  </div>
                `;
            }).join('');
            const moreBtnHtml = remainingCount > 0
                ? `<button type="button" id="rnle-load-more-btn" style="grid-column:1 / -1;padding:6px 10px;border-radius:6px;border:1px dashed rgba(56,189,248,0.45);background:rgba(15,23,42,0.85);color:#7dd3fc;font-size:11px;cursor:pointer;">显示更多 (${remainingCount} 个未展开)</button>`
                : '';
            gridBox.innerHTML = cardsHtml + moreBtnHtml;
        } else {
            gridBox.innerHTML = `<div style="grid-column:1 / -1;padding:22px 10px;text-align:center;color:#64748b;font-size:11px;line-height:1.6;">
                暂未加载任何素材<br>点击上方「导入」或直接拖入本地文件夹
               </div>`;
        }

        gridBox.querySelector('#rnle-load-more-btn')?.addEventListener('click', () => {
            _state.pageLimit += PAGE_SIZE;
            renderMediaPool();
        });

        const itemMap = new Map(visibleItems.map(i => [i.path, i]));
        gridBox.querySelectorAll('.rnle-card').forEach(card => {
            const item = itemMap.get(card.dataset.path);
            if (!item) return;

            card.addEventListener('dragstart', (ev) => {
                _stopHoverScrub();
                if (!ev.dataTransfer) return;
                ev.dataTransfer.effectAllowed = 'copy';
                ev.dataTransfer.setData(DROP_PAYLOAD_MIME, JSON.stringify({
                    sourcePath: item.path,
                    mediaType: item.mediaType,
                    duration: item.duration,
                    inPoint: 0,
                    outPoint: 0,
                    label: item.name,
                }));
                ev.dataTransfer.setData('text/plain', item.path);
            });

            if (item.mediaType === 'video') {
                const scrubFill = card.querySelector('.rnle-scrub-fill');
                let scrubRaf = 0;
                card.addEventListener('mouseenter', () => {
                    _startHoverScrub(card, item);
                });
                card.addEventListener('mouseleave', () => {
                    if (scrubRaf) { cancelAnimationFrame(scrubRaf); scrubRaf = 0; }
                    if (scrubFill) scrubFill.style.width = '0%';
                    if (_state._hoverCard === card) _stopHoverScrub();
                });
                card.addEventListener('mousemove', (ev) => {
                    if (_state._hoverCard !== card) _startHoverScrub(card, item);
                    const hv = _state._hoverVideo;
                    const dur = Number(hv?.duration || item.duration) || 0;
                    if (!hv || dur <= 0) return;
                    const rect = card.getBoundingClientRect();
                    const frac = Math.max(0, Math.min(0.99, (ev.clientX - rect.left) / Math.max(1, rect.width)));
                    if (scrubFill) scrubFill.style.width = `${(frac * 100).toFixed(1)}%`;
                    if (scrubRaf) return;
                    scrubRaf = requestAnimationFrame(() => {
                        scrubRaf = 0;
                        if (_state._hoverCard === card && _state._hoverVideo) {
                            try { _state._hoverVideo.currentTime = frac * dur; } catch (_) {}
                        }
                    });
                });
            }

            card.addEventListener('dblclick', () => openSourceMonitor(item));
            card.querySelector('.rnle-act-monitor')?.addEventListener('click', (ev) => {
                ev.stopPropagation();
                openSourceMonitor(item);
            });
            card.querySelector('.rnle-act-insert')?.addEventListener('click', (ev) => {
                ev.stopPropagation();
                const task = typeof global._getSelectedTask === 'function' ? global._getSelectedTask() : null;
                if (!task) {
                    if (typeof global.showToast === 'function') global.showToast('请先在左侧选择一条任务', 'warning');
                    return;
                }
                if (item.mediaType === 'audio') {
                    if (typeof global.showToast === 'function') global.showToast('音频请通过配乐/配音栏替换，视频与图片可直接插入时间线', 'info');
                    return;
                }
                const playhead = Number(global._reelsState?.timelineEditor?._playheadPos) || 0;
                const res = insertMediaToTask(task, {
                    sourcePath: item.path,
                    mediaType: item.mediaType,
                    duration: item.duration,
                    label: item.name,
                }, {
                    targetMode: _state.dropMode,
                    timeSec: playhead,
                });
                if (res) {
                    _syncUIState(true);
                    if (typeof global.showToast === 'function') {
                        global.showToast(
                            _state.dropMode === 'bg_seq'
                                ? `🎬 已追加「${item.name}」到主背景顺序拼接`
                                : `＋ 已将「${item.name}」插入当前播放头 (${playhead.toFixed(1)}s)`,
                            'success'
                        );
                    }
                }
            });
        });

        // 仅后台串行队列为当前页生成轻量缩略图 + 时长，彻底避免几十路视频同时解码卡死界面
        _enqueueVisibleThumbs(visibleItems);
        _probeItemDurations(visibleItems, _state._poolGeneration);
    }

    // ═══════════════════════════════════════════════
    // 编辑模式切换 & 时间线集成
    // ═══════════════════════════════════════════════

    function _expandTimelineBar(expand = true) {
        const header = document.querySelector('.reels-timeline-header');
        const body = document.querySelector('.reels-timeline-body');
        if (header) header.classList.toggle('collapsed', !expand);
        if (body) body.classList.toggle('collapsed', !expand);
        const editor = global._reelsState?.timelineEditor;
        if (editor && expand) {
            setTimeout(() => {
                editor._autoAdjustContainerHeight?.();
                editor._resize?.();
            }, 30);
        }
    }

    function enterEditMode(taskIdx = null, options = {}) {
        _injectStylesOnce();
        if (options.closeBatchTable && typeof global.closeReelsBatchTable === 'function') {
            global.closeReelsBatchTable();
        } else if (options.closeBatchTable) {
            const modal = document.getElementById('rbt-modal');
            if (modal && modal.style.display !== 'none' && typeof global.toggleReelsBatchTable === 'function') {
                global.toggleReelsBatchTable();
            }
        }
        if (taskIdx !== null && taskIdx !== undefined && Number.isFinite(Number(taskIdx)) && Number(taskIdx) >= 0) {
            if (typeof global.reelsSelectTask === 'function') {
                global.reelsSelectTask(Number(taskIdx));
            }
        }
        _state.editMode = true;
        _state.poolOpen = true;
        if (typeof document !== 'undefined' && document.body) {
            document.body.classList.add('reels-nle-edit-mode');
        }
        renderMediaPool();
        _expandTimelineBar(true);
        bindPreviewContextMenu();

        if (typeof global.showToast === 'function') {
            global.showToast('✂️ 已进入视频编辑模式：可拖入文件夹到素材池，拖片上时间线，按 S 切分 / Del 删除', 'info', 4500);
        }
    }

    function exitEditMode() {
        _state.editMode = false;
        _state.poolOpen = false;
        if (typeof document !== 'undefined' && document.body) {
            document.body.classList.remove('reels-nle-edit-mode');
        }
        renderMediaPool();
    }

    function toggleEditMode(taskIdx = null) {
        if (_state.editMode) exitEditMode();
        else enterEditMode(taskIdx);
    }

    function toggleMediaPool() {
        _state.poolOpen = !_state.poolOpen;
        if (_state.poolOpen) _expandTimelineBar(true);
        renderMediaPool();
    }

    function setDropMode(mode) {
        _state.dropMode = mode === 'bg_seq' ? 'bg_seq' : 'insert';
    }

    function handleTimelineExternalDrop(dropInfo) {
        const task = typeof global._getSelectedTask === 'function' ? global._getSelectedTask() : null;
        if (!task || !dropInfo) return false;
        const dt = dropInfo.event?.dataTransfer;
        let payload = parseMediaDropPayload(dt);

        if (!payload && dt) {
            const droppedPaths = global.electronAPI?.consumeDroppedFilePaths?.() || [];
            const fileList = Array.from(dt.files || []);
            const pathCandidate = droppedPaths[0] || fileList[0]?.path || (typeof global.getFileNativePath === 'function' && fileList[0] ? global.getFileNativePath(fileList[0]) : '');
            if (pathCandidate) {
                if (global.electronAPI?.isDirectory?.(pathCandidate)) {
                    enterEditMode();
                    addFoldersAndFilesToPool({ folders: [pathCandidate] });
                    return true;
                }
                const mediaType = classifyMediaPath(pathCandidate);
                if (mediaType) {
                    payload = {
                        sourcePath: pathCandidate,
                        mediaType,
                        duration: 0,
                        inPoint: 0,
                        outPoint: 0,
                        label: _baseName(pathCandidate),
                    };
                }
            }
        }
        if (!payload) return false;

        const targetMode = dropInfo.trackRole === 'background' ? 'bg_seq' : _state.dropMode;
        const res = insertMediaToTask(task, payload, {
            targetMode,
            timeSec: dropInfo.timeSec || 0,
        });
        if (!res) return false;

        _syncUIState(true);
        // 异步校准精准时长
        if (payload.duration <= 0 && payload.mediaType === 'video' && global.electronAPI?.getMediaDuration) {
            global.electronAPI.getMediaDuration(payload.sourcePath).then(dur => {
                if (res.mode === 'insert' && res.clip && Number(dur) > 0.1) {
                    res.clip.sourceDuration = Number(dur);
                    if (!payload.outPoint) res.clip.duration = Number(dur);
                    _syncUIState(true);
                }
            }).catch(() => {});
        }
        if (typeof global.showToast === 'function') {
            global.showToast(
                targetMode === 'bg_seq'
                    ? `🎬 已将「${payload.label}」追加到主背景顺序拼接`
                    : `🎞️ 已将「${payload.label}」放到 ${(dropInfo.timeSec || 0).toFixed(1)}s 插片轨`,
                'success'
            );
        }
        return true;
    }

    function handleTimelineClipSplit(trackIdx, clipIdx, clip, timeSec) {
        const task = typeof global._getSelectedTask === 'function' ? global._getSelectedTask() : null;
        if (!task || !clip) return false;
        const role = clip._timelineRole || '';
        if (role !== 'insert_video' && role !== 'background') return false;
        const res = splitVideoClipInTask(task, clip, timeSec);
        if (!res) {
            if (typeof global.showToast === 'function') {
                global.showToast('请将播放头/切刀定位在片段中间（距起止点 > 0.05s）再分割', 'warning');
            }
            return true;
        }
        _syncUIState(true);
        return true;
    }

    function handleTimelineClipDelete(trackIdx, clipIdx, clip, options = {}) {
        const task = typeof global._getSelectedTask === 'function' ? global._getSelectedTask() : null;
        if (!task || !clip) return false;
        const role = clip._timelineRole || '';
        if (role !== 'insert_video' && role !== 'background') return false;
        const res = deleteVideoClipInTask(task, clip, options);
        if (!res) {
            if (role === 'background' && typeof global.showToast === 'function') {
                global.showToast('主背景至少需要保留 1 个视频片段；如需拆出删减请使用「复制到插片轨自由剪辑」', 'warning');
            }
            return true;
        }
        _syncUIState(true);
        return true;
    }

    function buildTimelineClipContextMenuItems(trackIdx, clipIdx, clip) {
        const task = typeof global._getSelectedTask === 'function' ? global._getSelectedTask() : null;
        if (!task || !clip) return [];
        const role = clip._timelineRole || '';
        const editor = global._reelsState?.timelineEditor;
        const items = [];

        if (role === 'insert_video' || role === 'background') {
            items.push({
                icon: '✂️',
                text: '在播放头处分割此视频 (Split)',
                shortcut: 'S',
                action: () => {
                    const t = Number(editor?._playheadPos) || ((clip.start + clip.end) / 2);
                    const splitPoint = (t > clip.start + 0.05 && t < clip.end - 0.05) ? t : (clip.start + clip.end) / 2;
                    handleTimelineClipSplit(trackIdx, clipIdx, clip, splitPoint);
                },
            });
        }

        if (role === 'background') {
            items.push({
                icon: '🎞️',
                text: '复制片段到「插片轨」自由切分/变速',
                action: () => {
                    const added = sendBackgroundClipToInsertTrack(task, clip);
                    if (added) {
                        _syncUIState(true);
                        if (typeof global.showToast === 'function') {
                            global.showToast('🎞️ 已复制到插片轨，可在上方轨道独立切分/删段/变速导出', 'success');
                        }
                    }
                },
            });
        }

        if (role === 'insert_video') {
            const ins = (task.insertClips || []).find(v => v && v.id === clip._extra?.insertId);
            const curMuted = !ins || ins.audioMode === 'keep-main';
            items.push({
                icon: curMuted ? '🔊' : '🔇',
                text: curMuted ? '开启原声混音 (Mix)' : '设为静音插片 (保持主配音)',
                action: () => {
                    updateInsertClipPropsInTask(task, clip, { audioMode: curMuted ? 'mix' : 'keep-main' });
                    _syncUIState(true);
                },
            });
            items.push({
                icon: '📋',
                text: '在尾部复制一份此片段',
                action: () => {
                    duplicateInsertClipInTask(task, clip);
                    _syncUIState(true);
                },
            });
            items.push({
                icon: '⚡',
                text: `倍速切换 (${ins?.speed || 1}x → ${(Number(ins?.speed) || 1) >= 1.5 ? '1x' : '1.5x'})`,
                action: () => {
                    const nextSpeed = (Number(ins?.speed) || 1) >= 1.5 ? 1 : 1.5;
                    updateInsertClipPropsInTask(task, clip, { speed: nextSpeed });
                    _syncUIState(true);
                },
            });
            items.push({
                icon: '🌊',
                text: '波纹删除此片段 (后片自动前移)',
                shortcut: 'Shift+Del',
                danger: true,
                action: () => {
                    handleTimelineClipDelete(trackIdx, clipIdx, clip, { ripple: true });
                },
            });
        }

        return items;
    }

    function deleteSelectedClipsFromToolbar() {
        const editor = global._reelsState?.timelineEditor;
        if (!editor) return;
        const selected = editor._selectedClipRefs?.() || [];
        if (!selected.length) {
            if (typeof global.showToast === 'function') global.showToast('请先在时间线上点击选中要删除的片段', 'warning');
            return;
        }
        editor._deleteSelectedClips({ ripple: false });
    }

    function bindPreviewContextMenu() {
        if (typeof document === 'undefined' || _state._boundPreviewCtx) return;
        const vp = document.getElementById('reels-preview-viewport');
        if (!vp) return;
        _state._boundPreviewCtx = true;
        vp.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            const old = document.getElementById('reels-preview-ctx-menu');
            if (old) old.remove();
            const menu = document.createElement('div');
            menu.id = 'reels-preview-ctx-menu';
            Object.assign(menu.style, {
                position: 'fixed',
                left: `${Math.min(window.innerWidth - 220, e.clientX)}px`,
                top: `${Math.min(window.innerHeight - 170, e.clientY)}px`,
                zIndex: '999999',
                background: 'rgba(18, 22, 34, 0.96)',
                backdropFilter: 'blur(12px)',
                border: '1px solid rgba(56, 189, 248, 0.28)',
                borderRadius: '8px',
                padding: '6px',
                boxShadow: '0 12px 28px rgba(0, 0, 0, 0.65)',
                color: '#e2e8f0',
                fontSize: '12px',
                minWidth: '210px',
            });

            const editor = global._reelsState?.timelineEditor;
            const rows = [
                {
                    icon: _state.editMode ? '✅' : '✂️',
                    text: _state.editMode ? '退出视频编辑模式' : '进入视频编辑模式 (素材池+时间线)',
                    action: () => toggleEditMode(),
                },
                {
                    icon: '🎞️',
                    text: _state.poolOpen ? '收起素材预览池' : '打开素材预览池（支持拖入文件夹）',
                    action: () => toggleMediaPool(),
                },
                {
                    icon: '✂️',
                    text: '在当前播放头分割视频 (S)',
                    action: () => {
                        if (editor && typeof editor._splitClipAtPlayhead === 'function') {
                            const ok = editor._splitClipAtPlayhead();
                            if (!ok && typeof global.showToast === 'function') {
                                global.showToast('当前播放头位置未检测到可分割的视频片段（或离端点太近）', 'warning');
                            }
                        }
                    },
                },
            ];
            rows.forEach(item => {
                const btn = document.createElement('div');
                Object.assign(btn.style, {
                    display: 'flex',
                    alignItems: 'center',
                    gap: '7px',
                    padding: '6px 10px',
                    borderRadius: '5px',
                    cursor: 'pointer',
                });
                btn.innerHTML = `<span>${item.icon}</span><span>${_escapeHtml(item.text)}</span>`;
                btn.onmouseenter = () => { btn.style.background = 'rgba(56, 189, 248, 0.16)'; };
                btn.onmouseleave = () => { btn.style.background = 'transparent'; };
                btn.onclick = (ev) => {
                    ev.stopPropagation();
                    menu.remove();
                    item.action();
                };
                menu.appendChild(btn);
            });
            document.body.appendChild(menu);
            const cleanup = (ev) => {
                if (!menu.contains(ev.target)) {
                    menu.remove();
                    document.removeEventListener('mousedown', cleanup, true);
                }
            };
            setTimeout(() => document.addEventListener('mousedown', cleanup, true), 10);
        });
    }

    const api = {
        classifyMediaPath,
        parseMediaDropPayload,
        insertMediaToTask,
        splitVideoClipInTask,
        deleteVideoClipInTask,
        duplicateInsertClipInTask,
        updateInsertClipPropsInTask,
        sendBackgroundClipToInsertTrack,
        enterEditMode,
        exitEditMode,
        toggleEditMode,
        toggleMediaPool,
        setDropMode,
        pickFolderForPool,
        addFoldersAndFilesToPool,
        renderMediaPool,
        openSourceMonitor,
        handleTimelineExternalDrop,
        handleTimelineClipSplit,
        handleTimelineClipDelete,
        buildTimelineClipContextMenuItems,
        deleteSelectedClipsFromToolbar,
        bindPreviewContextMenu,
        getState: () => _state,
    };

    if (typeof global !== 'undefined') {
        global.ReelsNLEEditor = api;
        if (typeof document !== 'undefined') {
            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', () => bindPreviewContextMenu());
            } else {
                bindPreviewContextMenu();
            }
        }
    }
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof window !== 'undefined' ? window : globalThis);
