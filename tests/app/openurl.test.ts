// @vitest-environment jsdom
/**
 * 파일 주소로 열기(opencad-site-kit/open-url 규칙 연결): 시작 주소 ?open=, 다른 사이트 확인 창(열기·취소·Esc),
 * 받기 설정·넘겨진 끝 주소, 실패 글, 시작 화면 「주소로 열기」, 문서 메뉴 「링크 복사」.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fileNameOf, IfcApp, SHARE_LIMIT } from '../../src/app/app';
import { ModelClient } from '../../src/app/client';
import { FakeWorker, smallIndex, tick } from './fakes';

const GITHUB_PAGE = 'https://github.com/buildingSMART/Sample-Test-Files/blob/main/IFC4/duplex.ifc';
const GITHUB_RAW = 'https://raw.githubusercontent.com/buildingSMART/Sample-Test-Files/main/IFC4/duplex.ifc';
const CROSS_TEXT = (host: string): string => `${host}에서 파일을 받아 이 브라우저에서 엽니다. 파일은 OpenCAD 서버를 거치지 않지만, 그 사이트에는 이 기기의 인터넷 주소(IP)가 전해집니다.`;
const FAIL_TEXT = (host: string): string =>
  `${host}에서 파일을 받지 못했습니다. 그 사이트가 다른 사이트의 파일 읽기를 막았거나 인터넷 연결이 끊겼습니다. 파일을 내려받아 직접 여십시오.`;

const fetchMock = vi.fn();

function mountApp(): { app: IfcApp; root: HTMLElement; box: { worker?: FakeWorker } } {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  const box: { worker?: FakeWorker } = {};
  const app = new IfcApp(root, { client: new ModelClient({ createModelWorker: () => (box.worker = new FakeWorker()) }), noViewer: true });
  app.mount();
  return { app, root, box };
}

/** 받기 응답 대역(url = 넘겨진 끝 주소 — Response.url) */
function response(url = '', status = 200): { ok: boolean; status: number; url: string; blob: () => Promise<Blob> } {
  return { ok: status >= 200 && status < 300, status, url, blob: async () => new Blob(['ISO-10303-21;']) };
}

async function until(test: () => unknown, rounds = 30): Promise<void> {
  for (let i = 0; i < rounds && !test(); i++) await tick();
}

const dialog = (): HTMLDialogElement | null => document.querySelector('dialog');
const button = (scope: ParentNode, text: string): HTMLButtonElement => [...scope.querySelectorAll('button')].find((b) => b.textContent === text)!;
const lastToast = (root: HTMLElement): HTMLElement | null => root.querySelector('.toast:last-child');
const fetchInit = (i = 0): RequestInit => fetchMock.mock.calls[i]![1] as RequestInit;

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  history.replaceState(null, '', '/');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fetchMock.mockReset();
  document.body.innerHTML = '';
  history.replaceState(null, '', '/');
});

