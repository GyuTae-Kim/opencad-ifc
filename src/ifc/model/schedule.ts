/**
 * 일람표: 조건(Filter)에 맞는 제품을 groupBy 경로로 무리 지어 열(columns)과 합계(sum)를 낸다.
 *
 * - groupBy가 없으면 제품마다 한 줄, 있으면 무리마다 한 줄(끝에 「개수」 열).
 * - 무리 줄의 columns 칸: 모두 같으면 그 값, 다르면 서로 다른 값을 3개까지 ', '로 잇고 넘으면 '…'. 수는 표시 글(formatNumber)이 같으면 같은 값이다.
 *   서로 다른 값은 요소(파일) 차례로 모으되, 층 칸은 층 목록 높이 차례로 늘어놓는다(14차 — 「B1, 1F, 2F」).
 * - 합계는 모형 단위로 맞춘 숫자의 합(속성에 따로 단위가 붙은 수량도 모형 단위로 바꾼 뒤 더한다). 머리에 단위를 붙인다.
 *   모형이 그 종류 단위를 정하지 않아 속성에 붙은 단위 그대로인 값(units.scaleUnit)이 한 열에 다른 단위로 섞이면 머리 단위로 바꾼다.
 *   바꿀 수 없는 단위(다른 통화, IfcContextDependentUnit)의 값은 제 단위를 붙인 글로 적고 더하지 않는다(30차).
 * - totals는 머리와 같은 길이: 합계 열과 개수 열만 숫자, 나머지는 null. 단위가 섞여 비운 합계 열은 mixed에 번호를 둔다(31차).
 * - 「나눈 재질」 경로가 묶기나 열에 있으면(56차) 요소 하나를 재질마다 한 줄씩 편다. 형상 부피·넓은 면 넓이·재질 두께의 합계는 그 재질의 몫이다. 부피와 두께는 다 더하면 펴지 않은 표와 같고,
 *   넓이는 켜마다의 넓이라 더 크다. 재질마다 나눌 수 없는 합계(겉넓이·파일의 수량)는 열을 비우고 undivided에 번호를 둔다. 나누지 못한 요소는 낱 재질을 이은 글로 통째로 한 줄에 둔다(whole).
 * - 형상에서 셈한 수량(53차)의 합계는 전체(조립품·켜로 나눈 벽)와 그 부품이 함께 들었으면 부품의 칸을 비운다 — 같은 재료를 두 번 세지 않는다(nested).
 * - 형상 부피를 더한 묶은 표는 요소마다 든 줄 번호(members)를 함께 낸다(58차 — 줄마다의 겹친 부피). 재질마다 나뉜 요소는 재질마다 한 번씩, 그 재질의 이름과 함께 낸다(62차).
 * - 줄은 열 차례대로 견준다. 층 열은 층 이름 글자순이 아니라 층 목록·공간 트리와 같은 높이 차례(13차 — spatial.ts storeyRanks).
 */
import type { EntityStore, ExpressId, MaterialShare, PropPath, ScheduleResult, ScheduleSpec, ShapeKey } from '../../contracts';
import { pathHeader, pathValue, type PathValue, shapeValues } from './paths';
import { search } from './search';
import { compareStorey, storeyRanks, wholeOf } from './spatial';
import { convertUnit, modelUnits, type UnitInfo } from './units';
import { formatNumber, naturalCompare, withUnit as numberUnit } from './util';

/** 화면 사전 열쇠(한국어 원문) */
export const COUNT_HEADER = '개수';

type Cell = string | number | null;

/** 열 머리의 단위로 맞춘 값. foreign: 머리 단위로 바꿀 수 없는 수(label에 제 단위가 붙어 있다) */
type Aligned = PathValue & { foreign?: number };

function cellOf(v: PathValue | undefined): Cell {
  if (!v) return null;
  return v.num !== undefined ? v.num : v.label;
}

/**
 * 무리 줄의 한 칸. order를 주면 서로 다른 값을 그 차례로 늘어놓은 뒤 3개까지 보인다.
 * 14차: 층 칸은 요소(파일) 차례라 여러 층을 이은 칸이 「1F, 2F, B1」처럼 층 줄·층 목록(B1 · 1F · 2F)과 다른 차례였다.
 * 25차: 수를 배정밀도 글 그대로 이어 단위를 바꾼 값이 「3.6, 2.880000000000001」로, 끝자리 잡음만 다른 같은 값이 「3.6, 3.6000000000000005」로 보였다
 */
