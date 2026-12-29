'use strict';
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const sdk=fs.readFileSync(path.join(__dirname,'browser-mock-sdk.js'),'utf8');
let server,browser,origin;
before(async()=>{
  server=http.createServer((req,res)=>{
    const p=new URL(req.url,'http://localhost').pathname;
    const filename=p==='/'?'index.html':p==='/enterprise/'?'enterprise/index.html':p.slice(1);
    if(!/^(?:index\.html|admin\.html|enterprise\/(?:index\.html|manifest\.webmanifest|service-worker\.js|icon-[0-9]+\.png)|ayuda\.html|payment-result\.html|offline\.html|manifest\.webmanifest|service-worker\.js|assets\/[a-z0-9-]+\.(?:css|js|webp|png))$/.test(filename)){res.writeHead(404).end();return;}
    const file=path.join(root,filename);if(!fs.existsSync(file)){res.writeHead(404).end();return;}
    res.setHeader('Content-Type',filename.endsWith('.html')?'text/html; charset=utf-8':filename.endsWith('.css')?'text/css':filename.endsWith('.webp')?'image/webp':filename.endsWith('.png')?'image/png':filename.endsWith('.webmanifest')?'application/manifest+json':'application/javascript');res.end(fs.readFileSync(file));
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));origin='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||undefined});
});
after(async()=>{if(browser)await browser.close();if(server)await new Promise(r=>server.close(r));});
async function mobile(t,width=360,initialPath='/index.html'){
  const context=await browser.newContext({viewport:{width,height:800},deviceScaleFactor:2,isMobile:true,hasTouch:true,timezoneId:'America/Santiago',locale:'es-CL',geolocation:{latitude:-33.44,longitude:-70.65},permissions:['geolocation']});
  t.after(()=>context.close());
  const page=await context.newPage(),unexpected=[],errors=[],webpay=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  await page.route('**/*',async route=>{
    const r=route.request(),u=new URL(r.url());
    if(u.origin===origin)return route.continue();
    if(u.href==='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1')return route.fulfill({contentType:'application/javascript',body:sdk});
    if(u.origin==='https://umubnryqnnsdifmhyjxu.supabase.co'&&u.pathname==='/functions/v1/webpay-create'){
      if(r.method()==='OPTIONS')return route.fulfill({status:204,headers:{'access-control-allow-origin':origin,'access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, apikey, content-type'}});
      const body=r.postDataJSON(); const order=await page.evaluate(id=>window.__antigaspiFixture.state.orders.find(o=>o.id===id),body.order_id);
      assert.ok(order);assert.deepEqual(body,{order_id:order.id});assert.equal(r.headers().authorization,'Bearer mock-session-token');
      return route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':origin},body:JSON.stringify({success:true,mode:'TEST',order_id:order.id,payment_id:'50000000-0000-4000-8000-000000000001',amount:order.total_amount,token:'mock-token-only',url:'https://webpay3gint.transbank.cl/webpayserver/initTransaction'})});
    }
    if(u.origin==='https://umubnryqnnsdifmhyjxu.supabase.co'&&u.pathname==='/functions/v1/webpay-status'){
      if(r.method()==='OPTIONS')return route.fulfill({status:204,headers:{'access-control-allow-origin':origin,'access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, apikey, content-type'}});
      assert.equal(r.headers().authorization,'Bearer mock-session-token');
      assert.deepEqual(r.postDataJSON(),{payment_id:'50000000-0000-4000-8000-000000000001'});
      const count=await page.evaluate(()=>{const s=window.__antigaspiFixture.state;s.statusChecks=(s.statusChecks||0)+1;
        if(s.statusChecks===2){s.payments[0].status='approved';s.orders[0].status='paid';}return s.statusChecks;});
      return route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':origin},body:JSON.stringify({mode:'TEST',outcome:count===1?'initialized':'confirmed'})});
    }
    if(u.origin==='https://webpay3gint.transbank.cl'&&u.pathname==='/webpayserver/initTransaction'){
      webpay.push({method:r.method(),body:r.postData()});return route.fulfill({contentType:'text/html',body:'<h1>Webpay TEST simulado</h1>'});
    }
    if(u.origin==='https://umubnryqnnsdifmhyjxu.supabase.co'&&u.pathname.startsWith('/storage/v1/object/sign/offer-photos-test/'))return route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aNpkAAAAASUVORK5CYII=','base64')});
    if(u.origin==='https://tile.openstreetmap.org')return route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aNpkAAAAASUVORK5CYII=','base64')});
    unexpected.push(r.url());return route.abort();
  });
  await page.goto(origin+initialPath);
  if(initialPath.startsWith('/enterprise/'))return {page,unexpected,errors,webpay};
  await page.locator('#home').waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'mobile horizontal overflow');
  assert.equal(await page.locator('.hero-photos img').count(),2);
  assert.equal(await page.evaluate(()=>Array.from(document.querySelectorAll('img')).every(i=>i.complete&&i.naturalWidth>0)),true,'brand and illustration assets load');
  assert.equal(await page.locator('.environment').textContent(),'Modo TEST');
  return {page,unexpected,errors,webpay};
}
async function click(p,section,button){await p.locator('#'+section).getByRole('button',{name:button,exact:true}).click();}
async function login(p,email){await click(p,'home','Iniciar sesión');await p.locator('#loginEmail').fill(email);await p.locator('#loginPassword').fill('TestPassword123!');await click(p,'login','Entrar');}
async function state(p){return p.evaluate(()=>window.__antigaspiFixture.state);}
async function contains(p,selector,text){await p.locator(selector).filter({hasText:text}).waitFor({state:'visible'});}
test('mobile customer: signup, login, reserve, cancel, stock and TEST Webpay handoff',async t=>{
  const {page:p,unexpected,errors,webpay}=await mobile(t);
  await click(p,'home','Crear cuenta');await p.locator('#fullName').fill('Cliente ficticio');await p.locator('#signupEmail').fill('nuevo@example.invalid');await p.locator('#signupPassword').fill('TestPassword123!');await click(p,'signup','Registrarme');await contains(p,'#message','Revisa tu correo');
  assert.equal((await state(p)).accounts[0].role,'customer');await click(p,'signup','← Volver al inicio');
  await login(p,'cliente@example.invalid');await p.locator('#dashboard').waitFor();await contains(p,'#profile','Cuenta cliente');
  await click(p,'dashboard','Explorar ofertas');await contains(p,'#offerList','Pack ficticio');
  const q=p.locator('#offerList input[type=number]'),reserve=p.locator('#offerList').getByRole('button',{name:'Reservar ahora'});await q.fill('6');assert.equal(await reserve.isDisabled(),true);await q.fill('2');await contains(p,'#offerList','6.000');await reserve.click();await p.locator('#confirmation').waitFor();await contains(p,'#orderDetails','6.000');
  let s=await state(p);assert.equal(s.orders[0].quantity,2);assert.equal(s.offers[0].quantity,3);await click(p,'confirmation','Mis pedidos');await p.locator('#ordersList').getByRole('button',{name:'Cancelar reserva'}).click();await contains(p,'#ordersList','Cancelado');s=await state(p);assert.equal(s.offers[0].quantity,5);assert.equal(s.orders[0].status,'cancelled');
  await click(p,'orders','← Volver a mi cuenta');await p.locator('#dashboard').waitFor();await click(p,'dashboard','Explorar ofertas');await contains(p,'#offerList','Pack ficticio');await p.locator('#offerList').getByRole('button',{name:'Reservar ahora'}).click();await p.locator('#confirmation').waitFor();await p.locator('#orderDetails').getByRole('button',{name:'Pagar con Webpay (TEST)'}).click();await p.getByRole('heading',{name:'Webpay TEST simulado'}).waitFor();assert.deepEqual(webpay,[{method:'POST',body:'token_ws=mock-token-only'}]);assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
});
test('mobile merchant: register pending business, approved offer, toggle, orders and sales',async t=>{
  const {page:p,unexpected,errors}=await mobile(t);await click(p,'home','Soy comerciante');assert.equal(await p.locator('#role').inputValue(),'merchant');await click(p,'signup','← Volver al inicio');
  await login(p,'comerciante@example.invalid');await p.locator('#merchant').waitFor();await contains(p,'#merchantProfile','Cuenta comerciante');
  await click(p,'merchant','🏪 Mi comercio');await contains(p,'#businessList','Panaderia ficticia');await p.locator('#businessName').fill('Comercio nuevo TEST');await p.locator('#businessAddress').fill('Direccion ficticia');await p.locator('#businessCity').fill('Santiago');await click(p,'businesses','Registrar comercio');await contains(p,'#businessList','Comercio nuevo TEST');await contains(p,'#businessList','Pendiente de aprobación');
  assert.equal((await state(p)).businesses.find(b=>b.name==='Comercio nuevo TEST').is_active,false);await click(p,'businesses','← Volver a mi cuenta');await p.locator('#merchant').waitFor();await click(p,'merchant','➕ Publicar oferta');await p.locator('#publishButton').waitFor();await p.locator('#offerBusiness option').first().waitFor({state:'attached'});assert.equal(await p.locator('#offerBusiness option').count(),1);
  await p.locator('#offerTitle').fill('Oferta nueva TEST');await p.locator('#offerDescription').fill('Descripcion ficticia');await p.locator('#originalPrice').fill('10000');await p.locator('#salePrice').fill('3000');await p.locator('#offerQuantity').fill('4');await contains(p,'#discountPreview','70 %');
  const fmt=d=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Santiago',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(d).replace(' ','T');
  await p.locator('#pickupStart').fill(fmt(new Date(Date.now()+3600000)));await p.locator('#pickupEnd').fill(fmt(new Date(Date.now()+7200000)));await click(p,'publish','Publicar oferta');await contains(p,'#myOfferList','Oferta nueva TEST');
  const card=p.locator('#myOfferList .card').filter({hasText:'Oferta nueva TEST'});await card.getByRole('button',{name:'Desactivar oferta'}).click();await card.getByRole('button',{name:'Activar oferta'}).waitFor();assert.equal((await state(p)).offers.find(o=>o.title==='Oferta nueva TEST').is_active,false);
  // Seed an isolated paid fixture; merchant never creates or changes a payment.
  await p.evaluate(()=>{const {ids,state}=window.__antigaspiFixture;state.orders.push({id:ids.order,customer_id:ids.customer,offer_id:ids.offer,status:'paid',quantity:1,total_amount:3000,created_at:new Date().toISOString()});});
  await click(p,'myOffers','← Volver a mi cuenta');await p.locator('#merchant').waitFor();await click(p,'merchant','📋 Pedidos recibidos');await contains(p,'#receivedList','Pagado');await click(p,'receivedOrders','← Volver a mi cuenta');await p.locator('#merchant').waitFor();await click(p,'merchant','💰 Mis ventas');await contains(p,'#receivedList','3.000');await click(p,'receivedOrders','← Volver a mi cuenta');await p.locator('#merchant').waitFor();await click(p,'merchant','Cerrar sesión');await p.locator('#home').waitFor();assert.equal(await p.locator('#merchantProfile').textContent(),'');assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
});