describe('?open= start address', () => {
  it('opens a same-site file right away with the default fetch settings', async () => {
    const { app, root, box } = mountApp();
    fetchMock.mockResolvedValue(response('http://localhost:3000/models/tower.ifc'));
    void app.launch('?open=models/tower.ifc');
    await until(() => box.worker?.last('open'));
    expect(dialog()).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![0]).toBe('http://localhost:3000/models/tower.ifc');
    const init = fetchInit();
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.mode).toBeUndefined();
    expect(init.credentials).toBeUndefined();
    expect(root.querySelector('.doc-name')!.textContent).toBe('tower.ifc');
  });

  it('asks before fetching a file from another site, then fetches the GitHub raw file without cookies or referrer', async () => {
    const { app, root, box } = mountApp();
    fetchMock.mockResolvedValue(response(GITHUB_RAW));
    void app.launch(`?open=${encodeURIComponent(GITHUB_PAGE)}`);
    await until(dialog);
    const dlg = dialog()!;
    expect(dlg.querySelector('h2')!.textContent).toBe('다른 사이트의 파일 열기');
    expect(dlg.querySelector('.dlg-body p')!.textContent).toBe(CROSS_TEXT('raw.githubusercontent.com'));
    // 주소 전체(고정폭·줄바꿈 칸, 번역하지 않음)
    const addr = dlg.querySelector<HTMLElement>('.url-full')!;
    expect(addr.textContent).toBe(GITHUB_RAW);
    expect(addr.getAttribute('translate')).toBe('no');
    expect([...dlg.querySelectorAll('.dlg-foot button')].map((b) => b.textContent)).toEqual(['취소', '열기']);
    expect(fetchMock).not.toHaveBeenCalled();
    button(dlg, '열기').click();
    await until(() => box.worker?.last('open'));
    expect(dialog()).toBeNull();
    expect(fetchMock.mock.calls[0]![0]).toBe(GITHUB_RAW);
    expect(fetchInit()).toMatchObject({ mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
    expect(root.querySelector('.doc-name')!.textContent).toBe('duplex.ifc');
  });

  it('keeps the start screen and drops ?open from the address when the confirm is cancelled', async () => {
    const { app, root } = mountApp();
    history.replaceState(null, '', `/en/?open=${encodeURIComponent(GITHUB_PAGE)}&lang=en#view`);
    const launching = app.launch(location.search);
    await until(dialog);
    button(dialog()!, '취소').click();
    await launching;
    expect(dialog()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(root.querySelector<HTMLElement>('.start-screen')!.hidden).toBe(false);
    expect(root.querySelector('.toast')).toBeNull();
    expect(location.pathname).toBe('/en/');
    expect(location.search).toBe('?lang=en');
    expect(location.hash).toBe('#view');
  });

  it('treats Esc (keydown or the modal cancel event) and the close button as cancel', async () => {
    const { app } = mountApp();
    const url = `?open=${encodeURIComponent('https://example.com/a.ifc')}`;
    for (const shut of [
      (d: HTMLDialogElement) => d.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })),
      (d: HTMLDialogElement) => d.dispatchEvent(new Event('cancel', { cancelable: true })),
      (d: HTMLDialogElement) => d.querySelector<HTMLButtonElement>('.dlg-x')!.click(),
    ]) {
      const launching = app.launch(url);
      await until(dialog);
      shut(dialog()!);
      await launching;
      expect(dialog()).toBeNull();
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses addresses outside the rules with a reason and fetches nothing', async () => {
    const cases: [string, string][] = [
      ['http://example.com/a.ifc', '다른 사이트의 파일은 https 주소만 열 수 있습니다.'],
      ['javascript:alert(1)', 'http·https 주소의 파일만 열 수 있습니다.'],
      ['data:text/plain,ISO', 'http·https 주소의 파일만 열 수 있습니다.'],
      ['https://user:pw@example.com/a.ifc', '사용자 이름이나 암호가 든 주소는 열 수 없습니다.'],
      ['http://[', '파일 주소를 읽지 못했습니다. 주소를 확인해 주세요.'],
    ];
    for (const [raw, text] of cases) {
      const { app, root } = mountApp();
      await app.launch(`?open=${encodeURIComponent(raw)}`);
      expect(dialog(), raw).toBeNull();
      expect(root.querySelector('.toast.error')?.textContent, raw).toBe(text);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('names the document after the last path segment only, without control characters (RFC 6266 §4.3)', async () => {
    // 끝 마디의 %2F를 풀면 경로(models/house.ifc)가 이름에 남았다 — 문서 이름·창 제목·워커에 넘긴 이름이 모두 마지막 마디
    const { app, root, box } = mountApp();
    const url = 'https://example.com/share/models%2Fhouse%0A.ifc';
    fetchMock.mockResolvedValue(response(url));
    void app.openUrl(url);
    await until(() => box.worker?.last('open'));
    expect(root.querySelector('.doc-name')!.textContent).toBe('house.ifc');
    expect(document.title.startsWith('house.ifc — ')).toBe(true);
    expect(box.worker!.last('open')!.name).toBe('house.ifc');
    const cases: [string, string][] = [
      ['https://example.com/a/tower.ifc', 'tower.ifc'],
      ['https://example.com/a/b%5Cc%5Ctower.ifczip', 'tower.ifczip'],
      ['https://example.com/a/..%2F..%2Fetc%2Fplan.ifc', 'plan.ifc'],
      ['https://example.com/a/%20%09line%0D%0Abreak%7F%C2%85.ifc%00%20', 'linebreak.ifc'],
      ['https://example.com/a/%ED%95%9C%EA%B8%80%20%EC%A7%91.ifc', '한글 집.ifc'],
      ['https://example.com/a/100%25%2Fbad%zz.ifc', '100%25%2Fbad%zz.ifc'],
      ['https://example.com/a/models%2F', 'model.ifc'],
      ['https://example.com/a/%0A', 'model.ifc'],
      ['https://example.com/', 'model.ifc'],
    ];
    for (const [u, name] of cases) expect(fileNameOf(u), u).toBe(name);
  });

  it('ignores an empty ?open= (blank keeps the start screen; ?sample still works)', async () => {
    const { app, root } = mountApp();
    await app.launch('?open=%20%20');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(root.querySelector('.toast')).toBeNull();
    fetchMock.mockResolvedValue(response(''));
    void app.launch('?open=&sample');
    await until(() => fetchMock.mock.calls.length);
    expect(fetchMock.mock.calls[0]![0]).toBe('http://localhost:3000/samples/opencad-sample-house.ifc');
  });
});

describe('fetch failures', () => {
  it('explains a blocked or lost cross-site fetch and offers the original address in a new window', async () => {
    const { app, root } = mountApp();
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    await expect(app.openUrl(GITHUB_PAGE)).resolves.toBe(false);
    const t = root.querySelector('.toast.error')!;
    expect(t.querySelector('.toast-text')!.textContent).toBe(FAIL_TEXT('raw.githubusercontent.com'));
    const act = t.querySelector<HTMLButtonElement>('.toast-act')!;
    expect(act.textContent).toBe('원래 주소 열기');
    act.click();
    expect(open).toHaveBeenCalledWith(GITHUB_PAGE, '_blank', 'noopener');
    expect(root.querySelector<HTMLElement>('.start-screen')!.hidden).toBe(false);
  });

  it('keeps the plain message for HTTP errors and same-site failures', async () => {
    const { app, root } = mountApp();
    fetchMock.mockResolvedValueOnce(response(GITHUB_RAW, 404));
    await expect(app.openUrl(GITHUB_PAGE)).resolves.toBe(false);
    expect(lastToast(root)!.querySelector('.toast-text')!.textContent).toBe('파일을 받지 못했습니다. 주소와 인터넷 연결을 확인해 주세요.');
    expect(lastToast(root)!.querySelector('.toast-act')).toBeNull();
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(app.openUrl('models/a.ifc')).resolves.toBe(false);
    expect(lastToast(root)!.querySelector('.toast-text')!.textContent).toBe('파일을 받지 못했습니다. 주소와 인터넷 연결을 확인해 주세요.');
  });

  it('checks the redirected final address: same-site starts stay on the site, cross-site starts may move to another https host', async () => {
    const { app, root, box } = mountApp();
    fetchMock.mockResolvedValueOnce(response('https://elsewhere.example/a.ifc'));
    await expect(app.openUrl('models/a.ifc')).resolves.toBe(false);
    expect(root.querySelector('.toast.error')!.textContent).toBe('파일 주소가 다른 곳으로 넘겨져 받지 않았습니다.');
    expect(root.querySelector<HTMLElement>('.work')!.hidden).toBe(true);
    // GitHub 릴리스 파일처럼 다른 https 파일 서버로 넘기는 곳은 받는다
    fetchMock.mockResolvedValueOnce(response('https://objects.githubusercontent.com/x/model.ifc'));
    void app.openUrl('https://github.com/o/r/releases/download/v1/model.ifc');
    await until(() => box.worker?.last('open'));
    expect(root.querySelector('.doc-name')!.textContent).toBe('model.ifc');
  });

  it('stops a download in flight on cancel without an error message', async () => {
    const { app, root } = mountApp();
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) => new Promise((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))),
    );
    const opening = app.openUrl('https://example.com/big.ifc');
    await until(() => fetchMock.mock.calls.length);
    app.cancel();
    await expect(opening).resolves.toBe(false);
    expect(fetchInit().signal!.aborted).toBe(true);
    expect(root.querySelector('.toast')).toBeNull();
  });
});

