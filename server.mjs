// local-face-studio/server.mjs
// Local clone backend for the "影像工作台" frontend.
// Zero external dependencies: node:http + node:sqlite (Node >= 22.5) + global fetch.
//
// AI calls are pluggable: set AI_BASE_URL / AI_API_KEY / AI_MODEL (see .env.example).
// Without an API key the server runs in "mock" mode: analysis returns template
// prompts and image generation returns the input image (so the UI flow is testable).

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUB = path.join(__dirname, 'public');
const DATA = path.join(__dirname, 'data');
const PORT = Number(process.env.PORT || 8787);
// 默认只监听本机回环（127.0.0.1）；部署到服务器/局域网时可设 HOST=0.0.0.0。
const HOST = process.env.HOST || '127.0.0.1';

fs.mkdirSync(DATA, { recursive: true });
fs.mkdirSync(path.join(DATA, 'outputs'), { recursive: true });

// ---------- tiny .env loader (no dependency) ----------
try {
  const envFile = path.join(__dirname, '.env');
  if (fs.existsSync(envFile)) {
    for (const raw of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
      const m = raw.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!m || m[1] in process.env) continue;
      let v = m[2].trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      process.env[m[1]] = v;
    }
  }
} catch {}

const ENV_AI = {
  baseURL: (process.env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, ''),
  key: process.env.AI_API_KEY || '',
  model: process.env.AI_MODEL || 'gpt-4o-mini',
  imageModel: process.env.AI_IMAGE_MODEL || 'gpt-image-1',
  visionModel: process.env.AI_VISION_MODEL || process.env.AI_MODEL || 'gpt-4o-mini',
};

// ---------- database ----------
const db = new DatabaseSync(path.join(DATA, 'app.sqlite'));
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, name TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'customer', disabled INTEGER NOT NULL DEFAULT 0,
  must_change INTEGER NOT NULL DEFAULT 0, image_quota_max INTEGER NOT NULL DEFAULT 40,
  image_quota_used INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS style_library (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at INTEGER NOT NULL, payload TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS creative_history (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at INTEGER NOT NULL, payload TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS output_jobs (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, kind TEXT NOT NULL, state TEXT NOT NULL,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, payload TEXT, result TEXT, error TEXT
);
CREATE TABLE IF NOT EXISTS swap_drafts (
  user_id TEXT PRIMARY KEY, epoch TEXT NOT NULL, payload TEXT NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS kv (
  k TEXT PRIMARY KEY, v TEXT NOT NULL
);
`);

const now = () => Date.now();
const newId = () => crypto.randomUUID();
const hashPw = (pw) => crypto.scryptSync(pw, 'face-studio-salt', 32).toString('hex');

// ---------- AI settings (DB "compatible-api" overrides .env) ----------
function kvGet(k) { const r = db.prepare('SELECT v FROM kv WHERE k=?').get(k); return r ? JSON.parse(r.v) : undefined; }
function kvSet(k, v) { db.prepare('INSERT INTO kv (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, JSON.stringify(v)); }

function readAiSettings() {
  const s = kvGet('ai') || {};
  const enabled = Boolean(s.enabled);
  const baseURL = String(s.baseURL || '').trim().replace(/\/+$/, '');
  const key = String(s.key || '').trim();
  const useDb = enabled && baseURL && key;
  return {
    source: useDb ? 'db' : 'env',
    enabled,
    baseURL: useDb ? baseURL : ENV_AI.baseURL,
    key: useDb ? key : ENV_AI.key,
    model: String(s.analysisModel || '').trim() || ENV_AI.model,
    imageModel: String(s.imageModel || '').trim() || ENV_AI.imageModel,
    visionModel: String(s.analysisModel || '').trim() || ENV_AI.visionModel,
    vision: s.vision || 'responses',
  };
}
function aiReady() { return Boolean(readAiSettings().key); }
function publicAiSettings() {
  const s = kvGet('ai') || {};
  return {
    baseURL: s.baseURL || '', vision: s.vision || 'responses',
    analysisModel: s.analysisModel || '', imageModel: s.imageModel || '',
    enabled: Boolean(s.enabled), hasKey: Boolean(s.key),
    source: readAiSettings().source,
  };
}

// seed a demo account if empty
{
  const r = db.prepare('SELECT COUNT(*) AS n FROM users').get();
  if (r.n === 0) {
    const name = process.env.DEMO_USER || 'demo';
    const pw = process.env.DEMO_PASSWORD || 'demo1234';
    db.prepare('INSERT INTO users (id,name,password_hash,role,image_quota_max,created_at) VALUES (?,?,?,?,?,?)')
      .run(newId(), name, hashPw(pw), 'owner', 9999, now());
    console.log(`[seed] demo account created: ${name} / ${pw}`);
  }
}

// ---------- helpers ----------
function json(res, status, obj) {
  const body = Buffer.from(JSON.stringify(obj));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function readBody(req, limit = 80 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { req.destroy(); reject(Object.assign(new Error('payload too large'), { status: 413 })); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      const buf = Buffer.concat(chunks);
      if (!buf.length) return resolve({});
      try { resolve(JSON.parse(buf.toString('utf8'))); }
      catch { reject(Object.assign(new Error('提交的数据格式无效。'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

function getUser(req) {
  const token = parseCookies(req)['__Host-face_session'] || parseCookies(req)['face_session'];
  if (!token) return null;
  const s = db.prepare('SELECT * FROM sessions WHERE token = ?').get(token);
  if (!s || s.expires_at < now()) return null;
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(s.user_id);
  if (!u || u.disabled) return null;
  return u;
}

function publicUser(u) {
  const remaining = Math.max(0, u.image_quota_max - u.image_quota_used);
  return {
    id: u.id, name: u.name, role: u.role, mustChange: Boolean(u.must_change), disabled: Boolean(u.disabled),
    canSetCredentials: false, serverCodex: false, ownerCodex: true,
    imageCardEnabled: false,
    imageQuota: { maximum: u.image_quota_max, used: u.image_quota_used, reserved: 0, banked: 0, remaining },
  };
}

function startSession(res, userId, remember) {
  const token = crypto.randomBytes(32).toString('base64url');
  const ttl = remember ? 30 * 86400_000 : 86400_000;
  db.prepare('INSERT INTO sessions (token,user_id,expires_at,created_at) VALUES (?,?,?,?)').run(token, userId, now() + ttl, now());
  // Plain http://127.0.0.1 cannot carry the __Host- prefix (it requires Secure).
  const cookie = `face_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(ttl / 1000)}`;
  res.setHeader('Set-Cookie', cookie);
}

// ---------- AI provider calls (OpenAI-compatible) ----------
async function fetchAi(url, init) {
  let r;
  try { r = await fetch(url, { ...init, signal: AbortSignal.timeout(240000) }); }
  catch (e) {
    const why = e?.name === 'TimeoutError' ? '请求超时' : (e?.cause?.code || e?.code || e?.message || '网络错误');
    throw Object.assign(new Error(`无法连接 AI 接口（${why}）：请检查接口地址、网络或代理设置`), { status: 502 });
  }
  return r;
}
async function chatJSON(system, user, images = [], opts = {}) {
  const ai = readAiSettings();
  if (!ai.key) throw Object.assign(new Error('AI 未配置：请在工作台右侧「兼容 API」设置里填写，或在 .env 中设置 AI_API_KEY'), { status: 503, code: 'AI_NOT_CONFIGURED' });
  const textOf = (c) => typeof c === 'string' ? c : (Array.isArray(c) ? c.map((x) => x.text || '').join('') : '');
  let out = '';
  let raw = '';
  if (ai.vision === 'chat/completions') {
    const content = [{ type: 'text', text: user + (images.length ? '\n\n请结合随附图片完成。' : '') }];
    for (const img of images) if (typeof img === 'string' && img.startsWith('data:')) content.push({ type: 'image_url', image_url: { url: img } });
    const body = {
      model: opts.model || ai.visionModel,
      messages: [{ role: 'system', content: system }, { role: 'user', content: images.length ? content : [{ type: 'text', text: user }] }],
      temperature: opts.temperature ?? 0.4,
    };
    const r = await fetchAi(`${ai.baseURL}/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ai.key}` }, body: JSON.stringify(body) });
    raw = await r.text();
    if (!r.ok) throw Object.assign(new Error(`AI 接口错误 ${r.status}: ${raw.slice(0, 300)}`), { status: 502 });
    const j = JSON.parse(raw);
    out = textOf(j.choices?.[0]?.message?.content);
  } else {
    // OpenAI Responses API (/responses)
    const content = [{ type: 'input_text', text: user + (images.length ? '\n\n请结合随附图片完成。' : '') }];
    for (const img of images) if (typeof img === 'string' && img.startsWith('data:')) content.push({ type: 'input_image', image_url: img });
    const body = {
      model: opts.model || ai.visionModel,
      instructions: system,
      input: [{ role: 'user', content }],
    };
    const r = await fetchAi(`${ai.baseURL}/responses`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ai.key}` }, body: JSON.stringify(body) });
    raw = await r.text();
    if (!r.ok) throw Object.assign(new Error(`AI 接口错误 ${r.status}: ${raw.slice(0, 300)}`), { status: 502 });
    const j = JSON.parse(raw);
    out = j.output_text || (Array.isArray(j.output) ? j.output.flatMap((o) => o.content || []).map((c) => c.text || '').join('') : '') || '';
  }
  // parse JSON from markdown fences
  const m = out.match(/```(?:json)?\s*([\s\S]*?)```/) || [null, out];
  try { return JSON.parse(m[1]); } catch { return { text: out }; }
}