test('ecological internal screens fit narrow Android and iPhone-sized viewports',async t=>{
  for(const width of [320,390]){
    const {page:p,errors,unexpected}=await mobile(t,width);
    async function verify(section){
      await p.locator('#'+section).waitFor();
      assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,section+' horizontal overflow at '+width);
      assert.ok(await p.locator('#'+section+' .screen-heading').isVisible());
    }
    await click(p,'home','Crear cuenta');await verify('signup');
    await click(p,'signup','← Volver al inicio');await click(p,'home','Iniciar sesión');await verify('login');
    await p.locator('#loginEmail').fill('cliente@example.invalid');await p.locator('#loginPassword').fill('TestPassword123!');await click(p,'login','Entrar');await verify('dashboard');
    await click(p,'dashboard','Explorar ofertas');await contains(p,'#offerList','Pack ficticio');await verify('offers');
    await click(p,'offers','← Volver al inicio');await click(p,'home','Mi cuenta');await verify('dashboard');
    await click(p,'dashboard','📦 Mis pedidos');await verify('orders');
    await click(p,'orders','← Volver a mi cuenta');await verify('dashboard');await click(p,'dashboard','Cerrar sesión');
    await login(p,'comerciante@example.invalid');await verify('merchant');
    for(const [action,section] of [['🏪 Mi comercio','businesses'],['➕ Publicar oferta','publish'],['📦 Mis ofertas','myOffers'],['📋 Pedidos recibidos','receivedOrders'],['💰 Mis ventas','receivedOrders']]){
      await click(p,'merchant',action);await verify(section);
      await click(p,section,'← Volver a mi cuenta');await verify('merchant');
    }
    await p.goto(origin+'/payment-result.html');await p.getByRole('heading',{name:'Pago no identificado'}).waitFor();
    assert.equal(await p.locator('.environment').textContent(),'Modo TEST');
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'payment result overflow at '+width);
    assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  }
});

