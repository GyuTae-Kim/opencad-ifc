/**
 * 화면 글 만들기(순수, DOM 없음): 개수·길이·파일 크기, 속성 값(PropValue), 속성 경로(PropPath)의 이름과 글 → 경로 풀기.
 * 장면 좌표는 미터(contracts ModelIndexData.shift 주석)라, 길이는 모델 길이 단위로 바꿔 보인다.
 */
import type { PropPath, PropValue, ShapePath } from '../contracts';
import { SHAPE_NAMES } from '../contracts';
import { screenLanguage, uiText } from './screen';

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

/** 수 글 읽기의 결과: 읽은 값 v(받지 않으면 없음)와 화면 글 note(쉼표·마침표를 어떻게 읽었는지, 받지 않으면 그 까닭) */
export interface NumberText {
  v?: number;
  note?: string;
}

// 숫자가 이어진 데를 두 조각이 나눠 가질 수 있게 쓰지 않는다(105차): 그런 식은 잘못 붙여 넣은 긴 글에서 길이의 제곱으로 되돌아가 화면이 멈춘다
const PLAIN_NUMBER = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/i;

/**
 * 사람이 넣은 수 글 읽기(속성 고치기·섹션 박스 범위·검색의 크기 비교가 함께 쓴다). 화면이 스스로 보이는 꼴(fmtNum·String — 다섯 언어 모두 소수점은 마침표,
 * 천 단위 쉼표 없음)과 그 뒤에 붙인 단위(unit)는 늘 그 값으로 읽는다. 쉼표는 화면 언어의 수 꼴을 따른다(브라우저 Intl): 한국어·영어·일본어·중국어는 천 단위,
 * 독일어는 소수점. 쉼표가 있거나 독일어의 「1.234」처럼 달리 읽힐 수 있는 글은 어떻게 읽었는지 note로 알리고, 그 언어의 꼴이 아니면 넘겨짚지 않고 까닭을 알린다.
 * 26차: 전에는 첫 쉼표를 언어와 상관없이 소수점으로 바꿔 「1,200」이 알림 없이 1.2로 IFC에 적혔다
 */
