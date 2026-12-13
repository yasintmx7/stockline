import {initBridge} from './bridge.js';
import {LIFI_ROUTER} from '../lib/lifi-validation.js';
import {createWalletClient,createPublicClient,custom,http,formatUnits,erc20Abi,parseEventLogs,isAddress} from 'viem';
import {base} from 'viem/chains';
import {NATIVE_TOKEN,USDC,CRYPTO,SOURCES,CLASSIC,KYBER_ROUTER} from '../lib/contracts.js';
import {validateSwap} from '../lib/swap-validation.js';
import {strictUnits,describeError,navState} from './spot-utils.js';
import {createChart} from './chart.js';
import {usSession} from './session.js';
import {template,walletIcon} from './view.js';
import {homePage,docsPage,bindSite} from './site.js';
import {initWalletUI} from './wallet-ui.js';

// Base ERC-8021 attribution for bc_ct7o8qat; copied encoding, no new dependency.
const BUILDER_DATA_SUFFIX='0x62635f6374376f387161740b0080218021802180218021802180218021';
const attributedData=data=>data+BUILDER_DATA_SUFFIX.slice(2);
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const usd=n=>n!=null&&Number.isFinite(Number(n))?Number(n).toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:4}):'—';
const qty=(n,d)=>Number(formatUnits(BigInt(n),d)).toLocaleString('en-US',{maximumFractionDigits:Math.min(d,8)});
const client=createPublicClient({chain:base,transport:http('/api/rpc',{retryCount:1,timeout:20000})});
const nativeToken={contract_address:NATIVE_TOKEN,symbol:'ETH',name:'Native Ether',decimals:18,category:'crypto'};
const isNative=t=>t?.contract_address?.toLowerCase()===NATIVE_TOKEN;
const usdToken={contract_address:USDC,symbol:'USDC',name:'USD Coin',decimals:6,category:'crypto'};
const state={payToken:usdToken,receiveToken:null,customPair:false,markets:[],selected:null,category:'all',favoritesOnly:false,buy:true,account:null,wallet:null,busy:false,quote:null,version:0,selection:0,generation:0,interval:'1h',pools:[],chartPool:null,marketTime:0,accountTime:0,balances:new Map(),tab:'balances',page:'trade',loadingAccount:false,portfolioLoaded:false};
function stored(key,fallback){try{const v=JSON.parse(localStorage.getItem(key));return Array.isArray(v)?v:fallback;}catch{return fallback;}}
const favorites=new Set(stored('stockline.base.favorites',[]));
function save(key,value){try{localStorage.setItem(key,JSON.stringify(value));}catch{status('Browser storage is unavailable; history and favorites will not persist.');}}
document.querySelector('#app').innerHTML=template;
const bridge=initBridge({$,state,usdToken,nativeToken,resetQuote,updateSide,stored,save,json,esc});
const chart=createChart($('chart'),$('chart-tooltip'),n=>String.fromCharCode(36)+number(n,6));
function status(text){$('status').textContent=text;}
function report(e){const text=describeError(e);$('error-message').textContent=text;$('error-banner').hidden=false;status(text);}
function connection(text,ok=false){$('connection').textContent=text;$('connection').closest('.aside-note').classList.toggle('is-live',ok);}
let previewTimer,previewController;
function cancelPreview(){clearTimeout(previewTimer);previewController?.abort();previewController=null;}
function invalidate(){$('quote-metrics').hidden=true;cancelPreview();state.previewAt=0;$('output').setAttribute('aria-busy','false');state.quote=null;state.version++;$('submit').hidden=true;$('quote-expiry').textContent='';$('route-preview').hidden=true;$('route-comparison').hidden=true;}
function resetQuote(auto=true){invalidate();$('output').textContent='—';$('output').setAttribute('aria-busy','false');$('minimum').textContent='—';$('gas-preview').textContent='Quoted on review';$('allowance').textContent='Checked on review';$('execution').textContent=$('route-provider').selectedOptions[0]?.textContent||'Auto routing';$('receive-label').textContent='You receive';if(auto)schedulePreview();}
function compactUnits(raw,decimals){const full=formatUnits(BigInt(raw),decimals),[whole,fraction='']=full.split('.');const leading=fraction.search(/[1-9]/);const places=whole==='0'&&leading>=8?leading+4:8;const tail=fraction.slice(0,places).replace(/0+$/,'');return whole+(tail?'.'+tail:'');}
function number(n,digits=4){return Number.isFinite(Number(n))?Number(n).toLocaleString('en-US',Number(n)!==0&&Math.abs(Number(n))<.01?{maximumSignificantDigits:6}:{maximumFractionDigits:digits}):'—';}
async function json(url,options={}){const r=await fetch(url,{...options,signal:options.signal||AbortSignal.timeout(45000)});let d;try{d=await r.json();}catch{throw new Error('Server response was invalid. Check the API deployment.');}if(!r.ok||d.error)throw new Error(d.error||`Request failed (${r.status})`);return d;}
function mobile(view,preserve=false){
  if(view!=='chart'&&document.querySelector('.trade-content').classList.contains('chart-expanded'))setExpanded(false);
  if(!preserve){state.page=view==='liquidity'?'liquidity':view==='account'?'portfolio':'trade';document.querySelector('main').dataset.page=state.page;$('liquidity-panel').hidden=state.page!=='liquidity';document.querySelectorAll('header [data-page]').forEach(b=>b.classList.toggle('active',b.dataset.page===state.page));}
  document.querySelector('main').dataset.mobileView=view;document.querySelectorAll('[data-mobile]').forEach(b=>{const active=b.dataset.mobile===view;b.classList.toggle('active',active);if(active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});if(matchMedia('(max-width:760px)').matches)window.scrollTo({top:0,behavior:'auto'});
}
function page(next){state.page=next;document.querySelector('main').dataset.page=next;document.querySelectorAll('header [data-page]').forEach(b=>b.classList.toggle('active',b.dataset.page===next));$('liquidity-panel').hidden=next!=='liquidity';if(next==='portfolio'){setTab('portfolio');mobile('account',true);}else if(next==='liquidity'){renderPools();mobile('liquidity',true);}else mobile('chart',true);}


let batchPricing=false;
async function refreshMarketPrices(g=state.generation){
 if(batchPricing||!state.markets.length||document.hidden||!navigator.onLine)return;
 batchPricing=true;try{
 const addresses=[...new Set(state.markets.map(m=>m.contract_address?.toLowerCase()).filter(a=>a&&isAddress(a)))];
 const groups=[];for(let i=0;i<addresses.length;i+=30)groups.push(addresses.slice(i,i+30));
 for(let i=0;i<groups.length;i+=3){if(g!==state.generation)return;
 const results=await Promise.allSettled(groups.slice(i,i+3).map(tokens=>json('/api/prices?'+new URLSearchParams({tokens:tokens.join(',')}))));
 if(g!==state.generation)return;
 for(const result of results){if(result.status!=='fulfilled')continue;const {prices,retrieved}=result.value;for(const m of state.markets){const row=prices?.[m.contract_address.toLowerCase()];if(!row||m===state.selected&&state.marketTime>0)continue;m.marketPrice=row.price;m.change=row.change;m.volume=row.volume;m.listPriceAt=retrieved;}}
 list();if(i+3<groups.length)await new Promise(resolve=>setTimeout(resolve,350));}
 }finally{batchPricing=false;}
}
function assetMark(m){const symbol=String(m?.symbol||'?');const label=(m?.category==='stock'?symbol.replace(/c$/,''):symbol).replace(/[^a-z0-9]/gi,'').slice(0,4).toUpperCase()||'?';const tone=m?.category==='stock'?'stock':m?.symbol==='USDC'?'cash':'crypto';return '<span class="asset-mark '+tone+'" aria-hidden="true">'+esc(label)+'</span>';}
function list(){
  const query=$('search').value.toLowerCase();
  const visible=state.markets.filter(m=>(state.category==='all'||state.category===m.category)&&(!state.favoritesOnly||favorites.has(m.contract_address.toLowerCase()))&&(m.symbol+' '+m.name).toLowerCase().includes(query));
  const order=$('market-sort').value;const numeric=(a,b,key,asc=false)=>{const val=x=>x[key]!=null&&Number.isFinite(Number(x[key]))?Number(x[key]):null;const x=val(a),y=val(b);return x===null?(y===null?0:1):y===null?-1:asc?x-y:y-x;};if(order==='name')visible.sort((a,b)=>a.symbol.localeCompare(b.symbol));else if(order!=='default'){const key=order==='price'?'marketPrice':order==='volume'?'volume':'change';visible.sort((a,b)=>numeric(a,b,key,order==='losers')||a.symbol.localeCompare(b.symbol));}$('count').textContent=visible.length+' / '+state.markets.length;
  $('markets').innerHTML=visible.map(m=>`<div class="market-row ${m===state.selected?'selected':''}"><button class="market" data-market="${esc(m.contract_address)}" title="${esc(m.symbol+' · '+m.name)}">${assetMark(m)}<span class="market-name"><b>${esc(m.symbol)}</b><small>${esc(m.name)}</small></span><span class="market-values"><b>${usd(m.marketPrice)}</b><small class="${m.change==null?'':m.change>=0?'green':'red'}">${m.change!=null?(m.change>0?'+':'')+m.change.toFixed(2)+'%':'—'}</small></span></button><button class="star ${favorites.has(m.contract_address.toLowerCase())?'saved':''}" data-star="${esc(m.contract_address)}" aria-label="Favorite ${esc(m.symbol)}" aria-pressed="${favorites.has(m.contract_address.toLowerCase())}">★</button></div>`).join('')||'<p class="empty">No matching markets.<br>Try another name or filter.</p>';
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
    state.markets.sort((a,b)=>rank(a)-rank(b)||a.symbol.localeCompare(b.symbol));list();void refreshMarketPrices(g);
    await select(state.markets.find(m=>m.contract_address===remember)||state.markets[0]);
    if(results[0].status==='rejected')report(new Error('Stock registry unavailable. Crypto markets remain available; retry to reload stocks.'));else $('error-banner').hidden=true;
  }catch(e){connection('Connection error');if(!state.markets.length)$('markets').innerHTML='<p class="empty">Markets unavailable. Use Retry to reconnect.</p>';report(e);}
}

