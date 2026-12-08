/**
 * 원본 바이트를 문자열·주석을 가려 가며 훑는 작은 도우미(쓰기 전용).
 * 저장소(A)의 rawSpan·argSpans가 개체 문장을 맡고, 여기서는 머리(FILE_NAME 등)·DATA 끝·문장 경계처럼 저장소가 주지 않는 자리만 찾는다
 */

const C_QUOTE = 0x27;
const C_DQUOTE = 0x22;
const C_SLASH = 0x2f;
const C_STAR = 0x2a;
const C_LP = 0x28;
const C_RP = 0x29;
const C_COMMA = 0x2c;
const C_SEMI = 0x3b;
const C_HASH = 0x23;
const C_EQ = 0x3d;

export function isSpace(c: number | undefined): boolean {
  return c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09 || c === 0x0c || c === 0x0b;
}
function isDigit(c: number | undefined): boolean {
  return c !== undefined && c >= 0x30 && c <= 0x39;
}
export function isKeyChar(c: number | undefined): boolean {
  return c !== undefined && ((c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a) || isDigit(c) || c === 0x5f || c === 0x21 || c === 0x2d);
}

/** i = 여는 `'` → 닫는 따옴표 다음 자리 */
export function skipString(b: Uint8Array, i: number, end = b.length): number {
  i++;
  while (i < end) {
    if (b[i] === C_QUOTE) {
      if (b[i + 1] === C_QUOTE) {
        i += 2;
        continue;
      }
      return i + 1;
    }
    i++;
  }
  return end;
}

/** i = `/*` → 주석 다음 자리 */
export function skipComment(b: Uint8Array, i: number, end = b.length): number {
  let j = i + 2;
  while (j + 1 < end && !(b[j] === C_STAR && b[j + 1] === C_SLASH)) j++;
  return Math.min(end, j + 2);
}

/** 빈칸과 주석을 건너뛴다 */
export function skipSpace(b: Uint8Array, i: number, end = b.length): number {
  while (i < end) {
    const c = b[i];
    if (isSpace(c)) i++;
    else if (c === C_SLASH && b[i + 1] === C_STAR) i = skipComment(b, i, end);
    else break;
  }
  return i;
}

/** 거꾸로 빈칸과 주석을 건너뛴다(i는 배타 끝) */
function skipSpaceBack(b: Uint8Array, i: number): number {
  while (i > 0) {
    if (isSpace(b[i - 1])) i--;
    else if (b[i - 1] === C_SLASH && b[i - 2] === C_STAR) {
      let j = i - 3;
      while (j >= 0 && !(b[j] === C_SLASH && b[j + 1] === C_STAR)) j--;
      i = Math.max(0, j);
    } else break;
  }
  return i;
}

/** 문자열·주석 밖의 다음 `;` 자리(없으면 end) */
export function toSemicolon(b: Uint8Array, i: number, end = b.length): number {
  while (i < end) {
    const c = b[i];
    if (c === C_SEMI) return i;
    if (c === C_QUOTE) i = skipString(b, i, end);
    else if (c === C_SLASH && b[i + 1] === C_STAR) i = skipComment(b, i, end);
    else i++;
  }
  return end;
}

function trimEnd(b: Uint8Array, s: number, e: number): number {
  while (e > s && isSpace(b[e - 1])) e--;
  return e;
}

/** lp = `(` → 맨 바깥 인자들의 [시작, 끝) 쌍(앞뒤 빈칸 뺌). 닫는 괄호가 없으면 null */
export function topArgSpans(b: Uint8Array, lp: number, end = b.length): Uint32Array | null {
  const out: number[] = [];
  let s = skipSpace(b, lp + 1, end);
  if (b[s] === C_RP) return new Uint32Array(0);
  let depth = 0;
  let i = s;
  while (i < end) {
    const c = b[i];
    if (c === C_QUOTE) {
      i = skipString(b, i, end);
      continue;
    }
    if (c === C_DQUOTE) {
      i++;
      while (i < end && b[i] !== C_DQUOTE) i++;
      i++;
      continue;
    }
    if (c === C_SLASH && b[i + 1] === C_STAR) {
      i = skipComment(b, i, end);
      continue;
    }
    if (c === C_LP) depth++;
    else if (c === C_RP) {
      if (depth === 0) {
        out.push(s, trimEnd(b, s, i));
        return Uint32Array.from(out);
      }
      depth--;
    } else if (c === C_COMMA && depth === 0) {
      out.push(s, trimEnd(b, s, i));
      s = skipSpace(b, i + 1, end);
      i = s;
      continue;
    }
    i++;
  }
  return null;
}

/**
 * 저장소 rawSpan → 문장 전체 [`#` 자리, `;` 다음).
 * rawSpan이 `#`부터 `;` 다음까지(kernel span)든, 개체 이름부터 `;` 자리까지(kernel 색인)든 같은 답을 낸다
 */
