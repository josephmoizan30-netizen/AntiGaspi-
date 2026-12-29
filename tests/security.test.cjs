'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const root=path.join(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const security=vm.runInNewContext(read('assets/security.js')+'\nAntiGaspiSecurity;',{
    URL,AbortController,setTimeout,clearTimeout,
});
const order={id:'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',status:'pending',total_amount:3000};
const customer='bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
const other='cccccccc-cccc-4ccc-cccc-cccccccccccc';
const id='dddddddd-dddd-4ddd-dddd-dddddddddddd';
const response={success:true,mode:'TEST',order_id:order.id,payment_id:id,amount:3000,token:'simulated-token',url:'https://webpay3gint.transbank.cl/webpayserver/initTransaction'};
const row={id,order_id:order.id,amount:3000,status:'approved',orders:{customer_id:customer,total_amount:3000,status:'paid'}};

test('accepts a TEST response for the exact pending order',()=>{
    assert.equal(security.validatePaymentResponse(response,order),response.url);
});
test('rejects mode, ID, amount, status, token and response shape mismatches',()=>{
    for(const patch of [{success:false},{mode:'PRODUCTION'},{order_id:other},{payment_id:'invalid'},
        {amount:1},{amount:'3000'},{amount:NaN},{token:' '},{token:'x y'},{url:null}]){
        assert.throws(()=>security.validatePaymentResponse({...response,...patch},order));
    }
    assert.throws(()=>security.validatePaymentResponse(response,{...order,status:'paid'}));
    assert.throws(()=>security.validatePaymentResponse(response,{...order,total_amount:-3000}));
    assert.throws(()=>security.validatePaymentResponse(null,order));
});
test('rejects non-TEST destinations, lookalikes and credential-bearing URLs',()=>{
    for(const url of ['http://webpay3gint.transbank.cl','https://webpay3g.transbank.cl',
        'https://webpay3gint.transbank.cl.example.test','https://webpay3gint.transbank.cl@example.test',
        'https://user@webpay3gint.transbank.cl','https://webpay3gint.transbank.cl:444',
        'javascript:alert(1)','https://webpay3gint.transbank.cl#test','not a URL']){
        assert.throws(()=>security.validatePaymentResponse({...response,url},order));
    }
});
test('payment list fails closed for another user, order or malformed data',()=>{
    assert.deepEqual(security.validatePayments([row],order.id,customer),[row]);
    for(const invalid of [null,[{...row,orders:{customer_id:other}}],[{...row,order_id:other}],
        [{...row,status:'unknown'}],[{...row,amount:-1}],[{...row,id:'x'}]]){
        assert.throws(()=>security.validatePayments(invalid,order.id,customer));
    }
});
test('payment result requires ownership, exact amount and a consistent order state',()=>{
    assert.equal(security.paymentResultIsConsistent(row,customer,id),true);
    assert.equal(security.paymentResultIsConsistent({...row,orders:{...row.orders,status:'collected'}},customer,id),true);
    assert.equal(security.paymentResultIsConsistent({...row,status:'pending',orders:{...row.orders,status:'pending'}},customer,id),true);
    for(const invalid of [null,{...row,id:other},{...row,status:'mystery'},{...row,amount:10},
        {...row,orders:{...row.orders,customer_id:other}},{...row,orders:{...row.orders,status:'pending'}},
        {...row,status:'pending'},{...row,order_id:'x'}]){
        assert.equal(security.paymentResultIsConsistent(invalid,customer,id),false);
    }
});
test('timeout aborts even without AbortSignal.timeout and returns normal results',async()=>{
    assert.equal(await security.withTimeout(async()=>42,100),42);
    await assert.rejects(security.withTimeout(signal=>new Promise((resolve,reject)=>{
        signal.addEventListener('abort',()=>reject(new Error('aborted')),{once:true});
    }),10),/aborted/);
});
test('all HTML pages have CSP, no inline JS and no arbitrary external scripts',()=>{
    for(const file of ['index.html','payment-result.html','index (1).html','webpay-test.html','ayuda.html']){
        const s=read(file);
        assert.match(s,/http-equiv="Content-Security-Policy"/);
        assert.match(s,/content="no-referrer"/);
        assert.doesNotMatch(s,/unsafe-inline|unsafe-eval|\son\w+=|<script\s*>|<style\b/i);
        for(const m of s.matchAll(/<script[^>]*src="([^"]+)"/g)){
            assert.ok(m[1].startsWith('./assets/')||m[1]==='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1');
            if(m[1].startsWith('./'))assert.ok(fs.existsSync(path.join(root,m[1].split('?')[0])));
        }
    }
});
test('legacy duplicate and Webpay test pages cannot start payment transactions',()=>{
    for(const file of ['index (1).html','webpay-test.html']){
        const s=read(file);
        assert.doesNotMatch(s,/<script\b|<form\b|webpay-create|supabase\.co/i);
        assert.match(s,/href="\.\/index\.html"/);
    }
});
test('frontend uses textContent and no dynamic HTML or eval',()=>{
    for(const file of ['assets/app.js','assets/payment-result.js','assets/security.js']){
        assert.doesNotMatch(read(file),/\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|\beval\s*\(|new Function\s*\(/);
    }
});
test('payment creation sends only a verified order ID and uses a non-redirecting request',()=>{
    const s=read('assets/app.js');
    assert.match(s,/body:JSON\.stringify\(\{order_id:order\.id\}\)/);
    assert.match(s,/redirect:'error'/);
    assert.match(s,/validatePaymentResponse\(p,order\)/);
    assert.match(s,/assertCurrent\(context\.revision,context\.user\.id\);\s*const form/);
});

test('help is public, read-only, TEST-labelled and has no third-party requests or forms',()=>{
    const s=read('ayuda.html');
    assert.match(read('index.html'),/href="\.\/ayuda\.html"/);
    assert.match(s,/Modo TEST/);
    assert.match(s,/default-src 'none'/);
    assert.match(s,/form-action 'none'/);
    assert.doesNotMatch(s,/<script\b|<form\b|<input\b|\b(?:src|href)="https?:/i);
    assert.match(s,/href="\.\/index\.html"/);
});

test('approved public slogan and private Enterprise referrer policy',()=>{
    assert.match(read('index.html'),/<p class="hero-note">Come rico, paga menos y evita el desperdicio\.<\/p>/);
    assert.match(read('enterprise/index.html'),/<meta name="referrer" content="no-referrer">/);
});
