'use strict';

/**
 * Local Offline `faster-whisper` Transcription & Hardware Detection Bridge.
 *
 * Automatically leverages NVIDIA CUDA (`float16`) when available (local RTX PC,
 * Kaggle, Google Colab) and seamlessly degrades to `cpu` + `int8` on CPU-only
 * hosts (GitLab CI, CircleCI, standard laptops) via `videokit_cli.py`.
 */

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const settings = require('./settings');

const ROOT_DIR = path.resolve(__dirname, '..', '..');
const OFFICIAL_PYPI_INDEX = 'https://pypi.org/simple';

let _installState = {
    installing: false,
    stage: 'idle',
    message: '',
    logs: [],
    error: '',
    updatedAt: 0,
};

function getLocalWhisperRootDir() {
    if (process.env.VIDEOKIT_LOCAL_WHISPER_DIR) {
        return path.resolve(process.env.VIDEOKIT_LOCAL_WHISPER_DIR);
    }
    const backendDir = settings.getBackendDir();
    return path.resolve(backendDir, '..', 'local-whisper');
}

function getLocalWhisperPaths() {
    const rootDir = getLocalWhisperRootDir();
    return {
        rootDir,
        sitePackagesDir: path.join(rootDir, 'site-packages'),
        modelsDir: path.join(rootDir, 'models'),
        pipCacheDir: path.join(rootDir, 'pip-cache'),
    };
}

function resolveBridgeScriptPath() {
    const candidates = [
        process.resourcesPath ? path.join(process.resourcesPath, 'faster-whisper', 'videokit_cli.py') : '',
        path.join(ROOT_DIR, 'videokit_cli.py'),
    ];
    for (const c of candidates) {
        if (c && fs.existsSync(c)) return c;
    }
    return path.join(ROOT_DIR, 'videokit_cli.py');
}

function resolvePythonBinary() {
    if (process.env.VIDEOKIT_PYTHON_PATH && fs.existsSync(process.env.VIDEOKIT_PYTHON_PATH)) {
        return process.env.VIDEOKIT_PYTHON_PATH;
    }
    const candidates = process.platform === 'win32'
        ? [
            process.resourcesPath ? path.join(process.resourcesPath, 'vendor', 'python', 'python.exe') : '',
            path.join(ROOT_DIR, 'vendor', 'windows', 'python', 'python.exe'),
            'python',
        ]
        : [
            process.resourcesPath ? path.join(process.resourcesPath, 'vendor', 'python', 'bin', 'python3') : '',
            path.join(ROOT_DIR, 'vendor', 'darwin', 'python', 'bin', 'python3'),
            'python3',
            'python',
        ];
    for (const c of candidates) {
        if (!c) continue;
        if (!path.isAbsolute(c) || fs.existsSync(c)) return c;
    }
    return process.platform === 'win32' ? 'python' : 'python3';
}

function collectNvidiaLibraryDirs(sitePackagesDir) {
    const binDirs = [];
    const libDirs = [];
    const nvRoot = path.join(sitePackagesDir, 'nvidia');
    try {
        if (fs.existsSync(nvRoot) && fs.statSync(nvRoot).isDirectory()) {
            for (const entry of fs.readdirSync(nvRoot, { withFileTypes: true })) {
                if (!entry.isDirectory()) continue;
                const binCandidate = path.join(nvRoot, entry.name, 'bin');
                const libCandidate = path.join(nvRoot, entry.name, 'lib');
                if (fs.existsSync(binCandidate)) binDirs.push(binCandidate);
                if (fs.existsSync(libCandidate)) libDirs.push(libCandidate);
            }
        }
    } catch (_) {}
    return { binDirs, libDirs };
}

function buildPluginPythonEnv(baseEnv = process.env) {
    const { sitePackagesDir, modelsDir, pipCacheDir } = getLocalWhisperPaths();
    const { binDirs, libDirs } = collectNvidiaLibraryDirs(sitePackagesDir);
    const sep = path.delimiter;
    const env = { ...baseEnv };

    const existingPyPath = env.PYTHONPATH ? String(env.PYTHONPATH) : '';
    env.PYTHONPATH = existingPyPath ? `${sitePackagesDir}${sep}${existingPyPath}` : sitePackagesDir;
    env.VIDEOKIT_PLUGIN_SITE_PACKAGES = sitePackagesDir;
    env.VIDEOKIT_WHISPER_MODELS_DIR = modelsDir;
    env.HF_HOME = modelsDir;
    env.PIP_CACHE_DIR = pipCacheDir;
    env.PYTHONIOENCODING = 'utf-8';
    env.PYTHONUTF8 = '1';

    const cudaDllDirs = [...binDirs, ...libDirs];
    if (cudaDllDirs.length > 0) {
        env.VIDEOKIT_CUDA_DLL_DIRS = cudaDllDirs.join(sep);
        env.PATH = `${cudaDllDirs.join(sep)}${sep}${env.PATH || ''}`;
        if (process.platform === 'linux') {
            env.LD_LIBRARY_PATH = env.LD_LIBRARY_PATH
                ? `${libDirs.join(sep)}${sep}${env.LD_LIBRARY_PATH}`
                : libDirs.join(sep);
        }
    }
    return env;
}

