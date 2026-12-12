import {createWalletClient,createPublicClient,custom,http,formatUnits,erc20Abi,parseEventLogs,isAddress} from 'viem';
import {base} from 'viem/chains';
import {USDC,CRYPTO} from '../lib/contracts.js';
import {validateSwap} from '../lib/swap-validation.js';
import {strictUnits,describeError,navState} from './spot-utils.js';
import {createChart} from './chart.js';
import {usSession} from './session.js';
import {template,walletIcon} from './view.js';

const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const usd=n=>n!=null&&Number.isFinite(Number(n))?Number(n).toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:4}):'—';
const qty=(n,d)=>Number(formatUnits(BigInt(n),d)).toLocaleString('en-US',{maximumFractionDigits:Math.min(d,8)});
const client=createPublicClient({chain:base,transport:http('/api/rpc',{retryCount:1,timeout:20000})});
const usdToken={contract_address:USDC,symbol:'USDC',name:'USD Coin',decimals:6,category:'crypto'};
const state={payToken:usdToken,receiveToken:null,customPair:false,markets:[],selected:null,category:'all',favoritesOnly:false,buy:true,account:null,wallet:null,busy:false,quote:null,version:0,selection:0,generation:0,interval:'1h',pools:[],chartPool:null,marketTime:0,accountTime:0,balances:new Map(),tab:'balances',page:'trade',loadingAccount:false,portfolioLoaded:false};
function stored(key,fallback){try{const v=JSON.parse(localStorage.getItem(key));return Array.isArray(v)?v:fallback;}catch{return fallback;}}
const favorites=new Set(stored('stockline.base.favorites',[]));
function save(key,value){try{localStorage.setItem(key,JSON.stringify(value));}catch{status('Browser storage is unavailable; history and favorites will not persist.');}}
document.querySelector('#app').innerHTML=template;
const chart=createChart($('chart'),$('chart-tooltip'),usd);
function status(text){$('status').textContent=text;}
function report(e){const text=describeError(e);$('error-message').textContent=text;$('error-banner').hidden=false;status(text);}
function connection(text,ok=false){$('connection').textContent=text;$('connection').closest('.aside-note').classList.toggle('is-live',ok);}
function invalidate(){state.quote=null;state.version++;$('submit').hidden=true;$('quote-expiry').textContent='';$('route-preview').hidden=true;$('route-comparison').hidden=true;}
function resetQuote(){invalidate();$('output').textContent='—';$('minimum').textContent='—';$('gas-preview').textContent='Quoted on review';$('allowance').textContent='Checked on review';$('execution').textContent=$('route-provider').value==='direct'?'Direct pools':'Auto routing';}
function number(n,digits=4){return Number.isFinite(Number(n))?Number(n).toLocaleString('en-US',{maximumFractionDigits:digits}):'—';}
async function json(url,options={}){const r=await fetch(url,{...options,signal:options.signal||AbortSignal.timeout(45000)});let d;try{d=await r.json();}catch{throw new Error('Server response was invalid. Check the API deployment.');}if(!r.ok||d.error)throw new Error(d.error||`Request failed (${r.status})`);return d;}
function mobile(view,preserve=false){
  if(!preserve){state.page=view==='liquidity'?'liquidity':'trade';document.querySelector('main').dataset.page=state.page;$('liquidity-panel').hidden=state.page!=='liquidity';document.querySelectorAll('header [data-page]').forEach(b=>b.classList.toggle('active',b.dataset.page===state.page));}
  document.querySelector('main').dataset.mobileView=view;document.querySelectorAll('[data-mobile]').forEach(b=>b.classList.toggle('active',b.dataset.mobile===view));
}
function page(next){state.page=next;document.querySelector('main').dataset.page=next;document.querySelectorAll('header [data-page]').forEach(b=>b.classList.toggle('active',b.dataset.page===next));$('liquidity-panel').hidden=next!=='liquidity';if(next==='portfolio'){setTab('portfolio');mobile('account',true);}else if(next==='liquidity'){renderPools();mobile('liquidity',true);}else mobile('chart',true);}


