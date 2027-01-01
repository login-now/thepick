// 국내 상장 배당주 ETF → artifact/dividends.json 에 kind 'ETF' 로 합친다 (다시 실행하면 ETF 줄만 바꾼다)
// 대상: 네이버 ETF 목록 중 이름에 '배당' 또는 '리츠'가 들어간 ETF (레버리지·인버스 제외)
// 분배금 이력: Yahoo Finance, 운용사·총보수·기초지수·설명: 네이버 증권 ETF 정보
// 이어서 scripts/charts-dividends.mjs --reuse 를 실행하면 차트·찐바닥 점수·배당수익률 기준선이 채워진다.
// 실행: NODE_USE_ENV_PROXY=1 node scripts/etfs.mjs
import { readFile, writeFile } from 'node:fs/promises';
import { stability } from './divScore.js';

const A = (f) => new URL(`../artifact/${f}`, import.meta.url);
const UA = { 'User-Agent': 'Mozilla/5.0 thepick-analyzer' };
const num = (s) => { const v = Number(String(s ?? '').replace(/[^0-9.-]/g, '')); return Number.isFinite(v) ? v : null; };
async function json(url) { const r = await fetch(url, { headers: UA }); if (!r.ok) throw new Error(`${r.status}`); return r.json(); }
const KST = 9 * 3600, day = (t) => new Date((t + KST) * 1000).toISOString().slice(0, 10);

const r = await fetch('https://finance.naver.com/api/sise/etfItemList.nhn?etfType=0', { headers: UA });
const all = JSON.parse(new TextDecoder('euc-kr').decode(Buffer.from(await r.arrayBuffer()))).result.etfItemList;
const list = all.filter((x) => /배당|리츠|REIT/i.test(x.itemname) && !/레버리지|인버스|2X/i.test(x.itemname));
console.log(`ETF ${all.length}개 중 배당주 ETF ${list.length}개`);

const typeOf = (n) => (/리츠|REIT|부동산/i.test(n) ? '리츠' : /커버드콜|프리미엄|위클리|데일리/.test(n) ? '배당+커버드콜' : /채권|국채|혼합/.test(n) ? '배당+채권혼합'
  : /미국|글로벌|선진|일본|중국|유럽|S&P|다우|나스닥|아시아|인도/i.test(n) ? '해외 배당주' : '국내 배당주');
