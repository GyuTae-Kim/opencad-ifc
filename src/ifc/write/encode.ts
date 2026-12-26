/**
 * Part 21 값 쓰기: 문자열 이스케이프, REAL·INTEGER 글자, 속성 값(PropInput) → 인자 원문(RawArg).
 *
 * 여기서 만드는 글은 모두 ASCII다. 원본 파일의 날 바이트(UTF-8·CP949) 사이에 그대로 끼워도 섞이지 않고,
 * 인자 원문을 「바이트 글자」(한 글자 = 한 바이트, raw.ts)로 다루는 규칙과도 맞는다.
 */
import type { PropInput, RawArg } from '../../contracts/edit';
import type { BaseType, SchemaApi, SchemaTable } from '../../contracts/schema';
import { EditError, fileValue } from './errors';

function hex(n: number, width: number): string {
  return n.toString(16).toUpperCase().padStart(width, '0');
}

/**
 * JS 문자열 → 따옴표 안쪽 Part 21 글(ISO 10303-21 7.3.3).
 * `'`→`''`, `\`→`\\`, U+0020–U+007E는 그대로, 제어 문자는 `\X\hh`, 그 밖의 BMP 글자는 잇단 묶음 하나로 `\X2\HHHH…\X0\`,
 * 보조 평면 글자(이모지 등)는 `\X4\HHHHHHHH…\X0\`. 짝 없는 대리 글자도 \X2\로 남겨 kernel decodeStepString으로 그대로 되돌아온다
 */
export function encodeStepString(s: string): string {
  let out = '';
  // 열려 있는 묶음: 0 없음, 2 = \X2\, 4 = \X4\
  let mode: 0 | 2 | 4 = 0;
  const open = (m: 2 | 4) => {
    if (mode === m) return;
    if (mode) out += '\\X0\\';
    out += m === 2 ? '\\X2\\' : '\\X4\\';
    mode = m;
  };
  const close = () => {
    if (mode) out += '\\X0\\';
    mode = 0;
  };
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0x20 && c <= 0x7e) {
      close();
      out += c === 0x27 ? "''" : c === 0x5c ? '\\\\' : s[i];
      continue;
    }
    if (c < 0x20 || c === 0x7f) {
      // 날 줄바꿈은 해석기가 버리므로(긴 글을 나눠 쓴 파일) 제어 문자는 모두 이스케이프한다
      close();
      out += '\\X\\' + hex(c, 2);
      continue;
    }
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        open(4);
        out += hex((c - 0xd800) * 0x400 + (d - 0xdc00) + 0x10000, 8);
        i++;
        continue;
      }
    }
    open(2);
    out += hex(c, 4);
  }
  close();
  return out;
}

/**
 * REAL 글자. 늘 소수점이 있고(`3`→`3.`), 지수는 `E`와 0 채움 없는 지수(`1e-7`→`1.E-7`, `1.5e21`→`1.5E21`).
 * 자릿수는 JS가 그 수로 되돌아오는 가장 짧은 글(String)을 쓴다. NaN·무한대는 Part 21로 쓸 수 없어 거절한다
 */
export function formatReal(n: number): string {
  if (!Number.isFinite(n)) throw new RangeError(`REAL로 쓸 수 없는 값입니다: ${n}`);
  if (n === 0) return '0.';
  let s = String(n);
  let exp = '';
  const e = s.indexOf('e');
  if (e >= 0) {
    const ev = Number(s.slice(e + 1));
    exp = 'E' + (ev < 0 ? '-' : '') + Math.abs(ev);
    s = s.slice(0, e);
  }
  if (s.indexOf('.') < 0) s += '.';
  return s + exp;
}

/** INTEGER 글자(안전한 정수만) */
export function formatInteger(n: number): string {
  if (!Number.isSafeInteger(n)) throw new RangeError(`INTEGER로 쓸 수 없는 값입니다: ${n}`);
  return String(n === 0 ? 0 : n);
}

