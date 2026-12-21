'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
test('Enterprise has private scoped manifest and no cached admin data',()=>{
 const m=JSON.parse(read('enterprise/manifest.webmanifest'));assert.equal(m.scope,'./');assert.equal(m.id,'/AntiGaspi-/enterprise/');assert.equal(m.start_url,'./');assert.equal(m.name,'AntiGaspi Enterprise');
 for(const icon of m.icons){const b=fs.readFileSync(path.join(__dirname,'../enterprise',icon.src));assert.equal(b.readUInt32BE(16),parseInt(icon.sizes));assert.equal(b.readUInt32BE(20),parseInt(icon.sizes));}
 assert.doesNotMatch(read('enterprise/service-worker.js'),/caches\.open|cache\.put/);assert.match(read('assets/enterprise.js'),/persistSession:false/);
});
test('Analytics has authorization, consent, no direct access or device identifier',()=>{
 const sql=read('supabase/migrations-drafts/test-account-install-analytics.sql');assert.match(sql,/primary key references public\.profiles/);assert.match(sql,/enable row level security/);assert.match(sql,/antigaspi_admin_private\.authorized\(\)/);assert.match(sql,/auth\.uid\(\)/);assert.match(sql,/on conflict\(user_id\) do nothing/);assert.doesNotMatch(sql,/update public\.payments|insert into public\.payments|device_id|fingerprint/i);
 const app=read('assets/app.js');assert.match(app,/accept\.addEventListener\('click',\(\)=>change\(true\)\)/);assert.match(app,/remove\.addEventListener\('click',\(\)=>change\(false\)\)/);
});
