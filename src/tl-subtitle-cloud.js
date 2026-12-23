/**
 * ClipFlow 云端字幕库互通模块 (TL Subtitle Cloud)
 * 直接内嵌 https://tl-subtitle-cloud.wheeler2026.workers.dev/ 原生界面，
 * 并通过顶部互通栏实现：编号读取/粘贴、一键应用样式到 ClipFlow、导入 PLAN 方案、下载透明 WebM、自动同步更新提示
 */
(function () {
  'use strict';

  const STATE = {
    baseUrl: 'https://tl-subtitle-cloud.wheeler2026.workers.dev',
    catalogVersion: '',
    total: 0,
    hasUpdate: false,
    modalOpen: false,
    pollTimer: null,
  };

  async function apiCall(endpoint, data = {}) {
    if (window.electronAPI && typeof window.electronAPI.apiCall === 'function') {
      const res = await window.electronAPI.apiCall(endpoint, data);
      if (!res || res.success === false) {
        throw new Error(res?.error || '请求失败');
      }
      return res.data;
    }
    throw new Error('当前环境不支持 Electron IPC 调用');
  }

  function _esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function _updateHeaderBadge() {
    const btn = document.getElementById('cf-tl-cloud-btn');
    if (!btn) return;
    const badge = btn.querySelector('.cf-cloud-badge');
    if (!badge) return;
    if (STATE.hasUpdate) {
      badge.textContent = '有更新';
      badge.style.background = '#f59e0b';
      badge.style.color = '#090d1a';
    } else if (STATE.total > 0) {
      badge.textContent = `${STATE.total}`;
      badge.style.background = 'rgba(56,189,248,0.2)';
      badge.style.color = '#38bdf8';
    } else {
      badge.textContent = '同步';
    }
  }

  function _renderMetaStrip() {
    const el = document.getElementById('cf-cloud-meta');
    if (!el) return;
    el.innerHTML = `
      <span>云端版本: <b>${_esc(STATE.catalogVersion || '实时')}</b></span>
      <span>总素材: <b>${STATE.total || '2191+'}</b> 款</span>
      <span style="color:#4ade80;">● 实时直连</span>
    `;
  }

  async function syncCheck(silent = true) {
    try {
      const info = await apiCall('tl-cloud/sync-check');
      STATE.catalogVersion = info.catalog_version || '';
      STATE.total = Number(info.total || 0);
      if (info.updated) {
        STATE.hasUpdate = true;
        if (typeof window.showToast === 'function') {
          window.showToast(`☁️ 云端字幕库已更新（共 ${STATE.total} 款样式），已同步最新库`, 'info');
        }
        const iframe = document.getElementById('cf-cloud-iframe');
        if (iframe && STATE.modalOpen) {
          iframe.src = `${STATE.baseUrl}/?_t=${Date.now()}`;
        }
      } else if (!silent && typeof window.showToast === 'function') {
        window.showToast(`✅ 云端字幕库已是最新（共 ${STATE.total} 款）`, 'success');
      }
      _updateHeaderBadge();
      _renderMetaStrip();
      return info;
    } catch (err) {
      if (!silent && typeof window.showToast === 'function') {
        window.showToast(`❌ 同步云端字幕库失败: ${err.message}`, 'error');
      }
      return null;
    }
  }

  function _mapCloudStyleToReels(item) {
    const st = item?.style || {};
    return {
      name: `${item.id || ''} ${item.title || item.name || '云端样式'}`.trim(),
      fontFamily: st.font_family || item.font_family || 'Montserrat',
      fontSize: Number(st.font_size || st.fontSize) || 56,
      color: st.text_color || st.fill || st.color || '#ffffff',
      strokeColor: st.stroke_color || st.outline_color || '#000000',
      strokeWidth: Number(st.stroke_width ?? st.outline_width ?? 3),
      shadowColor: st.shadow_color || 'rgba(0,0,0,0.65)',
      bgColor: st.bg_color || st.pill_color || 'transparent',
      cloudCode: item.id,
      cloudUrl: STATE.baseUrl,
      rawCloudStyle: st,
    };
  }

  async function _getCodeInputOrClipboard() {
    const input = document.getElementById('cf-cloud-code-input');
    let code = (input?.value || '').trim();
    if (!code && navigator.clipboard?.readText) {
      try {
        const clip = (await navigator.clipboard.readText()).trim();
        if (/^(S|O|C|E|F|PLAN)-[A-Za-z0-9_-]+$/i.test(clip)) {
          code = clip;
          if (input) input.value = code;
        }
      } catch (_) {}
    }
    return code;
  }

  async function applyCodeFromBridge() {
    const code = await _getCodeInputOrClipboard();
    if (!code) {
      if (typeof window.showToast === 'function') {
        window.showToast('请先在下方库里点「复制编号」，或手动输入编号（如 E-1901 / S-026 / PLAN-XXXXXX）', 'info');
      }
      return;
    }
    if (/^PLAN-/i.test(code)) {
      return await importPlanToWorkspace(code);
    }
    try {
      const res = await apiCall('tl-cloud/item', { code });
      const item = res?.item || res;
      if (!item || !item.id) throw new Error(`未找到编号 ${code}`);

      if (item.assets?.webm_alpha_url) {
        if (typeof window.showToast === 'function') {
          window.showToast(`⏳ 正在下载 ${item.id} 透明通道素材并接入本地库...`, 'info');
        }
        const dl = await apiCall('tl-cloud/download-asset', {
          url: item.assets.webm_alpha_url,
          filename: `${item.id}.webm`,
        });
        if (typeof window.showToast === 'function') {
          window.showToast(`✅ ${item.id} 已下载到本地：${dl.filePath}`, 'success');
        }
        return;
      }

      const mapped = _mapCloudStyleToReels(item);
      try {
        const key = 'reels_subtitle_presets';
        const existing = JSON.parse(localStorage.getItem(key) || '[]');
        if (Array.isArray(existing)) {
          const idx = existing.findIndex(p => p && p.cloudCode === mapped.cloudCode);
          if (idx >= 0) existing[idx] = { ...existing[idx], ...mapped };
          else existing.unshift(mapped);
          localStorage.setItem(key, JSON.stringify(existing.slice(0, 200)));
        }
      } catch (_) {}

      if (window.ReelsStyleEngine && typeof window.ReelsStyleEngine.applyPreset === 'function') {
        try { window.ReelsStyleEngine.applyPreset(mapped); } catch (_) {}
      }
      if (typeof window.showToast === 'function') {
        window.showToast(`✅ 已将云端样式「${mapped.name}」导入 ClipFlow 预设库并应用`, 'success');
      }
    } catch (err) {
      if (typeof window.showToast === 'function') {
        window.showToast(`❌ 调用失败: ${err.message}`, 'error');
      }
    }
  }

  async function importPlanToWorkspace(planCode) {
    try {
      const res = await apiCall('tl-cloud/plan', { code: planCode });
      const plan = res?.plan || res;
      if (!plan) throw new Error('未找到该方案包');
      const lines = Array.isArray(plan.lines) ? plan.lines.join('\n') : '';
      if (lines && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(lines).catch(() => {});
      }
      if (typeof window.showToast === 'function') {
        window.showToast(`✅ 已读取方案 ${planCode}（字幕:${plan.subtitle_code || '-'} / 覆层:${plan.overlay_code || '-'}），文案已复制到剪贴板`, 'success');
      }
    } catch (err) {
      if (typeof window.showToast === 'function') {
        window.showToast(`❌ 导入方案失败: ${err.message}`, 'error');
      }
    }
  }

  function refreshIframe() {
    const iframe = document.getElementById('cf-cloud-iframe');
    if (iframe) {
      iframe.src = `${STATE.baseUrl}/?_t=${Date.now()}`;
    }
    syncCheck(false);
  }

  function openModal() {
    let modal = document.getElementById('cf-tl-cloud-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'cf-tl-cloud-modal';
      modal.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(2,6,23,0.82);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:14px;';
      modal.innerHTML = `
        <div style="width:96vw;height:93vh;background:#0b1220;border:1px solid rgba(56,189,248,0.32);border-radius:14px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,0.75);">
          <div style="padding:10px 16px;border-bottom:1px solid rgba(148,163,184,0.18);display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;background:#0f172a;">
            <div style="display:flex;align-items:center;gap:10px;">
              <span style="font-size:16px;">☁️</span>
              <div>
                <div style="font-size:13.5px;font-weight:700;color:#f8fafc;">ClipFlow × 菲律宾语爆款字幕库</div>
                <div id="cf-cloud-meta" style="font-size:11px;color:#94a3b8;display:flex;gap:10px;">正在连接...</div>
              </div>
            </div>

            <div style="display:flex;align-items:center;gap:8px;flex:1;justify-content:center;min-width:300px;max-width:520px;">
              <input id="cf-cloud-code-input" class="input" type="text" placeholder="点击下方「复制编号」后点右侧按钮导入 (如 E-1901 / S-026 / PLAN-...)" style="flex:1;font-size:12px;padding:6px 10px;">
              <button type="button" class="btn btn-primary" style="font-size:12px;padding:6px 12px;white-space:nowrap;" onclick="window.TLSubtitleCloud.applyBridge()">✨ 读取并应用到 ClipFlow</button>
            </div>

            <div style="display:flex;align-items:center;gap:8px;">
              <button type="button" class="btn btn-secondary" style="font-size:12px;padding:6px 10px;" onclick="window.TLSubtitleCloud.refresh()">🔄 刷新同步</button>
              <button type="button" class="btn btn-secondary" style="font-size:12px;padding:6px 10px;" onclick="window.TLSubtitleCloud.close()">✕ 关闭</button>
            </div>
          </div>

          <iframe id="cf-cloud-iframe" src="${STATE.baseUrl}/?_t=${Date.now()}" style="flex:1;width:100%;height:100%;border:none;background:#090d16;" allow="clipboard-read; clipboard-write"></iframe>
        </div>
      `;
      document.body.appendChild(modal);
      modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
    }
    modal.style.display = 'flex';
    STATE.modalOpen = true;
    STATE.hasUpdate = false;
    _updateHeaderBadge();
    _renderMetaStrip();
  }

  function closeModal() {
    const modal = document.getElementById('cf-tl-cloud-modal');
    if (modal) modal.style.display = 'none';
    STATE.modalOpen = false;
  }

  function mountHeaderButton() {
    const switcher = document.getElementById('vk-mode-switcher');
    if (!switcher || document.getElementById('cf-tl-cloud-btn')) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'cf-tl-cloud-btn';
    btn.className = 'vk-mode-btn';
    btn.title = '打开云端字幕库（原版界面直连 + 与 ClipFlow 互通）';
    btn.innerHTML = '☁️ 云端字幕库 <span class="cf-cloud-badge" style="margin-left:4px;padding:1px 6px;border-radius:999px;font-size:10px;background:rgba(56,189,248,0.2);color:#38bdf8;">同步</span>';
    btn.addEventListener('click', openModal);
    switcher.insertBefore(btn, switcher.firstChild);
  }

  function init() {
    mountHeaderButton();
    setTimeout(() => syncCheck(true), 2500);
    if (!STATE.pollTimer) {
      STATE.pollTimer = setInterval(() => syncCheck(true), 300000);
    }
  }

  window.TLSubtitleCloud = {
    open: openModal,
    close: closeModal,
    refresh: refreshIframe,
    applyBridge: applyCodeFromBridge,
    syncNow: () => syncCheck(false),
    importPlan: importPlanToWorkspace,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
