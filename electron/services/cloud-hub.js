/**
 * Cloud Hub & Daily Project Sync Service
 *
 * Powers:
 * 1. Remote API Key Pool & Config sync from a master Cloudflare Worker / KV / R2 / JSON URL
 * 2. Daily Project ("日期贴") listing & one-click Google Drive direct download + smart local material relinking
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const settings = require('./settings');

function isGenericCloudProjectTitle(rawTitle) {
    const clean = String(rawTitle || '').trim();
    if (!clean) return true;
    return /^(?:默认|标签\s*\d+|(?:\d{4}-\d{2}-\d{2}[_\s-]*)?(?:临时云端工程|临时标签|云端工程|云端每日工程|云端可编辑工程|每日云端工程|每日工程|云端直连工程|本机直装云端工程|未命名工程|导入工程|工程|当前工程|全部工程))$/i.test(clean);
}

function getCloudHubSettingsPath() {
    return path.join(settings.getBackendDir(), 'cloud_hub_settings.json');
}

function getSafeStorage() {
    try { return require('electron').safeStorage; } catch { return null; }
}

function encryptSecret(secret) {
    const clean = String(secret || '').trim();
    if (!clean) return { token: '', token_encrypted: '' };
    const safeStorage = getSafeStorage();
    if (safeStorage?.isEncryptionAvailable?.()) {
        try {
            return {
                token: '',
                token_encrypted: safeStorage.encryptString(clean).toString('base64'),
            };
        } catch (_) {}
    }
    return { token: clean, token_encrypted: '' };
}

function decryptSecret(data) {
    if (data?.token && typeof data.token === 'string' && data.token.trim()) {
        return data.token.trim();
    }
    if (data?.token_encrypted && typeof data.token_encrypted === 'string') {
        const safeStorage = getSafeStorage();
        if (safeStorage?.isEncryptionAvailable?.()) {
            try {
                return safeStorage.decryptString(Buffer.from(data.token_encrypted, 'base64')).trim();
            } catch (_) {}
        }
    }
    return '';
}

function normalizeKeyArray(val) {
    if (Array.isArray(val)) {
        return [...new Set(val.map(v => String(v || '').trim()).filter(Boolean))];
    }
    if (typeof val === 'string') {
        return [...new Set(val.split(/[\r\n,]+/).map(v => v.trim()).filter(Boolean))];
    }
    return [];
}

const DEFAULT_CLOUD_CATEGORIES = [
    {
        id: 'daily_sticker',
        name: '日期贴',
        icon: '📅',
        keywords: ['日期贴', '每日日期贴', '每日工程', 'daily'],
        drive_url: '',
        builtin: true,
        order: 0,
    },
    {
        id: 'long_copy',
        name: '长文案',
        icon: '📝',
        keywords: ['长文案', '长文', '长篇', 'longform', 'long_copy', 'long-copy'],
        drive_url: '',
        builtin: true,
        order: 1,
    },
];

function normalizeIgnoreFolderKeywords(raw) {
    const arr = Array.isArray(raw)
        ? raw
        : (typeof raw === 'string' ? raw.split(/[,，;\r\n]+/) : []);
    const out = [];
    const seen = new Set();
    for (const item of arr) {
        const clean = String(item || '').trim();
        if (!clean) continue;
        const lower = clean.toLowerCase();
        if (seen.has(lower)) continue;
        seen.add(lower);
        out.push(clean);
    }
    return out;
}

function normalizeCloudCategories(rawList) {
    const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
    const incoming = Array.isArray(rawList) ? rawList : [];
    const byId = new Map();

    for (const def of DEFAULT_CLOUD_CATEGORIES) {
        byId.set(def.id, {
            ...def,
            keywords: [...def.keywords],
        });
    }

    for (const item of incoming) {
        if (!item || typeof item !== 'object') continue;
        const rawId = String(item.id || '').trim();
        const name = String(item.name || item.label || '').trim();
        if (!name || UNSAFE_KEYS.has(name) || UNSAFE_KEYS.has(rawId)) continue;
        const matchingDefault = DEFAULT_CLOUD_CATEGORIES.find(
            d => d.id === rawId || d.name === name
        );
        const id = matchingDefault
            ? matchingDefault.id
            : (rawId || ('cat_' + Buffer.from(name, 'utf8').toString('hex').slice(0, 12)));
        const icon = String(item.icon || matchingDefault?.icon || '🏷️').trim() || '🏷️';
        const kwSource = Array.isArray(item.keywords)
            ? item.keywords
            : (typeof item.keywords === 'string' ? item.keywords.split(/[,，;\r\n]+/) : []);
        const mergedKeywords = [];
        const seenKw = new Set();
        for (const kw of [name, ...(matchingDefault?.keywords || []), ...kwSource]) {
            const cleanKw = String(kw || '').trim();
            if (!cleanKw) continue;
            const lk = cleanKw.toLowerCase();
            if (seenKw.has(lk)) continue;
            seenKw.add(lk);
            mergedKeywords.push(cleanKw);
        }
        const driveUrl = String(item.drive_url || item.url || '').trim();
        byId.set(id, {
            id,
            name,
            icon,
            keywords: mergedKeywords,
            drive_url: driveUrl,
            builtin: Boolean(matchingDefault),
            order: Number.isFinite(Number(item.order)) ? Number(item.order) : (matchingDefault ? matchingDefault.order : byId.size),
        });
    }

    return [...byId.values()].sort((a, b) => (a.order || 0) - (b.order || 0));
}

function _isPureDateOrPackageFolderSegment(seg) {
    const clean = String(seg || '').trim();
    if (!clean) return true;
    if (/^20\d{2}(?:年)?$/i.test(clean)) return true;
    if (/^20\d{2}[-_.年](?:0?[1-9]|1[0-2])(?:月)?$/i.test(clean)) return true;
    if (/^(?:20\d{2}[-_.年]?)?(?:(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])|(?:0?[1-9]|1[0-2])[-_.月](?:0?[1-9]|[12]\d|3[01])日?)$/i.test(clean)) return true;
    if (/^(?:20\d{2}[-_.]?\d{1,2}[-_.]?\d{1,2}(?:[-_ ]\d{4})?[-_ ]*)?(?:工程包|成品工程|批量工程包|project)$/i.test(clean)) return true;
    return false;
}

function resolveCloudProjectCategory({
    folderLabel = '',
    materialFolderHint = '',
    title = '',
    categories = null,
    explicitCategory = null,
} = {}) {
    const normalizedCats = normalizeCloudCategories(categories);
    const defaultDaily = normalizedCats.find(c => c.id === 'daily_sticker') || DEFAULT_CLOUD_CATEGORIES[0];
    const longCopyCat = normalizedCats.find(c => c.id === 'long_copy') || DEFAULT_CLOUD_CATEGORIES[1];
    const customCats = normalizedCats.filter(c => c.id !== 'daily_sticker' && c.id !== 'long_copy');

    if (explicitCategory) {
        if (typeof explicitCategory === 'object') {
            const eid = String(explicitCategory.id || explicitCategory.category_id || '').trim();
            const ename = String(explicitCategory.name || explicitCategory.category || '').trim();
            const matched = normalizedCats.find(c => (eid && c.id === eid) || (ename && c.name === ename));
            if (matched) return { id: matched.id, name: matched.name, icon: matched.icon };
            if (ename) {
                return {
                    id: eid || ('cat_' + Buffer.from(ename, 'utf8').toString('hex').slice(0, 12)),
                    name: ename,
                    icon: String(explicitCategory.icon || explicitCategory.category_icon || '🏷️').trim() || '🏷️',
                };
            }
        } else if (typeof explicitCategory === 'string' && explicitCategory.trim()) {
            const ename = explicitCategory.trim();
            const matched = normalizedCats.find(c => c.id === ename || c.name === ename);
            if (matched) return { id: matched.id, name: matched.name, icon: matched.icon };
            return {
                id: 'cat_' + Buffer.from(ename, 'utf8').toString('hex').slice(0, 12),
                name: ename,
                icon: '🏷️',
            };
        }
    }

    const rawPath = String(folderLabel || materialFolderHint || '').trim();
    const segs = rawPath.split('/').map(s => s.trim()).filter(Boolean);
    const orderedCandidates = [...customCats, longCopyCat, defaultDaily];

    const matchCategoryInText = (text) => {
        const lower = String(text || '').trim().toLowerCase();
        if (!lower) return null;
        for (const cat of orderedCandidates) {
            for (const kw of (cat.keywords || [])) {
                const lkw = String(kw || '').trim().toLowerCase();
                if (lkw && lower === lkw) return { id: cat.id, name: cat.name, icon: cat.icon };
            }
        }
        for (const cat of orderedCandidates) {
            for (const kw of (cat.keywords || [])) {
                const lkw = String(kw || '').trim().toLowerCase();
                if (lkw && lower.includes(lkw)) return { id: cat.id, name: cat.name, icon: cat.icon };
            }
        }
        return null;
    };

    for (const seg of segs) {
        const m = matchCategoryInText(seg);
        if (m) return m;
    }

    // Auto-discover top-level topic/category folder in Google Drive (e.g. "祈祷卡片/1207/...")
    if (segs.length >= 2) {
        for (let i = 0; i < segs.length - 1; i++) {
            const seg = segs[i];
            if (_isPureDateOrPackageFolderSegment(seg)) continue;
            // Skip date-prefixed batch folders like "1204 圣诞文案-小美"
            if (/^\d{4}(?:[-_.]\d{1,2})?(?:[\s_-]|$)/.test(seg) || /^20\d{2}[-_.\d]*(?:[\s_-]|$)/.test(seg)) continue;
            if (seg === '云端工程') continue;
            return { id: `auto:${seg}`, name: seg, icon: '📁' };
        }
    }

    const titleMatch = matchCategoryInText(title);
    if (titleMatch) return titleMatch;

    return { id: defaultDaily.id, name: defaultDaily.name, icon: defaultDaily.icon };
}

function normalizeDailyProjects(rawProjects) {
    const out = [];
    if (Array.isArray(rawProjects)) {
        for (const item of rawProjects) {
            if (!item) continue;
            if (typeof item === 'string') {
                const url = item.trim();
                if (url) {
                    out.push({
                        id: 'dp_' + Buffer.from(url).toString('base64').slice(0, 10),
                        date: new Date().toISOString().slice(0, 10),
                        title: '云端工程',
                        url,
                        note: '',
                    });
                }
                continue;
            }
            if (typeof item === 'object') {
                const url = String(item.url || item.link || item.gdrive_url || item.drive_url || '').trim();
                if (!url) continue;
                const date = String(item.date || item.day || new Date().toISOString().slice(0, 10)).trim();
                const title = String(item.title || item.name || item.label || `${date} 云端工程`).trim();
                const note = String(item.note || item.desc || item.description || '').trim();
                const folderNote = String(item.folder_note || item.folderIntro || '').trim();
                const parentFolderUrl = String(item.parent_folder_url || '').trim();
                const remoteModified = String(item.remote_modified || '').trim();
                const materialFolderHint = String(item.material_folder_hint || '').trim();
                const batchTime = String(item.batch_time || extractBatchTimeFromText(`${materialFolderHint} ${title} ${remoteModified}`) || '').trim();
                const categoryId = String(item.category_id || '').trim();
                const category = String(item.category || '').trim();
                const categoryIcon = String(item.category_icon || '').trim();
                const folderPath = String(item.folder_path || '').trim();
                const discoveryRootId = String(item.discovery_root_id || '').trim();
                out.push({
                    id: String(item.id || ('dp_' + date.replace(/[^0-9]/g, '') + '_' + Buffer.from(url).toString('base64').slice(0, 8))),
                    date,
                    title,
                    url,
                    note,
                    ...(folderNote ? { folder_note: folderNote } : {}),
                    ...(categoryId ? { category_id: categoryId } : {}),
                    ...(category ? { category } : {}),
                    ...(categoryIcon ? { category_icon: categoryIcon } : {}),
                    ...(folderPath ? { folder_path: folderPath } : {}),
                    ...(discoveryRootId ? { discovery_root_id: discoveryRootId } : {}),
                    material_folder_hint: materialFolderHint,
                    ...(batchTime ? { batch_time: batchTime } : {}),
                    ...(parentFolderUrl ? { parent_folder_url: parentFolderUrl } : {}),
                    ...(remoteModified ? { remote_modified: remoteModified } : {}),
                    ...(item.content_hash ? { content_hash: String(item.content_hash).trim() } : {}),
                    updated_at: item.updated_at || null,
                });
            }
        }
    } else if (rawProjects && typeof rawProjects === 'object') {
        const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
        for (const [dateKey, val] of Object.entries(rawProjects)) {
            if (UNSAFE_KEYS.has(dateKey)) continue;
            if (typeof val === 'string' && val.trim()) {
                out.push({
                    id: 'dp_' + dateKey,
                    date: dateKey,
                    title: `${dateKey} 每日工程`,
                    url: val.trim(),
                    note: '',
                });
            } else if (val && typeof val === 'object' && (val.url || val.link)) {
                const folderNote = String(val.folder_note || val.folderIntro || '').trim();
                out.push({
                    id: String(val.id || ('dp_' + dateKey)),
                    date: String(val.date || dateKey),
                    title: String(val.title || val.name || `${dateKey} 每日工程`),
                    url: String(val.url || val.link).trim(),
                    note: String(val.note || ''),
                    ...(folderNote ? { folder_note: folderNote } : {}),
                });
            }
        }
    }
    return out.sort((a, b) => {
        const dc = String(b.date || '').localeCompare(String(a.date || ''));
        if (dc !== 0) return dc;
        if (a.batch_time && b.batch_time) {
            const tc = String(b.batch_time).localeCompare(String(a.batch_time));
            if (tc !== 0) return tc;
        }
        if (a.updated_at && b.updated_at) {
            return String(b.updated_at).localeCompare(String(a.updated_at));
        }
        return 0;
    });
}

function normalizePollIntervalSec(val, fallback = 120) {
    const num = Number(val);
    if (!Number.isFinite(num)) return fallback;
    if (num <= 0) return 0;
    return Math.max(30, Math.min(3600, Math.round(num)));
}

function loadCloudHubSettings() {
    const raw = settings.readJSON(getCloudHubSettingsPath()) || {};
    const accessToken = decryptSecret(raw);
    const rawCopyMode = String(raw.copy_to_folder_mode || 'none').trim();
    const copyToFolderMode = ['none', 'auto_new', 'specific'].includes(rawCopyMode) ? rawCopyMode : 'none';
    const rawWmPolicy = String(raw.cloud_watermark_policy || 'follow_cloud').trim();
    const cloudWatermarkPolicy = ['local_default', 'follow_cloud'].includes(rawWmPolicy) ? rawWmPolicy : 'follow_cloud';
    return {
        hub_url: String(raw.hub_url || '').trim(),
        access_token: accessToken,
        has_token: Boolean(accessToken),
        sync_mode: raw.sync_mode === 'overwrite' ? 'overwrite' : 'merge',
        auto_sync_on_startup: raw.auto_sync_on_startup !== false,
        auto_sync_projects_on_startup: raw.auto_sync_projects_on_startup === true,
        auto_prefetch_latest: raw.auto_prefetch_latest === true,
        auto_check_updates: raw.auto_check_updates !== false,
        poll_interval_sec: normalizePollIntervalSec(raw.poll_interval_sec, 120),
        copy_to_folder_mode: copyToFolderMode,
        cloud_watermark_policy: cloudWatermarkPolicy,
        copy_target_folder_id: String(raw.copy_target_folder_id || '').trim(),
        copy_custom_folder_name: String(raw.copy_custom_folder_name || '').trim(),
        local_material_root: String(raw.local_material_root || '').trim(),
        single_google_drive_url: String(raw.single_google_drive_url || '').trim(),
        cloud_preset_library_url: String(raw.cloud_preset_library_url || '').trim(),
        local_pinned_drive_url: String(raw.local_pinned_drive_url || '').trim(),
        last_remote_single_url: String(raw.last_remote_single_url || '').trim(),
        last_remote_urls: Array.isArray(raw.last_remote_urls)
            ? raw.last_remote_urls.map(u => String(u || '').trim()).filter(Boolean)
            : [],
        last_hub_fingerprint: String(raw.last_hub_fingerprint || '').trim(),
        last_sync_at: raw.last_sync_at || null,
        last_sync_summary: raw.last_sync_summary || null,
        last_preset_sync_at: raw.last_preset_sync_at || null,
        last_preset_sync_summary: raw.last_preset_sync_summary || null,
        cloud_categories: normalizeCloudCategories(raw.cloud_categories),
        ignore_folder_keywords: normalizeIgnoreFolderKeywords(raw.ignore_folder_keywords),
        cloud_hook_folders: Array.isArray(raw.cloud_hook_folders) ? raw.cloud_hook_folders.filter(h => h && h.url) : [],
        daily_projects: normalizeDailyProjects(raw.daily_projects || []),
    };
}

function saveCloudHubSettings(input = {}) {
    const current = loadCloudHubSettings();
    const hubUrl = input.hub_url !== undefined ? String(input.hub_url || '').trim() : current.hub_url;
    const accessToken = input.access_token !== undefined ? String(input.access_token || '').trim() : current.access_token;
    const syncMode = (input.sync_mode || current.sync_mode) === 'overwrite' ? 'overwrite' : 'merge';
    const autoSync = input.auto_sync_on_startup !== undefined ? Boolean(input.auto_sync_on_startup) : current.auto_sync_on_startup;
    const autoSyncProjects = input.auto_sync_projects_on_startup !== undefined
        ? Boolean(input.auto_sync_projects_on_startup)
        : Boolean(current.auto_sync_projects_on_startup);
    const autoPrefetchLatest = input.auto_prefetch_latest !== undefined
        ? Boolean(input.auto_prefetch_latest)
        : Boolean(current.auto_prefetch_latest);
    const autoCheckUpdates = input.auto_check_updates !== undefined
        ? Boolean(input.auto_check_updates)
        : Boolean(current.auto_check_updates !== false);
    const pollIntervalSec = input.poll_interval_sec !== undefined
        ? normalizePollIntervalSec(input.poll_interval_sec, current.poll_interval_sec)
        : current.poll_interval_sec;
    const copyToFolderMode = input.copy_to_folder_mode !== undefined
        ? (['none', 'auto_new', 'specific'].includes(String(input.copy_to_folder_mode).trim()) ? String(input.copy_to_folder_mode).trim() : 'none')
        : current.copy_to_folder_mode;
    const cloudWatermarkPolicy = input.cloud_watermark_policy !== undefined
        ? (['local_default', 'follow_cloud'].includes(String(input.cloud_watermark_policy).trim()) ? String(input.cloud_watermark_policy).trim() : 'follow_cloud')
        : (current.cloud_watermark_policy || 'follow_cloud');
    const copyTargetFolderId = input.copy_target_folder_id !== undefined
        ? String(input.copy_target_folder_id || '').trim()
        : current.copy_target_folder_id;
    const copyCustomFolderName = input.copy_custom_folder_name !== undefined
        ? String(input.copy_custom_folder_name || '').trim()
        : current.copy_custom_folder_name;
    const localMaterialRoot = input.local_material_root !== undefined
        ? String(input.local_material_root || '').trim()
        : current.local_material_root;
    const singleGoogleDriveUrl = input.single_google_drive_url !== undefined
        ? String(input.single_google_drive_url || '').trim()
        : current.single_google_drive_url;
    const cloudPresetLibraryUrl = input.cloud_preset_library_url !== undefined
        ? String(input.cloud_preset_library_url || '').trim()
        : current.cloud_preset_library_url;
    const localPinnedDriveUrl = input.local_pinned_drive_url !== undefined
        ? String(input.local_pinned_drive_url || '').trim()
        : current.local_pinned_drive_url;
    const lastRemoteSingleUrl = input.last_remote_single_url !== undefined
        ? String(input.last_remote_single_url || '').trim()
        : current.last_remote_single_url;
    const lastRemoteUrls = input.last_remote_urls !== undefined
        ? (Array.isArray(input.last_remote_urls) ? input.last_remote_urls.map(u => String(u || '').trim()).filter(Boolean) : [])
        : current.last_remote_urls;
    const lastHubFingerprint = input.last_hub_fingerprint !== undefined
        ? String(input.last_hub_fingerprint || '').trim()
        : current.last_hub_fingerprint;
    const cloudCategories = input.cloud_categories !== undefined
        ? normalizeCloudCategories(input.cloud_categories)
        : normalizeCloudCategories(current.cloud_categories);
    const ignoreFolderKeywords = input.ignore_folder_keywords !== undefined
        ? normalizeIgnoreFolderKeywords(input.ignore_folder_keywords)
        : normalizeIgnoreFolderKeywords(current.ignore_folder_keywords);
    const dailyProjects = input.daily_projects !== undefined
        ? normalizeDailyProjects(input.daily_projects)
        : current.daily_projects;
    const cloudHookFolders = input.cloud_hook_folders !== undefined
        ? (Array.isArray(input.cloud_hook_folders) ? input.cloud_hook_folders.filter(h => h && h.url) : [])
        : (Array.isArray(current.cloud_hook_folders) ? current.cloud_hook_folders : []);

    const secretObj = encryptSecret(accessToken);
    const toSave = {
        version: 1,
        hub_url: hubUrl,
        ...secretObj,
        sync_mode: syncMode,
        auto_sync_on_startup: autoSync,
        auto_sync_projects_on_startup: autoSyncProjects,
        auto_prefetch_latest: autoPrefetchLatest,
        auto_check_updates: autoCheckUpdates,
        poll_interval_sec: pollIntervalSec,
        copy_to_folder_mode: copyToFolderMode,
        cloud_watermark_policy: cloudWatermarkPolicy,
        copy_target_folder_id: copyTargetFolderId,
        copy_custom_folder_name: copyCustomFolderName,
        local_material_root: localMaterialRoot,
        single_google_drive_url: singleGoogleDriveUrl,
        cloud_preset_library_url: cloudPresetLibraryUrl,
        local_pinned_drive_url: localPinnedDriveUrl,
        last_remote_single_url: lastRemoteSingleUrl,
        last_remote_urls: lastRemoteUrls,
        last_hub_fingerprint: lastHubFingerprint,
        last_sync_at: input.last_sync_at !== undefined ? input.last_sync_at : current.last_sync_at,
        last_sync_summary: input.last_sync_summary !== undefined ? input.last_sync_summary : current.last_sync_summary,
        last_preset_sync_at: input.last_preset_sync_at !== undefined ? input.last_preset_sync_at : current.last_preset_sync_at,
        last_preset_sync_summary: input.last_preset_sync_summary !== undefined ? input.last_preset_sync_summary : current.last_preset_sync_summary,
        cloud_categories: cloudCategories,
        ignore_folder_keywords: ignoreFolderKeywords,
        cloud_hook_folders: cloudHookFolders,
        daily_projects: dailyProjects,
    };
    settings.writeJSON(getCloudHubSettingsPath(), toSave);
    return loadCloudHubSettings();
}

function decodeHtmlEntities(str) {
    return String(str || '')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&#x27;/gi, "'");
}

function extractBatchTimeFromText(text = '') {
    const src = String(text || '');
    if (!src) return '';
    let m = src.match(/(?:20\d{2}[-_.]?\d{1,2}[-_.]?\d{1,2})[-_ ]+([01]\d|2[0-3])([0-5]\d)(?:[^\d]|$)/);
    if (m) return `${m[1]}:${m[2]}`;
    m = src.match(/(?:^|[^\d])([01]\d|2[0-3]):([0-5]\d)(?:[^\d]|$)/);
    if (m) return `${m[1]}:${m[2]}`;
    return '';
}

function extractDateFromText(primaryText = '', fallbackDateText = '') {
    const src = String(primaryText || '');
    const fb = String(fallbackDateText || '');
    let m = src.match(/(?:^|[^\d])(20\d{2})[-_.年](\d{1,2})[-_.月](\d{1,2})日?(?:[^\d]|$)/);
    if (m) {
        const mon = parseInt(m[2], 10);
        const day = parseInt(m[3], 10);
        if (mon >= 1 && mon <= 12 && day >= 1 && day <= 31) {
            return `${m[1]}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        }
    }
    m = src.match(/(?:^|[^\d])(20\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?:[^\d]|$)/);
    if (m) {
        return `${m[1]}-${m[2]}-${m[3]}`;
    }
    const fbYearMatch = fb.match(/(?:^|[^\d])(20\d{2})(?:[^\d]|$)/);
    const curYear = fbYearMatch ? parseInt(fbYearMatch[1], 10) : new Date().getFullYear();
    m = src.match(/(?:^|[^\d])(\d{1,2})[-_.月](\d{1,2})日?(?:[^\d]|$)/);
    if (m) {
        const mon = parseInt(m[1], 10);
        const day = parseInt(m[2], 10);
        if (mon >= 1 && mon <= 12 && day >= 1 && day <= 31) {
            return `${curYear}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        }
    }
    m = src.match(/(?:^|[^\d])(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?:[^\d]|$)/);
    if (m) {
        return `${curYear}-${m[1]}-${m[2]}`;
    }
    if (fb) {
        const fbYmd = fb.match(/(?:^|[^\d])(20\d{2})[-_.年](\d{1,2})[-_.月](\d{1,2})日?(?:[^\d]|$)/);
        if (fbYmd) {
            return `${fbYmd[1]}-${fbYmd[2].padStart(2, '0')}-${fbYmd[3].padStart(2, '0')}`;
        }
        const fbMd = fb.match(/(?:^|[^\d])(\d{1,2})月(\d{1,2})日/);
        if (fbMd) {
            const mon = parseInt(fbMd[1], 10);
            const day = parseInt(fbMd[2], 10);
            if (mon >= 1 && mon <= 12 && day >= 1 && day <= 31) {
                return `${curYear}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
            }
        }
        const parsed = Date.parse(fb);
        if (Number.isFinite(parsed)) {
            return new Date(parsed).toISOString().slice(0, 10);
        }
    }
    return new Date().toISOString().slice(0, 10);
}

/**
 * Extracts Google Drive folder ID from folder share URLs:
 * - https://drive.google.com/drive/folders/FOLDER_ID?usp=sharing
 * - https://drive.google.com/drive/u/0/folders/FOLDER_ID
 * - https://drive.google.com/embeddedfolderview?id=FOLDER_ID#list
 */
function extractGoogleDriveFolderId(rawUrl) {
    const str = String(rawUrl || '').trim();
    if (!str) return null;
    const mFolder = str.match(/drive\.google\.com\/(?:drive\/(?:u\/\d+\/)?)?folders\/([a-zA-Z0-9_-]{10,})/i);
    if (mFolder) return mFolder[1];
    try {
        const u = new URL(str);
        if (/(^|\.)drive\.google\.com$/i.test(u.hostname) && /embeddedfolderview/i.test(u.pathname)) {
            const idParam = u.searchParams.get('id');
            if (idParam && /^[a-zA-Z0-9_-]{10,}$/.test(idParam)) return idParam;
        }
    } catch (_) {}
    return null;
}

/**
 * Extracts Google Docs ID from docs.google.com/document/d/DOC_ID/...
 */
function extractGoogleDocId(rawUrl) {
    const str = String(rawUrl || '').trim();
    if (!str) return null;
    const mDoc = str.match(/docs\.google\.com\/document\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]{10,})/i);
    return mDoc ? mDoc[1] : null;
}

/**
 * Extracts Google Drive file ID from common share URLs:
 * - https://drive.google.com/file/d/FILE_ID/view?usp=sharing
 * - https://drive.google.com/open?id=FILE_ID
 * - https://drive.google.com/uc?id=FILE_ID&export=download
 * - https://docs.google.com/document/d/FILE_ID/...
 */
function extractGoogleDriveFileId(rawUrl) {
    const str = String(rawUrl || '').trim();
    if (!str || extractGoogleDriveFolderId(str)) return null;
    const mFile = str.match(/\/(?:file|document|spreadsheets|presentation)\/d\/([a-zA-Z0-9_-]{10,})/i);
    if (mFile) return mFile[1];
    try {
        const u = new URL(str);
        if (/(^|\.)((drive|docs)\.google\.com|drive\.usercontent\.google\.com)$/i.test(u.hostname)) {
            const idParam = u.searchParams.get('id');
            if (idParam && /^[a-zA-Z0-9_-]{10,}$/.test(idParam)) return idParam;
        }
    } catch (_) {}
    return null;
}

/**
 * Resolves share links (Google Drive file, Google Doc txt export, Dropbox, GitHub blob) into direct download URLs.
 */
