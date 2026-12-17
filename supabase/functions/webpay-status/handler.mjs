// TEST-only, authenticated status lookup. Never creates or commits a Webpay transaction.
// The caller receives no provider token, references, credentials or arbitrary provider payload.
const ORIGIN = 'https://josephmoizan30-netizen.github.io';
const BASE = 'https://webpay3gint.transbank.cl';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CORS = {
  'Access-Control-Allow-Origin': ORIGIN,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
};
function reply(status, outcome) {
  return new Response(JSON.stringify({mode:'TEST', outcome}), {
    status, headers:{...CORS,'Content-Type':'application/json'}
  });
}
export function validReferences(payment, data) {
  return typeof payment.buy_order === 'string' && /^AGTEST-[0-9a-f]{19}$/.test(payment.buy_order) &&
    typeof payment.session_id === 'string' && UUID.test(payment.session_id) &&
    typeof payment.transaction_id === 'string' && /^[a-zA-Z0-9_-]{1,256}$/.test(payment.transaction_id) &&
    Number.isSafeInteger(payment.amount) && payment.amount > 0 &&
    data?.buy_order === payment.buy_order && data.session_id === payment.session_id && data.amount === payment.amount;
}
export function providerDecision(payment,data) {
  if (!validReferences(payment,data)) return 'invalid';
  if (data.status === 'AUTHORIZED' && data.response_code === 0) return 'approve';
  if (data.status === 'FAILED' && Number.isInteger(data.response_code) && data.response_code !== 0) return 'reject';
  if (data.status === 'INITIALIZED' && (data.response_code === -2 || data.response_code == null)) return 'initialized';
  return 'pending';
}
export function createHandler({env,createClient,fetcher=fetch,clock=Date.now}) {
 return async req => {
  if(req.method==='OPTIONS') return new Response(null,{status:204,headers:CORS});
  if(req.method!=='POST') return reply(405,'unavailable');
  if(req.headers.get('Origin') && req.headers.get('Origin')!==ORIGIN) return reply(403,'unavailable');
  const bearer=req.headers.get('Authorization')?.match(/^Bearer ([^\s]+)$/i);
  if(!bearer) return reply(401,'unauthorized');
  try {
   const url=env('SUPABASE_URL'), key=env('SUPABASE_SERVICE_ROLE_KEY'), code=env('WEBPAY_COMMERCE_CODE'), apiKey=env('WEBPAY_API_KEY'), base=env('WEBPAY_BASE_URL');
   if(!url||!key||!apiKey||code!=='597055555532'||base!==BASE) return reply(503,'unavailable');
   const admin=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
   const {data:auth,error:authError}=await admin.auth.getUser(bearer[1]);
   if(authError||!auth?.user?.id||auth.user.is_anonymous===true) return reply(401,'unauthorized');
   let body;
   try { body=await req.json(); } catch { return reply(400,'invalid'); }
   const id=body?.payment_id;
   if(typeof id!=='string'||!UUID.test(id)) return reply(400,'invalid');
   const {data:payment,error:queryError}=await admin.from('payments')
    .select('id,order_id,amount,status,transaction_id,buy_order,session_id,updated_at,orders!inner(customer_id,total_amount,status)')
    .eq('id',id).eq('provider','webpay').eq('orders.customer_id',auth.user.id).maybeSingle();
   if(queryError) return reply(503,'unavailable');
   if(!payment||payment.orders?.customer_id!==auth.user.id) return reply(404,'not_found');
   if(payment.amount!==payment.orders.total_amount) return reply(409,'unavailable');
   // Existing approved/rejected/refunded records remain completely untouched.
   if(payment.status!=='pending') return reply(200,'local_final');
   if(payment.orders.status!=='pending'||!validReferences(payment,{buy_order:payment.buy_order,session_id:payment.session_id,amount:payment.amount})) return reply(200,'pending');
   // Durable per-payment throttle, conditional on the exact previously read version.
   // updated_at is set by the existing trigger; a concurrent status change cannot be overwritten.
   const cutoff=new Date(clock()-20000).toISOString();
   const {data:claim,error:claimError}=await admin.from('payments').update({updated_at:new Date(clock()).toISOString()})
      .eq('id',id).eq('order_id',payment.order_id).eq('status','pending')
      .eq('updated_at',payment.updated_at).lt('updated_at',cutoff).select('id').maybeSingle();
   if(claimError) return reply(503,'unavailable');
   if(!claim) return reply(200,'throttled');
   const response=await fetcher(BASE+'/rswebpaytransaction/api/webpay/v1.2/transactions/'+encodeURIComponent(payment.transaction_id),{
     method:'GET',redirect:'error',headers:{'Tbk-Api-Key-Id':code,'Tbk-Api-Key-Secret':apiKey,'Content-Type':'application/json'},signal:AbortSignal.timeout(8000)
   });
   if(!response.ok) return reply(503,'unavailable');
   const data=await response.json();
   const decision=providerDecision(payment,data);
   if(decision==='invalid') return reply(409,'unavailable');
   if(decision==='approve'){
     const {data:confirmed,error}=await admin.rpc('confirm_payment',{p_token:payment.transaction_id,p_buy_order:data.buy_order,p_session_id:data.session_id,p_amount:data.amount});
     if(error||confirmed!==payment.id) return reply(409,'unavailable');
     return reply(200,'confirmed');
   }
   if(decision==='reject'){
     const {data:rejected,error}=await admin.rpc('reject_payment',{p_payment_id:payment.id});
     if(error||rejected!==true) return reply(409,'unavailable');
     return reply(200,'rejected');
   }
   return reply(200,decision);
  } catch { return reply(503,'unavailable'); }
 };
}
