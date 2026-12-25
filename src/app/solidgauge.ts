/**
 * 형상에서 셈하는 수량의 재는 규칙(순수, DOM 없음 — 53차). 닫힘과 입체 가르기는 간섭 셈과 같은 shapeOf 하나를 쓴다.
 *
 * 뜻이 하나로 정해지는 값만 낸다. 정할 수 없으면 비우고 까닭(WHY)을 남긴다.
 * - 부피: 닫힌 입체들의 합. 닫히지 않은 면이 섞였거나 입체끼리 0.1 mm보다 깊게 겹치면 비운다(겹친 곳을 두 번 세지 않는다)
 * - 겉넓이: 그 입체들을 한 덩어리로 보았을 때의 겉. 맞닿은 면은 두 쪽 다 뺀다
 * - 위에서 본 넓이: 위에서 내려다본 그림자의 넓이. 겹친 곳은 한 번만 세므로 닫히지 않은 면에서도 정해진다
 * - 넓은 면 넓이: 납작한 판의 한쪽 면. 가장 넓은 평면 A와 그 방향의 두께 T로 부피가 0.9·A·T 이상이고, A가 겉넓이의 1/3 이상일 때만. 굽거나 꺾인 벽은 두 면 가운데 넓은 쪽(67차 — wallband.ts). 서 있는 마감과 판도 같다(68차)
 * - 길이: 곧은 부재는 옆면들과 나란한 방향(가늘어지는 부재는 두 끝의 자른 면과 수직인 방향)으로 두 끝 사이(그 방향으로 본 윤곽 S로 부피가 0.9·S·길이 이상이고 다른 방향의 1.2배 이상일 때만),
 *   벽은 납작한 판일 때 벽면을 따라 수평으로 두 끝 사이, 굽거나 꺾인 벽은 두께의 가운데를 따라 두 끝 사이. 떨어진 조각으로 나뉘었으면 비운다. 다른 갈래는 어느 쪽이 길이인지 정해져 있지 않아 비운다
 * - 높이: 가장 낮은 점과 가장 높은 점 사이
 */
import type { Mesh3d } from 'opencad-viewer3d';
import type { ShapeKey } from '../contracts';
import { NO_MATERIAL, NO_PLATE, NO_SHAPE } from '../contracts';
import { clashOf, type Shape, shapeOf, type Solid, soupTree, treeOf, weld } from './clashgeom';
import { bandOf } from './wallband';

type V3 = [number, number, number];
/** 재는 갈래: 곧은 부재(길이) · 벽(길이와, 굽어도 넓은 면) · 마감과 판(굽어도 넓은 면만) · 그 밖 */
export type GaugeKind = 'line' | 'wall' | 'skin' | '';

/** 비운 까닭(사전 열쇠) */
export const WHY = {
  none: NO_SHAPE,
  void: NO_MATERIAL,
  partial: '형상을 끝까지 만들지 못함',
  open: '닫히지 않은 면이 있음',
  overlap: '입체끼리 겹침',
  plate: NO_PLATE,
  sides: '벽의 두 면을 정할 수 없음',
  bent: '곧은 부재가 아님',
  apart: '떨어진 조각으로 나뉨',
  kind: '어느 쪽이 길이인지 정해지지 않은 클래스',
} as const;
export type Why = keyof typeof WHY;

/** 요소 하나를 잰 것(m · m² · m³) */
export interface Gauge {
  is: Partial<Record<ShapeKey, number>>;
  /** 값이 없는 것의 까닭 */
  why: Partial<Record<ShapeKey, Why>>;
  /** 넓은 면과 나란한 두께가 고른 판(파일의 옆면·바닥 넓이와 같은 뜻인지) */
  flat: boolean;
  /** 두 끝이 길이에 똑바로 잘린 부재나 벽(파일의 길이와 같은 뜻인지) */
  square: boolean;
  /** 납작한 판이면 넓은 면의 법선과 두께(m) — 재질의 켜로 나눌 때(56차) */
  plate?: { n: readonly [number, number, number]; thick: number };
  /** 굽거나 꺾인 벽(마감 · 판)으로 잰 것이면 그때 위로 본 쪽(67차). 재질의 켜로 나눌 때도 그쪽에서 본다(68차) */
  bent?: Readonly<V3>;
  /** 그때 두 면 사이(m) */
  thick?: number;
}
export const KEYS: readonly ShapeKey[] = ['volume', 'surface', 'plan', 'face', 'length', 'height'];

