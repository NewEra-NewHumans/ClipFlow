/**
 * templates.js — 封存模板库 & 实时工程项目库 CRUD 服务
 *
 * 两个独立存储区共用同一原子读写、备份恢复与多级文件夹引擎：
 *   1. templateStore    -> userData/videokit-templates/       (📂 模板库：封存快照，不会因工作区编辑自动覆写)
 *   2. liveProjectStore -> userData/videokit-live-projects/   (🗂️ 工程项目：实时读写、新建文件夹与新建空白标签)
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { app } = require('electron');
const sharedProfile = require('./sharedProfile');

function _safeId(id, label = '项目') {
    const clean = path.basename(String(id || '')).replace(/[^a-zA-Z0-9._-]/g, '_');
    if (!clean || clean === '.' || clean === '..') {
        throw new Error(`无效的${label} ID`);
    }
    return clean;
}

function _atomicWriteTextSync(targetFile, text) {
    fs.mkdirSync(path.dirname(targetFile), { recursive: true });
    const tmp = `${targetFile}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, text, 'utf-8');
    fs.renameSync(tmp, targetFile);
}

function _collectDescendantFolderIds(folders, rootId) {
    const result = new Set();
    const queue = [rootId];
    while (queue.length) {
        const cur = queue.shift();
        for (const f of folders) {
            if ((f.parentId || '') === cur && !result.has(f.id)) {
                result.add(f.id);
                queue.push(f.id);
            }
        }
    }
    return result;
}

function _normalizeFoldersData(raw) {
    const data = raw && typeof raw === 'object' ? raw : {};
    if (!Array.isArray(data.folders) || !data.assignments || typeof data.assignments !== 'object' || Array.isArray(data.assignments)) {
        throw new Error('文件夹数据无效');
    }
    const folderIds = new Set(data.folders.map(f => f && f.id).filter(Boolean));
    data.folders = data.folders.map(f => {
        const pid = String(f.parentId || '');
        const cleanParent = (pid && pid !== f.id && folderIds.has(pid)) ? pid : '';
        return { ...f, parentId: cleanParent };
    });
    if (!data.folderOrders || typeof data.folderOrders !== 'object' || Array.isArray(data.folderOrders)) {
        data.folderOrders = {};
    }
    if (Array.isArray(data.libraryOrder) && !Array.isArray(data.folderOrders[''])) {
        data.folderOrders[''] = [...data.libraryOrder];
    }
    return data;
}

function createLibraryStore({ dirName, idPrefix = 'tpl_', entityLabel = '模板', getCandidateDirs }) {
    const safeItemId = (id) => _safeId(id, entityLabel);
    const metadataCache = new Map();
    const MAX_ITEM_BACKUPS = 5;
    let cachedIndex = null;
    let cachedIndexSig = '';
    let dedupeChecked = false;
    const itemFileRegex = new RegExp(`^${idPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[a-zA-Z0-9._-]+\\.json$`);

    function getDir() {
        let baseUserData = '';
        try {
            if (app && typeof app.getPath === 'function') {
                baseUserData = app.getPath('userData');
            }
        } catch (_) {}
        if (!baseUserData) {
            baseUserData = process.env.VIDEOKIT_DATA_DIR || sharedProfile.getPrimarySharedProfileDir();
        }
        const dir = path.join(baseUserData, dirName);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
        return dir;
    }

    function getAllDirs() {
        if (process.env.VIDEOKIT_TEST_PROFILE === '1' && process.env.VIDEOKIT_DATA_DIR) {
            return [getDir()];
        }
        const dirs = typeof getCandidateDirs === 'function' ? getCandidateDirs() : [];
        return (Array.isArray(dirs) && dirs.length) ? dirs : [getDir()];
    }

    function getIndexPath() {
        return path.join(getDir(), 'index.json');
    }

    function _computeIndexCacheSig() {
        const dirs = getAllDirs();
        const parts = [];
        for (const dir of dirs) {
            for (const fname of ['index.json', 'order.json']) {
                const f = path.join(dir, fname);
                try {
                    const st = fs.statSync(f);
                    parts.push(`${f}:${st.size}:${st.mtimeMs}`);
                } catch (_) {
                    parts.push(`${f}:missing`);
                }
            }
        }
        return parts.join('|');
    }

    function readIndex() {
        const sig = _computeIndexCacheSig();
        if (cachedIndex && cachedIndexSig === sig) {
            return cachedIndex.map(item => ({ ...item }));
        }
        const byId = new Map();
        for (const dir of [...getAllDirs()].reverse()) {
            const p = path.join(dir, 'index.json');
            try {
                let arr;
                try {
                    arr = JSON.parse(fs.readFileSync(p, 'utf-8'));
                    if (!Array.isArray(arr)) throw new Error('Invalid index');
                } catch (_) {
                    arr = [];
                    if (fs.existsSync(dir)) {
                        for (const filename of fs.readdirSync(dir)) {
                            if (!itemFileRegex.test(filename) && !/^tpl_[a-zA-Z0-9._-]+\.json$/.test(filename)) continue;
                            try {
                                const data = JSON.parse(fs.readFileSync(path.join(dir, filename), 'utf8'));
                                if (!data.id || `${safeItemId(data.id)}.json` !== filename || !data.projectData) continue;
                                const ck = String(data.projectData?.cloudMeta?.cloudKey || data.cloudMeta?.cloudKey || '').trim();
                                arr.push({
                                    id: data.id,
                                    name: data.name || '',
                                    description: data.description || '',
                                    thumbnail: data.thumbnail || '',
                                    tags: data.tags || [],
                                    ...(ck ? { cloudKey: ck } : {}),
                                    createdAt: data.createdAt,
                                    updatedAt: data.updatedAt,
                                    taskCount: data.projectData.tasks?.length || 0,
                                });
                            } catch (_) { /* Damaged files must not hide healthy items. */ }
                        }
                        if (arr.length) {
                            try {
                                if (fs.existsSync(p)) fs.copyFileSync(p, `${p}.before-recovery-${Date.now()}`);
                                _atomicWriteTextSync(p, arr.length > 40 ? JSON.stringify(arr) : JSON.stringify(arr, null, 2));
                            } catch (_) { }
                        }
                    }
                }
                for (const item of arr) {
                    if (!item || !item.id) continue;
                    const existing = byId.get(item.id);
                    const oldTime = existing ? (Date.parse(existing.updatedAt || existing.createdAt || '') || 0) : -1;
                    const newTime = Date.parse(item.updatedAt || item.createdAt || '') || 0;
                    if (!existing || newTime >= oldTime) {
                        byId.set(item.id, item);
                    }
                }
            } catch { }
        }
        const items = [...byId.values()].sort((a, b) => (Date.parse(b.updatedAt || b.createdAt || '') || 0) - (Date.parse(a.updatedAt || a.createdAt || '') || 0));
        try {
            const order = JSON.parse(fs.readFileSync(path.join(getDir(), 'order.json'), 'utf8'));
            if (Array.isArray(order)) {
                const ranks = new Map(order.map((id, i) => [id, i]));
                items.sort((a, b) => (ranks.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (ranks.get(b.id) ?? Number.MAX_SAFE_INTEGER));
            }
        } catch (_) { }
        cachedIndex = items;
        cachedIndexSig = _computeIndexCacheSig();
        return items.map(item => ({ ...item }));
    }

    function writeIndex(index) {
        const body = (Array.isArray(index) && index.length > 40)
            ? JSON.stringify(index)
            : JSON.stringify(index, null, 2);
        _atomicWriteTextSync(getIndexPath(), body);
        if (!sharedProfile.isIsolatedTestProfile()) {
            for (const dir of getAllDirs()) {
                const p = path.join(dir, 'index.json');
                if (path.resolve(p) === path.resolve(getIndexPath())) continue;
                try {
                    _atomicWriteTextSync(p, body);
                } catch { }
            }
        }
        cachedIndex = Array.isArray(index) ? index.map(item => ({ ...item })) : null;
        cachedIndexSig = _computeIndexCacheSig();
    }

    function backupItem(id) {
        const safeId = safeItemId(id);
        const file = path.join(getDir(), `${safeId}.json`);
        if (!fs.existsSync(file)) return;
        const backups = path.join(getDir(), 'backups', safeId);
        fs.mkdirSync(backups, { recursive: true });
        fs.copyFileSync(file, path.join(backups, `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.json`));
        try {
            const files = fs.readdirSync(backups).filter(f => f.endsWith('.json')).sort();
            while (files.length > MAX_ITEM_BACKUPS) {
                const oldest = files.shift();
                if (oldest) {
                    try { fs.unlinkSync(path.join(backups, oldest)); } catch (_) {}
                }
            }
        } catch (_) {}
    }

    function readFolders() {
        const file = path.join(getDir(), 'folders.json');
        if (!fs.existsSync(file)) return { folders: [], assignments: {}, folderOrders: {} };
        const data = JSON.parse(fs.readFileSync(file, 'utf8'));
        return _normalizeFoldersData(data);
    }

    function writeFolders(data) {
        const file = path.join(getDir(), 'folders.json');
        if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak`);
        _atomicWriteTextSync(file, JSON.stringify(data, null, 2));
        if (!sharedProfile.isIsolatedTestProfile()) {
            const body = JSON.stringify(data, null, 2);
            for (const dir of getAllDirs()) {
                const mirror = path.join(dir, 'folders.json');
                if (path.resolve(mirror) === path.resolve(file)) continue;
                try { _atomicWriteTextSync(mirror, body); } catch { }
            }
        }
    }

    function dedupeCloudLibraryItems() {
        let removedCount = 0;
        try {
            const foldersData = readFolders();
            const cloudFolderIds = new Set(
                (foldersData.folders || [])
                    .filter(f => f && String(f.name || '').trim() === '☁️ 云端同步工程')
                    .map(f => String(f.id))
            );
            if (cloudFolderIds.size === 0) return { removed: 0 };

            const index = readIndex();
            const byCluster = new Map();
            for (const item of index) {
                if (!item || !item.id) continue;
                const fid = String(foldersData.assignments?.[item.id] || '').trim();
                if (!fid || !cloudFolderIds.has(fid)) continue;
                const k = `${fid}::${String(item.name || '').trim()}::${Number(item.taskCount || 0)}`;
                if (!byCluster.has(k)) byCluster.set(k, []);
                byCluster.get(k).push(item);
            }

            const idsToRemove = new Set();
            const readCloudKey = (item) => {
                if (item.cloudKey) return String(item.cloudKey).trim();
                try {
                    const full = getItem(item.id);
                    return String(full?.projectData?.cloudMeta?.cloudKey || full?.cloudMeta?.cloudKey || '').trim();
                } catch (_) {
                    return '';
                }
            };

            for (const cluster of byCluster.values()) {
                if (cluster.length <= 1) continue;
                const bySubKey = new Map();
                for (const item of cluster) {
                    const ck = readCloudKey(item);
                    const subKey = ck || '__untagged__';
                    if (!bySubKey.has(subKey)) bySubKey.set(subKey, []);
                    bySubKey.get(subKey).push(item);
                }
                const untagged = bySubKey.get('__untagged__');
                if (untagged && bySubKey.size === 2) {
                    const taggedKey = [...bySubKey.keys()].find(k => k !== '__untagged__');
                    if (taggedKey) {
                        bySubKey.get(taggedKey).push(...untagged);
                        bySubKey.delete('__untagged__');
                    }
                }
                for (const [subKey, itemsInGroup] of bySubKey.entries()) {
                    if (itemsInGroup.length <= 1) continue;
                    itemsInGroup.sort((a, b) => (Date.parse(b.updatedAt || b.createdAt || '') || 0) - (Date.parse(a.updatedAt || a.createdAt || '') || 0));
                    const keeper = itemsInGroup[0];
                    if (subKey !== '__untagged__' && !keeper.cloudKey) {
                        keeper.cloudKey = subKey;
                    }
                    for (let j = 1; j < itemsInGroup.length; j++) {
                        idsToRemove.add(itemsInGroup[j].id);
                    }
                }
            }

            if (idsToRemove.size === 0) return { removed: 0 };

            const nextIndex = index.filter(it => it && !idsToRemove.has(it.id));
            for (const delId of idsToRemove) {
                const safeDelId = safeItemId(delId);
                for (const dir of getAllDirs()) {
                    try { fs.unlinkSync(path.join(dir, `${safeDelId}.json`)); } catch (_) {}
                    try { fs.rmSync(path.join(dir, 'backups', safeDelId), { recursive: true, force: true }); } catch (_) {}
                }
                if (foldersData.assignments && delId in foldersData.assignments) {
                    delete foldersData.assignments[delId];
                }
                metadataCache.delete(delId);
                removedCount++;
            }
            if (foldersData.folderOrders && typeof foldersData.folderOrders === 'object') {
                for (const fid of Object.keys(foldersData.folderOrders)) {
                    if (Array.isArray(foldersData.folderOrders[fid])) {
                        foldersData.folderOrders[fid] = foldersData.folderOrders[fid].filter(tok => !tok.startsWith('t:') || !idsToRemove.has(tok.slice(2)));
                    }
                }
            }
            writeIndex(nextIndex);
            writeFolders(foldersData);
        } catch (err) {
            console.warn('[templates] dedupeCloudLibraryItems failed:', err?.message || err);
        }
        return { removed: removedCount };
    }

    function _computeTemplateTypeFromProjectData(projectData) {
        const tasks = projectData?.tasks || [];
        if (tasks.length === 0) return '空白标签';
        const types = new Set();
        for (const task of tasks) {
            for (const overlay of task.overlays || []) {
                if (overlay.type === 'scroll') types.add('滚动字幕');
                if (overlay.type === 'textcard') types.add('文字卡片');
            }
            if (task.segments?.length) types.add('普通字幕');
        }
        return [...types].sort().join(' / ') || '视频';
    }

    let _asyncHydrationActive = false;
    function _scheduleAsyncMetadataHydration(pending) {
        if (_asyncHydrationActive || !Array.isArray(pending) || pending.length === 0) return;
        _asyncHydrationActive = true;
        const batch = pending.slice(0, 800);
        (async () => {
            const updates = new Map();
            try {
                for (let i = 0; i < batch.length; i++) {
                    const { id, file, key, sizeBytes } = batch[i];
                    try {
                        const raw = await fs.promises.readFile(file, 'utf8');
                        const data = JSON.parse(raw);
                        const templateType = _computeTemplateTypeFromProjectData(data?.projectData);
                        metadataCache.set(id, { key, templateType, sizeBytes });
                        updates.set(id, { templateType, sizeBytes });
                    } catch (_) {}
                    if ((i & 3) === 3) {
                        await new Promise(resolve => setImmediate(resolve));
                    }
                }
                if (updates.size > 0) {
                    const latestIdx = readIndex();
                    let dirty = false;
                    for (const entry of latestIdx) {
                        if (!entry?.id) continue;
                        const u = updates.get(entry.id);
                        if (u && (entry.templateType !== u.templateType || entry.sizeBytes !== u.sizeBytes)) {
                            entry.templateType = u.templateType;
                            entry.sizeBytes = u.sizeBytes;
                            dirty = true;
                        }
                    }
                    if (dirty) writeIndex(latestIdx);
                }
            } catch (_) {
            } finally {
                _asyncHydrationActive = false;
            }
        })();
    }

    function listItems() {
        if (!dedupeChecked && idPrefix === 'prj_') {
            dedupeChecked = true;
            const initialIdx = readIndex();
            if (initialIdx.length > 50) {
                // Defer legacy cloud-library dedupe off startup hot path so main process stays responsive
                const dedupeTimer = setTimeout(() => {
                    try { dedupeCloudLibraryItems(); } catch (_) {}
                }, 4000);
                if (typeof dedupeTimer.unref === 'function') dedupeTimer.unref();
            }
        }
        const dirs = getAllDirs();
        const pendingAsyncHydration = [];
        let syncReadCount = 0;
        const MAX_SYNC_METADATA_READS = 8;
        const MAX_SYNC_FILE_BYTES = 256 * 1024;

        const result = readIndex().map(item => {
            for (const dir of dirs) {
                const file = path.join(dir, `${safeItemId(item.id)}.json`);
                let stat = null;
                try { stat = fs.statSync(file); } catch (_) { continue; }
                try {
                    const key = `${file}:${stat.size}:${stat.mtimeMs}`;
                    let metadata = metadataCache.get(item.id);
                    if (!metadata || metadata.key !== key) {
                        if (item.templateType) {
                            metadata = { key, templateType: item.templateType, sizeBytes: stat.size };
                            metadataCache.set(item.id, metadata);
                        } else if (syncReadCount < MAX_SYNC_METADATA_READS && stat.size <= MAX_SYNC_FILE_BYTES) {
                            syncReadCount++;
                            const data = JSON.parse(fs.readFileSync(file, 'utf8'));
                            metadata = {
                                key,
                                templateType: _computeTemplateTypeFromProjectData(data?.projectData),
                                sizeBytes: stat.size,
                            };
                            metadataCache.set(item.id, metadata);
                        } else {
                            // Never freeze Electron's main thread reading hundreds of MBs synchronously on startup
                            const fallbackType = Number(item.taskCount || 0) === 0 ? '空白标签' : '视频';
                            pendingAsyncHydration.push({ id: item.id, file, key, sizeBytes: stat.size });
                            return { ...item, templateType: fallbackType, sizeBytes: stat.size };
                        }
                    }
                    return { ...item, templateType: metadata.templateType, sizeBytes: metadata.sizeBytes };
                } catch (_) { }
            }
            return { ...item, templateType: item.templateType || '未知', sizeBytes: item.sizeBytes || 0 };
        });

        if (pendingAsyncHydration.length > 0) {
            setImmediate(() => _scheduleAsyncMetadataHydration(pendingAsyncHydration));
        }
        return result;
    }

    async function getItemAsync(id) {
        const safeId = safeItemId(id);
        for (const dir of getAllDirs()) {
            const filePath = path.join(dir, `${safeId}.json`);
            try {
                const raw = await fs.promises.readFile(filePath, 'utf-8');
                return JSON.parse(raw);
            } catch (_) {}
        }
        throw new Error(`${entityLabel}不存在: ${safeId}`);
    }

    function getItem(id) {
        const safeId = safeItemId(id);
        for (const dir of getAllDirs()) {
            const filePath = path.join(dir, `${safeId}.json`);
            if (fs.existsSync(filePath)) {
                return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
            }
        }
        throw new Error(`${entityLabel}不存在: ${safeId}`);
    }

    function getItemsByIds(ids) {
        if (!Array.isArray(ids) || !ids.length) return [];
        const results = [];
        for (const rawId of ids) {
            if (!rawId) continue;
            try { results.push(getItem(rawId)); } catch (_) { }
        }
        return results;
    }

    function saveItem({ id, name, description, thumbnail, tags, projectData, folderId }) {
        if (folderId !== undefined && folderId !== '' && !readFolders().folders.some(folder => folder.id === folderId)) {
            throw new Error('保存目标文件夹不存在，请重新选择文件夹');
        }
        const now = new Date().toISOString();
        const itemId = id ? safeItemId(id) : `${idPrefix}${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;

        if (id) backupItem(itemId);
        const fullData = {
            id: itemId,
            name,
            description: description || '',
            thumbnail: thumbnail || '',
            tags: tags || [],
            createdAt: now,
            updatedAt: now,
            projectData,
        };

        const filePath = path.join(getDir(), `${itemId}.json`);
        if (id) {
            for (const dir of getAllDirs()) {
                const candidate = path.join(dir, `${itemId}.json`);
                if (fs.existsSync(candidate)) {
                    try {
                        const existing = JSON.parse(fs.readFileSync(candidate, 'utf-8'));
                        fullData.createdAt = existing.createdAt || now;
                        break;
                    } catch { }
                }
            }
        }

        const fullBody = JSON.stringify(fullData, null, 2);
        _atomicWriteTextSync(filePath, fullBody);
        if (!sharedProfile.isIsolatedTestProfile()) {
            for (const dir of getAllDirs()) {
                const mirrorPath = path.join(dir, `${itemId}.json`);
                if (path.resolve(mirrorPath) === path.resolve(filePath)) continue;
                try { _atomicWriteTextSync(mirrorPath, fullBody); } catch { }
            }
        }

        const index = readIndex();
        const existingIdx = index.findIndex(t => t.id === itemId);
        const cloudKey = String(projectData?.cloudMeta?.cloudKey || '').trim();
        const templateType = _computeTemplateTypeFromProjectData(projectData);
        const sizeBytes = Buffer.byteLength(fullBody, 'utf8');
        const indexEntry = {
            id: itemId,
            name,
            description: description || '',
            thumbnail: thumbnail || '',
            tags: tags || [],
            ...(cloudKey ? { cloudKey } : {}),
            templateType,
            sizeBytes,
            createdAt: fullData.createdAt,
            updatedAt: now,
            taskCount: projectData?.tasks?.length || 0,
        };
        if (existingIdx >= 0) index[existingIdx] = indexEntry;
        else index.unshift(indexEntry);
        writeIndex(index);
        if (folderId !== undefined) moveItemsToFolder([itemId], folderId || '');
        return { id: itemId, success: true };
    }

    function deleteItem(id) {
        const safeId = safeItemId(id);
        for (const dir of getAllDirs()) {
            const filePath = path.join(dir, `${safeId}.json`);
            if (fs.existsSync(filePath)) {
                try { fs.unlinkSync(filePath); } catch { }
            }
        }
        const index = readIndex().filter(t => t.id !== safeId);
        writeIndex(index);
        try {
            const folders = readFolders();
            if (folders.assignments[safeId]) {
                delete folders.assignments[safeId];
                writeFolders(folders);
            }
        } catch (_) { }
        return { success: true };
    }

    function renameItem(id, newName) {
        const safeId = safeItemId(id);
        let targetPath = '';
        for (const dir of getAllDirs()) {
            const candidate = path.join(dir, `${safeId}.json`);
            if (fs.existsSync(candidate)) {
                targetPath = candidate;
                break;
            }
        }
        if (!targetPath) {
            throw new Error(`${entityLabel}不存在: ${safeId}`);
        }
        const data = JSON.parse(fs.readFileSync(targetPath, 'utf-8'));
        data.name = newName;
        data.updatedAt = new Date().toISOString();
        const body = JSON.stringify(data, null, 2);
        _atomicWriteTextSync(path.join(getDir(), `${safeId}.json`), body);
        if (!sharedProfile.isIsolatedTestProfile()) {
            for (const dir of getAllDirs()) {
                const mirrorPath = path.join(dir, `${safeId}.json`);
                try {
                    if (fs.existsSync(mirrorPath)) _atomicWriteTextSync(mirrorPath, body);
                } catch { }
            }
        }
        const index = readIndex();
        const entry = index.find(t => t.id === safeId);
        if (entry) {
            entry.name = newName;
            entry.updatedAt = data.updatedAt;
        }
        writeIndex(index);
        return { success: true };
    }

    function reorderItems(ids) {
        if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string') || new Set(ids).size !== ids.length) {
            throw new Error(`无效的${entityLabel}顺序`);
        }
        const existing = readIndex().map(item => item.id);
        if (ids.length !== existing.length || ids.some(id => !existing.includes(id))) {
            throw new Error(`${entityLabel}列表已变化，请刷新后重试`);
        }
        _atomicWriteTextSync(path.join(getDir(), 'order.json'), JSON.stringify(ids));
        return { success: true };
    }

    function updateThumbnail(id, thumbnail) {
        if (typeof thumbnail !== 'string') throw new Error('无效的封面');
        const item = getItem(id);
        backupItem(id);
        item.thumbnail = thumbnail;
        _atomicWriteTextSync(path.join(getDir(), `${safeItemId(id)}.json`), JSON.stringify(item, null, 2));
        const index = readIndex();
        const entry = index.find(t => t.id === id);
        if (entry) entry.thumbnail = thumbnail;
        writeIndex(index);
        return { success: true };
    }

    function createFolder(name, parentId = '') {
        name = String(name || '').trim();
        if (!name || name.length > 200) throw new Error('请输入有效的文件夹名称（最多200字）');
        const data = readFolders();
        const cleanParentId = String(parentId || '').trim();
        if (cleanParentId && !data.folders.some(f => f.id === cleanParentId)) {
            throw new Error('上级文件夹不存在');
        }
        if (data.folders.some(f => (f.parentId || '') === cleanParentId && f.name === name)) {
            throw new Error('当前目录已有同名文件夹');
        }
        const now = new Date().toISOString();
        const folder = { id: 'folder_' + crypto.randomUUID(), name, parentId: cleanParentId, createdAt: now, updatedAt: now };
        data.folders.push(folder);
        writeFolders(data);
        return { success: true, folder };
    }

    function renameFolder(id, name) {
        name = String(name || '').trim();
        if (!name || name.length > 200) throw new Error('请输入有效的文件夹名称（最多200字）');
        const data = readFolders();
        const folder = data.folders.find(f => f.id === id);
        if (!folder) throw new Error('文件夹不存在');
        const pid = folder.parentId || '';
        if (data.folders.some(f => f.id !== id && (f.parentId || '') === pid && f.name === name)) {
            throw new Error('当前目录已有同名文件夹');
        }
        folder.name = name;
        folder.updatedAt = new Date().toISOString();
        writeFolders(data);
        return { success: true };
    }

    function moveItemsToFolder(ids, folderId) {
        if (!Array.isArray(ids) || !ids.length || ids.some(id => typeof id !== 'string')) {
            throw new Error(`请选择${entityLabel}`);
        }
        const data = readFolders();
        folderId = folderId || '';
        if (folderId && !data.folders.some(f => f.id === folderId)) throw new Error('文件夹不存在');
        const available = new Set(readIndex().map(t => t.id));
        if (ids.some(id => !available.has(id))) throw new Error(`${entityLabel}不存在`);
        const affected = new Set([folderId]);
        const targetKeySet = Array.isArray(data.folderOrders?.[folderId]) ? new Set(data.folderOrders[folderId]) : null;
        for (const id of ids) {
            const prevFolder = data.assignments[id] || '';
            affected.add(prevFolder);
            if (prevFolder !== folderId && Array.isArray(data.folderOrders?.[prevFolder])) {
                data.folderOrders[prevFolder] = data.folderOrders[prevFolder].filter(k => k !== `t:${id}`);
                if (!prevFolder) data.libraryOrder = [...data.folderOrders['']];
            }
            if (folderId) data.assignments[id] = folderId;
            else delete data.assignments[id];
            // Keep existing manual folder order intact by appending newly inserted/moved items at the end.
            if (targetKeySet && !targetKeySet.has(`t:${id}`)) {
                data.folderOrders[folderId].push(`t:${id}`);
                targetKeySet.add(`t:${id}`);
            }
        }
        if (targetKeySet && !folderId) {
            data.libraryOrder = [...data.folderOrders['']];
        }
        for (const f of data.folders) if (affected.has(f.id)) f.updatedAt = new Date().toISOString();
        writeFolders(data);
        return { success: true };
    }

    function moveFolders(folderIds, targetParentId = '') {
        if (!Array.isArray(folderIds) || !folderIds.length || folderIds.some(id => typeof id !== 'string')) {
            throw new Error('请选择要移动的文件夹');
        }
        const data = readFolders();
        const cleanTarget = String(targetParentId || '').trim();
        if (cleanTarget && !data.folders.some(f => f.id === cleanTarget)) {
            throw new Error('目标文件夹不存在');
        }
        const movingSet = new Set(folderIds);
        for (const fid of movingSet) {
            const folder = data.folders.find(f => f.id === fid);
            if (!folder) throw new Error('文件夹不存在');
            if (cleanTarget === fid) throw new Error('不能把文件夹移入自己');
            const descendants = _collectDescendantFolderIds(data.folders, fid);
            if (cleanTarget && descendants.has(cleanTarget)) {
                throw new Error('不能把文件夹移入自己的子文件夹');
            }
            const collision = data.folders.find(f =>
                !movingSet.has(f.id) &&
                (f.parentId || '') === cleanTarget &&
                f.name === folder.name
            );
            if (collision) throw new Error(`目标文件夹内已存在同名子文件夹「${folder.name}」`);
        }
        const now = new Date().toISOString();
        const touched = new Set([cleanTarget]);
        for (const f of data.folders) {
            if (movingSet.has(f.id)) {
                touched.add(f.parentId || '');
                f.parentId = cleanTarget;
                f.updatedAt = now;
            }
        }
        for (const f of data.folders) if (touched.has(f.id)) f.updatedAt = now;
        writeFolders(data);
        return { success: true };
    }

    function deleteEmptyFolder(id) {
        const data = readFolders();
        if (!data.folders.some(f => f.id === id)) throw new Error('文件夹不存在');
        if (data.folders.some(f => (f.parentId || '') === id)) throw new Error('请先移出或删除子文件夹');
        const available = new Set(readIndex().map(t => t.id));
        if (Object.entries(data.assignments).some(([key, value]) => value === id && available.has(key))) {
            throw new Error(`请先移出文件夹内的${entityLabel}`);
        }
        data.folders = data.folders.filter(f => f.id !== id);
        for (const key of Object.keys(data.assignments)) if (data.assignments[key] === id) delete data.assignments[key];
        if (data.folderOrders) delete data.folderOrders[id];
        writeFolders(data);
        return { success: true };
    }

    function reorderLibrary(order, parentId = '') {
        if (!Array.isArray(order) || order.some(id => typeof id !== 'string') || new Set(order).size !== order.length) {
            throw new Error('无效的排列顺序');
        }
        const cleanParentId = String(parentId || '').trim();
        const data = readFolders();
        const childFolders = data.folders.filter(f => (f.parentId || '') === cleanParentId);
        const directItems = readIndex().filter(t => (data.assignments[t.id] || '') === cleanParentId);
        const expected = [...childFolders.map(f => 'f:' + f.id), ...directItems.map(t => 't:' + t.id)];
        const valid = new Set(expected);
        if (order.length !== expected.length || order.some(id => !valid.has(id))) {
            throw new Error(`${entityLabel}库当前目录已变化，请刷新后重试`);
        }
        if (!data.folderOrders || typeof data.folderOrders !== 'object') data.folderOrders = {};
        data.folderOrders[cleanParentId] = order;
        if (!cleanParentId) data.libraryOrder = order;
        writeFolders(data);
        return { success: true };
    }

    function isTaskRowIncomplete(task) {
        if (!task || typeof task !== 'object') return false;
        const hasBg = Boolean(
            (task.bgPath && String(task.bgPath).trim()) ||
            (task.videoPath && String(task.videoPath).trim()) ||
            (Array.isArray(task.bgClipPool) && task.bgClipPool.some(p => {
                if (typeof p === 'string') return Boolean(p.trim());
                return Boolean(p && typeof p === 'object' && String(p.path || p.filePath || '').trim());
            })) ||
            (task.contentVideoPath && String(task.contentVideoPath).trim()) ||
            (task.concatVideoPath && String(task.concatVideoPath).trim()) ||
            (Array.isArray(task.clipPool) && task.clipPool.some(p => p && String(p).trim()))
        );
        return !hasBg;
    }

    function extractCalendarDateIso(rawText, refNow) {
        const s = String(rawText || '').trim();
        if (!s) return '';
        const todayUtcMs = Date.UTC(refNow.getFullYear(), refNow.getMonth(), refNow.getDate());
        const pickClosestYear = (mon, day) => {
            if (mon < 1 || mon > 12 || day < 1 || day > 31) return '';
            const y = refNow.getFullYear();
            let bestIso = '';
            let bestDiff = Infinity;
            for (const cy of [y - 1, y, y + 1]) {
                const d = new Date(Date.UTC(cy, mon - 1, day));
                if (d.getUTCFullYear() !== cy || d.getUTCMonth() !== (mon - 1) || d.getUTCDate() !== day) continue;
                const diff = Math.abs(d.getTime() - todayUtcMs);
                if (diff < bestDiff) {
                    bestDiff = diff;
                    bestIso = `${cy}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                }
            }
            return bestIso;
        };
        let m = s.match(/(?:^|[^\d])(20\d{2})[-_./年](\d{1,2})[-_./月](\d{1,2})[日号]?(?:[^\d]|$)/);
        if (m) {
            const cy = parseInt(m[1], 10), mon = parseInt(m[2], 10), day = parseInt(m[3], 10);
            const d = new Date(Date.UTC(cy, mon - 1, day));
            if (d.getUTCFullYear() === cy && d.getUTCMonth() === (mon - 1) && d.getUTCDate() === day) {
                return `${cy}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
            }
        }
        m = s.match(/(?:^|[^\d])(20\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?:[^\d]|$)/);
        if (m) {
            const cy = parseInt(m[1], 10), mon = parseInt(m[2], 10), day = parseInt(m[3], 10);
            const d = new Date(Date.UTC(cy, mon - 1, day));
            if (d.getUTCFullYear() === cy && d.getUTCMonth() === (mon - 1) && d.getUTCDate() === day) {
                return `${cy}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
            }
        }
        m = s.match(/(?:^|[^\d])(\d{1,2})[-_./月](\d{1,2})[日号]?(?:[^\d]|$)/);
        if (m) return pickClosestYear(parseInt(m[1], 10), parseInt(m[2], 10));
        m = s.match(/(?:^|[^\d])(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?:[^\d]|$)/);
        if (m) return pickClosestYear(parseInt(m[1], 10), parseInt(m[2], 10));
        return '';
    }

    function isProtectedTodayOrFuture({ name = '', folderPath = '', createdAt = '', updatedAt = '', nowDate = new Date() } = {}) {
        const refNow = (nowDate instanceof Date && !Number.isNaN(nowDate.getTime())) ? nowDate : new Date();
        const todayStartMs = new Date(refNow.getFullYear(), refNow.getMonth(), refNow.getDate(), 0, 0, 0, 0).getTime();
        const todayIso = `${refNow.getFullYear()}-${String(refNow.getMonth() + 1).padStart(2, '0')}-${String(refNow.getDate()).padStart(2, '0')}`;

        const updMs = Date.parse(updatedAt || '');
        if (Number.isFinite(updMs) && updMs >= todayStartMs) return true;
        const crtMs = Date.parse(createdAt || '');
        if (Number.isFinite(crtMs) && crtMs >= todayStartMs) return true;

        const nameDate = extractCalendarDateIso(name, refNow);
        if (nameDate && nameDate >= todayIso) return true;
        const folderDate = extractCalendarDateIso(folderPath, refNow);
        if (folderDate && folderDate >= todayIso) return true;
        return false;
    }

    function buildFolderPathLookup(foldersState) {
        const byId = new Map((foldersState?.folders || []).filter(f => f && f.id).map(f => [String(f.id), f]));
        const getPath = (fid) => {
            const parts = [];
            let cur = String(fid || '').trim();
            const guard = new Set();
            while (cur && byId.has(cur) && !guard.has(cur)) {
                guard.add(cur);
                const f = byId.get(cur);
                parts.unshift(String(f.name || '').trim());
                cur = String(f.parentId || '').trim();
            }
            return parts.filter(Boolean).join(' / ');
        };
        return { byId, getPath };
    }

    function countProjectDataEmptyRows(projectData) {
        if (!projectData || typeof projectData !== 'object') return 0;
        const tabs = Array.isArray(projectData.tabs) ? projectData.tabs : [];
        if (tabs.length > 0) {
            let cnt = 0;
            for (const tab of tabs) {
                if (Array.isArray(tab?.tasks)) {
                    cnt += tab.tasks.filter(isTaskRowIncomplete).length;
                }
            }
            return cnt;
        }
        return Array.isArray(projectData.tasks) ? projectData.tasks.filter(isTaskRowIncomplete).length : 0;
    }

    function scanHistoricalEmptyRows(options = {}) {
        const nowDate = Number.isFinite(Number(options.nowMs)) ? new Date(Number(options.nowMs)) : new Date();
        const excludeIds = new Set(Array.isArray(options.excludeIds) ? options.excludeIds.map(String) : []);
        const index = readIndex();
        const foldersState = readFolders();
        const assignments = foldersState?.assignments || {};
        const { getPath } = buildFolderPathLookup(foldersState);
        const affectedProjects = [];
        let totalEmptyRows = 0;
        let protectedTodayCount = 0;

        for (const item of index) {
            if (!item || !item.id || excludeIds.has(String(item.id))) continue;
            const fid = String(assignments[item.id] || '').trim();
            const folderPath = fid ? getPath(fid) : '';
            if (isProtectedTodayOrFuture({
                name: item.name,
                folderPath,
                createdAt: item.createdAt,
                updatedAt: item.updatedAt,
                nowDate,
            })) {
                protectedTodayCount++;
                continue;
            }
            let full = null;
            try { full = getItem(item.id); } catch (_) { continue; }
            const emptyCount = countProjectDataEmptyRows(full?.projectData);
            if (emptyCount > 0) {
                totalEmptyRows += emptyCount;
                affectedProjects.push({
                    id: String(item.id),
                    name: String(item.name || '未命名工程'),
                    folderId: fid,
                    folderPath,
                    emptyCount,
                    updatedAt: item.updatedAt || item.createdAt || '',
                });
            }
        }
        return {
            ok: true,
            totalEmptyRows,
            affectedProjects,
            protectedTodayCount,
        };
    }

    function cleanHistoricalEmptyRows(options = {}) {
        const nowDate = Number.isFinite(Number(options.nowMs)) ? new Date(Number(options.nowMs)) : new Date();
        const excludeIds = new Set(Array.isArray(options.excludeIds) ? options.excludeIds.map(String) : []);
        const allowedIds = Array.isArray(options.projectIds) && options.projectIds.length > 0
            ? new Set(options.projectIds.map(String))
            : null;
        const index = readIndex();
        const foldersState = readFolders();
        const assignments = foldersState?.assignments || {};
        const { getPath } = buildFolderPathLookup(foldersState);
        let cleanedRows = 0;
        let cleanedProjects = 0;
        const affectedProjects = [];
        let indexDirty = false;

        for (const item of index) {
            if (!item || !item.id) continue;
            const idStr = String(item.id);
            if (excludeIds.has(idStr)) continue;
            if (allowedIds && !allowedIds.has(idStr)) continue;
            const fid = String(assignments[idStr] || '').trim();
            const folderPath = fid ? getPath(fid) : '';
            if (isProtectedTodayOrFuture({
                name: item.name,
                folderPath,
                createdAt: item.createdAt,
                updatedAt: item.updatedAt,
                nowDate,
            })) {
                continue;
            }
            let full = null;
            try { full = getItem(idStr); } catch (_) { continue; }
            const pd = full?.projectData;
            if (!pd || typeof pd !== 'object') continue;
            const beforeCount = countProjectDataEmptyRows(pd);
            if (beforeCount <= 0) continue;

            if (Array.isArray(pd.tabs) && pd.tabs.length > 0) {
                for (const tab of pd.tabs) {
                    if (Array.isArray(tab?.tasks)) {
                        tab.tasks = tab.tasks.filter(t => !isTaskRowIncomplete(t));
                    }
                }
            }
            if (Array.isArray(pd.tasks)) {
                pd.tasks = pd.tasks.filter(t => !isTaskRowIncomplete(t));
                if (typeof pd.selectedIdx === 'number' && pd.selectedIdx >= pd.tasks.length) {
                    pd.selectedIdx = pd.tasks.length > 0 ? 0 : -1;
                }
            }

            try { backupItem(idStr); } catch (_) {}
            const safeId = safeItemId(idStr);
            const targetPath = path.join(getDir(), `${safeId}.json`);
            _atomicWriteTextSync(targetPath, JSON.stringify(full, null, 2));

            const remainingTaskCount = Array.isArray(pd.tasks)
                ? pd.tasks.length
                : (Array.isArray(pd.tabs) ? pd.tabs.reduce((s, t) => s + (Array.isArray(t?.tasks) ? t.tasks.length : 0), 0) : 0);
            item.taskCount = remainingTaskCount;
            indexDirty = true;
            cleanedRows += beforeCount;
            cleanedProjects++;
            affectedProjects.push({ id: idStr, name: String(item.name || ''), folderPath, cleaned: beforeCount });
        }

        if (indexDirty) {
            writeIndex(index);
        }

        return {
            ok: true,
            cleanedRows,
            cleanedProjects,
            affectedProjects,
        };
    }

    function pruneCloudLibraryItemsByCloudMeta(archivedEntries = [], cloudRootName = '☁️ 云端同步工程') {
        if (!Array.isArray(archivedEntries) || archivedEntries.length === 0) {
            return { removedItems: 0, removedFolders: 0, removedItemIds: [], removedFolderIds: [] };
        }
        const foldersState = readFolders();
        const folders = Array.isArray(foldersState?.folders) ? foldersState.folders : [];
        const assignments = foldersState?.assignments || {};
        const cloudRoot = folders.find(f => f && String(f.name || '').trim() === cloudRootName);
        if (!cloudRoot?.id) {
            return { removedItems: 0, removedFolders: 0, removedItemIds: [], removedFolderIds: [] };
        }
        const cloudTreeIds = new Set([String(cloudRoot.id)]);
        let expanded = true;
        while (expanded) {
            expanded = false;
            for (const f of folders) {
                if (f && f.id && cloudTreeIds.has(String(f.parentId || '')) && !cloudTreeIds.has(String(f.id))) {
                    cloudTreeIds.add(String(f.id));
                    expanded = true;
                }
            }
        }
        const archivedKeys = new Set();
        const archivedUrls = new Set();
        const archivedNames = new Set();
        for (const ent of archivedEntries) {
            if (!ent) continue;
            if (ent.key) archivedKeys.add(String(ent.key).trim());
            if (ent.cloudKey) archivedKeys.add(String(ent.cloudKey).trim());
            if (ent.url) archivedUrls.add(String(ent.url).trim());
            if (ent.resolved_url) archivedUrls.add(String(ent.resolved_url).trim());
            if (ent.title) archivedNames.add(String(ent.title).trim().toLowerCase());
            if (ent.date && ent.title) archivedNames.add(`${ent.date}_${ent.title}`.trim().toLowerCase());
        }

        const index = readIndex();
        const removedItemIds = [];
        for (const item of index) {
            if (!item?.id) continue;
            const assignedFid = String(assignments[item.id] || '').trim();
            if (!cloudTreeIds.has(assignedFid)) continue;
            let hit = Boolean(item.cloudKey && archivedKeys.has(String(item.cloudKey).trim()));
            if (!hit) {
                try {
                    const full = getItem(item.id);
                    const cm = full?.projectData?.cloudMeta || full?.cloudMeta || {};
                    const ck = String(cm.cloudKey || '').trim();
                    const cu = String(cm.cloudUrl || '').trim();
                    if ((ck && archivedKeys.has(ck)) || (cu && archivedUrls.has(cu))) {
                        hit = true;
                    }
                } catch (_) {}
            }
            if (!hit) {
                const subFolder = folders.find(f => String(f.id) === assignedFid && String(f.id) !== String(cloudRoot.id));
                const subNameLow = String(subFolder?.name || '').trim().toLowerCase();
                const itemNameLow = String(item.name || '').trim().toLowerCase();
                if (archivedNames.has(itemNameLow) || (subNameLow && archivedNames.has(subNameLow))) {
                    hit = true;
                }
            }
            if (hit) {
                try {
                    deleteItem(item.id);
                    removedItemIds.push(String(item.id));
                } catch (_) {}
            }
        }

        // Clean up any child subfolders under ☁️ 云端同步工程 that became empty (never delete cloudRoot itself)
        const removedFolderIds = [];
        const childFolders = folders.filter(f => f && String(f.id) !== String(cloudRoot.id) && cloudTreeIds.has(String(f.id)));
        // Deepest folders first
        for (let pass = 0; pass < 3; pass++) {
            const latestFolders = readFolders();
            const latestAssignments = latestFolders?.assignments || {};
            const latestList = Array.isArray(latestFolders?.folders) ? latestFolders.folders : [];
            let passRemoved = 0;
            for (const f of childFolders) {
                const fid = String(f.id);
                if (removedFolderIds.includes(fid)) continue;
                if (!latestList.some(x => String(x.id) === fid)) continue;
                const hasItems = Object.values(latestAssignments).some(v => String(v || '') === fid);
                const hasChildren = latestList.some(x => String(x.parentId || '') === fid);
                if (!hasItems && !hasChildren) {
                    try {
                        deleteEmptyFolder(fid);
                        removedFolderIds.push(fid);
                        passRemoved++;
                    } catch (_) {}
                }
            }
            if (passRemoved === 0) break;
        }

        return {
            removedItems: removedItemIds.length,
            removedFolders: removedFolderIds.length,
            removedItemIds,
            removedFolderIds,
        };
    }

    async function scanHistoricalEmptyRowsAsync(options = {}) {
        const nowDate = Number.isFinite(Number(options.nowMs)) ? new Date(Number(options.nowMs)) : new Date();
        const excludeIds = new Set(Array.isArray(options.excludeIds) ? options.excludeIds.map(String) : []);
        const index = readIndex();
        const foldersState = readFolders();
        const assignments = foldersState?.assignments || {};
        const { getPath } = buildFolderPathLookup(foldersState);
        const affectedProjects = [];
        let totalEmptyRows = 0;
        let protectedTodayCount = 0;

        for (let i = 0; i < index.length; i++) {
            const item = index[i];
            if (!item || !item.id || excludeIds.has(String(item.id))) continue;
            const fid = String(assignments[item.id] || '').trim();
            const folderPath = fid ? getPath(fid) : '';
            if (isProtectedTodayOrFuture({
                name: item.name,
                folderPath,
                createdAt: item.createdAt,
                updatedAt: item.updatedAt,
                nowDate,
            })) {
                protectedTodayCount++;
                continue;
            }
            let full = null;
            try { full = await getItemAsync(item.id); } catch (_) { continue; }
            const emptyCount = countProjectDataEmptyRows(full?.projectData);
            if (emptyCount > 0) {
                totalEmptyRows += emptyCount;
                affectedProjects.push({
                    id: String(item.id),
                    name: String(item.name || '未命名工程'),
                    folderId: fid,
                    folderPath,
                    emptyCount,
                    updatedAt: item.updatedAt || item.createdAt || '',
                });
            }
            if ((i & 7) === 7) {
                await new Promise(resolve => setImmediate(resolve));
            }
        }
        return {
            ok: true,
            totalEmptyRows,
            affectedProjects,
            protectedTodayCount,
        };
    }

    async function cleanHistoricalEmptyRowsAsync(options = {}) {
        const nowDate = Number.isFinite(Number(options.nowMs)) ? new Date(Number(options.nowMs)) : new Date();
        const excludeIds = new Set(Array.isArray(options.excludeIds) ? options.excludeIds.map(String) : []);
        const allowedIds = Array.isArray(options.projectIds) && options.projectIds.length > 0
            ? new Set(options.projectIds.map(String))
            : null;
        const index = readIndex();
        const foldersState = readFolders();
        const assignments = foldersState?.assignments || {};
        const { getPath } = buildFolderPathLookup(foldersState);
        let cleanedRows = 0;
        let cleanedProjects = 0;
        const affectedProjects = [];
        let indexDirty = false;

        for (let i = 0; i < index.length; i++) {
            const item = index[i];
            if (!item || !item.id) continue;
            const idStr = String(item.id);
            if (excludeIds.has(idStr)) continue;
            if (allowedIds && !allowedIds.has(idStr)) continue;
            const fid = String(assignments[idStr] || '').trim();
            const folderPath = fid ? getPath(fid) : '';
            if (isProtectedTodayOrFuture({
                name: item.name,
                folderPath,
                createdAt: item.createdAt,
                updatedAt: item.updatedAt,
                nowDate,
            })) {
                continue;
            }
            let full = null;
            try { full = await getItemAsync(idStr); } catch (_) { continue; }
            const pd = full?.projectData;
            if (!pd || typeof pd !== 'object') continue;
            const beforeCount = countProjectDataEmptyRows(pd);
            if (beforeCount <= 0) {
                if ((i & 7) === 7) await new Promise(resolve => setImmediate(resolve));
                continue;
            }

            if (Array.isArray(pd.tabs) && pd.tabs.length > 0) {
                for (const tab of pd.tabs) {
                    if (Array.isArray(tab?.tasks)) {
                        tab.tasks = tab.tasks.filter(t => !isTaskRowIncomplete(t));
                    }
                }
            }
            if (Array.isArray(pd.tasks)) {
                pd.tasks = pd.tasks.filter(t => !isTaskRowIncomplete(t));
                if (typeof pd.selectedIdx === 'number' && pd.selectedIdx >= pd.tasks.length) {
                    pd.selectedIdx = pd.tasks.length > 0 ? 0 : -1;
                }
            }

            try { backupItem(idStr); } catch (_) {}
            const safeId = safeItemId(idStr);
            const targetPath = path.join(getDir(), `${safeId}.json`);
            _atomicWriteTextSync(targetPath, JSON.stringify(full, null, 2));

            const remainingTaskCount = Array.isArray(pd.tasks)
                ? pd.tasks.length
                : (Array.isArray(pd.tabs) ? pd.tabs.reduce((s, t) => s + (Array.isArray(t?.tasks) ? t.tasks.length : 0), 0) : 0);
            item.taskCount = remainingTaskCount;
            indexDirty = true;
            cleanedRows += beforeCount;
            cleanedProjects++;
            affectedProjects.push({ id: idStr, name: String(item.name || ''), folderPath, cleaned: beforeCount });
            await new Promise(resolve => setImmediate(resolve));
        }

        if (indexDirty) {
            writeIndex(index);
        }

        return {
            ok: true,
            cleanedRows,
            cleanedProjects,
            affectedProjects,
        };
    }

    async function pruneCloudLibraryItemsByCloudMetaAsync(archivedEntries = [], cloudRootName = '☁️ 云端同步工程') {
        if (!Array.isArray(archivedEntries) || archivedEntries.length === 0) {
            return { removedItems: 0, removedFolders: 0, removedItemIds: [], removedFolderIds: [] };
        }
        const foldersState = readFolders();
        const folders = Array.isArray(foldersState?.folders) ? foldersState.folders : [];
        const assignments = foldersState?.assignments || {};
        const cloudRoot = folders.find(f => f && String(f.name || '').trim() === cloudRootName);
        if (!cloudRoot?.id) {
            return { removedItems: 0, removedFolders: 0, removedItemIds: [], removedFolderIds: [] };
        }
        const cloudTreeIds = new Set([String(cloudRoot.id)]);
        let expanded = true;
        while (expanded) {
            expanded = false;
            for (const f of folders) {
                if (f && f.id && cloudTreeIds.has(String(f.parentId || '')) && !cloudTreeIds.has(String(f.id))) {
                    cloudTreeIds.add(String(f.id));
                    expanded = true;
                }
            }
        }
        const archivedKeys = new Set();
        const archivedUrls = new Set();
        const archivedNames = new Set();
        for (const ent of archivedEntries) {
            if (!ent) continue;
            if (ent.key) archivedKeys.add(String(ent.key).trim());
            if (ent.cloudKey) archivedKeys.add(String(ent.cloudKey).trim());
            if (ent.url) archivedUrls.add(String(ent.url).trim());
            if (ent.resolved_url) archivedUrls.add(String(ent.resolved_url).trim());
            if (ent.title) archivedNames.add(String(ent.title).trim().toLowerCase());
            if (ent.date && ent.title) archivedNames.add(`${ent.date}_${ent.title}`.trim().toLowerCase());
        }

        const folderById = new Map(folders.map(f => [String(f.id), f]));
        const index = readIndex();
        const removedItemIdSet = new Set();
        let diskReads = 0;

        for (let i = 0; i < index.length; i++) {
            const item = index[i];
            if (!item?.id) continue;
            const assignedFid = String(assignments[item.id] || '').trim();
            if (!cloudTreeIds.has(assignedFid)) continue;

            const itemCloudKey = String(item.cloudKey || '').trim();
            let hit = Boolean(itemCloudKey && archivedKeys.has(itemCloudKey));
            if (!hit) {
                const subFolder = assignedFid !== String(cloudRoot.id) ? folderById.get(assignedFid) : null;
                const subNameLow = String(subFolder?.name || '').trim().toLowerCase();
                const itemNameLow = String(item.name || '').trim().toLowerCase();
                if (archivedNames.has(itemNameLow) || (subNameLow && archivedNames.has(subNameLow))) {
                    hit = true;
                }
            }
            if (!hit && !itemCloudKey) {
                // Only inspect JSON asynchronously for legacy untagged cloud entries, yielding to keep UI responsive
                try {
                    const full = await getItemAsync(item.id);
                    diskReads++;
                    const cm = full?.projectData?.cloudMeta || full?.cloudMeta || {};
                    const ck = String(cm.cloudKey || '').trim();
                    const cu = String(cm.cloudUrl || '').trim();
                    if ((ck && archivedKeys.has(ck)) || (cu && archivedUrls.has(cu))) {
                        hit = true;
                    }
                } catch (_) {}
                if ((diskReads & 3) === 3) {
                    await new Promise(resolve => setImmediate(resolve));
                }
            }
            if (hit) {
                removedItemIdSet.add(String(item.id));
            }
        }

        const removedItemIds = [...removedItemIdSet];
        if (removedItemIds.length > 0) {
            const dirs = getAllDirs();
            for (let i = 0; i < removedItemIds.length; i++) {
                const safeId = safeItemId(removedItemIds[i]);
                for (const dir of dirs) {
                    try { await fs.promises.rm(path.join(dir, `${safeId}.json`), { force: true }); } catch (_) {}
                }
                metadataCache.delete(removedItemIds[i]);
                if ((i & 7) === 7) await new Promise(resolve => setImmediate(resolve));
            }
            // Batch-write index.json and folders.json ONCE instead of N times inside the loop
            const nextIndex = readIndex().filter(t => t && !removedItemIdSet.has(String(t.id)));
            writeIndex(nextIndex);
            const latestFolders = readFolders();
            let foldersDirty = false;
            for (const delId of removedItemIds) {
                if (latestFolders.assignments && delId in latestFolders.assignments) {
                    delete latestFolders.assignments[delId];
                    foldersDirty = true;
                }
            }
            if (latestFolders.folderOrders && typeof latestFolders.folderOrders === 'object') {
                for (const fid of Object.keys(latestFolders.folderOrders)) {
                    if (Array.isArray(latestFolders.folderOrders[fid])) {
                        const prevLen = latestFolders.folderOrders[fid].length;
                        latestFolders.folderOrders[fid] = latestFolders.folderOrders[fid].filter(
                            tok => !tok.startsWith('t:') || !removedItemIdSet.has(tok.slice(2))
                        );
                        if (latestFolders.folderOrders[fid].length !== prevLen) foldersDirty = true;
                    }
                }
            }
            if (foldersDirty) writeFolders(latestFolders);
        }

        const removedFolderIds = [];
        const childFolders = folders.filter(f => f && String(f.id) !== String(cloudRoot.id) && cloudTreeIds.has(String(f.id)));
        if (childFolders.length > 0) {
            const latestFolders = readFolders();
            let foldersChanged = false;
            for (let pass = 0; pass < 3; pass++) {
                const latestAssignments = latestFolders?.assignments || {};
                const latestList = Array.isArray(latestFolders?.folders) ? latestFolders.folders : [];
                let passRemoved = 0;
                for (const f of childFolders) {
                    const fid = String(f.id);
                    if (removedFolderIds.includes(fid)) continue;
                    if (!latestList.some(x => String(x.id) === fid)) continue;
                    const hasItems = Object.values(latestAssignments).some(v => String(v || '') === fid);
                    const hasChildren = latestList.some(x => String(x.parentId || '') === fid);
                    if (!hasItems && !hasChildren) {
                        latestFolders.folders = latestFolders.folders.filter(x => String(x.id) !== fid);
                        if (latestFolders.folderOrders) delete latestFolders.folderOrders[fid];
                        removedFolderIds.push(fid);
                        foldersChanged = true;
                        passRemoved++;
                    }
                }
                if (passRemoved === 0) break;
            }
            if (foldersChanged) writeFolders(latestFolders);
        }

        return {
            removedItems: removedItemIds.length,
            removedFolders: removedFolderIds.length,
            removedItemIds,
            removedFolderIds,
        };
    }

    return {
        getDir,
        list: listItems,
        get: getItem,
        getAsync: getItemAsync,
        getByIds: getItemsByIds,
        save: saveItem,
        delete: deleteItem,
        rename: renameItem,
        reorder: reorderItems,
        updateThumbnail,
        readFolders,
        createFolder,
        renameFolder,
        moveItemsToFolder,
        moveFolders,
        deleteEmptyFolder,
        reorderLibrary,
        dedupeCloudLibraryItems,
        scanHistoricalEmptyRows,
        scanHistoricalEmptyRowsAsync,
        cleanHistoricalEmptyRows,
        cleanHistoricalEmptyRowsAsync,
        pruneCloudLibraryItemsByCloudMeta,
        pruneCloudLibraryItemsByCloudMetaAsync,
    };
}

const templateStore = createLibraryStore({
    dirName: 'videokit-templates',
    idPrefix: 'tpl_',
    entityLabel: '模板',
    getCandidateDirs: () => sharedProfile.getCandidateTemplateDirs(),
});

const liveProjectStore = createLibraryStore({
    dirName: 'videokit-live-projects',
    idPrefix: 'prj_',
    entityLabel: '工程',
    getCandidateDirs: () => {
        if (typeof sharedProfile.getCandidateLiveProjectDirs === 'function') {
            const dirs = sharedProfile.getCandidateLiveProjectDirs();
            if (Array.isArray(dirs) && dirs.length) return dirs;
        }
        let fallbackRoot = '';
        try {
            if (app && typeof app.getPath === 'function') fallbackRoot = app.getPath('userData');
        } catch (_) {}
        if (!fallbackRoot) fallbackRoot = process.env.VIDEOKIT_DATA_DIR || sharedProfile.getPrimarySharedProfileDir();
        return [path.join(fallbackRoot, 'videokit-live-projects')];
    },
});

/**
 * Copy templates/folders from sealed templateStore into liveProjectStore without modifying sealed templates.
 */
function importTemplatesIntoLiveProjects({ templateIds = [], targetFolderId = '', copyAllFolders = false } = {}) {
    const cleanTarget = String(targetFolderId || '').trim();
    const tplFoldersData = templateStore.readFolders();
    const allTemplates = templateStore.list();
    const liveFoldersData = liveProjectStore.readFolders();
    if (cleanTarget && !liveFoldersData.folders.some(f => f.id === cleanTarget)) {
        throw new Error('目标工程文件夹不存在');
    }

    const sourceIds = Array.isArray(templateIds) && templateIds.length
        ? templateIds.map(v => String(v || '').trim()).filter(Boolean)
        : allTemplates.map(t => t.id);

    const ensureLiveFolder = (parentId, name) => {
        const curFolders = liveProjectStore.readFolders().folders;
        const hit = curFolders.find(f => (f.parentId || '') === (parentId || '') && f.name === name);
        if (hit) return hit.id;
        const created = liveProjectStore.createFolder(name, parentId || '');
        return created.folder.id;
    };

    const folderMap = new Map([['', cleanTarget]]);
    const folderById = new Map((tplFoldersData.folders || []).map(f => [f.id, f]));
    const ensureSourceFolderChain = (srcFolderId) => {
        const cleanSrc = String(srcFolderId || '').trim();
        if (!cleanSrc) return cleanTarget;
        if (folderMap.has(cleanSrc)) return folderMap.get(cleanSrc);
        const chain = [];
        const seen = new Set();
        let cur = cleanSrc;
        while (cur && folderById.has(cur) && !seen.has(cur)) {
            seen.add(cur);
            chain.unshift(folderById.get(cur));
            cur = String(folderById.get(cur).parentId || '').trim();
        }
        let parentLiveId = cleanTarget;
        for (const f of chain) {
            if (!folderMap.has(f.id)) {
                parentLiveId = ensureLiveFolder(parentLiveId, f.name);
                folderMap.set(f.id, parentLiveId);
            } else {
                parentLiveId = folderMap.get(f.id);
            }
        }
        return folderMap.get(cleanSrc) || cleanTarget;
    };

    if (copyAllFolders) {
        for (const f of tplFoldersData.folders || []) {
            ensureSourceFolderChain(f.id);
        }
    }

    const existingLiveByFolder = new Map();
    const existingLiveList = liveProjectStore.list();
    const existingAssign = liveProjectStore.readFolders().assignments || {};
    for (const item of existingLiveList) {
        const fId = existingAssign[item.id] || '';
        if (!existingLiveByFolder.has(fId)) existingLiveByFolder.set(fId, new Set());
        existingLiveByFolder.get(fId).add(item.name);
    }

    const imported = [];
    for (const srcId of sourceIds) {
        let full;
        try { full = templateStore.get(srcId); } catch (_) { continue; }
        const srcFolder = tplFoldersData.assignments?.[srcId] || '';
        const destFolderId = copyAllFolders || !Array.isArray(templateIds) || !templateIds.length
            ? ensureSourceFolderChain(srcFolder)
            : cleanTarget;

        if (!existingLiveByFolder.has(destFolderId)) existingLiveByFolder.set(destFolderId, new Set());
        const usedNames = existingLiveByFolder.get(destFolderId);
        const baseName = String(full.name || '导入工程').trim() || '导入工程';
        let finalName = baseName;
        let idx = 2;
        while (usedNames.has(finalName)) {
            finalName = `${baseName} (${idx++})`;
        }
        usedNames.add(finalName);

        const res = liveProjectStore.save({
            name: finalName,
            description: full.description || '',
            thumbnail: full.thumbnail || '',
            tags: Array.isArray(full.tags) ? [...full.tags] : [],
            projectData: JSON.parse(JSON.stringify(full.projectData || { version: '2.0.0', tasks: [] })),
            folderId: destFolderId,
        });
        imported.push({ id: res.id, name: finalName, folderId: destFolderId, sourceTemplateId: srcId });
    }

    return {
        success: true,
        importedCount: imported.length,
        folderCount: Math.max(0, folderMap.size - 1),
        items: imported,
    };
}

module.exports = {
    createLibraryStore,
    templateStore,
    liveProjectStore,
    importTemplatesIntoLiveProjects,
    // Sealed Template Library (📂 模板库)
    listTemplates: templateStore.list,
    getTemplate: templateStore.get,
    getTemplatesByIds: templateStore.getByIds,
    saveTemplate: templateStore.save,
    deleteTemplate: templateStore.delete,
    renameTemplate: templateStore.rename,
    reorderTemplates: templateStore.reorder,
    updateTemplateThumbnail: templateStore.updateThumbnail,
    readTemplateFolders: templateStore.readFolders,
    createTemplateFolder: templateStore.createFolder,
    renameTemplateFolder: templateStore.renameFolder,
    moveTemplatesToFolder: templateStore.moveItemsToFolder,
    moveTemplateFolders: templateStore.moveFolders,
    deleteEmptyTemplateFolder: templateStore.deleteEmptyFolder,
    reorderTemplateLibrary: templateStore.reorderLibrary,
    // Live Project Library (🗂️ 工程项目)
    listLiveProjects: liveProjectStore.list,
    getLiveProject: liveProjectStore.get,
    getLiveProjectsByIds: liveProjectStore.getByIds,
    saveLiveProject: liveProjectStore.save,
    deleteLiveProject: liveProjectStore.delete,
    renameLiveProject: liveProjectStore.rename,
    reorderLiveProjects: liveProjectStore.reorder,
    updateLiveProjectThumbnail: liveProjectStore.updateThumbnail,
    readLiveProjectFolders: liveProjectStore.readFolders,
    createLiveProjectFolder: liveProjectStore.createFolder,
    renameLiveProjectFolder: liveProjectStore.renameFolder,
    moveLiveProjectsToFolder: liveProjectStore.moveItemsToFolder,
    moveLiveProjectFolders: liveProjectStore.moveFolders,
    deleteEmptyLiveProjectFolder: liveProjectStore.deleteEmptyFolder,
    reorderLiveProjectLibrary: liveProjectStore.reorderLibrary,
    scanHistoricalEmptyRows: liveProjectStore.scanHistoricalEmptyRows,
    scanHistoricalEmptyRowsAsync: liveProjectStore.scanHistoricalEmptyRowsAsync,
    cleanHistoricalEmptyRows: liveProjectStore.cleanHistoricalEmptyRows,
    cleanHistoricalEmptyRowsAsync: liveProjectStore.cleanHistoricalEmptyRowsAsync,
    pruneCloudLibraryItemsByCloudMeta: liveProjectStore.pruneCloudLibraryItemsByCloudMeta,
    pruneCloudLibraryItemsByCloudMetaAsync: liveProjectStore.pruneCloudLibraryItemsByCloudMetaAsync,
};
