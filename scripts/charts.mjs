// 분석 화면의 기간별 차트(10분봉·일봉·주봉·월봉) 데이터를 종목마다 artifact/charts/{code}.json 으로 저장한다.
// screen.json 의 종목·심볼을 그대로 쓰므로 scripts/screen.mjs 다음에 실행한다.
// 실행: NODE_USE_ENV_PROXY=1 node scripts/charts.mjs
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { buildChart } from './chartData.js';

const screen = JSON.parse(await readFile(new URL('../artifact/screen.json', import.meta.url), 'utf8'));
await mkdir(new URL('../artifact/charts/', import.meta.url), { recursive: true });
const failed = [];
for (let i = 0; i < screen.stocks.length; i += 6) {
  await Promise.all(screen.stocks.slice(i, i + 6).map(async (s) => {
    try {
      const data = { code: s.code, name: s.name, symbol: s.symbol, ...(await buildChart(s.symbol)) };
      await writeFile(new URL(`../artifact/charts/${s.code}.json`, import.meta.url), JSON.stringify(data));
    } catch (e) { failed.push(`${s.code} ${s.name}: ${e.message}`); }
  }));
  process.stdout.write(`\r${Math.min(i + 6, screen.stocks.length)}/${screen.stocks.length}`);
}
console.log(`\n완료${failed.length ? `, 실패 ${failed.length}: ${failed.join('; ')}` : ''}`);
