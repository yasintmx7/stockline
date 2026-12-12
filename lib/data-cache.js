export function createDataCache({max=1000}={}){
  const rows=new Map(),pending=new Map();
  return async function cached(key,ttl,fn){
    const row=rows.get(key);if(row&&Date.now()<row.until)return row.value;
    if(pending.has(key))return pending.get(key);
    const request=Promise.resolve().then(fn).then(value=>{if(rows.size>=max)rows.delete(rows.keys().next().value);rows.set(key,{value,until:Date.now()+ttl});return value;}).finally(()=>pending.delete(key));
    pending.set(key,request);return request;
  };
}
export function normalizeCandles(rows){
  const valid=new Map();
  for(const row of rows||[]){if(!Array.isArray(row)||row.length<6)continue;const [t,o,h,l,c,v]=row.map(Number);if(![t,o,h,l,c,v].every(Number.isFinite)||t<=0||Math.min(o,h,l,c)<=0||v<0||h<Math.max(o,c,l)||l>Math.min(o,c,h))continue;valid.set(t,{t:t*1000,o,h,l,c,v});}
  return [...valid.values()].sort((a,b)=>a.t-b.t);
}
