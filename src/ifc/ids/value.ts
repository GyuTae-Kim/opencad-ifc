/**
 * IDS의 값 조건(simpleValue·xs:restriction) 하나를 IFC 값에 대는 셈(40차). 근거: buildingSMART IDS 1.0의 Documentation — restrictions · DataTypes · units · tolerance · property.
 *
 * - 글은 대소문자까지 그대로, 논리 값은 true·1 / false·0(대소문자는 가리지 않음)과 UNKNOWN, 수는 SI로 바꿔 견준다
 * - 실수의 「같음」은 문서의 허용 오차(값의 백만분의 일 + 백만분의 일, 끝은 빼고)로, 범위(min·max)는 오차 없이
 * - 제한은 갈래끼리는 모두, 한 갈래(목록·패턴) 안에서는 하나라도 맞으면 된다
 */
import type { IdsTroubleKind, IdsValue } from '../../contracts';
import { xsdPattern } from './pattern';

/** IFC 값 하나. type은 적힌 형(IFCLABEL — 모르면 빈 글), si는 수를 SI로 바꾼 값, shown은 화면에 보일 글 */
export interface IfcValue {
  k: 'text' | 'real' | 'int' | 'logic' | 'ref';
  type: string;
  v: string | number | boolean | null;
  si: number;
  shown: string;
}

/** 셈할 수 없는 조건을 만났다(맞다고도 틀리다고도 하지 않는다) */
export class Unsure {
  constructor(
    readonly why: IdsTroubleKind,
    readonly detail: string,
  ) {}
}

/** 값 조건: test는 값 하나, ends는 범위 값(IfcPropertyBoundedValue)의 두 끝에 댄다. every면 여러 값이 모두 맞아야 한다(범위 제한) */
export interface Tester {
  test(v: IfcValue): boolean;
  ends(lower: IfcValue | null, upper: IfcValue | null): boolean;
  every: boolean;
}

const NUMBER = /^[-+]?(\d+(\.\d*)?|\.\d+)([eE][-+]?\d+)?$/;
const toNumber = (s: string): number => (NUMBER.test(s.trim()) ? Number(s) : NaN);

/** 문서의 허용 오차: 적힌 값 v와 IFC 값 x가 같은지(양 끝은 다르다) */
const near = (v: number, x: number): boolean => {
  const e = Math.abs(v) * 1e-6 + 1e-6;
  return x === v || (v - e < x && x < v + e);
};

const DATE = /^(-?\d{4,})-(\d\d)-(\d\d)$/;
const TIME = /^(\d\d):(\d\d):(\d\d(?:\.\d+)?)$/;
const DURATION = /^(-?)P(?=.)(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)D)?(?:T(?=.)(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/;
/** 달의 길이가 달라 기간의 크기를 정할 수 없을 때 대는 네 때(XML Schema Part 2 「Order relation on duration」) */
const EPOCHS: [number, number][] = [[1696, 8], [1697, 1], [1903, 2], [1903, 6]];

/** 날짜·때·기간 글 → 견줄 수들(기간은 넷이 모두 같은 쪽이어야 크기가 정해진다). 꼴이 아니면 빈 목록 */
function moments(type: string, text: string): number[] {
  if (type === 'IFCDURATION') {
    const m = DURATION.exec(text);
    if (!m) return [];
    const [y, mo, d, h, mi, s] = m.slice(2).map((x) => Number(x ?? 0)) as [number, number, number, number, number, number];
    const sign = m[1] ? -1 : 1;
    return EPOCHS.map(([Y, M]) => Date.UTC(Y + sign * y, M + sign * mo, 1) - Date.UTC(Y, M, 1) + sign * ((((d * 24 + h) * 60 + mi) * 60 + s) * 1000));
  }
  const m = /^(.*?)(Z|[-+]\d\d:\d\d)?$/.exec(text)!;
  const zone = m[2] && m[2] !== 'Z' ? Number(`${m[2][0]}1`) * (Number(m[2].slice(1, 3)) * 60 + Number(m[2].slice(4))) * 60_000 : 0;
  const [day, clock] = type === 'IFCTIME' ? ['', m[1]!] : type === 'IFCDATE' ? [m[1]!, ''] : (m[1]!.split('T') as [string, string?]);
  const d = DATE.exec(day);
  const t = TIME.exec(clock ?? '');
  if ((day && !d) || (clock && !t) || (type === 'IFCDATETIME' && !t)) return [];
  const date = d ? Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3])) : 0;
  return [date + (t ? ((Number(t[1]) * 60 + Number(t[2])) * 60 + Number(t[3])) * 1000 : 0) - zone];
}
const TIMED = /^IFC(DATE|DATETIME|TIME|DURATION)$/;