function isLocalWhisperInstalledSync() {
    const { sitePackagesDir } = getLocalWhisperPaths();
    try {
        if (fs.existsSync(path.join(sitePackagesDir, 'faster_whisper', '__init__.py'))) {
            return true;
        }
    } catch (_) {}
    const pyBin = resolvePythonBinary();
    if (path.isAbsolute(pyBin)) {
        const bundledSp = process.platform === 'win32'
            ? path.join(path.dirname(pyBin), 'Lib', 'site-packages', 'faster_whisper', '__init__.py')
            : path.resolve(path.dirname(pyBin), '..', 'lib', 'python3.11', 'site-packages', 'faster_whisper', '__init__.py');
        try {
            if (fs.existsSync(bundledSp)) return true;
        } catch (_) {}
    }
    return false;
}

function runPythonJson(args, options = {}) {
    const pyBin = options.pythonBin || resolvePythonBinary();
    const scriptPath = options.scriptPath || resolveBridgeScriptPath();
    const timeoutMs = Math.max(5000, Number(options.timeoutMs) || 600000);
    const env = buildPluginPythonEnv(options.env || process.env);

    return new Promise((resolve, reject) => {
        if (!fs.existsSync(scriptPath)) {
            return reject(new Error(`未找到 videokit_cli.py: ${scriptPath}`));
        }
        let stdout = '';
        let stderr = '';
        let settled = false;
        const child = spawn(pyBin, [scriptPath, ...args], {
            cwd: ROOT_DIR,
            env,
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
        });

        const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            try { child.kill('SIGKILL'); } catch (_) {}
            reject(new Error(`本地离线 Whisper 执行超时 (${Math.round(timeoutMs / 1000)}s)`));
        }, timeoutMs);

        if (options.signal) {
            const onAbort = () => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                try { child.kill('SIGKILL'); } catch (_) {}
                reject(new Error('任务已停止'));
            };
            if (options.signal.aborted) return onAbort();
            options.signal.addEventListener('abort', onAbort, { once: true });
        }

        child.stdout.on('data', (chunk) => { stdout += chunk.toString('utf8'); });
        child.stderr.on('data', (chunk) => { stderr = (stderr + chunk.toString('utf8')).slice(-4000); });
        child.on('error', (err) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            reject(err);
        });
        child.on('close', (code) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (code !== 0) {
                return reject(new Error(stderr.trim() || `videokit_cli.py exited with code ${code}`));
            }
            const lines = stdout.trim().split(/\r?\n/).filter(Boolean);
            const jsonLine = lines[lines.length - 1] || '';
            try {
                resolve(JSON.parse(jsonLine));
            } catch (parseErr) {
                reject(new Error(`无法解析本地 Whisper JSON 输出: ${parseErr.message}`));
            }
        });
    });
}

async function detectLocalHardwareProfile(options = {}) {
    return runPythonJson(['--detect-hardware-json'], { ...options, timeoutMs: 15000 });
}

async function getLocalWhisperPluginStatus(options = {}) {
    const paths = getLocalWhisperPaths();
    let probe = null;
    try {
        probe = await runPythonJson(['--plugin-status-json'], { ...options, timeoutMs: 15000 });
    } catch (err) {
        return {
            installed: isLocalWhisperInstalledSync(),
            has_gpu: false,
            gpu_name: 'CPU',
            has_whisper_cuda: false,
            whisper_device: 'cpu',
            whisper_compute: 'int8',
            faster_whisper_version: '',
            ctranslate2_version: '',
            pluginDir: paths.rootDir,
            modelsDir: paths.modelsDir,
            installState: { ..._installState },
            probeError: err.message,
        };
    }
    return {
        ...probe,
        pluginDir: paths.rootDir,
        modelsDir: paths.modelsDir,
        installState: { ..._installState },
    };
}

function getLocalWhisperInstallState() {
    return { ..._installState };
}

function _appendInstallLog(line) {
    const clean = String(line || '').trim();
    if (!clean) return;
    _installState.logs = [..._installState.logs.slice(-39), clean];
    _installState.message = clean;
    _installState.updatedAt = Date.now();
}

function _runPipInstall(pyBin, packages, sitePackagesDir, pipCacheDir) {
    return new Promise((resolve, reject) => {
        const env = buildPluginPythonEnv(process.env);
        const args = [
            '-m', 'pip', 'install',
            '--upgrade',
            '--no-warn-script-location',
            '--disable-pip-version-check',
            '--index-url', OFFICIAL_PYPI_INDEX,
            '--cache-dir', pipCacheDir,
            '--target', sitePackagesDir,
            ...packages,
        ];
        const child = spawn(pyBin, args, {
            cwd: ROOT_DIR,
            env,
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
        });
        let stderr = '';
        const onChunk = (chunk) => {
            const lines = chunk.toString('utf8').split(/\r?\n/);
            for (const ln of lines) _appendInstallLog(ln);
        };
        child.stdout.on('data', onChunk);
        child.stderr.on('data', (chunk) => {
            stderr = (stderr + chunk.toString('utf8')).slice(-4000);
            onChunk(chunk);
        });
        child.on('error', reject);
        child.on('close', (code) => {
            if (code === 0) return resolve();
            reject(new Error(stderr.trim().split(/\r?\n/).slice(-5).join(' | ') || `pip install exited with code ${code}`));
        });
    });
}

