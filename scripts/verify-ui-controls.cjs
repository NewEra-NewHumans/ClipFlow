/**
 * Automated UI Parameter Control & Subtitle Rendering Integrity Audit.
 * Verifies:
 *  1. Static wiring of #inspector-tab-subtitle & #inspector-tab-background controls
 *     (paired sliders, color pickers live preview, event handlers, eyedropper & gradient pickers).
 *  2. Runtime UI <-> Style round-trip across gradient presets, rainbow presets, paired toggles,
 *     eyedropper & gradient picker flows.
 *  3. Canvas renderer highlight & base color fidelity across all subtitle renderers.
 *
 * Run via: npm run check:controls
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');

function extractSectionById(html, idAttr) {
    const startRe = new RegExp(`<div\\b[^>]*id="${idAttr}"[^>]*>`, 'i');
    const m = startRe.exec(html);
    if (!m) return '';
    let idx = m.index;
    let depth = 0;
    const tagRe = /<\/?div\b[^>]*>/gi;
    tagRe.lastIndex = idx;
    let tm;
    while ((tm = tagRe.exec(html))) {
        if (tm[0].startsWith('</')) {
            depth--;
            if (depth === 0) {
                return html.slice(m.index, tm.index + tm[0].length);
            }
        } else {
            depth++;
        }
    }
    return html.slice(m.index);
}

function parseHtmlControls(sectionHtml) {
    const controls = [];
    const tagRe = /<(input|select|textarea)\b([^>]*?)>/gi;
    let m;
    while ((m = tagRe.exec(sectionHtml))) {
        const tag = m[1].toLowerCase();
        const attrs = m[2];
        const idMatch = /\bid=["']([^"']+)["']/i.exec(attrs);
        if (!idMatch) continue;
        const id = idMatch[1];
        const typeMatch = /\btype=["']([^"']+)["']/i.exec(attrs);
        const type = tag === 'input' ? (typeMatch ? typeMatch[1].toLowerCase() : 'text') : tag;
        const valMatch = /\bvalue=["']([^"']*)["']/i.exec(attrs);
        const hasChecked = /\bchecked\b/i.test(attrs);
        const hasOnInput = /\boninput=/i.test(attrs);
        const hasOnChange = /\bonchange=/i.test(attrs);
        controls.push({
            tag,
            id,
            type,
            defaultValue: valMatch ? valMatch[1] : '',
            defaultChecked: hasChecked,
            hasOnInput,
            hasOnChange,
        });
    }
    return controls;
}

function runStaticControlAudit() {
    const failures = [];
    const indexHtml = fs.readFileSync(path.join(ROOT, 'src/index.html'), 'utf8');
    const batchSrc = fs.readFileSync(path.join(ROOT, 'src/batch-reels.js'), 'utf8');
    const appSrc = fs.readFileSync(path.join(ROOT, 'src/app.js'), 'utf8');

    const subtitleHtml = extractSectionById(indexHtml, 'inspector-tab-subtitle');
    const bgHtml = extractSectionById(indexHtml, 'inspector-tab-background');
    if (!subtitleHtml) failures.push('Missing #inspector-tab-subtitle section in src/index.html');
    if (!bgHtml) failures.push('Missing #inspector-tab-background section in src/index.html');

    const subtitleControls = parseHtmlControls(subtitleHtml);
    const bgControls = parseHtmlControls(bgHtml);
    const subtitleIds = new Set(subtitleControls.map(c => c.id));
    const bgIds = new Set(bgControls.map(c => c.id));

    // 1) Paired -range sliders must have companion base inputs in the same panel
    for (const [label, list, idSet] of [
        ['#inspector-tab-subtitle', subtitleControls, subtitleIds],
        ['#inspector-tab-background', bgControls, bgIds],
    ]) {
        for (const c of list) {
            if (c.type === 'range' && c.id.endsWith('-range')) {
                const companion = c.id.slice(0, -6);
                if (!idSet.has(companion) && !idSet.has(`${companion}-num`)) {
                    failures.push(`${label}: range slider "${c.id}" is missing companion input "${companion}" or "${companion}-num"`);
                }
            }
        }
    }

    // 2) Verify #inspector-tab-subtitle delegates input/change to reelsMarkStyleDirty cleanly
    if (!batchSrc.includes("document.addEventListener('input', reelsMarkStyleDirty")
        || !batchSrc.includes("document.addEventListener('change', reelsMarkStyleDirty")) {
        failures.push('src/batch-reels.js must attach document-level input/change listeners for reelsMarkStyleDirty');
    }
    if (!batchSrc.includes("e?.type === 'input' && el.type === 'color'")) {
        failures.push('src/batch-reels.js reelsMarkStyleDirty must refresh preview live on color input events');
    }

    // 3) Check required paired control sync mappings inside reelsMarkStyleDirty
    const requiredPairs = [
        'reels-highlight-enabled',
        'reels-karaoke-hl',
        'reels-highlight-scale-enabled',
        'reels-anim-highlight-scale-enabled',
        'reels-hide-until-spoken',
        'reels-anim-hide-until-spoken',
        'reels-uppercase',
        'reels-writing-uppercase-sync',
        'reels-writing-unread-text-opacity',
    ];
    const dirtyFnMatch = /function reelsMarkStyleDirty\(e\)\s*\{[\s\S]*?\n\}/.exec(batchSrc);
    if (!dirtyFnMatch) {
        failures.push('Could not locate reelsMarkStyleDirty in src/batch-reels.js');
    } else {
        const dirtyBody = dirtyFnMatch[0];
        for (const pairId of requiredPairs) {
            if (!dirtyBody.includes(pairId)) {
                failures.push(`reelsMarkStyleDirty missing paired sync for "${pairId}"`);
            }
        }
    }

    // 4) Check dynamic color pickers in index.html propagate live input + change
    for (const marker of ['reels-se-color-pickers', 'reels-bg-gradient-color-pickers']) {
        const pos = indexHtml.indexOf(`id="${marker}"`);
        const slice = pos >= 0 ? indexHtml.slice(pos, pos + 2500) : '';
        if (!slice.includes('.oninput =') || !slice.includes('.onchange =')) {
            failures.push(`Dynamic color picker "${marker}" in src/index.html must bind both oninput and onchange`);
        }
    }

    // 5) Check eyedropper & subtitle gradient pickers clear stale gradient metadata cleanly
    if (!appSrc.includes('delete input.dataset.gradientValue') || appSrc.includes('input.onchange(new Event')) {
        failures.push('src/app.js attachEyedropper must clear gradientValue before dispatching input/change once');
    }
    if (batchSrc.includes('e.isTrusted && !colorTextEl._settingFromGradient')
        || batchSrc.includes('e.isTrusted && !colorHighEl._settingFromGradient')) {
        failures.push('src/batch-reels.js _initSubtitleGradientPickers must not block synthetic input events with e.isTrusted');
    }

    // 6) Verify #inspector-tab-background non-hidden interactive controls have explicit handlers in HTML or JS
    const bgAllowWithoutInline = new Set([
        'reels-bg-blur',
        'reels-bg-opacity',
        'reels-cv-x-num',
        'reels-cv-y-num',
        'reels-bg-scale-mode',
    ]);
    for (const c of bgControls) {
        if (c.type === 'hidden') continue;
        if (c.hasOnInput || c.hasOnChange) continue;
        const referencedInJs = batchSrc.includes(c.id) || appSrc.includes(c.id);
        if (!referencedInJs && !bgAllowWithoutInline.has(c.id)) {
            failures.push(`#inspector-tab-background control "${c.id}" has neither inline handler nor JS reference`);
        }
    }

    return {
        failures,
        subtitleControls,
        bgControls,
    };
}

function createCanvasRecorder() {
    const ops = [];
    let currentFillStyle = '#000000';
    let currentStrokeStyle = '#000000';
    let currentFont = '700 70px Arial';
    let currentGlobalAlpha = 1;
    const stateStack = [];
    const ctx = {
        get fillStyle() { return currentFillStyle; },
        set fillStyle(v) { currentFillStyle = v; },
        get strokeStyle() { return currentStrokeStyle; },
        set strokeStyle(v) { currentStrokeStyle = v; },
        get font() { return currentFont; },
        set font(v) { currentFont = v; },
        get globalAlpha() { return currentGlobalAlpha; },
        set globalAlpha(v) { currentGlobalAlpha = v; },
        lineWidth: 1,
        lineJoin: 'round',
        miterLimit: 2,
        textBaseline: 'top',
        textAlign: 'left',
        shadowBlur: 0,
        shadowColor: 'transparent',
        shadowOffsetX: 0,
        shadowOffsetY: 0,
        filter: 'none',
        save() {
            stateStack.push({
                fillStyle: currentFillStyle,
                strokeStyle: currentStrokeStyle,
                font: currentFont,
                globalAlpha: currentGlobalAlpha,
            });
        },
        restore() {
            const prev = stateStack.pop();
            if (prev) {
                currentFillStyle = prev.fillStyle;
                currentStrokeStyle = prev.strokeStyle;
                currentFont = prev.font;
                currentGlobalAlpha = prev.globalAlpha;
            }
        },
        translate() {},
        scale() {},
        rotate() {},
        beginPath() {},
        closePath() {},
        moveTo() {},
        lineTo() {},
        arc() {},
        quadraticCurveTo() {},
        bezierCurveTo() {},
        rect() {},
        clip() {},
        roundRect() {},
        fill() {},
        stroke() {},
        fillRect() {},
        clearRect() {},
        drawImage() {},
        measureText(t) {
            const m = String(currentFont).match(/(\d+(?:\.\d+)?)px/);
            const fs = m ? parseFloat(m[1]) : 70;
            return { width: String(t || '').length * fs * 0.56 };
        },
        createLinearGradient(x0, y0, x1, y1) {
            const stops = [];
            return {
                __isLinearGradient: true,
                x0, y0, x1, y1,
                stops,
                addColorStop(offset, color) { stops.push([offset, color]); },
            };
        },
        createRadialGradient(x0, y0, r0, x1, y1, r1) {
            const stops = [];
            return {
                __isRadialGradient: true,
                x0, y0, r0, x1, y1, r1,
                stops,
                addColorStop(offset, color) { stops.push([offset, color]); },
            };
        },
        fillText(text, x, y) {
            ops.push({
                op: 'fillText',
                text: String(text),
                x, y,
                fillStyle: currentFillStyle,
                alpha: currentGlobalAlpha,
            });
        },
        strokeText(text, x, y) {
            ops.push({
                op: 'strokeText',
                text: String(text),
                x, y,
                strokeStyle: currentStrokeStyle,
                alpha: currentGlobalAlpha,
            });
        },
    };
    return { ctx, ops };
}

function normalizeColor(c) {
    return typeof c === 'string' ? c.trim().toUpperCase() : c;
}

function runRuntimeVerification(subtitleControls) {
    const failures = [];
    const indexHtml = fs.readFileSync(path.join(ROOT, 'src/index.html'), 'utf8');

    // Parse select options too so default select values match index.html
    const selectDefaultMap = {};
    for (const c of subtitleControls) {
        if (c.tag === 'select') {
            const selRe = new RegExp(`<select\\b[^>]*id=["']${c.id}["'][^>]*>([\\s\\S]*?)<\\/select>`, 'i');
            const sm = selRe.exec(indexHtml);
            if (sm) {
                const selectedOpt = /<option\b[^>]*selected[^>]*value=["']([^"']*)["']/i.exec(sm[1])
                    || /<option\b[^>]*value=["']([^"']*)["']/i.exec(sm[1]);
                selectDefaultMap[c.id] = selectedOpt ? selectedOpt[1] : '';
            }
        }
    }

    const docListeners = {};
    const elementsById = {};
    const makeEl = (c) => {
        const listeners = {};
        const el = {
            id: c.id,
            tagName: c.tag.toUpperCase(),
            type: c.type,
            value: c.tag === 'select' ? (selectDefaultMap[c.id] ?? '') : c.defaultValue,
            checked: c.type === 'checkbox' ? c.defaultChecked : false,
            dataset: {},
            style: {},
            children: [],
            options: [],
            replaceChildren(...nodes) { this.children = nodes; },
            appendChild(child) { this.children.push(child); return child; },
            focus() {},
            classList: {
                _set: new Set(),
                add(k) { this._set.add(k); },
                remove(k) { this._set.delete(k); },
                toggle(k, force) {
                    if (force === undefined) {
                        if (this._set.has(k)) this._set.delete(k); else this._set.add(k);
                    } else if (force) {
                        this._set.add(k);
                    } else {
                        this._set.delete(k);
                    }
                },
                contains(k) { return this._set.has(k); },
            },
            closest(sel) {
                if (!sel) return null;
                if (sel.includes('#inspector-tab-subtitle') || sel.includes('#reels-style-panel')) return el;
                return null;
            },
            querySelector() { return null; },
            querySelectorAll() { return []; },
            addEventListener(type, fn) {
                if (!listeners[type]) listeners[type] = [];
                listeners[type].push(fn);
            },
            dispatchEvent(ev) {
                const event = Object.assign({ target: el, isTrusted: true, bubbles: true }, ev);
                for (const fn of (listeners[event.type] || [])) fn(event);
                if (event.bubbles) {
                    for (const fn of (docListeners[event.type] || [])) fn(event);
                }
                return true;
            },
        };
        return el;
    };

    for (const c of subtitleControls) {
        elementsById[c.id] = makeEl(c);
    }
    for (const extraBtnId of ['reels-color-text-gradient-btn', 'reels-color-high-gradient-btn', 'reels-ambient-text-color']) {
        if (!elementsById[extraBtnId]) {
            elementsById[extraBtnId] = makeEl({ id: extraBtnId, tag: 'button', type: 'button', defaultValue: '', defaultChecked: false });
        }
    }

    const sandbox = {
        console: { log() {}, warn() {}, error: (...a) => console.error(...a) },
        Math, Date, JSON, Set, Map, Array, Object, String, Number, Boolean, RegExp, Error, Promise,
        parseInt, parseFloat, isNaN, isFinite, setTimeout, clearTimeout,
        requestAnimationFrame: (fn) => setTimeout(fn, 0),
        cancelAnimationFrame: (id) => clearTimeout(id),
        localStorage: { _m: {}, getItem(k) { return this._m[k] ?? null; }, setItem(k, v) { this._m[k] = String(v); }, removeItem(k) { delete this._m[k]; } },
        Event: class MockEvent { constructor(type, init = {}) { this.type = type; Object.assign(this, init); } },
        CustomEvent: class MockCustomEvent { constructor(type, init = {}) { this.type = type; Object.assign(this, init); } },
        document: {
            body: { classList: { add() {}, remove() {}, contains: () => false }, style: {} },
            head: { appendChild() {} },
            getElementById: (id) => elementsById[id] || null,
            querySelector: (sel) => {
                if (sel && sel.startsWith('#')) return elementsById[sel.slice(1)] || null;
                return null;
            },
            querySelectorAll: () => [],
            createElement: (tag) => makeEl({ id: '', tag, type: 'text', defaultValue: '', defaultChecked: false }),
            addEventListener(type, fn) {
                if (!docListeners[type]) docListeners[type] = [];
                docListeners[type].push(fn);
            },
        },
        navigator: {},
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    sandbox.self = sandbox;

    vm.createContext(sandbox);
    const load = (relPath) => {
        vm.runInContext(fs.readFileSync(path.join(ROOT, relPath), 'utf8'), sandbox, { filename: relPath });
    };
    load('src/reels-style-engine.js');
    load('src/reels-rich-text.js');
    load('src/reels-presets-init.js');
    load('src/reels-canvas-renderer.js');
    load('src/batch-reels.js');

    // Sync state helpers
    const styleEngine = sandbox.ReelsStyleEngine;
    const batchRead = sandbox._readStyleFromUI;
    const batchWrite = sandbox._writeStyleToUI;
    assert.ok(styleEngine && typeof batchRead === 'function' && typeof batchWrite === 'function', 'Core style engine & batch UI serializers must load');

    const colorHighEl = elementsById['reels-color-high'];
    const colorTextEl = elementsById['reels-color-text'];
    const strokeEl = elementsById['reels-stroke-color'];
    assert.ok(colorHighEl && colorTextEl && strokeEl, 'Core color inputs must exist in #inspector-tab-subtitle');

    const triggerEdit = (el, newVal, opts = {}) => {
        if (el.type === 'checkbox') el.checked = Boolean(newVal);
        else el.value = String(newVal);
        if (opts.clearGradient && el.dataset) {
            delete el.dataset.gradientValue;
            delete el.dataset.gradientSource;
        }
        el.dispatchEvent(new sandbox.Event('input', { bubbles: true, isTrusted: !opts.synthetic }));
        el.dispatchEvent(new sandbox.Event('change', { bubbles: true, isTrusted: !opts.synthetic }));
    };

    // Scenario A: Preset with high_gradient_enabled: true -> editing #reels-color-high MUST override preset gradient
    const loadedPresetData = typeof styleEngine.loadSubtitlePresets === 'function'
        ? styleEngine.loadSubtitlePresets()
        : { presets: {} };
    const presets = loadedPresetData.presets || {};
    const gradPresetKey = Object.keys(presets).find(k => presets[k]?.high_gradient_enabled && presets[k]?.high_gradient_colors);
    assert.ok(gradPresetKey, 'Expected at least one built-in preset with high_gradient_enabled: true');
    const gradPreset = JSON.parse(JSON.stringify(presets[gradPresetKey]));
    sandbox._reelsState.style = gradPreset;
    batchWrite(gradPreset);
    if (!colorHighEl.dataset.gradientValue || !colorHighEl.dataset.gradientValue.includes(',')) {
        failures.push(`_writeStyleToUI should populate colorHighEl.dataset.gradientValue for gradient preset "${gradPresetKey}"`);
    }

    // Sub-check A1: unrelated font-size tweak preserves gradient preset
    triggerEdit(elementsById['reels-fontsize'], 82);
    let readStyle = batchRead();
    if (!readStyle.high_gradient_enabled || !String(readStyle.high_gradient_colors).includes(',')) {
        failures.push(`Unrelated fontsize edit must preserve high_gradient_enabled on "${gradPresetKey}"`);
    }

    // Sub-check A2: user edits #reels-color-high (synthetic input too) -> clears gradient override & updates color_high
    triggerEdit(colorHighEl, '#FF2244', { clearGradient: true, synthetic: true });
    readStyle = batchRead();
    if (normalizeColor(readStyle.color_high) !== '#FF2244' || readStyle.high_gradient_enabled !== false || readStyle.high_gradient_colors !== '') {
        failures.push(`Editing #reels-color-high after gradient preset must set color_high=#FF2244 & clear high_gradient_enabled (got ${JSON.stringify({ color_high: readStyle.color_high, high_gradient_enabled: readStyle.high_gradient_enabled, high_gradient_colors: readStyle.high_gradient_colors })})`);
    }
    // Round-trip through _writeStyleToUI must stay solid #FF2244
    batchWrite(readStyle);
    if (normalizeColor(colorHighEl.value) !== '#FF2244' || colorHighEl.dataset.gradientValue) {
        failures.push('Round-trip _writeStyleToUI after solid color_high edit leaked stale gradientValue');
    }

    // Scenario B: rolling_rainbow_karaoke preset -> font tweak keeps rainbow; color_high edit overrides rainbow!
    const rainbowKey = Object.keys(presets).find(k => presets[k]?.anim_in_type === 'rolling_rainbow_karaoke');
    assert.ok(rainbowKey, 'Expected a rolling_rainbow_karaoke preset');
    const rainbowPreset = JSON.parse(JSON.stringify(presets[rainbowKey]));
    sandbox._reelsState.style = rainbowPreset;
    batchWrite(rainbowPreset);
    triggerEdit(elementsById['reels-fontsize'], 74);
    readStyle = batchRead();
    if (!String(readStyle.rolling_rainbow_colors || '').includes(',') || readStyle._colorHighCustomized) {
        failures.push('Fontsize edit on rolling_rainbow_karaoke preset must keep rainbow colors intact');
    }
    triggerEdit(colorHighEl, '#00FF88', { clearGradient: true });
    readStyle = batchRead();
    if (normalizeColor(readStyle.color_high) !== '#00FF88' || !readStyle._colorHighCustomized || readStyle.rolling_rainbow_colors !== '') {
        failures.push(`Editing #reels-color-high on rolling_rainbow_karaoke must override rainbow (got ${JSON.stringify({ color_high: readStyle.color_high, _colorHighCustomized: readStyle._colorHighCustomized, rolling_rainbow_colors: readStyle.rolling_rainbow_colors })})`);
    }

    // Scenario C: outline_gradient_enabled preset -> stroke color edit clears outline_gradient_enabled
    const outlineGradKey = Object.keys(presets).find(k => presets[k]?.outline_gradient_enabled);
    if (outlineGradKey) {
        const outlinePreset = JSON.parse(JSON.stringify(presets[outlineGradKey]));
        sandbox._reelsState.style = outlinePreset;
        batchWrite(outlinePreset);
        triggerEdit(strokeEl, '#112233');
        readStyle = batchRead();
        if (normalizeColor(readStyle.color_outline) !== '#112233' || readStyle.outline_gradient_enabled !== false) {
            failures.push('Editing #reels-stroke-color must clear stale outline_gradient_enabled');
        }
    }

    // Scenario D: Paired controls bidirectional sync
    triggerEdit(elementsById['reels-anim-highlight-scale-enabled'], true);
    if (!elementsById['reels-highlight-scale-enabled'].checked || batchRead().highlight_scale_enabled !== true) {
        failures.push('#reels-anim-highlight-scale-enabled failed to sync #reels-highlight-scale-enabled / highlight_scale_enabled');
    }
    triggerEdit(elementsById['reels-anim-hide-until-spoken'], true);
    if (!elementsById['reels-hide-until-spoken'].checked || batchRead().hide_until_spoken !== true) {
        failures.push('#reels-anim-hide-until-spoken failed to sync #reels-hide-until-spoken / hide_until_spoken');
    }
    triggerEdit(elementsById['reels-writing-uppercase-sync'], true);
    if (!elementsById['reels-uppercase'].checked || batchRead().uppercase !== true) {
        failures.push('#reels-writing-uppercase-sync failed to sync #reels-uppercase / uppercase');
    }
    triggerEdit(elementsById['reels-writing-unread-text-opacity'], 35);
    if (String(elementsById['reels-unread-opacity'].value) !== '35'
        || String(elementsById['reels-unread-opacity-range'].value) !== '35'
        || batchRead().unread_opacity !== 35) {
        failures.push('#reels-writing-unread-text-opacity failed to sync #reels-unread-opacity and -range');
    }
    triggerEdit(elementsById['reels-fontsize'], 92);
    if (String(elementsById['reels-fontsize-range'].value) !== '92') {
        failures.push('Number input #reels-fontsize failed to sync companion #reels-fontsize-range');
    }

    // Scenario E: Canvas rendering highlight fidelity across EVERY subtitle renderer mode!
    const seg = {
        start: 0,
        end: 2.0,
        text: 'Hello world',
        words: [
            { word: 'Hello', start: 0.0, end: 1.0 },
            { word: 'world', start: 1.0, end: 2.0 },
        ],
    };
    const renderWithStyle = (styleOverrides, segArg, t = 0.45) => {
        const { ctx, ops } = createCanvasRecorder();
        const mockCanvas = { width: 1080, height: 1920, getContext: () => ctx };
        const renderer = new sandbox.ReelsCanvasRenderer(mockCanvas);
        const fullStyle = styleEngine.mergeStyle(styleOverrides);
        const segClone = { ...segArg, words: segArg.words.map(w => ({ ...w })) };
        if (fullStyle.fullpage_typewriter) renderer._contextSegments = [segClone];
        renderer.renderSubtitle(fullStyle, segClone, t, 1080, 1920);
        return ops;
    };
    const renderWordColors = (styleOverrides, t = 0.45) =>
        renderWithStyle(styleOverrides, seg, t)
            .filter(o => o.op === 'fillText')
            .map(o => ({ text: o.text.trim(), fill: o.fillStyle }));

    const checkRendererMode = (name, overrides, expectedHelloFill, opts = {}) => {
        const drawn = renderWordColors(overrides, opts.time ?? 0.45);
        const helloDraws = drawn.filter(d => d.text.toLowerCase().includes(opts.targetWord || 'hello'));
        if (helloDraws.length === 0) {
            failures.push(`[${name}] did not draw expected word "${opts.targetWord || 'hello'}"`);
            return;
        }
        const matched = helloDraws.some(d => {
            if (expectedHelloFill === '__GRADIENT__') return d.fill && d.fill.__isLinearGradient;
            return normalizeColor(d.fill) === normalizeColor(expectedHelloFill);
        });
        if (!matched) {
            const actual = helloDraws.map(d => (d.fill && d.fill.__isLinearGradient ? 'Gradient' : d.fill)).join(', ');
            failures.push(`[${name}] expected highlight fill ${expectedHelloFill}, got [${actual}]`);
        }
    };

    // 1. Standard renderer (solid + disabled + dim_to_white_karaoke + white highlight)
    checkRendererMode('default_solid_high', { color_text: '#FFFFFF', color_high: '#FF2244' }, '#FF2244');
    checkRendererMode('default_white_high', { color_text: '#333333', color_high: '#FFFFFF' }, '#FFFFFF');
    checkRendererMode('default_high_disabled', { color_text: '#FFFFFF', color_high: '#FF2244', highlight_enabled: false }, '#FFFFFF');
    checkRendererMode('dim_to_white_custom_high', { color_text: '#444444', color_high: '#FF2244', dim_to_white_karaoke: true }, '#FF2244', { time: 0.9 });
    checkRendererMode('dim_to_white_high_disabled', { color_text: '#444444', color_high: '#FF2244', dim_to_white_karaoke: true, highlight_enabled: false }, '#444444', { time: 0.9 });

    // 2. rolling_rainbow_karaoke (preset rainbow vs customized color_high vs highlight disabled)
    checkRendererMode('rainbow_customized_solid', {
        anim_in_type: 'rolling_rainbow_karaoke',
        scrolling_mode: true,
        color_text: '#FFFFFF',
        color_high: '#00FF88',
        _colorHighCustomized: true,
        rolling_rainbow_colors: '',
    }, '#00FF88');
    checkRendererMode('rainbow_high_disabled', {
        anim_in_type: 'rolling_rainbow_karaoke',
        scrolling_mode: true,
        color_text: '#EAEAEA',
        highlight_enabled: false,
    }, '#EAEAEA');

    // 3. rolling_quill_karaoke (white highlight must NOT be forced to #18A84B; custom high works; disabled hides sweep)
    checkRendererMode('quill_white_high', {
        anim_in_type: 'rolling_quill_karaoke',
        scrolling_mode: true,
        color_text: '#222222',
        color_high: '#FFFFFF',
    }, '#FFFFFF');
    checkRendererMode('quill_custom_red', {
        anim_in_type: 'rolling_quill_karaoke',
        scrolling_mode: true,
        color_text: '#FFFFFF',
        color_high: '#E11D48',
    }, '#E11D48');
    {
        const quillOffDraws = renderWordColors({
            anim_in_type: 'rolling_quill_karaoke',
            scrolling_mode: true,
            color_text: '#FFFFFF',
            color_high: '#E11D48',
            highlight_enabled: false,
        }, 0.45);
        if (quillOffDraws.some(d => normalizeColor(d.fill) === '#E11D48')) {
            failures.push('[quill_high_disabled] should not draw #E11D48 when highlight_enabled is false');
        }
    }

    // 4. mixed_layout + highlight_cumulative + gradient high
    checkRendererMode('mixed_layout_solid', {
        mixed_layout: 'hero_stack',
        color_text: '#FFFFFF',
        color_high: '#22C55E',
    }, '#22C55E');
    checkRendererMode('mixed_layout_gradient', {
        mixed_layout: 'hero_stack',
        color_text: '#FFFFFF',
        high_gradient_enabled: true,
        high_gradient_colors: '#FF0000,#0000FF',
    }, '__GRADIENT__');

    // 5. kinetic_glow_stack
    checkRendererMode('kinetic_glow_custom_high', {
        anim_in_type: 'kinetic_glow_stack',
        color_text: '#FFFFFF',
        color_high: '#EC4899',
    }, '#EC4899');

    // 6. three_word_focus_stack
    checkRendererMode('three_word_focus_custom_high', {
        anim_in_type: 'three_word_focus_stack',
        color_text: '#FFFFFF',
        color_high: '#F97316',
    }, '#F97316');

    // 7. rolling_word_escalator
    checkRendererMode('escalator_custom_high', {
        anim_in_type: 'rolling_word_escalator',
        scrolling_mode: true,
        color_text: '#FFFFFF',
        color_high: '#06B6D4',
    }, '#06B6D4');

    // 8. RichText with non-color styled_ranges + auto_color_rules partial word highlight
    {
        const richStyle = {
            color_text: '#FFFFFF',
            color_high: '#FF3366',
            highlight_enabled: true,
            auto_color_rules: [{ keywords: ['world'], color: '#38BDF8', fontsize_scale: 1.0, bold: true }],
        };
        const opsAtHello = renderWithStyle(richStyle, seg, 0.45);
        const richHello = opsAtHello.filter(o => o.op === 'fillText' && o.text.trim().toLowerCase() === 'hello');
        if (!richHello.some(d => normalizeColor(d.fillStyle) === '#FF3366')) {
            failures.push(`[richtext_auto_color] active uncolored word "Hello" should highlight in #FF3366, got [${richHello.map(x => x.fillStyle).join(', ')}]`);
        }
        const opsAtWorld = renderWithStyle(richStyle, seg, 1.45);
        const explicitAfter = opsAtWorld.filter(o => o.op === 'fillText' && o.text.trim().toLowerCase() === 'world');
        if (!explicitAfter.some(d => normalizeColor(d.fillStyle) === '#38BDF8')) {
            failures.push('[richtext_auto_color] keyword with explicit auto_color_rules color must preserve #38BDF8');
        }
    }
    {
        const nonColorRichSeg = {
            ...seg,
            words: seg.words.map(w => ({ ...w })),
            styled_ranges: [{ start: 0, end: 5, bold: true }],
        };
        const opsBoldRange = renderWithStyle({
            color_text: '#FFFFFF',
            color_high: '#10B981',
            highlight_enabled: true,
        }, nonColorRichSeg, 0.45);
        const richHello = opsBoldRange.filter(o => o.op === 'fillText' && o.text.trim().toLowerCase() === 'hello');
        if (!richHello.some(d => normalizeColor(d.fillStyle) === '#10B981')) {
            failures.push('[richtext_non_color_range] manual bold range without custom color should still highlight in #10B981');
        }
    }

    // 9. fullpage_typewriter highlight customization & disable toggle
    checkRendererMode('fullpage_typewriter_custom_high', {
        fullpage_typewriter: true,
        color_text: '#FFFFFF',
        color_high: '#A855F7',
        highlight_enabled: true,
    }, '#A855F7', { targetWord: 'l' });
    checkRendererMode('fullpage_typewriter_high_disabled', {
        fullpage_typewriter: true,
        color_text: '#FFFFFF',
        color_high: '#A855F7',
        highlight_enabled: false,
    }, '#FFFFFF', { targetWord: 'l' });

    return { failures };
}

function runUiControlVerification() {
    const staticResult = runStaticControlAudit();
    const runtimeResult = runRuntimeVerification(staticResult.subtitleControls);
    const allFailures = [...staticResult.failures, ...runtimeResult.failures];
    return {
        ok: allFailures.length === 0,
        subtitleControlCount: staticResult.subtitleControls.length,
        bgControlCount: staticResult.bgControls.length,
        failures: allFailures,
    };
}

if (require.main === module) {
    const res = runUiControlVerification();
    console.log(`[check:controls] Audited ${res.subtitleControlCount} subtitle controls and ${res.bgControlCount} background/audio controls.`);
    if (!res.ok) {
        console.error(`[check:controls] FAILED (${res.failures.length} issues):`);
        for (const msg of res.failures) {
            console.error(`  - ${msg}`);
        }
        process.exit(1);
    }
    console.log('[check:controls] ALL UI control bindings, preset overrides, paired syncs, and canvas highlight checks PASSED.');
    process.exit(0);
}

module.exports = { runUiControlVerification };
