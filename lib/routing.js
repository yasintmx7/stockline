import {lifiQuote} from './lifi.js';
import {bridgeProviders} from './lifi-validation.js';
import {createPublicClient,http,fallback,encodeFunctionData,zeroAddress} from 'viem';
import {base} from 'viem/chains';
import {NATIVE_TOKEN,SOURCES,CLASSIC,classicAbi,WETH,USDC,KYBER_ROUTER,factoryAbi,quoterAbi,uniRouterAbi,slipRouterAbi} from './contracts.js';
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
  const q={tokenIn,tokenOut,amountIn,recipient,amountOut:build.amountOut,minAmountOut:minimumOutput(build.amountOut,slippageBps).toString(),to:build.routerAddress.toLowerCase(),spender:KYBER_ROUTER,data:build.data,value:build.transactionValue||'0',deadline,created:Date.now(),routeId:'kyber',provider:'KyberSwap routing',sources:[...new Set(summary.route.flat().map(h=>h.exchange))],gasEstimate:build.gas,gasUsd:build.gasUsd,amountInUsd:build.amountInUsd,amountOutUsd:build.amountOutUsd,pools:summary.route.flat().map(h=>h.pool)};
  validateSwap(q,{tokenIn,tokenOut,amountIn,recipient,slippageBps});return q;
}

export async function concentratedQuote({tokenIn,tokenOut,amountIn,recipient,slippageBps,deadline,provider}){
  const requestedIn=tokenIn,requestedOut=tokenOut,nativeIn=tokenIn.toLowerCase()===NATIVE_TOKEN,nativeOut=tokenOut.toLowerCase()===NATIVE_TOKEN;
  if(nativeIn||nativeOut){tokenIn=nativeIn?WETH:tokenIn;tokenOut=nativeOut?WETH:tokenOut;if(tokenIn.toLowerCase()===tokenOut.toLowerCase())throw new Error('Wrap or unwrap is not a pool swap.');}
  const sources=SOURCES.filter(s=>provider==='uniswap'?s.kind==='uni':provider==='slipstream'?s.kind==='slip':true);
  const client=chainClient();
  const pairs=[[tokenIn,tokenOut]];
  const bridges=[WETH,USDC].filter(b=>![tokenIn.toLowerCase(),tokenOut.toLowerCase()].includes(b));
  for(const bridge of bridges)pairs.push([tokenIn,bridge],[bridge,tokenOut]);
  const lookups=sources.flatMap(source=>pairs.flatMap((pair,pairIndex)=>source.fees.map(fee=>({source,pair,pairIndex,fee}))));
  const pools=await client.multicall({contracts:lookups.map(l=>({address:l.source.factory,abi:factoryAbi(l.source.kind),functionName:'getPool',args:[...l.pair,l.fee]})),allowFailure:true});
  const available=lookups.flatMap((l,i)=>pools[i].status==='success'&&pools[i].result!==zeroAddress?[{...l,pool:pools[i].result}]:[]);
  const paths=[];
  for(const source of sources){
    const own=available.filter(l=>l.source===source);
    for(const a of own.filter(l=>l.pairIndex===0))paths.push({source,tokens:[tokenIn,tokenOut],fees:[a.fee],pools:[a.pool]});
    for(let i=0;i<bridges.length;i++)for(const a of own.filter(l=>l.pairIndex===1+i*2))for(const b of own.filter(l=>l.pairIndex===2+i*2))paths.push({source,tokens:[tokenIn,bridges[i],tokenOut],fees:[a.fee,b.fee],pools:[a.pool,b.pool]});
  }
  if(!paths.length)throw new Error('No supported direct pools found for this pair. Try Auto routing.');
  const buckets=sources.map(source=>paths.filter(p=>p.source===source));
  const ordered=[];while(buckets.some(b=>b.length)&&ordered.length<160)for(const bucket of buckets){if(bucket.length&&ordered.length<160)ordered.push(bucket.shift());}
  const candidates=ordered.map(p=>({...p,path:encodePath(p.tokens,p.fees)}));
  const results=await client.multicall({contracts:candidates.map(p=>({address:p.source.quoter,abi:quoterAbi,functionName:'quoteExactInput',args:[p.path,BigInt(amountIn)]})),allowFailure:true,batchSize:3072});
  let best;
  results.forEach((r,i)=>{if(r.status==='success'&&r.result[0]>0n&&(!best||r.result[0]>best.amountOut))best={...candidates[i],amountOut:r.result[0],gas:r.result[3]};});
  if(!best)throw new Error('Pools exist but cannot quote this trade size. Try a smaller amount or Auto routing.');
  const minAmountOut=minimumOutput(best.amountOut,slippageBps),params={path:best.path,recipient:nativeOut?best.source.router:recipient,amountIn:BigInt(amountIn),amountOutMinimum:minAmountOut};
  const uni=best.source.kind==='uni',abi=uni?uniRouterAbi:slipRouterAbi;
  if(!uni)params.deadline=BigInt(deadline);
  const swap=encodeFunctionData({abi,functionName:'exactInput',args:[params]});
  const calls=[swap];
  if(nativeOut)calls.push(encodeFunctionData({abi,functionName:'unwrapWETH9',args:[minAmountOut,recipient]}));
  if(nativeIn)calls.push(encodeFunctionData({abi,functionName:'refundETH'}));
  // Slipstream checks its deadline inside exactInput, Uniswap checks it in multicall.
  const data=uni||calls.length>1
    ?encodeFunctionData({abi,functionName:'multicall',args:uni?[BigInt(deadline),calls]:[calls]})
    :swap;
  const q={tokenIn:requestedIn,tokenOut:requestedOut,amountIn,recipient,amountOut:best.amountOut.toString(),minAmountOut:minAmountOut.toString(),to:best.source.router,spender:best.source.router,data,value:nativeIn?amountIn:'0',deadline,created:Date.now(),routeId:best.source.kind==='uni'?'uniswap':'slipstream',provider:best.source.name+' routing',sources:[best.source.name],gasEstimate:(best.gas+100000n).toString(),path:best.path,pools:best.pools};
  validateSwap(q,{tokenIn:requestedIn,tokenOut:requestedOut,amountIn,recipient,slippageBps});return q;
}

