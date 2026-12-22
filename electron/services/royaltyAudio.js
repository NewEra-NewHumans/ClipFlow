/**
 * Royalty-Free Cloud BGM & SFX Library Service
 *
 * Fetches vetted Western/international CC0 & CC-BY audio catalogs
 * (Incompetech CC-BY 4.0, Openverse CC0/CC-BY via WordPress Foundation API),
 * streams previews, caches downloaded tracks locally under userData/backend,
 * and tracks exact CC-BY attribution requirements for automatic export credits.
 */
const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const settings = require('./settings');

const INCOMPETECH_CATALOG_URL = 'https://incompetech.com/music/royalty-free/pieces.json';
const INCOMPETECH_MP3_BASE = 'https://incompetech.com/music/royalty-free/mp3-royaltyfree/';
const OPENVERSE_AUDIO_API = 'https://api.openverse.org/v1/audio/';

const ALLOWED_AUDIO_HOSTS = new Set([
    'incompetech.com',
    'www.incompetech.com',
    'api.openverse.org',
    'cdn.freesound.org',
    'freesound.org',
    'prod-1.storage.jamendo.com',
    'mp3d.jamendo.com',
    'upload.wikimedia.org',
    'bigsoundbank.com',
    'www.bigsoundbank.com',
    'freepd.com',
    'www.freepd.com',
    'archive.org',
]);

let _incompetechCache = {
    fetchedAt: 0,
    items: null,
};

function isAllowedAudioHost(hostname) {
    const host = String(hostname || '').trim().toLowerCase();
    if (!host) return false;
    if (ALLOWED_AUDIO_HOSTS.has(host)) return true;
    if (host.endsWith('.storage.jamendo.com')) return true;
    if (host.endsWith('.archive.org')) return true;
    return false;
}

function assertSafeAudioUrl(rawUrl) {
    let parsed;
    try {
        parsed = new URL(String(rawUrl || '').trim());
    } catch {
        throw new Error('无效的音频 URL 地址');
    }
    if (parsed.protocol !== 'https:') {
        throw new Error('为确保安全，仅允许通过 HTTPS 下载音频资源');
    }
    if (!isAllowedAudioHost(parsed.hostname)) {
        throw new Error(`未在安全白名单内的音频域名: ${parsed.hostname}`);
    }
    return parsed.toString();
}

function getCacheRootDir() {
    const dir = path.join(settings.getBackendDir(), 'royalty_audio_cache');
    fs.mkdirSync(dir, { recursive: true });
    fs.mkdirSync(path.join(dir, 'bgm'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'sfx'), { recursive: true });
    return dir;
}

function getIndexPath() {
    return path.join(getCacheRootDir(), 'library_index.json');
}

function loadLocalIndex() {
    const idxPath = getIndexPath();
    if (!fs.existsSync(idxPath)) return { items: [] };
    try {
        const parsed = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
        const list = Array.isArray(parsed?.items) ? parsed.items : [];
        return {
            items: list.filter(x => x && x.localPath && fs.existsSync(x.localPath)),
        };
    } catch {
        return { items: [] };
    }
}

function saveLocalIndex(items) {
    const clean = Array.isArray(items) ? items.filter(x => x && x.localPath) : [];
    fs.writeFileSync(getIndexPath(), JSON.stringify({ updatedAt: new Date().toISOString(), items: clean }, null, 2), 'utf8');
}

