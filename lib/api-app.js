import {bridgeAsset,bridgeProviders,destinations,LIFI_ROUTER} from './lifi-validation.js';
import {bridgeStatus} from './lifi.js';
import 'dotenv/config';
import express from 'express';
import {isAddress,erc20Abi} from 'viem';
import {getQuote,rpcUrls,chainClient} from './routing.js';
import {CRYPTO,SOURCES,CLASSIC} from './contracts.js';
import {createDataCache,normalizeCandles} from './data-cache.js';
import {validRpcRequest} from './rpc-policy.js';
const app=express();app.disable('x-powered-by');app.use(express.json({limit:'128kb'}));
const requests=new Map(),cached=createDataCache();
function limit(req,res,next){const key=req.ip+':'+req.path;let row=requests.get(key);if(!row||Date.now()>row.until){row={count:0,until:Date.now()+60000};if(requests.size>10000)requests.clear();requests.set(key,row);}if(++row.count>120)return res.status(429).json({error:'Too many requests. Please retry shortly.'});next();}
app.use('/api',limit);
let geckoNext=0;
async function upstream(url,options={}){if(url.startsWith('https://api.geckoterminal.com/')){const wait=Math.max(0,geckoNext-Date.now());if(wait>25000)throw new Error('Chart provider is busy. Retry shortly.');geckoNext=Math.max(Date.now(),geckoNext)+2200;if(wait)await new Promise(resolve=>setTimeout(resolve,wait));}const r=await fetch(url,{...options,signal:AbortSignal.timeout(12000)});if(!r.ok)throw new Error(`Data provider returned ${r.status}. Please retry.`);return r.json();}
app.get('/api/status',(_,res)=>res.json({chainId:8453,execution:'Onchain spot',tradingApiKeyRequired:false,bridgeDestinations:destinations,routing:['Auto: KyberSwap / LI.FI','Direct: Uniswap V3 / Aerodrome Slipstream / Aerodrome Classic'],sources:[...SOURCES,CLASSIC,{name:'LI.FI',router:LIFI_ROUTER}].map(s=>({name:s.name,router:s.router})),crypto:CRYPTO}));
app.get('/api/stocks',async(_,res)=>{try{const stocks=await cached('stocks',300000,async()=>{const tokens=[];let page;do{const query=new URLSearchParams({page_size:'500',include_zero_supply:'false'});if(page)query.set('page_token',page);const d=await upstream('https://api.coinbase.com/v1/tokenized-stocks?'+query);if(!Array.isArray(d.tokens))throw new Error('Invalid stock registry response.');tokens.push(...d.tokens);page=d.next_page_token;if(tokens.length>5000)throw new Error('Registry limit exceeded.');}while(page);return tokens;});res.json(stocks);}catch(e){res.status(502).json({error:e.message});}});
app.get('/api/token',async(req,res)=>{
  const address=req.query.address;if(typeof address!=='string'||!isAddress(address))return res.status(400).json({error:'Enter a Base ERC-20 contract address.'});
  try{const token=await cached('token:'+address.toLowerCase(),300000,async()=>{
    const client=chainClient();const code=await client.getCode({address});if(!code||code==='0x')throw new Error('No contract exists at this address on Base.');
    const [name,symbol,decimals]=await Promise.all(['name','symbol','decimals'].map(functionName=>client.readContract({address,abi:erc20Abi,functionName})));
    if(!Number.isInteger(decimals)||decimals<0||decimals>36||typeof symbol!=='string'||typeof name!=='string')throw new Error('Unsupported ERC-20 metadata.');
    return {contract_address:address.toLowerCase(),name:name.slice(0,100),symbol:symbol.slice(0,32),decimals,category:'crypto',imported:true};
  });res.json(token);}catch{res.status(422).json({error:'Could not read ERC-20 metadata on Base. Check the contract address.'});}
});
app.get('/api/quote',async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  try{
    const {sellToken:tokenIn,buyToken:tokenOut,sellAmount:amountIn,taker:recipient,provider='auto'}=req.query;
    const slippageBps=Number(req.query.slippageBps??50);
    const toChain=Number(req.query.toChain??8453),bridge=toChain!==8453;
    const providers=bridge?['auto',...bridgeProviders(toChain,tokenIn)]:['auto','direct','kyber','uniswap','slipstream','classic','lifi'];
    if(![tokenIn,tokenOut,recipient].every(v=>typeof v==='string'&&isAddress(v))||
       (bridge?bridgeAsset(toChain,tokenIn)!==tokenOut.toLowerCase():tokenIn.toLowerCase()===tokenOut.toLowerCase())||
       typeof amountIn!=='string'||!(/^[1-9]\d{0,77}$/.test(amountIn||''))||BigInt(amountIn)>2n**256n-1n||!providers.includes(provider)||!Number.isInteger(slippageBps)||slippageBps<1||slippageBps>300)return res.status(400).json({error:'Check the route, token pair, wallet, amount and slippage.'});
    const quote=await getQuote({toChain,tokenIn,tokenOut,amountIn,recipient,provider,slippageBps,deadline:Math.floor(Date.now()/1000)+180});res.json({...quote,chainId:8453,slippageBps});
  }catch(e){res.status(502).json({error:String(e.shortMessage||e.message||'Quote unavailable.').replace(/https?:\/\/[^\s)]+/g,'[provider]').slice(0,500)});}
});
app.post('/api/rpc',async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  if(!validRpcRequest(req.body))return res.status(400).json({error:'Unsupported read-only RPC request.'});
  for(const url of rpcUrls()){try{const data=await upstream(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(req.body)});const rows=Array.isArray(data)?data:[data];if(rows.every(v=>v.error))continue;return res.json(data);}catch{}}
  res.status(502).json({error:'Base RPC providers are unavailable. Please retry.'});
});
app.get('/api/prices',async(req,res)=>{
 const raw=req.query.tokens;if(typeof raw!=='string'||raw.length>1300)return res.status(400).json({error:'Provide up to 30 Base token addresses.'});
 const tokens=[...new Set(raw.split(',').map(t=>t.toLowerCase()))].sort();if(!tokens.length||tokens.length>30||!tokens.every(t=>isAddress(t)))return res.status(400).json({error:'Invalid Base token addresses.'});
 try{const data=await cached('batch-prices:'+tokens.join(','),30000,async()=>{
 const rows=await upstream('https://api.dexscreener.com/tokens/v1/base/'+tokens.join(','));if(!Array.isArray(rows))throw new Error('Invalid market response.');
 const prices={};const num=v=>v==null||v===''||!Number.isFinite(Number(v))?null:Number(v);
 for(const p of rows){if(p.chainId!=='base')continue;const address=p.baseToken?.address?.toLowerCase();if(!tokens.includes(address))continue;const price=num(p.priceUsd),liquidity=num(p.liquidity?.usd);if(!(price>0&&liquidity>0))continue;if(prices[address]&&prices[address].liquidity>=liquidity)continue;
 prices[address]={price,liquidity,change:num(p.priceChange?.h24),volume:num(p.volume?.h24)};}
 return {prices,retrieved:Date.now()};});res.json(data);
 }catch(e){res.status(502).json({error:e.message});}
});
app.get('/api/market',async(req,res)=>{
  const token=req.query.token;if(typeof token!=='string'||!isAddress(token))return res.status(400).json({error:'Invalid token address.'});
  try{
    const rows=await cached('pairs:'+token.toLowerCase(),10000,()=>upstream('https://api.dexscreener.com/token-pairs/v1/base/'+token));
    if(!Array.isArray(rows))throw new Error('Unexpected pool data response.');
    const pools=rows.filter(p=>p.chainId==='base'&&[p.baseToken?.address?.toLowerCase(),p.quoteToken?.address?.toLowerCase()].includes(token.toLowerCase())).sort((a,b)=>(b.liquidity?.usd||0)-(a.liquidity?.usd||0)).map(p=>({address:p.pairAddress,dex:p.dexId,base:p.baseToken,quote:p.quoteToken,priceUsd:p.baseToken.address.toLowerCase()===token.toLowerCase()?p.priceUsd:(Number(p.priceNative)>0?String(Number(p.priceUsd)/Number(p.priceNative)):null),change:p.baseToken.address.toLowerCase()===token.toLowerCase()?p.priceChange?.h24:null,volume:p.volume?.h24,liquidity:p.liquidity?.usd,url:p.url}));
    res.json({pools,retrieved:Date.now(),source:'DexScreener public market data'});
  }catch(e){res.status(502).json({error:e.message});}
});
const validPool=value=>typeof value==='string'&&/^0x(?:[a-fA-F0-9]{40}|[a-fA-F0-9]{64})$/.test(value);
async function poolSide(pool,token){const data=await cached('pool:'+pool.toLowerCase(),600000,()=>upstream(`https://api.geckoterminal.com/api/v2/networks/base/pools/${pool}`));const rel=data.data?.relationships;if(rel?.base_token?.data?.id?.toLowerCase()==='base_'+token.toLowerCase())return 'base';if(rel?.quote_token?.data?.id?.toLowerCase()==='base_'+token.toLowerCase())return 'quote';throw new Error('Chart pool does not contain the selected token.');}
app.get('/api/candles',async(req,res)=>{
  const {pool,token,interval='1h'}=req.query,intervals={'5m':['minute',5],'15m':['minute',15],'1h':['hour',1],'4h':['hour',4],'1d':['day',1]};
  if(!validPool(pool)||!isAddress(token||'')||!intervals[interval])return res.status(400).json({error:'No chart-supported pool selected.'});
  try{const candles=await cached(`candles:${pool.toLowerCase()}:${token.toLowerCase()}:${interval}`,60000,async()=>{const side=await poolSide(pool,token);const [frame,aggregate]=intervals[interval];const d=await upstream(`https://api.geckoterminal.com/api/v2/networks/base/pools/${pool}/ohlcv/${frame}?aggregate=${aggregate}&limit=100&currency=usd&token=${side}`);return normalizeCandles(d.data?.attributes?.ohlcv_list);});res.json({candles,source:'GeckoTerminal pool trades · USD'});}catch(e){res.status(502).json({error:e.message});}
});
app.get('/api/trades',async(req,res)=>{
  const {pool,token}=req.query;if(!isAddress(pool||'')||!isAddress(token||''))return res.status(400).json({error:'No trade-feed-supported pool selected.'});
  try{const trades=await cached(`trades:${pool.toLowerCase()}:${token.toLowerCase()}`,30000,async()=>{await poolSide(pool,token);const d=await upstream(`https://api.geckoterminal.com/api/v2/networks/base/pools/${pool}/trades`);return (d.data||[]).map(t=>t.attributes).flatMap(a=>{const buying=a.to_token_address?.toLowerCase()===token.toLowerCase(),selling=a.from_token_address?.toLowerCase()===token.toLowerCase();if(!buying&&!selling)return [];return [{hash:a.tx_hash,time:Date.parse(a.block_timestamp),side:buying?'buy':'sell',size:buying?a.to_token_amount:a.from_token_amount,price:buying?a.price_to_in_usd:a.price_from_in_usd}];}).slice(0,40);});res.json({trades,source:'GeckoTerminal confirmed pool swaps'});}catch(e){res.status(502).json({error:e.message});}
});