function list(){
  const query=$('search').value.toLowerCase();
  const visible=state.markets.filter(m=>(state.category==='all'||state.category===m.category)&&(!state.favoritesOnly||favorites.has(m.contract_address.toLowerCase()))&&(m.symbol+' '+m.name).toLowerCase().includes(query));
  $('count').textContent=state.markets.length;
  $('markets').innerHTML=visible.map(m=>`<div class="market-row ${m===state.selected?'selected':''}"><button class="market" data-market="${esc(m.contract_address)}" title="${esc(m.symbol+' · '+m.name)}"><span class="market-name"><b>${esc(m.symbol)}</b><small>${esc(m.name)}</small></span><span class="market-values"><b>${usd(m.marketPrice)}</b><small class="${m.change==null?'':m.change>=0?'green':'red'}">${m.change!=null?(m.change>0?'+':'')+m.change.toFixed(2)+'%':'—'}</small></span></button><button class="star ${favorites.has(m.contract_address.toLowerCase())?'saved':''}" data-star="${esc(m.contract_address)}" aria-label="Favorite ${esc(m.symbol)}" aria-pressed="${favorites.has(m.contract_address.toLowerCase())}">★</button></div>`).join('')||'<p class="empty">No matching markets.<br>Try another name or filter.</p>';
  document.querySelectorAll('[data-star]').forEach(b=>b.onclick=()=>{const key=b.dataset.star.toLowerCase();favorites.has(key)?favorites.delete(key):favorites.add(key);save('stockline.base.favorites',[...favorites]);list();});
  document.querySelectorAll('[data-market]').forEach(b=>b.onclick=()=>{if(state.busy)return;select(state.markets.find(m=>m.contract_address===b.dataset.market));if(state.page==='liquidity')page('liquidity');else{page('trade');mobile('chart');}});
}

async function load(){
  if(state.busy)return;const g=++state.generation,remember=state.selected?.contract_address;connection('Loading');
  try{
    const results=await Promise.allSettled([json('/api/stocks'),client.getChainId()]);
    if(g!==state.generation)return;
    if(results[1].status!=='fulfilled'||results[1].value!==8453)throw new Error('Base RPC is unavailable or connected to the wrong network.');
    const stocks=results[0].status==='fulfilled'?results[0].value:[];
    state.markets=[...stocks.filter(t=>!t.paused_features?.includes(0)).map(t=>({...t,category:'stock'})),...CRYPTO,...stored('stockline.base.imports',[]).filter(t=>isAddress(t.contract_address)&&Number.isInteger(t.decimals)&&t.decimals>=0&&t.decimals<=36&&!CRYPTO.some(c=>c.contract_address.toLowerCase()===t.contract_address.toLowerCase()))];
    const rank=m=>({NVDAc:0,AAPLc:1,TSLAc:2,COINc:3,WETH:4,cbBTC:5,AERO:6})[m.symbol]??100;
    state.markets.sort((a,b)=>rank(a)-rank(b)||a.symbol.localeCompare(b.symbol));list();
    await select(state.markets.find(m=>m.contract_address===remember)||state.markets[0]);
    if(results[0].status==='rejected')report(new Error('Stock registry unavailable. Crypto markets remain available; retry to reload stocks.'));else $('error-banner').hidden=true;
  }catch(e){connection('Connection error');report(e);}
}

function updateTicker(){
  const m=state.selected;if(!m)return;
  $('symbol').textContent=m.symbol+' / USDC';$('price').textContent=usd(m.marketPrice);$('change').textContent=m.change==null?'—':m.change.toFixed(2)+'%';$('change').className=m.change>=0?'green':'red';$('volume').textContent=usd(m.volume);
  $('asset-name').textContent=m.name;
  $('asset-type').textContent=m.category==='stock'?'Coinbase-issued tokenized stock':'Base crypto asset';
  const nav=navState(m);$('nav-info').textContent=m.category==='stock'?(m.nav_price!=null?`Reference NAV ${usd(m.nav_price)} · ${nav.timestamp?new Date(nav.timestamp).toLocaleString():'timestamp unavailable'}${nav.fresh?'':' · may be stale'}. Raw tokens may differ from share equivalents.`:'No NAV/reference value provided by the issuer registry. Raw token quantities are used for settlement.'):'Trades settle as ERC-20 tokens on Base. USDC is the quote asset.';
  $('asset-link').href='https://basescan.org/token/'+m.contract_address;
  $('reference-time').textContent=state.marketTime?`Pool data retrieved ${new Date(state.marketTime).toLocaleTimeString()}`:'No pool market data. A quote can still check routing.';
  const pool=state.pools.find(p=>p.address===state.chartPool);$('chart-source').textContent=pool?`${pool.dex} · ${pool.base.symbol}/${pool.quote.symbol} · USD`:'Actual pool trades · USD';
}

