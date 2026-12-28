// 시장 온도 스냅샷 → artifact/market.json
// CNN 공포탐욕지수(최근 1년, 7개 세부 지표 포함), VIX(미국 변동성 지수, '공포지수')와 코스피·코스닥 지수의 최근 1년 일봉 종가, 지수 RSI(14).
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
// CNN 공포탐욕지수: production.dataviz.cnn.io (브라우저 User-Agent 가 없으면 거절한다)
try {
  const from = new Date(Date.now() - 366 * 864e5).toISOString().slice(0, 10);
  const r = await fetch(`https://production.dataviz.cnn.io/index/fearandgreed/graphdata/${from}`, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36', Referer: 'https://edition.cnn.com/' } });
  if (!r.ok) throw new Error(`CNN ${r.status}`);
  const d = await r.json(), f = d.fear_and_greed, R = (v) => (v == null ? null : Math.round(v * 10) / 10);
  const NAMES = { market_momentum_sp500: '주가 모멘텀(S&P500)', stock_price_strength: '신고가·신저가 종목 수', stock_price_breadth: '상승·하락 거래량', put_call_options: '풋·콜 옵션 비율', market_volatility_vix: '변동성(VIX)', junk_bond_demand: '정크본드 수요', safe_haven_demand: '안전자산 수요' };
  const day = (ms) => new Date(ms).toISOString().slice(0, 10);
  const m = new Map(); for (const p of d.fear_and_greed_historical.data) m.set(day(p.x), R(p.y));
  const series = [...m];
  out.fg = { date: f.timestamp.slice(0, 10), score: R(f.score), rating: f.rating, prevClose: R(f.previous_close), week: R(f.previous_1_week), month: R(f.previous_1_month), year: R(f.previous_1_year),
    low1y: Math.min(...series.map((z) => z[1])), high1y: Math.max(...series.map((z) => z[1])),
    parts: Object.entries(NAMES).map(([k, name]) => ({ name, score: R(d[k]?.score), rating: d[k]?.rating ?? null })), series };
} catch (e) { console.warn('공포탐욕지수 실패:', e.message); out.fg = null; }
await writeFile(new URL('../artifact/market.json', import.meta.url), JSON.stringify(out));
console.log(out.asOf, 'F&G', out.fg?.score, out.fg?.rating, '| VIX', out.vix.close, out.vix.date, '| KOSPI', out.kospi.close, 'RSI', out.kospi.rsi14, '| KOSDAQ', out.kosdaq.close, 'RSI', out.kosdaq.rsi14);