function resolveCloudDownloadUrl(rawUrl) {
    const clean = String(rawUrl || '').trim();
    if (!clean) return '';
    const docId = extractGoogleDocId(clean);
    if (docId) {
        return `https://docs.google.com/document/d/${encodeURIComponent(docId)}/export?format=txt`;
    }
    const gdriveId = extractGoogleDriveFileId(clean);
    if (gdriveId) {
        return `https://drive.google.com/uc?export=download&id=${encodeURIComponent(gdriveId)}&confirm=t`;
    }
    try {
        const u = new URL(clean);
        if (/(\.|^)dropbox\.com$/i.test(u.hostname)) {
            u.searchParams.set('dl', '1');
            return u.toString();
        }
        if (u.hostname === 'github.com' && u.pathname.includes('/blob/')) {
            u.hostname = 'raw.githubusercontent.com';
            u.pathname = u.pathname.replace('/blob/', '/');
            return u.toString();
        }
    } catch (_) {}
    return clean;
}

function isGoogleDriveAccessDeniedHtml(html) {
    const text = String(html || '');
    return /accounts\.google\.com\/ServiceLogin|accounts\.google\.com\/v3\/signin|<title>\s*Sign in\s*[-–|]?/i.test(text);
}

/**
 * Parses Google Drive embeddedfolderview HTML into files and subfolders without requiring OAuth/API keys.
 */
function parseGoogleDriveEmbeddedFolderHtml(html) {
    const src = String(html || '');
    if (isGoogleDriveAccessDeniedHtml(src)) {
        throw new Error('Google Drive 文件夹未公开访问权限，请在网盘将其共享设为「知道链接的任何人可查看」');
    }

    const files = [];
    const folders = [];
    const seenIds = new Set();

    const pushEntry = (hrefRaw, titleRaw, modifiedRaw = '', entryIdAttr = '') => {
        const href = decodeHtmlEntities(hrefRaw).trim();
        const title = decodeHtmlEntities(String(titleRaw || '').replace(/<[^>]+>/g, '')).trim();
        const lastModified = decodeHtmlEntities(String(modifiedRaw || '').replace(/<[^>]+>/g, '')).trim();
        if (!href && !entryIdAttr) return;

        const folderId = extractGoogleDriveFolderId(href);
        if (folderId) {
            if (seenIds.has('folder:' + folderId)) return;
            seenIds.add('folder:' + folderId);
            folders.push({
                id: folderId,
                name: title || folderId,
                url: `https://drive.google.com/drive/folders/${folderId}`,
                lastModified,
            });
            return;
        }

        const docId = extractGoogleDocId(href);
        const fileId = docId || extractGoogleDriveFileId(href) || (/^[a-zA-Z0-9_-]{10,}$/.test(entryIdAttr) ? entryIdAttr : '');
        if (!fileId) return;
        if (seenIds.has('file:' + fileId)) return;
        seenIds.add('file:' + fileId);

        const viewUrl = docId
            ? `https://docs.google.com/document/d/${docId}/edit`
            : `https://drive.google.com/file/d/${fileId}/view`;
        files.push({
            id: fileId,
            name: title || fileId,
            url: viewUrl,
            lastModified,
            isGoogleDoc: Boolean(docId),
        });
    };

    const chunks = src.split(/<div[^>]+class="(?:[^"]*\s)?flip-entry(?=[\s"])[^"]*"/i);
    for (let i = 1; i < chunks.length; i++) {
        const block = chunks[i];
        const idMatch = block.match(/^\s*[^>]*\bid="entry-([a-zA-Z0-9_-]{10,})"/i);
        const hrefMatch = block.match(/<a[^>]+href="([^"]+)"/i);
        const titleAttrMatch = block.match(/<a[^>]+(?:title|aria-label)="([^"]+)"/i) || block.match(/^\s*[^>]*\btitle="([^"]+)"/i);
        const titleMatch = block.match(/<div[^>]+class="[^"]*flip-entry-title[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
        const modMatch = block.match(/<div[^>]+class="[^"]*flip-entry-last-modified[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
        const rawTitleText = String(titleMatch ? titleMatch[1] : '').replace(/<[^>]+>/g, '').trim();
        const attrMatch2 = block.match(/<a[^>]+(?:title|aria-label|data-tooltip)="([^"]+)"/i) || block.match(/^\s*[^>]*\b(?:title|aria-label|data-tooltip)="([^"]+)"/i);
        const attrTitle = (attrMatch2 ? attrMatch2[1] : (titleAttrMatch ? titleAttrMatch[1] : '')).trim();
        const extPriorityRe = /\.(?:reels-project\.json|vktpl|json|ass|ssa|txt|md|markdown|docx|rtf)$/i;
        const chosenTitle = (!rawTitleText || (attrTitle && extPriorityRe.test(attrTitle) && !extPriorityRe.test(rawTitleText)))
            ? (attrTitle || rawTitleText)
            : rawTitleText;
        pushEntry(hrefMatch ? hrefMatch[1] : '', chosenTitle, modMatch ? modMatch[1] : '', idMatch ? idMatch[1] : '');
    }

    if (files.length === 0 && folders.length === 0) {
        const anchorRe = /<a[^>]+href="(https?:\/\/(?:drive|docs)\.google\.com\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
        let match;
        while ((match = anchorRe.exec(src)) !== null) {
            pushEntry(match[1], match[2], '', '');
        }
    }

    if (files.length === 0 && folders.length === 0) {
        // Fallback for modern Drive folder markup with data-id attributes and project/intro filenames nearby
        const dataIdRe = /data-id="([a-zA-Z0-9_-]{15,})"[\s\S]{0,400}?(?:aria-label|title|data-tooltip)="([^"]+\.(?:reels-project\.json|json|vktpl|ass|ssa|txt|md|markdown|docx))"/gi;
        let dm;
        while ((dm = dataIdRe.exec(src)) !== null) {
            pushEntry(`https://drive.google.com/file/d/${dm[1]}/view`, dm[2], '', dm[1]);
        }
    }

    return { files, folders };
}

const IGNORED_CLOUD_JSON_FILES = new Set([
    '工程清单.json',
    'manifest.json',
    'package.json',
    'package-lock.json',
    'cloud_hub_settings.json',
    'tsconfig.json',
]);

function isEditableProjectFilename(name) {
    const trimmed = String(name || '').trim();
    if (!trimmed) return false;
    if (IGNORED_CLOUD_JSON_FILES.has(trimmed.toLowerCase())) return false;
    return /\.(?:(?:reels-project\.)?json|vktpl)$/i.test(trimmed);
}

function cleanProjectTitleFromFilename(name) {
    let base = String(name || '').trim()
        .replace(/\.reels-project\.json$/i, '')
        .replace(/\.(?:json|vktpl)$/i, '')
        .trim();
    const batchMatch = base.match(/^(?:batch_project|reels_project)_(.+?)(?:_\d{4}-\d{2}-\d{2})?$/i);
    if (batchMatch && batchMatch[1] && !/^\d{4}-\d{2}-\d{2}$/.test(batchMatch[1])) {
        base = batchMatch[1].trim();
    } else if (/^reels_project_\d{4}-\d{2}-\d{2}$/i.test(base)) {
        base = '';
    }
    return base || '云端工程';
}

function parseFilenameFromContentDisposition(headerVal) {
    const raw = String(headerVal || '').trim();
    if (!raw) return '';
    const utf8Match = raw.match(/filename\*\s*=\s*(?:UTF-8|utf-8)''([^;\r\n]+)/);
    if (utf8Match && utf8Match[1]) {
        try {
            const decoded = decodeURIComponent(utf8Match[1].trim().replace(/^["']|["']$/g, ''));
            if (decoded) return path.basename(decoded);
        } catch (_) {}
    }
    const quotedMatch = raw.match(/filename\s*=\s*"([^"]+)"/i) || raw.match(/filename\s*=\s*([^;\r\n]+)/i);
    if (quotedMatch && quotedMatch[1]) {
        const candidate = quotedMatch[1].trim().replace(/^["']|["']$/g, '');
        if (candidate) {
            try { return path.basename(decodeURIComponent(candidate)); } catch (_) { return path.basename(candidate); }
        }
    }
    return '';
}

function extractMeaningfulTitleFromProjectJson(parsedRaw) {
    if (!parsedRaw || typeof parsedRaw !== 'object') return '';
    const source = (!Array.isArray(parsedRaw.tabs) && !Array.isArray(parsedRaw.tasks) && parsedRaw.projectData && typeof parsedRaw.projectData === 'object')
        ? { ...parsedRaw.projectData, name: parsedRaw.name || parsedRaw.projectData.name }
        : parsedRaw;
    if (Array.isArray(source.tabs) && source.tabs.length > 0) {
        const realTabNames = source.tabs
            .map(t => String(t?.name || '').trim())
            .filter(n => n && !isGenericCloudProjectTitle(n));
        if (realTabNames.length === 1) return realTabNames[0];
        if (realTabNames.length > 1) {
            return realTabNames.slice(0, 3).join(' · ') + (realTabNames.length > 3 ? ` 等${realTabNames.length}组` : '');
        }
    }
    if (Array.isArray(source.templates) && source.templates.length > 0) {
        const tplNames = source.templates
            .map(t => String(t?.name || '').trim())
            .filter(n => n && !isGenericCloudProjectTitle(n));
        if (tplNames.length > 0) return tplNames.slice(0, 3).join(' · ');
    }
    const topName = String(source.name || '').trim();
    if (topName && !isGenericCloudProjectTitle(topName)) return topName;
    if (Array.isArray(source.tasks)) {
        const taskTabNames = [...new Set(
            source.tasks
                .map(t => String(t?._batchTabName || t?._folderQueueName || '').trim())
                .filter(n => n && !isGenericCloudProjectTitle(n))
        )];
        if (taskTabNames.length === 1) return taskTabNames[0];
        if (taskTabNames.length > 1) return taskTabNames.slice(0, 3).join(' · ');
    }
    return '';
}

function computeCloudHubFingerprint(payload, singleGoogleUrl, projects) {
    const basis = {
        single: String(singleGoogleUrl || '').trim(),
        updated_at: String(payload?.updated_at || '').trim(),
        projects: (Array.isArray(projects) ? projects : []).map(p => ({
            url: String(p?.url || p?.drive_url || '').trim(),
            date: String(p?.date || '').trim(),
            title: String(p?.title || '').trim(),
            category: String(p?.category || '').trim(),
            category_id: String(p?.category_id || '').trim(),
            folder_note: String(p?.folder_note || '').trim(),
            remote_modified: String(p?.remote_modified || '').trim(),
            content_hash: String(p?.content_hash || '').trim(),
        })),
    };
    return crypto.createHash('sha1').update(JSON.stringify(basis)).digest('hex').slice(0, 16);
}

const DISCOVERY_SKIP_ASSET_DIRS = new Set([
    '人声音频', '背景素材', '背景视频', '辅助素材', '覆层素材', '字幕', '音频', '视频', '配音', '旁白', '声音',
    '导出成品', '成品视频', 'reels工程', 'srt', 'audio', 'video', 'media', 'voice', 'voices', 'tts', 'dub', 'bgm',
]);

function shouldSkipDiscoverySubfolder(folderName, extraIgnoreKeywords = []) {
    const clean = String(folderName || '').trim();
    if (!clean) return true;
    const lower = clean.toLowerCase();
    if (DISCOVERY_SKIP_ASSET_DIRS.has(lower)) return true;
    if (/^\d{8}-.+-工程$/i.test(clean)) return true;
    if (/^(?:📦\s*|🗄️?\s*|📁\s*|🗂️?\s*|📜\s*)?(?:历史记录(?:文件夹|目录|区|库)?|历史工程|历史档案|历史留存|历史归档|历史备份|历史日期贴|历史文案|历史长文案|旧归档|旧工程归档|旧工程|旧备份|已归档|归档|archived?|history|historical|_archive|_old|_backup|_history)(?:$|[\s_-].*|[（(].*[)）])/i.test(clean)) {
        return true;
    }
    if (/(?:^|[\s_-])(?:历史记录|历史归档|旧归档|历史备份|archive|archived|history)(?:$|[\s_-]|文件夹|目录)/i.test(clean)) {
        return true;
    }
    const extraList = normalizeIgnoreFolderKeywords(extraIgnoreKeywords);
    for (const kw of extraList) {
        const lkw = kw.toLowerCase();
        if (lower === lkw || (lkw.length >= 2 && lower.includes(lkw))) {
            return true;
        }
    }
    return false;
}

function _entryMatchesIgnoredFolder(entry, extraIgnoreKeywords = []) {
    if (!entry || typeof entry !== 'object') return false;
    const pathCandidates = [
        String(entry.folder_path || '').trim(),
        String(entry.material_folder_hint || '').trim(),
    ].filter(Boolean);
    for (const rawPath of pathCandidates) {
        const segs = rawPath.split('/').map(s => s.trim()).filter(Boolean);
        for (const seg of segs) {
            if (shouldSkipDiscoverySubfolder(seg, extraIgnoreKeywords)) return true;
        }
    }
    return false;
}

function formatSmartFolderProjectTitle(fileName, folderLabel = '', resolvedDate = '') {
    const cleanTitle = cleanProjectTitleFromFilename(fileName);
    const label = String(folderLabel || '').trim();
    if (!label) return cleanTitle;

    const batchTaskMatch = cleanTitle.match(/^批量工程[_-]?(\d+个任务)$/i);
    if (batchTaskMatch) {
        const taskCountText = batchTaskMatch[1];
        const batchTime = extractBatchTimeFromText(label);
        const segs = label.split('/').map(s => s.trim()).filter(Boolean);
        const isAutoPkgSeg = (s) => /^(?:20\d{2}[-_.]?\d{1,2}[-_.]?\d{1,2}(?:[-_ ]\d{4})?[-_ ]*)?(?:工程包|成品工程|批量工程包)$/i.test(s);
        const meaningfulSegs = segs.filter(s => !isAutoPkgSeg(s));
        const chosenSeg = meaningfulSegs.length > 0 ? meaningfulSegs[meaningfulSegs.length - 1] : '';
        const stripLeadingDate = (txt) => String(txt || '')
            .replace(/^(?:20\d{2}[-_.年]?)?(?:(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])|(?:0?[1-9]|1[0-2])[-_.月](?:0?[1-9]|[12]\d|3[01])日?)(?:$|[\s·_-]+|(?=[^\d]))/, '')
            .trim();
        const strippedTheme = stripLeadingDate(chosenSeg);
        let parentCategoryTheme = '';
        if (!strippedTheme && meaningfulSegs.length >= 2) {
            for (let i = meaningfulSegs.length - 2; i >= 0; i--) {
                const cand = meaningfulSegs[i];
                if (_isPureDateOrPackageFolderSegment(cand)) continue;
                const candClean = stripLeadingDate(cand) || cand;
                if (candClean) {
                    parentCategoryTheme = candClean;
                    break;
                }
            }
        }
        const fallbackDateTag = chosenSeg || (resolvedDate && /^\d{4}-\d{2}-\d{2}$/.test(resolvedDate) ? resolvedDate.slice(5).replace('-', '') : '');
        const prefix = strippedTheme
            || (parentCategoryTheme ? [parentCategoryTheme, chosenSeg].filter(Boolean).join(' · ') : '')
            || fallbackDateTag
            || '云端工程';
        return batchTime
            ? `${prefix} · ${taskCountText} (${batchTime})`
            : `${prefix} · ${taskCountText}`;
    }

    return `${cleanTitle} (${label})`;
}

function _normalizeIntroCandidateFilename(rawName = '') {
    let clean = path.basename(String(rawName || '').normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '').trim()).toLowerCase();
    clean = clean.replace(/\s*\.\s*txt(?:\.txt)+$/i, '.txt').replace(/\s+/g, ' ');
    return clean;
}

function _getCloudFolderIntroPriority(name, isGoogleDoc = false) {
    const clean = _normalizeIntroCandidateFilename(name);
    if (!clean) return 999;
    const isTextLike = /\.(?:txt|md|markdown|rtf|log|docx)$/i.test(clean);
    const stem = clean
        .replace(/\.(?:txt|md|markdown|rtf|log|docx)$/i, '')
        .replace(/\s*\(\d+\)$/, '')
        .trim();
    if (/(?:历史|旧归档|旧工程|旧备份|archive|backup)/i.test(stem)) return 999;
    if (clean === '说明.txt' || (isTextLike && stem === '说明')) return 0;
    if (isTextLike && ['介绍', '工程说明', '任务说明', '更新说明', '本期说明', '本期介绍', '每日说明'].includes(stem)) return 1;
    if (isTextLike && ['备注', '通知', '公告', '说明文档', '注意事项'].includes(stem)) return 2;
    if (isTextLike && ['readme', 'note', 'notes', 'info', 'intro'].includes(stem)) return 3;
    if (isTextLike && /(?:说明|介绍|备注|公告|通知|注意事项|readme|intro)/i.test(stem)) return 4;
    if (/^(?:说明|介绍|备注|工程说明|任务说明|更新说明|本期说明|本期介绍|每日说明|说明文档|注意事项|readme|note|notes|intro)(?:[\s_-]*\d+)?$/i.test(stem)
        && (!isTextLike || clean === stem)) {
        return isGoogleDoc ? 5 : 6;
    }
    if (isGoogleDoc && /(?:说明|介绍|备注|公告|通知|注意事项|readme|intro)/i.test(stem)) return 7;
    return 999;
}

function _pickCloudFolderIntroFile(files = []) {
    let best = null;
    let bestPriority = 999;
    for (const file of (Array.isArray(files) ? files : [])) {
        if (!file || !file.url) continue;
        const pri = _getCloudFolderIntroPriority(file.name, Boolean(file.isGoogleDoc));
        if (pri < bestPriority) {
            bestPriority = pri;
            best = file;
        }
    }
    return best;
}

function _extractDocxPlainText(buf) {
    if (!buf || !Buffer.isBuffer(buf) || buf.length < 30) return '';
    if (buf[0] !== 0x50 || buf[1] !== 0x4b) return '';
    try {
        const minEocd = Math.max(0, buf.length - 65557);
        let eocdPos = -1;
        for (let pos = buf.length - 22; pos >= minEocd; pos--) {
            if (buf.readUInt32LE(pos) === 0x06054b50) {
                eocdPos = pos;
                break;
            }
        }
        if (eocdPos < 0) return '';
        const cdSize = buf.readUInt32LE(eocdPos + 12);
        const cdOffset = buf.readUInt32LE(eocdPos + 16);
        const cdEnd = Math.min(buf.length, cdOffset + cdSize);
        let cursor = cdOffset;
        while (cursor + 46 <= cdEnd) {
            if (buf.readUInt32LE(cursor) !== 0x02014b50) break;
            const method = buf.readUInt16LE(cursor + 10);
            const compSize = buf.readUInt32LE(cursor + 20);
            const nameLen = buf.readUInt16LE(cursor + 28);
            const extraLen = buf.readUInt16LE(cursor + 30);
            const commentLen = buf.readUInt16LE(cursor + 32);
            const locOffset = buf.readUInt32LE(cursor + 42);
            const entryName = buf.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
            cursor += 46 + nameLen + extraLen + commentLen;
            if (entryName.toLowerCase() === 'word/document.xml') {
                if (locOffset + 30 > buf.length || buf.readUInt32LE(locOffset) !== 0x04034b50) return '';
                const lNameLen = buf.readUInt16LE(locOffset + 26);
                const lExtraLen = buf.readUInt16LE(locOffset + 28);
                const dataStart = locOffset + 30 + lNameLen + lExtraLen;
                if (dataStart + compSize > buf.length) return '';
                const rawSlice = buf.subarray(dataStart, dataStart + compSize);
                const xmlBuf = method === 0 ? rawSlice : (method === 8 ? zlib.inflateRawSync(rawSlice) : null);
                if (!xmlBuf) return '';
                const xml = xmlBuf.toString('utf8');
                return decodeHtmlEntities(
                    xml
                        .replace(/<w:br\b[^>]*\/?>/gi, '\n')
                        .replace(/<\/w:p>/gi, '\n')
                        .replace(/<w:tab\b[^>]*\/?>/gi, '\t')
                        .replace(/<[^>]+>/g, '')
                ).trim();
            }
        }
    } catch (_) {}
    return '';
}

function _decodeCloudTextBuffer(buf) {
    if (!buf || !Buffer.isBuffer(buf) || buf.length === 0) return '';
    if (buf.length > 512 * 1024) return '';
    if (buf[0] === 0x50 && buf[1] === 0x4b) {
        const docxText = _extractDocxPlainText(buf);
        if (!docxText) return '';
        const cleanedDocx = docxText.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
        return cleanedDocx.length > 2400 ? `${cleanedDocx.slice(0, 2397).trimEnd()}...` : cleanedDocx;
    }
    let text = '';
    if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
        text = buf.slice(2).toString('utf16le');
    } else if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
        const swapped = Buffer.from(buf.slice(2));
        if (swapped.length % 2 === 1) swapped[swapped.length - 1] = 0;
        swapped.swap16();
        text = swapped.toString('utf16le');
    } else if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
        text = buf.slice(3).toString('utf8');
    } else {
        try {
            text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
        } catch (_) {
            try {
                text = new TextDecoder('gb18030').decode(buf);
            } catch (__) {
                text = buf.toString('utf8');
            }
        }
    }
    const cleaned = String(text || '')
        .replace(/^\uFEFF/, '')
        .replace(/\r\n?/g, '\n')
        .replace(/\u0000/g, '')
        .trim();
    if (!cleaned || /^\s*(<!DOCTYPE\s+html|<html)\b/i.test(cleaned)) return '';
    if (cleaned.length > 2400) return `${cleaned.slice(0, 2397).trimEnd()}...`;
    return cleaned;
}

async function _readCloudFolderIntroFile(introFile, cache = null) {
    if (!introFile || !introFile.url) return { text: '', failed: false };
    const cacheKey = `${introFile.id || introFile.url}|${introFile.lastModified || ''}`;
    if (cache && cache.has(cacheKey)) {
        return { text: cache.get(cacheKey) || '', failed: false };
    }
    let lastFailed = false;
    for (let attempt = 0; attempt < 2; attempt++) {
        let timer = null;
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        try {
            const buf = await Promise.race([
                fetchBufferWithDriveBypass(introFile.url, {}, ctrl ? { signal: ctrl.signal } : {}),
                new Promise((_, reject) => {
                    timer = setTimeout(() => {
                        try { ctrl?.abort?.(); } catch (_) {}
                        reject(new Error('intro fetch timeout'));
                    }, 12000);
                    if (typeof timer.unref === 'function') timer.unref();
                }),
            ]);
            const decoded = _decodeCloudTextBuffer(buf);
            if (decoded && cache) cache.set(cacheKey, decoded);
            return { text: decoded, failed: false };
        } catch (_) {
            lastFailed = true;
        } finally {
            if (timer) clearTimeout(timer);
        }
    }
    return { text: '', failed: lastFailed };
}

async function fetchGoogleDriveFolderProjects(folderUrl, options = {}) {
    const rootFolderId = extractGoogleDriveFolderId(folderUrl);
    if (!rootFolderId) return [];

    let cfgSnapshot = null;
    if (!options.categories || !options.ignoreKeywords) {
        try { cfgSnapshot = loadCloudHubSettings(); } catch (_) {}
    }
    const categories = normalizeCloudCategories(options.categories || cfgSnapshot?.cloud_categories);
    const ignoreKeywords = normalizeIgnoreFolderKeywords(options.ignoreKeywords || options.ignore_folder_keywords || cfgSnapshot?.ignore_folder_keywords);
    const explicitCategory = options.explicitCategory || null;

    const maxDepth = Number.isFinite(options.maxDepth) ? options.maxDepth : 5;
    const maxSubfolders = Number.isFinite(options.maxSubfolders) ? options.maxSubfolders : 80;
    const visited = new Set();
    const collected = [];
    const introCache = new Map();

    const walkFolder = async (folderId, folderLabel, depth, inheritedIntro = '', inheritedFailed = false) => {
        if (!folderId || visited.has(folderId)) return;
        visited.add(folderId);

        const embedUrl = `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}#list`;
        const res = await fetch(embedUrl, {
            method: 'GET',
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) VideoKit/4.7.11',
                'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
            },
            redirect: 'follow',
        });
        if (!res.ok) {
            throw new Error(`读取 Google Drive 文件夹失败 (HTTP ${res.status})`);
        }
        const html = await res.text();
        const { files, folders } = parseGoogleDriveEmbeddedFolderHtml(html);

        const introFile = _pickCloudFolderIntroFile(files);
        let introRes = introFile ? await _readCloudFolderIntroFile(introFile, introCache) : { text: '', failed: false };
        if (!introRes.text && folders.length > 0) {
            const introSub = folders.find(sf => sf && sf.id && /^(?:说明|介绍|备注|本期说明|更新说明|说明文档|intro|readme)$/i.test(String(sf.name || '').trim()));
            if (introSub) {
                introRes = await _readDirectDriveFolderIntro(introSub.id, introCache, false);
            }
        }
        const ownIntro = introRes.text || '';
        const introFailedHere = Boolean(introRes.failed || inheritedFailed);
        const cleanParentIntro = String(inheritedIntro || '').trim();
        const effectiveIntro = (ownIntro && cleanParentIntro && !ownIntro.includes(cleanParentIntro) && !cleanParentIntro.includes(ownIntro))
            ? `${ownIntro}\n${cleanParentIntro}`.slice(0, 2400)
            : (ownIntro || cleanParentIntro || '');

        let foundProjectInFolder = false;
        const segments = String(folderLabel || '').split('/').map(s => s.trim()).filter(Boolean);
        const innermostFolder = segments.length > 0 ? segments[segments.length - 1] : '';
        for (const file of files) {
            if (!isEditableProjectFilename(file.name)) continue;
            foundProjectInFolder = true;
            // Prioritize innermost package folder name (e.g. 2026-12-03_0509_工程包) before outer folder names
            const date = extractDateFromText(`${innermostFolder} ${file.name} ${folderLabel}`, file.lastModified);
            const batchTime = extractBatchTimeFromText(`${innermostFolder} ${folderLabel} ${file.lastModified || ''}`);
            const smartTitle = formatSmartFolderProjectTitle(file.name, folderLabel, date);
            const fallbackNote = folderLabel ? `来自谷歌文件夹「${folderLabel}」` : '来自谷歌共享文件夹（可直接下载编辑）';
            const catMeta = resolveCloudProjectCategory({
                folderLabel,
                materialFolderHint: folderLabel || cleanProjectTitleFromFilename(file.name),
                title: smartTitle,
                categories,
                explicitCategory,
            });
            collected.push({
                id: 'dp_gd_' + file.id.slice(0, 12),
                date,
                title: smartTitle,
                url: file.url,
                drive_url: file.url,
                parent_folder_url: `https://drive.google.com/drive/folders/${folderId}`,
                discovery_root_id: rootFolderId,
                ...(folderLabel ? { folder_path: folderLabel } : {}),
                category_id: catMeta.id,
                category: catMeta.name,
                category_icon: catMeta.icon,
                note: effectiveIntro || fallbackNote,
                ...(effectiveIntro ? { folder_note: effectiveIntro } : {}),
                ...(introFailedHere && !effectiveIntro ? { _introFetchFailed: true } : {}),
                material_folder_hint: folderLabel || cleanProjectTitleFromFilename(file.name),
                ...(batchTime ? { batch_time: batchTime } : {}),
                ...(file.lastModified ? { remote_modified: file.lastModified } : {}),
            });
        }

        if (depth < maxDepth && folders.length > 0) {
            const isPackageContainer = /(?:工程包|成品工程|批量工程包)$/i.test(innermostFolder);
            const candidateFolders = folders.filter((sub) => {
                if (!sub || !sub.id || shouldSkipDiscoverySubfolder(sub.name, ignoreKeywords)) return false;
                // Once an 工程包 folder already has its .json manifest, skip crawling its 8+ role/voice asset folders
                if (foundProjectInFolder && isPackageContainer && !/(?:工程包|成品工程|project)/i.test(String(sub.name || ''))) {
                    return false;
                }
                return true;
            });
            if (candidateFolders.length > 0) {
                const sortedFolders = [...candidateFolders].sort((a, b) => {
                    const da = extractDateFromText(a.name || '', a.lastModified || '');
                    const db = extractDateFromText(b.name || '', b.lastModified || '');
                    const cmp = String(db).localeCompare(String(da));
                    if (cmp !== 0) return cmp;
                    return String(b.name || '').localeCompare(String(a.name || ''));
                });
                await _runConcurrentQueue(sortedFolders.slice(0, maxSubfolders), 4, async (sub) => {
                    try {
                        const nextLabel = folderLabel ? `${folderLabel}/${sub.name || ''}` : (sub.name || '');
                        await walkFolder(sub.id, nextLabel, depth + 1, effectiveIntro, introFailedHere);
                    } catch (_) {
                        // 子文件夹读取失败时不中断其他工程收集
                    }
                });
            }
        }
    };

    await walkFolder(rootFolderId, '', 0, '', false);
    const normalized = normalizeDailyProjects(collected);
    const failedUrls = new Set(collected.filter(c => c._introFetchFailed).map(c => c.url));
    if (failedUrls.size > 0) {
        for (const n of normalized) {
            if (failedUrls.has(n.url)) {
                try { Object.defineProperty(n, '_introFetchFailed', { value: true, enumerable: false, configurable: true }); } catch (_) {}
            }
        }
    }
    return normalized;
}