function mergeCells(values: Cell[], order?: (a: Cell, b: Cell) => number): Cell {
  const distinct: Cell[] = [];
  const text = (v: Cell): string => (typeof v === 'number' ? formatNumber(v) : String(v));
  const seen = new Set<string>();
  for (const v of values) {
    if (v === null || seen.has(text(v))) continue;
    seen.add(text(v));
    distinct.push(v);
  }
  if (!distinct.length) return null;
  if (distinct.length === 1) return distinct[0]!;
  if (order) distinct.sort(order);
  const shown = distinct.slice(0, 3).map(text).join(', ');
  return distinct.length > 3 ? shown + ', …' : shown;
}

function compareCells(a: Cell, b: Cell): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return naturalCompare(String(a), String(b));
}

const isPart = (p: PropPath): boolean => 'material' in p && p.material === 'part';

export function schedule(store: EntityStore, spec: ScheduleSpec): ScheduleResult {
  const ids = search(store, spec.filter);
  // 재질마다 나눈 표(56차): 여러 재질로 나뉜 요소는 재질마다 한 줄. 셈은 형상 수량과 함께 미리 해 둔 것을 읽는다
  const cut = [...spec.groupBy, ...spec.columns].some(isPart) ? shapeValues(store) : undefined;
  const words = new Set<string>();
  const uncut = new Map<string, number>();
  const shares = new Map<ExpressId, readonly MaterialShare[]>();
  if (cut)
    for (const id of ids) {
      const s = cut.split(id);
      if (s?.reason && !s.shares) uncut.set(s.reason, (uncut.get(s.reason) ?? 0) + 1);
      if (!s?.shares) continue;
      shares.set(id, s.shares);
      for (const x of s.shares) if (x.word) words.add(x.name);
    }
  const several = (id: ExpressId): boolean => (shares.get(id)?.length ?? 0) > 1;
  /** 그 재질의 몫(재질이 하나뿐인 요소도 넓이는 켜마다 더한 것이다). 몫의 뜻이 없거나 재질이 하나뿐이라 요소의 값과 같으면 null */
  const shareValue = (x: MaterialShare, p: PropPath, whole = false): PathValue | undefined | null => {
    const u = modelUnits(store);
    const of = (num: number | undefined, scale: UnitInfo): PathValue | undefined => (num === undefined ? undefined : { label: numberUnit(num, scale.symbol), num, unit: scale.symbol, scale });
    if ('shape' in p && p.shape === 'volume') return of(x.volume, u.volume);
    if ('shape' in p && p.shape === 'face') return of(x.area, u.area);
    if (!whole && 'material' in p && p.material === 'thickness') return of(x.thickness, u.length);
    return null;
  };
  const values = (paths: PropPath[], id: ExpressId, x?: MaterialShare) =>
    paths.map((p) => {
      if (x && isPart(p)) return { label: x.name };
      const own = x ? shareValue(x, p, !several(id)) : null;
      return own === null ? pathValue(store, id, p) : own;
    });
  /** 여러 재질로 나뉜 요소가 하나라도 있으면 재질마다 나눌 수 없는 합계는 열을 통째로 비운다(일부만 더한 수를 전체로 읽지 않게) */
  const undivided = ids.some(several) ? spec.sum.map((p) => shareValue({ name: '', volume: 0 }, p) === null) : [];
  // 열마다 처음 만난 숫자의 단위를 머리에 붙이고, 같은 종류의 다른 단위로 적힌 값(°C 열의 단위 없는 K 값 등)은 그 단위로 바꾼다
  const units: (string | undefined)[] = new Array(spec.columns.length + spec.sum.length).fill(undefined);
  const scales: (UnitInfo | undefined)[] = new Array(units.length).fill(undefined);
  const align = (vals: (PathValue | undefined)[], offset: number): (Aligned | undefined)[] =>
    vals.map((v, i) => {
      const k = offset + i;
      if (!v?.unit) return v;
      if (units[k] === undefined) {
        units[k] = v.unit;
        scales[k] = v.scale;
        return v;
      }
      const to = scales[k];
      if (v.num === undefined || v.unit === units[k]) return v;
      if (v.scale && to && v.scale.type === to.type) return { ...v, num: convertUnit(v.num, v.scale, to) };
      const { num, ...rest } = v;
      return { ...rest, foreign: num };
    });
  // 논리 값 열: 값이 하나라도 있고 모두 논리 값인 열(묶기 열 · 열). 미리 보기만 화면 글로 바꾸고 칸 글은 TRUE·FALSE 그대로다(28차)
  const kinds: (boolean | undefined)[] = [];
  const note = (vals: (PathValue | undefined)[], offset: number): (PathValue | undefined)[] => {
    vals.forEach((v, i) => v && (kinds[offset + i] = kinds[offset + i] !== false && !!v.logical));
    return vals;
  };
  const sumOf = (vals: (Aligned | undefined)[][]): Cell[] =>
    spec.sum.map((_, i) => {
      let s: number | null = null;
      // 머리 단위로 바꿀 수 없는 값은 단위마다 따로 더해 「1200 EUR, 900 USD」로 적는다
      const others = new Map<string, number>();
      for (const row of vals) {
        const v = row[i];
        const n = v?.num;
        if (n !== undefined && Number.isFinite(n)) s = (s ?? 0) + n;
        if (v?.foreign !== undefined && Number.isFinite(v.foreign)) others.set(v.unit!, (others.get(v.unit!) ?? 0) + v.foreign);
      }
      if (!others.size) return s;
      const parts = [...others].map(([u, x]) => numberUnit(x, u));
      if (s !== null) parts.unshift(numberUnit(s, units[spec.columns.length + i]));
      return parts.join(', ');
    });

  // 전체와 부품이 함께 든 표에서 두 번 세지 않게: 전체가 같은 값을 내면 부품의 합계 칸을 비운다
  const shaped = spec.sum.some((p) => 'shape' in p);
  const up = shaped ? wholeOf(store) : null;
  const listed = shaped ? new Set(ids) : null;
  const nested = new Set<ExpressId>();
  const sumsOf = (id: ExpressId, x?: MaterialShare): (PathValue | undefined)[] => {
    const own = values(spec.sum, id, x).map((v, i) => (undivided[i] ? undefined : v));
    if (up && listed)
      spec.sum.forEach((p, i) => {
        if (!('shape' in p) || !own[i] || !up(id).some((w) => listed.has(w) && pathValue(store, w, p))) return;
        own[i] = undefined;
        nested.add(id);
      });
    return own;
  };

  // 줄 칸의 경로(묶기 열 · 열 · 합계 — 개수 열은 경로 없음). 층 열이 있을 때만 층 차례를 만든다(줄 차례와 무리 줄의 여러 층 칸)
  const cellPaths = [...spec.groupBy, ...spec.columns];
  const ranks = cellPaths.some((p) => 'storey' in p) ? storeyRanks(store) : null;
  const byStorey = ranks ? (a: Cell, b: Cell) => compareStorey(a, b, ranks) : null;

  const rows: Cell[][] = [];
  const grouped = spec.groupBy.length > 0;
  /** 묶음마다의 줄과, 요소와 그 재질(나뉜 것만)이 든 묶음 */
  const made = new Map<object, Cell[]>();
  const home: Home[] | null = grouped && spec.sum.some((p) => 'shape' in p && p.shape === 'volume') ? [] : null;
  if (!grouped) {
    for (const id of ids) for (const x of shares.get(id) ?? [undefined]) {
      const cols = align(note(values(spec.columns, id, x), 0), 0);
      const sums = align(sumsOf(id, x), spec.columns.length);
      rows.push([...cols.map(cellOf), ...sums.map((v) => (v?.num !== undefined ? v.num : v?.foreign !== undefined ? v.label : null))]);
    }
  } else {
    const groups = new Map<string, { key: Cell[]; cols: Cell[][]; sums: (Aligned | undefined)[][]; ids: Set<ExpressId> }>();
    for (const id of ids) for (const x of shares.get(id) ?? [undefined]) {
      const key = note(values(spec.groupBy, id, x), 0).map((v) => (v ? v.label : null));
      const k = JSON.stringify(key);
      let g = groups.get(k);
      if (!g) groups.set(k, (g = { key, cols: [], sums: [], ids: new Set() }));
      const cols = align(note(values(spec.columns, id, x), spec.groupBy.length), 0);
      const sums = align(sumsOf(id, x), spec.columns.length);
      g.ids.add(id);
      g.cols.push(cols.map(cellOf));
      g.sums.push(sums);
      home?.push({ id, name: several(id) ? x!.name : undefined, group: g });
    }
    for (const g of groups.values()) {
      const merged = spec.columns.map((p, i) => mergeCells(g.cols.map((r) => r[i]!), byStorey && 'storey' in p ? byStorey : undefined));
      const row = [...g.key, ...merged, ...sumOf(g.sums), g.ids.size];
      rows.push(row);
      made.set(g, row);
    }
  }
  const compareAt = cellPaths.map((p) => (byStorey && 'storey' in p ? byStorey : compareCells));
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
  const mixed: number[] = [];
  const sumStart = (grouped ? spec.groupBy.length : 0) + spec.columns.length;
  for (let i = 0; i < spec.sum.length; i++) {
    let s: number | null = null;
    for (const r of rows) {
      const v = r[sumStart + i];
      // 단위가 섞여 더할 수 없는 열은 합계를 비운다 — 더할 수 있는 줄만의 합을 전체처럼 보이지 않게
      if (typeof v === 'string') {
        s = null;
        mixed.push(sumStart + i);
        break;
      }
      if (typeof v === 'number') s = (s ?? 0) + v;
    }
    totals[sumStart + i] = s;
  }
  if (grouped) totals[header.length - 1] = ids.length;
  const logical = kinds.flatMap((k, i) => (k ? [i] : []));
  const said = cellPaths.flatMap((p, i) => ('shape' in p && p.shape === 'reason' ? [i] : []));
  const blank = blanks(store, spec, ids, !!cut);
  return {
    header,
    rows,
    totals,
    ...(logical.length ? { logical } : {}),
    ...(mixed.length ? { mixed } : {}),
    ...(said.length ? { words: said } : {}),
    ...(blank.length ? { blank } : {}),
    ...(nested.size ? { nested: nested.size } : {}),
    ...(cut && !grouped ? { elements: ids.length } : {}),
    ...(words.size ? { terms: { cols: cellPaths.flatMap((p, i) => (isPart(p) ? [i] : [])), words: [...words] } } : {}),
    ...(undivided.includes(true) ? { undivided: undivided.flatMap((u, i) => (u ? [sumStart + i] : [])) } : {}),
    ...(home ? { members: membersOf(home, rows, made) } : {}),
    ...(uncut.size ? { whole: [...uncut].sort((a, b) => b[1] - a[1]) } : {}),
  };
}

