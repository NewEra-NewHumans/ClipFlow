'use strict';

/**
 * VideoKit Batch Table AI Copilot Service (electron/services/table-copilot.js)
 *
 * Powers the bottom-bar AI Copilot inside the Batch Table ("批量表格").
 * Capabilities:
 *   1. Authoritative 40-column Batch Table Parameter Knowledge Schema (incl. Intro Opener & Sticker/GIF)
 *   2. Real disk scanning for Audio sets (subfolders OR speaker-prefixed tracks + paired .txt/.srt)
 *      and Material sets (single-clip sets OR multi-clip bgClipPool folders)
 *   3. Proactive count-mismatch detection (e.g. 10 audio sets vs 13 material sets) with 5 pairing strategies:
 *      - sequential_reuse
 *      - random_mix_keep_order (keeps script order 1..N intact while mixing voice speakers!)
 *      - specific_mix_keep_order (mix only user-specified speakers/indices, keeping script order intact)
 *      - single_voice (use one specific speaker or TTS voice)
 *      - trim_to_audio (build only matched min sets)
 *   4. RFC-4180 CSV / TSV / pasted multi-line & Google Sheets parser (UTF-8 / BOM / GB18030 auto-decode)
 *      with Chinese/English smart column mapping & headerless inference
 *   5. Dual-brain planner: Gemini LLM when keys exist + rock-solid deterministic offline Chinese NLU
 */

const fs = require('fs');
const path = require('path');

const settingsService = require('./settings');
const geminiService = require('./gemini');

const AUDIO_EXTS = new Set(['.mp3', '.wav', '.m4a', '.aac', '.flac', '.ogg', '.wma']);
const VIDEO_EXTS = new Set(['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v', '.wmv', '.flv']);
const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif']);
const CSV_EXTS = new Set(['.csv', '.tsv', '.txt']);

// ═══════════════════════════════════════════════════════════════════════════
// 1. 批量表格 40 列全参数专家知识库（供 AI 识别、解释与精准操盘）
// ═══════════════════════════════════════════════════════════════════════════
const BATCH_TABLE_PARAM_SCHEMA = Object.freeze([
    // ── 基础与模板列 ──
    { key: 'insertClips', label: '🎬 插入素材 (B-Roll)', group: '基础与模板', role: '在正片停顿点或指定时间插入 B-Roll 画面，支持固定时长或按停顿自动插入，插入音频可选保留主音/混入/静音。', aliases: ['插入素材', 'b-roll', 'broll', '插片', '停顿插入'] },
    { key: '_subtitlePreset', label: 'T字幕效果', group: '基础与模板', role: '每行独立的底部/画面逐词 T 字幕预设（含 457 款内置与自定义样式，支持底框描边、小光点划过、圣诞爆款等），可批量应用或随机分配。', aliases: ['t字幕', 't字幕效果', '字幕预设', '字幕样式', 'subtitle'] },
    { key: 'scrollPreset', label: '滚动字幕效果', group: '基础与模板', role: '每行独立的滚动字幕样式预设（sc-01 ~ sc-308，切换样式时自动保留本行滚动正文文案不覆盖）。', aliases: ['滚动字幕', '滚动字幕效果', '滚动样式', '滚动效果', 'scroll'] },
    { key: '_overlayPresetName', label: '覆层预设', group: '基础与模板', role: '一键套用整组覆层模板（含 34 套团队平铺祈祷模板 br-01~br-76、菲律宾爆款、圣诞套件、我的预设），可选择保留各自文案。', aliases: ['覆层预设', '覆层模板', '卡片模板', '平铺模板', '团队模板', 'overlay'] },
    { key: 'intro_preset', label: '🎬 开场效果', group: '基础与模板', role: '每行独立的片头开场动画（149+ 款，含光环倒计时、红幕布拉开、圣诞/跨年故事开场），修改后自动同步开启主界面开场总开关并支持批量/随机分配。', aliases: ['开场', '开场效果', '片头', '倒计时开场', 'intro', 'opener'] },
    { key: 'sticker_kind', label: '🎄 小图标 / 本地GIF', group: '基础与模板', role: '每行独立的画面动态小图标（225+ 款节日/信仰/红雀/白鸽/霓虹字）或「我的本地 GIF 收藏库」动图，修改后自动同步主界面小图标总开关并支持随机分配。', aliases: ['小图标', '图标', '贴纸', '动图', 'gif', 'sticker', 'icon'] },
    { key: 'customDuration', label: '时长(s)', group: '基础与模板', role: '控制成片总时长：留空为自动跟随人声/视频时长；填入数字（如 10）为固定时长（无语音做小话视频时不够会自动循环背景素材）。', aliases: ['时长', '视频时长', '固定时长', '无语音时长', 'duration'] },
    { key: 'exportName', label: '导出命名', group: '基础与模板', role: '单行自定义输出文件名；留空时按全局「导出命名规则」（如 AI 首句中文含上下篇、日期序号、素材名、音频名）自动生成。', aliases: ['导出命名', '文件名', '输出名', '命名', 'exportname'] },
    // ── 封面层 ──
    { key: 'cover_media', label: '封面素材', group: '视频封面', role: '开启视频片头封面并指定封面底图/视频（留空则取正片第 1 帧）。', aliases: ['封面素材', '封面图', 'cover'] },
    { key: 'cover_text', label: '封面文案', group: '视频封面', role: '封面大字主标题文本，双击可配置封面样式。', aliases: ['封面文案', '封面标题'] },
    // ── 画面基础层 ──
    { key: 'hookFile', label: '前置Hook', group: '画面基础', role: '拼接在正片最前面的 1~3 秒黄金抓人钩子片段，留空则直接从正片开始。', aliases: ['前置hook', 'hook', '钩子', '片头视频'] },
    { key: 'bgPath', label: '背景素材', group: '画面基础', role: '主背景视频或图片路径；可单素材循环，也可切换为多素材拼贴模式，重复素材会自动标黄提示。', aliases: ['背景', '背景素材', '底片', '素材', 'bg'] },
    { key: 'bgClipPool', label: '背景片段池', group: '画面基础', role: '多素材循环拼接池（bgMode=multi）：指定一个文件夹或多个视频片段，按顺序或随机无缝拼接铺满整条人声时长。', aliases: ['背景片段池', '片段池', '素材池', '多片段', '拼接', 'clippool'] },
    { key: 'bgClipSettings', label: '背景池剪辑', group: '画面基础', role: '为背景片段池中的每个视频单独设置截取起止秒数（如 0-4s）。', aliases: ['背景池剪辑', '片段截取'] },
    { key: 'bgScale', label: '背景缩放 (%)', group: '画面基础', role: '背景画面放大/缩小百分比（默认 100%，范围 50~300%，可用于轻微放大去黑边或去水印）。', aliases: ['背景缩放', '画面缩放', 'bgscale'] },
    { key: 'bgDurScale', label: '背景时长 (%)', group: '画面基础', role: '背景视频变速缩放百分比（100% 原速，>100% 变慢拉长，<100% 加快）。', aliases: ['背景时长', '背景变速', 'bgdurscale'] },
    { key: 'bgVideoVolume', label: '背景音量倍率 (%)', group: '画面基础', role: '背景视频原声音量百分比（0% 为静音，100% 为原音，做祷告配音视频时常设为 0%~20%）。', aliases: ['背景音量', '背景原声', 'bg音量', 'bgvol'] },
    { key: 'bgmPath', label: '配乐 (BGM / 音量 / 起点)', group: '画面基础', role: '背景音乐文件（或随机配乐池）、配乐音量百分比（常用 15%~35%）及从第几秒开始播放，支持无版权曲库。', aliases: ['配乐', 'bgm', '背景音乐', '音乐', '配乐音量'] },
    // ── 内容视频层 ──
    { key: 'contentVideoPath', label: '内容视频（含时间段/裁切/毛玻璃/缩放/位置/音量）', group: '内容视频', role: '画中画或横转竖前景内容视频：可设置起止截取(cvTrim)、裁切百分比(cvCrop)、毛玻璃背景模糊与亮度(cvBlurBg)、缩放(cvScale)、XY 位置(cvPos)和独立音量(cvVol)。', aliases: ['内容视频', '毛玻璃', '裁切', '画中画', 'cv'] },
    // ── 人声与音频层 ──
    { key: 'aiScript', label: '人声-原文案', group: '人声与音频', role: '供 AI 改写或润色前的原始文案底稿。', aliases: ['原文案', 'ai原文案', 'aiscript'] },
    { key: 'ttsText', label: '人声-配音文案', group: '人声与音频', role: '直接送给 ElevenLabs / 微软 Edge TTS 合成人声 MP3 的英文/多语种口播稿。', aliases: ['配音文案', 'tts文案', 'ttstext'] },
    { key: 'txtContent', label: '人声-断行文案', group: '人声与音频', role: '逐句字幕断行稿，也是语音听译强制对齐生成精准 SRT 时间轴的基准文本。', aliases: ['断行文案', '字幕文案', '人声断行', 'txtcontent'] },
    { key: 'ttsVoiceId', label: '人声-配音音色', group: '人声与音频', role: 'TTS 朗读音色 ID（如微软 edge:en-US-AndrewMultilingualNeural 或 ElevenLabs 音色名）。', aliases: ['配音音色', '音色', '声音', '牧师声音', 'voice'] },
    { key: 'srtPath', label: '人声-SRT字幕', group: '人声与音频', role: '逐词/逐句时间轴 .srt 文件，可手动拖入或通过「一键对齐字幕」自动生成。', aliases: ['srt', 'srt字幕', '时间轴'] },
    { key: 'audioPath', label: '人声-音频文件', group: '人声与音频', role: '配音音频文件（.mp3/.wav 等），决定默认视频时长及字幕听译对齐的音频源。', aliases: ['音频', '人声', '配音文件', '人声文件', 'audio'] },
    { key: 'voiceVolume', label: '人声-音频音量 (%)', group: '人声与音频', role: '单行朗读人声音量调节百分比（默认 100%）。', aliases: ['人声音量', '配音音量', 'voicevol'] },
    { key: 'audioDurScale', label: '人声-音频变速 (%)', group: '人声与音频', role: '朗读人声语速调节（如 95% 稍快，105% 稍慢）。', aliases: ['人声变速', '语速', '音频变速'] },
    // ── 覆层与滚动文案层 ──
    { key: 'pip', label: '图像覆层', group: '覆层与文案', role: '每行独立叠加的额外图片/视频贴图层。', aliases: ['图像覆层', 'pip', '图片层'] },
    { key: 'overlay_title', label: '覆层标题 (卡片标题)', group: '覆层与文案', role: '文字卡片 / 团队平铺祈祷卡的大标题文本。', aliases: ['覆层标题', '卡片标题', '大标题', 'title'] },
    { key: 'overlay_body', label: '覆层内容 (卡片正文)', group: '覆层与文案', role: '文字卡片 / 团队平铺祈祷卡的正文祈祷词文本。', aliases: ['覆层内容', '卡片正文', '正文', 'body'] },
    { key: 'overlay_footer', label: '覆层结尾 (CTA)', group: '覆层与文案', role: '文字卡片底部的互动引导语（如 Type Amen）。', aliases: ['覆层结尾', '结尾', 'cta', 'footer'] },
    { key: 'overlay_flipper', label: '卡片翻转 (启用/间隔/行数/效果/循环/过渡)', group: '覆层与文案', role: '让长段文字卡片按指定行数与秒数自动翻页切换（支持淡入/滑动/缩放等过渡效果与循环）。', aliases: ['翻转', '翻页', '翻转间隔', '翻转行数', 'flipper'] },
    { key: 'scroll_title', label: '滚动标题', group: '覆层与文案', role: '滚动字幕层顶部固定标题文案。', aliases: ['滚动标题', 'scroll_title'] },
    { key: 'scroll_body', label: '滚动内容 (滚动正文)', group: '覆层与文案', role: '滚动字幕层的主祈祷文/朗读长文，对齐时选「选列：[滚动字幕正文]」即可驱动逐词高亮跟读。', aliases: ['滚动内容', '滚动正文', '滚动文案', 'scroll_body'] },
    { key: 'subtitleTime', label: '字幕时间', group: '覆层与文案', role: '控制字幕显示为全时段还是按指定秒数分段切换。', aliases: ['字幕时间', '分段显示'] },
    // ── 高级流水线与对齐 ──
    { key: 'align_pipeline', label: '听译对齐 (模型/选列/语种/一键/并发/全标签对齐)', group: '高级流水线', role: '支持 Gladia/Deepgram/Groq/Whisper 多语种识别（英语/菲律宾语/法语/阿语/海地语/柬埔寨语/缅甸语等），可单标签、并发或全标签一键对齐生成跟读高亮时间轴。', aliases: ['对齐', '听译', '一键对齐', '全标签对齐', '语种', '识别语言'] },
]);

