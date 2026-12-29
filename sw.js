// Static allowlist only. OAuth, API, private video and navigation never enter Cache Storage.
const cacheName='sentinela-web-2.0.0';
const assets=['icon-192.png','icon-512.png','patio.webp'].map(x=>new URL(x,self.registration.scope).href);
self.addEventListener('install',event=>event.waitUntil(caches.open(cacheName).then(c=>c.addAll(assets))));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(
  keys.filter(k=>k.startsWith('sentinela-web-')&&k!==cacheName).map(k=>caches.delete(k))))));
self.addEventListener('fetch',event=>{
  const req=event.request;
  if(req.method==='GET'&&assets.includes(req.url)&&!req.headers.has('Authorization'))
    event.respondWith(caches.open(cacheName).then(async cache=>(await cache.match(req))||fetch(req)));
});
