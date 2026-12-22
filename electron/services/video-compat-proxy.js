const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile, execFileSync, spawn, spawnSync } = require('child_process');
const { fileURLToPath } = require('url');
const { classifyVideoColorProfile } = require('./reels-hdr-preview');
const { probeGPUEncoder } = require('./gpu-encoder-probe');

const VIDEO_EXTS = new Set(['.mp4', '.mov', '.m4v', '.mkv', '.webm', '.avi', '.ts', '.mts', '.m2ts', '.3gp', '.flv', '.wmv']);
const HEAVY_CONTAINER_EXTS = new Set(['.mov', '.mkv', '.avi', '.ts', '.mts', '.m2ts', '.wmv', '.flv']);
const HEAVY_VIDEO_CODECS = new Set(['hevc', 'h265', 'prores', 'av1', 'vp9', 'mpeg2video', 'mjpeg', 'dnxhd']);
const AUDIO_ONLY_EXTS = new Set(['.wav', '.mp3', '.m4a', '.aac', '.flac', '.ogg', '.opus', '.wma', '.aiff', '.aif', '.amr']);
const UNDECODABLE_AUDIO_CODECS = new Set(['apple_apac', 'apac']);

const STANDARD_BT709_ENCODER_ARGS = Object.freeze([
    '-pix_fmt', 'yuv420p',
    '-color_range', 'tv',
    '-colorspace', 'bt709',
    '-color_primaries', 'bt709',
    '-color_trc', 'bt709',
]);

const _audioProbeCache = new Map();
const _videoProbeCache = new Map();
const _libplaceboCache = new Map();
const _gpuPreviewEncoderCache = new Map();
const _inflightCompatPreviews = new Map();

function _setBoundedCache(map, key, value, maxSize = 400) {
    if (map.has(key)) map.delete(key);
    map.set(key, value);
    while (map.size > maxSize) {
        const oldest = map.keys().next().value;
        map.delete(oldest);
    }
}

function resolveMediaFilePath(rawPath) {
    if (!rawPath || typeof rawPath !== 'string') return '';
    let value = rawPath.trim();
    if (!value) return '';
    if (/^(?:local-media|file):\/\//i.test(value)) {
        const cleanUrl = value.split('?')[0].split('#')[0];
        try {
            value = fileURLToPath(cleanUrl.replace(/^local-media:/i, 'file:'));
        } catch (_) {
            value = cleanUrl.replace(/^(?:local-media|file):\/\/+/i, '');
            try { value = decodeURIComponent(value); } catch (_) {}
            if (process.platform === 'win32' && value.startsWith('/') && /^[a-zA-Z]:/.test(value.slice(1))) {
                value = value.slice(1);
            }
        }
    }
    return path.resolve(value);
}

function _getCommandPath(cmdName, overridePath) {
    if (overridePath) return overridePath;
    try {
        return require('./ffmpeg').resolveCommand(cmdName);
    } catch (_) {
        return cmdName;
    }
}

function _canUseLibplacebo(ffmpegPath) {
    const key = String(ffmpegPath || 'ffmpeg');
    if (_libplaceboCache.has(key)) return _libplaceboCache.get(key);
    try {
        const res = spawnSync(key, [
            '-v', 'error',
            '-f', 'lavfi', '-i', 'color=c=black:s=16x16:r=1:d=1,format=yuv420p',
            '-vf', 'libplacebo=format=yuv420p:colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv',
            '-frames:v', '1',
            '-f', 'null', '-',
        ], { timeout: 10000, windowsHide: true });
        const ok = Boolean(res && res.status === 0);
        _libplaceboCache.set(key, ok);
        return ok;
    } catch (_) {
        _libplaceboCache.set(key, false);
        return false;
    }
}

