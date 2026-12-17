'use strict';
const {dbUrl, publicKey, uuid, withTimeout, paymentResultIsConsistent}=AntiGaspiSecurity;
const el=id=>document.getElementById(id);
const paymentId=new URLSearchParams(location.search).get('payment_id');
let db, busy=false, timer=null, lastStatus=null, authRevision=0, authUserId;
function showResult(symbol,color,title,message,amount=null){
    el('symbol').textContent=symbol;
    el('symbol').className='symbol '+color;
    el('title').textContent=title;el('message').textContent=message;
    el('amount').textContent=amount===null?'':new Intl.NumberFormat('es-CL',{style:'currency',currency:'CLP'}).format(amount)+' CLP';
}
function feedback(message,error=false){el('feedback').textContent=message;el('feedback').classList.toggle('error',error);}
function resetResult(title,message){
    lastStatus=null;
    el('last').textContent='';
    showResult('!','warning',title,message);
}
function schedule(){
    clearTimeout(timer);
    if(lastStatus==='pending'&&!document.hidden)timer=setTimeout(checkPayment,30000);
}
async function checkPayment(){
    if(busy)return;
    busy=true;clearTimeout(timer);
    const revision=authRevision;
    const refresh=el('refresh');refresh.disabled=true;refresh.textContent='Verificando...';
    feedback('Consultando el estado en AntiGaspi…');
    try{
        if(!uuid(paymentId)){
            resetResult('Pago no identificado','No pudimos identificar la transacción.');
            feedback('Consulta tus pedidos en AntiGaspi.',true);return;
        }
        if(!db)throw new Error('SDK unavailable');
        const {data,error:authError}=await db.auth.getUser();
        if(revision!==authRevision)return;
        const user=data?.user;
        if(authError||!user){
            resetResult('Inicia sesión','Debes iniciar sesión en AntiGaspi para consultar tu pago.');
            feedback('Vuelve a AntiGaspi e inicia sesión.',true);return;
        }
        if(authUserId===undefined)authUserId=user.id;
        if(authUserId!==user.id)return;
        const {data:payment,error}=await withTimeout(signal=>db.from('payments')
            .select('id,order_id,amount,status,orders!inner(customer_id,total_amount,status)')
            .eq('id',paymentId).eq('orders.customer_id',user.id).abortSignal(signal).maybeSingle(),15000);
        if(revision!==authRevision||authUserId!==user.id)return;
        if(error)throw error;
        if(!payment){
            resetResult('Pago no disponible','No pudimos consultar este pago.');
            feedback('Consulta tus pedidos en AntiGaspi.',true);return;
        }
        if(!paymentResultIsConsistent(payment,user.id,paymentId)){
            resetResult('Estado por verificar','Consulta tus pedidos. No realices otro pago.');
            feedback('Los datos no pudieron verificarse.',true);return;
        }
        lastStatus=payment.status;
        switch(lastStatus){
            case 'approved':showResult('✓','success','¡Pago exitoso!','Tu pago de prueba ha sido confirmado.',payment.amount);break;
            case 'rejected':showResult('✕','danger','Pago no completado','No se confirmó la autorización de este pago.',payment.amount);break;
            case 'refunded':showResult('↩','success','Pago reembolsado','Tu pago de prueba figura como reembolsado.',payment.amount);break;
            case 'pending':showResult('…','warning','Pago pendiente','Tu pago sigue pendiente de verificación. No realices otro pago.',payment.amount);break;
            default:resetResult('Estado por verificar','Consulta tus pedidos. No realices otro pago.');
        }
        el('last').textContent='Última consulta exitosa: '+new Date().toLocaleString('es-CL',{timeZone:'America/Santiago'})+' (Chile continental)';
        feedback(lastStatus==='pending'?'Estado consultado. Se volverá a consultar en 30 segundos mientras esta página esté visible.':'Estado actualizado.');
    }catch(e){
        if(revision===authRevision){
            resetResult('No se pudo consultar','Intenta actualizar el estado de tu pago. No realices otro pago.');
            feedback('No se pudo verificar el estado actual.',true);
        }
    }finally{
        busy=false;refresh.disabled=false;refresh.textContent='Actualizar estado';schedule();
        // If the session changed during a query, the old result was discarded.
        if(revision!==authRevision&&authUserId) setTimeout(checkPayment,0);
    }
}
el('refresh').addEventListener('click',checkPayment);
document.addEventListener('visibilitychange',()=>{
    if(document.hidden)clearTimeout(timer);
    else checkPayment();
});
window.addEventListener('pageshow',e=>{if(e.persisted){resetResult('Verificando pago...','Verificando tu sesión.');checkPayment();}});
try{
    db=window.supabase.createClient(dbUrl,publicKey);
    db.auth.onAuthStateChange((_event,session)=>{
        const next=session?.user?.id??null;
        if(authUserId!==undefined&&authUserId!==next){
            authRevision++;
            clearTimeout(timer);
            resetResult(next?'Verificando pago...':'Inicia sesión',next?'Verificando tu sesión.':'Debes iniciar sesión para consultar tu pago.');
            feedback('');
            if(next&&!busy)setTimeout(checkPayment,0);
        }
        authUserId=next;
    });
}catch(e){resetResult('No se pudo consultar','Actualiza la página antes de continuar.');}
checkPayment();
