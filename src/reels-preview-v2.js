/**
 * reels-preview-v2.js - independent Batch Reels preview window.
 *
 * This module intentionally does not reuse the legacy preview media elements or
 * playback state. It reads the current task/style and renders into its own
 * canvas so it can evolve without destabilizing the original preview.
 */
(function () {
    'use strict';

    const PREVIEW_ID = 'reels-preview-v2-root';
    const BTN_ID = 'reels-preview-v2-open-btn';
    const DEFAULT_W = 1080;
    const DEFAULT_H = 1920;

    const state = {
        root: null,
        canvas: null,
        renderer: null,
        bgVideo: null,
        bgFadeVideo: null,
        audio: null,
        bgmAudio: null,
        ambientAudio: null,
        introAudio: null,
        contentVideo: null,
        hookVideo: null,
        coverVideo: null,
        bgImage: null,
        bgPoster: null,
        contentImage: null,
        hookImage: null,
        hookPoster: null,
        coverImage: null,
        multiBgImages: new Map(),
        raf: null,
        loopTimer: null,
        isOpen: false,
        isPlaying: false,
        startedAt: 0,
        pausedAt: 0,
        duration: 0,
        taskSig: '',
        bgSig: '',
        audioSig: '',
        bgmSig: '',
        ambientSig: '',
        introAudioSig: '',
        contentSig: '',
        hookSig: '',
        coverSig: '',
        dragSeek: false,
        seekFrameLock: null,
        seekFrameToken: 0,
        legacyEls: [],
        resizeObserver: null,
        lastLegacyTime: null,
        viewScale: 1,
        panX: 0,
        panY: 0,
        panning: false,
        panStartX: 0,
        panStartY: 0,
        panOrigX: 0,
        panOrigY: 0,
        cvSelected: false,
        cvDragMode: 'auto', // 'auto' | 'box' | 'inner' | 'stage'
        cvDrag: null,
        audioCtx: null,
        mediaSources: new Map(),
        gainNodes: new Map(),
        audioFxNodes: [],
        audioFxSig: '',
        recoveryTimer: null,
        recoveryAttempts: 0,
        recoveryInProgress: false,
        wasDocumentHidden: false,
        isFullscreenFallback: false,
        _wasIntroRestricted: null,
        compatUrlMap: new Map(),
        compatPending: new Map(),
        compatFailed: new Map(),
        compatProgressMap: new Map(),
        compatNoticeTimer: null,
        compatNoticeState: null,
        _unsubscribeCompatProgress: null,
        fluidProxyEnabled: (() => {
            try { return localStorage.getItem('videokit_rpv2_fluid_proxy') !== '0'; } catch (_) { return true; }
        })(),
        fluidUrlMap: new Map(),
        fluidPending: new Map(),
        fluidBypassed: new Set(),
        _bgFadeActive: false,
        _multiSegCacheSig: '',
        _multiSegCacheVal: null,
        _blurCanvas: null,
        _blurCtx: null,
        _scrubRaf: null,
        _pendingScrubRatio: null,
    };
    const watermarkImageCache = new Map();
    const REVERB_PRESETS = {
        room: { decay: 0.8, duration: 0.6 },
        hall: { decay: 2.0, duration: 1.5 },
        church: { decay: 4.0, duration: 3.0 },
        plate: { decay: 1.2, duration: 1.0 },
        echo: { decay: 1.5, duration: 0.8 },
    };

    function init() {
        injectStyles();
        installOpenButton();
        if (!state._unsubscribeCompatProgress && typeof window.electronAPI?.onCompatPreviewProgress === 'function') {
            state._unsubscribeCompatProgress = window.electronAPI.onCompatPreviewProgress(handleCompatProgressEvent);
        }
        // V2 是默认预览；用户仍可通过工具栏按钮切回原预览。
        open();
    }

    function installOpenButton() {
        if (document.getElementById(BTN_ID)) return;

        const oldToolbarTitle = Array.from(document.querySelectorAll('#reels-col-preview span'))
            .find(el => String(el.textContent || '').includes('预览窗口'));
        const toolbar = oldToolbarTitle ? oldToolbarTitle.parentElement : null;

        const btn = document.createElement('button');
        btn.id = BTN_ID;
        btn.type = 'button';
        btn.className = 'btn btn-secondary';
        btn.textContent = '切到 V2';
        btn.title = '在当前预览区域切换新/旧预览';
        btn.addEventListener('click', toggleInlinePreview);

        if (toolbar) {
            btn.style.cssText = 'padding:2px 8px;font-size:10px;background:rgba(76,158,255,0.16);border:1px solid rgba(76,158,255,0.35);color:#9fc7ff;';
            const spacer = toolbar.querySelector('span[style*="flex:1"]');
            toolbar.insertBefore(btn, spacer || toolbar.children[1] || null);
        } else {
            btn.className = 'rpv2-floating-open';
            document.body.appendChild(btn);
        }
    }

    function injectStyles() {
        if (document.getElementById('reels-preview-v2-style')) return;
        const style = document.createElement('style');
        style.id = 'reels-preview-v2-style';
        style.textContent = `
            #${PREVIEW_ID} {
                display: none;
                flex: 1;
                min-height: 0;
                min-width: 0;
                width: 100%;
                max-width: 100%;
                box-sizing: border-box;
                background: #07090d;
                color: #e8edf7;
                font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
                overflow: hidden;
            }
            #${PREVIEW_ID}.open { display: flex; flex-direction: column; }
            .rpv2-window {
                width: 100%;
                max-width: 100%;
                height: 100%;
                min-height: 0;
                min-width: 0;
                display: grid;
                grid-template-rows: minmax(0, 1fr) auto;
                background: #11151d;
                overflow: hidden;
            }
            .rpv2-controls {
                display: flex;
                align-items: center;
                flex-wrap: wrap;
                gap: 6px;
                min-width: 0;
                max-width: 100%;
                padding: 8px 10px;
                box-sizing: border-box;
                background: #171c26;
                border-top: 1px solid rgba(142,157,185,0.16);
                overflow: hidden;
            }
            .rpv2-stage-wrap {
                position: relative;
                min-width: 0;
                min-height: 0;
                display: grid;
                place-items: center;
                overflow: hidden;
                background: #07090d;
                cursor: grab;
            }
            .rpv2-stage-wrap.panning { cursor: grabbing; }
            .rpv2-cv-bar {
                position: absolute;
                top: 10px;
                left: 50%;
                transform: translateX(-50%);
                z-index: 8;
                display: none;
                align-items: center;
                gap: 4px;
                padding: 3px;
                border-radius: 999px;
                background: rgba(15,23,42,0.88);
                backdrop-filter: blur(8px);
                border: 1px solid rgba(148,163,184,0.28);
                box-shadow: 0 6px 20px rgba(0,0,0,0.45);
                max-width: calc(100% - 20px);
                overflow-x: auto;
            }
            .rpv2-cv-btn {
                padding: 3px 9px;
                font-size: 11px;
                border: none;
                border-radius: 999px;
                background: transparent;
                color: #94a3b8;
                cursor: pointer;
                white-space: nowrap;
                font-weight: 500;
            }
            .rpv2-cv-btn:hover { color: #e2e8f0; background: rgba(148,163,184,0.12); }
            .rpv2-cv-btn.is-active { background: rgba(56,189,248,0.28); color: #e0f2fe; font-weight: 700; }
            .rpv2-cv-btn.is-inner.is-active { background: rgba(245,158,11,0.34); color: #fef3c7; font-weight: 700; }
            .rpv2-stage {
                position: relative;
                width: 270px;
                height: 480px;
                max-width: calc(100% - 16px);
                max-height: calc(100% - 16px);
                aspect-ratio: 9 / 16;
                background: #000;
                box-shadow: 0 0 0 1px rgba(255,255,255,0.08), 0 18px 60px rgba(0,0,0,0.5);
                transform-origin: center center;
                will-change: transform;
            }
            .rpv2-stage canvas {
                width: 100%;
                height: 100%;
                display: block;
            }
            .rpv2-empty {
                position: absolute;
                inset: 0;
                display: none;
                align-items: center;
                justify-content: center;
                color: rgba(232,237,247,0.52);
                font-size: 13px;
                text-align: center;
                padding: 24px;
                pointer-events: none;
            }
            .rpv2-icon-btn {
                width: 28px;
                height: 28px;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                flex: 0 0 28px;
                border: 1px solid rgba(142,157,185,0.28);
                background: rgba(255,255,255,0.04);
                color: #e8edf7;
                border-radius: 5px;
                cursor: pointer;
                font-size: 13px;
            }
            .rpv2-icon-btn:hover { background: rgba(255,255,255,0.09); }
            .rpv2-icon-btn.is-active {
                background: rgba(245,158,11,0.25);
                border-color: #f59e0b;
                color: #fde68a;
            }
            .rpv2-icon-btn[data-action="fullscreen"],
            .rpv2-icon-btn[data-action="fluid-proxy"] {
                width: auto;
                min-width: 28px;
                flex: 0 0 auto;
                padding: 0 7px;
                font-size: 11px;
                font-weight: 600;
            }
            .rpv2-icon-btn.rpv2-hw-btn.is-active {
                background: rgba(16,185,129,0.22);
                border-color: rgba(52,211,153,0.65);
                color: #a7f3d0;
            }
            #${PREVIEW_ID}.is-fullscreen,
            #${PREVIEW_ID}:fullscreen {
                position: fixed !important;
                inset: 0 !important;
                width: 100vw !important;
                height: 100vh !important;
                max-width: none !important;
                max-height: none !important;
                z-index: 99990 !important;
                margin: 0 !important;
                background: #05070b;
            }
            #${PREVIEW_ID}.is-fullscreen .rpv2-window,
            #${PREVIEW_ID}:fullscreen .rpv2-window {
                width: 100%;
                height: 100%;
            }
            .rpv2-pill {
                position: relative;
                font-size: 10px;
                color: #8fb4ff;
                border: 1px solid rgba(143,180,255,0.3);
                background: rgba(143,180,255,0.08);
                padding: 2px 7px;
                border-radius: 4px;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
                flex: 1 1 160px;
                min-width: 110px;
                max-width: 265px;
                font-variant-numeric: tabular-nums;
            }
            .rpv2-pill.is-transcoding {
                color: #e0f2fe;
                border-color: rgba(56,189,248,0.65);
                background: linear-gradient(90deg, rgba(56,189,248,0.38) var(--rpv2-prog, 0%), rgba(15,23,42,0.55) var(--rpv2-prog, 0%));
            }
            .rpv2-pill.is-transcode-done {
                color: #a7f3d0;
                border-color: rgba(52,211,153,0.6);
                background: rgba(16,185,129,0.2);
            }
            .rpv2-pill.is-transcode-err {
                color: #fecaca;
                border-color: rgba(248,113,113,0.6);
                background: rgba(239,68,68,0.18);
            }
            .rpv2-transcode-hud {
                position: absolute;
                top: 10px;
                left: 10px;
                z-index: 9;
                display: none;
                flex-direction: column;
                gap: 5px;
                min-width: 240px;
                max-width: min(360px, calc(100% - 20px));
                padding: 8px 11px;
                border-radius: 8px;
                background: rgba(10,15,26,0.9);
                backdrop-filter: blur(8px);
                border: 1px solid rgba(56,189,248,0.42);
                box-shadow: 0 8px 24px rgba(0,0,0,0.48);
                color: #e2e8f0;
                font-size: 11px;
                pointer-events: none;
            }
            .rpv2-transcode-hud.is-visible { display: flex; }
            .rpv2-transcode-hud.is-done {
                border-color: rgba(52,211,153,0.55);
                background: rgba(6,40,30,0.92);
            }
            .rpv2-transcode-hud.is-err {
                border-color: rgba(248,113,113,0.65);
                background: rgba(48,12,18,0.92);
            }
            .rpv2-hud-top {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                font-weight: 600;
            }
            .rpv2-hud-pct {
                font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
                font-variant-numeric: tabular-nums;
                color: #7dd3fc;
                flex: 0 0 auto;
            }
            .rpv2-transcode-hud.is-done .rpv2-hud-pct { color: #6ee7b7; }
            .rpv2-transcode-hud.is-err .rpv2-hud-pct { color: #fca5a5; }
            .rpv2-hud-track {
                width: 100%;
                height: 5px;
                border-radius: 999px;
                background: rgba(148,163,184,0.22);
                overflow: hidden;
            }
            .rpv2-hud-fill {
                height: 100%;
                width: 0%;
                border-radius: 999px;
                background: linear-gradient(90deg, #38bdf8, #34d399);
                transition: width 0.16s ease-out;
            }
            .rpv2-hud-fill.is-indeterminate {
                width: 45% !important;
                animation: rpv2HudSlide 1.15s ease-in-out infinite;
            }
            @keyframes rpv2HudSlide {
                0% { transform: translateX(-110%); }
                100% { transform: translateX(240%); }
            }
            .rpv2-hud-sub {
                font-size: 10px;
                line-height: 1.35;
                color: #94a3b8;
            }
            .rpv2-time {
                flex: 0 0 88px;
                text-align: center;
                font: 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
                color: #b6c1d4;
            }
            .rpv2-seek {
                flex: 1 1 110px;
                min-width: 80px;
                max-width: 100%;
                accent-color: #6ea8ff;
            }
            .rpv2-zoom-label {
                width: 38px;
                text-align: center;
                font-size: 10px;
                color: #9aa8bd;
                font-variant-numeric: tabular-nums;
                flex: 0 0 38px;
            }
            .rpv2-check {
                display: inline-flex;
                align-items: center;
                gap: 5px;
                font-size: 11px;
                color: #b6c1d4;
                white-space: nowrap;
                flex: 0 0 auto;
            }
            @media (max-width: 520px) {
                .rpv2-check { display: none; }
                .rpv2-pill { flex-basis: 120px; max-width: 170px; }
                .rpv2-time { flex-basis: 82px; font-size: 10px; }
                .rpv2-seek { flex-basis: 90px; }
            }
            .rpv2-media {
                position: absolute;
                left: 0;
                top: 0;
                width: 2px;
                height: 2px;
                /* Chromium may suspend a fully transparent video decoder. */
                opacity: 0.002;
                pointer-events: none;
            }
            .rpv2-floating-open {
                position: fixed;
                right: 18px;
                bottom: 18px;
                z-index: 9990;
                padding: 7px 10px;
                border: 1px solid rgba(76,158,255,0.4);
                background: #162033;
                color: #cfe0ff;
                border-radius: 6px;
                cursor: pointer;
            }
        `;
        document.head.appendChild(style);
    }

    function ensureDom() {
        if (state.root) return state.root;

        const root = document.createElement('div');
        root.id = PREVIEW_ID;
        root.innerHTML = `
            <div class="rpv2-window" aria-label="V2 预览">
                <div class="rpv2-stage-wrap">
                    <div class="rpv2-transcode-hud" data-role="transcode-hud">
                        <div class="rpv2-hud-top">
                            <span data-role="hud-title">正在转码兼容预览…</span>
                            <span class="rpv2-hud-pct" data-role="hud-pct">0%</span>
                        </div>
                        <div class="rpv2-hud-track"><div class="rpv2-hud-fill is-indeterminate" data-role="hud-fill"></div></div>
                        <div class="rpv2-hud-sub" data-role="hud-sub">仅用于预览播放器兼容；正式导出直接渲染原画母片</div>
                    </div>
                    <div class="rpv2-cv-bar" data-role="cv-bar">
                        <button type="button" class="rpv2-cv-btn is-active" data-cv-mode="auto" title="点覆层拖覆层，点前景拖前景；拖四角可调大小，Alt+拖拽可移圈内">✋ 移前景/框</button>
                        <button type="button" class="rpv2-cv-btn is-inner" data-cv-mode="inner" title="保持圆圈/遮罩框不动，直接拖动与滚轮/拖角缩放圈内视频">🎯 移圈内画面</button>
                        <button type="button" class="rpv2-cv-btn" data-cv-action="reset-inner" title="恢复圈内画面居中与100%">↺ 圈内居中</button>
                        <button type="button" class="rpv2-cv-btn" data-cv-mode="stage" title="锁定画面只平移预览视野">🔍 画布</button>
                    </div>
                    <div class="rpv2-stage" data-role="stage">
                        <canvas data-role="canvas"></canvas>
                        <div class="rpv2-empty" data-role="empty">请选择一个 Reels 任务</div>
                    </div>
                    <video class="rpv2-media" data-role="bg-video" playsinline preload="auto" crossorigin="anonymous" loop></video>
                    <video class="rpv2-media" data-role="bg-fade-video" playsinline preload="auto" crossorigin="anonymous" loop></video>
                    <video class="rpv2-media" data-role="content-video" playsinline preload="auto" crossorigin="anonymous" loop></video>
                    <video class="rpv2-media" data-role="hook-video" playsinline preload="auto" crossorigin="anonymous" muted></video>
                    <video class="rpv2-media" data-role="cover-video" playsinline preload="auto" crossorigin="anonymous" muted></video>
                    <audio class="rpv2-media" data-role="audio" preload="auto" crossorigin="anonymous"></audio>
                    <audio class="rpv2-media" data-role="bgm-audio" preload="auto" crossorigin="anonymous" loop></audio>
                    <audio class="rpv2-media" data-role="ambient-audio" preload="auto" crossorigin="anonymous" loop></audio>
                    <audio class="rpv2-media" data-role="intro-audio" preload="auto" crossorigin="anonymous"></audio>
                </div>
                <div class="rpv2-controls">
                    <span class="rpv2-pill" data-role="title">V2 预览</span>
                    <button class="rpv2-icon-btn" data-action="play" title="播放/暂停">▶</button>
                    <div class="rpv2-time" data-role="time">00:00/00:00</div>
                    <input class="rpv2-seek" data-role="seek" type="range" min="0" max="1000" value="0" step="1">
                    <label class="rpv2-check" title="点击左侧任务列表中的视频时是否自动开始播放（关闭后点击任务仅切换首帧不自动播放）"><input data-role="click-autoplay" type="checkbox" checked>自动播放</label>
                    <label class="rpv2-check" title="循环播放"><input data-role="loop" type="checkbox" checked>循环</label>
                    <label class="rpv2-check" title="预览与导出字幕总开关：关闭后，导出的视频也不会带字幕"><input data-role="subs" type="checkbox" checked>字幕(关闭=导出不带)</label>
                    <label class="rpv2-check" title="预览与导出覆层总开关：关闭后，导出的视频也不会带普通覆层（不影响点缀、小图标与开场）"><input data-role="overlays" type="checkbox" checked>覆层(关闭=导出不带)</label>
                    <label class="rpv2-check" title="预览与导出点缀/颗粒总开关：勾选时预览并导出点缀层；关闭后不预览且导出的视频也不带点缀层"><input data-role="decor" type="checkbox" checked>点缀(关闭=导出不带)</label>
                    <label class="rpv2-check" title="预览与导出画面小图标总开关：独立控制 40 款小图标贴纸，不受覆层开关影响"><input data-role="stickers" type="checkbox" checked>小图标</label>
                    <label class="rpv2-check" title="预览与导出开场效果总开关：独立控制视频开场效果，不受覆层/点缀开关影响"><input data-role="intro" type="checkbox" checked>开场</label>
                    <button class="rpv2-icon-btn" data-action="fit" title="适应窗口">适</button>
                    <button class="rpv2-icon-btn" data-action="zoom-out" title="缩小">−</button>
                    <span class="rpv2-zoom-label" data-role="zoom-label">100%</span>
                    <button class="rpv2-icon-btn" data-action="zoom-in" title="放大">+</button>
                    <button class="rpv2-icon-btn" data-action="zoom-reset" title="1:1">1:1</button>
                    <button class="rpv2-icon-btn rpv2-hw-btn ${state.fluidProxyEnabled ? 'is-active' : ''}" data-action="fluid-proxy" title="GPU 硬件加速智能代理预览：重型 4K/MOV 素材自动调用显卡 QuickSync/NVENC 生成短关键帧流畅代理，秒拖不卡；正式导出仍 100% 使用原画母片">${state.fluidProxyEnabled ? '⚡ 流畅硬解' : '🎯 原画直解'}</button>
                    <button class="rpv2-icon-btn" data-action="refresh" title="重新加载当前任务">↻</button>
                    <button class="rpv2-icon-btn" data-action="fullscreen" title="全屏观看预览 (快捷键 Ctrl+F)">⛶ 全屏</button>
                </div>
            </div>
        `;
        mountInlineRoot(root);

        state.root = root;
        state.canvas = root.querySelector('[data-role="canvas"]');
        state.bgVideo = root.querySelector('[data-role="bg-video"]');
        state.bgFadeVideo = root.querySelector('[data-role="bg-fade-video"]');
        state.audio = root.querySelector('[data-role="audio"]');
        state.bgmAudio = root.querySelector('[data-role="bgm-audio"]');
        state.ambientAudio = root.querySelector('[data-role="ambient-audio"]');
        state.introAudio = root.querySelector('[data-role="intro-audio"]');
        state.contentVideo = root.querySelector('[data-role="content-video"]');
        state.hookVideo = root.querySelector('[data-role="hook-video"]');
        state.coverVideo = root.querySelector('[data-role="cover-video"]');

        state.canvas.width = getTargetWidth();
        state.canvas.height = getTargetHeight();
        state.renderer = window.ReelsCanvasRenderer ? new window.ReelsCanvasRenderer(state.canvas) : null;

        root.querySelector('[data-action="refresh"]')?.addEventListener('click', () => recoverMedia('manual-refresh', true));
        root.querySelector('[data-action="fluid-proxy"]')?.addEventListener('click', () => toggleFluidProxyMode());
        root.querySelector('[data-action="fullscreen"]')?.addEventListener('click', () => toggleFullscreen());
        const cvBar = root.querySelector('[data-role="cv-bar"]');
        if (cvBar) {
            cvBar.addEventListener('mousedown', (e) => e.stopPropagation());
            cvBar.addEventListener('wheel', (e) => e.stopPropagation());
            cvBar.querySelectorAll('[data-cv-mode]').forEach((btn) => {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    setCvDragMode(btn.dataset.cvMode || 'auto');
                });
            });
            cvBar.querySelector('[data-cv-action="reset-inner"]')?.addEventListener('click', (e) => {
                e.stopPropagation();
                resetCvInnerMask();
            });
        }
        root.querySelector('[data-action="fit"]').addEventListener('click', () => fitStage(true));
        root.querySelector('[data-action="zoom-in"]').addEventListener('click', () => zoomView(1.25));
        root.querySelector('[data-action="zoom-out"]').addEventListener('click', () => zoomView(0.8));
        root.querySelector('[data-action="zoom-reset"]').addEventListener('click', resetZoomOneToOne);
        root.querySelector('[data-action="play"]').addEventListener('click', togglePlay);
        for (const [role, exportId, handlerName] of [
            ['subs', 'reels-subtitle-toggle', 'reelsOnSubtitleToggleChange'],
            ['overlays', 'reels-overlay-toggle', 'reelsOnOverlayToggleChange'],
            ['decor', 'reels-decor-toggle', 'reelsOnDecorToggleChange'],
            ['stickers', 'reels-sticker-toggle', 'reelsOnStickerToggleChange'],
            ['intro', 'reels-intro-toggle', 'reelsOnIntroToggleChange'],
        ]) {
            const toggleEl = root.querySelector(`[data-role="${role}"]`);
            const exportToggle = document.getElementById(exportId);
            if (toggleEl && exportToggle) toggleEl.checked = exportToggle.checked;
            toggleEl?.addEventListener('change', () => {
                if (exportToggle) exportToggle.checked = toggleEl.checked;
                if (typeof window[handlerName] === 'function') {
                    window[handlerName](exportToggle || toggleEl);
                }
                requestRender();
            });
        }
        root.querySelector('[data-role="seek"]').addEventListener('input', onSeekInput);
        root.querySelector('[data-role="seek"]').addEventListener('pointerdown', () => { state.dragSeek = true; });
        root.querySelector('[data-role="seek"]').addEventListener('pointerup', () => { state.dragSeek = false; });
        const clickAutoplayEl = root.querySelector('[data-role="click-autoplay"]');
        if (clickAutoplayEl) {
            if (typeof window.reelsIsClickAutoplayEnabled === 'function') {
                clickAutoplayEl.checked = window.reelsIsClickAutoplayEnabled();
            } else {
                try {
                    const raw = localStorage.getItem('videokit_reels_click_autoplay');
                    clickAutoplayEl.checked = !(raw === '0' || raw === 'false');
                } catch (_) {}
            }
            clickAutoplayEl.addEventListener('change', () => {
                if (typeof window.reelsSetClickAutoplayEnabled === 'function') {
                    window.reelsSetClickAutoplayEnabled(clickAutoplayEl.checked);
                } else {
                    try { localStorage.setItem('videokit_reels_click_autoplay', clickAutoplayEl.checked ? '1' : '0'); } catch (_) {}
                }
            });
        }
        root.querySelector('[data-role="loop"]').addEventListener('change', syncLoopFlags);
        syncLoopFlags();
        setupPanZoomHandlers();
        setupFitObserver();

        for (const media of [state.bgVideo, state.bgFadeVideo, state.audio, state.bgmAudio, state.ambientAudio, state.introAudio, state.contentVideo, state.hookVideo, state.coverVideo]) {
            media.addEventListener('loadedmetadata', () => {
                const activeTask = getTask();
                const rs = window._reelsState;
                if (rs && media.duration > 0 && Number.isFinite(media.duration)) {
                    if (!rs._mediaDurations) rs._mediaDurations = {};
                    if (media === state.audio && activeTask?.audioPath) {
                        rs._mediaDurations[activeTask.audioPath] = media.duration;
                    } else if (media === state.bgVideo && !media.dataset.multiPath) {
                        const bgPath = activeTask?.bgPath || activeTask?.videoPath || '';
                        if (bgPath) rs._mediaDurations[bgPath] = media.duration;
                    } else if (media === state.contentVideo && activeTask?.contentVideoPath) {
                        rs._mediaDurations[activeTask.contentVideoPath] = media.duration;
                    } else if (media === state.hookVideo) {
                        const trimStart = Math.max(0, numberOr(activeTask?.hookTrimStart, 0));
                        const trimEndRaw = numberOr(activeTask?.hookTrimEnd, 0);
                        const trimEnd = trimEndRaw > trimStart ? trimEndRaw : media.duration;
                        const speed = Math.max(0.01, numberOr(activeTask?.hookSpeed, 1));
                        rs.hookDuration = Math.max(0, trimEnd - trimStart) / speed;
                        rs.hookVideoReady = true;
                        // 暂停态下主动推进到首个可解码时间点，确保 Chromium 立即解出首帧 (readyState >= 2)
                        if (!state.isPlaying && media.readyState < 2 && media.duration > 0.05) {
                            const initTarget = clamp(Math.max(trimStart, 0.01), 0, Math.max(0.01, media.duration - 0.02));
                            try {
                                if (Math.abs((media.currentTime || 0) - initTarget) > 0.004) {
                                    media.currentTime = initTarget;
                                }
                            } catch (_) {}
                        }
                    }
                }
                if ((media === state.bgVideo || media === state.bgFadeVideo) && media.dataset.multiPath && media.duration > 0) {
                    if (rs) {
                        if (!rs._multiBgDurations) rs._multiBgDurations = {};
                        rs._multiBgDurations[media.dataset.multiPath] = media.duration;
                    }
                }
                state._multiSegCacheSig = '';
                state.duration = computeDuration();
                syncMediaToTime(getCurrentTime());
                window.reelsSyncTimelineFromPreview?.(activeTask, state.duration);
                render();
            });
            media.addEventListener('seeked', () => {
                if (Number.isFinite(media._rpv2PendingSeek)) {
                    const nextTarget = media._rpv2PendingSeek;
                    media._rpv2PendingSeek = null;
                    if (Math.abs((media.currentTime || 0) - nextTarget) > 0.025) {
                        try {
                            media.currentTime = nextTarget;
                            return;
                        } catch (_) {}
                    }
                }
                releaseSeekFrameWhenReady();
            });
            media.addEventListener('loadeddata', () => {
                markMediaHealthy();
                if (media === state.hookVideo && state.isOpen) render();
            });
            media.addEventListener('canplay', () => {
                markMediaHealthy();
                releaseSeekFrameWhenReady();
                if (state.isOpen && state.isPlaying) playMedia();
            });
            if (media.tagName === 'VIDEO') {
                media.dataset.rpv2ManagedCompat = 'true';
                media.addEventListener('error', () => {
                    // 文件不存在、编码不支持时，先尝试按需生成兼容 SDR MP4 预览并自动恢复；
                    // 仅当转码仍失败或目标本身是目录/缺失时保留诊断信息。
                    if (!media.getAttribute('src')) return;
                    const code = media.error?.code || 0;
                    const source = media.currentSrc || media.getAttribute('src') || '(空来源)';
                    console.error(`[PreviewV2] ${media.dataset.role || 'video'} 无法读取 (code ${code}): ${source}`);
                    requestCompatibleVideoFallback(media, code, source);
                });
                media.addEventListener('stalled', () => {
                    if (media.readyState >= 2 || media.seeking) return;
                    scheduleMediaRecovery(`stalled:${media.dataset.role || 'video'}`, false, 3200);
                });
            } else if (media.tagName === 'AUDIO' && (media === state.audio || media === state.bgmAudio)) {
                media.addEventListener('error', () => {
                    if (!media.getAttribute('src')) return;
                    const code = media.error?.code || 0;
                    const source = media.currentSrc || media.getAttribute('src') || '(空来源)';
                    console.error(`[PreviewV2] ${media.dataset.role || 'audio'} 无法解码或读取 (code ${code}): ${source}`);
                    requestCompatibleAudioFallback(media, code, source);
                });
            }
            media.addEventListener('ended', onMediaEnded);
        }

        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                state.wasDocumentHidden = true;
                return;
            }
            if (state.wasDocumentHidden) {
                state.wasDocumentHidden = false;
                startLoop();
                scheduleMediaRecovery('window-visible', true, 120);
            }
        });
        window.addEventListener('focus', () => {
            startLoop();
            if (!document.hidden) scheduleMediaRecovery('window-focus', false, 120);
        });

        document.addEventListener('fullscreenchange', () => {
            if (!document.fullscreenElement && state.isFullscreenFallback && !state.root?.classList.contains('is-fullscreen')) {
                state.isFullscreenFallback = false;
            }
            if (state.root && document.fullscreenElement !== state.root && !state.isFullscreenFallback) {
                state.root.classList.remove('is-fullscreen');
            }
            updateFullscreenButton();
            requestAnimationFrame(() => fitStage(false));
        });

        document.addEventListener('keydown', (e) => {
            if (!state.isOpen) return;
            const modCtrl = (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey;
            if (modCtrl && (e.key === 'f' || e.key === 'F')) {
                if (e.defaultPrevented) return;
                const visibleInLayout = Boolean(state.root && (state.root.offsetParent !== null || isFullscreen()));
                if (!visibleInLayout) return;
                e.preventDefault();
                e.stopPropagation();
                toggleFullscreen();
                return;
            }
            if (e.key === 'Escape') {
                if (isFullscreen()) {
                    e.preventDefault();
                    e.stopPropagation();
                    toggleFullscreen(false);
                }
                return;
            }
            if (e.key === ' ' && !isEditable(e.target)) {
                e.preventDefault();
                togglePlay();
            }
        });

        return root;
    }

    function mountInlineRoot(root) {
        const viewport = document.getElementById('reels-preview-viewport');
        const host = viewport && viewport.parentElement ? viewport.parentElement : document.body;
        if (viewport && viewport.nextSibling) {
            host.insertBefore(root, viewport.nextSibling);
        } else {
            host.appendChild(root);
        }
        state.legacyEls = [
            document.getElementById('reels-preview-viewport'),
            document.getElementById('reels-preview-play')?.closest('div'),
            document.getElementById('reels-preview-text'),
            ...getLegacyToolbarZoomEls(),
        ].filter(Boolean);
    }

    function toggleInlinePreview() {
        if (state.isOpen) close();
        else open();
    }

    function hibernateLegacyPreviewMedia() {
        const ids = [
            'reels-preview-video',
            'reels-preview-video-fade',
            'reels-preview-contentvideo',
            'reels-preview-hook-video',
            'reels-preview-audio',
        ];
        for (const id of ids) {
            const el = document.getElementById(id);
            if (!el) continue;
            try {
                el._reelsPreviewCleanup?.();
                el.pause?.();
                if (el.getAttribute?.('src')) {
                    el.removeAttribute('src');
                    el.load?.();
                }
            } catch (_) {}
        }
        const rs = window._reelsState;
        if (rs?._bgmAudioEl) {
            try {
                rs._bgmAudioEl.pause?.();
                if (rs._bgmAudioEl.getAttribute?.('src')) rs._bgmAudioEl.removeAttribute('src');
            } catch (_) {}
        }
    }

    function open() {
        ensureDom();
        setLegacyVisible(false);
        hibernateLegacyPreviewMedia();
        state.root.classList.add('open');
        state.isOpen = true;
        updateModeButton();
        updateFluidProxyButton();
        queueFitStage();
        loadCurrentTask(true);
        startLoop();
    }

    function close() {
        if (isFullscreen()) toggleFullscreen(false);
        state.isOpen = false;
        state.root?.classList.remove('open');
        setLegacyVisible(true);
        pauseMedia();
        disconnectAudioGraph();
        state.isPlaying = false;
        if (state.raf) cancelAnimationFrame(state.raf);
        state.raf = null;
        clearTimeout(state.loopTimer);
        state.loopTimer = null;
        updatePlayButton();
        updateModeButton();
        const rs = window._reelsState;
        if (typeof window.reelsSelectTask === 'function' && rs && Number.isInteger(rs.selectedIdx) && rs.selectedIdx >= 0) {
            try { window.reelsSelectTask(rs.selectedIdx); } catch (_) {}
        }
    }

    function setupFitObserver() {
        if (state.resizeObserver || typeof ResizeObserver === 'undefined') return;
        const wrap = state.root?.querySelector('.rpv2-stage-wrap');
        if (!wrap) return;
        state.resizeObserver = new ResizeObserver(() => fitStage());
        state.resizeObserver.observe(wrap);
        window.addEventListener('resize', queueFitStage);
    }

    function setLegacyVisible(visible) {
        if (!state.legacyEls.length) {
            state.legacyEls = [
                document.getElementById('reels-preview-viewport'),
                document.getElementById('reels-preview-play')?.closest('div'),
                document.getElementById('reels-preview-text'),
                ...getLegacyToolbarZoomEls(),
            ].filter(Boolean);
        }
        for (const el of state.legacyEls) {
            if (!el) continue;
            if (visible) {
                const previous = el.dataset.rpv2PreviousDisplay;
                el.style.display = previous || '';
                delete el.dataset.rpv2PreviousDisplay;
            } else {
                if (el.dataset.rpv2PreviousDisplay === undefined) {
                    el.dataset.rpv2PreviousDisplay = el.style.display || '';
                }
                el.style.display = 'none';
            }
        }
    }

    function getLegacyToolbarZoomEls() {
        const root = document.getElementById('reels-col-preview');
        if (!root) return [];
        return Array.from(root.querySelectorAll('#reels-preview-zoom-label, button[onclick^="reelsPreviewZoom"]'));
    }

    function updateModeButton() {
        const btn = document.getElementById(BTN_ID);
        if (!btn) return;
        btn.textContent = state.isOpen ? '切回原预览' : '切到 V2';
        btn.title = state.isOpen ? '切回原来的预览窗口' : '切换到新的 V2 预览';
    }

    function startLoop() {
        if (!state.isOpen) return;
        if (state.raf) cancelAnimationFrame(state.raf);
        clearTimeout(state.loopTimer);
        state.raf = null;
        state.loopTimer = null;
        const tick = () => {
            state.raf = null;
            state.loopTimer = null;
            if (!state.isOpen) return;
            // Keep audio/media clocks intact, but avoid painting occluded windows.
            if (document.hidden) {
                state.loopTimer = setTimeout(tick, 1000);
                return;
            }
            loadCurrentTask(false);
            render();
            if (state.isPlaying) state.raf = requestAnimationFrame(tick);
            else state.loopTimer = setTimeout(tick, document.hasFocus() ? 250 : 1000);
        };
        state.raf = requestAnimationFrame(tick);
    }

    function loadCurrentTask(force) {
        const task = getTask();
        const sig = makeTaskSignature(task);
        if (!force && sig === state.taskSig) return;

        state.taskSig = sig;
        state.duration = computeDuration();
        state.pausedAt = Math.min(state.pausedAt || 0, Math.max(0, state.duration || 0));
        updateTitle(task);
        resizeCanvas();
        loadBackground(task, force);
        loadAudio(task, force);
        loadBgm(task, force);
        loadAmbient(task, force);
        loadIntroAudio(task, force);
        loadContent(task, force);
        loadHook(task, force);
        loadCover(task, force);
        applyAudioVolumes(task);
        syncLoopFlags();
        syncMediaToTime(state.pausedAt || 0);
        render();
    }

    function mediaHasDecodedFrame(media) {
        return !!(media && media.src && media.readyState >= 2 && media.videoWidth > 0 && media.videoHeight > 0);
    }

    function imageHasDecodedFrame(image) {
        return !!(image && image.complete && image.naturalWidth > 0 && image.naturalHeight > 0);
    }

    function currentVisualIsReady() {
        const task = getTask();
        if (!task) return true;
        const phase = getPhaseInfo(getCurrentTime(), task);
        const coverPath = task.cover && task.cover.enabled ? task.cover.bgPath : '';
        if (phase.inCover && coverPath) {
            return isImagePath(coverPath) ? imageHasDecodedFrame(state.coverImage) : mediaHasDecodedFrame(state.coverVideo);
        }
        const hookPath = getHookPath(task);
        if (phase.inHook && hookPath) {
            return isImagePath(hookPath) ? imageHasDecodedFrame(state.hookImage) : mediaHasDecodedFrame(state.hookVideo);
        }

        const bgPath = getBackgroundPath(task);
        if (bgPath) {
            if (isImagePath(bgPath)) return imageHasDecodedFrame(state.bgImage);
            if (isMultiBackgroundTask(task)) {
                if (mediaHasDecodedFrame(state.bgVideo) || mediaHasDecodedFrame(state.bgFadeVideo)) return true;
                for (const image of state.multiBgImages.values()) {
                    if (imageHasDecodedFrame(image)) return true;
                }
                return false;
            }
            return mediaHasDecodedFrame(state.bgVideo);
        }

        const contentPath = task.contentVideoPath || '';
        if (contentPath) {
            return isImagePath(contentPath)
                ? imageHasDecodedFrame(state.contentImage)
                : mediaHasDecodedFrame(state.contentVideo);
        }
        return true;
    }

    function markMediaHealthy() {
        if (!currentVisualIsReady()) return;
        state.recoveryAttempts = 0;
        state.recoveryInProgress = false;
        if (state.recoveryTimer) clearTimeout(state.recoveryTimer);
        state.recoveryTimer = null;
        updateTitle(getTask());
        render();
    }

    function scheduleMediaRecovery(reason, force = false, delay = 250) {
        if (!state.isOpen || !getTask() || document.hidden) return;
        if (!force && currentVisualIsReady()) return;
        // A manual refresh, completed import, or foreground restore starts a
        // fresh bounded recovery cycle. Verification retries use force=false.
        if (force && !state.recoveryInProgress) state.recoveryAttempts = 0;
        if (state.recoveryTimer) clearTimeout(state.recoveryTimer);
        state.recoveryTimer = setTimeout(() => {
            state.recoveryTimer = null;
            recoverMedia(reason, force);
        }, delay);
    }

    function recoverMedia(reason, force = false) {
        if (!state.isOpen || !getTask() || document.hidden || state.recoveryInProgress) return;
        if (!force && currentVisualIsReady()) return;
        if (state.recoveryAttempts >= 3) {
            console.error(`[PreviewV2] media recovery stopped after 3 attempts (${reason})`);
            return;
        }

        const resumeAt = getCurrentTime();
        const wasPlaying = state.isPlaying;
        if (reason === 'manual-refresh') {
            state.compatFailed.clear();
            state.fluidBypassed.clear();
        }
        state.recoveryAttempts += 1;
        state.recoveryInProgress = true;
        const title = state.root?.querySelector('[data-role="title"]');
        if (title) title.textContent = `正在恢复视频… (${state.recoveryAttempts}/3)`;
        console.warn(`[PreviewV2] reloading media (${reason}), attempt ${state.recoveryAttempts}`);

        loadCurrentTask(true);
        state.pausedAt = resumeAt;
        if (wasPlaying) state.startedAt = performance.now() / 1000 - resumeAt;
        syncMediaToTime(resumeAt);
        state.recoveryInProgress = false;

        state.recoveryTimer = setTimeout(() => {
            state.recoveryTimer = null;
            if (currentVisualIsReady()) markMediaHealthy();
            else recoverMedia(`${reason}:verify`, false);
        }, 4500);
    }

    function resizeCanvas(resetView = false) {
        if (!state.canvas) return false;
        const w = getTargetWidth();
        const h = getTargetHeight();
        const changed = state.canvas.width !== w || state.canvas.height !== h;
        if (changed) {
            state.canvas.width = w;
            state.canvas.height = h;
            if (window.ReelsCanvasRenderer) {
                state.renderer = new window.ReelsCanvasRenderer(state.canvas);
            }
            const stage = state.root?.querySelector('[data-role="stage"]');
            if (stage) stage.style.aspectRatio = `${w} / ${h}`;
        }
        if (changed || resetView) {
            fitStage(true);
            requestAnimationFrame(() => fitStage(true));
        } else {
            queueFitStage();
        }
        return changed;
    }

    function queueFitStage() {
        requestAnimationFrame(() => {
            fitStage(false);
            requestAnimationFrame(() => fitStage(false));
        });
    }

    function fitStage(resetView = false) {
        if (!state.root || !state.isOpen) return;
        const wrap = state.root.querySelector('.rpv2-stage-wrap');
        const stage = state.root.querySelector('[data-role="stage"]');
        if (!wrap || !stage) return;

        const rect = wrap.getBoundingClientRect();
        if (rect.width < 40 || rect.height < 40) {
            requestAnimationFrame(() => fitStage(resetView));
            return;
        }
        const availableW = Math.max(80, rect.width - 12);
        const availableH = Math.max(80, rect.height - 12);
        const targetW = getTargetWidth();
        const targetH = getTargetHeight();
        const aspect = targetW > 0 && targetH > 0 ? targetW / targetH : DEFAULT_W / DEFAULT_H;

        let stageW = availableW;
        let stageH = stageW / aspect;
        if (stageH > availableH) {
            stageH = availableH;
            stageW = stageH * aspect;
        }

        stage.style.width = `${Math.max(60, Math.floor(stageW))}px`;
        stage.style.height = `${Math.max(60, Math.floor(stageH))}px`;
        stage.style.aspectRatio = `${targetW} / ${targetH}`;
        if (resetView) {
            state.viewScale = 1;
            state.panX = 0;
            state.panY = 0;
        }
        applyViewTransform();
    }

    function clientToCanvasCoords(clientX, clientY) {
        const canvas = state.canvas;
        if (!canvas) return null;
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return null;
        return {
            x: (clientX - rect.left) * (canvas.width / rect.width),
            y: (clientY - rect.top) * (canvas.height / rect.height),
        };
    }

    function hitTestOverlayHandle(mx, my, bounds, canvasW) {
        if (!bounds) return null;
        const hs = Math.max(12, Math.min(22, (canvasW || 1080) / 60));
        const { x, y, w, h } = bounds;
        const handles = {
            tl: [x, y],
            tc: [x + w / 2, y],
            tr: [x + w, y],
            ml: [x, y + h / 2],
            mr: [x + w, y + h / 2],
            bl: [x, y + h],
            bc: [x + w / 2, y + h],
            br: [x + w, y + h],
        };
        for (const [name, [cx, cy]] of Object.entries(handles)) {
            if (Math.abs(mx - cx) <= hs && Math.abs(my - cy) <= hs) return name;
        }
        return null;
    }

    function getActiveOverlaysForHitTest() {
        const rs = window._reelsState;
        const list = rs?.overlayProxy?.overlayMgr?.overlays
            || getTask()?.overlays
            || [];
        return Array.isArray(list) ? list : [];
    }

    function getContentVideoDimensions() {
        const src = getContentSource();
        const w = numberOr(src && (src.videoWidth || src.naturalWidth || src.width), 0);
        const h = numberOr(src && (src.videoHeight || src.naturalHeight || src.height), 0);
        return w > 0 && h > 0 ? { width: w, height: h } : null;
    }

    function updateCvModeToolbar(task) {
        const bar = state.root?.querySelector('[data-role="cv-bar"]');
        const hasCv = Boolean(task && task.contentVideoPath && !task.contentVideoDirectBg);
        if (bar) {
            bar.style.display = hasCv ? 'inline-flex' : 'none';
            bar.querySelectorAll('[data-cv-mode]').forEach((btn) => {
                btn.classList.toggle('is-active', btn.dataset.cvMode === state.cvDragMode);
            });
        }
        const inspectorInnerBtn = document.getElementById('reels-cv-inner-drag-toggle');
        if (inspectorInnerBtn) {
            const active = hasCv && state.cvDragMode === 'inner';
            inspectorInnerBtn.classList.toggle('is-active', active);
            inspectorInnerBtn.style.background = active ? 'rgba(245,158,11,0.32)' : 'rgba(245,158,11,0.12)';
            inspectorInnerBtn.style.borderColor = active ? '#f59e0b' : 'rgba(245,158,11,0.35)';
            inspectorInnerBtn.style.color = active ? '#fef3c7' : '#fde68a';
            inspectorInnerBtn.textContent = active ? '✅ 正在拖圈内画面 (点击切回)' : '🎯 在预览中拖圈内画面';
        }
    }

    function setCvDragMode(mode) {
        const next = ['auto', 'box', 'inner', 'stage'].includes(mode) ? mode : 'auto';
        state.cvDragMode = next;
        if (next === 'inner' || next === 'box') state.cvSelected = true;
        else if (next === 'stage') state.cvSelected = false;
        updateCvModeToolbar(getTask());
        render();
    }

    function syncContentLayerUiLive(task, commit = false) {
        if (!task) return;
        window.reelsSyncBackgroundTabUI?.(task);
        const rs = window._reelsState;
        const idx = rs?.tasks ? rs.tasks.indexOf(task) : -1;
        if (idx >= 0) {
            const xIn = document.querySelector(`.rbt-cvpos-x[data-idx="${idx}"]`);
            const yIn = document.querySelector(`.rbt-cvpos-y[data-idx="${idx}"]`);
            if (xIn) xIn.value = task.contentVideoX || 'center';
            if (yIn) yIn.value = task.contentVideoY || 'center';
        }
        if (commit) {
            window._syncCvPosControlToQueueIfEnabled?.(task, { includeInnerMask: true, commitIfSyncOff: true });
        }
    }

    function resetCvInnerMask() {
        const task = getTask();
        if (!task) return;
        task.contentVideoMaskInnerX = 0;
        task.contentVideoMaskInnerY = 0;
        task.contentVideoMaskInnerScale = 100;
        syncContentLayerUiLive(task, true);
        render();
    }

    function setupPanZoomHandlers() {
        const wrap = state.root?.querySelector('.rpv2-stage-wrap');
        if (!wrap || wrap.dataset.rpv2PanZoomBound === '1') return;
        wrap.dataset.rpv2PanZoomBound = '1';

        const resolveCvDesignDims = (w, h) => (window.ReelsCompositeMask?.resolveDesignDimensions
            ? window.ReelsCompositeMask.resolveDesignDimensions(w, h)
            : (w > h ? { designW: Math.max(2, Math.round(DEFAULT_W * (w / h)) || 1920), designH: DEFAULT_W }
                : { designW: DEFAULT_W, designH: Math.max(2, Math.round(DEFAULT_W * (h / w)) || DEFAULT_H) }));

        wrap.addEventListener('wheel', (e) => {
            e.preventDefault();
            const task = getTask();
            const maskApi = window.ReelsCompositeMask;
            const hasCv = Boolean(task && task.contentVideoPath && !task.contentVideoDirectBg);
            if (hasCv && maskApi && (e.altKey || state.cvDragMode === 'inner' || state.cvDragMode === 'box')) {
                const step = e.deltaY < 0 ? 5 : -5;
                if (e.altKey || state.cvDragMode === 'inner') {
                    task.contentVideoMaskInnerScale = Math.max(30, Math.min(400, Math.round((task.contentVideoMaskInnerScale ?? 100) + step)));
                } else {
                    task.contentVideoScale = Math.max(10, Math.min(400, Math.round((task.contentVideoScale || 100) + step)));
                }
                state.cvSelected = true;
                syncContentLayerUiLive(task, true);
                render();
                return;
            }
            const factor = e.deltaY > 0 ? 0.9 : 1.1;
            zoomView(factor);
        }, { passive: false });

        wrap.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return;

            const pt = clientToCanvasCoords(e.clientX, e.clientY);
            const canvasW = state.canvas?.width || 1080;
            const canvasH = state.canvas?.height || 1920;
            const ptInCanvas = Boolean(pt && pt.x >= 0 && pt.x <= canvasW && pt.y >= 0 && pt.y <= canvasH);
            const task = getTask();
            const hasCv = Boolean(task && task.contentVideoPath && !task.contentVideoDirectBg);

            // Check if clicking an overlay or its 8 resize handles on the canvas (unless Alt-forced or explicit inner mask mode)
            if (ptInCanvas && !e.altKey && state.cvDragMode !== 'inner') {
                const overlays = getActiveOverlaysForHitTest();
                const rs = window._reelsState;
                const evalT = getCurrentTime();
                const selId = rs?.overlaySelectedId;
                if (selId) {
                    const selOv = overlays.find(o => o && o.id === selId && !o.disabled);
                    if (selOv && selOv.type !== 'decor' && selOv.type !== 'intro_countdown' && !selOv.is_intro_countdown) {
                        const b = getOverlayBounds(selOv, evalT, canvasW, canvasH);
                        const handle = hitTestOverlayHandle(pt.x, pt.y, b, canvasW);
                        if (handle) {
                            state.ovDrag = {
                                ov: selOv,
                                handle,
                                startX: pt.x,
                                startY: pt.y,
                                origX: numberOr(selOv.x, b.x),
                                origY: numberOr(selOv.y, b.y),
                                origW: numberOr(selOv.w, b.w),
                                origH: numberOr(selOv.h, b.h),
                                origBgW: Number(selOv.bg_width) || 0,
                                origBgH: Number(selOv.bg_height) || 0,
                            };
                            state.cvSelected = false;
                            e.preventDefault();
                            e.stopPropagation();
                            return;
                        }
                    }
                }
                let hitOv = null;
                for (let i = overlays.length - 1; i >= 0; i--) {
                    const ov = overlays[i];
                    // 点缀(decor)与全屏开场(intro_countdown)不拦截画布上的小图标、字幕或普通覆层点击/拖拽
                    if (!ov || ov.disabled || ov.type === 'decor' || ov.type === 'intro_countdown' || ov.is_intro_countdown) continue;
                    const b = getOverlayBounds(ov, evalT, canvasW, canvasH);
                    if (pt.x >= b.x && pt.x <= b.x + b.w && pt.y >= b.y && pt.y <= b.y + b.h) {
                        hitOv = ov;
                        break;
                    }
                }
                if (hitOv) {
                    if (rs) {
                        rs.overlaySelectedId = hitOv.id;
                        if (hitOv.type === 'sticker') {
                            if (rs.stickerPanel && typeof rs.stickerPanel.selectSticker === 'function') {
                                rs.stickerPanel.selectSticker(hitOv);
                            }
                            if (typeof window.reelsSyncChristmasIconAdjustUI === 'function') {
                                window.reelsSyncChristmasIconAdjustUI(hitOv);
                            }
                        } else if (hitOv.is_phone_cta) {
                            if (rs.decorPanel && typeof rs.decorPanel._syncPhoneCtaUI === 'function') {
                                rs.decorPanel._syncPhoneCtaUI(hitOv);
                            }
                        } else if (rs.overlayPanel && typeof rs.overlayPanel.selectOverlay === 'function') {
                            rs.overlayPanel.selectOverlay(hitOv);
                        }
                    }
                    const b = getOverlayBounds(hitOv, evalT, canvasW, canvasH);
                    state.ovDrag = {
                        ov: hitOv,
                        handle: null,
                        startX: pt.x,
                        startY: pt.y,
                        origX: numberOr(hitOv.x, b.x),
                        origY: numberOr(hitOv.y, b.y),
                        origW: numberOr(hitOv.w, b.w),
                        origH: numberOr(hitOv.h, b.h),
                        origBgW: Number(hitOv.bg_width) || 0,
                        origBgH: Number(hitOv.bg_height) || 0,
                    };
                    state.cvSelected = false;
                    render();
                    e.preventDefault();
                    e.stopPropagation();
                    return;
                }
            }

            // Foreground content / stitch mask layer hit-test (circle / rect / inner footage pan & resize)
            const maskApi = window.ReelsCompositeMask;
            const cvDims = getContentVideoDimensions();
            const allowCvHit = Boolean(hasCv && ptInCanvas && maskApi?.hitTestContentLayer && cvDims && state.cvDragMode !== 'stage');
            if (allowCvHit) {
                const preferInner = state.cvDragMode === 'inner' || e.altKey;
                const designDims = resolveCvDesignDims(canvasW, canvasH);
                const cvHit = maskApi.hitTestContentLayer(pt.x, pt.y, cvDims.width, cvDims.height, canvasW, canvasH, task, {
                    ...designDims,
                    dragTarget: preferInner ? 'inner' : 'box',
                    showInnerHandles: preferInner || state.cvSelected,
                });
                const isMaskedOrScaled = maskApi.hasActiveMaskOrBlend(task) || (Number(task.contentVideoScale) || 100) < 99;
                const shouldCaptureCv = cvHit && (
                    preferInner ||
                    state.cvDragMode === 'box' ||
                    cvHit.region !== 'inside' ||
                    isMaskedOrScaled ||
                    state.viewScale <= 1.05
                );
                if (shouldCaptureCv) {
                    const m = cvHit.metrics;
                    let dragMode = preferInner ? 'inner-move' : 'box-move';
                    if (cvHit.region === 'inner-handle') dragMode = 'inner-resize';
                    else if (cvHit.region === 'box-handle' && !e.altKey) dragMode = 'box-resize';

                    const boxAnchor = { x: m.rect.cx, y: m.rect.cy };
                    const innerAnchor = m.inner?.centerCanvas || boxAnchor;
                    const anchor = dragMode === 'inner-resize' ? innerAnchor : boxAnchor;
                    const startX = task.contentVideoX && task.contentVideoX !== 'center' ? (parseFloat(task.contentVideoX) || 0) : 0;
                    const startY = task.contentVideoY && task.contentVideoY !== 'center' ? (parseFloat(task.contentVideoY) || 0) : 0;
                    state.cvSelected = true;
                    state.cvDrag = {
                        task,
                        mode: dragMode,
                        startCanvasX: pt.x,
                        startCanvasY: pt.y,
                        startX,
                        startY,
                        startScale: Number(task.contentVideoScale) || 100,
                        startInnerX: Number(task.contentVideoMaskInnerX) || 0,
                        startInnerY: Number(task.contentVideoMaskInnerY) || 0,
                        startInnerScale: task.contentVideoMaskInnerScale != null ? Number(task.contentVideoMaskInnerScale) : 100,
                        rotationDeg: Number(task.contentVideoRotation) || 0,
                        boxW: Math.max(20, m.rect.drawW),
                        boxH: Math.max(20, m.rect.drawH),
                        boxCx: m.rect.cx,
                        boxCy: m.rect.cy,
                        innerCenterCanvas: innerAnchor,
                        startDist: Math.max(12, Math.hypot(pt.x - anchor.x, pt.y - anchor.y)),
                        metrics: m,
                    };
                    render();
                    e.preventDefault();
                    e.stopPropagation();
                    return;
                }
            }

            if (state.cvSelected && ptInCanvas) {
                state.cvSelected = false;
                render();
            }

            state.panning = true;
            state.panStartX = e.clientX;
            state.panStartY = e.clientY;
            state.panOrigX = state.panX;
            state.panOrigY = state.panY;
            wrap.classList.add('panning');
            e.preventDefault();
        });

        wrap.addEventListener('dblclick', (e) => {
            const task = getTask();
            const maskApi = window.ReelsCompositeMask;
            const cvDims = getContentVideoDimensions();
            if (!task || !task.contentVideoPath || task.contentVideoDirectBg || !maskApi?.hitTestContentLayer || !cvDims) return;
            const pt = clientToCanvasCoords(e.clientX, e.clientY);
            if (!pt) return;
            const canvasW = state.canvas?.width || 1080;
            const canvasH = state.canvas?.height || 1920;
            const preferInner = state.cvDragMode === 'inner' || e.altKey;
            const designDims = resolveCvDesignDims(canvasW, canvasH);
            const hit = maskApi.hitTestContentLayer(pt.x, pt.y, cvDims.width, cvDims.height, canvasW, canvasH, task, {
                ...designDims,
                dragTarget: preferInner ? 'inner' : 'box',
            });
            if (!hit) return;
            if (preferInner) {
                task.contentVideoMaskInnerX = 0;
                task.contentVideoMaskInnerY = 0;
                task.contentVideoMaskInnerScale = 100;
            } else if (state.cvDragMode === 'box' || state.cvSelected) {
                task.contentVideoX = 'center';
                task.contentVideoY = 'center';
            } else {
                return;
            }
            syncContentLayerUiLive(task, true);
            render();
        });

        window.addEventListener('mousemove', (e) => {
            if (state.cvDrag) {
                const pt = clientToCanvasCoords(e.clientX, e.clientY);
                if (!pt) return;
                const d = state.cvDrag;
                const dx = pt.x - d.startCanvasX;
                const dy = pt.y - d.startCanvasY;
                window.ReelsCompositeMask?.applyContentLayerDrag?.(d.task, d.mode, d, dx, dy, d.metrics, pt);
                syncContentLayerUiLive(d.task, false);
                render();
                return;
            }
            if (state.ovDrag) {
                const pt = clientToCanvasCoords(e.clientX, e.clientY);
                if (!pt) return;
                const d = state.ovDrag;
                const ov = d.ov;
                const dx = pt.x - d.startX;
                const dy = pt.y - d.startY;
                if (!d.handle) {
                    ov.x = Math.round(d.origX + dx);
                    ov.y = Math.round(d.origY + dy);
                    if (ov.auto_center_v) ov.auto_center_v = false;
                } else {
                    const h = d.handle;
                    let nx = d.origX, ny = d.origY, nw = d.origW, nh = d.origH;
                    if (h.includes('l')) { nx += dx; nw -= dx; }
                    if (h.includes('r')) { nw += dx; }
                    if (h.includes('t')) { ny += dy; nh -= dy; }
                    if (h.includes('b')) { nh += dy; }
                    if (nw < 60) { nw = 60; if (h.includes('l')) nx = d.origX + d.origW - 60; }
                    if (nh < 40) { nh = 40; if (h.includes('t')) ny = d.origY + d.origH - 40; }
                    ov.x = Math.round(nx);
                    ov.y = Math.round(ny);
                    ov.w = Math.round(nw);
                    if (ov.type !== 'textcard' || !ov.auto_fit) {
                        ov.h = Math.round(nh);
                    }
                    if (ov.type === 'scroll') {
                        if (d.origBgW > 0 && (h.includes('l') || h.includes('r'))) {
                            const deltaW = h.includes('l') ? -dx : dx;
                            ov.bg_width = Math.max(80, Math.round(d.origBgW + deltaW));
                        }
                        if (d.origBgH > 0 && (h.includes('t') || h.includes('b'))) {
                            const deltaH = h.includes('t') ? -dy : dy;
                            ov.bg_height = Math.max(60, Math.round(d.origBgH + deltaH));
                        }
                    }
                    if (ov.auto_center_v) ov.auto_center_v = false;
                }
                const rs = window._reelsState;
                if (ov.type === 'sticker') {
                    if (rs?.stickerPanel && typeof rs.stickerPanel._syncFromStickerOverlay === 'function') {
                        rs.stickerPanel._syncFromStickerOverlay(ov);
                    }
                    if (typeof window.reelsSyncChristmasIconAdjustUI === 'function') {
                        window.reelsSyncChristmasIconAdjustUI(ov);
                    }
                } else if (rs?.overlayPanel && rs.overlayPanel._selectedOv?.id === ov.id) {
                    rs.overlayPanel._syncFromOverlay(ov);
                }
                render();
                return;
            }
            if (!state.panning) {
                // Update hover cursor over canvas resize handles
                if (state.canvas) {
                    const pt = clientToCanvasCoords(e.clientX, e.clientY);
                    const rs = window._reelsState;
                    const selId = rs?.overlaySelectedId;
                    let cursor = '';
                    if (pt && selId) {
                        const overlays = getActiveOverlaysForHitTest();
                        const selOv = overlays.find(o => o && o.id === selId && !o.disabled);
                        if (selOv && selOv.type !== 'decor' && selOv.type !== 'intro_countdown' && !selOv.is_intro_countdown) {
                            const b = getOverlayBounds(selOv, getCurrentTime(), state.canvas.width || 1080, state.canvas.height || 1920);
                            const h = hitTestOverlayHandle(pt.x, pt.y, b, state.canvas.width || 1080);
                            const cursorMap = {
                                tl: 'nwse-resize', br: 'nwse-resize',
                                tr: 'nesw-resize', bl: 'nesw-resize',
                                tc: 'ns-resize', bc: 'ns-resize',
                                ml: 'ew-resize', mr: 'ew-resize',
                            };
                            if (h && cursorMap[h]) cursor = cursorMap[h];
                            else if (pt.x >= b.x && pt.x <= b.x + b.w && pt.y >= b.y && pt.y <= b.y + b.h) cursor = 'move';
                        }
                    }
                    state.canvas.style.cursor = cursor;
                    if (!cursor && state.cvDragMode !== 'stage') {
                        const task = getTask();
                        const maskApi = window.ReelsCompositeMask;
                        const cvDims = getContentVideoDimensions();
                        if (pt && task?.contentVideoPath && !task.contentVideoDirectBg && maskApi?.hitTestContentLayer && cvDims) {
                            const preferInner = state.cvDragMode === 'inner' || e.altKey;
                            const cvHit = maskApi.hitTestContentLayer(pt.x, pt.y, cvDims.width, cvDims.height, state.canvas.width || 1080, state.canvas.height || 1920, task, {
                                ...resolveCvDesignDims(state.canvas.width || 1080, state.canvas.height || 1920),
                                dragTarget: preferInner ? 'inner' : 'box',
                                showInnerHandles: preferInner || state.cvSelected,
                            });
                            if (cvHit) {
                                if (cvHit.region === 'inner-handle' || cvHit.region === 'box-handle') {
                                    cursor = (cvHit.handle === 'tl' || cvHit.handle === 'br') ? 'nwse-resize' : 'nesw-resize';
                                } else {
                                    cursor = 'move';
                                }
                                state.canvas.style.cursor = cursor;
                            }
                        }
                    }
                }
                return;
            }
            state.panX = state.panOrigX + (e.clientX - state.panStartX);
            state.panY = state.panOrigY + (e.clientY - state.panStartY);
            applyViewTransform();
        });

        window.addEventListener('mouseup', () => {
            if (state.cvDrag) {
                const draggedTask = state.cvDrag.task;
                state.cvDrag = null;
                syncContentLayerUiLive(draggedTask, true);
                render();
                return;
            }
            if (state.ovDrag) {
                const ov = state.ovDrag.ov;
                state.ovDrag = null;
                const rs = window._reelsState;
                if (typeof window._syncCurrentOverlayEditorToSelectedTask === 'function') {
                    window._syncCurrentOverlayEditorToSelectedTask();
                }
                if (ov?.type === 'sticker' && rs?.overlayPanel && typeof rs.overlayPanel._syncStickerStackToScopeTasks === 'function') {
                    rs.overlayPanel._syncStickerStackToScopeTasks({ source: 'sticker', structuralChange: false, immediate: true });
                } else if (ov && rs?.overlayPanel && typeof rs.overlayPanel._syncOverlayStyleToScopeTasks === 'function') {
                    rs.overlayPanel._syncOverlayStyleToScopeTasks(ov);
                }
                render();
                return;
            }
            if (!state.panning) return;
            state.panning = false;
            wrap.classList.remove('panning');
        });
    }

    function zoomView(factor) {
        state.viewScale = clamp(state.viewScale * factor, 0.1, 5);
        applyViewTransform();
    }

    function resetZoomOneToOne() {
        state.viewScale = 1;
        state.panX = 0;
        state.panY = 0;
        applyViewTransform();
    }

    function applyViewTransform() {
        const stage = state.root?.querySelector('[data-role="stage"]');
        if (stage) {
            stage.style.transform = `translate(${state.panX}px, ${state.panY}px) scale(${state.viewScale})`;
        }
        const label = state.root?.querySelector('[data-role="zoom-label"]');
        if (label) label.textContent = `${Math.round(state.viewScale * 100)}%`;
    }

    function loadBackground(task, force) {
        const bgPath = getBackgroundPath(task);
        const sig = `${bgPath || ''}`;
        if (!force && sig === state.bgSig) return;
        state.bgSig = sig;
        state.bgImage = null;
        state.bgPoster = null;
        state.bgVideo._reelsPreviewCleanup?.();
        state.bgVideo.pause();
        state.bgFadeVideo.pause();
        delete state.bgVideo.dataset.logicalSourcePath;
        delete state.bgFadeVideo.dataset.logicalSourcePath;
        state.bgVideo.removeAttribute('src');
        state.bgFadeVideo.removeAttribute('src');

        if (!bgPath) return;
        const url = toCompatOrPlayablePath(bgPath);
        if (isImagePath(bgPath)) {
            const img = new Image();
            img.onload = () => {
                if (state.bgSig === sig) state.bgImage = img;
                render();
            };
            img.onerror = () => render();
            img.src = url;
        } else {
            if (isDirectorySourcePath(bgPath)) {
                setPreviewTitleStatus('所选背景路径是文件夹而非视频（bg-video），请选择具体视频文件或使用多视频模式');
                return;
            }
            state.bgVideo.dataset.logicalSourcePath = bgPath;
            window.reelsPrimeBackgroundVideo?.(state.bgVideo, bgPath, render);
            window.reelsLoadBackgroundPoster?.(bgPath).then(image => { if (state.bgSig === sig) { state.bgPoster = image; render(); } });
            state.bgVideo.src = url;
            state.bgVideo.load();
            maybeUpgradeMediaToFluidProxy(state.bgVideo, bgPath);
            if (isMultiBackgroundTask(task)) {
                prewarmMultiPoolFluidProxies(task);
            }
        }
    }

    function loadAudio(task, force) {
        const audioPath = task && task.audioPath ? task.audioPath : '';
        const sig = audioPath;
        if (!force && sig === state.audioSig) return;
        state.audioSig = sig;
        state._wasIntroRestricted = null;
        state.audio.pause();
        delete state.audio.dataset.logicalSourcePath;
        state.audio.removeAttribute('src');
        if (audioPath) {
            state.audio.dataset.logicalSourcePath = audioPath;
            state.audio.src = toCompatOrPlayablePath(audioPath);
            state.audio.load();
        }
    }

    function loadBgm(task, force) {
        const bgmPath = getBgmPath(task);
        const sig = bgmPath || '';
        if (!force && sig === state.bgmSig) return;
        state.bgmSig = sig;
        state.bgmAudio.pause();
        delete state.bgmAudio.dataset.logicalSourcePath;
        state.bgmAudio.removeAttribute('src');
        if (bgmPath) {
            state.bgmAudio.dataset.logicalSourcePath = bgmPath;
            state.bgmAudio.src = toCompatOrPlayablePath(bgmPath);
            state.bgmAudio.load();
        }
    }

    function getAmbientUrl(task) {
        if (!task) return '';
        const spec = window.ReelsAmbientAudio?.resolveEffectiveAmbientSpec?.(task);
        if (spec?.playableUrl) return spec.playableUrl;
        const customPath = String(task.ambientAudioPath || '').trim();
        return customPath ? toCompatOrPlayablePath(customPath) : '';
    }

    function effectiveAmbientVolume(task) {
        if (typeof window._getEffectiveAmbientVolumePercent === 'function') {
            return window._getEffectiveAmbientVolumePercent(task);
        }
        const spec = window.ReelsAmbientAudio?.resolveEffectiveAmbientSpec?.(task);
        return spec ? spec.volumePct : 0;
    }

    function loadAmbient(task, force) {
        if (!state.ambientAudio) return;
        const url = getAmbientUrl(task);
        const sig = url || '';
        if (!force && sig === state.ambientSig) return;
        state.ambientSig = sig;
        state.ambientAudio.pause();
        state.ambientAudio.removeAttribute('src');
        if (url) {
            state.ambientAudio.src = url;
            state.ambientAudio.load();
        }
    }

    function isLayerEnabled(role, globalHelperName) {
        const toggleEl = state.root?.querySelector(`[data-role="${role}"]`);
        if (toggleEl) return toggleEl.checked !== false;
        if (globalHelperName && typeof window[globalHelperName] === 'function') {
            return Boolean(window[globalHelperName]());
        }
        return true;
    }

    function getIntroAudioStateForPhase(task, phase) {
        const api = window.ReelsIntroAudio;
        if (!task || !api?.computeIntroAudioPlaybackState) {
            return { url: '', active: false, localTime: 0, gain: 0 };
        }
        const showIntro = isLayerEnabled('intro', '_isReelsIntroToggleEnabled');
        const mainTime = phase && !phase.inCover && !phase.inHook ? phase.mainTime : -1;
        return api.computeIntroAudioPlaybackState(getLiveOverlays(task), mainTime, { showIntro });
    }

    function loadIntroAudio(task, force) {
        if (!state.introAudio) return;
        const api = window.ReelsIntroAudio;
        const showIntro = isLayerEnabled('intro', '_isReelsIntroToggleEnabled');
        const st = (task && api?.computeIntroAudioPlaybackState)
            ? api.computeIntroAudioPlaybackState(getLiveOverlays(task), 0, { showIntro })
            : { url: '' };
        const sig = st.url || '';
        if (!force && sig === state.introAudioSig) return;
        state.introAudioSig = sig;
        state.introAudio.pause();
        state.introAudio.removeAttribute('src');
        if (sig) {
            state.introAudio.src = sig;
            state.introAudio.load();
        }
    }

    function syncIntroAudioPlayback(task, phase) {
        if (!state.introAudio) return;
        loadIntroAudio(task, false);
        const st = getIntroAudioStateForPhase(task, phase);
        if (!st.url || !st.active || !state.isPlaying) {
            if (!state.introAudio.paused) state.introAudio.pause();
            if (!st.active && Math.abs((state.introAudio.currentTime || 0) - st.localTime) > 0.25) {
                try { state.introAudio.currentTime = st.localTime; } catch (_) {}
            }
            return;
        }
        if (!state.introAudio.seeking) {
            const diff = Math.abs((state.introAudio.currentTime || 0) - st.localTime);
            if (diff > 0.28 || (state.introAudio.paused && st.localTime < 0.08)) {
                try { state.introAudio.currentTime = st.localTime; } catch (_) {}
            }
        }
        if (state.introAudio.paused && st.gain > 0.001) {
            state.introAudio.play().catch(() => {});
        }
    }

    function loadContent(task, force) {
        const contentPath = task && task.contentVideoPath ? task.contentVideoPath : '';
        const sig = contentPath;
        if (!force && sig === state.contentSig) return;
        state.contentSig = sig;
        state.contentImage = null;
        state.contentVideo.pause();
        delete state.contentVideo.dataset.logicalSourcePath;
        state.contentVideo.removeAttribute('src');

        if (!contentPath) return;
        const url = toCompatOrPlayablePath(contentPath);
        if (isImagePath(contentPath)) {
            const img = new Image();
            img.onload = () => {
                if (state.contentSig === sig) state.contentImage = img;
                render();
            };
            img.src = url;
        } else {
            state.contentVideo.dataset.logicalSourcePath = contentPath;
            state.contentVideo.src = url;
            state.contentVideo.load();
            maybeUpgradeMediaToFluidProxy(state.contentVideo, contentPath);
        }
    }

    function loadHook(task, force) {
        const hookPath = getHookPath(task);
        const sig = [
            hookPath || '',
            task && task.hookTrimStart != null ? task.hookTrimStart : '',
            task && task.hookTrimEnd != null ? task.hookTrimEnd : '',
            task && task.hookSpeed != null ? task.hookSpeed : '',
        ].join('|');
        if (!force && sig === state.hookSig) return;
        state.hookSig = sig;
        state.hookImage = null;
        state.hookPoster = null;
        state.hookVideo.pause();
        delete state.hookVideo.dataset.logicalSourcePath;
        state.hookVideo.removeAttribute('src');
        if (!hookPath) return;

        const url = toCompatOrPlayablePath(hookPath);
        if (isImagePath(hookPath)) {
            const img = new Image();
            img.onload = () => {
                if (state.hookSig !== sig) return;
                state.hookImage = img;
                const rs = window._reelsState;
                if (rs) {
                    rs.hookDuration = getHookDuration(task);
                    rs.hookVideoReady = true;
                }
                state.duration = computeDuration();
                render();
            };
            img.onerror = () => render();
            img.src = url;
            return;
        }

        // 先尝试异步抓取钩子首帧海报作为秒开缓冲兜底，避免解码前闪出正片底图
        if (typeof window.reelsLoadBackgroundPoster === 'function') {
            try {
                Promise.resolve(window.reelsLoadBackgroundPoster(hookPath)).then((posterImg) => {
                    if (state.hookSig !== sig) return;
                    const resolved = posterImg || window.reelsGetBackgroundPoster?.(hookPath) || null;
                    if (resolved) {
                        state.hookPoster = resolved;
                        render();
                    }
                }).catch(() => {});
            } catch (_) {}
        }

        state.hookVideo.dataset.logicalSourcePath = hookPath;
        state.hookVideo.src = url;
        state.hookVideo.playbackRate = Math.max(0.01, numberOr(task && task.hookSpeed, 1));
        state.hookVideo.load();
        maybeUpgradeMediaToFluidProxy(state.hookVideo, hookPath);
    }

    function loadCover(task, force) {
        const coverPath = task && task.cover && task.cover.enabled && task.cover.bgPath ? task.cover.bgPath : '';
        const sig = coverPath || '';
        if (!force && sig === state.coverSig) return;
        state.coverSig = sig;
        state.coverImage = null;
        state.coverVideo.pause();
        delete state.coverVideo.dataset.logicalSourcePath;
        state.coverVideo.removeAttribute('src');
        if (!coverPath) return;
        const url = toCompatOrPlayablePath(coverPath);
        if (isImagePath(coverPath)) {
            const img = new Image();
            img.onload = () => {
                if (state.coverSig === sig) state.coverImage = img;
                render();
            };
            img.onerror = () => render();
            img.src = url;
        } else {
            state.coverVideo.dataset.logicalSourcePath = coverPath;
            state.coverVideo.src = url;
            state.coverVideo.load();
            maybeUpgradeMediaToFluidProxy(state.coverVideo, coverPath);
        }
    }

    function togglePlay() {
        if (!state.isOpen) return;
        const task = getTask();
        if (!task) return;

        if (state.isPlaying) {
            state.pausedAt = getCurrentTime();
            pauseMedia();
            state.isPlaying = false;
            updatePlayButton();
            render();
            return;
        }

        const dur = computeDuration();
        if (dur > 0 && state.pausedAt >= dur - 0.02) state.pausedAt = 0;
        state.startedAt = performance.now() / 1000 - (state.pausedAt || 0);
        syncMediaToTime(state.pausedAt || 0);
        playMedia();
        state.isPlaying = true;
        updatePlayButton();
        startLoop();
    }

    function playMedia() {
        const task = getTask();
        syncLoopFlags();
        const nowTime = state.isPlaying ? getCurrentTime() : (state.pausedAt || 0);
        const phase = getPhaseInfo(nowTime, task);
        applyAudioVolumes(task, phase);
        applyPlaybackRates(task);
        if (state.audioCtx && state.audioCtx.state === 'suspended') {
            state.audioCtx.resume().catch(() => {});
        }
        syncPhasePlayback(phase, task);
    }

    function pauseMedia() {
        state.audio?.pause();
        state.bgmAudio?.pause();
        state.ambientAudio?.pause();
        state.introAudio?.pause();
        state.bgVideo?.pause();
        state.bgFadeVideo?.pause();
        state.contentVideo?.pause();
        state.hookVideo?.pause();
        state.coverVideo?.pause();
    }

    function onMediaEnded() {
        if (!state.isOpen || isLoopEnabled()) return;
        const dur = computeDuration();
        if (dur > 0 && getCurrentTime() >= dur - 0.2) {
            state.pausedAt = dur;
            state.isPlaying = false;
            pauseMedia();
            updatePlayButton();
        }
    }

    function applyScrubRatio(ratio) {
        const dur = computeDuration();
        const next = dur > 0 ? clamp(ratio, 0, 1) * dur : 0;
        state._wasIntroRestricted = null;
        state.pausedAt = next;
        state.startedAt = performance.now() / 1000 - next;
        const token = ++state.seekFrameToken;
        state.seekFrameLock = { token, target: next, createdAt: performance.now() };
        syncMediaToTime(next, true);
        prepareMultiBackgroundSeek(next);
        updateTimeUI(next, dur);
        setTimeout(() => {
            if (state.seekFrameLock?.token === token) releaseSeekFrameWhenReady(true);
        }, 180);
    }

    function onSeekInput(e) {
        const ratio = clamp(parseFloat(e?.target?.value || '0') / 1000, 0, 1);
        const dur = computeDuration();
        updateTimeUI(dur * ratio, dur);
        state._pendingScrubRatio = ratio;
        if (typeof requestAnimationFrame !== 'function') {
            state._pendingScrubRatio = null;
            applyScrubRatio(ratio);
            return;
        }
        if (state._scrubRaf) return;
        state._scrubRaf = requestAnimationFrame(() => {
            state._scrubRaf = null;
            const latest = state._pendingScrubRatio;
            state._pendingScrubRatio = null;
            if (latest != null) applyScrubRatio(latest);
        });
    }

    function prepareMultiBackgroundSeek(time) {
        const task = getTask();
        if (!isMultiBackgroundTask(task)) return;
        const phase = getPhaseInfo(time, task);
        const clips = resolveMultiBackgroundAtTime(task, phase.mainTime);
        if (clips) syncMultiVideoPlayers(task, clips);
    }

    function getSeekVisualMedia(time, task) {
        const phase = getPhaseInfo(time, task);
        if (phase.inCover) return [state.coverVideo].filter(media => media?.src);
        if (phase.inHook) return [state.hookVideo].filter(media => media?.src);
        const media = [];
        if (phase.inHookOverlay && state.hookVideo?.src) media.push(state.hookVideo);
        if (isMultiBackgroundTask(task)) {
            return media.concat([state.bgVideo, state.bgFadeVideo].filter(m => m?.src));
        }
        if (task && (task.contentVideoDirectBg || task.contentVideoBlurBg)) {
            return media.concat([state.contentVideo].filter(m => m?.src));
        }
        if (state.bgVideo.src) media.push(state.bgVideo);
        if (task?.contentVideoPath && state.contentVideo.src) media.push(state.contentVideo);
        return media;
    }

    function isSeekFramePending(lock = state.seekFrameLock) {
        if (!lock) return false;
        const media = getSeekVisualMedia(lock.target, getTask());
        if (media.length === 0) return false;
        // currentTime 赋值后的同一任务内 seeking 可能尚未变 true，至少保留一帧。
        if (performance.now() - lock.createdAt < 20) return true;
        return media.some(item => item.seeking || item.readyState < 2);
    }

    function releaseSeekFrameWhenReady(forceCheck = false) {
        const lock = state.seekFrameLock;
        if (!lock) return;
        if (isSeekFramePending(lock) && !forceCheck) return;
        if (isSeekFramePending(lock) && forceCheck && performance.now() - lock.createdAt < 1200) {
            setTimeout(() => releaseSeekFrameWhenReady(true), 80);
            return;
        }
        state.seekFrameLock = null;
        render();
    }

    function getCurrentTime() {
        if (state.isPlaying) {
            // V2 是合成时间轴；背景/BGM/内容视频都可能循环，它们的
            // currentTime 只是素材局部时间，不能作为总时间，否则每次循环都会跳回 0。
            return Math.max(0, (performance.now() / 1000) - state.startedAt);
        }
        return state.pausedAt || 0;
    }

    function syncMediaToTime(time, exactSeek = false) {
        const task = getTask();
        const phase = getPhaseInfo(time, task);
        const mainTime = phase.mainTime;
        const bodyTime = phase.bodyTime != null ? phase.bodyTime : mainTime;
        const bgDur = mediaDuration(state.bgVideo);
        const audioDur = mediaDuration(state.audio);
        const bgmDur = mediaDuration(state.bgmAudio);
        const contentDur = mediaDuration(state.contentVideo);
        const hookDurRaw = mediaDuration(state.hookVideo);
        const coverDurRaw = mediaDuration(state.coverVideo);
        const atTimelineEnd = isAtTimelineEnd(time);
        const isMultiBg = isMultiBackgroundTask(task);
        const tolerance = exactSeek ? 0.03 : 0.35;

        if (state.audio.src && audioDur > 0) {
            setMediaTime(state.audio, clamp(bodyTime / getAudioDurationScale(task), 0, audioDur), 0, tolerance);
        }
        if (!isMultiBg && state.bgVideo.src && bgDur > 0) {
            const bgTime = mainTime / getBgDurationScale(task);
            setMediaTime(state.bgVideo, loopMediaTime(bgTime, bgDur, atTimelineEnd), bgDur, tolerance);
        }
        if (state.bgmAudio.src && bgmDur > 0) {
            const bgmStart = Math.max(0, numberOr(task && task.bgmStart, 0));
            setMediaTime(state.bgmAudio, loopMediaTime(bgmStart + mainTime, bgmDur, atTimelineEnd), bgmDur, tolerance);
        }
        const ambDur = mediaDuration(state.ambientAudio);
        if (state.ambientAudio?.src && ambDur > 0) {
            setMediaTime(state.ambientAudio, loopMediaTime(mainTime, ambDur, atTimelineEnd), ambDur, tolerance);
        }
        loadIntroAudio(task, false);
        if (state.introAudio && state.introAudio.src) {
            const introSt = getIntroAudioStateForPhase(task, phase);
            setMediaTime(state.introAudio, introSt.active ? introSt.localTime : 0, 0, tolerance);
        }
        if (state.contentVideo.src && contentDur > 0) {
            const trimStart = parseFloat((task || {}).contentVideoTrimStart) || 0;
            const trimEnd = parseFloat((task || {}).contentVideoTrimEnd) || 0;
            const usableDur = trimEnd > trimStart ? trimEnd - trimStart : Math.max(0.01, contentDur - trimStart);
            setMediaTime(state.contentVideo, trimStart + loopMediaTime(mainTime, usableDur, atTimelineEnd), usableDur, tolerance);
        }
        if (state.hookVideo.src && hookDurRaw > 0) {
            const trimStart = numberOr(task && task.hookTrimStart, 0);
            const speed = Math.max(0.01, numberOr(task && task.hookSpeed, 1));
            const hookTarget = trimStart + Math.max(0, time - phase.coverDuration) * speed;
            setMediaTime(state.hookVideo, clamp(hookTarget, 0, hookDurRaw), 0, tolerance);
        }
        if (state.coverVideo.src && coverDurRaw > 0) {
            setMediaTime(state.coverVideo, clamp(time, 0, Math.max(0, coverDurRaw - 0.03)), 0, tolerance);
        }
    }

    function setMediaTime(media, target, loopDuration = 0) {
        const threshold = arguments.length >= 4 && Number.isFinite(arguments[3]) ? arguments[3] : 0.35;
        if (!media || !media.src || !Number.isFinite(target)) return;
        if (media.seeking) {
            // Queue latest scrub target so stopping mouse movement while a hardware seek is in-flight never drops the final frame.
            if (threshold <= 0.05) {
                media._rpv2PendingSeek = target;
            }
            return;
        }
        media._rpv2PendingSeek = null;
        const cur = media.currentTime || 0;
        let diff = Math.abs(cur - target);
        if (loopDuration > 0) {
            diff = Math.min(diff, Math.abs(loopDuration - diff));
        }
        if (diff > threshold) {
            try { media.currentTime = target; } catch (_) {}
        }
    }

    function syncMediaWhilePlaying(time, precomputedPhase = null) {
        if (!state.isPlaying) return;
        const task = getTask();
        const phase = precomputedPhase || getPhaseInfo(time, task);
        const mainTime = phase.mainTime;
        const bodyTime = phase.bodyTime != null ? phase.bodyTime : mainTime;
        const bgDur = mediaDuration(state.bgVideo);
        const audioDur = mediaDuration(state.audio);
        const bgmDur = mediaDuration(state.bgmAudio);
        const contentDur = mediaDuration(state.contentVideo);
        const isMultiBg = isMultiBackgroundTask(task);
        const introRestricted = Boolean(phase.inCover || phase.inHook || phase.inIntroLead);
        const exitedRestricted = state._wasIntroRestricted === true && !introRestricted;
        const bgAsVoice = usesBgAsVoice(task);
        const hasAudioClock = !!(state.audio.src && !state.audio.paused);
        const bgIsClock = !isMultiBg && !hasAudioClock && state.bgVideo.src && !state.bgVideo.paused;
        const contentIsClock = !hasAudioClock && !bgIsClock && state.contentVideo.src && !state.contentVideo.paused;
        if (!introRestricted && state.audio.src && !task?.muteVoice) {
            const targetVoice = clamp(
                bodyTime / getAudioDurationScale(task),
                0,
                audioDur > 0 ? Math.max(0, audioDur - 0.02) : 99999
            );
            if (exitedRestricted) {
                if (!state.audio.seeking && Math.abs((state.audio.currentTime || 0) - targetVoice) > 0.04) {
                    try { state.audio.currentTime = targetVoice; } catch (_) {}
                }
            } else if (audioDur > 0 && targetVoice < audioDur - 0.05) {
                setMediaTime(state.audio, targetVoice, 0);
            }
        }
        if (!isMultiBg && state.bgVideo.src && bgDur > 0) {
            const bgSourceTime = (bgAsVoice && phase.introDelay > 0) ? bodyTime : mainTime;
            const bgTime = bgSourceTime / getBgDurationScale(task);
            const target = positiveModulo(bgTime, bgDur);
            if (exitedRestricted && bgAsVoice && !state.bgVideo.seeking && Math.abs((state.bgVideo.currentTime || 0) - target) > 0.04) {
                try { state.bgVideo.currentTime = target; } catch (_) {}
            } else {
                setMediaTime(state.bgVideo, target, bgDur);
            }
        }
        if (state.bgmAudio.src && bgmDur > 0) {
            const bgmStart = Math.max(0, numberOr(task && task.bgmStart, 0));
            setMediaTime(state.bgmAudio, positiveModulo(bgmStart + mainTime, bgmDur), bgmDur);
        }
        const ambDur = mediaDuration(state.ambientAudio);
        if (state.ambientAudio?.src && ambDur > 0) {
            setMediaTime(state.ambientAudio, positiveModulo(mainTime, ambDur), ambDur);
        }
        if (!contentIsClock && state.contentVideo.src && contentDur > 0) {
            const trimStart = parseFloat((task || {}).contentVideoTrimStart) || 0;
            const trimEnd = parseFloat((task || {}).contentVideoTrimEnd) || 0;
            const usableDur = trimEnd > trimStart ? trimEnd - trimStart : Math.max(0.01, contentDur - trimStart);
            setMediaTime(state.contentVideo, trimStart + positiveModulo(mainTime, usableDur), usableDur);
        }
        if (phase.inHookOverlay && state.hookVideo?.src) {
            const hookDurRaw = mediaDuration(state.hookVideo);
            if (hookDurRaw > 0) {
                const hTrimStart = Math.max(0, numberOr(task && task.hookTrimStart, 0));
                const hSpeed = Math.max(0.01, numberOr(task && task.hookSpeed, 1));
                const hTarget = hTrimStart + Math.max(0, time - phase.coverDuration) * hSpeed;
                setMediaTime(state.hookVideo, clamp(hTarget, 0, hookDurRaw), 0, 0.25);
            }
        }
        syncPhasePlayback(phase, task);
        syncIntroAudioPlayback(task, phase);
        state._wasIntroRestricted = introRestricted;
    }

    function syncPhasePlayback(phase, task) {
        if (!state.isPlaying) return;
        if (phase.inCover) {
            if (state.coverVideo.src) state.coverVideo.play().catch(() => {});
            state.hookVideo?.pause();
            state.introAudio?.pause();
            pauseMainMedia();
            return;
        }
        if (phase.inHook) {
            state.coverVideo?.pause();
            if (state.hookVideo.src) {
                state.hookVideo.muted = false;
                state.hookVideo.volume = 1.0;
                state.hookVideo.play().catch(() => {});
            }
            state.introAudio?.pause();
            pauseMainMedia();
            return;
        }
        state.coverVideo?.pause();
        if (phase.inHookOverlay && state.hookVideo?.src) {
            const mixAudio = task?.hookAudioMix !== false;
            state.hookVideo.muted = !mixAudio;
            state.hookVideo.volume = mixAudio ? 0.85 : 0;
            if (state.hookVideo.paused) state.hookVideo.play().catch(() => {});
        } else {
            state.hookVideo?.pause();
        }
        playMainMedia(task, phase);
        syncIntroAudioPlayback(task, phase);
    }

    function pauseMainMedia() {
        state.audio?.pause();
        state.bgmAudio?.pause();
        state.ambientAudio?.pause();
        state.introAudio?.pause();
        state.bgVideo?.pause();
        state.bgFadeVideo?.pause();
        state.contentVideo?.pause();
    }

    function playMainMedia(task, phase = null) {
        if (state.audioCtx && state.audioCtx.state === 'suspended') {
            state.audioCtx.resume().catch(() => {});
        }
        if (phase && phase.inIntroLead) {
            if (state.audio && !state.audio.paused) state.audio.pause();
            if (state.audio && state.audio.src && !state.audio.seeking && Math.abs(state.audio.currentTime || 0) > 0.05) {
                try { state.audio.currentTime = 0; } catch (_) {}
            }
        } else if (state.audio && state.audio.src && !task?.muteVoice) {
            const audioDur = mediaDuration(state.audio);
            const bodyTime = phase ? (phase.bodyTime != null ? phase.bodyTime : phase.mainTime) : 0;
            const targetVoice = bodyTime / getAudioDurationScale(task);
            if ((!audioDur || targetVoice < audioDur - 0.05) && state.audio.paused) {
                state.audio.play().catch(() => {});
            }
        }
        if (state.bgVideo.src && state.bgVideo.paused) state.bgVideo.play().catch(() => {});
        const shouldPlayFade = isMultiBackgroundTask(task) ? Boolean(state._bgFadeActive) : true;
        if (shouldPlayFade && state.bgFadeVideo.src && state.bgFadeVideo.paused) state.bgFadeVideo.play().catch(() => {});
        else if (!shouldPlayFade && state.bgFadeVideo && !state.bgFadeVideo.paused) state.bgFadeVideo.pause();
        if (state.contentVideo.src && state.contentVideo.paused) state.contentVideo.play().catch(() => {});
        if (state.bgmAudio.src && task && getBgmPath(task) && state.bgmAudio.paused) state.bgmAudio.play().catch(() => {});
        if (state.ambientAudio?.src && task && getAmbientUrl(task) && effectiveAmbientVolume(task) > 0 && state.ambientAudio.paused) {
            state.ambientAudio.play().catch(() => {});
        }
    }

    function requestRender() {
        if (!state.isOpen) return;
        if (state._renderRaf) return;
        state._renderRaf = requestAnimationFrame(() => {
            state._renderRaf = null;
            if (state.isOpen) render();
        });
    }

    function render() {
        if (state._renderRaf) {
            cancelAnimationFrame(state._renderRaf);
            state._renderRaf = null;
        }
        if (!state.canvas) return;
        if (state.canvas.width !== getTargetWidth() || state.canvas.height !== getTargetHeight()) {
            resizeCanvas(true);
        }
        const task = getTask();
        const ctx = state.canvas.getContext('2d');
        const w = state.canvas.width;
        const h = state.canvas.height;
        const empty = state.root?.querySelector('[data-role="empty"]');
        let t = getCurrentTime();
        const dur = computeDuration();
        state.duration = dur;

        // seek 目标帧尚未解码时保持 Canvas 上一帧，避免清屏后短暂出现黑色。
        if (state.seekFrameLock && isSeekFramePending()) {
            applyAudioVolumes(task, getPhaseInfo(t, task));
            applyPlaybackRates(task);
            updateTimeUI(state.seekFrameLock.target, dur);
            return;
        }
        if (state.seekFrameLock) state.seekFrameLock = null;

        if (!task) {
            applyAudioVolumes(null, null);
            ctx.clearRect(0, 0, w, h);
            ctx.fillStyle = '#05070b';
            ctx.fillRect(0, 0, w, h);
            if (empty) empty.style.display = 'flex';
            updateTimeUI(0, 0);
            return;
        }
        if (empty) empty.style.display = 'none';

        if (state.isPlaying && dur > 0 && t >= dur) {
            if (isLoopEnabled()) {
                state.startedAt = performance.now() / 1000;
                state.pausedAt = 0;
                t = 0;
                state._wasIntroRestricted = null;
                syncMediaToTime(0);
            } else {
                state.pausedAt = dur;
                state.isPlaying = false;
                pauseMedia();
                updatePlayButton();
            }
        }

        const phase = getPhaseInfo(t, task);
        applyAudioVolumes(task, phase);
        applyPlaybackRates(task);
        syncMediaWhilePlaying(t, phase);
        const drawTime = phase.mainTime;
        const bodyTime = phase.bodyTime != null ? phase.bodyTime : drawTime;
        const overlayTime = phase.inCover ? phase.time : drawTime;
        // 与原始预览一致：配音时长缩放后，用原始音频时间查找/渲染字幕（含开场留白推迟）。
        const subtitleTime = bodyTime / getAudioDurationScale(task);

        ctx.clearRect(0, 0, w, h);
        drawBackground(ctx, task, w, h, phase);
        drawGlobalMask(ctx, getResolvedStyle(task), w, h, phase);
        drawContentVideo(ctx, task, w, h, phase);
        state.renderer?.renderAmbientLightingBase?.(getResolvedStyle(task), w, h);
        // 1. 先绘制插片轨与独立中间装饰层【✨ 点缀与颗粒】（严格位于视频素材前面、T字幕与普通覆层后面，绝不遮挡字幕）
        drawOverlays(ctx, task, overlayTime, w, h, phase, 'middle');
        // 2. 再按覆层与字幕上下关系绘制普通覆层和 T 字幕
        const overlayAboveSubtitle = task.overlayAboveSubtitle !== false;
        if (!overlayAboveSubtitle) drawOverlays(ctx, task, overlayTime, w, h, phase, 'overlay');
        drawSubtitles(ctx, task, subtitleTime, w, h, phase);
        if (overlayAboveSubtitle) drawOverlays(ctx, task, overlayTime, w, h, phase, 'overlay');
        drawWatermarks(ctx, w, h, task);
        if (phase.inHookOverlay && state.hookVideo?.src && state.hookVideo.readyState >= 2 && state.hookVideo.videoWidth > 0 && window.ReelsHookChromakey?.drawKeyedHookFrame) {
            window.ReelsHookChromakey.drawKeyedHookFrame(ctx, state.hookVideo, w, h, task);
        }
        updateCvModeToolbar(task);
        updateTimeUI(Math.min(t, dur || t), dur);
        syncTimelinePlayhead(t, task);
        syncTimelineDuration(dur, task);
    }

    function syncTimelinePlayhead(absoluteTime, task) {
        const editor = window._reelsState && window._reelsState.timelineEditor;
        if (!editor || typeof editor.setPlayhead !== 'function') return;
        editor.setPlayhead(absoluteToTimeline(absoluteTime, task));
    }

    function syncTimelineDuration(absoluteDuration, task) {
        const editor = window._reelsState && window._reelsState.timelineEditor;
        if (!editor || typeof editor.setDuration !== 'function') return;
        const timelineDuration = absoluteToTimeline(absoluteDuration, task);
        if (Math.abs((editor._duration || 0) - timelineDuration) > 0.05) {
            if (typeof window.reelsSyncTimelineFromPreview === 'function') {
                window.reelsSyncTimelineFromPreview(task, absoluteDuration);
            } else {
                editor.setDuration(timelineDuration);
            }
        }
    }

    function absoluteToTimeline(absoluteTime, task = getTask()) {
        return Math.max(0, (numberOr(absoluteTime, 0) - getTimelineOffset(task)) / getAudioDurationScale(task));
    }

    function timelineToAbsolute(timelineTime, task = getTask()) {
        return Math.max(0, numberOr(timelineTime, 0) * getAudioDurationScale(task) + getTimelineOffset(task));
    }

    function syncLegacySeekTime() {
        if (state.isPlaying || !state.isOpen) return;
        const legacyTime = readLegacyPreviewTime();
        if (!Number.isFinite(legacyTime)) return;
        if (state.lastLegacyTime == null) {
            state.lastLegacyTime = legacyTime;
            return;
        }
        if (Math.abs(legacyTime - state.lastLegacyTime) > 0.03) {
            state.lastLegacyTime = legacyTime;
            state.pausedAt = Math.max(0, legacyTime);
            syncMediaToTime(state.pausedAt);
        }
    }

    function readLegacyPreviewTime() {
        const rs = window._reelsState;
        if (!rs) return NaN;
        const lock = rs.previewSeekLock;
        if (lock && Number.isFinite(lock.target) && (!lock.until || performance.now() < lock.until)) {
            return lock.target;
        }
        if (Number.isFinite(rs.mockPausedTime)) return rs.mockPausedTime;
        return NaN;
    }

    function drawBackground(ctx, task, w, h, phase = getPhaseInfo(getCurrentTime(), task)) {
        const bgScale = numberOr(task && task.bgScale, 100);
        const bgRotation = numberOr(task && task.bgRotation, 0);
        const bgX = numberOr(task && task.bgX, 0);
        const bgY = numberOr(task && task.bgY, 0);

        if (phase.inCover) {
            drawCoverPhase(ctx, task, w, h);
            return;
        }
        if (phase.inHook) {
            if (state.hookImage && state.hookImage.complete && state.hookImage.naturalWidth > 0) {
                drawMediaCover(ctx, state.hookImage, w, h, 100, 0, 0, false, false);
                drawHookTransition(ctx, task, w, h, phase);
                return;
            }
            if (state.hookVideo.src && state.hookVideo.readyState >= 2 && state.hookVideo.videoWidth > 0) {
                drawMediaCover(ctx, state.hookVideo, w, h, 100, 0, 0, false, false);
                drawHookTransition(ctx, task, w, h, phase);
                return;
            }
            if (state.hookPoster && state.hookPoster.complete && state.hookPoster.naturalWidth > 0) {
                drawMediaCover(ctx, state.hookPoster, w, h, 100, 0, 0, false, false);
                drawHookTransition(ctx, task, w, h, phase);
                return;
            }
        }
        if (task && task.contentVideoBlurBg && getContentSource()) {
            drawContentBlurBackground(ctx, task, w, h);
            return;
        }
        if (task && task.contentVideoDirectBg && (state.contentVideo.src || state.contentImage)) {
            drawCroppedCover(ctx, getContentSource(), parseCrop(task.contentVideoCrop), w, h, bgScale, bgX, bgY, !!task.bgFlipH, !!task.bgFlipV, bgRotation);
            return;
        }
        if (task && task.bgMode === 'multi' && getEffectiveBgClipPool(task).length > 0) {
            drawMultiBackground(ctx, task, w, h, resolveMultiBackgroundAtTime(task, phase.mainTime));
        } else if (state.bgImage && state.bgImage.complete && state.bgImage.naturalWidth > 0) {
            drawMediaCover(ctx, state.bgImage, w, h, bgScale, bgX, bgY, !!task.bgFlipH, !!task.bgFlipV, bgRotation);
        } else if (state.bgVideo.src && state.bgVideo.readyState >= 2 && state.bgVideo.videoWidth > 0) {
            drawMediaCover(ctx, state.bgVideo, w, h, bgScale, bgX, bgY, !!task.bgFlipH, !!task.bgFlipV, bgRotation);
        } else if (state.bgPoster && state.bgPoster.complete && state.bgPoster.naturalWidth > 0) {
            drawMediaCover(ctx, state.bgPoster, w, h, bgScale, bgX, bgY, !!task.bgFlipH, !!task.bgFlipV, bgRotation);
        } else {
            const grad = ctx.createLinearGradient(0, 0, 0, h);
            grad.addColorStop(0, '#101622');
            grad.addColorStop(1, '#05070b');
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, w, h);
        }
    }

    function drawCoverPhase(ctx, task, w, h) {
        const cover = (task && task.cover) || {};
        const scale = numberOr(cover.bgScale, numberOr(task && task.bgScale, 100));
        const x = numberOr(cover.bgX, numberOr(task && task.bgX, 0));
        const y = numberOr(cover.bgY, numberOr(task && task.bgY, 0));
        const rotation = numberOr(cover.bgRotation, numberOr(task && task.bgRotation, 0));
        const flipH = !!(cover.bgFlipH || (task && task.bgFlipH));
        const flipV = !!(cover.bgFlipV || (task && task.bgFlipV));
        if (state.coverImage && state.coverImage.complete && state.coverImage.naturalWidth > 0) {
            drawMediaCover(ctx, state.coverImage, w, h, scale, x, y, flipH, flipV, rotation);
        } else if (state.coverVideo.src && state.coverVideo.readyState >= 2 && state.coverVideo.videoWidth > 0) {
            drawMediaCover(ctx, state.coverVideo, w, h, scale, x, y, flipH, flipV, rotation);
        } else if (state.bgImage && state.bgImage.complete && state.bgImage.naturalWidth > 0) {
            drawMediaCover(ctx, state.bgImage, w, h, scale, x, y, flipH, flipV, rotation);
        } else if (state.bgVideo.src && state.bgVideo.readyState >= 2 && state.bgVideo.videoWidth > 0) {
            drawMediaCover(ctx, state.bgVideo, w, h, scale, x, y, flipH, flipV, rotation);
        } else {
            ctx.fillStyle = '#000';
            ctx.fillRect(0, 0, w, h);
        }
    }

    function drawHookTransition(ctx, task, w, h, phase) {
        const transition = (task && task.hookTransition) || 'none';
        const transitionDur = transition !== 'none' ? numberOr(task && task.hookTransDuration, 0.5) : 0;
        const timeToEnd = phase.coverDuration + phase.hookDuration - phase.time;
        if (!(transitionDur > 0 && timeToEnd < transitionDur)) return;
        const bg = state.bgImage || state.bgVideo;
        if (!bg) return;
        const canDraw = bg === state.bgImage
            ? state.bgImage.complete && state.bgImage.naturalWidth > 0
            : state.bgVideo.readyState >= 2 && state.bgVideo.videoWidth > 0;
        if (!canDraw) return;
        ctx.save();
        ctx.globalAlpha = clamp(1 - timeToEnd / transitionDur, 0, 1);
        drawMediaCover(ctx, bg, w, h, numberOr(task && task.bgScale, 100), numberOr(task && task.bgX, 0), numberOr(task && task.bgY, 0), !!task.bgFlipH, !!task.bgFlipV, numberOr(task && task.bgRotation, 0));
        ctx.restore();
    }

    function drawMultiBackground(ctx, task, w, h, clips) {
        const bgScale = numberOr(task && task.bgScale, 100);
        const bgX = numberOr(task && task.bgX, 0);
        const bgY = numberOr(task && task.bgY, 0);
        const bgRotation = numberOr(task && task.bgRotation, 0);
        const flipH = !!(task && task.bgFlipH);
        const flipV = !!(task && task.bgFlipV);
        if (!clips || !clips.current) {
            ctx.fillStyle = '#000';
            ctx.fillRect(0, 0, w, h);
            return;
        }

        syncMultiVideoPlayers(task, clips);
        const drawClip = (clip) => {
            const src = getMultiClipSource(clip);
            if (src) {
                drawMediaCover(ctx, src, w, h, bgScale, bgX, bgY, flipH, flipV, bgRotation);
            } else {
                ctx.fillStyle = '#11151d';
                ctx.fillRect(0, 0, w, h);
            }
        };

        if (!clips.transition) {
            drawClip(clips.current);
            return;
        }

        const outgoing = clips.transition;
        const incoming = clips.current;
        const progress = clamp(numberOr(outgoing.progress, 0), 0, 1);
        const type = outgoing.type || 'crossfade';
        drawClip(outgoing);

        ctx.save();
        if (type === 'crossfade' || type === 'fade') {
            ctx.globalAlpha = progress;
            drawClip(incoming);
        } else if (type === 'fade_black' || type === 'fadeblack') {
            if (progress < 0.5) {
                ctx.fillStyle = `rgba(0,0,0,${progress * 2})`;
                ctx.fillRect(0, 0, w, h);
            } else {
                ctx.globalAlpha = (progress - 0.5) * 2;
                drawClip(incoming);
            }
        } else if (type === 'fade_white' || type === 'fadewhite') {
            if (progress < 0.5) {
                ctx.fillStyle = `rgba(255,255,255,${progress * 2})`;
                ctx.fillRect(0, 0, w, h);
            } else {
                ctx.globalAlpha = (progress - 0.5) * 2;
                drawClip(incoming);
            }
        } else if (type === 'slide_left' || type === 'slideleft') {
            ctx.beginPath();
            ctx.rect(w * (1 - progress), 0, w * progress, h);
            ctx.clip();
            drawClip(incoming);
        } else if (type === 'slide_right' || type === 'slideright' || type === 'wipe' || type === 'wipeleft') {
            ctx.beginPath();
            ctx.rect(0, 0, w * progress, h);
            ctx.clip();
            drawClip(incoming);
        } else {
            drawClip(incoming);
        }
        ctx.restore();
    }

    function getMultiClipSource(clip) {
        if (!clip) return null;
        if (clip.isImage) {
            let img = state.multiBgImages.get(clip.path);
            if (!img) {
                img = new Image();
                img.onload = () => render();
                img.onerror = () => render();
                img.src = toPlayablePath(clip.path);
                state.multiBgImages.set(clip.path, img);
            }
            return img.complete && img.naturalWidth > 0 ? img : null;
        }
        for (const video of [state.bgVideo, state.bgFadeVideo]) {
            if (video.dataset.multiPath === clip.path && video.readyState >= 2 && video.videoWidth > 0) return video;
        }
        return window.reelsGetBackgroundPoster?.(clip.path) || null;
    }

    function syncMultiVideoPlayers(task, clips) {
        const bgDurFactor = Math.max(0.01, numberOr(task && task.bgDurScale, 100) / 100);
        const playbackRate = 1 / bgDurFactor;
        const shouldPlay = state.isPlaying && !getPhaseInfo(getCurrentTime(), task).inCover && !getPhaseInfo(getCurrentTime(), task).inHook;
        const bgBaseGain = Math.max(0, effectiveBgVolume(task) / 100);
        const needed = [];
        if (clips.transition && !clips.transition.isImage) needed.push(clips.transition);
        if (clips.current && !clips.current.isImage) needed.push(clips.current);

        const setPreviewVideoGain = (video, gain) => {
            const nextGain = clamp(gain, 0, 1);
            const gainNode = state.mediaSources && state.mediaSources.has(video) && state.gainNodes && state.gainNodes.get(video);
            if (gainNode && state.audioCtx) {
                gainNode.gain.setValueAtTime(nextGain, state.audioCtx.currentTime);
                video.volume = nextGain > 0 ? 1 : 0;
            } else {
                video.volume = nextGain;
            }
            video.muted = nextGain <= 0.001;
        };

        const assign = (video, clip, gain) => {
            const compatKey = normalizeCompatKey(clip.path);
            if (compatKey && state.compatPending.has(compatKey) && video.dataset.multiPath === clip.path) {
                return;
            }
            const url = toCompatOrPlayablePath(clip.path);
            
            if (video.dataset.multiPath !== clip.path || video._rpv2AssignedUrl !== url) {
                video.pause();
                video.dataset.multiPath = clip.path;
                video.dataset.logicalSourcePath = clip.path;
                video._rpv2AssignedUrl = url;
                window.reelsPrimeBackgroundVideo?.(video, clip.path, render);
                window.reelsLoadBackgroundPoster?.(clip.path).then(() => { if (video.dataset.multiPath === clip.path) render(); });
                video.src = url;
                video.load();
                maybeUpgradeMediaToFluidProxy(video, clip.path);
            }
            video.playbackRate = playbackRate;
            const dur = mediaDuration(video);
            const target = dur > 0 ? (clip.localTime >= dur ? positiveModulo(clip.localTime, dur) : clip.localTime) : clip.localTime;
            setMediaTime(video, target, dur);
            setPreviewVideoGain(video, gain);
            if (shouldPlay && video.paused) video.play().catch(() => {});
            if (!shouldPlay && !video.paused) video.pause();
        };

        let firstGain = bgBaseGain;
        let secondGain = bgBaseGain;
        if (clips.transition && needed.length > 1) {
            const progress = clamp(numberOr(clips.transition.progress, 0), 0, 1);
            firstGain = bgBaseGain * (1 - progress);
            secondGain = bgBaseGain * progress;
        }

        if (needed[0]) assign(state.bgVideo, needed[0], firstGain);
        else state.bgVideo.pause();
        if (needed[1]) {
            state._bgFadeActive = true;
            assign(state.bgFadeVideo, needed[1], secondGain);
        } else {
            state._bgFadeActive = false;
            if (!state.bgFadeVideo.paused) state.bgFadeVideo.pause();
        }
    }

    function drawContentBlurBackground(ctx, task, w, h) {
        const src = getContentSource();
        if (!src) return;
        const crop = parseCrop(task.contentVideoCrop);
        const srcW = src.videoWidth || src.naturalWidth || src.width || 0;
        const srcH = src.videoHeight || src.naturalHeight || src.height || 0;
        if (!(srcW > 0 && srcH > 0)) return;
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, w, h);
        const blur = Math.max(0, numberOr(task.contentVideoBlur, 40));
        const brightness = numberOr(task.contentVideoBrightness, 60) / 100;

        // GPU-friendly 1/8th offscreen downsampled blur + hardware bilinear upscale (~64x fewer blurred pixels)
        if (typeof document !== 'undefined' && document.createElement && blur >= 6 && w >= 240 && h >= 240) {
            const downFactor = 8;
            const bw = Math.max(64, Math.round(w / downFactor));
            const bh = Math.max(64, Math.round(h / downFactor));
            if (!state._blurCanvas) {
                state._blurCanvas = document.createElement('canvas');
                state._blurCtx = state._blurCanvas.getContext('2d');
            }
            if (state._blurCtx) {
                if (state._blurCanvas.width !== bw || state._blurCanvas.height !== bh) {
                    state._blurCanvas.width = bw;
                    state._blurCanvas.height = bh;
                }
                const bCtx = state._blurCtx;
                bCtx.save();
                bCtx.clearRect(0, 0, bw, bh);
                bCtx.filter = `blur(${Math.max(1, (blur / downFactor)).toFixed(2)}px) brightness(${brightness})`;
                drawCroppedCover(bCtx, src, crop, bw, bh, numberOr(task.bgScale, 100), numberOr(task.bgX, 0), numberOr(task.bgY, 0), !!task.bgFlipH, !!task.bgFlipV, numberOr(task.bgRotation, 0));
                bCtx.restore();

                ctx.save();
                ctx.imageSmoothingEnabled = true;
                try { ctx.imageSmoothingQuality = 'high'; } catch (_) {}
                ctx.drawImage(state._blurCanvas, 0, 0, bw, bh, 0, 0, w, h);
                ctx.restore();
                return;
            }
        }

        ctx.save();
        ctx.filter = `blur(${blur}px) brightness(${brightness})`;
        drawCroppedCover(ctx, src, crop, w, h, numberOr(task.bgScale, 100), numberOr(task.bgX, 0), numberOr(task.bgY, 0), !!task.bgFlipH, !!task.bgFlipV, numberOr(task.bgRotation, 0));
        ctx.restore();
    }

    function drawContentVideo(ctx, task, w, h, phase = getPhaseInfo(getCurrentTime(), task)) {
        if (!task || !task.contentVideoPath || task.contentVideoDirectBg || phase.inCover || phase.inHook) return;
        const src = getContentSource();
        if (!src) return;

        const srcW = src.videoWidth || src.naturalWidth || src.width || 0;
        const srcH = src.videoHeight || src.naturalHeight || src.height || 0;
        if (!(srcW > 0 && srcH > 0)) return;

        const autoDesign = (window.ReelsCompositeMask && typeof window.ReelsCompositeMask.resolveDesignDimensions === 'function')
            ? window.ReelsCompositeMask.resolveDesignDimensions(w, h)
            : (w > h
                ? { designW: Math.max(2, Math.round(DEFAULT_W * (w / h)) || 1920), designH: DEFAULT_W }
                : { designW: DEFAULT_W, designH: Math.max(2, Math.round(DEFAULT_W * (h / w)) || DEFAULT_H) });

        if (window.ReelsCompositeMask && typeof window.ReelsCompositeMask.drawCompositedContentLayer === 'function') {
            const showGuide = Boolean(task.contentVideoPath && !task.contentVideoDirectBg && (
                state.cvSelected || state.cvDrag || state.cvDragMode === 'inner' || state.cvDragMode === 'box'
            ));
            window.ReelsCompositeMask.drawCompositedContentLayer(ctx, src, srcW, srcH, w, h, task, {
                ...autoDesign,
                showGuide,
                dragTarget: state.cvDragMode === 'inner' ? 'inner' : 'box',
            });
            return;
        }

        const crop = parseCrop(task.contentVideoCrop);
        const sx = srcW * crop.x;
        const sy = srcH * crop.y;
        const sw = srcW * crop.w;
        const sh = srcH * crop.h;
        const scale = (numberOr(task.contentVideoScale, 100) / 100) * Math.min(w / sw, h / sh);
        const dw = sw * scale;
        const dh = sh * scale;
        let dx = (w - dw) / 2;
        let dy = (h - dh) / 2;

        const posX = task.contentVideoX;
        const posY = task.contentVideoY;
        if (posX && posX !== 'center') {
            const n = parseFloat(posX);
            if (Number.isFinite(n)) dx += Math.abs(n) <= 1 ? w * n : (n / autoDesign.designW) * w;
        }
        if (posY && posY !== 'center') {
            const n = parseFloat(posY);
            if (Number.isFinite(n)) dy += Math.abs(n) <= 1 ? h * n : (n / autoDesign.designH) * h;
        }
        drawImageMaybeFlipped(ctx, src, sx, sy, sw, sh, dx, dy, dw, dh, !!task.contentVideoFlipH, !!task.contentVideoFlipV);
    }

    function drawGlobalMask(ctx, style, w, h, phase) {
        if (!style || !style.global_mask_enabled || phase.inHook) return;
        ctx.save();
        ctx.globalAlpha = clamp(numberOr(style.global_mask_opacity, 0.5), 0, 1);
        ctx.fillStyle = style.global_mask_color || '#000000';
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
    }

    function drawSubtitles(ctx, task, time, w, h, phase = getPhaseInfo(getCurrentTime(), task)) {
        const show = state.root?.querySelector('[data-role="subs"]')?.checked !== false;
        if (!state.renderer || !task) return;
        const style = getResolvedStyle(task);
        if (!style) return;

        try {
            // This is an editing guide, not subtitle content. Keep it visible
            // through subtitle gaps (and cover/hook phases) whenever enabled.
            drawSubtitleRange(ctx, style, w, h);
            const showIntro = state.root?.querySelector('[data-role="intro"]')?.checked !== false;
            const introSuppressesBody = Boolean(window.ReelsOverlay?.isIntroSuppressingBodySubtitles?.(getLiveOverlays(task), phase.mainTime, { showIntro }));
            if (!show || phase.inCover || phase.inHook || phase.inIntroLead || introSuppressesBody) return;
            const hasKineticBackdrop = style.anim_in_type === 'kinetic_glow_stack' &&
                typeof state.renderer.renderKineticGlowBackdrop === 'function';
            if (hasKineticBackdrop) {
                state.renderer.renderKineticGlowBackdrop(style, w, h);
            }
            const segs = Array.isArray(task.segments) ? task.segments : [];
            let segment = findActiveSegment(task, time, style);
            if (!segment && !state.isPlaying && segs.length > 0 && time <= numberOr(segs[0].start, 0) + 0.05) {
                segment = segs[0];
            }
            if (!segment) return;
            let renderTime = time;
            if (!state.isPlaying) {
                const segStart = numberOr(segment.start, 0);
                const segEnd = Math.max(segStart + 0.05, numberOr(segment.end, segStart + 1));
                const segDur = segEnd - segStart;
                const inDur = (style.anim_in_type && style.anim_in_type !== 'none')
                    ? Math.max(0.15, numberOr(style.anim_in_duration, 0.3))
                    : 0.15;
                if (style.fullpage_typewriter && time <= segStart + 0.05) {
                    const lastSegEnd = segs.length > 0
                        ? Math.max(segEnd, numberOr(segs[Math.min(segs.length - 1, 2)].end, segEnd))
                        : segEnd;
                    renderTime = Math.max(segEnd * 0.85, Math.min(lastSegEnd, segStart + 2.4));
                } else if (time <= segStart + inDur) {
                    renderTime = Math.min(segEnd - 0.01, Math.max(time, segStart + Math.min(segDur * 0.55, Math.max(inDur + 0.08, 0.45))));
                }
            }
            if (typeof state.renderer.setContextSegments === 'function') {
                state.renderer.setContextSegments(task.segments || [segment], task.ttsText || task.aiScript || '');
            }
            state.renderer.renderSubtitle(style, segment, renderTime, w, h, false, hasKineticBackdrop);
        } catch (err) {
            console.warn('[PreviewV2] subtitle render failed', err);
        }
    }

    function drawOverlays(ctx, task, time, w, h, phase = getPhaseInfo(getCurrentTime(), task), passMode = 'all') {
        const showOverlay = state.root?.querySelector('[data-role="overlays"]')?.checked !== false;
        const showDecor = state.root?.querySelector('[data-role="decor"]')?.checked !== false;
        const showSticker = state.root?.querySelector('[data-role="stickers"]')?.checked !== false;
        const showIntro = state.root?.querySelector('[data-role="intro"]')?.checked !== false;
        const showXiaohua = false;
        const showPrayer = false;
        if (!window.ReelsOverlay || !task) return;
        // 各自独立开关控制：小图标(sticker)、开场效果(intro_countdown)、点缀(decor+cta)
        // 与普通覆层(showOverlay)完全互不串扰。
        const inserts = !phase.inCover && !phase.inHook
            ? getInsertTrackOverlays(task, w, h)
            : [];
        const overlays = phase.inCover && task.cover && Array.isArray(task.cover.overlays)
            ? task.cover.overlays
            : (phase.inHook ? [] : getLiveOverlays(task));
        const filterByToggle = (ov) => {
            if (!ov) return false;
            if (ov._insertClip) return true;
            if (ov._branch_kind === 'xiaohua') return !ov.disabled && Boolean(showXiaohua);
            if (ov._branch_kind === 'reels_prayer') return !ov.disabled && Boolean(showPrayer);
            if (ov.is_intro_countdown || ov.type === 'intro_countdown') return !ov.disabled && Boolean(showIntro);
            if (ov.type === 'sticker') return !ov.disabled && Boolean(showSticker);
            if (ov.is_phone_cta) return !ov.disabled && Boolean(showDecor);
            if (ov.type === 'decor') return Boolean(showDecor);
            return Boolean(showOverlay);
        };
        const filterByPass = (ov) => {
            if (!ov) return false;
            const isIntroUnderSubtitle = Boolean((ov.is_intro_countdown || ov.type === 'intro_countdown') && ov.intro_delay_body === false);
            const isMiddle = Boolean(ov._insertClip || ov.type === 'decor' || isIntroUnderSubtitle);
            if (passMode === 'middle') return isMiddle;
            if (passMode === 'overlay') return !isMiddle;
            return true;
        };
        const allEnabled = !phase.inCover && !phase.inHook && typeof window.ReelsRenderPlan?.getCompositedOverlays === 'function'
            ? window.ReelsRenderPlan.getCompositedOverlays(task, { width: w, height: h }).filter(filterByToggle)
            : [...inserts, ...overlays.filter(filterByToggle)];
        const drawable = allEnabled.filter(filterByPass);
        const introDelay = Math.max(0, Number(phase?.introDelay) || 0);
        const resolveOverlayEvalTime = (ov) => {
            if (!(introDelay > 0) || !ov || ov.is_intro_countdown || ov.type === 'intro_countdown' || ov.type === 'decor' || ov._insertClip || ov.intro_keep_visible) {
                return time;
            }
            return time - introDelay;
        };
        // Compute scroll anchors before compositing, without changing layer order.
        // Rendering a preview copy must publish its anchor to the bound media.
        if (drawable.some(ov => ov?.bind_scroll_overlay_id)) {
            const measure = state.scrollMeasureCanvas || (state.scrollMeasureCanvas = document.createElement('canvas'));
            if (measure.width !== w) measure.width = w;
            if (measure.height !== h) measure.height = h;
            const measureCtx = measure.getContext('2d');
            measureCtx.clearRect(0, 0, w, h);
            for (const ov of allEnabled) {
                if (!ov || ov.type !== 'scroll') continue;
                delete ov._scrollBodyFirstLineY;
                delete ov._scrollBodyCurX;
                delete ov._scrollMeasuredEvalTime;
                const evalTime = resolveOverlayEvalTime(ov);
                const isEndPreview = Boolean(window?._reelsState?._scrollPreviewEnd);
                if (ov.disabled || (!isEndPreview && evalTime < numberOr(ov.start, 0))) continue;
                const measured = { ...(window.ReelsScrollTiming?.renderingOverlay(ov, task, {
                    bodyDuration: Math.max(0, computeDuration() - getTimelineOffset(task) - introDelay),
                    mediaDurations: window._reelsState?._mediaDurations || {},
                }) || ov), _taskSegments: task.segments, _exporting: false, _previewPlaying: Boolean(state.isPlaying) };
                const resolvedEnd = Number.isFinite(Number(measured.end)) ? Number(measured.end) : numberOr(ov.end, 10);
                const measureTime = isEndPreview ? resolvedEnd : evalTime;
                try {
                    window.ReelsOverlay.drawOverlay(measureCtx, measured, measureTime, w, h);
                    ov._scrollBodyFirstLineY = measured._scrollBodyFirstLineY;
                    ov._scrollBodyCurX = measured._scrollBodyCurX;
                    ov._scrollResolvedEndTime = resolvedEnd;
                    ov._scrollMeasuredEvalTime = measureTime;
                    ov._scrollMeasuredW = w;
                    ov._scrollMeasuredH = h;
                    ov._taskSegments = task.segments;
                } catch (err) { console.warn('[PreviewV2] scroll anchor failed', err); }
            }
        }
        const isPlayingNow = Boolean(state.isPlaying);
        const selectedOverlayId = window._reelsState?.overlaySelectedId || null;
        const isStickerTabActive = Boolean(
            window._reelsInspectorActiveTab === 'sticker' ||
            (typeof document !== 'undefined' && typeof document.getElementById === 'function' && document.getElementById('inspector-tab-sticker')?.style?.display !== 'none')
        );
        for (const ov of drawable) {
            if (!ov || ov.disabled) continue;
            const start = numberOr(ov.start, 0);
            const end = numberOr(ov.end, 9999);
            const evalTime = resolveOverlayEvalTime(ov);
            // 与 WYSIWYG 输出一致：普通覆层只在时间范围内显示；
            // 滚动 / 自动全程贴纸覆层到达预设默认 end 后保持显示。
            const isAutoFull = window.ReelsOverlay?.isFullDurationAutoOverlay
                ? window.ReelsOverlay.isFullDurationAutoOverlay(ov)
                : Boolean((ov.type === 'scroll' || ov.type === 'sticker') && ov.scroll_end_auto !== false && !(Array.isArray(ov.display_ranges) && ov.display_ranges.length));
            const outOfWindow = evalTime < start || (!isAutoFull && ov.type !== 'scroll' && evalTime > end);
            // 暂停编辑态下，若用户刚点选贴纸/覆层（含带开场留白或延后 start>0 的任务），允许立即在画布上显示与拖拽，
            // 播放与正式导出仍严格按时间轴与开场留白生效。
            const allowPausedPreview = !isPlayingNow && !phase.inCover && !phase.inHook && (
                Boolean(ov._ctaAnimPreviewStart) ||
                (Boolean(selectedOverlayId) && ov.id === selectedOverlayId) ||
                (ov.type === 'sticker' && isStickerTabActive)
            );
            if (outOfWindow && !allowPausedPreview) continue;
            const drawEvalTime = (outOfWindow && allowPausedPreview) ? Math.max(start, 0) : evalTime;
                if (typeof ctx?.save === 'function') ctx.save();
                try {
                    // Preview must never inherit a stale/concurrent export marker,
                    // otherwise ReelsOverlay intentionally suppresses guide boxes.
                    const bodySpan = (ov.is_intro_countdown || ov.type === 'intro_countdown' || ov.type === 'decor' || ov._insertClip) ? 0 : introDelay;
                    const effective = window.ReelsScrollTiming?.renderingOverlay(ov, task, {
                        bodyDuration: Math.max(0, computeDuration() - getTimelineOffset(task) - bodySpan),
                        mediaDurations: window._reelsState?._mediaDurations || {},
                    }) || ov;
                    const previewOv = { ...effective, _allOverlays: allEnabled, _taskSegments: task.segments, _exporting: false, _previewPlaying: Boolean(state.isPlaying) };
                    window.ReelsOverlay.drawOverlay(ctx, previewOv, drawEvalTime, w, h);
                    if (!previewOv._ctaAnimPreviewStart && ov._ctaAnimPreviewStart) {
                        delete ov._ctaAnimPreviewStart;
                        delete ov._loopPreviewImmediate;
                    }
                    // Keep computed bounds available to hit-testing/property UI.
                    for (const key of ['_renderedX', '_renderedY', '_renderedW', '_renderedH', '_scrollBodyFirstLineY', '_scrollBodyCurX']) {
                        if (previewOv[key] != null) ov[key] = previewOv[key];
                    }
                } catch (err) {
                    console.warn('[PreviewV2] overlay render failed', err);
                } finally {
                    if (typeof ctx?.restore === 'function') ctx.restore();
                }
        }
        if (!state.isPlaying && drawable.some(item => item && item._ctaAnimPreviewStart)) {
            requestRender();
        }
        if (!phase.inCover && !phase.inHook && passMode !== 'middle') drawOverlaySelection(ctx, drawable, time, w, h);
    }

    function drawOverlaySelection(ctx, overlays, time, w, h) {
        const selectedId = window._reelsState && window._reelsState.overlaySelectedId;
        if (!selectedId || !Array.isArray(overlays)) return;
        const ov = overlays.find(item => item && item.id === selectedId);
        if (!ov || ov.disabled || ov.type === 'decor' || ov.type === 'intro_countdown' || ov.is_intro_countdown) return;
        const bounds = getOverlayBounds(ov, time, w, h);
        if (!bounds) return;
        const handle = Math.max(8, Math.min(14, w / 90));

        ctx.save();
        ctx.strokeStyle = '#4c9eff';
        ctx.lineWidth = Math.max(2, w / 540);
        ctx.setLineDash([8, 5]);
        ctx.strokeRect(bounds.x, bounds.y, bounds.w, bounds.h);
        ctx.setLineDash([]);
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#4c9eff';
        const points = [
            [bounds.x, bounds.y],
            [bounds.x + bounds.w / 2, bounds.y],
            [bounds.x + bounds.w, bounds.y],
            [bounds.x, bounds.y + bounds.h / 2],
            [bounds.x + bounds.w, bounds.y + bounds.h / 2],
            [bounds.x, bounds.y + bounds.h],
            [bounds.x + bounds.w / 2, bounds.y + bounds.h],
            [bounds.x + bounds.w, bounds.y + bounds.h],
        ];
        for (const [x, y] of points) {
            ctx.fillRect(x - handle / 2, y - handle / 2, handle, handle);
            ctx.strokeRect(x - handle / 2, y - handle / 2, handle, handle);
        }
        ctx.restore();
    }

    function getOverlayBounds(ov, time, canvasW, canvasH) {
        let width = numberOr(ov.w, 100);
        let height = numberOr(ov.h, 100);
        let x = numberOr(ov.x, 0);
        let y = ov.type === 'textcard' && ov._renderedY != null ? numberOr(ov._renderedY, 0) : numberOr(ov.y, 0);
        if (ov.type === 'textcard' && ov._renderedH != null) height = numberOr(ov._renderedH, height);
        const hasBoundRendered = Boolean(ov.bind_scroll_overlay_id && ov._renderedY != null);
        if (hasBoundRendered || (ov.type === 'scroll' && ov._renderedW > 0 && ov._renderedH > 0)) {
            x = numberOr(ov._renderedX, x);
            y = numberOr(ov._renderedY, y);
            if (ov._renderedW > 0) width = numberOr(ov._renderedW, width);
            if (ov._renderedH > 0) height = numberOr(ov._renderedH, height);
        }

        if (!hasBoundRendered && ov.anim_dest_enabled && ov.type !== 'scroll') {
            const start = numberOr(ov.start, 0);
            const end = numberOr(ov.end, 0);
            if (end > start) {
                const fallbackStartX = (x + width / 2) - canvasW / 2;
                const fallbackStartY = (y + height / 2) - canvasH / 2;
                const startX = numberOr(ov.anim_start_x, fallbackStartX);
                const startY = numberOr(ov.anim_start_y, fallbackStartY);
                const endX = numberOr(ov.anim_end_x, startX);
                const endY = numberOr(ov.anim_end_y, startY);
                const explicitDuration = numberOr(ov.anim_duration, 0);
                const speed = numberOr(ov.anim_speed, 0);
                const distance = Math.hypot(endX - startX, endY - startY);
                const fallbackDuration = end >= 9999 ? 5 : end - start;
                const animDuration = ov.anim_timing_mode === 'speed' && speed > 0
                    ? Math.max(0.001, distance / speed)
                    : (explicitDuration > 0 ? explicitDuration : fallbackDuration);
                let progress = clamp((time - start) / Math.max(0.001, animDuration), 0, 1);
                if (ov._previewAtEnd) progress = 1;
                const easingName = ov.anim_easing || 'ease_in_out_quad';
                const easing = window.ReelsAnimEngine && window.ReelsAnimEngine.EASING_MAP
                    ? window.ReelsAnimEngine.EASING_MAP[easingName] || window.ReelsAnimEngine.EASING_MAP.ease_in_out_quad
                    : null;
                const eased = easing ? easing(progress) : progress;
                const pointX = startX + (endX - startX) * eased;
                const pointY = startY + (endY - startY) * eased;
                x = canvasW / 2 + pointX - width / 2;
                y = canvasH / 2 + pointY - height / 2;
            }
        }
        return { x, y, w: width, h: height };
    }

    function drawSubtitleRange(ctx, style, w, h) {
        const rangeToggle = document.getElementById('reels-show-subtitle-range');
        if (rangeToggle && !rangeToggle.checked) return;
        if (typeof window._drawSubtitlePreviewRange === 'function') {
            window._drawSubtitlePreviewRange(ctx, style, w, h);
            return;
        }
        const x = Number.isFinite(parseFloat(style.range_x)) ? parseFloat(style.range_x) : 0;
        const y = Number.isFinite(parseFloat(style.range_y)) ? parseFloat(style.range_y) : 0;
        const rw = Number.isFinite(parseFloat(style.range_w)) ? parseFloat(style.range_w) : 100;
        const rh = Number.isFinite(parseFloat(style.range_h)) ? parseFloat(style.range_h) : 100;
        if (rw >= 99.9 && rh >= 99.9 && Math.abs(x) < 0.01 && Math.abs(y) < 0.01) return;
        ctx.save();
        ctx.strokeStyle = 'rgba(76, 158, 255, 0.75)';
        ctx.lineWidth = Math.max(2, w / 540);
        ctx.setLineDash([10, 8]);
        ctx.strokeRect((x / 100) * w, (y / 100) * h, (rw / 100) * w, (rh / 100) * h);
        ctx.restore();
    }

    function drawWatermarks(ctx, w, h, task = null) {
        const resolved = typeof window !== 'undefined' && typeof window._resolveReelsWatermarksForTask === 'function'
            ? window._resolveReelsWatermarksForTask(task)
            : ((window._reelsState && window._reelsState.watermarks) || []);
        const watermarks = Array.isArray(resolved) ? resolved : [];
        if (watermarks.length === 0) return;
        for (const wm of watermarks) {
            if (!wm || !wm.enabled) continue;
            if (wm.type === 'image') drawImageWatermark(ctx, wm, w, h);
            else drawTextWatermark(ctx, wm, w, h);
        }
    }

    function drawImageWatermark(ctx, wm, w, h) {
        if (!wm.imagePath) return;
        const entry = getWatermarkImage(wm.imagePath);
        if (!entry || entry.status !== 'loaded' || !entry.img) return;
        const img = entry.img;
        const imgW = img.naturalWidth || img.width || 0;
        const imgH = img.naturalHeight || img.height || 0;
        if (!(imgW > 0 && imgH > 0)) return;

        const scale = numberOr(wm.imageScale, 100) / 100;
        const dw = imgW * scale;
        const dh = imgH * scale;
        const point = watermarkPoint(wm, w, h);
        let dx = point.x;
        let dy = point.y;
        switch (wm.imageAnchor || 'center') {
            case 'top-left': break;
            case 'top-right': dx -= dw; break;
            case 'bottom-left': dy -= dh; break;
            case 'bottom-right': dx -= dw; dy -= dh; break;
            case 'center':
            default:
                dx -= dw / 2;
                dy -= dh / 2;
                break;
        }

        ctx.save();
        ctx.globalAlpha = clamp(numberOr(wm.opacity, 1), 0, 1);
        drawImageMaybeFlipped(ctx, img, 0, 0, imgW, imgH, dx, dy, dw, dh, !!wm.flipH, !!wm.flipV);
        ctx.restore();
    }

    function drawTextWatermark(ctx, wm, w, h) {
        if (!wm.text) return;
        const fontSize = Math.max(4, numberOr(wm.fontSize, 20));
        const lines = String(wm.text).split('\n');
        const fontFamily = wm.fontFamily || wm.font || 'Arial, sans-serif';
        const padH = Math.round(fontSize * 0.5);
        const padV = Math.round(fontSize * 0.35);
        const lineGap = Math.round(fontSize * 0.18);

        ctx.save();
        ctx.font = `${fontSize}px ${fontFamily}`;
        ctx.textBaseline = 'middle';
        let maxTextW = 0;
        for (const line of lines) maxTextW = Math.max(maxTextW, ctx.measureText(line).width);
        const boxW = maxTextW + padH * 2;
        const boxH = lines.length * fontSize + Math.max(0, lines.length - 1) * lineGap + padV * 2;
        const pos = watermarkBoxPosition(wm, w, h, boxW, boxH);

        const bgOpacity = clamp(numberOr(wm.bgOpacity, 0.5), 0, 1);
        if (bgOpacity > 0) {
            ctx.globalAlpha = bgOpacity;
            ctx.fillStyle = wm.bgColor || '#000000';
            roundRect(ctx, pos.x, pos.y, boxW, boxH, Math.round(fontSize * 0.2));
            ctx.fill();
        }

        ctx.globalAlpha = clamp(numberOr(wm.textOpacity ?? wm.opacity, 1), 0, 1);
        ctx.fillStyle = wm.color || '#FFFFFF';
        if (wm.shadow) {
            ctx.shadowColor = wm.shadowColor || 'rgba(0,0,0,0.65)';
            ctx.shadowBlur = numberOr(wm.shadowBlur, 4);
            ctx.shadowOffsetX = numberOr(wm.shadowX, 1);
            ctx.shadowOffsetY = numberOr(wm.shadowY, 1);
        }
        let y = pos.y + padV + fontSize / 2;
        for (const line of lines) {
            if (wm.stroke) {
                ctx.lineWidth = numberOr(wm.strokeWidth, 3);
                ctx.strokeStyle = wm.strokeColor || '#000000';
                ctx.strokeText(line, pos.x + padH, y);
            }
            ctx.fillText(line, pos.x + padH, y);
            y += fontSize + lineGap;
        }
        ctx.restore();
    }

    function getWatermarkImage(pathValue) {
        const src = toPlayablePath(pathValue);
        if (!src) return null;
        let entry = watermarkImageCache.get(src);
        if (!entry) {
            const img = new Image();
            entry = { img, status: 'loading' };
            img.onload = () => {
                entry.status = 'loaded';
                render();
            };
            img.onerror = () => {
                entry.status = 'error';
                render();
            };
            img.src = src;
            watermarkImageCache.set(src, entry);
        }
        return entry;
    }

    function watermarkPoint(wm, w, h) {
        const margin = 16;
        let x = w - margin;
        let y = margin;
        switch (wm.position || 'top-right') {
            case 'top-left': x = margin; y = margin; break;
            case 'top-center': x = w / 2; y = margin; break;
            case 'top-right': x = w - margin; y = margin; break;
            case 'center-left': x = margin; y = h / 2; break;
            case 'center': x = w / 2; y = h / 2; break;
            case 'center-right': x = w - margin; y = h / 2; break;
            case 'bottom-left': x = margin; y = h - margin; break;
            case 'bottom-center': x = w / 2; y = h - margin; break;
            case 'bottom-right': x = w - margin; y = h - margin; break;
            case 'custom': x = 0; y = 0; break;
        }
        return { x: x + numberOr(wm.x, 0), y: y + numberOr(wm.y, 0) };
    }

    function watermarkBoxPosition(wm, w, h, boxW, boxH) {
        const margin = 16;
        let x = w - boxW - margin;
        let y = margin;
        switch (wm.position || 'top-right') {
            case 'top-left': x = margin; y = margin; break;
            case 'top-center': x = (w - boxW) / 2; y = margin; break;
            case 'top-right': x = w - boxW - margin; y = margin; break;
            case 'center-left': x = margin; y = (h - boxH) / 2; break;
            case 'center': x = (w - boxW) / 2; y = (h - boxH) / 2; break;
            case 'center-right': x = w - boxW - margin; y = (h - boxH) / 2; break;
            case 'bottom-left': x = margin; y = h - boxH - margin; break;
            case 'bottom-center': x = (w - boxW) / 2; y = h - boxH - margin; break;
            case 'bottom-right': x = w - boxW - margin; y = h - boxH - margin; break;
            case 'custom': x = 0; y = 0; break;
        }
        return { x: x + numberOr(wm.x, 0), y: y + numberOr(wm.y, 0) };
    }

    function roundRect(ctx, x, y, w, h, r) {
        if (typeof ctx.roundRect === 'function') {
            ctx.beginPath();
            ctx.roundRect(x, y, w, h, r);
            return;
        }
        const rr = Math.min(r, w / 2, h / 2);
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
    }

    function getLiveOverlays(task) {
        const rs = window._reelsState;
        const selected = rs && rs.tasks ? rs.tasks[rs.selectedIdx] : null;
        if (selected === task && rs.overlayProxy && rs.overlayProxy.overlayMgr) {
            return rs.overlayProxy.overlayMgr.overlays || [];
        }
        return task.overlays || [];
    }

    function getInsertTrackOverlays(task, width, height) {
        return window.ReelsRenderPlan?.getInsertOverlays?.(task, {
            width: width || state.canvas?.width || 1080,
            height: height || state.canvas?.height || 1920,
        }) || [];
    }

    function findActiveSegment(task, time, style = null) {
        const segs = task && Array.isArray(task.segments) ? task.segments : [];
        if (segs.length === 0) return null;
        const active = segs.find(seg => time >= numberOr(seg.start, 0) && time <= numberOr(seg.end, 0));
        if (active) return active;
        if (!(style && (style.scrolling_mode || style.fullpage_typewriter || style.anim_in_type === 'rolling_rainbow_karaoke' || style.anim_in_type === 'rolling_quill_karaoke' || style.anim_in_type === 'rolling_word_escalator' || style.anim_in_type === 'free_scatter_orbit'))) return null;

        // 滚动/打字机模式在句间空隙保留最近一个已开始的片段。
        let nearest = segs[0];
        for (const seg of segs) {
            if (numberOr(seg.start, 0) <= time) nearest = seg;
            else break;
        }
        return nearest;
    }

    function getResolvedStyle(task) {
        if (typeof window._resolveSubtitleStyleForTask === 'function') {
            return window._resolveSubtitleStyleForTask(task);
        }
        if (task && task.subtitleStyle) return clone(task.subtitleStyle);
        if (window._reelsState && window._reelsState.globalSubtitleStyle) {
            return clone(window._reelsState.globalSubtitleStyle);
        }
        if (typeof window._readStyleFromUI === 'function') return window._readStyleFromUI();
        return null;
    }

    function computeDuration() {
        const task = getTask();
        if (!task) return 0;
        const offset = getTimelineOffset(task);
        const introDelay = getIntroDelayDuration(task);
        const bodyOffset = offset + introDelay;

        // ⏱ 文字翻转器 (Dynamic Flipper) 时长优先
        let maxFlipperDuration = 0;
        const overlays = getLiveOverlays(task);
        if (Array.isArray(overlays)) {
            for (const ov of overlays) {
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
        if (maxFlipperDuration > 0) {
            return maxFlipperDuration + bodyOffset;
        }

        const custom = getEffectiveCustomDuration(task);
        if (custom > 0) return custom + bodyOffset;
        const cachedAudioDur = (task.audioPath && window._reelsState?._mediaDurations?.[task.audioPath]) || 0;
        const audioDur = mediaDuration(state.audio) || (Number.isFinite(Number(cachedAudioDur)) && Number(cachedAudioDur) > 0 ? Number(cachedAudioDur) : 0);
        const audioScale = getAudioDurationScale(task);
        if (audioDur > 0) return (audioDur * Math.max(0.01, audioScale)) + bodyOffset;
        const hasVoice = Boolean(
            (task && String(task.audioPath || '').trim())
            || usesBgAsVoice(task)
        );
        const noVoiceCfg = !hasVoice ? getEffectiveNoVoiceDurationConfig(task) : { duration: 0, mode: 'fixed' };
        if (noVoiceCfg.duration > 0 && noVoiceCfg.mode !== 'min') {
            return noVoiceCfg.duration + bodyOffset;
        }
        const minNoVoiceBody = (noVoiceCfg.duration > 0 && noVoiceCfg.mode === 'min') ? noVoiceCfg.duration : 0;
        const cvDur = mediaDuration(state.contentVideo);
        if (cvDur > 0) {
            const trimStart = parseFloat(task.contentVideoTrimStart) || 0;
            const trimEnd = parseFloat(task.contentVideoTrimEnd) || 0;
            const usable = trimEnd > trimStart ? trimEnd - trimStart : Math.max(0, cvDur - trimStart);
            return Math.max(usable, subtitleDuration(task), minNoVoiceBody) + bodyOffset;
        }
        const bgDur = mediaDuration(state.bgVideo);
        const isMultiBg = isMultiBackgroundTask(task);
        const multiDur = isMultiBg ? getMultiBackgroundDuration(task) : 0;
        const subDur = subtitleDuration(task);
        const shiftedSubDur = subDur > 0 ? subDur + introDelay : 0;
        const shiftedMinNoVoice = minNoVoiceBody > 0 ? minNoVoiceBody + introDelay : 0;
        return Math.max(isMultiBg ? 0 : bgDur * getBgDurationScale(task), multiDur, shiftedSubDur, shiftedMinNoVoice, numberOr(task.duration, 0), introDelay, state.bgImage ? 5 : 0, state.contentImage ? 5 : 0) + offset;
    }

    function getEffectiveNoVoiceDurationConfig(task) {
        const taskDur = parseFloat(task && task.noVoiceDuration || 0);
        const globalEl = document.getElementById('reels-no-voice-duration');
        const globalDur = parseFloat(globalEl ? globalEl.value : '0');
        const duration = (Number.isFinite(taskDur) && taskDur > 0)
            ? taskDur
            : (Number.isFinite(globalDur) && globalDur > 0 ? globalDur : 0);
        const modeEl = document.getElementById('reels-no-voice-duration-mode');
        const rawMode = (task && task.noVoiceDurationMode) || (modeEl ? modeEl.value : 'fixed') || 'fixed';
        return {
            duration,
            mode: rawMode === 'min' ? 'min' : 'fixed',
        };
    }

    function getEffectiveCustomDuration(task) {
        const taskCustom = parseFloat(task && task.customDuration || 0);
        if (taskCustom > 0) return taskCustom;
        const globalEl = document.getElementById('reels-custom-duration');
        const globalCustom = parseFloat(globalEl ? globalEl.value : '0');
        return Number.isFinite(globalCustom) && globalCustom > 0 ? globalCustom : 0;
    }

    function subtitleDuration(task) {
        return task && task.segments && task.segments.length
            ? numberOr(task.segments[task.segments.length - 1].end, 0)
            : 0;
    }

    function updateTimeUI(current, duration) {
        const timeEl = state.root?.querySelector('[data-role="time"]');
        const seekEl = state.root?.querySelector('[data-role="seek"]');
        if (timeEl) timeEl.textContent = `${formatTime(current)}/${formatTime(duration)}`;
        if (seekEl && !state.dragSeek) {
            seekEl.value = duration > 0 ? String(Math.round((current / duration) * 1000)) : '0';
        }
    }

    function isFullscreen() {
        if (!state.root) return false;
        return Boolean(
            document.fullscreenElement === state.root
            || state.root.classList.contains('is-fullscreen')
        );
    }

    function updateFullscreenButton() {
        const btn = state.root?.querySelector('[data-action="fullscreen"]');
        if (!btn) return;
        const active = isFullscreen();
        btn.classList.toggle('is-active', active);
        btn.textContent = active ? '✕ 退出全屏' : '⛶ 全屏';
        btn.title = active ? '退出全屏预览 (Esc / Ctrl+F)' : '全屏观看预览 (快捷键 Ctrl+F)';
    }

    function toggleFullscreen(forceState = null) {
        if (!state.isOpen || !state.root) return false;
        const next = forceState !== null ? Boolean(forceState) : !isFullscreen();
        if (next) {
            state.isFullscreenFallback = true;
            state.root.classList.add('is-fullscreen');
            const canNativeFs = typeof navigator === 'undefined' || !navigator.userActivation || navigator.userActivation.isActive;
            if (canNativeFs && typeof state.root.requestFullscreen === 'function' && document.fullscreenElement !== state.root) {
                try {
                    const p = state.root.requestFullscreen();
                    if (p && typeof p.catch === 'function') p.catch(() => {});
                } catch (_) {}
            }
        } else {
            state.isFullscreenFallback = false;
            state.root.classList.remove('is-fullscreen');
            if (document.fullscreenElement === state.root && typeof document.exitFullscreen === 'function') {
                try {
                    const p = document.exitFullscreen();
                    if (p && typeof p.catch === 'function') p.catch(() => {});
                } catch (_) {}
            }
        }
        updateFullscreenButton();
        requestAnimationFrame(() => fitStage(false));
        return next;
    }

    function updatePlayButton() {
        const btn = state.root?.querySelector('[data-action="play"]');
        if (btn) btn.textContent = state.isPlaying ? 'Ⅱ' : '▶';
    }

    function updateTitle(task) {
        const title = state.root?.querySelector('[data-role="title"]');
        if (!title) return;
        if (renderTranscodeStatus()) return;
        const name = task ? (task.fileName || task.name || task.audioName || `任务 ${getSelectedIndex() + 1}`) : '独立预览';
        title.classList.remove('is-transcoding', 'is-transcode-done', 'is-transcode-err');
        title.style.removeProperty('--rpv2-prog');
        title.title = `独立预览 - ${name}`;
        title.textContent = `独立预览 - ${name}`;
    }

    function syncLoopFlags() {
        const loop = isLoopEnabled();
        const introDelay = getIntroDelayDuration(getTask());
        state.bgVideo.loop = true;
        state.bgFadeVideo.loop = true;
        state.audio.loop = loop && !(introDelay > 0);
        state.bgmAudio.loop = true;
        if (state.ambientAudio) state.ambientAudio.loop = true;
        state.contentVideo.loop = true;
        state.hookVideo.loop = false;
        state.coverVideo.loop = loop;
    }

    function getTask() {
        const rs = window._reelsState;
        if (!rs || !Array.isArray(rs.tasks) || rs.selectedIdx < 0) return null;
        const task = rs.tasks[rs.selectedIdx] || null;
        // 预览与导出都在入口处执行同一份时间线→渲染字段同步。
        return window.ReelsRenderPlan?.syncLegacyFields(task) || task;
    }

    function getSelectedIndex() {
        const rs = window._reelsState;
        return rs && Number.isInteger(rs.selectedIdx) ? rs.selectedIdx : -1;
    }

    function getTargetWidth() {
        return (window._reelsState && window._reelsState.targetWidth) || DEFAULT_W;
    }

    function getTargetHeight() {
        return (window._reelsState && window._reelsState.targetHeight) || DEFAULT_H;
    }

    function getBackgroundPath(task) {
        if (!task) return '';
        if (typeof window._resolvePreviewBackgroundPath === 'function') {
            const resolved = window._resolvePreviewBackgroundPath(task);
            return resolved && resolved.path ? resolved.path : '';
        }
        if (task.bgMode === 'multi' && Array.isArray(task.bgClipPool) && task.bgClipPool.length > 0) {
            return task.bgClipPool.find(Boolean) || '';
        }
        return task.bgPath || task.videoPath || '';
    }

    function getEffectiveBgClipPool(task) {
        if (!task) return [];
        if (typeof window._getEffectiveBgClipPool === 'function') {
            return window._getEffectiveBgClipPool(task) || [];
        }
        const pool = Array.isArray(task.bgClipPool) ? task.bgClipPool.filter(Boolean) : [];
        const active = Array.isArray(task.bgClipActivePool)
            ? task.bgClipActivePool.filter(path => path && pool.includes(path))
            : [];
        return active.length > 0 ? active : pool;
    }

    function isMultiBackgroundTask(task) {
        return !!(task && task.bgMode === 'multi' && getEffectiveBgClipPool(task).length > 0);
    }

    function getWorkMode() {
        const el = document.getElementById('reels-work-mode');
        return (el && el.value) || 'srt';
    }

    function isSingleAutoEditTask(task) {
        return Boolean(task && task.bgMode !== 'multi' && (task._autoEditSource || task.alignSource === 'auto_edit' || task.autoEditProject));
    }

    function usesBgAsVoice(task) {
        if (typeof window._isTaskUsingBgAsVoice === 'function') {
            return window._isTaskUsingBgAsVoice(task);
        }
        if (!task || task.audioPath || isMultiBackgroundTask(task)) return false;
        if (getWorkMode() !== 'voiced_bg' && !isSingleAutoEditTask(task)) return false;
        const bgPath = getBackgroundPath(task);
        return Boolean(bgPath && !isImagePath(bgPath));
    }

    function resolvedVoicedBgVolume(task) {
        if (typeof window._resolveTaskVoiceVolumePercent === 'function') {
            return window._resolveTaskVoiceVolumePercent(task);
        }
        const voiceEff = effectiveVoiceVolume(task);
        if (!usesBgAsVoice(task)) return effectiveBgVolume(task);
        if (isSingleAutoEditTask(task)) return voiceEff;
        const bgEff = effectiveBgVolume(task);
        if (bgEff > 0) return bgEff;
        if (task && task.bgVideoVolume != null && parseFloat(task.bgVideoVolume) === 0) return 0;
        return voiceEff;
    }

    function getPreviewMultiClipPool(task) {
        const pool = getEffectiveBgClipPool(task);
        const isRandom = task && (task.bgClipOrder === 'random' || task.bgClipOrder === 'random_align');
        if (!isRandom || pool.length <= 1) return pool;
        const seedText = `${task.id || task.fileName || ''}|${pool.join('|')}`;
        const rng = mulberry32(presetSeed(seedText));
        const shuffled = pool.slice();
        for (let i = shuffled.length - 1; i > 0; i--) {
            const j = Math.floor(rng() * (i + 1));
            [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
        }
        return shuffled;
    }

    function getMultiClipBaseDuration(task, path) {
        let trimStart = 0;
        let trimEnd = null;
        const settings = task && task.bgClipSettings && task.bgClipSettings[path];
        if (settings) {
            if (settings.trimStart != null) trimStart = numberOr(settings.trimStart, 0);
            if (settings.trimEnd != null) trimEnd = numberOr(settings.trimEnd, 0);
        }
        let dur = 5;
        if (!isImagePath(path)) {
            if (trimEnd != null && trimEnd > trimStart) {
                dur = trimEnd - trimStart;
            } else if (window._reelsState && window._reelsState._multiBgDurations && window._reelsState._multiBgDurations[path] > 0) {
                dur = window._reelsState._multiBgDurations[path] - trimStart;
            }
        }
        const factor = Math.max(0.01, numberOr(task && task.bgDurScale, 100) / 100);
        return Math.max(0.5, dur) * factor;
    }

    function buildMultiBackgroundCacheSignature(task, rawPool) {
        if (!task || !rawPool.length) return '';
        const rawSegments = Array.isArray(task.segments) ? task.segments : [];
        const segFirst = rawSegments.length ? `${rawSegments[0].start}:${rawSegments[0].end}:${rawSegments[0].edited_text || rawSegments[0].text || ''}` : '';
        const segLast = rawSegments.length ? `${rawSegments[rawSegments.length - 1].start}:${rawSegments[rawSegments.length - 1].end}:${rawSegments[rawSegments.length - 1].edited_text || rawSegments[rawSegments.length - 1].text || ''}` : '';
        const durMap = window._reelsState?._multiBgDurations || {};
        const settingsMap = task.bgClipSettings || {};
        const clipSig = rawPool.map((p) => {
            const st = settingsMap[p];
            return `${p}@${durMap[p] || 0}:${st?.trimStart ?? ''}-${st?.trimEnd ?? ''}`;
        }).join(';');
        const script = task.ttsText || task.aiScript || task.txtContent || '';
        return [
            task.id || task.fileName || '',
            task.bgClipOrder || '',
            task.bgDurScale ?? 100,
            task.audioDurScale ?? 100,
            task.bgTransition || 'crossfade',
            task.bgTransDur ?? 0.5,
            task.bgMinClipDur ?? 5,
            task.bgMaxClipDur ?? 7,
            mediaDuration(state.audio).toFixed(3),
            rawSegments.length,
            segFirst,
            segLast,
            script.length,
            clipSig,
        ].join('|');
    }

    function calculateMultiBackgroundSegments(task) {
        const rawPool = getEffectiveBgClipPool(task);
        if (!rawPool.length) return [];
        const cacheSig = buildMultiBackgroundCacheSignature(task, rawPool);
        if (cacheSig && cacheSig === state._multiSegCacheSig && Array.isArray(state._multiSegCacheVal)) {
            return state._multiSegCacheVal;
        }
        const pool = getPreviewMultiClipPool(task);
        if (!pool.length) return [];
        const factor = Math.max(0.01, numberOr(task && task.bgDurScale, 100) / 100);
        const clips = pool.map(path => {
            const settings = task && task.bgClipSettings && task.bgClipSettings[path];
            const trimStart = settings && settings.trimStart != null ? numberOr(settings.trimStart, 0) : 0;
            return {
                path,
                isImage: isImagePath(path),
                trimStart,
                speedFactor: factor,
                baseDuration: getMultiClipBaseDuration(task, path),
            };
        });

        const isAlign = task && (task.bgClipOrder === 'random_align' || task.bgClipOrder === 'sequence_align');
        const audioScale = getAudioDurationScale(task);
        const rawSegments = Array.isArray(task && task.segments) ? task.segments : [];
        const audioDurRaw = mediaDuration(state.audio);
        const hasAudioDuration = audioDurRaw > 0;
        const segments = hasAudioDuration && Math.abs(audioScale - 1) > 0.001
            ? rawSegments.map(seg => ({
                ...seg,
                start: numberOr(seg.start, 0) * audioScale,
                end: numberOr(seg.end, 0) * audioScale,
                words: Array.isArray(seg.words) ? seg.words.map(w => ({
                    ...w,
                    start: numberOr(w.start, 0) * audioScale,
                    end: numberOr(w.end, 0) * audioScale,
                })) : seg.words,
            }))
            : rawSegments;
        const subDur = segments.length ? numberOr(segments[segments.length - 1].end, 0) : 0;
        const transitionTypeForDuration = task && task.bgTransition || 'crossfade';
        const transitionOverlap = transitionTypeForDuration !== 'none' ? Math.max(0, numberOr(task && task.bgTransDur, 0.5)) : 0;
        const poolRawDur = clips.reduce((sum, c) => sum + c.baseDuration, 0);
        const poolDur = Math.max(0.5, poolRawDur - transitionOverlap * Math.max(0, clips.length - 1));
        const totalDur = hasAudioDuration
            ? Math.max(audioDurRaw * audioScale, 0.5)
            : Math.max(subDur || 0, poolDur, 5);
        const result = [];

        if (isAlign && segments.length > 0) {
            const cutPoints = [0];
            const preSwitchOffset = 0.2;
            const bgMinClipDur = task.bgMinClipDur !== undefined ? numberOr(task.bgMinClipDur, 5) : 5;
            const bgMaxClipDur = task.bgMaxClipDur !== undefined ? numberOr(task.bgMaxClipDur, 7) : 7;
            const originalScript = task.ttsText || task.aiScript || task.txtContent || '';

            const getSentenceBoundaries = (segs, originalText) => {
                const strongBoundaries = new Set();
                const weakBoundaries = new Set();
                if (!segs || segs.length === 0) return { strongBoundaries, weakBoundaries };

                const lastIdx = segs.length - 1;
                strongBoundaries.add(lastIdx);

                const sentencePunct = new Set([
                    '。', '！', '？', '，', '、', '；', '：',
                    '.', '!', '?', ',', ';', ':', '\n', '\r',
                    '…', '—', '“', '”', '‘', '’', '（', '）',
                    '(', ')', '[', ']', '【', '】'
                ]);
                const strongPunct = new Set(['。', '！', '？', '.', '!', '?', '\n', '\r', '…', '—']);

                segs.forEach((seg, i) => {
                    const txt = String(seg.edited_text || seg.text || '').trim();
                    if (txt && sentencePunct.has(txt[txt.length - 1])) {
                        const char = txt[txt.length - 1];
                        if (strongPunct.has(char)) strongBoundaries.add(i);
                        else weakBoundaries.add(i);
                    }
                });

                if (!originalText) return { strongBoundaries, weakBoundaries };

                const rawChars = Array.from(originalText);
                const cleanOriginalText = [];
                const cleanToRawMap = [];
                for (let i = 0; i < rawChars.length; i++) {
                    const char = rawChars[i];
                    if (!/\s/.test(char) && !sentencePunct.has(char)) {
                        cleanToRawMap.push(i);
                        cleanOriginalText.push(char);
                    }
                }
                const cleanOrigStr = cleanOriginalText.join('');

                let accumulatedCleanText = '';
                for (let idx = 0; idx < segs.length; idx++) {
                    const segVal = segs[idx].edited_text || segs[idx].text || '';
                    const cleanSegText = String(segVal)
                        .replace(/\s+/g, '')
                        .split('')
                        .filter(c => !sentencePunct.has(c))
                        .join('');

                    accumulatedCleanText += cleanSegText;
                    if (accumulatedCleanText.length === 0) continue;

                    const matchIdx = cleanOrigStr.toLowerCase().indexOf(accumulatedCleanText.toLowerCase());
                    if (matchIdx === -1) continue;

                    const endCleanIdx = matchIdx + accumulatedCleanText.length - 1;
                    const endRawIdx = cleanToRawMap[endCleanIdx];
                    if (endRawIdx === undefined) continue;

                    let isBoundary = false;
                    let matchedChar = '';
                    let k = endRawIdx + 1;
                    for (; k < rawChars.length; k++) {
                        const nextChar = rawChars[k];
                        if (sentencePunct.has(nextChar)) {
                            isBoundary = true;
                            matchedChar = nextChar;
                            break;
                        }
                        if (!/\s/.test(nextChar)) break;
                    }
                    if (k === rawChars.length) isBoundary = true;
                    if (isBoundary) {
                        if (k === rawChars.length || strongPunct.has(matchedChar)) strongBoundaries.add(idx);
                        else weakBoundaries.add(idx);
                    }
                }
                return { strongBoundaries, weakBoundaries };
            };

            const { strongBoundaries, weakBoundaries } = getSentenceBoundaries(segments, originalScript);
            const strongCandidates = [];
            const weakCandidates = [];
            const allCandidates = [];

            segments.forEach((seg, idx) => {
                const endVal = numberOr(seg.end, 0);
                if (endVal > 0) {
                    const shiftedPt = Math.max(0.1, endVal - preSwitchOffset);
                    if (shiftedPt < totalDur) {
                        allCandidates.push(shiftedPt);
                        if (strongBoundaries.has(idx)) strongCandidates.push(shiftedPt);
                        else if (weakBoundaries.has(idx)) weakCandidates.push(shiftedPt);
                    }
                }
            });

            const sortedStrongCands = Array.from(new Set(strongCandidates)).sort((a, b) => a - b);
            const sortedWeakCands = Array.from(new Set(weakCandidates)).sort((a, b) => a - b);
            const sortedAllCands = Array.from(new Set(allCandidates)).sort((a, b) => a - b);

            const preferredSplit = Math.max(1.0, bgMinClipDur > 0 ? Math.min(bgMaxClipDur, bgMinClipDur + 1) : 5);
            const minOk = Math.max(1.0, bgMinClipDur - 1.0);
            const maxOk = bgMaxClipDur + 1.0;
            let lastCut = 0;
            let candIdx = 0;

            while (candIdx < sortedAllCands.length) {
                const remainingAll = sortedAllCands.filter(pt => pt > lastCut + 0.01);
                if (remainingAll.length === 0) break;

                const remainingStrong = sortedStrongCands.filter(pt => pt > lastCut + 0.01);
                const remainingWeak = sortedWeakCands.filter(pt => pt > lastCut + 0.01);

                let bestPt = null;
                for (const pt of remainingStrong) {
                    const dist = pt - lastCut;
                    if (dist >= minOk && dist <= maxOk) {
                        if (bestPt === null || Math.abs(dist - preferredSplit) < Math.abs(bestPt - lastCut - preferredSplit)) {
                            bestPt = pt;
                        }
                    }
                }

                if (bestPt === null) {
                    for (const pt of remainingWeak) {
                        const dist = pt - lastCut;
                        if (dist >= minOk && dist <= maxOk) {
                            if (bestPt === null || Math.abs(dist - preferredSplit) < Math.abs(bestPt - lastCut - preferredSplit)) {
                                bestPt = pt;
                            }
                        }
                    }
                }

                if (bestPt !== null) {
                    cutPoints.push(bestPt);
                    lastCut = bestPt;
                    const idx = sortedAllCands.indexOf(bestPt);
                    candIdx = idx !== -1 ? idx + 1 : candIdx + 1;
                    continue;
                }

                const hasExceedingStrong = remainingStrong.some(pt => pt - lastCut > maxOk);
                const hasExceedingWeak = remainingWeak.some(pt => pt - lastCut > maxOk);
                if (!hasExceedingStrong && !hasExceedingWeak) break;

                const smallerStrong = remainingStrong.filter(pt => pt - lastCut < minOk);
                const smallerWeak = remainingWeak.filter(pt => pt - lastCut < minOk);
                let forcedPt = null;
                if (smallerStrong.length > 0) {
                    forcedPt = smallerStrong[smallerStrong.length - 1];
                } else if (smallerWeak.length > 0) {
                    forcedPt = smallerWeak[smallerWeak.length - 1];
                } else {
                    for (const pt of remainingAll) {
                        const dist = pt - lastCut;
                        if (dist >= minOk && dist <= maxOk) {
                            if (forcedPt === null || Math.abs(dist - preferredSplit) < Math.abs(forcedPt - lastCut - preferredSplit)) {
                                forcedPt = pt;
                            }
                        }
                    }
                    if (forcedPt === null) forcedPt = lastCut + preferredSplit;
                }

                cutPoints.push(forcedPt);
                lastCut = forcedPt;
                const idx = sortedAllCands.indexOf(forcedPt);
                candIdx = idx !== -1 ? idx + 1 : candIdx + 1;
            }

            if (bgMaxClipDur > 0) {
                while ((totalDur - lastCut) > bgMaxClipDur) {
                    const nextForcedCut = lastCut + preferredSplit;
                    cutPoints.push(nextForcedCut);
                    lastCut = nextForcedCut;
                }
            }
            if (cutPoints.length > 1 && totalDur - cutPoints[cutPoints.length - 1] < 1.5) {
                cutPoints[cutPoints.length - 1] = totalDur;
            } else if (cutPoints[cutPoints.length - 1] < totalDur - 0.01) {
                cutPoints.push(totalDur);
            } else {
                cutPoints[cutPoints.length - 1] = totalDur;
            }

            for (let i = 0; i < cutPoints.length - 1; i++) {
                const clip = clips[i % clips.length];
                result.push({
                    ...clip,
                    start: cutPoints[i],
                    end: cutPoints[i + 1],
                    duration: cutPoints[i + 1] - cutPoints[i],
                });
            }
            if (cacheSig) {
                state._multiSegCacheSig = cacheSig;
                state._multiSegCacheVal = result;
            }
            return result;
        }

        let cursor = 0;
        for (let i = 0; i < clips.length * 20 && cursor < totalDur; i++) {
            const clip = clips[i % clips.length];
            const start = cursor;
            const end = Math.min(totalDur, start + clip.baseDuration);
            result.push({ ...clip, start, end, duration: end - start });
            if (end >= totalDur - 0.001) break;
            cursor = Math.max(start + 0.01, end - transitionOverlap);
        }
        if (cacheSig) {
            state._multiSegCacheSig = cacheSig;
            state._multiSegCacheVal = result;
        }
        return result;
    }

    function getMultiBackgroundDuration(task) {
        const segs = calculateMultiBackgroundSegments(task);
        return segs.length ? segs[segs.length - 1].end : 0;
    }

    function resolveMultiBackgroundAtTime(task, timeSec) {
        const segments = calculateMultiBackgroundSegments(task);
        if (!segments.length) return null;
        const total = segments[segments.length - 1].end;
        const atEnd = isAtTimelineEnd(getTimelineOffset(task) + (timeSec || 0));
        const loopTime = total > 0
            ? loopMediaTime(timeSec || 0, total, atEnd)
            : Math.min(timeSec || 0, Math.max(0, total - 0.001));
        const current = segments.find(seg => loopTime >= seg.start && loopTime < seg.end) || segments[segments.length - 1];
        const index = segments.indexOf(current);
        const transitionType = task.bgTransition || 'crossfade';
        const transitionDur = transitionType !== 'none' ? numberOr(task.bgTransDur, 0.5) : 0;
        const localTime = (seg) => seg.trimStart + Math.max(0, loopTime - seg.start) / Math.max(0.01, seg.speedFactor);
        let transition = null;
        if (transitionDur > 0 && index > 0 && loopTime < current.start + transitionDur) {
            const prev = segments[index - 1];
            transition = {
                ...prev,
                localTime: localTime(prev),
                progress: (loopTime - current.start) / transitionDur,
                type: transitionType,
            };
        }
        return {
            current: { ...current, localTime: localTime(current) },
            transition,
            totalDuration: total,
        };
    }

    function getHookPath(task) {
        if (!task) return '';
        if (typeof window._resolveTaskHookPath === 'function') {
            const globalIntroPath = (document.getElementById('reels-intro-path') || {}).value || '';
            return window._resolveTaskHookPath(task, globalIntroPath) || '';
        }
        if (task.hookFile) return task.hookFile;
        if (task.hook && task.hook.path) return task.hook.path;
        return (document.getElementById('reels-intro-path') || {}).value || '';
    }

    function getCoverDuration(task) {
        return task && task.cover && task.cover.enabled ? Math.max(0, numberOr(task.cover.duration, 0.01)) : 0;
    }

    function getHookDuration(task) {
        const hookPath = getHookPath(task);
        if (!task || !hookPath) return 0;
        const trimStart = Math.max(0, numberOr(task.hookTrimStart, 0));
        const trimEndRaw = numberOr(task.hookTrimEnd, 0);
        const speed = Math.max(0.01, numberOr(task.hookSpeed, 1));
        if (isImagePath(hookPath)) {
            const imgDur = trimEndRaw > trimStart ? (trimEndRaw - trimStart) : 2.5;
            return Math.max(0.5, imgDur) / speed;
        }
        const rawDur = mediaDuration(state.hookVideo);
        if (!(rawDur > 0)) {
            // Hook 元数据尚未加载时，沿用任务/旧预览已经解析出的时长，
            // 避免时间线刻度在媒体 loadedmetadata 前后发生跳变。
            const knownDuration = numberOr(task.hookDuration,
                numberOr(window._reelsState && window._reelsState.hookDuration, 0));
            return Math.max(0, knownDuration);
        }
        const trimEnd = trimEndRaw > trimStart ? trimEndRaw : rawDur;
        return Math.max(0, trimEnd - trimStart) / speed;
    }

    function getIntroDelayDuration(task) {
        if (!task || !window.ReelsOverlay?.getIntroDelaySec) return 0;
        const showIntro = state.root?.querySelector('[data-role="intro"]')?.checked !== false;
        return window.ReelsOverlay.getIntroDelaySec(getLiveOverlays(task), { showIntro });
    }

    function isHookOverlayMode(task) {
        return !!(task && getHookPath(task) && window.ReelsHookChromakey?.isHookOverlayActive?.(task));
    }

    function getTimelineOffset(task) {
        return getCoverDuration(task) + (isHookOverlayMode(task) ? 0 : getHookDuration(task));
    }

    function getPhaseInfo(time, task) {
        const coverDuration = getCoverDuration(task);
        const hookDuration = getHookDuration(task);
        const hookOverlayMode = isHookOverlayMode(task);
        const introDelay = getIntroDelayDuration(task);
        const inCover = coverDuration > 0 && time < coverDuration;
        const inHook = !inCover && !hookOverlayMode && hookDuration > 0 && time < coverDuration + hookDuration;
        const inHookOverlay = !inCover && hookOverlayMode && hookDuration > 0 && time >= coverDuration && time < coverDuration + hookDuration;
        const mainTime = Math.max(0, time - coverDuration - (hookOverlayMode ? 0 : hookDuration));
        const inIntroLead = !inCover && !inHook && introDelay > 0 && mainTime < introDelay;
        const bodyTime = introDelay > 0 ? Math.max(0, mainTime - introDelay) : mainTime;
        return {
            time,
            coverDuration,
            hookDuration,
            hookOverlayMode,
            introDelay,
            inCover,
            inHook,
            inHookOverlay,
            inIntroLead,
            mainTime,
            bodyTime,
        };
    }

    function getBgmPath(task) {
        if (!task) return '';
        if (typeof window._getEffectiveBgmPath === 'function') {
            return window._getEffectiveBgmPath(task, getSelectedIndex()) || '';
        }
        if (task.bgmMode === 'multi' && Array.isArray(task.bgmClipPool) && task.bgmClipPool.length > 0) {
            const active = Array.isArray(task.bgmClipActivePool) && task.bgmClipActivePool.length > 0
                ? task.bgmClipActivePool.filter(path => path && task.bgmClipPool.includes(path))
                : task.bgmClipPool.filter(Boolean);
            return active[0] || '';
        }
        return task.bgmPath || '';
    }

    function applyAudioVolumes(task, phase = null) {
        const routed = setupAudioGraph(task);
        const introMuteVoice = Boolean(phase && (phase.inCover || phase.inHook || phase.inIntroLead));
        const voicePct = introMuteVoice ? 0 : effectiveVoiceVolume(task);
        const bgAsVoice = usesBgAsVoice(task);
        const bgPct = bgAsVoice
            ? (introMuteVoice ? 0 : resolvedVoicedBgVolume(task))
            : effectiveBgVolume(task);
        const bgFadePct = bgAsVoice ? 0 : bgPct;
        const bgmPct = effectiveBgmVolume(task);
        const contentPct = numberOr(task && task.contentVideoVolume, 100);
        applyVolume(state.audio, voicePct, routed);
        applyVolume(state.bgVideo, bgPct, routed);
        applyVolume(state.bgFadeVideo, bgFadePct, routed);
        applyVolume(state.bgmAudio, bgmPct, routed);
        applyVolume(state.ambientAudio, effectiveAmbientVolume(task), routed);
        applyVolume(state.contentVideo, contentPct, routed);
        if (state.introAudio) {
            loadIntroAudio(task, false);
            const activePhase = phase || getPhaseInfo(getCurrentTime(), task);
            const introSt = getIntroAudioStateForPhase(task, activePhase);
            applyVolume(state.introAudio, (introSt.gain || 0) * 100, routed);
        }
    }

    function applyPlaybackRates(task) {
        const audioScale = getAudioDurationScale(task);
        const bgScale = getBgDurationScale(task);
        setPlaybackRate(state.audio, 1 / audioScale);
        setPlaybackRate(state.bgVideo, 1 / bgScale);
        setPlaybackRate(state.bgFadeVideo, 1 / bgScale);
        setPlaybackRate(state.contentVideo, 1);
        if (state.hookVideo) setPlaybackRate(state.hookVideo, Math.max(0.01, numberOr(task && task.hookSpeed, 1)));
    }

    function setPlaybackRate(media, rate) {
        if (!media) return;
        const next = clamp(Number.isFinite(rate) ? rate : 1, 0.05, 16);
        if (Math.abs((media.playbackRate || 1) - next) > 0.001) {
            media.playbackRate = next;
        }
        try { media.preservesPitch = true; } catch (_) {}
    }

    function getAudioDurationScale(task) {
        return Math.max(0.01, numberOr(task && task.audioDurScale, 100) / 100);
    }

    function getBgDurationScale(task) {
        return Math.max(0.01, numberOr(task && task.bgDurScale, 100) / 100);
    }

    function applyVolume(media, pct, routed) {
        if (!media) return;
        const gain = Math.max(0, numberOr(pct, 100) / 100);
        const gainNode = routed && state.mediaSources.has(media) && state.gainNodes.get(media);
        if (gainNode && state.audioCtx) {
            gainNode.gain.setValueAtTime(gain, state.audioCtx.currentTime);
            media.volume = gain > 0 ? 1 : 0;
        } else {
            media.volume = clamp(gain, 0, 1);
        }
        media.muted = gain <= 0.001;
    }

    function setupAudioGraph(task) {
        const cfg = readAudioFxConfig();
        const needsFx = cfg.enabled || cfg.stereoWidth > 1.05;
        if (!needsFx && !state.audioCtx) return false;

        const els = [state.audio, state.bgVideo, state.bgFadeVideo, state.contentVideo, state.bgmAudio, state.ambientAudio, state.introAudio].filter(Boolean);
        if (!els.length) return false;

        if (!state.audioCtx) {
            try {
                state.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
            } catch (err) {
                console.warn('[PreviewV2] Web Audio unavailable', err);
                return false;
            }
        }
        if (state.isPlaying && state.audioCtx.state === 'suspended') {
            state.audioCtx.resume().catch(() => {});
        }

        for (const el of els) {
            if (!state.mediaSources.has(el)) {
                try {
                    state.mediaSources.set(el, state.audioCtx.createMediaElementSource(el));
                } catch (err) {
                    console.warn('[PreviewV2] failed to route media element', err);
                }
            }
            if (!state.gainNodes.has(el)) {
                const gainNode = state.audioCtx.createGain();
                gainNode.gain.setValueAtTime(1, state.audioCtx.currentTime);
                state.gainNodes.set(el, gainNode);
            }
        }

        const sig = [
            cfg.enabled ? '1' : '0',
            cfg.preset,
            cfg.mix,
            cfg.stereoWidth,
            cfg.target,
            state.audio.src ? 'voice' : '',
            state.bgVideo.src ? 'bg' : '',
            state.bgFadeVideo.src ? 'bg2' : '',
            state.contentVideo.src ? 'content' : '',
            state.bgmAudio.src ? 'bgm' : '',
            state.ambientAudio?.src ? 'ambient' : '',
            state.introAudio?.src ? 'intro' : '',
        ].join('|');
        if (sig === state.audioFxSig) return true;
        state.audioFxSig = sig;

        disconnectAudioNodesOnly();
        for (const [el, source] of state.mediaSources.entries()) {
            const gainNode = state.gainNodes.get(el);
            if (!gainNode) continue;
            try { source.connect(gainNode); } catch (_) {}
        }

        const targetEl = needsFx ? pickAudioFxTarget(cfg.target, task) : null;
        const targetGain = targetEl ? state.gainNodes.get(targetEl) : null;
        for (const [el, gainNode] of state.gainNodes.entries()) {
            if (!gainNode || el === targetEl) continue;
            try { gainNode.connect(state.audioCtx.destination); } catch (_) {}
        }

        if (!needsFx || !targetGain) {
            if (targetGain) {
                try { targetGain.connect(state.audioCtx.destination); } catch (_) {}
            }
            return true;
        }

        const master = state.audioCtx.createGain();
        master.gain.value = 1;
        const dry = state.audioCtx.createGain();
        dry.gain.value = cfg.enabled ? (1 - cfg.mix * 0.5) : 1;
        targetGain.connect(dry);
        dry.connect(master);
        state.audioFxNodes.push(master, dry);

        if (cfg.enabled) {
            const convolver = state.audioCtx.createConvolver();
            convolver.buffer = generateImpulseResponse(state.audioCtx, cfg.preset);
            const wet = state.audioCtx.createGain();
            wet.gain.value = cfg.mix;
            targetGain.connect(convolver);
            convolver.connect(wet);
            wet.connect(master);
            state.audioFxNodes.push(convolver, wet);
        }

        if (cfg.stereoWidth > 1.05) {
            const splitter = state.audioCtx.createChannelSplitter(2);
            const merger = state.audioCtx.createChannelMerger(2);
            const delayL = state.audioCtx.createDelay(0.05);
            const delayR = state.audioCtx.createDelay(0.05);
            const widthFactor = Math.max(0, cfg.stereoWidth - 1) * 0.015;
            delayL.delayTime.value = widthFactor * 0.3;
            delayR.delayTime.value = widthFactor * 0.7;
            master.connect(splitter);
            splitter.connect(delayL, 0);
            splitter.connect(delayR, 1);
            delayL.connect(merger, 0, 0);
            delayR.connect(merger, 0, 1);
            merger.connect(state.audioCtx.destination);
            state.audioFxNodes.push(splitter, merger, delayL, delayR);
        } else {
            master.connect(state.audioCtx.destination);
        }
        return true;
    }

    function disconnectAudioGraph() {
        disconnectAudioNodesOnly();
        state.audioFxSig = '';
    }

    function disconnectAudioNodesOnly() {
        for (const source of state.mediaSources.values()) {
            try { source.disconnect(); } catch (_) {}
        }
        for (const gainNode of state.gainNodes.values()) {
            try { gainNode.disconnect(); } catch (_) {}
        }
        for (const node of state.audioFxNodes) {
            try { node.disconnect(); } catch (_) {}
        }
        state.audioFxNodes = [];
    }

    function pickAudioFxTarget(target, task) {
        if ((target === 'voice' || target === 'all') && state.audio.src && task && task.audioPath) return state.audio;
        if ((target === 'voice' || target === 'all') && usesBgAsVoice(task) && state.bgVideo.src) return state.bgVideo;
        if ((target === 'bg' || target === 'all') && state.bgVideo.src) return state.bgVideo;
        if ((target === 'content' || target === 'all') && state.contentVideo.src) return state.contentVideo;
        if ((target === 'bgm' || target === 'all') && state.bgmAudio.src && task && getBgmPath(task)) return state.bgmAudio;
        if (state.audio.src && task && task.audioPath) return state.audio;
        if (state.bgVideo.src) return state.bgVideo;
        if (state.bgmAudio.src && task && getBgmPath(task)) return state.bgmAudio;
        if (state.contentVideo.src) return state.contentVideo;
        return null;
    }

    function readAudioFxConfig() {
        return {
            enabled: document.getElementById('reels-reverb-enabled')?.checked || false,
            preset: document.getElementById('reels-reverb-preset')?.value || 'hall',
            mix: clamp(readNumberInput('reels-reverb-mix', 30) / 100, 0, 1),
            stereoWidth: Math.max(0, readNumberInput('reels-stereo-width', 100) / 100),
            target: document.getElementById('reels-audio-fx-target')?.value || 'all',
        };
    }

    function generateImpulseResponse(ctx, preset) {
        const config = REVERB_PRESETS[preset] || REVERB_PRESETS.hall;
        const sampleRate = ctx.sampleRate;
        const length = Math.ceil(sampleRate * config.duration);
        const buffer = ctx.createBuffer(2, length, sampleRate);
        for (let ch = 0; ch < 2; ch++) {
            const rng = mulberry32(presetSeed(preset || 'hall') + ch * 0xDEAD);
            const data = buffer.getChannelData(ch);
            for (let i = 0; i < length; i++) {
                const t = i / sampleRate;
                const envelope = Math.exp(-t / (config.decay * 0.3));
                data[i] = (rng() * 2 - 1) * envelope;
            }
        }
        return buffer;
    }

    function presetSeed(preset) {
        let h = 0x811c9dc5;
        for (let i = 0; i < preset.length; i++) {
            h ^= preset.charCodeAt(i);
            h = Math.imul(h, 0x01000193);
        }
        return h >>> 0;
    }

    function mulberry32(seed) {
        return function () {
            seed |= 0;
            seed = seed + 0x6D2B79F5 | 0;
            let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
            t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
            return ((t ^ t >>> 14) >>> 0) / 4294967296;
        };
    }

    function effectiveVoiceVolume(task) {
        if (typeof window._getEffectiveVoiceVolumePercent === 'function') {
            return window._getEffectiveVoiceVolumePercent(task);
        }
        const global = readNumberInput('reels-voice-volume', 100);
        const raw = task && task.voiceVolume != null ? parseFloat(task.voiceVolume) : NaN;
        return Number.isFinite(raw) ? Math.max(0, global) * Math.max(0, raw) / 100 : Math.max(0, global);
    }

    function effectiveBgVolume(task) {
        if (typeof window._getEffectiveBgVolumePercent === 'function') {
            return window._getEffectiveBgVolumePercent(task);
        }
        const global = readNumberInput('reels-bg-volume', 100);
        const raw = task && task.bgVideoVolume != null ? parseFloat(task.bgVideoVolume) : NaN;
        if (Number.isFinite(raw)) return Math.max(0, global) * Math.max(0, raw) / 100;
        const ui = readCustomTaskVolume('reels-bg-volume-range', 'reels-bg-volume-num');
        return ui == null ? Math.max(0, global) : Math.max(0, global) * Math.max(0, ui) / 100;
    }

    function effectiveBgmVolume(task) {
        if (typeof window._getEffectiveBgmVolumePercent === 'function') {
            return window._getEffectiveBgmVolumePercent(task);
        }
        const global = readNumberInput('reels-bgm-volume', 30);
        const raw = task && task.bgmVolume != null ? parseFloat(task.bgmVolume) : NaN;
        if (Number.isFinite(raw)) return Math.max(0, global) * Math.max(0, raw) / 100;
        const ui = readCustomTaskVolume('reels-bgm-task-volume-range', 'reels-bgm-task-volume-num');
        return ui == null ? Math.max(0, global) : Math.max(0, global) * Math.max(0, ui) / 100;
    }

    function readCustomTaskVolume(rangeId, numId) {
        const range = document.getElementById(rangeId);
        const num = document.getElementById(numId);
        const isCustom = range?.dataset?.isCustom === 'true' || num?.dataset?.isCustom === 'true';
        if (!isCustom) return null;
        const value = parseFloat((num && num.value !== '') ? num.value : (range || {}).value);
        return Number.isFinite(value) ? value : null;
    }

    function readNumberInput(id, fallback) {
        const el = document.getElementById(id);
        const value = parseFloat(el ? el.value : '');
        return Number.isFinite(value) ? value : fallback;
    }

    function toPlayablePath(path) {
        if (!path) return '';
        if (typeof window._toPlayablePath === 'function') return window._toPlayablePath(path, null);
        if (window.electronAPI && typeof window.electronAPI.toFileUrl === 'function') {
            const url = window.electronAPI.toFileUrl(path);
            if (url) return url;
        }
        if (/^(file:|blob:|data:|https?:)/i.test(path)) return path;
        return path;
    }

    function normalizeCompatKey(rawPath) {
        if (!rawPath) return '';
        let s = String(rawPath).trim();
        if (typeof window._normalizeLocalMediaPath === 'function' && /^(?:local-media|file):\/\//i.test(s)) {
            s = window._normalizeLocalMediaPath(s);
        } else if (/^(?:local-media|file):\/\//i.test(s)) {
            s = s.replace(/^(?:local-media|file):\/\/+/i, '').split('?')[0].split('#')[0];
            try { s = decodeURIComponent(s); } catch (_) {}
            if (s.startsWith('/') && /^[a-zA-Z]:/.test(s.slice(1))) s = s.slice(1);
        }
        return s.replace(/\\/g, '/').toLowerCase();
    }

    function toCompatOrPlayablePath(rawPath) {
        const key = normalizeCompatKey(rawPath);
        if (key && state.compatUrlMap.has(key)) {
            return state.compatUrlMap.get(key);
        }
        if (state.fluidProxyEnabled && key && state.fluidUrlMap.has(key)) {
            return state.fluidUrlMap.get(key);
        }
        return toPlayablePath(rawPath);
    }

    function updateFluidProxyButton() {
        const btn = state.root?.querySelector('[data-action="fluid-proxy"]');
        if (!btn) return;
        const active = Boolean(state.fluidProxyEnabled);
        btn.classList.toggle('is-active', active);
        btn.textContent = active ? '⚡ 流畅硬解' : '🎯 原画直解';
        btn.title = active
            ? '当前已开启 GPU 硬件加速流畅代理：重型 4K/MOV 素材自动走显卡短关键帧代理，秒拖不卡；导出仍 100% 使用原画母片（点击切到原画直解）'
            : '当前为原画母片直解预览（点击开启 GPU 硬件加速流畅代理，彻底解决 4K/MOV 卡顿）';
    }

    function toggleFluidProxyMode(forceValue = null) {
        const next = forceValue !== null ? Boolean(forceValue) : !state.fluidProxyEnabled;
        state.fluidProxyEnabled = next;
        try { localStorage.setItem('videokit_rpv2_fluid_proxy', next ? '1' : '0'); } catch (_) {}
        updateFluidProxyButton();
        if (!state.isOpen) return next;
        const resumeAt = getCurrentTime();
        const wasPlaying = state.isPlaying;
        loadCurrentTask(true);
        state.pausedAt = resumeAt;
        if (wasPlaying) {
            state.startedAt = performance.now() / 1000 - resumeAt;
            playMedia();
        }
        syncMediaToTime(resumeAt, true);
        render();
        return next;
    }

    async function requestFluidProxyUrl(rawPath) {
        if (!state.fluidProxyEnabled || !rawPath || isImagePath(rawPath)) return '';
        if (typeof window.electronAPI?.prepareFluidVideoPreview !== 'function') return '';
        const key = normalizeCompatKey(rawPath);
        if (!key || state.compatFailed.has(key) || state.fluidBypassed.has(key)) return '';
        if (state.fluidUrlMap.has(key)) return state.fluidUrlMap.get(key);

        let pending = state.fluidPending.get(key);
        if (!pending) {
            state.compatProgressMap.set(`fluid:${key}`, {
                key,
                rawPath,
                role: 'fluid',
                mode: 'fluid',
                phase: 'probing',
                percent: null,
                currentSec: 0,
                totalSec: 0,
                encoder: '',
                startedAt: Date.now(),
            });
            renderTranscodeStatus();
            pending = Promise.resolve()
                .then(() => window.electronAPI.prepareFluidVideoPreview(rawPath))
                .catch(() => ({ ok: false }))
                .finally(() => {
                    state.fluidPending.delete(key);
                    state.compatProgressMap.delete(`fluid:${key}`);
                    renderTranscodeStatus();
                });
            state.fluidPending.set(key, pending);
        }
        const res = await pending;
        if (res?.ok && res.bypassed) {
            state.fluidBypassed.add(key);
            return '';
        }
        if (res?.ok && res.proxyPath) {
            const proxyUrl = toPlayablePath(res.proxyPath);
            if (proxyUrl) {
                state.fluidUrlMap.set(key, proxyUrl);
                return proxyUrl;
            }
        }
        return '';
    }

    async function maybeUpgradeMediaToFluidProxy(media, rawPath) {
        if (!state.fluidProxyEnabled || !media || !rawPath || isImagePath(rawPath)) return;
        const key = normalizeCompatKey(rawPath);
        if (!key || state.fluidUrlMap.has(key) || state.fluidBypassed.has(key)) return;
        const proxyUrl = await requestFluidProxyUrl(rawPath);
        if (!proxyUrl || !state.fluidProxyEnabled || !state.isOpen) return;
        if (normalizeCompatKey(media.dataset.logicalSourcePath || '') !== key) return;
        if (media.src === proxyUrl || media._rpv2AssignedUrl === proxyUrl) return;

        const savedTime = media.currentTime || 0;
        const wasPlaying = state.isPlaying && !media.paused;
        const savedRate = media.playbackRate || 1;
        media._rpv2AssignedUrl = proxyUrl;
        media.src = proxyUrl;
        media.load();
        media.playbackRate = savedRate;
        const restorePos = () => {
            if (savedTime > 0.03) {
                try { media.currentTime = Math.min(savedTime, Math.max(0, (media.duration || savedTime) - 0.02)); } catch (_) {}
            }
            if (wasPlaying && state.isPlaying) media.play().catch(() => {});
            render();
        };
        media.addEventListener('loadedmetadata', restorePos, { once: true });
    }

    async function prewarmMultiPoolFluidProxies(task) {
        if (!state.fluidProxyEnabled || !isMultiBackgroundTask(task)) return;
        const pool = getEffectiveBgClipPool(task).slice(0, 8);
        for (const clipPath of pool) {
            if (!state.isOpen || !state.fluidProxyEnabled) break;
            if (!clipPath || isImagePath(clipPath)) continue;
            await requestFluidProxyUrl(clipPath);
        }
    }

    function isDirectorySourcePath(rawPath) {
        if (!rawPath || typeof window.electronAPI?.isDirectory !== 'function') return false;
        const normalized = normalizeCompatKey(rawPath);
        if (!normalized) return false;
        try {
            return Boolean(window.electronAPI.isDirectory(rawPath) || window.electronAPI.isDirectory(normalized));
        } catch (_) {
            return false;
        }
    }

    function _formatClockShort(sec) {
        const s = Math.max(0, Math.round(Number(sec) || 0));
        const m = Math.floor(s / 60);
        const rem = s % 60;
        return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
    }

    function _getActiveTaskMediaEntries(task = getTask()) {
        if (!task) return [];
        const entries = [];
        const seen = new Set();
        const pushPath = (rawPath, role) => {
            const key = normalizeCompatKey(rawPath);
            if (!key || seen.has(key)) return;
            seen.add(key);
            entries.push({ key, rawPath, role });
        };
        if (task.bgPath) pushPath(task.bgPath, 'bg');
        if (Array.isArray(task.bgClipPool)) task.bgClipPool.forEach(p => pushPath(p, 'bg-pool'));
        if (task.contentVideoPath) pushPath(task.contentVideoPath, 'content');
        if (task.audioPath) pushPath(task.audioPath, 'audio');
        if (task.bgmPath) pushPath(task.bgmPath, 'bgm');
        return entries;
    }

    function handleCompatProgressEvent(payload = {}) {
        const rawPath = payload.rawPath || payload.sourcePath || '';
        const key = normalizeCompatKey(rawPath);
        if (!key) return;
        const mode = payload.mode === 'fluid' || payload.cachePrefix === 'fluid' ? 'fluid' : 'compat';
        const mapKey = `${mode}:${key}`;
        if (payload.phase === 'done' || payload.phase === 'error') {
            state.compatProgressMap.delete(mapKey);
        } else {
            const prev = state.compatProgressMap.get(mapKey) || {};
            state.compatProgressMap.set(mapKey, {
                ...prev,
                key,
                rawPath,
                role: prev.role || (mode === 'fluid' ? 'fluid' : 'video'),
                mode,
                phase: payload.phase || 'encoding',
                percent: Number.isFinite(Number(payload.percent)) ? Math.max(0, Math.min(100, Number(payload.percent))) : prev.percent ?? null,
                currentSec: Number(payload.currentSec) || prev.currentSec || 0,
                totalSec: Number(payload.totalSec) || prev.totalSec || 0,
                speed: payload.speed || prev.speed || '',
                encoder: payload.encoder || prev.encoder || '',
                startedAt: prev.startedAt || Date.now(),
            });
        }
        renderTranscodeStatus();
    }

    function setCompatNotice(kind, headline, subline = '', autoHideMs = 0) {
        if (state.compatNoticeTimer) {
            clearTimeout(state.compatNoticeTimer);
            state.compatNoticeTimer = null;
        }
        state.compatNoticeState = kind ? { kind, headline, subline } : null;
        renderTranscodeStatus();
        if (kind && autoHideMs > 0) {
            state.compatNoticeTimer = setTimeout(() => {
                state.compatNoticeTimer = null;
                state.compatNoticeState = null;
                updateTitle(getTask());
            }, autoHideMs);
        }
    }

    function renderTranscodeStatus() {
        const title = state.root?.querySelector('[data-role="title"]');
        const hud = state.root?.querySelector('[data-role="transcode-hud"]');
        const hudTitle = state.root?.querySelector('[data-role="hud-title"]');
        const hudPct = state.root?.querySelector('[data-role="hud-pct"]');
        const hudFill = state.root?.querySelector('[data-role="hud-fill"]');
        const hudSub = state.root?.querySelector('[data-role="hud-sub"]');

        const entries = Array.from(state.compatProgressMap.values());
        const activeCompat = entries.find(e => e.mode !== 'fluid') || null;
        const activeFluid = entries.find(e => e.mode === 'fluid') || null;
        const active = activeCompat || activeFluid;

        if (active) {
            const pct = Number.isFinite(Number(active.percent)) ? Math.round(Number(active.percent)) : null;
            const progCss = pct !== null ? `${pct}%` : '20%';
            const roleLabel = active.mode === 'fluid'
                ? '⚡ 流畅代理'
                : (active.role === 'audio' ? '🔊 音频兼容' : '🔄 兼容转码');
            const encSuffix = active.encoder ? ` · ${active.encoder}` : '';
            const pillMsg = pct !== null
                ? `${roleLabel} ${pct}%${encSuffix}`
                : `${roleLabel} 检测中…`;
            if (title) {
                title.classList.remove('is-transcode-done', 'is-transcode-err');
                title.classList.add('is-transcoding');
                title.style.setProperty('--rpv2-prog', progCss);
                title.textContent = pillMsg;
                title.title = `${pillMsg}（只影响预览兼容性，正式导出直接使用原画母片）`;
            }
            if (hud && hudTitle && hudPct && hudFill && hudSub) {
                hud.classList.remove('is-done', 'is-err');
                hud.classList.add('is-visible');
                const heading = active.mode === 'fluid'
                    ? '⚡ 后台生成显卡流畅代理'
                    : (active.role === 'audio' ? '🔊 正在解码兼容音频预览' : `🔄 自动转码兼容预览 (${active.role})`);
                hudTitle.textContent = heading;
                hudPct.textContent = pct !== null ? `${pct}%` : '分析中';
                hudFill.classList.toggle('is-indeterminate', pct === null);
                hudFill.style.width = pct !== null ? `${Math.max(2, pct)}%` : '45%';
                const timeInfo = active.totalSec > 0
                    ? `已转 ${_formatClockShort(active.currentSec)} / ${_formatClockShort(active.totalSec)}${active.speed ? ` (${active.speed})` : ''} · `
                    : '';
                hudSub.textContent = `${timeInfo}仅用于预览播放器兼容；点击导出将直接使用原画母片`;
            }
            return true;
        }

        const notice = state.compatNoticeState;
        if (notice) {
            const isErr = notice.kind === 'error';
            if (title) {
                title.classList.remove('is-transcoding', 'is-transcode-done', 'is-transcode-err');
                title.classList.add(isErr ? 'is-transcode-err' : 'is-transcode-done');
                title.style.removeProperty('--rpv2-prog');
                title.textContent = notice.headline;
                title.title = notice.subline ? `${notice.headline} — ${notice.subline}` : notice.headline;
            }
            if (hud && hudTitle && hudPct && hudFill && hudSub) {
                hud.classList.add('is-visible');
                hud.classList.toggle('is-done', !isErr);
                hud.classList.toggle('is-err', isErr);
                hudTitle.textContent = notice.headline;
                hudPct.textContent = isErr ? '异常' : '100%';
                hudFill.classList.remove('is-indeterminate');
                hudFill.style.width = isErr ? '100%' : '100%';
                hudSub.textContent = notice.subline || '';
            }
            return true;
        }

        if (hud) {
            hud.classList.remove('is-visible', 'is-done', 'is-err');
        }
        return false;
    }

    function setPreviewTitleStatus(text) {
        const title = state.root?.querySelector('[data-role="title"]');
        if (title) {
            title.textContent = text;
            title.title = text;
        }
    }

    async function requestCompatibleVideoFallback(media, _code, source) {
        const role = media.dataset.role || 'video';
        const rawPath = media.dataset.logicalSourcePath || source || '';
        const key = normalizeCompatKey(rawPath);

        if (isDirectorySourcePath(rawPath)) {
            if (key) state.compatFailed.set(key, 'IS_DIRECTORY');
            setCompatNotice('error', `路径是文件夹（${role}）`, '所选路径为文件夹而非具体视频文件，请选择文件或启用多视频模式', 0);
            return;
        }

        const alreadyUsingCompat = key && state.compatUrlMap.get(key) && source === state.compatUrlMap.get(key);
        if (!key || !window.electronAPI?.prepareCompatibleVideoPreview || alreadyUsingCompat || state.compatFailed.has(key)) {
            const failReason = state.compatFailed.get(key) || '请检查视频文件是否有效或已损坏';
            setCompatNotice('error', `⚠️ 预览读取失败（${role}）`, `${failReason} · 请检查原素材后点 ↻ 重试`, 0);
            return;
        }

        const cachedCompat = state.compatUrlMap.get(key);
        if (cachedCompat && source !== cachedCompat) {
            media.src = cachedCompat;
            media.load();
            return;
        }

        let pending = state.compatPending.get(key);
        if (!pending) {
            state.compatProgressMap.set(`compat:${key}`, {
                key,
                rawPath,
                role,
                mode: 'compat',
                phase: 'probing',
                percent: null,
                currentSec: 0,
                totalSec: 0,
                encoder: '',
                startedAt: Date.now(),
            });
            renderTranscodeStatus();
            pending = Promise.resolve()
                .then(() => window.electronAPI.prepareCompatibleVideoPreview(rawPath))
                .catch((err) => ({ ok: false, errorCode: 'IPC_ERROR', reason: err?.message || '转码服务异常' }))
                .finally(() => {
                    state.compatPending.delete(key);
                    state.compatProgressMap.delete(`compat:${key}`);
                    renderTranscodeStatus();
                });
            state.compatPending.set(key, pending);
        }

        const result = await pending;
        if (!media || media.dataset.logicalSourcePath !== rawPath) return;

        if (result?.ok && result.proxyPath) {
            const compatUrl = toPlayablePath(result.proxyPath);
            if (compatUrl) {
                state.compatUrlMap.set(key, compatUrl);
                media.src = compatUrl;
                media.load();
                setCompatNotice(
                    'done',
                    `✅ 兼容预览已就绪（${role}）`,
                    result.cached ? '已命中兼容缓存；可正常预览与导出（正式导出仍用原片）' : `转码完成 (${result.encoder || 'libx264'})；正式导出直接使用原画母片`,
                    2600
                );
                if ((media === state.bgVideo || media === state.bgFadeVideo) && typeof window.reelsLoadBackgroundPoster === 'function') {
                    window.reelsLoadBackgroundPoster(result.proxyPath).then((image) => {
                        if (image && media === state.bgVideo && state.bgVideo.dataset.logicalSourcePath === rawPath) {
                            state.bgPoster = image;
                            render();
                        }
                    });
                }
                return;
            }
        }

        state.compatFailed.set(key, result?.reason || 'TRANSCODE_FAILED');
        if (result?.errorCode === 'IS_DIRECTORY') {
            setCompatNotice('error', `路径是文件夹（${role}）`, '请选择具体视频文件或使用多视频模式', 0);
        } else {
            setCompatNotice('error', `⚠️ 预览转码失败（${role}）`, `${result?.reason || '原视频可能损坏或无法解码'} · 请核对原文件后再导出`, 0);
        }
    }

    async function requestCompatibleAudioFallback(media, _code, source) {
        const role = media.dataset.role || 'audio';
        const rawPath = media.dataset.logicalSourcePath || source || '';
        const key = normalizeCompatKey(rawPath);
        if (!rawPath || !key) return;

        if (typeof window.electronAPI?.fileExists === 'function' && !/^blob:|^data:|^https?:/i.test(rawPath)) {
            if (!window.electronAPI.fileExists(rawPath)) {
                state.compatFailed.set(key, 'FILE_MISSING');
                setPreviewTitleStatus(`⚠️ 音频文件本地不存在或云端未同步成功（${role}）`);
                return;
            }
        }

        const cachedCompat = state.compatUrlMap.get(key);
        if (cachedCompat && source !== cachedCompat) {
            media.src = cachedCompat;
            media.load();
            return;
        }
        if (state.compatFailed.has(key) || typeof window.electronAPI?.readFileBuffer !== 'function') {
            setPreviewTitleStatus(`⚠️ 音频无法播放（${role}），请检查音频编码或重新同步云端素材`);
            return;
        }

        let pending = state.compatPending.get(key);
        if (!pending) {
            state.compatProgressMap.set(`compat:${key}`, {
                key,
                rawPath,
                role: 'audio',
                mode: 'compat',
                phase: 'encoding',
                percent: null,
                currentSec: 0,
                totalSec: 0,
                encoder: 'FFmpeg WAV',
                startedAt: Date.now(),
            });
            renderTranscodeStatus();
            pending = Promise.resolve()
                .then(() => window.electronAPI.readFileBuffer(rawPath))
                .then((buf) => ({ ok: Boolean(buf && (buf.byteLength || buf.length) > 44), buf }))
                .catch((err) => ({ ok: false, reason: err?.message || '音频转码失败' }))
                .finally(() => {
                    state.compatPending.delete(key);
                    state.compatProgressMap.delete(`compat:${key}`);
                    renderTranscodeStatus();
                });
            state.compatPending.set(key, pending);
        }

        const result = await pending;
        if (!media || media.dataset.logicalSourcePath !== rawPath) return;

        if (result?.ok && result.buf) {
            const bytes = result.buf instanceof Uint8Array ? result.buf : new Uint8Array(result.buf);
            const blobUrl = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
            state.compatUrlMap.set(key, blobUrl);
            media.src = blobUrl;
            media.load();
            setCompatNotice('done', `✅ 音频兼容解码就绪（${role}）`, '预览与导出均可正常使用', 2200);
            if (state.isOpen && state.isPlaying) playMedia();
            return;
        }

        state.compatFailed.set(key, result?.reason || 'AUDIO_TRANSCODE_FAILED');
        setCompatNotice('error', `⚠️ 音频损坏或无法解码（${role}）`, result?.reason || '请检查或重新同步云端音频', 0);
    }

    function isImagePath(path) {
        if (!path) return false;
        if (/^data:image\//i.test(path)) return true;
        if (typeof window._isImagePath === 'function') return window._isImagePath(path);
        return /\.(png|jpe?g|webp|bmp|gif)$/i.test(path);
    }

    function mediaDuration(media) {
        return media && Number.isFinite(media.duration) && media.duration > 0 ? media.duration : 0;
    }

    function isAtTimelineEnd(time) {
        const dur = state.duration || computeDuration();
        return dur > 0 && Math.abs((time || 0) - dur) < 0.04;
    }

    function loopMediaTime(time, duration, forceLastFrame = false) {
        if (!(duration > 0)) return 0;
        if (forceLastFrame) return Math.max(0, duration - 0.03);
        return positiveModulo(time, duration);
    }

    function isLoopEnabled() {
        return state.root?.querySelector('[data-role="loop"]')?.checked !== false;
    }

    function getContentSource() {
        if (state.contentImage && state.contentImage.complete && state.contentImage.naturalWidth > 0) return state.contentImage;
        if (state.contentVideo.src && state.contentVideo.readyState >= 2 && state.contentVideo.videoWidth > 0) return state.contentVideo;
        return null;
    }

    function drawMediaCover(ctx, media, targetW, targetH, scalePct, offsetX, offsetY, flipH, flipV, rotation = 0) {
        if (!media) return;
        const srcW = media.videoWidth || media.naturalWidth || media.width || targetW;
        const srcH = media.videoHeight || media.naturalHeight || media.height || targetH;
        if (!(srcW > 0 && srcH > 0)) return;

        let scale = Math.max(targetW / srcW, targetH / srcH) * (numberOr(scalePct, 100) / 100);
        const radians = Math.abs(numberOr(rotation, 0) % 180) * Math.PI / 180;
        const preRotateW = srcW * scale;
        const preRotateH = srcH * scale;
        scale *= Math.max(1, targetW / (Math.abs(preRotateW * Math.cos(radians)) + Math.abs(preRotateH * Math.sin(radians))), targetH / (Math.abs(preRotateW * Math.sin(radians)) + Math.abs(preRotateH * Math.cos(radians))));
        const drawW = srcW * scale;
        const drawH = srcH * scale;
        const maxShiftX = Math.abs(targetW - drawW) / 2;
        const maxShiftY = Math.abs(targetH - drawH) / 2;
        const x = (targetW - drawW) / 2 + maxShiftX * (numberOr(offsetX, 0) / 100);
        const y = (targetH - drawH) / 2 + maxShiftY * (numberOr(offsetY, 0) / 100);
        drawImageMaybeFlipped(ctx, media, 0, 0, srcW, srcH, x, y, drawW, drawH, flipH, flipV, rotation);
    }

    function drawCroppedCover(ctx, media, crop, targetW, targetH, scalePct, offsetX, offsetY, flipH, flipV, rotation = 0) {
        if (!media) return;
        const srcW = media.videoWidth || media.naturalWidth || media.width || targetW;
        const srcH = media.videoHeight || media.naturalHeight || media.height || targetH;
        if (!(srcW > 0 && srcH > 0)) return;
        const sx = srcW * crop.x;
        const sy = srcH * crop.y;
        const sw = srcW * crop.w;
        const sh = srcH * crop.h;
        let scale = Math.max(targetW / sw, targetH / sh) * (numberOr(scalePct, 100) / 100);
        const radians = Math.abs(numberOr(rotation, 0) % 180) * Math.PI / 180;
        const preRotateW = sw * scale;
        const preRotateH = sh * scale;
        scale *= Math.max(1, targetW / (Math.abs(preRotateW * Math.cos(radians)) + Math.abs(preRotateH * Math.sin(radians))), targetH / (Math.abs(preRotateW * Math.sin(radians)) + Math.abs(preRotateH * Math.cos(radians))));
        const drawW = sw * scale;
        const drawH = sh * scale;
        const maxShiftX = Math.abs(targetW - drawW) / 2;
        const maxShiftY = Math.abs(targetH - drawH) / 2;
        const x = (targetW - drawW) / 2 + maxShiftX * (numberOr(offsetX, 0) / 100);
        const y = (targetH - drawH) / 2 + maxShiftY * (numberOr(offsetY, 0) / 100);
        drawImageMaybeFlipped(ctx, media, sx, sy, sw, sh, x, y, drawW, drawH, flipH, flipV, rotation);
    }

    function drawImageMaybeFlipped(ctx, img, sx, sy, sw, sh, dx, dy, dw, dh, flipH, flipV, rotation = 0) {
        if (!flipH && !flipV && !rotation) {
            ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
            return;
        }
        ctx.save();
        ctx.translate(dx + dw / 2, dy + dh / 2);
        if (rotation) ctx.rotate(numberOr(rotation, 0) * Math.PI / 180);
        ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
        ctx.drawImage(img, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);
        ctx.restore();
    }

    function parseCrop(value) {
        const fallback = { x: 0, y: 0, w: 1, h: 1 };
        if (!value || typeof value !== 'string') return fallback;
        const parts = value.split(',').map(v => parseFloat(v.trim()));
        if (parts.length !== 4 || parts.some(v => !Number.isFinite(v))) return fallback;
        return {
            x: clamp(parts[0], 0, 100) / 100,
            y: clamp(parts[1], 0, 100) / 100,
            w: clamp(parts[2], 1, 100) / 100,
            h: clamp(parts[3], 1, 100) / 100,
        };
    }

    function makeTaskSignature(task) {
        if (!task) return 'none';
        const segs = Array.isArray(task.segments) ? task.segments.length : 0;
        const lastEnd = segs ? task.segments[segs - 1].end : '';
        return [
            getSelectedIndex(),
            task.id || '',
            task.fileName || '',
            getBackgroundPath(task),
            task.audioPath || '',
            getBgmPath(task),
            task.contentVideoPath || '',
            getHookPath(task),
            task.cover && task.cover.enabled ? task.cover.bgPath || '' : '',
            task.cover && task.cover.enabled ? task.cover.duration || '' : '',
            task.customDuration || '',
            getEffectiveCustomDuration(task) || '',
            getEffectiveNoVoiceDurationConfig(task).duration || '',
            getEffectiveNoVoiceDurationConfig(task).mode || '',
            segs,
            lastEnd,
            getTargetWidth(),
            getTargetHeight(),
        ].join('|');
    }

    function formatTime(sec) {
        const s = Math.max(0, Number.isFinite(sec) ? sec : 0);
        const m = Math.floor(s / 60);
        const r = Math.floor(s % 60);
        return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
    }

    function numberOr(value, fallback) {
        const n = parseFloat(value);
        return Number.isFinite(n) ? n : fallback;
    }

    function clamp(value, min, max) {
        return Math.max(min, Math.min(max, value));
    }

    function positiveModulo(value, mod) {
        if (!(mod > 0)) return 0;
        return ((value % mod) + mod) % mod;
    }

    function clone(value) {
        try { return JSON.parse(JSON.stringify(value)); } catch (_) { return value ? { ...value } : value; }
    }

    function isEditable(el) {
        if (!el) return false;
        const tag = String(el.tagName || '').toLowerCase();
        return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
    }

    window.addEventListener('reels-intro-assets-ready', () => {
        if (state.isOpen) requestRender();
    });

    window.ReelsPreviewV2 = {
        open,
        close,
        render,
        requestRender,
        resize: (resetView = true) => resizeCanvas(resetView),
        reload: () => loadCurrentTask(true),
        reloadAndSeekStart: () => {
            if (!state.isOpen) return;
            state.pausedAt = 0;
            if (state.isPlaying) state.startedAt = performance.now() / 1000;
            loadCurrentTask(true);
            syncMediaToTime(0, true);
            render();
        },
        recover: (reason = 'external-refresh') => scheduleMediaRecovery(reason, true, 0),
        isOpen: () => state.isOpen,
        getCanvas: () => state.isOpen ? state.canvas : null,
        getViewportElement: () => state.isOpen
            ? (state.root?.querySelector('.rpv2-stage-wrap') || state.root)
            : null,
        getCanvasSize: () => state.isOpen && state.canvas
            ? { width: state.canvas.width, height: state.canvas.height }
            : null,
        togglePlay,
        play: () => { if (!state.isPlaying) togglePlay(); },
        pause: () => { if (state.isPlaying) togglePlay(); },
        isPlaying: () => Boolean(state.isPlaying),
        toggleFullscreen,
        isFullscreen,
        // 任务切换时不能复用上一任务的 pausedAt。若用户正在播放，保持播放状态，
        // 但让新任务从自己的 0:00 开始。
        resetForTaskSwitch: (options = {}) => {
            if (!state.isOpen) return;
            const wasPlaying = typeof options.autoplay === 'boolean' ? options.autoplay : state.isPlaying;
            state.cvSelected = false;
            state.cvDrag = null;
            if (state.recoveryTimer) clearTimeout(state.recoveryTimer);
            state.recoveryTimer = null;
            state.recoveryAttempts = 0;
            state.recoveryInProgress = false;
            pauseMedia();
            state.isPlaying = false;
            state.pausedAt = 0;
            state._wasIntroRestricted = null;
            state.startedAt = performance.now() / 1000;
            state.seekFrameLock = null;
            loadCurrentTask(true);
            if (wasPlaying) {
                state.isPlaying = true;
                state.startedAt = performance.now() / 1000;
                syncMediaToTime(0);
                playMedia();
            }
            updatePlayButton();
            render();
            startLoop();
        },
        seek: (time) => {
            if (!state.isOpen) return;
            const duration = computeDuration();
            state._wasIntroRestricted = null;
            state.pausedAt = clamp(numberOr(time, 0), 0, duration || Number.MAX_SAFE_INTEGER);
            if (state.isPlaying) state.startedAt = performance.now() / 1000 - state.pausedAt;
            syncMediaToTime(state.pausedAt);
            render();
        },
        getCurrentTime,
        getDuration: computeDuration,
        getTimelineDuration: () => absoluteToTimeline(computeDuration()),
        timelineToAbsolute,
        absoluteToTimeline,
        getContentDimensions: () => {
            const source = getContentSource();
            const width = numberOr(source && (source.videoWidth || source.naturalWidth || source.width), 0);
            const height = numberOr(source && (source.videoHeight || source.naturalHeight || source.height), 0);
            return width > 0 && height > 0 ? { width, height } : null;
        },
        syncAudio: () => {
            const task = getTask();
            const phase = task ? getPhaseInfo(getCurrentTime(), task) : null;
            if (task) loadIntroAudio(task, false);
            applyAudioVolumes(task, phase);
            if (state.isPlaying && task && phase) syncIntroAudioPlayback(task, phase);
        },
        setCvDragMode,
        getCvDragMode: () => state.cvDragMode,
        resetCvInnerMask,
        toggleFluidProxyMode,
        isFluidProxyEnabled: () => Boolean(state.fluidProxyEnabled),
        getTranscodeStatus: (tasksToCheck = null) => {
            const list = Array.isArray(tasksToCheck) && tasksToCheck.length > 0
                ? tasksToCheck
                : (getTask() ? [getTask()] : []);
            const keyTaskMap = new Map();
            const collectKey = (raw, label) => {
                const k = normalizeCompatKey(raw);
                if (k && !keyTaskMap.has(k)) keyTaskMap.set(k, label);
            };
            list.forEach((t, i) => {
                if (!t) return;
                const label = t.baseName || t.fileName || t.name || `任务#${i + 1}`;
                collectKey(t.bgPath, label);
                collectKey(t.contentVideoPath, label);
                collectKey(getHookPath(t), label);
                collectKey(t.audioPath, label);
                collectKey(t.bgmPath, label);
                if (Array.isArray(t.clipPool)) t.clipPool.forEach(p => collectKey(p, label));
                if (Array.isArray(t.bgClipPool)) t.bgClipPool.forEach(p => collectKey(p, label));
            });

            const activeAll = Array.from(state.compatProgressMap.values());
            const activeCompat = activeAll.filter(e => e.mode !== 'fluid');
            const activeFluid = activeAll.filter(e => e.mode === 'fluid');
            const fatalErrors = [];
            for (const [k, taskLabel] of keyTaskMap.entries()) {
                if (state.compatFailed.has(k)) {
                    fatalErrors.push({ key: k, taskLabel, message: state.compatFailed.get(k) });
                }
            }
            return {
                busy: activeAll.length > 0,
                compatBusy: activeCompat.length > 0,
                fluidBusy: activeFluid.length > 0,
                activeCompat,
                activeFluid,
                fatalErrors,
            };
        },
        _handleCompatProgressEvent: handleCompatProgressEvent,
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
