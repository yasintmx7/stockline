import {createWalletClient,createPublicClient,custom,http,formatUnits,erc20Abi} from 'viem';
import {base,arbitrum} from 'viem/chains';
import {ExchangeClient,HttpTransport} from '@nktkas/hyperliquid';
import {perpSize} from './precision.js';
import {strictUnits,closeQuantity,triggerOrder,liquidationEstimate,feeUpperRate,describeError,checkResult,limitPrice,cappedPrice} from './trading.js';
import {MarketFeed} from './feed.js';
import {usSession} from './session.js';
import {createChart} from './chart.js';
import {template} from './view.js';
import './enhancements.css';

const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const usd=n=>n!=null&&Number.isFinite(Number(n))?Number(n).toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:4}):'—';
const pct=n=>Number.isFinite(Number(n))?(Number(n)*100).toFixed(4)+'%':'—';
const time=t=>new Date(t).toLocaleTimeString();
const USDC='0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const HOLDER='0x0000000000001fF3684f28c67538d4D072C22734';
const STALE_MS=45000;
const INTERVAL_MS={'5m':300000,'15m':900000,'1h':3600000,'4h':14400000,'1d':86400000};
const publicClient=createPublicClient({chain:base,transport:http()});
const state={mode:'perps',markets:[],selected:null,account:null,wallet:null,exchange:null,buy:true,busy:false,generation:0,selection:0,inputVersion:0,quote:null,interval:'1h',tab:'positions',favoritesOnly:false,bookTime:0,metaTime:0,accountTime:0,accountData:null,orders:[],fills:[],spotHoldings:[],spotPortfolioLoaded:false,fees:null,deployerScale:null,tiers:[],trades:[],management:null,pendingManagement:null,polling:false};
function readStored(key,fallback){try{const value=JSON.parse(localStorage.getItem(key));return value??fallback;}catch{return fallback;}}
const savedFavorites=readStored('stockline.favorites',[]);
let favorites=new Set(Array.isArray(savedFavorites)?savedFavorites.filter(v=>typeof v==='string'):[]);
function writeStored(key,value){try{localStorage.setItem(key,JSON.stringify(value));}catch{status('Browser storage is unavailable. Changes will last only for this session.');}}
document.querySelector('#app').innerHTML=template;
const chart=createChart($('chart'),$('chart-tooltip'),usd);

function status(message){$('status').textContent=message;}
function report(error){const message=describeError(error);status(message);$('error-message').textContent=message;$('error-banner').hidden=false;}
function invalidate(){state.quote=null;state.inputVersion++;$('submit').hidden=true;$('quote-expiry').textContent='';}
function clearAccount(){state.accountData=null;state.orders=[];state.fills=[];state.fees=null;state.spotHoldings=[];state.spotPortfolioLoaded=false;state.accountTime=0;renderAccount();}
function favoriteKey(m){return state.mode+':'+m.id;}
function setConnection(text,ok=false){$('connection').textContent=text;$('connection').classList.toggle('green',ok);}
function snapshot(){return {mode:state.mode,account:state.account,generation:state.generation,inputVersion:state.inputVersion,market:state.selected};}
function current(s){return s.mode===state.mode&&s.account===state.account&&s.generation===state.generation&&s.inputVersion===state.inputVersion&&s.market===state.selected;}

async function json(url,options={}){
  const r=await fetch(url,{...options,signal:options.signal||AbortSignal.timeout(15000)});
  let d;try{d=await r.json();}catch{throw new Error(`Invalid server response (${r.status}). Check deployment API routes.`);}
  if(!r.ok||d.error)throw new Error(d.error||d.message||`Request failed (${r.status})`);
  return d;
}
const info=body=>json('https://api.hyperliquid.xyz/info',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});

const feed=new MarketFeed({
  onBook(book){if(state.mode!=='perps'||book.coin!==state.selected?.name)return;state.bookTime=Number(book.time)||Date.now();renderBook(book);if(Date.now()-state.bookTime<STALE_MS)setConnection('Live feed',true);},
  onTrades(trades){if(state.mode!=='perps')return;const merged=[...trades,...state.trades];const seen=new Set();state.trades=merged.filter(t=>{const id=String(t.tid??t.hash)+':'+t.time+':'+t.px+':'+t.sz;if(seen.has(id))return false;seen.add(id);return true;}).sort((a,b)=>b.time-a.time).slice(0,40);renderTrades();},
  onState(message){setConnection(message==='live'?'Live feed':message,message==='live');},
});

function list(){
  const term=$('search').value.toLowerCase();
  const visible=state.markets.filter(m=>(m.symbol+' '+m.name).toLowerCase().includes(term)&&(!state.favoritesOnly||favorites.has(favoriteKey(m))));
  $('markets').innerHTML=visible.map(m=>`<div class="market-row ${state.selected===m?'selected':''}"><button class="star ${favorites.has(favoriteKey(m))?'saved':''}" data-star="${esc(m.id)}" aria-label="${favorites.has(favoriteKey(m))?'Remove':'Add'} ${esc(m.symbol)} ${favorites.has(favoriteKey(m))?'from':'to'} favorites" aria-pressed="${favorites.has(favoriteKey(m))}">★</button><button class="market" data-id="${esc(m.id)}"><span><b>${esc(m.symbol)}</b><small>${esc(m.name)}</small></span><span><b>${usd(m.price)}</b><small class="${m.change==null?'':m.change>=0?'green':'red'}">${m.change==null?'Reference NAV':m.change.toFixed(2)+'%'}</small></span></button></div>`).join('')||'<p class="empty">No matching markets. Try All markets or another search.</p>';
  $('count').textContent=state.markets.length;
  document.querySelectorAll('[data-star]').forEach(b=>b.onclick=()=>{const m=state.markets.find(m=>String(m.id)===b.dataset.star);const key=favoriteKey(m);favorites.has(key)?favorites.delete(key):favorites.add(key);writeStored('stockline.favorites',[...favorites]);list();});
  document.querySelectorAll('[data-id]').forEach(b=>b.onclick=()=>{if(state.busy)return;select(state.markets.find(m=>String(m.id)===b.dataset.id));mobile('chart');});
}