function probeDecodableAudioStream(rawPath, opts = {}) {
    const empty = { hasDecodableAudio: false, hasUnsupportedAudio: false, audioOrdinal: -1, streamSelector: 'a', duration: 0, codecName: '' };
    const resolved = resolveMediaFilePath(rawPath);
    if (!resolved) return empty;
    const ext = path.extname(resolved).toLowerCase();
    if (AUDIO_ONLY_EXTS.has(ext) && ext === '.wav') {
        return { hasDecodableAudio: true, hasUnsupportedAudio: false, audioOrdinal: 0, streamSelector: 'a:0', duration: 0, codecName: 'pcm_s16le' };
    }
    try {
        if (!fs.existsSync(resolved)) return empty;
        const stat = fs.statSync(resolved);
        if (!stat.isFile()) return empty;
        const cacheKey = `${resolved}|${stat.size}|${stat.mtimeMs}`;
        if (!opts.probeData && _audioProbeCache.has(cacheKey)) return _audioProbeCache.get(cacheKey);

        let parsed;
        if (opts.probeData) {
            parsed = opts.probeData;
        } else {
            const ffprobe = _getCommandPath('ffprobe', opts.ffprobePath);
            const rawJson = execFileSync(ffprobe, [
                '-v', 'error',
                '-select_streams', 'a',
                '-show_entries', 'stream=index,codec_type,codec_name,channels,duration:format=duration',
                '-of', 'json',
                resolved,
            ], { timeout: 10000, windowsHide: true }).toString().trim();
            parsed = JSON.parse(rawJson || '{}');
        }
        const audioStreams = (parsed.streams || []).filter(s => s && s.codec_type === 'audio');
        if (audioStreams.length === 0) {
            _setBoundedCache(_audioProbeCache, cacheKey, empty);
            return empty;
        }

        const isDecodable = (s) => {
            const codec = String(s.codec_name || '').trim().toLowerCase();
            return Boolean(codec) && !UNDECODABLE_AUDIO_CODECS.has(codec);
        };
        const unsupported = audioStreams.some(s => !isDecodable(s));
        const chosen = audioStreams.find(s => String(s.codec_name || '').trim().toLowerCase() === 'aac')
            || audioStreams.find(isDecodable)
            || null;

        if (!chosen) {
            const onlyUnsupported = { ...empty, hasUnsupportedAudio: unsupported };
            _setBoundedCache(_audioProbeCache, cacheKey, onlyUnsupported);
            return onlyUnsupported;
        }

        const ordinal = audioStreams.indexOf(chosen);
        const streamDur = parseFloat(chosen.duration);
        const formatDur = parseFloat(parsed?.format?.duration);
        const candidates = [streamDur, formatDur].filter(d => Number.isFinite(d) && d > 0);
        const result = {
            hasDecodableAudio: true,
            hasUnsupportedAudio: unsupported,
            audioOrdinal: ordinal,
            streamSelector: `a:${ordinal}`,
            duration: candidates.length > 0 ? Math.min(...candidates) : 0,
            codecName: String(chosen.codec_name || '').trim().toLowerCase(),
        };
        _setBoundedCache(_audioProbeCache, cacheKey, result);
        return result;
    } catch (_) {
        return empty;
    }
}

function getAudioStreamFilterSelector(rawPath, inputIdx = 0, opts = {}) {
    const info = probeDecodableAudioStream(rawPath, opts);
    return `${inputIdx}:${info.hasDecodableAudio ? info.streamSelector : 'a'}`;
}

function probePrimaryVideoStream(rawPath, opts = {}) {
    const resolved = resolveMediaFilePath(rawPath);
    if (!resolved || !fs.existsSync(resolved)) return null;
    try {
        const stat = fs.statSync(resolved);
        if (!stat.isFile()) return null;
        const cacheKey = `${resolved}|${stat.size}|${stat.mtimeMs}`;
        if (_videoProbeCache.has(cacheKey)) return _videoProbeCache.get(cacheKey);
        const ffprobe = _getCommandPath('ffprobe', opts.ffprobePath);
        const rawJson = execFileSync(ffprobe, [
            '-v', 'error',
            '-select_streams', 'v:0',
            '-show_entries', 'stream=index,codec_name,profile,width,height,bit_rate,color_transfer,color_primaries,color_space,color_range,pix_fmt,bits_per_raw_sample,duration:stream_side_data:format=duration',
            '-of', 'json',
            resolved,
        ], { timeout: 15000, windowsHide: true }).toString().trim();
        const parsedProbe = JSON.parse(rawJson || '{}');
        const stream = parsedProbe?.streams?.[0] || null;
        if (stream && parsedProbe?.format?.duration) {
            stream._formatDuration = parsedProbe.format.duration;
        }
        _setBoundedCache(_videoProbeCache, cacheKey, stream);
        return stream;
    } catch (_) {
        return null;
    }
}