async function select(m){
  if(!m||state.busy)return;state.selected=m;if(!state.customPair){state.payToken=state.buy?usdToken:m;state.receiveToken=state.buy?m:usdToken;if(state.payToken.contract_address.toLowerCase()===state.receiveToken.contract_address.toLowerCase())state.receiveToken=CRYPTO.find(t=>t.symbol==='WETH');}const selection=++state.selection;state.pools=[];state.chartPool=null;state.marketTime=0;resetQuote();list();updateTicker();updateSide();chart.render([]);for(const id of ['ohlc-open','ohlc-high','ohlc-low','ohlc-close'])$(id).textContent='—';$('chart-empty').hidden=false;$('chart-empty').textContent='Loading price history…';$('trades').textContent='Loading confirmed trades…';$('routes').textContent='Finding available pools…';$('pool-count').textContent='Loading';
  try{
    const market=await json('/api/market?token='+m.contract_address);if(selection!==state.selection)return;
    state.pools=market.pools;state.marketTime=market.retrieved;
    if(market.pools[0]){const p=market.pools[0];m.marketPrice=p.priceUsd!=null?Number(p.priceUsd):null;m.change=p.change??null;m.volume=p.volume;}
    state.chartPool=market.pools.find(p=>isAddress(p.address))?.address||null;
    renderPools();updateTicker();list();connection('Base connected',true);
    await Promise.allSettled([loadCandles(selection),loadTrades(selection)]);
  }catch(e){if(selection!==state.selection)return;$('routes').textContent='Market data unavailable. Executable routing can still be checked when reviewing a swap.';$('chart-empty').textContent='Pool market data unavailable. No price history is invented.';$('trades').textContent=describeError(e);connection('Market data delayed');}
  if(selection===state.selection)await refreshAccount();
}

function renderPools(){
  $('pool-count').textContent=state.pools.length+' discovered';
  const names={aero:'Aerodrome',aerodrome:'Aerodrome',uniswap:'Uniswap'};
  const html=state.pools.slice(0,5).map(p=>`<a class="pool-card" href="https://dexscreener.com/base/${esc(p.address)}" target="_blank" rel="noreferrer" aria-label="Inspect ${esc(p.dex)} ${esc(p.base.symbol)} / ${esc(p.quote.symbol)} pool"><div><b>${esc(names[p.dex]||p.dex)}</b><span>${esc(p.base.symbol)} / ${esc(p.quote.symbol)}</span></div><strong>${usd(p.liquidity)}</strong><i aria-hidden="true">↗</i></a>`).join('');
  $('routes').innerHTML=html||'<p>No pools discovered by the market-data provider. Auto routing may find other liquidity; review a quote to check.</p>';
  $('liquidity-pools').innerHTML=html||'<p class="empty">No pool listings available for this asset.</p>';
}

async function loadCandles(selection=state.selection,quiet=false){
  const m=state.selected,pool=state.chartPool,interval=state.interval;
  if(!pool){$('chart-empty').hidden=false;$('chart-empty').textContent='No chart-supported pool found. Market data and execution coverage can differ.';return;}
  if(!quiet){$('chart-empty').hidden=false;$('chart-empty').textContent='Loading actual pool candles…';}
  try{const d=await json('/api/candles?'+new URLSearchParams({pool,token:m.contract_address,interval}));if(selection!==state.selection||interval!==state.interval)return;chart.render(d.candles);const last=d.candles.at(-1);for(const [id,key] of [['ohlc-open','o'],['ohlc-high','h'],['ohlc-low','l'],['ohlc-close','c']])$(id).textContent=last?number(last[key]):'—';state.chartTime=Date.now();$('chart-empty').hidden=d.candles.length>0;$('chart-empty').textContent='No price history available for this interval.';}catch(e){if(selection!==state.selection||interval!==state.interval||quiet)return;$('chart-empty').hidden=false;$('chart-empty').textContent='Price history is temporarily unavailable.';}
}
async function loadTrades(selection=state.selection){
  const m=state.selected,pool=state.chartPool;if(!pool){$('trades').textContent='No trade-feed-supported pool found.';return;}
  try{const d=await json('/api/trades?'+new URLSearchParams({pool,token:m.contract_address}));if(selection!==state.selection)return;$('trades').innerHTML=d.trades.map(t=>`<a class="trade-row" href="https://basescan.org/tx/${esc(t.hash)}" target="_blank" rel="noreferrer" title="${esc(t.side+' '+t.size+' '+m.symbol)}"><span class="${t.side==='buy'?'green':'red'}">${number(t.price,4)}</span><span>${number(t.size,4)}</span><time>${esc(new Date(t.time).toLocaleTimeString([],{hour12:false}))}</time></a>`).join('')||'No recent trades in this pool.';}catch(e){if(selection===state.selection)$('trades').textContent='Recent trades are temporarily unavailable.';}
}