async function fetchGoogleDocProjects(docUrl) {
    const rawText = await fetchTextWithDriveBypass(docUrl);
    const trimmed = String(rawText || '').replace(/^\uFEFF/, '').trim();
    if (!trimmed) return [];

    if (trimmed.startsWith('{')) {
        try {
            const parsed = JSON.parse(trimmed);
            if (Array.isArray(parsed.tabs) || Array.isArray(parsed.tasks)) {
                return [{
                    id: 'dp_gdoc_' + (extractGoogleDocId(docUrl) || 'doc').slice(0, 10),
                    date: new Date().toISOString().slice(0, 10),
                    title: parsed.name || 'Google 文档可编辑工程',
                    url: docUrl,
                    note: '直接来自 Google 文档中的工程 JSON',
                }];
            }
        } catch (_) {}
    }

    const lines = trimmed.split(/\r?\n/);
    const entries = [];
    for (const line of lines) {
        const urlMatch = line.match(/https?:\/\/[^\s"'<>]+/i);
        if (!urlMatch) continue;
        const foundUrl = urlMatch[0].replace(/[),.;]+$/, '');
        let parsedFoundUrl;
        try {
            parsedFoundUrl = _assertSafeHttpUrl(foundUrl, { allowPrivateHttp: false, label: 'Google 文档清单链接' });
        } catch (_) {
            continue;
        }
        const host = String(parsedFoundUrl.hostname || '').toLowerCase();
        const isGoogleHost = /(^|\.)(drive|docs)\.google\.com$/.test(host);
        const isJsonPath = /\.json$/i.test(String(parsedFoundUrl.pathname || ''));
        if (!isGoogleHost && !isJsonPath) continue;
        const prefixText = line.slice(0, urlMatch.index).replace(/[:：\-—|]+$/, '').trim();
        const date = extractDateFromText(prefixText || foundUrl);
        if (extractGoogleDriveFolderId(foundUrl)) {
            const folderEntries = await fetchGoogleDriveFolderProjects(foundUrl);
            entries.push(...folderEntries);
        } else {
            entries.push({
                id: 'dp_doclink_' + Buffer.from(foundUrl).toString('base64').replace(/[^a-zA-Z0-9]/g, '').slice(0, 10),
                date,
                title: prefixText || `${date} 云端工程`,
                url: foundUrl,
                note: '来自 Google 文档链接清单',
            });
        }
    }
    return normalizeDailyProjects(entries);
}

async function peekGoogleDriveFileTitle(rawUrl) {
    const fileId = extractGoogleDriveFileId(rawUrl);
    if (!fileId) return '';
    const viewUrl = `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view`;
    try {
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 2500) : null;
        try {
            const res = await fetch(viewUrl, {
                method: 'GET',
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) VideoKit/4.7.10',
                    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
                },
                redirect: 'follow',
                ...(ctrl ? { signal: ctrl.signal } : {}),
            });
            if (!res?.ok) return '';
            const html = String(await res.text() || '').slice(0, 32768);
            if (!html || isGoogleDriveAccessDeniedHtml(html)) return '';
            const ogMatch = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)
                || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i);
            if (ogMatch && ogMatch[1]) {
                const cleaned = cleanProjectTitleFromFilename(decodeHtmlEntities(ogMatch[1].trim()));
                if (cleaned && !isGenericCloudProjectTitle(cleaned)) return cleaned;
            }
            const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
            if (titleMatch && titleMatch[1]) {
                const rawTitle = decodeHtmlEntities(titleMatch[1].replace(/\s*[-–|]\s*Google\s*(?:Drive|云端硬盘).*$/i, '').trim());
                const cleaned = cleanProjectTitleFromFilename(rawTitle);
                if (cleaned && !isGenericCloudProjectTitle(cleaned)) return cleaned;
            }
        } finally {
            if (timer) clearTimeout(timer);
        }
    } catch (_) {}
    return '';
}

async function resolveProjectsFromGoogleUrl(rawUrl, fallbackTitle = '云端可编辑工程', options = {}) {
    const clean = String(rawUrl || '').trim();
    if (!clean) return [];
    if (extractGoogleDriveFolderId(clean)) {
        return await fetchGoogleDriveFolderProjects(clean, options);
    }
    if (extractGoogleDocId(clean)) {
        return await fetchGoogleDocProjects(clean);
    }
    let effectiveTitle = String(fallbackTitle || '').trim();
    if (isGenericCloudProjectTitle(effectiveTitle)) {
        const peeked = await peekGoogleDriveFileTitle(clean);
        if (peeked) effectiveTitle = peeked;
        else {
            try {
                const u = new URL(clean);
                const base = path.basename(decodeURIComponent(u.pathname || ''));
                if (/\.(?:json|vktpl)$/i.test(base)) {
                    const fromPath = cleanProjectTitleFromFilename(base);
                    if (fromPath && !isGenericCloudProjectTitle(fromPath)) effectiveTitle = fromPath;
                }
            } catch (_) {}
        }
    }
    if (!effectiveTitle) effectiveTitle = '云端可编辑工程';
    const catMeta = resolveCloudProjectCategory({
        title: effectiveTitle,
        categories: options.categories,
        explicitCategory: options.explicitCategory,
    });
    return normalizeDailyProjects([{
        id: 'dp_single_' + Buffer.from(clean).toString('base64').replace(/[^a-zA-Z0-9]/g, '').slice(0, 10),
        date: extractDateFromText(`${effectiveTitle} ${clean}`),
        title: effectiveTitle,
        url: clean,
        category_id: catMeta.id,
        category: catMeta.name,
        category_icon: catMeta.icon,
        note: '来自 Cloudflare 单链可编辑工程',
    }]);
}

function _assertSafeHttpUrl(rawUrl, { allowPrivateHttp = false, requireHttpsGoogle = false, label = '远程链接' } = {}) {
    const clean = String(rawUrl || '').trim();
    if (!clean) throw new Error(`${label}为空`);
    let u;
    try {
        u = new URL(clean);
    } catch (_) {
        throw new Error(`${label}格式无效`);
    }
    const proto = String(u.protocol || '').toLowerCase();
    if (u.username || u.password) {
        throw new Error(`${label}不允许包含认证凭据`);
    }
    const hostBare = String(u.hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
    if (hostBare === '169.254.169.254' || hostBare === 'metadata.google.internal' || hostBare === 'metadata.goog' || hostBare === 'fd00:ec2::254') {
        throw new Error(`${label}不允许指向云平台元数据地址`);
    }
    if (requireHttpsGoogle) {
        const host = String(u.hostname || '').toLowerCase();
        if (proto !== 'https:' || !/(^|\.)((drive|docs|usercontent)\.google\.com|googleusercontent\.com)$/.test(host)) {
            throw new Error(`${label}必须是受信任的 Google HTTPS 域名`);
        }
        return u;
    }
    if (proto !== 'https:' && proto !== 'http:') {
        throw new Error(`${label}仅支持 http/https 协议`);
    }
    if (!allowPrivateHttp) {
        const host = String(u.hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
        if (!host || host === 'localhost' || host.endsWith('.local') || host === '::1' || /^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) || /^(fc|fd|fe80:)/i.test(host)) {
            throw new Error(`${label}不允许指向内网或本机地址`);
        }
    }
    return u;
}

function buildHubRequestUrl(hubUrl, token = '') {
    const u = _assertSafeHttpUrl(hubUrl, { allowPrivateHttp: true, label: 'Cloudflare 总链接 URL' });
    if (!u.searchParams.has('format')) {
        u.searchParams.set('format', 'json');
    }
    if (token && !u.searchParams.has('token')) {
        u.searchParams.set('token', token);
    }
    return u.toString();
}

function buildHubHeaders(token = '') {
    const headers = {
        'Accept': 'application/json',
        'User-Agent': 'VideoKit-CloudHub/4.7.10',
    };
    const cleanToken = String(token || '').trim();
    if (cleanToken) {
        headers['X-Hub-Token'] = cleanToken;
        headers['Authorization'] = `Bearer ${cleanToken}`;
    }
    return headers;
}

async function _readResponseBuffer(res) {
    if (typeof res.arrayBuffer === 'function') {
        return Buffer.from(await res.arrayBuffer());
    }
    if (typeof res.text === 'function') {
        return Buffer.from(String(await res.text()), 'utf8');
    }
    return Buffer.alloc(0);
}

function _sanitizeHeadersForUrl(targetUrl, customHeaders = {}) {
    const out = {};
    let isGoogleHost = false;
    try {
        const host = new URL(targetUrl).hostname.toLowerCase();
        isGoogleHost = host === 'google.com' || host.endsWith('.google.com') || host.endsWith('.googleusercontent.com');
    } catch (_) {}
    for (const [k, v] of Object.entries(customHeaders || {})) {
        if (v == null) continue;
        const lk = k.toLowerCase();
        if (isGoogleHost) {
            if (lk === 'authorization' || lk === 'x-hub-token') continue;
            if (lk === 'accept' && String(v).toLowerCase().includes('application/json')) continue;
        }
        out[k] = v;
    }
    return out;
}

function isValidBinaryMediaBuffer(buf, ext = '') {
    if (!buf || !buf.length) return false;
    const cleanExt = String(ext || '').toLowerCase();
    if (['.html', '.htm', '.txt', '.srt', '.vtt', '.json', '.vktpl', '.xml', '.fcpxml', '.svg'].includes(cleanExt)) {
        return true;
    }
    const head = buf.slice(0, Math.min(512, buf.length)).toString('utf8');
    if (/^\s*(<!DOCTYPE\s+html|<html|<\?xml[^>]*>\s*<Error|\{\s*"error"\s*:)/i.test(head)) {
        return false;
    }
    return true;
}

function isValidBinaryMediaFile(filePath) {
    try {
        if (!filePath || !fs.existsSync(filePath)) return false;
        const stat = fs.statSync(filePath);
        if (!stat.isFile() || stat.size <= 0) return false;
        const ext = path.extname(filePath).toLowerCase();
        if (['.html', '.htm', '.txt', '.srt', '.vtt', '.json', '.vktpl', '.xml', '.fcpxml', '.svg'].includes(ext)) {
            return true;
        }
        const fd = fs.openSync(filePath, 'r');
        try {
            const sample = Buffer.alloc(Math.min(512, stat.size));
            const bytesRead = fs.readSync(fd, sample, 0, sample.length, 0);
            return isValidBinaryMediaBuffer(sample.slice(0, bytesRead), ext);
        } finally {
            fs.closeSync(fd);
        }
    } catch (_) {
        return false;
    }
}

async function fetchBufferWithDriveBypass(rawUrl, customHeaders = {}, fetchOpts = {}) {
    const directUrl = resolveCloudDownloadUrl(rawUrl);
    if (!directUrl) throw new Error('下载链接为空');
    _assertSafeHttpUrl(directUrl, { allowPrivateHttp: true, label: '远程下载链接' });
    const gdocId = extractGoogleDocId(rawUrl);
    const gdriveId = gdocId ? null : extractGoogleDriveFileId(rawUrl);
    const safeHeaders = _sanitizeHeadersForUrl(directUrl, customHeaders);
    const reqSignal = fetchOpts?.signal ? { signal: fetchOpts.signal } : {};

    const res = await fetch(directUrl, {
        method: 'GET',
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) VideoKit/4.7.10',
            ...safeHeaders,
        },
        redirect: 'follow',
        ...reqSignal,
    });
    if (!res.ok) {
        throw new Error(`云端请求失败 (HTTP ${res.status} ${res.statusText})`);
    }
    const contentType = String(res.headers?.get?.('content-type') || '').toLowerCase();
    const cdHeader1 = String(res.headers?.get?.('content-disposition') || '');
    const lastMod1 = String(res.headers?.get?.('last-modified') || res.headers?.get?.('etag') || '');
    const buf = await _readResponseBuffer(res);
    const attachMeta = (b, cd, lm) => {
        if (!b || typeof b !== 'object') return b;
        const fname = parseFilenameFromContentDisposition(cd);
        if (fname) {
            try { Object.defineProperty(b, '_remoteFilename', { value: fname, configurable: true }); } catch (_) {}
        }
        if (lm) {
            try { Object.defineProperty(b, '_remoteLastModified', { value: lm, configurable: true }); } catch (_) {}
        }
        return b;
    };

    // Handle Google Drive large-file virus-scan HTML confirmation page if returned
    const looksHtml = gdriveId && (contentType.includes('text/html') || /^\s*(<!DOCTYPE html>|<html)/i.test(buf.slice(0, 512).toString('utf8')));
    if (looksHtml) {
        const html = buf.toString('utf8');
        if (/<!DOCTYPE html>|<html/i.test(html)) {
            const confirmMatch = html.match(/name="confirm"\s+value="([^"]+)"/i);
            const uuidMatch = html.match(/name="uuid"\s+value="([^"]+)"/i);
            const actionMatch = html.match(/<form[^>]+action="([^"]+)"/i);
            const htmlFilenameMatch = html.match(/class="uc-name-size"[^>]*>\s*<a[^>]*>([^<]+)<\/a>/i);
            const actionUrl = actionMatch ? actionMatch[1].replace(/&amp;/g, '&') : 'https://drive.usercontent.google.com/download';
            const u2 = _assertSafeHttpUrl(actionUrl, { requireHttpsGoogle: true, label: 'Google Drive 确认链接' });
            u2.searchParams.set('id', gdriveId);
            u2.searchParams.set('export', 'download');
            u2.searchParams.set('confirm', confirmMatch ? confirmMatch[1] : 't');
            if (uuidMatch) u2.searchParams.set('uuid', uuidMatch[1]);

            const safeHeaders2 = _sanitizeHeadersForUrl(u2.toString(), customHeaders);
            const res2 = await fetch(u2.toString(), {
                method: 'GET',
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) VideoKit/4.7.10',
                    ...safeHeaders2,
                },
                redirect: 'follow',
                ...reqSignal,
            });
            if (!res2.ok) {
                throw new Error(`Google Drive 确认下载失败 (HTTP ${res2.status})`);
            }
            const buf2 = await _readResponseBuffer(res2);
            const ct2 = String(res2.headers?.get?.('content-type') || '').toLowerCase();
            if (ct2.includes('text/html') && /^\s*(<!DOCTYPE html>|<html)/i.test(buf2.slice(0, 512).toString('utf8'))) {
                throw new Error('Google Drive 返回了网页而非文件（可能触发访问配额限制或未开放共享权限）');
            }
            const cd2 = String(res2.headers?.get?.('content-disposition') || '')
                || (htmlFilenameMatch && htmlFilenameMatch[1] ? `filename="${decodeHtmlEntities(htmlFilenameMatch[1].trim())}"` : cdHeader1);
            const lm2 = String(res2.headers?.get?.('last-modified') || res2.headers?.get?.('etag') || lastMod1);
            return attachMeta(buf2, cd2, lm2);
        }
    }
    return attachMeta(buf, cdHeader1, lastMod1);
}

async function fetchTextWithDriveBypass(rawUrl, customHeaders = {}) {
    const buf = await fetchBufferWithDriveBypass(rawUrl, customHeaders);
    return buf.toString('utf8');
}

/**
 * Syncs API keys (Groq, Gladia, Deepgram, Gemini, ElevenLabs) and daily project links
 * from the configured Cloudflare Hub URL.
 */
