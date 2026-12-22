/**
 * 두 판의 모델 견주기(39차) — 순수 셈(DOM 없음): GlobalId로 짝을 맞추고, 짝마다 무엇이 바뀌었는지 가른다. 화면은 compareview.ts, 요소마다의 자료는 모델 워커(src/ifc/compare.ts).
 *
 * 바뀐 것으로 세지 않는 것(README에 같은 기준을 적는다):
 * - 수: 상대 차이 1e-7 안(float32로 옮겨 적은 끝자리), 또는 한쪽이 다른 쪽을 반올림한 값(소수점 아래가 있고 유효 숫자가 4자리 이상일 때). 정수끼리는 꼭 같아야 한다.
 *   단위가 다르면 SI로 바꾼 값이 상대 1e-7 안
 * - 자리: 이동 0.1 mm · 축의 방향 1e-6 안
 * - 형상: 정의가 같거나, 정의가 달라도 만든 꼭짓점이 0.1 mm 안에서 모두 맞고 넓이·부피가 같으면 같은 형상
 */
import type { DigestValue, ElementDigest, ExpressId, Query, ShapeSample, ShapeSamples } from '../contracts';
import { toCsv } from './csv';

export type Change = 'name' | 'type' | 'storey' | 'values' | 'quantity' | 'place' | 'shape';

/** 갈래와 화면 이름(목록 거르기·CSV의 차례) */
export const CHANGES: [Change, string][] = [
  ['name', '이름'],
  ['type', '형식'],
  ['storey', '층'],
  ['values', '속성'],
  ['quantity', '수량'],
  ['place', '자리'],
  ['shape', '형상'],
];

/** 바뀐 것 하나. word는 화면 낱말(사전 열쇠), name은 파일 글(「세트.속성」). before가 null이면 앞뒤가 아니라 달라진 만큼(after)이다 */
export interface Diff {
  kind: Change;
  word?: string;
  name?: string;
  before: string | null;
  after: string;
}

export interface Row {
  state: 'added' | 'removed' | 'changed';
  /** 지금 모형의 번호(빠진 것은 0) */
  id: ExpressId;
  guid: string;
  cls: string;
  name: string;
  storey: string;
  diffs: Diff[];
}

export interface Comparison {
  /** 더해진 것·바뀐 것(지금 모형의 차례), 빠진 것(앞 판의 차례) */
  rows: Row[];
  /** 짝을 맞춰 견준 수와 그 가운데 그대로인 수 */
  matched: number;
  same: number;
  /** GlobalId가 겹치거나 비어 짝을 맞추지 못한 요소 수 */
  unpaired: { now: number; old: number };
  /** 짝이 너무 적다(번호를 새로 매겨 내보냈거나 다른 모형) */
  strangers: boolean;
}

/** 견줄 한쪽 */
export interface Side {
  ids: ArrayLike<ExpressId>;
  guids: readonly string[];
  query<T>(q: Query): Promise<T>;
}

/** 한 번에 묻는 요소 수(사이사이 화면과 다른 질의가 끼어든다)와, 한 번에 형상을 만드는 수 */
const CHUNK = 400;
const SHAPES = 20;
/** 짝이 작은 쪽 요소 수의 이만큼도 안 되면 알린다 */
const FEW = 0.1;
/** 같은 자리로 보는 거리(m)와 축 방향의 차이 */
const NEAR = 1e-4;
const TURN = 1e-6;

