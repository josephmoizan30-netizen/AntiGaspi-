'use strict';
(()=>{
 const panel=document.getElementById('enterpriseInstall'),button=document.getElementById('enterpriseInstallButton'),status=document.getElementById('enterpriseInstallStatus');
 if(!panel||!button||!status)return;
 let promptEvent=null;
 if(matchMedia('(display-mode: standalone)').matches||navigator.standalone===true)panel.hidden=true;
 window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();promptEvent=event;button.hidden=false;});
 window.addEventListener('appinstalled',()=>{panel.hidden=true;promptEvent=null;});
 button.addEventListener('click',async()=>{if(!promptEvent)return;const request=promptEvent;promptEvent=null;button.disabled=true;try{await request.prompt();await request.userChoice;status.textContent='Busca AG Enterprise en tu pantalla de inicio.';}catch{status.textContent='Usa el menú de tu navegador para instalar.';}finally{button.hidden=true;button.disabled=false;}});
 if('serviceWorker' in navigator&&window.isSecureContext)window.addEventListener('load',()=>navigator.serviceWorker.register('./service-worker.js',{scope:'./'}).catch(()=>{}));
})();
