export function createChart(canvas, tooltip, format) {
  let candles=[], points=[];
  function render(next=candles) {
    candles=next;
    const r=canvas.getBoundingClientRect(),d=window.devicePixelRatio||1;
    canvas.width=Math.max(1,r.width*d);canvas.height=Math.max(1,r.height*d);
    const x=canvas.getContext('2d');x.scale(d,d);
    const w=r.width,h=r.height,padding={top:15,bottom:30,right:75,left:10};
    x.strokeStyle='#1b252e';x.lineWidth=1;
    for(let i=1;i<6;i++){x.beginPath();x.moveTo(0,h*i/6);x.lineTo(w,h*i/6);x.stroke();}
    points=[]; if(!candles.length)return;
    const lo=Math.min(...candles.map(c=>Number(c.l))),hi=Math.max(...candles.map(c=>Number(c.h)));
    const range=hi-lo||hi*.01||1,plotW=w-padding.left-padding.right,plotH=h-padding.top-padding.bottom;
    const y=v=>padding.top+(hi-Number(v))/range*plotH;
    const step=plotW/candles.length;
    candles.forEach((c,i)=>{
      const cx=padding.left+(i+.5)*step,bw=Math.max(1,Math.min(9,step*.65));
      x.strokeStyle=x.fillStyle=Number(c.c)>=Number(c.o)?'#7de6bd':'#f58091';
      x.beginPath();x.moveTo(cx,y(c.h));x.lineTo(cx,y(c.l));x.stroke();
      x.fillRect(cx-bw/2,y(Math.max(Number(c.o),Number(c.c))),bw,Math.max(1,Math.abs(y(c.o)-y(c.c))));
      points.push({x:cx,c});
    });
    x.fillStyle='#647483';x.font='9px "IBM Plex Mono", monospace';
    for(let i=0;i<5;i++)x.fillText(format(hi-range*i/4),w-padding.right+9,padding.top+4+i*plotH/4);
    const labels=w<450?3:4;
    for(let i=0;i<labels;i++){
      const p=points[Math.floor(i*(points.length-1)/(labels-1))];
      const label=new Date(p.c.t).toLocaleString([],{month:'short',day:'numeric'});
      x.fillText(label,Math.min(w-padding.right-45,Math.max(8,p.x-20)),h-8);
    }
  }
  canvas.addEventListener('pointermove',e=>{
    if(!points.length)return;
    const bounds=canvas.getBoundingClientRect(),position=e.clientX-bounds.left;
    const near=points.reduce((best,p)=>Math.abs(p.x-position)<Math.abs(best.x-position)?p:best,points[0]);
    const c=near.c;
    tooltip.hidden=false;tooltip.textContent=`${new Date(c.t).toLocaleString()} · O ${format(c.o)} · H ${format(c.h)} · L ${format(c.l)} · C ${format(c.c)} · Vol ${c.v}`;
  });
  canvas.addEventListener('pointerleave',()=>{tooltip.hidden=true;});
  new ResizeObserver(()=>render()).observe(canvas.parentElement);
  return {render};
}
