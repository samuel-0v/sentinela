import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { createPlayer } from '../player.js';

// Simulate an MKV whose metadata loads normally, but whose decoder fails on Play.
test('Original mantém a posição e limita a recuperação a uma tentativa', async t => {
  const elements = new Map();
  const element = () => ({
    classList: { add(){}, remove(){} }, style: {},
    append(){}, remove(){}, setAttribute(){}, removeAttribute(){}, addEventListener(){}, replaceChildren(){}
  });
  const byId = id => {
    if (!elements.has(id)) elements.set(id,element());
    return elements.get(id);
  };
  const instances = [];
  let failSoftware = false, failAudio = false;
  class Decoder {
    constructor(options) { this.options=options; this.events={}; instances.push(this); }
    on(event,fn) { this.events[event]=fn; }
    async load(source) { this.source=source; }
    getDuration() { return 104000n; }
    getStreams() { return []; }
    resize(){}
    setVolume(){}
    setPlaybackRate(){}
    async play(options) {
      this.events.firstVideoRendered?.();
      this.track=options;
      this.plays=(this.plays||0)+1;
      if (options.audio && failAudio) throw new TypeError('audio failed');
      if (failAudio) return;
      if (this.options.enableHardware || failSoftware) {
        this.events.error();
        throw Error('decoder');
      }
    }
    async pause(){}
    async seek(t) { this.time=t; }
    async resume(){}
    async destroy(){this.destroyed=true}
  }
  globalThis.document = {
    getElementById:byId, createElement:element, addEventListener(){},
    head:{append:script=>script.onload()}
  };
  globalThis.window={AVPlayer:Decoder};
  globalThis.ResizeObserver=class { observe(){} };
  const source={loader(){return this}};
  const failures=[];
  const player=createPlayer({progress(){},notify(){},failure(e){failures.push(e.message);player.close()}});
  t.after(()=>{player.close();delete globalThis.window;delete globalThis.document;delete globalThis.ResizeObserver});
  for (failSoftware of [false,true]) {
    instances.length=0;
    await player.load(source,62,false);
    assert.equal(instances.length,1);
    await byId('toggle').onclick();
    await tick();
    assert.equal(instances.length,2);
    const [first,retry]=instances;
    assert.equal(retry.source,source);
    assert.equal(retry.track.audio,false);
    assert.equal(retry.options.enableWebCodecs,false);
    assert.equal(retry.options.checkUseMSE(),false);
    first.events.error(); // late callback from a discarded session
    assert.equal(player.active(),!failSoftware);
    if (!failSoftware) {
      assert.equal(retry.time,62000n);
      await byId('toggle').onclick();
      await byId('toggle').onclick();
      assert.equal(retry.plays,2);
    }
    assert.deepEqual(failures,failSoftware?['decode']:[]);
    player.close();
  }

  await t.test('reativa o vídeo na mesma posição se a trilha de áudio falhar',async()=>{
    instances.length=failures.length=0;
    failAudio=true;
    await player.load(source,42,true);
    assert.equal(instances[0].track.audio,false);
    byId('sound').onclick();
    await tick();
    assert.deepEqual(instances.map(p=>p.track.audio),[false,true,false]);
    assert.equal(instances[2].time,42000n);
    assert.equal(player.active(),true);
    assert.deepEqual(failures,[]);
  });

  await t.test('Ir inicia, retoma e respeita o último horário pedido',async()=>{
    player.close();
    await player.load(source,0,false);
    const decoder=instances.at(-1);
    await player.seek(32,true);
    assert.equal(player.active(),true);
    assert.equal(decoder.time,32000n);
    await byId('toggle').onclick();
    assert.equal(player.active(),false);
    await player.seek(71,true);
    assert.equal(player.active(),true);
    assert.equal(decoder.time,71000n);
    const calls=[];
    let finish;
    decoder.seek=async ms=>{
      calls.push(ms);
      if(calls.length===1)await new Promise(resolve=>{finish=resolve});
    };
    const first=player.seek(41,true);
    await player.seek(52,true);
    await player.seek(63,true);
    finish();
    await first;
    assert.deepEqual(calls,[41000n,63000n]);
    assert.equal(player.position(),63);
  });

  await t.test('primeira imagem fica pausada e o bloco já preparado é reutilizado',async()=>{
    player.close();
    const ctrl=new AbortController();
    const next={signal:ctrl.signal,loader(){return this}};
    await player.prepare(next);
    const prepared=instances.at(-1);
    assert.equal(prepared.track.audio,false);
    assert.equal(player.prepared(next),true);
    assert.equal(prepared.plays,1);
    await player.load(next,0,true);
    assert.equal(instances.at(-1),prepared);
    assert.equal(prepared.plays,2);
    assert.equal(player.active(),true);
    player.close();
    assert.equal(prepared.destroyed,true);
    await player.prepare(next);
    const pending=instances.at(-1);
    ctrl.abort();
    assert.equal(pending.destroyed,true);
    assert(!player.prepared(next));
  });
});