/** 까닭 하나로 모두 빈 답 */
export function blank(why: Why): Gauge {
  return { is: {}, why: Object.fromEntries(KEYS.map((k) => [k, why])), flat: false, square: false };
}

/** 이보다 깊게 겹친 입체끼리는 부피를 더하지 않는다(m) */
const DEEP = 1e-4;
/** 맞닿은 면으로 보는 틈(m) */
const TOUCH = 5e-5;
/** 판과 부재로 보는 부피의 몫 */
const FULL = 0.9;
/** 나란하다고 보는 두 방향 사이(라디안) */
const SQUARE = 2e-4;
/** 두께나 단면이 고르다고 보는 부피의 몫 */
const EVEN = 0.999;
const UP: Readonly<V3> = [0, 0, 1];

export function* gauge(meshes: readonly Mesh3d[], kind: GaugeKind): Generator<void, Gauge> {
  return yield* gaugeShape(yield* shapeOf(meshes), kind);
}
/** up은 요소가 선 쪽(배치의 z축). 기울여 놓은 굽은 벽에서만 본다 */
export function* gaugeShape(s: Shape, kind: GaugeKind, up: Readonly<V3> = UP): Generator<void, Gauge> {
  if (!s.tris) return blank('none');
  const soups = [...s.solids, ...(s.sheet ? [s.sheet] : [])].map((x) => x.P);
  const out: Gauge = { is: { height: s.box[5]! - s.box[2]!, plan: yield* shadow(soups, [1, 0, 0], [0, 1, 0]) }, why: {}, flat: false, square: false };
  const off = (why: Why, ...keys: ShapeKey[]): void => keys.forEach((k) => (out.why[k] = why));
  const bad: Why | null = !closed(s) ? 'open' : (yield* overlaps(s)) ? 'overlap' : null;
  if (bad) {
    off(bad, 'volume', 'surface', 'face', 'length');
    if (kind !== 'line' && kind !== 'wall') off('kind', 'length');
    return out;
  }
  out.is.volume = s.vol;
  const { sum, outer } = yield* contact(s);
  const skin = s.area - 2 * sum;
  out.is.surface = skin;
  const plate = yield* plateOf(outer, s.vol, skin);
  if (plate) out.plate = { n: plate.n, thick: plate.thick };
  // 곧은 벽이면 판의 답과 까닭 그대로다
  let none: Why = 'plate';
  /** 띠로 재지 못했는데 같은 쪽을 보는 기운 면이 더 있는지: 넓은 면 하나만으로는 모자란다 */
  let part = false;
  const wall = kind === 'wall';
  // 누운 마감(바닥 · 천장)은 위에서 본 띠가 아니라 지금처럼 판으로 잰다
  if ((wall || (kind === 'skin' && (!plate || Math.hypot(plate.n[0], plate.n[1]) > 0.2))) && (!plate || kinked(outer, plate.n, skin))) {
    let top = UP;
    let bent = yield* bandOf(soups, top, s.vol, skin);
    if (!bent && Math.hypot(up[0], up[1]) > SQUARE) bent = yield* bandOf(soups, (top = up), s.vol, skin);
    if (!bent) {
      if (wall) none = 'sides';
      part = !!plate && kinked(outer, plate.face, skin, true);
    } else if (bent !== 'straight') {
      out.bent = top;
      out.thick = bent.thick;
      out.is.face = bent.face;
      out.square = wall && bent.square;
      if (!wall) off('kind', 'length');
      else if (bent.long === null) off('apart', 'length');
      else out.is.length = bent.long;
      return out;
    }
  }
  if (plate && !part) out.is.face = plate.area;
  else off(none, 'face');
  out.flat = !!plate && !part && s.vol >= EVEN * plate.area * plate.thick;
  if (kind === 'line') {
    const bar = yield* barOf(outer, s.vol);
    if (bar && split(soups, bar.d)) off('apart', 'length');
    else if (bar) {
      out.is.length = bar.long;
      out.square = bar.even;
    } else off('bent', 'length');
  } else if (wall) {
    // 벽면을 따라 수평으로
    const flat = plate && Math.hypot(plate.n[0], plate.n[1]);
    if (plate && flat! > 0.2) {
      const d: V3 = [-plate.n[1] / flat!, plate.n[0] / flat!, 0];
      const [lo, hi] = reach(soups, d);
      if (split(soups, d)) off('apart', 'length');
      else out.is.length = hi - lo;
      out.square = out.flat && Math.abs(plate.reach(d) - (hi - lo)) < DEEP;
    } else off(plate ? 'plate' : none, 'length');
  } else off('kind', 'length');
  return out;
}

