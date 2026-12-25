import { createLanguageMenu } from 'opencad-site-kit/i18n/language-menu';
import { VIEW_LABELS } from 'opencad-viewer3d/viewkeys';
/**
 * 번역층: 화면 DOM의 한국어 글(글 마디와 title·aria-label·placeholder·alt)만 고른 언어로 옮긴다. STEP 뷰어 i18n.ts를 줄인 꼴.
 * 파일 글(요소 이름·속성 값·GUID — dom.ts data()의 translate="no")과 입력 칸 값은 건드리지 않는다.
 * 사전은 site/locales/*.json(한국어 원문이 열쇠). 첫 사전을 받지 못하면 한국어로 세우고 failed로 알린다.
 */
import { catalogs, currentLanguage, languages, languageUrl, metadataForLanguage, registerCatalog, sourceMessage, translate } from '../../site/i18n-core.mjs';
import { setScreenLanguage } from './screen';

const loaders: Record<string, () => Promise<{ default: Record<string, string> }>> = {
  en: () => import('../../site/locales/en.json'),
  ja: () => import('../../site/locales/ja.json'),
  'zh-CN': () => import('../../site/locales/zh-CN.json'),
  de: () => import('../../site/locales/de.json'),
};
async function loadLanguage(language: string): Promise<void> {
  if (loaders[language]) registerCatalog(language, (await loaders[language]()).default);
}

type RecordValue = { source: string; rendered: string };

/** 옮기지 않는 칸: 파일 글·입력 칸·코드·그림 */
const SKIP = '[data-static-languages], [translate="no"], [data-i18n-skip], script, style, [contenteditable]:not([contenteditable="false"]), textarea, input, code, pre, canvas, svg, font';
const ATTRS = ['title', 'aria-label', 'aria-description', 'placeholder', 'alt'];

/** 로컬 개발 서버의 앱 뿌리(/opencad-ifc/ 아래로 띄우지 않으면 /) */
const DEV_BASE = /^\/(?:2dcad-viewer|opencad-(?:dwgdxf|skp|step|nc|ifc))\//;

/**
 * 번역층을 세운다. options.page: 앱 안 도구 쪽(opencad-site-kit 「도구 쪽」 — resolvePages가 다듬은 쪽, IFC CSV 변환 ifc-csv-converter/).
 * 언어를 바꿀 때 머리 정보(설명·대표 주소·og·구조화 자료)를 앱 뿌리가 아니라 그 쪽의 것으로 쓰고, 개발 서버에서도 주소를
 * 그 쪽 언어 주소(languageUrl — 번역기가 개발 서버의 /ifc-csv-converter/en/도 안다)로 둔다
 */
