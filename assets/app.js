'use strict';
let installObserved=false;
window.addEventListener('appinstalled',()=>{installObserved=true;});

const {dbUrl: URL_DB, publicKey: PUBLIC_KEY, uuid, validAmount, UserError,
    errorMessage, validatePaymentResponse, withTimeout, validatePayments} = AntiGaspiSecurity;
const el=id=>document.getElementById(id),val=id=>el(id).value.trim();
function message(t){el('message').textContent=t;}
// The app is a single document: record screen transitions so Android Back works.
// Never put credentials, GPS, order IDs, or payment data into browser history.
let currentPage='home',currentVariant='',navigationRevision=0,cityDraft='';
const navigationSession=Math.random().toString(36).slice(2);
const publicPages=new Set(['home','signup','login','offers']);
function show(page,mode='push',variant=''){
    closePhotoViewer(true);
    const changed=page!==currentPage||variant!==currentVariant;
    if(currentPage==='offers'&&page!=='offers')cityDraft=val('cityFilter');
    if(changed){
        document.querySelectorAll('[data-verification-panel]').forEach(p=>{if(p.previousElementSibling?.tagName==='BUTTON')p.previousElementSibling.disabled=false;p.remove();});
        navigationRevision++;
        // Clear any displayed or typed pickup credentials when leaving a screen.
        document.querySelectorAll('[data-pickup-code]').forEach(n=>{n.value='';if(n.readOnly)n.hidden=true;});
        document.querySelectorAll('[data-pickup-copy]').forEach(n=>n.hidden=true);
        document.querySelectorAll('[data-pickup-info]').forEach(n=>n.textContent='');
    }
    currentPage=page;currentVariant=variant;
    if(page!=='notifications')stopNotifications();
    if(page!=='offers')resetNearby();
    document.querySelectorAll('main section').forEach(s=>s.hidden=s.id!==page);
    message('');
    if(typeof history!=='undefined'){
        const state={antiGaspi:true,page,variant,session:navigationSession,revision:authRevision};
        if(mode==='replace')history.replaceState(state,'');
        else if(changed)history.pushState(state,'');
    }
}
function openSignup(role,mode='push'){show('signup',mode,role);el('role').value=role;}
function restoreNavigation(state){
    navigationRevision++; // invalidate async navigation/payment preparation from the previous screen
    if(!state?.antiGaspi){show('home','replace');return;}
    const {page,variant}=state;
    if(!publicPages.has(page)&&(!authUserId||state.session!==navigationSession||state.revision!==authRevision)){
        show('home','replace');return;
    }
    switch(page){
        case 'home':case 'login':show(page,'replace');break;
        case 'signup':openSignup(variant==='merchant'?'merchant':'customer','replace');break;
        case 'offers':loadOffers('replace');break;
        case 'dashboard':case 'merchant':account('replace');break;
        case 'businesses':loadBusinesses('replace');break;
        case 'publish':openOfferForm('replace');break;
        case 'myOffers':merchantOffers('replace');break;
        case 'receivedOrders':merchantOrders(variant==='sales','replace');break;
        case 'notifications':openNotifications('replace');break;
        // Never restore a stale payment/receipt confirmation or repeat a reservation.
        case 'confirmation':case 'orders':loadOrders('replace');break;
        default:show('home','replace');
    }
}
function text(parent,tag,value,cls){const n=document.createElement(tag);n.textContent=value;if(cls)n.className=cls;parent.appendChild(n);return n;}
function card(parent){const n=document.createElement('div');n.className='card';parent.appendChild(n);return n;}
function money(v){return '$'+Number(v).toLocaleString('es-CL');}
const SALE_UNITS=Object.freeze({pack:{price:'pack',singular:'pack',plural:'packs'},kg:{price:'kg',singular:'kg',plural:'kg'},unit:{price:'unidad',singular:'unidad',plural:'unidades'}});
function saleUnit(value){return Object.prototype.hasOwnProperty.call(SALE_UNITS,value)?value:'pack';}
function unitPriceLabel(value){return SALE_UNITS[saleUnit(value)].price;}
function quantityLabel(n,value){const u=SALE_UNITS[saleUnit(value)];return String(n)+' '+(Number(n)===1?u.singular:u.plural);}
function date(v){return new Date(v).toLocaleString('es-CL',{timeZone:'America/Santiago',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});}
function savings(original,sale){const a=Number(original),b=Number(sale);return Number.isFinite(a)&&Number.isFinite(b)&&a>0&&b>0&&b<a?a-b:0;}
function discount(a,b){const s=savings(a,b);return s>0?Math.round(s/Number(a)*100):0;}
function renderPrices(parent,o){const s=savings(o.original_price,o.sale_price);if(s>0){const row=document.createElement('div');row.className='price-row';parent.appendChild(row);text(row,'span',money(o.original_price)+' / '+unitPriceLabel(o.sale_unit),'old');const p=discount(o.original_price,o.sale_price);if(p>0)text(row,'span','-'+p+' %','discount');}text(parent,'p',money(o.sale_price)+' / '+unitPriceLabel(o.sale_unit),'price');if(s>0)text(parent,'p','¡Ahorras '+money(s)+' por '+unitPriceLabel(o.sale_unit)+'!','savings');return s;}
function updateDiscountPreview(){const unit=saleUnit(val('saleUnit')),u=SALE_UNITS[unit],a=Number(val('originalPrice')),b=Number(val('salePrice')),s=savings(a,b),p=el('discountPreview');el('originalPriceLabel').textContent='Precio original por '+u.price+' (CLP)';el('salePriceLabel').textContent='Precio de oferta por '+u.price+' (CLP)';el('offerQuantityLabel').textContent='Cantidad disponible ('+(unit==='kg'?'kg enteros':u.plural)+')';el('saleUnitHelp').textContent=unit==='kg'?'Indica el precio por kilo y los kilos enteros disponibles. En esta versión no se venden fracciones de kilo.':'Indica el precio por '+u.price+' y la cantidad disponible.';p.hidden=s<=0;p.textContent=s>0?'Descuento: '+discount(a,b)+' % | Ahorro por '+u.price+': '+money(s):'';}
function statusLabel(s){return ({pending:'Pendiente de pago',paid:'Pagado',cancelled:'Cancelado',canceled:'Cancelado',expired:'Expirado',completed:'Completado',collected:'Retirado'})[s]||s;}
function result(r){if(r.error)throw r.error;return r.data;}
function fail(e){message(errorMessage(e));}
// TEST-only pickup migration deployed and verified; never enable for production without review.
const TEST_PICKUP_ENABLED=true;
let db, authRevision=0, authUserId;
function assertCurrent(revision,userId){
    if(revision!==authRevision || (userId!==undefined && authUserId!==userId)){
        throw new UserError('La sesión cambió. Vuelve a iniciar sesión.');
    }
}
async function identity(role){
    const revision=authRevision;
    const {data,error}=await db.auth.getUser();
    if(error||!data?.user) {
        if(revision===authRevision){clearPrivate();show('login','replace');}
        throw new UserError('Debes iniciar sesión.');
    }
    const user=data.user;
    if(authUserId===undefined && revision===authRevision) authUserId=user.id;
    assertCurrent(revision,user.id);
    const profile=result(await db.from('profiles').select('full_name,role').eq('id',user.id).single());
    assertCurrent(revision,user.id);
    if(!['customer','merchant'].includes(profile?.role)||(role&&profile.role!==role))
        throw new UserError('Acceso no autorizado.');
    return {user,profile,revision};
}
function bindForm(id,action){el(id).addEventListener('submit',async e=>{e.preventDefault();const b=id==='offerForm'?el('publishButton'):e.target.querySelector('button');if(b.disabled)return;b.disabled=true;try{await action();}catch(err){fail(err);}finally{b.disabled=b.id==='publishButton'&&el('offerBusiness').options.length===0;}});}
async function account(mode='push'){const routeRevision=navigationRevision;try{const {user,profile,revision}=await identity();assertCurrent(revision,user.id);if(routeRevision!==navigationRevision)return;const m=profile.role==='merchant';show(m?'merchant':'dashboard',mode);const p=el(m?'merchantProfile':'profile');p.textContent='';text(p,'h3','Hola, '+(profile.full_name||''));text(p,'p',user.email);text(p,'p',m?'Cuenta comerciante':'Cuenta cliente');addInstallConfirmation(p,{revision,user});}catch(e){fail(e);}}
function clearPrivate(){
    closePhotoViewer(true);
    clearNotifications();
    if(publishPhoto)publishPhoto.reset();
    ['profile','merchantProfile','businessList','myOfferList','receivedList','ordersList','orderDetails','offerBusiness'].forEach(id=>el(id).textContent='');
    ['signupForm','loginForm','businessForm','offerForm'].forEach(id=>el(id).reset());
    el('publishButton').disabled=true;
    updateDiscountPreview();
}
async function logout(){try{result(await db.auth.signOut());clearPrivate();show('home','replace');cityDraft='';message('Sesión cerrada.');}catch(e){fail(e);}}
async function ownBusinesses(){
    const {user,revision}=await identity('merchant');
    const rows=result(await db.from('businesses').select('id,name,description,address,city,is_active,latitude,longitude').eq('owner_id',user.id));
    assertCurrent(revision,user.id);
    return rows;
}
async function loadBusinesses(mode='push'){show('businesses',mode);const list=el('businessList');list.textContent='Cargando...';try{const revision=authRevision,rows=await ownBusinesses();assertCurrent(revision);list.textContent='';if(!rows.length)text(list,'p','No tienes comercios registrados.');rows.forEach(b=>{const c=card(list);text(c,'h3',b.name);text(c,'p',b.description||'');text(c,'p',b.address+', '+b.city);text(c,'span',b.is_active?'Activo':'Pendiente de aprobación','status');addBusinessLocation(c,b,revision);addBusinessVerification(c,b,revision);});}catch(e){list.textContent='';fail(e);}}
async function openOfferForm(mode='push'){show('publish',mode);if(!publishPhoto)publishPhoto=makePhotoPicker(el('offerPhotoPicker'));const select=el('offerBusiness');select.textContent='';el('publishButton').disabled=true;updateDiscountPreview();try{const revision=authRevision,rows=await ownBusinesses();assertCurrent(revision);rows.filter(b=>b.is_active).forEach(b=>{const o=document.createElement('option');o.value=b.id;o.textContent=b.name;select.appendChild(o);});el('publishButton').disabled=!select.options.length;if(!select.options.length)message('Necesitas un comercio aprobado para publicar ofertas.');}catch(e){fail(e);}}
async function merchantOffers(mode='push'){show('myOffers',mode);const list=el('myOfferList');list.textContent='Cargando...';try{const revision=authRevision,businesses=await ownBusinesses();assertCurrent(revision);list.textContent='';if(!businesses.length){text(list,'p','Primero registra un comercio.');return;}const rows=result(await db.from('offers').select('id,business_id,title,description,original_price,sale_price,quantity,sale_unit,is_active,pickup_end,image_url').in('business_id',businesses.map(b=>b.id)));assertCurrent(revision);if(!rows.length)text(list,'p','No tienes ofertas.');rows.forEach(o=>{const c=card(list);addOfferPhoto(c,o);text(c,'h3',o.title);text(c,'p',o.description||'');renderPrices(c,o);editOfferPhoto(c,o,revision);text(c,'p','Stock disponible: '+quantityLabel(o.quantity,o.sale_unit));text(c,'p','Retiro hasta: '+date(o.pickup_end));text(c,'span',o.is_active?'Activa':'Inactiva','status');const b=text(c,'button',o.is_active?'Desactivar oferta':'Activar oferta');b.onclick=async()=>{b.disabled=true;try{assertCurrent(revision);const owner=await identity('merchant');assertCurrent(revision,owner.user.id);result(await db.from('offers').update({is_active:!o.is_active}).eq('id',o.id).eq('business_id',o.business_id).select('id').single());assertCurrent(revision,owner.user.id);await merchantOffers();}catch(e){fail(e);}finally{b.disabled=false;}};});}catch(e){list.textContent='';fail(e);}}
async function merchantOrders(sales,mode='push'){show('receivedOrders',mode,sales?'sales':'received');el('receivedTitle').textContent=sales?'Mis ventas':'Pedidos recibidos';const list=el('receivedList');list.textContent='Cargando...';try{const revision=authRevision,businesses=await ownBusinesses();assertCurrent(revision);list.textContent='';if(!businesses.length){text(list,'p','No tienes comercios.');return;}const offers=result(await db.from('offers').select('id,title').in('business_id',businesses.map(b=>b.id)));assertCurrent(revision);if(!offers.length){text(list,'p','No tienes ofertas.');return;}let q=db.from('orders').select('id,offer_id,quantity,sale_unit,total_amount,status,created_at').in('offer_id',offers.map(o=>o.id)).order('created_at',{ascending:false});if(sales)q=q.in('status',['paid','collected']);const rows=result(await q);assertCurrent(revision);if(sales){text(list,'h3','Pedidos pagados o retirados');text(list,'p',money(rows.reduce((s,o)=>s+Number(o.total_amount),0)),'price');text(list,'p','Monto de los pedidos mostrados. No es un saldo bancario. Incluye pruebas si existen.');}if(!rows.length)text(list,'p','No hay pedidos.');rows.forEach(o=>renderOrder(list,o,offers.find(f=>f.id===o.offer_id)?.title,sales?null:{revision,user:{id:authUserId},profile:{role:'merchant'}}));}catch(e){list.textContent='';fail(e);}}

