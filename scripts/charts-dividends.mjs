// 배당주 탭의 모든 종목에 대해
//  1) 바닥 후보 리스트에 없는 종목의 차트 데이터를 48개 묶음 파일 artifact/charts/s/{n}.json 으로 저장하고 (--reuse 면 있는 파일을 다시 쓴다)
//  2) 일봉으로 찐바닥 점수(lib/indicators.js, 바닥 후보 탭과 같은 계산)와 52주 위치를,
//  3) 월봉 + 배당 이력으로 지난 5년 배당수익률 밴드(현재 수익률이 과거 대비 얼마나 높은지 = 가격이 얼마나 싼지)를 계산해
//  dividends.json 에 적는다. scripts/dividends.mjs 와 scripts/charts.mjs 다음에 실행한다.
// 실행: NODE_USE_ENV_PROXY=1 node scripts/charts-dividends.mjs [--reuse]
import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import { buildChart, shardOf, SHARDS } from './chartData.js';
import { analyzeCandles, bottomScore, scoreGrade } from '../lib/indicators.js';
import { stability } from './divScore.js';

const A = (f) => new URL(`../artifact/${f}`, import.meta.url);
const read = async (f) => JSON.parse(await readFile(A(f), 'utf8'));
const exists = (f) => access(A(f)).then(() => true, () => false);
const reuse = process.argv.includes('--reuse');
const div = await read('dividends.json'), screen = await read('screen.json');
const inScreen = new Set(screen.stocks.map((s) => s.code));
await mkdir(A('charts/s/'), { recursive: true });

const shards = Array.from({ length: SHARDS }, () => ({}));
if (reuse) for (let n = 0; n < SHARDS; n++) if (await exists(`charts/s/${n}.json`)) Object.assign(shards[n], await read(`charts/s/${n}.json`));
const todo = div.stocks.filter((x) => !inScreen.has(x.code) && x.market !== 'KONEX' && !(reuse && shards[shardOf(x.code)][x.code]));
const failed = [];
for (let i = 0; i < todo.length; i += 8) {
  await Promise.all(todo.slice(i, i + 8).map(async (x) => {
    try {
      // 파일 크기를 줄이려고 주봉은 5년, 10분봉은 최근 10거래일만 둔다
      const c = await buildChart(`${x.code}.${x.market === 'KOSPI' ? 'KS' : 'KQ'}`, { keepW: 260, keepIDays: 10 });
      if (c.d.length < 60) throw new Error(`일봉 ${c.d.length}개`);
      shards[shardOf(x.code)][x.code] = c;
    } catch (e) { failed.push(`${x.code} ${x.name}: ${e.message}`); }
  }));
  process.stdout.write(`\r차트 ${Math.min(i + 8, todo.length)}/${todo.length}`);
}
for (let n = 0; n < SHARDS; n++) await writeFile(A(`charts/s/${n}.json`), JSON.stringify(shards[n]));

