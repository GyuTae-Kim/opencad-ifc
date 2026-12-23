/**
 * 일람표 고르기 → 워커 일람표 질의(ScheduleSpec)(순수, DOM 없음). 앱의 일람표 대화 상자(schedule.ts)와 IFC CSV 변환 쪽(src/convert)이 함께 써서
 * 같은 고르기면 같은 표·같은 CSV 바이트가 나오게 한다. 대화 상자 코드(DOM)는 변환 쪽 첫 화면에 끌어오지 않게 이 파일에 두지 않는다.
 */
import type { Filter, PropPath, ScheduleSpec, ShapePath } from '../contracts';
import { parsePath, summable } from './format';

/** 대상 고르기(클래스 번호 대신 쓰는 값) */
export const ALL_ELEMENTS = -1;
export const SPATIAL_STRUCTURE = -2;

/**
 * 대상 갈래(대화 상자는 이 뒤에 모형의 클래스를 잇는다). 「요소」는 공간에 담기는 것: IFC 명세는 요소를 층·실에 담는 관계(IfcRelContainedInSpatialStructure)의
 * RelatedElements를 IfcProduct로 두고 공간 구조 요소(IFC4 IfcSpatialElement · IFC2X3 IfcSpatialStructureElement)는 넣지 못하게 한다(WR31 — 공간 구조끼리는
 * IfcRelAggregates로 잇는다). 26차: 전에는 「모든 요소」가 프로젝트·대지·건물·층·실까지 세어 예제에서 상태 막대보다 많았다
 */
export const TARGET_CHOICES: readonly [number, string][] = [
  [ALL_ELEMENTS, '모든 요소'],
  [SPATIAL_STRUCTURE, '공간 구조'],
];

/** 열 고르기에 미리 둔 경로(앞 셋이 처음 고른 열). 묶기 갈래는 GROUP_CHOICES */
export const COLUMN_PRESETS: [string, PropPath][] = [
  ['Name', { attr: 'Name' }],
  ['클래스', { cls: true }],
  ['층', { storey: true }],
  ['형식', { type: true }],
  ['재질', { material: 'name' }],
  ['GlobalId', { attr: 'GlobalId' }],
  ['Tag', { attr: 'Tag' }],
  ['ObjectType', { attr: 'ObjectType' }],
  ['나눈 재질', { material: 'part' }],
];

/** 형상에서 셈한 수량 고르기(53차). 앞의 SHAPE_SUMS개는 합계 열로, 나머지는 열로 넣는다 */
export const SHAPE_CHOICES: readonly ShapePath[] = ['volume', 'surface', 'plan', 'face', 'length', 'height', 'match', 'differs', 'reason'];
const SHAPE_SUMS = 5;

/** 처음 고른 열(COLUMN_PRESETS 번호 — Name·클래스·층) */
export const DEFAULT_COLUMNS: readonly number[] = [0, 1, 2];

/** 묶기 갈래: 0 = 묶지 않음, 그 밖은 COLUMN_PRESETS 번호(클래스·층·형식·재질·나눈 재질) */
export const GROUP_CHOICES: readonly number[] = [0, 1, 2, 3, 4, 8];

/** 묶기 갈래의 이름(대화 상자·변환 쪽 같은 이름) */
export function groupLabel(group: number): string {
  return group > 0 ? COLUMN_PRESETS[group]![0] : '묶지 않음';
}

/**
 * 경로 칸의 글을 쉼표·줄바꿈으로 나눈다(빈 조각은 뺀다). 이름에 쉼표가 든 경로는 큰따옴표로 묶는다: `"Pset_X.Width, nominal"`(35차 — 전에는 넣을 길이 없었다).
 * 따옴표는 조각을 통째로 묶을 때만 특별하다(뒤가 쉼표·줄바꿈·끝). 짝이 없거나 글 속에 든 따옴표는 전처럼 이름의 글자다. 묶은 글 속의 따옴표는 CSV처럼 둘로 적는다
 */