// Extract an image from many common response shapes:
//   OpenAI images: {data:[{b64_json}|{url}]}
//   chat-style image models: {choices:[{message:{content:[{type:'image_url',image_url:{url:'data:...'}}]}}]}
//   some Chinese providers: {output:{results:[{url}]}}, {data:{images:[...]}}
async function extractImage(j) {
  const asDataUrl = async (u) => {
    if (!u) return null;
    if (String(u).startsWith('data:')) return u;
    if (/^https?:\/\//i.test(u)) {
      try { const ir = await fetch(u); if (ir.ok) { const ib = Buffer.from(await ir.arrayBuffer()); return `data:image/png;base64,${ib.toString('base64')}`; } } catch {}
    }
    return null;
  };
  const b64 = j?.data?.[0]?.b64_json;
  if (b64) return `data:image/png;base64,${b64}`;
  const url = j?.data?.[0]?.url || j?.data?.images?.[0] || j?.output?.results?.[0]?.url || j?.images?.[0];
  let got = await asDataUrl(url);
  if (got) return got;
  // chat-style image response
  const content = j?.choices?.[0]?.message?.content;
  if (Array.isArray(content)) {
    for (const part of content) {
      const u = part?.image_url?.url || (typeof part?.image_url === 'string' ? part.image_url : null);
      got = await asDataUrl(u);
      if (got) return got;
    }
  }
  // data url embedded inside text
  const text = typeof content === 'string' ? content : '';
  const m = text.match(/data:image\/\w+;base64,[A-Za-z0-9+/=]+/);
  if (m) return m[0];
  return null;
}

