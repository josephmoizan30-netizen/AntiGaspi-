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
        window.addEventListener('load',async()=>{
            const root=new URL('./',window.location.href);
            const scope=new URL('index.html',root).href;
            if(new URL(window.location.href).pathname!==new URL(scope).pathname)return;
            const script=new URL('service-worker.js',root).href;
            try{
                const reg=await navigator.serviceWorker.register(script,{scope,updateViaCache:'none'});
                // Retire only the previous public registration, not Enterprise.
                const retireLegacy=async()=>{
                    if(reg.active?.state!=='activated')return;
                    const old=await navigator.serviceWorker.getRegistration(root.href);
                    if(!old||old.scope!==root.href)return;
                    const worker=old.active||old.waiting||old.installing;
                    if(worker?.scriptURL===script)await old.unregister();
                };
                const candidate=reg.installing||reg.waiting;
                if(candidate)candidate.addEventListener('statechange',()=>retireLegacy().catch(()=>{}));
                await retireLegacy();
            }catch{/* Installation may still be offered natively by the browser. */}
        });
    }
})();
