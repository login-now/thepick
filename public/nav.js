// 공통 상단 메뉴. 기존 홈페이지에 붙일 때는 이 파일 대신 사이트의 메뉴에 두 링크만 추가하면 된다.
const links = [
  ['/', '홈'],
  ['/bottom-guide.html', '찐 바닥 가이드'],
  ['/analyzer.html', 'AI 종목 분석'],
];
const here = location.pathname === '/index.html' ? '/' : location.pathname;
document.body.insertAdjacentHTML(
  'afterbegin',
  `<nav class="nav"><div class="nav-inner"><a class="brand" href="/">THE PICK</a><div class="nav-links">${links
    .map(([href, label]) => `<a href="${href}"${href === here ? ' class="active"' : ''}>${label}</a>`)
    .join('')}</div></div></nav>`,
);
