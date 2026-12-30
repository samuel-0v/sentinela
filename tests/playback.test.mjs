import { test } from 'node:test';
import assert from 'node:assert/strict';
import { screenAwake, neighbour, receive } from '../playback.js';
import { setImmediate as tick } from 'node:timers/promises';

test('tela ativa só enquanto o vídeo está visível, inclusive ao voltar à aba',async()=>{
  const doc=new EventTarget();
  const locks=[];
  const awake=screenAwake(doc,{async request(type){
    assert.equal(type,'screen');
    const lock=new EventTarget();
    lock.release=async()=>{lock.done=true;lock.dispatchEvent(new Event('release'))};
    locks.push(lock);
    return lock;
  }});
  await awake(true);
  await awake(true);
  assert.equal(locks.length,1);
  doc.hidden=true;
  doc.dispatchEvent(new Event('visibilitychange'));
  assert(locks[0].done);
  doc.hidden=false;
  doc.dispatchEvent(new Event('visibilitychange'));
  await tick();
  await awake(false);
  assert.equal(locks.length,2);
  assert(locks[1].done);
});

test('libera bloqueio tardio e tolera navegador sem permissão',async()=>{
  const doc=new EventTarget();
  let finish,released=false;
  const awake=screenAwake(doc,{request:()=>new Promise(resolve=>{finish=resolve})});
  const request=awake(true);
  await awake(false);
  finish({release:async()=>{released=true}});
  await request;
  assert(released);
  await screenAwake(doc,{request:async()=>{throw Error('denied')}})(true);
  await screenAwake(doc,undefined)(true);
});

test('prepara o vizinho correto sem atravessar lacunas nem ignorar economia de dados',()=>{
  const files=[0,1,2].map(i=>({size:33000000,clips:[{start:i*600000,end:(i+1)*600000}]}));
  const pick=(seconds,rate=1,network)=>neighbour(files,files[1],seconds,600,rate,network);
  assert.equal(pick(4).file,files[0]);
  assert.equal(pick(4).ahead,false);
  assert.equal(pick(300),undefined);
  assert.equal(pick(570),undefined);
  assert.equal(pick(570,4).file,files[2]);
  assert.equal(pick(599).ahead,true);
  assert.equal(pick(599,1,{saveData:true}),undefined);
  assert.equal(pick(599,1,{effectiveType:'2g'}),undefined);
  files[2].clips[0].start+=30000;
  assert.equal(pick(599),undefined);
});

test('progresso do arquivo completo usa os bytes de cada leitura',async()=>{
  const body=new ReadableStream({start(ctrl){
    ctrl.enqueue(new Uint8Array([1,2]));
    ctrl.enqueue(new Uint8Array([3]));
    ctrl.close();
  }});
  const reports=[];
  const result=await receive(new Response(body),3,(...v)=>reports.push(v));
  assert.deepEqual(reports,[[2,3],[3,3]]);
  assert.deepEqual([...new Uint8Array(await result.arrayBuffer())],[1,2,3]);
});