async function load(){
  if(state.busy)return;
  const remembered=state.selected?.id,g=++state.generation;
  state.selection++;invalidate();feed.stop();state.selected=null;state.markets=[];state.bookTime=0;state.metaTime=0;
  state.pendingManagement=null;$('manage-dialog').close();
  $('markets').textContent='Loading live markets…';setConnection('Connecting');
  try{
    if(state.mode==='spot'){
      const tokens=await json('/api/stocks');if(g!==state.generation)return;
      state.markets=tokens.filter(t=>!t.paused_features?.includes(0)).map(t=>({...t,id:t.contract_address,price:t.nav_price,change:null}));
    }else{
      const [dexs,[meta,ctx]]=await Promise.all([info({type:'perpDexs'}),info({type:'metaAndAssetCtxs',dex:'xyz'})]);if(g!==state.generation)return;
      const index=dexs.findIndex(d=>d?.name==='xyz');if(index<1)throw new Error('XYZ execution venue not found.');
      state.deployerScale=dexs[index].deployerFeeScale;state.tiers=meta.marginTables;
      state.markets=meta.universe.map((m,i)=>({...m,id:100000+index*10000+i,symbol:m.name.replace('xyz:',''),price:ctx[i]?.markPx,change:(Number(ctx[i]?.markPx)/Number(ctx[i]?.prevDayPx)-1)*100,volume:ctx[i]?.dayNtlVlm,funding:ctx[i]?.funding,oracle:ctx[i]?.oraclePx})).filter(m=>!m.isDelisted);
    }
    state.metaTime=Date.now();list();
    if(state.markets.length)await select(state.markets.find(m=>m.id===remembered)||state.markets.find(m=>/NVDA/.test(m.symbol))||state.markets[0]);
    else $('chart-empty').textContent='No live markets returned.';
    $('error-banner').hidden=true;
  }catch(e){if(g!==state.generation)return;setConnection('Data unavailable');$('markets').textContent=describeError(e);$('chart-empty').hidden=false;$('chart-empty').textContent='Live data unavailable. Retry to reconnect.';report(e);}
}

function renderTicker(){
  const m=state.selected;if(!m)return;
  $('symbol').textContent=m.symbol+(state.mode==='perps'?' / USD':' / USDC');$('price').textContent=usd(m.price);
  $('change').textContent=m.change==null?'—':m.change.toFixed(2)+'%';$('change').className=m.change>=0?'green':'red';
  $('volume').textContent=usd(m.volume);$('funding').textContent=m.funding!=null?pct(m.funding):'—';
  if(state.mode==='spot'){
    const t=m.nav_price_updated_at?Date.parse(m.nav_price_updated_at):NaN;
    $('reference-time').textContent=Number.isFinite(t)?`NAV updated ${new Date(t).toLocaleString()} · ${Math.floor((Date.now()-t)/60000)} min old`:'NAV timestamp unavailable · not an execution price';
  }else $('reference-time').textContent=`Mark retrieved ${time(state.metaTime)} · venue trading continues outside equity hours`;
}

async function select(m){
  if(!m||state.busy)return;
  state.selected=m;const token=++state.selection;invalidate();feed.stop();state.bookTime=0;state.trades=[];
  list();renderTicker();renderTrades();chart.render([]);$('chart-empty').hidden=false;
  $('book').textContent=state.mode==='spot'?'Spot executes aggregated swap quotes; no central order book.':'Fetching book…';
  $('book-age').textContent='Waiting';
  const lev=$('leverage').value;$('leverage').innerHTML=[1,2,3,5,10,20,30,40].filter(n=>n<=(m.maxLeverage||1)).map(n=>`<option value="${n}">${n}×</option>`).join('');
  if([...$('leverage').options].some(o=>o.value===lev))$('leverage').value=lev;
  if(state.mode==='perps'){
    feed.start(m.name);
    await Promise.allSettled([loadCandles(token),loadBook(token),loadRecentTrades(token)]);
  }else{
    $('chart-empty').textContent='The stock registry supplies reference NAV, not historical execution candles.';setConnection('Registry connected',true);
  }
  if(token===state.selection)await refreshAccount();
}

async function loadCandles(token=state.selection){
  const m=state.selected,interval=state.interval;if(state.mode!=='perps'||!m)return;
  $('chart-empty').hidden=false;$('chart-empty').textContent='Loading venue candles…';
  try{
    const candles=await info({type:'candleSnapshot',req:{coin:m.name,interval,startTime:Date.now()-INTERVAL_MS[interval]*100,endTime:Date.now()}});
    if(token!==state.selection||interval!==state.interval)return;
    const sorted=candles.sort((a,b)=>a.t-b.t);chart.render(sorted);$('chart-empty').hidden=sorted.length>0;$('chart-empty').textContent='No candles available for this interval.';
  }catch(e){if(token!==state.selection)return;$('chart-empty').textContent=describeError(e);}
}

