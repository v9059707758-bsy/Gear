const CACHE='gear-v19';
/* precache только ядро — быстро и надёжно; шрифты и иконки подтянутся по мере запросов */
const PRECACHE=['./','./index.html','./app.js','./manifest.webmanifest'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(PRECACHE)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('message',e=>{if(e.data==='SKIP_WAITING')self.skipWaiting()});
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  /* страница: всегда сеть при онлайн — чтобы версия обновлялась сразу; офлайн — из кэша */
  if(e.request.mode==='navigate'){
    e.respondWith(fetch(e.request).then(resp=>{
      if(resp&&resp.ok){const copy=resp.clone();caches.open(CACHE).then(c=>c.put(e.request,copy)).catch(()=>{})}
      return resp;
    }).catch(()=>caches.match(e.request).then(r=>r||caches.match('./index.html'))));
    return;
  }
  /* статика: сначала кэш, фоном обновляем (stale-while-revalidate) */
  e.respondWith(caches.match(e.request).then(r=>{
    const net=fetch(e.request).then(resp=>{
      if(resp&&resp.ok){const copy=resp.clone();caches.open(CACHE).then(c=>c.put(e.request,copy)).catch(()=>{})}
      return resp;
    }).catch(()=>null);
    return r||net;
  }));
});