async function connect(){
  if(!window.ethereum)throw new Error('Open Stockline in an EVM wallet browser or install MetaMask / Coinbase Wallet.');
  const [account]=await window.ethereum.request({method:'eth_requestAccounts'});if(!account)throw new Error('No wallet account returned.');
  state.account=account;state.balances.clear();state.portfolioLoaded=false;$('connect').textContent=account.slice(0,6)+'…'+account.slice(-4);status('Wallet connected. Review a swap to fetch executable routing.');await refreshAccount();
}
async function assertWallet(expected=state.account){const [current]=await window.ethereum.request({method:'eth_accounts'});if(!expected||current?.toLowerCase()!==expected.toLowerCase())throw new Error('Wallet account changed. Reconnect and review again.');}
async function ensureBase(){
  await assertWallet();
  const chainId=await window.ethereum.request({method:'eth_chainId'});
  if(Number(chainId)!==8453){try{await window.ethereum.request({method:'wallet_switchEthereumChain',params:[{chainId:'0x2105'}]});}catch(e){if(e.code!==4902)throw e;await window.ethereum.request({method:'wallet_addEthereumChain',params:[{chainId:'0x2105',chainName:'Base',nativeCurrency:{name:'Ether',symbol:'ETH',decimals:18},rpcUrls:['https://mainnet.base.org'],blockExplorerUrls:['https://basescan.org']}]});}}
  if(Number(await window.ethereum.request({method:'eth_chainId'}))!==8453)throw new Error('Switch your wallet to Base mainnet.');
  state.wallet=createWalletClient({account:state.account,chain:base,transport:custom(window.ethereum)});
}
function tokensForBalance(){const m=state.selected;return [{contract_address:USDC,symbol:'USDC',name:'USD Coin',decimals:6,category:'stable'},...(state.tab==='portfolio'?state.markets:[m,state.payToken,state.receiveToken].filter(Boolean))].filter((t,i,a)=>a.findIndex(v=>v.contract_address.toLowerCase()===t.contract_address.toLowerCase())===i);}
async function refreshAccount(){
  if(!state.account){renderAccount();updateSide();return;}
  if(state.loadingAccount)return;state.loadingAccount=true;const account=state.account,selection=state.selection;
  try{
    const tokens=tokensForBalance();
    const [balances,eth]=await Promise.all([client.multicall({contracts:tokens.map(t=>({address:t.contract_address,abi:erc20Abi,functionName:'balanceOf',args:[account]})),allowFailure:true,batchSize:4096}),client.getBalance({address:account})]);
    if(account!==state.account||selection!==state.selection)return;
    tokens.forEach((t,i)=>state.balances.set(t.contract_address.toLowerCase(),{...t,raw:balances[i].status==='success'?balances[i].result:null}));state.eth=eth;state.accountTime=Date.now();if(state.tab==='portfolio')state.portfolioLoaded=true;renderAccount();updateSide();
  }catch(e){if(account===state.account){state.accountTime=0;$('positions').textContent='Balance reads failed: '+describeError(e);}}
  finally{state.loadingAccount=false;}
}
function renderAccount(){
  $('account-summary').innerHTML='';if(!state.account){$('positions').innerHTML=`<div class="account-empty"><span class="empty-icon">${walletIcon}</span><div><strong>Your assets, in one place.</strong><p>Connect a wallet to view balances and activity.</p></div><button data-connect>Connect wallet</button></div>`;document.querySelector('[data-connect]').onclick=()=>run(connect);return;}
  if(state.tab==='history'){
    const rows=stored('stockline.base.swaps',[]).filter(h=>h.account?.toLowerCase()===state.account.toLowerCase());
    $('positions').innerHTML='<p class="muted">Confirmed Stockline swaps in this browser. External trades and cost basis are not indexed.</p>'+rows.map(h=>`<article class="history-row"><div><b>${esc(h.sell)} → ${esc(h.buy)}</b><small>${esc(new Date(h.time).toLocaleString())}</small></div><div>${esc(h.received||'Confirmed')}<small><a href="https://basescan.org/tx/${esc(h.hash)}" target="_blank" rel="noreferrer">Receipt ↗</a></small></div></article>`).join('');return;
  }
  const balances=[...state.balances.values()].filter(t=>state.tab==='portfolio'||[USDC,state.selected?.contract_address.toLowerCase(),state.payToken?.contract_address.toLowerCase(),state.receiveToken?.contract_address.toLowerCase()].includes(t.contract_address.toLowerCase()));
  if(!balances.length){$('positions').textContent='Fetching balances…';return;}
  let subtotal=0,priced=0,unpriced=0;
  const rows=balances.filter(b=>b.raw===null||b.raw>0n).map(b=>{
    const current=state.markets.find(m=>m.contract_address.toLowerCase()===b.contract_address.toLowerCase())||b;
    const marketPrice=current.marketPrice,nav=navState(current);
    const price=b.symbol==='USDC'?1:marketPrice&&Date.now()-state.marketTime<60000&&current===state.selected?marketPrice:nav.fresh?Number(current.nav_price):null;
    const value=b.raw!=null&&price!=null?Number(formatUnits(b.raw,b.decimals))*price:null;
    if(value!=null){subtotal+=value;priced++;}else unpriced++;
    return `<article class="history-row"><div><b>${esc(b.symbol)}</b><small>${b.raw===null?'Balance read failed':esc(formatUnits(b.raw,b.decimals))+' raw tokens'}</small></div><div>${usd(value)}<small>${value==null?'Unpriced':b.symbol==='USDC'?'USDC nominal value':price===marketPrice?'Pool reference':'Issuer reference NAV'}</small></div></article>`;
  });
  $('account-summary').innerHTML=`<div><small>Priced subtotal</small><b>${usd(subtotal)}</b></div><div><small>Assets with a price</small><b>${priced} · ${unpriced} unpriced</b></div><div><small>Gas balance</small><b>${state.eth==null?'—':qty(state.eth,18)+' ETH'}</b></div>`;
  $('positions').innerHTML=`<p class="muted">${state.tab==='portfolio'?'Listed stock and crypto assets scanned.':'Selected market and USDC.'} Missing/stale prices are excluded. No spot profit or loss is inferred.</p>`+(rows.join('')||'<p>No token balances in this view.</p>');
}
function setTab(tab){state.tab=tab;document.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.tab===tab)));renderAccount();if(tab==='portfolio'&&!state.portfolioLoaded)refreshAccount();}
function updateSide(){
  $('buy').classList.toggle('active',state.buy);$('sell').classList.toggle('active',!state.buy);
  $('buy').setAttribute('aria-pressed',String(state.buy));$('sell').setAttribute('aria-pressed',String(!state.buy));
  const token=state.payToken;
  $('size-label').textContent=state.buy?'You pay':'You sell';$('input-token').textContent=token?.symbol||'—';$('receive-label').textContent='You receive';$('choose-output').textContent=(state.receiveToken?.symbol||'Select token')+' ▾';$('review').textContent=state.account?'Review swap':'Connect wallet to trade';
  const b=token?state.balances.get(token.contract_address.toLowerCase()):null;
  $('balance-label').textContent=!state.account?'Connect to see balance':b?.raw!=null?'Available: '+qty(b.raw,b.decimals):'Balance unavailable';
}

