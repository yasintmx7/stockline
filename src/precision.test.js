import { test } from 'node:test';
import assert from 'node:assert/strict';
import { perpPrice, perpSize } from './precision.js';
test('perpetual price respects significant figures and decimal cap',()=>{assert.equal(perpPrice(123.4567,2),'123.46');assert.equal(perpPrice(0.1234567,4),'0.12');assert.throws(()=>perpPrice(0,2));});
test('reject quantities that would silently round during execution',()=>{assert.equal(perpSize('1.25',2),'1.25');assert.throws(()=>perpSize('1.251',2));assert.throws(()=>perpSize('0',2));assert.throws(()=>perpSize('-2',2));});
