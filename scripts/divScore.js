// 배당 안정성 점수(0~100). 오래 이어 온 배당을 가장 크게 본다.
// 연속 배당 35 + 최근 3년 유지·증가 15 + 배당성향 15 + 이익 15 + 재무 10 + 일회성 아님 10
const FIN_IND = /은행|보험|증권|금융|카드|캐피탈|리츠|부동산|창투|투자/;
export function stability(r) {
  const parts = {};
  parts.history = Math.round((Math.min(r.histYears ?? 0, 20) / 20) * 35);
  parts.growth = r.streak * 5;
  const p = r.payout;
  if (r.kind === 'ETF') { // ETF: 여러 종목에 나눠 담아 이익·재무 위험이 분산된다. 배당 이력과 분배금 유지·증가를 주로 본다
    parts.payout = 10; parts.earnings = 10; parts.balance = 8; parts.oneOff = r.firstTime ? 0 : 10;
    return { score: Object.values(parts).reduce((a, b) => a + b, 0), parts };
  }
  parts.payout = r.kind === '리츠·인프라' ? 9 : p == null ? 5 : p <= 0 ? 0 : p < 10 ? 9 : p <= 60 ? 15 : p <= 80 ? 10 : p <= 100 ? 6 : 2;
  const per = r.fin?.periods || [], eps = r.fin?.rows.eps || [];
  const e = eps.filter((v, k) => v != null && !per[k]?.[1]), ci = per.findIndex((x) => x[1]), ce = ci >= 0 ? eps[ci] : null;
  parts.earnings = e.length ? (e.every((v) => v > 0) ? 6 : 0) + (e.at(-1) >= e[0] ? 5 : 0) + (ce == null ? 2 : ce >= e.at(-1) ? 4 : 0) : 5;
  const debt = (r.fin?.rows.debt || []).filter((v, k) => v != null && !per[k]?.[1]).at(-1) ?? null;
  parts.balance = FIN_IND.test(r.industry || '') || r.kind === '리츠·인프라' ? 6 : debt == null ? 5 : debt <= 100 ? 10 : debt <= 200 ? 6 : 2;
  parts.oneOff = r.special || r.firstTime ? 0 : 10;
  return { score: Object.values(parts).reduce((a, b) => a + b, 0), parts };
}
export const STAB_MAX = { history: 35, growth: 15, payout: 15, earnings: 15, balance: 10, oneOff: 10 };