async function syncFromCloudHub(input = {}) {
    const saved = saveCloudHubSettings(input);
    const hubUrl = saved.hub_url;
    if (!hubUrl) {
        throw new Error('请先填写 Cloudflare 总配置链接');
    }

    let payload;
    if (extractGoogleDriveFolderId(hubUrl) || extractGoogleDocId(hubUrl)) {
        _assertSafeHttpUrl(hubUrl, { allowPrivateHttp: false, label: 'Cloudflare 总配置链接' });
        payload = { google_drive_url: hubUrl };
    } else {
        const reqUrl = buildHubRequestUrl(hubUrl, saved.access_token);
        const text = await fetchTextWithDriveBypass(reqUrl, buildHubHeaders(saved.access_token));
        let remote;
        try {
            remote = JSON.parse(String(text || '').replace(/^\uFEFF/, ''));
        } catch (_) {
            throw new Error('云端返回的内容不是有效的 JSON 格式，请检查链接是否正确');
        }
        if (remote && remote.ok === false && remote.error) {
            throw new Error(remote.error);
        }
        const unwrapped = (remote && typeof remote.data === 'object' && !Array.isArray(remote.data))
            ? remote.data
            : remote;
        // If user pasted a single VideoKit project JSON / .vktpl URL directly into hub_url, surface it as a daily_project
        const looksLikeHubConfig = Boolean(
            unwrapped && typeof unwrapped === 'object' && (
                unwrapped.groq_keys !== undefined || unwrapped.gladia_keys !== undefined || unwrapped.deepgram_keys !== undefined
                || unwrapped.gemini_keys !== undefined || unwrapped.elevenlabs_keys !== undefined
                || unwrapped.daily_projects !== undefined || unwrapped.projects !== undefined || unwrapped.dailyProjects !== undefined
                || unwrapped.google_drive_urls !== undefined || unwrapped.drive_urls !== undefined || unwrapped.project_urls !== undefined || unwrapped.links !== undefined
                || unwrapped.google_drive_url || unwrapped.drive_url || unwrapped.project_url || unwrapped.gdrive_url
                || unwrapped.folder_url || unwrapped.google_url || unwrapped.providers
            )
        );
        if (!looksLikeHubConfig && unwrapped && typeof unwrapped === 'object'
            && (Array.isArray(unwrapped.tabs) || Array.isArray(unwrapped.tasks) || unwrapped.projectData || Array.isArray(unwrapped.templates))) {
            payload = {
                daily_projects: [{
                    id: 'dp_direct_hub',
                    date: new Date().toISOString().slice(0, 10),
                    title: String(unwrapped.name || '云端直连工程').trim(),
                    url: hubUrl,
                    note: '来自总控直连工程 JSON',
                }],
            };
        } else {
            payload = unwrapped;
        }
    }

    const mode = saved.sync_mode === 'overwrite' ? 'overwrite' : 'merge';
    const mergeList = (localList, remoteList, hasRemoteField) => {
        if (!hasRemoteField) return localList;
        if (mode === 'overwrite') return remoteList;
        return [...new Set([...localList, ...remoteList])];
    };

    // 1. Transcription Providers (Groq, Gladia, Deepgram)
    const currentTrans = settings.loadTranscriptionProviders();
    const hasGroq = payload.groq_keys !== undefined || payload.providers?.groq !== undefined;
    const hasGladia = payload.gladia_keys !== undefined || payload.providers?.gladia !== undefined;
    const hasDeepgram = payload.deepgram_keys !== undefined || payload.providers?.deepgram !== undefined;

    const remoteGroq = normalizeKeyArray(payload.groq_keys ?? payload.providers?.groq?.keys ?? payload.providers?.groq);
    const remoteGladia = normalizeKeyArray(payload.gladia_keys ?? payload.providers?.gladia?.keys ?? payload.providers?.gladia);
    const remoteDeepgram = normalizeKeyArray(payload.deepgram_keys ?? payload.providers?.deepgram?.keys ?? payload.providers?.deepgram);

    const nextGroq = mergeList(currentTrans.providers?.groq?.keys || [], remoteGroq, hasGroq);
    const nextGladia = mergeList(currentTrans.providers?.gladia?.keys || [], remoteGladia, hasGladia);
    const nextDeepgram = mergeList(currentTrans.providers?.deepgram?.keys || [], remoteDeepgram, hasDeepgram);
    const nextPrimary = payload.primary_transcription || payload.primary || currentTrans.primary || 'groq';

    if (hasGroq || hasGladia || hasDeepgram || payload.primary_transcription || payload.primary) {
        settings.saveTranscriptionProviders({
            primary: nextPrimary,
            groq_keys: nextGroq,
            gladia_keys: nextGladia,
            deepgram_keys: nextDeepgram,
        });
    }

    // 2. Gemini Keys
    const currentGemini = settings.loadGeminiKeys();
    const hasGemini = payload.gemini_keys !== undefined || payload.gemini?.keys !== undefined;
    const hasGeminiTts = payload.gemini_tts_keys !== undefined || payload.gemini?.tts_keys !== undefined;
    const remoteGemini = normalizeKeyArray(payload.gemini_keys ?? payload.gemini?.keys);
    const remoteGeminiTts = normalizeKeyArray(payload.gemini_tts_keys ?? payload.gemini?.tts_keys);
    const nextGemini = mergeList(currentGemini.keys || [], remoteGemini, hasGemini);
    const nextGeminiTts = mergeList(currentGemini.tts_keys || [], remoteGeminiTts, hasGeminiTts);

    if (hasGemini || hasGeminiTts || payload.gemini_model || payload.gemini_prompt) {
        settings.saveGeminiKeys({
            keys: nextGemini,
            tts_keys: nextGeminiTts.length ? nextGeminiTts : nextGemini,
            model: payload.gemini_model || payload.gemini?.model || currentGemini.model,
            prompt: payload.gemini_prompt || payload.gemini?.prompt || currentGemini.prompt,
        });
    }

    // 3. ElevenLabs Keys
    const currentEl = settings.loadElevenLabsSettings();
    const hasEl = payload.elevenlabs_keys !== undefined || payload.elevenlabs?.api_keys !== undefined;
    const remoteEl = normalizeKeyArray(payload.elevenlabs_keys ?? payload.elevenlabs?.api_keys);
    const nextEl = mergeList(currentEl.api_keys || [], remoteEl, hasEl);
    if (hasEl) {
        settings.saveElevenLabsSettings({
            api_keys: nextEl,
        });
    }

    // 4. Daily Projects ("日期贴") — 支持列表配置、多链接协同数组 (google_drive_urls) 或单个 Google Drive 链接
    const remoteProjectsRaw = payload.daily_projects ?? payload.projects ?? payload.dailyProjects;
    const rawMultiUrlsField = payload.google_drive_urls ?? payload.drive_urls ?? payload.project_urls ?? payload.links;
    const singleGoogleUrl = String(
        payload.google_drive_url
        || payload.drive_url
        || payload.project_url
        || payload.projects_url
        || payload.gdrive_url
        || payload.folder_url
        || payload.google_url
        || ''
    ).trim();

    // Parse multi-link entries from google_drive_urls / singleGoogleUrl (supports strings, newline-separated links, or { title, note, author, time_slot, date, url } objects)
    const remoteUrlDescriptors = [];
    const pushRawUrlDescriptor = (rawEntry, defaultTitle = '') => {
        if (!rawEntry) return;
        if (typeof rawEntry === 'string') {
            const parts = rawEntry.split(/[\r\n,]+/).map(s => s.trim()).filter(Boolean);
            for (const part of parts) {
                // Support optional "标题 | https://drive.google.com/... | 备注" shorthand line format
                if (part.includes('|') && /https?:\/\//i.test(part)) {
                    const segs = part.split('|').map(s => s.trim()).filter(Boolean);
                    const urlSeg = segs.find(s => /^https?:\/\//i.test(s)) || '';
                    const nonUrlSegs = segs.filter(s => s !== urlSeg);
                    if (urlSeg) {
                        remoteUrlDescriptors.push({
                            url: urlSeg,
                            title: nonUrlSegs[0] || defaultTitle || '',
                            note: nonUrlSegs.slice(1).join(' · '),
                            date: '',
                        });
                        continue;
                    }
                }
                remoteUrlDescriptors.push({ url: part, title: defaultTitle || '', note: '', date: '' });
            }
            return;
        }
        if (typeof rawEntry === 'object') {
            const u = String(rawEntry.url || rawEntry.link || rawEntry.drive_url || rawEntry.gdrive_url || '').trim();
            if (!u) return;
            const slot = String(rawEntry.time_slot || rawEntry.slot || '').trim();
            const author = String(rawEntry.author || rawEntry.owner || rawEntry.member || '').trim();
            const baseTitle = String(rawEntry.title || rawEntry.name || rawEntry.label || defaultTitle || '').trim();
            const combinedTitle = [slot, baseTitle].filter(Boolean).join(' · ');
            const rawNote = String(rawEntry.note || rawEntry.desc || rawEntry.description || '').trim();
            const combinedNote = [author ? `负责人: ${author}` : '', rawNote].filter(Boolean).join(' · ');
            remoteUrlDescriptors.push({
                url: u,
                title: combinedTitle,
                note: combinedNote,
                date: String(rawEntry.date || rawEntry.day || '').trim(),
                category: String(rawEntry.category || rawEntry.cat || rawEntry.分类 || '').trim(),
                category_id: String(rawEntry.category_id || '').trim(),
                category_icon: String(rawEntry.category_icon || '').trim(),
            });
        }
    };

    if (Array.isArray(rawMultiUrlsField)) {
        for (const item of rawMultiUrlsField) pushRawUrlDescriptor(item);
    } else if (typeof rawMultiUrlsField === 'string' && rawMultiUrlsField.trim()) {
        pushRawUrlDescriptor(rawMultiUrlsField);
    }
    if (singleGoogleUrl) {
        pushRawUrlDescriptor(singleGoogleUrl, String(payload.project_title || payload.title || '').trim());
    }

    let folderWarning = '';
    const validRemoteDescriptors = [];
    let sawPlaceholderUrl = false;
    const seenDescUrls = new Set();
    for (const desc of remoteUrlDescriptors) {
        if (!desc?.url) continue;
        if (/这里替换成你的|这里可继续添加|your[_-]?google/i.test(desc.url)) {
            sawPlaceholderUrl = true;
            continue;
        }
        if (seenDescUrls.has(desc.url)) continue;
        seenDescUrls.add(desc.url);
        validRemoteDescriptors.push(desc);
    }
    if (validRemoteDescriptors.length === 0 && sawPlaceholderUrl) {
        folderWarning = 'Worker 中 google_drive_url / google_drive_urls 还是示例占位符，请替换成真实的 Google Drive 共享链接';
    }

    const activeCategories = normalizeCloudCategories(
        payload.cloud_categories !== undefined ? payload.cloud_categories : saved.cloud_categories
    );
    const activeIgnoreKeywords = normalizeIgnoreFolderKeywords(
        payload.ignore_folder_keywords !== undefined ? payload.ignore_folder_keywords : saved.ignore_folder_keywords
    );
    const crawlOptsBase = {
        categories: activeCategories,
        ignoreKeywords: activeIgnoreKeywords,
    };
    const scannedRootIds = new Set();

    let nextDailyProjects = remoteProjectsRaw !== undefined
        ? normalizeDailyProjects(remoteProjectsRaw)
        : ((validRemoteDescriptors.length > 0 || sawPlaceholderUrl) ? [] : saved.daily_projects);

    // 展开列表中本身就是 Google Drive 文件夹 / Google 文档的条目
    const expandedProjects = [];
    for (const item of nextDailyProjects) {
        if (extractGoogleDriveFolderId(item.url) || extractGoogleDocId(item.url)) {
            try {
                const sub = await resolveProjectsFromGoogleUrl(item.url, item.title, {
                    ...crawlOptsBase,
                    explicitCategory: item.category ? { id: item.category_id, name: item.category, icon: item.category_icon } : null,
                });
                const rootId = extractGoogleDriveFolderId(item.url);
                if (rootId) scannedRootIds.add(rootId);
                expandedProjects.push(...sub);
            } catch (err) {
                folderWarning = folderWarning || (err?.message || String(err));
                expandedProjects.push(item);
            }
        } else {
            expandedProjects.push(item);
        }
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const makeDedupKey = (urlStr) => {
        const cleanU = String(urlStr || '').trim();
        if (!cleanU) return '';
        const fId = extractGoogleDriveFileId(cleanU);
        if (fId) return `gdrive-file:${fId}`;
        const dId = extractGoogleDriveFolderId(cleanU);
        if (dId) return `gdrive-folder:${dId}`;
        return cleanU;
    };

    const prevRemoteUrls = (Array.isArray(saved.last_remote_urls) && saved.last_remote_urls.length > 0)
        ? saved.last_remote_urls
        : (saved.last_remote_single_url ? [saved.last_remote_single_url] : []);
    const prevRemoteDedupSet = new Set(prevRemoteUrls.map(makeDedupKey).filter(Boolean));
    const currentRemoteUrls = validRemoteDescriptors.map(d => d.url);
    const hasNewRemoteUrl = currentRemoteUrls.some(u => !prevRemoteDedupSet.has(makeDedupKey(u)));
    const remoteListReordered = currentRemoteUrls.length > 0
        && currentRemoteUrls.map(makeDedupKey).join('|') !== prevRemoteUrls.map(makeDedupKey).join('|');
    const remoteSingleChanged = Boolean(hasNewRemoteUrl || remoteListReordered);

    const prevByDedupKey = new Map();
    for (const prev of (saved.daily_projects || [])) {
        const dk = makeDedupKey(prev?.url);
        if (dk && !prevByDedupKey.has(dk)) prevByDedupKey.set(dk, prev);
    }

    if (validRemoteDescriptors.length > 0) {
        const multiResolved = [];
        for (let dIdx = 0; dIdx < validRemoteDescriptors.length; dIdx++) {
            const desc = validRemoteDescriptors[dIdx];
            try {
                const explicitDescCat = desc.category
                    ? { id: desc.category_id, name: desc.category, icon: desc.category_icon }
                    : null;
                const resolvedList = await resolveProjectsFromGoogleUrl(
                    desc.url,
                    desc.title || String(payload.project_title || payload.title || '云端可编辑工程').trim(),
                    { ...crawlOptsBase, explicitCategory: explicitDescCat }
                );
                const rootId = extractGoogleDriveFolderId(desc.url);
                if (rootId) scannedRootIds.add(rootId);
                const isBrandNewDesc = !prevRemoteDedupSet.has(makeDedupKey(desc.url));
                const stamped = resolvedList.map((item, subIdx) => {
                    const prev = prevByDedupKey.get(makeDedupKey(item.url));
                    const explicitDescTitle = desc.title && !isGenericCloudProjectTitle(desc.title) ? desc.title : '';
                    const keepTitle = (explicitDescTitle && resolvedList.length === 1)
                        ? explicitDescTitle
                        : ((!isGenericCloudProjectTitle(item.title))
                            ? item.title
                            : ((prev && !isGenericCloudProjectTitle(prev.title)) ? prev.title : item.title));
                    // Preserve array priority order via 1ms offsets so link #1 in Cloudflare sorts #1, link #2 sorts #2
                    const slotIso = new Date(nowMs - (dIdx * 100 + subIdx)).toISOString();
                    const nextUpdatedAt = item.updated_at
                        || ((isBrandNewDesc || remoteSingleChanged || !prev) ? slotIso : (prev.updated_at || slotIso));
                    const folderIntroParts = [desc.note, item.folder_note || ''].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i);
                    const combinedFolderNote = folderIntroParts.join('\n').trim();
                    const mergedNote = [desc.note, item.note || prev?.note || ''].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' · ');
                    const catMeta = item.category
                        ? { id: item.category_id || '', name: item.category, icon: item.category_icon || '' }
                        : resolveCloudProjectCategory({
                            folderLabel: item.folder_path || item.material_folder_hint || '',
                            title: keepTitle,
                            categories: activeCategories,
                            explicitCategory: explicitDescCat,
                        });
                    const stampedItem = {
                        ...item,
                        ...(desc.date ? { date: desc.date } : {}),
                        title: keepTitle,
                        ...(catMeta.id ? { category_id: catMeta.id } : {}),
                        ...(catMeta.name ? { category: catMeta.name } : {}),
                        ...(catMeta.icon ? { category_icon: catMeta.icon } : {}),
                        ...(combinedFolderNote ? { folder_note: combinedFolderNote } : {}),
                        ...(mergedNote ? { note: mergedNote } : {}),
                        ...(nextUpdatedAt ? { updated_at: nextUpdatedAt } : {}),
                    };
                    if (item._introFetchFailed) {
                        try { Object.defineProperty(stampedItem, '_introFetchFailed', { value: true, enumerable: false, configurable: true }); } catch (_) {}
                    }
                    return stampedItem;
                });
                multiResolved.push(...stamped);
                if (resolvedList.length === 0 && extractGoogleDriveFolderId(desc.url)) {
                    folderWarning = folderWarning || '已在云盘打开该谷歌文件夹，但暂未发现待处理工程（历史记录文件夹已自动跳过）';
                }
            } catch (err) {
                folderWarning = folderWarning || (err?.message || String(err));
            }
        }
        expandedProjects.unshift(...multiResolved);
    }

    // Crawl custom category-bound Google Drive URLs (if user attached dedicated folders to categories)
    for (const cat of activeCategories) {
        const catUrl = String(cat?.drive_url || '').trim();
        if (!catUrl || seenDescUrls.has(catUrl) || /这里替换成你的|your[_-]?google/i.test(catUrl)) continue;
        seenDescUrls.add(catUrl);
        try {
            const catProjects = await resolveProjectsFromGoogleUrl(catUrl, cat.name, {
                ...crawlOptsBase,
                explicitCategory: { id: cat.id, name: cat.name, icon: cat.icon },
            });
            const catRootId = extractGoogleDriveFolderId(catUrl);
            if (catRootId) scannedRootIds.add(catRootId);
            expandedProjects.push(...catProjects);
        } catch (_) {}
    }

    // In merge mode, preserve any extra Google Drive link manually pinned via "谷歌链接直装", UNLESS Cloudflare just pushed new remote URLs
    const primaryRemoteUrl = currentRemoteUrls[0] || singleGoogleUrl || '';
    const localExtraUrl = (mode !== 'overwrite' && !remoteSingleChanged)
        ? String(saved.local_pinned_drive_url || '').trim()
        : '';
    if (localExtraUrl && !seenDescUrls.has(localExtraUrl) && !/这里替换成你的|your[_-]?google/i.test(localExtraUrl)) {
        try {
            const resolvedLocalExtra = await resolveProjectsFromGoogleUrl(localExtraUrl, '云端工程', crawlOptsBase);
            const extraRootId = extractGoogleDriveFolderId(localExtraUrl);
            if (extraRootId) scannedRootIds.add(extraRootId);
            expandedProjects.push(...resolvedLocalExtra);
        } catch (_) {}
    }

    if (remoteProjectsRaw !== undefined || validRemoteDescriptors.length > 0 || localExtraUrl || scannedRootIds.size > 0) {
        const dedupByUrl = new Map();
        for (const p of expandedProjects) {
            if (!p?.url) continue;
            if (_entryMatchesIgnoredFolder(p, activeIgnoreKeywords)) continue;
            const dedupKey = makeDedupKey(p.url);
            if (!dedupByUrl.has(dedupKey)) {
                const prev = prevByDedupKey.get(dedupKey);
                const mergedTitle = (!isGenericCloudProjectTitle(p.title))
                    ? p.title
                    : ((prev && !isGenericCloudProjectTitle(prev.title)) ? prev.title : p.title);
                const mergedUpdated = p.updated_at || (prev ? prev.updated_at : nowIso);
                const preservedFolderNote = (!p.folder_note && p._introFetchFailed && prev?.folder_note)
                    ? prev.folder_note
                    : '';
                dedupByUrl.set(dedupKey, {
                    ...(prev?.content_hash ? { content_hash: prev.content_hash } : {}),
                    ...p,
                    ...(preservedFolderNote ? { folder_note: preservedFolderNote } : {}),
                    title: mergedTitle,
                    ...(mergedUpdated ? { updated_at: mergedUpdated } : {}),
                });
            }
        }
        // In merge mode, keep previously synced local history entries below the active remote entries unless pruned from a freshly re-scanned folder or moved to ignored/历史记录
        if (mode !== 'overwrite') {
            for (const prev of (saved.daily_projects || [])) {
                if (!prev?.url) continue;
                if (prev.discovery_root_id && scannedRootIds.has(prev.discovery_root_id)) continue;
                if (_entryMatchesIgnoredFolder(prev, activeIgnoreKeywords)) continue;
                const dk = makeDedupKey(prev.url);
                if (!dedupByUrl.has(dk)) {
                    dedupByUrl.set(dk, prev);
                }
            }
        }
        nextDailyProjects = normalizeDailyProjects([...dedupByUrl.values()]);
    }

    let prunedArchived = { count: 0, freed_bytes: 0, entries: [], live_removed: 0, folders_removed: 0 };
    if (scannedRootIds.size > 0) {
        prunedArchived = await pruneArchivedOrRemovedLocalCloudCachesAsync({
            scannedRootIds,
            activeProjects: nextDailyProjects,
            ignoreKeywords: activeIgnoreKeywords,
        });
    }

    // Auto-discover Cloud Hook Video folders (both explicit payload.hook_folders and "钩子视频" subfolders inside Google Drive roots)
    let discoveredHookFolders = Array.isArray(saved.cloud_hook_folders) ? [...saved.cloud_hook_folders] : [];
    try {
        const hookLib = require('./hook-video-library');
        const byUrl = new Map();
        const addHookFolder = (hf) => {
            if (!hf || !hf.url || !/^https?:\/\//i.test(String(hf.url))) return;
            const key = String(hf.url).trim().toLowerCase();
            if (!byUrl.has(key)) {
                byUrl.set(key, {
                    id: String(hf.id || `hf_${key.slice(-10)}`),
                    name: String(hf.name || hf.series || '钩子视频').trim(),
                    series: String(hf.series || hf.name || '钩子视频').trim(),
                    url: String(hf.url).trim(),
                    note: String(hf.note || '').trim(),
                    video_count: Number(hf.video_count) || 0,
                    cached_count: Number(hf.cached_count) || 0,
                    updated_at: nowIso,
                });
            }
        };
        if (Array.isArray(payload.hook_folders)) payload.hook_folders.forEach(addHookFolder);
        if (Array.isArray(payload.hook_sources)) payload.hook_sources.forEach(addHookFolder);
        const driveRootsToProbe = [...new Set([
            ...currentRemoteUrls,
            ...(singleGoogleUrl ? [singleGoogleUrl] : []),
            ...(saved.single_google_drive_url ? [saved.single_google_drive_url] : []),
        ].filter(Boolean))];
        for (const rUrl of driveRootsToProbe) {
            if (!extractGoogleDriveFolderId(rUrl)) continue;
            const subHooks = await hookLib.discoverHookFoldersInDriveRoot(rUrl);
            subHooks.forEach(addHookFolder);
        }
        if (byUrl.size > 0) {
            const enriched = [];
            for (const hf of byUrl.values()) {
                try {
                    const listed = await hookLib.listCloudHookVideos(hf.url, { series: hf.series });
                    if (listed?.ok && Array.isArray(listed.items)) {
                        hf.video_count = listed.items.length;
                        hf.cached_count = listed.items.filter(i => i.cached).length;
                    }
                } catch (_) {}
                enriched.push(hf);
            }
            discoveredHookFolders = enriched;
            try {
                const existingCfg = hookLib.loadCloudHookConfig();
                const mergedSources = [...enriched.map(h => ({ ...h, fromHub: true })), ...(existingCfg.sources || [])];
                hookLib.saveCloudHookConfig({ sources: mergedSources, lastHubUrl: hubUrl || existingCfg.hubUrl || '' });
            } catch (_) {}
        }
    } catch (_) {}

    const nextHubFingerprint = computeCloudHubFingerprint(payload, currentRemoteUrls.join('|') || singleGoogleUrl, nextDailyProjects);
    const hubChanged = Boolean(nextHubFingerprint && nextHubFingerprint !== saved.last_hub_fingerprint);

    const summary = {
        mode,
        primary_transcription: nextPrimary,
        groq: nextGroq.length,
        gladia: nextGladia.length,
        deepgram: nextDeepgram.length,
        gemini: nextGemini.length,
        elevenlabs: nextEl.length,
        daily_projects: nextDailyProjects.length,
        hook_folders: discoveredHookFolders.length,
        single_google_drive_url: primaryRemoteUrl,
        remote_urls_count: currentRemoteUrls.length,
        hub_changed: hubChanged,
        remote_single_changed: remoteSingleChanged,
        folder_warning: folderWarning,
        pruned_archived: prunedArchived,
        counts: {
            groq: nextGroq.length,
            gladia: nextGladia.length,
            deepgram: nextDeepgram.length,
            gemini: nextGemini.length,
            elevenlabs: nextEl.length,
            daily_projects: nextDailyProjects.length,
            hook_folders: discoveredHookFolders.length,
        },
        remote_added: {
            groq: remoteGroq.length,
            gladia: remoteGladia.length,
            deepgram: remoteDeepgram.length,
            gemini: remoteGemini.length,
            elevenlabs: remoteEl.length,
        },
    };

    const effectiveSingleUrl = (mode === 'overwrite' || remoteSingleChanged || !saved.local_pinned_drive_url)
        ? (primaryRemoteUrl || saved.single_google_drive_url)
        : saved.local_pinned_drive_url;
    const remotePresetUrl = String(
        payload.cloud_preset_library_url
        || payload.preset_library_url
        || payload.presets_drive_url
        || ''
    ).trim();
    const effectivePresetUrl = (remotePresetUrl && (mode === 'overwrite' || !saved.cloud_preset_library_url))
        ? remotePresetUrl
        : saved.cloud_preset_library_url;
    const updatedSettings = saveCloudHubSettings({
        last_sync_at: nowIso,
        last_sync_summary: summary,
        single_google_drive_url: effectiveSingleUrl,
        cloud_preset_library_url: effectivePresetUrl,
        cloud_categories: activeCategories,
        ignore_folder_keywords: activeIgnoreKeywords,
        cloud_hook_folders: discoveredHookFolders,
        ...(primaryRemoteUrl ? { last_remote_single_url: primaryRemoteUrl } : {}),
        ...(currentRemoteUrls.length > 0 ? { last_remote_urls: currentRemoteUrls } : {}),
        ...(nextHubFingerprint ? { last_hub_fingerprint: nextHubFingerprint } : {}),
        ...((mode === 'overwrite' || remoteSingleChanged) && currentRemoteUrls.length > 0 ? { local_pinned_drive_url: '' } : {}),
        daily_projects: nextDailyProjects,
    });

    return {
        ok: true,
        status: 'success',
        hub_changed: hubChanged,
        remote_single_changed: remoteSingleChanged,
        stats: summary.counts,
        summary,
        folder_warning: folderWarning,
        pruned_archived: prunedArchived,
        settings: updatedSettings,
    };
}

/**
 * Pushes local API keys or adds/removes a Daily Project entry to the Cloudflare Worker Hub
 * (and also persists locally in cloud_hub_settings.json).
 */
async function pushToCloudHub(input = {}) {
    const settingsPatch = { ...(input.settings || {}) };
    if (typeof input.hub_url === 'string' && input.hub_url.trim()) settingsPatch.hub_url = input.hub_url.trim();
    if (typeof input.access_token === 'string' && input.access_token.trim()) settingsPatch.access_token = input.access_token.trim();
    const current = saveCloudHubSettings(settingsPatch);
    const action = input.action || 'push_all';

    // Always update local daily_projects list first so local management works even without a remote Worker
    if (action === 'add_daily_project' && input.project) {
        const proj = {
            id: input.project.id || ('dp_' + Date.now().toString(36)),
            date: String(input.project.date || new Date().toISOString().slice(0, 10)).trim(),
            title: String(input.project.title || '每日云端工程').trim(),
            url: String(input.project.url || input.project.drive_url || '').trim(),
            drive_url: String(input.project.url || input.project.drive_url || '').trim(),
            note: String(input.project.note || '').trim(),
            ...(input.project.folder_note ? { folder_note: String(input.project.folder_note).trim() } : {}),
            ...(input.project.category_id ? { category_id: String(input.project.category_id).trim() } : {}),
            ...(input.project.category ? { category: String(input.project.category).trim() } : {}),
            ...(input.project.category_icon ? { category_icon: String(input.project.category_icon).trim() } : {}),
            ...(input.project.folder_path ? { folder_path: String(input.project.folder_path).trim() } : {}),
            ...(input.project.discovery_root_id ? { discovery_root_id: String(input.project.discovery_root_id).trim() } : {}),
            material_folder_hint: String(input.project.material_folder_hint || '').trim(),
            updated_at: new Date().toISOString(),
        };
        if (!proj.url) throw new Error('请填写 Google Drive 或云端工程链接');
        const nextList = [
            proj,
            ...(current.daily_projects || []).filter(p => !(p.date === proj.date && p.title === proj.title && p.url === proj.url)),
        ];
        saveCloudHubSettings({ daily_projects: nextList });
    } else if (action === 'delete_daily_project') {
        const nextList = (current.daily_projects || []).filter((p, idx) => {
            if (input.id && p.id === input.id) return false;
            if (typeof input.index === 'number' && idx === input.index) return false;
            return true;
        });
        saveCloudHubSettings({ daily_projects: nextList });
    }

    const latest = loadCloudHubSettings();
    if (!latest.hub_url) {
        return {
            ok: true,
            status: 'success',
            local_only: true,
            settings: latest,
            message: '已保存在本机日期贴列表（未配置 Cloudflare 总链接，跳过远程推送）',
        };
    }

    const trans = settings.loadTranscriptionProviders();
    const gemini = settings.loadGeminiKeys();
    const el = settings.loadElevenLabsSettings();

    const postBody = (action === 'add_daily_project' || action === 'delete_daily_project')
        ? input
        : {
            version: 1,
            primary_transcription: trans.primary || 'groq',
            groq_keys: trans.providers?.groq?.keys || [],
            gladia_keys: trans.providers?.gladia?.keys || [],
            deepgram_keys: trans.providers?.deepgram?.keys || [],
            gemini_keys: gemini.keys || [],
            gemini_tts_keys: gemini.tts_keys || [],
            gemini_model: gemini.model || 'gemini-3.5-flash-lite',
            elevenlabs_keys: el.api_keys || [],
            daily_projects: latest.daily_projects || [],
        };

    const reqUrl = buildHubRequestUrl(latest.hub_url, latest.access_token);
    const res = await fetch(reqUrl, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...buildHubHeaders(latest.access_token),
        },
        body: JSON.stringify(postBody),
    });
    if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`推送到 Cloudflare 失败 (HTTP ${res.status}): ${errText.slice(0, 160)}`);
    }
    const respJson = await res.json().catch(() => ({}));
    if (respJson?.data?.daily_projects) {
        saveCloudHubSettings({ daily_projects: respJson.data.daily_projects });
    }
    return {
        ok: true,
        status: 'success',
        local_only: false,
        settings: loadCloudHubSettings(),
        message: '已成功同步到 Cloudflare 云端中控台',
    };
}

function getCloudMaterialRootDir() {
    const dir = path.join(path.dirname(settings.getBackendDir()), 'cloud_materials');
    try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
    return dir;
}

function getCloudProjectsCacheDir() {
    const dir = path.join(getCloudMaterialRootDir(), 'projects');
    try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
    return dir;
}

function getCloudProjectsRegistryPath() {
    return path.join(settings.getBackendDir(), 'cloud_projects_registry.json');
}

function computeCloudProjectKey(entryOrUrl) {
    if (typeof entryOrUrl === 'string') {
        const rawUrl = entryOrUrl.trim();
        if (/^(?:gdrive|gfolder|url|meta)_[a-zA-Z0-9_-]+$/.test(rawUrl)) return rawUrl.slice(0, 80);
        const gId = extractGoogleDriveFileId(rawUrl);
        if (gId) return `gdrive_${gId}`;
        const fId = extractGoogleDriveFolderId(rawUrl);
        if (fId) return `gfolder_${fId}`;
        return `url_${Buffer.from(rawUrl).toString('base64url').slice(0, 48)}`;
    }
    const obj = (entryOrUrl && typeof entryOrUrl === 'object') ? entryOrUrl : {};
    if (obj.key && typeof obj.key === 'string' && obj.key.trim()) {
        return obj.key.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
    }
    const rawUrl = String(obj.url || obj.drive_url || obj.resolved_url || '').trim();
    if (rawUrl) {
        const gId = extractGoogleDriveFileId(rawUrl);
        if (gId) return `gdrive_${gId}`;
        const fId = extractGoogleDriveFolderId(rawUrl);
        if (fId) return `gfolder_${fId}`;
        return `url_${Buffer.from(rawUrl).toString('base64url').slice(0, 48)}`;
    }
    const meta = `${String(obj.date || '').trim()}_${String(obj.title || '').trim()}`;
    return `meta_${Buffer.from(meta || 'cloud').toString('base64url').slice(0, 48)}`;
}

function _sumDirSizeBytes(dirPath, depth = 0) {
    if (!dirPath || depth > 6) return 0;
    let total = 0;
    try {
        if (!fs.existsSync(dirPath)) return 0;
        const entries = fs.readdirSync(dirPath, { withFileTypes: true });
        for (const ent of entries) {
            const full = path.join(dirPath, ent.name);
            try {
                if (ent.isSymbolicLink()) continue;
                if (ent.isDirectory()) {
                    total += _sumDirSizeBytes(full, depth + 1);
                } else if (ent.isFile()) {
                    total += fs.statSync(full).size || 0;
                }
            } catch (_) {}
        }
    } catch (_) {}
    return total;
}

function _safeWriteJsonAtomic(filePath, obj) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(obj, null, 2), 'utf8');
    fs.renameSync(tmpPath, filePath);
}

function _isStrictlyInsideDir(targetPath, parentDir) {
    const resolvedTarget = path.resolve(String(targetPath || ''));
    const resolvedParent = path.resolve(String(parentDir || ''));
    return resolvedTarget !== resolvedParent && resolvedTarget.startsWith(resolvedParent + path.sep);
}

function persistLocalCloudProjectEntry({
    key,
    url,
    resolvedUrl,
    parentFolderUrl,
    date,
    title,
    note,
    folderNote,
    categoryId,
    category,
    categoryIcon,
    folderPath,
    discoveryRootId,
    projectData,
    mediaCacheDir,
    fallbackMediaDirs,
    relinkStats,
    downloadedMediaCount,
    remoteModified,
    contentHash,
    localMaterialRootUsed,
    forceReset,
    autoPrefetch,
    markUserOpened,
} = {}) {
    const computedKey = computeCloudProjectKey(key || url || resolvedUrl || { date, title });
    const safeKey = computedKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80) || 'cloud_proj';
    const projectsDir = getCloudProjectsCacheDir();
    const localJsonPath = path.join(projectsDir, `${safeKey}.json`);
    _safeWriteJsonAtomic(localJsonPath, projectData);
    const jsonSize = fs.existsSync(localJsonPath) ? (fs.statSync(localJsonPath).size || 0) : 0;

    const totalTasks = (projectData?.tabs || []).reduce((sum, t) => sum + (Array.isArray(t?.tasks) ? t.tasks.length : 0), 0);
    const regPath = getCloudProjectsRegistryPath();
    const existing = settings.readJSON(regPath) || { version: 1, items: {} };
    const items = (existing.items && typeof existing.items === 'object' && !Array.isArray(existing.items))
        ? { ...existing.items }
        : {};
    const prevEntry = items[safeKey] || null;
    const cleanFallbackDirs = [...new Set((Array.isArray(fallbackMediaDirs) ? fallbackMediaDirs : []).map(d => String(d || '').trim()).filter(Boolean))];
    const resolvedParentFolderUrl = String(parentFolderUrl || prevEntry?.parent_folder_url || '').trim();

    const resolvedNote = String(note || prevEntry?.note || '').trim();
    const resolvedFolderNote = String(folderNote || prevEntry?.folder_note || '').trim();
    const resolvedCategoryId = String(categoryId || prevEntry?.category_id || '').trim();
    const resolvedCategory = String(category || prevEntry?.category || '').trim();
    const resolvedCategoryIcon = String(categoryIcon || prevEntry?.category_icon || '').trim();
    const resolvedFolderPath = String(folderPath || prevEntry?.folder_path || '').trim();
    const resolvedDiscoveryRootId = String(discoveryRootId || prevEntry?.discovery_root_id || '').trim();
    const missingCount = Number(relinkStats?.missing || 0);
    const healSig = [
        safeKey,
        String(localMaterialRootUsed || '').trim(),
        resolvedParentFolderUrl,
        String(remoteModified || '').trim(),
        String(contentHash || '').trim(),
    ].join('|');
    const nowIso = new Date().toISOString();
    const isAutoPrefetch = Boolean(autoPrefetch);
    const resolvedUserOpenedAt = markUserOpened === true
        ? nowIso
        : (isAutoPrefetch
            ? ((!forceReset && prevEntry?.user_opened_at) ? String(prevEntry.user_opened_at) : '')
            : (prevEntry?.user_opened_at || nowIso));
    const entry = {
        key: safeKey,
        url: String(url || resolvedUrl || '').trim(),
        resolved_url: String(resolvedUrl || url || '').trim(),
        parent_folder_url: resolvedParentFolderUrl,
        date: String(date || extractDateFromText(title || '')).trim(),
        title: String(title || projectData?.name || '云端工程').trim(),
        ...(resolvedCategoryId ? { category_id: resolvedCategoryId } : {}),
        ...(resolvedCategory ? { category: resolvedCategory } : {}),
        ...(resolvedCategoryIcon ? { category_icon: resolvedCategoryIcon } : {}),
        ...(resolvedFolderPath ? { folder_path: resolvedFolderPath } : {}),
        ...(resolvedDiscoveryRootId ? { discovery_root_id: resolvedDiscoveryRootId } : {}),
        ...(resolvedNote ? { note: resolvedNote } : {}),
        ...(resolvedFolderNote ? { folder_note: resolvedFolderNote } : {}),
        local_json_path: localJsonPath,
        media_cache_dir: String(mediaCacheDir || prevEntry?.media_cache_dir || '').trim(),
        ...(cleanFallbackDirs.length > 0 ? { fallback_media_dirs: cleanFallbackDirs } : {}),
        tabs_count: Array.isArray(projectData?.tabs) ? projectData.tabs.length : 0,
        tasks_count: totalTasks,
        missing_media: missingCount,
        missing_audio_tasks: Number(relinkStats?.missing_audio_tasks || 0),
        media_failed: Number(relinkStats?.media_failed || 0),
        relinked_media: Number(relinkStats?.relinkedCount || 0),
        downloaded_media: Number(downloadedMediaCount || 0),
        json_size_bytes: jsonSize,
        ...(localMaterialRootUsed ? { local_material_root_used: String(localMaterialRootUsed).trim() } : {}),
        ...(remoteModified ? { remote_modified: String(remoteModified).trim() } : {}),
        ...(contentHash ? { content_hash: String(contentHash).trim() } : {}),
        ...(missingCount > 0
            ? { last_heal_sig: healSig, last_heal_missing: missingCount, last_heal_at: nowIso }
            : { last_heal_missing: 0 }),
        synced_at: nowIso,
        ...(resolvedUserOpenedAt ? { user_opened_at: resolvedUserOpenedAt } : {}),
        last_action: isAutoPrefetch ? 'auto_prefetched' : (forceReset ? 'reset_from_cloud' : 'downloaded'),
    };
    items[safeKey] = entry;
    settings.writeJSON(regPath, { version: 1, items });
    return entry;
}

const GENERIC_SAMPLE_TEXT_RE = /^(?:hello\s*world|标题文字|内容文字|滚动文字内容|测试字幕)/i;
const GENERIC_AUDIO_BASENAME_Set = new Set(['audio.mp3', 'audio.wav', 'voice.mp3', 'voice.wav', 'bgm.mp3', 'output.mp3']);

