import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const scope='https://example.org/sentinela/';
function worker(){
  const handlers={},assets=[];
  const self={registration:{scope},addEventListener:(name,fn)=>{handlers[name]=fn}};
  const cache={addAll:requests=>assets.push(...requests.map(r=>r.url)),match:url=>url};
  const caches={open:async()=>cache};
  runInNewContext(read('sw.js'),{self,URL,Request,caches,fetch:async()=>{throw Error('offline')}});
  return {handlers,assets};
}
test('inicia no player, dentro do subdiretório, com ícones comuns e adaptativo',()=>{
  const manifest=JSON.parse(read('app.webmanifest'));
  assert.equal(new URL(manifest.start_url,scope).href,scope+'gravacoes.html');
  assert.equal(new URL(manifest.scope,scope).href,scope);
  assert.equal(manifest.display,'standalone');
  for(const size of ['192x192','512x512'])assert(manifest.icons.some(i=>i.sizes===size&&i.purpose==='any'));
  assert(manifest.icons.some(i=>i.purpose==='maskable'));
});
test('cache limitado a quatro recursos públicos',async()=>{
  const {handlers,assets}=worker();
  let pending;
  handlers.install({waitUntil:task=>pending=task});
  await pending;
  assert.deepEqual(assets,['icon-192.png','icon-512.png','patio.webp','sem-conexao.html'].map(x=>scope+x));
});
test('sem interceptação de OAuth, Drive, URLs privadas e requisições parciais',async()=>{
  const {handlers}=worker();
  function respond(url,headers={},method='GET',mode='navigate'){
    let result;
    handlers.fetch({request:{url,method,mode,headers:new Headers(headers)},respondWith:r=>result=r});
    return result;
  }
  for(const url of ['https://accounts.google.com/gsi/client','https://www.googleapis.com/drive/v3/files',scope+'gravacoes.html?code=private',scope+'original.html',scope+'video.mkv',scope+'demonstracao.mp4'])
    assert.equal(respond(url),undefined);
  assert.equal(respond(scope+'patio.webp',{Authorization:'Bearer test'}),undefined);
  assert.equal(respond(scope+'icon-192.png',{Range:'bytes=0-24'}),undefined);
  assert.equal(respond(scope+'gravacoes.html',{},'POST'),undefined);
  assert.equal(respond(scope+'gravacoes.html',{},'GET','cors'),undefined);
  assert.equal(await respond(scope+'gravacoes.html'),scope+'sem-conexao.html');
});