test('TEST mobile geolocation filters by city, calculates distance locally, and saves only verified merchant location',async t=>{
  const {page:p,unexpected,errors}=await mobile(t);
  await click(p,'home','Explorar ofertas');await contains(p,'#offerList','Pack ficticio');
  await p.locator('#cityFilter').fill('Valparaiso');await contains(p,'#offerList','No hay ofertas');
  await p.locator('#cityFilter').fill('Santiago');await contains(p,'#offerList','Pack ficticio');
  await p.locator('#nearbyButton').click();await contains(p,'#offerList','km en línea recta');
  assert.equal((await state(p)).calls.some(c=>c.op==='update'),false);
  await p.locator('#cityFilter').fill('panaderia calle ficticia');await contains(p,'#offerList','Pack ficticio');
  assert.equal(await p.locator('#radiusPanel').isVisible(),true);
  await p.locator('#radiusFilter').selectOption('1');await contains(p,'#offerList','No hay ofertas');
  await p.locator('#radiusFilter').selectOption('3');await contains(p,'#offerList','Pack ficticio');
  const route=new URL(await p.getByRole('link',{name:'Cómo llegar al comercio'}).getAttribute('href'));
  assert.equal(route.searchParams.get('destination'),'-33.45,-70.66');assert.equal(route.searchParams.has('origin'),false);
  await p.locator('#clearLocation').click();assert.equal(await p.locator('.distance').count(),0);
  assert.equal(await p.locator('#radiusPanel').isVisible(),false);assert.equal(await p.locator('#radiusFilter').inputValue(),'0');
  await click(p,'offers','← Volver al inicio');await login(p,'comerciante@example.invalid');
  await click(p,'merchant','🏪 Mi comercio');await contains(p,'#businessList','Panaderia ficticia');
  await p.locator('#businessList details summary').click();
  await p.getByRole('button',{name:'Usar GPS del local'}).click();
  await contains(p,'.location-editor','Revisa las coordenadas');
  await p.getByRole('button',{name:'Guardar ubicación'}).click();await contains(p,'.location-editor','Ubicación guardada');
  assert.equal((await state(p)).businesses[0].latitude,-33.44);
  await p.getByRole('button',{name:'Quitar ubicación'}).click();await contains(p,'.location-editor','Ubicación eliminada');
  assert.equal((await state(p)).businesses[0].latitude,null);assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
});

