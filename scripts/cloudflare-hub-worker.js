/**
 * VideoKit ☁️ 云端中控台 & 每日工程分发中心 (Cloudflare Worker 单文件完整版)
 *
 * 使用方法：
 * 1. 登录 https://dash.cloudflare.com -> Workers & Pages -> 创建 Worker
 * 2. 将本文件代码完整复制粘贴到 Worker 编辑器中，点击「部署 (Deploy)」
 * 3. (强烈推荐) 绑定 KV 命名空间以永久保存网页端修改：
 *    - 在 Cloudflare 左侧菜单进入 KV -> Create a namespace，名称填：VIDEOKIT_HUB
 *    - 进入你的 Worker -> Settings -> Bindings -> Add binding -> KV Namespace
 *    - Variable name 填：HUB_KV ，选择刚才创建的命名空间并保存。
 * 4. (可选) 设置访问密码：
 *    - 在 Worker -> Settings -> Variables and Secrets 中添加环境变量：HUB_TOKEN = 你的密码
 * 5. 把 Worker 的网址（如 https://videokit-hub.你的名字.workers.dev）填进 VideoKit 软件的「☁️ 云端中控 · 日期贴」即可！
 *    直接用浏览器打开该网址，即可进入可视化管理后台（添加 API Key、发布每日 Google Drive 工程链接）。
 */

const DEFAULT_HUB_DATA = {
  version: 1,
  updated_at: new Date().toISOString(),
  primary_transcription: 'groq',
  groq_keys: [],
  gladia_keys: [],
  deepgram_keys: [],
  gemini_keys: [],
  gemini_tts_keys: [],
  gemini_model: 'gemini-3.5-flash-lite',
  elevenlabs_keys: [],
  daily_projects: [
    // 示例格式：
    // {
    //   date: '2026-11-06',
    //   title: '11月6日 主日祷告批量工程 (20条)',
    //   url: 'https://drive.google.com/file/d/你的谷歌网盘文件ID/view?usp=sharing',
    //   note: '素材文件夹：1106_素材包'
    // }
  ],
  hook_folders: [
    // 示例格式：
    // {
    //   id: 'hf_xmas_01',
    //   name: '圣诞实拍绿幕门帘钩子库',
    //   series: '圣诞实拍门帘',
    //   url: 'https://drive.google.com/drive/folders/你的钩子视频文件夹ID?usp=sharing',
    //   note: '支持 Google Drive 文件夹 / R2 目录 / JSON 清单 / 直链 MP4'
    // }
  ]
};

const KV_KEY = 'videokit_hub_config_v1';

function checkAuth(request, env) {
  const requiredToken = String(env?.HUB_TOKEN || '').trim();
  if (!requiredToken) return true;
  const url = new URL(request.url);
  const queryToken = (url.searchParams.get('token') || '').trim();
  const headerToken = (request.headers.get('x-hub-token') || '').trim();
  const authHeader = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  return queryToken === requiredToken || headerToken === requiredToken || authHeader === requiredToken;
}

async function loadData(env) {
  if (env?.HUB_KV) {
    try {
      const raw = await env.HUB_KV.get(KV_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return { ...DEFAULT_HUB_DATA, ...parsed };
      }
    } catch (_) {}
  }
  return { ...DEFAULT_HUB_DATA };
}

async function saveData(env, data) {
  if (!env?.HUB_KV) {
    const err = new Error('Worker 尚未绑定 KV 命名空间 HUB_KV，修改无法持久化保存。请在 Cloudflare Worker -> Settings -> Bindings 中添加 KV Namespace，Variable name 填 HUB_KV。');
    err.status = 503;
    throw err;
  }
  const next = {
    ...DEFAULT_HUB_DATA,
    ...data,
    updated_at: new Date().toISOString(),
  };
  await env.HUB_KV.put(KV_KEY, JSON.stringify(next, null, 2));
  return next;
}

function normalizeKeyList(input) {
  if (Array.isArray(input)) {
    return [...new Set(input.map(k => String(k || '').trim()).filter(Boolean))];
  }
  if (typeof input === 'string') {
    return [...new Set(input.split(/[\r\n,]+/).map(k => k.trim()).filter(Boolean))];
  }
  return [];
}