const now = Date.now() / 1000, Y = 365 * 86400, thisYear = new Date().getUTCFullYear();
const out = [], failed = [];
for (let i = 0; i < list.length; i += 6) {
  await Promise.all(list.slice(i, i + 6).map(async (e) => {
    const code = e.itemcode, name = e.itemname, price = e.nowVal;
    try {
      const [it, ch] = await Promise.all([json(`https://m.stock.naver.com/api/stock/${code}/integration`).catch(() => null), json(`https://query1.finance.yahoo.com/v8/finance/chart/${code}.KS?range=max&interval=3mo&events=div`)]);
      const divs = Object.values(ch?.chart?.result?.[0]?.events?.dividends || {}).filter((d) => d.amount > 0).sort((a, b) => a.date - b.date).map((d) => ({ t: d.date, date: day(d.date), amount: Math.round(d.amount * 100) / 100 }));
      const ti = Object.fromEntries((it?.totalInfos || []).map((t) => [t.code, t.value])), k = it?.etfKeyIndicator || {};
      // 연도별 분배금 합계 (3년 전 → 올해 직전 해). 올해는 아직 진행 중이면 빼고 직전 4개 연도를 쓴다
      const lastFull = thisYear - 1, yearSum = (y) => Math.round(divs.filter((d) => d.date.startsWith(String(y))).reduce((a, d) => a + d.amount, 0));
      const years = [lastFull - 3, lastFull - 2, lastFull - 1, lastFull].map(yearSum);
      const ttm = Math.round(divs.filter((d) => d.t > now - Y).reduce((a, d) => a + d.amount, 0) * 100) / 100;
      let streak = 0; for (let q = 3; q > 0 && years[q] > 0 && years[q] >= years[q - 1]; q--) streak++;
      const GAP = 456 * 86400; let histYears = 0;
      if (divs.length && now - divs.at(-1).t <= GAP) { let q = divs.length - 1; while (q > 0 && divs[q].t - divs[q - 1].t <= GAP) q--; histYears = Math.max(1, Math.round((now - divs[q].t) / Y)); }
      const n0 = divs.filter((d) => d.t > now - Y).length, n1 = divs.filter((d) => d.t > now - 2 * Y && d.t <= now - Y).length, nn = Math.max(n0, n1);
      const row = { code, name, market: 'KOSPI', kind: 'ETF', etfType: typeOf(name), price, mcap: e.marketSum ?? null, dps: Math.round(ttm), years, recordYM: divs.length ? divs.at(-1).date.slice(0, 7).replace('-', '.') : null,
        yieldPct: price && ttm ? Math.round((ttm / price) * 10000) / 100 : 0, special: false, firstTime: years.slice(0, 3).every((v) => v === 0), streak,
        cagr3: years[0] > 0 && years[3] > 0 ? Math.round((Math.pow(years[3] / years[0], 1 / 3) - 1) * 1000) / 10 : null,
        freq: nn >= 10 ? '월배당' : nn >= 4 ? '분기배당' : nn >= 2 ? '반기배당' : nn === 1 ? '연 1회' : null,
        lastExDate: divs.at(-1)?.date ?? null, lastAmount: divs.at(-1)?.amount ?? null, recent: divs.slice(-8).map((d) => [d.date, d.amount]),
        per: null, pbr: null, eps: null, cnsEps: null, foreignRate: null, hi52: num(ti.highPriceOf52WeeksAdjusted), lo52: num(ti.lowPriceOf52WeeksAdjusted), fin: null,
        about: String(it?.description || '').replace(/<br\s*\/?>/g, ' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 400) || null,
        industry: row0Industry(name), finYear: null, payout: null, cnsDps: null, cnsYieldPct: null,
        issuer: k.issuerName || ti.issueName || null, fee: k.totalFee ?? num(ti.fundPay), baseIdx: ti.etfBaseIdx || null, nav: num(k.nav), ret1y: k.returnRate1y ?? null,
        histYears, hist: divs.map((d) => [d.date, d.amount]),
        exMonths: [...new Set(divs.filter((d) => d.t > now - 2 * Y).map((d) => Number(d.date.slice(5, 7))))].sort((a, b) => a - b),
        nextEx: divs.filter((d) => d.t > now - Y).map((d) => { const t = new Date(d.date + 'T00:00:00Z'); t.setUTCFullYear(t.getUTCFullYear() + 1); return [t.toISOString().slice(0, 10), d.amount]; }) };
      row.regYieldPct = row.yieldPct;
      const st = stability(row); row.stab = st.score; row.stabParts = st.parts;
      if (divs.length) out.push(row); else failed.push(`${code} ${name}: 분배 이력 없음`);
    } catch (err) { failed.push(`${code} ${name}: ${err.message}`); }
  }));
  process.stdout.write(`\r${Math.min(i + 6, list.length)}/${list.length}`);
}
function row0Industry(n) { return typeOf(n) + ' ETF'; }
const div = JSON.parse(await readFile(A('dividends.json'), 'utf8'));
div.stocks = div.stocks.filter((x) => x.kind !== 'ETF').concat(out);
await writeFile(A('dividends.json'), JSON.stringify(div));
console.log(`\n저장 ${out.length}개, 제외 ${failed.length}`, failed.slice(0, 8));
const by = {}; for (const x of out) by[x.etfType] = (by[x.etfType] || 0) + 1; console.log(by);
for (const x of out.sort((a, b) => b.mcap - a.mcap).slice(0, 8)) console.log(x.name, x.etfType, x.freq, x.yieldPct, x.histYears, x.stab, x.fee, x.years.join('/'));
