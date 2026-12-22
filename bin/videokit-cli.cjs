#!/usr/bin/env node
'use strict';

/**
 * VideoKit Headless CLI (videokit-cli)
 *
 * Pure Node.js + FFmpeg command-line interface for headless Linux/Windows/macOS
 * video rendering, validation, batch execution, and TTS synthesis.
 * Does NOT require X11 / Wayland / DISPLAY or Electron BrowserWindow.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const https = require('https');
const { spawn, spawnSync, execFileSync } = require('child_process');
const ReelsSubtitleProcessor = require('../src/reels-subtitle-processor.js');
const {
    REELS_BUILTIN_PRESETS,
    REELS_BUILTIN_OVERLAY_GROUP_PRESETS,
    REELS_BUILTIN_SCROLL_STYLE_PRESETS,
    REELS_PRESET_ID_MAP,
    REELS_OVERLAY_PRESET_ID_MAP,
    REELS_SCROLL_PRESET_ID_MAP,
    resolveBuiltinPreset,
} = require('../src/reels-presets-init.js');
const {
    INTRO_COUNTDOWN_PRESETS,
    INTRO_REVEAL_THEMES,
    INTRO_RING_THEMES,
    buildIntroPresetCatalog,
    resolveIntroOverlayConfig,
    getActiveIntroCountdownOverlay,
} = require('../src/reels-overlay.js');

const CANVAS_EXCLUSIVE_ANIMATIONS = new Set([
    'metronome',
    'flash_highlight',
    'char_bounce',
    'letter_jump',
    'zoom_typewriter',
    'line_focus',
    'floating',
    'bullet_reveal',
    'scatter_pop',
    'word_random_position',
    'box_wipe',
    'kinetic_glow_stack',
    'underline_sweep',
    'three_word_focus_stack',
    'rolling_rainbow_karaoke',
    'rolling_quill_karaoke',
    'rolling_word_escalator',
    'free_scatter_orbit',
    'feather_wipe',
    'speech_feather_wipe',
    'char_fade',
    'char_scale',
    'char_slide',
    'char_rotate',
    'char_wave',
    'char_glitch',
    'char_typewriter',
    'random_pop',
]);

const ASS_SUPPORTED_ANIMATIONS = new Set([
    'none',
    'fade',
    'slide_up',
    'slide_down',
    'slide_left',
    'slide_right',
    'pop',
    'typewriter',
    'blur_sharp',
    'holy_glow',
    'word_pop_random',
    'word_pop_random_pulse',
]);

const AI_DEPLOY_DEFAULT_WATERMARKS = Object.freeze({
    topRight: Object.freeze({
        type: 'text',
        text: 'AI-Generated (Audio & Visuals)',
        fontSize: 22,
        color: '#FFFFFF',
        textOpacity: 0.85,
        bgColor: '#000000',
        bgOpacity: 0.5,
        position: 'top-right',
        x: 0,
        y: 0,
        enabled: true,
    }),
    bottomRight: Object.freeze({
        type: 'text',
        text: 'videokit',
        fontSize: 20,
        color: '#FFFFFF',
        textOpacity: 1.0,
        bgColor: '#000000',
        bgOpacity: 0.5,
        position: 'bottom-right',
        x: 0,
        y: 0,
        enabled: true,
    }),
    elevenLabs: Object.freeze({
        type: 'text',
        text: 'elevenlabs.io',
        fontSize: 20,
        color: '#FFFFFF',
        textOpacity: 1.0,
        bgColor: '#000000',
        bgOpacity: 0.5,
        position: 'bottom-left',
        x: 0,
        y: 0,
        enabled: true,
    }),
});

const ELEVENLABS_DETECT_RE = /(?:eleven\s*[_-]?labs|11\s*[_-]?labs|elevenlabs\.io|11\.ai)/i;

function detectUsesElevenLabsAudio(task = {}, cliArgs = {}, resolvedAudioPath = '') {
    if (cliArgs && cliArgs.elevenlabs === true) return true;
    if (cliArgs && ELEVENLABS_DETECT_RE.test(String(cliArgs.voiceProvider || ''))) return true;
    if (task.elevenlabs === true || task.useElevenLabs === true || task.uses_elevenlabs === true) return true;

    const candidates = [
        task.voiceProvider,
        task.voice_provider,
        task.ttsProvider,
        task.tts_provider,
        task.audioSource,
        task.audio_source,
        task.voiceSource,
        task.voice_source,
        task.audioName,
        task.audio_name,
        task.audioUrl,
        task.audio_url,
        task._aiDirectorMeta && task._aiDirectorMeta.voiceProvider,
        task._aiDirectorMeta && task._aiDirectorMeta.voiceLabel,
        resolvedAudioPath,
        task.audioPath,
        task.audio,
    ];
    return candidates.some(val => typeof val === 'string' && val.trim() && ELEVENLABS_DETECT_RE.test(val));
}

function resolveTaskWatermarks(task = {}, cliArgs = {}, extra = {}) {
    const audioPath = extra.audioPath || task.audioPath || '';
    const subtitle = extra.subtitle || task.subtitle || {};
    const usesElevenLabs = detectUsesElevenLabsAudio(task, cliArgs, audioPath);

    const optOut = Boolean(
        (cliArgs && cliArgs.noDefaultWatermarks === true) ||
        task.noDefaultWatermarks === true ||
        task.no_default_watermarks === true ||
        task.useDefaultWatermarks === false
    );
    const forceDefaults = Boolean(
        (cliArgs && cliArgs.defaultWatermarks === true) ||
        task.useDefaultWatermarks === true
    );
    const hasExplicitWatermarksProp = Array.isArray(task.watermarks);
    const isProjectTask = Boolean(
        task.fromProject === true ||
        task.preserveProjectWatermarks === true ||
        extra.isProjectTemplate === true ||
        (typeof task.projectSource === 'string' && task.projectSource.trim())
    );
    const explicitEmpty = hasExplicitWatermarksProp && task.watermarks.length === 0;
    const suppressAutoDefaults = optOut || explicitEmpty || (!forceDefaults && (isProjectTask || hasExplicitWatermarksProp));

    const list = hasExplicitWatermarksProp
        ? task.watermarks.filter(w => w && typeof w === 'object').map(w => ({ ...w, enabled: w.enabled !== false }))
        : [];

    if (!suppressAutoDefaults) {
        const hasCreditTopRight = Boolean(
            typeof subtitle.credit === 'string' &&
            subtitle.credit.trim() &&
            String(subtitle.credit_position || 'top-right').toLowerCase() === 'top-right'
        );
        const hasAiGen = list.some(w =>
            w.type !== 'image' && /ai[\s-]*generated/i.test(String(w.text || ''))
        );
        if (!hasCreditTopRight && !hasAiGen) {
            list.push({ ...AI_DEPLOY_DEFAULT_WATERMARKS.topRight });
        }

        const hasVideokit = list.some(w =>
            w.type !== 'image' && String(w.text || '').trim().toLowerCase() === 'videokit'
        );
        if (!hasVideokit) {
            list.push({ ...AI_DEPLOY_DEFAULT_WATERMARKS.bottomRight });
        }

        const hasElevenLabsWm = list.some(w =>
            w.type !== 'image' && /(?:elevenlabs|11\.ai)/i.test(String(w.text || ''))
        );
        if (usesElevenLabs && !hasElevenLabsWm) {
            list.push({ ...AI_DEPLOY_DEFAULT_WATERMARKS.elevenLabs });
        }
    }

    const summary = list
        .filter(w => w.enabled !== false && w.type !== 'image' && String(w.text || '').trim())
        .map(w => `${String(w.text).trim()} [${w.position || 'top-right'}]`);

    return { watermarks: list, usesElevenLabs, summary };
}

const EXIT_CODES = {
    OK: 0,
    GENERAL_ERROR: 1,
    VALIDATION_ERROR: 2,
    RESOURCE_NOT_FOUND: 3,
    RENDER_ERROR: 4,
    API_KEY_MISSING: 5,
};

class CLIError extends Error {
    constructor(code, message, exitCode = EXIT_CODES.GENERAL_ERROR, taskId = null) {
        super(message);
        this.name = 'CLIError';
        this.code = code;
        this.exitCode = exitCode;
        this.taskId = taskId;
    }
}

function getPackageVersion() {
    try {
        const pkgPath = path.resolve(__dirname, '..', 'package.json');
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
        return pkg.version || '4.5.9';
    } catch {
        return '4.5.9';
    }
}

function emitStdoutJson(obj) {
    process.stdout.write(JSON.stringify(obj) + '\n');
}

function emitStderrJson(obj) {
    process.stderr.write(JSON.stringify(obj) + '\n');
}

function logStderr(msg) {
    process.stderr.write(`${msg}\n`);
}

function printHelp() {
    const version = getPackageVersion();
    const helpText = `videokit-cli v${version} — Headless CLI for VideoKit Reels rendering & validation

Usage:
  videokit-cli reels --task <task.json> [--output <out.mp4>] [options]
  videokit-cli reels --batch <tasks-dir-or-manifest.json> [--output-dir <dir>] [options]
  videokit-cli table-init --project <project.json|url> [--dir <materials> | --videos <dir> --audios <dir> --srts <dir>] [--out batch.csv]
  videokit-cli project-batch --project <project.json|url> [--table <batch.csv> | --dir <materials>] [--output-dir <dir>] [--render]
  videokit-cli cloud-pull --url <hub-or-drive-url> [--out-dir <dir>] [--download-all]
  videokit-cli validate --task <task.json>
  videokit-cli tts --task <tts-task.json> [--config <config.json>]
  videokit-cli presets
  videokit-cli doctor [--json]
  videokit-cli update [--check] [--beta] [--stash] [--json] [--branch <name>]
  videokit-cli --version
  videokit-cli --help

Options:
  --task <file>              Single task JSON file path
  --batch <dir-or-file>      Batch task directory or batch manifest JSON file
  --output, -o <file>        Single task output MP4 path (overrides task.output)
  --output-dir <dir>         Output directory for tasks (default: ./out)
  --config <file>            Config JSON path (default: ~/.config/videokit/config.json)
  --quality <high|medium|low> Render quality preset (default: medium)
  --crf <10..38>             Explicit H.264/NVENC CRF/CQ quality override (e.g. 24 smaller file, 18 higher quality)
  --video-bitrate <rate>     Target video bitrate (e.g. 2500k, 3M); overrides CRF when set
  --audio-bitrate <rate>     AAC audio bitrate (default: 192k, e.g. 128k)
  --vcodec <auto|h264_nvenc|libx264> Video encoder; 'auto' probes NVIDIA NVENC and falls back to libx264
  --preset <name>            Encoder preset (e.g. p4 for h264_nvenc, veryfast for libx264)
  --use-gpu / --no-gpu       Enable or disable automatic GPU hardware encoder detection
  --no-voice-duration <sec>  Duration in seconds when task has no voice audio (short backgrounds loop)
  --engine <auto|ass|wysiwyg> Rendering engine (default: auto)
  --allow-ass-fallback       Allow explicit fallback to ASS engine (with warning) if Electron WYSIWYG worker is unavailable/fails
  --intro <presetId>         Opener preset ID (e.g. cardinal_snow_pine, flag_usa_wave) or 'none'
  --voice-provider <name>    Voice provider hint (e.g. 'elevenlabs' auto-adds elevenlabs.io attribution)
  --elevenlabs               Force-add 'elevenlabs.io' (bottom-left) attribution watermark
  --default-watermarks       Force-add default AI deployment watermarks even in project template mode
  --no-default-watermarks    Disable automatic AI deployment corner signatures

Default AI Deployment Signatures (applied on standalone AI tasks; project mode uses project watermarks unless --default-watermarks):
  - Top-right:    AI-Generated (Audio & Visuals)
  - Bottom-right: videokit
  - Bottom-left:  elevenlabs.io (auto-added when ElevenLabs voice is used / detected)
  --dry-run                  Validate task and print ffmpeg command without rendering
  --overwrite                Overwrite existing output file
  --skip-existing            Skip tasks whose output file already exists
  --fail-fast                Stop batch execution immediately on first task failure
  --timeout <sec>            Per-task render timeout in seconds (default: 600)
  --quiet, -q                Suppress progress JSON lines on stdout
  --keep-temp                Keep temporary .ass and working directory for debugging
  --jobs <N>                 Parallel worker count in batch mode (default: 1)
  --project <file|url>       Template project JSON (.json/.vktpl) or Google Drive/Cloud URL
  --table <file>             Batch table (.csv/.tsv/.json) mapping replacement media & copy per row
  --dir <dir>                Material root directory (auto-discovers videos/audios/srts/txts/bgm)
  --videos <dir>             Video material directory (also supports subfolders as clip pools)
  --audios <dir>             Audio/voice material directory
  --srts <dir>               Subtitle (.srt) directory
  --txts <dir>               Transcript/script (.txt) directory
  --bgm <file>               Override BGM audio file path across the cloned project batch
  --bgm-dir <dir>            BGM audio directory for cycling tracks during table-init
  --out <file>               Output CSV file path for table-init (default: batch.csv)
  --tasks-dir <dir>          Directory to write generated task_*.json + manifest.json
  --tab <name|index>         Select tab inside multi-tab project JSON (1-based index or name)
  --sample-row <index>       Default 1-based template row index inside the tab
  --fallback-font <family>   Append fallback font family (e.g. Arimo) for headless Linux renders
  --render                   Render all generated batch tasks immediately after building
  --template-only            Generate fillable batch CSV rows from project without scanning disk
  --no-reuse-videos          Do not loop/reuse video files when audio count exceeds video count
  --strict-paths             Fail if inherited template secondary paths (like old bgm) are missing
  --url <url>                Cloud Hub Worker URL or Google Drive folder/file URL for cloud-pull
  --token <secret>           Optional Cloud Hub Bearer token
  --title <text>             Filter cloud-pull projects by title substring
  --date <YYYY-MM-DD>        Filter cloud-pull projects by date
  --download-all             Download all listed daily projects in cloud-pull
  --check                    Check for updates without modifying files (update subcommand)
  --beta                     Include beta prereleases when checking updates
  --stash                    Auto-stash uncommitted local changes before git pull
  --json                     Output machine-readable JSON (update subcommand)
  --branch <name>            Git branch to pull when updating (default: current or main)

Exit Codes:
  0  Success
  1  General runtime error
  2  Invalid CLI arguments or task JSON validation error
  3  Missing input media file, font, or ffmpeg/ffprobe binary
  4  FFmpeg render failure or render timeout
  5  Missing required API key (TTS / transcription)
`;
    process.stdout.write(helpText);
}

/**
 * Parse CLI arguments
 */
