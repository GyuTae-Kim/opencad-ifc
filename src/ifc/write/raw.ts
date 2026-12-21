/**
 * 인자 원문(RawArg) 다루기.
 *
 * RawArg는 「바이트 글자」다: 한 글자가 원본 파일의 한 바이트(0~255, Latin-1로 옮긴 것)다. 원본 인자를 잘라 온 글은
 * 날 UTF-8·CP949 바이트를 그대로 담고, 편집이 새로 만든 글은 ASCII뿐이다(encode.ts). 그래서 쓰기는 글자 하나를 바이트 하나로
 * 되돌리기만 하면 원본 바이트가 바뀌지 않는다. 덧층을 받는 저장소(setOverlay)도 이 규칙으로 바이트를 되돌려 해석한다
 */
import type { ExpressId } from '../../contracts/ids';
import type { RawArg } from '../../contracts/edit';
import { decodeStepString, DERIVED, StepBinary, StepEnum, StepRef, StepTyped, type StepValue } from '../../kernel/part21';
import { EditError, fileValue } from './errors';

/** 바이트 범위 → 바이트 글자 */
export function bytesToRaw(b: Uint8Array, s: number, e: number): RawArg {
  let out = '';
  for (let i = s; i < e; i += 4096) out += String.fromCharCode.apply(null, Array.from(b.subarray(i, Math.min(e, i + 4096))));
  return out;
}

/** 바이트 글자 → 바이트. 0xFF를 넘는 글자는 원문이 아니므로(이스케이프를 빠뜨린 글) 거절한다 */
export function rawToBytes(raw: string): Uint8Array {
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    const c = raw.charCodeAt(i);
    if (c > 0xff) throw new EditError('raw.char', `인자 원문에 바이트가 아닌 글자가 있습니다(U+${c.toString(16).toUpperCase()})`);
    out[i] = c;
  }
  return out;
}

function isDigit(c: number): boolean {
  return c >= 0x30 && c <= 0x39;
}
function isKey(c: number): boolean {
  return (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a) || isDigit(c) || c === 0x5f || c === 0x21 || c === 0x2d;
}

class Cursor {
  i = 0;
  constructor(readonly s: string) {}
  ws(): void {
    const s = this.s;
    while (this.i < s.length) {
      const c = s.charCodeAt(this.i);
      if (c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d || c === 0x0c || c === 0x0b) this.i++;
      else if (c === 0x2f && s.charCodeAt(this.i + 1) === 0x2a) {
        const j = s.indexOf('*/', this.i + 2);
        this.i = j < 0 ? s.length : j + 2;
      } else break;
    }
  }
  fail(what: string): never {
    throw new EditError('raw.syntax', `인자 원문을 읽을 수 없습니다(${what} @${this.i}): ${fileValue(this.s.slice(0, 80))}`);
  }
}

function list(p: Cursor): StepValue[] {
  p.i++; // (
  const out: StepValue[] = [];
  p.ws();
  if (p.s.charCodeAt(p.i) === 0x29) {
    p.i++;
    return out;
  }
  for (;;) {
    out.push(value(p));
    p.ws();
    const c = p.s.charCodeAt(p.i);
    p.i++;
    if (c === 0x2c) continue;
    if (c === 0x29) return out;
    p.fail(', 또는 )');
  }
}

function value(p: Cursor): StepValue {
  p.ws();
  const s = p.s;
  const c = s.charCodeAt(p.i);
  if (c === 0x23 || c === 0x40) {
    let j = p.i + 1;
    while (j < s.length && isDigit(s.charCodeAt(j))) j++;
    if (j === p.i + 1) p.fail('#번호');
    const id = Number(s.slice(p.i + 1, j));
    p.i = j;
    return new StepRef(id);
  }
  if (c === 0x27) {
    const st = p.i + 1;
    let j = st;
    for (;;) {
      if (j >= s.length) p.fail('닫는 따옴표');
      if (s.charCodeAt(j) === 0x27) {
        if (s.charCodeAt(j + 1) === 0x27) j += 2;
        else break;
      } else j++;
    }
    p.i = j + 1;
    const bytes = rawToBytes(s.slice(st, j));
    return decodeStepString(bytes, 0, bytes.length);
  }
  if (c === 0x28) return list(p);
  if (c === 0x24) {
    p.i++;
    return null;
  }
  if (c === 0x2a) {
    p.i++;
    return DERIVED;
  }
  if (c === 0x2e) {
    const j = s.indexOf('.', p.i + 1);
    if (j < 0) p.fail('열거 값');
    const v = s.slice(p.i + 1, j).toUpperCase();
    p.i = j + 1;
    return new StepEnum(v);
  }
  if (c === 0x22) {
    const j = s.indexOf('"', p.i + 1);
    if (j < 0) p.fail('2진 값');
    const v = s.slice(p.i + 1, j);
    p.i = j + 1;
    return new StepBinary(v);
  }
  if (isDigit(c) || c === 0x2d || c === 0x2b || c === 0x2e) {
    const m = /^[+-]?\d*\.?\d*(?:[eE][+-]?\d+)?/.exec(s.slice(p.i));
    if (!m || !m[0] || !/\d/.test(m[0])) p.fail('숫자');
    p.i += m[0].length;
    return Number(m[0].endsWith('.') ? m[0] + '0' : m[0]);
  }
  if (isKey(c)) {
    const st = p.i;
    while (p.i < s.length && isKey(s.charCodeAt(p.i))) p.i++;
    const name = s.slice(st, p.i).toUpperCase();
    p.ws();
    if (s.charCodeAt(p.i) === 0x28) {
      const inner = list(p);
      // kernel StepFile과 같은 꼴: 인자가 하나면 그 값, 아니면 목록
      return new StepTyped(name, inner.length === 1 ? inner[0]! : inner);
    }
    return new StepTyped(name, null);
  }
  return p.fail('인자 값');
}

/** 인자 원문 하나 → 해석한 값(kernel StepFile과 같은 꼴) */
export function parseRaw(raw: RawArg): StepValue {
  const p = new Cursor(raw);
  const v = value(p);
  p.ws();
  if (p.i !== raw.length) p.fail('남은 글');
  return v;
}

/** 값 안의 참조 번호(목록·형식 있는 값 안까지) */
export function refsIn(v: StepValue | undefined, out: ExpressId[] = []): ExpressId[] {
  if (v instanceof StepRef) out.push(v.id);
  else if (Array.isArray(v)) for (const x of v) refsIn(x, out);
  else if (v instanceof StepTyped) refsIn(v.value, out);
  return out;
}

/** 참조나 참조 목록 → 번호들(그 밖의 값은 빈 목록) */
export function refsOf(v: StepValue | undefined): ExpressId[] {
  if (v instanceof StepRef) return [v.id];
  if (!Array.isArray(v)) return [];
  const out: ExpressId[] = [];
  for (const x of v) if (x instanceof StepRef) out.push(x.id);
  return out;
}

/** 참조 하나(아니면 0) */
export function refOf(v: StepValue | undefined): ExpressId {
  return v instanceof StepRef ? v.id : 0;
}

/** 문자열(형식 있는 문자열 포함), 아니면 null */
export function textOf(v: StepValue | undefined): string | null {
  if (typeof v === 'string') return v;
  if (v instanceof StepTyped && typeof v.value === 'string') return v.value;
  return null;
}

/** `#n` 꼴 인자의 번호(아니면 0) */
export function rawRef(raw: RawArg | undefined): ExpressId {
  const m = raw ? /^\s*#(\d+)\s*$/.exec(raw) : null;
  return m ? Number(m[1]) : 0;
}
