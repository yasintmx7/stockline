import test from 'node:test';
import assert from 'node:assert/strict';
import {observePrice} from './live-candle.js';
test('live price updates the current OHLC without inventing volume',()=>{
 const rows=[{t:60000,o:10,h:12,l:9,c:11,v:500}];
 assert.deepEqual(observePrice(rows,13,80000,60000),[{t:60000,o:10,h:13,l:9,c:13,v:500}]);assert.equal(rows[0].c,11);
});
test('new observed candles start at actual samples and do not fill missing intervals',()=>{
 const rows=[{t:60000,o:10,h:12,l:9,c:11,v:500}];
 const next=observePrice(rows,15,250000,60000);assert.equal(next.length,2);assert.deepEqual(next[1],{t:240000,o:15,h:15,l:15,c:15,v:0,observed:true});assert.equal(observePrice(next,14,50000,60000),next);
});
