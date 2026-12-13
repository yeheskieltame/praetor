const B='https://praetor-fi.vercel.app';
const nav=async(a,label)=>{ const [x,y]=await a.ev(`(()=>{const e=[...document.querySelectorAll('.links a')].find(e=>e.textContent===${JSON.stringify(label)});const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`); await a.click(x,y); };
// landing intro: hero builds, then the story scrolls
export async function hero(a){ await a.start(); await a.go(B+'/'); await a.sleep(4200); await a.move(1300,700,700); await a.wheel(5200,9000); await a.sleep(800); }
// problem: the two paintings and the zero-markets stat
export async function problem(a){ await a.go(B+'/'); await a.sleep(5000); await a.start(); await nav(a,'Problem'); await a.sleep(2200); await a.wheel(1500,5500); await a.sleep(1200); }
// markets: spin the ring about one full turn (~133 px a card) so all ten pass, then open the food card nearest the middle (coffee first)
export async function markets(a){ await a.go(B+'/'); await a.sleep(5000); await a.start(); await nav(a,'Markets'); await a.sleep(2000);
  await a.drag(1720,640,390,640,1700); await a.sleep(1400); await a.clickSel(await a.ev(`(()=>{const mid=innerWidth/2, vis=['coffee','cocoa','wheat','cattle'].map(k=>[k,document.querySelector('.mk-card[data-k="'+k+'"]').getBoundingClientRect()]).filter(([k,r])=>document.querySelector('.mk-card[data-k="'+k+'"]').style.pointerEvents!=='none'&&r.left>80&&r.right<innerWidth-80&&r.width>40).sort((a,b)=>Math.abs(a[1].x+a[1].width/2-mid)-Math.abs(b[1].x+b[1].width/2-mid)); const k=(vis.find(v=>v[0]==='coffee')||vis[0]||['coffee'])[0]; return '.mk-card[data-k="'+k+'"]'})()`)); await a.sleep(3200); await a.clickSel('.mkx-close'); await a.sleep(1300); }
// why cardano: arrive by the nav and let the four scenes play
export async function why(a){ await a.go(B+'/'); await a.sleep(5000); await a.start(); await nav(a,'Why Cardano'); await a.sleep(5200); await a.wheel(560,2600); await a.sleep(4200); }
// security: dots turn green, clock rings fill, auditors
export async function security(a){ await a.go(B+'/'); await a.sleep(5000); await a.start(); await nav(a,'Security'); await a.sleep(4200); await a.wheel(380,2200); await a.sleep(2500); }
// closing call to action (dark)
export async function cta(a){ await a.go(B+'/'); await a.sleep(5000); await a.start(); await a.ev(`scrollTo(0,document.documentElement.scrollHeight)`); await a.sleep(2500); await a.clickSel('#cta .cbtn'); await a.sleep(600); }
// trade: open the full market list on wheat, run down the food group, pick coffee (after hours on weekends), push leverage
export async function trade(a){ await a.go(B+'/app?m=3979'); await a.sleep(9000); await a.start(); const t0=Date.now(), mark=m=>console.log('mark',m,((Date.now()-t0)/1000).toFixed(2)); await a.sleep(400);
  await a.clickSel('.mp-trigger'); mark('open'); await a.sleep(700);
  const row=id=>a.center('#mp-'+id);
  { const [x,y]=await row(3981); await a.move(x+120,y,400); } // show the whole list, then back to food
  await a.ev(`document.querySelector('.mp-list').scrollTo({top:9999,behavior:'smooth'})`); await a.sleep(1000); mark('bottom');
  await a.ev(`document.querySelector('.mp-list').scrollTo({top:0,behavior:'smooth'})`); await a.sleep(700); mark('top');
  for(const id of [3967,3979,3977,3981]){ const [x,y]=await row(id); await a.move(x,y,240); await a.sleep(90); }
  const [cx,cy]=await row(3967); await a.move(cx,cy,400); await a.sleep(150); await a.click(cx,cy); mark('coffee'); await a.sleep(700);
  const [lx,ly]=await a.ev(`(()=>{const r=document.querySelector('#lev').getBoundingClientRect();return [r.x,r.y+r.height/2]})()`);
  const w=await a.ev(`document.querySelector('#lev').getBoundingClientRect().width`);
  mark('drag'); await a.drag(lx+w*0.1,ly,lx+w*0.95,ly,1200); mark('dragged'); await a.sleep(700); await a.move(lx+w*0.5,ly+260,600); mark('summary'); await a.sleep(1800); }
// pool: the coffee trade story, step by step
export async function pool(a){ await a.go(B+'/app/pool'); await a.sleep(8000); await a.start(); const [x,y]=await a.ev(`(()=>{const e=document.querySelector('.fs-nav .btn.primary');e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`); await a.sleep(900);
  for(let i=0;i<5;i++){ await a.click(x,y); await a.sleep(1900); } }
// liquidate + AI agent
export async function liq(a){ await a.go(B+'/app/liquidate'); await a.sleep(9000); await a.start(); await a.sleep(600);
  const [x,y]=await a.center('.liq-list .btn-tip'); await a.move(x,y,900); await a.sleep(2200);
  await a.wheel(650,2200); await a.sleep(500); await a.clickSel('.copyable .btn'); await a.sleep(1800); }