async function imageGenerate(prompt, refs = [], size = '1024x1024') {
  const ai = readAiSettings();
  if (!ai.key) throw Object.assign(new Error('AI 未配置：请在工作台右侧「兼容 API」设置里填写，或在 .env 中设置 AI_API_KEY'), { status: 503, code: 'AI_NOT_CONFIGURED' });
  let lastErr;
  if (refs.length) {
    // 1) OpenAI images/edits (multipart, image[])
    try {
      const form = new FormData();
      form.append('model', ai.imageModel);
      form.append('prompt', prompt);
      refs.slice(0, 4).forEach((dataUrl, i) => {
        const m = dataUrl.match(/^data:([^;]+);base64,(.*)$/);
        if (!m) return;
        const buf = Buffer.from(m[2], 'base64');
        form.append('image[]', new Blob([buf], { type: m[1] }), `ref${i}.png`);
      });
      const r = await fetchAi(`${ai.baseURL}/images/edits`, { method: 'POST', headers: { Authorization: `Bearer ${ai.key}` }, body: form });
      const text = await r.text();
      if (!r.ok) throw Object.assign(new Error(`图像接口错误 ${r.status}: ${text.slice(0, 300)}`), { status: 502 });
      const img = await extractImage(JSON.parse(text));
      if (img) return img;
      throw Object.assign(new Error('图像接口未返回图片'), { status: 502 });
    } catch (e) { lastErr = e; }
    // 2) fallback: JSON generations with `image` field (common in 国内 providers: 豆包 Seedream / 通义万相 compat)
    try {
      const r = await fetchAi(`${ai.baseURL}/images/generations`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ai.key}` },
        body: JSON.stringify({ model: ai.imageModel, prompt, size, n: 1, image: refs[0] }),
      });
      const text = await r.text();
      if (r.ok) { const img = await extractImage(JSON.parse(text)); if (img) return img; }
      else lastErr = Object.assign(new Error(`图像接口错误 ${r.status}: ${text.slice(0, 300)}`), { status: 502 });
    } catch (e) { lastErr = e; }
    // 3) fallback: chat completions with image_url parts (some image models are chat-style)
    try {
      const content = [{ type: 'text', text: prompt }];
      for (const u of refs.slice(0, 4)) content.push({ type: 'image_url', image_url: { url: u } });
      const r = await fetchAi(`${ai.baseURL}/chat/completions`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ai.key}` },
        body: JSON.stringify({ model: ai.imageModel, messages: [{ role: 'user', content }] }),
      });
      const text = await r.text();
      if (r.ok) { const img = await extractImage(JSON.parse(text)); if (img) return img; }
    } catch (e) { lastErr = e; }
    throw lastErr || Object.assign(new Error('图像接口未返回图片'), { status: 502 });
  }
  // no refs: plain generations
  const r = await fetchAi(`${ai.baseURL}/images/generations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ai.key}` },
    body: JSON.stringify({ model: ai.imageModel, prompt, size, n: 1 }),
  });
  const text = await r.text();
  if (!r.ok) throw Object.assign(new Error(`图像接口错误 ${r.status}: ${text.slice(0, 300)}`), { status: 502 });
  const img = await extractImage(JSON.parse(text));
  if (img) return img;
  throw Object.assign(new Error('图像接口未返回图片'), { status: 502 });
}

// ---------- static serving ----------
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.wasm': 'application/wasm', '.task': 'application/octet-stream',
  '.tflite': 'application/octet-stream', '.ico': 'image/x-icon',
};

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || rel === '') rel = '/';
  if (rel === '/') {
    // '/' is resolved by caller (login or workspace)
    return false;
  }
  const file = path.normalize(path.join(PUB, rel));
  if (!file.startsWith(PUB + path.sep) && file !== PUB) { res.writeHead(404); res.end('not found'); return true; }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) return false;
  const ext = path.extname(file).toLowerCase();
  const st = fs.statSync(file);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': 'no-store' });
  fs.createReadStream(file).pipe(res);
  return true;
}

// ---------- route handlers ----------
const routes = [];
function route(method, pattern, handler) { routes.push({ method, pattern, handler }); }

// --- account ---
route('POST', '/api/account/login', async (req, res) => {
  const { name, password, remember } = await readBody(req);
  const u = db.prepare('SELECT * FROM users WHERE lower(name)=lower(?)').get(String(name || '').trim());
  if (!u || u.disabled || u.password_hash !== hashPw(String(password || ''))) return json(res, 401, { error: '用户名或密码无效，或登录资格已过期。' });
  startSession(res, u.id, Boolean(remember));
  json(res, 200, publicUser(u));
});
route('POST', '/api/account/activation', async (req, res) => json(res, 400, { error: '本机版未启用激活码登录，请使用账号密码。' }));
route('POST', '/api/account/logout', async (req, res) => {
  const token = parseCookies(req)['__Host-face_session'] || parseCookies(req)['face_session'];
  if (token) db.prepare('DELETE FROM sessions WHERE token=?').run(token);
  res.setHeader('Set-Cookie', 'face_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax');
  json(res, 200, {});
});
route('POST', '/api/account/password', async (req, res) => {
  const u = getUser(req); if (!u) return json(res, 401, { error: '未登录' });
  const { current, password } = await readBody(req);
  if (u.password_hash !== hashPw(String(current || ''))) return json(res, 400, { error: '临时密码不正确。' });
  if (String(password || '').length < 12) return json(res, 400, { error: '密码至少 12 位。' });
  db.prepare('UPDATE users SET password_hash=?, must_change=0 WHERE id=?').run(hashPw(String(password)), u.id);
  json(res, 200, {});
});
route('POST', '/api/account/setup', async (req, res) => json(res, 400, { error: '本机版不支持。' }));
route('GET', '/api/account/current', async (req, res) => {
  const u = getUser(req); if (!u) return json(res, 401, { error: '未登录' });
  json(res, 200, publicUser(u));
});
route('POST', '/api/account/image-card', async (req, res) => json(res, 400, { error: '本机版未启用卡密兑换。' }));

