'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const html=fs.readFileSync('enterprise/index.html','utf8'), js=fs.readFileSync('assets/enterprise.js','utf8');
test('Enterprise has eleven independent authenticated views and a private home screen',()=>{
 const links=[...html.matchAll(/data-view-link="([^"]+)"/g)].map(m=>m[1]);
 const screens=[...html.matchAll(/data-enterprise-view="([^"]+)" id="view-([^"]+)"( hidden)?/g)];
 assert.equal(links.length,11);assert.equal(new Set(links).size,11);
 assert.deepEqual(screens.map(x=>x[1]),['inicio',...screens.filter(x=>x[1]!=='inicio').map(x=>x[1])]);
 assert.deepEqual(screens.slice(1).map(x=>x[1]).sort(),links.slice().sort());
 for(const m of screens){assert.equal(m[1],m[2]);assert.equal(Boolean(m[3]),m[1]!=='inicio');}
 assert.match(html,/<section id="dashboard" hidden>/);
 assert.match(js,/authorized&&Object\.hasOwn\(VIEW_TITLES,requested\)/);
 assert.match(js,/history\.pushState/);assert.match(js,/popstate/);assert.match(js,/persistSession:false/);
 assert.match(js,/activeView==='verificaciones'/);assert.match(js,/verificationLoad\+\+/);
 const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);assert.equal(ids.length,new Set(ids).size,'duplicate IDs');
 for(const id of ['commission','gross','merchant','entries','businesses','settlements','verificationList','analyticsMetrics','accountMetrics','installationMetrics','analyticsDaily','logout'])assert.ok(ids.includes(id),id);
});
