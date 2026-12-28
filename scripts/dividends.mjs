// 국내 배당주 전체 정리 → artifact/dividends.json
// 1) 네이버 증권 배당 목록(m.stock.naver.com/api/stocks/dividend): 배당 주는 국내 상장 종목 전부, 주당배당금(최근·1~3년 전), 배당수익률
// 2) 네이버 시가총액 목록: 시가총액(억원)
// 3) 네이버 종목별 정보·연간 실적: 업종, PER·PBR·EPS, 52주 최고·최저, 최근 3년 실적과 컨센서스(매출·영업이익·순이익·EPS·주당배당금·ROE·부채비율)
// 4) Yahoo Finance 전체 배당 이력: 배당 주기, 끊김 없는 배당 연수, 배당락 월 패턴, 다음 배당락 예상 (없으면 비워 둔다)
// 배당 안정성 점수(0~100)는 아래 stability() 의 규칙으로 계산한다. 바닥·수익률 밴드는 scripts/charts-dividends.mjs 가 이어서 채운다.
// 실행: NODE_USE_ENV_PROXY=1 node scripts/dividends.mjs
import { writeFile } from 'node:fs/promises';
import { stability } from './divScore.js';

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
    const d = await json(`https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?range=max&interval=3mo&events=div`);
    const ev = d?.chart?.result?.[0]?.events?.dividends;
    return Object.values(ev || {}).filter((x) => x.amount > 0).sort((a, b) => a.date - b.date).map((x) => ({ t: x.date, date: day(x.date), amount: Math.round(x.amount * 100) / 100 }));
  } catch { return null; }
}