test('TEST notification center: private order alerts, pickup reminder, session read state and local new offers',async t=>{
  const {page:p,errors,unexpected}=await mobile(t);
  await click(p,'home','Explorar ofertas');await contains(p,'#offerList','Pack ficticio');
  await p.locator('#nearbyButton').click();await contains(p,'#nearbyNotice','oferta nueva');
  await p.locator('#clearLocation').click();assert.equal(await p.locator('#nearbyNotice').isVisible(),false);
  await click(p,'offers','← Volver al inicio');await login(p,'cliente@example.invalid');
  await p.evaluate(()=>{const {ids,state}=window.__antigaspiFixture;const base={offer_id:ids.offer,quantity:1,total_amount:3000,created_at:new Date().toISOString()};state.orders.push({...base,id:ids.order,customer_id:ids.customer,status:'paid'},{...base,id:'40000000-0000-4000-8000-000000000002',customer_id:ids.customer,status:'pending'},{...base,id:'40000000-0000-4000-8000-000000000003',customer_id:'10000000-0000-4000-8000-000000000009',status:'cancelled'});});
  await click(p,'dashboard','🔔 Notificaciones');await contains(p,'#notificationList','Pedido pagado');await contains(p,'#notificationList','Reserva registrada');await contains(p,'#notificationList','Se acerca tu retiro');
  assert.equal(await p.locator('#notificationList .notification-card').count(),3);
  await p.locator('#readNotifications').click();await contains(p,'#notificationStatus','0 sin leer');
  await click(p,'notifications','← Volver a mi cuenta');await click(p,'dashboard','🔔 Notificaciones');await contains(p,'#notificationStatus','0 sin leer');
  await click(p,'notifications','← Volver a mi cuenta');await click(p,'dashboard','Cerrar sesión');assert.equal(await p.locator('#notificationList').textContent(),'');
  await login(p,'comerciante@example.invalid');await click(p,'merchant','🔔 Notificaciones');
  await contains(p,'#notificationList','Nueva reserva');await contains(p,'#notificationList','Pedido pagado');assert.equal(await p.locator('#notificationList .pickup').count(),0);
  assert.equal((await state(p)).calls.some(c=>c.op==='update'||c.op==='insert'||c.rpc),false);
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
});

test('TEST device alerts are opt-in, generic, deduplicated and turn off at logout',async t=>{
 const {page:p,errors,unexpected}=await mobile(t);
 await login(p,'cliente@example.invalid');
 await p.evaluate(()=>{
   const {ids,state}=window.__antigaspiFixture;
   state.orders.push({id:ids.order,offer_id:ids.offer,customer_id:ids.customer,quantity:1,total_amount:3000,status:'pending',created_at:new Date().toISOString()});
   window.__deviceTest={permissionRequests:0,notices:[]};
   const permission={permission:'default',requestPermission:async()=>{window.__deviceTest.permissionRequests++;permission.permission='granted';return 'granted';}};
   Object.defineProperty(window,'Notification',{configurable:true,value:permission});
   const scope=new URL('./index.html',location.href).href;
   const original=navigator.serviceWorker.getRegistration.bind(navigator.serviceWorker);
   navigator.serviceWorker.getRegistration=async url=>url===scope?{scope,active:true,showNotification:async(title,options)=>window.__deviceTest.notices.push({title,options})}:original(url);
 });
 await click(p,'dashboard','🔔 Notificaciones');
 await contains(p,'#notificationList','Reserva registrada');
 assert.equal(await p.evaluate(()=>window.__deviceTest.permissionRequests),0);
 await p.locator('#enableDeviceAlerts').click();await contains(p,'#deviceAlertStatus','Avisos activados');
 assert.equal(await p.evaluate(()=>window.__deviceTest.notices.length),0);
 await p.locator('#testDeviceAlert').click();await contains(p,'#deviceAlertStatus','Aviso de prueba enviado');
 await p.evaluate(()=>window.__antigaspiFixture.state.orders[0].status='paid');
 await p.locator('#refreshNotifications').click();await contains(p,'#notificationList','Pedido pagado');
 await p.waitForFunction(()=>window.__deviceTest.notices.length===2);
 const notices=await p.evaluate(()=>window.__deviceTest.notices);
 assert.ok(notices.every(n=>n.title==='AntiGaspi Chile · TEST'&&!JSON.stringify(n).includes('Pack ficticio')&&!JSON.stringify(n).includes('40000000')));
 await p.locator('#refreshNotifications').click();await contains(p,'#notificationList','Pedido pagado');
 assert.equal(await p.evaluate(()=>window.__deviceTest.notices.length),2);
 await click(p,'notifications','← Volver a mi cuenta');await click(p,'dashboard','Cerrar sesión');
 await login(p,'cliente@example.invalid');await click(p,'dashboard','🔔 Notificaciones');await contains(p,'#deviceAlertStatus','desactivados');
 assert.equal(await p.locator('#testDeviceAlert').isDisabled(),true);
 assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
});

test('mobile install experience exposes branded manifest, installation help and only generic offline cache',async t=>{
  const {page:p,errors,unexpected}=await mobile(t);
  await contains(p,'#installPanel','Instala AntiGaspi en tu teléfono');
  await p.locator('#installPanel summary').click();await contains(p,'#installPanel','Android:');await contains(p,'#installPanel','iPhone:');
  const manifest=await p.locator('link[rel=manifest]').getAttribute('href');assert.equal(manifest,'./manifest.webmanifest');
  await p.evaluate(async()=>{await navigator.serviceWorker.ready;});
  assert.equal(await p.evaluate(async()=> (await navigator.serviceWorker.getRegistration()).scope),origin+'/index.html');
  await p.waitForFunction(()=>navigator.serviceWorker.controller!==null);
  const cached=await p.evaluate(async()=>{const cache=await caches.open('antigaspi-offline-v1');return (await cache.keys()).map(r=>new URL(r.url).pathname).sort();});
  assert.deepEqual(cached,['/assets/offline.css','/offline.html']);
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
});