describe('「주소로 열기」 on the start screen', () => {
  it('sits next to the open buttons and tells that a URL file comes straight from its site', () => {
    const { root } = mountApp();
    const btn = button(root.querySelector('.dropzone')!, '주소로 열기');
    expect(btn.closest('.dz-more')).not.toBeNull();
    expect(root.querySelector('.facts')!.textContent).toContain('주소로 여는 파일은 그 사이트에서 바로 받습니다.');
  });

  it('takes a URL, shows the refusal reason in the dialog, and opens another site without a second confirm', async () => {
    const { root, box } = mountApp();
    button(root, '주소로 열기').click();
    const dlg = dialog()!;
    expect(dlg.querySelector('h2')!.textContent).toBe('주소로 열기');
    const input = dlg.querySelector<HTMLInputElement>('input')!;
    expect(input.type).toBe('url');
    expect(document.activeElement).toBe(input);
    expect(dlg.querySelector('.hint')!.textContent).toContain('GitHub 파일 주소도 됩니다');
    // 빈 값·http 다른 사이트는 상자 안에 까닭을 보이고 그대로 둔다
    button(dlg, '열기').click();
    expect(dlg.querySelector('.form-error')!.textContent).toBe('파일 주소를 넣어 주세요.');
    input.value = 'http://example.com/a.ifc';
    button(dlg, '열기').click();
    expect(dlg.querySelector('.form-error')!.textContent).toBe('다른 사이트의 파일은 https 주소만 열 수 있습니다.');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(dialog()).toBe(dlg);
    expect(fetchMock).not.toHaveBeenCalled();
    // https 다른 사이트: Enter로 열고, 확인 창 없이 받는다
    fetchMock.mockResolvedValue(response('https://example.com/models/a.ifc'));
    input.value = 'https://example.com/models/a.ifc';
    input.dispatchEvent(new Event('input'));
    expect(dlg.querySelector('.form-error')!.textContent).toBe('');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await until(() => box.worker?.last('open'));
    expect(dialog()).toBeNull();
    expect(fetchMock.mock.calls[0]![0]).toBe('https://example.com/models/a.ifc');
    expect(fetchInit()).toMatchObject({ mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
    expect(root.querySelector('.doc-name')!.textContent).toBe('a.ifc');
  });

  it('closes on 「취소」 without fetching', () => {
    const { root } = mountApp();
    button(root, '주소로 열기').click();
    button(dialog()!, '취소').click();
    expect(dialog()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('「링크 복사」 in the document menu', () => {
  let writeText: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  });
  afterEach(() => {
    delete (navigator as { clipboard?: unknown }).clipboard;
  });

  const menuLabels = (root: HTMLElement): string[] => {
    root.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
    const labels = [...document.querySelectorAll('.menu .menu-label')].map((el) => el.textContent ?? '');
    root.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
    return labels;
  };

  it('copies an app link (this language page + ?open=<fetched file>) for a file opened from a URL', async () => {
    const { app, root, box } = mountApp();
    history.replaceState(null, '', `/en/?open=${encodeURIComponent(GITHUB_PAGE)}&utm_source=x#v`);
    fetchMock.mockResolvedValue(response(GITHUB_RAW));
    void app.openUrl(GITHUB_PAGE);
    await until(() => box.worker?.last('open'));
    expect(menuLabels(root)).toContain('링크 복사');
    root.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
    button(document.querySelector('.menu')!, '링크 복사').click();
    await tick();
    expect(writeText).toHaveBeenCalledTimes(1);
    const link = new URL(writeText.mock.calls[0]![0] as string);
    expect(link.origin + link.pathname).toBe('http://localhost:3000/en/');
    expect([...link.searchParams]).toEqual([['open', GITHUB_RAW]]);
    expect(link.hash).toBe('');
    expect(root.querySelector('.toast')!.textContent).toBe('링크를 복사했습니다.');
  });

  it('offers it for the same-site sample (absolute address) but not for a picked or dropped file', async () => {
    const { app, root, box } = mountApp();
    fetchMock.mockResolvedValue(response(''));
    void app.openSample();
    await until(() => box.worker?.last('open'));
    expect(menuLabels(root)).toContain('링크 복사');
    app.copyLink();
    await tick();
    expect(new URL(writeText.mock.calls[0]![0] as string).searchParams.get('open')).toBe('http://localhost:3000/samples/opencad-sample-house.ifc');
    void app.openFile(new Blob(['ISO-10303-21;']), 'local.ifc');
    await tick();
    expect(menuLabels(root)).not.toContain('링크 복사');
  });
});

describe('「다시 열기」 after the file reader stops', () => {
  it('downloads a file larger than 200 MB again from its address (the downloaded bytes are not held)', async () => {
    // 7차: 주소로 받은 원본(메모리의 Blob)은 SHARE_LIMIT까지만 쥔다. 전에는 그보다 큰 파일이면 워커가 멈춘 뒤 「다시 열기」가 없었다 — 이제 그 주소에서 다시 받는다
    const { app, root, box } = mountApp();
    fetchMock.mockResolvedValue({
      ...response('http://localhost:3000/models/tower.ifc'),
      blob: async () => {
        const b = new Blob(['ISO-10303-21;']);
        Object.defineProperty(b, 'size', { value: SHARE_LIMIT + 1 });
        return b;
      },
    });
    const opening = app.openUrl('models/tower.ifc');
    await until(() => box.worker?.last('open'));
    const first = box.worker!;
    const req = first.last('open')!.req!;
    first.emit({ t: 'index', req, data: smallIndex() });
    first.emit({ t: 'geometryDone', req, products: 3, failed: 0 });
    await opening;
    first.crash('out of memory');
    await tick();
    const again = [...root.querySelectorAll<HTMLButtonElement>('.toast-act')].find((b) => b.textContent === '다시 열기');
    expect(again).toBeDefined();
    again!.click();
    await until(() => box.worker !== first && box.worker?.last('open'));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]![0]).toBe('http://localhost:3000/models/tower.ifc');
    expect(box.worker!.last('open')).toMatchObject({ t: 'open', name: 'tower.ifc' });
    expect(root.querySelector('.doc-name')!.textContent).toBe('tower.ifc');
  });
});
