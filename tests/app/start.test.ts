// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CSV_TOOL_URL, IfcApp, REPO_URL, TOOLS_URL } from '../../src/app/app';
import { ModelClient } from '../../src/app/client';
import { FakeWorker } from './fakes';

function mountApp(): { app: IfcApp; root: HTMLElement } {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  const app = new IfcApp(root, { client: new ModelClient({ createModelWorker: () => new FakeWorker() }), noViewer: true });
  app.mount();
  return { app, root };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('start screen', () => {
  it('shows the title, lead, drop zone and an open button for .ifc/.ifczip', () => {
    const { root } = mountApp();
    const card = root.querySelector('.start-card')!;
    expect(card.querySelector('h1')!.textContent).toBe('IFC 건축 모델을 브라우저에서 열기');
    expect(card.querySelector('.lead')!.textContent).toContain('IFC(BIM)');
    expect(card.querySelector('.dropzone')).not.toBeNull();
    const open = [...card.querySelectorAll('button')].find((b) => b.textContent === '파일 열기');
    expect(open).toBeDefined();
    const input = root.querySelector<HTMLInputElement>('input[type="file"]')!;
    expect(input.accept).toBe('.ifc,.ifczip');
  });

  it('shows the sample button (public/samples) and hides the recent card while the list is empty', () => {
    const { root } = mountApp();
    const sample = [...root.querySelectorAll('button')].find((b) => b.textContent === '예제 열기')!;
    expect(sample.hidden).toBe(false);
    expect(root.querySelector<HTMLElement>('.recent')!.hidden).toBe(true);
  });

  it('states the privacy fact and the supported formats', () => {
    const { root } = mountApp();
    const facts = root.querySelector('.facts')!.textContent!;
    expect(facts).toContain('파일은 이 브라우저 밖으로 나가지 않습니다.');
    expect(facts).toContain('IFC2X3·IFC4·IFC4X3');
  });

  it('links the OpenCAD tool list and GitHub in the footer', () => {
    const { root } = mountApp();
    const links = [...root.querySelectorAll<HTMLAnchorElement>('.foot a')].map((a) => [a.textContent, a.getAttribute('href')]);
    expect(links).toEqual([
      ['OpenCAD 도구 목록', TOOLS_URL],
      ['GitHub', REPO_URL],
    ]);
    expect(TOOLS_URL).toBe('https://gyutae-kim.github.io/opencad');
    expect(REPO_URL).toBe('https://github.com/GyuTae-Kim/opencad-ifc');
    // 동의 상자 글(「푸터나 앱 메뉴에서 변경」)대로 파일을 열기 전에도 통계 설정을 바꿀 수 있다 — 링크 모양 단추(쪽을 떠나지 않음)
    const settings = root.querySelector<HTMLButtonElement>('.foot button.link-btn');
    expect(settings?.textContent).toBe('방문 통계 설정');
    expect(settings?.type).toBe('button');
  });

  it('links the in-app IFC CSV converter page (relative — the localization layer turns it into the language page)', () => {
    const { root } = mountApp();
    const link = [...root.querySelectorAll<HTMLAnchorElement>('.facts a')].find((a) => a.textContent === 'IFC CSV 변환');
    expect(link?.getAttribute('href')).toBe(CSV_TOOL_URL);
    expect(CSV_TOOL_URL).toBe('ifc-csv-converter/');
    expect(link?.target).toBe('');
  });

  it('moves the static start guide (site/start-guide.html, put into index.html by the build) into the card before the footer', () => {
    const guide = readFileSync(join(import.meta.dirname, '../../site/start-guide.html'), 'utf8');
    document.body.innerHTML = `<div id="app"><main class="site-intro"><h1>OpenCAD IFC 뷰어</h1>${guide}</main></div>`;
    const root = document.getElementById('app')!;
    const app = new IfcApp(root, { client: new ModelClient({ createModelWorker: () => new FakeWorker() }), noViewer: true });
    app.mount();
    expect(root.querySelector('.site-intro')).toBeNull();
    const card = root.querySelector('.start-card')!;
    const section = card.querySelector<HTMLElement>('#start-guide')!;
    expect(section).not.toBeNull();
    expect(document.querySelectorAll('#start-guide')).toHaveLength(1);
    expect(section.nextElementSibling?.classList.contains('foot')).toBe(true);
    // 광고 자리는 그대로 카드 끝(안내 글 뒤)
    expect(card.lastElementChild?.classList.contains('opencad-ad')).toBe(true);
    // 예제 → 공간 트리 → 벽 → 속성 → 수량 다섯 단계, 예제는 앱 뿌리 기준 ?sample(언어 쪽은 번역기가 그 언어 쪽 주소로 바꾼다)
    expect(section.querySelectorAll('.sg-steps > li')).toHaveLength(5);
    expect(section.querySelector('.sg-open a')!.getAttribute('href')).toBe('?sample');
    expect(section.querySelector('img')!.getAttribute('src')).toBe('guide-sample-house-720.webp');
    expect(section.querySelector('img')!.getAttribute('alt')).toContain('1F exterior wall E');
  });

  it('shows no start guide when the page has none (tests, development without the build step)', () => {
    const { root } = mountApp();
    expect(root.querySelector('#start-guide')).toBeNull();
  });

  it('ends the start card with the site-kit ad slot (hidden until ads may show)', () => {
    const { root } = mountApp();
    const card = root.querySelector('.start-card')!;
    const ad = card.querySelector<HTMLElement>('.opencad-ad');
    expect(ad).not.toBeNull();
    expect(card.lastElementChild).toBe(ad);
    expect(ad!.hidden).toBe(true);
  });

  it('keeps the workspace hidden and refuses non-IFC files', async () => {
    const { app, root } = mountApp();
    expect(root.querySelector<HTMLElement>('.work')!.hidden).toBe(true);
    const ok = await app.openFile(new Blob(['x']), 'drawing.dwg');
    expect(ok).toBe(false);
    expect(root.querySelector('.toast.error')!.textContent).toContain('.ifc·.ifczip 파일만 열 수 있습니다.');
    expect(root.querySelector<HTMLElement>('.start-screen')!.hidden).toBe(false);
  });
});
