// 배당주 탭의 모든 종목(바닥 후보 리스트에 없는 종목)의 차트 데이터를 48개 묶음 파일 artifact/charts/s/{n}.json 으로 저장하고,
// dividends.json 의 각 종목에 차트가 있는지(chart: true)를 적는다. scripts/dividends.mjs 와 scripts/charts.mjs 다음에 실행한다.
// 실행: NODE_USE_ENV_PROXY=1 node scripts/charts-dividends.mjs
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { buildChart, shardOf, SHARDS } from './chartData.js';

const read = async (f) => JSON.parse(await readFile(new URL(`../artifact/${f}`, import.meta.url), 'utf8'));
const div = await read('dividends.json'), screen = await read('screen.json');
const inScreen = new Set(screen.stocks.map((s) => s.code));
const todo = div.stocks.filter((x) => !inScreen.has(x.code) && x.market !== 'KONEX');
await mkdir(new URL('../artifact/charts/s/', import.meta.url), { recursive: true });
const shards = Array.from({ length: SHARDS }, () => ({})), failed = [];
for (let i = 0; i < todo.length; i += 8) {
  await Promise.all(todo.slice(i, i + 8).map(async (x) => {
    try {
      // 파일 크기를 줄이려고 주봉은 5년, 10분봉은 최근 10거래일만 둔다
      const c = await buildChart(`${x.code}.${x.market === 'KOSPI' ? 'KS' : 'KQ'}`, { keepW: 260, keepIDays: 10 });
      if (c.d.length < 60) throw new Error(`일봉 ${c.d.length}개`);
      shards[shardOf(x.code)][x.code] = c;
    } catch (e) { failed.push(`${x.code} ${x.name}: ${e.message}`); }
  }));
  process.stdout.write(`\r${Math.min(i + 8, todo.length)}/${todo.length}`);
}
for (let n = 0; n < SHARDS; n++) await writeFile(new URL(`../artifact/charts/s/${n}.json`, import.meta.url), JSON.stringify(shards[n]));
const have = new Set([...inScreen, ...shards.flatMap((s) => Object.keys(s))]);
for (const x of div.stocks) x.chart = have.has(x.code);
await writeFile(new URL('../artifact/dividends.json', import.meta.url), JSON.stringify(div));
console.log(`\n차트 ${have.size}개(묶음 ${todo.length - failed.length}) · 실패 ${failed.length}${failed.length ? ': ' + failed.slice(0, 20).join('; ') : ''}`);
