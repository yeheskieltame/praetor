const B='https://praetor-fi.vercel.app';
const nav=async(a,label)=>{ const [x,y]=await a.ev(`(()=>{const e=[...document.querySelectorAll('.links a')].find(e=>e.textContent===${JSON.stringify(label)});const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`); await a.click(x,y); };
// landing intro: hero builds, then the story scrolls
export async function hero(a){ await a.start(); await a.go(B+'/'); await a.sleep(4200); await a.move(1300,700,700); await a.wheel(5200,9000); await a.sleep(800); }
// problem: the two paintings and the zero-markets stat
export async function problem(a){ await a.go(B+'/'); await a.sleep(5000); await a.start(); await nav(a,'Problem'); await a.sleep(2200); await a.wheel(1500,5500); await a.sleep(1200); }
// markets: spin the ring, open coffee
export async function markets(a){ await a.go(B+'/'); await a.sleep(5000); await a.start(); await nav(a,'Markets'); await a.sleep(2000);
  await a.drag(1300,640,500,640,1300); await a.sleep(1400); await a.clickSel('.mk-card[data-k="gold"]'); await a.sleep(3200); await a.clickSel('.mkx-close'); await a.sleep(1300); }
// why cardano: arrive by the nav and let the four scenes play
export async function why(a){ await a.go(B+'/'); await a.sleep(5000); await a.start(); await nav(a,'Why Cardano'); await a.sleep(5200); await a.wheel(560,2600); await a.sleep(4200); }
// security: dots turn green, clock rings fill, auditors
export async function security(a){ await a.go(B+'/'); await a.sleep(5000); await a.start(); await nav(a,'Security'); await a.sleep(4200); await a.wheel(380,2200); await a.sleep(2500); }
// closing call to action (dark)
export async function cta(a){ await a.go(B+'/'); await a.sleep(5000); await a.start(); await a.ev(`scrollTo(0,document.documentElement.scrollHeight)`); await a.sleep(2500); await a.clickSel('#cta .cbtn'); await a.sleep(600); }
// trade: find gold, go short, push leverage
export async function trade(a){ await a.go(B+'/app'); await a.sleep(9000); await a.start(); await a.sleep(500);
  await a.clickSel('.mp-trigger'); await a.sleep(700); await a.type('gold',110); await a.sleep(700);
  await a.ev(`document.querySelector('.mp-list [role=option]')?.getAttribute('aria-selected')`); await a.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13}); await a.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13}); await a.sleep(1500);
  await a.clickSel('.side.short'); await a.sleep(900); await a.clickSel('.side.long'); await a.sleep(700);
  const [lx,ly]=await a.ev(`(()=>{const r=document.querySelector('#lev').getBoundingClientRect();return [r.x,r.y+r.height/2,r.width]})()`).then(v=>v);
  const w=await a.ev(`document.querySelector('#lev').getBoundingClientRect().width`);
  await a.drag(lx+w*0.22,ly,lx+w*0.95,ly,1400); await a.sleep(900); await a.move(lx+w*0.5,ly+260,700); await a.sleep(1600); }
// pool: the coffee trade story, step by step
export async function pool(a){ await a.go(B+'/app/pool'); await a.sleep(8000); await a.start(); const [x,y]=await a.ev(`(()=>{const e=document.querySelector('.fs-nav .btn.primary');e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`); await a.sleep(900);
  for(let i=0;i<5;i++){ await a.click(x,y); await a.sleep(1900); } }
// liquidate + AI agent
export async function liq(a){ await a.go(B+'/app/liquidate'); await a.sleep(9000); await a.start(); await a.sleep(600);
  const [x,y]=await a.center('.liq-list .btn-tip'); await a.move(x,y,900); await a.sleep(2200);
  await a.wheel(650,2200); await a.sleep(500); await a.clickSel('.copyable .btn'); await a.sleep(1800); }
