// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { IfcApp } from '../../src/app/app';
import { ModelClient } from '../../src/app/client';
import { FakeWorker, smallIndex, tick, wallInfo } from './fakes';

afterEach(() => {
  document.body.innerHTML = '';
});

async function opened() {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  const box: { worker?: FakeWorker } = {};
  const app = new IfcApp(root, {
    client: new ModelClient({ createModelWorker: () => (box.worker = new FakeWorker()) }),
    noViewer: true,
  });
  app.mount();
  const opening = app.openFile(new Blob(['ISO-10303-21;']), 'small.ifc');
  for (let i = 0; i < 5 && !box.worker?.last('open'); i++) await tick();
  const w = box.worker!;
  const req = w.last('open')!.req!;
  return { app, root, w, req, opening };
}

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

  it('cancels opening and returns to the start screen when no index arrived', async () => {
    const { app, root, w, opening } = await opened();
    app.cancel();
    await expect(opening).resolves.toBe(false);
    expect(w.last('cancel')).toBeDefined();
    expect(root.querySelector<HTMLElement>('.start-screen')!.hidden).toBe(false);
  });
});