test('mobile map opens on demand, groups offers, filters, zooms, and does not send customer GPS',async t=>{
  const {page:p,unexpected,errors}=await mobile(t,320);
  const tileRequests=[];p.on('request',r=>{if(r.url().startsWith('https://tile.openstreetmap.org/'))tileRequests.push(r.url());});
  await click(p,'home','Explorar ofertas');await contains(p,'#offerList','Pack ficticio');
  assert.equal(tileRequests.length,0);
  await p.locator('#mapToggle').click();await p.locator('.map-pin').waitFor();
  assert.equal(await p.locator('.map-pin').count(),1);
  await p.locator('.map-pin').click();await contains(p,'#mapSelection','Panaderia ficticia');
  assert.equal(await p.locator('#mapSelection button').count(),1);
  await p.locator('#mapZoomIn').click();await p.locator('.map-pin').waitFor();
  await p.locator('#nearbyButton').click();await contains(p,'#offerList','km en línea recta');
  await p.locator('.map-pin').click();await contains(p,'#mapSelection','km en línea recta');
  await p.locator('#mapSelection button').click();
  assert.equal(await p.locator('#offerList .card').evaluate(e=>document.activeElement===e),true);
  assert.ok(tileRequests.length>0);assert.ok(tileRequests.every(u=>!u.includes('?')&&!u.includes('33.44')&&!u.includes('70.65')));
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await p.locator('#cityFilter').fill('Valparaiso');await contains(p,'#mapSummary','Todavía no hay comercios');assert.equal(await p.locator('.map-pin').count(),0);
  await p.locator('#cityFilter').fill('Santiago');await p.locator('.map-pin').waitFor();
  await p.locator('#clearLocation').click();assert.equal(await p.locator('#offerList .distance').count(),0);
  await click(p,'offers','← Volver al inicio');assert.equal(await p.locator('#mapPanel').isVisible(),false);
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
});

test('native browser Back returns to previous public screen, restores city and forgets GPS',async t=>{
  const {page:p,unexpected,errors}=await mobile(t);
  await click(p,'home','Explorar ofertas');await contains(p,'#offerList','Pack ficticio');
  await p.locator('#cityFilter').fill('Santiago');
  await p.locator('#nearbyButton').click();await contains(p,'#offerList','km en línea recta');
  await click(p,'offers','← Volver al inicio');await p.locator('#home').waitFor();
  await p.goBack();await contains(p,'#offerList','Pack ficticio');assert.equal(await p.locator('#cityFilter').inputValue(),'Santiago');assert.equal(await p.locator('#offerList .distance').count(),0);
  await p.goBack();await p.locator('#home').waitFor();
  await click(p,'home','Soy comerciante');assert.equal(await p.locator('#role').inputValue(),'merchant');
  await p.goBack();await p.locator('#home').waitFor();
  await p.goForward();await p.locator('#signup').waitFor();assert.equal(await p.locator('#role').inputValue(),'merchant');
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
});
test('native Back restores authenticated screens and sales view but never reopens signed-out account',async t=>{
  const {page:p,unexpected,errors}=await mobile(t);
  await login(p,'cliente@example.invalid');await p.locator('#dashboard').waitFor();
  await click(p,'dashboard','📦 Mis pedidos');await p.locator('#orders').waitFor();
  await p.goBack();await contains(p,'#profile','Cuenta cliente');
  await click(p,'dashboard','Cerrar sesión');await p.locator('#home').waitFor();
  await login(p,'comerciante@example.invalid');await p.locator('#merchant').waitFor();
  await click(p,'merchant','📋 Pedidos recibidos');await contains(p,'#receivedTitle','Pedidos recibidos');
  await click(p,'receivedOrders','← Volver a mi cuenta');await p.locator('#merchant').waitFor();
  await click(p,'merchant','💰 Mis ventas');await contains(p,'#receivedTitle','Mis ventas');
  await p.goBack();await contains(p,'#merchantProfile','Cuenta comerciante');
  await p.goBack();await contains(p,'#receivedTitle','Pedidos recibidos');
  await p.goForward();await contains(p,'#merchantProfile','Cuenta comerciante');
  await p.goForward();await contains(p,'#receivedTitle','Mis ventas');
  await p.goBack();await p.locator('#merchant').waitFor();await click(p,'merchant','Cerrar sesión');
  await p.locator('#home').waitFor();await p.goBack();await p.locator('#home').waitFor();
  assert.equal(await p.locator('#merchantProfile').textContent(),'');
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
});

test('mobile interrupted TEST payment refreshes the provider, then reads confirmed database state',async t=>{
  const {page:p,unexpected,errors,webpay}=await mobile(t);
  await p.goto(origin+'/payment-result.html?payment_id=50000000-0000-4000-8000-000000000001');
  await p.getByRole('heading',{name:'Pago pendiente'}).waitFor();
  await contains(p,'#message','formulario original');
  assert.equal((await state(p)).statusChecks,1);
  await p.getByRole('button',{name:'Actualizar estado'}).click();
  await p.getByRole('heading',{name:'¡Pago exitoso!'}).waitFor();
  assert.equal((await state(p)).statusChecks,2);
  assert.deepEqual(webpay,[]);assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
});

test('mobile public help opens from home, remains read-only and returns to app',async t=>{
  const {page:p,unexpected,errors,webpay}=await mobile(t);
  await p.getByRole('link',{name:'Ayuda y preguntas frecuentes',exact:true}).click();
  await p.waitForURL('**/ayuda.html');
  await p.getByRole('heading',{name:'¿Cómo podemos ayudarte?'}).waitFor();
  assert.equal(await p.locator('.environment').textContent(),'Modo TEST');
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'no help page overflow');
  await p.getByText('¿Cómo se calculan las comisiones?',{exact:true}).click();
  assert.equal(await p.getByText('En el piloto TEST, el registro simula',{exact:false}).isVisible(),true);
  assert.equal(await p.locator('form,input,script').count(),0);
  await p.getByRole('link',{name:'Volver a AntiGaspi',exact:true}).click();
  await p.locator('#home').waitFor({state:'visible'});
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);assert.deepEqual(webpay,[]);
});

