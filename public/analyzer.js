const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const $ = (id) => document.getElementById(id);
const fmt = (v, d = 0) => (v === null || v === undefined ? '-' : Number(v).toLocaleString('ko-KR', { maximumFractionDigits: d }));

const SIGNAL_LABELS = {
  capitulation: '투매(항복) 거래량',
  oversold: '과매도 구간',
  divergence: '상승 다이버전스',
  higherLow: '저점 상승 구조',
  maReclaim: '20일선 회복',
  volumeOnUp: '상승일 거래량 증가',
  fundamental: '하락 원인 해소',
};
const QUICK = [['005930', '삼성전자'], ['000660', 'SK하이닉스'], ['035420', 'NAVER'], ['035720', '카카오'], ['AAPL', '애플'], ['TSLA', '테슬라']];

const verdictClass = (v) =>
  ({ '강한 바닥 신호': 'good', '분할 매수 시작': 'good', '바닥 형성 중': 'warn', '정찰 매수만': 'warn', '관찰 필요': 'neutral', '관망': 'neutral', '하락 지속': 'bad', '매수 금지': 'bad' })[v] || 'neutral';
const list = (items) => `<ul>${(items || []).map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`;
const scoreBar = (n) => `<div class="score-bar" title="${n}/100"><span style="width:${Math.max(0, Math.min(100, n))}%"></span></div>`;

let agents = [];
fetch('/api/agents').then((r) => r.json()).then((a) => (agents = a));

$('chips').innerHTML = QUICK.map(([c, n]) => `<button class="chip" type="button" data-code="${c}">${n}</button>`).join('');
$('chips').addEventListener('click', (e) => {
  const code = e.target.dataset?.code;
  if (code) {
    $('symbol').value = code;
    $('form').requestSubmit();
  }
});
$('form').addEventListener('submit', (e) => {
  e.preventDefault();
  analyze($('symbol').value.trim());
});

function showError(msg) {
  $('error').textContent = msg;
  $('error').classList.remove('hidden');
}

function renderAgentShells() {
  $('agents').innerHTML = agents
    .map(
      (a) => `<div class="card agent-card" id="agent-${a.id}">
        <div class="agent-head"><span class="icon">${a.icon}</span><span class="name">${esc(a.name)}</span><span class="status">대기</span></div>
        <div class="body small muted">${esc(a.role)}</div></div>`,
    )
    .join('');
}

function setAgentStatus(id, cls, text) {
  const el = document.querySelector(`#agent-${id} .status`);
  if (!el) return;
  el.className = `status ${cls}`;
  el.innerHTML = cls === 'running' ? `<span class="spinner"></span> ${text}` : text;
}

function renderAgentReport(id, r) {
  const body = document.querySelector(`#agent-${id} .body`);
  if (!body) return;
  let extra = '';
  if (r.signalChecks) {
    const icon = { 충족: '🟢', '부분 충족': '🟡', 미충족: '⚪', '판단 불가': '❔' };
    extra += `<div class="sub">7가지 신호 판정</div><ul class="signal-list">${r.signalChecks
      .map((s) => `<li><span>${icon[s.status] || '•'}</span><span><b>${esc(s.title)}</b> · ${esc(s.comment)}</span></li>`)
      .join('')}</ul>`;
  }
  if (r.entryPlan) {
    extra += `<div class="sub">분할 진입 계획</div><ul>${r.entryPlan
      .map((p) => `<li><b>${esc(p.step)}</b> (${fmt(p.weightPct)}%) · ${esc(p.priceZone)} — ${esc(p.trigger)}</li>`)
      .join('')}</ul><div class="sub">손절</div><p style="margin:0">${esc(r.stopLoss)}</p><div class="sub">목표</div>${list(r.targets)}`;
  }
  body.className = 'body';
  body.innerHTML = `
    <div><span class="pill ${verdictClass(r.verdict)}">${esc(r.verdict)}</span> <span class="small muted">바닥 점수 ${fmt(r.score)}</span></div>
    ${scoreBar(r.score)}
    <p style="margin:4px 0">${esc(r.summary)}</p>
    <div class="sub">근거</div>${list(r.keyPoints)}
    ${extra}
    <div class="sub">반대 시나리오</div>${list(r.risks)}`;
}

