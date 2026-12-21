/**
 * 일람표: 조건(Filter)에 맞는 제품을 groupBy 경로로 무리 지어 열(columns)과 합계(sum)를 낸다.
 *
 * - groupBy가 없으면 제품마다 한 줄, 있으면 무리마다 한 줄(끝에 「개수」 열).
 * - 무리 줄의 columns 칸: 모두 같으면 그 값, 다르면 서로 다른 값을 3개까지 ', '로 잇고 넘으면 '…'.
 * - 합계는 모형 단위로 맞춘 숫자의 합(속성에 따로 단위가 붙은 수량도 모형 단위로 바꾼 뒤 더한다). 머리에 단위를 붙인다.
 *   모형이 그 종류 단위를 정하지 않아 속성에 붙은 단위 그대로인 값(units.scaleUnit)이 한 열에 다른 단위로 섞이면 머리 단위로 바꾼다.
 * - totals는 머리와 같은 길이: 합계 열과 개수 열만 숫자, 나머지는 null.
 * - 줄은 열 차례대로 견준다. 층 열은 층 이름 글자순이 아니라 층 목록·공간 트리와 같은 높이 차례(13차 — storeyRanks).
 */
import type { EntityStore, ExpressId, PropPath, ScheduleResult, ScheduleSpec } from '../../contracts';
import { pathHeader, pathValue, type PathValue } from './paths';
import { search } from './search';
import { spatialTree } from './spatial';
import { convertUnit, type UnitInfo } from './units';
import { naturalCompare } from './util';

/** 화면 사전 열쇠(한국어 원문) */
export const COUNT_HEADER = '개수';

type Cell = string | number | null;

function cellOf(v: PathValue | undefined): Cell {
  if (!v) return null;
  return v.num !== undefined ? v.num : v.label;
}

function mergeCells(values: Cell[]): Cell {
  const distinct: Cell[] = [];
  for (const v of values) if (v !== null && !distinct.includes(v)) distinct.push(v);
  if (!distinct.length) return null;
  if (distinct.length === 1) return distinct[0]!;
  const shown = distinct.slice(0, 3).map(String).join(', ');
  return distinct.length > 3 ? shown + ', …' : shown;
}

function compareCells(a: Cell, b: Cell): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return naturalCompare(String(a), String(b));
}

/**
 * 층 표시 글(paths.ts pathValue — 이름, 없으면 「#번호」) → 층 목록(spatialTree storeys) 차례. 층 목록은 층 바닥의 모형 z 순(11·12차 — 낮은 층부터,
 * 높이를 모르는 층은 그 뒤)이다. 이름이 같은 층(건물 여럿의 「1F」)은 한 무리로 묶이므로 앞선 층의 차례를 쓴다
 */
function storeyRanks(store: EntityStore): Map<string, number> {
  const ranks = new Map<string, number>();
  spatialTree(store).storeys.forEach((s, i) => {
    const label = s.name || `#${s.id}`;
    if (!ranks.has(label)) ranks.set(label, i);
  });
  return ranks;
}

/**
 * 층 칸 견주기: 아는 층은 층 목록 차례, 모르는 글(묶은 줄에서 여러 층을 이은 칸)은 그 뒤에 글자순, 빈칸은 맨 뒤.
 * 13차: 전에는 층 이름 글자순이라 층으로 묶은 일람표가 1F · 2F · B1 · Roof 차례였다(층 목록·트리는 B1 · 1F · 2F · Roof)
 */
function compareStorey(a: Cell, b: Cell, ranks: Map<string, number>): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  const ra = ranks.get(String(a));
  const rb = ranks.get(String(b));
  if (ra !== undefined && rb !== undefined) return ra - rb;
  if (ra !== undefined || rb !== undefined) return ra !== undefined ? -1 : 1;
  return naturalCompare(String(a), String(b));
}

