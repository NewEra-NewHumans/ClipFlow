/**
 * reels-wysiwyg-export.js — WYSIWYG 混合导出引擎
 *
 * 混合架构：
 *   1. FFmpeg 处理背景视频（循环+淡入淡出+缩放+音频混合）→ 临时背景视频
 *   2. FFmpeg 提取背景帧序列 → JPEG 文件
 *   3. Canvas 逐帧渲染：背景帧 + 全局蒙版 + 字幕（与预览完全相同的 renderer）
 *   4. 合成帧 → JPEG pipe → FFmpeg 编码 → 临时纯视频
 *   5. Web Audio OfflineAudioContext 离线渲染音频（含混响+立体声）→ WAV
 *   6. FFmpeg 简单合并视频 + 预渲染音频 → 最终输出
 *
 * 音频效果完全使用 Web Audio API 渲染，确保导出与预览 100% 一致。
 */

/**
 * Canvas → Raw RGBA Uint8Array（零压缩，专业级画质）
 * getImageData 每次已创建独立像素快照，两种模式都可直接交给 IPC。
 */
function _canvasToRawRGBA(canvas, transferable = false, cachedCtx = null) {
    const ctx = cachedCtx || canvas.getContext('2d', { willReadFrequently: true });
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return imageData.data.buffer;
}

function _createFramePipeline(sessionId, batchSize = 3, options = {}) {
    if (!window.ReelsFramePipeline?.create) throw new Error('ACK 帧流水线模块未加载');
    return window.ReelsFramePipeline.create(sessionId, batchSize, options);
}

/**
 * 加载图片为 Image 对象 (返回 Promise)
 */
function _loadImage(src) {
    return new Promise((resolve, reject) => {
        let normSrc = src;
        const isRemoteOrBrowserUrl = /^(local-media:|https?:|blob:|data:)/i.test(String(normSrc || ''));
        if (normSrc && typeof normSrc === 'string' && !isRemoteOrBrowserUrl
            && window.electronAPI && typeof window.electronAPI.toFileUrl === 'function') {
            normSrc = window.electronAPI.toFileUrl(normSrc);
        }
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error(`图片加载失败: ${normSrc}`));
        img.src = normSrc;
    });
}

async function _refreshExportOverlayFrame(ov, src) {
    if (ov._currentFramePath === src && ov._currentFrameImage) return;
    const canCacheCycle = ov._frameCycleDuration > 0 && (ov._frameCount || 0) > 0 && (ov._frameCount || 0) <= 120;
    if (canCacheCycle) {
        if (!ov._frameImageCache) ov._frameImageCache = new Map();
        const cachedImg = ov._frameImageCache.get(src);
        if (cachedImg) {
            ov._currentFrameImage = cachedImg;
            ov._currentFramePath = src;
            return;
        }
    }
    const previous = ov._currentFrameImage;
    const previousWasCached = canCacheCycle && ov._frameImageCache && ov._currentFramePath && ov._frameImageCache.has(ov._currentFramePath);
    try {
        const img = await _loadImage(src);
        ov._currentFrameImage = img;
        ov._currentFramePath = src;
        if (canCacheCycle && ov._frameImageCache) {
            ov._frameImageCache.set(src, img);
        }
    } catch (_) {
        ov._currentFrameImage = null;
        delete ov._currentFramePath;
    } finally {
        if (!previousWasCached && previous && previous !== ov._currentFrameImage) previous.src = '';
    }
}

function _releaseExportOverlayFrame(ov, clearCycleCache = false) {
    const isCached = ov._frameImageCache && ov._currentFramePath && ov._frameImageCache.has(ov._currentFramePath);
    if (ov._currentFrameImage && (!isCached || clearCycleCache)) ov._currentFrameImage.src = '';
    delete ov._currentFrameImage;
    delete ov._currentFramePath;
    if (clearCycleCache && ov._frameImageCache) {
        for (const img of ov._frameImageCache.values()) {
            if (img) img.src = '';
        }
        ov._frameImageCache.clear();
        delete ov._frameImageCache;
    }
    if (clearCycleCache && ov._featherCanvas) {
        if (typeof HTMLCanvasElement !== 'undefined' && ov._featherCanvas instanceof HTMLCanvasElement) {
            ov._featherCanvas.width = 0;
            ov._featherCanvas.height = 0;
        } else {
            ov._featherCanvas.width = 1;
            ov._featherCanvas.height = 1;
        }
        delete ov._featherCanvas;
    }
}

