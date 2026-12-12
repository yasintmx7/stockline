import {createWalletClient,createPublicClient,custom,http,formatUnits,erc20Abi,parseEventLogs,isAddress} from 'viem';
import {base} from 'viem/chains';
import {USDC,CRYPTO} from '../lib/contracts.js';
import {validateSwap} from '../lib/swap-validation.js';
import {strictUnits,describeError,navState} from './spot-utils.js';
import {createChart} from './chart.js';
import {usSession} from './session.js';
import {template} from './view.js';
import './enhancements.css';
import './spot.css';

const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const usd=n=>n!=null&&Number.isFinite(Number(n))?Number(n).toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:4}):'—';
const qty=(n,d)=>Number(formatUnits(BigInt(n),d)).toLocaleString('en-US',{maximumFractionDigits:Math.min(d,8)});
const client=createPublicClient({chain:base,transport:http('/api/rpc',{retryCount:1,timeout:20000})});
const state={markets:[],selected:null,category:'all',favoritesOnly:false,buy:true,account:null,wallet:null,busy:false,quote:null,version:0,selection:0,generation:0,interval:'1h',pools:[],chartPool:null,marketTime:0,accountTime:0,balances:new Map(),tab:'balances',page:'trade',loadingAccount:false,portfolioLoaded:false};
function stored(key,fallback){try{const v=JSON.parse(localStorage.getItem(key));return Array.isArray(v)?v:fallback;}catch{return fallback;}}
const favorites=new Set(stored('stockline.base.favorites',[]));
function save(key,value){try{localStorage.setItem(key,JSON.stringify(value));}catch{status('Browser storage is unavailable; history and favorites will not persist.');}}
document.querySelector('#app').innerHTML=template;
const chart=createChart($('chart'),$('chart-tooltip'),usd);
function status(text){$('status').textContent=text;}
function report(e){const text=describeError(e);$('error-message').textContent=text;$('error-banner').hidden=false;status(text);}
function connection(text,ok=false){$('connection').textContent=text;$('connection').classList.toggle('green',ok);}
function invalidate(){state.quote=null;state.version++;$('submit').hidden=true;$('quote-expiry').textContent='';$('route-preview').hidden=true;}
function resetQuote(){invalidate();for(const id of ['output','minimum','gas-preview','allowance'])$(id).textContent='—';$('execution').textContent='Review to discover';}
async function json(url,options={}){const r=await fetch(url,{...options,signal:options.signal||AbortSignal.timeout(45000)});let d;try{d=await r.json();}catch{throw new Error('Server response was invalid. Check the API deployment.');}if(!r.ok||d.error)throw new Error(d.error||`Request failed (${r.status})`);return d;}
function mobile(view){document.querySelector('main').dataset.mobileView=view;document.querySelectorAll('[data-mobile]').forEach(b=>b.classList.toggle('active',b.dataset.mobile===view));}
function page(next){state.page=next;document.querySelector('main').dataset.page=next;document.querySelectorAll('[data-page]').forEach(b=>b.classList.toggle('active',b.dataset.page===next));$('liquidity-panel').hidden=next!=='liquidity';if(next==='portfolio'){state.tab='portfolio';setTab('portfolio');mobile('account');}else if(next==='liquidity'){renderPools();mobile('chart');}else mobile('chart');}

function list(){
  const query=$('search').value.toLowerCase();
  const visible=state.markets.filter(m=>(state.category==='all'||state.category===m.category)&&(!state.favoritesOnly||favorites.has(m.contract_address.toLowerCase()))&&(m.symbol+' '+m.name).toLowerCase().includes(query));
  $('count').textContent=state.markets.length;
  $('markets').innerHTML=visible.map(m=>`<div class="market-row ${m===state.selected?'selected':''}"><button class="star ${favorites.has(m.contract_address.toLowerCase())?'saved':''}" data-star="${esc(m.contract_address)}" aria-label="Favorite ${esc(m.symbol)}" aria-pressed="${favorites.has(m.contract_address.toLowerCase())}">★</button><button class="market" data-market="${esc(m.contract_address)}"><span><b>${esc(m.symbol)}</b><small>${esc(m.category==='stock'?m.name:'Crypto · '+m.name)}</small></span><span><b>${usd(m.marketPrice)}</b><small class="${m.change==null?'':m.change>=0?'green':'red'}">${m.change!=null?m.change.toFixed(2)+'%':m.category==='stock'?'Stock token':'Base asset'}</small></span></button></div>`).join('')||'<p class="empty">No matching markets.</p>';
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
    state.markets=[...stocks.filter(t=>!t.paused_features?.includes(0)).map(t=>({...t,category:'stock'})),...CRYPTO];
    const rank=m=>({NVDAc:0,AAPLc:1,TSLAc:2,COINc:3,WETH:4,cbBTC:5,AERO:6})[m.symbol]??100;
    state.markets.sort((a,b)=>rank(a)-rank(b)||a.symbol.localeCompare(b.symbol));list();
    await select(state.markets.find(m=>m.contract_address===remember)||state.markets[0]);
    if(results[0].status==='rejected')report(new Error('Stock registry unavailable. Crypto markets remain available; retry to reload stocks.'));else $('error-banner').hidden=true;
  }catch(e){connection('Connection error');report(e);}
}

