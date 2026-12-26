const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const app=fs.readFileSync('assets/app.js','utf8');
const enterprise=fs.readFileSync('assets/enterprise.js','utf8');
const sql=fs.readFileSync('supabase/migrations-drafts/business-verification-test.sql','utf8');
const start=app.indexOf('async function verificationMime('),end=app.indexOf('function addBusinessVerification(',start);
const mime=vm.runInNewContext('const VERIFY_MAX=2097152; class UserError extends Error {}\n'+app.slice(start,end)+'\nverificationMime',{Uint8Array});
test('TEST verification accepts PDF/JPEG/PNG signatures and rejects unsupported or oversized documents',async()=>{
 assert.equal(await mime(new Blob(['%PDF-1.4'])),'application/pdf');
 assert.equal(await mime(new Blob([Uint8Array.from([255,216,255,0,0])])),'image/jpeg');
 assert.equal(await mime(new Blob([Uint8Array.from([137,80,78,71,13,10,26,10])])),'image/png');
 await assert.rejects(mime(new Blob(['<html>'])));
 await assert.rejects(mime(new Blob([new Uint8Array(2097153)])));
 await assert.rejects(mime(null));
});
test('verification interface uses authenticated downloads and immutable uploads, no signed/public links',()=>{
 assert.match(app,/bucket\.upload\(d\.id\+'\/'\+slot,file,\{contentType:mime,upsert:false/);
 assert.match(enterprise,/db\.storage\.from\(DOC_BUCKET\)\.download\(d\.id\+'\/'\+slot\)/);
 assert.doesNotMatch(enterprise,/createSignedUrl|getPublicUrl/);
 assert.match(enterprise,/check\.checked/);
});
test('migration keeps the bucket private, enables RLS, and requires approved dossier for activation',()=>{
 assert.match(sql,/business-verification-test','business-verification-test',false,2097152/);
 assert.match(sql,/business_verifications_test enable row level security/);
 assert.match(sql,/for insert to authenticated with check/);
 assert.match(sql,/create trigger business_requires_verification_test/);
 assert.match(sql,/d\.status='approved'/);
 assert.doesNotMatch(sql,/create policy[^;]+for (update|delete)/i);
});
