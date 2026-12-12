import express from 'express';
import app from './lib/api-app.js';

if (process.argv.includes('--production')) app.use(express.static('dist'));
else {
  const { createServer } = await import('vite');
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' });
  app.use(vite.middlewares);
}
app.listen(Number(process.env.PORT || 3000), '127.0.0.1', () => console.log('Stockline: http://localhost:' + (process.env.PORT || 3000)));
