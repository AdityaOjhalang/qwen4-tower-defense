// shared UI helpers for hidden browser tests
import * as C from './cdp.js'; export const sleep=C.sleep;
export async function open(o={}){const s=await C.startServer(); const b=await C.browser(o); await b.goto(s.url); if(!o.menu&&!process.argv.some(a=>a.includes('t17'))) await enter(b,o.mobile); return {s,b,close:async()=>{await b.close(); s.stop();}};}
export const cell=(b,c,r)=>b.eval(`(()=>{const p=window.td.cellToClient(${c},${r});return{x:p.x,y:p.y}})()`);
export const st=(b,e)=>b.eval(`(()=>{const s=window.td.game.state;return ${e}})()`);
export async function until(b,expr,ms=20000){const t=Date.now(); while(Date.now()-t<ms){if(await b.eval(expr)) return true; await sleep(100);} return false;}
export async function noScroll(b){return b.eval(`document.documentElement.scrollHeight<=innerHeight+1&&document.documentElement.scrollWidth<=innerWidth+1`);}
export const press=async(b,sel,touch)=>{const r=await b.rect(sel); if(!r||!r.vis) throw new Error('not visible: '+sel); const hit=await b.eval(`(()=>{const e=document.elementFromPoint(${r.cx},${r.cy});return !!e&&(e===document.querySelector(${JSON.stringify(sel)})||document.querySelector(${JSON.stringify(sel)}).contains(e))})()`); if(!hit) throw new Error('covered or off screen: '+sel); return touch?b.tap(r.cx,r.cy):b.click(r.cx,r.cy);};
// free buildable cells next to the path, best first
export const spots=(b,n=8)=>b.eval(`(()=>{const g=window.td.game,G=g.grid;const out=[];const P=new Set();for(const s of G.spawns){let q=s;while(q){P.add(q.c+','+q.r);q=G.nextStep(q.c,q.r)}}for(let r=0;r<G.rows;r++)for(let c=0;c<G.cols;c++)if(!P.has(c+','+r)&&G.canPlace(c,r)){let k=0;for(let a=-2;a<=2;a++)for(let d=-2;d<=2;d++)if(P.has((c+a)+','+(r+d)))k++;out.push([k,c,r])}return out.sort((a,b)=>b[0]-a[0]).slice(0,${n}).map(x=>[x[1],x[2]])})()`);
// since task 17 the page opens with a menu: go on into the game / to the editor
export async function enter(b,touch){if(!(await b.rect('#menu'))?.vis) return; const r=await b.rect('#play'); touch?await b.tap(r.cx,r.cy):await b.click(r.cx,r.cy); await sleep(150);}
export async function toEditor(b,touch){if(!(await b.rect('#edit'))?.vis&&(await b.rect('#menu-btn'))?.vis){await press(b,'#menu-btn',touch); await sleep(150);} await press(b,'#edit',touch);}