async function detectBestPreviewGpuEncoder(ffmpegPath, opts = {}) {
    if (opts.disableGpu) return null;
    const ffmpeg = _getCommandPath('ffmpeg', ffmpegPath);
    const cacheKey = `${ffmpeg}|${process.platform}`;
    if (_gpuPreviewEncoderCache.has(cacheKey)) {
        return _gpuPreviewEncoderCache.get(cacheKey);
    }

    const candidates = process.platform === 'darwin'
        ? [
            { codec: 'h264_videotoolbox', probeArgs: ['-c:v', 'h264_videotoolbox', '-b:v', '4M', '-allow_sw', '1'], encodeArgs: ['-c:v', 'h264_videotoolbox', '-b:v', '4500k', '-allow_sw', '1'] },
        ]
        : [
            { codec: 'h264_nvenc', probeArgs: ['-c:v', 'h264_nvenc', '-preset', 'p2', '-cq', '23', '-b:v', '0'], encodeArgs: ['-c:v', 'h264_nvenc', '-preset', 'p2', '-cq', '23', '-b:v', '0'] },
            { codec: 'h264_qsv', probeArgs: ['-c:v', 'h264_qsv', '-preset', 'veryfast', '-global_quality', '23'], encodeArgs: ['-c:v', 'h264_qsv', '-preset', 'veryfast', '-global_quality', '23'] },
            { codec: 'h264_amf', probeArgs: ['-c:v', 'h264_amf', '-quality', 'speed', '-rc', 'cqp', '-qp_i', '23', '-qp_p', '23'], encodeArgs: ['-c:v', 'h264_amf', '-quality', 'speed', '-rc', 'cqp', '-qp_i', '23', '-qp_p', '23'] },
        ];

    const probeFn = opts.probeFn || probeGPUEncoder;
    for (const item of candidates) {
        try {
            const ok = await probeFn(ffmpeg, item.codec, item.probeArgs, 320, 240, 30, { timeoutMs: 8000 });
            if (ok) {
                _gpuPreviewEncoderCache.set(cacheKey, item);
                return item;
            }
        } catch (_) {}
    }
    _gpuPreviewEncoderCache.set(cacheKey, null);
    return null;
}

function shouldGenerateFluidPreviewProxy(resolvedPath, stat, stream, opts = {}) {
    if (opts.force) return { needed: true, reason: 'forced' };
    const ext = path.extname(resolvedPath || '').toLowerCase();
    const sizeBytes = Number(stat?.size) || 0;
    const codec = String(stream?.codec_name || '').trim().toLowerCase();
    const pixFmt = String(stream?.pix_fmt || '').trim().toLowerCase();
    const width = Number(stream?.width) || 0;
    const height = Number(stream?.height) || 0;
    const maxDim = Math.max(width, height);
    const bitRate = Number(stream?.bit_rate) || 0;
    const colorProfile = classifyVideoColorProfile(stream);

    if (colorProfile?.needsConversion) {
        return { needed: true, reason: `hdr-or-wide-gamut:${colorProfile.reason || 'bt2020'}` };
    }
    if (codec && HEAVY_VIDEO_CODECS.has(codec)) {
        return { needed: true, reason: `heavy-codec:${codec}` };
    }
    if (pixFmt && (pixFmt.includes('10') || pixFmt.includes('12') || pixFmt.includes('p010'))) {
        return { needed: true, reason: `high-bitdepth:${pixFmt}` };
    }
    if (maxDim > 1440) {
        return { needed: true, reason: `high-res:${width}x${height}` };
    }
    if (bitRate > 12_000_000) {
        return { needed: true, reason: `high-bitrate:${Math.round(bitRate / 1_000_000)}Mbps` };
    }
    if (HEAVY_CONTAINER_EXTS.has(ext) && sizeBytes >= 14 * 1024 * 1024) {
        return { needed: true, reason: `heavy-container:${ext}` };
    }
    if (sizeBytes >= 38 * 1024 * 1024) {
        return { needed: true, reason: `large-file:${Math.round(sizeBytes / (1024 * 1024))}MB` };
    }
    return { needed: false, reason: 'lightweight-direct-hwdecode' };
}

