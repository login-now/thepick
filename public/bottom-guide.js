const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const root = document.getElementById('guide');
try {
  const g = await (await fetch('/api/guide')).json();
  root.innerHTML = `
    <div class="eyebrow">BOTTOM GUIDE</div>
    <h1>${esc(g.title)}</h1>
    <p class="lead">${esc(g.subtitle)}</p>
    ${g.draftNotice ? `<div class="notice">${esc(g.draftNotice)}</div>` : ''}
    ${g.intro.map((p) => `<p>${esc(p)}</p>`).join('')}

    <h2>❌ 이런 건 바닥이 아닙니다</h2>
    <div class="grid grid-3">
      ${g.fakeBottoms.map((f) => `<div class="card"><h3>${esc(f.title)}</h3><p class="muted small">${esc(f.desc)}</p></div>`).join('')}
    </div>

    <h2>✅ 찐 바닥 7가지 신호</h2>
    <div class="grid">
      ${g.signals
        .map(
          (s, i) => `<div class="card signal"><span class="signal-num">${i + 1}</span><div>
            <h3>${esc(s.title)}</h3><p class="muted" style="margin:0">${esc(s.desc)}</p>
            <div class="check">판정 기준 · ${esc(s.check)}</div></div></div>`,
        )
        .join('')}
    </div>

    <h2>🪜 단계별 대응</h2>
    <div class="stages">
      ${g.stages
        .map((s) => `<div class="card stage"><strong>${esc(s.name)}</strong><span>${esc(s.condition)}</span><span class="muted">${esc(s.action)}</span></div>`)
        .join('')}
    </div>

    <h2>📌 반드시 지킬 원칙</h2>
    <ol class="rules">${g.rules.map((r) => `<li>${esc(r)}</li>`).join('')}</ol>

    <div class="card cta">
      <h3>내 종목은 지금 몇 단계일까?</h3>
      <p class="muted">이 가이드의 7가지 신호를 AI 분석팀이 자동으로 점검합니다.</p>
      <a class="btn" href="/analyzer.html">AI로 종목 분석하기 →</a>
    </div>

    <p class="disclaimer">${esc(g.disclaimer)}</p>`;
} catch {
  root.innerHTML = '<div class="error-box">가이드를 불러오지 못했습니다.</div>';
}
