// @vitest-environment jsdom
/**
 * 「공유용 HTML로 저장」(opencad-site-kit/share-html): 문서 메뉴 자리·문서 없을 때 숨김, 이름(<원본>.html)·언어,
 * 넣는 바이트(편집 없음 = 연 원본, 편집함 = 「저장」 바이트 — .ifczip은 .ifczip으로), 오류 글, 내보내기 통계(html).
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { trackExport } from 'opencad-site-kit/analytics';
import { SHARE_HTML_MAX_BYTES } from 'opencad-site-kit/share-html';
import { IfcApp, SHARE_LIMIT, readBytes } from '../../src/app/app';
import { SHARE_TOO_LARGE } from '../../src/app/hints';
import { SHARE_HINT } from '../../src/app/hints';
import { ModelClient } from '../../src/app/client';
import { listRecent, rememberFile } from '../../src/app/recent';
import { setScreenLanguage } from '../../src/app/screen';
import { FakeWorker, smallIndex, tick, until } from './fakes';
import { LocalWorker } from './localworker';

const SOURCE = 'ISO-10303-21;\nHEADER;FILE_NAME(\'house.ifc\');ENDSEC;\nDATA;#1=IFCPROJECT(\'0\',$,\'집\',$,$,$,$,$,$);ENDSEC;\nEND-ISO-10303-21;\n';
const REPORT = { bytes: 1, created: 0, modified: 1, deleted: 0, problems: [], ms: 1 };

// 내보내기 통계(export_complete)는 site-kit trackExport가 보낸다 — 무엇을 세는지만 본다
vi.mock('opencad-site-kit/analytics', async (importOriginal) => ({ ...(await importOriginal<typeof import('opencad-site-kit/analytics')>()), trackExport: vi.fn() }));

// 최근 문서 사본(IndexedDB — 이 환경에는 없다): 무엇을 넣는지만 본다
vi.mock('../../src/app/recent', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../src/app/recent')>()), rememberFile: vi.fn(async () => false), listRecent: vi.fn(async () => []) }));

let saved: { name: string; blob: Blob }[] = [];
let lastBlob: Blob | null = null;

beforeEach(() => {
  saved = [];
  vi.mocked(trackExport).mockClear();
  vi.mocked(rememberFile).mockClear();
  // 받는 쪽 꼴을 쉽게 견주려고 gzip 없이(base64 원본 그대로) — 이 환경의 Blob에는 stream()이 없다
  vi.stubGlobal('CompressionStream', undefined);
  URL.createObjectURL = vi.fn((b: Blob) => ((lastBlob = b), 'blob:share')) as unknown as typeof URL.createObjectURL;
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    saved.push({ name: this.download, blob: lastBlob! });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setScreenLanguage('ko');
  document.body.innerHTML = '';
});

async function opened(name = 'house.ifc', file: Blob = new Blob([SOURCE])) {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  const box: { worker?: FakeWorker } = {};
  const app = new IfcApp(root, { client: new ModelClient({ createModelWorker: () => (box.worker = new FakeWorker()) }), noViewer: true });
  app.mount();
  void app.openFile(file, name);
  await until(() => box.worker?.last('open'));
  const w = box.worker!;
  const req = w.last('open')!.req!;
  w.emit({ t: 'index', req, data: smallIndex() });
  w.emit({ t: 'geometryDone', req, products: 3, failed: 0 });
  await tick();
  return { app, root, w };
}

const moreButton = (root: HTMLElement): HTMLButtonElement => root.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!;

function menuItems(root: HTMLElement): HTMLButtonElement[] {
  moreButton(root).click();
  return [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')];
}

/** 받은 공유 HTML에서 품은 파일(이름·인코딩·바이트)과 요소 속성을 꺼낸다 */
async function unpack(blob: Blob): Promise<{ doc: Document; name: string; encoding: string; bytes: Uint8Array }> {
  const text = new TextDecoder().decode(await readBytes(blob));
  const doc = new DOMParser().parseFromString(text, 'text/html');
  const box = doc.getElementById('opencad-file')!;
  return { doc, name: box.dataset.name!, encoding: box.dataset.encoding!, bytes: new Uint8Array(Buffer.from(box.textContent!.trim(), 'base64')) };
}