export function schedule(store: EntityStore, spec: ScheduleSpec): ScheduleResult {
  const ids = search(store, spec.filter);
  const values = (paths: PropPath[], id: ExpressId) => paths.map((p) => pathValue(store, id, p));
  // 열마다 처음 만난 숫자의 단위를 머리에 붙이고, 같은 종류의 다른 단위로 적힌 값(°C 열의 단위 없는 K 값 등)은 그 단위로 바꾼다
  const units: (string | undefined)[] = new Array(spec.columns.length + spec.sum.length).fill(undefined);
  const scales: (UnitInfo | undefined)[] = new Array(units.length).fill(undefined);
  const align = (vals: (PathValue | undefined)[], offset: number): (PathValue | undefined)[] =>
    vals.map((v, i) => {
      const k = offset + i;
      if (!v?.unit) return v;
      if (units[k] === undefined) {
        units[k] = v.unit;
        scales[k] = v.scale;
        return v;
      }
      const to = scales[k];
      if (v.num === undefined || v.unit === units[k] || !v.scale || !to || v.scale.type !== to.type) return v;
      return { ...v, num: convertUnit(v.num, v.scale, to) };
    });
  const sumOf = (vals: (PathValue | undefined)[][]): (number | null)[] =>
    spec.sum.map((_, i) => {
      let s: number | null = null;
      for (const row of vals) {
        const n = row[i]?.num;
        if (n !== undefined && Number.isFinite(n)) s = (s ?? 0) + n;
      }
      return s;
    });

  const rows: Cell[][] = [];
  const grouped = spec.groupBy.length > 0;
  if (!grouped) {
    for (const id of ids) {
      const cols = align(values(spec.columns, id), 0);
      const sums = align(values(spec.sum, id), spec.columns.length);
      rows.push([...cols.map(cellOf), ...sums.map((v) => (v?.num !== undefined ? v.num : null))]);
    }
  } else {
    const groups = new Map<string, { key: Cell[]; cols: Cell[][]; sums: (PathValue | undefined)[][] }>();
    for (const id of ids) {
      const key = values(spec.groupBy, id).map((v) => (v ? v.label : null));
      const k = JSON.stringify(key);
      let g = groups.get(k);
      if (!g) groups.set(k, (g = { key, cols: [], sums: [] }));
      const cols = align(values(spec.columns, id), 0);
      const sums = align(values(spec.sum, id), spec.columns.length);
      g.cols.push(cols.map(cellOf));
      g.sums.push(sums);
    }
    for (const g of groups.values()) {
      const merged = spec.columns.map((_, i) => mergeCells(g.cols.map((r) => r[i]!)));
      rows.push([...g.key, ...merged, ...sumOf(g.sums), g.cols.length]);
    }
  }
  // 줄 칸의 경로(묶기 열 · 열 · 합계 — 개수 열은 경로 없음). 층 열이 있을 때만 층 차례를 만든다
  const cellPaths = [...spec.groupBy, ...spec.columns];
  const ranks = cellPaths.some((p) => 'storey' in p) ? storeyRanks(store) : null;
  const compareAt = cellPaths.map((p) => (ranks && 'storey' in p ? (a: Cell, b: Cell) => compareStorey(a, b, ranks) : compareCells));
  rows.sort((a, b) => {
    for (let i = 0; i < a.length; i++) {
      const c = (compareAt[i] ?? compareCells)(a[i]!, b[i]!);
      if (c) return c;
    }
    return 0;
  });

  const withUnit = (h: string, u: string | undefined) => (u ? `${h} (${u})` : h);
  const header = [
    ...spec.groupBy.map(pathHeader),
    ...spec.columns.map((p, i) => withUnit(pathHeader(p), units[i])),
    ...spec.sum.map((p, i) => withUnit(pathHeader(p), units[spec.columns.length + i])),
  ];
  if (grouped) header.push(COUNT_HEADER);

  const totals: (number | null)[] = header.map(() => null);
  const sumStart = (grouped ? spec.groupBy.length : 0) + spec.columns.length;
  for (let i = 0; i < spec.sum.length; i++) {
    let s: number | null = null;
    for (const r of rows) {
      const v = r[sumStart + i];
      if (typeof v === 'number') s = (s ?? 0) + v;
    }
    totals[sumStart + i] = s;
  }
  if (grouped) totals[header.length - 1] = ids.length;
  return { header, rows, totals };
}