function updateTicker(){
  const m=state.selected;if(!m)return;
  $('symbol').textContent=m.symbol+' / USDC';$('price').textContent=usd(m.marketPrice);$('change').textContent=m.change==null?'—':m.change.toFixed(2)+'%';$('change').className=m.change==null?'':m.change>=0?'green':'red';$('volume').textContent=usd(m.volume);
  $('asset-name').textContent=m.name;$('ticker-mark').innerHTML=assetMark(m);
  $('asset-type').textContent=m.category==='stock'?'Coinbase-issued tokenized stock':'Base crypto asset';
  const nav=navState(m);$('ticket-market').textContent=m.symbol+' · '+m.name;$('stock-reference').hidden=m.category!=='stock';$('stock-nav').textContent=usd(m.nav_price);$('stock-nav-fresh').textContent=m.nav_price==null?'Unavailable':nav.fresh?'Fresh':'May be stale';$('stock-nav-note').textContent=(nav.timestamp?'Reference timestamp: '+new Date(nav.timestamp).toLocaleString()+'. ':'')+'Raw token quantities may differ from share equivalents. Reference NAV is not an execution price.';$('nav-info').textContent=m.category==='stock'?(m.nav_price!=null?`Reference NAV ${usd(m.nav_price)} · ${nav.timestamp?new Date(nav.timestamp).toLocaleString():'timestamp unavailable'}${nav.fresh?'':' · may be stale'}. Raw tokens may differ from share equivalents.`:'No NAV/reference value provided by the issuer registry. Raw token quantities are used for settlement.'):'Trades settle as ERC-20 tokens on Base. USDC is the quote asset.';
  $('asset-link').href='https://basescan.org/token/'+m.contract_address;
  $('reference-time').textContent=state.marketTime?`Pool data retrieved ${new Date(state.marketTime).toLocaleTimeString()}`:'No pool market data. A quote can still check routing.';
  const pool=state.pools.find(p=>p.address===state.chartPool);$('chart-source').title='TradingView Lightweight Charts. Historical candles: GeckoTerminal. Current candle includes sampled pool reference prices every 10 seconds; volume updates with the historical feed.';$('chart-source').textContent=state.observedOnly?'Live observed pool prices · 10s samples · history unavailable':pool?`${pool.dex} · ${pool.base.symbol}/${pool.quote.symbol} · USD`:'Actual pool trades · USD';
}

async function select(m){
  if(!m||state.busy)return;state.selected=m;if(!state.customPair){state.payToken=state.buy?usdToken:m;state.receiveToken=state.buy?m:usdToken;if(state.payToken.contract_address.toLowerCase()===state.receiveToken.contract_address.toLowerCase())state.receiveToken=CRYPTO.find(t=>t.symbol==='WETH');}const selection=++state.selection;state.pools=[];state.chartPool=null;state.chartTime=0;state.observedOnly=false;state.marketTime=0;resetQuote();list();updateTicker();updateSide();state.chartRequest=(state.chartRequest||0)+1;chart.render([]);for(const id of ['ohlc-open','ohlc-high','ohlc-low','ohlc-close'])$(id).textContent='—';$('chart-empty').hidden=false;$('chart-empty').textContent='Loading price history…';$('trades').textContent='Loading confirmed trades…';$('routes').textContent='Finding available pools…';$('pool-count').textContent='Loading';
  try{
    const market=await json('/api/market?token='+m.contract_address);if(selection!==state.selection)return;
    state.pools=market.pools;state.marketTime=market.retrieved;
    if(market.pools[0]){const p=market.pools[0];m.marketPrice=p.priceUsd!=null?Number(p.priceUsd):null;m.change=p.change??null;m.volume=p.volume;}
    state.chartPool=market.pools[0]?.address||null;renderChartPools();
    renderPools();updateTicker();list();connection('Base connected',true);
    await loadCandles(selection);if(selection===state.selection)await loadTrades(selection);
  }catch(e){if(selection!==state.selection)return;$('routes').textContent='Market data unavailable. Executable routing can still be checked when reviewing a swap.';$('chart-empty').textContent='Pool market data unavailable. No price history is invented.';$('trades').textContent=describeError(e);connection('Market data delayed');}
  if(selection===state.selection)await refreshAccount();
}

function renderPools(){
  $('pool-count').textContent=state.pools.length+' discovered';
  const names={aero:'Aerodrome',aerodrome:'Aerodrome',uniswap:'Uniswap'};
  const html=state.pools.slice(0,5).map(p=>`<a class="pool-card" href="https://dexscreener.com/base/${esc(p.address)}" target="_blank" rel="noreferrer" aria-label="Inspect ${esc(p.dex)} ${esc(p.base.symbol)} / ${esc(p.quote.symbol)} pool"><div><b>${esc(names[p.dex]||p.dex)}</b><span>${esc(p.base.symbol)} / ${esc(p.quote.symbol)}</span></div><strong>${usd(p.liquidity)}</strong></a>`).join('');
  $('routes').innerHTML=html||'<p>No pools discovered by the market-data provider. Auto routing may find other liquidity; review a quote to check.</p>';
  $('liquidity-pools').innerHTML=html||'<p class="empty">No pool listings available for this asset.</p>';
}

function updateLiveChart(price){
  const last=chart.livePrice(price,state.marketTime,state.interval);if(!last)return;
  for(const [id,key] of [['ohlc-open','o'],['ohlc-high','h'],['ohlc-low','l'],['ohlc-close','c']])$(id).textContent=number(last[key]);
}
function renderChartPools(){
  $('chart-pool').innerHTML=state.pools.slice(0,12).map(p=>'<option value="'+esc(p.address)+'">'+esc(p.dex+' · '+p.base.symbol+'/'+p.quote.symbol+' · '+usd(p.liquidity))+'</option>').join('');
  $('chart-pool').value=state.chartPool||'';
}
async function loadCandles(selection=state.selection,quiet=false,onlySelected=false){
  state.chartAttempt=Date.now();const m=state.selected,interval=state.interval,request=state.chartRequest=(state.chartRequest||0)+1;
  const historyKey=m.contract_address.toLowerCase()+':'+String(state.chartPool).toLowerCase()+':'+interval;
  const saved=stored('stockline.base.chart-history',[]).find(h=>h.key===historyKey&&Date.now()-h.at<86400000);
  if(!state.chartTime&&saved?.candles?.length){chart.render(saved.candles,historyKey);state.chartTime=saved.at;}
  const current=()=>selection===state.selection&&interval===state.interval&&request===state.chartRequest;
  const pools=[state.chartPool,...(quiet||onlySelected?[]:state.pools.slice(0,3).map(p=>p.address))].filter((p,i,a)=>p&&a.indexOf(p)===i);
  if(!pools.length){$('chart-empty').hidden=false;$('chart-empty').textContent='No liquidity pool has been discovered for this token yet.';return;}
  if(!quiet){$('chart-empty').hidden=Boolean(state.chartTime);$('chart-empty').textContent='Loading pool candles…';}
  let failure;
  for(const pool of pools){
    try{
      const d=await json('/api/candles?'+new URLSearchParams({pool,token:m.contract_address,interval}));if(!current())return;
      if(!d.candles?.length){failure=new Error('No recorded candles in this pool.');continue;}
      state.chartPool=pool;state.observedOnly=false;state.chartTime=Date.now();
      try{localStorage.setItem('stockline.base.chart-history',JSON.stringify([{key:m.contract_address.toLowerCase()+':'+pool.toLowerCase()+':'+interval,at:Date.now(),candles:d.candles},...stored('stockline.base.chart-history',[]).filter(h=>h.key!==historyKey)].slice(0,12)));}catch{}
      $('chart-pool').value=pool;
      chart.render(d.candles,m.contract_address+':'+pool+':'+interval);const reference=state.pools.find(p=>p.address===pool);
      const last=d.candles.at(-1);for(const [id,key] of [['ohlc-open','o'],['ohlc-high','h'],['ohlc-low','l'],['ohlc-close','c']])$(id).textContent=number(last[key]);
      if(state.liveChart!==false)updateLiveChart(Number(reference?.priceUsd));$('chart-empty').hidden=true;updateTicker();return;
    }catch(e){if(!current())return;failure=e;if(/429|busy|rate limit/i.test(e.message))break;}
  }
  if(!current())return;
  if(state.chartTime){$('chart-source').textContent='Pool candles · update delayed · '+new Date(state.chartTime).toLocaleTimeString();return;}
  for(const id of ['ohlc-open','ohlc-high','ohlc-low','ohlc-close'])$(id).textContent='—';
  const reference=state.pools.find(p=>p.address===state.chartPool),price=Number(reference?.priceUsd);
  if(state.liveChart!==false&&Number.isFinite(price)&&price>0){
    const alreadyObserved=state.observedOnly;state.observedOnly=true;const step={'5m':300000,'15m':900000,'1h':3600000,'4h':14400000,'1d':86400000}[interval];
    if(!alreadyObserved)chart.render([{t:Math.floor(state.marketTime/step)*step,o:price,h:price,l:price,c:price,v:0,observed:true}],historyKey);updateLiveChart(price);$('chart-empty').hidden=true;updateTicker();return;
  }
  $('chart-empty').hidden=false;$('chart-empty').textContent=/429|busy|rate limit/i.test(failure?.message||'')?'Price history provider is rate limited. Retrying automatically; use Retry chart to check again.':'No candle history returned for these pools. Choose another pool or retry.';$('chart-source').textContent='TradingView · historical data temporarily unavailable';
}

