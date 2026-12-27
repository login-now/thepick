// 국내 배당주 정리: Yahoo Finance 의 배당 이력(배당락일·주당배당금)으로 최근 12개월 배당수익률, 배당 주기, 연도별 배당, 연속 증가를 계산해 artifact/dividends.json 으로 저장한다.
// 실행: NODE_USE_ENV_PROXY=1 node scripts/dividends.mjs
import { readFile, writeFile } from 'node:fs/promises';
import { UNIVERSE } from './universe.js';

// 바닥 후보 리스트에 없는 대표 배당주 (리츠·인프라펀드·우선주·고배당 중소형주). 이름은 Yahoo 영문명으로 확인했다.
export const DIVIDEND_EXTRA = [
  ['088980', '맥쿼리인프라'], ['139130', 'iM금융지주'], ['003540', '대신증권'], ['030610', '교보증권'], ['001720', '신영증권'],
  ['002960', '한국쉘석유'], ['019680', '대교'], ['000210', 'DL'], ['092230', 'KPX홀딩스'], ['267290', '경동도시가스'], ['034950', '한국기업평가'],
  ['330590', '롯데리츠'], ['365550', 'ESR켄달스퀘어리츠'], ['395400', 'SK리츠'], ['088260', '이리츠코크렙'], ['293940', '신한알파리츠'],
  ['338100', 'NH프라임리츠'], ['357120', '코람코라이프인프라리츠'],
  ['005935', '삼성전자우'], ['005385', '현대차우'], ['005387', '현대차2우B'], ['066575', 'LG전자우'], ['051915', 'LG화학우'],
  ['003555', 'LG우'], ['000815', '삼성화재우'], ['006405', '삼성SDI우'], ['003545', '대신증권우'],
];