/** 따옴표를 붙인 문자열 인자 */
export const strRaw = (s: string): RawArg => `'${encodeStepString(s)}'`;
/** 값이 없으면 `$` */
export const optStrRaw = (s: string | null | undefined): RawArg => (s == null ? '$' : strRaw(s));
export const refRaw = (id: number): RawArg => `#${id}`;
export const refListRaw = (ids: readonly number[]): RawArg => `(${ids.map(refRaw).join(',')})`;
export const enumRaw = (v: string): RawArg => `.${v.toUpperCase()}.`;

/**
 * 스키마 표에 정의형이 없을 때(시험·스키마 표가 비었을 때)만 쓰는 기본형 표. IfcValue에 드는 흔한 형만 둔다.
 * 이름이 …MEASURE로 끝나면 REAL로 본다(아래 예외 제외)
 */
const FALLBACK: Readonly<Record<string, BaseType>> = {
  IFCLABEL: 'STRING',
  IFCTEXT: 'STRING',
  IFCIDENTIFIER: 'STRING',
  IFCDESCRIPTIVEMEASURE: 'STRING',
  IFCURIREFERENCE: 'STRING',
  IFCDATE: 'STRING',
  IFCDATETIME: 'STRING',
  IFCTIME: 'STRING',
  IFCDURATION: 'STRING',
  IFCBOOLEAN: 'BOOLEAN',
  IFCLOGICAL: 'LOGICAL',
  IFCINTEGER: 'INTEGER',
  IFCTIMESTAMP: 'INTEGER',
  IFCPOSITIVEINTEGER: 'INTEGER',
  IFCINTEGERCOUNTRATEMEASURE: 'INTEGER',
  IFCDAYINMONTHNUMBER: 'INTEGER',
  IFCMONTHINYEARNUMBER: 'INTEGER',
  IFCYEARNUMBER: 'INTEGER',
  IFCDIMENSIONCOUNT: 'INTEGER',
  IFCCARDINALPOINTREFERENCE: 'INTEGER',
  IFCCOUNTMEASURE: 'NUMBER',
  IFCNUMERICMEASURE: 'NUMBER',
  IFCREAL: 'REAL',
  IFCPARAMETERVALUE: 'REAL',
};
/** 목록·배열인 정의형(값 하나로 쓸 수 없다) */
const AGGREGATE = new Set(['IFCCOMPLEXNUMBER', 'IFCCOMPOUNDPLANEANGLEMEASURE', 'IFCARCINDEX', 'IFCLINEINDEX', 'IFCPROPERTYSETDEFINITIONSET', 'IFCBINARY']);
/** 0보다 커야 하는 형(WHERE 규칙) */
const POSITIVE = new Set(['IFCPOSITIVELENGTHMEASURE', 'IFCPOSITIVEPLANEANGLEMEASURE', 'IFCPOSITIVERATIOMEASURE', 'IFCPOSITIVEINTEGER']);

const definedCache = new WeakMap<SchemaTable, Map<string, BaseType>>();

/** 정의형 이름 → 기본형. 스키마 표에 정의형이 있으면 그 표만 믿는다(판본에 없는 형을 거르려고) */
export function valueBaseType(type: string, schema?: SchemaApi | null): BaseType | null {
  const t = type.trim().toUpperCase();
  if (AGGREGATE.has(t)) return null;
  const table = schema?.table;
  if (table && table.defined.size) {
    let m = definedCache.get(table);
    if (!m) {
      // 표의 열쇠 대소문자가 어떻든 찾을 수 있게 대문자로 한 번 옮긴다
      m = new Map();
      for (const [k, v] of table.defined) m.set(k.toUpperCase(), v);
      definedCache.set(table, m);
    }
    return m.get(t) ?? null;
  }
  return FALLBACK[t] ?? (t.endsWith('MEASURE') ? 'REAL' : null);
}

