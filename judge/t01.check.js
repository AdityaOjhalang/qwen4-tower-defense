import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
const P='../src/';
const {Rng}=await import(P+'rng.js'); const {FixedClock}=await import(P+'clock.js');
const seq=(r,n=50)=>Array.from({length:n},()=>r.next());
test('same seed same sequence, other seeds differ',()=>{
  for(const s of [0,1,-1,-12345,2**31,2**32-1,999999]) assert.deepEqual(seq(new Rng(s)),seq(new Rng(s)));
  const firsts=new Set(); for(let s=-50;s<200;s++) firsts.add(seq(new Rng(s),3).join()); assert.equal(firsts.size,250);
});
test('range and spread',()=>{
  const r=new Rng(0); let sum=0; for(let i=0;i<50000;i++){const x=r.next(); assert.ok(x>=0&&x<1); sum+=x;} assert.ok(Math.abs(sum/50000-.5)<.01);
  const c=[0,0,0,0,0]; for(let i=0;i<50000;i++) c[new Rng(i).int(0,4)]++; for(const n of c) assert.ok(n>8500&&n<11500,'first draw across seeds '+c);
  const d={}; for(let i=0;i<30000;i++){const v=r.int(-2,3); assert.ok(Number.isInteger(v)); d[v]=(d[v]||0)+1;} assert.equal(Object.keys(d).length,6); for(const k in d) assert.ok(d[k]>4500&&d[k]<5500);
  assert.equal(r.int(7,7),7);
});
test('pick',()=>{const r=new Rng(5); const s=new Set(); for(let i=0;i<200;i++) s.add(r.pick(['a','b','c'])); assert.deepEqual([...s].sort(),['a','b','c']);});
test('state round trip through JSON',()=>{
  const r=new Rng(77); seq(r,1234); const st=JSON.parse(JSON.stringify(r.getState())); const a=seq(r,100); const q=new Rng(1); q.setState(st); assert.deepEqual(seq(q,100),a);
  const st2=r.getState(); const f=JSON.stringify(st2); r.next(); assert.equal(JSON.stringify(st2),f,'state must not be live');
});
test('clock total has no drift',()=>{
  for(const ms of [16.6667,1000/60,7,1000/144,33.3]){const c=new FixedClock({}); let t=0; const n=20000; for(let i=0;i<n;i++) t+=c.advance(ms); assert.ok(Math.abs(t-n*ms*60/1000)<=1.01,`${ms}: ${t}`);}
  const c=new FixedClock({maxTicks:1000}); assert.ok(Math.abs(c.advance(1000)-60)<=1);
});
test('clock cap, junk, pause, speed, alpha, reset',()=>{
  const c=new FixedClock({tickRate:60,maxTicks:30}); assert.equal(c.advance(60000),30); assert.ok(c.advance(1)<=1); assert.ok(c.advance(1)<=1);
  for(const v of [NaN,-5,Infinity,-Infinity,undefined]) assert.equal(c.advance(v),0);
  assert.ok(c.alpha>=0&&c.alpha<1); c.reset(); assert.equal(c.alpha,0);
  let t=0; for(let i=0;i<600;i++) t+=c.advance(1000/60,2); assert.ok(Math.abs(t-1200)<=1);
  c.reset(); for(let i=0;i<100;i++) assert.equal(c.advance(16,0),0); assert.ok(c.advance(1)<=1);
  const d=new FixedClock(); assert.ok(Math.abs(d.advance(100)-6)<=1);
  for(let i=0;i<500;i++){d.advance(3.7); assert.ok(d.alpha>=0&&d.alpha<1);}
});
test('no forbidden globals; package.json is module',()=>{
  for(const f of ['rng.js','clock.js']) assert.ok(!/Math\.random|Date\b|performance\./.test(fs.readFileSync(new URL(P+f,import.meta.url),'utf8').replace(/\/\/.*|\/\*[\s\S]*?\*\//g,'')));
  assert.equal(JSON.parse(fs.readFileSync(new URL('../package.json',import.meta.url))).type,'module');
});
