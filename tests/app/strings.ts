/**
 * 시험 도우미: 앱 소스(src/app/*.ts)의 문자열 글자 가운데 한글이 든 것을 사전 열쇠 꼴로 뽑는다.
 * 주석은 건너뛰고, 틀 글자(`…${x}…`)는 자리마다 {0}·{1}… 로 바꾼다. 번역층이 화면 글을 사전에서 찾는 꼴과 같다.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const HANGUL = /[가-힣]/;

/** 글 하나에서 한글 문자열 글자를 뽑는다 */
export function koreanLiterals(src: string): string[] {
  const out: string[] = [];
  let i = 0;
  const n = src.length;
  /** 틀 글자를 읽는다(i는 여는 ` 다음). 끝난 뒤 i는 닫는 ` 다음 */
  const template = (): void => {
    let text = '';
    let slot = 0;
    while (i < n && src[i] !== '`') {
      if (src[i] === '\\') {
        text += src[i + 1] ?? '';
        i += 2;
        continue;
      }
      if (src[i] === '$' && src[i + 1] === '{') {
        i += 2;
        text += `{${slot++}}`;
        expression();
        continue;
      }
      text += src[i++];
    }
    i++;
    if (HANGUL.test(text)) out.push(text);
  };
  /** ${ … } 안의 식(닫는 } 다음까지) — 안의 문자열·틀도 뽑는다 */
  const expression = (): void => {
    let depth = 1;
    while (i < n && depth) {
      const c = src[i]!;
      if (c === '{') depth++;
      else if (c === '}') {
        depth--;
        if (!depth) {
          i++;
          return;
        }
      } else if (c === "'" || c === '"') {
        i++;
        quoted(c);
        continue;
      } else if (c === '`') {
        i++;
        template();
        continue;
      } else if (c === '/' && (src[i + 1] === '/' || src[i + 1] === '*')) {
        note();
        continue;
      } else if (c === '/' && regexStart(i)) {
        i++;
        regex();
        continue;
      }
      i++;
    }
  };
  const quoted = (q: string): void => {
    let text = '';
    while (i < n && src[i] !== q && src[i] !== '\n') {
      if (src[i] === '\\') {
        const e = src[i + 1] ?? '';
        text += e === 'n' ? '\n' : e;
        i += 2;
        continue;
      }
      text += src[i++];
    }
    i++;
    if (HANGUL.test(text)) out.push(text);
  };
  /** 정규식 글자인지: / 앞의 마지막 글자가 연산자·여는 괄호 등이거나 return 같은 낱말이면 */
  const regexStart = (at: number): boolean => {
    let j = at - 1;
    while (j >= 0 && /\s/.test(src[j]!)) j--;
    if (j < 0) return true;
    const p = src[j]!;
    // 값 뒤의 !는 TypeScript의 단언이라 그 다음 /는 나눗셈이다(108차 — `${p[i]! / q},${p[j]! / q}`의 두 나눗셈 사이를 정규식으로 보아 그 뒤를 틀 글자로 읽었다)
    if (p === '!' && /[\w$)\]]/.test(src[j - 1] ?? '')) return false;
    if ('(,=:[!&|?{};+-*%<>~^'.includes(p)) return true;
    const word = /([A-Za-z_$]+)$/.exec(src.slice(Math.max(0, j - 10), j + 1))?.[1];
    return word === 'return' || word === 'typeof' || word === 'case';
  };
  /** 정규식 글자 건너뛰기(i는 여는 / 다음) — 글자 묶음 […] 안의 /는 끝이 아니다 */
  const regex = (): void => {
    let cls = false;
    while (i < n && src[i] !== '\n') {
      const c = src[i]!;
      if (c === '\\') i += 2;
      else {
        if (c === '[') cls = true;
        else if (c === ']') cls = false;
        else if (c === '/' && !cls) {
          i++;
          return;
        }
        i++;
      }
    }
  };
  /** 주석 건너뛰기(i는 여는 /) */
  const note = (): void => {
    const line = src[i + 1] === '/';
    const end = src.indexOf(line ? '\n' : '*/', i + 2);
    i = end < 0 ? n : end + (line ? 0 : 2);
  };
  while (i < n) {
    const c = src[i]!;
    if (c === '/' && (src[i + 1] === '/' || src[i + 1] === '*')) {
      note();
    } else if (c === '/' && regexStart(i)) {
      i++;
      regex();
    } else if (c === "'" || c === '"') {
      i++;
      quoted(c);
    } else if (c === '`') {
      i++;
      template();
    } else i++;
  }
  return out;
}

/** 앱 소스 전체의 한글 글자(겹침 없이) */
export function appLiterals(dir = join(import.meta.dirname, '../../src/app')): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.ts')).sort()) {
    for (const s of koreanLiterals(readFileSync(join(dir, f), 'utf8'))) {
      const list = found.get(s) ?? [];
      list.push(f);
      found.set(s, list);
    }
  }
  return found;
}

/** 사이트 정보·앱 정보 JSON의 한글 글(값만, 재귀) */
export function jsonStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') {
    if (HANGUL.test(value)) out.push(value);
  } else if (Array.isArray(value)) for (const v of value) jsonStrings(v, out);
  else if (value && typeof value === 'object') for (const v of Object.values(value)) jsonStrings(v, out);
  return out;
}
