import {zeroAddress} from 'viem';
import {LIFI_ROUTER,liToken} from './lifi-validation.js';
import {validateSwap} from './swap-validation.js';

const same=(a,b)=>typeof a==='string'&&a.toLowerCase()===b.toLowerCase();
const uint=s=>typeof s==='string'&&/^\d{1,78}$/.test(s)&&BigInt(s)<2n**256n;
const dollars=s=>typeof s==='string'&&/^\d+(\.\d+)?$/.test(s)&&Number.isFinite(Number(s))?s:undefined;
function cost(row){
  return {name:String(row.name||row.type||'Fee').slice(0,80),amount:uint(row.amount)?row.amount:null,
    amountUSD:dollars(row.amountUSD),symbol:String(row.token?.symbol||'').slice(0,32),
    decimals:row.token?.decimals,included:row.included===true};
}
export function normalizeLifi(d,params,routeId='lifi'){
  const {tokenIn,tokenOut,recipient,amountIn,toChain=8453,slippageBps,deadline}=params;
  const a=d.action,e=d.estimate,tx=d.transactionRequest;
  const input=liToken(tokenIn),output=liToken(tokenOut);
  if(!a||!e||!tx||a.fromChainId!==8453||a.toChainId!==toChain
    ||a.fromToken?.chainId!==8453||a.toToken?.chainId!==toChain
    ||!same(a.fromToken.address,input)||!same(a.toToken.address,output)
    ||!same(a.fromAddress,recipient)||!same(a.toAddress,recipient)
    ||a.fromAmount!==amountIn||e.fromAmount!==amountIn||!uint(e.toAmount)||!uint(e.toAmountMin)
    ||Number(a.slippage)>slippageBps/10000||tx.chainId!==8453||!same(tx.from,recipient)
    ||!same(tx.to,LIFI_ROUTER)||(input!==zeroAddress&&!same(e.approvalAddress,LIFI_ROUTER))
    ||(toChain!==8453&&d.tool!==routeId))throw new Error('Mismatched LI.FI quote.');
  const fees=e.feeCosts??[],gas=e.gasCosts??[];
  const inputFee=fees.filter(f=>f.name==='LIFI Fixed Fee'&&f.included&&same(f.token?.address,input))
    .reduce((sum,f)=>sum+BigInt(f.amount),0n);
  const network=gas.find(g=>g.type==='SEND')??gas[0];
  const tool=String(d.toolDetails?.name||d.tool).slice(0,60);
  const q={chainId:8453,toChain,tokenIn,tokenOut,recipient,amountIn,amountOut:e.toAmount,minAmountOut:e.toAmountMin,
    to:LIFI_ROUTER,spender:LIFI_ROUTER,data:tx.data,value:BigInt(tx.value).toString(),deadline,created:Date.now(),
    routeId,provider:toChain===8453?'LI.FI':'LI.FI · '+tool,sources:['LI.FI / '+tool],
    inputFee:String(inputFee),feeCosts:fees.map(cost),gasCosts:gas.map(cost),
    gasEstimate:uint(network?.estimate)?network.estimate:undefined,gasUsd:dollars(network?.amountUSD),
    amountOutUsd:dollars(e.toAmountUSD),executionDuration:Number(e.executionDuration)||null};
  validateSwap(q,{...params,provider:routeId});
  return q;
}

async function request(path,query){
  const headers={accept:'application/json'};
  if(process.env.LIFI_API_KEY)headers['x-lifi-api-key']=process.env.LIFI_API_KEY;
  const response=await fetch('https://li.quest/v1/'+path+'?'+new URLSearchParams(query),
    {headers,signal:AbortSignal.timeout(10000),redirect:'error'});
  if(!response.ok)throw new Error('LI.FI request unavailable ('+response.status+').');
  return response.json();
}
export async function lifiQuote(params,routeId='lifi'){
  const {tokenIn,tokenOut,recipient,amountIn,toChain=8453,slippageBps}=params;
  const data=await request('quote',{fromChain:8453,toChain,fromToken:liToken(tokenIn),toToken:liToken(tokenOut),
    fromAddress:recipient,toAddress:recipient,fromAmount:amountIn,integrator:process.env.LIFI_INTEGRATOR||'stockline',
    slippage:slippageBps/10000,...(toChain===8453?{}:{allowBridges:routeId,allowDestinationCall:false})});
  return normalizeLifi(data,params,routeId);
}
export async function bridgeStatus(txHash,toChain){
  const d=await request('status',{txHash,fromChain:8453,toChain});
  if(!['NOT_FOUND','INVALID','PENDING','DONE','FAILED'].includes(d.status))throw new Error('Unknown status');
  if(d.status==='DONE'&&(!same(d.sending?.txHash,txHash)||d.sending.chainId!==8453
      ||(d.substatus!=='REFUNDED'&&d.receiving?.chainId!==toChain)))throw new Error('Unverified status');
  return {status:d.status,substatus:String(d.substatus||'').slice(0,64)};
}