async function loadBook(token=state.selection){
  const m=state.selected;if(state.mode!=='perps'||!m)return;
  try{const b=await info({type:'l2Book',coin:m.name});if(token!==state.selection)return;state.bookTime=Number(b.time)||Date.now();renderBook(b);}catch(e){if(token===state.selection)$('book').textContent=describeError(e);}
}
async function loadRecentTrades(token=state.selection){
  const m=state.selected;
  try{const trades=await info({type:'recentTrades',coin:m.name});if(token!==state.selection)return;state.trades=trades.sort((a,b)=>b.time-a.time).slice(0,40);renderTrades();}catch(e){if(token===state.selection)$('trades').textContent=describeError(e);}
}
function renderBook(book){
  const row=l=>`<div><span>${usd(l.px)}</span><span>${esc(l.sz)}</span></div>`;
  $('book').innerHTML=`<div class="red">${book.levels[1].slice(0,7).reverse().map(row).join('')}</div><hr><div class="green">${book.levels[0].slice(0,7).map(row).join('')}</div>`;
}
function renderTrades(){
  if(state.mode==='spot'){$('trades').textContent='Public fills are available for perpetual markets. Your confirmed app swaps appear in History.';return;}
  $('trades').innerHTML=state.trades.map(t=>`<div class="trade-row"><span class="${t.side==='B'?'green':'red'}">${usd(t.px)}<small>${esc(t.sz)}</small></span><time>${esc(time(t.time))}</time></div>`).join('')||'Waiting for actual venue trades…';
}

async function connect(){
  if(!window.ethereum)throw new Error('Install an EVM browser wallet such as MetaMask to connect.');
  const [account]=await window.ethereum.request({method:'eth_requestAccounts'});if(!account)throw new Error('Wallet did not return an account.');
  state.account=account;clearAccount();$('connect').textContent=account.slice(0,6)+'…'+account.slice(-4);status('Wallet connected. Review an order to continue.');await refreshAccount();
}
async function assertWallet(expected=state.account){
  if(!expected)throw new Error('Connect your wallet first.');
  const [active]=await window.ethereum.request({method:'eth_accounts'});
  if(active?.toLowerCase()!==expected.toLowerCase())throw new Error('Wallet account changed. Reconnect and review again.');
}
async function chain(id){
  await assertWallet();
  try{await window.ethereum.request({method:'wallet_switchEthereumChain',params:[{chainId:'0x'+id.toString(16)}]});}
  catch(e){if(e.code!==4902)throw e;await window.ethereum.request({method:'wallet_addEthereumChain',params:[{chainId:'0x'+id.toString(16),chainName:id===8453?'Base':'Arbitrum One',nativeCurrency:{name:'Ether',symbol:'ETH',decimals:18},rpcUrls:[id===8453?'https://mainnet.base.org':'https://arb1.arbitrum.io/rpc'],blockExplorerUrls:[id===8453?'https://basescan.org':'https://arbiscan.io']}]});}
  state.wallet=createWalletClient({account:state.account,chain:id===8453?base:arbitrum,transport:custom(window.ethereum)});
  state.exchange=new ExchangeClient({transport:new HttpTransport(),wallet:state.wallet,defaultExpiresAfter:()=>Date.now()+60000});
}

async function refreshAccount(){
  if(!state.account||!state.selected){renderAccount();return;}
  const account=state.account,mode=state.mode,g=state.generation;
  try{
    if(mode==='perps'){
      const results=await Promise.allSettled([info({type:'clearinghouseState',user:account,dex:'xyz'}),info({type:'frontendOpenOrders',user:account,dex:'xyz'}),info({type:'userFills',user:account,aggregateByTime:true}),info({type:'userFees',user:account})]);
      if(account!==state.account||g!==state.generation)return;
      if(results[0].status==='rejected')throw results[0].reason;
      state.accountData=results[0].value;state.accountTime=Date.now();
      state.orders=results[1].status==='fulfilled'?results[1].value:null;
      state.fills=results[2].status==='fulfilled'?results[2].value.filter(f=>f.coin.startsWith('xyz:')):null;
      state.fees=results[3].status==='fulfilled'?results[3].value:null;
    }else{
      const m=state.selected;
      const tokens=state.tab==='portfolio'?state.markets:[m];
      const balances=await publicClient.multicall({contracts:[{address:USDC,abi:erc20Abi,functionName:'balanceOf',args:[account]},...tokens.map(t=>({address:t.contract_address,abi:erc20Abi,functionName:'balanceOf',args:[account]}))],batchSize:4096});
      if(account!==state.account||g!==state.generation||mode!==state.mode)return;
      state.accountTime=Date.now();
      state.spotHoldings=[{symbol:'USDC',decimals:6,price:1,nav_price_updated_at:new Date().toISOString(),raw:balances[0].status==='success'?balances[0].result:null},...tokens.map((t,i)=>({...t,raw:balances[i+1].status==='success'?balances[i+1].result:null}))];
      state.spotPortfolioLoaded=state.tab==='portfolio';
    }
    renderAccount();
  }catch(e){if(account!==state.account||g!==state.generation)return;state.accountTime=0;$('positions').textContent='Account data unavailable: '+describeError(e);}
}

