import {test} from 'node:test';
import assert from 'node:assert/strict';
import {strictUnits,closeQuantity,triggerOrder,liquidationEstimate,feeUpperRate,checkResult,limitPrice,cappedPrice} from './trading.js';
import {usSession} from './session.js';

test('spot amounts preserve precision and never round excess decimals',()=>{
  assert.equal(strictUnits('9007199254740993.000001',6),9007199254740993000001n);
  assert.throws(()=>strictUnits('0.0000001',6));assert.throws(()=>strictUnits('0',6));assert.throws(()=>strictUnits('1e3',6));
});
test('typed limit prices are preserved or rejected, never silently rounded',()=>{
  assert.equal(limitPrice('123.4500',3),'123.45');assert.equal(limitPrice('123456',3),'123456');
  assert.throws(()=>limitPrice('123.456',3));assert.throws(()=>limitPrice('0.0001',3));
});
test('market cap rounding never exceeds the displayed slippage boundary',()=>{
  for(const reference of [0.12345,127.92,999.99,26391]){
    assert.ok(Number(cappedPrice(reference,true,3))<=reference*1.005);
    assert.ok(Number(cappedPrice(reference,false,3))>=reference*.995);
  }
});
test('partial closes floor to supported units and cannot become zero',()=>{
  assert.equal(closeQuantity('-1.003',50,3),'0.501');assert.equal(closeQuantity('1.003',100,3),'1.003');
  assert.throws(()=>closeQuantity('0.001',25,3));assert.throws(()=>closeQuantity('2',101,3));
});
test('long and short triggers always reduce and reject immediately crossed levels',()=>{
  const m={id:110002,szDecimals:3};
  const long=triggerOrder(m,{szi:'2'},'sl','95',100);
  assert.equal(long.b,false);assert.equal(long.r,true);assert.equal(long.t.trigger.triggerPx,'95');
  const short=triggerOrder(m,{szi:'-2'},'tp','90',100);
  assert.equal(short.b,true);assert.equal(short.r,true);assert.equal(short.s,'2');
  assert.throws(()=>triggerOrder(m,{szi:'2'},'sl','105',100));
  assert.throws(()=>triggerOrder(m,{szi:'-2'},'sl','95',100));
});
test('isolated liquidation uses maintenance rather than leverage-only shortcut',()=>{
  const args={price:100,size:1,leverage:5,tiers:[{lowerBound:'0',maxLeverage:10}]};
  assert.ok(Math.abs(liquidationEstimate({...args,isBuy:true})-80/.95)<1e-8);
  assert.ok(Math.abs(liquidationEstimate({...args,isBuy:false})-120/1.05)<1e-8);
  assert.equal(liquidationEstimate({...args,tiers:[]}),null);
});
test('tiered liquidation maintenance is continuous at a tier boundary',()=>{
  const result=liquidationEstimate({price:100,size:100,leverage:5,isBuy:true,tiers:[{lowerBound:'0',maxLeverage:10},{lowerBound:'5000',maxLeverage:5}]});
  const maintenance=result*100*.1-250;
  assert.ok(Math.abs(2000+100*(result-100)-maintenance)<1e-6);
});
test('fee estimate incorporates deployer scale and growth mode',()=>{
  assert.equal(feeUpperRate({userCrossRate:'0.00045'},1,'enabled'),0.00009);
  assert.equal(feeUpperRate(null,1),null);
});
test('nested venue rejection is surfaced even with top-level success',()=>{
  assert.throws(()=>checkResult({status:'ok',response:{data:{statuses:[{error:'Insufficient margin'}]}}}),/Insufficient margin/);
});
test('US session honors DST, weekends, holidays and early close',()=>{
  assert.equal(usSession(new Date('2026-06-15T14:00:00Z')).open,true);
  assert.equal(usSession(new Date('2026-12-14T14:00:00Z')).open,false);
  assert.equal(usSession(new Date('2026-12-13T16:00:00Z')).open,false);
  assert.equal(usSession(new Date('2026-12-25T16:00:00Z')).open,false);
  assert.equal(usSession(new Date('2026-11-27T18:30:00Z')).open,false);
  assert.equal(usSession(new Date('2026-11-27T17:00:00Z')).early,true);
});