async function review(){
  resetQuote();if(!state.account)await connect();if(!state.selected)throw new Error('Select a market.');await ensureBase();
  const selected=state.selected,account=state.account,version=state.version,buy=state.buy;
  const sellToken=state.payToken,buyToken=state.receiveToken;if(!sellToken||!buyToken||sellToken.contract_address.toLowerCase()===buyToken.contract_address.toLowerCase())throw new Error('Choose two different tokens.');
  const amount=strictUnits($('size').value,sellToken.decimals),slippageBps=Number($('slippage').value);
  status('Finding executable liquidity on Base…');
  const q=await json('/api/quote?'+new URLSearchParams({sellToken:sellToken.contract_address,buyToken:buyToken.contract_address,sellAmount:amount.toString(),taker:account,provider:$('route-provider').value,slippageBps:String(slippageBps)}));
  if(version!==state.version||selected!==state.selected||account!==state.account)throw new Error('Order inputs changed. Review again.');
  validateSwap(q,{tokenIn:sellToken.contract_address,tokenOut:buyToken.contract_address,recipient:account,amountIn:amount.toString(),slippageBps});
  if(q.chainId!==8453||Date.now()-q.created>20000||q.deadline<Math.floor(Date.now()/1000)+20)throw new Error('Route expired. Review again.');
  const [balance,allowance,eth,gasPrice]=await Promise.all([client.readContract({address:sellToken.contract_address,abi:erc20Abi,functionName:'balanceOf',args:[account]}),client.readContract({address:sellToken.contract_address,abi:erc20Abi,functionName:'allowance',args:[account,q.spender]}),client.getBalance({address:account}),client.getGasPrice()]);
  if(version!==state.version||account!==state.account)throw new Error('Wallet or order changed. Review again.');
  if(balance<amount)throw new Error(`Insufficient ${sellToken.symbol} balance.`);if(eth===0n)throw new Error('You need Base ETH to pay network gas.');
  if(allowance>=amount)await client.call({account,to:q.to,data:q.data,value:0n});
  const needsApproval=allowance<amount;
  state.quote={...q,account,version,selected,sell:sellToken,buy:buyToken,slippageBps,needsApproval,reviewed:Date.now()};
  $('output').textContent=formatUnits(BigInt(q.amountOut),buyToken.decimals)+' '+buyToken.symbol;$('minimum').textContent=formatUnits(BigInt(q.minAmountOut),buyToken.decimals)+' '+buyToken.symbol;$('execution').textContent=q.provider;
  $('gas-preview').textContent=q.gasUsd?usd(q.gasUsd)+(needsApproval?' + approval gas':''):(q.gasEstimate?qty(BigInt(q.gasEstimate)*gasPrice,18)+' ETH*':'Wallet estimate');
  $('allowance').textContent=needsApproval?'Exact amount required':'Already sufficient';
  $('route-preview').textContent=sellToken.symbol+' → '+q.sources.join(' + ')+' → '+buyToken.symbol;$('route-preview').hidden=false;renderComparison(q,buyToken);$('submit').textContent=needsApproval?'Approve exact amount':'Sign swap in wallet';$('submit').hidden=false;
  status(`${q.notice?q.notice+' ':''}Review the output, minimum received and route. ${needsApproval?'First approve the exact sell amount, then fetch a new quote.':'Confirming sends a real Base swap.'}${!q.gasUsd?' *ETH estimate excludes Base L1 data fee.':''}`);
}

