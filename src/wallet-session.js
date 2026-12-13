import {isAddress} from 'viem';
import {base} from 'viem/chains';

const chainId = '0x' + base.id.toString(16);
const baseConfig = {
  chainId, chainName:'Base', nativeCurrency:base.nativeCurrency,
  rpcUrls:['https://mainnet.base.org'], blockExplorerUrls:['https://basescan.org']
};
const request = (provider, method, params) => provider.request(params ? {method, params} : {method});
const address = accounts => Array.isArray(accounts) && isAddress(accounts[0] ?? '') ? accounts[0] : null;
function network(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}
export function walletMessage(error) {
  switch (Number(error?.code)) {
    case 4001: return 'Request declined. You can try again when ready.';
    case -32002: return 'A request is already open. Check your wallet for a pending prompt.';
    case 4100: return 'Unlock your wallet and allow Stockline to access an account.';
    case 4200: case -32601: return 'Your wallet does not support this request. Choose Base manually in your wallet.';
    case 4900: case 4901: return 'Wallet offline. Reopen your wallet and try again.';
    default: return String(error?.message??'').slice(0,180) || 'Wallet unavailable. Unlock it and try again.';
  }
}

export function installedWallets(announced, injected) {
  const rows = [], seen = new Set();
  for (const row of announced) {
    if (typeof row?.provider?.request !== 'function' || seen.has(row.provider)) continue;
    seen.add(row.provider);
    rows.push(row);
  }
  const legacy = Array.isArray(injected?.providers) && injected.providers.length ? injected.providers : [injected];
  for (const provider of legacy) {
    if (typeof provider?.request !== 'function' || seen.has(provider)) continue;
    const name = provider.isCoinbaseWallet ? 'Coinbase Wallet' : provider.isRabby ? 'Rabby' :
      provider.isBraveWallet ? 'Brave Wallet' : provider.isMetaMask ? 'MetaMask' : 'Browser wallet';
    if (name !== 'Browser wallet' && rows.some(r => r.info.name === name)) continue;
    seen.add(provider);
    rows.push({provider, info:{name}});
  }
  return rows.sort((a,b) => a.info.name.localeCompare(b.info.name));
}

// Only a wallet identifier is remembered. Always read account and chain from the provider.
export function walletKey(row) {
  return row.info.rdns ? 'rdns:' + row.info.rdns : 'legacy:' + row.info.name;
}

export function createSession(onChange) {
  let current = null, attempt = 0, revision = 0;
  let unbind = () => {};
  function publish(next) {
    const previous = current;
    if (previous && next && previous.provider === next.provider &&
        previous.account.toLowerCase() === next.account.toLowerCase() && previous.chain === next.chain) return;
    current = next;
    revision++;
    onChange(next, previous);
  }
  function disconnect() {
    attempt++;
    unbind();
    unbind = () => {};
    publish(null);
  }
  function listen(row) {
    const p = row.provider;
    let active = true;
    const listeners = {
      accountsChanged(accounts) {
        if (!active) return;
        const account = address(accounts);
        if (!account) disconnect();
        else publish({...current, account});
      },
      chainChanged(id) {
        if (active) publish({...current, chain:network(id)});
      },
      disconnect() { if (active) disconnect(); }
    };
    for (const [name, fn] of Object.entries(listeners)) p.on?.(name, fn);
    return () => {
      active = false;
      for (const [name, fn] of Object.entries(listeners)) p.removeListener?.(name, fn);
    };
  }
  async function connect(row, silent = false) {
    const id = ++attempt, p = row.provider;
    if (!silent) await request(p,'eth_requestAccounts');
    const [accounts, chain] = await Promise.all([request(p,'eth_accounts'),request(p,'eth_chainId')]);
    if (id !== attempt) return false;
    const account = address(accounts);
    if (!account || !network(chain)) {
      if (silent) return false;
      throw Error('Unlock your wallet and select a connected account.');
    }
    unbind();
    publish({...row, account, chain:network(chain)});
    unbind = listen(row);
    return true;
  }
  async function sync() {
    if (!current) return;
    const before = current;
    const [accounts, chain] = await Promise.all([request(before.provider,'eth_accounts'),request(before.provider,'eth_chainId')]);
    if (before !== current) return;
    const account = address(accounts);
    if (!account) disconnect();
    else publish({...before, account, chain:network(chain)});
  }
  async function switchBase() {
    if (!current) throw Error('Connect a wallet first.');
    const {provider,account} = current;
    const check = () => {
      if (current?.provider !== provider || current.account !== account) throw Error('Wallet changed. Check your account and retry.');
    };
    const switchChain = () => request(provider,'wallet_switchEthereumChain',[{chainId}]);
    try { await switchChain(); }
    catch (error) {
      if (Number(error?.code) !== 4902 && Number(error?.data?.originalError?.code) !== 4902) throw error;
      check();
      await request(provider,'wallet_addEthereumChain',[baseConfig]);
      check();
      if (network(await request(provider,'eth_chainId')) !== base.id) { check(); await switchChain(); }
    }
    check();
    await sync();
    check();
    if (current.chain !== base.id) throw Error('Choose Base (8453) in your wallet and retry.');
  }
  async function assertBase(account, expectedRevision) {
    await sync();
    if (!current || current.account !== account || revision !== expectedRevision)
      throw Error('Wallet changed. Review again.');
    if (current.chain !== base.id) throw Error('Switch to Base before reviewing.');
    return current.provider;
  }
  return {connect, disconnect, sync, switchBase, assertBase, cancelConnect(){attempt++;}, get revision(){return revision;}};
}