function extractProjectLocalMatchProfile(projectData) {
    const tabNames = [];
    const seenTabs = new Set();
    const fingerprints = [];
    const seenFp = new Set();
    if (!projectData || typeof projectData !== 'object') {
        return { tab_names: [], sample_fingerprints: [], total_tasks: 0 };
    }
    const rawTabs = Array.isArray(projectData.tabs) && projectData.tabs.length > 0
        ? projectData.tabs
        : (Array.isArray(projectData.tasks) ? [{ name: projectData.name || '', tasks: projectData.tasks }] : []);
    let totalTasks = 0;
    for (const tab of rawTabs) {
        if (!tab || typeof tab !== 'object') continue;
        const tName = String(tab.name || '').trim();
        if (tName && !isGenericCloudProjectTitle(tName)) {
            const normTab = tName.toLowerCase().replace(/\s+/g, '');
            if (normTab && !seenTabs.has(normTab) && tabNames.length < 24) {
                seenTabs.add(normTab);
                tabNames.push(tName);
            }
        }
        const tasks = Array.isArray(tab.tasks) ? tab.tasks : [];
        for (const task of tasks) {
            if (!task || typeof task !== 'object') continue;
            totalTasks++;
            const rawAud = String(task.audioPath || task.voicePath || task._cloudAudioMissing || task._cloudVoicePathMissing || '').trim();
            if (rawAud && !/^(?:data|blob|https?):/i.test(rawAud)) {
                const base = rawAud.replace(/\\/g, '/').split('/').pop().trim().toLowerCase();
                if (base && base.length >= 6 && !GENERIC_AUDIO_BASENAME_Set.has(base)) {
                    const fp = `aud:${base}`;
                    if (!seenFp.has(fp) && fingerprints.length < 40) {
                        seenFp.add(fp);
                        fingerprints.push(fp);
                    }
                }
            }
            const seg0 = Array.isArray(task.segments) && task.segments[0]?.text ? String(task.segments[0].text) : '';
            const rawTxt = String(seg0 || task.ttsText || task.aiScript || task.txtContent || '').trim();
            const normTxt = rawTxt.toLowerCase().replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
            if (normTxt.length >= 14 && !GENERIC_SAMPLE_TEXT_RE.test(normTxt)) {
                const fp = `txt:${normTxt.slice(0, 56)}`;
                if (!seenFp.has(fp) && fingerprints.length < 40) {
                    seenFp.add(fp);
                    fingerprints.push(fp);
                }
            }
        }
    }
    return {
        tab_names: tabNames,
        sample_fingerprints: fingerprints,
        total_tasks: totalTasks,
    };
}

let _cachedUserLiveProjectsCheck = { sig: '', ts: 0, cloudKeys: new Set(), fingerprints: new Set() };
function _getUserOwnedLiveProjectsIndex() {
    const now = Date.now();
    if (_cachedUserLiveProjectsCheck.ts > 0 && (now - _cachedUserLiveProjectsCheck.ts) < 8000) {
        return _cachedUserLiveProjectsCheck;
    }
    const cloudKeys = new Set();
    const fingerprints = new Set();
    try {
        const tplMod = require('./templates');
        const store = tplMod?.liveProjectStore;
        if (!store || typeof store.list !== 'function' || typeof store.readFolders !== 'function') {
            return { sig: '', ts: now, cloudKeys, fingerprints };
        }
        const foldersData = store.readFolders() || { folders: [], assignments: {} };
        const autoSyncFolderIds = new Set(
            (foldersData.folders || [])
                .filter(f => f && String(f.name || '').trim() === '☁️ 云端同步工程')
                .map(f => String(f.id))
        );
        const list = store.list() || [];
        const sig = list.map(it => `${it?.id}:${it?.updatedAt || ''}:${foldersData.assignments?.[it?.id] || ''}`).join('|');
        if (sig && sig === _cachedUserLiveProjectsCheck.sig) {
            _cachedUserLiveProjectsCheck.ts = now;
            return _cachedUserLiveProjectsCheck;
        }
        for (const item of list) {
            if (!item || !item.id) continue;
            const folderId = String(foldersData.assignments?.[item.id] || '').trim();
            if (folderId && autoSyncFolderIds.has(folderId)) {
                // Skip untouched background auto-prefetch mirror folder
                continue;
            }
            if (item.cloudKey) cloudKeys.add(String(item.cloudKey).trim());
            try {
                const full = typeof store.get === 'function' ? store.get(item.id) : null;
                const pd = full?.projectData || full;
                const ck1 = String(pd?.cloudMeta?.cloudKey || '').trim();
                const ck2 = String(pd?.copiedFromCloudMeta?.cloudKey || '').trim();
                if (ck1) cloudKeys.add(ck1);
                if (ck2) cloudKeys.add(ck2);
                const prof = extractProjectLocalMatchProfile(pd);
                for (const fp of prof.sample_fingerprints) fingerprints.add(fp);
            } catch (_) {}
        }
        _cachedUserLiveProjectsCheck = { sig, ts: now, cloudKeys, fingerprints };
    } catch (_) {
        _cachedUserLiveProjectsCheck = { sig: '', ts: now, cloudKeys, fingerprints };
    }
    return _cachedUserLiveProjectsCheck;
}

function loadLocalCloudProjectsRegistry(options = {}) {
    const regPath = getCloudProjectsRegistryPath();
    const existing = settings.readJSON(regPath) || { version: 1, items: {} };
    const rawItems = (existing.items && typeof existing.items === 'object' && !Array.isArray(existing.items))
        ? existing.items
        : {};
    const nextItems = {};
    const outList = [];
    let pruned = false;
    const userLiveIdx = _getUserOwnedLiveProjectsIndex();

    for (const [k, entry] of Object.entries(rawItems)) {
        if (!entry || typeof entry !== 'object') {
            pruned = true;
            continue;
        }
        const jsonPath = String(entry.local_json_path || '').trim();
        if (!jsonPath || !fs.existsSync(jsonPath)) {
            pruned = true;
            continue;
        }
        let jsonSize = Number(entry.json_size_bytes || 0);
        try {
            jsonSize = fs.statSync(jsonPath).size || jsonSize;
        } catch (_) {}
        let resolvedEntryTitle = String(entry.title || '').trim();
        let parsedCachedObj = null;
        const needsProfile = !Array.isArray(entry.tab_names) || !Array.isArray(entry.sample_fingerprints);
        if (isGenericCloudProjectTitle(resolvedEntryTitle) || needsProfile) {
            try {
                parsedCachedObj = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
                if (isGenericCloudProjectTitle(resolvedEntryTitle)) {
                    const extractedTitle = extractMeaningfulTitleFromProjectJson(parsedCachedObj);
                    if (extractedTitle) {
                        resolvedEntryTitle = extractedTitle;
                        pruned = true;
                    }
                }
            } catch (_) {}
        }
        let tabNames = Array.isArray(entry.tab_names) ? entry.tab_names : [];
        let sampleFingerprints = Array.isArray(entry.sample_fingerprints) ? entry.sample_fingerprints : [];
        let totalTasks = Number(entry.total_tasks || 0);
        if (needsProfile && parsedCachedObj) {
            const prof = extractProjectLocalMatchProfile(parsedCachedObj);
            tabNames = prof.tab_names;
            sampleFingerprints = prof.sample_fingerprints;
            totalTasks = prof.total_tasks;
            pruned = true;
        }
        const entryKey = String(entry.key || k);
        let fpHits = 0;
        if (sampleFingerprints.length > 0 && userLiveIdx.fingerprints.size > 0) {
            for (const fp of sampleFingerprints) {
                if (userLiveIdx.fingerprints.has(fp)) fpHits++;
            }
        }
        const minHitsNeeded = totalTasks === 1 ? 1 : 2;
        const userHasInLiveProjects = Boolean(
            userLiveIdx.cloudKeys.has(entryKey)
            || (sampleFingerprints.length > 0 && fpHits >= Math.min(minHitsNeeded, sampleFingerprints.length))
        );
        const normalized = {
            ...entry,
            key: entryKey,
            title: resolvedEntryTitle || entry.title || '云端工程',
            json_size_bytes: jsonSize,
            tab_names: tabNames,
            sample_fingerprints: sampleFingerprints,
            total_tasks: totalTasks,
            user_has_in_live_projects: userHasInLiveProjects,
        };
        if (options.include_project_data === true) {
            try {
                normalized.projectData = parsedCachedObj || JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
            } catch (_) {}
        }
        nextItems[normalized.key] = normalized;
        outList.push(normalized);
    }

    if (pruned) {
        try {
            settings.writeJSON(regPath, { version: 1, items: nextItems });
        } catch (_) {}
    }

    outList.sort((a, b) => {
        const dc = String(b.date || '').localeCompare(String(a.date || ''));
        if (dc !== 0) return dc;
        return String(b.synced_at || '').localeCompare(String(a.synced_at || ''));
    });

    const projectsDir = getCloudProjectsCacheDir();
    const materialRoot = getCloudMaterialRootDir();
    const jsonBytes = _sumDirSizeBytes(projectsDir);
    const totalBytes = _sumDirSizeBytes(materialRoot);
    const mediaBytes = Math.max(0, totalBytes - jsonBytes);

    return {
        ok: true,
        items: outList,
        by_key: nextItems,
        cache_root: materialRoot,
        projects_dir: projectsDir,
        json_bytes: jsonBytes,
        media_bytes: mediaBytes,
        total_bytes: totalBytes,
    };
}

function _collectCandidateDriveFolderUrls(...rawUrls) {
    const out = [];
    const seenIds = new Set();
    for (const raw of rawUrls) {
        const clean = String(raw || '').trim();
        if (!clean) continue;
        const fid = extractGoogleDriveFolderId(clean);
        if (!fid || seenIds.has(fid)) continue;
        seenIds.add(fid);
        out.push(clean);
    }
    return out;
}

function _buildLocalCloudIsolatedSpecs(entry, fallbackCacheRoot) {
    const isolatedSpecs = [];
    const seenDirs = new Set();
    const pushDir = (dir, opts = {}) => {
        const clean = String(dir || '').trim();
        if (!clean || seenDirs.has(clean) || !fs.existsSync(clean)) return;
        seenDirs.add(clean);
        isolatedSpecs.push({ dir: clean, allowBasename: opts.allowBasename !== false, minSuffixDepth: opts.minSuffixDepth || 2, maxDepth: opts.maxDepth || 7 });
    };
    pushDir(entry?.media_cache_dir, { allowBasename: true, minSuffixDepth: 2 });
    if (Array.isArray(entry?.fallback_media_dirs)) {
        for (const fdir of entry.fallback_media_dirs) {
            pushDir(fdir, { allowBasename: true, minSuffixDepth: 2 });
        }
    }
    pushDir(fallbackCacheRoot, { allowBasename: false, minSuffixDepth: 4 });
    return isolatedSpecs;
}

function readLocalCloudProject(input = {}) {
    const reg = loadLocalCloudProjectsRegistry({ include_project_data: false });
    const directKey = input.key ? String(input.key).trim() : '';
    const computedKey = computeCloudProjectKey(input.url || input);
    let entry = (directKey && reg.by_key[directKey]) || reg.by_key[computedKey];
    if (!entry && input.url) {
        const normUrl = String(input.url).trim();
        entry = reg.items.find(it => it.url === normUrl || it.resolved_url === normUrl) || null;
    }
    if (!entry || !entry.local_json_path || !fs.existsSync(entry.local_json_path)) {
        throw new Error('该云端工程尚未下载到本地缓存，请先点击「⬇️ 下载到本地」');
    }
    if (input.mark_opened !== false && !entry.user_opened_at) {
        try {
            const regPath = getCloudProjectsRegistryPath();
            const existing = settings.readJSON(regPath) || { version: 1, items: {} };
            if (existing.items && existing.items[entry.key]) {
                const openedIso = new Date().toISOString();
                existing.items[entry.key].user_opened_at = openedIso;
                settings.writeJSON(regPath, existing);
                entry.user_opened_at = openedIso;
            }
        } catch (_) {}
    }
    const raw = JSON.parse(fs.readFileSync(entry.local_json_path, 'utf8'));
    const cfg = loadCloudHubSettings();
    const localMaterialRoot = String(input.local_material_root ?? cfg.local_material_root ?? '').trim();
    const isolatedSpecs = _buildLocalCloudIsolatedSpecs(entry, getCloudMaterialRootDir());
    const relinkStats = relinkProjectMediaPaths(raw, localMaterialRoot, isolatedSpecs);
    return {
        ok: true,
        entry,
        project: raw,
        projectData: raw,
        relinkStats,
        relink_stats: relinkStats,
    };
}

async function _downloadMediaFromCandidateFolders(projectData, candidateFolders = [], options = {}) {
    const initialStats = options.initialRelinkStats || { relinkedCount: 0, missingCount: 0, checkedCount: 0, fixed: 0, missing: 0 };
    let relinkStats = { ...initialStats };
    let downloadedMediaCount = 0;
    let cachedMediaCount = 0;
    let failedMediaCount = 0;
    let primaryMediaCacheDir = String(options.primaryMediaCacheDir || '').trim();
    const extraCacheDirs = Array.isArray(options.extraCacheDirs) ? [...options.extraCacheDirs] : [];

    for (const folderUrl of candidateFolders) {
        if (options.stopWhenCollectEmpty) {
            if (collectProjectMissingMediaPaths(projectData).length === 0) break;
        } else if (relinkStats.missing <= 0) {
            break;
        }
        try {
            const mediaRes = await downloadMissingCloudDriveMedia(projectData, folderUrl, {
                localMaterialRoot: options.localMaterialRoot || '',
                headers: options.headers || {},
            });
            downloadedMediaCount += mediaRes.downloaded || 0;
            cachedMediaCount += mediaRes.cached || 0;
            failedMediaCount += mediaRes.failed || 0;
            if (mediaRes.cacheDir) {
                if (!primaryMediaCacheDir) primaryMediaCacheDir = mediaRes.cacheDir;
                else if (mediaRes.cacheDir !== primaryMediaCacheDir && !extraCacheDirs.includes(mediaRes.cacheDir)) {
                    extraCacheDirs.push(mediaRes.cacheDir);
                }
            }
            if (mediaRes.relinkStats) {
                relinkStats = {
                    ...mediaRes.relinkStats,
                    fixed: Math.max(relinkStats.fixed || 0, mediaRes.relinkStats.fixed || 0),
                    relinkedCount: Math.max(relinkStats.relinkedCount || 0, mediaRes.relinkStats.relinkedCount || 0),
                };
            }
        } catch (err) {
            console.warn(options.warnLabel || '[CloudHub] 自动下载云端关联素材失败:', err?.message || err);
        }
    }

    return {
        relinkStats,
        downloadedMediaCount,
        cachedMediaCount,
        failedMediaCount,
        primaryMediaCacheDir,
        extraCacheDirs,
    };
}

/**
 * Reads a cached cloud project AND automatically hydrates any missing audio/media
 * from Google Drive (or relinks restored _cloudAudioMissing paths) when opened via UI.
 */
async function readLocalCloudProjectAsync(input = {}) {
    const localRes = readLocalCloudProject(input);
    const entry = localRes.entry;
    let projectData = localRes.projectData;
    let relinkStats = localRes.relinkStats || { relinkedCount: 0, missingCount: 0, checkedCount: 0, fixed: 0, missing: 0 };

    const cfg = loadCloudHubSettings();
    const localMaterialRoot = String(input.local_material_root ?? cfg.local_material_root ?? '').trim();
    const missingPathsBefore = collectProjectMissingMediaPaths(projectData);
    const hasMissingFlag = Boolean(
        relinkStats.missing > 0
        || missingPathsBefore.length > 0
        || Number(entry?.missing_media || 0) > 0
        || Number(entry?.missing_audio_tasks || 0) > 0
        || Number(entry?.media_failed || 0) > 0
    );

    if (!hasMissingFlag || input.skip_media_download) {
        return localRes;
    }

    const matchedDaily = (cfg.daily_projects || []).find(p =>
        p && (p.url === entry.url || p.url === entry.resolved_url || extractGoogleDriveFileId(p.url) === extractGoogleDriveFileId(entry.resolved_url || entry.url))
    );
    const candidateFolders = _collectCandidateDriveFolderUrls(
        input.parent_folder_url,
        entry.parent_folder_url,
        matchedDaily?.parent_folder_url,
        input.fallback_folder_url,
        cfg.single_google_drive_url,
        cfg.local_pinned_drive_url
    );

    const hubHeaders = buildHubHeaders(cfg.access_token);
    let downloadedMediaCount = 0;
    let cachedMediaCount = 0;
    let failedMediaCount = 0;
    let primaryMediaCacheDir = entry.media_cache_dir || '';
    let extraCacheDirs = Array.isArray(entry.fallback_media_dirs) ? [...entry.fallback_media_dirs] : [];

    // Legacy stripped cache recovery: older cache stripped audioPath without saving _cloudAudioMissing/_cloudPrunedVoiceClips.
    const tabs = Array.isArray(projectData.tabs)
        ? projectData.tabs
        : (Array.isArray(projectData.tasks) ? [{ tasks: projectData.tasks }] : []);
    const hasUnrecoverableLegacyAudioLoss = missingPathsBefore.length === 0
        && (Number(entry?.missing_audio_tasks || 0) > 0 || Number(entry?.missing_media || 0) > 0)
        && tabs.some(tab => (tab?.tasks || []).some(t => t && !t.audioPath && !t.voicePath && !t._cloudAudioMissing))
        && Boolean(entry.resolved_url || entry.url);

    if (hasUnrecoverableLegacyAudioLoss && !input.skip_remote_fallback) {
        try {
            const redownloaded = await downloadCloudProject({
                key: entry.key,
                url: entry.resolved_url || entry.url,
                parent_folder_url: candidateFolders[0] || '',
                fallback_folder_url: candidateFolders[1] || '',
                title: entry.title || '',
                date: entry.date || '',
                remote_modified: entry.remote_modified || '',
                local_material_root: localMaterialRoot,
                persist_local: true,
                force_reset: false,
            });
            return {
                ok: true,
                entry: redownloaded.registry_entry || entry,
                project: redownloaded.project,
                projectData: redownloaded.projectData,
                relinkStats: redownloaded.relinkStats,
                relink_stats: redownloaded.relinkStats,
            };
        } catch (err) {
            console.warn('[CloudHub] 旧版静音缓存自动重拉取失败:', err?.message || err);
        }
    }

    if (missingPathsBefore.length > 0 && candidateFolders.length > 0) {
        const dlFoldersRes = await _downloadMediaFromCandidateFolders(projectData, candidateFolders, {
            initialRelinkStats: relinkStats,
            primaryMediaCacheDir,
            extraCacheDirs,
            localMaterialRoot,
            headers: hubHeaders,
            stopWhenCollectEmpty: true,
            warnLabel: '[CloudHub] 本地缓存打开时补齐云端素材失败:',
        });
        relinkStats = dlFoldersRes.relinkStats;
        downloadedMediaCount = dlFoldersRes.downloadedMediaCount;
        cachedMediaCount = dlFoldersRes.cachedMediaCount;
        failedMediaCount = dlFoldersRes.failedMediaCount;
        primaryMediaCacheDir = dlFoldersRes.primaryMediaCacheDir;
        extraCacheDirs = dlFoldersRes.extraCacheDirs;
    }

    const finalIsolatedSpecs = _buildLocalCloudIsolatedSpecs(
        { media_cache_dir: primaryMediaCacheDir, fallback_media_dirs: extraCacheDirs },
        getCloudMaterialRootDir()
    );
    const finalRelink = relinkProjectMediaPaths(projectData, localMaterialRoot, finalIsolatedSpecs);
    relinkStats = {
        ...finalRelink,
        fixed: Math.max(relinkStats.fixed || 0, finalRelink.fixed || 0),
        relinkedCount: Math.max(relinkStats.relinkedCount || 0, finalRelink.relinkedCount || 0),
        downloaded: downloadedMediaCount,
        cached: cachedMediaCount,
        media_failed: failedMediaCount,
        ...(primaryMediaCacheDir ? { media_cache_dir: primaryMediaCacheDir } : {}),
    };
    const audioSanity = sanitizeProjectBrokenAudioStates(projectData);
    relinkStats.missing_audio_tasks = audioSanity.missingAudioTasks || 0;

    let updatedEntry = entry;
    if (downloadedMediaCount > 0 || finalRelink.fixed > 0 || relinkStats.fixed > 0 || Number(entry.missing_media || 0) !== Number(relinkStats.missing || 0) || Number(entry.missing_audio_tasks || 0) !== Number(relinkStats.missing_audio_tasks || 0)) {
        try {
            updatedEntry = persistLocalCloudProjectEntry({
                key: entry.key,
                url: entry.url,
                resolvedUrl: entry.resolved_url,
                parentFolderUrl: candidateFolders[0] || entry.parent_folder_url || '',
                date: entry.date,
                title: entry.title,
                projectData,
                mediaCacheDir: primaryMediaCacheDir,
                fallbackMediaDirs: extraCacheDirs,
                relinkStats,
                downloadedMediaCount: (Number(entry.downloaded_media || 0) + downloadedMediaCount),
                remoteModified: entry.remote_modified,
                contentHash: entry.content_hash,
                localMaterialRootUsed: localMaterialRoot,
                forceReset: false,
                markUserOpened: input.mark_opened !== false,
            });
        } catch (err) {
            console.warn('[CloudHub] 更新已补全素材的本地缓存失败:', err?.message || err);
        }
    }

    return {
        ok: true,
        entry: updatedEntry,
        project: projectData,
        projectData,
        relinkStats,
        relink_stats: relinkStats,
    };
}

function clearLocalCloudProjectCache(input = {}) {
    const regPath = getCloudProjectsRegistryPath();
    const existing = settings.readJSON(regPath) || { version: 1, items: {} };
    const items = (existing.items && typeof existing.items === 'object' && !Array.isArray(existing.items))
        ? { ...existing.items }
        : {};
    const projectsDir = getCloudProjectsCacheDir();
    const materialRoot = getCloudMaterialRootDir();
    const deleteMedia = input.delete_media !== false;

    let clearedCount = 0;
    let deletedMediaDirs = 0;

    if (input.clear_all) {
        try {
            for (const f of fs.readdirSync(projectsDir)) {
                const target = path.join(projectsDir, f);
                if (_isStrictlyInsideDir(target, projectsDir)) {
                    fs.rmSync(target, { recursive: true, force: true });
                    clearedCount++;
                }
            }
        } catch (_) {}
        settings.writeJSON(regPath, { version: 1, items: {} });
        if (deleteMedia) {
            try {
                for (const d of fs.readdirSync(materialRoot)) {
                    if (d === 'projects') continue;
                    const target = path.join(materialRoot, d);
                    if (_isStrictlyInsideDir(target, materialRoot)) {
                        fs.rmSync(target, { recursive: true, force: true });
                        deletedMediaDirs++;
                    }
                }
            } catch (_) {}
        }
        return {
            ok: true,
            cleared_count: Math.max(clearedCount, Object.keys(items).length),
            deleted_media_dirs: deletedMediaDirs,
            registry: loadLocalCloudProjectsRegistry(),
        };
    }

    const directKey = input.key ? String(input.key).trim() : '';
    const computedKey = computeCloudProjectKey(input.url || input);
    let targetKey = (directKey && items[directKey]) ? directKey : (items[computedKey] ? computedKey : '');
    if (!targetKey && input.url) {
        const normUrl = String(input.url).trim();
        const found = Object.values(items).find(it => it && (it.url === normUrl || it.resolved_url === normUrl));
        if (found) targetKey = found.key;
    }

    const entry = targetKey ? items[targetKey] : null;
    if (entry) {
        if (entry.local_json_path && _isStrictlyInsideDir(entry.local_json_path, projectsDir) && fs.existsSync(entry.local_json_path)) {
            try {
                fs.rmSync(entry.local_json_path, { force: true });
                clearedCount++;
            } catch (_) {}
        }
        const mediaDir = String(entry.media_cache_dir || '').trim();
        delete items[targetKey];
        settings.writeJSON(regPath, { version: 1, items });

        if (deleteMedia && mediaDir && _isStrictlyInsideDir(mediaDir, materialRoot) && path.basename(mediaDir) !== 'projects') {
            const stillReferenced = Object.values(items).some(other =>
                other && String(other.media_cache_dir || '').trim() === mediaDir
            );
            if (!stillReferenced && fs.existsSync(mediaDir)) {
                try {
                    fs.rmSync(mediaDir, { recursive: true, force: true });
                    deletedMediaDirs++;
                } catch (_) {}
            }
        }
    }

    return {
        ok: true,
        cleared_count: clearedCount,
        deleted_media_dirs: deletedMediaDirs,
        registry: loadLocalCloudProjectsRegistry(),
    };
}

const _asyncMediaRmQueue = [];
let _asyncMediaRmRunning = false;
function _enqueueAsyncMediaDirDeletion(dirPath) {
    if (!dirPath) return;
    if (_asyncMediaRmQueue.includes(dirPath)) return;
    _asyncMediaRmQueue.push(dirPath);
    if (_asyncMediaRmRunning) return;
    _asyncMediaRmRunning = true;
    setImmediate(async () => {
        try {
            while (_asyncMediaRmQueue.length > 0) {
                const target = _asyncMediaRmQueue.shift();
                if (!target) continue;
                try {
                    await fs.promises.rm(target, { recursive: true, force: true, maxRetries: 2, retryDelay: 120 });
                } catch (_) {}
                await new Promise(resolve => setImmediate(resolve));
            }
        } finally {
            _asyncMediaRmRunning = false;
        }
    });
}

async function _sumDirSizeBytesAsync(dirPath, depth = 0, deadlineAt = 0) {
    if (!dirPath || depth > 6) return 0;
    if (deadlineAt && Date.now() > deadlineAt) return 0;
    let total = 0;
    try {
        const entries = await fs.promises.readdir(dirPath, { withFileTypes: true });
        for (let i = 0; i < entries.length; i++) {
            if (deadlineAt && Date.now() > deadlineAt) break;
            const ent = entries[i];
            const full = path.join(dirPath, ent.name);
            try {
                if (ent.isSymbolicLink()) continue;
                if (ent.isDirectory()) {
                    total += await _sumDirSizeBytesAsync(full, depth + 1, deadlineAt);
                } else if (ent.isFile()) {
                    const st = await fs.promises.stat(full);
                    total += st.size || 0;
                }
            } catch (_) {}
            if ((i & 15) === 15) {
                await new Promise(resolve => setImmediate(resolve));
            }
        }
    } catch (_) {}
    return total;
}

/**
 * Non-blocking async version of `pruneArchivedOrRemovedLocalCloudCaches`.
 * Never blocks Electron's main thread with synchronous recursive `rmSync`/`readdirSync`:
 * updates registry once, deletes JSON files via `fs.promises.rm`, removes unreferenced
 * media folders in a background libuv queue, and prunes cloud library entries asynchronously.
 */
