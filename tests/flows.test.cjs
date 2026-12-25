'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const O='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',U='bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb',P='dddddddd-dddd-4ddd-dddd-dddddddddddd',V='cccccccc-cccc-4ccc-cccc-cccccccccccc';
const order={id:O,total_amount:3000,status:'pending'};
const response={success:true,mode:'TEST',order_id:O,payment_id:P,amount:3000,token:'mock-token',url:'https://webpay3gint.transbank.cl/webpayserver/initTransaction'};
function deferred(){let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};}
function harness(script='app'){
    const state={user:{id:U,email:'demo@example.invalid'},role:'customer',order:{...order},payments:[],paymentResult:{id:P,order_id:O,amount:3000,status:'approved',orders:{customer_id:U,total_amount:3000,status:'paid'}},response:{...response},requests:[],queries:[],forms:[],rpc:[],callback:null};
    class El{
        constructor(tag='div'){this.tagName=tag;this.children=[];this.value='';this.hidden=false;this.disabled=false;this._text='';this.events={};this.dataset={};this.classList={add(){},toggle(){}};}
        appendChild(n){this.children.push(n);n.parentNode=this;return n;}
        set textContent(v){this._text=String(v);this.children=[];}
        get textContent(){return this._text+this.children.map(n=>n.textContent).join('');}
        get options(){return this.children;}
        addEventListener(k,v){this.events[k]=v;}
        querySelector(){return this.children[0]||this.appendChild(new El('button'));}
        reset(){this.value='';}
        setAttribute(){}
        submit(){state.forms.push({action:this.action,method:this.method,token:this.children[0]?.value,name:this.children[0]?.name});}
    }
    const elements=new Map();
    const get=id=>{if(!elements.has(id))elements.set(id,new El());return elements.get(id);};
    const document={getElementById:get,querySelectorAll:()=>[],createElement:tag=>new El(tag),body:new El('body'),hidden:false,addEventListener(){}};
    const db={
        auth:{
            getUser:async()=>({data:{user:state.user}}),
            getSession:async()=>({data:{session:state.user?{user:state.user,access_token:'mock-session'}:null}}),
            onAuthStateChange(cb){state.callback=cb;cb('INITIAL_SESSION',state.user?{user:state.user}:null);},
            async signOut(){state.user=null;state.callback('SIGNED_OUT',null);return {data:null};}
        },
        from(table){
            const filters={};let columns,one=false;
            const q={select(v){columns=v;return q;},eq(k,v){filters[k]=v;return q;},order(){return q;},in(k,v){filters[k]=v;return q;},abortSignal(){return q;},
                single(){one=true;return q;},maybeSingle(){one=true;return q;},
                then(resolve){
                    state.queries.push({table,columns,filters:{...filters}});
                    let data;
                    if(table==='profiles')data={full_name:'Demo',role:state.role};
                    else if(table==='orders')data=one?state.order:[state.order];
                    else if(table==='payments'){
                        if(state.paymentReadError){resolve({error:new Error('offline')});return;}
                        data=one?state.paymentResult:state.payments;
                    }
                    else data=[];
                    resolve({data});
                }};
            return q;
        },
        async rpc(fn,args){state.rpc.push({fn,args});if(state.rpcGate)await state.rpcGate.promise;return {data:state.rpcResult??true};}
    };
    const world={AntiGaspiMap:{bind(){},clear(){},update(){}},document,location:{origin:'https://example.invalid',pathname:'/index.html',search:'?payment_id='+P,assign(){}},URL,URLSearchParams,AbortController,setTimeout,clearTimeout,confirm:()=>true,console,
        fetch:async(url,opts)=>{
            state.requests.push({url,opts});
            if(state.gate)await state.gate.promise;
            return {ok:true,json:async()=>state.response};
        },
        supabase:{createClient:()=>db},addEventListener(){},state};
    world.window=world;
    const ctx=vm.createContext(world);
    vm.runInContext(read('assets/security.js'),ctx);
    vm.runInContext(read('assets/'+script+'.js'),ctx);
    function execute(s){return vm.runInContext(s,ctx);}
    function start(){
        return execute(`(async()=>{const context=await identity('customer');const a=document.createElement('div');
        const b=text(a,'button','Pay'),c=text(a,'button','Cancel'),i=text(a,'p','');
        return startPayment(state.order,b,c,i,context);})()`);
    }
    function signOut(){state.user=null;state.callback('SIGNED_OUT',null);}
    return {state,execute,get,start,signOut};
}
async function spin(check){
    for(let i=0;i<100;i++){if(check())return;await new Promise(r=>setTimeout(r,1));}
    throw Error('Timeout waiting for mock operation');
}
test('payment flow checks customer ownership and submits only verified TEST token',async()=>{
    const h=harness();
    await h.start();
    assert.equal(h.state.requests.length,1);
    const request=h.state.requests[0];
    assert.deepEqual(JSON.parse(request.opts.body),{order_id:O});
    assert.equal(request.opts.redirect,'error');
    assert.ok(h.state.queries.some(q=>q.table==='orders'&&q.filters.customer_id===U));
    assert.ok(h.state.queries.some(q=>q.table==='payments'&&q.filters['orders.customer_id']===U));
    assert.deepEqual(h.state.forms,[{action:response.url,method:'POST',token:'mock-token',name:'token_ws'}]);
});
test('a registered pending payment blocks both repeat payment and cancellation',async()=>{
    const h=harness();
    h.state.payments=[{id:P,order_id:O,amount:3000,status:'pending',orders:{customer_id:U}}];
    await h.start();
    await h.execute(`(async()=>{const context=await identity('customer');const a=document.createElement('div');
       return cancelOrder(state.order,text(a,'button','Cancel'),text(a,'button','Pay'),text(a,'p',''),context);})()`);
    assert.equal(h.state.requests.length,0);
    assert.equal(h.state.rpc.length,0);
    assert.equal(h.state.forms.length,0);
});
test('wrong ownership, invalid amount or invalid role blocks transaction',async()=>{
    const h=harness();
    h.state.payments=[{id:P,order_id:O,amount:3000,status:'rejected',orders:{customer_id:V}}];
    await h.start();
    assert.equal(h.state.requests.length,0);
    h.state.payments=[];h.state.order.total_amount=-1;
    await h.start();
    assert.equal(h.state.requests.length,0);
    h.state.order.total_amount=3000;h.state.role='merchant';
    await assert.rejects(h.start(),/Acceso no autorizado/);
    assert.equal(h.state.requests.length,0);
});
test('malformed response never submits a payment token',async()=>{
    const h=harness();h.state.response.amount=1;
    await h.start();
    assert.equal(h.state.requests.length,1);
    assert.equal(h.state.forms.length,0);
});
test('concurrent payment clicks in one page initiate only one request',async()=>{
    const h=harness();h.state.gate=deferred();
    const a=h.start();await spin(()=>h.state.requests.length===1);
    await h.start();
    assert.equal(h.state.requests.length,1);
    h.state.gate.resolve();await a;
    assert.equal(h.state.forms.length,1);
});
test('logout while response is pending prevents Webpay form submission',async()=>{
    const h=harness();h.state.gate=deferred();
    const a=h.start();await spin(()=>h.state.requests.length===1);
    h.signOut();h.state.gate.resolve();await a;
    assert.equal(h.state.forms.length,0);
});
test('receipt hides payment if its owner or amount changes and clears on logout',async()=>{
    const h=harness('payment-result');
    await spin(()=>h.get('title').textContent==='¡Pago exitoso!');
    assert.ok(h.get('amount').textContent.includes('3.000'));
    assert.ok(h.state.queries.some(q=>q.table==='payments'&&q.filters['orders.customer_id']===U));
    h.state.paymentResult.orders.customer_id=V;await h.execute('checkPayment()');
    assert.equal(h.get('title').textContent,'Estado por verificar');assert.equal(h.get('amount').textContent,'');
    h.state.paymentResult.orders.customer_id=U;h.state.paymentResult.amount=10;await h.execute('checkPayment()');
    assert.equal(h.get('title').textContent,'Estado por verificar');assert.equal(h.get('amount').textContent,'');
    h.state.paymentResult.amount=3000;await h.execute('checkPayment()');
    assert.equal(h.get('title').textContent,'¡Pago exitoso!');
    h.signOut();
    assert.equal(h.get('title').textContent,'Inicia sesión');assert.equal(h.get('amount').textContent,'');
});