async function submit(){
  const q=state.quote;if(!q||q.version!==state.version||q.account!==state.account||q.selected!==state.selected||Date.now()-q.created>20000)throw new Error('Quote expired or order changed. Review again.');
  validateSwap(q,{tokenIn:q.sell.contract_address,tokenOut:q.buy.contract_address,recipient:q.account,amountIn:q.amountIn,slippageBps:q.slippageBps});
  invalidate();await assertWallet(q.account);await ensureBase();
  const balance=await client.readContract({address:q.sell.contract_address,abi:erc20Abi,functionName:'balanceOf',args:[q.account]});if(balance<BigInt(q.amountIn))throw new Error('Insufficient sell-token balance.');
  const allowance=await client.readContract({address:q.sell.contract_address,abi:erc20Abi,functionName:'allowance',args:[q.account,q.spender]});
  if(allowance<BigInt(q.amountIn)){
    await assertWallet(q.account);
    status('Confirm exact-amount approval in your wallet.');
    const hash=await state.wallet.writeContract({address:q.sell.contract_address,abi:erc20Abi,functionName:'approve',args:[q.spender,BigInt(q.amountIn)]});status('Approval submitted: '+hash);
    const r=await client.waitForTransactionReceipt({hash});if(r.status!=='success')throw new Error('Token approval reverted.');
    status('Approval confirmed. Review again to fetch a fresh swap quote.');await refreshAccount();return;
  }
  if(Date.now()-q.created>20000)throw new Error('Quote expired during wallet checks. Review again.');
  const simulation=await client.call({account:q.account,to:q.to,data:q.data,value:0n});if(!simulation)throw new Error('Swap simulation did not complete.');
  await assertWallet(q.account);
  if(Date.now()-q.created>20000)throw new Error('Quote expired after simulation. Review again.');
  const gas=await client.estimateGas({account:q.account,to:q.to,data:q.data,value:0n});
  await assertWallet(q.account);
  const hash=await state.wallet.sendTransaction({account:q.account,to:q.to,data:q.data,value:0n,gas:gas*120n/100n});
  status('Swap submitted: '+hash);const receipt=await client.waitForTransactionReceipt({hash});
  if(receipt.status!=='success')throw new Error('Swap reverted. Receipt: '+hash);
  const transfers=parseEventLogs({abi:erc20Abi,eventName:'Transfer',logs:receipt.logs,strict:false});
  const received=transfers.filter(t=>t.address.toLowerCase()===q.buy.contract_address.toLowerCase()&&t.args.to?.toLowerCase()===q.account.toLowerCase()).reduce((sum,t)=>sum+(t.args.value||0n),0n);
  save('stockline.base.swaps',[{account:q.account,hash,time:Date.now(),sell:q.sell.symbol,buy:q.buy.symbol,received:received>0n?formatUnits(received,q.buy.decimals)+' '+q.buy.symbol:'Confirmed'} ,...stored('stockline.base.swaps',[])].slice(0,200));
  status('Swap confirmed: '+hash);state.portfolioLoaded=false;await refreshAccount();
}

