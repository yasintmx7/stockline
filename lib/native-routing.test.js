import test from 'node:test';
import assert from 'node:assert/strict';
import {encodeFunctionData} from 'viem';
import {NATIVE_TOKEN,WETH,USDC,SOURCES,CLASSIC,classicAbi,uniRouterAbi} from './contracts.js';
import {encodePath,validateSwap} from './swap-validation.js';
const recipient='0x000000000000000000000000000000000000dead';
const deadline=2000000000;
function make(provider,nativeIn){
 const tokenIn=nativeIn?NATIVE_TOKEN:USDC,tokenOut=nativeIn?USDC:NATIVE_TOKEN;
 const from=nativeIn?WETH:USDC,to=nativeIn?USDC:WETH;
 const q={tokenIn,tokenOut,amountIn:'1000000',amountOut:'1000',minAmountOut:'995',recipient,deadline,value:nativeIn?'1000000':'0'};
 if(provider==='classic'){
  q.to=q.spender=CLASSIC.router;
  const tail=[995n,[{from,to,stable:false,factory:CLASSIC.factory}],recipient,BigInt(deadline)];
  q.data=encodeFunctionData({abi:classicAbi,functionName:nativeIn?'swapExactETHForTokens':'swapExactTokensForETH',args:nativeIn?tail:[1000000n,...tail]});
 }else{
  q.to=q.spender=SOURCES.find(s=>s.kind==='uni').router;q.path=encodePath([from,to],[500]);
  const swap=encodeFunctionData({abi:uniRouterAbi,functionName:'exactInput',args:[{path:q.path,recipient:nativeIn?recipient:q.to,amountIn:1000000n,amountOutMinimum:995n}]});
  const settlement=encodeFunctionData({abi:uniRouterAbi,functionName:nativeIn?'refundETH':'unwrapWETH9',args:nativeIn?[]:[995n,recipient]});
  q.data=encodeFunctionData({abi:uniRouterAbi,functionName:'multicall',args:[BigInt(deadline),[swap,settlement]]});
 }
 return q;
}
for(const provider of ['classic','uniswap'])for(const nativeIn of [true,false]){
 test(provider+' native '+(nativeIn?'input':'output')+' binds reviewed trade',()=>{
  const q=make(provider,nativeIn),expected={tokenIn:q.tokenIn,tokenOut:q.tokenOut,recipient,amountIn:q.amountIn,slippageBps:50};
  assert.equal(validateSwap(q,expected),true);
  assert.throws(()=>validateSwap({...q,value:nativeIn?'999999':'1'},expected),/value/);
  assert.throws(()=>validateSwap({...q,spender:recipient},expected),/approval/);
  assert.throws(()=>validateSwap({...q,minAmountOut:'994'},expected),/slippage/);
 });
}
