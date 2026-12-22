'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');

const SUPPORTED_VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov', '.m4v', '.mkv', '.avi']);
const SUPPORTED_IMAGE_EXTS = new Set(['.gif', '.png', '.webp', '.jpg', '.jpeg', '.svg', '.apng']);
const ALL_SUPPORTED_EXTS = new Set([...SUPPORTED_VIDEO_EXTS, ...SUPPORTED_IMAGE_EXTS]);

const _inflightDownloads = new Map();

function decodeHtmlEntities(str = '') {
    return String(str || '')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'")
        .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
        .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

function sanitizeCloudAssetFileName(rawName, fallbackExt = '') {
    let s = decodeHtmlEntities(String(rawName || '').trim());
    s = s.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim();
    // Fix Google Drive Chinese copy naming: "绿幕特效.mp4 的副本" -> "绿幕特效_的副本.mp4"
    const copyMatch = /^(.*?)(\.(?:mp4|mov|mkv|webm|avi|m4v|gif|png|webp|jpe?g|svg))\s*(?:的副本|copy)(.*)$/i.exec(s);
    if (copyMatch) {
        const tail = copyMatch[3].trim();
        s = `${copyMatch[1]}_的副本${tail ? '_' + tail : ''}${copyMatch[2]}`;
    }
    if (!s) s = `cloud_asset${fallbackExt || '.mp4'}`;
    const ext = path.extname(s).toLowerCase();
    if (!ext && fallbackExt) s += fallbackExt;
    return s;
}

function getCloudAssetRootDir(customDir = '') {
    if (customDir) {
        fs.mkdirSync(customDir, { recursive: true });
        return customDir;
    }
    let profileDir = '';
    try {
        const { app } = require('electron');
        if (app && typeof app.getPath === 'function' && app.isReady?.()) {
            profileDir = app.getPath('userData');
        }
    } catch (_) {}
    if (!profileDir) {
        try {
            const sharedProfile = require('./sharedProfile');
            profileDir = sharedProfile.getPrimarySharedProfileDir() || '';
        } catch (_) {}
    }
    if (!profileDir) {
        profileDir = path.join(os.homedir(), '.videokit');
    }
    const root = path.join(profileDir, 'cloud_assets');
    fs.mkdirSync(root, { recursive: true });
    return root;
}

function getCloudAssetCacheDir(customDir = '') {
    const cacheDir = path.join(getCloudAssetRootDir(customDir), 'cache');
    fs.mkdirSync(cacheDir, { recursive: true });
    return cacheDir;
}

function getCloudLibraryRegistryPath(customDir = '') {
    return path.join(getCloudAssetRootDir(customDir), 'library.json');
}

function parseGoogleDriveUrl(rawInput) {
    const text = String(rawInput || '').trim();
    if (!text) return { kind: 'invalid', reason: '链接不能为空' };

    const folderMatch = /drive\.google\.com\/(?:drive\/(?:u\/\d+\/)?folders\/|embeddedfolderview\?[^#]*\bid=)([A-Za-z0-9_-]{15,})/i.exec(text);
    if (folderMatch) {
        return {
            kind: 'gdrive_folder',
            id: folderMatch[1],
            normalizedUrl: `https://drive.google.com/drive/folders/${folderMatch[1]}`,
        };
    }

    const filePathMatch = /drive\.google\.com\/file\/d\/([A-Za-z0-9_-]{15,})/i.exec(text);
    if (filePathMatch) {
        return {
            kind: 'gdrive_file',
            id: filePathMatch[1],
            normalizedUrl: `https://drive.google.com/file/d/${filePathMatch[1]}/view`,
        };
    }

    const queryIdMatch = /(?:drive\.google\.com\/(?:open|uc)|drive\.usercontent\.google\.com\/download)\?[^#]*\bid=([A-Za-z0-9_-]{15,})/i.exec(text);
    if (queryIdMatch) {
        return {
            kind: 'gdrive_file',
            id: queryIdMatch[1],
            normalizedUrl: `https://drive.google.com/file/d/${queryIdMatch[1]}/view`,
        };
    }

    if (/^https?:\/\//i.test(text)) {
        const cleanPath = text.split('?')[0].split('#')[0].toLowerCase();
        if (cleanPath.endsWith('.json')) {
            return { kind: 'manifest_json', id: crypto.createHash('sha1').update(text).digest('hex').slice(0, 16), normalizedUrl: text };
        }
        const ext = path.extname(cleanPath);
        if (ALL_SUPPORTED_EXTS.has(ext)) {
            return { kind: 'direct_media', id: crypto.createHash('sha1').update(text).digest('hex').slice(0, 16), normalizedUrl: text, ext };
        }
        return { kind: 'invalid', reason: '仅支持 Google Drive 文件夹/文件共享链接，或直接媒体/JSON 清单链接' };
    }

    if (/^[A-Za-z0-9_-]{24,64}$/.test(text)) {
        return {
            kind: 'gdrive_folder',
            id: text,
            normalizedUrl: `https://drive.google.com/drive/folders/${text}`,
        };
    }

    return { kind: 'invalid', reason: '无法识别该链接，请粘贴 Google Drive 文件夹或文件共享链接' };
}

function classifyMediaAsset(fileName, categoryName = '') {
    const cleanName = sanitizeCloudAssetFileName(fileName);
    const ext = path.extname(cleanName).toLowerCase();
    if (!ALL_SUPPORTED_EXTS.has(ext)) return null;

    const isVideo = SUPPORTED_VIDEO_EXTS.has(ext) || ext === '.gif';
    const mediaKind = isVideo ? 'video' : 'image';
    const combinedHint = `${categoryName} ${cleanName}`;

    let recommendedKeyMode = 'auto';
    let isGreenScreen = false;
    if (/(?:绿幕|抠绿|绿底|green[\s_-]*screen|chroma[\s_-]*key|chromakey)/i.test(combinedHint)) {
        recommendedKeyMode = 'green';
        isGreenScreen = true;
    } else if (/(?:黑底|black[\s_-]*bg|black[\s_-]*screen)/i.test(combinedHint)) {
        recommendedKeyMode = 'black';
    } else if (/(?:白底|white[\s_-]*bg|white[\s_-]*screen)/i.test(combinedHint)) {
        recommendedKeyMode = 'white';
    } else if (/(?:透明|免抠|alpha|transparent)/i.test(combinedHint)) {
        recommendedKeyMode = 'none';
    } else if (SUPPORTED_VIDEO_EXTS.has(ext)) {
        // Video overlays in sticker library default to auto (WebGL auto-detects green corners in <0.1ms!)
        recommendedKeyMode = 'auto';
    }

    return {
        cleanName,
        displayName: path.basename(cleanName, ext),
        ext,
        mediaKind,
        isGreenScreen,
        recommendedKeyMode,
    };
}

function buildGoogleDriveThumbnailUrl(fileId) {
    if (!fileId) return '';
    return `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=w240`;
}

async function _defaultFetchText(url, fetchFn = globalThis.fetch) {
    const res = await fetchFn(url, {
        redirect: 'follow',
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
            'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        },
    });
    const finalUrl = res.url || url;
    const text = await res.text();
    return { status: res.status, ok: res.ok, finalUrl, text };
}

function parseEmbeddedFolderViewHtml(html) {
    const entries = [];
    const regex = /<div class="flip-entry" id="entry-([A-Za-z0-9_-]+)"([\s\S]*?)(?=<div class="flip-entry"|$)/gi;
    let m;
    while ((m = regex.exec(String(html || ''))) !== null) {
        const id = m[1];
        const body = m[2] || '';
        const hrefMatch = /href="([^"]+)"/i.exec(body);
        const href = hrefMatch ? decodeHtmlEntities(hrefMatch[1]) : '';
        const titleMatch = /class="flip-entry-title">([\s\S]*?)<\/div>/i.exec(body);
        const rawTitle = titleMatch ? decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, '')).trim() : id;
        const isFolder = /\/folders\//i.test(href);
        entries.push({ id, name: rawTitle || id, href, isFolder });
    }
    return entries;
}