async function run(fn){
  if(state.busy)return;state.busy=true;
  const controls=[...document.querySelectorAll('button,input,select')].filter(el=>!el.disabled);controls.forEach(el=>el.disabled=true);
  try{await fn();}catch(e){invalidate();report(e);}finally{state.busy=false;controls.forEach(el=>el.disabled=false);}
}


function renderComparison(q,token){
  const rows=q.alternatives||[];$('route-comparison').hidden=!rows.length;
  $('route-comparison').innerHTML='<p>'+esc(q.comparisonBasis||'Route comparison')+'</p>'+rows.map((r,i)=>'<div><b>'+esc(i===0?'Selected · '+r.provider:r.provider)+'</b><span>'+esc(formatUnits(BigInt(r.amountOut),token.decimals)+' '+token.symbol)+'</span><small>Network estimate '+(r.gasUsd?esc(usd(r.gasUsd)):'unavailable')+'</small></div>').join('');
}
let pickerSide='input',pickerVersion=0;
function chooseToken(token){
  if(state.busy)return;
  if(pickerSide==='input')state.payToken=token;else state.receiveToken=token;
  state.customPair=true;resetQuote();updateSide();$('token-picker').close();refreshAccount();
}
async function tokenResults(){
  const query=$('token-search').value.trim(),v=++pickerVersion;
  const matches=state.markets.filter(t=>(t.symbol+' '+t.name+' '+t.contract_address).toLowerCase().includes(query.toLowerCase())).slice(0,80);
  const render=rows=>{if(v!==pickerVersion)return;$('token-results').innerHTML=rows.map(t=>'<button class="picker-token" data-token="'+esc(t.contract_address)+'"><span><b>'+esc(t.symbol)+'</b><small>'+esc(t.name)+(t.imported?' · Imported':'')+'</small></span><code>'+esc(t.contract_address.slice(0,6)+'…'+t.contract_address.slice(-4))+'</code></button>').join('')||'<p class="empty">No tokens found. Paste a Base ERC-20 contract address.</p>';document.querySelectorAll('[data-token]').forEach(b=>b.onclick=()=>chooseToken(rows.find(t=>t.contract_address===b.dataset.token)));};
  render(matches);
  if(isAddress(query)&&!matches.some(t=>t.contract_address.toLowerCase()===query.toLowerCase())){
    $('token-results').textContent='Reading token contract on Base…';
    try{const t=await json('/api/token?address='+query);if(v!==pickerVersion)return;
      $('token-results').innerHTML='<div class="import-preview"><b>'+esc(t.symbol)+' · '+esc(t.name)+'</b><code>'+esc(t.contract_address)+'</code><p>Imported token. Verify the address with its issuer. Anyone can create a token with the same name; transfer restrictions and taxes may prevent swaps.</p><button id="import-token">Import and select</button></div>';
      $('import-token').onclick=()=>{state.markets.push(t);save('stockline.base.imports',state.markets.filter(t=>t.imported).slice(-100));list();chooseToken(t);};
    }catch(e){if(v===pickerVersion)$('token-results').textContent=describeError(e);}
  }
}
function openPicker(side){if(state.busy)return;pickerSide=side;$('token-search').value='';$('token-picker').showModal();tokenResults();$('token-search').focus();}
$('choose-input').onclick=()=>openPicker('input');$('choose-output').onclick=()=>openPicker('output');$('picker-close').onclick=()=>{$('token-picker').close();pickerVersion++;};$('token-search').oninput=tokenResults;$('token-picker').addEventListener('close',()=>pickerVersion++);
$('reverse-pair').onclick=()=>{if(state.busy)return;[state.payToken,state.receiveToken]=[state.receiveToken,state.payToken];state.customPair=true;$('size').value='';resetQuote();updateSide();refreshAccount();};

