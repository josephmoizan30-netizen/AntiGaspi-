'use strict';
const {dbUrl, publicKey, uuid, withTimeout, paymentResultIsConsistent}=AntiGaspiSecurity;
const el=id=>document.getElementById(id);
function date(v){return new Date(v).toLocaleString('es-CL',{timeZone:'America/Santiago',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});}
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
    const wasPending=lastStatus==='pending';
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
        const readPayment=()=>withTimeout(signal=>db.from('payments')
            .select('id,order_id,amount,status,created_at,orders!inner(customer_id,total_amount,status)')
            .eq('id',paymentId).eq('orders.customer_id',user.id).abortSignal(signal).maybeSingle(),15000);
        let {data:payment,error}=await readPayment();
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
        let outcome=null;
        if(payment.status==='pending'){
            feedback('Consultando directamente a Webpay TEST…');
            try{
                const {data:sessionData,error:sessionError}=await db.auth.getSession();
                const session=sessionData?.session;
                if(revision!==authRevision||authUserId!==user.id)return;
                if(sessionError||session?.user?.id!==user.id||!session.access_token)throw Error('Session unavailable');
                const response=await withTimeout(signal=>fetch(dbUrl+'/functions/v1/webpay-status',{
                    method:'POST',redirect:'error',cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal,
                    headers:{'Authorization':'Bearer '+session.access_token,'apikey':publicKey,'Content-Type':'application/json'},
                    body:JSON.stringify({payment_id:paymentId})
                }),12000);
                const payload=await response.json();
                if(!response.ok||payload?.mode!=='TEST'||!['initialized','pending','confirmed','rejected','local_final','throttled'].includes(payload.outcome))throw Error('Provider unavailable');
                outcome=payload.outcome;
            }catch(e){outcome='unavailable';}
            if(revision!==authRevision||authUserId!==user.id)return;
            // A provider response is only advisory here: display the authoritative, owner-scoped database state.
            ({data:payment,error}=await readPayment());
            if(revision!==authRevision||authUserId!==user.id)return;
            if(error)throw error;
            if(!payment||!paymentResultIsConsistent(payment,user.id,paymentId)){
                resetResult('Estado por verificar','Consulta tus pedidos. No realices otro pago.');
                feedback('Los datos no pudieron verificarse.',true);return;
            }
        }
        lastStatus=payment.status;
        switch(lastStatus){
            case 'approved':showResult('✓','success','¡Pago exitoso!','Tu pago de prueba ha sido confirmado.',payment.amount);break;
            case 'rejected':showResult('✕','danger','Pago no completado',payment.orders.status==='cancelled'?'La reserva fue cancelada. No se registró un pago aprobado. Puedes consultar otras ofertas.':'No se confirmó la autorización de este pago. Consulta tus pedidos.',payment.amount);break;
            case 'refunded':showResult('↩','success','Pago reembolsado','Tu pago de prueba figura como reembolsado.',payment.amount);break;
            case 'pending': {
                const created=Date.parse(payment.created_at);
                const eligible=Number.isFinite(created)?new Date(created+24*60*60*1000):null;
                const review=eligible?' Si se comprueba el abandono, AntiGaspi podrá cerrar esta prueba a partir del '+date(eligible)+' (hora de Chile continental) y liberar la reserva.':' Si se comprueba el abandono, AntiGaspi podrá cerrar esta prueba después de 24 horas y liberar la reserva.';
                showResult('…','warning','Pago pendiente',(outcome==='initialized'?'Webpay aún no confirma el pago. Si el formulario original sigue abierto y vigente, puedes terminarlo allí. Si se cerró o venció, no realices otro pago.':'Tu pago sigue pendiente de verificación. No realices otro pago.')+review,payment.amount);
                break;
            }
            default:resetResult('Estado por verificar','Consulta tus pedidos. No realices otro pago.');
        }
        el('last').textContent='Última consulta exitosa: '+date(new Date())+' (Chile continental)';
        if(lastStatus!=='pending')feedback('Estado actualizado.');
        else if(outcome==='unavailable')feedback('No se pudo consultar Webpay ahora. El pago seguirá en revisión; volveremos a intentar en 30 segundos.',true);
        else if(outcome==='throttled')feedback('Consulta reciente; volveremos a verificar Webpay en 30 segundos.');
        else feedback('Webpay consultado. Se volverá a consultar en 30 segundos mientras esta página esté visible.');
    }catch(e){
        if(revision===authRevision){
            resetResult('No se pudo consultar','Intenta actualizar el estado de tu pago. No realices otro pago.');
            if(wasPending&&authUserId){
                lastStatus='pending';
                feedback('No se pudo verificar ahora. Volveremos a intentar en 30 segundos mientras esta página esté visible.',true);
            }else feedback('No se pudo verificar el estado actual.',true);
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