export async function classicQuote({tokenIn,tokenOut,amountIn,recipient,slippageBps,deadline}){
  const requestedIn=tokenIn,requestedOut=tokenOut,nativeIn=tokenIn.toLowerCase()===NATIVE_TOKEN,nativeOut=tokenOut.toLowerCase()===NATIVE_TOKEN;
  tokenIn=nativeIn?WETH:tokenIn;tokenOut=nativeOut?WETH:tokenOut;if(tokenIn.toLowerCase()===tokenOut.toLowerCase())throw new Error('Wrap or unwrap is not a pool swap.');
  const edge=(from,to,stable)=>({from,to,stable,factory:CLASSIC.factory});
  const routes=[false,true].map(stable=>[edge(tokenIn,tokenOut,stable)]);
  for(const bridge of [WETH,USDC,'0x50c5725949a6f0c72e6c4a641f24049a917db0cb'].filter(b=>![tokenIn.toLowerCase(),tokenOut.toLowerCase()].includes(b)))for(const a of [false,true])for(const b of [false,true])routes.push([edge(tokenIn,bridge,a),edge(bridge,tokenOut,b)]);
  const results=await chainClient().multicall({contracts:routes.map(route=>({address:CLASSIC.router,abi:classicAbi,functionName:'getAmountsOut',args:[BigInt(amountIn),route]})),allowFailure:true});
  let best;results.forEach((r,i)=>{const amount=r.status==='success'?r.result.at(-1):0n;if(amount>0n&&(!best||amount>best.amountOut))best={route:routes[i],amountOut:amount};});
  if(!best)throw new Error('No Aerodrome Classic route for this pair and trade size.');
  const minAmountOut=minimumOutput(best.amountOut,slippageBps).toString();
  const tail=[BigInt(minAmountOut),best.route,recipient,BigInt(deadline)];
  const data=encodeFunctionData({abi:classicAbi,functionName:nativeIn?'swapExactETHForTokens':nativeOut?'swapExactTokensForETH':'swapExactTokensForTokens',args:nativeIn?tail:[BigInt(amountIn),...tail]});
  const q={tokenIn:requestedIn,tokenOut:requestedOut,amountIn,recipient,amountOut:best.amountOut.toString(),minAmountOut,to:CLASSIC.router,spender:CLASSIC.router,data,value:nativeIn?amountIn:'0',deadline,created:Date.now(),routeId:'classic',provider:'Aerodrome Classic routing',sources:[...new Set(best.route.map(r=>r.stable?'Aerodrome stable pools':'Aerodrome volatile pools'))],gasEstimate:String(180000+best.route.length*80000),gasEstimateKind:'Conservative routing estimate',routes:best.route};
  validateSwap(q,{tokenIn:requestedIn,tokenOut:requestedOut,amountIn,recipient,slippageBps});return q;
}
export async function directQuote(params){
  const results=await Promise.allSettled([concentratedQuote(params),classicQuote(params)]),quotes=results.filter(r=>r.status==='fulfilled').map(r=>r.value);
  if(!quotes.length)throw new Error('No supported direct route found. Try Auto routing.');return chooseRoute(quotes);
}