function pathParts(text: string): string[] {
  const parts = text.match(/[^\S\n]*"(?:[^"]|"")*"[^\S\n]*(?=[,\n]|$)|[^,\n]+|[,\n]/g) ?? [];
  return parts.map((s) => s.trim()).flatMap((s) => (!s || s === ',' ? [] : /^"(?:[^"]|"")*"$/.test(s) ? [s.slice(1, -1).replaceAll('""', '"').trim()] : [s]));
}

/** 쉼표로 나눈 경로 글 → 경로들(읽지 못한 것은 bad에) */
export function parsePathList(text: string): { paths: PropPath[]; bad: string[] } {
  const paths: PropPath[] = [];
  const bad: string[] = [];
  for (const s of pathParts(text)) {
    const p = parsePath(s);
    if (p) paths.push(p);
    else bad.push(s);
  }
  return { paths, bad };
}

/** 대상(클래스 번호나 TARGET_CHOICES) → Filter */
export function scheduleFilter(cls: number): Filter {
  return cls >= 0 ? { k: 'class', cls: [cls], subtypes: true } : { k: 'tree', spatial: cls === SPATIAL_STRUCTURE };
}

/** 합계 칸에서 더할 수 없어 빼는 경로를 알리는 글(넣은 글 그대로, 없으면 null). 26차: 전에는 이름·층 같은 경로를 넣으면 알림 없이 그 열이 없었다 */
export function droppedSums(sums: string): string | null {
  const off = pathParts(sums).filter((s) => {
    const p = parsePath(s);
    return p && !summable(p);
  });
  return off.length ? `합계에서 뺀 경로: ${off.join(', ')} — 값이 수가 아니라 글이라 더할 수 없습니다` : null;
}

/** 일람표 고르기(대화 상자의 칸들) */
export interface ScheduleChoice {
  /** 대상(클래스 번호나 TARGET_CHOICES) */
  cls: number;
  /** 묶기(GROUP_CHOICES) */
  group: number;
  /** 고른 미리 둔 열(COLUMN_PRESETS 번호, 작은 것부터) */
  columns: readonly number[];
  /** 고른 형상 수량(SHAPE_CHOICES 번호) */
  shape?: readonly number[];
  /** 열 더하기 글(쉼표로 나눈 경로) */
  extra: string;
  /** 합계 글(쉼표로 나눈 「세트.속성」·재질 두께 경로) */
  sums: string;
}

/**
 * 고르기 → 열·합계 경로. 읽지 못한 경로나 빈 열이면 화면 글(사전 원문)을 돌려준다.
 * 합계는 더할 수 있는 경로(summable — 「세트.속성」·재질 두께)만 남긴다(뺀 것은 droppedSums로 알린다)
 */
export function schedulePaths(c: Omit<ScheduleChoice, 'cls'>): { groupBy: PropPath[]; columns: PropPath[]; sum: PropPath[] } | string {
  const more = parsePathList(c.extra);
  const sum = parsePathList(c.sums);
  if (more.bad.length || sum.bad.length) return `읽지 못한 경로: ${[...more.bad, ...sum.bad].join(', ')}`;
  const shapes = (sums: boolean): PropPath[] => (c.shape ?? []).flatMap((i) => (i < SHAPE_SUMS === sums ? [{ shape: SHAPE_CHOICES[i]! }] : []));
  const columns = [...c.columns.map((i) => COLUMN_PRESETS[i]![1]), ...more.paths, ...shapes(false)];
  if (!columns.length) return '열을 하나 이상 골라 주세요';
  const groupBy = c.group > 0 ? [COLUMN_PRESETS[c.group]![1]] : [];
  return { groupBy, columns, sum: [...sum.paths.filter(summable), ...shapes(true)] };
}

/** 고르기 → 워커 일람표 질의(고르기가 틀리면 화면 글) */
export function scheduleSpec(c: ScheduleChoice): ScheduleSpec | string {
  const paths = schedulePaths(c);
  if (typeof paths === 'string') return paths;
  return { filter: scheduleFilter(c.cls), ...paths };
}