/** 견준다. stopped()가 참이 되면 null */
export async function compareModels(now: Side, old: Side, length: (metres: number) => string, progress: (f: number) => void, stopped: () => boolean): Promise<Comparison | null> {
  const [a, b] = [unique(now.guids), unique(old.guids)];
  const pairs: [number, number][] = [];
  const added: number[] = [];
  const removed: number[] = [];
  now.guids.forEach((g, i) => {
    const j = b.at.get(g);
    if (!a.at.has(g)) return;
    if (j !== undefined) pairs.push([i, j]);
    else if (!b.twice.has(g)) added.push(i);
  });
  old.guids.forEach((g, i) => b.at.has(g) && !a.at.has(g) && !a.twice.has(g) && removed.push(i));

  const total = pairs.length + added.length + removed.length || 1;
  let done = 0;
  const step = async <T>(list: readonly T[], work: (part: readonly T[]) => Promise<void>): Promise<void> => {
    for (let i = 0; i < list.length && !stopped(); i += CHUNK) {
      const part = list.slice(i, i + CHUNK);
      await work(part);
      progress((done += part.length) / total);
    }
  };
  const digests = (s: Side, at: readonly number[]): Promise<ElementDigest[]> => s.query({ q: 'digest', ids: Uint32Array.from(at, (i) => s.ids[i]!) });
  const row = (state: Row['state'], s: Side, i: number, d: ElementDigest, diffs: Diff[] = []): Row => ({
    state,
    id: state === 'removed' ? 0 : s.ids[i]!,
    guid: s.guids[i]!,
    cls: d.cls,
    name: d.name,
    storey: d.storey?.[1] ?? '',
    diffs,
  });

  const changed: [at: number, Row][] = [];
  await step(pairs, async (part) => {
    const [x, y] = await Promise.all([digests(now, part.map((p) => p[0])), digests(old, part.map((p) => p[1]))]);
    const diffs = part.map((_, k) => diffValues(y[k]!, x[k]!));
    /** 형상을 만들어 봐야 하는 짝 */
    const look: number[] = [];
    part.forEach((_, k) => {
      const [p, q] = [y[k]!, x[k]!];
      if (p.shape === q.shape && p.shape !== '?') diffs[k]!.push(...moved(p.at, q.at, length));
      else if (p.shape && q.shape) look.push(k);
      else diffs[k]!.push(...moved(p.at, q.at, length), { kind: 'shape', word: q.shape ? '형상이 생김' : '형상이 없어짐', before: null, after: '' });
    });
    for (let i = 0; i < look.length && !stopped(); i += SHAPES) {
      const few = look.slice(i, i + SHAPES);
      const ask = (s: Side, side: 0 | 1): Promise<ShapeSamples> => s.query({ q: 'shapes', ids: Uint32Array.from(few, (k) => s.ids[part[k]![side]]!) });
      const [m, n] = await Promise.all([ask(now, 0), ask(old, 1)]);
      few.forEach((k, j) => diffs[k]!.push(...diffShapes(cut(n, j), cut(m, j), y[k]!.at, x[k]!.at, length)));
      progress((done + (part.length * i) / look.length) / total);
    }
    part.forEach(([i], k) => diffs[k]!.length && changed.push([i, row('changed', now, i, x[k]!, diffs[k]!)]));
  });
  await step(added, async (part) => {
    const d = await digests(now, part);
    part.forEach((i, k) => changed.push([i, row('added', now, i, d[k]!)]));
  });
  const gone: Row[] = [];
  await step(removed, async (part) => {
    const d = await digests(old, part);
    part.forEach((i, k) => gone.push(row('removed', old, i, d[k]!)));
  });
  if (stopped()) return null;
  // 지문의 기억을 버린다
  await now.query({ q: 'digest', ids: new Uint32Array(0) });
  const rows = changed.sort((p, q) => p[0] - q[0]).map((c) => c[1]);
  return {
    rows: [...rows, ...gone],
    matched: pairs.length,
    same: pairs.length - rows.filter((r) => r.state === 'changed').length,
    unpaired: { now: now.guids.length - pairs.length - added.length, old: old.guids.length - pairs.length - removed.length },
    strangers: pairs.length < FEW * Math.min(now.guids.length, old.guids.length),
  };
}

/** GlobalId → 차례(겹치거나 빈 것은 뺀다)와 겹친 것 */
function unique(guids: readonly string[]): { at: Map<string, number>; twice: Set<string> } {
  const at = new Map<string, number>();
  const twice = new Set<string>(['']);
  guids.forEach((g, i) => (at.has(g) ? twice.add(g) : at.set(g, i)));
  for (const g of twice) at.delete(g);
  return { at, twice };
}

// ───────────────────────── 값 ─────────────────────────

/** 한쪽이 다른 쪽을 반올림한 값인지(소수점 아래가 있고 유효 숫자 4자리 이상인 쪽만 반올림한 값으로 본다 — 「12」를 「12.3」의 반올림으로 보지 않는다) */
function rounded(short: number, long: number): boolean {
  const m = /^-?(\d+)\.(\d+)$/.exec(String(short));
  return !!m && (m[1]! + m[2]!).replace(/^0+/, '').length >= 4 && Math.abs(long - short) <= 0.5 * 10 ** -m[2]!.length * (1 + 1e-9);
}

