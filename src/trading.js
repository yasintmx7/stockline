import { perpPrice, perpSize } from './precision.js';

export function limitPrice(text, szDecimals) {
  const decimals=Math.max(0,6-szDecimals);
  const cleaned=String(text).replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'');
  strictUnits(cleaned,decimals);
  const value=Number(cleaned);
  if(!Number.isFinite(value)||value>Number.MAX_SAFE_INTEGER)throw new Error('Price is outside supported bounds.');
  if(!Number.isInteger(value)&&Number(value.toPrecision(5))!==value)throw new Error('Price exceeds the venue limit of five significant figures.');
  return value.toFixed(decimals).replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'');
}

export function cappedPrice(reference,isBuy,szDecimals,slippage=.005) {
  const boundary=Number(reference)*(isBuy?1+slippage:1-slippage);
  if(!Number.isFinite(boundary)||boundary<=0)throw new Error('No valid execution price is available.');
  const precision=Math.max(0,Math.min(6-szDecimals,4-Math.floor(Math.log10(boundary))));
  const scale=10**precision;
  const rounded=(isBuy?Math.floor(boundary*scale):Math.ceil(boundary*scale))/scale;
  if(!rounded)throw new Error('Execution price is below market precision.');
  return rounded.toFixed(precision).replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'');
}

export function strictUnits(text, decimals) {
  if (!/^\d+(\.\d+)?$/.test(text)) throw new Error('Enter a positive decimal amount.');
  const [whole, fraction = ''] = text.split('.');
  if (fraction.length > decimals) throw new Error(`Use at most ${decimals} decimal places.`);
  const raw = BigInt(whole) * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, '0') || '0');
  if (raw <= 0n) throw new Error('Amount must be greater than zero.');
  return raw;
}

export function closeQuantity(signedSize, percent, decimals) {
  const size = strictUnits(String(signedSize).replace(/^-/, ''), decimals);
  const pct = Number(percent);
  if (!Number.isInteger(pct) || pct <= 0 || pct > 100) throw new Error('Choose a close percentage from 1 to 100.');
  const raw = size * BigInt(pct) / 100n;
  if (!raw) throw new Error('Partial close is below the minimum quantity. Choose a larger percentage.');
  const unit = 10n ** BigInt(decimals);
  return (raw / unit).toString() + (decimals ? '.' + (raw % unit).toString().padStart(decimals, '0') : '');
}

export function triggerOrder(market, position, kind, triggerText, mark) {
  const isLong = Number(position.szi) > 0;
  if (!['tp', 'sl'].includes(kind)) throw new Error('Choose take-profit or stop-loss.');
  const triggerPx = limitPrice(triggerText, market.szDecimals);
  if (!(Number(mark) > 0)) throw new Error('A fresh mark price is required.');
  const above = (isLong && kind === 'tp') || (!isLong && kind === 'sl');
  if (above ? Number(triggerPx) <= Number(mark) : Number(triggerPx) >= Number(mark)) {
    throw new Error(`${kind === 'tp' ? 'Take-profit' : 'Stop-loss'} must be ${above ? 'above' : 'below'} the current mark price for this position.`);
  }
  const isBuy = !isLong;
  return {
    a: market.id, b: isBuy, r: true,
    s: perpSize(String(position.szi).replace(/^-/, ''), market.szDecimals),
    p: perpPrice(Number(triggerPx) * (isBuy ? 1.005 : 0.995), market.szDecimals),
    t: { trigger: { isMarket: true, triggerPx, tpsl: kind } },
  };
}

// Isolated NEW position only. Iterates margin tiers at the liquidation notional.
export function liquidationEstimate({ price, size, leverage, isBuy, tiers, fee = 0 }) {
  if (!(price > 0 && size > 0 && leverage > 0) || !tiers?.length) return null;
  const side = isBuy ? 1 : -1;
  const collateral = price * size / leverage - fee;
  if (collateral <= 0) return null;
  const sorted = [...tiers].sort((a, b) => Number(a.lowerBound) - Number(b.lowerBound));
  let deduction = 0;
  for (let i = 0; i < sorted.length; i++) {
    const tier = sorted[i], rate = 1 / (2 * Number(tier.maxLeverage));
    if (i) deduction += Number(tier.lowerBound) * (rate - 1 / (2 * Number(sorted[i - 1].maxLeverage)));
    const liquidation = (price * size * side - collateral - deduction) / (size * (side - rate));
    const notional = Math.max(0, liquidation) * size;
    const upper = Number(sorted[i + 1]?.lowerBound ?? Infinity);
    if (notional >= Number(tier.lowerBound) && notional < upper) return Math.max(0, liquidation);
  }
  return null;
}

export function feeUpperRate(userFees, deployerScale, growthMode) {
  if (!userFees || !Number.isFinite(Number(deployerScale))) return null;
  const base = Number(userFees.userCrossRate);
  const scale = Number(deployerScale);
  if (!Number.isFinite(base) || base < 0 || scale < 0) return null;
  // Uses taker rate for GTC too, because GTC can immediately cross. Additional
  // referral / aligned collateral discounts can reduce the actual fee.
  return base * (scale < 1 ? 1 + scale : 2 * scale) * (growthMode === 'enabled' ? 0.1 : 1);
}

export function describeError(error) {
  const text = String(error?.shortMessage || error?.message || error);
  if (/4001|rejected|denied/i.test(text)) return 'Wallet request declined. Nothing further was submitted. Check account history if an earlier step was already signed.';
  if (/429|rate.limit/i.test(text)) return 'The venue is rate limiting requests. Live data will retry with backoff.';
  if (/insufficient|margin|collateral/i.test(text)) return `Not enough balance or margin, or the venue rejected the margin setting. ${text.slice(0, 220)}`;
  if (/fetch|network|timeout|abort/i.test(text)) return 'Connection interrupted. Data may be stale. A submitted transaction may still complete: check account history before retrying.';
  return text.slice(0, 500);
}

export function checkResult(result) {
  if (result.status !== 'ok') throw new Error(typeof result.response === 'string' ? result.response : 'Venue rejected the action.');
  const statuses = result.response?.data?.statuses;
  const errors = statuses?.filter(s => typeof s === 'object' && s?.error).map(s => s.error) || [];
  if (errors.length) throw new Error(errors.join('; ') + ' Check open orders for any other accepted actions.');
  return statuses || [];
}
