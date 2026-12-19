// test-creative-ui.mjs — drive AI 生图 flow via CDP: login -> AI 生图 -> plan -> generate -> check result
import fs from 'node:fs';
const CDP = 'http://127.0.0.1:9333';
const APP = 'http://127.0.0.1:8787';
const OUT = process.argv[2] || '.';
const targets = await (await fetch(CDP + '/json')).json();
const t = targets.find((x) => x.type === 'page');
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
const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); if (r.result?.data) fs.writeFileSync(OUT + '/' + name, Buffer.from(r.result.data, 'base64')); };
await send('Runtime.enable'); await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: APP + '/' }); await sleep(1500);
if (String(await ev('document.title')).includes('登录')) {
  await ev(`(() => { document.getElementById('use-password').click(); const f=document.getElementById('login-form'); f.elements.name.value='demo'; f.elements.password.value='demo1234'; f.querySelector('button[type=submit]').click(); return true; })()`);
  await sleep(3500);
}
console.log('title:', await ev('document.title'));
// switch to AI 生图 mode
await ev(`document.querySelector('[data-mode="create"]').click()`); await sleep(1200);
console.log('mode pressed:', await ev(`document.querySelector('[data-mode="create"]').getAttribute('aria-pressed')`));
console.log('create notes:', await ev(`JSON.stringify({refNote:document.getElementById('create-ref-note')?.textContent.slice(0,80), status:document.getElementById('create-status')?.textContent, styleNote:document.getElementById('create-style-note')?.textContent?.slice(0,60)})`));
console.log('idea value:', await ev(`JSON.stringify(document.getElementById('create-idea')?.value||'')`));
// fill idea and click 生成拍摄方案
await ev(`(() => { const e=document.getElementById('create-idea'); e.value='秋天阳台拍一张温柔人像，自然光'; e.dispatchEvent(new Event('input',{bubbles:true})); return true; })()`);
const disabled = await ev(`document.getElementById('create-plan').disabled`);
console.log('create-plan disabled?', disabled);
await ev(`document.getElementById('create-plan').click()`);
// wait for plan (AI call up to ~60s)
for (let i = 0; i < 30; i++) { await sleep(2000); const s = await ev(`document.getElementById('create-status')?.textContent||''`); if (i % 3 === 0 || /方案已生成|失败|错误|无法|请先/.test(s)) console.log('plan wait', i, s.slice(0, 120)); if (/方案已生成|失败|错误|请先|无法/.test(s)) break; }
console.log('summary:', (await ev(`document.getElementById('create-summary')?.value||''`)).slice(0, 120));
console.log('prompt:', (await ev(`document.getElementById('create-prompt')?.value||''`)).slice(0, 120));
console.log('angle:', await ev(`document.getElementById('create-angle')?.value`));
console.log('locks count:', await ev(`document.querySelectorAll('#create-locks input').length`));
await shot('creative-plan-xingqi.png');
console.log('errors:', JSON.stringify(logs.slice(0, 10)));
ws.close(); process.exit(0);
