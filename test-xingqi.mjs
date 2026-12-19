// test-xingqi.mjs — verify 星启Ai theme + admin dialog via headless Chrome CDP
// Chrome must be running with --remote-debugging-port=9333
import fs from 'node:fs';
const CDP = 'http://127.0.0.1:9333';
const APP = 'http://127.0.0.1:8787';
const OUT = process.argv[2] || '.';
const targets = await (await fetch(CDP + '/json')).json();
let t = targets.find((x) => x.type === 'page');
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map(); const logs = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  else if (m.method === 'Runtime.exceptionThrown') logs.push('[exc] ' + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 300));
  else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') logs.push('[err] ' + m.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 200));
};
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) return { error: r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text }; return r.result?.result?.value; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); if (r.result?.data) { fs.writeFileSync(OUT + '/' + name, Buffer.from(r.result.data, 'base64')); console.log('screenshot:', name); } };
await send('Runtime.enable'); await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: APP + '/' }); await sleep(1500);
console.log('login title:', await ev('document.title'), '| 星启Ai in h1:', await ev('document.querySelector(".account-shell h1")?.textContent'));
await shot('login-xingqi.png');
await ev(`(() => { document.getElementById('use-password').click(); const f=document.getElementById('login-form'); f.elements.name.value='demo'; f.elements.password.value='demo1234'; f.querySelector('button[type=submit]').click(); return true; })()`);
await sleep(3000);
console.log('workspace title:', await ev('document.title'));
console.log('brand h1:', await ev('document.querySelector(".brand h1")?.textContent'), '| sub:', await ev('document.querySelector(".brand-sub")?.textContent'));
console.log('body bg:', await ev('getComputedStyle(document.body).backgroundColor'), '| theme loaded:', await ev('!![...document.styleSheets].find(s => (s.href||"").includes("xingqi-theme.css"))'));
console.log('admin btn hidden?', await ev('document.getElementById("xq-admin-open")?.hidden'));
console.log('provider options:', await ev('[...document.getElementById("provider").options].map(o=>o.value+":"+o.textContent).join(" | ")'));
await sleep(1200); await shot('workspace-xingqi.png');
// open admin dialog
await ev(`document.getElementById('xq-admin-open').click()`);
await sleep(1200);
console.log('admin dialog open:', await ev('document.getElementById("xq-admin").open'));
console.log('admin rows:', await ev('document.querySelectorAll("#xq-users-body tr").length'));
console.log('ai status:', await ev('document.getElementById("xq-ai-status")?.textContent'));
await shot('admin-xingqi.png');
// create a UI test user through the dialog
await ev(`(() => { const f=document.getElementById('xq-user-create'); f.elements.name.value='testuser'; f.elements.password.value='testpass1234'; f.elements.quota.value='25'; f.querySelector('button[type=submit]').click(); return true; })()`);
await sleep(1200);
console.log('create result:', await ev('document.getElementById("xq-create-result")?.textContent'));
console.log('admin rows after:', await ev('document.querySelectorAll("#xq-users-body tr").length'));
console.log('errors:', JSON.stringify(logs.slice(0, 10)));
ws.close(); process.exit(0);