/* Product photographs: browser compression and private TEST Storage. */
const PHOTO_BUCKET='offer-photos-test', PHOTO_MAX=262144;
let publishPhoto=null;
function photoPath(id){if(!uuid(id))throw new UserError('Oferta inválida.');return id+'/photo.jpg';}
async function compressOfferPhoto(file){
    if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>12*1024*1024)throw new UserError('Elige una imagen JPG, PNG o WebP de hasta 12 MB.');
    const source=URL.createObjectURL(file),img=new Image();
    try{
        await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(new UserError('No se pudo abrir la foto.'));img.src=source;});
        if(!img.naturalWidth||!img.naturalHeight||img.naturalWidth*img.naturalHeight>60000000)throw new UserError('Imagen demasiado grande.');
        const canvas=document.createElement('canvas'),scale=Math.min(1,1000/Math.max(img.naturalWidth,img.naturalHeight));
        canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
        const ctx=canvas.getContext('2d');if(!ctx)throw new UserError('No se pudo comprimir la foto.');
        ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
        for(const quality of [.82,.68,.52,.38,.25]){
            const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
            if(blob&&blob.type==='image/jpeg'&&blob.size<=PHOTO_MAX)return blob;
        }
        throw new UserError('No se pudo reducir la foto a 256 KB. Elige otra imagen.');
    }finally{URL.revokeObjectURL(source);}
}
function makePhotoPicker(parent){
    const panel=document.createElement('div');panel.className='photo-picker';parent.appendChild(panel);
    text(panel,'p','Foto del producto (opcional)','photo-label');
    const preview=document.createElement('img');preview.className='offer-photo';preview.alt='Vista previa de la foto';preview.hidden=true;const previewButton=photoThumbnail(panel,preview);
    const status=text(panel,'p','JPG, PNG o WebP · hasta 12 MB.','photo-status');status.setAttribute('role','status');
    const picker={blob:null,busy:false,locked:false,version:0,url:null};
    const fields=[];
    const reset=()=>{picker.version++;picker.blob=null;picker.busy=false;if(picker.url)URL.revokeObjectURL(picker.url);picker.url=null;preview.hidden=true;previewButton.hidden=true;preview.removeAttribute('src');fields.forEach(i=>i.value='');status.textContent='JPG, PNG o WebP · hasta 12 MB.';};
    picker.reset=reset;
    for(const [label,camera] of [['Tomar foto',true],['Elegir de galería',false]]){
        const field=document.createElement('label');field.className='photo-choice';field.textContent=label;
        const input=document.createElement('input');input.type='file';input.accept='image/jpeg,image/png,image/webp';if(camera)input.setAttribute('capture','environment');input.setAttribute('aria-label',label);field.appendChild(input);panel.appendChild(field);fields.push(input);
        input.onchange=async()=>{const file=input.files?.[0];if(!file||picker.locked)return;const version=++picker.version;picker.busy=true;status.textContent='Comprimiendo foto…';
            try{const blob=await compressOfferPhoto(file);if(version!==picker.version)return;if(picker.url)URL.revokeObjectURL(picker.url);picker.blob=blob;picker.url=URL.createObjectURL(blob);preview.src=picker.url;preview.hidden=false;previewButton.hidden=false;status.textContent='Foto lista · '+Math.ceil(blob.size/1024)+' KB';}
            catch(e){if(version===picker.version)status.textContent=errorMessage(e);}
            finally{if(version===picker.version)picker.busy=false;input.value='';}
        };
    }
    const clear=text(panel,'button','Quitar selección','secondary');clear.type='button';clear.onclick=()=>{if(!picker.locked)reset();};
    picker.lock=value=>{picker.locked=value;fields.forEach(i=>i.disabled=value);clear.disabled=value;};
    text(panel,'p','Foto referencial. El producto o contenido del pack puede variar. No incluyas documentos ni datos personales.','photo-status');
    return picker;
}
function addOfferPhoto(parent,o){
    if(!uuid(o.id)||o.image_url!==photoPath(o.id))return;
    const image=document.createElement('img');image.className='offer-photo';image.alt='Foto de '+o.title;image.loading='lazy';image.hidden=true;image.referrerPolicy='no-referrer';const thumbnail=photoThumbnail(parent,image);
    image.onerror=()=>{image.hidden=true;thumbnail.hidden=true;};
    const revision=authRevision;
    db.storage.from(PHOTO_BUCKET).createSignedUrl(o.image_url,300).then(({data,error})=>{
        if(error||revision!==authRevision||!image.isConnected||!data?.signedUrl)return;
        const url=new URL(data.signedUrl);if(url.origin!==URL_DB||url.pathname!=='/storage/v1/object/sign/'+PHOTO_BUCKET+'/'+o.image_url)return;
        image.src=url.href;image.hidden=false;thumbnail.hidden=false;
    }).catch(()=>{});
}
/* Shared read-only full-screen viewer. Use the existing authorized image element:
   no new Storage request, persisted image, or change to offer/payment data. */
