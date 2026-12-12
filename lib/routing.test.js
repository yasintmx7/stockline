import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseRoute} from './routing.js';
const quote={provider:'Aggregator',amountOut:'1000',amountOutUsd:'10',gasEstimate:'100000',gasUsd:'1',sources:['pool']};
test('Auto selects better estimated net output even when gross output is lower',()=>{
  const result=chooseRoute([quote,{...quote,provider:'Direct',amountOut:'1050',gasUsd:'2'}]);
  assert.equal(result.provider,'Aggregator');assert.equal(result.alternatives.length,2);assert.match(result.comparisonBasis,/minus network gas/);
});
test('Auto uses exact raw output when comparable gas pricing is missing',()=>{
  const a={...quote,amountOut:'1000000000000000000000000000000',amountOutUsd:undefined,gasUsd:undefined};
  const b={...a,provider:'Direct',amountOut:'1000000000000000000000000000001'};
  assert.equal(chooseRoute([a,b]).provider,'Direct');assert.match(chooseRoute([a,b]).comparisonBasis,/unavailable/);
});
test('Auto handles one available engine and estimates direct gas using the shared gas reference',()=>{
  assert.match(chooseRoute([quote]).notice,/Only one/);
  const result=chooseRoute([quote,{...quote,provider:'Direct',gasUsd:undefined,gasEstimate:'50000'}]);
  assert.equal(result.provider,'Direct');assert.equal(result.gasUsd,'0.5');
});