function parseArgs(argv) {
    const args = {
        subcommand: null,
        task: null,
        batch: null,
        output: null,
        outputDir: null,
        config: null,
        quality: null,
        crf: null,
        videoBitrate: null,
        audioBitrate: null,
        vcodec: null,
        preset: null,
        useGpu: null,
        noVoiceDuration: null,
        engine: null,
        allowAssFallback: false,
        intro: null,
        voiceProvider: null,
        elevenlabs: false,
        defaultWatermarks: false,
        noDefaultWatermarks: false,
        width: null,
        height: null,
        fps: null,
        dryRun: false,
        overwrite: false,
        skipExisting: false,
        failFast: false,
        timeout: 600,
        quiet: false,
        keepTemp: false,
        jobs: 1,
        check: false,
        beta: false,
        stash: false,
        json: false,
        branch: null,
        project: null,
        table: null,
        dir: null,
        videosDir: null,
        audiosDir: null,
        srtsDir: null,
        txtsDir: null,
        bgm: null,
        bgmDir: null,
        out: null,
        tasksDir: null,
        tab: null,
        sampleRow: null,
        fallbackFont: null,
        render: false,
        templateOnly: false,
        reuseVideos: true,
        strictPaths: false,
        url: null,
        token: null,
        title: null,
        date: null,
        downloadAll: false,
        version: false,
        help: false,
    };

    const positional = [];
    for (let i = 0; i < argv.length; i++) {
        const token = argv[i];
        if (token === '--headless') {
            continue;
        }
        if (token === '--version' || token === '-v') {
            args.version = true;
            continue;
        }
        if (token === '--help' || token === '-h') {
            args.help = true;
            continue;
        }
        if (token === '--dry-run') {
            args.dryRun = true;
            continue;
        }
        if (token === '--overwrite') {
            args.overwrite = true;
            continue;
        }
        if (token === '--skip-existing') {
            args.skipExisting = true;
            continue;
        }
        if (token === '--fail-fast') {
            args.failFast = true;
            continue;
        }
        if (token === '--quiet' || token === '-q') {
            args.quiet = true;
            continue;
        }
        if (token === '--keep-temp') {
            args.keepTemp = true;
            continue;
        }
        if (token === '--check') {
            args.check = true;
            continue;
        }
        if (token === '--beta') {
            args.beta = true;
            continue;
        }
        if (token === '--stash') {
            args.stash = true;
            continue;
        }
        if (token === '--json') {
            args.json = true;
            continue;
        }
        if (token === '--elevenlabs') {
            args.elevenlabs = true;
            continue;
        }
        if (token === '--default-watermarks') {
            args.defaultWatermarks = true;
            continue;
        }
        if (token === '--no-default-watermarks') {
            args.noDefaultWatermarks = true;
            continue;
        }
        if (token === '--allow-ass-fallback') {
            args.allowAssFallback = true;
            continue;
        }
        if (token === '--render') {
            args.render = true;
            continue;
        }
        if (token === '--template-only') {
            args.templateOnly = true;
            continue;
        }
        if (token === '--no-reuse-videos') {
            args.reuseVideos = false;
            continue;
        }
        if (token === '--strict-paths') {
            args.strictPaths = true;
            continue;
        }
        if (token === '--download-all') {
            args.downloadAll = true;
            continue;
        }

        const readValue = (flagName) => {
            if (i + 1 >= argv.length) {
                throw new CLIError('INVALID_ARGS', `Missing value for ${flagName}`, EXIT_CODES.VALIDATION_ERROR);
            }
            return argv[++i];
        };

        if (token === '--task') {
            args.task = readValue('--task');
        } else if (token.startsWith('--task=')) {
            args.task = token.slice('--task='.length);
        } else if (token === '--batch') {
            args.batch = readValue('--batch');
        } else if (token.startsWith('--batch=')) {
            args.batch = token.slice('--batch='.length);
        } else if (token === '--output' || token === '-o') {
            args.output = readValue(token);
        } else if (token.startsWith('--output=')) {
            args.output = token.slice('--output='.length);
        } else if (token === '--output-dir') {
            args.outputDir = readValue('--output-dir');
        } else if (token.startsWith('--output-dir=')) {
            args.outputDir = token.slice('--output-dir='.length);
        } else if (token === '--config') {
            args.config = readValue('--config');
        } else if (token.startsWith('--config=')) {
            args.config = token.slice('--config='.length);
        } else if (token === '--quality') {
            args.quality = readValue('--quality');
        } else if (token.startsWith('--quality=')) {
            args.quality = token.slice('--quality='.length);
        } else if (token === '--crf') {
            args.crf = readValue('--crf');
        } else if (token.startsWith('--crf=')) {
            args.crf = token.slice('--crf='.length);
        } else if (token === '--video-bitrate') {
            args.videoBitrate = readValue('--video-bitrate');
        } else if (token.startsWith('--video-bitrate=')) {
            args.videoBitrate = token.slice('--video-bitrate='.length);
        } else if (token === '--audio-bitrate') {
            args.audioBitrate = readValue('--audio-bitrate');
        } else if (token.startsWith('--audio-bitrate=')) {
            args.audioBitrate = token.slice('--audio-bitrate='.length);
        } else if (token === '--vcodec') {
            args.vcodec = readValue('--vcodec');
        } else if (token.startsWith('--vcodec=')) {
            args.vcodec = token.slice('--vcodec='.length);
        } else if (token === '--preset') {
            args.preset = readValue('--preset');
        } else if (token.startsWith('--preset=')) {
            args.preset = token.slice('--preset='.length);
        } else if (token === '--use-gpu') {
            args.useGpu = true;
        } else if (token === '--no-gpu') {
            args.useGpu = false;
        } else if (token === '--no-voice-duration') {
            const val = Number(readValue('--no-voice-duration'));
            if (!Number.isFinite(val) || val < 0) {
                throw new CLIError('INVALID_ARGS', `Invalid --no-voice-duration value: ${val}`, EXIT_CODES.VALIDATION_ERROR);
            }
            args.noVoiceDuration = val;
        } else if (token.startsWith('--no-voice-duration=')) {
            const val = Number(token.slice('--no-voice-duration='.length));
            if (!Number.isFinite(val) || val < 0) {
                throw new CLIError('INVALID_ARGS', `Invalid --no-voice-duration value: ${val}`, EXIT_CODES.VALIDATION_ERROR);
            }
            args.noVoiceDuration = val;
        } else if (token === '--engine') {
            args.engine = readValue('--engine');
        } else if (token.startsWith('--engine=')) {
            args.engine = token.slice('--engine='.length);
        } else if (token === '--intro') {
            args.intro = readValue('--intro');
        } else if (token.startsWith('--intro=')) {
            args.intro = token.slice('--intro='.length);
        } else if (token === '--voice-provider') {
            args.voiceProvider = readValue('--voice-provider');
        } else if (token.startsWith('--voice-provider=')) {
            args.voiceProvider = token.slice('--voice-provider='.length);
        } else if (token === '--width') {
            args.width = Number(readValue('--width'));
        } else if (token.startsWith('--width=')) {
            args.width = Number(token.slice('--width='.length));
        } else if (token === '--height') {
            args.height = Number(readValue('--height'));
        } else if (token.startsWith('--height=')) {
            args.height = Number(token.slice('--height='.length));
        } else if (token === '--fps') {
            args.fps = Number(readValue('--fps'));
        } else if (token.startsWith('--fps=')) {
            args.fps = Number(token.slice('--fps='.length));
        } else if (token === '--timeout') {
            const val = Number(readValue('--timeout'));
            if (!Number.isFinite(val) || val <= 0) {
                throw new CLIError('INVALID_ARGS', `Invalid --timeout value: ${val}`, EXIT_CODES.VALIDATION_ERROR);
            }
            args.timeout = val;
        } else if (token.startsWith('--timeout=')) {
            const val = Number(token.slice('--timeout='.length));
            if (!Number.isFinite(val) || val <= 0) {
                throw new CLIError('INVALID_ARGS', `Invalid --timeout value: ${val}`, EXIT_CODES.VALIDATION_ERROR);
            }
            args.timeout = val;
        } else if (token === '--jobs') {
            const val = parseInt(readValue('--jobs'), 10);
            if (!Number.isFinite(val) || val < 1) {
                throw new CLIError('INVALID_ARGS', `Invalid --jobs value: ${val}`, EXIT_CODES.VALIDATION_ERROR);
            }
            args.jobs = val;
        } else if (token.startsWith('--jobs=')) {
            const val = parseInt(token.slice('--jobs='.length), 10);
            if (!Number.isFinite(val) || val < 1) {
                throw new CLIError('INVALID_ARGS', `Invalid --jobs value: ${val}`, EXIT_CODES.VALIDATION_ERROR);
            }
            args.jobs = val;
        } else if (token === '--branch') {
            args.branch = readValue('--branch');
        } else if (token.startsWith('--branch=')) {
            args.branch = token.slice('--branch='.length);
        } else if (token === '--project') {
            args.project = readValue('--project');
        } else if (token.startsWith('--project=')) {
            args.project = token.slice('--project='.length);
        } else if (token === '--table') {
            args.table = readValue('--table');
        } else if (token.startsWith('--table=')) {
            args.table = token.slice('--table='.length);
        } else if (token === '--dir') {
            args.dir = readValue('--dir');
        } else if (token.startsWith('--dir=')) {
            args.dir = token.slice('--dir='.length);
        } else if (token === '--videos') {
            args.videosDir = readValue('--videos');
        } else if (token.startsWith('--videos=')) {
            args.videosDir = token.slice('--videos='.length);
        } else if (token === '--audios') {
            args.audiosDir = readValue('--audios');
        } else if (token.startsWith('--audios=')) {
            args.audiosDir = token.slice('--audios='.length);
        } else if (token === '--srts') {
            args.srtsDir = readValue('--srts');
        } else if (token.startsWith('--srts=')) {
            args.srtsDir = token.slice('--srts='.length);
        } else if (token === '--txts') {
            args.txtsDir = readValue('--txts');
        } else if (token.startsWith('--txts=')) {
            args.txtsDir = token.slice('--txts='.length);
        } else if (token === '--bgm') {
            args.bgm = readValue('--bgm');
        } else if (token.startsWith('--bgm=')) {
            args.bgm = token.slice('--bgm='.length);
        } else if (token === '--bgm-dir') {
            args.bgmDir = readValue('--bgm-dir');
        } else if (token.startsWith('--bgm-dir=')) {
            args.bgmDir = token.slice('--bgm-dir='.length);
        } else if (token === '--out') {
            args.out = readValue('--out');
        } else if (token.startsWith('--out=')) {
            args.out = token.slice('--out='.length);
        } else if (token === '--tasks-dir') {
            args.tasksDir = readValue('--tasks-dir');
        } else if (token.startsWith('--tasks-dir=')) {
            args.tasksDir = token.slice('--tasks-dir='.length);
        } else if (token === '--tab') {
            args.tab = readValue('--tab');
        } else if (token.startsWith('--tab=')) {
            args.tab = token.slice('--tab='.length);
        } else if (token === '--sample-row') {
            args.sampleRow = Number(readValue('--sample-row'));
        } else if (token.startsWith('--sample-row=')) {
            args.sampleRow = Number(token.slice('--sample-row='.length));
        } else if (token === '--fallback-font') {
            args.fallbackFont = readValue('--fallback-font');
        } else if (token.startsWith('--fallback-font=')) {
            args.fallbackFont = token.slice('--fallback-font='.length);
        } else if (token === '--url') {
            args.url = readValue('--url');
        } else if (token.startsWith('--url=')) {
            args.url = token.slice('--url='.length);
        } else if (token === '--token') {
            args.token = readValue('--token');
        } else if (token.startsWith('--token=')) {
            args.token = token.slice('--token='.length);
        } else if (token === '--title') {
            args.title = readValue('--title');
        } else if (token.startsWith('--title=')) {
            args.title = token.slice('--title='.length);
        } else if (token === '--date') {
            args.date = readValue('--date');
        } else if (token.startsWith('--date=')) {
            args.date = token.slice('--date='.length);
        } else if (token.startsWith('-')) {
            throw new CLIError('INVALID_ARGS', `Unknown option: ${token}`, EXIT_CODES.VALIDATION_ERROR);
        } else {
            positional.push(token);
        }
    }

    if (positional.length > 0) {
        if (positional[0] === 'wysiwyg') {
            args.subcommand = 'reels';
            if (!args.engine) args.engine = 'wysiwyg';
        } else {
            args.subcommand = positional[0];
        }
    }

    return args;
}

/**
 * Locate ffmpeg & ffprobe binaries
 */
function resolveFFmpegBinaries(taskId = null) {
    const isWin = process.platform === 'win32';
    const exeSuffix = isWin ? '.exe' : '';
    const platformFolder = isWin ? 'windows' : (process.platform === 'darwin' ? 'darwin' : 'linux');
    const repoRoot = path.resolve(__dirname, '..');

    const candidateDirs = [
        path.join(repoRoot, 'vendor', platformFolder, 'ffmpeg', 'bin'),
        path.join(repoRoot, 'vendor', platformFolder, 'ffmpeg'),
        path.join(repoRoot, 'vendor', 'ffmpeg', 'bin'),
        path.join(repoRoot, 'vendor', 'ffmpeg'),
        process.resourcesPath ? path.join(process.resourcesPath, 'vendor', 'ffmpeg', 'bin') : null,
        process.resourcesPath ? path.join(process.resourcesPath, 'vendor', 'ffmpeg') : null,
        path.join(repoRoot, '..', 'vendor', 'ffmpeg', 'bin'),
        path.join(repoRoot, '..', 'vendor', 'ffmpeg'),
        (isWin && process.env.LOCALAPPDATA)
            ? path.join(process.env.LOCALAPPDATA, 'Programs', 'videokit', 'resources', 'vendor', 'ffmpeg', 'bin')
            : null,
        (isWin && process.env.LOCALAPPDATA)
            ? path.join(process.env.LOCALAPPDATA, 'Programs', 'videokit', 'resources', 'vendor', 'ffmpeg')
            : null,
    ].filter(Boolean);

    function findBinary(envVar, baseName) {
        if (process.env[envVar] && fs.existsSync(process.env[envVar])) {
            return process.env[envVar];
        }
        for (const dir of candidateDirs) {
            const full = path.join(dir, `${baseName}${exeSuffix}`);
            if (fs.existsSync(full)) {
                return full;
            }
        }
        const probe = spawnSync(`${baseName}${exeSuffix}`, ['-version'], {
            stdio: 'ignore',
            timeout: 5000,
            windowsHide: true,
        });
        if (!probe.error && probe.status === 0) {
            return `${baseName}${exeSuffix}`;
        }
        throw new CLIError(
            'FFMPEG_NOT_FOUND',
            `Required binary '${baseName}' was not found in vendor directories or system PATH`,
            EXIT_CODES.RESOURCE_NOT_FOUND,
            taskId
        );
    }

    return {
        ffmpeg: findBinary('FFMPEG_PATH', 'ffmpeg'),
        ffprobe: findBinary('FFPROBE_PATH', 'ffprobe'),
    };
}

/**
 * Probe media file duration (seconds) using ffprobe
 */
const _cliGpuProbeCache = new Map();

/**
 * Perform a real 1-frame lavfi encode probe for h264_nvenc so cloud Linux containers
 * with NVENC compiled into FFmpeg but without a working NVIDIA driver/GPU cleanly fall back to libx264.
 */
function probeCliHardwareEncoder(ffmpegBin, codec = 'h264_nvenc') {
    if (!ffmpegBin) return false;
    const cacheKey = `${ffmpegBin}::${codec}`;
    if (_cliGpuProbeCache.has(cacheKey)) return _cliGpuProbeCache.get(cacheKey);
    let ok = false;
    try {
        const res = spawnSync(
            ffmpegBin,
            [
                '-hide_banner',
                '-loglevel', 'error',
                '-f', 'lavfi',
                '-i', 'color=c=black:s=256x256:d=0.1',
                '-frames:v', '1',
                '-c:v', codec,
                '-pix_fmt', 'yuv420p',
                '-f', 'null',
                '-',
            ],
            { stdio: 'ignore', timeout: 5000, windowsHide: true }
        );
        ok = !res.error && res.status === 0;
    } catch (_) {
        ok = false;
    }
    _cliGpuProbeCache.set(cacheKey, ok);
    return ok;
}

function parseCliCrf(rawVal, taskId = null) {
    if (rawVal === undefined || rawVal === null || rawVal === '') return null;
    const num = Number(rawVal);
    if (!Number.isFinite(num) || num < 10 || num > 38) {
        throw new CLIError('INVALID_ARGS', `Invalid --crf value '${rawVal}'; expected integer between 10 and 38`, EXIT_CODES.VALIDATION_ERROR, taskId);
    }
    return Math.round(num);
}

function parseCliVideoBitrate(rawVal, taskId = null) {
    if (rawVal === undefined || rawVal === null || rawVal === '') return null;
    const s = String(rawVal).trim().toLowerCase();
    if (!s) return null;
    let mbps = NaN;
    if (/^\d+(?:\.\d+)?m(?:bps)?$/.test(s)) {
        mbps = parseFloat(s);
    } else if (/^\d+(?:\.\d+)?k(?:bps)?$/.test(s)) {
        mbps = parseFloat(s) / 1000;
    } else if (/^\d+(?:\.\d+)?$/.test(s)) {
        const n = parseFloat(s);
        mbps = n > 50 ? n / 1000 : n;
    }
    if (!Number.isFinite(mbps) || mbps < 0.2 || mbps > 50) {
        throw new CLIError('INVALID_ARGS', `Invalid --video-bitrate value '${rawVal}'; e.g. 2500k, 3M`, EXIT_CODES.VALIDATION_ERROR, taskId);
    }
    const cleanMbps = Math.round(mbps * 1000) / 1000;
    const maxMbps = Math.min(50, Math.round(cleanMbps * 1.4 * 1000) / 1000);
    const bufMbps = Math.min(100, Math.round(cleanMbps * 2 * 1000) / 1000);
    const fmt = (val) => (val >= 1 ? `${Math.round(val * 100) / 100}M` : `${Math.round(val * 1000)}k`);
    return {
        mbps: cleanMbps,
        maxrateMbps: maxMbps,
        ffmpegRate: fmt(cleanMbps),
        maxrate: fmt(maxMbps),
        bufsize: fmt(bufMbps),
    };
}

function parseCliAudioBitrate(rawVal, taskId = null) {
    if (rawVal === undefined || rawVal === null || rawVal === '') return null;
    const s = String(rawVal).trim().toLowerCase();
    if (!s) return null;
    let kbps = NaN;
    if (/^\d+(?:\.\d+)?k(?:bps)?$/.test(s)) {
        kbps = parseFloat(s);
    } else if (/^\d+(?:\.\d+)?m(?:bps)?$/.test(s)) {
        kbps = parseFloat(s) * 1000;
    } else if (/^\d+(?:\.\d+)?$/.test(s)) {
        const n = parseFloat(s);
        kbps = n >= 1000 ? n / 1000 : n;
    }
    if (!Number.isFinite(kbps) || kbps < 32 || kbps > 512) {
        throw new CLIError('INVALID_ARGS', `Invalid --audio-bitrate value '${rawVal}'; e.g. 128k, 192k`, EXIT_CODES.VALIDATION_ERROR, taskId);
    }
    return `${Math.round(kbps)}k`;
}

function resolveCliVideoEncoder(plan, cliArgs = {}, options = {}) {
    const qualityMap = {
        high: { crf: '15', preset: 'slow' },
        medium: { crf: '18', preset: 'medium' },
        low: { crf: '23', preset: 'fast' },
    };
    const q = qualityMap[plan.quality] || qualityMap.medium;
    const explicitCrf = parseCliCrf(cliArgs.crf !== null && cliArgs.crf !== undefined ? cliArgs.crf : plan.crf, plan.taskId);
    const effectiveCrf = explicitCrf !== null ? String(explicitCrf) : q.crf;
    const videoBitrateSpec = parseCliVideoBitrate(
        cliArgs.videoBitrate !== null && cliArgs.videoBitrate !== undefined ? cliArgs.videoBitrate : plan.videoBitrate,
        plan.taskId
    );
    const effectiveAudioBitrate = parseCliAudioBitrate(
        cliArgs.audioBitrate !== null && cliArgs.audioBitrate !== undefined ? cliArgs.audioBitrate : plan.audioBitrate,
        plan.taskId
    ) || '192k';

    const probeFn = typeof options.probeFn === 'function' ? options.probeFn : probeCliHardwareEncoder;
    const rawVcodec = String(
        cliArgs.vcodec
        || plan.vcodec
        || (cliArgs.useGpu === true || process.env.VIDEOKIT_AUTO_GPU === '1' ? 'auto' : '')
    ).trim().toLowerCase();
    const rawPreset = String(cliArgs.preset || plan.encoderPreset || '').trim();
    const isNvencPreset = /^p[1-7]$/i.test(rawPreset);
    const cpuPresetWhenFallback = (!isNvencPreset && rawPreset) ? rawPreset : 'veryfast';

    const buildCpuRateArgs = () => (videoBitrateSpec
        ? ['-b:v', videoBitrateSpec.ffmpegRate, '-maxrate', videoBitrateSpec.maxrate, '-bufsize', videoBitrateSpec.bufsize]
        : ['-crf', effectiveCrf]);
    const buildNvencRateArgs = () => (videoBitrateSpec
        ? ['-rc', 'vbr', '-b:v', videoBitrateSpec.ffmpegRate, '-maxrate', videoBitrateSpec.maxrate, '-bufsize', videoBitrateSpec.bufsize]
        : ['-rc', 'vbr', '-cq', String(effectiveCrf), '-b:v', '0']);
    const rateMeta = {
        crf: effectiveCrf,
        ...(videoBitrateSpec ? { videoBitrateMbps: videoBitrateSpec.mbps, maxBitrateMbps: videoBitrateSpec.maxrateMbps, videoBitrate: videoBitrateSpec.ffmpegRate } : {}),
        audioBitrate: effectiveAudioBitrate,
    };

    if (cliArgs.useGpu === false || rawVcodec === 'libx264' || rawVcodec === 'cpu') {
        const cpuPreset = (!isNvencPreset && rawPreset) ? rawPreset : q.preset;
        return {
            vcodec: 'libx264',
            preset: cpuPreset,
            ...rateMeta,
            useGPU: false,
            encoderArgs: ['-c:v', 'libx264', '-preset', cpuPreset, ...buildCpuRateArgs()],
        };
    }

    if (rawVcodec === 'h264_nvenc' || rawVcodec === 'nvenc' || rawVcodec === 'auto') {
        const nvencOk = probeFn(plan.binaries?.ffmpeg, 'h264_nvenc');
        if (nvencOk) {
            const nvPreset = isNvencPreset ? rawPreset.toLowerCase() : 'p4';
            return {
                vcodec: 'h264_nvenc',
                preset: nvPreset,
                nvencPreset: nvPreset,
                cpuFallbackPreset: cpuPresetWhenFallback,
                ...rateMeta,
                useGPU: true,
                encoderArgs: ['-c:v', 'h264_nvenc', '-preset', nvPreset, ...buildNvencRateArgs()],
            };
        }
        return {
            vcodec: 'libx264',
            preset: cpuPresetWhenFallback,
            ...rateMeta,
            useGPU: false,
            gpuFallbackFrom: rawVcodec,
            encoderArgs: ['-c:v', 'libx264', '-preset', cpuPresetWhenFallback, ...buildCpuRateArgs()],
        };
    }

    const legacyPreset = (!isNvencPreset && rawPreset) ? rawPreset : q.preset;
    return {
        vcodec: 'libx264',
        preset: legacyPreset,
        ...rateMeta,
        useGPU: false,
        encoderArgs: ['-c:v', 'libx264', '-preset', legacyPreset, ...buildCpuRateArgs()],
    };
}

function probeMediaDuration(ffprobeBin, filePath) {
    const res = spawnSync(
        ffprobeBin,
        [
            '-v', 'error',
            '-show_entries', 'format=duration',
            '-of', 'default=noprint_wrappers=1:nokey=1',
            filePath,
        ],
        { encoding: 'utf-8', timeout: 15000, windowsHide: true }
    );
    if (!res.error && res.status === 0) {
        const val = parseFloat(String(res.stdout || '').trim());
        if (Number.isFinite(val) && val > 0) return val;
    }
    const streamRes = spawnSync(
        ffprobeBin,
        [
            '-v', 'error',
            '-show_entries', 'stream=duration',
            '-of', 'default=noprint_wrappers=1:nokey=1',
            filePath,
        ],
        { encoding: 'utf-8', timeout: 15000, windowsHide: true }
    );
    if (!streamRes.error && streamRes.status === 0) {
        const lines = String(streamRes.stdout || '').trim().split(/\r?\n/);
        for (const line of lines) {
            const val = parseFloat(line.trim());
            if (Number.isFinite(val) && val > 0) return val;
        }
    }
    return 0;
}

/**
 * Recursively collect all font files (.ttf, .otf, .ttc) in a directory
 */
function collectFontFiles(dir, out = []) {
    if (!dir || !fs.existsSync(dir)) return out;
    let entries = [];
    try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
        return out;
    }
    for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            collectFontFiles(fullPath, out);
        } else if (/\.(ttf|otf|ttc)$/i.test(entry.name)) {
            out.push(fullPath);
        }
    }
    return out;
}

function normalizeFontKey(str) {
    return String(str || '')
        .toLowerCase()
        .replace(/[-_\s]+/g, '')
        .replace(/\.(ttf|otf|ttc)$/i, '')
        .replace(/(regular|bold|italic|light|medium|black|variablefont.*|wght.*)$/i, '');
}

/**
 * Resolve font family to bundled or system font files.
 * Throws CLIError('FONT_NOT_FOUND', ..., 3) if the requested font does not exist.
 */