let photoViewer=null;
function photoThumbnail(parent,image){
    const button=document.createElement('button');button.type='button';button.className='photo-thumbnail';button.hidden=true;
    button.setAttribute('aria-label','Ampliar '+image.alt);button.appendChild(image);
    const badge=text(button,'span','🔍 Ampliar','photo-magnifier');badge.setAttribute('aria-hidden','true');
    parent.appendChild(button);button.addEventListener('click',()=>{if(image.complete&&image.naturalWidth)openPhotoViewer(button,image);});
    return button;
}
function closePhotoViewer(clearHistory){
    const v=photoViewer;if(!v?.dialog.open)return;
    v.points.clear();v.lastTap=null;v.image.style.removeProperty('transform');v.image.classList.remove('photo-viewer-image');
    v.button.insertBefore(v.image,v.button.firstChild);v.dialog.close();document.body.classList.remove('photo-viewer-open');
    if(clearHistory&&history.state?.photoViewer){const state={...history.state};delete state.photoViewer;history.replaceState(state,'');}
    if(v.button.isConnected&&!v.button.hidden)v.button.focus({preventScroll:true});
    v.image=null;v.button=null;
}
function createPhotoViewer(){
    const dialog=document.createElement('dialog');dialog.className='photo-viewer';dialog.setAttribute('aria-label','Foto del producto ampliada');
    const bar=document.createElement('div');bar.className='photo-viewer-bar';dialog.appendChild(bar);
    const title=text(bar,'p','Foto del producto','photo-viewer-title');
    const close=text(bar,'button','× Cerrar','photo-viewer-close');close.type='button';close.setAttribute('aria-label','Cerrar foto');
    const stage=document.createElement('div');stage.className='photo-viewer-stage';dialog.appendChild(stage);
    const controls=document.createElement('div');controls.className='photo-viewer-controls';dialog.appendChild(controls);
    const minus=text(controls,'button','−');minus.type='button';minus.setAttribute('aria-label','Alejar foto');
    const level=text(controls,'span','100%');level.setAttribute('aria-live','polite');
    const plus=text(controls,'button','+');plus.type='button';plus.setAttribute('aria-label','Acercar foto');
    const reset=text(controls,'button','Restablecer');reset.type='button';
    text(dialog,'p','Pellizca o toca dos veces para ampliar. Arrastra para mover.','photo-viewer-hint');
    document.body.appendChild(dialog);
    const v={dialog,title,stage,close,points:new Map(),lastTap:null,image:null,button:null,scale:1,x:0,y:0};
    const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
    function draw(){
        if(!v.image)return;
        const w=stage.clientWidth,h=stage.clientHeight,ratio=Math.min(w/v.image.naturalWidth,h/v.image.naturalHeight);
        const maxX=Math.max(0,(v.image.naturalWidth*ratio*v.scale-w)/2),maxY=Math.max(0,(v.image.naturalHeight*ratio*v.scale-h)/2);
        v.x=clamp(v.x,-maxX,maxX);v.y=clamp(v.y,-maxY,maxY);
        v.image.style.transform='translate('+v.x+'px,'+v.y+'px) scale('+v.scale+')';
        level.textContent=Math.round(v.scale*100)+'%';minus.disabled=v.scale<=1;plus.disabled=v.scale>=4;
    }
    function zoom(scale,fromX=0,fromY=0,toX=fromX,toY=fromY){
        const next=clamp(scale,1,4),factor=next/v.scale;
        v.x=toX-(fromX-v.x)*factor;v.y=toY-(fromY-v.y)*factor;v.scale=next;draw();
    }
    function point(e){const r=stage.getBoundingClientRect();return {x:e.clientX-r.left-r.width/2,y:e.clientY-r.top-r.height/2};}
    function midpoint(a,b){return {x:(a.x+b.x)/2,y:(a.y+b.y)/2};}
    function distance(a,b){return Math.hypot(a.x-b.x,a.y-b.y);}
    function requestClose(){if(v.closing)return;v.closing=true;if(history.state?.photoViewer)history.back();else closePhotoViewer(false);}
    v.reset=()=>{v.scale=1;v.x=0;v.y=0;v.points.clear();v.lastTap=null;draw();};
    close.addEventListener('click',requestClose);dialog.addEventListener('cancel',e=>{e.preventDefault();requestClose();});
    minus.addEventListener('click',()=>zoom(v.scale/1.5));plus.addEventListener('click',()=>zoom(v.scale*1.5));reset.addEventListener('click',v.reset);
    stage.addEventListener('pointerdown',e=>{
        if(e.pointerType==='mouse'&&e.button!==0||v.points.size>=2)return;
        const p=point(e);v.points.set(e.pointerId,{...p,start:p,time:performance.now(),moved:false});
        if(v.points.size===2){for(const item of v.points.values())item.moved=true;v.lastTap=null;}
        stage.setPointerCapture(e.pointerId);e.preventDefault();
    });
    stage.addEventListener('pointermove',e=>{
        const old=v.points.get(e.pointerId);if(!old)return;
        const p=point(e);const other=[...v.points.entries()].find(([id])=>id!==e.pointerId)?.[1];
        if(other){const before=midpoint(old,other),after=midpoint(p,other),d=distance(old,other);if(d>0)zoom(v.scale*distance(p,other)/d,before.x,before.y,after.x,after.y);}
        else{v.x+=p.x-old.x;v.y+=p.y-old.y;draw();}
        v.points.set(e.pointerId,{...old,...p,moved:old.moved||distance(old.start,p)>9});
    });
    function end(e){
        const p=v.points.get(e.pointerId);if(!p)return;v.points.delete(e.pointerId);
        if(e.type!=='pointerup'||p.moved||v.points.size||performance.now()-p.time>350){v.lastTap=null;return;}
        const now=performance.now(),at=point(e);
        if(v.lastTap&&now-v.lastTap.time<350&&distance(at,v.lastTap)<32){zoom(v.scale>1?1:2,at.x,at.y);v.lastTap=null;}
        else v.lastTap={...at,time:now};
    }
    stage.addEventListener('pointerup',end);stage.addEventListener('pointercancel',end);stage.addEventListener('lostpointercapture',end);
    dialog.addEventListener('keydown',e=>{
        if(e.key==='+'||e.key==='='){e.preventDefault();zoom(v.scale*1.5);}
        else if(e.key==='-'){e.preventDefault();zoom(v.scale/1.5);}
        else if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();v.x+=e.key==='ArrowLeft'?40:e.key==='ArrowRight'?-40:0;v.y+=e.key==='ArrowUp'?40:e.key==='ArrowDown'?-40:0;draw();}
    });
    window.addEventListener('resize',()=>{if(dialog.open)draw();});
    return v;
}
function openPhotoViewer(button,image){
    const v=photoViewer||(photoViewer=createPhotoViewer());if(v.dialog.open)return;
    v.closing=false;v.button=button;v.image=image;v.title.textContent=image.alt;v.stage.appendChild(image);image.classList.add('photo-viewer-image');
    document.body.classList.add('photo-viewer-open');v.dialog.showModal();
    history.pushState({...history.state,photoViewer:true},'');v.reset();v.close.focus({preventScroll:true});
}
async function saveOfferPhoto(o,blob,context){
    assertCurrent(context.revision,context.user.id);
    const path=photoPath(o.id);
    if(blob){
        if(blob.type!=='image/jpeg'||blob.size>PHOTO_MAX)throw new UserError('Foto inválida.');
        result(await db.storage.from(PHOTO_BUCKET).upload(path,blob,{contentType:'image/jpeg',upsert:true,cacheControl:'0'}));
    }
    assertCurrent(context.revision,context.user.id);
    result(await db.from('offers').update({image_url:blob?path:null}).eq('id',o.id).eq('business_id',o.business_id).select('id').single());
    assertCurrent(context.revision,context.user.id);
    if(!blob)result(await db.storage.from(PHOTO_BUCKET).remove([path]));
}
function editOfferPhoto(parent,o,revision){
    const details=document.createElement('details');details.className='photo-edit';parent.appendChild(details);text(details,'summary','Editar foto del producto');
    const picker=makePhotoPicker(details);
    const save=text(details,'button','Guardar foto');save.type='button';
    const remove=text(details,'button','Eliminar foto','secondary');remove.type='button';remove.hidden=!o.image_url;
    const run=async deleting=>{
        if(picker.busy||picker.locked)return;
        if(!deleting&&!picker.blob){message('Primero elige una foto.');return;}
        if(deleting&&!confirm('¿Eliminar la foto de esta oferta?'))return;
        picker.lock(true);save.disabled=remove.disabled=true;
        try{const owner=await identity('merchant');assertCurrent(revision,owner.user.id);await saveOfferPhoto(o,deleting?null:picker.blob,owner);picker.reset();await merchantOffers();message(deleting?'Foto eliminada.':'Foto guardada.');}
        catch(e){fail(e);}
        finally{picker.lock(false);save.disabled=remove.disabled=false;}
    };
    save.onclick=()=>run(false);remove.onclick=()=>run(true);
}