const pctile = (arr, q) => { const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.round((s.length - 1) * q)))]; };
const r2 = (v) => Math.round(v * 100) / 100;
let nb = 0, ny = 0;
for (const x of div.stocks) {
  const c = inScreen.has(x.code) ? await read(`charts/${x.code}.json`).catch(() => null) : shards[shardOf(x.code)][x.code];
  { const st = stability(x); x.stab = st.score; x.stabParts = st.parts; } // 안정성 점수 규칙을 바꿔도 이 단계에서 다시 계산된다
  x.chart = !!c;
  x.bottom = null; x.pos52 = null; x.yb = null; x.buyScore = null;
  if (!c) continue;
  // 찐바닥 점수: 최근 250거래일
  try {
    const candles = c.d.slice(-250).map(([date, open, high, low, close, volume]) => ({ date, open, high, low, close, volume }));
    const m = analyzeCandles(candles), score = bottomScore(m);
    x.bottom = { score, grade: scoreGrade(score), stage: m.ruleBasedStage, context: m.bottomContext, rsi: m.momentum.rsi14, dd: m.price.drawdownFromHighPct, asOf: m.asOf,
      signals: Object.fromEntries(Object.entries(m.bottomSignals).map(([k, s]) => [k, s.hit])) };
    nb++;
  } catch { /* 60거래일 미만 */ }
  // 52주 위치: 0 = 52주 최저가, 100 = 52주 최고가
  const y1 = c.d.slice(-250), lo = Math.min(...y1.map((b) => b[3])), hi = Math.max(...y1.map((b) => b[2])), cl = c.d.at(-1)[4];
  x.pos52 = { lo, hi, close: cl, pos: hi > lo ? Math.round(((cl - lo) / (hi - lo)) * 100) : null, fromLowPct: r2((cl / lo - 1) * 100), fromHighPct: r2((cl / hi - 1) * 100) };
  // 배당수익률 밴드: 매달 말 기준 '최근 12개월 배당 합 ÷ 그 달 종가' 를 지난 10년(120개월) 구해 현재 값과 비교
  // 가격 밴드 차트용으로 매달 종가(px)와 12개월 배당 합(tt)도 남긴다.
  const hist = (x.hist || []).map(([d, a]) => [Date.parse(d), a]);
  if (hist.length) {
    const Y = 365 * 864e5, series = [];
    for (const b of c.m.slice(-121)) {
      const end = Date.parse(b[0]) + 31 * 864e5, ttm = hist.filter(([t]) => t <= end && t > end - Y).reduce((s, [, a]) => s + a, 0);
      if (b[4] > 0) series.push([b[0].slice(0, 7), r2((ttm / b[4]) * 100), Math.round(b[4]), r2(ttm)]);
    }
    const now = Date.parse(c.d.at(-1)[0]) + 864e5, ttmNow = hist.filter(([t]) => t > now - Y).reduce((s, [, a]) => s + a, 0), cur = r2((ttmNow / cl) * 100);
    // 배당기준일을 옮긴 해에는 12개월 합에서 한 회차가 빠져 수익률이 잠깐 급락한다. 중간값의 절반 아래인 달은 빼고 본다.
    const med = pctile(series.map((s) => s[1]).filter((v) => v > 0), 0.5) || 0;
    for (const s of series) if (!(s[1] >= med * 0.5) || !(s[1] > 0)) { s[1] = null; s[3] = null; }
    const past = series.slice(0, -1).map((s) => s[1]).filter((v) => v > 0);
    if (past.length >= 24 && cur > 0) {
      const avg = r2(past.reduce((a, b) => a + b, 0) / past.length), sd = Math.sqrt(past.reduce((a, b) => a + (b - avg) ** 2, 0) / past.length);
      const hi = pctile(past, 0.9), lo = pctile(past, 0.1), mx = r2(Math.max(...past));
      // 밴드 폭은 좁게: 평균 구간은 평균 ±(표준편차/2, 최대 평균의 10%), 고배당 구간은 상위 10% 수익률부터 그 1.15배까지.
      // 어떤 구간도 수익률 3% 아래(너무 비싼 가격)로는 잡지 않는다.
      const FLOOR = 3, w = Math.min(sd / 2, avg * 0.1);
      const avgLo = r2(Math.max(FLOOR, avg - w)), avgHi = r2(Math.max(avg + w, avgLo * 1.2));
      const bHi = r2(Math.max(hi, avgHi, FLOOR)), bMax = r2(Math.max(bHi * 1.05, Math.min(mx, bHi * 1.15)));
      const P = (y) => Math.round(ttmNow / (y / 100));
      x.yb = { cur, avg, sd: r2(sd), hi, lo, max: mx, avgLo, avgHi, pct: Math.round((past.filter((v) => v < cur).length / past.length) * 100), months: past.length, ttm: r2(ttmNow),
        bHi, bMax, floor: FLOOR, floored: avg - w < FLOOR,
        priceAtHi: P(bHi), priceAtAvg: P(Math.max(avg, FLOOR)), priceAtMax: P(bMax), priceAvgUp: P(avgLo), priceAvgDn: P(avgHi),
        series: series.map((s) => s[1]), px: series.map((s) => s[2]), tt: series.map((s) => s[3]), from: series[0][0], to: series.at(-1)[0] };
      ny++;
    }
  }
  // 저가 매수 점수 = 찐바닥 40% + 수익률 밴드 위치 30% + 배당 안정성 30%
  if (x.bottom && x.yb) x.buyScore = Math.round(x.bottom.score * 0.4 + x.yb.pct * 0.3 + (x.stab ?? 0) * 0.3);
}
await writeFile(A('dividends.json'), JSON.stringify(div));
console.log(`\n차트 ${div.stocks.filter((x) => x.chart).length} · 찐바닥 ${nb} · 수익률 밴드 ${ny} · 실패 ${failed.length}${failed.length ? ': ' + failed.slice(0, 10).join('; ') : ''}`);
for (const x of [...div.stocks].filter((x) => x.buyScore != null).sort((a, b) => b.buyScore - a.buyScore).slice(0, 12))
  console.log(x.buyScore, x.name, '바닥', x.bottom.score, '밴드', x.yb.pct, `${x.yb.cur}% (10년 평균 ${x.yb.avg}%)`, '안정', x.stab);
