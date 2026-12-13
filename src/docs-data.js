export const docs=[
 {id:'introduction',group:'START HERE',title:'Meet Stockline',description:'A clearer way to trade stocks and crypto on Base.',sections:[
  ['One interface. Your own wallet.','Stockline is a non-custodial spot exchange interface on Base. Browse tokenized stocks and crypto, compare existing liquidity, and sign swaps directly from your wallet. Your assets remain in your wallet until you approve a transaction.'],
  ['What you can do','Explore markets, import a Base ERC-20 by contract address, estimate swaps before connecting a wallet, compare routes, view TradingView charts, and track your balances and confirmed Stockline activity.'],
  ['Understand the product','Stockline currently uses existing Base pools. It does not run its own matching engine, issue stock tokens, offer perpetuals, or custody deposits. A tokenized stock is an onchain token subject to its issuer’s rules; it is not automatically equivalent to holding the underlying share directly.'],
  ['Start trading','Open the terminal, choose the tokens you pay and receive, and enter an amount. Connect a compatible wallet when you are ready. Review a fresh quote, approve the exact amount if needed, then review again and sign the swap.']
 ]},
 {id:'wallet',group:'TRADING',title:'Wallet & balances',description:'Connect once. Keep control of your assets.',sections:[
  ['Connect your wallet','Select Connect wallet and choose an installed browser wallet. Stockline discovers compatible injected wallets using EIP-6963 and supports an injected EVM provider. WalletConnect and email accounts are not included in this release. Never enter a seed phrase or private key into Stockline.'],
  ['Base network','Swaps settle on Base mainnet, chain ID 8453. If your wallet is on another network, the review flow requests a switch. Keep a small Base ETH balance for network fees. WETH is a tradable ERC-20; ETH is used for gas.'],
  ['Read your balances','Open the wallet panel for Base ETH, USDC, your address and account actions. Portfolio scans the listed and imported tokens with onchain balanceOf calls. It is not a complete index of every asset in your wallet. Missing balance reads are shown as unavailable, rather than zero.'],
  ['Receive assets','Use Receive to copy your connected address. Only send assets on Base to this address for use here. Deposits from another network do not become available on Base automatically.'],
  ['Values and privacy','USDC uses a nominal dollar value; a depeg is possible. Assets without a fresh supported price are excluded from the priced subtotal. Disconnect clears the local session but does not revoke onchain approvals. Manage those in your wallet.']
 ]},
 {id:'swaps',group:'TRADING',title:'Make your first swap',description:'From an amount to an onchain receipt.',sections:[
  ['1. Choose the pair','Choose a pay token and receive token independently. Buy and Sell are shortcuts for the selected market against USDC. The reverse button swaps the token direction. Contract addresses identify assets; symbols can be duplicated.'],
  ['2. Enter an amount','An estimate appears automatically after a short typing pause. You can use this without connecting a wallet. Changing the amount, tokens, routing mode or slippage invalidates the previous executable quote.'],
  ['3. Review and approve','Review checks the wallet, Base network, token balance, ETH gas balance, allowance and a fresh route. If approval is required, Stockline requests the exact sell amount. After confirmation, review again to fetch a new swap quote.'],
  ['4. Sign and settle','Confirm the swap in your wallet. Quotes expire after 20 seconds in the interface, and router deadlines apply onchain. Minimum received protects the output against adverse price changes; a failed transaction can still consume gas.'],
  ['5. Verify the receipt','A trade is shown as confirmed only after a successful receipt. Received amounts are derived from matching token Transfer logs. Trade history records Stockline swaps confirmed in this browser, scoped to the connected address.']
 ]},
 {id:'routing',group:'TRADING',title:'Liquidity & routing',description:'Compare more paths, with a clear execution boundary.',sections:[
  ['Choosing a route','Auto requests LI.FI and KyberSwap quotes, concentrated-liquidity quotes from Uniswap V3 and three Aerodrome Slipstream generations, and Aerodrome Classic stable/volatile pool routes in parallel. One unavailable engine does not necessarily prevent a quote.'],
  ['Bridge from Base','Select Bridge, a destination and ETH or USDC where supported. LI.FI compares eligible Across and Polymer Standard routes. Funds go to the connected address. Check that you control it on the destination chain, especially for smart wallets.'],
  ['Track delivery','Review the provider fees, estimated time and destination before signing. A Base receipt confirms submission on the source chain. Use Check status in Recent bridges for delivery or refund updates. Keep your transaction hash if you clear browser data.'],
  ['Direct routing','Direct mode compares the two contract-based engines without a trading quote API. Concentrated routing checks configured tiers and single-hop or same-protocol WETH/USDC bridges, capped at 160 candidates. Classic routing also explores DAI bridges and stable/volatile combinations.'],
  ['How a route wins','Each direct engine selects its highest-output candidate. Auto compares the returned engine candidates by estimated output minus network gas when comparable USD gas data exists. Otherwise it ranks exact raw token output. This is a bounded search, not a guarantee of the best price across every pool.'],
  ['Fees and execution','LI.FI fees marked included are already reflected in the output. Stockline adds no interface fee in this release. Approval gas, Base L1 data fees and token transfer taxes may not be included in comparisons. Classic gas is a conservative routing estimate; the wallet estimates the actual transaction.'],
  ['Adding liquidity','The Liquidity page lists discovered pools and links to the underlying protocols for LP management. Stockline does not issue an LP token or promise a return. Liquidity provision carries market and smart contract risks.']
 ]},
 {id:'tokens',group:'TRADING',title:'Markets & token imports',description:'Stocks, crypto and the token you came to trade.',sections:[
  ['Market sources','Tokenized stock metadata comes from the Coinbase public tokenized-stock registry. Popular crypto and stablecoin addresses are curated separately. Listing an asset does not guarantee liquidity, issuer eligibility or successful execution.'],
  ['Import by address','Open either token selector and paste a Base contract address. Stockline reads ERC-20 name, symbol and decimals from the contract. Confirm Import and select after checking the address with a trusted source. The token is saved in this browser.'],
  ['Unsupported tokens','The interface supports ERC-20 metadata with 0–36 decimals. Native ETH is available for supported pairs. NFTs, some nonstandard contracts, transfer-tax tokens, rebasing tokens and tokens with restrictive transfer policies may not be supported.'],
  ['Stock reference data','Issuer NAV and pool execution prices can differ. Reference values have freshness checks and are never a promise of execution. Pool trading hours may differ from the scheduled US equity session shown in the interface.']
 ]},
 {id:'charts',group:'TRADING',title:'Charts & live data',description:'TradingView charts. Actual Base pool data.',sections:[
  ['Chart engine','Stockline uses TradingView Lightweight Charts for candles, volume, crosshair, zoom, pan and mobile pinch gestures. It does not embed a DexScreener chart or substitute the underlying US stock’s chart for the token’s pool history.'],
  ['Price and history','DexScreener supplies pool references and discovery; GeckoTerminal supplies historical OHLCV and recent swaps. Choose the chart pool and one of five intervals. If one pool has no history, the interface can check alternate discovered pools.'],
  ['Live updates','While the page is visible, pool references refresh about every 10 seconds. Observed prices update the current candle. Historical candles refresh about every minute. This is sampled data, not tick-by-tick streaming; live samples do not invent trade volume or fill missing historical bars.'],
  ['Provider delays','Public feeds have rate limits and coverage gaps. Successfully loaded history is cached locally. If history is unavailable, the chart labels live observed prices explicitly and retries. A reference price is not an executable swap quote.']
 ]},
 {id:'security',group:'REFERENCE',title:'Security & execution',description:'Know what your wallet is being asked to sign.',sections:[
  ['Transaction checks','The browser and server decode router calldata and bind token addresses, recipient, amount, minimum output and approval target to the reviewed trade. Unknown routers, unexpected native value, KyberSwap permits, KyberSwap fees and partial-fill KyberSwap routes are rejected.'],
  ['Approvals','Approvals use the exact sell amount, not unlimited allowance. Disconnecting does not revoke an approval already written onchain. Inspect and revoke allowances through your wallet when needed.'],
  ['Public operation','Pinned router allowlists and quote validation reduce some risks; they are not an independent audit. Issuer restrictions, contract risk, liquidity changes, compromised devices and malicious tokens still matter. Stockline has not completed an independent security audit.'],
  ['Local storage','Favorites, imported tokens, cached chart history and confirmed app activity are stored locally. Clearing browser data removes those records. The app never requests a private key or seed phrase.']
 ]},
 {id:'architecture',group:'BUILD',title:'Architecture',description:'A small client, explicit APIs, settlement on Base.',sections:[
  ['Request path','Browser → same-origin Express/Vercel APIs → routing and public data providers. Signed approvals and swaps go from the user’s wallet to allowlisted router contracts on Base. The backend does not sign transactions or hold private keys.'],
  ['Frontend','Vite serves a vanilla JavaScript interface. main.js owns wallet and trade state; site.js owns home/docs navigation; chart.js renders TradingView; view.js contains the terminal template. Shared validation runs on both client and server.'],
  ['Server','lib/api-app.js defines read-only HTTP endpoints. lib/routing.js gathers candidate routes. lib/contracts.js pins routers, factories and ABIs. api/*.js exposes the same app as Vercel functions; server.js runs it locally or in production.'],
  ['Trust boundaries','Treat provider responses as untrusted: validate encoded swap fields before showing a sign action. The RPC proxy allows selected read-only methods and fixed upstreams. The wallet is the signing boundary. Confirmed receipts are the settlement boundary.'],
  ['Capacity','Caches, in-flight deduplication, pacing and rate limits are per server process. Serverless instances do not share them. For higher traffic, configure a dedicated Base RPC and shared production caching/rate limits. No paid trading API key is currently required by the implemented routing flows.']
 ]},
 {id:'api',group:'BUILD',title:'API reference',description:'The server surface used by the interface.',sections:[
  ['GET /api/lifi','Use txHash and toChain to check a bridge transfer. The original preview endpoint with fromChain and token parameters returns estimates only.'],
  ['GET /api/status','Returns Base chain ID, execution mode, configured routing sources and curated crypto metadata. Use it to verify an API deployment.'],
  ['GET /api/stocks and /api/token','stocks returns issuer registry metadata. token?address=0x… reads a Base ERC-20 contract and returns contract_address, name, symbol, decimals and imported status. Invalid or unsupported contracts are rejected.'],
  ['GET /api/quote','Required query fields: sellToken, buyToken, sellAmount (raw integer units), taker (recipient address). Optional fields include toChain, provider and slippageBps (1–300). Choose auto, direct, kyber, lifi, uniswap, classic or slipstream for swaps. For bridges use auto, across or polymerStandard. The result includes router, spender, data, output, minimum output, expiry, sources and available comparisons. A returned quote is not proof a funded trade will succeed.'],
  ['GET /api/market, /api/candles and /api/trades','market accepts token. candles accepts pool, token and interval (5m, 15m, 1h, 4h, 1d). trades accepts pool and token. Pool/token relationships are checked for historical data. Coverage and provider rate limits apply.'],
  ['POST /api/rpc','A read-only JSON-RPC proxy for Base. Signing and broadcast methods are rejected. Never expose private RPC credentials using a VITE_ environment variable.'],
  ['Errors','Endpoints return JSON with an error field for failed requests. Invalid input generally returns 400/422; upstream failures generally return 502; local rate limits return 429. In-memory limits are best-effort per process.']
 ]},
 {id:'troubleshooting',group:'REFERENCE',title:'Troubleshooting',description:'Understand the state before retrying.',sections:[
  ['No executable route','Try Auto routing, a smaller amount, another quote asset or a different token. A discovered pool can be too shallow or incompatible. Importing a token does not create liquidity.'],
  ['Balance missing','Check the connected address and Base network, then refresh balances. Portfolio scans only listed/imported assets. Failed balance reads are shown separately from a zero balance.'],
  ['Chart delayed','Try Retry chart, another pool or another interval. Rate-limited public history feeds recover independently of swap routing. Live observed prices are labelled separately from historical candles.'],
  ['Approval succeeded but swap did not start','Approval and swap are separate transactions. After approval confirms, review again for a fresh quote, then sign the swap.'],
  ['Transaction pending or failed','Inspect the linked BaseScan receipt or your wallet. Do not resend simply because a data request failed. A reverted swap does not deliver tokens, but network gas can still be spent.'],
  ['Deployment','Use the Vite preset with root ./, npm run build and dist output. Deploy api/ functions as configured by vercel.json. Check /api/status and /api/stocks, then verify an eligible funded-wallet trade independently.']
 ]},
];