function positionRows(){return state.accountData?.assetPositions.map(v=>v.position).filter(p=>Number(p.szi)!==0)||[];}
function renderAccount(){
  const container=$('positions');if(!container)return;
  $('account-summary').innerHTML='';
  if(!state.account){container.textContent='Connect a wallet to view your account.';return;}
  if(state.mode==='spot'){renderSpotAccount();return;}
  if(!state.accountData){container.textContent='Fetching XYZ account…';return;}
  const positions=positionRows(),sum=state.accountData.marginSummary;
  $('account-summary').innerHTML=`<div><small>XYZ equity</small><b>${usd(sum.accountValue)}</b></div><div><small>Exposure</small><b>${usd(sum.totalNtlPos)}</b></div><div><small>Unrealized P&L</small><b class="${positions.reduce((v,p)=>v+Number(p.unrealizedPnl),0)>=0?'green':'red'}">${usd(positions.reduce((v,p)=>v+Number(p.unrealizedPnl),0))}</b></div><div><small>Margin used</small><b>${usd(sum.totalMarginUsed)}</b></div>`;
  if(state.tab==='positions'){
    container.innerHTML=positions.map(p=>`<article class="position-card"><div class="position-heading"><b>${esc(p.coin.replace('xyz:',''))}</b><span class="${Number(p.szi)>0?'green':'red'}">${Number(p.szi)>0?'LONG':'SHORT'} · ${esc(p.leverage.value)}× ${esc(p.leverage.type)}</span></div><div class="position-stats"><span>Size <b>${esc(p.szi)}</b></span><span>Entry <b>${usd(p.entryPx)}</b></span><span>P&L <b class="${Number(p.unrealizedPnl)>=0?'green':'red'}">${usd(p.unrealizedPnl)}</b></span><span>Liquidation <b>${usd(p.liquidationPx)}</b></span><span>Margin <b>${usd(p.marginUsed)}</b></span></div><div class="position-actions"><button data-manage="close" data-coin="${esc(p.coin)}">Close / partial</button><button data-manage="stop" data-coin="${esc(p.coin)}">TP / SL</button>${p.leverage.type==='isolated'?`<button data-manage="margin" data-coin="${esc(p.coin)}">Adjust margin</button>`:''}</div></article>`).join('')||'<p>No open XYZ positions.</p>';
    document.querySelectorAll('[data-manage]').forEach(b=>b.onclick=()=>openManagement(b.dataset.manage,b.dataset.coin));
  }else if(state.tab==='orders'){
    container.innerHTML=state.orders===null?'Open orders unavailable. Retry account refresh.':state.orders.map(o=>`<article class="order-card"><b>${esc(o.coin)}</b> ${esc(o.side==='B'?'Buy':'Sell')} ${esc(o.sz)} @ ${usd(o.limitPx)}<small>${esc(o.orderType||'Limit')}${o.reduceOnly?' · Reduce only':''}${o.triggerPx?' · Trigger '+esc(o.triggerPx):''}</small><button data-cancel="${esc(o.oid)}" data-coin="${esc(o.coin)}">Review cancellation</button></article>`).join('')||'<p>No open XYZ orders.</p>';
    document.querySelectorAll('[data-cancel]').forEach(b=>b.onclick=()=>openManagement('cancel',b.dataset.coin,Number(b.dataset.cancel)));
  }else if(state.tab==='portfolio'){
    const gross=Number(sum.totalNtlPos)||0;
    container.innerHTML=`<div class="portfolio-grid"><div><small>Available to withdraw</small><strong>${usd(state.accountData.withdrawable)}</strong></div><div><small>Margin / equity</small><strong>${Number(sum.accountValue)>0?pct(Number(sum.totalMarginUsed)/Number(sum.accountValue)):'—'}</strong></div></div><p class="muted">XYZ perpetual account only. Base spot balances are separate. Exposure is gross notional, not additional account equity.</p>`+positions.map(p=>`<div class="exposure-row"><span>${esc(p.coin)}</span><div class="exposure-track"><i style="width:${gross>0?Math.min(100,Number(p.positionValue)/gross*100):0}%"></i></div><b>${usd(p.positionValue)}</b></div>`).join('');
  }else{
    container.innerHTML='<p class="muted">Recent XYZ fills returned by the venue (up to its latest 2,000 account fills). Closed P&L excludes trading fees and funding.</p>'+(state.fills===null?'Fill history unavailable.':state.fills.slice(0,100).map(f=>`<article class="history-row"><div><b>${esc(f.coin)}</b><small>${esc(f.dir)} · ${esc(new Date(f.time).toLocaleString())}</small></div><div>${esc(f.sz)} @ ${usd(f.px)}<small>Closed P&L ${usd(f.closedPnl)} · fee ${esc(f.fee)} ${esc(f.feeToken||'USDC')}</small></div></article>`).join('')||'<p>No recent XYZ fills.</p>');
  }
}

function localSwaps(){const rows=readStored('stockline.swaps',[]);return Array.isArray(rows)?rows.filter(r=>r.account?.toLowerCase()===state.account?.toLowerCase()):[];}
function renderSpotAccount(){
  const container=$('positions');
  if(state.tab==='history'){
    container.innerHTML='<p class="muted">Confirmed swaps made through this browser only. External wallet history and cost basis are not indexed.</p>'+localSwaps().map(r=>`<article class="history-row"><div><b>${esc(r.label)}</b><small>${esc(new Date(r.time).toLocaleString())}</small></div><a href="https://basescan.org/tx/${esc(r.hash)}" target="_blank" rel="noreferrer">View receipt ↗</a></article>`).join('');return;
  }
  if(state.tab==='orders'){container.textContent='Spot uses immediate swaps. There are no resting spot orders in this app.';return;}
  if(!state.spotHoldings.length){container.textContent='Loading Base wallet balances…';return;}
  const held=state.spotHoldings.filter(h=>h.raw===null||h.raw>0n);
  const stale=h=>h.symbol!=='USDC'&&(!Number.isFinite(Date.parse(h.nav_price_updated_at))||Date.now()-Date.parse(h.nav_price_updated_at)>3600000);
  const priced=held.filter(h=>h.raw!==null&&h.price!=null&&!stale(h));
  const subtotal=priced.reduce((v,h)=>v+Number(formatUnits(h.raw,h.decimals))*Number(h.price),0);
  $('account-summary').innerHTML=`<div><small>Priced balance subtotal</small><b>${usd(subtotal)}</b></div><div><small>Pricing coverage</small><b>${priced.length} / ${held.length} assets</b></div><div><small>Source</small><b>Base wallet / NAV</b></div>`;
  container.innerHTML=`<p class="muted">${state.spotPortfolioLoaded?'All listed stock-token balances scanned.':'USDC and selected market only. Open Portfolio to scan all listed stock tokens.'} Missing or stale NAV is excluded from the subtotal. No spot P&L is inferred.</p>`+held.map(h=>`<article class="history-row"><div><b>${esc(h.symbol)}</b><small>${h.raw===null?'Balance read failed':esc(formatUnits(h.raw,h.decimals))+' raw tokens'}</small></div><div>${h.raw===null||h.price==null||stale(h)?'Unpriced':usd(Number(formatUnits(h.raw,h.decimals))*Number(h.price))}</div></article>`).join('');
}