async function share(app: IfcApp): Promise<void> {
  await app.saveShareHtml();
}

/** 이름 하나를 고쳐 문서를 편집한 상태로(dirty) */
async function edit(app: IfcApp, w: FakeWorker): Promise<void> {
  const editing = app.edit({ c: 'setAttr', targets: [10], attr: 'Name', value: '벽-02' });
  await until(() => w.last('edit'));
  w.emit({ t: 'changed', req: w.last('edit')!.req, summary: { model: 1, label: '이름', elements: [10], dirty: true, undo: '이름' } });
  await editing;
}

describe('「공유용 HTML로 저장」 menu item', () => {
  it('sits in the document menu after the picture export, with the hint as its tooltip', async () => {
    const { root } = await opened();
    const labels = menuItems(root).map((b) => b.querySelector('.menu-label')!.textContent);
    expect(labels.slice(0, 5)).toEqual(['파일 열기', '다른 IFC 겹쳐 보기', '저장', '화면 그림 저장(PNG)', '공유용 HTML로 저장']);
    const item = [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.textContent === '공유용 HTML로 저장')!;
    expect(item.title).toBe(SHARE_HINT);
    expect(SHARE_HINT).toContain('받는 사람이 원본 파일도 꺼낼 수 있습니다.');
    expect(item.disabled).toBe(false);
  });

  it('is not offered once the document is closed', async () => {
    const { app, root } = await opened();
    app.closeToStart();
    const labels = menuItems(root).map((b) => b.querySelector('.menu-label')!.textContent);
    expect(labels).not.toContain('공유용 HTML로 저장');
    await app.saveShareHtml();
    expect(saved).toEqual([]);
  });

  it('keeps the shared size limit in step with site-kit', () => {
    expect(SHARE_LIMIT).toBe(SHARE_HTML_MAX_BYTES);
  });
});

describe('share HTML file', () => {
  it('saves <name>.html holding the opened original bytes for an unedited document (clicked from the menu)', async () => {
    const { root, w } = await opened();
    const item = menuItems(root).find((b) => b.textContent === '공유용 HTML로 저장')!;
    item.click();
    await until(() => saved.length);
    expect(saved.map((s) => s.name)).toEqual(['house.ifc.html']);
    expect(saved[0]!.blob.type).toBe('text/html;charset=utf-8');
    const { doc, name, encoding, bytes } = await unpack(saved[0]!.blob);
    expect(name).toBe('house.ifc');
    expect(encoding).toBe('identity');
    expect(bytes).toEqual(new Uint8Array(await readBytes(new Blob([SOURCE]))));
    const viewer = doc.querySelector('opencad-viewer')!;
    expect(viewer.getAttribute('app')).toBe('ifc');
    expect(viewer.getAttribute('lang')).toBe('ko');
    expect(viewer.hasAttribute('base')).toBe(false);
    // 편집이 없으면 워커에 저장을 묻지 않는다
    expect(w.last('save')).toBeUndefined();
    expect(root.querySelector('.toast')!.textContent).toBe('공유용 HTML로 저장했습니다. 받는 사람이 원본 파일도 꺼낼 수 있습니다.');
  });

  it('uses the screen language for the share page', async () => {
    const { app } = await opened();
    setScreenLanguage('ja');
    await share(app);
    const { doc } = await unpack(saved[0]!.blob);
    expect(doc.documentElement.lang).toBe('ja');
    expect(doc.querySelector('opencad-viewer')!.getAttribute('lang')).toBe('ja');
  });

  it('embeds the bytes the app「저장」makes for an edited document (IFC, header time touched)', async () => {
    const { app, w } = await opened();
    await edit(app, w);
    const sharing = share(app);
    await until(() => w.last('save'));
    const s = w.last('save')!;
    expect(s.opts).toEqual({ zip: false, touchHeader: true });
    w.emit({ t: 'saved', req: s.req, file: new Blob(['EDITED IFC']), report: REPORT });
    await sharing;
    const { name, bytes } = await unpack(saved[0]!.blob);
    expect(saved[0]!.name).toBe('house.ifc.html');
    expect(name).toBe('house.ifc');
    expect(new TextDecoder().decode(bytes)).toBe('EDITED IFC');
    // 공유는 저장이 아니다 — 고친 내용 표시는 그대로
    expect(app.snapshot().dirty).toBe(true);
  });

  it('keeps an edited .ifczip as .ifczip (zip save) under its own name', async () => {
    const { app, w } = await opened('tower.ifczip', new Blob(['PK\u0003\u0004zip']));
    await edit(app, w);
    const sharing = share(app);
    await until(() => w.last('save'));
    expect(w.last('save')!.opts).toEqual({ zip: true, touchHeader: true });
    w.emit({ t: 'saved', req: w.last('save')!.req, file: new Blob(['PK\u0003\u0004zipped edit']), report: REPORT });
    await sharing;
    expect(saved[0]!.name).toBe('tower.ifczip.html');
    const { name, bytes } = await unpack(saved[0]!.blob);
    expect(name).toBe('tower.ifczip');
    expect(new TextDecoder().decode(bytes)).toBe('PK\u0003\u0004zipped edit');
  });
});

