// judge reference helpers
export function rnd(seed){let a=seed>>>0;return()=>{a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
export function bfs(tiles,blocked=new Set()){const R=tiles.length,C=tiles[0].length;const d=Array.from({length:R},()=>Array(C).fill(Infinity));const q=[];
 for(let r=0;r<R;r++)for(let c=0;c<C;c++)if(tiles[r][c]==='G'){d[r][c]=0;q.push([c,r]);}
 while(q.length){const[c,r]=q.shift();for(const[x,y]of[[1,0],[0,1],[-1,0],[0,-1]]){const a=c+x,b=r+y;if(a<0||b<0||a>=C||b>=R||d[b][a]<Infinity||'#~'.includes(tiles[b][a])||blocked.has(a+','+b))continue;d[b][a]=d[r][c]+1;q.push([a,b]);}}
 return d;}
export function randMap(f,C=8+Math.floor(f()*17),R=6+Math.floor(f()*11),dens=.2){for(;;){const g=Array.from({length:R},()=>Array.from({length:C},()=>{const x=f();return x<dens*.6?'#':x<dens?'~':x<dens+.15?'_':'.'}));
 const put=ch=>{for(;;){const c=Math.floor(f()*C),r=Math.floor(f()*R);if(!'SG'.includes(g[r][c])){g[r][c]=ch;return}}};put('G');const n=1+Math.floor(f()*4);for(let i=0;i<n;i++)put('S');
 const tiles=g.map(x=>x.join(''));const d=bfs(tiles);let ok=true;tiles.forEach((t,r)=>[...t].forEach((ch,c)=>{if(ch==='S'&&d[r][c]===Infinity)ok=false}));if(ok)return{name:'m',tiles};}}
export const json=o=>JSON.parse(JSON.stringify(o));
export const OPEN={name:'Open',tiles:['............','............','............','S..........G','............','............','............']};
export const LANE={name:'Lane',tiles:['############','#..........#','S__________G','#..........#','############','############']};
export function cleanJson(v,path='state'){if(typeof v==='number'){if(!Number.isFinite(v))throw new Error(path+' is '+v);return}if(v===null||typeof v==='string'||typeof v==='boolean')return;if(Array.isArray(v)){v.forEach((x,i)=>cleanJson(x,path+'['+i+']'));return}if(typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null)){for(const k in v)cleanJson(v[k],path+'.'+k);return}throw new Error(path+' not JSON safe: '+typeof v)}
export function dummy(g,type,x,y,o={}){const e={id:g.state.nextId++,type,hp:1e6,maxHp:1e6,speed:0,x,y,c:x-.5,r:y-.5,nc:x-.5,nr:y-.5,p:0,slows:[],poisons:[],healIn:1e9,...o};g.state.enemies.push(e);return e}
export const mute=g=>g.state.towers.forEach(t=>t.cooldown=1e9);
export const canon=v=>JSON.stringify(v,(k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(q=>[q,x[q]])):x);