const dot = (a: Readonly<V3>, x: number, y: number, z: number): number => a[0] * x + a[1] * y + a[2] * z;
const cross = (a: Readonly<V3>, b: Readonly<V3>): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Readonly<V3>): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** n과 조금만 기운 면이 겉의 1%를 넘는지: 살짝 굽거나 꺾인 벽도 판의 문턱에 들 수 있다. front면 n과 같은 쪽을 보는 것만(아래가 두꺼운 곧은 벽은 기운 면이 뒤쪽이다) */
function kinked(soups: readonly Float64Array[], n: Readonly<V3>, skin: number, front = false): boolean {
  let area = 0;
  for (const P of soups)
    for (let o = 0; o < P.length; o += 9) {
      const f = facing(P, o);
      const a = Math.hypot(...f);
      const c = dot(n, ...f);
      if (a && (front ? c : Math.abs(c)) > 0.9 * a && Math.hypot(...cross(n, f)) > SQUARE * a) area += a;
    }
  return area > 0.01 * skin;
}

/** 그 방향의 가장 먼 두 끝 */
export function reach(soups: readonly Float64Array[], d: Readonly<V3>): [number, number] {
  let [lo, hi] = [Infinity, -Infinity];
  for (const P of soups)
    for (let i = 0; i < P.length; i += 3) {
      const v = dot(d, P[i]!, P[i + 1]!, P[i + 2]!);
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  return [lo, hi];
}

/** 면이 빠졌거나 겹쳐 적혀 다 두르지 못한 입체(바깥으로 본 넓이를 모두 더하면 0이어야 한다 — 부피가 재는 원점에 따라 달라진다) */
export function torn(s: Solid): boolean {
  const sum: V3 = [0, 0, 0];
  let area = 0;
  for (let o = 0; o < s.P.length; o += 9) {
    const n = facing(s.P, o);
    area += Math.hypot(...n);
    n.forEach((v, k) => (sum[k]! += v));
  }
  return Math.hypot(...sum) > 1e-5 * area;
}

/** 닫힌 입체로만 이루어졌는지(3D 인쇄용 STL도 같은 판정으로 센다 — 54차) */
export const closed = (s: Shape): boolean => !s.sheet && !s.solids.some(torn);

/** 그 방향으로 떨어진 조각으로 나뉘었는지(전체 길이인지 조각 길이의 합인지 정할 수 없다) */
function split(soups: readonly Float64Array[], d: Readonly<V3>): boolean {
  const spans: [number, number][] = [];
  for (const P of soups)
    for (let o = 0; o < P.length; o += 9) {
      const [a, b, c] = [0, 3, 6].map((e) => dot(d, P[o + e]!, P[o + e + 1]!, P[o + e + 2]!)) as V3;
      spans.push([Math.min(a, b, c), Math.max(a, b, c)]);
    }
  spans.sort((p, q) => p[0] - q[0]);
  let end = Infinity;
  return spans.some(([lo, hi]) => {
    if (lo > end + TOUCH) return true;
    end = end === Infinity ? hi : Math.max(end, hi);
    return false;
  });
}

/** 입체끼리 DEEP보다 깊게 겹친 짝이 있는지 */
export function* overlaps(s: Shape): Generator<void, boolean> {
  if (s.solids.length < 2) return false;
  const tree = (s.tree ??= yield* soupTree(s.solids));
  const alone = (x: Solid): Shape => ({ solids: [x], sheet: null, box: x.box, tris: x.n, vol: x.vol, area: 0, tree: null });
  for (const [i, x] of s.solids.entries()) {
    const b = x.box.map((v, k) => (k < 3 ? v + DEEP : v - DEEP));
    for (const j of tree.hits(b)) if (j > i && (yield* clashOf(alone(x), alone(s.solids[j]!), DEEP))) return true;
    yield;
  }
  return false;
}

/** 입체끼리 맞닿은 면의 넓이(마주 보는 두 삼각형이 한 평면에 놓이면 겹친 만큼)와, 그 넓이로 다 덮인 삼각형을 뺀 겉의 삼각형들(조각을 나눈 안쪽 면은 판이나 길이의 방향이 아니다) */
export function* contact(s: Shape): Generator<void, { sum: number; outer: Float64Array[] }> {
  if (s.solids.length < 2) return { sum: 0, outer: s.solids.map((x) => x.P) };
  const hid = s.solids.map((x) => new Float64Array(x.n));
  const tree = (s.tree ??= yield* soupTree(s.solids));
  let sum = 0;
  let n = 0;
  for (const [i, x] of s.solids.entries())
    for (const j of tree.hits(x.box.map((v, k) => (k < 3 ? v - TOUCH : v + TOUCH)))) {
      const y = s.solids[j]!;
      if (j <= i) continue;
      const [a, b] = [yield* treeOf(x), yield* treeOf(y)];
      for (const pair of a.near(b, () => TOUCH * TOUCH)) {
        if (!(++n & 4095)) yield;
        if (!pair) continue;
        const [t, u] = pair;
        const m: V3 = [x.N[t * 3]!, x.N[t * 3 + 1]!, x.N[t * 3 + 2]!];
        if (dot(m, y.N[u * 3]!, y.N[u * 3 + 1]!, y.N[u * 3 + 2]!) > -0.9999) continue;
        // 넓은 삼각형의 평면으로 잰다: 실처럼 가는 삼각형의 법선은 조금 틀려 맞은편의 먼 꼭짓점이 떠 보인다
        const big = Math.hypot(...facing(x.P, t * 9)) >= Math.hypot(...facing(y.P, u * 9));
        const [from, to]: [Float64Array, Float64Array] = [x.P.subarray(t * 9, t * 9 + 9), y.P.subarray(u * 9, u * 9 + 9)];
        const [base, other, k] = big ? [from, to, m] : [to, from, [y.N[u * 3]!, y.N[u * 3 + 1]!, y.N[u * 3 + 2]!] as V3];
        const at = dot(k, base[0]!, base[1]!, base[2]!);
        if ([0, 3, 6].some((v) => Math.abs(dot(k, other[v]!, other[v + 1]!, other[v + 2]!) - at) > TOUCH)) continue;
        const a = common(from, to, m);
        hid[i]![t]! += a;
        hid[j]![u]! += a;
        sum += a;
      }
    }
  const outer = s.solids.map((x, i) => {
    if (!hid[i]!.some((a) => a)) return x.P;
    const seen: number[] = [];
    for (let k = 0; k < x.n; k++) if (hid[i]![k]! < 0.999 * Math.hypot(...facing(x.P, k * 9))) for (let v = 0; v < 9; v++) seen.push(x.P[k * 9 + v]!);
    return Float64Array.from(seen);
  });
  return { sum, outer };
}

/** 한 평면(법선 m)에 놓인 두 삼각형이 겹친 넓이 */
function common(A: Float64Array, B: Float64Array, m: Readonly<V3>): number {
  const [u, v] = across(m);
  const flat = (P: Float64Array): [number, number][] => [0, 3, 6].map((o) => [dot(u, P[o]!, P[o + 1]!, P[o + 2]!), dot(v, P[o]!, P[o + 1]!, P[o + 2]!)]);
  let poly = flat(A);
  const cut = flat(B).reverse();
  for (let i = 0; i < 3 && poly.length; i++) {
    const [p, q] = [cut[i]!, cut[(i + 1) % 3]!];
    const side = (c: [number, number]): number => (q[0] - p[0]) * (c[1] - p[1]) - (q[1] - p[1]) * (c[0] - p[0]);
    const next: [number, number][] = [];
    poly.forEach((a, k) => {
      const b = poly[(k + 1) % poly.length]!;
      const [f, g] = [side(a), side(b)];
      if (f >= 0) next.push(a);
      if (f >= 0 !== g >= 0) next.push([a[0] + ((b[0] - a[0]) * f) / (f - g), a[1] + ((b[1] - a[1]) * f) / (f - g)]);
    });
    poly = next;
  }
  let twice = 0;
  for (let k = 1; k + 1 < poly.length; k++) twice += (poly[k]![0] - poly[0]![0]) * (poly[k + 1]![1] - poly[0]![1]) - (poly[k]![1] - poly[0]![1]) * (poly[k + 1]![0] - poly[0]![0]);
  return Math.max(0, twice / 2);
}

/** m에 수직인 두 방향(u × v = m) */
export function across(m: Readonly<V3>): [V3, V3] {
  const u = unit(Math.abs(m[2]) < 0.9 ? cross([0, 0, 1], m) : cross([1, 0, 0], m));
  return [u, cross(m, u)];
}

/** 삼각형 넓이로 저울질한 법선들의 퍼짐. keep이 고른 삼각형만 */
export function spread(soups: readonly Float64Array[], keep: (n: V3) => boolean): number[] {
  const M = [0, 0, 0, 0, 0, 0];
  for (const P of soups)
    for (let o = 0; o < P.length; o += 9) {
      const n = facing(P, o);
      const a = Math.hypot(...n);
      if (!a || !keep([n[0] / a, n[1] / a, n[2] / a])) continue;
      [n[0] * n[0], n[1] * n[1], n[2] * n[2], n[0] * n[1], n[0] * n[2], n[1] * n[2]].forEach((v, k) => (M[k]! += v / a));
    }
  return M;
}
/** 삼각형의 법선 × 넓이 */
function facing(P: Float64Array, o: number): V3 {
  const n = cross([P[o + 3]! - P[o]!, P[o + 4]! - P[o + 1]!, P[o + 5]! - P[o + 2]!], [P[o + 6]! - P[o]!, P[o + 7]! - P[o + 1]!, P[o + 8]! - P[o + 2]!]);
  return [n[0] / 2, n[1] / 2, n[2] / 2];
}

/** 대칭 3×3(xx, yy, zz, xy, xz, yz)의 고유 벡터를 고윳값이 작은 것부터(야코비 돌리기) */
export function axes(M: readonly number[]): V3[] {
  const A = [
    [M[0]!, M[3]!, M[4]!],
    [M[3]!, M[1]!, M[5]!],
    [M[4]!, M[5]!, M[2]!],
  ];
  const E = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  for (let turn = 0; turn < 24; turn++)
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]] as const) {
      if (!A[p]![q]) continue;
      const th = Math.atan2(2 * A[p]![q]!, A[q]![q]! - A[p]![p]!) / 2;
      const [c, s] = [Math.cos(th), Math.sin(th)];
      for (const R of [A, E])
        for (let k = 0; k < 3; k++) {
          const [x, y] = [R[k]![p]!, R[k]![q]!];
          R[k]![p] = c * x - s * y;
          R[k]![q] = s * x + c * y;
        }
      for (let k = 0; k < 3; k++) {
        const [x, y] = [A[p]![k]!, A[q]![k]!];
        A[p]![k] = c * x - s * y;
        A[q]![k] = s * x + c * y;
      }
    }
  return [0, 1, 2].sort((i, j) => A[i]![i]! - A[j]![j]!).map((i) => unit([E[0]![i]!, E[1]![i]!, E[2]![i]!]));
}

