// Change this revision whenever the public app is released.
const cacheName='sentinela-web-3.0.0';
const here=file=>new URL(file,self.registration.scope).href;
const assets=['beiral/any-192.png','beiral/any-512.png','beiral/NotoSans-Medium.ttf','sem-conexao.html'].map(here);
// Only exact public URLs. Large decoders are stored on first use.
const components=new Set([
  'beiral/tokens.css','site.css?v=300','timeline.css?v=300','pwa.js?v=300','theme.js?v=300','demo.js?v=300',
  'gravacoes.js?v=300','settings.js?v=280','exports.js?v=280','mobile.js?v=260','mobile.js?v=230',
  'calendar.js?v=220','timeline.js?v=220','player.js?v=240','media.js','playback.js',
  'trim-worker.js?v=251','matroska.js?v=251','libmedia/avplayer.js',
  'libmedia/aac.wasm','libmedia/hevc.wasm','libmedia/resample.wasm','libmedia/stretchpitch.wasm',
  ...[163,182,195,199,239,248,26,261,272,325,33,384,43,462,502,573,630,641,735,747,790,794,807,850,881,932,943,956,961,97,991].map(id=>'libmedia/'+id+'.avplayer.js')
].map(here));
const pages=['','index.html','gravacoes.html','privacidade.html'].map(here);
self.addEventListener('install',event=>event.waitUntil(
  caches.open(cacheName).then(cache=>cache.addAll(assets.map(url=>new Request(url,{cache:'reload'}))))
));
// Never force an update while a recording or export is open.
self.addEventListener('message',event=>{
  if(event.data==='apply-update' && event.source?.url.startsWith(self.registration.scope))
    event.waitUntil(self.skipWaiting());
});
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  const keys=await caches.keys();
  await Promise.all(keys.filter(k=>/^sentinela-web-\d+\.\d+\.\d+$/.test(k)&&k!==cacheName).map(k=>caches.delete(k)));
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const req=event.request;
  if(req.method!=='GET'||req.headers.has('Authorization')||req.headers.has('Range'))return;
  if(components.has(req.url)&&req.mode!=='navigate'){
    const cache=caches.open(cacheName).catch(()=>null);
    const result=cache.then(async store=>{
      const hit=await store?.match(req).catch(()=>null);
      if(hit)return {response:hit};
      const response=await fetch(req);
      const type=response.headers.get('Content-Type')||'';
      if(store&&response.status===200&&!response.redirected&&
         /^(application\/(wasm|javascript)|text\/(javascript|css))(;|$)/i.test(type)){
        return {response,saved:store.put(req,response.clone()).catch(()=>{})};
      }
      return {response};
    });
    event.waitUntil(result.then(r=>r.saved,()=>{}));
    event.respondWith(result.then(r=>r.response));
  }else if(assets.includes(req.url)){
    event.respondWith(caches.open(cacheName).then(async cache=>(await cache.match(req))||fetch(req)));
  }else if(req.mode==='navigate'&&pages.includes(req.url.split('#')[0])){
    // Network only for pages. Never persist a navigation response or a Drive request.
    event.respondWith(fetch(req).catch(async()=>{
      const cache=await caches.open(cacheName);
      return await cache.match(here('sem-conexao.html'))||Response.error();
    }));
  }
});