const cancellingOrders=new Set(),payingOrders=new Set();
async function ownedPendingOrder(id, context){
    if(!uuid(id)) throw new UserError('Pedido no válido.');
    const order=result(await db.from('orders').select('id,total_amount,status').eq('id',id).eq('customer_id',context.user.id).single());
    assertCurrent(context.revision,context.user.id);
    if(order?.id!==id||order.status!=='pending'||!validAmount(order.total_amount))
        throw new UserError('El pedido ya no está pendiente o su importe no es válido.');
    return order;
}
async function paymentRows(id, context){
    assertCurrent(context.revision,context.user.id);
    const rows=result(await db.from('payments').select('id,order_id,amount,status,orders!inner(customer_id)')
        .eq('order_id',id).eq('orders.customer_id',context.user.id));
    assertCurrent(context.revision,context.user.id);
    return validatePayments(rows,id,context.user.id);
}
function renderOrder(list,o,title,context=null){const c=card(list);text(c,'h3',title||'Oferta no disponible');text(c,'p','Cantidad: '+quantityLabel(o.quantity,o.sale_unit));text(c,'p','Número de reserva: '+o.id);text(c,'p','Total: '+money(o.total_amount),'price');const s=text(c,'span',statusLabel(o.status),'status');if(['pending','cancelled','canceled','expired'].includes(o.status))s.classList.add(o.status);if(context?.profile.role==='customer'&&o.status==='pending')addPaymentControls(c,o,true,context);if(TEST_PICKUP_ENABLED&&context&&o.status==='paid')addPickupControls(c,o,context);}
// Authorization, test eligibility and one-time consumption are enforced by the RPCs.
function addPickupControls(c,o,context){
    const isCustomer=context.profile.role==='customer';
    const area=document.createElement('div');c.appendChild(area);
    text(area,'p','RETIRO — MODO TEST','test');
    const info=text(area,'p','');info.setAttribute('role','status');info.dataset.pickupInfo='';
    const visibleCode=document.createElement('input');
    visibleCode.type='text';visibleCode.autocomplete='off';visibleCode.spellcheck=false;visibleCode.autocapitalize='none';visibleCode.dataset.pickupCode='';
    visibleCode.setAttribute('aria-label',isCustomer?'Tu código de retiro':'Código de retiro del cliente');
    visibleCode.placeholder=isCustomer?'Código de retiro':'Pega el código completo';visibleCode.readOnly=isCustomer;
    visibleCode.hidden=isCustomer;area.appendChild(visibleCode);
    const button=text(area,'button',isCustomer?'Mostrar código de retiro':'Validar retiro');
    const copy=isCustomer?text(area,'button','Copiar código'):null;
    if(copy){copy.dataset.pickupCopy='';copy.hidden=true;copy.onclick=async()=>{
        try{
            assertCurrent(context.revision,context.user.id);
            if(!uuid(visibleCode.value))return;
            await navigator.clipboard.writeText(visibleCode.value);
            assertCurrent(context.revision,context.user.id);info.textContent='Código copiado.';
        }catch(e){visibleCode.focus?.();visibleCode.select?.();info.textContent='Selecciona y copia el código manualmente.';}
    };}
    button.onclick=async()=>{
        if(button.disabled)return;
        button.disabled=true;
        const route=navigationRevision;
        try{
            assertCurrent(context.revision,context.user.id);
            const current=await identity(isCustomer?'customer':'merchant');
            assertCurrent(context.revision,current.user.id);
            if(route!==navigationRevision)return;
            if(current.user.id!==context.user.id||!uuid(o.id))throw new UserError('Pedido no válido.');
            if(isCustomer){
                const code=result(await db.rpc('issue_test_pickup_code',{p_order_id:o.id}));
                assertCurrent(context.revision,context.user.id);
                if(route!==navigationRevision)return;
                if(!uuid(code))throw new UserError('Retiro no disponible.');
                visibleCode.value=code;visibleCode.hidden=false;copy.hidden=false;
                info.textContent='Muestra este código solo al comercio en el momento de retirar tu pedido. Se puede usar una sola vez.';
            }else{
                const raw=visibleCode.value.trim().toLowerCase();
                const code=/^[0-9a-f]{32}$/.test(raw)?raw.replace(/^(........)(....)(....)(....)(............)$/,'$1-$2-$3-$4-$5'):raw;
                if(!uuid(code))throw new UserError('Introduce el código completo.');
                if(!confirm('¿Confirmas que entregaste este pedido al cliente?'))return;
                const accepted=result(await db.rpc('collect_test_pickup',{p_order_id:o.id,p_code:code}));
                assertCurrent(context.revision,context.user.id);
                if(route!==navigationRevision)return;
                if(accepted!==true)throw new UserError('Código inválido o retiro no disponible. Comprueba el horario de retiro.');
                visibleCode.value='';await merchantOrders(false);
                assertCurrent(context.revision,context.user.id);message('Retiro confirmado.');
            }
        }catch(e){
            if(context.revision===authRevision&&route===navigationRevision){
                if(isCustomer){visibleCode.value='';visibleCode.hidden=true;copy.hidden=true;}
                info.textContent=e instanceof UserError?e.message:'No se pudo verificar el retiro. Actualiza tus pedidos.';
            }
        }finally{button.disabled=false;}
    };
}
async function addPaymentControls(c,o,allowCancel,context){
    const area=document.createElement('div');c.appendChild(area);
    text(area,'p','WEBPAY — MODO DE PRUEBA. Sin cobro real.','test');
    const info=text(area,'p','Consultando estado del pago...');
    try{
        const rows=await paymentRows(o.id,context);
        const active=rows.find(p=>p.status!=='rejected');
        if(active){
            info.textContent='Existe un pago registrado. Consulta su estado antes de continuar.';
            const b=text(area,'button','Consultar estado del pago');
            b.onclick=()=>{
                try{assertCurrent(context.revision,context.user.id);location.assign('./payment-result.html?payment_id='+encodeURIComponent(active.id));}
                catch(e){fail(e);}
            };
            return;
        }
        info.textContent='';
        const b=text(area,'button','Pagar con Webpay (TEST)','webpay');
        const cancel=allowCancel?text(area,'button','Cancelar reserva','danger'):null;
        b.onclick=()=>startPayment(o,b,cancel,info,context);
        if(cancel)cancel.onclick=()=>cancelOrder(o,cancel,b,info,context);
    }catch(e){info.textContent='No se pudo verificar el pago. Actualiza Mis pedidos antes de continuar.';}
}
function refreshAfterOperation(info){
    info.textContent='No se pudo confirmar el resultado. Actualiza Mis pedidos y verifica el estado antes de repetir la operación.';
    const refresh=text(info.parentNode,'button','Actualizar Mis pedidos');
    refresh.onclick=loadOrders;
}
async function cancelOrder(o,b,pay,info,context){
    if(cancellingOrders.has(o.id)||payingOrders.has(o.id)||o.status!=='pending'||!uuid(o.id))return;
    if(!confirm('¿Estás seguro de que deseas cancelar esta reserva?'))return;
    cancellingOrders.add(o.id);b.disabled=true;if(pay)pay.disabled=true;b.textContent='Cancelando...';
    try{
        assertCurrent(context.revision,context.user.id);
        const current=await identity('customer');
        assertCurrent(context.revision,current.user.id);
        await ownedPendingOrder(o.id,current);
        if((await paymentRows(o.id,current)).some(p=>p.status!=='rejected'))
            throw new UserError('Existe un pago en proceso. Consulta su estado.');
        if(result(await db.rpc('cancel_order',{p_order_id:o.id}))!==true)
            throw new UserError('No se pudo cancelar la reserva.');
        assertCurrent(context.revision,context.user.id);
        o.status='cancelled';
        const loaded=await loadOrders();
        assertCurrent(context.revision,context.user.id);
        message(loaded?'✅ Reserva cancelada correctamente. El stock ha sido restaurado.':'Reserva cancelada. Actualiza tus pedidos.');
    }catch(e){if(context.revision===authRevision){refreshAfterOperation(info);fail(e);}}
    finally{cancellingOrders.delete(o.id);}
}
async function startPayment(o,b,cancel,info,context){
    if(payingOrders.has(o.id)||cancellingOrders.has(o.id)||!uuid(o.id))return;
    if(!confirm('¿Continuar a Webpay TEST? No se realizará un cobro real.'))return;
    const paymentNavigation=navigationRevision;
    payingOrders.add(o.id);b.disabled=true;if(cancel)cancel.disabled=true;b.textContent='Preparando Webpay...';
    try{
        assertCurrent(context.revision,context.user.id);
        const current=await identity('customer');
        assertCurrent(context.revision,current.user.id);
        const order=await ownedPendingOrder(o.id,current);
        if((await paymentRows(o.id,current)).some(p=>p.status!=='rejected'))
            throw new UserError('Ya existe un pago. Consulta su estado.');
        const {session}=result(await db.auth.getSession());
        assertCurrent(context.revision,context.user.id);
        if(!session?.access_token||session.user.id!==current.user.id)
            throw new UserError('Inicia sesión nuevamente.');
        if(paymentNavigation!==navigationRevision)throw new UserError('La pantalla cambió. Consulta Mis pedidos.');
        const p=await withTimeout(async signal=>{
            const response=await fetch(URL_DB+'/functions/v1/webpay-create',{
                method:'POST',redirect:'error',cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal,
                headers:{Authorization:'Bearer '+session.access_token,apikey:PUBLIC_KEY,'Content-Type':'application/json'},
                body:JSON.stringify({order_id:order.id})});
            if(!response.ok)throw new UserError('No se pudo iniciar Webpay. Consulta el estado de tu pedido.');
            return await response.json();
        });
        const target=validatePaymentResponse(p,order);
        if(paymentNavigation!==navigationRevision)throw new UserError('La pantalla cambió. Consulta Mis pedidos antes de volver a pagar.');
        assertCurrent(context.revision,context.user.id);
        const form=document.createElement('form');
        form.method='POST';form.action=target;
        const token=document.createElement('input');token.type='hidden';token.name='token_ws';token.value=p.token;
        form.appendChild(token);document.body.appendChild(form);form.submit();
    }catch(e){
        if(context.revision===authRevision){if(paymentNavigation===navigationRevision){refreshAfterOperation(info);b.textContent='Pago sin confirmar';fail(e);}else message('Consulta Mis pedidos para verificar el estado del pago.');}
    }finally{payingOrders.delete(o.id);}
}
let nearbyPosition=null,nearbyRevision=0,offerRows=[],offersReady=false,offerLoadRevision=0;
function resetNearby(){
    AntiGaspiMap.clear();if(el('mapToggle'))el('mapToggle').disabled=true;
    nearbyPosition=null;nearbyRevision++;offerLoadRevision++;offerRows=[];offersReady=false;
    const f=el('cityFilter');if(f)f.value='';
    if(el('nearbyNotice')){el('nearbyNotice').hidden=true;el('nearbyNotice').textContent='';}
    const status=el('geoStatus');if(status)status.textContent='Tu ubicación no se guarda ni se envía. Puedes buscar por ciudad sin compartirla.';
    if(el('nearbyButton'))el('nearbyButton').disabled=false;
    if(el('clearLocation'))el('clearLocation').hidden=true;
    el('radiusPanel').hidden=true;el('radiusFilter').value='0';
}
function getDeviceLocation(success,failure){
    if(!navigator.geolocation){failure();return;}
    navigator.geolocation.getCurrentPosition(p=>{
        const point=AntiGaspiGeo.parse(p.coords.latitude,p.coords.longitude);
        if(point)success(point,p.coords.accuracy);else failure();
    },failure,{enableHighAccuracy:false,timeout:15000,maximumAge:0});
}
function useNearby(){
    const revision=++nearbyRevision;
    const status=el('geoStatus'),b=el('nearbyButton');
    b.disabled=true;status.textContent='Buscando tu ubicación…';
    getDeviceLocation((point,accuracy)=>{
        if(revision!==nearbyRevision||el('offers').hidden)return;
        nearbyPosition=point;b.disabled=false;el('clearLocation').hidden=false;el('radiusPanel').hidden=false;
        status.textContent='Ordenado por distancia aproximada en línea recta. Los comercios sin ubicación aparecen al final.'+(accuracy>1000?' Tu señal tiene baja precisión.':'');
        renderOfferResults();
    },()=>{
        if(revision!==nearbyRevision||el('offers').hidden)return;
        b.disabled=false;status.textContent='No se pudo acceder a tu ubicación. Puedes buscar por ciudad.';
    });
}
function addBusinessLocation(c,b,revision){
    const area=document.createElement('details');area.className='location-editor';c.appendChild(area);
    text(area,'summary','Ubicación del comercio');
    text(area,'p','Publica solo la ubicación de tu local. Será visible para clientes cuando el comercio esté activo.');
    const fields=document.createElement('div');fields.className='coordinate-fields';area.appendChild(fields);
    function coordinate(label,value){const wrap=document.createElement('div');fields.appendChild(wrap);const l=text(wrap,'label',label);const input=document.createElement('input');input.type='number';input.step='any';input.inputMode='decimal';input.setAttribute('aria-label',label);input.value=value??'';l.appendChild(input);return input;}
    const lat=coordinate('Latitud',b.latitude),lon=coordinate('Longitud',b.longitude);
    const gps=text(area,'button','Usar GPS del local','secondary'),save=text(area,'button','Guardar ubicación'),remove=text(area,'button','Quitar ubicación','secondary');
    const info=text(area,'p','');info.setAttribute('role','status');let request=0;
    gps.onclick=()=>{
        const nonce=++request;gps.disabled=true;info.textContent='Buscando ubicación…';
        getDeviceLocation((p,acc)=>{if(nonce!==request||revision!==authRevision||!area.isConnected)return;lat.value=p.latitude;lon.value=p.longitude;gps.disabled=false;info.textContent='Revisa las coordenadas antes de guardar.'+(acc>100?' Precisión aproximada: '+Math.round(acc)+' m.':'');},()=>{if(nonce!==request||revision!==authRevision||!area.isConnected)return;gps.disabled=false;info.textContent='GPS no disponible. Introduce las coordenadas manualmente.';});
    };
    async function update(removeLocation){
        if(save.disabled)return;
        const p=removeLocation?{latitude:null,longitude:null}:AntiGaspiGeo.parse(lat.value,lon.value);
        if(!p){info.textContent='Introduce una latitud y longitud válidas.';return;}
        if(!confirm(removeLocation?'¿Quitar la ubicación pública del comercio?':'¿Confirmas que estas coordenadas corresponden a tu local y autorizas su publicación?'))return;
        ++request;gps.disabled=save.disabled=remove.disabled=true;
        try{assertCurrent(revision);const current=await identity('merchant');assertCurrent(revision,current.user.id);
            result(await db.from('businesses').update(p).eq('id',b.id).eq('owner_id',current.user.id).select('id').single());
            assertCurrent(revision,current.user.id);lat.value=p.latitude??'';lon.value=p.longitude??'';info.textContent=removeLocation?'Ubicación eliminada.':'Ubicación guardada.';
        }catch(e){info.textContent='No se pudo guardar la ubicación.';}finally{gps.disabled=save.disabled=remove.disabled=false;}
    }
    save.onclick=()=>update(false);remove.onclick=()=>update(true);
}
async function loadOffers(mode='push'){
    show('offers',mode);if(mode==='replace')el('cityFilter').value=cityDraft;const list=el('offerList');const revision=++offerLoadRevision;offersReady=false;AntiGaspiMap.clear();el('mapToggle').disabled=true;list.textContent='Cargando ofertas...';
    try{
        const rows=result(await db.from('offers').select('id,title,description,original_price,sale_price,quantity,sale_unit,pickup_start,pickup_end,created_at,image_url,businesses!inner(id,is_active,name,address,city,latitude,longitude)').eq('businesses.is_active',true).eq('is_active',true).gt('quantity',0).gt('pickup_end',new Date().toISOString()));
        if(revision!==offerLoadRevision||el('offers').hidden)return;
        offerRows=rows;offersReady=true;renderOfferResults();
    }catch(e){if(revision===offerLoadRevision){list.textContent='';fail(e);}}
}
function renderOfferResults(){
    if(!offersReady||el('offers').hidden)return;
    const list=el('offerList');list.textContent='';
    const ranked=AntiGaspiGeo.rank(offerRows,val('cityFilter'),nearbyPosition,val('radiusFilter'));
    el('mapToggle').disabled=false;AntiGaspiMap.update(ranked);
    const news=AntiGaspiNotifications.nearbyNew(ranked);
    if(nearbyPosition&&deviceAlertsCurrent(deviceAlerts))void checkDeviceNearbyAlerts(deviceAlerts,AntiGaspiNotifications.nearbyNew(AntiGaspiGeo.rank(offerRows,'',nearbyPosition)));const notice=el('nearbyNotice');notice.hidden=!nearbyPosition||news.length===0;notice.textContent=notice.hidden?'':news.length===1?'¡Hay una oferta nueva a 5 km o menos de ti!':'¡Hay '+news.length+' ofertas nuevas a 5 km o menos de ti!';
    if(!ranked.length)text(list,'p','No hay ofertas disponibles para esta búsqueda.');
    ranked.forEach(({o,km})=>{const c=card(list);c.id='offer-'+o.id;c.tabIndex=-1;addOfferPhoto(c,o);text(c,'h2',o.title);text(c,'p',o.description||'');const merchant=o.businesses;if(merchant){text(c,'p',merchant.name+' · '+merchant.city);text(c,'p',merchant.address);if(km!==null)text(c,'p','A '+km.toLocaleString('es-CL',{maximumFractionDigits:1})+' km en línea recta','distance');if(AntiGaspiGeo.valid(merchant.latitude,merchant.longitude)){const link=text(c,'a','Ver ubicación en mapa','location-link');link.href='https://www.openstreetmap.org/?mlat='+encodeURIComponent(merchant.latitude)+'&mlon='+encodeURIComponent(merchant.longitude)+'#map=17/'+merchant.latitude+'/'+merchant.longitude;link.target='_blank';link.rel='noopener noreferrer';}const destination=AntiGaspiGeo.directions(merchant);if(destination){const route=text(c,'a','Cómo llegar al comercio','location-link');route.href=destination;route.target='_blank';route.rel='noopener noreferrer';}text(c,'p','Retiro en tienda','status');}const saved=renderPrices(c,o);text(c,'p','Disponibles: '+quantityLabel(o.quantity,o.sale_unit));text(c,'p','Retiro desde: '+date(o.pickup_start));text(c,'p','Retiro hasta: '+date(o.pickup_end));text(c,'label','Cantidad ('+SALE_UNITS[saleUnit(o.sale_unit)].plural+')');const q=document.createElement('input');q.type='number';q.min='1';q.max=String(o.quantity);q.step='1';q.value='1';q.setAttribute('aria-label','Cantidad ('+SALE_UNITS[saleUnit(o.sale_unit)].plural+')');c.appendChild(q);const total=text(c,'p','Total estimado: '+money(o.sale_price),'price'),ts=text(c,'p','Ahorro total: '+money(saved),'total-savings');ts.hidden=saved<=0;const b=text(c,'button','Reservar ahora');q.oninput=()=>{const n=Number(q.value),valid=Number.isSafeInteger(n)&&n>=1&&n<=o.quantity&&validAmount(n*o.sale_price);b.disabled=!valid;total.textContent=valid?'Total estimado: '+money(n*o.sale_price):'Cantidad inválida';ts.hidden=!valid||saved<=0;if(valid)ts.textContent='Ahorro total: '+money(n*saved);};b.onclick=()=>reserve(o,q,b);});
}

