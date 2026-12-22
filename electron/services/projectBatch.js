'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const VIDEO_EXTS = new Set(['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v', '.wmv', '.flv']);
const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif']);
const AUDIO_EXTS = new Set(['.mp3', '.wav', '.m4a', '.aac', '.flac', '.ogg', '.wma']);
const SRT_EXTS = new Set(['.srt', '.vtt', '.ass']);
const TXT_EXTS = new Set(['.txt']);

const SUPPORTED_CLI_DIMS = [
    { width: 1080, height: 1920, ratio: 9 / 16 },
    { width: 720, height: 1280, ratio: 9 / 16 },
    { width: 1920, height: 1080, ratio: 16 / 9 },
    { width: 1280, height: 720, ratio: 16 / 9 },
    { width: 1080, height: 1080, ratio: 1 },
    { width: 720, height: 720, ratio: 1 },
    { width: 1080, height: 1350, ratio: 4 / 5 },
];

function naturalCompare(a, b) {
    return String(a || '').localeCompare(String(b || ''), undefined, { numeric: true, sensitivity: 'base' });
}

function sanitizeExportName(raw, fallback = 'video') {
    const clean = String(raw || '')
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/^\.+|\.+$/g, '');
    return clean || fallback;
}

/**
 * Normalize desktop percentage (e.g. 20, 100, 150) vs CLI multiplier (0.2, 1.0, 1.5).
 */
function normalizeVolumeGain(rawValue, fallbackGain = undefined) {
    if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') {
        return fallbackGain;
    }
    const num = Number(rawValue);
    if (!Number.isFinite(num) || num < 0) return fallbackGain;
    if (num > 2.5) return Math.round((num / 100) * 1000) / 1000;
    return Math.round(num * 1000) / 1000;
}

function snapToSupportedDimensions(rawWidth, rawHeight, aspectHint = '') {
    let w = Number(rawWidth);
    let h = Number(rawHeight);
    if ((!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) && aspectHint) {
        const hint = String(aspectHint).trim();
        if (hint === '16:9') { w = 1920; h = 1080; }
        else if (hint === '1:1') { w = 1080; h = 1080; }
        else if (hint === '4:5') { w = 1080; h = 1350; }
        else if (hint === '3:4') { w = 1080; h = 1350; }
        else { w = 1080; h = 1920; }
    }
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
        return { width: 1080, height: 1920, snapped: false };
    }
    const exact = SUPPORTED_CLI_DIMS.find(d => d.width === Math.round(w) && d.height === Math.round(h));
    if (exact) return { width: exact.width, height: exact.height, snapped: false };

    const targetRatio = w / h;
    let best = SUPPORTED_CLI_DIMS[0];
    let bestScore = Infinity;
    for (const d of SUPPORTED_CLI_DIMS) {
        const ratioDiff = Math.abs(d.ratio - targetRatio);
        const resDiff = Math.abs(d.width - w) / 4000;
        const score = ratioDiff * 10 + resDiff;
        if (score < bestScore) {
            bestScore = score;
            best = d;
        }
    }
    return { width: best.width, height: best.height, snapped: true };
}

function parseDelimitedText(rawText, delimiterOverride = null) {
    const clean = String(rawText || '').replace(/^\uFEFF/, '');
    if (!clean.trim()) return { delimiter: ',', rows: [] };
    let delim = delimiterOverride;
    if (!delim) {
        const firstLine = clean.split(/\r?\n/)[0] || '';
        const tabCnt = (firstLine.match(/\t/g) || []).length;
        const commaCnt = (firstLine.match(/,/g) || []).length;
        delim = tabCnt >= commaCnt && tabCnt > 0 ? '\t' : ',';
    }
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;
    for (let i = 0; i < clean.length; i++) {
        const ch = clean[i];
        if (inQuotes) {
            if (ch === '"') {
                if (clean[i + 1] === '"') { field += '"'; i++; }
                else inQuotes = false;
            } else {
                field += ch;
            }
        } else if (ch === '"' && field.length === 0) {
            inQuotes = true;
        } else if (ch === delim) {
            row.push(field.trim());
            field = '';
        } else if (ch === '\r') {
            if (clean[i + 1] === '\n') i++;
            row.push(field.trim());
            if (row.some(c => c !== '')) rows.push(row);
            row = [];
            field = '';
        } else if (ch === '\n') {
            row.push(field.trim());
            if (row.some(c => c !== '')) rows.push(row);
            row = [];
            field = '';
        } else {
            field += ch;
        }
    }
    row.push(field.trim());
    if (row.some(c => c !== '')) rows.push(row);
    return { delimiter: delim, rows };
}

