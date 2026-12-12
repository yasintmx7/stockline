import test from 'node:test';
import assert from 'node:assert/strict';
import {encodeFunctionData} from 'viem';
import {CLASSIC,classicAbi,USDC,WETH} from './contracts.js';
import {validateSwap} from './swap-validation.js';
const recipient='0x000000000000000000000000000000000000dead';
function make(route=[{from:USDC,to:WETH,stable:false,factory:CLASSIC.factory}]){const q={tokenIn:USDC,tokenOut:WETH,amountIn:'1000000',amountOut:'1000',minAmountOut:'995',recipient,to:CLASSIC.router,spender:CLASSIC.router,value:'0',deadline:2000000000};q.data=encodeFunctionData({abi:classicAbi,functionName:'swapExactTokensForTokens',args:[1000000n,995n,route,recipient,2000000000n]});return q;}
const expected={tokenIn:USDC,tokenOut:WETH,amountIn:'1000000',recipient,slippageBps:50};
test('classic routes bind the trade and factory',()=>{assert.equal(validateSwap(make(),expected),true);assert.throws(()=>validateSwap(make([{from:USDC,to:WETH,stable:true,factory:recipient}]),expected),/factory/);});
test('classic routes reject disconnected hops and wrong recipient',()=>{assert.throws(()=>validateSwap(make([{from:USDC,to:WETH,stable:false,factory:CLASSIC.factory},{from:USDC,to:WETH,stable:true,factory:CLASSIC.factory}]),expected),/continuity/);const q=make();q.recipient=CLASSIC.factory;assert.throws(()=>validateSwap(q,{...expected,recipient:CLASSIC.factory}),/reviewed trade/);});
