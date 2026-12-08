// IFC 앱 공유 표지(도면 D-05): 포트폴리오의 OpenCAD 표지(D-00, tools/prepare-opencad-cover.mjs)와 같은 도면 양식에 앱 화면 한 장.
// node tools/cover/make-cover.mjs <앱 화면 1440×900 PNG> [출력 폴더=.runtime/cover] [글꼴 폴더=../GyuTae-Kim.github.io/src/assets/fonts]
// 만든 cover.html을 새 임시 프로필의 헤드리스 브라우저에서 1200×630(DPR 1)·JPEG q90으로 찍어 public/og-opencad-ifc.jpg에 둔다.
// 앱 화면은 ?sample(어두운 테마, 분석 동의 거부)을 1440×900으로 열고 1층 동쪽 벽을 고른 화면이다.
// 글꼴은 포트폴리오 사이트 글꼴(Portfolio Sans = Pretendard 부분 집합, JetBrains Mono)을 그대로 넣는다 — 문구를 바꾸면 그 글꼴 범위(coverage.json)에 있는지 본다.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const [shot, out = '.runtime/cover', fonts = join(root, '../GyuTae-Kim.github.io/src/assets/fonts')] = process.argv.slice(2);
if (!shot) throw new Error('앱 화면 PNG 경로를 주십시오');
const dataUrl = (path, type) => `data:${type};base64,${readFileSync(path).toString('base64')}`;
const sansFaces = readFileSync(join(fonts, '_site-sans.scss'), 'utf8')
  .replace(/url\("\/assets\/fonts\/([^"]+\.woff2)"\)/g, (_, file) => `url("${dataUrl(join(fonts, file), 'font/woff2')}")`);
const monoFace = `@font-face{font-family:"JetBrains Mono";font-style:normal;font-weight:400 800;src:url("${dataUrl(join(fonts, 'jetbrains-mono-latin.woff2'), 'font/woff2')}") format("woff2")}`;
const rows = [
  ['열기', 'IFC2X3 · IFC4 · IFC4X3'],
  ['확인', '공간 트리 · 속성 · 수량 · 재질'],
  ['일람표', '층·클래스별 합계와 CSV'],
  ['편집', '이름·속성을 고쳐 IFC로 저장'],
];

const html = `<!doctype html><html lang="ko"><meta charset="utf-8"><title>opencad-ifc cover</title>
<style>
${sansFaces}
${monoFace}
:root { --paper: #f4f3ec; --sheet: #f9f8f3; --ink: #1e2522; --muted: #5b635f; --line: #d6d9cf; --blue: #2f5f9e; --accent: #a75534;
  --grid-minor: rgba(30, 37, 34, 0.045); --grid-major: rgba(30, 37, 34, 0.085);
  --mono: "JetBrains Mono", "Portfolio Sans", monospace; --sans: "Portfolio Sans", "Apple SD Gothic Neo", sans-serif; }
* { box-sizing: border-box; }
html, body { width: 1200px; height: 630px; margin: 0; }
body { padding: 28px; color: var(--ink); background: var(--paper); font-family: var(--sans); -webkit-font-smoothing: antialiased; }
main { height: 574px; border: 1px solid var(--ink); display: grid; grid-template-rows: 1fr 64px; background-color: var(--sheet);
  background-image: linear-gradient(var(--grid-major) 1px, transparent 1px), linear-gradient(90deg, var(--grid-major) 1px, transparent 1px),
    linear-gradient(var(--grid-minor) 1px, transparent 1px), linear-gradient(90deg, var(--grid-minor) 1px, transparent 1px);
  background-size: 60px 60px, 60px 60px, 12px 12px, 12px 12px; }
.content { min-height: 0; display: grid; grid-template-columns: 1fr 584px; padding: 55px 40px 0 48px; }
.lead { margin-top: -10px; }
.kicker { margin: 0; color: var(--blue); font: 500 19px/24px var(--mono); }
.kicker span { margin-left: 22px; }
h1 { margin: 27px 0 0; font-size: 50px; font-weight: 800; line-height: 64px; letter-spacing: -2px; }
h1 span { display: block; white-space: nowrap; }
h1 i { color: var(--accent); font-style: normal; }
.summary { margin: 23px 0 0; color: var(--muted); font-size: 21px; font-weight: 500; line-height: 31.5px; }
dl { margin: 0; display: grid; grid-template-columns: 96px 1fr; font-size: 21px; line-height: 31.5px; }
dt { font-weight: 700; }
dd { margin: 0; color: var(--muted); font-weight: 500; white-space: nowrap; }
figure { margin: 0; }
img { display: block; width: 584px; height: 365px; border: 1px solid var(--ink); }
figcaption { margin-top: 6px; color: var(--muted); font: 500 14px/18px var(--mono); }
footer { border-top: 1px solid var(--ink); background: var(--sheet); display: grid; grid-template-columns: 121px 292px 409px 1fr; }
footer div { padding: 9px 16px; border-right: 1px solid var(--line); }
footer div:last-child { border: 0; }
footer small { display: block; margin-bottom: 2px; color: var(--muted); font-size: 13px; line-height: 16px; }
footer b { font-size: 19px; line-height: 22px; }
footer .mono { font-family: var(--mono); }
</style>
<main><section class="content"><div class="lead">
<p class="kicker">OpenCAD<span>개인 프로젝트</span></p>
<h1><span>IFC 건축 모델을</span><span>브라우저에서</span><span>열고 고칩니다<i>.</i></span></h1>
<p class="summary">설치도 서버도 없이 쓰는 BIM 프로그램</p>
<dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
</div><figure><img src="${dataUrl(resolve(shot), 'image/png')}" alt=""><figcaption>IFC</figcaption></figure></section>
<footer><div><small>도면</small><b class="mono">D-05</b></div><div><small>작성</small><b>김규태 Sean Kim</b></div><div><small>분야</small><b>BIM 뷰어·편집 · 오픈 소스</b></div><div><small>주소</small><b class="mono">gyutae-kim.github.io</b></div></footer></main></html>`;

const dir = resolve(out);
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'cover.html'), html);
console.log(`표지 배치를 ${join(dir, 'cover.html')}에 만들었습니다`);
