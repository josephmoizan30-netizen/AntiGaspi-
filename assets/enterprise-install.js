'use strict';
(()=>{
 const panel=document.getElementById('enterpriseInstall'),button=document.getElementById('enterpriseInstallButton'),status=document.getElementById('enterpriseInstallStatus');
 if(!panel||!button||!status)return;
 let promptEvent=null;
 const standalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
 if(standalone)panel.hidden=true;
 window.addEventListener('beforeinstallprompt',event=>{
  event.preventDefault();
  if(standalone||panel.hidden)return;
  promptEvent=event;button.hidden=false;
 });
 window.addEventListener('appinstalled',()=>{panel.hidden=true;promptEvent=null;button.hidden=true;});
 button.addEventListener('click',async()=>{
  if(!promptEvent)return;
  const request=promptEvent;promptEvent=null;button.disabled=true;
  try{
   await request.prompt();
   const choice=await request.userChoice;
   if(!panel.hidden)status.textContent=choice.outcome==='accepted'?'Instalación solicitada. Espera a que Chrome termine y busca AG Enterprise en tus aplicaciones.':'Instalación cancelada. Puedes intentarlo desde el menú de Chrome.';
  }catch{if(!panel.hidden)status.textContent='No fue posible abrir la instalación. Recarga la página e inténtalo de nuevo.';}
  finally{button.hidden=!promptEvent;button.disabled=false;}
 });
 if('serviceWorker' in navigator&&window.isSecureContext){
  navigator.serviceWorker.register('./service-worker.js',{scope:'./',updateViaCache:'none'}).catch(()=>{
   if(!panel.hidden&&!promptEvent)status.textContent='No se pudo preparar la instalación. Recarga la página en Chrome con conexión a Internet.';
  });
 }
})();