function explainBatchTableParameter(query = '') {
    const q = String(query || '').trim().toLowerCase();
    if (!q || /全部参数|有哪些列|所有列|参数说明|你能做什|怎么用/.test(q)) {
        const byGroup = new Map();
        for (const p of BATCH_TABLE_PARAM_SCHEMA) {
            if (!byGroup.has(p.group)) byGroup.set(p.group, []);
            byGroup.get(p.group).push(`**${p.label}**`);
        }
        const lines = [];
        for (const [grp, labels] of byGroup.entries()) {
            lines.push(`- **${grp}**：${labels.join('、')}`);
        }
        return `我对批量表格里的 **全部 ${BATCH_TABLE_PARAM_SCHEMA.length} 项列与参数** 了如指掌：\n${lines.join('\n')}\n\n你可以直接告诉我路径建套装、拖入/粘贴 CSV 或文案自动按序填写、批量换 **开场效果 / 小图标 / 本地GIF / 34套平铺模板 / 滚动字幕**，或者直接问我任意一列的作用！`;
    }
    const hits = BATCH_TABLE_PARAM_SCHEMA.filter(p => (
        p.label.toLowerCase().includes(q)
        || p.key.toLowerCase().includes(q)
        || p.aliases.some(a => q.includes(a) || a.includes(q))
    ));
    if (hits.length === 0) return '';
    return hits.slice(0, 4).map(h => `📌 **${h.label}**（${h.group}）\n${h.role}`).join('\n\n');
}

// ═══════════════════════════════════════════════════════════════════════════
// 2. 自然排序与安全路径提取
// ═══════════════════════════════════════════════════════════════════════════
function naturalSort(a, b) {
    return String(a || '').localeCompare(String(b || ''), undefined, { numeric: true, sensitivity: 'base' });
}

