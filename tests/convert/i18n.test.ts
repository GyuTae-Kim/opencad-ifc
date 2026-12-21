// @vitest-environment jsdom
/**
 * IFC CSV 변환 쪽 번역: 쪽 HTML·쪽 사이트 정보·src/convert 글이 네 언어 사전으로 한글 없이 옮겨지고, 번역층(options.page)이 영어 쪽에서
 * 화면 글·머리 정보를 이 도구 쪽의 것으로 바꾸는지 본다.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolvePages } from 'opencad-site-kit/seo/pages';
import { catalogs, languages, languageUrl, normalize, translate } from '../../site/i18n.mjs';
import metadata from '../../site/metadata.json' with { type: 'json' };
import { pages } from '../../site/pages.mjs';
import { ModelClient, type WorkerLike } from '../../src/app/client';
import { installLocalization } from '../../src/app/i18n';
import type { ToModel } from '../../src/contracts';
import { CsvMaker } from '../../src/convert/make';
import { type CsvWork, mountCsvConverter } from '../../src/convert/page';
import { csvSummary, type CsvFile } from '../../src/convert/rules';
import { openIfc } from '../../src/ifc/parse/open';
import { ModelSession } from '../../src/worker/session';
import { jsonStrings, koreanLiterals } from '../app/strings';

const root = join(import.meta.dirname, '../..');
const others = languages.filter((l) => l.code !== 'ko').map((l) => l.code);
const HANGUL = /[가-힣]/;
const pageHtml = readFileSync(join(root, 'ifc-csv-converter/index.html'), 'utf8');

/** HTML의 한글 글 마디와 번역하는 속성(스크립트·스타일 밖) */
function htmlStrings(html: string): string[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out: string[] = [];
  const walk = (n: Node): void => {
    if (n.nodeType === Node.TEXT_NODE && HANGUL.test(n.nodeValue ?? '')) out.push(normalize(n.nodeValue!));
    if (n instanceof Element) {
      if (n.matches('script, style')) return;
      for (const a of ['title', 'aria-label', 'placeholder', 'alt']) {
        const v = n.getAttribute(a);
        if (v && HANGUL.test(v)) out.push(normalize(v));
      }
    }
    for (const c of n.childNodes) walk(c);
  };
  walk(doc.body);
  for (const ns of doc.querySelectorAll('noscript')) if (HANGUL.test(ns.textContent ?? '')) out.push(normalize(ns.textContent!));
  const title = doc.querySelector('meta[name="apple-mobile-web-app-title"]')?.getAttribute('content');
  if (title) out.push(title);
  return [...new Set(out)];
}

function untranslated(strings: string[]): string[] {
  const missing: string[] = [];
  for (const s of strings) for (const code of others) if (HANGUL.test(translate(s, code))) missing.push(`${code}: ${s}`);
  return missing;
}

/** 번역하지 않는 칸(파일 글) 밖에 남은 한글 글 마디·속성 */
function leftovers(el: Element): string[] {
  const out: string[] = [];
  const walk = (n: Node): void => {
    if (n instanceof Element) {
      if (n.closest('[translate="no"], script, style, noscript')) return;
      for (const a of ['title', 'aria-label', 'placeholder']) {
        const v = n.getAttribute(a);
        if (v && HANGUL.test(v)) out.push(`@${a}: ${v}`);
      }
    } else if (n.nodeType === Node.TEXT_NODE && HANGUL.test(n.nodeValue ?? '')) out.push(n.nodeValue!.trim());
    for (const c of n.childNodes) walk(c);
  };
  walk(el);
  return out;
}

/** 모델 워커 대역: 메시지를 같은 스레드의 ModelSession에 넘긴다(답은 다음 시계 차례에) */
class SessionWorker implements WorkerLike {
  onmessage: ((ev: MessageEvent) => unknown) | null = null;
  onerror: ((ev: ErrorEvent) => unknown) | null = null;
  onmessageerror: ((ev: MessageEvent) => unknown) | null = null;
  terminated = false;
  private readonly session = new ModelSession((data) => {
    setTimeout(() => {
      if (!this.terminated) this.onmessage?.({ data } as MessageEvent);
    }, 0);
  });
  postMessage(message: unknown): void {
    void Promise.resolve().then(() => this.session.receive(message as ToModel));
  }
  terminate(): void {
    this.terminated = true;
  }
}

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
  history.replaceState(null, '', '/');
  document.head.innerHTML = '';
  document.body.innerHTML = '';
});

