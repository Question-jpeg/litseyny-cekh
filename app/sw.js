const cacheName='litseyny-cekh-1.1.0';
const files=['./index.html','./styles.css','./manifest.webmanifest','./src/main.js','./src/rules.js','./icons/icon-192.png','./icons/icon-512.png'];
self.addEventListener('install',event=>{
 event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(files)));
 self.skipWaiting();
});
self.addEventListener('activate',event=>{
 event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key!==cacheName).map(key=>caches.delete(key)))));
 self.clients.claim();
});
self.addEventListener('fetch',event=>{
 if(event.request.method!=='GET')return;
 const url=new URL(event.request.url);
 if(url.origin!==self.location.origin)return;
 event.respondWith((async()=>{
  try{
   const fresh=await fetch(event.request);
   const cache=await caches.open(cacheName);
   cache.put(event.request,fresh.clone());
   return fresh;
  }catch{
   const cached=await caches.match(event.request);
   if(cached)return cached;
   throw new Error('offline');
  }
 })());
});