function isSafeLocalPath(rawPath) {
    const clean = String(rawPath || '').trim().replace(/^["'「『【]+|["'」』】]+$/g, '');
    if (!clean || clean.includes('\x00')) return false;
    return /^[a-zA-Z]:[\\/]/.test(clean) || clean.startsWith('/') || clean.startsWith('\\\\');
}

/**
 * Extract Windows or POSIX local file/folder paths embedded in Chinese natural language text.
 * Handles spaces inside folder names (e.g. `C:\Users\User\Downloads\ElevenLabs_Pro\1212 测试文案`)
 * by probing fs.existsSync progressively from longest candidate down to shortest!
 */
function extractLocalPathsFromMessage(message = '') {
    const text = String(message || '');
    const results = [];
    const seen = new Set();

    // 1. Explicit quoted paths first
    const quotedRe = /["'`]([a-zA-Z]:[\\/][^"'`\r\n]+|\/[^"'`\r\n]+)["'`]/g;
    let m;
    while ((m = quotedRe.exec(text)) !== null) {
        const p = m[1].trim();
        if (p && !seen.has(p.toLowerCase())) {
            seen.add(p.toLowerCase());
            results.push({ path: p, exists: _safeExists(p) });
        }
    }

    // 2. Unquoted Windows drive paths (e.g., C:\... or D:\... stopping before next drive letter, sentence punctuation, or multi-space breaks)
    const driveStarts = [];
    const driveRe = /[a-zA-Z]:[\\/]/g;
    while ((m = driveRe.exec(text)) !== null) {
        driveStarts.push(m.index);
    }
    for (let i = 0; i < driveStarts.length; i++) {
        const start = driveStarts[i];
        const nextStart = i + 1 < driveStarts.length ? driveStarts[i + 1] : text.length;
        const rawSlice = text.slice(start, nextStart);
        // Never split inside folder names like "D:\AI素材库\1213\新素材_整理好" or "1212 测试文案"!
        // Split only on hard non-path delimiters (newlines, Chinese/ASCII punctuation, pipes, or 2+ spaces).
        const baseSeg = rawSlice
            .split(/[\r\n,，。；;！？!?|]|\s{2,}/)[0]
            .trim()
            .replace(/[)\]）】》"'`：:]+$/, '');
        if (!baseSeg) continue;
        // Probe fs.existsSync from longest candidate down to shortest (preserves spaces inside real folder names!)
        let bestPath = baseSeg;
        let foundExisting = _safeExists(bestPath);
        if (!foundExisting) {
            const tokens = baseSeg.split(/\s+/);
            for (let len = tokens.length - 1; len >= 1; len--) {
                const cand = tokens.slice(0, len).join(' ').replace(/[)\]）】》"'`：:]+$/, '');
                if (_safeExists(cand)) {
                    bestPath = cand;
                    foundExisting = true;
                    break;
                }
            }
        }
        // Fallback when user had zero spaces between path and trailing Chinese command (e.g. "D:\...\新素材_整理好帮我建工程")
        if (!foundExisting) {
            const lastSep = Math.max(bestPath.lastIndexOf('\\'), bestPath.lastIndexOf('/'));
            const maxTrim = Math.min(28, Math.max(0, bestPath.length - lastSep - 2));
            for (let trim = 1; trim <= maxTrim; trim++) {
                const cand = bestPath.slice(0, bestPath.length - trim).trim();
                if (_safeExists(cand)) {
                    bestPath = cand;
                    foundExisting = true;
                    break;
                }
            }
        }
        // If path still doesn't exist on disk, trim obvious trailing space + Chinese instruction clauses cleanly
        if (!foundExisting) {
            bestPath = baseSeg
                .replace(/\s+(?:素材\d*套?.*|音频\d*套?.*|文案.*|帮我.*|给我.*|请.*|然后.*|还有.*|并且.*)$/, '')
                .replace(/[)\]）】》"'`：:]+$/, '')
                .trim();
        }
        const key = bestPath.toLowerCase();
        if (bestPath && !seen.has(key)) {
            seen.add(key);
            results.push({ path: bestPath, exists: foundExisting });
        }
    }
    return results;
}

function _safeExists(p) {
    try { return Boolean(p && fs.existsSync(p)); } catch (_) { return false; }
}

function _safeStat(p) {
    try { return p ? fs.statSync(p) : null; } catch (_) { return null; }
}

function _readTextFileSmart(filePath) {
    const buf = fs.readFileSync(filePath);
    // Check UTF-8 BOM
    if (buf.length >= 3 && buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF) {
        return buf.slice(3).toString('utf8');
    }
    const utf8 = buf.toString('utf8');
    // Heuristic: if replacement char appears (typical GBK/GB18030 Chinese Excel CSV), decode via gb18030
    if (utf8.includes('\uFFFD') && typeof TextDecoder !== 'undefined') {
        try {
            return new TextDecoder('gb18030').decode(buf);
        } catch (_) {}
    }
    return utf8;
}

// ═══════════════════════════════════════════════════════════════════════════
// 3. 音频套数 / 素材套数 实盘智能扫盘器
// ═══════════════════════════════════════════════════════════════════════════
function _extractSpeakerGroupKey(fileName) {
    const base = path.basename(fileName, path.extname(fileName)).trim();
    // Pattern 1: "老牧师_01" / "Ava-03" / "马克男 12" -> speaker is leading text before numeric track index
    let m = base.match(/^([^\d_\-\s][^_\-]{0,24})[_\-\s]+0*\d+$/);
    if (m) return m[1].trim();
    // Pattern 2: "01_老牧师" / "12-Ava" -> speaker is trailing text after numeric index
    m = base.match(/^0*\d+[_\-\s]+([^\d_\-\s].{0,24})$/);
    if (m) return m[1].trim();
    return '';
}

function _extractTrackNumber(fileName, fallbackIdx = 0) {
    const base = path.basename(fileName, path.extname(fileName));
    const matches = base.match(/\d+/g);
    if (matches && matches.length > 0) {
        return parseInt(matches[matches.length - 1], 10);
    }
    return fallbackIdx + 1;
}

function scanAudioSetsFolder(folderPath) {
    const abs = path.resolve(String(folderPath || '').trim());
    const st = _safeStat(abs);
    if (!st || !st.isDirectory()) {
        throw new Error(`音频目录不存在或不是文件夹: ${abs}`);
    }
    const entries = fs.readdirSync(abs, { withFileTypes: true }).filter(e => !e.name.startsWith('.'));
    const subDirs = entries.filter(e => e.isDirectory()).sort((a, b) => naturalSort(a.name, b.name));
    const directFiles = entries.filter(e => e.isFile()).map(e => e.name).sort(naturalSort);

    const sets = [];
    const readDirAudioSet = (dirPath, setName) => {
        const files = fs.readdirSync(dirPath, { withFileTypes: true })
            .filter(e => e.isFile() && !e.name.startsWith('.'))
            .map(e => e.name)
            .sort(naturalSort);
        const audioFiles = files.filter(f => AUDIO_EXTS.has(path.extname(f).toLowerCase()));
        const txtByBase = new Map();
        const srtByBase = new Map();
        for (const f of files) {
            const ext = path.extname(f).toLowerCase();
            const stem = path.basename(f, ext).toLowerCase();
            if (ext === '.txt') txtByBase.set(stem, path.join(dirPath, f));
            else if (ext === '.srt') srtByBase.set(stem, path.join(dirPath, f));
        }
        const tracks = audioFiles.map((f, idx) => {
            const full = path.join(dirPath, f);
            const stem = path.basename(f, path.extname(f)).toLowerCase();
            const txtPath = txtByBase.get(stem) || '';
            const srtPath = srtByBase.get(stem) || '';
            let text = '';
            if (txtPath) {
                try { text = _readTextFileSmart(txtPath).trim(); } catch (_) {}
            }
            return {
                index: idx,
                trackNum: _extractTrackNumber(f, idx),
                fileName: f,
                audioPath: full,
                txtPath,
                srtPath,
                text,
            };
        });
        return {
            name: setName,
            voiceName: setName,
            dirPath,
            trackCount: tracks.length,
            tracks,
        };
    };

    // Layout A: Subfolders contain audio sets (each subfolder = 1 voice / 1 audio set)
    for (const d of subDirs) {
        const setObj = readDirAudioSet(path.join(abs, d.name), d.name);
        if (setObj.trackCount > 0) sets.push(setObj);
    }

    // Layout B/C: Flat folder audio files
    if (sets.length === 0) {
        const flatSet = readDirAudioSet(abs, path.basename(abs));
        if (flatSet.trackCount > 0) {
            const bySpeaker = new Map();
            let groupedCount = 0;
            for (const tr of flatSet.tracks) {
                const spk = _extractSpeakerGroupKey(tr.fileName);
                if (spk) {
                    groupedCount++;
                    if (!bySpeaker.has(spk)) bySpeaker.set(spk, []);
                    bySpeaker.get(spk).push(tr);
                }
            }
            if (bySpeaker.size >= 2 && groupedCount >= Math.floor(flatSet.trackCount * 0.6)) {
                for (const [spk, tracks] of bySpeaker.entries()) {
                    tracks.sort((a, b) => (a.trackNum - b.trackNum) || naturalSort(a.fileName, b.fileName));
                    sets.push({ name: spk, voiceName: spk, dirPath: abs, trackCount: tracks.length, tracks });
                }
            } else {
                sets.push(flatSet);
            }
        }
    }

    // Check if root directory also has a shared CSV/TXT script file
    const sharedScriptFile = directFiles.find(f => CSV_EXTS.has(path.extname(f).toLowerCase()));
    return {
        folderPath: abs,
        setCount: sets.length,
        totalTracks: sets.reduce((s, it) => s + it.trackCount, 0),
        voiceNames: sets.map(s => s.voiceName),
        sharedScriptPath: sharedScriptFile ? path.join(abs, sharedScriptFile) : '',
        sets,
    };
}

function scanMaterialSetsFolder(folderPath) {
    const abs = path.resolve(String(folderPath || '').trim());
    const st = _safeStat(abs);
    if (!st || !st.isDirectory()) {
        throw new Error(`素材目录不存在或不是文件夹: ${abs}`);
    }
    const entries = fs.readdirSync(abs, { withFileTypes: true }).filter(e => !e.name.startsWith('.'));
    const subDirs = entries.filter(e => e.isDirectory()).sort((a, b) => naturalSort(a.name, b.name));
    const directMedia = entries
        .filter(e => e.isFile() && (VIDEO_EXTS.has(path.extname(e.name).toLowerCase()) || IMAGE_EXTS.has(path.extname(e.name).toLowerCase())))
        .map(e => path.join(abs, e.name))
        .sort(naturalSort);

    const sets = [];
    for (const d of subDirs) {
        const subAbs = path.join(abs, d.name);
        const subEnts = fs.readdirSync(subAbs, { withFileTypes: true }).filter(e => !e.name.startsWith('.'));
        const nestedDirs = subEnts.filter(e => e.isDirectory()).sort((a, b) => naturalSort(a.name, b.name));
        const directClips = subEnts
            .filter(e => e.isFile() && (VIDEO_EXTS.has(path.extname(e.name).toLowerCase()) || IMAGE_EXTS.has(path.extname(e.name).toLowerCase())))
            .map(e => path.join(subAbs, e.name))
            .sort(naturalSort);

        if (nestedDirs.length > 0) {
            // Nested sub-subfolders => each sub-subfolder is a multi-clip bgClipPool for one task!
            const units = [];
            for (const nd of nestedDirs) {
                const ndAbs = path.join(subAbs, nd.name);
                const ndClips = fs.readdirSync(ndAbs, { withFileTypes: true })
                    .filter(e => e.isFile() && !e.name.startsWith('.') && (VIDEO_EXTS.has(path.extname(e.name).toLowerCase()) || IMAGE_EXTS.has(path.extname(e.name).toLowerCase())))
                    .map(e => path.join(ndAbs, e.name))
                    .sort(naturalSort);
                if (ndClips.length > 0) {
                    units.push({ name: nd.name, bgMode: ndClips.length > 1 ? 'multi' : 'single', primaryPath: ndClips[0], clipPaths: ndClips, clipPoolDir: ndAbs });
                }
            }
            if (units.length > 0) {
                sets.push({ name: d.name, dirPath: subAbs, unitCount: units.length, isMultiClipUnits: true, units });
                continue;
            }
        }
        if (directClips.length > 0) {
            const units = directClips.map(p => ({
                name: path.basename(p, path.extname(p)),
                bgMode: 'single',
                primaryPath: p,
                clipPaths: [p],
                clipPoolDir: '',
            }));
            sets.push({ name: d.name, dirPath: subAbs, unitCount: units.length, isMultiClipUnits: false, units });
        }
    }

    if (sets.length === 0 && directMedia.length > 0) {
        sets.push({
            name: path.basename(abs),
            dirPath: abs,
            unitCount: directMedia.length,
            isMultiClipUnits: false,
            units: directMedia.map(p => ({
                name: path.basename(p, path.extname(p)),
                bgMode: 'single',
                primaryPath: p,
                clipPaths: [p],
                clipPoolDir: '',
            })),
        });
    }

    return {
        folderPath: abs,
        setCount: sets.length,
        totalUnits: sets.reduce((s, it) => s + it.unitCount, 0),
        setNames: sets.map(s => s.name),
        sets,
    };
}

// ═══════════════════════════════════════════════════════════════════════════
// 4. 套装配对与多音频混音保文案顺序引擎（核心解决 10音频 vs 13素材）
// ═══════════════════════════════════════════════════════════════════════════
function _seededRand(seedInt) {
    let x = (Number(seedInt) || 1234567) >>> 0;
    return () => {
        x ^= x << 13; x >>>= 0;
        x ^= x >>> 17; x >>>= 0;
        x ^= x << 5; x >>>= 0;
        return (x >>> 0) / 4294967296;
    };
}

/**
 * Build deterministic multi-tab set pairing plan from scanned audio sets & material sets.
 * Strategies:
 *  - sequential_reuse: Extra material sets reuse audio sets 1..K in order
 *  - random_mix_keep_order: For each extra material set, row i KEEPS script/slot i in exact original order,
 *    randomly drawing track i's audio from different voice sets so every mixed set has varied voices!
 *  - specific_mix_keep_order: Like random_mix_keep_order, restricted to user-specified voice indices/names!
 *  - single_voice: Extra sets (or all sets if applyToAll=true) use ONE specified audio set (or TTS voice)!
 *  - trim_to_audio: Only create min(audioSets, materialSets) sets!
 */
function buildSetPairingPlan(audioScan, materialScan, options = {}) {
    const audioSets = Array.isArray(audioScan?.sets) ? audioScan.sets : [];
    const matSets = Array.isArray(materialScan?.sets) ? materialScan.sets : [];
    if (!audioSets.length && !matSets.length) {
        throw new Error('音频目录与素材目录均为空，无法生成套装方案');
    }
    const strategy = String(options.strategy || 'sequential_reuse').trim();
    const applyMixToAll = Boolean(options.applyToAll);
    const seed = Number(options.seed) || 20261214;
    const rand = _seededRand(seed);

    // Resolve user-specified voice indices/names if provided
    let allowedAudioIndices = audioSets.map((_, idx) => idx);
    if (Array.isArray(options.voiceSelectors) && options.voiceSelectors.length > 0 && audioSets.length > 0) {
        const picked = [];
        for (const sel of options.voiceSelectors) {
            const raw = String(sel || '').trim();
            if (!raw) continue;
            if (/^\d+$/.test(raw)) {
                const i0 = parseInt(raw, 10) - 1;
                if (i0 >= 0 && i0 < audioSets.length && !picked.includes(i0)) picked.push(i0);
            } else {
                const lower = raw.toLowerCase();
                const hit = audioSets.findIndex(s => s.voiceName.toLowerCase().includes(lower) || s.name.toLowerCase().includes(lower));
                if (hit >= 0 && !picked.includes(hit)) picked.push(hit);
            }
        }
        if (picked.length > 0) allowedAudioIndices = picked;
    }

    const targetSetCount = strategy === 'trim_to_audio' && audioSets.length > 0 && matSets.length > 0
        ? Math.min(audioSets.length, matSets.length)
        : Math.max(matSets.length, audioSets.length);

    const baseScriptTracks = audioSets[0]?.tracks || [];
    const tabs = [];

    for (let sIdx = 0; sIdx < targetSetCount; sIdx++) {
        const matSet = matSets.length > 0 ? matSets[sIdx % matSets.length] : null;
        const isExtraBeyondAudio = audioSets.length > 0 && sIdx >= audioSets.length;
        let audioSourceLabel = '';
        let assignedTracks = [];

        if (audioSets.length === 0) {
            audioSourceLabel = options.ttsVoiceId ? `TTS:${options.ttsVoiceId}` : '无音频(定长循环)';
        } else if (!isExtraBeyondAudio && !applyMixToAll) {
            const aSet = audioSets[sIdx];
            audioSourceLabel = aSet.voiceName;
            assignedTracks = aSet.tracks.map(t => ({ ...t, fromVoice: aSet.voiceName }));
        } else if (strategy === 'single_voice') {
            const aSet = audioSets[allowedAudioIndices[0] || 0];
            audioSourceLabel = `${aSet.voiceName}(指定单音色)`;
            assignedTracks = aSet.tracks.map(t => ({ ...t, fromVoice: aSet.voiceName }));
        } else if (strategy === 'random_mix_keep_order' || strategy === 'specific_mix_keep_order') {
            // 严格保持文案序号 1..N 不变！每行 i 从候选音色池随机抽一个对应序号 i 的音频，尽量避免连续两行同一人声
            const poolIndices = allowedAudioIndices.length > 0 ? allowedAudioIndices : audioSets.map((_, i) => i);
            const maxRows = Math.max(
                matSet?.unitCount || 0,
                ...poolIndices.map(pi => audioSets[pi]?.trackCount || 0),
                baseScriptTracks.length
            );
            const usedVoices = new Set();
            let prevVoiceIdx = -1;
            for (let rowIdx = 0; rowIdx < maxRows; rowIdx++) {
                // Find audio sets in pool that have a track at rowIdx (or fallback modulo)
                let candidates = poolIndices.filter(pi => pi !== prevVoiceIdx);
                if (candidates.length === 0) candidates = poolIndices;
                const chosenIdx = candidates[Math.floor(rand() * candidates.length)];
                prevVoiceIdx = chosenIdx;
                const chosenSet = audioSets[chosenIdx];
                usedVoices.add(chosenSet.voiceName);
                const tr = chosenSet.tracks[rowIdx] || chosenSet.tracks[rowIdx % Math.max(1, chosenSet.tracks.length)];
                // Preserve exact script text from canonical slot `rowIdx` when present
                const canonicalText = (baseScriptTracks[rowIdx]?.text) || tr?.text || '';
                assignedTracks.push({
                    ...(tr || {}),
                    index: rowIdx,
                    text: canonicalText,
                    fromVoice: chosenSet.voiceName,
                });
            }
            const voicePreview = [...usedVoices].slice(0, 3).join('+');
            audioSourceLabel = `混音(${voicePreview}${usedVoices.size > 3 ? '等' : ''}·文案顺序不变)`;
        } else {
            // sequential_reuse
            const reuseIdx = sIdx % audioSets.length;
            const aSet = audioSets[reuseIdx];
            audioSourceLabel = `${aSet.voiceName}(顺序复用)`;
            assignedTracks = aSet.tracks.map(t => ({ ...t, fromVoice: aSet.voiceName }));
        }

        const rowCount = Math.max(assignedTracks.length, matSet?.unitCount || 0, 1);
        const rows = [];
        for (let r = 0; r < rowCount; r++) {
            const matUnit = matSet?.units?.length ? matSet.units[r % matSet.units.length] : null;
            const tr = assignedTracks.length ? assignedTracks[r % assignedTracks.length] : null;
            rows.push({
                rowIndex: r,
                bgMode: matUnit?.bgMode || 'single',
                bgPath: matUnit?.primaryPath || '',
                bgClipPool: matUnit?.bgMode === 'multi' ? (matUnit.clipPaths || []) : [],
                clipPoolDir: matUnit?.clipPoolDir || '',
                audioPath: tr?.audioPath || '',
                srtPath: tr?.srtPath || '',
                txtPath: tr?.txtPath || '',
                text: tr?.text || '',
                fromVoice: tr?.fromVoice || '',
                ttsVoiceId: options.ttsVoiceId || '',
            });
        }

        const tabNum = String(sIdx + 1).padStart(2, '0');
        const matLabel = matSet?.name || `素材${tabNum}`;
        tabs.push({
            setIndex: sIdx + 1,
            tabName: `${tabNum}_${matLabel}_${audioSourceLabel}`.slice(0, 48),
            materialSetName: matLabel,
            materialDir: matSet?.dirPath || '',
            audioSourceLabel,
            isExtraMixed: isExtraBeyondAudio,
            rowCount: rows.length,
            rows,
        });
    }

    return {
        strategy,
        tabCount: tabs.length,
        totalRows: tabs.reduce((s, t) => s + t.rowCount, 0),
        tabs,
    };
}

// ═══════════════════════════════════════════════════════════════════════════
// 5. CSV / TSV / 剪贴板多行文案 智能解析与自动列映射
// ═══════════════════════════════════════════════════════════════════════════
function parseDelimitedText(rawText, delimiterOverride = '') {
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
                else { inQuotes = false; }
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

const HEADER_FIELD_MATCHERS = [
    { field: 'tabGroup', re: /^(?:分组|标签|标签页|套|套系|tab|set|group|folder)$/i },
    { field: 'exportName', re: /^(?:导出名|导出命名|文件名|输出名|任务编号|编号|序号|name|filename|export_?name|id|task_?id)$/i },
    { field: 'scroll_title', re: /^(?:滚动标题|scroll_?title)$/i },
    { field: 'scroll_body', re: /^(?:滚动内容|滚动正文|滚动文案|scroll_?body|scroll_?text)$/i },
    { field: 'overlay_title', re: /^(?:覆层标题|卡片标题|标题|英文标题|大标题|title|headline|hook_?title)$/i },
    { field: 'overlay_body', re: /^(?:覆层内容|卡片正文|正文|英文正文|英文文案|文案|祷告词|祈祷词|内容|body|content|prayer|script|text|copy)$/i },
    { field: 'overlay_footer', re: /^(?:覆层结尾|卡片结尾|结尾|cta|footer)$/i },
    { field: 'txtContent', re: /^(?:断行文案|人声断行|字幕文案|txt_?content|subtitle_?text)$/i },
    { field: 'aiScript', re: /^(?:原文案|人声原文案|ai_?script)$/i },
    { field: 'ttsText', re: /^(?:配音文案|人声配音文案|tts_?text)$/i },
    { field: 'ttsVoiceId', re: /^(?:音色|配音音色|声音|配音员|voice|speaker|tts_?voice)$/i },
    { field: 'audioPath', re: /^(?:音频|音频路径|人声|人声文件|配音|audio|audio_?path|voice_?path)$/i },
    { field: 'bgPath', re: /^(?:背景|背景素材|素材|素材路径|视频|视频路径|bg|bg_?path|video|material)$/i },
    { field: 'bgmPath', re: /^(?:配乐|背景音乐|bgm|music|bgm_?path)$/i },
    { field: 'hookFile', re: /^(?:前置hook|hook|钩子|hook_?path)$/i },
    { field: 'customDuration', re: /^(?:时长|秒数|duration|seconds|len)$/i },
    { field: 'subtitlePreset', re: /^(?:t字幕|t字幕效果|字幕样式|字幕预设|subtitle_?preset|sub_?style)$/i },
    { field: 'scrollPreset', re: /^(?:滚动样式|滚动效果|滚动预设|scroll_?preset|scroll_?style)$/i },
    { field: 'overlayPreset', re: /^(?:覆层预设|覆层模板|模板|样式|卡片模板|平铺模板|template|overlay_?preset|preset)$/i },
    { field: 'intro_preset', re: /^(?:开场|开场效果|片头|intro|opener|intro_?preset)$/i },
    { field: 'sticker_kind', re: /^(?:小图标|图标|贴纸|gif|sticker|icon|sticker_?kind)$/i },
];

function _matchHeaderField(headerCell) {
    const clean = String(headerCell || '').trim().replace(/\s+/g, '');
    if (!clean) return '';
    for (const m of HEADER_FIELD_MATCHERS) {
        if (m.re.test(clean)) return m.field;
    }
    const lower = clean.toLowerCase();
    if (lower.includes('开场') || lower.includes('intro')) return 'intro_preset';
    if (lower.includes('小图标') || lower.includes('sticker') || lower.includes('gif')) return 'sticker_kind';
    if (lower.includes('滚动') && lower.includes('标')) return 'scroll_title';
    if (lower.includes('滚动') && (lower.includes('文') || lower.includes('容'))) return 'scroll_body';
    if (lower.includes('标题') || lower.includes('title')) return 'overlay_title';
    if (lower.includes('正文') || lower.includes('文案') || lower.includes('内容') || lower.includes('body')) return 'overlay_body';
    if (lower.includes('结尾') || lower.includes('footer') || lower.includes('cta')) return 'overlay_footer';
    if (lower.includes('音频') || lower.includes('audio')) return 'audioPath';
    if (lower.includes('素材') || lower.includes('背景') || lower.includes('video')) return 'bgPath';
    if (lower.includes('配乐') || lower.includes('bgm')) return 'bgmPath';
    if (lower.includes('模板') || lower.includes('preset')) return 'overlayPreset';
    if (lower.includes('文件名') || lower.includes('导出名')) return 'exportName';
    return '';
}

function parseCsvOrCopyInput({ filePath = '', rawText = '', preferredBodyField = 'scroll_body', preferredTitleField = 'scroll_title' } = {}) {
    let text = String(rawText || '');
    let sourceName = '剪贴板/粘贴文案';
    if (filePath && _safeExists(filePath)) {
        text = _readTextFileSmart(filePath);
        sourceName = path.basename(filePath);
    }
    const trimmed = text.trim();
    if (!trimmed) return { ok: false, error: '文案或 CSV 内容为空' };

    const isFileCsv = Boolean(filePath && /\.(csv|tsv)$/i.test(filePath));
    const hasTab = trimmed.includes('\t');
    const lines = trimmed.split(/\r?\n/);
    const commaLikelyCsv = isFileCsv || (lines.length >= 2 && (lines[0].match(/,/g) || []).length >= 1 && (lines[1].match(/,/g) || []).length === (lines[0].match(/,/g) || []).length);

    let matrix = [];
    if (isFileCsv || hasTab || commaLikelyCsv) {
        matrix = parseDelimitedText(trimmed, hasTab ? '\t' : ',').rows;
    } else {
        // Plain multi-line / blank-line / numbered copy text!
        const hasBlankLineSep = /\r?\n\s*\r?\n/.test(trimmed);
        const blocks = hasBlankLineSep
            ? trimmed.split(/\r?\n\s*\r?\n/).map(b => b.trim()).filter(Boolean)
            : lines.map(l => l.trim()).filter(Boolean);
        matrix = blocks.map(blk => [blk.replace(/^\d+\s*[.、)\]]\s*/, '').trim()]);
    }
    if (matrix.length === 0) return { ok: false, error: '未解析到有效文案行' };

    const colCount = Math.max(...matrix.map(r => r.length));
    const firstRow = matrix[0];
    const headerHits = firstRow.map(cell => _matchHeaderField(cell));
    const matchedHeaderCount = headerHits.filter(Boolean).length;
    const hasHeaderRow = matchedHeaderCount >= 1 && (matrix.length >= 2) && (matchedHeaderCount >= Math.ceil(firstRow.length * 0.4) || isFileCsv);

    const headers = hasHeaderRow ? firstRow : Array.from({ length: colCount }, (_, i) => `列${i + 1}`);
    const dataRows = hasHeaderRow ? matrix.slice(1) : matrix;

    let columnMapping = [];
    if (hasHeaderRow) {
        columnMapping = headerHits.map((field, idx) => {
            // Adapt generic title/body to scroll_title/scroll_body when user's active tab is scroll-oriented!
            if (field === 'overlay_body' && preferredBodyField === 'scroll_body' && !headerHits.includes('scroll_body') && !/卡片|覆层/.test(headers[idx] || '')) {
                return 'scroll_body';
            }
            if (field === 'overlay_title' && preferredTitleField === 'scroll_title' && !headerHits.includes('scroll_title') && !/卡片|覆层/.test(headers[idx] || '')) {
                return 'scroll_title';
            }
            return field || '';
        });
    } else if (colCount === 1) {
        columnMapping = [preferredBodyField || 'scroll_body'];
    } else if (colCount === 2) {
        const avg0 = dataRows.reduce((s, r) => s + String(r[0] || '').length, 0) / Math.max(1, dataRows.length);
        const avg1 = dataRows.reduce((s, r) => s + String(r[1] || '').length, 0) / Math.max(1, dataRows.length);
        if (dataRows.every(r => /^\d+$/.test(String(r[0] || '').trim()))) {
            columnMapping = ['exportName', preferredBodyField || 'scroll_body'];
        } else if (avg0 <= 60 && avg1 > avg0 * 1.1) {
            columnMapping = [preferredTitleField || 'scroll_title', preferredBodyField || 'scroll_body'];
        } else {
            columnMapping = [preferredTitleField || 'overlay_title', preferredBodyField || 'overlay_body'];
        }
    } else {
        // Multi-column headerless inference
        columnMapping = Array.from({ length: colCount }, (_, ci) => {
            const samples = dataRows.slice(0, 6).map(r => String(r[ci] || '').trim()).filter(Boolean);
            if (!samples.length) return '';
            if (samples.every(s => AUDIO_EXTS.has(path.extname(s).toLowerCase()))) return 'audioPath';
            if (samples.every(s => VIDEO_EXTS.has(path.extname(s).toLowerCase()) || IMAGE_EXTS.has(path.extname(s).toLowerCase()))) return 'bgPath';
            if (samples.every(s => /^\d+(?:\.\d+)?$/.test(s))) return ci === 0 ? 'exportName' : 'customDuration';
            return '';
        });
        const unmapped = columnMapping.map((f, i) => (f ? -1 : i)).filter(i => i >= 0);
        if (unmapped.length >= 2) {
            columnMapping[unmapped[0]] = preferredTitleField || 'overlay_title';
            columnMapping[unmapped[1]] = preferredBodyField || 'overlay_body';
            if (unmapped[2] !== undefined) columnMapping[unmapped[2]] = 'overlay_footer';
        } else if (unmapped.length === 1) {
            columnMapping[unmapped[0]] = preferredBodyField || 'scroll_body';
        }
    }

    const records = dataRows.map((r, rowIdx) => {
        const obj = { _rowIndex: rowIdx };
        for (let ci = 0; ci < columnMapping.length; ci++) {
            const f = columnMapping[ci];
            if (!f) continue;
            const val = String(r[ci] || '').trim();
            if (val !== '') obj[f] = val;
        }
        return obj;
    }).filter(obj => Object.keys(obj).length > 1);

    return {
        ok: true,
        sourceName,
        filePath: filePath || '',
        hasHeaderRow,
        headers,
        columnMapping,
        rowCount: records.length,
        previewRows: records.slice(0, 4),
        records,
    };
}

// ═══════════════════════════════════════════════════════════════════════════
// 6. 对话规划器（Gemini 大脑 + 零依赖本地确定性中文 NLU）
// ═══════════════════════════════════════════════════════════════════════════
function _detectAlignmentLang(text) {
    const s = String(text || '');
    const map = [
        ['菲律宾', '菲律宾语'], ['他加禄', '菲律宾语'], ['tagalog', '菲律宾语'],
        ['法语', '法语'], ['法国', '法语'], ['海地', '海地克里奥尔语'], ['柬埔寨', '高棉语'], ['高棉', '高棉语'],
        ['阿拉伯', '阿拉伯语'], ['乌克兰', '乌克兰语'], ['缅甸', '缅甸语'], ['越南', '越南语'],
        ['泰国', '泰语'], ['印度', '印地语'], ['印地', '印地语'], ['西班牙', '西班牙语'],
        ['葡萄牙', '葡萄牙语'], ['印尼', '印度尼西亚语'], ['印度尼西亚', '印度尼西亚语'],
        ['俄语', '俄语'], ['德语', '德语'], ['日语', '日语'], ['韩语', '韩语'], ['中文', '中文'], ['英语', '英语'],
    ];
    const lower = s.toLowerCase();
    for (const [kw, lang] of map) {
        if (lower.includes(kw)) return lang;
    }
    return '';
}

function planOfflineTableCopilot(message, tableSummary = {}, sessionState = {}) {
    const raw = String(message || '').trim();
    const norm = raw.toLowerCase();
    const nextState = { ...(sessionState || {}) };
    const preferredBodyField = tableSummary?.hasScrollLayer ? 'scroll_body' : (tableSummary?.hasTextCardLayer ? 'overlay_body' : 'scroll_body');
    const preferredTitleField = tableSummary?.hasScrollLayer ? 'scroll_title' : 'overlay_title';

    // 0. If user is answering a pending audio/material mismatch question!
    if (nextState.pendingFolderPair && !/[a-zA-Z]:[\\/]/.test(raw)) {
        const pair = nextState.pendingFolderPair;
        const isConfirmSeq = /^(?:可以|好|好的|行|确认|顺序|顺序复用|直接复用|复用音频|1|①)/.test(raw) && !/随机|混音|混合|指定/.test(raw);
        const isRandomMix = /随机|混音|混合|混着|打乱声音/.test(raw);
        const isSingleVoice = /单一种声音|只用一种|全用|指定(?:一种|单个)?声音/.test(raw);
        const isTrim = /只建|不要多余|对齐10套|只要\d+套|截断|不复用/.test(raw);

        if (isConfirmSeq || isRandomMix || isSingleVoice || isTrim) {
            let strategy = 'sequential_reuse';
            const voiceSelectors = [];
            if (isTrim) strategy = 'trim_to_audio';
            else if (isSingleVoice) strategy = 'single_voice';
            else if (isRandomMix) strategy = 'random_mix_keep_order';

            // Match any specific voice names from scanned audio sets
            for (const vName of (pair.audioScan?.voiceNames || [])) {
                if (vName && norm.includes(vName.toLowerCase())) voiceSelectors.push(vName);
            }
            // Match explicit numbers like "第1、3、5套音频" or "1,3,5"
            const numPick = raw.match(/(?:指定|用第?)\s*([0-9,，、\s+]+)/);
            if (numPick && !/随机\s*\d+\s*套/.test(raw)) {
                const nums = numPick[1].match(/\d+/g) || [];
                for (const n of nums) {
                    const iv = parseInt(n, 10);
                    if (iv >= 1 && iv <= (pair.audioScan?.setCount || 0) && !voiceSelectors.includes(String(iv))) {
                        voiceSelectors.push(String(iv));
                    }
                }
            }
            if (voiceSelectors.length >= 2 && strategy === 'random_mix_keep_order') {
                strategy = 'specific_mix_keep_order';
            } else if (voiceSelectors.length === 1 && !isRandomMix) {
                strategy = 'single_voice';
            }

            const plan = buildSetPairingPlan(pair.audioScan, pair.materialScan, {
                strategy,
                voiceSelectors,
                applyToAll: /全部套都混|所有套都混/.test(raw),
            });
            delete nextState.pendingFolderPair;

            const strategyLabelMap = {
                sequential_reuse: '顺序复用音频补齐',
                random_mix_keep_order: '随机多音频混音补齐（严格保持文案原顺序不变）',
                specific_mix_keep_order: `指定音频【${voiceSelectors.join(' + ')}】混音补齐（文案顺序不变）`,
                single_voice: `指定单一声音【${voiceSelectors[0] || pair.audioScan.voiceNames[0] || '默认'}】补齐`,
                trim_to_audio: `按音频套数（${pair.audioScan.setCount} 套）对齐建工程`,
            };
            const previewLines = plan.tabs.slice(0, 6).map(t => `  - **${t.tabName}**（${t.rowCount} 条任务）`).join('\n');
            const moreLine = plan.tabs.length > 6 ? `\n  - ...共 **${plan.tabCount} 个标签页 / ${plan.totalRows} 条任务**` : '';

            return {
                reply: `✅ 已按「**${strategyLabelMap[strategy]}**」规划好全部 **${plan.tabCount} 套滚动字幕工程**！\n${previewLines}${moreLine}\n\n请点下方 **「✅ 确认执行」**（或回复“执行”）立即一键建齐全部标签与任务！`,
                needsConfirm: true,
                previewSummary: `新建 ${plan.tabCount} 套标签（${strategyLabelMap[strategy]} · 共 ${plan.totalRows} 条）`,
                actions: [{
                    type: 'build_multi_tab_sets',
                    mode: pair.mode || 'scroll',
                    plan,
                }],
                quickReplies: ['✅ 确认执行', '顺便全部加上随机开场效果', '顺便给每套配上不同滚动字幕样式'],
                state: nextState,
            };
        }
    }

    // 0b. If AI just built a project / imported audio & asked whether to start auto-transcription/alignment!
    if (nextState.pendingAlignOffer && !/[a-zA-Z]:[\\/]/.test(raw)) {
        const offer = nextState.pendingAlignOffer;
        const isDecline = /^(?:不用|不要|暂不|先不|算了|取消|跳过|稍后|不听译|不对齐|no|skip|cancel)/i.test(raw);
        if (isDecline) {
            delete nextState.pendingAlignOffer;
            return {
                reply: '好的，暂不启动自动听译。随时对我说 **「一键对齐字幕」** 或 **「全部标签听译」** 即可马上开跑！',
                actions: [],
                quickReplies: ['随机分配开场效果和小图标', '查看全部参数说明'],
                state: nextState,
            };
        }
        const detectedLang = _detectAlignmentLang(raw);
        const isConfirmAlign = /^(?:✅\s*)?(?:可以|好|好的|行|嗯|嗯嗯|开始|确认|听译|对齐|自动听译|跑吧|ok|yes)/i.test(raw)
            || /听译|对齐|转字幕|识别语音/.test(raw)
            || Boolean(detectedLang);
        if (isConfirmAlign) {
            const alignMode = /全部标签|全标签|所有标签/.test(raw)
                ? 'all_tabs'
                : (/仅当前|只对齐当前|当前标签/.test(raw)
                    ? 'current'
                    : (/并发/.test(raw) ? 'concurrent' : (offer.defaultMode || 'current')));
            const targetCol = /滚动标题/.test(raw)
                ? 'scroll_title'
                : (/断行|人声/.test(raw)
                    ? 'txtContent'
                    : (/配音文案|tts/i.test(raw)
                        ? 'ttsText'
                        : (/覆层内容|卡片正文/.test(raw)
                            ? 'overlay_body'
                            : (/滚动正文|滚动内容/.test(raw) ? 'scroll_body' : (offer.targetCol || 'scroll_body')))));
            const targetTabIds = (alignMode === 'all_tabs' && !/全部标签|所有标签/.test(raw) && Array.isArray(offer.createdTabIds) && offer.createdTabIds.length > 0)
                ? offer.createdTabIds
                : null;
            delete nextState.pendingAlignOffer;
            const colLabelMap = {
                scroll_body: '滚动字幕正文',
                scroll_title: '滚动标题',
                txtContent: '人声-断行文案',
                ttsText: '人声-配音文案',
                overlay_body: '覆层内容',
                overlay_title: '覆层标题',
            };
            const modeLabel = alignMode === 'all_tabs'
                ? (targetTabIds ? `新建的 ${targetTabIds.length} 套标签全部听译对齐` : '全部标签听译对齐')
                : (alignMode === 'concurrent' ? '并发听译对齐' : '当前标签一键听译对齐');
            const srcLabel = offer.alignSource === 'video' ? '背景视频' : '人声音频文件';
            return {
                reply: `🎙️ 收到！已为你立即启动 **「${modeLabel}」**（音源：${srcLabel} · 选列：${colLabelMap[targetCol] || targetCol}${detectedLang ? ` · 识别语种：${detectedLang}` : ''}）！`,
                needsConfirm: false,
                actions: [{
                    type: 'trigger_align',
                    mode: alignMode,
                    lang: detectedLang,
                    targetCol,
                    alignSource: offer.alignSource || 'smart',
                    targetTabIds,
                }],
                quickReplies: ['随机分配开场效果和小图标', '查看全部参数说明'],
                state: nextState,
            };
        }
    }

    // 1. Check for local paths in message (CSV/TSV/TXT file OR Audio + Material folders!)
    const extractedPaths = extractLocalPathsFromMessage(raw);
    const csvPathObj = extractedPaths.find(p => p.exists && CSV_EXTS.has(path.extname(p.path).toLowerCase()) && _safeStat(p.path)?.isFile());
    if (csvPathObj) {
        const parsedCsv = parseCsvOrCopyInput({ filePath: csvPathObj.path, preferredBodyField, preferredTitleField });
        if (!parsedCsv.ok) {
            return { reply: `⚠️ 读取文件失败：${parsedCsv.error}`, actions: [], quickReplies: [], state: nextState };
        }
        const mapSummary = parsedCsv.headers.map((h, i) => `${h} → **${parsedCsv.columnMapping[i] || '跳过'}**`).join('，');
        const previewLines = parsedCsv.previewRows.map((r, i) => {
            const vals = Object.entries(r).filter(([k]) => k !== '_rowIndex').map(([k, v]) => `${k}: "${String(v).slice(0, 26)}"`).join(' | ');
            return `  - 第 ${i + 1} 行：${vals}`;
        }).join('\n');
        return {
            reply: `📊 已成功识别文件 **${parsedCsv.sourceName}**（共 **${parsedCsv.rowCount} 条数据**）！\n- 自动列映射：${mapSummary}\n- 前几行预览：\n${previewLines}\n\n确认按顺序自动匹配填写到表格吗？（若有「分组/标签」列会自动分标签建页）`,
            needsConfirm: true,
            previewSummary: `导入 ${parsedCsv.sourceName}（${parsedCsv.rowCount} 行）并自动匹配填表`,
            actions: [{
                type: 'apply_csv_records',
                sourceName: parsedCsv.sourceName,
                records: parsedCsv.records,
                matchMode: /按文件名|关键词匹配|自动匹配文件名/.test(raw) ? 'match_by_name' : 'sequential',
                createMissingRows: true,
            }],
            quickReplies: ['✅ 确认执行', '改为按音频文件名匹配填写', '填写完自动一键对齐字幕'],
            state: nextState,
        };
    }

    // Check for directory paths (audio folder + material folder)
    const dirPaths = extractedPaths.filter(p => p.exists && _safeStat(p.path)?.isDirectory());
    if (dirPaths.length >= 1) {
        let audioDir = '';
        let matDir = '';
        for (const dp of dirPaths) {
            const idx = raw.indexOf(dp.path);
            const prefix = idx > 0 ? raw.slice(Math.max(0, idx - 24), idx) : '';
            if (/音频|配音|人声|audio|elevenlabs|tts/i.test(prefix) || /elevenlabs|音频|配音|人声/i.test(dp.path)) {
                if (!audioDir) audioDir = dp.path;
            } else if (/素材|视频|背景|bg|material/i.test(prefix) || /素材|背景|video/i.test(dp.path)) {
                if (!matDir) matDir = dp.path;
            }
        }
        // Fallback probe by content if labels were ambiguous
        for (const dp of dirPaths) {
            if (dp.path === audioDir || dp.path === matDir) continue;
            const aProbe = scanAudioSetsFolder(dp.path);
            const mProbe = scanMaterialSetsFolder(dp.path);
            if (!audioDir && aProbe.totalTracks >= mProbe.totalUnits && aProbe.totalTracks > 0) audioDir = dp.path;
            else if (!matDir) matDir = dp.path;
        }

        const audioScan = audioDir ? scanAudioSetsFolder(audioDir) : null;
        const materialScan = matDir ? scanMaterialSetsFolder(matDir) : null;
        const targetMode = /平铺|卡片|团队模板/.test(raw) ? 'textcard' : (/t字幕|逐词/i.test(raw) ? 'subtitle' : 'scroll');

        if (audioScan && materialScan) {
            const aCnt = audioScan.setCount;
            const mCnt = materialScan.setCount;
            const voicePreview = audioScan.voiceNames.slice(0, 6).join('、') + (aCnt > 6 ? ` 等 ${aCnt} 套` : '');
            if (aCnt !== mCnt && aCnt > 0 && mCnt > 0) {
                const gap = Math.abs(mCnt - aCnt);
                nextState.pendingFolderPair = { audioScan, materialScan, mode: targetMode };
                if (mCnt > aCnt) {
                    return {
                        reply: `📂 **双目录体检完成！检测到数量不一致：**\n- 🎙️ 音频目录：**${aCnt} 套**（共 ${audioScan.totalTracks} 条音频 · 识别声音：${voicePreview}）\n- 🎬 素材目录：**${mCnt} 套**（共 ${materialScan.totalUnits} 个素材单元，**多出 ${gap} 套素材**）\n\n请问剩下 **${gap} 套素材** 要怎么配音频？你可以直接点下方方案或口述：\n1. **顺序复用音频**：第 ${aCnt + 1}~${mCnt} 套复用前 ${gap} 套音频\n2. **随机混合 ${gap} 套音频（文案顺序不变）**：按原文案序号逐条随机混搭不同声音，拼出 ${gap} 套全新混音套\n3. **指定音频混合**：比如回复 *“用 ${audioScan.voiceNames.slice(0, 2).join(' 和 ')} 混着配”*\n4. **指定单一种声音**：全用某一种声音补齐\n5. **只建 ${aCnt} 套对齐**：忽略多余的 ${gap} 套素材`,
                        needsConfirm: false,
                        actions: [],
                        quickReplies: [
                            `可以，顺序复用音频补齐剩下 ${gap} 套`,
                            `随机 ${gap} 套音频混合，文案顺序不变，作 ${gap} 套`,
                            `指定 ${audioScan.voiceNames[0] || '第1套'} 单一声音补齐`,
                            `只按 ${aCnt} 套对齐建工程`,
                        ],
                        state: nextState,
                    };
                }
                return {
                    reply: `📂 **双目录体检完成！**\n- 🎙️ 音频目录：**${aCnt} 套**（${voicePreview}）\n- 🎬 素材目录：**${mCnt} 套**（音频比素材多 ${gap} 套）\n\n是否自动循环复用素材补齐全部 **${aCnt} 套**，还是只建 **${mCnt} 套**？`,
                    needsConfirm: false,
                    actions: [],
                    quickReplies: [`可以，循环复用素材建齐 ${aCnt} 套`, `只按 ${mCnt} 套对齐建工程`],
                    state: nextState,
                };
            }
            // Exact match! Build plan directly for 1-click confirmation
            const plan = buildSetPairingPlan(audioScan, materialScan, { strategy: 'sequential_reuse' });
            return {
                reply: `📂 **双目录体检完美对齐！**\n- 🎙️ 音频：**${aCnt} 套**（${voicePreview}）\n- 🎬 素材：**${mCnt} 套**（共 ${materialScan.totalUnits} 个素材单元）\n\n已规划好 **${plan.tabCount} 套滚动字幕工程（共 ${plan.totalRows} 条任务）**，确认立即一键生成吗？`,
                needsConfirm: true,
                previewSummary: `一键新建 ${plan.tabCount} 套滚动字幕标签（共 ${plan.totalRows} 条任务）`,
                actions: [{ type: 'build_multi_tab_sets', mode: targetMode, plan }],
                quickReplies: ['✅ 确认执行', '顺便随机分配开场效果和小图标'],
                state: nextState,
            };
        }

        if (audioScan && !materialScan) {
            const plan = buildSetPairingPlan(audioScan, null, { strategy: 'sequential_reuse' });
            return {
                reply: `🎙️ 已扫描音频目录：**${audioScan.setCount} 套**（共 ${audioScan.totalTracks} 条音频 · ${audioScan.voiceNames.slice(0, 5).join('、')}）。\n确认直接将音频填入/建页吗？（你也可以顺手把素材文件夹拖进输入框一起配对！）`,
                needsConfirm: true,
                previewSummary: `按音频目录建 ${plan.tabCount} 套标签（共 ${plan.totalRows} 条音频）`,
                actions: [{ type: 'build_multi_tab_sets', mode: targetMode, plan }],
                quickReplies: ['✅ 确认执行'],
                state: nextState,
            };
        }
        if (materialScan && !audioScan) {
            const plan = buildSetPairingPlan(null, materialScan, { strategy: 'sequential_reuse' });
            return {
                reply: `🎬 已扫描素材目录：**${materialScan.setCount} 套**（共 ${materialScan.totalUnits} 个素材单元）。\n确认直接按这 ${materialScan.setCount} 套素材建工程吗？（也可再发我音频文件夹路径一起智能配对！）`,
                needsConfirm: true,
                previewSummary: `按素材目录建 ${plan.tabCount} 套标签（共 ${plan.totalRows} 个素材）`,
                actions: [{ type: 'build_multi_tab_sets', mode: targetMode, plan }],
                quickReplies: ['✅ 确认执行'],
                state: nextState,
            };
        }
    }

    // 2. Check for multi-line pasted copy or TSV pasted straight into the input box!
    const rawLines = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const looksLikePastedCopy = (rawLines.length >= 2 && !/^(?:帮我|请|把|将|给|设置|怎么|什么)/.test(rawLines[0]))
        || (raw.includes('\t') && rawLines.length >= 2)
        || (/(?:贴文案|填文案|导入文案|下面(?:是|的)文案)[:：]?\s*\n/.test(raw));
    if (looksLikePastedCopy) {
        const bodySlice = raw.replace(/^.*?(?:贴文案|填文案|导入文案|下面(?:是|的)文案)[:：]?\s*\n/, '');
        const parsed = parseCsvOrCopyInput({ rawText: bodySlice, preferredBodyField, preferredTitleField });
        if (parsed.ok && parsed.rowCount > 0) {
            const colsDesc = parsed.columnMapping.filter(Boolean).join(' + ');
            return {
                reply: `📝 识别到 **${parsed.rowCount} 条粘贴文案**（自动匹配列：**${colsDesc}**）！\n点击确认即可按顺序自动填入当前标签表格（行数不足会自动补行）！`,
                needsConfirm: false,
                actions: [{
                    type: 'apply_csv_records',
                    sourceName: '粘贴文案',
                    records: parsed.records,
                    matchMode: 'sequential',
                    createMissingRows: true,
                }],
                quickReplies: ['一键对齐字幕', '应用 01 墨绿书卷平铺模板', '随机分配开场效果'],
                state: nextState,
            };
        }
    }

    // 3. Parameter explanation Q&A ("xxx是什么 / 干嘛用的 / 怎么用 / 有哪些列")
    if (/(?:是什么|干嘛用|有什么用|怎么用|什么意思|有哪些列|所有参数|全部参数|介绍下表格)/.test(raw)) {
        const ans = explainBatchTableParameter(raw.replace(/是什么|干嘛用|有什么用|怎么用|什么意思|请问|一下/g, '').trim());
        if (ans) {
            return {
                reply: ans,
                actions: [],
                quickReplies: ['查看开场效果与小图标怎么用', '随机给全部行配开场效果', '清理空行'],
                state: nextState,
            };
        }
    }

function _extractCategoryFilterFromText(raw, kind, tableSummary = {}) {
    const s = String(raw || '').trim();
    const lower = s.toLowerCase();
    // 1. Check explicit live category names from tableSummary first
    const liveCats = kind === 'intro'
        ? (Array.isArray(tableSummary?.introCategories) ? tableSummary.introCategories : [])
        : (kind === 'sticker' ? (Array.isArray(tableSummary?.stickerCategories) ? tableSummary.stickerCategories : []) : []);
    for (const c of liveCats) {
        const cleanC = String(c || '').replace(/^[^\u4e00-\u9fa5A-Za-z0-9]+/, '').trim();
        if (cleanC.length >= 2 && lower.includes(cleanC.toLowerCase())) return c;
    }

    // 2. Explicit "按/用/从 XXX 分类" phrase
    const catPhrase = s.match(/(?:按|从|只用|选|用)\s*[「『"']?([^「」』"'\s，,。；;的]{2,18})[」』"']?\s*(?:分类|类别|系列|库)/);
    if (catPhrase) {
        const tok = catPhrase[1].trim();
        if (kind === 'sticker' && /本地\s*gif|本地动图|本地贴纸|收藏/i.test(tok)) return '__local_gif__';
        if ((kind === 'scroll' || kind === 'subtitle') && /自定义|我的/.test(tok)) return '__custom__';
        if (kind === 'intro' && /可视化|动画/.test(tok)) return '__visual_only__';
        return tok;
    }

    if (kind === 'intro') {
        const introMap = [
            [/仅可视化|可视化动画|不要纯音效/, '__visual_only__'],
            [/纯音效|只要音效/, 'sfx_only'],
            [/跨年|新年|2027/, 'nye_2027'],
            [/AE圣诞|AE高级|高级圣诞|圣诞片头|圣诞特效/, 'xmas_ae'],
            [/圣诞故事|圣诞主题|圣诞船|圣诞羊|圣诞糖|圣诞帽|小火车|皮卡|姜饼|圣诞/, 'xmas_story'],
            [/倒计时|光环|读秒/, 'ring'],
            [/幕布|红幕|帷幕|纱帘/, 'curtain'],
            [/百叶窗|百叶/, 'blinds'],
            [/教堂门|双门|谷仓门|开门/, 'doors'],
            [/冰雪|除雾|雪幕|擦窗/, 'frost'],
            [/聚光|快门|电影胶片|十字光/, 'iris'],
            [/礼物|拆盒|卷轴|火漆/, 'gift'],
            [/黑场|镂空|五栏/, 'black'],
            [/白头鹰|老鹰|雄鹰|水墨/, 'eagle'],
            [/国旗|美国旗/, 'flag'],
            [/白鸽|信鸽|鸽子/, 'dove'],
            [/红雀/, 'cardinal'],
            [/纸张|玻璃|撕纸/, 'paper'],
            [/故障|crt/i, 'glitch'],
            [/胶片灼烧|灼烧/, 'film_burn'],
            [/拍立得|相片/, 'polaroid'],
            [/棱镜|水晶/, 'prism'],
            [/穿云|云朵/, 'clouds'],
            [/霓虹数字|霓虹/, 'neon_digit'],
        ];
        for (const [re, code] of introMap) {
            if (re.test(s)) return code;
        }
        return 'ALL';
    }

    if (kind === 'sticker') {
        const stickerMap = [
            [/本地\s*gif|本地动图|本地贴纸|本地收藏|我导入的|收藏库/i, '__local_gif__'],
            [/创意动画|6改成7|6改7|换数字|撞圣诞树|亮灯|钻烟囱|故事动画|日历|翻页|手.*2027|11:11|1845816586504454/, '创意动画'],
            [/圣诞经典|圣诞/, '圣诞经典'],
            [/圣夜信仰|圣夜|信仰|耶稣|十字架|祈祷|祷告|白鸽/, '圣夜信仰'],
            [/飞羽红雀|红雀|飞羽|羽毛/, '飞羽红雀'],
            [/跨年|2027|新年/, '跨年2027'],
            [/萌物|人物|雪人|麋鹿|圣诞老人/, '萌物人物'],
            [/冬日美食|美食|姜饼|热可可/, '冬日美食'],
            [/美加国旗|国旗|美国|加拿大/, '美加国旗'],
            [/美加花卉|花卉|花朵|玫瑰|虞美人/, '美加花卉'],
            [/感恩秋日|感恩|秋日|枫叶|南瓜/, '感恩秋日'],
            [/书写笔尖|笔尖|钢笔|鹅毛笔/, '书写笔尖'],
            [/高清写实|写实/, '高清写实'],
        ];
        for (const [re, cat] of stickerMap) {
            if (re.test(s)) return cat;
        }
        return 'ALL';
    }

    if (/自定义|我的预设|我的样式/.test(s)) return '__custom__';
    const kwMap = [
        [/菲律宾|他加禄|tagalog/i, '菲律宾'],
        [/圣诞大爆贴|圣诞节大爆贴|爆贴/, '圣诞节大爆贴'],
        [/圣诞平安夜|平安夜/, '圣诞平安夜'],
        [/圣诞/, '圣诞'],
        [/跨年|新年|2027/, '跨年'],
        [/北美|福音|祈祷/, '北美'],
    ];
    for (const [re, kw] of kwMap) {
        if (re.test(s)) return kw;
    }
    return 'ALL';
}

function _planDirectTableCommands(raw, tableSummary = {}, nextState = {}) {
    // 4. Compound direct table manipulation commands!
    const actions = [];
    const summaries = [];
    const targetScope = /每个标签|全部标签|所有标签|每套|全部套|所有套|各标签/.test(raw)
        ? 'all_tabs'
        : (/勾选|选中/.test(raw) ? 'selected' : 'all');
    const scopeLabel = targetScope === 'all_tabs' ? '每个标签页' : (targetScope === 'selected' ? '已勾选行' : '当前标签全部行');

    if (/打开开发者|开发者填表|开发者建页|打开建页/.test(raw)) {
        const cleanedPrompt = raw.replace(/(?:请|帮我)?(?:打开(?:一下)?)(?:开发者(?:填表|建页|填表建页)|建页)(?:面板|弹窗)?[，,：:\s]*/g, '').trim();
        actions.push({ type: 'open_dev_builder', initialPrompt: cleanedPrompt });
        summaries.push(cleanedPrompt ? `打开「🛠️ 开发者填表建页」并自动规划：${cleanedPrompt}` : '打开「🛠️ 开发者填表建页」弹窗');
    }

    // 4a. Intro Opener commands (开场效果 — supports 统一 / 随机 / 按分类随机 / 清空)
    if (/开场|片头/.test(raw)) {
        const introCat = _extractCategoryFilterFromText(raw, 'intro', tableSummary);
        const wantsClearIntro = /(?:清空|关闭|去掉|删除|不要|取消)[^，,。；;\n]{0,6}(?:开场|片头)|(?:开场|片头)[^，,。；;\n]{0,4}(?:清空|关闭|去掉|删除|不要|取消)/.test(raw);
        const wantsRandomIntro = /随机|乱序|各不相同|不同|不重样|洗牌|抽/.test(raw);
        const wantsUnifiedIntro = /统一|固定|全部用|全都用|指定/.test(raw);
        if (wantsClearIntro) {
            actions.push({ type: 'set_intro', mode: 'clear', scope: targetScope });
            summaries.push(`清空${scopeLabel}的开场效果`);
        } else if (wantsRandomIntro || (!wantsUnifiedIntro && introCat !== 'ALL')) {
            actions.push({ type: 'set_intro', mode: 'random', category: introCat, scope: targetScope });
            summaries.push(`为${scopeLabel}随机分配不同开场效果${introCat !== 'ALL' ? `（分类：${introCat}）` : ''}`);
        } else {
            const m = raw.match(/(?:开场(?:效果)?(?:换成|设为|改成|统一用|用|选)|(?:统一用|换成|设为|用)\s*([^，,。；;\n]{2,20}?)\s*(?:的)?开场)\s*[「『"']?([^，,。；;\n」』"']{0,28})/);
            const rawQuery = ((m && (m[2] || m[1])) || '').replace(/(?:效果|开场|片头|吧|一下|谢谢|给全部标签|给全部行|随机).*$/g, '').trim();
            const isMeaningfulPreset = rawQuery.length >= 2 && !/^(?:一个|一套|一下|全部|统一|固定)$/.test(rawQuery);
            if (isMeaningfulPreset) {
                actions.push({ type: 'set_intro', mode: 'preset', preset: rawQuery, category: introCat, scope: targetScope });
                summaries.push(`将${scopeLabel}开场效果统一设为「${rawQuery}」`);
            } else {
                actions.push({ type: 'set_intro', mode: 'random', category: introCat, scope: targetScope });
                summaries.push(`为${scopeLabel}随机分配爆款开场效果${introCat !== 'ALL' ? `（分类：${introCat}）` : ''}`);
            }
        }
    }

    // 4b. Sticker / Local GIF commands (小图标 / 本地GIF — supports 统一 / 随机 / 按分类随机 / 仅本地GIF / 清空)
    if (/小图标|图标|贴纸|gif/i.test(raw)) {
        const stickerCat = _extractCategoryFilterFromText(raw, 'sticker', tableSummary);
        const wantsClearSticker = /(?:清空|关闭|去掉|删除|不要|取消)[^，,。；;\n]{0,6}(?:小图标|图标|贴纸|gif)|(?:小图标|图标|贴纸|gif)[^，,。；;\n]{0,4}(?:清空|关闭|去掉|删除|不要|取消)/i.test(raw);
        const wantsRandomSticker = /随机|乱序|各不相同|不同|不重样|洗牌|抽/.test(raw);
        const wantsUnifiedSticker = /统一|固定|全部用|全都用|指定/.test(raw);
        if (wantsClearSticker) {
            actions.push({ type: 'set_sticker', mode: 'clear', scope: targetScope });
            summaries.push(`清空${scopeLabel}的画面小图标`);
        } else if (wantsRandomSticker || (!wantsUnifiedSticker && stickerCat !== 'ALL')) {
            actions.push({ type: 'set_sticker', mode: 'random', category: stickerCat, scope: targetScope });
            summaries.push(`为${scopeLabel}随机分配不同小图标${stickerCat !== 'ALL' ? `（分类：${stickerCat === '__local_gif__' ? '仅我的本地GIF收藏库' : stickerCat}）` : ''}`);
        } else {
            const m = raw.match(/(?:(?:小图标|图标|贴纸|gif)(?:换成|设为|改成|统一用|用|选)|(?:统一用|换成|设为|用)\s*([^，,。；;\n]{2,24}?)\s*(?:的)?(?:小图标|图标|贴纸))\s*[「『"']?([^，,。；;\n」』"']{0,36})/i);
            const rawQuery = ((m && (m[2] || m[1])) || '').replace(/(?:小图标|图标|贴纸|吧|一下|谢谢|给全部标签|给全部行|随机).*$/g, '').trim();
            const isMeaningfulPreset = rawQuery.length >= 2 && !/^(?:一个|一套|一下|全部|统一|固定)$/.test(rawQuery);
            if (isMeaningfulPreset) {
                actions.push({ type: 'set_sticker', mode: 'preset', preset: rawQuery, category: stickerCat, scope: targetScope });
                summaries.push(`将${scopeLabel}小图标统一设为「${rawQuery}」`);
            } else {
                actions.push({ type: 'set_sticker', mode: 'random', category: stickerCat, scope: targetScope });
                summaries.push(`为${scopeLabel}随机分配动态小图标${stickerCat !== 'ALL' ? `（分类：${stickerCat === '__local_gif__' ? '仅我的本地GIF收藏库' : stickerCat}）` : ''}`);
            }
        }
    }

    // 4c. Overlay / Team 34 Flat-Prayer Templates / Scroll / T-Subtitle presets (with category filter!)
    if (/随机.*滚动|滚动.*随机|不同.*滚动/.test(raw)) {
        const scrollCat = _extractCategoryFilterFromText(raw, 'scroll', tableSummary);
        actions.push({ type: 'set_scroll_preset', mode: 'random', category: scrollCat, scope: targetScope });
        summaries.push(`为${scopeLabel}随机分配滚动字幕效果${scrollCat !== 'ALL' ? `（分类：${scrollCat}）` : ''}`);
    } else if (/(?:滚动(?:字幕)?(?:样式|效果|预设))(?:换成|设为|改成|统一用|用)\s*([^\s，,。；;]+)/.test(raw)) {
        const m = raw.match(/(?:滚动(?:字幕)?(?:样式|效果|预设))(?:换成|设为|改成|统一用|用)\s*([^\s，,。；;]+)/);
        actions.push({ type: 'set_scroll_preset', mode: 'preset', preset: m[1], scope: targetScope });
        summaries.push(`应用滚动字幕样式「${m[1]}」`);
    }
    if (/随机.*t字幕|t字幕.*随机|不同.*t字幕/i.test(raw)) {
        const subCat = _extractCategoryFilterFromText(raw, 'subtitle', tableSummary);
        actions.push({ type: 'set_subtitle_preset', mode: 'random', category: subCat, scope: targetScope });
        summaries.push(`为${scopeLabel}随机分配 T 字幕预设${subCat !== 'ALL' ? `（分类：${subCat}）` : ''}`);
    } else if (/(?:t字幕|字幕预设|字幕样式)(?:换成|设为|改成|统一用|用)\s*([^\s，,。；;]+)/i.test(raw)) {
        const m = raw.match(/(?:t字幕|字幕预设|字幕样式)(?:换成|设为|改成|统一用|用)\s*([^\s，,。；;]+)/i);
        actions.push({ type: 'set_subtitle_preset', mode: 'preset', preset: m[1], scope: targetScope });
        summaries.push(`应用 T 字幕预设「${m[1]}」`);
    }
    const ovTplMatch = raw.match(/(?:覆层预设|覆层模板|平铺模板|团队模板|卡片模板|套用模板|模板)(?:换成|设为|改成|用)?\s*[「『"']?([^，,。；;\n」』"']{2,28})/);
    if (ovTplMatch) {
        actions.push({ type: 'set_overlay_preset', preset: ovTplMatch[1].trim(), scope: targetScope });
        summaries.push(`套用覆层/平铺模板「${ovTplMatch[1].trim()}」`);
    }
    return { actions, summaries, targetScope };
}

    // 4. Invoke compound direct table manipulation commands (synced with Developer Builder categories!)
    const { actions, summaries, targetScope } = _planDirectTableCommands(raw, tableSummary, nextState);

    // 4d. Numeric / media batch parameters (duration, bgm volume, bg volume, voice volume, bg scale)
    const durM = raw.match(/(?:时长|固定时长|无语音时长)[^\d]{0,6}(\d+(?:\.\d+)?)\s*(?:s|秒)?/i);
    if (durM) {
        actions.push({ type: 'batch_set_params', scope: targetScope, params: { customDuration: parseFloat(durM[1]) } });
        summaries.push(`设置自定义时长为 ${durM[1]} 秒`);
    }
    const bgmVolM = raw.match(/(?:配乐|bgm)音量[^\d]{0,6}(\d+)\s*%?/i);
    if (bgmVolM) {
        actions.push({ type: 'batch_set_params', scope: targetScope, params: { bgmVolume: parseInt(bgmVolM[1], 10) } });
        summaries.push(`设置配乐音量为 ${bgmVolM[1]}%`);
    }
    const bgVolM = raw.match(/(?:背景|原声|bg)音量[^\d]{0,6}(\d+)\s*%?/i);
    if (bgVolM) {
        actions.push({ type: 'batch_set_params', scope: targetScope, params: { bgVideoVolume: parseInt(bgVolM[1], 10) } });
        summaries.push(`设置背景视频音量为 ${bgVolM[1]}%`);
    } else if (/背景静音|原声静音|关掉背景声/.test(raw)) {
        actions.push({ type: 'batch_set_params', scope: targetScope, params: { bgVideoVolume: 0 } });
        summaries.push('将背景视频设为静音 (0%)');
    }
    const voiceVolM = raw.match(/(?:人声|配音)音量[^\d]{0,6}(\d+)\s*%?/i);
    if (voiceVolM) {
        actions.push({ type: 'batch_set_params', scope: targetScope, params: { voiceVolume: parseInt(voiceVolM[1], 10) } });
        summaries.push(`设置人声音量为 ${voiceVolM[1]}%`);
    }
    const bgScaleM = raw.match(/(?:背景缩放|画面放大|画面缩放)[^\d]{0,6}(\d+)\s*%?/i);
    if (bgScaleM) {
        actions.push({ type: 'batch_set_params', scope: targetScope, params: { bgScale: parseInt(bgScaleM[1], 10) } });
        summaries.push(`设置背景缩放为 ${bgScaleM[1]}%`);
    }

    // 4e. Cleanup & tab governance
    if (/清理空行|删空行|去除空行/.test(raw)) {
        actions.push({ type: 'clean_empty_rows' });
        summaries.push('清理无背景素材的空行');
    }
    if (/清理空标签|删空标签/.test(raw)) {
        actions.push({ type: 'clean_empty_tabs' });
        summaries.push('清理空标签页');
    }
    const newTabM = raw.match(/(?:新建|增加|创建)(?:一个)?(?:空白)?标签(?:页)?(?:\s*(?:叫|名为|命名为)\s*([^\s，,。；;]+))?/);
    if (newTabM) {
        actions.push({ type: 'create_tab', name: newTabM[1] || '' });
        summaries.push(`新建标签页${newTabM[1] ? `「${newTabM[1]}」` : ''}`);
    }

    // 4f. Subtitle alignment / auto-transcription trigger
    if (/对齐字幕|全部标签对齐|全部标签听译|并发对齐|一键对齐|自动听译|开始听译|帮我听译|听译对齐|识别语音/.test(raw)) {
        const alignLang = _detectAlignmentLang(raw);
        const alignMode = /全部标签|全标签|所有标签/.test(raw)
            ? 'all_tabs'
            : (/并发/.test(raw) ? 'concurrent' : 'current');
        const targetCol = /滚动标题/.test(raw)
            ? 'scroll_title'
            : (/断行|人声/.test(raw)
                ? 'txtContent'
                : (/配音文案|tts/i.test(raw)
                    ? 'ttsText'
                    : (/覆层内容|卡片正文/.test(raw) ? 'overlay_body' : 'scroll_body')));
        delete nextState.pendingAlignOffer;
        actions.push({ type: 'trigger_align', mode: alignMode, lang: alignLang, targetCol, alignSource: 'smart' });
        summaries.push(`触发${alignMode === 'all_tabs' ? '全部标签' : (alignMode === 'concurrent' ? '并发' : '一键')}听译对齐字幕${alignLang ? `（${alignLang}）` : ''}`);
    }

    if (actions.length > 0) {
        delete nextState.pendingAlignOffer;
        return {
            reply: `⚡ 明白！立即为你执行：\n${summaries.map(s => `- ${s}`).join('\n')}`,
            needsConfirm: false,
            actions,
            quickReplies: ['↩️ 撤销上一步', '一键对齐字幕', '查看当前全部列说明'],
            state: nextState,
        };
    }

    // Friendly guidance
    return {
        reply: `你好！我是你的 **批量表格 AI 操盘手** 🤖（精通全部 **${BATCH_TABLE_PARAM_SCHEMA.length} 项表格列与高级参数**）。\n你可以直接对我说或直接拖文件进来：\n- 📂 **扫盘建套装**：*“音频在这：C:\\... 素材在这：D:\\... 帮我作套装滚动字幕工程”*（数量不一致会自动询问顺序复用 / 随机混音保文案顺序 / 指定单音色）\n- 📊 **读 CSV / 贴文案**：把「.csv / .tsv」拖进输入框，或直接粘贴多行文案/Google 表格两列，我自动映射列并按序填写\n- 🎬 **批量加开场 / 小图标 / 模板**：*“随机分配开场效果和小图标”*、*“全部套用 01 墨绿书卷平铺模板”*、*“配乐音量设为 20%，背景静音，切菲律宾语全部标签对齐”*\n- ❓ **问任意参数**：*“背景片段池怎么用？”* / *“翻转间隔有什么作用？”*`,
        actions: [],
        quickReplies: [
            '随机分配开场效果和小图标',
            '把配乐音量设为 20% 且背景静音',
            '全部参数和列都是干嘛用的？',
        ],
        state: nextState,
    };
}

async function chatWithTableCopilot(payload = {}) {
    const message = String(payload.message || '').trim();
    const tableSummary = payload.tableSummary && typeof payload.tableSummary === 'object' ? payload.tableSummary : {};
    const sessionState = payload.sessionState && typeof payload.sessionState === 'object' ? payload.sessionState : {};

    // First run our deterministic local planner for fast, 100%-exact disk scans, CSV parsing, mismatch dialogs & direct table actions!
    const localPlan = planOfflineTableCopilot(message, tableSummary, sessionState);
    if (localPlan.actions.length > 0 || localPlan.state?.pendingFolderPair || localPlan.needsConfirm) {
        return { ok: true, engine: 'deterministic', ...localPlan };
    }

    // If user asked a complex/freeform question and Gemini keys exist, escalate to Gemini with the full 40-column knowledge schema!
    let geminiKeys = [];
    try { geminiKeys = settingsService.loadGeminiKeys() || []; } catch (_) {}
    if (geminiKeys.length > 0 && message.length >= 2) {
        try {
            const schemaCompact = BATCH_TABLE_PARAM_SCHEMA.map(p => `${p.key}(${p.label}): ${p.role}`).join('\n');
            const historyTxt = (Array.isArray(payload.history) ? payload.history.slice(-6) : [])
                .map(h => `${h.role === 'user' ? 'User' : 'Copilot'}: ${String(h.text || '').slice(0, 260)}`)
                .join('\n');
            const prompt = `You are VideoKit's expert Batch Table AI Copilot (批量表格 AI 操盘手). You know every single column & parameter of VideoKit's Batch Table inside out.
Table Columns & Parameter Knowledge:
${schemaCompact}

Live Workspace State:
- Active Tab: ${tableSummary.activeTabName || '默认'} (${tableSummary.taskCount || 0} tasks, selected: ${tableSummary.selectedCount || 0})
- All Tabs: ${(tableSummary.tabNames || []).slice(0, 12).join(', ') || '(1 tab)'}
- Intro Categories: ${(tableSummary.introCategories || []).slice(0, 14).join(', ')}
- Sticker Categories: 🎞️ 仅我的本地 GIF 收藏库(__local_gif__), ${(tableSummary.stickerCategories || []).slice(0, 14).join(', ')}
- Available Intro Openers sample: ${(tableSummary.introSample || []).slice(0, 10).join(', ')}
- Available Stickers/GIFs sample: ${(tableSummary.stickerSample || []).slice(0, 10).join(', ')}
- Team Flat Templates available: 01 墨绿书卷..14 深蓝黄块, 57 米黄墨字..76 星夜金字 (ov-63..ov-96 / br-01..br-76)

Recent Chat:
${historyTxt}

User says: "${message}"

Reply ONLY with valid JSON (no markdown fences):
{
  "reply": "Warm, expert, concise Chinese response explaining what you'll do or answering their question",
  "needsConfirm": false,
  "actions": [
    // Supported actions (scope "all_tabs" assigns distinct random preset per tab like Developer Batch Builder):
    // {"type":"set_intro","mode":"preset|random|clear","preset":"...","category":"ALL|xmas_story|nye_2027|curtain|...","scope":"all_tabs|all|selected"}
    // {"type":"set_sticker","mode":"preset|random|clear","preset":"...","category":"ALL|__local_gif__|圣诞经典|圣夜信仰|...","scope":"all_tabs|all|selected"}
    // {"type":"set_scroll_preset","mode":"preset|random","preset":"...","category":"ALL|...","scope":"all_tabs|all|selected"}
    // {"type":"set_subtitle_preset","mode":"preset|random","preset":"...","category":"ALL|...","scope":"all_tabs|all|selected"}
    // {"type":"set_overlay_preset","preset":"...","scope":"all|selected"}
    // {"type":"batch_set_params","scope":"all|selected","params":{"customDuration":10,"bgmVolume":20,"bgVideoVolume":0,"voiceVolume":100,"bgScale":105}}
    // {"type":"trigger_align","mode":"current|concurrent|all_tabs","lang":"英语","targetCol":"scroll_body"}
    // {"type":"open_dev_builder"}
    // {"type":"clean_empty_rows"} | {"type":"clean_empty_tabs"} | {"type":"create_tab","name":"..."}
  ],
  "quickReplies": ["2-3 short Chinese follow-up suggestions"]
}`;
            const resp = await geminiService.callWithRetry(geminiKeys, String(payload.geminiModel || 'gemini-2.5-flash'), {
                contents: [{ role: 'user', parts: [{ text: prompt }] }],
            }, 1);
            const rawTxt = String(resp?.text || '').trim();
            const jm = rawTxt.match(/\{[\s\S]*\}/);
            const parsed = JSON.parse(jm ? jm[0] : rawTxt);
            if (parsed && typeof parsed === 'object' && parsed.reply) {
                return {
                    ok: true,
                    engine: 'gemini',
                    reply: String(parsed.reply),
                    needsConfirm: Boolean(parsed.needsConfirm),
                    actions: Array.isArray(parsed.actions) ? parsed.actions : [],
                    quickReplies: Array.isArray(parsed.quickReplies) ? parsed.quickReplies.slice(0, 4) : [],
                    state: sessionState,
                };
            }
        } catch (err) {
            console.warn('[TableCopilot] Gemini fallback to local response:', err?.message || err);
        }
    }

    return { ok: true, engine: 'deterministic', ...localPlan };
}

module.exports = {
    BATCH_TABLE_PARAM_SCHEMA,
    explainBatchTableParameter,
    extractLocalPathsFromMessage,
    scanAudioSetsFolder,
    scanMaterialSetsFolder,
    buildSetPairingPlan,
    parseDelimitedText,
    parseCsvOrCopyInput,
    planOfflineTableCopilot,
    chatWithTableCopilot,
};