function renderMetrics({ stock, metrics: m, candles }) {
  $('stock-title').textContent = `${stock.name} (${stock.symbol}) · ${m.asOf} 기준`;
  const kpis = [
    ['현재가', `${fmt(m.price.close, 2)} ${stock.currency || ''}`],
    ['52주 고점 대비', `${fmt(m.price.drawdownFromHighPct, 1)}%`],
    ['52주 저점 대비', `+${fmt(m.price.fromLowPct, 1)}%`],
    ['RSI(14)', fmt(m.momentum.rsi14, 1)],
    ['20일선 대비', `${fmt(m.trend.closeVsMa20Pct, 1)}%`],
    ['거래량/20일 평균', `${fmt(m.volume.ratioToAvg20, 2)}배`],
  ];
  $('kpis').innerHTML = kpis.map(([l, v]) => `<div class="kpi"><div class="label">${l}</div><div class="value">${v}</div></div>`).join('');
  $('rule-stage').textContent = m.ruleBasedStage;
  $('rule-signals').innerHTML = Object.entries(m.bottomSignals)
    .map(([k, s]) => `<li><span>${s.hit === true ? '🟢' : s.hit === false ? '⚪' : '❔'}</span>${SIGNAL_LABELS[k] || k}</li>`)
    .join('') + `<li class="small muted">가격 데이터로 확인된 신호 ${m.technicalSignalCount}/6</li>`;
  drawChart(candles, m.supportLevels.recentSwingLow);
}

function drawChart(candles, support) {
  const W = 600, H = 220, P = 8;
  const closes = candles.map((c) => c.close);
  const ma = closes.map((_, i) => (i >= 19 ? closes.slice(i - 19, i + 1).reduce((a, b) => a + b, 0) / 20 : null));
  const all = [...closes, support].filter((v) => v !== null);
  const min = Math.min(...all), max = Math.max(...all);
  const x = (i) => P + (i / (closes.length - 1)) * (W - 2 * P);
  const y = (v) => H - P - ((v - min) / (max - min || 1)) * (H - 2 * P);
  const path = (arr) => arr.map((v, i) => (v === null ? '' : `${arr[i - 1] == null ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`)).join('');
  $('chart').innerHTML = `
    <line class="support" x1="${P}" x2="${W - P}" y1="${y(support)}" y2="${y(support)}" />
    <path class="ma" d="${path(ma)}" />
    <path class="price" d="${path(closes)}" />
    <text x="${P}" y="14">${fmt(max, 2)}</text><text x="${P}" y="${H - 4}">${fmt(min, 2)}</text>`;
}

function renderChief(c) {
  const el = $('chief');
  el.classList.remove('hidden');
  el.innerHTML = `
    <div class="eyebrow">총괄 애널리스트 최종 판정</div>
    <div class="headline">${esc(c.headline)}</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
      <span class="pill ${verdictClass(c.decision)}">${esc(c.decision)}</span>
      <span class="pill neutral">${esc(c.stage)}</span>
      <span class="small muted">찐바닥 점수 ${fmt(c.bottomScore)} · 확신도 ${fmt(c.confidence)}</span>
    </div>
    <div style="margin:12px 0">${scoreBar(c.bottomScore)}</div>
    <div class="grid grid-2">
      <div><h3>판단 근거</h3>${list(c.rationale)}</div>
      <div><h3>지금 할 일</h3>${list(c.actionPlan)}<h3>판단을 바꿀 트리거</h3>${list(c.watchTriggers)}</div>
    </div>
    <h3 style="margin-top:12px">공유용 요약</h3>
    <div class="share" id="share">${esc(c.shareSummary)}</div>
    <button class="btn btn-ghost" id="copy" type="button" style="margin-top:10px">요약 복사</button>`;
  $('copy').onclick = async () => {
    await navigator.clipboard.writeText(`${c.shareSummary}\n\n※ 투자 참고용 정보이며 매수·매도 권유가 아닙니다.`);
    $('copy').textContent = '복사됨 ✓';
  };
}

async function analyze(symbol) {
  if (!symbol) return;
  $('error').classList.add('hidden');
  $('chief').classList.add('hidden');
  $('result').classList.add('hidden');
  $('go').disabled = true;
  $('go').innerHTML = '<span class="spinner"></span> 분석 중';
  try {
    const res = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol }),
    });
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value;
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const line of lines) if (line.trim()) handle(JSON.parse(line));
    }
  } catch (err) {
    showError(`분석 중 오류가 발생했습니다: ${err.message}`);
  } finally {
    $('go').disabled = false;
    $('go').textContent = '분석 시작';
  }
}

function handle(ev) {
  switch (ev.type) {
    case 'metrics':
      renderAgentShells();
      renderMetrics(ev);
      $('result').classList.remove('hidden');
      break;
    case 'agent_start':
      setAgentStatus(ev.agent, 'running', '분석 중');
      break;
    case 'agent_done':
      setAgentStatus(ev.agent, 'done', '완료');
      renderAgentReport(ev.agent, ev.report);
      break;
    case 'agent_error':
      setAgentStatus(ev.agent, 'error', '실패');
      document.querySelector(`#agent-${ev.agent} .body`).textContent = ev.error;
      break;
    case 'chief_start':
      $('chief').classList.remove('hidden');
      $('chief').innerHTML = '<span class="spinner"></span> 총괄 애널리스트가 보고서를 종합하고 있습니다…';
      break;
    case 'chief_done':
      renderChief(ev.report);
      break;
    case 'error':
      if (!$('chief').querySelector('.headline')) $('chief').classList.add('hidden');
      showError(ev.error);
      break;
  }
}
