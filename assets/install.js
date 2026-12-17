'use strict';
(()=>{
    const panel=document.getElementById('installPanel'),button=document.getElementById('installButton'),info=document.getElementById('installStatus');
    if(!panel||!button||!info)return;
    let promptEvent=null,installedThisPage=false;
    const installed=()=>window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
    function sync(){
        panel.hidden=installedThisPage||installed();
        button.hidden=!promptEvent;
    }
    function completed(){
        promptEvent=null;installedThisPage=true;panel.hidden=true;
    }
    window.addEventListener('beforeinstallprompt',event=>{
        event.preventDefault();promptEvent=event;sync();
    });
    window.addEventListener('appinstalled',completed);
    button.addEventListener('click',async()=>{
        if(!promptEvent)return;
        const request=promptEvent;promptEvent=null;button.disabled=true;
        try{
            await request.prompt();
            const choice=await request.userChoice;
            if(choice?.outcome==='accepted'){info.textContent='Instalación solicitada. Busca AntiGaspi en tu pantalla de inicio.';}
            else info.textContent='Puedes instalar AntiGaspi más adelante desde el menú de tu navegador.';
        }catch{info.textContent='Usa el menú del navegador para añadir AntiGaspi a tu pantalla de inicio.';}
        finally{button.disabled=false;sync();}
    });
    sync();
    if('serviceWorker' in navigator&&window.isSecureContext){
        window.addEventListener('load',()=>navigator.serviceWorker.register('./service-worker.js',{scope:'./'}).catch(()=>{}));
    }
})();
