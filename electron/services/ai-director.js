'use strict';

/**
 * VideoKit AI Director & QA Engine (electron/services/ai-director.js)
 *
 * Shared core engine powering BOTH:
 *   1. Built-in VideoKit Desktop UI ("🤖 AI 制片导演 & 20 宫格 9:16 效果预览墙")
 *   2. External AI Assistant MCP Server (bin/videokit-mcp-server.cjs for Antigravity / Claude / Cursor / OpenClaw)
 *
 * Capabilities:
 *   - Smart material scanning (20 single videos/images OR 20 multi-clip subfolders)
 *   - Real FFmpeg keyframe extraction + 32x32 center-zone luminance & color-warmth probing
 *   - Multimodal Gemini scene-aware North American prayer copywriting + offline viral prayer fallback
 *   - Viral sequel ("爆款续贴") fission engine preserving hook rhythm & style family DNA
 *   - 24 curated brightness-aware Style Recipes across 4 visual families (zero blind white-on-white collisions)
 *   - Multi-voice rotation (Microsoft Edge neural voices out-of-the-box + ElevenLabs + unvoiced quote cards)
 *   - 5-point automated QA inspector & self-healer + Google Sheets CSV/JSON manifest export
 *   - Seamless sync to VideoKit Desktop Live Projects ("🤖 AI助手交片待审")
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const ffmpegService = require('./ffmpeg');
const settingsService = require('./settings');
const geminiService = require('./gemini');
const edgeTtsService = require('./edgeTts');
const elevenlabsService = require('./elevenlabs');
const templateService = require('./templates');
const sharedProfile = require('./sharedProfile');
const presetsInit = require('../../src/reels-presets-init.js');
const overlayMod = require('../../src/reels-overlay.js');

function _isCloudGeminiAllowed() {
    try {
        const aiAgentSettings = require('./aiAgentSettings');
        const cfg = aiAgentSettings.loadAiAgentConfig();
        return cfg.privacyMode !== aiAgentSettings.PRIVACY_MODES.LOCAL_STRICT;
    } catch (_) {
        return false;
    }
}

const VIDEO_EXTS = new Set(['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v']);
const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.bmp']);
const AUDIO_EXTS = new Set(['.mp3', '.wav', '.m4a', '.aac', '.flac', '.ogg']);

const AI_HANDOFF_FOLDER_NAME = '🤖 AI助手交片待审';

const ASPECT_RATIO_PRESETS = Object.freeze({
    '9:16': { key: '9:16', label: '9:16 竖屏 (1080×1920)', width: 1080, height: 1920, thumbW: 270, thumbH: 480 },
    '16:9': { key: '16:9', label: '16:9 横屏 (1920×1080)', width: 1920, height: 1080, thumbW: 480, thumbH: 270 },
    '1:1':  { key: '1:1',  label: '1:1 正方 (1080×1080)',  width: 1080, height: 1080, thumbW: 360, thumbH: 360 },
    '4:5':  { key: '4:5',  label: '4:5 竖方 (1080×1350)',  width: 1080, height: 1350, thumbW: 320, thumbH: 400 },
});

function detectAspectRatioFromText(rawText) {
    const s = String(rawText || '').trim().toLowerCase();
    if (!s) return '';
    if (/(?:16\s*[:：x×/]\s*9|1920\s*[x×]\s*1080|1280\s*[x×]\s*720|横屏|宽屏|youtube\s*横|横版)/.test(s)) return '16:9';
    if (/(?:1\s*[:：x×/]\s*1|1080\s*[x×]\s*1080|720\s*[x×]\s*720|正方|方形|方屏|方图)/.test(s)) return '1:1';
    if (/(?:4\s*[:：x×/]\s*5|1080\s*[x×]\s*1350|800\s*[x×]\s*1000|竖方)/.test(s)) return '4:5';
    if (/(?:9\s*[:：x×/]\s*16|1080\s*[x×]\s*1920|720\s*[x×]\s*1280|竖屏|竖版)/.test(s)) return '9:16';
    return '';
}

function resolveAspectRatioSpec(aspectRatio = '', targetWidth = 0, targetHeight = 0) {
    const rawKey = String(aspectRatio || '').trim().replace('：', ':');
    if (ASPECT_RATIO_PRESETS[rawKey]) return ASPECT_RATIO_PRESETS[rawKey];
    const detected = detectAspectRatioFromText(rawKey);
    if (detected && ASPECT_RATIO_PRESETS[detected]) return ASPECT_RATIO_PRESETS[detected];

    const w = Number(targetWidth) || 0;
    const h = Number(targetHeight) || 0;
    if (w > 0 && h > 0) {
        if (w === 1920 && h === 1080) return ASPECT_RATIO_PRESETS['16:9'];
        if (w === 1080 && h === 1080) return ASPECT_RATIO_PRESETS['1:1'];
        if (w === 1080 && h === 1350) return ASPECT_RATIO_PRESETS['4:5'];
        if (w === 1080 && h === 1920) return ASPECT_RATIO_PRESETS['9:16'];
        const even = n => Math.max(2, Math.round(n) % 2 === 0 ? Math.round(n) : Math.round(n) + 1);
        const rw = even(w);
        const rh = even(h);
        const isLand = rw > rh * 1.15;
        const isSq = !isLand && Math.abs(rw - rh) <= Math.max(rw, rh) * 0.14;
        const key = isLand ? '16:9' : (isSq ? '1:1' : (rh / rw < 1.45 ? '4:5' : '9:16'));
        const maxSide = 480;
        const scale = Math.min(maxSide / rw, maxSide / rh);
        return {
            key,
            label: `${key} (${rw}×${rh})`,
            width: rw,
            height: rh,
            thumbW: even(Math.max(180, rw * scale)),
            thumbH: even(Math.max(180, rh * scale)),
        };
    }
    return ASPECT_RATIO_PRESETS['9:16'];
}

/**
 * Adapt a single AI Director task's overlays & T-subtitles to the target aspect ratio
 * (`9:16`, `16:9`, `1:1`, `4:5`) while keeping fonts readable and idempotent across switches.
 */
function adaptTaskLayoutForAspect(task, aspectSpecOrKey, opts = {}) {
    if (!task || typeof task !== 'object') return task;
    const spec = (aspectSpecOrKey && typeof aspectSpecOrKey === 'object' && aspectSpecOrKey.width)
        ? aspectSpecOrKey
        : resolveAspectRatioSpec(aspectSpecOrKey, task.targetWidth, task.targetHeight);
    const prevKey = task.aspectRatio || (Number(task.targetWidth) > Number(task.targetHeight) ? '16:9' : (Number(task.targetWidth) === Number(task.targetHeight) && Number(task.targetWidth) > 0 ? '1:1' : '9:16'));

    const tw = spec.width;
    const th = spec.height;
    const isLandscape = tw > th * 1.15;
    const isSquare = !isLandscape && Math.abs(tw - th) <= Math.max(tw, th) * 0.14;
    const isCompactPortrait = !isLandscape && !isSquare && (th / Math.max(1, tw) < 1.45);
    const shouldReflowPortrait = Boolean(opts.forceReflow) || prevKey !== '9:16';

    task.targetWidth = tw;
    task.targetHeight = th;
    task.aspectRatio = spec.key;
    if (task._aiDirectorMeta) {
        task._aiDirectorMeta.aspectRatio = spec.key;
        task._aiDirectorMeta.targetWidth = tw;
        task._aiDirectorMeta.targetHeight = th;
    }

    if (Array.isArray(task.overlays)) {
        for (const ov of task.overlays) {
            if (!ov || typeof ov !== 'object') continue;
            if (ov.type === 'scroll') {
                if (!ov._baseFontSize) ov._baseFontSize = Number(ov.fontsize) || 46;
                const baseFs = Number(ov._baseFontSize) || 46;
                if (isLandscape) {
                    ov.x = Math.round(tw * 0.10);
                    ov.w = Math.round(tw * 0.80);
                    ov.y = Math.round(th * 0.11);
                    ov.h = Math.round(th * 0.78);
                    ov.text_width = Math.round(ov.w * 0.88);
                    ov.fontsize = Math.max(28, Math.min(58, Math.round(baseFs * 0.90)));
                } else if (isSquare) {
                    ov.x = Math.round(tw * 0.06);
                    ov.w = Math.round(tw * 0.88);
                    ov.y = Math.round(th * 0.12);
                    ov.h = Math.round(th * 0.76);
                    ov.text_width = Math.round(ov.w * 0.88);
                    ov.fontsize = Math.max(26, Math.min(54, Math.round(baseFs * 0.88)));
                } else if (isCompactPortrait) {
                    ov.x = Math.round(tw * 0.06);
                    ov.w = Math.round(tw * 0.88);
                    ov.y = ov.scroll_fixed_display ? Math.round(th * 0.34) : Math.round(th * 0.18);
                    ov.h = ov.scroll_fixed_display ? Math.round(th * 0.50) : Math.round(th * 0.64);
                    ov.text_width = Math.round(ov.w * 0.86);
                    ov.fontsize = Math.max(28, Math.min(56, Math.round(baseFs * 0.92)));
                } else if (shouldReflowPortrait || (Number(ov.x || 0) + Number(ov.w || 0) > tw - 36) || (Number(ov.y || 0) + Number(ov.h || 0) > th - 40)) {
                    ov.x = Math.round(tw * 0.055);
                    ov.w = Math.round(tw * 0.89);
                    ov.y = ov.scroll_fixed_display ? Math.round(th * 0.44) : Math.round(th * 0.25);
                    ov.h = ov.scroll_fixed_display ? Math.round(th * 0.42) : Math.round(th * 0.56);
                    ov.text_width = Math.round(ov.w * 0.86);
                    ov.fontsize = baseFs;
                }
                if (ov.scroll_from_y != null && !ov.scroll_fixed_display && (isLandscape || isSquare || isCompactPortrait || shouldReflowPortrait)) {
                    ov.scroll_from_y = Math.round(ov.y + ov.h * 0.82);
                }
            } else if (ov.type === 'textcard') {
                if (!ov._baseTitleFontSize) ov._baseTitleFontSize = Number(ov.title_fontsize) || 64;
                if (!ov._baseBodyFontSize) ov._baseBodyFontSize = Number(ov.body_fontsize) || 40;
                const baseTfs = Number(ov._baseTitleFontSize) || 64;
                const baseBfs = Number(ov._baseBodyFontSize) || 40;
                if (isLandscape) {
                    ov.x = Math.round(tw * 0.12);
                    ov.w = Math.round(tw * 0.76);
                    ov.y = Math.round(th * 0.12);
                    ov.max_height = Math.round(th * 0.78);
                    ov.title_fontsize = Math.max(32, Math.min(62, Math.round(baseTfs * 0.82)));
                    ov.body_fontsize = Math.max(24, Math.min(44, Math.round(baseBfs * 0.84)));
                } else if (isSquare) {
                    ov.x = Math.round(tw * 0.08);
                    ov.w = Math.round(tw * 0.84);
                    ov.y = Math.round(th * 0.12);
                    ov.max_height = Math.round(th * 0.78);
                    ov.title_fontsize = Math.max(30, Math.min(58, Math.round(baseTfs * 0.80)));
                    ov.body_fontsize = Math.max(22, Math.min(40, Math.round(baseBfs * 0.82)));
                } else if (isCompactPortrait) {
                    ov.x = Math.round(tw * 0.07);
                    ov.w = Math.round(tw * 0.86);
                    ov.y = Math.round(th * 0.14);
                    ov.max_height = Math.round(th * 0.74);
                    ov.title_fontsize = Math.max(34, Math.min(62, Math.round(baseTfs * 0.88)));
                    ov.body_fontsize = Math.max(24, Math.min(42, Math.round(baseBfs * 0.90)));
                } else if (shouldReflowPortrait) {
                    ov.x = ov.title_align === 'left' ? 72 : 84;
                    ov.w = ov.title_align === 'left' ? 936 : 912;
                    ov.y = 260;
                    ov.max_height = 1420;
                    ov.title_fontsize = baseTfs;
                    ov.body_fontsize = baseBfs;
                }
            }
        }
    }

    if (task.subtitleStyle && typeof task.subtitleStyle === 'object') {
        const st = task.subtitleStyle;
        if (!st._baseFontSize) st._baseFontSize = Number(st.fontsize) || 72;
        const baseSubFs = Number(st._baseFontSize) || 72;
        if (isLandscape) {
            st.fontsize = Math.max(36, Math.min(64, Math.round(baseSubFs * 0.84)));
            st.wrap_width_percent = 86;
            st.pos_y = Math.max(0.22, Math.min(0.78, Number(st.pos_y ?? 0.58)));
        } else if (isSquare) {
            st.fontsize = Math.max(34, Math.min(60, Math.round(baseSubFs * 0.82)));
            st.wrap_width_percent = 86;
            st.pos_y = Math.max(0.22, Math.min(0.78, Number(st.pos_y ?? 0.58)));
        } else if (isCompactPortrait) {
            st.fontsize = Math.max(36, Math.min(66, Math.round(baseSubFs * 0.90)));
            st.wrap_width_percent = 86;
            st.pos_y = Math.max(0.22, Math.min(0.78, Number(st.pos_y ?? 0.58)));
        } else if (shouldReflowPortrait) {
            st.fontsize = baseSubFs;
        }
    }
    return task;
}

const NORTH_AMERICAN_EDGE_VOICES = Object.freeze([
    { id: 'edge:en-US-AndrewMultilingualNeural', label: 'Andrew (温暖牧师男声)', tone: 'pastor_warm' },
    { id: 'edge:en-US-AvaMultilingualNeural', label: 'Ava (治愈祈祷女声)', tone: 'gentle_female' },
    { id: 'edge:en-US-BrianMultilingualNeural', label: 'Brian (沉稳福音男声)', tone: 'deep_male' },
    { id: 'edge:en-US-EmmaMultilingualNeural', label: 'Emma (柔和晨祷女声)', tone: 'soft_female' },
    { id: 'edge:en-US-ChristopherNeural', label: 'Christopher (庄重经文男低音)', tone: 'scripture_bass' },
    { id: 'edge:en-US-AriaNeural', label: 'Aria (真挚见证女声)', tone: 'earnest_female' },
    { id: 'edge:en-US-EricNeural', label: 'Eric (坚定守护男声)', tone: 'protective_male' },
    { id: 'edge:en-US-MichelleNeural', label: 'Michelle (慈爱晚祷女声)', tone: 'peaceful_female' },
]);

/**
 * 24 Curated North American Prayer Visual Recipes across 4 viral families.
 * Each recipe declares `suitableBrightness` ('any' | 'dark_or_medium' | 'bright_safe')
 * and carries concrete overlay / subtitle overrides so every item in a 20-batch looks distinct
 * while keeping crisp readability against its background video.
 */
const PRAYER_STYLE_RECIPES = Object.freeze([
    // ━━━ Family 1: AE 电影滚屏 + 顶部信仰挂饰 (ae_cinematic_scroll) ━━━
    {
        id: 'recipe-ae-01',
        name: '🎬 AE 3D滚筒圣卷 · 翡翠护底金字',
        family: 'ae_cinematic_scroll',
        familyLabel: 'AE电影滚屏',
        suitableBrightness: 'bright_safe',
        scrollPresetId: 'sc-285',
        topMascot: 'peace_dove_rose',
        scrollOverrides: {
            scroll_ae_mode: 'ae_3d_drum_scroll',
            scroll_ae_particle_mode: 'holy_gold_dust',
            bg_enabled: true,
            bg_color: '#0D2622',
            bg_opacity: 86,
            bg_radius: 28,
            bg_top_mascot: 'peace_dove_rose',
            color: '#FFFBEB',
            use_stroke: true,
            stroke_color: '#071714',
            stroke_width: 3,
        },
    },
    {
        id: 'recipe-ae-02',
        name: '🕯️ AE 聚光呼吸圣咏 · 烛光十字暗夜金',
        family: 'ae_cinematic_scroll',
        familyLabel: 'AE电影滚屏',
        suitableBrightness: 'dark_or_medium',
        scrollPresetId: 'sc-286',
        topMascot: 'sacred_candle_cross',
        scrollOverrides: {
            scroll_ae_mode: 'ae_spotlight_breathe',
            scroll_ae_particle_mode: 'warm_candle_embers',
            bg_enabled: false,
            color: '#FEF3C7',
            use_stroke: true,
            stroke_color: '#1C1008',
            stroke_width: 4,
            use_shadow: true,
            shadow_color: '#000000',
            shadow_blur: 14,
        },
    },
    {
        id: 'recipe-ae-03',
        name: '🎗️ AE 流金丝带跟读 · 深蓝夜祷护底',
        family: 'ae_cinematic_scroll',
        familyLabel: 'AE电影滚屏',
        suitableBrightness: 'bright_safe',
        scrollPresetId: 'sc-287',
        topMascot: 'golden_cross_halo',
        scrollOverrides: {
            scroll_ae_mode: 'ae_holy_ribbon',
            scroll_ae_ribbon_color: '#F59E0B',
            bg_enabled: true,
            bg_color: '#0F172A',
            bg_opacity: 85,
            bg_radius: 26,
            bg_top_mascot: 'golden_cross_halo',
            color: '#F8FAFC',
            scroll_typewriter_enabled: true,
            scroll_tw_speech_sync: true,
            scroll_tw_active_highlight: true,
            scroll_tw_active_color: '#FDE047',
        },
    },
    {
        id: 'recipe-ae-04',
        name: '❄️ AE 圣诞飘雪滚屏 · 皇室酒红绒底',
        family: 'ae_cinematic_scroll',
        familyLabel: 'AE电影滚屏',
        suitableBrightness: 'bright_safe',
        scrollPresetId: 'sc-288',
        topMascot: 'peace_dove_rose',
        scrollOverrides: {
            scroll_ae_mode: 'ae_3d_drum_scroll',
            scroll_ae_particle_mode: 'festive_snow_sparks',
            bg_enabled: true,
            bg_color: '#3B0A18',
            bg_opacity: 88,
            bg_radius: 30,
            color: '#FFF1F2',
            use_stroke: true,
            stroke_color: '#1F040B',
            stroke_width: 2.5,
        },
    },
    {
        id: 'recipe-ae-05',
        name: '✨ AE 圣殿天光滚轴 · 象牙白厚描边',
        family: 'ae_cinematic_scroll',
        familyLabel: 'AE电影滚屏',
        suitableBrightness: 'dark_or_medium',
        scrollPresetId: 'sc-289',
        topMascot: 'golden_cross_halo',
        scrollOverrides: {
            scroll_ae_mode: 'ae_spotlight_breathe',
            scroll_ae_particle_mode: 'holy_gold_dust',
            bg_enabled: false,
            color: '#FFFFFF',
            use_stroke: true,
            stroke_color: '#090D16',
            stroke_width: 5,
            use_shadow: true,
            shadow_color: '#000000',
            shadow_blur: 16,
        },
    },
    {
        id: 'recipe-ae-06',
        name: '🕊️ AE 柔焦逐行高亮框 · 橄榄深林护底',
        family: 'ae_cinematic_scroll',
        familyLabel: 'AE电影滚屏',
        suitableBrightness: 'bright_safe',
        scrollPresetId: 'sc-290',
        topMascot: 'peace_dove_rose',
        scrollOverrides: {
            scroll_ae_mode: 'ae_holy_ribbon',
            scroll_ae_ribbon_color: '#10B981',
            bg_enabled: true,
            bg_color: '#11221B',
            bg_opacity: 86,
            bg_radius: 26,
            scroll_typewriter_enabled: true,
            scroll_tw_speech_sync: true,
            scroll_tw_active_box_enabled: true,
            scroll_tw_active_box_color: '#FDE68A',
            scroll_tw_active_color: '#0F172A',
            color: '#F1F5F9',
        },
    },

    // ━━━ Family 2: 北美爆款祈祷画板长卷轴 (prayer_board_scroll) ━━━
    {
        id: 'recipe-board-01',
        name: '🍷 北美爆款酒红标题 · 炭黑连体胶囊滚轴',
        family: 'prayer_board_scroll',
        familyLabel: '祈祷画板滚轴',
        suitableBrightness: 'bright_safe',
        scrollPresetId: 'sc-284',
        usePrayerTitle: true,
        scrollOverrides: {
            scroll_body_bg_enabled: true,
            scroll_body_bg_color: '#18181B',
            scroll_body_bg_opacity: 92,
            color: '#FAFAFA',
        },
    },
    {
        id: 'recipe-board-02',
        name: '🌹 柔粉圣心花饰画板 · 深棕暖金长卷',
        family: 'prayer_board_scroll',
        familyLabel: '祈祷画板滚轴',
        suitableBrightness: 'bright_safe',
        scrollPresetId: 'sc-283',
        usePrayerTitle: true,
        scrollOverrides: {},
    },
    {
        id: 'recipe-board-03',
        name: '🎀 皇室莓紫香槟胶囊 · 蝴蝶结跟读卷轴',
        family: 'prayer_board_scroll',
        familyLabel: '祈祷画板滚轴',
        suitableBrightness: 'bright_safe',
        scrollPresetId: 'sc-308',
        scrollOverrides: {},
    },
    {
        id: 'recipe-board-04',
        name: '🌲 上下羽化墨绿祈祷卡 · 烫金细边长卷',
        family: 'prayer_board_scroll',
        familyLabel: '祈祷画板滚轴',
        suitableBrightness: 'bright_safe',
        scrollPresetId: 'sc-01',
        scrollOverrides: {
            bg_enabled: true,
            bg_color: '#13332E',
            bg_opacity: 86,
            bg_radius: 24,
            feather_top: 72,
            feather_bottom: 72,
            font_family: 'Playfair Display',
            fontsize: 46,
            bold: true,
            color: '#FEFCE8',
            use_stroke: false,
            scroll_focus_flow_enabled: true,
        },
    },
    {
        id: 'recipe-board-05',
        name: '📜 羊皮卷暖米白祈祷板 · 深胡桃木衬线字',
        family: 'prayer_board_scroll',
        familyLabel: '祈祷画板滚轴',
        suitableBrightness: 'bright_safe',
        scrollPresetId: 'sc-01',
        usePrayerTitle: true,
        scrollOverrides: {
            bg_enabled: true,
            bg_color: '#FFFBEB',
            bg_opacity: 95,
            bg_radius: 28,
            bg_bookmark_enabled: true,
            bg_bookmark_color: '#B45309',
            font_family: 'Georgia',
            fontsize: 45,
            bold: true,
            color: '#1E1B18',
            title_color: '#991B1B',
            use_stroke: false,
            use_shadow: false,
        },
    },
    {
        id: 'recipe-board-06',
        name: '🌌 午夜圣堂尖拱画板 · 琥珀金句高亮卷',
        family: 'prayer_board_scroll',
        familyLabel: '祈祷画板滚轴',
        suitableBrightness: 'bright_safe',
        scrollPresetId: 'sc-01',
        scrollOverrides: {
            bg_enabled: true,
            bg_shape: 'cathedral_pointed',
            bg_color: '#0B132B',
            bg_opacity: 88,
            bg_radius: 28,
            font_family: 'Merriweather',
            fontsize: 45,
            bold: true,
            color: '#F8FAFC',
            scroll_typewriter_enabled: true,
            scroll_tw_speech_sync: true,
            scroll_tw_active_highlight: true,
            scroll_tw_active_color: '#FBBF24',
        },
    },

    // ━━━ Family 3: 固定显示「小话」祈祷卡 (fixed_quote_card) ━━━
    {
        id: 'recipe-quote-01',
        name: '💬 PrayMore同款纯白连体胶囊 · God酒红标重',
        family: 'fixed_quote_card',
        familyLabel: '固定小话祈祷卡',
        suitableBrightness: 'bright_safe',
        isFixedQuote: true,
        scrollOverrides: {
            x: 60, y: 880, w: 960, h: 780,
            scroll_fixed_display: true,
            scroll_auto_fit_text: true,
            scroll_min_fontsize: 28,
            font_family: 'Montserrat',
            fontsize: 48,
            bold: true,
            color: '#111827',
            use_stroke: false,
            use_shadow: false,
            bg_enabled: false,
            scroll_body_bg_enabled: true,
            scroll_body_bg_mode: 'inline',
            scroll_body_bg_style: 'solid',
            scroll_body_bg_color: '#F9FAFB',
            scroll_body_bg_opacity: 95,
            scroll_body_bg_radius: 22,
            scroll_body_bg_pad_h: 26,
            scroll_body_bg_pad_top: 10,
            scroll_body_bg_pad_bottom: 10,
            auto_color_rules: [
                { type: 'keyword', keywords: ['God', 'Jesus', 'Lord', 'Amen', 'Father', 'Christ'], color: '#881337', bold: true },
            ],
        },
    },
    {
        id: 'recipe-quote-02',
        name: '🖤 磨砂黑金句小话卡 · 琥珀Amen关键词',
        family: 'fixed_quote_card',
        familyLabel: '固定小话祈祷卡',
        suitableBrightness: 'bright_safe',
        isFixedQuote: true,
        scrollOverrides: {
            x: 65, y: 820, w: 950, h: 800,
            scroll_fixed_display: true,
            scroll_auto_fit_text: true,
            scroll_min_fontsize: 28,
            font_family: 'Playfair Display',
            fontsize: 46,
            bold: true,
            color: '#FFFFFF',
            use_stroke: false,
            bg_enabled: true,
            bg_color: '#090D16',
            bg_opacity: 88,
            bg_radius: 30,
            bg_top_mascot: 'golden_cross_halo',
            auto_color_rules: [
                { type: 'keyword', keywords: ['God', 'Jesus', 'Lord', 'Amen', 'Peace', 'Bless'], color: '#FBBF24', bold: true },
            ],
        },
    },
    {
        id: 'recipe-quote-03',
        name: '🕊️ 暖白黑双描边小话卡 · 白鸽信仰顶标',
        family: 'fixed_quote_card',
        familyLabel: '固定小话祈祷卡',
        suitableBrightness: 'bright_safe',
        isFixedQuote: true,
        scrollOverrides: {
            x: 70, y: 840, w: 940, h: 780,
            scroll_fixed_display: true,
            scroll_auto_fit_text: true,
            scroll_min_fontsize: 28,
            font_family: 'Arimo',
            fontsize: 46,
            bold: true,
            color: '#18181B',
            use_stroke: false,
            bg_enabled: true,
            bg_color: '#FFFFFF',
            bg_opacity: 94,
            bg_radius: 26,
            bg_top_mascot: 'peace_dove_rose',
            auto_color_rules: [
                { type: 'keyword', keywords: ['God', 'Jesus', 'Amen', 'Family', 'Miracle'], color: '#991B1B', bold: true },
            ],
        },
    },
    {
        id: 'recipe-quote-04',
        name: '🌿 深森松绿圣诞小话卡 · 香槟金圣洁祝福',
        family: 'fixed_quote_card',
        familyLabel: '固定小话祈祷卡',
        suitableBrightness: 'bright_safe',
        isFixedQuote: true,
        scrollOverrides: {
            x: 65, y: 830, w: 950, h: 800,
            scroll_fixed_display: true,
            scroll_auto_fit_text: true,
            scroll_min_fontsize: 28,
            font_family: 'Georgia',
            fontsize: 46,
            bold: true,
            color: '#FEFCE8',
            use_stroke: false,
            bg_enabled: true,
            bg_color: '#0F2922',
            bg_opacity: 90,
            bg_radius: 28,
            bg_bookmark_enabled: true,
            bg_bookmark_color: '#D97706',
            auto_color_rules: [
                { type: 'keyword', keywords: ['God', 'Jesus', 'Amen', 'Peace', 'Home'], color: '#FDE68A', bold: true },
            ],
        },
    },
    {
        id: 'recipe-quote-05',
        name: '🕯️ 勃艮第红金框小话卡 · 庄严晚祷箴言',
        family: 'fixed_quote_card',
        familyLabel: '固定小话祈祷卡',
        suitableBrightness: 'bright_safe',
        isFixedQuote: true,
        scrollOverrides: {
            x: 65, y: 830, w: 950, h: 800,
            scroll_fixed_display: true,
            scroll_auto_fit_text: true,
            scroll_min_fontsize: 28,
            font_family: 'Merriweather',
            fontsize: 45,
            bold: true,
            color: '#FFF1F2',
            use_stroke: false,
            bg_enabled: true,
            bg_color: '#450A1A',
            bg_opacity: 90,
            bg_radius: 28,
            bg_top_mascot: 'sacred_candle_cross',
            auto_color_rules: [
                { type: 'keyword', keywords: ['God', 'Jesus', 'Amen', 'Heal', 'Protect'], color: '#FCD34D', bold: true },
            ],
        },
    },
    {
        id: 'recipe-quote-06',
        name: '✨ 深夜微光纯字小话 · 粗黑描边立体阴影',
        family: 'fixed_quote_card',
        familyLabel: '固定小话祈祷卡',
        suitableBrightness: 'dark_or_medium',
        isFixedQuote: true,
        scrollOverrides: {
            x: 70, y: 800, w: 940, h: 820,
            scroll_fixed_display: true,
            scroll_auto_fit_text: true,
            scroll_min_fontsize: 30,
            font_family: 'Montserrat',
            fontsize: 50,
            bold: true,
            color: '#FFFFFF',
            use_stroke: true,
            stroke_color: '#000000',
            stroke_width: 6,
            use_shadow: true,
            shadow_color: '#000000',
            shadow_blur: 14,
            bg_enabled: false,
            auto_color_rules: [
                { type: 'keyword', keywords: ['God', 'Jesus', 'Amen', 'Heaven', 'Faith'], color: '#FDE047', bold: true },
            ],
        },
    },

    // ━━━ Family 4: 北美高赞大字逐词 T 字幕 (kinetic_t_subtitle) ━━━
    {
        id: 'recipe-tsub-01',
        name: '🌟 拱形衬线打字放大 (sub-369) · 圣诗电影感',
        family: 'kinetic_t_subtitle',
        familyLabel: '大字逐词T字幕',
        suitableBrightness: 'dark_or_medium',
        subtitlePresetKey: 'sub-369',
        subtitleOverrides: {
            pos_y: 0.56,
            use_stroke: true,
            color_outline: '#090D16',
            border_width: 5,
        },
    },
    {
        id: 'recipe-tsub-02',
        name: '💎 雾化柔焦冰青高亮 (sub-368) · 清澈福音',
        family: 'kinetic_t_subtitle',
        familyLabel: '大字逐词T字幕',
        suitableBrightness: 'dark_or_medium',
        subtitlePresetKey: 'sub-368',
        subtitleOverrides: {
            pos_y: 0.58,
            use_stroke: true,
            color_outline: '#0F172A',
            border_width: 5,
        },
    },
    {
        id: 'recipe-tsub-03',
        name: '🔥 经典黄字厚黑边 · 强冲击口播宣祷',
        family: 'kinetic_t_subtitle',
        familyLabel: '大字逐词T字幕',
        suitableBrightness: 'bright_safe',
        subtitlePresetKey: '黄字黑边 (经典)',
        subtitleOverrides: {
            fontsize: 74,
            pos_y: 0.62,
            use_stroke: true,
            color_outline: '#000000',
            border_width: 7,
            shadow_blur: 8,
        },
    },
    {
        id: 'recipe-tsub-04',
        name: '✨ 金色霓虹圣光 · 暖金氛围暗角字幕',
        family: 'kinetic_t_subtitle',
        familyLabel: '大字逐词T字幕',
        suitableBrightness: 'dark_or_medium',
        subtitlePresetKey: '金色霓虹环境光',
        subtitleOverrides: {
            fontsize: 74,
            pos_y: 0.55,
            use_stroke: true,
            color_outline: '#1A1206',
            border_width: 4,
        },
    },
    {
        id: 'recipe-tsub-05',
        name: '🟦 深海护底冰蓝卡拉OK · 亮景高对比',
        family: 'kinetic_t_subtitle',
        familyLabel: '大字逐词T字幕',
        suitableBrightness: 'bright_safe',
        subtitlePresetKey: '卡拉OK高亮',
        subtitleOverrides: {
            fontsize: 70,
            pos_y: 0.60,
            use_box: true,
            color_bg: '#090D16',
            opacity_bg: 215,
            box_radius: 18,
            box_padding: 18,
        },
    },
    {
        id: 'recipe-tsub-06',
        name: '🟧 琥珀动感逐词底块 · 热情福音宣告',
        family: 'kinetic_t_subtitle',
        familyLabel: '大字逐词T字幕',
        suitableBrightness: 'bright_safe',
        subtitlePresetKey: '节奏逐词',
        subtitleOverrides: {
            fontsize: 72,
            pos_y: 0.58,
            use_stroke: true,
            color_outline: '#000000',
            border_width: 6,
        },
    },
    // ━━━ Family 5: 📚 团队平铺祈祷模板库 (34套 Batch-Reels 同款: 01~14 & 57~76 → ov-63..ov-96) ━━━
    ...(Array.isArray(presetsInit.TEAM_FLAT_PRAYER_SPECS) ? presetsInit.TEAM_FLAT_PRAYER_SPECS.map((spec) => ({
        id: spec.recipeId,
        name: spec.fullName,
        family: 'team_flat_prayer_card',
        familyLabel: `团队平铺·${spec.styleKind}`,
        suitableBrightness: spec.suitableBrightness || 'bright_safe',
        isFixedQuote: true,
        overlayPresetId: spec.presetId,
        brNumber: spec.brNumber,
        alias: spec.alias,
        shortName: spec.shortName,
        styleKind: spec.styleKind,
        palette: spec.palette,
        moodTags: spec.moodTags || [],
    })) : []),
]);

