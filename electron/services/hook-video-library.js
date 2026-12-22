'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const axios = require('axios');

const HOOK_VIDEO_EXTS = new Set(['.mp4', '.mov', '.mkv', '.webm', '.m4v']);
const HOOK_VIDEO_URL_EXT_RE = /\.(mp4|mov|mkv|webm|m4v)(\?|#|$)/i;
const CLOUD_HOOK_HTTP_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    Accept: '*/*',
};

function getHookCacheDir() {
    let baseDir = '';
    try {
        const electron = require('electron');
        if (electron?.app && typeof electron.app.getPath === 'function') {
            baseDir = electron.app.getPath('userData');
        }
    } catch (_) {}
    if (!baseDir) {
        baseDir = path.join(os.homedir(), '.videokit');
    }
    const dir = path.join(baseDir, 'hook-videos');
    try {
        fs.mkdirSync(dir, { recursive: true });
    } catch (_) {}
    return dir;
}

function sanitizeHookFileName(rawName, fallbackBase = 'hook_intro') {
    const rawStr = String(rawName || '').trim();
    const origExtMatch = rawStr.match(/\.(mp4|mov|mkv|webm|m4v)$/i);
    const keepExt = origExtMatch ? origExtMatch[0].toLowerCase() : '.mp4';
    const stemRaw = origExtMatch ? rawStr.slice(0, -origExtMatch[0].length) : rawStr;
    let cleaned = stemRaw
        .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
        .replace(/\s+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 96);
    if (!cleaned) cleaned = fallbackBase;
    return `${cleaned}${keepExt}`;
}

function makeHookItemId(absPath) {
    return 'hk_' + crypto.createHash('sha1').update(String(absPath || '').toLowerCase()).digest('hex').slice(0, 12);
}

function findExistingHookThumbPath(absPath, customCacheDir = '') {
    if (!absPath) return '';
    try {
        const dir = path.dirname(absPath);
        const stem = path.basename(absPath, path.extname(absPath));
        const itemId = makeHookItemId(absPath);
        const cacheDir = customCacheDir ? path.resolve(customCacheDir) : getHookCacheDir();
        const candidates = [
            path.join(dir, '.thumbs', `${stem}.jpg`),
            path.join(dir, '.thumbs', `${stem}.webp`),
            path.join(dir, '.thumbs', `${stem}.png`),
            path.join(cacheDir, '.thumbs', `${itemId}.jpg`),
            path.join(cacheDir, '.thumbs', `${itemId}.webp`),
        ];
        for (const cand of candidates) {
            try {
                const st = fs.statSync(cand);
                if (st.isFile() && st.size > 512) return cand;
            } catch (_) {}
        }
    } catch (_) {}
    return '';
}

function buildHookEntry(absPath, seriesName = '默认系列', source = 'local', customCacheDir = '') {
    let stat = null;
    try {
        stat = fs.statSync(absPath);
    } catch (_) {
        return null;
    }
    if (!stat || !stat.isFile()) return null;
    const ext = path.extname(absPath).toLowerCase();
    if (!HOOK_VIDEO_EXTS.has(ext)) return null;
    const baseName = path.basename(absPath);
    const displayName = baseName.replace(/\.[^.]+$/, '');
    const thumbPath = findExistingHookThumbPath(absPath, customCacheDir);
    return {
        id: makeHookItemId(absPath),
        name: baseName,
        displayName,
        path: absPath,
        thumbPath,
        series: String(seriesName || '默认系列').trim() || '默认系列',
        source,
        sizeBytes: Number(stat.size) || 0,
        mtimeMs: Number(stat.mtimeMs) || 0,
    };
}