export function readNumber(text: string, unit = ''): NumberText {
  // 전각 숫자·부호와 빼기 기호(U+2212)도 같은 글자로
  const norm = (s: string): string => s.normalize('NFKC').replace(/\u2212/g, '-').trim();
  let s = norm(text);
  const u = norm(unit);
  if (u && s.endsWith(u)) s = s.slice(0, -u.length).trim();
  const decimalComma = (1.5).toLocaleString(screenLanguage()).includes(',');
  if (PLAIN_NUMBER.test(s)) {
    const v = Number(s);
    if (!Number.isFinite(v)) return { note: '수를 넣어 주세요' };
    return decimalComma && /^[-+]?[1-9]\d{0,2}\.\d{3}$/.test(s) ? { v, note: `마침표를 소수점으로 읽음: ${v}` } : { v };
  }
  if (decimalComma) {
    if (/^[-+]?(?:\d*|[1-9]\d{0,2}(?:\.\d{3})+),\d+$/.test(s)) {
      const v = Number(s.replace(/\./g, '').replace(',', '.'));
      return { v, note: `쉼표를 소수점으로 읽음: ${v}` };
    }
    if (/^[-+]?[1-9]\d{0,2}(?:\.\d{3}){2,}$/.test(s)) {
      const v = Number(s.replace(/\./g, ''));
      return { v, note: `마침표를 천 단위로 읽음: ${v}` };
    }
  } else if (/^[-+]?[1-9]\d{0,2}(?:,\d{3})+(?:\.\d*)?$/.test(s)) {
    const v = Number(s.replace(/,/g, ''));
    return { v, note: `쉼표를 천 단위로 읽음: ${v}` };
  }
  if (!/^[-+]?[.,]*\d[\d.,]*$/.test(s)) return { note: '수를 넣어 주세요' };
  return { note: decimalComma ? '소수점은 쉼표나 마침표 하나로 넣어 주세요(예: 1200,5)' : '쉼표는 천 단위에만 쓰고 소수점은 마침표로 넣어 주세요(예: 1,200.5)' };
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

/** 길이 글의 소수 자리(단위 m 배율 k에 맞춘다: mm 1자리, cm 2자리, m 3자리 — 섹션 박스 「범위 입력」과 측정 거리 글 measure.ts fmtMeasureLength) */
export const lengthDecimals = (k: number): number => (k <= 0.001 ? 1 : k <= 0.01 ? 2 : 3);

/**
 * 장면 길이(m) → 모델 단위 글. 파일 값(층 높이)용 — 측정 값은 measure.ts fmtMeasureLength.
 * 24차: 수를 속성 칸과 같은 꼴(fmtNum)로 적는다 — 전에는 같은 층 높이가 층 목록에서만 「3000.0 mm」였다. 유효 숫자 6자리를 넘는 큰 값도
 * 단위의 소수 자리(lengthDecimals)까지는 줄이지 않는다
 */
export function fmtLength(metres: number, unit: { name: string; toMetre: number }): string {
  const k = unit.toMetre > 0 ? unit.toMetre : 1;
  const v = metres / k;
  const dec = lengthDecimals(k);
  return `${Math.abs(v) < 10 ** (6 - dec) ? fmtNum(v) : Number(v.toFixed(dec))} ${unitSymbol(unit.name)}`;
}

/** 논리 값의 화면 글(사전 열쇠). 파일 쪽 글 TRUE·FALSE·UNKNOWN(워커 valueLabel — 범례·일람표 칸)도 읽는다 */
const LOGICAL: Record<string, string> = { TRUE: '예', FALSE: '아니요', UNKNOWN: '알 수 없음' };

/** 논리 값만 담긴 범례·일람표 칸 글(「TRUE」·「TRUE, FALSE」) → 속성 칸과 같은 화면 글 조각(28차 — 전에는 같은 값이 속성 칸만 「예」) */
export function logicalWords(label: string): string[] {
  return label.split(', ').map((x) => LOGICAL[x] ?? x);
}

/** 속성 값 글. 단위가 있으면 붙인다 */
export function fmtValue(v: PropValue): string {
  switch (v.k) {
    case 'text':
      return v.v;
    case 'num':
      return withUnit(v.v, v.unit);
    case 'bool':
      return LOGICAL[v.v === null ? 'UNKNOWN' : v.v ? 'TRUE' : 'FALSE']!;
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
  if ('material' in p) return { name: '재질', thickness: '재질 두께', part: '나눈 재질' }[p.material];
  if ('shape' in p) return SHAPE_NAMES[p.shape];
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
  if ('shape' in p) return `shape:${p.shape}`;
  if ('cls' in p) return 'cls';
  if ('storey' in p) return 'storey';
  return 'type';
}

const ATTRS = new Set(['Name', 'Description', 'ObjectType', 'Tag', 'GlobalId', 'LongName', 'PredefinedType']);

/**
 * 경로 이름(사전 열쇠 — 고르기·범례·일람표 머리에 보이는 낱말)과 그 경로. 「타입」은 목록 탭 이름이라 함께 읽는다(16차 전에는 일람표 머리도 「타입」)
 */
const PATH_NAMES: [string, PropPath][] = [
  ['클래스', { cls: true }],
  ['층', { storey: true }],
  ['형식', { type: true }],
  ['타입', { type: true }],
  ['재질', { material: 'name' }],
  ['재질 두께', { material: 'thickness' }],
  ['나눈 재질', { material: 'part' }],
  ...Object.entries(SHAPE_NAMES).map(([k, ko]): [string, PropPath] => [ko, { shape: k as ShapePath }]),
];

/** 이름 견주기: 빈칸 하나로 줄이고 대소문자는 가리지 않는다(「material thickness」·「MATERIALDICKE」) */
const nameKey = (s: string): string => s.replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * 글 → 속성 경로. 「Name」 같은 속성 이름, 「Pset_WallCommon.FireRating」(세트.속성), 「Qto_WallBaseQuantities.NetVolume」(Qto_로 시작하면 수량),
 * 경로 이름 「클래스」「층」「형식」「재질」「재질 두께」 — 한국어 이름과 화면 언어로 보이는 이름(영어 「Storey」·「Material thickness」,
 * 독일어 「Geschoss」·「Materialdicke」 등) 모두. 풀 수 없으면 null.
 * 16차: 전에는 한국어 이름만 읽어, 다른 언어 화면에서는 고르기·범례에 보이는 이름을 넣어도 「읽지 못한 경로」였고 재질 두께 합계를 넣을 길이 없었다
 */
export function parsePath(text: string): PropPath | null {
  const s = text.trim();
  if (!s) return null;
  const key = nameKey(s);
  for (const [ko, p] of PATH_NAMES) if (key === ko || key === nameKey(uiText(ko))) return { ...p };
  const dot = s.indexOf('.');
  if (dot > 0 && dot < s.length - 1) {
    const set = s.slice(0, dot).trim();
    const prop = s.slice(dot + 1).trim();
    if (!set || !prop) return null;
    return /^qto_/i.test(set) ? { qto: set, q: prop } : { pset: set, prop };
  }
  return ATTRS.has(s) ? { attr: s } : null;
}

/**
 * 합계에 쓸 수 있는 경로인지: 「세트.속성」(수로 적힌 값만 더한다)과 재질 두께, 형상에서 셈한 수(53차). 25차: 전에는 이름이 Qto_로 시작하는 세트만 더해, 수량 세트 이름을 명세가
 * 정하지 않은 IFC2X3 파일(대개 「BaseQuantities」)에서는 합계 칸에 넣은 수량이 알림 없이 표에서 빠졌다
 */
export function summable(p: PropPath): boolean {
  return 'qto' in p || 'pset' in p || ('material' in p && p.material === 'thickness') || ('shape' in p && !['match', 'differs', 'reason'].includes(p.shape));
}