export async function installLocalization(
  root: HTMLElement,
  failed?: (e: unknown, retry: () => void) => void,
  options: { page?: { metadata: { url: string } } } = {},
): Promise<() => void> {
  let language = currentLanguage(location.href);
  let want = language;
  const fail = (e: unknown, code: string): void => {
    if (code === want) failed?.(e, () => void changeLanguage(code));
  };
  try {
    await loadLanguage(language);
  } catch (e) {
    fail(e, language);
    language = 'ko';
  }
  setScreenLanguage(language);
  const originalViews = Object.entries(VIEW_LABELS);
  const canvasLabels = (): void => {
    for (const [view, label] of originalViews) VIEW_LABELS[view as keyof typeof VIEW_LABELS] = translate(label, language);
  };
  canvasLabels();
  const presentationRoot = document.body;
  const texts = new WeakMap<Node, RecordValue>();
  const attributes = new WeakMap<Element, Map<string, RecordValue>>();
  const control = createLanguageMenu(languages, language, changeLanguage);

  /**
   * 한국어(원문) 화면이고 받은 사전이 없는 동안: 옮길 글도 되찾을 원문도 없다(sourceMessage와 translate가 받은 글을 그대로 준다). 링크의 주소만 본다 — 전에는 바뀐 요소마다
   * 속성 여섯과 글 마디를 모두 훑어, 큰 목록을 다시 그릴 때마다 그 시간이 들었다. 처음 다른 언어로 바꾸는 훑기(changeLanguage)에서는 화면의 글이 모두 원문이다
   */
  let plain = language === 'ko' && !Object.keys(catalogs).length;
  function value(current: string, record?: RecordValue): RecordValue {
    const source = record && current === record.rendered ? record.source : plain ? current : sourceMessage(current);
    const rendered = translate(source, language);
    // 나뉜 글 마디·인라인 요소 둘레 빈칸을 지킨다
    return { source, rendered: rendered === source ? source : (source.match(/^\s*/)?.[0] ?? '') + rendered + (source.match(/\s*$/)?.[0] ?? '') };
  }
  function element(el: Element): void {
    const records = attributes.get(el) ?? new Map<string, RecordValue>();
    attributes.set(el, records);
    for (const name of ATTRS) {
      if (!el.hasAttribute(name)) continue;
      const record = value(el.getAttribute(name)!, records.get(name));
      records.set(name, record);
      if (el.getAttribute(name) !== record.rendered) el.setAttribute(name, record.rendered);
    }
    if (el instanceof HTMLAnchorElement && el.hasAttribute('href')) {
      const current = el.getAttribute('href')!;
      const old = records.get('href');
      const source = old && current === old.rendered ? old.source : current;
      let rendered = source;
      try {
        rendered = languageUrl(new URL(source, document.baseURI).href, language);
      } catch {
        /* 풀 수 없는 주소는 그대로 */
      }
      records.set('href', { source, rendered });
      if (el.getAttribute('href') !== rendered) el.setAttribute('href', rendered);
    }
  }
  /** inside: 부모를 이미 걸어 SKIP 밖임을 안다(줄마다 조상을 다시 오르지 않게) */
  function update(node: Node, inside?: boolean): void {
    if (!inside) for (let up = node.parentElement; up; up = up.parentElement) if (up.matches(SKIP)) return;
    if (node.nodeType === Node.TEXT_NODE) {
      if (!node.parentElement) return;
      const record = value(node.nodeValue ?? '', texts.get(node));
      texts.set(node, record);
      if (node.nodeValue !== record.rendered) node.nodeValue = record.rendered;
      return;
    }
    if (!(node instanceof Element)) return;
    if (node.matches(SKIP)) {
      // 입력 칸의 자리 글·이름은 옮긴다(값은 그대로)
      if (node.matches('input, textarea, canvas, [contenteditable]') && !node.closest('[translate="no"], [data-i18n-skip]')) element(node);
      return;
    }
    element(node);
    for (const child of [...node.childNodes]) update(child, true);
  }
  /** 원문 화면에서 바뀐 것(plain). deep이 아니면 그 요소만(속성이나 글이 바뀐 것) */
  function links(node: Node, deep = true): void {
    if (!(node instanceof Element)) return;
    if (node.localName === 'a') update(node);
    else if (deep) for (const a of node.querySelectorAll('a')) update(a);
  }
  function mountSelector(): void {
    const label = translate('언어 선택', language);
    const trigger = control.element.querySelector('button');
    const menu = document.getElementById(trigger?.getAttribute('aria-controls') ?? '');
    for (const el of [trigger, menu]) if (el && el.getAttribute('aria-label') !== label) el.setAttribute('aria-label', label);
    for (const item of menu?.querySelectorAll('button') ?? []) if (item.getAttribute('aria-label') !== item.textContent) item.setAttribute('aria-label', item.textContent ?? '');
    if (trigger && trigger.title !== label) trigger.title = label;
    // 보이는 화면의 머리 막대에 둔다: 시작 화면 ↔ 문서를 연 화면(27차 — 전에는 늘 첫 막대인 시작 화면에 있어 문서를 연 동안 보이지 않았다)
    const bars = [...root.querySelectorAll('.topbar, header')];
    const host = bars.find((bar) => !bar.closest('[hidden]')) ?? bars[0];
    if (host) {
      control.element.classList.remove('language-control-floating');
      if (control.element.parentNode !== host) host.append(control.element);
    }
    if (!control.element.isConnected) {
      control.element.classList.add('language-control-floating');
      root.append(control.element);
    }
  }
  let titleSource = sourceMessage(document.title);
  function metadata(): void {
    const data = metadataForLanguage(language, options.page?.metadata);
    document.documentElement.lang = language;
    setScreenLanguage(language);
    const originalName = metadataForLanguage('ko').siteName;
    document.title = titleSource.endsWith(originalName) ? titleSource.slice(0, -originalName.length) + translate(originalName, language) : translate(titleSource, language);
    const fields: [string, string][] = [
      ['meta[name="description"]', data.description],
      ['meta[property="og:locale"]', data.locale],
      ['meta[property="og:title"]', data.title],
      ['meta[property="og:description"]', data.description],
      ['meta[property="og:url"]', data.url],
      ['meta[property="og:site_name"]', data.siteName],
      ['meta[property="og:image:alt"]', data.image.alt],
      ['meta[name="twitter:title"]', data.title],
      ['meta[name="twitter:description"]', data.description],
      ['meta[name="twitter:image:alt"]', data.image.alt],
    ];
    for (const [query, content] of fields) document.querySelector(query)?.setAttribute('content', content);
    document.querySelector('link[rel="canonical"]')?.setAttribute('href', data.url);
  }
  async function changeLanguage(next: string): Promise<void> {
    want = next;
    try {
      await loadLanguage(next);
    } catch (e) {
      fail(e, next);
      return;
    }
    if (next !== want) return;
    const url = new URL(languageUrl(location.href, next));
    // 도구 쪽은 번역기가 개발 서버 주소(/ifc-csv-converter/en/)도 알아 languageUrl 그대로
    if (!options.page && (location.hostname === '127.0.0.1' || location.hostname === 'localhost')) {
      const base = location.pathname.match(DEV_BASE)?.[0] ?? '/';
      url.pathname = base + (next === 'ko' ? '' : next + '/');
    }
    language = next;
    control.setLanguage(language);
    try {
      history.replaceState(history.state, '', url.pathname + url.search + url.hash);
    } catch {
      /* 출처 없는 틀(다른 사이트에 넣은 화면)은 주소만 그대로 */
    }
    metadata();
    canvasLabels();
    update(presentationRoot);
    plain &&= next === 'ko';
    mountSelector();
    root.dispatchEvent(new CustomEvent('languagechange', { detail: language }));
  }
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'childList') for (const node of Array.from(record.addedNodes)) plain ? links(node) : update(node);
      else if (plain) links(record.target, false);
      else update(record.target);
    }
    mountSelector();
  });
  metadata();
  if (plain) links(presentationRoot);
  else update(presentationRoot);
  mountSelector();
  const title = document.querySelector('title');
  const titleObserver = new MutationObserver(() => {
    const current = document.title;
    if (current === translate(titleSource, language)) return;
    const originalName = metadataForLanguage('ko').siteName;
    const translatedName = translate(originalName, language);
    if (titleSource.endsWith(originalName) && current === titleSource.slice(0, -originalName.length) + translatedName) return;
    titleSource = sourceMessage(current);
    document.title = current.endsWith(originalName) ? current.slice(0, -originalName.length) + translatedName : translate(titleSource, language);
  });
  if (title) titleObserver.observe(title, { childList: true, subtree: true, characterData: true });
  observer.observe(presentationRoot, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: [...ATTRS, 'href'] });
  root.dispatchEvent(new CustomEvent('languagechange', { detail: language }));
  return () => {
    observer.disconnect();
    titleObserver.disconnect();
    control.dispose();
    setScreenLanguage('ko');
    for (const [view, label] of originalViews) VIEW_LABELS[view as keyof typeof VIEW_LABELS] = label;
  };
}