function pickupHarness(role){
    const h=harness();h.state.role=role;h.state.order.status='paid';
    const area=h.execute(`(async()=>{const context=await identity('${role}');const c=document.createElement('div');addPickupControls(c,state.order,context);return c;})()`);
    return {h,area};
}
test('pickup customer sees only returned valid code, with order ID sent to RPC',async()=>{
    const {h,area}=pickupHarness('customer');const c=await area;
    const [label,info,code,button,copy]=c.children[0].children;
    assert.equal(code.hidden,true);h.state.rpcResult=P;
    await button.onclick();
    assert.equal(code.value,P);assert.equal(code.hidden,false);assert.equal(copy.hidden,false);
    assert.equal(h.state.rpc[0].fn,'issue_test_pickup_code');
    assert.equal(h.state.rpc[0].args.p_order_id,O);
});
test('merchant sends code only after validation and confirmation, never updates payment',async()=>{
    const {h,area}=pickupHarness('merchant');const c=await area;
    const [,info,code,button]=c.children[0].children;
    code.value='invalid';await button.onclick();assert.equal(h.state.rpc.length,0);
    code.value=P;h.state.rpcResult=false;await button.onclick();
    assert.ok(info.textContent.includes('inválido'));
    assert.equal(h.state.rpc[0].fn,'collect_test_pickup');assert.equal(h.state.rpc[0].args.p_code,P);
    assert.equal(h.state.rpc[0].args.p_order_id,O);
});
test('merchant accepts pasted UUID without hyphens but keeps full entropy',async()=>{
    const {h,area}=pickupHarness('merchant');const c=await area;
    const [,,code,button]=c.children[0].children;
    code.value=P.replaceAll('-','').toUpperCase();h.state.rpcResult=false;await button.onclick();
    assert.equal(h.state.rpc[0].args.p_code,P);
});
test('logout during code issuance prevents disclosure',async()=>{
    const {h,area}=pickupHarness('customer');const c=await area;
    const [,,code,button,copy]=c.children[0].children;
    h.state.rpcResult=P;h.state.rpcGate=deferred();
    const pending=button.onclick();await spin(()=>h.state.rpc.length===1);
    h.signOut();h.state.rpcGate.resolve();await pending;
    assert.equal(code.hidden,true);assert.equal(code.value,'');assert.equal(copy.hidden,true);
});
test('navigating away during code issuance prevents late disclosure',async()=>{
    const {h,area}=pickupHarness('customer');const c=await area;
    const [,,code,button,copy]=c.children[0].children;
    h.state.rpcResult=P;h.state.rpcGate=deferred();
    const pending=button.onclick();await spin(()=>h.state.rpc.length===1);
    h.execute("navigationRevision++");h.state.rpcGate.resolve();await pending;
    assert.equal(code.hidden,true);assert.equal(code.value,'');assert.equal(copy.hidden,true);
});
test('merchant confirmation reports success only after a true RPC result',async()=>{
    const {h,area}=pickupHarness('merchant');const c=await area;
    const [,,code,button]=c.children[0].children;
    code.value=P;h.state.rpcResult=true;await button.onclick();
    assert.equal(code.value,'');
    assert.equal(h.get('message').textContent,'Retiro confirmado.');
});
test('published TEST pickup controls are shown only for paid orders and the correct role',async()=>{
    for(const role of ['customer','merchant']){
        const h=harness();h.state.role=role;
        const area=await h.execute(`(async()=>{const a=document.createElement('div');const context=await identity('${role}');renderOrder(a,{...state.order,status:'paid'},'TEST',context);return a;})()`);
        assert.ok(area.textContent.includes(role==='customer'?'Mostrar código de retiro':'Validar retiro'));
        const collected=await h.execute(`(async()=>{const a=document.createElement('div');const context=await identity('${role}');renderOrder(a,{...state.order,status:'collected'},'TEST',context);return a;})()`);
        assert.ok(collected.textContent.includes('Retirado'));
        assert.ok(!collected.textContent.includes('Mostrar código de retiro'));
        assert.ok(!collected.textContent.includes('Validar retiro'));
    }
});

