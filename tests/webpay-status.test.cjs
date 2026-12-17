'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const P='dddddddd-dddd-4ddd-dddd-dddddddddddd', O='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa', U='bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb', V='cccccccc-cccc-4ccc-cccc-cccccccccccc';
const SESSION='eeeeeeee-eeee-4eee-eeee-eeeeeeeeeeee';
const PROVIDER={buy_order:'AGTEST-0123456789abcdef012',session_id:SESSION,amount:3000,status:'INITIALIZED',response_code:-2};
async function harness(overrides={}){
 const {createHandler}=await import('../supabase/functions/webpay-status/handler.mjs');
 const state={owner:U,payment:{id:P,order_id:O,amount:3000,status:'pending',buy_order:PROVIDER.buy_order,session_id:SESSION,transaction_id:'simulated-token',updated_at:'2026-12-17T00:00:00Z',orders:{customer_id:U,total_amount:3000,status:'pending'}},provider:{...PROVIDER},authUser:{id:U},claim:true,calls:[],...overrides};
 const env={SUPABASE_URL:'https://example.invalid',SUPABASE_SERVICE_ROLE_KEY:'server-key-only',WEBPAY_COMMERCE_CODE:'597055555532',WEBPAY_API_KEY:'test-secret-only',WEBPAY_BASE_URL:'https://webpay3gint.transbank.cl',...state.env};
 const db={
  auth:{async getUser(jwt){state.calls.push(['auth']);return {data:{user:state.authUser}};}},
  from(table){
    let update=false;const filters={};
    const q={select(){return q;},eq(k,v){filters[k]=v;return q;},lt(k,v){filters[k+'__lt']=v;return q;},update(v){update=true;return q;},
    async maybeSingle(){state.calls.push([update?'claim':'read',filters]);
      return {data:update?(state.claim?{id:P}:null):state.payment};}};
    return q;
  },
  async rpc(name,args){state.calls.push(['rpc',name,args]);return {data:name==='confirm_payment'?P:true};}
 };
 const handler=createHandler({env:k=>env[k],createClient:()=>db,clock:()=>Date.parse('2026-12-17T00:01:00Z'),fetcher:async(url,options)=>{state.calls.push(['provider',url,options.method]);return {ok:!state.providerError,json:async()=>state.provider};}});
 return {state,async run({authorization='Bearer simulated-user-jwt',id=P,origin='https://josephmoizan30-netizen.github.io'}={}){
  const headers={'Content-Type':'application/json','Origin':origin};if(authorization)headers.Authorization=authorization;
  const r=await handler(new Request('https://example.invalid/status',{method:'POST',headers,body:JSON.stringify({payment_id:id})}));
  const body=await r.json();assert.equal(body.mode,'TEST');assert.deepEqual(Object.keys(body).sort(),['mode','outcome']);return {status:r.status,outcome:body.outcome};
 }};
}
test('live status requires a verified user, valid ID and same-origin browser',async()=>{
 for(const [override,req,status] of [[{}, {authorization:null},401],[{authUser:null},{},401],[{}, {id:'bad'},400],[{}, {origin:'https://evil.invalid'},403]]){
   const h=await harness(override);assert.equal((await h.run(req)).status,status);
   assert.ok(!h.state.calls.some(c=>['read','claim','provider','rpc'].includes(c[0])));
 }
});
test('status lookup refuses wrong owner even if privileged client returned a row',async()=>{
 const h=await harness();h.state.payment.orders.customer_id=V;
 assert.deepEqual(await h.run(),{status:404,outcome:'not_found'});
 assert.deepEqual(h.state.calls[1][1],{id:P,provider:'webpay','orders.customer_id':U});
 assert.ok(!h.state.calls.some(c=>['claim','provider','rpc'].includes(c[0])));
});
test('approved payment is never modified or rechecked at provider',async()=>{
 const h=await harness();h.state.payment.status='approved';h.state.payment.orders.status='paid';
 assert.deepEqual(await h.run(),{status:200,outcome:'local_final'});
 assert.ok(!h.state.calls.some(c=>['claim','provider','rpc'].includes(c[0])));
});
test('only TEST environment; atomic rate limit protects duplicate provider lookups',async()=>{
 const h=await harness({env:{WEBPAY_BASE_URL:'https://webpay3g.transbank.cl'}});
 assert.equal((await h.run()).status,503);assert.equal(h.state.calls.length,0);
 const t=await harness({claim:false});assert.equal((await t.run()).outcome,'throttled');
 assert.ok(!t.state.calls.some(c=>c[0]==='provider'));
 const f=t.state.calls.find(c=>c[0]==='claim')[1];assert.equal(f.status,'pending');assert.equal(f.updated_at,t.state.payment.updated_at);assert.ok(f.updated_at__lt);
});
test('initialized provider response leaves payment pending and exposes no token',async()=>{
 const h=await harness();assert.equal((await h.run()).outcome,'initialized');
 const p=h.state.calls.find(c=>c[0]==='provider');assert.equal(p[2],'GET');assert.ok(!h.state.calls.some(c=>c[0]==='rpc'));
});
test('authorization requires exact provider references and response code zero',async()=>{
 const h=await harness({provider:{...PROVIDER,status:'AUTHORIZED',response_code:0}});
 assert.equal((await h.run()).outcome,'confirmed');assert.equal(h.state.calls.find(c=>c[0]==='rpc')[1],'confirm_payment');
 for(const provider of [{...PROVIDER,status:'AUTHORIZED',response_code:1},{...PROVIDER,status:'AUTHORIZED',response_code:0,amount:1},{...PROVIDER,status:'AUTHORIZED',response_code:0,session_id:V}]){
   const h=await harness({provider});await h.run();assert.ok(!h.state.calls.some(c=>c[0]==='rpc'));
 }
});
test('explicit FAILED is rejected; unknown or unavailable states do not close payment',async()=>{
 const h=await harness({provider:{...PROVIDER,status:'FAILED',response_code:-1}});
 assert.equal((await h.run()).outcome,'rejected');assert.deepEqual(h.state.calls.find(c=>c[0]==='rpc'),['rpc','reject_payment',{p_payment_id:P}]);
 for(const overrides of [{provider:{...PROVIDER,status:'REVERSED',response_code:0}},{providerError:true}]){
   const h=await harness(overrides);await h.run();assert.ok(!h.state.calls.some(c=>c[0]==='rpc'));
 }
});