function buildSdrBt709VideoFilter(colorProfile = {}, opts = {}) {
    const useLibplacebo = opts.useLibplacebo !== undefined
        ? Boolean(opts.useLibplacebo)
        : _canUseLibplacebo(_getCommandPath('ffmpeg', opts.ffmpegPath));
    const maxEdge = Number(opts.maxEdge) > 0 ? Math.round(Number(opts.maxEdge)) : 0;
    const targetFps = Number(opts.fps) > 0 ? Number(opts.fps) : 0;

    const cleanMeta = 'sidedata=mode=delete:type=MASTERING_DISPLAY_METADATA,sidedata=mode=delete:type=CONTENT_LIGHT_LEVEL,setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv';
    const prefix = [];
    if (targetFps > 0) prefix.push(`fps=${targetFps}`);
    if (maxEdge > 0) {
        prefix.push(`scale=w='min(iw,${maxEdge})':h='min(ih,${maxEdge})':force_original_aspect_ratio=decrease:force_divisible_by=2`);
    } else {
        prefix.push('scale=trunc(iw/2)*2:trunc(ih/2)*2');
    }

    if (colorProfile && colorProfile.needsConversion) {
        if (!(colorProfile.hasIncompleteMetadata && !colorProfile.isHdr) && useLibplacebo) {
            const tonemap = colorProfile.isHdr ? ':tonemapping=bt.2390:apply_dolbyvision=true' : '';
            return [
                ...prefix,
                `libplacebo=format=yuv420p:colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv${tonemap}:gamut_mode=perceptual`,
                'format=yuv420p',
                cleanMeta,
            ].join(',');
        }
        if (colorProfile.isHdr) {
            return [
                ...prefix,
                'zscale=t=linear:npl=100,format=gbrpf32le,tonemap=tonemap=hable:desat=0,zscale=t=bt709:p=bt709:m=bt709:r=tv',
                'format=yuv420p',
                cleanMeta,
            ].join(',');
        }
    }

    return [
        ...prefix,
        'scale=out_color_matrix=bt709:out_range=tv',
        'format=yuv420p',
        cleanMeta,
    ].join(',');
}