function resetCosts(){for(const id of ['notional','minimum','fee-preview','gas-preview','funding-preview','liq-preview'])$(id).textContent='—';}
async function review(){
  invalidate();resetCosts();if(!state.account)await connect();
  if(!state.selected)throw new Error('Select an available market.');
  await chain(state.mode==='spot'?8453:42161);
  const s=snapshot(),amount=$('size').value,m=state.selected;
  if(state.mode==='spot'){
    const sellToken=state.buy?USDC:m.contract_address,buyToken=state.buy?m.contract_address:USDC;
    const sellAmount=strictUnits(amount,state.buy?6:m.decimals).toString();
    const q=await json('/api/quote?'+new URLSearchParams({sellToken,buyToken,sellAmount,taker:state.account}));
    if(!current(s))throw new Error('Order inputs changed. Review again.');
    if(!q.liquidityAvailable||q.simulationIncomplete||q.issues?.simulationIncomplete)throw new Error('No executable simulated route is available.');
    if(q.issues?.balance)throw new Error('Insufficient token balance.');
    if(q.transaction?.to?.toLowerCase()!==HOLDER.toLowerCase())throw new Error('Unexpected execution contract.');
    if(q.issues?.allowance?.spender&&q.issues.allowance.spender.toLowerCase()!==HOLDER.toLowerCase())throw new Error('Unexpected allowance contract.');
    state.quote={...q,...s,sellToken,sellAmount,created:Date.now()};
    $('minimum').textContent=formatUnits(BigInt(q.minBuyAmount),state.buy?m.decimals:6)+' '+(state.buy?m.symbol:'USDC');
    $('notional').textContent=state.buy?usd(amount):'See executable quote';
    const fees=q.fees?Object.values(q.fees).filter(Boolean):[];
    $('fee-preview').textContent=fees.length?fees.map(f=>f.token?.toLowerCase()===USDC.toLowerCase()?usd(formatUnits(BigInt(f.amount),6)):f.amount+' base units').join(' + '):'No separate API fee reported';
    $('gas-preview').textContent=q.totalNetworkFee?formatUnits(BigInt(q.totalNetworkFee),18)+' ETH':'Wallet estimates ETH gas';
    $('cost-note').textContent='Pool fees and price impact are reflected in output. Network gas is separate; a token approval can require additional gas.';
    status(`Review selling ${amount} ${state.buy?'USDC':m.symbol}. Minimum output is shown above. An exact-amount approval may be required before the swap.`);
  }else{
    const leverage=Number($('leverage').value),reduce=$('reduce').checked,type=$('order-type').value;
    if(leverage>m.maxLeverage)throw new Error('Leverage exceeds this market limit.');
    const [book,[meta,ctx],accountData,fees]=await Promise.all([info({type:'l2Book',coin:m.name}),info({type:'metaAndAssetCtxs',dex:'xyz'}),info({type:'clearinghouseState',user:state.account,dex:'xyz'}),info({type:'userFees',user:state.account})]);
    if(!current(s))throw new Error('Order inputs changed. Review again.');
    if(Date.now()-Number(book.time)>STALE_MS)throw new Error('Order book is stale. Review again after reconnecting.');
    const ref=Number(book.levels[state.buy?1:0]?.[0]?.px);if(!ref)throw new Error('No executable book liquidity.');
    const p=type==='limit'?limitPrice($('limit-price').value,m.szDecimals):cappedPrice(ref,state.buy,m.szDecimals),size=perpSize(amount,m.szDecimals);
    const notional=Number(size)*Number(p),existing=accountData.assetPositions.find(a=>a.position.coin===m.name&&Number(a.position.szi)!==0)?.position;
    const marketMeta=meta.universe.find(a=>a.name===m.name),context=ctx[meta.universe.findIndex(a=>a.name===m.name)];
    if(reduce&&(!existing||(Number(existing.szi)>0)===state.buy||Number(size)>Math.abs(Number(existing.szi))))throw new Error('Reduce-only must oppose an existing position and cannot exceed its size.');
    const tiers=meta.marginTables.find(([id])=>id===marketMeta.marginTableId)?.[1]?.marginTiers;
    const tier=[...(tiers||[])].reverse().find(t=>Number(t.lowerBound)<=notional+(existing?Number(existing.positionValue):0));
    if(!reduce&&tier&&leverage>tier.maxLeverage)throw new Error(`This position size allows at most ${tier.maxLeverage}× leverage.`);
    const feeRate=feeUpperRate(fees,state.deployerScale,marketMeta.growthMode),estimatedFee=feeRate==null?null:notional*feeRate;
    const required=reduce?0:notional/leverage+(estimatedFee||0);
    if(!existing&&!reduce&&required>Number(accountData.withdrawable))throw new Error(`Insufficient XYZ collateral. Estimated margin plus fee: ${usd(required)}. Fund the XYZ account first.`);
    const liquidation=existing||reduce?null:liquidationEstimate({price:Number(p),size:Number(size),leverage,isBuy:state.buy,tiers,fee:estimatedFee||0});
    state.accountData=accountData;state.accountTime=Date.now();state.fees=fees;
    state.quote={...s,created:Date.now(),leverage,existing:!!existing,order:{a:m.id,b:state.buy,p,s:size,r:reduce,t:{limit:{tif:type==='limit'?'Gtc':'Ioc'}}}};
    $('notional').textContent=usd(notional);$('fee-preview').textContent=estimatedFee==null?'Unavailable':'Up to ~'+usd(estimatedFee);
    $('gas-preview').textContent='No EVM gas for order signing';
    const signedFunding=notional*Number(context.funding)*(state.buy?1:-1);
    $('funding-preview').textContent=usd(Math.abs(signedFunding))+(signedFunding>=0?' pay / hour':' receive / hour');
    $('liq-preview').textContent=liquidation==null?(existing?'See existing position':'Unavailable'):usd(liquidation);
    $('cost-note').textContent='Fee uses your taker tier, XYZ deployer scale and growth mode; collateral/referral discounts may reduce it. Funding can change. Liquidation assumes a new isolated position, estimated entry and current margin tiers.';
    status(`Review ${state.buy?'LONG':'SHORT'} ${size} ${m.symbol}. ${reduce?'Reduce only.':leverage+'× isolated.'} ${type==='limit'?'Limit price':'IOC cap'} ${p}. ${existing&&!reduce?'Changing leverage affects the existing position in this market.':''}`);
    renderAccount();
  }
  $('submit').hidden=false;
}

