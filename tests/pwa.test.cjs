'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
test('manifest is scoped to the public entry and all branded PNG icons match declared dimensions',()=>{
 const m=JSON.parse(read('manifest.webmanifest'));
 assert.equal(m.id,'/');assert.equal(m.start_url,'./index.html');assert.equal(m.scope,'./index.html');assert.equal(m.display,'standalone');
 assert.equal(m.name,'AntiGaspi Chile');
 for(const i of m.icons){const png=fs.readFileSync(path.join(root,i.src));const [w,h]=i.sizes.split('x').map(Number);assert.equal(png.readUInt32BE(16),w);assert.equal(png.readUInt32BE(20),h);}
 assert.ok(m.icons.some(i=>i.sizes==='192x192'&&i.purpose==='any'));
 assert.ok(m.icons.some(i=>i.sizes==='512x512'&&i.purpose==='any'));
 assert.ok(m.icons.some(i=>i.purpose==='maskable'));
 const html=read('index.html');assert.match(html,/manifest-src 'self'; worker-src 'self'/);assert.match(html,/rel="apple-touch-icon"/);
});
test('service worker handles only clean GET app navigation and offline stylesheet, never payment or private requests',async()=>{
 const handlers={},adds=[],deletes=[],fetches=[],matches=[];
 const rootURL='https://example.invalid/AntiGaspi-/';
 const scope=rootURL+'index.html';
 const world={URL,Response,self:{registration:{scope},clients:{claim:async()=>{}},addEventListener:(name,fn)=>handlers[name]=fn},caches:{
  open:async()=>({addAll:async urls=>adds.push(...urls),match:async k=>{matches.push(k);return 'offline';}}),keys:async()=>['antigaspi-offline-v0','unrelated'],delete:async k=>deletes.push(k),match:async k=>{matches.push(k);return 'offline';}
 },fetch:async req=>{fetches.push(req);throw Error('offline');}};
 vm.runInNewContext(read('service-worker.js'),world);
 let pending;handlers.install({waitUntil:p=>pending=p});await pending;
 assert.deepEqual(adds,[rootURL+'offline.html',rootURL+'assets/offline.css']);
 handlers.activate({waitUntil:p=>pending=p});await pending;assert.deepEqual(deletes,['antigaspi-offline-v0']);
 for(const req of [
 {url:rootURL+'payment-result.html?payment_id=x',mode:'navigate',method:'GET'},
 {url:rootURL+'?code=private',mode:'navigate',method:'GET'},
 {url:rootURL+'index.html',mode:'navigate',method:'POST'},
 {url:'https://webpay3gint.transbank.cl/webpayserver/initTransaction',mode:'navigate',method:'POST'},
 {url:'https://example.supabase.co/rest/v1/orders',mode:'cors',method:'GET'},
 {url:rootURL+'assets/app.js',mode:'cors',method:'GET'}
 ]){let called=false;handlers.fetch({request:req,respondWith:()=>called=true});assert.equal(called,false);}
 let response;handlers.fetch({request:{url:scope,mode:'navigate',method:'GET'},respondWith:p=>response=p});assert.equal(await response,'offline');
 assert.deepEqual(matches,[rootURL+'offline.html']);assert.equal(fetches.length,1);
});
test('offline document is static and cannot initiate reservations or payments',()=>{
 const html=read('offline.html');assert.match(html,/Sin conexión a Internet/);assert.doesNotMatch(html,/<script\b|<form\b|supabase\.co|transbank\.cl/i);
 assert.match(html,/href="\.\/index\.html"/);
});

test('public entry preserves legacy URLs including authentication query and fragment',()=>{
 const base='https://example.invalid/AntiGaspi-/';
 for(const src of [base,base+'?code=mock#access_token=mock',base+'index.html?code=mock']){
  const redirects=[];
  vm.runInNewContext(read('assets/public-entry.js'),{URL,window:{location:{href:src,replace:u=>redirects.push(u)}}});
  assert.deepEqual(redirects,src.includes('index.html')?[]:[src.replace(base,base+'index.html')]);
 }
});
test('public install migrates only its own legacy worker scope',async()=>{
 const base='https://example.invalid/AntiGaspi-/',scope=base+'index.html',script=base+'service-worker.js',events={},calls=[];
 const nodes=Object.fromEntries(['installPanel','installButton','installStatus'].map(id=>[id,{hidden:false,addEventListener(){}}]));
 const old={scope:base,active:{scriptURL:script},unregister:async()=>calls.push('unregister-public')};
 const navigator={serviceWorker:{register:async(s,o)=>{calls.push([s,o.scope]);return {active:{state:'activated'}};},getRegistration:async s=>{assert.equal(s,base);return old;}}};
 vm.runInNewContext(read('assets/install.js'),{URL,document:{getElementById:id=>nodes[id]},navigator,window:{isSecureContext:true,location:{href:scope},matchMedia:()=>({matches:false}),addEventListener:(n,f)=>events[n]=f}});
 await events.load();assert.deepEqual(calls,[[script,scope],'unregister-public']);
 calls.length=0;old.active.scriptURL=base+'other-worker.js';await events.load();assert.deepEqual(calls,[[script,scope]]);
});

test('legacy payment result stays on the same origin and links back to scoped public entry',()=>{
 const result=read('payment-result.html');
 assert.match(result,/href="\.\/index\.html"[^>]*>Volver a AntiGaspi/);
 assert.match(read('assets/app.js'),/location\.assign\('\.\/payment-result\.html\?payment_id='\+encodeURIComponent\(active\.id\)\)/);
 assert.match(result,/assets\/payment-result\.js/);
});

test('device notice click focuses only the scoped AntiGaspi public app, never untrusted payload URL',async()=>{
 const handlers={},opened=[],focused=[],scope='https://example.invalid/AntiGaspi-/index.html';
 const clients={matchAll:async()=>[{url:scope+'?secret=x',focus:async()=>focused.push('wrong')},{url:scope,focus:async()=>focused.push('public')}],openWindow:async url=>opened.push(url)};
 vm.runInNewContext(read('service-worker.js'),{URL,self:{registration:{scope},clients,addEventListener:(name,fn)=>handlers[name]=fn}});
 let pending,closed=0;
 handlers.notificationclick({notification:{tag:'other',close:()=>closed++,data:{url:'https://evil.invalid'}},waitUntil:p=>pending=p});
 assert.equal(closed,0);assert.equal(pending,undefined);
 handlers.notificationclick({notification:{tag:'antigaspi-device-test',close:()=>closed++,data:{url:'https://evil.invalid'}},waitUntil:p=>pending=p});await pending;
 assert.deepEqual(focused,['public']);assert.equal(closed,1);assert.deepEqual(opened,[]);
 clients.matchAll=async()=>[{url:'https://example.invalid/AntiGaspi-/enterprise/',focus:async()=>focused.push('enterprise')}];
 handlers.notificationclick({notification:{tag:'antigaspi-device-test',close:()=>closed++},waitUntil:p=>pending=p});await pending;
 assert.deepEqual(opened,[scope]);assert.deepEqual(focused,['public']);
});
