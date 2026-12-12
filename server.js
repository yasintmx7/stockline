import 'dotenv/config';
import express from 'express';
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '16kb' }));
async function upstream(url, options = {}) {
  const r = await fetch(url, { ...options, signal: AbortSignal.timeout(15000) });
  const data = await r.json();
  if (!r.ok) throw new Error(data.message || data.reason || `Upstream returned ${r.status}`);
  return data;
}
app.get('/api/status', (_, res) => res.json({ spotConfigured: Boolean(process.env.ZEROX_API_KEY), perpsVenue: 'Hyperliquid mainnet' }));
app.get('/api/stocks', async (_, res) => {
  try {
    const stocks = []; let page;
    do {
      const q = new URLSearchParams({ page_size: '500', include_zero_supply: 'false' });
      if (page) q.set('page_token', page);
      const data = await upstream(`https://api.coinbase.com/v1/tokenized-stocks?${q}`);
      if (!Array.isArray(data.tokens)) throw new Error('Unexpected token registry response');
      stocks.push(...data.tokens); page = data.next_page_token;
      if (stocks.length > 5000) throw new Error('Token registry pagination exceeded limit');
    } while (page);
    res.json(stocks);
  } catch (e) { res.status(502).json({ error: e.message }); }
});
app.get('/api/quote', async (req, res) => {
  if (!process.env.ZEROX_API_KEY) return res.status(503).json({ error: 'Set ZEROX_API_KEY in the server .env to enable live spot quotes.' });
  const { sellToken, buyToken, sellAmount, taker } = req.query;
  if (![sellToken, buyToken, taker].every(v => typeof v === 'string' && /^0x[0-9a-fA-F]{40}$/.test(v)) || !/^[1-9][0-9]{0,77}$/.test(sellAmount || '')) return res.status(400).json({ error: 'Invalid quote parameters' });
  try {
    const q = new URLSearchParams({ chainId: '8453', sellToken, buyToken, sellAmount, taker, slippageBps: '50' });
    res.json(await upstream(`https://api.0x.org/swap/allowance-holder/quote?${q}`, { headers: { '0x-api-key': process.env.ZEROX_API_KEY, '0x-version': 'v2' } }));
  } catch (e) { res.status(502).json({ error: e.message }); }
});
if (process.argv.includes('--production')) app.use(express.static('dist'));
else { const { createServer } = await import('vite'); const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' }); app.use(vite.middlewares); }
app.listen(Number(process.env.PORT || 3000), '127.0.0.1', () => console.log('Stockline: http://localhost:' + (process.env.PORT || 3000)));
