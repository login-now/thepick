// 투자자별 매매동향(외국인·기관·개인 순매수 수량, 외국인 보유율) → artifact/flow/{n}.json (48개 묶음, chartData.js 의 shardOf 와 같은 묶음)
// 대상: 찐바닥 종목(screen.json) + 찐바닥 배당주(dividends.json) 전체. 네이버 증권 모바일 API, 최근 약 360거래일(60일씩 6번).
// 실행: NODE_USE_ENV_PROXY=1 node scripts/flow.mjs [--etf]  (--etf: 배당주 ETF만 받아 기존 묶음 파일에 더한다)
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { shardOf, SHARDS } from './chartData.js';

const A = (f) => new URL(`../artifact/${f}`, import.meta.url);
const read = async (f) => JSON.parse(await readFile(A(f), 'utf8'));
const UA = { 'User-Agent': 'Mozilla/5.0 thepick-analyzer' };
const num = (s) => Number(String(s ?? '').replace(/[+,%\s]/g, '')) || 0;
const PAGES = 6;

async function trend(code) {
  const rows = []; let before = null;
  for (let p = 0; p < PAGES; p++) {
    const r = await fetch(`https://m.stock.naver.com/api/stock/${code}/trend?pageSize=60${before ? `&bizdate=${before}` : ''}`, { headers: UA });
    if (!r.ok) throw new Error(String(r.status));
    const j = await r.json(); if (!Array.isArray(j) || !j.length) break;
    for (const x of j) if (!rows.length || x.bizdate < rows.at(-1).bizdate) rows.push(x);
    const last = rows.at(-1).bizdate, d = new Date(Date.UTC(+last.slice(0, 4), +last.slice(4, 6) - 1, +last.slice(6, 8) - 1));
    before = d.toISOString().slice(0, 10).replace(/-/g, '');
    if (j.length < 60) break;
  }
  rows.reverse();
  return { d: rows.map((x) => `${x.bizdate.slice(0, 4)}-${x.bizdate.slice(4, 6)}-${x.bizdate.slice(6, 8)}`), f: rows.map((x) => num(x.foreignerPureBuyQuant)), o: rows.map((x) => num(x.organPureBuyQuant)),
    p: rows.map((x) => num(x.individualPureBuyQuant)), h: rows.map((x) => num(x.foreignerHoldRatio)) };
}

const screen = await read('screen.json'), div = await read('dividends.json');
const onlyEtf = process.argv.includes('--etf');
const codes = onlyEtf ? div.stocks.filter((s) => s.kind === 'ETF').map((s) => s.code) : [...new Set([...screen.stocks.map((s) => s.code), ...div.stocks.filter((s) => s.market !== 'KONEX').map((s) => s.code)])];
const shards = Array.from({ length: SHARDS }, () => ({}));
if (onlyEtf) for (let n = 0; n < SHARDS; n++) Object.assign(shards[n], (await read(`flow/${n}.json`).catch(() => ({ stocks: {} }))).stocks);
const failed = [];
for (let i = 0; i < codes.length; i += 8) {
  await Promise.all(codes.slice(i, i + 8).map(async (code) => {
    try { const t = await trend(code); if (t.d.length) shards[shardOf(code)][code] = t; } catch (e) { failed.push(`${code}: ${e.message}`); }
  }));
  process.stdout.write(`\r수급 ${Math.min(i + 8, codes.length)}/${codes.length}`);
}
const asOf = new Date().toISOString().slice(0, 16).replace('T', ' ');
await mkdir(A('flow/'), { recursive: true });
for (let n = 0; n < SHARDS; n++) await writeFile(A(`flow/${n}.json`), JSON.stringify({ asOf, stocks: shards[n] }));
console.log(`\n완료: ${codes.length - failed.length}종목, 실패 ${failed.length}`, failed.slice(0, 5));
