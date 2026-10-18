import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { guide } from './lib/bottomGuide.js';
import { loadDaily } from './lib/marketData.js';
import { analyzeCandles } from './lib/indicators.js';
import { describeError, runAnalysis, SPECIALISTS } from './lib/agents.js';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const PORT = Number(process.env.PORT) || 3000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': MIME['.json'] });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  let data = '';
  for await (const chunk of req) {
    data += chunk;
    if (data.length > 10_000) throw new Error('요청이 너무 큽니다.');
  }
  return data ? JSON.parse(data) : {};
}

async function loadStock(symbol) {
  const stock = await loadDaily(symbol);
  const metrics = analyzeCandles(stock.candles);
  return { stock, metrics };
}

async function handleAnalyze(req, res) {
  const { symbol } = await readBody(req);
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-cache' });
  const emit = (event) => res.write(`${JSON.stringify(event)}\n`);
  try {
    const { stock, metrics } = await loadStock(symbol);
    emit({
      type: 'metrics',
      stock: { symbol: stock.symbol, name: stock.name, exchange: stock.exchange, currency: stock.currency },
      metrics,
      candles: stock.candles.slice(-120),
    });
    await runAnalysis(stock, metrics, emit);
    emit({ type: 'done' });
  } catch (err) {
    emit({ type: 'error', error: describeError(err) });
  }
  res.end();
}

async function serveStatic(req, res, pathname) {
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR)) return sendJson(res, 403, { error: 'forbidden' });
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch {
    sendJson(res, 404, { error: 'not found' });
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (req.method === 'GET' && url.pathname === '/api/guide') return sendJson(res, 200, guide);
    if (req.method === 'GET' && url.pathname === '/api/agents') {
      return sendJson(res, 200, SPECIALISTS.map(({ id, name, icon, role }) => ({ id, name, icon, role })));
    }
    if (req.method === 'GET' && url.pathname === '/api/metrics') {
      const { stock, metrics } = await loadStock(url.searchParams.get('symbol'));
      return sendJson(res, 200, { stock: { symbol: stock.symbol, name: stock.name }, metrics });
    }
    if (req.method === 'POST' && url.pathname === '/api/analyze') return await handleAnalyze(req, res);
    if (req.method === 'GET') return await serveStatic(req, res, url.pathname);
    sendJson(res, 405, { error: 'method not allowed' });
  } catch (err) {
    if (!res.headersSent) sendJson(res, 400, { error: describeError(err) });
    else res.end();
  }
});

server.listen(PORT, () => {
  console.log(`thepick 분석 서버: http://localhost:${PORT}`);
});
