import {test} from 'node:test';
import assert from 'node:assert/strict';
import {encodeFunctionData} from 'viem';
import {USDC,WETH,KYBER_ROUTER,SOURCES,kyberAbi,uniRouterAbi,slipRouterAbi} from '../lib/contracts.js';
import {validateSwap,minimumOutput,encodePath} from '../lib/swap-validation.js';
import {strictUnits,navState} from './spot-utils.js';
import {usSession} from './session.js';
import {validRpcRequest} from '../lib/rpc-policy.js';
const recipient='0x0000000000000000000000000000000000000001';
const expected={tokenIn:USDC,tokenOut:WETH,recipient,amountIn:'1000000',slippageBps:50};
function quote(source=SOURCES[0]){
  const path=encodePath([USDC,WETH],[source.kind==='uni'?500:100]),deadline=2000000000;
  const params={path,recipient,amountIn:1000000n,amountOutMinimum:995n};
  const data=source.kind==='uni'?encodeFunctionData({abi:uniRouterAbi,functionName:'multicall',args:[BigInt(deadline),[encodeFunctionData({abi:uniRouterAbi,functionName:'exactInput',args:[params]})]]}):encodeFunctionData({abi:slipRouterAbi,functionName:'exactInput',args:[{...params,deadline:BigInt(deadline)}]});
  return {...expected,amountOut:'1000',minAmountOut:'995',to:source.router,spender:source.router,path,data,value:'0',deadline};
}
test('raw quantities retain precision and reject silent rounding',()=>{assert.equal(strictUnits('9007199254740993.000001',6),9007199254740993000001n);assert.throws(()=>strictUnits('0.0000001',6));assert.throws(()=>strictUnits('0',6));assert.throws(()=>strictUnits('1e3',6));});
test('minimum output rounds down using integer arithmetic',()=>{assert.equal(minimumOutput('1001',50),995n);assert.throws(()=>minimumOutput('1001',10000));});
test('single and multihop path endpoints are encoded in trading direction',()=>{const p=encodePath([USDC,WETH],[500]);assert.equal(p.length,88);assert.ok(p.startsWith(USDC));assert.ok(p.endsWith(WETH.slice(2)));assert.throws(()=>encodePath([USDC,WETH],[]));});
test('direct Uniswap and all configured Slipstream swaps validate',()=>{for(const source of SOURCES)assert.equal(validateSwap(quote(source),expected),true);});
test('reject substituted recipient, approval target, router and ETH value',()=>{const q=quote();assert.throws(()=>validateSwap({...q,recipient:WETH},expected));assert.throws(()=>validateSwap({...q,spender:WETH},expected));assert.throws(()=>validateSwap({...q,to:WETH,spender:WETH},expected));assert.throws(()=>validateSwap({...q,value:'1'},expected));});
test('encoded direct minimum cannot be weaker than displayed output',()=>{assert.throws(()=>validateSwap({...quote(),minAmountOut:'996'},expected));assert.throws(()=>validateSwap({...quote(),minAmountOut:'900'},expected));});
test('aggregator calldata is decoded and tied to the reviewed trade',()=>{
  const desc={srcToken:USDC,dstToken:WETH,srcReceivers:[recipient],srcAmounts:[1000000n],feeReceivers:[],feeAmounts:[],dstReceiver:recipient,amount:1000000n,minReturnAmount:995n,flags:0n,permit:'0x'};
  const data=encodeFunctionData({abi:kyberAbi,functionName:'swap',args:[{callTarget:recipient,approveTarget:recipient,targetData:'0x',desc,clientData:'0x'}]});
  const q={...expected,amountOut:'1000',minAmountOut:'995',to:KYBER_ROUTER,spender:KYBER_ROUTER,value:'0',data};assert.equal(validateSwap(q,expected),true);
  const changed=encodeFunctionData({abi:kyberAbi,functionName:'swap',args:[{callTarget:recipient,approveTarget:recipient,targetData:'0x',desc:{...desc,dstReceiver:WETH},clientData:'0x'}]});
  assert.throws(()=>validateSwap({...q,data:changed},expected));
});
test('missing and stale NAV are excluded from valuation',()=>{assert.equal(navState({nav_price:1}).fresh,false);assert.equal(navState({nav_price:1,nav_price_updated_at:new Date(Date.now()-7200000).toISOString()}).fresh,false);assert.equal(navState({nav_price:1,nav_price_updated_at:new Date().toISOString()}).fresh,true);});
test('US reference session honors DST, weekends and standard holidays',()=>{assert.equal(usSession(new Date('2026-06-15T14:00:00Z')).open,true);assert.equal(usSession(new Date('2026-12-13T16:00:00Z')).open,false);assert.equal(usSession(new Date('2026-12-25T16:00:00Z')).open,false);});
test('RPC accepts parameterless reads and rejects signing or broadcast requests',()=>{assert.equal(validRpcRequest({method:'eth_chainId'}),true);assert.equal(validRpcRequest([{method:'eth_blockNumber'},{method:'eth_call',params:[{}]}]),true);assert.equal(validRpcRequest({method:'eth_sendRawTransaction',params:['0x']}),false);assert.equal(validRpcRequest({method:'eth_sign',params:[]}),false);assert.equal(validRpcRequest([]),false);});