function normalizeLicenseInfo(track = {}) {
    const lic = String(track.license || 'cc0').toLowerCase().trim();
    const version = String(track.licenseVersion || (lic === 'cc0' ? '1.0' : '4.0')).trim();
    const isCc0 = lic === 'cc0' || lic === 'pdm' || lic === 'public-domain';
    const title = String(track.title || 'Untitled').trim();
    const creator = String(track.creator || 'Unknown Artist').trim();
    const source = String(track.source || '').trim();
    const licenseUrl = track.licenseUrl || (
        isCc0
            ? 'https://creativecommons.org/publicdomain/zero/1.0/'
            : `https://creativecommons.org/licenses/${lic}/${version}/`
    );

    if (isCc0) {
        return {
            license: 'cc0',
            licenseVersion: version,
            licenseUrl,
            requiresAttribution: false,
            attributionText: '',
        };
    }

    if (track.attributionText && String(track.attributionText).trim()) {
        return {
            license: lic || 'by',
            licenseVersion: version,
            licenseUrl,
            requiresAttribution: true,
            attributionText: String(track.attributionText).trim(),
        };
    }

    const defaultAttr = source === 'incompetech'
        ? `"${title}" Kevin MacLeod (incompetech.com) — Licensed under Creative Commons: By Attribution ${version} License (${licenseUrl})`
        : `"${title}" by ${creator} — Licensed under Creative Commons: CC-${lic.toUpperCase()} ${version} (${licenseUrl})`;

    return {
        license: lic || 'by',
        licenseVersion: version,
        licenseUrl,
        requiresAttribution: true,
        attributionText: defaultAttr,
    };
}

function formatLengthSeconds(lenStr) {
    if (typeof lenStr === 'number' && Number.isFinite(lenStr)) return lenStr;
    const parts = String(lenStr || '').trim().split(':').map(n => parseInt(n, 10));
    if (parts.length === 3 && parts.every(Number.isFinite)) {
        return parts[0] * 3600 + parts[1] * 60 + parts[2];
    }
    if (parts.length === 2 && parts.every(Number.isFinite)) {
        return parts[0] * 60 + parts[1];
    }
    return 0;
}

function classifyIncompetechCategory(piece) {
    const blob = `${piece.title || ''} ${piece.description || ''} ${piece.feel || ''} ${piece.instruments || ''}`.toLowerCase();
    if (/christmas|holiday|winter|jingle|silent night|adeste|angels|we wish/i.test(blob)) {
        return 'christmas_holiday';
    }
    if (/\b(guitar|ukulele|banjo|folk)\b/i.test(blob) && /calming|relaxed|bright|uplifting|warm/i.test(blob)) {
        return 'warm_acoustic';
    }
    if (/\b(piano|cello|strings|harp)\b/i.test(blob) && /calming|relaxed|uplifting|inspiring|hopeful|emotional|somber/i.test(blob)) {
        return 'christian_devotional';
    }
    if (/epic|cinematic|heroic|dramatic|inspiring|action|trailer/i.test(blob)) {
        return 'epic_cinema';
    }
    return 'general_bgm';
}

function _getElectronNetFetch() {
    try {
        if (!process.versions || !process.versions.electron) return null;
        const electronMod = require('electron');
        if (electronMod && electronMod.net && typeof electronMod.net.fetch === 'function') {
            return electronMod.net.fetch.bind(electronMod.net);
        }
    } catch {}
    return null;
}

async function _fetchResponseThroughProxyOrNode(rawUrl, headers, timeoutMs = 15000, redirects = 0) {
    const safeUrl = assertSafeAudioUrl(rawUrl);
    const netFetch = _getElectronNetFetch();
    if (!netFetch) return null;

    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
        const res = await netFetch(safeUrl, {
            method: 'GET',
            headers,
            redirect: 'manual',
            signal: controller ? controller.signal : undefined,
        });
        if (res.status >= 300 && res.status < 400) {
            const loc = res.headers.get('location');
            if (loc) {
                if (redirects >= 4) throw new Error('HTTP 重定向次数过多');
                const nextUrl = new URL(loc, safeUrl).toString();
                return await _fetchResponseThroughProxyOrNode(nextUrl, headers, timeoutMs, redirects + 1);
            }
        }
        return { res, finalUrl: safeUrl };
    } catch (err) {
        if (err && err.name === 'AbortError') throw new Error('网络请求超时');
        throw err;
    } finally {
        if (timer) clearTimeout(timer);
    }
}