test('mobile merchant adds, replaces and removes an offer photo without touching payments',async t=>{
 const {page:p,unexpected,errors}=await mobile(t);await login(p,'comerciante@example.invalid');await click(p,'merchant','📦 Mis ofertas');await contains(p,'#myOfferList','Pack ficticio');const card=p.locator('#myOfferList .card').first();await card.locator('summary').click();const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aNpkAAAAASUVORK5CYII=','base64');
 const choose=async()=>{await card.getByLabel('Elegir de galería').setInputFiles({name:'foto.png',mimeType:'image/png',buffer:png});await contains(p,'#myOfferList .photo-status','Foto lista');await card.getByRole('button',{name:'Guardar foto'}).click();await p.waitForFunction(()=>document.querySelector('#myOfferList details')&&!document.querySelector('#myOfferList details').open);await card.locator('img.offer-photo').first().waitFor({state:'visible'});};
 await choose();let s=await state(p);const path=s.offers[0].image_url;assert.ok(path.endsWith('/photo.jpg'));assert.ok(s.photos[path]>0&&s.photos[path]<=262144);await card.locator('summary').click();await choose();assert.equal(Object.keys((await state(p)).photos).length,1);
 await card.locator('summary').click();await card.getByRole('button',{name:'Eliminar foto'}).click();await p.waitForFunction(()=>window.__antigaspiFixture.state.offers[0].image_url===null&&Object.keys(window.__antigaspiFixture.state.photos).length===0);s=await state(p);assert.equal(Object.keys(s.photos).length,0);assert.equal(s.payments.length,0);assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
});

async function verifyPhotoViewer(p,thumbnail){
  await thumbnail.scrollIntoViewIfNeeded();
  await thumbnail.locator("img").evaluate(i=>i.decode());
  await thumbnail.tap();
  const dialog=p.locator('dialog.photo-viewer'),stage=dialog.locator('.photo-viewer-stage'),image=stage.locator('img');
  await dialog.waitFor({state:'visible'});
  assert.equal(await image.evaluate(i=>getComputedStyle(i).objectFit),'contain');
  assert.equal(await dialog.locator('.photo-viewer-controls span').textContent(),'100%');
  const box=await stage.boundingBox();const x=Math.round(box.x+box.width/2),y=Math.round(box.y+box.height/2);
  await p.touchscreen.tap(x,y);await p.touchscreen.tap(x,y);
  await contains(p,'.photo-viewer-controls span','200%');
  const cdp=await p.context().newCDPSession(p);
  const touch=(type,points)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points.map(([x,y,id])=>({x,y,id}))});
  await touch('touchStart',[[x,y,1]]);await touch('touchMove',[[x+45,y,1]]);await touch('touchEnd',[]);
  assert.notEqual(await image.evaluate(i=>new DOMMatrix(getComputedStyle(i).transform).m41),0,'drag moves enlarged photo');
  await dialog.getByRole('button',{name:'Restablecer'}).tap();
  await touch('touchStart',[[x-35,y,1],[x+35,y,2]]);
  await touch('touchMove',[[x-85,y,1],[x+85,y,2]]);
  await touch('touchEnd',[]);
  assert.ok(parseInt(await dialog.locator('.photo-viewer-controls span').textContent())>100,'pinch zooms');
  await dialog.getByRole('button',{name:'Cerrar foto'}).tap();await dialog.waitFor({state:'hidden'});
  await thumbnail.tap();await dialog.waitFor({state:'visible'});await p.goBack();await dialog.waitFor({state:'hidden'});
  assert.ok(await thumbnail.isVisible(),'Android back returns to same offer');
  await cdp.detach();
}

test('mobile camera photo is compressed on publish and shown in customer catalog',async t=>{
 const {page:p,unexpected,errors}=await mobile(t);await login(p,'comerciante@example.invalid');await click(p,'merchant','➕ Publicar oferta');await p.locator('#offerBusiness option').first().waitFor({state:'attached'});
 await p.locator('#offerTitle').fill('Pack con foto TEST');await p.locator('#offerDescription').fill('Foto ficticia');await p.locator('#originalPrice').fill('9000');await p.locator('#salePrice').fill('3000');await p.locator('#offerQuantity').fill('5');
 const times=await p.evaluate(()=>{const fmt=d=>{const pad=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())+'T'+pad(d.getHours())+':'+pad(d.getMinutes());};return [fmt(new Date(Date.now()+3600000)),fmt(new Date(Date.now()+7200000))];});await p.locator('#pickupStart').fill(times[0]);await p.locator('#pickupEnd').fill(times[1]);
 const camera=p.locator('#offerPhotoPicker').getByLabel('Tomar foto');assert.equal(await camera.getAttribute('capture'),'environment');await camera.setInputFiles({name:'camera.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aNpkAAAAASUVORK5CYII=','base64')});await contains(p,'#offerPhotoPicker .photo-status','Foto lista');await click(p,'publish','Publicar oferta');await contains(p,'#myOfferList','Pack con foto TEST');
 const o=(await state(p)).offers.find(x=>x.title==='Pack con foto TEST');assert.equal(o.image_url,o.id+'/photo.jpg');assert.ok((await state(p)).photos[o.image_url]>0);await verifyPhotoViewer(p,p.locator('#myOfferList .card').filter({hasText:'Pack con foto TEST'}).locator('.photo-thumbnail').first());await click(p,'myOffers','← Volver a mi cuenta');await click(p,'merchant','Cerrar sesión');await p.locator('#home').waitFor();await login(p,'cliente@example.invalid');await p.locator('#dashboard').waitFor();await click(p,'dashboard','Explorar ofertas');await p.locator('#offer-'+o.id+' img.offer-photo').waitFor({state:'visible'});await verifyPhotoViewer(p,p.locator('#offer-'+o.id+' .photo-thumbnail'));assert.equal((await state(p)).payments.length,0);assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
});

