'use strict';
// Public shop locations only. Customer GPS is never used to request tiles.
const AntiGaspiMap=(()=>{
  const TILE=256, limit=85.05112878;
  const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
  function project(lat,lon,z){
    const size=TILE*2**z, s=Math.sin(clamp(lat,-limit,limit)*Math.PI/180);
    return {x:(lon+180)/360*size,y:(0.5-Math.log((1+s)/(1-s))/(4*Math.PI))*size};
  }
  function groups(ranked){
    const points=new Map();
    ranked.forEach(({o,km})=>{
      const b=o.businesses;
      if(!b||!AntiGaspiGeo.valid(b.latitude,b.longitude))return;
      const key=b.id||JSON.stringify([b.name,b.address,b.latitude,b.longitude]);
      if(!points.has(key))points.set(key,{b,km,offers:[]});
      points.get(key).offers.push(o);
    });
    return [...points.values()];
  }
  let points=[],zoom=13,center=null,tiles=new Map(),selected=null,drag=null,opened=false;
  const $=id=>document.getElementById(id);
  function node(tag,value,cls){const n=document.createElement(tag);if(value)n.textContent=value;if(cls)n.className=cls;return n;}
  function fit(){
    const view=$('mapViewport'),w=view.clientWidth,h=view.clientHeight;
    if(!w||!h||!points.length)return;
    for(zoom=15;zoom>2;zoom--){
      const p=points.map(({b})=>project(b.latitude,b.longitude,zoom));
      if(Math.max(...p.map(a=>a.x))-Math.min(...p.map(a=>a.x))<=w-70&&Math.max(...p.map(a=>a.y))-Math.min(...p.map(a=>a.y))<=h-70)break;
    }
    const p=points.map(({b})=>project(b.latitude,b.longitude,zoom));
    center={x:(Math.min(...p.map(a=>a.x))+Math.max(...p.map(a=>a.x)))/2,y:(Math.min(...p.map(a=>a.y))+Math.max(...p.map(a=>a.y)))/2};
    draw();
  }
  function position(n,x,y){n.style.left=x+'px';n.style.top=y+'px';}
  function draw(){
    const view=$('mapViewport'),layer=$('mapTiles'),pins=$('mapPins');
    if(!opened||!center||!points.length||!view.clientWidth)return;
    const w=view.clientWidth,h=view.clientHeight,size=TILE*2**zoom;
    center.x=clamp(center.x,0,size);center.y=clamp(center.y,0,size);
    const left=center.x-w/2,top=center.y-h/2,newTiles=new Set();
    for(let x=Math.floor(left/TILE);x<=Math.floor((left+w-1)/TILE);x++){
      for(let y=Math.floor(top/TILE);y<=Math.floor((top+h-1)/TILE);y++){
        if(x<0||x>=2**zoom||y<0||y>=2**zoom)continue;
        const key=zoom+'/'+x+'/'+y;newTiles.add(key);
        let im=tiles.get(key);
        if(!im){
          im=node('img');im.alt='';im.draggable=false;im.width=im.height=TILE;
          // Keep no-referrer on auth/payment links; send origin only for OSM tiles.
          im.referrerPolicy='origin';im.onerror=()=>{if(opened){$('mapTileStatus').hidden=false;}};
          im.src='https://tile.openstreetmap.org/'+key+'.png';tiles.set(key,im);layer.append(im);
        }
        position(im,x*TILE-left,y*TILE-top);
      }
    }
    for(const [key,im] of tiles)if(!newTiles.has(key)){im.remove();tiles.delete(key);}
    pins.replaceChildren();
    points.forEach((p,i)=>{
      const xy=project(p.b.latitude,p.b.longitude,zoom),x=xy.x-left,y=xy.y-top;
      if(x<0||x>w||y<0||y>h)return;
      const pin=node('button',String(p.offers.length),'map-pin');pin.type='button';pin.setAttribute('aria-label',p.b.name+': '+p.offers.length+' oferta(s)');pin.setAttribute('aria-pressed',String(selected===i));position(pin,x,y);pin.onclick=()=>choose(i);pins.append(pin);
    });
    $('mapZoomIn').disabled=zoom>=17;$('mapZoomOut').disabled=zoom<=2;
  }
  function choose(i){
    selected=i;const p=points[i],box=$('mapSelection');box.replaceChildren();box.hidden=false;
    box.append(node('h3',p.b.name),node('p',p.b.address+' · '+p.b.city));
    if(p.km!==null)box.append(node('p','A '+p.km.toLocaleString('es-CL',{maximumFractionDigits:1})+' km en línea recta','distance'));
    for(const o of p.offers){
      const b=node('button',o.title+' · $'+Number(o.sale_price).toLocaleString('es-CL')+' / '+({kg:'kg',unit:'unidad',pack:'pack'}[o.sale_unit]||'pack'),'map-offer-link');b.type='button';
      b.onclick=()=>{const target=document.getElementById('offer-'+o.id);if(target){target.scrollIntoView({block:'start'});target.focus({preventScroll:true});}};box.append(b);
    }
    [...$('mapPins').children].forEach(pin=>pin.setAttribute('aria-pressed',String(pin.getAttribute('aria-label')===p.b.name+': '+p.offers.length+' oferta(s)')));
  }
  function clear(){
    opened=false;points=[];center=null;selected=null;drag=null;tiles.clear();
    if(!$('mapPanel'))return;
    $('mapPanel').hidden=true;$('mapToggle').setAttribute('aria-expanded','false');$('mapToggle').textContent='Ver mapa de comercios';$('mapTiles').replaceChildren();$('mapPins').replaceChildren();$('mapSelection').replaceChildren();$('mapSelection').hidden=true;$('mapTileStatus').hidden=true;
  }
  function update(ranked){
    points=groups(ranked);selected=null;$('mapSelection').hidden=true;$('mapSelection').replaceChildren();
    $('mapSummary').textContent=points.length?points.length+' comercio(s) con ubicación · '+ranked.filter(r=>!r.o.businesses||!AntiGaspiGeo.valid(r.o.businesses.latitude,r.o.businesses.longitude)).length+' oferta(s) sin ubicación.':'Todavía no hay comercios con ubicación publicada para esta búsqueda.';
    $('mapViewport').hidden=!points.length;$('mapControls').hidden=!points.length;
    if(!points.length){tiles.clear();$('mapTiles').replaceChildren();$('mapPins').replaceChildren();center=null;}
    if(opened&&points.length)fit();
  }
  function changeZoom(delta){if(!center)return;const z=clamp(zoom+delta,2,17),scale=2**(z-zoom);center={x:center.x*scale,y:center.y*scale};zoom=z;draw();}
  function bind(){
    const v=$('mapViewport');
    $('mapToggle').onclick=()=>{
      opened=!opened;$('mapPanel').hidden=!opened;$('mapToggle').setAttribute('aria-expanded',String(opened));$('mapToggle').textContent=opened?'Ocultar mapa':'Ver mapa de comercios';
      if(opened&&points.length)fit();
    };
    $('mapZoomIn').onclick=()=>changeZoom(1);$('mapZoomOut').onclick=()=>changeZoom(-1);$('mapFit').onclick=fit;
    v.addEventListener('pointerdown',e=>{if(!center||e.target.closest('button'))return;drag={x:e.clientX,y:e.clientY,id:e.pointerId};v.setPointerCapture(e.pointerId);});
    v.addEventListener('pointermove',e=>{if(!drag||drag.id!==e.pointerId)return;center.x-=e.clientX-drag.x;center.y-=e.clientY-drag.y;drag.x=e.clientX;drag.y=e.clientY;draw();});
    for(const event of ['pointerup','pointercancel','lostpointercapture'])v.addEventListener(event,()=>{drag=null;});
    v.addEventListener('keydown',e=>{if(e.target!==v||!center)return;const shifts={ArrowLeft:[-80,0],ArrowRight:[80,0],ArrowUp:[0,-80],ArrowDown:[0,80]};if(shifts[e.key]){e.preventDefault();center.x+=shifts[e.key][0];center.y+=shifts[e.key][1];draw();}});
    window.addEventListener('resize',()=>{if(opened&&center)draw();});
  }
  return {bind,update,clear,project};
})();
