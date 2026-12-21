// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import '../../site/i18n.mjs';
import { CSV_TOOL_URL, IfcApp, LARGE_FILE, REPO_URL, TOOLS_URL } from '../../src/app/app';
import { ModelClient, ModelError, propsErrorText } from '../../src/app/client';
import { setScreenLanguage } from '../../src/app/screen';
import { FakeWorker, tick } from './fakes';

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

/** 앱과 그 모델 워커 대역(열기 메시지를 본다) */
function mountWithWorker(): { app: IfcApp; root: HTMLElement; box: { worker?: FakeWorker } } {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  const box: { worker?: FakeWorker } = {};
  const app = new IfcApp(root, { client: new ModelClient({ createModelWorker: () => (box.worker = new FakeWorker()) }), noViewer: true });
  app.mount();
  return { app, root, box };
}

const toasts = (root: HTMLElement): string[] => [...root.querySelectorAll('.toast .toast-text')].map((t) => `${t.parentElement!.classList[1]}: ${t.textContent}`);
const files = (...names: string[]) => names.map((n) => new File(['ISO-10303-21;'], n));

describe('opening several files at once (drop, installed app, embedded page)', () => {
  it('names the one file it opens instead of calling it the first file', async () => {
    // 끌어 놓기: 앞에 IFC가 아닌 파일이 있어도 첫 IFC를 열고 그 이름을 알린다(6차 — 전에는 「첫 파일을 엽니다」라 두 번째 파일을 열면서 첫 파일이라 했다)
    const { root, box } = mountWithWorker();
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', { value: { types: ['Files'], files: files('notes.txt', 'b.ifc', 'c.ifczip') } });
    root.dispatchEvent(drop);
    for (let i = 0; i < 10 && !box.worker?.last('open'); i++) await tick();
    expect(box.worker!.last('open')!.name).toBe('b.ifc');
    expect(toasts(root)).toEqual(['info: 파일 3개 가운데 "b.ifc"만 엽니다. 파일은 하나씩 엽니다.']);
    // 설치 앱 파일 열기·넣은 화면이 넘긴 파일(openFirst)도 같은 글
    const other = mountWithWorker();
    void other.app.openFirst(files('a.ifc', 'b.ifc'));
    for (let i = 0; i < 10 && !other.box.worker?.last('open'); i++) await tick();
    expect(other.box.worker!.last('open')!.name).toBe('a.ifc');
    expect(toasts(other.root)).toEqual(['info: 파일 2개 가운데 "a.ifc"만 엽니다. 파일은 하나씩 엽니다.']);
  });

  it('only refuses the type when none of the files is IFC (no "opening the first file" before it)', async () => {
    const { app, root } = mountWithWorker();
    await expect(app.openFirst(files('x.txt', 'y.pdf'))).resolves.toBe(false);
    expect(toasts(root)).toEqual(['error: .ifc·.ifczip 파일만 열 수 있습니다.']);
  });

  it('says nothing extra for a single file', async () => {
    const { app, root, box } = mountWithWorker();
    void app.openFirst(files('a.ifc'));
    for (let i = 0; i < 10 && !box.worker?.last('open'); i++) await tick();
    expect(box.worker!.last('open')).toBeDefined();
    expect(toasts(root)).toEqual([]);
  });
});

describe('memory shortage when opening', () => {
  it('tells the browser may lack memory when a large file (or a failed allocation) cannot be read', async () => {
    // 6차: 전에는 늘 「파일을 읽지 못했습니다.」라 옮겨지거나 지워진 파일과 같은 글이었다(사용자 원칙 2026-11-02: 크기로 막지 않고 메모리 부족으로 알린다)
    const unreadable = (size: number, error: Error) => {
      const f = new File(['ISO-10303-21;'], 'a.ifc');
      Object.defineProperty(f, 'size', { value: size });
      Object.defineProperty(f, 'arrayBuffer', { value: () => Promise.reject(error) });
      return f;
    };
    const cases: [File, string[]][] = [
      [unreadable(2.5 * 2 ** 30, new DOMException('The requested file could not be read', 'NotReadableError')), ['warn: 큰 파일입니다(2.5 GB). 브라우저 메모리가 모자라면 열기가 멈출 수 있습니다.', 'error: 파일을 읽지 못했습니다(브라우저 메모리가 모자랄 수 있습니다).']],
      [unreadable(1000, new RangeError('Array buffer allocation failed')), ['error: 파일을 읽지 못했습니다(브라우저 메모리가 모자랄 수 있습니다).']],
      [unreadable(LARGE_FILE, new DOMException('moved', 'NotReadableError')), ['error: 파일을 읽지 못했습니다.']],
    ];
    for (const [file, want] of cases) {
      const { app, root } = mountWithWorker();
      await expect(app.openFile(file, 'a.ifc')).resolves.toBe(false);
      expect(toasts(root)).toEqual(want);
      expect(root.querySelector<HTMLElement>('.start-screen')!.hidden).toBe(false);
    }
  });

  it('shows the out-of-memory reason when the model worker could not allocate (not the engine text)', async () => {
    const { app, root, box } = mountWithWorker();
    const opening = app.openFile(new Blob(['ISO-10303-21;']), 'a.ifc');
    for (let i = 0; i < 10 && !box.worker?.last('open'); i++) await tick();
    // 워커가 잡은 할당 실패(session.ts — Array buffer allocation failed 등)는 code memory로 온다
    box.worker!.emit({ t: 'error', req: box.worker!.last('open')!.req, code: 'memory', message: 'Array buffer allocation failed' });
    await expect(opening).resolves.toBe(false);
    expect(toasts(root)).toEqual(['error: 파일을 열지 못했습니다: 브라우저 메모리가 모자랍니다.']);
    const e = new ModelError('memory', '브라우저 메모리가 모자랍니다.');
    expect(propsErrorText(e)).toBe('속성을 불러오지 못했습니다: 브라우저 메모리가 모자랍니다.');
    setScreenLanguage('en');
    try {
      expect(propsErrorText(e)).toBe("Couldn't load the properties: The browser ran out of memory.");
    } finally {
      setScreenLanguage('ko');
    }
  });
});