interface Plate {
  /** 두 면을 함께 본 법선 */
  n: V3;
  /** 넓은 면이 보는 쪽 */
  face: V3;
  area: number;
  thick: number;
  /** 넓은 면만의 그 방향 길이 */
  reach: (d: Readonly<V3>) => number;
}
type Faces = [off: number, area: number, P: Float64Array, o: number][];
/** n에 똑바로 선 한 평면의 삼각형들 가운데 넓이의 합이 가장 큰 것 */
function widest(soups: readonly Float64Array[], n: Readonly<V3>): { area: number; best: Faces } {
  /** 넓은 면과 나란한 삼각형: [띄움, 넓이, 묶음, 자리] */
  const faces: Faces = [];
  for (const P of soups)
    for (let o = 0; o < P.length; o += 9) {
      const f = facing(P, o);
      const a = Math.hypot(...f);
      const c = dot(n, ...f);
      if (a && Math.abs(c) > 0.99999 * a) faces.push([Math.sign(c) * (dot(n, P[o]!, P[o + 1]!, P[o + 2]!) + 1e6), a, P, o]);
    }
  // 앞면과 뒷면이 한 묶음에 들지 않게 뒷면의 띄움은 부호를 뒤집어 둔다
  faces.sort((a, b) => a[0] - b[0]);
  let best: Faces = [];
  let area = 0;
  for (let i = 0; i < faces.length; ) {
    let [j, sum] = [i, 0];
    for (; j < faces.length && (j === i || faces[j]![0] - faces[j - 1]![0] <= TOUCH); j++) sum += faces[j]![1];
    if (sum > area) [area, best] = [sum, faces.slice(i, j)];
    i = j;
  }
  return { area, best };
}
/** n과 거의 나란한 삼각형들이 넓이로 가장 많이 선 쪽(앞뒤는 가리지 않는다). 갈래는 넓은 삼각형부터 열둘까지만 세운다 */
function crowd(soups: readonly Float64Array[], n: Readonly<V3>): V3 | null {
  const list = soups.flatMap((P) => {
    const out: { m: V3; a: number }[] = [];
    for (let o = 0; o < P.length; o += 9) {
      const f = facing(P, o);
      const a = Math.hypot(...f);
      const c = dot(n, ...f);
      if (a && Math.abs(c) > 0.999 * a) out.push({ m: unit(c < 0 ? [-f[0], -f[1], -f[2]] : f), a });
    }
    return out;
  });
  list.sort((p, q) => q.a - p.a);
  const ways: { m: V3; a: number }[] = [];
  for (const { m, a } of list) {
    const w = ways.find((x) => Math.hypot(...cross(x.m, m)) < 1e-5);
    if (w) w.a += a;
    else if (ways.length < 12) ways.push({ m, a });
  }
  return ways.length > 1 ? ways.reduce((p, q) => (q.a > p.a ? q : p)).m : null;
}
/** 납작한 판이면 그 넓은 면 */
function* plateOf(soups: readonly Float64Array[], vol: number, skin: number): Generator<void, Plate | null> {
  let n = axes(spread(soups, () => true))[2]!;
  // 비스듬히 자른 끝이 법선을 끌어당기지 않게 넓은 면들만으로 다시
  for (const near of [0.9, 0.999]) {
    yield;
    const face = n;
    n = axes(spread(soups, (m) => Math.abs(dot(face, ...m)) > near))[2]!;
  }
  yield;
  let { area, best } = widest(soups, n);
  // 두 면이 조금 어긋나 있으면 n은 어느 면에도 똑바로 서지 않아 한 면의 삼각형들이 흩어진다: 가장 넓은 면이 선 쪽으로 다시 본다(67차)
  yield;
  const own = crowd(soups, n);
  const again = own && widest(soups, own);
  if (again && again.area > 1.001 * area) [n, area, best] = [own, again.area, again.best];
  if (area < skin / 3) return null;
  const [lo, hi] = reach(soups, n);
  if (vol < FULL * area * (hi - lo)) return null;
  const sum = best.map((f) => facing(f[2], f[3])).reduce((a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]);
  return {
    n,
    face: unit(sum),
    area,
    thick: hi - lo,
    reach: (d) => {
      const [a, b] = reach(best.map((f) => f[2].subarray(f[3], f[3] + 9)), d);
      return b - a;
    },
  };
}