async function loadTrades(selection=state.selection){
  const m=state.selected,pool=state.chartPool;if(!pool){$('trades').textContent='No trade-feed-supported pool found.';return;}
  try{const d=await json('/api/trades?'+new URLSearchParams({pool,token:m.contract_address}));if(selection!==state.selection)return;$('trades').innerHTML=d.trades.map(t=>`<a class="trade-row" href="https://basescan.org/tx/${esc(t.hash)}" target="_blank" rel="noreferrer" title="${esc(t.side+' '+t.size+' '+m.symbol)}"><span class="${t.side==='buy'?'green':'red'}">${number(t.price,4)}</span><span>${number(t.size,4)}</span><time>${esc(new Date(t.time).toLocaleTimeString([],{hour12:false}))}</time></a>`).join('')||'No recent trades in this pool.';}catch(e){if(selection===state.selection)$('trades').textContent='Recent trades are temporarily unavailable.';}
}

const activeProvider=()=>state.provider||window.ethereum;
const boundProviders=new WeakSet();
function bindProvider(provider){if(boundProviders.has(provider))return;boundProviders.add(provider);provider.on?.('accountsChanged',()=>{if(activeProvider()!==provider)return;invalidate();state.account=null;state.eth=null;state.balances.clear();state.portfolioLoaded=false;state.accountTime=0;$('connect').textContent='Connect wallet';updateSide();renderAccount();walletUi.render();status('Wallet account changed. Reconnect before trading.');});provider.on?.('chainChanged',()=>{if(activeProvider()!==provider)return;invalidate();status('Wallet network changed. Review again on Base.');walletUi.render();});}
async function connect(provider=activeProvider()){
  if(!provider)throw new Error('Open Stockline in an EVM wallet browser or install MetaMask / Coinbase Wallet.');
  state.provider=provider;bindProvider(provider);const [account]=await provider.request({method:'eth_requestAccounts'});if(!account)throw new Error('No wallet account returned.');
  invalidate();state.account=account;state.eth=null;state.balances.clear();state.portfolioLoaded=false;$('connect').textContent=account.slice(0,6)+'…'+account.slice(-4);renderAccount();walletUi.render();status('Wallet connected. Review your order for a fresh quote.');await refreshAccount();
}
async function assertWallet(expected=state.account){const [current]=await activeProvider().request({method:'eth_accounts'});if(!expected||current?.toLowerCase()!==expected.toLowerCase())throw new Error('Wallet account changed. Reconnect and review again.');}
async function ensureBase(){
  await assertWallet();
  const chainId=await activeProvider().request({method:'eth_chainId'});
  if(Number(chainId)!==8453){try{await activeProvider().request({method:'wallet_switchEthereumChain',params:[{chainId:'0x2105'}]});}catch(e){if(e.code!==4902)throw e;await activeProvider().request({method:'wallet_addEthereumChain',params:[{chainId:'0x2105',chainName:'Base',nativeCurrency:{name:'Ether',symbol:'ETH',decimals:18},rpcUrls:['https://mainnet.base.org'],blockExplorerUrls:['https://basescan.org']}]});}}
  if(Number(await activeProvider().request({method:'eth_chainId'}))!==8453)throw new Error('Switch your wallet to Base mainnet.');
  state.wallet=createWalletClient({account:state.account,chain:base,transport:custom(activeProvider()),dataSuffix:BUILDER_DATA_SUFFIX});
}
function tokensForBalance(){const m=state.selected;return [{contract_address:USDC,symbol:'USDC',name:'USD Coin',decimals:6,category:'stable'},...(state.tab==='portfolio'?state.markets:[m,state.payToken,state.receiveToken].filter(t=>t&&!isNative(t)))].filter((t,i,a)=>a.findIndex(v=>v.contract_address.toLowerCase()===t.contract_address.toLowerCase())===i);}
// Explorer discovery is opt-in; discovered tokens are read-only until manually imported.
async function discoverPortfolio(account){
  const known=new Set(tokensForBalance().map(t=>t.contract_address.toLowerCase()));
  const found=new Map();let cursor=null;let complete=false;
  for(let page=0;page<3;page++){
    const query=new URLSearchParams({type:'ERC-20'});
    if(cursor)for(const key of ['items_count','value','id'])if(typeof cursor[key]==='string'||typeof cursor[key]==='number')query.set(key,String(cursor[key]));
    const data=await json('https://base.blockscout.com/api/v2/addresses/'+encodeURIComponent(account)+'/tokens?'+query,{signal:AbortSignal.timeout(10000)});
    if(!Array.isArray(data.items))throw Error('Invalid explorer response');
    for(const row of data.items){
      const t=row.token,a=t?.address_hash;
      if(t?.type!=='ERC-20'||typeof a!=='string'||!isAddress(a)||known.has(a.toLowerCase())||found.has(a.toLowerCase()))continue;
      const decimals=Number(t.decimals);
      if(t.decimals==null||!Number.isInteger(decimals)||decimals<0||decimals>36)continue;
      found.set(a.toLowerCase(),{contract_address:a.toLowerCase(),symbol:String(t.symbol||'Unknown').slice(0,32),name:String(t.name||'Unlisted token').slice(0,100),decimals,discovered:true,category:'crypto'});
      if(found.size>=80)break;
    }
    cursor=data.next_page_params;if(!cursor){complete=true;break;}if(found.size>=80)break;
  }
  const tokens=[...found.values()];
  const verified=[];
  for(let i=0;i<tokens.length;i+=20){
    const group=tokens.slice(i,i+20);
    const reads=await client.multicall({contracts:group.flatMap(t=>['balanceOf','decimals'].map(functionName=>({address:t.contract_address,abi:erc20Abi,functionName,args:functionName==='balanceOf'?[account]:[]}))),allowFailure:true,batchSize:4096});
    group.forEach((t,j)=>{const b=reads[j*2],d=reads[j*2+1];if(b?.status==='success'&&d?.status==='success'&&typeof b.result==='bigint'&&b.result>0n&&Number(d.result)===t.decimals)verified.push({...t,raw:b.result});});
  }
  return {tokens:verified,complete};
}
async function refreshAccount(){
  if(!state.account){renderAccount();updateSide();return;}
  if(state.loadingAccount){state.refreshAccountPending=true;return;}state.loadingAccount=true;const account=state.account,selection=state.selection;
  try{
    const tokens=tokensForBalance();
    const [reads,native]=await Promise.allSettled([client.multicall({contracts:tokens.map(t=>({address:t.contract_address,abi:erc20Abi,functionName:'balanceOf',args:[account]})),allowFailure:true,batchSize:4096}),client.getBalance({address:account})]);const balances=reads.status==='fulfilled'?reads.value:tokens.map(()=>({status:'failure'}));const eth=native.status==='fulfilled'?native.value:null;
    if(account!==state.account)return;
    tokens.forEach((t,i)=>state.balances.set(t.contract_address.toLowerCase(),{...t,raw:balances[i]?.status==='success'?balances[i].result:null}));state.eth=eth;state.accountTime=Date.now();pickerBalanceTime=0;
    if(state.tab==='portfolio'&&state.discoveryAccount===account){
      try{const result=await discoverPortfolio(account);if(account!==state.account)return;for(const [key,t] of state.balances)if(t.discovered)state.balances.delete(key);for(const t of result.tokens)if(!state.balances.has(t.contract_address))state.balances.set(t.contract_address,t);state.discoveryStatus=result.complete?'Explorer scan finished; '+result.tokens.length+' additional holdings verified':'Partial explorer scan; '+result.tokens.length+' additional holdings verified';}
      catch{if(account!==state.account)return;for(const [key,t] of state.balances)if(t.discovered)state.balances.delete(key);state.discoveryStatus='Explorer discovery unavailable; listed balances only.';}
    }if(state.tab==='portfolio')state.portfolioLoaded=true;renderAccount();updateSide();
  }catch(e){if(account===state.account){state.accountTime=0;$('positions').textContent='Balance reads failed: '+describeError(e);}}
  finally{state.loadingAccount=false;if($('discover-assets'))$('discover-assets').disabled=false;walletUi.render();if(state.refreshAccountPending){state.refreshAccountPending=false;void refreshAccount();}}
}
let approvalScanId=0;
async function scanApprovals(){
  const account=state.account,id=++approvalScanId;
  if(!account||state.tab!=='approvals')return;
  const panel=$('approval-results');if(!panel)return;
  panel.textContent='Reading allowances on Base…';
  const selected=[usdToken,state.payToken,state.receiveToken,state.selected,...state.balances.values()].filter(t=>t&&!t.discovered&&isAddress(t.contract_address));
  const tokens=[...new Map(selected.map(t=>[t.contract_address.toLowerCase(),t])).values()].slice(0,40);
  const routers=[...new Map([{name:'KyberSwap',router:KYBER_ROUTER},{name:'LI.FI',router:LIFI_ROUTER},...SOURCES,CLASSIC].map(t=>[t.router.toLowerCase(),t])).values()];
  const pairs=tokens.flatMap(token=>routers.map(router=>({token,router})));
  let rows=[],failed=0;
  for(let i=0;i<pairs.length;i+=40){
    if(id!==approvalScanId||account!==state.account||state.tab!=='approvals'||!panel.isConnected)return;
    const group=pairs.slice(i,i+40);
    try{
      const reads=await client.multicall({contracts:group.map(({token,router})=>({address:token.contract_address,abi:erc20Abi,functionName:'allowance',args:[account,router.router]})),allowFailure:true,batchSize:4096});
      group.forEach((pair,j)=>{const r=reads[j];if(r?.status!=='success'||typeof r.result!=='bigint')failed++;else if(r.result>0n)rows.push({...pair,amount:r.result});});
    }catch{failed+=group.length;}
  }
  if(id!==approvalScanId||account!==state.account||state.tab!=='approvals'||!panel.isConnected)return;
  panel.innerHTML='<p class="account-scope">'+esc(tokens.length+' tokens · '+routers.length+' configured routers · '+failed+' unavailable reads')+'</p>'+ (rows.length?rows.map(({token,router,amount})=>'<article class="approval-row"><div><b>'+esc(token.symbol)+'</b><small>'+esc(router.name)+'</small><a href="https://basescan.org/address/'+esc(router.router)+'" target="_blank" rel="noopener noreferrer">'+esc(router.router.slice(0,8)+'…'+router.router.slice(-6))+'</a></div><div><b>'+esc(state.hideBalances?'••••••':amount===2n**256n-1n?'Unlimited':formatUnits(amount,token.decimals))+'</b><small>Allowance</small></div></article>').join(''):'<p class="account-disclaimer">'+(failed?'No positive allowances found in successful reads. Some checks failed.':'No positive allowances found in the scanned scope.')+'</p>');
}
function renderAccount(){
  $('account-summary').innerHTML='';$('asset-controls').hidden=!state.account||(state.tab==='history'||state.tab==='approvals');$('header-balance').hidden=!state.account;
  if(!state.account){$('positions').innerHTML='<div class="account-empty account-onboarding"><span class="empty-icon">'+walletIcon+'</span><div><strong>Connect your wallet</strong><p>View balances and confirmed swaps.</p></div><button data-connect>Connect wallet</button><a href="#/docs/wallet">Wallet help</a></div>';document.querySelector('[data-connect]').onclick=()=>walletUi.open();return;}
  const cash=state.balances.get(USDC),privateValue=text=>state.hideBalances?'••••••':text;
  $('header-balance').textContent=cash?.raw!=null?privateValue(qty(cash.raw,6))+' USDC':'Balances';
  if(state.tab==='approvals'){
    $('positions').innerHTML='<div class="approval-intro"><h3>Token approvals</h3><p>Inspect allowances for configured Stockline routers and up to 40 selected or previously loaded tokens. This is not a full wallet approval audit.</p><button class="asset-row-action" id="scan-approvals">Check approvals</button> <a href="https://revoke.cash/" target="_blank" rel="noopener noreferrer">Manage approvals on Revoke.cash</a></div><div id="approval-results" aria-live="polite"></div>';
    $('scan-approvals').onclick=()=>void scanApprovals();return;
  }
  if(state.tab==='history'){
    const rows=stored('stockline.base.swaps',[]).filter(h=>h.account?.toLowerCase()===state.account.toLowerCase());
    $('positions').innerHTML=rows.length?'<div class="history-toolbar"><span>Confirmed swaps in this browser</span><button id="export-history" '+(state.hideBalances?'disabled title="Show amounts before exporting"':'')+'>Export CSV ↓</button></div><div class="asset-table-heading"><span>Swap</span><span>Received / receipt</span></div>'+rows.map(h=>'<article class="history-row"><div><b>'+esc(h.sell)+' <span class="muted">→</span> '+esc(h.buy)+'</b><small>'+esc(new Date(h.time).toLocaleString())+'</small></div><div>'+esc(privateValue(h.received||'Confirmed'))+'<small><a href="https://basescan.org/tx/'+esc(h.hash)+'" target="_blank" rel="noreferrer">Confirmed · View receipt</a></small></div></article>').join(''):'<div class="account-empty history-empty"><span class="empty-icon" aria-hidden="true">—</span><div><strong>Your next move starts here.</strong><p>Confirmed Stockline swaps from this browser will appear here.</p></div><a href="#/trade">Explore markets →</a></div>';
    const exportButton=$('export-history');if(exportButton)exportButton.onclick=()=>{if(state.hideBalances)return;const cell=v=>{let s=String(v??'');if(/^[\s]*[=+@\-]/.test(s)||/^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};const csv=[['Time (UTC)','Sold token','Bought token','Received','Transaction hash'],...rows.map(h=>[Number.isFinite(new Date(h.time).getTime())?new Date(h.time).toISOString():'',h.sell,h.buy,h.received,h.hash])].map(row=>row.map(cell).join(',')).join('\r\n');const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='stockline-swaps.csv';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);};
    return;
  }
  const balances=[...state.balances.values()].filter(t=>state.tab==='portfolio'||[USDC,state.selected?.contract_address.toLowerCase(),state.payToken?.contract_address.toLowerCase(),state.receiveToken?.contract_address.toLowerCase()].includes(t.contract_address.toLowerCase()));
  let subtotal=0,priced=0,unpriced=0,unavailable=0;
  const assets=balances.map(b=>{
    const current=state.markets.find(m=>m.contract_address.toLowerCase()===b.contract_address.toLowerCase())||b,nav=navState(current),isUSDC=b.contract_address.toLowerCase()===USDC;
    const marketPrice=Number(current.marketPrice),priceTime=current===state.selected?state.marketTime:Number(current.listPriceAt),poolFresh=Number.isFinite(marketPrice)&&marketPrice>0&&Number.isFinite(priceTime)&&priceTime>0&&Date.now()>=priceTime&&Date.now()-priceTime<120000;const price=isUSDC?1:poolFresh?marketPrice:nav.fresh&&Number(current.nav_price)>0?Number(current.nav_price):null;
    const value=b.raw!=null&&price!=null?Number(formatUnits(b.raw,b.decimals))*price:null;
    if(b.raw==null)unavailable++;else if(b.raw>0n){if(value!=null&&Number.isFinite(value)){subtotal+=value;priced++;}else unpriced++;}
    return {...b,value:Number.isFinite(value)?value:null,isUSDC,current,priceSource:isUSDC?'USDC nominal value':poolFresh?'Recent pool price':price!=null?'Issuer reference NAV':'No fresh price'};
  });
  $('account-summary').innerHTML='<div class="summary-card summary-value"><small>Priced asset subtotal </small><b>'+privateValue(priced||!unpriced&&!unavailable?usd(subtotal):'—')+'</b><p>'+priced+' priced · '+unpriced+' unpriced · '+unavailable+' balance reads unavailable</p></div><div class="summary-card"><small>USDC balance</small><b>'+privateValue(cash?.raw!=null?qty(cash.raw,6):'—')+' <em>USDC</em></b><p>Balance on Base · nominal USD value</p></div><div class="summary-card"><small>Network gas balance</small><b>'+privateValue(state.eth==null?'—':qty(state.eth,18))+' <em>ETH</em></b><p>'+(state.eth===0n?'Add Base ETH before trading':'Native ETH on Base · used for network fees')+'</p></div>';
  if(state.tab==='portfolio'&&!state.hideBalances&&Number.isFinite(subtotal)&&subtotal>0){const groups=[{label:'Tokenized stocks',kind:'stocks',value:0},{label:'USDC',kind:'cash',value:0},{label:'Other priced tokens',kind:'other',value:0}];for(const a of assets){if(!(Number.isFinite(a.value)&&a.value>0))continue;groups[a.isUSDC?1:a.current?.category==='stock'?0:2].value+=a.value;}const positive=groups.filter(g=>g.value>0);const percent=g=>Math.max(0,Math.min(100,g.value/subtotal*100));$('account-summary').insertAdjacentHTML('beforeend','<section class="allocation-card"><h3>Priced asset allocation</h3><p>Based on estimated values only · excludes unpriced holdings and ETH</p><div class="allocation-track" aria-hidden="true">'+positive.map(g=>'<span class="'+g.kind+'" style="width:'+percent(g)+'%"></span>').join('')+'</div><div class="allocation-legend">'+positive.map(g=>'<div><span><i class="'+g.kind+'"></i>'+g.label+'</span><b>'+percent(g).toFixed(1)+'% · '+esc(usd(g.value))+'</b></div>').join('')+'</div></section>');}
  const query=$('asset-search').value.trim().toLowerCase(),showZero=$('show-zero').checked;
  let visible=assets.filter(b=>(showZero||b.raw===null||b.raw>0n)&&(b.symbol+' '+b.name+' '+b.contract_address).toLowerCase().includes(query));visible.sort((a,b)=>(b.value||0)-(a.value||0)||a.symbol.localeCompare(b.symbol));
  const native=(!query||'eth ether base native'.includes(query))&&(showZero||state.eth==null||state.eth>0n)?'<article class="asset-row"><div class="asset-identity"><b>ETH <span>Native</span></b><small>Ether · Base</small></div><div class="asset-amount">'+privateValue(state.eth==null?'Unavailable':qty(state.eth,18))+'<small>ETH</small></div><div class="asset-value">—<small>Native asset · excluded from subtotal</small></div><button class="asset-row-action" data-receive>Receive</button></article>':'';
  $('positions').innerHTML='<div class="account-scope"><span>'+ (state.tab==='portfolio'?'Listed & imported token balances':'Selected swap assets')+'</span><small>'+(state.accountTime?'Updated '+new Date(state.accountTime).toLocaleTimeString():'Refresh to load balances')+'</small></div><div class="asset-table-heading"><span>Asset</span><span>Balance</span><span>Est. value</span><span></span></div>'+native+visible.map(b=>'<article class="asset-row"><div class="asset-identity"><b>'+esc(b.symbol)+(b.discovered?' <span>Unlisted</span>':b.imported?' <span>Imported</span>':'')+'</b><small>'+esc(b.name)+'</small></div><div class="asset-amount" title="'+esc(state.hideBalances?'Amount hidden':b.raw==null?'Balance read failed':formatUnits(b.raw,b.decimals))+'">'+esc(privateValue(b.raw==null?'Unavailable':qty(b.raw,b.decimals)))+'<small>'+esc(b.symbol)+'</small></div><div class="asset-value">'+privateValue(usd(b.value))+'<small>'+ (b.raw==null?'Balance read failed':b.value==null?'No fresh price':b.priceSource)+'</small></div>'+(b.discovered?'<a class="asset-row-action" href="https://basescan.org/token/'+esc(b.contract_address)+'" target="_blank" rel="noopener noreferrer">Details</a>':'<button class="asset-row-action" data-asset-trade="'+esc(b.contract_address)+'">Trade</button>')+'</article>').join('')+(!native&&!visible.length?'<div class="asset-no-results"><b>'+(query?'No matching assets':'No token balances in this view')+'</b><p>'+(query?'Try another name or address.':'Receive assets on Base, import a token or enable zero balances.')+'</p><button data-receive>View receive address</button></div>':'')+'<p class="account-disclaimer">Values use recent pool prices or issuer reference NAV when available. Unpriced assets, failed balance reads and ETH are excluded from the subtotal. Listed/imported tokens are scanned; optional explorer discovery may be incomplete. Unlisted tokens are not verified for trading.</p>'+(state.tab==='portfolio'?'<div class="asset-discovery"><button class="asset-row-action" id="discover-assets" '+(state.loadingAccount?'disabled':'')+'>'+(state.discoveryAccount===state.account?'Rescan wallet':'Discover other assets')+'</button><small>'+esc(state.discoveryAccount===state.account?(state.discoveryStatus||'Scanning…'):'Uses Blockscout with your public wallet address; unknown tokens remain read-only.')+'</small></div>':'');
  const discover=$('discover-assets');if(discover)discover.onclick=()=>{state.discoveryAccount=state.account;state.discoveryStatus='Scanning…';discover.disabled=true;void refreshAccount();};
  document.querySelectorAll('[data-receive]').forEach(b=>b.onclick=()=>walletUi.openReceive());
  document.querySelectorAll('[data-asset-trade]').forEach(b=>b.onclick=()=>{bridge.setMode(false);const token=state.markets.find(m=>m.contract_address.toLowerCase()===b.dataset.assetTrade.toLowerCase())||usdToken;state.payToken=token;state.receiveToken=token.contract_address.toLowerCase()===USDC?state.selected:usdToken;state.customPair=true;resetQuote();updateSide();location.hash='/trade';page('trade');mobile('trade');});
}

