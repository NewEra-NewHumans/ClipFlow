(function initAiAgentStudioModule() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const APP_MODE_KEY = 'videokit_app_mode_v1';
    const ONBOARDED_KEY = 'videokit_mode_onboarded_v1';

    const PRESET_DEFAULTS = {
        openai_relay: { protocol: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1-mini', models: ['gpt-4.1-mini', 'gpt-4.1', 'gpt-4o', 'claude-sonnet-4-5', 'deepseek-chat', 'qwen-plus'] },
        openai: { protocol: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1-mini', models: ['gpt-4.1-mini', 'gpt-4.1', 'gpt-4o', 'gpt-4o-mini', 'o4-mini'] },
        anthropic: { protocol: 'anthropic', baseUrl: 'https://api.anthropic.com/v1', model: 'claude-sonnet-4-5', models: ['claude-sonnet-4-5', 'claude-3-7-sonnet-latest', 'claude-3-5-haiku-latest'] },
        deepseek: { protocol: 'openai', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', models: ['deepseek-chat', 'deepseek-reasoner'] },
        qwen: { protocol: 'openai', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus', models: ['qwen-plus', 'qwen-max', 'qwen-turbo', 'qwen-vl-max'] },
        gemini_native: { protocol: 'gemini', baseUrl: '', model: 'gemini-2.5-flash', models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-3.5-flash-lite', 'gemini-3-flash'] },
        ollama: { protocol: 'openai', baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5:14b', models: ['qwen2.5:14b', 'qwen2.5:7b', 'llama3.1:8b', 'gemma3:12b'] },
        custom: { protocol: 'openai', baseUrl: '', model: '', models: [] },
    };

    const state = {
        mode: 'local',
        busy: false,
        activeSessionId: null,
        messages: [],
        pendingImages: [],
        pendingPaths: [],
        undoStack: [],
        serverSummary: null,
        serverConfig: null,
        liveProgressText: '',
        liveSteps: [],
        progressUnsubscribe: null,
        mic: {
            recording: false,
            mediaRecorder: null,
            stream: null,
            chunks: [],
            audioCtx: null,
            rafId: null,
            startedAt: 0,
            timerId: null,
            cancelled: false,
            voiceAutoSend: true,
        },
        previewPlaceholder: null,
    };

    function _escapeHtml(text) {
        return String(text ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function _renderRichText(raw) {
        const escaped = _escapeHtml(raw || '');
        return escaped
            .replace(/`([^`\n]+)`/g, '<code>$1</code>')
            .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
            .replace(/\n/g, '<br>');
    }

    function _toast(msg, type = 'info', duration = 3500) {
        if (typeof window.showToast === 'function') {
            window.showToast(msg, type, duration);
        }
    }

    async function _callApi(endpoint, method = 'POST', data = null) {
        const base = typeof window.API_BASE === 'string' ? window.API_BASE : '/api';
        const url = `${base}/${endpoint.replace(/^\//, '')}`;
        if (typeof window.apiFetch === 'function') {
            const opts = { method };
            if (method !== 'GET' && data !== null) {
                opts.headers = { 'Content-Type': 'application/json' };
                opts.body = JSON.stringify(data);
            }
            const res = await window.apiFetch(url, opts);
            const parsed = await res.json();
            if (!res.ok) throw new Error(parsed?.error || `HTTP ${res.status}`);
            return parsed;
        }
        if (window.electronAPI?.apiCall) {
            return window.electronAPI.apiCall(endpoint, method === 'GET' ? { _method: 'GET' } : (data || {}));
        }
        throw new Error('当前环境缺少 API 通信通道');
    }

    async function _uploadVoiceAudio(blob, fileName, language = 'auto') {
        const mimeType = blob.type || 'audio/webm';
        if (window.electronAPI && typeof window.electronAPI.apiUpload === 'function') {
            const ab = await blob.arrayBuffer();
            return window.electronAPI.apiUpload('ai-agent/transcribe-voice', ab, fileName, { language, mimeType });
        }
        if (typeof window.apiFetch === 'function') {
            const base = typeof window.API_BASE === 'string' ? window.API_BASE : '/api';
            const fd = new FormData();
            fd.append('file', blob, fileName);
            fd.append('language', language);
            fd.append('mimeType', mimeType);
            const res = await window.apiFetch(`${base}/ai-agent/transcribe-voice`, { method: 'POST', body: fd });
            const json = await res.json();
            if (!res.ok) throw new Error(json?.error || '语音上传转录失败');
            return json;
        }
        throw new Error('当前环境不支持音频上传');
    }

    // ==================== 双模式切换 & 预览区安全停靠 ====================
    function _ensureStudioShell() {
        let studio = document.getElementById('vk-ai-agent-studio');
        if (studio) return studio;
        const content = document.querySelector('main.content') || document.querySelector('.content');
        if (!content) return null;

        studio = document.createElement('section');
        studio.id = 'vk-ai-agent-studio';
        studio.innerHTML = `
            <div class="vk-agent-stage">
                <div class="vk-agent-stage-head">
                    <span style="font-size:12.5px; font-weight:700;">🎬 实时预览舞台</span>
                    <select class="vk-agent-task-select" id="vk-agent-task-select" title="切换当前预览和编辑的任务行"></select>
                    <button type="button" class="btn btn-secondary btn-sm" id="vk-agent-undo-btn" disabled title="撤销上一次 AI 批量改动">↩️ 撤销</button>
                    <button type="button" class="btn btn-secondary btn-sm" id="vk-agent-to-local-btn" title="切回经典三栏本地模式继续微调">🎛️ 本地精调</button>
                </div>
                <div class="vk-agent-preview-dock" id="vk-agent-preview-dock"></div>
                <div class="vk-agent-stage-foot">
                    <span id="vk-agent-stage-stats">当前工作区就绪</span>
                    <div style="display:flex; gap:6px;">
                        <button type="button" class="btn btn-secondary btn-sm" id="vk-agent-play-btn">▶ 播放</button>
                        <button type="button" class="btn btn-secondary btn-sm" id="vk-agent-fit-btn">⤢ 适配画布</button>
                    </div>
                </div>
            </div>
            <div class="vk-agent-chat-pane" id="vk-agent-chat-pane">
                <div class="vk-agent-drop-overlay">📂 松手即可把素材文件夹 / 视频 / 音频 / CSV / 截图交给 AI Agent 处理</div>
                <div class="vk-agent-chat-head">
                    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                        <strong style="font-size:13.5px;">🤖 AI 沟通制作搭档</strong>
                        <span style="font-size:10.5px; padding:2px 8px; border-radius:999px; background:rgba(245,158,11,0.2); color:#fcd34d; border:1px solid rgba(251,191,36,0.45);" title="功能开发中，技术难度高，研究周期长；日常建议用本地右侧栏辅助调参">🚧 功能开发中 · 侧边栏优先</span>
                        <button type="button" class="vk-agent-brain-badge" id="vk-agent-brain-badge" title="点击快速切换/配置大模型 (OpenAI / 中转 / Claude / DeepSeek / Qwen / Gemini / Ollama)">⚙️ 检查模型中…</button>
                    </div>
                    <div style="display:flex; gap:6px; align-items:center;">
                        <button type="button" class="btn btn-secondary btn-sm" id="vk-agent-open-guide-btn" title="查看模式切换说明">💡 模式指南</button>
                        <button type="button" class="btn btn-secondary btn-sm" id="vk-agent-new-chat-btn">🧹 清空对话</button>
                    </div>
                </div>
                <div class="vk-agent-messages" id="vk-agent-messages"></div>
                <div class="vk-agent-starters" id="vk-agent-starters">
                    <button type="button" class="vk-agent-qr-btn" data-prompt="先帮我体检一下当前工程，看看还缺什么素材或设置">🩺 体检当前工程</button>
                    <button type="button" class="vk-agent-qr-btn" data-prompt="换成奶油小话卡片，加上圣诞纯净静态边框不要粒子，配乐音量20% 背景原声静音">✨ 一键奶油圣诞风</button>
                    <button type="button" class="vk-agent-qr-btn" data-prompt="打开卡片与小话可视化大图库">🃏 看卡片大图库</button>
                    <button type="button" class="vk-agent-qr-btn" data-prompt="查看可用中文女声，并示范帮我用温柔女声配一段早安问候">🗣️ AI 生成配音</button>
                    <button type="button" class="vk-agent-qr-btn" data-prompt="把当前工程切换成 16:9 横屏并增大 T 字幕字号到 56">📐 改 16:9 与大字幕</button>
                </div>
                <div class="vk-agent-composer">
                    <div class="vk-agent-voice-bar" id="vk-agent-voice-bar" style="display:none;">
                        <span>🎙️ 正在聆听… <strong id="vk-agent-mic-timer">00:00</strong></span>
                        <div class="vk-agent-meter-track"><div class="vk-agent-meter-fill" id="vk-agent-mic-meter"></div></div>
                        <button type="button" class="btn btn-secondary btn-sm" id="vk-agent-mic-cancel-btn">✖ 取消</button>
                        <button type="button" class="btn btn-primary btn-sm" id="vk-agent-mic-finish-btn">✅ 说完了</button>
                    </div>
                    <div class="vk-agent-attachments" id="vk-agent-attachments" style="display:none;"></div>
                    <div class="vk-agent-input-row">
                        <textarea id="vk-agent-input" class="vk-agent-textarea" rows="2" placeholder="直接像聊天一样说你想怎么改或做什么（例如：“把前3条换成羊皮纸卡片加壁炉声，或者按住左边🎙️直接说话”；支持拖入文件夹/截图粘贴 Ctrl+V）"></textarea>
                        <button type="button" class="vk-mic-btn" id="vk-agent-mic-btn" title="点击开始麦克风语音输入，再点结束识别">🎙️ 说话</button>
                        <button type="button" class="btn btn-secondary" id="vk-agent-stop-btn" style="display:none; height:44px;">🛑 停止</button>
                        <button type="button" class="btn btn-primary" id="vk-agent-send-btn" style="height:44px; min-width:74px;">发送 ✨</button>
                    </div>
                    <div style="display:flex; justify-content:space-between; align-items:center; font-size:11px; color:var(--text-secondary); flex-wrap:wrap; gap:6px;">
                        <label style="display:inline-flex; align-items:center; gap:5px; cursor:pointer;">
                            <input type="checkbox" id="vk-agent-voice-autosend" checked>
                            <span>🎙️ 识别完成后直接发给 AI 执行（取消勾选可先修改文字）</span>
                        </label>
                        <span>Enter 发送 · Shift+Enter 换行 · 支持任意 OpenAI 兼容 / Claude / DeepSeek / Ollama</span>
                    </div>
                </div>
            </div>
        `;
        content.prepend(studio);
        _bindStudioEvents(studio);
        if (state.messages.length === 0) {
            _appendWelcomeMessage();
        }
        return studio;
    }

    function _dockPreviewIntoStudio() {
        const dock = document.getElementById('vk-agent-preview-dock');
        const previewCol = document.getElementById('reels-col-preview');
        if (!dock || !previewCol || previewCol.parentElement === dock) return;
        if (!state.previewPlaceholder && previewCol.parentNode) {
            state.previewPlaceholder = document.createComment('vk-reels-preview-home');
            previewCol.parentNode.insertBefore(state.previewPlaceholder, previewCol);
        }
        dock.appendChild(previewCol);
        requestAnimationFrame(() => {
            try { window.reelsPreviewZoom?.('fit'); } catch (_) {}
        });
    }

    function _restorePreviewHome() {
        const previewCol = document.getElementById('reels-col-preview');
        const holder = state.previewPlaceholder;
        if (previewCol && holder && holder.parentNode && previewCol.parentNode !== holder.parentNode) {
            holder.parentNode.insertBefore(previewCol, holder);
        }
        if (holder && holder.parentNode) {
            holder.parentNode.removeChild(holder);
        }
        state.previewPlaceholder = null;
        requestAnimationFrame(() => {
            try { window.reelsPreviewZoom?.('fit'); } catch (_) {}
        });
    }

    function setMode(targetMode, options = {}) {
        const mode = targetMode === 'agent' ? 'agent' : 'local';
        const persist = options.persist !== false;
        state.mode = mode;

        const btnAgent = document.getElementById('vk-mode-btn-agent');
        const btnLocal = document.getElementById('vk-mode-btn-local');
        if (btnAgent) btnAgent.classList.toggle('is-active', mode === 'agent');
        if (btnLocal) btnLocal.classList.toggle('is-active', mode === 'local');

        if (mode === 'agent') {
            _ensureStudioShell();
            document.body.classList.add('vk-mode-ai-agent');
            _dockPreviewIntoStudio();
            refreshStageBar();
            renderMessages();
        } else {
            _restorePreviewHome();
            document.body.classList.remove('vk-mode-ai-agent');
        }

        if (persist) {
            try { localStorage.setItem(APP_MODE_KEY, mode); } catch (_) {}
        }
    }

    // ==================== 首次启动引导弹窗（选项 B） ====================
    function showModeOnboardingGuide(force = false) {
        if (!force) {
            try {
                if (localStorage.getItem(ONBOARDED_KEY) === '1' || localStorage.getItem(APP_MODE_KEY)) return;
            } catch (_) {}
        }
        if (document.getElementById('vk-mode-onboarding-modal')) return;

        const modal = document.createElement('div');
        modal.id = 'vk-mode-onboarding-modal';
        modal.className = 'vk-modal-overlay';
        modal.innerHTML = `
            <div class="vk-modal-card">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:10px;">
                    <h2 style="font-size:18px; margin:0;">👋 欢迎使用 VideoKit 双模式工作台</h2>
                    <button type="button" class="btn btn-secondary btn-sm" id="vk-onboard-close">✕</button>
                </div>
                <p style="font-size:13px; color:var(--text-secondary); margin:8px 0 4px; line-height:1.55;">
                    现在支持两种工作模式，<strong>所有工程与素材完全互通</strong>，以后随时可在顶部栏一键切换；软件也会自动记住你上次退出前的模式：
                </p>
                <div class="vk-onboarding-grid">
                    <div class="vk-onboarding-option is-recommended">
                        <div style="font-size:15px; font-weight:700;">🤖 AI Agent 沟通制作模式</div>
                        <p style="font-size:12.5px; color:var(--text-secondary); line-height:1.55;">
                            像跟搭档聊天一样打字或<strong>🎙️ 点击麦克风直接说话</strong>，AI 自动读取工作区并分步执行建表、配音、换卡片边框字幕和预览。<br>
                            支持任意 <strong>OpenAI 兼容中转 / GPT / Claude / DeepSeek / Qwen / Gemini / 本地 Ollama</strong>。
                        </p>
                        <button type="button" class="btn btn-primary" id="vk-onboard-pick-agent" style="margin-top:auto;">🤖 进入 AI Agent 模式</button>
                    </div>
                    <div class="vk-onboarding-option">
                        <div style="font-size:15px; font-weight:700;">🎛️ 本地专业操作模式</div>
                        <p style="font-size:12.5px; color:var(--text-secondary); line-height:1.55;">
                            经典全功能控制台：完整展示 7 大功能标签页、三栏时间轴与批量表格，适合精细手动调参与老手高效剪辑。
                        </p>
                        <button type="button" class="btn btn-secondary" id="vk-onboard-pick-local" style="margin-top:auto;">🎛️ 使用本地操作模式</button>
                    </div>
                </div>
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; font-size:12px; color:var(--text-secondary);">
                    <span>提示：在 AI Agent 模式下可随时点击「⚙️ 配置模型」接入你常用的中转 API。</span>
                    <button type="button" class="btn btn-secondary btn-sm" id="vk-onboard-config-llm">⚙️ 顺便配置 AI 大模型 Key</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        const finishOnboarding = (pickedMode) => {
            try { localStorage.setItem(ONBOARDED_KEY, '1'); } catch (_) {}
            modal.remove();
            setMode(pickedMode, { persist: true });
        };

        modal.querySelector('#vk-onboard-pick-agent')?.addEventListener('click', () => finishOnboarding('agent'));
        modal.querySelector('#vk-onboard-pick-local')?.addEventListener('click', () => finishOnboarding('local'));
        modal.querySelector('#vk-onboard-close')?.addEventListener('click', () => finishOnboarding(state.mode || 'local'));
        modal.querySelector('#vk-onboard-config-llm')?.addEventListener('click', () => {
            finishOnboarding('agent');
            openQuickSettingsModal();
        });
    }

    // ==================== AI 大模型设置（设置页 & 快速弹窗共用） ====================
    function _applyPresetDefaultsToForm(prefix, presetId) {
        const def = PRESET_DEFAULTS[presetId] || PRESET_DEFAULTS.openai_relay;
        const protoEl = document.getElementById(`${prefix}-protocol`);
        const urlEl = document.getElementById(`${prefix}-base-url`);
        const modelEl = document.getElementById(`${prefix}-model`);
        if (protoEl) protoEl.value = def.protocol;
        if (urlEl && (presetId !== 'custom')) urlEl.value = def.baseUrl;
        if (modelEl && (!modelEl.value.trim() || presetId !== 'custom')) modelEl.value = def.model;
        _updateModelDatalist(`${prefix}-model-datalist`, def.models);
    }

    function _updateModelDatalist(datalistId, models = []) {
        const dl = document.getElementById(datalistId);
        if (!dl) return;
        dl.innerHTML = (Array.isArray(models) ? models : [])
            .map(m => `<option value="${_escapeHtml(m)}"></option>`)
            .join('');
    }

    function _readSettingsFormValues(prefix = 'ai-agent') {
        return {
            providerPreset: document.getElementById(`${prefix}-preset`)?.value || 'ollama',
            protocol: document.getElementById(`${prefix}-protocol`)?.value || 'openai',
            baseUrl: document.getElementById(`${prefix}-base-url`)?.value?.trim() || '',
            apiKey: document.getElementById(`${prefix}-api-key`)?.value?.trim() || '',
            model: document.getElementById(`${prefix}-model`)?.value?.trim() || '',
            startupMode: document.getElementById(`${prefix}-startup-mode`)?.value || 'remember',
            privacyMode: document.getElementById(`${prefix}-privacy-mode`)?.value || 'local_strict',
            maxToolSteps: Number(document.getElementById(`${prefix}-max-steps`)?.value) || 8,
            voiceEngine: document.getElementById(`${prefix}-voice-engine`)?.value || 'auto',
            voiceLanguage: document.getElementById(`${prefix}-voice-lang`)?.value || 'auto',
            whisperBaseUrl: document.getElementById(`${prefix}-whisper-url`)?.value?.trim() || '',
            whisperApiKey: document.getElementById(`${prefix}-whisper-key`)?.value?.trim() || '',
        };
    }

    function _fillSettingsFormValues(prefix, cfg) {
        if (!cfg) return;
        const setVal = (id, val) => {
            const el = document.getElementById(id);
            if (el && val !== undefined && val !== null) el.value = String(val);
        };
        setVal(`${prefix}-preset`, cfg.providerPreset || 'ollama');
        setVal(`${prefix}-protocol`, cfg.protocol || 'openai');
        setVal(`${prefix}-base-url`, cfg.baseUrl || '');
        setVal(`${prefix}-api-key`, cfg.apiKey || '');
        setVal(`${prefix}-model`, cfg.model || '');
        setVal(`${prefix}-startup-mode`, cfg.startupMode || 'remember');
        setVal(`${prefix}-privacy-mode`, cfg.privacyMode || 'local_strict');
        setVal(`${prefix}-max-steps`, cfg.maxToolSteps || 8);
        setVal(`${prefix}-voice-engine`, cfg.voiceEngine || 'auto');
        setVal(`${prefix}-voice-lang`, cfg.voiceLanguage || 'auto');
        setVal(`${prefix}-whisper-url`, cfg.whisperBaseUrl || '');
        setVal(`${prefix}-whisper-key`, cfg.whisperApiKey || '');
        const def = PRESET_DEFAULTS[cfg.providerPreset] || PRESET_DEFAULTS.openai_relay;
        _updateModelDatalist(`${prefix}-model-datalist`, def.models);
    }

    async function syncSettingsFromServer() {
        try {
            const cfg = await _callApi('settings/ai-agent', 'GET');
            state.serverConfig = cfg;
            state.serverSummary = cfg.summary || null;
            _fillSettingsFormValues('ai-agent', cfg);
            _fillSettingsFormValues('vk-qm', cfg);
            _refreshBrainBadge();
            return cfg;
        } catch (err) {
            _refreshBrainBadge();
            return null;
        }
    }

    function _refreshBrainBadge() {
        const badge = document.getElementById('vk-agent-brain-badge');
        if (!badge) return;
        const s = state.serverSummary;
        if (!s) {
            badge.className = 'vk-agent-brain-badge is-unconfigured';
            badge.textContent = '⚙️ 点击配置 AI 大模型';
            return;
        }
        if (s.isLocalStrict || s.privacyMode === 'local_strict') {
            badge.className = 'vk-agent-brain-badge';
            badge.textContent = `🔒 纯本地(${s.providerPreset === 'ollama' ? (s.model || 'Ollama') : '内置规则'}) · 零外传`;
            return;
        }
        if (!s.configured) {
            badge.className = 'vk-agent-brain-badge is-unconfigured';
            badge.textContent = '⚠️ 未配置 LLM Key · 点击接入本地 Ollama 或脱敏 API';
            return;
        }
        badge.className = 'vk-agent-brain-badge';
        badge.textContent = `🛡️ ${s.model || s.providerPreset} · 脱敏云端`;
    }

    async function saveSettingsFromForm(prefix = 'ai-agent') {
        const payload = _readSettingsFormValues(prefix);
        const statusEl = document.getElementById(`${prefix === 'vk-qm' ? 'vk-qm-status' : 'ai-agent-settings-status'}`);
        if (statusEl) statusEl.textContent = '正在保存…';
        try {
            const saved = await _callApi('settings/ai-agent', 'POST', payload);
            state.serverConfig = saved;
            state.serverSummary = saved.summary || null;
            _fillSettingsFormValues('ai-agent', saved);
            _fillSettingsFormValues('vk-qm', saved);
            _refreshBrainBadge();
            if (statusEl) statusEl.textContent = '✅ 已保存并生效';
            _toast('AI Agent 模型设置已保存！', 'success');
            return saved;
        } catch (err) {
            if (statusEl) statusEl.textContent = `❌ ${err.message}`;
            _toast(`保存失败：${err.message}`, 'error');
            return null;
        }
    }

    async function testSettingsFromForm(prefix = 'ai-agent') {
        const payload = _readSettingsFormValues(prefix);
        const statusEl = document.getElementById(`${prefix === 'vk-qm' ? 'vk-qm-status' : 'ai-agent-settings-status'}`);
        if (statusEl) statusEl.textContent = '⏳ 正在测试模型连通性…';
        try {
            const res = await _callApi('settings/ai-agent/test', 'POST', payload);
            if (res.ok) {
                const msg = `✅ 连接成功 (${res.latencyMs}ms · ${res.model})：${res.preview || 'OK'}`;
                if (statusEl) statusEl.textContent = msg;
                _toast('AI 大模型连接测试通过！记得点击保存', 'success');
            } else {
                if (statusEl) statusEl.textContent = `❌ ${res.error || '测试失败'}`;
                _toast(`测试失败：${res.error}`, 'error');
            }
        } catch (err) {
            if (statusEl) statusEl.textContent = `❌ ${err.message}`;
            _toast(`测试出错：${err.message}`, 'error');
        }
    }

    async function fetchModelsFromForm(prefix = 'ai-agent') {
        const payload = _readSettingsFormValues(prefix);
        const statusEl = document.getElementById(`${prefix === 'vk-qm' ? 'vk-qm-status' : 'ai-agent-settings-status'}`);
        if (statusEl) statusEl.textContent = '⏳ 正在拉取模型列表…';
        try {
            const res = await _callApi('settings/ai-agent/models', 'POST', payload);
            const models = Array.isArray(res.models) ? res.models : [];
            _updateModelDatalist(`${prefix}-model-datalist`, models);
            const modelEl = document.getElementById(`${prefix}-model`);
            if (models.length && modelEl && !modelEl.value.trim()) {
                modelEl.value = models[0];
            }
            if (statusEl) statusEl.textContent = `✅ 已获取 ${models.length} 个候选模型（请点击模型输入框下拉选择）`;
        } catch (err) {
            if (statusEl) statusEl.textContent = `⚠️ 拉取失败：${err.message}`;
        }
    }

    function openQuickSettingsModal() {
        if (document.getElementById('vk-agent-quick-settings-modal')) return;
        const modal = document.createElement('div');
        modal.id = 'vk-agent-quick-settings-modal';
        modal.className = 'vk-modal-overlay';
        modal.innerHTML = `
            <div class="vk-modal-card">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; margin-bottom:10px;">
                    <h3 style="margin:0; font-size:16px;">🔒 配置 AI 模型与本地隐私（推荐纯本地 Ollama · 不上传电脑信息）</h3>
                    <button type="button" class="btn btn-secondary btn-sm" id="vk-qm-close">✕</button>
                </div>
                <div style="margin-bottom:10px; padding:8px 10px; border-radius:8px; background:rgba(16,185,129,0.12); border:1px solid rgba(16,185,129,0.35); font-size:12px; color:#a7f3d0;">
                    <b>🔒 本地隐私防护</b>：默认为「纯本地模式」，仅允许本机内置规则 / 本机 Ollama (127.0.0.1)，电脑路径与工程数据绝不发往外网免费或云端 API。
                </div>
                <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap:10px; margin-bottom:10px;">
                    <div class="form-group" style="margin-bottom:0;">
                        <label class="form-label" for="vk-qm-privacy-mode">🔒 隐私外发策略</label>
                        <select id="vk-qm-privacy-mode" class="form-select">
                            <option value="local_strict">🔒 纯本地模式（绝不传外网 API · 推荐）</option>
                            <option value="cloud_redacted">🛡️ 脱敏云端模式（自动隐去路径/用户名）</option>
                        </select>
                    </div>
                    <div class="form-group" style="margin-bottom:0;">
                        <label class="form-label" for="vk-qm-preset">接口平台预设</label>
                        <select id="vk-qm-preset" class="form-select">
                            <option value="ollama">🔒 本地 Ollama（免 Key · 仅本机）</option>
                            <option value="openai_relay">OpenAI 兼容中转 / OneAPI / NewAPI</option>
                            <option value="openai">OpenAI 官方 (GPT)</option>
                            <option value="anthropic">Anthropic 官方 (Claude)</option>
                            <option value="deepseek">DeepSeek 官方</option>
                            <option value="qwen">通义千问 Qwen</option>
                            <option value="gemini_native">Gemini（复用软件内 Key）</option>
                            <option value="custom">自定义 (OpenAI / Anthropic 兼容)</option>
                        </select>
                    </div>
                    <div class="form-group" style="margin-bottom:0;">
                        <label class="form-label" for="vk-qm-protocol">协议格式</label>
                        <select id="vk-qm-protocol" class="form-select">
                            <option value="openai">OpenAI 兼容</option>
                            <option value="anthropic">Anthropic 原生</option>
                            <option value="gemini">Gemini 原生</option>
                        </select>
                    </div>
                </div>
                <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap:10px; margin-bottom:10px;">
                    <div class="form-group" style="margin-bottom:0;">
                        <label class="form-label" for="vk-qm-base-url">API 地址 (Base URL)</label>
                        <input type="text" id="vk-qm-base-url" class="form-input" placeholder="例如 https://你的中转站/v1">
                    </div>
                    <div class="form-group" style="margin-bottom:0;">
                        <label class="form-label" for="vk-qm-api-key">API Key</label>
                        <input type="password" id="vk-qm-api-key" class="form-input" placeholder="输入 Key（Ollama/复用Gemini可留空）" autocomplete="off">
                    </div>
                </div>
                <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap:10px; margin-bottom:10px;">
                    <div class="form-group" style="margin-bottom:0;">
                        <label class="form-label" for="vk-qm-model">模型名称</label>
                        <div style="display:flex; gap:6px;">
                            <input type="text" id="vk-qm-model" class="form-input" list="vk-qm-model-datalist" placeholder="输入或点右侧拉取">
                            <datalist id="vk-qm-model-datalist"></datalist>
                            <button type="button" class="btn btn-secondary btn-sm" id="vk-qm-fetch-models">🔄 拉取</button>
                        </div>
                    </div>
                    <div class="form-group" style="margin-bottom:0;">
                        <label class="form-label" for="vk-qm-startup-mode">启动默认模式</label>
                        <select id="vk-qm-startup-mode" class="form-select">
                            <option value="remember">记住上次退出前的模式</option>
                            <option value="agent">默认进入 AI Agent 模式</option>
                            <option value="local">默认进入本地操作模式</option>
                        </select>
                    </div>
                </div>
                <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap:10px; margin-bottom:12px;">
                    <div class="form-group" style="margin-bottom:0;">
                        <label class="form-label" for="vk-qm-voice-engine">🎙️ 语音输入识别引擎</label>
                        <select id="vk-qm-voice-engine" class="form-select">
                            <option value="auto">自动选择（优先软件已配转录服务 / Whisper）</option>
                            <option value="asr_provider">复用软件转录 (Groq/Deepgram/本地Whisper)</option>
                            <option value="openai_whisper">OpenAI Whisper 兼容</option>
                            <option value="webspeech">浏览器内置识别</option>
                        </select>
                    </div>
                    <div class="form-group" style="margin-bottom:0;">
                        <label class="form-label" for="vk-qm-voice-lang">语音识别语种</label>
                        <select id="vk-qm-voice-lang" class="form-select">
                            <option value="auto">自动 / 中文优先</option>
                            <option value="zh">中文 (zh)</option>
                            <option value="en">英语 (en)</option>
                        </select>
                    </div>
                </div>
                <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
                    <button type="button" class="btn btn-primary" id="vk-qm-save">💾 保存并应用</button>
                    <button type="button" class="btn btn-secondary" id="vk-qm-test">🔌 测试连接</button>
                    <button type="button" class="btn btn-secondary" id="vk-qm-go-full-settings">前往完整设置页</button>
                    <span id="vk-qm-status" style="font-size:12px; color:var(--text-secondary);"></span>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        _fillSettingsFormValues('vk-qm', state.serverConfig || {});

        modal.querySelector('#vk-qm-close')?.addEventListener('click', () => modal.remove());
        modal.querySelector('#vk-qm-preset')?.addEventListener('change', (e) => _applyPresetDefaultsToForm('vk-qm', e.target.value));
        modal.querySelector('#vk-qm-fetch-models')?.addEventListener('click', () => fetchModelsFromForm('vk-qm'));
        modal.querySelector('#vk-qm-test')?.addEventListener('click', () => testSettingsFromForm('vk-qm'));
        modal.querySelector('#vk-qm-save')?.addEventListener('click', async () => {
            const saved = await saveSettingsFromForm('vk-qm');
            if (saved) setTimeout(() => modal.remove(), 350);
        });
        modal.querySelector('#vk-qm-go-full-settings')?.addEventListener('click', () => {
            modal.remove();
            setMode('local', { persist: true });
            window.openPanelByName?.('settings');
        });
    }

    // ==================== 实时工作区快照 & 客户端工具执行器 ====================
    function _collectWorkspaceSnapshot(includeTasks = true) {
        const rs = window._reelsState;
        const activeTabEl = document.querySelector('.tab.active');
        const activeTab = activeTabEl?.dataset?.tab || 'batch-reels';
        if (!rs || !Array.isArray(rs.tasks)) {
            return {
                mode: state.mode,
                activeTab,
                taskCount: 0,
                tasks: [],
                activeTask: null,
            };
        }
        const tasks = rs.tasks || [];
        const activeIdx = Math.min(Math.max(0, Number(rs.activeTaskIndex ?? rs.selectedIndex ?? 0)), Math.max(0, tasks.length - 1));
        const activeTask = tasks[activeIdx] || null;

        let missingVideoCount = 0;
        let missingAudioCount = 0;
        let missingTextCount = 0;
        const mappedTasks = tasks.slice(0, 30).map((t, idx) => {
            const hasVideo = Boolean(t.bgVideoPath || t.videoPath || (Array.isArray(t.videoPaths) && t.videoPaths.length));
            const hasAudio = Boolean(t.audioPath || t.voicePath);
            const hasSourceText = Boolean(String(t.sourceText || t.text || '').trim());
            if (!hasVideo) missingVideoCount++;
            if (!hasAudio) missingAudioCount++;
            if (!hasSourceText) missingTextCount++;
            return {
                index: idx,
                title: t.title || t.name || `任务 #${idx + 1}`,
                hasVideo,
                hasAudio,
                hasSourceText,
                sourcePreview: String(t.sourceText || '').slice(0, 48),
                aspectRatio: t.aspectRatio || rs.aspectRatio || '9:16',
                customDuration: t.customDuration || null,
            };
        });

        return {
            mode: state.mode,
            activeTab,
            taskCount: tasks.length,
            activeIndex: activeIdx,
            missingStats: { missingVideoCount, missingAudioCount, missingTextCount },
            aspectRatio: activeTask?.aspectRatio || rs.aspectRatio || '9:16',
            activeTask: activeTask ? {
                index: activeIdx,
                title: activeTask.title || `任务 #${activeIdx + 1}`,
                sourceText: String(activeTask.sourceText || '').slice(0, 300),
                translateText: String(activeTask.translateText || '').slice(0, 300),
                scrollText: String(activeTask.scrollText || '').slice(0, 200),
                videoPath: activeTask.bgVideoPath || activeTask.videoPath || '',
                audioPath: activeTask.audioPath || activeTask.voicePath || '',
                aspectRatio: activeTask.aspectRatio || rs.aspectRatio || '9:16',
                customDuration: activeTask.customDuration || null,
            } : null,
            ...(includeTasks ? { tasks: mappedTasks } : {}),
        };
    }

    function refreshStageBar() {
        const select = document.getElementById('vk-agent-task-select');
        const stats = document.getElementById('vk-agent-stage-stats');
        const undoBtn = document.getElementById('vk-agent-undo-btn');
        const snap = _collectWorkspaceSnapshot(true);

        if (select) {
            const list = Array.isArray(snap.tasks) ? snap.tasks : [];
            if (!list.length) {
                select.innerHTML = '<option value="0">暂无批量任务行（可让 AI 创建）</option>';
            } else {
                select.innerHTML = list.map(t => `<option value="${t.index}" ${t.index === snap.activeIndex ? 'selected' : ''}>#${t.index + 1} ${_escapeHtml(t.title)}</option>`).join('');
            }
        }
        if (stats) {
            stats.textContent = snap.taskCount
                ? `共 ${snap.taskCount} 条任务 · 画幅 ${snap.aspectRatio} · 缺视频 ${snap.missingStats?.missingVideoCount || 0} / 缺配音 ${snap.missingStats?.missingAudioCount || 0}`
                : '当前尚未导入任务，可直接告诉 AI 或拖入文件夹';
        }
        if (undoBtn) {
            undoBtn.disabled = state.undoStack.length === 0;
        }
    }

    function _captureUndoSnapshot() {
        try {
            const rs = window._reelsState;
            if (!rs || !Array.isArray(rs.tasks)) return false;
            const clone = JSON.parse(JSON.stringify({
                tasks: rs.tasks,
                activeTaskIndex: rs.activeTaskIndex ?? rs.selectedIndex ?? 0,
            }));
            state.undoStack.push(clone);
            if (state.undoStack.length > 12) state.undoStack.shift();
            refreshStageBar();
            return true;
        } catch (_) {
            return false;
        }
    }

    function undoLastAgentChange() {
        const snap = state.undoStack.pop();
        if (snap && window._reelsState) {
            window._reelsState.tasks = snap.tasks;
            if ('activeTaskIndex' in window._reelsState) window._reelsState.activeTaskIndex = snap.activeTaskIndex;
            if ('selectedIndex' in window._reelsState) window._reelsState.selectedIndex = snap.activeTaskIndex;
            try { window.renderReelsTaskList?.(); } catch (_) {}
            try { window.reelsRefreshPreview?.(); } catch (_) {}
            refreshStageBar();
            _toast('已撤销上一步 AI 修改', 'success');
            return { ok: true, message: '已恢复至上一次操作前状态' };
        }
        try {
            if (typeof window.ReelsWorkspaceCopilot?.undo === 'function') {
                window.ReelsWorkspaceCopilot.undo();
                refreshStageBar();
                return { ok: true };
            }
        } catch (_) {}
        return { ok: false, message: '当前没有可撤销的历史记录' };
    }

    async function _runLegacyCopilotActions(actions = []) {
        if (!Array.isArray(actions) || !actions.length) return { ok: true, executed: 0 };
        if (typeof window._executeWorkspaceCopilotActions === 'function') {
            const res = await window._executeWorkspaceCopilotActions(actions);
            refreshStageBar();
            return { ok: true, executed: actions.length, detail: res || null };
        }
        return { ok: false, error: '当前页面尚未加载批量工作台执行器' };
    }

    async function _executeClientToolCall(tc) {
        const name = String(tc?.name || '');
        const a = tc?.arguments || {};

        if (name === 'inspect_workspace') {
            return { ok: true, snapshot: _collectWorkspaceSnapshot(a.includeTasks !== false) };
        }

        if (name === 'navigate_tab_or_panel') {
            if (a.panel === 'ai_agent_settings') {
                openQuickSettingsModal();
                return { ok: true, opened: 'ai_agent_settings' };
            }
            if (a.panel) {
                if (a.panel === 'subtitle_preset_library') {
                    document.getElementById('reels-subtitle-preset-lib-btn')?.click();
                    return { ok: true, opened: 'subtitle_preset_library' };
                }
                await _runLegacyCopilotActions([{ type: 'open_panel', target: a.panel }]);
                return { ok: true, opened: a.panel };
            }
            if (a.tab) {
                if (a.tab !== 'batch-reels') {
                    setMode('local', { persist: true });
                }
                window.openPanelByName?.(a.tab);
                return { ok: true, activeTab: a.tab };
            }
            return { ok: true };
        }

        if (name === 'manage_batch_tasks') {
            const rs = window._reelsState;
            const op = a.operation;
            if (op === 'select_row') {
                const idx = Number(a.rowIndex || 0);
                if (typeof window.selectReelsTask === 'function') {
                    window.selectReelsTask(idx);
                    refreshStageBar();
                    return { ok: true, selectedIndex: idx };
                }
                return { ok: false, error: '当前无法切换任务行' };
            }
            if (op === 'add_row') {
                document.getElementById('reels-add-task-btn')?.click();
                refreshStageBar();
                return { ok: true, taskCount: window._reelsState?.tasks?.length || 0 };
            }
            if (op === 'create_from_items' && Array.isArray(a.items)) {
                const res = await _runLegacyCopilotActions([{
                    type: 'create_batch_from_text',
                    items: a.items,
                }]);
                // 若 _executeWorkspaceCopilotActions 不包含视频/音频直绑字段，手动补全
                if (rs && Array.isArray(rs.tasks)) {
                    const tailStart = Math.max(0, rs.tasks.length - a.items.length);
                    a.items.forEach((it, i) => {
                        const target = rs.tasks[tailStart + i];
                        if (!target) return;
                        if (it.videoPath && !target.bgVideoPath) target.bgVideoPath = it.videoPath;
                        if (it.audioPath && !target.audioPath) target.audioPath = it.audioPath;
                        if (it.scrollText && !target.scrollText) target.scrollText = it.scrollText;
                        if (it.customDuration && !target.customDuration) target.customDuration = it.customDuration;
                    });
                    try { window.renderReelsTaskList?.(); window.reelsRefreshPreview?.(); } catch (_) {}
                }
                refreshStageBar();
                return { ...res, taskCount: window._reelsState?.tasks?.length || 0 };
            }
            if (op === 'update_active' && a.patch && rs && Array.isArray(rs.tasks)) {
                const activeIdx = Math.min(Math.max(0, Number(rs.activeTaskIndex ?? rs.selectedIndex ?? 0)), rs.tasks.length - 1);
                const task = rs.tasks[activeIdx];
                if (!task) return { ok: false, error: '当前没有可编辑的任务行' };
                const p = a.patch;
                if (p.sourceText !== undefined) task.sourceText = p.sourceText;
                if (p.translateText !== undefined) task.translateText = p.translateText;
                if (p.scrollText !== undefined) task.scrollText = p.scrollText;
                if (p.videoPath !== undefined) task.bgVideoPath = p.videoPath;
                if (p.audioPath !== undefined) task.audioPath = p.audioPath;
                if (p.customDuration !== undefined) task.customDuration = p.customDuration;
                try {
                    window.selectReelsTask?.(activeIdx);
                    window.renderReelsTaskList?.();
                    window.reelsRefreshPreview?.();
                } catch (_) {}
                refreshStageBar();
                return { ok: true, updatedIndex: activeIdx, title: task.title };
            }
            if (op === 'fill_empty') {
                return _runLegacyCopilotActions([{ type: 'fill_empty_tasks', patch: a.patch || {} }]);
            }
            if (op === 'delete_empty') {
                return _runLegacyCopilotActions([{ type: 'delete_empty_tasks' }]);
            }
            if (op === 'clear_all' && rs && Array.isArray(rs.tasks)) {
                rs.tasks = [];
                try { window.renderReelsTaskList?.(); window.reelsRefreshPreview?.(); } catch (_) {}
                refreshStageBar();
                return { ok: true, cleared: true };
            }
            return { ok: false, error: `暂不支持的任务操作: ${op}` };
        }

        if (name === 'apply_card_preset') {
            if (a.addKind === 'xiaohua' || a.addKind === 'textcard') {
                return _runLegacyCopilotActions([{ type: 'add_overlay', kind: a.addKind }]);
            }
            return _runLegacyCopilotActions([{
                type: 'apply_card_preset',
                category: a.category || 'all',
                query: a.query || '',
                random: Boolean(a.random),
                preserveText: a.preserveText !== false,
                scope: a.scope || 'active_task',
            }]);
        }

        if (name === 'configure_visual_layers') {
            const actions = [];
            const scope = a.scope || 'active_task';
            if (a.decor) actions.push({ type: 'set_decor', ...a.decor, scope });
            if (a.sticker) actions.push({ type: 'set_sticker', ...a.sticker, scope });
            if (a.intro) actions.push({ type: 'set_intro', ...a.intro, scope });
            if (a.cta) actions.push({ type: 'set_cta', ...a.cta, scope });
            if (a.scroll) actions.push({ type: 'set_scroll_preset', ...a.scroll, scope });
            if (a.aspectRatio) actions.push({ type: 'set_aspect_ratio', ratio: a.aspectRatio, bgMode: a.bgMode || 'cover', scope });
            if (a.bgScale !== undefined || a.customDuration !== undefined) {
                actions.push({
                    type: 'set_batch_params',
                    params: {
                        ...(a.bgScale !== undefined ? { bgScale: a.bgScale } : {}),
                        ...(a.customDuration !== undefined ? { customDuration: a.customDuration, loopFill: a.loopFill !== false } : {}),
                    },
                    scope,
                });
            }
            return _runLegacyCopilotActions(actions);
        }

        if (name === 'configure_subtitle_style') {
            return _runLegacyCopilotActions([{ type: 'set_subtitle_style', ...a, scope: a.scope || 'active_task' }]);
        }

        if (name === 'configure_audio_and_bgm') {
            const actions = [{ type: 'set_audio_bgm', ...a, scope: a.scope || 'active_task' }];
            if (a.runAlign) actions.push({ type: 'align_subtitles', scope: a.scope || 'active_task' });
            return _runLegacyCopilotActions(actions);
        }

        if (name === 'run_project_action') {
            const scope = a.scope || 'active_task';
            if (a.action === 'undo_last') return undoLastAgentChange();
            if (a.action === 'save_project') {
                if (typeof window.saveBatchReelsProject === 'function') {
                    await window.saveBatchReelsProject();
                    return { ok: true, saved: true };
                }
                document.getElementById('reels-save-project-btn')?.click();
                return { ok: true, saved: true };
            }
            if (a.action === 'preview_play') {
                document.getElementById('vk-agent-play-btn')?.click();
                return { ok: true, playing: true };
            }
            if (a.action === 'preview_pause') {
                window.reelsPausePreview?.();
                return { ok: true, paused: true };
            }
            if (a.action === 'align_subtitles') return _runLegacyCopilotActions([{ type: 'align_subtitles', scope }]);
            if (a.action === 'export_batch') return _runLegacyCopilotActions([{ type: 'export_batch', scope }]);
        }

        return { ok: false, error: `未实现的客户端工具: ${name}` };
    }

    // ==================== 对话流与工具闭环驱动 ====================
    function _appendWelcomeMessage() {
        state.messages.push({
            role: 'assistant',
            content: [
                '你好！欢迎进入 **VideoKit AI 沟通制作模式** ✨',
                '你可以像跟剪辑搭档说话一样直接打字，或者点 **🎙️ 说话** 语音下达指令，我会分步调用 VideoKit 功能帮你完成：',
                '- 🃏 **换风格包装**：*“换成奶油小话卡片，加上圣诞纯净静态边框不要粒子”*',
                '- 🗣️ **配音与建表**：*“帮我用温柔中文女声配一段晨间祷告，放到第 1 条任务并自动打轴”*',
                '- 🎬 **字幕与画幅**：*“切 16:9 横屏，T 字幕字号调到 58，背景静音配乐 20%”*',
                '- 📂 **本地扫描与模仿**：可直接 **拖入文件夹/视频/音频/CSV** 或 **Ctrl+V 粘贴爆款截图**。',
            ].join('\n'),
            quickReplies: ['先帮我体检一下当前工程', '换成奶油小话卡片', '配置 / 切换大模型'],
        });
    }

    function renderMessages() {
        const container = document.getElementById('vk-agent-messages');
        if (!container) return;
        const html = state.messages.map((msg, idx) => {
            const isUser = msg.role === 'user';
            const cls = isUser ? 'is-user' : 'is-ai';
            const stepsHtml = Array.isArray(msg.steps) && msg.steps.length
                ? `<div class="vk-agent-steps-box">${msg.steps.map(s => `<span class="vk-agent-step-pill">${_escapeHtml(s)}</span>`).join('')}</div>`
                : '';
            const qrHtml = Array.isArray(msg.quickReplies) && msg.quickReplies.length
                ? `<div class="vk-agent-quick-replies">${msg.quickReplies.map(q => `<button type="button" class="vk-agent-qr-btn" data-msg-qr="${_escapeHtml(q)}">${_escapeHtml(q)}</button>`).join('')}</div>`
                : '';
            const confirmHtml = msg.confirm && !msg.confirmResolved
                ? `<div class="vk-agent-confirm-card">
                        <div style="font-size:12px; font-weight:700; color:#fde68a;">⚠️ 需要你确认的高影响操作</div>
                        <div style="font-size:12px;">${(msg.confirm.pendingToolCalls || []).map(t => `• ${_escapeHtml(t.label)}`).join('<br>')}</div>
                        <div style="display:flex; gap:8px;">
                            <button type="button" class="btn btn-primary btn-sm" data-confirm-idx="${idx}" data-confirm-ok="1">✅ 确认执行</button>
                            <button type="button" class="btn btn-secondary btn-sm" data-confirm-idx="${idx}" data-confirm-ok="0">❌ 取消</button>
                        </div>
                   </div>`
                : '';
            const attachHtml = Array.isArray(msg.attachLabels) && msg.attachLabels.length
                ? `<div style="font-size:11px; opacity:0.85; margin-bottom:4px;">📎 ${msg.attachLabels.map(l => _escapeHtml(l)).join(' · ')}</div>`
                : '';

            return `
                <div class="vk-agent-msg-row ${cls}">
                    <div class="vk-agent-bubble">${attachHtml}${_renderRichText(msg.content)}${stepsHtml}${confirmHtml}</div>
                    ${qrHtml}
                </div>
            `;
        }).join('');

        const thinkingHtml = state.busy
            ? `<div class="vk-agent-msg-row is-ai">
                    <div class="vk-agent-bubble" style="border-style:dashed;">
                        <div>⏳ ${_escapeHtml(state.liveProgressText || 'AI Agent 正在思考并规划步骤…')}</div>
                        ${state.liveSteps.length ? `<div class="vk-agent-steps-box">${state.liveSteps.map(s => `<span class="vk-agent-step-pill">${_escapeHtml(s)}</span>`).join('')}</div>` : ''}
                    </div>
               </div>`
            : '';

        container.innerHTML = html + thinkingHtml;
        container.scrollTop = container.scrollHeight;
    }

    async function _processAgentResponse(res) {
        let current = res;
        let snapshotCaptured = false;

        while (current && current.status === 'tool_requests' && Array.isArray(current.toolCalls)) {
            if (!snapshotCaptured) {
                _captureUndoSnapshot();
                snapshotCaptured = true;
            }
            const results = [];
            for (const tc of current.toolCalls) {
                state.liveProgressText = tc.label || `正在执行 ${tc.name}…`;
                if (Array.isArray(current.steps)) state.liveSteps = current.steps;
                renderMessages();
                let execResult;
                try {
                    execResult = await _executeClientToolCall(tc);
                } catch (err) {
                    execResult = { ok: false, error: err.message };
                }
                results.push({ toolCallId: tc.id, name: tc.name, result: execResult });
            }
            state.liveProgressText = '正在总结执行结果…';
            renderMessages();
            current = await _callApi('ai-agent/tool-results', 'POST', {
                sessionId: current.sessionId,
                results,
            });
        }

        if (current?.status === 'deterministic_fallback' && Array.isArray(current.actions) && current.actions.length > 0) {
            _captureUndoSnapshot();
            if (!current.requiresConfirm) {
                await _runLegacyCopilotActions(current.actions);
            }
        }

        if (current?.status === 'confirm_required') {
            state.messages.push({
                role: 'assistant',
                content: current.reply || '请确认是否执行以下高风险操作：',
                steps: current.steps || [],
                confirm: {
                    sessionId: current.sessionId,
                    confirmToken: current.confirmToken,
                    pendingToolCalls: current.pendingToolCalls || [],
                },
            });
            return;
        }

        state.messages.push({
            role: 'assistant',
            content: current?.reply || '已完成处理。',
            steps: current?.steps || state.liveSteps || [],
            quickReplies: current?.quickReplies || (current?.status === 'needs_config' ? ['配置 / 切换大模型'] : []),
        });
    }

    async function sendUserMessage(overrideText = null) {
        if (state.busy) return;
        const inputEl = document.getElementById('vk-agent-input');
        const rawText = overrideText !== null ? String(overrideText) : String(inputEl?.value || '');
        const text = rawText.trim();
        if (!text && state.pendingImages.length === 0 && state.pendingPaths.length === 0) return;

        if (text === '配置 / 切换大模型') {
            openQuickSettingsModal();
            return;
        }

        const images = [...state.pendingImages];
        const droppedPaths = [...state.pendingPaths];
        const attachLabels = [
            ...images.map((_, i) => `参考图 #${i + 1}`),
            ...droppedPaths.map(p => p.split(/[\\/]/).pop() || p),
        ];

        if (overrideText === null && inputEl) inputEl.value = '';
        state.pendingImages = [];
        state.pendingPaths = [];
        _renderPendingAttachments();

        const history = state.messages
            .filter(m => ['user', 'assistant'].includes(m.role) && m.content)
            .slice(-10)
            .map(m => ({ role: m.role, content: m.content }));

        state.messages.push({ role: 'user', content: text || '（已附带素材/截图）', attachLabels });
        state.busy = true;
        state.liveProgressText = '正在发送给 AI Agent…';
        state.liveSteps = [];
        _updateBusyButtons(true);
        renderMessages();

        try {
            const res = await _callApi('ai-agent/chat', 'POST', {
                message: text,
                images,
                droppedPaths,
                history,
                workspaceSnapshot: _collectWorkspaceSnapshot(true),
            });
            state.activeSessionId = res?.sessionId || null;
            await _processAgentResponse(res);
        } catch (err) {
            state.messages.push({
                role: 'assistant',
                content: `⚠️ 对话失败：${err.message}`,
                quickReplies: ['配置 / 切换大模型'],
            });
        } finally {
            state.busy = false;
            state.activeSessionId = null;
            state.liveProgressText = '';
            state.liveSteps = [];
            _updateBusyButtons(false);
            refreshStageBar();
            renderMessages();
        }
    }

    async function _respondConfirmation(msgIdx, confirmed) {
        const msg = state.messages[msgIdx];
        if (!msg?.confirm || msg.confirmResolved || state.busy) return;
        msg.confirmResolved = true;
        state.busy = true;
        state.activeSessionId = msg.confirm.sessionId;
        state.liveProgressText = confirmed ? '正在执行已确认操作…' : '已取消，正在告知 AI…';
        _updateBusyButtons(true);
        renderMessages();
        try {
            const res = await _callApi('ai-agent/chat', 'POST', {
                sessionId: msg.confirm.sessionId,
                confirmToken: msg.confirm.confirmToken,
                confirmed: Boolean(confirmed),
            });
            await _processAgentResponse(res);
        } catch (err) {
            state.messages.push({ role: 'assistant', content: `⚠️ 处理确认失败：${err.message}` });
        } finally {
            state.busy = false;
            state.activeSessionId = null;
            state.liveProgressText = '';
            _updateBusyButtons(false);
            refreshStageBar();
            renderMessages();
        }
    }

    function _updateBusyButtons(busy) {
        const sendBtn = document.getElementById('vk-agent-send-btn');
        const stopBtn = document.getElementById('vk-agent-stop-btn');
        if (sendBtn) sendBtn.disabled = busy;
        if (stopBtn) stopBtn.style.display = busy ? 'inline-flex' : 'none';
    }

    // ==================== 🎙️ 麦克风直接说话输入 ====================
    function _cleanupMicResources() {
        clearInterval(state.mic.timerId);
        cancelAnimationFrame(state.mic.rafId);
        state.mic.timerId = null;
        state.mic.rafId = null;
        try {
            if (state.mic.stream) {
                state.mic.stream.getTracks().forEach(t => t.stop());
            }
        } catch (_) {}
        try {
            if (state.mic.audioCtx && state.mic.audioCtx.state !== 'closed') {
                state.mic.audioCtx.close();
            }
        } catch (_) {}
        state.mic.stream = null;
        state.mic.audioCtx = null;
        state.mic.recording = false;

        const micBtn = document.getElementById('vk-agent-mic-btn');
        const voiceBar = document.getElementById('vk-agent-voice-bar');
        if (micBtn) {
            micBtn.classList.remove('is-recording');
            micBtn.textContent = '🎙️ 说话';
        }
        if (voiceBar) voiceBar.style.display = 'none';
    }

    async function toggleVoiceRecording() {
        if (state.mic.recording) {
            stopVoiceRecording(false);
            return;
        }
        if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
            _toast('当前环境不支持麦克风录音 API', 'error');
            return;
        }

        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
            });
            state.mic.stream = stream;
            state.mic.chunks = [];
            state.mic.cancelled = false;
            state.mic.startedAt = Date.now();
            state.mic.recording = true;

            const preferredTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];
            const mimeType = preferredTypes.find(t => window.MediaRecorder?.isTypeSupported?.(t)) || '';
            const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
            state.mic.mediaRecorder = recorder;

            recorder.ondataavailable = (ev) => {
                if (ev.data && ev.data.size > 0) state.mic.chunks.push(ev.data);
            };

            recorder.onstop = async () => {
                const wasCancelled = state.mic.cancelled;
                const chunks = [...state.mic.chunks];
                const recMime = recorder.mimeType || 'audio/webm';
                _cleanupMicResources();
                if (wasCancelled || !chunks.length) return;

                const blob = new Blob(chunks, { type: recMime });
                const ext = recMime.includes('ogg') ? 'ogg' : 'webm';
                await _handleRecordedAudioBlob(blob, `voice.${ext}`);
            };

            // 音量指示条动画
            try {
                const AudioCtx = window.AudioContext || window.webkitAudioContext;
                if (AudioCtx) {
                    const audioCtx = new AudioCtx();
                    state.mic.audioCtx = audioCtx;
                    const src = audioCtx.createMediaStreamSource(stream);
                    const analyser = audioCtx.createAnalyser();
                    analyser.fftSize = 128;
                    src.connect(analyser);
                    const dataArr = new Uint8Array(analyser.frequencyBinCount);
                    const tickMeter = () => {
                        if (!state.mic.recording) return;
                        analyser.getByteFrequencyData(dataArr);
                        let sum = 0;
                        for (let i = 0; i < dataArr.length; i++) sum += dataArr[i];
                        const avg = sum / (dataArr.length || 1);
                        const pct = Math.min(100, Math.max(8, Math.round((avg / 140) * 100)));
                        const meterEl = document.getElementById('vk-agent-mic-meter');
                        if (meterEl) meterEl.style.width = `${pct}%`;
                        state.mic.rafId = requestAnimationFrame(tickMeter);
                    };
                    state.mic.rafId = requestAnimationFrame(tickMeter);
                }
            } catch (_) {}

            const micBtn = document.getElementById('vk-agent-mic-btn');
            const voiceBar = document.getElementById('vk-agent-voice-bar');
            const timerEl = document.getElementById('vk-agent-mic-timer');
            if (micBtn) {
                micBtn.classList.add('is-recording');
                micBtn.textContent = '⏹️ 停止';
            }
            if (voiceBar) voiceBar.style.display = 'flex';
            state.mic.timerId = setInterval(() => {
                if (!timerEl) return;
                const sec = Math.floor((Date.now() - state.mic.startedAt) / 1000);
                const mm = String(Math.floor(sec / 60)).padStart(2, '0');
                const ss = String(sec % 60).padStart(2, '0');
                timerEl.textContent = `${mm}:${ss}`;
            }, 250);

            recorder.start(250);
        } catch (err) {
            _cleanupMicResources();
            _toast(`无法开启麦克风：${err.message || '请检查系统麦克风权限'}`, 'error', 5000);
        }
    }

    function stopVoiceRecording(cancel = false) {
        if (!state.mic.recording) return;
        state.mic.cancelled = Boolean(cancel);
        try {
            if (state.mic.mediaRecorder && state.mic.mediaRecorder.state !== 'inactive') {
                state.mic.mediaRecorder.stop();
                return;
            }
        } catch (_) {}
        _cleanupMicResources();
    }

    async function _handleRecordedAudioBlob(blob, fileName) {
        const micBtn = document.getElementById('vk-agent-mic-btn');
        if (micBtn) {
            micBtn.disabled = true;
            micBtn.textContent = '⏳ 识别中…';
        }
        try {
            const voiceLang = state.serverConfig?.voiceLanguage || 'auto';
            const res = await _uploadVoiceAudio(blob, fileName, voiceLang);
            const transcript = String(res?.text || '').trim();
            if (!transcript) {
                _toast('没有听清内容，请靠近麦克风再试一次', 'warning');
                return;
            }
            const inputEl = document.getElementById('vk-agent-input');
            const autoSendEl = document.getElementById('vk-agent-voice-autosend');
            const shouldAutoSend = autoSendEl ? autoSendEl.checked : true;
            if (shouldAutoSend && !state.busy) {
                await sendUserMessage(transcript);
            } else if (inputEl) {
                inputEl.value = inputEl.value ? `${inputEl.value} ${transcript}` : transcript;
                inputEl.focus();
            }
        } catch (err) {
            _toast(`语音识别失败：${err.message}`, 'error', 5500);
            state.messages.push({
                role: 'assistant',
                content: `🎙️ 语音识别提示：${err.message}\n你可以直接在 **「⚙️ 模型设置 / 设置页」** 配置 Groq/Deepgram/OpenAI Whisper 或安装本地离线 Whisper。`,
                quickReplies: ['配置 / 切换大模型'],
            });
            renderMessages();
        } finally {
            if (micBtn) {
                micBtn.disabled = false;
                micBtn.textContent = '🎙️ 说话';
            }
        }
    }

    // ==================== 附件 & 事件绑定 ====================
    function _renderPendingAttachments() {
        const box = document.getElementById('vk-agent-attachments');
        if (!box) return;
        if (!state.pendingImages.length && !state.pendingPaths.length) {
            box.style.display = 'none';
            box.innerHTML = '';
            return;
        }
        box.style.display = 'flex';
        const imgHtml = state.pendingImages.map((src, i) => `
            <span class="vk-agent-attach-chip">
                <img src="${_escapeHtml(src)}" alt="ref">
                <span>参考图 #${i + 1}</span>
                <button type="button" class="btn btn-secondary btn-sm" data-rm-img="${i}" style="padding:0 4px;">✕</button>
            </span>
        `).join('');
        const pathHtml = state.pendingPaths.map((p, i) => `
            <span class="vk-agent-attach-chip">
                <span>📄 ${_escapeHtml(p.split(/[\\/]/).pop() || p)}</span>
                <button type="button" class="btn btn-secondary btn-sm" data-rm-path="${i}" style="padding:0 4px;">✕</button>
            </span>
        `).join('');
        box.innerHTML = imgHtml + pathHtml;
    }

    function _bindStudioEvents(studio) {
        studio.querySelector('#vk-agent-brain-badge')?.addEventListener('click', openQuickSettingsModal);
        studio.querySelector('#vk-agent-to-local-btn')?.addEventListener('click', () => setMode('local', { persist: true }));
        studio.querySelector('#vk-agent-open-guide-btn')?.addEventListener('click', () => showModeOnboardingGuide(true));
        studio.querySelector('#vk-agent-undo-btn')?.addEventListener('click', () => undoLastAgentChange());
        studio.querySelector('#vk-agent-new-chat-btn')?.addEventListener('click', () => {
            state.messages = [];
            _appendWelcomeMessage();
            renderMessages();
        });
        studio.querySelector('#vk-agent-task-select')?.addEventListener('change', (e) => {
            window.selectReelsTask?.(Number(e.target.value));
            refreshStageBar();
        });
        studio.querySelector('#vk-agent-fit-btn')?.addEventListener('click', () => window.reelsPreviewZoom?.('fit'));
        studio.querySelector('#vk-agent-play-btn')?.addEventListener('click', () => {
            if (window._reelsState?.isPlaying) {
                window.reelsPausePreview?.();
            } else {
                document.getElementById('reels-play-btn')?.click() || window.reelsPlayPreview?.();
            }
        });

        studio.querySelector('#vk-agent-send-btn')?.addEventListener('click', () => sendUserMessage());
        studio.querySelector('#vk-agent-stop-btn')?.addEventListener('click', async () => {
            if (state.activeSessionId) {
                try { await _callApi('ai-agent/cancel', 'POST', { sessionId: state.activeSessionId }); } catch (_) {}
            }
        });
        studio.querySelector('#vk-agent-mic-btn')?.addEventListener('click', () => toggleVoiceRecording());
        studio.querySelector('#vk-agent-mic-cancel-btn')?.addEventListener('click', () => stopVoiceRecording(true));
        studio.querySelector('#vk-agent-mic-finish-btn')?.addEventListener('click', () => stopVoiceRecording(false));

        const inputEl = studio.querySelector('#vk-agent-input');
        inputEl?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendUserMessage();
            }
        });

        inputEl?.addEventListener('paste', (e) => {
            const items = Array.from(e.clipboardData?.items || []);
            for (const item of items) {
                if (item.type && item.type.startsWith('image/')) {
                    const file = item.getAsFile();
                    if (!file) continue;
                    const reader = new FileReader();
                    reader.onload = () => {
                        if (typeof reader.result === 'string' && state.pendingImages.length < 3) {
                            state.pendingImages.push(reader.result);
                            _renderPendingAttachments();
                        }
                    };
                    reader.readAsDataURL(file);
                }
            }
        });

        studio.querySelector('#vk-agent-attachments')?.addEventListener('click', (e) => {
            const rmImg = e.target.closest('[data-rm-img]');
            if (rmImg) {
                state.pendingImages.splice(Number(rmImg.dataset.rmImg), 1);
                _renderPendingAttachments();
                return;
            }
            const rmPath = e.target.closest('[data-rm-path]');
            if (rmPath) {
                state.pendingPaths.splice(Number(rmPath.dataset.rmPath), 1);
                _renderPendingAttachments();
            }
        });

        studio.querySelector('#vk-agent-starters')?.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-prompt]');
            if (btn) sendUserMessage(btn.dataset.prompt);
        });

        studio.querySelector('#vk-agent-messages')?.addEventListener('click', (e) => {
            const qr = e.target.closest('[data-msg-qr]');
            if (qr) {
                sendUserMessage(qr.dataset.msgQr);
                return;
            }
            const cBtn = e.target.closest('[data-confirm-idx]');
            if (cBtn) {
                _respondConfirmation(Number(cBtn.dataset.confirmIdx), cBtn.dataset.confirmOk === '1');
            }
        });

        const chatPane = studio.querySelector('#vk-agent-chat-pane');
        if (chatPane) {
            chatPane.addEventListener('dragover', (e) => { e.preventDefault(); chatPane.classList.add('is-dragover'); });
            chatPane.addEventListener('dragleave', () => chatPane.classList.remove('is-dragover'));
            chatPane.addEventListener('drop', (e) => {
                e.preventDefault();
                chatPane.classList.remove('is-dragover');
                const files = Array.from(e.dataTransfer?.files || []);
                for (const f of files) {
                    const resolved = window.bridge?.getPathForFile?.(f) || f.path || f._serverPath || '';
                    if (resolved && !state.pendingPaths.includes(resolved)) {
                        state.pendingPaths.push(resolved);
                    } else if (f.type && f.type.startsWith('image/') && state.pendingImages.length < 3) {
                        const reader = new FileReader();
                        reader.onload = () => {
                            if (typeof reader.result === 'string') {
                                state.pendingImages.push(reader.result);
                                _renderPendingAttachments();
                            }
                        };
                        reader.readAsDataURL(f);
                    }
                }
                _renderPendingAttachments();
            });
        }
    }

    function _bindStaticControls() {
        document.getElementById('vk-mode-btn-agent')?.addEventListener('click', () => {
            if (typeof window.ReelsWorkspaceCopilot?.toggleUnified === 'function') {
                window.ReelsWorkspaceCopilot.toggleUnified();
                return;
            }
            setMode('agent', { persist: true });
        });
        document.getElementById('vk-mode-btn-local')?.addEventListener('click', () => setMode('local', { persist: true }));

        // 在 AI Agent 模式下如果用户点击顶部传统功能标签页，自动平滑切回本地操作模式展示对应面板
        document.querySelectorAll('.tabs .tab').forEach(tab => {
            tab.addEventListener('click', () => {
                if (state.mode === 'agent') {
                    setMode('local', { persist: true });
                }
            }, true);
        });

        // 绑定主设置页中新增的 AI Agent 大模型表单按钮
        document.getElementById('ai-agent-preset')?.addEventListener('change', (e) => _applyPresetDefaultsToForm('ai-agent', e.target.value));
        document.getElementById('ai-agent-fetch-models-btn')?.addEventListener('click', () => fetchModelsFromForm('ai-agent'));
        document.getElementById('ai-agent-test-btn')?.addEventListener('click', () => testSettingsFromForm('ai-agent'));
        document.getElementById('ai-agent-save-btn')?.addEventListener('click', () => saveSettingsFromForm('ai-agent'));
        document.getElementById('ai-agent-open-mode-btn')?.addEventListener('click', () => setMode('agent', { persist: true }));
        document.getElementById('ai-agent-toggle-key-vis')?.addEventListener('click', () => {
            const inp = document.getElementById('ai-agent-api-key');
            if (inp) inp.type = inp.type === 'password' ? 'text' : 'password';
        });

        if (window.electronAPI?.onAiAgentProgress && !state.progressUnsubscribe) {
            state.progressUnsubscribe = window.electronAPI.onAiAgentProgress((ev) => {
                if (!state.busy) return;
                if (ev?.message) state.liveProgressText = ev.message;
                if (Array.isArray(ev?.traceSteps)) state.liveSteps = ev.traceSteps;
                renderMessages();
            });
        }
    }

    async function init() {
        _bindStaticControls();

        // 启动直接进入本地专业操作界面，不再弹出「AI Agent / 本地模式」引导弹窗；
        // AI 助手统一作为右侧可随时呼出的辅助侧边栏使用。
        try {
            localStorage.setItem(ONBOARDED_KEY, '1');
            localStorage.setItem(APP_MODE_KEY, 'local');
        } catch (_) {}
        setMode('local', { persist: false });

        await syncSettingsFromServer();
    }

    window.AiAgentStudio = {
        init,
        setMode,
        getMode: () => state.mode,
        syncSettingsFromServer,
        openQuickSettingsModal,
        showModeOnboardingGuide,
        refreshStageBar,
        undoLastAgentChange,
        _test: {
            _escapeHtml,
            _renderRichText,
            _collectWorkspaceSnapshot,
            _executeClientToolCall,
            APP_MODE_KEY,
            ONBOARDED_KEY,
        },
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => { init(); });
    } else {
        init();
    }
})();
