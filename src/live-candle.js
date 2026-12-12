export function observePrice(rows,price,timestamp,intervalMs){
  if(!Number.isFinite(price)||price<=0||!Number.isFinite(timestamp)||!intervalMs)return rows;
  const time=Math.floor(timestamp/intervalMs)*intervalMs,last=rows.at(-1);
  if(last&&time<last.t)return rows;
  if(last&&time===last.t)return [...rows.slice(0,-1),{...last,h:Math.max(last.h,price),l:Math.min(last.l,price),c:price}];
  return [...rows,{t:time,o:price,h:price,l:price,c:price,v:0,observed:true}].slice(-200);
}