function resolveFontFamily(fontFamilyRaw, taskId = null) {
    const rawStr = String(fontFamilyRaw || 'Arial').trim() || 'Arial';
    if (rawStr.includes(',')) {
        const parts = rawStr.split(',').map(s => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
        for (const candidate of parts) {
            try {
                return resolveSingleFontFamily(candidate, taskId);
            } catch {
                // Try next fallback in CSS font stack
            }
        }
    }
    return resolveSingleFontFamily(rawStr.replace(/^['"]|['"]$/g, ''), taskId);
}

function resolveSingleFontFamily(fontFamilyRaw, taskId = null) {
    const requestedFamily = String(fontFamilyRaw || 'Arial').trim() || 'Arial';
    const requestedKey = normalizeFontKey(requestedFamily);
    const repoRoot = path.resolve(__dirname, '..');

    const bundledDirs = [
        path.join(repoRoot, 'resources', 'fonts'),
        path.join(repoRoot, 'assets', 'fonts'),
        process.resourcesPath ? path.join(process.resourcesPath, 'fonts') : null,
        process.resourcesPath ? path.join(process.resourcesPath, 'resources', 'fonts') : null,
        process.resourcesPath ? path.join(process.resourcesPath, 'assets', 'fonts') : null,
        path.join(repoRoot, '..', 'resources', 'fonts'),
        path.join(repoRoot, '..', 'assets', 'fonts'),
    ].filter(Boolean);

    const bundledFiles = [];
    for (const d of bundledDirs) {
        collectFontFiles(d, bundledFiles);
    }

    const matchedFiles = [];
    for (const file of bundledFiles) {
        const baseName = path.basename(file);
        const parentName = path.basename(path.dirname(file));
        if (
            normalizeFontKey(baseName) === requestedKey ||
            normalizeFontKey(parentName) === requestedKey ||
            baseName.toLowerCase().startsWith(requestedFamily.toLowerCase().replace(/\s+/g, '')) ||
            parentName.toLowerCase().replace(/_/g, ' ') === requestedFamily.toLowerCase()
        ) {
            matchedFiles.push(file);
        }
    }

    if (matchedFiles.length > 0) {
        return {
            fontFamily: requestedFamily,
            fontFiles: matchedFiles,
        };
    }

    // Check system font directories
    const systemDirs = [];
    if (process.platform === 'win32') {
        const winDir = process.env.WINDIR || 'C:\\Windows';
        systemDirs.push(path.join(winDir, 'Fonts'));
        if (process.env.LOCALAPPDATA) {
            systemDirs.push(path.join(process.env.LOCALAPPDATA, 'Microsoft', 'Windows', 'Fonts'));
        }
    } else if (process.platform === 'darwin') {
        systemDirs.push('/System/Library/Fonts', '/Library/Fonts', path.join(os.homedir(), 'Library', 'Fonts'));
    } else {
        systemDirs.push(
            '/usr/share/fonts',
            '/usr/local/share/fonts',
            path.join(os.homedir(), '.local', 'share', 'fonts'),
            path.join(os.homedir(), '.fonts')
        );
    }

    const winFontAliases = {
        arial: ['arial.ttf', 'arialbd.ttf', 'arimo-regular.ttf', 'arimo-bold.ttf'],
        arialblack: ['ariblk.ttf', 'archivoblack-regular.ttf'],
        helvetica: ['arial.ttf', 'arimo-regular.ttf'],
        sansserif: ['arial.ttf', 'arimo-regular.ttf', 'dejavusans.ttf'],
        systemui: ['segoeui.ttf', 'firasans-regular.ttf'],
        segoeui: ['segoeui.ttf', 'segoeuib.ttf', 'firasans-regular.ttf'],
        comicsansms: ['comic.ttf', 'comicbd.ttf', 'comicrelief-regular.ttf'],
        balsamiqsans: ['balsamiqsans-regular.ttf', 'comicrelief-regular.ttf'],
        impact: ['impact.ttf', 'anton-regular.ttf'],
        timesnewroman: ['times.ttf', 'timesbd.ttf', 'gelasio-variablefont_wght.ttf'],
        couriernew: ['cour.ttf', 'courbd.ttf'],
        verdana: ['verdana.ttf', 'verdanab.ttf'],
        tahoma: ['tahoma.ttf', 'tahomabd.ttf'],
        trebuchetms: ['trebuc.ttf', 'trebucbd.ttf'],
        georgia: ['georgia.ttf', 'georgiab.ttf', 'gelasio-variablefont_wght.ttf'],
        microsoftyahei: ['msyh.ttc', 'msyhbd.ttc'],
        simhei: ['simhei.ttf'],
        knewave: ['shrikhand-regular.ttf', 'comicrelief-bold.ttf', 'comicbd.ttf', 'comic.ttf'],
        shrikhand: ['shrikhand-regular.ttf', 'comicrelief-bold.ttf'],
    };

    const aliasCandidates = winFontAliases[requestedKey] || [];

    for (const sysDir of systemDirs) {
        if (!fs.existsSync(sysDir)) continue;
        // Fast check for direct alias files in systemDirs root
        for (const alias of aliasCandidates) {
            const candidate = path.join(sysDir, alias);
            if (fs.existsSync(candidate)) {
                matchedFiles.push(candidate);
            }
        }
        if (matchedFiles.length > 0) break;

        const sysFiles = collectFontFiles(sysDir);
        for (const file of sysFiles) {
            const base = path.basename(file);
            if (
                normalizeFontKey(base) === requestedKey ||
                aliasCandidates.includes(base.toLowerCase())
            ) {
                matchedFiles.push(file);
            }
        }
        if (matchedFiles.length > 0) break;
    }

    // On Linux/macOS, also check fc-list if available
    if (matchedFiles.length === 0 && process.platform !== 'win32') {
        const fcRes = spawnSync('fc-list', [':', 'family', 'file'], {
            encoding: 'utf-8',
            timeout: 5000,
        });
        if (!fcRes.error && fcRes.status === 0 && fcRes.stdout) {
            const lines = fcRes.stdout.split(/\r?\n/);
            for (const line of lines) {
                const lower = line.toLowerCase();
                if (lower.includes(requestedFamily.toLowerCase())) {
                    const colonIdx = line.indexOf(':');
                    if (colonIdx > 0) {
                        const fileCand = line.slice(0, colonIdx).trim();
                        if (fs.existsSync(fileCand)) {
                            matchedFiles.push(fileCand);
                        }
                    }
                }
            }
        }
    }

    // Offline fallback for Windows/macOS preset fonts on headless Linux using bundled metric/visual equivalents
    if (matchedFiles.length === 0) {
        const bundledFallbackMap = {
            arial: { dirRe: /^arimo$/i, assFamily: 'Arimo' },
            helvetica: { dirRe: /^arimo$/i, assFamily: 'Arimo' },
            sans: { dirRe: /^arimo$/i, assFamily: 'Arimo' },
            sansserif: { dirRe: /^arimo$/i, assFamily: 'Arimo' },
            segoeui: { dirRe: /^fira_sans$/i, assFamily: 'Fira Sans' },
            systemui: { dirRe: /^fira_sans$/i, assFamily: 'Fira Sans' },
            comicsansms: { dirRe: /^comic_relief$/i, assFamily: 'Comic Relief' },
            balsamiqsans: { dirRe: /^comic_relief$/i, assFamily: 'Comic Relief' },
            impact: { dirRe: /^anton$/i, assFamily: 'Anton' },
            arialblack: { dirRe: /^archivo_black$/i, assFamily: 'Archivo Black' },
            georgia: { dirRe: /^gelasio$/i, assFamily: 'Gelasio' },
            timesnewroman: { dirRe: /^gelasio$/i, assFamily: 'Gelasio' },
            serif: { dirRe: /^gelasio$/i, assFamily: 'Gelasio' },
            notosanssc: { dirRe: /^noto\s*sans$/i, assFamily: 'Noto Sans' },
            lxgwwenkai: { dirRe: /^kalam$/i, assFamily: 'Kalam' },
            patrickhand: { dirRe: /^handlee$/i, assFamily: 'Handlee' },
            encodesanscondensed: { dirRe: /^asap_condensed$/i, assFamily: 'Asap Condensed' },
            jost: { dirRe: /^josefin\s*sans$/i, assFamily: 'Josefin Sans' },
            plusjakartasans: { dirRe: /^montserrat$/i, assFamily: 'Montserrat' },
        };
        const fb = bundledFallbackMap[requestedKey];
        if (fb) {
            const fbFiles = bundledFiles.filter(f => fb.dirRe.test(path.basename(path.dirname(f))) || fb.dirRe.test(path.basename(f)));
            if (fbFiles.length > 0) {
                return {
                    fontFamily: requestedFamily,
                    assFontFamily: fb.assFamily,
                    fontFiles: fbFiles,
                };
            }
        }
    }

    if (matchedFiles.length === 0) {
        throw new CLIError(
            'FONT_NOT_FOUND',
            `Font family '${requestedFamily}' was not found in bundled fonts or system fonts`,
            EXIT_CODES.RESOURCE_NOT_FOUND,
            taskId
        );
    }

    return {
        fontFamily: requestedFamily,
        fontFiles: matchedFiles,
    };
}

/**
 * Parse SRT content (handles UTF-8 BOM, CRLF, LF)
 */
function parseSRTContent(rawContent, taskId = null) {
    const clean = String(rawContent || '')
        .replace(/^\uFEFF/, '')
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        .trim();

    if (!clean) {
        throw new CLIError('INVALID_SRT', 'SRT file is empty', EXIT_CODES.VALIDATION_ERROR, taskId);
    }

    const blocks = clean.split(/\n{2,}/);
    const segments = [];
    const timeRe = /(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})/;

    const toSec = (h, m, s, ms) =>
        parseInt(h, 10) * 3600 +
        parseInt(m, 10) * 60 +
        parseInt(s, 10) +
        parseInt(String(ms).padEnd(3, '0'), 10) / 1000;

    for (const block of blocks) {
        const lines = block.split('\n').map(l => l.trim()).filter(Boolean);
        if (lines.length < 2) continue;

        let timeLineIdx = 0;
        if (!timeRe.test(lines[0]) && lines.length >= 2 && timeRe.test(lines[1])) {
            timeLineIdx = 1;
        }
        const match = lines[timeLineIdx].match(timeRe);
        if (!match) continue;

        const start = toSec(match[1], match[2], match[3], match[4]);
        const end = toSec(match[5], match[6], match[7], match[8]);
        const text = lines.slice(timeLineIdx + 1).join('\n');

        segments.push({ start, end, text });
    }

    if (segments.length === 0) {
        throw new CLIError('INVALID_SRT', 'No valid subtitle entries found in SRT file', EXIT_CODES.VALIDATION_ERROR, taskId);
    }

    return segments;
}

/**
 * Resolve a path from task JSON relative to taskDir, rejecting '..' path traversal.
 */
function resolveTaskPath(rawPath, taskDir, fieldName, taskId = null) {
    if (typeof rawPath !== 'string' || !rawPath.trim()) {
        throw new CLIError('INVALID_SCHEMA', `Invalid path for field '${fieldName}'`, EXIT_CODES.VALIDATION_ERROR, taskId);
    }
    const trimmed = rawPath.trim();
    if (!path.isAbsolute(trimmed)) {
        const parts = trimmed.split(/[\\/]+/);
        if (parts.includes('..')) {
            throw new CLIError(
                'PATH_TRAVERSAL',
                `Relative path in '${fieldName}' cannot contain '..' traversal: ${trimmed}`,
                EXIT_CODES.VALIDATION_ERROR,
                taskId
            );
        }
        const resolved = path.resolve(taskDir, trimmed);
        const rel = path.relative(taskDir, resolved);
        if (rel.startsWith('..') || path.isAbsolute(rel)) {
            throw new CLIError(
                'PATH_TRAVERSAL',
                `Path '${trimmed}' escapes task directory '${taskDir}'`,
                EXIT_CODES.VALIDATION_ERROR,
                taskId
            );
        }
        return resolved;
    }
    return path.resolve(trimmed);
}

function assertFileExistsAndNonEmpty(filePath, fieldName, taskId = null) {
    if (!fs.existsSync(filePath)) {
        throw new CLIError(
            'FILE_NOT_FOUND',
            `File not found for '${fieldName}': ${filePath}`,
            EXIT_CODES.RESOURCE_NOT_FOUND,
            taskId
        );
    }
    let stat;
    try {
        stat = fs.statSync(filePath);
    } catch {
        throw new CLIError(
            'FILE_NOT_FOUND',
            `Cannot stat file for '${fieldName}': ${filePath}`,
            EXIT_CODES.RESOURCE_NOT_FOUND,
            taskId
        );
    }
    if (!stat.isFile() || stat.size === 0) {
        throw new CLIError(
            'FILE_NOT_FOUND',
            `File is empty or not a regular file for '${fieldName}': ${filePath}`,
            EXIT_CODES.RESOURCE_NOT_FOUND,
            taskId
        );
    }
}

/**
 * Resolve rendering engine ('ass' | 'wysiwyg') per §3.1 routing rules.
 * Throws CLIError('ENGINE_UNSUPPORTED', ..., 2) if --engine ass is forced on a Canvas-exclusive task.
 */
function resolveTaskEngine(task, subConfig = {}, overlays = [], cliArgs = {}, taskId = null) {
    const requestedEngine = String(cliArgs.engine || task.engine || 'auto').trim().toLowerCase();
    if (!['auto', 'ass', 'wysiwyg'].includes(requestedEngine)) {
        throw new CLIError(
            'INVALID_ARGS',
            `Invalid engine '${requestedEngine}'; must be auto, ass, or wysiwyg`,
            EXIT_CODES.VALIDATION_ERROR,
            taskId
        );
    }

    const wysiwygReasons = [];
    const animIn = String(subConfig.anim_in_type || 'none').trim();
    const animOut = String(subConfig.anim_out_type || 'none').trim();

    if (CANVAS_EXCLUSIVE_ANIMATIONS.has(animIn) || (animIn && !ASS_SUPPORTED_ANIMATIONS.has(animIn))) {
        wysiwygReasons.push(`anim_in_type=${animIn}`);
    }
    if (CANVAS_EXCLUSIVE_ANIMATIONS.has(animOut) || (animOut && !ASS_SUPPORTED_ANIMATIONS.has(animOut))) {
        wysiwygReasons.push(`anim_out_type=${animOut}`);
    }
    if (subConfig.dynamic_box === true || (typeof subConfig.color_high_bg === 'string' && subConfig.color_high_bg.trim() !== '')) {
        wysiwygReasons.push('dynamic_box/color_high_bg');
    }
    const hasGradientColor = (val) => typeof val === 'string' && val.includes(',') && val.split(',').filter(Boolean).length > 1;
    if (
        subConfig.high_gradient_enabled === true ||
        (typeof subConfig.high_gradient_colors === 'string' && subConfig.high_gradient_colors.trim() !== '') ||
        subConfig.text_gradient_enabled === true ||
        hasGradientColor(subConfig.color_text) ||
        hasGradientColor(subConfig.color_high)
    ) {
        wysiwygReasons.push('text_gradient');
    }
    if (
        subConfig.box_wipe_enabled === true ||
        subConfig.active_line_focus_enabled === true ||
        subConfig.scrolling_mode === true ||
        subConfig.fullpage_typewriter === true ||
        subConfig.subtitle_cursor_enabled === true ||
        Boolean(subConfig.mixed_layout && subConfig.mixed_layout !== 'none') ||
        Boolean(subConfig.block_typography_mode && subConfig.block_typography_mode !== 'none') ||
        Boolean(subConfig.box_brush_style && subConfig.box_brush_style !== 'none' && subConfig.box_brush_style !== 'rect') ||
        subConfig.highlight_cumulative === true ||
        subConfig.highlight_scale_enabled === true ||
        subConfig.highlight_push_apart === true ||
        subConfig.balanced_two_line_wrap === true ||
        subConfig.stroke_expand_enabled === true ||
        subConfig.effect_controls_enabled === true ||
        subConfig.speed_trail_enabled === true ||
        subConfig.ambient_glow_enabled === true ||
        subConfig.ambient_lighting_enabled === true ||
        Boolean(subConfig.active_word_particles && subConfig.active_word_particles !== 'none') ||
        subConfig.bg_gradient_enabled === true ||
        hasGradientColor(subConfig.color_shadow) ||
        subConfig.use_box === true ||
        Math.abs(Number(subConfig.text_arch_curve) || 0) >= 1 ||
        Boolean(subConfig.ae_typo_mode && subConfig.ae_typo_mode !== 'none') ||
        subConfig.ph_halo_mask_enabled === true ||
        subConfig.ph_divine_color_enabled === true ||
        subConfig.ph_row_follower_enabled === true ||
        Number(subConfig.ph_unread_blur_px) > 0 ||
        Boolean(subConfig.ph_line_colors && String(subConfig.ph_line_colors).trim()) ||
        subConfig.ph_alternating_glass_chip === true ||
        Boolean(subConfig.color_high_outline && String(subConfig.color_high_outline).trim()) ||
        Number(subConfig.box_border_width) > 0 ||
        Number(subConfig.dynamic_box_border_width) > 0 ||
        (Array.isArray(subConfig.auto_color_rules) && subConfig.auto_color_rules.length > 0)
    ) {
        wysiwygReasons.push('canvas_layout_mode');
    }
    if (Array.isArray(overlays)) {
        for (const ov of overlays) {
            if (!ov || typeof ov !== 'object') continue;
            const bm = String(ov.blend_mode || 'source-over').toLowerCase();
            if (bm !== 'source-over' && bm !== 'normal') {
                wysiwygReasons.push(`overlay_blend_mode=${bm}`);
                break;
            }
            const ovType = String(ov.type || '').toLowerCase();
            if (ovType === 'scroll' || ovType === 'flipper' || ovType === 'textcard' || ovType === 'sticker' || ovType === 'holiday_sticker' || ovType === 'decor') {
                wysiwygReasons.push(`overlay_type=${ovType}`);
                break;
            }
            if (!ov.disabled && (ovType === 'intro_countdown' || ov.is_intro_countdown === true)) {
                wysiwygReasons.push('overlay_type=intro_countdown');
                break;
            }
        }
    }

    if (requestedEngine === 'ass') {
        if (wysiwygReasons.length > 0) {
            throw new CLIError(
                'ENGINE_UNSUPPORTED',
                `Task '${taskId || 'unknown'}' uses Canvas-exclusive features (${wysiwygReasons.join(', ')}) and cannot be rendered with engine='ass'`,
                EXIT_CODES.VALIDATION_ERROR,
                taskId
            );
        }
        return { engine: 'ass', engineReason: 'explicit_ass' };
    }

    if (requestedEngine === 'wysiwyg') {
        return {
            engine: 'wysiwyg',
            engineReason: wysiwygReasons.length > 0 ? wysiwygReasons.join(', ') : 'explicit_wysiwyg',
        };
    }

    if (wysiwygReasons.length > 0) {
        return {
            engine: 'wysiwyg',
            engineReason: wysiwygReasons.join(', '),
        };
    }

    return {
        engine: 'ass',
        engineReason: 'ass_compatible',
    };
}

/**
 * Validate a task JSON file and return normalized task plan.
 */
function validateTaskFile(taskFilePath, cliArgs = {}) {
    const absTaskPath = path.resolve(taskFilePath);
    if (!fs.existsSync(absTaskPath)) {
        throw new CLIError(
            'FILE_NOT_FOUND',
            `Task file not found: ${absTaskPath}`,
            EXIT_CODES.RESOURCE_NOT_FOUND
        );
    }

    let rawJson;
    try {
        rawJson = fs.readFileSync(absTaskPath, 'utf-8').replace(/^\uFEFF/, '');
    } catch (err) {
        throw new CLIError('FILE_NOT_FOUND', `Failed to read task file: ${err.message}`, EXIT_CODES.RESOURCE_NOT_FOUND);
    }

    let task;
    try {
        task = JSON.parse(rawJson);
    } catch (err) {
        throw new CLIError('INVALID_JSON', `Invalid JSON in task file ${absTaskPath}: ${err.message}`, EXIT_CODES.VALIDATION_ERROR);
    }

    if (!task || typeof task !== 'object' || Array.isArray(task)) {
        throw new CLIError('INVALID_SCHEMA', 'Task JSON root must be an object', EXIT_CODES.VALIDATION_ERROR);
    }

    const taskDir = path.dirname(absTaskPath);
    const taskId = String(task.id || path.basename(absTaskPath, path.extname(absTaskPath)) || '0001');

    // Validate renderer_version if specified (§3.1)
    if (task.renderer_version !== undefined && task.renderer_version !== null && String(task.renderer_version).trim() !== '') {
        const expectedVer = getPackageVersion();
        const taskVer = String(task.renderer_version).trim();
        if (taskVer !== expectedVer) {
            throw new CLIError(
                'RENDERER_VERSION_MISMATCH',
                `Task renderer_version '${taskVer}' does not match CLI version '${expectedVer}'`,
                EXIT_CODES.VALIDATION_ERROR,
                taskId
            );
        }
    }

    // Validate dimensions (standard 9:16, 16:9, 1:1, 4:5 ratios allowed)
    const width = cliArgs.width !== null && cliArgs.width !== undefined
        ? Number(cliArgs.width)
        : (task.width !== undefined ? Number(task.width) : 720);
    const height = cliArgs.height !== null && cliArgs.height !== undefined
        ? Number(cliArgs.height)
        : (task.height !== undefined ? Number(task.height) : 1280);
    const SUPPORTED_CLI_DIMS = new Set([
        '720x1280', '1080x1920', // 9:16 竖屏
        '1280x720', '1920x1080', // 16:9 横屏
        '720x720', '1080x1080',  // 1:1 正方
        '1080x1350',             // 4:5 竖方
    ]);
    const validDims = SUPPORTED_CLI_DIMS.has(`${width}x${height}`);
    if (!Number.isInteger(width) || !Number.isInteger(height) || !validDims) {
        throw new CLIError(
            'INVALID_DIMENSIONS',
            `Invalid dimensions ${width}x${height}; supported resolutions: ${[...SUPPORTED_CLI_DIMS].join(', ')}`,
            EXIT_CODES.VALIDATION_ERROR,
            taskId
        );
    }

    // Validate fps (only 24, 25, 30 allowed per §3.2)
    const fps = cliArgs.fps !== null && cliArgs.fps !== undefined
        ? Number(cliArgs.fps)
        : (task.fps !== undefined ? Number(task.fps) : 30);
    if (![24, 25, 30].includes(fps)) {
        throw new CLIError(
            'INVALID_FPS',
            `Invalid fps '${cliArgs.fps ?? task.fps}'; only 24, 25, or 30 are supported`,
            EXIT_CODES.VALIDATION_ERROR,
            taskId
        );
    }

    // Validate quality
    const quality = String(cliArgs.quality || task.quality || 'medium').toLowerCase();
    if (!['high', 'medium', 'low'].includes(quality)) {
        throw new CLIError(
            'INVALID_ARGS',
            `Invalid quality '${quality}'; must be high, medium, or low`,
            EXIT_CODES.VALIDATION_ERROR,
            taskId
        );
    }

    // Validate background sources
    const hasBgPath = typeof task.bgPath === 'string' && task.bgPath.trim() !== '';
    const hasBgClipPool = Array.isArray(task.bgClipPool) && task.bgClipPool.length > 0;
    const hasContentVideo = typeof task.contentVideoPath === 'string' && task.contentVideoPath.trim() !== '';

    if (!hasBgPath && !hasBgClipPool && !hasContentVideo) {
        throw new CLIError(
            'INVALID_SCHEMA',
            'Task must provide at least one of bgPath, bgClipPool, or contentVideoPath',
            EXIT_CODES.VALIDATION_ERROR,
            taskId
        );
    }

    const bgPath = hasBgPath ? resolveTaskPath(task.bgPath, taskDir, 'bgPath', taskId) : null;
    if (bgPath) assertFileExistsAndNonEmpty(bgPath, 'bgPath', taskId);

    const contentVideoPath = hasContentVideo
        ? resolveTaskPath(task.contentVideoPath, taskDir, 'contentVideoPath', taskId)
        : null;
    if (contentVideoPath) assertFileExistsAndNonEmpty(contentVideoPath, 'contentVideoPath', taskId);

    const bgClipPool = hasBgClipPool
        ? task.bgClipPool.map((p, idx) => {
            const resolved = resolveTaskPath(p, taskDir, `bgClipPool[${idx}]`, taskId);
            assertFileExistsAndNonEmpty(resolved, `bgClipPool[${idx}]`, taskId);
            return resolved;
        })
        : [];

    // Validate audio & BGM
    const audioPath = (typeof task.audioPath === 'string' && task.audioPath.trim())
        ? resolveTaskPath(task.audioPath, taskDir, 'audioPath', taskId)
        : null;
    if (audioPath) assertFileExistsAndNonEmpty(audioPath, 'audioPath', taskId);

    const bgmPath = (typeof task.bgmPath === 'string' && task.bgmPath.trim())
        ? resolveTaskPath(task.bgmPath, taskDir, 'bgmPath', taskId)
        : null;
    if (bgmPath) assertFileExistsAndNonEmpty(bgmPath, 'bgmPath', taskId);

    // Validate segments / srtPath
    let segments = [];
    const srtPath = (typeof task.srtPath === 'string' && task.srtPath.trim())
        ? resolveTaskPath(task.srtPath, taskDir, 'srtPath', taskId)
        : null;

    if (Array.isArray(task.segments) && task.segments.length > 0) {
        segments = task.segments.map((seg, idx) => {
            if (!seg || typeof seg !== 'object') {
                throw new CLIError('INVALID_SCHEMA', `segments[${idx}] must be an object`, EXIT_CODES.VALIDATION_ERROR, taskId);
            }
            const start = Number(seg.start);
            const end = Number(seg.end);
            if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= end) {
                throw new CLIError(
                    'INVALID_SEGMENT_TIME',
                    `Invalid segment time at segments[${idx}]: start=${seg.start}, end=${seg.end} (must satisfy 0 <= start < end)`,
                    EXIT_CODES.VALIDATION_ERROR,
                    taskId
                );
            }
            return {
                start,
                end,
                text: String(seg.text ?? ''),
                words: Array.isArray(seg.words) ? seg.words : undefined,
            };
        });
    } else if (srtPath) {
        assertFileExistsAndNonEmpty(srtPath, 'srtPath', taskId);
        const srtContent = fs.readFileSync(srtPath, 'utf-8');
        segments = parseSRTContent(srtContent, taskId);
        for (let idx = 0; idx < segments.length; idx++) {
            const seg = segments[idx];
            if (!Number.isFinite(seg.start) || !Number.isFinite(seg.end) || seg.start < 0 || seg.start >= seg.end) {
                throw new CLIError(
                    'INVALID_SEGMENT_TIME',
                    `Invalid SRT segment time at index ${idx + 1}: start=${seg.start}, end=${seg.end}`,
                    EXIT_CODES.VALIDATION_ERROR,
                    taskId
                );
            }
        }
    }

    // Check segment ordering and overlap
    for (let i = 1; i < segments.length; i++) {
        const prev = segments[i - 1];
        const curr = segments[i];
        if (curr.start < prev.end - 0.001) {
            throw new CLIError(
                'SEGMENT_OVERLAP',
                `Subtitle segment ${i} (start=${curr.start}s) overlaps with previous segment ${i - 1} (end=${prev.end}s)`,
                EXIT_CODES.VALIDATION_ERROR,
                taskId
            );
        }
    }

    // Check ffmpeg/ffprobe availability
    const binaries = resolveFFmpegBinaries(taskId);

    // Resolve preset & subtitle style (Single Source of Truth from src/reels-presets-init.js)
    const rawSub = (task.subtitle && typeof task.subtitle === 'object') ? task.subtitle : {};
    const presetName = (typeof task.preset === 'string' && task.preset.trim())
        ? task.preset.trim()
        : ((typeof rawSub.preset === 'string' && rawSub.preset.trim()) ? rawSub.preset.trim() : null);
    let presetStyle = {};
    let presetOverlays = null;
    let isOverlayOrScrollPrimaryPreset = false;
    if (presetName) {
        const resolved = typeof resolveBuiltinPreset === 'function' ? resolveBuiltinPreset(presetName) : null;
        if (resolved && resolved.kind === 'subtitle') {
            presetStyle = { ...resolved.preset };
        } else if (resolved && (resolved.kind === 'overlay' || resolved.kind === 'scroll_style')) {
            presetOverlays = JSON.parse(JSON.stringify(resolved.overlays));
            isOverlayOrScrollPrimaryPreset = true;
        } else if (REELS_BUILTIN_PRESETS && REELS_BUILTIN_PRESETS[presetName]) {
            presetStyle = { ...REELS_BUILTIN_PRESETS[presetName] };
        } else {
            throw new CLIError(
                'PRESET_NOT_FOUND',
                `Builtin subtitle preset '${presetName}' not found`,
                EXIT_CODES.VALIDATION_ERROR,
                taskId
            );
        }
    }
    const subConfig = { ...presetStyle, ...rawSub };

    // Resolve overlays (direct task.overlays or task.overlay_group_preset or task.scroll_preset or overlay/scroll preset ID)
    let overlays = [];
    const ogPresetField = (typeof task.overlay_group_preset === 'string' && task.overlay_group_preset.trim())
        ? task.overlay_group_preset.trim()
        : ((typeof task.scroll_preset === 'string' && task.scroll_preset.trim()) ? task.scroll_preset.trim() : '');
    if (Array.isArray(task.overlays)) {
        overlays = JSON.parse(JSON.stringify(task.overlays));
    } else if (ogPresetField) {
        const resolvedOg = typeof resolveBuiltinPreset === 'function' ? resolveBuiltinPreset(ogPresetField) : null;
        if (resolvedOg && (resolvedOg.kind === 'overlay' || resolvedOg.kind === 'scroll_style')) {
            overlays = JSON.parse(JSON.stringify(resolvedOg.overlays));
        } else if (REELS_BUILTIN_OVERLAY_GROUP_PRESETS && Array.isArray(REELS_BUILTIN_OVERLAY_GROUP_PRESETS[ogPresetField])) {
            overlays = JSON.parse(JSON.stringify(REELS_BUILTIN_OVERLAY_GROUP_PRESETS[ogPresetField]));
        } else {
            throw new CLIError(
                'PRESET_NOT_FOUND',
                `Builtin overlay/scroll preset '${ogPresetField}' not found`,
                EXIT_CODES.VALIDATION_ERROR,
                taskId
            );
        }
    } else if (presetOverlays) {
        overlays = presetOverlays;
    }

    // Resolve per-overlay scroll preset IDs (e.g. overlays: [{ type: 'scroll', preset: 'sc-01', ... }])
    // and populate scroll content from task.scroll_text / task.body_text / segments if not explicitly given
    const defaultScrollBody = (typeof task.scroll_text === 'string' && task.scroll_text.trim())
        ? task.scroll_text.trim()
        : ((typeof task.body_text === 'string' && task.body_text.trim())
            ? task.body_text.trim()
            : segments.map(s => s.text).join('\n'));
    const defaultScrollTitle = (typeof task.scroll_title === 'string' && task.scroll_title.trim())
        ? task.scroll_title.trim()
        : ((typeof task.title_text === 'string' && task.title_text.trim()) ? task.title_text.trim() : '');

    overlays = overlays.map((ov, idx) => {
        if (!ov || typeof ov !== 'object') return ov;
        const ovType = String(ov.type || '').toLowerCase();
        const ovPresetKey = String(ov.preset || ov.style_preset || ov.scroll_style_preset_id || '').trim();
        let mergedOv = { ...ov };
        if ((ovType === 'scroll' || !ovType) && ovPresetKey) {
            const resolvedSc = typeof resolveBuiltinPreset === 'function' ? resolveBuiltinPreset(ovPresetKey) : null;
            if (!resolvedSc || resolvedSc.kind !== 'scroll_style') {
                throw new CLIError(
                    'PRESET_NOT_FOUND',
                    `Builtin scroll style preset '${ovPresetKey}' not found`,
                    EXIT_CODES.VALIDATION_ERROR,
                    taskId
                );
            }
            const baseStyle = JSON.parse(JSON.stringify(resolvedSc.style));
            delete baseStyle.preset_id;
            delete baseStyle.category;
            delete mergedOv.preset;
            delete mergedOv.style_preset;
            mergedOv = { ...baseStyle, ...mergedOv, type: 'scroll', scroll_style_preset_id: resolvedSc.id };
        }
        if (String(mergedOv.type || '').toLowerCase() === 'scroll') {
            if (!mergedOv.id) mergedOv.id = `ov_scroll_${idx + 1}`;
            const rawContent = typeof mergedOv.content === 'string' ? mergedOv.content.trim() : '';
            if (!rawContent || rawContent === '滚动文字内容\n第二行文字\n第三行文字\n第四行文字\n第五行文字') {
                mergedOv.content = defaultScrollBody;
            }
            if (!mergedOv.scroll_title && defaultScrollTitle) {
                mergedOv.scroll_title = defaultScrollTitle;
            }
            resolveFontFamily(mergedOv.font_family || 'Kalam', taskId);
        }
        return mergedOv;
    });

    const introResolution = resolveTaskIntroOverlays(task, overlays, cliArgs, taskId);
    overlays = introResolution.overlays;
    const activeIntroOverlay = introResolution.activeIntro;

    // Resolve rendering engine ('ass' | 'wysiwyg') per §3.1
    const { engine, engineReason } = resolveTaskEngine(task, subConfig, overlays, cliArgs, taskId);

    // Check font availability
    const fontInfo = resolveFontFamily(subConfig.font_family || 'Arial', taskId);

    // Compute target duration (accounting for optional countdown/hook intro delay)
    const maxSegEnd = segments.reduce((m, s) => Math.max(m, s.end), 0);
    let probedAudioDuration = 0;
    if (audioPath) {
        probedAudioDuration = probeMediaDuration(binaries.ffprobe, audioPath);
    }

    const introDelaySec = getIntroDelaySecForOverlays(overlays, task.voiceDelay);
    const hasActiveIntroOverlay = overlays.some(ov => ov && !ov.disabled && (ov.type === 'intro_countdown' || ov.is_intro_countdown));
    const hasBodyOverlays = overlays.some(ov => ov && !ov.disabled && ov.type !== 'intro_countdown' && !ov.is_intro_countdown && ov.type !== 'decor');
    const explicitDuration = Number(task.duration);
    const hasExplicitDuration = Number.isFinite(explicitDuration) && explicitDuration > 0;
    const rawNoVoiceDur = cliArgs.noVoiceDuration !== null && cliArgs.noVoiceDuration !== undefined
        ? Number(cliArgs.noVoiceDuration)
        : Number(task.noVoiceDuration ?? task.no_voice_duration ?? 0);
    const hasNoVoiceDuration = !audioPath && Number.isFinite(rawNoVoiceDur) && rawNoVoiceDur > 0;

    let bodyDuration = 0;
    let targetDuration = 0;
    if (hasExplicitDuration) {
        targetDuration = introDelaySec > 0 ? Math.max(explicitDuration, introDelaySec) : explicitDuration;
        bodyDuration = introDelaySec > 0 ? Math.max(0, targetDuration - introDelaySec) : targetDuration;
    } else if (probedAudioDuration > 0) {
        bodyDuration = probedAudioDuration;
        targetDuration = bodyDuration + introDelaySec;
    } else if (hasNoVoiceDuration) {
        bodyDuration = rawNoVoiceDur;
        targetDuration = bodyDuration + introDelaySec;
    } else if (maxSegEnd > 0) {
        bodyDuration = maxSegEnd;
        targetDuration = bodyDuration + introDelaySec;
    } else if (hasActiveIntroOverlay && !contentVideoPath && !hasBodyOverlays) {
        const activeIntro = [...overlays].reverse().find(ov => ov && !ov.disabled && (ov.type === 'intro_countdown' || ov.is_intro_countdown));
        const introEnd = Math.max(0.5, Number(activeIntro && activeIntro.end) || introDelaySec || 3.5);
        bodyDuration = 0;
        targetDuration = Math.max(introDelaySec, introEnd);
    } else {
        bodyDuration = 10;
        targetDuration = bodyDuration + introDelaySec;
    }
    bodyDuration = Math.round(bodyDuration * 1000) / 1000;
    targetDuration = Math.round(targetDuration * 1000) / 1000;

    const voiceVolume = Number.isFinite(Number(task.voiceVolume)) ? Math.max(0, Number(task.voiceVolume)) : undefined;
    const bgVolume = Number.isFinite(Number(task.bgVolume)) ? Math.max(0, Number(task.bgVolume)) : undefined;
    const bgmVolume = Number.isFinite(Number(task.bgmVolume)) ? Math.max(0, Number(task.bgmVolume)) : undefined;

    // Ensure scroll overlays default their end time cleanly when not explicitly bounded
    const scrollAutoEnd = bodyDuration > 0 ? bodyDuration : targetDuration;
    for (const ov of overlays) {
        if (ov && String(ov.type || '').toLowerCase() === 'scroll') {
            if (ov.start === undefined || ov.start === null) ov.start = 0;
            if (ov.end === undefined || ov.end === null || Number(ov.end) >= 9999 || ov.scroll_end_auto === true) {
                ov.end = scrollAutoEnd;
                ov.scroll_end_auto = true;
            }
        }
    }

    const hasExplicitSubStyle = Object.keys(rawSub).filter(k => k !== 'preset').length > 0;
    const showSubtitle = task.show_subtitle !== undefined
        ? Boolean(task.show_subtitle)
        : !(isOverlayOrScrollPrimaryPreset && !hasExplicitSubStyle);

    // Resolve output path
    // Priority: CLI --output > CLI --output-dir > task.output > ./out/<id>.mp4
    let outputPath = null;
    if (cliArgs.output) {
        outputPath = path.resolve(cliArgs.output);
    } else if (cliArgs.outputDir) {
        const outDir = path.resolve(cliArgs.outputDir);
        const fileName = (typeof task.output === 'string' && task.output.trim())
            ? path.basename(task.output.trim())
            : `${taskId}.mp4`;
        outputPath = path.join(outDir, fileName);
    } else if (typeof task.output === 'string' && task.output.trim()) {
        outputPath = resolveTaskPath(task.output, taskDir, 'output', taskId);
    } else {
        const outDir = path.resolve('./out');
        outputPath = path.join(outDir, `${taskId}.mp4`);
    }

    const resolvedWatermarks = resolveTaskWatermarks(task, cliArgs, {
        audioPath,
        subtitle: subConfig,
    });

    const planResult = {
        taskId,
        taskFilePath: absTaskPath,
        taskDir,
        width,
        height,
        fps,
        quality,
        motion: String(task.motion || 'none').toLowerCase(),
        bgPath,
        bgClipPool,
        contentVideoPath,
        audioPath,
        bgmPath,
        srtPath,
        segments,
        subtitle: subConfig,
        showSubtitle,
        preset: presetName,
        overlays,
        watermarks: resolvedWatermarks.watermarks,
        watermarkSummary: resolvedWatermarks.summary,
        usesElevenLabs: resolvedWatermarks.usesElevenLabs,
        engine,
        engineReason,
        fontInfo,
        binaries,
        introDelaySec,
        bodyDuration,
        targetDuration,
        hasExplicitDuration,
        hasActiveIntroOverlay,
        introPreset: activeIntroOverlay ? (activeIntroOverlay.intro_style || null) : null,
        introLayout: activeIntroOverlay ? (activeIntroOverlay.intro_layout || null) : null,
        introCategory: activeIntroOverlay ? (activeIntroOverlay.intro_category || null) : null,
        introDelayBody: activeIntroOverlay ? (activeIntroOverlay.intro_delay_body !== false) : null,
        voiceVolume,
        bgVolume,
        bgmVolume,
        vcodec: cliArgs.vcodec || task.vcodec || null,
        encoderPreset: cliArgs.preset || task.encoder_preset || task.preset_encoder || null,
        crf: parseCliCrf(cliArgs.crf !== null && cliArgs.crf !== undefined ? cliArgs.crf : task.crf, taskId),
        videoBitrate: cliArgs.videoBitrate !== null && cliArgs.videoBitrate !== undefined
            ? cliArgs.videoBitrate
            : (task.videoBitrate ?? task.video_bitrate ?? task.bitrate ?? null),
        audioBitrate: parseCliAudioBitrate(
            cliArgs.audioBitrate !== null && cliArgs.audioBitrate !== undefined
                ? cliArgs.audioBitrate
                : (task.audioBitrate ?? task.audio_bitrate ?? null),
            taskId
        ) || '192k',
        noVoiceDuration: hasNoVoiceDuration ? rawNoVoiceDur : 0,
        outputPath,
    };
    planResult.videoEncoder = resolveCliVideoEncoder(planResult, cliArgs);
    planResult.droppedFeatures = engine === 'wysiwyg' ? getWysiwygDroppedFeatures(planResult) : [];
    return planResult;
}

/**
 * Normalize intro_countdown overlays and resolve declarative `task.intro` / `task.intro_preset` / `--intro`
 * options into normalized Canvas intro overlays.
 */
function resolveTaskIntroOverlays(task = {}, overlays = [], cliArgs = {}, taskId = null) {
    const isIntroOverlay = (ov) => Boolean(
        ov && typeof ov === 'object' && (String(ov.type || '').toLowerCase() === 'intro_countdown' || ov.is_intro_countdown === true)
    );

    const resolveSafe = (spec) => {
        try {
            return resolveIntroOverlayConfig(spec);
        } catch (err) {
            if (err && err.code === 'PRESET_NOT_FOUND') {
                throw new CLIError('PRESET_NOT_FOUND', err.message, EXIT_CODES.VALIDATION_ERROR, taskId);
            }
            throw new CLIError('INVALID_SCHEMA', err ? err.message : 'Invalid intro specification', EXIT_CODES.VALIDATION_ERROR, taskId);
        }
    };

    let nextOverlays = Array.isArray(overlays)
        ? overlays.map((ov) => (isIntroOverlay(ov) ? (resolveSafe(ov) || null) : ov)).filter(Boolean)
        : [];

    const hasCliIntro = cliArgs && cliArgs.intro !== undefined && cliArgs.intro !== null && String(cliArgs.intro).trim() !== '';
    const taskIntroSpec = task.intro !== undefined
        ? task.intro
        : (task.intro_preset !== undefined
            ? task.intro_preset
            : (task.introPreset !== undefined ? task.introPreset : task.intro_style));

    if (hasCliIntro) {
        const resolved = resolveSafe(String(cliArgs.intro).trim());
        nextOverlays = nextOverlays.filter((ov) => !isIntroOverlay(ov));
        if (resolved) nextOverlays.unshift(resolved);
    } else if (taskIntroSpec !== undefined) {
        if (taskIntroSpec === false || taskIntroSpec === null) {
            nextOverlays = nextOverlays.filter((ov) => !isIntroOverlay(ov));
        } else {
            const resolved = resolveSafe(taskIntroSpec);
            nextOverlays = nextOverlays.filter((ov) => !isIntroOverlay(ov));
            if (resolved) nextOverlays.unshift(resolved);
        }
    }

    const activeIntro = typeof getActiveIntroCountdownOverlay === 'function'
        ? getActiveIntroCountdownOverlay(nextOverlays)
        : (nextOverlays.find((ov) => isIntroOverlay(ov) && !ov.disabled) || null);

    return { overlays: nextOverlays, activeIntro };
}

/**
 * Compute opening intro silence/delay seconds (e.g. from active intro_countdown overlay or explicit voiceDelay).
 */
function getIntroDelaySecForOverlays(overlays, explicitVoiceDelay) {
    if (explicitVoiceDelay !== undefined && explicitVoiceDelay !== null && explicitVoiceDelay !== '') {
        const numeric = Number(explicitVoiceDelay);
        if (Number.isFinite(numeric)) return Math.max(0, numeric);
    }
    if (!Array.isArray(overlays) || overlays.length === 0) return 0;
    for (let i = overlays.length - 1; i >= 0; i--) {
        const ov = overlays[i];
        if (ov && !ov.disabled && (ov.type === 'intro_countdown' || ov.is_intro_countdown) && ov.intro_delay_body !== false) {
            const endSec = Number(ov.end);
            return Number.isFinite(endSec) ? Math.max(0, endSec) : 0;
        }
    }
    return 0;
}

function getWysiwygDroppedFeatures(plan = {}) {
    const features = [];
    const seen = new Set();
    const add = (label) => {
        if (label && !seen.has(label)) {
            seen.add(label);
            features.push(label);
        }
    };
    const overlays = Array.isArray(plan.overlays) ? plan.overlays : [];
    const activeByType = new Map();
    for (const ov of overlays) {
        if (!ov || typeof ov !== 'object' || ov.disabled) continue;
        const t = String(ov.type || '').toLowerCase() || 'unknown';
        activeByType.set(t, (activeByType.get(t) || 0) + 1);
    }
    if (activeByType.has('intro_countdown')) add(`intro_countdown_openers(${activeByType.get('intro_countdown')})`);
    if (activeByType.has('scroll')) add(`scroll_overlays(${activeByType.get('scroll')})`);
    if (activeByType.has('flipper')) add(`flipper_overlays(${activeByType.get('flipper')})`);
    if (activeByType.has('textcard')) add(`textcard_overlays(${activeByType.get('textcard')})`);
    if (activeByType.has('sticker') || activeByType.has('holiday_sticker') || activeByType.has('decor')) {
        const sc = (activeByType.get('sticker') || 0) + (activeByType.get('holiday_sticker') || 0) + (activeByType.get('decor') || 0);
        add(`sticker_decor_overlays(${sc})`);
    }
    const sub = plan.subtitle || {};
    if (sub.dynamic_box === true) add('subtitle_dynamic_box');
    if (sub.text_gradient_enabled || sub.high_gradient_enabled) add('subtitle_gradient_fill');
    if (sub.box_wipe_enabled || sub.active_line_focus_enabled) add('subtitle_canvas_box_fx');
    if (plan.engineReason && features.length === 0) add(`canvas_effect(${plan.engineReason})`);
    return features;
}

/**
 * Generate ASS subtitle content for a validated task plan.
 */
function buildTaskASS(plan) {
    const { width, height, segments, subtitle: sub, fontInfo, targetDuration, introDelaySec } = plan;
    const scale = Math.min(width, height) / 1080;

    const extractFirstHex = (val, fallback = '') => {
        if (typeof val !== 'string') return fallback;
        const match = val.match(/#([0-9a-f]{3}|[0-9a-f]{6})\b/i);
        return match ? `#${match[1].toUpperCase()}` : fallback;
    };

    const rawFontSize = sub.fontsize ?? sub.font_size ?? sub.size;
    const baseFontSize = Number(rawFontSize) > 0 ? Number(rawFontSize) : 70;
    const scaledFontSize = Math.max(12, Math.round(baseFontSize * scale));
    const baseBorderW = sub.border_width !== undefined ? Number(sub.border_width) : 3;
    const scaledBorderW = Math.max(0, Math.round(baseBorderW * scale * 10) / 10);
    const baseShadowBlur = sub.shadow_blur !== undefined ? Number(sub.shadow_blur) : 0;
    const scaledShadowBlur = Math.max(0, Math.round(baseShadowBlur * scale * 10) / 10);
    const scaledSpacing = sub.letter_spacing !== undefined ? Math.round(Number(sub.letter_spacing) * scale * 10) / 10 : 0;

    const colorText = (sub.text_gradient_enabled && extractFirstHex(sub.text_gradient_c1))
        || extractFirstHex(sub.color_text)
        || extractFirstHex(sub.primary_color)
        || extractFirstHex(sub.text_gradient_c1)
        || '#FFFFFF';
    const colorOutline = extractFirstHex(sub.color_outline || sub.outline_color || sub.stroke_color, '#000000');
    const rawHighColor = sub.color_high
        || sub.keyword_color
        || sub.highlight_color
        || sub.active_word_color
        || (sub.high_gradient_enabled ? (sub.high_gradient_c1 || sub.high_gradient_colors) : '')
        || (sub.highlight === 'word-by-word' ? '#FFD700' : '');
    const colorHigh = extractFirstHex(rawHighColor, '');
    const karaokeHighlight = sub.karaoke_highlight !== undefined
        ? Boolean(sub.karaoke_highlight)
        : (sub.highlight ? sub.highlight === 'word-by-word' : Boolean(colorHigh));

    const normPos = (val, pctVal, fallback = 0.5) => {
        if (Number.isFinite(Number(pctVal))) return Number(pctVal) / 100;
        const n = Number(val);
        return Number.isFinite(n) ? n : fallback;
    };

    const styleObj = {
        ...sub,
        font_family: fontInfo.assFontFamily || fontInfo.fontFamily,
        fontsize: scaledFontSize,
        bold: sub.bold !== false,
        italic: Boolean(sub.italic),
        color_text: colorText,
        color_outline: colorOutline,
        color_high: colorHigh,
        karaoke_highlight: karaokeHighlight,
        use_stroke: sub.use_stroke !== false,
        use_box: Boolean(sub.use_box),
        color_bg: extractFirstHex(sub.color_bg, '#000000'),
        opacity_bg: sub.opacity_bg !== undefined ? Number(sub.opacity_bg) : 150,
        border_width: scaledBorderW,
        shadow_blur: scaledShadowBlur,
        letter_spacing: scaledSpacing,
        pos_x: normPos(sub.pos_x, sub.pos_x_percent, 0.5),
        pos_y: normPos(sub.pos_y, sub.pos_y_percent, 0.5),
        anim_in_type: sub.anim_in_type || 'none',
        anim_out_type: sub.anim_out_type || 'none',
        credit: typeof sub.credit === 'string' ? sub.credit : '',
        credit_position: sub.credit_position || 'top-right',
    };

    const useUppercase = Boolean(sub.uppercase || sub.text_uppercase || sub.case_mode === 'upper');
    const delaySec = Math.max(0, Number(introDelaySec) || 0);
    const preparedSegments = segments.map(s => {
        const nextStart = delaySec > 0 ? Math.max(0, (Number(s.start) || 0) + delaySec) : Number(s.start) || 0;
        const nextEnd = delaySec > 0 ? Math.max(0, (Number(s.end) || 0) + delaySec) : Number(s.end) || 0;
        const nextText = useUppercase ? String(s.text ?? '').toUpperCase() : s.text;
        const nextWords = useUppercase && Array.isArray(s.words)
            ? s.words.map(w => ({
                ...w,
                ...(w.word !== undefined ? { word: String(w.word).toUpperCase() } : {}),
                ...(w.text !== undefined ? { text: String(w.text).toUpperCase() } : {}),
            }))
            : s.words;
        return {
            ...s,
            start: nextStart,
            end: nextEnd,
            text: nextText,
            ...(nextWords !== undefined ? { words: nextWords } : {}),
        };
    });

    const segmentsWithWords = ReelsSubtitleProcessor.srtToSegmentsWithWords(
        preparedSegments.map(s => ({ ...s, _timeUnit: 'sec' }))
    );

    return ReelsSubtitleProcessor.generateEnhancedASS(segmentsWithWords, styleObj, {
        videoW: width,
        videoH: height,
        karaokeHighlight,
        duration: targetDuration,
        watermarks: Array.isArray(plan.watermarks) ? plan.watermarks : [],
    });
}

function isImagePath(filePath) {
    return /\.(png|jpe?g|webp|bmp)$/i.test(String(filePath || ''));
}

/**
 * Build FFmpeg command arguments for a validated task plan.
 * Executes inside `tempDir` so ASS and fonts paths are simple relative names (`subtitles.ass`, `fonts`).
 */
function buildFFmpegArgs(plan, tmpOutputPath, options = {}) {
    const {
        width,
        height,
        fps,
        quality,
        motion,
        bgPath,
        bgClipPool,
        contentVideoPath,
        audioPath,
        bgmPath,
        segments,
        subtitle,
        introDelaySec,
        voiceVolume,
        bgmVolume,
        targetDuration,
        binaries,
    } = plan;

    const qualityMap = {
        high: { crf: '15', preset: 'slow' },
        medium: { crf: '18', preset: 'medium' },
        low: { crf: '23', preset: 'fast' },
    };
    const q = qualityMap[quality] || qualityMap.medium;
    const durStr = targetDuration.toFixed(3);

    const inputs = ['-y'];
    const filterParts = [];
    let inputIdx = 0;

    const hasTextWatermarks = Array.isArray(plan.watermarks) && plan.watermarks.some(w => w && w.enabled !== false && w.type !== 'image' && String(w.text || '').trim());
    const hasAssOverlay = segments.length > 0 || Boolean(subtitle && subtitle.credit) || hasTextWatermarks;
    const assFilter = hasAssOverlay ? `,ass=filename=subtitles.ass:fontsdir=fonts` : '';

    // 1. Visual Inputs
    if (bgClipPool && bgClipPool.length > 0) {
        // Repeat clips from bgClipPool until total duration >= targetDuration
        const expandedClips = [];
        let accDur = 0;
        let safetyCounter = 0;
        while (accDur < targetDuration && safetyCounter < 200) {
            for (const clipPath of bgClipPool) {
                expandedClips.push(clipPath);
                const clipDur = isImagePath(clipPath)
                    ? 5.0
                    : (probeMediaDuration(binaries.ffprobe, clipPath) || 5.0);
                accDur += clipDur;
                safetyCounter++;
                if (accDur >= targetDuration || safetyCounter >= 200) break;
            }
        }

        const concatLabels = [];
        for (let i = 0; i < expandedClips.length; i++) {
            const clipPath = expandedClips[i];
            if (isImagePath(clipPath)) {
                inputs.push('-loop', '1', '-framerate', String(fps), '-t', '5', '-i', clipPath);
            } else {
                inputs.push('-i', clipPath);
            }
            const idx = inputIdx++;
            filterParts.push(
                `[${idx}:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,fps=${fps},format=yuv420p[vclip${i}]`
            );
            concatLabels.push(`[vclip${i}]`);
        }

        filterParts.push(
            `${concatLabels.join('')}concat=n=${expandedClips.length}:v=1:a=0,trim=duration=${durStr},setpts=PTS-STARTPTS${assFilter}[vout]`
        );
    } else {
        const primaryVisual = contentVideoPath || bgPath;
        if (isImagePath(primaryVisual)) {
            inputs.push('-loop', '1', '-framerate', String(fps), '-t', durStr, '-i', primaryVisual);
            const idx = inputIdx++;
            let motionFilter = `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,fps=${fps}`;
            if (motion === 'zoom_in' || motion === 'ken_burns') {
                const sw = Math.round(width * 1.16);
                const sh = Math.round(height * 1.16);
                motionFilter = `scale=${sw}:${sh}:force_original_aspect_ratio=increase,crop=${sw}:${sh},crop=w=${width}:h=${height}:x='(iw-ow)/2':y='(ih-oh)/2',setsar=1,fps=${fps}`;
            } else if (motion === 'pan_up') {
                const sw = Math.round(width * 1.12);
                const sh = Math.round(height * 1.12);
                motionFilter = `scale=${sw}:${sh}:force_original_aspect_ratio=increase,crop=${sw}:${sh},crop=w=${width}:h=${height}:x='(iw-ow)/2':y='(ih-oh)*max(0,1-t/${durStr})',setsar=1,fps=${fps}`;
            } else if (motion === 'pan_down') {
                const sw = Math.round(width * 1.12);
                const sh = Math.round(height * 1.12);
                motionFilter = `scale=${sw}:${sh}:force_original_aspect_ratio=increase,crop=${sw}:${sh},crop=w=${width}:h=${height}:x='(iw-ow)/2':y='(ih-oh)*min(1,t/${durStr})',setsar=1,fps=${fps}`;
            }
            filterParts.push(`[${idx}:v]${motionFilter},format=yuv420p${assFilter}[vout]`);
        } else {
            inputs.push('-stream_loop', '-1', '-t', durStr, '-i', primaryVisual);
            const idx = inputIdx++;
            filterParts.push(
                `[${idx}:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,fps=${fps},format=yuv420p${assFilter}[vout]`
            );
        }
    }

    // 2. Audio Inputs
    const introAudioHelper = (() => {
        try { return require('../src/reels-intro-audio.js'); } catch (_) { return null; }
    })();
    const introAudioClip = introAudioHelper?.buildIntroAudioClipForTask?.({
        overlays: plan.overlays || [],
        showIntro: true,
    }) || null;

    const introDelayMs = Math.max(0, Math.round((Number(introDelaySec) || 0) * 1000));
    const voiceDelayFilter = introDelayMs > 0 ? `adelay=${introDelayMs}|${introDelayMs},` : '';
    const voiceVolFilter = (Number.isFinite(Number(voiceVolume)) && Number(voiceVolume) !== 1)
        ? `,volume=${Number(voiceVolume).toFixed(2)}`
        : '';
    const effectiveBgmVol = Number.isFinite(Number(bgmVolume)) ? Math.max(0, Number(bgmVolume)) : 0.20;
    const audioMixLabels = [];

    if (audioPath) {
        inputs.push('-i', audioPath);
        const voiceIdx = inputIdx++;
        filterParts.push(
            `[${voiceIdx}:a]aresample=48000,${voiceDelayFilter}apad=whole_dur=${durStr},atrim=0:${durStr},asetpts=PTS-STARTPTS${voiceVolFilter}[voice]`
        );
        audioMixLabels.push('[voice]');
    }
    if (bgmPath) {
        inputs.push('-stream_loop', '-1', '-t', durStr, '-i', bgmPath);
        const bgmIdx = inputIdx++;
        const bgmVolFilter = (audioPath || Number.isFinite(Number(bgmVolume)))
            ? `,volume=${effectiveBgmVol.toFixed(2)}`
            : '';
        filterParts.push(
            `[${bgmIdx}:a]aresample=48000${bgmVolFilter},atrim=0:${durStr},asetpts=PTS-STARTPTS[bgm]`
        );
        audioMixLabels.push('[bgm]');
    }
    if (introAudioClip && introAudioClip.sourcePath && fs.existsSync(introAudioClip.sourcePath)) {
        inputs.push('-i', introAudioClip.sourcePath);
        const introIdx = inputIdx++;
        const gain = Math.max(0, Math.min(2, Number(introAudioClip.volume ?? 85) / 100));
        const durIntro = Math.max(0.4, Number(introAudioClip.duration) || 2.5);
        const delayMs = Math.max(0, Math.round((Number(introAudioClip.timelineStart) || 0) * 1000));
        const metaDur = introAudioClip.trackId && introAudioHelper?.getIntroAudioTrackMeta?.(introAudioClip.trackId)?.durationSec;
        const effDur = metaDur ? Math.min(durIntro, metaDur) : durIntro;
        const fadeOut = Math.max(0, Math.min(effDur * 0.75, Number(introAudioClip.fadeOut ?? 0.45)));
        const fadeFilter = fadeOut > 0.02
            ? `,afade=t=out:st=${Math.max(0, effDur - fadeOut).toFixed(3)}:d=${fadeOut.toFixed(3)}`
            : '';
        filterParts.push(
            `[${introIdx}:a]aresample=48000,atrim=start=0:duration=${durIntro.toFixed(3)},asetpts=PTS-STARTPTS${fadeFilter},volume=${gain.toFixed(3)},adelay=${delayMs}|${delayMs},apad=whole_dur=${durStr},atrim=0:${durStr},asetpts=PTS-STARTPTS[introa]`
        );
        audioMixLabels.push('[introa]');
    }
    if (audioMixLabels.length > 1) {
        filterParts.push(
            `${audioMixLabels.join('')}amix=inputs=${audioMixLabels.length}:duration=first:dropout_transition=0:normalize=0,atrim=0:${durStr},asetpts=PTS-STARTPTS[aout]`
        );
    } else if (audioMixLabels.length === 1) {
        filterParts.push(`${audioMixLabels[0]}acopy[aout]`);
    } else {
        inputs.push('-f', 'lavfi', '-t', durStr, '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000');
        const silentIdx = inputIdx++;
        filterParts.push(`[${silentIdx}:a]atrim=0:${durStr},asetpts=PTS-STARTPTS[aout]`);
    }

    const filterComplex = filterParts.join(';');

    const resolvedEncoder = options.forceCpuFallback
        ? {
            vcodec: 'libx264',
            preset: 'veryfast',
            encoderArgs: ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', q.crf],
        }
        : (plan.videoEncoder || {
            vcodec: 'libx264',
            preset: q.preset,
            encoderArgs: ['-c:v', 'libx264', '-preset', q.preset, '-crf', q.crf],
        });

    return [
        ...inputs,
        '-filter_complex', filterComplex,
        '-map', '[vout]',
        '-map', '[aout]',
        ...resolvedEncoder.encoderArgs,
        '-pix_fmt', 'yuv420p',
        '-r', String(fps),
        '-c:a', 'aac',
        '-ar', '48000',
        '-ac', '2',
        '-b:a', (resolvedEncoder && resolvedEncoder.audioBitrate) || plan.audioBitrate || '192k',
        '-movflags', '+faststart',
        '-t', durStr,
        '-f', 'mp4',
        tmpOutputPath,
    ];
}

/**
 * Locate Electron binary for headless WYSIWYG rendering (§3.2)
 */
function findElectronBinary() {
    if (process.env.VIDEOKIT_DISABLE_ELECTRON === '1') {
        return null;
    }
    if (process.env.VIDEOKIT_ELECTRON_PATH && fs.existsSync(process.env.VIDEOKIT_ELECTRON_PATH)) {
        return process.env.VIDEOKIT_ELECTRON_PATH;
    }
    if (process.versions && process.versions.electron && process.execPath && fs.existsSync(process.execPath)) {
        return process.execPath;
    }
    try {
        const electronBin = require('electron');
        if (typeof electronBin === 'string' && fs.existsSync(electronBin)) {
            return electronBin;
        }
    } catch {}
    return null;
}

/**
 * Run headless WYSIWYG export via Electron hidden BrowserWindow (`electron/isolated-wysiwyg-renderer.html`)
 */
function runElectronWysiwygWorker(plan, cliArgs, tmpOutputPath, tempDir) {
    const electronBin = findElectronBinary();
    if (!electronBin) {
        return Promise.resolve({ usedElectron: false, reason: 'electron_binary_not_found' });
    }
    const mainJsPath = path.resolve(__dirname, '..', 'electron', 'main.js');
    if (!fs.existsSync(mainJsPath)) {
        return Promise.resolve({ usedElectron: false, reason: 'electron_main_not_found' });
    }

    const segmentsWithWords = ReelsSubtitleProcessor.srtToSegmentsWithWords(
        plan.segments.map(s => ({ ...s, _timeUnit: 'sec' }))
    );
    const qualityCrfMap = { high: 15, medium: 18, low: 23 };
    const qualityPresetMap = { high: 'slow', medium: 'medium', low: 'faster' };

    const cliIntroHelper = (() => {
        try { return require('../src/reels-intro-audio.js'); } catch (_) { return null; }
    })();
    const cliIntroAudioClip = cliIntroHelper?.buildIntroAudioClipForTask?.({
        overlays: plan.overlays || [],
        showIntro: true,
    }) || null;

    const jobPayload = {
        taskId: plan.taskId,
        timeoutSec: Number(cliArgs.timeout || 600),
        quiet: Boolean(cliArgs.quiet),
        params: {
            style: {
                ...plan.subtitle,
                font_family: plan.fontInfo.fontFamily,
            },
            showSubtitle: plan.showSubtitle !== false,
            showIntro: true,
            segments: segmentsWithWords,
            overlays: plan.overlays || [],
            watermarks: plan.watermarks || [],
            insertAudioClips: cliIntroAudioClip ? [cliIntroAudioClip] : [],
            backgroundPath: plan.bgPath || '',
            bgMode: (plan.bgClipPool && plan.bgClipPool.length > 0) ? 'multi' : 'single',
            bgClipPool: plan.bgClipPool || [],
            contentVideoPath: plan.contentVideoPath || null,
            voicePath: plan.audioPath || '',
            bgmPath: plan.bgmPath || '',
            voiceDelay: plan.introDelaySec || 0,
            ...(plan.voiceVolume !== undefined ? { voiceVolume: plan.voiceVolume } : {}),
            ...(plan.bgVolume !== undefined ? { bgVolume: plan.bgVolume } : {}),
            ...(plan.bgmVolume !== undefined ? { bgmVolume: plan.bgmVolume } : {}),
            outputPath: tmpOutputPath,
            targetWidth: plan.width,
            targetHeight: plan.height,
            fps: plan.fps,
            customDuration: plan.bodyDuration > 0
                ? plan.bodyDuration
                : ((plan.hasActiveIntroOverlay && !plan.audioPath && !plan.contentVideoPath && plan.targetDuration > 0)
                    ? Math.max(0.01, plan.targetDuration - (plan.introDelaySec || 0))
                    : plan.targetDuration),
            crf: (plan.videoEncoder && plan.videoEncoder.crf !== undefined)
                ? Number(plan.videoEncoder.crf)
                : (plan.crf != null ? Number(plan.crf) : (qualityCrfMap[plan.quality] || 18)),
            ...(plan.videoEncoder && plan.videoEncoder.videoBitrateMbps ? { targetBitrateMbps: plan.videoEncoder.videoBitrateMbps, maxBitrateMbps: plan.videoEncoder.maxBitrateMbps } : {}),
            audioBitrate: (plan.videoEncoder && plan.videoEncoder.audioBitrate) || plan.audioBitrate || '192k',
            qualityPreset: (plan.videoEncoder && plan.videoEncoder.vcodec === 'libx264' && plan.videoEncoder.preset)
                ? plan.videoEncoder.preset
                : (qualityPresetMap[plan.quality] || 'medium'),
            useGPU: Boolean(plan.videoEncoder && plan.videoEncoder.useGPU),
            vcodec: (plan.videoEncoder && plan.videoEncoder.vcodec) || 'libx264',
            nvencPreset: (plan.videoEncoder && plan.videoEncoder.nvencPreset) || 'p4',
            cpuFallbackPreset: (plan.videoEncoder && plan.videoEncoder.cpuFallbackPreset) || 'veryfast',
            ...(plan.noVoiceDuration > 0 ? { noVoiceDuration: plan.noVoiceDuration } : {}),
        },
    };

    const jobFile = path.join(tempDir, 'wysiwyg-job.json');
    fs.writeFileSync(jobFile, JSON.stringify(jobPayload, null, 2), 'utf-8');

    return new Promise((resolve, reject) => {
        const env = { ...process.env };
        delete env.ELECTRON_RUN_AS_NODE;

        let cmd = electronBin;
        let args = [mainJsPath, '--headless-wysiwyg-worker', jobFile];

        if (process.platform === 'linux' && !env.DISPLAY && !env.WAYLAND_DISPLAY) {
            const xvfbProbe = spawnSync('xvfb-run', ['--help'], { stdio: 'ignore', timeout: 3000 });
            if (!xvfbProbe.error && xvfbProbe.status === 0) {
                cmd = 'xvfb-run';
                args = ['-a', electronBin, '--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', mainJsPath, '--headless-wysiwyg-worker', jobFile];
            } else {
                args = ['--headless', '--ozone-platform=headless', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage', mainJsPath, '--headless-wysiwyg-worker', jobFile];
            }
        }

        let timedOut = false;
        let stderrTail = '';
        const child = spawn(cmd, args, {
            cwd: path.resolve(__dirname, '..'),
            env,
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
        });

        const timeoutMs = Math.max(1, Number(cliArgs.timeout || 600)) * 1000;
        const timer = setTimeout(() => {
            timedOut = true;
            try { child.kill('SIGKILL'); } catch {}
        }, timeoutMs);

        child.stdout.on('data', (chunk) => {
            const lines = chunk.toString('utf-8').split(/\r?\n/).filter(Boolean);
            for (const line of lines) {
                if (line.startsWith('{"status":"progress"') && !cliArgs.quiet) {
                    process.stdout.write(line + '\n');
                }
            }
        });

        child.stderr.on('data', (chunk) => {
            stderrTail = (stderrTail + chunk.toString('utf-8')).slice(-4000);
        });

        child.on('error', (err) => {
            clearTimeout(timer);
            resolve({ usedElectron: false, reason: err.message });
        });

        child.on('close', (code) => {
            clearTimeout(timer);
            if (timedOut) {
                return reject(
                    new CLIError(
                        'RENDER_TIMEOUT',
                        `WYSIWYG render timed out after ${cliArgs.timeout || 600}s`,
                        EXIT_CODES.RENDER_ERROR,
                        plan.taskId
                    )
                );
            }
            if (code === 0 && fs.existsSync(tmpOutputPath) && fs.statSync(tmpOutputPath).size > 0) {
                return resolve({ usedElectron: true });
            }
            resolve({ usedElectron: false, reason: `exit_${code}: ${stderrTail.slice(-300)}` });
        });
    });
}

/**
 * Render a single Reels task
 */
async function renderReelsTask(taskFilePath, cliArgs = {}, isBatch = false) {
    const plan = validateTaskFile(taskFilePath, cliArgs);
    const { taskId, width, height, targetDuration, outputPath, binaries, fontInfo, engine, engineReason } = plan;

    const outDir = path.dirname(outputPath);
    fs.mkdirSync(outDir, { recursive: true });

    // Check existing output file
    if (fs.existsSync(outputPath)) {
        const stat = fs.statSync(outputPath);
        if (stat.size > 0) {
            if (cliArgs.skipExisting) {
                const skippedResult = {
                    status: 'ok',
                    skipped: true,
                    task: taskId,
                    engine,
                    engine_reason: engineReason,
                    output: outputPath,
                    duration: targetDuration,
                    width,
                    height,
                };
                if (!isBatch) {
                    emitStdoutJson(skippedResult);
                }
                return { ...skippedResult, status: 'skipped' };
            }
            if (!cliArgs.overwrite && !cliArgs.dryRun) {
                throw new CLIError(
                    'OUTPUT_EXISTS',
                    `Output file already exists: ${outputPath} (pass --overwrite to replace or --skip-existing to skip)`,
                    EXIT_CODES.GENERAL_ERROR,
                    taskId
                );
            }
        }
    }

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), `videokit-cli-${taskId}-`));
    const fontsDir = path.join(tempDir, 'fonts');
    fs.mkdirSync(fontsDir, { recursive: true });

    for (const fontFile of fontInfo.fontFiles) {
        const destFont = path.join(fontsDir, path.basename(fontFile));
        if (!fs.existsSync(destFont)) {
            try {
                fs.copyFileSync(fontFile, destFont);
            } catch {
                // Ignore copy errors if unreadable system font
            }
        }
    }

    const assContent = buildTaskASS(plan);
    const assPath = path.join(tempDir, 'subtitles.ass');
    fs.writeFileSync(assPath, assContent, 'utf-8');

    if (cliArgs.keepTemp) {
        logStderr(`[videokit-cli] Kept temp directory: ${tempDir}`);
        logStderr(`[videokit-cli] Generated ASS file: ${assPath}`);
    }

    const tmpOutputPath = `${outputPath}.tmp`;
    const ffmpegArgs = buildFFmpegArgs(plan, tmpOutputPath);
    if (Array.isArray(plan.watermarkSummary) && plan.watermarkSummary.length > 0) {
        logStderr(`[videokit-cli] 🏷️ 导出署名: ${plan.watermarkSummary.join(' | ')}`);
    }

    const droppedFeatures = Array.isArray(plan.droppedFeatures) && plan.droppedFeatures.length > 0
        ? plan.droppedFeatures
        : getWysiwygDroppedFeatures(plan);
    const electronBin = findElectronBinary();
    const allowAssFallback = Boolean(
        (cliArgs && (cliArgs.allowAssFallback === true || cliArgs.allow_ass_fallback === true))
        || process.env.VIDEOKIT_WYSIWYG_BACKEND === 'ass-fallback'
    );

    if (cliArgs.dryRun) {
        logStderr(`[videokit-cli] [dry-run] [engine=${engine} reason=${engineReason}] ${binaries.ffmpeg} ${ffmpegArgs.map(a => (/\s/.test(a) ? `"${a}"` : a)).join(' ')}`);
        if (!cliArgs.keepTemp) {
            try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
        }
        const dryResult = {
            status: 'ok',
            dry_run: true,
            task: taskId,
            engine,
            requested_engine: engine,
            wysiwyg_backend_ready: Boolean(electronBin),
            engine_reason: engineReason,
            ...(engine === 'wysiwyg' && droppedFeatures.length > 0 ? { dropped_features_if_ass: droppedFeatures } : {}),
            preset: plan.preset || null,
            intro_preset: plan.introPreset || null,
            intro_layout: plan.introLayout || null,
            intro_delay_sec: plan.introDelaySec || 0,
            watermarks: plan.watermarkSummary || [],
            uses_elevenlabs: Boolean(plan.usesElevenLabs),
            output: outputPath,
            duration: targetDuration,
            width,
            height,
        };
        if (!isBatch) {
            emitStdoutJson(dryResult);
        }
        return dryResult;
    }

    try {
        if (fs.existsSync(tmpOutputPath)) {
            fs.unlinkSync(tmpOutputPath);
        }
    } catch {}

    let actualEngine = engine;
    let fallbackFrom = null;
    let fallbackReason = null;

    // If routed to 'wysiwyg', require Electron headless Chromium Canvas worker unless ASS fallback is explicitly opted in
    if (engine === 'wysiwyg') {
        const cleanupOnFail = () => {
            if (!cliArgs.keepTemp) {
                try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
            }
        };

        if (process.env.VIDEOKIT_WYSIWYG_BACKEND === 'ass-fallback') {
            actualEngine = 'ass';
            fallbackFrom = 'wysiwyg';
            fallbackReason = 'VIDEOKIT_WYSIWYG_BACKEND=ass-fallback';
        } else {
            const wysiwygRes = await runElectronWysiwygWorker(plan, cliArgs, tmpOutputPath, tempDir);
            if (wysiwygRes && wysiwygRes.usedElectron) {
                try {
                    if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);
                    fs.renameSync(tmpOutputPath, outputPath);
                } catch (renameErr) {
                    cleanupOnFail();
                    throw new CLIError('RENDER_FAILED', `Failed to finalize output file ${outputPath}: ${renameErr.message}`, EXIT_CODES.RENDER_ERROR, taskId);
                }
                cleanupOnFail();
                if (!cliArgs.quiet) {
                    emitStdoutJson({ status: 'progress', task: taskId, percent: 100 });
                }
                const actualDuration = probeMediaDuration(binaries.ffprobe, outputPath) || targetDuration;
                const finalResult = {
                    status: 'ok',
                    engine: 'wysiwyg',
                    requested_engine: 'wysiwyg',
                    actual_engine: 'wysiwyg',
                    engine_reason: engineReason,
                    preset: plan.preset || null,
                    intro_preset: plan.introPreset || null,
                    intro_layout: plan.introLayout || null,
                    intro_delay_sec: plan.introDelaySec || 0,
                    watermarks: plan.watermarkSummary || [],
                    uses_elevenlabs: Boolean(plan.usesElevenLabs),
                    output: outputPath,
                    duration: Math.round(actualDuration * 100) / 100,
                    width,
                    height,
                };
                if (!isBatch) {
                    emitStdoutJson(finalResult);
                }
                return { ...finalResult, task: taskId };
            }

            const rawFailReason = (wysiwygRes && wysiwygRes.reason) || 'wysiwyg_unavailable';
            const missingRuntime = rawFailReason === 'electron_binary_not_found' || rawFailReason === 'electron_main_not_found';
            if (!allowAssFallback) {
                cleanupOnFail();
                const droppedDesc = droppedFeatures.length > 0 ? droppedFeatures.join(', ') : engineReason;
                if (missingRuntime) {
                    throw new CLIError(
                        'WYSIWYG_UNAVAILABLE',
                        `Task '${taskId}' requires WYSIWYG Canvas engine (${engineReason}) because ASS cannot render [${droppedDesc}], but Electron runtime was not found (${rawFailReason}). Install Electron/Xvfb (run 'videokit-cli doctor') or pass --allow-ass-fallback to explicitly downgrade to ASS.`,
                        EXIT_CODES.RESOURCE_NOT_FOUND,
                        taskId
                    );
                }
                throw new CLIError(
                    'WYSIWYG_RENDER_FAILED',
                    `WYSIWYG Electron render failed for task '${taskId}' (${rawFailReason}). Dropped if downgraded: [${droppedDesc}]. Run 'videokit-cli doctor' to inspect Chromium/Xvfb/fonts, or pass --allow-ass-fallback to force ASS.`,
                    EXIT_CODES.RENDER_ERROR,
                    taskId
                );
            }

            actualEngine = 'ass';
            fallbackFrom = 'wysiwyg';
            fallbackReason = rawFailReason;
        }

        if (actualEngine === 'ass') {
            const dropSummary = droppedFeatures.length > 0 ? droppedFeatures.join(', ') : engineReason;
            logStderr(`[videokit-cli] ⚠️ WARNING [task=${taskId}]: WYSIWYG engine unavailable (${fallbackReason}); explicitly falling back to ASS (--allow-ass-fallback). Canvas-only features WILL BE DROPPED: ${dropSummary}`);
        }
    }

    return new Promise((resolve, reject) => {
        let timedOut = false;
        let lastProgressPercent = -1;
        let stderrTail = '';

        const child = spawn(binaries.ffmpeg, ffmpegArgs, {
            cwd: tempDir,
            stdio: ['ignore', 'ignore', 'pipe'],
            windowsHide: true,
        });

        const timeoutMs = Math.max(1, Number(cliArgs.timeout || 600)) * 1000;
        const timer = setTimeout(() => {
            timedOut = true;
            try {
                child.kill('SIGKILL');
            } catch {}
        }, timeoutMs);

        if (!cliArgs.quiet) {
            emitStdoutJson({ status: 'progress', task: taskId, percent: 0 });
            lastProgressPercent = 0;
        }

        child.stderr.on('data', (chunk) => {
            const text = chunk.toString('utf-8');
            stderrTail = (stderrTail + text).slice(-4000);

            if (!cliArgs.quiet && targetDuration > 0) {
                const timeMatch = text.match(/time=(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/);
                if (timeMatch) {
                    const sec =
                        parseInt(timeMatch[1], 10) * 3600 +
                        parseInt(timeMatch[2], 10) * 60 +
                        parseFloat(timeMatch[3]);
                    const pct = Math.min(99, Math.max(0, Math.floor((sec / targetDuration) * 100)));
                    if (pct >= lastProgressPercent + 10) {
                        lastProgressPercent = pct;
                        emitStdoutJson({ status: 'progress', task: taskId, percent: pct });
                    }
                }
            }
        });

        const cleanupTemp = () => {
            if (!cliArgs.keepTemp) {
                try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
            }
        };

        const cleanupTmpOutput = () => {
            try {
                if (fs.existsSync(tmpOutputPath)) {
                    fs.unlinkSync(tmpOutputPath);
                }
            } catch {}
        };

        child.on('error', (err) => {
            clearTimeout(timer);
            cleanupTmpOutput();
            cleanupTemp();
            reject(new CLIError('RENDER_FAILED', `FFmpeg spawn error: ${err.message}`, EXIT_CODES.RENDER_ERROR, taskId));
        });

        child.on('close', (code) => {
            clearTimeout(timer);

            if (timedOut) {
                cleanupTmpOutput();
                cleanupTemp();
                return reject(
                    new CLIError(
                        'RENDER_TIMEOUT',
                        `FFmpeg render timed out after ${cliArgs.timeout || 600}s`,
                        EXIT_CODES.RENDER_ERROR,
                        taskId
                    )
                );
            }

            if (code !== 0) {
                cleanupTmpOutput();
                if (!cliArgs._retriedCpuFallback && plan.videoEncoder && plan.videoEncoder.vcodec === 'h264_nvenc') {
                    cleanupTemp();
                    logStderr(`[videokit-cli] h264_nvenc failed (code=${code}), automatically falling back to libx264 -preset veryfast`);
                    renderReelsTask(taskFilePath, { ...cliArgs, vcodec: 'libx264', preset: 'veryfast', useGpu: false, _retriedCpuFallback: true }, isBatch)
                        .then(resolve)
                        .catch(reject);
                    return;
                }
                cleanupTemp();
                const lastLines = stderrTail.trim().split(/\r?\n/).slice(-5).join(' | ');
                return reject(
                    new CLIError(
                        'RENDER_FAILED',
                        `FFmpeg exited with code ${code}: ${lastLines}`,
                        EXIT_CODES.RENDER_ERROR,
                        taskId
                    )
                );
            }

            if (!fs.existsSync(tmpOutputPath) || fs.statSync(tmpOutputPath).size === 0) {
                cleanupTmpOutput();
                cleanupTemp();
                return reject(
                    new CLIError(
                        'RENDER_FAILED',
                        'FFmpeg produced an empty or missing output file',
                        EXIT_CODES.RENDER_ERROR,
                        taskId
                    )
                );
            }

            try {
                if (fs.existsSync(outputPath)) {
                    fs.unlinkSync(outputPath);
                }
                fs.renameSync(tmpOutputPath, outputPath);
            } catch (renameErr) {
                cleanupTmpOutput();
                cleanupTemp();
                return reject(
                    new CLIError(
                        'RENDER_FAILED',
                        `Failed to finalize output file ${outputPath}: ${renameErr.message}`,
                        EXIT_CODES.RENDER_ERROR,
                        taskId
                    )
                );
            }

            cleanupTemp();

            if (!cliArgs.quiet && lastProgressPercent < 100) {
                emitStdoutJson({ status: 'progress', task: taskId, percent: 100 });
            }

            const actualDuration = probeMediaDuration(binaries.ffprobe, outputPath) || targetDuration;
            const finalResult = {
                status: 'ok',
                engine: actualEngine,
                requested_engine: engine,
                actual_engine: actualEngine,
                ...(fallbackFrom ? {
                    fallback_from: fallbackFrom,
                    fallback_reason: fallbackReason,
                    dropped_features: droppedFeatures,
                } : {}),
                engine_reason: engineReason,
                preset: plan.preset || null,
                intro_preset: plan.introPreset || null,
                intro_layout: plan.introLayout || null,
                intro_delay_sec: plan.introDelaySec || 0,
                watermarks: plan.watermarkSummary || [],
                uses_elevenlabs: Boolean(plan.usesElevenLabs),
                output: outputPath,
                duration: Math.round(actualDuration * 100) / 100,
                width,
                height,
            };

            if (!isBatch) {
                emitStdoutJson(finalResult);
            }

            resolve({
                ...finalResult,
                task: taskId,
            });
        });
    });
}

/**
 * Run batch Reels tasks from a directory or batch manifest JSON file
 */
async function runBatchReels(batchInput, cliArgs = {}) {
    const absBatch = path.resolve(batchInput);
    if (!fs.existsSync(absBatch)) {
        throw new CLIError('FILE_NOT_FOUND', `Batch path not found: ${absBatch}`, EXIT_CODES.RESOURCE_NOT_FOUND);
    }

    const stat = fs.statSync(absBatch);
    let taskFiles = [];
    let batchId = new Date().toISOString().slice(0, 10) + '-batch';

    if (stat.isDirectory()) {
        batchId = path.basename(absBatch) || batchId;
        const entries = fs.readdirSync(absBatch)
            .filter(name => name.toLowerCase().endsWith('.json') && name.toLowerCase() !== 'manifest.json')
            .sort();
        taskFiles = entries.map(name => path.join(absBatch, name));
    } else {
        let parsed;
        try {
            parsed = JSON.parse(fs.readFileSync(absBatch, 'utf-8').replace(/^\uFEFF/, ''));
        } catch (err) {
            throw new CLIError('INVALID_JSON', `Invalid batch manifest JSON: ${err.message}`, EXIT_CODES.VALIDATION_ERROR);
        }
        const baseDir = path.dirname(absBatch);
        if (Array.isArray(parsed)) {
            taskFiles = parsed.map((item, idx) =>
                typeof item === 'string'
                    ? resolveTaskPath(item, baseDir, `tasks[${idx}]`)
                    : null
            ).filter(Boolean);
        } else if (parsed && typeof parsed === 'object') {
            if (parsed.batch_id) batchId = String(parsed.batch_id);
            if (Array.isArray(parsed.tasks)) {
                taskFiles = parsed.tasks.map((item, idx) => {
                    if (typeof item === 'string') {
                        return resolveTaskPath(item, baseDir, `tasks[${idx}]`);
                    }
                    if (item && typeof item === 'object' && typeof item.task === 'string') {
                        return resolveTaskPath(item.task, baseDir, `tasks[${idx}].task`);
                    }
                    throw new CLIError('INVALID_SCHEMA', `Invalid batch task entry at tasks[${idx}]`, EXIT_CODES.VALIDATION_ERROR);
                });
            }
        }
    }

    if (taskFiles.length === 0) {
        throw new CLIError('INVALID_SCHEMA', `No task JSON files found in batch input: ${absBatch}`, EXIT_CODES.VALIDATION_ERROR);
    }

    const outDir = path.resolve(cliArgs.outputDir || './out');
    fs.mkdirSync(outDir, { recursive: true });

    const results = new Array(taskFiles.length);
    let succeeded = 0;
    let failed = 0;
    let aborted = false;
    let nextIdx = 0;
    const concurrency = Math.max(1, Math.min(cliArgs.jobs || 1, taskFiles.length));

    async function worker() {
        while (!aborted) {
            const idx = nextIdx++;
            if (idx >= taskFiles.length) break;
            const taskFile = taskFiles[idx];
            const fallbackId = path.basename(taskFile, path.extname(taskFile));
            try {
                const res = await renderReelsTask(
                    taskFile,
                    { ...cliArgs, outputDir: outDir, output: null },
                    true
                );
                succeeded++;
                results[idx] = {
                    task: res.task || fallbackId,
                    status: res.status || 'ok',
                    engine: res.actual_engine || res.engine || null,
                    requested_engine: res.requested_engine || null,
                    ...(res.fallback_from ? {
                        fallback_from: res.fallback_from,
                        fallback_reason: res.fallback_reason,
                        dropped_features: res.dropped_features || [],
                    } : {}),
                    output: res.output,
                    duration: res.duration,
                };
            } catch (err) {
                failed++;
                const taskId = (err && err.taskId) || fallbackId;
                const code = (err && err.code) || 'RENDER_FAILED';
                const message = (err && err.message) || String(err);
                emitStderrJson({
                    status: 'error',
                    code,
                    message,
                    task: taskId,
                });
                results[idx] = {
                    task: taskId,
                    status: 'error',
                    code,
                    error: message,
                };
                if (cliArgs.failFast) {
                    aborted = true;
                    break;
                }
            }
        }
    }

    const workers = [];
    for (let w = 0; w < concurrency; w++) {
        workers.push(worker());
    }
    await Promise.all(workers);

    const finalResults = results.filter(Boolean);
    const fallbackCount = finalResults.filter(r => r && r.fallback_from).length;
    const manifestPath = path.join(outDir, 'manifest.json');
    const manifestData = {
        batch_id: batchId,
        total: taskFiles.length,
        succeeded,
        failed,
        fallback_count: fallbackCount,
        results: finalResults,
    };
    fs.writeFileSync(manifestPath, JSON.stringify(manifestData, null, 2) + '\n', 'utf-8');

    if (failed > 0) {
        emitStdoutJson({
            status: 'error',
            manifest: manifestPath,
            total: taskFiles.length,
            succeeded,
            failed,
            fallback_count: fallbackCount,
        });
        process.exitCode = EXIT_CODES.GENERAL_ERROR;
        return manifestData;
    }

    emitStdoutJson({
        status: 'ok',
        manifest: manifestPath,
        total: taskFiles.length,
        succeeded,
        failed: 0,
        fallback_count: fallbackCount,
    });
    return manifestData;
}

/**
 * Load headless config file + environment variable overrides (§5)
 */
function loadHeadlessConfig(configPathRaw) {
    const defaultPath = path.join(os.homedir(), '.config', 'videokit', 'config.json');
    const configPath = configPathRaw ? path.resolve(configPathRaw) : defaultPath;
    let fileCfg = {};
    if (fs.existsSync(configPath)) {
        try {
            fileCfg = JSON.parse(fs.readFileSync(configPath, 'utf-8').replace(/^\uFEFF/, ''));
        } catch (err) {
            throw new CLIError('INVALID_JSON', `Failed to parse config file ${configPath}: ${err.message}`, EXIT_CODES.VALIDATION_ERROR);
        }
    }

    return {
        elevenlabs_api_key: process.env.ELEVENLABS_API_KEY || fileCfg.elevenlabs_api_key || '',
        deepgram_api_key: process.env.DEEPGRAM_API_KEY || fileCfg.deepgram_api_key || '',
        gladia_api_key: process.env.GLADIA_API_KEY || fileCfg.gladia_api_key || '',
        groq_api_key: process.env.GROQ_API_KEY || fileCfg.groq_api_key || '',
        default_voice_id: fileCfg.default_voice_id || '',
        default_model: fileCfg.default_model || 'eleven_multilingual_v2',
        http_proxy: process.env.HTTP_PROXY || process.env.HTTPS_PROXY || fileCfg.http_proxy || '',
    };
}

/**
 * Run TTS subcommand (`videokit-cli tts --task <tts-task.json>`)
 */
async function runTtsCommand(taskFilePath, cliArgs = {}) {
    const absTaskPath = path.resolve(taskFilePath);
    if (!fs.existsSync(absTaskPath)) {
        throw new CLIError('FILE_NOT_FOUND', `TTS task file not found: ${absTaskPath}`, EXIT_CODES.RESOURCE_NOT_FOUND);
    }

    let task;
    try {
        task = JSON.parse(fs.readFileSync(absTaskPath, 'utf-8').replace(/^\uFEFF/, ''));
    } catch (err) {
        throw new CLIError('INVALID_JSON', `Invalid JSON in TTS task file: ${err.message}`, EXIT_CODES.VALIDATION_ERROR);
    }

    const taskId = String(task.id || path.basename(absTaskPath, path.extname(absTaskPath)) || '0001');
    const cfg = loadHeadlessConfig(cliArgs.config);
    const apiKey = task.api_key || cfg.elevenlabs_api_key;
    if (!apiKey) {
        throw new CLIError(
            'API_KEY_MISSING',
            'Missing ElevenLabs API key. Set ELEVENLABS_API_KEY or configure ~/.config/videokit/config.json',
            EXIT_CODES.API_KEY_MISSING,
            taskId
        );
    }

    const text = String(task.text || '').trim();
    const voiceId = String(task.voice_id || cfg.default_voice_id || '').trim();
    if (!text || !voiceId) {
        throw new CLIError(
            'INVALID_SCHEMA',
            'TTS task requires non-empty "text" and "voice_id"',
            EXIT_CODES.VALIDATION_ERROR,
            taskId
        );
    }

    const taskDir = path.dirname(absTaskPath);
    const outDir = path.resolve(cliArgs.outputDir || './out');
    fs.mkdirSync(outDir, { recursive: true });
    const outputAudioPath = cliArgs.output
        ? path.resolve(cliArgs.output)
        : (task.output ? resolveTaskPath(task.output, taskDir, 'output', taskId) : path.join(outDir, `${taskId}.mp3`));

    if (cliArgs.dryRun) {
        emitStdoutJson({
            status: 'ok',
            dry_run: true,
            task: taskId,
            audioPath: outputAudioPath,
        });
        return;
    }

    const modelId = task.model_id || cfg.default_model || 'eleven_multilingual_v2';
    const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`;
    const response = await fetch(url, {
        method: 'POST',
        headers: {
            'xi-api-key': apiKey,
            'Content-Type': 'application/json',
            Accept: 'audio/mpeg',
        },
        body: JSON.stringify({
            text,
            model_id: modelId,
            voice_settings: {
                stability: typeof task.stability === 'number' ? task.stability : 0.5,
                similarity_boost: typeof task.similarity_boost === 'number' ? task.similarity_boost : 0.75,
            },
        }),
    });

    if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        throw new CLIError(
            'TTS_API_ERROR',
            `ElevenLabs API error (${response.status}): ${errBody.slice(0, 300)}`,
            EXIT_CODES.GENERAL_ERROR,
            taskId
        );
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    fs.mkdirSync(path.dirname(outputAudioPath), { recursive: true });
    fs.writeFileSync(outputAudioPath, buffer);

    emitStdoutJson({
        status: 'ok',
        task: taskId,
        audioPath: outputAudioPath,
    });
}

function parseSemverTag(raw) {
    const cleaned = String(raw || '').trim().replace(/^v/i, '');
    const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/.exec(cleaned);
    if (!m) return null;
    return {
        raw: cleaned,
        major: Number(m[1]),
        minor: Number(m[2]),
        patch: Number(m[3]),
        pre: m[4] || '',
    };
}

function compareSemverStrings(a, b) {
    const pa = parseSemverTag(a);
    const pb = parseSemverTag(b);
    if (!pa && !pb) return 0;
    if (!pa) return -1;
    if (!pb) return 1;
    if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
    if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
    if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
    if (!pa.pre && pb.pre) return 1;
    if (pa.pre && !pb.pre) return -1;
    if (pa.pre === pb.pre) return 0;
    return pa.pre > pb.pre ? 1 : -1;
}

function parseGithubRepoSlug(remoteUrl) {
    const s = String(remoteUrl || '').trim();
    const m = /(?:github\.com[:/])([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?\/?$/i.exec(s);
    if (m) {
        return { owner: m[1], repo: m[2] };
    }
    return { owner: 'golsaysea', repo: 'videokit-Y' };
}

function fetchGithubReleasesJson(owner, repo, userAgent) {
    if (!/^[A-Za-z0-9._-]+$/.test(owner) || !/^[A-Za-z0-9._-]+$/.test(repo)) {
        return Promise.reject(new Error('Invalid repository slug'));
    }
    return new Promise((resolve, reject) => {
        const req = https.get(
            {
                hostname: 'api.github.com',
                path: `/repos/${owner}/${repo}/releases?per_page=10`,
                headers: {
                    Accept: 'application/vnd.github+json',
                    'User-Agent': userAgent || 'videokit-cli',
                },
                timeout: 12000,
            },
            (res) => {
                let body = '';
                res.setEncoding('utf-8');
                res.on('data', (chunk) => {
                    if (body.length < 512 * 1024) body += chunk;
                });
                res.on('end', () => {
                    if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
                        try {
                            const parsed = JSON.parse(body);
                            resolve(Array.isArray(parsed) ? parsed : []);
                        } catch (e) {
                            reject(new Error(`Invalid JSON from GitHub releases API: ${e.message}`));
                        }
                    } else {
                        reject(new Error(`GitHub API HTTP ${res.statusCode || 0}`));
                    }
                });
            }
        );
        req.on('timeout', () => req.destroy(new Error('GitHub releases API timeout')));
        req.on('error', reject);
    });
}

function defaultExecGit(repoRoot, gitArgs) {
    return execFileSync('git', gitArgs, {
        cwd: repoRoot,
        encoding: 'utf-8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 60000,
        windowsHide: true,
    }).trim();
}

function defaultExecNpm(repoRoot, npmArgs) {
    // Prefer running npm-cli.js directly through Node so Windows and Linux never need shell: true
    const npmCliCandidates = [
        path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
        path.resolve(path.dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    ];
    const npmCliPath = npmCliCandidates.find((p) => fs.existsSync(p));
    if (npmCliPath) {
        return execFileSync(process.execPath, [npmCliPath, ...npmArgs], {
            cwd: repoRoot,
            encoding: 'utf-8',
            stdio: ['ignore', 'pipe', 'pipe'],
            timeout: 180000,
            windowsHide: true,
        });
    }
    return execFileSync('npm', npmArgs, {
        cwd: repoRoot,
        encoding: 'utf-8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 180000,
        windowsHide: true,
    });
}

async function runSelfUpdateCommand(args = {}, deps = {}) {
    const repoRoot = deps.repoRoot || path.resolve(__dirname, '..');
    const execGit = deps.execGit || ((gitArgs) => defaultExecGit(repoRoot, gitArgs));
    const execNpm = deps.execNpm || ((npmArgs) => defaultExecNpm(repoRoot, npmArgs));
    const readVersion = deps.getVersion || getPackageVersion;
    const currentVersion = readVersion();
    const allowBeta = Boolean(args.beta) || /-beta|-alpha|-rc/i.test(currentVersion);

    let remoteUrl = '';
    try {
        remoteUrl = execGit(['remote', 'get-url', 'origin']);
    } catch (_) {}
    const slug = parseGithubRepoSlug(remoteUrl);

    let branch = args.branch ? String(args.branch).trim() : '';
    if (!branch) {
        try {
            const cur = execGit(['rev-parse', '--abbrev-ref', 'HEAD']);
            if (cur && cur !== 'HEAD') branch = cur;
        } catch (_) {}
    }
    if (!branch) branch = 'main';
    if (!/^[A-Za-z0-9._/-]+$/.test(branch) || branch.startsWith('-')) {
        throw new CLIError('INVALID_ARGS', `Invalid git branch name: ${branch}`, EXIT_CODES.VALIDATION_ERROR);
    }

    let currentCommit = '';
    try {
        currentCommit = execGit(['rev-parse', '--short', 'HEAD']);
    } catch (_) {}

    let porcelain = '';
    try {
        porcelain = execGit(['status', '--porcelain']);
    } catch (_) {}
    const dirty = Boolean(porcelain);

    let latestRelease = null;
    let releaseWarning = '';
    const fetchReleases = deps.fetchReleases || ((owner, repo) => fetchGithubReleasesJson(owner, repo, `videokit-cli/${currentVersion}`));
    try {
        const releases = await fetchReleases(slug.owner, slug.repo);
        const candidates = (Array.isArray(releases) ? releases : [])
            .filter((r) => r && !r.draft && (allowBeta || !r.prerelease))
            .map((r) => ({
                tag: String(r.tag_name || '').trim(),
                version: String(r.tag_name || '').trim().replace(/^v/i, ''),
                prerelease: Boolean(r.prerelease),
                url: r.html_url || '',
                published_at: r.published_at || '',
            }))
            .filter((c) => parseSemverTag(c.version));
        candidates.sort((a, b) => compareSemverStrings(b.version, a.version));
        if (candidates.length > 0) latestRelease = candidates[0];
    } catch (err) {
        releaseWarning = err && err.message ? err.message : String(err);
    }

    // Fallback to git ls-remote tags if GitHub Releases API failed or was rate-limited
    if (!latestRelease) {
        try {
            const rawTags = execGit(['ls-remote', '--tags', 'origin']);
            const tagVers = String(rawTags || '')
                .split(/\r?\n/)
                .map((line) => line.split('\t')[1] || '')
                .filter((ref) => ref && !ref.endsWith('^{}'))
                .map((ref) => ref.replace(/^refs\/tags\//, '').trim())
                .filter((tag) => allowBeta || !/-beta|-alpha|-rc/i.test(tag))
                .map((tag) => ({
                    tag,
                    version: tag.replace(/^v/i, ''),
                    prerelease: /-beta|-alpha|-rc/i.test(tag),
                    url: `https://github.com/${slug.owner}/${slug.repo}/releases/tag/${tag}`,
                    published_at: '',
                }))
                .filter((c) => parseSemverTag(c.version));
            tagVers.sort((a, b) => compareSemverStrings(b.version, a.version));
            if (tagVers.length > 0) {
                latestRelease = tagVers[0];
                releaseWarning = '';
            }
        } catch (_) {}
    }

    const latestVersion = latestRelease ? latestRelease.version : currentVersion;
    const updateAvailable = Boolean(latestRelease && compareSemverStrings(latestVersion, currentVersion) > 0);

    if (args.check) {
        const report = {
            status: 'ok',
            mode: 'check',
            repo: `${slug.owner}/${slug.repo}`,
            branch,
            commit: currentCommit || null,
            dirty,
            beta_channel: allowBeta,
            current_version: currentVersion,
            latest_version: latestVersion,
            latest_tag: latestRelease ? latestRelease.tag : null,
            release_url: latestRelease ? latestRelease.url : null,
            update_available: updateAvailable,
            ...(releaseWarning ? { warning: releaseWarning } : {}),
        };
        if (!deps.silent) emitStdoutJson(report);
        return report;
    }

    if (dirty && !args.stash) {
        throw new CLIError(
            'DIRTY_WORKTREE',
            'Working tree has uncommitted local changes; re-run with --stash to auto-stash before updating.',
            EXIT_CODES.GENERAL_ERROR
        );
    }

    let stashed = false;
    if (dirty && args.stash) {
        execGit(['stash', 'push', '-u', '-m', `videokit-cli-update-${Date.now()}`]);
        stashed = true;
    }

    execGit(['fetch', '--tags', 'origin', branch]);
    const beforeCommit = execGit(['rev-parse', '--short', 'HEAD']);
    execGit(['pull', '--ff-only', 'origin', branch]);
    const afterCommit = execGit(['rev-parse', '--short', 'HEAD']);
    const pulledNewCommits = beforeCommit !== afterCommit;

    let depsInstalled = false;
    let builtDist = false;
    let changedFiles = [];
    if (pulledNewCommits) {
        try {
            const diffRaw = execGit(['diff', '--name-only', beforeCommit, afterCommit]);
            changedFiles = diffRaw ? diffRaw.split(/\r?\n/).filter(Boolean) : [];
        } catch (_) {}
    }

    const needNpmInstall = !fs.existsSync(path.join(repoRoot, 'node_modules'))
        || changedFiles.some((f) => f === 'package.json' || f === 'package-lock.json');
    if (needNpmInstall) {
        try {
            execNpm(['ci', '--omit=optional']);
        } catch (_) {
            execNpm(['install', '--omit=optional']);
        }
        depsInstalled = true;
    }

    const distIndexPath = path.join(repoRoot, 'dist', 'index.html');
    if (pulledNewCommits || !fs.existsSync(distIndexPath)) {
        execNpm(['run', 'build']);
        builtDist = true;
    }

    let stashConflict = false;
    if (stashed) {
        try {
            execGit(['stash', 'pop']);
        } catch (_) {
            stashConflict = true;
        }
    }

    const updatedVersion = readVersion();
    const result = {
        status: 'ok',
        mode: 'update',
        repo: `${slug.owner}/${slug.repo}`,
        branch,
        updated: pulledNewCommits || updatedVersion !== currentVersion,
        previous_version: currentVersion,
        current_version: updatedVersion,
        previous_commit: beforeCommit,
        current_commit: afterCommit,
        latest_release_tag: latestRelease ? latestRelease.tag : null,
        deps_installed: depsInstalled,
        dist_rebuilt: builtDist,
        stashed,
        stash_conflict: stashConflict,
        ...(releaseWarning ? { warning: releaseWarning } : {}),
    };
    if (!deps.silent) emitStdoutJson(result);
    return result;
}