const close = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-7 * Math.max(Math.abs(a), Math.abs(b));

export function sameNumber(a: number, b: number): boolean {
  if (Object.is(a, b) || a === b) return true;
  if (Number.isInteger(a) && Number.isInteger(b)) return false;
  return close(a, b) || rounded(a, b) || rounded(b, a);
}

/** 두 값이 같은지. JSON을 지나며 빈 끝(NaN)은 null이 된다 */
export function sameValue(p: DigestValue, q: DigestValue): boolean {
  const [a, b] = [p[4], q[4]];
  if (!a || !b) return p[3] === q[3];
  const every = (x: readonly (number | null)[], y: readonly (number | null)[], same: (m: number, n: number) => boolean): boolean => x.length === y.length && x.every((v, i) => (v === null || y[i] === null ? v === y[i] : same(v, y[i]!)));
  if (p[5] === q[5]) return every(a, b, sameNumber);
  return !!p[6] && !!q[6] && every(p[6], q[6], (m, n) => m === n || close(m, n));
}

function diffValues(old: ElementDigest, now: ElementDigest): Diff[] {
  const out: Diff[] = [];
  if (old.name !== now.name) out.push({ kind: 'name', word: '이름', before: old.name, after: now.name });
  if (old.cls !== now.cls) out.push({ kind: 'type', word: '클래스', before: old.cls, after: now.cls });
  if (old.type !== now.type) out.push({ kind: 'type', word: '형식', before: old.type, after: now.type });
  // 층은 GlobalId나 이름 가운데 하나가 같으면 같은 층이다(이름을 바꾼 층은 그 층의 줄에 나온다)
  const [p, q] = [old.storey, now.storey];
  if (!p !== !q || (p && q && p[0] !== q[0] && p[1] !== q[1])) out.push({ kind: 'storey', word: '층', before: p?.[1] || p?.[0] || '', after: q?.[1] || q?.[0] || '' });
  if (old.values === now.values) return out;

  const [a, b] = [grouped(old.values), grouped(now.values)];
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const [x, y] = [a.get(key) ?? [], b.get(key) ?? []];
    const [kind, set, name] = (x[0] ?? y[0])!;
    const whole = kind === 'material' || kind === 'classification';
    if (x.length === y.length && x.every((v, i) => (!whole || v[2] === y[i]![2]) && sameValue(v, y[i]!))) continue;
    if (whole) {
      const said = (list: readonly DigestValue[]): string => list.map((v) => (kind === 'material' && v[2] !== 'Name' ? [v[2], v[3]].filter(Boolean).join(' ') : v[3])).join(', ');
      out.push({ kind: 'values', word: kind === 'material' ? '재질' : '분류', before: said(x), after: said(y) });
    } else {
      let [before, after] = [x, y].map((list) => list.map((v) => v[3]).join(', ')) as [string, string];
      // 줄여 적은 글이 같으면(1000000.1과 1000000.4) 수를 그대로 적는다
      if (before === after) [before, after] = [x, y].map((list) => list.map((v) => (v[4] ? [v[4].join(', '), v[5]].filter(Boolean).join(' ') : v[3])).join(', ')) as [string, string];
      // 값이 빈 속성과 없는 속성은 같다
      if (before || after) out.push({ kind: kind === 'qto' ? 'quantity' : 'values', name: set ? `${set}.${name}` : name, before, after });
    }
  }
  return out;
}

/** 견줄 단위로 묶는다: 속성은 「세트.속성」마다, 재질은 통째로(층의 차례가 뜻이 있다), 분류는 체계마다 */
function grouped(values: string): Map<string, DigestValue[]> {
  const out = new Map<string, DigestValue[]>();
  for (const v of JSON.parse(values) as DigestValue[]) {
    const key = v[0] === 'material' ? '' : v[0] === 'classification' ? `c ${v[1]}` : `${v[0]} ${v[1]}\n${v[2]}`.toLowerCase();
    const list = out.get(key);
    if (list) list.push(v);
    else out.set(key, [v]);
  }
  return out;
}

// ───────────────────────── 자리와 형상 ─────────────────────────

