// test-ui.mjs — headless CDP smoke test for local-face-studio
// Usage: node test-ui.mjs   (requires Chrome running with --remote-debugging-port=9333)
const CDP = 'http://127.0.0.1:9333';
const APP = 'http://127.0.0.1:8787';

async function getTarget() {
  const r = await fetch(CDP + '/json');
  const list = await r.json();
  let t = list.find((x) => x.type === 'page');
  if (!t) { const rr = await fetch(CDP + '/json/new?about:blank', { method: 'PUT' }); t = await rr.json(); }
  return t;
}

class Sess {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); this.events = []; ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && this.pending.has(m.id)) { this.pending.get(m.id)(m); this.pending.delete(m.id); } else if (m.method) this.events.push(m); }; }
  send(method, params = {}) { return new Promise((res) => { const id = ++this.id; this.pending.set(id, res); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async eval(expr) { const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); return r.result?.result?.value ?? r.result?.result; }
}

const t = await getTarget();
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
const s = new Sess(ws);
await s.send('Runtime.enable');
await s.send('Log.enable');
await s.send('Page.enable');
await s.send('Network.enable');

const logs = [];
s.ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) logs.push('[console.' + m.params.type + '] ' + m.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300));
  if (m.method === 'Runtime.exceptionThrown') logs.push('[exception] ' + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 300));
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') logs.push('[log] ' + m.params.entry.text.slice(0, 300));
});

await s.send('Page.navigate', { url: APP + '/' });
await new Promise((r) => setTimeout(r, 2500));
console.log('1) title:', await s.eval('document.title'));
console.log('   login form visible:', await s.eval('!document.getElementById("login-form").hidden'));
// fill in and submit login
await s.eval(`(() => { document.getElementById('use-password').click();
  const f = document.getElementById('login-form');
  f.elements.name.value = 'demo'; f.elements.password.value = 'demo1234';
  f.querySelector('button[type=submit]').click(); return true; })()`);
await new Promise((r) => setTimeout(r, 3000));
console.log('2) after login title:', await s.eval('document.title'));
console.log('   location:', await s.eval('location.href'));
console.log('   has account current?', await s.eval('(document.body.innerText||"").slice(0,80)'));
await new Promise((r) => setTimeout(r, 4000));
console.log('3) workspace text head:', (await s.eval('(document.body.innerText||"").replace(/\\s+/g," ").slice(0,200)')));
console.log('   meta cloud:', await s.eval('document.querySelector("meta[name=face-studio-cloud]")?.content'));
console.log('   provider value:', await s.eval('document.getElementById("provider")?.value'));
console.log('   codex-connection:', await s.eval('document.getElementById("codex-connection")?.textContent'));
console.log('   status:', await s.eval('document.getElementById("status")?.textContent'));
console.log('4) console/error logs (' + logs.length + '):');
for (const l of logs.slice(0, 25)) console.log('  ', l);
ws.close();
process.exit(0);