function buildCompatMp4TranscodeArgs(rawPath, outputPath, opts = {}) {
    const resolved = resolveMediaFilePath(rawPath);
    const stream = opts.videoStream || probePrimaryVideoStream(resolved, opts);
    const colorProfile = opts.colorProfile || classifyVideoColorProfile(stream);
    const audioInfo = opts.audioInfo || probeDecodableAudioStream(resolved, opts);
    const previewMode = Boolean(opts.previewMode);

    const crf = opts.crf !== undefined ? String(opts.crf) : (previewMode ? '20' : '18');
    const preset = opts.preset || (previewMode ? 'ultrafast' : 'medium');
    const audioBitrate = opts.audioBitrate || (previewMode ? '128k' : '192k');

    const vf = buildSdrBt709VideoFilter(colorProfile, {
        ffmpegPath: opts.ffmpegPath,
        useLibplacebo: opts.useLibplacebo,
        maxEdge: previewMode ? (opts.maxEdge || 1280) : (opts.maxEdge || 0),
        fps: previewMode ? (opts.fps || 30) : (opts.fps || 0),
    });

    const customEncoderArgs = Array.isArray(opts.videoEncoderArgs) && opts.videoEncoderArgs.length > 0
        ? opts.videoEncoderArgs
        : ['-c:v', 'libx264', '-crf', crf, '-preset', preset];
    const gopSize = Number(opts.gopSize) > 0 ? Math.round(Number(opts.gopSize)) : (previewMode ? 15 : 0);
    const hwaccelArgs = opts.hwaccel ? ['-hwaccel', String(opts.hwaccel)] : [];

    const args = [
        '-y',
        ...(opts.quiet ? ['-v', 'error'] : []),
        ...(opts.progressPipe ? ['-progress', 'pipe:1'] : []),
        ...hwaccelArgs,
        '-fflags', '+genpts',
        '-i', resolved,
        '-map', '0:v:0',
        ...(audioInfo.hasDecodableAudio ? ['-map', `0:${audioInfo.streamSelector}`] : ['-an']),
        '-vf', vf,
        ...customEncoderArgs,
        ...(gopSize > 0 ? ['-g', String(gopSize)] : []),
        ...STANDARD_BT709_ENCODER_ARGS,
        ...(audioInfo.hasDecodableAudio ? ['-c:a', 'aac', '-b:a', audioBitrate] : []),
        '-movflags', '+faststart',
        '-avoid_negative_ts', 'make_zero',
        outputPath,
    ];

    return { args, colorProfile, audioInfo, resolvedPath: resolved };
}

function _getCompatCacheDir(customDir) {
    if (customDir) return customDir;
    const settings = require('./settings');
    return path.join(settings.getSecureTmpDir(), 'videokit_compat_preview');
}

function _pruneCompatCache(cacheDir, maxFiles = 60) {
    try {
        const entries = fs.readdirSync(cacheDir)
            .filter(name => /^(?:compat|fluid)_[a-f0-9]+\.mp4$/i.test(name))
            .map(name => {
                const full = path.join(cacheDir, name);
                try {
                    const st = fs.statSync(full);
                    return { full, mtimeMs: st.mtimeMs };
                } catch (_) {
                    return null;
                }
            })
            .filter(Boolean)
            .sort((a, b) => b.mtimeMs - a.mtimeMs);
        for (const stale of entries.slice(maxFiles)) {
            try { fs.unlinkSync(stale.full); } catch (_) {}
        }
    } catch (_) {}
}

const _inflightProgressListeners = new Map();

function _extractDurationSec(stream, audioInfo) {
    const candidates = [
        stream?.duration,
        stream?._formatDuration,
        audioInfo?.duration,
    ];
    for (const val of candidates) {
        const num = parseFloat(val);
        if (Number.isFinite(num) && num > 0) return num;
    }
    return 0;
}

function _parseClockTimeToSec(clockStr) {
    const m = /^(\d+):(\d{2}):(\d+(?:\.\d+)?)$/.exec(String(clockStr || '').trim());
    if (!m) return NaN;
    return parseInt(m[1], 10) * 3600 + parseInt(m[2], 10) * 60 + parseFloat(m[3]);
}

