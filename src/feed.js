// One public socket per selected market. No signing, keys, or order submission.
export class MarketFeed {
  constructor({onBook,onTrades,onState}) { Object.assign(this,{onBook,onTrades,onState}); this.attempt=0; this.stopped=true; }
  start(coin) { this.stop(); this.coin=coin; this.stopped=false; this.attempt=0; this.open(); }
  open() {
    if(this.stopped)return;
    this.onState('connecting');
    const socket=this.socket=new WebSocket('wss://api.hyperliquid.xyz/ws');
    socket.onopen=()=>{
      if(this.socket!==socket)return;
      this.attempt=0; this.lastMessage=Date.now(); this.onState('live');
      for(const type of ['l2Book','trades'])socket.send(JSON.stringify({method:'subscribe',subscription:{type,coin:this.coin}}));
      this.heartbeat=setInterval(()=>{
        if(Date.now()-this.lastMessage>45000){socket.close();return;}
        if(socket.readyState===WebSocket.OPEN)socket.send(JSON.stringify({method:'ping'}));
      },15000);
    };
    socket.onmessage=event=>{
      if(this.socket!==socket)return;
      this.lastMessage=Date.now();
      try{const m=JSON.parse(event.data);if(m.channel==='l2Book'&&m.data.coin===this.coin)this.onBook(m.data);if(m.channel==='trades')this.onTrades(m.data.filter(t=>t.coin===this.coin));}catch{this.onState('invalid message');}
    };
    socket.onerror=()=>this.onState('reconnecting');
    socket.onclose=()=>{
      if(this.socket!==socket)return;
      clearInterval(this.heartbeat);
      if(this.stopped)return;
      this.onState('reconnecting');
      this.retry=setTimeout(()=>this.open(),Math.min(30000,1000*2**this.attempt++));
    };
  }
  stop(){this.stopped=true;clearTimeout(this.retry);clearInterval(this.heartbeat);const old=this.socket;this.socket=null;old?.close();}
}
