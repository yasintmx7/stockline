export const template = `
<header>
  <a class="brand" href="/">▰ <span>stockline</span><small>EXCHANGE</small></a>
  <nav aria-label="Trading venue"><button id="perps" class="active">Perpetuals</button><button id="spot">Spot</button></nav>
  <span class="network" id="network">Hyperliquid mainnet</span>
  <span id="connection" class="connection" role="status">Connecting</span>
  <button id="connect" class="primary">Connect wallet ↗</button>
</header>
<div class="notice">Spot settles on Base · Perpetuals execute on Hyperliquid with a separately funded account.</div>
<div id="error-banner" role="alert" hidden><span id="error-message"></span><button id="retry">Retry data ↻</button><button id="dismiss-error" aria-label="Dismiss error">×</button></div>
<div class="mobile-nav" aria-label="Mobile sections"><button data-mobile="markets">Markets</button><button data-mobile="chart" class="active">Chart</button><button data-mobile="account">Account</button><button data-mobile="trade">Trade</button></div>
<main data-mobile-view="chart">
  <aside id="market-panel">
    <div class="section-title">Markets <span id="count">—</span></div>
    <input id="search" placeholder="Search markets…" aria-label="Search markets">
    <div class="filter-row"><button id="all-markets" class="active">All markets</button><button id="favorites-filter">★ Favorites</button></div>
    <div class="list-head"><span>Market</span><span>Price / 24h</span></div>
    <div id="markets" class="market-list">Loading live markets…</div>
    <div class="aside-note">Your keys. Your trades.<br><span>Wallet-signed execution.</span></div>
  </aside>
  <section class="terminal">
    <div class="ticker"><div><small id="venue">HYPERLIQUID / XYZ</small><h1 id="symbol">Select a market</h1></div><div><small id="price-label">Mark price</small><strong id="price">—</strong></div><div><small>24h change</small><strong id="change">—</strong></div><div><small>24h volume</small><strong id="volume">—</strong></div><div><small>Funding / hour</small><strong id="funding">—</strong></div></div>
    <div class="session-bar"><span id="session"></span><span id="reference-time">Reference timestamp unavailable</span></div>
    <div class="chart-head"><span>Price chart</span><div class="intervals" role="group" aria-label="Chart interval"><button data-interval="5m">5m</button><button data-interval="15m">15m</button><button data-interval="1h" class="active">1h</button><button data-interval="4h">4h</button><button data-interval="1d">1D</button></div><button id="refresh">Refresh ↻</button></div>
    <div class="chart-wrap"><canvas id="chart" role="img" aria-label="Candlestick price chart"></canvas><div id="chart-empty">Fetching market data…</div><div id="chart-tooltip" hidden></div></div>
    <div class="market-depth"><section><div class="section-title">Order book <small id="book-age">Waiting</small></div><div class="list-head"><span>Price</span><span>Size</span></div><div id="book" class="book empty">Select a market.</div></section><section><div class="section-title">Recent trades <small>Actual venue fills</small></div><div class="list-head"><span>Price / quantity</span><span>Time</span></div><div id="trades" class="trade-feed empty">Waiting for trades…</div></section></div>
    <section class="account-panel" id="account-panel"><div class="account-heading"><div class="account-tabs" role="tablist" aria-label="Account data"><button data-tab="positions" role="tab" aria-selected="true">Positions</button><button data-tab="orders" role="tab" aria-selected="false">Orders</button><button data-tab="portfolio" role="tab" aria-selected="false">Portfolio</button><button data-tab="history" role="tab" aria-selected="false">History</button></div><button id="account-refresh" aria-label="Refresh account">↻</button></div><div id="account-summary" class="account-summary"></div><div id="positions" class="empty" role="tabpanel">Connect a wallet to view your account.</div></section>
  </section>
  <section class="ticket" id="trade-panel">
    <div class="section-title">Place order <span class="live">● MAINNET</span></div>
    <div class="segments"><button id="buy" class="active">Buy / Long</button><button id="sell">Sell / Short</button></div>
    <label for="order-type">Order type</label><select id="order-type"><option value="market">Market</option><option value="limit">Limit</option></select>
    <div id="limit-wrap" hidden><label for="limit-price">Limit price</label><input id="limit-price" inputmode="decimal" placeholder="0.00"></div>
    <label for="size" id="size-label">Size (contract quantity)</label><input id="size" inputmode="decimal" placeholder="0.00"><div class="muted" id="size-help">Perpetual contract quantity</div>
    <div id="leverage-wrap"><label for="leverage">Isolated leverage</label><select id="leverage"><option value="1">1×</option><option value="2">2×</option><option value="3">3×</option><option value="5">5×</option></select></div>
    <label id="reduce-wrap" class="check"><input id="reduce" type="checkbox"> Reduce only</label>
    <div class="summary">
      <div><span>Execution</span><b id="execution">Hyperliquid / XYZ</b></div>
      <div><span>Slippage cap</span><b>0.50%</b></div>
      <div><span>Estimated notional</span><b id="notional">—</b></div>
      <div><span>Minimum received</span><b id="minimum">—</b></div>
      <div><span>Trading fee estimate</span><b id="fee-preview">Review to calculate</b></div>
      <div><span>Network gas</span><b id="gas-preview">—</b></div>
      <div><span>Hourly funding estimate</span><b id="funding-preview">—</b></div>
      <div><span>Est. liquidation price</span><b id="liq-preview">—</b></div>
    </div>
    <p class="fine" id="cost-note">Estimates depend on fills and funding. Liquidation preview applies only to a new isolated position.</p>
    <button class="primary action" id="review">Review order</button><button class="primary action" id="submit" hidden>Sign & submit</button>
    <p id="quote-expiry" class="muted"></p><p id="status" role="status" aria-live="polite">Connect your wallet to trade.</p>
    <a id="fund-link" href="https://app.hyperliquid.xyz/" target="_blank" rel="noreferrer">Fund / manage Hyperliquid account ↗</a>
    <p class="fine">Availability depends on jurisdiction and venue eligibility. Raw token quantities can differ from underlying shares. NAV is a reference, not an execution quote.</p>
  </section>
</main>
<footer><span>STOCKLINE / NON-CUSTODIAL TRADING</span><span id="updated">Waiting for live data</span></footer>
<dialog id="manage-dialog" aria-labelledby="manage-title">
  <div class="section-title"><h2 id="manage-title">Manage position</h2><button id="manage-close" aria-label="Close dialog">×</button></div>
  <p id="manage-description" class="muted"></p>
  <form id="manage-form">
    <div id="close-fields" hidden><label for="close-percent">Position to close</label><select id="close-percent"><option value="100">100% — full close</option><option value="50">50%</option><option value="25">25%</option></select></div>
    <div id="margin-fields" hidden><label for="margin-direction">Margin change</label><select id="margin-direction"><option value="add">Add collateral</option><option value="remove">Remove collateral</option></select><label for="margin-amount">Amount (USD collateral value)</label><input id="margin-amount" inputmode="decimal" placeholder="0.00"></div>
    <div id="stop-fields" hidden><label for="stop-kind">Exit type</label><select id="stop-kind"><option value="sl">Stop-loss</option><option value="tp">Take-profit</option></select><label for="stop-price">Trigger price</label><input id="stop-price" inputmode="decimal" placeholder="0.00"><p class="fine">Reduce-only market trigger for the current position quantity. Triggers are not guaranteed fills. Separate TP and SL orders are not OCO; review remaining orders after closing.</p></div>
    <button class="primary action" id="manage-review" type="submit">Review action</button>
  </form>
  <div id="manage-preview" class="review-box" hidden></div><p id="manage-status" role="status"></p><button class="primary action" id="manage-submit" hidden>Sign action in wallet</button>
</dialog>`;