async function submit(){
  const q=state.quote;if(!q||Date.now()-q.created>20000)throw new Error('Quote expired. Review again.');
  if(!current(q))throw new Error('Order context changed. Review again.');
  invalidate();await assertWallet(q.account);await chain(q.mode==='spot'?8453:42161);
  if(q.mode==='spot'){
    const balance=await publicClient.readContract({address:q.sellToken,abi:erc20Abi,functionName:'balanceOf',args:[q.account]});
    if(balance<BigInt(q.sellAmount))throw new Error('Insufficient token balance.');
    const allowance=await publicClient.readContract({address:q.sellToken,abi:erc20Abi,functionName:'allowance',args:[q.account,HOLDER]});
    if(allowance<BigInt(q.sellAmount)){
      status('Approve the exact sell amount in your wallet.');
      const hash=await state.wallet.writeContract({address:q.sellToken,abi:erc20Abi,functionName:'approve',args:[HOLDER,BigInt(q.sellAmount)]});
      status('Approval submitted: '+hash);
      const receipt=await publicClient.waitForTransactionReceipt({hash});if(receipt.status!=='success')throw new Error('Approval reverted.');
      status('Approval confirmed. Review again for a fresh executable quote.');return;
    }
    if(Date.now()-q.created>20000)throw new Error('Quote expired during wallet checks. Review again.');
    const value=BigInt(q.transaction.value||0);
    await publicClient.call({account:q.account,to:q.transaction.to,data:q.transaction.data,value});
    await assertWallet(q.account);status('Confirm the swap in your wallet.');
    const hash=await state.wallet.sendTransaction({to:q.transaction.to,data:q.transaction.data,value});
    status('Swap submitted: '+hash);
    const receipt=await publicClient.waitForTransactionReceipt({hash});if(receipt.status!=='success')throw new Error('Swap reverted: '+hash);
    const storedHistory=readStored('stockline.swaps',[]),history=Array.isArray(storedHistory)?storedHistory:[];writeStored('stockline.swaps',[{account:q.account,hash,time:Date.now(),label:`${q.sellToken===USDC?'Buy':'Sell'} ${q.market.symbol}`} ,...history].slice(0,200));
    status('Swap confirmed: '+hash);
  }else{
    if(!q.order.r){status('Confirm isolated leverage in your wallet.');checkResult(await state.exchange.updateLeverage({asset:q.market.id,isCross:false,leverage:q.leverage}));}
    await assertWallet(q.account);
    const results=checkResult(await state.exchange.order({orders:[q.order],grouping:'na'},{expiresAfter:Date.now()+20000}));
    status(orderMessage(results));
  }
  await refreshAccount();
}
function orderMessage(results){return results.map(s=>typeof s==='string'?s:s.filled?`Filled ${s.filled.totalSz} @ ${s.filled.avgPx}`:s.resting?`Order ${s.resting.oid} resting on venue.`:JSON.stringify(s)).join(' · ')||'Venue accepted the action.';}

