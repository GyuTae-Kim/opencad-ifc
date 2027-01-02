// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
// 다섯 언어 사전을 번역기에 넣는다(앱 번역층 대신)
import '../../site/i18n.mjs';
import { IfcApp, SHARE_LIMIT } from '../../src/app/app';
import { ModelClient } from '../../src/app/client';
import { closeMenu, openMenu } from '../../src/app/menu';
import { setScreenLanguage } from '../../src/app/screen';
import type { Visibility } from '../../src/app/visibility';
import type { Skipped } from '../../src/contracts';
import { FakeWorker, smallIndex, tick, wallInfo, until } from './fakes';
import { LocalWorker } from './localworker';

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
    // 바뀐 이름은 답에 함께 온다(25차 — 전에는 요소마다 다시 물었다)
    w.emit({ t: 'changed', req: e.req, summary: { model: 1, label: '이름', elements: [10], dirty: true, undo: '이름', names: new Map([[10, '벽-02']]) } });
    await editing;
    expect(root.querySelector<HTMLElement>('.st.dirty')!.hidden).toBe(false);
    expect(root.querySelector<HTMLButtonElement>('button[aria-label="되돌리기"]')!.disabled).toBe(false);
    expect(w.last('query')).toBeUndefined();
    expect(app.snapshot().dirty).toBe(true);
    // 고르면 트리가 그 줄을 펼쳐 보이고, 바뀐 이름으로 그린다
    app.select([10]);
    expect(root.querySelector('[role="treeitem"][aria-selected="true"] .name')!.textContent).toBe('벽-02');
  });

  it('says how many of the picked elements an edit left out and why, and picks only those with the button (36차)', async () => {
    const { app, root, w, req } = await opened();
    w.emit({ t: 'index', req, data: smallIndex() });
    w.emit({ t: 'geometryDone', req, products: 3, failed: 0 });
    await tick();
    app.select([10, 11, 12]);
    const edit = async (skipped?: Skipped[]): Promise<void> => {
      const editing = app.edit({ c: 'setAttr', targets: [10, 11, 12], attr: 'Tag', value: 'T' });
      await tick();
      w.emit({ t: 'changed', req: w.last('edit')!.req, summary: { model: 1, label: '속성', elements: [10, 11, 12], dirty: true, undo: '속성', ...(skipped ? { skipped } : {}) } });
      await editing;
    };
    const said = (): string[] => [...root.querySelectorAll('.toast-text')].map((e) => e.textContent!);
    await edit();
    expect(said()).toEqual([]);
    await edit([{ code: 'attr.missing', ids: [11, 12] }]);
    expect(said()).toEqual(['고른 3개 가운데 2개는 고치지 않았습니다: 이 속성이 없는 클래스입니다']);
    [...root.querySelectorAll<HTMLButtonElement>('.toast button')].find((b) => b.textContent === '고치지 않은 요소 고르기')!.click();
    expect(app.snapshot().selected.sort()).toEqual([11, 12]);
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

  // 28차: 까닭까지 옮긴 오류 글(client.ts)은 번역층이 원문을 몰라, 언어를 바꿔도 떠 있던 알림과 속성 칸이 앞 언어로 남았다
  it('rewrites error notices on screen and the failed property panel when the screen language changes', async () => {
    const { app, root, w, req, opening } = await opened();
    const change = async (l: string): Promise<void> => {
      setScreenLanguage(l);
      root.dispatchEvent(new CustomEvent('languagechange', { detail: l }));
      await tick();
    };
    try {
      w.emit({ t: 'index', req, data: smallIndex() });
      w.emit({ t: 'geometryDone', req, products: 3, failed: 0 });
      await opening;
      w.crash('out of memory');
      await tick();
      app.select([10]);
      await tick();
      await app.edit({ c: 'setAttr', targets: [10], attr: 'Name', value: '벽-03' }).catch(() => {});
      await app.save();
      const shown = (): string[] => [...errorToasts(root).slice(1), root.querySelector('#panel-props')!.textContent!];
      const en = ["Couldn't apply the change: The file reader stopped (memory may have run short).", "Couldn't save: The file reader stopped (memory may have run short).", "Couldn't load the properties: The file reader stopped (memory may have run short)."];
      await change('en');
      expect(shown()).toEqual(en);
      await change('de');
      expect(shown().filter((t) => /[가-힣]|file reader/.test(t))).toEqual([]);
      await change('ko');
      expect(shown()[0]).toBe('고치지 못했습니다: 해석 기능이 멈췄습니다(메모리가 모자랄 수 있습니다).');
      await change('en');
      expect(shown()).toEqual(en);
    } finally {
      setScreenLanguage('ko');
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

  it('opens the saved file, not the one before the edits, with 「다시 열기」 after a save (23차)', async () => {
    // 전에는 처음 연 파일을 다시 열어, 저장까지 한 고침이 사라진 모형이 나왔다. 200 MB를 넘으면 메모리의 Blob 대신 저장한 디스크 파일을 쥐고, 그것도 없으면 단추를 두지 않는다
    const cases: [string, number, boolean, string | null][] = [
      ['small', 10, false, 'SAVED EDIT'],
      ['large, written to a chosen file', SHARE_LIMIT + 1, true, 'DISK FILE'],
      ['large, downloaded', SHARE_LIMIT + 1, false, null],
    ];
    for (const [label, size, chosen, want] of cases) {
      const { app, root, w, req, opening, box } = await opened();
      w.emit({ t: 'index', req, data: smallIndex() });
      w.emit({ t: 'geometryDone', req, products: 3, failed: 0 });
      await opening;
      const editing = app.edit({ c: 'setAttr', targets: [10], attr: 'Name', value: '벽-02' });
      await tick();
      w.emit({ t: 'changed', req: w.last('edit')!.req, summary: { model: 1, label: '이름', elements: [10], dirty: true, undo: '이름' } });
      await editing;
      vi.stubGlobal('showSaveFilePicker', chosen ? async () => ({ name: 'small.ifc', createWritable: async () => ({ write: async () => {}, close: async () => {} }), getFile: async () => new Blob(['DISK FILE']) }) : undefined);
      URL.createObjectURL = () => 'blob:x';
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
      const saving = app.save();
      await until(() => w.last('save'));
      const file = new Blob(['SAVED EDIT']);
      Object.defineProperty(file, 'size', { value: size });
      w.emit({ t: 'saved', req: w.last('save')!.req, file, report: { bytes: 1, created: 0, modified: 1, deleted: 0, problems: [], ms: 1 }, rev: 1, edited: true });
      await until(() => w.last('markSaved'));
      w.emit({ t: 'result', req: w.last('markSaved')!.req, value: false });
      await saving;
      await tick();
      w.crash('out of memory');
      await tick();
      const again = [...root.querySelectorAll<HTMLButtonElement>('.toast-act')].find((b) => b.textContent === '다시 열기');
      expect(!!again, label).toBe(want !== null);
      if (again) {
        again.click();
        await until(() => box.made >= 2 && box.worker!.last('open'));
        expect(new TextDecoder().decode(box.worker!.last('open')!.bytes as ArrayBuffer), label).toBe(want);
      }
      vi.unstubAllGlobals();
      click.mockRestore();
      document.body.innerHTML = '';
    }
  });

  it('cancels opening and returns to the start screen when no index arrived', async () => {
    const { app, root, w, opening } = await opened();
    app.cancel();
    await expect(opening).resolves.toBe(false);
    expect(w.last('cancel')).toBeDefined();
    expect(root.querySelector<HTMLElement>('.start-screen')!.hidden).toBe(false);
  });
});

/** 예제 집의 벽·층 번호(파일 글에서) */
const idOf = (cls: string, name: string): number => Number(new RegExp(`^#(\\d+)=\\s*${cls}\\('[^']*',[^,]*,'${name}'`, 'm').exec(readFileSync('public/samples/opencad-sample-house.ifc', 'utf8'))![1]);
const wallId = (name: string): number => idOf('IFCWALL', name);
const storeyId = (name: string): number => idOf('IFCBUILDINGSTOREY', name);

describe('after an edit or a choice (24차, sample house with the real model worker)', () => {
  const house = async () => {
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app')!;
    const app = new IfcApp(root, { client: new ModelClient({ createModelWorker: () => new LocalWorker() }), noViewer: true });
    app.mount();
    await expect(app.openFile(new Blob([readFileSync('public/samples/opencad-sample-house.ifc')]), 'house.ifc')).resolves.toBe(true);
    const all = <T extends HTMLElement>(sel: string): T[] => [...root.querySelectorAll<T>(sel)];
    const storeys = (): string[] => all('.storeys .plist-name .ftext').map((e) => e.textContent!);
    /** 속성 칸의 그 이름 줄 */
    const prop = (name: string): HTMLElement | undefined => all('#panel-props tr').find((r) => r.querySelector('th')?.textContent === name);
    const chosen = async (id: number): Promise<void> => {
      app.select([id]);
      await until(() => prop('Name'));
    };
    /** 그 줄의 연필로 값을 고쳐 Enter(초점은 진짜로 누른 것처럼 옮긴다) */
    const type = async (name: string, value: string): Promise<void> => {
      const pencil = prop(name)!.querySelector('button')!;
      pencil.focus();
      pencil.click();
      const input = document.activeElement as HTMLInputElement;
      input.value = value;
      press(input, 'Enter');
      await until(() => !input.isConnected);
    };
    return { app, root, all, storeys, prop, chosen, type };
  };
  const press = (el: Element, key: string): void => void el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  const focused = (): string => (document.activeElement === document.body ? '문서' : (document.activeElement!.closest('tr')?.querySelector('th')?.textContent ?? document.activeElement!.querySelector('.name')?.textContent ?? document.activeElement!.getAttribute('aria-label') ?? document.activeElement!.textContent!));
  const FIRST = '1F exterior wall S', SECOND = '1F exterior wall N';

  it('keeps the keyboard focus on the chosen tree row, so that the arrow keys go on from there', async () => {
    const { app, all } = await house();
    const row = (name: string): HTMLElement => all('[role="treeitem"]').find((r) => r.querySelector('.name')!.textContent === name)!;
    row('1F').focus();
    row('1F').click();
    press(document.activeElement!, 'ArrowRight');
    const at = [focused()];
    press(document.activeElement!, 'ArrowDown');
    at.push(focused());
    const name = focused();
    press(document.activeElement!, 'Enter');
    at.push(focused());
    expect(app.snapshot().selected).toHaveLength(1);
    // 마우스: 누르면 초점이 든 줄이 새 줄로 바뀐다. 펼침·눈 단추도 같다
    row('2F').focus();
    row('2F').click();
    at.push(focused());
    row('2F').querySelector<HTMLElement>('.eye')!.focus();
    row('2F').querySelector<HTMLElement>('.eye')!.click();
    at.push(focused());
    row('2F').querySelector<HTMLElement>('.tw')!.focus();
    row('2F').querySelector<HTMLElement>('.tw')!.click();
    at.push(focused());
    press(document.activeElement!, 'ArrowUp');
    expect(at).toEqual(['1F', name, name, '2F', '2F', '2F']);
    expect(['1F', '2F', '문서']).not.toContain(name);
    expect(focused()).not.toBe('문서');
  });

  it('gives the focus back to the button of the menu after an item was chosen or Tab closed it', async () => {
    const { root } = await house();
    const more = root.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!;
    for (const leave of [(m: HTMLElement) => [...m.querySelectorAll('button')].find((b) => b.textContent === '단축키')!.click(), (m: HTMLElement) => press(m, 'Tab')]) {
      more.click();
      leave(document.querySelector<HTMLElement>('.menu')!);
      expect(document.querySelector('.menu')).toBeNull();
      expect(document.activeElement).toBe(more);
    }
    // 단축키의 창은 받은 뒤에 열린다
    await vi.waitFor(() => expect(document.querySelector('dialog .keys-list')).not.toBeNull());
    document.querySelector('dialog')!.remove();
  });

  it('keeps the property table in place, its folded sets folded and the focus on the same property after an edit, an undo or a cancelled edit', async () => {
    const { app, root, prop, chosen, type } = await house();
    await chosen(wallId(FIRST));
    const box = root.querySelector<HTMLElement>('#panel-props')!;
    const folded = (): string[] => [...box.querySelectorAll('details')].filter((d) => !d.open).map((d) => d.querySelector('summary')!.textContent!);
    [...box.querySelectorAll('details')].find((d) => d.querySelector('.set-name')?.textContent === 'Pset_WallCommon')!.open = false;
    const before = folded();
    expect(before.length).toBeGreaterThan(1);
    // 다시 읽는 동안 비우면 굴림이 맨 위로 튄다
    let emptied = false;
    const watch = new MutationObserver(() => (emptied ||= !box.querySelector('table')));
    watch.observe(box, { childList: true });
    await type('Name', 'Renamed');
    expect([prop('Name')!.querySelector('.v')!.textContent, focused(), folded()]).toEqual(['Renamed', 'Name', before]);
    await app.undo();
    await until(() => prop('Name')!.querySelector('.v')!.textContent === FIRST);
    expect([focused(), folded(), emptied]).toEqual(['Name', before, false]);
    watch.disconnect();
    prop('Name')!.querySelector('button')!.click();
    press(document.activeElement!, 'Escape');
    expect([focused(), document.activeElement!.getAttribute('aria-label')]).toEqual(['Name', '값 고치기']);
  });

  // 26차: 더 되돌릴 것이 없어 단추가 꺼지면 초점이 문서로 빠졌다
  it('moves the focus to the paired button when undo or redo switches itself off', async () => {
    const { root, chosen, type } = await house();
    const button = (name: string) => root.querySelector<HTMLButtonElement>(`.toolbar button[aria-label="${name}"]`)!;
    const [undo, redo] = [button('되돌리기'), button('다시 하기')];
    await chosen(wallId(FIRST));
    await type('Name', 'Renamed');
    await type('Name', 'Renamed again');
    undo.focus();
    undo.click();
    await until(() => !redo.disabled);
    // 되돌릴 것이 남았으면 그 자리
    expect(document.activeElement).toBe(undo);
    undo.click();
    await until(() => undo.disabled);
    expect(document.activeElement).toBe(redo);
    redo.click();
    redo.click();
    await until(() => redo.disabled);
    expect(document.activeElement).toBe(undo);
  });

  it('paints and lists the new values once a coloured property is edited, leaving the other colours as they were', async () => {
    const { app, root, all, chosen, type } = await house();
    root.querySelector<HTMLButtonElement>('button[aria-label="속성별 색칠"]')!.click();
    await until(() => document.querySelector('dialog'));
    const dlg = document.querySelector('dialog')!;
    dlg.querySelector('select')!.value = '4'; // Name
    [...dlg.querySelectorAll('button')].find((b) => b.textContent === '색칠하기')!.click();
    const legend = (): string[] => all('.legend-item').map((b) => b.querySelector('.ftext, .dim')!.textContent!);
    /** 요소마다 칠한 색 */
    const paint = (): Map<number, string> => new Map([...(app as unknown as { vis: Visibility }).vis.colors].map(([id, c]) => [id, String(c)]));
    await until(() => legend().length);
    const before = paint();
    await chosen(wallId(FIRST));
    await type('Name', 'Renamed');
    await until(() => legend().includes('Renamed'));
    expect(legend()).not.toContain(FIRST);
    expect([...paint()].filter(([id, c]) => c !== before.get(id)).map(([id]) => id)).toEqual([wallId(FIRST)]);
    expect([...before.values()]).not.toContain(paint().get(wallId(FIRST)));
    // 끈 뒤에 고친 것은 색칠을 되살리지 않는다
    app.clearColors();
    await app.undo();
    await tick();
    await tick();
    expect(legend()).toEqual([]);
  });

  it('shows the new storey name in the storey tab, the isolation text and the search, and the old one again after an undo', async () => {
    const { app, root, all, storeys, chosen, type } = await house();
    const kind = root.querySelector<HTMLSelectElement>('select[aria-label="조건 종류"]')!;
    kind.value = 'storey';
    kind.dispatchEvent(new Event('change'));
    const shown = (): (string | undefined)[] => [...storeys(), root.querySelector('.st.iso .ftext')?.textContent ?? undefined, all('.cond-storey option').at(-1)!.textContent!];
    all('.storeys .chip').find((b) => b.textContent === '이 층만 보기' && b.closest('li')!.textContent!.includes('1F'))!.click();
    const first = shown();
    expect(first).toEqual(['2F', '1F', '1F', '1F']);
    await chosen(storeyId('1F'));
    await type('Name', '지상 1층');
    await until(() => storeys().includes('지상 1층'));
    expect(shown()).toEqual(['2F', '지상 1층', '지상 1층', '지상 1층']);
    await app.undo();
    await until(() => storeys().includes('1F'));
    expect(shown()).toEqual(first);
  });

  it('searches with Enter in a condition field, but not while an input method is still composing', async () => {
    const { root } = await house();
    const note = (): string => root.querySelector('.search .note')!.textContent!;
    const field = root.querySelector<HTMLInputElement>('.search input[type="text"]')!;
    field.value = SECOND;
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }));
    expect(note()).toBe('');
    press(field, 'Enter');
    await until(() => note().includes('찾았습니다'));
    expect(note()).toBe('1개를 찾았습니다');
  });
});