/**
 * 24 Offline Distinct North American Viral Prayers (used when Gemini key is absent or offline mode is chosen).
 * Tagged by visual mood so stormy/snowy, candle/night, morning/nature, and general clips each get fitting prayers.
 */
const OFFLINE_PRAYER_LIBRARY = Object.freeze([
    { title: 'TONIGHT, GOD COVERS YOUR HOME', mood: 'night', body: 'Heavenly Father, as night falls over our home, place Your mighty angels at every door and window. Let no fear, sickness, or anxiety cross this threshold tonight. Grant my family deep, healing sleep in Jesus name. Amen.' },
    { title: 'PROTECTION THROUGH EVERY STORM', mood: 'storm', body: 'Lord Jesus, when cold winds and heavy storms rise around us, You remain our unshakable shelter. Protect everyone traveling on the roads today and bring every loved one safely home under Your wings. Amen.' },
    { title: 'A MORNING BLESSING OF GRACE', mood: 'bright', body: 'Good morning, Lord. Thank You for breath in my lungs and mercy that begins fresh today. Go before my family, open doors no man can shut, and fill our hearts with quiet unshakable peace. Amen.' },
    { title: 'HEALING OVER BODY AND MIND', mood: 'candle', body: 'Father God, touch every tired body and heavy heart reading this prayer right now. Rebuke every hidden pain, calm racing thoughts, and restore strength from the crown of our head to the soles of our feet. Amen.' },
    { title: 'GOD IS PROTECTING YOUR FAMILY', mood: 'storm', body: 'Hard times are testing many homes, yet if you feel God has been shielding your family through unseen dangers, pause and whisper thank You. May His hedge of fire surround your children all week long. Amen.' },
    { title: 'PEACE THAT SURPASSES WORRY', mood: 'night', body: 'Lord, I hand You every bill, every unanswered question, and every silent tear I carried today. Replace my worry with Your supernatural peace, because You never fail those who trust in You. Amen.' },
    { title: 'DOORS OF BREAKTHROUGH ARE OPENING', mood: 'bright', body: 'Almighty Father, before this month ends, let unexpected favor locate my household. Turn delays into testimonies, dry seasons into harvest, and let our home overflow with gratitude and joy. Amen.' },
    { title: 'GUARDIAN ANGELS OVER OUR CHILDREN', mood: 'general', body: 'Lord Jesus, wherever my children and grandchildren walk today, surround them with wise friends, pure hearts, and divine protection. Keep their steps far from harm and close to Your truth. Amen.' },
    { title: 'LIGHT IN THE DARKEST VALLEY', mood: 'candle', body: 'Even when the path ahead looks dim, Your Word says the light shines in the darkness and the darkness cannot overcome it. Lift every shadow of depression from this home tonight, Lord. Amen.' },
    { title: 'BLESSING OVER THIS WEEK', mood: 'bright', body: 'Father, I speak life, health, and steady provision over every person reading these words. May good news greet our phone, kindness fill our table, and Your grace guide every decision we make. Amen.' },
    { title: 'STRENGTH FOR THE WEARY HEART', mood: 'storm', body: 'To the one silently carrying everyone else while feeling exhausted inside: may the Lord renew your strength like the eagle, wipe away hidden sorrow, and remind you that you never walk alone. Amen.' },
    { title: 'RESTORE JOY TO OUR HOUSEHOLD', mood: 'general', body: 'Precious Lord, mend every strained conversation and heal every quiet hurt inside our family. Let forgiveness flow freely, laughter return to our rooms, and love bind us together in peace. Amen.' },
    { title: 'A PRAYER FOR UNEXPECTED MERCY', mood: 'candle', body: 'Jesus, You still work miracles in quiet moments when nobody else sees. Step into the impossible situation weighing on my heart today and turn it into a story of Your faithfulness. Amen.' },
    { title: 'SAFEKEEPING IN COMING DAYS', mood: 'storm', body: 'Lord of Heaven, shield our neighborhood from accidents, severe weather, and sudden loss. Keep watch over first responders, elders, and little ones, and wrap our community in mercy. Amen.' },
    { title: 'GRATITUDE FOR DAILY BREAD', mood: 'bright', body: 'Thank You, Father, for roofs over our heads, warmth in our rooms, and food upon our table. Teach us to rest in Your provision and bless us so we may be a blessing to others. Amen.' },
    { title: 'CALM EVERY ANXIOUS THOUGHT', mood: 'night', body: 'Speak Peace, be still over my mind right now, Lord Jesus. Quiet the noise of the world, steady my heartbeat, and remind my soul that tomorrow is already safe in Your hands. Amen.' },
    { title: 'FAVOR AND WISDOM AT WORK', mood: 'bright', body: 'Heavenly Father, bless the work of our hands today. Grant clarity where there was confusion, patience where there was pressure, and steady favor in every room we walk into. Amen.' },
    { title: 'SACRED COVERING OVER LOVED ONES', mood: 'candle', body: 'Lord, for every family member far away tonight, reach across the miles with Your loving hand. Keep them healthy, comforted, and reminded that prayers are rising for them at home. Amen.' },
    { title: 'NEW SEASON OF PEACE AND HOPE', mood: 'general', body: 'Father God, I declare that old cycles of stress and setback stop here. Welcome our family into a season of clear answers, mended health, and steady spiritual peace in Christ. Amen.' },
    { title: 'WHEN YOU WHISPER JESUS', mood: 'night', body: 'There is still power, comfort, and deliverance in the name of Jesus. May His presence fill your room right now, lift the weight off your shoulders, and bring sweet rest to your spirit. Amen.' },
    { title: 'DIVINE HEALTH AND LONGEVITY', mood: 'bright', body: 'Lord, bless our parents, elders, and loved ones with vibrant strength, clear minds, and peaceful days. Satisfy our family with long life and show us Your salvation every morning. Amen.' },
    { title: 'COURAGE TO KEEP BELIEVING', mood: 'storm', body: 'Do not lose heart if your prayer has not been answered yet. May the God of hope strengthen your faith today and prove that His timing is always worth the wait. Amen.' },
    { title: 'GRACE OVER OUR MARRIAGE & HOME', mood: 'candle', body: 'Father, anchor our home in patience, humility, and enduring love. Guard our unity from bitterness and let Your warmth shine from our living room to everyone we meet. Amen.' },
    { title: 'SEVEN DAYS OF QUIET BLESSING', mood: 'general', body: 'May the Lord bless you and keep you; may His face shine upon your home and grant you peace. Step forward in confidence knowing Heaven goes before you today. Amen.' },
]);

function naturalCompare(a, b) {
    return String(a || '').localeCompare(String(b || ''), undefined, { numeric: true, sensitivity: 'base' });
}

function isMediaFile(filePath) {
    const ext = path.extname(String(filePath || '')).toLowerCase();
    return VIDEO_EXTS.has(ext) || IMAGE_EXTS.has(ext);
}

function isImageFile(filePath) {
    const ext = path.extname(String(filePath || '')).toLowerCase();
    return IMAGE_EXTS.has(ext);
}

function sanitizeInputPath(rawPath, label = '路径') {
    const clean = String(rawPath || '').trim();
    if (!clean) throw new Error(`${label}不能为空`);
    if (clean.includes('\x00')) throw new Error(`${label}包含非法字符`);
    return path.resolve(clean);
}

async function runWithConcurrency(items, limit, worker) {
    const results = new Array(items.length);
    let cursor = 0;
    const runners = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
        while (true) {
            const idx = cursor++;
            if (idx >= items.length) break;
            results[idx] = await worker(items[idx], idx);
        }
    });
    await Promise.all(runners);
    return results;
}

/**
 * Probe duration, dimensions, keyframe JPEG thumbnail, and center-box RGB luminance for one media file.
 */
async function probeMaterialVisualProfile(filePath, options = {}) {
    const absPath = sanitizeInputPath(filePath, '素材文件');
    if (!fs.existsSync(absPath)) {
        throw new Error(`素材文件不存在: ${absPath}`);
    }
    const ext = path.extname(absPath).toLowerCase();
    const isImg = IMAGE_EXTS.has(ext);
    let duration = isImg ? 0 : 8.0;
    let width = 1080;
    let height = 1920;
    let hasAudio = false;

    if (!isImg) {
        try {
            const probeRes = await ffmpegService.runCommand('ffprobe', [
                '-v', 'error',
                '-show_entries', 'format=duration:stream=codec_type,width,height',
                '-of', 'json',
                absPath,
            ], { timeout: 12000 });
            const parsed = JSON.parse(probeRes.stdout || '{}');
            const fmtDur = parseFloat(parsed?.format?.duration);
            if (Number.isFinite(fmtDur) && fmtDur > 0) duration = Math.round(fmtDur * 100) / 100;
            const streams = Array.isArray(parsed?.streams) ? parsed.streams : [];
            const vStream = streams.find(s => s.codec_type === 'video');
            if (vStream) {
                if (Number(vStream.width) > 0) width = Number(vStream.width);
                if (Number(vStream.height) > 0) height = Number(vStream.height);
            }
            hasAudio = streams.some(s => s.codec_type === 'audio');
        } catch (_) {}
    }

    const sampleTimeSec = isImg ? 0 : Math.max(0, Math.min(duration * 0.3, 1.5));
    let avgLuma = 110;
    let centerBoxLuma = 110;
    let warmth = 'neutral';
    let thumbDataUrl = '';

    if (options.skipFfmpegVisual !== true) {
        const tmpDir = settingsService.getSecureTmpDir('ai_director_probe');
        const uid = crypto.randomBytes(6).toString('hex');
        const rawRgbPath = path.join(tmpDir, `rgb_${uid}.raw`);
        const jpgPath = path.join(tmpDir, `thumb_${uid}.jpg`);

        try {
            const seekArgs = isImg ? [] : ['-ss', String(sampleTimeSec.toFixed(2))];
            await ffmpegService.runCommand('ffmpeg', [
                '-y', '-hide_banner', '-loglevel', 'error',
                ...seekArgs,
                '-i', absPath,
                '-frames:v', '1',
                '-vf', 'scale=32:32:force_original_aspect_ratio=increase,crop=32:32',
                '-f', 'rawvideo',
                '-pix_fmt', 'rgb24',
                rawRgbPath,
            ], { timeout: 12000 });

            if (fs.existsSync(rawRgbPath)) {
                const buf = fs.readFileSync(rawRgbPath);
                if (buf.length >= 32 * 32 * 3) {
                    let totalLuma = 0;
                    let centerLumaSum = 0;
                    let centerCount = 0;
                    let rSum = 0;
                    let bSum = 0;
                    for (let py = 0; py < 32; py++) {
                        for (let px = 0; px < 32; px++) {
                            const off = (py * 32 + px) * 3;
                            const r = buf[off];
                            const g = buf[off + 1];
                            const b = buf[off + 2];
                            const luma = 0.299 * r + 0.587 * g + 0.114 * b;
                            totalLuma += luma;
                            rSum += r;
                            bSum += b;
                            // Middle-lower prayer text zone (x: 12%..88%, y: 32%..86%)
                            if (px >= 4 && px <= 27 && py >= 10 && py <= 27) {
                                centerLumaSum += luma;
                                centerCount++;
                            }
                        }
                    }
                    avgLuma = Math.round(totalLuma / 1024);
                    centerBoxLuma = centerCount > 0 ? Math.round(centerLumaSum / centerCount) : avgLuma;
                    const rbDiff = (rSum - bSum) / 1024;
                    warmth = rbDiff > 18 ? 'warm' : (rbDiff < -18 ? 'cool' : 'neutral');
                }
            }

            if (options.includeThumbnail !== false) {
                const thumbSpec = resolveAspectRatioSpec(options.aspectRatio, options.targetWidth, options.targetHeight);
                const tW = thumbSpec.thumbW || 270;
                const tH = thumbSpec.thumbH || 480;
                await ffmpegService.runCommand('ffmpeg', [
                    '-y', '-hide_banner', '-loglevel', 'error',
                    ...seekArgs,
                    '-i', absPath,
                    '-frames:v', '1',
                    '-vf', `scale=${tW}:${tH}:force_original_aspect_ratio=increase,crop=${tW}:${tH}`,
                    '-q:v', '6',
                    jpgPath,
                ], { timeout: 12000 });

                if (fs.existsSync(jpgPath)) {
                    const jpgBuf = fs.readFileSync(jpgPath);
                    thumbDataUrl = `data:image/jpeg;base64,${jpgBuf.toString('base64')}`;
                }
            }
        } catch (_) {
            // Keep sensible defaults if media frame decode fails in headless CI without video codecs
        } finally {
            try { if (fs.existsSync(rawRgbPath)) fs.unlinkSync(rawRgbPath); } catch (_) {}
            try { if (fs.existsSync(jpgPath)) fs.unlinkSync(jpgPath); } catch (_) {}
        }
    }

    const brightnessClass = centerBoxLuma >= 150
        ? 'bright'
        : (centerBoxLuma <= 92 ? 'dark' : 'medium');

    const inferredMood = brightnessClass === 'dark'
        ? (warmth === 'warm' ? 'candle' : 'night')
        : (brightnessClass === 'bright'
            ? (warmth === 'cool' ? 'storm' : 'bright')
            : 'general');

    return {
        filePath: absPath,
        fileName: path.basename(absPath),
        isImage: isImg,
        duration,
        width,
        height,
        hasAudio,
        avgLuma,
        centerBoxLuma,
        warmth,
        brightnessClass,
        inferredMood,
        thumbDataUrl,
    };
}

/**
 * Scan a material folder OR explicit path list.
 * Supports:
 *   - 20 direct media files in a folder
 *   - 20 subfolders (each subfolder containing 1+ clips -> primary clip + bgClipPool)
 */
async function scanMaterials(options = {}) {
    const maxCount = Math.max(1, Math.min(100, Number(options.maxCount) || 20));
    const rawUnits = [];

    if (Array.isArray(options.mediaPaths) && options.mediaPaths.length > 0) {
        const sortedInputs = [...options.mediaPaths].map(p => sanitizeInputPath(p, '素材路径'));
        for (const p of sortedInputs) {
            if (!fs.existsSync(p)) continue;
            const st = fs.statSync(p);
            if (st.isDirectory()) {
                const subFiles = fs.readdirSync(p)
                    .map(f => path.join(p, f))
                    .filter(fp => {
                        try { return fs.statSync(fp).isFile() && isMediaFile(fp); } catch (_) { return false; }
                    })
                    .sort(naturalCompare);
                if (subFiles.length > 0) {
                    rawUnits.push({
                        unitName: path.basename(p),
                        kind: subFiles.length > 1 ? 'clip_pool_folder' : 'single_folder',
                        primaryPath: subFiles[0],
                        poolPaths: subFiles,
                    });
                }
            } else if (st.isFile() && isMediaFile(p)) {
                rawUnits.push({
                    unitName: path.parse(p).name,
                    kind: 'single_file',
                    primaryPath: p,
                    poolPaths: [p],
                });
            }
        }
    } else if (options.folderPath) {
        const rootDir = sanitizeInputPath(options.folderPath, '素材文件夹');
        if (!fs.existsSync(rootDir) || !fs.statSync(rootDir).isDirectory()) {
            throw new Error(`素材文件夹不存在或不可读: ${rootDir}`);
        }
        const entries = fs.readdirSync(rootDir, { withFileTypes: true });
        const subDirs = entries
            .filter(e => e.isDirectory() && !e.name.startsWith('.'))
            .map(e => e.name)
            .sort(naturalCompare);
        const directMedia = entries
            .filter(e => e.isFile() && isMediaFile(e.name))
            .map(e => path.join(rootDir, e.name))
            .sort(naturalCompare);

        // If folder contains media subfolders (e.g. 20 sets of clips), prioritize subfolders first, then direct media
        for (const subName of subDirs) {
            const subDir = path.join(rootDir, subName);
            const subFiles = fs.readdirSync(subDir)
                .map(f => path.join(subDir, f))
                .filter(fp => {
                    try { return fs.statSync(fp).isFile() && isMediaFile(fp); } catch (_) { return false; }
                })
                .sort(naturalCompare);
            if (subFiles.length > 0) {
                rawUnits.push({
                    unitName: subName,
                    kind: subFiles.length > 1 ? 'clip_pool_folder' : 'single_folder',
                    primaryPath: subFiles[0],
                    poolPaths: subFiles,
                });
            }
        }
        for (const fp of directMedia) {
            rawUnits.push({
                unitName: path.parse(fp).name,
                kind: 'single_file',
                primaryPath: fp,
                poolPaths: [fp],
            });
        }
    } else {
        throw new Error('请提供素材文件夹路径 (folderPath) 或素材文件列表 (mediaPaths)');
    }

    if (rawUnits.length === 0) {
        throw new Error('所选目录内未找到可用的视频或图片素材 (.mp4/.mov/.jpg/.png/.webp)');
    }

    // If user asked for e.g. 20 sets and provided fewer (say 10 clips), cycle cleanly only when allowCycleMaterials !== false
    const targetCount = options.exactCount
        ? maxCount
        : Math.min(maxCount, rawUnits.length);

    const selectedUnits = [];
    for (let i = 0; i < targetCount; i++) {
        const base = rawUnits[i % rawUnits.length];
        selectedUnits.push({
            ...base,
            index: i,
            reusedMaterial: i >= rawUnits.length,
        });
    }

    // Probe unique primary paths once and reuse across cycled slots
    const uniquePrimaryPaths = [...new Set(selectedUnits.map(u => u.primaryPath))];
    const profileMap = new Map();
    await runWithConcurrency(uniquePrimaryPaths, 4, async (fp) => {
        const prof = await probeMaterialVisualProfile(fp, {
            includeThumbnail: options.includeThumbnail !== false,
            skipFfmpegVisual: options.skipFfmpegVisual === true,
            aspectRatio: options.aspectRatio,
            targetWidth: options.targetWidth,
            targetHeight: options.targetHeight,
        });
        profileMap.set(fp, prof);
    });

    const materials = selectedUnits.map((unit, idx) => {
        const prof = profileMap.get(unit.primaryPath) || {};
        return {
            index: idx,
            slotNumber: idx + 1,
            unitName: unit.unitName,
            kind: unit.kind,
            primaryPath: unit.primaryPath,
            poolPaths: unit.poolPaths,
            clipCount: unit.poolPaths.length,
            reusedMaterial: unit.reusedMaterial,
            ...prof,
        };
    });

    return {
        totalDiscoveredUnits: rawUnits.length,
        selectedCount: materials.length,
        materials,
    };
}

/**
 * List & search all 34 built-in Team Flat-Prayer Templates (Batch-Reels style: 01~14 & 57~76)
 * so external AI assistants (MCP / HTTP) and built-in AI Director can discover & select them by number, name, or style.
 */