const TABLE_HEADER_MATCHERS = [
    { field: 'rowNum', re: /^(?:行号|序号|row|index|#)$/i },
    { field: 'templateRow', re: /^(?:母版行|模板行|母版|template_?row|sample_?row)$/i },
    { field: 'tabName', re: /^(?:标签|标签页|分组|tab|tab_?name|group)$/i },
    { field: 'exportName', re: /^(?:导出命名|导出名|文件名|输出名|name|filename|export_?name|task_?id|id)$/i },
    { field: 'videoPath', re: /^(?:视频|视频路径|背景|背景素材|素材|素材路径|bg|bg_?path|video|video_?path|media)$/i },
    { field: 'contentVideoPath', re: /^(?:内容视频|前景视频|画中画视频|content_?video|content_?video_?path)$/i },
    { field: 'audioPath', re: /^(?:音频|音频路径|人声|人声文件|配音|配音文件|audio|audio_?path|voice|voice_?path)$/i },
    { field: 'srtPath', re: /^(?:srt|srt路径|srt字幕|字幕文件|字幕路径|srt_?path)$/i },
    { field: 'txtPath', re: /^(?:文案文件|txt|txt路径|txt_?path)$/i },
    { field: 'bgmPath', re: /^(?:配乐|背景音乐|bgm|bgm_?path|music)$/i },
    { field: 'txtContent', re: /^(?:字幕文案|断行文案|口播文案|文案|txt_?content|text|subtitle_?text|script)$/i },
    { field: 'cardTitle', re: /^(?:卡片标题|覆层标题|标题|title|card_?title|overlay_?title)$/i },
    { field: 'cardBody', re: /^(?:卡片正文|覆层内容|正文|祈祷词|祷告词|body|card_?body|overlay_?body)$/i },
    { field: 'cardFooter', re: /^(?:卡片结尾|覆层结尾|结尾|cta|footer|card_?footer|overlay_?footer)$/i },
    { field: 'scrollTitle', re: /^(?:滚动标题|scroll_?title)$/i },
    { field: 'scrollText', re: /^(?:滚动正文|滚动内容|滚动文案|scroll_?text|scroll_?body)$/i },
    { field: 'duration', re: /^(?:时长|秒数|固定时长|duration|custom_?duration|seconds)$/i },
    { field: 'aspectRatio', re: /^(?:画幅|比例|aspect|aspect_?ratio)$/i },
    { field: 'bgVolume', re: /^(?:背景音量|原声音量|bg_?vol(?:ume)?|bg_?video_?volume)$/i },
    { field: 'bgmVolume', re: /^(?:配乐音量|bgm_?vol(?:ume)?)$/i },
    { field: 'voiceVolume', re: /^(?:人声音量|配音音量|voice_?vol(?:ume)?)$/i },
];

function _matchTableHeader(cell) {
    const clean = String(cell || '').trim().replace(/\s+/g, '');
    if (!clean) return '';
    for (const m of TABLE_HEADER_MATCHERS) {
        if (m.re.test(clean)) return m.field;
    }
    return '';
}

function parseBatchTableFile(tablePath) {
    const absTable = path.resolve(tablePath);
    if (!fs.existsSync(absTable)) {
        throw new Error(`批量表格文件不存在: ${absTable}`);
    }
    const raw = fs.readFileSync(absTable, 'utf8').replace(/^\uFEFF/, '');
    const ext = path.extname(absTable).toLowerCase();
    const baseDir = path.dirname(absTable);

    if (ext === '.json') {
        const parsed = JSON.parse(raw);
        const rows = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.rows) ? parsed.rows : (Array.isArray(parsed?.tasks) ? parsed.tasks : []));
        return { tablePath: absTable, baseDir, rows };
    }

    const { rows: matrix } = parseDelimitedText(raw, ext === '.tsv' ? '\t' : null);
    if (matrix.length === 0) {
        throw new Error(`批量表格内容为空: ${absTable}`);
    }
    const firstRow = matrix[0];
    const mappedFields = firstRow.map(_matchTableHeader);
    const hasHeader = mappedFields.filter(Boolean).length >= 1;
    const dataRows = hasHeader ? matrix.slice(1) : matrix;
    const headers = hasHeader ? mappedFields : ['videoPath', 'audioPath', 'srtPath', 'txtContent', 'cardTitle', 'cardBody', 'exportName'];

    const rows = [];
    for (let i = 0; i < dataRows.length; i++) {
        const r = dataRows[i];
        const obj = { _rowIndex: i };
        let nonEmpty = false;
        for (let ci = 0; ci < headers.length && ci < r.length; ci++) {
            const key = headers[ci];
            const val = String(r[ci] || '').trim();
            if (!key || val === '') continue;
            obj[key] = val;
            nonEmpty = true;
        }
        if (nonEmpty) rows.push(obj);
    }
    return { tablePath: absTable, baseDir, rows };
}

function formatCsvCell(val) {
    const s = String(val ?? '');
    if (/[",\r\n]/.test(s)) {
        return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
}

function loadProjectTemplate(projectPath, options = {}) {
    const absProj = path.resolve(projectPath);
    if (!fs.existsSync(absProj)) {
        throw new Error(`工程模板文件不存在: ${absProj}`);
    }
    let parsed = JSON.parse(fs.readFileSync(absProj, 'utf8').replace(/^\uFEFF/, ''));

    // Unwrap API/registry/vktpl envelopes seamlessly
    if (Array.isArray(parsed?.templates) && parsed.templates.length > 0 && !Array.isArray(parsed.tabs) && !Array.isArray(parsed.tasks)) {
        parsed = parsed.templates[0]?.projectData || parsed.templates[0];
    } else if (parsed?.projectData && typeof parsed.projectData === 'object') {
        parsed = { ...parsed.projectData, name: parsed.name || parsed.projectData.name };
    } else if (parsed?.project && typeof parsed.project === 'object') {
        parsed = parsed.project;
    } else if (parsed?.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data)) {
        parsed = parsed.data;
    }

    if (!parsed || typeof parsed !== 'object') {
        throw new Error('无效的日期贴/云端工程 JSON 结构');
    }

    const tabs = Array.isArray(parsed.tabs) && parsed.tabs.length > 0
        ? parsed.tabs
        : (Array.isArray(parsed.tasks) ? [{ id: 'default', name: parsed.name || path.parse(absProj).name, tasks: parsed.tasks }] : []);

    if (tabs.length === 0) {
        throw new Error('工程模板中未包含任何标签页或任务样本 (tabs / tasks 为空)');
    }

    let selectedTab = tabs[0];
    if (options.tab !== undefined && options.tab !== null && String(options.tab).trim() !== '') {
        const tabQuery = String(options.tab).trim();
        if (/^\d+$/.test(tabQuery)) {
            const idx = Number(tabQuery);
            const oneBased = idx >= 1 && idx <= tabs.length ? tabs[idx - 1] : tabs[idx];
            if (!oneBased) throw new Error(`找不到索引为 ${tabQuery} 的标签页（共 ${tabs.length} 个标签）`);
            selectedTab = oneBased;
        } else {
            const found = tabs.find(t => String(t.name || '').trim() === tabQuery)
                || tabs.find(t => String(t.name || '').toLowerCase().includes(tabQuery.toLowerCase()));
            if (!found) throw new Error(`找不到名称匹配「${tabQuery}」的标签页`);
            selectedTab = found;
        }
    }

    const templateTasks = Array.isArray(selectedTab.tasks) && selectedTab.tasks.length > 0
        ? selectedTab.tasks
        : (Array.isArray(parsed.tasks) ? parsed.tasks : []);

    if (templateTasks.length === 0) {
        throw new Error(`标签页「${selectedTab.name || 'default'}」里没有任何示例任务可供继承样式`);
    }

    return {
        projectPath: absProj,
        projectDir: path.dirname(absProj),
        portableRoot: parsed.portableRoot ? String(parsed.portableRoot) : '',
        portableRelativePaths: (parsed.portableRelativePaths && typeof parsed.portableRelativePaths === 'object')
            ? parsed.portableRelativePaths
            : {},
        projectName: String(parsed.name || selectedTab.name || path.parse(absProj).name).trim(),
        projectStyle: parsed.style && typeof parsed.style === 'object' ? parsed.style : {},
        exportOpts: parsed.exportOpts && typeof parsed.exportOpts === 'object' ? parsed.exportOpts : {},
        projectWatermarks: Array.isArray(parsed.watermarks) ? parsed.watermarks : null,
        selectedTab,
        allTabs: tabs.map((t, i) => ({ index: i + 1, id: t.id, name: t.name, taskCount: Array.isArray(t.tasks) ? t.tasks.length : 0 })),
        templateTasks,
    };
}

function _listFilesInDir(dirPath, extSet, { allowSubfolders = false } = {}) {
    if (!dirPath) return [];
    const abs = path.resolve(dirPath);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) {
        throw new Error(`目录不存在或不可访问: ${abs}`);
    }
    const items = [];
    const entries = fs.readdirSync(abs, { withFileTypes: true }).sort((a, b) => naturalCompare(a.name, b.name));
    for (const ent of entries) {
        if (ent.name.startsWith('.')) continue;
        const full = path.join(abs, ent.name);
        if (ent.isFile()) {
            const ext = path.extname(ent.name).toLowerCase();
            if (extSet.has(ext)) items.push({ name: ent.name, stem: path.parse(ent.name).name, path: full, isPoolDir: false });
        } else if (allowSubfolders && ent.isDirectory()) {
            const subFiles = fs.readdirSync(full, { withFileTypes: true })
                .filter(s => s.isFile() && extSet.has(path.extname(s.name).toLowerCase()))
                .sort((a, b) => naturalCompare(a.name, b.name));
            if (subFiles.length > 0) {
                items.push({ name: ent.name, stem: ent.name, path: full, isPoolDir: true });
            }
        }
    }
    return items;
}