function setTab(tab){state.tab=tab;document.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.tab===tab)));renderAccount();if(tab==='portfolio'&&!state.portfolioLoaded)refreshAccount();}
function updateSide(){
  const {sell:token}=bridge.trade();bridge.render();
  $('size-label').textContent='You pay';$('input-token').textContent=token?.symbol||'—';$('receive-label').textContent='You receive';$('choose-output').textContent=(state.receiveToken?.symbol||'Select token')+' ▾';$('review').textContent=state.account?(bridge.active()?'Review bridge':'Review swap'):'Connect wallet to trade';
  const b=isNative(token)?{raw:state.eth,decimals:18}:token?state.balances.get(token.contract_address.toLowerCase()):null;
  $('balance-label').textContent=!state.account?'Connect wallet to view balance':b?.raw!=null?'Available: '+qty(b.raw,b.decimals)+' '+token.symbol:'Balance unavailable';$('native-balance-note').hidden=!state.account;$('native-balance-note').textContent=state.account?'Base ETH: '+(state.eth==null?'Unavailable':qty(state.eth,18))+' · Gas balance'+(isNative(token)?' · Keep ETH for network fees':''):'';
}

function showProviderFees(q,buy,reviewed){
  const panel=$('provider-fees'),rows=q.feeCosts||[];
  panel.hidden=!rows.length&&!buy.network;
  panel.replaceChildren();
  if(buy.network){
    const detail=document.createElement('p');
    detail.textContent='Base → '+buy.network+(q.executionDuration?' · ~'+Math.ceil(q.executionDuration/60)+' min':'')+(reviewed?' · Recipient '+q.recipient:' · Same wallet');
    panel.append(detail);
  }
  for(const fee of rows){
    const row=document.createElement('div'),value=document.createElement('b');
    const amount=fee.amount!=null&&Number.isInteger(fee.decimals)&&fee.decimals>=0&&fee.decimals<=36?formatUnits(BigInt(fee.amount),fee.decimals)+' '+fee.symbol:usd(fee.amountUSD);
    row.append(fee.name+(fee.included?' (included)':''),value);
    value.textContent=amount;panel.append(row);
  }
}
function showQuoteMetrics(q,sell,buy,amount,fee,reviewed=false){showProviderFees(q,buy,reviewed);const input=Number(formatUnits(BigInt(amount),sell.decimals)),output=Number(formatUnits(BigInt(q.amountOut),buy.decimals));$('quote-rate').textContent=input>0&&output>0&&Number.isFinite(output/input)?'1 '+sell.symbol+' ≈ '+number(output/input,8)+' '+buy.symbol:'Unavailable';$('quote-fee').textContent=fee;$('quote-metric-note').textContent=reviewed?'Reviewed estimate · wallet confirmation still required':'Indicative estimate · review before signing';$('quote-metrics').hidden=false;}
function schedulePreview(){
  clearTimeout(previewTimer);
  const {sell,buy,toChain}=bridge.trade(),value=$('size').value.trim();
  if(!value){status('Enter an amount to see the estimated receive quantity.');return;}if(!sell||!buy)return;
  if(toChain===8453&&sell.contract_address.toLowerCase()===buy.contract_address.toLowerCase()){status('Choose two different tokens.');return;}
  try{strictUnits(value,sell.decimals);}catch{status('Enter a positive amount within the token decimal limit.');return;}
  $('output').textContent='Fetching quote…';$('output').setAttribute('aria-busy','true');
  previewTimer=setTimeout(previewSwap,600);
}
async function previewSwap(){
  if(state.busy)return;
  const {sell,buy,toChain}=bridge.trade(),version=state.version;
  const recipient=state.account||'0x000000000000000000000000000000000000dead';
  const controller=new AbortController();previewController=controller;
  try{
    const amount=strictUnits($('size').value,sell.decimals),slippageBps=Number($('slippage').value);
    const q=await json('/api/quote?'+new URLSearchParams({toChain,sellToken:sell.contract_address,buyToken:buy.contract_address,sellAmount:amount.toString(),taker:recipient,provider:$('route-provider').value,slippageBps:String(slippageBps)}),{signal:controller.signal});
    if(controller.signal.aborted||version!==state.version||state.busy)return;
    validateSwap(q,{toChain,provider:$('route-provider').value,tokenIn:sell.contract_address,tokenOut:buy.contract_address,recipient,amountIn:amount.toString(),slippageBps});
    if(q.chainId!==8453||Date.now()-q.created>20000)throw new Error('Price estimate expired. Change the amount to retry.');
    $('receive-label').textContent='You receive · estimated';
    $('output').textContent=compactUnits(q.amountOut,buy.decimals)+' '+buy.symbol;$('output').title=formatUnits(BigInt(q.amountOut),buy.decimals)+' '+buy.symbol;
    $('minimum').textContent=compactUnits(q.minAmountOut,buy.decimals)+' '+buy.symbol;$('minimum').title=formatUnits(BigInt(q.minAmountOut),buy.decimals)+' '+buy.symbol;
    $('execution').textContent=q.provider;$('gas-preview').textContent=q.gasUsd?usd(q.gasUsd):'Checked on review';
    $('route-preview').textContent=sell.symbol+' → '+q.sources.join(' + ')+' → '+buy.symbol;$('route-preview').hidden=false;renderComparison(q,buy);
    showQuoteMetrics(q,sell,buy,amount,q.gasUsd!=null?usd(q.gasUsd):'Checked on review');state.previewAt=Date.now();status('Live estimate. '+(state.account?'Review to check your balance and get a fresh quote.':'Connect your wallet to review.'));
  }catch(e){
    if(controller.signal.aborted||version!==state.version||state.busy)return;
    $('output').textContent='Quote unavailable';$('minimum').textContent='—';status(describeError(e));
  }finally{if(previewController===controller){previewController=null;$('output').setAttribute('aria-busy','false');}}
}

