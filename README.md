# Stockline

A branded, non-custodial **Base spot trading terminal**. Users review a real route, approve an exact sell amount when needed, and sign settlement transactions from their own wallets. Existing Base liquidity powers execution; Stockline does not currently deploy its own pools, vault, matching engine or leveraged protocol.

## Run

Node.js 22+:

```powershell
npm install
npm run dev
```

Open http://localhost:3000. No trading API key is required. Optionally copy `.env.example` to `.env` and set `BASE_RPC_URL` to a dedicated Base endpoint for higher capacity. Public Base RPCs are used otherwise. Never prefix a private RPC URL with `VITE_`.

Production: `npm run build`, then `npm start`. The standalone server binds to localhost; use HTTPS hosting/reverse proxy for public access.

## Vercel

Import using the **Vite** preset, root `./`, build `npm run build`, output `dist`. `vercel.json` supplies these settings, and the `api/` entrypoints deploy the server endpoints as functions. No `ZEROX_API_KEY` is used. Optional `BASE_RPC_URL` belongs in server environment variables. Redeploy after changing environment variables.

After deploying, check `/api/status`, `/api/stocks` and the market page. A deployment is not a verified funded trade.

## Wallet and network selection

The header and trade panel open the same network menu. Base is the only swap and bridge source. Selecting a destination opens Bridge with the eligible assets for that chain. Switching a wallet to Base requires an explicit action. The wallet panel displays the current wallet chain separately from balances read on Base.

Stockline detects EIP-6963 and legacy injected wallets, including wallet browsers on mobile. The current tab remembers the provider identifier and checks existing permissions on reload. Disconnect clears the local selection. Account, provider and chain changes invalidate reviewed orders and the app checks the wallet again before requesting a signature.

## Execution routes

| Mode | How it works | Dependencies |
| --- | --- | --- |
| Auto | Compare LI.FI and KyberSwap routes with direct pool quotes; choose estimated net output when comparable gas data exists | Public routing API + Base RPC |
| Direct | Discover pools through verified factories, simulate onchain quoter calls, and construct router calldata locally | Base RPC; no trading quote API |

Direct supports Uniswap V3 and three documented Aerodrome Slipstream factory/router generations. It searches configured fee/tick-spacing tiers for direct paths and same-protocol paths through WETH and USDC, with a bounded scan of up to 160 paths. Direct picks the highest output among scanned paths. Auto compares available routes using estimated output minus network gas where USD estimates are available, otherwise exact raw token output. Approval gas and Base L1 data fees may be excluded; this is not a guarantee of the best route across every pool. Cross-protocol, V4 and other liquidity may be accessible through Auto. If one engine fails, Auto can use the others. A manual selection never silently falls back.

The client and server decode router calldata and bind token addresses, amount, recipient, minimum output and approval target to the reviewed trade. The app rejects unknown routers, unexpected transaction value and KyberSwap routes with permits, extra fees or partial fills. Native ETH can be selected on either side. Uniswap and Slipstream settle WETH internally and unwrap native output to the recipient. Contract-address import reads name, symbol and decimals onchain, requires explicit import, and persists locally. Metadata is not token verification. Unsupported contracts, transfer taxes/restrictions or missing liquidity can prevent execution. Approval uses an exact amount and requires a fresh review afterward. Quotes expire after 20 seconds in the interface. Direct transactions include a deadline; executable minimum output protects against adverse price movement. Eligible token transfers and sufficient liquidity are still required.

## LI.FI swaps and bridges

The trade panel uses `/api/quote` for executable quotes and `/api/lifi?txHash=…&toChain=…` for delivery status. The original indicative endpoint remains available. The server defaults to the public LI.FI API with integrator `stockline`. Set `LIFI_API_KEY` and `LIFI_INTEGRATOR` on the server for authenticated requests. The legacy indicative endpoint requires both.

| From Base | Eligible destinations |
| --- | --- |
| USDC | Arc, Ethereum, Arbitrum, OP Mainnet, Polygon, Avalanche, Linea |
| ETH | Robinhood Chain, Ethereum, Arbitrum, OP Mainnet, Linea |

Selection depends on live liquidity. The destination wallet is the connected address. Verify access on both chains before sending, especially for smart accounts. The same address can have different owners or no deployment on a second chain. A successful Base receipt does not establish delivery. Recent bridges stores the last five visible transfers per account in this browser and lets users request updated status.

