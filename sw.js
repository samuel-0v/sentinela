// Change this revision whenever the public app is released.
const cacheName='sentinela-web-2.6.0';
const here=file=>new URL(file,self.registration.scope).href;
const assets=['icon-192.png','icon-512.png','patio.webp','sem-conexao.html'].map(here);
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
  await Promise.all(keys.filter(k=>k.startsWith('sentinela-web-')&&k!==cacheName).map(k=>caches.delete(k)));
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const req=event.request;
  if(req.method!=='GET'||req.headers.has('Authorization')||req.headers.has('Range'))return;
  if(assets.includes(req.url)){
    event.respondWith(caches.open(cacheName).then(async cache=>(await cache.match(req))||fetch(req)));
  }else if(req.mode==='navigate'&&pages.includes(req.url)){
    // Network only for pages. Never persist a navigation response or a Drive request.
    event.respondWith(fetch(req).catch(async()=>{
      const cache=await caches.open(cacheName);
      return await cache.match(here('sem-conexao.html'))||Response.error();
    }));
  }
});