// --- config ---
route('GET', '/api/health', async (req, res) => json(res, 200, { revision: 'xingqi-ai-1' }));
route('GET', '/api/config', async (req, res) => {
  const s = readAiSettings();
  json(res, 200, {
    configured: s.source === 'env' && Boolean(ENV_AI.key),
    codex: 'ready', codexOwnerLogin: false,
    compatible: Boolean((kvGet('ai') || {}).enabled) || Boolean(ENV_AI.key),
    cloud: true, swapHair: 'reference',
  });
});
route('GET', '/api/compatible-api', async (req, res) => {
  const u = getUser(req); if (!u) return json(res, 401, { error: '未登录' });
  if (u.role !== 'owner' && u.role !== 'customer') return json(res, 403, { error: '无权限' });
  json(res, 200, publicAiSettings());
});
route('POST', '/api/compatible-api', async (req, res) => {
  const u = getUser(req); if (!u) return json(res, 401, { error: '未登录' });
  if (u.role !== 'owner') return json(res, 403, { error: '只有管理员可以设置兼容 API。' });
  const b = await readBody(req);
  const cur = kvGet('ai') || {};
  const next = {
    baseURL: String(b.baseURL || '').trim(),
    vision: b.vision === 'chat/completions' ? 'chat/completions' : 'responses',
    analysisModel: String(b.analysisModel || '').trim(),
    imageModel: String(b.imageModel || '').trim(),
    key: b.key ? String(b.key) : (cur.key || ''),
    enabled: Boolean(b.enabled),
  };
  if (next.enabled) {
    if (!/^https?:\/\//i.test(next.baseURL)) return json(res, 400, { error: '接口地址必须以 http:// 或 https:// 开头。' });
    if (!next.key) return json(res, 400, { error: '请填写 API 密钥。' });
    if (!next.analysisModel || !next.imageModel) return json(res, 400, { error: '请填写分析模型与图片编辑模型。' });
  }
  kvSet('ai', next);
  json(res, 200, publicAiSettings());
});
route('POST', '/api/compatible-api/test-analysis', async (req, res) => {
  const u = getUser(req); if (!u) return json(res, 401, { error: '未登录' });
  if (u.role !== 'owner') return json(res, 403, { error: '只有管理员可以测试兼容 API。' });
  if (!aiReady()) return json(res, 400, { error: '请先保存兼容 API 设置（启用并提供密钥）。' });
  try {
    // 1x1 png sample image, ask the model to return a tiny structured JSON.
    const sample = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
    const out = await chatJSON('You are a connectivity probe. Return ONLY JSON: {"ok":true,"color":"<dominant color of the image>"}.', 'Test: describe the dominant color of this image as JSON.', [sample], { temperature: 0 });
    if (out && (out.ok !== undefined || out.text)) return json(res, 200, { ok: true, result: out });
    return json(res, 502, { error: 'AI 返回了无法识别的结构。' });
  } catch (e) { json(res, 502, { error: e.message }); }
});

// --- admin (owner only): account management ---
function requireOwner(req, res) {
  const u = getUser(req);
  if (!u) { json(res, 401, { error: '未登录' }); return null; }
  if (u.role !== 'owner') { json(res, 403, { error: '只有管理员可以访问此功能。' }); return null; }
  return u;
}
function adminUserRow(u) {
  return { id: u.id, name: u.name, role: u.role, disabled: Boolean(u.disabled), mustChange: Boolean(u.must_change),
    quotaMax: u.image_quota_max, quotaUsed: u.image_quota_used, quotaRemaining: Math.max(0, u.image_quota_max - u.image_quota_used),
    createdAt: u.created_at };
}
route('GET', '/admin/users', async (req, res) => {
  const me = requireOwner(req, res); if (!me) return;
  const rows = db.prepare('SELECT * FROM users ORDER BY created_at ASC').all();
  json(res, 200, { users: rows.map(adminUserRow) });
});
route('POST', '/admin/user', async (req, res) => {
  const me = requireOwner(req, res); if (!me) return;
  const b = await readBody(req);
  const action = String(b.action || 'create');
  if (action === 'create') {
    const name = String(b.name || '').trim();
    const password = String(b.password || '');
    if (name.length < 2 || name.length > 40) return json(res, 400, { error: '用户名长度需为 2-40 个字符。' });
    if (password && password.length < 8) return json(res, 400, { error: '密码至少 8 位。' });
    const exists = db.prepare('SELECT 1 FROM users WHERE lower(name)=lower(?)').get(name);
    if (exists) return json(res, 409, { error: '用户名已存在。' });
    const role = b.role === 'owner' ? 'owner' : 'customer';
    const quota = Math.max(0, Math.min(100000, Number(b.quota) || 40));
    const pw = password || crypto.randomBytes(6).toString('base64url');
    const id = newId();
    db.prepare('INSERT INTO users (id,name,password_hash,role,image_quota_max,created_at) VALUES (?,?,?,?,?,?)').run(id, name, hashPw(pw), role, quota, now());
    return json(res, 200, { ok: true, id, name, role, quota, temporary: password ? undefined : pw });
  }
  const target = db.prepare('SELECT * FROM users WHERE id=?').get(String(b.id || ''));
  if (!target) return json(res, 404, { error: '用户不存在。' });
  if (action === 'disable' || action === 'enable') {
    if (target.id === me.id) return json(res, 400, { error: '不能禁用自己。' });
    db.prepare('UPDATE users SET disabled=? WHERE id=?').run(action === 'disable' ? 1 : 0, target.id);
    if (action === 'disable') db.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id);
    return json(res, 200, { ok: true });
  }
  if (action === 'quota') {
    const q = Math.max(0, Math.min(100000, Number(b.quota) || 0));
    db.prepare('UPDATE users SET image_quota_max=? WHERE id=?').run(q, target.id);
    return json(res, 200, { ok: true });
  }
  if (action === 'reset-password' || action === 'set-password') {
    const password = String(b.password || '');
    if (password && password.length < 8) return json(res, 400, { error: '密码至少 8 位。' });
    const pw = password || crypto.randomBytes(6).toString('base64url');
    db.prepare('UPDATE users SET password_hash=?, must_change=0 WHERE id=?').run(hashPw(pw), target.id);
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id);
    return json(res, 200, { ok: true, temporary: password ? undefined : pw });
  }
  if (action === 'role') {
    if (target.id === me.id) return json(res, 400, { error: '不能修改自己的角色。' });
    db.prepare('UPDATE users SET role=? WHERE id=?').run(b.role === 'owner' ? 'owner' : 'customer', target.id);
    return json(res, 200, { ok: true });
  }
  if (action === 'delete') {
    if (target.id === me.id) return json(res, 400, { error: '不能删除自己。' });
    db.prepare('DELETE FROM users WHERE id=?').run(target.id);
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id);
    return json(res, 200, { ok: true });
  }
  json(res, 400, { error: '未知操作。' });
});