async function runCloudPullCommand(opts = {}, deps = {}) {
    const cleanUrl = String(opts.url || '').trim();
    if (!cleanUrl) {
        throw new CLIError('INVALID_ARGS', 'Missing cloud URL (--url)', EXIT_CODES.VALIDATION_ERROR);
    }
    const cloudHub = deps.cloudHub || require('../electron/services/cloud-hub');
    const projectBatch = deps.projectBatch || require('../electron/services/projectBatch');
    const absOutDir = path.resolve(opts.outDir || './cloud_projects');
    fs.mkdirSync(absOutDir, { recursive: true });

    const matchesFilter = (item) => {
        if (!item) return false;
        if (opts.date && String(item.date || '').trim() !== String(opts.date).trim()) return false;
        if (opts.title && !String(item.title || '').toLowerCase().includes(String(opts.title).toLowerCase())) return false;
        return true;
    };

    const writePulledProject = (dlRes, fallbackName = 'cloud_project') => {
        const projObj = dlRes?.projectData || dlRes?.project || dlRes;
        const baseName = projectBatch.sanitizeExportName(dlRes?.resolved_title || projObj?.name || fallbackName, 'cloud_project');
        const datePrefix = String(projObj?.date || dlRes?.date || '').trim();
        const fileName = datePrefix && !baseName.startsWith(datePrefix) ? `${datePrefix}_${baseName}.json` : `${baseName}.json`;
        const destPath = path.join(absOutDir, fileName);
        fs.writeFileSync(destPath, JSON.stringify(projObj, null, 2), 'utf8');
        return {
            path: destPath,
            title: dlRes?.resolved_title || projObj?.name || baseName,
            tabsCount: dlRes?.tabs_count ?? dlRes?.tabCount ?? (Array.isArray(projObj?.tabs) ? projObj.tabs.length : 1),
            tasksCount: dlRes?.tasks_count ?? dlRes?.taskCount ?? 0,
        };
    };

    let candidates = [];
    const savedFiles = [];

    const isDirectOrDrive = /drive\.google\.com|docs\.google\.com|dropbox\.com|github\.com/i.test(cleanUrl)
        || /\.(?:json|reels-project\.json|vktpl)(?:$|\?)/i.test(cleanUrl);

    if (isDirectOrDrive) {
        const dl = await cloudHub.downloadCloudProject({
            url: cleanUrl,
            persist_local: false,
            list_only: Boolean(opts.downloadAll || opts.title || opts.date),
        });
        if (dl?.status === 'folder_listed') {
            candidates = (dl.projects || []).filter(matchesFilter);
        } else if (dl?.projectData || dl?.project) {
            savedFiles.push(writePulledProject(dl));
        }
    } else {
        const synced = await cloudHub.syncFromCloudHub({
            hub_url: cleanUrl,
            access_token: opts.token || '',
        });
        const dailyList = Array.isArray(synced?.daily_projects)
            ? synced.daily_projects
            : (Array.isArray(synced?.settings?.daily_projects) ? synced.settings.daily_projects : []);
        candidates = dailyList.filter(matchesFilter);
    }

    const toFetch = opts.downloadAll ? candidates : candidates.slice(0, 1);
    for (const item of toFetch) {
        if (!item?.url) continue;
        const dl = await cloudHub.downloadCloudProject({
            url: item.url,
            title: item.title,
            date: item.date,
            persist_local: false,
        });
        if (dl?.projectData || dl?.project) {
            savedFiles.push(writePulledProject(dl, item.title));
        }
    }

    return {
        status: 'ok',
        outDir: absOutDir,
        discoveredCount: candidates.length || savedFiles.length,
        downloadedCount: savedFiles.length,
        files: savedFiles,
        candidates: candidates.map(c => ({ title: c.title, date: c.date, category: c.category, url: c.url })),
    };
}

