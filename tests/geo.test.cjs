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

test('search combines accent-insensitive business name, address and city; optional radius excludes unknown locations',()=>{
 const near={businesses:{name:'Panadería Los Andes',city:'Santiago',address:'Av. Central 123',latitude:-33.45,longitude:-70.66}};
 const far={businesses:{name:'Panadería Norte',city:'Santiago',address:'Av. Central 900',latitude:-33.52,longitude:-70.7}};
 const unknown={businesses:{name:'Panadería Sur',city:'Santiago',address:'Av. Central 53',latitude:null,longitude:null}};
 const pos={latitude:-33.45,longitude:-70.66};
 assert.deepEqual(geo.rank([far,unknown,near],'panaderia central santiago',pos,3).map(x=>x.o),[near]);
 assert.deepEqual(geo.rank([far,unknown,near],'central 123',null,3).map(x=>x.o),[near]);
 assert.deepEqual(geo.rank([far,unknown,near],'santiago',pos,0).map(x=>x.o),[near,far,unknown]);
 assert.equal(geo.rank([unknown],'santiago',null,5).length,1);
});
test('directions contain only public shop destination, using address when GPS is missing',()=>{
 const b={name:'Comercio',address:'Calle 12 & 15',city:'Santiago',latitude:null,longitude:null};
 const address=new URL(geo.directions(b));
 assert.equal(address.origin,'https://www.google.com');
 assert.equal(address.searchParams.get('destination'),'Calle 12 & 15, Santiago, Chile');
 assert.deepEqual([...address.searchParams.keys()],['api','destination']);
 assert.equal(new URL(geo.directions({...b,latitude:-33.45,longitude:-70.66})).searchParams.get('destination'),'-33.45,-70.66');
 assert.equal(geo.directions({city:'Santiago'}),null);
});
