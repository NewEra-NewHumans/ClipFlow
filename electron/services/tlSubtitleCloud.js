'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const DEFAULT_CLOUD_URL = 'https://tl-subtitle-cloud.wheeler2026.workers.dev';
const CLOUD_USER_AGENT = 'vn-sub-cli/4.5';

function _getUserDataDir() {
    try {
        const { app } = require('electron');
        if (app && typeof app.getPath === 'function' && app.isReady?.()) {
            return app.getPath('userData');
        }
    } catch (_) {}
    return path.join(os.homedir(), '.clipflow');
}

function _getConfigPath() {
    return path.join(_getUserDataDir(), 'tl-subtitle-cloud-config.json');
}

function _getStatePath() {
    return path.join(_getUserDataDir(), 'tl-subtitle-cloud-state.json');
}

function getConfig() {
    try {
        const raw = fs.readFileSync(_getConfigPath(), 'utf8');
        const parsed = JSON.parse(raw);
        return {
            baseUrl: String(parsed?.baseUrl || DEFAULT_CLOUD_URL).replace(/\/+$/, ''),
            autoSync: parsed?.autoSync !== false,
            pollIntervalMs: Math.max(60000, Number(parsed?.pollIntervalMs) || 300000),
        };
    } catch (_) {
        return {
            baseUrl: DEFAULT_CLOUD_URL,
            autoSync: true,
            pollIntervalMs: 300000,
        };
    }
}

function _assertSafeHttpsUrl(rawUrl, allowLocalhost = false) {
    const parsed = new URL(String(rawUrl || '').trim());
    const isLocal = allowLocalhost && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost');
    if (parsed.protocol !== 'https:' && !isLocal) {
        throw new Error(`出于安全限制，仅允许 HTTPS 协议地址（当前: ${parsed.protocol}）`);
    }
    return parsed.toString().replace(/\/+$/, '');
}

function saveConfig(next = {}) {
    const cur = getConfig();
    const rawUrl = String(next.baseUrl || cur.baseUrl || DEFAULT_CLOUD_URL).trim();
    const safeUrl = _assertSafeHttpsUrl(rawUrl, true);
    const merged = {
        baseUrl: safeUrl || DEFAULT_CLOUD_URL,
        autoSync: typeof next.autoSync === 'boolean' ? next.autoSync : cur.autoSync,
        pollIntervalMs: Number(next.pollIntervalMs) >= 60000 ? Number(next.pollIntervalMs) : cur.pollIntervalMs,
    };
    fs.mkdirSync(path.dirname(_getConfigPath()), { recursive: true });
    fs.writeFileSync(_getConfigPath(), JSON.stringify(merged, null, 2), 'utf8');
    return merged;
}

function getSyncState() {
    try {
        return JSON.parse(fs.readFileSync(_getStatePath(), 'utf8'));
    } catch (_) {
        return { catalog_version: '', total: 0, lastCheckedAt: '' };
    }
}

function _saveSyncState(state) {
    fs.mkdirSync(path.dirname(_getStatePath()), { recursive: true });
    fs.writeFileSync(_getStatePath(), JSON.stringify(state, null, 2), 'utf8');
}