test('installation confirmation is voluntary, authenticated, and removable',async t=>{
 const {page:p,unexpected,errors}=await mobile(t);
 await p.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));
 await login(p,'cliente@example.invalid');await p.locator('#dashboard').waitFor();
 assert.equal((await state(p)).calls.filter(c=>c.rpc==='antigaspi_install_confirmation').length,0);
 await p.getByRole('button',{name:'Confirmar instalación',exact:true}).tap();
 await contains(p,'.install-confirmation','Instalación confirmada');
 assert.equal((await state(p)).installConfirmed,true);
 await p.getByRole('button',{name:'Retirar confirmación',exact:true}).tap();
 await contains(p,'.install-confirmation','Confirmación retirada');
 assert.equal((await state(p)).installConfirmed,false);assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
});
test('independent enterprise PWA restricts analytics to authorized account and preserves financial report',async t=>{
 const {page:p,unexpected,errors}=await mobile(t,360,'/enterprise/#verificaciones');
 await p.locator('#login').waitFor();
 assert.equal(await p.locator('link[rel=manifest]').getAttribute('href'),'./manifest.webmanifest?v=pwa-2');
 const sign=async email=>{await p.locator('#email').fill(email);await p.locator('#password').fill('TestPassword123!');await p.getByRole('button',{name:'Entrar al panel'}).click();};
 const visible=()=>p.locator('[data-enterprise-view]:visible');
 const open=async id=>{await p.locator('[data-view-link="'+id+'"]').click();await p.locator('#view-'+id).waitFor();assert.equal(await visible().count(),1);};
 const home=async()=>{await p.locator('#backToMenu').click();await p.locator('#view-inicio').waitFor();};
 await sign('cliente@example.invalid');await contains(p,'#status','no tiene acceso');
 assert.equal(await visible().count(),0);
 await sign('comerciante@example.invalid');await p.locator('#view-inicio').waitFor();
 assert.equal(await visible().count(),1);assert.equal(await p.locator('.menu-card').count(),11);
 await contains(p,'#homeCommission','1.350');
 for(const id of ['finanzas','estadisticas','comercios','verificaciones','comisiones','transacciones','liquidaciones','usuarios','instalaciones','comunicaciones','configuracion']){
  await open(id);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'no horizontal overflow: '+id);
  if(id==='finanzas')await contains(p,'#gross','9.000');
  if(id==='comisiones'){await contains(p,'#commission','1.350');await contains(p,'#merchant','7.650');}
  if(id==='estadisticas')await contains(p,'#analyticsCities','Santiago');
  if(id==='usuarios')await contains(p,'#accountMetrics','Cuentas registradas');
  if(id==='instalaciones')await contains(p,'#installationMetrics','Cuentas con instalación confirmada');
  if(id==='verificaciones')await contains(p,'#verificationList','No hay expedientes');
  if(id==='comunicaciones')await contains(p,'#commHistory','No hay simulaciones');
  if(id==='configuracion')assert.equal(await p.locator('#enterpriseInstall').isVisible(),true);
  await home();
 }
 await open('comunicaciones');
 await p.locator('#commTemplate').selectOption('launch');await p.locator('#commForm button').click();
 await contains(p,'#commPreviewTitle','Llegó el gran día');assert.equal((await state(p)).communication_campaigns_test.length,0);
 await p.locator('#commConfirm').click();await contains(p,'#commHistory','Simulación registrada');assert.equal((await state(p)).communication_campaigns_test.length,1);
 await p.locator('#commTemplate').selectOption('reminder');await p.locator('#commWhen').selectOption('later');
 const future=new Date(Date.now()+86400000);await p.locator('#commDate').fill(future.toISOString().slice(0,16));await p.locator('#commForm button').click();await p.locator('#commConfirm').click();await contains(p,'#commHistory','Programada (TEST)');
 await p.locator('#commHistory').getByRole('button',{name:'Cancelar programación'}).click();await contains(p,'#commHistory','Cancelada');
 await p.locator('#commTemplate').selectOption('promo');await p.locator('#commForm button').click();await p.locator('#commConfirm').click();
 await contains(p,'#commHistory','Descubre AntiGaspi');await p.evaluate(()=>{window.__antigaspiFixture.state.pairing='aaaaaaaa-1111-4222-8333-bbbbbbbbbbbb';});
 const testInput=p.locator('#commHistory input[placeholder="Pega el código TEST"]');await testInput.fill('aaaaaaaa-1111-4222-8333-bbbbbbbbbbbb');
 await p.locator('#commHistory').getByRole('button',{name:'Enviar a un cliente TEST'}).click();await contains(p,'#commHistory','Depositada en buzón TEST');assert.equal((await state(p)).communication_inbox_test.length,1);
 await home();await open('usuarios');await p.goBack();await p.locator('#view-inicio').waitFor();assert.equal(await visible().count(),1);
 await p.goForward();await p.locator('#view-usuarios').waitFor();
 await p.getByRole('button',{name:'Salir',exact:true}).click();
 await p.locator('#login').waitFor();assert.equal(await visible().count(),0);
 for(const id of ['analyticsMetrics','accountMetrics','installationMetrics','analyticsDaily','verificationList','homeCommission'])assert.equal(await p.locator('#'+id).textContent(),'');
 await p.goBack();assert.equal(await visible().count(),0);
 assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
});