async function scanGoogleDriveFolder(folderId, opts = {}) {
    const fetchFn = opts.fetchFn || globalThis.fetch;
    const maxDepth = Number.isFinite(opts.maxDepth) ? opts.maxDepth : 3;
    const visited = new Set();

    let folderTitle = opts.label || '';
    if (!folderTitle) {
        try {
            const mainPage = await _defaultFetchText(`https://drive.google.com/drive/folders/${encodeURIComponent(folderId)}`, fetchFn);
            if (/accounts\.google\.com/i.test(mainPage.finalUrl)) {
                const err = new Error('该 Google Drive 文件夹未开启公开链接共享，请将云盘文件夹设为「知道链接的任何人可查看」');
                err.code = 'AUTH_REQUIRED';
                throw err;
            }
            const tm = /<title>([\s\S]*?)\s*-\s*Google\s*(?:Drive|云端硬盘)<\/title>/i.exec(mainPage.text)
                || /<title>([\s\S]*?)<\/title>/i.exec(mainPage.text);
            if (tm) {
                const candidate = decodeHtmlEntities(tm[1]).trim();
                if (candidate && !/^Google\s*(?:Drive|云端硬盘)$/i.test(candidate)) {
                    folderTitle = candidate;
                }
            }
        } catch (err) {
            if (err.code === 'AUTH_REQUIRED') throw err;
        }
    }
    if (!folderTitle) folderTitle = `云端素材夹_${folderId.slice(0, 6)}`;

    const items = [];
    async function walk(curId, relCategory, depth) {
        if (depth > maxDepth || visited.has(curId)) return;
        visited.add(curId);
        const embedUrl = `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(curId)}#list`;
        const page = await _defaultFetchText(embedUrl, fetchFn);
        if (/accounts\.google\.com/i.test(page.finalUrl)) {
            const err = new Error('该 Google Drive 文件夹需要登录权限，请右键文件夹 → 共享 → 设为「知道链接的任何人可查看」');
            err.code = 'AUTH_REQUIRED';
            throw err;
        }
        const entries = parseEmbeddedFolderViewHtml(page.text);
        for (const entry of entries) {
            if (entry.isFolder) {
                const nextCat = relCategory ? `${relCategory} / ${entry.name}` : entry.name;
                await walk(entry.id, nextCat, depth + 1);
            } else {
                const cat = relCategory || folderTitle;
                const info = classifyMediaAsset(entry.name, cat);
                if (!info) continue;
                items.push({
                    id: `gdrive_${entry.id}`,
                    driveFileId: entry.id,
                    name: info.cleanName,
                    displayName: info.displayName,
                    ext: info.ext,
                    mediaKind: info.mediaKind,
                    isGreenScreen: info.isGreenScreen,
                    recommendedKeyMode: info.recommendedKeyMode,
                    category: cat,
                    thumbnailUrl: buildGoogleDriveThumbnailUrl(entry.id),
                    directUrl: '',
                });
            }
        }
    }

    await walk(folderId, '', 0);
    return { folderTitle, items };
}