function scanMaterialPairs(options = {}) {
    const { dir = '', videosDir = '', audiosDir = '', srtsDir = '', txtsDir = '', bgmDir = '' } = options;
    let videoItems = [];
    let audioItems = [];
    let srtItems = [];
    let txtItems = [];
    let bgmItems = [];

    if (dir) {
        const absDir = path.resolve(dir);
        if (!fs.existsSync(absDir) || !fs.statSync(absDir).isDirectory()) {
            throw new Error(`素材根目录不存在: ${absDir}`);
        }
        // Scan common subfolder conventions first (`videos`, `audios`, `srts`, `texts`, `bgm`), fallback to root dir flat scan
        const findSub = (names) => names.map(n => path.join(absDir, n)).find(p => fs.existsSync(p) && fs.statSync(p).isDirectory());
        const vSub = videosDir || findSub(['videos', 'video', '素材', '视频', 'bg']) || absDir;
        const aSub = audiosDir || findSub(['audios', 'audio', 'voice', 'voices', '音频', '人声', '配音']) || absDir;
        const sSub = srtsDir || findSub(['srts', 'srt', 'subtitles', '字幕']) || absDir;
        const tSub = txtsDir || findSub(['txts', 'txt', 'texts', 'scripts', '文案']) || absDir;
        const bSub = bgmDir || findSub(['bgm', 'music', '配乐']) || '';

        const vExts = new Set([...VIDEO_EXTS, ...IMAGE_EXTS]);
        videoItems = _listFilesInDir(vSub, vExts, { allowSubfolders: vSub !== absDir });
        audioItems = _listFilesInDir(aSub, AUDIO_EXTS);
        srtItems = _listFilesInDir(sSub, SRT_EXTS);
        txtItems = _listFilesInDir(tSub, TXT_EXTS);
        if (bSub) bgmItems = _listFilesInDir(bSub, AUDIO_EXTS);
    } else {
        const vExts = new Set([...VIDEO_EXTS, ...IMAGE_EXTS]);
        if (videosDir) videoItems = _listFilesInDir(videosDir, vExts, { allowSubfolders: true });
        if (audiosDir) audioItems = _listFilesInDir(audiosDir, AUDIO_EXTS);
        if (srtsDir) srtItems = _listFilesInDir(srtsDir, SRT_EXTS);
        if (txtsDir) txtItems = _listFilesInDir(txtsDir, TXT_EXTS);
        if (bgmDir) bgmItems = _listFilesInDir(bgmDir, AUDIO_EXTS);
    }

    const indexByStem = (arr) => {
        const m = new Map();
        for (const it of arr) {
            const k = it.stem.toLowerCase();
            if (!m.has(k)) m.set(k, it);
        }
        return m;
    };
    const vMap = indexByStem(videoItems);
    const sMap = indexByStem(srtItems);
    const tMap = indexByStem(txtItems);

    const rowCount = Math.max(audioItems.length, videoItems.length, srtItems.length, txtItems.length);
    const reuseVideos = options.reuseVideos !== false;
    const pairs = [];
    for (let i = 0; i < rowCount; i++) {
        const audio = audioItems[i] || null;
        const primaryStem = audio?.stem || srtItems[i]?.stem || videoItems[i]?.stem || txtItems[i]?.stem || `clip_${String(i + 1).padStart(2, '0')}`;
        const stemKey = primaryStem.toLowerCase();

        const matchedSrt = (audio && sMap.get(stemKey)) || srtItems[i] || null;
        const matchedTxt = (audio && tMap.get(stemKey)) || (matchedSrt && tMap.get(matchedSrt.stem.toLowerCase())) || txtItems[i] || null;
        let matchedVideo = (audio && vMap.get(stemKey)) || videoItems[i] || null;
        if (!matchedVideo && reuseVideos && videoItems.length > 0) {
            matchedVideo = videoItems[i % videoItems.length];
        }
        const matchedBgm = bgmItems.length > 0 ? bgmItems[i % bgmItems.length] : null;

        let txtContent = '';
        if (matchedTxt?.path) {
            try { txtContent = fs.readFileSync(matchedTxt.path, 'utf8').replace(/^\uFEFF/, '').trim(); } catch (_) {}
        }

        pairs.push({
            index: i,
            stem: primaryStem,
            videoPath: matchedVideo?.path || '',
            audioPath: audio?.path || '',
            srtPath: matchedSrt?.path || '',
            txtPath: matchedTxt?.path || '',
            txtContent,
            bgmPath: matchedBgm?.path || '',
        });
    }
    return {
        pairs,
        counts: {
            videos: videoItems.length,
            audios: audioItems.length,
            srts: srtItems.length,
            txts: txtItems.length,
            bgm: bgmItems.length,
        },
    };
}

