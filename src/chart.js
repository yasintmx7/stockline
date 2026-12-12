import {createChart as tradingViewChart,CandlestickSeries,HistogramSeries,LineSeries,ColorType,CrosshairMode,LineStyle} from 'lightweight-charts';
import {observePrice} from './live-candle.js';
export function createChart(container,tooltip,format){
  const chart=tradingViewChart(container,{
    autoSize:true,layout:{background:{type:ColorType.Solid,color:'#0c1014'},textColor:'#899ba8',fontFamily:'IBM Plex Mono, monospace',fontSize:10,attributionLogo:true},
    grid:{vertLines:{color:'#182229'},horzLines:{color:'#182229'}},
    crosshair:{mode:CrosshairMode.Normal},rightPriceScale:{borderColor:'#27333d',scaleMargins:{top:.12,bottom:.23}},
    timeScale:{borderColor:'#27333d',timeVisible:true,secondsVisible:false,rightOffset:4},
    localization:{priceFormatter:value=>Number(value).toLocaleString('en-US',{maximumSignificantDigits:8})},
    handleScroll:{mouseWheel:true,pressedMouseMove:true,horzTouchDrag:true,vertTouchDrag:false},handleScale:{axisPressedMouseMove:true,mouseWheel:true,pinch:true},
  });
  const candles=chart.addSeries(CandlestickSeries,{upColor:'#7de6bd',downColor:'#f58091',borderVisible:false,wickUpColor:'#7de6bd',wickDownColor:'#f58091',priceFormat:{type:'custom',minMove:.00000001,formatter:value=>Number(value).toLocaleString('en-US',{maximumSignificantDigits:8})}});
  const volume=chart.addSeries(HistogramSeries,{priceFormat:{type:'volume'},priceScaleId:'volume',lastValueVisible:false,priceLineVisible:false});
  chart.priceScale('volume').applyOptions({scaleMargins:{top:.82,bottom:0},visible:false});
  let identity='',reference,observations=[];const sma=chart.addSeries(LineSeries,{color:'#f5c477',lineWidth:1,visible:false,priceLineVisible:false,lastValueVisible:false});const ema=chart.addSeries(LineSeries,{color:'#91b9ff',lineWidth:1,visible:false,priceLineVisible:false,lastValueVisible:false});const enabled={sma:false,ema:false,volume:true};function updateIndicators(){const rows=observations.filter(c=>!c.observed&&Number.isFinite(c.c));const simple=[],exponential=[];let avg=0;for(let i=0;i<rows.length;i++){if(i===19)avg=rows.slice(0,20).reduce((n,c)=>n+c.c,0)/20;else if(i>19)avg=rows[i].c*(2/21)+avg*(19/21);if(i>=19){const time=Math.floor(rows[i].t/1000);simple.push({time,value:rows.slice(i-19,i+1).reduce((n,c)=>n+c.c,0)/20});exponential.push({time,value:avg});}}sma.setData(enabled.sma?simple:[]);ema.setData(enabled.ema?exponential:[]);}function indicator(name,on){if(!(name in enabled))return;enabled[name]=on;({sma,ema,volume})[name].applyOptions({visible:on});updateIndicators();}
  chart.subscribeCrosshairMove(param=>{
    const c=param.seriesData.get(candles);if(!c||!param.time||!param.point){tooltip.hidden=true;return;}
    tooltip.hidden=false;tooltip.textContent=new Date(Number(param.time)*1000).toLocaleString()+' · O '+format(c.open)+' · H '+format(c.high)+' · L '+format(c.low)+' · C '+format(c.close);
  });
  function render(rows=[],key=''){
    tooltip.hidden=true;observations=rows;updateIndicators();
    if(!rows.length){candles.setData([]);volume.setData([]);if(reference){candles.removePriceLine(reference);reference=null;}identity='';return;}
    const changed=key!==identity;identity=key;
    candles.setData(rows.map(c=>({time:Math.floor(c.t/1000),open:c.o,high:c.h,low:c.l,close:c.c})));
    volume.setData(rows.filter(c=>!c.observed).map(c=>({time:Math.floor(c.t/1000),value:c.v,color:c.c>=c.o?'#7de6bd40':'#f5809140'})));
    if(changed)chart.timeScale().fitContent();
  }
  function livePrice(price,timestamp=Date.now(),interval='1h'){
    if(!identity||!Number.isFinite(price)||price<=0)return;
    const intervalMs={'5m':300000,'15m':900000,'1h':3600000,'4h':14400000,'1d':86400000}[interval];
    observations=observePrice(observations,price,timestamp,intervalMs);const last=observations.at(-1);if(last)candles.update({time:Math.floor(last.t/1000),open:last.o,high:last.h,low:last.l,close:last.c});
    if(reference)candles.removePriceLine(reference);
    reference=candles.createPriceLine({price,color:'#8ecdf0',lineWidth:1,lineStyle:LineStyle.Dashed,axisLabelVisible:true,title:'Live pool'});return last;
  }
  return {render,livePrice,indicator,fit:()=>chart.timeScale().fitContent()};
}
