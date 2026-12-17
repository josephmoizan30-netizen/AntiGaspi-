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
    function rank(rows,city,position){
        const q=normalize(city);
        return rows.filter(o=>!q||normalize(o.businesses?.city).includes(q)).map(o=>({o,km:distance(position,o.businesses)})).sort((a,b)=>(a.km??Infinity)-(b.km??Infinity));
    }
    function parse(lat,lon){
        if(!['number','string'].includes(typeof lat)||!['number','string'].includes(typeof lon)||!String(lat).trim()||!String(lon).trim())return null;
        const latitude=Number(lat),longitude=Number(lon);
        return valid(latitude,longitude)?{latitude:Number(latitude.toFixed(5)),longitude:Number(longitude.toFixed(5))}:null;
    }
    return {valid,normalize,distance,rank,parse};
})());
if(typeof module!=='undefined')module.exports=AntiGaspiGeo;