async function review(){
  resetQuote(false);if(!state.account)throw new Error('Connect your wallet before reviewing a swap.');if(!bridge.active()&&!state.selected)throw new Error('Select a market.');await ensureBase();
  const selected=state.selected,account=state.account,version=state.version;
  const {sell:sellToken,buy:buyToken,toChain}=bridge.trade();if(!sellToken||!buyToken||(toChain===8453&&sellToken.contract_address.toLowerCase()===buyToken.contract_address.toLowerCase()))throw new Error('Choose two different tokens.');
  const amount=strictUnits($('size').value,sellToken.decimals),slippageBps=Number($('slippage').value);
  status(bridge.active()?'Checking LI.FI bridge routes…':'Finding executable liquidity on Base…');
  const q=await json('/api/quote?'+new URLSearchParams({toChain,sellToken:sellToken.contract_address,buyToken:buyToken.contract_address,sellAmount:amount.toString(),taker:account,provider:$('route-provider').value,slippageBps:String(slippageBps)}));
  if(version!==state.version||selected!==state.selected||account!==state.account)throw new Error('Order inputs changed. Review again.');
  validateSwap(q,{toChain,provider:$('route-provider').value,tokenIn:sellToken.contract_address,tokenOut:buyToken.contract_address,recipient:account,amountIn:amount.toString(),slippageBps});
  if(q.chainId!==8453||Date.now()-q.created>20000||q.deadline<Math.floor(Date.now()/1000)+20)throw new Error('Route expired. Review again.');
  const nativeIn=isNative(sellToken);const [balance,allowance,eth,gasPrice]=await Promise.all([nativeIn?client.getBalance({address:account}):client.readContract({address:sellToken.contract_address,abi:erc20Abi,functionName:'balanceOf',args:[account]}),nativeIn?Promise.resolve(amount):client.readContract({address:sellToken.contract_address,abi:erc20Abi,functionName:'allowance',args:[account,q.spender]}),client.getBalance({address:account}),client.getGasPrice()]);
  if(nativeIn&&eth<=amount)throw new Error('Leave some ETH to pay network fees.');
  if(version!==state.version||account!==state.account)throw new Error('Wallet or order changed. Review again.');
  if(balance<amount)throw new Error(`Insufficient ${sellToken.symbol} balance.`);if(eth===0n)throw new Error('You need Base ETH to pay network gas.');
  if(allowance>=amount)await client.call({account,to:q.to,data:attributedData(q.data),value:BigInt(q.value||0)});
  if(version!==state.version||account!==state.account||Date.now()-q.created>20000)throw new Error('Quote expired or order changed. Review again.');
  const needsApproval=allowance<amount;
  state.quote={...q,account,version,selected,sell:sellToken,buy:buyToken,slippageBps,needsApproval,reviewed:Date.now()};
  $('output').textContent=formatUnits(BigInt(q.amountOut),buyToken.decimals)+' '+buyToken.symbol;$('minimum').textContent=formatUnits(BigInt(q.minAmountOut),buyToken.decimals)+' '+buyToken.symbol;$('execution').textContent=q.provider;
  $('gas-preview').textContent=q.gasUsd?usd(q.gasUsd)+(needsApproval?' + approval gas':''):(q.gasEstimate?qty(BigInt(q.gasEstimate)*gasPrice,18)+' ETH*':'Wallet estimate');
  $('allowance').textContent=nativeIn?'Not required for ETH':needsApproval?'Exact amount required':'Already sufficient';showQuoteMetrics(q,sellToken,buyToken,amount,$('gas-preview').textContent,true);
  $('route-preview').textContent=sellToken.symbol+' → '+q.sources.join(' + ')+' → '+buyToken.symbol;$('route-preview').hidden=false;renderComparison(q,buyToken);$('submit').textContent=needsApproval?'Approve exact amount':buyToken.network?'Sign bridge in wallet':'Sign swap in wallet';$('submit').hidden=false;
  status(`${q.notice?q.notice+' ':''}Review the output, minimum received and route. ${needsApproval?'First approve the exact sell amount, then fetch a new quote.':buyToken.network?'Confirming sends funds from Base to '+buyToken.network+'. Delivery is separate from Base confirmation.':'Confirming sends a real Base swap.'}${!q.gasUsd?' *ETH estimate excludes Base L1 data fee.':''}`);
}