async function scanGoogleDriveSingleFile(fileId, opts = {}) {
    const fetchFn = opts.fetchFn || globalThis.fetch;
    const viewUrl = `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view`;
    const page = await _defaultFetchText(viewUrl, fetchFn);
    if (/accounts\.google\.com/i.test(page.finalUrl)) {
        const err = new Error('该 Google Drive 文件未开启共享，请设为「知道链接的任何人可查看」');
        err.code = 'AUTH_REQUIRED';
        throw err;
    }
    const tm = /<meta\s+property="og:title"\s+content="([^"]+)"/i.exec(page.text)
        || /<title>([\s\S]*?)\s*-\s*Google\s*(?:Drive|云端硬盘)<\/title>/i.exec(page.text);
    const rawName = tm ? decodeHtmlEntities(tm[1]).trim() : `${fileId}.mp4`;
    const category = opts.label || '单文件云素材';
    const info = classifyMediaAsset(rawName, category) || classifyMediaAsset(`${rawName}.mp4`, category);
    return {
        title: info.displayName,
        items: [{
            id: `gdrive_${fileId}`,
            driveFileId: fileId,
            name: info.cleanName,
            displayName: info.displayName,
            ext: info.ext,
            mediaKind: info.mediaKind,
            isGreenScreen: info.isGreenScreen,
            recommendedKeyMode: info.recommendedKeyMode,
            category,
            thumbnailUrl: buildGoogleDriveThumbnailUrl(fileId),
            directUrl: '',
        }],
    };
}

