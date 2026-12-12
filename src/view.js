const icon=(path,cls='')=>`<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const search=icon('<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>');
const wallet=icon('<path d="M4 6h15v14H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h13v2"/><path d="M15 11h6v5h-6a2.5 2.5 0 0 1 0-5Z"/>');
const refresh=icon('<path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.6 8a7 7 0 0 1 11.5-2L20 9M4 15l2.9 3A7 7 0 0 0 18.4 16"/>');
const shield=icon('<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3Z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>');
export const walletIcon=wallet;
export const template=`
<header class="app-header">
  <a class="brand" href="/" aria-label="Stockline home"><svg class="brand-mark" viewBox="0 0 32 32" fill="none" aria-hidden="true"><path d="M4 8h24l-5 7H9l-5-7Zm5 10h14l5 7H4l5-7Z" fill="currentColor"/></svg><span>stockline<span class="brand-dot">.</span></span></a>
  <nav aria-label="Main navigation"><button data-page="trade" class="active">Trade</button><button data-page="portfolio">Portfolio</button><button data-page="liquidity">Liquidity</button></nav>
  <div class="header-actions"><span class="network"><i></i>Base</span><button id="connect" class="wallet-button">${wallet}Connect wallet</button></div>
</header>
<div class="notice"><div><span class="spot-pill">SPOT EXCHANGE</span><span class="notice-copy">Stocks meet onchain trading.</span></div><span class="notice-security">${shield}Your wallet. Your assets.</span></div>
<div id="error-banner" role="alert" hidden><span id="error-message"></span><button id="retry">Retry ${refresh}</button><button id="dismiss-error" aria-label="Dismiss error">×</button></div>
<div class="mobile-nav" aria-label="Trading sections"><button data-mobile="markets">Markets</button><button data-mobile="chart" class="active">Overview</button><button data-mobile="account">Account</button><button data-mobile="trade">Trade</button><button data-mobile="liquidity">Pools</button></div>
<main data-mobile-view="chart" data-page="trade">
  <aside id="market-panel">
    <div class="panel-heading"><h2>Markets</h2><span id="count" class="count-badge">—</span></div>
    <div class="search-field">${search}<input id="search" aria-label="Search markets" placeholder="Search markets"></div>
    <div class="filter-row"><button data-category="all" class="active">All assets</button><button data-category="stock">Stocks</button><button data-category="crypto">Crypto</button><button id="favorites-filter" aria-label="Show favorites" aria-pressed="false">☆</button></div>
    <div class="list-head"><span>Name</span><span>Price / 24h</span></div>
    <div id="markets" class="market-list"><div class="empty">Loading Base markets…</div></div>
    <div class="aside-note"><span class="status-dot"></span><span id="connection" role="status">Connecting to Base</span></div>
  </aside>
  <section class="terminal">
    <div class="trade-content">
      <div class="ticker">
        <div class="ticker-asset"><div><div class="ticker-title"><h1 id="symbol">Select a market</h1><span class="market-badge">SPOT</span></div><span id="asset-name" class="ticker-subtitle">Base mainnet</span></div></div>
        <div class="ticker-stats"><div><small>Market price</small><strong id="price">—</strong></div><div><small>24h change</small><strong id="change">—</strong></div><div><small>24h volume</small><strong id="volume">—</strong></div></div>
      </div>
      <div class="session-bar"><span id="session">Reference session</span><span id="reference-time">Loading pool data</span></div>
      <div class="chart-head"><div class="chart-title"><span class="chart-type">▥</span>Price chart</div><div class="intervals" role="group" aria-label="Chart interval"><button data-interval="5m">5m</button><button data-interval="15m">15m</button><button data-interval="1h" class="active">1h</button><button data-interval="4h">4h</button><button data-interval="1d">1D</button></div><button id="refresh" class="icon-button" aria-label="Refresh market data">${refresh}</button></div>
      <div class="chart-pool-controls"><label for="chart-pool">Chart pool</label><select id="chart-pool" aria-label="Chart liquidity pool"></select><button id="chart-retry">Retry chart</button><button id="chart-live" class="active" aria-pressed="true">Live · 10s</button></div><div class="ohlc-row"><span>O <b id="ohlc-open">—</b></span><span>H <b id="ohlc-high">—</b></span><span>L <b id="ohlc-low">—</b></span><span>C <b id="ohlc-close">—</b></span></div>
      <div class="chart-wrap"><div id="chart" role="img" aria-label="TradingView candlestick price chart"></div><div id="chart-empty">Select a market to view its price history.</div><div id="chart-tooltip" hidden></div></div>
      <div class="chart-source"><span id="chart-source">Actual pool trades · USD</span><a href="https://www.tradingview.com/" target="_blank" rel="noreferrer" title="Lightweight Charts™ — Copyright © 2025 TradingView, Inc.">TradingView Lightweight Charts™</a></div>
      <div class="market-depth">
        <section><div class="section-title"><h2>Liquidity</h2><small id="pool-count">Loading</small></div><div class="table-head"><span>Pool</span><span>Liquidity</span></div><div id="routes" class="route-list empty">Finding available pools…</div><p class="data-note">Pool data is indicative. Your quote determines execution.</p></section>
        <section><div class="section-title"><h2>Recent trades</h2><small id="trade-source"><span class="status-dot"></span>Onchain</small></div><div class="table-head trade-columns"><span>Price</span><span>Amount</span><span>Time</span></div><div id="trades" class="trade-feed empty">Loading confirmed trades…</div></section>
      </div>
    </div>
    <section class="account-panel" id="account-panel">
      <div class="account-heading"><div class="account-tabs" role="tablist" aria-label="Account data"><button data-tab="balances" role="tab" aria-selected="true">Balances</button><button data-tab="portfolio" role="tab" aria-selected="false">Portfolio</button><button data-tab="history" role="tab" aria-selected="false">Trade history</button></div><button id="account-refresh" class="icon-button" aria-label="Refresh account">${refresh}</button></div><div id="account-summary" class="account-summary"></div><div id="positions" class="empty" role="tabpanel">Connect your wallet to see your assets.</div>
    </section>
    <section id="liquidity-panel" class="liquidity-panel" hidden><div class="page-intro"><span class="eyebrow">BASE ECOSYSTEM</span><h2>Put your assets to work.</h2><p>Explore liquidity pools for the selected market. Provide liquidity through the underlying protocol to earn its trading fees.</p></div><div class="liquidity-disclosure">Liquidity is supplied by independent providers. Returns vary and your capital is at risk.</div><div class="section-title"><h2>Available pools</h2><small>Selected market</small></div><div id="liquidity-pools"></div><div class="liquidity-explainer"><h3>Manage your liquidity</h3><p>Pool deposits and withdrawals are managed on each protocol's own interface.</p><div><a href="https://app.uniswap.org/positions" target="_blank" rel="noreferrer">Uniswap positions ↗</a><a href="https://aerodrome.finance/liquidity" target="_blank" rel="noreferrer">Aerodrome liquidity ↗</a></div></div></section>
  </section>
  <section class="ticket" id="trade-panel">
    <div class="ticket-heading"><h2>Trade</h2><span class="market-badge">Market order</span></div>
    <div class="segments"><button id="buy" class="active" aria-pressed="true">Buy</button><button id="sell" aria-pressed="false">Sell</button></div>
    <div class="pay-card"><div class="field-heading"><label for="size" id="size-label">You pay</label><button class="token-badge" id="choose-input"><span id="input-token">USDC</span> ▾</button></div><div class="amount-field"><input id="size" inputmode="decimal" autocomplete="off" placeholder="0.00"><button id="max">MAX</button></div><div class="balance-line"><span id="balance-label">Connect to view balance</span></div></div>
    <button id="reverse-pair" class="reverse-pair" aria-label="Reverse swap tokens">⇅</button><div class="receive-card"><div class="field-heading"><span id="receive-label">You receive</span><button class="token-badge" id="choose-output">Select token ▾</button></div><strong id="output">—</strong><div><span>Minimum received</span><b id="minimum">—</b></div></div>
    <div class="quick-settings"><label for="slippage">Slippage tolerance</label><select id="slippage"><option value="10">0.10%</option><option value="50" selected>0.50%</option><option value="100">1.00%</option><option value="300">3.00%</option></select></div>
    <button class="primary action" id="review">Connect wallet to trade</button><button class="primary action" id="submit" hidden>Sign swap in wallet</button><p id="quote-expiry" class="quote-expiry"></p><p id="status" role="status" aria-live="polite">Connect your wallet to get started.</p>
    <details class="trade-settings"><summary>Routing & fees <span>⌄</span></summary><label for="route-provider">Routing preference</label><select id="route-provider"><option value="auto">Auto · recommended</option><option value="direct">Direct pools only</option></select><div class="summary"><div><span>Execution</span><b id="execution">Auto routing</b></div><div><span>Estimated network fee</span><b id="gas-preview">Quoted on review</b></div><div><span>Stockline fee</span><b>0%</b></div><div><span>Token approval</span><b id="allowance">Checked on review</b></div></div><p class="fine">Auto compares KyberSwap and direct Uniswap / Aerodrome routes. Direct routing checks single-hop and WETH / USDC bridge pools. Pool fees are included in output; network fees are separate. Comparison excludes approval gas and may exclude Base L1 data fees.</p></details>
    <div id="route-preview" class="route-preview" hidden></div><div id="route-comparison" class="route-comparison" hidden></div>
    <div class="custody-note">${shield}<span>You approve every transaction.<br>Your assets stay in your wallet until you trade.</span></div>
    <details class="asset-details"><summary>About this asset <span>⌄</span></summary><span id="asset-type">Token information</span><p id="nav-info">Reference NAV is not an execution price.</p><a id="asset-link" target="_blank" rel="noreferrer">View token contract ↗</a><p class="fine">Trading depends on available liquidity, issuer policies and your eligibility.</p></details>
  </section>
</main>
<dialog id="token-picker" aria-labelledby="picker-title"><div class="picker-heading"><h2 id="picker-title">Select token</h2><button id="picker-close" aria-label="Close token picker">✕</button></div><p class="muted">Base network · Search or paste a contract address</p><input id="token-search" placeholder="Name, symbol or 0x address" autocomplete="off"><div id="token-results"></div></dialog><footer><span class="footer-brand"><span class="status-dot"></span>BASE MAINNET <i>/</i> NON-CUSTODIAL SPOT</span><span id="updated">Connecting to market data</span><span class="footer-copy">© Stockline</span></footer>`;
