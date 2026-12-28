# THE PICK — 찐바닥 종목 포착가이더

하락장에서 가짜 바닥을 거르고, 진짜 바닥종목들을 찾아내어 상승 수익과 배당 수익을 만들어갑시다.

하락장 '찐' 바닥 포착 가이드, 찐바닥 종목·찐바닥 배당주 목록, 그 가이드를 판단 기준으로 쓰는 AI 멀티 에이전트 종목 분석기입니다.

## 구성

| 페이지 | 경로 | 내용 |
|---|---|---|
| 홈 | `/` | 두 기능으로 가는 허브 |
| 찐 바닥 가이드 | `/bottom-guide.html` | 가짜 바닥 3가지, 진짜 바닥 7가지 신호, 4단계 분할 매수, 원칙 |
| AI 종목 분석 | `/analyzer.html` | 종목 코드를 넣으면 AI 분석팀이 실시간으로 판정 |

### AI 분석팀 (Claude API)

| 에이전트 | 하는 일 |
|---|---|
| 📈 기술적 분석가 | 이동평균·RSI·MACD·볼린저로 추세 전환 여부 |
| 📊 수급·거래량 분석가 | 투매 거래량, OBV, 상승일/하락일 거래량으로 매도 소진·매집 판단 |
| 🎯 찐바닥 판정관 | 가이드의 7가지 신호를 하나씩 충족/부분/미충족 판정 |
| 📰 뉴스·펀더멘털 분석가 | 웹 검색으로 최근 뉴스·실적·공시를 확인해 하락 원인 해소 여부 판단 |
| 🛡️ 리스크 매니저 | 분할 진입 계획, 손절가, 목표 구간 설계 |
| 👔 총괄 애널리스트 | 5개 보고서를 종합해 최종 판정(분할 매수 시작/정찰 매수만/관망/매수 금지) + SNS 공유용 요약 |

5개 전문 에이전트는 병렬로 돌고, 결과가 나오는 대로 화면에 표시됩니다. 시세는 Yahoo Finance 일봉(최근 2년)을 쓰며, 지표와 6개 기술적 바닥 신호는 서버에서 규칙 기반으로 먼저 계산해 에이전트에게 넘깁니다(숫자를 AI가 지어내지 않도록).

## 브라우저에서 바로 열기 (설치 없이)

`artifact/thepick.html` 은 가이드와 AI 분석을 한 장에 담은 단일 페이지입니다. claude.ai 아티팩트로 게시되어 있어 링크만 열면 되고, AI 분석은 보는 사람의 Claude 계정으로 실행됩니다(API 키 불필요).
이 버전은 시세를 자동으로 가져오지 못하므로 일봉 데이터를 CSV로 올리거나 네이버 증권 일별시세 표를 붙여 넣어야 하며, AI가 인터넷 검색을 하지 않아 뉴스는 메모 칸에 직접 적습니다.
`lib/` 를 고친 뒤에는 `node scripts/build-artifact.mjs` 로 다시 만듭니다(원본은 `artifact/template.html`).

## 바닥 후보 종목 리스트 갱신

`scripts/universe.js` 의 국내 주요 종목 시세를 받아 찐바닥 점수(`lib/indicators.js` 의 `bottomScore`)를 매겨 `artifact/screen.json` 으로 저장합니다. 페이지의 '바닥 후보 종목' 탭이 이 파일을 읽으며, 종목명을 누르면 분석 화면으로 불러옵니다.  `scripts/charts.mjs` 는 분석 화면의 10분봉·일봉·주봉·월봉 차트용 데이터를 `artifact/charts/{코드}.json` 으로 저장합니다(10분봉은 Yahoo 5분봉 두 개를 합쳐 최근 20거래일만 둡니다).  `scripts/dividends.mjs` 는 배당주 탭용 `artifact/dividends.json` 을 만듭니다(네이버 증권 배당 목록으로 배당 주는 국내 상장 종목 전부의 주당배당금·수익률·시가총액을 받고, Yahoo 배당 이력으로 주기·최근 배당락일을 보충. `m.stock.naver.com` 접속이 필요). 자동 갱신은 되지 않으니 장 마감 후 다시 실행해 게시하세요.

```bash
node scripts/screen.mjs && node scripts/charts.mjs && node scripts/dividends.mjs && node scripts/charts-dividends.mjs && node scripts/buzz.mjs && node scripts/market.mjs && node scripts/build-artifact.mjs
```

## 실행 (서버 버전: 시세 자동 조회 + 웹 검색)

```bash
npm install
cp .env.example .env   # ANTHROPIC_API_KEY 입력
npm start              # http://localhost:3000
npm test               # 지표·신호 계산 테스트
```

Node.js 22 이상이 필요합니다. 종목 코드는 `005930`(6자리면 KOSPI→KOSDAQ 자동 탐색), `035720.KQ`, `AAPL` 형식을 지원합니다.

## 기존 홈페이지(AI프론티어)에 붙이는 방법

1. `lib/`, `server.js`, `public/` 의 `bottom-guide.*`, `analyzer.*`, `styles.css` 를 프로젝트로 복사합니다.
2. 기존 서버가 Node(Express 등)라면 `server.js` 의 `/api/guide`, `/api/agents`, `/api/analyze` 핸들러 세 개만 옮기면 됩니다. 핵심 로직은 모두 `lib/` 에 있어 프레임워크와 무관합니다.
3. 사이트 메뉴에 `/bottom-guide.html`, `/analyzer.html` 링크를 추가하고 `nav.js` 는 빼세요.
4. API 키는 반드시 서버 환경 변수로만 두세요. 브라우저 코드에 넣으면 노출됩니다.

## 가이드 내용 교체

가이드 본문은 `lib/bottomGuide.js` 한 곳에만 있습니다. 이 파일을 고치면 가이드 페이지와 AI 에이전트의 판정 기준이 함께 바뀝니다.
현재 본문은 원문 Notion 페이지를 불러오지 못해 작성한 초안이므로, 원문으로 교체한 뒤 `draftNotice` 를 지우세요.

## 비용 참고

분석 1회에 Claude API 요청 6건(전문 5 + 총괄 1)과 웹 검색 최대 6회가 발생합니다. 모델은 `CLAUDE_MODEL` 환경 변수로 바꿀 수 있습니다(기본 `claude-opus-5-5`).
