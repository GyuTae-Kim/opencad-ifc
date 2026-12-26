/**
 * 천장판의 나눔(108차 천장도, 순수 — DOM 없음): 판의 크기와 시작하는 자리를 받아, 천장 한 데의 나눔선과 온 판 · 자른 판의 수와 가장 좁은 조각의 폭을 낸다. 천장을 찾는 것은 ceilingjobs.ts, 넣은 값은 ceilingbook.ts.
 *
 * - 방향: 천장의 둘레에서 가장 긴 줄을 이루는 방향(90°를 하나로 본다)이다. 돌린 건물과 비스듬한 벽이 하나 있는 방에서도 넓은 벽을 따른다. 판의 긴 쪽은 천장의 긴 쪽을 따르고, across면 가로지른다
 * - 가운데 맞춤(mid): 가운데에 줄이 오게 놓은 것과 판이 오게 놓은 것 가운데 가장자리의 조각이 넓은 쪽을 방향마다 고른다. 같으면 줄이다. 방의 귀(corner)는 그 방향으로 본 왼쪽 아래 귀에서 온 판으로 시작한다
 * - 가운데와 귀는 천장의 둘레를 두른 네모의 것이다. ㄱ자 방이면 그 네모에서 잰다
 * - 수: 판 하나의 자리에 천장이 다 차면 온 판, 아니면 이어진 조각마다 자른 판 하나다. 속에 난 구멍(둥근 등)만 있으면 온 판이다. 0.5 mm까지 걸친 것은 걸치지 않은 것이고, 폭이 1 mm가 안 되는 조각은 세지 않는다
 * - 가장 좁은 조각의 폭은 자른 조각마다 판의 두 방향으로 잰 폭 가운데 작은 것의 가장 작은 값이다
 * - 일의 양: 판의 자리 수와, 둘레에 걸친 자리마다 그 곁의 토막의 수
 */
import { nearby } from './checkmath';
import { areaOf, Cover, loopsIn, outlineOf, segsOf, type Segs } from './planarea';
import type { Paced } from './plancut';
import { boxOf, type Box } from './shelf';

export type P2 = [number, number];
/** 판의 크기(m — 긴 쪽과 짧은 쪽을 가리지 않는다)와 시작하는 자리 */
export interface TileAsk {
  w: number;
  h: number;
  start: 'mid' | 'corner';
  across?: boolean;
}
/** 놓은 나눔: u를 따라 w, 그에 수직(왼쪽)으로 h이고, at은 나눔선이 만나는 한 점(도면의 두 축으로 본 자리) */
export interface Grid {
  u: P2;
  w: number;
  h: number;
  at: P2;
}
export interface Tiled {
  grid: Grid;
  whole: number;
  cut: number;
  /** 가장 좁은 조각의 폭(m). 자른 것이 없으면 없다 */
  least?: number;
  /** 나눔선(토막마다 넷) */
  lines: number[];
}

const SNAP = 5e-4;
const SLIP = 1e-3;
/** 한 방향으로 보는 각(도) */
const ALIKE = 0.2;