type At = readonly number[] | null;

const far = (a: readonly number[], b: readonly number[], from = 0): number => Math.hypot(a[from]! - b[from]!, a[from + 1]! - b[from + 1]!, a[from + 2]! - b[from + 2]!);

/** 배치의 차이: 원점이 옮겨 간 거리와 돌아간 각 */
function moved(old: At, now: At, length: (m: number) => string): Diff[] {
  if (!old || !now) return [];
  const out: Diff[] = [];
  const d = far(old, now, 9);
  if (d > NEAR) out.push({ kind: 'place', word: '이동', before: null, after: length(d) });
  if (Math.max(far(old, now), far(old, now, 3), far(old, now, 6)) > TURN) {
    let trace = 0;
    for (let i = 0; i < 9; i++) trace += old[i]! * now[i]!;
    out.push({ kind: 'place', word: '회전', before: null, after: `${Number((Math.acos(Math.max(-1, Math.min(1, (trace - 1) / 2))) * (180 / Math.PI)).toFixed(3))}°` });
  }
  return out;
}

interface Shape extends ShapeSample {
  points: Float32Array;
}

const cut = (s: ShapeSamples, i: number): Shape | null => {
  const m = s.shapes[i];
  return m ? { ...m, points: s.points.subarray(m.from, m.to) } : null;
};

/** 정의가 다른 두 형상(모형 좌표)의 차이 */
function diffShapes(old: Shape | null, now: Shape | null, atOld: At, atNow: At, length: (m: number) => string): Diff[] {
  if (!old || !now) return [...moved(atOld, atNow, length), { kind: 'shape', word: '정의가 다름(형상을 다 만들지 못해 견주지 못함)', before: null, after: '' }];
  // 원점의 차이만큼 옮겨 견준다
  const d = [0, 1, 2].map((k) => old.origin[k]! - now.origin[k]!) as [number, number, number];
  const alike = near(old.area, now.area, 1e-5) && near(old.volume, now.volume, 1e-5);
  if (alike && fits(old.points, now.points, (x, y, z) => [x + d[0], y + d[1], z + d[2]])) return [];
  if (alike) {
    // 상자의 모서리만큼 옮기거나(원점은 그대로 두고 점을 옮겨 적은 파일), 배치의 차이만큼 옮기고 돌리면 맞는지
    const t = [0, 1, 2].map((k) => now.box[k]! - old.box[k]!) as [number, number, number];
    if (fits(old.points, now.points, (x, y, z) => [x + t[0], y + t[1], z + t[2]])) return [{ kind: 'place', word: '이동', before: null, after: length(Math.hypot(t[0] - d[0], t[1] - d[1], t[2] - d[2])) }];
    const turn = moved(atOld, atNow, length);
    if (turn.length && fits(old.points, now.points, carry(atOld!, atNow!, old.origin, now.origin))) return turn;
  }
  const size = (s: Shape): string => [0, 1, 2].map((k) => length(s.box[k + 3]! - s.box[k]!)).join(' × ');
  const cube = (v: number): string => `${Number(v.toPrecision(6))} m³`;
  const out: Diff[] = [...moved(atOld, atNow, length)];
  const [p, q] = [size(old), size(now)];
  if (p !== q) out.push({ kind: 'shape', word: '크기', before: p, after: q });
  if (old.volume && now.volume && !near(old.volume, now.volume, 1e-5)) out.push({ kind: 'shape', word: '부피', before: cube(old.volume), after: cube(now.volume) });
  if (!out.some((x) => x.kind === 'shape')) out.push({ kind: 'shape', word: '모양이 다름', before: null, after: '' });
  return out;
}

const near = (a: number, b: number, rel: number): boolean => Math.abs(a - b) <= rel * Math.max(Math.abs(a), Math.abs(b)) + 1e-9;

/** 앞 판의 배치에 놓인 점을 지금 배치로 옮기는 셈 */
function carry(from: readonly number[], to: readonly number[], a: readonly number[], b: readonly number[]): (x: number, y: number, z: number) => [number, number, number] {
  return (x, y, z) => {
    const p = [x + a[0]! - from[9]!, y + a[1]! - from[10]!, z + a[2]! - from[11]!];
    const l = [0, 3, 6].map((k) => p[0]! * from[k]! + p[1]! * from[k + 1]! + p[2]! * from[k + 2]!);
    return [0, 1, 2].map((k) => l[0]! * to[k]! + l[1]! * to[k + 3]! + l[2]! * to[k + 6]! + to[k + 9]! - b[k]!) as [number, number, number];
  };
}