// --- library ---
route('GET', '/api/style-library', async (req, res) => {
  const u = getUser(req); if (!u) return json(res, 401, { error: '未登录' });
  const rows = db.prepare('SELECT payload FROM style_library WHERE user_id=? ORDER BY created_at DESC').all(u.id);
  json(res, 200, rows.map((r) => JSON.parse(r.payload)));
});
route('POST', '/api/style-library', async (req, res) => {
  const u = getUser(req); if (!u) return json(res, 401, { error: '未登录' });
  const b = await readBody(req);
  const id = b.id || newId();
  const card = { id, createdAt: b.createdAt || now(), title: String(b.title || '未命名风格'), tags: String(b.tags || ''), prompt: String(b.prompt || ''), notes: String(b.notes || ''), image: b.image || '', angle: b.angle || undefined };
  db.prepare('INSERT INTO style_library (id,user_id,created_at,payload) VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload').run(id, u.id, now(), JSON.stringify(card));
  json(res, 200, card);
});
route('POST', '/api/style-library/remove', async (req, res) => {
  const u = getUser(req); if (!u) return json(res, 401, { error: '未登录' });
  const b = await readBody(req);
  db.prepare('DELETE FROM style_library WHERE id=? AND user_id=?').run(String(b.id || ''), u.id);
  json(res, 200, { ok: true });
});
route('GET', '/api/default-reference', async (req, res) => json(res, 400, { error: '请先添加自己的参考照片。' }));
route('GET', '/api/creative-history', async (req, res) => {
  const u = getUser(req); if (!u) return json(res, 401, { error: '未登录' });
  const rows = db.prepare('SELECT payload FROM creative_history WHERE user_id=? ORDER BY created_at DESC LIMIT 100').all(u.id);
  json(res, 200, rows.map((r) => JSON.parse(r.payload)));
});
route('POST', '/api/creative-history', async (req, res) => {
  const u = getUser(req); if (!u) return json(res, 401, { error: '未登录' });
  const b = await readBody(req);
  const id = newId();
  let series = b.series;
  if (!series && b.parentId) {
    const row = db.prepare('SELECT payload FROM creative_history WHERE id=? AND user_id=?').get(String(b.parentId), u.id);
    series = row ? (JSON.parse(row.payload).series || b.parentId) : b.parentId;
  }
  const item = { ...b, id, createdAt: now(), series: series || id };
  db.prepare('INSERT INTO creative_history (id,user_id,created_at,payload) VALUES (?,?,?,?)').run(id, u.id, now(), JSON.stringify(item));
  json(res, 200, item);
});
route('POST', '/api/creative-history/favorite', async (req, res) => {
  const u = getUser(req); if (!u) return json(res, 401, { error: '未登录' });
  const b = await readBody(req);
  const row = db.prepare('SELECT payload FROM creative_history WHERE id=? AND user_id=?').get(String(b.id || ''), u.id);
  if (!row) return json(res, 404, { error: '找不到这个版本' });
  json(res, 200, JSON.parse(row.payload));
});

// --- swap draft ---
route('GET', '/api/swap-draft', async (req, res) => {
  const u = getUser(req); if (!u) return json(res, 401, { error: '未登录' });
  const r = db.prepare('SELECT epoch,payload,updated_at FROM swap_drafts WHERE user_id=?').get(u.id);
  if (!r) return json(res, 204, {});
  try { json(res, 200, JSON.parse(r.payload)); } catch { json(res, 200, {}); }
});
route('POST', '/api/swap-draft', async (req, res) => {
  const u = getUser(req); if (!u) return json(res, 401, { error: '未登录' });
  const b = await readBody(req);
  const epoch = b.epoch || newId();
  const payload = JSON.stringify({ ...b, epoch });
  db.prepare('INSERT INTO swap_drafts (user_id,epoch,payload,updated_at) VALUES (?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET epoch=excluded.epoch,payload=excluded.payload,updated_at=excluded.updated_at').run(u.id, epoch, payload, now());
  json(res, 200, { ok: true, epoch });
});

// --- save ---
route('POST', '/api/save', async (req, res) => {
  const u = getUser(req); if (!u) return json(res, 401, { error: '未登录' });
  const b = await readBody(req);
  const m = String(b.image || '').match(/^data:image\/(\w+);base64,(.*)$/);
  if (!m) return json(res, 400, { error: '无效的图片' });
  const name = `result-${now()}.${m[1].replace('jpeg', 'jpg')}`;
  fs.writeFileSync(path.join(DATA, 'outputs', name), Buffer.from(m[2], 'base64'));
  json(res, 200, { filename: name });
});

// --- analysis ---
route('POST', '/api/analyze', async (req, res) => {
  const u = getUser(req); if (!u) return json(res, 401, { error: '未登录' });
  const b = await readBody(req);
  const kind = b.kind || 'target';
  if (!aiReady()) {
    // mock mode
    const prompt = kind === 'target'
      ? '把参考自拍的面部特征换到圈选人物上，保持目标照的姿态、表情、背景和光线。'
      : '保持参考自拍的面部特征一致，按参考描述生成正面与侧脸档案。';
    return json(res, 200, { prompt, hairDescription: b.changeHair ? (b.hairDescription || '参考发型：与参考自拍一致') : '' });
  }
  try {
    const imgs = [];
    if (Array.isArray(b.references)) imgs.push(...b.references);
    if (b.image) imgs.push(b.image);
    if (b.hairReference) imgs.push(b.hairReference);
    const sys = '你是 AI 影像编辑的提示词工程师。根据提供的图片输出 JSON：{"prompt": string, "hairDescription": string}。prompt 是用于图像生成/换脸模型的中文提示词；hairDescription 仅在 changeHair 为 true 时填写，否则为空字符串。只输出 JSON。';
    const usr = `任务 kind=${kind}；changeHair=${Boolean(b.changeHair)}；用户补充=${b.hairDescription || ''}。` + (kind === 'target' ? '请生成「把参考自拍的面部特征换到目标人物」的提示词。' : '请生成参考人像档案的描述。');
    const out = await chatJSON(sys, usr, imgs);
    json(res, 200, { prompt: out.prompt || out.text || '', hairDescription: out.hairDescription || '' });
  } catch (e) { json(res, 502, { error: e.message }); }
});

route('POST', '/api/side-landmarks', async (req, res) => json(res, 200, { landmarks: [] }));
route('POST', '/api/target-view', async (req, res) => json(res, 200, { face: null, choices: [] }));

// Ask the model for strict JSON and coerce a reasonable object back.
async function aiObject(system, user, images) {
  const out = await chatJSON(system, user, images);
  if (typeof out === 'string') { try { return JSON.parse(out); } catch { return {}; } }
  return out && typeof out === 'object' ? out : {};
}
const ANGLE_VALUES = ['front', 'left', 'right'];
function normAngle(v) { return ANGLE_VALUES.includes(v) ? v : undefined; }