/** 둘레에서 가장 긴 줄을 이루는 방향. 천장의 긴 쪽이 u이고 오른쪽(곧게 서면 위쪽)을 본다 */
export function wayOf(segs: Segs): P2 {
  const list: { a: number; l: number; d: P2 }[] = [];
  for (const p of loopsIn(segs))
    for (let i = 0; i < p.length; i += 2) {
      const [x, y] = [p[(i + 2) % p.length]! - p[i]!, p[(i + 3) % p.length]! - p[i + 1]!];
      const l = Math.hypot(x, y);
      if (l > 1e-6) list.push({ a: ((((Math.atan2(y, x) * 180) / Math.PI) % 90) + 90) % 90, l, d: [x / l, y / l] });
    }
  if (!list.length) return [1, 0];
  // 0.1°마다 모아 이웃한 칸까지 더한다: 변이 많은 둘레에서도 짝마다 견주지 않는다
  const bins = new Map<number, number>();
  for (const { a, l } of list) ((k) => bins.set(k, (bins.get(k) ?? 0) + l))(Math.round(a * 10) % 900);
  const near = (k: number): number => [-1, 0, 1].reduce((s, d) => s + (bins.get((k + d + 900) % 900) ?? 0), 0);
  const [top] = [...bins.keys()].sort((a, b) => near(b) - near(a) || a - b);
  const best = list.filter(({ a }) => ((g) => Math.min(g, 90 - g) <= ALIKE)(Math.abs(a - top! / 10))).reduce((m, e) => (e.l > m.l ? e : m));
  const facing = ([x, y]: P2): P2 => (x > 1e-9 || (Math.abs(x) <= 1e-9 && y > 0) ? [x, y] : [0 - x, 0 - y]);
  const [p, q] = [facing(best.d), facing([0 - best.d[1], best.d[0]])];
  const long = (d: P2): number => ((b) => b[2] - b[0])(boxOf(turned(segs, d)));
  const [a, b] = [long(p), long(q)];
  // 정사각형이면 도면의 가로에 가까운 쪽
  return Math.abs(a - b) > 1e-3 ? (a > b ? p : q) : p[0] >= q[0] ? p : q;
}
/** 도면의 점들을 u와 그 왼쪽으로 본 자리로 */
export const turned = (p: readonly number[], [x, y]: Readonly<P2>): number[] => p.map((v, i) => (i % 2 ? v * x - p[i - 1]! * y : v * x + p[i + 1]! * y));
const back = (p: readonly number[], [x, y]: Readonly<P2>): number[] => p.map((v, i) => (i % 2 ? p[i - 1]! * y + v * x : v * x - p[i + 1]! * y));
/** 폭 l을 w씩 나누고 남은 몫(다 차면 w) */
const rest = (l: number, w: number): number => ((r) => (r < SNAP || r > w - SNAP ? w : r))(((l % w) + w) % w);

/** 천장 한 데에 나눔을 놓는다. ground는 도면의 둘레 */
export function gridOn(ground: Segs, { w, h, start, across }: TileAsk): Grid {
  const u = wayOf(ground);
  const [x0, y0, x1, y1] = boxOf(turned(ground, u));
  const [long, short] = [Math.max(w, h), Math.min(w, h)];
  const [a, b] = across ? [short, long] : [long, short];
  const from = (p: number, q: number, size: number): number => {
    if (start === 'corner') return p;
    const l = q - p;
    // 판 하나보다 좁으면 가르지 않는다
    return l <= size + SNAP || rest((l - size) / 2, size) > rest(l / 2, size) + SNAP ? (p + q - size) / 2 : (p + q) / 2;
  };
  return { u, w: a, h: b, at: [from(x0, x1, a), from(y0, y1, b)] };
}

/** 토막이 네모의 속을 지나는지 */
function crosses(s: Segs, i: number, [x0, y0, x1, y1]: Box): boolean {
  let [lo, hi] = [0, 1];
  for (const [p, d, a, b] of [[s[i]!, s[i + 2]! - s[i]!, x0, x1], [s[i + 1]!, s[i + 3]! - s[i + 1]!, y0, y1]] as const) {
    if (Math.abs(d) < 1e-12) {
      if (p <= a || p >= b) return false;
      continue;
    }
    const [t0, t1] = [(a - p) / d, (b - p) / d];
    [lo, hi] = [Math.max(lo, Math.min(t0, t1)), Math.min(hi, Math.max(t0, t1))];
  }
  return hi > lo;
}

/** 판 하나의 자리에서 남은 조각: 둘레(바깥 고리와 속의 구멍 — 도형의 좌표), 상자, 넓이, 온 판인지 */
export interface Bit {
  loops: number[][];
  box: Box;
  area: number;
  whole: boolean;
}
/** 토막이 자리 c에 걸치는지(0.5 mm까지 걸친 것은 아니다) */
export const cutsAt = (segs: Segs, k: number, [a, b, c, d]: Box): boolean => crosses(segs, k, [a + SNAP, b + SNAP, c - SNAP, d - SNAP]);
/**
 * 도형(segs — 속이 왼쪽)에서 판 하나의 자리 c에 든 조각들. 자리에 걸친 토막이 모두 판과 나란하면(대개의 벽과 천장) 만나는 줄로 나눈 칸마다 속인지 물어 잇고(109차 — 블록은 벽마다 수백 장이다), 비스듬한 것이 있으면 도형 셈이다.
 * 속에 난 구멍만 있으면 온 판이고 폭이 1 mm가 안 되는 조각은 뺀다. 셈하지 못하면 null
 */