function _execFfmpegWithProgress(ffmpeg, args, options = {}) {
    const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 300000;
    const durationSec = Number(options.durationSec) > 0 ? Number(options.durationSec) : 0;
    const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
    const encoderLabel = options.encoder || 'libx264';

    return new Promise((resolve, reject) => {
        const child = spawn(ffmpeg, args, {
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
        });
        let timedOut = false;
        let stderrTail = '';
        let stdoutBuf = '';
        let latestSec = 0;
        let latestSpeed = '';
        let lastEmitAt = 0;
        let lastPercent = -1;

        const maybeEmit = (force = false) => {
            if (!onProgress) return;
            const now = Date.now();
            const pct = durationSec > 0
                ? Math.min(99, Math.max(1, Math.round((latestSec / durationSec) * 100)))
                : null;
            if (!force && now - lastEmitAt < 160 && (pct === null || pct === lastPercent)) {
                return;
            }
            lastEmitAt = now;
            if (pct !== null) lastPercent = pct;
            try {
                onProgress({
                    phase: 'encoding',
                    percent: pct,
                    currentSec: Math.round(latestSec * 10) / 10,
                    totalSec: Math.round(durationSec * 10) / 10,
                    speed: latestSpeed || '',
                    encoder: encoderLabel,
                });
            } catch (_) {}
        };

        const timer = setTimeout(() => {
            timedOut = true;
            try { child.kill('SIGKILL'); } catch (_) {}
        }, timeoutMs);

        if (child.stdout) {
            child.stdout.on('data', (chunk) => {
                stdoutBuf += chunk.toString('utf8');
                const lines = stdoutBuf.split(/\r?\n/);
                stdoutBuf = lines.pop() || '';
                for (const line of lines) {
                    const eq = line.indexOf('=');
                    if (eq < 0) continue;
                    const key = line.slice(0, eq).trim();
                    const val = line.slice(eq + 1).trim();
                    if (key === 'out_time_us' || key === 'out_time_ms') {
                        const rawUs = parseFloat(val);
                        if (Number.isFinite(rawUs) && rawUs >= 0) {
                            latestSec = Math.max(latestSec, rawUs / 1_000_000);
                        }
                    } else if (key === 'out_time') {
                        const parsedSec = _parseClockTimeToSec(val);
                        if (Number.isFinite(parsedSec) && parsedSec >= 0) {
                            latestSec = Math.max(latestSec, parsedSec);
                        }
                    } else if (key === 'speed' && val && val !== 'N/A') {
                        latestSpeed = val;
                    } else if (key === 'progress') {
                        maybeEmit(val === 'end');
                    }
                }
            });
        }

        if (child.stderr) {
            child.stderr.on('data', (chunk) => {
                const text = chunk.toString('utf8');
                stderrTail = (stderrTail + text).slice(-2000);
                const tMatch = text.match(/time=(\d+:\d{2}:\d{2}(?:\.\d+)?)/);
                if (tMatch) {
                    const parsed = _parseClockTimeToSec(tMatch[1]);
                    if (Number.isFinite(parsed) && parsed >= 0) {
                        latestSec = Math.max(latestSec, parsed);
                        const spMatch = text.match(/speed=\s*([^\s]+)/);
                        if (spMatch && spMatch[1] !== 'N/A') latestSpeed = spMatch[1];
                        maybeEmit(false);
                    }
                }
            });
        }

        child.on('error', (err) => {
            clearTimeout(timer);
            reject(err);
        });

        child.on('close', (code) => {
            clearTimeout(timer);
            if (timedOut) {
                return reject(new Error(`兼容预览转码超时 (${Math.round(timeoutMs / 1000)}s)`));
            }
            if (code !== 0) {
                const tail = stderrTail.trim().slice(-400);
                return reject(new Error(tail || `FFmpeg exited with code ${code}`));
            }
            resolve();
        });
    });
}

