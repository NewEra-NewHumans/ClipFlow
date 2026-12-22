/**
 * VideoKit ☁️ 极简云端中控模板（免建 KV！只需修改下面 Key 和 1 个谷歌链接，点击 Deploy 即可）
 *
 * 使用步骤：
 * 1. 登录 https://dash.cloudflare.com -> Workers & Pages -> 创建 Worker
 * 2. 将本代码完整粘贴进去，修改下方 API Key 和 1 个 Google Drive 分享链接，点击「Deploy（部署）」
 *    （无需新建 KV 命名空间、无需绑定任何变量！）
 * 3. 把生成好的 Worker 网址（如 https://videokit-hub.你的名字.workers.dev）填进 VideoKit 的「☁️ 云端中控 · 日期贴」即可
 */

const HUB_CONFIG = {
  // 默认首选识别引擎: 'groq' | 'gladia' | 'deepgram'
  primary_transcription: 'groq',

  // ① 上面配置各类 API Key（英文单引号括起来，多个用英文逗号隔开）
  groq_keys: [
    // 'gsk_你的GroqKey1',
    // 'gsk_你的GroqKey2',
  ],
  gladia_keys: [
    // 'seas-workspace-xxx_live_sk_你的新版GladiaKey',
    // '123e4567-e89b-12d3-a456-426614174000', // 也继续兼容旧版 UUID Key
  ],
  deepgram_keys: [
    // '你的DeepgramKey',
  ],
  gemini_keys: [
    // 'AIzaSy你的GeminiKey',
  ],
  gemini_tts_keys: [
    // 可选；留空则自动共用上面的 gemini_keys
  ],
  elevenlabs_keys: [
    // 'sk_你的ElevenLabsKey',
  ],

  // ② 多人 / 分时段协同工程链接列表（想放几个就放几个！不同成员、不同时间段的文案可同时在线）
  // 请在 Google Drive 将文件或文件夹设为「知道链接的任何人可查看」。
  // 支持两种超简单写法（可任选，也可混用）：
  //
  //   写法 1（最省事：直接一行放 1 个谷歌链接，英文逗号隔开，软件自动读取工程里的原标签名）：
  //     'https://drive.google.com/file/d/早场工程链接ID/view',
  //     'https://drive.google.com/file/d/午场工程链接ID/view',
  //     'https://drive.google.com/file/d/晚场工程链接ID/view',
  //
  //   写法 2（带时段 / 负责人标题备注，多人协同选稿一目了然）：
  //     { title: '08:00 早场 · 祷告文案', note: '负责人: A', url: 'https://drive.google.com/file/d/链接1/view' },
  //     { title: '14:00 午场 · 热点借势', note: '负责人: B', url: 'https://drive.google.com/file/d/链接2/view' },
  //     { title: '20:00 晚场 · 恩典祝福', note: '负责人: C', url: 'https://drive.google.com/drive/folders/共享文件夹链接' },
  google_drive_urls: [
    'https://drive.google.com/drive/folders/这里替换成你的最新谷歌工程链接或共享文件夹链接',
    // 'https://drive.google.com/file/d/这里可继续添加第2个协同工程链接/view',
    // 'https://drive.google.com/file/d/这里可继续添加第3个协同工程链接/view',
  ],

  // （兼容单链接写法：如果习惯只改下面这一行也完全有效，会自动合并到上方列表中）
  google_drive_url: '',

  // ③ 可选：云端钩子视频文件夹列表（若您的 google_drive_url 根目录下已有「钩子视频」子文件夹，软件也会自动识别）
  hook_folders: [
    // { name: '精选开场钩子视频', series: '钩子视频', url: 'https://drive.google.com/drive/folders/你的钩子文件夹ID?usp=sharing' },
  ],
};

export default {
  async fetch(request, env) {
    const corsHeaders = {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Hub-Token',
      'Cache-Control': 'no-store',
    };
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders });
    }

    // 可选访问密码：只有在 Cloudflare 环境变量里主动设置了 HUB_TOKEN 时才会校验，默认无需任何设置
    const requiredToken = String(env?.HUB_TOKEN || '').trim();
    if (requiredToken) {
      const url = new URL(request.url);
      const qToken = (url.searchParams.get('token') || '').trim();
      const hToken = (request.headers.get('x-hub-token') || '').trim();
      const aToken = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
      if (qToken !== requiredToken && hToken !== requiredToken && aToken !== requiredToken) {
        return new Response(JSON.stringify({ ok: false, error: '访问密钥 (HUB_TOKEN) 不正确或未提供' }), {
          status: 401,
          headers: corsHeaders,
        });
      }
    }

    return new Response(JSON.stringify(HUB_CONFIG, null, 2), { headers: corsHeaders });
  },
};
