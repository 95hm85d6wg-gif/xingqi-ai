// test-ai-ui.mjs — verify 星启Ai UI with the saved grooroute compatible API config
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
if ((await ev('document.title')) === '登录 · 星启Ai' || String(await ev('document.title')).includes('登录')) {
  await ev(`(() => { document.getElementById('use-password').click(); const f=document.getElementById('login-form'); f.elements.name.value='demo'; f.elements.password.value='demo1234'; f.querySelector('button[type=submit]').click(); return true; })()`);
  await sleep(3200);
}
console.log('title:', await ev('document.title'));
console.log('provider options:', await ev('[...document.getElementById("provider").options].map(o=>o.value+":"+o.textContent).join(" | ")'));
await ev(`(() => { const s=document.getElementById('provider'); s.value='compatible'; s.dispatchEvent(new Event('change',{bubbles:true})); return s.value; })()`);
await sleep(1200);
console.log('form hidden?', await ev('document.getElementById("compatible-settings").hidden'));
console.log('form values:', await ev(`JSON.stringify({base:(()=>{const f=document.getElementById('compatible-settings');return {url:f.elements.baseURL.value,vision:f.elements.vision.value,am:f.elements.analysisModel.value,im:f.elements.imageModel.value,enabled:f.elements.enabled.checked,keyPlaceholder:f.elements.key.placeholder}})()})`));
console.log('status:', await ev('document.getElementById("compatible-status")?.textContent'));
console.log('test btn disabled?', await ev('document.getElementById("compatible-test").disabled'));
// scroll sidebar into view and shot
await ev(`document.getElementById('compatible-settings').scrollIntoView({block:'center'})`); await sleep(300);
await shot('ai-settings-xingqi.png');
// click 测试分析
await ev(`document.getElementById('compatible-test').click()`);
await sleep(9000);
console.log('after test status:', await ev('document.getElementById("compatible-status")?.textContent'));
console.log('errors:', JSON.stringify(logs.slice(0, 8)));
ws.close(); process.exit(0);