export function* trimmed(segs: Segs, c: Box): Paced<Bit[] | null> {
  const [w, h] = [c[2] - c[0], c[3] - c[1]];
  const near: Segs = [];
  nearby(segs, [c[0] - SLIP, c[1] - SLIP, c[2] + SLIP, c[3] + SLIP], near, [c[0], c[1]]);
  let square = true;
  const [xs, ys]: [number[], number[]] = [[], []];
  for (let i = 0; i + 3 < near.length; i += 4) {
    if (!crosses(near, i, [0, 0, w, h])) continue;
    const [p, q, r, s] = [near[i]!, near[i + 1]!, near[i + 2]!, near[i + 3]!];
    if (Math.abs(p - r) < 1e-6) xs.push(p);
    else if (Math.abs(q - s) < 1e-6) ys.push(q);
    else square = false;
  }
  const out: Bit[] = [];
  /** 조각 하나를 넣는다. rim은 바깥 고리, holes는 그 속의 구멍들(자리의 왼쪽 아래에서) */
  const put = (rim: number[], holes: number[][], area: number): void => {
    const box = boxOf(rim);
    if (Math.min(box[2] - box[0], box[3] - box[1]) < SLIP || area < 1e-6) return;
    // 온 판: 상자가 판과 1 mm 안에서 같고 네 귀가 다 있고 둘레가 판의 가를 1 mm 넘게 벗어나지 않는다(가에서 1 mm 안까지 온 구멍은 따낸 것이다)
    const p = Array.from({ length: rim.length / 2 }, (_, k): P2 => [rim[k * 2]!, rim[k * 2 + 1]!]);
    const full = Math.max(box[0], box[1], w - box[2], h - box[3]) < SLIP && [[0, 0], [w, 0], [w, h], [0, h]].every(([x, y]) => p.some((q) => Math.hypot(q[0] - x!, q[1] - y!) < 2 * SLIP)) && p.every(([x, y]) => Math.min(x, w - x, y, h - y) < SLIP);
    const whole = full && !holes.some((o) => ((b) => Math.min(b[0], b[1], w - b[2], h - b[3]) < SLIP)(boxOf(o)));
    const go = (l: readonly number[]): number[] => l.map((v, i) => v + c[i % 2]!);
    out.push({ loops: [rim, ...holes].map(go), box: go(box) as Box, area, whole });
  };
  const sorted = (loops: readonly number[][]): void => {
    const all = loops.map((l) => ({ l, a: areaOf(segsOf(l)) }));
    for (const { l, a } of all) {
      if (a <= 0) continue;
      const own = new Cover(segsOf(l));
      const holes = all.filter((o) => o.a < 0 && own.has((o.l[0]! + o.l[2]!) / 2 + 1e-7, (o.l[1]! + o.l[3]!) / 2 + 1e-7));
      put(l, holes.map((o) => o.l), a + holes.reduce((s, o) => s + o.a, 0));
    }
  };
  if (!square) {
    const got = yield* outlineOf([segsOf([0, 0, w, 0, w, h, 0, h]), near], (has) => has(0) && has(1));
    if (!got) return null;
    sorted(loopsIn(got));
    return out;
  }
  // 가에서 1 mm 안의 줄은 가다
  const lined = (l: number[], most: number): number[] => [0, ...l.filter((v) => v > SLIP && v < most - SLIP).sort((a, b) => a - b).filter((v, i, all) => !i || v - all[i - 1]! > 1e-7), most];
  const [X, Y] = [lined(xs, w), lined(ys, h)];
  const inside = new Cover(near);
  const [nx, ny] = [X.length - 1, Y.length - 1];
  const on = Array.from({ length: nx * ny }, (_, k) => inside.has((X[k % nx]! + X[(k % nx) + 1]!) / 2, (Y[Math.floor(k / nx)]! + Y[Math.floor(k / nx) + 1]!) / 2));
  if (on.every(Boolean)) return put([0, 0, w, 0, w, h, 0, h], [], w * h), out;
  // 남은 칸들의 둘레: 이웃이 빈 변만
  const rims: Segs = [];
  const has = (i: number, j: number): boolean => i >= 0 && j >= 0 && i < nx && j < ny && on[j * nx + i]!;
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      if (!has(i, j)) continue;
      const [a, b, p, q] = [X[i]!, Y[j]!, X[i + 1]!, Y[j + 1]!];
      if (!has(i, j - 1)) rims.push(a, b, p, b);
      if (!has(i + 1, j)) rims.push(p, b, p, q);
      if (!has(i, j + 1)) rims.push(p, q, a, q);
      if (!has(i - 1, j)) rims.push(a, q, a, b);
    }
  sorted(loopsIn(rims));
  return out;
}