route('POST', '/api/creative-plan', async (req, res) => {
  const u = getUser(req); if (!u) return json(res, 401, { error: '未登录' });
  const b = await readBody(req);
  const kind = String(b.kind || 'plan');
  // ---- style card analysis (kind === 'style') ----
  if (kind === 'style') {
    if (!aiReady()) return json(res, 200, { prompt: '按参考风格图的光线、构图与人物姿态拍摄，保留参考人物的五官特征。', title: '我的风格', tags: '', notes: '' });
    try {
      const out = await aiObject(
        '你是人像摄影的风格分析师。分析用户提供的一张风格参考照片，提炼可复用的"拍法"。只输出 JSON：{"title": 简短中文标题(≤20字), "tags": 逗号分隔标签(≤60字), "prompt": 中文拍法描述(150-300字，涵盖人物朝向/机位角度/取景距离/姿势/服装/光线/背景/色调), "notes": 值得保留的要点(≤60字), "angle": "front"|"left"|"right"}',
        '请分析这张风格参考图，输出 JSON。', b.image ? [b.image] : []);
      json(res, 200, { title: String(out.title || '我的风格').slice(0, 80), tags: String(out.tags || '').slice(0, 280), prompt: String(out.prompt || '').trim() || String(out.text || '').slice(0, 3000), notes: String(out.notes || '').slice(0, 600), angle: normAngle(out.angle) });
    } catch (e) { json(res, 502, { error: e.message }); }
    return;
  }
  // ---- review / light-review / hair-review ----
  if (/review$/.test(kind)) {
    if (!aiReady()) return json(res, 200, { findings: [], revision: '' });
    try {
      const imgs = [b.stylePhoto, b.result].filter(Boolean);
      const out = await aiObject(
        '你是 AI 生图的质检员。对照风格参考图与生成结果，检查所选拍法要点（' + JSON.stringify(b.locks || {}) + '）是否被遵守。只输出 JSON：{"findings": [{"name": "要点名", "issue": "问题描述"}], "revision": "若需修改，写一句可直接用于再次编辑的中文修改指令；若无需修改则为空字符串"}',
        (kind === 'light-review' ? '重点检查光影/光线是否与参考一致。' : kind === 'hair-review' ? '重点检查发型是否与参考一致。' : '逐项检查风格要点。') + ' 图片顺序：第一张为风格参考图，第二张为当前生成结果。' + (b.recentEdit ? ' 上一轮修改要求：' + String(b.recentEdit).slice(0, 300) : ''),
        imgs);
      const findings = Array.isArray(out.findings) ? out.findings.slice(0, 12).map((f) => ({ name: String(f?.name || '要点').slice(0, 40), issue: String(f?.issue || '').slice(0, 200) })) : [];
      json(res, 200, { findings, revision: String(out.revision || '').slice(0, 600) });
    } catch (e) { json(res, 502, { error: e.message }); }
    return;
  }
  // ---- plan (拍摄方案) ----
  if (!aiReady()) {
    return json(res, 200, { styleId: (b.cards && b.cards[0] && b.cards[0].id) || '', features: [], summary: `按「${String(b.idea || '你的想法').slice(0, 80)}」生成一张自然、明亮的人像照。`, prompt: '自然光下正面半身人像，浅景深，柔和色调，背景简洁。', angle: 'front' });
  }
  try {
    const profile = Array.isArray(b.profile) ? b.profile : [];
    const cards = Array.isArray(b.cards) ? b.cards : [];
    const imgs = profile.map((p) => p?.image).filter(Boolean);
    if (b.stylePhoto) imgs.push(b.stylePhoto);
    const out = await aiObject(
      '你是 AI 人像摄影策划。根据用户想法、可选的风格卡和用户的自拍档案，给出拍摄方案。只输出 JSON：{"styleId": "最合适的卡片 id（没有匹配则为空字符串）", "summary": "25-60字中文拍摄摘要（说明场景/角度/服装/光线/氛围）", "prompt": "可直接用于图像生成的详细中文拍摄提示词（80-200字，写清人物朝向、机位、景别、姿势、服装、光线、背景）", "angle": "front"|"left"|"right", "features": [{"key": "英文小key如 light/hair/composition/pose", "name": "中文要点名", "detail": "该要点的具体内容（中文，≤30字）"}]}。features 给 2-4 条最值得锁定的风格要点（不要超过 4 条）。',
      `用户想法：${String(b.idea || '').slice(0, 500)}\n拍摄模式 styleMode=${b.styleMode || ''}\n可用风格卡（id | title | prompt 摘要）：\n` + cards.slice(0, 12).map((c) => `${c.id} | ${c.title || ''} | ${String(c.prompt || '').slice(0, 200)}`).join('\n') + (b.referenceDescription ? `\n参考描述：${b.referenceDescription}` : '') + '\n（附图像为用户的参考自拍档案，可能含 stylePhoto 风格图）',
      imgs);
    const features = Array.isArray(out.features) ? out.features.slice(0, 4).map((f, i) => ({ key: String(f?.key || 'f' + i).replace(/[^a-z0-9_-]/gi, '').slice(0, 16) || ('f' + i), name: String(f?.name || '要点').slice(0, 20), detail: String(f?.detail || '').slice(0, 60) })).filter((f) => f.detail) : [];
    json(res, 200, {
      styleId: String(out.styleId || '').trim(),
      summary: String(out.summary || '').trim().slice(0, 300),
      prompt: String(out.prompt || '').trim().slice(0, 2000),
      angle: normAngle(out.angle) || 'front',
      features,
    });
  } catch (e) { json(res, 502, { error: e.message }); }
});