describe('after 「저장」 the saved file is the document (23차)', () => {
  // 전에는 처음 연 파일을 그대로 쥐어, 고쳐 저장한 뒤의 공유 HTML에 고치기 전 파일이 들었다(고친 것이 없다고 보아 연 원본을 그대로 넣는다)
  let rev = 0;
  const save = async (app: IfcApp, w: FakeWorker, file: Blob): Promise<void> => {
    const n = w.sent.length;
    const saving = app.save();
    await until(() => w.sent.length > n && w.last('save'));
    w.emit({ t: 'saved', req: w.last('save')!.req, file, report: REPORT, rev: ++rev, edited: app.snapshot().dirty });
    await until(() => w.last('markSaved')?.rev === rev);
    w.emit({ t: 'result', req: w.last('markSaved')!.req, value: false });
    await saving;
    expect(app.snapshot().dirty).toBe(false);
  };
  const shared = async (app: IfcApp): Promise<string> => {
    await share(app);
    return new TextDecoder().decode((await unpack(saved.at(-1)!.blob)).bytes);
  };
  const contents = new Map<Blob, string>();
  const remembered = (): string[][] => vi.mocked(rememberFile).mock.calls.map(([file, name]) => [name, contents.get(file) ?? '연 파일']);

  it('puts the saved edits into the share file and keeps a copy of them in the recent list', async () => {
    const { app, w } = await opened();
    await edit(app, w);
    const file = new Blob(['SAVED EDIT']);
    contents.set(file, 'SAVED EDIT');
    await save(app, w, file);
    const asked = w.sent.length;
    expect(await shared(app)).toBe('SAVED EDIT');
    // 저장한 바이트를 그대로 쓴다(워커에 다시 묻지 않음)
    expect(w.sent.slice(asked).filter((s) => s.msg.t === 'save')).toEqual([]);
    expect(remembered()).toEqual([['house.ifc', '연 파일'], ['house.ifc', 'SAVED EDIT']]);
    // 고치지 않고 다시 저장하면 최근 문서는 그대로
    await save(app, w, new Blob(['SAVED EDIT']));
    expect(await shared(app)).toBe('SAVED EDIT');
    expect(remembered()).toHaveLength(2);
  });

  it('keeps the name chosen in the save dialog for the recent copy, and leaves a document opened from an address out of the list', async () => {
    const { app, w } = await opened();
    await edit(app, w);
    vi.stubGlobal('showSaveFilePicker', async () => ({ name: 'house-2.ifc', createWritable: async () => ({ write: async () => {}, close: async () => {} }) }));
    await save(app, w, new Blob(['SAVED EDIT']));
    expect(remembered().map((r) => r[0])).toEqual(['house.ifc', 'house-2.ifc']);
    vi.mocked(rememberFile).mockClear();
    vi.stubGlobal('showSaveFilePicker', undefined);
    void app.openFile(new Blob([SOURCE]), 'web.ifc', 'url', false, 'https://example.com/web.ifc');
    await until(() => w.last('open')!.name === 'web.ifc');
    w.emit({ t: 'index', req: w.last('open')!.req, data: smallIndex() });
    w.emit({ t: 'geometryDone', req: w.last('open')!.req, products: 3, failed: 0 });
    await tick();
    await edit(app, w);
    await save(app, w, new Blob(['SAVED WEB']));
    expect(await shared(app)).toBe('SAVED WEB');
    expect(remembered()).toEqual([]);
  });

  it('writes the time in the recent list, so that the copies before and after a save can be told apart', async () => {
    const at = new Date(2026, 11, 22, 9, 5).getTime();
    vi.mocked(listRecent).mockResolvedValueOnce([at + 3_600_000, at].map((time) => ({ id: String(time), name: 'house.ifc', size: 31_969, time })));
    const { root } = await opened();
    const rows = [...root.querySelectorAll('.recent-open .sub')].map((e) => e.textContent!);
    expect(rows.map((t) => /\D(\d\d?:05)/.exec(t)?.[1]?.padStart(5, '0'))).toEqual(['10:05', '09:05']);
  });

  it('does not touch the next document when it was opened while the save was still being written', async () => {
    const { app, w } = await opened();
    await edit(app, w);
    let written = (): void => {};
    vi.stubGlobal('showSaveFilePicker', async () => ({ name: 'house.ifc', createWritable: async () => ({ write: () => new Promise<void>((r) => (written = r)), close: async () => {} }) }));
    const saving = app.save();
    await until(() => w.last('save'));
    w.emit({ t: 'saved', req: w.last('save')!.req, file: new Blob(['SAVED EDIT']), report: REPORT });
    await tick();
    vi.stubGlobal('confirm', () => true);
    void app.openFile(new Blob(['NEXT IFC']), 'next.ifc');
    await until(() => w.last('open')!.name === 'next.ifc');
    w.emit({ t: 'index', req: w.last('open')!.req, data: smallIndex() });
    w.emit({ t: 'geometryDone', req: w.last('open')!.req, products: 3, failed: 0 });
    await tick();
    await edit(app, w);
    written();
    await saving;
    vi.stubGlobal('showSaveFilePicker', undefined);
    expect(app.snapshot().dirty).toBe(true);
    expect(vi.mocked(rememberFile).mock.calls.map(([, name]) => name)).toEqual(['house.ifc', 'next.ifc']);
  });
});

