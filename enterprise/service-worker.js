'use strict';
// Independent administrative scope; never cache anything.
self.addEventListener('install',event=>{event.waitUntil(self.skipWaiting());});
self.addEventListener('activate',event=>{event.waitUntil(self.clients.claim());});
self.addEventListener('fetch',event=>{
 const req=event.request;
 if(req.method!=='GET'||req.mode!=='navigate')return;
 const scope=new URL(self.registration.scope);
 if(req.url!==scope.href&&req.url!==new URL('index.html',scope).href)return;
 event.respondWith(fetch(req,{cache:'no-store'}).catch(()=>new Response('AntiGaspi Enterprise TEST: necesitas conexión para iniciar sesión.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}})));
});