async function submit(){
  const q=state.quote;if(!q||q.version!==state.version||q.account!==state.account||q.selected!==state.selected||Date.now()-q.created>20000)throw new Error('Quote expired or order changed. Review again.');
  const {toChain}=bridge.trade();
  validateSwap(q,{toChain,provider:$('route-provider').value,tokenIn:q.sell.contract_address,tokenOut:q.buy.contract_address,recipient:q.account,amountIn:q.amountIn,slippageBps:q.slippageBps});
  invalidate();await assertWallet(q.account);await ensureBase();
  const nativeIn=isNative(q.sell),value=BigInt(q.value||0);const balance=nativeIn?await client.getBalance({address:q.account}):await client.readContract({address:q.sell.contract_address,abi:erc20Abi,functionName:'balanceOf',args:[q.account]});if(balance<BigInt(q.amountIn))throw new Error('Insufficient sell-token balance.');
  const allowance=nativeIn?BigInt(q.amountIn):await client.readContract({address:q.sell.contract_address,abi:erc20Abi,functionName:'allowance',args:[q.account,q.spender]});
  if((allowance<BigInt(q.amountIn))!==q.needsApproval)throw new Error('Allowance changed. Review again.');
  if(allowance<BigInt(q.amountIn)){
    await assertWallet(q.account);
    if(Date.now()-q.created>20000)throw new Error('Quote expired. Review again.');
    status('Confirm exact-amount approval in your wallet.');
    const hash=await state.wallet.writeContract({address:q.sell.contract_address,abi:erc20Abi,functionName:'approve',args:[q.spender,BigInt(q.amountIn)]});status('Approval submitted: '+hash);
    const r=await client.waitForTransactionReceipt({hash});if(r.status!=='success')throw new Error('Token approval reverted.');
    status('Approval confirmed. Review again for a fresh quote.');await refreshAccount();return;
  }
  if(Date.now()-q.created>20000)throw new Error('Quote expired during wallet checks. Review again.');
  const simulation=await client.call({account:q.account,to:q.to,data:attributedData(q.data),value});if(!simulation)throw new Error('Swap simulation did not complete.');
  await assertWallet(q.account);
  if(Date.now()-q.created>20000)throw new Error('Quote expired after simulation. Review again.');
  const gas=await client.estimateGas({account:q.account,to:q.to,data:attributedData(q.data),value});
  await assertWallet(q.account);
  const gasLimit=gas*120n/100n;const fee=await client.estimateFeesPerGas();const feeCap=fee.maxFeePerGas??fee.gasPrice??await client.getGasPrice();if(await client.getBalance({address:q.account})<=value+gasLimit*feeCap)throw new Error('Insufficient ETH for swap value and estimated network fees.');await ensureBase();await assertWallet(q.account);if(Date.now()-q.created>20000)throw new Error('Quote expired. Review again.');const hash=await state.wallet.sendTransaction({account:q.account,to:q.to,data:q.data,value,gas:gasLimit});
  if(toChain!==8453)bridge.record(q,hash,'Submitted on Base');
  status((toChain!==8453?'Bridge':'Swap')+' submitted: '+hash);
  const receipt=await client.waitForTransactionReceipt({hash});
  if(toChain!==8453){
    const ok=receipt.status==='success';
    bridge.record(q,hash,ok?'Base confirmed · delivery pending':'Reverted on Base');
    if(!ok)throw new Error('Bridge reverted on Base. Receipt: '+hash);
    status('Base confirmed. Check the bridge status below for delivery to '+q.buy.network+'.');
    state.portfolioLoaded=false;await refreshAccount();return;
  }
  if(receipt.status!=='success')throw new Error('Swap reverted. Receipt: '+hash);
  const transfers=parseEventLogs({abi:erc20Abi,eventName:'Transfer',logs:receipt.logs,strict:false});
  const received=transfers.filter(t=>t.address.toLowerCase()===q.buy.contract_address.toLowerCase()&&t.args.to?.toLowerCase()===q.account.toLowerCase()).reduce((sum,t)=>sum+(t.args.value||0n),0n);
  save('stockline.base.swaps',[{account:q.account,hash,time:Date.now(),sell:q.sell.symbol,buy:q.buy.symbol,received:received>0n?formatUnits(received,q.buy.decimals)+' '+q.buy.symbol:'Confirmed'} ,...stored('stockline.base.swaps',[])].slice(0,200));
  status('Swap confirmed: '+hash);state.portfolioLoaded=false;await refreshAccount();
}

