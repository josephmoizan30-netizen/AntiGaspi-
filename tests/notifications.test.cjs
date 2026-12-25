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

test('warns paid customer before closing time even for a long pickup window, never after expiry',()=>{
 const paid=order('paid',{offers:{title:'Pack',pickup_start:time(-5),pickup_end:time(.25)}});
 assert.ok(n.orderAlerts([paid],'customer',now).some(a=>a.id.endsWith(':pickup-ending')));
 assert.ok(!n.orderAlerts([paid],'merchant',now).some(a=>a.id.endsWith(':pickup-ending')));
 assert.ok(!n.orderAlerts([paid],'customer',now+3600000).some(a=>a.kind==='pickup'));
});
test('device opt-in starts with a baseline and sends each new state or nearby offer only once per session',()=>{
 const tracker=n.deviceTracker(),pending={id:'order:pending',kind:'pending'},paid={id:'order:paid',kind:'paid'};
 assert.deepEqual(tracker.orders([pending]),[]);
 assert.deepEqual(tracker.orders([pending,paid]),[paid]);
 assert.deepEqual(tracker.orders([paid]),[]);
 const nearby={o:{id:'offer1',title:'Private detail'}};
 assert.deepEqual(tracker.nearby([nearby]),[nearby.o]);
 assert.deepEqual(tracker.nearby([nearby]),[]);
 assert.deepEqual(n.deviceTracker().orders([paid]),[]);
});
test('OS notification text is generic and never uses user or order data',()=>{
 for(const kind of ['pickup','order','nearby','test'])assert.equal(typeof n.deviceMessage(kind),'string');
 assert.equal(n.deviceMessage({title:'SECRET',id:'123'}),n.deviceMessage('order'));
});

test('long pickup windows have an upcoming alert and a separate available-now alert exactly once per session',()=>{
 const paid=order('paid',{offers:{title:'Pack',pickup_start:time(1),pickup_end:time(48)}});
 const tracker=n.deviceTracker();
 const before=n.orderAlerts([paid],'customer',now-2*3600000);
 assert.deepEqual(tracker.orders(before),[]);
 const upcoming=n.orderAlerts([paid],'customer',now);
 assert.deepEqual(tracker.orders(upcoming).map(a=>a.id),[paid.id+':pickup']);
 assert.equal(upcoming.find(a=>a.kind==='pickup').title,'Se acerca tu retiro');
 assert.deepEqual(tracker.orders(upcoming),[]);
 const open=n.orderAlerts([paid],'customer',now+3600000);
 assert.deepEqual(tracker.orders(open).map(a=>a.id),[paid.id+':pickup-open']);
 assert.equal(open.find(a=>a.kind==='pickup').title,'Retiro disponible ahora');
 assert.deepEqual(tracker.orders(open),[]);
 assert.ok(!n.orderAlerts([paid],'customer',now+48*3600000).some(a=>a.kind==='pickup'));
 for(const s of ['pending','collected','cancelled'])assert.ok(!n.orderAlerts([{...paid,status:s}],'customer',now).some(a=>a.kind==='pickup'));
});