describe('IFC CSV converter translations', () => {
  it('translate every Korean string of the page, its site metadata and the app intro line', () => {
    const strings = [
      ...htmlStrings(pageHtml),
      ...htmlStrings(readFileSync(join(root, 'index.html'), 'utf8')),
      ...jsonStrings(JSON.parse(readFileSync(join(root, 'site/pages/ifc-csv-converter.json'), 'utf8'))),
      // 이동 경로 끝의 쪽 이름(site/pages.mjs name)
      ...pages.map((p) => p.name!),
    ];
    expect(strings.length).toBeGreaterThan(60);
    expect(untranslated(strings)).toEqual([]);
  });

  it('translate every Korean literal of src/convert (templates with document values too)', () => {
    const dir = join(root, 'src/convert');
    const literals = readdirSync(dir)
      .filter((f) => f.endsWith('.ts'))
      .flatMap((f) => koreanLiterals(readFileSync(join(dir, f), 'utf8')));
    expect(literals.length).toBeGreaterThan(20);
    // 틀 자리는 수로 채워 본다(「12줄 · 요소 34개」처럼 화면에 보이는 꼴)
    expect(untranslated(literals.map((s) => s.replace(/\{\d+\}/g, '12')))).toEqual([]);
    for (const code of others) expect(translate(csvSummary({ rows: 1234, elements: 5 }), code)).toMatch(/1,234.*5|5.*1,234/);
  });

  it('keeps the same keys and {n} slots in all four catalogs', () => {
    const keys = Object.keys(catalogs.en!).sort();
    for (const code of others) expect(Object.keys(catalogs[code]!).sort(), code).toEqual(keys);
  });

  it('builds language URLs for the tool page', () => {
    expect(new URL(languageUrl('https://gyutae-kim.github.io/opencad-ifc/ifc-csv-converter/', 'de')).pathname).toBe('/opencad-ifc/ifc-csv-converter/de/');
    expect(new URL(languageUrl('https://gyutae-kim.github.io/opencad-ifc/ifc-csv-converter/ja/', 'ko')).pathname).toBe('/opencad-ifc/ifc-csv-converter/');
  });

  it('renders the page in English with the tool page metadata and no Korean UI text', async () => {
    history.replaceState(null, '', '/ifc-csv-converter/en/');
    const doc = new DOMParser().parseFromString(pageHtml, 'text/html');
    doc.querySelectorAll('script').forEach((s) => s.remove());
    document.head.innerHTML = '<title></title><meta name="description" content=""><link rel="canonical" href="">';
    const page = resolvePages(metadata, null, pages).find((p) => p.path === 'ifc-csv-converter/')!;
    document.title = page.metadata.title;
    document.body.innerHTML = doc.body.innerHTML;
    const app = document.getElementById('app')!;
    const calls: ((r: CsvFile) => void)[] = [];
    const work: CsvWork = { make: () => new Promise((resolve) => calls.push(resolve)), cancel: () => undefined, release: () => undefined };
    mountCsvConverter(app, work);
    dispose = await installLocalization(app, undefined, { page });
    expect(document.documentElement.lang).toBe('en');
    expect(document.title).toBe(translate(page.metadata.title, 'en'));
    expect(document.title).toMatch(/^IFC to Excel converter/);
    expect(document.querySelector('meta[name="description"]')!.getAttribute('content')).toBe(translate(page.metadata.description, 'en'));
    expect(document.querySelector('link[rel="canonical"]')!.getAttribute('href')).toBe('https://gyutae-kim.github.io/opencad-ifc/ifc-csv-converter/en/');
    expect(leftovers(app)).toEqual([]);
    expect(app.querySelector('h1')!.textContent).toBe('IFC to Excel (CSV) converter');

    // 파일을 넣은 뒤의 결과 줄·상태 글도
    const input = app.querySelector<HTMLInputElement>('#cv-input')!;
    Object.defineProperty(input, 'files', { value: [new File(['ISO'], '집.ifc'), new File(['x'], 'a.txt')], configurable: true });
    input.dispatchEvent(new Event('change'));
    for (let i = 0; i < 50 && !calls.length; i++) await new Promise((r) => setTimeout(r, 0));
    calls[0]!({
      blob: new Blob(['x']),
      name: '집-schedule.csv',
      rows: 12,
      elements: 34,
      warnings: [
        { code: 'zip-multiple', text: 'ZIP 안 IFC 파일 가운데 가장 큰 것을 열었습니다', count: 2, detail: '집.ifc' },
        { code: 'skipped', text: '문법 오류로 건너뛴 문장', count: 3 },
      ],
    });
    // 끝 알림(「Converted: 1, not converted: 1 (files: 2).」)까지
    for (let i = 0; i < 50 && !/^Converted/.test(app.querySelector('#cv-status')!.textContent ?? ''); i++) await new Promise((r) => setTimeout(r, 0));
    expect(app.querySelector('#cv-status')!.textContent).toBe('Converted: 1, not converted: 1 (files: 2).');
    expect(leftovers(app)).toEqual([]);
    expect(app.querySelector('.cv-file-meta')!.textContent).toContain('12 rows');
    expect(app.querySelector('.cv-file-name')!.textContent).toBe('집.ifc');
    // 결과 줄 아래 경고도 옮기고(파일 글은 그대로)
    expect([...app.querySelectorAll('.cv-file-warns li')].map((li) => li.textContent)).toEqual([
      `${translate('경고', 'en')} ${translate('ZIP 안 IFC 파일 가운데 가장 큰 것을 열었습니다', 'en')} 2 집.ifc`,
      `${translate('경고', 'en')} ${translate('문법 오류로 건너뛴 문장', 'en')} 3`,
    ]);
    expect(app.querySelector('.cv-file-warns')!.getAttribute('aria-label')).toBe(translate('경고', 'en'));
  });

  // 16차: 결과 줄의 열기 실패 글을 그 때의 화면 언어로 옮겨 쥐어, 한국어 화면에서 실패한 줄이 영어로 바꾼 뒤에도
  // 「Couldn't open the file: IFC 파일이 아닙니다…」(워커가 준 까닭은 틀 자리 값이라 번역층이 옮기지 않음)로 남았다
  it('rewrites the open failure of a result row in the new language after switching languages (ko → en → de)', async () => {
    history.replaceState(null, '', '/ifc-csv-converter/');
    const doc = new DOMParser().parseFromString(pageHtml, 'text/html');
    doc.querySelectorAll('script').forEach((s) => s.remove());
    document.head.innerHTML = '<title></title><meta name="description" content=""><link rel="canonical" href="">';
    const page = resolvePages(metadata, null, pages).find((p) => p.path === 'ifc-csv-converter/')!;
    document.body.innerHTML = doc.body.innerHTML;
    const app = document.getElementById('app')!;
    // 진짜 변환기(모델 워커 본체를 같은 스레드에서)로 IFC가 아닌 파일을 넣는다
    const maker = new CsvMaker(new ModelClient({ createModelWorker: () => new SessionWorker() }));
    mountCsvConverter(app, maker);
    dispose = await installLocalization(app, undefined, { page });
    const input = app.querySelector<HTMLInputElement>('#cv-input')!;
    Object.defineProperty(input, 'files', { value: [new File(['hello world'], 'bad.ifc')], configurable: true });
    input.dispatchEvent(new Event('change'));
    for (let i = 0; i < 400 && !app.querySelector('.cv-file-error'); i++) await new Promise((r) => setTimeout(r, 2));
    const error = () => app.querySelector('.cv-file-error')!.textContent;
    expect(error()).toMatch(/^파일을 열지 못했습니다: IFC 파일이 아닙니다/);
    const switchTo = async (code: string) => {
      app.querySelector<HTMLButtonElement>('.language-trigger')!.click();
      document.querySelector<HTMLButtonElement>(`[data-language="${code}"]`)!.click();
      for (let i = 0; i < 200 && document.documentElement.lang !== code; i++) await new Promise((r) => setTimeout(r, 2));
      await new Promise((r) => setTimeout(r, 0));
    };
    await switchTo('en');
    expect(error()).toBe("Couldn't open the file: This is not an IFC file (the file does not start with ISO-10303-21). Open an .ifc or .ifczip file.");
    expect(leftovers(app)).toEqual([]);
    // 영어 → 독일어도 영어 글이 남지 않고 새 언어로(워커 까닭도 사전 글)
    const reason = await openIfc(new TextEncoder().encode('hello world')).then(
      () => '',
      (e: Error) => e.message,
    );
    await switchTo('de');
    expect(error()).toBe(`Die Datei konnte nicht geöffnet werden: ${translate(reason, 'de')}`);
    expect(error()).not.toMatch(HANGUL);
    expect(leftovers(app)).toEqual([]);
    maker.release();
  });
});