async function run(fn){
  if(state.busy)return;cancelPreview();state.busy=true;
  const controls=[...document.querySelectorAll('button,input,select')].filter(el=>!el.disabled);controls.forEach(el=>el.disabled=true);
  try{await fn();}catch(e){invalidate();report(e);}finally{state.busy=false;controls.forEach(el=>el.disabled=false);}
}


function renderComparison(q,token){
  const panel=$('route-comparison'),rows=(q.alternatives||[]).filter(r=>['kyber','uniswap','slipstream','classic','lifi','across','polymerStandard'].includes(r.routeId));
  panel.hidden=!rows.length;if(!rows.length)return;
  const pref=$('route-provider').value;
  const best=rows[0];
  panel.innerHTML='<div class="route-list-heading"><b>Available routes</b><button type="button" id="route-auto" aria-pressed="'+(pref==='auto')+'">Auto</button></div><p>'+esc(q.comparisonBasis||'Route comparison')+' · estimates</p><div class="route-options">'+rows.map(r=>{
    const selected=r.routeId===q.routeId;
    const badge=[r.routeId===best.routeId?(q.comparisonBasis?.includes('minus')?'Best net':'Best output'):'',selected?'Selected':''].filter(Boolean).join(' · ');
    return '<button type="button" class="route-option '+(selected?'route-selected':'')+'" data-route-choice="'+esc(r.routeId)+'" aria-pressed="'+selected+'"><span class="route-option-head"><b>'+esc(r.provider)+'</b><small>'+badge+'</small></span><strong>'+esc(formatUnits(BigInt(r.amountOut),token.decimals)+' '+token.symbol)+'</strong><small>Min. '+esc(formatUnits(BigInt(r.minAmountOut),token.decimals)+' '+token.symbol)+'</small><small>Est. network fee: '+(r.gasUsd!=null?esc(usd(r.gasUsd)):'Unavailable')+(token.network&&r.executionDuration?' · ~'+Math.ceil(r.executionDuration/60)+' min':'')+'</small></button>';
  }).join('')+'</div>';
  const selectRoute=id=>{if(state.busy)return;$('route-provider').value=id;resetQuote();};
  $('route-auto').onclick=()=>selectRoute('auto');
  panel.querySelectorAll('[data-route-choice]').forEach(b=>b.onclick=()=>selectRoute(b.dataset.routeChoice));
}
let pickerSide='input',pickerVersion=0,pickerBalanceAccount=null,pickerBalanceTime=0,pickerBalanceRequest=null,pickerBalances=new Map();
async function readPickerBalances(){const account=state.account;if(!account)return;if(pickerBalanceAccount===account&&Date.now()-pickerBalanceTime<30000)return;if(pickerBalanceRequest?.account===account)return pickerBalanceRequest.promise;const task={account};task.promise=(async()=>{try{const tokens=[...new Map([usdToken,...state.markets].map(t=>[t.contract_address.toLowerCase(),t])).values()];const [eth,...groups]=await Promise.all([client.getBalance({address:account}).catch(()=>null),...Array.from({length:Math.ceil(tokens.length/40)},(_,i)=>tokens.slice(i*40,i*40+40)).map(async group=>{try{const result=await client.multicall({contracts:group.map(t=>({address:t.contract_address,abi:erc20Abi,functionName:'balanceOf',args:[account]})),allowFailure:true,batchSize:4096});return group.map((t,i)=>[t.contract_address.toLowerCase(),result[i]?.status==='success'?result[i].result:null]);}catch{return group.map(t=>[t.contract_address.toLowerCase(),null]);}})]);if(state.account!==account)return;pickerBalances=new Map(groups.flat());pickerBalanceAccount=account;pickerBalanceTime=Date.now();if(eth!=null)state.eth=eth;updateSide();if($('token-picker').open&&!isAddress($('token-search').value.trim()))void tokenResults();}finally{if(pickerBalanceRequest===task)pickerBalanceRequest=null;}})();pickerBalanceRequest=task;return task.promise;}
function pickerRaw(t){const key=t.contract_address.toLowerCase();return pickerBalanceAccount===state.account&&pickerBalances.has(key)?pickerBalances.get(key):state.balances.get(key)?.raw??null;}
function chooseToken(token){
  if(state.busy||!token)return;
  if(isNative(token))$('route-provider').value='auto';
  if(pickerSide==='input')state.payToken=token;else state.receiveToken=token;
  state.customPair=true;resetQuote();updateSide();$('token-picker').close();refreshAccount();
}
async function tokenResults(){
  const query=$('token-search').value.trim(),v=++pickerVersion;
  const other=(pickerSide==='input'?state.receiveToken:state.payToken)?.contract_address.toLowerCase();const all=[...new Map([usdToken,...state.markets].map(t=>[t.contract_address.toLowerCase(),t])).values()];const matches=all.filter(t=>(t.symbol+' '+t.name+' '+t.contract_address).toLowerCase().includes(query.toLowerCase())).sort((a,b)=>Number(state.account&&pickerRaw(b)>0n)-Number(state.account&&pickerRaw(a)>0n)).slice(0,80);
  const render=rows=>{if(v!==pickerVersion)return;const native=(!query||'eth ether native base'.includes(query.toLowerCase()))?'<button type="button" class="picker-token" id="choose-native" '+(other===NATIVE_TOKEN?'disabled':'')+'><span><b>ETH</b><small>Native Ether · Base</small></span><span class="picker-value"><b>'+esc(state.account?(state.eth==null?'—':qty(state.eth,18)):'—')+'</b><small>Balance</small></span></button>':'';const list=rows.map(t=>{const raw=state.account?pickerRaw(t):null,disabled=t.contract_address.toLowerCase()===other;return '<button type="button" class="picker-token" data-token="'+esc(t.contract_address)+'" '+(disabled?'disabled':'')+'><span><b>'+esc(t.symbol)+'</b><small>'+esc(t.name)+(t.imported?' · Imported':'')+'</small></span><span class="picker-value"><b>'+esc(disabled?'Selected':state.account?(raw==null?'—':qty(raw,t.decimals)):usd(t.marketPrice))+'</b><small>'+esc(disabled?'Other side':state.account?'Balance':t.contract_address.slice(0,6)+'…'+t.contract_address.slice(-4))+'</small></span></button>';}).join('');$('token-results').innerHTML=native+(list||'<p class="empty">No tokens found. Paste a Base ERC-20 contract address.</p>');document.querySelectorAll('[data-token]').forEach(b=>b.onclick=()=>chooseToken(rows.find(t=>t.contract_address===b.dataset.token)));if($('choose-native'))$('choose-native').onclick=()=>chooseToken(nativeToken);};
  render(matches);
  if(isAddress(query)&&!matches.some(t=>t.contract_address.toLowerCase()===query.toLowerCase())){
    $('token-results').textContent='Reading token contract on Base…';
    try{const t=await json('/api/token?address='+query);if(v!==pickerVersion)return;
      $('token-results').innerHTML='<div class="import-preview"><b>'+esc(t.symbol)+' · '+esc(t.name)+'</b><code>'+esc(t.contract_address)+'</code><p>Imported token. Verify the address with its issuer. Anyone can create a token with the same name; transfer restrictions and taxes may prevent swaps.</p><button id="import-token">Import and select</button></div>';
      $('import-token').onclick=()=>{state.markets.push(t);save('stockline.base.imports',state.markets.filter(t=>t.imported).slice(-100));list();chooseToken(t);};
    }catch(e){if(v===pickerVersion)$('token-results').textContent=describeError(e);}
  }
}
function openPicker(side){if(state.busy)return;pickerSide=side;$('token-search').value='';$('token-picker').showModal();tokenResults();if(state.account)void readPickerBalances().catch(()=>{});if(!matchMedia('(max-width:760px)').matches)$('token-search').focus();}
$('choose-input').onclick=()=>openPicker('input');$('choose-output').onclick=()=>openPicker('output');$('picker-close').onclick=()=>{$('token-picker').close();pickerVersion++;};$('token-search').oninput=tokenResults;$('token-picker').addEventListener('close',()=>pickerVersion++);
$('reverse-pair').onclick=()=>{if(state.busy)return;[state.payToken,state.receiveToken]=[state.receiveToken,state.payToken];state.customPair=true;$('size').value='';resetQuote();updateSide();refreshAccount();};


