import test from 'node:test'; import assert from 'node:assert/strict'; import {rnd,bfs,randMap} from './ref.js';
const {Grid,validateMap}=await import('../src/grid.js');
const M={name:'a',tiles:['S.......','.######.','........','.~~~~~~.','........','.......G']};
const clone=o=>JSON.parse(JSON.stringify(o));
test('validateMap accepts good, rejects bad with text',()=>{
  assert.deepEqual(validateMap(M),{ok:true}); const f=rnd(3); for(let i=0;i<200;i++){const m=randMap(f); assert.equal(validateMap(m).ok,true,JSON.stringify(m));}
  assert.equal(validateMap({name:'x'.repeat(24),tiles:M.tiles}).ok,true);
  const bad=[null,undefined,5,'x',[],{}, ()=>1,{name:'a'},{name:'a',tiles:null},{name:'a',tiles:'abc'},{name:'a',tiles:[]},{name:'a',tiles:[1,2,3,4,5,6]},{name:'a',tiles:[null,null,null,null,null,null]},
   {tiles:M.tiles},{name:'',tiles:M.tiles},{name:5,tiles:M.tiles},{name:'x'.repeat(25),tiles:M.tiles},
   {name:'a',tiles:M.tiles.slice(1)},{name:'a',tiles:M.tiles.slice(0,5)}, {name:'a',tiles:[...M.tiles.slice(0,5),'......G']},{name:'a',tiles:[...M.tiles.slice(0,5),'........']},
   {name:'a',tiles:[...M.tiles.slice(0,5),'G......G']},{name:'a',tiles:['........',...M.tiles.slice(1)]},{name:'a',tiles:['SSSSS...',...M.tiles.slice(1)]},{name:'a',tiles:['S......X',...M.tiles.slice(1)]},
   {name:'a',tiles:['S#......','########',...M.tiles.slice(2)]},{name:'a',tiles:Array(17).fill('........').map((x,i)=>i==0?'S.......':i==5?'G.......':x)},{name:'a',tiles:M.tiles.map(t=>t[0]+'.'.repeat(20)+t.slice(1))},
   {name:'a',tiles:M.tiles.map(t=>t.slice(0,7))},{name:'a',tiles:['S......😀',...M.tiles.slice(1)]},
   {name:'a',tiles:['S.#.....','##......',...M.tiles.slice(2,5),'.......G']}];
  for(const b of bad){let v; assert.doesNotThrow(()=>{v=validateMap(b)},JSON.stringify(b)); assert.equal(v.ok,false,JSON.stringify(b)); assert.equal(typeof v.error,'string'); assert.ok(v.error.length>2);}
  const evil=new Proxy({}, {get(){throw new Error('x')}}); assert.doesNotThrow(()=>assert.equal(validateMap(evil).ok,false));
});
test('fields and basics',()=>{
  const g=new Grid({name:'z',tiles:['..S.....','S.......','........','........','........','.S..G_#~']}); assert.deepEqual([g.cols,g.rows],[8,6]); assert.deepEqual(g.spawns.map(s=>[s.c,s.r]),[[2,0],[0,1],[1,5]]); assert.deepEqual([g.goal.c,g.goal.r],[4,5]);
  assert.equal(g.tile(5,5),'_'); assert.equal(g.tile(-1,0),null); assert.equal(g.tile(0,6),null); assert.equal(g.inBounds(7,5),true); assert.equal(g.inBounds(8,5),false);
  for(const [c,r,w,b] of [[5,5,true,false],[6,5,false,false],[7,5,false,false],[4,5,true,false],[1,5,true,false],[0,0,true,true],[-1,0,false,false],[0,99,false,false]]){assert.equal(g.isWalkable(c,r),w,c+','+r);assert.equal(g.isBuildable(c,r),b,c+','+r);}
  assert.equal(g.dist(6,5),Infinity); assert.equal(g.dist(-3,2),Infinity); assert.equal(g.nextStep(4,5),null); assert.equal(g.nextStep(6,5),null);
  for(const v of [[1.5,2],[NaN,0],[undefined,undefined]]) {assert.equal(g.canPlace(...v),false,'odd cell '+v);}
});
test('dist and nextStep match reference with random towers',()=>{
  const f=rnd(11); for(let k=0;k<120;k++){const m=randMap(f); const before=JSON.stringify(m); const g=new Grid(m); const bl=new Set();
    for(let i=0;i<25;i++){const c=Math.floor(f()*g.cols),r=Math.floor(f()*g.rows); const key=c+','+r; if(bl.has(key)){g.setTower(c,r,false);bl.delete(key);} else if(m.tiles[r][c]==='.'){g.setTower(c,r,true);bl.add(key);}
      const d=bfs(m.tiles,bl); for(let y=0;y<g.rows;y++)for(let x=0;x<g.cols;x++){assert.equal(g.dist(x,y),d[y][x]); const n=g.nextStep(x,y); let e=null; if(d[y][x]>0&&d[y][x]<Infinity) for(const[a,b]of[[1,0],[0,1],[-1,0],[0,-1]]) if(!e&&d[y+b]?.[x+a]===d[y][x]-1) e=[x+a,y+b]; assert.deepEqual(n&&[n.c,n.r],e);}}
    assert.equal(JSON.stringify(m),before,'map must not change');}
});
test('canPlace matches reference and leaves grid alone',()=>{
  const f=rnd(21); let no=0,yes=0; for(let k=0;k<150;k++){const m=randMap(f,8+Math.floor(f()*5),6+Math.floor(f()*4),.45); const g=new Grid(m); const bl=new Set(); const spawns=g.spawns;
    for(let i=0;i<30;i++){const c=Math.floor(f()*g.cols),r=Math.floor(f()*g.rows); const d0=bfs(m.tiles,bl); const walkers=[]; for(let j=0;j<3;j++){const a=Math.floor(f()*g.cols),b=Math.floor(f()*g.rows); if(d0[b][a]<Infinity) walkers.push({c:a,r:b});}
      const b2=new Set(bl).add(c+','+r); const d=bfs(m.tiles,b2); const exp=m.tiles[r][c]==='.'&&!bl.has(c+','+r)&&!walkers.some(w=>w.c===c&&w.r===r)&&[...spawns,...walkers].every(w=>d[w.r][w.c]<Infinity);
      const snap=[];for(let y=0;y<g.rows;y++)for(let x=0;x<g.cols;x++)snap.push(g.dist(x,y)); assert.equal(g.canPlace(c,r,walkers),exp); let q=0;for(let y=0;y<g.rows;y++)for(let x=0;x<g.cols;x++)assert.equal(g.dist(x,y),snap[q++]); if(m.tiles[r][c]==='.'&&!bl.has(c+','+r)) assert.equal(g.isBuildable(c,r),true);
      exp?yes++:no++; if(exp){g.setTower(c,r,true);bl.add(c+','+r);}}}
  assert.ok(yes>300&&no>300);
});
test('fast enough',()=>{const m={name:'b',tiles:Array.from({length:16},(_,r)=>r==0?'S'+'.'.repeat(23):r==15?'.'.repeat(23)+'G':'.'.repeat(24))}; const g=new Grid(m); const t=performance.now(); for(let i=0;i<2000;i++) g.canPlace(5,5,[{c:1,r:1}]); assert.ok(performance.now()-t<1500);});
