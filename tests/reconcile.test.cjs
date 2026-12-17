'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {stripTypeScriptTypes}=require('node:module');
const root=path.join(__dirname,'..');
const now=Date.parse('2026-12-17T12:50:00Z');
const testCommerce='597055555532', testUrl='https://webpay3gint.transbank.cl';
const fixture={id:'11111111-1111-4111-8111-111111111111',amount:3000,transaction_id:'fake-test-token',
 buy_order:'AGTEST-demo',session_id:'fake-session',created_at:'2026-12-15T12:00:00Z',review_required:true};
const result={buy_order:fixture.buy_order,session_id:fixture.session_id,amount:3000,status:'INITIALIZED',response_code:-2};
const policyPromise=import('../supabase/functions/webpay-reconcile/policy.mjs');
const decision=async (payment=fixture,data=result,t=now,code=testCommerce,url=testUrl)=>
 (await policyPromise).decidePayment(payment,data,t,code,url);

test('old, matched INITIALIZED TEST payment qualifies for local closure',async()=>{
 assert.equal(await decision(),'close_abandoned_test');
 assert.equal(await decision(fixture,{...result,response_code:undefined}),'close_abandoned_test');
});
test('recent, unreviewed, unmarked or malformed TEST payments remain pending',async()=>{
 for(const patch of [{created_at:new Date(now-1000).toISOString()},{review_required:false},{review_required:null},{created_at:'invalid'},{created_at:null}]){
  assert.equal(await decision({...fixture,...patch}),'pending');
 }
 assert.equal(await decision({...fixture,buy_order:'REAL-order'},{...result,buy_order:'REAL-order'}),'pending');
 assert.equal(await decision(fixture,{...result,response_code:-9}),'pending');
 assert.equal(await decision(fixture,{...result,status:'UNKNOWN'}),'pending');
 assert.equal(await decision(fixture,{...result,status:'INITIALIZED',response_code:0}),'pending');
});
test('exact 24-hour threshold and no use of production endpoint',async()=>{
 assert.equal(await decision({...fixture,created_at:new Date(now-24*60*60*1000+1).toISOString()}),'pending');
 assert.equal(await decision({...fixture,created_at:new Date(now-24*60*60*1000).toISOString()}),'close_abandoned_test');
 assert.equal(await decision(fixture,result,now,testCommerce,'https://webpay3g.transbank.cl'),'invalid_config');
 assert.equal(await decision(fixture,result,now,'wrong-code',testUrl),'invalid_config');
});
test('mismatched provider references or malformed amounts never trigger closure',async()=>{
 for(const patch of [{buy_order:'different'},{session_id:'different'},{amount:100},{amount:'3000'}]){
  assert.equal(await decision(fixture,{...result,...patch}),'invalid_reference');
 }
 assert.equal(await decision({...fixture,transaction_id:null}),'invalid_reference');
 assert.equal(await decision(fixture,null),'invalid_reference');
});
test('official provider approvals and failures retain precedence',async()=>{
 assert.equal(await decision(fixture,{...result,status:'AUTHORIZED',response_code:0}),'approve');
 assert.equal(await decision(fixture,{...result,status:'FAILED',response_code:-1}),'reject');
 assert.equal(await decision(fixture,{...result,status:'AUTHORIZED',response_code:-2}),'pending');
});
test('RPC is called once with matched TEST references, absent code is explicit null',async()=>{
 const p=await policyPromise, calls=[];
 const admin={rpc:async(name,args)=>{calls.push({name,args});return {data:'closed',error:null};}};
 assert.equal(await p.closeAbandonedTest(admin,fixture,{...result,response_code:undefined},now,testCommerce,testUrl),'closed');
 assert.equal(calls.length,1);
 assert.equal(calls[0].name,'close_abandoned_test_payment');
 assert.equal(calls[0].args.p_response_code,null);
 assert.equal(calls[0].args.p_provider_status,'INITIALIZED');
 assert.equal(calls[0].args.p_amount,3000);
 assert.equal(await p.closeAbandonedTest(admin,fixture,result,now,testCommerce,'https://webpay3g.transbank.cl'),'not_eligible');
 assert.equal(calls.length,1);
});
test('closure RPC errors fail closed and no fallback update is attempted',async()=>{
 const p=await policyPromise;
 const admin={rpc:async()=>({error:{message:'not available'}})};
 await assert.rejects(p.closeAbandonedTest(admin,fixture,result,now,testCommerce,testUrl),/TEST_CLOSURE_RPC_ERROR/);
});
async function handlerWith(data,{payment=fixture,commerceCode=testCommerce,baseUrl=testUrl,rpcResult='closed',secret='fake-secret',httpStatus=200}={}){
 const policy=await policyPromise;let handler;
 const calls=[], fetches=[], logs=[];
 const admin={
  from(){
   const q={selected:null,opts:null,select(s,o){q.selected=s;q.opts=o;return q;},
    update(){return q;},eq(){return q;},not(){return q;},lte(){return q;},order(){return q;},limit(){return q;},in(){return q;},
    then(resolve){resolve(q.opts?.head?{count:0,error:null}:q.selected?{data:[payment],error:null}:{error:null});}};
   return q;
  },
  async rpc(name,args){calls.push({name,args});return {data:name==='close_abandoned_test_payment'?rpcResult:name==='confirm_payment'?'fake-confirmed-id':true,error:null};}
 };
 class FakeDate extends Date {static now(){return now;}}
 const context=vm.createContext({
  Deno:{serve(fn){handler=fn;},env:{get:k=>({WEBPAY_RECONCILE_SECRET:'fake-secret',SUPABASE_URL:'https://dummy.invalid',SUPABASE_SERVICE_ROLE_KEY:'fake-test-service-key',WEBPAY_COMMERCE_CODE:commerceCode,WEBPAY_API_KEY:'fake-test-key',WEBPAY_BASE_URL:baseUrl})[k]}},
  createClient:()=>admin,...policy,Date:FakeDate,Response,AbortSignal,
  fetch:async(url,opts)=>{fetches.push({url,method:opts.method});return new Response(JSON.stringify(data),{status:httpStatus});},
  console:{log(...v){logs.push(v);}}
 });
 const input=fs.readFileSync(path.join(root,'supabase/functions/webpay-reconcile/index.ts'),'utf8').replace(/^import .*;\s*$/gm,'');
 vm.runInContext(stripTypeScriptTypes(input),context);
 const response=await handler(new Request('https://dummy.invalid',{method:'POST',headers:{'x-reconcile-secret':secret}}));
 return {status:response.status,body:await response.json(),calls,fetches,logs};
}
test('mocked Edge handler closes only abandoned TEST payment and counts it separately',async()=>{
 const v=await handlerWith(result);
 assert.equal(v.status,200);assert.equal(v.body.abandoned_test_closed,1);
 assert.equal(v.body.rejected,0);assert.equal(v.body.approved,0);assert.equal(v.body.errors,0);
 assert.equal(v.calls.length,1);assert.equal(v.calls[0].name,'close_abandoned_test_payment');
 assert.equal(v.fetches[0].method,'GET');
});
test('mocked handler does not close a recent or mismatched payment',async()=>{
 let v=await handlerWith(result,{payment:{...fixture,created_at:new Date(now-10*60*1000).toISOString()}});
 assert.equal(v.body.pending,1);assert.equal(v.calls.length,0);
 v=await handlerWith({...result,amount:1});assert.equal(v.body.errors,1);assert.equal(v.calls.length,0);
 v=await handlerWith(result,{httpStatus:503});assert.equal(v.body.errors,1);assert.equal(v.calls.length,0);
});
test('mocked handler preserves confirm/reject and rejects wrong secret/production config',async()=>{
 let v=await handlerWith({...result,status:'AUTHORIZED',response_code:0});
 assert.equal(v.calls[0].name,'confirm_payment');assert.equal(v.body.approved,1);
 v=await handlerWith({...result,status:'FAILED',response_code:-1});
 assert.equal(v.calls[0].name,'reject_payment');assert.equal(v.body.rejected,1);
 v=await handlerWith(result,{secret:'wrong'});assert.equal(v.status,401);assert.equal(v.fetches.length,0);assert.equal(v.calls.length,0);
 v=await handlerWith(result,{baseUrl:'https://webpay3g.transbank.cl'});assert.equal(v.status,500);assert.equal(v.fetches.length,0);assert.equal(v.calls.length,0);
});
test('mocked duplicate closure is skipped without another successful closure count',async()=>{
 const v=await handlerWith(result,{rpcResult:'already_closed'});
 assert.equal(v.body.abandoned_test_closed,0);assert.equal(v.body.skipped,1);
});
