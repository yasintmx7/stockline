import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeFunctionData,encodeFunctionData} from 'viem';
import {NATIVE_TOKEN,WETH,USDC,SOURCES,CLASSIC,classicAbi,uniRouterAbi,slipRouterAbi} from './contracts.js';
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
  const source=SOURCES.find(s=>s.id===provider),uni=source.kind==='uni',abi=uni?uniRouterAbi:slipRouterAbi;
  q.to=q.spender=source.router;q.path=encodePath([from,to],[uni?500:100]);
  const swap=encodeFunctionData({abi,functionName:'exactInput',args:[{path:q.path,recipient:nativeIn?recipient:q.to,amountIn:1000000n,amountOutMinimum:995n,deadline:BigInt(deadline)}]});
  const settlement=encodeFunctionData({abi,functionName:nativeIn?'refundETH':'unwrapWETH9',args:nativeIn?[]:[995n,recipient]});
  const calls=[swap,settlement];
  q.data=encodeFunctionData({abi,functionName:'multicall',args:uni?[BigInt(deadline),calls]:[calls]});
 }
 return q;
}
for(const provider of ['classic',...SOURCES.map(s=>s.id)])for(const nativeIn of [true,false]){
 test(provider+' native '+(nativeIn?'input':'output')+' binds reviewed trade',()=>{
  const q=make(provider,nativeIn),expected={tokenIn:q.tokenIn,tokenOut:q.tokenOut,recipient,amountIn:q.amountIn,slippageBps:50};
  assert.equal(validateSwap(q,expected),true);
  assert.throws(()=>validateSwap({...q,value:nativeIn?'999999':'1'},expected),/value/);
  assert.throws(()=>validateSwap({...q,spender:recipient},expected),/approval/);
  assert.throws(()=>validateSwap({...q,minAmountOut:'994'},expected),/slippage/);
 });
}

test('Slipstream rejects an extra call, changed unwrap recipient or missing settlement',()=>{
 const q=make('slipstream',false),abi=slipRouterAbi,expected={...q,slippageBps:50};
 const [[swap,settle]]=decodeFunctionData({abi,data:q.data}).args;
 const wrong=encodeFunctionData({abi,functionName:'unwrapWETH9',args:[995n,USDC]});
 for(const calls of [[swap],[swap,wrong],[swap,settle,settle]]){
   const data=encodeFunctionData({abi,functionName:'multicall',args:[calls]});
   assert.throws(()=>validateSwap({...q,data},expected));
 }
});