async function ensureHookThumbnail(videoPath, customCacheDir = '') {
    const absPath = String(videoPath || '').trim();
    if (!absPath) return { ok: false, reason: '缺少视频路径' };
    try {
        const st = fs.statSync(absPath);
        if (!st.isFile()) return { ok: false, reason: '视频文件不存在' };
    } catch (_) {
        return { ok: false, reason: '视频文件不存在' };
    }
    const existing = findExistingHookThumbPath(absPath, customCacheDir);
    if (existing) {
        return { ok: true, cached: true, thumbPath: existing };
    }
    const cacheDir = customCacheDir ? path.resolve(customCacheDir) : getHookCacheDir();
    const dir = path.dirname(absPath);
    const stem = path.basename(absPath, path.extname(absPath));
    const itemId = makeHookItemId(absPath);
    let outThumb = path.join(dir, '.thumbs', `${stem}.jpg`);
    try {
        fs.mkdirSync(path.dirname(outThumb), { recursive: true });
    } catch (_) {
        outThumb = path.join(cacheDir, '.thumbs', `${itemId}.jpg`);
        try { fs.mkdirSync(path.dirname(outThumb), { recursive: true }); } catch (_) {}
    }
    try {
        const ffmpegSvc = require('./ffmpeg');
        let dur = 0;
        try {
            dur = Number(await ffmpegSvc.getDuration(absPath)) || 0;
        } catch (_) {}
        const seekSec = dur > 1.2 ? Math.max(0.25, Math.min(dur - 0.2, dur * 0.78)) : 0.25;
        await ffmpegSvc.runCommand('ffmpeg', [
            '-y', '-hide_banner', '-loglevel', 'error',
            '-ss', seekSec.toFixed(2),
            '-i', absPath,
            '-frames:v', '1',
            '-vf', 'scale=270:480:flags=lanczos:force_original_aspect_ratio=increase,crop=270:480',
            '-q:v', '3',
            outThumb,
        ]);
        if (fs.existsSync(outThumb) && fs.statSync(outThumb).size > 512) {
            return { ok: true, cached: false, thumbPath: outThumb };
        }
    } catch (err) {
        return { ok: false, reason: err?.message || String(err) };
    }
    return { ok: false, reason: '缩略图生成失败' };
}

function scanHookVideoFolder(folderPath, options = {}) {
    const raw = String(folderPath || '').trim();
    if (!raw) return { ok: false, reason: '未指定文件夹路径', items: [] };
    const absRoot = path.resolve(raw);
    let rootStat = null;
    try {
        rootStat = fs.statSync(absRoot);
    } catch (_) {}
    if (!rootStat || !rootStat.isDirectory()) {
        return { ok: false, reason: '文件夹不存在或不可读', items: [] };
    }
    const rootSeries = String(options.series || path.basename(absRoot) || '本地钩子').trim() || '本地钩子';
    const maxDepth = Math.max(0, Math.min(3, Number(options.maxDepth ?? 2)));
    const items = [];
    const seen = new Set();

    const walk = (dir, currentSeries, depth) => {
        let entries = [];
        try {
            entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch (_) {
            return;
        }
        entries.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true, sensitivity: 'base' }));
        for (const ent of entries) {
            if (!ent || ent.name.startsWith('.')) continue;
            const fullPath = path.join(dir, ent.name);
            if (ent.isDirectory()) {
                if (depth < maxDepth) {
                    walk(fullPath, ent.name, depth + 1);
                }
                continue;
            }
            if (!ent.isFile()) continue;
            const key = fullPath.toLowerCase();
            if (seen.has(key)) continue;
            const itemSource = (options.detectCloudSubdir && /(?:^|[\\/])云端钩子(?:[\\/]|$)/.test(fullPath))
                ? 'cloud'
                : (options.source || 'local');
            const item = buildHookEntry(fullPath, currentSeries, itemSource, options.customCacheDir || '');
            if (item) {
                seen.add(key);
                items.push(item);
            }
        }
    };

    walk(absRoot, rootSeries, 0);
    const seriesSet = Array.from(new Set(items.map((it) => it.series)));
    return {
        ok: true,
        folderPath: absRoot,
        rootSeries,
        seriesList: seriesSet,
        items,
    };
}

function listCachedHookVideos(customCacheDir = '') {
    const cacheDir = customCacheDir ? path.resolve(customCacheDir) : getHookCacheDir();
    try { fs.mkdirSync(cacheDir, { recursive: true }); } catch (_) {}
    const res = scanHookVideoFolder(cacheDir, {
        series: '内置生成钩子',
        source: 'rendered',
        maxDepth: 3,
        detectCloudSubdir: true,
        customCacheDir: cacheDir,
    });
    return {
        ok: true,
        cacheDir,
        items: res.ok ? res.items : [],
    };
}

function getCloudHookConfigPath(customCacheDir = '') {
    const cacheDir = customCacheDir ? path.resolve(customCacheDir) : getHookCacheDir();
    return path.join(cacheDir, 'hook-cloud-config.json');
}

