/* Browser-only fixture: no real Supabase requests, accounts, or payment tokens. */
(() => {
  const ids = { customer:'10000000-0000-4000-8000-000000000001', merchant:'10000000-0000-4000-8000-000000000002', business:'20000000-0000-4000-8000-000000000001', offer:'30000000-0000-4000-8000-000000000001', order:'40000000-0000-4000-8000-000000000001', payment:'50000000-0000-4000-8000-000000000001' };
  const now = Date.now();
  const state = { user:null, accounts:[], businesses:[{id:ids.business,owner_id:ids.merchant,name:'Panaderia ficticia',description:'TEST',address:'Calle ficticia',city:'Santiago',latitude:-33.45,longitude:-70.66,is_active:true}], offers:[{id:ids.offer,business_id:ids.business,title:'Pack ficticio',description:'Solo prueba',original_price:10000,sale_price:3000,quantity:5,is_active:true,created_at:new Date(now-3600000).toISOString(),pickup_start:new Date(now+3600000).toISOString(),pickup_end:new Date(now+7200000).toISOString()}], orders:[], payments:[], communication_campaigns_test:[], communication_inbox_test:[], pairing:null, calls:[] };
  const profiles = [{id:ids.customer,full_name:'Cliente TEST',role:'customer',email:'cliente@example.invalid'},{id:ids.merchant,full_name:'Comerciante TEST',role:'merchant',email:'comerciante@example.invalid'}];
  const result = (data,error=null) => ({data,error});
  const error = () => result(null,{message:'Mock operation denied'});
  let listener;
  function session(){return state.user?{user:state.user,access_token:'mock-session-token'}:null;}
  function signIn(profile){state.user={id:profile.id,email:profile.email};listener?.('SIGNED_IN',session());return result({session:session(),user:state.user});}
  function lookup(table){return table==='profiles'?profiles:state[table]||[];}
  function query(table){
    const filters=[];let op='select',payload,single=false,columns='';
    const q={select(c){columns=c;return q;},eq(k,v){filters.push(r=>r[k]===v);return q;},in(k,v){filters.push(r=>v.includes(r[k]));return q;},gt(k,v){filters.push(r=>r[k]>v);return q;},order(){return q;},limit(){return q;},abortSignal(){return q;},single(){single=true;return q;},maybeSingle(){single=true;return q;},insert(v){op='insert';payload=v;return q;},update(v){op='update';payload=v;return q;},
      then(resolve,reject){return Promise.resolve().then(()=>{
        state.calls.push({table,op});
        let rows=lookup(table);
        if(table==='communication_inbox_test'){if(op!=='select')return error();return result(rows.filter(r=>r.recipient_id===state.user?.id));}
        if(table==='communication_campaigns_test'){
          if(state.user?.id!==ids.merchant)return error();
          if(op==='insert'){if(rows.some(x=>x.id===payload.id))return error();rows.push({...payload,created_at:new Date().toISOString(),scheduled_at:payload.scheduled_local?new Date(payload.scheduled_local).toISOString():null,cancelled:false});return result(null);}
          if(op==='update'){const matches=rows.filter(r=>filters.every(f=>f(r))&&!r.cancelled&&Date.parse(r.scheduled_at)>Date.now());matches.forEach(r=>r.cancelled=true);return result(matches);}
          return result(rows.slice().reverse());
        }
        if(table==='offers')rows=rows.filter(r=>state.user?.id===ids.merchant||r.is_active&&r.quantity>0&&Date.parse(r.pickup_end)>Date.now()&&state.businesses.some(b=>b.id===r.business_id&&b.is_active));
        // Joined values consulted by the frontend are flattened for filtering.
        const decorate=r=>table==='offers'?{...r,businesses:state.businesses.find(b=>b.id===r.business_id),'businesses.is_active':state.businesses.find(b=>b.id===r.business_id)?.is_active}:table==='orders'?{...r,offers:state.offers.find(o=>o.id===r.offer_id)||null}:table==='payments'?{...r,orders:state.orders.find(o=>o.id===r.order_id),'orders.customer_id':state.orders.find(o=>o.id===r.order_id)?.customer_id}:r;
        if(op==='insert'){
          if(state.user?.id!==ids.merchant || !['businesses','offers'].includes(table))return error();
          if(table==='businesses'&&(payload.owner_id!==ids.merchant||payload.is_active!==false))return error();
          if(table==='offers'&&!state.businesses.some(b=>b.id===payload.business_id&&b.owner_id===ids.merchant&&b.is_active))return error();
          const id=crypto.randomUUID();const row={id,...payload};lookup(table).push(row);return result(single?row:null);
        }
        if(op==='update'){
          if(!['offers','businesses'].includes(table)||state.user?.id!==ids.merchant)return error();
          const matches=lookup(table).filter(r=>filters.every(f=>f(decorate(r)))&&(table==='businesses'?r.owner_id===ids.merchant:state.businesses.some(b=>b.id===r.business_id&&b.owner_id===ids.merchant)));
          matches.forEach(r=>Object.assign(r,payload));return result(single?matches[0]:matches);
        }
        if(table==='orders')rows=rows.filter(r=>state.user?.id===r.customer_id||state.user?.id===ids.merchant&&state.offers.some(o=>o.id===r.offer_id&&state.businesses.some(b=>b.id===o.business_id&&b.owner_id===ids.merchant)));
        if(table==='payments')rows=rows.filter(r=>state.orders.some(o=>o.id===r.order_id&&o.customer_id===state.user?.id));
        rows=rows.map(decorate).filter(r=>filters.every(f=>f(r)));
        return result(single?(rows[0]||null):rows);
      }).then(resolve,reject);}
    };return q;
  }
  const db={auth:{
    onAuthStateChange(fn){listener=fn;fn('INITIAL_SESSION',session());},
    async getUser(){return result({user:state.user});},async getSession(){return result({session:session()});},
    async signInWithPassword({email}){const p=profiles.find(x=>x.email===email);return p?signIn(p):error();},
    async signUp({email,options}){state.accounts.push({email,role:options.data.role,full_name:options.data.full_name});return result({session:null});},
    async signOut(){state.user=null;listener?.('SIGNED_OUT',null);return result(null);}
  },storage:{from(bucket){const files=state.photos||(state.photos={});return {async upload(path,blob){if(bucket!=='offer-photos-test'||state.user?.id!==ids.merchant||blob.type!=='image/jpeg'||blob.size>262144)return error();files[path]=blob.size;return result({path});},async remove(paths){if(state.user?.id!==ids.merchant)return error();paths.forEach(path=>delete files[path]);return result([]);},async createSignedUrl(path){return files[path]?result({signedUrl:'https://umubnryqnnsdifmhyjxu.supabase.co/storage/v1/object/sign/offer-photos-test/'+path+'?token=mock'}):error();}};}},from:query,async rpc(name,args){
    state.calls.push({rpc:name,args});
    if(name==='antigaspi_install_confirmation'&&state.user&&typeof args?.p_confirm==='boolean'){state.installConfirmed=args.p_confirm;return result(args.p_confirm);}
    if(name==='communication_pair_client_test'){if(state.user?.id!==ids.customer)return error();state.pairing='aaaaaaaa-1111-4222-8333-bbbbbbbbbbbb';return result(state.pairing);}
    if(name==='communication_deliver_client_test'){const c=state.communication_campaigns_test.find(x=>x.id===args.p_campaign);if(state.user?.id!==ids.merchant||!c||c.audience!=='customers'||c.scheduled_at||c.cancelled||c.test_delivered_at||args.p_code!==state.pairing)return error();c.test_delivered_at=new Date().toISOString();state.communication_inbox_test.push({campaign_id:c.id,recipient_id:ids.customer,title:c.title,body:c.body,delivered_at:c.test_delivered_at});state.pairing=null;return result(true);}
    if(name==='enterprise_admin_access')return result(state.user?.id===ids.merchant);
    if(name==='enterprise_admin_report'&&state.user?.id===ids.merchant)return result({mode:'TEST',started_at:new Date().toISOString(),totals:{gross:9000,commission:1350,merchant:7650,sales:1,refunds:0},entries:[],count:0,businesses:[],settlements:[]});
    if(name==='enterprise_admin_analytics'&&state.user?.id===ids.merchant)return result({mode:'TEST',accounts:{total:2,customers:1,merchants:1},registrations:{total:2,customers:1,merchants:1},installations:{total:1,customers:1,merchants:0,period:1},active_customers:1,businesses:{active:1,inactive:0},daily:[{day:'2026-12-21',customers:1,merchants:1}],cities:[{city:'Santiago',sales:1,gross:9000}]});
    if(state.user?.id!==ids.customer)return error();
    if(name==='reserve_offer'||name==='reserve_offer_with_unit'){
      const o=state.offers.find(x=>x.id===args.p_offer_id),n=args.p_quantity;
      const unit=name==='reserve_offer'?'pack':args.p_sale_unit;
      if(!o||!o.is_active||!Number.isInteger(n)||n<1||n>o.quantity||!['kg','unit','pack'].includes(unit)||unit!==(o.sale_unit||'pack'))return error();
      o.quantity-=n;const id=crypto.randomUUID();state.orders.push({id,offer_id:o.id,customer_id:ids.customer,quantity:n,sale_unit:unit,total_amount:n*o.sale_price,status:'pending',created_at:new Date().toISOString()});return result(id);
    }
    if(name==='cancel_order'){
      const o=state.orders.find(x=>x.id===args.p_order_id&&x.customer_id===ids.customer&&x.status==='pending');if(!o||state.payments.some(p=>p.order_id===o.id&&p.status!=='rejected'))return result(false);
      o.status='cancelled';state.offers.find(x=>x.id===o.offer_id).quantity+=o.quantity;return result(true);
    }
    return error();
  }};
  // Dedicated receipt fixture, initialized only for the exact simulated payment URL.
  if(location.pathname.endsWith('/payment-result.html')&&new URLSearchParams(location.search).get('payment_id')===ids.payment){
    state.user={id:ids.customer,email:'cliente@example.invalid'};
    state.orders.push({id:ids.order,offer_id:ids.offer,customer_id:ids.customer,quantity:1,total_amount:3000,status:'pending'});
    state.payments.push({id:ids.payment,order_id:ids.order,amount:3000,status:'pending'});
  }
  window.supabase={createClient:()=>db};
  window.__antigaspiFixture={state,ids};
})();
