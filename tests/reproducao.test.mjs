import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RangeSource } from '../media.js';
import { midnight, offsetAt, readClips, clock, shift } from '../timeline.js';

test('respeita lacunas e o deslocamento do MKV até o último minuto',()=>{
  const start=midnight('2026-01-01')+85800000;
  const clips=readClips({start,end:start+600000,description:JSON.stringify({version:2,clips:[
    {start:new Date(start),duration:60,offset:0},
    {start:new Date(start+300000),duration:300,offset:60}
  ]})});
  assert.equal(clips.length,2);
  assert.equal(clips.some(c=>c.start<=start+80000&&c.end>start+80000),false);
  assert.equal(clock(clips[1].start),'23:55:00');
  assert.equal(offsetAt(clips[1],start+306000),66);
  assert.equal(clock(clips[1].end),'00:00:00');
  assert.equal(shift('2025-12-31',1),'2026-01-01');
  assert.equal(readClips({start,end:start+60000,description:'invalid'})[0].estimated,true);
});

test('leituras simultâneas usam a mesma página, com limite de memória e cancelamento',async()=>{
  let calls=0;
  const ctrl=new AbortController();
  const source=new RangeSource(19,async(a,b)=>{
    calls++;
    return new Response(new Uint8Array(b-a+1),{status:206,headers:{'Content-Range':'bytes '+a+'-'+b+'/19'}});
  },ctrl.signal,2);
  await Promise.all([source.part(0),source.part(0)]);
  assert.equal(calls,1);
  for(let i=1;i<10;i++)await source.part(i);
  assert.equal(source.cache.size,8);
  assert.equal((await source.part(9)).length,1);
  ctrl.abort();
  await assert.rejects(source.part(9),{name:'AbortError'});
});
test('recusa arquivo inteiro sem confirmação e trechos inconsistentes',async()=>{
  for(const [status,body,headers,reason] of [
    [200,'ab',{},'no-range'],[206,'a',{},'short'],[206,'ab',{'Content-Range':'bytes 2-3/4'},'range'],[401,'',{},'401']
  ]){
    const source=new RangeSource(4,async()=>new Response(body,{status,headers}),new AbortController().signal,2);
    await assert.rejects(source.part(0),{message:reason});
    assert.equal(source.cache.size,0);
  }
});