async function pruneArchivedOrRemovedLocalCloudCachesAsync({
    scannedRootIds = new Set(),
    activeProjects = [],
    ignoreKeywords = [],
    awaitMediaDelete = false,
} = {}) {
    const rootSet = scannedRootIds instanceof Set
        ? scannedRootIds
        : new Set(Array.isArray(scannedRootIds) ? scannedRootIds.filter(Boolean).map(String) : []);
    const regPath = getCloudProjectsRegistryPath();
    const existing = settings.readJSON(regPath) || { version: 1, items: {} };
    const rawItems = (existing.items && typeof existing.items === 'object' && !Array.isArray(existing.items))
        ? existing.items
        : {};
    const entriesList = Object.entries(rawItems);
    if (entriesList.length === 0) {
        return { count: 0, freed_bytes: 0, entries: [], live_removed: 0, folders_removed: 0 };
    }

    const activeKeys = new Set();
    const activeUrls = new Set();
    const activeFileIds = new Set();
    for (const p of (Array.isArray(activeProjects) ? activeProjects : [])) {
        if (!p) continue;
        const u = String(p.url || p.drive_url || '').trim();
        if (u) {
            activeUrls.add(u);
            const k = computeCloudProjectKey(u);
            if (k) activeKeys.add(k);
            const fid = extractGoogleDriveFileId(u) || extractGoogleDriveFolderId(u);
            if (fid) activeFileIds.add(fid);
        }
        if (p.key) activeKeys.add(String(p.key).trim());
    }

    const materialRoot = getCloudMaterialRootDir();
    const toPrune = [];
    const prunedRegKeys = new Set();
    for (const [k, entry] of entriesList) {
        if (!entry || typeof entry !== 'object') continue;
        const entryKey = String(entry.key || k).trim();
        const entryUrl = String(entry.url || '').trim();
        const entryResolvedUrl = String(entry.resolved_url || '').trim();
        const entryFileId = extractGoogleDriveFileId(entryUrl || entryResolvedUrl) || extractGoogleDriveFolderId(entryUrl || entryResolvedUrl);

        if (
            activeKeys.has(entryKey) ||
            (entryUrl && activeUrls.has(entryUrl)) ||
            (entryResolvedUrl && activeUrls.has(entryResolvedUrl)) ||
            (entryFileId && activeFileIds.has(entryFileId))
        ) {
            continue;
        }

        const isExplicitlyIgnored = _entryMatchesIgnoredFolder(entry, ignoreKeywords);
        const entryRootId = String(entry.discovery_root_id || '').trim();
        const parentFolderId = extractGoogleDriveFolderId(entry.parent_folder_url || '');
        const belongsToScannedRoot = Boolean(
            (entryRootId && rootSet.has(entryRootId)) ||
            (parentFolderId && rootSet.has(parentFolderId))
        );
        if (!isExplicitlyIgnored && !belongsToScannedRoot) continue;

        prunedRegKeys.add(k);
        toPrune.push({
            regKey: k,
            key: entryKey,
            cloudKey: entryKey,
            title: String(entry.title || '云端工程'),
            date: String(entry.date || ''),
            url: entryUrl || entryResolvedUrl,
            resolved_url: entryResolvedUrl,
            local_json_path: String(entry.local_json_path || '').trim(),
            media_cache_dir: String(entry.media_cache_dir || '').trim(),
            freed_bytes: Number(entry.json_size_bytes || 0),
        });
    }

    if (toPrune.length === 0) {
        return { count: 0, freed_bytes: 0, entries: [], live_removed: 0, folders_removed: 0 };
    }

    // 1. Batch-update registry ONCE instead of rewriting on every pruned item
    const nextItems = {};
    const remainingMediaDirs = new Set();
    for (const [k, entry] of entriesList) {
        if (prunedRegKeys.has(k)) continue;
        nextItems[k] = entry;
        const md = String(entry?.media_cache_dir || '').trim();
        if (md) remainingMediaDirs.add(md);
    }
    try {
        settings.writeJSON(regPath, { version: 1, items: nextItems });
    } catch (_) {}

    // 2. Delete cached JSON files asynchronously & queue unreferenced media dirs off main thread
    const dirsToDelete = new Set();
    let totalFreed = 0;
    const sizeDeadline = Date.now() + 250; // hard cap so estimation never stalls startup
    for (const item of toPrune) {
        if (item.local_json_path) {
            try { await fs.promises.rm(item.local_json_path, { force: true }); } catch (_) {}
        }
        const mediaDir = item.media_cache_dir;
        if (
            mediaDir
            && !remainingMediaDirs.has(mediaDir)
            && !dirsToDelete.has(mediaDir)
            && _isStrictlyInsideDir(mediaDir, materialRoot)
            && path.basename(mediaDir) !== 'projects'
        ) {
            dirsToDelete.add(mediaDir);
            if (Date.now() <= sizeDeadline) {
                const mediaBytes = await _sumDirSizeBytesAsync(mediaDir, 0, sizeDeadline);
                item.freed_bytes += mediaBytes;
            }
        }
        totalFreed += Number(item.freed_bytes || 0);
    }

    for (const dirPath of dirsToDelete) {
        if (awaitMediaDelete) {
            try { await fs.promises.rm(dirPath, { recursive: true, force: true, maxRetries: 2, retryDelay: 80 }); } catch (_) {}
        } else {
            _enqueueAsyncMediaDirDeletion(dirPath);
        }
    }

    // 3. Prune matching synced entries inside 「☁️ 云端同步工程」 asynchronously
    let liveRemoved = 0;
    let foldersRemoved = 0;
    try {
        const templatesService = require('./templates');
        if (typeof templatesService.pruneCloudLibraryItemsByCloudMetaAsync === 'function') {
            const libRes = await templatesService.pruneCloudLibraryItemsByCloudMetaAsync(toPrune);
            liveRemoved = Number(libRes?.removedItems || 0);
            foldersRemoved = Number(libRes?.removedFolders || 0);
        } else if (typeof templatesService.pruneCloudLibraryItemsByCloudMeta === 'function') {
            const libRes = templatesService.pruneCloudLibraryItemsByCloudMeta(toPrune);
            liveRemoved = Number(libRes?.removedItems || 0);
            foldersRemoved = Number(libRes?.removedFolders || 0);
        }
    } catch (_) {}

    return {
        count: toPrune.length,
        freed_bytes: totalFreed,
        entries: toPrune.map(({ regKey, local_json_path, media_cache_dir, ...pub }) => pub),
        live_removed: liveRemoved,
        folders_removed: foldersRemoved,
    };
}

/**
 * Automatically deletes local cached cloud projects (JSON + unreferenced media cache dirs +
 * synced copies inside 「☁️ 云端同步工程」) when a cloud folder sync succeeds and detects that
 * previously downloaded projects were moved into 「历史记录 / 归档」 or removed from the active cloud folder.
 * Guarded strictly by `scannedRootIds` so transient offline/network failures NEVER delete local caches.
 */
function pruneArchivedOrRemovedLocalCloudCaches({
    scannedRootIds = new Set(),
    activeProjects = [],
    ignoreKeywords = [],
} = {}) {
    const rootSet = scannedRootIds instanceof Set
        ? scannedRootIds
        : new Set(Array.isArray(scannedRootIds) ? scannedRootIds.filter(Boolean).map(String) : []);
    const regPath = getCloudProjectsRegistryPath();
    const existing = settings.readJSON(regPath) || { version: 1, items: {} };
    const rawItems = (existing.items && typeof existing.items === 'object' && !Array.isArray(existing.items))
        ? existing.items
        : {};
    const entriesList = Object.entries(rawItems);
    if (entriesList.length === 0) {
        return { count: 0, freed_bytes: 0, entries: [], live_removed: 0, folders_removed: 0 };
    }

    const activeKeys = new Set();
    const activeUrls = new Set();
    const activeFileIds = new Set();
    for (const p of (Array.isArray(activeProjects) ? activeProjects : [])) {
        if (!p) continue;
        const u = String(p.url || p.drive_url || '').trim();
        if (u) {
            activeUrls.add(u);
            const k = computeCloudProjectKey(u);
            if (k) activeKeys.add(k);
            const fid = extractGoogleDriveFileId(u) || extractGoogleDriveFolderId(u);
            if (fid) activeFileIds.add(fid);
        }
        if (p.key) activeKeys.add(String(p.key).trim());
    }

    const materialRoot = getCloudMaterialRootDir();
    const toPrune = [];
    for (const [k, entry] of entriesList) {
        if (!entry || typeof entry !== 'object') continue;
        const entryKey = String(entry.key || k).trim();
        const entryUrl = String(entry.url || '').trim();
        const entryResolvedUrl = String(entry.resolved_url || '').trim();
        const entryFileId = extractGoogleDriveFileId(entryUrl || entryResolvedUrl) || extractGoogleDriveFolderId(entryUrl || entryResolvedUrl);

        if (
            activeKeys.has(entryKey) ||
            (entryUrl && activeUrls.has(entryUrl)) ||
            (entryResolvedUrl && activeUrls.has(entryResolvedUrl)) ||
            (entryFileId && activeFileIds.has(entryFileId))
        ) {
            continue;
        }

        const isExplicitlyIgnored = _entryMatchesIgnoredFolder(entry, ignoreKeywords);
        const entryRootId = String(entry.discovery_root_id || '').trim();
        const parentFolderId = extractGoogleDriveFolderId(entry.parent_folder_url || '');
        const belongsToScannedRoot = Boolean(
            (entryRootId && rootSet.has(entryRootId)) ||
            (parentFolderId && rootSet.has(parentFolderId))
        );
        if (!isExplicitlyIgnored && !belongsToScannedRoot) continue;

        let estBytes = Number(entry.json_size_bytes || 0);
        const mediaDir = String(entry.media_cache_dir || '').trim();
        if (mediaDir && _isStrictlyInsideDir(mediaDir, materialRoot) && path.basename(mediaDir) !== 'projects' && fs.existsSync(mediaDir)) {
            const stillReferencedByActive = entriesList.some(([ok, oe]) =>
                ok !== k && oe && String(oe.media_cache_dir || '').trim() === mediaDir && !toPrune.some(p => p.key === String(oe.key || ok).trim())
            );
            if (!stillReferencedByActive) {
                estBytes += _sumDirSizeBytes(mediaDir);
            }
        }
        toPrune.push({
            key: entryKey,
            cloudKey: entryKey,
            title: String(entry.title || '云端工程'),
            date: String(entry.date || ''),
            url: entryUrl || entryResolvedUrl,
            resolved_url: entryResolvedUrl,
            freed_bytes: estBytes,
        });
    }

    if (toPrune.length === 0) {
        return { count: 0, freed_bytes: 0, entries: [], live_removed: 0, folders_removed: 0 };
    }

    let totalFreed = 0;
    for (const item of toPrune) {
        try {
            clearLocalCloudProjectCache({ key: item.key, url: item.url, delete_media: true });
            totalFreed += Number(item.freed_bytes || 0);
        } catch (_) {}
    }

    let liveRemoved = 0;
    let foldersRemoved = 0;
    try {
        const templatesService = require('./templates');
        if (typeof templatesService.pruneCloudLibraryItemsByCloudMeta === 'function') {
            const libRes = templatesService.pruneCloudLibraryItemsByCloudMeta(toPrune);
            liveRemoved = Number(libRes?.removedItems || 0);
            foldersRemoved = Number(libRes?.removedFolders || 0);
        }
    } catch (_) {}

    return {
        count: toPrune.length,
        freed_bytes: totalFreed,
        entries: toPrune,
        live_removed: liveRemoved,
        folders_removed: foldersRemoved,
    };
}

/**
 * Recursively indexes media files by normalized path suffixes and lowercase basename inside
 * localMaterialRoot or extra root specs for automatic cross-machine path relinking.
 */
function buildLocalMaterialIndex(rootOrSpecs, maxDepth = 7) {
    const byBasename = new Map();
    const bySuffix = new Map();
    const ambiguousBasenames = new Set();
    const ambiguousSuffixes = new Set();
    const specs = (Array.isArray(rootOrSpecs) ? rootOrSpecs : [rootOrSpecs])
        .map(s => (typeof s === 'string' ? { dir: s, allowBasename: true, minSuffixDepth: 2, maxDepth } : s))
        .filter(s => s && typeof s.dir === 'string' && s.dir.trim() && fs.existsSync(s.dir));
    if (!specs.length) return { byBasename, bySuffix, ambiguousBasenames, ambiguousSuffixes };

    const normFileKey = (p) => path.resolve(p).replace(/\\/g, '/').toLowerCase();

    const walk = (dir, depth, spec) => {
        const limit = Number.isFinite(spec.maxDepth) ? spec.maxDepth : maxDepth;
        if (depth > limit) return;
        let entries = [];
        try {
            entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch (_) {
            return;
        }
        for (const entry of entries) {
            if (!entry || entry.name.startsWith('.')) continue;
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                walk(full, depth + 1, spec);
            } else if (entry.isFile()) {
                const key = entry.name.toLowerCase();
                const fullKey = normFileKey(full);
                if (spec.allowBasename !== false) {
                    if (!byBasename.has(key)) {
                        byBasename.set(key, full);
                    } else if (normFileKey(byBasename.get(key)) !== fullKey) {
                        ambiguousBasenames.add(key);
                    }
                }
                const parts = full.replace(/\\/g, '/').toLowerCase().split('/').filter(Boolean);
                const minDepth = spec.minSuffixDepth || 2;
                for (const depthCount of [6, 5, 4, 3, 2]) {
                    if (depthCount < minDepth || parts.length < depthCount) continue;
                    const suffix = parts.slice(-depthCount).join('/');
                    if (!bySuffix.has(suffix)) {
                        bySuffix.set(suffix, full);
                    } else if (normFileKey(bySuffix.get(suffix)) !== fullKey) {
                        ambiguousSuffixes.add(suffix);
                    }
                }
            }
        }
    };
    for (const spec of specs) walk(spec.dir, 0, spec);
    return { byBasename, bySuffix, ambiguousBasenames, ambiguousSuffixes };
}

function _visitProjectMediaPaths(projectData, visitor) {
    if (!projectData || typeof projectData !== 'object' || typeof visitor !== 'function') return;

    const visitPipeKey = (keyStr, assign) => {
        if (!keyStr || typeof keyStr !== 'string' || keyStr === '[]') return;
        let changed = false;
        const next = keyStr.split(';').map((seg) => {
            const pipeIdx = seg.indexOf('|');
            if (pipeIdx <= 0) return seg;
            const segPath = seg.slice(0, pipeIdx);
            if (!/[\\/]/.test(segPath)) return seg;
            const replaced = visitor(segPath);
            if (replaced !== segPath) changed = true;
            return `${replaced}${seg.slice(pipeIdx)}`;
        }).join(';');
        if (changed) assign(next);
    };
    const visitWatermarks = (wms) => {
        if (!Array.isArray(wms)) return;
        for (const wm of wms) {
            if (wm && typeof wm === 'object' && wm.imagePath) {
                wm.imagePath = visitor(wm.imagePath);
            }
        }
    };

    visitWatermarks(projectData.watermarks);

    const tabs = Array.isArray(projectData.tabs)
        ? projectData.tabs
        : (Array.isArray(projectData.tasks) ? [{ id: 'tab_1', name: '云端工程', tasks: projectData.tasks }] : []);

    for (const tab of tabs) {
        for (const task of (tab?.tasks || [])) {
            if (!task || typeof task !== 'object') continue;
            for (const field of ['bgPath', 'videoPath', 'audioPath', 'voicePath', 'voice_path', 'audio_path', 'ambientAudioPath', 'srtPath', 'txtPath', 'pipPath', 'hookFile', 'contentVideoPath', 'bgmPath', 'bgm_path', 'narrationPath', 'ttsAudioPath']) {
                if (task[field]) task[field] = visitor(task[field]);
            }
            if (task.cover && task.cover.bgPath) {
                task.cover.bgPath = visitor(task.cover.bgPath);
            }
            for (const arrField of ['bgPaths', 'bgClipPool', 'bgmClipPool']) {
                if (Array.isArray(task[arrField])) {
                    task[arrField] = task[arrField].map(p => visitor(p));
                }
            }
            if (Array.isArray(task.insertClips)) {
                task.insertClips = task.insertClips.map((clip) => {
                    if (typeof clip === 'string') return visitor(clip);
                    if (clip && typeof clip === 'object') {
                        for (const k of ['path', 'filePath', 'src', 'url']) {
                            if (typeof clip[k] === 'string' && clip[k]) clip[k] = visitor(clip[k]);
                        }
                    }
                    return clip;
                });
            }
            if (task.introMedia) {
                if (typeof task.introMedia === 'string') {
                    task.introMedia = visitor(task.introMedia);
                } else if (typeof task.introMedia === 'object') {
                    for (const k of ['path', 'filePath', 'bgPath', 'url']) {
                        if (typeof task.introMedia[k] === 'string' && task.introMedia[k]) {
                            task.introMedia[k] = visitor(task.introMedia[k]);
                        }
                    }
                }
            }
            if (Array.isArray(task.overlays)) {
                for (const ov of task.overlays) {
                    if (!ov || typeof ov !== 'object') continue;
                    if (['image', 'video', 'sticker', 'decor', 'intro_countdown'].includes(ov.type) || ov.is_intro_countdown) {
                        for (const k of ['content', 'path', 'src', 'videoPath', 'imagePath', 'intro_audio_path', 'audio_path']) {
                            if (typeof ov[k] === 'string' && ov[k]) ov[k] = visitor(ov[k]);
                        }
                    }
                    if (ov.is_phone_cta && ov.cta_image_src) {
                        ov.cta_image_src = visitor(ov.cta_image_src);
                    }
                }
            }
            const visitTimelineObj = (tl) => {
                if (!tl || typeof tl !== 'object') return;
                if (tl.sources && typeof tl.sources === 'object') {
                    for (const srcObj of Object.values(tl.sources)) {
                        if (srcObj && typeof srcObj === 'object' && srcObj.path) {
                            srcObj.path = visitor(srcObj.path);
                        }
                    }
                }
                if (tl.backgroundSegmentKey) {
                    visitPipeKey(tl.backgroundSegmentKey, (v) => { tl.backgroundSegmentKey = v; });
                }
                if (tl.insertClipKey) {
                    visitPipeKey(tl.insertClipKey, (v) => { tl.insertClipKey = v; });
                }
            };
            visitTimelineObj(task.timeline);
            if (task.renderPlan && typeof task.renderPlan === 'object') {
                visitTimelineObj(task.renderPlan.timeline);
            }
            visitWatermarks(task.watermarks);
        }
    }
}

function _unwrapLocalMediaPath(origPath) {
    const str = String(origPath || '');
    if (/^local-media:\/\//i.test(str)) {
        let p = str.slice('local-media://'.length).split('?')[0].split('#')[0];
        if (/^\/[A-Za-z]:/.test(p)) p = p.slice(1);
        try { p = decodeURIComponent(p); } catch (_) {}
        return { prefix: 'local-media://', rawPath: p };
    }
    return { prefix: '', rawPath: str };
}

function collectProjectMissingMediaPaths(projectData) {
    const missing = [];
    const seen = new Set();
    const trackPath = (origPath) => {
        if (!origPath || typeof origPath !== 'string' || /^(data|blob|https?):/i.test(origPath)) return origPath;
        const { rawPath } = _unwrapLocalMediaPath(origPath);
        if (!rawPath || (!/[\\/]/.test(rawPath) && !/\.[a-z0-9]{2,6}$/i.test(rawPath))) return origPath;
        const isPresentValid = fs.existsSync(rawPath) && isValidBinaryMediaFile(rawPath);
        if (!isPresentValid && !seen.has(rawPath)) {
            seen.add(rawPath);
            missing.push(rawPath);
        }
        return origPath;
    };
    _visitProjectMediaPaths(projectData, trackPath);
    const tabs = Array.isArray(projectData?.tabs)
        ? projectData.tabs
        : (Array.isArray(projectData?.tasks) ? [{ tasks: projectData.tasks }] : []);
    for (const tab of tabs) {
        for (const task of (tab?.tasks || [])) {
            if (!task || typeof task !== 'object') continue;
            if (!task.audioPath && typeof task._cloudAudioMissing === 'string' && task._cloudAudioMissing) {
                trackPath(task._cloudAudioMissing);
            }
            if (!task.voicePath && typeof task._cloudVoicePathMissing === 'string' && task._cloudVoicePathMissing) {
                trackPath(task._cloudVoicePathMissing);
            }
        }
    }
    return missing;
}

function relinkProjectMediaPaths(projectData, localMaterialRoot, extraRootSpecs = []) {
    const stats = { relinkedCount: 0, missingCount: 0, checkedCount: 0, fixed: 0, missing: 0 };
    if (!projectData || typeof projectData !== 'object') return stats;

    const specs = [];
    if (localMaterialRoot && typeof localMaterialRoot === 'string' && fs.existsSync(localMaterialRoot)) {
        specs.push({ dir: localMaterialRoot, allowBasename: true, minSuffixDepth: 2, maxDepth: 7 });
    }
    for (const extra of (Array.isArray(extraRootSpecs) ? extraRootSpecs : [extraRootSpecs])) {
        if (!extra) continue;
        if (typeof extra === 'string') {
            if (fs.existsSync(extra)) specs.push({ dir: extra, allowBasename: true, minSuffixDepth: 2, maxDepth: 7 });
        } else if (extra.dir && fs.existsSync(extra.dir)) {
            specs.push(extra);
        }
    }
    try {
        const downloadsDir = path.join(os.homedir(), 'Downloads');
        if (downloadsDir && fs.existsSync(downloadsDir)) {
            specs.push({ dir: downloadsDir, allowBasename: false, minSuffixDepth: 4, maxDepth: 5 });
        }
    } catch (_) {}

    // Detect basenames that appear under multiple distinct parent directories inside this project
    // (e.g. Stereo_0001_December 3, Dec.mp3 shared across 8 role folders 布莱恩/电话音/女电话音...)
    const basenameParentDirs = new Map();
    const multiDirBasenames = new Set();
    _visitProjectMediaPaths(projectData, (origPath) => {
        if (!origPath || typeof origPath !== 'string' || /^(data|blob|https?):/i.test(origPath)) return origPath;
        const { rawPath } = _unwrapLocalMediaPath(origPath);
        const parts = String(rawPath || '').replace(/\\/g, '/').toLowerCase().split('/').filter(Boolean);
        if (parts.length >= 2) {
            const base = parts[parts.length - 1];
            const parentKey = parts.slice(0, -1).join('/');
            if (!basenameParentDirs.has(base)) {
                basenameParentDirs.set(base, new Set([parentKey]));
            } else {
                const dirSet = basenameParentDirs.get(base);
                dirSet.add(parentKey);
                if (dirSet.size > 1) multiDirBasenames.add(base);
            }
        }
        return origPath;
    });

    const index = buildLocalMaterialIndex(specs, 7);
    const AUDIO_EXT_RE = /\.(?:mp3|wav|m4a|aac|flac|ogg|opus)$/i;
    const lookupIndex = (rawPath) => {
        const parts = rawPath.replace(/\\/g, '/').toLowerCase().split('/').filter(Boolean);
        const base = parts[parts.length - 1] || '';
        const isAudioFile = AUDIO_EXT_RE.test(base);
        const isMultiRoleAudio = isAudioFile && parts.length >= 4 && multiDirBasenames.has(base);
        const isGenericNumberedTaskAudio = isAudioFile && parts.length >= 3
            && /^(?:stereo[_-]?)?\d{3,}/i.test(base)
            && parts.some(seg => seg.endsWith('-工程') || seg.includes('工程包'));
        // Multi-role voice files MUST match at depth >= 4 (role + task + subdir + file); numbered task audio requires depth >= 3
        const candidateDepths = isMultiRoleAudio
            ? [6, 5, 4]
            : (isGenericNumberedTaskAudio ? [6, 5, 4, 3] : [6, 5, 4, 3, 2]);
        for (const depthCount of candidateDepths) {
            if (parts.length >= depthCount) {
                const suffix = parts.slice(-depthCount).join('/');
                if (index.bySuffix.has(suffix) && !index.ambiguousSuffixes.has(suffix)) {
                    return index.bySuffix.get(suffix);
                }
            }
        }
        if (isMultiRoleAudio || isGenericNumberedTaskAudio || multiDirBasenames.has(base)) return '';
        return (base && index.byBasename.has(base) && !index.ambiguousBasenames.has(base))
            ? index.byBasename.get(base)
            : '';
    };

    const resolvePathIfMissing = (origPath) => {
        if (!origPath || typeof origPath !== 'string') return origPath;
        if (/^(data|blob|https?):/i.test(origPath)) return origPath;
        const { prefix, rawPath } = _unwrapLocalMediaPath(origPath);
        if (!rawPath) return origPath;
        stats.checkedCount++;
        if (fs.existsSync(rawPath) && isValidBinaryMediaFile(rawPath)) return origPath;
        const matched = lookupIndex(rawPath);
        if (matched && isValidBinaryMediaFile(matched)) {
            stats.relinkedCount++;
            stats.fixed++;
            if (!prefix) return matched;
            const norm = matched.replace(/\\/g, '/');
            return norm.startsWith('/') ? `${prefix}${norm}` : `${prefix}/${norm}`;
        }
        stats.missingCount++;
        stats.missing++;
        return origPath;
    };

    const _restorePrunedVoiceClips = (task, resolvedAudio) => {
        if (!Array.isArray(task._cloudPrunedVoiceClips) || task._cloudPrunedVoiceClips.length === 0) return;
        for (const item of task._cloudPrunedVoiceClips) {
            if (!item || !item.clip) continue;
            const tl = item.target === 'renderPlan' ? task.renderPlan?.timeline : task.timeline;
            if (!tl || typeof tl !== 'object') continue;
            if (!Array.isArray(tl.clips)) tl.clips = [];
            if (!tl.sources || typeof tl.sources !== 'object') tl.sources = {};
            const clip = JSON.parse(JSON.stringify(item.clip));
            const sid = clip.sourceId;
            if (sid) {
                const prevSrc = (item.source && typeof item.source === 'object') ? JSON.parse(JSON.stringify(item.source)) : {};
                tl.sources[sid] = { ...prevSrc, ...(tl.sources[sid] || {}), id: sid, path: resolvedAudio };
            }
            const alreadyPresent = tl.clips.some(c => c && ((clip.id && c.id === clip.id) || (c.track === 'voice' && c.sourceId === sid)));
            if (!alreadyPresent) tl.clips.push(clip);
        }
    };

    const preTabs = Array.isArray(projectData.tabs)
        ? projectData.tabs
        : (Array.isArray(projectData.tasks) ? [{ tasks: projectData.tasks }] : []);
    const deferredMissingAudioTasks = [];
    for (const tab of preTabs) {
        for (const task of (tab?.tasks || [])) {
            if (!task || typeof task !== 'object') continue;
            const stashedAudio = typeof task._cloudAudioMissing === 'string' && task._cloudAudioMissing
                ? task._cloudAudioMissing
                : (typeof task._cloudVoicePathMissing === 'string' ? task._cloudVoicePathMissing : '');
            if (!task.audioPath && stashedAudio) {
                const rawStashed = _unwrapLocalMediaPath(stashedAudio).rawPath;
                const matchedStashed = (fs.existsSync(rawStashed) && isValidBinaryMediaFile(rawStashed))
                    ? rawStashed
                    : lookupIndex(rawStashed);
                if (matchedStashed && isValidBinaryMediaFile(matchedStashed)) {
                    stats.checkedCount++;
                    if (matchedStashed !== rawStashed) {
                        stats.relinkedCount++;
                        stats.fixed++;
                    }
                    task.audioPath = matchedStashed;
                    if (task._cloudVoicePathMissing !== undefined || 'voicePath' in task) {
                        task.voicePath = matchedStashed;
                    }
                    _restorePrunedVoiceClips(task, matchedStashed);
                    delete task._cloudAudioMissing;
                    delete task._cloudVoicePathMissing;
                    delete task._cloudPrunedVoiceClips;
                } else {
                    deferredMissingAudioTasks.push(task);
                }
            }
        }
    }

    _visitProjectMediaPaths(projectData, resolvePathIfMissing);

    for (const _missingTask of deferredMissingAudioTasks) {
        stats.checkedCount++;
        stats.missingCount++;
        stats.missing++;
    }

    const fallbackMatDir = (localMaterialRoot && fs.existsSync(localMaterialRoot) ? localMaterialRoot : '')
        || (specs.find(s => s.allowBasename !== false)?.dir || '');
    const normComparePath = (p) => (p ? path.resolve(p).replace(/\\/g, '/').toLowerCase() : '');
    const tabs = Array.isArray(projectData.tabs)
        ? projectData.tabs
        : (Array.isArray(projectData.tasks) ? [{ tasks: projectData.tasks }] : []);
    for (const tab of tabs) {
        if (fallbackMatDir && (!tab.materialDir || !fs.existsSync(tab.materialDir))) {
            tab.materialDir = fallbackMatDir;
        }
        for (const task of (tab?.tasks || [])) {
            if (!task || typeof task !== 'object') continue;
            if (task.bgSrcUrl && typeof task.bgSrcUrl === 'string' && /^(file|local-media):/i.test(task.bgSrcUrl)) {
                const { rawPath } = _unwrapLocalMediaPath(task.bgSrcUrl.replace(/^file:\/+/i, ''));
                if (rawPath && !fs.existsSync(rawPath)) task.bgSrcUrl = null;
            }
            if (!task.audioPath && !task.voicePath && !task._voicePathAuthoritative && task.timeline?.clips && task.timeline?.sources) {
                const voiceClip = task.timeline.clips.find(c => c && c.track === 'voice' && c.sourceId && task.timeline.sources[c.sourceId]?.path);
                if (voiceClip) {
                    const rawTlVoice = _unwrapLocalMediaPath(task.timeline.sources[voiceClip.sourceId].path).rawPath;
                    if (rawTlVoice && fs.existsSync(rawTlVoice) && isValidBinaryMediaFile(rawTlVoice)) {
                        task.audioPath = rawTlVoice;
                    }
                }
            }
            const resolvedAudio = _unwrapLocalMediaPath(task.audioPath || task.voicePath || '').rawPath;
            if (task.audioSrcUrl && typeof task.audioSrcUrl === 'string' && /^(file|local-media):/i.test(task.audioSrcUrl)) {
                const { rawPath } = _unwrapLocalMediaPath(task.audioSrcUrl.replace(/^file:\/+/i, ''));
                if ((rawPath && !fs.existsSync(rawPath)) || (resolvedAudio && rawPath && normComparePath(rawPath) !== normComparePath(resolvedAudio))) {
                    task.audioSrcUrl = null;
                }
            }
            if (resolvedAudio && fs.existsSync(resolvedAudio) && isValidBinaryMediaFile(resolvedAudio)) {
                task.audioPath = resolvedAudio;
                if (task.voicePath || task._cloudVoicePathMissing !== undefined) task.voicePath = resolvedAudio;
                _restorePrunedVoiceClips(task, resolvedAudio);
                delete task._cloudAudioMissing;
                delete task._cloudVoicePathMissing;
                delete task._cloudPrunedVoiceClips;
                const syncVoiceTimeline = (tl) => {
                    if (!tl || typeof tl !== 'object' || !Array.isArray(tl.clips) || !tl.sources) return;
                    const voiceClips = tl.clips.filter(c => c && c.track === 'voice' && c.sourceId && tl.sources[c.sourceId]);
                    for (const clip of voiceClips) {
                        const curSrcPath = _unwrapLocalMediaPath(tl.sources[clip.sourceId].path || '').rawPath;
                        // Single-voice tasks MUST always lock timeline source to task.audioPath so stale old-day audio on disk is never used
                        if (voiceClips.length === 1 || !curSrcPath || !fs.existsSync(curSrcPath)) {
                            tl.sources[clip.sourceId].path = resolvedAudio;
                        }
                    }
                };
                syncVoiceTimeline(task.timeline);
                if (task.renderPlan && typeof task.renderPlan === 'object') {
                    syncVoiceTimeline(task.renderPlan.timeline);
                }
            }
        }
    }
    return stats;
}