async function fetchJsonHttps(rawUrl, timeoutMs = 15000, redirects = 0) {
    const safeUrl = assertSafeAudioUrl(rawUrl);
    const reqHeaders = {
        'User-Agent': 'VideoKit-RoyaltyFreeAudio/1.0 (https://github.com/golsaysea/videokit-Y)',
        Accept: 'application/json',
        'Accept-Language': 'en-US,en;q=0.9',
    };

    const netResult = await _fetchResponseThroughProxyOrNode(safeUrl, reqHeaders, timeoutMs, redirects);
    if (netResult && netResult.res) {
        const { res } = netResult;
        if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
        }
        try {
            return await res.json();
        } catch (e) {
            throw new Error(`JSON 解析失败: ${e.message}`);
        }
    }

    return new Promise((resolve, reject) => {
        const req = https.get(safeUrl, {
            headers: reqHeaders,
        }, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                res.resume();
                if (redirects >= 4) return reject(new Error('HTTP 重定向次数过多'));
                const nextUrl = new URL(res.headers.location, safeUrl).toString();
                return resolve(fetchJsonHttps(nextUrl, timeoutMs, redirects + 1));
            }
            if (res.statusCode < 200 || res.statusCode >= 300) {
                res.resume();
                return reject(new Error(`HTTP ${res.statusCode}`));
            }
            const chunks = [];
            res.on('data', c => chunks.push(c));
            res.on('end', () => {
                try {
                    resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
                } catch (e) {
                    reject(new Error(`JSON 解析失败: ${e.message}`));
                }
            });
        });
        req.setTimeout(timeoutMs, () => {
            req.destroy();
            reject(new Error('网络请求超时'));
        });
        req.on('error', reject);
    });
}

async function downloadBinaryHttps(rawUrl, destPath, timeoutMs = 45000, redirects = 0) {
    const safeUrl = assertSafeAudioUrl(rawUrl);
    const reqHeaders = {
        'User-Agent': 'VideoKit-RoyaltyFreeAudio/1.0',
        Accept: 'audio/*,*/*;q=0.8',
    };

    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    const netResult = await _fetchResponseThroughProxyOrNode(safeUrl, reqHeaders, timeoutMs, redirects);
    if (netResult && netResult.res) {
        const { res } = netResult;
        if (!res.ok) {
            throw new Error(`下载失败 HTTP ${res.status}`);
        }
        const ctype = String(res.headers.get('content-type') || '').toLowerCase();
        if (ctype.includes('text/html')) {
            throw new Error('下载响应为网页而非有效音频');
        }
        const ab = await res.arrayBuffer();
        const buf = Buffer.from(ab);
        if (buf.length < 2048) {
            throw new Error('下载文件过小，不是有效音频');
        }
        const tmpPath = `${destPath}.part`;
        fs.writeFileSync(tmpPath, buf);
        fs.renameSync(tmpPath, destPath);
        return { path: destPath, size: buf.length };
    }

    return new Promise((resolve, reject) => {
        const req = https.get(safeUrl, {
            headers: reqHeaders,
        }, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                res.resume();
                if (redirects >= 4) return reject(new Error('下载重定向次数过多'));
                const nextUrl = new URL(res.headers.location, safeUrl).toString();
                return resolve(downloadBinaryHttps(nextUrl, destPath, timeoutMs, redirects + 1));
            }
            if (res.statusCode < 200 || res.statusCode >= 300) {
                res.resume();
                return reject(new Error(`下载失败 HTTP ${res.statusCode}`));
            }
            const ctype = String(res.headers['content-type'] || '').toLowerCase();
            if (ctype.includes('text/html')) {
                res.resume();
                return reject(new Error('下载响应为网页而非有效音频'));
            }
            const tmpPath = `${destPath}.part`;
            const ws = fs.createWriteStream(tmpPath);
            let totalBytes = 0;
            res.on('data', chunk => { totalBytes += chunk.length; });
            res.pipe(ws);
            ws.on('finish', () => {
                ws.close(() => {
                    try {
                        if (totalBytes < 2048) {
                            try { fs.unlinkSync(tmpPath); } catch {}
                            return reject(new Error('下载文件过小，不是有效音频'));
                        }
                        fs.renameSync(tmpPath, destPath);
                        resolve({ path: destPath, size: totalBytes });
                    } catch (err) {
                        reject(err);
                    }
                });
            });
            ws.on('error', err => {
                try { ws.close(); } catch {}
                try { fs.unlinkSync(tmpPath); } catch {}
                reject(err);
            });
        });
        req.setTimeout(timeoutMs, () => {
            req.destroy();
            reject(new Error('音频下载超时'));
        });
        req.on('error', reject);
    });
}

