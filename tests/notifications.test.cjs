const {test}=require('node:test');
const assert=require('node:assert/strict');
const n=require('../assets/notifications.js');
const now=Date.parse('2026-12-17T20:00:00Z'),time=h=>new Date(now+h*3600000).toISOString();
const order=(status,overrides={})=>({id:'order-'+status,status,created_at:time(-1),offers:{title:'Pack',pickup_start:time(1),pickup_end:time(2)},...overrides});
test('alerts are based on actual order state and only paid orders get pickup reminders',()=>{
 const list=n.orderAlerts([order('pending'),order('paid'),order('cancelled'),order('collected')],'customer',now);
 assert.deepEqual(list.map(a=>a.kind).sort(),['closed','done','paid','pending','pickup']);
 assert.equal(list[0].kind,'pickup');
 const merchant=n.orderAlerts([order('pending'),order('paid')],'merchant',now);
 assert.ok(merchant.some(a=>a.title==='Nueva reserva'));
 assert.ok(!merchant.some(a=>a.kind==='pickup'));
});
test('expired, missing and future pickup windows do not produce false reminders',()=>{
 for(const offer of [null,{pickup_start:time(-2),pickup_end:time(-1)},{pickup_start:time(3),pickup_end:time(4)},{pickup_start:time(1),pickup_end:time(0)}]){
  assert.deepEqual(n.orderAlerts([order('paid',{offers:offer})],'customer',now).map(a=>a.kind),['paid']);
 }
 assert.equal(n.orderAlerts([order('pending')],'other',now).length,0);
});
test('new offer alert counts only valid recent offers within five kilometers',()=>{
 const r=(km,created)=>({km,o:{created_at:created}});
 assert.equal(n.nearbyNew([r(0,time(-2)),r(5,time(-23)),r(6,time(-1)),r(null,time(-1)),r(1,time(-25)),r(1,time(1)),r(1,null)],now).length,2);
});