function listTeamFlatTemplates(filter = {}) {
    const specs = Array.isArray(presetsInit.TEAM_FLAT_PRAYER_SPECS) ? presetsInit.TEAM_FLAT_PRAYER_SPECS : [];
    const q = String(filter?.query || '').trim().toLowerCase();
    const styleKind = String(filter?.styleKind || '').trim();
    const brNumber = String(filter?.brNumber || '').trim().replace(/^0+/, '');
    const filtered = specs.filter((s) => {
        if (styleKind && s.styleKind !== styleKind) return false;
        if (brNumber && s.brNumber.replace(/^0+/, '') !== brNumber) return false;
        if (q) {
            const hay = `${s.brNumber} ${s.alias} ${s.presetId} ${s.recipeId} ${s.shortName} ${s.fullName} ${s.styleKind} ${s.palette} ${(s.moodTags || []).join(' ')}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });
    return {
        total: specs.length,
        matched: filtered.length,
        styleKinds: ['圆角包字', '四方条', '渐变', '纯字', '蒙版'],
        aiDesignPrompt: presetsInit.AI_TEMPLATE_DESIGN_PROMPT || '',
        templates: filtered.map((s) => ({
            brNumber: s.brNumber,
            presetId: s.presetId,
            alias: s.alias,
            recipeId: s.recipeId,
            shortName: s.shortName,
            fullName: s.fullName,
            styleKind: s.styleKind,
            align: s.align,
            palette: s.palette,
            moodTags: s.moodTags || [],
        })),
    };
}

/**
 * Resolve an array of user/AI-supplied template identifiers (e.g. ["01", "br-05", "ov-63", "墨绿书卷", "recipe-team-69"])
 * into concrete style recipes from PRAYER_STYLE_RECIPES or learned AI styles.
 */
function resolveExplicitTemplateRecipes(templateIds = []) {
    const rawList = Array.isArray(templateIds) ? templateIds : (templateIds ? [templateIds] : []);
    if (!rawList.length) return [];
    const allPool = getAllAvailableStyleRecipes();
    const out = [];
    const seen = new Set();
    for (const rawId of rawList) {
        const token = String(rawId || '').trim();
        if (!token) continue;
        const lower = token.toLowerCase();
        const padNum = /^\d{1,2}$/.test(lower) ? lower.padStart(2, '0') : '';
        let hit = allPool.find((r) => (
            r.id === token || r.id.toLowerCase() === lower
            || (r.overlayPresetId && r.overlayPresetId.toLowerCase() === lower)
            || (r.alias && r.alias.toLowerCase() === lower)
            || (padNum && r.brNumber === padNum)
            || (r.shortName && (r.shortName === token || lower.includes(r.shortName.toLowerCase())))
            || (r.name && r.name.toLowerCase() === lower)
        ));
        if (!hit) {
            // Try partial match on name / styleKind
            hit = allPool.find((r) => r.family === 'team_flat_prayer_card' && (
                (r.name && r.name.toLowerCase().includes(lower))
                || (r.styleKind && r.styleKind === token)
            ));
        }
        if (hit && !seen.has(hit.id)) {
            seen.add(hit.id);
            out.push(hit);
        }
    }
    return out;
}

/**
 * Import a VK1:... Share Code, AI Design Code JSON, or VideoKit preset JSON directly into AI Director memory
 * so external AI assistants (MCP) and built-in AI Director can immediately generate batches with it.
 */
function importTemplateCodeToAiLibrary(rawText) {
    const parsed = presetsInit.parseImportedTemplatePayload?.(rawText);
    if (!parsed || !parsed.presets || Object.keys(parsed.presets).length === 0) {
        throw new Error('未能识别有效的模板代码：请传入 VK1:... 分享码、AI 设计代码 JSON，或 VideoKit 覆层预设 JSON。');
    }
    const imported = [];
    for (const [name, layers] of Object.entries(parsed.presets)) {
        const cleanLayers = Array.isArray(layers) ? layers : (layers?.layers || []);
        if (!cleanLayers.length) continue;
        const customRecipe = {
            id: `recipe-imported-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
            name: `✨ ${name}`,
            family: 'team_flat_prayer_card',
            familyLabel: 'AI/分享码导入模板',
            suitableBrightness: 'bright_safe',
            isFixedQuote: true,
            customOverlayLayers: JSON.parse(JSON.stringify(cleanLayers)),
        };
        const tr = trainAiDirectorStyle({
            name: customRecipe.name,
            recipe: customRecipe,
            visualNotes: `通过 ${parsed.source} 导入，含 ${cleanLayers.length} 层覆层配置`,
            source: `template_import_${parsed.source}`,
        });
        imported.push({
            name,
            source: parsed.source,
            layerCount: cleanLayers.length,
            recipeId: tr.learnedStyle?.id || customRecipe.id,
            shareCode: presetsInit.encodeTemplateShareCode?.(name, cleanLayers, '我的预设') || '',
        });
    }
    return {
        ok: true,
        source: parsed.source,
        importedCount: imported.length,
        imported,
    };
}

/**
 * List all curated prayer style recipes & voices for UI / MCP inspection.
 */
function listStyleRecipes() {
    const memory = loadAiDirectorMemory();
    const learned = Array.isArray(memory.learnedStyles) ? memory.learnedStyles : [];
    const allRecipes = [...learned, ...PRAYER_STYLE_RECIPES];
    const teamSummary = listTeamFlatTemplates();
    return {
        families: [
            { id: 'mixed', label: '🎨 五大爆款家族智能混搭（推荐 · 20条不重样）' },
            { id: 'team_flat_prayer_card', label: `📚 团队平铺祈祷模板库（${teamSummary.total}套 · Batch-Reels 同款）` },
            ...(learned.length > 0 ? [{ id: 'learned_ai', label: `🧠 我训练的爆款样式 (${learned.length}套)` }] : []),
            { id: 'ae_cinematic_scroll', label: '🎬 AE 电影滚屏 + 顶部信仰小图标' },
            { id: 'prayer_board_scroll', label: '📜 北美祈祷画板长卷轴' },
            { id: 'fixed_quote_card', label: '💬 固定显示「小话」祈祷卡' },
            { id: 'kinetic_t_subtitle', label: '✨ 高对比大字逐词 T 字幕' },
        ],
        recipes: allRecipes.map(r => ({
            id: r.id,
            name: r.name,
            family: r.family,
            familyLabel: r.familyLabel || (r.isLearned ? 'AI学习样式' : ''),
            suitableBrightness: r.suitableBrightness || 'bright_safe',
            isFixedQuote: Boolean(r.isFixedQuote),
            isLearned: Boolean(r.isLearned),
            ...(r.overlayPresetId ? { overlayPresetId: r.overlayPresetId, brNumber: r.brNumber, alias: r.alias, styleKind: r.styleKind } : {}),
        })),
        teamTemplates: teamSummary.templates,
        aiDesignPrompt: teamSummary.aiDesignPrompt,
        voices: NORTH_AMERICAN_EDGE_VOICES,
        aspectRatios: Object.values(ASPECT_RATIO_PRESETS),
        memorySummary: {
            learnedStylesCount: learned.length,
            learnedRulesCount: (memory.learnedRules || []).length,
            viralBenchmarksCount: (memory.viralBenchmarks || []).length,
        },
    };
}

function getAllAvailableStyleRecipes() {
    const memory = loadAiDirectorMemory();
    const learned = Array.isArray(memory.learnedStyles) ? memory.learnedStyles : [];
    return [...learned, ...PRAYER_STYLE_RECIPES];
}

/**
 * Smart non-repeating style recipe assignment based on material brightness & requested family.
 */
function pickStyleRecipesForMaterials(materials, options = {}) {
    const requestedFamily = String(options.layoutFamily || 'mixed').trim() || 'mixed';
    const seedRecipeId = String(options.seedRecipeId || '').trim();
    const sequelStyleStrategy = String(options.sequelStyleStrategy || 'family_variants').trim();
    const allPool = getAllAvailableStyleRecipes();
    const explicitRecipes = resolveExplicitTemplateRecipes(options.templateIds);
    if (explicitRecipes.length > 0) {
        return materials.map((_, idx) => explicitRecipes[idx % explicitRecipes.length]);
    }

    let candidatePool = allPool;
    if (seedRecipeId && sequelStyleStrategy === 'keep_winner') {
        const exact = allPool.find(r => r.id === seedRecipeId);
        if (exact) {
            return materials.map(() => exact);
        }
    }
    if (requestedFamily === 'learned_ai') {
        const learnedOnly = allPool.filter(r => r.isLearned);
        if (learnedOnly.length > 0) candidatePool = learnedOnly;
    } else if (requestedFamily !== 'mixed') {
        const filtered = allPool.filter(r => r.family === requestedFamily);
        if (filtered.length > 0) candidatePool = filtered;
    } else if (seedRecipeId && sequelStyleStrategy === 'family_variants') {
        const seedRec = allPool.find(r => r.id === seedRecipeId);
        if (seedRec) {
            const sameFam = allPool.filter(r => r.family === seedRec.family);
            const otherBrightSafe = allPool.filter(r => r.family !== seedRec.family && r.suitableBrightness === 'bright_safe');
            candidatePool = [...sameFam, ...otherBrightSafe];
        }
    }

    const usedIds = new Set();
    const assigned = [];
    const familyOrder = ['ae_cinematic_scroll', 'prayer_board_scroll', 'team_flat_prayer_card', 'fixed_quote_card', 'kinetic_t_subtitle'];

    for (let i = 0; i < materials.length; i++) {
        const mat = materials[i] || {};
        const isBright = mat.brightnessClass === 'bright';
        const preferredFam = requestedFamily === 'mixed'
            ? familyOrder[i % familyOrder.length]
            : requestedFamily;

        // Priority 1: Unused recipe in preferred family compatible with clip brightness
        let pick = candidatePool.find(r =>
            !usedIds.has(r.id)
            && r.family === preferredFam
            && (!isBright || r.suitableBrightness === 'bright_safe')
        );
        // Priority 2: Unused recipe across candidatePool compatible with clip brightness
        if (!pick) {
            pick = candidatePool.find(r =>
                !usedIds.has(r.id)
                && (!isBright || r.suitableBrightness === 'bright_safe')
            );
        }
        // Priority 3: Any unused recipe (QA self-healer will add protective dark backing if bright!)
        if (!pick) {
            pick = candidatePool.find(r => !usedIds.has(r.id));
        }
        // Priority 4: Cycle when batch > pool size
        if (!pick) {
            const brightSafePool = isBright
                ? candidatePool.filter(r => r.suitableBrightness === 'bright_safe')
                : candidatePool;
            const cyc = brightSafePool.length > 0 ? brightSafePool : candidatePool;
            pick = cyc[i % cyc.length];
        }

        usedIds.add(pick.id);
        assigned.push(pick);
    }

    return assigned;
}

/**
 * Pick a single alternative recipe for "🎲 换套样式" button in the 20-grid preview wall.
 */
function pickAlternativeStyleRecipe(material = {}, excludeRecipeIds = [], preferredFamily = 'mixed') {
    const exclude = new Set((Array.isArray(excludeRecipeIds) ? excludeRecipeIds : [excludeRecipeIds]).filter(Boolean));
    const isBright = material.brightnessClass === 'bright';
    const allPool = getAllAvailableStyleRecipes();
    let pool = allPool.filter(r => !exclude.has(r.id));
    if (preferredFamily === 'learned_ai') {
        const learnedPool = pool.filter(r => r.isLearned);
        if (learnedPool.length > 0) pool = learnedPool;
    } else if (preferredFamily && preferredFamily !== 'mixed') {
        const famPool = pool.filter(r => r.family === preferredFamily);
        if (famPool.length > 0) pool = famPool;
    }
    const safePool = isBright ? pool.filter(r => r.suitableBrightness === 'bright_safe') : pool;
    const finalPool = safePool.length > 0 ? safePool : (pool.length > 0 ? pool : allPool);
    return finalPool[Math.floor(Math.random() * finalPool.length)];
}

/**
 * Generate N distinct North American prayers (or viral sequels) using multimodal Gemini when configured,
 * with automatic offline prayer bank fallback.
 */
async function generatePrayersForMaterials(materials, options = {}) {
    const count = materials.length;
    const customPrayers = Array.isArray(options.customPrayers) ? options.customPrayers : [];
    if (customPrayers.length >= count) {
        return customPrayers.slice(0, count).map((item, idx) => {
            if (typeof item === 'string') {
                return {
                    title: `BLESSING & PRAYER #${idx + 1}`,
                    body: item.trim(),
                    source: 'custom',
                };
            }
            return {
                title: String(item?.title || `BLESSING & PRAYER #${idx + 1}`).trim(),
                body: String(item?.body || item?.text || '').trim(),
                source: 'custom',
            };
        });
    }

    const mode = String(options.mode || 'fresh').trim(); // 'fresh' | 'sequel'
    const themeHint = String(options.theme || '北美基督徒平安、家庭守护、医治与感恩祝福祷告').trim();
    const seedText = String(options.seedText || '').trim();
    const seedTitle = String(options.seedTitle || '').trim();
    const wordCountRange = options.isShortQuote ? '18 to 32 words' : '32 to 54 words';

    let geminiKeys = [];
    try {
        if (options.useAiCopy !== false && _isCloudGeminiAllowed()) {
            geminiKeys = settingsService.loadGeminiKeys();
        }
    } catch (_) {}

    if (geminiKeys.length > 0 && options.useAiCopy !== false) {
        try {
            const modelId = String(options.geminiModel || 'gemini-2.5-flash').trim();
            const generated = [];
            const chunkSize = 10;

            for (let offset = 0; offset < count; offset += chunkSize) {
                const slice = materials.slice(offset, offset + chunkSize);
                const parts = [];
                const sceneDescriptions = [];

                slice.forEach((mat, localIdx) => {
                    const globalNum = offset + localIdx + 1;
                    sceneDescriptions.push(`Clip #${globalNum} (file: "${mat.unitName}", brightness: ${mat.brightnessClass}, tone: ${mat.warmth})`);
                    if (mat.thumbDataUrl && mat.thumbDataUrl.startsWith('data:image/jpeg;base64,')) {
                        parts.push({ text: `Keyframe for Clip #${globalNum}:` });
                        parts.push({
                            inlineData: {
                                mimeType: 'image/jpeg',
                                data: mat.thumbDataUrl.replace(/^data:image\/jpeg;base64,/, ''),
                            },
                        });
                    }
                });

                const sequelClause = (mode === 'sequel' && seedText)
                    ? `\nVIRAL SEQUEL ("续贴") MODE:\nReference winning prayer title: "${seedTitle}"\nReference winning prayer text: "${seedText}"\nPreserve its emotional pacing, sentence punchiness, faith authority, and Amen call-to-action cadence, while writing ${slice.length} FRESH sister prayers with completely different opening hooks and zero repeated sentences.`
                    : '';

                const mem = loadAiDirectorMemory();
                const learnedRuleBlock = (mem.learnedRules || []).length > 0
                    ? `\nUSER PERMANENT LEARNED PREFERENCES (MUST FOLLOW):\n${mem.learnedRules.slice(0, 8).map(r => `- ${r.rule}`).join('\n')}`
                    : '';
                const viralRefBlock = (mem.viralBenchmarks || []).length > 0
                    ? `\nUSER PROVEN VIRAL BENCHMARK HOOKS (inspire tone & rhythm without copying):\n${mem.viralBenchmarks.slice(0, 3).map(v => `- "${v.body.slice(0, 140)}"`).join('\n')}`
                    : '';

                const promptText = `You are a top North American Christian Reels / TikTok prayer producer.
Look at each clip's visual mood (${sceneDescriptions.join('; ')}) and write ${slice.length} DISTINCT, deeply moving English prayers tailored to North American believers.
Theme focus: ${themeHint}${sequelClause}${learnedRuleBlock}${viralRefBlock}

STRICT RULES:
1. Every prayer MUST have a unique opening 5-word hook (never start two prayers the same way).
2. Match the visual atmosphere of each clip when keyframes are provided (e.g. snow/rain -> shelter & safe travel; candle/night -> peaceful sleep & healing; daylight/nature -> morning grace & breakthrough).
3. Length of each prayer body: ${wordCountRange}, natural spoken cadence, ending with "Amen."
4. Also provide a short punchy uppercase card header "title" (4 to 8 words, e.g. "TONIGHT, GOD COVERS YOUR HOME").
5. Return ONLY a valid JSON array of ${slice.length} objects: [{"title":"...","body":"..."}] with no markdown fences.`;

                parts.push({ text: promptText });

                const resp = await geminiService.callWithRetry(geminiKeys, modelId, {
                    contents: [{ role: 'user', parts }],
                }, 2);

                const rawText = String(resp?.text || '').trim();
                const jsonMatch = rawText.match(/\[[\s\S]*\]/);
                const parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : JSON.parse(rawText);
                if (Array.isArray(parsed) && parsed.length > 0) {
                    for (let k = 0; k < slice.length; k++) {
                        const item = parsed[k] || parsed[k % parsed.length] || {};
                        const body = String(item.body || item.text || '').trim();
                        const title = String(item.title || '').trim();
                        if (body) {
                            generated.push({
                                title: title || `GOD'S BLESSING OVER YOU #${offset + k + 1}`,
                                body,
                                source: 'gemini_multimodal',
                            });
                        }
                    }
                }
            }

            if (generated.length === count) {
                return generated;
            }
        } catch (err) {
            console.warn('[AIDirector] Gemini 多模态写词降级至离线高赞祷告库:', err?.message || err);
        }
    }

    // Offline deterministic scene-matched & sequel-aware prayer assignment (guaranteed 100% distinct up to 24, with varied hooks beyond 24)
    return buildOfflineDistinctPrayers(materials, { mode, seedText, seedTitle });
}

function buildOfflineDistinctPrayers(materials, options = {}) {
    const usedIndices = new Set();
    const mode = String(options.mode || 'fresh').trim();
    const seedText = String(options.seedText || '').trim();

    const sequelPrefixes = [
        'If God carried you through yesterday,',
        'Before you scroll past this quiet moment,',
        'Tonight, lay every unspoken burden down:',
        'As a new hour opens over your household,',
        'To the faithful heart still waiting on heaven:',
        'May the Lord who sees every hidden tear',
    ];

    return materials.map((mat, idx) => {
        const mood = mat.inferredMood || 'general';
        let pickIdx = OFFLINE_PRAYER_LIBRARY.findIndex((p, pIdx) => !usedIndices.has(pIdx) && p.mood === mood);
        if (pickIdx < 0) {
            pickIdx = OFFLINE_PRAYER_LIBRARY.findIndex((_, pIdx) => !usedIndices.has(pIdx));
        }
        if (pickIdx < 0) {
            pickIdx = idx % OFFLINE_PRAYER_LIBRARY.length;
        }
        usedIndices.add(pickIdx);

        const entry = OFFLINE_PRAYER_LIBRARY[pickIdx];
        let body = entry.body;
        let title = entry.title;

        if (mode === 'sequel' && seedText) {
            const lead = sequelPrefixes[idx % sequelPrefixes.length];
            const stripped = body.replace(/^[^,.!]+[,.\s]+/, '');
            body = `${lead} ${stripped.charAt(0).toLowerCase()}${stripped.slice(1)}`;
            title = `PART ${idx + 1} · ${title}`;
        } else if (idx >= OFFLINE_PRAYER_LIBRARY.length) {
            body = `Day ${idx + 1} Blessing: ${body}`;
        }

        return {
            title,
            body,
            source: mode === 'sequel' ? 'offline_sequel_matrix' : 'offline_scene_matrix',
        };
    });
}

/**
 * Parse SRT string into VideoKit segments with synthetic proportional word-level timestamps
 * so both T-Subtitle karaoke highlights and Scroll speech-tracking work immediately.
 */
function parseSrtToWordTimedSegments(srtText, fallbackFullText = '', fallbackDurationSec = 10) {
    const segments = [];
    const cleanSrt = String(srtText || '').replace(/\r\n/g, '\n').trim();

    const toSec = (ts) => {
        const m = String(ts || '').trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/);
        if (!m) return 0;
        return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0').slice(0, 3)) / 1000;
    };

    if (cleanSrt) {
        const blocks = cleanSrt.split(/\n{2,}/);
        for (const blk of blocks) {
            const lines = blk.split('\n').map(l => l.trim()).filter(Boolean);
            const timeIdx = lines.findIndex(l => l.includes('-->'));
            if (timeIdx < 0) continue;
            const [sRaw, eRaw] = lines[timeIdx].split('-->');
            const start = Math.max(0, Math.round(toSec(sRaw) * 1000) / 1000);
            const end = Math.max(start + 0.15, Math.round(toSec(eRaw) * 1000) / 1000);
            const text = lines.slice(timeIdx + 1).join(' ').trim();
            if (!text) continue;
            segments.push({
                start,
                end,
                text,
                words: distributeWordsInRange(text, start, end),
            });
        }
    }

    if (segments.length > 0) return segments;

    // Fallback proportional segmentation when unvoiced or when TTS provider didn't emit SRT
    const full = String(fallbackFullText || '').trim();
    if (!full) return [];
    const sentences = full
        .split(/(?<=[.?!;:])\s+/)
        .map(s => s.trim())
        .filter(Boolean);
    const chunks = [];
    for (const sent of sentences) {
        const words = sent.split(/\s+/);
        if (words.length <= 9) {
            chunks.push(sent);
        } else {
            for (let i = 0; i < words.length; i += 7) {
                chunks.push(words.slice(i, i + 7).join(' '));
            }
        }
    }
    const totalChars = Math.max(1, chunks.reduce((acc, c) => acc + c.length, 0));
    const usableDur = Math.max(2.5, Number(fallbackDurationSec) || 10);
    let cursor = 0.1;
    return chunks.map((chunkText, i) => {
        const share = (chunkText.length / totalChars) * (usableDur - 0.25);
        const start = Math.round(cursor * 1000) / 1000;
        const end = Math.round((i === chunks.length - 1 ? usableDur - 0.1 : cursor + Math.max(0.45, share)) * 1000) / 1000;
        cursor = end;
        return {
            start,
            end,
            text: chunkText,
            words: distributeWordsInRange(chunkText, start, end),
        };
    });
}

function distributeWordsInRange(text, startSec, endSec) {
    const tokens = String(text || '').trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return [];
    const totalWeight = Math.max(1, tokens.reduce((sum, w) => sum + Math.max(2, w.length), 0));
    const span = Math.max(0.12, endSec - startSec);
    let t = startSec;
    return tokens.map((word, idx) => {
        const wDur = (Math.max(2, word.length) / totalWeight) * span;
        const wStart = Math.round(t * 1000) / 1000;
        const wEnd = Math.round((idx === tokens.length - 1 ? endSec : t + wDur) * 1000) / 1000;
        t = wEnd;
        return { word, start: wStart, end: Math.max(wStart + 0.04, wEnd) };
    });
}

const AI_ELEVENLABS_RE = /(?:eleven\s*[_-]?labs|11\s*[_-]?labs|elevenlabs\.io|11\.ai)/i;

/**
 * Build default AI deployment watermarks:
 *   - Top-right:    AI-Generated (Audio & Visuals)
 *   - Bottom-right: videokit
 *   - Bottom-left:  elevenlabs.io (auto-included whenever ElevenLabs voice is used)
 */
function buildAiDeploymentWatermarks({ voiceProvider = '', audioPath = '', voiceLabel = '', tasks = null } = {}) {
    let usesElevenLabs = AI_ELEVENLABS_RE.test(String(voiceProvider || ''))
        || AI_ELEVENLABS_RE.test(String(audioPath || ''))
        || AI_ELEVENLABS_RE.test(String(voiceLabel || ''));
    if (!usesElevenLabs && Array.isArray(tasks)) {
        usesElevenLabs = tasks.some(t => t && (
            t.elevenlabs === true
            || AI_ELEVENLABS_RE.test(String(t.voiceProvider || t._aiDirectorMeta?.voiceProvider || ''))
            || AI_ELEVENLABS_RE.test(String(t._aiDirectorMeta?.voiceLabel || ''))
            || AI_ELEVENLABS_RE.test(String(t.audioPath || ''))
        ));
    }
    const watermarks = [
        {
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
        },
        {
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
        },
    ];
    if (usesElevenLabs) {
        watermarks.push({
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
        });
    }
    return watermarks;
}

/**
 * Build a complete VideoKit task object from a Material + Prayer + StyleRecipe + optional Audio.
 */
function buildTaskFromRecipe({
    index,
    material,
    prayer,
    recipe,
    voiceEntry = null,
    voiceProvider = '',
    audioPath = '',
    audioDurationSec = 0,
    srtText = '',
    noVoiceDurationSec = 10,
    aspectRatio = '9:16',
    targetWidth = 0,
    targetHeight = 0,
}) {
    const hasAudio = Boolean(audioPath && fs.existsSync(audioPath));
    const effectiveDuration = hasAudio
        ? Math.max(2.5, Number(audioDurationSec) || 10)
        : Math.max(4, Number(noVoiceDurationSec) || 10);

    const segments = parseSrtToWordTimedSegments(srtText, prayer.body, effectiveDuration);
    const lastSegEnd = segments.length > 0 ? segments[segments.length - 1].end : effectiveDuration;
    const totalTimelineSec = Math.max(effectiveDuration, lastSegEnd);

    const overlays = [];
    let subtitleStyle = null;
    let subtitlePresetName = '';

    if (recipe.family === 'kinetic_t_subtitle') {
        const resolved = presetsInit.resolveBuiltinPreset(recipe.subtitlePresetKey || '黄字黑边 (经典)');
        const baseSub = resolved?.preset
            ? JSON.parse(JSON.stringify(resolved.preset))
            : JSON.parse(JSON.stringify(presetsInit.REELS_BUILTIN_PRESETS['黄字黑边 (经典)'] || {}));
        subtitleStyle = {
            ...baseSub,
            ...(recipe.subtitleOverrides || {}),
        };
        subtitlePresetName = resolved?.name || recipe.subtitlePresetKey || '';
    } else if (recipe.family === 'team_flat_prayer_card' || recipe.overlayPresetId || Array.isArray(recipe.customOverlayLayers)) {
        // 📚 团队平铺祈祷模板 / 分享码 / AI设计代码导入模板 (textcard 覆层套件)
        let tplLayers = Array.isArray(recipe.customOverlayLayers)
            ? JSON.parse(JSON.stringify(recipe.customOverlayLayers))
            : [];
        if (!tplLayers.length && recipe.overlayPresetId) {
            const resolvedOv = presetsInit.resolveBuiltinPreset(recipe.overlayPresetId);
            if (Array.isArray(resolvedOv?.overlays)) {
                tplLayers = JSON.parse(JSON.stringify(resolvedOv.overlays));
            }
        }
        const durRounded = Math.round(totalTimelineSec * 100) / 100;
        let populatedCard = false;
        for (const rawLayer of tplLayers) {
            if (!rawLayer || typeof rawLayer !== 'object') continue;
            if (rawLayer.type === 'textcard') {
                const cardOv = overlayMod.createTextCardOverlay({
                    ...rawLayer,
                    name: rawLayer.name || recipe.name,
                    title_text: (!populatedCard && prayer.title) ? prayer.title : (rawLayer.title_text || ''),
                    body_text: (!populatedCard && prayer.body) ? prayer.body : (rawLayer.body_text || ''),
                    start: 0,
                    end: durRounded,
                });
                populatedCard = true;
                overlays.push(cardOv);
            } else {
                overlays.push({
                    ...rawLayer,
                    id: rawLayer.id || `ov_team_${Date.now().toString(36)}_${overlays.length}`,
                    start: Number(rawLayer.start || 0),
                    end: Number(rawLayer.end) >= 9999 ? durRounded : (Number(rawLayer.end) || durRounded),
                });
            }
        }
        if (!overlays.length) {
            overlays.push(overlayMod.createTextCardOverlay({
                name: recipe.name,
                title_text: prayer.title || '',
                body_text: prayer.body || '',
                start: 0,
                end: durRounded,
            }));
        }
        subtitleStyle = {
            ...(presetsInit.REELS_BUILTIN_PRESETS['默认白字'] || {}),
            sub_hidden: true,
            opacity_text: 0,
        };
    } else {
        // Scroll / AE Cinematic Scroll / Fixed Quote Card
        let baseScrollCfg = {};
        if (recipe.scrollPresetId) {
            const resolvedSc = presetsInit.resolveBuiltinPreset(recipe.scrollPresetId);
            if (resolvedSc?.style) {
                baseScrollCfg = JSON.parse(JSON.stringify(resolvedSc.style));
            }
        }
        const scrollOv = overlayMod.createScrollOverlay({
            ...baseScrollCfg,
            ...(recipe.scrollOverrides || {}),
            name: recipe.name,
            scroll_title: recipe.usePrayerTitle ? prayer.title : '',
            content: prayer.body,
            start: 0,
            end: Math.round(totalTimelineSec * 100) / 100,
        });
        if (recipe.isFixedQuote) {
            scrollOv.scroll_fixed_display = true;
        }
        overlays.push(scrollOv);
        // Hide duplicate bottom T-subtitles when primary visual is scroll / quote card
        subtitleStyle = {
            ...(presetsInit.REELS_BUILTIN_PRESETS['默认白字'] || {}),
            sub_hidden: true,
            opacity_text: 0,
        };
    }

    const baseName = `${String(index + 1).padStart(2, '0')}_${String(material.unitName || 'prayer').replace(/[^\w\u4e00-\u9fa5-]+/g, '_').slice(0, 32)}`;
    const extraPool = Array.isArray(material.poolPaths) && material.poolPaths.length > 1
        ? material.poolPaths.map(fp => ({ path: fp, enabled: true }))
        : [];

    const aspectSpec = resolveAspectRatioSpec(aspectRatio, targetWidth, targetHeight);
    const taskObj = {
        id: `aidir_${Date.now().toString(36)}_${index + 1}_${crypto.randomBytes(2).toString('hex')}`,
        baseName,
        exportName: baseName,
        fileName: `${baseName}.mp4`,
        targetWidth: aspectSpec.width,
        targetHeight: aspectSpec.height,
        aspectRatio: aspectSpec.key,
        bgMode: extraPool.length > 1 ? 'pool' : 'single',
        bgPath: material.primaryPath,
        videoPath: material.primaryPath,
        bgClipPool: extraPool,
        audioPath: hasAudio ? audioPath : '',
        voiceDuration: hasAudio ? effectiveDuration : 0,
        noVoiceDurationSec: hasAudio ? undefined : effectiveDuration,
        noVoiceDurationMode: hasAudio ? undefined : 'fixed',
        ttsText: prayer.body,
        aiScript: prayer.body,
        txtContent: prayer.body,
        ttsVoiceId: voiceEntry?.id || '',
        segments: recipe.family === 'kinetic_t_subtitle' ? segments : segments,
        hideSubtitles: recipe.family !== 'kinetic_t_subtitle',
        subtitleStyle,
        _subtitlePreset: subtitlePresetName,
        overlays,
        selected: true,
        status: 'ready',
        _aiDirectorMeta: {
            slotNumber: index + 1,
            aspectRatio: aspectSpec.key,
            targetWidth: aspectSpec.width,
            targetHeight: aspectSpec.height,
            recipeId: recipe.id,
            recipeName: recipe.name,
            family: recipe.family,
            familyLabel: recipe.familyLabel,
            prayerTitle: prayer.title,
            prayerSource: prayer.source,
            voiceProvider: voiceProvider || voiceEntry?.provider || (AI_ELEVENLABS_RE.test(String(audioPath || '') + ' ' + String(voiceEntry?.label || '')) ? 'elevenlabs' : (hasAudio ? 'edge' : 'none')),
            voiceLabel: voiceEntry?.label || (hasAudio ? '自定义配音' : '无声小话循环'),
            materialBrightness: material.brightnessClass || 'medium',
            materialCenterLuma: material.centerBoxLuma ?? 110,
            materialDuration: material.duration ?? 0,
            materialClipCount: material.clipCount || 1,
            thumbDataUrl: material.thumbDataUrl || '',
        },
    };
    return adaptTaskLayoutForAspect(taskObj, aspectSpec);
}

/**
 * 5-Point Automated QA Inspector & Self-Healer.
 * Checks and auto-fixes contrast collisions, safe-zone overflows, background looping,
 * voice/scroll timing drift, and duplicate opening hooks across the whole batch.
 */
function inspectAndHealBatchTasks(tasks = []) {
    const openingHooks = new Map();
    let passedCount = 0;
    let autoFixedCount = 0;
    let warnCount = 0;
    let scoreSum = 0;

    for (let i = 0; i < tasks.length; i++) {
        const task = tasks[i];
        const meta = task._aiDirectorMeta || {};
        const checks = [];
        const autoFixes = [];
        let score = 100;

        // 1. Background Media & Loop Coverage
        const bgExists = Boolean(task.videoPath && fs.existsSync(task.videoPath));
        const targetDur = Number(task.voiceDuration || task.noVoiceDurationSec || 10);
        const matDur = Number(meta.materialDuration || 0);
        if (!bgExists) {
            checks.push({ key: 'media', ok: false, msg: '背景素材路径不存在' });
            score -= 35;
        } else if (matDur > 0 && matDur < targetDur) {
            if (!task.voiceDuration && !task.noVoiceDurationSec) {
                task.noVoiceDurationSec = 10;
                task.noVoiceDurationMode = 'fixed';
                autoFixes.push('短素材已自动开启 10s 循环补齐');
            }
            checks.push({ key: 'media_loop', ok: true, msg: `素材 ${matDur}s < 目标 ${targetDur.toFixed(1)}s，已启用无缝循环` });
        } else {
            checks.push({ key: 'media', ok: true, msg: '背景素材就绪' });
        }

        // 2. Brightness & Contrast Safety (Auto-heal bright background + naked light text!)
        const isBrightBg = meta.materialBrightness === 'bright' || Number(meta.materialCenterLuma) >= 150;
        const scrollOv = Array.isArray(task.overlays) ? task.overlays.find(o => o && o.type === 'scroll') : null;
        const cardOv = Array.isArray(task.overlays) ? task.overlays.find(o => o && o.type === 'textcard') : null;

        if (isBrightBg) {
            if (scrollOv) {
                const hasBoard = Boolean(scrollOv.bg_enabled && Number(scrollOv.bg_opacity ?? 85) >= 60);
                const hasBodyBg = Boolean(scrollOv.scroll_body_bg_enabled && Number(scrollOv.scroll_body_bg_opacity ?? 85) >= 65);
                const hasThickDarkStroke = Boolean(scrollOv.use_stroke && Number(scrollOv.stroke_width || 0) >= 4.5);
                if (!hasBoard && !hasBodyBg && !hasThickDarkStroke) {
                    scrollOv.bg_enabled = true;
                    scrollOv.bg_color = '#0F172A';
                    scrollOv.bg_opacity = 84;
                    scrollOv.bg_radius = 26;
                    autoFixes.push('亮色画面自动补加 84% 深蓝防撞色祈祷护底');
                }
            } else if (cardOv) {
                const hasCardMask = Boolean(cardOv.card_enabled && Number(cardOv.card_opacity || 0) >= 35);
                const hasPillBg = Boolean((cardOv.title_bg_enabled || cardOv.body_bg_enabled) && Number(cardOv.body_bg_opacity ?? 90) >= 60);
                const hasStroke = Number(cardOv.title_stroke_width || cardOv.text_stroke_width || 0) >= 4;
                if (!hasCardMask && !hasPillBg && !hasStroke) {
                    cardOv.card_enabled = true;
                    cardOv.fullscreen_mask = true;
                    cardOv.card_color = '#0F172A';
                    cardOv.card_opacity = 60;
                    autoFixes.push('亮色画面平铺卡片自动补加 60% 深蓝柔光护底蒙版');
                }
            } else if (task.subtitleStyle && !task.hideSubtitles) {
                const st = task.subtitleStyle;
                const hasBox = Boolean(st.use_box && Number(st.opacity_bg ?? 200) >= 140);
                const hasThickStroke = Boolean(st.use_stroke && Number(st.border_width || 0) >= 5);
                if (!hasBox && !hasThickStroke) {
                    st.use_stroke = true;
                    st.color_outline = '#000000';
                    st.border_width = 6;
                    st.use_box = true;
                    st.color_bg = '#090D16';
                    st.opacity_bg = 195;
                    st.box_radius = 16;
                    st.box_padding = 14;
                    autoFixes.push('亮色画面 T 字幕自动补加高对比护底与描边');
                }
            }
            checks.push({ key: 'contrast', ok: true, msg: '亮景明暗对比度安全' });
        } else {
            checks.push({ key: 'contrast', ok: true, msg: '暗/中性景文字对比度清晰' });
        }

        // 3. Aspect-Aware Safe Zone Check (supports 9:16, 16:9, 1:1, 4:5 dynamically)
        const targetW = Number(task.targetWidth || meta.targetWidth) || 1080;
        const targetH = Number(task.targetHeight || meta.targetHeight) || 1920;
        const aspectSpecQa = resolveAspectRatioSpec(task.aspectRatio || meta.aspectRatio, targetW, targetH);
        const marginX = Math.max(36, Math.round(targetW * 0.035));
        const marginY = Math.max(24, Math.round(targetH * 0.025));
        if (scrollOv) {
            const x = Number(scrollOv.x ?? 60);
            const y = Number(scrollOv.y ?? 200);
            const w = Number(scrollOv.w ?? Math.round(targetW * 0.85));
            const h = Number(scrollOv.h ?? Math.round(targetH * 0.55));
            if (x < marginX || x + w > targetW - marginX || y < marginY || y + h > targetH - marginY) {
                scrollOv.x = Math.max(marginX, Math.min(Math.round(targetW * 0.14), x));
                scrollOv.w = Math.min(targetW - marginX * 2, Math.max(Math.round(targetW * 0.65), targetW - marginX - scrollOv.x));
                scrollOv.y = Math.max(marginY, Math.min(targetH - marginY - 120, y));
                scrollOv.h = Math.min(targetH - marginY - scrollOv.y, Math.max(240, h));
                autoFixes.push(`滚动框尺寸已自动收拢至 ${aspectSpecQa.key} (${targetW}×${targetH}) 安全区`);
            }
            checks.push({ key: 'safe_zone', ok: true, msg: `${aspectSpecQa.key} (${targetW}×${targetH}) 安全区合规` });
        } else if (task.subtitleStyle) {
            const py = Number(task.subtitleStyle.pos_y ?? 0.58);
            if (py > 0.84 || py < 0.16) {
                task.subtitleStyle.pos_y = Math.max(0.22, Math.min(0.76, py));
                autoFixes.push('T 字幕垂直位置已自动移出底部遮挡区');
            }
            checks.push({ key: 'safe_zone', ok: true, msg: `${aspectSpecQa.key} (${targetW}×${targetH}) 安全区合规` });
        }

        // 4. Audio-Subtitle Timeline Sync Check
        if (task.audioPath && task.voiceDuration > 0) {
            if (scrollOv && Math.abs(Number(scrollOv.end || 0) - task.voiceDuration) > 0.35) {
                scrollOv.end = Math.round(task.voiceDuration * 100) / 100;
                autoFixes.push('滚动结束时间已精确锁定人声时长');
            }
            checks.push({ key: 'sync', ok: true, msg: `音画同步 (${task.voiceDuration.toFixed(1)}s)` });
        } else {
            checks.push({ key: 'sync', ok: true, msg: `无语音定长卡片 (${targetDur.toFixed(0)}s)` });
        }

        // 5. Opening Hook Uniqueness Check across batch
        const cleanWords = String(task.ttsText || '').toLowerCase().replace(/[^a-z0-9\s]/g, '').trim().split(/\s+/).filter(Boolean);
        const hookKey = cleanWords.slice(0, 4).join(' ');
        if (hookKey && openingHooks.has(hookKey)) {
            const prevSlot = openingHooks.get(hookKey);
            checks.push({ key: 'uniqueness', ok: false, msg: `开头句式与第 #${prevSlot} 条接近` });
            score -= 12;
        } else {
            if (hookKey) openingHooks.set(hookKey, i + 1);
            checks.push({ key: 'uniqueness', ok: true, msg: '文案开头无撞词' });
        }

        const hasFailure = checks.some(c => !c.ok);
        const status = hasFailure ? 'warn' : (autoFixes.length > 0 ? 'auto_fixed' : 'pass');
        if (status === 'warn') warnCount++;
        else if (status === 'auto_fixed') {
            autoFixedCount++;
            passedCount++;
        } else {
            passedCount++;
        }
        scoreSum += Math.max(0, score);

        task._qaReport = {
            score: Math.max(0, score),
            status,
            checks,
            autoFixes,
            badgeText: status === 'warn'
                ? `⚠️ 需留意 (${score}分)`
                : (status === 'auto_fixed' ? `🛡️ 质检自愈通过 (${score}分)` : `✅ 质检通过 (${score}分)`),
        };
    }

    return {
        total: tasks.length,
        passed: passedCount,
        autoFixed: autoFixedCount,
        warnings: warnCount,
        avgScore: tasks.length > 0 ? Math.round(scoreSum / tasks.length) : 100,
    };
}