function _readRegistry(dataDir = '') {
    const regPath = getCloudLibraryRegistryPath(dataDir);
    try {
        if (fs.existsSync(regPath)) {
            const parsed = JSON.parse(fs.readFileSync(regPath, 'utf-8'));
            if (parsed && Array.isArray(parsed.sources)) return parsed;
        }
    } catch (_) {}
    return { version: 1, sources: [] };
}

function _writeRegistry(registry, dataDir = '') {
    const regPath = getCloudLibraryRegistryPath(dataDir);
    fs.mkdirSync(path.dirname(regPath), { recursive: true });
    const tmp = `${regPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(registry, null, 2), 'utf-8');
    fs.renameSync(tmp, regPath);
}

function resolveCachedAssetPath(item, dataDir = '') {
    const cacheDir = getCloudAssetCacheDir(dataDir);
    const keyPart = sanitizeCloudAssetFileName(item.driveFileId || item.id || 'asset');
    const safeFileName = sanitizeCloudAssetFileName(item.name || item.fileName || `${keyPart}${item.ext || '.mp4'}`);
    return path.join(cacheDir, `${keyPart}__${safeFileName}`);
}

function findExistingCachedFileByDriveId(driveFileId, dataDir = '') {
    if (!driveFileId) return '';
    const cacheDir = getCloudAssetCacheDir(dataDir);
    const prefix = `${sanitizeCloudAssetFileName(driveFileId)}__`;
    try {
        const entries = fs.readdirSync(cacheDir);
        for (const name of entries) {
            if (name.startsWith(prefix) && !name.endsWith('.part')) {
                const full = path.join(cacheDir, name);
                const st = fs.statSync(full);
                if (st.isFile() && st.size > 0) return full;
            }
        }
    } catch (_) {}
    return '';
}

function decorateItemsWithCacheState(sources, dataDir = '') {
    const allItems = [];
    const categorySet = new Set();
    for (const src of sources) {
        const list = Array.isArray(src.items) ? src.items : [];
        for (const item of list) {
            const expectedPath = resolveCachedAssetPath(item, dataDir);
            let localPath = '';
            try {
                if (fs.existsSync(expectedPath) && fs.statSync(expectedPath).size > 0) {
                    localPath = expectedPath;
                } else if (item.driveFileId) {
                    localPath = findExistingCachedFileByDriveId(item.driveFileId, dataDir);
                }
            } catch (_) {}
            const cat = item.category || src.title || '未分类';
            categorySet.add(cat);
            allItems.push({
                ...item,
                sourceId: src.id,
                sourceTitle: src.title,
                category: cat,
                cached: Boolean(localPath),
                localPath,
            });
        }
    }
    return {
        sources: sources.map(s => ({
            id: s.id,
            kind: s.kind,
            url: s.url,
            title: s.title,
            itemCount: Array.isArray(s.items) ? s.items.length : 0,
            updatedAt: s.updatedAt,
        })),
        categories: Array.from(categorySet),
        items: allItems,
    };
}

function listCloudAssetLibrary(opts = {}) {
    const reg = _readRegistry(opts.dataDir);
    return {
        ok: true,
        ...decorateItemsWithCacheState(reg.sources, opts.dataDir),
    };
}

async function addOrRefreshCloudAssetSource(opts = {}) {
    const parsed = parseGoogleDriveUrl(opts.url);
    if (parsed.kind === 'invalid') {
        return { ok: false, errorCode: 'INVALID_URL', reason: parsed.reason };
    }

    const fetchFn = opts.fetchFn || globalThis.fetch;
    const sourceId = `${parsed.kind}_${parsed.id}`;
    let title = String(opts.label || '').trim();
    let items = [];

    try {
        if (parsed.kind === 'gdrive_folder') {
            const scanned = await scanGoogleDriveFolder(parsed.id, { label: title, fetchFn, maxDepth: opts.maxDepth });
            title = title || scanned.folderTitle;
            items = scanned.items;
        } else if (parsed.kind === 'gdrive_file') {
            const scanned = await scanGoogleDriveSingleFile(parsed.id, { label: title, fetchFn });
            title = title || scanned.title;
            items = scanned.items;
        } else if (parsed.kind === 'manifest_json') {
            const res = await _defaultFetchText(parsed.normalizedUrl, fetchFn);
            const manifest = JSON.parse(res.text || '{}');
            title = title || String(manifest.title || manifest.name || '云端素材清单').trim();
            const rawList = Array.isArray(manifest.items) ? manifest.items : (Array.isArray(manifest) ? manifest : []);
            for (const entry of rawList) {
                if (!entry) continue;
                const entryUrl = String(entry.url || entry.drive_url || '').trim();
                const entryParsed = entry.driveFileId
                    ? { kind: 'gdrive_file', id: String(entry.driveFileId) }
                    : parseGoogleDriveUrl(entryUrl);
                const rawName = String(entry.name || entry.fileName || path.basename(entryUrl.split('?')[0]) || 'asset.mp4');
                const cat = String(entry.category || title || '云端清单');
                const info = classifyMediaAsset(rawName, cat);
                if (!info) continue;
                const driveId = entryParsed.kind === 'gdrive_file' ? entryParsed.id : '';
                items.push({
                    id: driveId ? `gdrive_${driveId}` : `url_${crypto.createHash('sha1').update(entryUrl || rawName).digest('hex').slice(0, 14)}`,
                    driveFileId: driveId,
                    name: info.cleanName,
                    displayName: String(entry.label || info.displayName),
                    ext: info.ext,
                    mediaKind: info.mediaKind,
                    isGreenScreen: entry.keyMode === 'green' || info.isGreenScreen,
                    recommendedKeyMode: entry.keyMode || info.recommendedKeyMode,
                    category: cat,
                    thumbnailUrl: entry.thumbnailUrl || (driveId ? buildGoogleDriveThumbnailUrl(driveId) : ''),
                    directUrl: driveId ? '' : entryUrl,
                });
            }
        } else if (parsed.kind === 'direct_media') {
            const rawName = decodeURIComponent(path.basename(parsed.normalizedUrl.split('?')[0])) || `media${parsed.ext}`;
            const cat = title || '直链素材';
            const info = classifyMediaAsset(rawName, cat);
            title = title || info.displayName;
            items = [{
                id: `direct_${parsed.id}`,
                driveFileId: '',
                name: info.cleanName,
                displayName: info.displayName,
                ext: info.ext,
                mediaKind: info.mediaKind,
                isGreenScreen: info.isGreenScreen,
                recommendedKeyMode: info.recommendedKeyMode,
                category: cat,
                thumbnailUrl: info.mediaKind === 'image' ? parsed.normalizedUrl : '',
                directUrl: parsed.normalizedUrl,
            }];
        }
    } catch (err) {
        return {
            ok: false,
            errorCode: err.code || 'SCAN_FAILED',
            reason: err.message || '读取云端素材链接失败',
        };
    }

    if (items.length === 0) {
        return {
            ok: false,
            errorCode: 'EMPTY_FOLDER',
            reason: '未在该云端链接中找到支持的视频或图标素材（支持 .mp4 / .webm / .mov / .gif / .png / .webp）',
        };
    }

    const reg = _readRegistry(opts.dataDir);
    const sourceRecord = {
        id: sourceId,
        kind: parsed.kind,
        driveId: parsed.id,
        url: parsed.normalizedUrl,
        title: title || '云端素材库',
        updatedAt: new Date().toISOString(),
        items,
    };
    const existingIdx = reg.sources.findIndex(s => s.id === sourceId);
    if (existingIdx >= 0) reg.sources[existingIdx] = sourceRecord;
    else reg.sources.unshift(sourceRecord);

    _writeRegistry(reg, opts.dataDir);
    return {
        ok: true,
        addedSource: {
            id: sourceRecord.id,
            title: sourceRecord.title,
            itemCount: items.length,
        },
        ...decorateItemsWithCacheState(reg.sources, opts.dataDir),
    };
}

function removeCloudAssetSource(opts = {}) {
    const sourceId = String(opts.sourceId || '').trim();
    const reg = _readRegistry(opts.dataDir);
    reg.sources = reg.sources.filter(s => s.id !== sourceId);
    _writeRegistry(reg, opts.dataDir);
    return {
        ok: true,
        ...decorateItemsWithCacheState(reg.sources, opts.dataDir),
    };
}

async function refreshAllCloudAssetSources(opts = {}) {
    const reg = _readRegistry(opts.dataDir);
    const errors = [];
    for (const src of [...reg.sources]) {
        const res = await addOrRefreshCloudAssetSource({
            url: src.url,
            label: src.title,
            dataDir: opts.dataDir,
            fetchFn: opts.fetchFn,
        });
        if (!res.ok) errors.push(`${src.title}: ${res.reason}`);
    }
    const latest = _readRegistry(opts.dataDir);
    return {
        ok: true,
        errors,
        ...decorateItemsWithCacheState(latest.sources, opts.dataDir),
    };
}

async function _streamResponseToFile(response, destTmpPath) {
    if (!response.body) {
        const buf = Buffer.from(await response.arrayBuffer());
        await fs.promises.writeFile(destTmpPath, buf);
        return buf.length;
    }
    const fileStream = fs.createWriteStream(destTmpPath);
    const nodeReadable = typeof response.body.pipe === 'function'
        ? response.body
        : Readable.fromWeb(response.body);
    await pipeline(nodeReadable, fileStream);
    const st = await fs.promises.stat(destTmpPath);
    return st.size;
}

async function downloadCloudAsset(opts = {}) {
    const driveFileId = String(opts.driveFileId || opts.fileId || '').trim();
    const directUrl = String(opts.directUrl || '').trim();
    if (!driveFileId && !directUrl) {
        return { ok: false, errorCode: 'MISSING_ID', reason: '缺少云端文件 ID 或下载链接' };
    }

    const fetchFn = opts.fetchFn || globalThis.fetch;
    const rawFileName = String(opts.fileName || opts.name || (driveFileId ? `${driveFileId}.mp4` : path.basename(directUrl.split('?')[0]) || 'asset.mp4'));
    const safeName = sanitizeCloudAssetFileName(rawFileName);
    const itemStub = {
        id: opts.id || (driveFileId ? `gdrive_${driveFileId}` : `direct_${crypto.createHash('sha1').update(directUrl).digest('hex').slice(0, 14)}`),
        driveFileId,
        name: safeName,
        ext: path.extname(safeName).toLowerCase() || '.mp4',
    };

    if (driveFileId && !opts.forceRedownload) {
        const anyCached = findExistingCachedFileByDriveId(driveFileId, opts.dataDir);
        if (anyCached) {
            return { ok: true, cached: true, localPath: anyCached, fileName: path.basename(anyCached), driveFileId };
        }
    }
    const targetPath = resolveCachedAssetPath(itemStub, opts.dataDir);
    if (!opts.forceRedownload) {
        try {
            if (fs.existsSync(targetPath) && fs.statSync(targetPath).size > 0) {
                return { ok: true, cached: true, localPath: targetPath, fileName: safeName, driveFileId };
            }
        } catch (_) {}
    }

    const inflightKey = `${opts.dataDir || ''}|${driveFileId || directUrl}`;
    if (_inflightDownloads.has(inflightKey)) {
        return _inflightDownloads.get(inflightKey);
    }

    const job = (async () => {
        const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.part`;
        try {
            let downloadUrl = directUrl || `https://drive.usercontent.google.com/download?id=${encodeURIComponent(driveFileId)}&export=download&confirm=t`;
            let res = await fetchFn(downloadUrl, {
                redirect: 'follow',
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
                },
            });

            if (!res.ok) {
                throw new Error(`云端下载返回 HTTP ${res.status}`);
            }

            const ctype = String(res.headers?.get?.('content-type') || '').toLowerCase();
            if (driveFileId && ctype.includes('text/html')) {
                const html = await res.text();
                if (/accounts\.google\.com/i.test(res.url || '') || /ServiceLogin/i.test(html)) {
                    throw new Error('该云端素材需要权限，请将 Google Drive 文件设为「知道链接的任何人可查看」');
                }
                const uuidMatch = /name="uuid"\s+value="([^"]+)"/i.exec(html);
                const confirmMatch = /name="confirm"\s+value="([^"]+)"/i.exec(html);
                const confirmVal = confirmMatch ? confirmMatch[1] : 't';
                const retryUrl = uuidMatch
                    ? `https://drive.usercontent.google.com/download?id=${encodeURIComponent(driveFileId)}&export=download&confirm=${encodeURIComponent(confirmVal)}&uuid=${encodeURIComponent(uuidMatch[1])}`
                    : `https://drive.google.com/uc?export=download&confirm=t&id=${encodeURIComponent(driveFileId)}`;
                res = await fetchFn(retryUrl, {
                    redirect: 'follow',
                    headers: {
                        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
                    },
                });
                if (!res.ok) throw new Error(`云端确认下载失败 HTTP ${res.status}`);
                const retryType = String(res.headers?.get?.('content-type') || '').toLowerCase();
                if (retryType.includes('text/html')) {
                    throw new Error('Google Drive 返回了网页而非媒体文件，请确认共享链接权限为「知道链接的任何人」');
                }
            }

            const writtenBytes = await _streamResponseToFile(res, tmpPath);
            if (writtenBytes <= 0) {
                throw new Error('下载的云端素材为空文件 (0 字节)');
            }

            // Guard against accidental HTML error payload disguised without text/html header
            const headBuf = Buffer.alloc(Math.min(64, writtenBytes));
            const fd = fs.openSync(tmpPath, 'r');
            try { fs.readSync(fd, headBuf, 0, headBuf.length, 0); } finally { fs.closeSync(fd); }
            const headText = headBuf.toString('utf8').trimStart().toLowerCase();
            if (headText.startsWith('<!doctype html') || headText.startsWith('<html')) {
                throw new Error('云端返回了网页内容而非视频/图片文件，请检查共享链接权限');
            }

            try { if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath); } catch (_) {}
            fs.renameSync(tmpPath, targetPath);

            return {
                ok: true,
                cached: false,
                localPath: targetPath,
                fileName: safeName,
                bytes: writtenBytes,
                driveFileId,
            };
        } catch (err) {
            try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch (_) {}
            return {
                ok: false,
                errorCode: 'DOWNLOAD_FAILED',
                reason: err.message || '下载云端素材失败',
                driveFileId,
            };
        }
    })().finally(() => {
        _inflightDownloads.delete(inflightKey);
    });

    _inflightDownloads.set(inflightKey, job);
    return job;
}

module.exports = {
    SUPPORTED_VIDEO_EXTS,
    SUPPORTED_IMAGE_EXTS,
    ALL_SUPPORTED_EXTS,
    sanitizeCloudAssetFileName,
    parseGoogleDriveUrl,
    classifyMediaAsset,
    parseEmbeddedFolderViewHtml,
    scanGoogleDriveFolder,
    scanGoogleDriveSingleFile,
    getCloudAssetRootDir,
    getCloudAssetCacheDir,
    listCloudAssetLibrary,
    addOrRefreshCloudAssetSource,
    removeCloudAssetSource,
    refreshAllCloudAssetSources,
    downloadCloudAsset,
    findExistingCachedFileByDriveId,
};