function sanitizeProjectBrokenAudioStates(projectData) {
    let missingAudioTasks = 0;
    if (!projectData || typeof projectData !== 'object') return { missingAudioTasks };
    const tabs = Array.isArray(projectData.tabs)
        ? projectData.tabs
        : (Array.isArray(projectData.tasks) ? [{ tasks: projectData.tasks }] : []);
    for (const tab of tabs) {
        for (const task of (tab?.tasks || [])) {
            if (!task || typeof task !== 'object') continue;
            const rawAudio = _unwrapLocalMediaPath(task.audioPath || task.voicePath || '').rawPath;
            if (!rawAudio) {
                if (typeof task._cloudAudioMissing === 'string' && task._cloudAudioMissing) {
                    missingAudioTasks++;
                }
                continue;
            }
            if (/^(data|blob|https?):/i.test(rawAudio)) continue;
            if (!isValidBinaryMediaFile(rawAudio)) {
                task._cloudAudioMissing = rawAudio;
                if ('voicePath' in task && task.voicePath) {
                    task._cloudVoicePathMissing = task.voicePath;
                    task.voicePath = '';
                } else if ('voicePath' in task) {
                    task.voicePath = '';
                }
                task.audioPath = '';
                task.audioSrcUrl = null;
                const stashedPruned = Array.isArray(task._cloudPrunedVoiceClips) ? [...task._cloudPrunedVoiceClips] : [];
                const pruneBrokenVoice = (tl, targetName) => {
                    if (!tl || typeof tl !== 'object' || !Array.isArray(tl.clips)) return;
                    tl.clips = tl.clips.filter(clip => {
                        if (!clip || clip.track !== 'voice') return true;
                        const srcObj = clip.sourceId && tl.sources?.[clip.sourceId] ? tl.sources[clip.sourceId] : null;
                        const srcPath = srcObj?.path
                            ? _unwrapLocalMediaPath(srcObj.path).rawPath
                            : '';
                        if (srcPath && isValidBinaryMediaFile(srcPath)) return true;
                        const keySig = `${targetName}:${clip.id || ''}:${clip.sourceId || ''}`;
                        if (!stashedPruned.some(s => `${s.target}:${s.clip?.id || ''}:${s.clip?.sourceId || ''}` === keySig)) {
                            try {
                                stashedPruned.push({
                                    target: targetName,
                                    clip: JSON.parse(JSON.stringify(clip)),
                                    source: srcObj ? JSON.parse(JSON.stringify(srcObj)) : null,
                                });
                            } catch (_) {}
                        }
                        return false;
                    });
                };
                pruneBrokenVoice(task.timeline, 'timeline');
                if (task.renderPlan && typeof task.renderPlan === 'object') {
                    pruneBrokenVoice(task.renderPlan.timeline, 'renderPlan');
                }
                if (stashedPruned.length > 0) {
                    task._cloudPrunedVoiceClips = stashedPruned;
                }
                missingAudioTasks++;
            } else {
                delete task._cloudAudioMissing;
                delete task._cloudVoicePathMissing;
                delete task._cloudPrunedVoiceClips;
            }
        }
    }
    return { missingAudioTasks };
}

async function _runConcurrentQueue(items, concurrency, worker) {
    const queue = [...items];
    const workers = Array.from({ length: Math.min(Math.max(1, concurrency), queue.length) }, async () => {
        while (queue.length > 0) {
            const next = queue.shift();
            await worker(next);
        }
    });
    await Promise.all(workers);
}

async function downloadMissingCloudDriveMedia(projectData, driveFolderUrl, options = {}) {
    const rootFolderId = extractGoogleDriveFolderId(driveFolderUrl);
    if (!rootFolderId) return { downloaded: 0, cached: 0, failed: 0, cacheDir: '', relinkStats: null };

    const missingPaths = collectProjectMissingMediaPaths(projectData);
    if (!missingPaths.length) return { downloaded: 0, cached: 0, failed: 0, cacheDir: '', relinkStats: null };

    const neededFilenames = new Set();
    const neededFolderNames = new Set();
    const neededTaskPrefixes = new Set();
    const ROLE_SUBDIRS = new Set([
        '人声音频', '背景素材', '背景音乐', '辅助素材', '覆层素材', '字幕', '文案', '原始片段', '自动剪辑分析', '音频', '视频', '素材', '配音', '旁白', '声音', '音效', '配乐',
        'srt', 'audio', 'video', 'media', 'voice', 'voices', 'tts', 'dub', 'narration', 'narration_audio', 'bgm', 'music', 'ambient', 'ambience', 'sfx', 'sound', 'mp3', 'wav',
    ]);

    for (const mp of missingPaths) {
        const parts = String(mp).replace(/\\/g, '/').split('/').filter(Boolean);
        if (!parts.length) continue;
        neededFilenames.add(parts[parts.length - 1].toLowerCase());
        for (const seg of parts.slice(0, -1)) {
            const cleanSeg = seg.trim().toLowerCase();
            if (!cleanSeg) continue;
            neededFolderNames.add(cleanSeg);
            const stripped = cleanSeg.replace(/-工程$/, '').trim();
            if (stripped) neededFolderNames.add(stripped);
            const prefixMatch = cleanSeg.match(/^(\d+[_-])/);
            if (prefixMatch) neededTaskPrefixes.add(prefixMatch[1]);
        }
    }

    const matchesNeededFolder = (folderName, depth) => {
        const clean = String(folderName || '').trim().toLowerCase();
        if (!clean) return false;
        if (clean === 'reels工程') return false;
        if (ROLE_SUBDIRS.has(clean) || neededFolderNames.has(clean)) return true;
        const stripped = clean.replace(/-工程$/, '').trim();
        if (stripped && neededFolderNames.has(stripped)) return true;
        if (depth === 0) {
            for (const pfx of neededTaskPrefixes) {
                if (clean.startsWith(pfx)) return true;
            }
        }
        return false;
    };

    const cacheDir = path.join(getCloudMaterialRootDir(), rootFolderId);
    fs.mkdirSync(cacheDir, { recursive: true });

    const visitedFolders = new Set();
    const toDownload = [];
    const seenFileIds = new Set();

    const crawlFolder = async (folderId, relParts, depth) => {
        if (!folderId || visitedFolders.has(folderId) || depth > 6) return;
        visitedFolders.add(folderId);

        let html = '';
        try {
            const embedUrl = `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}#list`;
            const res = await fetch(embedUrl, {
                method: 'GET',
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) VideoKit/4.7.11',
                    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
                },
                redirect: 'follow',
            });
            if (!res.ok) return;
            html = await res.text();
        } catch (_) {
            return;
        }

        const { files, folders } = parseGoogleDriveEmbeddedFolderHtml(html);
        for (const f of files) {
            if (!f?.id || !f?.name) continue;
            if (!neededFilenames.has(f.name.toLowerCase())) continue;
            if (seenFileIds.has(f.id)) continue;
            seenFileIds.add(f.id);
            toDownload.push({ id: f.id, name: f.name, url: f.url, relParts });
        }

        const candidateSubs = folders.filter(sub =>
            !shouldSkipDiscoverySubfolder(sub.name) || ROLE_SUBDIRS.has(String(sub.name || '').trim().toLowerCase()) || /^\d{8}-.+-工程$/i.test(String(sub.name || '').trim())
        ).filter(sub =>
            matchesNeededFolder(sub.name, depth) || folders.length <= 80
        );
        if (depth < 6 && candidateSubs.length > 0) {
            await _runConcurrentQueue(candidateSubs, 6, async (sub) => {
                await crawlFolder(sub.id, [...relParts, sub.name || sub.id], depth + 1);
            });
        }
    };

    await crawlFolder(rootFolderId, [], 0);

    let downloaded = 0;
    let cached = 0;
    let failed = 0;
    const maxFiles = Number.isFinite(options.maxFiles) ? options.maxFiles : 600;
    const headers = options.headers || {};

    await _runConcurrentQueue(toDownload.slice(0, maxFiles), 5, async (item) => {
        const safeRelParts = item.relParts
            .map(seg => String(seg || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/\.+/g, '.').trim())
            .filter(seg => seg && seg !== '.' && seg !== '..');
        const safeFileName = path.basename(String(item.name || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim());
        if (!safeFileName) return;

        const targetDir = path.join(cacheDir, ...safeRelParts);
        const targetPath = path.join(targetDir, safeFileName);
        if (!path.resolve(targetPath).startsWith(path.resolve(cacheDir))) return;

        try {
            if (isValidBinaryMediaFile(targetPath)) {
                cached++;
                return;
            }
            if (fs.existsSync(targetPath)) {
                try { fs.unlinkSync(targetPath); } catch (_) {}
            }
            const ext = path.extname(safeFileName).toLowerCase();
            let buf = null;
            let lastErr = null;
            for (let attempt = 0; attempt < 2; attempt++) {
                try {
                    const candidate = await fetchBufferWithDriveBypass(item.url, headers);
                    if (!isValidBinaryMediaBuffer(candidate, ext)) {
                        throw new Error('received invalid or html error payload instead of binary media');
                    }
                    buf = candidate;
                    break;
                } catch (err) {
                    lastErr = err;
                }
            }
            if (!buf) throw (lastErr || new Error('download failed'));
            fs.mkdirSync(targetDir, { recursive: true });
            const tmpPath = `${targetPath}.${process.pid}.tmp`;
            fs.writeFileSync(tmpPath, buf);
            fs.renameSync(tmpPath, targetPath);
            downloaded++;
        } catch (_) {
            failed++;
        }
    });

    const relinkStats = relinkProjectMediaPaths(projectData, options.localMaterialRoot || '', [{
        dir: cacheDir,
        allowBasename: true,
        minSuffixDepth: 2,
        maxDepth: 6,
    }]);

    return { downloaded, cached, failed, cacheDir, relinkStats };
}

/**
 * Splits a flat task list (e.g. packaged batch or legacy project JSON) into tabs
 * when tasks carry `_batchTabId`/`_batchTabName` or `_folderQueueId`/`_folderQueueName`.
 */
function splitFlatTasksIntoTabs(rawTasks, options = {}) {
    const fallbackName = String(options.fallbackName || '云端工程').trim() || '云端工程';
    const materialDir = String(options.materialDir || '');
    const topStyle = (options.topStyle && typeof options.topStyle === 'object') ? options.topStyle : null;
    const baseStamp = Date.now().toString(36);

    const groups = new Map();
    for (const raw of (Array.isArray(rawTasks) ? rawTasks : [])) {
        if (!raw || typeof raw !== 'object') continue;
        const task = (topStyle && !raw.subtitleStyle && !raw.style)
            ? {
                ...raw,
                style: JSON.parse(JSON.stringify(topStyle)),
                subtitleStyle: JSON.parse(JSON.stringify(topStyle)),
            }
            : raw;

        const batchTabId = String(task._batchTabId || '').trim();
        const batchTabName = String(task._batchTabName || '').trim();
        const batchTabGroup = String(task._batchTabGroup || '').trim();
        const queueId = String(task._folderQueueId || '').trim();
        const queueName = String(task._folderQueueName || '').trim();

        let groupKey = '__default__';
        let tabName = fallbackName;
        let folderQueueId = '';
        if (batchTabId || batchTabName) {
            groupKey = batchTabId ? `tab:${batchTabId}` : `tabname:${batchTabName}`;
            tabName = batchTabName || fallbackName;
            folderQueueId = queueId;
        } else if (queueId || queueName) {
            groupKey = queueId ? `queue:${queueId}` : `queuename:${queueName}`;
            tabName = queueName || fallbackName;
            folderQueueId = queueId;
        }

        if (!groups.has(groupKey)) {
            groups.set(groupKey, {
                name: tabName,
                group: batchTabGroup,
                folderQueueId,
                tasks: [],
            });
        }
        const entry = groups.get(groupKey);
        if (!entry.group && batchTabGroup) entry.group = batchTabGroup;
        entry.tasks.push(task);
    }

    const tabs = [];
    let idx = 1;
    for (const entry of groups.values()) {
        tabs.push({
            id: `tab_cloud_${baseStamp}_${idx++}`,
            name: entry.name,
            ...(entry.group ? { group: entry.group } : {}),
            materialDir,
            ...(entry.folderQueueId ? { folderQueueId: entry.folderQueueId } : {}),
            tasks: entry.tasks,
        });
    }
    if (!tabs.length) {
        tabs.push({
            id: `tab_cloud_${baseStamp}_1`,
            name: fallbackName,
            materialDir,
            tasks: [],
        });
    }
    return tabs;
}

function normalizeDownloadedProjectData(rawProject, fallbackTitle = '云端工程', localMaterialRoot = '') {
    if (!rawProject || typeof rawProject !== 'object') {
        throw new Error('工程 JSON 数据无效');
    }

    // Handle videokit-template-collection (.vktpl multi-template bundle)
    if (Array.isArray(rawProject.templates) && rawProject.templates.length > 0 && !Array.isArray(rawProject.tabs) && !Array.isArray(rawProject.tasks)) {
        const tabs = [];
        let firstStyle = null;
        let firstExportOpts = null;
        let firstWatermarks = null;
        rawProject.templates.forEach((entry, idx) => {
            if (!entry || typeof entry !== 'object') return;
            const inner = (entry.projectData && typeof entry.projectData === 'object') ? entry.projectData : entry;
            if (!firstStyle && inner.style) firstStyle = inner.style;
            if (!firstExportOpts && inner.exportOpts) firstExportOpts = inner.exportOpts;
            if (!firstWatermarks && Array.isArray(inner.watermarks)) firstWatermarks = inner.watermarks;
            if (Array.isArray(inner.tabs) && inner.tabs.length > 0) {
                for (const t of inner.tabs) {
                    if (!t || typeof t !== 'object') continue;
                    tabs.push({
                        ...t,
                        id: t.id || `tab_cloud_${Date.now().toString(36)}_${tabs.length + 1}`,
                        name: String(t.name || entry.name || `${fallbackTitle}_${idx + 1}`).trim(),
                        hidden: false,
                        tasks: Array.isArray(t.tasks) ? t.tasks : [],
                    });
                }
            } else if (Array.isArray(inner.tasks)) {
                tabs.push({
                    id: `tab_cloud_${Date.now().toString(36)}_${tabs.length + 1}`,
                    name: String(entry.name || `${fallbackTitle}_${idx + 1}`).trim(),
                    hidden: false,
                    materialDir: localMaterialRoot || '',
                    tasks: inner.tasks,
                });
            }
        });
        if (tabs.length > 0) {
            return {
                version: '2.0',
                timestamp: new Date().toISOString(),
                ...(firstStyle ? { style: firstStyle } : {}),
                ...(firstExportOpts ? { exportOpts: firstExportOpts } : {}),
                ...(firstWatermarks ? { watermarks: firstWatermarks } : {}),
                activeTabId: tabs[0].id,
                tabs,
            };
        }
    }

    // Unwrap API envelope (`{ data: ... }`) or template/liveProject wrapper (`{ name, projectData: ... }`)
    let unwrapped = rawProject;
    if (!Array.isArray(unwrapped.tabs) && !Array.isArray(unwrapped.tasks)) {
        if (unwrapped.projectData && typeof unwrapped.projectData === 'object') {
            unwrapped = {
                ...unwrapped.projectData,
                name: unwrapped.name || unwrapped.projectData.name || fallbackTitle,
                ...(Array.isArray(unwrapped.watermarks) && !Array.isArray(unwrapped.projectData.watermarks)
                    ? { watermarks: unwrapped.watermarks }
                    : {}),
            };
        } else if (unwrapped.data && typeof unwrapped.data === 'object' && !Array.isArray(unwrapped.data)) {
            unwrapped = unwrapped.data;
        }
    }

    if (Array.isArray(unwrapped.tabs)) {
        const normalizedTabs = unwrapped.tabs
            .filter(t => t && typeof t === 'object')
            .map((t, idx) => ({
                ...t,
                id: t.id || `tab_cloud_${Date.now().toString(36)}_${idx + 1}`,
                name: String(t.name || unwrapped.name || fallbackTitle || `标签${idx + 1}`).trim(),
                hidden: false,
                tasks: Array.isArray(t.tasks) ? t.tasks : [],
            }));
        if (normalizedTabs.length > 0) {
            return {
                ...unwrapped,
                version: '2.0',
                activeTabId: unwrapped.activeTabId || normalizedTabs[0].id,
                tabs: normalizedTabs,
            };
        }
    }

    if (Array.isArray(unwrapped.tasks)) {
        const topStyle = (unwrapped.style && typeof unwrapped.style === 'object') ? unwrapped.style : null;
        const splitTabs = splitFlatTasksIntoTabs(unwrapped.tasks, {
            fallbackName: fallbackTitle || unwrapped.name || '云端工程',
            materialDir: localMaterialRoot || '',
            topStyle,
        });
        return {
            version: '2.0',
            timestamp: new Date().toISOString(),
            ...(topStyle ? { style: topStyle } : {}),
            ...(unwrapped.exportOpts && typeof unwrapped.exportOpts === 'object' ? { exportOpts: unwrapped.exportOpts } : {}),
            ...(Array.isArray(unwrapped.watermarks) ? { watermarks: unwrapped.watermarks } : {}),
            ...(unwrapped.collapsedTabGroups && typeof unwrapped.collapsedTabGroups === 'object'
                ? { collapsedTabGroups: unwrapped.collapsedTabGroups } : {}),
            activeTabId: splitTabs[0]?.id || '',
            tabs: splitTabs.map(t => ({ ...t, hidden: false })),
        };
    }

    throw new Error('工程 JSON 缺少 tabs 或 tasks 列表');
}

async function _readDirectDriveFolderIntro(folderId, introCache = null, checkIntroSubfolder = true) {
    if (!folderId) return { text: '', failed: false };
    try {
        const embedUrl = `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}#list`;
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 10000) : null;
        let res;
        try {
            res = await fetch(embedUrl, {
                method: 'GET',
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) VideoKit/4.7.11',
                    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
                },
                redirect: 'follow',
                ...(ctrl ? { signal: ctrl.signal } : {}),
            });
        } finally {
            if (timer) clearTimeout(timer);
        }
        if (!res?.ok) return { text: '', failed: true };
        const html = await res.text();
        const { files, folders } = parseGoogleDriveEmbeddedFolderHtml(html);
        const introFile = _pickCloudFolderIntroFile(files);
        let resIntro = introFile ? await _readCloudFolderIntroFile(introFile, introCache) : { text: '', failed: false };
        if (!resIntro.text && checkIntroSubfolder && folders.length > 0) {
            const introSub = folders.find(sf => sf && sf.id && /^(?:说明|介绍|备注|本期说明|更新说明|说明文档|intro|readme)$/i.test(String(sf.name || '').trim()));
            if (introSub) {
                resIntro = await _readDirectDriveFolderIntro(introSub.id, introCache, false);
            }
        }
        return resIntro;
    } catch (_) {
        return { text: '', failed: true };
    }
}

/**
 * Fetches `说明.txt` / folder intro on demand for a project or banner entry (inspecting its
 * direct Drive parent folder and, if needed, its discovery root / ancestor hierarchy) and persists
 * any newly discovered intro back to daily_projects and local_projects.
 */
async function fetchCloudProjectIntro(input = {}) {
    const cfg = loadCloudHubSettings();
    const cache = new Map();
    const targetUrl = String(input.url || '').trim();
    const targetFileId = targetUrl ? extractGoogleDriveFileId(targetUrl) : null;
    const directCandidates = [
        input.parent_folder_url,
        extractGoogleDriveFolderId(targetUrl) ? targetUrl : '',
    ].map(extractGoogleDriveFolderId).filter(Boolean);
    const seenFolderIds = new Set();
    let intro = '';

    for (const fid of directCandidates) {
        if (seenFolderIds.has(fid)) continue;
        seenFolderIds.add(fid);
        const direct = await _readDirectDriveFolderIntro(fid, cache, true);
        if (direct.text) {
            intro = direct.text;
            break;
        }
    }

    const rootCandidates = [
        input.discovery_root_id ? `https://drive.google.com/drive/folders/${input.discovery_root_id}` : '',
        input.fallback_folder_url,
        cfg.single_google_drive_url,
        cfg.local_pinned_drive_url,
        ...((Array.isArray(cfg.cloud_categories) ? cfg.cloud_categories : []).map(c => c?.drive_url)),
    ].map(u => String(u || '').trim()).filter(Boolean);

    if (!intro && input.allow_ancestor_scan !== false && targetFileId) {
        for (const rootUrl of rootCandidates) {
            const rootId = extractGoogleDriveFolderId(rootUrl);
            if (!rootId) continue;
            try {
                const listed = await fetchGoogleDriveFolderProjects(rootUrl, {
                    categories: cfg.cloud_categories,
                    ignoreKeywords: cfg.ignore_folder_keywords,
                });
                const matched = listed.find(it =>
                    it && (it.url === targetUrl || extractGoogleDriveFileId(it.url) === targetFileId)
                );
                if (matched && String(matched.folder_note || '').trim()) {
                    intro = String(matched.folder_note).trim();
                    break;
                }
            } catch (_) {}
        }
    }

    if (!intro) {
        for (const rootUrl of rootCandidates) {
            const rootId = extractGoogleDriveFolderId(rootUrl);
            if (!rootId || seenFolderIds.has(rootId)) continue;
            seenFolderIds.add(rootId);
            const rootDirect = await _readDirectDriveFolderIntro(rootId, cache, true);
            if (rootDirect.text) {
                intro = rootDirect.text;
                break;
            }
        }
    }

    if (intro && input.persist_settings !== false) {
        let updatedDaily = false;
        const nextDaily = (cfg.daily_projects || []).map(item => {
            if (!item) return item;
            const sameUrl = targetUrl && (item.url === targetUrl || item.drive_url === targetUrl);
            const sameFile = targetFileId && (extractGoogleDriveFileId(item.url) === targetFileId);
            const sameFolder = !targetFileId && directCandidates.length > 0 && directCandidates.includes(extractGoogleDriveFolderId(item.parent_folder_url));
            if ((sameUrl || sameFile || sameFolder) && item.folder_note !== intro) {
                updatedDaily = true;
                const cleanNote = /^(?:来自谷歌(?:共享)?文件夹|来自 Cloudflare 单链|来自 Google 文档)/.test(String(item.note || '').trim())
                    ? intro
                    : (item.note || intro);
                return { ...item, folder_note: intro, note: cleanNote };
            }
            return item;
        });
        if (updatedDaily) {
            saveCloudHubSettings({ daily_projects: nextDaily });
        }
        try {
            const regPath = getCloudProjectsRegistryPath();
            const existingReg = settings.readJSON(regPath);
            if (existingReg && existingReg.items && typeof existingReg.items === 'object') {
                let updatedReg = false;
                for (const key of Object.keys(existingReg.items)) {
                    const entry = existingReg.items[key];
                    if (!entry) continue;
                    const matchEntry = (input.key && entry.key === input.key)
                        || (targetUrl && (entry.url === targetUrl || entry.resolved_url === targetUrl))
                        || (targetFileId && extractGoogleDriveFileId(entry.url || entry.resolved_url) === targetFileId);
                    if (matchEntry && entry.folder_note !== intro) {
                        entry.folder_note = intro;
                        if (!entry.note || /^(?:来自谷歌|来自 Cloudflare|来自 Google 文档)/.test(String(entry.note).trim())) {
                            entry.note = intro;
                        }
                        updatedReg = true;
                    }
                }
                if (updatedReg) settings.writeJSON(regPath, existingReg);
            }
        } catch (_) {}
    }

    return { ok: true, intro, folder_note: intro };
}

/**
 * Downloads a VideoKit project JSON from Google Drive (file or folder), Google Doc, or any URL,
 * validates it, and optionally relinks media paths using local_material_root.
 */
