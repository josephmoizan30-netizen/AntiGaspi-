'use strict';
const db=window.supabase?.createClient('https://umubnryqnnsdifmhyjxu.supabase.co', 'sb_publishable_-RIBKO4rUvXOOaC8nN_ScQ_XuAjlxOB',{auth:{persistSession:false,detectSessionInUrl:false,autoRefreshToken:true,storageKey:'antigaspi-enterprise-session'}});
const el=id=>document.getElementById(id);
const money=x=>new Intl.NumberFormat('es-CL',{style:'currency',currency:'CLP',maximumFractionDigits:0}).format(Number(x));
const date=x=>new Intl.DateTimeFormat('es-CL',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Santiago',hourCycle:'h23'}).format(new Date(x));
let revision=0,offset=0,rows=[],range=null,authorized=false,verificationLoad=0,activeView='inicio';
const VIEW_TITLES=Object.freeze({inicio:'Inicio',finanzas:'Resumen financiero',comisiones:'Comisiones',estadisticas:'Estadísticas',comercios:'Comercios',verificaciones:'Verificaciones',transacciones:'Transacciones',liquidaciones:'Liquidaciones',usuarios:'Usuarios',instalaciones:'Instalaciones',configuracion:'Configuración'});
const PERIOD_VIEWS=new Set(['finanzas','comisiones','estadisticas','transacciones','liquidaciones','usuarios','instalaciones']);
function showView(requested,mode='push',focus=true){
 const view=authorized&&Object.hasOwn(VIEW_TITLES,requested)?requested:'inicio';
 if(activeView==='verificaciones'&&view!==activeView){verificationLoad++;el('verificationList').replaceChildren();}
 activeView=view;for(const panel of document.querySelectorAll('[data-enterprise-view]'))panel.hidden=panel.dataset.enterpriseView!==view;
 el('viewTitle').textContent=VIEW_TITLES[view];el('viewNavigation').hidden=!authorized||view==='inicio';el('filters').hidden=!authorized||!PERIOD_VIEWS.has(view);
 const target=location.pathname+location.search+(authorized&&view!=='inicio'?'#'+view:'');
 if(mode==='push'&&target!==location.pathname+location.search+location.hash)history.pushState({enterpriseView:view},'',target);
 else if(mode==='replace')history.replaceState({enterpriseView:view},'',target);
 if(authorized&&focus){window.scrollTo(0,0);el('viewTitle').focus({preventScroll:true});}
 if(authorized&&view==='verificaciones'&&!el('report').hidden)void loadVerifications();
}
for(const button of document.querySelectorAll('[data-view-link]'))button.addEventListener('click',()=>showView(button.dataset.viewLink));
el('backToMenu').addEventListener('click',()=>showView('inicio'));
window.addEventListener('popstate',()=>showView(location.hash.slice(1)||'inicio',authorized?'none':'replace'));
document.querySelector('.brand').addEventListener('click',e=>{if(authorized){e.preventDefault();showView('inicio');}});
function analyticsStatus(value){el('analyticsStatus').textContent=value;for(const n of document.querySelectorAll('[data-analytics-status]'))n.textContent=value;}
function msg(s){el('status').textContent=s;}
function error(){msg('No se pudo completar la operación. Comprueba tu sesión y conexión.');}
function clear(){revision++;authorized=false;verificationLoad++;el('verificationList')?.replaceChildren();rows=[];range=null;offset=0;el('dashboard').hidden=true;el('report').hidden=true;el('retryReport').hidden=true;el('login').hidden=false;el('analyticsContent').hidden=true;el('installBeforeLogin').append(el('enterpriseInstall'));showView('inicio','replace',false);analyticsStatus('');for(const id of ['homeCommission','accountMetrics','installationMetrics','entries','businesses','settlements','commission','gross','merchant','sales','refunds','since','page','analyticsMetrics','analyticsDaily','analyticsCities','analyticsStatus'])el(id).replaceChildren();}
function append(parent,tag,value,cls){const n=document.createElement(tag);n.textContent=value;if(cls)n.className=cls;parent.append(n);return n;}
function item(parent,title,detail){const node=append(parent,'article','','item');append(node,'div',title,'item-title');append(node,'div',detail,'item-detail');return node;}
function empty(parent){append(parent,'p','Sin registros en este período.');}
function period(){const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Santiago'}).format(new Date());el('from').value=today.slice(0,7)+'-01';el('to').value=today;}
period();
async function load(reset=false){
 if(!authorized)return;
 if(reset){range={p_from:el('from').value,p_to:el('to').value};offset=0;}
 if(!range)return;
 const mine=++revision;el('retryReport').hidden=true; el('verificationList')?.replaceChildren(); el('report').hidden=true;el('analyticsContent').hidden=true;for(const id of ['accountMetrics','installationMetrics','analyticsDaily'])el(id).replaceChildren();rows=[];msg('Cargando datos…');
 try{
 const {data,error:err}=await db.rpc('enterprise_admin_report',{...range,p_offset:offset});
 if(mine!==revision)return;
 if(err||data?.mode!=='TEST'){if(err?.code==='42501'){clear();await db.auth.signOut();msg('Acceso no autorizado.');return;}throw Error();}
 const t=data.totals;el('homeCommission').textContent=money(t.commission);for(const id of ['gross','commission','merchant'])el(id).textContent=money(t[id]);
 for(const id of ['sales','refunds'])el(id).textContent=t[id];
 rows=data.entries;const entries=el('entries');entries.replaceChildren();
 rows.forEach(r=>{const n=item(entries,(r.event==='sale'?'Venta · ':'Reverso · ')+r.business_name,date(r.occurred_at)+' · Pedido '+r.order_id);append(n,'strong',money(r.gross));append(n,'div','AntiGaspi '+money(r.commission)+' · Comercio '+money(r.merchant),'item-detail');});
 if(!rows.length)empty(entries);
 el('page').textContent=data.count? (offset+1)+'–'+(offset+rows.length)+' / '+data.count:'0';
 el('prev').disabled=offset===0;el('next').disabled=offset+50>=data.count;el('download').disabled=!rows.length;
 const businesses=el('businesses');businesses.replaceChildren();
 data.businesses.forEach(b=>{const n=item(businesses,b.name,(b.city||'')+' · '+(b.is_active?'Activo':'Inactivo'));const button=append(n,'button',b.is_active?'Desactivar':'Activar','secondary');button.type='button';button.addEventListener('click',async()=>{if(!authorized||!confirm((b.is_active?'Desactivar ':'Activar ')+b.name+' en TEST?'))return;button.disabled=true;const current=revision;try{const r=await db.rpc('enterprise_admin_business',{p_business:b.id,p_active:!b.is_active});if(current!==revision)return;if(r.error||r.data!==true){if(r.error?.message?.includes('expediente sanitario')){msg('Antes de activar, aprueba el expediente sanitario y tributario.');button.disabled=false;return;}throw Error();}await load();}catch{if(current===revision){error();button.disabled=false;}}});});
 if(!data.businesses.length)empty(businesses);
 const settlements=el('settlements');settlements.replaceChildren();data.settlements.forEach(s=>{const n=item(settlements,s.business_name,s.sales+' retiro(s) confirmado(s)');append(n,'strong',money(s.merchant));});if(!data.settlements.length)empty(settlements);
 el('since').textContent='Registro activo desde '+date(data.started_at)+'. No incluye pagos históricos.'; el('report').hidden=false;msg('');await loadAnalytics(mine,range);
 }catch{if(mine===revision){error();el('retryReport').hidden=false;}}
}
el('sign-in').addEventListener('submit',async e=>{e.preventDefault();if(!db){error();return;}const button=e.target.querySelector('button');button.disabled=true;msg('Verificando acceso…');try{const r=await db.auth.signInWithPassword({email:el('email').value.trim(),password:el('password').value});el('password').value='';if(r.error)throw Error();const a=await db.rpc('enterprise_admin_access');if(a.error||a.data!==true){await db.auth.signOut();msg('Esta cuenta no tiene acceso de administrador.');return;}authorized=true;el('login').hidden=true;el('dashboard').hidden=false;el('installSlot').append(el('enterpriseInstall'));showView('inicio','replace',false);await load(true);}catch{clear();error();}finally{el('password').value='';button.disabled=false;}});
async function logout(){clear();msg('Sesión cerrada.');if(db)await db.auth.signOut();}
el('logout').addEventListener('click',logout);el('settingsLogout').addEventListener('click',logout);
db?.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'){clear();}});
el('filters').addEventListener('submit',e=>{e.preventDefault();load(true);});el('retryReport').addEventListener('click',()=>load());
el('prev').addEventListener('click',()=>{offset=Math.max(0,offset-50);load();});
el('next').addEventListener('click',()=>{offset+=50;load();});
function csv(v){let s=String(v??'');if(/^[\s]*[=+@-]/.test(s)&&typeof v!=='number')s="'"+s;return '"'+s.replaceAll('"','""')+'"';}
el('download').addEventListener('click',()=>{if(!authorized||!rows.length)return;const fields=['occurred_at','event','order_id','payment_id','business_name','gross','commission','merchant','mode'];const content=[fields.join(','),...rows.map(r=>fields.map(f=>csv(r[f])).join(','))].join('\n');const u=URL.createObjectURL(new Blob([content],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=u;a.download='antigaspi-registro-TEST.csv';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);});

async function loadAnalytics(mine,period){
 analyticsStatus('Cargando estadísticas…');el('analyticsContent').hidden=true;
 try{
  const {data,error:err}=await db.rpc('enterprise_admin_analytics',period);
  if(mine!==revision||!authorized)return;
  if(err||data?.mode!=='TEST')throw Error();
  const metrics=el('analyticsMetrics'),accounts=el('accountMetrics'),installs=el('installationMetrics');for(const n of [metrics,accounts,installs])n.replaceChildren();
  const add=(parent,label,val)=>{const n=append(parent,'article','','panel');append(n,'small',label);append(n,'strong',String(val));};
  add(accounts,'Cuentas registradas (total)',data.accounts.total);add(accounts,'Clientes (total)',data.accounts.customers);add(accounts,'Comerciantes (total)',data.accounts.merchants);
  add(accounts,'Nuevas cuentas (período)',data.registrations.total);add(accounts,'Nuevos clientes',data.registrations.customers);add(accounts,'Nuevos comerciantes',data.registrations.merchants);
  add(installs,'Cuentas con instalación confirmada',data.installations.total);add(installs,'Clientes con instalación',data.installations.customers);add(installs,'Comerciantes con instalación',data.installations.merchants);add(installs,'Confirmaciones nuevas',data.installations.period);
  add(metrics,'Clientes con pedidos (período)',data.active_customers);add(metrics,'Comercios activos',data.businesses.active);add(metrics,'Comercios inactivos',data.businesses.inactive);
  const daily=el('analyticsDaily');daily.replaceChildren();data.daily.forEach(d=>item(daily,d.day,d.customers+' cliente(s) · '+d.merchants+' comerciante(s)'));if(!data.daily.length)empty(daily);
  const cities=el('analyticsCities');cities.replaceChildren();data.cities.forEach(c=>item(cities,c.city,c.sales+' venta(s) · '+money(c.gross)));if(!data.cities.length)empty(cities);
  el('analyticsContent').hidden=false;analyticsStatus('');
 }catch{if(mine===revision&&authorized)analyticsStatus('Estadísticas no disponibles. El registro financiero sigue disponible.');}
}

const DOC_BUCKET='business-verification-test';
async function loadVerifications(){
 if(!authorized||activeView!=='verificaciones')return;
 const mine=revision,request=++verificationLoad,root=el('verificationList');
 const current=()=>authorized&&activeView==='verificaciones'&&mine===revision&&request===verificationLoad&&root.isConnected;
 root.replaceChildren();append(root,'p','Cargando expedientes…');
 try{
  const {data,error:err}=await db.from('business_verifications_test').select('id,rut,status,business_name,business_address,business_city,submitted_at,reviewed_at,review_note').eq('status',el('verificationFilter').value).order('submitted_at',{ascending:false}).limit(100);
  if(!current())return;if(err)throw Error();root.replaceChildren();
  if(!data.length){append(root,'p','No hay expedientes con este estado.');return;}
  for(const d of data){
   const node=item(root,d.business_name||'Comercio',d.business_address+' · '+d.business_city);
   append(node,'p','RUT: '+d.rut+' · Enviado: '+date(d.submitted_at));
   append(node,'p',({pending:'Pendiente',approved:'Aprobado',rejected:'Rechazado'})[d.status]||'Estado desconocido');
   if(d.review_note)append(node,'p','Observación: '+d.review_note);
   const status=append(node,'p','');status.setAttribute('role','status');
   for(const [slot,label] of [['sanitary','Resolución sanitaria'],['tax','Inicio de actividades']]){
    const btn=append(node,'button','Descargar '+label,'secondary');btn.type='button';
    btn.onclick=async()=>{if(!current())return;btn.disabled=true;try{
     const {data:blob,error:downloadError}=await db.storage.from(DOC_BUCKET).download(d.id+'/'+slot);
     if(!current())return;if(downloadError||!blob)throw Error();
     const ext=({'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png'})[blob.type]||'bin';
     const u=URL.createObjectURL(new Blob([blob],{type:'application/octet-stream'}));
     const a=document.createElement('a');a.href=u;a.download='antigaspi-TEST-'+slot+'.'+ext;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);
     status.textContent='Descarga TEST solicitada. Revisa el archivo de forma segura y bórralo del dispositivo después.';
    }catch{if(current())status.textContent='No se pudo descargar el documento.';}finally{btn.disabled=false;}};
   }
   if(d.status!=='pending')continue;
   const noteLabel=append(node,'label','Observación (obligatoria al rechazar)');
   const note=document.createElement('input');note.maxLength=500;note.autocomplete='off';noteLabel.append(note);
   const checkLabel=append(node,'label','Confirmo que revisé ambos documentos y los datos del comercio.');
   const check=document.createElement('input');check.type='checkbox';checkLabel.prepend(check);
   const approve=append(node,'button','Aprobar expediente');approve.type='button';approve.disabled=true;
   check.onchange=()=>{approve.disabled=!check.checked;};
   const reject=append(node,'button','Rechazar expediente','secondary');reject.type='button';
   async function review(accepted){
    if(!current()||(accepted&&!check.checked))return;
    if(!accepted&&!note.value.trim()){status.textContent='Indica el motivo del rechazo.';return;}
    if(!confirm(accepted?'¿Aprobar este expediente TEST? No activa el comercio automáticamente.':'¿Rechazar este expediente TEST?'))return;
    approve.disabled=true;reject.disabled=true;check.disabled=true;
    try{
     const r=await db.rpc('review_business_verification_test',{p_id:d.id,p_approve:accepted,p_note:note.value.trim()||null});
     if(!current())return;if(r.error||r.data!==true)throw Error();await loadVerifications();
    }catch{if(current()){status.textContent='No se pudo guardar la decisión. Comprueba los documentos y datos del comercio.';check.disabled=false;approve.disabled=!check.checked;reject.disabled=false;}}
   }
   approve.onclick=()=>review(true);reject.onclick=()=>review(false);
  }
 }catch{if(current()){root.replaceChildren();append(root,'p','No se pudieron consultar los expedientes.');}}
}
el('loadVerifications')?.addEventListener('click',loadVerifications);
el('verificationFilter')?.addEventListener('change',loadVerifications);
