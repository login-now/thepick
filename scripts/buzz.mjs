// 뉴스·이슈·소문·게시판(종목토론방) 스냅샷 → artifact/buzz/{n}.json (48개 묶음, scripts/chartData.js 의 shardOf 와 같은 묶음)
// 대상: 찐바닥 종목(screen.json) + 찐바닥 배당주(dividends.json) 전체.
// - 뉴스: 네이버 증권 종목 뉴스 최근 20건(제목·언론사·시각·요약 앞부분·링크)
// - 게시판: 네이버 종목토론방 최근 글 50건(작성 시각·제목·본문 앞부분·공감/비공감·보유 인증 여부). 닉네임 등 작성자 정보는 저장하지 않는다.
// - 간단 집계: 하루 글 수(관심도), 소문성 글·기사(…설, 루머, 찌라시 등), 낙관/비관 단어 수(대략적인 분위기)
// 실제 호재·악재 판단과 소문 검증은 AI 분석팀의 '뉴스·이슈·여론 분석가'가 한다.
// 실행: NODE_USE_ENV_PROXY=1 node scripts/buzz.mjs
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { shardOf, SHARDS } from './chartData.js';

const A = (f) => new URL(`../artifact/${f}`, import.meta.url);
const read = async (f) => JSON.parse(await readFile(A(f), 'utf8'));
const UA = { 'User-Agent': 'Mozilla/5.0 thepick-analyzer' };
async function json(url) { const r = await fetch(url, { headers: UA }); if (!r.ok) throw new Error(`${r.status}`); return r.json(); }
const clean = (s, n) => String(s ?? '').replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

const RUMOR = /(인수설|합병설|매각설|유증설|상폐설|상장폐지설|부도설|피인수설|M&A설|루머|찌라시|카더라|소문|썰|~설|풍문|확인되지 않은|미확인|관측이 나온|가능성 제기|설이 돌|설 나)/i;
const BULL = /(매수|줍줍|반등|바닥|상승|호재|가즈아|저평가|배당|목표가|돌파|기대|오른다|간다|싸다|매집|턴어라운드|흑자|수주|신고가)/g;
const BEAR = /(손절|하락|폭락|악재|탈출|물렸|매도|상폐|유상증자|유증|고점|떨어|빠진다|망했|적자|횡령|소송|리콜|하한가|개미털기|설거지)/g;
const count = (s, re) => (s.match(re) || []).length;

const screen = await read('screen.json'), div = await read('dividends.json');
const names = new Map([...screen.stocks.map((s) => [s.code, s.name]), ...div.stocks.map((s) => [s.code, s.name])]);
const codes = [...names.keys()];
const shards = Array.from({ length: SHARDS }, () => ({}));
const failed = [];
const now = Date.now();
for (let i = 0; i < codes.length; i += 6) {
  await Promise.all(codes.slice(i, i + 6).map(async (code) => {
    try {
      const [nw, ds] = await Promise.all([
        json(`https://m.stock.naver.com/api/news/stock/${code}?pageSize=20&page=1`).catch(() => []),
        json(`https://m.stock.naver.com/front-api/discussion/list?discussionType=domesticStock&itemCode=${code}&pageSize=50`).catch(() => null),
      ]);
      const news = (Array.isArray(nw) ? nw : []).flatMap((g) => g.items || []).slice(0, 20).map((it) => {
        const t = clean(it.titleFull || it.title, 140), b = clean(it.body, 160), d = it.datetime || '';
        return { at: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)} ${d.slice(8, 10)}:${d.slice(10, 12)}`, src: clean(it.officeName, 20), title: t, body: b, url: it.mobileNewsUrl || null, rumor: RUMOR.test(t + ' ' + b) };
      });
      const posts = (ds?.result?.posts || []).filter((p) => p.postType === 'normal' && !p.parentId).map((p) => {
        const t = clean(p.title, 80), c = clean(p.contentSwReplacedButImg || p.contentSwReplaced, 140);
        return { at: String(p.writtenAt || '').slice(0, 16).replace('T', ' '), title: t, body: c, up: p.recommendCount ?? 0, down: p.notRecommendCount ?? 0, holder: !!(p.isHolderVerified || p.writer?.isHolderVerified), rumor: RUMOR.test(t + ' ' + c), bull: count(t + ' ' + c, BULL), bear: count(t + ' ' + c, BEAR) };
      });
      const span = posts.length > 1 ? Math.max(1 / 24, (Date.parse(posts[0].at.replace(' ', 'T') + ':00+09:00') - Date.parse(posts.at(-1).at.replace(' ', 'T') + ':00+09:00')) / 864e5) : null;
      const bull = posts.reduce((a, p) => a + p.bull, 0), bear = posts.reduce((a, p) => a + p.bear, 0);
      const last7 = posts.filter((p) => now - Date.parse(p.at.replace(' ', 'T') + ':00+09:00') <= 7 * 864e5).length;
      const stats = { posts: posts.length, perDay: span ? Math.round((posts.length / span) * 10) / 10 : 0, last7, holderPct: posts.length ? Math.round((posts.filter((p) => p.holder).length / posts.length) * 100) : 0,
        bull, bear, mood: bull + bear < 5 ? '관심 적음' : bull > bear * 1.5 ? '낙관 우세' : bear > bull * 1.5 ? '비관 우세' : '엇갈림',
        rumorPosts: posts.filter((p) => p.rumor).length, rumorNews: news.filter((n) => n.rumor).length, newsLast7: news.filter((n) => now - Date.parse(n.at.replace(' ', 'T') + ':00+09:00') <= 7 * 864e5).length };
      shards[shardOf(code)][code] = { name: names.get(code), news, posts, stats };
    } catch (e) { failed.push(`${code}: ${e.message}`); }
  }));
  process.stdout.write(`\r${Math.min(i + 6, codes.length)}/${codes.length}`);
}
await mkdir(A('buzz/'), { recursive: true });
const asOf = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
for (let n = 0; n < SHARDS; n++) await writeFile(A(`buzz/${n}.json`), JSON.stringify({ asOf, stocks: shards[n] }));
const all = shards.flatMap((s) => Object.values(s));
console.log(`\n${all.length}종목 · 뉴스 ${all.reduce((a, x) => a + x.news.length, 0)}건 · 게시글 ${all.reduce((a, x) => a + x.posts.length, 0)}건 · 소문성 글 ${all.reduce((a, x) => a + x.stats.rumorPosts, 0)} · 실패 ${failed.length}`);
