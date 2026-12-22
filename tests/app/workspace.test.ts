// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { IfcApp, SHARE_LIMIT } from '../../src/app/app';
import { ModelClient } from '../../src/app/client';
import { closeMenu, openMenu } from '../../src/app/menu';
import { FakeWorker, smallIndex, tick, wallInfo, until } from './fakes';

afterEach(() => {
  document.body.innerHTML = '';
});

async function opened() {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  const box: { worker?: FakeWorker; made: number } = { made: 0 };
  const app = new IfcApp(root, {
    client: new ModelClient({ createModelWorker: () => (box.made++, (box.worker = new FakeWorker())) }),
    noViewer: true,
  });
  app.mount();
  const opening = app.openFile(new Blob(['ISO-10303-21;']), 'small.ifc');
  await until(() => box.worker?.last('open'));
  const w = box.worker!;
  const req = w.last('open')!.req!;
  return { app, root, w, req, opening, box };
}

const errorToasts = (root: HTMLElement): string[] => [...root.querySelectorAll('.toast.error .toast-text')].map((t) => t.textContent!);

describe('workspace', () => {
  it('shows progress while reading, then panels and status from the index', async () => {
    const { root, w, req, opening } = await opened();
    expect(root.querySelector<HTMLElement>('.work')!.hidden).toBe(false);
    w.emit({ t: 'progress', req, stage: 'index', fraction: 0.4 });
    expect(root.querySelector<HTMLElement>('.busy')!.hidden).toBe(false);
    expect(root.querySelector('.busy-text')!.textContent).toBe('파일 읽는 중');
    w.emit({ t: 'index', req, data: smallIndex() });
    expect(root.querySelector<HTMLElement>('.busy')!.hidden).toBe(true);
    expect(root.querySelectorAll('[role="treeitem"]')).toHaveLength(5);
    const status = root.querySelector('.status')!.textContent!;
    expect(status).toContain('IFC4');
    expect(status).toContain('단위 mm');
    expect(status).toContain('요소 4개');
    // 진단: 알려진 코드는 한국어, 모르는 코드는 코드 그대로
    const diag = root.querySelector('.diag')!.textContent!;
    expect(diag).toContain('층에 배정되지 않은 요소');
    expect(diag).toContain('mysteryCode');
    // 클래스 목록: IfcSpace는 처음부터 꺼짐
    const space = [...root.querySelectorAll('.plist-row')].find((r) => r.textContent!.includes('IfcSpace'))!;
    expect(space.querySelector<HTMLInputElement>('input')!.checked).toBe(false);
    w.emit({ t: 'geometryDone', req, products: 3, failed: 1 });
    await expect(opening).resolves.toBe(true);
    expect(root.querySelector('.status')!.textContent).toContain('형상 3개 · 실패 1개');
  });

  it('selects from the tree and renders properties from the element query', async () => {
    const { app, root, w, req } = await opened();
    w.emit({ t: 'index', req, data: smallIndex() });
    w.emit({ t: 'geometryDone', req, products: 3, failed: 0 });
    await tick();
    app.select([10]);
    expect(root.querySelector('.status')!.textContent).toContain('고른 것 1개');
    await tick();
    const q = w.last('query')!;
    expect(q.q).toEqual({ q: 'element', id: 10 });
    w.emit({ t: 'result', req: q.req, value: wallInfo() });
    await tick();
    expect(root.querySelector('.props-title')!.textContent).toBe('벽-01');
    // 트리에서 그 줄이 보이고 골라져 있다
    const sel = root.querySelector('[role="treeitem"][aria-selected="true"]')!;
    expect(sel.querySelector('.name')!.textContent).toBe('벽-01');
  });

  it('sends edits, marks the document dirty and renames the tree row', async () => {
    const { app, root, w, req } = await opened();
    w.emit({ t: 'index', req, data: smallIndex() });
    w.emit({ t: 'geometryDone', req, products: 3, failed: 0 });
    await tick();
    const editing = app.edit({ c: 'setAttr', targets: [10], attr: 'Name', value: '벽-02' });
    await tick();
    const e = w.last('edit')!;
    w.emit({ t: 'changed', req: e.req, summary: { model: 1, label: '이름', elements: [10], dirty: true, undo: '이름' } });
    await editing;
    expect(root.querySelector<HTMLElement>('.st.dirty')!.hidden).toBe(false);
    expect(root.querySelector<HTMLButtonElement>('button[aria-label="되돌리기"]')!.disabled).toBe(false);
    await tick();
    const q = w.last('query')!;
    expect(q.q).toEqual({ q: 'element', id: 10 });
    w.emit({ t: 'result', req: q.req, value: { ...wallInfo(), name: '벽-02' } });
    await tick();
    expect(app.snapshot().dirty).toBe(true);
    // 고르면 트리가 그 줄을 펼쳐 보이고, 바뀐 이름으로 그린다
    app.select([10]);
    expect(root.querySelector('[role="treeitem"][aria-selected="true"] .name')!.textContent).toBe('벽-02');
  });

  it('hides, isolates and shows all through the visibility state', async () => {
    const { app, root, w, req } = await opened();
    w.emit({ t: 'index', req, data: smallIndex() });
    app.select([10]);
    app.isolateSelected();
    const iso = root.querySelector<HTMLElement>('.st.iso')!;
    expect(iso.hidden).toBe(false);
    app.showAll();
    expect(iso.hidden).toBe(true);
    app.select([10]);
    app.hideSelected();
    expect(app.snapshot().selected).toEqual([]);
  });

  it('clears the status progress bar, its cancel button and the stage text when opening fails after the index', async () => {
    // 형상을 만들던 중 워커가 멈추거나(메모리) 실패를 알리면 진행 막대·취소 단추·「형상 만드는 중」이 그대로 남았다
    const fails: [string, (w: FakeWorker, req: number) => void][] = [
      ['worker crash', (w) => w.crash('out of memory')],
      ['worker error', (w, req) => w.emit({ t: 'error', req, code: 'geometry', message: '형상을 만들지 못했습니다.' })],
    ];
    for (const [label, fail] of fails) {
      const { root, w, req, opening } = await opened();
      w.emit({ t: 'index', req, data: smallIndex() });
      w.emit({ t: 'progress', req, stage: 'geometry', fraction: 0.5 });
      const bar = root.querySelector<HTMLProgressElement>('.status progress')!;
      const cancel = [...root.querySelectorAll<HTMLButtonElement>('.status button')].find((b) => b.textContent === '취소')!;
      expect(bar.hidden, label).toBe(false);
      expect(cancel.hidden, label).toBe(false);
      expect(root.querySelector('.status')!.textContent, label).toContain('형상 만드는 중');
      fail(w, req);
      await expect(opening, label).resolves.toBe(false);
      expect(root.querySelector('.toast.error'), label).not.toBeNull();
      // 받은 색인은 그대로 보이고, 상태 막대는 받은 만큼(취소와 같은 끝)
      expect(root.querySelector<HTMLElement>('.work')!.hidden, label).toBe(false);
      expect(bar.hidden, label).toBe(true);
      expect(cancel.hidden, label).toBe(true);
      expect(root.querySelector('.status')!.textContent, label).not.toContain('형상 만드는 중');
      expect(root.querySelector('.status')!.textContent, label).toContain('형상 0개');
      document.body.innerHTML = '';
    }
  });

  it('says the file reader stopped, not "check that it is an IFC file", when the worker stops while opening', async () => {
    // 워커가 멈추면(메모리 부족 등) 열기 알림이 파일 탓(「IFC 파일이 맞는지 확인해 주세요」)으로 나왔다 — 손님이 엔진 글을 담은 Error로 끝내 openErrorText가 글을 버렸다
    const stops: [string, (w: FakeWorker) => void, string][] = [
      ['worker crash', (w) => w.crash('Uncaught RangeError: Array buffer allocation failed'), '파일을 열지 못했습니다: 해석 기능이 멈췄습니다(메모리가 모자랄 수 있습니다).'],
      ['message error', (w) => w.onmessageerror?.({} as MessageEvent), '파일을 열지 못했습니다: 해석 결과를 받지 못했습니다(메모리가 모자랄 수 있습니다).'],
      ['req-0 error', (w) => w.emit({ t: 'error', req: 0, code: 'crash', message: 'Uncaught TypeError: x is undefined' }), '파일을 열지 못했습니다: 해석 기능이 멈췄습니다.'],
    ];
    for (const [label, stop, text] of stops) {
      const { root, w, opening } = await opened();
      stop(w);
      await expect(opening, label).resolves.toBe(false);
      expect(errorToasts(root), label).toEqual([text]);
      expect(root.querySelector<HTMLElement>('.start-screen')!.hidden, label).toBe(false);
      document.body.innerHTML = '';
    }
  });

  it('keeps the drawn model, drops the lost edits and offers to open the file again when the worker stops after opening', async () => {
    // 열고 난 뒤 워커가 멈추면 알림 없이 문서가 그대로 남아 「고친 내용 있음」이 남고, 속성·고치기·저장이 새 워커(문서 없음)에서 「열린 파일이 없습니다」로 실패했다
    const TAIL = '(메모리가 모자랄 수 있습니다). 속성·검색·편집·저장은 파일을 다시 열어야 쓸 수 있습니다.';
    for (const edited of [true, false]) {
      const label = edited ? 'edited' : 'not edited';
      const { app, root, w, req, opening, box } = await opened();
      w.emit({ t: 'index', req, data: smallIndex() });
      w.emit({ t: 'geometryDone', req, products: 3, failed: 0 });
      await opening;
      if (edited) {
        const editing = app.edit({ c: 'setAttr', targets: [10], attr: 'Name', value: '벽-02' });
        await tick();
        w.emit({ t: 'changed', req: w.last('edit')!.req, summary: { model: 1, label: '이름', elements: [10], dirty: true, undo: '이름' } });
        await editing;
        expect(app.snapshot().dirty, label).toBe(true);
      }
      w.crash('out of memory');
      await tick();
      expect(errorToasts(root), label).toEqual([edited ? `해석 기능이 멈춰 저장하지 않은 편집을 잃었습니다${TAIL}` : `해석 기능이 멈췄습니다${TAIL}`]);
      // 그려 둔 모델과 트리는 그대로, 워커와 함께 없어진 편집의 표시·되돌리기는 걷는다
      expect(root.querySelector<HTMLElement>('.work')!.hidden, label).toBe(false);
      expect(root.querySelectorAll('[role="treeitem"]'), label).toHaveLength(5);
      expect(app.snapshot().dirty, label).toBe(false);
      expect(root.querySelector<HTMLElement>('.st.dirty')!.hidden, label).toBe(true);
      expect(root.querySelector<HTMLButtonElement>('button[aria-label="되돌리기"]')!.disabled, label).toBe(true);
      // 속성·고치기·저장은 문서 없는 새 워커에 묻지 않고 멈춘 까닭으로 끝난다(속성 칸도 「속성을 불러오지 못했습니다.」만이 아니라 까닭을)
      app.select([10]);
      await tick();
      expect(root.querySelector('#panel-props')!.textContent, label).toBe('속성을 불러오지 못했습니다: 해석 기능이 멈췄습니다(메모리가 모자랄 수 있습니다).');
      await expect(app.edit({ c: 'setAttr', targets: [10], attr: 'Name', value: '벽-03' }), label).rejects.toThrow();
      await app.save();
      expect(errorToasts(root).slice(1), label).toEqual(['고치지 못했습니다: 해석 기능이 멈췄습니다(메모리가 모자랄 수 있습니다).', '저장하지 못했습니다: 해석 기능이 멈췄습니다(메모리가 모자랄 수 있습니다).']);
      expect(box.made, label).toBe(1);
      // 「다시 열기」: 붙잡아 둔 원본 바이트로 새 워커에 같은 이름으로 연다
      const again = [...root.querySelectorAll<HTMLButtonElement>('.toast-act')].find((b) => b.textContent === '다시 열기')!;
      again.click();
      await until(() => box.made >= 2);
      await tick();
      expect(box.made, label).toBe(2);
      expect(box.worker!.last('open'), label).toMatchObject({ t: 'open', name: 'small.ifc' });
      document.body.innerHTML = '';
    }
  });

  it('offers to open a disk file larger than 200 MB again from its file handle', async () => {
    // 7차: 연 원본을 SHARE_LIMIT(200 MB)까지만 쥐어, 고르기·끌어 놓기로 연 그보다 큰 파일은 워커가 멈춘 뒤 「다시 열기」가 없었다.
    // 디스크 파일 손잡이(File)는 바이트를 메모리에 두지 않으므로 크기와 상관없이 쥔다
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app')!;
    const box: { worker?: FakeWorker; made: number } = { made: 0 };
    const app = new IfcApp(root, { client: new ModelClient({ createModelWorker: () => (box.made++, (box.worker = new FakeWorker())) }), noViewer: true });
    app.mount();
    const big = new File(['ISO-10303-21;'], 'tower.ifc');
    Object.defineProperty(big, 'size', { value: SHARE_LIMIT + 1 });
    const opening = app.openFile(big, 'tower.ifc');
    await until(() => box.worker?.last('open'));
    const req = box.worker!.last('open')!.req!;
    box.worker!.emit({ t: 'index', req, data: smallIndex() });
    box.worker!.emit({ t: 'geometryDone', req, products: 3, failed: 0 });
    await opening;
    box.worker!.crash('out of memory');
    await tick();
    const again = [...root.querySelectorAll<HTMLButtonElement>('.toast-act')].find((b) => b.textContent === '다시 열기');
    expect(again).toBeDefined();
    again!.click();
    await until(() => box.made >= 2);
    await tick();
    expect(box.made).toBe(2);
    expect(box.worker!.last('open')).toMatchObject({ t: 'open', name: 'tower.ifc' });
  });

  it('cancels opening and returns to the start screen when no index arrived', async () => {
    const { app, root, w, opening } = await opened();
    app.cancel();
    await expect(opening).resolves.toBe(false);
    expect(w.last('cancel')).toBeDefined();
    expect(root.querySelector<HTMLElement>('.start-screen')!.hidden).toBe(false);
  });
});