describe('relationships of the element (37차, sample house with the real model worker)', () => {
  const text = readFileSync('public/samples/opencad-sample-house.ifc', 'latin1');
  const guid = (n: number): string => `'2${String(n).padStart(21, '0')}'`;
  /** 존 #9300에 실 둘과 1층 남쪽 벽 */
  const zoned = (): string => {
    const rooms = [...text.matchAll(/^#(\d+)=IFCSPACE\(/gm)].map((m) => Number(m[1]));
    const at = text.lastIndexOf('ENDSEC;');
    return `${text.slice(0, at)}#9300=IFCZONE(${guid(9300)},$,'Let A',$,$,$);\n#9301=IFCRELASSIGNSTOGROUP(${guid(9301)},$,$,$,(${[...rooms, wallId('1F exterior wall S')].map((i) => `#${i}`).join()}),$,#9300);\n${text.slice(at)}`;
  };
  const start = async () => {
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app')!;
    const app = new IfcApp(root, { client: new ModelClient({ createModelWorker: () => new LocalWorker() }), noViewer: true });
    app.mount();
    await expect(app.openFile(new Blob([zoned()]), 'house.ifc')).resolves.toBe(true);
    const title = (): string | undefined => root.querySelector('.props-title')?.textContent ?? undefined;
    const button = (text: string): HTMLButtonElement | undefined => [...root.querySelectorAll<HTMLButtonElement>('.relations button')].find((b) => b.textContent === text);
    return { app, root, title, button };
  };

  it('goes from the wall through its opening to the door and back with the focus kept in the panel, and shows nothing for a slab', async () => {
    const { app, root, title, button } = await start();
    app.select([wallId('1F exterior wall S')]);
    await until(() => root.querySelector('.relations'));
    const door = root.querySelector<HTMLButtonElement>('[data-at="relations/fillers"] button')!;
    const name = door.textContent!;
    door.focus();
    door.click();
    await until(() => title() === name);
    expect(document.activeElement).toBe(root.querySelector('.relations summary'));
    expect(root.querySelector('[data-at="relations/host"] th')!.textContent).toBe('구멍이 난 요소');
    button('1F exterior wall S')!.click();
    await until(() => title() === '1F exterior wall S');
    app.select([577]);
    await until(() => title() !== undefined && title() !== '1F exterior wall S');
    expect(root.querySelector('.relations')).toBeNull();
  });

  it('selects the elements of the zone together, keeps showing the one it started from, and isolates the rooms too', async () => {
    const { app, root, title, button } = await start();
    const room = Number(/^#(\d+)=IFCSPACE\(/m.exec(text)![1]);
    app.select([room]);
    await until(() => button('요소 3개 함께 고르기'));
    const was = title();
    button('요소 3개 함께 고르기')!.click();
    await until(() => app.snapshot().selected.length === 3);
    expect(app.snapshot().selected.at(-1)).toBe(room);
    await until(() => title() === was);
    expect([...root.querySelectorAll('.toast .toast-text')].some((t) => t.textContent!.startsWith('3개를 함께 골랐습니다.'))).toBe(true);
    // 실은 클래스째 숨어 있지만 함께 고른 것이므로 격리하는 동안 보인다
    const eye = (): boolean => (app as unknown as { vis: Visibility }).vis.visible(room);
    expect(eye()).toBe(false);
    app.isolateSelected();
    expect(eye()).toBe(true);
    app.showAll();
    expect(eye()).toBe(false);
  });
});

describe('leaving the page with unsaved edits (25차)', () => {
  /** 탭 닫기·새로 고침·다른 쪽으로 가기: 브라우저가 물을지 */
  const asks = (): boolean => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
  const house = async () => {
    document.body.innerHTML = '<div id="app"></div>';
    const app = new IfcApp(document.getElementById('app')!, { client: new ModelClient({ createModelWorker: () => new LocalWorker() }), noViewer: true });
    app.mount();
    const open = (): Promise<boolean> => app.openFile(new Blob([readFileSync('public/samples/opencad-sample-house.ifc')]), 'house.ifc');
    await open();
    return { app, open, rename: (value: string) => app.edit({ c: 'setAttr', targets: [wallId('1F exterior wall S')], attr: 'Name', value }) };
  };

  it('asks only while there is something unsaved, and does not listen at all otherwise', async () => {
    const add = vi.spyOn(window, 'addEventListener');
    vi.stubGlobal('showSaveFilePicker', async () => ({ name: 'house.ifc', createWritable: async () => ({ write: async () => {}, close: async () => {} }) }));
    const say = vi.spyOn(window, 'confirm').mockReturnValue(true);
    try {
      const { app, open, rename } = await house();
      const at: [string, boolean][] = [['열었을 때', asks()]];
      expect(add.mock.calls.map(([type]) => String(type)).filter((type) => type === 'beforeunload')).toEqual([]);
      const then = async (label: string, run: () => unknown): Promise<void> => {
        await run();
        at.push([label, asks()]);
      };
      await then('고침', () => rename('A'));
      await then('더 고침', () => rename('B'));
      await then('모두 되돌림', async () => (await app.undo(), await app.undo()));
      await then('다시 함', () => app.redo());
      await then('저장', () => app.save());
      await then('저장한 뒤 되돌림', () => app.undo());
      await then('다른 파일을 엶', open);
      await then('고침(새 문서)', () => rename('C'));
      await then('닫음', () => app.closeToStart());
      expect(at).toEqual([
        ['열었을 때', false],
        ['고침', true],
        ['더 고침', true],
        ['모두 되돌림', false],
        ['다시 함', true],
        ['저장', false],
        ['저장한 뒤 되돌림', true],
        ['다른 파일을 엶', false],
        ['고침(새 문서)', true],
        ['닫음', false],
      ]);
    } finally {
      add.mockRestore();
      say.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('asks before switching to a new app version, and only once', async () => {
    const say = vi.spyOn(window, 'confirm').mockReturnValue(false);
    try {
      const { app, rename } = await house();
      const reload = vi.fn();
      const press = (): void => {
        app.offerUpdate(reload);
        [...document.querySelectorAll<HTMLButtonElement>('.toast-act')].filter((b) => b.textContent === '새로 고침').at(-1)!.click();
      };
      press();
      expect([say.mock.calls.length, reload.mock.calls.length]).toEqual([0, 1]);
      await rename('A');
      press();
      expect([say.mock.calls.length, reload.mock.calls.length, asks()]).toEqual([1, 1, true]);
      say.mockReturnValue(true);
      press();
      // 여기서 버린다고 답했으므로 다시 읽을 때 브라우저가 또 묻지 않는다
      expect([say.mock.calls.length, reload.mock.calls.length, asks()]).toEqual([2, 2, false]);
      // 다시 읽기 전에 더 고치면 다시 묻는다
      await rename('B');
      expect(asks()).toBe(true);
      await app.undo();
      await app.undo();
    } finally {
      say.mockRestore();
    }
  });
});

describe('names after an edit of many elements (25차)', () => {
  it('shows the new name of every element, not only of the first 200, and the old ones again after an undo', async () => {
    const N = 203;
    const g = (n: number): string => `'${String(n).padStart(22, '0')}'`;
    const walls = Array.from({ length: N }, (_, i) => 1000 + i);
    const lines = [
      `#1=IFCPROJECT(${g(1)},$,'P',$,$,$,$,$,$);`,
      `#2=IFCBUILDING(${g(2)},$,'B',$,$,$,$,$,.ELEMENT.,$,$,$);`,
      `#3=IFCBUILDINGSTOREY(${g(3)},$,'1F',$,$,$,$,$,.ELEMENT.,0.);`,
      `#4=IFCRELAGGREGATES(${g(4)},$,$,$,#1,(#2));`,
      `#5=IFCRELAGGREGATES(${g(5)},$,$,$,#2,(#3));`,
      `#6=IFCRELCONTAINEDINSPATIALSTRUCTURE(${g(6)},$,$,$,(${walls.map((id) => `#${id}`).join(',')}),#3);`,
      ...walls.map((id, i) => `#${id}=IFCWALL(${g(id)},$,'W${i}',$,$,$,$,$,.STANDARD.);`),
    ];
    const text = `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('','',(''),(''),'','','');\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n${lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
    document.body.innerHTML = '<div id="app"></div>';
    const worker = new LocalWorker();
    const sent = vi.spyOn(worker, 'postMessage');
    const app = new IfcApp(document.getElementById('app')!, { client: new ModelClient({ createModelWorker: () => worker }), noViewer: true });
    app.mount();
    await app.openFile(new Blob([text]), 'many.ifc');
    const tree = (app as unknown as { tree: { nodeOf(id: number): number; label(n: number): string } }).tree;
    const names = (): string[] => walls.map((id) => tree.label(tree.nodeOf(id)));
    const before = names();
    expect(before.at(-1)).toBe(`W${N - 1}`);
    sent.mockClear();
    await app.edit({ c: 'setAttr', targets: walls, attr: 'Name', value: 'New' });
    expect(new Set(names())).toEqual(new Set(['New']));
    await app.undo();
    expect(names()).toEqual(before);
    // 이름이 비면 클래스 이름
    await app.edit({ c: 'setAttr', targets: walls, attr: 'Name', value: null });
    expect(new Set(names())).toEqual(new Set(['IfcWall']));
    // 요소마다 묻지 않는다
    expect(sent.mock.calls.map(([m]) => (m as { t: string }).t)).toEqual(['edit', 'undo', 'edit']);
  });
});

describe('panels on a narrow screen (23차)', () => {
  const setup = async (narrow: boolean) => {
    let turn: ((e: { matches: boolean }) => void) | undefined;
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: narrow && q.includes('max-width: 759px'), addEventListener: (_: string, f: (e: { matches: boolean }) => void) => q.includes('759px') && (turn = f) }));
    const { root } = await opened();
    vi.unstubAllGlobals();
    const btn = (label: string): HTMLButtonElement => root.querySelector<HTMLButtonElement>(`.toolbar button[aria-label="${label}"]`)!;
    // [왼쪽 보임, 왼쪽 단추 눌림, 오른쪽 보임, 오른쪽 단추 눌림]
    const now = (): boolean[] => [['왼쪽 패널', '.panel.left'], ['오른쪽 패널', '.panel.right']].flatMap(([label, sel]) => [!root.querySelector<HTMLElement>(sel!)!.hidden, btn(label!).getAttribute('aria-pressed') === 'true']);
    return { now, press: (label: string): boolean[] => (btn(label).click(), now()), turn: (matches: boolean): boolean[] => (turn!({ matches }), now()) };
  };
  const LEFT = [true, true, false, false], RIGHT = [false, false, true, true], BOTH = [true, true, true, true], NONE = [false, false, false, false];

  it('folds the other panel when one is opened, because both cover the same place', async () => {
    // 전에는 속성(오른쪽)을 연 채 「왼쪽 패널」을 누르면 단추는 눌리는데 패널은 속성 밑에 가려졌다
    const { now, press } = await setup(true);
    expect([now(), press('오른쪽 패널'), press('왼쪽 패널'), press('오른쪽 패널'), press('오른쪽 패널')]).toEqual([NONE, RIGHT, LEFT, RIGHT, NONE]);
  });

  it('keeps both side by side on a wide screen and only the right one once the screen turns narrow', async () => {
    const { now, press, turn } = await setup(false);
    expect([now(), press('왼쪽 패널'), press('왼쪽 패널'), turn(true), turn(false)]).toEqual([BOTH, RIGHT, BOTH, RIGHT, RIGHT]);
  });
});

describe('text size of the fields on a touch device (23차)', () => {
  it('is 16px in the app and on the CSV converter page (smaller text makes iPhone Safari zoom in), with the hint text at its old size', () => {
    // 규칙이 뒤의 같은 세기 규칙에 지지 않는지까지: 글자를 넣는 칸의 글자 크기는 손가락 기기 묶음이 맨 끝에 정한다
    const wants: [string, string[]][] = [
      ['src/app/styles.css', ["input[type='text']", "input[type='url']", 'select']],
      ['src/convert/convert.css', ['.cv-field input']],
    ];
    for (const [file, fields] of wants) {
      const css = readFileSync(file, 'utf8').replace(/\/\*[^]*?\*\//g, '');
      const at = [...css.matchAll(/@media \(pointer: coarse\) \{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)].find((m) => m[1]!.includes('16px'));
      expect(at, file).toBeDefined();
      const rules = (text: string): [string[], string][] => [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => [m[1]!.split(',').map((s) => s.trim()), m[2]!]);
      const touch = rules(at![1]!);
      for (const f of fields) expect(touch.some(([s, d]) => s.includes(f) && /font-size: 16px/.test(d)), `${file} ${f}`).toBe(true);
      expect(touch.some(([s, d]) => s.some((x) => x.endsWith('input::placeholder')) && /font-size: 13px/.test(d)), `${file} 보기 글`).toBe(true);
      const later = rules(css.slice(at!.index + at![0].length)).filter(([s, d]) => /font(-size)?:/.test(d) && s.some((x) => /(^|[ >])(input|select)\b(?!::)/.test(x)));
      expect(later, file).toEqual([]);
    }
  });
});

describe('narrow screens held sideways (29차)', () => {
  it('wraps the status bar at every width and gives the pencil and copy buttons a finger-sized target', () => {
    const css = readFileSync('src/app/styles.css', 'utf8').replace(/\/\*[^]*?\*\//g, '');
    // 844 폭 독일어에서 「● Ungespeicherte Änderungen」이 화면 밖(917 px)에 있었다. 첫 규칙이 미디어 묶음 밖의 것
    expect(/^\.status \{([^{}]*)\}/m.exec(css)![1]).toMatch(/flex-wrap: wrap/);
    // 35차: 한 줄이 휴대폰 폭보다 긴 측정 안내(독일어 면적 711 px)와 찍은 점의 지도 좌표는 그 글 안에서 줄을 바꾼다
    for (const sel of ['.st.measure', '.st.map']) expect([...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].some((m) => m[1]!.split(',').some((x) => x.trim() === sel) && /white-space: normal/.test(m[2]!)), sel).toBe(true);
    const touch = [...css.matchAll(/@media \(pointer: coarse\) \{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)].map((m) => m[1]!).join('');
    const [w, hh] = /\.props \.icon-btn \{\s*min-width: (\d+)px;\s*min-height: (\d+)px/.exec(touch)!.slice(1).map(Number);
    expect(Math.min(w!, hh!)).toBeGreaterThanOrEqual(24);
  });
});

describe('language list of the shared language button (27차)', () => {
  it('floats under the button in the app and on the CSV converter page instead of falling to the end of the page', () => {
    // 목록은 body 끝에 붙는다. 앱에는 이 규칙이 없어 화면 맨 아래에 한 줄로 붙고 화면이 밀려 머리 막대가 사라졌다
    for (const file of ['src/app/styles.css', 'src/convert/convert.css']) {
      const css = readFileSync(file, 'utf8').replace(/\/\*[^]*?\*\//g, '');
      const rule = (sel: string): string => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1]!.split(',').some((x) => x.trim() === sel)).map((m) => m[2]!).join(';');
      expect.soft(rule('.language-list'), file).toMatch(/position: fixed/);
      expect.soft(rule('.language-list button'), file).toMatch(/width: 100%/);
      expect.soft(css, file).toMatch(/\.language-list button\[aria-checked=["']true["']\]::after/);
    }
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