The shared decoder accepts the Base LI.FI Diamond with a single GenericSwapFacetV3 exchange step or same-asset Across V4 and Polymer Standard CCTP transfers. It permits an optional LI.FI fixed fee up to 1% of the input and checks that its encoded total matches the quote. The provider supplies exchange-specific inner calls, which rely on the Diamond's allowlist and wallet simulation. Unsupported methods, arbitrary destination calls and unrecognized bridge pairs are excluded. LI.FI estimates can change and the interface expiry does not enforce an onchain deadline on every provider.

## Market and account data

- Coinbase public registry supplies stock-token addresses, raw-unit decimals and issuer reference data. Presence in the registry does not imply executable liquidity.
- DexScreener supplies pool discovery, reference prices, liquidity and volume. GeckoTerminal supplies historical pool candles and confirmed swaps. Both are public keyless data services; rate limits and missing coverage are possible. Their failure does not inherently prevent a separately quoted swap.
- Popular Base crypto/stablecoin addresses are curated from the [CoinGecko Base token list](https://tokens.coingecko.com/base/all.json), alongside stock assets.
- TradingView Lightweight Charts renders actual Base pool candles, volume, crosshair and zoom/pan with five intervals. Pool selection and automatic alternate-pool recovery are included. There is no DexScreener chart embed.
- Live pool reference prices refresh approximately every 10 seconds while the page is visible; those observed samples update the current candle, and historical OHLCV refreshes approximately every minute. Sampled live OHLC is not a tick-by-tick trade feed; no volume or missing bars are invented. Public provider delays/rate limits still apply. Successful history is cached locally; when history is unavailable, the chart explicitly labels live-only observations and never invents historical candles. Historical requests share an in-flight cache and are paced per server process.
- Entering a sell amount automatically fetches a validated receive estimate after a short typing pause, including before wallet connection. Preview quotes cannot be submitted; review fetches a fresh wallet-bound quote.
- Favorites, token filtering, slippage settings, portfolio and mobile sections are included. No central order book, perpetuals, funding or liquidation UI is presented.
- Base balances are read onchain. Portfolio subtotal excludes assets with unavailable/stale pricing. USDC is shown at nominal dollar value; this is not a guarantee of its market price. No cost basis or spot P&L is invented.
- Confirmed app swaps are stored in this browser, scoped to the wallet address, with BaseScan receipts. Received quantities come from matching token Transfer logs. This is not a complete wallet index.
- The liquidity page shows existing pools and links to their protocols for LP management. It does not offer a Stockline LP token or guaranteed yield.
- US session labels describe scheduled NYSE hours and standard holidays, not actual market availability or exceptional closures. Pool trading and token policies may differ.

## Validation

`npm test` checks exact raw-unit amounts, minimum output, path encoding, calldata binding, approval target restrictions, NAV freshness, session times and route ranking. `npm run build` checks frontend bundling.

During development, public keyless buy quotes for NVDAc, AAPLc and TSLAc were checked. Both Auto and Direct USDC/WETH quotes were also checked, including decoded transaction fields. No funded-wallet approvals or swaps were signed or broadcast by the assistant. Quotes and builds do not prove a funded transaction will succeed.

Before public operation, verify eligible-wallet buy/sell execution, approvals, insufficient balances, liquidity failures and receipts end to end. Apply appropriate jurisdiction/issuer restrictions, capacity planning, monitoring and security review. In-memory caching and request limits are best-effort per process, not a distributed production rate limiter. Private keys are never requested by the app.

## Contract references

- [Uniswap Base deployments](https://developers.uniswap.org/docs/protocols/v3/deployments/v3-base-deployments)
- [Aerodrome Slipstream deployments and router interfaces](https://github.com/aerodrome-finance/slipstream)
- [KyberSwap router deployments](https://docs.kyberswap.com/developer-guide/aggregator-api/contracts)
- [Base stock registry](https://docs.base.org/sdks/tokenized-stocks/overview)

Routing addresses are pinned in `lib/contracts.js`; provider calldata must pass `lib/swap-validation.js`. This is an exchange frontend integration, not an audited standalone exchange protocol.
