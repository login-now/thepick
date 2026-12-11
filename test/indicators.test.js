import test from 'node:test';
import assert from 'node:assert/strict';
import { rsi, sma, analyzeCandles } from '../lib/indicators.js';
import { candidateSymbols } from '../lib/marketData.js';

function makeCandles(closes, volumes) {
  return closes.map((c, i) => ({
    date: new Date(Date.UTC(2026, 0, 1) + i * 86400000).toISOString().slice(0, 10),
    open: i ? closes[i - 1] : c,
    high: Math.max(c, i ? closes[i - 1] : c) * 1.005,
    low: Math.min(c, i ? closes[i - 1] : c) * 0.995,
    close: c,
    volume: volumes ? volumes[i] : 1000,
  }));
}

test('sma', () => {
  assert.deepEqual(sma([1, 2, 3, 4], 2), [null, 1.5, 2.5, 3.5]);
});

test('rsi는 상승만 있으면 100, 하락만 있으면 0', () => {
  const up = Array.from({ length: 30 }, (_, i) => 100 + i);
  const down = Array.from({ length: 30 }, (_, i) => 100 - i);
  assert.equal(rsi(up).at(-1), 100);
  assert.equal(rsi(down).at(-1), 0);
});

test('데이터가 부족하면 에러', () => {
  assert.throws(() => analyzeCandles(makeCandles(Array(30).fill(100))));
});

test('긴 하락 후 투매·반등이 있는 차트에서 바닥 신호를 잡는다', () => {
  const closes = [];
  for (let i = 0; i < 120; i++) closes.push(200 - i * 0.8); // 장기 하락
  closes.push(closes.at(-1) * 0.93); // 투매일
  for (let i = 0; i < 6; i++) closes.push(closes.at(-1) * 1.012); // 반등
  for (let i = 0; i < 6; i++) closes.push(closes.at(-1) * 0.995); // 눌림(직전 저점 위)
  for (let i = 0; i < 12; i++) closes.push(closes.at(-1) * 1.01); // 재상승
  const volumes = closes.map((_, i) => (i === 120 ? 5000 : i > 120 && closes[i] > closes[i - 1] ? 1800 : 900));
  const m = analyzeCandles(makeCandles(closes, volumes));

  assert.equal(m.bottomSignals.capitulation.hit, true);
  assert.equal(m.bottomSignals.oversold.hit, true);
  assert.equal(m.bottomSignals.maReclaim.hit, true);
  assert.equal(m.bottomSignals.volumeOnUp.hit, true);
  assert.equal(m.bottomSignals.fundamental.hit, null);
  assert.ok(m.price.drawdownFromHighPct < -40);
  assert.ok(m.technicalSignalCount >= 4);
});

test('종목 코드 후보', () => {
  assert.deepEqual(candidateSymbols(' 005930 '), ['005930.KS', '005930.KQ']);
  assert.deepEqual(candidateSymbols('aapl'), ['AAPL']);
  assert.throws(() => candidateSymbols('../etc'));
  assert.throws(() => candidateSymbols(''));
});

test('찐바닥 점수: 바닥 국면이 아니면 신호를 30%만 인정한다', async () => {
  const { bottomScore, scoreGrade } = await import('../lib/indicators.js');
  const sig = (hits) => Object.fromEntries(['capitulation', 'oversold', 'divergence', 'higherLow', 'maReclaim', 'volumeOnUp'].map((k) => [k, { hit: hits.includes(k) }]));
  const m = { bottomSignals: sig(['capitulation', 'oversold', 'higherLow', 'maReclaim']), price: { drawdownFromHighPct: -35 }, bottomContext: true };
  assert.equal(bottomScore(m), 63);
  assert.equal(scoreGrade(63), '바닥 형성 중');
  assert.equal(bottomScore({ ...m, bottomContext: false }), 19);
  const all = { bottomSignals: sig(['capitulation', 'oversold', 'divergence', 'higherLow', 'maReclaim', 'volumeOnUp']), price: { drawdownFromHighPct: -50 }, bottomContext: true };
  assert.equal(bottomScore(all), 100);
});
