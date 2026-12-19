// test-ui-flow2.mjs — drag ellipse on overlay then analyze/generate
import fs from 'node:fs';
const CDP='http://127.0.0.1:9333', APP='http://127.0.0.1:8787';
const targets=await (await fetch(CDP+'/json')).json();
const t=targets.find(x=>x.type==='page');
const ws=new WebSocket(t.webSocketDebuggerUrl); await new Promise(r=>ws.onopen=r);
let id=0; const pending=new Map(); const logs=[];
ws.onmessage=e=>{ const m=JSON.parse(e.data); if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id);} else if(m.method==='Runtime.consoleAPICalled'&&['error','warning'].includes(m.params.type)) logs.push('[c.'+m.params.type+'] '+m.params.args.map(a=>a.value??a.description??'').join(' ').slice(0,200)); else if(m.method==='Runtime.exceptionThrown') logs.push('[exc] '+(m.params.exceptionDetails?.exception?.description||m.params.exceptionDetails?.text||'').slice(0,200)); };
const send=(method,params={})=>new Promise(res=>{const i=++id;pending.set(i,res);ws.send(JSON.stringify({id:i,method,params}));});
const ev=async expr=>{const r=await send('Runtime.evaluate',{expression:expr,awaitPromise:true,returnByValue:true}); if(r.result?.exceptionDetails) return {error:r.result.exceptionDetails.exception?.description||r.result.exceptionDetails.text}; return r.result?.result?.value;};
await send('Runtime.enable'); await send('Page.enable');
await send('Page.navigate',{url:APP+'/'}); await new Promise(r=>setTimeout(r,1200));
let title=await ev('document.title');
if(title==='登录影像工作台'){ await ev(`(()=>{document.getElementById('use-password').click();const f=document.getElementById('login-form');f.elements.name.value='demo';f.elements.password.value='demo1234';f.querySelector('button[type=submit]').click();return true;})()`); await new Promise(r=>setTimeout(r,3500)); }
// upload target
await ev(`(async()=>{ const c=document.createElement('canvas');c.width=512;c.height=512;const g=c.getContext('2d');g.fillStyle='#8899aa';g.fillRect(0,0,512,512);g.fillStyle='#e0c0a0';g.beginPath();g.ellipse(256,230,110,150,0,0,7);g.fill();g.fillStyle='#302010';g.beginPath();g.ellipse(216,200,16,10,0,0,7);g.ellipse(296,200,16,10,0,0,7);g.fill();g.beginPath();g.ellipse(256,290,40,12,0,0,7);g.fill(); const blob=await new Promise(r=>c.toBlob(r,'image/png')); const dt=new DataTransfer();dt.items.add(new File([blob],'test-target.png',{type:'image/png'})); const input=document.getElementById('target-file');input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true})); } )()`);
await new Promise(r=>setTimeout(r,2500));
// find overlay rect in viewport
const rect=await ev(`(()=>{const o=document.getElementById('overlay'); const r=o.getBoundingClientRect(); return {x:r.left,y:r.top,w:r.width,h:r.height};})()`);
console.log('overlay rect:', JSON.stringify(rect));
// drag from center-ish: ellipse around face centered (256,230) radius ~(110,150) in canvas coords scaled to rect
const sx = rect.x + rect.w*(256-110)/512, sy = rect.y + rect.h*(230-150)/512;
const ex = rect.x + rect.w*(256+110)/512, ey = rect.y + rect.h*(230+150)/512;
await send('Input.dispatchMouseEvent',{type:'mousePressed',x:sx,y:sy,button:'left',clickCount:1});
for(let i=1;i<=6;i++){ await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:sx+(ex-sx)*i/6,y:sy+(ey-sy)*i/6,button:'left',buttons:1}); await new Promise(r=>setTimeout(r,40)); }
await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:ex,y:ey,button:'left',clickCount:1});
await new Promise(r=>setTimeout(r,600));
console.log('status after drag:', await ev('document.getElementById("status")?.textContent'));
console.log('analyze-target disabled?', await ev('document.getElementById("analyze-target")?.disabled'));
// click analyze
await ev(`document.getElementById('analyze-target').click()`);
await new Promise(r=>setTimeout(r,2500));
console.log('status after analyze:', await ev('document.getElementById("status")?.textContent'));
console.log('target prompt value:', await ev(`(document.getElementById('prompt-target')||document.getElementById('target-prompt')||[...document.querySelectorAll('textarea')].map(x=>x.id+':'+x.value.slice(0,60)).join(' | '))`));
console.log('all textarea ids:', await ev(`JSON.stringify([...document.querySelectorAll('textarea')].map(x=>({id:x.id,len:x.value.length,head:x.value.slice(0,50)})))`));
console.log('errors:', JSON.stringify(logs.slice(0,12)));
ws.close(); process.exit(0);