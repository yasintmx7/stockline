const key = d => d.toISOString().slice(0, 10);
const day = (y, m, d) => new Date(Date.UTC(y, m - 1, d));
function nth(y, m, weekday, n) { const d = day(y,m,1); d.setUTCDate(1 + (weekday - d.getUTCDay() + 7) % 7 + (n - 1) * 7); return d; }
function observed(y, m, d) { const date=day(y,m,d), w=date.getUTCDay(); date.setUTCDate(date.getUTCDate()+(w===6?-1:w===0?1:0)); return date; }
function easter(y) {
  const a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),n=h+l-7*m+114;
  return day(y,Math.floor(n/31),n%31+1);
}
export function usSession(now = new Date()) {
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric',hourCycle:'h23'}).formatToParts(now).map(p=>[p.type,p.value]));
  const y=Number(parts.year),m=Number(parts.month),d=Number(parts.day),date=day(y,m,d), minutes=Number(parts.hour)*60+Number(parts.minute);
  const goodFriday=easter(y); goodFriday.setUTCDate(goodFriday.getUTCDate()-2);
  const memorial=day(y,6,0); memorial.setUTCDate(memorial.getUTCDate()-(memorial.getUTCDay()+6)%7);
  const holidays=[observed(y,1,1),nth(y,1,1,3),nth(y,2,1,3),goodFriday,memorial,observed(y,6,19),observed(y,7,4),nth(y,9,1,1),nth(y,11,4,4),observed(y,12,25)];
  // NYSE does not observe a Saturday New Year's Day on the preceding Friday.
  const closed = date.getUTCDay()===0 || date.getUTCDay()===6 || holidays.some(h=>key(h)===key(date));
  const thanksgiving=nth(y,11,4,4); thanksgiving.setUTCDate(thanksgiving.getUTCDate()+1);
  const early=!closed && (key(date)===key(thanksgiving) || (m===12&&d===24) || (m===7&&d===3));
  const end=early?13*60:16*60;
  return {open:!closed&&minutes>=570&&minutes<end,early,close:early?'13:00':'16:00',time:new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',timeZoneName:'short'}).format(now)};
}
