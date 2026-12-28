// 시장 온도 스냅샷 → artifact/market.json
// VIX(미국 변동성 지수, '공포지수')와 코스피·코스닥 지수의 최근 1년 일봉 종가, 지수 RSI(14).
// 가이드의 '시장 온도' 칸과 AI 분석팀 프롬프트가 읽는다. 실행: NODE_USE_ENV_PROXY=1 node scripts/market.mjs
import { writeFile } from 'node:fs/promises';
import { rsi } from '../lib/indicators.js';

const KST = 9 * 3600e3;
async function series(sym) {
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=1y&interval=1d`, { headers: { 'User-Agent': 'Mozilla/5.0 thepick-analyzer' } });
  if (!r.ok) throw new Error(`${sym} ${r.status}`);
  const x = (await r.json()).chart.result[0], c = x.indicators.quote[0].close;
  const m = new Map();
  x.timestamp.forEach((t, i) => { if (c[i] != null) m.set(new Date(t * 1000 + KST).toISOString().slice(0, 10), Math.round(c[i] * 100) / 100); });
  return [...m];
}
const out = { asOf: new Date(Date.now() + KST).toISOString().slice(0, 16).replace('T', ' ') };
for (const [k, sym] of [['vix', '^VIX'], ['kospi', '^KS11'], ['kosdaq', '^KQ11']]) {
  const s = await series(sym), closes = s.map((z) => z[1]), r = rsi(closes);
  const last = r.filter((v) => v != null).at(-1);
  out[k] = { symbol: sym, date: s.at(-1)[0], close: s.at(-1)[1], rsi14: last == null ? null : Math.round(last * 10) / 10, high1y: Math.max(...closes), low1y: Math.min(...closes), series: s.slice(-250) };
}
await writeFile(new URL('../artifact/market.json', import.meta.url), JSON.stringify(out));
console.log(out.asOf, 'VIX', out.vix.close, out.vix.date, '| KOSPI', out.kospi.close, 'RSI', out.kospi.rsi14, '| KOSDAQ', out.kosdaq.close, 'RSI', out.kosdaq.rsi14);
