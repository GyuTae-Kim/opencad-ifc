/**
 * 화면 글 만들기(순수, DOM 없음): 개수·길이·파일 크기, 속성 값(PropValue), 속성 경로(PropPath)의 이름과 글 → 경로 풀기.
 * 장면 좌표는 미터(contracts ModelIndexData.shift 주석)라, 길이는 모델 길이 단위로 바꿔 보인다.
 */
import type { PropPath, PropValue } from '../contracts';

/** 개수(천 단위 쉼표) */
export function fmtCount(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

/** 유효 숫자를 지키며 끝 0을 지운 수 */
export function fmtNum(v: number, digits = 6): string {
  if (!Number.isFinite(v)) return String(v);
  if (v !== 0 && (Math.abs(v) >= 1e9 || Math.abs(v) < 1e-6)) return v.toExponential(3);
  return String(Number(v.toPrecision(digits)));
}

/** 파일 크기(B·KB·MB·GB) */
export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v >= 100 ? 0 : 1)} ${units[i]}`;
}

/** 길이 단위 이름 → 짧은 기호(파일이 MILLI METRE·METRE 같은 이름을 줄 때) */
export function unitSymbol(name: string): string {
  const n = name.trim().toUpperCase().replace(/[\s_.-]+/g, '');
  const table: Record<string, string> = {
    MILLIMETRE: 'mm', MILLIMETER: 'mm', MM: 'mm', CENTIMETRE: 'cm', CENTIMETER: 'cm', CM: 'cm', DECIMETRE: 'dm', METRE: 'm', METER: 'm', M: 'm',
    KILOMETRE: 'km', INCH: 'in', IN: 'in', FOOT: 'ft', FT: 'ft', FEET: 'ft',
  };
  return table[n] ?? name;
}

/** 장면 길이(m) → 모델 단위 글(소수 자리는 단위에 맞춘다: mm 1자리, m 3자리) */
export function fmtLength(metres: number, unit: { name: string; toMetre: number }): string {
  const k = unit.toMetre > 0 ? unit.toMetre : 1;
  const sym = unitSymbol(unit.name);
  const v = metres / k;
  const dec = k <= 0.001 ? 1 : k <= 0.01 ? 2 : 3;
  return `${v.toFixed(dec)} ${sym}`;
}

/** 속성 값 글. 단위가 있으면 붙인다 */
export function fmtValue(v: PropValue): string {
  switch (v.k) {
    case 'text':
      return v.v;
    case 'num':
      return v.unit ? `${fmtNum(v.v)} ${v.unit}` : fmtNum(v.v);
    case 'bool':
      return v.v === null ? '알 수 없음' : v.v ? '예' : '아니요';
    case 'enum':
      return v.v.join(', ');
    case 'list':
      // 목록 안의 목록(표 값의 한 줄)은 괄호로 묶는다(워커 valueLabel과 같은 꼴)
      return v.v.map((x) => (x.k === 'list' ? `(${fmtValue(x)})` : fmtValue(x))).join(', ');
    case 'range': {
      // 한쪽만 있으면 단위를 그 수에 붙인다(「10 °C ~」·「~ 30 °C」 — 전에는 「10 ~  °C」처럼 빈칸 둘 뒤에 단위만 남았다). 워커 valueLabel과 같은 꼴
      const num = (n: number) => fmtValue(v.unit ? { k: 'num', v: n, unit: v.unit } : { k: 'num', v: n });
      if (v.lower !== undefined && v.upper !== undefined) return `${fmtNum(v.lower)} ~ ${num(v.upper)}`;
      if (v.lower !== undefined) return `${num(v.lower)} ~`;
      return v.upper !== undefined ? `~ ${num(v.upper)}` : '';
    }
    case 'ref':
      return v.label || `#${v.id}`;
    case 'none':
      return '';
  }
}

/** 값이 화면 글(예·아니요·알 수 없음)인지 — 그 칸만 번역층이 옮기게 */
export function valueIsUi(v: PropValue): boolean {
  return v.k === 'bool';
}

/** 속성 경로의 사람 이름 */
export function pathLabel(p: PropPath): string {
  if ('attr' in p) return p.attr;
  if ('pset' in p) return `${p.pset}.${p.prop}`;
  if ('qto' in p) return `${p.qto}.${p.q}`;
  if ('material' in p) return p.material === 'name' ? '재질' : '재질 두께';
  if ('cls' in p) return '클래스';
  if ('storey' in p) return '층';
  return '형식';
}

/** 경로 열쇠(같은 경로 비교·목록 값) */
export function pathKey(p: PropPath): string {
  if ('attr' in p) return `attr:${p.attr}`;
  if ('pset' in p) return `pset:${p.pset}\u0000${p.prop}`;
  if ('qto' in p) return `qto:${p.qto}\u0000${p.q}`;
  if ('material' in p) return `material:${p.material}`;
  if ('cls' in p) return 'cls';
  if ('storey' in p) return 'storey';
  return 'type';
}

const ATTRS = new Set(['Name', 'Description', 'ObjectType', 'Tag', 'GlobalId', 'LongName', 'PredefinedType']);

/**
 * 글 → 속성 경로. 「Name」 같은 속성 이름, 「Pset_WallCommon.FireRating」(세트.속성), 「Qto_WallBaseQuantities.NetVolume」(Qto_로 시작하면 수량),
 * 「클래스」「층」「형식」「재질」. 풀 수 없으면 null
 */
export function parsePath(text: string): PropPath | null {
  const s = text.trim();
  if (!s) return null;
  if (s === '클래스') return { cls: true };
  if (s === '층') return { storey: true };
  if (s === '형식') return { type: true };
  if (s === '재질') return { material: 'name' };
  if (s === '재질 두께') return { material: 'thickness' };
  const dot = s.indexOf('.');
  if (dot > 0 && dot < s.length - 1) {
    const set = s.slice(0, dot).trim();
    const prop = s.slice(dot + 1).trim();
    if (!set || !prop) return null;
    return /^qto_/i.test(set) ? { qto: set, q: prop } : { pset: set, prop };
  }
  return ATTRS.has(s) ? { attr: s } : null;
}

/** 수량 칸에 맞는 경로인지(합계에 쓸 수 있는 것 — 수량·재질 두께) */
export function summable(p: PropPath): boolean {
  return 'qto' in p || ('material' in p && p.material === 'thickness');
}
