// 분석 화면의 기간별 차트(10분봉·일봉·주봉·월봉) 데이터를 종목마다 artifact/charts/{code}.json 으로 저장한다.
// screen.json 의 종목·심볼을 그대로 쓰므로 scripts/screen.mjs 다음에 실행한다.
// 실행: NODE_USE_ENV_PROXY=1 node scripts/charts.mjs
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const BASE = 'https://query1.finance.yahoo.com/v8/finance/chart/';
const KST = 9 * 3600; // Yahoo 타임스탬프는 UTC 라서 한국 시간으로 바꿔 날짜·시각을 만든다
const kst = (t) => new Date((t + KST) * 1000).toISOString();

async function bars(symbol, range, interval) {
  const res = await fetch(`${BASE}${encodeURIComponent(symbol)}?range=${range}&interval=${interval}&includePrePost=false`, { headers: { 'User-Agent': 'Mozilla/5.0 thepick-analyzer' } });
  if (!res.ok) throw new Error(`${interval} HTTP ${res.status}`);
  const r = (await res.json())?.chart?.result?.[0];
  if (!r?.timestamp) return [];
  const q = r.indicators.quote[0], out = [];
  r.timestamp.forEach((t, i) => {
    if ([q.open[i], q.high[i], q.low[i], q.close[i]].some((v) => v == null)) return;
    out.push({ t, o: q.open[i], h: q.high[i], l: q.low[i], c: q.close[i], v: q.volume[i] ?? 0 });
  });
  return out;
}

// 일·주·월봉은 날짜(YYYY-MM-DD), 10분봉은 'YYYY-MM-DD HH:MM' 로 적는다. 같은 키가 겹치면(진행 중인 봉) 마지막 값을 쓴다.
function pack(list, keyOf) {
  const m = new Map();
  for (const b of list) {
    const k = keyOf(b.t), p = m.get(k);
    if (!p) m.set(k, { ...b });
    else { p.h = Math.max(p.h, b.h); p.l = Math.min(p.l, b.l); p.c = b.c; p.v += b.v; }
  }
  const r = (x) => Math.round(x * 100) / 100;
  return [...m].map(([k, b]) => [k, r(b.o), r(b.h), r(b.l), r(b.c), b.v]);
}
const day = (t) => kst(t).slice(0, 10);
// 5분봉 두 개를 묶어 10분봉으로 만든다 (Yahoo 에는 10분봉이 없다)
const tenMin = (t) => { const s = kst(t); return `${s.slice(0, 10)} ${s.slice(11, 14)}${Math.floor(Number(s.slice(14, 16)) / 10)}0`; };
const dedupe = (list) => { const m = new Map(); for (const b of list) m.set(b[0], b); return [...m.values()]; };
// Yahoo 는 진행 중인 주·월의 오늘 시세를 별도 봉으로 덧붙이므로, 같은 주·월이면 직전 봉에 합친다.
const monday = (k) => { const d = new Date(k + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
function mergeLive(list, period) {
  if (list.length < 2) return list;
  const a = list.at(-2), b = list.at(-1);
  if (period(a[0]) !== period(b[0])) return list;
  return [...list.slice(0, -2), [a[0], a[1], Math.max(a[2], b[2]), Math.min(a[3], b[3]), b[4], a[5] + b[5]]];
}

const screen = JSON.parse(await readFile(new URL('../artifact/screen.json', import.meta.url), 'utf8'));
await mkdir(new URL('../artifact/charts/', import.meta.url), { recursive: true });
const failed = [];
for (let i = 0; i < screen.stocks.length; i += 6) {
  await Promise.all(screen.stocks.slice(i, i + 6).map(async (s) => {
    try {
      const [d, w, m, i5] = await Promise.all([bars(s.symbol, '2y', '1d'), bars(s.symbol, '10y', '1wk'), bars(s.symbol, 'max', '1mo'), bars(s.symbol, '60d', '5m')]);
      const i10 = pack(i5, tenMin);
      const days = [...new Set(i10.map((b) => b[0].slice(0, 10)))].slice(-20); // 최근 20거래일(약 780개 봉)
      const data = {
        code: s.code, name: s.name, symbol: s.symbol,
        d: dedupe(pack(d, day)), w: mergeLive(dedupe(pack(w, day)), monday).slice(-400), m: mergeLive(dedupe(pack(m, day)), (k) => k.slice(0, 7)),
        i: i10.filter((b) => days.includes(b[0].slice(0, 10))),
      };
      await writeFile(new URL(`../artifact/charts/${s.code}.json`, import.meta.url), JSON.stringify(data));
    } catch (e) { failed.push(`${s.code} ${s.name}: ${e.message}`); }
  }));
  process.stdout.write(`\r${Math.min(i + 6, screen.stocks.length)}/${screen.stocks.length}`);
}
console.log(`\n완료${failed.length ? `, 실패 ${failed.length}: ${failed.join('; ')}` : ''}`);
