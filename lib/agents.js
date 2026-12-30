// 멀티 에이전트 종목 분석. 전문 에이전트 5개가 병렬로 분석하고, 총괄 에이전트가 종합 판정을 낸다.
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { guideAsPromptText } from './bottomGuide.js';

const MODEL = process.env.CLAUDE_MODEL || 'claude-opus-5-5';
// 안전 분류기가 요청을 거절하면 서버가 거절 사유에 맞는 모델로 자동 재시도한다.
const FALLBACK = { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' };

export function describeError(err) {
  if (err instanceof Anthropic.AuthenticationError) return 'Claude API 키가 없거나 올바르지 않습니다. .env 의 ANTHROPIC_API_KEY 를 확인하세요.';
  if (err instanceof Anthropic.RateLimitError) return 'Claude API 사용량 한도에 걸렸습니다. 잠시 후 다시 시도하세요.';
  if (err instanceof Anthropic.APIConnectionError) return 'Claude API 에 연결하지 못했습니다.';
  if (err instanceof Anthropic.APIError) return `Claude API 오류 (${err.status ?? '알 수 없음'})`;
  return err.message;
}

let client;
function getClient() {
  if (!client) client = new Anthropic();
  return client;
}

const Verdict = z.enum(['강한 바닥 신호', '바닥 형성 중', '관찰 필요', '하락 지속']);

const BaseReport = z.object({
  verdict: Verdict.describe('이 에이전트 관점의 결론'),
  score: z.number().describe('0~100. 높을수록 "찐 바닥"일 확률이 높다'),
  summary: z.string().describe('2~3문장 요약'),
  keyPoints: z.array(z.string()).describe('근거가 되는 핵심 관찰 3~5개, 수치 포함'),
  risks: z.array(z.string()).describe('이 판단이 틀릴 수 있는 이유 1~3개'),
});

const BottomReport = BaseReport.extend({
  signalChecks: z
    .array(
      z.object({
        id: z.string().describe('가이드의 신호 id'),
        title: z.string(),
        status: z.enum(['충족', '부분 충족', '미충족', '판단 불가']),
        comment: z.string(),
      }),
    )
    .describe('가이드의 7가지 신호 각각에 대한 판정'),
});

const RiskReport = BaseReport.extend({
  entryPlan: z
    .array(z.object({ step: z.string(), trigger: z.string(), weightPct: z.number(), priceZone: z.string() }))
    .describe('분할 진입 계획'),
  stopLoss: z.string().describe('손절 기준 가격과 이유'),
  targets: z.array(z.string()).describe('1차·2차 목표 구간과 근거'),
});

const ChiefReport = z.object({
  decision: z.enum(['분할 매수 시작', '정찰 매수만', '관망', '매수 금지']),
  confidence: z.number().describe('0~100'),
  bottomScore: z.number().describe('0~100 종합 찐바닥 점수'),
  stage: z.string().describe('가이드의 단계별 대응 중 현재 단계'),
  headline: z.string().describe('한 줄 결론'),
  rationale: z.array(z.string()).describe('판단 근거 3~5개. 에이전트 간 의견 충돌이 있으면 어떻게 정리했는지 포함'),
  actionPlan: z.array(z.string()).describe('지금 해야 할 행동 순서'),
  watchTriggers: z.array(z.string()).describe('판단을 바꿀 가격·이벤트 트리거'),
  shareSummary: z.string().describe('블로그·SNS에 그대로 올릴 수 있는 3~4문장 요약. 과장·매수 권유 표현 금지'),
});

const COMMON = `당신은 한국 개인투자자를 돕는 주식 분석 팀의 일원입니다.
팀의 판단 기준은 아래 '찐바닥 배당주 포착레이더' 가이드입니다. 가이드의 신호와 단계 용어를 그대로 사용하세요.
제공된 데이터에 없는 수치는 지어내지 말고, 모르면 모른다고 쓰세요. 모든 답변은 한국어로 작성합니다.
매수·매도를 단정적으로 권유하지 말고 조건부로 표현하세요.

${guideAsPromptText()}`;

export const SPECIALISTS = [
  {
    id: 'technical',
    name: '기술적 분석가',
    icon: '📈',
    schema: BaseReport,
    role: '이동평균, RSI, MACD, 볼린저밴드로 추세와 모멘텀을 판단합니다. 하락 추세가 끝났는지, 단순 반등인지 구분하는 데 집중하세요.',
  },
  {
    id: 'flow',
    name: '수급·거래량 분석가',
    icon: '📊',
    schema: BaseReport,
    role: '거래량, 투매 거래량, OBV, 상승일/하락일 거래량을 보고 매도세 소진과 매집 여부를 판단합니다. 거래량 없는 반등은 경계하세요.',
  },
  {
    id: 'bottom',
    name: '찐바닥 판정관',
    icon: '🎯',
    schema: BottomReport,
    role: '가이드의 7가지 신호를 하나씩 체크합니다. 규칙 기반 계산 결과(bottomSignals)를 출발점으로 삼되, 경계선에 있는 신호는 "부분 충족"으로 판정하고 이유를 쓰세요. fundamental 신호는 데이터가 없으면 "판단 불가"로 두세요.',
  },
  {
    id: 'news',
    name: '뉴스·펀더멘털 분석가',
    icon: '📰',
    schema: BaseReport,
    webSearch: true,
    role: '웹 검색으로 최근 1~3개월 뉴스, 실적, 공시, 업황을 확인하고 하락 원인이 해소되고 있는지, 악재에 둔감해졌는지 판단합니다. keyPoints에는 출처(매체명과 날짜)를 함께 적으세요.',
  },
  {
    id: 'risk',
    name: '리스크 매니저',
    icon: '🛡️',
    schema: RiskReport,
    role: '가이드의 분할 매수 원칙에 따라 진입 계획, 손절가, 목표 구간을 설계합니다. 손절가는 "바닥 근거가 무너지는 가격"(직전 스윙 저점 하단)으로 잡고, 손익비가 나쁘면 진입하지 말라고 쓰세요.',
  },
];

function marketPayload(stock, metrics) {
  const recent = stock.candles.slice(-30).map((c) => [c.date, c.open, c.high, c.low, c.close, c.volume]);
  return JSON.stringify(
    {
      stock: { symbol: stock.symbol, name: stock.name, exchange: stock.exchange, currency: stock.currency },
      metrics,
      recent30Candles: { columns: ['date', 'open', 'high', 'low', 'close', 'volume'], rows: recent },
    },
    null,
    1,
  );
}

async function runStructured({ system, user, schema, effort, webSearch }) {
  const messages = [{ role: 'user', content: user }];
  const params = {
    model: MODEL,
    max_tokens: 16000,
    system,
    output_config: { effort, format: betaZodOutputFormat(schema) },
    ...FALLBACK,
  };
  if (webSearch) params.tools = [{ type: 'web_search_20260209', name: 'web_search', max_uses: 6 }];

  // 웹 검색이 길어지면 pause_turn으로 끊겨 돌아오므로 이어서 요청한다.
  for (let turn = 0; turn < 4; turn++) {
    const res = await getClient().beta.messages.parse({ ...params, messages });
    if (res.stop_reason === 'pause_turn') {
      messages.push({ role: 'assistant', content: res.content });
      continue;
    }
    if (res.stop_reason === 'refusal') throw new Error('모델이 이 요청에 대한 응답을 거절했습니다.');
    if (res.stop_reason === 'max_tokens') throw new Error('응답이 길이 제한에 걸려 잘렸습니다.');
    if (!res.parsed_output) throw new Error('구조화된 응답을 해석하지 못했습니다.');
    return res.parsed_output;
  }
  throw new Error('웹 검색이 너무 오래 이어져 중단했습니다.');
}

/**
 * 전체 분석을 실행한다. onEvent로 진행 상황을 흘려보낸다.
 * 이벤트: {type:'agent_start'|'agent_done'|'agent_error', agent, ...} / {type:'chief_start'} / {type:'chief_done', report}
 */
export async function runAnalysis(stock, metrics, onEvent = () => {}) {
  const payload = marketPayload(stock, metrics);
  const today = new Date().toISOString().slice(0, 10);

  const results = await Promise.all(
    SPECIALISTS.map(async (agent) => {
      onEvent({ type: 'agent_start', agent: agent.id });
      try {
        const report = await runStructured({
          system: `${COMMON}\n\n# 당신의 역할: ${agent.name}\n${agent.role}`,
          user: `오늘은 ${today}입니다. 다음 종목을 당신의 역할 관점에서 분석하세요.\n\n${payload}`,
          schema: agent.schema,
          effort: 'medium',
          webSearch: agent.webSearch,
        });
        onEvent({ type: 'agent_done', agent: agent.id, report });
        return { agent: agent.id, name: agent.name, report };
      } catch (err) {
        const error = describeError(err);
        onEvent({ type: 'agent_error', agent: agent.id, error });
        return { agent: agent.id, name: agent.name, error };
      }
    }),
  );

  const ok = results.filter((r) => r.report);
  if (!ok.length) throw new Error(`모든 에이전트가 실패했습니다. ${results[0].error}`);

  onEvent({ type: 'chief_start' });
  const chief = await runStructured({
    system: `${COMMON}\n\n# 당신의 역할: 총괄 애널리스트(CIO)
전문 에이전트들의 보고서를 종합해 최종 판정을 내립니다. 의견이 엇갈리면 다수결이 아니라 근거의 질로 판단하세요.
가이드 원칙(신호 3개 미만이면 관찰, 분할 매수, 진입 전 손절가 설정)을 반드시 지키세요.`,
    user: `오늘은 ${today}입니다.\n\n## 시장 데이터\n${payload}\n\n## 전문 에이전트 보고서\n${JSON.stringify(results, null, 1)}`,
    schema: ChiefReport,
    effort: 'high',
  });
  onEvent({ type: 'chief_done', report: chief });

  return { specialists: results, chief };
}
