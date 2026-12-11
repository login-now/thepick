// Yahoo Finance 차트 API로 일봉을 가져온다. 한국 종목은 6자리 코드만 넣으면 KOSPI(.KS) → KOSDAQ(.KQ) 순으로 찾는다.

const BASE = 'https://query1.finance.yahoo.com/v8/finance/chart/';

export function candidateSymbols(input) {
  const s = String(input || '').trim().toUpperCase();
  if (!s) throw new Error('종목 코드를 입력하세요.');
  if (!/^[A-Z0-9.^=-]{1,20}$/.test(s)) throw new Error('종목 코드 형식이 올바르지 않습니다. 예: 005930, AAPL, 035720.KQ');
  if (/^\d{6}$/.test(s)) return [`${s}.KS`, `${s}.KQ`];
  return [s];
}

async function fetchChart(symbol) {
  const url = `${BASE}${encodeURIComponent(symbol)}?range=2y&interval=1d&includePrePost=false`;
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 thepick-analyzer' } });
  if (!res.ok) return null;
  const json = await res.json();
  const r = json?.chart?.result?.[0];
  if (!r?.timestamp) return null;
  const q = r.indicators.quote[0];
  const candles = [];
  r.timestamp.forEach((t, i) => {
    const c = { open: q.open[i], high: q.high[i], low: q.low[i], close: q.close[i], volume: q.volume[i] };
    if ([c.open, c.high, c.low, c.close].some((v) => v === null || v === undefined)) return;
    candles.push({ date: new Date(t * 1000).toISOString().slice(0, 10), ...c, volume: c.volume ?? 0 });
  });
  return {
    symbol: r.meta.symbol,
    name: r.meta.longName || r.meta.shortName || r.meta.symbol,
    currency: r.meta.currency,
    exchange: r.meta.fullExchangeName || r.meta.exchangeName,
    candles,
  };
}

export async function loadDaily(input) {
  // 6자리 코드는 KOSPI·KOSDAQ 양쪽에 옛 상장 기록이 남아 있을 수 있어, 가장 최근까지 거래된 쪽을 쓴다.
  const found = (await Promise.all(candidateSymbols(input).map(fetchChart))).filter((d) => d?.candles.length);
  if (found.length) return found.reduce((a, b) => (b.candles.at(-1).date > a.candles.at(-1).date ? b : a));
  throw new Error(`'${input}' 종목의 시세를 찾지 못했습니다.`);
}
