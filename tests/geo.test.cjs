const {test}=require('node:test');
const assert=require('node:assert/strict');
const geo=require('../assets/geo.js');
test('coordinates reject blanks, infinity, invalid ranges and missing values',()=>{
 assert.equal(geo.parse('',0),null);
 assert.equal(geo.parse(91,0),null);
 assert.equal(geo.parse(0,Infinity),null);
 assert.deepEqual(geo.parse(-33.456789,-70.123456),{latitude:-33.45679,longitude:-70.12346});
 assert.equal(geo.distance(null,{latitude:0,longitude:0}),null);
});
test('distance and accent-insensitive city filter sort nearby before unknown',()=>{
 const near={businesses:{city:'Santiago',latitude:-33.45,longitude:-70.66}};
 const far={businesses:{city:'Santiago',latitude:-33.52,longitude:-70.7}};
 const unknown={businesses:{city:'Santiago',latitude:null,longitude:null}};
 const other={businesses:{city:'Valparaíso',latitude:-33,longitude:-71}};
 const pos={latitude:-33.45,longitude:-70.66};
 assert.equal(geo.distance(pos,near.businesses),0);
 assert.deepEqual(geo.rank([far,unknown,near,other],'Santiago',pos).map(x=>x.o),[near,far,unknown]);
 assert.deepEqual(geo.rank([other],'valparaiso',null).map(x=>x.o),[other]);
});