// Retain the original read-only preview API for existing integrations.
app.get('/api/lifi',async(req,res,next)=>{
  if(req.query.txHash===undefined)return next();
  res.setHeader('Cache-Control','no-store');
  const {txHash}=req.query,toChain=Number(req.query.toChain);
  if(typeof txHash!=='string'||!/^0x[0-9a-f]{64}$/i.test(txHash)||!destinations.some(d=>d.id===toChain))
    return res.status(400).json({error:'Invalid transfer reference.'});
  try{res.json(await bridgeStatus(txHash,toChain));}
  catch{res.status(502).json({error:'Delivery status unavailable. Check again shortly.'});}
});
app.get('/api/lifi',async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  const key=process.env.LIFI_API_KEY,integrator=process.env.LIFI_INTEGRATOR;
  if(!key||!integrator)return res.status(503).json({error:'LI.FI integration is not configured.'});
  const {fromChain,toChain,fromToken,toToken,fromAddress,fromAmount}=req.query;
  const chains=new Set(['1','8453','42161','10','56','137','43114','59144','5042','4663']);
  if(!chains.has(fromChain)||!chains.has(toChain)||![fromToken,toToken,fromAddress].every(a=>typeof a==='string'&&isAddress(a))||typeof fromAmount!=='string'||!(/^[1-9]\d{0,77}$/.test(fromAmount))||BigInt(fromAmount)>2n**256n-1n)return res.status(400).json({error:'Invalid chain, token, wallet or amount.'});
  const slippageBps=Number(req.query.slippageBps??50);
  if(!Number.isInteger(slippageBps)||slippageBps<1||slippageBps>300)return res.status(400).json({error:'Invalid slippage.'});
  if(fromChain===toChain&&fromToken.toLowerCase()===toToken.toLowerCase())return res.status(400).json({error:'Choose distinct assets.'});
  const query=new URLSearchParams({fromChain,toChain,fromToken,toToken,fromAddress,toAddress:fromAddress,fromAmount,integrator,slippage:String(slippageBps/10000)});
  try{
    const response=await fetch('https://li.quest/v1/quote?'+query,{headers:{'x-lifi-api-key':key,accept:'application/json'},signal:AbortSignal.timeout(12000)});
    if(!response.ok)return res.status(502).json({error:'LI.FI quote unavailable ('+response.status+').'});
    const d=await response.json(),a=d.action,e=d.estimate;
    const eq=(x,y)=>typeof x==='string'&&x.toLowerCase()===y.toLowerCase();
    if(!a||!e||String(a.fromChainId)!==fromChain||String(a.toChainId)!==toChain||!eq(a.fromToken?.address,fromToken)||!eq(a.toToken?.address,toToken)||!eq(a.fromAddress,fromAddress)||!eq(a.toAddress,fromAddress)||String(a.fromAmount)!==fromAmount)throw Error('Mismatched quote');
    const uint=x=>typeof x==='string'&&/^\d{1,78}$/.test(x)&&BigInt(x)<=2n**256n-1n;
    if(!uint(e.toAmount)||!uint(e.toAmountMin)||BigInt(e.toAmountMin)<=0n||BigInt(e.toAmountMin)>BigInt(e.toAmount))throw Error('Invalid output');
    const cost=x=>({name:String(x.name||x.type||'Fee').slice(0,80),amount:String(x.amount||''),amountUSD:String(x.amountUSD||''),symbol:String(x.token?.symbol||'').slice(0,32),included:x.included===true});
    res.json({provider:'LI.FI',indicative:true,executable:false,fromChain:Number(fromChain),toChain:Number(toChain),fromToken,toToken,fromAmount,toAmount:e.toAmount,toAmountMin:e.toAmountMin,tool:String(d.tool||'').slice(0,80),executionDuration:Number(e.executionDuration)||null,feeCosts:(Array.isArray(e.feeCosts)?e.feeCosts:[]).slice(0,30).map(cost),gasCosts:(Array.isArray(e.gasCosts)?e.gasCosts:[]).slice(0,30).map(cost),created:Date.now()});
  }catch{return res.status(502).json({error:'LI.FI quote could not be verified.'});}
});

export default app;