/** 두 꼭짓점 모음이 서로 맞는지(옮긴 앞 판의 점마다 지금의 점이, 지금의 점마다 앞 판의 점이 가까이 있는지) */
function fits(old: Float32Array, now: Float32Array, move: (x: number, y: number, z: number) => [number, number, number]): boolean {
  const a = new Float64Array(old.length);
  let most = 0;
  for (let i = 0; i < old.length; i += 3) {
    const p = move(old[i]!, old[i + 1]!, old[i + 2]!);
    a.set(p, i);
    most = Math.max(most, Math.abs(p[0]), Math.abs(p[1]), Math.abs(p[2]));
  }
  // 아주 큰 요소는 float32 그물의 끝자리만큼 더 봐준다
  const eps = NEAR + most * 2 ** -21;
  return covers(a, now, eps) && covers(now, a, eps);
}

/** 한 칸에 두는 점 수(칸이 봐주는 거리보다 크지 않아 이만하면 넉넉하다 — 모형 전체가 0.1 mm보다 작은 잘못된 파일에서 느려지지 않게) */
const CELL = 24;

/** points의 점마다 축마다 eps 안에 grid의 점이 있는지(칸 크기 eps의 격자 — 이웃 칸까지 본다) */
function covers(grid: ArrayLike<number>, points: ArrayLike<number>, eps: number): boolean {
  const cells = new Map<string, number[]>();
  const cell = (v: number): number => Math.floor(v / eps);
  /** list에 (x, y, z)와 e 안에 있는 점이 있는지 */
  const has = (list: readonly number[], x: number, y: number, z: number, e: number): boolean => {
    for (let i = 0; i < list.length; i += 3) if (Math.abs(list[i]! - x) <= e && Math.abs(list[i + 1]! - y) <= e && Math.abs(list[i + 2]! - z) <= e) return true;
    return false;
  };
  for (let i = 0; i < grid.length; i += 3) {
    const [x, y, z] = [grid[i]!, grid[i + 1]!, grid[i + 2]!];
    const key = `${cell(x)},${cell(y)},${cell(z)}`;
    const list = cells.get(key);
    if (!list) cells.set(key, [x, y, z]);
    else if (list.length < CELL * 3 && !has(list, x, y, z, 0)) list.push(x, y, z);
  }
  const seen = new Set<string>();
  for (let i = 0; i < points.length; i += 3) {
    const [x, y, z] = [points[i]!, points[i + 1]!, points[i + 2]!];
    const key = `${x},${y},${z}`;
    if (seen.has(key)) continue;
    seen.add(key);
    let ok = false;
    for (let dx = -1; dx <= 1 && !ok; dx++)
      for (let dy = -1; dy <= 1 && !ok; dy++)
        for (let dz = -1; dz <= 1 && !ok; dz++) {
          const list = cells.get(`${cell(x) + dx},${cell(y) + dy},${cell(z) + dz}`);
          ok = !!list && has(list, x, y, z, eps);
        }
    if (!ok) return false;
  }
  return true;
}

// ───────────────────────── CSV ─────────────────────────

export const STATES: Record<Row['state'], string> = { added: '더해진 것', removed: '빠진 것', changed: '바뀐 것' };

/** 목록 → CSV 글: 바뀐 것은 바뀐 칸마다 한 줄. text는 화면 글을 화면 언어로 */
export function comparisonCsv(rows: readonly Row[], text: (ko: string) => string): string {
  const words = new Map(CHANGES);
  const out: string[][] = [['상태', '클래스', '이름', 'GlobalId', '층', '갈래', '바뀐 칸', '앞 판', '지금 판'].map(text)];
  for (const r of rows) {
    const head = [text(STATES[r.state]), r.cls, r.name, r.guid, r.storey];
    if (!r.diffs.length) out.push([...head, '', '', '', '']);
    for (const d of r.diffs) out.push([...head, text(words.get(d.kind)!), d.name ?? text(d.word!), d.before ?? '', d.after]);
  }
  return toCsv(out);
}