function toast(message){$('toast').textContent=message;$('toast').hidden=false;clearTimeout(state.toastTimer);state.toastTimer=setTimeout(()=>$('toast').hidden=true,3000);}
function siteRoute(){
  const hash=location.hash.slice(1)||'/trade',[path,query]=hash.split('?'),screen=path==='/home'?'home':path.startsWith('/docs')?'docs':'exchange';
  state.screen=screen;document.body.dataset.screen=screen;$('dashboard-shell').hidden=screen!=='exchange';$('site-page').hidden=screen==='exchange';
  if(screen==='exchange'){$('site-page').innerHTML='';document.title='Stockline — Exchange';if(path==='/portfolio')page('portfolio');else if(path==='/liquidity')page('liquidity');else page('trade');}
  else{$('site-page').innerHTML=screen==='home'?homePage():docsPage(path.split('/')[2]);bindSite();$('site-page').scrollTop=0;document.title=screen==='home'?'Stockline — More markets. Your move.':'Stockline — Documentation';const section=new URLSearchParams(query).get('section');if(section&&/^\d+$/.test(section))document.getElementById('doc-'+section)?.scrollIntoView({block:'start'});}
}
window.addEventListener('hashchange',siteRoute);document.querySelector('.brand').addEventListener('click',()=>{if(location.hash==='#/home')$('site-page').scrollTop=0;});
document.addEventListener('keydown',event=>{if(event.key==='/'&&!['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName)){const target=state.screen==='docs'?$('docs-search'):state.screen==='exchange'?$('search'):null;if(target){event.preventDefault();if(state.screen==='exchange'&&matchMedia('(max-width:760px)').matches)mobile('markets');target.focus();}}});

$('chart-fit').onclick=()=>chart.fit();const chartArea=document.querySelector('.trade-content');const expand=$('chart-expand');function setExpanded(on){chartArea.classList.toggle('chart-expanded',on);expand.setAttribute('aria-pressed',String(on));expand.setAttribute('aria-label',on?'Close expanded chart':'Expand chart');expand.title=on?'Close expanded chart':'Expand chart';expand.classList.toggle('is-expanded',on);if(!on)expand.focus();}expand.onclick=()=>setExpanded(!chartArea.classList.contains('chart-expanded'));document.addEventListener('keydown',e=>{if(e.key==='Escape'&&chartArea.classList.contains('chart-expanded'))setExpanded(false);});$('copy-contract').onclick=async()=>{if(!state.selected)return;try{await navigator.clipboard.writeText(state.selected.contract_address);toast('Contract address copied');}catch{toast('Copy unavailable. Open the token contract on BaseScan.');}};for(const side of ['buy','sell'])$('quick-'+side).onclick=()=>{if(state.busy||!state.selected)return;setSwapSide(side);mobile('trade');};$('chart-retry').onclick=()=>loadCandles();$('chart-live').onclick=()=>{state.liveChart=state.liveChart===false;const enabled=state.liveChart;$('chart-live').textContent=enabled?'Live · 10s':'Live paused';$('chart-live').classList.toggle('active',enabled);$('chart-live').setAttribute('aria-pressed',String(enabled));};$('chart-pool').onchange=async()=>{state.chartPool=$('chart-pool').value;state.chartTime=0;await loadCandles(state.selection,false,true);await loadTrades();};
const walletUi=initWalletUI({state,connect,refreshAccount,run,toast,formatUnits,USDC});
$('header-balance').onclick=()=>walletUi.open();$('asset-search').oninput=renderAccount;$('show-zero').onchange=renderAccount;$('hide-balances').onclick=()=>{state.hideBalances=!state.hideBalances;$('hide-balances').textContent=state.hideBalances?'Show amounts':'Hide amounts';$('hide-balances').setAttribute('aria-pressed',String(state.hideBalances));renderAccount();};
$('connect').onclick=()=>walletUi.open();$('portfolio-wallet').onclick=()=>walletUi.open();$('review').onclick=()=>state.account?run(review):walletUi.open();$('submit').onclick=()=>run(submit);$('refresh').onclick=load;$('retry').onclick=load;$('account-refresh').onclick=()=>run(refreshAccount);$('dismiss-error').onclick=()=>{$('error-banner').hidden=true;};$('search').oninput=list;$('market-sort').onchange=list;for(const name of ['sma','ema','volume'])$('indicator-'+name).onclick=()=>{const b=$('indicator-'+name),on=b.getAttribute('aria-pressed')!=='true';b.setAttribute('aria-pressed',String(on));chart.indicator(name,on);};
for(const id of ['size','slippage','route-provider'])$(id).oninput=resetQuote;
function setSwapSide(id){if(state.busy||!state.selected)return;bridge.setMode(false);state.buy=id==='buy';state.customPair=false;state.payToken=state.buy?usdToken:state.selected;state.receiveToken=state.buy?state.selected:usdToken;if(state.payToken?.contract_address.toLowerCase()===state.receiveToken?.contract_address.toLowerCase())state.receiveToken=CRYPTO.find(t=>t.symbol==='WETH');resetQuote();updateSide();refreshAccount();}
function setAmountPercent(percent){if(state.busy)return;const {sell}=bridge.trade();if(isNative(sell)){if(state.account&&state.eth!=null){const reserve=state.eth/20n>10000000000000n?state.eth/20n:10000000000000n;const spendable=state.eth>reserve?state.eth-reserve:0n;$('size').value=formatUnits(spendable*BigInt(percent)/100n,18);resetQuote();}else status('Connect wallet and refresh ETH balance.');return;}const token=sell?.contract_address.toLowerCase(),balance=state.balances.get(token);if(state.account&&balance?.raw!=null){$('size').value=formatUnits(balance.raw*BigInt(percent)/100n,balance.decimals);resetQuote();}else status('Connect your wallet and refresh balances first.');}$('max').onclick=()=>setAmountPercent(100);document.querySelectorAll('[data-amount-percent]').forEach(b=>b.onclick=()=>setAmountPercent(Number(b.dataset.amountPercent)));
document.querySelectorAll('[data-category]').forEach(b=>b.onclick=()=>{state.category=b.dataset.category;document.querySelectorAll('[data-category]').forEach(i=>i.classList.toggle('active',i===b));list();});
$('favorites-filter').onclick=()=>{state.favoritesOnly=!state.favoritesOnly;$('favorites-filter').classList.toggle('active',state.favoritesOnly);$('favorites-filter').setAttribute('aria-pressed',String(state.favoritesOnly));list();};
document.querySelectorAll('[data-interval]').forEach(b=>b.onclick=()=>{state.interval=b.dataset.interval;state.chartTime=0;state.observedOnly=false;chart.render([]);document.querySelectorAll('[data-interval]').forEach(i=>i.classList.toggle('active',i===b));loadCandles();});
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>setTab(b.dataset.tab));
document.querySelectorAll('header [data-page]').forEach(b=>b.onclick=()=>{location.hash='/'+(b.dataset.page==='trade'?'trade':b.dataset.page);if(state.screen==='exchange')page(b.dataset.page);});
document.querySelectorAll('[data-mobile]').forEach(b=>b.onclick=()=>{const view=b.dataset.mobile;if(view==='account'){page('portfolio');}else if(view==='liquidity'){page('liquidity');}else{mobile(view);}});
window.addEventListener('stockline:disconnect',()=>{pickerBalances.clear();pickerBalanceAccount=null;pickerBalanceTime=0;resetQuote();updateSide();renderAccount();});
window.addEventListener('offline',()=>{invalidate();connection('Offline');report(new Error('Network offline.'));});
window.addEventListener('online',()=>{connection('Reconnecting');load();});
setInterval(()=>{
  const session=usSession();$('session').textContent=`US equity session: ${session.open?'scheduled open':'scheduled closed'} · ${session.time}`;$('session').title='Standard NYSE calendar; exceptional closures are not covered. Pool trading availability is independent.';
  $('updated').textContent=state.marketTime?'Pool data '+Math.floor((Date.now()-state.marketTime)/1000)+'s old'+(state.accountTime?' · balances '+Math.floor((Date.now()-state.accountTime)/1000)+'s old':''):'Market data unavailable';
  if(state.previewAt&&Date.now()-state.previewAt>20000){state.previewAt=0;$('quote-metrics').hidden=true;$('route-comparison').hidden=true;$('receive-label').textContent='You receive · previous estimate';}
  if(state.quote){const left=Math.max(0,Math.floor((20000-Date.now()+state.quote.created)/1000));$('quote-expiry').textContent='Quote valid for '+left+'s';if(left===0){invalidate();status('Quote expired. Review again for an executable route.');}}
  if(state.marketTime&&Date.now()-state.marketTime>90000)connection('Market data stale');
},1000);
let refreshing=false;
setInterval(async()=>{
  if(state.busy||refreshing||document.hidden||state.screen!=='exchange'||!state.selected||!navigator.onLine)return;
  refreshing=true;const selection=state.selection,m=state.selected;
  try{
    const d=await json('/api/market?token='+m.contract_address);if(selection!==state.selection)return;
    state.pools=d.pools;state.marketTime=d.retrieved;
    const reference=d.pools.find(p=>p.address===state.chartPool)||d.pools[0];
    if(reference){m.marketPrice=Number(reference.priceUsd);m.change=reference.change;m.volume=reference.volume;if(state.liveChart!==false)updateLiveChart(m.marketPrice);}
    renderPools();updateTicker();list();connection('Base connected',true);
    if(Date.now()-(state.tradeTime||0)>30000){state.tradeTime=Date.now();await loadTrades(selection);}
    if(Date.now()-(state.chartAttempt||0)>60000){state.chartAttempt=Date.now();await loadCandles(selection,true);}
    if(state.account&&!state.quote&&Date.now()-state.accountTime>30000)await refreshAccount();
  }catch{connection('Data retrying');}finally{refreshing=false;}
},10000);
siteRoute();
load();
setInterval(()=>{if(state.screen==='exchange'&&!state.busy)void refreshMarketPrices();},60000);