interface Home {
  id: ExpressId;
  name: string | undefined;
  group: object;
}
/** 요소마다 든 줄 번호. 재질마다 나뉜 요소가 있으면 그 재질의 번호(0이면 나뉘지 않은 것)도 */
function membersOf(home: readonly Home[], rows: readonly Cell[][], made: ReadonlyMap<object, Cell[]>): NonNullable<ScheduleResult['members']> {
  const at = new Map(rows.map((r, i) => [r, i]));
  const names = [...new Set(home.flatMap((x) => (x.name === undefined ? [] : [x.name])))];
  const no = new Map(names.map((n, i) => [n, i + 1]));
  return {
    ids: Uint32Array.from(home, (x) => x.id),
    rows: Uint32Array.from(home, (x) => at.get(made.get(x.group)!)!),
    ...(names.length ? { of: Uint32Array.from(home, (x) => (x.name === undefined ? 0 : no.get(x.name)!)), names: ['', ...names] } : {}),
  };
}

/** 물은 형상 수량이 하나라도 빈 요소를 까닭마다 센다(많은 것부터). 요소마다 먼저 물은 값의 까닭 하나 */
function blanks(store: EntityStore, spec: ScheduleSpec, ids: ArrayLike<ExpressId>, split: boolean): [string, number][] {
  const of = shapeValues(store);
  // 재질마다 나눈 표는 부피가 정해져야 나눈다
  const keys = [...(split ? [{ shape: 'volume' } as PropPath] : []), ...spec.columns, ...spec.sum, ...spec.groupBy].flatMap((p) => ('shape' in p && !['match', 'differs', 'reason'].includes(p.shape) ? [p.shape as ShapeKey] : []));
  const count = new Map<string, number>();
  if (of && keys.length)
    for (let i = 0; i < ids.length; i++) {
      // 재질은 하나인데 켜마다의 넓이를 셈하지 못한 요소는 넓이만 비었다
      const part = split ? of.split(ids[i]!) : undefined;
      const why = keys.map((k) => of.why(ids[i]!, k) ?? (k === 'face' && part?.shares ? part.reason : undefined)).find((w) => w);
      if (why) count.set(why, (count.get(why) ?? 0) + 1);
    }
  return [...count].sort((a, b) => b[1] - a[1]);
}