test('navigating away before Webpay response does not submit the token',async()=>{
    const h=harness();h.state.gate=deferred();
    const started=h.start();await spin(()=>h.state.requests.length===1);
    h.execute("show('offers')");h.state.gate.resolve();await started;
    assert.equal(h.state.forms.length,0);
    assert.equal(h.state.requests.length,1);
});

test('pending receipt checks Webpay directly but trusts only re-read owner-scoped database state',async()=>{
 const h=harness('payment-result');await spin(()=>h.get('title').textContent==='¡Pago exitoso!');
 h.state.paymentResult.status='pending';h.state.paymentResult.orders.status='pending';
 h.state.response={mode:'TEST',outcome:'initialized'};
 await h.execute('checkPayment()');
 assert.equal(h.get('title').textContent,'Pago pendiente');
 assert.match(h.get('message').textContent,/formulario original/);
 const request=h.state.requests.at(-1);
 assert.match(request.url,/\/functions\/v1\/webpay-status$/);
 assert.equal(request.opts.method,'POST');assert.deepEqual(JSON.parse(request.opts.body),{payment_id:P});
 assert.equal(request.opts.headers.Authorization,'Bearer mock-session');
 h.state.response={mode:'TEST',outcome:'confirmed'};await h.execute('checkPayment()');
 assert.equal(h.get('title').textContent,'Pago pendiente');
 h.signOut();
});
test('logout during provider lookup discards financial receipt',async()=>{
 const h=harness('payment-result');await spin(()=>h.get('title').textContent==='¡Pago exitoso!');
 h.state.paymentResult.status='pending';h.state.paymentResult.orders.status='pending';
 h.state.response={mode:'TEST',outcome:'confirmed'};h.state.gate=deferred();
 const pending=h.execute('checkPayment()');await spin(()=>h.state.requests.length===1);
 h.signOut();h.state.gate.resolve();await pending;
 assert.equal(h.get('title').textContent,'Inicia sesión');assert.equal(h.get('amount').textContent,'');
});

 test('pending receipt explains TEST closure and retries after a temporary read error, but stops on cancellation',async()=>{
 const h=harness('payment-result');await spin(()=>h.get('title').textContent==='¡Pago exitoso!');
 try{
  h.state.paymentResult.status='pending';h.state.paymentResult.orders.status='pending';
  h.state.paymentResult.created_at='2025-01-01T12:00:00.000Z';h.state.response={mode:'TEST',outcome:'initialized'};
  await h.execute('checkPayment()');assert.match(h.get('message').textContent,/liberar la reserva/);
  h.state.paymentReadError=true;await h.execute('checkPayment()');
  assert.equal(h.get('amount').textContent,'');assert.match(h.get('feedback').textContent,/30 segundos/);assert.equal(h.execute("lastStatus"),'pending');assert.ok(h.execute("timer!==null"));
  h.state.paymentReadError=false;h.state.paymentResult.status='rejected';h.state.paymentResult.orders.status='cancelled';
  await h.execute('checkPayment()');assert.match(h.get('message').textContent,/reserva fue cancelada/);assert.equal(h.execute("lastStatus"),'rejected');
 }finally{h.signOut();}
});