// Curated zero-latency starter picks verified directly against live CC0 & CC-BY endpoints
const CURATED_STARTERS = [
    {
        id: 'ov_cc0_peaceful_piano',
        kind: 'music',
        category: 'christian_devotional',
        title: 'Peaceful Piano Loop (温柔静祷钢琴)',
        creator: 'Freesound CC0 Artist',
        source: 'openverse',
        license: 'cc0',
        licenseVersion: '1.0',
        durationSec: 56,
        feel: 'Peaceful · Warm Piano',
        url: 'https://cdn.freesound.org/previews/577/577461_12962080-hq.mp3',
    },
    {
        id: 'ov_cc0_tender_guitar',
        kind: 'music',
        category: 'warm_acoustic',
        title: 'Tender Moments Acoustic Loop (Autumn风治愈木吉他)',
        creator: 'BaDoink',
        source: 'openverse',
        license: 'cc0',
        licenseVersion: '1.0',
        durationSec: 90,
        feel: 'Warm Acoustic Guitar · Uplifting',
        url: 'https://cdn.freesound.org/previews/548/548174_2019171-hq.mp3',
    },
    {
        id: 'ov_cc0_uplifting_forher',
        kind: 'music',
        category: 'christian_devotional',
        title: 'Emotional Uplifting Soundtrack - For Her (感人钢琴弦乐)',
        creator: 'Freesound CC0 Composer',
        source: 'openverse',
        license: 'cc0',
        licenseVersion: '1.0',
        durationSec: 161,
        feel: 'Inspiring Piano + Strings',
        url: 'https://cdn.freesound.org/previews/596/596510_3968818-hq.mp3',
    },
    {
        id: 'ov_cc0_summer21',
        kind: 'music',
        category: 'christian_devotional',
        title: 'Summer21 (温暖明朗敬拜氛围)',
        creator: 'Bigvegie',
        source: 'openverse',
        license: 'cc0',
        licenseVersion: '1.0',
        durationSec: 269,
        feel: 'Warm · Uplifting Piano & Pad',
        url: 'https://cdn.freesound.org/previews/581/581072_11740799-hq.mp3',
    },
    {
        id: 'ov_cc0_xmas_box',
        kind: 'music',
        category: 'christmas_holiday',
        title: 'We Wish You a Merry Christmas (圣诞温馨旋律)',
        creator: 'Freesound CC0 Artist',
        source: 'openverse',
        license: 'cc0',
        licenseVersion: '1.0',
        durationSec: 28,
        feel: 'Festive · Warm Holiday',
        url: 'https://cdn.freesound.org/previews/399/399114_4659549-hq.mp3',
    },
    {
        id: 'ov_cc0_sleigh_bells',
        kind: 'sfx',
        category: 'christmas_holiday',
        title: 'Real Sleigh Bells (实录圣诞雪橇欢铃)',
        creator: 'Freesound CC0 Foley',
        source: 'openverse',
        license: 'cc0',
        licenseVersion: '1.0',
        durationSec: 24,
        feel: 'Festive Sleigh Bells',
        url: 'https://cdn.freesound.org/previews/261/261006_2558531-hq.mp3',
    },
    {
        id: 'ov_cc0_book_flip',
        kind: 'sfx',
        category: 'foley_sfx',
        title: 'Book Page Flip (纯净实录书本翻页动作音)',
        creator: 'Freesound CC0 Foley',
        source: 'openverse',
        license: 'cc0',
        licenseVersion: '1.0',
        durationSec: 38,
        feel: 'Pure Action Foley · No Music',
        url: 'https://cdn.freesound.org/previews/485/485954_7932944-hq.mp3',
    },
    {
        id: 'ov_cc0_door_creak',
        kind: 'sfx',
        category: 'foley_sfx',
        title: 'Wooden Door Open Creak (纯净实录推木门动作音)',
        creator: 'Freesound CC0 Foley',
        source: 'openverse',
        license: 'cc0',
        licenseVersion: '1.0',
        durationSec: 2,
        feel: 'Pure Door Action Foley · No Music',
        url: 'https://cdn.freesound.org/previews/219/219492_4056007-hq.mp3',
    },
    {
        id: 'incomp_reawakening',
        kind: 'music',
        category: 'christian_devotional',
        title: 'Reawakening (感人钢琴大提琴)',
        creator: 'Kevin MacLeod',
        source: 'incompetech',
        license: 'by',
        licenseVersion: '4.0',
        durationSec: 214,
        feel: 'Calming, Relaxed, Uplifting · Piano, Cello',
        url: `${INCOMPETECH_MP3_BASE}Reawakening.mp3`,
    },
    {
        id: 'incomp_adeste_fideles',
        kind: 'music',
        category: 'christmas_holiday',
        title: 'Adeste Fideles (圣诞齐来崇拜·经典温暖管弦)',
        creator: 'Kevin MacLeod',
        source: 'incompetech',
        license: 'by',
        licenseVersion: '4.0',
        durationSec: 85,
        feel: 'Christmas · Relaxed, Calming',
        url: `${INCOMPETECH_MP3_BASE}${encodeURIComponent('Adeste Fideles Shorter.mp3')}`,
    },
    {
        id: 'incomp_morning',
        kind: 'music',
        category: 'warm_acoustic',
        title: 'Morning (晨光暖心木吉他)',
        creator: 'Kevin MacLeod',
        source: 'incompetech',
        license: 'by',
        licenseVersion: '4.0',
        durationSec: 153,
        feel: 'Bright, Calming, Relaxed · Acoustic',
        url: `${INCOMPETECH_MP3_BASE}Morning.mp3`,
    },
    {
        id: 'incomp_evening',
        kind: 'music',
        category: 'warm_acoustic',
        title: 'Evening (晚祷柔和木吉他)',
        creator: 'Kevin MacLeod',
        source: 'incompetech',
        license: 'by',
        licenseVersion: '4.0',
        durationSec: 186,
        feel: 'Bright, Calming, Relaxed · Acoustic',
        url: `${INCOMPETECH_MP3_BASE}Evening.mp3`,
    },
];