function normalizeCloudHookSourceEntry(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const url = String(raw.url || raw.drive_url || '').trim();
    if (!/^https?:\/\//i.test(url)) return null;
    const series = String(raw.series || raw.name || '云端钩子').trim() || '云端钩子';
    const name = String(raw.name || series || '云端钩子源').trim();
    const id = String(raw.id || '').trim() || ('chs_' + crypto.createHash('sha1').update(url.toLowerCase()).digest('hex').slice(0, 10));
    return {
        id,
        name,
        series,
        url,
        note: String(raw.note || '').trim(),
        fromHub: Boolean(raw.fromHub),
        updatedAt: String(raw.updatedAt || raw.updated_at || new Date().toISOString()),
    };
}

function loadCloudHookConfig(customCacheDir = '') {
    const cfgPath = getCloudHookConfigPath(customCacheDir);
    let sources = [];
    let lastHubUrl = '';
    try {
        if (fs.existsSync(cfgPath)) {
            const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
            if (Array.isArray(parsed?.sources)) {
                sources = parsed.sources.map(normalizeCloudHookSourceEntry).filter(Boolean);
            }
            if (typeof parsed?.lastHubUrl === 'string') lastHubUrl = parsed.lastHubUrl;
        }
    } catch (_) {}
    let hubUrl = lastHubUrl;
    try {
        const cloudHub = require('./cloud-hub');
        const hubCfg = cloudHub.loadCloudHubSettings?.();
        if (hubCfg?.hub_url) hubUrl = hubCfg.hub_url;
        if (Array.isArray(hubCfg?.cloud_hook_folders) && hubCfg.cloud_hook_folders.length > 0) {
            const seenUrls = new Set(sources.map(s => s.url.toLowerCase()));
            for (const hf of hubCfg.cloud_hook_folders) {
                const norm = normalizeCloudHookSourceEntry({ ...hf, fromHub: true });
                if (norm && !seenUrls.has(norm.url.toLowerCase())) {
                    seenUrls.add(norm.url.toLowerCase());
                    sources.push(norm);
                }
            }
        }
    } catch (_) {}
    return { ok: true, sources, hubUrl };
}

function saveCloudHookConfig(patch = {}, customCacheDir = '') {
    const cur = loadCloudHookConfig(customCacheDir);
    const seen = new Set();
    const nextSources = [];
    const incoming = Array.isArray(patch.sources) ? patch.sources : cur.sources;
    for (const raw of incoming) {
        const norm = normalizeCloudHookSourceEntry(raw);
        if (!norm) continue;
        const key = norm.url.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        nextSources.push(norm);
    }
    const payload = {
        sources: nextSources,
        lastHubUrl: typeof patch.lastHubUrl === 'string' ? patch.lastHubUrl : (cur.hubUrl || ''),
        updatedAt: new Date().toISOString(),
    };
    const cfgPath = getCloudHookConfigPath(customCacheDir);
    try {
        fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
        fs.writeFileSync(cfgPath, JSON.stringify(payload, null, 2), 'utf8');
    } catch (_) {}
    return { ok: true, sources: nextSources, hubUrl: payload.lastHubUrl };
}

function _parseR2OrXmlVideoListing(xmlText, baseUrl, defaultSeries = '云端钩子') {
    const text = String(xmlText || '');
    if (!/<ListBucketResult|<Contents>/i.test(text)) return [];
    const base = String(baseUrl || '').replace(/[?#].*$/, '').replace(/\/+$/, '');
    const items = [];
    const keyRe = /<Key>([^<]+)<\/Key>/gi;
    let m;
    while ((m = keyRe.exec(text)) !== null) {
        const keyPath = m[1].trim();
        if (!HOOK_VIDEO_URL_EXT_RE.test(keyPath)) continue;
        const parts = keyPath.split('/').filter(Boolean);
        const fileName = decodeURIComponent(parts[parts.length - 1] || keyPath);
        const series = parts.length > 1 ? decodeURIComponent(parts[parts.length - 2]) : defaultSeries;
        const encodedKey = parts.map(p => encodeURIComponent(p)).join('/');
        const dlUrl = `${base}/${encodedKey}`;
        items.push({
            id: 'chv_' + crypto.createHash('sha1').update(dlUrl.toLowerCase()).digest('hex').slice(0, 12),
            name: fileName,
            displayName: fileName.replace(/\.[^.]+$/, ''),
            series: series || defaultSeries,
            url: dlUrl,
            shareUrl: dlUrl,
            sourceType: 'r2_xml',
        });
    }
    return items;
}

function _parseJsonHookPayload(data, sourceUrl, defaultSeries = '云端钩子') {
    if (!data || typeof data !== 'object') return { videos: [], nestedFolders: [] };
    const videos = [];
    const nestedFolders = [];
    const pushEntry = (ent, fallbackSeries) => {
        if (!ent) return;
        if (typeof ent === 'string') {
            const u = ent.trim();
            if (!/^https?:\/\//i.test(u)) return;
            if (HOOK_VIDEO_URL_EXT_RE.test(u)) {
                const fname = decodeURIComponent(u.split(/[?#]/)[0].split('/').pop() || 'hook.mp4');
                videos.push({
                    id: 'chv_' + crypto.createHash('sha1').update(u.toLowerCase()).digest('hex').slice(0, 12),
                    name: fname,
                    displayName: fname.replace(/\.[^.]+$/, ''),
                    series: fallbackSeries || defaultSeries,
                    url: u,
                    shareUrl: u,
                    sourceType: 'json_manifest',
                });
            } else {
                nestedFolders.push({ name: fallbackSeries || defaultSeries, series: fallbackSeries || defaultSeries, url: u });
            }
            return;
        }
        const u = String(ent.url || ent.download_url || ent.video_url || ent.drive_url || '').trim();
        if (!/^https?:\/\//i.test(u)) return;
        const series = String(ent.series || ent.category || fallbackSeries || defaultSeries).trim() || defaultSeries;
        const isDriveFolder = /drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\//i.test(u);
        if (!isDriveFolder && (HOOK_VIDEO_URL_EXT_RE.test(u) || HOOK_VIDEO_URL_EXT_RE.test(String(ent.name || ent.fileName || '')) || /drive\.google\.com\/file\/d\//i.test(u))) {
            const rawName = String(ent.fileName || ent.name || ent.title || '').trim() || decodeURIComponent(u.split(/[?#]/)[0].split('/').pop() || 'hook.mp4');
            const name = HOOK_VIDEO_URL_EXT_RE.test(rawName) ? rawName : `${rawName}.mp4`;
            videos.push({
                id: String(ent.id || '') || ('chv_' + crypto.createHash('sha1').update(u.toLowerCase()).digest('hex').slice(0, 12)),
                name,
                displayName: name.replace(/\.[^.]+$/, ''),
                series,
                url: u,
                shareUrl: String(ent.shareUrl || u),
                sourceType: 'json_manifest',
            });
        } else {
            nestedFolders.push({
                id: ent.id || '',
                name: String(ent.name || ent.title || series).trim(),
                series,
                url: u,
                note: String(ent.note || '').trim(),
            });
        }
    };

    if (Array.isArray(data)) {
        data.forEach(item => pushEntry(item, defaultSeries));
    } else {
        for (const listKey of ['videos', 'items', 'hooks', 'hook_videos', 'files']) {
            if (Array.isArray(data[listKey])) {
                data[listKey].forEach(item => pushEntry(item, defaultSeries));
            }
        }
        for (const folderKey of ['hook_folders', 'hook_sources', 'folders']) {
            if (Array.isArray(data[folderKey])) {
                data[folderKey].forEach(item => pushEntry(item, item?.series || item?.name || defaultSeries));
            }
        }
    }
    return { videos, nestedFolders };
}

function _annotateCachedCloudHookItems(items, customCacheDir = '') {
    const cacheDir = customCacheDir ? path.resolve(customCacheDir) : getHookCacheDir();
    return (Array.isArray(items) ? items : []).map((it) => {
        const subDir = path.join('云端钩子', String(it.series || '默认系列').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim() || '默认系列');
        const safeName = sanitizeHookFileName(it.name || it.displayName || 'cloud_hook.mp4');
        const expectedPath = path.resolve(cacheDir, subDir, safeName);
        let cached = false;
        let sizeBytes = 0;
        try {
            const st = fs.statSync(expectedPath);
            if (st.isFile() && st.size > 4096) {
                cached = true;
                sizeBytes = st.size;
            }
        } catch (_) {}
        return {
            ...it,
            safeName,
            cached,
            localPath: cached ? expectedPath : '',
            sizeBytes,
        };
    });
}

const HOOK_FOLDER_NAME_RE = /(?:钩子|hook|开场视频|片头视频|绿幕钩子|蓝幕钩子)/i;

async function discoverHookFoldersInDriveRoot(rootFolderUrl) {
    const url = String(rootFolderUrl || '').trim();
    if (!url || !/^https?:\/\//i.test(url)) return [];
    const cloudHub = require('./cloud-hub');
    const folderId = cloudHub.extractGoogleDriveFolderId?.(url);
    if (!folderId) return [];
    try {
        const embedUrl = `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}#list`;
        const resp = await axios.get(embedUrl, { headers: CLOUD_HOOK_HTTP_HEADERS, timeout: 15000, responseType: 'text' });
        const html = String(resp.data || '');
        const parsed = cloudHub.parseGoogleDriveEmbeddedFolderHtml(html);
        const found = [];
        for (const sub of (parsed.folders || [])) {
            if (!sub?.id || !HOOK_FOLDER_NAME_RE.test(String(sub.name || ''))) continue;
            const subUrl = sub.url || `https://drive.google.com/drive/folders/${sub.id}`;
            found.push({
                id: `hf_gd_${sub.id.slice(0, 12)}`,
                name: String(sub.name || '钩子视频').trim(),
                series: String(sub.name || '钩子视频').trim(),
                url: subUrl,
                note: '自动从云端中控谷歌根目录识别',
                fromHub: true,
                updatedAt: new Date().toISOString(),
            });
        }
        return found;
    } catch (_) {
        return [];
    }
}

async function fetchCloudHookSourcesFromHub(options = {}, customCacheDir = '') {
    const cloudHub = require('./cloud-hub');
    const hubCfg = cloudHub.loadCloudHubSettings?.() || {};
    const rawHubUrl = String(options.hubUrl || hubCfg.hub_url || '').trim();
    const token = String(options.accessToken ?? hubCfg.access_token ?? '').trim();
    const fallbackDriveUrls = [];
    if (hubCfg.single_google_drive_url) fallbackDriveUrls.push(hubCfg.single_google_drive_url);
    if (Array.isArray(hubCfg.last_remote_urls)) fallbackDriveUrls.push(...hubCfg.last_remote_urls);

    if ((!rawHubUrl || !/^https?:\/\//i.test(rawHubUrl)) && fallbackDriveUrls.length === 0) {
        return { ok: false, reason: '尚未在「☁️ 云端中控」配置 Cloudflare Worker 或谷歌网盘根目录链接，请先配置或在下方直接粘贴链接', sources: loadCloudHookConfig(customCacheDir).sources };
    }

    const extracted = [];
    const seenExtracted = new Set();
    const addSource = (entry) => {
        const norm = normalizeCloudHookSourceEntry({ ...entry, fromHub: true });
        if (norm && !seenExtracted.has(norm.url.toLowerCase())) {
            seenExtracted.add(norm.url.toLowerCase());
            extracted.push(norm);
        }
    };
    const rootDriveCandidates = new Set(fallbackDriveUrls.map(u => String(u || '').trim()).filter(Boolean));

    if (rawHubUrl && /^https?:\/\//i.test(rawHubUrl)) {
        let reqUrl = rawHubUrl;
        try {
            const u = new URL(rawHubUrl);
            if (!u.searchParams.has('format')) u.searchParams.set('format', 'json');
            reqUrl = u.toString();
        } catch (_) {}

        const headers = { ...CLOUD_HOOK_HTTP_HEADERS, Accept: 'application/json' };
        if (token) {
            headers['X-Hub-Token'] = token;
            headers.Authorization = `Bearer ${token}`;
        }

        try {
            const resp = await axios.get(reqUrl, { headers, timeout: 15000, responseType: 'json', validateStatus: () => true });
            if (resp.status >= 400 && rootDriveCandidates.size === 0) {
                return { ok: false, reason: `Cloudflare 中控返回 HTTP ${resp.status}: ${resp.data?.error || '请检查地址或访问密码'}`, sources: loadCloudHookConfig(customCacheDir).sources };
            }
            if (resp.status < 400) {
                const data = (typeof resp.data === 'string') ? JSON.parse(resp.data) : (resp.data || {});
                if (Array.isArray(data.hook_folders)) {
                    data.hook_folders.forEach(addSource);
                }
                if (Array.isArray(data.hook_sources)) {
                    data.hook_sources.forEach(addSource);
                }
                if (typeof data.google_drive_url === 'string' && data.google_drive_url.trim()) {
                    rootDriveCandidates.add(data.google_drive_url.trim());
                }
                if (Array.isArray(data.google_drive_urls)) {
                    for (const item of data.google_drive_urls) {
                        const u = typeof item === 'string' ? item.trim() : String(item?.url || item?.drive_url || '').trim();
                        if (u) rootDriveCandidates.add(u);
                    }
                }
                if (Array.isArray(data.daily_projects)) {
                    for (const dp of data.daily_projects) {
                        const hay = `${dp?.title || ''} ${dp?.note || ''} ${dp?.category || ''}`;
                        if (HOOK_FOLDER_NAME_RE.test(hay)) {
                            addSource({
                                name: dp.title || '中控钩子源',
                                series: dp.title || '中控钩子',
                                url: dp.parent_folder_url || dp.url || dp.drive_url || '',
                                note: dp.note || '来自 Cloudflare 中控',
                            });
                        }
                    }
                }
            }
        } catch (err) {
            if (rootDriveCandidates.size === 0) {
                return { ok: false, reason: `连接 Cloudflare 中控失败: ${err?.message || err}`, sources: loadCloudHookConfig(customCacheDir).sources };
            }
        }
    }

    // Auto-discover any "钩子视频" / "hook" subfolder inside Cloud Hub's Google Drive root folder(s)
    for (const rootUrl of rootDriveCandidates) {
        if (HOOK_FOLDER_NAME_RE.test(rootUrl)) {
            addSource({ name: '云端钩子视频', series: '钩子视频', url: rootUrl, note: '来自云端中控' });
            continue;
        }
        const discovered = await discoverHookFoldersInDriveRoot(rootUrl);
        discovered.forEach(addSource);
    }

    const existing = loadCloudHookConfig(customCacheDir).sources;
    const existingUrls = new Set(existing.map(s => s.url.toLowerCase()));
    let addedCount = 0;
    const merged = [...existing];
    for (const s of extracted) {
        if (!existingUrls.has(s.url.toLowerCase())) {
            existingUrls.add(s.url.toLowerCase());
            merged.unshift(s);
            addedCount++;
        }
    }
    const saved = saveCloudHookConfig({ sources: merged, lastHubUrl: rawHubUrl }, customCacheDir);
    return {
        ok: true,
        hubUrl: rawHubUrl,
        extractedCount: extracted.length,
        addedCount,
        sources: saved.sources,
        message: extracted.length > 0
            ? `已从云端中控自动识别 ${extracted.length} 个钩子视频文件夹（新增 ${addedCount} 个）`
            : '已连接云端中控，但暂未检测到 hook_folders 或名为「钩子视频」的子文件夹（可在下方直接粘贴文件夹链接）',
    };
}

async function listCloudHookVideos(rawUrl, options = {}) {
    const url = String(rawUrl || '').trim();
    if (!url || !/^https?:\/\//i.test(url)) {
        return { ok: false, reason: '请输入有效的 http/https 云端链接', items: [], seriesList: [] };
    }
    const defaultSeries = String(options.series || '云端钩子').trim() || '云端钩子';
    const customCacheDir = options.customCacheDir || '';
    const cloudHub = require('./cloud-hub');

    try {
        // 1. Google Drive public folder (supports up to 3 levels of nested series subfolders)
        const folderId = cloudHub.extractGoogleDriveFolderId?.(url);
        if (folderId) {
            const collected = [];
            const seenFolderIds = new Set();
            let skippedImageCount = 0;
            const IMG_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp']);
            const walkDriveFolder = async (fId, seriesLabel, depth) => {
                if (!fId || seenFolderIds.has(fId)) return;
                seenFolderIds.add(fId);
                const embedUrl = `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(fId)}#list`;
                const resp = await axios.get(embedUrl, { headers: CLOUD_HOOK_HTTP_HEADERS, timeout: 18000, responseType: 'text' });
                const html = String(resp.data || '');
                let effectiveSeries = seriesLabel;
                if (depth === 0 && (!effectiveSeries || effectiveSeries === '云端钩子')) {
                    const titleM = html.match(/<title>([^<]+)<\/title>/i);
                    const folderTitle = titleM ? titleM[1].replace(/\s*-\s*Google Drive\s*$/i, '').trim() : '';
                    if (folderTitle) effectiveSeries = folderTitle;
                }
                const parsed = cloudHub.parseGoogleDriveEmbeddedFolderHtml(html);
                for (const file of (parsed.files || [])) {
                    const ext = path.extname(String(file.name || '')).toLowerCase();
                    if (IMG_EXTS.has(ext)) {
                        skippedImageCount++;
                        continue;
                    }
                    if (!HOOK_VIDEO_EXTS.has(ext)) continue;
                    const dlUrl = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(file.id)}`;
                    collected.push({
                        id: `gd_${file.id.slice(0, 14)}`,
                        name: file.name,
                        displayName: String(file.name || '').replace(/\.[^.]+$/, ''),
                        series: effectiveSeries || defaultSeries,
                        url: dlUrl,
                        shareUrl: file.url || `https://drive.google.com/file/d/${file.id}/view`,
                        sourceType: 'gdrive_folder',
                    });
                }
                if (depth < 3 && Array.isArray(parsed.folders)) {
                    for (const sub of parsed.folders.slice(0, 40)) {
                        if (!sub?.id) continue;
                        try {
                            const nextSeries = (depth === 0 || !effectiveSeries || effectiveSeries === '钩子视频' || effectiveSeries === '云端钩子')
                                ? (sub.name || effectiveSeries)
                                : `${effectiveSeries}/${sub.name || ''}`;
                            await walkDriveFolder(sub.id, nextSeries, depth + 1);
                        } catch (_) {}
                    }
                }
            };
            await walkDriveFolder(folderId, defaultSeries, 0);
            const items = _annotateCachedCloudHookItems(collected, customCacheDir);
            return {
                ok: true,
                sourceType: 'gdrive_folder',
                sourceUrl: url,
                items,
                imageOnlyCount: items.length === 0 ? skippedImageCount : 0,
                seriesList: Array.from(new Set(items.map(i => i.series))),
            };
        }

        // 2. Direct single video link or Google Drive single file link
        const singleDriveFileId = cloudHub.extractGoogleDriveFileId?.(url);
        if (singleDriveFileId || HOOK_VIDEO_URL_EXT_RE.test(url)) {
            const rawName = singleDriveFileId
                ? `${defaultSeries}_${singleDriveFileId.slice(0, 8)}.mp4`
                : decodeURIComponent(url.split(/[?#]/)[0].split('/').pop() || 'cloud_hook.mp4');
            const dlUrl = singleDriveFileId
                ? `https://drive.google.com/uc?export=download&id=${encodeURIComponent(singleDriveFileId)}`
                : url;
            const items = _annotateCachedCloudHookItems([{
                id: 'chv_' + crypto.createHash('sha1').update(dlUrl.toLowerCase()).digest('hex').slice(0, 12),
                name: rawName,
                displayName: rawName.replace(/\.[^.]+$/, ''),
                series: defaultSeries,
                url: dlUrl,
                shareUrl: url,
                sourceType: singleDriveFileId ? 'gdrive_file' : 'direct_video',
            }], customCacheDir);
            return {
                ok: true,
                sourceType: items[0].sourceType,
                sourceUrl: url,
                items,
                seriesList: [defaultSeries],
            };
        }

        // 3. Cloudflare Worker JSON / R2 XML bucket / HTML index listing
        const headers = { ...CLOUD_HOOK_HTTP_HEADERS };
        const token = String(options.accessToken || '').trim();
        if (token) {
            headers['X-Hub-Token'] = token;
            headers.Authorization = `Bearer ${token}`;
        }
        const resp = await axios.get(url, { headers, timeout: 15000, responseType: 'text', validateStatus: () => true });
        if (resp.status >= 400) {
            return { ok: false, reason: `读取云端地址失败 (HTTP ${resp.status})`, items: [], seriesList: [] };
        }
        const rawText = typeof resp.data === 'string' ? resp.data : JSON.stringify(resp.data || {});
        const trimmed = rawText.trim();
        let collected = [];
        let nestedFolders = [];
        if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
            try {
                const parsedJson = JSON.parse(trimmed);
                const res = _parseJsonHookPayload(parsedJson, url, defaultSeries);
                collected = res.videos;
                nestedFolders = res.nestedFolders;
            } catch (_) {}
        } else if (/<ListBucketResult|<Contents>/i.test(trimmed)) {
            collected = _parseR2OrXmlVideoListing(trimmed, url, defaultSeries);
        } else {
            // HTML directory listing fallback: scan <a href="...mp4">
            const hrefRe = /href=["']([^"']+\.(?:mp4|mov|mkv|webm|m4v)(?:\?[^"']*)?)["']/gi;
            let hm;
            const seen = new Set();
            while ((hm = hrefRe.exec(trimmed)) !== null) {
                try {
                    const resolved = new URL(hm[1], url).toString();
                    if (seen.has(resolved)) continue;
                    seen.add(resolved);
                    const fname = decodeURIComponent(resolved.split(/[?#]/)[0].split('/').pop() || 'hook.mp4');
                    collected.push({
                        id: 'chv_' + crypto.createHash('sha1').update(resolved.toLowerCase()).digest('hex').slice(0, 12),
                        name: fname,
                        displayName: fname.replace(/\.[^.]+$/, ''),
                        series: defaultSeries,
                        url: resolved,
                        shareUrl: resolved,
                        sourceType: 'html_index',
                    });
                } catch (_) {}
            }
        }
        const items = _annotateCachedCloudHookItems(collected, customCacheDir);
        return {
            ok: true,
            sourceType: nestedFolders.length && !items.length ? 'hub_index' : 'cloud_list',
            sourceUrl: url,
            items,
            nestedFolders,
            seriesList: Array.from(new Set(items.map(i => i.series))),
        };
    } catch (err) {
        return { ok: false, reason: `读取云端钩子列表失败: ${err?.message || err}`, items: [], seriesList: [] };
    }
}

async function downloadCloudHookVideo(options = {}) {
    const rawUrl = String(options.url || '').trim();
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
        return { ok: false, reason: '无效的下载链接' };
    }
    const series = String(options.series || '默认系列').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim() || '默认系列';
    const customCacheDir = options.customCacheDir || '';
    const cacheDir = customCacheDir ? path.resolve(customCacheDir) : getHookCacheDir();
    const targetDir = path.resolve(cacheDir, '云端钩子', series);
    const relDir = path.relative(path.resolve(cacheDir), targetDir);
    if (!relDir || relDir.startsWith('..') || path.isAbsolute(relDir)) {
        return { ok: false, reason: '非法系列目录名' };
    }
    fs.mkdirSync(targetDir, { recursive: true });

    const safeFile = sanitizeHookFileName(options.fileName || options.name || 'cloud_hook.mp4');
    const targetPath = path.resolve(targetDir, safeFile);
    const relTarget = path.relative(targetDir, targetPath);
    if (!relTarget || relTarget.startsWith('..') || path.isAbsolute(relTarget)) {
        return { ok: false, reason: '非法文件名' };
    }

    // Reuse already-downloaded valid file
    if (!options.force && fs.existsSync(targetPath)) {
        try {
            const st = fs.statSync(targetPath);
            if (st.isFile() && st.size > 4096) {
                return {
                    ok: true,
                    skipped: true,
                    localPath: targetPath,
                    item: buildHookEntry(targetPath, series, 'cloud'),
                };
            }
        } catch (_) {}
    }

    const cloudHub = require('./cloud-hub');
    let dlUrl = rawUrl;
    const gFileId = cloudHub.extractGoogleDriveFileId?.(rawUrl);
    if (gFileId) {
        dlUrl = `https://drive.usercontent.google.com/download?id=${encodeURIComponent(gFileId)}&export=download&confirm=t`;
    }

    const partPath = `${targetPath}.part_${Date.now()}`;
    try {
        const resp = await axios.get(dlUrl, {
            headers: CLOUD_HOOK_HTTP_HEADERS,
            responseType: 'stream',
            maxRedirects: 8,
            timeout: 120000,
            validateStatus: () => true,
        });
        if (resp.status >= 400) {
            return { ok: false, reason: `下载失败 (HTTP ${resp.status})` };
        }
        const ctype = String(resp.headers?.['content-type'] || '').toLowerCase();
        if (ctype.includes('text/html')) {
            return { ok: false, reason: '链接返回了网页而非视频文件（请确认 Google Drive 文件已设为「知道链接的任何人可查看」）' };
        }
        await new Promise((resolve, reject) => {
            const ws = fs.createWriteStream(partPath);
            resp.data.on('error', reject);
            ws.on('error', reject);
            ws.on('finish', resolve);
            resp.data.pipe(ws);
        });
        const st = fs.statSync(partPath);
        if (!st || st.size < 1024) {
            try { fs.unlinkSync(partPath); } catch (_) {}
            return { ok: false, reason: '下载文件体积异常（不足 1KB）' };
        }
        if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath);
        fs.renameSync(partPath, targetPath);
        try { await ensureHookThumbnail(targetPath, cacheDir); } catch (_) {}
        return {
            ok: true,
            skipped: false,
            localPath: targetPath,
            item: buildHookEntry(targetPath, series, 'cloud', cacheDir),
        };
    } catch (err) {
        try { if (fs.existsSync(partPath)) fs.unlinkSync(partPath); } catch (_) {}
        return { ok: false, reason: `下载失败: ${err?.message || err}` };
    }
}

function resolveCachedOutputPath(rawFileName, subSeries = '', customCacheDir = '') {
    const cacheDir = customCacheDir ? path.resolve(customCacheDir) : getHookCacheDir();
    try { fs.mkdirSync(cacheDir, { recursive: true }); } catch (_) {}
    const safeFile = sanitizeHookFileName(rawFileName);
    let targetDir = cacheDir;
    const cleanSub = String(subSeries || '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim();
    if (cleanSub && cleanSub !== '内置生成钩子' && cleanSub !== '.' && cleanSub !== '..') {
        targetDir = path.join(cacheDir, cleanSub);
        try { fs.mkdirSync(targetDir, { recursive: true }); } catch (_) {}
    }
    const targetPath = path.resolve(targetDir, safeFile);
    const rel = path.relative(path.resolve(cacheDir), targetPath);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
        return { ok: false, reason: '非法输出文件名' };
    }
    return { ok: true, cacheDir, outputPath: targetPath, fileName: safeFile };
}

function deleteCachedHookVideo(filePath, customCacheDir = '') {
    const cacheDir = path.resolve(customCacheDir || getHookCacheDir());
    const target = path.resolve(String(filePath || '').trim());
    const rel = path.relative(cacheDir, target);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
        return { ok: false, reason: '只能删除本地缓存目录内的钩子视频' };
    }
    try {
        if (fs.existsSync(target)) fs.unlinkSync(target);
        return { ok: true, deletedPath: target };
    } catch (err) {
        return { ok: false, reason: err?.message || String(err) };
    }
}

module.exports = {
    HOOK_VIDEO_EXTS,
    getHookCacheDir,
    sanitizeHookFileName,
    findExistingHookThumbPath,
    ensureHookThumbnail,
    scanHookVideoFolder,
    listCachedHookVideos,
    resolveCachedOutputPath,
    deleteCachedHookVideo,
    getCloudHookConfigPath,
    loadCloudHookConfig,
    saveCloudHookConfig,
    discoverHookFoldersInDriveRoot,
    fetchCloudHookSourcesFromHub,
    listCloudHookVideos,
    downloadCloudHookVideo,
    _parseR2OrXmlVideoListing,
    _parseJsonHookPayload,
};
