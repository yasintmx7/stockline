import test from 'node:test';
import assert from 'node:assert/strict';
import {encodeFunctionData,padHex,zeroAddress,zeroHash} from 'viem';
import {NATIVE_TOKEN,USDC,WETH} from './contracts.js';
import {LIFI_ROUTER,bridgeAsset,bridgeProviders,lifiAbi,feeAbi} from './lifi-validation.js';
import {normalizeLifi,bridgeStatus} from './lifi.js';
import {validateSwap} from './swap-validation.js';
import {getQuote} from './routing.js';

const recipient='0x000000000000000000000000000000000000dead';
const params={tokenIn:USDC,tokenOut:NATIVE_TOKEN,recipient,amountIn:'1000000',slippageBps:50,deadline:2000000000};
const forwarder='0xde2b920506ee931a6a2abdf566526220214fbbae';
const fee={sendingAssetId:USDC,receivingAssetId:USDC,requiresDeposit:true,fromAmount:1000000n,
  callTo:forwarder,approveTo:forwarder,callData:encodeFunctionData({abi:feeAbi,functionName:'forwardERC20Fees',args:[USDC,[{recipient,amount:2500n}]]})};
const swap={...fee,receivingAssetId:zeroAddress,requiresDeposit:false,fromAmount:997500n,callTo:WETH,approveTo:WETH,callData:'0x12345678'};
function swapData(steps=[fee,swap],receiver=recipient,min=995n){
  return encodeFunctionData({abi:lifiAbi,functionName:'swapTokensMultipleV3ERC20ToNative',args:[zeroHash,'stockline','',receiver,min,steps]});
}
function response(data=swapData()){
  return {tool:'exchange',action:{fromChainId:8453,toChainId:8453,fromAddress:recipient,toAddress:recipient,
    fromToken:{address:USDC,chainId:8453},toToken:{address:zeroAddress,chainId:8453},fromAmount:params.amountIn,slippage:0.005},
    estimate:{fromAmount:params.amountIn,toAmount:'1000',toAmountMin:'995',approvalAddress:LIFI_ROUTER,
      feeCosts:[{name:'LIFI Fixed Fee',included:true,amount:'2500',token:{address:USDC}}]},
    transactionRequest:{chainId:8453,from:recipient,to:LIFI_ROUTER,value:'0x0',data}};
}
test('LI.FI Base quote binds token, native settlement, fee, amount and recipient',()=>{
  const q=normalizeLifi(response(),params);
  assert.equal(q.inputFee,'2500');
  assert.equal(validateSwap(q,params),true);
  for(const data of [swapData([fee,swap],WETH),swapData([fee,swap],recipient,994n),swapData([{...fee,fromAmount:2n},swap]),
    swapData([fee,{...swap,requiresDeposit:true}]),swapData([fee,{...swap,fromAmount:1n}]),swapData([fee,swap,swap]),swapData()+'00']){
    assert.throws(()=>normalizeLifi(response(data),params));
  }
  for(const [field,key,value] of [['action','toChainId',1],['action','fromAddress',WETH],['estimate','approvalAddress',WETH],
    ['transactionRequest','value','0x1'],['transactionRequest','to',WETH],['transactionRequest','chainId',1]]){
    const d=response();d[field][key]=value;assert.throws(()=>normalizeLifi(d,params));
  }
  assert.throws(()=>validateSwap(q,{...params,provider:'kyber'}));
  assert.throws(()=>validateSwap(q,{...params,provider:'direct'}));
});

const arc={...params,tokenOut:bridgeAsset(5042,USDC),toChain:5042};
function bridgeQuote(routeId,changes={},overrides={}){
  const info={transactionId:zeroHash,bridge:routeId,integrator:'stockline',referrer:zeroAddress,sendingAssetId:USDC,
    receiver:recipient,minAmount:997500n,destinationChainId:5042n,hasSourceSwaps:true,hasDestinationCall:false,...overrides};
  const across=routeId==='across';
  const details=across?{receiverAddress:padHex(recipient),refundAddress:padHex(recipient),sendingAssetId:padHex(USDC),
    receivingAssetId:padHex(arc.tokenOut),outputAmount:997500n,outputAmountMultiplier:10n**18n,exclusiveRelayer:zeroHash,
    quoteTimestamp:1,fillDeadline:4000000000,exclusivityParameter:0,message:'0x'}:
    {polymerTokenFee:0n,maxCCTPFee:0n,nonEVMReceiver:zeroHash,solanaReceiverATA:zeroHash,minFinalityThreshold:2000,refundRecipient:recipient,hookData:'0x'};
  const data=encodeFunctionData({abi:lifiAbi,functionName:'swapAndStartBridgeTokensVia'+(across?'AcrossV4':'PolymerCCTP'),args:[info,[fee],{...details,...changes}]});
  const d=response(data);
  d.tool=routeId;d.action.toChainId=5042;d.action.toToken={address:arc.tokenOut,chainId:5042};
  d.estimate.toAmount=d.estimate.toAmountMin='997500';
  return d;
}
for(const id of ['across','polymerStandard'])test(id+' binds Arc destination, delivery amount and refund wallet',()=>{
  const q=normalizeLifi(bridgeQuote(id),arc,id);
  assert.equal(validateSwap(q,arc),true);
  assert.throws(()=>validateSwap(q,{...arc,toChain:1}));
  for(const change of [{hasDestinationCall:true},{receiver:WETH},{destinationChainId:10n},{minAmount:1n}])
    assert.throws(()=>normalizeLifi(bridgeQuote(id,{},change),arc,id));
  const bad=id==='across'?[{refundAddress:padHex(WETH)},{message:'0x12'},{outputAmountMultiplier:1n},{receivingAssetId:zeroHash},{fillDeadline:2}]:
    [{refundRecipient:WETH},{hookData:'0x12'},{polymerTokenFee:1n},{maxCCTPFee:1n}];
  for(const change of bad)assert.throws(()=>normalizeLifi(bridgeQuote(id,change),arc,id));
});
test('Bridge selection compares supported providers and never silently substitutes a failed manual route',async t=>{
  assert.deepEqual(bridgeProviders(4663,NATIVE_TOKEN),['across']);
  assert.deepEqual(bridgeProviders(4663,USDC),[]);
  assert.deepEqual(bridgeProviders(5042,NATIVE_TOKEN),[]);
  let enabled=true;
  t.mock.method(globalThis,'fetch',async url=>{
    const id=new URL(url).searchParams.get('allowBridges');
    return !enabled&&id==='across'?new Response('',{status:503}):Response.json(bridgeQuote(id));
  });
  assert.equal((await getQuote({...arc,provider:'polymerStandard'})).alternatives.length,2);
  enabled=false;
  await assert.rejects(getQuote({...arc,provider:'across'}),/unavailable/);
  assert.equal((await getQuote(arc)).routeId,'polymerStandard');
});
test('LI.FI status checks destination before reporting completion',async t=>{
  let status='PENDING',chainId=1;
  t.mock.method(globalThis,'fetch',async()=>Response.json({status,sending:{chainId:8453,txHash:zeroHash},receiving:{chainId}}));
  assert.equal((await bridgeStatus(zeroHash,5042)).status,'PENDING');
  status='DONE';
  await assert.rejects(bridgeStatus(zeroHash,5042));
  chainId=5042;
  assert.equal((await bridgeStatus(zeroHash,5042)).status,'DONE');
});