let reservationBusy=false;
async function reserve(o,q,b){
    if(reservationBusy)return;
    const n=Number(q.value);
    if(!uuid(o.id)||!Number.isSafeInteger(n)||n<1||n>o.quantity||!validAmount(n*o.sale_price)){message('Cantidad inválida.');return;}
    reservationBusy=true;b.disabled=true;q.disabled=true;
    let context, attempted=false;const routeRevision=navigationRevision;
    try{
        context=await identity('customer');
        if(routeRevision!==navigationRevision)return;
        if(!confirm('¿Confirmar reserva de '+quantityLabel(n,o.sale_unit)+' por '+money(n*o.sale_price)+'?'))return;
        assertCurrent(context.revision,context.user.id);
        attempted=true;
        const reservedId=result(await db.rpc('reserve_offer_with_unit',{p_offer_id:o.id,p_quantity:n,p_sale_unit:saleUnit(o.sale_unit)}));
        assertCurrent(context.revision,context.user.id);
        if(!uuid(reservedId))throw new UserError('No se pudo confirmar la reserva.');
        const r=result(await db.from('orders').select('id,quantity,sale_unit,total_amount,status').eq('id',reservedId).eq('customer_id',context.user.id).single());
        assertCurrent(context.revision,context.user.id);
        if(r?.id!==reservedId||!validAmount(r.total_amount))throw new UserError('No se pudo confirmar la reserva.');
        if(routeRevision!==navigationRevision){message('Reserva registrada. Consulta Mis pedidos.');return;}
        show('confirmation');
        const c=el('orderDetails');c.textContent='';
        text(c,'h3',o.title);text(c,'p','Cantidad: '+quantityLabel(r.quantity,r.sale_unit));text(c,'p','Número de reserva: '+reservedId);
        text(c,'p','Total: '+money(r.total_amount),'price');
        el('confirmationStatus').textContent=r.status==='pending'?'Tu pedido está pendiente de pago.':'Estado: '+statusLabel(r.status);
        if(r.status==='pending')await addPaymentControls(c,r,false,context);
    }catch(e){
        if(!context||context.revision===authRevision){
            fail(e);
            if(attempted&&routeRevision===navigationRevision){await loadOrders();if(context.revision===authRevision)message('La reserva no se pudo confirmar. Revisa Mis pedidos antes de reservar otra vez.');}
        }
    }finally{reservationBusy=false;b.disabled=false;q.disabled=false;}
}
async function loadOrders(mode='push'){
    show('orders',mode);const list=el('ordersList');list.textContent='Cargando pedidos...';
    try{
        const context=await identity('customer');
        const rows=result(await db.from('orders').select('id,offer_id,quantity,sale_unit,total_amount,status,offers(title)')
            .eq('customer_id',context.user.id).order('created_at',{ascending:false}));
        assertCurrent(context.revision,context.user.id);
        list.textContent='';text(list,'p','Total de pedidos: '+rows.length);
        if(!rows.length)text(list,'p','Todavía no tienes pedidos.');
        rows.forEach(o=>renderOrder(list,o,o.offers?.title,context));return true;
    }catch(e){list.textContent='';fail(e);return false;}
}
let notificationRun=0,notificationTimer=null,notificationBusy=false,notificationContext=null,notificationAlerts=[];
const notificationRead=new Set();
function stopNotifications(){
    notificationRun++;if(notificationTimer!==null)clearTimeout(notificationTimer);
    notificationTimer=null;notificationBusy=false;notificationContext=null;notificationAlerts=[];
    const list=el('notificationList');if(list)list.textContent='';
    if(el('clientInboxPanel')){el('clientInboxPanel').hidden=true;el('clientPairResult').hidden=true;el('clientPairCode').value='';el('clientPair').disabled=false;for(const id of ['clientPairStatus','clientInboxStatus','clientInboxList'])el(id).textContent='';}
    const status=el('notificationStatus');if(status)status.textContent='';
}
function clearNotifications(){stopNotifications();stopDeviceAlerts();notificationRead.clear();}
function notificationCurrent(run,context){
    return run===notificationRun&&context===notificationContext&&context.revision===authRevision&&context.user.id===authUserId&&!el('notifications').hidden;
}
async function openNotifications(mode='push'){
    stopNotifications();show('notifications',mode);const run=notificationRun;
    el('notificationStatus').textContent='Cargando avisos…';el('refreshNotifications').disabled=true;el('readNotifications').disabled=true;
    try{const context=await identity();if(run!==notificationRun||el('notifications').hidden)return;
        notificationContext=context;el('clientInboxPanel').hidden=context.profile.role!=='customer';renderDeviceAlertControls();await refreshNotifications();
    }catch(e){if(run===notificationRun){el('notificationStatus').textContent='No se pudieron cargar los avisos. Vuelve a tu cuenta.';}}
}
async function readNotificationOrders(context){
    const {user,profile,revision}=context;assertCurrent(revision,user.id);
    if(profile.role==='customer'){
        const rows=result(await db.from('orders').select('id,offer_id,status,created_at,offers(title,pickup_start,pickup_end)').eq('customer_id',user.id).order('created_at',{ascending:false}));
        assertCurrent(revision,user.id);return rows;
    }
    const businesses=await ownBusinesses();assertCurrent(revision,user.id);
    if(!businesses.length)return [];
    const offers=result(await db.from('offers').select('id,title,pickup_start,pickup_end').in('business_id',businesses.map(b=>b.id)));assertCurrent(revision,user.id);
    if(!offers.length)return [];
    const rows=result(await db.from('orders').select('id,offer_id,status,created_at').in('offer_id',offers.map(o=>o.id)).order('created_at',{ascending:false}));assertCurrent(revision,user.id);
    return rows.map(o=>({...o,offers:offers.find(f=>f.id===o.offer_id)}));
}
function renderNotifications(){
    const list=el('notificationList');list.textContent='';
    const unread=notificationAlerts.filter(n=>!notificationRead.has(n.id)).length;
    el('notificationStatus').textContent=notificationAlerts.length?unread+' sin leer · '+notificationAlerts.length+' avisos':'No tienes avisos por ahora.';
    el('readNotifications').disabled=!unread;
    notificationAlerts.forEach(n=>{
        const c=card(list);c.classList.add('notification-card',n.kind);
        if(!notificationRead.has(n.id))c.classList.add('unread');
        const title=document.createElement('div');title.className='notification-heading';c.appendChild(title);text(title,'h3',n.title);
        if(!notificationRead.has(n.id))text(title,'span','Sin leer','notification-dot');
        text(c,'p',n.detail);
        if(n.pickupEnd)text(c,'p','Retira antes de: '+date(n.pickupEnd),'notification-time');
        if(!notificationRead.has(n.id)){const b=text(c,'button','Marcar como leído','notification-read');b.onclick=()=>{notificationRead.add(n.id);renderNotifications();};}
    });
}
function markNotificationsRead(){notificationAlerts.forEach(n=>notificationRead.add(n.id));renderNotifications();}
async function refreshNotifications(){
    const context=notificationContext,run=notificationRun;
    if(!context||notificationBusy||!notificationCurrent(run,context))return;
    notificationBusy=true;if(notificationTimer!==null)clearTimeout(notificationTimer);notificationTimer=null;
    el('refreshNotifications').disabled=true;
    try{
        const [rows]=await Promise.all([readNotificationOrders(context),loadClientInbox(run,context)]);if(!notificationCurrent(run,context))return;
        notificationAlerts=AntiGaspiNotifications.orderAlerts(rows,context.profile.role);
        renderNotifications();
        if(deviceAlertsCurrent(deviceAlerts))await checkDeviceOrderAlerts(deviceAlerts,notificationAlerts);
    }catch(e){
        if(notificationCurrent(run,context)){notificationAlerts=[];el('notificationList').textContent='';el('readNotifications').disabled=true;el('notificationStatus').textContent='No se pudieron verificar los avisos. Actualiza para reintentar.';}
    }finally{
        if(notificationCurrent(run,context)){
            notificationBusy=false;el('refreshNotifications').disabled=false;
            notificationTimer=setTimeout(()=>{if(!document.hidden)refreshNotifications();},60000);
        }
    }
}
async function loadClientInbox(run,context){
    if(context.profile.role!=='customer'||!notificationCurrent(run,context))return;
    try{const r=await db.from('communication_inbox_test').select('campaign_id,title,body,delivered_at').order('delivered_at',{ascending:false}).limit(50);
        if(!notificationCurrent(run,context))return;if(r.error)throw Error();
        const list=el('clientInboxList');list.replaceChildren();el('clientInboxStatus').textContent=r.data.length?'Avisos TEST recibidos: '+r.data.length:'No tienes comunicaciones TEST por ahora.';
        for(const n of r.data){const c=card(list);c.classList.add('notification-card');text(c,'h3',n.title+' · TEST');text(c,'p',n.body);text(c,'p','Recibido en la app: '+date(n.delivered_at),'notification-time');}
    }catch{if(notificationCurrent(run,context)){el('clientInboxList').replaceChildren();el('clientInboxStatus').textContent='No se pudieron cargar las comunicaciones TEST.';}}
}
async function createClientPair(){
    const context=notificationContext,run=notificationRun;if(!context||context.profile.role!=='customer'||!notificationCurrent(run,context)||el('clientPair').disabled)return;
    el('clientPair').disabled=true;el('clientPairResult').hidden=true;el('clientPairCode').value='';el('clientPairStatus').textContent='Generando código…';
    try{const r=await db.rpc('communication_pair_client_test');if(!notificationCurrent(run,context))return;if(r.error||typeof r.data!=='string'||!(/^[0-9a-f-]{36}$/i.test(r.data)))throw Error();
        el('clientPairCode').value=r.data;el('clientPairResult').hidden=false;el('clientPairStatus').textContent='Código válido por 15 minutos y un único envío TEST.';
    }catch{if(notificationCurrent(run,context))el('clientPairStatus').textContent='No se pudo generar el código. Comprueba la conexión.';}
    finally{if(notificationCurrent(run,context))el('clientPair').disabled=false;}
}
async function copyClientPair(){
    const context=notificationContext,run=notificationRun;if(!context||!notificationCurrent(run,context))return;const input=el('clientPairCode');if(!input.value)return;
    try{await navigator.clipboard.writeText(input.value);if(notificationCurrent(run,context))el('clientPairStatus').textContent='Código copiado. Pégalo en Enterprise.';}
    catch{if(notificationCurrent(run,context)){input.focus();input.select();el('clientPairStatus').textContent='Selecciona y copia el código manualmente.';}}
}
// Device notices are opt-in for the current signed-in session only. No push subscription or GPS is stored.
let deviceAlerts=null,deviceAlertTimer=null,deviceEnableRun=0,deviceEnableBusy=false;
function deviceSupport(){
    return typeof Notification!=='undefined'&&'serviceWorker' in navigator&&window.isSecureContext===true;
}
function deviceAlertsCurrent(state){
    return !!state&&state===deviceAlerts&&state.context.revision===authRevision&&state.context.user.id===authUserId;
}
function renderDeviceAlertControls(status){
    const active=deviceAlertsCurrent(deviceAlerts),supported=deviceSupport();
    el('enableDeviceAlerts').disabled=!notificationContext||!supported||active||deviceEnableBusy;
    el('testDeviceAlert').disabled=!active;
    el('disableDeviceAlerts').disabled=!active;
    if(status!==undefined)el('deviceAlertStatus').textContent=status;
    else el('deviceAlertStatus').textContent=active?'Avisos activados durante esta sesión.':supported?'Los avisos del teléfono están desactivados.':'Este navegador no admite avisos del teléfono.';
}
async function deviceRegistration(){
    const scope=new URL('./index.html',location.href).href;
    const reg=await navigator.serviceWorker.getRegistration(scope);
    if(!reg?.active||reg.scope!==scope||typeof reg.showNotification!=='function')throw Error('Worker not ready');
    return reg;
}
function stopDeviceAlerts(){
    deviceEnableRun++;deviceEnableBusy=false;deviceAlerts=null;
    if(deviceAlertTimer!==null)clearTimeout(deviceAlertTimer);deviceAlertTimer=null;
    if(el('enableDeviceAlerts')){el('enableDeviceAlerts').disabled=true;el('testDeviceAlert').disabled=true;el('disableDeviceAlerts').disabled=true;el('deviceAlertStatus').textContent='Los avisos del teléfono están desactivados.';}
}
async function sendDeviceNotice(state,kind){
    if(!deviceAlertsCurrent(state)||!deviceSupport()||Notification.permission!=='granted'||document.hidden)return false;
    try{
        const reg=await deviceRegistration();
        if(!deviceAlertsCurrent(state)||document.hidden||Notification.permission!=='granted')return false;
        await reg.showNotification('AntiGaspi Chile · TEST',{body:AntiGaspiNotifications.deviceMessage(kind),tag:'antigaspi-device-test',icon:new URL('./assets/ag-icon-192.png',location.href).href});
        return deviceAlertsCurrent(state);
    }catch(e){if(deviceAlertsCurrent(state))renderDeviceAlertControls('No se pudo mostrar el aviso. Revisa los permisos y vuelve a intentar.');return false;}
}
async function checkDeviceOrderAlerts(state,alerts){
    if(!deviceAlertsCurrent(state)||document.hidden)return;
    const fresh=state.tracker.orders(alerts);
    if(fresh.length)await sendDeviceNotice(state,fresh.some(a=>a.kind==='pickup')?'pickup':'order');
}
async function checkDeviceNearbyAlerts(state,rows){
    if(!deviceAlertsCurrent(state)||document.hidden)return;
    if(state.tracker.nearby(rows).length)await sendDeviceNotice(state,'nearby');
}
function scheduleDeviceAlerts(state){
    if(!deviceAlertsCurrent(state))return;
    if(deviceAlertTimer!==null)clearTimeout(deviceAlertTimer);
    deviceAlertTimer=setTimeout(()=>{deviceAlertTimer=null;void pollDeviceAlerts(state);},60000);
}
async function pollDeviceAlerts(state){
    if(!deviceAlertsCurrent(state)||state.busy||document.hidden)return;
    if(!deviceSupport()||Notification.permission!=='granted'){stopDeviceAlerts();renderDeviceAlertControls('Permiso de avisos retirado.');return;}
    state.busy=true;
    try{
        // The notification screen already refreshes its own orders. Avoid duplicate requests there.
        if(el('notifications').hidden){
            const rows=await readNotificationOrders(state.context);
            if(deviceAlertsCurrent(state))await checkDeviceOrderAlerts(state,AntiGaspiNotifications.orderAlerts(rows,state.context.profile.role));
        }
    }catch(e){/* Network errors must not create fake notifications. */}
    finally{state.busy=false;if(deviceAlertsCurrent(state))scheduleDeviceAlerts(state);}
}
async function enableDeviceAlerts(){
    const context=notificationContext;
    if(!context||!deviceSupport()||deviceEnableBusy||deviceAlertsCurrent(deviceAlerts))return;
    const run=++deviceEnableRun;
    deviceEnableBusy=true;renderDeviceAlertControls('Solicitando permiso…');
    try{
        // Request synchronously from the click, before any network await.
        const permission=await Notification.requestPermission();
        if(run!==deviceEnableRun||context!==notificationContext||el('notifications').hidden)return;
        assertCurrent(context.revision,context.user.id);
        if(permission!=='granted'){renderDeviceAlertControls('Permiso no concedido. Puedes cambiarlo en los ajustes del navegador.');return;}
        await deviceRegistration();
        if(run!==deviceEnableRun||context!==notificationContext||el('notifications').hidden)return;
        assertCurrent(context.revision,context.user.id);
        const state={context,tracker:AntiGaspiNotifications.deviceTracker(),busy:false};
        deviceAlerts=state;
        if(!notificationBusy)await refreshNotifications();
        if(!deviceAlertsCurrent(state))return;
        renderDeviceAlertControls('Avisos activados durante esta sesión. Envía un aviso de prueba para comprobarlos.');
        scheduleDeviceAlerts(state);
    }catch(e){if(run===deviceEnableRun)renderDeviceAlertControls('No se pudieron activar los avisos. Abre la aplicación instalada y vuelve a intentar.');}
    finally{if(run===deviceEnableRun){deviceEnableBusy=false;el('enableDeviceAlerts').disabled=!notificationContext||!deviceSupport()||deviceAlertsCurrent(deviceAlerts);}}
}
function bindNavigation(){
    const actions={offers:loadOffers,'signup-customer':()=>openSignup('customer'),
        'signup-merchant':()=>openSignup('merchant'),login:()=>show('login'),account,
        home:()=>show('home'),notifications:openNotifications,orders:loadOrders,logout,businesses:loadBusinesses,publish:openOfferForm,
        'merchant-offers':merchantOffers,'merchant-orders':()=>merchantOrders(false),'merchant-sales':()=>merchantOrders(true)};
    document.querySelectorAll('button[data-action]').forEach(b=>{
        const action=actions[b.dataset.action];
        if(action)b.addEventListener('click',action);
    });
}
function init(){
    db=window.supabase.createClient(URL_DB,PUBLIC_KEY);
    AntiGaspiMap.bind();show('home','replace');window.addEventListener('popstate',event=>{if(photoViewer?.dialog.open){closePhotoViewer(false);return;}restoreNavigation(event.state);});bindNavigation();el('refreshNotifications').addEventListener('click',refreshNotifications);el('clientPair').addEventListener('click',createClientPair);el('clientPairCopy').addEventListener('click',copyClientPair);el('readNotifications').addEventListener('click',markNotificationsRead);el('enableDeviceAlerts').addEventListener('click',enableDeviceAlerts);el('disableDeviceAlerts').addEventListener('click',()=>{stopDeviceAlerts();renderDeviceAlertControls('Avisos desactivados.');});el('testDeviceAlert').addEventListener('click',async()=>{const state=deviceAlerts;if(await sendDeviceNotice(state,'test')&&deviceAlertsCurrent(state))renderDeviceAlertControls('Aviso de prueba enviado al teléfono.');});el('refreshOffers').addEventListener('click',loadOffers);document.addEventListener('visibilitychange',()=>{if(!document.hidden){if(!el('notifications').hidden)refreshNotifications();if(deviceAlertsCurrent(deviceAlerts))void pollDeviceAlerts(deviceAlerts);}});el('cityFilter').addEventListener('input',renderOfferResults);el('radiusFilter').addEventListener('change',renderOfferResults);el('nearbyButton').addEventListener('click',useNearby);el('clearLocation').addEventListener('click',()=>{nearbyPosition=null;nearbyRevision++;el('nearbyButton').disabled=false;el('clearLocation').hidden=true;el('radiusPanel').hidden=true;el('radiusFilter').value='0';el('geoStatus').textContent='Ubicación eliminada de esta sesión.';renderOfferResults();});el('originalPrice').addEventListener('input',updateDiscountPreview);el('salePrice').addEventListener('input',updateDiscountPreview);el('saleUnit').addEventListener('change',updateDiscountPreview);
bindForm('signupForm',async()=>{const data=result(await db.auth.signUp({email:val('signupEmail'),password:el('signupPassword').value,options:{emailRedirectTo:location.origin+location.pathname.replace(/index\.html$/,''),data:{full_name:val('fullName'),role:val('role')}}}));el('signupForm').reset();if(data.session)await account();else message('Revisa tu correo para confirmar tu cuenta.');});
bindForm('loginForm',async()=>{result(await db.auth.signInWithPassword({email:val('loginEmail'),password:el('loginPassword').value}));el('loginForm').reset();await account();});
bindForm('businessForm',async()=>{const {user,revision}=await identity('merchant');assertCurrent(revision,user.id);result(await db.from('businesses').insert({owner_id:user.id,name:val('businessName'),description:val('businessDescription'),address:val('businessAddress'),city:val('businessCity'),is_active:false}));assertCurrent(revision,user.id);el('businessForm').reset();await loadBusinesses();message('Comercio registrado. Pendiente de aprobación.');});
bindForm('offerForm',async()=>{const revision=authRevision,rows=await ownBusinesses(),business=rows.find(b=>b.id===val('offerBusiness')&&b.is_active);assertCurrent(revision);if(!business)throw new UserError('Comercio no autorizado.');const unit=val('saleUnit');if(!Object.prototype.hasOwnProperty.call(SALE_UNITS,unit))throw new UserError('Modalidad de venta inválida.');const original=Number(val('originalPrice')),sale=Number(val('salePrice')),quantity=Number(val('offerQuantity')),start=new Date(val('pickupStart')),end=new Date(val('pickupEnd'));if(![original,sale,quantity].every(n=>Number.isSafeInteger(n)&&n>0&&n<=2147483647)||sale>=original)throw new UserError('Revisa los precios y la cantidad.');if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||end<=start||end<=new Date())throw new UserError('Horario de retiro inválido.');if(publishPhoto?.busy)throw new UserError('Espera hasta que la foto esté lista.');const blob=publishPhoto?.blob;publishPhoto?.lock(true);let photoFailed=false;try{const payload={business_id:business.id,title:val('offerTitle'),description:val('offerDescription'),original_price:original,sale_price:sale,quantity,sale_unit:unit,pickup_start:start.toISOString(),pickup_end:end.toISOString(),is_active:true};const q=db.from('offers').insert(payload);const created=result(await (blob?q.select('id,business_id').single():q));assertCurrent(revision);if(blob){try{await saveOfferPhoto(created,blob,{revision,user:{id:authUserId}});}catch(e){photoFailed=true;}}assertCurrent(revision);publishPhoto?.reset();el('offerForm').reset();updateDiscountPreview();await merchantOffers();message(photoFailed?'Oferta publicada sin foto. Puedes añadirla desde Mis ofertas.':'Oferta publicada correctamente.');}finally{publishPhoto?.lock(false);}});
db.auth.onAuthStateChange((event,session)=>{
        const next=session?.user?.id??null;
        const previous=authUserId;
        if(previous!==undefined&&previous!==next){
            authRevision++;clearPrivate();show('home','replace');cityDraft='';
        }else if(next===null){clearPrivate();if(event==='SIGNED_OUT'){show('home','replace');cityDraft='';}}
        authUserId=next;
        el('accountButton').hidden=!next;
    });
}
try{init();}catch(e){message('No se pudo iniciar AntiGaspi. Actualiza la página.');}
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});