function openManagement(kind,coin,oid){
  if(state.busy||state.mode!=='perps')return;
  state.management={kind,coin,oid,account:state.account};state.pendingManagement=null;
  $('manage-title').textContent=({close:'Close position',margin:'Adjust isolated margin',stop:'Set take-profit / stop-loss',cancel:'Cancel order'})[kind];
  $('manage-description').textContent=coin+' · XYZ mainnet · wallet signature required';
  for(const field of ['close','margin','stop'])$(field+'-fields').hidden=field!==kind;
  $('manage-preview').hidden=true;$('manage-submit').hidden=true;$('manage-status').textContent='Review fetches fresh venue state. Nothing is submitted until you sign.';$('manage-dialog').showModal();
}
async function reviewManagement(){
  state.pendingManagement=null;$('manage-submit').hidden=true;
  const intent={...state.management};if(!intent.account)throw new Error('Connect your wallet first.');
  await assertWallet(intent.account);await chain(42161);
  const m=state.markets.find(m=>m.name===intent.coin);if(!m)throw new Error('Market metadata unavailable. Refresh markets.');
  const data=await info({type:'clearinghouseState',user:intent.account,dex:'xyz'});
  const position=data.assetPositions.find(v=>v.position.coin===intent.coin)?.position;
  let action,description;
  if(intent.kind==='cancel'){
    const orders=await info({type:'frontendOpenOrders',user:intent.account,dex:'xyz'});
    if(!orders.some(o=>o.oid===intent.oid&&o.coin===intent.coin))throw new Error('Order is no longer open.');
    action={type:'cancel',params:{cancels:[{a:m.id,o:intent.oid}]}};description=`Cancel open order ${intent.oid} for ${intent.coin}. A fill may occur before cancellation reaches the venue.`;
  }else{
    if(!position||!Number(position.szi))throw new Error('Position is no longer open.');
    if(intent.kind==='margin'){
      if(position.leverage.type!=='isolated')throw new Error('Only isolated positions support this margin control.');
      const amount=strictUnits($('margin-amount').value,6),remove=$('margin-direction').value==='remove';
      if(amount>BigInt(Number.MAX_SAFE_INTEGER))throw new Error('Margin amount is too large.');
      if(!remove&&Number(amount)/1e6>Number(data.withdrawable))throw new Error('Insufficient available XYZ collateral.');
      action={type:'margin',params:{asset:m.id,isBuy:Number(position.szi)>0,ntli:Number(amount)*(remove?-1:1)}};
      description=`${remove?'Remove':'Add'} ${usd(Number(amount)/1e6)} collateral ${remove?'from':'to'} ${intent.coin}. ${remove?'Removing margin brings liquidation closer; the venue enforces minimum margin.':'Adding margin moves liquidation farther away.'}`;
    }else if(intent.kind==='close'){
      const book=await info({type:'l2Book',coin:m.name});if(Date.now()-Number(book.time)>STALE_MS)throw new Error('Book is stale. Reconnect first.');
      const isBuy=Number(position.szi)<0,price=Number(book.levels[isBuy?1:0]?.[0]?.px);if(!price)throw new Error('No executable liquidity.');
      const size=closeQuantity(position.szi,$('close-percent').value,m.szDecimals);
      action={type:'order',params:{orders:[{a:m.id,b:isBuy,p:cappedPrice(price,isBuy,m.szDecimals),s:size,r:true,t:{limit:{tif:'Ioc'}}}],grouping:'na'}};
      description=`Close ${size} ${m.symbol} with a reduce-only IOC order. Price cap ${action.params.orders[0].p}, 0.5% from current top of book. Partial execution is possible; check remaining position and exit orders.`;
    }else{
      const [meta,ctx]=await info({type:'metaAndAssetCtxs',dex:'xyz'});
      const index=meta.universe.findIndex(v=>v.name===m.name);if(index<0)throw new Error('Market no longer available.');
      const kind=$('stop-kind').value,order=triggerOrder(m,position,kind,$('stop-price').value,ctx[index].markPx);
      action={type:'order',params:{orders:[order],grouping:'na'}};
      description=`${kind==='sl'?'Stop-loss':'Take-profit'}: ${order.s} ${m.symbol}, trigger ${order.t.trigger.triggerPx}, reduce-only market exit. Trigger execution uses venue market-order protection, not a guaranteed exit price. Separate exits are not OCO.`;
    }
  }
  if(state.management?.coin!==intent.coin||state.management?.kind!==intent.kind||state.account!==intent.account||state.mode!=='perps')throw new Error('Management context changed. Review again.');
  state.pendingManagement={...intent,action,positionSize:position?.szi,created:Date.now()};
  $('manage-preview').textContent=description;$('manage-preview').hidden=false;$('manage-submit').hidden=false;$('manage-status').textContent='Review expires after 20 seconds. Signing submits a real mainnet action.';
}
async function submitManagement(){
  const pending=state.pendingManagement;state.pendingManagement=null;$('manage-submit').hidden=true;
  if(!pending||Date.now()-pending.created>20000)throw new Error('Review expired. Review this action again.');
  await assertWallet(pending.account);await chain(42161);
  if(pending.positionSize){
    const data=await info({type:'clearinghouseState',user:pending.account,dex:'xyz'});
    const current=data.assetPositions.find(v=>v.position.coin===pending.coin)?.position;
    if(!current||current.szi!==pending.positionSize)throw new Error('Position changed since review. Review the action again.');
  }
  if(Date.now()-pending.created>20000)throw new Error('Review expired. Review again.');
  const {type,params}=pending.action;
  const result=type==='margin'?await state.exchange.updateIsolatedMargin(params):type==='cancel'?await state.exchange.cancel(params):await state.exchange.order(params,{expiresAfter:Date.now()+20000});
  const statuses=checkResult(result);$('manage-status').textContent=orderMessage(statuses);status(orderMessage(statuses));await refreshAccount();
}

async function run(fn,{management=false}={}){
  if(state.busy)return;state.busy=true;
  const controls=[...document.querySelectorAll('button,input,select')].filter(el=>!el.disabled);
  controls.forEach(el=>el.disabled=true);$('manage-close').disabled=false;
  try{await fn();}catch(e){invalidate();if(management){state.pendingManagement=null;$('manage-submit').hidden=true;$('manage-status').textContent=describeError(e);}report(e);}
  finally{state.busy=false;controls.forEach(el=>el.disabled=false);if(state.mode==='spot')$('order-type').disabled=true;}
}

function mobile(view){document.querySelector('main').dataset.mobileView=view;document.querySelectorAll('[data-mobile]').forEach(b=>b.classList.toggle('active',b.dataset.mobile===view));}
function setMode(next){
  if(state.busy)return;
  state.mode=next;invalidate();clearAccount();resetCosts();$('spot').classList.toggle('active',next==='spot');$('perps').classList.toggle('active',next==='perps');
  $('network').textContent=next==='spot'?'Base mainnet':'Hyperliquid mainnet';$('venue').textContent=next==='spot'?'BASE / TOKENIZED EQUITIES':'HYPERLIQUID / XYZ';$('price-label').textContent=next==='spot'?'Reference NAV':'Mark price';$('execution').textContent=next==='spot'?'0x / Base':'Hyperliquid / XYZ';
  $('order-type').disabled=next==='spot';$('order-type').value='market';$('limit-wrap').hidden=true;
  for(const id of ['leverage-wrap','reduce-wrap','fund-link'])$(id).hidden=next==='spot';
  document.querySelector('.intervals').hidden=next==='spot';$('size-help').textContent=next==='spot'?'Settled in raw ERC-20 units':'Perpetual contract quantity';
  updateSide();load();
}
function updateSide(){
  $('buy').classList.toggle('active',state.buy);$('sell').classList.toggle('active',!state.buy);
  $('buy').textContent=state.mode==='spot'?'Buy':'Buy / Long';$('sell').textContent=state.mode==='spot'?'Sell':'Sell / Short';
  $('size-label').textContent=state.mode==='spot'?(state.buy?'Spend (USDC)':'Sell (raw tokens)'):'Size (contract quantity)';
}
function updateHealth(){
  const session=usSession();$('session').textContent=`US reference session: ${session.open?'scheduled open':'scheduled closed'} · ${session.time}${session.early?' · early close '+session.close:''}`;
  $('session').title='Scheduled NYSE hours and standard holidays. Exceptional closures are not covered. Not every XYZ market is a US equity.';
  if(!navigator.onLine){setConnection('Offline');invalidate();}
  const age=state.bookTime?Date.now()-state.bookTime:Infinity;
  $('book-age').textContent=state.mode==='spot'?'Swap quotes':Number.isFinite(age)?Math.floor(age/1000)+'s old':'Waiting';
  if(state.mode==='perps'&&age>STALE_MS){$('book-age').className='red';if(state.bookTime)setConnection('Stale data');}else $('book-age').className='';
  $('updated').textContent=state.metaTime?`Market data ${Math.floor((Date.now()-state.metaTime)/1000)}s old${state.accountTime?' · account '+Math.floor((Date.now()-state.accountTime)/1000)+'s old':''}`:'Waiting for live data';
  if(state.quote){const left=Math.max(0,Math.ceil((20000-Date.now()+state.quote.created)/1000));$('quote-expiry').textContent=`Review valid for ${left}s`;if(!left){invalidate();status('Review expired. Fetch a fresh quote to trade.');}}
  if(state.pendingManagement&&Date.now()-state.pendingManagement.created>20000){state.pendingManagement=null;$('manage-submit').hidden=true;$('manage-status').textContent='Review expired. Review again for current venue state.';}
}