/** v가 범위 끝 bound 안쪽인지(way: 1이면 하한, -1이면 상한) */
function within(v: IfcValue, [text, inclusive]: [string, boolean], way: 1 | -1): boolean {
  let diffs: number[];
  if (v.k === 'real' || v.k === 'int') {
    const b = toNumber(text);
    if (Number.isNaN(b)) throw new Unsure('bound', text);
    diffs = [v.si - b];
  } else if (v.k === 'text' && TIMED.test(v.type)) {
    const b = moments(v.type, text);
    if (!b.length) throw new Unsure('bound', text);
    const x = moments(v.type, v.v as string);
    diffs = x.map((n, i) => n - b[i]!);
  } else return false;
  // 크기를 정할 수 없는 기간(P1M과 P30D)은 범위 안이라 하지 않는다
  return diffs.length > 0 && diffs.every((d) => (inclusive ? d * way >= 0 : d * way > 0));
}

function equal(text: string, v: IfcValue): boolean {
  switch (v.k) {
    case 'text':
      return v.v === text;
    case 'logic':
      return v.v === null ? /^unknown$/i.test(text) : (v.v ? /^(true|1)$/i : /^(false|0)$/i).test(text);
    case 'real':
      return near(toNumber(text), v.si);
    case 'int':
      return toNumber(text) === v.v;
    default:
      return false;
  }
}

/** 값 조건을 풀어 둔다. 옮길 수 없는 것이 있으면 Unsure를 던진다 */
export function tester(c: IdsValue): Tester {
  if (c.other) throw new Unsure('restriction', c.other);
  const wanted = c.one !== undefined ? [c.one] : c.enums;
  const patterns = c.patterns?.map((p): RegExp => {
    const r = xsdPattern(p);
    if (!r) throw new Unsure('pattern', p);
    return r;
  });
  for (const b of [c.min, c.max]) if (b && /^(double|integer|decimal|float)$/.test(c.base ?? '') && Number.isNaN(toNumber(b[0]))) throw new Unsure('bound', b[0]);
  const sized = c.length !== undefined || c.minLength !== undefined || c.maxLength !== undefined;
  const range = !!(c.min || c.max);
  const spelled = (v: IfcValue): string[] => {
    if (v.k === 'text') return [v.v as string];
    if (v.k === 'int') return [String(v.v)];
    if (v.k === 'logic') return v.v === null ? ['UNKNOWN'] : v.v ? ['true', '1'] : ['false', '0'];
    // 실수는 같은 값을 여러 글로 적을 수 있어(0.5·5.E-1) 글 꼴로는 견줄 수 없다
    throw new Unsure('realPattern', c.patterns!.join(' | '));
  };
  const test = (v: IfcValue): boolean => {
    if (v.k === 'ref') return false;
    if (wanted && !wanted.some((w) => equal(w, v))) return false;
    if (patterns) {
      const texts = spelled(v);
      if (!patterns.some((p) => texts.some((t) => p.test(t)))) return false;
    }
    if (c.min && !within(v, c.min, 1)) return false;
    if (c.max && !within(v, c.max, -1)) return false;
    if (sized) {
      if (v.k !== 'text') throw new Unsure('length', String(c.length ?? c.minLength ?? c.maxLength));
      const n = [...(v.v as string)].length;
      if ((c.length !== undefined && n !== c.length) || (c.minLength !== undefined && n < c.minLength) || (c.maxLength !== undefined && n > c.maxLength)) return false;
    }
    return true;
  };
  return {
    test,
    every: range,
    ends: (lower, upper) => {
      const given = [lower, upper].filter((x) => x !== null);
      if (!given.length) return false;
      if (patterns || sized) throw new Unsure(sized ? 'length' : 'realPattern', c.patterns?.join(' | ') ?? '');
      // 적힌 값이 두 끝 사이에 있는지. 한쪽 끝만 있으면 그 끝만 본다
      const inside = (text: string): boolean => (!lower || equal(text, lower) || !within(lower, [text, false], 1)) && (!upper || equal(text, upper) || !within(upper, [text, false], -1));
      const ordered = (text: string): boolean => given.every((g) => (g.k === 'text' ? TIMED.test(g.type) && moments(g.type, text).length > 0 : !Number.isNaN(toNumber(text))));
      if (wanted && !wanted.some((w) => ordered(w) && inside(w))) return false;
      // 범위 제한 안에 온전히 들어야 한다: 제한의 끝마다 IFC 쪽 끝도 있어야 한다
      return !range || ((!c.min || !!lower) && (!c.max || !!upper) && given.every((g) => (!c.min || within(g, c.min, 1)) && (!c.max || within(g, c.max, -1))));
    },
  };
}
