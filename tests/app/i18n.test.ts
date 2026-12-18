// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { catalogs, languages, languageUrl, normalize, translate } from '../../site/i18n.mjs';
import { appLiterals, jsonStrings } from './strings';

const root = join(import.meta.dirname, '../..');
const others = languages.filter((l) => l.code !== 'ko').map((l) => l.code);
const HANGUL = /[가-힣]/;

/** index.html(빌드가 <!-- start-guide --> 자리에 넣는 site/start-guide.html 포함)의 한글 글 마디와 번역하는 속성·메타 글 */
function htmlStrings(): string[] {
  const html = readFileSync(join(root, 'index.html'), 'utf8').replace('<!-- start-guide -->', () => readFileSync(join(root, 'site/start-guide.html'), 'utf8'));
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out: string[] = [];
  const walk = (n: Node): void => {
    if (n.nodeType === Node.TEXT_NODE && HANGUL.test(n.nodeValue ?? '')) out.push(normalize(n.nodeValue!));
    if (n instanceof Element && n.matches('script, style')) return;
    for (const c of n.childNodes) walk(c);
  };
  walk(doc.body);
  // 그림 설명(alt)도 언어 쪽마다 옮긴다
  for (const img of doc.querySelectorAll('img[alt]')) if (HANGUL.test(img.getAttribute('alt')!)) out.push(normalize(img.getAttribute('alt')!));
  // noscript 안은 글 하나로 읽힌다
  for (const ns of doc.querySelectorAll('noscript')) if (HANGUL.test(ns.textContent ?? '')) out.push(normalize(ns.textContent!));
  const title = doc.querySelector('meta[name="apple-mobile-web-app-title"]')?.getAttribute('content');
  if (title) out.push(title);
  return [...new Set(out)];
}

describe('catalogs', () => {
  it('ship the same keys in every language with the same {n} slots', () => {
    const keys = Object.keys(catalogs.en!).sort();
    expect(keys.length).toBeGreaterThan(200);
    for (const code of others) {
      expect(Object.keys(catalogs[code]!).sort(), code).toEqual(keys);
      for (const key of keys) {
        const value = catalogs[code]![key]!;
        expect(value.trim(), `${code}: ${key}`).not.toBe('');
        expect((value.match(/\{\d+\}/g) ?? []).sort(), `${code}: ${key}`).toEqual((key.match(/\{\d+\}/g) ?? []).sort());
        expect(value.split('\n').length, `${code}: ${key}`).toBe(key.split('\n').length);
        // 번역문에 한글이 남지 않는다(파일 형식·제품 이름은 영문)
        expect(HANGUL.test(value), `${code}: ${key} → ${value}`).toBe(false);
      }
    }
  });

  it('translate every Korean string literal of the app', () => {
    const missing: string[] = [];
    for (const [text, files] of appLiterals()) {
      const key = normalize(text);
      for (const code of others) if (!catalogs[code]![key]) missing.push(`${code}: ${key} (${files.join(', ')})`);
    }
    expect(missing).toEqual([]);
  });

  it('translate the site metadata, the app manifest and the static intro', () => {
    const strings = [
      ...jsonStrings(JSON.parse(readFileSync(join(root, 'site/metadata.json'), 'utf8'))),
      ...jsonStrings(JSON.parse(readFileSync(join(root, 'public/manifest.webmanifest'), 'utf8'))),
      ...htmlStrings(),
    ];
    const missing: string[] = [];
    for (const s of strings) for (const code of others) if (HANGUL.test(translate(s, code))) missing.push(`${code}: ${s}`);
    expect(missing).toEqual([]);
  });

  it('fills templates with document values verbatim', () => {
    expect(translate('요소 1,234개', 'en')).toContain('1,234');
    // 따옴표는 틀의 것(독일어 „…“), 끼운 파일 이름은 그대로
    expect(translate('"타워.ifc" 사본을 찾지 못했습니다. 파일을 다시 골라 여세요.', 'de')).toContain('„타워.ifc“');
    expect(translate('형상 3개 · 실패 1개', 'ja')).not.toMatch(HANGUL);
  });

  it('builds language URLs under /opencad-ifc/', () => {
    const url = new URL(languageUrl('https://gyutae-kim.github.io/opencad-ifc/?open=a.ifc#x', 'ja'));
    expect(url.pathname).toBe('/opencad-ifc/ja/');
    expect(url.searchParams.get('open')).toBe('a.ifc');
    expect(url.hash).toBe('#x');
  });
});