$('connect').onclick=()=>run(connect);$('review').onclick=()=>run(state.account?review:connect);$('submit').onclick=()=>run(submit);$('refresh').onclick=load;$('retry').onclick=load;$('account-refresh').onclick=()=>run(refreshAccount);$('dismiss-error').onclick=()=>{$('error-banner').hidden=true;};$('search').oninput=list;
for(const id of ['size','slippage','route-provider'])$(id).oninput=resetQuote;
for(const id of ['buy','sell'])$(id).onclick=()=>{state.buy=id==='buy';state.customPair=false;state.payToken=state.buy?usdToken:state.selected;state.receiveToken=state.buy?state.selected:usdToken;if(state.payToken?.contract_address.toLowerCase()===state.receiveToken?.contract_address.toLowerCase())state.receiveToken=CRYPTO.find(t=>t.symbol==='WETH');resetQuote();updateSide();refreshAccount();};
$('max').onclick=()=>{const token=state.payToken?.contract_address.toLowerCase(),balance=state.balances.get(token);if(balance?.raw!=null){$('size').value=formatUnits(balance.raw,balance.decimals);resetQuote();}else status('Connect your wallet and refresh balances first.');};
document.querySelectorAll('[data-category]').forEach(b=>b.onclick=()=>{state.category=b.dataset.category;document.querySelectorAll('[data-category]').forEach(i=>i.classList.toggle('active',i===b));list();});
$('favorites-filter').onclick=()=>{state.favoritesOnly=!state.favoritesOnly;$('favorites-filter').classList.toggle('active',state.favoritesOnly);$('favorites-filter').setAttribute('aria-pressed',String(state.favoritesOnly));list();};
document.querySelectorAll('[data-interval]').forEach(b=>b.onclick=()=>{state.interval=b.dataset.interval;document.querySelectorAll('[data-interval]').forEach(i=>i.classList.toggle('active',i===b));loadCandles();});
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>setTab(b.dataset.tab));
document.querySelectorAll('header [data-page]').forEach(b=>b.onclick=()=>page(b.dataset.page));
document.querySelectorAll('[data-mobile]').forEach(b=>b.onclick=()=>mobile(b.dataset.mobile));
window.ethereum?.on?.('accountsChanged',()=>{invalidate();state.account=null;state.balances.clear();state.portfolioLoaded=false;state.accountTime=0;$('connect').textContent='Connect wallet ↗';updateSide();renderAccount();status('Wallet account changed. Reconnect before trading.');});
window.ethereum?.on?.('chainChanged',()=>{invalidate();status('Wallet network changed. Review again on Base.');});
window.addEventListener('offline',()=>{invalidate();connection('Offline');report(new Error('Network offline.'));});
window.addEventListener('online',()=>{connection('Reconnecting');load();});
setInterval(()=>{
  const session=usSession();$('session').textContent=`US equity session: ${session.open?'scheduled open':'scheduled closed'} · ${session.time}`;$('session').title='Standard NYSE calendar; exceptional closures are not covered. Pool trading availability is independent.';
  $('updated').textContent=state.marketTime?'Pool data '+Math.floor((Date.now()-state.marketTime)/1000)+'s old'+(state.accountTime?' · balances '+Math.floor((Date.now()-state.accountTime)/1000)+'s old':''):'Market data unavailable';
  if(state.quote){const left=Math.max(0,Math.floor((20000-Date.now()+state.quote.created)/1000));$('quote-expiry').textContent='Quote valid for '+left+'s';if(left===0){invalidate();status('Quote expired. Review again for an executable route.');}}
  if(state.marketTime&&Date.now()-state.marketTime>90000)connection('Market data stale');
},1000);
let refreshing=false;
setInterval(async()=>{if(state.busy||refreshing||document.hidden||!state.selected||!navigator.onLine)return;refreshing=true;const selection=state.selection,m=state.selected;try{const d=await json('/api/market?token='+m.contract_address);if(selection!==state.selection)return;state.pools=d.pools;state.marketTime=d.retrieved;if(d.pools[0]){m.marketPrice=Number(d.pools[0].priceUsd);m.change=d.pools[0].change;m.volume=d.pools[0].volume;}renderPools();updateTicker();list();connection('Base connected',true);await loadTrades(selection);if(Date.now()-(state.chartTime||0)>60000)await loadCandles(selection,true);if(state.account&&!state.quote)await refreshAccount();}catch{connection('Data retrying');}finally{refreshing=false;}},30000);
load();
