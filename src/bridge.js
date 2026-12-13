import {bridgeAsset,bridgeProviders,destinations} from '../lib/lifi-validation.js';

export function initBridge({$,state,usdToken,nativeToken,resetQuote,updateSide,stored,save,json,esc}){
  const chain=$('destination'),asset=$('bridge-asset'),provider=$('route-provider');
  const swapOptions=provider.innerHTML;
  const historyKey='stockline.base.bridges';
  const labels={across:'Across',polymerStandard:'Polymer (Standard)'};
  const destination=()=>destinations.find(d=>d.id===Number(chain.value));
  const token=()=>asset.value==='ETH'?nativeToken:usdToken;
  const active=()=>Boolean(state.bridge);
  function trade(){
    if(!active())return {sell:state.payToken,buy:state.receiveToken,toChain:8453};
    const sell=token(),dest=destination();
    return {sell,buy:{...sell,contract_address:bridgeAsset(dest.id,sell.contract_address),network:dest.name},toChain:dest.id};
  }
  function configure(changeAsset=false){
    const dest=destination();
    if(!changeAsset){
      const previous=asset.value;
      const symbols=[...(dest.usdc?['USDC']:[]),...(dest.weth?['ETH']:[])];
      asset.replaceChildren(...symbols.map(symbol=>new Option(symbol,symbol)));
      if(symbols.includes(previous))asset.value=previous;
      if(previous!==asset.value)$('size').value='';
    }
    const sell=token();
    const routes=bridgeProviders(dest.id,sell.contract_address);
    provider.replaceChildren(new Option('Auto · LI.FI','auto'),...routes.map(id=>new Option(labels[id],id)));
    $('bridge-output').textContent=sell.symbol+' · '+dest.name;
    if(changeAsset)$('size').value='';
    resetQuote();updateSide();
  }
  function setMode(bridge){
    if(active()===bridge||state.busy)return;
    state.bridge=bridge;
    $('trade-panel').classList.toggle('is-bridge',bridge);
    $('mode-bridge').setAttribute('aria-pressed',String(bridge));
    $('mode-swap').setAttribute('aria-pressed',String(!bridge));
    for(const id of ['bridge-settings','bridge-asset','bridge-output'])$(id).hidden=!bridge;
    for(const id of ['choose-input','choose-output','reverse-pair','ticket-market'])$(id).hidden=bridge;
    $('size').value='';
    if(bridge)configure();
    else{provider.innerHTML=swapOptions;resetQuote();updateSide();}
    render();
  }
  chain.replaceChildren(...destinations.map(d=>new Option(d.name,String(d.id))));
  chain.onchange=()=>configure();
  asset.onchange=()=>configure(true);
  $('mode-swap').onclick=()=>setMode(false);
  $('mode-bridge').onclick=()=>setMode(true);

  function record(q,hash,phase){
    const item={hash,account:q.account,toChain:q.toChain,symbol:q.sell.symbol,phase};
    save(historyKey,[item,...stored(historyKey,[]).filter(r=>r.hash!==hash)].slice(0,100));
    render();
  }
  function render(){
    const panel=$('bridge-history');
    const rows=stored(historyKey,[]).filter(r=>state.account&&r.account===state.account&&/^0x[\da-f]{64}$/i.test(r.hash)).slice(0,5);
    panel.hidden=!rows.length||!active();
    if(panel.hidden){panel.replaceChildren();return;}
    panel.innerHTML='<b>Recent bridges</b>'+rows.map(r=>{
      const dest=destinations.find(d=>d.id===r.toChain);
      return '<div><a target="_blank" rel="noreferrer" href="https://basescan.org/tx/'+r.hash+'">'+esc(r.symbol)+' → '+esc(dest?.name)+' · '+r.hash.slice(0,8)+'…</a><button data-check="'+r.hash+'">Check status</button></div><small>'+esc(r.phase)+'</small>';
    }).join('');
    panel.querySelectorAll('[data-check]').forEach(button=>button.onclick=async()=>{
      const row=rows.find(r=>r.hash===button.dataset.check);
      button.disabled=true;
      try{
        const data=await json('/api/lifi?'+new URLSearchParams({txHash:row.hash,toChain:row.toChain}));
        const phase=data.status==='DONE'?({COMPLETED:'Delivered',REFUNDED:'Refunded',PARTIAL:'Partial delivery'}[data.substatus]||'Completed · check destination'):
          data.status==='FAILED'?'Transfer failed · check receipt':data.status==='PENDING'?'Delivery pending':'Awaiting transfer status';
        save(historyKey,stored(historyKey,[]).map(r=>r.hash===row.hash?{...r,phase}:r));
        render();
      }catch{button.textContent='Retry status';button.disabled=false;}
    });
  }
  function selectNetwork(id){
    if(state.busy)return;
    if(id===8453){setMode(false);return;}
    if(!destinations.some(d=>d.id===id))return;
    if(active()&&destination().id===id)return;
    chain.value=String(id);
    if(active())configure();
    else setMode(true);
  }
  return {trade,active,setMode,selectNetwork,render,record};
}
