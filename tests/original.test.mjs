import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { createPlayer } from '../player.js';

// Simulate an MKV whose metadata loads normally, but whose decoder fails on Play.
test('Original mantém a posição e limita a recuperação a uma tentativa', async t => {
  const elements = new Map();
  const element = () => ({
    classList: { add(){}, remove(){} }, style: {},
    setAttribute(){}, removeAttribute(){}, addEventListener(){}, replaceChildren(){}
  });
  const byId = id => {
    if (!elements.has(id)) elements.set(id,element());
    return elements.get(id);
  };
  const instances = [];
  let failSoftware = false;
  class Decoder {
    constructor(options) { this.options=options; this.events={}; instances.push(this); }
    on(event,fn) { this.events[event]=fn; }
    async load(source) { this.source=source; }
    getDuration() { return 104000n; }
    getStreams() { return []; }
    resize(){}
    setVolume(){}
    setPlaybackRate(){}
    async play() {
      if (this.options.enableHardware || failSoftware) {
        this.events.error();
        throw Error('decoder');
      }
    }
    async seek(t) { this.time=t; }
    async resume(){}
    async destroy(){}
  }
  globalThis.document = {
    getElementById:byId, createElement:element, addEventListener(){},
    head:{append:script=>script.onload()}
  };
  globalThis.window={AVPlayer:Decoder};
  globalThis.ResizeObserver=class { observe(){} };
  const source={loader(){return this}};
  const failures=[];
  const player=createPlayer({progress(){},failure(e){failures.push(e.message);player.close()}});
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
    assert.equal(retry.options.enableWebCodecs,false);
    assert.equal(retry.options.checkUseMSE(),false);
    first.events.error(); // late callback from a discarded session
    assert.equal(player.active(),!failSoftware);
    if (!failSoftware) assert.equal(retry.time,62000n);
    assert.deepEqual(failures,failSoftware?['decode']:[]);
    player.close();
  }
});
