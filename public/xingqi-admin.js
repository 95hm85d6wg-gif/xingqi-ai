// xingqi-admin.js — 星启Ai 管理员：账户管理对话框 + AI 接口状态
const $ = (id) => document.getElementById(id);

async function api(path, opts = {}) {
  const r = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...opts });
  const text = await r.text();
  let j;
  try { j = JSON.parse(text); } catch { j = { error: text }; }
  if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
  return j;
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const dialog = $('xq-admin');
let me = null;

function setStatus(text, err = false) {
  const el = $('xq-admin-status'); if (!el) return;
  el.textContent = text || '';
  el.dataset.error = err ? 'true' : 'false';
}

async function loadAiStatus() {
  const el = $('xq-ai-status'); if (!el) return;
  try {
    const s = await api('/api/compatible-api');
    el.textContent = s.enabled && s.hasKey
      ? `已启用 · ${s.baseURL} · 分析模型 ${s.analysisModel || '-'} / 图片模型 ${s.imageModel || '-'}`
      : (s.hasKey ? '已填写接口但未启用' : '未配置接口（mock 模式：分析返回模板、生图回显原图）');
  } catch (e) { el.textContent = e.message; }
}

function renderUsers(users) {
  const body = $('xq-users-body');
  body.replaceChildren();
  for (const u of users) {
    const tr = document.createElement('tr');
    const self = me && u.id === me.id;
    tr.innerHTML = `
      <td><b>${esc(u.name)}</b>${self ? ' <small>(我)</small>' : ''}</td>
      <td>${u.role === 'owner' ? '管理员' : '普通用户'}</td>
      <td>${u.quotaUsed} / ${u.quotaMax}（剩 ${u.quotaRemaining}）</td>
      <td>${u.disabled ? '<span class="xq-badge xq-badge-off">已禁用</span>' : '<span class="xq-badge">正常</span>'}</td>
      <td class="xq-user-actions"></td>`;
    const actions = tr.querySelector('.xq-user-actions');
    const btn = (label, fn, cls = '') => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; if (cls) b.className = cls; b.addEventListener('click', fn); actions.append(b); };
    btn('改额度', async () => {
      const v = prompt(`给「${u.name}」设置额度上限（当前 ${u.quotaMax}，已用 ${u.quotaUsed}）：`, String(u.quotaMax));
      if (v === null) return;
      try { await api('/admin/user', { method: 'POST', body: JSON.stringify({ action: 'quota', id: u.id, quota: Number(v) }) }); setStatus('额度已更新'); await loadUsers(); }
      catch (e) { setStatus(e.message, true); }
    });
    btn('重置密码', async () => {
      const v = prompt(`给「${u.name}」设置新密码（8 位以上；留空自动生成临时密码）：`, '');
      if (v === null) return;
      try {
        const r = await api('/admin/user', { method: 'POST', body: JSON.stringify({ action: 'set-password', id: u.id, password: v || '' }) });
        setStatus(r.temporary ? `临时密码：${r.temporary}（请立即告知用户并让其登录后修改）` : '密码已重置，原会话已失效');
        await loadUsers();
      } catch (e) { setStatus(e.message, true); }
    });
    if (!self) {
      btn(u.disabled ? '启用' : '禁用', async () => {
        try { await api('/admin/user', { method: 'POST', body: JSON.stringify({ action: u.disabled ? 'enable' : 'disable', id: u.id }) }); setStatus(u.disabled ? '已启用' : '已禁用并清除其会话'); await loadUsers(); }
        catch (e) { setStatus(e.message, true); }
      });
      btn('删除', async () => {
        if (!confirm(`确定删除账户「${u.name}」？`)) return;
        try { await api('/admin/user', { method: 'POST', body: JSON.stringify({ action: 'delete', id: u.id }) }); setStatus('已删除'); await loadUsers(); }
        catch (e) { setStatus(e.message, true); }
      }, 'xq-danger');
    }
    body.append(tr);
  }
}

async function loadUsers() {
  try {
    const { users } = await api('/admin/users');
    renderUsers(users);
  } catch (e) { setStatus(e.message, true); }
}

async function boot() {
  try { me = await api('/api/account/current'); } catch { return; }
  if (me.role !== 'owner') return;   // 仅管理员显示
  const openBtn = $('xq-admin-open'); if (openBtn) openBtn.hidden = false;
  if (!openBtn || !dialog) return;
  openBtn.addEventListener('click', () => { dialog.showModal(); setStatus(''); void loadUsers(); void loadAiStatus(); });
  $('xq-admin-close').addEventListener('click', () => dialog.close());
  $('xq-users-refresh').addEventListener('click', () => { setStatus(''); void loadUsers(); void loadAiStatus(); });
  $('xq-user-create').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const data = Object.fromEntries(new FormData(f));
    try {
      const r = await api('/admin/user', { method: 'POST', body: JSON.stringify({ action: 'create', ...data, quota: Number(data.quota) }) });
      $('xq-create-result').textContent = r.temporary
        ? `已创建「${r.name}」，临时密码：${r.temporary}（请立即告知用户）`
        : `已创建「${r.name}」`;
      f.reset();
      f.elements.quota.value = '40';
      await loadUsers();
    } catch (err) { $('xq-create-result').textContent = err.message; }
  });
}
void boot();