function _normalizeOverlayLocalPath(filePath) {
    if (!filePath || typeof filePath !== 'string') return '';
    let s = filePath;
    if (/^local-media:\/\//i.test(s)) {
        s = s.replace(/^local-media:\/\//i, '');
    } else if (/^file:\/\//i.test(s)) {
        try {
            const u = new URL(s);
            s = u.pathname || s.replace(/^file:\/\//i, '');
        } catch (_) {
            s = s.replace(/^file:\/\//i, '');
        }
    }
    try { s = decodeURIComponent(s); } catch (_) { }
    if (/^\/[A-Za-z]:[\\/]/.test(s)) s = s.slice(1);
    return s;
}

function _overlayPathBaseName(filePath) {
    const s = _normalizeOverlayLocalPath(filePath || '');
    return (s.replace(/\\/g, '/').split('/').pop() || '').trim();
}

function _overlayPathDirName(filePath) {
    const s = _normalizeOverlayLocalPath(filePath || '').replace(/\\/g, '/');
    const idx = s.lastIndexOf('/');
    return idx > 0 ? s.slice(0, idx) : '';
}

async function _overlayLocalPathExists(filePath) {
    const p = _normalizeOverlayLocalPath(filePath);
    if (!p || /^blob:/i.test(p)) return false;
    if (window.electronAPI && typeof window.electronAPI.checkFilesExist === 'function') {
        try {
            const map = await window.electronAPI.checkFilesExist([p]);
            return !!map[p];
        } catch (_) { }
    }
    return false;
}

function _collectOverlaySearchDirs(taskOverlays) {
    const dirs = [];
    const add = (dir) => {
        if (!dir || typeof dir !== 'string') return;
        const d = _normalizeOverlayLocalPath(dir).replace(/[\\/]+$/, '');
        if (d && !/^blob:/i.test(d) && !dirs.includes(d)) dirs.push(d);
    };

    try { add(localStorage.getItem('videokit_overlay_lib_path') || ''); } catch (_) { }

    try {
        const tabs = (typeof _batchTableState !== 'undefined' && _batchTableState?.tabs) ? _batchTableState.tabs : [];
        for (const tab of tabs) add(tab?.materialDir || '');
    } catch (_) { }

    try {
        const activeTab = (typeof _getActiveTab === 'function') ? _getActiveTab() : null;
        add(activeTab?.materialDir || '');
    } catch (_) { }

    const tasks = window._reelsState?.tasks || [];
    for (const task of tasks) {
        add(_overlayPathDirName(task?.bgPath || task?.videoPath || ''));
        add(_overlayPathDirName(task?.audioPath || ''));
        add(_overlayPathDirName(task?.bgmPath || ''));
        add(_overlayPathDirName(task?.contentVideoPath || ''));
        for (const ov of (task?.overlays || [])) add(_overlayPathDirName(ov?.content || ''));
    }

    for (const ov of (taskOverlays || [])) add(_overlayPathDirName(ov?.content || ''));
    return dirs;
}

function _cloneOverlaysForWysiwygExport(overlays) {
    if (!Array.isArray(overlays)) return overlays;
    const runtimeKeys = new Set([
        '_allOverlays',
        '_cachedUrl',
        '_currentFrameImage',
        '_exportImage',
        '_dirty',
        '_exportDuration',
        '_exporting',
        '_fcpxml_generating',
        '_flipper_drawing',
        '_frameCount',
        '_frameCycleDuration',
        '_currentFramePath',
        '_framesDir',
        '_imageEl',
        '_img',
        '_imgLoaded',
        '_original_body_text',
        '_original_footer_text',
        '_original_title_text',
        '_previewAtEnd',
        '_renderedH',
        '_renderedW',
        '_renderedX',
        '_renderedY',
        '_scrollBodyCurX',
        '_scrollBodyFirstLineY',
        '_scrollBodyLineHeight',
        '_selected',
        '_sideBySideCacheOwner',
        '_videoEl',
    ]);
    try {
        return JSON.parse(JSON.stringify(overlays, (key, value) => {
            if (runtimeKeys.has(key)) return undefined;
            if (key && key.startsWith('_') && key !== '_templateName') return undefined;
            if (typeof Element !== 'undefined' && value instanceof Element) return undefined;
            if (typeof HTMLCanvasElement !== 'undefined' && value instanceof HTMLCanvasElement) return undefined;
            if (typeof HTMLImageElement !== 'undefined' && value instanceof HTMLImageElement) return undefined;
            if (typeof HTMLVideoElement !== 'undefined' && value instanceof HTMLVideoElement) return undefined;
            return value;
        }));
    } catch (e) {
        console.warn('[WYSIWYG] clone overlays failed, falling back to shallow copies:', e);
        return overlays.map(ov => ov && typeof ov === 'object' ? { ...ov } : ov);
    }
}

function _formatMissingOverlayError(label, mediaPath, rawValue, emptyHint) {
    if (!mediaPath || /^blob:/i.test(mediaPath)) {
        return `覆层「${label}」${emptyHint}：${rawValue || '(空)'}`;
    }
    return `覆层「${label}」指向的本地文件不存在（${mediaPath}），可能来自其他电脑工程或已被移动/删除；请在右侧「媒体(图/视/动图)」面板点击「📁 重选 / 替换素材」，在批量表点击「🔍 查找素材」，或在覆层列表点击 🙈 禁用 / ✕ 删除该图层后再导出。`;
}

const _BUILTIN_GIF_FILENAMES = new Set([
    'white_dove_envelope_flyin_realistic.gif',
    'white_dove_pure_flyin_realistic.gif',
    'white_dove_envelope_hover_loop.gif',
    'white_dove_pure_hover_loop.gif',
]);

async function _resolveMissingOverlayPath(ov, taskOverlays, log) {
    const opath = _normalizeOverlayLocalPath(ov?.content || '');
    if (await _overlayLocalPathExists(opath)) return opath;
    const baseName = _overlayPathBaseName(opath || ov?.content || '');
    if (baseName && _BUILTIN_GIF_FILENAMES.has(baseName) && typeof window !== 'undefined' && window.electronAPI?.resolveAssetUrl) {
        const resolvedUrl = window.electronAPI.resolveAssetUrl(`gifs/${baseName}`);
        const resolvedLocal = _normalizeOverlayLocalPath(resolvedUrl);
        if (resolvedLocal && await _overlayLocalPathExists(resolvedLocal)) return resolvedLocal;
    }
    // 导出时禁止在其他任务/素材目录中按文件名猜测。不同任务很容易都有
    // overlay.mp4、logo.png 等同名文件，旧逻辑取第一个搜索结果会生成内容
    // 完整但绑定错误的成片。素材丢失应明确失败，由用户重新关联。
    if (log) log(`覆层素材路径无效，停止自动同名搜索: ${ov?.name || ov?.content || '(空)'}`);
    return opath;
}

/**
 * AudioBuffer → WAV (PCM 16-bit) ArrayBuffer
 */
function _audioBufferToWav(buffer, maxSamples) {
    const numChannels = buffer.numberOfChannels;
    const sampleRate = buffer.sampleRate;
    const bitsPerSample = 16;
    const bytesPerSample = bitsPerSample / 8;
    const blockAlign = numChannels * bytesPerSample;
    const numSamples = maxSamples ? Math.min(maxSamples, buffer.length) : buffer.length;
    const dataSize = numSamples * blockAlign;
    const headerSize = 44;
    const totalSize = headerSize + dataSize;

    const wav = new ArrayBuffer(totalSize);
    const view = new DataView(wav);

    const writeStr = (offset, str) => {
        for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    };
    writeStr(0, 'RIFF');
    view.setUint32(4, totalSize - 8, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * blockAlign, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, bitsPerSample, true);
    writeStr(36, 'data');
    view.setUint32(40, dataSize, true);

    const channels = [];
    for (let ch = 0; ch < numChannels; ch++) {
        channels.push(buffer.getChannelData(ch));
    }

    let offset = headerSize;
    for (let i = 0; i < numSamples; i++) {
        for (let ch = 0; ch < numChannels; ch++) {
            let sample = channels[ch][i];
            sample = Math.max(-1, Math.min(1, sample));
            const int16 = sample < 0 ? sample * 0x8000 : sample * 0x7FFF;
            view.setInt16(offset, int16, true);
            offset += bytesPerSample;
        }
    }

    return wav;
}

function _parseCropString(cropStr) {
    let cropX = 0, cropY = 0, cropW = 1, cropH = 1;
    if (cropStr && typeof cropStr === 'string' && cropStr.trim() !== '') {
        const parts = cropStr.split(',').map(p => parseFloat(p.trim()));
        if (parts.length === 4 && parts.every(p => !isNaN(p))) {
            cropX = Math.max(0, Math.min(100, parts[0])) / 100;
            cropY = Math.max(0, Math.min(100, parts[1])) / 100;
            cropW = Math.max(1, Math.min(100, parts[2])) / 100;
            cropH = Math.max(1, Math.min(100, parts[3])) / 100;
        }
    }
    return { cropX, cropY, cropW, cropH };
}

function _drawImageFlipped(ctx, img, arg1, arg2, arg3, arg4, arg5, arg6, arg7, arg8, flipH, flipV) {
    if (!flipH && !flipV) {
        if (arg5 !== undefined) {
            ctx.drawImage(img, arg1, arg2, arg3, arg4, arg5, arg6, arg7, arg8);
        } else if (arg3 !== undefined) {
            ctx.drawImage(img, arg1, arg2, arg3, arg4);
        } else {
            ctx.drawImage(img, arg1, arg2);
        }
        return;
    }
    
    ctx.save();
    let dx, dy, dw, dh;
    if (arg5 !== undefined) {
        // 9 arguments: img, sx, sy, sw, sh, dx, dy, dw, dh
        dx = arg5; dy = arg6; dw = arg7; dh = arg8;
        ctx.translate(dx + dw / 2, dy + dh / 2);
        ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
        ctx.drawImage(img, arg1, arg2, arg3, arg4, -dw / 2, -dh / 2, dw, dh);
    } else if (arg3 !== undefined) {
        // 5 arguments: img, dx, dy, dw, dh
        dx = arg1; dy = arg2; dw = arg3; dh = arg4;
        ctx.translate(dx + dw / 2, dy + dh / 2);
        ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
        ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
    } else {
        // 3 arguments: img, dx, dy
        dx = arg1; dy = arg2; dw = img.naturalWidth || img.width || 0; dh = img.naturalHeight || img.height || 0;
        ctx.translate(dx + dw / 2, dy + dh / 2);
        ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
        ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
    }
    ctx.restore();
}

function _drawCroppedVideoCover(ctx, videoEl, cropX, cropY, cropW, cropH, targetW, targetH, scalePct, offsetX = 0, offsetY = 0, flipH = false, flipV = false, rotation = 0) {
    if (!ctx || !videoEl || !(targetW > 0) || !(targetH > 0)) return;
    const srcW = videoEl.videoWidth || videoEl.naturalWidth || targetW;
    const srcH = videoEl.videoHeight || videoEl.naturalHeight || targetH;
    if (!(srcW > 0) || !(srcH > 0)) {
        _drawImageFlipped(ctx, videoEl, 0, 0, targetW, targetH, undefined, undefined, undefined, undefined, flipH, flipV);
        return;
    }
    const sx = srcW * cropX;
    const sy = srcH * cropY;
    const sWidth = srcW * cropW;
    const sHeight = srcH * cropH;

    const userScale = (scalePct || 100) / 100;
    let scale = Math.max(targetW / sWidth, targetH / sHeight) * userScale;
    // A quarter-turn swaps the drawn bounds.  Increase the scale enough to
    // keep the canvas filled, matching the interactive preview behaviour.
    const radians = Math.abs((Number(rotation) || 0) % 180) * Math.PI / 180;
    const preRotateW = sWidth * scale;
    const preRotateH = sHeight * scale;
    scale *= Math.max(1,
        targetW / (Math.abs(preRotateW * Math.cos(radians)) + Math.abs(preRotateH * Math.sin(radians))),
        targetH / (Math.abs(preRotateW * Math.sin(radians)) + Math.abs(preRotateH * Math.cos(radians))));
    const drawW = sWidth * scale;
    const drawH = sHeight * scale;
    const maxShiftX = Math.abs(targetW - drawW) / 2;
    const maxShiftY = Math.abs(targetH - drawH) / 2;
    const drawX = (targetW - drawW) / 2 + maxShiftX * (offsetX / 100);
    const drawY = (targetH - drawH) / 2 + maxShiftY * (offsetY / 100);
    if (!rotation) {
        _drawImageFlipped(ctx, videoEl, sx, sy, sWidth, sHeight, drawX, drawY, drawW, drawH, flipH, flipV);
        return;
    }
    ctx.save();
    ctx.translate(targetW / 2, targetH / 2);
    ctx.rotate((Number(rotation) || 0) * Math.PI / 180);
    ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
    ctx.drawImage(videoEl, sx, sy, sWidth, sHeight, -drawW / 2 + (drawX + drawW / 2 - targetW / 2), -drawH / 2 + (drawY + drawH / 2 - targetH / 2), drawW, drawH);
    ctx.restore();
}


/**
 * WYSIWYG 导出一个 Reel 任务（外层统一负责 GPU->CPU 与 Fast Alpha->标准抽帧自动容错降级，
 * 确保阶段 1/2 编码器初始化失败或阶段 3/4 运行期编码失败都能自动回退重试）
 */
async function reelsWysiwygExport(params) {
    try {
        return await _reelsWysiwygExportAttempt(params);
    } catch (e) {
        if (e && e.message === '__CANCELLED__') {
            return { cancelled: true };
        }
        const isCancelled = params && typeof params.isCancelled === 'function' ? params.isCancelled : null;
        if (isCancelled && isCancelled()) {
            return { cancelled: true };
        }
        const log = (params && typeof params.onLog === 'function') ? params.onLog : ((m) => console.log('[WYSIWYG]', m));
        const errText = (e && e.message) ? e.message : String(e);
        const looksLikeGpuFailure = /\b(nvenc|amf|qsv|videotoolbox|cuda|dx11|d3d11|opencl)\b|gpu|硬件编码|硬件加速|session limit|incompatible client/i.test(errText);
        if (params?.useGPU && !params._gpuFallbackRetried && looksLikeGpuFailure) {
            log(`⚠️ 硬件 GPU 编码遇到兼容性问题 (${errText})，正在自动回退为 CPU 稳定编码重试...`);
            return await reelsWysiwygExport({
                ...params,
                useGPU: false,
                exportEngine: params.exportEngine === 'hardware' ? 'pipeline' : params.exportEngine,
                _gpuFallbackRetried: true,
            });
        }
        if (params?.alphaOverlayBgPath && !params._alphaFallbackRetried) {
            log(`⚠️ Fast Alpha 直通合成遇到源视频时间戳/编码兼容问题 (${errText})，正在自动切换为「标准固定帧率抽帧合成模式」重试...`);
            return await reelsWysiwygExport({
                ...params,
                alphaOverlayBgPath: null,
                _alphaFallbackRetried: true,
            });
        }
        if (params?.useGPU && !params._gpuFallbackRetried) {
            log(`⚠️ 编码阶段异常 (${errText})，正在自动关闭 GPU 加速并用 CPU 稳定编码重试...`);
            return await reelsWysiwygExport({
                ...params,
                useGPU: false,
                exportEngine: params.exportEngine === 'hardware' ? 'precise' : params.exportEngine,
                _gpuFallbackRetried: true,
            });
        }
        throw e;
    }
}

async function _reelsWysiwygExportAttempt(params) {
    params={...params,style:getWritingVisualStyle(params.style)};
    let {
        canvas,
        style,
        segments,
        originalScript = '',
        overlays: taskOverlays,
        watermarks = [],
        cover = null,
        backgroundPath,
        bgMode = 'single',       // 'single' | 'multi'
        bgClipPool = [],         // 多素材池路径列表
        bgClipSettings = {},     // 多素材剪辑设置
        bgMinClipDur = 5,        // 最小卡点时长
        bgMaxClipDur = 7,        // 最大卡点时长
        bgClipOrder = 'random',  // 'random' | 'sequence'
        bgClipSeed = '',         // 随机顺序种子，与预览保持一致
        bgTransition = 'crossfade', // 多素材转场类型
        bgTransDur = 0.5,        // 多素材转场时长(秒)
        showSubtitle = true,
        overlayAboveSubtitle = true,
        voicePath,
        outputPath,
        targetWidth = 1080,
        targetHeight = 1920,
        fps = 30,
        voiceVolume = 1.0,
        bgVolume = 0.1,
        loopFade = true,
        loopFadeDur = 1.0,
        customDuration = 0,  // 自定义输出时长（秒），0 = 自动
        noVoiceDuration = 0, // 无配音任务目标时长（秒），0 = 自动跟随原素材
        noVoiceDurationMode = 'fixed', // 'fixed' = 固定此时长(短循环/长截断) | 'min' = 最少此时长(短循环/长保留)
        expectedDuration = 0,
        alphaBgDuration = 0,
        isAutoEditTask = false,
        bgmPath = '',        // 配乐文件路径
        bgmVolume = 0.3,     // 配乐音量 (0~1)
        bgmStart = 0,        // 配乐素材起点（秒）
        ambientAudioId = '', // 内置环境音预设 ID
        ambientAudioPath = '', // 自定义环境音文件路径
        ambientAudioVolume = 0.3, // 环境音音量 (0~1)
        contentVideoPath = null,
        contentVideoTrimStart = null,
        contentVideoTrimEnd = null,
        contentVideoScale = 100,
        contentVideoX = 'center',
        contentVideoY = 'center',
        contentVideoVolume = 1.0,
        contentVideoCrop = '',
        contentVideoBlurBg = false,
        contentVideoDirectBg = false,
        contentVideoBlur = 40,
        contentVideoBrightness = 60,
        bgScale = 100,       // 背景图片缩放 (50~300%)
        bgX = 0,
        bgY = 0,
        bgRotation = 0,
        bgFlipH = false,
        bgFlipV = false,
        contentVideoFlipH = false,
        contentVideoFlipV = false,
        bgDurScale = 100,    // 背景素材时长缩放 (10~500%)
        audioDurScale = 100,  // 音频素材时长缩放 (10~500%)
        reverbEnabled = false,
        reverbPreset = 'hall',
        reverbMix = 30,
        stereoWidth = 100,
        audioFxTarget = 'all',
        insertAudioClips = [],
        useMemoryDecoder = false,
        useGPU = false,
        crf = 23,
        qualityPreset = 'faster',
        targetBitrateMbps = null,
        maxBitrateMbps = null,
        audioBitrate = null,
        exportEngine = 'precise',
        onProgress,
        onLog,
        isCancelled,
    } = params;

    const isMultiClip = bgMode === 'multi' && Array.isArray(bgClipPool) && bgClipPool.length > 0;
    if (isMultiClip && voicePath && (voicePath === backgroundPath || bgClipPool.includes(voicePath))) {
        voicePath = null;
    }
    taskOverlays = _cloneOverlaysForWysiwygExport(taskOverlays);
    const effectiveInsertAudioClips = Array.isArray(insertAudioClips) ? [...insertAudioClips] : [];
    if (!effectiveInsertAudioClips.some(c => c && c.isIntroAudio) && typeof window !== 'undefined' && window.ReelsIntroAudio?.buildIntroAudioClipForTask) {
        const autoIntroClip = window.ReelsIntroAudio.buildIntroAudioClipForTask({
            overlays: taskOverlays,
            showIntro: params.showIntro !== false,
        });
        if (autoIntroClip) effectiveInsertAudioClips.push(autoIntroClip);
    }

    // ── 多素材诊断日志 ──
    console.log(`[WYSIWYG-EXPORT] bgMode=${bgMode}, bgClipPool=${Array.isArray(bgClipPool) ? bgClipPool.length : 'N/A'}, isMultiClip=${isMultiClip}, backgroundPath=${backgroundPath || '(empty)'}`);
    if (isMultiClip) {
        console.log(`[WYSIWYG-EXPORT] 多素材池:`, bgClipPool);
    }

    if (!canvas) throw new Error('需要提供 canvas');
    if (!backgroundPath && !isMultiClip && !contentVideoBlurBg && !contentVideoDirectBg) throw new Error('缺少背景素材');
    const _toEvenDim = (v, fb) => { const n = Math.round(Number(v) || fb); return Math.max(2, n % 2 === 0 ? n : n + 1); };
    targetWidth = _toEvenDim(targetWidth, 1080);
    targetHeight = _toEvenDim(targetHeight, 1920);
    if (!outputPath) throw new Error('缺少输出路径');
    if (!window.electronAPI || !window.electronAPI.reelsComposeWysiwyg) {
        throw new Error('需要 reelsComposeWysiwyg IPC 接口');
    }

    if (voicePath && !(await _overlayLocalPathExists(voicePath))) {
        throw new Error(`配音文件不存在，请重新选择或生成配音：${voicePath}`);
    }
    if (bgmPath && bgmVolume > 0.001 && !(await _overlayLocalPathExists(bgmPath))) {
        throw new Error(`背景音乐文件不存在，请重新选择：${bgmPath}`);
    }

    // 允许无字幕（纯覆层模式）
    if (!segments) segments = [];

    const log = (msg) => { if (onLog) onLog(msg); console.log(`[WYSIWYG] ${msg}`); };
    const progress = (v) => { if (onProgress) onProgress(v); };

    // 媒体覆层必须使用本任务中保存的确切路径。预览可继续显示内存中的
    // blob/已解码元素，但隐藏导出窗口无法安全复用它们；更不能跨任务按同名
    // 文件猜测，否则会把另一任务的图片/GIF/视频覆层烧进成片。
    const overlayMediaBindings = [];
    for (const ov of (taskOverlays || [])) {
        if (!ov || ov.disabled) continue;
        if (ov.is_phone_cta && ov.cta_mode === 'image' && ov.cta_image_src) {
            const rawCtaSrc = String(ov.cta_image_src || '').trim();
            if (/^data:image\//i.test(rawCtaSrc)) {
                ov._exportImage = await _loadImage(rawCtaSrc);
                overlayMediaBindings.push(`${ov.name || ov.id || '邀约电话图'}=data-url`);
            } else {
                const probeOv = { ...ov, content: rawCtaSrc };
                const resolvedCtaPath = await _resolveMissingOverlayPath(probeOv, taskOverlays, log);
                const finalCtaSrc = (resolvedCtaPath && !/^blob:/i.test(resolvedCtaPath) && (await _overlayLocalPathExists(resolvedCtaPath)))
                    ? resolvedCtaPath
                    : rawCtaSrc;
                ov.cta_image_src = finalCtaSrc;
                ov._exportImage = await _loadImage(finalCtaSrc);
                overlayMediaBindings.push(`${ov.name || ov.id || '邀约电话图'}=${finalCtaSrc}`);
            }
            continue;
        }
        if (ov.type === 'sticker' && ov.sticker_media_path) {
            const rawStkPath = String(ov.sticker_media_path || '').trim();
            const isAnimSticker = ov.sticker_media_kind === 'video' || /\.(mp4|mov|webm|mkv|avi|gif)(\?|#|$)/i.test(rawStkPath);
            const mediaPath = await _resolveMissingOverlayPath({ ...ov, content: rawStkPath }, taskOverlays, log);
            if (!mediaPath || /^blob:/i.test(mediaPath) || !(await _overlayLocalPathExists(mediaPath))) {
                throw new Error(_formatMissingOverlayError(ov.name || ov.id || '自定义贴纸', mediaPath, rawStkPath, '缺少有效本地路径，请重新导入素材后再导出'));
            }
            ov.sticker_media_path = mediaPath;
            if (!isAnimSticker) {
                ov._exportImage = await _loadImage(mediaPath);
            }
            overlayMediaBindings.push(`${ov.name || ov.id || '自定义贴纸'}=${mediaPath}`);
            continue;
        }
        if (!['image', 'video'].includes(ov.type)) continue;
        const mediaPath = await _resolveMissingOverlayPath(ov, taskOverlays, log);
        if (!mediaPath || /^blob:/i.test(mediaPath) || !(await _overlayLocalPathExists(mediaPath))) {
            throw new Error(_formatMissingOverlayError(ov.name || ov.id || '未命名媒体', mediaPath, ov.content, '缺少有效本地路径，请重新选择该覆层素材后再导出'));
        }
        // 导出快照必须只保留一种来源标识。此前这里虽然用解析后的绝对路径
        // 校验成功，但实际绘制仍使用 local-media:// / file:// 形式的旧 content，
        // 使图片缓存的 key 与校验路径脱节；连续任务时可能复用到前一任务的图。
        // taskOverlays 已是本次 job 的深拷贝，改写不会影响编辑器预览或其他任务。
        ov.content = mediaPath;
        // 静态图片必须在导出开始前绑定到本 job 的私有 Image 对象。不要让
        // 逐帧绘制回落到跨任务常驻的预览图片缓存。
        if (ov.type === 'image') {
            ov._exportImage = await _loadImage(mediaPath);
        }
        overlayMediaBindings.push(`${ov.name || ov.id || '未命名覆层'}=${mediaPath}`);
    }
    if (overlayMediaBindings.length) {
        log(`覆层媒体绑定: ${overlayMediaBindings.join(' | ')}`);
    }

    // ── 确保所有覆层与字幕使用的字体全部预加载完成 ──
    if (window.getFontManager) {
        const fm = window.getFontManager();
        const fontsToLoad = fm.collectFonts({
            style,
            segments,
            overlays: taskOverlays,
            watermarks,
            cover: params.cover
        });
        if (fontsToLoad.length > 0) {
            log(`正在预加载字体: ${fontsToLoad.join(', ')}`);
        }
        await fm.ensureFontsLoaded(fontsToLoad);
        log('字体全部预加载就绪');
    }
    if (window.ReelsOverlay && typeof window.ReelsOverlay.primeIntroAssets === 'function') {
        await window.ReelsOverlay.primeIntroAssets();
    }

    canvas.width = targetWidth;
    canvas.height = targetHeight;
    // willReadFrequently: 跳过每帧 GPU→CPU readback 同步（~1.5x 提速）
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const renderer = new ReelsCanvasRenderer(canvas);
    await renderer.prepareWritingCursorImage(style);
    if (Array.isArray(taskOverlays) && window.ReelsOverlay?.prepareScrollWritingCursorImage) {
        for (const ov of taskOverlays) {
            if (ov && !ov.disabled && ov.type === 'scroll') {
                await window.ReelsOverlay.prepareScrollWritingCursorImage(ov);
            }
        }
    }

    // 获取时长：优先文字翻转器，其次自定义时长，否则音频时长，否则覆层视频时长，否则背景视频时长
    let duration = 0;
    const activeIntroOv = window.ReelsOverlay?.getActiveIntroCountdownOverlay?.(taskOverlays) || null;
    const introEndSec = activeIntroOv ? Math.max(0, Number(activeIntroOv.end) || 0) : 0;
    const introDelaySec = Number.isFinite(Number(params.voiceDelay))
        ? Math.max(0, Number(params.voiceDelay))
        : (window.ReelsOverlay?.getIntroDelaySec?.(taskOverlays) || 0);
    const _audioDurFactor = (audioDurScale || 100) / 100;
    const _bgDurFactor = (bgDurScale || 100) / 100;
    const rawSubDuration = Array.isArray(segments) && segments.length > 0
        ? (parseFloat(segments[segments.length - 1].end) || 0)
        : 0;
    const effectiveSubDuration = voicePath ? rawSubDuration * _audioDurFactor : rawSubDuration;
    const effectiveShiftedSubDuration = effectiveSubDuration > 0 ? (effectiveSubDuration + introDelaySec) : 0;
    const requireMediaDuration = async (label, mediaPath) => {
        const fileName = String(mediaPath || '').split(/[/\\]/).pop() || '未知文件';
        if (window.electronAPI.getMediaDurationDetail) {
            const detail = await window.electronAPI.getMediaDurationDetail(mediaPath);
            if (detail?.ok && Number(detail.duration) > 0) return Number(detail.duration);
            throw new Error(`${label}无法读取时长：${fileName}。原因：${detail?.reason || '未知读取错误'}。路径：${detail?.path || mediaPath || '(空)'}`);
        }
        const numeric = Number(await window.electronAPI.getMediaDuration(mediaPath));
        if (Number.isFinite(numeric) && numeric > 0) return numeric;
        throw new Error(`${label}无法读取时长：${fileName}。原因：媒体未返回有效时长。路径：${mediaPath || '(空)'}`);
    };

    let maxFlipperDuration = 0;
    if (Array.isArray(taskOverlays)) {
        for (const ov of taskOverlays) {
            if (ov && !ov.disabled && ov.flipper_enabled) {
                const text = (ov.type === 'textcard') ? (ov.body_text || '') : (ov.content || '');
                const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0);
                const flipper_lines = parseInt(ov.flipper_lines) || 2;
                const flipper_duration = parseFloat(ov.flipper_duration) || 2.0;
                const totalChunks = Math.ceil(lines.length / flipper_lines);
                const flipperDur = (parseFloat(ov.start) || 0) + (totalChunks * flipper_duration);
                if (flipperDur > maxFlipperDuration) {
                    maxFlipperDuration = flipperDur;
                }
            }
        }
    }

    const hasFixedNoVoiceDuration = !voicePath && Number(noVoiceDuration) > 0 && noVoiceDurationMode !== 'min';
    const minNoVoiceDuration = (!voicePath && Number(noVoiceDuration) > 0 && noVoiceDurationMode === 'min')
        ? Number(noVoiceDuration)
        : 0;

    if (maxFlipperDuration > 0) {
        duration = maxFlipperDuration;
        log(`使用文字翻转器计算所得时长: ${duration}s`);
    } else if (customDuration > 0) {
        duration = customDuration;
        log(`使用自定义时长: ${duration}s`);
    } else if (hasFixedNoVoiceDuration) {
        duration = Number(noVoiceDuration);
        log(`无语音固定时长模式: ${duration}s（素材不足将自动无缝循环）`);
    } else {
        if (voicePath) {
            log('正在获取音频时长...');
            let rawAudioDur = await requireMediaDuration('配音/音频', voicePath);
            if (rawAudioDur > 0 && _audioDurFactor !== 1.0) {
                duration = rawAudioDur * _audioDurFactor;
                log(`音频原始时长: ${rawAudioDur.toFixed(2)}s × ${audioDurScale}% = ${duration.toFixed(2)}s`);
            } else {
                duration = rawAudioDur;
            }
            if (!isMultiClip && backgroundPath && voicePath === backgroundPath && effectiveSubDuration > duration) {
                duration = Math.max(duration, effectiveSubDuration);
                log(`带声背景视频短于字幕时长，自动对齐到字幕时长: ${duration.toFixed(2)}s`);
            }
            const scaledExpectedDur = (Number(expectedDuration) || 0) * _audioDurFactor;
            if (!isMultiClip && backgroundPath && voicePath === backgroundPath && scaledExpectedDur > duration) {
                duration = Math.max(duration, scaledExpectedDur);
                log(`带声背景视频短于任务预期时长，自动对齐到预期时长: ${duration.toFixed(2)}s`);
            }
        }
        // ── 覆层视频 (Content Video) 时长优先于背景 ──
        if ((!duration || duration <= 0) && contentVideoPath) {
            let cvDur = 0;
            // 情况1: 图片序列文件夹 → duration = imageCount / fps
            if (window.require) {
                try {
                    const fs = window.require('fs');
                    if (fs.existsSync(contentVideoPath) && fs.statSync(contentVideoPath).isDirectory()) {
                        const seqFiles = fs.readdirSync(contentVideoPath)
                            .filter(f => !f.startsWith('.') && /\.(png|jpg|jpeg|webp)$/i.test(f));
                        if (seqFiles.length > 0) {
                            cvDur = seqFiles.length / fps;
                            log(`覆层序列帧时长: ${seqFiles.length} 帧 / ${fps} fps = ${cvDur.toFixed(2)}s`);
                        }
                    }
                } catch (e) { /* not a directory or no fs */ }
            }
            // 情况2: 普通视频文件 → probe duration
            if (cvDur <= 0) {
                log('正在获取覆层视频时长...');
                let rawCvDur = await requireMediaDuration('覆层视频', contentVideoPath);
                if (rawCvDur > 0) {
                    const trimStart = parseFloat(contentVideoTrimStart) || 0;
                    const trimEnd   = parseFloat(contentVideoTrimEnd) || 0;
                    if (trimEnd > trimStart && trimStart >= 0) {
                        cvDur = trimEnd - trimStart;
                    } else {
                        cvDur = rawCvDur - trimStart;
                    }
                    log(`覆层视频时长: ${cvDur.toFixed(2)}s (原始 ${rawCvDur.toFixed(2)}s, trim ${trimStart}-${trimEnd || 'end'})`);
                }
            }
            if (cvDur > 0) {
                duration = Math.max(cvDur, effectiveSubDuration);
            }
        }
        if (!duration || duration <= 0) {
            if (isMultiClip) {
                // 多素材模式：按实际拼接后的有效时长计算。
                // 带转场时相邻素材会重叠 bgTransDur 秒，不能用素材时长简单相加，
                // 否则导出端会为了补足目标时长再次从素材池开头取片段。
                log(`正在获取多素材池时长 (${bgClipPool.length} 个)...`);
                let poolTotalDur = 0;
                let poolClipCount = 0;
                for (const clipPath of bgClipPool) {
                    if (_isImageFile(clipPath)) {
                        poolTotalDur += 5.0; // 图片默认 5 秒
                        poolClipCount++;
                    } else {
                        const clipDur = await requireMediaDuration('背景素材池视频', clipPath);
                        poolTotalDur += clipDur;
                        poolClipCount++;
                    }
                }
                const scaledPoolDur = poolTotalDur * _bgDurFactor;
                const transOverlap = bgTransition !== 'none' ? Math.max(0, bgTransDur || 0) : 0;
                const overlapTotal = transOverlap > 0 ? transOverlap * Math.max(0, poolClipCount - 1) : 0;
                duration = Math.max(0.5, scaledPoolDur - overlapTotal, effectiveShiftedSubDuration);
                log(`多素材池有效时长: ${scaledPoolDur.toFixed(2)}s - 转场重叠 ${overlapTotal.toFixed(2)}s = ${duration.toFixed(2)}s`);
            } else if (backgroundPath) {
                log('正在获取背景视频时长...');
                let rawBgDur = _isImageFile(backgroundPath)
                    ? 5
                    : await requireMediaDuration('背景视频', backgroundPath);
                if (rawBgDur > 0 && _bgDurFactor !== 1.0) {
                    duration = Math.max(rawBgDur * _bgDurFactor, effectiveShiftedSubDuration);
                    log(`背景原始时长: ${rawBgDur.toFixed(2)}s × ${bgDurScale}% = ${duration.toFixed(2)}s`);
                } else {
                    duration = Math.max(rawBgDur, effectiveShiftedSubDuration);
                }
                const scaledExpectedBgDur = (Number(expectedDuration) || 0) * _bgDurFactor;
                if (isAutoEditTask && scaledExpectedBgDur > duration) {
                    duration = Math.max(duration, scaledExpectedBgDur);
                    log(`自动剪辑背景视频短于任务预期时长，自动对齐到预期时长: ${duration.toFixed(2)}s`);
                }
            }
        }
        if (!duration || duration <= 0) {
            // 图片背景无音频时默认 5 秒
            duration = Math.max(5, effectiveShiftedSubDuration);
            log(`无法获取时长，使用默认 ${duration}s`);
        } else if (introDelaySec > 0 && (maxFlipperDuration > 0 || customDuration > 0 || voicePath || contentVideoPath)) {
            duration += introDelaySec;
        }
        if (minNoVoiceDuration > 0) {
            const minWithIntro = minNoVoiceDuration + (introDelaySec > 0 ? introDelaySec : 0);
            if (duration < minWithIntro) {
                log(`无语音最短时长补齐: 原素材 ${duration.toFixed(2)}s → 自动循环补满 ${minWithIntro.toFixed(2)}s`);
                duration = minWithIntro;
            }
        }
    }
    if (maxFlipperDuration > 0 || customDuration > 0 || hasFixedNoVoiceDuration) {
        if (introDelaySec > 0) duration += introDelaySec;
    }
    if (introEndSec > 0 && duration < introEndSec) {
        duration = introEndSec;
    }
    if (introDelaySec > 0) {
        log(`🎬 开场前置留白: ${introDelaySec.toFixed(2)}s（人声、字幕与正文覆层延后至 ${introDelaySec.toFixed(2)}s 起播，背景连播总时长 ${duration.toFixed(2)}s）`);
    }
    const totalFrames = Math.max(1, Math.round(duration * fps));
    const outputDuration = totalFrames / fps;
    // Every exported scroll overlay uses this task's actual encoded body duration (excluding intro delay).
    if (Array.isArray(taskOverlays) && window.ReelsScrollTiming?.renderingOverlay) {
        const bodyDurationForScroll = Math.max(0.1, outputDuration - introDelaySec);
        taskOverlays = taskOverlays.map(ov => window.ReelsScrollTiming.renderingOverlay(ov, null, { bodyDuration: bodyDurationForScroll }));
    }
    log(`时长: ${duration.toFixed(2)}s, 帧数: ${totalFrames}, FPS: ${fps}`);
    if (bgScale !== 100) log(`背景缩放: ${bgScale}%`);
    if (bgX !== 0 || bgY !== 0) log(`背景偏移: X=${bgX}%, Y=${bgY}%`);
    if (bgDurScale !== 100) log(`背景时长缩放: ${bgDurScale}%`);
    if (audioDurScale !== 100) log(`音频时长缩放: ${audioDurScale}%`);

    // ── 按 audioDurScale 缩放字幕时间戳（让字幕跟随音频拉长/缩短）──
    if (_audioDurFactor !== 1.0 && segments && segments.length > 0) {
        log(`字幕时间戳同步缩放 ×${_audioDurFactor.toFixed(2)}`);
        segments = segments.map(seg => ({
            ...seg,
            start: (seg.start || 0) * _audioDurFactor,
            end:   (seg.end   || 0) * _audioDurFactor,
            words: seg.words ? seg.words.map(w => ({
                ...w,
                start: (w.start || 0) * _audioDurFactor,
                end:   (w.end   || 0) * _audioDurFactor,
            })) : undefined
        }));
    }

    // ── 检测覆层/字幕光效/内容视频是否使用了非默认混合模式（lighter/screen/multiply 等需要背景像素才能生效，极速直通透明通道无法执行）──
    const _hasBlendOverlay = Boolean(
        (taskOverlays || []).some(ov => !ov.disabled && ov.blend_mode && ov.blend_mode !== 'source-over')
        || (contentVideoPath && params.contentVideoBlendMode && params.contentVideoBlendMode !== 'source-over')
        || (style && style.ambient_glow_enabled && (style.ambient_glow_blend_mode || 'lighter') !== 'source-over')
        || (style && style.ph_halo_mask_enabled && style.ph_halo_mask_mode === 'light_point_sweep')
    );

    // ── 智能补偿：如果处于单视频且开启了循环渐变，但实际合成短于视频本身（允许 0.5s 尾帧容差），抢回极速模式！ ──
    if (!isMultiClip && backgroundPath && !_isImageFile(backgroundPath) && ((voicePath && voicePath === backgroundPath) || isAutoEditTask)) {
        loopFade = false;
    }
    if (loopFade && backgroundPath && !_isImageFile(backgroundPath) && !isMultiClip) {
        let _probedBg = await window.electronAPI.getMediaDuration(backgroundPath);
        _probedBg = _probedBg * (_bgDurFactor || 1.0);
        if ((voicePath && voicePath === backgroundPath) || isAutoEditTask) {
            _probedBg = Math.max(
                _probedBg,
                duration,
                effectiveSubDuration,
                (Number(alphaBgDuration) || 0) * (_bgDurFactor || 1.0),
                (Number(expectedDuration) || 0) * (_bgDurFactor || 1.0),
            );
        } else if (Number(alphaBgDuration) > 0 && _probedBg > 0 && _probedBg < Number(alphaBgDuration) * 0.7) {
            _probedBg = Math.max(_probedBg, Number(alphaBgDuration) * (_bgDurFactor || 1.0));
        }
        if (_probedBg > 0 && duration <= _probedBg + 0.5) {
            log(`🎯 [智能提速] 合成时长(${duration.toFixed(2)}s)无需底板(${_probedBg.toFixed(2)}s)循环！强制关闭渐变，唤醒极速贴合 ⚡️！`);
            loopFade = false; 
            // 若用户已明确选用「精准画布（兼容优先）」或关闭了极速贴合，不再强行改走 Fast Alpha 直通，
            // 避免他人机器或非常规口播切片命中直通兼容坑。
            if (params.alphaOverlayBgPath === null && !params._alphaFallbackRetried && !_hasBlendOverlay
                && !contentVideoDirectBg && !contentVideoBlurBg && params.exportEngine !== 'precise') {
                const fastAlphaSetting = params.fastAlphaEnabled !== undefined
                    ? Boolean(params.fastAlphaEnabled)
                    : ((document.getElementById('reels-fast-alpha-mode') || {}).checked !== false);
                if (fastAlphaSetting) params.alphaOverlayBgPath = backgroundPath; 
            }
        }
    }

    // ── 即使外部已设置 alphaOverlayBgPath，如果有 blend mode 覆层也必须降级 ──
    if (_hasBlendOverlay && params.alphaOverlayBgPath) {
        log('⚠️ 检测到覆层使用混合模式，禁用 Alpha Overlay 快速通道（需逐帧 Canvas 合成以支持 blend mode）');
        params.alphaOverlayBgPath = null;
    }

    // 注意：OfflineAudioContext 在 Electron contextIsolation:true 下会崩溃
    // 所有音频效果由 FFmpeg afir 卷积滤镜处理（使用相同 seeded PRNG 的 IR）

    // ═══ 阶段 1: 让主进程用 FFmpeg 预处理背景 + 提取帧序列 ═══
    let framesDir = null;
    let totalBgFrames = 0;
    let bgAudioPath = null;
    
    if (params.alphaOverlayBgPath) {
        log(loopFade && !_isImageFile(params.alphaOverlayBgPath)
            ? '⚡ 背景直通 + FFmpeg 循环透明过渡：跳过 Canvas 底图解压与搬运。'
            : '⚡ Alpha Overlay 模式激活：全面跳过底图解压与多层内存搬运！');
        progress(18);
    } else if (contentVideoBlurBg || contentVideoDirectBg) {
        log('使用内容视频直接作为背景或模糊背景，跳过背景预处理');
        progress(18);
    } else {
        if (isMultiClip) {
            log(`阶段1: FFmpeg 多素材拼接（${bgClipPool.length}个片段，转场: ${bgTransition} ${bgTransDur}s）...`);
        } else {
            log('阶段1: FFmpeg 预处理背景视频（循环+淡入淡出+提取帧）...');
        }
        progress(2);

        const prepResult = await window.electronAPI.reelsComposeWysiwyg('prepare-bg', {
            backgroundPath: isMultiClip ? null : backgroundPath,
            bgMode: isMultiClip ? 'multi' : 'single',
            bgClipPool: isMultiClip ? bgClipPool : [],
            bgClipSettings: isMultiClip ? bgClipSettings : {},
            bgMinClipDur: isMultiClip ? bgMinClipDur : 0,
            bgMaxClipDur: isMultiClip ? bgMaxClipDur : 0,
            segments: isMultiClip ? (segments || []) : [],
            originalScript: isMultiClip ? (originalScript || '') : '',
            bgClipOrder: isMultiClip ? bgClipOrder : 'random',
            bgClipSeed: isMultiClip ? bgClipSeed : '',
            bgTransition: isMultiClip ? bgTransition : 'none',
            bgTransDur: isMultiClip ? bgTransDur : 0,
            voicePath,
            targetWidth,
            targetHeight,
            fps,
            duration: duration,
            loopFade: isMultiClip ? false : loopFade,
            loopFadeDur,
            bgScale: bgScale || 100,
            bgRotation: bgRotation || 0,
            bgX: bgX || 0,
            bgY: bgY || 0,
            bgFlipH: bgFlipH || false,
            bgFlipV: bgFlipV || false,
            bgDurScale: bgDurScale || 100,
            voiceSameAsBg: Boolean(!isMultiClip && backgroundPath && ((voicePath && voicePath === backgroundPath) || isAutoEditTask)),
            isAutoEditTask: Boolean(isAutoEditTask),
        });

        if (!prepResult || prepResult.error) {
            throw new Error(prepResult?.error || '背景预处理失败');
        }
        framesDir = prepResult.framesDir;
        totalBgFrames = prepResult.frameCount;
        bgAudioPath = prepResult.bgAudioPath || null;
        log(`背景帧提取完成: ${totalBgFrames} 帧 → ${framesDir}`);
        const hasVideoBackground = isMultiClip
            ? bgClipPool.some(clipPath => !_isImageFile(clipPath))
            : !!backgroundPath && !_isImageFile(backgroundPath);
        const expectedBgFrames = Math.max(1, Math.round(duration * fps));
        const bgFrameTolerance = Math.max(2, Math.ceil(fps * 0.15));
        if (hasVideoBackground && totalBgFrames < expectedBgFrames - bgFrameTolerance) {
            const bgName = isMultiClip
                ? '背景素材池中的视频'
                : (String(backgroundPath).split(/[/\\]/).pop() || backgroundPath);
            throw new Error(`背景视频帧数不足：${bgName} 只提取到 ${totalBgFrames}/${expectedBgFrames} 帧。已停止导出，避免生成静帧视频；请检查素材编码或重新转码后再试。`);
        }
        // ── 安全检查：如果是多素材模式但提取了 0 帧，说明 FFmpeg 拼接出了问题 ──
        if (totalBgFrames === 0 && isMultiClip) {
            throw new Error(`多素材拼接失败：FFmpeg 提取了 0 帧。素材池: ${bgClipPool.length} 个文件`);
        }
        if (totalBgFrames === 0 && !contentVideoBlurBg && !contentVideoDirectBg) {
            log('⚠️ 警告: 背景帧数为 0，导出可能产生黑屏');
        }
        progress(18);
    }

    const _isAnimExportOverlay = (ov) => Boolean(
        ov && !ov.disabled && (
            ov.type === 'video'
            || (ov.type === 'sticker' && ov.sticker_media_path && (ov.sticker_media_kind === 'video' || ov.sticker_media_kind === 'gif' || /\.(mp4|mov|webm|mkv|avi|gif)(\?|#|$)/i.test(ov.sticker_media_path)))
        )
    );
    const videoOverlays = (taskOverlays || []).filter(_isAnimExportOverlay);
    if (videoOverlays.length > 0) {
        log(`阶段1.5: 预处理 ${videoOverlays.length} 个视频/动图覆层...`);
        for (const ov of videoOverlays) {
            const rawContent = ov.type === 'sticker' ? ov.sticker_media_path : ov.content;
            if (!rawContent) continue;
            const opath = await _resolveMissingOverlayPath({ ...ov, content: rawContent }, taskOverlays, log);
            if (!opath || /^blob:/i.test(opath)) {
                throw new Error(`覆层素材不是可导出的本地文件路径: ${ov.name || rawContent}`);
            }
            const videoOffset = Math.max(0, parseFloat(ov.video_start_offset || 0));
            const overlayStart = Math.max(0, parseFloat(ov.start || 0));
            const configuredEnd = parseFloat(ov.end);
            // `9999` is the editor's “show for the whole project” sentinel.
            // Passing it to GIF preparation made FFmpeg produce up to 300,000
            // transparent PNG frames for a normal ~20 second task.
            const overlayEnd = !Number.isFinite(configuredEnd) || configuredEnd >= 9999
                ? duration
                : configuredEnd;
            const overlayPlayDur = Math.max(0.1, overlayEnd - overlayStart);
            const oPrep = await window.electronAPI.reelsComposeWysiwyg('prepare-overlay', {
                overlayPath: opath,
                fps,
                duration: videoOffset + overlayPlayDur + 1,
            });
            if (oPrep && oPrep.framesDir) {
                ov._framesDir = oPrep.framesDir;
                ov._frameCount = oPrep.frameCount;
                ov._frameCycleDuration = oPrep.cycleDuration || 0;
            }
        }
    }

    let cvFramesDir = null;
    let cvFrameCount = 0;
    let cvIsImageSequence = false;
    // 任务私有：并发导出时不能共用 window 上的图片序列文件列表，
    // 否则后启动的任务会覆盖前一个任务的帧索引，造成静帧/错帧。
    let cvSeqFileList = null;
    if (contentVideoPath) {
        log(`阶段1.5: 预处理内容视频源 (${contentVideoPath})...`);
        const cvPathRaw = _normalizeOverlayLocalPath(contentVideoPath);

        // 检测是否为图片序列文件夹
        let isDir = false;
        if (window.require) {
            try {
                const fs = window.require('fs');
                if (fs.existsSync(cvPathRaw) && fs.statSync(cvPathRaw).isDirectory()) {
                    isDir = true;
                    const seqFiles = fs.readdirSync(cvPathRaw)
                        .filter(f => !f.startsWith('.') && /\.(png|jpg|jpeg|webp)$/i.test(f)).sort();
                    if (seqFiles.length > 0) {
                        cvFramesDir = cvPathRaw;
                        cvFrameCount = seqFiles.length;
                        cvIsImageSequence = true;
                        // 缓存文件名列表供本任务逐帧渲染使用（不可写入全局状态）。
                        cvSeqFileList = seqFiles;
                        log(`覆层图片序列: ${seqFiles.length} 帧 (直接使用源目录)`);
                    }
                }
            } catch (e) { /* not a directory */ }
        }

        let cvClampedDuration = duration;
        if (!isDir) {
            const cvPrep = await window.electronAPI.reelsComposeWysiwyg('prepare-overlay', {
                overlayPath: cvPathRaw,
                fps,
                duration,
                trimStart: contentVideoTrimStart,
                trimEnd: contentVideoTrimEnd,
                noLoop: true,
            });
            if (cvPrep && cvPrep.framesDir) {
                cvFramesDir = cvPrep.framesDir;
                cvFrameCount = cvPrep.frameCount;
                if (Number(cvPrep.clampedDuration) > 0) {
                    cvClampedDuration = Number(cvPrep.clampedDuration);
                }
            }
        }

        if (contentVideoBlurBg || contentVideoDirectBg) {
            let requiredDuration = Math.min(Number(duration), cvClampedDuration > 0 ? cvClampedDuration : Number(duration));
            const trimStart = Number(contentVideoTrimStart);
            const trimEnd = Number(contentVideoTrimEnd);
            if (Number.isFinite(trimStart) && Number.isFinite(trimEnd) && trimEnd > trimStart) {
                requiredDuration = Math.min(requiredDuration, trimEnd - trimStart);
            }
            const requiredFrames = Math.max(1, Math.ceil(requiredDuration * fps) - 2);
            if (!cvFramesDir || cvFrameCount < requiredFrames) {
                throw new Error(
                    `内容背景帧数不足：需要约 ${requiredFrames} 帧，实际 ${cvFrameCount} 帧。` +
                    `为避免导出静帧，已停止导出，请检查内容视频或图片序列是否完整。`
                );
            }
        }
    }

    progress(20);

    // ═══ 阶段 2: 启动 FFmpeg 编码器 ═══
    log('阶段2: 启动 FFmpeg 编码器...');
    const sessionId = await window.electronAPI.reelsComposeWysiwyg('start', {
        width: targetWidth,
        height: targetHeight,
        fps,
        outputPath,
        voicePath,
        voiceVolume,
        bgVolume,
        backgroundPath: isMultiClip ? bgAudioPath : backgroundPath,
        alphaOverlayBgPath: params.alphaOverlayBgPath || null,
        alphaBgDuration: params.alphaOverlayBgPath && !_isImageFile(params.alphaOverlayBgPath)
            ? Math.max(
                Number(await window.electronAPI.getMediaDuration(params.alphaOverlayBgPath)) || 0,
                Number(alphaBgDuration) || 0,
                (!isMultiClip && ((voicePath && voicePath === params.alphaOverlayBgPath) || isAutoEditTask))
                    ? (Number(duration) / Math.max(0.01, _bgDurFactor || 1.0))
                    : 0,
            )
            : 0,
        voiceSameAsBg: Boolean(!isMultiClip && backgroundPath && ((voicePath && voicePath === backgroundPath) || isAutoEditTask)),
        isAutoEditTask: Boolean(isAutoEditTask),
        loopFade,
        loopFadeDur,
        // Multi-clip mode: use bgAudioPath if present. Single mode: check if bg has audio.
        bgHasAudio: isMultiClip ? (!!bgAudioPath) : ((voicePath && backgroundPath && voicePath === backgroundPath) ? false : !_isImageFile(backgroundPath)),
        bgmPath: bgmPath || '',
        bgmVolume: bgmVolume || 0,
        bgmStart: Math.max(0, parseFloat(bgmStart) || 0),
        ambientAudioId: ambientAudioId || '',
        ambientAudioPath: ambientAudioPath || '',
        ambientAudioVolume: Number.isFinite(Number(ambientAudioVolume)) ? Number(ambientAudioVolume) : 0,
        bgScale: bgScale || 100,
        bgRotation: bgRotation || 0,
        bgX: bgX || 0,
        bgY: bgY || 0,
        bgDurScale: bgDurScale || 100,
        audioDurScale: audioDurScale || 100,
        targetDuration: outputDuration,
        totalFrames,
        reverbEnabled,
        reverbPreset,
        reverbMix,
        stereoWidth,
        audioFxTarget,
        overlays: taskOverlays,
        showIntro: params.showIntro !== false,
        insertAudioClips: effectiveInsertAudioClips,
        voiceDelay: introDelaySec,
        useGPU,
        crf,
        qualityPreset,
        targetBitrateMbps,
        maxBitrateMbps,
        audioBitrate: audioBitrate || undefined,
        contentVideoPath: contentVideoPath || '',
        contentVideoVolume: contentVideoVolume,
        contentVideoTrimStart: contentVideoTrimStart != null ? contentVideoTrimStart : null,
        contentVideoTrimEnd: contentVideoTrimEnd != null ? contentVideoTrimEnd : null,
        contentVideoCrop: contentVideoCrop || '',
        contentVideoBlurBg: contentVideoBlurBg || false,
    });
    if (!sessionId) throw new Error('FFmpeg 启动失败');

    // All modes use the persistent ACK pipe; precise mode allows exactly one in-flight frame.
    const normalizedEngine = exportEngine === 'experimental' ? 'hardware' : exportEngine;
    const maxInFlight = (normalizedEngine === 'pipeline' || normalizedEngine === 'canvas' || normalizedEngine === 'hardware') ? 3 : 1;
    const framePipeline = _createFramePipeline(sessionId, maxInFlight, { isCancelled });
    if (normalizedEngine === 'hardware') log('极速硬件模式：后台异步检测 H.264 硬件编码器。');
    log(`阶段2.1: ACK 帧流水线已启用，在途上限 ${maxInFlight}（同画布、同 FFmpeg 编码）。`);

    // 全局蒙版
    const hasMask = !!style.global_mask_enabled;
    const maskColor = style.global_mask_color || '#000000';
    const maskOpacity = style.global_mask_opacity ?? 0.5;


    // ═══ 阶段 2.5: 有界背景帧缓存 ═══
    // 禁止将整段视频的解码帧全部留在渲染进程中，避免长视频耗尽内存白屏。
    let _bgFrameCache = null;
    // 1080×1920 的一张解码图在 Chromium 中约占 8MB。旧上限 60~90 帧
    // 会让单个任务就占数百 MB，批量队列容易被系统直接终止。
    const frameCacheLimit = Math.max(8, Math.min(16, Math.round(fps / 2)));
    const framePrefetchSize = Math.max(4, Math.min(8, Math.round(fps / 4)));
    if (useMemoryDecoder && framesDir && totalBgFrames > 0) {
        _bgFrameCache = new Map();
        log(`阶段2.5: 启用滑动帧缓存（最多 ${frameCacheLimit} 帧）`);
        progress(19);
    }

    const loadBgFrame = async (idx) => {
        if (!framesDir || idx < 0 || idx >= totalBgFrames) return null;
        if (_bgFrameCache && _bgFrameCache.has(idx)) return _bgFrameCache.get(idx);
        const padRef = String(idx + 1).padStart(6, '0');
        const img = await _loadImage(`${framesDir}/frame_${padRef}.jpg`)
            .catch(() => _loadImage(`${framesDir}/frame_${padRef}.png`));
        if (_bgFrameCache) _bgFrameCache.set(idx, img);
        return img;
    };

    const prefetchBgFrames = async (startIdx) => {
        if (!_bgFrameCache) return;
        const end = Math.min(totalBgFrames, startIdx + framePrefetchSize);
        const pending = [];
        for (let idx = startIdx; idx < end; idx++) {
            if (!_bgFrameCache.has(idx)) pending.push(loadBgFrame(idx).catch(() => null));
        }
        await Promise.all(pending);
        const minKeep = Math.max(0, startIdx - 2);
        const maxKeep = startIdx + frameCacheLimit;
        for (const idx of _bgFrameCache.keys()) {
            if (idx < minKeep || idx >= maxKeep) {
                const oldImg = _bgFrameCache.get(idx);
                if (oldImg) oldImg.src = '';
                _bgFrameCache.delete(idx);
            }
        }
    };

    const clearBgFrameCache = () => {
        if (!_bgFrameCache) return;
        for (const img of _bgFrameCache.values()) {
            if (img) img.src = '';
        }
        _bgFrameCache.clear();
        _bgFrameCache = null;
    };

    // ═══ 阶段 3: 逐帧渲染 ═══
    log('阶段3: 逐帧 Canvas 渲染...');
    const t0 = Date.now();

    // 预加载第一帧与循环外不变项预计算（避免长视频数千帧重复分配与排序）
    let currentBgImg = null;
    let currentBgIdx = -1;
    let currentCvImg = null;
    let currentCvIdx = -1;
    let segCursor = 0;
    const sortedOvs = (taskOverlays && taskOverlays.length > 0)
        ? taskOverlays.filter(ov => ov && !ov.disabled).slice().sort((a, b) => (Number(a.z_index) || 0) - (Number(b.z_index) || 0))
        : [];
    const _isMiddleOv = (ov) => Boolean(ov && (ov._insertClip || ov.type === 'decor' || ((ov.is_intro_countdown || ov.type === 'intro_countdown') && ov.intro_delay_body === false)));
    const middleOvs = sortedOvs.filter(_isMiddleOv);
    const regularOvs = sortedOvs.filter(ov => !_isMiddleOv(ov));
    if (showSubtitle && segments && segments.length > 0) {
        renderer.setContextSegments(segments, originalScript);
    }

    try {
        for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
            // ── 取消检查 ──
            if (isCancelled && isCancelled()) {
                log('用户取消导出');
                throw new Error('__CANCELLED__');
            }
            const t = frameIdx / fps;
            const bodyTime = introDelaySec > 0 ? (t - introDelaySec) : t;
            const _isBodyOvTimeSynced = (ov) => Boolean(ov && !ov.is_intro_countdown && ov.type !== 'intro_countdown' && ov.type !== 'decor' && !ov._insertClip && !ov.intro_keep_visible);

            // ── 预加载内容视频帧 ──
            if (contentVideoPath && cvFramesDir) {
                // Clamped to the last frame to prevent 1-frame wrap-around glitch at the end
                let frameIdxCv = frameIdx;
                if (cvFrameCount > 0) {
                    frameIdxCv = Math.min(frameIdxCv, cvFrameCount - 1);
                }
                if (frameIdxCv !== currentCvIdx) {
                    const previousCvImg = currentCvImg;
                    let framePath;
                    if (cvIsImageSequence && cvSeqFileList && cvSeqFileList.length > 0) {
                        // 图片序列: 使用原始文件名
                        const seqFile = cvSeqFileList[frameIdxCv];
                        framePath = `${cvFramesDir}/${seqFile}`;
                    } else {
                        // FFmpeg 提取的帧: frame_000001.png 格式
                        const frameName = `frame_${String(frameIdxCv + 1).padStart(6, '0')}.png`;
                        framePath = `${cvFramesDir}/${frameName}`;
                    }
                    try {
                        currentCvImg = await _loadImage(framePath);
                        currentCvIdx = frameIdxCv;
                        if (previousCvImg && previousCvImg !== currentCvImg) previousCvImg.src = '';
                    } catch (e) {
                        if (previousCvImg) previousCvImg.src = '';
                        currentCvImg = null;
                    }
                }
            }

            // 加载背景帧（兼容 jpg/png，优先使用内存预缓存）
            if (!contentVideoBlurBg && !contentVideoDirectBg && totalBgFrames > 0) {
                const bgFrameIdx = Math.min(frameIdx, totalBgFrames - 1);
                if (bgFrameIdx >= 0 && bgFrameIdx !== currentBgIdx) {
                    const previousBgImg = currentBgImg;
                    try {
                        if (_bgFrameCache && (bgFrameIdx === 0 || !_bgFrameCache.has(bgFrameIdx))) {
                            await prefetchBgFrames(bgFrameIdx);
                        }
                        currentBgImg = await loadBgFrame(bgFrameIdx);
                        currentBgIdx = bgFrameIdx;
                        if (!_bgFrameCache && previousBgImg && previousBgImg !== currentBgImg) previousBgImg.src = '';
                        if (_bgFrameCache && bgFrameIdx > 0 && bgFrameIdx % framePrefetchSize === 0) {
                            await prefetchBgFrames(bgFrameIdx + 1);
                        }
                    } catch (e) {
                        if (!_bgFrameCache && previousBgImg) previousBgImg.src = '';
                        currentBgImg = null;
                        currentBgIdx = -1;
                        ctx.fillStyle = '#000000';
                        ctx.fillRect(0, 0, targetWidth, targetHeight);
                    }
                }
            }

            // ── 预加载视频覆层帧 ──
            if (taskOverlays && taskOverlays.length > 0) {
                for (const ov of taskOverlays) {
                    if (_isAnimExportOverlay(ov)) {
                        const ovStart = parseFloat(ov.start || 0);
                        const ovEnd = parseFloat(ov.end || 9999);
                        const ovT = (introDelaySec > 0 && _isBodyOvTimeSynced(ov)) ? bodyTime : t;
                        if (ovT < ovStart || ovT > ovEnd) {
                            _releaseExportOverlayFrame(ov);
                            continue;
                        }
                        let relTime = Math.max(0, ovT - ovStart);
                        let frameIdxOv = Math.floor(relTime * fps);
                        
                        let fPath = null;
                        if (ov.is_img_sequence && ov.sequence_frames && ov.sequence_frames.length > 0) {
                            if (frameIdxOv >= ov.sequence_frames.length) {
                                frameIdxOv = frameIdxOv % Math.max(1, ov.sequence_frames.length);
                            }
                            // sequence_frames 已经是合法的 url，若为原生路径等由外部处理（通常已处理好）
                            fPath = ov.sequence_frames[frameIdxOv];
                        } else if (ov._framesDir) {
                            if (ov._frameCycleDuration > 0) {
                                const offset = Math.max(0, Number(ov.video_start_offset) || 0);
                                frameIdxOv = Math.min(ov._frameCount - 1, Math.floor(((relTime + offset) % ov._frameCycleDuration) * fps));
                            }
                            if (frameIdxOv >= ov._frameCount) {
                                frameIdxOv = frameIdxOv % Math.max(1, ov._frameCount);
                            }
                            const frameName = `frame_${String(frameIdxOv + 1).padStart(6, '0')}.png`;
                            fPath = `${ov._framesDir}/${frameName}`;
                        }

                        if (fPath) {
                            await _refreshExportOverlayFrame(ov, fPath);
                        }
                    }
                }
            }

            // ── 绘制背景帧 ──
            if (params.alphaOverlayBgPath) {
                ctx.clearRect(0, 0, targetWidth, targetHeight);
            } else {
                ctx.fillStyle = '#000000';
                ctx.fillRect(0, 0, targetWidth, targetHeight);
                if (contentVideoBlurBg && currentCvImg) {
                    const { cropX, cropY, cropW, cropH } = _parseCropString(contentVideoCrop);
                    const blurVal = contentVideoBlur != null ? contentVideoBlur : 40;
                    const brightnessVal = (contentVideoBrightness != null ? contentVideoBrightness : 60) / 100;
                    ctx.save();
                    ctx.filter = `blur(${blurVal}px) brightness(${brightnessVal})`;
                    _drawCroppedVideoCover(ctx, currentCvImg, cropX, cropY, cropW, cropH, targetWidth, targetHeight, bgScale, bgX, bgY, bgFlipH, bgFlipV, bgRotation);
                    ctx.restore();
                } else if (contentVideoDirectBg && currentCvImg) {
                    const { cropX, cropY, cropW, cropH } = _parseCropString(contentVideoCrop);
                    _drawCroppedVideoCover(ctx, currentCvImg, cropX, cropY, cropW, cropH, targetWidth, targetHeight, bgScale, bgX, bgY, bgFlipH, bgFlipV, bgRotation);
                } else if (currentBgImg) {
                    // 直接绘制（FFmpeg 预处理时已完成缩放与裁切）
                    ctx.drawImage(currentBgImg, 0, 0, targetWidth, targetHeight);
                }
            }

            // ── 全局蒙版：与原始预览/V2 一致，只压暗背景层 ──
            if (hasMask) {
                ctx.save();
                ctx.globalAlpha = maskOpacity;
                ctx.fillStyle = maskColor;
                ctx.fillRect(0, 0, targetWidth, targetHeight);
                ctx.restore();
            }

            // ── 绘制合并内容视频（支持四向羽化遮罩、几何遮罩与混合模式） ──
            const resolveDesign = (typeof window !== 'undefined' && typeof window.ReelsCompositeMask?.resolveDesignDimensions === 'function')
                ? window.ReelsCompositeMask.resolveDesignDimensions
                : (tw, th) => (tw > th
                    ? { designW: Math.max(2, Math.round(1080 * (tw / th)) || 1920), designH: 1080 }
                    : { designW: 1080, designH: Math.max(2, Math.round(1080 * (th / tw)) || 1920) });
            const { designW, designH } = resolveDesign(targetWidth, targetHeight);
            if (contentVideoPath && currentCvImg && !contentVideoDirectBg) {
                const imgW = currentCvImg.naturalWidth || targetWidth;
                const imgH = currentCvImg.naturalHeight || targetHeight;
                if (typeof window !== 'undefined' && window.ReelsCompositeMask?.drawCompositedContentLayer) {
                    window.ReelsCompositeMask.drawCompositedContentLayer(ctx, currentCvImg, imgW, imgH, targetWidth, targetHeight, params, {
                        designW,
                        designH,
                    });
                } else {
                    const { cropX, cropY, cropW, cropH } = _parseCropString(contentVideoCrop);
                    const sx = imgW * cropX;
                    const sy = imgH * cropY;
                    const sWidth = imgW * cropW;
                    const sHeight = imgH * cropH;

                    const cScale = (contentVideoScale || 100) / 100;

                    const baseScale = Math.min(targetWidth / sWidth, targetHeight / sHeight);
                    const finalScale = baseScale * cScale;
                    const drawW = sWidth * finalScale;
                    const drawH = sHeight * finalScale;

                    let drawX = (targetWidth - drawW) / 2;
                    let drawY = (targetHeight - drawH) / 2;

                    if (contentVideoX && contentVideoX !== 'center') {
                        const relX = parseFloat(contentVideoX);
                        if (!isNaN(relX)) Math.abs(relX) <= 1 ? drawX += targetWidth * relX : drawX += (relX / designW) * targetWidth;
                    }
                    if (contentVideoY && contentVideoY !== 'center') {
                        const relY = parseFloat(contentVideoY);
                        if (!isNaN(relY)) Math.abs(relY) <= 1 ? drawY += targetHeight * relY : drawY += (relY / designH) * targetHeight;
                    }

                    _drawImageFlipped(ctx, currentCvImg, sx, sy, sWidth, sHeight, drawX, drawY, drawW, drawH, contentVideoFlipH, contentVideoFlipV);
                }
            }

            // 预设与覆层坐标基于 1080p 基准虚拟画布设计；同比例不同分辨率（如 720p）按短边 1080 统一缩放，横屏 1920×1080 保持 1:1
            const needDesignScale = (targetWidth !== designW || targetHeight !== designH);
            ctx.save();
            if (needDesignScale) {
                ctx.scale(targetWidth / designW, targetHeight / designH);
            }

            // 环境暗部与逐字光源属于同一效果；先压暗画面，再由字幕光局部提亮。
            renderer.renderAmbientLightingBase?.(style, designW, designH);

            // ── 动态字幕 ──
            const renderSubtitle = () => {
                if (!showSubtitle) return;
                if (introDelaySec > 0 && bodyTime < 0) return;
                const hasKineticBackdrop = style.anim_in_type === 'kinetic_glow_stack' &&
                    typeof renderer.renderKineticGlowBackdrop === 'function';
                if (hasKineticBackdrop) {
                    renderer.renderKineticGlowBackdrop(style, designW, designH);
                }
                let activeSeg = null;
                if (segments && segments.length > 0) {
                    while (segCursor < segments.length - 1 && (segments[segCursor].end || 0) < bodyTime) {
                        segCursor++;
                    }
                    const cand = segments[segCursor];
                    if (cand && bodyTime >= (cand.start || 0) && bodyTime <= (cand.end || 0)) {
                        activeSeg = cand;
                    } else {
                        activeSeg = segments.find(seg => bodyTime >= (seg.start || 0) && bodyTime <= (seg.end || 0));
                    }
                }
                // Scrolling/typewriter mode: find nearest segment during gaps (same as preview logic)
                if (!activeSeg && (style.scrolling_mode || style.fullpage_typewriter || style.anim_in_type === 'rolling_rainbow_karaoke' || style.anim_in_type === 'rolling_quill_karaoke' || style.anim_in_type === 'rolling_word_escalator' || style.anim_in_type === 'free_scatter_orbit') && segments.length > 0) {
                    let best = segments[0];
                    for (const seg of segments) {
                        if ((seg.start || 0) <= bodyTime) best = seg;
                    }
                    activeSeg = best;
                }
                if (activeSeg && !window.ReelsOverlay?.isIntroSuppressingBodySubtitles?.(taskOverlays, t)) {
                    renderer.renderSubtitle(style, activeSeg, bodyTime, designW, designH, false, hasKineticBackdrop);
                }
            };

            const drawOverlayGroup = (ovGroup) => {
                if (!ovGroup || !ovGroup.length || !window.ReelsOverlay) return;
                for (const ov of ovGroup) {
                    ov._allOverlays = taskOverlays;
                    const ovStart = parseFloat(ov.start || 0);
                    const ovEnd = parseFloat(ov.end || 9999);
                    const ovT = (introDelaySec > 0 && _isBodyOvTimeSynced(ov)) ? bodyTime : t;
                    const isAutoFull = window.ReelsOverlay?.isFullDurationAutoOverlay
                        ? window.ReelsOverlay.isFullDurationAutoOverlay(ov)
                        : Boolean((ov.type === 'scroll' || ov.type === 'sticker') && ov.scroll_end_auto !== false && !(Array.isArray(ov.display_ranges) && ov.display_ranges.length));
                    // scroll / sticker 自动全程覆层不受默认 end 限制
                    if (ovT >= ovStart && (ov.type === 'scroll' || isAutoFull || ovT <= ovEnd)) {
                        // 导出时不画辅助线和选中框
                        const origSelected = ov._selected;
                        try {
                            ov._selected = false;
                            ov._exporting = true;
                            ov._exportDuration = Math.max(0.1, duration - (_isBodyOvTimeSynced(ov) ? introDelaySec : 0)); // 让 scroll 覆层知道实际正文时长
                            ov._taskSegments = segments;
                            ReelsOverlay.drawOverlay(ctx, ov, ovT, designW, designH);
                        } finally {
                            ov._selected = origSelected;
                            delete ov._exporting;
                            delete ov._taskSegments;
                        }
                    }
                }
            };

            // 1. 先绘制插片轨与独立中间装饰层【✨ 点缀与颗粒】（严格位于素材前面、T字幕与普通覆层后面，绝不遮挡字幕）
            drawOverlayGroup(middleOvs);

            // 2. 再按覆层与动态字幕的前后关系绘制 T 字幕与普通覆层
            if (overlayAboveSubtitle) renderSubtitle();
            drawOverlayGroup(regularOvs);
            if (!overlayAboveSubtitle) renderSubtitle();

            // ── AI 水印 ──
            if (typeof _drawWatermarks === 'function') {
                _drawWatermarks(ctx, designW, designH);
            }
            ctx.restore();

            // ── Canvas → Raw RGBA → FFmpeg ──
            if (framePipeline) {
                // getImageData 已经返回独立 ArrayBuffer；直接交给 IPC，避免再 slice 一次整帧。
                await framePipeline.send(_canvasToRawRGBA(canvas, true, ctx));
            } else {
                const rawBuf = _canvasToRawRGBA(canvas, false, ctx);
                const frameResult = await window.electronAPI.reelsComposeWysiwyg('frame', { sessionId, raw: rawBuf });
                const frameOk = frameResult === true || (frameResult && frameResult.ok);
                if (!frameOk) {
                    const errMsg = (frameResult && frameResult.error) || '未知编码错误';
                    throw new Error(`第 ${frameIdx + 1} 帧写入失败：${errMsg}`);
                }
            }

            // ── 进度 + UI yield ──
            if (frameIdx % Math.max(1, Math.floor(fps / 2)) === 0) {
                const pct = 20 + Math.round((frameIdx / totalFrames) * 65);
                progress(pct);
                const elapsed = (Date.now() - t0) / 1000;
                const fpsActual = (frameIdx + 1) / Math.max(0.1, elapsed);
                const eta = (totalFrames - frameIdx) / Math.max(0.1, fpsActual);
                log(`帧 ${frameIdx + 1}/${totalFrames} (${pct}%) | ${fpsActual.toFixed(1)} fps | 剩余 ~${Math.ceil(eta)}s`);
                await new Promise(r => setTimeout(r, 0)); // yield
            }
        }

        // ═══ 阶段 4: 完成编码 + 混合音频 ═══
        if (framePipeline) await framePipeline.drain();
        log('阶段4: 完成编码与音频混合...');
        progress(88);
        const result = await window.electronAPI.reelsComposeWysiwyg('finish', { sessionId });
        if (!result || result.error) throw new Error(result?.error || 'FFmpeg 编码完成失败');

        // 释放解码图片、Overlay/Renderer 离屏 Canvas 像素内存，避免长队列/长视频导出持续累积。
        clearBgFrameCache();
        try { renderer?.dispose?.(); } catch (_) { }
        try { window.ReelsOverlay?.clearRuntimeCaches?.(); } catch (_) { }
        if (currentBgImg) currentBgImg.src = '';
        if (currentCvImg) currentCvImg.src = '';
        currentBgImg = null;
        currentCvImg = null;
        for (const ov of taskOverlays || []) {
            if (ov._exportImage) ov._exportImage.src = '';
            delete ov._exportImage;
            if (ov._stickerKeyCanvas) {
                try { ov._stickerKeyCanvas.width = 0; ov._stickerKeyCanvas.height = 0; } catch (_) {}
                delete ov._stickerKeyCanvas;
            }
            _releaseExportOverlayFrame(ov, true);
            delete ov._allOverlays;
        }
        if (canvas) { canvas.width = 0; canvas.height = 0; }
        cvSeqFileList = null;

        // 清理背景帧（磁盘临时文件）
        if (framesDir) {
            await window.electronAPI.reelsComposeWysiwyg('cleanup-bg', { framesDir });
        }
        for (const ov of videoOverlays) {
            if (ov._framesDir) {
                try { await window.electronAPI.reelsComposeWysiwyg('cleanup-bg', { framesDir: ov._framesDir }); } catch (_) { }
            }
        }
        if (cvFramesDir && !cvIsImageSequence) {
            try { await window.electronAPI.reelsComposeWysiwyg('cleanup-bg', { framesDir: cvFramesDir }); } catch (_) { }
        }

        progress(100);
        const totalTime = ((Date.now() - t0) / 1000).toFixed(1);
        log(`导出完成 (${totalTime}s): ${outputPath}`);
        return { output_path: result.output_path || outputPath };

    } catch (e) {
        try { framePipeline?.abort(e); } catch (_) { }
        clearBgFrameCache();
        try { renderer?.dispose?.(); } catch (_) { }
        try { window.ReelsOverlay?.clearRuntimeCaches?.(); } catch (_) { }
        if (currentBgImg) currentBgImg.src = '';
        if (currentCvImg) currentCvImg.src = '';
        currentBgImg = null;
        currentCvImg = null;
        for (const ov of taskOverlays || []) {
            if (ov._exportImage) ov._exportImage.src = '';
            delete ov._exportImage;
            if (ov._stickerKeyCanvas) {
                try { ov._stickerKeyCanvas.width = 0; ov._stickerKeyCanvas.height = 0; } catch (_) {}
                delete ov._stickerKeyCanvas;
            }
            _releaseExportOverlayFrame(ov, true);
            delete ov._allOverlays;
        }
        if (canvas) { canvas.width = 0; canvas.height = 0; }
        cvSeqFileList = null;
        try { await window.electronAPI.reelsComposeWysiwyg('abort', { sessionId }); } catch (_) { }
        if (framesDir) {
            try { await window.electronAPI.reelsComposeWysiwyg('cleanup-bg', { framesDir }); } catch (_) { }
        }
        for (const ov of videoOverlays) {
            if (ov._framesDir) {
                try { await window.electronAPI.reelsComposeWysiwyg('cleanup-bg', { framesDir: ov._framesDir }); } catch (_) { }
            }
        }
        if (cvFramesDir && !cvIsImageSequence) {
            try { await window.electronAPI.reelsComposeWysiwyg('cleanup-bg', { framesDir: cvFramesDir }); } catch (_) { }
        }
        if (e && e.message === '__CANCELLED__') {
            log('导出已取消，资源已清理');
            return { cancelled: true };
        }
        throw e;
    }
}

function _isImageFile(filePath) {
    const ext = (filePath || '').split('.').pop().toLowerCase();
    return ['jpg', 'jpeg', 'png', 'webp', 'bmp'].includes(ext);
}

if (typeof window !== 'undefined') {
    window.reelsWysiwygExport = reelsWysiwygExport;
}
