import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {shortcutDay,playerCache} from '../settings.js';
import {shareFile} from '../exports.js';

test('atalhos respeitam a virada de ano e o horário de Brasília',()=>{
  const {shortcuts}=JSON.parse(readFileSync(new URL('../app.webmanifest',import.meta.url)));
  const hashes=shortcuts.map(s=>new URL(s.url,'https://example.org/sentinela/').hash);
  assert.deepEqual(hashes,['#hoje','#ontem']);
  assert.deepEqual(hashes.map(h=>shortcutDay(h,Date.parse('2027-01-01T02:59Z'))),['2026-12-31','2026-12-30']);
  assert.equal(shortcutDay('#ontem',Date.parse('2027-01-01T03:00Z')),'2026-12-31');
});

test('compartilhamento só envia o arquivo depois de uma ação explícita',async()=>{
  for(const [name,type] of [['foto.png','image/png'],['trecho.mkv','video/x-matroska']]){
    let payload;
    const api={canShare:({files})=>files[0].type===type,share:data=>payload=data};
    const send=shareFile(api,new Blob(['fixture']),name);
    assert.equal(payload,undefined);
    await send();
    assert.deepEqual(Object.keys(payload),['files']);
    assert.equal(payload.files.length,1);
    assert.equal(payload.files[0].name,name);
    assert.equal(await payload.files[0].text(),'fixture');
    for(const canShare of [undefined,()=>false,()=>{throw Error()}])
      assert.equal(shareFile({...api,canShare},new Blob(),name),null);
  }
});

test('limpeza mantém ícones, página offline e recursos de outro projeto',async()=>{
  const scope='https://example.org/sentinela/';
  const files=new Set(['libmedia/hevc.wasm','player.js?v=240','site.css','beiral/any-192.png','sem-conexao.html','../other/test.js'].map(path=>new Request(new URL(path,scope))));
  const cache={keys:()=>[...files],match:()=>new Response('123'),delete:key=>files.delete(key)};
  const name=readFileSync(new URL('../sw.js',import.meta.url),'utf8').match(/const cacheName='([^']+)'/)[1];
  const storage={keys:()=>[name],open:key=>{assert.equal(key,name);return cache}};
  assert.equal(await playerCache(storage,scope),9);
  await playerCache(storage,scope,true);
  assert.deepEqual([...files].map(f=>new URL(f.url).pathname),['/sentinela/beiral/any-192.png','/sentinela/sem-conexao.html','/other/test.js']);
});