route('POST', '/api/visual-check', async (req, res) => {
  const u = getUser(req); if (!u) return json(res, 401, { error: '未登录' });
  const b = await readBody(req);
  const prompt = String(b.prompt || '');
  if (!aiReady()) return json(res, 200, { draft: prompt, checks: [], unmeasurable: [], findings: [], feedback: 'AI 未配置：跳过视觉复核。' });
  try {
    // send image pair: original/目标, markup可选, candidate, reference
    const imgs = [];
    const tags = [];
    if (b.original) { imgs.push(b.original); tags.push('目标原图'); }
    if (b.markup) { imgs.push(b.markup); tags.push('带圈选的标记图'); }
    if (b.candidate) { imgs.push(b.candidate); tags.push('待复核的生成结果'); }
    if (b.reference) { imgs.push(b.reference); tags.push('参考自拍'); }
    if (b.hairReference) { imgs.push(b.hairReference); tags.push('发型参考自拍'); }
    const sys = '你是 AI 换脸结果的严格质检员。对照"目标原图/标记图/参考自拍/发型参考"检查"生成结果"，逐项给出结论。只输出 JSON：{"checks": [{"group": "五官/脸型/发型/肤色/光影/构图/颈肩", "item": "检查项名称", "decision": "保留"|"修正", "reason": "说明"}], "unmeasurable": [], "draft": "改进后的完整换脸提示词（如无需修改可与原提示词一致）", "feedback": "一句话总体结论"}。decision 为"保留"表示合格。所有文字必须用中文。';
    const usr = `图片顺序：${tags.join(' → ')}。\n当前提示词：${prompt ? prompt.slice(0, 4000) : '(无)'}\n` +
      (b.marks ? `已确认的皮肤标记：${b.marks}\n` : '') +
      (b.expectedMarks ? `期望保留的标记：${String(b.expectedMarks).slice(0, 1000)}\n` : '') +
      (b.measurements ? `本地测量数据：${JSON.stringify(b.measurements).slice(0, 1200)}\n` : '') +
      (b.swapProportion ? `面部比例评估：${JSON.stringify(b.swapProportion).slice(0, 800)}\n` : '') +
      (b.changeHair ? `要求换发型，参考发型描述：${b.hairDescription || ''}\n` : '') +
      (b.shape?.eligible ? `轮廓比对要点：${JSON.stringify(b.shape.eligible).slice(0, 500)}\n` : '') +
      '请给出 JSON。';
    const out = await aiObject(sys, usr, imgs);
    let checks = out.checks;
    if (!Array.isArray(checks)) checks = [];
    checks = checks.slice(0, 30).map((c) => ({ group: String(c?.group || '综合').slice(0, 20), item: String(c?.item || '检查项').slice(0, 40), decision: (c?.decision === '修正' || c?.decision === 'fail' || c?.decision === '修改') ? '修正' : '保留', reason: String(c?.reason || '').slice(0, 300) }));
    json(res, 200, {
      checks,
      unmeasurable: Array.isArray(out.unmeasurable) ? out.unmeasurable.slice(0, 20).map(String) : [],
      shapeFindings: out.shapeFindings,
      draft: typeof out.draft === 'string' && out.draft.trim() ? out.draft.trim().slice(0, 6000) : prompt,
      feedback: typeof out.feedback === 'string' ? out.feedback.slice(0, 400) : '',
    });
  } catch (e) { json(res, 502, { error: e.message }); }
});

route('POST', '/api/creative-edit-plan', async (req, res) => {
  const u = getUser(req); if (!u) return json(res, 401, { error: '未登录' });
  const b = await readBody(req);
  const kind = String(b.editKind || 'background');
  const label = { background: '背景', outfit: '衣服' }[kind] || '画面';
  const desc = String(b.description || '').slice(0, 400);
  if (!aiReady()) {
    return json(res, 200, { prompt: kind === 'outfit' ? `更换人物为${desc || '指定衣服'}，保持人物面部、姿态、背景和光线不变。` : `将背景替换为${desc || '指定场景'}，保持人物面貌、服装、姿势和光线方向自然一致。`, clarification: '' });
  }
  try {
    const out = await aiObject(
      '你是 AI 人像编辑的提示词工程师。根据用户的编辑需求，写一段可直接提交给图像编辑模型的中文提示词。只输出 JSON：{"prompt": "完整的中文编辑提示词（描述要改什么、以及必须保持不变的部分）", "clarification": "若用户需求过于模糊，写一句需要用户补充的问题；否则为空字符串"}',
      `编辑类型：${kind === 'outfit' ? '换' + label : '换' + label}。\n用户需求：${desc || '（未描述）'}\n` + (b.garmentPart ? `衣物部位：${b.garmentPart}\n` : '') + (b.editReference ? '附一张参考图。' : ''),
      b.editReference ? [b.editReference] : []);
    json(res, 200, { prompt: String(out.prompt || '').trim().slice(0, 4000), clarification: String(out.clarification || '').slice(0, 300) });
  } catch (e) { json(res, 502, { error: e.message }); }
});

// --- output jobs ---
function jobRow(r) {
  const payload = r.payload ? JSON.parse(r.payload) : {};
  return { id: r.id, kind: r.kind, state: r.state, created: r.created_at, updated: r.updated_at, ...(payload.context?.draft ? { draft: payload.context.draft } : {}), ...(r.error ? { error: r.error } : {}) };
}
route('GET', '/api/output-jobs', async (req, res) => {
  const u = getUser(req); if (!u) return json(res, 401, { error: '未登录' });
  const url = new URL(req.url, 'http://x');
  const id = url.pathname.match(/^\/api\/output-jobs\/([^/]+)$/)?.[1];
  if (id) return getJob(req, res, u, decodeURIComponent(id), url);
  const rows = db.prepare('SELECT * FROM output_jobs WHERE user_id=? ORDER BY created_at DESC LIMIT 20').all(u.id);
  json(res, 200, rows.map(jobRow));
});
async function getJob(req, res, u, id, url) {
  const r = db.prepare('SELECT * FROM output_jobs WHERE id=? AND user_id=?').get(id, u.id);
  if (!r) return json(res, 404, { error: '找不到任务' });
  const q = url.searchParams;
  if (q.has('preview') || q.has('download')) {
    if (!r.result) return json(res, 404, { error: '尚无成片' });
    const m = String(r.result).match(/^data:image\/(\w+);base64,(.*)$/);
    if (!m) { res.writeHead(404); return res.end('no image'); }
    const buf = Buffer.from(m[2], 'base64');
    res.writeHead(200, { 'Content-Type': `image/${m[1]}`, 'Content-Length': buf.length, ...(q.has('download') ? { 'Content-Disposition': `attachment; filename="result-${id}.${m[1].replace('jpeg', 'jpg')}"` } : {}) });
    return res.end(buf);
  }
  const row = jobRow(r);
  if (r.result && q.has('result')) {
    if (r.kind === 'creative') {
      // 生图：前端读 result.version
      const payload = r.payload ? JSON.parse(r.payload) : {};
      row.result = { version: payload.context?.version || null };
    } else {
      // 换脸：前端读 ({ image, jobId } = completed.draft?.attempt ?? completed)
      row.result = { image: r.result, jobId: r.id };
    }
  }
  json(res, 200, row);
}
route('GET', '/api/output-jobs/:id', async (req, res) => {
  const u = getUser(req); if (!u) return json(res, 401, { error: '未登录' });
  const id = decodeURIComponent(req.url.match(/^\/api\/output-jobs\/([^/?]+)/)[1]);
  return getJob(req, res, u, id, new URL(req.url, 'http://x'));
});

