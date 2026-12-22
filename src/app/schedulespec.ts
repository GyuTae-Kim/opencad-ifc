/**
 * 일람표 고르기 → 워커 일람표 질의(ScheduleSpec)(순수, DOM 없음). 앱의 일람표 대화 상자(schedule.ts)와 IFC CSV 변환 쪽(src/convert)이 함께 써서
 * 같은 고르기면 같은 표·같은 CSV 바이트가 나오게 한다. 대화 상자 코드(DOM)는 변환 쪽 첫 화면에 끌어오지 않게 이 파일에 두지 않는다.
 */
import type { Filter, ModelIndexData, PropPath, ScheduleSpec } from '../contracts';
import { parsePath, summable } from './format';

/** 열 고르기에 미리 둔 경로(앞 셋이 처음 고른 열, 1~4번이 묶기 갈래) */
export const COLUMN_PRESETS: [string, PropPath][] = [
  ['Name', { attr: 'Name' }],
  ['클래스', { cls: true }],
  ['층', { storey: true }],
  ['형식', { type: true }],
  ['재질', { material: 'name' }],
  ['GlobalId', { attr: 'GlobalId' }],
  ['Tag', { attr: 'Tag' }],
  ['ObjectType', { attr: 'ObjectType' }],
];

/** 처음 고른 열(COLUMN_PRESETS 번호 — Name·클래스·층) */
export const DEFAULT_COLUMNS: readonly number[] = [0, 1, 2];

/** 묶기 갈래: 0 = 묶지 않음, 그 밖은 COLUMN_PRESETS 번호(클래스·층·형식·재질) */
export const GROUP_CHOICES: readonly number[] = [0, 1, 2, 3, 4];

/** 묶기 갈래의 이름(대화 상자·변환 쪽 같은 이름) */
export function groupLabel(group: number): string {
  return group > 0 ? COLUMN_PRESETS[group]![0] : '묶지 않음';
}

/** 쉼표로 나눈 경로 글 → 경로들(읽지 못한 것은 bad에) */
export function parsePathList(text: string): { paths: PropPath[]; bad: string[] } {
  const paths: PropPath[] = [];
  const bad: string[] = [];
  for (const part of text.split(/[,\n]/)) {
    const s = part.trim();
    if (!s) continue;
    const p = parsePath(s);
    if (p) paths.push(p);
    else bad.push(s);
  }
  return { paths, bad };
}

/** 대상 클래스 → Filter(-1 = 모든 요소: 클래스 목록 전체) */
export function scheduleFilter(cls: number, classes: ModelIndexData['classes'], subtypes = true): Filter {
  if (cls >= 0) return { k: 'class', cls: [cls], subtypes };
  return { k: 'class', cls: classes.map((c) => c.cls), subtypes: false };
}

/** 일람표 고르기(대화 상자의 칸들) */
export interface ScheduleChoice {
  /** 대상 클래스(-1 = 모든 요소) */
  cls: number;
  /** 묶기(GROUP_CHOICES) */
  group: number;
  /** 고른 미리 둔 열(COLUMN_PRESETS 번호, 작은 것부터) */
  columns: readonly number[];
  /** 열 더하기 글(쉼표로 나눈 경로) */
  extra: string;
  /** 합계 글(쉼표로 나눈 「세트.속성」·재질 두께 경로) */
  sums: string;
}

/**
 * 고르기 → 열·합계 경로. 읽지 못한 경로나 빈 열이면 화면 글(사전 원문)을 돌려준다.
 * 합계는 더할 수 있는 경로(summable — 「세트.속성」·재질 두께)만 남긴다(대화 상자와 같다)
 */
export function schedulePaths(c: Omit<ScheduleChoice, 'cls'>): { groupBy: PropPath[]; columns: PropPath[]; sum: PropPath[] } | string {
  const more = parsePathList(c.extra);
  const sum = parsePathList(c.sums);
  if (more.bad.length || sum.bad.length) return `읽지 못한 경로: ${[...more.bad, ...sum.bad].join(', ')}`;
  const columns = [...c.columns.map((i) => COLUMN_PRESETS[i]![1]), ...more.paths];
  if (!columns.length) return '열을 하나 이상 골라 주세요';
  const groupBy = c.group > 0 ? [COLUMN_PRESETS[c.group]![1]] : [];
  return { groupBy, columns, sum: sum.paths.filter(summable) };
}

/** 고르기와 모형의 클래스 목록 → 워커 일람표 질의(고르기가 틀리면 화면 글) */
export function scheduleSpec(c: ScheduleChoice, classes: ModelIndexData['classes']): ScheduleSpec | string {
  const paths = schedulePaths(c);
  if (typeof paths === 'string') return paths;
  return { filter: scheduleFilter(c.cls, classes), ...paths };
}