function updateTicker(){
  const m=state.selected;if(!m)return;
  $('symbol').textContent=m.symbol+' / USDC';$('price').textContent=usd(m.marketPrice);$('change').textContent=m.change==null?'—':m.change.toFixed(2)+'%';$('change').className=m.change>=0?'green':'red';$('volume').textContent=usd(m.volume);
  $('asset-type').textContent=m.category==='stock'?'Coinbase-issued tokenized stock':'Base crypto asset';
  const nav=navState(m);$('nav-info').textContent=m.category==='stock'?(m.nav_price!=null?`Reference NAV ${usd(m.nav_price)} · ${nav.timestamp?new Date(nav.timestamp).toLocaleString():'timestamp unavailable'}${nav.fresh?'':' · may be stale'}. Raw tokens may differ from share equivalents.`:'No NAV/reference value provided by the issuer registry. Raw token quantities are used for settlement.'):'Trades settle as ERC-20 tokens on Base. USDC is the quote asset.';
  $('asset-link').href='https://basescan.org/token/'+m.contract_address;
  $('reference-time').textContent=state.marketTime?`Pool data retrieved ${new Date(state.marketTime).toLocaleTimeString()}`:'No pool market data. A quote can still check routing.';
}

async function select(m){
  if(!m||state.busy)return;state.selected=m;const selection=++state.selection;state.pools=[];state.chartPool=null;state.marketTime=0;resetQuote();list();updateTicker();updateSide();chart.render([]);$('chart-empty').hidden=false;$('chart-empty').textContent='Loading pool market data…';$('trades').textContent='Fetching confirmed pool swaps…';$('routes').textContent='Discovering liquidity…';$('pool-count').textContent='Checking';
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
  const html=state.pools.slice(0,5).map(p=>`<article class="pool-card"><div><b>${esc(p.dex)}</b><span>${esc(p.base.symbol)} / ${esc(p.quote.symbol)}</span></div><div><small>Reported pool liquidity</small><strong>${usd(p.liquidity)}</strong></div><a href="https://dexscreener.com/base/${esc(p.address)}" target="_blank" rel="noreferrer">Inspect pool ↗</a></article>`).join('');
  $('routes').innerHTML=html||'<p>No pools discovered by the market-data provider. Auto routing may find other liquidity; review a quote to check.</p>';
  $('liquidity-pools').innerHTML=html||'<p class="empty">No pool listings available for this asset.</p>';
}

