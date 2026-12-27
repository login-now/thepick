// 국내 배당주 전체 정리 → artifact/dividends.json
// 1) 네이버 증권 배당 목록(m.stock.naver.com/api/stocks/dividend): 배당 주는 국내 상장 종목 전부, 주당배당금(최근·1~3년 전), 배당수익률
// 2) 네이버 시가총액 목록: 시가총액(억원)
// 3) Yahoo Finance 배당 이력: 배당 주기, 최근 배당락일, 최근 배당 내역 (없으면 비워 둔다)
// 실행: NODE_USE_ENV_PROXY=1 node scripts/dividends.mjs
import { writeFile } from 'node:fs/promises';

const UA = { 'User-Agent': 'Mozilla/5.0 thepick-analyzer' };
const NAVER = 'https://m.stock.naver.com/api/stocks';
const num = (s) => { const v = Number(String(s ?? '').replace(/,/g, '')); return Number.isFinite(v) ? v : 0; };
async function json(url) { const r = await fetch(url, { headers: UA }); if (!r.ok) throw new Error(`${r.status} ${url}`); return r.json(); }

async function pages(path, key) {
  const out = [];
  for (let p = 1; p < 100; p++) {
    const d = await json(`${NAVER}/${path}${path.includes('?') ? '&' : '?'}page=${p}&pageSize=100`);
    out.push(...d[key]);
    if (!d[key].length || out.length >= d.totalCount) break;
  }
  return out;
}

const KST = 9 * 3600, day = (t) => new Date((t + KST) * 1000).toISOString().slice(0, 10);
async function yahooDivs(symbol) {
  try {
    const d = await json(`https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?range=5y&interval=3mo&events=div`);
    const ev = d?.chart?.result?.[0]?.events?.dividends;
    return Object.values(ev || {}).filter((x) => x.amount > 0).sort((a, b) => a.date - b.date).map((x) => ({ t: x.date, date: day(x.date), amount: Math.round(x.amount * 100) / 100 }));
  } catch { return null; }
}

const list = await pages('dividend', 'dividends');
console.log(`네이버 배당 목록 ${list.length}개`);
const caps = new Map();
for (const m of ['KOSPI', 'KOSDAQ']) for (const s of await pages(`marketValue/${m}`, 'stocks')) caps.set(s.itemCode, num(s.marketValue));
console.log(`시가총액 ${caps.size}개`);

const MARKET = { 0: 'KOSPI', 1: 'KOSDAQ', 2: 'KONEX' };
const REIT = new Set(['088980', '088260']);
const kindOf = (code, name) => (/리츠/.test(name) || REIT.has(code) ? '리츠·인프라' : /우[A-C]?$|\(전환\)$/.test(name) ? '우선주' : '보통주');
const now = Date.now() / 1000;
const out = [];
for (let i = 0; i < list.length; i += 12) {
  await Promise.all(list.slice(i, i + 12).map(async (x) => {
    const code = x.itemCode, name = x.stockName, market = MARKET[x.sosok] ?? 'KOSPI', price = num(x.closePrice);
    const years = [num(x.dividend3), num(x.dividend2), num(x.dividend1), num(x.dividend)]; // 3년 전 → 최근
    const [d3, , d1, d0] = years;
    // 최근 배당이 전년의 3배를 넘으면 특별배당이 섞였을 수 있다. 정기 배당 기준 수익률은 전년 배당으로 계산한다.
    const special = d1 > 0 && d0 > d1 * 3;
    const firstTime = years.slice(0, 3).every((v) => v === 0);
    const yieldPct = num(x.dividendRate), regYieldPct = special && price ? Math.round((d1 / price) * 10000) / 100 : yieldPct;
    let streak = 0; for (let k = 3; k > 0 && years[k] > 0 && years[k] >= years[k - 1]; k--) streak++;
    const cagr3 = d3 > 0 && d0 > 0 ? Math.round((Math.pow(d0 / d3, 1 / 3) - 1) * 1000) / 10 : null;
    const row = { code, name, market, kind: kindOf(code, name), price, mcap: caps.get(code) ?? null, dps: d0, years, recordYM: x.dividendDate?.replace(/^(\d\d)\.(\d\d)\.$/, '20$1.$2') ?? null,
      yieldPct, regYieldPct, special, firstTime, streak, cagr3, freq: null, lastExDate: null, lastAmount: null, recent: [] };
    if (market !== 'KONEX') {
      const divs = await yahooDivs(`${code}.${market === 'KOSPI' ? 'KS' : 'KQ'}`);
      if (divs?.length) {
        const Y = 365 * 86400, n0 = divs.filter((d) => d.t > now - Y).length, n1 = divs.filter((d) => d.t > now - 2 * Y && d.t <= now - Y).length, nn = Math.max(n0, n1);
        row.freq = nn >= 10 ? '월배당' : nn >= 4 ? '분기배당' : nn >= 2 ? '반기배당' : nn === 1 ? '연 1회' : null;
        row.lastExDate = divs.at(-1).date; row.lastAmount = divs.at(-1).amount;
        row.recent = divs.slice(-8).map((d) => [d.date, d.amount]);
      }
    }
    out.push(row);
  }));
  process.stdout.write(`\r${Math.min(i + 12, list.length)}/${list.length}`);
}
out.sort((a, b) => b.regYieldPct - a.regYieldPct);
await writeFile(new URL('../artifact/dividends.json', import.meta.url), JSON.stringify({ asOf: new Date().toISOString().slice(0, 10), source: '네이버 증권 배당 목록 + Yahoo Finance 배당 이력', stocks: out }));
console.log(`\n${out.length}개 저장 · 주기 확인 ${out.filter((x) => x.freq).length} · 시총 ${out.filter((x) => x.mcap).length} · 특별배당 의심 ${out.filter((x) => x.special).length}`);
for (const x of out.slice(0, 12)) console.log(x.regYieldPct, x.yieldPct, x.name, x.kind, x.mcap, x.freq, x.years.join('/'));