async function installLocalWhisperPlugin(options = {}) {
    if (_installState.installing) {
        return { ok: true, alreadyRunning: true, installState: getLocalWhisperInstallState() };
    }
    const mode = String(options.mode || 'auto').toLowerCase(); // 'auto' | 'cuda' | 'cpu'
    const preloadModel = String(options.preloadModel || '').trim();
    const pyBin = options.pythonBin || resolvePythonBinary();
    const { rootDir, sitePackagesDir, modelsDir, pipCacheDir } = getLocalWhisperPaths();

    fs.mkdirSync(sitePackagesDir, { recursive: true });
    fs.mkdirSync(modelsDir, { recursive: true });
    fs.mkdirSync(pipCacheDir, { recursive: true });

    _installState = {
        installing: true,
        stage: 'detecting',
        message: '正在检测本机 Python 与显卡硬件环境...',
        logs: ['正在检测本机 Python 与显卡硬件环境...'],
        error: '',
        updatedAt: Date.now(),
    };

    try {
        let hw = { has_gpu: false, gpu_name: 'CPU' };
        try {
            hw = await detectLocalHardwareProfile({ pythonBin: pyBin });
        } catch (_) {}

        const wantCudaWheels = (mode === 'cuda' || (mode === 'auto' && hw.has_gpu))
            && (process.platform === 'win32' || process.platform === 'linux');

        _installState.stage = 'installing_packages';
        if (wantCudaWheels) {
            _appendInstallLog(`检测到 NVIDIA 显卡 (${hw.gpu_name || 'GPU'})，正在从官方 PyPI 按需安装 faster-whisper + CUDA 加速运行库...`);
            try {
                await _runPipInstall(
                    pyBin,
                    ['faster-whisper>=1.1.0', 'nvidia-cublas-cu12', 'nvidia-cudnn-cu12'],
                    sitePackagesDir,
                    pipCacheDir
                );
            } catch (cudaPkgErr) {
                _appendInstallLog(`CUDA 扩展包安装受限 (${cudaPkgErr.message})，自动切换安装通用 CPU int8 引擎...`);
                await _runPipInstall(pyBin, ['faster-whisper>=1.1.0'], sitePackagesDir, pipCacheDir);
            }
        } else {
            _appendInstallLog('正在从官方 PyPI 按需安装轻量 faster-whisper (支持 CPU int8 极速推理)...');
            await _runPipInstall(pyBin, ['faster-whisper>=1.1.0'], sitePackagesDir, pipCacheDir);
        }

        if (preloadModel) {
            _installState.stage = 'preloading_model';
            _appendInstallLog(`正在预热并缓存 Whisper 模型 (${preloadModel})...`);
            await runPythonJson(['--preload-model', preloadModel], { pythonBin: pyBin, timeoutMs: 900000 });
        }

        _installState.stage = 'verifying';
        _appendInstallLog('正在校验本地离线 Whisper 插件状态...');
        const status = await getLocalWhisperPluginStatus({ pythonBin: pyBin });
        if (!status.installed) {
            throw new Error('安装命令已完成，但未能加载 faster_whisper 模块');
        }

        _installState.installing = false;
        _installState.stage = 'done';
        _installState.message = `✅ 安装就绪 (${status.whisper_device === 'cuda' ? `GPU CUDA float16 · ${status.gpu_name}` : 'CPU int8 极速模式'})`;
        _installState.updatedAt = Date.now();
        return {
            ok: true,
            pluginDir: rootDir,
            status: { ...status, installState: getLocalWhisperInstallState() },
        };
    } catch (err) {
        _installState.installing = false;
        _installState.stage = 'error';
        _installState.error = err.message || String(err);
        _installState.message = `❌ 安装失败: ${_installState.error}`;
        _installState.updatedAt = Date.now();
        throw err;
    }
}

async function transcribeWithLocalFasterWhisper(audioPath, options = {}) {
    const cliArgs = [
        '--transcribe-json',
        '--audio', audioPath,
        '--whisper-device', options.device || 'auto',
        '--whisper-compute', options.computeType || 'auto',
    ];
    if (options.model && options.model !== 'auto') cliArgs.push('--whisper-model', String(options.model));
    if (options.language) cliArgs.push('--language', String(options.language));
    if (options.promptHint) cliArgs.push('--text', String(options.promptHint));
    return runPythonJson(cliArgs, options);
}

module.exports = {
    getLocalWhisperRootDir,
    getLocalWhisperPaths,
    resolveBridgeScriptPath,
    resolvePythonBinary,
    buildPluginPythonEnv,
    isLocalWhisperInstalledSync,
    detectLocalHardwareProfile,
    getLocalWhisperPluginStatus,
    getLocalWhisperInstallState,
    installLocalWhisperPlugin,
    transcribeWithLocalFasterWhisper,
};
