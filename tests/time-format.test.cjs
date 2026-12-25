'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
// Load the actual display formatter from each entry point without bootstrapping its SDK.
for(const [file,seconds] of [['app.js',true],['enterprise.js',false],['payment-result.js',true]]){
 test(file+' uses 24-hour Chile continental time (including midnight and winter)',()=>{
  const source=fs.readFileSync(path.join(__dirname,'../assets',file),'utf8');
  const line=source.split('\n').find(line=>line.startsWith('function date(')||line.startsWith('const date='));
  assert.ok(line);
  const format=vm.runInNewContext(line+'\n;date');
  const cases=[['2026-12-25T17:33:16Z','14:33'],['2026-12-25T03:05:00Z','00:05'],['2026-12-25T12:07:00Z','09:07'],['2026-07-25T18:33:16Z','14:33']];
  for(const [instant,expected] of cases){
   const result=format(instant);
   assert.match(result,new RegExp('\\b'+expected+(seconds?':\\d{2}':'')+'\\b'));
   assert.doesNotMatch(result,/\b[ap]\.?\s*m\.?\b/i);
   assert.equal(result,format(new Date(instant)));
  }
 });
}