function toNumber(v: string | number | boolean, type: string): number {
  if (typeof v === 'number') {
    if (Number.isFinite(v)) return v;
  } else if (typeof v === 'string') {
    const s = v.trim();
    if (/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(s)) return Number(s);
  }
  throw new EditError('value.number', `${type}에 넣을 수 없는 수입니다: ${fileValue(String(v))}`);
}

function toLogical(v: string | number | boolean, type: string): 'T' | 'F' | 'U' {
  if (typeof v === 'boolean') return v ? 'T' : 'F';
  if (typeof v === 'number' && (v === 0 || v === 1)) return v ? 'T' : 'F';
  if (typeof v === 'string') {
    const s = v.trim().toUpperCase();
    if (['T', 'TRUE', '.T.', '1'].includes(s)) return 'T';
    if (['F', 'FALSE', '.F.', '0'].includes(s)) return 'F';
    if (['U', 'UNKNOWN', '.U.'].includes(s)) return 'U';
  }
  throw new EditError('value.logical', `${type}에 넣을 수 없는 논리값입니다: ${fileValue(String(v))}`);
}

function checkRange(type: string, n: number): void {
  if (POSITIVE.has(type) && !(n > 0)) throw new EditError('value.range', `${type}는 0보다 커야 합니다: ${n}`);
  if (type === 'IFCNORMALISEDRATIOMEASURE' && !(n >= 0 && n <= 1)) throw new EditError('value.range', `${type}는 0~1이어야 합니다: ${n}`);
}

/**
 * 속성 값 → 형식 있는 인자 원문: `IFCLABEL('…')`·`IFCREAL(1.5)`·`IFCBOOLEAN(.T.)`·`IFCLENGTHMEASURE(2.)`·`IFCCOUNTMEASURE(3)`, 값 없음은 `$`.
 * INTEGER·REAL·NUMBER는 그 형의 기본형(스키마 정의형)을 따른다. 값이 목록이면 같은 형의 값들을 묶은 목록
 */
export function formatValue(v: PropInput, schema?: SchemaApi | null): RawArg {
  if (v.value === null || v.value === undefined) return '$';
  const t = String(v.type ?? '')
    .trim()
    .toUpperCase();
  if (!/^IFC[A-Z0-9_]+$/.test(t)) throw new EditError('value.type', `값 형식 이름이 올바르지 않습니다: ${fileValue(String(v.type))}`);
  const base = valueBaseType(t, schema);
  if (!base) throw new EditError('value.type', `이 파일 스키마에서 쓸 수 없는 값 형식입니다: ${fileValue(String(v.type))}`);
  if (Array.isArray(v.value)) return `(${v.value.map((value) => formatValue({ type: t, value }, schema)).join(',')})`;
  const value = v.value;
  let inner: string;
  switch (base) {
    case 'STRING':
      inner = strRaw(String(value));
      break;
    case 'BOOLEAN':
    case 'LOGICAL': {
      const l = toLogical(value, t);
      if (l === 'U' && base === 'BOOLEAN') throw new EditError('value.logical', `${t}에는 알 수 없음(U)을 넣을 수 없습니다`);
      inner = `.${l}.`;
      break;
    }
    case 'INTEGER': {
      const n = toNumber(value, t);
      if (!Number.isSafeInteger(n)) throw new EditError('value.integer', `${t}에는 정수만 넣을 수 있습니다: ${fileValue(String(value))}`);
      checkRange(t, n);
      inner = formatInteger(n);
      break;
    }
    case 'REAL': {
      const n = toNumber(value, t);
      checkRange(t, n);
      inner = formatReal(n);
      break;
    }
    case 'NUMBER': {
      // NUMBER는 정수 글자도 받는다(개수 IfcCountMeasure는 정수로 쓰는 쪽이 읽기 좋다)
      const n = toNumber(value, t);
      checkRange(t, n);
      inner = Number.isSafeInteger(n) ? formatInteger(n) : formatReal(n);
      break;
    }
    default:
      throw new EditError('value.type', `쓸 수 없는 값 형식입니다: ${fileValue(String(v.type))}`);
  }
  return `${t}(${inner})`;
}