/**
 * Synthesize voiceovers (Edge TTS or ElevenLabs) for a batch of prayers.
 */
async function synthesizeBatchVoices(prayers, options = {}) {
    const provider = String(options.voiceProvider || 'edge').toLowerCase().trim();
    if (provider === 'none' || provider === 'unvoiced') {
        return prayers.map(() => ({ audioPath: '', durationSec: 0, srt: '', voiceEntry: null }));
    }

    const outDir = options.voiceOutputDir
        ? sanitizeInputPath(options.voiceOutputDir, '配音输出目录')
        : path.join(settingsService.getSecureTmpDir('ai_director_voices'), `batch_${Date.now()}`);
    fs.mkdirSync(outDir, { recursive: true });

    const voicePool = Array.isArray(options.voiceIds) && options.voiceIds.length > 0
        ? options.voiceIds.map(id => {
            const hit = NORTH_AMERICAN_EDGE_VOICES.find(v => v.id === id);
            return hit || { id, label: id };
        })
        : NORTH_AMERICAN_EDGE_VOICES;

    return await runWithConcurrency(prayers, 3, async (prayer, idx) => {
        const voiceEntry = voicePool[idx % voicePool.length];
        const safeFile = path.join(outDir, `prayer_${String(idx + 1).padStart(2, '0')}.mp3`);

        if (provider === 'elevenlabs') {
            const keys = settingsService.loadElevenLabsKeys?.() || [];
            if (keys.length > 0) {
                const voiceId = String(voiceEntry.id || '').replace(/^edge:/, '');
                const elevenFile = path.join(outDir, `prayer_${String(idx + 1).padStart(2, '0')}_elevenlabs.mp3`);
                const audioBuf = await elevenlabsService.textToSpeech(prayer.body, voiceId, keys);
                fs.writeFileSync(elevenFile, audioBuf);
                const prof = await probeMaterialVisualProfile(elevenFile, { skipFfmpegVisual: true }).catch(() => ({ duration: 10 }));
                return {
                    audioPath: elevenFile,
                    durationSec: prof.duration || 10,
                    srt: '',
                    voiceEntry: { ...voiceEntry, provider: 'elevenlabs', label: `${voiceEntry.label || voiceId} (ElevenLabs)` },
                };
            }
        }

        // Default: Pure-Node Microsoft Edge Neural TTS (returns MP3 Buffer + exact SRT!)
        const res = await edgeTtsService.synthesize(prayer.body, voiceEntry.id, options.speechRate || '-4%', '+0Hz');
        fs.writeFileSync(safeFile, res.audio);
        let dur = 0;
        const parsedSegs = parseSrtToWordTimedSegments(res.srt || '', prayer.body, 10);
        if (parsedSegs.length > 0) {
            dur = parsedSegs[parsedSegs.length - 1].end + 0.15;
        }
        if (!dur || dur < 1.5) {
            try {
                const probeRes = await ffmpegService.runCommand('ffprobe', [
                    '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', safeFile,
                ], { timeout: 10000 });
                const pDur = parseFloat(probeRes.stdout);
                if (Number.isFinite(pDur) && pDur > 0) dur = pDur;
            } catch (_) {}
        }
        return {
            audioPath: safeFile,
            durationSec: Math.round((dur || 10) * 100) / 100,
            srt: res.srt || '',
            voiceEntry: { ...voiceEntry, provider: 'edge' },
        };
    });
}

/**
 * Save an AI Director batch straight into VideoKit Desktop's Live Project Store (`🗂️ 工程项目 -> 🤖 AI助手交片待审`)
 * so batches built by external MCP agents appear immediately inside VideoKit Desktop!
 */
function saveBatchToLiveProjects(projectName, tasks, extraMeta = {}) {
    const cleanName = String(projectName || '').trim() || `AI祷告批产_${new Date().toISOString().slice(5, 16).replace('T', '_')}`;
    const foldersState = templateService.readLiveProjectFolders();
    let handoffFolder = (foldersState.folders || []).find(f => f && f.name === AI_HANDOFF_FOLDER_NAME && !f.parentId);
    if (!handoffFolder) {
        const created = templateService.createLiveProjectFolder(AI_HANDOFF_FOLDER_NAME, '');
        handoffFolder = created?.folder || created;
    }

    const tabId = `tab_aidir_${Date.now().toString(36)}`;
    const clonedTasks = JSON.parse(JSON.stringify(tasks)).map(t => {
        // Strip heavy base64 thumbDataUrl before writing permanent live-project JSON to keep workspace super light
        if (t._aiDirectorMeta && t._aiDirectorMeta.thumbDataUrl) {
            delete t._aiDirectorMeta.thumbDataUrl;
        }
        t._batchTabId = tabId;
        return t;
    });

    const aspectSpec = resolveAspectRatioSpec(
        extraMeta.aspectRatio || tasks[0]?.aspectRatio,
        extraMeta.targetWidth || tasks[0]?.targetWidth,
        extraMeta.targetHeight || tasks[0]?.targetHeight
    );
    const defaultWatermarks = buildAiDeploymentWatermarks({
        voiceProvider: extraMeta.voiceProvider || '',
        tasks: clonedTasks,
    });
    const projectData = {
        version: '2.0.0',
        subtitleStyleScopeVersion: 2,
        subtitleStyleScope: 'task',
        watermarks: defaultWatermarks,
        uiState: {
            targetWidth: aspectSpec.width,
            targetHeight: aspectSpec.height,
        },
        aiDirectorMeta: {
            createdAt: new Date().toISOString(),
            source: extraMeta.source || 'ai_director',
            mode: extraMeta.mode || 'fresh',
            aspectRatio: aspectSpec.key,
            targetWidth: aspectSpec.width,
            targetHeight: aspectSpec.height,
            qaSummary: extraMeta.qaSummary || null,
        },
        tabs: [
            {
                id: tabId,
                name: cleanName,
                subtitleStyleScopeVersion: 2,
                subtitleStyleScope: 'task',
                targetWidth: aspectSpec.width,
                targetHeight: aspectSpec.height,
                watermarks: JSON.parse(JSON.stringify(defaultWatermarks)),
                tasks: clonedTasks,
            },
        ],
        tasks: clonedTasks,
    };

    const firstThumb = tasks[0]?._aiDirectorMeta?.thumbDataUrl || '';
    const saved = templateService.saveLiveProject({
        name: cleanName,
        description: `🤖 AI制片导演 · ${tasks.length}条差异化祷告 · 质检均分 ${extraMeta.qaSummary?.avgScore ?? 100}`,
        thumbnail: firstThumb,
        tags: ['AI制片', extraMeta.mode === 'sequel' ? '爆款续贴' : '差异化批产'],
        projectData,
        folderId: handoffFolder.id,
    });

    return {
        liveProjectId: saved.id,
        projectName: cleanName,
        folderId: handoffFolder.id,
        folderName: AI_HANDOFF_FOLDER_NAME,
        taskCount: clonedTasks.length,
    };
}

/**
 * List AI-generated batches waiting in `🤖 AI助手交片待审` so desktop user can open external MCP deliveries in 1 click.
 */
function listPendingAiHandoffProjects() {
    const foldersState = templateService.readLiveProjectFolders();
    const handoffFolder = (foldersState.folders || []).find(f => f && f.name === AI_HANDOFF_FOLDER_NAME && !f.parentId);
    if (!handoffFolder) return { folderId: '', items: [] };
    const allItems = templateService.listLiveProjects();
    const assignments = foldersState.assignments || {};
    const items = allItems.filter(it => it && assignments[it.id] === handoffFolder.id);
    return {
        folderId: handoffFolder.id,
        folderName: AI_HANDOFF_FOLDER_NAME,
        items,
    };
}

/**
 * Export Google Sheets / Excel compatible UTF-8 BOM CSV + JSON manifest for automatic table backfilling.
 */
