import {createPublicClient,http,fallback,encodeFunctionData,zeroAddress} from 'viem';
import {base} from 'viem/chains';
import {SOURCES,WETH,KYBER_ROUTER,factoryAbi,quoterAbi,uniRouterAbi,slipRouterAbi} from './contracts.js';
import {encodePath,minimumOutput,validateSwap} from './swap-validation.js';
export const rpcUrls=()=>[process.env.BASE_RPC_URL,'https://mainnet.base.org','https://base-rpc.publicnode.com'].filter(Boolean);
export const chainClient=()=>createPublicClient({chain:base,transport:fallback(rpcUrls().map(url=>http(url,{timeout:12000,retryCount:0}))),batch:{multicall:{batchSize:8192}}});
async function api(url,options={}){const r=await fetch(url,{...options,signal:AbortSignal.timeout(12000)});const d=await r.json();if(!r.ok||d.code!==0)throw new Error(d.message||'Route provider unavailable.');return d.data;}

export async function aggregatedQuote({tokenIn,tokenOut,amountIn,recipient,slippageBps,deadline}){
  const params=new URLSearchParams({tokenIn,tokenOut,amountIn,excludeRFQSources:'true'});
  const d=await api('https://aggregator-api.kyberswap.com/base/api/v1/routes?'+params);
  const summary=d.routeSummary;
  if(d.routerAddress.toLowerCase()!==KYBER_ROUTER||summary.tokenIn.toLowerCase()!==tokenIn.toLowerCase()||summary.tokenOut.toLowerCase()!==tokenOut.toLowerCase()||summary.amountIn!==amountIn)throw new Error('Route provider returned a mismatched quote.');
  const build=await api('https://aggregator-api.kyberswap.com/base/api/v1/route/build',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({routeSummary:summary,sender:recipient,recipient,slippageTolerance:slippageBps,deadline})});
  const q={tokenIn,tokenOut,amountIn,recipient,amountOut:build.amountOut,minAmountOut:minimumOutput(build.amountOut,slippageBps).toString(),to:build.routerAddress.toLowerCase(),spender:KYBER_ROUTER,data:build.data,value:build.transactionValue||'0',deadline,created:Date.now(),provider:'KyberSwap routing',sources:[...new Set(summary.route.flat().map(h=>h.exchange))],gasEstimate:build.gas,gasUsd:build.gasUsd,amountInUsd:build.amountInUsd,amountOutUsd:build.amountOutUsd,pools:summary.route.flat().map(h=>h.pool)};
  validateSwap(q,{tokenIn,tokenOut,amountIn,recipient,slippageBps});return q;
}

export async function directQuote({tokenIn,tokenOut,amountIn,recipient,slippageBps,deadline}){
  const client=chainClient();
  const pairs=[[tokenIn,tokenOut]];
  if(![tokenIn.toLowerCase(),tokenOut.toLowerCase()].includes(WETH))pairs.push([tokenIn,WETH],[WETH,tokenOut]);
  const lookups=SOURCES.flatMap(source=>pairs.flatMap((pair,pairIndex)=>source.fees.map(fee=>({source,pair,pairIndex,fee}))));
  const pools=await client.multicall({contracts:lookups.map(l=>({address:l.source.factory,abi:factoryAbi(l.source.kind),functionName:'getPool',args:[...l.pair,l.fee]})),allowFailure:true});
  const available=lookups.flatMap((l,i)=>pools[i].status==='success'&&pools[i].result!==zeroAddress?[{...l,pool:pools[i].result}]:[]);
  const paths=[];
  for(const source of SOURCES){
    const own=available.filter(l=>l.source===source);
    for(const a of own.filter(l=>l.pairIndex===0))paths.push({source,tokens:[tokenIn,tokenOut],fees:[a.fee],pools:[a.pool]});
    for(const a of own.filter(l=>l.pairIndex===1))for(const b of own.filter(l=>l.pairIndex===2))paths.push({source,tokens:[tokenIn,WETH,tokenOut],fees:[a.fee,b.fee],pools:[a.pool,b.pool]});
  }
  if(!paths.length)throw new Error('No supported direct pools found for this pair. Try Auto routing.');
  const candidates=paths.slice(0,60).map(p=>({...p,path:encodePath(p.tokens,p.fees)}));
  const results=await client.multicall({contracts:candidates.map(p=>({address:p.source.quoter,abi:quoterAbi,functionName:'quoteExactInput',args:[p.path,BigInt(amountIn)]})),allowFailure:true,batchSize:3072});
  let best;
  results.forEach((r,i)=>{if(r.status==='success'&&r.result[0]>0n&&(!best||r.result[0]>best.amountOut))best={...candidates[i],amountOut:r.result[0],gas:r.result[3]};});
  if(!best)throw new Error('Pools exist but cannot quote this trade size. Try a smaller amount or Auto routing.');
  const minAmountOut=minimumOutput(best.amountOut,slippageBps),params={path:best.path,recipient,amountIn:BigInt(amountIn),amountOutMinimum:minAmountOut};
  let data;
  if(best.source.kind==='uni'){
    const inner=encodeFunctionData({abi:uniRouterAbi,functionName:'exactInput',args:[params]});
    data=encodeFunctionData({abi:uniRouterAbi,functionName:'multicall',args:[BigInt(deadline),[inner]]});
  }else data=encodeFunctionData({abi:slipRouterAbi,functionName:'exactInput',args:[{...params,deadline:BigInt(deadline)}]});
  const q={tokenIn,tokenOut,amountIn,recipient,amountOut:best.amountOut.toString(),minAmountOut:minAmountOut.toString(),to:best.source.router,spender:best.source.router,data,value:'0',deadline,created:Date.now(),provider:'Direct contract routing',sources:[best.source.name],gasEstimate:best.gas.toString(),path:best.path,pools:best.pools};
  validateSwap(q,{tokenIn,tokenOut,amountIn,recipient,slippageBps});return q;
}

export async function getQuote(params){
  if(params.provider==='direct')return directQuote(params);
  try{return await aggregatedQuote(params);}catch(aggregatorError){
    try{return {...await directQuote(params),notice:'Auto route unavailable; quoted direct pools instead.'};}
    catch(directError){throw new Error(`No executable route. Auto: ${aggregatorError.message} Direct: ${directError.message}`);}
  }
}
