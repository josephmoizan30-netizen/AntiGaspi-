'use strict';
const AntiGaspiNotifications=Object.freeze((()=>{
    const HOUR=3600000,DAY=24*HOUR;
    const timestamp=v=>typeof v==='string'?Date.parse(v):NaN;
    const activeStatus=['pending','paid','collected','cancelled','canceled','expired'];
    function orderAlerts(rows,role,now=Date.now()){
        if(!['customer','merchant'].includes(role)||!Array.isArray(rows))return [];
        const out=[];
        for(const o of rows){
            if(!o||typeof o.id!=='string'||!activeStatus.includes(o.status))continue;
            const offer=o.offers,created=timestamp(o.created_at),start=timestamp(offer?.pickup_start),end=timestamp(offer?.pickup_end);
            const title=typeof offer?.title==='string'&&offer.title?offer.title:'Reserva AntiGaspi';
            const recent=Number.isFinite(created)&&created<=now&&now-created<=7*DAY;
            if(o.status==='pending'&&recent)out.push({id:o.id+':pending',kind:'pending',title:role==='merchant'?'Nueva reserva':'Reserva registrada',detail:title,at:created});
            if(o.status==='paid')out.push({id:o.id+':paid',kind:'paid',title:role==='merchant'?'Pedido pagado':'Pedido pagado',detail:title,at:created});
            if(o.status==='collected'&&recent)out.push({id:o.id+':collected',kind:'done',title:'Retiro registrado',detail:title,at:created});
            if(['cancelled','canceled','expired'].includes(o.status)&&recent)out.push({id:o.id+':'+o.status,kind:'closed',title:o.status==='expired'?'Reserva vencida':'Reserva cancelada',detail:title,at:created});
            if(role==='customer'&&o.status==='paid'&&Number.isFinite(start)&&Number.isFinite(end)&&end>start&&end>now&&start<=now+2*HOUR){
                out.push({id:o.id+(start>now?':pickup':':pickup-open'),kind:'pickup',title:start>now?'Se acerca tu retiro':'Retiro disponible ahora',detail:title,pickupEnd:end,at:end});
            }
            if(role==='customer'&&o.status==='paid'&&Number.isFinite(start)&&Number.isFinite(end)&&end>start&&end>now&&end<=now+30*60000){
                out.push({id:o.id+':pickup-ending',kind:'pickup',title:'Tu retiro termina pronto',detail:title,pickupEnd:end,at:end});
            }
        }
        return out.sort((a,b)=>(b.kind==='pickup')-(a.kind==='pickup')||((b.at||0)-(a.at||0))).slice(0,60);
    }
    function nearbyNew(ranked,now=Date.now()){
        if(!Array.isArray(ranked))return [];
        return ranked.filter(({o,km})=>typeof km==='number'&&km>=0&&km<=5&&Number.isFinite(timestamp(o?.created_at))&&timestamp(o.created_at)<=now&&now-timestamp(o.created_at)<=DAY);
    }
    // Per opt-in session only. First order snapshot is a baseline, so past orders do not trigger alerts.
    function deviceTracker(){
        const orders=new Set(),offers=new Set();let initialized=false;
        function take(rows,seen){
            const fresh=[];for(const row of rows){if(typeof row?.id!=='string'||seen.has(row.id))continue;seen.add(row.id);fresh.push(row);}
            return fresh;
        }
        return {
            orders(rows){
                const fresh=take(rows,orders);
                if(!initialized){initialized=true;return [];}
                return fresh;
            },
            nearby(rows){return take(rows.map(r=>r.o),offers);}
        };
    }
    const deviceMessage=kind=>kind==='test'?'Aviso de prueba. Las notificaciones de esta sesión funcionan.':
        kind==='nearby'?'Hay una oferta nueva cerca. Abre AntiGaspi para verla.':
        kind==='pickup'?'Tienes un aviso de retiro. Abre AntiGaspi para consultar los detalles.':
        'Tienes novedades en tus pedidos. Abre AntiGaspi para consultar los detalles.';
    return {orderAlerts,nearbyNew,deviceTracker,deviceMessage};
})());
if(typeof module!=='undefined')module.exports=AntiGaspiNotifications;