async function downloadCloudProject(input = {}) {
    let targetUrl = String(input.url || '').trim();
    if (!targetUrl) throw new Error('请提供云端工程链接（支持 Google Drive 文件夹、工程文件或直链）');

    let resolvedTitle = isGenericCloudProjectTitle(input.title) ? '' : String(input.title || '').trim();
    let resolvedDate = input.date || '';
    let resolvedRemoteModified = String(input.remote_modified || '').trim();
    let sourceFolderUrl = String(input.parent_folder_url || '').trim();

    const targetFolderIdPre = extractGoogleDriveFolderId(targetUrl);
    if (targetFolderIdPre) {
        if (!sourceFolderUrl) sourceFolderUrl = targetUrl;
        const cfgForList = loadCloudHubSettings();
        const folderProjects = await fetchGoogleDriveFolderProjects(targetUrl, {
            categories: input.categories || cfgForList.cloud_categories,
            ignoreKeywords: input.ignore_keywords || input.ignore_folder_keywords || cfgForList.ignore_folder_keywords,
            explicitCategory: input.explicit_category || null,
        });
        if (folderProjects.length === 0) {
            const prunedEmpty = await pruneArchivedOrRemovedLocalCloudCachesAsync({
                scannedRootIds: new Set([targetFolderIdPre]),
                activeProjects: [],
                ignoreKeywords: input.ignore_keywords || input.ignore_folder_keywords || cfgForList.ignore_folder_keywords,
            });
            if (input.persist_local !== false) {
                const prevCfg = loadCloudHubSettings();
                const remainingList = (prevCfg.daily_projects || []).filter(p => p && p.discovery_root_id !== targetFolderIdPre);
                saveCloudHubSettings({
                    single_google_drive_url: targetUrl,
                    ...(input.pin_direct_folder === true ? { local_pinned_drive_url: targetUrl } : {}),
                    daily_projects: remainingList,
                });
            }
            if (input.list_only === true) {
                return {
                    ok: true,
                    status: 'folder_listed',
                    discovery_root_id: targetFolderIdPre,
                    projects: [],
                    pruned_archived: prunedEmpty,
                    message: '文件夹中暂无新的待处理工程（历史记录与屏蔽目录已自动跳过）',
                };
            }
            throw new Error('该 Google Drive 文件夹里暂无可编辑的 .json / .reels-project.json / .vktpl 工程文件（请确认已在网盘放入软件保存的工程文件，且未放在历史记录文件夹中）');
        }
        const prunedFolderSync = await pruneArchivedOrRemovedLocalCloudCachesAsync({
            scannedRootIds: new Set([targetFolderIdPre]),
            activeProjects: folderProjects,
            ignoreKeywords: input.ignore_keywords || input.ignore_folder_keywords || cfgForList.ignore_folder_keywords,
        });
        if (folderProjects.length > 1 || input.list_only === true) {
            if (input.persist_local !== false) {
                const prevCfg = loadCloudHubSettings();
                const mergedList = prevCfg.sync_mode === 'overwrite'
                    ? folderProjects
                    : normalizeDailyProjects([
                        ...folderProjects,
                        ...(prevCfg.daily_projects || []).filter(p =>
                            p && p.discovery_root_id !== targetFolderIdPre && !folderProjects.some(fp => fp.url === p.url)
                        ),
                    ]);
                saveCloudHubSettings({
                    single_google_drive_url: targetUrl,
                    ...(input.pin_direct_folder === true ? { local_pinned_drive_url: targetUrl } : {}),
                    daily_projects: mergedList,
                });
            }
            return {
                ok: true,
                status: 'folder_listed',
                discovery_root_id: targetFolderIdPre,
                projects: folderProjects,
                pruned_archived: prunedFolderSync,
                message: `已从谷歌文件夹读取到 ${folderProjects.length} 个可编辑工程，请点击对应工程卡片加载`,
            };
        }
        if (input.persist_local !== false) {
            const prevCfg = loadCloudHubSettings();
            const mergedList = prevCfg.sync_mode === 'overwrite'
                ? folderProjects
                : normalizeDailyProjects([
                    ...folderProjects,
                    ...(prevCfg.daily_projects || []).filter(p =>
                        p && p.discovery_root_id !== targetFolderIdPre && !folderProjects.some(fp => fp.url === p.url)
                    ),
                ]);
            saveCloudHubSettings({
                single_google_drive_url: targetUrl,
                ...(input.pin_direct_folder === true ? { local_pinned_drive_url: targetUrl } : {}),
                daily_projects: mergedList,
            });
        }
        targetUrl = folderProjects[0].url;
        resolvedTitle = resolvedTitle || folderProjects[0].title;
        resolvedDate = resolvedDate || folderProjects[0].date;
        resolvedRemoteModified = resolvedRemoteModified || folderProjects[0].remote_modified || '';
        sourceFolderUrl = folderProjects[0].parent_folder_url || sourceFolderUrl;
    } else if (extractGoogleDocId(targetUrl)) {
        const docProjects = await fetchGoogleDocProjects(targetUrl);
        if (docProjects.length === 0) {
            throw new Error('该 Google 文档中未识别到可编辑工程 JSON 或网盘工程链接');
        }
        if (docProjects.length > 1 || input.list_only === true) {
            if (input.persist_local !== false) {
                saveCloudHubSettings({ single_google_drive_url: targetUrl, daily_projects: docProjects });
            }
            return {
                ok: true,
                status: 'folder_listed',
                projects: docProjects,
                message: `已从 Google 文档读取到 ${docProjects.length} 个可编辑工程，请点击对应工程卡片加载`,
            };
        }
        targetUrl = docProjects[0].url;
        resolvedTitle = resolvedTitle || docProjects[0].title;
        resolvedDate = resolvedDate || docProjects[0].date;
    }

    const currentSettings = loadCloudHubSettings();
    const localMaterialRoot = String(input.local_material_root ?? currentSettings.local_material_root ?? '').trim();
    if (!sourceFolderUrl) {
        const matchedDaily = (currentSettings.daily_projects || []).find(p =>
            p && (p.url === targetUrl || p.drive_url === targetUrl || extractGoogleDriveFileId(p.url) === extractGoogleDriveFileId(targetUrl))
        );
        sourceFolderUrl = String(matchedDaily?.parent_folder_url || '').trim();
    }
    const candidateFolderUrls = _collectCandidateDriveFolderUrls(
        sourceFolderUrl,
        input.fallback_folder_url,
        currentSettings.single_google_drive_url,
        currentSettings.local_pinned_drive_url
    );
    if (!sourceFolderUrl && candidateFolderUrls.length > 0) {
        sourceFolderUrl = candidateFolderUrls[0];
    }

    const hubHeaders = buildHubHeaders(currentSettings.access_token);
    const rawBuf = await fetchBufferWithDriveBypass(targetUrl, hubHeaders);
    const text = rawBuf.toString('utf8');
    const remoteFileName = String(rawBuf._remoteFilename || '').trim();
    const remoteHeaderMod = String(rawBuf._remoteLastModified || '').trim();
    if (!resolvedRemoteModified && remoteHeaderMod) {
        resolvedRemoteModified = remoteHeaderMod;
    }
    let parsedRaw;
    try {
        parsedRaw = JSON.parse(String(text || '').replace(/^\uFEFF/, ''));
    } catch (_) {
        throw new Error('下载的文件不是有效的工程 JSON（请确认 Google Drive 文件权限已设为“知道链接的任何人可查看”）');
    }

    const contentHash = crypto.createHash('sha1').update(text).digest('hex').slice(0, 12);
    const titleFromJson = extractMeaningfulTitleFromProjectJson(parsedRaw);
    const titleFromHeader = remoteFileName ? cleanProjectTitleFromFilename(remoteFileName) : '';
    const bestTitle = (!isGenericCloudProjectTitle(resolvedTitle) ? resolvedTitle : '')
        || titleFromJson
        || (!isGenericCloudProjectTitle(titleFromHeader) ? titleFromHeader : '')
        || String(input.title || '').trim()
        || '云端工程';
    resolvedTitle = bestTitle;
    if (!resolvedDate && (remoteFileName || bestTitle)) {
        resolvedDate = extractDateFromText(`${remoteFileName} ${bestTitle}`);
    }

    const projectData = normalizeDownloadedProjectData(
        parsedRaw,
        bestTitle,
        localMaterialRoot
    );
    if (!projectData.name || isGenericCloudProjectTitle(projectData.name)) {
        projectData.name = bestTitle;
    }

    const cacheRoot = getCloudMaterialRootDir();
    const sourceFolderId = sourceFolderUrl ? extractGoogleDriveFolderId(sourceFolderUrl) : '';
    const isolatedPackageCacheDir = sourceFolderId ? path.join(cacheRoot, sourceFolderId) : '';
    const preDownloadSpecs = isolatedPackageCacheDir
        ? (fs.existsSync(isolatedPackageCacheDir) ? [{ dir: isolatedPackageCacheDir, allowBasename: true, minSuffixDepth: 2, maxDepth: 7 }] : [])
        : [{ dir: cacheRoot, allowBasename: false, minSuffixDepth: 4, maxDepth: 7 }];
    let relinkStats = relinkProjectMediaPaths(projectData, localMaterialRoot, preDownloadSpecs);
    let downloadedMediaCount = 0;
    let cachedMediaCount = 0;
    let failedMediaCount = 0;
    let mediaCacheDir = '';
    let extraCacheDirs = [];

    if (relinkStats.missing > 0 && candidateFolderUrls.length > 0 && !input.skip_media_download) {
        const dlFoldersRes = await _downloadMediaFromCandidateFolders(projectData, candidateFolderUrls, {
            initialRelinkStats: relinkStats,
            localMaterialRoot,
            headers: hubHeaders,
            warnLabel: '[CloudHub] 自动下载云端关联素材失败:',
        });
        relinkStats = dlFoldersRes.relinkStats;
        downloadedMediaCount = dlFoldersRes.downloadedMediaCount;
        cachedMediaCount = dlFoldersRes.cachedMediaCount;
        failedMediaCount = dlFoldersRes.failedMediaCount;
        mediaCacheDir = dlFoldersRes.primaryMediaCacheDir;
        extraCacheDirs = dlFoldersRes.extraCacheDirs;
    }
    relinkStats.downloaded = downloadedMediaCount;
    relinkStats.cached = cachedMediaCount;
    relinkStats.media_failed = failedMediaCount;
    if (mediaCacheDir) relinkStats.media_cache_dir = mediaCacheDir;
    if (!input.skip_media_download) {
        const audioSanity = sanitizeProjectBrokenAudioStates(projectData);
        relinkStats.missing_audio_tasks = audioSanity.missingAudioTasks || 0;
    }

    const totalTasks = (projectData.tabs || []).reduce((sum, t) => sum + ((t && Array.isArray(t.tasks)) ? t.tasks.length : 0), 0);

    let savedPath = '';
    if (input.save_dir && typeof input.save_dir === 'string' && fs.existsSync(input.save_dir)) {
        try {
            const safeLabel = [resolvedDate, resolvedTitle || '云端工程'].filter(Boolean).join('_').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 80) || '云端工程';
            savedPath = path.join(input.save_dir, `${safeLabel}.json`);
            settings.writeJSON(savedPath, projectData);
        } catch (_) {
            savedPath = '';
        }
    }

    const latestCfgForNote = loadCloudHubSettings();
    const targetDriveIdForNote = extractGoogleDriveFileId(targetUrl);
    const matchedDailyForNote = (latestCfgForNote.daily_projects || []).find(item => item && (
        item.url === targetUrl
        || item.url === input.url
        || (targetDriveIdForNote && extractGoogleDriveFileId(item.url) === targetDriveIdForNote)
    ));
    let resolvedFolderNote = String(input.folder_note || matchedDailyForNote?.folder_note || '').trim();
    if (!resolvedFolderNote && candidateFolderUrls.length > 0 && !input.skip_intro_fetch) {
        try {
            const quickIntro = await Promise.race([
                fetchCloudProjectIntro({
                    url: targetUrl,
                    parent_folder_url: sourceFolderUrl,
                    fallback_folder_url: candidateFolderUrls[0],
                    discovery_root_id: input.discovery_root_id || matchedDailyForNote?.discovery_root_id || '',
                    persist_settings: false,
                    allow_ancestor_scan: false,
                }),
                new Promise(resolve => {
                    const t = setTimeout(() => resolve(null), 4000);
                    if (typeof t.unref === 'function') t.unref();
                }),
            ]);
            if (quickIntro && quickIntro.intro) {
                resolvedFolderNote = String(quickIntro.intro).trim();
            }
        } catch (_) {}
    }
    const resolvedNote = String(input.note || matchedDailyForNote?.note || resolvedFolderNote || '').trim();
    const resolvedCatMeta = resolveCloudProjectCategory({
        folderLabel: String(input.folder_path || matchedDailyForNote?.folder_path || '').trim(),
        materialFolderHint: String(matchedDailyForNote?.material_folder_hint || '').trim(),
        title: resolvedTitle || matchedDailyForNote?.title || '',
        categories: latestCfgForNote.cloud_categories,
        explicitCategory: (input.category || matchedDailyForNote?.category)
            ? {
                id: String(input.category_id || matchedDailyForNote?.category_id || '').trim(),
                name: String(input.category || matchedDailyForNote?.category || '').trim(),
                icon: String(input.category_icon || matchedDailyForNote?.category_icon || '').trim(),
            }
            : null,
    });
    const resolvedFolderPath = String(input.folder_path || matchedDailyForNote?.folder_path || '').trim();
    const resolvedDiscoveryRootId = String(input.discovery_root_id || matchedDailyForNote?.discovery_root_id || '').trim();

    let registryEntry = null;
    if (input.persist_local !== false) {
        try {
            const folderMediaDir = sourceFolderUrl && extractGoogleDriveFolderId(sourceFolderUrl)
                ? path.join(getCloudMaterialRootDir(), extractGoogleDriveFolderId(sourceFolderUrl))
                : '';
            registryEntry = persistLocalCloudProjectEntry({
                key: input.key || computeCloudProjectKey(targetUrl || input.url || { date: resolvedDate, title: resolvedTitle }),
                url: String(input.url || targetUrl).trim(),
                resolvedUrl: targetUrl,
                parentFolderUrl: sourceFolderUrl,
                date: resolvedDate,
                title: resolvedTitle || projectData.name || '云端工程',
                note: resolvedNote,
                folderNote: resolvedFolderNote,
                categoryId: resolvedCatMeta.id,
                category: resolvedCatMeta.name,
                categoryIcon: resolvedCatMeta.icon,
                folderPath: resolvedFolderPath,
                discoveryRootId: resolvedDiscoveryRootId,
                projectData,
                mediaCacheDir: mediaCacheDir || folderMediaDir,
                fallbackMediaDirs: extraCacheDirs,
                relinkStats,
                downloadedMediaCount,
                remoteModified: resolvedRemoteModified,
                contentHash,
                localMaterialRootUsed: localMaterialRoot,
                forceReset: Boolean(input.force_reset),
                autoPrefetch: Boolean(input.auto_prefetch),
                markUserOpened: Boolean(input.mark_opened),
            });
            if (!savedPath && registryEntry?.local_json_path) {
                savedPath = registryEntry.local_json_path;
            }
            // Upgrade any generic placeholder title in cloud_hub_settings.json -> daily_projects so UI lists show the real tab/project name
            if (resolvedTitle && !isGenericCloudProjectTitle(resolvedTitle)) {
                const latestCfg = loadCloudHubSettings();
                const targetDriveId = extractGoogleDriveFileId(targetUrl);
                let upgraded = false;
                const updatedDaily = (latestCfg.daily_projects || []).map(item => {
                    if (!item) return item;
                    const sameItem = item.url === targetUrl
                        || item.url === input.url
                        || (targetDriveId && extractGoogleDriveFileId(item.url) === targetDriveId);
                    if (sameItem && (isGenericCloudProjectTitle(item.title) || item.content_hash !== contentHash)) {
                        upgraded = true;
                        return {
                            ...item,
                            title: isGenericCloudProjectTitle(item.title) ? resolvedTitle : item.title,
                            content_hash: contentHash,
                        };
                    }
                    return item;
                });
                if (upgraded) {
                    saveCloudHubSettings({ daily_projects: updatedDaily });
                }
            }
        } catch (err) {
            console.warn('[CloudHub] 保存本地云端工程缓存失败:', err?.message || err);
        }
    }

    return {
        ok: true,
        status: 'success',
        resolved_title: resolvedTitle,
        content_hash: contentHash,
        ...(resolvedNote ? { note: resolvedNote } : {}),
        ...(resolvedFolderNote ? { folder_note: resolvedFolderNote } : {}),
        ...(resolvedCatMeta?.id ? { category_id: resolvedCatMeta.id } : {}),
        ...(resolvedCatMeta?.name ? { category: resolvedCatMeta.name } : {}),
        ...(resolvedCatMeta?.icon ? { category_icon: resolvedCatMeta.icon } : {}),
        ...(resolvedFolderPath ? { folder_path: resolvedFolderPath } : {}),
        project: projectData,
        projectData,
        saved_path: savedPath,
        local_key: registryEntry?.key || '',
        registry_entry: registryEntry,
        tabs_count: projectData.tabs.length,
        tasks_count: totalTasks,
        tabCount: projectData.tabs.length,
        taskCount: totalTasks,
        relink_stats: relinkStats,
        relinkStats,
    };
}

function getWorkerTemplateCode(variant = 'kv') {
    const fileName = variant === 'simple' ? 'cloudflare-hub-simple-worker.js' : 'cloudflare-hub-worker.js';
    try {
        const workerPath = path.join(__dirname, '..', '..', 'scripts', fileName);
        if (fs.existsSync(workerPath)) {
            return fs.readFileSync(workerPath, 'utf-8');
        }
    } catch (_) {}
    return '';
}

function isPresetBundleFilename(fileName = '') {
    const clean = path.basename(String(fileName || '').trim()).toLowerCase();
    if (!clean || IGNORED_CLOUD_JSON_FILES.has(clean)) return false;
    if (/\.reels-project\.json$|^批量工程_.*\.json$/i.test(clean)) return false;
    return /\.(?:vkpreset\.json|json|ass|ssa)$/i.test(clean);
}

const _UNSAFE_PRESET_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function _safeAssignPresetMap(target, incoming) {
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) return;
    for (const [k, v] of Object.entries(incoming)) {
        const cleanKey = String(k || '').trim();
        if (!cleanKey || _UNSAFE_PRESET_KEYS.has(cleanKey) || !v || typeof v !== 'object') continue;
        target[cleanKey] = v;
    }
}

function classifyCloudPresetPayload(rawText = '', fileName = '云端预设') {
    const text = String(rawText || '').replace(/^\uFEFF/, '').trim();
    const out = {
        subtitlePresets: {},
        subtitlePresetGroups: {},
        scrollStylePresets: {},
        overlayGroupPresets: {},
        decorPresets: {},
        assSources: [],
    };
    if (!text) return out;
    const cleanBase = path.basename(String(fileName || '云端预设').trim()).replace(/\.[^.]+$/, '') || '云端预设';

    // 1. ASS / SSA subtitle style files
    if (/\[V4\+?\s*Styles\]/i.test(text) || /^\[Script Info\]/im.test(text) || /\.(?:ass|ssa)$/i.test(fileName)) {
        out.assSources.push({ name: cleanBase, content: text });
        return out;
    }

    let parsed;
    try {
        parsed = JSON.parse(text);
    } catch (_) {
        return out;
    }
    if (!parsed || typeof parsed !== 'object') return out;
    // Skip full VideoKit project payloads if someone accidentally mixed project & preset files in a folder
    if (Array.isArray(parsed.tabs) || Array.isArray(parsed.tasks) || parsed.projectData || Array.isArray(parsed.templates)) {
        return out;
    }

    // 2. Unified Cloud Preset Bundle format
    if (parsed.kind === 'videokit_cloud_preset_bundle') {
        _safeAssignPresetMap(out.subtitlePresets, parsed.subtitlePresets || parsed.presets);
        if (parsed.subtitlePresetGroups && typeof parsed.subtitlePresetGroups === 'object') {
            for (const [k, v] of Object.entries(parsed.subtitlePresetGroups)) {
                if (k && !_UNSAFE_PRESET_KEYS.has(k) && typeof v === 'string') out.subtitlePresetGroups[k] = v.trim();
            }
        }
        _safeAssignPresetMap(out.scrollStylePresets, parsed.scrollStylePresets);
        _safeAssignPresetMap(out.overlayGroupPresets, parsed.overlayGroupPresets);
        _safeAssignPresetMap(out.decorPresets, parsed.decorPresets);
        return out;
    }

    // 3. Decor presets bundle (`{ kind: 'videokit_decor_presets', presets: {...} }`)
    if (parsed.kind === 'videokit_decor_presets' && parsed.presets && typeof parsed.presets === 'object') {
        _safeAssignPresetMap(out.decorPresets, parsed.presets);
        return out;
    }

    // 4. Community packs (`{ packs: [{ name, group, presets }] }`)
    if (Array.isArray(parsed.packs)) {
        for (const pack of parsed.packs) {
            if (!pack || typeof pack !== 'object' || !pack.presets || typeof pack.presets !== 'object') continue;
            _safeAssignPresetMap(out.subtitlePresets, pack.presets);
            if (pack.group) {
                for (const k of Object.keys(pack.presets)) {
                    if (k && !_UNSAFE_PRESET_KEYS.has(k)) out.subtitlePresetGroups[k] = String(pack.group).trim();
                }
            }
        }
        return out;
    }

    // 5. Typed sections present in generic wrapper object
    if (parsed.subtitlePresets || parsed.scrollStylePresets || parsed.overlayGroupPresets || parsed.decorPresets) {
        _safeAssignPresetMap(out.subtitlePresets, parsed.subtitlePresets);
        _safeAssignPresetMap(out.scrollStylePresets, parsed.scrollStylePresets);
        _safeAssignPresetMap(out.overlayGroupPresets, parsed.overlayGroupPresets);
        _safeAssignPresetMap(out.decorPresets, parsed.decorPresets);
        return out;
    }

    // 6. Standard subtitle preset bundle `{ default?, presets, presetGroups? }`
    if (parsed.presets && typeof parsed.presets === 'object' && !Array.isArray(parsed.presets)) {
        const vals = Object.values(parsed.presets).filter(v => v && typeof v === 'object');
        if (vals.length > 0 && vals.every(v => Array.isArray(v.layers))) {
            const allDecor = vals.every(v => v.layers.length > 0 && v.layers.every(l => l && l.type === 'decor'));
            if (allDecor) _safeAssignPresetMap(out.decorPresets, parsed.presets);
            else _safeAssignPresetMap(out.overlayGroupPresets, parsed.presets);
            return out;
        }
        _safeAssignPresetMap(out.subtitlePresets, parsed.presets);
        if (parsed.presetGroups && typeof parsed.presetGroups === 'object') {
            for (const [k, v] of Object.entries(parsed.presetGroups)) {
                if (k && !_UNSAFE_PRESET_KEYS.has(k) && typeof v === 'string') out.subtitlePresetGroups[k] = v.trim();
            }
        }
        return out;
    }

    // 7. Flat map or single preset heuristic
    if ('font_family' in parsed || 'fontFamily' in parsed || 'color_text' in parsed || 'color' in parsed) {
        if ('scroll_bg_mode' in parsed || 'scroll_speed' in parsed || 'line_highlight' in parsed) {
            out.scrollStylePresets[cleanBase] = parsed;
        } else {
            out.subtitlePresets[cleanBase] = parsed;
        }
        return out;
    }

    if (Array.isArray(parsed)) {
        parsed.forEach((item, idx) => {
            if (!item || typeof item !== 'object') return;
            const name = String(item.name || item.title || item.id || `${cleanBase}_${idx + 1}`).trim();
            if (!name || _UNSAFE_PRESET_KEYS.has(name)) return;
            if (Array.isArray(item.layers)) out.overlayGroupPresets[name] = item;
            else out.subtitlePresets[name] = item.style || item;
        });
        return out;
    }

    for (const [k, v] of Object.entries(parsed)) {
        const name = String(k || '').trim();
        if (!name || _UNSAFE_PRESET_KEYS.has(name) || !v || typeof v !== 'object') continue;
        if (Array.isArray(v)) {
            out.overlayGroupPresets[name] = v;
        } else if (Array.isArray(v.layers)) {
            const allDecor = v.layers.length > 0 && v.layers.every(l => l && l.type === 'decor');
            if (allDecor && v.createdAt && !('thumbnail' in v)) out.decorPresets[name] = v;
            else out.overlayGroupPresets[name] = v;
        } else if ('scroll_bg_mode' in v || 'scroll_speed' in v || 'line_highlight' in v || 'scroll_bg_pad_x' in v) {
            out.scrollStylePresets[name] = v;
        } else if ('font_family' in v || 'fontFamily' in v || 'color_text' in v || 'color' in v || 'fontsize' in v || 'anim_in_type' in v) {
            out.subtitlePresets[name] = v;
        }
    }
    return out;
}

async function fetchCloudPresetLibrary(input = {}) {
    const cfg = loadCloudHubSettings();
    const rawUrl = String(input.url !== undefined ? input.url : (cfg.cloud_preset_library_url || '')).trim();
    if (!rawUrl) {
        throw new Error('请先填写云端预设库链接（支持 Google Drive 共享文件夹或单个 .json / .ass 预设文件）');
    }
    _assertSafeHttpUrl(rawUrl, { allowPrivateHttp: true, label: '云端预设库链接' });

    const candidateFiles = [];
    const rootFolderId = extractGoogleDriveFolderId(rawUrl);
    if (rootFolderId) {
        const visited = new Set();
        const walkFolder = async (folderId, depth, ignoreKeywords) => {
            if (!folderId || visited.has(folderId)) return;
            visited.add(folderId);
            const embedUrl = `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}#list`;
            const res = await fetch(embedUrl, {
                method: 'GET',
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) VideoKit/4.7.18',
                    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
                },
                redirect: 'follow',
            });
            if (!res.ok) {
                throw new Error(`读取 Google Drive 预设文件夹失败 (HTTP ${res.status})`);
            }
            const html = await res.text();
            const { files, folders } = parseGoogleDriveEmbeddedFolderHtml(html);
            for (const f of files) {
                if (isPresetBundleFilename(f.name)) {
                    candidateFiles.push(f);
                }
            }
            if (depth < 2 && folders.length > 0) {
                const subList = folders.filter(sub => sub && sub.id && !shouldSkipDiscoverySubfolder(sub.name, ignoreKeywords)).slice(0, 20);
                await _runConcurrentQueue(subList, 3, async (sub) => walkFolder(sub.id, depth + 1, ignoreKeywords));
            }
        };
        await walkFolder(rootFolderId, 0, cfg.ignore_folder_keywords || []);
        if (candidateFiles.length === 0) {
            throw new Error('未在该 Google Drive 文件夹中找到 .json 或 .ass 预设文件（请确认已将预设包上传，且共享权限设为「知道链接的任何人可查看」）');
        }
    } else {
        candidateFiles.push({
            id: extractGoogleDriveFileId(rawUrl) || extractGoogleDocId(rawUrl) || 'single',
            name: path.basename(rawUrl.split('?')[0] || 'cloud_presets.json') || 'cloud_presets.json',
            url: rawUrl,
        });
    }

    const merged = {
        version: 1,
        kind: 'videokit_cloud_preset_bundle',
        subtitlePresets: {},
        subtitlePresetGroups: {},
        scrollStylePresets: {},
        overlayGroupPresets: {},
        decorPresets: {},
        assSources: [],
    };
    const loadedNames = [];
    await _runConcurrentQueue(candidateFiles.slice(0, 40), 3, async (file) => {
        try {
            const buf = await fetchBufferWithDriveBypass(file.url);
            const resolvedName = buf?._remoteFilename || file.name || 'preset.json';
            const text = _decodeCloudTextBuffer(buf) || buf.toString('utf8');
            const part = classifyCloudPresetPayload(text, resolvedName);
            Object.assign(merged.subtitlePresets, part.subtitlePresets);
            Object.assign(merged.subtitlePresetGroups, part.subtitlePresetGroups);
            Object.assign(merged.scrollStylePresets, part.scrollStylePresets);
            Object.assign(merged.overlayGroupPresets, part.overlayGroupPresets);
            Object.assign(merged.decorPresets, part.decorPresets);
            if (part.assSources.length) merged.assSources.push(...part.assSources);
            loadedNames.push(resolvedName);
        } catch (e) {
            console.warn('[CloudPresetLibrary] Skip unreadable preset file:', file.name, e?.message);
        }
    });

    const counts = {
        subtitle: Object.keys(merged.subtitlePresets).length,
        scroll: Object.keys(merged.scrollStylePresets).length,
        overlay: Object.keys(merged.overlayGroupPresets).length,
        decor: Object.keys(merged.decorPresets).length,
        ass: merged.assSources.length,
    };
    counts.total = counts.subtitle + counts.scroll + counts.overlay + counts.decor + counts.ass;
    if (counts.total === 0) {
        throw new Error('已读取文件但未识别到有效预设内容（支持「一键导出预设包 .json」、T字幕、滚动字幕、覆层组合、点缀以及 .ass）');
    }

    const nowIso = new Date().toISOString();
    const updatedSettings = saveCloudHubSettings({
        ...(input.save_url !== false ? { cloud_preset_library_url: rawUrl } : {}),
        last_preset_sync_at: nowIso,
        last_preset_sync_summary: { ...counts, files_loaded: loadedNames.length },
    });

    return {
        ok: true,
        source_url: rawUrl,
        files_scanned: candidateFiles.length,
        files_loaded: loadedNames.length,
        file_names: loadedNames,
        bundle: merged,
        counts,
        settings: updatedSettings,
    };
}

module.exports = {
    DEFAULT_CLOUD_CATEGORIES,
    normalizeCloudCategories,
    normalizeIgnoreFolderKeywords,
    resolveCloudProjectCategory,
    _entryMatchesIgnoredFolder,
    loadCloudHubSettings,
    saveCloudHubSettings,
    isPresetBundleFilename,
    classifyCloudPresetPayload,
    fetchCloudPresetLibrary,
    extractDateFromText,
    extractBatchTimeFromText,
    formatSmartFolderProjectTitle,
    shouldSkipDiscoverySubfolder,
    extractGoogleDriveFileId,
    extractGoogleDriveFolderId,
    extractGoogleDocId,
    parseGoogleDriveEmbeddedFolderHtml,
    _getCloudFolderIntroPriority,
    _pickCloudFolderIntroFile,
    _decodeCloudTextBuffer,
    fetchGoogleDriveFolderProjects,
    fetchGoogleDocProjects,
    resolveCloudDownloadUrl,
    syncFromCloudHub,
    pushToCloudHub,
    downloadCloudProject,
    fetchCloudProjectIntro,
    splitFlatTasksIntoTabs,
    normalizeDownloadedProjectData,
    isEditableProjectFilename,
    isGenericCloudProjectTitle,
    cleanProjectTitleFromFilename,
    parseFilenameFromContentDisposition,
    extractMeaningfulTitleFromProjectJson,
    extractProjectLocalMatchProfile,
    buildLocalMaterialIndex,
    relinkProjectMediaPaths,
    sanitizeProjectBrokenAudioStates,
    isValidBinaryMediaBuffer,
    isValidBinaryMediaFile,
    collectProjectMissingMediaPaths,
    downloadMissingCloudDriveMedia,
    getCloudMaterialRootDir,
    getCloudProjectsCacheDir,
    computeCloudProjectKey,
    loadLocalCloudProjectsRegistry,
    readLocalCloudProject,
    readLocalCloudProjectAsync,
    clearLocalCloudProjectCache,
    pruneArchivedOrRemovedLocalCloudCaches,
    pruneArchivedOrRemovedLocalCloudCachesAsync,
    getWorkerTemplateCode,
};
