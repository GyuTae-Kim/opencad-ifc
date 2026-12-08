// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { IfcApp } from '../../src/app/app';
import { ModelClient } from '../../src/app/client';
import { installLocalization } from '../../src/app/i18n';
import { FakeWorker, smallIndex, tick, wallInfo } from './fakes';

const HANGUL = /[가-힣]/;

/** 번역하지 않는 칸(파일 글) 밖에 남은 한글 글 마디·속성 */
function leftovers(root: Element): string[] {
  const out: string[] = [];
  const walk = (n: Node): void => {
    if (n instanceof Element) {
      if (n.closest('[translate="no"], script, style')) return;
      for (const a of ['title', 'aria-label', 'placeholder']) {
        const v = n.getAttribute(a);
        if (v && HANGUL.test(v)) out.push(`@${a}: ${v}`);
      }
    } else if (n.nodeType === Node.TEXT_NODE && HANGUL.test(n.nodeValue ?? '')) out.push(n.nodeValue!.trim());
    for (const c of n.childNodes) walk(c);
  };
  walk(root);
  return out;
}

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
});

describe('localization layer', () => {
  it('leaves no Korean UI text on the start screen and workspace in English', async () => {
    history.replaceState(null, '', '/en/');
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app')!;
    const box: { worker?: FakeWorker } = {};
    const app = new IfcApp(root, { client: new ModelClient({ createModelWorker: () => (box.worker = new FakeWorker()) }), noViewer: true });
    app.mount();
    dispose = await installLocalization(root);
    expect(document.documentElement.lang).toBe('en');
    expect(leftovers(root.querySelector('.start-screen')!)).toEqual([]);
    expect(root.querySelector('h1')!.textContent).toBe('Open IFC building models in your browser');

    const opening = app.openFile(new Blob(['ISO-10303-21;']), '건물.ifc');
    for (let i = 0; i < 5 && !box.worker?.last('open'); i++) await tick();
    const w = box.worker!;
    const req = w.last('open')!.req!;
    w.emit({ t: 'progress', req, stage: 'geometry', fraction: 0.5 });
    w.emit({ t: 'index', req, data: smallIndex() });
    w.emit({ t: 'geometryDone', req, products: 3, failed: 1 });
    await opening;
    app.select([10]);
    await tick();
    w.emit({ t: 'result', req: w.last('query')!.req, value: wallInfo() });
    await tick();
    await tick();
    const work = root.querySelector('.work')!;
    expect(leftovers(work)).toEqual([]);
    // 파일 글(요소·문서 이름)은 그대로
    expect(root.querySelector('.props-title')!.textContent).toBe('벽-01');
    expect(root.querySelector('.doc-name')!.textContent).toBe('건물.ifc');
    expect(root.querySelector('.status')!.textContent).toContain('3 with geometry · 1 failed');
  });
});
