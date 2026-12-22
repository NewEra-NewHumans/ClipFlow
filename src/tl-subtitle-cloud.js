/**
 * ClipFlow 云端字幕库互通模块 (TL Subtitle Cloud)
 * 对接 https://tl-subtitle-cloud.wheeler2026.workers.dev/
 * 支持：实时拉取样式/方案包/字体、与本地编辑器双向互通、字幕库更新自动同步提示、原生无损压制
 */
(function () {
  'use strict';

  const STATE = {
    baseUrl: 'https://tl-subtitle-cloud.wheeler2026.workers.dev',
    catalogVersion: '',
    total: 0,
    categoryCounts: {},
    items: [],
    currentCat: 'all',
    currentSort: 'default',
    currentQuery: '',
    hasUpdate: false,
    modalOpen: false,
    loading: false,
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

  async function syncCheck(silent = true) {
    try {
      const info = await apiCall('tl-cloud/sync-check');
      STATE.catalogVersion = info.catalog_version || '';
      STATE.total = Number(info.total || 0);
      STATE.categoryCounts = info.category_counts || {};
      if (info.updated) {
        STATE.hasUpdate = true;
        if (typeof window.showToast === 'function') {
          window.showToast(`☁️ 云端字幕库已更新（共 ${STATE.total} 款样式），点击顶部「云端字幕库」即可同步使用`, 'info');
        }
        if (STATE.modalOpen) {
          await loadCatalog();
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

  async function loadCatalog() {
    STATE.loading = true;
    _renderGridLoading();
    try {
      const q = (STATE.currentQuery || '').trim();
      // 如果输入的是单个编号（如 S-026 / C-D4Q9 / PLAN-XXXXXX），优先精确查询
      if (/^PLAN-[A-Za-z0-9_-]+$/i.test(q)) {
        const planRes = await apiCall('tl-cloud/plan', { code: q });
        STATE.loading = false;
        _renderPlanCard(planRes, q);
        return;
      }
      const data = await apiCall('tl-cloud/catalog', {
        cat: STATE.currentCat,
        q,
        sort: STATE.currentSort,
        limit: 48,
        offset: 0,
      });
      STATE.items = Array.isArray(data.items) ? data.items : [];
      STATE.catalogVersion = data.catalog_version || STATE.catalogVersion;
      STATE.total = Number(data.total || STATE.total);
      STATE.categoryCounts = data.category_counts || STATE.categoryCounts;
      STATE.hasUpdate = false;
      _updateHeaderBadge();
      _renderMetaStrip();
      _renderItemsGrid();
    } catch (err) {
      const grid = document.getElementById('cf-cloud-grid');
      if (grid) {
        grid.innerHTML = `<div style="grid-column:1/-1;padding:32px;text-align:center;color:#f87171;">❌ 加载失败：${_esc(err.message)}</div>`;
      }
    } finally {
      STATE.loading = false;
    }
  }

  function _mapCloudStyleToReels(item) {
    const st = item?.style || {};
    const mapped = {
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
    return mapped;
  }

  async function applyItemToEditor(itemId) {
    try {
      const item = STATE.items.find(x => x.id === itemId) || (await apiCall('tl-cloud/item', { code: itemId }))?.item || {};
      const mapped = _mapCloudStyleToReels(item);

      // 1. 写入 localStorage 预设库以便批量 Reels / 覆层互通
      try {
        const key = 'reels_subtitle_presets';
        const existing = JSON.parse(localStorage.getItem(key) || '[]');
        const idx = Array.isArray(existing) ? existing.findIndex(p => p && p.cloudCode === mapped.cloudCode) : -1;
        if (Array.isArray(existing)) {
          if (idx >= 0) existing[idx] = { ...existing[idx], ...mapped };
          else existing.unshift(mapped);
          localStorage.setItem(key, JSON.stringify(existing.slice(0, 200)));
        }
      } catch (_) {}

      // 2. 如果 ReelsStyleEngine 存在，尝试直接应用
      if (window.ReelsStyleEngine && typeof window.ReelsStyleEngine.applyPreset === 'function') {
        try { window.ReelsStyleEngine.applyPreset(mapped); } catch (_) {}
      }
      if (typeof window.showToast === 'function') {
        window.showToast(`✅ 已将云端样式「${mapped.name}」导入本地预设库并应用`, 'success');
      }
    } catch (err) {
      if (typeof window.showToast === 'function') {
        window.showToast(`❌ 应用样式失败: ${err.message}`, 'error');
      }
    }
  }

  async function downloadItemAlpha(itemId) {
    try {
      const item = STATE.items.find(x => x.id === itemId);
      const url = item?.assets?.webm_alpha_url || item?.style?.webm_url;
      if (!url) {
        if (typeof window.showToast === 'function') window.showToast('该条目为字幕样式，可直接「应用到工程」或「云端压制」', 'info');
        return;
      }
      if (typeof window.showToast === 'function') window.showToast(`⏳ 正在下载 ${itemId} 透明通道素材...`, 'info');
      const res = await apiCall('tl-cloud/download-asset', { url, filename: `${itemId}.webm` });
      if (typeof window.showToast === 'function') {
        window.showToast(`✅ 已下载到本地：${res.filePath}`, 'success');
      }
    } catch (err) {
      if (typeof window.showToast === 'function') {
        window.showToast(`❌ 下载失败: ${err.message}`, 'error');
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

  function _renderMetaStrip() {
    const el = document.getElementById('cf-cloud-meta');
    if (!el) return;
    el.innerHTML = `
      <span>云端版本: <b>${_esc(STATE.catalogVersion || '实时')}</b></span>
      <span>总素材: <b>${STATE.total}</b> 款</span>
      <span style="color:#4ade80;">● 实时直连不缓存</span>
    `;
  }

  function _renderGridLoading() {
    const grid = document.getElementById('cf-cloud-grid');
    if (grid) {
      grid.innerHTML = '<div style="grid-column:1/-1;padding:40px;text-align:center;color:#94a3b8;">⏳ 正在实时同步云端字幕库...</div>';
    }
  }

  function _renderPlanCard(planRes, code) {
    const grid = document.getElementById('cf-cloud-grid');
    if (!grid) return;
    const plan = planRes?.plan || planRes || {};
    const lines = Array.isArray(plan.lines) ? plan.lines : [];
    grid.innerHTML = `
      <div style="grid-column:1/-1;background:rgba(15,23,42,0.85);border:1px solid rgba(56,189,248,0.35);border-radius:12px;padding:18px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <strong style="font-size:15px;color:#38bdf8;">📦 整套方案包：${_esc(code)}</strong>
          <button class="btn btn-primary" onclick="window.TLSubtitleCloud.importPlan('${_esc(code)}')" style="font-size:12px;padding:6px 12px;">✨ 复制文案并导入</button>
        </div>
        <div style="font-size:12px;color:#cbd5e1;margin-bottom:8px;">字幕样式：<b>${_esc(plan.subtitle_code || '-')}</b> · 覆层样式：<b>${_esc(plan.overlay_code || '-')}</b></div>
        <pre style="background:#070b14;padding:12px;border-radius:8px;font-size:12px;color:#e2e8f0;white-space:pre-wrap;max-height:260px;overflow:auto;">${_esc(lines.join('\n') || JSON.stringify(plan, null, 2))}</pre>
      </div>
    `;
  }

  function _renderItemsGrid() {
    const grid = document.getElementById('cf-cloud-grid');
    if (!grid) return;
    if (!STATE.items.length) {
      grid.innerHTML = '<div style="grid-column:1/-1;padding:40px;text-align:center;color:#94a3b8;">没有找到匹配的字幕样式或素材</div>';
      return;
    }
    grid.innerHTML = STATE.items.map(item => {
      const poster = item.assets?.poster_url || '';
      const hasWebm = Boolean(item.assets?.webm_alpha_url);
      return `
        <div style="background:rgba(15,23,42,0.72);border:1px solid rgba(148,163,184,0.18);border-radius:10px;overflow:hidden;display:flex;flex-direction:column;">
          <div style="height:120px;background:#070b14;position:relative;display:flex;align-items:center;justify-content:center;overflow:hidden;">
            ${poster ? `<img src="${_esc(poster)}" alt="${_esc(item.id)}" loading="lazy" style="max-width:100%;max-height:100%;object-fit:contain;">` : `<span style="color:#64748b;font-size:12px;">${_esc(item.id)}</span>`}
            <span style="position:absolute;top:6px;left:6px;background:rgba(2,6,23,0.82);color:#38bdf8;font-size:11px;font-weight:700;padding:2px 6px;border-radius:4px;">${_esc(item.id)}</span>
            <span style="position:absolute;top:6px;right:6px;background:rgba(2,6,23,0.82);color:#cbd5e1;font-size:10px;padding:2px 6px;border-radius:4px;">${_esc(item.category || '')}</span>
          </div>
          <div style="padding:10px;display:flex;flex-direction:column;gap:8px;flex:1;justify-content:space-between;">
            <div>
              <div style="font-size:12px;font-weight:600;color:#f1f5f9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="${_esc(item.title || item.name)}">${_esc(item.title || item.name)}</div>
              <div style="font-size:11px;color:#94a3b8;margin-top:2px;">字体: ${_esc(item.font_family || '默认')}</div>
            </div>
            <div style="display:flex;gap:6px;">
              <button class="btn btn-primary" style="flex:1;font-size:11px;padding:5px 8px;" onclick="window.TLSubtitleCloud.applyItem('${_esc(item.id)}')">✨ 应用样式</button>
              ${hasWebm ? `<button class="btn btn-secondary" style="font-size:11px;padding:5px 8px;" onclick="window.TLSubtitleCloud.downloadAlpha('${_esc(item.id)}')">⬇ WebM</button>` : ''}
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  function openModal() {
    let modal = document.getElementById('cf-tl-cloud-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'cf-tl-cloud-modal';
      modal.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(2,6,23,0.78);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:24px;';
      modal.innerHTML = `
        <div style="width:min(1120px,96vw);height:min(780px,90vh);background:#0b1220;border:1px solid rgba(56,189,248,0.3);border-radius:16px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,0.65);">
          <div style="padding:14px 20px;border-bottom:1px solid rgba(148,163,184,0.16);display:flex;align-items:center;justify-content:space-between;gap:12px;">
            <div style="display:flex;align-items:center;gap:10px;">
              <span style="font-size:18px;">☁️</span>
              <div>
                <div style="font-size:15px;font-weight:700;color:#f8fafc;">ClipFlow × 云端字幕库 (TL Subtitle Cloud)</div>
                <div id="cf-cloud-meta" style="font-size:11px;color:#94a3b8;display:flex;gap:12px;margin-top:2px;">正在连接...</div>
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;">
              <button class="btn btn-secondary" style="font-size:12px;padding:6px 12px;" onclick="window.TLSubtitleCloud.syncNow()">🔄 同步最新库</button>
              <button class="btn btn-secondary" style="font-size:12px;padding:6px 10px;" onclick="window.TLSubtitleCloud.close()">✕ 关闭</button>
            </div>
          </div>

          <div style="padding:12px 20px;border-bottom:1px solid rgba(148,163,184,0.12);display:flex;flex-wrap:wrap;gap:10px;align-items:center;">
            <input id="cf-cloud-search" class="input" type="text" placeholder="搜索编号或关键词 (如 S-026 / E-1901 / PLAN-XXXXXX / 霓虹)" style="flex:1;min-width:240px;font-size:12px;padding:7px 12px;">
            <select id="cf-cloud-cat" class="select" style="width:140px;font-size:12px;padding:7px 10px;">
              <option value="all">全部样式</option>
              <option value="字幕">动态字幕</option>
              <option value="覆层">滚动字幕</option>
              <option value="动画小元素">动画元素</option>
              <option value="粒子特效">粒子特效</option>
              <option value="动态边框">动态边框</option>
              <option value="字幕组合">字幕组合</option>
              <option value="advent">🎄 圣诞专区</option>
            </select>
            <select id="cf-cloud-sort" class="select" style="width:130px;font-size:12px;padding:7px 10px;">
              <option value="default">综合推荐</option>
              <option value="hot">最多调用</option>
              <option value="latest">最新上新</option>
              <option value="random">随机洗牌</option>
            </select>
            <button id="cf-cloud-go" class="btn btn-primary" style="font-size:12px;padding:7px 14px;">🔍 查询</button>
          </div>

          <div id="cf-cloud-grid" style="flex:1;overflow:auto;padding:16px 20px;display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:12px;align-content:start;"></div>
        </div>
      `;
      document.body.appendChild(modal);

      modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
      document.getElementById('cf-cloud-go').addEventListener('click', () => {
        STATE.currentQuery = document.getElementById('cf-cloud-search').value;
        STATE.currentCat = document.getElementById('cf-cloud-cat').value;
        STATE.currentSort = document.getElementById('cf-cloud-sort').value;
        loadCatalog();
      });
      document.getElementById('cf-cloud-search').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') document.getElementById('cf-cloud-go').click();
      });
      document.getElementById('cf-cloud-cat').addEventListener('change', () => document.getElementById('cf-cloud-go').click());
      document.getElementById('cf-cloud-sort').addEventListener('change', () => document.getElementById('cf-cloud-go').click());
    }
    modal.style.display = 'flex';
    STATE.modalOpen = true;
    loadCatalog();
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
    btn.title = '打开云端字幕库（与 tl-subtitle-cloud 实时互通并自动同步更新）';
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
    syncNow: () => syncCheck(false).then(() => loadCatalog()),
    applyItem: applyItemToEditor,
    downloadAlpha: downloadItemAlpha,
    importPlan: importPlanToWorkspace,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