function _extractOverlayTexts(overlays = []) {
    let cardTitle = '';
    let cardBody = '';
    let cardFooter = '';
    let scrollTitle = '';
    let scrollText = '';
    for (const ov of Array.isArray(overlays) ? overlays : []) {
        if (!ov || typeof ov !== 'object' || ov.disabled) continue;
        const t = String(ov.type || '').toLowerCase();
        if (t === 'scroll') {
            if (!scrollTitle && ov.scroll_title) scrollTitle = String(ov.scroll_title);
            if (!scrollText && ov.content) scrollText = String(ov.content);
        } else if (t === 'textcard' || t === 'xiaohua' || t === 'prayer' || t === 'flipper') {
            if (!cardTitle && (ov.title || ov.card_title)) cardTitle = String(ov.title || ov.card_title);
            if (!cardBody && (ov.body || ov.content || ov.text)) cardBody = String(ov.body || ov.content || ov.text);
            if (!cardFooter && (ov.footer || ov.cta)) cardFooter = String(ov.footer || ov.cta);
        }
    }
    return { cardTitle, cardBody, cardFooter, scrollTitle, scrollText };
}

function initBatchTableFromProject(options = {}) {
    const templateInfo = loadProjectTemplate(options.projectPath, { tab: options.tab });
    const outCsvPath = path.resolve(options.outCsvPath || 'batch.csv');
    fs.mkdirSync(path.dirname(outCsvPath), { recursive: true });

    const hasMediaArgs = Boolean(options.dir || options.videosDir || options.audiosDir || options.srtsDir || options.txtsDir || options.bgmDir);
    const scanned = hasMediaArgs ? scanMaterialPairs(options) : { pairs: [], counts: {} };
    const templateTasks = templateInfo.templateTasks;

    const headers = [
        '序号', '母版行', '导出命名', '视频路径', '音频路径', 'SRT路径', '字幕文案',
        '卡片标题', '卡片正文', '卡片结尾', '滚动标题', '滚动正文', '配乐路径', '时长', '画幅',
    ];

    const dataLines = [];
    if (scanned.pairs.length > 0 && !options.templateOnly) {
        scanned.pairs.forEach((pair, idx) => {
            const tplIdx = (idx % templateTasks.length) + 1;
            const tplTask = templateTasks[tplIdx - 1] || {};
            const ovTexts = _extractOverlayTexts(tplTask.overlays);
            const dur = Number(tplTask.customDuration || tplTask.duration || 0) || '';
            const ratio = tplTask.aspectRatio || '';
            const exportName = sanitizeExportName(pair.stem || `video_${String(idx + 1).padStart(2, '0')}`);

            dataLines.push([
                idx + 1,
                tplIdx,
                exportName,
                pair.videoPath,
                pair.audioPath,
                pair.srtPath,
                pair.txtContent,
                '', // 留空则继承母版标题或等 AI 填入
                '', // 留空则继承母版正文或等 AI 填入
                ovTexts.cardFooter ? '' : '',
                '',
                '',
                pair.bgmPath,
                dur,
                ratio,
            ]);
        });
    } else {
        // Export blank/example rows mirroring templateTasks so AI or human can fill paths
        templateTasks.forEach((tplTask, idx) => {
            const ovTexts = _extractOverlayTexts(tplTask.overlays);
            const dur = Number(tplTask.customDuration || tplTask.duration || 0) || '';
            const ratio = tplTask.aspectRatio || '';
            dataLines.push([
                idx + 1,
                idx + 1,
                sanitizeExportName(tplTask.exportName || tplTask.baseName || `video_${String(idx + 1).padStart(2, '0')}`),
                '',
                '',
                '',
                tplTask.txtContent || '',
                ovTexts.cardTitle,
                ovTexts.cardBody,
                ovTexts.cardFooter,
                ovTexts.scrollTitle,
                ovTexts.scrollText,
                '',
                dur,
                ratio,
            ]);
        });
    }

    const csvText = '\uFEFF' + [headers, ...dataLines]
        .map(row => row.map(formatCsvCell).join(','))
        .join('\r\n') + '\r\n';
    fs.writeFileSync(outCsvPath, csvText, 'utf8');

    return {
        ok: true,
        csvPath: outCsvPath,
        projectName: templateInfo.projectName,
        tabName: templateInfo.selectedTab.name || 'default',
        templateRowsCount: templateTasks.length,
        rowCount: dataLines.length,
        materialCounts: scanned.counts,
        allTabs: templateInfo.allTabs,
    };
}

function _crossPlatformBasename(rawPath) {
    let s = String(rawPath || '').trim();
    if (!s) return '';
    if (/^(?:local-media|file):\/\//i.test(s)) {
        try {
            s = decodeURIComponent(s.replace(/^(?:local-media|file):\/\/+/i, '').split('?')[0].split('#')[0]);
        } catch (_) {}
    }
    const normalized = s.replace(/\\/g, '/').replace(/\/+$/, '');
    const idx = normalized.lastIndexOf('/');
    return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}

function _isNativeExistingPath(candidatePath) {
    if (!candidatePath) return false;
    try {
        return fs.existsSync(candidatePath);
    } catch (_) {
        return false;
    }
}

function _collectRelinkSearchDirs(tplInfo, rowBaseDir, options = {}) {
    const dirs = [];
    const seen = new Set();
    const addDir = (d) => {
        if (!d) return;
        const resolved = path.resolve(d);
        if (!seen.has(resolved) && _isNativeExistingPath(resolved)) {
            seen.add(resolved);
            dirs.push(resolved);
        }
    };
    const roleSubdirs = [
        '背景素材', '人声音频', '背景音乐', '字幕', '覆层素材', '前景素材', '原始素材',
        'videos', 'video', '素材', '视频', 'bg',
        'audios', 'audio', '人声', '配音', 'voice',
        'bgm', 'music', '配乐',
        'srts', 'srt', 'texts', 'txt', 'media', 'assets',
    ];
    const addWithRoles = (root) => {
        if (!root) return;
        addDir(root);
        for (const sub of roleSubdirs) addDir(path.join(root, sub));
    };

    if (rowBaseDir) addWithRoles(rowBaseDir);
    if (options.dir) addWithRoles(options.dir);
    if (options.videosDir) addDir(options.videosDir);
    if (options.audiosDir) addDir(options.audiosDir);
    if (options.srtsDir) addDir(options.srtsDir);
    if (options.txtsDir) addDir(options.txtsDir);
    if (options.bgmDir) addDir(options.bgmDir);
    if (options.bgm) addDir(path.dirname(path.resolve(options.bgm)));
    if (tplInfo?.projectDir) {
        addWithRoles(tplInfo.projectDir);
        const parentDir = path.dirname(tplInfo.projectDir);
        if (parentDir && parentDir !== tplInfo.projectDir) {
            addWithRoles(parentDir);
        }
    }
    return dirs;
}