/** 곧은 부재면 그 길이 */
export function* barOf(soups: readonly Float64Array[], vol: number): Generator<void, { d: V3; long: number; even: boolean } | null> {
  let d = axes(spread(soups, () => true))[0]!;
  // 두 끝의 면을 빼고 옆면만으로 다시(끝을 비스듬히 자른 부재)
  for (const near of [0.3, 0.05]) {
    yield;
    const side = d;
    d = axes(spread(soups, (n) => Math.abs(dot(side, ...n)) < near))[0]!;
  }
  yield;
  // 갈수록 가늘어지는 부재는 옆면들의 평균이 조금 기운다: 옆면이 모두 나란하지 않고 두 끝이 한 방향으로 잘렸으면 그 끝의 법선이 길이다
  const mean = d;
  let [lean, ends] = [false, false];
  spread(soups, (n) => {
    const c = Math.abs(dot(mean, ...n));
    lean ||= c > SQUARE && c < 0.3;
    ends ||= c > 0.95;
    return false;
  });
  if (lean && ends) {
    const cut = axes(spread(soups, (n) => Math.abs(dot(mean, ...n)) > 0.95))[2]!;
    let same = true;
    spread(soups, (n) => ((same &&= Math.abs(dot(mean, ...n)) <= 0.95 || Math.hypot(...cross(cut, n)) < SQUARE), false));
    if (same) d = cut;
  }
  const [lo, hi] = reach(soups, d);
  const [u, v] = across(d);
  let wide = 0;
  for (let k = 0; k < 8; k++) {
    const [c, s] = [Math.cos((k * Math.PI) / 8), Math.sin((k * Math.PI) / 8)];
    const [a, b] = reach(soups, [c * u[0] + s * v[0], c * u[1] + s * v[1], c * u[2] + s * v[2]]);
    wide = Math.max(wide, b - a);
  }
  if (hi - lo < 1.2 * wide) return null;
  const full = (yield* shadow(soups, u, v)) * (hi - lo);
  return vol < FULL * full ? null : { d, long: hi - lo, even: vol >= EVEN * full };
}