async function getIncompetechCatalog() {
    const now = Date.now();
    if (_incompetechCache.items && now - _incompetechCache.fetchedAt < 12 * 3600 * 1000) {
        return _incompetechCache.items;
    }
    const raw = await fetchJsonHttps(INCOMPETECH_CATALOG_URL, 15000);
    if (!Array.isArray(raw)) throw new Error('Incompetech 曲库格式异常');
    const normalized = raw
        .filter(p => p && p.filename && p.title)
        .map((p) => {
            const track = {
                id: `incomp_${crypto.createHash('md5').update(String(p.filename)).digest('hex').slice(0, 10)}`,
                kind: 'music',
                category: classifyIncompetechCategory(p),
                title: String(p.title).trim(),
                creator: 'Kevin MacLeod',
                source: 'incompetech',
                license: 'by',
                licenseVersion: '4.0',
                licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
                durationSec: formatLengthSeconds(p.length),
                feel: [p.feel, p.instruments].filter(Boolean).join(' · '),
                description: p.description || '',
                url: `${INCOMPETECH_MP3_BASE}${encodeURIComponent(String(p.filename))}`,
            };
            return { ...track, ...normalizeLicenseInfo(track) };
        });
    _incompetechCache = { fetchedAt: now, items: normalized };
    return normalized;
}