function exportSheetManifestFiles(tasks = [], outputDir, baseFileName = 'ai_prayer_batch_manifest') {
    const targetDir = sanitizeInputPath(outputDir || path.join(os.homedir(), 'Desktop'), '清单输出目录');
    fs.mkdirSync(targetDir, { recursive: true });
    const safeBase = path.basename(String(baseFileName || 'ai_prayer_batch_manifest')).replace(/[^a-zA-Z0-9._\u4e00-\u9fa5-]/g, '_');

    const rows = tasks.map((t, idx) => {
        const m = t._aiDirectorMeta || {};
        const qa = t._qaReport || {};
        return {
            task_number: `PRAYER-${String(idx + 1).padStart(3, '0')}`,
            status: t.outputPath ? '已导出待验收' : '待导出',
            material_file: path.basename(t.videoPath || ''),
            clip_pool_count: m.materialClipCount || 1,
            material_brightness: m.materialBrightness || 'medium',
            style_recipe_id: m.recipeId || '',
            style_recipe_name: m.recipeName || '',
            layout_family: m.familyLabel || '',
            voice_actor: m.voiceLabel || '',
            duration_sec: Number((t.voiceDuration || t.noVoiceDurationSec || 10).toFixed(2)),
            qa_score: qa.score ?? 100,
            qa_badge: qa.badgeText || '✅ 质检通过',
            qa_autofixes: (qa.autoFixes || []).join('；'),
            prayer_title: m.prayerTitle || '',
            prayer_script: t.ttsText || '',
            output_mp4: t.outputPath || '',
        };
    });

    const csvHeaders = [
        '任务编号', '进度状态', '素材文件', '素材段数', '画面明暗',
        '样式配方ID', '样式配方名称', '版式家族', '配音音色', '时长(秒)',
        '质检评分', '质检结论', '自动修复项', '祷告卡标题', '英文祷告词', '成品视频路径',
    ];
    const escCsv = (val) => {
        const s = String(val ?? '').replace(/\r?\n/g, ' ');
        if (/[",]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
        return s;
    };
    const csvLines = [
        csvHeaders.join(','),
        ...rows.map(r => [
            r.task_number, r.status, r.material_file, r.clip_pool_count, r.material_brightness,
            r.style_recipe_id, r.style_recipe_name, r.layout_family, r.voice_actor, r.duration_sec,
            r.qa_score, r.qa_badge, r.qa_autofixes, r.prayer_title, r.prayer_script, r.output_mp4,
        ].map(escCsv).join(',')),
    ];

    const csvPath = path.join(targetDir, `${safeBase}.csv`);
    const jsonPath = path.join(targetDir, `${safeBase}.json`);
    fs.writeFileSync(csvPath, '\uFEFF' + csvLines.join('\r\n'), 'utf8');
    fs.writeFileSync(jsonPath, JSON.stringify({ generatedAt: new Date().toISOString(), count: rows.length, rows }, null, 2), 'utf8');

    return { csvPath, jsonPath, rows };
}

/**
 * Full One-Shot Pipeline: Scan Materials -> Generate 20 Distinct Prayers (or Sequels)
 * -> Match 20 Brightness-Aware Style Recipes -> Optional Multi-Voice Synthesis
 * -> 5-Point Automated QA & Self-Heal -> Optional Live Project Save.
 */
async function createDifferentiatedPrayerBatch(options = {}) {
    const maxCount = Math.max(1, Math.min(100, Number(options.count || options.maxCount) || 20));
    const aspectSpec = resolveAspectRatioSpec(options.aspectRatio, options.targetWidth, options.targetHeight);
    const scanned = await scanMaterials({
        folderPath: options.folderPath,
        mediaPaths: options.mediaPaths,
        maxCount,
        exactCount: Boolean(options.exactCount),
        includeThumbnail: options.includeThumbnail !== false,
        skipFfmpegVisual: options.skipFfmpegVisual === true,
        aspectRatio: aspectSpec.key,
        targetWidth: aspectSpec.width,
        targetHeight: aspectSpec.height,
    });

    const recipes = pickStyleRecipesForMaterials(scanned.materials, {
        layoutFamily: options.layoutFamily || 'mixed',
        seedRecipeId: options.seedRecipeId || '',
        sequelStyleStrategy: options.sequelStyleStrategy || 'family_variants',
        templateIds: options.templateIds || [],
    });

    const isMostlyQuote = recipes.every(r => r.isFixedQuote);
    const prayers = await generatePrayersForMaterials(scanned.materials, {
        mode: options.mode || 'fresh',
        theme: options.theme || '',
        seedText: options.seedText || '',
        seedTitle: options.seedTitle || '',
        customPrayers: options.customPrayers,
        useAiCopy: options.useAiCopy !== false,
        geminiModel: options.geminiModel,
        isShortQuote: isMostlyQuote,
    });

    let voiceResults = prayers.map(() => ({ audioPath: '', durationSec: 0, srt: '', voiceEntry: null }));
    const voiceProvider = String(options.voiceProvider || 'edge').toLowerCase().trim();
    let voiceWarning = '';
    if (voiceProvider !== 'none' && voiceProvider !== 'unvoiced') {
        try {
            voiceResults = await synthesizeBatchVoices(prayers, {
                voiceProvider,
                voiceIds: options.voiceIds,
                voiceOutputDir: options.voiceOutputDir,
                speechRate: options.speechRate || '-4%',
            });
        } catch (ttsErr) {
            voiceWarning = `配音合成降级为无声定长预览（原因: ${ttsErr?.message || ttsErr}）`;
            console.warn('[AIDirector]', voiceWarning);
        }
    }

    const noVoiceDurationSec = Math.max(5, Math.min(60, Number(options.noVoiceDurationSec) || 10));
    const tasks = scanned.materials.map((material, idx) => buildTaskFromRecipe({
        index: idx,
        material,
        prayer: prayers[idx],
        recipe: recipes[idx],
        voiceEntry: voiceResults[idx]?.voiceEntry || null,
        audioPath: voiceResults[idx]?.audioPath || '',
        audioDurationSec: voiceResults[idx]?.durationSec || 0,
        srtText: voiceResults[idx]?.srt || '',
        noVoiceDurationSec,
        aspectRatio: aspectSpec.key,
        targetWidth: aspectSpec.width,
        targetHeight: aspectSpec.height,
    }));

    const qaSummary = inspectAndHealBatchTasks(tasks);

    let savedProject = null;
    if (options.saveToLiveProjects) {
        savedProject = saveBatchToLiveProjects(
            options.projectName || `${options.mode === 'sequel' ? '🔥续贴' : '✨AI祷告'}_${aspectSpec.key.replace(':', 'x')}_${tasks.length}条_${new Date().toISOString().slice(5, 16).replace('T', '_')}`,
            tasks,
            {
                source: options.source || 'ai_director',
                mode: options.mode || 'fresh',
                voiceProvider: options.voiceProvider || '',
                aspectRatio: aspectSpec.key,
                targetWidth: aspectSpec.width,
                targetHeight: aspectSpec.height,
                qaSummary,
            }
        );
    }

    return {
        ok: true,
        mode: options.mode || 'fresh',
        aspectRatio: aspectSpec.key,
        targetWidth: aspectSpec.width,
        targetHeight: aspectSpec.height,
        discoveredMaterialUnits: scanned.totalDiscoveredUnits,
        taskCount: tasks.length,
        voiceWarning,
        qaSummary,
        savedProject,
        tasks,
    };
}

/**
 * Swap a single task's style recipe in-place (used by "🎲 换套样式" in the 20-grid preview wall)
 * without regenerating its audio or prayer text, and re-run 5-point QA on that task.
 */
function swapSingleTaskStyleRecipe(task, options = {}) {
    if (!task || typeof task !== 'object') throw new Error('任务数据不能为空');
    const meta = task._aiDirectorMeta || {};
    const allPool = getAllAvailableStyleRecipes();
    const targetRecipe = options.recipeId
        ? (allPool.find(r => r.id === options.recipeId) || pickAlternativeStyleRecipe({ brightnessClass: meta.materialBrightness }, [meta.recipeId], options.preferredFamily))
        : pickAlternativeStyleRecipe({ brightnessClass: meta.materialBrightness }, [meta.recipeId, ...(options.excludeRecipeIds || [])], options.preferredFamily || 'mixed');

    const rebuilt = buildTaskFromRecipe({
        index: Math.max(0, (Number(meta.slotNumber) || 1) - 1),
        material: {
            unitName: task.baseName || 'prayer',
            primaryPath: task.videoPath,
            poolPaths: Array.isArray(task.bgClipPool) && task.bgClipPool.length > 0
                ? task.bgClipPool.map(c => c.path || c).filter(Boolean)
                : [task.videoPath],
            clipCount: meta.materialClipCount || 1,
            brightnessClass: meta.materialBrightness || 'medium',
            centerBoxLuma: meta.materialCenterLuma ?? 110,
            duration: meta.materialDuration ?? 0,
            thumbDataUrl: meta.thumbDataUrl || '',
        },
        prayer: {
            title: options.prayerTitle ?? meta.prayerTitle ?? 'BLESSING & PRAYER',
            body: options.prayerBody ?? task.ttsText ?? '',
            source: meta.prayerSource || 'swapped',
        },
        recipe: targetRecipe,
        voiceEntry: task.ttsVoiceId ? { id: task.ttsVoiceId, label: meta.voiceLabel || task.ttsVoiceId } : null,
        audioPath: task.audioPath || '',
        audioDurationSec: task.voiceDuration || 0,
        srtText: '',
        noVoiceDurationSec: task.noVoiceDurationSec || 10,
        aspectRatio: options.aspectRatio || task.aspectRatio || meta.aspectRatio || '9:16',
        targetWidth: options.targetWidth || task.targetWidth || meta.targetWidth || 0,
        targetHeight: options.targetHeight || task.targetHeight || meta.targetHeight || 0,
    });

    // Preserve existing exact word-timed segments if voice wasn't changed
    if (Array.isArray(task.segments) && task.segments.length > 0 && !options.prayerBody) {
        rebuilt.segments = task.segments;
    }
    rebuilt.id = task.id || rebuilt.id;
    rebuilt.selected = task.selected !== false;

    inspectAndHealBatchTasks([rebuilt]);
    return rebuilt;
}

/**
 * Generate a 20-grid visual contact sheet JPEG via FFmpeg (`xstack` / `tile` mosaic)
 * from per-task rendered preview frames or extracted keyframes, so external MCP AI agents
 * (or Telegram / Slack / Google Drive reviewers) can visually inspect all 20 items in 1 image!
 */
async function buildPreviewContactSheet(frameImages = [], outputJpgPath = '', options = {}) {
    if (!Array.isArray(frameImages) || frameImages.length === 0) {
        throw new Error('缺少用于合成预览墙的画面帧');
    }
    const aspectSpec = resolveAspectRatioSpec(options.aspectRatio, options.targetWidth, options.targetHeight);
    const cellW = aspectSpec.thumbW || 270;
    const cellH = aspectSpec.thumbH || 480;
    const tmpDir = settingsService.getSecureTmpDir('ai_director_sheet');
    const uid = crypto.randomBytes(5).toString('hex');
    const tempFrames = [];

    try {
        for (let i = 0; i < frameImages.length; i++) {
            const item = frameImages[i];
            const fp = path.join(tmpDir, `cell_${uid}_${String(i).padStart(3, '0')}.jpg`);
            if (typeof item === 'string' && item.startsWith('data:image/')) {
                const b64 = item.split(',')[1] || '';
                fs.writeFileSync(fp, Buffer.from(b64, 'base64'));
                tempFrames.push(fp);
            } else if (typeof item === 'string' && fs.existsSync(item)) {
                tempFrames.push(item);
            }
        }
        if (tempFrames.length === 0) {
            throw new Error('未找到有效的预览帧图片');
        }

        const cols = Math.min(5, Math.max(1, Math.ceil(Math.sqrt(tempFrames.length))));
        const rows = Math.ceil(tempFrames.length / cols);
        const destPath = outputJpgPath
            ? sanitizeInputPath(outputJpgPath, '总览图路径')
            : path.join(tmpDir, `contact_sheet_${uid}.jpg`);
        fs.mkdirSync(path.dirname(destPath), { recursive: true });

        // Use FFmpeg concat/image sequence -> scale 270x480 -> tile=colsxrows
        const listFile = path.join(tmpDir, `list_${uid}.txt`);
        const listContent = tempFrames.map(p => `file '${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'\nduration 1`).join('\n');
        fs.writeFileSync(listFile, listContent, 'utf8');

        await ffmpegService.runCommand('ffmpeg', [
            '-y', '-hide_banner', '-loglevel', 'error',
            '-f', 'concat', '-safe', '0', '-i', listFile,
            '-vf', `scale=${cellW}:${cellH}:force_original_aspect_ratio=decrease,pad=${cellW}:${cellH}:(ow-iw)/2:(oh-ih)/2:color=#090d16,tile=${cols}x${rows}:padding=10:margin=14:color=#0f172a`,
            '-frames:v', '1',
            '-q:v', '4',
            destPath,
        ], { timeout: 30000 });

        try { fs.unlinkSync(listFile); } catch (_) {}

        return {
            ok: true,
            contactSheetPath: destPath,
            cols,
            rows,
            count: tempFrames.length,
        };
    } finally {
        for (const fp of tempFrames) {
            if (fp.startsWith(tmpDir)) {
                try { fs.unlinkSync(fp); } catch (_) {}
            }
        }
    }
}

/**
 * Build ready-to-paste MCP server configuration JSON for Antigravity / Claude Desktop / Cursor / OpenClaw.
 */
function getMcpClientConfigSnippet() {
    const repoRoot = path.resolve(__dirname, '..', '..');
    const mcpScriptPath = path.join(repoRoot, 'bin', 'videokit-mcp-server.cjs');
    const nodeBin = process.platform === 'win32' ? 'node' : process.execPath;
    const configObj = {
        mcpServers: {
            'videokit-ai-director': {
                command: nodeBin.includes('electron') ? 'node' : nodeBin,
                args: [mcpScriptPath],
            },
        },
    };
    return {
        mcpScriptPath,
        jsonSnippet: JSON.stringify(configObj, null, 2),
        configObj,
    };
}

// ============================================================================
// Conversational AI Director Copilot (Multi-Turn Chat + Structured Actions)
// ============================================================================

function _cnWordsToDigits(input) {
    let s = String(input || '');
    const map = { '零': 0, '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };
    s = s.replace(/([一二两三四五六七八九])?十([一二三四五六七八九])?/g, (_m, tens, ones) => {
        const t = tens ? map[tens] : 1;
        const o = ones ? map[ones] : 0;
        return String(t * 10 + o);
    });
    s = s.replace(/[零一二两三四五六七八九]/g, ch => String(map[ch] ?? ch));
    return s;
}

/**
 * Resolve target task 0-based indices from structured selector or natural Chinese phrase.
 */
function resolveTargetTaskIndices(targetSpec, tasks = []) {
    const total = Array.isArray(tasks) ? tasks.length : 0;
    if (total === 0) return [];

    if (Array.isArray(targetSpec)) {
        const out = [];
        for (const v of targetSpec) {
            const idx = Number(v) - 1;
            if (Number.isInteger(idx) && idx >= 0 && idx < total && !out.includes(idx)) out.push(idx);
        }
        return out;
    }

    const norm = _cnWordsToDigits(String(targetSpec || 'all')).trim().toLowerCase();
    if (!norm || norm === 'all' || norm === '全部' || norm === '所有' || norm === '整体') {
        return Array.from({ length: total }, (_, i) => i);
    }
    if (norm === 'bright' || norm.includes('亮景') || norm.includes('亮背景') || norm.includes('亮画面')) {
        return tasks.map((t, i) => (t?._aiDirectorMeta?.materialBrightness === 'bright' ? i : -1)).filter(i => i >= 0);
    }
    if (norm === 'dark' || norm.includes('暗景') || norm.includes('暗背景') || norm.includes('暗画面')) {
        return tasks.map((t, i) => (t?._aiDirectorMeta?.materialBrightness === 'dark' ? i : -1)).filter(i => i >= 0);
    }
    if (norm === 'selected' || norm.includes('勾选') || norm.includes('已选')) {
        return tasks.map((t, i) => (t?.selected !== false ? i : -1)).filter(i => i >= 0);
    }

    const firstM = norm.match(/(?:first:|前\s*)(\d+)/);
    if (firstM) {
        const n = Math.min(total, Math.max(1, parseInt(firstM[1], 10)));
        return Array.from({ length: n }, (_, i) => i);
    }
    const lastM = norm.match(/(?:last:|(?:后|最后)\s*)(\d+)/);
    if (lastM) {
        const n = Math.min(total, Math.max(1, parseInt(lastM[1], 10)));
        return Array.from({ length: n }, (_, i) => total - n + i);
    }

    const rangeM = norm.match(/(\d+)\s*(?:到|至|-|~|—)\s*(?:第)?(\d+)/);
    if (rangeM) {
        const a = Math.max(1, parseInt(rangeM[1], 10));
        const b = Math.min(total, parseInt(rangeM[2], 10));
        const out = [];
        for (let k = Math.min(a, b); k <= Math.max(a, b); k++) {
            if (k >= 1 && k <= total) out.push(k - 1);
        }
        if (out.length > 0) return out;
    }

    const nums = [...norm.matchAll(/(?:第|#)?\s*(\d+)/g)].map(m => parseInt(m[1], 10));
    const picked = [];
    for (const n of nums) {
        if (n >= 1 && n <= total && !picked.includes(n - 1)) picked.push(n - 1);
    }
    return picked.length > 0 ? picked : Array.from({ length: total }, (_, i) => i);
}

function _extractTargetSelectorFromText(rawText, totalTasks) {
    const text = _cnWordsToDigits(rawText);
    if (/(?:亮背景|亮景|亮色画面|太亮)/.test(text) && !/第\s*\d+/.test(text)) return 'bright';
    if (/(?:暗背景|暗景|夜景|暗画面)/.test(text) && !/第\s*\d+/.test(text)) return 'dark';
    const firstM = text.match(/前\s*(\d+)\s*(?:条|个|套)/);
    if (firstM) return `first:${firstM[1]}`;
    const lastM = text.match(/(?:后|最后)\s*(\d+)\s*(?:条|个|套)/);
    if (lastM) return `last:${lastM[1]}`;
    const rangeM = text.match(/第?\s*(\d+)\s*(?:到|至|-|~)\s*第?\s*(\d+)\s*(?:条|个|套)?/);
    if (rangeM) return `${rangeM[1]}-${rangeM[2]}`;

    // Match explicit list like "第3、7、12条" or "#3 #8" or "把3和8条"
    const listBlockM = text.match(/(?:第|#|把)\s*(\d+(?:\s*(?:、|,|，|和|与|跟|\s|#)+\s*第?\d+)*)\s*(?:条|个|套|号)?/);
    if (listBlockM) {
        const nums = [...listBlockM[1].matchAll(/\d+/g)]
            .map(m => parseInt(m[0], 10))
            .filter(n => n >= 1 && n <= Math.max(1, totalTasks));
        if (nums.length > 0) return nums;
    }
    return 'all';
}

const _BOARD_COLOR_KEYWORDS = [
    { re: /酒红|勃艮第|深红|红底|暗红/, hex: '#450A1A', label: '皇室酒红', light: false },
    { re: /深蓝|藏青|午夜蓝|蓝底|海蓝/, hex: '#0F172A', label: '午夜深蓝', light: false },
    { re: /墨绿|森林绿|松绿|翡翠|绿底/, hex: '#0F2922', label: '深森墨绿', light: false },
    { re: /莓紫|深紫|紫底/, hex: '#4A044E', label: '皇室莓紫', light: false },
    { re: /炭黑|磨砂黑|纯黑|黑底|深色底/, hex: '#090D16', label: '磨砂炭黑', light: false },
    { re: /羊皮卷|暖米|米白|奶白|白底|纯白底/, hex: '#FFFBEB', label: '暖米白底', light: true },
];

const _TEXT_COLOR_KEYWORDS = [
    { re: /烫金|金色|琥珀|黄字|金字|黄色/, hex: '#FDE047', label: '琥珀烫金' },
    { re: /纯白|白字|白色/, hex: '#FFFFFF', label: '纯净亮白' },
    { re: /酒红字|红字/, hex: '#991B1B', label: '酒红标重' },
    { re: /冰蓝|青色|蓝字/, hex: '#7DD3FC', label: '冰晶青蓝' },
    { re: /黑字|深色字/, hex: '#18181B', label: '深炭黑字' },
];

/**
 * Deterministic Chinese & English Producer NLU fallback parser.
 * Works instantaneously with 0 latency even without Gemini API keys.
 */
function parseLocalDirectorIntent(userMessage, context = {}) {
    const raw = String(userMessage || '').trim();
    const norm = _cnWordsToDigits(raw);
    const tasks = Array.isArray(context.tasks) ? context.tasks : [];
    const actions = [];

    // 1. Sequel / 续贴 command ("照着第4条续贴5条" / "第2条感觉能爆，再裂变3条")
    if (/续贴|裂变|姊妹篇|仿写/.test(norm)) {
        const srcM = norm.match(/(?:第|#)\s*(\d+)\s*(?:条|个|号)?/);
        const cntM = norm.match(/(?:续贴|裂变|再来|追加|生成|做)\s*(\d+)\s*(?:条|个|套)/) || norm.match(/(\d+)\s*(?:条|个|套)\s*(?:续贴|姊妹篇)/);
        const sourceIdx1Based = srcM ? parseInt(srcM[1], 10) : 1;
        const sequelCount = cntM ? Math.max(1, Math.min(30, parseInt(cntM[1], 10))) : 5;
        actions.push({
            type: 'sequel_from_task',
            sourceTaskNumber: sourceIdx1Based,
            count: sequelCount,
            sequelStyleStrategy: /同款|完全一样|锁定样式/.test(norm) ? 'keep_winner' : 'family_variants',
        });
        return { actions };
    }

    // 2. Fresh Batch Creation command ("做20条圣诞平安祷告" / "生成12条温柔女声")
    const isExplicitCreate = /(?:重新生成|新建|帮我做|给我做|生成|制作)\s*(\d+)?\s*(?:条|套|个)/.test(norm)
        || (tasks.length === 0 && /(?:祷告|祈祷|祝福|视频|生成|做)/.test(norm) && !/你好|能做什么|怎么用/.test(norm));
    if (isExplicitCreate) {
        const cntM = norm.match(/(?:做|生成|制作|来)\s*(\d+)\s*(?:条|套|个)/) || norm.match(/(\d+)\s*(?:条|套|个)/);
        const count = cntM ? Math.max(1, Math.min(60, parseInt(cntM[1], 10))) : (Number(context.defaultCount) || 20);
        let layoutFamily = context.layoutFamily || 'mixed';
        const matchedTemplateIds = [];
        const teamSpecs = Array.isArray(presetsInit.TEAM_FLAT_PRAYER_SPECS) ? presetsInit.TEAM_FLAT_PRAYER_SPECS : [];
        for (const sp of teamSpecs) {
            if (norm.includes(sp.shortName.toLowerCase()) || norm.includes(sp.alias) || norm.includes(sp.presetId)) {
                matchedTemplateIds.push(sp.alias);
            }
        }
        const explicitBrMatches = norm.match(/\b(?:br-?|ov-)(\d{1,2})\b/gi);
        if (explicitBrMatches) {
            for (const tk of explicitBrMatches) {
                if (!matchedTemplateIds.includes(tk.toLowerCase())) matchedTemplateIds.push(tk.toLowerCase());
            }
        }
        if (matchedTemplateIds.length > 0 || /团队模板|团队平铺|平铺|batch[\s-]*reels|圆角包字|四方条/.test(norm)) {
            layoutFamily = 'team_flat_prayer_card';
        } else if (/ae|电影滚屏|滚筒/i.test(norm)) layoutFamily = 'ae_cinematic_scroll';
        else if (/小话|固定显示|不滚动/.test(norm)) layoutFamily = 'fixed_quote_card';
        else if (/画板|长卷轴/.test(norm)) layoutFamily = 'prayer_board_scroll';
        else if (/t字幕|逐词|大字/i.test(norm)) layoutFamily = 'kinetic_t_subtitle';

        let voiceProvider = context.voiceProvider || 'edge';
        if (/无声|不要配音|静音|纯音乐/.test(norm)) voiceProvider = 'none';
        else if (/elevenlabs/i.test(norm)) voiceProvider = 'elevenlabs';

        let voiceFilter = '';
        if (/女声|温柔女|女音/.test(norm)) voiceFilter = 'female';
        else if (/男声|牧师|男低音/.test(norm)) voiceFilter = 'male';

        const requestedAspect = detectAspectRatioFromText(norm) || context.aspectRatio || '9:16';

        actions.push({
            type: 'create_batch',
            count,
            theme: raw,
            layoutFamily,
            templateIds: matchedTemplateIds,
            voiceProvider,
            voiceFilter,
            aspectRatio: requestedAspect,
        });
        return { actions };
    }

    if (tasks.length === 0) {
        return {
            actions: [],
            reply: '您好！我是您的 **VideoKit AI 制片导演** 🎬。\n您可以先选好素材文件夹，然后直接对我说：\n- *“帮我做 20 条北美风雪平安祷告，用温柔女声，样式不重样”*\n- *“做 12 条固定不滚动的小话祈祷卡”*\n生成出 20 宫格预览墙后，还可以随时指着任意编号让我调字号、换画板颜色、改短文案或一键续贴！',
        };
    }

    const target = _extractTargetSelectorFromText(norm, tasks.length);

    // 3. Delivery commands (Load workspace / Export now)
    if (/开始导出|立即导出|确认导出|直接导出/.test(norm)) {
        actions.push({ type: 'client_command', command: 'export_now' });
    } else if (/载入工作区|送入工作区|放进工作区/.test(norm)) {
        actions.push({ type: 'client_command', command: 'load_workspace' });
    }

    // 4. Selection commands
    if (/取消全选|全不选/.test(norm)) {
        actions.push({ type: 'select_tasks', target: 'all', selected: false });
    } else if (/全选|全部勾上|都勾上/.test(norm)) {
        actions.push({ type: 'select_tasks', target: 'all', selected: true });
    } else if (/取消勾选|去掉勾选|不要第/.test(norm)) {
        actions.push({ type: 'select_tasks', target, selected: false });
    } else if (/只勾选|只保留|只选/.test(norm)) {
        actions.push({ type: 'select_tasks', target, selected: true, exclusive: true });
    }

    // 5. Visual Parameter Tweaks (font size, board color, text color, fixed quote toggle, particles)
    const visualPatch = {};
    const explicitSizeM = norm.match(/字号\s*(?:改成|设为|调到|调成)?\s*(\d{2,3})/);
    if (explicitSizeM) {
        visualPatch.fontSize = Math.max(22, Math.min(130, parseInt(explicitSizeM[1], 10)));
    } else if (/字(?:号)?(?:太小|调大|大一点|放大|再大|加粗加大)|放大字/.test(norm)) {
        visualPatch.fontSizeDelta = /大很多|超大/.test(norm) ? 12 : 6;
    } else if (/字(?:号)?(?:太大|调小|小一点|缩小|再小)|缩小字/.test(norm)) {
        visualPatch.fontSizeDelta = /小很多/.test(norm) ? -12 : -6;
    }

    if (/去掉底板|关掉底板|不要底板|不要画板|透明底/.test(norm)) {
        visualPatch.boardEnabled = false;
    } else {
        for (const bc of _BOARD_COLOR_KEYWORDS) {
            if (bc.re.test(norm) && (/底|板|框|背景|卡|护底|换成/.test(norm) || !/字/.test(norm))) {
                visualPatch.boardEnabled = true;
                visualPatch.boardColor = bc.hex;
                visualPatch.boardColorLabel = bc.label;
                visualPatch.boardIsLight = bc.light;
                break;
            }
        }
        if (visualPatch.boardEnabled === undefined && /加(?:个|上)?(?:深色)?(?:底板|画板|护底|底框)/.test(norm)) {
            visualPatch.boardEnabled = true;
            visualPatch.boardColor = '#0F172A';
            visualPatch.boardColorLabel = '深色护底';
        }
    }

    for (const tc of _TEXT_COLOR_KEYWORDS) {
        if (tc.re.test(norm)) {
            visualPatch.textColor = tc.hex;
            visualPatch.textColorLabel = tc.label;
            break;
        }
    }

    if (/圣光|金粉|粒子|飘雪|雪花/.test(norm)) {
        visualPatch.particleMode = /雪/.test(norm) ? 'festive_snow_sparks' : 'holy_gold_dust';
    }
    if (/白鸽/.test(norm)) visualPatch.topMascot = 'peace_dove_rose';
    else if (/蜡烛|烛光/.test(norm)) visualPatch.topMascot = 'sacred_candle_cross';
    else if (/十字架/.test(norm)) visualPatch.topMascot = 'golden_cross_halo';

    if (/固定不滚动|固定显示|改成小话|不滚动/.test(norm) && !/换(?:成|套|个)/.test(norm)) {
        visualPatch.fixedDisplay = true;
    } else if (/恢复滚动|开启滚动|改成滚动/.test(norm) && !/ae|电影滚屏/i.test(norm)) {
        visualPatch.fixedDisplay = false;
    }

    if (Object.keys(visualPatch).length > 0) {
        actions.push({ type: 'update_visual_params', target, ...visualPatch });
    }

    // 6. Family / Recipe Swap ("换成AE电影滚屏" / "换个样式" / "重洗样式")
    if (/换成\s*ae|ae\s*电影滚屏|3d\s*滚筒|聚光滚屏/i.test(norm)) {
        actions.push({ type: 'swap_recipe', target, preferredFamily: 'ae_cinematic_scroll' });
    } else if (/换成(?:固定)?小话|小话祈祷卡/.test(norm)) {
        actions.push({ type: 'swap_recipe', target, preferredFamily: 'fixed_quote_card' });
    } else if (/换成(?:祈祷)?画板|长卷轴/.test(norm)) {
        actions.push({ type: 'swap_recipe', target, preferredFamily: 'prayer_board_scroll' });
    } else if (/换成\s*t\s*字幕|逐词大字|卡拉ok字幕/i.test(norm)) {
        actions.push({ type: 'swap_recipe', target, preferredFamily: 'kinetic_t_subtitle' });
    } else if (/换(?:个|套|一套|种)?样式|重洗样式|重新配样式|不喜欢这个样式/.test(norm)) {
        actions.push({ type: 'swap_recipe', target, preferredFamily: 'mixed' });
    }

    // 7. Copywriting Shorten / Rewrite ("把前5条文案改短一点" / "第2条文案改成晚安医治")
    if (/改短|精简|浓缩|短一点|太长了/.test(norm)) {
        actions.push({ type: 'rewrite_copy', target, style: 'shorten', instruction: raw });
    } else if (/(?:文案|祷告词|词)\s*(?:改成|换成|重写|重写为|调整为)/.test(norm)) {
        actions.push({ type: 'rewrite_copy', target, style: 'rewrite', instruction: raw });
    }

    // 8. Aspect Ratio Switch ("改成 16:9 横屏" / "换成 1:1 方形" / "切回 9:16 竖屏")
    const switchAspect = detectAspectRatioFromText(norm);
    if (switchAspect && /(?:改|换|切|转|变|调|做成|适配|比例|画幅|横屏|宽屏|正方|方形|竖屏|16\s*[:：x×/]\s*9|1\s*[:：x×/]\s*1|4\s*[:：x×/]\s*5|9\s*[:：x×/]\s*16)/.test(norm)) {
        actions.push({ type: 'switch_aspect_ratio', aspectRatio: switchAspect });
    }

    // 8b. Intro Opener commands ("随机开场" / "按圣诞分类随机开场" / "统一用红幕布开场" / "清空开场")
    if (/开场|片头/.test(norm)) {
        const introCat = _detectDirectorMediaCategory(raw, 'intro');
        const wantsClear = /(?:清空|关闭|去掉|删除|不要|取消)[^，,。；;\n]{0,6}(?:开场|片头)|(?:开场|片头)[^，,。；;\n]{0,4}(?:清空|关闭|去掉|删除|不要|取消)/.test(raw);
        const wantsRandom = /随机|乱序|各不相同|不同|不重样|洗牌|抽/.test(raw);
        const wantsUnified = /统一|固定|全部用|全都用|指定/.test(raw);
        if (wantsClear) {
            actions.push({ type: 'set_intro', target, mode: 'clear' });
        } else if (wantsRandom || (!wantsUnified && introCat !== 'ALL')) {
            actions.push({ type: 'set_intro', target, mode: 'random', category: introCat });
        } else {
            const m = raw.match(/(?:开场(?:效果)?(?:换成|设为|改成|统一用|用|选)|(?:统一用|换成|设为|用)\s*([^，,。；;\n]{2,20}?)\s*(?:的)?开场)\s*[「『"']?([^，,。；;\n」』"']{0,28})/);
            const q = ((m && (m[2] || m[1])) || '').replace(/(?:效果|开场|片头|吧|一下|谢谢|随机).*$/g, '').trim();
            if (q.length >= 2 && !/^(?:一个|一套|一下|全部|统一|固定)$/.test(q)) {
                actions.push({ type: 'set_intro', target, mode: 'fixed', preset: q, category: introCat });
            } else {
                actions.push({ type: 'set_intro', target, mode: 'random', category: introCat });
            }
        }
    }

    // 8c. Sticker / Small Icon commands ("随机小图标" / "按圣夜信仰分类随机小图标" / "统一用金铃铛图标" / "清空小图标")
    if (/小图标|图标|贴纸|gif/i.test(norm)) {
        const stkCat = _detectDirectorMediaCategory(raw, 'sticker');
        const wantsClear = /(?:清空|关闭|去掉|删除|不要|取消)[^，,。；;\n]{0,6}(?:小图标|图标|贴纸|gif)|(?:小图标|图标|贴纸|gif)[^，,。；;\n]{0,4}(?:清空|关闭|去掉|删除|不要|取消)/i.test(raw);
        const wantsRandom = /随机|乱序|各不相同|不同|不重样|洗牌|抽/.test(raw);
        const wantsUnified = /统一|固定|全部用|全都用|指定/.test(raw);
        if (wantsClear) {
            actions.push({ type: 'set_sticker', target, mode: 'clear' });
        } else if (wantsRandom || (!wantsUnified && stkCat !== 'ALL')) {
            actions.push({ type: 'set_sticker', target, mode: 'random', category: stkCat });
        } else {
            const m = raw.match(/(?:(?:小图标|图标|贴纸|gif)(?:换成|设为|改成|统一用|用|选)|(?:统一用|换成|设为|用)\s*([^，,。；;\n]{2,24}?)\s*(?:的)?(?:小图标|图标|贴纸))\s*[「『"']?([^，,。；;\n」』"']{0,36})/i);
            const q = ((m && (m[2] || m[1])) || '').replace(/(?:小图标|图标|贴纸|吧|一下|谢谢|随机).*$/g, '').trim();
            if (q.length >= 2 && !/^(?:一个|一套|一下|全部|统一|固定)$/.test(q)) {
                actions.push({ type: 'set_sticker', target, mode: 'fixed', preset: q, category: stkCat });
            } else {
                actions.push({ type: 'set_sticker', target, mode: 'random', category: stkCat });
            }
        }
    }

    // 9. Automated QA Check ("质检" / "检查撞色")
    if (/质检|检查|自检|撞色|看不清/.test(norm)) {
        actions.push({ type: 'run_qa' });
    }

    return { actions };
}

const _DIRECTOR_INTRO_CATEGORY_LABELS = Object.freeze({
    xmas_ae: '🎬 AE高级圣诞百款片头',
    xmas_story: '🎄 圣诞主题故事揭幕',
    nye_2027: '🎆 2027 跨年新年开场',
    ring: '⏱️ 节日倒计时光环',
    curtain: '🎭 舞台幕布揭幕',
    blinds: '🪟 美式百叶窗开场',
    doors: '🚪 教堂/圣诞双门揭幕',
    frost: '❄️ 冰雪除雾擦窗',
    iris: '🎬 聚光/快门/胶片',
    gift: '🎁 礼物拆盒/卷轴',
    black: '🖤 黑场/镂空/五栏',
    eagle: '🦅 白头鹰水墨划屏',
    flag: '🇺🇸 国旗飘扬开场',
    dove: '🕊️ 圣诞信鸽/圣洁白鸽',
    cardinal: '🐦 北美红雀划屏',
    paper: '📜 纸张玻璃揭幕',
    glitch: '📼 故障/CRT 开场',
    film_burn: '🎞️ 胶片灼烧开场',
    polaroid: '📸 拍立得相片开场',
    prism: '💎 水晶棱镜开场',
    clouds: '☁️ 穿云而出开场',
    neon_digit: '✨ 霓虹数字开场',
    sfx_only: '🔊 纯音效开场',
});

let _cachedDirectorStickerCatalog = null;
function _loadDirectorStickerCatalog() {
    if (_cachedDirectorStickerCatalog) return _cachedDirectorStickerCatalog;
    const out = [];
    try {
        const srcPath = path.join(__dirname, '..', '..', 'src', 'reels-canvas-renderer.js');
        const txt = fs.readFileSync(srcPath, 'utf8');
        const start = txt.indexOf('const HOLIDAY_ICON_CATALOG');
        const end = start >= 0 ? txt.indexOf('];', start) : -1;
        if (start >= 0 && end > start) {
            const chunk = txt.slice(start, end);
            const entryRe = /\{\s*id:\s*'([^']+)'[^}]*?label:\s*'([^']+)'[^}]*?category:\s*'([^']+)'/g;
            let m;
            while ((m = entryRe.exec(chunk)) !== null) {
                out.push({ id: m[1], label: m[2], category: m[3] });
            }
        }
    } catch (_) {}
    if (out.length === 0) {
        out.push(
            { id: 'jingle_bell', label: '鎏金双铃结', category: '圣诞经典' },
            { id: 'christmas_tree', label: '金星圣诞树', category: '圣诞经典' },
            { id: 'white_dove', label: '和平白鸽', category: '圣夜信仰' },
            { id: 'northern_cardinal', label: '北美红雀', category: '飞羽红雀' },
        );
    }
    _cachedDirectorStickerCatalog = out;
    return out;
}

function _detectDirectorMediaCategory(raw, kind) {
    const s = String(raw || '').trim();
    const catPhrase = s.match(/(?:按|从|只用|选|用)\s*[「『"']?([^「」』"'\s，,。；;的]{2,18})[」』"']?\s*(?:分类|类别|系列|库)/);
    if (catPhrase) {
        const tok = catPhrase[1].trim();
        if (kind === 'intro' && /可视化|动画/.test(tok)) return '__visual_only__';
        return tok;
    }
    if (kind === 'intro') {
        const pairs = [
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
        for (const [re, code] of pairs) {
            if (re.test(s)) return code;
        }
        return 'ALL';
    }
    const stkPairs = [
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
    for (const [re, cat] of stkPairs) {
        if (re.test(s)) return cat;
    }
    return 'ALL';
}

function _getDirectorIntroPool(categoryFilter = 'ALL') {
    const rawList = typeof overlayMod?.listIntroPresets === 'function' ? overlayMod.listIntroPresets() : [];
    const list = (Array.isArray(rawList) ? rawList : []).map(it => ({
        id: it.id,
        name: it.name || it.id,
        rawCategory: it.category || 'curtain',
        category: _DIRECTOR_INTRO_CATEGORY_LABELS[it.category] || it.category || '开场效果',
    }));
    const fv = String(categoryFilter || 'ALL').trim() || 'ALL';
    if (fv === 'ALL') {
        const vis = list.filter(x => x.rawCategory !== 'sfx_only');
        return vis.length ? vis : list;
    }
    if (fv === '__visual_only__') {
        const vis = list.filter(x => x.rawCategory !== 'sfx_only');
        return vis.length ? vis : list;
    }
    const lower = fv.toLowerCase();
    const exact = list.filter(x => x.rawCategory === fv || x.category === fv);
    if (exact.length) return exact;
    const fuzzy = list.filter(x => x.category.toLowerCase().includes(lower) || x.rawCategory.toLowerCase().includes(lower) || x.name.toLowerCase().includes(lower) || x.id.toLowerCase().includes(lower));
    return fuzzy.length ? fuzzy : list;
}

function _getDirectorStickerPool(categoryFilter = 'ALL') {
    const list = _loadDirectorStickerCatalog();
    const fv = String(categoryFilter || 'ALL').trim() || 'ALL';
    if (fv === 'ALL') return list;
    const lower = fv.toLowerCase();
    const exact = list.filter(x => x.category === fv);
    if (exact.length) return exact;
    const fuzzy = list.filter(x => x.category.toLowerCase().includes(lower) || x.label.toLowerCase().includes(lower) || x.id.toLowerCase().includes(lower));
    return fuzzy.length ? fuzzy : list;
}

function _applyIntroToDirectorTask(task, presetIdOrQuery) {
    if (!task) return { id: '', name: '无开场' };
    if (!Array.isArray(task.overlays)) task.overlays = [];
    const clean = String(presetIdOrQuery || '').trim();
    if (!clean) {
        task.overlays = task.overlays.filter(o => o && o.type !== 'intro_countdown');
        task._introPresetId = '';
        return { id: '', name: '无开场' };
    }
    const all = _getDirectorIntroPool('ALL');
    const lower = clean.toLowerCase();
    const hit = all.find(x => x.id.toLowerCase() === lower || x.name.toLowerCase() === lower)
        || all.find(x => x.name.toLowerCase().includes(lower) || x.id.toLowerCase().includes(lower) || x.category.toLowerCase().includes(lower))
        || { id: clean, name: clean };
    let ov = task.overlays.find(o => o && o.type === 'intro_countdown');
    if (!ov) {
        ov = typeof overlayMod?.createIntroCountdownOverlay === 'function'
            ? overlayMod.createIntroCountdownOverlay({ intro_style: hit.id })
            : { id: `ov_intro_${Date.now().toString(36)}`, type: 'intro_countdown', intro_style: hit.id, intro_preset: hit.id, start: 0, end: 2.5, opacity: 255 };
        task.overlays.push(ov);
    }
    if (typeof overlayMod?.applyIntroCountdownPreset === 'function') {
        overlayMod.applyIntroCountdownPreset(ov, hit.id);
    }
    ov.intro_style = hit.id;
    ov.intro_preset = hit.id;
    ov.disabled = false;
    task._introPresetId = hit.id;
    return hit;
}

function _applyStickerToDirectorTask(task, stickerIdOrQuery) {
    if (!task) return { id: '', label: '无小图标' };
    if (!Array.isArray(task.overlays)) task.overlays = [];
    const clean = String(stickerIdOrQuery || '').trim();
    if (!clean) {
        task.overlays = task.overlays.filter(o => o && o.type !== 'sticker');
        task._stickerKind = '';
        return { id: '', label: '无小图标' };
    }
    const all = _loadDirectorStickerCatalog();
    const lower = clean.toLowerCase();
    const hit = all.find(x => x.id.toLowerCase() === lower || x.label.toLowerCase() === lower)
        || all.find(x => x.label.toLowerCase().includes(lower) || x.id.toLowerCase().includes(lower) || x.category.toLowerCase().includes(lower))
        || { id: clean, label: clean };
    let ov = task.overlays.find(o => o && o.type === 'sticker');
    if (!ov) {
        ov = typeof overlayMod?.createStickerOverlay === 'function'
            ? overlayMod.createStickerOverlay({ sticker_kind: hit.id })
            : { id: `ov_stk_${Date.now().toString(36)}`, type: 'sticker', sticker_kind: hit.id, x: 415, y: 200, w: 250, h: 250, start: 0, end: 9999, opacity: 255 };
        task.overlays.push(ov);
    }
    ov.sticker_kind = hit.id;
    ov.name = hit.label;
    ov.disabled = false;
    task._stickerKind = hit.id;
    return hit;
}

function _shortenPrayerTextDeterministically(bodyText) {
    const raw = String(bodyText || '').trim();
    if (!raw) return raw;
    const sentences = raw.split(/(?<=[.?!])\s+/).map(s => s.trim()).filter(Boolean);
    if (sentences.length <= 2) {
        const words = raw.replace(/\s*Amen\.?$/i, '').split(/\s+/);
        if (words.length <= 20) return raw;
        return words.slice(0, 18).join(' ').replace(/[,;:]$/, '') + '. Amen.';
    }
    const first = sentences[0];
    const hasAmen = /^amen\.?$/i.test(sentences[sentences.length - 1]);
    return hasAmen ? `${first} Amen.` : `${first} ${sentences[sentences.length - 1]}`;
}

/**
 * Execute structured director actions on the batch and return updated tasks, QA summary, touched indices, and human summary.
 */
async function executeDirectorActions(actions = [], state = {}) {
    let tasks = Array.isArray(state.tasks) ? JSON.parse(JSON.stringify(state.tasks)) : [];
    const touchedSet = new Set();
    const notes = [];
    let clientCommand = '';
    let resolvedAspectRatio = state.aspectRatio || tasks[0]?.aspectRatio || '9:16';

    for (const act of actions) {
        if (!act || typeof act !== 'object') continue;

        if (act.type === 'client_command') {
            clientCommand = act.command || '';
            notes.push(clientCommand === 'export_now' ? '已为您准备启动批量导出' : '已为您准备送入工作区队列');
            continue;
        }

        if (act.type === 'create_batch') {
            if (!state.folderPath && (!Array.isArray(state.mediaPaths) || state.mediaPaths.length === 0)) {
                notes.push('⚠️ 尚未指定素材来源：请先点上方「📂 选择素材文件夹」选好素材目录，然后再告诉我一声即可立即生成！');
                continue;
            }
            let voiceIds;
            if (act.voiceFilter === 'female') {
                voiceIds = NORTH_AMERICAN_EDGE_VOICES.filter(v => /female/i.test(v.tone)).map(v => v.id);
            } else if (act.voiceFilter === 'male') {
                voiceIds = NORTH_AMERICAN_EDGE_VOICES.filter(v => /male|pastor|bass/i.test(v.tone)).map(v => v.id);
            }
            const created = await createDifferentiatedPrayerBatch({
                mode: 'fresh',
                folderPath: Array.isArray(state.mediaPaths) && state.mediaPaths.length > 0 ? '' : state.folderPath,
                mediaPaths: state.mediaPaths,
                count: act.count || state.count || 20,
                exactCount: true,
                theme: act.theme || state.theme || '',
                layoutFamily: act.layoutFamily || state.layoutFamily || 'mixed',
                templateIds: Array.isArray(act.templateIds) ? act.templateIds : (state.templateIds || []),
                voiceProvider: act.voiceProvider || state.voiceProvider || 'edge',
                voiceIds,
                aspectRatio: act.aspectRatio || state.aspectRatio || '9:16',
                useAiCopy: state.useAiCopy !== false,
                skipFfmpegVisual: state.skipFfmpegVisual === true,
            });
            tasks = created.tasks;
            resolvedAspectRatio = created.aspectRatio || resolvedAspectRatio;
            tasks.forEach((_, idx) => touchedSet.add(idx));
            notes.push(`已生成 ${tasks.length} 条 ${resolvedAspectRatio} 不重样祷告视频方案（质检均分 ${created.qaSummary.avgScore}）`);
            continue;
        }

        if (act.type === 'switch_aspect_ratio') {
            const spec = resolveAspectRatioSpec(act.aspectRatio);
            resolvedAspectRatio = spec.key;
            for (let i = 0; i < tasks.length; i++) {
                adaptTaskLayoutForAspect(tasks[i], spec, { forceReflow: true });
                touchedSet.add(i);
            }
            notes.push(`已将全部 ${tasks.length} 条视频画幅一键切换并重排适配为 ${spec.label}`);
            continue;
        }

        if (act.type === 'sequel_from_task') {
            const srcIdx = Math.max(0, Math.min(tasks.length - 1, (Number(act.sourceTaskNumber) || 1) - 1));
            const seedTask = tasks[srcIdx];
            if (!seedTask) {
                notes.push('未找到要续贴的母版任务编号');
                continue;
            }
            const matFolder = state.folderPath || (seedTask.videoPath ? path.dirname(seedTask.videoPath) : '');
            const matPaths = Array.isArray(state.mediaPaths) && state.mediaPaths.length > 0
                ? state.mediaPaths
                : (!matFolder && tasks.length > 0 ? tasks.map(t => t.videoPath).filter(Boolean) : []);
            const sequelCount = Math.max(1, Math.min(30, Number(act.count) || 5));

            const sequelBatch = await createDifferentiatedPrayerBatch({
                mode: 'sequel',
                folderPath: matPaths.length > 0 ? '' : matFolder,
                mediaPaths: matPaths,
                count: sequelCount,
                exactCount: true,
                seedText: seedTask.ttsText || '',
                seedTitle: seedTask._aiDirectorMeta?.prayerTitle || '',
                seedRecipeId: seedTask._aiDirectorMeta?.recipeId || '',
                sequelStyleStrategy: act.sequelStyleStrategy || 'family_variants',
                voiceProvider: state.voiceProvider || (seedTask.audioPath ? 'edge' : 'none'),
                aspectRatio: act.aspectRatio || seedTask.aspectRatio || state.aspectRatio || '9:16',
                useAiCopy: state.useAiCopy !== false,
                skipFfmpegVisual: state.skipFfmpegVisual === true,
            });

            const startLen = tasks.length;
            sequelBatch.tasks.forEach((nt, offset) => {
                nt._aiDirectorMeta = {
                    ...(nt._aiDirectorMeta || {}),
                    slotNumber: startLen + offset + 1,
                    sequelFromSlot: srcIdx + 1,
                };
                tasks.push(nt);
                touchedSet.add(startLen + offset);
            });
            notes.push(`已以第 #${srcIdx + 1} 条为母版，裂变追加 ${sequelBatch.tasks.length} 条姊妹续贴（#${startLen + 1} ~ #${tasks.length}）`);
            continue;
        }

        const idxs = resolveTargetTaskIndices(act.target, tasks);
        if (idxs.length === 0 && act.type !== 'run_qa') {
            if (act.type === 'set_intro' || act.type === 'set_sticker') {
                notes.push(`已识别您的${act.type === 'set_intro' ? '开场效果' : '小图标'}需求，当前预览墙为空，请先点击生成一批视频（或直接说「生成20条祷告并加随机开场」），我会自动为您套上！`);
            }
            continue;
        }

        if (act.type === 'set_intro') {
            const pool = _getDirectorIntroPool(act.category || 'ALL');
            const used = new Set();
            const chosenLabels = [];
            for (const i of idxs) {
                const t = tasks[i];
                if (!t) continue;
                if (act.mode === 'clear') {
                    _applyIntroToDirectorTask(t, '');
                } else if (act.mode === 'random' && pool.length > 0) {
                    const avail = pool.filter(x => !used.has(x.id));
                    const src = avail.length ? avail : pool;
                    const pick = src[Math.floor(Math.random() * src.length)] || src[0];
                    used.add(pick.id);
                    _applyIntroToDirectorTask(t, pick.id);
                    if (chosenLabels.length < 3) chosenLabels.push(pick.name);
                } else {
                    const applied = _applyIntroToDirectorTask(t, act.preset || pool[0]?.id || '');
                    if (chosenLabels.length < 1) chosenLabels.push(applied.name);
                }
                touchedSet.add(i);
            }
            const labelList = idxs.length === tasks.length ? `全部 ${idxs.length} 条视频` : idxs.map(i => `#${i + 1}`).join(', ');
            if (act.mode === 'clear') {
                notes.push(`已清空 ${labelList} 的开场效果`);
            } else if (act.mode === 'random') {
                const catDesc = act.category && act.category !== 'ALL' ? `（分类：${_DIRECTOR_INTRO_CATEGORY_LABELS[act.category] || act.category}）` : '';
                notes.push(`已为 ${labelList} 随机分配不重样的爆款开场效果${catDesc}（如：${chosenLabels.join('、')} 等）`);
            } else {
                notes.push(`已为 ${labelList} 统一设置开场效果「${chosenLabels[0] || act.preset}」`);
            }
            continue;
        }

        if (act.type === 'set_sticker') {
            const pool = _getDirectorStickerPool(act.category || 'ALL');
            const used = new Set();
            const chosenLabels = [];
            for (const i of idxs) {
                const t = tasks[i];
                if (!t) continue;
                if (act.mode === 'clear') {
                    _applyStickerToDirectorTask(t, '');
                } else if (act.mode === 'random' && pool.length > 0) {
                    const avail = pool.filter(x => !used.has(x.id));
                    const src = avail.length ? avail : pool;
                    const pick = src[Math.floor(Math.random() * src.length)] || src[0];
                    used.add(pick.id);
                    _applyStickerToDirectorTask(t, pick.id);
                    if (chosenLabels.length < 3) chosenLabels.push(pick.label);
                } else {
                    const applied = _applyStickerToDirectorTask(t, act.preset || pool[0]?.id || '');
                    if (chosenLabels.length < 1) chosenLabels.push(applied.label);
                }
                touchedSet.add(i);
            }
            const labelList = idxs.length === tasks.length ? `全部 ${idxs.length} 条视频` : idxs.map(i => `#${i + 1}`).join(', ');
            if (act.mode === 'clear') {
                notes.push(`已清空 ${labelList} 的画面小图标`);
            } else if (act.mode === 'random') {
                const catDesc = act.category && act.category !== 'ALL' ? `（分类：${act.category}）` : '';
                notes.push(`已为 ${labelList} 随机分配不重样的动态小图标${catDesc}（如：${chosenLabels.join('、')} 等）`);
            } else {
                notes.push(`已为 ${labelList} 统一设置画面小图标「${chosenLabels[0] || act.preset}」`);
            }
            continue;
        }

        if (act.type === 'update_visual_params') {
            for (const i of idxs) {
                const t = tasks[i];
                if (!t) continue;
                const sc = Array.isArray(t.overlays) ? t.overlays.find(o => o && o.type === 'scroll') : null;
                const tc = Array.isArray(t.overlays) ? t.overlays.find(o => o && o.type === 'textcard') : null;
                const st = t.subtitleStyle;

                if (Number.isFinite(Number(act.fontSize))) {
                    if (sc) sc.fontsize = Math.max(22, Math.min(120, Number(act.fontSize)));
                    if (tc) {
                        const nextBody = Math.max(22, Math.min(120, Number(act.fontSize)));
                        const delta = nextBody - (Number(tc.body_fontsize) || 42);
                        tc.body_fontsize = nextBody;
                        tc.title_fontsize = Math.max(26, Math.min(136, (Number(tc.title_fontsize) || 58) + delta));
                    }
                    if (st) st.fontsize = Math.max(28, Math.min(136, Number(act.fontSize)));
                } else if (Number.isFinite(Number(act.fontSizeDelta))) {
                    const delta = Number(act.fontSizeDelta);
                    if (sc) sc.fontsize = Math.max(22, Math.min(120, (Number(sc.fontsize) || 46) + delta));
                    if (tc) {
                        tc.body_fontsize = Math.max(22, Math.min(120, (Number(tc.body_fontsize) || 42) + delta));
                        tc.title_fontsize = Math.max(26, Math.min(136, (Number(tc.title_fontsize) || 58) + delta));
                    }
                    if (st) st.fontsize = Math.max(28, Math.min(136, (Number(st.fontsize) || 70) + delta));
                }

                if (typeof act.boardEnabled === 'boolean') {
                    if (sc) {
                        sc.bg_enabled = act.boardEnabled;
                        if (!act.boardEnabled) sc.scroll_body_bg_enabled = false;
                        if (act.boardEnabled && act.boardColor) {
                            sc.bg_color = act.boardColor;
                            sc.bg_opacity = Number(act.boardOpacity) || 88;
                            if (sc.scroll_body_bg_enabled) sc.scroll_body_bg_color = act.boardColor;
                            if (act.boardIsLight && !act.textColor) {
                                sc.color = '#18181B';
                                sc.use_stroke = false;
                            } else if (!act.boardIsLight && !act.textColor && (sc.color === '#18181B' || sc.color === '#111827')) {
                                sc.color = '#FEFCE8';
                            }
                        }
                    } else if (tc) {
                        if (!act.boardEnabled) {
                            tc.card_opacity = 0;
                            tc.body_bg_enabled = false;
                        } else if (act.boardColor) {
                            tc.card_color = act.boardColor;
                            if (Number(tc.card_opacity) > 0) {
                                tc.card_opacity = Number(act.boardOpacity) || 88;
                            } else {
                                tc.body_bg_enabled = true;
                                tc.body_bg_color = act.boardColor;
                                tc.body_bg_opacity = Number(act.boardOpacity) || 92;
                            }
                            if (act.boardIsLight && !act.textColor) {
                                tc.body_color = '#18181B';
                            } else if (!act.boardIsLight && !act.textColor && (tc.body_color === '#18181B' || tc.body_color === '#111827' || tc.body_color === '#1B3B2B')) {
                                tc.body_color = '#FEFCE8';
                            }
                        }
                    } else if (st) {
                        st.use_box = act.boardEnabled;
                        if (act.boardEnabled && act.boardColor) {
                            st.color_bg = act.boardColor;
                            st.opacity_bg = 215;
                        }
                    }
                }

                if (act.textColor) {
                    if (sc) sc.color = act.textColor;
                    if (tc) {
                        tc.body_color = act.textColor;
                        tc.title_color = act.textColor;
                    }
                    if (st) st.color_text = act.textColor;
                }

                if (typeof act.fixedDisplay === 'boolean' && sc) {
                    sc.scroll_fixed_display = act.fixedDisplay;
                    if (act.fixedDisplay) sc.scroll_auto_fit_text = true;
                }

                if (act.aeMode && sc) {
                    sc.scroll_ae_mode = act.aeMode;
                }
                if (act.particleMode && sc) {
                    sc.scroll_ae_particle_mode = act.particleMode;
                    if (!sc.scroll_ae_mode || sc.scroll_ae_mode === 'none') {
                        sc.scroll_ae_mode = 'ae_spotlight_breathe';
                    }
                }
                if (act.topMascot && sc) {
                    sc.bg_top_mascot = act.topMascot;
                }
                touchedSet.add(i);
            }
            const labelList = idxs.length === tasks.length ? '全部卡片' : idxs.map(i => `#${i + 1}`).join(', ');
            notes.push(`已更新 ${labelList} 的视觉样式参数`);
            continue;
        }

        if (act.type === 'swap_recipe') {
            const usedInBatch = [];
            for (const i of idxs) {
                const t = tasks[i];
                if (!t) continue;
                const nextTask = swapSingleTaskStyleRecipe(t, {
                    recipeId: act.recipeId || '',
                    preferredFamily: act.preferredFamily || 'mixed',
                    excludeRecipeIds: usedInBatch,
                });
                tasks[i] = nextTask;
                if (nextTask._aiDirectorMeta?.recipeId) usedInBatch.push(nextTask._aiDirectorMeta.recipeId);
                touchedSet.add(i);
            }
            const labelList = idxs.length === tasks.length ? '全部卡片' : idxs.map(i => `#${i + 1}`).join(', ');
            notes.push(`已为 ${labelList} 更换不撞色新样式配方`);
            continue;
        }

        if (act.type === 'rewrite_copy') {
            let geminiKeys = [];
            try { if (state.useAiCopy !== false && _isCloudGeminiAllowed()) geminiKeys = settingsService.loadGeminiKeys(); } catch (_) {}

            for (const i of idxs) {
                const t = tasks[i];
                if (!t) continue;
                let newBody = act.newBody ? String(act.newBody).trim() : '';
                let newTitle = act.newTitle ? String(act.newTitle).trim() : (t._aiDirectorMeta?.prayerTitle || '');

                if (!newBody && geminiKeys.length > 0) {
                    try {
                        const p = `Rewrite this North American Christian Reels prayer according to user instruction: "${act.instruction || act.style}".
Current prayer: "${t.ttsText}"
Return ONLY JSON: {"title":"SHORT HEADER","body":"English prayer ending with Amen."}`;
                        const r = await geminiService.callWithRetry(geminiKeys, 'gemini-2.5-flash', {
                            contents: [{ role: 'user', parts: [{ text: p }] }],
                        }, 1);
                        const m = String(r?.text || '').match(/\{[\s\S]*\}/);
                        if (m) {
                            const obj = JSON.parse(m[0]);
                            if (obj.body) newBody = String(obj.body).trim();
                            if (obj.title) newTitle = String(obj.title).trim();
                        }
                    } catch (_) {}
                }

                if (!newBody) {
                    if (act.style === 'shorten') {
                        newBody = _shortenPrayerTextDeterministically(t.ttsText);
                    } else {
                        const alt = OFFLINE_PRAYER_LIBRARY[(i + 7) % OFFLINE_PRAYER_LIBRARY.length];
                        newBody = alt.body;
                        newTitle = alt.title;
                    }
                }

                t.ttsText = newBody;
                t.aiScript = newBody;
                t.txtContent = newBody;
                if (t._aiDirectorMeta) t._aiDirectorMeta.prayerTitle = newTitle;
                const dur = Number(t.voiceDuration || t.noVoiceDurationSec || 10);
                t.segments = parseSrtToWordTimedSegments('', newBody, dur);
                const sc = Array.isArray(t.overlays) ? t.overlays.find(o => o && o.type === 'scroll') : null;
                if (sc) {
                    sc.content = newBody;
                    if (sc.scroll_title) sc.scroll_title = newTitle;
                }
                touchedSet.add(i);
            }
            const labelList = idxs.length === tasks.length ? '全部卡片' : idxs.map(i => `#${i + 1}`).join(', ');
            notes.push(`已按要求改写 ${labelList} 的祷告文案并同步刷新预览画面`);
            continue;
        }

        if (act.type === 'select_tasks') {
            if (act.exclusive) {
                tasks.forEach(t => { t.selected = false; });
            }
            for (const i of idxs) {
                if (tasks[i]) {
                    tasks[i].selected = Boolean(act.selected);
                    touchedSet.add(i);
                }
            }
            const selTotal = tasks.filter(t => t.selected !== false).length;
            notes.push(`已更新勾选状态（当前共勾选 ${selTotal}/${tasks.length} 条）`);
            continue;
        }

        if (act.type === 'run_qa') {
            tasks.forEach((_, idx) => touchedSet.add(idx));
            notes.push('已完成全量 5 项视觉明暗对比度、安全区与时长同步自检');
        }
    }

    const qaSummary = tasks.length > 0 ? inspectAndHealBatchTasks(tasks) : null;
    return {
        tasks,
        qaSummary,
        touchedIndices: [...touchedSet].sort((a, b) => a - b),
        notes,
        clientCommand,
        aspectRatio: resolvedAspectRatio,
    };
}

/**
 * Multi-turn conversational AI Director entry point (`ai-director/chat`).
 * Uses Gemini structured JSON copilot when keys are configured, and seamlessly falls back
 * to `parseLocalDirectorIntent` so natural Chinese editing commands always execute reliably.
 */
async function chatWithAiDirector(payload = {}) {
    const message = String(payload.message || '').trim();
    if (!message) throw new Error('请输入对话指令');

    const tasks = Array.isArray(payload.tasks) ? payload.tasks : [];
    const history = Array.isArray(payload.history) ? payload.history.slice(-8) : [];

    let geminiKeys = [];
    try {
        if (payload.useAiCopy !== false && _isCloudGeminiAllowed()) {
            geminiKeys = settingsService.loadGeminiKeys();
        }
    } catch (_) {}

    let plannedActions = null;
    let llmReply = '';
    let quickSuggestions = null;

    if (geminiKeys.length > 0 && payload.useAiCopy !== false) {
        try {
            const taskBriefs = tasks.slice(0, 40).map((t, idx) => {
                const m = t._aiDirectorMeta || {};
                const sc = Array.isArray(t.overlays) ? t.overlays.find(o => o && o.type === 'scroll') : null;
                return `#${idx + 1}: bg=${m.materialBrightness || 'medium'}, family=${m.family || ''}, recipe=${m.recipeId || ''}, fontSize=${sc?.fontsize || t.subtitleStyle?.fontsize || 48}, fixed=${Boolean(sc?.scroll_fixed_display)}, selected=${t.selected !== false}, text="${String(t.ttsText || '').slice(0, 55)}"`;
            }).join('\n');

            const recipeBriefs = PRAYER_STYLE_RECIPES.map(r => `${r.id}(${r.family}:${r.name})`).join(', ');
            const historyText = history.map(h => `${h.role === 'user' ? 'User' : 'Director'}: ${h.content}`).join('\n');

            const systemPrompt = `You are VideoKit's built-in Chinese AI Prayer Production Director (AI制片导演).
Current state:
- Material folder selected: ${Boolean(payload.folderPath || (payload.mediaPaths && payload.mediaPaths.length))}
- Current batch count: ${tasks.length}
${tasks.length > 0 ? `Current tasks:\n${taskBriefs}` : '(No tasks generated yet)'}

Available style families: team_flat_prayer_card (34 Batch-Reels flat prayer templates: 01 墨绿书卷..14 深蓝黄块, 57 米黄墨字..76 星夜金字), ae_cinematic_scroll, prayer_board_scroll, fixed_quote_card, kinetic_t_subtitle, mixed
Available recipes: ${recipeBriefs}

Recent conversation:
${historyText}

User says: "${message}"

Respond ONLY with valid JSON (no markdown fences) matching this schema:
{
  "reply": "Warm, concise Chinese producer response explaining what you did or answering their question",
  "actions": [
    // Zero or more structured actions to execute on the 20-grid preview wall:
    // {"type":"create_batch","count":20,"theme":"...","layoutFamily":"team_flat_prayer_card|mixed|ae_cinematic_scroll|prayer_board_scroll|fixed_quote_card|kinetic_t_subtitle","templateIds":["br-01","br-05"],"voiceProvider":"edge","voiceFilter":"female|male|","aspectRatio":"9:16|16:9|1:1|4:5"}
    // {"type":"switch_aspect_ratio","aspectRatio":"16:9|1:1|4:5|9:16"}
    // {"type":"update_visual_params","target":[3,8] or "all" or "bright" or "dark" or "first:5","fontSize":54,"fontSizeDelta":6,"boardEnabled":true,"boardColor":"#450A1A","textColor":"#FDE047","fixedDisplay":true,"particleMode":"holy_gold_dust","topMascot":"peace_dove_rose"}
    // {"type":"set_intro","target":"all" or [1,2],"mode":"random|fixed|clear","category":"ALL|xmas_story|nye_2027|curtain|blinds|doors|frost|iris|gift|black|eagle|flag|dove|cardinal|ring","preset":""}
    // {"type":"set_sticker","target":"all" or [1,2],"mode":"random|fixed|clear","category":"ALL|圣诞经典|圣夜信仰|飞羽红雀|跨年2027|萌物人物|美加国旗|美加花卉|高清写实","preset":""}
    // {"type":"swap_recipe","target":[3,7] or "all" or "bright","preferredFamily":"ae_cinematic_scroll","recipeId":""}
    // {"type":"rewrite_copy","target":"first:5" or [2],"style":"shorten|rewrite","instruction":"..."}
    // {"type":"sequel_from_task","sourceTaskNumber":4,"count":5,"sequelStyleStrategy":"family_variants"}
    // {"type":"select_tasks","target":"all" or [1,2],"selected":true,"exclusive":false}
    // {"type":"run_qa"}
    // {"type":"client_command","command":"load_workspace|export_now"}
  ],
  "quickSuggestions": ["3 short Chinese follow-up command suggestions"]
}`;

            const resp = await geminiService.callWithRetry(geminiKeys, String(payload.geminiModel || 'gemini-2.5-flash'), {
                contents: [{ role: 'user', parts: [{ text: systemPrompt }] }],
            }, 2);
            const rawTxt = String(resp?.text || '').trim();
            const jsonMatch = rawTxt.match(/\{[\s\S]*\}/);
            const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : rawTxt);
            if (parsed && typeof parsed === 'object') {
                plannedActions = Array.isArray(parsed.actions) ? parsed.actions : [];
                llmReply = String(parsed.reply || '').trim();
                if (Array.isArray(parsed.quickSuggestions) && parsed.quickSuggestions.length > 0) {
                    quickSuggestions = parsed.quickSuggestions.slice(0, 4);
                }
            }
        } catch (err) {
            console.warn('[AIDirector.chat] Gemini 意图解析降级至本地中文导演引擎:', err?.message || err);
        }
    }

    let localParsed = null;
    if (!plannedActions) {
        localParsed = parseLocalDirectorIntent(message, {
            tasks,
            defaultCount: payload.count || 20,
            layoutFamily: payload.layoutFamily || 'mixed',
            voiceProvider: payload.voiceProvider || 'edge',
            aspectRatio: payload.aspectRatio || tasks[0]?.aspectRatio || '9:16',
        });
        plannedActions = localParsed.actions || [];
    } else if (/开场|片头|小图标|图标|贴纸|gif/i.test(message)) {
        // Safety merge: even if Gemini replied with chat text only and forgot set_intro/set_sticker, always execute deterministic intro/sticker actions!
        const localCheck = parseLocalDirectorIntent(message, {
            tasks,
            defaultCount: payload.count || 20,
            layoutFamily: payload.layoutFamily || 'mixed',
            voiceProvider: payload.voiceProvider || 'edge',
            aspectRatio: payload.aspectRatio || tasks[0]?.aspectRatio || '9:16',
        });
        const hasIntroAct = plannedActions.some(a => a?.type === 'set_intro');
        const hasStickerAct = plannedActions.some(a => a?.type === 'set_sticker');
        for (const a of (localCheck.actions || [])) {
            if (a.type === 'set_intro' && !hasIntroAct) plannedActions.push(a);
            if (a.type === 'set_sticker' && !hasStickerAct) plannedActions.push(a);
        }
    }

    const execRes = await executeDirectorActions(plannedActions, {
        tasks,
        folderPath: payload.folderPath || '',
        mediaPaths: payload.mediaPaths || [],
        count: payload.count || 20,
        theme: payload.theme || '',
        layoutFamily: payload.layoutFamily || 'mixed',
        voiceProvider: payload.voiceProvider || 'edge',
        aspectRatio: payload.aspectRatio || tasks[0]?.aspectRatio || '9:16',
        useAiCopy: payload.useAiCopy !== false,
        skipFfmpegVisual: payload.skipFfmpegVisual === true,
    });

    let finalReply = llmReply;
    if (!finalReply) {
        if (localParsed?.reply) {
            finalReply = localParsed.reply;
        } else if (execRes.notes.length > 0) {
            const qaTail = execRes.qaSummary
                ? `\n📊 当前质检：**${execRes.qaSummary.passed}/${execRes.qaSummary.total}** 通过（均分 **${execRes.qaSummary.avgScore}**）。右侧预览墙已实时刷新！`
                : '';
            finalReply = `✅ 收到！${execRes.notes.join('；')}。${qaTail}`;
        } else {
            finalReply = tasks.length > 0
                ? `当前预览墙共有 **${tasks.length}** 条视频方案。您可以直接对我说：\n- *“把第 3、7 条字调大一点，换成酒红底板”*\n- *“把亮背景的换成祈祷画板”*\n- *“把前 5 条文案改短，改成固定小话”*\n- *“照着第 1 条续贴 5 条”*`
                : `请先选好素材文件夹，然后对我说 *“生成 20 条北美平安祷告”*，我立即为您排好 20 宫格效果预览墙！`;
        }
    }

    const defaultSuggestions = execRes.tasks.length > 0
        ? [
            '🔍 全部质检并自动修亮景撞色',
            '🔠 把全部字号调大一点',
            '🍷 亮背景统一换酒红护底画板',
            '🔥 照着第1条再续贴5条',
        ]
        : [
            '✨ 生成20条差异化平安祷告',
            '🕯️ 做10条暗景烛光晚祷(温柔女声)',
            '💬 做12条无声固定小话祈祷卡',
        ];

    return {
        ok: true,
        reply: finalReply,
        actionsExecuted: plannedActions,
        touchedIndices: execRes.touchedIndices,
        tasks: execRes.tasks,
        qaSummary: execRes.qaSummary,
        clientCommand: execRes.clientCommand || '',
        aspectRatio: execRes.aspectRatio || payload.aspectRatio || '9:16',
        quickSuggestions: quickSuggestions || defaultSuggestions,
    };
}

// ============================================================================
// Trainable & Upgradable AI Director Memory Bank (`ai_director_memory.json`)
// ============================================================================

function _getAiDirectorMemoryFilePath() {
    let baseDir = '';
    if (process.env.VIDEOKIT_TEST_PROFILE === '1' && process.env.VIDEOKIT_DATA_DIR) {
        baseDir = process.env.VIDEOKIT_DATA_DIR;
    } else {
        baseDir = process.env.VIDEOKIT_DATA_DIR || sharedProfile.getPrimarySharedProfileDir() || path.join(os.homedir(), '.videokit');
    }
    return path.join(baseDir, 'ai_director_memory.json');
}

function loadAiDirectorMemory() {
    const empty = {
        version: 1,
        updatedAt: '',
        learnedStyles: [],
        learnedRules: [],
        viralBenchmarks: [],
    };
    const fp = _getAiDirectorMemoryFilePath();
    try {
        if (!fs.existsSync(fp)) return empty;
        const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'));
        if (!parsed || typeof parsed !== 'object') return empty;
        return {
            version: Number(parsed.version) || 1,
            updatedAt: String(parsed.updatedAt || ''),
            learnedStyles: Array.isArray(parsed.learnedStyles) ? parsed.learnedStyles : [],
            learnedRules: Array.isArray(parsed.learnedRules) ? parsed.learnedRules : [],
            viralBenchmarks: Array.isArray(parsed.viralBenchmarks) ? parsed.viralBenchmarks : [],
        };
    } catch (_) {
        return empty;
    }
}

function saveAiDirectorMemory(mem) {
    const fp = _getAiDirectorMemoryFilePath();
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    const next = {
        version: 1,
        updatedAt: new Date().toISOString(),
        learnedStyles: Array.isArray(mem?.learnedStyles) ? mem.learnedStyles.slice(0, 120) : [],
        learnedRules: Array.isArray(mem?.learnedRules) ? mem.learnedRules.slice(0, 80) : [],
        viralBenchmarks: Array.isArray(mem?.viralBenchmarks) ? mem.viralBenchmarks.slice(0, 100) : [],
    };
    const tmp = `${fp}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8');
    fs.renameSync(tmp, fp);
    return next;
}

/**
 * Extract a clean reusable StyleRecipe from any live task or imitated recipe and permanently train it into AI memory.
 */
function trainAiDirectorStyle({ name, task = null, recipe = null, visualNotes = '', source = 'user_trained' } = {}) {
    const cleanName = String(name || recipe?.name || '').trim() || `⭐ AI学习样式_${new Date().toISOString().slice(5, 16).replace('T', '_')}`;
    const mem = loadAiDirectorMemory();
    let entry = null;

    if (recipe && typeof recipe === 'object') {
        entry = {
            ...JSON.parse(JSON.stringify(recipe)),
            id: recipe.id && String(recipe.id).startsWith('learned_') ? recipe.id : `learned_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
            name: cleanName,
            family: recipe.family || 'prayer_board_scroll',
            familyLabel: recipe.familyLabel || '🧠 AI训练样式',
            suitableBrightness: recipe.suitableBrightness || 'bright_safe',
            isLearned: true,
            source,
            visualNotes: String(visualNotes || recipe.visualNotes || '').trim(),
            createdAt: new Date().toISOString(),
        };
    } else if (task && typeof task === 'object') {
        const sc = Array.isArray(task.overlays) ? task.overlays.find(o => o && o.type === 'scroll') : null;
        if (sc) {
            const scrollOverrides = {};
            const keepKeys = [
                'x', 'y', 'w', 'h', 'scroll_from_y', 'font_family', 'fontsize', 'font_weight', 'bold', 'italic',
                'color', 'text_width', 'line_spacing', 'scroll_uppercase', 'use_stroke', 'stroke_color', 'stroke_width',
                'use_shadow', 'shadow_color', 'shadow_blur', 'shadow_opacity', 'shadow_offset_x', 'shadow_offset_y',
                'bg_enabled', 'bg_shape', 'bg_color', 'bg_opacity', 'bg_radius', 'bg_bookmark_enabled', 'bg_bookmark_color',
                'bg_top_mascot', 'feather_mode', 'feather_top', 'feather_bottom',
                'scroll_body_bg_enabled', 'scroll_body_bg_style', 'scroll_body_bg_mode', 'scroll_body_bg_color',
                'scroll_body_bg_opacity', 'scroll_body_bg_radius', 'scroll_body_bg_pad_h', 'scroll_body_bg_pad_top', 'scroll_body_bg_pad_bottom',
                'scroll_fixed_display', 'scroll_auto_fit_text', 'scroll_min_fontsize', 'scroll_focus_flow_enabled',
                'scroll_typewriter_enabled', 'scroll_tw_speech_sync', 'scroll_tw_active_highlight', 'scroll_tw_active_color',
                'scroll_tw_active_box_enabled', 'scroll_tw_active_box_color', 'scroll_tw_active_box_opacity',
                'scroll_ae_mode', 'scroll_ae_particle_mode', 'scroll_ae_ribbon_color', 'auto_color_rules', 'title_color',
            ];
            for (const k of keepKeys) {
                if (sc[k] !== undefined) scrollOverrides[k] = JSON.parse(JSON.stringify(sc[k]));
            }
            const hasBacking = Boolean(sc.bg_enabled || sc.scroll_body_bg_enabled || (sc.use_stroke && Number(sc.stroke_width) >= 4.5));
            entry = {
                id: `learned_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
                name: cleanName,
                family: sc.scroll_fixed_display ? 'fixed_quote_card' : (sc.scroll_ae_mode && sc.scroll_ae_mode !== 'none' ? 'ae_cinematic_scroll' : 'prayer_board_scroll'),
                familyLabel: '🧠 AI训练样式',
                suitableBrightness: hasBacking ? 'bright_safe' : 'dark_or_medium',
                isFixedQuote: Boolean(sc.scroll_fixed_display),
                usePrayerTitle: Boolean(sc.scroll_title),
                scrollOverrides,
                isLearned: true,
                source,
                visualNotes: String(visualNotes || task._aiDirectorMeta?.recipeName || '').trim(),
                createdAt: new Date().toISOString(),
            };
        } else if (task.subtitleStyle) {
            const st = JSON.parse(JSON.stringify(task.subtitleStyle));
            const hasBacking = Boolean(st.use_box || (st.use_stroke && Number(st.border_width) >= 5));
            entry = {
                id: `learned_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
                name: cleanName,
                family: 'kinetic_t_subtitle',
                familyLabel: '🧠 AI训练样式',
                suitableBrightness: hasBacking ? 'bright_safe' : 'dark_or_medium',
                subtitlePresetKey: task._subtitlePreset || '黄字黑边 (经典)',
                subtitleOverrides: st,
                isLearned: true,
                source,
                visualNotes: String(visualNotes || '').trim(),
                createdAt: new Date().toISOString(),
            };
        }
    }

    if (!entry) throw new Error('未能提取可学习的样式参数');

    const existingIdx = mem.learnedStyles.findIndex(s => s.name === cleanName);
    if (existingIdx >= 0) mem.learnedStyles[existingIdx] = entry;
    else mem.learnedStyles.unshift(entry);

    const saved = saveAiDirectorMemory(mem);
    return { ok: true, learnedStyle: entry, memory: saved };
}

function trainAiDirectorRule(ruleText, category = 'general') {
    const clean = String(ruleText || '').trim();
    if (!clean) throw new Error('规则内容不能为空');
    const mem = loadAiDirectorMemory();
    const dup = mem.learnedRules.find(r => r.rule === clean);
    if (dup) return { ok: true, learnedRule: dup, memory: mem };
    const item = {
        id: `rule_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
        rule: clean,
        category: String(category || 'general'),
        createdAt: new Date().toISOString(),
    };
    mem.learnedRules.unshift(item);
    const saved = saveAiDirectorMemory(mem);
    return { ok: true, learnedRule: item, memory: saved };
}

function trainAiDirectorViralBenchmark({ title = '', body = '', recipeId = '', note = '' } = {}) {
    const cleanBody = String(body || '').trim();
    if (!cleanBody) throw new Error('爆款样本正文不能为空');
    const mem = loadAiDirectorMemory();
    const item = {
        id: `viral_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
        title: String(title || '').trim(),
        body: cleanBody,
        recipeId: String(recipeId || '').trim(),
        note: String(note || '爆款标注样本').trim(),
        createdAt: new Date().toISOString(),
    };
    mem.viralBenchmarks.unshift(item);
    const saved = saveAiDirectorMemory(mem);
    return { ok: true, benchmark: item, memory: saved };
}

function deleteAiDirectorMemoryItem({ kind, id } = {}) {
    const mem = loadAiDirectorMemory();
    if (kind === 'style') mem.learnedStyles = mem.learnedStyles.filter(x => x.id !== id);
    else if (kind === 'rule') mem.learnedRules = mem.learnedRules.filter(x => x.id !== id);
    else if (kind === 'viral') mem.viralBenchmarks = mem.viralBenchmarks.filter(x => x.id !== id);
    const saved = saveAiDirectorMemory(mem);
    return { ok: true, memory: saved };
}

function exportAiDirectorKnowledgePack() {
    const mem = loadAiDirectorMemory();
    return {
        kind: 'videokit_ai_director_knowledge_pack',
        schemaVersion: 1,
        exportedAt: new Date().toISOString(),
        learnedStyles: mem.learnedStyles,
        learnedRules: mem.learnedRules,
        viralBenchmarks: mem.viralBenchmarks,
    };
}

function importAiDirectorKnowledgePack(packObj, merge = true) {
    const data = typeof packObj === 'string' ? JSON.parse(packObj) : packObj;
    if (!data || typeof data !== 'object') throw new Error('无效的 AI 训练知识包 JSON');
    const cur = merge ? loadAiDirectorMemory() : { version: 1, learnedStyles: [], learnedRules: [], viralBenchmarks: [] };

    const addUniqueBy = (targetArr, incomingArr, keyFn) => {
        const seen = new Set(targetArr.map(keyFn));
        let added = 0;
        for (const item of (Array.isArray(incomingArr) ? incomingArr : [])) {
            if (!item || typeof item !== 'object') continue;
            const k = keyFn(item);
            if (!k || seen.has(k)) continue;
            seen.add(k);
            targetArr.push(item);
            added++;
        }
        return added;
    };

    const stylesAdded = addUniqueBy(cur.learnedStyles, data.learnedStyles, x => x.name || x.id);
    const rulesAdded = addUniqueBy(cur.learnedRules, data.learnedRules, x => x.rule);
    const viralsAdded = addUniqueBy(cur.viralBenchmarks, data.viralBenchmarks, x => x.body);
    const saved = saveAiDirectorMemory(cur);
    return { ok: true, stylesAdded, rulesAdded, viralsAdded, memory: saved };
}

// ============================================================================
// Audio Pack & Existing Project Source Ingestion
// ============================================================================

async function scanAudioPack(audioFolderPath, options = {}) {
    const dir = sanitizeInputPath(audioFolderPath, '音频文件夹');
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
        throw new Error(`音频文件夹不存在: ${dir}`);
    }
    const entries = fs.readdirSync(dir, { withFileTypes: true }).filter(e => e.isFile());
    const audioFiles = entries
        .filter(e => AUDIO_EXTS.has(path.extname(e.name).toLowerCase()))
        .map(e => path.join(dir, e.name))
        .sort(naturalCompare);

    if (audioFiles.length === 0) {
        throw new Error(`音频文件夹内未找到音频文件 (.mp3/.wav/.m4a): ${dir}`);
    }

    const srtByStem = new Map();
    const txtByStem = new Map();
    const srtList = [];
    const txtList = [];
    for (const e of entries) {
        const ext = path.extname(e.name).toLowerCase();
        const stem = path.parse(e.name).name.toLowerCase();
        const full = path.join(dir, e.name);
        if (ext === '.srt') { srtByStem.set(stem, full); srtList.push(full); }
        else if (ext === '.txt') { txtByStem.set(stem, full); txtList.push(full); }
    }
    srtList.sort(naturalCompare);
    txtList.sort(naturalCompare);

    const items = await runWithConcurrency(audioFiles, 4, async (audioPath, idx) => {
        const stem = path.parse(audioPath).name;
        const stemLower = stem.toLowerCase();
        let durationSec = 10;
        if (options.skipFfmpegVisual !== true) {
            try {
                const res = await ffmpegService.runCommand('ffprobe', [
                    '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', audioPath,
                ], { timeout: 10000 });
                const d = parseFloat(res.stdout);
                if (Number.isFinite(d) && d > 0) durationSec = Math.round(d * 100) / 100;
            } catch (_) {}
        }

        const matchedSrt = srtByStem.get(stemLower) || (srtList.length === audioFiles.length ? srtList[idx] : '');
        const matchedTxt = txtByStem.get(stemLower) || (txtList.length === audioFiles.length ? txtList[idx] : '');
        let srtText = '';
        let txtBody = '';
        if (matchedSrt && fs.existsSync(matchedSrt)) {
            try { srtText = fs.readFileSync(matchedSrt, 'utf8'); } catch (_) {}
        }
        if (matchedTxt && fs.existsSync(matchedTxt)) {
            try { txtBody = fs.readFileSync(matchedTxt, 'utf8').trim(); } catch (_) {}
        }

        const segments = parseSrtToWordTimedSegments(srtText, txtBody, durationSec);
        const derivedBody = txtBody
            || segments.map(s => s.text).join(' ').trim()
            || OFFLINE_PRAYER_LIBRARY[idx % OFFLINE_PRAYER_LIBRARY.length].body;

        return {
            index: idx,
            baseName: stem,
            audioPath,
            durationSec,
            srtText,
            segments,
            title: stem.replace(/[_-]+/g, ' ').toUpperCase().slice(0, 48),
            body: derivedBody,
            voiceLabel: `现成音频: ${path.basename(audioPath)}`,
            source: 'audio_folder',
        };
    });

    return {
        ok: true,
        folderPath: dir,
        count: items.length,
        items,
    };
}

function extractSourcePackFromProject({ projectJsonPath = '', liveProjectId = '', workspaceTasks = null } = {}) {
    let rawTasks = [];
    let sourceLabel = '现有工程';

    if (Array.isArray(workspaceTasks) && workspaceTasks.length > 0) {
        rawTasks = workspaceTasks;
        sourceLabel = '当前工作区标签';
    } else if (liveProjectId) {
        const proj = templateService.getLiveProject(liveProjectId);
        rawTasks = proj?.projectData?.tasks || proj?.projectData?.tabs?.[0]?.tasks || [];
        sourceLabel = proj?.name || liveProjectId;
    } else if (projectJsonPath) {
        const abs = sanitizeInputPath(projectJsonPath, '工程 JSON 文件');
        const parsed = JSON.parse(fs.readFileSync(abs, 'utf8'));
        rawTasks = Array.isArray(parsed?.tasks) && parsed.tasks.length > 0
            ? parsed.tasks
            : (Array.isArray(parsed?.tabs?.[0]?.tasks) ? parsed.tabs[0].tasks : []);
        sourceLabel = path.parse(abs).name;
    }

    if (!rawTasks.length) {
        throw new Error('所选工程中没有可用的任务（请确认包含音频或文案）');
    }

    const items = rawTasks.map((t, idx) => {
        const sc = Array.isArray(t?.overlays) ? t.overlays.find(o => o && o.type === 'scroll') : null;
        const segText = Array.isArray(t?.segments) ? t.segments.map(s => s.text).join(' ').trim() : '';
        const body = String(t?.ttsText || t?.aiScript || sc?.content || segText || '').trim()
            || OFFLINE_PRAYER_LIBRARY[idx % OFFLINE_PRAYER_LIBRARY.length].body;
        const title = String(t?._aiDirectorMeta?.prayerTitle || sc?.scroll_title || t?.baseName || `PRAYER #${idx + 1}`).trim();
        const durationSec = Number(t?.voiceDuration || t?.noVoiceDurationSec || 10);
        return {
            index: idx,
            baseName: String(t?.baseName || `task_${String(idx + 1).padStart(2, '0')}`).trim(),
            audioPath: String(t?.audioPath || '').trim(),
            durationSec,
            segments: Array.isArray(t?.segments) && t.segments.length > 0
                ? JSON.parse(JSON.stringify(t.segments))
                : parseSrtToWordTimedSegments('', body, durationSec),
            title,
            body,
            voiceLabel: t?.audioPath ? `沿用工程音频: ${path.basename(t.audioPath)}` : '沿用工程无声定长',
            source: 'existing_project',
        };
    });

    return { ok: true, sourceLabel, count: items.length, items };
}

// ============================================================================
// Smart Multi-Set Matrix Production ("要几套给几套 · 每套不足自动循环补齐")
// ============================================================================

async function _resolvePerSetMaterialBuckets(options, setCount, videosPerSet) {
    const explicitFolders = Array.isArray(options.setMaterialFolders)
        ? options.setMaterialFolders.map(s => String(s || '').trim()).filter(Boolean)
        : [];
    const probeOpts = {
        includeThumbnail: options.includeThumbnail !== false,
        skipFfmpegVisual: options.skipFfmpegVisual === true,
        aspectRatio: options.aspectRatio,
        targetWidth: options.targetWidth,
        targetHeight: options.targetHeight,
    };

    const expandBucketWithSmartLoop = async (rawFileList, bucketName, targetCount) => {
        const uniqueFiles = rawFileList.filter(Boolean);
        if (uniqueFiles.length === 0) throw new Error(`素材组「${bucketName}」为空`);
        const profMap = new Map();
        await runWithConcurrency(uniqueFiles, 4, async (fp) => {
            profMap.set(fp, await probeMaterialVisualProfile(fp, probeOpts));
        });

        const materials = [];
        let loopedFillCount = 0;
        for (let i = 0; i < targetCount; i++) {
            // If looping, offset second cycle slightly when uniqueFiles.length > 1 to avoid same-clip neighbor collisions
            const srcIdx = i % uniqueFiles.length;
            const fp = uniqueFiles[srcIdx];
            const isLooped = i >= uniqueFiles.length;
            if (isLooped) loopedFillCount++;
            const prof = profMap.get(fp) || {};
            materials.push({
                index: i,
                slotNumber: i + 1,
                unitName: path.parse(fp).name,
                kind: 'single_file',
                primaryPath: fp,
                poolPaths: [fp],
                clipCount: 1,
                reusedMaterial: isLooped,
                loopCycle: Math.floor(i / uniqueFiles.length) + 1,
                ...prof,
            });
        }
        return {
            bucketName,
            uniqueCount: uniqueFiles.length,
            targetCount,
            loopedFillCount,
            summary: loopedFillCount > 0
                ? `原始 ${uniqueFiles.length} 个素材 ➔ 🔁 已智能循环补齐 ${loopedFillCount} 条（共 ${targetCount} 条）`
                : `${uniqueFiles.length} 个素材 100% 独立不重复`,
            materials,
        };
    };

    // Case 1: Explicit list of per-set folders (`[folderSet1, folderSet2, ...]`)
    if (explicitFolders.length > 0) {
        const buckets = [];
        for (let s = 0; s < setCount; s++) {
            const folder = sanitizeInputPath(explicitFolders[s % explicitFolders.length], `第${s + 1}套素材目录`);
            const files = fs.readdirSync(folder)
                .map(f => path.join(folder, f))
                .filter(fp => { try { return fs.statSync(fp).isFile() && isMediaFile(fp); } catch (_) { return false; } })
                .sort(naturalCompare);
            buckets.push(await expandBucketWithSmartLoop(files, path.basename(folder), videosPerSet));
        }
        return buckets;
    }

    // Case 2: Single root `folderPath` -> auto-detect whether it contains per-set subfolders (e.g. 第1套_20个, 第2套_10个) OR flat video list!
    if (options.folderPath) {
        const rootDir = sanitizeInputPath(options.folderPath, '素材总目录');
        if (!fs.existsSync(rootDir) || !fs.statSync(rootDir).isDirectory()) {
            throw new Error(`素材目录不存在: ${rootDir}`);
        }
        const entries = fs.readdirSync(rootDir, { withFileTypes: true });
        const subDirs = entries
            .filter(e => e.isDirectory() && !e.name.startsWith('.'))
            .map(e => path.join(rootDir, e.name))
            .sort(naturalCompare);

        const nonEmptySubFolders = [];
        for (const sd of subDirs) {
            const files = fs.readdirSync(sd)
                .map(f => path.join(sd, f))
                .filter(fp => { try { return fs.statSync(fp).isFile() && isMediaFile(fp); } catch (_) { return false; } })
                .sort(naturalCompare);
            if (files.length > 0) nonEmptySubFolders.push({ dir: sd, name: path.basename(sd), files });
        }

        // Auto-detect Per-Set Subfolder layout: e.g. Set1 folder has 20 videos, Set2 folder has 10 videos!
        if (nonEmptySubFolders.length >= 2 && (setCount >= 2 || nonEmptySubFolders.some(f => f.files.length >= 4))) {
            const buckets = [];
            for (let s = 0; s < setCount; s++) {
                const sub = nonEmptySubFolders[s % nonEmptySubFolders.length];
                buckets.push(await expandBucketWithSmartLoop(sub.files, sub.name, videosPerSet));
            }
            return buckets;
        }

        // Otherwise flat files in rootDir (or 1 subfolder): slice sequentially per set, auto-looping any short slice!
        const flatFiles = entries
            .filter(e => e.isFile() && isMediaFile(e.name))
            .map(e => path.join(rootDir, e.name))
            .sort(naturalCompare);
        const allFlat = flatFiles.length > 0 ? flatFiles : (nonEmptySubFolders[0]?.files || []);
        if (allFlat.length === 0) throw new Error(`目录内未找到可用视频/图片素材: ${rootDir}`);

        const buckets = [];
        for (let s = 0; s < setCount; s++) {
            const start = s * videosPerSet;
            let slice = allFlat.slice(start, start + videosPerSet);
            if (slice.length === 0) {
                // Beyond total pool -> stagger start offset so this set doesn't mirror Set 1 identically
                const offset = (s * Math.max(1, Math.floor(allFlat.length / Math.max(2, setCount)))) % allFlat.length;
                slice = [...allFlat.slice(offset), ...allFlat.slice(0, offset)].slice(0, videosPerSet);
            }
            buckets.push(await expandBucketWithSmartLoop(slice, `${path.basename(rootDir)}_组${s + 1}`, videosPerSet));
        }
        return buckets;
    }

    // Case 3: Explicit mediaPaths list
    if (Array.isArray(options.mediaPaths) && options.mediaPaths.length > 0) {
        const cleanPaths = options.mediaPaths.map(p => sanitizeInputPath(p, '素材')).filter(p => fs.existsSync(p) && isMediaFile(p));
        const buckets = [];
        for (let s = 0; s < setCount; s++) {
            const start = s * videosPerSet;
            let slice = cleanPaths.slice(start, start + videosPerSet);
            if (slice.length === 0) slice = cleanPaths;
            buckets.push(await expandBucketWithSmartLoop(slice, `已选素材_组${s + 1}`, videosPerSet));
        }
        return buckets;
    }

    throw new Error('请至少提供一个素材文件夹或素材文件列表');
}

/**
 * Apply any StyleRecipe cleanly to an existing task while preserving its video, audio, segments, and prayer text.
 */
function applyRecipeToTaskPreservingContent(task, recipe, options = {}) {
    const meta = task._aiDirectorMeta || {};
    const rebuilt = buildTaskFromRecipe({
        index: Math.max(0, (Number(meta.slotNumber) || 1) - 1),
        material: {
            unitName: task.baseName || 'prayer',
            primaryPath: task.videoPath || task.bgPath,
            poolPaths: Array.isArray(task.bgClipPool) && task.bgClipPool.length > 0
                ? task.bgClipPool.map(c => c.path || c).filter(Boolean)
                : [task.videoPath || task.bgPath],
            clipCount: meta.materialClipCount || 1,
            brightnessClass: meta.materialBrightness || 'medium',
            centerBoxLuma: meta.materialCenterLuma ?? 110,
            duration: meta.materialDuration ?? 0,
            thumbDataUrl: meta.thumbDataUrl || '',
        },
        prayer: {
            title: meta.prayerTitle || 'BLESSING & PRAYER',
            body: task.ttsText || '',
            source: meta.prayerSource || 'preserved',
        },
        recipe,
        voiceEntry: task.ttsVoiceId ? { id: task.ttsVoiceId, label: meta.voiceLabel || task.ttsVoiceId } : (task.audioPath ? { id: '', label: meta.voiceLabel || path.basename(task.audioPath) } : null),
        audioPath: task.audioPath || '',
        audioDurationSec: task.voiceDuration || 0,
        srtText: '',
        noVoiceDurationSec: task.noVoiceDurationSec || 10,
        aspectRatio: options.aspectRatio || task.aspectRatio || meta.aspectRatio || '9:16',
        targetWidth: options.targetWidth || task.targetWidth || meta.targetWidth || 0,
        targetHeight: options.targetHeight || task.targetHeight || meta.targetHeight || 0,
    });
    if (Array.isArray(task.segments) && task.segments.length > 0) {
        rebuilt.segments = JSON.parse(JSON.stringify(task.segments));
    }
    rebuilt.id = task.id || rebuilt.id;
    rebuilt.selected = task.selected !== false;
    rebuilt._aiDirectorMeta = {
        ...rebuilt._aiDirectorMeta,
        setIndex: meta.setIndex,
        setNumber: meta.setNumber,
        setName: meta.setName,
        reusedMaterial: meta.reusedMaterial,
        loopCycle: meta.loopCycle,
    };
    return rebuilt;
}

/**
 * Multi-Set Smart Production Engine:
 * Produces `setCount` independent sets × `videosPerSet` videos each.
 * Supports ready audio packs (`audioFolderPath`), existing projects (`sourceTasks` / `sourceProjectPath` / `sourceLiveProjectId`),
 * or AI-written fresh/sequel prayers, with automatic per-set material loop-filling when any set has fewer clips!
 */
async function createMultiSetBatch(options = {}) {
    const setCount = Math.max(1, Math.min(20, Number(options.setCount) || 2));
    const videosPerSet = Math.max(1, Math.min(100, Number(options.videosPerSet || options.count) || 20));
    const setStyleMode = String(options.setStyleMode || 'per_set_distinct').trim(); // 'per_set_distinct' | 'every_video_distinct'
    const aspectSpec = resolveAspectRatioSpec(options.aspectRatio, options.targetWidth, options.targetHeight);

    // 1. Resolve Per-Set Material Buckets (with automatic independent loop fill!)
    const materialBuckets = await _resolvePerSetMaterialBuckets({
        ...options,
        aspectRatio: aspectSpec.key,
        targetWidth: aspectSpec.width,
        targetHeight: aspectSpec.height,
    }, setCount, videosPerSet);

    // 2. Resolve Content Source (Audio Folder OR Existing Project OR AI Fresh/Sequel)
    let readySourceItems = null;
    let sourceKind = 'ai_generated';
    if (options.audioFolderPath) {
        const audioPack = await scanAudioPack(options.audioFolderPath, { skipFfmpegVisual: options.skipFfmpegVisual === true });
        readySourceItems = audioPack.items;
        sourceKind = 'audio_folder';
    } else if (options.sourceProjectPath || options.sourceLiveProjectId || (Array.isArray(options.sourceTasks) && options.sourceTasks.length > 0)) {
        const projPack = extractSourcePackFromProject({
            projectJsonPath: options.sourceProjectPath,
            liveProjectId: options.sourceLiveProjectId,
            workspaceTasks: options.sourceTasks,
        });
        readySourceItems = projPack.items;
        sourceKind = 'existing_project';
    }

    // 3. Pick distinct Set-Level Style Recipes across the N sets
    const allRecipes = getAllAvailableStyleRecipes();
    const requestedFamily = String(options.layoutFamily || 'mixed').trim() || 'mixed';
    const overrideRecipe = options.overrideRecipe && typeof options.overrideRecipe === 'object' ? options.overrideRecipe : null;

    const setLevelRecipes = pickStyleRecipesForMaterials(
        materialBuckets.map(b => b.materials[0] || { brightnessClass: 'medium' }),
        { layoutFamily: requestedFamily, templateIds: options.templateIds || [] }
    );

    const sets = [];
    const allTasks = [];

    for (let s = 0; s < setCount; s++) {
        const bucket = materialBuckets[s];
        const setNumber = s + 1;
        const setName = `第${setNumber}套 · ${bucket.bucketName}`;
        const setRecipe = overrideRecipe || setLevelRecipes[s] || allRecipes[s % allRecipes.length];

        let perVideoRecipes;
        if (setStyleMode === 'every_video_distinct' && !overrideRecipe) {
            perVideoRecipes = pickStyleRecipesForMaterials(bucket.materials, { layoutFamily: requestedFamily, templateIds: options.templateIds || [] });
        } else {
            perVideoRecipes = bucket.materials.map(() => setRecipe);
        }

        let setTasks = [];
        if (readySourceItems && readySourceItems.length > 0) {
            setTasks = bucket.materials.map((mat, idx) => {
                const src = readySourceItems[idx % readySourceItems.length];
                const t = buildTaskFromRecipe({
                    index: idx,
                    material: mat,
                    prayer: { title: src.title, body: src.body, source: src.source },
                    recipe: perVideoRecipes[idx],
                    voiceEntry: { id: '', label: src.voiceLabel },
                    audioPath: src.audioPath,
                    audioDurationSec: src.durationSec,
                    srtText: src.srtText || '',
                    noVoiceDurationSec: Number(options.noVoiceDurationSec) || 10,
                    aspectRatio: aspectSpec.key,
                    targetWidth: aspectSpec.width,
                    targetHeight: aspectSpec.height,
                });
                if (Array.isArray(src.segments) && src.segments.length > 0) {
                    t.segments = JSON.parse(JSON.stringify(src.segments));
                }
                t.baseName = `S${setNumber}_${String(idx + 1).padStart(2, '0')}_${src.baseName.replace(/[^\w\u4e00-\u9fa5-]+/g, '_').slice(0, 26)}`;
                t.exportName = t.baseName;
                t.fileName = `${t.baseName}.mp4`;
                t._aiDirectorMeta = {
                    ...t._aiDirectorMeta,
                    setIndex: s,
                    setNumber,
                    setName,
                    reusedMaterial: Boolean(mat.reusedMaterial),
                    loopCycle: mat.loopCycle || 1,
                };
                return t;
            });
        } else {
            // AI-generated prayers (or offline distinct matrix) for this set
            const prayers = await generatePrayersForMaterials(bucket.materials, {
                mode: options.mode || 'fresh',
                theme: options.theme || '',
                seedText: options.seedText || '',
                seedTitle: options.seedTitle || '',
                useAiCopy: options.useAiCopy !== false,
                geminiModel: options.geminiModel,
                isShortQuote: perVideoRecipes.every(r => r.isFixedQuote),
            });

            let voiceResults = prayers.map(() => ({ audioPath: '', durationSec: 0, srt: '', voiceEntry: null }));
            const vp = String(options.voiceProvider || 'edge').toLowerCase().trim();
            if (vp !== 'none' && vp !== 'unvoiced') {
                try {
                    voiceResults = await synthesizeBatchVoices(prayers, {
                        voiceProvider: vp,
                        voiceIds: options.voiceIds,
                        speechRate: options.speechRate || '-4%',
                    });
                } catch (_) {}
            }

            setTasks = bucket.materials.map((mat, idx) => {
                const t = buildTaskFromRecipe({
                    index: idx,
                    material: mat,
                    prayer: prayers[idx],
                    recipe: perVideoRecipes[idx],
                    voiceEntry: voiceResults[idx]?.voiceEntry || null,
                    audioPath: voiceResults[idx]?.audioPath || '',
                    audioDurationSec: voiceResults[idx]?.durationSec || 0,
                    srtText: voiceResults[idx]?.srt || '',
                    noVoiceDurationSec: Number(options.noVoiceDurationSec) || 10,
                    aspectRatio: aspectSpec.key,
                    targetWidth: aspectSpec.width,
                    targetHeight: aspectSpec.height,
                });
                t.baseName = `S${setNumber}_${t.baseName}`;
                t.exportName = t.baseName;
                t.fileName = `${t.baseName}.mp4`;
                t._aiDirectorMeta = {
                    ...t._aiDirectorMeta,
                    setIndex: s,
                    setNumber,
                    setName,
                    reusedMaterial: Boolean(mat.reusedMaterial),
                    loopCycle: mat.loopCycle || 1,
                };
                return t;
            });
        }

        const setQa = inspectAndHealBatchTasks(setTasks);
        sets.push({
            setIndex: s,
            setNumber,
            setName,
            aspectRatio: aspectSpec.key,
            targetWidth: aspectSpec.width,
            targetHeight: aspectSpec.height,
            recipeId: setRecipe.id,
            recipeName: setStyleMode === 'every_video_distinct' ? '组内条条不重样' : setRecipe.name,
            styleMode: setStyleMode,
            materialStats: {
                bucketName: bucket.bucketName,
                uniqueCount: bucket.uniqueCount,
                targetCount: bucket.targetCount,
                loopedFillCount: bucket.loopedFillCount,
                summary: bucket.summary,
            },
            qaSummary: setQa,
            tasks: setTasks,
        });
        allTasks.push(...setTasks);
    }

    const totalPassed = sets.reduce((sum, st) => sum + (st.qaSummary?.passed || 0), 0);
    const totalAutoFixed = sets.reduce((sum, st) => sum + (st.qaSummary?.autoFixed || 0), 0);
    const avgScore = sets.length > 0
        ? Math.round(sets.reduce((sum, st) => sum + (st.qaSummary?.avgScore || 100), 0) / sets.length)
        : 100;
    const qaSummary = {
        total: allTasks.length,
        passed: totalPassed,
        autoFixed: totalAutoFixed,
        warnings: Math.max(0, allTasks.length - totalPassed),
        avgScore,
    };

    let savedProject = null;
    if (options.saveToLiveProjects) {
        savedProject = saveMultiSetToLiveProjects(
            options.projectName || `✨AI多套_${aspectSpec.key.replace(':', 'x')}_${setCount}套x${videosPerSet}条_${new Date().toISOString().slice(5, 16).replace('T', '_')}`,
            sets,
            {
                source: options.source || 'ai_director_multiset',
                voiceProvider: options.voiceProvider || '',
                aspectRatio: aspectSpec.key,
                targetWidth: aspectSpec.width,
                targetHeight: aspectSpec.height,
                qaSummary,
            }
        );
    }

    return {
        ok: true,
        sourceKind,
        aspectRatio: aspectSpec.key,
        targetWidth: aspectSpec.width,
        targetHeight: aspectSpec.height,
        setCount,
        videosPerSet,
        setStyleMode,
        totalTasks: allTasks.length,
        qaSummary,
        savedProject,
        sets,
        tasks: sets[0]?.tasks || [],
    };
}

function saveMultiSetToLiveProjects(projectName, sets = [], extraMeta = {}) {
    const cleanName = String(projectName || '').trim() || `AI多套工程_${new Date().toISOString().slice(5, 16).replace('T', '_')}`;
    const foldersState = templateService.readLiveProjectFolders();
    let handoffFolder = (foldersState.folders || []).find(f => f && f.name === AI_HANDOFF_FOLDER_NAME && !f.parentId);
    if (!handoffFolder) {
        const created = templateService.createLiveProjectFolder(AI_HANDOFF_FOLDER_NAME, '');
        handoffFolder = created?.folder || created;
    }

    const tabs = [];
    const flatTasks = [];
    sets.forEach((st, idx) => {
        const tabId = `tab_aidir_s${idx + 1}_${Date.now().toString(36)}`;
        const scope = st.styleMode === 'every_video_distinct' ? 'task' : 'folder';
        const cleaned = JSON.parse(JSON.stringify(st.tasks || [])).map(t => {
            if (t._aiDirectorMeta?.thumbDataUrl) delete t._aiDirectorMeta.thumbDataUrl;
            t._batchTabId = tabId;
            return t;
        });
        const tabAspect = resolveAspectRatioSpec(
            st.aspectRatio || extraMeta.aspectRatio || cleaned[0]?.aspectRatio,
            st.targetWidth || extraMeta.targetWidth || cleaned[0]?.targetWidth,
            st.targetHeight || extraMeta.targetHeight || cleaned[0]?.targetHeight
        );
        const tabWms = buildAiDeploymentWatermarks({
            voiceProvider: extraMeta.voiceProvider || '',
            tasks: cleaned,
        });
        tabs.push({
            id: tabId,
            name: st.setName || `第${idx + 1}套`,
            subtitleStyleScopeVersion: 2,
            subtitleStyleScope: scope,
            subtitleStyleApplyAll: false,
            targetWidth: tabAspect.width,
            targetHeight: tabAspect.height,
            watermarks: tabWms,
            tasks: cleaned,
        });
        flatTasks.push(...cleaned);
    });

    const firstTabAspect = resolveAspectRatioSpec(
        extraMeta.aspectRatio || tabs[0]?.aspectRatio,
        extraMeta.targetWidth || tabs[0]?.targetWidth,
        extraMeta.targetHeight || tabs[0]?.targetHeight
    );
    const projectWms = buildAiDeploymentWatermarks({
        voiceProvider: extraMeta.voiceProvider || '',
        tasks: flatTasks,
    });
    const saved = templateService.saveLiveProject({
        name: cleanName,
        description: `🤖 AI多套批产 (${firstTabAspect.key}) · ${sets.length}套共${flatTasks.length}条 · 质检均分 ${extraMeta.qaSummary?.avgScore ?? 100}`,
        thumbnail: sets[0]?.tasks?.[0]?._aiDirectorMeta?.thumbDataUrl || '',
        tags: ['AI多套批产', `${sets.length}套`, firstTabAspect.key],
        projectData: {
            version: '2.0.0',
            subtitleStyleScopeVersion: 2,
            subtitleStyleScope: 'folder',
            watermarks: projectWms,
            uiState: {
                targetWidth: firstTabAspect.width,
                targetHeight: firstTabAspect.height,
            },
            aiDirectorMeta: {
                createdAt: new Date().toISOString(),
                source: extraMeta.source || 'ai_director_multiset',
                aspectRatio: firstTabAspect.key,
                targetWidth: firstTabAspect.width,
                targetHeight: firstTabAspect.height,
                setCount: sets.length,
                qaSummary: extraMeta.qaSummary || null,
            },
            tabs,
            tasks: flatTasks,
        },
        folderId: handoffFolder.id,
    });

    return {
        liveProjectId: saved.id,
        projectName: cleanName,
        folderId: handoffFolder.id,
        folderName: AI_HANDOFF_FOLDER_NAME,
        setCount: sets.length,
        taskCount: flatTasks.length,
    };
}

// ============================================================================
// Reference Screenshot Visual Reverse-Engineering & Parameter Imitation
// ============================================================================

function _clampHex(val, fallback) {
    const s = String(val || '').trim();
    if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toUpperCase();
    if (/^#[0-9a-fA-F]{3}$/.test(s)) {
        return ('#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]).toUpperCase();
    }
    return fallback;
}

function _rgbToHex(r, g, b) {
    const to2 = v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
    return `#${to2(r)}${to2(g)}${to2(b)}`.toUpperCase();
}

/**
 * Compile a structured visual imitation profile (from Gemini Vision OR local pixel analysis)
 * into a genuine VideoKit StyleRecipe with exact safe parameters.
 */
function compileImitatedStyleRecipe(spec = {}) {
    const layoutMode = String(spec.layoutMode || 'scroll').toLowerCase();
    const backingMode = String(spec.backingMode || 'full_card').toLowerCase();
    const fontFamily = String(spec.fontFamily || 'Montserrat').trim() || 'Montserrat';
    const fontSize = Math.max(26, Math.min(96, Number(spec.fontSize) || (layoutMode === 'kinetic_t_subtitle' ? 72 : 48)));
    const textColor = _clampHex(spec.textColor, '#FFFFFF');
    const highlightColor = _clampHex(spec.highlightColor, '#FDE047');
    const strokeColor = _clampHex(spec.strokeColor, '#000000');
    const strokeWidth = Math.max(0, Math.min(12, Number(spec.strokeWidth ?? 3)));
    const boardColor = _clampHex(spec.boardColor, '#0F172A');
    const boardOpacity = Math.max(25, Math.min(100, Number(spec.boardOpacity ?? 90)));
    const boardRadius = Math.max(0, Math.min(48, Number(spec.boardRadius ?? 24)));
    const yMap = { top: 260, center: 520, lower_mid: 840, bottom: 1060 };
    const boxY = yMap[String(spec.verticalPosition || 'lower_mid').toLowerCase()] ?? 820;
    const keywords = Array.isArray(spec.keywordHighlightWords) && spec.keywordHighlightWords.length > 0
        ? spec.keywordHighlightWords
        : ['God', 'Jesus', 'Lord', 'Amen', 'Peace', 'Bless'];

    const styleName = String(spec.styleName || '🎨 参考图模仿样式').trim();
    const id = `imitated_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;

    if (layoutMode === 'kinetic_t_subtitle') {
        const posYMap = { top: 0.25, center: 0.50, lower_mid: 0.64, bottom: 0.74 };
        const useBox = backingMode !== 'none';
        return {
            id,
            name: styleName,
            family: 'kinetic_t_subtitle',
            familyLabel: '🎨 参考图模仿(T字幕)',
            suitableBrightness: (useBox || strokeWidth >= 4.5) ? 'bright_safe' : 'dark_or_medium',
            subtitlePresetKey: '黄字黑边 (经典)',
            visualNotes: String(spec.analysisSummary || ''),
            subtitleOverrides: {
                font_family: fontFamily,
                fontsize: Math.max(42, Math.min(100, fontSize)),
                bold: spec.bold !== false,
                color_text: textColor,
                color_high: highlightColor,
                use_stroke: spec.useStroke !== false || strokeWidth > 0,
                color_outline: strokeColor,
                border_width: Math.max(2, strokeWidth || 5),
                use_box: useBox,
                color_bg: boardColor,
                opacity_bg: Math.round((boardOpacity / 100) * 255),
                box_radius: boardRadius,
                box_padding: 16,
                pos_y: posYMap[String(spec.verticalPosition || 'center').toLowerCase()] ?? 0.58,
            },
        };
    }

    const isFixedQuote = layoutMode === 'fixed_quote';
    const isInlinePill = backingMode === 'inline_pill';
    const isCardBoard = backingMode === 'full_card' || backingMode === 'feathered_card';
    const isFeathered = backingMode === 'feathered_card';

    const scrollOverrides = {
        x: 60,
        y: boxY,
        w: 960,
        h: isFixedQuote ? 800 : 1020,
        font_family: fontFamily,
        fontsize: fontSize,
        bold: spec.bold !== false,
        color: textColor,
        use_stroke: Boolean(spec.useStroke),
        stroke_color: strokeColor,
        stroke_width: spec.useStroke ? Math.max(1.5, strokeWidth || 3.5) : 0,
        use_shadow: Boolean(spec.useShadow),
        shadow_color: _clampHex(spec.shadowColor, '#000000'),
        shadow_blur: spec.useShadow ? Math.max(4, Number(spec.shadowBlur) || 12) : 0,
        scroll_fixed_display: isFixedQuote,
        scroll_auto_fit_text: isFixedQuote,
        scroll_min_fontsize: 26,
        bg_enabled: isCardBoard,
        bg_color: boardColor,
        bg_opacity: boardOpacity,
        bg_radius: boardRadius,
        bg_shape: spec.boardShape === 'cathedral_pointed' ? 'cathedral_pointed' : 'rect',
        bg_top_mascot: ['peace_dove_rose', 'sacred_candle_cross', 'golden_cross_halo'].includes(spec.topMascot) ? spec.topMascot : 'none',
        feather_top: isFeathered ? 72 : 0,
        feather_bottom: isFeathered ? 72 : 0,
        scroll_body_bg_enabled: isInlinePill,
        scroll_body_bg_mode: 'inline',
        scroll_body_bg_style: 'solid',
        scroll_body_bg_color: boardColor,
        scroll_body_bg_opacity: boardOpacity,
        scroll_body_bg_radius: Math.min(32, boardRadius),
        scroll_body_bg_pad_h: 24,
        scroll_body_bg_pad_top: 10,
        scroll_body_bg_pad_bottom: 10,
        scroll_ae_mode: ['ae_3d_drum_scroll', 'ae_spotlight_breathe', 'ae_holy_ribbon'].includes(spec.aeMode) ? spec.aeMode : 'none',
        scroll_ae_particle_mode: ['holy_gold_dust', 'festive_snow_sparks', 'warm_candle_embers'].includes(spec.particleMode) ? spec.particleMode : 'none',
        auto_color_rules: [
            { type: 'keyword', keywords, color: highlightColor, bold: true },
        ],
    };

    const hasBacking = isCardBoard || isInlinePill || (scrollOverrides.use_stroke && scrollOverrides.stroke_width >= 4.5);
    return {
        id,
        name: styleName,
        family: isFixedQuote ? 'fixed_quote_card' : (scrollOverrides.scroll_ae_mode !== 'none' ? 'ae_cinematic_scroll' : 'prayer_board_scroll'),
        familyLabel: '🎨 参考图模仿样式',
        suitableBrightness: hasBacking ? 'bright_safe' : 'dark_or_medium',
        isFixedQuote,
        usePrayerTitle: Boolean(spec.hasCardTitle),
        visualNotes: String(spec.analysisSummary || ''),
        scrollOverrides,
    };
}

/**
 * Analyze a reference screenshot (data URL or local file path) via Gemini Multimodal Vision
 * + local FFmpeg RGB palette sampling, and compile it into VideoKit parameters!
 */
async function imitateStyleFromScreenshot({ imageDataUrl = '', imagePath = '', instruction = '', useAiCopy = true, geminiModel = 'gemini-2.5-flash' } = {}) {
    let base64Body = '';
    let mimeType = 'image/jpeg';
    let tmpImageFile = '';
    let cleanupTmp = false;

    if (imageDataUrl && String(imageDataUrl).startsWith('data:image/')) {
        const m = String(imageDataUrl).match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
        if (!m) throw new Error('参考截图 Base64 格式无效');
        mimeType = m[1];
        base64Body = m[2];
        const ext = mimeType.includes('png') ? '.png' : (mimeType.includes('webp') ? '.webp' : '.jpg');
        tmpImageFile = path.join(settingsService.getSecureTmpDir('ai_director_ref'), `ref_${crypto.randomBytes(5).toString('hex')}${ext}`);
        fs.writeFileSync(tmpImageFile, Buffer.from(base64Body, 'base64'));
        cleanupTmp = true;
    } else if (imagePath) {
        const abs = sanitizeInputPath(imagePath, '参考截图');
        if (!fs.existsSync(abs)) throw new Error(`参考截图文件不存在: ${abs}`);
        const buf = fs.readFileSync(abs);
        base64Body = buf.toString('base64');
        const ext = path.extname(abs).toLowerCase();
        mimeType = ext === '.png' ? 'image/png' : (ext === '.webp' ? 'image/webp' : 'image/jpeg');
        tmpImageFile = abs;
    } else {
        throw new Error('请上传或粘贴一张参考效果图');
    }

    // 1. Local pixel sampling for real palette grounding (works offline too!)
    let sampledPalette = { avgLuma: 110, centerLuma: 120, centerHex: '#18181B', accentHex: '#FDE047' };
    try {
        const rawRgbPath = path.join(settingsService.getSecureTmpDir('ai_director_ref'), `ref_rgb_${crypto.randomBytes(4).toString('hex')}.raw`);
        try {
            await ffmpegService.runCommand('ffmpeg', [
                '-y', '-hide_banner', '-loglevel', 'error',
                '-i', tmpImageFile,
                '-frames:v', '1',
                '-vf', 'scale=32:32',
                '-f', 'rawvideo', '-pix_fmt', 'rgb24', rawRgbPath,
            ], { timeout: 10000 });
            if (fs.existsSync(rawRgbPath)) {
                const buf = fs.readFileSync(rawRgbPath);
                if (buf.length >= 32 * 32 * 3) {
                    let cR = 0, cG = 0, cB = 0, cN = 0, maxSat = -1, accR = 253, accG = 224, accB = 71;
                    for (let y = 12; y <= 27; y++) {
                        for (let x = 4; x <= 27; x++) {
                            const o = (y * 32 + x) * 3;
                            const r = buf[o], g = buf[o + 1], b = buf[o + 2];
                            cR += r; cG += g; cB += b; cN++;
                            const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
                            const sat = mx - mn;
                            if (sat > maxSat && mx > 90) { maxSat = sat; accR = r; accG = g; accB = b; }
                        }
                    }
                    const mr = cR / Math.max(1, cN), mg = cG / Math.max(1, cN), mb = cB / Math.max(1, cN);
                    sampledPalette = {
                        centerLuma: Math.round(0.299 * mr + 0.587 * mg + 0.114 * mb),
                        centerHex: _rgbToHex(mr, mg, mb),
                        accentHex: _rgbToHex(accR, accG, accB),
                    };
                }
            }
        } finally {
            try { if (fs.existsSync(rawRgbPath)) fs.unlinkSync(rawRgbPath); } catch (_) {}
        }
    } catch (_) {}

    if (cleanupTmp) {
        try { fs.unlinkSync(tmpImageFile); } catch (_) {}
    }

    // 2. Gemini Multimodal Vision Parameter Extraction
    let extractedSpec = null;
    let engineUsed = 'local_pixel_analyzer';
    let geminiKeys = [];
    try { if (useAiCopy !== false && _isCloudGeminiAllowed()) geminiKeys = settingsService.loadGeminiKeys(); } catch (_) {}

    if (geminiKeys.length > 0 && useAiCopy !== false) {
        try {
            const mem = loadAiDirectorMemory();
            const ruleContext = (mem.learnedRules || []).slice(0, 8).map(r => `- ${r.rule}`).join('\n');
            const visionPrompt = `You are a senior motion graphics & typography reverse-engineer for VideoKit (1080x1920 vertical Reels prayer editor).
Analyze this reference screenshot carefully and reverse-engineer its exact visual parameters so VideoKit can imitate it accurately!
User additional note: "${String(instruction || '').trim() || '尽量还原截图里的排版、字体风格、颜色、描边和底框质感'}"
${ruleContext ? `User long-term learned preferences:\n${ruleContext}` : ''}

Return ONLY valid JSON (no markdown fences) with these exact keys:
{
  "styleName": "Short Chinese name e.g. 🎨 模仿 · 白底圆角胶囊红字标重",
  "analysisSummary": "2-sentence Chinese explanation of what you detected in the screenshot (layout, font feel, colors, backing, position)",
  "layoutMode": "fixed_quote | scroll | kinetic_t_subtitle",
  "backingMode": "none | inline_pill | full_card | feathered_card",
  "fontFamily": "Montserrat | Playfair Display | Georgia | Arimo | Merriweather | Anton",
  "fontSize": 48,
  "bold": true,
  "textColor": "#FFFFFF",
  "highlightColor": "#FDE047",
  "useStroke": true,
  "strokeColor": "#000000",
  "strokeWidth": 4,
  "useShadow": true,
  "shadowColor": "#000000",
  "shadowBlur": 10,
  "boardColor": "#0F172A",
  "boardOpacity": 88,
  "boardRadius": 24,
  "boardShape": "rect | cathedral_pointed",
  "verticalPosition": "top | center | lower_mid | bottom",
  "hasCardTitle": false,
  "topMascot": "none | peace_dove_rose | sacred_candle_cross | golden_cross_halo",
  "aeMode": "none | ae_3d_drum_scroll | ae_spotlight_breathe | ae_holy_ribbon",
  "particleMode": "none | holy_gold_dust | festive_snow_sparks | warm_candle_embers",
  "keywordHighlightWords": ["God", "Jesus", "Lord", "Amen"]
}`;

            const resp = await geminiService.callWithRetry(geminiKeys, geminiModel, {
                contents: [{
                    role: 'user',
                    parts: [
                        { inlineData: { mimeType, data: base64Body } },
                        { text: visionPrompt },
                    ],
                }],
            }, 2);
            const rawTxt = String(resp?.text || '').trim();
            const m = rawTxt.match(/\{[\s\S]*\}/);
            if (m) {
                extractedSpec = JSON.parse(m[0]);
                engineUsed = 'gemini_vision';
            }
        } catch (err) {
            console.warn('[AIDirector.imitate] Gemini 视觉反推降级至本地像素分析:', err?.message || err);
        }
    }

    // 3. Offline Pixel + Hint Calibration Fallback
    if (!extractedSpec) {
        const hint = String(instruction || '');
        const isLightCenter = sampledPalette.centerLuma >= 155;
        const wantsTSub = /t字幕|逐词|卡拉ok/i.test(hint);
        const wantsInline = /胶囊|连体|小话|白底/.test(hint) || isLightCenter;
        const wantsAe = /ae|滚屏|电影/i.test(hint);
        extractedSpec = {
            styleName: wantsTSub
                ? '🎨 模仿 · 参考图高对比大字T字幕'
                : (isLightCenter ? '🎨 模仿 · 暖白圆角胶囊标重卡' : '🎨 模仿 · 深色护底质感祈祷卷轴'),
            analysisSummary: `本地像素采样分析：字幕区平均亮度 ${sampledPalette.centerLuma}（主色 ${sampledPalette.centerHex}，强调色 ${sampledPalette.accentHex}），已自动匹配高对比${isLightCenter ? '浅色圆角胶囊+深字' : '深色护底+亮字'}参数（填入 Gemini Key 可开启全细节视觉反推）。`,
            layoutMode: wantsTSub ? 'kinetic_t_subtitle' : (wantsInline ? 'fixed_quote' : 'scroll'),
            backingMode: wantsInline ? 'inline_pill' : 'feathered_card',
            fontFamily: /衬线|优雅|圣经/.test(hint) ? 'Playfair Display' : 'Montserrat',
            fontSize: wantsTSub ? 72 : 48,
            bold: true,
            textColor: isLightCenter ? '#111827' : '#FFFBEB',
            highlightColor: isLightCenter ? '#881337' : sampledPalette.accentHex,
            useStroke: !isLightCenter,
            strokeColor: '#000000',
            strokeWidth: isLightCenter ? 0 : 3.5,
            useShadow: !isLightCenter,
            boardColor: isLightCenter ? '#F9FAFB' : '#0F172A',
            boardOpacity: isLightCenter ? 95 : 86,
            boardRadius: 24,
            verticalPosition: 'lower_mid',
            aeMode: wantsAe ? 'ae_3d_drum_scroll' : 'none',
            particleMode: wantsAe ? 'holy_gold_dust' : 'none',
            topMascot: /白鸽/.test(hint) ? 'peace_dove_rose' : (/蜡烛|烛光/.test(hint) ? 'sacred_candle_cross' : 'none'),
        };
    }

    const imitatedRecipe = compileImitatedStyleRecipe(extractedSpec);
    return {
        ok: true,
        engineUsed,
        analysisSummary: extractedSpec.analysisSummary || '',
        extractedSpec,
        imitatedRecipe,
    };
}

// ============================================================================
// Upgraded Multi-Turn Chat with Multi-Set, Screenshot Imitation & Live Training
// ============================================================================

async function chatWithAiDirectorV2(payload = {}) {
    const message = String(payload.message || '').trim();
    const hasScreenshot = Boolean(payload.imageDataUrl || payload.imagePath);
    if (!message && !hasScreenshot) throw new Error('请输入对话指令或粘贴参考截图');

    const norm = _cnWordsToDigits(message);
    const activeTasks = Array.isArray(payload.tasks) ? payload.tasks : [];

    // Fast-path A: User pasted/uploaded a reference screenshot to imitate!
    if (hasScreenshot) {
        const imitated = await imitateStyleFromScreenshot({
            imageDataUrl: payload.imageDataUrl,
            imagePath: payload.imagePath,
            instruction: message,
            useAiCopy: payload.useAiCopy !== false,
            geminiModel: payload.geminiModel,
        });

        let nextTasks = JSON.parse(JSON.stringify(activeTasks));
        const touched = [];
        if (nextTasks.length > 0) {
            const targetSpec = _extractTargetSelectorFromText(norm, nextTasks.length);
            const idxs = resolveTargetTaskIndices(targetSpec, nextTasks);
            for (const i of idxs) {
                nextTasks[i] = applyRecipeToTaskPreservingContent(nextTasks[i], imitated.imitatedRecipe);
                touched.push(i);
            }
        }
        const qaSummary = nextTasks.length > 0 ? inspectAndHealBatchTasks(nextTasks) : null;

        // If user also said "记住/保存/训练" alongside the screenshot, save directly to AI memory!
        let trainedStyle = null;
        if (/记住|保存|入库|训练/.test(norm)) {
            const trained = trainAiDirectorStyle({
                name: imitated.imitatedRecipe.name,
                recipe: imitated.imitatedRecipe,
                visualNotes: imitated.analysisSummary,
                source: 'screenshot_imitation',
            });
            trainedStyle = trained.learnedStyle;
        }

        const replyLines = [
            `🎨 **已完成参考图视觉反推调参**（引擎：${imitated.engineUsed === 'gemini_vision' ? 'Gemini 多模态视觉' : '本地像素校准'}）：`,
            imitated.analysisSummary,
            nextTasks.length > 0
                ? `✅ 已将模仿样式 **「${imitated.imitatedRecipe.name}」** 实时套用到 ${touched.length === nextTasks.length ? '当前套系全部卡片' : touched.map(i => `#${i + 1}`).join(', ')}，右侧 9:16 预览墙已刷新！`
                : `💡 样式参数已提取就绪！接下来生成新套系时会自动套用这套模仿样式，您也可以直接点「🧠 记住这套风格」训练入库。`,
            trainedStyle ? `🧠 并已永久训练存入您的 AI 样式库！` : `如果不满意可以继续说 *“底色再透明一点”* 或 *“字号再大 4 号”*，调满意后对我说 **“记住这套风格”** 即可让 AI 永久学会它！`,
        ];

        return {
            ok: true,
            reply: replyLines.join('\n'),
            imitatedRecipe: imitated.imitatedRecipe,
            trainedStyle,
            touchedIndices: touched,
            tasks: nextTasks,
            qaSummary,
            quickSuggestions: [
                '🧠 记住这套风格（训练入库）',
                '🔠 字号再调大一点',
                '🔍 质检一下对比度',
                '🍷 底板换成酒红色试试',
            ],
        };
    }

    // Fast-path B: Live AI Training / Memory Commands ("记住这套风格叫..." / "记住：以后..." / "第3条标为爆款")
    if (/记住(?:这|当前)(?:套)?(?:风格|样式)|把(?:这|当前)(?:套)?(?:风格|样式)(?:存|训练|记住)/.test(norm)) {
        const nameM = message.match(/(?:叫|命名为|保存为|存成|名字叫)[「“"']?([^「」“”"'\s，。！!]{2,28})[」”"']?/);
        const srcM = norm.match(/(?:第|#)\s*(\d+)\s*(?:条|个)/);
        const targetTask = activeTasks[srcM ? Math.max(0, parseInt(srcM[1], 10) - 1) : 0];
        if (!targetTask && !payload.lastImitatedRecipe) {
            return {
                ok: true,
                reply: '当前还没有生成的卡片或模仿样式可以学习，请先生成预览墙或发一张参考截图给我哦！',
                tasks: activeTasks,
                touchedIndices: [],
            };
        }
        const saved = trainAiDirectorStyle({
            name: nameM ? `⭐ ${nameM[1]}` : undefined,
            task: targetTask || null,
            recipe: !targetTask ? payload.lastImitatedRecipe : null,
            source: 'chat_trained',
        });
        return {
            ok: true,
            reply: `🧠 **已学会并永久记入 AI 导演成长记忆库！**\n新训练样式：**${saved.learnedStyle.name}**（当前累计已掌握 ${saved.memory.learnedStyles.length} 套自定义爆款风格），后续制作新套系时我会自动优先调用您的专属风格！`,
            trainedStyle: saved.learnedStyle,
            memorySummary: {
                learnedStylesCount: saved.memory.learnedStyles.length,
                learnedRulesCount: saved.memory.learnedRules.length,
                viralBenchmarksCount: saved.memory.viralBenchmarks.length,
            },
            tasks: activeTasks,
            touchedIndices: [],
        };
    }

    if (/^(?:记住|以后|训练规则|偏好)[：:,\s，]/.test(message) && !/样式|风格/.test(message.slice(0, 12))) {
        const ruleContent = message.replace(/^(?:记住|以后|训练规则|偏好)[：:,\s，]*/, '').trim();
        if (ruleContent) {
            const saved = trainAiDirectorRule(ruleContent, 'user_preference');
            return {
                ok: true,
                reply: `🧠 **已永久记住这条创作偏好**：\n> “${saved.learnedRule.rule}”\n\n以后每次为您写祷告词、看图模仿和质检时，我都会自动严格遵守这条规则！（当前已积累 ${saved.memory.learnedRules.length} 条长期规则）`,
                memorySummary: {
                    learnedStylesCount: saved.memory.learnedStyles.length,
                    learnedRulesCount: saved.memory.learnedRules.length,
                    viralBenchmarksCount: saved.memory.viralBenchmarks.length,
                },
                tasks: activeTasks,
                touchedIndices: [],
            };
        }
    }

    if (/标为爆款|加入爆款库|爆款样本/.test(norm) && activeTasks.length > 0) {
        const srcM = norm.match(/(?:第|#)\s*(\d+)\s*(?:条|个)/);
        const idx = srcM ? Math.max(0, Math.min(activeTasks.length - 1, parseInt(srcM[1], 10) - 1)) : 0;
        const t = activeTasks[idx];
        const saved = trainAiDirectorViralBenchmark({
            title: t._aiDirectorMeta?.prayerTitle || t.baseName,
            body: t.ttsText,
            recipeId: t._aiDirectorMeta?.recipeId || '',
            note: '对话标注爆款样本',
        });
        return {
            ok: true,
            reply: `🏆 **已将第 #${idx + 1} 条收入「AI 爆款母版库」**（累计 ${saved.memory.viralBenchmarks.length} 条），以后写新祷告词与续贴时会自动参考您的高赞钩子与节奏！`,
            tasks: activeTasks,
            touchedIndices: [idx],
        };
    }

    // Fast-path C: Multi-Set Batch Production command ("给我做 3 套，每套 20 个" / "拆成 2 套")
    const multiSetM = norm.match(/(?:做|生成|拆成|拆|来|要)\s*(\d+)\s*套/);
    if (multiSetM && parseInt(multiSetM[1], 10) >= 2) {
        const setCount = Math.max(2, Math.min(20, parseInt(multiSetM[1], 10)));
        const perSetM = norm.match(/(?:每套|一套|1套|各)\s*(\d+)\s*(?:个|条)/);
        const videosPerSet = perSetM ? Math.max(1, Math.min(100, parseInt(perSetM[1], 10))) : (Number(payload.videosPerSet || payload.count) || 20);
        if (!payload.folderPath && (!Array.isArray(payload.setMaterialFolders) || payload.setMaterialFolders.length === 0) && (!Array.isArray(payload.mediaPaths) || payload.mediaPaths.length === 0)) {
            return {
                ok: true,
                reply: `收到！要为您制作 **${setCount} 套 × 每套 ${videosPerSet} 条**（共 ${setCount * videosPerSet} 个视频）。\n请先点上方 **「📂 选择素材文件夹」** 选好您的素材目录（支持每套一个子文件夹，哪套不够 ${videosPerSet} 个我都会自动循环补齐！），选好后再告诉我一声就行！`,
                tasks: activeTasks,
                touchedIndices: [],
            };
        }

        const multiAspect = detectAspectRatioFromText(norm) || payload.aspectRatio || '9:16';
        const multiRes = await createMultiSetBatch({
            setCount,
            videosPerSet,
            aspectRatio: multiAspect,
            folderPath: payload.folderPath || '',
            setMaterialFolders: payload.setMaterialFolders || [],
            mediaPaths: payload.mediaPaths || [],
            audioFolderPath: payload.audioFolderPath || '',
            sourceTasks: payload.sourceTasks || null,
            sourceProjectPath: payload.sourceProjectPath || '',
            sourceLiveProjectId: payload.sourceLiveProjectId || '',
            theme: payload.theme || message,
            layoutFamily: payload.layoutFamily || 'mixed',
            setStyleMode: /条条不同|每条都不同/.test(norm) ? 'every_video_distinct' : (payload.setStyleMode || 'per_set_distinct'),
            voiceProvider: /无声|静音/.test(norm) ? 'none' : (payload.voiceProvider || 'edge'),
            overrideRecipe: payload.lastImitatedRecipe || null,
            useAiCopy: payload.useAiCopy !== false,
            skipFfmpegVisual: payload.skipFfmpegVisual === true,
        });

        // If user also asked for intro/sticker in the multi-set prompt (e.g. "做3套每套20个配随机圣诞开场和小图标"), apply per-set distinct presets!
        const extraMediaActs = parseLocalDirectorIntent(message, { tasks: [] }).actions.filter(a => a.type === 'set_intro' || a.type === 'set_sticker');
        if (extraMediaActs.length > 0 && Array.isArray(multiRes.sets)) {
            for (const s of multiRes.sets) {
                const subExec = await executeDirectorActions(extraMediaActs, { tasks: s.tasks || [] });
                s.tasks = subExec.tasks;
            }
        }

        const setSummaryLines = multiRes.sets.map(s =>
            `• **${s.setName}**：${s.tasks.length} 条 · ${s.recipeName} · ${s.materialStats.summary}`
        ).join('\n');

        return {
            ok: true,
            reply: `🎬 **已为您智能拆装完成 ${multiRes.setCount} 套（${multiRes.aspectRatio} · 共 ${multiRes.totalTasks} 条视频）！**\n${setSummaryLines}\n\n您可以点击上方套系标签切换审看每一套，也可以随时发一张参考截图让我模仿套用到任意一套！`,
            aspectRatio: multiRes.aspectRatio,
            sets: multiRes.sets,
            tasks: multiRes.sets[0]?.tasks || [],
            qaSummary: multiRes.qaSummary,
            touchedIndices: (multiRes.sets[0]?.tasks || []).map((_, i) => i),
            quickSuggestions: [
                '🖼️ 粘贴截图模仿效果到当前套',
                '🧠 记住当前套样式（训练入库）',
                '🔍 全部质检一下对比度',
                '📥 整批多套载入工作区',
            ],
        };
    }

    // Standard single-batch / card-level conversational commands (already supports Gemini + local Chinese NLU)
    return await chatWithAiDirector(payload);
}

module.exports = {
    AI_HANDOFF_FOLDER_NAME,
    ASPECT_RATIO_PRESETS,
    resolveAspectRatioSpec,
    detectAspectRatioFromText,
    adaptTaskLayoutForAspect,
    PRAYER_STYLE_RECIPES,
    NORTH_AMERICAN_EDGE_VOICES,
    OFFLINE_PRAYER_LIBRARY,
    listStyleRecipes,
    listTeamFlatTemplates,
    resolveExplicitTemplateRecipes,
    importTemplateCodeToAiLibrary,
    getAllAvailableStyleRecipes,
    probeMaterialVisualProfile,
    scanMaterials,
    scanAudioPack,
    extractSourcePackFromProject,
    pickStyleRecipesForMaterials,
    pickAlternativeStyleRecipe,
    generatePrayersForMaterials,
    parseSrtToWordTimedSegments,
    buildTaskFromRecipe,
    buildAiDeploymentWatermarks,
    applyRecipeToTaskPreservingContent,
    inspectAndHealBatchTasks,
    synthesizeBatchVoices,
    createDifferentiatedPrayerBatch,
    createMultiSetBatch,
    swapSingleTaskStyleRecipe,
    saveBatchToLiveProjects,
    saveMultiSetToLiveProjects,
    listPendingAiHandoffProjects,
    exportSheetManifestFiles,
    buildPreviewContactSheet,
    getMcpClientConfigSnippet,
    loadAiDirectorMemory,
    saveAiDirectorMemory,
    trainAiDirectorStyle,
    trainAiDirectorRule,
    trainAiDirectorViralBenchmark,
    deleteAiDirectorMemoryItem,
    exportAiDirectorKnowledgePack,
    importAiDirectorKnowledgePack,
    compileImitatedStyleRecipe,
    imitateStyleFromScreenshot,
    resolveTargetTaskIndices,
    parseLocalDirectorIntent,
    executeDirectorActions,
    chatWithAiDirector: chatWithAiDirectorV2,
};
