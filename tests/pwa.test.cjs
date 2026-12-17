'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
test('manifest is scoped to GitHub Pages repository and all branded PNG icons match declared dimensions',()=>{
 const m=JSON.parse(read('manifest.webmanifest'));
 assert.equal(m.start_url,'./');assert.equal(m.scope,'./');assert.equal(m.display,'standalone');
 assert.equal(m.name,'AntiGaspi Chile');
 for(const i of m.icons){const png=fs.readFileSync(path.join(root,i.src));const [w,h]=i.sizes.split('x').map(Number);assert.equal(png.readUInt32BE(16),w);assert.equal(png.readUInt32BE(20),h);}
 assert.ok(m.icons.some(i=>i.sizes==='192x192'&&i.purpose==='any'));
 assert.ok(m.icons.some(i=>i.sizes==='512x512'&&i.purpose==='any'));
 assert.ok(m.icons.some(i=>i.purpose==='maskable'));
 const html=read('index.html');assert.match(html,/manifest-src 'self'; worker-src 'self'/);assert.match(html,/rel="apple-touch-icon"/);
});
test('service worker handles only clean GET app navigation and offline stylesheet, never payment or private requests',async()=>{
 const handlers={},adds=[],deletes=[],fetches=[],matches=[];
 const scope='https://example.invalid/AntiGaspi-/';
 const world={URL,Response,self:{registration:{scope},clients:{claim:async()=>{}},addEventListener:(name,fn)=>handlers[name]=fn},caches:{
  open:async()=>({addAll:async urls=>adds.push(...urls),match:async k=>{matches.push(k);return 'offline';}}),keys:async()=>['antigaspi-offline-v0','unrelated'],delete:async k=>deletes.push(k),match:async k=>{matches.push(k);return 'offline';}
 },fetch:async req=>{fetches.push(req);throw Error('offline');}};
 vm.runInNewContext(read('service-worker.js'),world);
 let pending;handlers.install({waitUntil:p=>pending=p});await pending;
 assert.deepEqual(adds,[scope+'offline.html',scope+'assets/offline.css']);
 handlers.activate({waitUntil:p=>pending=p});await pending;assert.deepEqual(deletes,['antigaspi-offline-v0']);
 for(const req of [
 {url:scope+'payment-result.html?payment_id=x',mode:'navigate',method:'GET'},
 {url:scope+'?code=private',mode:'navigate',method:'GET'},
 {url:scope+'index.html',mode:'navigate',method:'POST'},
 {url:'https://webpay3gint.transbank.cl/webpayserver/initTransaction',mode:'navigate',method:'POST'},
 {url:'https://example.supabase.co/rest/v1/orders',mode:'cors',method:'GET'},
 {url:scope+'assets/app.js',mode:'cors',method:'GET'}
 ]){let called=false;handlers.fetch({request:req,respondWith:()=>called=true});assert.equal(called,false);}
 let response;handlers.fetch({request:{url:scope,mode:'navigate',method:'GET'},respondWith:p=>response=p});assert.equal(await response,'offline');
 assert.deepEqual(matches,[scope+'offline.html']);assert.equal(fetches.length,1);
});
test('offline document is static and cannot initiate reservations or payments',()=>{
 const html=read('offline.html');assert.match(html,/Sin conexión a Internet/);assert.doesNotMatch(html,/<script\b|<form\b|supabase\.co|transbank\.cl/i);
 assert.match(html,/href="\.\/"/);
});
