import {decodeFunctionData,encodeFunctionData,padHex,parseAbi,zeroAddress,zeroHash} from 'viem';
import {NATIVE_TOKEN,USDC,WETH} from './contracts.js';

export const LIFI_ROUTER='0x1231deb6f5749ef6ce6943a275a1d3e7486f4eae';
const feeForwarder='0xde2b920506ee931a6a2abdf566526220214fbbae';
export const destinations=[
  {id:5042,name:'Arc',usdc:'0x3600000000000000000000000000000000000000'},
  {id:4663,name:'Robinhood Chain',weth:'0x0bd7d308f8e1639fab988df18a8011f41eacad73'},
  {id:1,name:'Ethereum',usdc:'0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',weth:'0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2'},
  {id:42161,name:'Arbitrum',usdc:'0xaf88d065e77c8cc2239327c5edb3a432268e5831',weth:'0x82af49447d8a07e3bd95bd0d56f35241523fbab1'},
  {id:10,name:'OP Mainnet',usdc:'0x0b2c639c533813f4aa9d7837caf62653d097ff85',weth:WETH},
  {id:137,name:'Polygon',usdc:'0x3c499c542cef5e3811e1192ce70d8cc03d5c3359'},
  {id:43114,name:'Avalanche',usdc:'0xb97ef9ef8734c71904d8002f8b6bc66dd9c48a6e'},
  {id:59144,name:'Linea',usdc:'0x176211869ca2b568f2a7d4ee941e073a821ee1ff',weth:'0xe5d7c2a44ffddf6b295a15c148167daaaf5cf34f'}
];
const eq=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.toLowerCase()===b.toLowerCase();
export const liToken=token=>eq(token,NATIVE_TOKEN)?zeroAddress:token.toLowerCase();
export function bridgeAsset(chain,token){
  const dest=destinations.find(d=>d.id===chain);
  if(eq(token,USDC))return dest?.usdc;
  if(eq(token,NATIVE_TOKEN)&&dest?.weth)return NATIVE_TOKEN;
}
export function bridgeProviders(chain,token){
  if(!bridgeAsset(chain,token))return [];
  return [...(chain===43114?[]:['across']),...(eq(token,USDC)?['polymerStandard']:[])];
}

