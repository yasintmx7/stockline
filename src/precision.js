export function perpPrice(value, szDecimals) {
  if (!Number.isFinite(value) || value <= 0) throw new Error('Enter a valid positive price');
  const decimals=Math.max(0,6-szDecimals);
  const rounded=Number(Number(value.toPrecision(5)).toFixed(decimals));
  if(rounded<=0)throw new Error('Price is below this market precision');
  return String(rounded);
}
export function perpSize(value, decimals) {
  if(!/^\d+(\.\d+)?$/.test(value)) throw new Error('Invalid quantity');
  const [whole,fraction='']=value.split('.');
  if(fraction.length>decimals) throw new Error(`This market supports ${decimals} quantity decimals`);
  if(!Number.isFinite(Number(value))||Number(value)<=0)throw new Error('Quantity must be a finite positive number');
  return whole+(fraction?'.'+fraction:'');
}
