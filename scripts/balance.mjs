// 재무상태표 요약(연간, 최근 4년) → artifact/balance.json. 단위 억원.
// 자산총계·부채총계·자본총계·유동자산·유동부채·현금성자산·총차입금·이익잉여금. Yahoo Finance fundamentals-timeseries.
// 대상: 찐바닥 종목(screen.json) + 찐바닥 배당주(dividends.json, 코넥스 제외).
// 실행: NODE_USE_ENV_PROXY=1 node scripts/balance.mjs
import { readFile, writeFile } from 'node:fs/promises';

const A = (f) => new URL(`../artifact/${f}`, import.meta.url);
const read = async (f) => JSON.parse(await readFile(A(f), 'utf8'));
const UA = { 'User-Agent': 'Mozilla/5.0 thepick-analyzer' };
const K = { ta: 'annualTotalAssets', tl: 'annualTotalLiabilitiesNetMinorityInterest', eq: 'annualStockholdersEquity', ca: 'annualCurrentAssets', cl: 'annualCurrentLiabilities', cash: 'annualCashAndCashEquivalents', debt: 'annualTotalDebt', re: 'annualRetainedEarnings' };

async function bs(sym) {
  const u = `https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/${sym}?type=${Object.values(K).join(',')}&period1=1577836800&period2=${Math.floor(Date.now() / 1000)}`;
  const r = await fetch(u, { headers: UA }); if (!r.ok) throw new Error(String(r.status));
  const res = (await r.json())?.timeseries?.result || [], by = {};
  for (const x of res) { const t = x.meta?.type?.[0]; for (const v of x[t] || []) if (v?.asOfDate) (by[v.asOfDate.slice(0, 4)] ??= {})[t] = Math.round(v.reportedValue.raw / 1e8); }
  const ys = Object.keys(by).sort().slice(-4).filter((y) => by[y][K.ta]);
  if (!ys.length) return null;
  return { y: ys, ...Object.fromEntries(Object.entries(K).map(([k, t]) => [k, ys.map((y) => by[y][t] ?? null)])) };
}

const screen = await read('screen.json'), div = await read('dividends.json');
const mk = new Map([...screen.stocks.map((s) => [s.code, s.market]), ...div.stocks.filter((s) => s.market !== 'KONEX').map((s) => [s.code, s.market])]);
const out = {}, failed = [];
const codes = [...mk.keys()];
for (let i = 0; i < codes.length; i += 6) {
  await Promise.all(codes.slice(i, i + 6).map(async (code) => {
    const m = mk.get(code), sfx = m === 'KOSDAQ' ? 'KQ' : m === 'KOSPI' ? 'KS' : null;
    try {
      let b = null; for (const s of sfx ? [sfx] : ['KS', 'KQ']) { b = await bs(`${code}.${s}`); if (b) break; }
      if (b) out[code] = b; else failed.push(`${code}: 없음`);
    } catch (e) { failed.push(`${code}: ${e.message}`); }
  }));
  process.stdout.write(`\r재무상태표 ${Math.min(i + 6, codes.length)}/${codes.length}`);
}
await writeFile(A('balance.json'), JSON.stringify({ asOf: new Date().toISOString().slice(0, 10), unit: '억원', stocks: out }));
console.log(`\n완료: ${Object.keys(out).length}종목, 실패 ${failed.length}`, failed.slice(0, 5));