/** u × v 쪽에서 내려다본 그림자의 넓이(겹친 곳은 한 번만) */
export function* shadow(soups: readonly Float64Array[], u: Readonly<V3>, v: Readonly<V3>): Generator<void, number> {
  const d = cross(u, v);
  const flat: number[] = [];
  let count = 0;
  for (const P of soups)
    for (let o = 0; o < P.length; o += 9) {
      if (!(++count & 0x3fff)) yield;
      const f = facing(P, o);
      const c = dot(d, ...f);
      // 서 있는 면은 그림자가 없다. 뒤집힌 삼각형은 도는 방향을 바꿔 모두 한쪽으로 돌게 한다
      if (Math.abs(c) <= 1e-6 * Math.hypot(...f)) continue;
      for (const e of c > 0 ? [0, 3, 6] : [0, 6, 3]) flat.push(dot(u, P[o + e]!, P[o + e + 1]!, P[o + e + 2]!), dot(v, P[o + e]!, P[o + e + 1]!, P[o + e + 2]!), 0);
    }
  if (!flat.length) return 0;
  const Q = Float64Array.from(flat);
  const id = yield* weld(Q, 0);
  // 이웃한 두 삼각형이 서로 반대로 쓴 변은 지워진다. 남은 변이 그림자의 윤곽이고, 도는 수가 0보다 큰 곳이 그림자다
  const net = new Map<number, number>();
  for (let t = 0; t < id.length; t += 3) {
    if (!(t & 0xffff) && t) yield;
    for (let e = 0; e < 3; e++) {
      const [a, b] = [id[t + e]!, id[t + ((e + 1) % 3)]!];
      const way = Q[a * 3]! < Q[b * 3]! ? 1 : -1;
      // 세로 변은 훑는 폭이 없다
      if (Q[a * 3] === Q[b * 3]) continue;
      const key = way > 0 ? a * id.length + b : b * id.length + a;
      net.set(key, (net.get(key) ?? 0) + way);
    }
  }
  const edges = [...net].filter(([, w]) => w).map(([k, w]): Edge => ({ a: Math.floor(k / id.length) * 3, b: (k % id.length) * 3, w, y: 0, l: 0, r: 0 }));
  return yield* swept(edges, Q);
}