async function _fetchJsonFresh(endpointPath) {
    const { baseUrl } = getConfig();
    const sep = endpointPath.includes('?') ? '&' : '?';
    const url = `${baseUrl}${endpointPath}${sep}_t=${Date.now()}`;
    const res = await fetch(url, {
        method: 'GET',
        headers: {
            'User-Agent': CLOUD_USER_AGENT,
            'Cache-Control': 'no-cache, no-store, must-revalidate',
            'Pragma': 'no-cache',
            'Accept': 'application/json',
        },
        signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) {
        const txt = await res.text().catch(() => '');
        throw new Error(`HTTP ${res.status}: ${txt.slice(0, 160) || res.statusText}`);
    }
    return await res.json();
}

async function fetchCatalog({ cat = 'all', q = '', sort = 'default', limit = 48, offset = 0 } = {}) {
    const params = new URLSearchParams();
    if (cat && cat !== 'all') params.set('cat', String(cat));
    if (q) params.set('q', String(q).trim());
    if (sort) params.set('sort', String(sort));
    params.set('limit', String(Math.min(100, Math.max(1, Number(limit) || 48))));
    params.set('offset', String(Math.max(0, Number(offset) || 0)));
    return await _fetchJsonFresh(`/api/v1/items?${params.toString()}`);
}

async function fetchItem(code) {
    const clean = String(code || '').trim();
    if (!clean) throw new Error('请输入字幕或素材编号');
    return await _fetchJsonFresh(`/api/v1/items/${encodeURIComponent(clean)}`);
}

async function fetchPlan(planCode) {
    const clean = String(planCode || '').trim();
    if (!clean) throw new Error('请输入方案编号（如 PLAN-XXXXXX）');
    return await _fetchJsonFresh(`/api/v1/plans/${encodeURIComponent(clean)}`);
}

async function fetchFonts() {
    return await _fetchJsonFresh('/api/v1/fonts');
}

async function checkSyncStatus() {
    const prev = getSyncState();
    const data = await fetchCatalog({ limit: 1, offset: 0 });
    const nextVersion = String(data?.catalog_version || '');
    const nextTotal = Number(data?.total || 0);
    const changed = Boolean(
        (prev.catalog_version && nextVersion && prev.catalog_version !== nextVersion) ||
        (prev.total && nextTotal && prev.total !== nextTotal)
    );
    const nextState = {
        catalog_version: nextVersion,
        total: nextTotal,
        category_counts: data?.category_counts || {},
        lastCheckedAt: new Date().toISOString(),
        lastUpdatedAt: changed ? new Date().toISOString() : (prev.lastUpdatedAt || new Date().toISOString()),
    };
    _saveSyncState(nextState);
    return {
        ok: true,
        updated: changed,
        firstSync: !prev.catalog_version,
        previousVersion: prev.catalog_version || '',
        previousTotal: prev.total || 0,
        ...nextState,
    };
}

async function downloadAssetToLocal(rawUrl, preferredName = '') {
    const { baseUrl } = getConfig();
    const targetUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : `${baseUrl}${rawUrl.startsWith('/') ? '' : '/'}${rawUrl}`;
    _assertSafeHttpsUrl(targetUrl, true);
    const res = await fetch(targetUrl, {
        headers: { 'User-Agent': CLOUD_USER_AGENT, 'Cache-Control': 'no-cache' },
        signal: AbortSignal.timeout(60000),
    });
    if (!res.ok) throw new Error(`下载失败: HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    const destDir = path.resolve(_getUserDataDir(), 'tl-cloud-assets');
    fs.mkdirSync(destDir, { recursive: true });
    const urlName = path.basename(targetUrl.split('?')[0]) || `asset_${Date.now()}.webm`;
    const baseName = path.basename(String(preferredName || urlName)).replace(/[\\/:*?"<>|\x00-\x1f]/g, '_');
    const safeName = (!baseName || baseName === '.' || baseName === '..') ? `asset_${Date.now()}.webm` : baseName;
    const outPath = path.resolve(destDir, safeName);
    if (!outPath.startsWith(destDir + path.sep)) {
        throw new Error('非法文件名：检测到路径穿越');
    }
    fs.writeFileSync(outPath, buf);
    return { ok: true, filePath: outPath, size: buf.length };
}

function _resolveEmbeddedPython() {
    const candidates = [
        path.join(process.resourcesPath || '', 'vendor', 'python', 'python.exe'),
        path.join(__dirname, '..', '..', 'vendor', 'windows', 'python', 'python.exe'),
        'python',
    ];
    for (const p of candidates) {
        if (p === 'python' || fs.existsSync(p)) return p;
    }
    return 'python';
}

function _resolveFfmpegBinDir() {
    const candidates = [
        path.join(process.resourcesPath || '', 'vendor', 'ffmpeg', 'bin'),
        path.join(__dirname, '..', '..', 'vendor', 'windows', 'ffmpeg', 'bin'),
    ];
    for (const d of candidates) {
        if (d && fs.existsSync(d)) return d;
    }
    return '';
}

async function renderWithCloudCli({ code, videoPath, srtPath, outPath }) {
    if (!code || !videoPath || !srtPath || !outPath) {
        throw new Error('缺少必填参数: code / videoPath / srtPath / outPath');
    }
    const { baseUrl } = getConfig();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clipflow-tlcloud-'));
    const cliPath = path.join(tmpDir, 'vn_sub_cli.py');

    // 每次运行前强制拉取最新云端脚本（严禁使用旧缓存）
    const scriptRes = await fetch(`${baseUrl}/vn_sub_cli.py?t=${Date.now()}`, {
        headers: {
            'User-Agent': CLOUD_USER_AGENT,
            'Cache-Control': 'no-cache, no-store, must-revalidate',
        },
        signal: AbortSignal.timeout(20000),
    });
    if (!scriptRes.ok) throw new Error(`拉取云端 vn_sub_cli.py 失败: HTTP ${scriptRes.status}`);
    fs.writeFileSync(cliPath, await scriptRes.text(), 'utf8');

    const py = _resolveEmbeddedPython();
    const ffmpegBin = _resolveFfmpegBinDir();
    const env = { ...process.env };
    if (ffmpegBin) env.PATH = `${ffmpegBin};${env.PATH || ''}`;

    return await new Promise((resolve, reject) => {
        const proc = spawn(py, [cliPath, 'render', '--code', String(code).trim(), '--video', videoPath, '--srt', srtPath, '--out', outPath], {
            cwd: tmpDir,
            env,
            windowsHide: true,
        });
        let stdout = '';
        let stderr = '';
        proc.stdout.on('data', d => { stdout += d.toString(); });
        proc.stderr.on('data', d => { stderr += d.toString(); });
        proc.on('error', err => reject(err));
        proc.on('close', exitCode => {
            try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
            if (exitCode === 0) {
                resolve({ ok: true, outPath, log: stdout.slice(-1000) });
            } else {
                reject(new Error(`云端压制失败 (exit ${exitCode}): ${(stderr || stdout).slice(-600)}`));
            }
        });
    });
}

module.exports = {
    DEFAULT_CLOUD_URL,
    getConfig,
    saveConfig,
    getSyncState,
    fetchCatalog,
    fetchItem,
    fetchPlan,
    fetchFonts,
    checkSyncStatus,
    downloadAssetToLocal,
    renderWithCloudCli,
};