function _resolveAssetCrossPlatform(rawSpec, preferredBaseDir, searchDirs = [], tplInfo = null) {
    let raw = String(rawSpec || '').trim();
    if (!raw) return { resolved: '', found: false, relinked: false, via: '' };

    if (/^(?:local-media|file):\/\//i.test(raw)) {
        try {
            let p = decodeURIComponent(raw.replace(/^(?:local-media|file):\/\/+/i, '').split('?')[0].split('#')[0]);
            if (/^\/[a-zA-Z]:/.test(p)) p = p.slice(1);
            raw = p;
        } catch (_) {}
    }

    // 1. Check portable relative asset map saved by projectPackager.js
    const relMap = tplInfo?.portableRelativePaths || {};
    const projectRoot = tplInfo?.projectDir
        ? (path.basename(tplInfo.projectDir) === 'Reels工程' ? path.dirname(tplInfo.projectDir) : tplInfo.projectDir)
        : '';
    const relKey = relMap[raw] || relMap[raw.replace(/\\/g, '/')] || relMap[raw.toLowerCase()];
    if (relKey) {
        for (const root of [projectRoot, tplInfo?.projectDir, preferredBaseDir].filter(Boolean)) {
            const candidate = path.resolve(root, ...String(relKey).split('/'));
            if (_isNativeExistingPath(candidate)) {
                return { resolved: candidate, found: true, relinked: candidate !== raw, via: 'portable_relative' };
            }
        }
    }

    // 2. Check native path (relative paths resolved against preferredBaseDir / projectRoot / projectDir)
    const isWindowsStyle = /^[a-zA-Z]:[\\/]/.test(raw) || raw.includes('\\');
    if (path.isAbsolute(raw) && _isNativeExistingPath(raw)) {
        return { resolved: raw, found: true, relinked: false, via: 'exact' };
    }
    if (!path.isAbsolute(raw) && !isWindowsStyle) {
        for (const base of [preferredBaseDir, projectRoot, tplInfo?.projectDir].filter(Boolean)) {
            const candidate = path.resolve(base, raw);
            if (_isNativeExistingPath(candidate)) {
                return { resolved: candidate, found: true, relinked: false, via: 'relative' };
            }
        }
    }

    // 3. Cross-machine basename relinking (e.g. Windows path C:\Users\alice\bg.mp4 on Linux -> local projectDir/背景素材/bg.mp4)
    const baseName = _crossPlatformBasename(raw);
    if (baseName) {
        for (const dir of searchDirs) {
            const candidate = path.join(dir, baseName);
            if (_isNativeExistingPath(candidate)) {
                return { resolved: candidate, found: true, relinked: true, via: 'basename_relink' };
            }
        }
    }

    return { resolved: '', found: false, relinked: false, via: 'missing' };
}

function _resolveMaybeDirToClipPool(rawSpec, baseDir, searchDirs = [], tplInfo = null) {
    if (!rawSpec) return { bgPath: '', bgClipPool: [], missingParts: [], relinkedCount: 0 };
    const parts = String(rawSpec).split(/[;|]/).map(s => s.trim()).filter(Boolean);
    const expanded = [];
    const missingParts = [];
    let relinkedCount = 0;
    for (const part of parts) {
        const res = _resolveAssetCrossPlatform(part, baseDir, searchDirs, tplInfo);
        if (!res.found) {
            missingParts.push(part);
            continue;
        }
        if (res.relinked) relinkedCount++;
        if (fs.statSync(res.resolved).isDirectory()) {
            const clips = _listFilesInDir(res.resolved, new Set([...VIDEO_EXTS, ...IMAGE_EXTS])).map(f => f.path);
            expanded.push(...clips);
        } else {
            expanded.push(res.resolved);
        }
    }
    if (expanded.length > 1) {
        return { bgPath: expanded[0], bgClipPool: expanded, missingParts, relinkedCount };
    }
    return { bgPath: expanded[0] || '', bgClipPool: [], missingParts, relinkedCount };
}

function _applyRowTextsToOverlays(overlays, row) {
    const cloned = JSON.parse(JSON.stringify(Array.isArray(overlays) ? overlays : []));
    const hasCardText = Boolean(row.cardTitle || row.cardBody || row.cardFooter);
    const hasScrollText = Boolean(row.scrollTitle || row.scrollText);

    return cloned.map(ov => {
        if (!ov || typeof ov !== 'object') return ov;
        const type = String(ov.type || '').toLowerCase();
        if (hasScrollText && type === 'scroll') {
            if (row.scrollTitle !== undefined && row.scrollTitle !== '') ov.scroll_title = row.scrollTitle;
            if (row.scrollText !== undefined && row.scrollText !== '') ov.content = row.scrollText;
        }
        if (hasCardText && (type === 'textcard' || type === 'xiaohua' || type === 'prayer' || type === 'flipper')) {
            if (row.cardTitle !== undefined && row.cardTitle !== '') {
                if ('title' in ov || ov.type === 'textcard' || ov.type === 'prayer') ov.title = row.cardTitle;
                if ('card_title' in ov) ov.card_title = row.cardTitle;
            }
            if (row.cardBody !== undefined && row.cardBody !== '') {
                if ('body' in ov) ov.body = row.cardBody;
                if ('content' in ov || !('body' in ov)) ov.content = row.cardBody;
                if ('text' in ov && ov.type === 'xiaohua') ov.text = row.cardBody;
            }
            if (row.cardFooter !== undefined && row.cardFooter !== '') {
                if ('footer' in ov || ov.cta !== undefined) ov.footer = row.cardFooter;
                if ('cta' in ov) ov.cta = row.cardFooter;
            }
        }
        // Strip expired host blob/local-media urls from image/decor overlays safely
        for (const k of ['imagePath', 'src', 'mediaPath']) {
            if (typeof ov[k] === 'string' && ov[k].startsWith('blob:')) {
                delete ov[k];
            }
        }
        return ov;
    });
}