interface Edge {
  /** 왼쪽 끝과 오른쪽 끝(Q의 자리) */
  a: number;
  b: number;
  /** 위로 지날 때 늘어나는 겹 수 */
  w: number;
  /** 훑는 자리에서의 높이: 가운데 · 띠의 왼쪽 · 띠의 오른쪽 */
  y: number;
  l: number;
  r: number;
}
/** 변들이 두른 넓이(겹 수가 0보다 큰 곳)를 세로 띠로 나눠 더한다. 띠 안에서 엇갈린 변은 엇갈린 자리에서 또 나눈다 */
function* swept(edges: Edge[], Q: Float64Array): Generator<void, number> {
  edges.sort((p, q) => Q[p.a]! - Q[q.a]!);
  const xs = new Float64Array(edges.length * 2);
  edges.forEach((e, i) => ((xs[i * 2] = Q[e.a]!), (xs[i * 2 + 1] = Q[e.b]!)));
  xs.sort();
  const at = (e: Edge, x: number): number => Q[e.a + 1]! + ((x - Q[e.a]!) * (Q[e.b + 1]! - Q[e.a + 1]!)) / (Q[e.b]! - Q[e.a]!);
  let act: Edge[] = [];
  /** 그 자리에서 그림자의 폭(변들을 그 자리의 차례로 늘어놓는다) */
  const wide = (x: number): number => {
    for (const e of act) e.y = at(e, x);
    act.sort((p, q) => p.y - q.y);
    let [w, from, sum] = [0, 0, 0];
    for (const e of act) {
      if (!w) from = e.y;
      w += e.w;
      if (!w) sum += e.y - from;
    }
    return sum;
  };
  let next = 0;
  let area = 0;
  let work = 0;
  for (let i = 0; i + 1 < xs.length; i++) {
    const [x, y] = [xs[i]!, xs[i + 1]!];
    if (x === y) continue;
    act = act.filter((e) => Q[e.b]! > x);
    while (next < edges.length && Q[edges[next]!.a]! <= x) act.push(edges[next++]!);
    if ((work += act.length + 1) > 2e4) {
      work = 0;
      yield;
    }
    if (y - x < 1e-9 || !act.length) continue;
    const whole = wide((x + y) / 2) * (y - x);
    for (const e of act) [e.l, e.r] = [at(e, x), at(e, y)];
    if (act.every((e, k) => !k || (e.l >= act[k - 1]!.l - 1e-9 && e.r >= act[k - 1]!.r - 1e-9))) {
      area += whole;
      continue;
    }
    // 왼쪽 차례를 오른쪽 차례로 바꾸며 자리를 바꾼 짝이 엇갈린 변이다
    const row = [...act].sort((p, q) => p.l - q.l || p.r - q.r);
    const cuts = [x, y];
    for (let k = 1; k < row.length; k++)
      for (let j = k; j && row[j - 1]!.r > row[j]!.r; j--) {
        const [p, q] = [row[j - 1]!, row[j]!];
        const [f, g] = [q.l - p.l, p.r - q.r];
        if (f + g > 0) cuts.push(x + ((y - x) * f) / (f + g));
        [row[j - 1], row[j]] = [q, p];
        if (!(++work & 0x3fff)) yield;
      }
    cuts.sort((p, q) => p - q);
    for (let k = 1; k < cuts.length; k++) {
      const w = cuts[k]! - cuts[k - 1]!;
      if (w < 1e-9) continue;
      area += wide((cuts[k]! + cuts[k - 1]!) / 2) * w;
      if ((work += act.length) > 2e4) {
        work = 0;
        yield;
      }
    }
  }
  return area;
}
