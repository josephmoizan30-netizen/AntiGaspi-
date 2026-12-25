'use strict';
// Online-only transactions. Cache ONLY the public, generic offline message.
const CACHE='antigaspi-offline-v1';
const OFFLINE=new URL('offline.html',self.registration.scope).href;
const CSS=new URL('assets/offline.css',self.registration.scope).href;
const ENTRY=new URL('./',self.registration.scope).href;
const INDEX=new URL('index.html',self.registration.scope).href;
self.addEventListener('install',event=>{
    event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll([OFFLINE,CSS])));
});
self.addEventListener('activate',event=>{
    event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('antigaspi-offline-')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));
});
// Only our generic device alerts use this notification tag; never open a URL from a payload.
self.addEventListener('notificationclick',event=>{
    if(event.notification.tag!=='antigaspi-device-test')return;
    event.notification.close();
    event.waitUntil((async()=>{
        const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
        const app=windows.find(client=>client.url===INDEX);
        if(app){await app.focus();return;}
        await self.clients.openWindow(INDEX);
    })());
});
self.addEventListener('fetch',event=>{
    const request=event.request;
    if(request.method!=='GET')return;
    // No handling for API, CDN, payment pages, query parameters, POSTs or auth callbacks.
    if(request.mode==='navigate'&&(request.url===ENTRY||request.url===INDEX)){
        event.respondWith(fetch(request).catch(async()=>await (await caches.open(CACHE)).match(OFFLINE)||Response.error()));
    }else if(request.url===CSS){
        event.respondWith(caches.open(CACHE).then(cache=>cache.match(CSS)).then(cached=>cached||fetch(request)));
    }
});
