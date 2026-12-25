'use strict';
const db=window.supabase?.createClient('https://umubnryqnnsdifmhyjxu.supabase.co', 'sb_publishable_-RIBKO4rUvXOOaC8nN_ScQ_XuAjlxOB',{auth:{persistSession:false,detectSessionInUrl:false,autoRefreshToken:true,storageKey:'antigaspi-enterprise-session'}});
const el=id=>document.getElementById(id);
const money=x=>new Intl.NumberFormat('es-CL',{style:'currency',currency:'CLP',maximumFractionDigits:0}).format(Number(x));
const date=x=>new Intl.DateTimeFormat('es-CL',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Santiago',hourCycle:'h23'}).format(new Date(x));
let revision=0,offset=0,rows=[],range=null,authorized=false;
function msg(s){el('status').textContent=s;}
function error(){msg('No se pudo completar la operación. Comprueba tu sesión y conexión.');}
function clear(){revision++;authorized=false;rows=[];range=null;offset=0;el('dashboard').hidden=true;el('report').hidden=true;el('login').hidden=false;for(const id of ['entries','businesses','settlements','commission','gross','merchant','sales','refunds','since','page','analyticsMetrics','analyticsDaily','analyticsCities','analyticsStatus'])el(id).replaceChildren();}
function append(parent,tag,value,cls){const n=document.createElement(tag);n.textContent=value;if(cls)n.className=cls;parent.append(n);return n;}
function item(parent,title,detail){const node=append(parent,'article','','item');append(node,'div',title,'item-title');append(node,'div',detail,'item-detail');return node;}
function empty(parent){append(parent,'p','Sin registros en este período.');}
function period(){const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Santiago'}).format(new Date());el('from').value=today.slice(0,7)+'-01';el('to').value=today;}
period();
async function load(reset=false){
 if(!authorized)return;
 if(reset){range={p_from:el('from').value,p_to:el('to').value};offset=0;}
 if(!range)return;
 const mine=++revision; el('report').hidden=true;el('analyticsContent').hidden=true;rows=[];msg('Cargando datos…');
 try{
 const {data,error:err}=await db.rpc('enterprise_admin_report',{...range,p_offset:offset});
 if(mine!==revision)return;
 if(err||data?.mode!=='TEST'){if(err?.code==='42501'){clear();await db.auth.signOut();msg('Acceso no autorizado.');return;}throw Error();}
 const t=data.totals;for(const id of ['gross','commission','merchant'])el(id).textContent=money(t[id]);
 for(const id of ['sales','refunds'])el(id).textContent=t[id];
 rows=data.entries;const entries=el('entries');entries.replaceChildren();
 rows.forEach(r=>{const n=item(entries,(r.event==='sale'?'Venta · ':'Reverso · ')+r.business_name,date(r.occurred_at)+' · Pedido '+r.order_id);append(n,'strong',money(r.gross));append(n,'div','AntiGaspi '+money(r.commission)+' · Comercio '+money(r.merchant),'item-detail');});
 if(!rows.length)empty(entries);
 el('page').textContent=data.count? (offset+1)+'–'+(offset+rows.length)+' / '+data.count:'0';
 el('prev').disabled=offset===0;el('next').disabled=offset+50>=data.count;el('download').disabled=!rows.length;
 const businesses=el('businesses');businesses.replaceChildren();
 data.businesses.forEach(b=>{const n=item(businesses,b.name,(b.city||'')+' · '+(b.is_active?'Activo':'Inactivo'));const button=append(n,'button',b.is_active?'Desactivar':'Activar','secondary');button.type='button';button.addEventListener('click',async()=>{if(!authorized||!confirm((b.is_active?'Desactivar ':'Activar ')+b.name+' en TEST?'))return;button.disabled=true;const current=revision;try{const r=await db.rpc('enterprise_admin_business',{p_business:b.id,p_active:!b.is_active});if(current!==revision)return;if(r.error||r.data!==true)throw Error();await load();}catch{if(current===revision){error();button.disabled=false;}}});});
 if(!data.businesses.length)empty(businesses);
 const settlements=el('settlements');settlements.replaceChildren();data.settlements.forEach(s=>{const n=item(settlements,s.business_name,s.sales+' retiro(s) confirmado(s)');append(n,'strong',money(s.merchant));});if(!data.settlements.length)empty(settlements);
 el('since').textContent='Registro activo desde '+date(data.started_at)+'. No incluye pagos históricos.'; el('report').hidden=false;msg('');await loadAnalytics(mine,range);
 }catch{if(mine===revision)error();}
}
el('sign-in').addEventListener('submit',async e=>{e.preventDefault();if(!db){error();return;}const button=e.target.querySelector('button');button.disabled=true;msg('Verificando acceso…');try{const r=await db.auth.signInWithPassword({email:el('email').value.trim(),password:el('password').value});el('password').value='';if(r.error)throw Error();const a=await db.rpc('enterprise_admin_access');if(a.error||a.data!==true){await db.auth.signOut();msg('Esta cuenta no tiene acceso de administrador.');return;}authorized=true;el('login').hidden=true;el('dashboard').hidden=false;await load(true);}catch{clear();error();}finally{el('password').value='';button.disabled=false;}});
el('logout').addEventListener('click',async()=>{clear();msg('Sesión cerrada.');if(db)await db.auth.signOut();});
db?.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'){clear();}});
el('filters').addEventListener('submit',e=>{e.preventDefault();load(true);});
el('prev').addEventListener('click',()=>{offset=Math.max(0,offset-50);load();});
el('next').addEventListener('click',()=>{offset+=50;load();});
function csv(v){let s=String(v??'');if(/^[\s]*[=+@-]/.test(s)&&typeof v!=='number')s="'"+s;return '"'+s.replaceAll('"','""')+'"';}
el('download').addEventListener('click',()=>{if(!authorized||!rows.length)return;const fields=['occurred_at','event','order_id','payment_id','business_name','gross','commission','merchant','mode'];const content=[fields.join(','),...rows.map(r=>fields.map(f=>csv(r[f])).join(','))].join('\n');const u=URL.createObjectURL(new Blob([content],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=u;a.download='antigaspi-registro-TEST.csv';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);});

async function loadAnalytics(mine,period){
 const status=el('analyticsStatus');status.textContent='Cargando estadísticas…';el('analyticsContent').hidden=true;
 try{
  const {data,error:err}=await db.rpc('enterprise_admin_analytics',period);
  if(mine!==revision||!authorized)return;
  if(err||data?.mode!=='TEST')throw Error();
  const metrics=el('analyticsMetrics');metrics.replaceChildren();
  const add=(label,val)=>{const n=append(metrics,'article','','panel');append(n,'small',label);append(n,'strong',String(val));};
  add('Cuentas registradas (total)',data.accounts.total);add('Clientes (total)',data.accounts.customers);add('Comerciantes (total)',data.accounts.merchants);
  add('Nuevas cuentas (período)',data.registrations.total);add('Nuevos clientes',data.registrations.customers);add('Nuevos comerciantes',data.registrations.merchants);
  add('Cuentas con instalación confirmada',data.installations.total);add('Clientes con instalación',data.installations.customers);add('Comerciantes con instalación',data.installations.merchants);add('Confirmaciones nuevas',data.installations.period);
  add('Clientes con pedidos (período)',data.active_customers);add('Comercios activos',data.businesses.active);add('Comercios inactivos',data.businesses.inactive);
  const daily=el('analyticsDaily');daily.replaceChildren();data.daily.forEach(d=>item(daily,d.day,d.customers+' cliente(s) · '+d.merchants+' comerciante(s)'));if(!data.daily.length)empty(daily);
  const cities=el('analyticsCities');cities.replaceChildren();data.cities.forEach(c=>item(cities,c.city,c.sales+' venta(s) · '+money(c.gross)));if(!data.cities.length)empty(cities);
  el('analyticsContent').hidden=false;status.textContent='';
 }catch{if(mine===revision&&authorized)status.textContent='Estadísticas no disponibles. El registro financiero sigue disponible.';}
}