const nil = (s) => (s == null || s === '-' || s === '' ? null : num(s));
async function naverDetail(code) {
  const [it, fa] = await Promise.all([json(`https://m.stock.naver.com/api/stock/${code}/integration`).catch(() => null), json(`https://m.stock.naver.com/api/stock/${code}/finance/annual`).catch(() => null)]);
  const info = Object.fromEntries((it?.totalInfos || []).map((t) => [t.code, nil(t.value?.replace(/[^0-9.,-]/g, ''))]));
  const fi = fa?.financeInfo, KEYS = { 매출액: 'rev', 영업이익: 'op', 당기순이익: 'ni', 영업이익률: 'opm', ROE: 'roe', 부채비율: 'debt', EPS: 'eps', PER: 'per', BPS: 'bps', PBR: 'pbr', 주당배당금: 'dps' };
  let fin = null;
  if (fi?.trTitleList?.length) {
    const cols = fi.trTitleList.map((t) => t.key);
    fin = { periods: fi.trTitleList.map((t) => [t.title.replace(/\.$/, ''), t.isConsensus === 'Y']), rows: {} };
    for (const r of fi.rowList || []) if (KEYS[r.title]) fin.rows[KEYS[r.title]] = cols.map((k) => nil(r.columns?.[k]?.value));
  }
  const cs = fa?.corporationSummary;
  return { industryCode: it?.industryCode ?? null, per: info.per ?? null, pbr: info.pbr ?? null, eps: info.eps ?? null, cnsEps: info.cnsEps ?? null, foreignRate: info.foreignRate ?? null,
    hi52: info.highPriceOf52Weeks ?? null, lo52: info.lowPriceOf52Weeks ?? null, fin, about: cs ? [cs.comment1, cs.comment2, cs.comment3].filter(Boolean).join(' ').slice(0, 400) : null };
}
const inds = new Map((await json(`${NAVER}/industry?page=1&pageSize=100`)).groups.map((g) => [String(g.no), g.name]));
console.log(`업종 ${inds.size}개`);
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
for (let i = 0; i < list.length; i += 8) {
  await Promise.all(list.slice(i, i + 8).map(async (x) => {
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
    const nd = await naverDetail(code);
    Object.assign(row, nd, { industry: inds.get(String(nd.industryCode)) ?? null });
    delete row.industryCode;
    // 배당성향 = 최근 실적 연도 주당배당금 ÷ EPS (연간 실적 표, 컨센서스 제외)
    const f = row.fin, act = f ? f.periods.map((x, k) => (x[1] ? -1 : k)).filter((k) => k >= 0) : [];
    const la = act.at(-1);
    row.finYear = la != null ? f.periods[la][0] : null;
    const fe = la != null ? f.rows.eps?.[la] : null, fd = la != null ? f.rows.dps?.[la] : null;
    row.payout = fe > 0 && fd != null ? Math.round((fd / fe) * 1000) / 10 : fe != null && fe <= 0 && fd > 0 ? -1 : null;
    const ci = f ? f.periods.findIndex((x) => x[1]) : -1, cdps = ci >= 0 ? f.rows.dps?.[ci] : null;
    row.cnsDps = cdps || null; row.cnsYieldPct = cdps && price ? Math.round((cdps / price) * 10000) / 100 : null;
    row.histYears = null; row.hist = []; row.exMonths = []; row.nextEx = [];
    if (market !== 'KONEX') {
      const divs = await yahooDivs(`${code}.${market === 'KOSPI' ? 'KS' : 'KQ'}`);
      if (divs?.length) {
        row.hist = divs.map((d) => [d.date, d.amount]);
        // 끊김 없는 배당 연수: 최근 배당부터 거슬러 올라가며 배당 사이 간격이 15개월을 넘지 않는 구간
        const GAP = 456 * 86400;
        if (now - divs.at(-1).t <= GAP) { let k = divs.length - 1; while (k > 0 && divs[k].t - divs[k - 1].t <= GAP) k--; row.histYears = Math.max(1, Math.round((now - divs[k].t) / (365 * 86400))); }
        else row.histYears = 0;
        const last12 = divs.filter((d) => d.t > now - 365 * 86400);
        row.exMonths = [...new Set(divs.filter((d) => d.t > now - 730 * 86400).map((d) => Number(d.date.slice(5, 7))))].sort((a, b) => a - b);
        // 다음 배당락 예상: 최근 12개월 배당락일에 1년을 더한 날짜(금액은 같은 회차 금액)
        row.nextEx = last12.map((d) => { const t = new Date(d.date + 'T00:00:00Z'); t.setUTCFullYear(t.getUTCFullYear() + 1); return [t.toISOString().slice(0, 10), d.amount]; });
        const Y = 365 * 86400, n0 = divs.filter((d) => d.t > now - Y).length, n1 = divs.filter((d) => d.t > now - 2 * Y && d.t <= now - Y).length, nn = Math.max(n0, n1);
        row.freq = nn >= 10 ? '월배당' : nn >= 4 ? '분기배당' : nn >= 2 ? '반기배당' : nn === 1 ? '연 1회' : null;
        row.lastExDate = divs.at(-1).date; row.lastAmount = divs.at(-1).amount;
        row.recent = divs.slice(-8).map((d) => [d.date, d.amount]);
      }
    }
    const st = stability(row); row.stab = st.score; row.stabParts = st.parts;
    out.push(row);
  }));
  process.stdout.write(`\r${Math.min(i + 8, list.length)}/${list.length}`);
}
out.sort((a, b) => b.regYieldPct - a.regYieldPct);
await writeFile(new URL('../artifact/dividends.json', import.meta.url), JSON.stringify({ asOf: new Date().toISOString().slice(0, 10), source: '네이버 증권 배당 목록 + Yahoo Finance 배당 이력', stocks: out }));
console.log(`\n${out.length}개 저장 · 주기 확인 ${out.filter((x) => x.freq).length} · 시총 ${out.filter((x) => x.mcap).length} · 특별배당 의심 ${out.filter((x) => x.special).length}`);
console.log(`업종 ${out.filter((x) => x.industry).length} · 실적표 ${out.filter((x) => x.fin).length} · 배당성향 ${out.filter((x) => x.payout != null).length} · 컨센서스 배당 ${out.filter((x) => x.cnsDps).length}`);
for (const x of out.slice(0, 12)) console.log(x.regYieldPct, x.name, x.industry, x.payout, x.histYears, x.stab, JSON.stringify(x.stabParts), x.exMonths.join(','));
