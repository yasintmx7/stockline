import {installedWallets,walletKey,walletMessage} from './wallet-session.js';
import {destinations} from '../lib/lifi-validation.js';

const sessionKey='stockline.selectedWallet';
const chainName=id=>id===8453?'Base':destinations.find(d=>d.id===id)?.name ||
  ({56:'BNB Chain',84532:'Base Sepolia',11155111:'Sepolia'}[id] || (id?'Chain '+id:'Unknown network'));

export function initWalletUI({state,session,esc,refreshAccount,toast,formatUnits,USDC,selectNetwork}){
 const $=id=>document.getElementById(id), providers=new Map();
 const dialog=$('wallet-dialog'), content=$('wallet-content');
 let receive=false,mode='wallet',pending='',message='',restoreTimer,operation=0;
 const installed=()=>installedWallets(providers.values(),window.ethereum);
 function providerIcon(info){const src=info?.icon;const valid=typeof src==='string'&&src.length<=262144&&/^data:image\/(?:png|jpeg|webp|gif|svg\+xml)(?:;[^,]*)?,/i.test(src);const fallback='<svg class="wallet-brand-fallback" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="3" y="5" width="18" height="15" rx="3"/><path d="M3 9h18m-5 5h3"/></svg>';return '<span class="wallet-brand-icon" aria-hidden="true">'+(valid?'<img alt="" src="'+esc(src)+'" decoding="async">'+fallback:fallback)+'</span>';}
 async function copy(){if(!state.account)return;try{await navigator.clipboard.writeText(state.account);toast('Wallet address copied');}catch{toast('Copy the address shown in the wallet panel');}}

 function remember(row){
   try{
     if(row)sessionStorage.setItem(sessionKey,walletKey(row));
     else sessionStorage.removeItem(sessionKey);
   }catch{}
 }
 function restore(){
   if(state.account||pending||dialog.open)return;
   let key;
   try{key=sessionStorage.getItem(sessionKey);}catch{return;}
   if(!key)return;
   const matches=installed().filter(row=>walletKey(row)===key);
   if(matches.length===1)void session.connect(matches[0],true).catch(()=>{});
 }
 function discovered(){
   if(dialog.open&&!pending&&(!state.account||mode==='choose'))render();
   clearTimeout(restoreTimer);
   restoreTimer=setTimeout(restore,250);
 }
 function discover(){
   window.dispatchEvent(new Event('eip6963:requestProvider'));
   discovered();
 }
 window.addEventListener('eip6963:announceProvider',({detail})=>{
   const {info,provider}=detail||{};
   if(!info?.uuid||typeof info.name!=='string'||typeof provider?.request!=='function'||providers.has(info.uuid))return;
   providers.set(info.uuid,{info,provider});
   discovered();
 });
 window.addEventListener('ethereum#initialized',discovered);
 window.addEventListener('focus',()=>{
   if(state.account&&!pending&&!state.busy)void session.sync().catch(()=>{});
   else if(!state.account)discover();
 });
 async function perform(label,action,success){
   if(pending||state.busy)return;
   const id=++operation;
   pending=label;message='';render();
   const timer=setTimeout(()=>{
     if(operation!==id)return;
     operation++;
     session.cancelConnect();
     pending='';
     message='Still waiting. Check open requests in your wallet before trying again.';
     render();
   },60000);
   try{await action();if(id===operation)success?.();}
   catch(e){if(id===operation)message=walletMessage(e);}
   finally{clearTimeout(timer);if(id===operation){pending='';render();}}
 }
 function switchNetwork(){
   if(!dialog.open)open('networks');
   return perform('Confirm the switch to Base in your wallet.',()=>session.switchBase(),()=>{
     dialog.close();toast('Wallet switched to Base');
   });
 }
 function networkPanel(){
   $('wallet-title').textContent='Choose network';
   const wrong=state.account&&state.walletChain!==8453;
   const wallet=state.account?'Wallet · '+esc(chainName(state.walletChain)):'Wallet disconnected';
   content.innerHTML=`<div class="network-current"><span>${wallet}</span>${wrong?'<button id="switch-base">Switch to Base</button>':!state.account?'<button id="connect-network">Connect wallet</button>':''}</div>
    <h3 class="network-group">Swap on Base</h3>
    <button class="chain-row" data-chain="8453" aria-pressed="${!state.bridge}"><b>Base</b><small>Swap · ETH for gas</small></button>
    <h3 class="network-group">Bridge from Base</h3>
    <div class="network-list">${destinations.map(d=>`<button class="chain-row" data-chain="${d.id}" aria-pressed="${!!state.bridge&&String(d.id)===$('destination').value}"><b>${esc(d.name)}</b><small>${[d.usdc&&'USDC',d.weth&&'ETH'].filter(Boolean).join(' · ')}</small></button>`).join('')}</div>
    <p class="wallet-fine">Choosing a destination keeps your wallet on the source network. All transfers start on Base.</p>`;
   $('switch-base')?.addEventListener('click',switchNetwork);
   $('connect-network')?.addEventListener('click',()=>open());
   content.querySelectorAll('[data-chain]').forEach(button=>button.onclick=()=>{
     if(pending||state.busy)return;
     dialog.close();selectNetwork(Number(button.dataset.chain));
   });
 }
 function picker(){
   $('wallet-title').textContent=state.account?'Change wallet':'Connect your wallet';
   const rows=installed();
   content.innerHTML=`<p class="wallet-lead">Choose a wallet to use with Stockline.</p>
     <div class="wallet-providers">${rows.map((row,i)=>`<button data-provider="${i}" type="button">${providerIcon(row.info)}<span class="provider-name">${esc(row.info.name)}</span>${row.provider===state.provider?'Connected':'→'}</button>`).join('')}</div>
     ${!rows.length?`<div class="wallet-no-provider"><b>No wallet detected</b><p>On mobile, paste the Stockline link into your wallet’s browser. On desktop, unlock your wallet extension and check again.</p><button id="copy-site">Copy Stockline link</button></div>`:''}
     <div class="wallet-picker-tools"><button id="wallet-detect">Check again</button>${state.account?'<button id="wallet-back">Back to account</button>':'<a class="wallet-guide" href="#/docs/wallet" id="wallet-help">Wallet help</a>'}</div>
     <p class="wallet-fine">Connecting shares your address. Every transaction requires your confirmation.</p>`;
   content.querySelectorAll('.wallet-brand-icon img').forEach(img=>{
     const fail=()=>img.remove();img.addEventListener('error',fail,{once:true});if(img.complete&&!img.naturalWidth)fail();
   });
   content.querySelectorAll('[data-provider]').forEach(button=>button.onclick=()=>{
     const row=rows[Number(button.dataset.provider)];
     if(row.provider===state.provider){open();return;}
     void perform('Confirm in '+row.info.name+'…',async()=>{
       if(!await session.connect(row))throw Error('Wallet connection changed. Try again.');
     },()=>{mode='wallet';receive=false;if(state.walletChain===8453){dialog.close();toast('Wallet connected');}});
   });
   $('wallet-detect').onclick=()=>{message='';discover();};
   $('wallet-back')?.addEventListener('click',()=>open());
   $('wallet-help')?.addEventListener('click',()=>dialog.close());
   $('copy-site')?.addEventListener('click',async()=>{
     const url=location.origin+location.pathname+'#/trade';
     try{await navigator.clipboard.writeText(url);message='Link copied. Open it in your wallet browser.';}
     catch{message=url;}
     render();
   });
 }
 function accountPanel(){
  $('wallet-title').textContent=receive?'Receive on Base':'Your wallet';const usdc=state.balances.get(USDC),raw=usdc?.raw;
  const token=raw==null?'—':Number(formatUnits(raw,6)).toLocaleString('en-US',{maximumFractionDigits:4});
  const eth=state.eth==null?'—':Number(formatUnits(state.eth,18)).toLocaleString('en-US',{maximumFractionDigits:8});
  $('wallet-content').innerHTML='<div class="wallet-connected"><span class="wallet-identicon" aria-hidden="true">↳</span><div><b>'+esc(state.account.slice(0,8)+'…'+state.account.slice(-6))+'</b><small>'+esc(state.walletName)+' · '+esc(chainName(state.walletChain))+'</small></div><span class="wallet-online">●</span></div>'+(receive?'<div class="receive-address"><span>YOUR BASE WALLET ADDRESS</span><code>'+esc(state.account)+'</code><button id="wallet-copy-receive">Copy address</button><p>Use the Base network. Assets sent on another chain will not appear in this Base account.</p></div>':'<div class="wallet-balance-grid"><div><small>USDC on Base</small><b>'+token+'</b><span>USDC</span></div><div><small>Base gas balance</small><b>'+eth+'</b><span>ETH on Base</span></div></div>')+'<div class="wallet-actions"><button id="wallet-copy">Copy address</button><button id="wallet-receive">'+(receive?'← Overview':'↓ Receive')+'</button><button id="wallet-refresh">↻ Refresh</button></div><button class="wallet-link" id="wallet-change">Change wallet</button><div class="wallet-account-links"><a href="#/portfolio" id="wallet-portfolio">View your account </a><a href="https://basescan.org/address/'+esc(state.account)+'" target="_blank" rel="noreferrer">View on BaseScan </a></div><p class="wallet-refresh-time">'+(state.accountTime?'Balances read '+new Date(state.accountTime).toLocaleTimeString():'Balances unavailable · use Refresh')+'</p><button id="wallet-disconnect">Disconnect from Stockline</button><p class="wallet-fine">Disconnecting ends this local session. Existing onchain approvals stay active.</p>';
  $('wallet-copy').onclick=copy;$('wallet-copy-receive')?.addEventListener('click',copy);$('wallet-receive').onclick=()=>{receive=!receive;render();};$('wallet-refresh').onclick=()=>perform('Refreshing Base balances…',refreshAccount);$('wallet-portfolio').onclick=()=>$('wallet-dialog').close();
   $('wallet-change').onclick=()=>open('choose');
   $('wallet-disconnect').onclick=()=>{
     session.disconnect();dialog.close();toast('Disconnected from Stockline');
   };
   if(state.walletChain!==8453){
     content.insertAdjacentHTML('afterbegin','<button id="switch-base" class="wallet-switch">Switch to Base</button>');
     $('switch-base').onclick=switchNetwork;
   }
 }
 function render(){
   const wrong=state.account&&state.walletChain!==8453;
   const label=wrong?chainName(state.walletChain):'Base';
   document.querySelectorAll('[data-network]').forEach(button=>{
     button.querySelector('span').textContent=label;
     button.classList.toggle('off-base',!!wrong);
     button.setAttribute('aria-label','Choose network · '+label);
   });
   $('wallet-warning').hidden=!wrong;
   $('wallet-warning').textContent=wrong?'Wallet on '+label+'. Switch to Base to continue.':'';
   if(!dialog.open)return;
   const choosing=mode!=='networks'&&(!state.account||mode==='choose');
   dialog.classList.toggle('wallet-picker-mode',choosing);
   $('wallet-message').textContent=pending||message;
   $('wallet-message').hidden=!pending&&!message;
   $('wallet-message').classList.toggle('pending',!!pending);
   if(mode==='networks')networkPanel();
   else if(choosing)picker();
   else accountPanel();
   if(pending)content.querySelectorAll('button').forEach(b=>b.disabled=true);
 }
 function open(next='wallet',showAddress=false){
   if(state.busy)return;
   if(!pending)session.cancelConnect();
   mode=next;receive=showAddress;message='';
   if(!dialog.open)dialog.showModal();
   if(!state.account||next==='choose')discover();
   render();
 }
 $('wallet-close').onclick=()=>dialog.close();
 dialog.addEventListener('click',event=>{
   if(event.target!==dialog)return;
   const r=dialog.getBoundingClientRect();
   if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();
 });
 document.querySelectorAll('[data-network]').forEach(b=>b.onclick=()=>open('networks'));
 discover();render();
 return {open,render,remember,switchNetwork,openReceive:()=>open('wallet',true)};
}
