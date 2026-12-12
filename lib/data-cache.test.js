import test from 'node:test';
import assert from 'node:assert/strict';
import {createDataCache,normalizeCandles} from './data-cache.js';
test('concurrent candle and trade metadata reads share one provider request',async()=>{
  const cached=createDataCache();let calls=0,release;
  const fetchData=()=>{calls++;return new Promise(resolve=>release=resolve);};
  const a=cached('pool',1000,fetchData),b=cached('pool',1000,fetchData);
  await Promise.resolve();assert.equal(calls,1);release({token:'Base'});
  assert.deepEqual(await a,await b);await cached('pool',1000,fetchData);assert.equal(calls,1);
});
test('provider failures can be retried instead of being cached forever',async()=>{
  const cached=createDataCache();await assert.rejects(cached('pool',1000,()=>{throw new Error('429');}));
  assert.equal(await cached('pool',1000,()=>42),42);
});
test('candles are chronological, unique and exclude invalid OHLC values',()=>{
  const rows=[[2,10,12,9,11,2],[1,9,11,8,10,3],[2,10,13,9,12,4],[3,10,9,8,11,1],[4,0,0,0,0,0],['bad',1,2,1,2,1]];
  assert.deepEqual(normalizeCandles(rows),[{t:1000,o:9,h:11,l:8,c:10,v:3},{t:2000,o:10,h:13,l:9,c:12,v:4}]);
});