/* TEST analytics: opt-in account-level confirmation only; no device identifier. */
function addInstallConfirmation(parent,context){
 const area=document.createElement('div');area.className='install-confirmation';parent.appendChild(area);
 text(area,'h3','Estadísticas de instalación (opcional)');
 text(area,'p','Puedes confirmar voluntariamente la instalación para contar tu cuenta una sola vez en estadísticas agregadas. No se registra tu dispositivo ni ubicación.');
 const status=text(area,'p','','photo-status');status.setAttribute('role','status');
 const installed=installObserved||window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
 const accept=text(area,'button','Confirmar instalación','secondary');accept.type='button';accept.hidden=!installed;
 const remove=text(area,'button','Retirar confirmación','secondary');remove.type='button';
 if(!installed)status.textContent='Abre AntiGaspi desde tu pantalla de inicio para confirmar la instalación.';
 async function change(value){
  accept.disabled=true;remove.disabled=true;
  try{assertCurrent(context.revision,context.user.id);const r=await db.rpc('antigaspi_install_confirmation',{p_confirm:value});assertCurrent(context.revision,context.user.id);if(r.error||r.data!==value)throw Error();if(status.isConnected)status.textContent=value?'Instalación confirmada. ¡Gracias!':'Confirmación retirada.';}
  catch{if(status.isConnected)status.textContent='No se pudo actualizar la confirmación.';}
  finally{accept.disabled=false;remove.disabled=false;}
 }
 accept.addEventListener('click',()=>change(true));remove.addEventListener('click',()=>change(false));
}

