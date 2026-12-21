/**
 * 화면 글 만들기(순수, DOM 없음): 개수·길이·파일 크기, 속성 값(PropValue), 속성 경로(PropPath)의 이름과 글 → 경로 풀기.
 * 장면 좌표는 미터(contracts ModelIndexData.shift 주석)라, 길이는 모델 길이 단위로 바꿔 보인다.
 */
import type { PropPath, PropValue } from '../contracts';

/** 개수(천 단위 쉼표) */
export function fmtCount(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

/**
 * 유효 숫자 6자리 안팎으로 줄이고 끝 0을 지운 수. 정수 자리는 줄이지 않는다 — 워커가 만드는 범례·일람표 묶음 글(ifc/model/util formatNumber)과 같은 꼴.
 * 6차: 전에는 toPrecision(6)이라 속성 칸·일람표 미리 보기가 1234567을 1234570으로, 25억을 2.500e+9로 보였다(범례·CSV는 1234567)
 */
export function fmtNum(v: number): string {
  if (!Number.isFinite(v)) return String(v);
  if (v === 0) return '0';
  const dec = Math.min(12, Math.max(0, 6 - (Math.floor(Math.log10(Math.abs(v))) + 1)));
  const s = String(Number(v.toFixed(dec)));
  return s === '-0' ? '0' : s;
}

/** 수와 단위. 각도 기호(° ′ ″)는 붙여 쓴다(워커 ifc/model/util withUnit과 같은 꼴 — 6차: 전에는 속성 칸만 「30 °」, 범례·일람표는 「30°」) */
function withUnit(v: number, unit?: string): string {
  if (!unit) return fmtNum(v);
  return unit === '°' || unit === '′' || unit === '″' ? fmtNum(v) + unit : `${fmtNum(v)} ${unit}`;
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

/**
 * 파일 바이트를 읽지 못한 글(앱 열기·IFC CSV 변환 쪽이 같은 글). big: 큰 파일 기준(앱 LARGE_FILE)을 넘음.
 * 큰 파일이거나 브라우저가 바이트를 담을 메모리를 잡지 못했으면(RangeError) 메모리 까닭을 함께 알린다 — 사용자 원칙(2026-11-02): 크기로 막지 않고
 * 기기가 못 잡으면 메모리 부족으로 알린다. 6차: 전에는 늘 「파일을 읽지 못했습니다.」라 2.5 GB 파일도 옮겨지거나 지워진 파일과 같은 글이었다
 */
export function readErrorText(e: unknown, big: boolean): string {
  return big || (e as { name?: unknown } | null)?.name === 'RangeError' ? '파일을 읽지 못했습니다(브라우저 메모리가 모자랄 수 있습니다).' : '파일을 읽지 못했습니다.';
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

/** 각(라디안) → 도 글(「90°」 — 속성 칸의 각도 값과 같은 fmtNum 꼴, 기호는 붙여 씀). 7차 각도 측정 */
export function fmtAngle(rad: number): string {
  return withUnit((rad * 180) / Math.PI, '°');
}

/** 장면 넓이(m²) → 모형 길이 단위의 제곱 글(「8.1 m²」·「8100000 mm²」 — fmtNum 꼴, 정수 자리를 줄이지 않음). 7차 면적 측정 */
export function fmtArea(m2: number, unit: { name: string; toMetre: number }): string {
  const k = unit.toMetre > 0 ? unit.toMetre : 1;
  return `${fmtNum(m2 / (k * k))} ${unitSymbol(unit.name)}²`;
}

/** 속성 값 글. 단위가 있으면 붙인다 */
export function fmtValue(v: PropValue): string {
  switch (v.k) {
    case 'text':
      return v.v;
    case 'num':
      return withUnit(v.v, v.unit);
    case 'bool':
      return v.v === null ? '알 수 없음' : v.v ? '예' : '아니요';
    case 'enum':
      return v.v.join(', ');
    case 'list':
      // 목록 안의 목록(표 값의 한 줄)은 괄호로 묶는다(워커 valueLabel과 같은 꼴)
      return v.v.map((x) => (x.k === 'list' ? `(${fmtValue(x)})` : fmtValue(x))).join(', ');
    case 'range': {
      // 한쪽만 있으면 단위를 그 수에 붙인다(「10 °C ~」·「~ 30 °C」 — 전에는 「10 ~  °C」처럼 빈칸 둘 뒤에 단위만 남았다). 워커 valueLabel과 같은 꼴
      if (v.lower !== undefined && v.upper !== undefined) return `${fmtNum(v.lower)} ~ ${withUnit(v.upper, v.unit)}`;
      if (v.lower !== undefined) return `${withUnit(v.lower, v.unit)} ~`;
      return v.upper !== undefined ? `~ ${withUnit(v.upper, v.unit)}` : '';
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