// create a job: body { id, data, context, provider }
route('POST', '/api/output-jobs', async (req, res) => {
  const u = getUser(req); if (!u) return json(res, 401, { error: '未登录' });
  const b = await readBody(req);
  const id = String(b.id || newId());
  const existing = db.prepare('SELECT * FROM output_jobs WHERE id=?').get(id);
  if (existing) return json(res, 200, jobRow(existing));
  const data = b.data || {};
  // 生图/人像编辑的请求带 create:true；换脸请求没有这个字段。
  const kind = data.create === true || b.context?.editKind ? 'creative' : 'swap';
  db.prepare('INSERT INTO output_jobs (id,user_id,kind,state,created_at,updated_at,payload) VALUES (?,?,?,?,?,?,?)')
    .run(id, u.id, kind, 'running', now(), now(), JSON.stringify({ data, context: b.context || {} }));
  json(res, 200, jobRow(db.prepare('SELECT * FROM output_jobs WHERE id=?').get(id)));
  // process asynchronously
  setImmediate(() => processJob(id));
});

async function processJob(id) {
  const r = db.prepare('SELECT * FROM output_jobs WHERE id=?').get(id);
  if (!r || r.state === 'done' || r.state === 'failed') return;
  try {
    const { data, context = {} } = JSON.parse(r.payload);
    const isCreative = r.kind === 'creative';
    let result;
    if (!aiReady()) {
      // mock: echo the original input image (or markdown image)
      result = isCreative
        ? (data.baseImage || (Array.isArray(data.references) ? data.references[0] : '') || 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=')
        : (data.original || data.markup || (Array.isArray(data.references) ? data.references[0] : '') || '');
      if (!result) throw new Error('mock 模式缺少可回显的输入图');
    } else {
      const prompt = String(data.finalPrompt || data.prompt || '把参考自拍的面部特征换到目标人物上').slice(0, 6000);
      let refs;
      if (isCreative) {
        // 生图：底图(baseImage) → 风格参考图 → 参考自拍；人像编辑优先使用 baseImage/editMask
        refs = [data.baseImage, data.editMask, data.styleImage, data.editReference, ...(data.references || [])].filter(Boolean);
        if (data.editMask) refs = [data.baseImage, data.editMask].filter(Boolean);
      } else {
        refs = [data.markup, ...(data.references || [])].filter(Boolean);
      }
      result = await imageGenerate(prompt, refs.filter((x) => typeof x === 'string' && x.startsWith('data:')).slice(0, 4));
    }
    if (isCreative) {
      // 生成一条创意历史版本记录（与前端 /api/creative-history 的返回结构一致）
      const parentId = context.parentId || undefined;
      let series = context.series;
      if (!series && parentId) {
        const row = db.prepare('SELECT payload FROM creative_history WHERE id=? AND user_id=?').get(String(parentId), r.user_id);
        series = row ? (JSON.parse(row.payload).series || parentId) : parentId;
      }
      const vid = newId();
      const saved = { ...context, id: vid, createdAt: now(), series: series || vid, image: result };
      db.prepare('INSERT INTO creative_history (id,user_id,created_at,payload) VALUES (?,?,?,?)').run(vid, r.user_id, now(), JSON.stringify(saved));
      const payload = JSON.stringify({ data, context: { ...context, version: saved } });
      db.prepare('UPDATE output_jobs SET state=?, result=?, payload=?, updated_at=? WHERE id=?').run('done', result, payload, now(), id);
    } else {
      db.prepare('UPDATE output_jobs SET state=?, result=?, updated_at=? WHERE id=?').run('done', result, now(), id);
      const draft = context?.draft ? { ...context.draft, attempt: { ...(context.draft.attempt || {}), image: result, jobId: id } } : undefined;
      if (draft) db.prepare('UPDATE output_jobs SET payload=? WHERE id=?').run(JSON.stringify({ data, context: { ...context, draft } }), id);
    }
    // 扣减额度（只记已用张数）
    db.prepare('UPDATE users SET image_quota_used = image_quota_used + 1 WHERE id=?').run(r.user_id);
  } catch (e) {
    db.prepare('UPDATE output_jobs SET state=?, error=?, updated_at=? WHERE id=?').run('failed', e.message || String(e), now(), id);
  }
}

// /api/edit (non cloud path — keep simple)
route('POST', '/api/edit', async (req, res) => {
  const u = getUser(req); if (!u) return json(res, 401, { error: '未登录' });
  const b = await readBody(req);
  if (!aiReady()) return json(res, 200, { image: b.original || b.markup || '' });
  try { json(res, 200, { image: await imageGenerate(String(b.finalPrompt || b.prompt || ''), [b.markup, ...(b.references || [])].filter(Boolean).slice(0, 4)) }); }
  catch (e) { json(res, 502, { error: e.message }); }
});

// ---------- HTTP server ----------
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;
    // API routes
    if (pathname.startsWith('/api/') || pathname.startsWith('/admin/')) {
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const rx = routeRegex(r.pattern);
        if (rx.test(pathname)) return await r.handler(req, res);
      }
      return json(res, 404, { error: 'Not Found' });
    }
    if (pathname === '/favicon.ico') { res.writeHead(204); return res.end(); }
    // page routing
    if (pathname === '/' || pathname === '/index.html') {
      const u = getUser(req);
      const page = u ? 'workspace.html' : 'login.html';
      const body = fs.readFileSync(path.join(PUB, page));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store' });
      return res.end(body);
    }
    if (serveStatic(req, res, pathname)) return;
    res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not Found');
  } catch (e) {
    console.error('[err]', e);
    if (!res.headersSent) json(res, e.status || 500, { error: e.message || '服务器错误' });
    else try { res.end(); } catch {}
  }
});

const rxCache = new Map();
function routeRegex(pattern) {
  if (rxCache.has(pattern)) return rxCache.get(pattern);
  let rx;
  if (pattern === '/api/output-jobs/:id') rx = /^\/api\/output-jobs\/[^/]+\/?$/;
  else rx = new RegExp('^' + pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$');
  rxCache.set(pattern, rx);
  return rx;
}

server.listen(PORT, HOST, () => {
  const s = readAiSettings();
  const shownHost = HOST === '0.0.0.0' ? '本机IP或域名' : HOST;
  console.log(`[星启Ai] http://${shownHost}:${PORT}/  (监听 ${HOST}:${PORT})`);
  console.log(`[星启Ai] AI: ${s.key ? s.source + ' → ' + s.baseURL + ' / ' + s.model + ' / 图片模型 ' + s.imageModel : 'mock — 在页面「兼容 API」设置或 .env 里配置密钥'}`);
});
