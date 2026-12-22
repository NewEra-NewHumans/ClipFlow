/**
 * reels-dev-batch-planner.js
 * Smart Audio × Visual Material Pairing & Conversational AI Planner
 * for VideoKit's Developer Batch Builder modal.
 *
 * Works in both Browser (`window.ReelsDevBatchPlanner`) and Node.js (`module.exports`)
 * with zero external dependencies.
 */
(function (root) {
    'use strict';

    function _seededRand(seed) {
        let s = (Number(seed) || 20261217) % 2147483647;
        if (s <= 0) s += 2147483646;
        return () => {
            s = (s * 16807) % 2147483647;
            return (s - 1) / 2147483646;
        };
    }

    function _shortTitle(str, maxLen = 28) {
        const s = String(str || '').trim();
        if (!s || s.length <= maxLen) return s;
        return s.slice(0, maxLen).trim();
    }

    function _makeUniqueTabName(desired, usedNames) {
        let base = String(desired || '').trim() || '新建标签';
        if (base.length > 48) base = base.slice(0, 48).trim();
        if (!usedNames.has(base)) {
            usedNames.add(base);
            return base;
        }
        let n = 2;
        while (n < 999) {
            const cand = `${base} (${n})`.slice(0, 48);
            if (!usedNames.has(cand)) {
                usedNames.add(cand);
                return cand;
            }
            n++;
        }
        return `${base}_${Date.now()}`;
    }

    /**
     * Collect visual files from one or more material sets in the requested sequence.
     * @param {Array} sets
     * @param {'cycle'|'sequential'|'interleave'|'shuffle'} strategy
     * @param {number} seed
     * @returns {Array<{name:string,path:string,setName?:string,dirPath?:string}>}
     */
    function mergeVisualFilesFromMaterialSets(sets, strategy = 'cycle', seed = 20261217) {
        const validSets = (Array.isArray(sets) ? sets : [])
            .filter(s => s && Array.isArray(s.visualFiles) && s.visualFiles.length > 0);
        if (validSets.length === 0) return [];

        const taggedLists = validSets.map(s =>
            s.visualFiles.map(vf => ({
                ...vf,
                setName: s.folderName || vf.setName || '',
                dirPath: s.dirPath || vf.dirPath || '',
            }))
        );

        let merged = [];
        if (strategy === 'interleave' && taggedLists.length > 1) {
            const maxLen = Math.max(...taggedLists.map(l => l.length));
            for (let i = 0; i < maxLen; i++) {
                for (let sIdx = 0; sIdx < taggedLists.length; sIdx++) {
                    if (i < taggedLists[sIdx].length) merged.push(taggedLists[sIdx][i]);
                }
            }
        } else {
            merged = taggedLists.flat();
        }

        if (strategy === 'shuffle' && merged.length > 1) {
            const rand = _seededRand(seed);
            const arr = merged.slice();
            for (let i = arr.length - 1; i > 0; i--) {
                const j = Math.floor(rand() * (i + 1));
                [arr[i], arr[j]] = [arr[j], arr[i]];
            }
            return arr;
        }
        return merged;
    }

    /**
     * Build a mixed-voice folder clone when mixing multiple audio sets for an extra tab
     * while strictly keeping row sequence / CSV structure aligned.
     */
    function buildMixedAudioFolderEntry(audioFolders, seed = 20261217) {
        const valid = (Array.isArray(audioFolders) ? audioFolders : []).filter(Boolean);
        if (valid.length === 0) return null;
        if (valid.length === 1) return valid[0];

        const base = valid[0];
        const maxLen = Math.max(
            ...valid.map(f => (Array.isArray(f.mediaItems) ? f.mediaItems.length : 0)),
            1
        );
        const rand = _seededRand(seed);
        const mixedItems = [];
        let prevIdx = -1;

        for (let r = 0; r < maxLen; r++) {
            let candidates = valid.map((_, i) => i).filter(i => i !== prevIdx);
            if (candidates.length === 0) candidates = valid.map((_, i) => i);
            const chosenIdx = candidates[Math.floor(rand() * candidates.length)];
            prevIdx = chosenIdx;
            const chosenFolder = valid[chosenIdx];
            const srcItems = Array.isArray(chosenFolder.mediaItems) ? chosenFolder.mediaItems : [];
            const baseItem = (base.mediaItems && base.mediaItems[r]) || srcItems[r] || srcItems[r % Math.max(1, srcItems.length)];
            const chosenItem = srcItems[r] || srcItems[r % Math.max(1, srcItems.length)] || baseItem;
            if (!chosenItem && !baseItem) continue;
            mixedItems.push({
                ...(chosenItem || baseItem),
                // Preserve canonical baseName/fileName when available so CSV row lookup matches identically
                baseName: (baseItem && baseItem.baseName) || (chosenItem && chosenItem.baseName) || `item_${r + 1}`,
                fileName: (baseItem && baseItem.fileName) || (chosenItem && chosenItem.fileName) || `item_${r + 1}.mp4`,
            });
        }

        const voiceLabels = valid.map(f => f.folderName).slice(0, 3).join('+');
        return {
            ...base,
            folderName: `混音(${_shortTitle(voiceLabels, 18)})`,
            mediaItems: mixedItems,
        };
    }

    /**
     * Inject paired visual materials into a resolved folder plan without mutating the source plan.
     * Supports assigning single visual clip per row (looping cleanly if clips < rows)
     * as well as preserving audio/SRT/TXT links.
     */
    function attachVisualMaterialsToPlan(basePlan, materialSets, opts = {}) {
        const plan = { ...basePlan };
        const strategy = opts.visualStrategy || 'cycle';
        const seed = Number(opts.seed) || 20261217;
        const visualPool = mergeVisualFilesFromMaterialSets(materialSets, strategy, seed);

        if (visualPool.length === 0) {
            return {
                ...plan,
                materialLabel: plan.visualCount > 0 ? `同目录 (${plan.visualCount}🎬)` : '未配背景素材',
                materialDirPaths: [],
            };
        }

        const baseRows = Array.isArray(basePlan.plannedRows) ? basePlan.plannedRows : [];
        const rows = [];

        if (baseRows.length > 0) {
            for (let idx = 0; idx < baseRows.length; idx++) {
                const row = baseRows[idx];
                const vf = visualPool[idx % visualPool.length];
                const baseMedia = row.media
                    ? { ...row.media, visualFile: vf }
                    : {
                        baseName: row.suggestedName || _baseStem(vf.name) || `${plan.folderName}_${idx + 1}`,
                        fileName: `${row.suggestedName || _baseStem(vf.name) || `${plan.folderName}_${idx + 1}`}.mp4`,
                        visualFile: vf,
                        audioFile: null,
                        srtFile: null,
                        txtFile: null,
                    };
                if (opts.useClipPool && visualPool.length > 1) {
                    baseMedia.bgClipPool = visualPool.map(v => v.path);
                    baseMedia.bgClipOrder = strategy === 'shuffle' ? 'random' : 'sequential';
                }
                rows.push({
                    ...row,
                    media: baseMedia,
                });
            }
        } else {
            // Visual-only fallback if plan has neither audio nor copy rows
            visualPool.forEach((vf, idx) => {
                const stem = _baseStem(vf.name) || `${plan.folderName}_${idx + 1}`;
                rows.push({
                    media: {
                        baseName: stem,
                        fileName: `${stem}.mp4`,
                        visualFile: vf,
                        audioFile: null,
                        srtFile: null,
                        txtFile: null,
                    },
                    text: '',
                    title: '',
                });
            });
        }

        const validMatNames = (Array.isArray(materialSets) ? materialSets : [])
            .filter(s => s && Array.isArray(s.visualFiles) && s.visualFiles.length > 0)
            .map(s => s.folderName)
            .filter(Boolean);
        const matLabel = validMatNames.length > 1
            ? `混配 ${validMatNames.length} 套 (${validMatNames.slice(0, 2).join('+')}${validMatNames.length > 2 ? '等' : ''} · ${visualPool.length}🎬)`
            : `${validMatNames[0] || '散装素材'} (${visualPool.length}🎬)`;

        const visualCount = rows.filter(r => Boolean(r.media && r.media.visualFile)).length;
        const audioCount = rows.filter(r => Boolean(r.media && r.media.audioFile)).length;

        return {
            ...plan,
            plannedRows: rows,
            mediaCount: rows.filter(r => Boolean(r.media)).length,
            visualCount,
            audioCount,
            materialLabel: matLabel,
            materialDirPaths: (Array.isArray(materialSets) ? materialSets : []).map(s => s.dirPath).filter(Boolean),
            firstSnippet: plan.firstSnippet || (rows.find(r => r.text)?.text || '').replace(/\s+/g, ' ').slice(0, 48),
        };
    }

    function _baseStem(name) {
        return String(name || '').replace(/\.[^.]+$/, '');
    }

    /**
     * Compose the complete list of Developer Batch Builder tab plans combining:
     *  - `audioFolders`: scanned audio / CSV folders (`folderEntries`)
     *  - `materialSets`: scanned visual background folders / loose clip bundles (`materialEntries`)
     *  - `resolvePlanFn`: `(folderData, opts) => basePlan`
     */
    function composeDevAudioMaterialPlans(audioFolders, materialSets, resolvePlanFn, resolveOpts = {}, pairingCfg = {}) {
        const audios = Array.isArray(audioFolders) ? audioFolders.filter(Boolean) : [];
        const mats = Array.isArray(materialSets)
            ? materialSets.filter(s => s && Array.isArray(s.visualFiles) && s.visualFiles.length > 0)
            : [];
        const pairMode = pairingCfg.pairMode || 'auto_smart'; // 'auto_smart' | 'fit_audio_tabs' | 'cartesian_all' | 'custom_ai'
        const visualStrategy = pairingCfg.visualStrategy || 'cycle';
        const extraAudioStrategy = pairingCfg.extraAudioStrategy || 'cycle'; // 'cycle' | 'mix_voices'
        const seed = Number(pairingCfg.seed) || 20261217;
        const getPresetForKey = typeof pairingCfg.getPresetForKey === 'function'
            ? pairingCfg.getPresetForKey
            : () => ({});
        const usedTabNames = new Set();

        // Pure material mode when no audio/CSV folders are added yet
        if (audios.length === 0 && mats.length === 0) return [];
        if (audios.length === 0 && mats.length > 0) {
            return mats.map((m, idx) => {
                const pseudoFolder = {
                    dirPath: m.dirPath || `mat_${idx}`,
                    folderName: m.folderName || `素材组_${idx + 1}`,
                    mediaItems: m.visualFiles.map(vf => ({
                        baseName: _baseStem(vf.name),
                        fileName: `${_baseStem(vf.name)}.mp4`,
                        visualFile: vf,
                        audioFile: null,
                        srtFile: null,
                        txtFile: null,
                    })),
                    csvFiles: Array.isArray(m.csvFiles) ? m.csvFiles : [],
                };
                const base = resolvePlanFn(pseudoFolder, resolveOpts);
                const merged = attachVisualMaterialsToPlan(base, [m], { visualStrategy, seed: seed + idx });
                const planKey = `matonly::${m.dirPath || idx}`;
                return {
                    ...merged,
                    planKey,
                    audioSourceLabel: '无音频(纯视觉)',
                    folderName: _makeUniqueTabName(merged.folderName, usedTabNames),
                    ...getPresetForKey(planKey, merged),
                };
            });
        }

        // Standard audio-only / combined-folder mode when no separate Step 1-B materials exist
        if (mats.length === 0) {
            return audios.map((a, idx) => {
                const base = resolvePlanFn(a, resolveOpts);
                const planKey = a.dirPath || `audio::${idx}`;
                return {
                    ...base,
                    planKey,
                    audioSourceLabel: a.folderName,
                    materialLabel: base.visualCount > 0 ? `同目录 (${base.visualCount}🎬)` : '未配背景素材',
                    materialDirPaths: [],
                    folderName: _makeUniqueTabName(base.folderName, usedTabNames),
                    ...getPresetForKey(planKey, base),
                };
            });
        }

        const buildPairSlot = (slot, slotIdx) => {
            const aIdx = Math.max(0, Math.min(audios.length - 1, Number(slot.audioIndex) || 0));
            const audioFolder = slot.mixAllVoices
                ? buildMixedAudioFolderEntry(audios, seed + slotIdx * 97)
                : audios[aIdx];
            const matList = (Array.isArray(slot.materialIndices) ? slot.materialIndices : [])
                .map(mi => mats[mi])
                .filter(Boolean);
            const effStrategy = slot.visualStrategy || (matList.length > 1 && visualStrategy === 'cycle' ? 'interleave' : visualStrategy);

            const base = resolvePlanFn(audioFolder, resolveOpts);
            const desiredTab = slot.tabName
                || (matList.length === 1 && !slot.keepPlainAudioName
                    ? `${_shortTitle(audioFolder.folderName, 20)} × ${_shortTitle(matList[0].folderName, 20)}`
                    : audioFolder.folderName);

            const merged = attachVisualMaterialsToPlan(base, matList, {
                visualStrategy: effStrategy,
                seed: seed + slotIdx * 31,
                useClipPool: Boolean(slot.useClipPool),
            });
            const planKey = slot.planKey || `${audioFolder.dirPath}::${matList.map(m => m.dirPath || m.folderName).join('+')}`;
            const basePresets = getPresetForKey(planKey, merged);
            return {
                ...merged,
                planKey,
                folderName: _makeUniqueTabName(desiredTab, usedTabNames),
                audioSourceLabel: slot.mixAllVoices ? `混音(${audios.length}套)` : audioFolder.folderName,
                assignedAudioIndex: aIdx,
                assignedMatIndices: slot.materialIndices || [],
                ...basePresets,
                ...(slot.subtitlePreset ? { subtitlePreset: slot.subtitlePreset } : {}),
                ...(slot.scrollPreset ? { scrollPreset: slot.scrollPreset } : {}),
                ...(slot.introPreset ? { introPreset: slot.introPreset } : {}),
                ...(slot.stickerKind ? { stickerKind: slot.stickerKind } : {}),
            };
        };

        // Mode 4: Custom AI slots
        if (pairMode === 'custom_ai' && Array.isArray(pairingCfg.customSlots) && pairingCfg.customSlots.length > 0) {
            return pairingCfg.customSlots.map((slot, sIdx) => buildPairSlot(slot, sIdx));
        }

        // Mode 3: Full Cartesian A × M
        if (pairMode === 'cartesian_all') {
            const slots = [];
            for (let ai = 0; ai < audios.length; ai++) {
                for (let mi = 0; mi < mats.length; mi++) {
                    slots.push({
                        audioIndex: ai,
                        materialIndices: [mi],
                        planKey: `cart::${audios[ai].dirPath}::${mats[mi].dirPath || mi}`,
                    });
                }
            }
            return slots.map((s, idx) => buildPairSlot(s, idx));
        }

        // Mode 2: Fit strictly inside A audio tabs, distributing excess materials across them
        if (pairMode === 'fit_audio_tabs') {
            const buckets = audios.map(() => []);
            mats.forEach((_, mi) => {
                buckets[mi % audios.length].push(mi);
            });
            return audios.map((_, ai) => {
                const matIndices = buckets[ai];
                return buildPairSlot({
                    audioIndex: ai,
                    materialIndices: matIndices,
                    keepPlainAudioName: true,
                    visualStrategy: matIndices.length > 1 && visualStrategy === 'cycle' ? 'interleave' : visualStrategy,
                    planKey: `fit::${audios[ai].dirPath}`,
                }, ai);
            });
        }

        // Mode 1 (Default): auto_smart
        // - If only 1 material set (or loose clip pack): every audio tab shares that material pool (keeps A tabs)
        // - If M <= A: 1-to-1 cycling materials across the A audio tabs (keeps A tabs)
        // - If M > A: expand to M tabs so EVERY material set has its own full tab (cycling/mixing audios onto extra tabs)
        if (mats.length === 1 || mats.length <= audios.length) {
            return audios.map((a, ai) => {
                const mi = mats.length === 1 ? 0 : (ai % mats.length);
                return buildPairSlot({
                    audioIndex: ai,
                    materialIndices: [mi],
                    tabName: mats.length === 1
                        ? a.folderName
                        : `${_shortTitle(a.folderName, 20)} × ${_shortTitle(mats[mi].folderName, 20)}`,
                    planKey: `smart::${a.dirPath}::${mats[mi].dirPath || mi}`,
                }, ai);
            });
        }

        // M > A (e.g., 3 audio sets + 4 or 5 material sets -> 4 or 5 complete tabs covering every material set)
        return mats.map((m, mi) => {
            const isExtra = mi >= audios.length;
            const useMixVoices = isExtra && extraAudioStrategy === 'mix_voices';
            const ai = mi % audios.length;
            return buildPairSlot({
                audioIndex: ai,
                mixAllVoices: useMixVoices,
                materialIndices: [mi],
                tabName: useMixVoices
                    ? `${_shortTitle(m.folderName, 22)} × 混音`
                    : `${_shortTitle(audios[ai].folderName, 20)} × ${_shortTitle(m.folderName, 20)}`,
                planKey: `smart::${mi}::${audios[ai].dirPath}::${m.dirPath || mi}`,
            }, mi);
        });
    }

    function _parseNumListFromSegment(seg, maxBound) {
        const out = [];
        const nums = String(seg || '').match(/\d+/g) || [];
        for (const token of nums) {
            const v = parseInt(token, 10);
            if (v >= 1 && v <= maxBound && !out.includes(v - 1)) {
                out.push(v - 1);
            }
        }
        return out;
    }

    /**
     * Conversational AI NLU Planner for Developer Batch Builder.
     * Turns natural Chinese / English instructions (e.g. "3套音频配4套素材，用AE圣诞开场并对齐字幕")
     * into an actionable pairing & preset plan immediately without requiring external API keys.
     */
    function parseDevBatchAiPrompt(promptText, context = {}) {
        const raw = String(promptText || '').trim();
        const lower = raw.toLowerCase();
        const audios = Array.isArray(context.audioFolders) ? context.audioFolders : [];
        const mats = Array.isArray(context.materialSets) ? context.materialSets : [];
        const loadedA = audios.length;
        const loadedM = mats.length;

        if (!raw) {
            return {
                ok: false,
                reply: '请输入或说出你想怎么规划音频、素材和特效风格（比如：“我有3套音频配4套素材，每套素材都建一页，用AE高级圣诞开场并自动对齐字幕”）。',
            };
        }

        // 1. Extract mentioned audio / material counts
        const audioCntM = raw.match(/(\d+)\s*(?:套|组|个|份)?\s*(?:音频|声音|配音|口播|人声)/);
        const matCntM = raw.match(/(\d+)\s*(?:套|组|个|份)?\s*(?:背景)?(?:素材|视频|画面|片段)/);
        const reqA = audioCntM ? parseInt(audioCntM[1], 10) : loadedA;
        const reqM = matCntM ? parseInt(matCntM[1], 10) : loadedM;

        // 2. Detect explicit per-audio assignments: "第1套配素材1和2，第2套配素材3..."
        const customSlots = [];
        const explicitRegex = /(?:第\s*(\d+)\s*(?:套|组)?\s*(?:音频|声音)?|(?:音频|a)\s*(\d+))\s*(?:配|用|对应|绑定|结合|接|搭)\s*(?:背景)?(?:素材|视频|画面)?\s*([0-9\s,、和与及+到~至-]+)/gi;
        let em;
        const usedExplicitAudioIdx = new Set();
        while ((em = explicitRegex.exec(raw)) !== null) {
            const aOneBased = parseInt(em[1] || em[2], 10);
            const aIdx = aOneBased - 1;
            const boundM = Math.max(loadedM, reqM || 10);
            let matSeg = em[3] || '';
            // Support range like "1到3" or "1-3" if present
            const rangeM = matSeg.match(/(\d+)\s*(?:到|至|~|-)\s*(\d+)/);
            let matIndices = [];
            if (rangeM) {
                const startN = parseInt(rangeM[1], 10);
                const endN = parseInt(rangeM[2], 10);
                if (startN >= 1 && endN >= startN && endN <= boundM) {
                    for (let k = startN; k <= endN; k++) matIndices.push(k - 1);
                }
            }
            if (matIndices.length === 0) {
                matIndices = _parseNumListFromSegment(matSeg, boundM);
            }
            if (aIdx >= 0 && matIndices.length > 0 && !usedExplicitAudioIdx.has(aIdx)) {
                usedExplicitAudioIdx.add(aIdx);
                customSlots.push({
                    audioIndex: aIdx,
                    materialIndices: matIndices,
                    keepPlainAudioName: true,
                    visualStrategy: matIndices.length > 1 ? 'interleave' : 'cycle',
                });
            }
        }

        // 3. Determine pairing strategy
        const wantsCartesian = /全排列|交叉组合|两两组合|全部组合|交错组合|笛卡尔/.test(raw)
            || (reqA >= 2 && reqM >= 2 && new RegExp(`(?:一共|共|生成|做)\\s*${reqA * reqM}\\s*(?:个|套|页)`).test(raw));
        const wantsFitInAudioTabs = /只建\s*\d+\s*(?:个|套|页)|保持(?:原有|现有|原来)?(?:\s*\d+\s*个)?音频页|只保留\s*\d+\s*(?:个|页)|混配进(?:原有|现有|上面|这)?\s*\d*\s*(?:个|套)?|塞进\s*\d*\s*(?:个|页)|不要多建/.test(raw);
        const wantsMixVoices = /混音|混合音频|随机音色|多音色|穿插声音/.test(raw);

        let pairMode = 'auto_smart';
        if (customSlots.length > 0) pairMode = 'custom_ai';
        else if (wantsCartesian) pairMode = 'cartesian_all';
        else if (wantsFitInAudioTabs) pairMode = 'fit_audio_tabs';
        else pairMode = 'auto_smart';

        // If user provided fewer assignments than loaded audios, fill remaining audios cleanly
        if (pairMode === 'custom_ai' && loadedA > 0) {
            const validCustom = customSlots
                .filter(s => s.audioIndex < loadedA)
                .map(s => ({
                    ...s,
                    materialIndices: s.materialIndices.filter(mi => mi < Math.max(loadedM, 0)),
                }))
                .filter(s => s.materialIndices.length > 0);
            customSlots.length = 0;
            validCustom.forEach(s => customSlots.push(s));
            if (customSlots.length === 0) {
                pairMode = 'auto_smart';
            } else if (loadedM > 0) {
                for (let ai = 0; ai < loadedA; ai++) {
                    if (!customSlots.some(s => s.audioIndex === ai)) {
                        customSlots.push({
                            audioIndex: ai,
                            materialIndices: [ai % loadedM],
                            keepPlainAudioName: true,
                            visualStrategy: 'cycle',
                        });
                    }
                }
                customSlots.sort((a, b) => a.audioIndex - b.audioIndex);
            }
        }

        // 4. Visual clip assignment strategy
        let visualStrategy = 'cycle';
        if (/穿插|混配|交替|轮流/.test(raw)) visualStrategy = 'interleave';
        else if (/打乱|随机素材|随机画面|乱序/.test(raw)) visualStrategy = 'shuffle';

        // 5. Presets (AE Christmas intro, subtitle, scroll, sticker)
        const presetOverrides = {};
        const presetDescriptions = [];

        if (/AE\s*(?:高级)?\s*圣诞|圣诞\s*AE|圣诞片头|圣诞特效开场/.test(lower) || /AE圣诞/.test(raw)) {
            presetOverrides.introMode = 'random_per_tab';
            presetOverrides.introCat = 'xmas_ae';
            presetDescriptions.push('开场效果设为「🎬 AE高级圣诞」每页随机');
        } else if (/不要开场|无开场|清空开场|去掉开场/.test(raw)) {
            presetOverrides.introMode = 'clear';
            presetDescriptions.push('清空开场效果');
        } else if (/跨年.*开场|新年.*开场|2027.*开场/.test(raw)) {
            presetOverrides.introMode = 'random_per_tab';
            presetOverrides.introCat = 'nye_2027';
            presetDescriptions.push('开场效果设为「跨年2027」每页随机');
        } else if (/圣诞.*开场|开场.*圣诞/.test(raw)) {
            presetOverrides.introMode = 'random_per_tab';
            presetOverrides.introCat = 'xmas_ae';
            presetDescriptions.push('开场效果设为「🎬 AE高级圣诞」每页随机');
        } else if (/开场.*随机|随机.*开场|片头.*随机/.test(raw)) {
            presetOverrides.introMode = 'random_per_tab';
            presetOverrides.introCat = 'ALL';
            presetDescriptions.push('开场效果每页随机');
        }

        if (/t字幕.*随机|随机.*t字幕|字幕.*不同|全部随机|全随机/.test(lower)) {
            presetOverrides.subtitleMode = 'random_per_tab';
            presetOverrides.subtitleCat = /圣诞/.test(raw) ? '圣诞' : 'ALL';
            presetDescriptions.push(`T字幕预设每页随机${presetOverrides.subtitleCat !== 'ALL' ? `(${presetOverrides.subtitleCat})` : ''}`);
        }
        if (/滚动.*随机|随机.*滚动|全部随机|全随机/.test(raw)) {
            presetOverrides.scrollMode = 'random_per_tab';
            presetOverrides.scrollCat = 'ALL';
            presetDescriptions.push('滚动预设每页随机');
        }
        if (/不要小图标|无小图标|清空小图标/.test(raw)) {
            presetOverrides.stickerMode = 'clear';
            presetDescriptions.push('清空小图标');
        } else if (/本地\s*gif.*图标|本地动图/.test(lower)) {
            presetOverrides.stickerMode = 'random_per_tab';
            presetOverrides.stickerCat = '__local_gif__';
            presetDescriptions.push('小图标使用本地GIF收藏随机');
        } else if (/圣诞.*(?:小图标|图标|贴纸)|(?:小图标|图标|贴纸).*圣诞/.test(raw)) {
            presetOverrides.stickerMode = 'random_per_tab';
            presetOverrides.stickerCat = '圣诞经典';
            presetDescriptions.push('小图标设为「圣诞经典」每页随机');
        } else if (/(?:小图标|图标|贴纸).*随机|随机.*(?:小图标|图标|贴纸)|全部随机|全随机/.test(raw)) {
            presetOverrides.stickerMode = 'random_per_tab';
            presetOverrides.stickerCat = 'ALL';
            presetDescriptions.push('小图标每页随机');
        }

        if (/写到?人声[- ]?断行|断行文案列/.test(raw)) presetOverrides.targetCol = 'txtContent';
        else if (/写到?配音文案|tts文案/.test(lower)) presetOverrides.targetCol = 'ttsText';
        else if (/写到?覆层|卡片内容|弹窗内容/.test(raw)) presetOverrides.targetCol = 'overlay_body';
        else if (/滚动正文|滚动字幕正文/.test(raw)) presetOverrides.targetCol = 'scroll_body';

        // 6. Alignment & Execution flags
        const autoAlign = /对齐|听译|识音|顺便对齐|全部对齐/.test(raw);
        let alignSrc = 'smart';
        if (/用(?:背景)?视频对齐|强制视频对齐/.test(raw)) alignSrc = 'video';
        else if (/用(?:人声|音频)对齐|强制人声对齐/.test(raw)) alignSrc = 'audio';
        const autoExecute = /直接(?:一键)?创建并|马上创建并|立刻建页|直接跑|不用问直接建/.test(raw);

        // 7. Compute human-readable explanation & missing-folder reminders
        const effA = loadedA > 0 ? loadedA : reqA;
        const effM = loadedM > 0 ? loadedM : reqM;
        let plannedTabEstimate = effA;
        let modeDesc = '';
        if (pairMode === 'custom_ai') {
            plannedTabEstimate = customSlots.length;
            modeDesc = `按你的点名搭配生成 ${plannedTabEstimate} 个精准标签页（支持单页混配多套素材）`;
        } else if (pairMode === 'cartesian_all') {
            plannedTabEstimate = Math.max(1, effA) * Math.max(1, effM);
            modeDesc = `交叉全排列组合（${effA} 音频 × ${effM} 素材 = ${plannedTabEstimate} 个标签页）`;
        } else if (pairMode === 'fit_audio_tabs') {
            plannedTabEstimate = Math.max(1, effA);
            modeDesc = `保留严格 ${effA} 个音频标签页，将全部 ${effM} 套背景素材均匀混配穿插分摊进去`;
        } else if (effM > effA && effA > 0) {
            plannedTabEstimate = effM;
            modeDesc = `全素材覆盖（${effA} 套音频 ${wantsMixVoices ? '随机多音色混配' : '顺序循环复配'} 到全部 ${effM} 套素材 = 生成 ${effM} 个标签页，每套素材都不浪费）`;
        } else if (effM === 1 && effA > 0) {
            plannedTabEstimate = effA;
            modeDesc = `全部 ${effA} 个音频标签页共享并循环匹配这 1 组背景素材`;
        } else {
            plannedTabEstimate = Math.max(effA, effM, 1);
            modeDesc = `${effA} 套音频与 ${effM} 套素材顺序对应配对`;
        }

        const gaps = [];
        if (loadedA === 0) {
            gaps.push(`左侧「音频/文案组」尚未放文件夹（请拖入你的 ${reqA || 3} 套音频文件夹）`);
        } else if (audioCntM && reqA > loadedA) {
            gaps.push(`你提到 ${reqA} 套音频，当前已放 ${loadedA} 套；可继续追加 ${reqA - loadedA} 套`);
        }
        if (loadedM === 0 && (matCntM || /素材|视频|画面/.test(raw))) {
            gaps.push(`右侧「背景素材组」尚未放素材（可拖入 ${reqM || 4} 套素材文件夹或直接拖几个视频进来）`);
        } else if (matCntM && reqM > loadedM && loadedM > 0) {
            gaps.push(`你提到 ${reqM} 套素材，当前已放 ${loadedM} 套，已先按现有 ${loadedM} 套规划；再拖入 ${reqM - loadedM} 套会自动同步刷新`);
        }

        const lines = [
            `✨ **规划已就绪**：${modeDesc}`,
            presetDescriptions.length > 0 ? `🎨 **视觉与特效**：${presetDescriptions.join('；')}` : '',
            autoAlign ? `🎙️ **字幕对齐**：推荐点击右下角「⚡ 一键创建 + 全部对齐字幕」（音源：${alignSrc === 'video' ? '背景视频' : (alignSrc === 'audio' ? '人声音频' : '智能')}）` : '',
            gaps.length > 0 ? `⚠️ **温馨提醒**：${gaps.join('；')}` : '✅ 素材与音频已就位，可直接看下方预演表，满意点 **「⚡ 一键创建 + 全部对齐字幕」** 即可！',
        ].filter(Boolean);

        return {
            ok: true,
            pairMode,
            customSlots,
            extraAudioStrategy: wantsMixVoices ? 'mix_voices' : 'cycle',
            visualStrategy,
            presetOverrides,
            autoAlign,
            alignSrc,
            autoExecute,
            plannedTabEstimate,
            missingHints: gaps,
            reply: lines.join('\n'),
        };
    }

    const api = {
        mergeVisualFilesFromMaterialSets,
        buildMixedAudioFolderEntry,
        attachVisualMaterialsToPlan,
        composeDevAudioMaterialPlans,
        parseDevBatchAiPrompt,
    };

    if (root && typeof root === 'object') {
        root.ReelsDevBatchPlanner = api;
    }
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof window !== 'undefined' ? window : globalThis);