async function _runPreviewProxyTranscode(resolved, stat, opts = {}) {
    const prefix = opts.cachePrefix || 'compat';
    const maxEdge = opts.maxEdge || (prefix === 'fluid' ? 960 : 1280);
    const fps = opts.fps || 30;
    const gopSize = opts.gopSize || 15;
    const hash = crypto.createHash('sha256')
        .update(`${resolved}|${stat.size}|${stat.mtimeMs}|${fps}|${maxEdge}|${gopSize}|${prefix}-v2`)
        .digest('hex')
        .slice(0, 24);
    const cacheDir = _getCompatCacheDir(opts.cacheDir);
    fs.mkdirSync(cacheDir, { recursive: true });
    const proxyPath = path.join(cacheDir, `${prefix}_${hash}.mp4`);

    const emitUserProgress = (payload) => {
        const listeners = _inflightProgressListeners.get(hash);
        if (!listeners) return;
        for (const fn of listeners) {
            try { fn({ cachePrefix: prefix, ...payload }); } catch (_) {}
        }
    };
    if (typeof opts.onProgress === 'function') {
        let set = _inflightProgressListeners.get(hash);
        if (!set) {
            set = new Set();
            _inflightProgressListeners.set(hash, set);
        }
        set.add(opts.onProgress);
    }

    try {
        if (fs.existsSync(proxyPath) && fs.statSync(proxyPath).size > 0) {
            emitUserProgress({ phase: 'done', percent: 100, cached: true, encoder: 'cache' });
            _inflightProgressListeners.delete(hash);
            return { ok: true, cached: true, bypassed: false, encoder: 'cache', proxyPath, sourcePath: resolved };
        }
    } catch (_) {}

    if (_inflightCompatPreviews.has(hash)) {
        return _inflightCompatPreviews.get(hash);
    }

    let tmpPath = '';
    const work = (async () => {
        emitUserProgress({ phase: 'probing', percent: 0, encoder: '' });
        tmpPath = path.join(cacheDir, `${prefix}_${hash}.${process.pid}.tmp.mp4`);
        const ffmpeg = _getCommandPath('ffmpeg', opts.ffmpegPath);
        const videoStream = opts.videoStream || probePrimaryVideoStream(resolved, opts);
        const colorProfile = opts.colorProfile || classifyVideoColorProfile(videoStream);
        const audioInfo = opts.audioInfo || probeDecodableAudioStream(resolved, opts);
        const durationSec = _extractDurationSec(videoStream, audioInfo);
        const gpuEncoder = await detectBestPreviewGpuEncoder(ffmpeg, opts);

        let usedEncoder = 'libx264';
        let gpuSucceeded = false;

        if (gpuEncoder) {
            try {
                emitUserProgress({ phase: 'encoding', percent: 1, currentSec: 0, totalSec: Math.round(durationSec * 10) / 10, encoder: gpuEncoder.codec });
                const gpuBuild = buildCompatMp4TranscodeArgs(resolved, tmpPath, {
                    ...opts,
                    ffmpegPath: ffmpeg,
                    videoStream,
                    colorProfile,
                    audioInfo,
                    previewMode: true,
                    quiet: true,
                    progressPipe: true,
                    maxEdge,
                    fps,
                    gopSize,
                    hwaccel: 'auto',
                    videoEncoderArgs: gpuEncoder.encodeArgs,
                });
                await _execFfmpegWithProgress(ffmpeg, gpuBuild.args, {
                    durationSec,
                    encoder: gpuEncoder.codec,
                    onProgress: (p) => emitUserProgress(p),
                });
                if (fs.existsSync(tmpPath) && fs.statSync(tmpPath).size > 0) {
                    usedEncoder = gpuEncoder.codec;
                    gpuSucceeded = true;
                }
            } catch (_) {
                try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch (_e) {}
            }
        }

        if (!gpuSucceeded) {
            emitUserProgress({ phase: 'encoding', percent: 1, currentSec: 0, totalSec: Math.round(durationSec * 10) / 10, encoder: 'libx264' });
            const cpuBuild = buildCompatMp4TranscodeArgs(resolved, tmpPath, {
                ...opts,
                ffmpegPath: ffmpeg,
                videoStream,
                colorProfile,
                audioInfo,
                previewMode: true,
                quiet: true,
                progressPipe: true,
                maxEdge,
                fps,
                gopSize,
            });
            await _execFfmpegWithProgress(ffmpeg, cpuBuild.args, {
                durationSec,
                encoder: 'libx264',
                onProgress: (p) => emitUserProgress(p),
            });
            usedEncoder = 'libx264';
        }

        if (!fs.existsSync(tmpPath) || fs.statSync(tmpPath).size <= 0) {
            throw new Error('兼容预览生成结果为空');
        }
        try {
            if (fs.existsSync(proxyPath)) fs.unlinkSync(proxyPath);
        } catch (_) {}
        fs.renameSync(tmpPath, proxyPath);
        _pruneCompatCache(cacheDir);
        emitUserProgress({ phase: 'done', percent: 100, currentSec: Math.round(durationSec * 10) / 10, totalSec: Math.round(durationSec * 10) / 10, encoder: usedEncoder });
        return {
            ok: true,
            cached: false,
            bypassed: false,
            encoder: usedEncoder,
            proxyPath,
            sourcePath: resolved,
            colorReason: colorProfile?.reason || 'sdr-default',
            repairedAudio: Boolean(audioInfo?.hasUnsupportedAudio),
        };
    })().catch((err) => {
        try { if (tmpPath && fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch (_) {}
        emitUserProgress({ phase: 'error', percent: 0, reason: err.message || '兼容预览转码失败' });
        return {
            ok: false,
            errorCode: 'TRANSCODE_FAILED',
            reason: err.message || '兼容预览转码失败',
            sourcePath: resolved,
        };
    }).finally(() => {
        _inflightCompatPreviews.delete(hash);
        _inflightProgressListeners.delete(hash);
    });

    _inflightCompatPreviews.set(hash, work);
    return work;
}

function _validateVideoSourcePath(rawPath) {
    const resolved = resolveMediaFilePath(rawPath);
    if (!resolved) {
        return { ok: false, errorCode: 'EMPTY_PATH', reason: '视频路径为空' };
    }
    if (!fs.existsSync(resolved)) {
        return { ok: false, errorCode: 'NOT_FOUND', reason: `视频文件不存在: ${path.basename(resolved)}`, sourcePath: resolved };
    }
    const stat = fs.statSync(resolved);
    if (stat.isDirectory()) {
        return { ok: false, errorCode: 'IS_DIRECTORY', reason: '所选路径是文件夹而非视频文件，请选择具体视频或使用多视频模式', sourcePath: resolved };
    }
    const ext = path.extname(resolved).toLowerCase();
    if (!VIDEO_EXTS.has(ext)) {
        return { ok: false, errorCode: 'UNSUPPORTED_TYPE', reason: `不支持的视频扩展名: ${ext || '(无扩展名)'}`, sourcePath: resolved };
    }
    return { ok: true, resolved, stat, ext };
}

async function prepareCompatibleVideoPreview(rawPath, opts = {}) {
    const check = _validateVideoSourcePath(rawPath);
    if (!check.ok) return check;
    return _runPreviewProxyTranscode(check.resolved, check.stat, {
        ...opts,
        cachePrefix: 'compat',
        maxEdge: opts.maxEdge || 1280,
        fps: opts.fps || 30,
        gopSize: opts.gopSize || 15,
    });
}

async function prepareFluidVideoPreview(rawPath, opts = {}) {
    const check = _validateVideoSourcePath(rawPath);
    if (!check.ok) return check;
    const videoStream = opts.videoStream || probePrimaryVideoStream(check.resolved, opts);
    const decision = shouldGenerateFluidPreviewProxy(check.resolved, check.stat, videoStream, opts);
    if (!decision.needed) {
        return {
            ok: true,
            cached: false,
            bypassed: true,
            proxyPath: '',
            sourcePath: check.resolved,
            reason: decision.reason,
        };
    }
    const result = await _runPreviewProxyTranscode(check.resolved, check.stat, {
        ...opts,
        videoStream,
        cachePrefix: 'fluid',
        maxEdge: opts.maxEdge || 960,
        fps: opts.fps || 30,
        gopSize: opts.gopSize || 15,
    });
    return {
        ...result,
        triggerReason: decision.reason,
    };
}

module.exports = {
    VIDEO_EXTS,
    STANDARD_BT709_ENCODER_ARGS,
    resolveMediaFilePath,
    probeDecodableAudioStream,
    getAudioStreamFilterSelector,
    probePrimaryVideoStream,
    detectBestPreviewGpuEncoder,
    shouldGenerateFluidPreviewProxy,
    buildSdrBt709VideoFilter,
    buildCompatMp4TranscodeArgs,
    prepareCompatibleVideoPreview,
    prepareFluidVideoPreview,
};