const KST = 9 * 3600, day = (t) => new Date((t + KST) * 1000).toISOString().slice(0, 10);
async function load(code) {
  const found = [];
  for (const s of [`${code}.KS`, `${code}.KQ`]) {
    const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${s}?range=10y&interval=1mo&events=div`, { headers: { 'User-Agent': 'Mozilla/5.0 thepick-analyzer' } });
    if (!r.ok) continue;
    const res = (await r.json())?.chart?.result?.[0];
    if (res?.meta?.regularMarketPrice) found.push(res);
  }
  if (!found.length) throw new Error('시세 없음');
  return found.reduce((a, b) => (b.meta.regularMarketTime > a.meta.regularMarketTime ? b : a)); // 옛 상장 기록이 아닌, 최근까지 거래된 쪽
}

const REIT = new Set(['088980', '088260']);
const kindOf = (code, name) => (/리츠$/.test(name) || REIT.has(code) ? '리츠·인프라' : /우B?$/.test(name) ? '우선주' : '보통주');

const list = [...UNIVERSE, ...DIVIDEND_EXTRA.filter(([c]) => !UNIVERSE.some(([u]) => u === c))];
const out = [], failed = [];
for (let i = 0; i < list.length; i += 8) {
  await Promise.all(list.slice(i, i + 8).map(async ([code, name]) => {
    try {
      const r = await load(code), m = r.meta;
      const asOfT = m.regularMarketTime, asOf = day(asOfT), price = m.regularMarketPrice;
      if (asOfT < Date.now() / 1000 - 30 * 86400) throw new Error(`최근 거래 없음(${asOf})`);
      const divs = Object.values(r.events?.dividends || {}).map((d) => ({ t: d.date, date: day(d.date), amount: Math.round(d.amount * 100) / 100 })).filter((d) => d.amount > 0).sort((a, b) => a.t - b.t);
      const Y = 365 * 86400, inWin = (k) => divs.filter((d) => d.t > asOfT - (k + 1) * Y && d.t <= asOfT - k * Y);
      const ttmList = inWin(0), ttm = ttmList.reduce((s, d) => s + d.amount, 0);
      // 직전 4회 중 가장 큰 배당보다 3배 넘게 큰 1회분은 특별배당이거나 데이터 오류일 수 있다. 정기 배당 기준 수익률은 그 회차를 직전 최대치로 바꿔 계산한다.
      const prevMax = (d) => { const i = divs.indexOf(d), p = divs.slice(Math.max(0, i - 4), i).map((x) => x.amount); return p.length >= 2 ? Math.max(...p) : Infinity; };
      const odd = ttmList.filter((d) => d.amount > prevMax(d) * 3);
      const regTtm = ttmList.reduce((s, d) => s + (odd.includes(d) ? prevMax(d) : d.amount), 0);
      // 주기는 최근 두 구간 중 많은 쪽으로 본다. 올해 횟수가 작년보다 적으면 최근 배당이 아직 반영되지 않았을 수 있다고 표시한다.
      const n = ttmList.length, n1 = inWin(1).length, nn = Math.max(n, n1);
      const freq = nn >= 10 ? '월배당' : nn >= 4 ? '분기배당' : nn >= 2 ? '반기배당' : nn === 1 ? '연 1회' : '없음';
      const missing = n > 0 && n < n1;
      // 연도별 비교는 달력 연도 대신 '최근 12개월, 그 전 12개월 …' 구간으로 한다 (배당기준일을 연말→이듬해 봄으로 옮긴 회사가 많아 달력 연도로 묶으면 0원인 해가 생긴다)
      const closes = r.timestamp.map((t, k) => [t, r.indicators.quote[0].close[k]]).filter((x) => x[1] != null);
      const closeAt = (t) => closes.filter((x) => x[0] <= t).at(-1)?.[1];
      const hist = [];
      for (let k = 5; k >= 0; k--) {
        const amt = inWin(k).reduce((s, d) => s + d.amount, 0), end = asOfT - k * Y, px = k === 0 ? price : closeAt(end);
        hist.push([day(end), Math.round(amt * 100) / 100, px ? Math.round((amt / px) * 10000) / 100 : null]);
      }
      const amts = hist.map((h) => h[1]);
      let streak = 0; for (let k = amts.length - 1; k > 0 && amts[k] > 0 && amts[k] >= amts[k - 1] * 0.98; k--) streak++; // 2% 이내 감소는 동결로 본다
      const a0 = amts.at(-4), a3 = amts.at(-1), cagr3 = a0 > 0 && a3 > 0 ? Math.round((Math.pow(a3 / a0, 1 / 3) - 1) * 1000) / 10 : null;
      const yieldPct = price ? Math.round((ttm / price) * 10000) / 100 : 0, regYieldPct = price ? Math.round((regTtm / price) * 10000) / 100 : 0;
      out.push({
        code, name, symbol: r.meta.symbol, market: r.meta.symbol.endsWith('.KQ') ? 'KOSDAQ' : 'KOSPI', kind: kindOf(code, name),
        asOf, price, ttm: Math.round(ttm * 100) / 100, yieldPct, regYieldPct, odd: odd.map((d) => d.date),
        freq, payments: n, missing, lastExDate: divs.at(-1)?.date ?? null, lastAmount: divs.at(-1)?.amount ?? null, streak, cagr3,
        hist, recent: divs.slice(-12).map((d) => [d.date, d.amount]),
      });
    } catch (e) { failed.push(`${code} ${name}: ${e.message}`); }
  }));
}
out.sort((a, b) => b.regYieldPct - a.regYieldPct);
const asOf = out.map((x) => x.asOf).sort().at(-1);
await writeFile(new URL('../artifact/dividends.json', import.meta.url), JSON.stringify({ asOf, generatedAt: new Date().toISOString(), stocks: out }));
console.log(`${out.length}개 종목, 기준일 ${asOf}, 배당 있음 ${out.filter((x) => x.ttm > 0).length}${failed.length ? `, 제외 ${failed.length}: ${failed.join('; ')}` : ''}`);
for (const x of out.slice(0, 30)) console.log(x.regYieldPct + '%', x.yieldPct + '%', x.name, x.kind, x.ttm, x.freq, x.odd.join(','), 'streak', x.streak, 'cagr', x.cagr3, x.hist.map((h) => h[1]).join('/'));
