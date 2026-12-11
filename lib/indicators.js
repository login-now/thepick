// 일봉 배열({date, open, high, low, close, volume}[])로 기술 지표와 '찐 바닥' 신호를 계산한다.

export function sma(values, period) {
  const out = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

export function ema(values, period) {
  const out = new Array(values.length).fill(null);
  const k = 2 / (period + 1);
  let prev = null;
  for (let i = 0; i < values.length; i++) {
    if (i < period - 1) continue;
    if (prev === null) {
      prev = values.slice(i - period + 1, i + 1).reduce((a, b) => a + b, 0) / period;
    } else {
      prev = values[i] * k + prev * (1 - k);
    }
    out[i] = prev;
  }
  return out;
}

// Wilder 방식 RSI
export function rsi(closes, period = 14) {
  const out = new Array(closes.length).fill(null);
  if (closes.length <= period) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) gain += d;
    else loss -= d;
  }
  gain /= period;
  loss /= period;
  out[period] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    gain = (gain * (period - 1) + Math.max(d, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period;
    out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}

export function macd(closes, fast = 12, slow = 26, signal = 9) {
  const ef = ema(closes, fast);
  const es = ema(closes, slow);
  const line = closes.map((_, i) => (ef[i] !== null && es[i] !== null ? ef[i] - es[i] : null));
  const start = line.findIndex((v) => v !== null);
  const sig = new Array(closes.length).fill(null);
  if (start >= 0) {
    const tail = ema(line.slice(start), signal);
    tail.forEach((v, j) => (sig[start + j] = v));
  }
  const hist = line.map((v, i) => (v !== null && sig[i] !== null ? v - sig[i] : null));
  return { line, signal: sig, hist };
}

export function bollinger(closes, period = 20, mult = 2) {
  const mid = sma(closes, period);
  const upper = new Array(closes.length).fill(null);
  const lower = new Array(closes.length).fill(null);
  for (let i = period - 1; i < closes.length; i++) {
    const win = closes.slice(i - period + 1, i + 1);
    const sd = Math.sqrt(win.reduce((a, v) => a + (v - mid[i]) ** 2, 0) / period);
    upper[i] = mid[i] + mult * sd;
    lower[i] = mid[i] - mult * sd;
  }
  return { mid, upper, lower };
}

export function obv(closes, volumes) {
  const out = [0];
  for (let i = 1; i < closes.length; i++) {
    const dir = Math.sign(closes[i] - closes[i - 1]);
    out.push(out[i - 1] + dir * volumes[i]);
  }
  return out;
}

// 좌우 window 봉보다 낮은 지점을 스윙 저점으로 본다.
export function swingLows(lows, window = 5) {
  const idx = [];
  for (let i = window; i < lows.length - window; i++) {
    let isLow = true;
    for (let j = i - window; j <= i + window; j++) {
      if (j !== i && lows[j] < lows[i]) {
        isLow = false;
        break;
      }
    }
    if (isLow) idx.push(i);
  }
  return idx;
}

const last = (arr) => arr[arr.length - 1];
const round = (v, d = 2) => (v === null || v === undefined || Number.isNaN(v) ? null : Number(v.toFixed(d)));
const pct = (a, b) => (a / b - 1) * 100;

export function analyzeCandles(candles) {
  if (candles.length < 60) throw new Error('지표 계산에 필요한 데이터(최소 60거래일)가 부족합니다.');

  const closes = candles.map((c) => c.close);
  const lows = candles.map((c) => c.low);
  const highs = candles.map((c) => c.high);
  const volumes = candles.map((c) => c.volume);
  const n = candles.length;
  const close = last(closes);

  const ma20 = sma(closes, 20);
  const ma60 = sma(closes, 60);
  const ma120 = sma(closes, 120);
  const vol20 = sma(volumes, 20);
  const rsi14 = rsi(closes);
  const m = macd(closes);
  const bb = bollinger(closes);
  const obvArr = obv(closes, volumes);

  const lookback = Math.min(n, 252);
  const high52 = Math.max(...highs.slice(-lookback));
  const low52 = Math.min(...lows.slice(-lookback));

  // 1. 투매 거래량: 최근 60일 중 거래량 2.5배 + (-3% 이하 하락 또는 긴 아래꼬리)
  let capitulation = null;
  for (let i = n - 60; i < n; i++) {
    if (i < 21 || !vol20[i - 1]) continue;
    const ratio = volumes[i] / vol20[i - 1];
    const chg = pct(closes[i], closes[i - 1]);
    const c = candles[i];
    const range = c.high - c.low;
    const lowerWick = range > 0 ? (Math.min(c.open, c.close) - c.low) / range : 0;
    if (ratio >= 2.5 && (chg <= -3 || lowerWick >= 0.5)) {
      capitulation = { date: c.date, volumeRatio: round(ratio), changePct: round(chg), lowerWickRatio: round(lowerWick) };
    }
  }

  // 2. 과매도
  const minRsi20 = Math.min(...rsi14.slice(-20).filter((v) => v !== null));
  const belowLowerBand = closes.slice(-20).some((c, j) => c < bb.lower[n - 20 + j]);
  const oversold = last(rsi14) < 30 || minRsi20 < 30 || belowLowerBand;

  // 3·4. 스윙 저점 기반: 다이버전스, 저점 상승
  const lowsIdx = swingLows(lows, 5).filter((i) => i >= n - 120);
  let divergence = false;
  let higherLow = false;
  let lastTwoLows = null;
  if (lowsIdx.length >= 2) {
    const [a, b] = lowsIdx.slice(-2);
    lastTwoLows = [
      { date: candles[a].date, price: round(lows[a]), rsi: round(rsi14[a]) },
      { date: candles[b].date, price: round(lows[b]), rsi: round(rsi14[b]) },
    ];
    divergence = lows[b] < lows[a] && rsi14[a] !== null && rsi14[b] !== null && rsi14[b] > rsi14[a];
    higherLow = lows[b] > lows[a] && close > lows[b];
  }

  // 5. 단기 이평 회복 + MACD 골든크로스(최근 10일)
  const ma20Slope = ma20[n - 1] - ma20[n - 6];
  let macdCross = false;
  for (let i = n - 10; i < n; i++) {
    if (m.hist[i - 1] !== null && m.hist[i - 1] < 0 && m.hist[i] >= 0) macdCross = true;
  }
  const maReclaim = close > ma20[n - 1] && ma20Slope >= 0;

  // 6. 상승일/하락일 거래량 비교(최근 10일), OBV 10일 추세
  let upVol = 0;
  let upCnt = 0;
  let downVol = 0;
  let downCnt = 0;
  for (let i = n - 10; i < n; i++) {
    if (closes[i] > closes[i - 1]) {
      upVol += volumes[i];
      upCnt++;
    } else if (closes[i] < closes[i - 1]) {
      downVol += volumes[i];
      downCnt++;
    }
  }
  const upAvg = upCnt ? upVol / upCnt : 0;
  const downAvg = downCnt ? downVol / downCnt : 0;
  const obvRising = obvArr[n - 1] > obvArr[n - 11];
  const volumeOnUp = upAvg > downAvg && obvRising;

  const signals = {
    capitulation: { hit: Boolean(capitulation), detail: capitulation },
    oversold: { hit: oversold, detail: { rsiNow: round(last(rsi14)), rsiMin20d: round(minRsi20), belowLowerBand20d: belowLowerBand } },
    divergence: { hit: divergence, detail: { lastTwoSwingLows: lastTwoLows } },
    higherLow: { hit: higherLow, detail: { lastTwoSwingLows: lastTwoLows } },
    maReclaim: { hit: maReclaim, detail: { ma20: round(ma20[n - 1]), ma20Slope5d: round(ma20Slope), macdGoldenCross10d: macdCross } },
    volumeOnUp: { hit: volumeOnUp, detail: { upDayAvgVolume: Math.round(upAvg), downDayAvgVolume: Math.round(downAvg), obvRising10d: obvRising } },
    // 펀더멘털 신호는 가격 데이터로 판정할 수 없어 AI 에이전트(뉴스·펀더멘털)가 채운다.
    fundamental: { hit: null, detail: '가격 데이터로 판정 불가 — 뉴스·펀더멘털 에이전트가 판단' },
  };
  const technicalHits = Object.values(signals).filter((s) => s.hit === true).length;

  // 단계는 앞 단계의 근거(과매도·투매·큰 낙폭)가 있을 때만 매긴다. 상승 추세 중의 이평 회복을 바닥으로 오인하지 않기 위해서다.
  const drawdown = pct(close, high52);
  const bottomContext = signals.oversold.hit || signals.capitulation.hit || drawdown <= -20;
  let stage = '바닥 국면 아님 · 바닥 판별 대상 아님';
  if (bottomContext) {
    stage = '하락 지속 · 바닥 신호 부족';
    if (signals.oversold.hit || signals.capitulation.hit) stage = '1단계 · 관찰 구간';
    if (signals.divergence.hit || signals.higherLow.hit) stage = '2단계 · 정찰 매수 구간';
    if (signals.maReclaim.hit && signals.volumeOnUp.hit && technicalHits >= 3) stage = '3단계 · 확인 매수 구간';
    if (stage.startsWith('3단계') && signals.higherLow.hit && close > (ma60[n - 1] ?? Infinity)) stage = '4단계 · 추세 편승 구간';
  }

  return {
    asOf: last(candles).date,
    price: {
      close: round(close),
      change1dPct: round(pct(close, closes[n - 2])),
      change20dPct: round(pct(close, closes[n - 21])),
      high52w: round(high52),
      low52w: round(low52),
      drawdownFromHighPct: round(drawdown),
      fromLowPct: round(pct(close, low52)),
    },
    trend: {
      ma20: round(ma20[n - 1]),
      ma60: round(ma60[n - 1]),
      ma120: round(ma120[n - 1]),
      closeVsMa20Pct: round(pct(close, ma20[n - 1])),
      closeVsMa60Pct: ma60[n - 1] ? round(pct(close, ma60[n - 1])) : null,
      closeVsMa120Pct: ma120[n - 1] ? round(pct(close, ma120[n - 1])) : null,
    },
    momentum: {
      rsi14: round(last(rsi14)),
      macd: round(last(m.line), 4),
      macdSignal: round(last(m.signal), 4),
      macdHist: round(last(m.hist), 4),
      bbLower: round(last(bb.lower)),
      bbUpper: round(last(bb.upper)),
    },
    volume: {
      last: last(volumes),
      avg20: Math.round(vol20[n - 1]),
      ratioToAvg20: round(last(volumes) / vol20[n - 1]),
    },
    bottomSignals: signals,
    bottomContext,
    technicalSignalCount: technicalHits,
    ruleBasedStage: stage,
    supportLevels: {
      recentSwingLow: lastTwoLows ? lastTwoLows[1].price : round(Math.min(...lows.slice(-60))),
      low60d: round(Math.min(...lows.slice(-60))),
    },
  };
}

// 가이드 신호를 가중합한 0~100 '찐바닥 점수'. 다이버전스·저점 상승처럼 확인 신호일수록 무겁다.
// 바닥 국면(과매도·투매·고점 대비 -20% 이상 하락)이 아니면 같은 신호도 추세 중 눌림일 뿐이라 30%만 인정한다.
export const SIGNAL_WEIGHTS = { capitulation: 15, oversold: 10, divergence: 20, higherLow: 20, maReclaim: 15, volumeOnUp: 15 };

export function bottomScore(metrics) {
  let score = 0;
  for (const [key, w] of Object.entries(SIGNAL_WEIGHTS)) if (metrics.bottomSignals[key]?.hit === true) score += w;
  const dd = metrics.price.drawdownFromHighPct;
  score += dd <= -40 ? 5 : dd <= -30 ? 3 : dd <= -20 ? 1 : 0;
  if (!metrics.bottomContext) score *= 0.3;
  return Math.min(100, Math.round(score));
}

export function scoreGrade(score) {
  if (score >= 70) return '강한 바닥 신호';
  if (score >= 45) return '바닥 형성 중';
  if (score >= 20) return '관찰 필요';
  return '바닥 신호 없음';
}