$('connect').onclick=()=>run(connect);$('review').onclick=()=>run(review);$('submit').onclick=()=>run(submit);$('search').oninput=list;
$('spot').onclick=()=>setMode('spot');$('perps').onclick=()=>setMode('perps');$('refresh').onclick=load;$('retry').onclick=load;$('dismiss-error').onclick=()=>{$('error-banner').hidden=true;};$('account-refresh').onclick=()=>run(refreshAccount);
$('all-markets').onclick=()=>{state.favoritesOnly=false;$('all-markets').classList.add('active');$('favorites-filter').classList.remove('active');list();};
$('favorites-filter').onclick=()=>{state.favoritesOnly=true;$('all-markets').classList.remove('active');$('favorites-filter').classList.add('active');list();};
document.querySelectorAll('[data-interval]').forEach(b=>b.onclick=()=>{state.interval=b.dataset.interval;document.querySelectorAll('[data-interval]').forEach(i=>i.classList.toggle('active',i===b));loadCandles();});
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{state.tab=b.dataset.tab;document.querySelectorAll('[data-tab]').forEach(i=>i.setAttribute('aria-selected',String(i===b)));renderAccount();if(state.mode==='spot'&&state.tab==='portfolio'&&!state.spotPortfolioLoaded)refreshAccount();});
document.querySelectorAll('[data-mobile]').forEach(b=>b.onclick=()=>mobile(b.dataset.mobile));
for(const id of ['size','limit-price','leverage','reduce'])$(id).oninput=()=>{invalidate();resetCosts();};
$('order-type').onchange=()=>{invalidate();resetCosts();$('limit-wrap').hidden=$('order-type').value!=='limit';};
for(const id of ['buy','sell'])$(id).onclick=()=>{state.buy=id==='buy';invalidate();resetCosts();updateSide();};
$('manage-form').onsubmit=e=>{e.preventDefault();run(reviewManagement,{management:true});};$('manage-submit').onclick=()=>run(submitManagement,{management:true});
$('manage-close').onclick=()=>{$('manage-dialog').close();state.pendingManagement=null;};
$('manage-dialog').addEventListener('cancel',()=>{state.pendingManagement=null;});
for(const id of ['close-percent','margin-direction','margin-amount','stop-kind','stop-price'])$(id).oninput=()=>{state.pendingManagement=null;$('manage-submit').hidden=true;};
window.ethereum?.on?.('accountsChanged',()=>{invalidate();state.pendingManagement=null;state.management=null;$('manage-dialog').close();state.account=null;clearAccount();$('connect').textContent='Connect wallet ↗';status('Wallet account changed. Reconnect to continue.');});
window.ethereum?.on?.('chainChanged',invalidate);
window.addEventListener('offline',()=>{feed.stop();updateHealth();report(new Error('Network offline.'));});
window.addEventListener('online',()=>{if(state.mode==='perps'&&state.selected)feed.start(state.selected.name);load();});
document.addEventListener('visibilitychange',()=>{if(document.hidden)feed.stop();else if(state.mode==='perps'&&state.selected){feed.start(state.selected.name);loadBook();loadCandles();}});
setInterval(updateHealth,1000);
let failures=0,nextPoll=0;
setInterval(async()=>{
  if(state.mode!=='perps'||state.busy||state.polling||!state.selected||document.hidden||!navigator.onLine||Date.now()<nextPoll)return;
  state.polling=true;const g=state.generation;
  try{
    const [meta,ctx]=await info({type:'metaAndAssetCtxs',dex:'xyz'});if(g!==state.generation)return;
    for(const m of state.markets){const i=meta.universe.findIndex(v=>v.name===m.name);if(i<0)continue;m.price=ctx[i].markPx;m.change=(Number(ctx[i].markPx)/Number(ctx[i].prevDayPx)-1)*100;m.volume=ctx[i].dayNtlVlm;m.funding=ctx[i].funding;}
    state.metaTime=Date.now();renderTicker();list();failures=0;
    if(!state.quote){await loadCandles();if(state.account)await refreshAccount();}
  }catch(e){failures++;nextPoll=Date.now()+Math.min(120000,15000*2**failures);setConnection('Data retrying');$('updated').textContent='Market refresh failed; displaying last received data.';}
  finally{state.polling=false;}
},15000);
setMode('perps');updateHealth();
json('/api/status').then(s=>{if(!s.spotConfigured)status('Perpetuals connect directly. Spot needs a server-side 0x API key.');}).catch(report);