describe('toolbar menu (21차)', () => {
  it('stays inside the screen however wide its longest item is once translated', async () => {
    const anchor = document.createElement('button');
    document.body.append(anchor);
    // 번역층처럼 붙은 뒤에 글을 바꾼다(MutationObserver). 너비는 글자마다 10 px로 친다
    const longer = 'Geschossgrundriss als DXF speichern';
    const translator = new MutationObserver(() => {
      const label = document.querySelector('.menu-label');
      if (label && label.textContent !== longer) label.textContent = longer;
    });
    translator.observe(document.body, { subtree: true, childList: true });
    const own = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth')!;
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get(this: HTMLElement) { return this.textContent!.length * 10; } });
    const placed = async (at: number): Promise<string> => {
      anchor.getBoundingClientRect = () => ({ left: at, bottom: 40 }) as DOMRect;
      openMenu(anchor, [{ label: '층 평면', run: () => {} }], '문서 메뉴');
      await Promise.resolve();
      const left = document.querySelector<HTMLElement>('.menu')!.style.left;
      closeMenu();
      return left;
    };
    try {
      const W = window.innerWidth, wide = longer.length * 10;
      expect([await placed(100), await placed(W - 40)]).toEqual(['100px', `${W - wide - 4}px`]);
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 320 });
      expect(await placed(200)).toBe('4px');
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: W });
    } finally {
      translator.disconnect();
      Object.defineProperty(HTMLElement.prototype, 'offsetWidth', own);
    }
  });
});
