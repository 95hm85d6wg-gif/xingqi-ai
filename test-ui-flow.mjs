// test-ui-flow.mjs — drive the local workspace: login -> upload target -> analyze -> generate (mock)
// Requires Chrome with --remote-debugging-port=9333 and the server running on 8787.
const CDP = 'http://127.0.0.1:9333';
const APP = 'http://127.0.0.1:8787';

const targets = await (await fetch(CDP + '/json')).json();
const t = targets.find((x) => x.type === 'page');
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map(); const logs = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) logs.push('[console.' + m.params.type + '] ' + m.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 200));
  else if (m.method === 'Runtime.exceptionThrown') logs.push('[exception] ' + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 200));
};
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) return { error: r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text }; return r.result?.result?.value; };
await send('Runtime.enable');

// ensure logged in: navigate to app, if login page -> login demo
await send('Page.enable');
await send('Page.navigate', { url: APP + '/' });
await new Promise((r) => setTimeout(r, 1500));
let who = await ev('document.title');
if (who === '登录影像工作台') {
  await ev(`(() => { document.getElementById('use-password').click(); const f=document.getElementById('login-form'); f.elements.name.value='demo'; f.elements.password.value='demo1234'; f.querySelector('button[type=submit]').click(); return true; })()`);
  await new Promise((r) => setTimeout(r, 3500));
}
console.log('title:', await ev('document.title'));

// create a synthetic photo (solid color 512x512) as a PNG dataURL in page and inject into #target-file
const upload = await ev(`(async () => {
  const c = document.createElement('canvas'); c.width = 512; c.height = 512;
  const g = c.getContext('2d'); g.fillStyle = '#8899aa'; g.fillRect(0,0,512,512);
  g.fillStyle = '#e0c0a0'; g.beginPath(); g.ellipse(256,230,110,150,0,0,7); g.fill();
  g.fillStyle = '#302010'; g.beginPath(); g.ellipse(216,200,16,10,0,0,7); g.ellipse(296,200,16,10,0,0,7); g.fill();
  g.beginPath(); g.ellipse(256,290,40,12,0,0,7); g.fill();
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const dt = new DataTransfer(); dt.items.add(new File([blob], 'test-target.png', { type: 'image/png' }));
  const input = document.getElementById('target-file');
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  return { size: blob.size, inputId: input.id };
})()`);
console.log('upload:', JSON.stringify(upload));
await new Promise((r) => setTimeout(r, 3000));
console.log('after upload status:', await ev('document.getElementById("status")?.textContent'));
console.log('overlay size:', await ev('JSON.stringify({w: document.getElementById("overlay")?.width, h: document.getElementById("overlay")?.height})'));

// try analyze-target (mock AI returns template prompt)
const click = await ev(`(() => { const b = document.getElementById('analyze-target'); if (!b) return 'no btn'; b.click(); return 'clicked'; })()`);
console.log('analyze click:', click);
await new Promise((r) => setTimeout(r, 2500));
console.log('status after analyze:', await ev('document.getElementById("status")?.textContent'));
console.log('target prompt text:', await ev('(document.getElementById("target-prompt")||document.getElementById("prompt-target")||{}).value'));

// try generate: may need selection (draw ellipse) + references. Click generate to see response.
const gen = await ev(`(() => { const b = document.getElementById('generate'); if (!b) return 'no btn'; b.disabled = false; b.click(); return 'clicked'; })()`);
console.log('generate click:', gen);
await new Promise((r) => setTimeout(r, 4000));
console.log('status after generate:', await ev('document.getElementById("status")?.textContent'));
console.log('errors:', JSON.stringify(logs.slice(0, 15)));
ws.close(); process.exit(0);
