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
test('Beiral Luz mantém a identidade e os atalhos da instalação existente',()=>{
  const manifest=JSON.parse(read('app.webmanifest'));
  assert.equal(manifest.id,undefined);
  assert.deepEqual(manifest.related_applications,[{platform:'webapp',url:'./app.webmanifest'}]);
  assert.deepEqual(manifest.shortcuts.map(s=>s.url),['./gravacoes.html#hoje','./gravacoes.html#ontem']);
  for(const icon of [...manifest.icons,...manifest.shortcuts.flatMap(s=>s.icons)]){
    assert.match(icon.src,/^beiral\/(any|maskable)-(192|512)\.png$/);
    const bytes=readFileSync(new URL('../'+icon.src,import.meta.url));
    assert.equal(bytes.readUInt32BE(16)+'x'+bytes.readUInt32BE(20),icon.sizes);
  }
  for(const size of ['192x192','512x512']){
    const variants=manifest.icons.filter(i=>i.sizes===size);
    assert.deepEqual(variants.map(i=>i.purpose).sort(),['any','maskable']);
    assert.notEqual(variants[0].src,variants[1].src);
  }
});

test('pré-cache limitado a quatro recursos públicos',async()=>{
  const {handlers,assets}=worker();
  let pending;
  handlers.install({waitUntil:task=>pending=task});
  await pending;
  assert.deepEqual(assets,['beiral/any-192.png','beiral/any-512.png','beiral/NotoSans-Medium.ttf','sem-conexao.html'].map(x=>scope+x));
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
  for(const file of ['player.js?v=240&code=x','libmedia/outro.wasm','libmedia/avplayer.js?user=test','gravacoes.html','video.mp4']){
    assert.equal(respond(scope+file,{},'GET','cors'),undefined);
  }
  for(const headers of [{Authorization:'Bearer test'},{Range:'bytes=5-13'}])
    assert.equal(respond(scope+'player.js?v=240',headers,'GET','cors'),undefined);
  assert.equal(respond(scope+'patio.webp',{Authorization:'Bearer test'}),undefined);
  assert.equal(respond(scope+'beiral/any-192.png',{Range:'bytes=0-24'}),undefined);
  assert.equal(respond(scope+'gravacoes.html',{},'POST'),undefined);
  assert.equal(respond(scope+'gravacoes.html',{},'GET','cors'),undefined);
  assert.equal(await respond(scope+'gravacoes.html'),scope+'sem-conexao.html');
  assert.equal(await respond(scope+'gravacoes.html#ontem'),scope+'sem-conexao.html');
});

test('reutiliza componentes públicos e ignora redirecionamentos e HTML inesperado',async()=>{
  const files=new Map(),handlers={};
  const self={registration:{scope},addEventListener:(name,fn)=>{handlers[name]=fn}};
  const caches={open:async()=>({match:async req=>files.get(req.url)?.clone(),put:async(req,res)=>files.set(req.url,res)})};
  let calls=0;
  const fetch=async req=>{
    calls++;
    const res=new Response('test',{headers:{'Content-Type':req.url.endsWith('.wasm')?'text/html':'application/javascript; charset=utf-8'}});
    if(req.url.endsWith('media.js'))Object.defineProperty(res,'redirected',{value:true});
    return res;
  };
  runInNewContext(read('sw.js'),{self,URL,Request,caches,fetch});
  async function asset(file){
    let task,response;
    handlers.fetch({request:new Request(scope+file),waitUntil:p=>task=p,respondWith:p=>response=p});
    await task;
    assert.equal(await (await response).text(),'test');
  }
  await asset('player.js?v=240');
  await asset('player.js?v=240');
  assert.equal(calls,1);
  await asset('libmedia/hevc.wasm');
  await asset('media.js');
  assert.deepEqual([...files.keys()],[scope+'player.js?v=240']);
});

test('atualização remove somente versões antigas do cache do Sentinela',async()=>{
  const handlers={},removed=[];
  const self={registration:{scope},clients:{claim:async()=>{}},addEventListener:(name,fn)=>{handlers[name]=fn}};
  const current=read('sw.js').match(/const cacheName='([^']+)'/)[1];
  const caches={keys:async()=>['sentinela-web-2.6.0',current,'sentinela-web-outro','outro-site'],delete:async key=>removed.push(key)};
  runInNewContext(read('sw.js'),{self,URL,Request,caches});
  let task;
  handlers.activate({waitUntil:p=>task=p});
  await task;
  assert.deepEqual(removed,['sentinela-web-2.6.0']);
});