export function stmtBounds(b: Uint8Array, span: readonly [number, number]): [number, number] {
  let s = span[0];
  if (b[s] !== C_HASH) {
    let j = s - 1;
    while (j >= 0 && (isSpace(b[j]) || b[j] === C_EQ || isDigit(b[j]))) j--;
    if (j >= 0 && b[j] === C_HASH) s = j;
  }
  if (b[s] !== C_HASH) throw new Error(`문장 시작(#)을 찾지 못했습니다 @${span[0]}`);
  let e = span[1];
  if (b[e - 1] !== C_SEMI) {
    let j = e;
    while (j < b.length && isSpace(b[j])) j++;
    if (b[j] !== C_SEMI) throw new Error(`문장 끝(;)을 찾지 못했습니다 @${span[1]}`);
    e = j + 1;
  }
  return [s, e];
}

/** 문장(`#` 자리)의 개체 이름(대문자). 복합 인스턴스면 'COMPLEX' */
export function stmtType(b: Uint8Array, s: number): string {
  let i = s + 1;
  while (isDigit(b[i])) i++;
  i = skipSpace(b, i);
  if (b[i] === C_EQ) i = skipSpace(b, i + 1);
  if (b[i] === C_LP) return 'COMPLEX';
  const k = i;
  while (isKeyChar(b[i])) i++;
  return latin1(b, k, i).toUpperCase();
}

function latin1(b: Uint8Array, s: number, e: number): string {
  let r = '';
  for (let i = s; i < e; i++) r += String.fromCharCode(b[i]!);
  return r;
}

/** HEADER 구역의 머리 개체(FILE_NAME 등) 인자 자리. 없으면 null */
export function headerArgSpans(b: Uint8Array, name: string): Uint32Array | null {
  const len = b.length;
  let i = 0;
  let inHeader = false;
  while (i < len) {
    i = skipSpace(b, i, len);
    if (i >= len) break;
    let k = i;
    while (k < len && isKeyChar(b[k])) k++;
    if (k === i) {
      i = toSemicolon(b, i, len) + 1;
      continue;
    }
    const kw = latin1(b, i, k).toUpperCase();
    if (kw === 'HEADER') inHeader = true;
    else if (kw === 'ENDSEC' || kw === 'DATA') {
      if (inHeader) return null;
    } else if (inHeader && kw === name) {
      const lp = skipSpace(b, k, len);
      return b[lp] === C_LP ? topArgSpans(b, lp, len) : null;
    }
    i = toSemicolon(b, k, len) + 1;
  }
  return null;
}

/** 끝에서 거꾸로 `kw ;`를 찾아 kw 시작 자리(없으면 -1). i는 배타 끝 */
function keywordBack(b: Uint8Array, i: number, kw: string): number {
  i = skipSpaceBack(b, i);
  if (b[i - 1] !== C_SEMI) return -1;
  i = skipSpaceBack(b, i - 1);
  const s = i - kw.length;
  if (s < 0) return -1;
  for (let k = 0; k < kw.length; k++) {
    let c = b[s + k]!;
    if (c >= 0x61 && c <= 0x7a) c -= 0x20;
    if (c !== kw.charCodeAt(k)) return -1;
  }
  if (s > 0 && isKeyChar(b[s - 1])) return -1;
  return s;
}

/**
 * 새 개체를 넣을 자리: 마지막 DATA 구역을 닫는 `ENDSEC` 키워드의 첫 바이트. 찾지 못하면 -1(잘린 파일).
 * 보통 파일은 끝에서 거꾸로 `END-ISO-10303-21;` 앞의 `ENDSEC;`로 바로 찾고, 꼬리가 다르면 앞에서부터 구역을 따라 찾는다
 */
export function dataInsertAt(b: Uint8Array): number {
  const endIso = keywordBack(b, b.length, 'END-ISO-10303-21');
  if (endIso >= 0) {
    const endsec = keywordBack(b, endIso, 'ENDSEC');
    if (endsec >= 0) return endsec;
  }
  const len = b.length;
  let i = 0;
  let inData = false;
  let last = -1;
  while (i < len) {
    i = skipSpace(b, i, len);
    if (i >= len) break;
    let k = i;
    while (k < len && isKeyChar(b[k])) k++;
    if (k > i) {
      const kw = latin1(b, i, k).toUpperCase();
      if (kw === 'DATA') inData = true;
      else if (kw === 'ENDSEC' && inData) {
        last = i;
        inData = false;
      } else if (kw === 'END-ISO-10303-21') break;
    }
    i = toSemicolon(b, Math.max(k, i), len) + 1;
  }
  return last;
}

/** 파일이 쓰는 줄바꿈(앞 64 KiB의 첫 줄바꿈으로 정한다) */
export function newlineOf(b: Uint8Array): string {
  const n = Math.min(b.length, 65536);
  for (let i = 0; i < n; i++) if (b[i] === 0x0a) return i > 0 && b[i - 1] === 0x0d ? '\r\n' : '\n';
  return '\n';
}
