/** XML 읽기 도우미(BCF 이슈 bcf.ts · IDS 검사 idsfile.ts가 함께 쓴다) */

/** 바이트 → 글: BOM, 머리의 encoding, 없으면 UTF-8 */
function decode(b: Uint8Array): string {
  const wide = b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : '';
  const named = /encoding\s*=\s*["']([\w-]+)["']/.exec(String.fromCharCode(...b.subarray(0, 200)))?.[1];
  try {
    return new TextDecoder(wide || named || 'utf-8').decode(b);
  } catch {
    return new TextDecoder().decode(b);
  }
}

/** XML을 읽는다. 꼴이 틀리면 null */
export function parse(b: Uint8Array | null): Document | null {
  if (!b) return null;
  const doc = new DOMParser().parseFromString(decode(b), 'application/xml');
  return doc.getElementsByTagName('parsererror').length ? null : doc;
}

/** 이름(이름 공간은 보지 않는다)이 name인 바로 아래 요소들 */
export const kids = (e: Element | null | undefined, name: string): Element[] => [...(e?.children ?? [])].filter((c) => c.localName === name);
export const kid = (e: Element | null | undefined, name: string): Element | undefined => kids(e, name)[0];
export const textOf = (e: Element | null | undefined, name: string): string => kid(e, name)?.textContent?.trim() ?? '';