/** 나눔선과 판의 수. 셈하지 못하면 null */
export function* tilesOn(ground: Segs, grid: Grid): Paced<Tiled | null> {
  const { u, w, h, at } = grid;
  const own = turned(ground, u);
  const inside = new Cover(own);
  const [x0, y0, x1, y1] = boxOf(own);
  const [i0, j0, i1, j1] = [Math.floor((x0 - at[0]) / w + SNAP), Math.floor((y0 - at[1]) / h + SNAP), Math.ceil((x1 - at[0]) / w - SNAP), Math.ceil((y1 - at[1]) / h - SNAP)];
  const cell = (i: number, j: number): Box => [at[0] + i * w, at[1] + j * h, at[0] + (i + 1) * w, at[1] + (j + 1) * h];
  const shrunk = ([a, b, c, d]: Box): Box => [a + SNAP, b + SNAP, c - SNAP, d - SNAP];
  /** 둘레가 속을 지나는 자리들 */
  const met = new Set<number>();
  const wide = i1 - i0 + 1;
  for (let k = 0; k + 3 < own.length; k += 4) {
    const b = boxOf(own.slice(k, k + 4));
    for (let i = Math.max(i0, Math.floor((b[0] - at[0]) / w)); i <= Math.min(i1 - 1, Math.floor((b[2] - at[0]) / w)); i++)
      for (let j = Math.max(j0, Math.floor((b[1] - at[1]) / h)); j <= Math.min(j1 - 1, Math.floor((b[3] - at[1]) / h)); j++) if (crosses(own, k, shrunk(cell(i, j)))) met.add((j - j0) * wide + i - i0);
  }
  let [whole, cut, least] = [0, 0, Infinity];
  for (let j = j0; j < j1; j++) {
    yield;
    for (let i = i0; i < i1; i++) {
      const c = cell(i, j);
      if (!met.has((j - j0) * wide + i - i0)) {
        if (inside.has((c[0] + c[2]) / 2, (c[1] + c[3]) / 2)) whole++;
        continue;
      }
      const bits = yield* trimmed(own, c);
      if (!bits) return null;
      for (const { whole: full, box: [a, b, d, e] } of bits) full ? whole++ : (cut++, (least = Math.min(least, d - a, e - b)));
    }
  }
  // 나눔선: 줄마다 둘레와 만나는 자리의 사이에서 속인 것만
  const lines: number[] = [];
  const draw = (k: 0 | 1, c: number): void => {
    const cross: number[] = [];
    for (let i = 0; i + 3 < own.length; i += 4) {
      const [p, q] = [own[i + k]! - c, own[i + 2 + k]! - c];
      if (p > 0 !== q > 0) cross.push(own[i + 1 - k]! + ((own[i + 3 - k]! - own[i + 1 - k]!) * p) / (p - q));
    }
    cross.sort((a, b) => a - b);
    for (let i = 0; i + 1 < cross.length; i++) {
      const [a, b] = [cross[i]!, cross[i + 1]!];
      if (b - a < SLIP || !inside.has(...((k ? [(a + b) / 2, c] : [c, (a + b) / 2]) as P2))) continue;
      lines.push(...back(k ? [a, c, b, c] : [c, a, c, b], u));
    }
  };
  for (let i = i0 + 1; i < i1; i++) draw(0, at[0] + i * w + 1e-6);
  for (let j = j0 + 1; j < j1; j++) draw(1, at[1] + j * h + 1e-6);
  return { grid, whole, cut, ...(cut ? { least } : {}), lines };
}

/** 기구가 판에서 비킨 거리(두 방향, m): 판만 한 것까지는 판의 한가운데에서, 두 판에 걸치는 것은 나눔선에서 잰다. rim은 위에서 본 둘레 */
export function strayOf({ u, w, h, at }: Grid, rim: Segs): P2 {
  const [x0, y0, x1, y1] = boxOf(turned(rim, u));
  return ([[x0, x1, w, at[0]], [y0, y1, h, at[1]]] as const).map(([a, b, size, from]) => {
    const n = Math.max(1, Math.round((b - a) / size));
    const t = ((a + b) / 2 - from) / size - (n % 2 ? 0.5 : 0);
    return Math.abs(t - Math.round(t)) * size;
  }) as P2;
}
