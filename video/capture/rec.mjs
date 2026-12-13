// Records a real Chrome session (CDP screencast) while a script drives it, then encodes a 30 fps mp4.
// usage: node capture/rec.mjs <scenario> public/clips/<scenario>.mp4   (W=1440 H=810 DPR=2 for the app pages)
import { spawn, execFileSync } from 'node:child_process'; import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
const S=new URL('../.capture', import.meta.url).pathname; mkdirSync(S,{recursive:true});
const [name, out] = process.argv.slice(2);
const W=+(process.env.W||1920),H=+(process.env.H||1080),DPR=+(process.env.DPR||1);
const port=9100+Math.floor(Math.random()*90);
const ch=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--hide-scrollbars',`--force-device-scale-factor=${DPR}`,`--window-size=${W},${H}`,`--remote-debugging-port=${port}`,`--user-data-dir=${mkdtempSync(S+'/prof-')}`,'about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); let info; for(let i=0;i<60&&!info;i++){try{info=await(await fetch(`http://127.0.0.1:${port}/json/version`)).json()}catch{await sleep(200)}}
const ws=new WebSocket(info.webSocketDebuggerUrl); await new Promise(r=>ws.onopen=r); let id=0; const pend=new Map(); const evs=[];
ws.onmessage=m=>{const d=JSON.parse(m.data); if(d.id&&pend.has(d.id)){pend.get(d.id)(d);pend.delete(d.id)} else if(d.method) evs.forEach(f=>f(d));};
const send=(method,params={},sessionId)=>new Promise(r=>{const i=++id;pend.set(i,r);ws.send(JSON.stringify({id:i,method,params,sessionId}))});
const {result:{targetId}}=await send('Target.createTarget',{url:'about:blank'}); const {result:{sessionId:s}}=await send('Target.attachToTarget',{targetId,flatten:true});
await send('Page.enable',{},s); await send('Emulation.setDeviceMetricsOverride',{width:W,height:H,deviceScaleFactor:DPR,mobile:false},s);
// a visible cursor and a click ripple, since headless Chrome draws none
await send('Page.addScriptToEvaluateOnNewDocument',{source:`addEventListener('DOMContentLoaded',()=>{const c=document.createElement('div');c.id='__cur';c.innerHTML='<svg width="30" height="30" viewBox="0 0 24 24"><path d="M4 2.5l14.5 11.2-6.6.9 3.9 7.3-2.9 1.5-3.9-7.4-5 4.6z" fill="#1F2430" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';c.style.cssText='position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;transform:translate(-100px,-100px);transition:none';document.documentElement.appendChild(c);addEventListener('mousemove',e=>{c.style.transform='translate('+(e.clientX-5)+'px,'+(e.clientY-3)+'px)'},true);addEventListener('mousedown',e=>{const r=document.createElement('div');r.style.cssText='position:fixed;z-index:2147483646;pointer-events:none;left:'+(e.clientX-22)+'px;top:'+(e.clientY-22)+'px;width:44px;height:44px;border-radius:50%;background:rgba(47,124,240,.35);transform:scale(.3);transition:transform .45s ease-out,opacity .45s ease-out';document.documentElement.appendChild(r);requestAnimationFrame(()=>{r.style.transform='scale(1.4)';r.style.opacity='0'});setTimeout(()=>r.remove(),600)},true)})`},s);
const ev=async e=>{const r=(await send('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true},s)).result; if(r.exceptionDetails) throw new Error(e.slice(0,80)+' :: '+(r.exceptionDetails.exception?.description??r.exceptionDetails.text)); return r.result.value;};
const dir=S+'/frames-'+name; rmSync(dir,{recursive:true,force:true}); mkdirSync(dir,{recursive:true});
const frames=[]; let rec=false;
evs.push(async d=>{ if(d.method!=='Page.screencastFrame'||d.sessionId!==s) return; send('Page.screencastFrameAck',{sessionId:d.params.sessionId},s); if(!rec) return;
  const f=`${dir}/${String(frames.length).padStart(5,'0')}.jpg`; writeFileSync(f,Buffer.from(d.params.data,'base64')); frames.push([f,d.params.metadata.timestamp]); });
const api={ W,H, ev, sleep, send:(m,p)=>send(m,p,s),
  go: async url=>{ await send('Page.navigate',{url},s); },
  start: async()=>{ await send('Page.startScreencast',{format:'jpeg',quality:88,maxWidth:W*DPR,maxHeight:H*DPR,everyNthFrame:1},s); rec=true; },
  stop: async()=>{ rec=false; await send('Page.stopScreencast',{},s); },
  // smooth wheel: dy pixels over ms, like a trackpad
  // smooth wheel by real elapsed time: dy pixels spread evenly over ms
  wheel: async(dy,ms,x=W/2,y=H/2)=>{ const t0=Date.now(); let done=0; while(done<dy){ await sleep(16); const want=Math.min(dy,dy*(Date.now()-t0)/ms); const d=want-done; if(d>0){ await send('Input.dispatchMouseEvent',{type:'mouseWheel',x,y,deltaX:0,deltaY:d},s); done=want; } } },
  move: async(x,y,ms=400)=>{ const from=api._m||[W/2,H*0.6]; const t0=Date.now(); for(;;){ await sleep(16); const t=Math.min(1,(Date.now()-t0)/ms), e=t<.5?2*t*t:1-Math.pow(-2*t+2,2)/2; await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:from[0]+(x-from[0])*e,y:from[1]+(y-from[1])*e},s); if(t>=1) break; } api._m=[x,y]; },
  drag: async(x0,y0,x1,y1,ms=800)=>{ await api.move(x0,y0,300); await send('Input.dispatchMouseEvent',{type:'mousePressed',x:x0,y:y0,button:'left',clickCount:1},s); const t0=Date.now(); for(;;){ await sleep(16); const t=Math.min(1,(Date.now()-t0)/ms), e=t<.5?2*t*t:1-Math.pow(-2*t+2,2)/2; await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:x0+(x1-x0)*e,y:y0+(y1-y0)*e,button:'left',buttons:1},s); if(t>=1) break; } await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:x1,y:y1,button:'left',clickCount:1},s); api._m=[x1,y1]; },
  click: async(x,y)=>{ await api.move(x,y,350); await send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',clickCount:1},s); await sleep(60); await send('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',clickCount:1},s); },
  center: async sel=>ev(`(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`),
  clickSel: async sel=>{ const [x,y]=await api.center(sel); await api.click(x,y); },
  type: async(text,ms=70)=>{ for(const c of text){ await send('Input.insertText',{text:c},s); await sleep(ms);} },
};
const mod=await import(`./scenes.mjs?${Date.now()}`);
await mod[name](api);
await api.stop();
// constant 30 fps from the real frame timestamps
const t0=frames[0][1], dur=frames.at(-1)[1]-t0; const fps=30, n=Math.round(dur*fps); const list=[]; let j=0;
for(let k=0;k<=n;k++){ const t=t0+k/fps; while(j+1<frames.length&&frames[j+1][1]<=t) j++; list.push(`file '${frames[j][0]}'\nduration ${1/fps}`); }
writeFileSync(dir+'/list.txt',list.join('\n')+`\nfile '${frames.at(-1)[0]}'\n`);
execFileSync('ffmpeg',['-y','-loglevel','error','-f','concat','-safe','0','-i',dir+'/list.txt','-vf','fps=30,format=yuv420p','-c:v','libx264','-crf','16','-preset','medium',out]);
console.log(name, 'frames', frames.length, 'in', dur.toFixed(1)+'s', '=', (frames.length/dur).toFixed(1), 'fps captured ->', out);
ws.close(); ch.kill(); process.exit(0);