function renderAdminHtml() {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>VideoKit ☁️ 云端中控台 & 每日工程分发中心</title>
<style>
  :root { color-scheme: dark; }
  body { margin:0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background:#0f172a; color:#e2e8f0; padding:24px; }
  .wrap { max-width:980px; margin:0 auto; display:flex; flex-direction:column; gap:18px; }
  .card { background:#1e293b; border:1px solid #334155; border-radius:12px; padding:18px 20px; box-shadow:0 8px 24px rgba(0,0,0,0.25); }
  h1 { margin:0 0 6px 0; font-size:22px; color:#38bdf8; }
  h2 { margin:0 0 12px 0; font-size:16px; color:#fde047; }
  label { display:block; font-size:12.5px; color:#94a3b8; margin-bottom:4px; font-weight:600; }
  textarea, input, select { width:100%; box-sizing:border-box; background:#0f172a; border:1px solid #475569; color:#f8fafc; border-radius:8px; padding:8px 10px; font-size:13px; font-family:monospace; }
  .grid2 { display:grid; grid-template-columns:1fr 1fr; gap:14px; }
  .btn { background:linear-gradient(135deg,#0284c7,#2563eb); color:#fff; border:1px solid #7dd3fc; border-radius:8px; padding:9px 16px; font-size:13.5px; font-weight:700; cursor:pointer; }
  .btn-green { background:linear-gradient(135deg,#059669,#10b981); border-color:#6ee7b7; }
  .btn-red { background:rgba(239,68,68,0.2); border:1px solid rgba(248,113,113,0.5); color:#fca5a5; padding:4px 10px; font-size:12px; }
  .proj-row { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:10px 12px; background:#0f172a; border:1px solid #334155; border-radius:8px; margin-bottom:8px; }
  .status { font-size:13px; color:#6ee7b7; font-weight:600; }
</style>
</head>
<body>
<div class="wrap">
  <div class="card">
    <h1>☁️ VideoKit 云端中控台 & 每日工程分发中心</h1>
    <div style="font-size:13px;color:#94a3b8;">将当前网页地址填进 VideoKit 客户端「☁️ 云端中控 · 日期贴」，即可一键同步全部 API Key 池并拉取每日 Google Drive 工程。</div>
    <div id="kv-warning" style="display:none;margin-top:10px;padding:10px 12px;border-radius:8px;background:rgba(239,68,68,0.16);border:1px solid rgba(248,113,113,0.55);color:#fecaca;font-size:12.5px;line-height:1.5;">
      ⚠️ <strong>未检测到 KV 绑定 (HUB_KV)</strong>：当前修改无法保存到云端！请前往 Cloudflare 控制台 → 你的 Worker → <b>Settings → Bindings → Add binding → KV Namespace</b>，Variable name 必须填写 <code>HUB_KV</code>，保存后刷新本页。
    </div>
    <div style="margin-top:12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
      <input id="token" type="password" placeholder="访问密码 HUB_TOKEN (如未设置可留空)" style="max-width:300px;">
      <button class="btn" onclick="loadConfig()">🔄 读取当前配置</button>
      <button class="btn btn-green" onclick="saveConfig()">💾 保存全部修改到云端</button>
      <span id="status" class="status"></span>
    </div>
  </div>

  <div class="card">
    <h2>📅 1. 每日工程（Google Drive 日期贴）</h2>
    <div style="display:grid;grid-template-columns:140px 1fr 1.4fr 1fr auto;gap:8px;margin-bottom:12px;align-items:end;">
      <div><label>日期</label><input id="new-date" type="date"></div>
      <div><label>工程标题</label><input id="new-title" placeholder="例如：今日主日祷告20条"></div>
      <div><label>Google Drive 分享链接 / 直链</label><input id="new-url" placeholder="https://drive.google.com/drive/folders/... 或 file/d/..."></div>
      <div><label>备注(可选)</label><input id="new-note" placeholder="素材包说明"></div>
      <button class="btn btn-green" onclick="addProject()">➕ 添加日期贴</button>
    </div>
    <div id="proj-list"></div>
  </div>

  <div class="card">
    <h2>🪝 2. 云端钩子视频库（Google Drive 文件夹 / R2 / 直链，供客户端一键拉取下载）</h2>
    <div style="display:grid;grid-template-columns:1fr 140px 1.6fr 1fr auto;gap:8px;margin-bottom:12px;align-items:end;">
      <div><label>钩子源名称</label><input id="new-hook-name" placeholder="例如：圣诞实拍推门钩子合集"></div>
      <div><label>默认系列名</label><input id="new-hook-series" placeholder="圣诞门帘系列"></div>
      <div><label>文件夹链接 / R2链接 / MP4直链</label><input id="new-hook-url" placeholder="https://drive.google.com/drive/folders/... 或 https://pub-xxx.r2.dev/..."></div>
      <div><label>备注(可选)</label><input id="new-hook-note" placeholder="绿幕/蓝幕说明"></div>
      <button class="btn btn-green" onclick="addHookFolder()">➕ 添加钩子源</button>
    </div>
    <div id="hook-folder-list"></div>
  </div>

  <div class="card">
    <h2>🔑 3. 远程 API Key 池配置（一行一个 Key，客户端自动并发轮询）</h2>
    <div class="grid2" style="margin-bottom:12px;">
      <div>
        <label>默认首选转录引擎</label>
        <select id="primary_transcription">
          <option value="groq">Groq (极速推荐)</option>
          <option value="gladia">Gladia</option>
          <option value="deepgram">Deepgram</option>
        </select>
      </div>
      <div>
        <label>Gemini 默认文本模型</label>
        <input id="gemini_model" placeholder="gemini-3.5-flash-lite">
      </div>
    </div>
    <div style="margin-bottom:14px;padding:12px;border-radius:10px;background:rgba(16,185,129,0.08);border:1px solid rgba(16,185,129,0.32);">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
        <label style="margin:0;color:#6ee7b7;font-weight:700;">🪄 智能识别粘贴分流（支持新版 Gladia workspace_live_sk_... / Groq / Deepgram / Gemini / ElevenLabs）</label>
        <button class="btn btn-green" type="button" onclick="smartDistributeKeys()" style="padding:5px 12px;font-size:12px;">🪄 一键智能分流填入</button>
      </div>
      <textarea id="smart_paste_keys" rows="3" placeholder="直接粘贴混在一起的多平台 Key、CSV 或 邮箱----密码----seas-workspace-xxx_live_sk_...，点击右上角按钮自动清洗、去重并分流填入下方对应 Key 池"></textarea>
      <div id="smart_paste_status" style="font-size:12px;color:#94a3b8;margin-top:6px;"></div>
    </div>
    <div class="grid2">
      <div><label>Groq Keys (一行一个，gsk_...)</label><textarea id="groq_keys" rows="5"></textarea></div>
      <div><label>Gladia Keys (一行一个，支持新版 workspace_live_sk_... / ge_... 与旧版 UUID)</label><textarea id="gladia_keys" rows="5"></textarea></div>
      <div><label>Deepgram Keys (一行一个)</label><textarea id="deepgram_keys" rows="4"></textarea></div>
      <div><label>Gemini Keys (AI文案/命名，一行一个)</label><textarea id="gemini_keys" rows="4"></textarea></div>
      <div><label>Gemini TTS Keys (可选·留空则共用 Gemini Keys)</label><textarea id="gemini_tts_keys" rows="4"></textarea></div>
      <div><label>ElevenLabs Keys (配音 Key 池，一行一个)</label><textarea id="elevenlabs_keys" rows="4"></textarea></div>
    </div>
  </div>
</div>
<script>
let state = { daily_projects: [], hook_folders: [] };
document.getElementById('new-date').value = new Date().toISOString().slice(0, 10);

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function copyLinkText(url, btn) {
  if (!url) return;
  const done = () => {
    const st = document.getElementById('status');
    if (st) st.textContent = '📋 已复制链接: ' + url;
    if (btn) {
      const old = btn.textContent;
      btn.textContent = '✅ 已复制';
      setTimeout(() => { btn.textContent = old; }, 1400);
    }
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).then(done).catch(() => {});
  } else {
    const ta = document.createElement('textarea');
    ta.value = url;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); done(); } catch (_) {}
    ta.remove();
  }
}

function getHeaders() {
  const t = document.getElementById('token').value.trim();
  return t ? { 'Content-Type': 'application/json', 'X-Hub-Token': t } : { 'Content-Type': 'application/json' };
}

function renderProjects() {
  const box = document.getElementById('proj-list');
  const list = Array.isArray(state.daily_projects) ? state.daily_projects : [];
  if (!list.length) {
    box.innerHTML = '<div style="color:#64748b;font-size:13px;">暂无每日工程，请在上方添加 Google Drive 分享链接。</div>';
    return;
  }
  box.innerHTML = list.map((p, idx) => \`
    <div class="proj-row">
      <div style="min-width:0;flex:1;">
        <div style="font-weight:700;color:#fde047;">📅 \${esc(p.date || '')} — <span style="color:#f8fafc;">\${esc(p.title || '未命名工程')}</span></div>
        <div style="font-size:12px;color:#38bdf8;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">🔗 \${esc(p.parent_folder_url || p.url || '')}</div>
        \${p.note ? \`<div style="font-size:11.5px;color:#94a3b8;">📝 \${esc(p.note)}</div>\` : ''}
      </div>
      <div style="display:flex;gap:6px;flex-shrink:0;">
        <button class="btn" style="padding:4px 10px;font-size:12px;" onclick="copyLinkText(state.daily_projects[\${idx}]?.parent_folder_url || state.daily_projects[\${idx}]?.url || '', this)">📋 复制链接</button>
        <button class="btn btn-red" onclick="removeProject(\${idx})">删除</button>
      </div>
    </div>
  \`).join('');
}

function renderHookFolders() {
  const box = document.getElementById('hook-folder-list');
  if (!box) return;
  const list = Array.isArray(state.hook_folders) ? state.hook_folders : [];
  if (!list.length) {
    box.innerHTML = '<div style="color:#64748b;font-size:13px;">暂无云端钩子视频源，添加后 VideoKit 客户端「🪝 钩子 → ☁️ 云端钩子」即可一键获取并下载。</div>';
    return;
  }
  box.innerHTML = list.map((h, idx) => \`
    <div class="proj-row">
      <div style="min-width:0;flex:1;">
        <div style="font-weight:700;color:#fcd34d;">🪝 \${esc(h.name || h.series || '云端钩子源')} \${h.series ? \`<span style="font-size:11.5px;color:#7dd3fc;">[📂 \${esc(h.series)}]</span>\` : ''}</div>
        <div style="font-size:12px;color:#38bdf8;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">🔗 \${esc(h.url || '')}</div>
        \${h.note ? \`<div style="font-size:11.5px;color:#94a3b8;">📝 \${esc(h.note)}</div>\` : ''}
      </div>
      <div style="display:flex;gap:6px;flex-shrink:0;">
        <button class="btn" style="padding:4px 10px;font-size:12px;" onclick="copyLinkText(state.hook_folders[\${idx}]?.url || '', this)">📋 复制链接</button>
        <button class="btn btn-red" onclick="removeHookFolder(\${idx})">删除</button>
      </div>
    </div>
  \`).join('');
}

function addHookFolder() {
  const name = document.getElementById('new-hook-name').value.trim();
  const series = document.getElementById('new-hook-series').value.trim() || name || '云端钩子';
  const url = document.getElementById('new-hook-url').value.trim();
  const note = document.getElementById('new-hook-note').value.trim();
  if (!url) { alert('请填写钩子视频文件夹链接或视频直链'); return; }
  const id = 'hf_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
  state.hook_folders = [{ id, name: name || series, series, url, note, updated_at: new Date().toISOString() }, ...(state.hook_folders || [])];
  document.getElementById('new-hook-name').value = '';
  document.getElementById('new-hook-series').value = '';
  document.getElementById('new-hook-url').value = '';
  document.getElementById('new-hook-note').value = '';
  renderHookFolders();
  saveConfig();
}

function removeHookFolder(idx) {
  state.hook_folders.splice(idx, 1);
  renderHookFolders();
  saveConfig();
}

function addProject() {
  const date = document.getElementById('new-date').value.trim() || new Date().toISOString().slice(0, 10);
  const title = document.getElementById('new-title').value.trim() || (date + ' 批量工程');
  const url = document.getElementById('new-url').value.trim();
  const note = document.getElementById('new-note').value.trim();
  if (!url) { alert('请填写 Google Drive 工程链接'); return; }
  const id = 'dp_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
  state.daily_projects = [{ id, date, title, url, note, updated_at: new Date().toISOString() }, ...(state.daily_projects || [])];
  document.getElementById('new-title').value = '';
  document.getElementById('new-url').value = '';
  document.getElementById('new-note').value = '';
  renderProjects();
  saveConfig();
}

function removeProject(idx) {
  state.daily_projects.splice(idx, 1);
  renderProjects();
  saveConfig();
}

async function loadConfig() {
  const st = document.getElementById('status');
  const kvWarn = document.getElementById('kv-warning');
  st.textContent = '读取中...';
  try {
    const res = await fetch('?format=json', { headers: getHeaders() });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || '读取失败');
    state = data;
    if (kvWarn) kvWarn.style.display = data.kv_bound === false ? 'block' : 'none';
    document.getElementById('primary_transcription').value = data.primary_transcription || 'groq';
    document.getElementById('gemini_model').value = data.gemini_model || 'gemini-3.5-flash-lite';
    ['groq_keys','gladia_keys','deepgram_keys','gemini_keys','gemini_tts_keys','elevenlabs_keys'].forEach(k => {
      document.getElementById(k).value = (data[k] || []).join('\\n');
    });
    renderProjects();
    renderHookFolders();
    st.textContent = data.kv_bound === false ? '⚠️ 已读取默认配置（未绑定 HUB_KV）' : '✅ 已同步最新云端数据';
  } catch (e) {
    st.textContent = '❌ ' + e.message;
  }
}

async function saveConfig() {
  const st = document.getElementById('status');
  st.textContent = '保存中...';
  try {
    const payload = {
      ...state,
      primary_transcription: document.getElementById('primary_transcription').value,
      gemini_model: document.getElementById('gemini_model').value.trim() || 'gemini-3.5-flash-lite',
    };
    ['groq_keys','gladia_keys','deepgram_keys','gemini_keys','gemini_tts_keys','elevenlabs_keys'].forEach(k => {
      payload[k] = document.getElementById(k).value.split(/\\r?\\n/).map(s => s.trim()).filter(Boolean);
    });
    const res = await fetch('', { method: 'POST', headers: getHeaders(), body: JSON.stringify(payload) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || '保存失败');
    state = data.data || payload;
    renderProjects();
    renderHookFolders();
    st.textContent = '✅ 保存成功 (' + new Date().toLocaleTimeString() + ')';
  } catch (e) {
    st.textContent = '❌ ' + e.message;
  }
}

function smartDistributeKeys() {
  const rawEl = document.getElementById('smart_paste_keys');
  const stEl = document.getElementById('smart_paste_status');
  const raw = rawEl ? rawEl.value : '';
  if (!raw.trim()) {
    if (stEl) stEl.textContent = '⚠️ 请先在上方粘贴包含 API Key 的文本';
    return;
  }
  const RE_GLADIA_V2 = /^[A-Za-z0-9][A-Za-z0-9_-]{0,80}_(?:live|test)_(?:sk|pk)_[A-Za-z0-9_-]{12,}$/;
  const RE_GLADIA_PRE = /^(?:ge|gl|gld)_[A-Za-z0-9_-]{16,}$/;
  const RE_GROQ = /^gsk_[A-Za-z0-9_-]{20,}$/;
  const RE_GEMINI = /^(?:AIza[0-9A-Za-z_-]{30,}|AQ\\.[A-Za-z0-9._-]{30,})$/;
  const RE_ELEVEN = /^sk_[A-Za-z0-9]{24,}$/;
  const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const RE_DG_HEX40 = /^[0-9a-f]{40}$/i;

  const buckets = { gladia_keys: [], groq_keys: [], deepgram_keys: [], gemini_keys: [], elevenlabs_keys: [] };
  const labels = { gladia_keys: 'Gladia', groq_keys: 'Groq', deepgram_keys: 'Deepgram', gemini_keys: 'Gemini', elevenlabs_keys: 'ElevenLabs' };
  const lines = raw.split(/\\r?\\n/);
  for (const line of lines) {
    const cleaned = line
      .replace(/https?:\\/\\/\\S+/gi, ' ')
      .replace(/\\b(?:x-gladia-key|x-api-key|xi-api-key|gladia_api_key|groq_api_key|deepgram_api_key|gemini_api_key|elevenlabs_api_key|api[_-]?key)\\s*[:=]\\s*/gi, ' ')
      .replace(/(^|[\\s,;|])([A-Za-z0-9_.-]{1,32})\\s*=\\s*(?=[A-Za-z0-9"'\`])/g, '$1')
      .replace(/\\b(?:Authorization\\s*:\\s*)?(?:Bearer|Token)\\s+/gi, ' ');
    const tokens = cleaned.split(/(?:[\\s,，;；|\\t"'\`]+|-{2,}|：|:)/);
    for (const rawTok of tokens) {
      const tok = rawTok.trim().replace(/^["'\`([{<]+|["'\`)\\]}>,;:]+$/g, '');
      if (tok.length < 16 || tok.includes('@')) continue;
      let target = '';
      if (RE_GLADIA_V2.test(tok) || RE_GLADIA_PRE.test(tok)) target = 'gladia_keys';
      else if (RE_GROQ.test(tok)) target = 'groq_keys';
      else if (RE_GEMINI.test(tok)) target = 'gemini_keys';
      else if (RE_ELEVEN.test(tok)) target = 'elevenlabs_keys';
      else if (RE_UUID.test(tok)) target = 'gladia_keys';
      else if (RE_DG_HEX40.test(tok)) target = 'deepgram_keys';
      if (target && !buckets[target].includes(tok)) buckets[target].push(tok);
    }
  }

  const parts = [];
  let totalAdded = 0;
  let totalFound = 0;
  Object.keys(buckets).forEach(field => {
    const found = buckets[field];
    totalFound += found.length;
    if (!found.length) return;
    const ta = document.getElementById(field);
    const existing = (ta.value || '').split(/\\r?\\n/).map(s => s.trim()).filter(Boolean);
    const set = new Set(existing);
    let added = 0;
    found.forEach(k => {
      if (!set.has(k)) {
        set.add(k);
        existing.push(k);
        added++;
      }
    });
    if (added > 0) {
      ta.value = existing.join('\\n');
      totalAdded += added;
      parts.push(labels[field] + ' +' + added);
    }
  });

  if (totalFound === 0) {
    if (stEl) stEl.textContent = '⚠️ 未识别到已知格式的 Key，请检查粘贴内容。';
  } else if (totalAdded === 0) {
    if (stEl) stEl.textContent = 'ℹ️ 识别到 ' + totalFound + ' 个 Key，但全部已在下方池中（0 新增）。';
  } else {
    rawEl.value = '';
    if (stEl) stEl.textContent = '✅ 已智能分流：' + parts.join('、') + '（请点击顶部「💾 保存所有配置」同步到云端）';
  }
}

loadConfig();
</script>
</body>
</html>`;
}

export default {
  async fetch(request, env) {
    const corsHeaders = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Hub-Token',
      'Cache-Control': 'no-store',
    };
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders });
    }

    const url = new URL(request.url);
    const accept = request.headers.get('accept') || '';
    const wantsJson = url.searchParams.get('format') === 'json'
      || url.pathname.endsWith('/json')
      || url.pathname.endsWith('/api')
      || (!accept.includes('text/html') && request.method === 'GET');

    if (request.method === 'GET' && !wantsJson) {
      return new Response(renderAdminHtml(), {
        headers: { 'Content-Type': 'text/html; charset=utf-8', ...corsHeaders },
      });
    }

    if (!checkAuth(request, env)) {
      return new Response(JSON.stringify({ ok: false, error: '访问密钥 (HUB_TOKEN) 不正确或未提供' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders },
      });
    }

    const kvBound = Boolean(env?.HUB_KV);

    if (request.method === 'GET') {
      const data = await loadData(env);
      return new Response(JSON.stringify({ ok: true, kv_bound: kvBound, ...data }, null, 2), {
        headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders },
      });
    }

    if (request.method === 'POST' || request.method === 'PUT') {
      try {
        const body = await request.json();
        const current = await loadData(env);

        if (body.action === 'add_daily_project' && body.project) {
          const proj = {
            id: body.project.id || ('dp_' + Date.now().toString(36)),
            date: String(body.project.date || new Date().toISOString().slice(0, 10)).trim(),
            title: String(body.project.title || '每日云端工程').trim(),
            url: String(body.project.url || body.project.drive_url || '').trim(),
            note: String(body.project.note || '').trim(),
            material_folder_hint: String(body.project.material_folder_hint || '').trim(),
            updated_at: new Date().toISOString(),
          };
          const list = Array.isArray(current.daily_projects) ? current.daily_projects : [];
          current.daily_projects = [proj, ...list.filter(item => !(item.date === proj.date && item.title === proj.title && item.url === proj.url))];
          const saved = await saveData(env, current);
          return new Response(JSON.stringify({ ok: true, kv_bound: kvBound, data: saved }), {
            headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders },
          });
        }

        if (body.action === 'delete_daily_project') {
          const list = Array.isArray(current.daily_projects) ? current.daily_projects : [];
          current.daily_projects = list.filter((item, idx) => {
            if (body.id && item.id === body.id) return false;
            if (typeof body.index === 'number' && idx === body.index) return false;
            if (body.url && item.url === body.url && (!body.date || item.date === body.date)) return false;
            return true;
          });
          const saved = await saveData(env, current);
          return new Response(JSON.stringify({ ok: true, kv_bound: kvBound, data: saved }), {
            headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders },
          });
        }

        if (body.action === 'add_hook_folder' && body.hook_folder) {
          const hf = {
            id: body.hook_folder.id || ('hf_' + Date.now().toString(36)),
            name: String(body.hook_folder.name || body.hook_folder.series || '云端钩子源').trim(),
            series: String(body.hook_folder.series || body.hook_folder.name || '云端钩子').trim(),
            url: String(body.hook_folder.url || '').trim(),
            note: String(body.hook_folder.note || '').trim(),
            updated_at: new Date().toISOString(),
          };
          const list = Array.isArray(current.hook_folders) ? current.hook_folders : [];
          current.hook_folders = [hf, ...list.filter(item => item.url !== hf.url)];
          const saved = await saveData(env, current);
          return new Response(JSON.stringify({ ok: true, kv_bound: kvBound, data: saved }), {
            headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders },
          });
        }

        if (body.action === 'delete_hook_folder') {
          const list = Array.isArray(current.hook_folders) ? current.hook_folders : [];
          current.hook_folders = list.filter((item, idx) => {
            if (body.id && item.id === body.id) return false;
            if (typeof body.index === 'number' && idx === body.index) return false;
            if (body.url && item.url === body.url) return false;
            return true;
          });
          const saved = await saveData(env, current);
          return new Response(JSON.stringify({ ok: true, kv_bound: kvBound, data: saved }), {
            headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders },
          });
        }

        const next = {
          ...current,
          primary_transcription: body.primary_transcription || body.primary || current.primary_transcription || 'groq',
          groq_keys: body.groq_keys !== undefined ? normalizeKeyList(body.groq_keys) : current.groq_keys,
          gladia_keys: body.gladia_keys !== undefined ? normalizeKeyList(body.gladia_keys) : current.gladia_keys,
          deepgram_keys: body.deepgram_keys !== undefined ? normalizeKeyList(body.deepgram_keys) : current.deepgram_keys,
          gemini_keys: body.gemini_keys !== undefined ? normalizeKeyList(body.gemini_keys) : current.gemini_keys,
          gemini_tts_keys: body.gemini_tts_keys !== undefined ? normalizeKeyList(body.gemini_tts_keys) : current.gemini_tts_keys,
          gemini_model: body.gemini_model || current.gemini_model || 'gemini-3.5-flash-lite',
          elevenlabs_keys: body.elevenlabs_keys !== undefined ? normalizeKeyList(body.elevenlabs_keys) : current.elevenlabs_keys,
          daily_projects: Array.isArray(body.daily_projects) ? body.daily_projects : current.daily_projects,
          hook_folders: Array.isArray(body.hook_folders) ? body.hook_folders : (current.hook_folders || []),
        };
        const saved = await saveData(env, next);
        return new Response(JSON.stringify({ ok: true, kv_bound: kvBound, data: saved }), {
          headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders },
        });
      } catch (err) {
        const status = err?.status || 400;
        return new Response(JSON.stringify({ ok: false, kv_bound: kvBound, error: err?.message || '请求格式错误' }), {
          status,
          headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders },
        });
      }
    }

    return new Response(JSON.stringify({ ok: false, error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders },
    });
  }
};