describe('unsaved edits stay unsaved until their own file is on the disk (24차, real model worker)', () => {
  const WALLS = readFileSync('tests/ifc/write/fixtures/wall-ifc4.ifc', 'utf8');
  const wall = async (text = WALLS) => {
    document.body.innerHTML = '<div id="app"></div>';
    const app = new IfcApp(document.getElementById('app')!, { client: new ModelClient({ createModelWorker: () => new LocalWorker() }), noViewer: true });
    app.mount();
    await expect(app.openFile(new Blob([text]), 'house.ifc')).resolves.toBe(true);
    const rename = (value: string, id = 10): Promise<void> => app.edit({ c: 'setAttr', targets: [id], attr: 'Name', value });
    /** 벽 #10의 이름: 공유용 HTML에 든 파일에서 */
    const sharedName = async (): Promise<string> => {
      await share(app);
      return /^#10=IFCWALL\('[^']*',(?:\$|#\d+),'([^']*)'/m.exec(new TextDecoder().decode((await unpack(saved.at(-1)!.blob)).bytes))![1]!;
    };
    /** 문서를 닫을 때 묻는지(물으면 그대로 두고, 묻지 않았으면 닫힌다) */
    const asksToClose = (): boolean => {
      const ask = vi.fn(() => false);
      vi.stubGlobal('confirm', ask);
      app.closeToStart();
      return ask.mock.calls.length > 0;
    };
    return { app, rename, sharedName, asksToClose };
  };
  let write: () => Promise<void>;
  /** 고르기 창에서 고른 파일에 쓴다(다음 저장은 같은 파일 — 쓰는 데 걸리는 시간은 write로 바꾼다) */
  const toDisk = (): void => {
    write = async () => {};
    vi.stubGlobal('showSaveFilePicker', async () => ({ name: 'house.ifc', createWritable: async () => ({ write: () => write(), close: async () => {} }) }));
  };
  const cancelled = (): void => void vi.stubGlobal('showSaveFilePicker', async () => Promise.reject(new DOMException('closed', 'AbortError')));

  it('keeps an edit unsaved after it went into a share file: another edit and its undo do not turn it into a saved one', async () => {
    const { app, rename, sharedName, asksToClose } = await wall();
    await rename('EDIT-A');
    expect(await sharedName()).toBe('EDIT-A');
    expect(app.snapshot().dirty).toBe(true);
    await rename('EDIT-B', 11);
    await app.undo();
    // 전에는 여기서 「고친 내용 있음」이 꺼지고, 다음 공유용 HTML에 고치기 전 이름(Wall-A)이 들어가고, 묻지 않고 닫혔다
    expect(app.snapshot().dirty).toBe(true);
    expect(await sharedName()).toBe('EDIT-A');
    expect(asksToClose()).toBe(true);
  });

  it('keeps an edit unsaved when the save dialog was closed', async () => {
    const { app, rename, sharedName, asksToClose } = await wall();
    await rename('EDIT-A');
    cancelled();
    await app.save();
    await rename('EDIT-B', 11);
    await app.undo();
    expect(app.snapshot().dirty).toBe(true);
    vi.stubGlobal('showSaveFilePicker', undefined);
    expect(await sharedName()).toBe('EDIT-A');
    expect(asksToClose()).toBe(true);
  });

  it('counts an edit made while the file was being made or written as unsaved, and the saved one as saved', async () => {
    const { app, rename, sharedName, asksToClose } = await wall();
    await rename('EDIT-A');
    // ① 워커가 파일을 만드는 동안 고침(파일에는 A까지)
    toDisk();
    const making = app.save();
    const during = rename('EDIT-B');
    await Promise.all([making, during]);
    expect(app.snapshot().dirty).toBe(true);
    // ② 디스크에 쓰는 동안(저장 창이 떠 있는 동안과 같다) 고침
    let written: (() => void) | undefined;
    write = () => new Promise((r) => (written = r));
    const writing = app.save();
    await until(() => written);
    await rename('EDIT-C');
    written!();
    await writing;
    expect(app.snapshot().dirty).toBe(true);
    vi.stubGlobal('showSaveFilePicker', undefined);
    expect(await sharedName()).toBe('EDIT-C');
    expect(asksToClose()).toBe(true);
    // C를 되돌리면 디스크에 쓴 파일(B)과 같다
    await app.undo();
    expect(app.snapshot().dirty).toBe(false);
    expect(await sharedName()).toBe('EDIT-B');
    expect(asksToClose()).toBe(false);
  });

  it('counts a file written with a report of problems as saved in the worker too', async () => {
    // 끝이 잘린 파일은 저장 보고에 늘 「확인할 것」이 있다 — 전에는 앱만 저장한 것으로 알아, 저장한 자리로 되돌려도 「고친 내용 있음」이었다
    const { app, rename, sharedName } = await wall(WALLS.slice(0, WALLS.lastIndexOf('ENDSEC;')));
    await rename('EDIT-A');
    toDisk();
    await app.save();
    expect(document.querySelector('dialog .problems li')).not.toBeNull();
    expect(app.snapshot().dirty).toBe(false);
    await rename('EDIT-B', 11);
    await app.undo();
    expect(app.snapshot().dirty).toBe(false);
    vi.stubGlobal('showSaveFilePicker', undefined);
    expect(await sharedName()).toBe('EDIT-A');
  });

  it('keeps only files that could be read as IFC in the recent list', async () => {
    // 전에는 읽기 전에 넣어, 「IFC 파일이 아닙니다」로 끝난 파일도 최근 문서에 남고 눌러도 열리지 않았다
    const { app } = await wall();
    expect(vi.mocked(rememberFile).mock.calls.map(([, name]) => name)).toEqual(['house.ifc']);
    await expect(app.openFile(new Blob(['hello']), 'letter.ifc')).resolves.toBe(false);
    expect(document.querySelector('.toast.error')!.textContent).toContain('IFC');
    expect(vi.mocked(rememberFile).mock.calls.map(([, name]) => name)).toEqual(['house.ifc']);
  });

  it('does not take a new edit for the saved one it replaced (save, undo, edit)', async () => {
    const { app, rename, sharedName, asksToClose } = await wall();
    await rename('EDIT-A');
    toDisk();
    await app.save();
    await app.undo();
    expect(app.snapshot().dirty).toBe(true);
    await rename('EDIT-C');
    // 전에는 되돌리기 깊이만 견주어 C를 저장한 A로 알았다
    expect(app.snapshot().dirty).toBe(true);
    vi.stubGlobal('showSaveFilePicker', undefined);
    expect(await sharedName()).toBe('EDIT-C');
    expect(asksToClose()).toBe(true);
  });
});

