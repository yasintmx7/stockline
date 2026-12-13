import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createSession,installedWallets,walletKey,walletMessage} from './wallet-session.js';

const alice='0x'+'1'.repeat(40), bob='0x'+'2'.repeat(40);
function wallet(name='Test',chain='0x2105'){
  const provider=Object.assign(new EventEmitter(),{
    accounts:[alice],chain,calls:[],
    async request({method,params}){
      this.calls.push(method);
      if(method==='eth_chainId')return this.chain;
      if(method==='eth_accounts'||method==='eth_requestAccounts')return this.accounts;
      if(method==='wallet_switchEthereumChain'){
        assert.equal(params[0].chainId,'0x2105');
        if(this.switchError)throw this.switchError;
        if(!this.ignoreSwitch){this.chain=params[0].chainId;this.emit('chainChanged',this.chain);}
        return null;
      }
      if(method==='wallet_addEthereumChain'){
        assert.equal(params[0].chainId,'0x2105');
        this.switchError=null;
        return null;
      }
      throw Error('Unexpected wallet method '+method);
    }
  });
  return {info:{name,rdns:'test.'+name},provider};
}
function setup(){
  const changes=[];
  const session=createSession(row=>changes.push(row));
  return {session,changes};
}
test('wallet discovery deduplicates injected providers and preserves multiple wallet choices',()=>{
  const a=wallet('Alpha'), b=wallet('Beta');
  b.provider.isCoinbaseWallet=true;b.provider.isMetaMask=true;
  const rows=installedWallets([a,a],{providers:[a.provider,b.provider]});
  assert.deepEqual(rows.map(r=>r.info.name),['Alpha','Coinbase Wallet']);
  assert.equal(walletKey(rows[0]),'rdns:test.Alpha');
  assert.equal(installedWallets([],null).length,0);
});
test('tab restoration checks granted accounts without prompting or requesting a switch',async()=>{
  const {session,changes}=setup(), w=wallet('test','0x1');
  assert.equal(await session.connect(w,true),true);
  assert.deepEqual(w.provider.calls,['eth_accounts','eth_chainId']);
  assert.equal(changes[0].chain,1);
  await assert.rejects(session.assertBase(alice,session.revision),/Switch to Base/);
  assert.equal(w.provider.calls.includes('wallet_switchEthereumChain'),false);
});
test('a locked wallet stays disconnected on reload',async()=>{
  const {session,changes}=setup(), w=wallet();
  w.provider.accounts=[];
  assert.equal(await session.connect(w,true),false);
  assert.deepEqual(changes,[]);
  await assert.rejects(session.connect(w),/Unlock/);
});
test('an account change invalidates the quote even after returning to the original address',async()=>{
  const {session,changes}=setup(),w=wallet();await session.connect(w);
  const rev=session.revision;
  w.provider.emit('accountsChanged',[bob]);
  assert.equal(changes.at(-1).account,bob);
  w.provider.emit('accountsChanged',[alice]);
  await assert.rejects(session.assertBase(alice,rev),/Wallet changed/);
  assert.equal(await session.assertBase(alice,session.revision),w.provider);
  w.provider.emit('accountsChanged',[]);
  assert.equal(changes.at(-1),null);
  assert.equal(w.provider.listenerCount('chainChanged'),0);
});
test('an unannounced chain change is detected at review',async()=>{
  const {session,changes}=setup(),w=wallet();await session.connect(w);
  w.provider.chain='0xa';
  await assert.rejects(session.assertBase(alice,session.revision),/Wallet changed/);
  assert.equal(changes.at(-1).chain,10);
});
test('a wallet that requires adding Base gets a second switch request after addition',async()=>{
  const {session,changes}=setup(),w=wallet('test','0x1');await session.connect(w);
  w.provider.switchError={code:4902};
  await session.switchBase();
  assert.equal(changes.at(-1).chain,8453);
  assert.deepEqual(w.provider.calls.filter(m=>m.startsWith('wallet_')),['wallet_switchEthereumChain','wallet_addEthereumChain','wallet_switchEthereumChain']);
});
test('rejected switches and ignored switches do not enable review',async()=>{
  const {session,changes}=setup(),w=wallet('test','0x1');await session.connect(w);
  w.provider.switchError={code:4001};
  await assert.rejects(session.switchBase(),e=>walletMessage(e).includes('declined'));
  assert.ok(!w.provider.calls.includes('wallet_addEthereumChain'));
  w.provider.switchError=null;w.provider.ignoreSwitch=true;
  await assert.rejects(session.switchBase(),/Choose Base/);
  assert.equal(changes.at(-1).chain,1);
  assert.match(walletMessage({code:-32002}),/pending/);
});
test('changing providers detaches old events even if both wallets return the same address',async()=>{
  const {session,changes}=setup(),a=wallet('first'),b=wallet('second');
  await session.connect(a);const rev=session.revision;
  await session.connect(b);
  a.provider.emit('disconnect');a.provider.emit('accountsChanged',[bob]);
  assert.equal(changes.at(-1).provider,b.provider);
  await assert.rejects(session.assertBase(alice,rev),/Wallet changed/);
  b.provider.emit('disconnect');assert.equal(changes.at(-1),null);
});
test('late connection responses cannot replace a newer choice or undo a disconnect',async()=>{
  const {session,changes}=setup(), a=wallet('first'),b=wallet('second');
  let resolve;
  const gate=new Promise(r=>{resolve=r;});
  const original=a.provider.request.bind(a.provider);
  a.provider.request=async req=>{await gate;return original(req);};
  const pending=session.connect(a,true);
  await session.connect(b);session.disconnect();resolve();
  assert.equal(await pending,false);
  assert.deepEqual(changes.map(c=>c?.info.name),['second',undefined]);
});
