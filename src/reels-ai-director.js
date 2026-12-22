/**
 * reels-ai-director.js — VideoKit 内置「🤖 AI 制片导演 & 20 宫格 9:16 真实效果预览墙」
 *
 * 与后端 electron/services/ai-director.js 及外部 MCP 服务 bin/videokit-mcp-server.cjs 互通：
 *   - 支持拖入/选择 20 套素材（单视频或子文件夹片段池）-> 看图生成 20 篇不重样北美祷告词
 *   - 支持「🔥 爆款一键续贴」：从当前工作区任选一条任务或粘贴爆款文案裂变 N 条姊妹篇
 *   - 按画面实测明暗度自动匹配 24 套不重样视觉配方 + 5 项 AI 自动质检与防撞色自愈
 *   - 毫秒级生成 20 宫格 9:16 真实 Canvas 合成预览墙（单条一键换样式、改词、动态试播、续贴）
 *   - 一键接收外部 MCP AI 助手交片（🤖 AI助手交片待审）、一键批量导出 MP4 与回填表格 CSV 清单
 */
(function () {
    'use strict';

    const _aidState = {
        mode: 'fresh', // 'fresh' | 'sequel' | 'handoff'
        contentSource: localStorage.getItem('vk_aidir_content_source') || 'ai', // 'ai' | 'audio_folder' | 'workspace_project'
        folderPath: localStorage.getItem('vk_aidir_last_folder') || '',
        setMaterialFolders: [],
        mediaPaths: [],
        audioFolderPath: localStorage.getItem('vk_aidir_last_audio_folder') || '',
        setCount: Number(localStorage.getItem('vk_aidir_last_sets') || 1) || 1,
        count: Number(localStorage.getItem('vk_aidir_last_count') || 20) || 20,
        aspectRatio: localStorage.getItem('vk_aidir_aspect_ratio') || '9:16',
        setStyleMode: localStorage.getItem('vk_aidir_set_style_mode') || 'per_set_distinct',
        exactCount: true,
        theme: localStorage.getItem('vk_aidir_last_theme') || '北美平安家庭守护 · 风雪庇护、身心医治与晚祷祝福',
        layoutFamily: localStorage.getItem('vk_aidir_last_family') || 'mixed',
        voiceProvider: localStorage.getItem('vk_aidir_last_voice') || 'edge',
        noVoiceDurationSec: 10,
        seedTitle: '',
        seedText: '',
        seedRecipeId: '',
        sequelStyleStrategy: 'family_variants',
        catalog: null,
        sets: [], // [{ setIndex, setNumber, setName, recipeName, styleMode, materialStats, qaSummary, tasks }]
        activeSetIndex: 0,
        tasks: [],
        qaSummary: null,
        renderedFrameDataUrls: new Map(), // task.id -> data:image/jpeg;base64,...
        busy: false,
        chatOpen: localStorage.getItem('vk_aidir_chat_open') !== '0',
        chatBusy: false,
        chatInputDraft: '',
        pendingImageDataUrl: '',
        lastImitatedRecipe: null,
        lastTouchedIndices: [],
        quickSuggestions: [
            '✨ 生成2套，每套20条平安祷告',
            '🖼️ 粘贴(Ctrl+V)爆款截图让我调参模仿',
            '🧠 记住：祷告词结尾必须带 Amen.',
        ],
        chatHistory: [
            {
                role: 'assistant',
                content: '您好！我是可不断学习升级的 **AI 制片导演** 🎬。\n• **多套智能拆装**：说 *“给我做 3 套，每套 20 个”*（第 1 套 20 个素材、第 2 套只有 10 个素材也能自动循环补齐！）\n• **直接喂音频/旧工程**：上方选现成音频包或沿用当前工作区工程，换新素材直接出多套！\n• **看参考截图调参模仿**：直接 **`Ctrl+V` 粘贴截图** 或点 📎 传图，我自动反推参数模仿效果！\n• **越用越懂您**：调满意后说 *“记住这套风格叫圣诞爆款”*，我会永久学会并支持导出团队升级包！',
                touched: [],
            },
        ],
    };

    function _formatChatBubbleHtml(rawText) {
        return _esc(rawText)
            .replace(/\*\*([^*]+)\*\*/g, '<strong style="color:#f8fafc;">$1</strong>')
            .replace(/\*([^*]+)\*/g, '<em style="color:#bae6fd;font-style:normal;">$1</em>')
            .replace(/\n/g, '<br>');
    }

    function _esc(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    async function _apiPost(endpoint, payload = {}) {
        if (typeof window.apiFetch === 'function') {
            const resp = await window.apiFetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            const data = await resp.json();
            if (!resp.ok || data?.error) {
                throw new Error(data?.error || data?.message || `请求失败 (${endpoint})`);
            }
            return data;
        }
        if (window.electronAPI && typeof window.electronAPI.apiCall === 'function') {
            return await window.electronAPI.apiCall(endpoint, payload);
        }
        throw new Error('后端 API 通道未就绪');
    }

    let _sharedCanvasRenderer = null;
    function _getCanvasRenderer() {
        if (!_sharedCanvasRenderer && typeof window.ReelsCanvasRenderer === 'function') {
            _sharedCanvasRenderer = new window.ReelsCanvasRenderer();
        }
        return _sharedCanvasRenderer;
    }

    function _getAspectDims(aspectKey, taskW = 0, taskH = 0) {
        const w = Number(taskW) || 0;
        const h = Number(taskH) || 0;
        if (w > 0 && h > 0) {
            if (w > h * 1.15) return { key: '16:9', w, h, cvW: 480, cvH: 270 };
            if (Math.abs(w - h) <= Math.max(w, h) * 0.14) return { key: '1:1', w, h, cvW: 360, cvH: 360 };
            if (h / w < 1.45) return { key: '4:5', w, h, cvW: 320, cvH: 400 };
            return { key: '9:16', w, h, cvW: 360, cvH: 640 };
        }
        const k = String(aspectKey || '9:16').trim();
        if (k === '16:9') return { key: '16:9', w: 1920, h: 1080, cvW: 480, cvH: 270 };
        if (k === '1:1') return { key: '1:1', w: 1080, h: 1080, cvW: 360, cvH: 360 };
        if (k === '4:5') return { key: '4:5', w: 1080, h: 1350, cvW: 320, cvH: 400 };
        return { key: '9:16', w: 1080, h: 1920, cvW: 360, cvH: 640 };
    }

    /**
     * Render a genuine aspect-matched composite frame of a task onto <canvas>
     * (supports 9:16 1080×1920, 16:9 1920×1080, 1:1 1080×1080, 4:5 1080×1350)
     * using its real extracted video keyframe + ReelsOverlay + ReelsCanvasRenderer!
     */
    async function _renderTaskCompositePreview(canvasEl, task) {
        if (!canvasEl || !task) return '';
        const dims = _getAspectDims(task.aspectRatio || _aidState.aspectRatio, task.targetWidth, task.targetHeight);
        const virtW = dims.w;
        const virtH = dims.h;
        const W = dims.cvW;
        const H = dims.cvH;
        canvasEl.width = W;
        canvasEl.height = H;
        const ctx = canvasEl.getContext('2d');
        if (!ctx) return '';

        ctx.clearRect(0, 0, W, H);
        const meta = task._aiDirectorMeta || {};

        // 1. Background Video Keyframe (or atmospheric gradient fallback)
        let drewBg = false;
        if (meta.thumbDataUrl && meta.thumbDataUrl.startsWith('data:image/')) {
            try {
                const img = new Image();
                await new Promise((resolve, reject) => {
                    img.onload = resolve;
                    img.onerror = reject;
                    img.src = meta.thumbDataUrl;
                });
                const sw = img.naturalWidth || W;
                const sh = img.naturalHeight || H;
                const scale = Math.max(W / sw, H / sh);
                const dw = sw * scale;
                const dh = sh * scale;
                ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
                drewBg = true;
            } catch (_) {}
        }
        if (!drewBg) {
            const isBright = meta.materialBrightness === 'bright';
            const grad = ctx.createLinearGradient(0, 0, 0, H);
            grad.addColorStop(0, isBright ? '#cbd5e1' : '#0f172a');
            grad.addColorStop(0.5, isBright ? '#94a3b8' : '#1e293b');
            grad.addColorStop(1, isBright ? '#64748b' : '#090d16');
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, W, H);
        }

        // Choose climax sample timestamp (~38% into video so scroll/typewriter/karaoke is mid-highlight!)
        const totalDur = Math.max(4, Number(task.voiceDuration || task.noVoiceDurationSec || 10));
        const sampleTime = Math.min(totalDur - 0.4, Math.max(1.8, totalDur * 0.36));

        // 2. Render Overlays & Subtitles in true virtual coordinate space (virtW × virtH)
        ctx.save();
        ctx.scale(W / virtW, H / virtH);

        if (Array.isArray(task.overlays) && typeof window.ReelsOverlay?.drawOverlay === 'function') {
            for (const rawOv of task.overlays) {
                if (!rawOv) continue;
                const ovCopy = JSON.parse(JSON.stringify(rawOv));
                ovCopy._exporting = true; // hide selection dashed guides
                window.ReelsOverlay.drawOverlay(ctx, ovCopy, sampleTime, virtW, virtH);
            }
        }

        if (!task.hideSubtitles && task.subtitleStyle && !task.subtitleStyle.sub_hidden) {
            const renderer = _getCanvasRenderer();
            if (renderer && typeof renderer.renderSubtitle === 'function') {
                const segs = Array.isArray(task.segments) ? task.segments : [];
                const activeSeg = segs.find(s => sampleTime >= s.start && sampleTime <= s.end) || segs[Math.min(1, segs.length - 1)] || segs[0];
                if (activeSeg) {
                    renderer.ctx = ctx;
                    const segTime = Math.max(activeSeg.start + 0.15, Math.min(activeSeg.end - 0.05, sampleTime));
                    const hasKinetic = task.subtitleStyle.anim_in_type === 'kinetic_glow_stack'
                        && typeof renderer.renderKineticGlowBackdrop === 'function';
                    if (hasKinetic) renderer.renderKineticGlowBackdrop(task.subtitleStyle, virtW, virtH);
                    renderer.renderSubtitle(task.subtitleStyle, activeSeg, segTime, virtW, virtH, false, hasKinetic);
                }
            }
        }

        ctx.restore();

        try {
            const dataUrl = canvasEl.toDataURL('image/jpeg', 0.84);
            _aidState.renderedFrameDataUrls.set(task.id, dataUrl);
            return dataUrl;
        } catch (_) {
            return '';
        }
    }

    function _injectStyles() {
        if (document.getElementById('vk-aidir-styles')) return;
        const st = document.createElement('style');
        st.id = 'vk-aidir-styles';
        st.textContent = `
            #vk-aidir-modal {
                position: fixed; inset: 0; z-index: 10060;
                background: rgba(3, 7, 18, 0.86); backdrop-filter: blur(8px);
                display: flex; align-items: center; justify-content: center;
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
            }
            .vk-aidir-shell {
                width: min(1440px, 96vw); height: min(920px, 94vh);
                background: linear-gradient(160deg, #0b1120 0%, #0f172a 100%);
                border: 1px solid rgba(56, 189, 248, 0.38); border-radius: 14px;
                box-shadow: 0 28px 80px rgba(0, 0, 0, 0.85);
                display: flex; flex-direction: column; overflow: hidden; color: #f1f5f9;
            }
            .vk-aidir-grid {
                display: grid;
                grid-template-columns: repeat(auto-fill, minmax(228px, 1fr));
                gap: 14px; padding: 14px 18px;
            }
            .vk-aidir-card {
                background: rgba(15, 23, 42, 0.92);
                border: 1px solid rgba(148, 163, 184, 0.24);
                border-radius: 11px; overflow: hidden;
                display: flex; flex-direction: column;
                transition: transform 0.14s ease, border-color 0.14s ease;
            }
            .vk-aidir-card:hover {
                border-color: rgba(56, 189, 248, 0.72);
                transform: translateY(-2px);
            }
            .vk-aidir-card.unselected { opacity: 0.48; }
            @keyframes vkAidirPulse {
                0% { box-shadow: 0 0 0 0 rgba(56, 189, 248, 0.85); border-color: #38bdf8; }
                60% { box-shadow: 0 0 0 8px rgba(56, 189, 248, 0); border-color: #38bdf8; }
                100% { box-shadow: 0 0 0 0 rgba(56, 189, 248, 0); border-color: rgba(56, 189, 248, 0.55); }
            }
            .vk-aidir-card.vk-aidir-card-touched {
                border-color: #38bdf8;
                animation: vkAidirPulse 1.4s ease-out 2;
            }
            .vk-aidir-chat-pane {
                width: 345px; flex-shrink: 0;
                background: rgba(9, 13, 24, 0.94);
                border-right: 1px solid rgba(56, 189, 248, 0.24);
                display: flex; flex-direction: column; min-height: 0;
            }
            .vk-aidir-chip {
                padding: 3px 9px; border-radius: 999px; font-size: 11px;
                background: rgba(14, 165, 233, 0.14);
                border: 1px solid rgba(56, 189, 248, 0.38);
                color: #bae6fd; cursor: pointer; white-space: nowrap;
                transition: background 0.12s ease;
            }
            .vk-aidir-chip:hover {
                background: rgba(14, 165, 233, 0.3); color: #fff;
            }
            .vk-aidir-canvas-wrap {
                position: relative; width: 100%; aspect-ratio: 9 / 16;
                background: #050811; overflow: hidden; cursor: pointer;
            }
            .vk-aidir-canvas-wrap canvas {
                width: 100%; height: 100%; display: block; object-fit: cover;
            }
            .vk-aidir-pill {
                padding: 2px 7px; border-radius: 999px; font-size: 10.5px; font-weight: 700;
                display: inline-flex; align-items: center; gap: 3px;
            }
        `;
        document.head.appendChild(st);
    }

    function _collectWorkspaceSeedCandidates() {
        const list = [];
        const tasks = Array.isArray(window._reelsState?.tasks) ? window._reelsState.tasks : [];
        tasks.forEach((t, i) => {
            const scrollText = Array.isArray(t?.overlays)
                ? (t.overlays.find(o => o?.type === 'scroll')?.content || '')
                : '';
            const segText = Array.isArray(t?.segments) ? t.segments.map(s => s.text).join(' ') : '';
            const text = String(t?.ttsText || t?.aiScript || scrollText || segText || '').trim();
            if (!text) return;
            list.push({
                idx: i,
                label: `#${i + 1} ${t.baseName || '任务'} — ${text.slice(0, 42)}...`,
                title: t?._aiDirectorMeta?.prayerTitle || '',
                text,
                recipeId: t?._aiDirectorMeta?.recipeId || '',
            });
        });
        return list;
    }

    window.openReelsAiDirectorModal = async function (initialOpts = {}) {
        _injectStyles();
        document.getElementById('vk-aidir-modal')?.remove();

        if (initialOpts.mode) _aidState.mode = initialOpts.mode;
        if (initialOpts.seedText) _aidState.seedText = initialOpts.seedText;

        try {
            _aidState.catalog = await _apiPost('ai-director/catalog', {});
        } catch (err) {
            console.warn('[AIDirector] 加载预设目录失败:', err);
            _aidState.catalog = { families: [], recipes: [], voices: [], hasGeminiKeys: false, pendingHandoffs: { items: [] } };
        }

        const modal = document.createElement('div');
        modal.id = 'vk-aidir-modal';
        document.body.appendChild(modal);

        const renderModalShell = () => {
            const handoffItems = _aidState.catalog?.pendingHandoffs?.items || [];
            const families = _aidState.catalog?.families?.length
                ? _aidState.catalog.families
                : [
                    { id: 'mixed', label: '🎨 五大爆款家族智能混搭（推荐 · 20条不重样）' },
                    { id: 'team_flat_prayer_card', label: '📚 团队平铺祈祷模板库（34套 · Batch-Reels 同款）' },
                    { id: 'ae_cinematic_scroll', label: '🎬 AE 电影滚屏 + 顶部信仰小图标' },
                    { id: 'prayer_board_scroll', label: '📜 北美祈祷画板长卷轴' },
                    { id: 'fixed_quote_card', label: '💬 固定显示「小话」祈祷卡' },
                    { id: 'kinetic_t_subtitle', label: '✨ 高对比大字逐词 T 字幕' },
                ];
            const workspaceSeeds = _collectWorkspaceSeedCandidates();
            const hasMultiSets = Array.isArray(_aidState.sets) && _aidState.sets.length > 1;
            const activeSet = hasMultiSets ? (_aidState.sets[_aidState.activeSetIndex] || _aidState.sets[0]) : null;
            const selectedCount = _aidState.tasks.filter(t => t.selected !== false).length;
            const totalMultiSelectedCount = hasMultiSets
                ? _aidState.sets.reduce((sum, s) => sum + (s.tasks || []).filter(t => t.selected !== false).length, 0)
                : selectedCount;
            const qa = activeSet?.qaSummary || _aidState.qaSummary;
            const memSum = _aidState.catalog?.memorySummary || { learnedStylesCount: 0, learnedRulesCount: 0, viralBenchmarksCount: 0 };
            const totalMemCount = (memSum.learnedStylesCount || 0) + (memSum.learnedRulesCount || 0) + (memSum.viralBenchmarksCount || 0);
            const matSummary = _aidState.setMaterialFolders.length > 0
                ? `已独立指定 ${_aidState.setMaterialFolders.length} 个套系目录（不足套自动循环补齐）`
                : (_aidState.mediaPaths.length > 0
                    ? `已选 ${_aidState.mediaPaths.length} 个独立文件`
                    : (_aidState.folderPath ? `目录: ${_aidState.folderPath}` : '尚未选择素材目录（支持单视频 / 按套子目录，不够自动循环补齐）'));

            modal.innerHTML = `
                <div class="vk-aidir-shell">
                    <!-- Header -->
                    <div style="padding:11px 18px;background:rgba(15,23,42,0.95);border-bottom:1px solid rgba(56,189,248,0.25);display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
                            <span style="font-size:15.5px;font-weight:800;color:#f8fafc;">🤖 AI 制片导演 & 多套效果预览墙</span>
                            <div style="display:flex;gap:5px;background:rgba(2,6,23,0.7);padding:3px;border-radius:999px;border:1px solid rgba(148,163,184,0.2);">
                                <button type="button" class="aidir-mode-tab" data-mode="fresh" style="padding:4px 11px;border-radius:999px;font-size:11.5px;font-weight:700;border:none;cursor:pointer;background:${_aidState.mode === 'fresh' ? 'linear-gradient(135deg,#0ea5e9,#2563eb)' : 'transparent'};color:${_aidState.mode === 'fresh' ? '#fff' : '#cbd5e1'};">✨ 多套/差异化制片</button>
                                <button type="button" class="aidir-mode-tab" data-mode="sequel" style="padding:4px 11px;border-radius:999px;font-size:11.5px;font-weight:700;border:none;cursor:pointer;background:${_aidState.mode === 'sequel' ? 'linear-gradient(135deg,#f59e0b,#ea580c)' : 'transparent'};color:${_aidState.mode === 'sequel' ? '#fff' : '#cbd5e1'};">🔥 爆款一键续贴</button>
                                <button type="button" class="aidir-mode-tab" data-mode="handoff" style="padding:4px 11px;border-radius:999px;font-size:11.5px;font-weight:700;border:none;cursor:pointer;background:${_aidState.mode === 'handoff' ? 'linear-gradient(135deg,#10b981,#059669)' : 'transparent'};color:${_aidState.mode === 'handoff' ? '#fff' : '#cbd5e1'};">📂 外部AI交片 (${handoffItems.length})</button>
                            </div>
                            <span style="font-size:11px;color:${_aidState.catalog?.hasGeminiKeys ? '#4ade80' : '#fbbf24'};">
                                ${_aidState.catalog?.hasGeminiKeys ? '🟢 Gemini 多模态视觉+对话已就绪' : '🟡 本地模式（填 Gemini Key 可开全视觉反推模仿）'}
                            </span>
                        </div>
                        <div style="display:flex;align-items:center;gap:7px;">
                            <button type="button" id="aidir-memory-btn" style="padding:5px 10px;font-size:11.5px;font-weight:700;background:rgba(245,158,11,0.18);border:1px solid rgba(251,191,36,0.5);color:#fde68a;border-radius:7px;cursor:pointer;" title="管理 AI 导演学会的专属样式、长期偏好规则与爆款母版库，支持导出/导入团队知识包升级">🧠 AI训练库 (${totalMemCount})</button>
                            <button type="button" id="aidir-toggle-chat-btn" style="padding:5px 10px;font-size:11.5px;font-weight:700;background:${_aidState.chatOpen ? 'rgba(14,165,233,0.28)' : 'rgba(255,255,255,0.07)'};border:1px solid ${_aidState.chatOpen ? '#38bdf8' : 'rgba(255,255,255,0.2)'};color:#f8fafc;border-radius:7px;cursor:pointer;" title="展开或收起左侧 AI 导演实时聊天指挥栏">💬 对话导演 ${_aidState.chatOpen ? '▾' : '▸'}</button>
                            <button type="button" id="aidir-copy-mcp-btn" style="padding:5px 10px;font-size:11.5px;font-weight:700;background:rgba(139,92,246,0.2);border:1px solid rgba(167,139,250,0.55);color:#ddd6fe;border-radius:7px;cursor:pointer;" title="复制标准 MCP Server 配置（9个工具），让 Antigravity / Claude / Cursor / OpenClaw 直接操控 VideoKit">🔌 外部MCP</button>
                            <button type="button" id="aidir-close-btn" style="background:none;border:none;color:#94a3b8;font-size:20px;cursor:pointer;padding:0 4px;">✕</button>
                        </div>
                    </div>

                    <!-- Config Controls -->
                    ${_aidState.mode === 'handoff' ? `
                        <div style="padding:14px 18px;background:rgba(15,23,42,0.65);border-bottom:1px solid rgba(148,163,184,0.16);display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
                            <div style="font-size:12.5px;color:#cbd5e1;">
                                💡 外部 AI 助手（Antigravity / Claude / Cursor / OpenClaw）通过 <code>videokit-mcp</code> 制作并质检的工程会自动存放在此，点击即可直接展开 20 宫格效果预览墙审核导出：
                            </div>
                            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                                <select id="aidir-handoff-select" style="min-width:300px;padding:6px 10px;background:#090d16;border:1px solid #334155;border-radius:7px;color:#f8fafc;font-size:12px;">
                                    ${handoffItems.length === 0
                                        ? '<option value="">暂无待审外部 AI 交片（可点右上角「🔌 接入外部 AI 助手」）</option>'
                                        : handoffItems.map(it => `<option value="${_esc(it.id)}">${_esc(it.name)} (${it.taskCount || 0}条 · ${_esc((it.updatedAt || '').slice(0, 16).replace('T', ' '))})</option>`).join('')}
                                </select>
                                <button type="button" id="aidir-load-handoff-btn" ${handoffItems.length === 0 ? 'disabled' : ''} style="padding:6px 14px;font-size:12px;font-weight:700;background:linear-gradient(135deg,#10b981,#059669);border:1px solid #34d399;color:#fff;border-radius:7px;cursor:pointer;">👁️ 展开预览墙验收</button>
                            </div>
                        </div>
                    ` : `
                        <div style="padding:12px 18px;background:rgba(15,23,42,0.68);border-bottom:1px solid rgba(148,163,184,0.16);display:flex;flex-direction:column;gap:9px;">
                            <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
                                <span style="font-size:12px;font-weight:700;color:#7dd3fc;">① 素材与套数:</span>
                                <button type="button" id="aidir-pick-folder-btn" style="padding:4px 10px;font-size:11.5px;font-weight:700;background:rgba(14,165,233,0.2);border:1px solid rgba(56,189,248,0.55);color:#bae6fd;border-radius:6px;cursor:pointer;" title="选总目录：里面放「套1_20个 / 套2_10个」子目录或平铺视频，素材不够自动循环补齐">📂 选素材目录</button>
                                <button type="button" id="aidir-add-set-folder-btn" style="padding:4px 9px;font-size:11px;background:rgba(16,185,129,0.16);border:1px solid rgba(52,211,153,0.45);color:#a7f3d0;border-radius:6px;cursor:pointer;" title="分别添加第1套、第2套、第3套各自的素材文件夹">➕ 分套加目录${_aidState.setMaterialFolders.length > 0 ? `(${_aidState.setMaterialFolders.length})` : ''}</button>
                                ${_aidState.setMaterialFolders.length > 0 ? `<button type="button" id="aidir-clear-set-folders-btn" style="padding:3px 6px;font-size:10.5px;background:rgba(239,68,68,0.16);border:1px solid rgba(248,113,113,0.4);color:#fca5a5;border-radius:5px;cursor:pointer;">清</button>` : ''}
                                <button type="button" id="aidir-pick-files-btn" style="padding:4px 9px;font-size:11px;background:rgba(255,255,255,0.07);border:1px solid rgba(255,255,255,0.18);color:#e2e8f0;border-radius:6px;cursor:pointer;">🎬 选文件</button>
                                <span id="aidir-mat-summary" style="font-size:11px;color:#94a3b8;max-width:300px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${_esc(matSummary)}">${_esc(matSummary)}</span>
                                <div style="margin-left:auto;display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                                    <span style="font-size:11.5px;color:#cbd5e1;">做几套:</span>
                                    <input type="number" id="aidir-set-count-input" min="1" max="20" value="${_aidState.setCount}" style="width:46px;padding:3px 5px;background:#090d16;border:1px solid #334155;border-radius:6px;color:#fde68a;font-size:12px;text-align:center;font-weight:800;">
                                    <span style="font-size:11.5px;color:#cbd5e1;">× 每套条数:</span>
                                    <input type="number" id="aidir-count-input" min="1" max="100" value="${_aidState.count}" style="width:52px;padding:3px 5px;background:#090d16;border:1px solid #334155;border-radius:6px;color:#f8fafc;font-size:12px;text-align:center;font-weight:700;">
                                    <select id="aidir-aspect-select" style="padding:3px 7px;background:#090d16;border:1px solid rgba(56,189,248,0.45);border-radius:6px;color:#7dd3fc;font-size:11px;font-weight:700;" title="选择成片画幅比例（支持 9:16 竖屏、16:9 横屏、1:1 正方、4:5 竖方，切换即实时自适应重排）">
                                        <option value="9:16" ${_aidState.aspectRatio === '9:16' ? 'selected' : ''}>📱 9:16 竖屏</option>
                                        <option value="16:9" ${_aidState.aspectRatio === '16:9' ? 'selected' : ''}>🖥️ 16:9 横屏</option>
                                        <option value="1:1" ${_aidState.aspectRatio === '1:1' ? 'selected' : ''}>⬜ 1:1 正方</option>
                                        <option value="4:5" ${_aidState.aspectRatio === '4:5' ? 'selected' : ''}>🖼️ 4:5 竖方</option>
                                    </select>
                                    <select id="aidir-set-style-mode" style="padding:3px 7px;background:#090d16;border:1px solid #334155;border-radius:6px;color:#bae6fd;font-size:11px;" title="多套时的样式分配策略">
                                        <option value="per_set_distinct" ${_aidState.setStyleMode === 'per_set_distinct' ? 'selected' : ''}>套内统一 · 套间不同样式</option>
                                        <option value="every_video_distinct" ${_aidState.setStyleMode === 'every_video_distinct' ? 'selected' : ''}>每条视频都不同样式</option>
                                    </select>
                                    <label style="display:flex;align-items:center;gap:3px;font-size:11px;color:#6ee7b7;cursor:pointer;" title="某一套素材数量少于每套条数时（如第2套只有10个素材、每套要20条），自动循环补齐">
                                        <input type="checkbox" id="aidir-exact-count-chk" ${_aidState.exactCount ? 'checked' : ''} style="accent-color:#10b981;">不足自动循环补齐
                                    </label>
                                </div>
                            </div>

                            ${_aidState.mode === 'sequel' ? `
                                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 10px;background:rgba(245,158,11,0.1);border:1px solid rgba(251,191,36,0.35);border-radius:8px;">
                                    <span style="font-size:12px;font-weight:700;color:#fcd34d;">🔥 爆款母版:</span>
                                    ${workspaceSeeds.length > 0 ? `
                                        <select id="aidir-seed-picker" style="max-width:280px;padding:4px 8px;background:#090d16;border:1px solid #475569;border-radius:6px;color:#fde68a;font-size:11.5px;">
                                            <option value="">-- 从当前工作区选一条任务做母版 --</option>
                                            ${workspaceSeeds.map(s => `<option value="${s.idx}">${_esc(s.label)}</option>`).join('')}
                                        </select>
                                    ` : ''}
                                    <input type="text" id="aidir-seed-text" value="${_esc(_aidState.seedText)}" placeholder="粘贴历史爆款祷告词（AI 将保留其爆款节奏与情绪基因，裂变出全新不撞词姊妹篇）" style="flex:1;min-width:240px;padding:4px 9px;background:#090d16;border:1px solid #475569;border-radius:6px;color:#f8fafc;font-size:12px;">
                                    <select id="aidir-sequel-strategy" style="padding:4px 8px;background:#090d16;border:1px solid #475569;border-radius:6px;color:#e2e8f0;font-size:11.5px;">
                                        <option value="family_variants" ${_aidState.sequelStyleStrategy === 'family_variants' ? 'selected' : ''}>同家族不同配色变体 (推荐)</option>
                                        <option value="keep_winner" ${_aidState.sequelStyleStrategy === 'keep_winner' ? 'selected' : ''}>完全锁定同款样式</option>
                                    </select>
                                </div>
                            ` : ''}

                            <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
                                <span style="font-size:12px;font-weight:700;color:#7dd3fc;">② 音频/文案源:</span>
                                <select id="aidir-content-source-select" style="padding:4px 8px;background:#090d16;border:1px solid #334155;border-radius:6px;color:#f8fafc;font-size:11.5px;font-weight:700;">
                                    <option value="ai" ${_aidState.contentSource === 'ai' ? 'selected' : ''}>✨ AI 看图写新祷告词</option>
                                    <option value="audio_folder" ${_aidState.contentSource === 'audio_folder' ? 'selected' : ''}>🎙️ 直接喂现成音频文件夹 (.mp3/.wav + 可选SRT)</option>
                                    <option value="workspace_project" ${_aidState.contentSource === 'workspace_project' ? 'selected' : ''}>🗂️ 沿用当前工作区标签的音频与文案 (${(window._reelsState?.tasks || []).length}条)</option>
                                </select>
                                ${_aidState.contentSource === 'audio_folder' ? `
                                    <button type="button" id="aidir-pick-audio-folder-btn" style="padding:4px 10px;font-size:11.5px;font-weight:700;background:rgba(168,85,247,0.2);border:1px solid rgba(192,132,252,0.5);color:#e9d5ff;border-radius:6px;cursor:pointer;">🎙️ 选现成音频目录</button>
                                    <span style="font-size:11px;color:#c4b5fd;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${_esc(_aidState.audioFolderPath || '')}">${_esc(_aidState.audioFolderPath || '请选择含 MP3/WAV 的文件夹')}</span>
                                ` : ''}
                                ${_aidState.contentSource === 'ai' ? `
                                    <input type="text" id="aidir-theme-input" value="${_esc(_aidState.theme)}" placeholder="输入祷告主题，如：北美圣诞家庭守护、风雪平安、夜间医治助眠..." style="flex:1;min-width:190px;padding:4px 9px;background:#090d16;border:1px solid #334155;border-radius:6px;color:#f8fafc;font-size:12px;">
                                ` : `<span style="flex:1;font-size:11.5px;color:#94a3b8;">已锁定沿用现成音频/字幕轴，直接搭配新素材与多套样式生成</span>`}
                                <select id="aidir-family-select" style="padding:4px 8px;background:#090d16;border:1px solid #334155;border-radius:6px;color:#e2e8f0;font-size:11.5px;">
                                    ${families.map(f => `<option value="${_esc(f.id)}" ${_aidState.layoutFamily === f.id ? 'selected' : ''}>${_esc(f.label)}</option>`).join('')}
                                </select>
                                ${_aidState.contentSource === 'ai' ? `
                                    <select id="aidir-voice-select" style="padding:4px 8px;background:#090d16;border:1px solid #334155;border-radius:6px;color:#e2e8f0;font-size:11.5px;">
                                        <option value="edge" ${_aidState.voiceProvider === 'edge' ? 'selected' : ''}>🎙️ 微软北美多音色轮换</option>
                                        <option value="elevenlabs" ${_aidState.voiceProvider === 'elevenlabs' ? 'selected' : ''}>💎 ElevenLabs 配音</option>
                                        <option value="none" ${_aidState.voiceProvider === 'none' ? 'selected' : ''}>🔇 无语音定长小话 (10s)</option>
                                    </select>
                                ` : ''}
                                <button type="button" id="aidir-generate-btn" ${_aidState.busy ? 'disabled' : ''} style="padding:5px 15px;font-size:12px;font-weight:800;background:linear-gradient(135deg,#0ea5e9,#6366f1);border:1px solid #7dd3fc;color:#fff;border-radius:7px;cursor:pointer;box-shadow:0 4px 14px rgba(14,165,233,0.4);">
                                    ${_aidState.busy ? '⏳ AI 正在拆装+配样式+质检...' : (_aidState.setCount > 1 ? `🎬 一键生成 ${_aidState.setCount} 套预览墙` : '🎬 生成方案并出预览墙')}
                                </button>
                            </div>
                        </div>
                    `}

                    <!-- QA & Batch Toolbar -->
                    <div style="padding:8px 18px;background:rgba(2,6,23,0.75);border-bottom:1px solid rgba(148,163,184,0.14);display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;font-size:12px;">
                        <div id="aidir-status-line" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;color:#cbd5e1;">
                            ${qa
                                ? `<span class="vk-aidir-pill" style="background:rgba(16,185,129,0.2);border:1px solid rgba(52,211,153,0.5);color:#6ee7b7;">✅ 质检通过 ${qa.passed}/${qa.total}</span>
                                   ${qa.autoFixed > 0 ? `<span class="vk-aidir-pill" style="background:rgba(56,189,248,0.18);border:1px solid rgba(56,189,248,0.45);color:#7dd3fc;">🛡️ 亮景防撞色/时长自愈 ${qa.autoFixed} 条</span>` : ''}
                                   <span style="color:#94a3b8;">质检均分 <b>${qa.avgScore}</b> · 已勾选 <b>${selectedCount}</b> 条准备交付</span>`
                                : '<span>👆 选择素材目录后点击「🎬 生成方案并出预览墙」，3 秒即可在下方一屏审阅 20 套差异化祷告词与真实 9:16 视觉效果</span>'}
                            <span class="vk-aidir-pill" style="background:rgba(245,158,11,0.14);border:1px solid rgba(251,191,36,0.42);color:#fde68a;" title="AI 部署导出与交付工程默认附带小署名，使用 ElevenLabs 配音时自动加注 elevenlabs.io">🏷️ 默认署名: 右上 AI-Generated (Audio &amp; Visuals) · 右下 videokit${_aidState.voiceProvider === 'elevenlabs' ? ' · 左下 elevenlabs.io' : '（ElevenLabs自动加 elevenlabs.io）'}</span>
                        </div>
                        ${_aidState.tasks.length > 0 ? `
                            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                                <button type="button" id="aidir-sel-all-btn" style="padding:3px 9px;font-size:11px;background:rgba(255,255,255,0.07);border:1px solid rgba(255,255,255,0.16);color:#e2e8f0;border-radius:5px;cursor:pointer;">全选</button>
                                <button type="button" id="aidir-sel-none-btn" style="padding:3px 9px;font-size:11px;background:rgba(255,255,255,0.07);border:1px solid rgba(255,255,255,0.16);color:#e2e8f0;border-radius:5px;cursor:pointer;">全不选</button>
                                <button type="button" id="aidir-reshuffle-all-btn" style="padding:3px 10px;font-size:11px;font-weight:700;background:rgba(168,85,247,0.18);border:1px solid rgba(192,132,252,0.45);color:#e9d5ff;border-radius:5px;cursor:pointer;" title="保留所有已生成的配音和祷告词，一键为全部卡片重新洗牌换一套视觉配方">🎲 全部重洗样式</button>
                                <button type="button" id="aidir-save-sheet-img-btn" style="padding:3px 10px;font-size:11px;background:rgba(14,165,233,0.18);border:1px solid rgba(56,189,248,0.45);color:#bae6fd;border-radius:5px;cursor:pointer;">🖼️ 存20宫格质检大图</button>
                                <button type="button" id="aidir-export-csv-btn" style="padding:3px 10px;font-size:11px;background:rgba(16,185,129,0.18);border:1px solid rgba(52,211,153,0.45);color:#a7f3d0;border-radius:5px;cursor:pointer;">📊 导出回填表格 CSV</button>
                            </div>
                        ` : ''}
                    </div>

                    <!-- Split Workspace: Left Chat Copilot + Right 20-Grid 9:16 Preview Wall -->
                    <div style="flex:1;display:flex;min-height:0;overflow:hidden;">
                        ${_aidState.chatOpen ? `
                            <aside class="vk-aidir-chat-pane">
                                <div style="padding:8px 12px;border-bottom:1px solid rgba(148,163,184,0.14);display:flex;align-items:center;justify-content:space-between;">
                                    <span style="font-size:12px;font-weight:800;color:#7dd3fc;">💬 跟 AI 导演对话改片</span>
                                    <button type="button" id="aidir-chat-clear-btn" style="background:none;border:none;color:#64748b;font-size:11px;cursor:pointer;" title="清空对话记录">🧹 清空</button>
                                </div>
                                <div id="aidir-chat-messages" style="flex:1;overflow-y:auto;padding:11px 12px;display:flex;flex-direction:column;gap:9px;">
                                    ${_aidState.chatHistory.map(msg => msg.role === 'user' ? `
                                        <div style="align-self:flex-end;max-width:88%;padding:8px 11px;border-radius:11px 11px 3px 11px;background:linear-gradient(135deg,#0284c7,#2563eb);color:#fff;font-size:12px;line-height:1.48;word-break:break-word;">
                                            ${msg.imageDataUrl ? `<img src="${msg.imageDataUrl}" style="max-width:140px;max-height:190px;border-radius:6px;margin-bottom:5px;display:block;border:1px solid rgba(255,255,255,0.35);">` : ''}
                                            ${_esc(msg.content)}
                                        </div>
                                    ` : `
                                        <div style="align-self:flex-start;max-width:93%;padding:9px 11px;border-radius:11px 11px 11px 3px;background:rgba(30,41,59,0.88);border:1px solid rgba(148,163,184,0.22);color:#e2e8f0;font-size:12px;line-height:1.52;word-break:break-word;">
                                            <div>${_formatChatBubbleHtml(msg.content)}</div>
                                            ${msg.imitatedRecipe ? `
                                                <button type="button" class="aidir-train-imitated-btn" style="margin-top:7px;padding:4px 10px;font-size:11px;font-weight:700;background:rgba(245,158,11,0.22);border:1px solid rgba(251,191,36,0.6);color:#fde68a;border-radius:6px;cursor:pointer;">🧠 永久记住这套模仿样式（训练入库）</button>
                                            ` : ''}
                                            ${Array.isArray(msg.touched) && msg.touched.length > 0 ? `
                                                <div style="margin-top:6px;font-size:10.5px;color:#38bdf8;font-weight:700;">
                                                    🎯 已联动刷新：${msg.touched.length > 8 ? `共 ${msg.touched.length} 张卡片` : msg.touched.map(i => `#${String(i + 1).padStart(2, '0')}`).join(', ')}
                                                </div>
                                            ` : ''}
                                        </div>
                                    `).join('')}
                                    ${_aidState.chatBusy ? `
                                        <div style="align-self:flex-start;padding:8px 11px;border-radius:10px;background:rgba(15,23,42,0.9);border:1px dashed rgba(56,189,248,0.45);color:#7dd3fc;font-size:11.5px;">
                                            ⏳ AI 导演正在分析并重绘预览墙...
                                        </div>
                                    ` : ''}
                                </div>
                                ${_aidState.pendingImageDataUrl ? `
                                    <div style="margin:0 10px 4px;padding:6px 8px;background:rgba(14,165,233,0.16);border:1px solid rgba(56,189,248,0.45);border-radius:8px;display:flex;align-items:center;gap:8px;">
                                        <img src="${_aidState.pendingImageDataUrl}" style="width:36px;height:56px;object-fit:cover;border-radius:4px;border:1px solid rgba(255,255,255,0.3);">
                                        <div style="flex:1;font-size:11px;color:#bae6fd;line-height:1.35;">🖼️ <b>已附参考截图</b><br>点发送即自动反推参数模仿</div>
                                        <button type="button" id="aidir-clear-ref-img-btn" style="background:none;border:none;color:#fca5a5;font-size:14px;cursor:pointer;">✕</button>
                                    </div>
                                ` : ''}
                                <div style="padding:7px 10px 4px;border-top:1px solid rgba(148,163,184,0.12);display:flex;gap:5px;flex-wrap:wrap;">
                                    ${(_aidState.quickSuggestions || []).map(sug => `
                                        <button type="button" class="vk-aidir-chip aidir-quick-chip" data-prompt="${_esc(sug)}">${_esc(sug)}</button>
                                    `).join('')}
                                </div>
                                <div style="padding:7px 10px 10px;display:flex;gap:5px;align-items:flex-end;">
                                    <input type="file" id="aidir-ref-img-input" accept="image/*" style="display:none;">
                                    <button type="button" id="aidir-pick-ref-img-btn" title="上传或直接 Ctrl+V 粘贴爆款效果截图，让 AI 自动调参模仿" style="height:48px;padding:0 9px;font-size:15px;background:rgba(255,255,255,0.08);border:1px solid rgba(148,163,184,0.3);color:#bae6fd;border-radius:8px;cursor:pointer;">🖼️</button>
                                    <textarea id="aidir-chat-input" rows="2" placeholder="打字指挥 或 Ctrl+V 粘贴参考截图模仿效果 (Enter发送)" style="flex:1;resize:none;padding:7px 9px;background:#020617;border:1px solid #334155;border-radius:8px;color:#f8fafc;font-size:12px;line-height:1.42;outline:none;">${_esc(_aidState.chatInputDraft || '')}</textarea>
                                    <button type="button" id="aidir-chat-send-btn" ${_aidState.chatBusy ? 'disabled' : ''} style="height:48px;padding:0 12px;font-size:12px;font-weight:800;background:linear-gradient(135deg,#0ea5e9,#6366f1);border:1px solid #7dd3fc;color:#fff;border-radius:8px;cursor:pointer;">发送</button>
                                </div>
                            </aside>
                        ` : ''}

                        <div style="flex:1;display:flex;flex-direction:column;min-width:0;min-height:0;">
                            ${hasMultiSets ? `
                                <div style="padding:7px 16px;background:rgba(15,23,42,0.82);border-bottom:1px solid rgba(56,189,248,0.2);display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
                                    <span style="font-size:11.5px;font-weight:800;color:#fcd34d;">📦 分套切换 (${_aidState.sets.length}套共${totalMultiSelectedCount}条):</span>
                                    ${_aidState.sets.map((st, sIdx) => {
                                        const isAct = sIdx === _aidState.activeSetIndex;
                                        const looped = st.materialStats?.loopedFillCount > 0;
                                        return `<button type="button" class="aidir-set-tab" data-set-idx="${sIdx}" style="padding:4px 10px;border-radius:999px;font-size:11px;font-weight:${isAct ? '800' : '600'};background:${isAct ? 'linear-gradient(135deg,#0ea5e9,#2563eb)' : 'rgba(30,41,59,0.85)'};border:1px solid ${isAct ? '#7dd3fc' : 'rgba(148,163,184,0.3)'};color:${isAct ? '#fff' : '#cbd5e1'};cursor:pointer;" title="${_esc(st.materialStats?.summary || '')}">
                                            ${_esc(st.setName)} (${st.tasks.length}条${looped ? ` · 🔁补${st.materialStats.loopedFillCount}` : ''})
                                        </button>`;
                                    }).join('')}
                                    ${activeSet?.materialStats?.summary ? `<span style="margin-left:auto;font-size:11px;color:#6ee7b7;">${_esc(activeSet.materialStats.summary)}</span>` : ''}
                                </div>
                            ` : ''}

                            <div id="aidir-grid-scroll" style="flex:1;overflow-y:auto;min-height:0;">
                                ${_aidState.tasks.length === 0 ? `
                                    <div style="height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#64748b;padding:36px;text-align:center;gap:10px;">
                                        <div style="font-size:44px;">🎬</div>
                                        <div style="font-size:15px;font-weight:700;color:#cbd5e1;">多套智能拆装 · 左聊右看 · 贴图模仿预览墙</div>
                                        <div style="font-size:12.5px;max-width:620px;line-height:1.6;">
                                            • <b>要几套出几套</b>：比如第 1 套 20 个素材、第 2 套只有 10 个素材，勾选「不足自动循环补齐」即可自动补满 20 条！<br>
                                            • <b>支持喂现成音频包 / 沿用当前工程</b>：无需重配音，直接换新素材与多套爆款风格！<br>
                                            • <b>贴截图调参模仿</b>：在左侧聊天框直接按 <b>Ctrl+V 粘贴爆款截图</b>，AI 自动反推参数模仿并可永久训练记忆！
                                        </div>
                                    </div>
                                ` : `
                                    <div class="vk-aidir-grid" style="${_aidState.aspectRatio === '16:9' ? 'grid-template-columns:repeat(auto-fill,minmax(310px,1fr));' : (_aidState.aspectRatio === '1:1' ? 'grid-template-columns:repeat(auto-fill,minmax(255px,1fr));' : '')}">
                                        ${_aidState.tasks.map((t, idx) => _renderCardHtml(t, idx)).join('')}
                                    </div>
                                `}
                            </div>
                        </div>
                    </div>

                    <!-- Footer Delivery Actions -->
                    <div style="padding:11px 18px;background:rgba(15,23,42,0.96);border-top:1px solid rgba(148,163,184,0.2);display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
                        <div style="font-size:11.5px;color:#94a3b8;">
                            💡 ${hasMultiSets ? `多套载入将自动在工作区建立 ${_aidState.sets.length} 个独立套系标签，互不串样式。` : '载入工作区后每条任务的独立样式都会锁定保护，点任意卡片「▶ 试播」直接看动态效果。'}
                        </div>
                        <div style="display:flex;align-items:center;gap:9px;flex-wrap:wrap;">
                            <button type="button" id="aidir-save-library-btn" ${_aidState.tasks.length === 0 ? 'disabled' : ''} style="padding:7px 13px;font-size:12px;font-weight:600;background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.2);color:#e2e8f0;border-radius:7px;cursor:pointer;">💾 存入「🗂️ 工程项目」</button>
                            <button type="button" id="aidir-send-workspace-btn" ${totalMultiSelectedCount === 0 ? 'disabled' : ''} style="padding:7px 15px;font-size:12.5px;font-weight:700;background:linear-gradient(135deg,#0284c7,#2563eb);border:1px solid #38bdf8;color:#fff;border-radius:7px;cursor:pointer;">📥 ${hasMultiSets ? `全部 ${_aidState.sets.length} 套载入工作区 (${totalMultiSelectedCount}条)` : `载入工作区精修 (${selectedCount}条)`}</button>
                            <button type="button" id="aidir-export-now-btn" ${totalMultiSelectedCount === 0 ? 'disabled' : ''} style="padding:7px 17px;font-size:12.5px;font-weight:800;background:linear-gradient(135deg,#10b981,#059669);border:1px solid #6ee7b7;color:#fff;border-radius:7px;cursor:pointer;box-shadow:0 4px 15px rgba(16,185,129,0.4);">🚀 确认导出 + 回填表格清单 (${totalMultiSelectedCount}条)</button>
                        </div>
                    </div>
                </div>
            `;

            _bindModalEvents();
            const chatListEl = modal.querySelector('#aidir-chat-messages');
            if (chatListEl) chatListEl.scrollTop = chatListEl.scrollHeight;
            _paintAllCardCanvases().then(() => {
                if (_aidState.lastTouchedIndices.length > 0 && _aidState.lastTouchedIndices.length < _aidState.tasks.length) {
                    const firstCard = modal.querySelector(`.vk-aidir-card[data-idx="${_aidState.lastTouchedIndices[0]}"]`);
                    firstCard?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
                }
            });
        };

        const _renderCardHtml = (task, idx) => {
            const meta = task._aiDirectorMeta || {};
            const qa = task._qaReport || {};
            const checked = task.selected !== false;
            const dur = Number(task.voiceDuration || task.noVoiceDurationSec || 10).toFixed(1);
            const brightIcon = meta.materialBrightness === 'bright'
                ? '☀️亮景'
                : (meta.materialBrightness === 'dark' ? '🌙暗景' : '🌤️中性');
            const qaColor = qa.status === 'warn'
                ? 'background:rgba(245,158,11,0.22);border:1px solid rgba(251,191,36,0.55);color:#fde68a;'
                : 'background:rgba(16,185,129,0.2);border:1px solid rgba(52,211,153,0.45);color:#6ee7b7;';

            const isTouched = Array.isArray(_aidState.lastTouchedIndices) && _aidState.lastTouchedIndices.includes(idx);
            const cardDims = _getAspectDims(task.aspectRatio || _aidState.aspectRatio, task.targetWidth, task.targetHeight);
            const introOv = Array.isArray(task.overlays) ? task.overlays.find(o => o && o.type === 'intro_countdown' && !o.disabled) : null;
            const stickerOv = Array.isArray(task.overlays) ? task.overlays.find(o => o && o.type === 'sticker' && !o.disabled) : null;
            const introTag = introOv ? (introOv.name || introOv.intro_style || introOv.intro_preset || task._introPresetId || '已配开场') : '';
            const stickerTag = stickerOv ? (stickerOv.name || stickerOv.sticker_kind || task._stickerKind || '已配图标') : '';
            return `
                <div class="vk-aidir-card ${checked ? '' : 'unselected'} ${isTouched ? 'vk-aidir-card-touched' : ''}" data-idx="${idx}">
                    <div class="vk-aidir-canvas-wrap" data-play-idx="${idx}" style="aspect-ratio:${cardDims.w}/${cardDims.h};" title="点击载入并动态试播第 #${idx + 1} 条 (${cardDims.key} ${cardDims.w}×${cardDims.h})">
                        <canvas id="aidir-cv-${idx}"></canvas>
                        <div style="position:absolute;top:7px;left:7px;right:7px;display:flex;align-items:center;justify-content:space-between;gap:4px;pointer-events:none;">
                            <label style="pointer-events:auto;display:inline-flex;align-items:center;gap:4px;padding:2px 7px;border-radius:999px;background:rgba(2,6,23,0.82);border:1px solid rgba(148,163,184,0.4);font-size:11px;font-weight:800;color:#f8fafc;cursor:pointer;" onclick="event.stopPropagation()">
                                <input type="checkbox" class="aidir-card-chk" data-idx="${idx}" ${checked ? 'checked' : ''} style="accent-color:#10b981;margin:0;">
                                #${String(idx + 1).padStart(2, '0')} · ${cardDims.key}
                            </label>
                            <span class="vk-aidir-pill" style="${qaColor}backdrop-filter:blur(4px);" title="${_esc((qa.autoFixes || []).join('；') || '5项质检全通过')}">${_esc(qa.badgeText || '✅ 质检通过')}</span>
                        </div>
                        <div style="position:absolute;bottom:7px;left:7px;right:7px;display:flex;align-items:center;justify-content:space-between;gap:4px;pointer-events:none;">
                            <span class="vk-aidir-pill" style="background:rgba(2,6,23,0.78);color:#bae6fd;">${brightIcon}${meta.reusedMaterial ? ' · 🔁循环补齐' : (meta.materialClipCount > 1 ? ` · ${meta.materialClipCount}段池` : '')}</span>
                            <span class="vk-aidir-pill" style="background:rgba(2,6,23,0.78);color:#e2e8f0;">⏱ ${dur}s</span>
                        </div>
                    </div>
                    <div style="padding:9px 10px;display:flex;flex-direction:column;gap:6px;flex:1;">
                        <div style="font-size:11.5px;font-weight:700;color:#7dd3fc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="${_esc(meta.recipeName || '')}">
                            ${_esc(meta.recipeName || meta.familyLabel || '差异化样式')}
                        </div>
                        ${(introTag || stickerTag) ? `
                            <div style="display:flex;gap:4px;flex-wrap:wrap;">
                                ${introTag ? `<span style="font-size:10px;padding:1px 6px;border-radius:4px;background:rgba(245,158,11,0.18);border:1px solid rgba(251,191,36,0.45);color:#fde68a;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${_esc(introTag)}">🎬 ${_esc(introTag)}</span>` : ''}
                                ${stickerTag ? `<span style="font-size:10px;padding:1px 6px;border-radius:4px;background:rgba(16,185,129,0.18);border:1px solid rgba(52,211,153,0.45);color:#86efac;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${_esc(stickerTag)}">🎄 ${_esc(stickerTag)}</span>` : ''}
                            </div>
                        ` : ''}
                        <div style="font-size:10.5px;color:#94a3b8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                            🎙️ ${_esc(meta.voiceLabel || '无声循环')}
                        </div>
                        <div style="font-size:11px;color:#cbd5e1;line-height:1.42;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;min-height:46px;" title="${_esc(task.ttsText || '')}">
                            ${_esc(task.ttsText || '')}
                        </div>
                        <div style="margin-top:auto;padding-top:4px;display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:4px;">
                            <button type="button" class="aidir-act-swap" data-idx="${idx}" style="padding:4px 0;font-size:10.5px;font-weight:700;background:rgba(168,85,247,0.18);border:1px solid rgba(192,132,252,0.45);color:#e9d5ff;border-radius:5px;cursor:pointer;" title="不改音频与文案，毫秒级换一套不撞色的新样式">🎲换样式</button>
                            <button type="button" class="aidir-act-edit" data-idx="${idx}" style="padding:4px 0;font-size:10.5px;background:rgba(255,255,255,0.07);border:1px solid rgba(255,255,255,0.16);color:#e2e8f0;border-radius:5px;cursor:pointer;" title="微调该条祷告标题与正文并即时刷新预览图">✍️改词</button>
                            <button type="button" class="aidir-act-sequel" data-idx="${idx}" style="padding:4px 0;font-size:10.5px;background:rgba(245,158,11,0.16);border:1px solid rgba(251,191,36,0.4);color:#fde68a;border-radius:5px;cursor:pointer;" title="以这条为爆款母版一键裂变续贴">🔥续贴</button>
                            <button type="button" class="aidir-act-play" data-idx="${idx}" style="padding:4px 0;font-size:10.5px;background:rgba(14,165,233,0.18);border:1px solid rgba(56,189,248,0.45);color:#bae6fd;border-radius:5px;cursor:pointer;" title="送入工作区并立即动态播放预览">▶试播</button>
                        </div>
                    </div>
                </div>
            `;
        };

        const _paintAllCardCanvases = async () => {
            for (let i = 0; i < _aidState.tasks.length; i++) {
                const cv = modal.querySelector(`#aidir-cv-${i}`);
                if (cv) {
                    await _renderTaskCompositePreview(cv, _aidState.tasks[i]);
                }
            }
        };

        const _syncFormValuesToState = () => {
            const scEl = modal.querySelector('#aidir-set-count-input');
            if (scEl) {
                _aidState.setCount = Math.max(1, Math.min(20, parseInt(scEl.value, 10) || 1));
                localStorage.setItem('vk_aidir_last_sets', String(_aidState.setCount));
            }
            const ssmEl = modal.querySelector('#aidir-set-style-mode');
            if (ssmEl) {
                _aidState.setStyleMode = ssmEl.value;
                localStorage.setItem('vk_aidir_set_style_mode', _aidState.setStyleMode);
            }
            const csEl = modal.querySelector('#aidir-content-source-select');
            if (csEl) {
                _aidState.contentSource = csEl.value;
                localStorage.setItem('vk_aidir_content_source', _aidState.contentSource);
            }
            const cntEl = modal.querySelector('#aidir-count-input');
            if (cntEl) {
                _aidState.count = Math.max(1, Math.min(100, parseInt(cntEl.value, 10) || 20));
                localStorage.setItem('vk_aidir_last_count', String(_aidState.count));
            }
            const arEl = modal.querySelector('#aidir-aspect-select');
            if (arEl) {
                _aidState.aspectRatio = arEl.value || '9:16';
                localStorage.setItem('vk_aidir_aspect_ratio', _aidState.aspectRatio);
            }
            const exEl = modal.querySelector('#aidir-exact-count-chk');
            if (exEl) _aidState.exactCount = Boolean(exEl.checked);
            const thEl = modal.querySelector('#aidir-theme-input');
            if (thEl) {
                _aidState.theme = thEl.value.trim();
                localStorage.setItem('vk_aidir_last_theme', _aidState.theme);
            }
            const famEl = modal.querySelector('#aidir-family-select');
            if (famEl) {
                _aidState.layoutFamily = famEl.value;
                localStorage.setItem('vk_aidir_last_family', _aidState.layoutFamily);
            }
            const vcEl = modal.querySelector('#aidir-voice-select');
            if (vcEl) {
                _aidState.voiceProvider = vcEl.value;
                localStorage.setItem('vk_aidir_last_voice', _aidState.voiceProvider);
            }
            const sdEl = modal.querySelector('#aidir-seed-text');
            if (sdEl) _aidState.seedText = sdEl.value.trim();
            const stEl = modal.querySelector('#aidir-sequel-strategy');
            if (stEl) _aidState.sequelStyleStrategy = stEl.value;
        };

        const _openMemoryManagerModal = async () => {
            let memData = { learnedStyles: [], learnedRules: [], viralBenchmarks: [] };
            try {
                const res = await _apiPost('ai-director/memory/get', {});
                if (res?.memory) memData = res.memory;
            } catch (_) {}

            const dlg = document.createElement('div');
            dlg.style.cssText = 'position:fixed;inset:0;z-index:10090;background:rgba(0,0,0,0.78);display:flex;align-items:center;justify-content:center;';
            const renderMem = () => {
                dlg.innerHTML = `
                    <div style="width:min(760px,94vw);max-height:86vh;background:#0f172a;border:1px solid rgba(251,191,36,0.55);border-radius:12px;padding:18px;color:#f8fafc;display:flex;flex-direction:column;gap:12px;overflow:hidden;">
                        <div style="display:flex;align-items:center;justify-content:space-between;">
                            <div style="font-size:15px;font-weight:800;color:#fde68a;">🧠 AI 导演可训练成长记忆库（可随时升级 & 导出给团队复用）</div>
                            <button type="button" id="aidir-mem-close" style="background:none;border:none;color:#94a3b8;font-size:18px;cursor:pointer;">✕</button>
                        </div>
                        <div style="display:flex;gap:8px;flex-wrap:wrap;">
                            <input type="text" id="aidir-mem-new-rule" placeholder="教给 AI 一条长期偏好规则，如：祷告词结尾必须带 Amen. / 尽量不用纯白裸字..." style="flex:1;min-width:260px;padding:6px 10px;background:#020617;border:1px solid #334155;border-radius:7px;color:#f8fafc;font-size:12px;">
                            <button type="button" id="aidir-mem-add-rule-btn" style="padding:6px 13px;font-size:12px;font-weight:700;background:#d97706;border:1px solid #fbbf24;color:#fff;border-radius:7px;cursor:pointer;">➕ 训练新规则</button>
                            <button type="button" id="aidir-mem-export-btn" style="padding:6px 11px;font-size:11.5px;background:rgba(14,165,233,0.18);border:1px solid rgba(56,189,248,0.45);color:#bae6fd;border-radius:7px;cursor:pointer;">📤 导出AI知识包</button>
                            <button type="button" id="aidir-mem-import-btn" style="padding:6px 11px;font-size:11.5px;background:rgba(16,185,129,0.18);border:1px solid rgba(52,211,153,0.45);color:#a7f3d0;border-radius:7px;cursor:pointer;">📥 导入升级包</button>
                            <input type="file" id="aidir-mem-import-file" accept=".json" style="display:none;">
                        </div>
                        <div style="flex:1;overflow-y:auto;display:flex;flex-direction:column;gap:12px;padding-right:4px;">
                            <div>
                                <div style="font-size:12.5px;font-weight:700;color:#7dd3fc;margin-bottom:5px;">🎨 已学会的专属爆款样式 (${(memData.learnedStyles || []).length})</div>
                                ${(memData.learnedStyles || []).length === 0
                                    ? '<div style="font-size:11.5px;color:#64748b;">暂无。贴一张参考截图模仿或调好某条样式后，说「记住这套风格」即可训练入库！</div>'
                                    : (memData.learnedStyles || []).map(s => `
                                        <div style="display:flex;align-items:center;justify-content:space-between;padding:6px 10px;background:rgba(2,6,23,0.7);border:1px solid #334155;border-radius:7px;margin-bottom:5px;font-size:12px;">
                                            <div><b>${_esc(s.name)}</b> <span style="color:#94a3b8;font-size:11px;">(${_esc(s.visualNotes || s.family)})</span></div>
                                            <button type="button" class="aidir-mem-del" data-kind="style" data-id="${_esc(s.id)}" style="background:none;border:none;color:#fca5a5;cursor:pointer;font-size:11.5px;">删除</button>
                                        </div>
                                    `).join('')}
                            </div>
                            <div>
                                <div style="font-size:12.5px;font-weight:700;color:#6ee7b7;margin-bottom:5px;">📏 已记住的长期剪辑/文案偏好规则 (${(memData.learnedRules || []).length})</div>
                                ${(memData.learnedRules || []).length === 0
                                    ? '<div style="font-size:11.5px;color:#64748b;">暂无。可在上方输入框添加，或直接在聊天栏说「记住：以后...」。</div>'
                                    : (memData.learnedRules || []).map(r => `
                                        <div style="display:flex;align-items:center;justify-content:space-between;padding:6px 10px;background:rgba(2,6,23,0.7);border:1px solid #334155;border-radius:7px;margin-bottom:5px;font-size:12px;">
                                            <div>${_esc(r.rule)}</div>
                                            <button type="button" class="aidir-mem-del" data-kind="rule" data-id="${_esc(r.id)}" style="background:none;border:none;color:#fca5a5;cursor:pointer;font-size:11.5px;">删除</button>
                                        </div>
                                    `).join('')}
                            </div>
                            <div>
                                <div style="font-size:12.5px;font-weight:700;color:#fcd34d;margin-bottom:5px;">🏆 爆款母版样本库 (${(memData.viralBenchmarks || []).length})</div>
                                ${(memData.viralBenchmarks || []).length === 0
                                    ? '<div style="font-size:11.5px;color:#64748b;">暂无。聊天说「把第3条标为爆款样本」即可收入库中供 AI 学习钩子。</div>'
                                    : (memData.viralBenchmarks || []).map(v => `
                                        <div style="display:flex;align-items:center;justify-content:space-between;padding:6px 10px;background:rgba(2,6,23,0.7);border:1px solid #334155;border-radius:7px;margin-bottom:5px;font-size:12px;">
                                            <div style="max-width:600px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"><b>${_esc(v.title || '爆款样本')}</b> · ${_esc(v.body)}</div>
                                            <button type="button" class="aidir-mem-del" data-kind="viral" data-id="${_esc(v.id)}" style="background:none;border:none;color:#fca5a5;cursor:pointer;font-size:11.5px;">删除</button>
                                        </div>
                                    `).join('')}
                            </div>
                        </div>
                    </div>
                `;
                dlg.querySelector('#aidir-mem-close')?.addEventListener('click', () => dlg.remove());
                dlg.querySelector('#aidir-mem-add-rule-btn')?.addEventListener('click', async () => {
                    const txt = dlg.querySelector('#aidir-mem-new-rule')?.value?.trim();
                    if (!txt) return;
                    const r = await _apiPost('ai-director/memory/train-rule', { rule: txt, category: 'user_preference' });
                    if (r?.memory) memData = r.memory;
                    _aidState.catalog = await _apiPost('ai-director/catalog', {}).catch(() => _aidState.catalog);
                    renderMem();
                    renderModalShell();
                });
                dlg.querySelectorAll('.aidir-mem-del').forEach(btn => {
                    btn.addEventListener('click', async () => {
                        const r = await _apiPost('ai-director/memory/delete', { kind: btn.dataset.kind, id: btn.dataset.id });
                        if (r?.memory) memData = r.memory;
                        _aidState.catalog = await _apiPost('ai-director/catalog', {}).catch(() => _aidState.catalog);
                        renderMem();
                        renderModalShell();
                    });
                });
                dlg.querySelector('#aidir-mem-export-btn')?.addEventListener('click', async () => {
                    const r = await _apiPost('ai-director/memory/export', {});
                    const blob = new Blob([JSON.stringify(r.pack, null, 2)], { type: 'application/json' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `VideoKit_AI导演训练知识包_${new Date().toISOString().slice(0, 10)}.json`;
                    a.click();
                    setTimeout(() => URL.revokeObjectURL(url), 1000);
                });
                dlg.querySelector('#aidir-mem-import-btn')?.addEventListener('click', () => {
                    dlg.querySelector('#aidir-mem-import-file')?.click();
                });
                dlg.querySelector('#aidir-mem-import-file')?.addEventListener('change', async (ev) => {
                    const file = ev.target.files?.[0];
                    if (!file) return;
                    try {
                        const txt = await file.text();
                        const res = await _apiPost('ai-director/memory/import', { pack: JSON.parse(txt), merge: true });
                        if (res?.memory) memData = res.memory;
                        _aidState.catalog = await _apiPost('ai-director/catalog', {}).catch(() => _aidState.catalog);
                        alert(`✅ 升级导入成功！新增 ${res.stylesAdded} 套样式、${res.rulesAdded} 条规则、${res.viralsAdded} 条爆款样本`);
                        renderMem();
                        renderModalShell();
                    } catch (err) {
                        alert(`导入失败: ${err.message || err}`);
                    }
                });
            };
            document.body.appendChild(dlg);
            renderMem();
        };

        const _attachImageFileToChat = (file) => {
            if (!file || !file.type?.startsWith('image/')) return;
            const reader = new FileReader();
            reader.onload = () => {
                _aidState.pendingImageDataUrl = String(reader.result || '');
                renderModalShell();
                modal.querySelector('#aidir-chat-input')?.focus();
            };
            reader.readAsDataURL(file);
        };

        const _sendChatTurn = async (rawPrompt) => {
            const text = String(rawPrompt ?? modal.querySelector('#aidir-chat-input')?.value ?? '').trim();
            const attachedImg = _aidState.pendingImageDataUrl || '';
            if ((!text && !attachedImg) || _aidState.chatBusy) return;
            _syncFormValuesToState();
            _aidState.chatInputDraft = '';
            _aidState.pendingImageDataUrl = '';
            _aidState.chatHistory.push({
                role: 'user',
                content: text || '请看这张参考截图，帮我自动调参模仿这个视觉效果！',
                imageDataUrl: attachedImg || undefined,
            });
            _aidState.chatBusy = true;
            _aidState.lastTouchedIndices = [];
            renderModalShell();

            try {
                const res = await _apiPost('ai-director/chat', {
                    message: text || '照着这张参考截图调参模仿效果',
                    imageDataUrl: attachedImg,
                    history: _aidState.chatHistory.slice(-8).map(m => ({ role: m.role, content: m.content })),
                    tasks: _aidState.tasks,
                    folderPath: _aidState.mediaPaths.length > 0 ? '' : _aidState.folderPath,
                    setMaterialFolders: _aidState.setMaterialFolders,
                    mediaPaths: _aidState.mediaPaths,
                    audioFolderPath: _aidState.contentSource === 'audio_folder' ? _aidState.audioFolderPath : '',
                    sourceTasks: _aidState.contentSource === 'workspace_project' ? (window._reelsState?.tasks || []) : null,
                    setCount: _aidState.setCount,
                    videosPerSet: _aidState.count,
                    count: _aidState.count,
                    setStyleMode: _aidState.setStyleMode,
                    theme: _aidState.theme,
                    layoutFamily: _aidState.layoutFamily,
                    voiceProvider: _aidState.voiceProvider,
                    aspectRatio: _aidState.aspectRatio,
                    lastImitatedRecipe: _aidState.lastImitatedRecipe,
                });

                if (res?.aspectRatio) {
                    _aidState.aspectRatio = res.aspectRatio;
                    localStorage.setItem('vk_aidir_aspect_ratio', _aidState.aspectRatio);
                }
                if (Array.isArray(res?.sets) && res.sets.length > 0) {
                    _aidState.sets = res.sets;
                    _aidState.activeSetIndex = 0;
                    _aidState.tasks = res.sets[0].tasks || [];
                } else if (Array.isArray(res?.tasks)) {
                    _aidState.tasks = res.tasks;
                    if (_aidState.sets[_aidState.activeSetIndex]) {
                        _aidState.sets[_aidState.activeSetIndex].tasks = res.tasks;
                        if (res.qaSummary) _aidState.sets[_aidState.activeSetIndex].qaSummary = res.qaSummary;
                    }
                }
                if (res?.qaSummary) _aidState.qaSummary = res.qaSummary;
                if (res?.imitatedRecipe) _aidState.lastImitatedRecipe = res.imitatedRecipe;
                if (res?.memorySummary && _aidState.catalog) _aidState.catalog.memorySummary = res.memorySummary;
                if (Array.isArray(res?.quickSuggestions) && res.quickSuggestions.length > 0) {
                    _aidState.quickSuggestions = res.quickSuggestions;
                }
                const touched = Array.isArray(res?.touchedIndices) ? res.touchedIndices : [];
                _aidState.lastTouchedIndices = touched;
                _aidState.chatHistory.push({
                    role: 'assistant',
                    content: res?.reply || '已完成调整！',
                    touched,
                    imitatedRecipe: res?.imitatedRecipe || null,
                });

                if (res?.clientCommand === 'load_workspace') {
                    _deliverToWorkspace(false);
                    return;
                } else if (res?.clientCommand === 'export_now') {
                    await _deliverToWorkspace(true);
                    return;
                }
            } catch (err) {
                _aidState.chatHistory.push({
                    role: 'assistant',
                    content: `❌ 执行出错：${err?.message || err}`,
                    touched: [],
                });
            } finally {
                _aidState.chatBusy = false;
                if (document.body.contains(modal)) {
                    renderModalShell();
                    modal.querySelector('#aidir-chat-input')?.focus();
                }
            }
        };

        const _deliverToWorkspace = async (startExport = false) => {
            const dims = _getAspectDims(_aidState.aspectRatio, _aidState.tasks[0]?.targetWidth, _aidState.tasks[0]?.targetHeight);
            const hasMultiSets = Array.isArray(_aidState.sets) && _aidState.sets.length > 1;
            if (hasMultiSets) {
                const filteredSets = _aidState.sets
                    .map(s => ({ ...s, targetWidth: s.targetWidth || dims.w, targetHeight: s.targetHeight || dims.h, tasks: (s.tasks || []).filter(t => t.selected !== false) }))
                    .filter(s => s.tasks.length > 0);
                if (!filteredSets.length) return;
                const applied = window.reelsReceiveAiDirectorSets?.(filteredSets, {
                    targetWidth: filteredSets[0].targetWidth || dims.w,
                    targetHeight: filteredSets[0].targetHeight || dims.h,
                    autoplay: false,
                    silent: startExport,
                });
                modal.remove();
                if (startExport) {
                    try {
                        const allChosen = filteredSets.flatMap(s => s.tasks);
                        await _apiPost('ai-director/export-manifest', {
                            tasks: allChosen,
                            outputDir: _aidState.folderPath || _aidState.setMaterialFolders[0] || '',
                            baseFileName: `AI多套_${filteredSets.length}套_回填表`,
                        });
                    } catch (_) {}
                    if (typeof window.reelsExportAll === 'function') window.reelsExportAll();
                }
                return applied;
            }
            const chosen = _aidState.tasks.filter(t => t.selected !== false);
            if (!chosen.length) return;
            const applied = window.reelsReceiveAiDirectorTasks?.(chosen, {
                targetWidth: chosen[0]?.targetWidth || dims.w,
                targetHeight: chosen[0]?.targetHeight || dims.h,
                autoplay: false,
                silent: startExport,
            });
            modal.remove();
            if (startExport) {
                try {
                    await _apiPost('ai-director/export-manifest', {
                        tasks: chosen,
                        outputDir: _aidState.folderPath || '',
                        baseFileName: `${applied?.tabName || 'AI_Prayer_Batch'}_任务回填表`,
                    });
                } catch (_) {}
                if (typeof window.reelsExportAll === 'function') window.reelsExportAll();
            }
            return applied;
        };

        const _bindModalEvents = () => {
            modal.querySelector('#aidir-close-btn')?.addEventListener('click', () => modal.remove());
            modal.querySelector('#aidir-memory-btn')?.addEventListener('click', () => _openMemoryManagerModal());

            modal.querySelector('#aidir-content-source-select')?.addEventListener('change', () => {
                _syncFormValuesToState();
                renderModalShell();
            });
            modal.querySelector('#aidir-set-count-input')?.addEventListener('change', () => {
                _syncFormValuesToState();
                renderModalShell();
            });
            modal.querySelector('#aidir-aspect-select')?.addEventListener('change', async (e) => {
                const nextAspect = e.target.value || '9:16';
                _aidState.aspectRatio = nextAspect;
                localStorage.setItem('vk_aidir_aspect_ratio', nextAspect);
                if (_aidState.tasks.length > 0) {
                    try {
                        const res = await _apiPost('ai-director/switch-aspect', {
                            tasks: _aidState.tasks,
                            aspectRatio: nextAspect,
                        });
                        if (Array.isArray(res?.tasks)) {
                            _aidState.tasks = res.tasks;
                            if (_aidState.sets[_aidState.activeSetIndex]) {
                                _aidState.sets[_aidState.activeSetIndex].tasks = res.tasks;
                                _aidState.sets[_aidState.activeSetIndex].aspectRatio = res.aspectRatio;
                                _aidState.sets[_aidState.activeSetIndex].targetWidth = res.targetWidth;
                                _aidState.sets[_aidState.activeSetIndex].targetHeight = res.targetHeight;
                                if (res.qaSummary) _aidState.sets[_aidState.activeSetIndex].qaSummary = res.qaSummary;
                            }
                            if (res.qaSummary) _aidState.qaSummary = res.qaSummary;
                            if (typeof window.showToast === 'function') {
                                window.showToast(`📐 预览墙已一键切换并智能重排为 ${res.aspectRatio} (${res.targetWidth}×${res.targetHeight})`, 'success', 3500);
                            }
                        }
                    } catch (err) {
                        console.warn('[AIDirector] 切换画幅重排失败:', err);
                    }
                }
                renderModalShell();
            });
            modal.querySelector('#aidir-pick-audio-folder-btn')?.addEventListener('click', async () => {
                if (window.electronAPI?.selectDirectory) {
                    const dir = await window.electronAPI.selectDirectory();
                    if (dir) {
                        _aidState.audioFolderPath = dir;
                        localStorage.setItem('vk_aidir_last_audio_folder', dir);
                        _syncFormValuesToState();
                        renderModalShell();
                    }
                }
            });
            modal.querySelector('#aidir-add-set-folder-btn')?.addEventListener('click', async () => {
                if (window.electronAPI?.selectDirectories) {
                    const dirs = await window.electronAPI.selectDirectories();
                    if (Array.isArray(dirs) && dirs.length > 0) {
                        _aidState.setMaterialFolders.push(...dirs);
                        if (_aidState.setCount < _aidState.setMaterialFolders.length) {
                            _aidState.setCount = _aidState.setMaterialFolders.length;
                            localStorage.setItem('vk_aidir_last_sets', String(_aidState.setCount));
                        }
                        renderModalShell();
                        return;
                    }
                }
                if (window.electronAPI?.selectDirectory) {
                    const dir = await window.electronAPI.selectDirectory();
                    if (dir) {
                        _aidState.setMaterialFolders.push(dir);
                        if (_aidState.setCount < _aidState.setMaterialFolders.length) {
                            _aidState.setCount = _aidState.setMaterialFolders.length;
                            localStorage.setItem('vk_aidir_last_sets', String(_aidState.setCount));
                        }
                        renderModalShell();
                    }
                }
            });
            modal.querySelector('#aidir-clear-set-folders-btn')?.addEventListener('click', () => {
                _aidState.setMaterialFolders = [];
                renderModalShell();
            });
            modal.querySelectorAll('.aidir-set-tab').forEach(btn => {
                btn.addEventListener('click', () => {
                    const nextIdx = parseInt(btn.dataset.setIdx, 10);
                    if (Number.isInteger(nextIdx) && _aidState.sets[nextIdx]) {
                        _aidState.activeSetIndex = nextIdx;
                        _aidState.tasks = _aidState.sets[nextIdx].tasks || [];
                        _aidState.qaSummary = _aidState.sets[nextIdx].qaSummary || _aidState.qaSummary;
                        _aidState.lastTouchedIndices = [];
                        renderModalShell();
                    }
                });
            });

            // Reference screenshot picker + Ctrl+V paste support
            modal.querySelector('#aidir-pick-ref-img-btn')?.addEventListener('click', () => {
                modal.querySelector('#aidir-ref-img-input')?.click();
            });
            modal.querySelector('#aidir-ref-img-input')?.addEventListener('change', (e) => {
                const file = e.target.files?.[0];
                if (file) _attachImageFileToChat(file);
            });
            modal.querySelector('#aidir-clear-ref-img-btn')?.addEventListener('click', () => {
                _aidState.pendingImageDataUrl = '';
                renderModalShell();
            });
            modal.querySelector('#aidir-chat-input')?.addEventListener('paste', (e) => {
                const items = Array.from(e.clipboardData?.items || []);
                const imgItem = items.find(it => it.type && it.type.startsWith('image/'));
                if (imgItem) {
                    e.preventDefault();
                    const file = imgItem.getAsFile();
                    if (file) _attachImageFileToChat(file);
                }
            });
            modal.querySelectorAll('.aidir-train-imitated-btn').forEach(btn => {
                btn.addEventListener('click', async () => {
                    if (!_aidState.lastImitatedRecipe) return;
                    const customName = prompt('为这套模仿出的样式起个名字存入 AI 成长记忆库：', _aidState.lastImitatedRecipe.name || '⭐ 模仿爆款样式');
                    if (!customName || !customName.trim()) return;
                    const res = await _apiPost('ai-director/memory/train-style', {
                        name: customName.trim(),
                        recipe: _aidState.lastImitatedRecipe,
                        source: 'screenshot_imitation',
                    });
                    _aidState.catalog = await _apiPost('ai-director/catalog', {}).catch(() => _aidState.catalog);
                    if (typeof window.showToast === 'function') {
                        window.showToast(`🧠 已学会样式「${res.learnedStyle.name}」，今后会自动融入 AI 制片库！`, 'success', 4000);
                    }
                    renderModalShell();
                });
            });

            modal.querySelector('#aidir-toggle-chat-btn')?.addEventListener('click', () => {
                _syncFormValuesToState();
                const chatInput = modal.querySelector('#aidir-chat-input');
                if (chatInput) _aidState.chatInputDraft = chatInput.value;
                _aidState.chatOpen = !_aidState.chatOpen;
                localStorage.setItem('vk_aidir_chat_open', _aidState.chatOpen ? '1' : '0');
                renderModalShell();
            });

            modal.querySelector('#aidir-chat-clear-btn')?.addEventListener('click', () => {
                _aidState.chatHistory = [{
                    role: 'assistant',
                    content: '对话已重置。您可以随时告诉我需要生成或调整哪几条卡片！',
                    touched: [],
                }];
                _aidState.lastTouchedIndices = [];
                renderModalShell();
            });

            modal.querySelector('#aidir-chat-send-btn')?.addEventListener('click', () => _sendChatTurn());
            modal.querySelector('#aidir-chat-input')?.addEventListener('input', (e) => {
                _aidState.chatInputDraft = e.target.value;
            });
            modal.querySelector('#aidir-chat-input')?.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
                    e.preventDefault();
                    _sendChatTurn();
                }
            });
            modal.querySelectorAll('.aidir-quick-chip').forEach(chip => {
                chip.addEventListener('click', () => _sendChatTurn(chip.dataset.prompt || ''));
            });

            modal.querySelectorAll('.aidir-mode-tab').forEach(btn => {
                btn.addEventListener('click', () => {
                    _syncFormValuesToState();
                    _aidState.mode = btn.dataset.mode || 'fresh';
                    renderModalShell();
                });
            });

            modal.querySelector('#aidir-copy-mcp-btn')?.addEventListener('click', async () => {
                const snippet = _aidState.catalog?.mcp?.jsonSnippet || '';
                const scriptPath = _aidState.catalog?.mcp?.mcpScriptPath || 'bin/videokit-mcp-server.cjs';
                try {
                    if (snippet && navigator.clipboard?.writeText) {
                        await navigator.clipboard.writeText(snippet);
                    }
                } catch (_) {}
                const box = document.createElement('div');
                box.style.cssText = 'position:fixed;inset:0;z-index:10080;background:rgba(0,0,0,0.75);display:flex;align-items:center;justify-content:center;';
                box.innerHTML = `
                    <div style="width:min(640px,92vw);background:#0f172a;border:1px solid #38bdf8;border-radius:12px;padding:18px;color:#f8fafc;display:flex;flex-direction:column;gap:10px;">
                        <div style="font-size:15px;font-weight:800;">🔌 外部 AI 助手 (MCP) 标准接入配置（已复制到剪贴板）</div>
                        <div style="font-size:12px;color:#cbd5e1;line-height:1.55;">
                            将下方配置粘贴到 <b>Antigravity / Claude Desktop / Cursor / OpenClaw</b> 的 <code>mcp_config.json</code> 中，AI 助手即可直接调用 6 个工具：<br>
                            <code>videokit_scan_materials</code>（识素材）· <code>videokit_create_prayer_batch</code>（20套差异化做片并推回本窗口）· <code>videokit_sequel_from_winner</code>（爆款续贴）· <code>videokit_qa_and_preview_sheet</code>（质检出宫格图）· <code>videokit_render_batch</code>（批量导出+填表清单）。
                        </div>
                        <textarea readonly style="width:100%;height:165px;background:#020617;color:#7dd3fc;border:1px solid #334155;border-radius:8px;padding:10px;font-family:monospace;font-size:12px;">${_esc(snippet || scriptPath)}</textarea>
                        <div style="display:flex;justify-content:flex-end;gap:8px;">
                            <button type="button" id="aidir-mcp-ok" style="padding:6px 16px;background:#0284c7;border:1px solid #38bdf8;color:#fff;border-radius:6px;font-weight:700;cursor:pointer;">我知道了</button>
                        </div>
                    </div>
                `;
                document.body.appendChild(box);
                box.querySelector('#aidir-mcp-ok')?.addEventListener('click', () => box.remove());
            });

            modal.querySelector('#aidir-pick-folder-btn')?.addEventListener('click', async () => {
                if (window.electronAPI?.selectDirectory) {
                    const dir = await window.electronAPI.selectDirectory();
                    if (dir) {
                        _aidState.folderPath = dir;
                        _aidState.mediaPaths = [];
                        localStorage.setItem('vk_aidir_last_folder', dir);
                        _syncFormValuesToState();
                        renderModalShell();
                    }
                } else {
                    const typed = prompt('请输入素材文件夹绝对路径：', _aidState.folderPath || '');
                    if (typed && typed.trim()) {
                        _aidState.folderPath = typed.trim();
                        _aidState.mediaPaths = [];
                        localStorage.setItem('vk_aidir_last_folder', _aidState.folderPath);
                        renderModalShell();
                    }
                }
            });

            modal.querySelector('#aidir-pick-files-btn')?.addEventListener('click', async () => {
                if (window.electronAPI?.selectFiles) {
                    const res = await window.electronAPI.selectFiles({
                        title: '选择多套背景视频或图片素材',
                        properties: ['openFile', 'multiSelections'],
                        filters: [{ name: '视频与图片素材', extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi', 'jpg', 'jpeg', 'png', 'webp'] }],
                    });
                    const paths = Array.isArray(res) ? res : (Array.isArray(res?.filePaths) ? res.filePaths : []);
                    if (paths.length > 0) {
                        _aidState.mediaPaths = paths;
                        _syncFormValuesToState();
                        renderModalShell();
                    }
                }
            });

            modal.querySelector('#aidir-seed-picker')?.addEventListener('change', (e) => {
                const idx = parseInt(e.target.value, 10);
                const seeds = _collectWorkspaceSeedCandidates();
                const hit = seeds.find(s => s.idx === idx);
                if (hit) {
                    _aidState.seedText = hit.text;
                    _aidState.seedTitle = hit.title || '';
                    _aidState.seedRecipeId = hit.recipeId || '';
                    const inp = modal.querySelector('#aidir-seed-text');
                    if (inp) inp.value = hit.text;
                }
            });

            modal.querySelector('#aidir-load-handoff-btn')?.addEventListener('click', async () => {
                const sel = modal.querySelector('#aidir-handoff-select');
                const id = sel?.value || '';
                if (!id) return;
                _aidState.busy = true;
                renderModalShell();
                try {
                    const res = await _apiPost('ai-director/load-handoff', { id });
                    _aidState.tasks = Array.isArray(res.tasks) ? res.tasks : [];
                    _aidState.qaSummary = res.qaSummary || null;
                    if (res.aspectRatio) {
                        _aidState.aspectRatio = res.aspectRatio;
                        localStorage.setItem('vk_aidir_aspect_ratio', res.aspectRatio);
                    }
                    _aidState.quickSuggestions = [
                        '🔍 全部质检并自动修亮景撞色',
                        '🔠 把全部字号调大一点',
                        '🍷 亮背景统一换酒红护底画板',
                        '🔥 照着第1条再续贴5条',
                    ];
                    _aidState.chatHistory.push({
                        role: 'assistant',
                        content: `🎬 已生成 **${_aidState.tasks.length}** 套不重样祷告方案（质检均分 **${_aidState.qaSummary?.avgScore ?? 100}**）。您可以直接对我说 *“把第 3、8 条字调大一点，换成酒红底板”* 实时精修！`,
                        touched: [],
                    });
                    if (typeof window.showToast === 'function') {
                        window.showToast(`👁️ 已载入外部 AI 交片「${res.name}」（共 ${_aidState.tasks.length} 条）到预览墙`, 'success', 3500);
                    }
                } catch (err) {
                    alert(`加载外部交片失败: ${err.message || err}`);
                } finally {
                    _aidState.busy = false;
                    renderModalShell();
                }
            });

            modal.querySelector('#aidir-generate-btn')?.addEventListener('click', async () => {
                _syncFormValuesToState();
                if (!_aidState.folderPath && _aidState.mediaPaths.length === 0 && _aidState.setMaterialFolders.length === 0) {
                    alert('请先点击「📂 选素材目录」或「➕ 分套加目录」指定素材来源！');
                    return;
                }
                if (_aidState.contentSource === 'audio_folder' && !_aidState.audioFolderPath) {
                    alert('请先点击「🎙️ 选现成音频目录」选择包含 MP3/WAV 的音频文件夹！');
                    return;
                }
                if (_aidState.contentSource === 'workspace_project' && !(window._reelsState?.tasks?.length > 0)) {
                    alert('当前工作区没有可沿用的任务，请先打开一个工程或切换其他音频来源！');
                    return;
                }
                if (_aidState.mode === 'sequel' && !_aidState.seedText) {
                    alert('请先选择或粘贴一条历史爆款祷告词作为续贴母版！');
                    return;
                }
                _aidState.busy = true;
                _aidState.renderedFrameDataUrls.clear();
                renderModalShell();
                try {
                    const useMultiSetEngine = _aidState.setCount > 1
                        || _aidState.contentSource !== 'ai'
                        || _aidState.setMaterialFolders.length > 0;

                    if (useMultiSetEngine) {
                        const res = await _apiPost('ai-director/create-multi-set', {
                            mode: _aidState.mode === 'sequel' ? 'sequel' : 'fresh',
                            setCount: _aidState.setCount,
                            videosPerSet: _aidState.count,
                            setStyleMode: _aidState.setStyleMode,
                            folderPath: (_aidState.mediaPaths.length > 0 || _aidState.setMaterialFolders.length > 0) ? '' : _aidState.folderPath,
                            setMaterialFolders: _aidState.setMaterialFolders,
                            mediaPaths: _aidState.mediaPaths,
                            audioFolderPath: _aidState.contentSource === 'audio_folder' ? _aidState.audioFolderPath : '',
                            sourceTasks: _aidState.contentSource === 'workspace_project' ? (window._reelsState?.tasks || []) : null,
                            theme: _aidState.theme,
                            layoutFamily: _aidState.layoutFamily,
                            voiceProvider: _aidState.voiceProvider,
                            aspectRatio: _aidState.aspectRatio,
                            noVoiceDurationSec: _aidState.noVoiceDurationSec,
                            seedText: _aidState.seedText,
                            seedTitle: _aidState.seedTitle,
                            overrideRecipe: _aidState.lastImitatedRecipe || null,
                            saveToLiveProjects: false,
                        });
                        _aidState.sets = Array.isArray(res.sets) ? res.sets : [];
                        _aidState.activeSetIndex = 0;
                        _aidState.tasks = _aidState.sets[0]?.tasks || [];
                        _aidState.qaSummary = res.qaSummary || null;
                        const summaryLines = _aidState.sets.map(s => `• **${s.setName}**：${s.materialStats?.summary || `${s.tasks.length}条`}`).join('\n');
                        _aidState.chatHistory.push({
                            role: 'assistant',
                            content: `🎬 **已完成 ${_aidState.sets.length} 套智能拆装（共 ${res.totalTasks} 条视频）**：\n${summaryLines}\n\n您可以随时 **Ctrl+V 粘贴爆款截图** 让我调参模仿套用到当前套！`,
                            touched: [],
                        });
                    } else {
                        const res = await _apiPost('ai-director/create-batch', {
                            mode: _aidState.mode === 'sequel' ? 'sequel' : 'fresh',
                            folderPath: _aidState.mediaPaths.length > 0 ? '' : _aidState.folderPath,
                            mediaPaths: _aidState.mediaPaths,
                            count: _aidState.count,
                            exactCount: _aidState.exactCount,
                            theme: _aidState.theme,
                            layoutFamily: _aidState.layoutFamily,
                            voiceProvider: _aidState.voiceProvider,
                            aspectRatio: _aidState.aspectRatio,
                            noVoiceDurationSec: _aidState.noVoiceDurationSec,
                            seedText: _aidState.seedText,
                            seedTitle: _aidState.seedTitle,
                            seedRecipeId: _aidState.seedRecipeId,
                            sequelStyleStrategy: _aidState.sequelStyleStrategy,
                            saveToLiveProjects: false,
                        });
                        _aidState.sets = [];
                        _aidState.activeSetIndex = 0;
                        _aidState.tasks = Array.isArray(res.tasks) ? res.tasks : [];
                        _aidState.qaSummary = res.qaSummary || null;
                        _aidState.chatHistory.push({
                            role: 'assistant',
                            content: `🎬 已生成 **${_aidState.tasks.length}** 条不重样祷告方案（质检均分 **${_aidState.qaSummary?.avgScore ?? 100}**）。可以直接在聊天栏 **Ctrl+V 粘贴参考图** 或打字说 *“把第 3、8 条字调大一点，换成酒红底板”*！`,
                            touched: [],
                        });
                        if (res.voiceWarning && typeof window.showToast === 'function') {
                            window.showToast(`⚠️ ${res.voiceWarning}`, 'warning', 4500);
                        }
                    }
                    _aidState.quickSuggestions = [
                        '🧠 记住当前套样式（训练入库）',
                        '🔍 全部质检并自动修亮景撞色',
                        '🔠 把全部字号调大一点',
                        '🔥 照着第1条再续贴5条',
                    ];
                } catch (err) {
                    alert(`生成方案失败: ${err.message || err}`);
                } finally {
                    _aidState.busy = false;
                    renderModalShell();
                }
            });

            // Card checkboxes
            modal.querySelectorAll('.aidir-card-chk').forEach(chk => {
                chk.addEventListener('change', () => {
                    const idx = parseInt(chk.dataset.idx, 10);
                    if (_aidState.tasks[idx]) {
                        _aidState.tasks[idx].selected = Boolean(chk.checked);
                        renderModalShell();
                    }
                });
            });

            modal.querySelector('#aidir-sel-all-btn')?.addEventListener('click', () => {
                _aidState.tasks.forEach(t => { t.selected = true; });
                renderModalShell();
            });
            modal.querySelector('#aidir-sel-none-btn')?.addEventListener('click', () => {
                _aidState.tasks.forEach(t => { t.selected = false; });
                renderModalShell();
            });

            // Single card style swap ("🎲换样式")
            modal.querySelectorAll('.aidir-act-swap').forEach(btn => {
                btn.addEventListener('click', async () => {
                    const idx = parseInt(btn.dataset.idx, 10);
                    const curTask = _aidState.tasks[idx];
                    if (!curTask) return;
                    btn.disabled = true;
                    btn.textContent = '⏳...';
                    try {
                        const res = await _apiPost('ai-director/swap-style', {
                            task: curTask,
                            preferredFamily: _aidState.layoutFamily,
                        });
                        if (res?.task) {
                            _aidState.tasks[idx] = res.task;
                            renderModalShell();
                        }
                    } catch (err) {
                        alert(`换样式失败: ${err.message || err}`);
                        btn.disabled = false;
                        btn.textContent = '🎲换样式';
                    }
                });
            });

            // Reshuffle all styles without regenerating voiceovers
            modal.querySelector('#aidir-reshuffle-all-btn')?.addEventListener('click', async () => {
                const used = [];
                for (let i = 0; i < _aidState.tasks.length; i++) {
                    const res = await _apiPost('ai-director/swap-style', {
                        task: _aidState.tasks[i],
                        excludeRecipeIds: used,
                        preferredFamily: _aidState.layoutFamily,
                    });
                    if (res?.task) {
                        _aidState.tasks[i] = res.task;
                        if (res.task._aiDirectorMeta?.recipeId) used.push(res.task._aiDirectorMeta.recipeId);
                    }
                }
                const qaRes = await _apiPost('ai-director/inspect-qa', { tasks: _aidState.tasks });
                if (qaRes?.qaSummary) _aidState.qaSummary = qaRes.qaSummary;
                renderModalShell();
            });

            // Inline edit prayer script ("✍️改词")
            modal.querySelectorAll('.aidir-act-edit').forEach(btn => {
                btn.addEventListener('click', () => {
                    const idx = parseInt(btn.dataset.idx, 10);
                    const task = _aidState.tasks[idx];
                    if (!task) return;
                    const meta = task._aiDirectorMeta || {};
                    const dlg = document.createElement('div');
                    dlg.style.cssText = 'position:fixed;inset:0;z-index:10085;background:rgba(0,0,0,0.75);display:flex;align-items:center;justify-content:center;';
                    dlg.innerHTML = `
                        <div style="width:min(540px,92vw);background:#0f172a;border:1px solid #38bdf8;border-radius:11px;padding:16px;color:#f8fafc;display:flex;flex-direction:column;gap:10px;">
                            <div style="font-size:14px;font-weight:800;">✍️ 微调第 #${idx + 1} 条祷告词（即时刷新 9:16 预览图）</div>
                            <label style="font-size:11.5px;color:#94a3b8;">卡片标题（用于带标题的画板样式）：</label>
                            <input type="text" id="aidir-edit-title" value="${_esc(meta.prayerTitle || '')}" style="padding:6px 9px;background:#020617;border:1px solid #334155;border-radius:6px;color:#fde68a;font-size:12.5px;">
                            <label style="font-size:11.5px;color:#94a3b8;">祷告正文：</label>
                            <textarea id="aidir-edit-body" rows="6" style="padding:8px 10px;background:#020617;border:1px solid #334155;border-radius:6px;color:#f8fafc;font-size:12.5px;line-height:1.5;">${_esc(task.ttsText || '')}</textarea>
                            <div style="display:flex;justify-content:flex-end;gap:8px;">
                                <button type="button" id="aidir-edit-cancel" style="padding:6px 14px;background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.2);color:#cbd5e1;border-radius:6px;cursor:pointer;">取消</button>
                                <button type="button" id="aidir-edit-save" style="padding:6px 16px;background:#0284c7;border:1px solid #38bdf8;color:#fff;border-radius:6px;font-weight:700;cursor:pointer;">保存并刷新画面</button>
                            </div>
                        </div>
                    `;
                    document.body.appendChild(dlg);
                    dlg.querySelector('#aidir-edit-cancel')?.addEventListener('click', () => dlg.remove());
                    dlg.querySelector('#aidir-edit-save')?.addEventListener('click', async () => {
                        const nextTitle = dlg.querySelector('#aidir-edit-title')?.value?.trim() || '';
                        const nextBody = dlg.querySelector('#aidir-edit-body')?.value?.trim() || '';
                        if (!nextBody) return;
                        const res = await _apiPost('ai-director/swap-style', {
                            task,
                            recipeId: meta.recipeId,
                            prayerTitle: nextTitle,
                            prayerBody: nextBody,
                        });
                        if (res?.task) _aidState.tasks[idx] = res.task;
                        dlg.remove();
                        renderModalShell();
                    });
                });
            });

            // One-click sequel from card ("🔥续贴")
            modal.querySelectorAll('.aidir-act-sequel').forEach(btn => {
                btn.addEventListener('click', () => {
                    const idx = parseInt(btn.dataset.idx, 10);
                    const task = _aidState.tasks[idx];
                    if (!task) return;
                    _aidState.mode = 'sequel';
                    _aidState.seedText = task.ttsText || '';
                    _aidState.seedTitle = task._aiDirectorMeta?.prayerTitle || '';
                    _aidState.seedRecipeId = task._aiDirectorMeta?.recipeId || '';
                    renderModalShell();
                    if (typeof window.showToast === 'function') {
                        window.showToast(`🔥 已将第 #${idx + 1} 条设为续贴母版，选好新素材后点「生成方案」即可裂变姊妹篇`, 'info', 4000);
                    }
                });
            });

            // Live play in workspace ("▶试播" or clicking canvas)
            const playInWorkspace = (idx) => {
                if (typeof window.reelsReceiveAiDirectorTasks !== 'function') return;
                const selectedTasks = _aidState.tasks.filter(t => t.selected !== false);
                const listToLoad = selectedTasks.length > 0 ? selectedTasks : _aidState.tasks;
                const targetTask = _aidState.tasks[idx];
                const mappedIndex = Math.max(0, listToLoad.indexOf(targetTask));
                const playDims = _getAspectDims(targetTask?.aspectRatio || _aidState.aspectRatio, targetTask?.targetWidth, targetTask?.targetHeight);
                window.reelsReceiveAiDirectorTasks(listToLoad, {
                    targetWidth: playDims.w,
                    targetHeight: playDims.h,
                    selectTaskIndex: mappedIndex,
                    autoplay: true,
                });
                modal.remove();
            };
            modal.querySelectorAll('.aidir-act-play').forEach(btn => {
                btn.addEventListener('click', () => playInWorkspace(parseInt(btn.dataset.idx, 10)));
            });
            modal.querySelectorAll('.vk-aidir-canvas-wrap').forEach(wrap => {
                wrap.addEventListener('click', () => playInWorkspace(parseInt(wrap.dataset.playIdx, 10)));
            });

            // Save 20-grid contact sheet image
            modal.querySelector('#aidir-save-sheet-img-btn')?.addEventListener('click', async () => {
                const frames = _aidState.tasks
                    .map(t => _aidState.renderedFrameDataUrls.get(t.id) || t?._aiDirectorMeta?.thumbDataUrl || '')
                    .filter(Boolean);
                if (!frames.length) return;
                let saveTo = '';
                if (window.electronAPI?.saveFile) {
                    const picked = await window.electronAPI.saveFile({
                        title: '保存 20 宫格质检总览大图',
                        defaultPath: `AI祷告20宫格预览墙_${new Date().toISOString().slice(0, 10)}.jpg`,
                        filters: [{ name: 'JPEG 图片', extensions: ['jpg'] }],
                    });
                    saveTo = typeof picked === 'string' ? picked : (picked?.filePath || '');
                    if (!saveTo) return;
                }
                try {
                    const sheetDims = _getAspectDims(_aidState.aspectRatio, _aidState.tasks[0]?.targetWidth, _aidState.tasks[0]?.targetHeight);
                    const res = await _apiPost('ai-director/contact-sheet', {
                        frames,
                        outputPath: saveTo,
                        aspectRatio: sheetDims.key,
                        targetWidth: sheetDims.w,
                        targetHeight: sheetDims.h,
                    });
                    if (res?.contactSheetPath) {
                        window.electronAPI?.showItemInFolder?.(res.contactSheetPath);
                        if (typeof window.showToast === 'function') {
                            window.showToast(`🖼️ 已生成 ${res.count} 宫格高清质检总览图: ${res.contactSheetPath}`, 'success', 4500);
                        }
                    }
                } catch (err) {
                    alert(`保存总览图失败: ${err.message || err}`);
                }
            });

            // Export CSV manifest for Google Sheets backfilling
            modal.querySelector('#aidir-export-csv-btn')?.addEventListener('click', async () => {
                let dir = '';
                if (window.electronAPI?.selectDirectory) {
                    dir = await window.electronAPI.selectDirectory();
                    if (!dir) return;
                }
                try {
                    const res = await _apiPost('ai-director/export-manifest', {
                        tasks: _aidState.tasks.filter(t => t.selected !== false),
                        outputDir: dir,
                    });
                    if (res?.csvPath) {
                        window.electronAPI?.showItemInFolder?.(res.csvPath);
                        if (typeof window.showToast === 'function') {
                            window.showToast(`📊 已导出可回填表格的 CSV & JSON 清单: ${res.csvPath}`, 'success', 4500);
                        }
                    }
                } catch (err) {
                    alert(`导出清单失败: ${err.message || err}`);
                }
            });

            // Save to Live Projects (supports both single batch & multi-set)
            modal.querySelector('#aidir-save-library-btn')?.addEventListener('click', async () => {
                try {
                    let res;
                    if (_aidState.sets.length > 1) {
                        res = await _apiPost('ai-director/save-multi-set', {
                            projectName: `✨AI多套_${_aidState.sets.length}套_${new Date().toISOString().slice(5, 16).replace('T', '_')}`,
                            sets: _aidState.sets,
                            qaSummary: _aidState.qaSummary,
                        });
                    } else {
                        res = await _apiPost('ai-director/save-live-project', {
                            projectName: `${_aidState.mode === 'sequel' ? '🔥爆款续贴' : '✨AI祷告'}_${_aidState.tasks.length}条_${new Date().toISOString().slice(5, 16).replace('T', '_')}`,
                            tasks: _aidState.tasks,
                            mode: _aidState.mode,
                            qaSummary: _aidState.qaSummary,
                        });
                    }
                    if (typeof window.showToast === 'function') {
                        window.showToast(`💾 已保存至「🗂️ 工程项目 -> ${res.folderName} -> ${res.projectName}」`, 'success', 4500);
                    }
                } catch (err) {
                    alert(`保存工程失败: ${err.message || err}`);
                }
            });

            // Load selected tasks (or all N sets) into workspace
            modal.querySelector('#aidir-send-workspace-btn')?.addEventListener('click', () => _deliverToWorkspace(false));

            // Load & immediately start GPU/CPU batch export + save CSV manifest
            modal.querySelector('#aidir-export-now-btn')?.addEventListener('click', () => _deliverToWorkspace(true));
        };

        renderModalShell();
    };
})();
