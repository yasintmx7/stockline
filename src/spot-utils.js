export function strictUnits(text,decimals){
  if(!Number.isInteger(decimals)||decimals<0||decimals>36||!/^\d+(\.\d+)?$/.test(text))throw new Error('Enter a valid positive amount.');
  const [whole,fraction='']=text.split('.');if(fraction.length>decimals)throw new Error(`Use at most ${decimals} decimal places.`);
  const raw=BigInt(whole)*10n**BigInt(decimals)+BigInt(fraction.padEnd(decimals,'0')||'0');
  if(raw<=0n||raw>2n**256n-1n)throw new Error('Amount must be positive and within token bounds.');return raw;
}
export function describeError(e){
  const message=String(e?.shortMessage||e?.message||e);
  if(/4001|rejected|denied/i.test(message))return 'Wallet request declined. Check transaction history if an earlier step was already signed.';
  if(/429|rate limit/i.test(message))return 'The data provider is busy. Wait a moment and retry, or select Direct routing.';
  if(/insufficient funds/i.test(message))return 'Insufficient funds. You need the sell token and Base ETH for gas.';
  if(/fetch|network|timeout|abort/i.test(message))return 'Connection interrupted. A submitted transaction may still confirm. Check its receipt before retrying.';
  return message.slice(0,500);
}
export function navState(token,now=Date.now()){
  const timestamp=Date.parse(token.nav_price_updated_at);
  const fresh=Number.isFinite(timestamp)&&timestamp<=now+60000&&now-timestamp<=3600000&&Number(token.nav_price)>0;
  return {fresh,timestamp};
}