function _buildEvenSegments(text, totalDurationSec = 10) {
    const clean = String(text || '').replace(/\\n/g, '\n').trim();
    if (!clean) return [];
    const lines = clean.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const chunks = lines.length > 0 ? lines : [clean];
    const dur = Math.max(1, Number(totalDurationSec) || 10);
    const step = dur / chunks.length;
    return chunks.map((line, i) => ({
        start: Math.round(i * step * 1000) / 1000,
        end: Math.round((i + 1) * step * 1000) / 1000,
        text: line,
    }));
}

function buildCliTasksFromProjectAndTable(options = {}) {
    const tplInfo = loadProjectTemplate(options.projectPath, { tab: options.tab });
    const templateTasks = tplInfo.templateTasks;

    let tableData;
    if (options.tablePath) {
        tableData = parseBatchTableFile(options.tablePath);
    } else if (options.dir || options.videosDir || options.audiosDir || options.srtsDir) {
        const scanned = scanMaterialPairs(options);
        tableData = {
            baseDir: path.resolve(options.dir || options.videosDir || options.audiosDir || process.cwd()),
            rows: scanned.pairs.map((p, i) => ({
                _rowIndex: i,
                templateRow: (i % templateTasks.length) + 1,
                exportName: p.stem,
                videoPath: p.videoPath,
                audioPath: p.audioPath,
                srtPath: p.srtPath,
                txtPath: p.txtPath,
                txtContent: p.txtContent,
                bgmPath: p.bgmPath,
            })),
        };
    } else {
        throw new Error('请传入 --table <batch.csv> 或素材目录 (--dir / --videos / --audios)');
    }

    if (!tableData.rows.length) {
        throw new Error('批量表格或素材目录中没有可处理的有效行');
    }

    const workDir = path.resolve(options.tasksDir || fs.mkdtempSync(path.join(os.tmpdir(), 'videokit_proj_batch_')));
    fs.mkdirSync(workDir, { recursive: true });
    const outDir = path.resolve(options.outputDir || path.join(workDir, 'out'));

    const warnings = [];
    const missingAssets = [];
    const relinkedAssets = [];
    const usedExportNames = new Set();
    const taskFiles = [];
    const builtTasksSummary = [];
    const projExportRes = String(tplInfo.exportOpts?.resolution || '');
    const projDimsMatch = projExportRes.match(/^(\d+)x(\d+)$/i);
    const defaultProjW = projDimsMatch ? Number(projDimsMatch[1]) : null;
    const defaultProjH = projDimsMatch ? Number(projDimsMatch[2]) : null;

    tableData.rows.forEach((row, idx) => {
        const rawTplNum = Number(row.templateRow || options.sampleRow || ((idx % templateTasks.length) + 1));
        const tplIdx = Number.isFinite(rawTplNum) && rawTplNum >= 1
            ? (rawTplNum - 1) % templateTasks.length
            : (idx % templateTasks.length);
        const tpl = templateTasks[tplIdx] || templateTasks[0];

        const rowBaseDir = tableData.baseDir || tplInfo.projectDir;
        const searchDirs = _collectRelinkSearchDirs(tplInfo, rowBaseDir, options);

        const recordMissing = (field, rawPath, required) => {
            if (!rawPath) return;
            missingAssets.push({
                row: idx + 1,
                task: row.exportName || `row_${idx + 1}`,
                field,
                rawPath,
                required: Boolean(required),
            });
        };

        let bgPath = '';
        let bgClipPool = [];
        if (row.videoPath) {
            const bgRes = _resolveMaybeDirToClipPool(row.videoPath, rowBaseDir, searchDirs, tplInfo);
            bgPath = bgRes.bgPath;
            bgClipPool = bgRes.bgClipPool;
            if (bgRes.relinkedCount > 0) {
                relinkedAssets.push({ row: idx + 1, field: 'videoPath', from: row.videoPath, to: bgPath });
            }
            for (const missPart of bgRes.missingParts) {
                recordMissing('videoPath', missPart, true);
            }
        } else if (Array.isArray(tpl.bgClipPool) && tpl.bgClipPool.length > 0) {
            for (const rawClip of tpl.bgClipPool) {
                const clipRes = _resolveAssetCrossPlatform(rawClip, tplInfo.projectDir, searchDirs, tplInfo);
                if (clipRes.found) {
                    bgClipPool.push(clipRes.resolved);
                    if (clipRes.relinked) relinkedAssets.push({ row: idx + 1, field: 'bgClipPool', from: rawClip, to: clipRes.resolved });
                } else {
                    recordMissing('bgClipPool', rawClip, true);
                    warnings.push(`第 ${idx + 1} 行继承母版的 bgClipPool 素材缺失: ${rawClip}`);
                }
            }
            bgPath = bgClipPool[0] || '';
        } else if (tpl.bgPath || tpl.videoPath) {
            const rawTplBg = tpl.bgPath || tpl.videoPath;
            const bgRes = _resolveAssetCrossPlatform(rawTplBg, tplInfo.projectDir, searchDirs, tplInfo);
            if (bgRes.found) {
                if (fs.statSync(bgRes.resolved).isDirectory()) {
                    const expanded = _resolveMaybeDirToClipPool(bgRes.resolved, tplInfo.projectDir, searchDirs, tplInfo);
                    bgPath = expanded.bgPath;
                    bgClipPool = expanded.bgClipPool;
                } else {
                    bgPath = bgRes.resolved;
                }
                if (bgRes.relinked) {
                    relinkedAssets.push({ row: idx + 1, field: 'bgPath', from: rawTplBg, to: bgPath });
                }
            } else {
                recordMissing('bgPath', rawTplBg, true);
                warnings.push(`第 ${idx + 1} 行继承母版的 bgPath 不存在于当前机器，已清理失效路径: ${rawTplBg}`);
            }
        }

        const resolveSecondaryPath = (overrideVal, tplVal, fieldLabel, isExplicitCliOverride = false) => {
            const raw = overrideVal || tplVal || '';
            if (!raw) return '';
            const preferredBase = (overrideVal && !isExplicitCliOverride) ? rowBaseDir : tplInfo.projectDir;
            const res = _resolveAssetCrossPlatform(raw, preferredBase, searchDirs, tplInfo);
            if (res.found) {
                if (res.relinked) {
                    relinkedAssets.push({ row: idx + 1, field: fieldLabel, from: raw, to: res.resolved });
                }
                return res.resolved;
            }
            const isExplicit = Boolean(overrideVal || isExplicitCliOverride);
            if (isExplicit || options.strictPaths) {
                recordMissing(fieldLabel, raw, true);
                return '';
            }
            recordMissing(fieldLabel, raw, false);
            warnings.push(`第 ${idx + 1} 行继承母版的 ${fieldLabel} 不存在于当前机器，已自动忽略: ${raw}`);
            return '';
        };

        const audioPath = row.audioPath
            ? resolveSecondaryPath(row.audioPath, '', 'audioPath')
            : resolveSecondaryPath('', tpl.audioPath, 'audioPath');

        let srtPath = '';
        if (row.srtPath) {
            srtPath = resolveSecondaryPath(row.srtPath, '', 'srtPath');
        } else if (!row.txtContent && !row.audioPath && tpl.srtPath) {
            srtPath = resolveSecondaryPath('', tpl.srtPath, 'srtPath');
        }

        const bgmPath = options.bgm
            ? resolveSecondaryPath(options.bgm, '', 'bgmPath', true)
            : resolveSecondaryPath(row.bgmPath, tpl.bgmPath, 'bgmPath');
        const contentVideoPath = resolveSecondaryPath(row.contentVideoPath, tpl.contentVideoPath, 'contentVideoPath');

        const baseSlug = sanitizeExportName(
            row.exportName || (audioPath ? path.parse(audioPath).name : '') || (bgPath ? path.parse(bgPath).name : '') || `task_${String(idx + 1).padStart(3, '0')}`
        );
        let uniqueSlug = baseSlug;
        let suffix = 2;
        while (usedExportNames.has(uniqueSlug.toLowerCase())) {
            uniqueSlug = `${baseSlug}_${suffix++}`;
        }
        usedExportNames.add(uniqueSlug.toLowerCase());
        for (const m of missingAssets) {
            if (m.row === idx + 1 && (!row.exportName || m.task === row.exportName)) {
                m.task = uniqueSlug;
            }
        }

        const dims = snapToSupportedDimensions(
            options.width || tpl.targetWidth || defaultProjW,
            options.height || tpl.targetHeight || defaultProjH,
            row.aspectRatio || tpl.aspectRatio || tplInfo.exportOpts?.aspectRatio || ''
        );
        if (dims.snapped) {
            warnings.push(`第 ${idx + 1} 行分辨率已自动适配为 CLI 支持的 ${dims.width}x${dims.height}`);
        }

        const subStyle = {
            ...(tplInfo.projectStyle || {}),
            ...(tpl.style || {}),
            ...(tpl.subtitleStyle || {}),
        };
        if (options.fallbackFont) {
            const baseFont = String(subStyle.font_family || 'Arial').trim();
            if (!baseFont.toLowerCase().includes(String(options.fallbackFont).toLowerCase())) {
                subStyle.font_family = `${baseFont}, ${options.fallbackFont}`;
            }
        }

        const overlays = _applyRowTextsToOverlays(tpl.overlays || [], row).map((ov, ovIdx) => {
            if (!ov || typeof ov !== 'object') return ov;
            const nextOv = { ...ov };
            for (const pathKey of ['image_path', 'imagePath', 'src', 'mediaPath']) {
                if (typeof nextOv[pathKey] === 'string' && nextOv[pathKey].trim() && !/^(data:|https?:)/i.test(nextOv[pathKey])) {
                    const ovRes = _resolveAssetCrossPlatform(nextOv[pathKey], tplInfo.projectDir, searchDirs, tplInfo);
                    if (ovRes.found) {
                        if (ovRes.relinked) relinkedAssets.push({ row: idx + 1, field: `overlays[${ovIdx}].${pathKey}`, from: nextOv[pathKey], to: ovRes.resolved });
                        nextOv[pathKey] = ovRes.resolved;
                    } else if (options.strictPaths) {
                        recordMissing(`overlays[${ovIdx}].${pathKey}`, nextOv[pathKey], true);
                    } else {
                        recordMissing(`overlays[${ovIdx}].${pathKey}`, nextOv[pathKey], false);
                        warnings.push(`第 ${idx + 1} 行覆层图片不存在于当前机器，已清理: ${nextOv[pathKey]}`);
                        delete nextOv[pathKey];
                    }
                }
            }
            if (options.fallbackFont && String(nextOv.type || '').toLowerCase() === 'scroll') {
                const baseOvFont = String(nextOv.font_family || 'Kalam').trim();
                if (!baseOvFont.toLowerCase().includes(String(options.fallbackFont).toLowerCase())) {
                    nextOv.font_family = `${baseOvFont}, ${options.fallbackFont}`;
                }
            }
            return nextOv;
        });
        const rawDur = Number(row.duration || tpl.customDuration || tpl.duration || 0);
        const noVoiceDur = !audioPath
            ? (Number(options.noVoiceDuration) > 0 ? Number(options.noVoiceDuration) : (rawDur > 0 ? rawDur : 10))
            : undefined;

        let segments = [];
        if (!srtPath) {
            if (row.txtContent) {
                let estDur = rawDur || 10;
                if (audioPath && typeof options.probeDurationFn === 'function') {
                    const probed = options.probeDurationFn(audioPath);
                    if (probed > 0) estDur = probed;
                }
                segments = _buildEvenSegments(row.txtContent, estDur);
            } else if (!row.audioPath && Array.isArray(tpl.segments) && tpl.segments.length > 0 && !row.cardBody) {
                segments = tpl.segments;
            }
        }

        const voiceVolume = normalizeVolumeGain(row.voiceVolume ?? tpl.voiceVolume, undefined);
        const bgVolume = normalizeVolumeGain(row.bgVolume ?? tpl.bgVideoVolume ?? tpl.bgVolume, 0);
        const bgmVolume = normalizeVolumeGain(row.bgmVolume ?? tpl.bgmVolume, undefined);

        const rawWatermarks = Array.isArray(tpl.watermarks) && tpl.watermarks.length > 0
            ? tpl.watermarks
            : (Array.isArray(tplInfo.projectWatermarks) ? tplInfo.projectWatermarks : undefined);
        const taskWatermarks = Array.isArray(rawWatermarks)
            ? rawWatermarks.map((wm, wmIdx) => {
                if (!wm || typeof wm !== 'object') return wm;
                const nextWm = { ...wm };
                if (typeof nextWm.imagePath === 'string' && nextWm.imagePath.trim() && !/^(data:|https?:)/i.test(nextWm.imagePath)) {
                    const wmRes = _resolveAssetCrossPlatform(nextWm.imagePath, tplInfo.projectDir, searchDirs, tplInfo);
                    if (wmRes.found) {
                        if (wmRes.relinked) relinkedAssets.push({ row: idx + 1, field: `watermarks[${wmIdx}].imagePath`, from: nextWm.imagePath, to: wmRes.resolved });
                        nextWm.imagePath = wmRes.resolved;
                    } else if (options.strictPaths) {
                        recordMissing(`watermarks[${wmIdx}].imagePath`, nextWm.imagePath, true);
                    } else {
                        recordMissing(`watermarks[${wmIdx}].imagePath`, nextWm.imagePath, false);
                        warnings.push(`第 ${idx + 1} 行水印图片不存在于当前机器: ${nextWm.imagePath}`);
                    }
                }
                return nextWm;
            })
            : undefined;

        if (!bgPath && bgClipPool.length === 0 && !contentVideoPath) {
            warnings.push(`第 ${idx + 1} 行 (${uniqueSlug}) 缺少视频/背景路径，渲染前请在表格中补充「视频路径」`);
        }

        const outFile = path.join(outDir, `${uniqueSlug}.mp4`);
        const resolvedFps = options.fps && [24, 25, 30].includes(Number(options.fps))
            ? Number(options.fps)
            : ([24, 25, 30].includes(Number(tplInfo.exportOpts?.fps)) ? Number(tplInfo.exportOpts.fps) : 30);
        const resolvedQuality = (options.quality && ['high', 'medium', 'low'].includes(String(options.quality).toLowerCase()))
            ? String(options.quality).toLowerCase()
            : (['high', 'medium', 'low'].includes(String(tplInfo.exportOpts?.quality || '').toLowerCase())
                ? String(tplInfo.exportOpts.quality).toLowerCase()
                : 'medium');

        const cliTask = {
            id: uniqueSlug,
            fromProject: true,
            preserveProjectWatermarks: true,
            projectSource: path.basename(tplInfo.projectPath),
            width: dims.width,
            height: dims.height,
            fps: resolvedFps,
            quality: resolvedQuality,
            ...(options.crf !== undefined && options.crf !== null && options.crf !== '' ? { crf: Number(options.crf) } : {}),
            ...(options.videoBitrate ? { videoBitrate: options.videoBitrate } : {}),
            ...(options.audioBitrate ? { audioBitrate: options.audioBitrate } : {}),
            ...(bgPath ? { bgPath } : {}),
            ...(bgClipPool.length > 1 ? { bgClipPool } : {}),
            ...(contentVideoPath ? { contentVideoPath } : {}),
            ...(audioPath ? { audioPath } : {}),
            ...(bgmPath ? { bgmPath } : {}),
            ...(srtPath ? { srtPath } : {}),
            ...(segments.length > 0 ? { segments } : {}),
            subtitle: subStyle,
            ...(tpl._subtitlePreset ? { preset: tpl._subtitlePreset } : {}),
            overlays,
            ...(taskWatermarks !== undefined ? { watermarks: taskWatermarks } : {}),
            ...(noVoiceDur ? { noVoiceDuration: noVoiceDur } : {}),
            ...(voiceVolume !== undefined ? { voiceVolume } : {}),
            ...(bgVolume !== undefined ? { bgVolume } : {}),
            ...(bgmVolume !== undefined ? { bgmVolume } : {}),
            ...(tpl.intro_preset ? { intro_preset: tpl.intro_preset } : {}),
            output: outFile,
        };

        const taskFileName = `task_${String(idx + 1).padStart(3, '0')}_${uniqueSlug}.json`;
        const taskFilePath = path.join(workDir, taskFileName);
        fs.writeFileSync(taskFilePath, JSON.stringify(cliTask, null, 2), 'utf8');
        taskFiles.push(taskFileName);
        builtTasksSummary.push({
            index: idx + 1,
            templateRow: tplIdx + 1,
            taskFile: taskFilePath,
            output: outFile,
            hasBg: Boolean(bgPath || bgClipPool.length || contentVideoPath),
            hasAudio: Boolean(audioPath),
            hasSrt: Boolean(srtPath),
            segmentCount: segments.length,
        });
    });

    const fatalMissing = missingAssets.filter(m => m.required || options.strictPaths);
    if (fatalMissing.length > 0) {
        const checklist = fatalMissing
            .map(m => `- 第 ${m.row} 行 (${m.task}) [${m.field}]: ${m.rawPath}`)
            .join('\n');
        throw new Error(`套工程失败：检测到 ${fatalMissing.length} 个必需素材在当前机器缺失（请补充文件、放入工程/素材目录或修正表格路径）：\n${checklist}`);
    }

    const manifestPath = path.join(workDir, 'manifest.json');
    const manifestObj = {
        batch_id: sanitizeExportName(tplInfo.projectName, 'project-batch'),
        source_project: tplInfo.projectPath,
        tab: tplInfo.selectedTab.name || 'default',
        tasks: taskFiles,
    };
    fs.writeFileSync(manifestPath, JSON.stringify(manifestObj, null, 2), 'utf8');

    return {
        ok: true,
        workDir,
        manifestPath,
        outputDir: outDir,
        projectName: templateInfoSafeName(tplInfo),
        tabName: tplInfo.selectedTab.name || 'default',
        taskCount: taskFiles.length,
        tasks: builtTasksSummary,
        relinkedCount: relinkedAssets.length,
        relinkedAssets,
        missingCount: missingAssets.length,
        missingAssets,
        warnings: [...new Set(warnings)],
    };
}

function templateInfoSafeName(tplInfo) {
    return tplInfo.projectName || '云端工程';
}

module.exports = {
    naturalCompare,
    sanitizeExportName,
    normalizeVolumeGain,
    snapToSupportedDimensions,
    parseBatchTableFile,
    loadProjectTemplate,
    scanMaterialPairs,
    initBatchTableFromProject,
    buildCliTasksFromProjectAndTable,
};
