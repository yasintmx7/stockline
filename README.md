# Stockline

Wallet-signed trading terminal. No simulated balances, candles, or fills.

## Run

Requires Node.js 22+.

```powershell
npm install
Copy-Item .env.example .env
# Set ZEROX_API_KEY in .env (never put it in client code).
npm run dev
```

Open http://localhost:3000. Production: `npm run build`, then `npm start`. The server binds to localhost; use an HTTPS reverse proxy to publish it.

## Deploy to Vercel

Import the repository using the Vite preset and root directory `./`. Build command: `npm run build`; output directory: `dist`. `vercel.json` supplies these defaults. The `api/` entrypoints deploy the shared backend as Vercel Functions; the standalone local server is not used in production on Vercel.

Add `ZEROX_API_KEY` as a server-side environment variable in Vercel for spot quotes. Do not prefix it with `VITE_`. Perpetual market data does not require this key. After deployment, check `/api/status` and `/api/stocks` before attempting any trades. Redeploy after changing environment variables.

## Execution

- Spot: Coinbase public token registry, Base wallet balances, 0x AllowanceHolder quotes, 0.5% slippage, exact-amount approvals and wallet-signed swaps. Re-review after approval to refresh the quote. Requires a server-side 0x API key, liquid markets, eligible wallet, USDC and Base ETH for gas.
- Perpetuals: live XYZ HIP-3 market discovery, candles, order books, positions, open orders, cancellation, isolated leverage, market IOC and GTC limit orders through the Hyperliquid SDK. Uses Hyperliquid mainnet, not Base. Requires a separately funded XYZ account and an eligible Hyperliquid user. The funding link opens the venue; no bridge or deposit implementation is included.
- Wallet: injected EVM provider, such as MetaMask. Keys never enter the app. No builder fee is configured.
- Spot reference NAV is not a live execution price. No stock chart is invented when historical data is unavailable. Quantities settle as raw tokens, not share equivalents.

## Terminal features

- Candles: 5m, 15m, 1h, 4h and daily, with OHLC/volume hover data and responsive canvas sizing.
- Live data: public WebSocket order book and actual trade stream, reconnect backoff, heartbeat, stale-data age and offline warnings. Venue metadata and account data refresh periodically.
- Positions: full / 50% / 25% reduce-only IOC closes; isolated collateral additions and removals; reduce-only TP/SL trigger exits. Every action has a fresh-state review and wallet signing step. Quantity changes invalidate a management review. Separate TP and SL orders are not OCO; remaining exits must be reviewed after closing.
- Portfolio: XYZ equity, gross exposure, margin utilization, unrealized P&L and allocations. Spot scans listed stock-token balances on Base and excludes missing or stale NAV from the priced subtotal.
- History: recent venue account fills (subject to the venue's 2,000-fill window). Spot history covers confirmed app swaps stored in the current browser; no external cost basis is inferred.
- Costs: account taker fee estimate including deployer scale and growth mode, signed funding estimate, spot gas and minimum output, and tier-aware liquidation estimate for new isolated positions. Estimates do not replace venue results. Existing-position liquidation is shown from account data.
- Favorites persist in browser storage, with separate spot and perpetual identities. Phone layouts provide Markets, Chart, Account and Trade sections.
- US reference session uses scheduled NYSE hours, standard holidays and common early closes with New York DST. It does not claim actual exchange status or cover exceptional closures, and is not an asset-specific calendar for foreign equities, commodities or FX.

## Validation and launch requirements

`npm test` checks order precision, slippage cap direction, raw-unit amounts, partial close quantities, exit trigger direction, maintenance-tier liquidation estimates, fees, venue errors and market calendars. `npm run build` checks bundling. A successful build does not verify funded execution. Independently test actual quotes, approvals, fills, rejections, cancellation, partial closes, margin changes and TP/SL using an eligible wallet before public launch. This is an unaudited integration, not a custom matching engine or audited exchange protocol.

Before public operation implement applicable jurisdiction and eligibility enforcement for the selected issuers and venues, production rate limits, monitoring, a persistent trade index and appropriate hosting security. The current app displays eligibility information but does not enforce location restrictions. No claims of public launch readiness are made.

References: https://docs.base.org/sdks/tokenized-stocks/overview · https://docs.0x.org/docs/introduction/quickstart/swap-tokens-with-0x-swap-api · https://github.com/nktkas/hyperliquid