// Base LiFiDiamond, GenericSwapFacetV3, AcrossFacetV4 and PolymerCCTPFacet.
// Keep the allowed methods narrow. Unknown facets and destination calls fail closed.
const step='(address callTo,address approveTo,address sendingAssetId,address receivingAssetId,uint256 fromAmount,bytes callData,bool requiresDeposit)';
const bridge='(bytes32 transactionId,string bridge,string integrator,address referrer,address sendingAssetId,address receiver,uint256 minAmount,uint256 destinationChainId,bool hasSourceSwaps,bool hasDestinationCall)';
const across='(bytes32 receiverAddress,bytes32 refundAddress,bytes32 sendingAssetId,bytes32 receivingAssetId,uint256 outputAmount,uint128 outputAmountMultiplier,bytes32 exclusiveRelayer,uint32 quoteTimestamp,uint32 fillDeadline,uint32 exclusivityParameter,bytes message)';
const polymer='(uint256 polymerTokenFee,uint256 maxCCTPFee,bytes32 nonEVMReceiver,bytes32 solanaReceiverATA,uint32 minFinalityThreshold,address refundRecipient,bytes hookData)';
export const lifiAbi=parseAbi([
  ...['Single','Multiple'].flatMap(mode=>['NativeToERC20','ERC20ToNative','ERC20ToERC20'].map(pair=>
    `function swapTokens${mode}V3${pair}(bytes32 id,string integrator,string referrer,address receiver,uint256 minimum,${step}${mode==='Single'?'':'[]'} swaps)`)),
  ...[['AcrossV4',across],['PolymerCCTP',polymer]].flatMap(([name,details])=>[
    `function startBridgeTokensVia${name}(${bridge} info,${details} details)`,
    `function swapAndStartBridgeTokensVia${name}(${bridge} info,${step}[] swaps,${details} details)`
  ])
]);
export const feeAbi=parseAbi([
  'function forwardNativeFees((address recipient,uint256 amount)[] fees)',
  'function forwardERC20Fees(address token,(address recipient,uint256 amount)[] fees)'
]);
function check(ok){if(!ok)throw new Error('LI.FI transaction does not match the reviewed route.');}
function decode(abi,data){
  check(typeof data==='string'&&data.length<=131074);
  const decoded=decodeFunctionData({abi,data});
  check(eq(encodeFunctionData({abi,...decoded}),data));
  return decoded;
}
function afterFees(q,steps){
  const input=liToken(q.tokenIn),amount=BigInt(q.amountIn);
  const fee=BigInt(q.inputFee);
  if(!fee)return amount;
  const first=steps.shift();
  check(first?.requiresDeposit&&eq(first.callTo,feeForwarder)&&eq(first.approveTo,feeForwarder)
    &&eq(first.sendingAssetId,input)&&eq(first.receivingAssetId,input)&&first.fromAmount===amount);
  const {functionName,args}=decode(feeAbi,first.callData);
  check(input===zeroAddress?functionName==='forwardNativeFees':functionName==='forwardERC20Fees'&&eq(args[0],input));
  check(args.at(-1).reduce((sum,f)=>sum+f.amount,0n)===fee&&fee>0n&&fee*100n<=amount);
  return amount-fee;
}
export function validateLifi(q,expected){
  const chain=expected.toChain??8453;
  check(q.chainId===8453&&q.toChain===chain&&eq(q.to,LIFI_ROUTER)&&eq(q.spender,LIFI_ROUTER));
  const input=liToken(q.tokenIn),output=liToken(q.tokenOut);
  const {functionName,args}=decode(lifiAbi,q.data);
  const minimum=BigInt(q.minAmountOut);
  if(chain===8453){
    const pair=input===zeroAddress?'NativeToERC20':output===zeroAddress?'ERC20ToNative':'ERC20ToERC20';
    check(q.routeId==='lifi'&&functionName.endsWith('V3'+pair)&&eq(args[3],q.recipient)&&args[4]===minimum);
    const steps=Array.isArray(args[5])?[...args[5]]:[args[5]];
    const net=afterFees(q,steps);
    check(steps.length===1&&input!==output);
    const swap=steps[0];
    check(eq(swap.sendingAssetId,input)&&eq(swap.receivingAssetId,output)&&swap.fromAmount===net
      &&(functionName.includes('Single')||swap.requiresDeposit===(BigInt(q.inputFee)===0n))
      &&!eq(swap.callTo,zeroAddress)&&!eq(swap.callTo,LIFI_ROUTER)&&swap.callData.length>=10);
    return;
  }
  const dest=destinations.find(d=>d.id===chain);
  check(dest&&eq(bridgeAsset(chain,q.tokenIn),q.tokenOut)&&bridgeProviders(chain,q.tokenIn).includes(q.routeId));
  const info=args[0],details=args.at(-1),steps=args.length===3?[...args[1]]:[];
  const net=afterFees(q,steps);
  check(steps.length===0&&info.hasSourceSwaps===(args.length===3)&&!info.hasDestinationCall
    &&info.bridge===q.routeId&&eq(info.receiver,q.recipient)&&eq(info.sendingAssetId,input)
    &&info.minAmount===net&&info.destinationChainId===BigInt(chain));
  if(q.routeId==='across'){
    const receiver=padHex(q.recipient,{size:32});
    const amount=info.hasSourceSwaps?net*details.outputAmountMultiplier/10n**18n:details.outputAmount;
    check(functionName.endsWith('ViaAcrossV4')&&details.message==='0x'
      &&eq(details.receiverAddress,receiver)&&eq(details.refundAddress,receiver)
      &&eq(details.sendingAssetId,padHex(input===zeroAddress?WETH:input,{size:32}))
      &&eq(details.receivingAssetId,padHex(output===zeroAddress?dest.weth:output,{size:32}))
      &&amount>=minimum&&details.outputAmount>=minimum&&details.fillDeadline>Date.now()/1000);
  }else{
    check(functionName.endsWith('ViaPolymerCCTP')&&details.hookData==='0x'&&details.nonEVMReceiver===zeroHash
      &&details.solanaReceiverATA===zeroHash&&details.minFinalityThreshold===2000
      &&(!info.hasSourceSwaps||eq(details.refundRecipient,q.recipient))
      &&net-details.polymerTokenFee-details.maxCCTPFee>=minimum);
  }
}