async function loadCandles(selection=state.selection,quiet=false){
  const m=state.selected,pool=state.chartPool,interval=state.interval;
  if(!pool){$('chart-empty').hidden=false;$('chart-empty').textContent='No chart-supported pool found. Market data and execution coverage can differ.';return;}
  if(!quiet){$('chart-empty').hidden=false;$('chart-empty').textContent='Loading actual pool candles…';}
  try{const d=await json('/api/candles?'+new URLSearchParams({pool,token:m.contract_address,interval}));if(selection!==state.selection||interval!==state.interval)return;chart.render(d.candles);state.chartTime=Date.now();$('chart-empty').hidden=d.candles.length>0;$('chart-empty').textContent='No pool candles available for this interval.';}catch(e){if(selection!==state.selection||interval!==state.interval||quiet)return;$('chart-empty').hidden=false;$('chart-empty').textContent='Historical pool data unavailable. Live quote execution is independent.';}
}
async function loadTrades(selection=state.selection){
  const m=state.selected,pool=state.chartPool;if(!pool){$('trades').textContent='No trade-feed-supported pool found.';return;}
  try{const d=await json('/api/trades?'+new URLSearchParams({pool,token:m.contract_address}));if(selection!==state.selection)return;$('trades').innerHTML=d.trades.map(t=>`<a class="trade-row" href="https://basescan.org/tx/${esc(t.hash)}" target="_blank" rel="noreferrer"><span class="${t.side==='buy'?'green':'red'}">${usd(t.price)}<small>${esc(t.size)} ${esc(m.symbol)}</small></span><time>${esc(new Date(t.time).toLocaleTimeString())}</time></a>`).join('')||'No recent pool swaps returned.';}catch(e){if(selection===state.selection)$('trades').textContent='Recent pool trades unavailable. Confirmed app swaps appear in History.';}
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
function tokensForBalance(){const m=state.selected;return [{contract_address:USDC,symbol:'USDC',name:'USD Coin',decimals:6,category:'stable'},...(state.tab==='portfolio'?state.markets:m?[m]:[])];}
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
  $('account-summary').innerHTML='';if(!state.account){$('positions').textContent='Connect your wallet to see Base balances.';return;}
  if(state.tab==='history'){
    const rows=stored('stockline.base.swaps',[]).filter(h=>h.account?.toLowerCase()===state.account.toLowerCase());
    $('positions').innerHTML='<p class="muted">Confirmed Stockline swaps in this browser. External trades and cost basis are not indexed.</p>'+rows.map(h=>`<article class="history-row"><div><b>${esc(h.sell)} → ${esc(h.buy)}</b><small>${esc(new Date(h.time).toLocaleString())}</small></div><div>${esc(h.received||'Confirmed')}<small><a href="https://basescan.org/tx/${esc(h.hash)}" target="_blank" rel="noreferrer">Receipt ↗</a></small></div></article>`).join('');return;
  }
  const balances=[...state.balances.values()].filter(t=>state.tab==='portfolio'||[USDC,state.selected?.contract_address.toLowerCase()].includes(t.contract_address.toLowerCase()));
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
  const token=state.buy?{symbol:'USDC',contract_address:USDC}:state.selected;
  $('size-label').textContent=state.buy?'Spend (USDC)':`Sell (${state.selected?.symbol||'tokens'})`;$('input-token').textContent=token?.symbol||'—';
  const b=token?state.balances.get(token.contract_address.toLowerCase()):null;
  $('balance-label').textContent=!state.account?'Connect to see balance':b?.raw!=null?'Available: '+qty(b.raw,b.decimals):'Balance unavailable';
}

async function review(){
  resetQuote();if(!state.account)await connect();if(!state.selected)throw new Error('Select a market.');await ensureBase();
  const selected=state.selected,account=state.account,version=state.version,buy=state.buy;
  const sellToken=buy?{contract_address:USDC,symbol:'USDC',decimals:6}:selected,buyToken=buy?selected:{contract_address:USDC,symbol:'USDC',decimals:6};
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
  $('gas-preview').textContent=q.gasUsd?usd(q.gasUsd)+(needsApproval?' + approval gas':''):(q.gasEstimate?qty((BigInt(q.gasEstimate)+100000n)*gasPrice,18)+' ETH*':'Wallet estimate');
  $('allowance').textContent=needsApproval?'Exact amount required':'Already sufficient';
  $('route-preview').textContent=sellToken.symbol+' → '+q.sources.join(' + ')+' → '+buyToken.symbol;$('route-preview').hidden=false;$('submit').textContent=needsApproval?'Approve exact amount':'Sign swap in wallet';$('submit').hidden=false;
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

$('connect').onclick=()=>run(connect);$('review').onclick=()=>run(review);$('submit').onclick=()=>run(submit);$('refresh').onclick=load;$('retry').onclick=load;$('account-refresh').onclick=()=>run(refreshAccount);$('dismiss-error').onclick=()=>{$('error-banner').hidden=true;};$('search').oninput=list;
for(const id of ['size','slippage','route-provider'])$(id).oninput=resetQuote;
for(const id of ['buy','sell'])$(id).onclick=()=>{state.buy=id==='buy';resetQuote();updateSide();};
$('max').onclick=()=>{const token=state.buy?USDC:state.selected?.contract_address.toLowerCase(),balance=state.balances.get(token);if(balance?.raw!=null){$('size').value=formatUnits(balance.raw,balance.decimals);resetQuote();}else status('Connect your wallet and refresh balances first.');};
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