test('old public entry redirects to scoped entry preserving query and fragment',async t=>{
 const {page:p,errors,unexpected}=await mobile(t);
 await p.goto(origin+'/?source=legacy#test',{waitUntil:'commit'});
 await p.waitForURL(origin+'/index.html?source=legacy#test');
 await p.locator('#home').waitFor();
 assert.equal(new URL(p.url()).pathname,'/index.html');
 assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
});

test('mobile merchant sale modes and customer kilos reservation/cancellation',async t=>{
 const {page:p,errors,unexpected}=await mobile(t);
 await login(p,'comerciante@example.invalid');await p.locator('#merchant').waitFor();
 const fmt=d=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Santiago',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(d).replace(' ','T');
 for(const [unit,title,price,quantity,label] of [['kg','Tomates TEST',1000,10,'kg'],['unit','Croissants TEST',500,5,'unidades']]){
  await click(p,'merchant','➕ Publicar oferta');await p.locator('#offerBusiness option').first().waitFor({state:'attached'});
  await p.locator('#saleUnit').selectOption(unit);
  await contains(p,'#offerQuantityLabel',label);
  await p.locator('#offerTitle').fill(title);await p.locator('#offerDescription').fill('Producto ficticio');await p.locator('#originalPrice').fill(String(price*2));await p.locator('#salePrice').fill(String(price));await p.locator('#offerQuantity').fill(String(quantity));
  await p.locator('#pickupStart').fill(fmt(new Date(Date.now()+3600000)));await p.locator('#pickupEnd').fill(fmt(new Date(Date.now()+7200000)));await click(p,'publish','Publicar oferta');await contains(p,'#myOfferList',title);
  const offer=(await state(p)).offers.find(o=>o.title===title);assert.equal(offer.sale_unit,unit);assert.equal(offer.quantity,quantity);
  await contains(p,'#myOfferList .card',quantity+' '+label);
  await click(p,'myOffers','← Volver a mi cuenta');await p.locator('#merchant').waitFor();
 }
 await click(p,'merchant','Cerrar sesión');await p.locator('#home').waitFor();await login(p,'cliente@example.invalid');await p.locator('#dashboard').waitFor();
 await click(p,'dashboard','Explorar ofertas');
 const s=await state(p),kg=s.offers.find(o=>o.sale_unit==='kg'),unit=s.offers.find(o=>o.sale_unit==='unit');
 const k=p.locator('#offer-'+kg.id),u=p.locator('#offer-'+unit.id);
 await contains(p,'#offer-'+kg.id,'/ kg');await contains(p,'#offer-'+unit.id,'/ unidad');
 const input=k.locator('input[type=number]'), reserve=k.getByRole('button',{name:'Reservar ahora'});
 await input.fill('1.5');assert.equal(await reserve.isDisabled(),true);
 await input.fill('2');await contains(p,'#offer-'+kg.id,'2.000');await reserve.click();
 await contains(p,'#orderDetails','Cantidad: 2 kg');await contains(p,'#orderDetails','2.000');
 let next=await state(p);assert.equal(next.orders[0].sale_unit,'kg');assert.equal(next.orders[0].total_amount,2000);assert.equal(next.offers.find(o=>o.id===kg.id).quantity,8);
 await click(p,'confirmation','Mis pedidos');await contains(p,'#ordersList','Cantidad: 2 kg');await p.locator('#ordersList').getByRole('button',{name:'Cancelar reserva'}).click();await contains(p,'#ordersList','Cancelado');
 next=await state(p);assert.equal(next.offers.find(o=>o.id===kg.id).quantity,10);assert.equal(next.payments.length,0);assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
});

test('client TEST inbox: pairing and private communication displayed without phone push',async t=>{
 const {page:p,errors,unexpected}=await mobile(t);
 await login(p,'cliente@example.invalid');await click(p,'dashboard','🔔 Notificaciones');
 await p.locator('#clientPair').click();await contains(p,'#clientPairStatus','15 minutos');assert.equal(await p.locator('#clientPairCode').inputValue(),'aaaaaaaa-1111-4222-8333-bbbbbbbbbbbb');
 await p.evaluate(()=>{const s=window.__antigaspiFixture.state;s.communication_inbox_test.push({campaign_id:'test',recipient_id:s.user.id,title:'Prueba de lanzamiento',body:'Un solo destinatario',delivered_at:new Date().toISOString()},{campaign_id:'foreign',recipient_id:'other',title:'NO MOSTRAR',body:'Privado',delivered_at:new Date().toISOString()});});
 await p.locator('#refreshNotifications').click();await contains(p,'#clientInboxList','Prueba de lanzamiento');assert.doesNotMatch(await p.locator('#clientInboxList').textContent(),/NO MOSTRAR/);
 await click(p,'notifications','← Volver a mi cuenta');await click(p,'dashboard','Cerrar sesión');assert.equal(await p.locator('#clientPairCode').inputValue(),'');assert.equal(await p.locator('#clientInboxList').textContent(),'');
 assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
});