async function queryOpenverseCatalog({ search = '', category = 'all', licenseFilter = 'all', kind = 'music', page = 1 } = {}) {
    const qParts = [];
    if (search && String(search).trim()) {
        qParts.push(String(search).trim());
    } else if (category === 'christmas_holiday') {
        qParts.push(kind === 'sfx' ? 'christmas sleigh bells' : 'christmas peaceful carol');
    } else if (category === 'warm_acoustic') {
        qParts.push('warm acoustic guitar uplifting');
    } else if (category === 'christian_devotional') {
        qParts.push('peaceful piano strings emotional');
    } else if (category === 'foley_sfx' || kind === 'sfx') {
        qParts.push('wooden door page turn wind bell');
    } else {
        qParts.push('uplifting piano strings');
    }

    const params = new URLSearchParams();
    params.set('q', qParts.join(' '));
    params.set('page_size', '20');
    params.set('page', String(Math.max(1, parseInt(page, 10) || 1)));
    if (licenseFilter === 'cc0') params.set('license', 'cc0');
    else if (licenseFilter === 'by') params.set('license', 'by');
    else params.set('license', 'cc0,by');

    // Note: Many Freesound CC0 sound effects in Openverse have `category: null`, so filtering `category=music` works well for music
    // while `sfx` queries naturally rank SFX cleanly by keyword without dropping untagged CC0 Freesound stems.
    if (kind === 'music' && !qParts[0].includes('effect')) params.set('category', 'music');

    const data = await fetchJsonHttps(`${OPENVERSE_AUDIO_API}?${params.toString()}`, 12000);
    const results = Array.isArray(data?.results) ? data.results : [];
    const items = [];
    for (const r of results) {
        if (!r || !r.url) continue;
        try {
            assertSafeAudioUrl(r.url);
        } catch {
            continue;
        }
        const track = {
            id: `ov_${String(r.id || crypto.createHash('md5').update(r.url).digest('hex').slice(0, 10)).replace(/[^a-zA-Z0-9_-]/g, '')}`,
            kind: r.category === 'sound_effect' || kind === 'sfx' ? 'sfx' : 'music',
            category: category === 'all' ? 'openverse' : category,
            title: String(r.title || 'Openverse Audio').trim(),
            creator: String(r.creator || 'Openverse Contributor').trim(),
            source: 'openverse',
            license: String(r.license || 'cc0').toLowerCase(),
            licenseVersion: String(r.license_version || '1.0'),
            durationSec: r.duration ? Math.round(Number(r.duration) / 1000) : 0,
            feel: Array.isArray(r.tags) ? r.tags.slice(0, 4).map(t => t?.name).filter(Boolean).join(', ') : '',
            url: r.url,
            attributionText: r.attribution
                ? String(r.attribution).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
                : '',
        };
        items.push({ ...track, ...normalizeLicenseInfo(track) });
    }
    return {
        items,
        totalCount: Number(data?.result_count || items.length) || items.length,
    };
}

function attachLocalStatus(tracks, localItems) {
    const byId = new Map();
    const byUrl = new Map();
    for (const l of (localItems || [])) {
        if (l.id) byId.set(l.id, l);
        if (l.sourceUrl) byUrl.set(l.sourceUrl, l);
    }
    return (tracks || []).map((t) => {
        const hit = byId.get(t.id) || byUrl.get(t.url);
        return {
            ...t,
            ...normalizeLicenseInfo(t),
            downloaded: Boolean(hit && hit.localPath && fs.existsSync(hit.localPath)),
            localPath: hit?.localPath || '',
        };
    });
}

