// artifact/template.html 에 lib/ 의 가이드·지표 코드를 그대로 끼워 넣어 브라우저 단독 실행 파일(artifact/thepick.html)을 만든다.
import { readFile, writeFile } from 'node:fs/promises';

const strip = (src) => src.replace(/^import .*$/gm, '').replace(/^export /gm, '');
const root = new URL('../', import.meta.url);
const [tpl, guide, indicators] = await Promise.all(
  ['artifact/template.html', 'lib/bottomGuide.js', 'lib/indicators.js'].map((p) => readFile(new URL(p, root), 'utf8')),
);
const out = tpl.replace('/*__GUIDE__*/', () => strip(guide)).replace('/*__INDICATORS__*/', () => strip(indicators));
await writeFile(new URL('artifact/thepick.html', root), out);
console.log('artifact/thepick.html 생성 완료');
