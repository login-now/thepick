// 국내 주요 종목의 일봉을 받아 '찐바닥 점수'를 매기고 artifact/screen.json 으로 저장한다.
// 실행: NODE_USE_ENV_PROXY=1 node scripts/screen.mjs  (프록시가 없는 PC 에서는 그냥 node scripts/screen.mjs)
import { writeFile } from 'node:fs/promises';
import { UNIVERSE } from './universe.js';
import { loadDaily } from '../lib/marketData.js';
import { analyzeCandles, bottomScore, scoreGrade } from '../lib/indicators.js';

const KEEP = 250; // 분석기 차트·지표용으로 남기는 거래일 수
const results = [];
const failed = [];
for (let i = 0; i < UNIVERSE.length; i += 8) {
  await Promise.all(
    UNIVERSE.slice(i, i + 8).map(async ([code, name]) => {
      try {
        const stock = await loadDaily(code);
        const m = analyzeCandles(stock.candles);
        const score = bottomScore(m);
        results.push({
          code, name, symbol: stock.symbol,
          market: stock.symbol.endsWith('.KQ') ? 'KOSDAQ' : 'KOSPI',
          asOf: m.asOf, score, grade: scoreGrade(score), stage: m.ruleBasedStage, bottomContext: m.bottomContext,
          close: m.price.close, change1dPct: m.price.change1dPct, drawdownPct: m.price.drawdownFromHighPct,
          rsi: m.momentum.rsi14, signals: Object.fromEntries(Object.entries(m.bottomSignals).map(([k, s]) => [k, s.hit])),
          candles: stock.candles.slice(-KEEP).map((c) => [c.date, c.open, c.high, c.low, c.close, c.volume]),
        });
      } catch (e) {
        failed.push(`${code} ${name}: ${e.message}`);
      }
    }),
  );
}
results.sort((a, b) => b.score - a.score || a.drawdownPct - b.drawdownPct);
const asOf = results.map((r) => r.asOf).sort().at(-1);
await writeFile(new URL('../artifact/screen.json', import.meta.url), JSON.stringify({ asOf, generatedAt: new Date().toISOString(), stocks: results }));
console.log(`${results.length}개 종목, 기준일 ${asOf}${failed.length ? `, 실패 ${failed.length}: ${failed.join('; ')}` : ''}`);
for (const r of results.slice(0, 15)) console.log(r.score, r.grade, r.name, r.stage, r.drawdownPct, r.rsi);
