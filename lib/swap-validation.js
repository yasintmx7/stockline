import {LIFI_ROUTER,validateLifi} from './lifi-validation.js';
import {decodeFunctionData,encodePacked} from 'viem';
import {NATIVE_TOKEN,WETH,KYBER_ROUTER,SOURCES,CLASSIC,classicAbi,kyberAbi,uniRouterAbi,slipRouterAbi} from './contracts.js';
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.toLowerCase()===b.toLowerCase();
export function minimumOutput(amount,bps){if(!Number.isInteger(bps)||bps<1||bps>300)throw new Error('Slippage must be between 0.01% and 3%.');return BigInt(amount)*BigInt(10000-bps)/10000n;}
export function encodePath(tokens,fees){if(tokens.length!==fees.length+1||fees.length<1||fees.length>2)throw new Error('Invalid swap path');const types=['address'],values=[tokens[0]];fees.forEach((fee,i)=>{types.push('uint24','address');values.push(fee,tokens[i+1]);});return encodePacked(types,values);}
export function validateSwap(q,expected){
  if(!equal(q.tokenIn,expected.tokenIn)||!equal(q.tokenOut,expected.tokenOut)||!equal(q.recipient,expected.recipient)||BigInt(q.amountIn)!==BigInt(expected.amountIn))throw new Error('Quote does not match the reviewed trade.');
  const nativeIn=equal(q.tokenIn,NATIVE_TOKEN),nativeOut=equal(q.tokenOut,NATIVE_TOKEN);
  if(BigInt(q.value||0)!==(nativeIn?BigInt(expected.amountIn):0n))throw new Error('Transaction value does not match the reviewed input.');
  if(nativeIn&&nativeOut&&(expected.toChain??8453)===8453)throw new Error('Identical native assets.');
  const pathIn=nativeIn?WETH:q.tokenIn,pathOut=nativeOut?WETH:q.tokenOut;
  if(BigInt(q.minAmountOut)>BigInt(q.amountOut)||BigInt(q.minAmountOut)<=0n||BigInt(q.minAmountOut)<minimumOutput(q.amountOut,expected.slippageBps))throw new Error('Quote minimum output is weaker than the selected slippage.');
  const address=q.to.toLowerCase();
  if(q.routeId&&address!==LIFI_ROUTER){
    const kind=SOURCES.find(s=>s.router===address)?.kind;
    const id=address===KYBER_ROUTER?'kyber':address===CLASSIC.router?'classic':kind==='uni'?'uniswap':kind==='slip'?'slipstream':null;
    if(q.routeId!==id)throw new Error('Provider does not match settlement router.');
  }
  if(expected.provider&&!['auto','direct'].includes(expected.provider)&&expected.provider!==q.routeId)throw new Error('Selected route changed.');
  if(expected.provider==='direct'&&[KYBER_ROUTER,LIFI_ROUTER].includes(address))throw new Error('Direct pool required.');
  if(address===LIFI_ROUTER){
    validateLifi(q,expected);
  }else if((expected.toChain??8453)!==8453||q.routeId==='lifi'||(q.toChain&&q.toChain!==8453)){
    throw new Error('Unexpected settlement router.');
  }else if(address===KYBER_ROUTER){
    const decoded=decodeFunctionData({abi:kyberAbi,data:q.data});
    const desc=decoded.functionName==='swap'?decoded.args[0].desc:decoded.args[1];
    if(!equal(desc.srcToken,q.tokenIn)||!equal(desc.dstToken,q.tokenOut)||!equal(desc.dstReceiver,q.recipient)||desc.amount!==BigInt(q.amountIn)||desc.minReturnAmount<BigInt(q.minAmountOut))throw new Error('Encoded swap tokens, recipient or minimum output do not match.');
    if(desc.feeAmounts.some(v=>v!==0n)||desc.permit!=='0x')throw new Error('Unexpected fee or permit in encoded swap.');
    if((desc.flags&1n)!==0n)throw new Error('Partial-fill routes are not supported.');
  }else if(address===CLASSIC.router){
    const decoded=decodeFunctionData({abi:classicAbi,data:q.data});
    const method=nativeIn?'swapExactETHForTokens':nativeOut?'swapExactTokensForETH':'swapExactTokensForTokens';
    if(decoded.functionName!==method)throw new Error('Unsupported classic router function.');
    const [amount,minimum,routes,recipient,deadline]=nativeIn?[BigInt(q.value),...decoded.args]:decoded.args;
    if(amount!==BigInt(q.amountIn)||minimum!==BigInt(q.minAmountOut)||!equal(recipient,q.recipient)||Number(deadline)!==q.deadline||!routes.length||routes.length>2)throw new Error('Classic swap does not match reviewed trade.');
    if(!equal(routes[0].from,pathIn)||!equal(routes.at(-1).to,pathOut))throw new Error('Classic route endpoints do not match.');
    routes.forEach((r,i)=>{if(!equal(r.factory,CLASSIC.factory)||equal(r.from,r.to)||(i&&!equal(routes[i-1].to,r.from)))throw new Error('Classic route factory or continuity is invalid.');});
  }else{
    const source=SOURCES.find(s=>s.router===address);if(!source)throw new Error('Execution router is not allowlisted.');
    const uni=source.kind==='uni',abi=uni?uniRouterAbi:slipRouterAbi;
    let decoded=decodeFunctionData({abi,data:q.data});
    if(uni||nativeIn||nativeOut){
      if(decoded.functionName!=='multicall'||(uni&&Number(decoded.args[0])!==q.deadline))throw new Error('Invalid router deadline or method.');
      const calls=decoded.args.at(-1);
      if(calls.length!==1+Number(nativeIn||nativeOut))throw new Error('Invalid router call count.');
      if(nativeIn||nativeOut){
        const settle=decodeFunctionData({abi,data:calls[1]});
        if(nativeIn&&settle.functionName!=='refundETH')throw new Error('Invalid native refund.');
        if(nativeOut&&(settle.functionName!=='unwrapWETH9'||settle.args[0]!==BigInt(q.minAmountOut)||!equal(settle.args[1],q.recipient)))throw new Error('Invalid native settlement.');
      }
      decoded=decodeFunctionData({abi,data:calls[0]});
    }
    if(decoded.functionName!=='exactInput')throw new Error('Unsupported router function.');
    const p=decoded.args[0];
    if(!equal(p.recipient,nativeOut?source.router:q.recipient)||p.amountIn!==BigInt(q.amountIn)||p.amountOutMinimum!==BigInt(q.minAmountOut)||p.path.toLowerCase()!==q.path?.toLowerCase())throw new Error('Encoded direct swap does not match the quote.');
    if(!equal('0x'+p.path.slice(2,42),pathIn)||!equal('0x'+p.path.slice(-40),pathOut))throw new Error('Encoded path endpoints do not match.');
    if(source.kind==='slip'&&Number(p.deadline)!==q.deadline)throw new Error('Invalid swap deadline.');
  }
  if(!equal(q.spender,q.to))throw new Error('Unexpected token approval target.');
  return true;
}
