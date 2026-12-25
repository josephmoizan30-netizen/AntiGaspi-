'use strict';
const AntiGaspiGeo=Object.freeze((()=>{
    const valid=(lat,lon)=>typeof lat==='number'&&typeof lon==='number'&&Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180;
    const normalize=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
    function distance(a,b){
        if(!a||!b||!valid(a.latitude,a.longitude)||!valid(b.latitude,b.longitude))return null;
        const rad=x=>x*Math.PI/180,dlat=rad(b.latitude-a.latitude),dlon=rad(b.longitude-a.longitude);
        const h=Math.sin(dlat/2)**2+Math.cos(rad(a.latitude))*Math.cos(rad(b.latitude))*Math.sin(dlon/2)**2;
        return 6371*2*Math.asin(Math.sqrt(Math.max(0,Math.min(1,h))));
    }
    function rank(rows,city,position,radius=0){
        const terms=normalize(city).split(/\s+/).filter(Boolean);
        const limit=Number(radius),within=valid(position?.latitude,position?.longitude)&&[1,3,5,10,20].includes(limit);
        return rows.filter(o=>{
            const b=o.businesses, haystack=normalize([b?.city,b?.name,b?.address].filter(Boolean).join(' '));
            return terms.every(q=>haystack.includes(q));
        }).map(o=>({o,km:distance(position,o.businesses)}))
          .filter(r=>!within||(r.km!==null&&r.km<=limit))
          .sort((a,b)=>(a.km??Infinity)-(b.km??Infinity));
    }
    function parse(lat,lon){
        if(!['number','string'].includes(typeof lat)||!['number','string'].includes(typeof lon)||!String(lat).trim()||!String(lon).trim())return null;
        const latitude=Number(lat),longitude=Number(lon);
        return valid(latitude,longitude)?{latitude:Number(latitude.toFixed(5)),longitude:Number(longitude.toFixed(5))}:null;
    }
    function directions(b){
        if(!b)return null;
        const destination=valid(b.latitude,b.longitude)?b.latitude+','+b.longitude:
            [b.address,b.city,'Chile'].filter(Boolean).join(', ');
        if(!valid(b.latitude,b.longitude)&&(!b.address||!b.city))return null;
        return 'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(destination);
    }
    return {valid,normalize,distance,rank,parse,directions};
})());
if(typeof module!=='undefined')module.exports=AntiGaspiGeo;
