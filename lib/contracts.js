import {parseAbi} from 'viem';
export const NATIVE_TOKEN='0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';
export const USDC='0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
export const WETH='0x4200000000000000000000000000000000000006';
export const KYBER_ROUTER='0x6131b5fae19ea4f9d964eac0408e4408b66337b5';
export const SOURCES=[
  {id:'uniswap-v3',name:'Uniswap V3',factory:'0x33128a8fc17869897dce68ed026d694621f6fdfd',quoter:'0x3d4e44eb1374240ce5f1b871ab261cd16335b76a',router:'0x2626664c2603336e57b271c5c0b26f421741e481',fees:[100,500,3000,10000],kind:'uni'},
  {id:'slipstream',name:'Aerodrome Slipstream',factory:'0x5e7bb104d84c7cb9b682aac2f3d509f5f406809a',quoter:'0x254cf9e1e6e233aa1ac962cb9b05b2cfeaae15b0',router:'0xbe6d8f0d05cc4be24d5167a3ef062215be6d18a5',fees:[1,50,100,200,2000],kind:'slip'},
  {id:'slipstream-caps',name:'Aerodrome Slipstream Caps',factory:'0xade65c38cd4849adba595a4323a8c7ddfe89716a',quoter:'0x3d4c22254f86f64b7ec90ab8f7aec1fbfd271c6c',router:'0xcbbb8035cac7d4b3ca7abb74cf7bdf900215ce0d',fees:[1,50,100,200,2000],kind:'slip'},
  {id:'slipstream-v3',name:'Aerodrome Slipstream V3',factory:'0xf8f2eb4940cfe7d13603dddd87f123820fc061ef',quoter:'0x514c8b5f54112481e28028f1166bd78501089259',router:'0x698cb2b6dd822994581fea6ea4fc755d1363a92f',fees:[1,50,100,200,2000],kind:'slip'},
];
export const factoryAbi=kind=>parseAbi([`function getPool(address tokenA,address tokenB,${kind==='uni'?'uint24 fee':'int24 tickSpacing'}) view returns (address)`]);
export const quoterAbi=parseAbi(['function quoteExactInput(bytes path,uint256 amountIn) returns (uint256 amountOut,uint160[] sqrtPriceX96AfterList,uint32[] initializedTicksCrossedList,uint256 gasEstimate)']);
export const uniRouterAbi=parseAbi(['function exactInput((bytes path,address recipient,uint256 amountIn,uint256 amountOutMinimum) params) payable returns (uint256 amountOut)','function multicall(uint256 deadline,bytes[] data) payable returns (bytes[] results)','function unwrapWETH9(uint256 amountMinimum,address recipient) payable','function refundETH() payable']);
export const slipRouterAbi=parseAbi(['function multicall(bytes[] data) payable returns (bytes[] results)','function unwrapWETH9(uint256 amountMinimum,address recipient) payable','function refundETH() payable','function exactInput((bytes path,address recipient,uint256 deadline,uint256 amountIn,uint256 amountOutMinimum) params) payable returns (uint256 amountOut)']);
export const kyberAbi=parseAbi([
  'function swap((address callTarget,address approveTarget,bytes targetData,(address srcToken,address dstToken,address[] srcReceivers,uint256[] srcAmounts,address[] feeReceivers,uint256[] feeAmounts,address dstReceiver,uint256 amount,uint256 minReturnAmount,uint256 flags,bytes permit) desc,bytes clientData) execution) payable returns (uint256 returnAmount,uint256 gasUsed)',
  'function swapSimpleMode(address callTarget,(address srcToken,address dstToken,address[] srcReceivers,uint256[] srcAmounts,address[] feeReceivers,uint256[] feeAmounts,address dstReceiver,uint256 amount,uint256 minReturnAmount,uint256 flags,bytes permit) desc,bytes executorData,bytes clientData) returns (uint256 returnAmount,uint256 gasUsed)',
]);
export const CRYPTO=[
  {contract_address:USDC,symbol:'USDC',name:'USD Coin',decimals:6,category:'crypto'},
  ...[
    ['DAI','Dai','0x50c5725949a6f0c72e6c4a641f24049a917db0cb',18],
    ['EURC','Euro Coin','0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb42',6],
    ['USDS','USDS','0x820c137fa70c8691f0e44dc420a5e53c168921dc',18],
    ['BRETT','Brett','0x532f27101965dd16442e59d40670faf5ebb142e4',18],
    ['DEGEN','Degen','0x4ed4e862860bed51a9570b96d89af5e1b0efefed',18],
    ['VIRTUAL','Virtuals Protocol','0x0b3e328455c4059eeb9e3f84b5543f74e24e7e1b',18],
    ['WELL','Moonwell','0xa88594d404727625a9437c3f886c7643872296ae',18],
    ['MORPHO','Morpho','0xbaa5cc21fd487b8fcc2f632f3f4e8d37262a0842',18],
  ].map(([symbol,name,contract_address,decimals])=>({symbol,name,contract_address,decimals,category:'crypto'})),
  {contract_address:WETH,symbol:'WETH',name:'Wrapped Ether',decimals:18,category:'crypto'},
  {contract_address:'0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf',symbol:'cbBTC',name:'Coinbase Wrapped BTC',decimals:8,category:'crypto'},
  {contract_address:'0x940181a94a35a4569e4529a3cdfb74e38fd98631',symbol:'AERO',name:'Aerodrome',decimals:18,category:'crypto'},
];

export const CLASSIC={name:'Aerodrome Classic',router:'0xcf77a3ba9a5ca399b7c97c74d54e5b1beb874e43',factory:'0x420dd381b31aef6683db6b902084cb0ffece40da'};
export const classicAbi=parseAbi([
 'function getAmountsOut(uint256 amountIn,(address from,address to,bool stable,address factory)[] routes) view returns (uint256[] amounts)',
 'function swapExactTokensForTokens(uint256 amountIn,uint256 amountOutMin,(address from,address to,bool stable,address factory)[] routes,address to,uint256 deadline) returns (uint256[] amounts)',
 'function swapExactETHForTokens(uint256 amountOutMin,(address from,address to,bool stable,address factory)[] routes,address to,uint256 deadline) payable returns (uint256[] amounts)',
 'function swapExactTokensForETH(uint256 amountIn,uint256 amountOutMin,(address from,address to,bool stable,address factory)[] routes,address to,uint256 deadline) returns (uint256[] amounts)',
]);