describe('share HTML analytics', () => {
  it('counts a finished save as an html export (export_complete), but not a cancelled save picker', async () => {
    const { app, root } = await opened();
    await share(app);
    expect(vi.mocked(trackExport).mock.calls).toEqual([['html']]);
    vi.mocked(trackExport).mockClear();
    // 저장 고르기 창을 닫으면(취소) 세지도 알리지도 않는다
    vi.stubGlobal(
      'showSaveFilePicker',
      vi.fn(async () => {
        throw new DOMException('closed', 'AbortError');
      }),
    );
    root.querySelector('.toasts')!.replaceChildren();
    await share(app);
    expect(trackExport).not.toHaveBeenCalled();
    expect(root.querySelector('.toast')).toBeNull();
    expect(saved).toHaveLength(1);
  });

  it('does not count a refused share', async () => {
    const big = new Blob([SOURCE]);
    Object.defineProperty(big, 'size', { value: SHARE_LIMIT + 1 });
    const { app } = await opened('big.ifc', big);
    await share(app);
    expect(trackExport).not.toHaveBeenCalled();
  });
});

describe('share HTML errors', () => {
  it('refuses an original larger than 200 MB without reading it', async () => {
    const big = new Blob([SOURCE]);
    Object.defineProperty(big, 'size', { value: SHARE_LIMIT + 1 });
    const { app, root } = await opened('big.ifc', big);
    await share(app);
    expect(saved).toEqual([]);
    // 까닭(받는 쪽 브라우저가 한 번에 풂·보내기 어려운 크기 — site-kit SHARE_HTML_MAX_BYTES 주석)과 할 일을 함께(6차 — 전에는 「만들 수 없습니다」만)
    expect(root.querySelector('.toast.error')!.textContent).toBe(SHARE_TOO_LARGE);
    expect(SHARE_TOO_LARGE).toBe(
      '200 MB보다 큰 파일은 공유용 HTML로 만들 수 없습니다(받는 사람의 브라우저가 파일 전체를 한 번에 풀어야 하고 메일·메신저로 보내기도 어렵습니다). 원본 파일을 그대로 보내 주세요.',
    );
  });

  it('refuses an empty saved file and reports a failed save with the app save message', async () => {
    const { app, root, w } = await opened();
    await edit(app, w);
    let sharing = share(app);
    await until(() => w.last('save'));
    w.emit({ t: 'saved', req: w.last('save')!.req, file: new Blob([]), report: REPORT });
    await sharing;
    expect(root.querySelector('.toast.error')!.textContent).toBe('빈 파일은 공유용 HTML로 만들 수 없습니다.');
    const before = w.sent.length;
    sharing = share(app);
    await until(() => w.sent.length > before);
    w.emit({ t: 'error', req: w.last('save')!.req, code: 'write', message: '쓰기 실패' });
    await sharing;
    expect(root.querySelector('.toast.error:last-child')!.textContent).toBe('저장하지 못했습니다: 쓰기 실패');
    expect(saved).toEqual([]);
  });
});