/* Confidential merchant dossier – TEST only, never upload genuine personal documents here. */
const VERIFY_BUCKET='business-verification-test',VERIFY_MAX=2097152;
const VERIFY_LABEL={draft:'Borrador',pending:'Pendiente de revisión',approved:'Aprobado',rejected:'Rechazado',abandoned:'Anulado'};
async function verificationMime(file){
    if(!file||file.size<5||file.size>VERIFY_MAX)throw new UserError('Elige un PDF, JPG o PNG de hasta 2 MB.');
    const a=new Uint8Array(await file.slice(0,8).arrayBuffer());
    if(a[0]===37&&a[1]===80&&a[2]===68&&a[3]===70&&a[4]===45)return 'application/pdf';
    if(a[0]===255&&a[1]===216&&a[2]===255)return 'image/jpeg';
    if([137,80,78,71,13,10,26,10].every((v,i)=>a[i]===v))return 'image/png';
    throw new UserError('Formato no válido. Usa PDF, JPG o PNG.');
}
function addBusinessVerification(parent,b,rev){
    const trigger=text(parent,'button','Verificación del comercio');trigger.type='button';
    trigger.onclick=()=>{
        if(parent.querySelector('[data-verification-panel]'))return;
        const panel=card(parent);panel.dataset.verificationPanel='';
        trigger.disabled=true;
        const route=navigationRevision;
        const current=()=>{assertCurrent(rev);if(!panel.isConnected||currentPage!=='businesses'||route!==navigationRevision)throw new UserError('Vuelve a Mis comercios.');};
        const display=async()=>{
            current();panel.replaceChildren();
            text(panel,'h3','Documentos del comercio · TEST');
            text(panel,'p','No subas documentos reales ni datos personales durante las pruebas. PDF, JPG o PNG, hasta 2 MB por archivo.');
            const status=text(panel,'p','Cargando expediente…');status.setAttribute('role','status');
            const owner=await identity('merchant');assertCurrent(rev,owner.user.id);current();
            const rows=result(await db.from('business_verifications_test').select('id,rut,status,review_note,created_at').eq('business_id',b.id).order('created_at',{ascending:false}).limit(1));
            current();const d=rows[0];
            status.textContent=d?'Estado: '+(VERIFY_LABEL[d.status]||'Desconocido'):'Sin expediente';
            if(d?.review_note)text(panel,'p','Observación: '+d.review_note);
            if(d?.status==='pending'||d?.status==='approved'){text(panel,'p',d.status==='pending'?'Un administrador revisará los documentos.':'Expediente aprobado. La activación del comercio es un paso separado.');return;}
            if(!d||['rejected','abandoned'].includes(d.status)){
                const label=text(panel,'label','RUT del comercio (ficticio en TEST)');
                const input=document.createElement('input');input.placeholder='12345678-5';input.autocomplete='off';input.maxLength=12;label.appendChild(input);
                const start=text(panel,'button','Crear expediente');start.type='button';
                start.onclick=async()=>{start.disabled=true;try{current();const rut=input.value.trim().replaceAll('.','').toUpperCase();if(!/^[0-9]{7,8}-[0-9K]$/.test(rut))throw new UserError('RUT inválido. Formato: 12345678-5.');result(await db.rpc('start_business_verification_test',{p_business:b.id,p_rut:rut}));current();await display();}catch(e){if(panel.isConnected)status.textContent=errorMessage(e);}finally{start.disabled=false;}};
                return;
            }
            const bucket=db.storage.from(VERIFY_BUCKET);
            const listed=result(await bucket.list(d.id,{limit:10}));current();
            const found=new Set(listed.map(f=>f.name));
            const slots=[['sanitary','Resolución sanitaria'],['tax','Inicio de actividades (SII)']];
            for(const [slot,label] of slots){
                const group=card(panel);text(group,'h3',label);
                if(found.has(slot)){text(group,'p','Documento recibido. No se puede reemplazar.');continue;}
                const field=text(group,'label','Selecciona un documento TEST');
                const input=document.createElement('input');input.type='file';input.accept='application/pdf,image/jpeg,image/png';field.appendChild(input);
                const upload=text(group,'button','Subir documento');upload.type='button';
                upload.onclick=async()=>{upload.disabled=true;try{current();const file=input.files[0],mime=await verificationMime(file);current();result(await bucket.upload(d.id+'/'+slot,file,{contentType:mime,upsert:false,cacheControl:'0'}));current();await display();}catch(e){if(panel.isConnected)status.textContent='No se pudo subir. '+errorMessage(e)+' Puedes volver a abrir el expediente para verificar.';}finally{upload.disabled=false;}};
            }
            const send=text(panel,'button','Enviar para revisión');send.type='button';send.disabled=!slots.every(([key])=>found.has(key));
            send.onclick=async()=>{send.disabled=true;try{current();result(await db.rpc('submit_business_verification_test',{p_id:d.id,p_abandon:false}));current();await display();}catch(e){if(panel.isConnected)status.textContent='No se pudo enviar. Comprueba los dos documentos.';send.disabled=false;}};
            const abandon=text(panel,'button','Anular borrador');abandon.type='button';
            abandon.onclick=async()=>{if(!confirm('¿Anular el borrador TEST? Los archivos quedan bloqueados.'))return;abandon.disabled=true;try{current();result(await db.rpc('submit_business_verification_test',{p_id:d.id,p_abandon:true}));current();await display();}catch(e){if(panel.isConnected)status.textContent=errorMessage(e);abandon.disabled=false;}};
        };
        display().catch(()=>{if(panel.isConnected){panel.replaceChildren();text(panel,'p','No se pudo consultar el expediente. Vuelve a intentarlo.');trigger.disabled=false;panel.remove();message('Verificación no disponible. Revisa tu conexión.');}});
    };
}