function runDoctorCheck() {
    let ffmpeg = null;
    let ffprobe = null;
    let ffmpegErr = null;
    try {
        const bins = resolveFFmpegBinaries(null);
        ffmpeg = bins.ffmpeg;
        ffprobe = bins.ffprobe;
    } catch (err) {
        ffmpegErr = err.message;
    }
    const nvencAvailable = ffmpeg ? probeCliHardwareEncoder(ffmpeg, 'h264_nvenc') : false;
    const electronPath = findElectronBinary();
    const mainJsExists = fs.existsSync(path.resolve(__dirname, '..', 'electron', 'main.js'));
    const hasDisplay = Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
    const xvfbAvailable = process.platform === 'linux'
        ? (() => {
            const p = spawnSync('xvfb-run', ['--help'], { stdio: 'ignore', timeout: 3000 });
            return !p.error && p.status === 0;
        })()
        : null;
    const wysiwygReady = Boolean(electronPath && mainJsExists);
    const scrollCount = Object.keys(REELS_SCROLL_PRESET_ID_MAP).filter(k => k.startsWith('sc-')).length;
    const subtitleCount = Object.keys(REELS_PRESET_ID_MAP).length;
    const overlayCount = Object.keys(REELS_OVERLAY_PRESET_ID_MAP).length;
    const introCatalog = buildIntroPresetCatalog();

    const recommendations = [];
    if (!ffmpeg) {
        recommendations.push('Install ffmpeg & ffprobe in PATH or set VIDEOKIT_FFMPEG_PATH / VIDEOKIT_FFPROBE_PATH');
    }
    if (!wysiwygReady) {
        recommendations.push(process.platform === 'linux'
            ? 'Install Electron (npm install --include=dev or npm install electron --no-save) + xvfb/Chromium shared libs (libgtk-3-0 libnss3 libasound2 libgbm1 xvfb) or set VIDEOKIT_ELECTRON_PATH so Canvas overlays/scroll/intros render with WYSIWYG parity'
            : 'Install Electron devDependencies (npm install) or set VIDEOKIT_ELECTRON_PATH to enable WYSIWYG Canvas engine');
    } else if (process.platform === 'linux' && !hasDisplay && !xvfbAvailable) {
        recommendations.push('Install xvfb (apt install xvfb) on headless Linux servers for most reliable Electron Canvas rendering (currently falling back to --ozone-platform=headless)');
    }

    return {
        status: (ffmpeg && wysiwygReady) ? 'ok' : (ffmpeg ? 'partial' : 'error'),
        version: getPackageVersion(),
        platform: process.platform,
        arch: process.arch,
        ffmpeg: ffmpeg || null,
        ffprobe: ffprobe || null,
        ...(ffmpegErr ? { ffmpeg_error: ffmpegErr } : {}),
        nvenc_available: nvencAvailable,
        wysiwyg_ready: wysiwygReady,
        electron_binary: electronPath || null,
        electron_main_found: mainJsExists,
        ...(process.platform === 'linux' ? { display_available: hasDisplay, xvfb_available: xvfbAvailable } : {}),
        presets_loaded: {
            subtitle: subtitleCount,
            scroll: scrollCount,
            overlay: overlayCount,
            intro: introCatalog.intro_count,
        },
        recommendations,
    };
}