export function chooseRoute(routes){
  const reference=routes.find(q=>Number(q.amountOutUsd)>0);
  const rawUsd=reference?Number(reference.amountOutUsd)/Number(reference.amountOut):null;
  const ethReference=routes.find(q=>Number(q.gasUsd)>0&&Number(q.gasEstimate)>0);
  const usdPerGas=ethReference?Number(ethReference.gasUsd)/Number(ethReference.gasEstimate):null;
  const net=Boolean(rawUsd&&usdPerGas&&routes.every(q=>Number(q.gasEstimate)>0));
  const ranked=routes.map(q=>({...q,gasUsd:q.gasUsd||(usdPerGas&&q.gasEstimate?String(usdPerGas*Number(q.gasEstimate)):undefined)}));
  ranked.sort((a,b)=>net?(Number(b.amountOut)*rawUsd-Number(b.gasUsd))-(Number(a.amountOut)*rawUsd-Number(a.gasUsd)):(BigInt(b.amountOut)>BigInt(a.amountOut)?1:BigInt(b.amountOut)<BigInt(a.amountOut)?-1:0));
  return {...ranked[0],comparisonBasis:net?'Estimated output minus network gas':'Highest token output (comparable USD gas unavailable)',alternatives:ranked.map(q=>({routeId:q.routeId,provider:q.provider,amountOut:q.amountOut,minAmountOut:q.minAmountOut,gasUsd:q.gasUsd,sources:q.sources,executionDuration:q.executionDuration})),notice:ranked.length===1?'Only one routing engine returned an executable quote.':undefined};
}
export async function getQuote(params){
  const preference=params.provider||'auto';
  const bridge=params.toChain!=null&&params.toChain!==8453;
  const engines=bridge?bridgeProviders(params.toChain,params.tokenIn).map(id=>({id,quote:()=>lifiQuote(params,id)})):[
    {id:'lifi',quote:()=>lifiQuote(params)},
    {id:'kyber',quote:()=>aggregatedQuote(params)},
    {id:'uniswap',quote:()=>concentratedQuote({...params,provider:'uniswap'})},
    {id:'slipstream',quote:()=>concentratedQuote({...params,provider:'slipstream'})},
    {id:'classic',quote:()=>classicQuote(params)}
  ];
  const available=engines.filter(e=>preference!=='direct'||!['kyber','lifi'].includes(e.id));
  const results=await Promise.allSettled(available.map(e=>e.quote()));
  // Expired candidates cannot be selected, even if another provider was slow.
  const quotes=results.filter(r=>r.status==='fulfilled'&&Date.now()-r.value.created<20000).map(r=>r.value);
  if(!quotes.length)throw new Error(bridge?'No verified LI.FI bridge route for this amount and destination.':'No executable route is currently available.');
  const ranked=chooseRoute(quotes);
  if(['auto','direct'].includes(preference))return ranked;
  const chosen=quotes.find(q=>q.routeId===preference);
  if(!chosen)throw new Error('Selected route is unavailable. Choose another provider or Auto.');
  return {...chosen,comparisonBasis:ranked.comparisonBasis,alternatives:ranked.alternatives,notice:'Manual route selection; no automatic provider fallback.'};
}
