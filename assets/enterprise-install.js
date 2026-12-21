'use strict';
(()=>{
 const get=id=>document.getElementById(id);
 const panel=get('enterpriseInstall'),button=get('enterpriseInstallButton'),status=get('enterpriseInstallStatus');
 const help=get('enterpriseInstallHelp'),url=get('enterpriseInstallUrl'),copy=get('enterpriseCopyLink');
 if(!panel||!button||!status||!help||!url||!copy)return;
 const entry=new URL('./',window.location.href);
 url.value=entry.href;
 let promptEvent=null;
 const standalone=()=>window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
 const guide=()=>{help.open=true;status.textContent='Esta ventana está en modo aplicación, pero eso no confirma la instalación independiente. Si no encuentras AG Enterprise, copia el enlace y ábrelo en Chrome.';};
 if(standalone())guide();
 window.addEventListener('beforeinstallprompt',event=>{
  event.preventDefault();
  promptEvent=event;button.hidden=false;
  status.textContent='Enterprise está listo para solicitar la instalación desde este navegador.';
 });
 window.addEventListener('appinstalled',()=>{
  promptEvent=null;button.hidden=true;
  status.textContent='Chrome recibió la instalación. Espera a que termine y verifica AG Enterprise en Ajustes → Aplicaciones.';
 });
 button.addEventListener('click',async()=>{
  if(!promptEvent)return;
  const request=promptEvent;promptEvent=null;button.disabled=true;
  try{
   await request.prompt();
   const choice=await request.userChoice;
   status.textContent=choice?.outcome==='accepted'?'Instalación solicitada. Espera a que Chrome termine y verifica AG Enterprise en Ajustes → Aplicaciones.':'Instalación cancelada. Puedes volver a intentarlo desde Chrome.';
  }catch{status.textContent='No fue posible abrir la instalación. Copia el enlace y ábrelo en Chrome.';help.open=true;}
  finally{button.hidden=!promptEvent;button.disabled=false;}
 });
 copy.addEventListener('click',async()=>{
  try{await navigator.clipboard.writeText(entry.href);status.textContent='Enlace copiado. Abre Chrome y pégalo en su barra de direcciones.';}
  catch{url.focus();url.select();status.textContent='Mantén pulsado el enlace seleccionado y elige Copiar.';}
 });
 if('serviceWorker' in navigator&&window.isSecureContext){
  navigator.serviceWorker.register(new URL('service-worker.js',entry).href,{scope:entry.href,updateViaCache:'none'}).then(reg=>{
   if(reg.scope!==entry.href)throw Error('Unexpected Enterprise scope');
  }).catch(()=>{
   if(!promptEvent){help.open=true;status.textContent='No se pudo preparar la instalación de Enterprise. Abre el enlace en Chrome con conexión a Internet y recarga.';}
  });
 }else if(!standalone()){
  help.open=true;status.textContent='Este navegador no permite preparar la instalación. Abre el enlace en Chrome para Android.';
 }
})();