async function searchCatalog(opts = {}) {
    const {
        source = 'curated',
        category = 'all',
        licenseFilter = 'all',
        kind = 'all',
        search = '',
        page = 1,
    } = opts;
    const { items: localItems } = loadLocalIndex();
    const q = String(search || '').trim().toLowerCase();

    const matchesFilters = (t) => {
        if (kind !== 'all' && t.kind !== kind) return false;
        if (licenseFilter === 'cc0' && t.license !== 'cc0') return false;
        if (licenseFilter === 'by' && t.license === 'cc0') return false;
        if (category !== 'all' && t.category !== category) return false;
        if (q) {
            const hay = `${t.title} ${t.creator} ${t.feel || ''} ${t.description || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    };

    if (source === 'curated') {
        const filtered = CURATED_STARTERS.map(t => ({ ...t, ...normalizeLicenseInfo(t) })).filter(matchesFilters);
        return {
            ok: true,
            source: 'curated',
            total: filtered.length,
            items: attachLocalStatus(filtered, localItems),
        };
    }

    if (source === 'incompetech') {
        const all = await getIncompetechCatalog();
        const filtered = all.filter(matchesFilters);
        const pageNum = Math.max(1, parseInt(page, 10) || 1);
        const pageSize = 24;
        const slice = filtered.slice((pageNum - 1) * pageSize, pageNum * pageSize);
        return {
            ok: true,
            source: 'incompetech',
            total: filtered.length,
            page: pageNum,
            items: attachLocalStatus(slice, localItems),
        };
    }

    if (source === 'openverse') {
        const pageNum = Math.max(1, parseInt(page, 10) || 1);
        try {
            const res = await queryOpenverseCatalog({
                search,
                category,
                licenseFilter,
                kind: kind === 'sfx' ? 'sfx' : 'music',
                page: pageNum,
            });
            return {
                ok: true,
                source: 'openverse',
                total: res.totalCount,
                page: pageNum,
                items: attachLocalStatus(res.items, localItems),
            };
        } catch (err) {
            const starterPool = CURATED_STARTERS.map(t => ({ ...t, ...normalizeLicenseInfo(t) })).filter(matchesFilters);
            let incompPool = [];
            try {
                const incompAll = await getIncompetechCatalog();
                incompPool = incompAll.filter(matchesFilters);
            } catch {}
            const seenUrls = new Set(starterPool.map(x => x.url));
            const merged = [...starterPool, ...incompPool.filter(x => !seenUrls.has(x.url))];
            const pageSize = 24;
            const slice = merged.slice((pageNum - 1) * pageSize, pageNum * pageSize);
            return {
                ok: true,
                source: 'openverse',
                fallback: true,
                warning: `Openverse 接口暂时受限 (${err?.message || 'HTTP 错误'})，已自动为您展示免版权精选与 Incompetech 匹配结果`,
                total: merged.length,
                page: pageNum,
                items: attachLocalStatus(slice, localItems),
            };
        }
    }

    throw new Error(`未知曲库源: ${source}`);
}

function sanitizeFilenameSegment(raw) {
    return String(raw || 'audio')
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
        .replace(/\s+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 64) || 'track';
}

async function downloadTrack(trackInput = {}) {
    const safeUrl = assertSafeAudioUrl(trackInput.url || trackInput.sourceUrl);
    const kind = trackInput.kind === 'sfx' ? 'sfx' : 'bgm';
    const root = getCacheRootDir();
    const { items } = loadLocalIndex();

    const idClean = sanitizeFilenameSegment(trackInput.id || crypto.createHash('md5').update(safeUrl).digest('hex').slice(0, 10));
    const existing = items.find(x => (x.id === idClean || x.sourceUrl === safeUrl) && x.localPath && fs.existsSync(x.localPath));
    if (existing) {
        return { ok: true, cached: true, item: existing, localPath: existing.localPath };
    }

    const titleClean = sanitizeFilenameSegment(trackInput.title || 'audio');
    const urlPath = new URL(safeUrl).pathname.toLowerCase();
    const ext = urlPath.endsWith('.wav') ? '.wav' : (urlPath.endsWith('.ogg') ? '.ogg' : '.mp3');
    const destFile = `${idClean}_${titleClean}${ext}`;
    const destPath = path.join(root, kind, destFile);

    await downloadBinaryHttps(safeUrl, destPath);
    const licInfo = normalizeLicenseInfo({ ...trackInput, sourceUrl: safeUrl });
    const entry = {
        id: idClean,
        kind,
        category: trackInput.category || 'general_bgm',
        title: String(trackInput.title || titleClean).trim(),
        creator: String(trackInput.creator || 'Unknown').trim(),
        source: String(trackInput.source || 'online').trim(),
        sourceUrl: safeUrl,
        durationSec: Number(trackInput.durationSec) || 0,
        localPath: destPath,
        downloadedAt: new Date().toISOString(),
        ...licInfo,
    };

    const filtered = items.filter(x => x.id !== idClean && x.localPath !== destPath);
    filtered.unshift(entry);
    saveLocalIndex(filtered);
    return { ok: true, cached: false, item: entry, localPath: destPath };
}

function listLocalTracks() {
    const { items } = loadLocalIndex();
    return {
        ok: true,
        cacheDir: getCacheRootDir(),
        items,
    };
}

function deleteLocalTrack(idOrPath) {
    const { items } = loadLocalIndex();
    const target = items.find(x => x.id === idOrPath || x.localPath === idOrPath);
    if (target?.localPath && fs.existsSync(target.localPath)) {
        try { fs.unlinkSync(target.localPath); } catch {}
    }
    const next = items.filter(x => x.id !== idOrPath && x.localPath !== idOrPath);
    saveLocalIndex(next);
    return { ok: true, items: next };
}

function lookupAttributionByPath(filePath) {
    if (!filePath || typeof filePath !== 'string') return null;
    const norm = path.normalize(filePath).toLowerCase();
    const { items } = loadLocalIndex();
    return items.find(x => x.localPath && path.normalize(x.localPath).toLowerCase() === norm) || null;
}

function _pruneAuditionCache(dirPath, maxKeep = 25) {
    try {
        if (!fs.existsSync(dirPath)) return;
        const files = fs.readdirSync(dirPath)
            .map((name) => {
                const full = path.join(dirPath, name);
                try {
                    const st = fs.statSync(full);
                    return st.isFile() && !name.endsWith('.part') ? { full, mtimeMs: st.mtimeMs } : null;
                } catch {
                    return null;
                }
            })
            .filter(Boolean)
            .sort((a, b) => b.mtimeMs - a.mtimeMs);
        for (const stale of files.slice(maxKeep)) {
            try { fs.unlinkSync(stale.full); } catch {}
        }
    } catch {}
}

/**
 * Cache an audio preview temporarily under `_audition` so `<audio>` can play reliably
 * via `local-media://` when direct remote streaming is blocked, slow, or Range-less.
 */
async function auditionTrack(trackInput = {}) {
    const safeUrl = assertSafeAudioUrl(trackInput.url || trackInput.sourceUrl);
    const { items } = loadLocalIndex();
    const idClean = sanitizeFilenameSegment(trackInput.id || crypto.createHash('md5').update(safeUrl).digest('hex').slice(0, 10));
    const existing = items.find(x => (x.id === idClean || x.sourceUrl === safeUrl) && x.localPath && fs.existsSync(x.localPath));
    if (existing) {
        return { ok: true, cached: true, localPath: existing.localPath, url: safeUrl };
    }

    const urlHash8 = crypto.createHash('md5').update(safeUrl).digest('hex').slice(0, 8);
    const urlPath = new URL(safeUrl).pathname.toLowerCase();
    const ext = urlPath.endsWith('.wav') ? '.wav' : (urlPath.endsWith('.ogg') ? '.ogg' : '.mp3');
    const auditionDir = path.join(getCacheRootDir(), '_audition');
    fs.mkdirSync(auditionDir, { recursive: true });
    const auditionPath = path.join(auditionDir, `${idClean}_${urlHash8}${ext}`);
    try {
        if (fs.existsSync(auditionPath) && fs.statSync(auditionPath).size >= 2048) {
            return { ok: true, cached: true, localPath: auditionPath, url: safeUrl };
        }
    } catch {}

    await downloadBinaryHttps(safeUrl, auditionPath, 25000);
    _pruneAuditionCache(auditionDir, 25);
    return { ok: true, cached: false, localPath: auditionPath, url: safeUrl };
}

module.exports = {
    searchCatalog,
    downloadTrack,
    auditionTrack,
    listLocalTracks,
    deleteLocalTrack,
    lookupAttributionByPath,
    getCacheRootDir,
    normalizeLicenseInfo,
    assertSafeAudioUrl,
    isAllowedAudioHost,
    CURATED_STARTERS,
};