/**
 * Main CLI entrypoint
 */
async function runCli(argv = process.argv.slice(2)) {
    try {
        const args = parseArgs(argv);

        if (args.version) {
            process.stdout.write(`videokit-cli ${getPackageVersion()}\n`);
            return EXIT_CODES.OK;
        }

        if (args.help || (!args.subcommand && argv.length === 0)) {
            printHelp();
            return EXIT_CODES.OK;
        }

        if (!args.subcommand) {
            throw new CLIError('INVALID_ARGS', 'Missing subcommand (expected: reels, table-init, project-batch, cloud-pull, validate, tts, presets, doctor, or update)', EXIT_CODES.VALIDATION_ERROR);
        }

        if (args.subcommand === 'doctor') {
            const report = runDoctorCheck();
            emitStdoutJson(report);
            return report.ffmpeg ? EXIT_CODES.OK : EXIT_CODES.RESOURCE_NOT_FOUND;
        }

        const resolveProjectSourceInput = async (projectArg, fallbackOutDir) => {
            const raw = String(projectArg || '').trim();
            if (!raw) return '';
            if (!/^https?:\/\//i.test(raw)) return raw;
            const cloudPullRes = await runCloudPullCommand({
                url: raw,
                outDir: fallbackOutDir || path.join(os.tmpdir(), 'videokit_cloud_pull'),
                title: args.title,
                date: args.date,
                token: args.token,
                downloadAll: false,
            });
            if (!cloudPullRes.files?.length) {
                throw new CLIError('FILE_NOT_FOUND', `No downloadable cloud project found at ${raw}`, EXIT_CODES.RESOURCE_NOT_FOUND);
            }
            return cloudPullRes.files[0].path;
        };

        if (args.subcommand === 'cloud-pull') {
            if (!args.url) {
                throw new CLIError('INVALID_ARGS', 'cloud-pull subcommand requires --url <hub-or-drive-url>', EXIT_CODES.VALIDATION_ERROR);
            }
            const pullResult = await runCloudPullCommand({
                url: args.url,
                outDir: args.outDir || args.outputDir || './cloud_projects',
                title: args.title,
                date: args.date,
                token: args.token,
                downloadAll: Boolean(args.downloadAll),
            });
            emitStdoutJson(pullResult);
            return EXIT_CODES.OK;
        }

        if (args.subcommand === 'table-init') {
            if (!args.project) {
                throw new CLIError('INVALID_ARGS', 'table-init subcommand requires --project <project.json|url>', EXIT_CODES.VALIDATION_ERROR);
            }
            const projectBatch = require('../electron/services/projectBatch');
            const projectPath = await resolveProjectSourceInput(args.project, args.tasksDir || path.dirname(path.resolve(args.out || 'batch.csv')));
            const initRes = projectBatch.initBatchTableFromProject({
                projectPath,
                dir: args.dir,
                videosDir: args.videosDir,
                audiosDir: args.audiosDir,
                srtsDir: args.srtsDir,
                txtsDir: args.txtsDir,
                bgmDir: args.bgmDir,
                tab: args.tab,
                reuseVideos: args.reuseVideos,
                templateOnly: args.templateOnly,
                outCsvPath: args.out || 'batch.csv',
            });
            emitStdoutJson(initRes);
            return EXIT_CODES.OK;
        }

        if (args.subcommand === 'project-batch') {
            if (!args.project) {
                throw new CLIError('INVALID_ARGS', 'project-batch subcommand requires --project <project.json|url>', EXIT_CODES.VALIDATION_ERROR);
            }
            const projectBatch = require('../electron/services/projectBatch');
            const resolvedOutDir = path.resolve(args.outputDir || './out');
            const projectPath = await resolveProjectSourceInput(args.project, args.tasksDir || path.join(resolvedOutDir, '_cloud_project'));
            let probeDurationFn = null;
            try {
                const bins = resolveFFmpegBinaries(null);
                if (bins?.ffprobe) {
                    probeDurationFn = (mediaPath) => probeMediaDuration(bins.ffprobe, mediaPath);
                }
            } catch (_) {}

            const buildRes = projectBatch.buildCliTasksFromProjectAndTable({
                projectPath,
                tablePath: args.table,
                dir: args.dir,
                videosDir: args.videosDir,
                audiosDir: args.audiosDir,
                srtsDir: args.srtsDir,
                txtsDir: args.txtsDir,
                bgm: args.bgm,
                bgmDir: args.bgmDir,
                reuseVideos: args.reuseVideos,
                tasksDir: args.tasksDir,
                outputDir: resolvedOutDir,
                tab: args.tab,
                sampleRow: args.sampleRow,
                width: args.width,
                height: args.height,
                fps: args.fps,
                quality: args.quality,
                crf: args.crf,
                videoBitrate: args.videoBitrate,
                audioBitrate: args.audioBitrate,
                fallbackFont: args.fallbackFont,
                noVoiceDuration: args.noVoiceDuration,
                strictPaths: args.strictPaths,
                probeDurationFn,
            });

            const blockingMissing = Array.isArray(buildRes.missingAssets)
                ? buildRes.missingAssets.filter(m => m && (m.required !== false || args.strictPaths))
                : [];
            if (blockingMissing.length > 0 && args.render) {
                throw new CLIError(
                    'FILE_NOT_FOUND',
                    `Cannot render project batch because required assets are missing (${blockingMissing.length}):\n` +
                    blockingMissing.map(m => `- Row ${m.row} (${m.task}) [${m.field}]: ${m.rawPath}`).join('\n'),
                    EXIT_CODES.RESOURCE_NOT_FOUND
                );
            }

            if (args.render) {
                const renderManifest = await runBatchReels(buildRes.manifestPath, {
                    ...args,
                    outputDir: buildRes.outputDir,
                });
                if (buildRes.relinkedCount > 0) {
                    logStderr(`[videokit-cli] 🔁 自动跨机重定位素材 ${buildRes.relinkedCount} 个`);
                }
                return renderManifest.failed > 0 ? EXIT_CODES.GENERAL_ERROR : EXIT_CODES.OK;
            }

            const validations = [];
            for (const item of buildRes.tasks) {
                try {
                    const plan = validateTaskFile(item.taskFile, args);
                    validations.push({ index: item.index, task: plan.taskId, valid: true, engine: plan.engine, output: plan.outputPath });
                } catch (valErr) {
                    validations.push({ index: item.index, taskFile: item.taskFile, valid: false, code: valErr.code || 'VALIDATION_ERROR', error: valErr.message });
                }
            }
            const failedCount = validations.filter(v => !v.valid).length;
            emitStdoutJson({
                status: failedCount > 0 ? 'validation_warning' : 'ok',
                mode: args.dryRun ? 'dry_run' : 'built_only',
                ...buildRes,
                validations,
                validCount: validations.length - failedCount,
                invalidCount: failedCount,
            });
            return failedCount > 0 && args.dryRun ? EXIT_CODES.VALIDATION_ERROR : EXIT_CODES.OK;
        }

        if (args.subcommand === 'update') {
            await runSelfUpdateCommand(args);
            return EXIT_CODES.OK;
        }

        if (args.subcommand === 'presets') {
            emitStdoutJson({
                status: 'ok',
                version: getPackageVersion(),
                subtitle_presets: REELS_PRESET_ID_MAP,
                scroll_presets: Object.fromEntries(Object.entries(REELS_SCROLL_PRESET_ID_MAP).filter(([k]) => k.startsWith('sc-'))),
                overlay_presets: REELS_OVERLAY_PRESET_ID_MAP,
                ...buildIntroPresetCatalog(),
            });
            return EXIT_CODES.OK;
        }

        if (args.subcommand === 'validate') {
            if (!args.task) {
                throw new CLIError('INVALID_ARGS', 'validate subcommand requires --task <task.json>', EXIT_CODES.VALIDATION_ERROR);
            }
            const plan = validateTaskFile(args.task, args);
            emitStdoutJson({
                status: 'ok',
                valid: true,
                task: plan.taskId,
                engine: plan.engine,
                engine_reason: plan.engineReason,
                preset: plan.preset || null,
                intro_preset: plan.introPreset || null,
                intro_layout: plan.introLayout || null,
                intro_delay_sec: plan.introDelaySec || 0,
                duration: plan.targetDuration,
                width: plan.width,
                height: plan.height,
                fps: plan.fps,
                segments: plan.segments.length,
                output: plan.outputPath,
            });
            return EXIT_CODES.OK;
        }

        if (args.subcommand === 'reels') {
            if (args.batch) {
                const manifest = await runBatchReels(args.batch, args);
                return manifest.failed > 0 ? EXIT_CODES.GENERAL_ERROR : EXIT_CODES.OK;
            }
            if (!args.task) {
                throw new CLIError('INVALID_ARGS', 'reels subcommand requires --task <task.json> or --batch <dir-or-manifest.json>', EXIT_CODES.VALIDATION_ERROR);
            }
            await renderReelsTask(args.task, args, false);
            return EXIT_CODES.OK;
        }

        if (args.subcommand === 'tts') {
            if (!args.task) {
                throw new CLIError('INVALID_ARGS', 'tts subcommand requires --task <tts-task.json>', EXIT_CODES.VALIDATION_ERROR);
            }
            await runTtsCommand(args.task, args);
            return EXIT_CODES.OK;
        }

        throw new CLIError('INVALID_ARGS', `Unknown subcommand: ${args.subcommand}`, EXIT_CODES.VALIDATION_ERROR);
    } catch (err) {
        const exitCode = (err && typeof err.exitCode === 'number') ? err.exitCode : EXIT_CODES.GENERAL_ERROR;
        const code = (err && err.code) ? err.code : 'INTERNAL_ERROR';
        const message = (err && err.message) ? err.message : String(err);
        const taskId = (err && err.taskId) ? err.taskId : undefined;

        const payload = { status: 'error', code, message };
        if (taskId) payload.task = taskId;
        emitStderrJson(payload);
        process.exitCode = exitCode;
        return exitCode;
    }
}

if (require.main === module) {
    runCli().then((code) => {
        process.exit(code);
    });
}

module.exports = {
    EXIT_CODES,
    CLIError,
    AI_DEPLOY_DEFAULT_WATERMARKS,
    detectUsesElevenLabsAudio,
    resolveTaskWatermarks,
    CANVAS_EXCLUSIVE_ANIMATIONS,
    ASS_SUPPORTED_ANIMATIONS,
    getPackageVersion,
    getIntroDelaySecForOverlays,
    resolveTaskIntroOverlays,
    buildIntroPresetCatalog,
    parseSemverTag,
    compareSemverStrings,
    parseCliCrf,
    parseCliVideoBitrate,
    parseCliAudioBitrate,
    getWysiwygDroppedFeatures,
    runDoctorCheck,
    parseSRTContent,
    probeMediaDuration,
    probeCliHardwareEncoder,
    resolveCliVideoEncoder,
    parseArgs,
    resolveFontFamily,
    resolveTaskEngine,
    validateTaskFile,
    buildTaskASS,
    buildFFmpegArgs,
    renderReelsTask,
    runBatchReels,
    runCloudPullCommand,
    runSelfUpdateCommand,
    runCli,
};
