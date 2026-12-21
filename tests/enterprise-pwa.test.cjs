'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
test('Enterprise has a distinct manifest identity, independent scope and valid AG PNG icons',()=>{
 const base='https://example.invalid/AntiGaspi-/';
 const publicManifest=JSON.parse(read('manifest.webmanifest'));
 const enterprise=JSON.parse(read('enterprise/manifest.webmanifest'));
 const start=new URL(enterprise.start_url,base+'enterprise/manifest.webmanifest');
 // Manifest ID resolves against start_url origin, rather than manifest directory.
 assert.notEqual(new URL(enterprise.id,start.origin).href,new URL(publicManifest.id,new URL(base).origin).href);
 assert.equal(new URL(enterprise.id,start.origin).href,start.href);
 assert.equal(new URL(enterprise.scope,base+'enterprise/manifest.webmanifest').href,start.href);
 assert.equal(enterprise.display,'standalone');
 for(const size of [192,512]){
  const i=enterprise.icons.find(i=>i.sizes===size+'x'+size&&i.purpose==='any');
  assert.ok(i);assert.equal(i.type,'image/png');
  const png=fs.readFileSync(path.join(root,'enterprise',i.src));
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.equal(png.readUInt32BE(16),size);assert.equal(png.readUInt32BE(20),size);
 }
 const html=read('enterprise/index.html');
 assert.match(html,/manifest-src 'self'/);assert.match(html,/worker-src 'self'/);
 assert.match(html,/rel="manifest" href="\.\/manifest\.webmanifest\?v=pwa-2"/);
 assert.match(html,/enterprise-install\.js\?v=pwa-2/);
});
test('Enterprise worker never caches or intercepts private requests and rejects offline navigation',async()=>{
 const handlers={},requests=[];
 const scope='https://example.invalid/AntiGaspi-/enterprise/';
 vm.runInNewContext(read('enterprise/service-worker.js'),{URL,Response,self:{registration:{scope},skipWaiting:async()=>{},clients:{claim:async()=>{}},addEventListener:(n,fn)=>handlers[n]=fn},fetch:async(req,opts)=>{requests.push([req,opts]);throw Error('offline');}});
 let pending;handlers.install({waitUntil:p=>pending=p});await pending;
 handlers.activate({waitUntil:p=>pending=p});await pending;
 for(const req of [
 {url:scope+'?code=private',method:'GET',mode:'navigate'},
 {url:scope,method:'POST',mode:'navigate'},
 {url:scope+'icon-192.png',method:'GET',mode:'cors'},
 {url:'https://example.supabase.co/rest/v1/rpc/enterprise_admin_report',method:'POST',mode:'cors'},
 {url:'https://example.invalid/AntiGaspi-/',method:'GET',mode:'navigate'}
 ]){let called=false;handlers.fetch({request:req,respondWith:()=>called=true});assert.equal(called,false);}
 let response;handlers.fetch({request:{url:scope,method:'GET',mode:'navigate'},respondWith:p=>response=p});
 const offline=await response;assert.equal(offline.status,503);assert.equal(offline.headers.get('Cache-Control'),'no-store');assert.equal(requests.length,1);assert.equal(requests[0][1].cache,'no-store');
});
