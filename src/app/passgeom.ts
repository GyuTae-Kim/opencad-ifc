/**
 * 관통 자리의 셈(순수, DOM 없음 — 47차): 곧은 관·덕트 하나가 벽·바닥 같은 부재 하나의 나란한 두 넓은 면을 다 지나는지와, 그 자리의 크기·각·구멍.
 *
 * - 부재의 겉을 「같은 쪽을 보는 면들」(Family)로 묶고, 그 안에서 한 평면에 놓인 것끼리 층(Level)으로 둔다. 관을 그 평면들에서 잘라 단면을 얻고,
 *   안으로 드는 면과 밖으로 나는 면을 차례로 짝지으면 그 사이가 부재의 두께다. 자세는 가리지 않는다(돌린 벽·기운 슬래브도 자기 면의 방향으로 본다)
 * - 단면이 그 면의 안에 있어야 지난 것이다: 면에 덮였거나(구멍이 없다), 덮이지 않은 자리도 면이 사방을 둘러쌌다(구멍). 아니면 모서리를 스친 것이다.
 *   문 자리처럼 가장자리까지 트인 개구부는 둘러싸지 않으므로, 파일에 개구부가 적힌 부재에서 반 바퀴 넘게 둘러싼 자리는 확실하지 않음으로 준다
 * - 두 면 사이가 면의 폭보다 길면 넓은 두 면이 아니다: 벽 속을 따라가는 관이 벽의 두 끝면을 지나는 것이다(나란히 묻힘)
 * - 구멍이 있는지는 간섭 찾기와 같은 셈(clashOf, 3 mm)으로 정한다. 견주는 것은 관의 겉 고리로 만든 기둥이라 속 빈 얇은 덕트도 덩어리로 본다
 * - 가를 수 없는 것은 까닭과 함께 「확실하지 않음」으로 준다. 여기 적은 값(면의 폭의 세 배, 방향의 어긋남 1/1000)은 스스로 정한 것이다
 *
 * 구멍 요청(48차): 부재에 낼 구멍의 자리로 적은 상자나 원기둥이다. 부재와는 관과 같은 셈으로 보되(plotsOf), 요청은 짧고 넓적해 관처럼 축이 없으므로
 * 닿은 면 가운데 가장 넓은 면의 방향으로만 본다. 관과는 두 면 사이의 관 기둥이 요청 안에 드는지로 본다(fitOf)
 *
 * 여러 관을 담는 네모(50차 — 묶는 셈은 passjoin.ts): 관마다 지난 두 면과 그 자리의 단면(Cut)을 함께 주고, 묶은 네모는 그만한 덕트 하나가 같은 두 면을 곧게 지나는 것으로 본다(boxThrough)
 */
import { BoxTree, clashOf, corner, inside, shapeOf, treeOf, type Clash, type Shape, type Solid, type Soup } from './clashgeom';
import { gapOf } from './gapgeom';
import { capped } from './shellcap';

export type V3 = [number, number, number];
export type P2 = [number, number];

/** 좌표의 반올림으로 보는 어긋남(m) — 간섭 찾기의 최소 깊이와 같다 */
const LEAST = 0.003;
/** 구멍의 여유를 재는 한도(m). 이보다 넓으면 넓다고만 적는다 */
export const WIDEST = 1;
/** 면의 폭보다 길지만 이 배수까지는 가를 수 없는 것으로 둔다(기초 보를 가로지르는 관) */
const THICK = 3;
const FAMILIES = 64;
/** 판의 두께를 어림한 값이 최소 깊이의 이 배수를 넘으면 얇은 껍질이 아니다: 이음 테두리처럼 두꺼운 데가 섞인 덕트까지는 셈해 본다 */
const SOLID = 4;

const dot = (a: ArrayLike<number>, b: ArrayLike<number>): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const soupsOf = (s: Shape): Soup[] => (s.sheet ? [...s.solids, s.sheet] : s.solids);

// ───────────────────────── 평면 위의 볼록 다각형(시계 반대) ─────────────────────────

/** 볼록 껍질. 이웃을 잇는 선에서 slack 안에 있는 점은 뺀다 */
export function hull(points: readonly P2[], slack = 1e-5): P2[] {
  const list = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o: P2, a: P2, b: P2): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const side = (all: readonly P2[]): P2[] => {
    const out: P2[] = [];
    for (const p of all) {
      while (out.length > 1 && turn(out.at(-2)!, out.at(-1)!, p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  // 같은 점이 끝자리만 다르게 둘 들어오면 서로를 이웃으로 보아 둘 다 빠지므로 하나만 남긴다
  const round = [...side(list), ...side(list.reverse())].filter((p, i, all) => Math.hypot(p[0] - all[(i + 1) % all.length]![0], p[1] - all[(i + 1) % all.length]![1]) > slack);
  const out: P2[] = [];
  round.forEach((p, i) => {
    const [a, b] = [out.at(-1) ?? round.at(-1)!, round[(i + 1) % round.length]!];
    if (Math.abs(turn(a, b, p)) > slack * Math.hypot(b[0] - a[0], b[1] - a[1])) out.push(p);
  });
  return out;
}

/** 반평면 a·x + b·y ≤ c로 자른다 */
function half(P: readonly P2[], a: number, b: number, c: number): P2[] {
  const out: P2[] = [];
  P.forEach((p, i) => {
    const q = P[(i + 1) % P.length]!;
    const [d, e] = [a * p[0] + b * p[1] - c, a * q[0] + b * q[1] - c];
    if (d <= 0) out.push(p);
    if (d < 0 !== e < 0 && d !== e) out.push([p[0] + ((q[0] - p[0]) * d) / (d - e), p[1] + ((q[1] - p[1]) * d) / (d - e)]);
  });
  return out;
}

/** 변마다의 바깥 반평면 [a, b, c] */
export const sidesOf = (P: readonly P2[]): V3[] =>
  P.map((p, i) => {
    const q = P[(i + 1) % P.length]!;
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const [a, b] = [(q[1] - p[1]) / l, (p[0] - q[0]) / l];
    return [a, b, a * p[0] + b * p[1]];
  });

/** 모든 변을 by만큼 들인 것(없어지면 빈 목록) */
function inset(P: readonly P2[], by: number): P2[] {
  let out = [...P];
  for (const [a, b, c] of sidesOf(P)) out = half(out, a, b, c - by);
  return out;
}

/** 넓이와 무게 중심 */
function middle(P: readonly P2[]): { area: number; c: P2 } {
  const o = P[0]!;
  let [area, x, y] = [0, 0, 0];
  for (let i = 1; i + 1 < P.length; i++) {
    const [p, q] = [P[i]!, P[i + 1]!];
    const s = ((p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0])) / 2;
    area += s;
    x += (s * (p[0] + q[0] - 2 * o[0])) / 3;
    y += (s * (p[1] + q[1] - 2 * o[1])) / 3;
  }
  return { area, c: area ? [o[0] + x / area, o[1] + y / area] : o };
}

/** 점이 다각형 밖으로 나간 만큼(안이면 음수) */
export const outside = (S: readonly V3[], p: P2): number => S.reduce((m, [a, b, c]) => Math.max(m, a * p[0] + b * p[1] - c), -Infinity);
const alike = (P: readonly P2[], Q: readonly P2[], slack = LEAST): boolean => {
  const [s, t] = [sidesOf(P), sidesOf(Q)];
  return P.every((p) => outside(t, p) <= slack) && Q.every((p) => outside(s, p) <= slack);
};
const moved = (P: readonly P2[], x: number, y: number): P2[] => P.map((p) => [p[0] + x, p[1] + y]);

/** 넓이가 가장 작은 네모. 폭은 가로축(첫째 좌표)에 가까운 변이고, turn은 그 변이 가로축에서 돌아간 각(도, 0~45) */
export function boxOf(P: readonly P2[]): { w: number; h: number; e: P2; turn: number } {
  let best = { area: Infinity, w: 0, h: 0, e: [1, 0] as P2 };
  for (const [a, b] of sidesOf(P)) {
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, y] of P) {
      const [s, t] = [-b * x + a * y, a * x + b * y];
      [x0, x1, y0, y1] = [Math.min(x0, s), Math.max(x1, s), Math.min(y0, t), Math.max(y1, t)];
    }
    const area = (x1 - x0) * (y1 - y0);
    // 네모의 네 변은 넓이가 같다. 끝자리에 휘둘리지 않게 먼저 본 것을 둔다
    if (area < best.area * (1 - 1e-9)) best = { area, w: x1 - x0, h: y1 - y0, e: [-b, a] };
  }
  let { w, h, e } = best;
  if (Math.abs(e[0]) < Math.abs(e[1])) [w, h, e] = [h, w, [-e[1], e[0]]];
  return { w, h, e, turn: (Math.asin(Math.min(1, Math.abs(e[1]))) * 180) / Math.PI };
}

// ───────────────────────── 부재의 면 ─────────────────────────

interface Level {
  z: number;
  area: number;
  /** 부재의 살이 있는 쪽: 1이면 z가 커지는 쪽(드는 면), -1이면 작아지는 쪽(나는 면) */
  way: 1 | -1;
  /** 닫히지 않은 형상의 면이 들었다 */
  open: boolean;
  /** 삼각형마다 여섯 수(면 위의 좌표) */
  T: Float64Array;
  /** 세계 좌표의 상자 */
  box: Float64Array;
  tree: BoxTree | null;
}
interface Family {
  /** 부재에서의 차례 */
  id: number;
  n: V3;
  /** 면 위의 두 축: 벽이면 가로와 세로(위쪽), 바닥이면 모형의 X쪽과 Y쪽 */
  u: V3;
  v: V3;
  levels: Level[];
}

export function axesOf(n: V3): [V3, V3] {
  const flat = Math.abs(n[2]) > Math.SQRT1_2;
  const u = flat ? unit([1 - n[0] * n[0], -n[0] * n[1], -n[0] * n[2]]) : unit([-n[1], n[0], 0]);
  const v = cross(n, u);
  return [u, v];
}

/** 부재의 겉을 방향과 평면으로 묶는다. 넓은 삼각형부터 보아 방향이 64개를 넘으면 자잘한 것은 버린다 */
const known = new WeakMap<Shape, Family[]>();
function* facesOf(s: Shape): Generator<void, Family[]> {
  const had = known.get(s);
  if (had) return had;
  const soups = soupsOf(s);
  const list: { s: Soup; t: number; area: number }[] = [];
  for (const x of soups)
    for (let t = 0; t < x.n; t++) {
      if (!x.N[t * 3] && !x.N[t * 3 + 1] && !x.N[t * 3 + 2]) continue;
      const [a, b, c] = [corner(x.P, t * 9), corner(x.P, t * 9 + 3), corner(x.P, t * 9 + 6)];
      list.push({ s: x, t, area: Math.hypot(...cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]])) / 2 });
      if (!(list.length & 0x3fff)) yield;
    }
  list.sort((a, b) => b.area - a.area);
  yield;
  const found: { n: V3; own: { s: Soup; t: number; area: number; z: number; way: 1 | -1 }[] }[] = [];
  let work = 0;
  for (const x of list) {
    if (!(++work & 0xfff)) yield;
    const m = corner(x.s.N, x.t * 3);
    const at = (n: V3, k: number): number => dot(n, x.s.P.subarray(x.t * 9 + k * 3, x.t * 9 + k * 3 + 3));
    // 1/1000 라디안(높이 3 m에서 3 mm) 안이면 나란하다. 작은 삼각형은 좌표의 반올림으로 더 기울 수 있어, 세 점이 한 높이면 받는다
    let f = found.find(({ n }) => {
      const c = Math.abs(dot(n, m));
      return c > 1 - 5e-7 || (c > 0.999 && Math.abs(at(n, 0) - at(n, 1)) < 2e-4 && Math.abs(at(n, 0) - at(n, 2)) < 2e-4);
    });
    if (!f) {
      if (found.length >= FAMILIES) continue;
      found.push((f = { n: m, own: [] }));
    }
    f.own.push({ ...x, z: (at(f.n, 0) + at(f.n, 1) + at(f.n, 2)) / 3, way: dot(f.n, m) > 0 ? -1 : 1 });
  }
  const out: Family[] = [];
  for (const { n, own } of found) {
    yield;
    const [u, v] = axesOf(n);
    const levels: Level[] = [];
    for (const way of [1, -1] as const) {
      const mine = own.filter((x) => x.way === way).sort((a, b) => a.z - b.z);
      for (let i = 0; i < mine.length; ) {
        const from = i;
        while (i < mine.length && mine[i]!.z - mine[from]!.z <= LEAST) i++;
        const part = mine.slice(from, i);
        const T = new Float64Array(part.length * 6);
        const box = new Float64Array([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
        let [area, z] = [0, 0];
        part.forEach((x, k) => {
          area += x.area;
          z += x.z * x.area;
          for (let q = 0; q < 3; q++) {
            const p = corner(x.s.P, x.t * 9 + q * 3);
            T[k * 6 + q * 2] = dot(u, p);
            T[k * 6 + q * 2 + 1] = dot(v, p);
            for (let e = 0; e < 3; e++) {
              box[e] = Math.min(box[e]!, p[e]!);
              box[e + 3] = Math.max(box[e + 3]!, p[e]!);
            }
          }
        });
        levels.push({ z: z / area, area, way, open: part.some((x) => x.s === s.sheet), T, box, tree: null });
      }
    }
    out.push({ id: out.length, n, u, v, levels: levels.sort((a, b) => a.z - b.z) });
  }
  known.set(s, out);
  return out;
}

function* planTree(l: Level): Generator<void, BoxTree> {
  if (l.tree) return l.tree;
  const n = l.T.length / 6;
  const B = new Float64Array(n * 6);
  for (let t = 0; t < n; t++)
    for (let k = 0; k < 2; k++) {
      const [a, b, c] = [l.T[t * 6 + k]!, l.T[t * 6 + k + 2]!, l.T[t * 6 + k + 4]!];
      B[t * 6 + k] = Math.min(a, b, c);
      B[t * 6 + k + 3] = Math.max(a, b, c);
    }
  return (l.tree = yield* BoxTree.grow(n, B));
}
const tri = (l: Level, t: number): [P2, P2, P2] => [0, 2, 4].map((k) => [l.T[t * 6 + k]!, l.T[t * 6 + k + 1]!]) as [P2, P2, P2];

/** 면이 점을 둘러싼 만큼(한 바퀴 = 1): 삼각형마다 점에서 본 각의 구간을 모은다(점은 면 밖) */
function ringed(l: Level, p: P2): number {
  const { box } = l.tree!;
  if (p[0] <= box[0]! || p[0] >= box[3]! || p[1] <= box[1]! || p[1] >= box[4]!) return 0;
  const arcs: P2[] = [];
  for (let t = 0; t < l.T.length; t += 6) {
    const [a, b, c] = [0, 2, 4].map((k) => Math.atan2(l.T[t + k + 1]! - p[1], l.T[t + k]! - p[0])) as V3;
    const by = (x: number): number => (x - a > Math.PI ? x - a - 2 * Math.PI : x - a < -Math.PI ? x - a + 2 * Math.PI : x - a);
    const from = Math.min(0, by(b), by(c));
    const wide = Math.max(0, by(b), by(c)) - from;
    if (wide > Math.PI) return 1;
    const at = (a + from + 4 * Math.PI) % (2 * Math.PI);
    arcs.push([at, at + wide]);
    if (at + wide > 2 * Math.PI) arcs.push([at - 2 * Math.PI, at + wide - 2 * Math.PI]);
  }
  arcs.sort((a, b) => a[0] - b[0]);
  let [to, bare] = [0, 0];
  for (const [a, b] of arcs) {
    if (a > to + 1e-3) bare += a - to;
    if (b > to) to = b;
  }
  bare += Math.max(0, 2 * Math.PI - 1e-3 - to);
  return bare ? 1 - bare / (2 * Math.PI) : 1;
}

interface Look {
  /** 면에 덮인 비율 */
  cover: number;
  /** 덮이지 않은 데가 면의 밖으로 나갔는지, 가장자리까지 트인 개구부에 들었는지 */
  edge: boolean;
  brim: boolean;
}
/** 단면이 면에 놓인 꼴. 그 자리에 면이 없으면 null. holed는 부재에 개구부가 적혔는지. dense면 모서리만이 아니라 변의 사이도 본다(관을 여럿 담은 네모는 두 관 사이에서 면이 끊길 수 있다 — 50차) */
function* lookAt(l: Level, P: readonly P2[], holed: boolean, dense = false): Generator<void, Look | null> {
  const { c } = middle(P);
  const small = inset(P, LEAST);
  const Q = small.length > 2 ? small : P;
  const tree = yield* planTree(l);
  const S = sidesOf(Q);
  const range = Q.reduce(([x0, y0, , x1, y1], [x, y]) => [Math.min(x0!, x), Math.min(y0!, y), 0, Math.max(x1!, x), Math.max(y1!, y), 0], [Infinity, Infinity, 0, -Infinity, -Infinity, 0]);
  const near = tree.hits(range);
  let covered = 0;
  for (const t of near) {
    let part: P2[] = tri(l, t);
    for (const [a, b, d] of S) if (part.length) part = half(part, a, b, d);
    if (part.length > 2) covered += Math.abs(middle(part).area);
  }
  yield;
  const cover = Math.min(1, covered / middle(Q).area);
  let brim = false;
  /** 구멍 안인지 */
  const within = (p: P2): boolean => {
    const part = ringed(l, p);
    if (part < 1 && holed && part > 0.525) brim = true;
    return part === 1 || (holed && part > 0.525);
  };
  if (cover < 1e-6) return within(c) ? { cover: 0, edge: false, brim } : null;
  if (cover > 0.999) return { cover: 1, edge: false, brim };
  const on = (p: P2): boolean =>
    near.some((t) => {
      const [a, b, d] = tri(l, t);
      const s = [a, b, d].map((q, i, all) => (all[(i + 1) % 3]![0] - q[0]) * (p[1] - q[1]) - (all[(i + 1) % 3]![1] - q[1]) * (p[0] - q[0]));
      return s.every((x) => x >= -1e-9) || s.every((x) => x <= 1e-9);
    });
  const step = Math.max(1, Math.floor(Q.length / 16));
  let edge = false;
  for (const p of dense ? dotted(Q) : Q.filter((_, i) => i % step === 0)) {
    if (dense) yield;
    if ((edge = !on(p) && !within(p))) break;
  }
  return { cover, edge, brim };
}

/** 그 자리에서 면의 폭(m): 가로와 세로로 그은 선 위에서 가장 긴 살의 길이 가운데 짧은 것. 벽의 끝면·방을 두른 벽의 윗면은 벽 두께만큼이다 */
function* widthAt(l: Level, c: P2): Generator<void, number> {
  const tree = yield* planTree(l);
  let least = Infinity;
  for (const k of [0, 1]) {
    const o = 1 - k;
    const line = [-Infinity, -Infinity, 0, Infinity, Infinity, 0];
    line[o] = line[o + 3] = c[o]!;
    const parts: P2[] = [];
    for (const t of tree.hits(line)) {
      const at: number[] = [];
      tri(l, t).forEach((p, i, all) => {
        const q = all[(i + 1) % 3]!;
        const [d, e] = [p[o]! - c[o]!, q[o]! - c[o]!];
        if (d > 0 !== e > 0) at.push(p[k]! + ((q[k]! - p[k]!) * d) / (d - e));
      });
      if (at.length > 1) parts.push([Math.min(...at), Math.max(...at)]);
    }
    parts.sort((a, b) => a[0] - b[0]);
    let [most, from, to] = [0, NaN, -Infinity];
    for (const [a, b] of parts) {
      if (a > to + 1e-4) from = a;
      to = Math.max(to, b);
      most = Math.max(most, to - from);
    }
    least = Math.min(least, most);
  }
  return least;
}

// ───────────────────────── 관 ─────────────────────────

/** 평면 n·x = z로 자른 관의 겉 고리들(볼록 껍질, u·v 좌표). 안쪽 고리는 빼고 넓은 것부터 */
function slice(soups: readonly Soup[], n: V3, u: V3, v: V3, z: number): P2[][] {
  const pts: P2[] = [];
  for (const { P } of soups)
    for (let o = 0; o < P.length; o += 9) {
      const h = [0, 3, 6].map((k) => n[0] * P[o + k]! + n[1] * P[o + k + 1]! + n[2] * P[o + k + 2]! - z) as V3;
      if (h[0] > 0 === h[1] > 0 && h[1] > 0 === h[2] > 0) continue;
      for (let i = 0; i < 3; i++) {
        const j = (i + 1) % 3;
        if (h[i]! > 0 === h[j]! > 0) continue;
        const f = h[i]! / (h[i]! - h[j]!);
        const x = [0, 1, 2].map((k) => P[o + i * 3 + k]! + (P[o + j * 3 + k]! - P[o + i * 3 + k]!) * f);
        pts.push([dot(u, x), dot(v, x)]);
      }
    }
  // 자른 선분(점 둘씩)을 같은 자리의 끝끼리 잇는다
  const up = pts.map((_, i) => i - (i % 2));
  const root = (i: number): number => {
    while (up[i] !== i) i = up[i] = up[up[i]!]!;
    return i;
  };
  // 1 µm 칸에 담아 이웃한 칸끼리만 본다
  const cells = new Map<string, number>();
  pts.forEach((p, i) => {
    const [x, y] = [Math.round(p[0] * 1e6), Math.round(p[1] * 1e6)];
    for (let q = 0; q < 9; q++) {
      const j = cells.get(`${x + (q % 3) - 1} ${y + Math.floor(q / 3) - 1}`);
      if (j !== undefined) up[root(i)] = root(j);
    }
    cells.set(`${x} ${y}`, i);
  });
  const by = new Map<number, P2[]>();
  pts.forEach((p, i) => {
    const r = root(i);
    (by.get(r) ?? by.set(r, []).get(r)!).push(p);
  });
  const rings = [...by.values()].map((p) => hull(p)).filter((p) => p.length > 2).map((P) => ({ P, ...middle(P) })).sort((a, b) => b.area - a.area);
  const out: { P: P2[]; S: V3[] }[] = [];
  for (const { P, c } of rings) if (!out.some(({ S }) => outside(S, c) < 0)) out.push({ P, S: sidesOf(P) });
  return out.map((x) => x.P);
}

/** 관의 점들이 그 방향으로 차지한 구간 */
function reachOf(soups: readonly Soup[], n: V3): P2 {
  let [lo, hi] = [Infinity, -Infinity];
  for (const { P } of soups)
    for (let o = 0; o < P.length; o += 3) {
      const h = n[0] * P[o]! + n[1] * P[o + 1]! + n[2] * P[o + 2]!;
      if (h < lo) lo = h;
      if (h > hi) hi = h;
    }
  return [lo, hi];
}

/** 곧은 관의 축과, 그에 수직인 단면. 곧지 않으면 null */
export interface Spine {
  d: V3;
  u: V3;
  v: V3;
  lo: number;
  hi: number;
  P: P2[];
}
const spines = new WeakMap<Shape, { it: Spine | null }>();
export function spineOf(s: Shape): Spine | null {
  let had = spines.get(s);
  if (!had) spines.set(s, (had = { it: findSpine(soupsOf(s)) }));
  return had.it;
}
function findSpine(soups: readonly Soup[]): Spine | null {
  // 옆면의 법선은 모두 축에 수직이다: 넓이로 무게를 준 (n·d)²의 합이 가장 작은 방향. 끝면은 처음 답을 얻은 뒤 빼고 다시 푼다
  let d: V3 | null = null;
  for (let step = 0; step < 3; step++) {
    const M = [0, 0, 0, 0, 0, 0];
    for (const { P, N, n } of soups)
      for (let t = 0; t < n; t++) {
        const m = corner(N, t * 3);
        if (d && Math.abs(dot(m, d)) > 0.3) continue;
        const [a, b, c] = [corner(P, t * 9), corner(P, t * 9 + 3), corner(P, t * 9 + 6)];
        const w = Math.hypot(...cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]));
        [[0, 0], [1, 1], [2, 2], [0, 1], [0, 2], [1, 2]].forEach(([i, j], k) => (M[k]! += w * m[i!]! * m[j!]!));
      }
    d = leastAxis(M);
  }
  if (!d) return null;
  const [u, v] = axesOf(d);
  const [lo, hi] = reachOf(soups, d);
  const cuts = [0.1, 0.5, 0.9].map((f) => slice(soups, d, u, v, lo + (hi - lo) * f));
  if (cuts.some((c) => c.length !== 1 || !alike(c[0]!, cuts[0]![0] ?? []))) return null;
  return { d, u, v, lo, hi, P: cuts[1]![0]! };
}
/** 대칭 행렬 [xx, yy, zz, xy, xz, yz]의 가장 작은 고윳값의 방향(야코비 돌리기) */
function leastAxis(M: readonly number[]): V3 {
  const A = [[M[0]!, M[3]!, M[4]!], [M[3]!, M[1]!, M[5]!], [M[4]!, M[5]!, M[2]!]];
  const V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 20; sweep++)
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]] as const) {
      const off = A[p]![q]!;
      if (Math.abs(off) < 1e-300) continue;
      const th = (A[q]![q]! - A[p]![p]!) / (2 * off);
      const t = (th < 0 ? -1 : 1) / (Math.abs(th) + Math.hypot(th, 1));
      const c = 1 / Math.hypot(t, 1);
      const s = t * c;
      for (let k = 0; k < 3; k++) [A[k]![p], A[k]![q]] = [c * A[k]![p]! - s * A[k]![q]!, s * A[k]![p]! + c * A[k]![q]!];
      for (let k = 0; k < 3; k++) [A[p]![k], A[q]![k]] = [c * A[p]![k]! - s * A[q]![k]!, s * A[p]![k]! + c * A[q]![k]!];
      for (let k = 0; k < 3; k++) [V[k]![p], V[k]![q]] = [c * V[k]![p]! - s * V[k]![q]!, s * V[k]![p]! + c * V[k]![q]!];
    }
  const k = [0, 1, 2].reduce((a, b) => (A[b]![b]! < A[a]![a]! ? b : a));
  return unit([V[0]![k]!, V[1]![k]!, V[2]![k]!]);
}

// ───────────────────────── 관통 ─────────────────────────

/** 구멍이 없음 · 있는 구멍에 걸림 · 구멍을 지남 · 가를 수 없음 */
export type State = 'none' | 'short' | 'hole' | 'unsure';
/** 가를 수 없는 까닭: 닫히지 않은 형상 · 갈래가 여럿 · 곧지 않거나 끝이 면에 걸침 · 가장자리까지 트인 구멍 · 면의 폭보다 긴 두께 · 굽었거나 나란하지 않은 두 면 · 속에서 이어진 두 관 · 묶은 네모가 가장자리를 넘음(50차) */
export type Doubt = 'open' | 'split' | 'bent' | 'brim' | 'thick' | 'curved' | 'joined' | 'over';
/** 관이 지난 부재의 두 면과 거기 놓인 단면(50차). 면의 묶음과 두 높이가 모두 같으면 같은 두 면이다 */
export interface Cut {
  family: number;
  a: number;
  b: number;
  /** 면 위의 좌표로: 두께 가운데에서 단면의 가운데, 그 가운데에서 본 단면의 꼭짓점들, 면에 곧은 1 m마다 가는 만큼 */
  c: P2;
  P: P2[];
  D: P2;
}
export interface Pass {
  state: State;
  doubt: Doubt | null;
  /** 두께 가운데의 축 위 점(m) */
  at: V3;
  /** 부재 면의 방향과 관의 방향 */
  n: V3;
  dir: V3;
  /** 두 면 사이(m). 알 수 없으면 0 */
  t: number;
  /** 두 면 사이를 알 수 없을 때(굽은 벽) 축이 부재를 뚫고 지난 길이(m) */
  long?: number;
  /** 면에 곧게 선 방향에서 기운 각(도) */
  angle: number;
  /** 둥근 관의 지름(m). 둥글지 않으면 0 */
  dia: number;
  /** 면에서 자른 폭과 높이(m), 네모가 면에서 돌아간 각(도) */
  w: number;
  h: number;
  turn: number;
  /** 비스듬해서 두 면의 자리가 폭·높이 쪽으로 어긋난 만큼(m) */
  slip: P2;
  /** 구멍이 없거나 모자랄 때 겹친 깊이(m) */
  depth: number;
  /** 구멍 벽까지의 거리(m). 한도보다 멀면 Infinity, 재지 않았으면 null */
  gap: number | null;
  /** 지난 두 면. 나란한 두 면이 없으면 null */
  cut: Cut | null;
}
/** 지나지 않은 까닭: 끝이 속에 있음 · 나란히 묻힘 · 모서리에 걸침 */
export type Miss = 'end' | 'along' | 'edge';
/** 한쪽 면으로 들어와 속에서 끝난 관 */
export interface End {
  /** 면의 묶음 번호, 그 두 면의 높이, 들어온 쪽(1이면 낮은 쪽) */
  family: number;
  a: number;
  b: number;
  way: 1 | -1;
  /** 끝난 높이와, 두께 가운데로 늘인 자리 */
  to: number;
  c: P2;
  /** 단면의 반지름쯤(m) */
  size: number;
  pass: Pass;
  /** 두 면 사이로 늘인 관의 기둥 */
  bar(): Generator<void, Shape>;
}
/** 한쪽을 보는 면들에 놓인 관의 단면 */
interface Item extends Look {
  l: Level;
  z: number;
  P: P2[];
  split: boolean;
}
/** 드는 면과 나는 면의 짝. 한쪽만 지났으면 다른 쪽은 null */
interface Span {
  a: Item | null;
  b: Item | null;
}
/** 볼록 다각형 A(z0)를 D만큼 기울여 z1까지 뽑은 기둥 */
export function* prism(f: Pick<Family, 'n' | 'u' | 'v'>, A: readonly P2[], z0: number, z1: number, D: P2): Generator<void, Shape> {
  const n = A.length;
  const pos = new Float64Array(n * 6);
  [z0, z1].forEach((z, e) =>
    A.forEach((p, i) => {
      const [x, y] = [p[0] + D[0] * (z - z0), p[1] + D[1] * (z - z0)];
      for (let k = 0; k < 3; k++) pos[(e * n + i) * 3 + k] = f.u[k]! * x + f.v[k]! * y + f.n[k]! * z;
    }),
  );
  const idx: number[] = [];
  for (let i = 1; i + 1 < n; i++) idx.push(0, i + 1, i, n, n + i, n + i + 1);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    idx.push(i, j, n + j, i, n + j, n + i);
  }
  return yield* shapeOf([{ id: 'prism', positions: pos as unknown as Float32Array, indices: Uint32Array.from(idx), color: [1, 1, 1, 1], closed: true }]);
}

/**
 * 관의 방향에 수직인 단면에서 둥근지 본다: 가운데에서 같은 거리(반지름의 0.4 % 안)인 꼭짓점이 45°마다는 있어야 한다. 지름은 꼭짓점을 지나는 원의 것.
 * 관을 자르면 옆면을 이룬 삼각형의 대각선에서 변 위의 점도 나온다. 좌표가 Float32라 원점에서 1 km면 0.06 mm씩 끊겨 껍질을 만들 때(0.01 mm) 다 빠지지 않으므로,
 * 이웃한 두 꼭짓점을 잇는 변에서 0.1 mm 안에 놓인 점은 보지 않는다(49차 — 전에는 원점에서 먼 모형의 둥근 관이 네모로 나왔다)
 */
function roundOf(P: readonly P2[]): number {
  if (P.length < 8) return 0;
  const { c } = middle(P);
  const far = P.map((p) => Math.hypot(p[0] - c[0], p[1] - c[1]));
  const most = far.reduce((a, b) => Math.max(a, b), 0);
  const near = far.map((r) => most - r <= Math.max(2e-4, most * 0.004));
  const on = P.filter((_, i) => near[i]);
  if (on.length < 8 || on.some((p, i) => Math.hypot(p[0] - on[(i + 1) % on.length]![0], p[1] - on[(i + 1) % on.length]![1]) > most * 0.78)) return 0;
  const S = sidesOf(on);
  return P.every((p, i) => near[i] || Math.abs(outside(S, p)) <= 1e-4) ? most * 2 : 0;
}

/** 면에서 자른 단면 P와 기울기 D(면에 곧은 1 m마다 면 위에서 가는 만큼)로 크기와 자리를 적는다 */
function measure(f: Pick<Family, 'n' | 'u' | 'v'>, P: readonly P2[], c: P2, z: number, t: number, D: P2): Omit<Pass, 'state' | 'doubt' | 'depth' | 'gap' | 'cut'> {
  const put = (x: number, y: number, h: number): V3 => [0, 1, 2].map((k) => f.u[k]! * x + f.v[k]! * y + f.n[k]! * h) as V3;
  const dir = unit(put(D[0], D[1], 1));
  const [e1, e2] = axesOf(dir);
  const dia = roundOf(hull(P.map((p): P2 => { const x = put(p[0] - c[0], p[1] - c[1], 0); return [dot(x, e1), dot(x, e2)]; })));
  const tilt = Math.hypot(...D);
  const own = { at: put(c[0], c[1], z), n: f.n, dir, t, angle: (Math.atan(tilt) * 180) / Math.PI, dia };
  // 비스듬히 자른 원기둥은 타원이다: 그것을 감싸는 가로·세로는 식으로 정확하다
  if (dia) return { ...own, w: dia * Math.hypot(1, D[0]), h: dia * Math.hypot(1, D[1]), turn: 0, slip: [Math.abs(D[0]) * t, Math.abs(D[1]) * t] };
  const { w, h, e, turn } = boxOf(P);
  return { ...own, w, h, turn, slip: [Math.abs(D[0] * e[0] + D[1] * e[1]) * t, Math.abs(D[1] * e[0] - D[0] * e[1]) * t] };
}

const cutOf = (f: Family, a: number, b: number, P: readonly P2[], c: P2, D: P2): Cut => {
  const m = middle(P).c;
  return { family: f.id, a, b, c, P: moved(P, -m[0], -m[1]), D };
};

/** 점에서 그 방향으로 그은 선분이 겉을 지나는 자리들의 거리 */
function* pierced(soups: readonly Soup[], p: V3, d: V3, len: number): Generator<void, number[]> {
  const at: number[] = [];
  for (const s of soups) {
    (yield* treeOf(s)).ray(p, d, (t) => {
      const [a, b, c] = [corner(s.P, t * 9), corner(s.P, t * 9 + 3), corner(s.P, t * 9 + 6)];
      const [u, v, w] = [[b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]], [p[0] - a[0], p[1] - a[1], p[2] - a[2]]] as [V3, V3, V3];
      const [h, g] = [cross(d, v), cross(w, u)];
      const det = dot(u, h);
      if (!det) return;
      const [x, y, z] = [dot(w, h) / det, dot(d, g) / det, dot(v, g) / det];
      if (x >= -1e-9 && y >= -1e-9 && x + y <= 1 + 1e-9 && z > 0 && z < len) at.push(z);
    });
  }
  return at;
}
/** 점에서 그 방향으로 그은 선분이 부재를 뚫고 나가면 그 처음과 끝의 거리. 겉을 두 번 넘게 지나고 두 끝은 입체 밖이라야 한다 */
function* threads(soups: readonly Soup[], solids: readonly Solid[], p: V3, d: V3, len: number): Generator<void, P2 | null> {
  const q: V3 = [p[0] + d[0] * len, p[1] + d[1] * len, p[2] + d[2] * len];
  const at = yield* pierced(soups, p, d, len);
  const [lo, hi] = [at.reduce((a, b) => Math.min(a, b), Infinity), at.reduce((a, b) => Math.max(a, b), -Infinity)];
  return hi - lo > 1e-4 && !solids.some((s) => inside(s, p) || inside(s, q)) ? [lo, hi] : null;
}

/** 관의 상자가 그 면에 닿는지 */
const touches = (run: Shape, b: Float64Array): boolean => [0, 1, 2].every((k) => b[k]! <= run.box[k + 3]! + LEAST && b[k + 3]! >= run.box[k]! - LEAST);

/** 관이 한 묶음의 면들에 드나드는 차례. 닿은 면이 없으면 null */
function* spansOf(run: Shape, f: Family, holed: boolean): Generator<void, { lo: number; hi: number; items: Item[]; spans: Span[] } | null> {
  const soups = soupsOf(run);
  const { n, u, v } = f;
  const m = dot(n, [0, 1, 2].map((k) => (run.box[k]! + run.box[k + 3]!) / 2));
  const r = [0, 1, 2].reduce((s, k) => s + (Math.abs(n[k]!) * (run.box[k + 3]! - run.box[k]!)) / 2, LEAST);
  if (!f.levels.some((l) => Math.abs(l.z - m) <= r && touches(run, l.box))) return null;
  yield;
  const [lo, hi] = reachOf(soups, n);
  const e = Math.min(LEAST, (hi - lo) / 4);
  const items: Item[] = [];
  for (const l of f.levels) {
    if (l.z < lo - LEAST || l.z > hi + LEAST || !touches(run, l.box)) continue;
    const z = Math.min(hi - e, Math.max(lo + e, l.z + l.way * e));
    const cuts = slice(soups, n, u, v, z);
    yield;
    if (!cuts.length) continue;
    const look = yield* lookAt(l, cuts[0]!, holed);
    if (look) items.push({ l, z, P: cuts[0]!, split: cuts.length > 1, ...look });
  }
  // 맞닿은 켜에서는 앞 켜의 나는 면이 먼저다. 같은 높이면 늘 그렇고(두께가 없는 켜는 없다), 3 mm 안으로 드는 면이 앞서면 이미 살 속일 때만 바꾼다(아니면 얇은 켜다)
  const swap = (when: (i: number, open: number) => boolean, open: number): void => {
    for (let i = 0; i + 1 < items.length; open += items[i++]!.l.way) if (items[i]!.l.way > 0 && items[i + 1]!.l.way < 0 && when(i, open)) [items[i], items[i + 1]] = [items[i + 1]!, items[i]!];
  };
  const apart = (i: number): number => items[i + 1]!.l.z - items[i]!.l.z;
  swap((i) => apart(i) < 1e-5, 0);
  // 드는 면보다 나는 면이 많아지는 데가 있으면 관이 처음부터 살 속(켜의 경계)에서 시작한 것이다(48차 — 전에는 시작하는 켜를 밖으로 보아, 켜 경계에서 끝난 관이 벽을 다 지난 것으로 나왔다)
  let [sum, inner] = [0, 0];
  for (const { l } of items) inner = Math.max(inner, -(sum += l.way));
  swap((i, open) => open > 0 && apart(i) <= LEAST, inner);
  // 드는 면들과 나는 면들이 번갈아 나온다. 같은 쪽 면이 이어지면(움푹한 자리·층진 구멍) 가장 바깥 것을 쓰되, 관의 자리에 살이 있는 것을 먼저 본다
  const spans: Span[] = [];
  /** 맞닿아 이어진 켜들의 지금까지의 끝(살이 없는 켜까지) */
  let tail = NaN;
  const pick = (part: Item[]): Item | null => part.find((x) => x.cover > 0) ?? part[0] ?? null;
  for (let i = 0; i < items.length; ) {
    const first = i;
    while (i < items.length && items[i]!.l.way > 0) i++;
    const turn = i;
    while (i < items.length && items[i]!.l.way < 0) i++;
    const [a, b] = [pick(items.slice(first, turn)), pick(items.slice(turn, i).reverse())];
    const last = spans.at(-1);
    const next = !!a && a.l.z - tail <= LEAST;
    tail = b ? b.l.z : NaN;
    // 맞닿은 켜는 한 두께다. 구멍이 뚫린 켜와 뚫리지 않은 켜가 이어지면 움푹한 자리처럼 살이 있는 켜만 센다: 살 뒤의 빈 켜는 몇이든 세지 않는다(48차 — 전에는 빈 켜가 둘 이어지면 뒤엣것을 따로 난 구멍으로 적었다)
    const [was, now] = [last, { a, b }].map((x) => !!(x?.a?.cover || x?.b?.cover));
    if (!last || !next || (was && now && (!last.b || a.l.z - last.b.l.z > LEAST))) spans.push({ a, b });
    else if (!was && now) spans[spans.length - 1] = { a, b };
    else if (was === now) last.b = b;
  }
  // 앞 켜에서 나오기만 하고 맞닿은 뒤 켜에 들기만 했으면 두 켜에 걸쳐 묻힌 것이라 지난 면이 없다
  return { lo, hi, items, spans: spans.filter((x) => x.a || x.b) };
}

/** 두 면을 다 지나는 자리와 그 사이의 관 기둥(bar). 두 면 사이가 면의 폭보다 훨씬 길면 'long'. sure면 뚫는 방향을 이미 정한 것이라 폭을 보지 않는다 */
function* crossing(run: Shape, member: Shape, f: Family, A: Item, B: Item, sure = false): Generator<void, { pass: Pass; bar: Shape } | 'long' | null> {
  const soups = soupsOf(run);
  const { n, u, v } = f;
  const t = B.l.z - A.l.z;
  if (t < 1e-4 || B.z <= A.z) return null;
  const [ca, cb] = [middle(A.P).c, middle(B.P).c];
  const wide = sure ? Infinity : Math.min(yield* widthAt(A.l, ca), yield* widthAt(B.l, cb));
  if (t > wide * THICK + LEAST) return 'long';
  const D: P2 = [(cb[0] - ca[0]) / (B.z - A.z), (cb[1] - ca[1]) / (B.z - A.z)];
  const slide = (P: readonly P2[], z: number): P2[] => moved(P, D[0] * (z - A.z), D[1] * (z - A.z));
  const zm = (A.l.z + B.l.z) / 2;
  const zs = (A.z + B.z) / 2;
  const waist = slice(soups, n, u, v, zs)[0] ?? [];
  const S = sidesOf(A.P);
  const straight =
    waist.length > 2 &&
    alike(slide(A.P, B.z), B.P) &&
    alike(slide(A.P, zs), waist) &&
    soups.every(({ P }) => {
      for (let o = 0; o < P.length; o += 3) {
        const p = P.subarray(o, o + 3);
        const z = dot(n, p);
        if (z > A.z && z < B.z && outside(S, [dot(u, p) - D[0] * (z - A.z), dot(v, p) - D[1] * (z - A.z)]) > LEAST) return false;
      }
      return true;
    });
  yield;
  const c: P2 = [ca[0] + D[0] * (zm - A.z), ca[1] + D[1] * (zm - A.z)];
  const size = measure(f, A.P, c, zm, t, D);
  const bar = yield* prism(f, slide(A.P, A.l.z), A.l.z, B.l.z, D);
  const hit = yield* clashOf(bar, member, LEAST);
  const gap = hit ? null : ((yield* gapOf(bar, member, WIDEST))?.dist ?? Infinity);
  const doubt: Doubt | null =
    A.l.open || B.l.open || !member.solids.length
      ? 'open'
      : A.split || B.split
        ? 'split'
        : !straight
          ? 'bent'
          : A.brim || B.brim
            ? 'brim'
            : t > wide + LEAST
              ? 'thick'
              : null;
  return { bar, pass: { state: doubt ? 'unsure' : !hit ? 'hole' : A.cover === 1 && B.cover === 1 ? 'none' : 'short', doubt, ...size, depth: hit?.depth ?? 0, gap, cut: cutOf(f, A.l.z, B.l.z, A.P, c, D) } };
}

/** 네모의 변마다 0.1 m에 하나쯤 점을 더한다(모두 200개쯤까지) */
function dotted(P: readonly P2[]): P2[] {
  const len = P.map((p, i) => Math.hypot(P[(i + 1) % P.length]![0] - p[0], P[(i + 1) % P.length]![1] - p[1]));
  const all = len.reduce((a, b) => a + b, 0);
  return P.flatMap((p, i) => {
    const q = P[(i + 1) % P.length]!;
    const n = Math.max(1, Math.ceil(len[i]! / Math.max(0.1, all / 200)));
    return Array.from({ length: n }, (_, k): P2 => [p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n]);
  });
}
/** 같은 두 면 사이를 곧게 지나는 네모 기둥 하나(50차). P는 면 위의 네모(시계 반대). 그 면이 없으면 null */
export function* boxThrough(member: Shape, holed: boolean, { family, a, b }: Cut, P: readonly P2[]): Generator<void, { pass: Pass; bar: Shape } | null> {
  const f = (yield* facesOf(member))[family];
  const find = (z: number, way: 1 | -1): Level | undefined => f?.levels.find((l) => l.z === z && l.way === way);
  const [A, B] = [find(a, 1), find(b, -1)];
  if (!f || !A || !B) return null;
  const D: P2 = [0, 0];
  const e = Math.min(LEAST, (b - a) / 4);
  const on: Item[] = [];
  for (const l of [A, B]) on.push({ l, z: l.z + l.way * e, P: [...P], split: false, ...((yield* lookAt(l, P, holed, true)) ?? { cover: 0, edge: true, brim: false }) });
  const got = yield* crossing(yield* prism(f, P, a, b, D), member, f, on[0]!, on[1]!, true);
  if (!got || got === 'long') return null;
  return on.some((x) => x.edge) ? { ...got, pass: { ...got.pass, state: 'unsure', doubt: 'over' } } : got;
}
/** 그 네모가 두 면 사이에서 이미 난 구멍 속인지(50차): 그 사이의 어느 면에도 3 mm 넘게 덮이지 않는다 */
export function* boxFree(member: Shape, { family, a, b }: Cut, P: readonly P2[]): Generator<void, boolean> {
  const f = (yield* facesOf(member))[family];
  for (const l of f?.levels ?? []) if (l.z >= a && l.z <= b && (yield* lookAt(l, P, false))?.cover) return false;
  return !!f;
}

/** 나란한 두 면이 없는 부재(굽은 벽)에서: 단면의 가운데와 모서리에서 축을 따라 그은 선이 모두 부재를 뚫고 나가면 그 자리 */
function* bored(member: Shape, s: Spine): Generator<void, { pass: Pass; bar: Shape } | null> {
  const inner = inset(s.P, LEAST);
  // 축에 나란한 0이 반직선 셈의 나눗셈에 들지 않게 아주 조금 비튼다
  const d = unit([s.d[0] + 1.3e-7, s.d[1] - 1.7e-7, s.d[2] + 2.1e-7]);
  // 평평한 면에서처럼 3 mm까지는 닿은 것으로 본다: 1~2 mm 벌어진 켜 사이에서 끝난 것은 다음 켜에 막힌다
  const [start, len] = [s.lo - LEAST, s.hi - s.lo + LEAST * 2];
  const { c } = middle(s.P);
  const thread = (p: P2): Generator<void, P2 | null> => threads(soupsOf(member), member.solids, [0, 1, 2].map((k) => s.u[k]! * p[0] + s.v[k]! * p[1] + s.d[k]! * start) as V3, d, len);
  const core = yield* thread(c);
  if (!core) return null;
  let [lo, hi] = core;
  for (const [i, p] of inner.entries()) {
    if (i % Math.max(1, Math.floor(inner.length / 16))) continue;
    yield;
    const at = yield* thread(p);
    if (!at) return null;
    [lo, hi] = [Math.min(lo, at[0]), Math.max(hi, at[1])];
  }
  const own = { n: s.d, u: s.u, v: s.v };
  return {
    pass: { state: 'unsure', doubt: member.solids.length ? 'curved' : 'open', ...measure(own, s.P, c, start + (core[0] + core[1]) / 2, 0, [0, 0]), long: core[1] - core[0], angle: NaN, depth: 0, gap: null, cut: null },
    bar: yield* prism(own, s.P, start + lo, start + hi, [0, 0]),
  };
}

/**
 * 관 하나와 부재 하나. holed는 부재에 개구부가 적혔는지다. 지나는 자리마다 하나씩(떨어진 두 장을 뚫으면 둘) 주고, 지나지 않으면 겹친 것만 까닭을 준다.
 * bars는 자리마다 두 면 사이의 관 기둥이다
 */
export function* passesOf(run: Shape, member: Shape, holed: boolean): Generator<void, { list: Pass[]; bars: Shape[]; ends: End[]; miss: Miss | null }> {
  const faces = yield* facesOf(member);
  const list: Pass[] = [];
  const bars: Shape[] = [];
  /** 자리마다 그것을 본 면의 묶음 */
  const from: number[] = [];
  const ends: End[] = [];
  let [along, edge, one] = [false, false, false];
  /** 한 자리를 두 방향의 면에서 다 본 것이면: 긴 관은 축을 따라 지나는 쪽(두 구멍 사이의 좁은 살은 관의 옆으로도 지난다 — 48차), 아니면 얇은 쪽 */
  const nearer = (x: Pass, y: Pass): boolean => {
    const s = spineOf(run);
    const { w, h } = s ? boxOf(s.P) : { w: 0, h: 0 };
    const [a, b] = s && s.hi - s.lo > 1.5 * Math.max(w, h) ? [x, y].map((p) => Math.abs(dot(s.d, p.n))) : [0, 0];
    return Math.abs(a! - b!) > 0.3 ? a! > b! : x.t < y.t;
  };

  for (const [family, f] of faces.entries()) {
    const { n, u, v } = f;
    const got = yield* spansOf(run, f, holed);
    if (!got) continue;
    const { lo, hi } = got;
    const had = list.length;
    let long = false;
    for (const { a, b } of got.spans) {
      const single = a && b ? null : (a ?? b)!;
      if (single) {
        one = true;
        if (single.edge) edge = true;
        else {
          const x = yield* endAt(single);
          if (x) ends.push({ ...x, family });
        }
        continue;
      }
      if (a!.edge || b!.edge) {
        edge = true;
        continue;
      }
      const x = yield* crossing(run, member, f, a!, b!);
      if (x === 'long') along = long = true;
      if (!x || x === 'long') continue;
      const { pass, bar } = x;
      const twin = list.findIndex((y, i) => from[i] !== family && Math.hypot(y.at[0] - pass.at[0], y.at[1] - pass.at[1], y.at[2] - pass.at[2]) < Math.max(y.t, pass.t));
      const i = twin < 0 ? list.length : twin;
      if (twin < 0 || nearer(pass, list[twin]!)) [list[i], bars[i], from[i]] = [pass, bar, family];
    }

    // 벽 속을 따라가며 문 자리와 그 옆의 좁은 살까지 지나는 관이면 그 살만 뚫은 것이 아니다
    if (long) list.length = bars.length = from.length = had;

    /** 한쪽 면만 지난 관: 축을 늘여 맞은편 면을 찾는다 */
    function* endAt(x: Item): Generator<void, Omit<End, 'family'> | null> {
      const s = spineOf(run);
      const slope = s && dot(s.d, n);
      if (!s || !slope || Math.abs(slope) < 0.05) along ||= !!s;
      if (!s || !slope || Math.abs(slope) < 0.05 || x.split) return null;
      const D: P2 = [dot(s.d, u) / slope, dot(s.d, v) / slope];
      const { c, area } = middle(x.P);
      const { way } = x.l;
      const stop = way > 0 ? hi : lo;
      if ((stop - x.l.z) * way <= LEAST) return null;
      const far = f.levels.filter((l) => l.way !== way && (l.z - stop) * way > LEAST).sort((p, q) => (p.z - q.z) * way);
      const seen = (l: Level): Generator<void, Look | null> => lookAt(l, moved(x.P, D[0] * (l.z - x.z), D[1] * (l.z - x.z)), holed);
      for (const l of far) {
        const look = yield* seen(l);
        if (!look) continue;
        const t = Math.abs(l.z - x.l.z);
        if (look.edge) return null;
        // 맞닿은 다음 켜도 똑같이 살이 있거나 비었으면 그 켜의 끝까지가 한 두께다(48차 — 켜로 나뉜 벽 속에서 이어진 두 관이 하나로 보이지 않았다)
        const next = f.levels.find((m) => m.way === way && Math.abs(m.z - l.z) <= LEAST);
        const on = next && (yield* seen(next));
        if (on && !on.edge) {
          const was = !!(x.cover || look.cover);
          let now = !!on.cover;
          for (const m of now ? [] : far) {
            const out = (m.z - next.z) * way > LEAST ? yield* seen(m) : null;
            if (!out) continue;
            now = !!out.cover;
            break;
          }
          if (was === now) continue;
          // 빈 켜에서 끝났고 다음 켜에 살이 있으면 재는 것은 살이 있는 켜이고, 그것은 이어진 관이 지난다
          if (now) return null;
        }
        if (t > THICK * Math.min(yield* widthAt(x.l, c), yield* widthAt(l, [c[0] + D[0] * (l.z - x.z), c[1] + D[1] * (l.z - x.z)])) + LEAST) {
          along = true;
          return null;
        }
        const zm = (l.z + x.l.z) / 2;
        const at: P2 = [c[0] + D[0] * (zm - x.z), c[1] + D[1] * (zm - x.z)];
        const [a, b] = [Math.min(l.z, x.l.z), Math.max(l.z, x.l.z)];
        const pass: Pass = { state: 'unsure', doubt: 'joined', ...measure(f, x.P, at, zm, t, D), depth: 0, gap: null, cut: cutOf(f, a, b, x.P, at, D) };
        return { a, b, way, to: stop, c: at, size: Math.sqrt(area) / 2, pass, bar: () => prism(f, moved(x.P, D[0] * (a - x.z), D[1] * (a - x.z)), a, b, D) };
      }
      return null;
    }
  }
  // 떨어진 두 장의 앞 장을 지나고 뒤 장 속에서 다른 관과 이어질 수 있다(48차)
  if (list.length) return { list, bars, ends: ends.filter((x) => from.includes(x.family)), miss: null };
  const s = spineOf(run);
  const x = !along && !ends.length && s && (yield* bored(member, s));
  if (x) return { list: [x.pass], bars: [x.bar], ends: [], miss: null };
  // 판이 얇은 속 빈 덕트도 겹친 곳 찾기와 같은 셈으로 센다(51차 — 전에는 끝이 벽 속에 있어도 세지 않았다)
  if (!(yield* clashOf(run, member, LEAST)) && !(yield* sunk(run, member, LEAST))) return { list, bars, ends, miss: null };
  if (along) return { list, bars, ends, miss: 'along' };
  if (ends.length) return { list, bars, ends, miss: 'end' };
  if (edge) return { list, bars, ends, miss: 'edge' };
  // 한쪽 면이라도 지났거나 한쪽 끝이 밖이면 속에서 끝난 것이고, 겉을 지나지 않았으면 통째로 묻힌 것이다
  const reach = [0, 1, 2].some((k) => run.box[k]! < member.box[k]! - LEAST || run.box[k + 3]! > member.box[k + 3]! + LEAST);
  return { list, bars, ends, miss: one || reach ? 'end' : 'along' };
}

/** 판이 얇은 껍질인지: 부피 ÷ 겉넓이의 두 배는 판의 두께, 속이 찬 관이면 반지름이다. 뚜렷이 두꺼운 것은 판이 겹친 데에 최소 깊이의 공이 들어 clashOf가 찾는다 */
export const thin = (s: Shape, least: number): boolean => !s.sheet && !!s.solids.length && (2 * s.vol) / s.area <= least * SOLID;
/** 그 형상의 겉면만: 상대의 속으로 얼마나 들어갔는지 잴 때 */
const skins = new WeakMap<Shape, Shape>();
function skinOf(s: Shape): Shape {
  let had = skins.get(s);
  if (!had) {
    const all = s.solids.length === 1 ? s.solids[0]! : joined(s.solids);
    skins.set(s, (had = { solids: [], sheet: { ...all, rim: new Float64Array(0), rimTree: null }, box: s.box, tris: all.n, vol: 0, area: 0, tree: null }));
  }
  return had;
}
function joined(list: readonly Soup[]): Soup {
  const n = list.reduce((sum, x) => sum + x.n, 0);
  const out: Soup = { n, P: new Float64Array(n * 9), N: new Float64Array(n * 3), box: new Float64Array([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]), tree: null };
  let t = 0;
  for (const x of list) {
    out.P.set(x.P, t * 9);
    out.N.set(x.N, t * 3);
    t += x.n;
    for (let k = 0; k < 3; k++) [out.box[k], out.box[k + 3]] = [Math.min(out.box[k]!, x.box[k]!), Math.max(out.box[k + 3]!, x.box[k + 3]!)];
  }
  return out;
}

/** 얇은 껍질의 속을 메운 것(51차). 곧은 것은 단면으로 뽑은 기둥이고, 엘보·티·축소관은 트인 끝을 막은 것이다. 메울 수 없으면 null, 메워도 그대로면(널·속이 찬 가는 관) 속이 비지 않은 것이다 */
const fulls = new WeakMap<Shape, { it: Shape | null; bare: boolean }>();
export function* fullOf(s: Shape): Generator<void, { it: Shape | null; bare: boolean }> {
  const had = fulls.get(s);
  if (had) return had;
  const spine = spineOf(s);
  let it: Shape | null = null;
  // 단면이 처음부터 끝까지 같으면 곧은 것이다. 곧지만 이음 테두리나 가지가 달려 단면 밖으로 나간 데가 있으면 먼저 끝을 막아 본다
  const S = spine && sidesOf(spine.P);
  const plain = !!S && s.solids.every(({ P }) => {
    for (let o = 0; o < P.length; o += 3) if (outside(S, [dot(spine.u, P.subarray(o, o + 3)), dot(spine.v, P.subarray(o, o + 3))]) > LEAST) return false;
    return true;
  });
  if (!plain) {
    const list: Float64Array[] = [];
    for (const x of s.solids) {
      const got = yield* capped(x);
      if (got) list.push(got.P);
    }
    if (list.length === s.solids.length) it = yield* shapeOf(list.map((P) => ({ id: 'full', positions: P as unknown as Float32Array, color: [1, 1, 1, 1], closed: true })));
  }
  if (!it && spine) it = yield* prism({ n: spine.d, u: spine.u, v: spine.v }, spine.P, spine.lo, spine.hi, [0, 0]);
  const bare = !!it && !(it.vol > s.vol * 1.2);
  const got = { it: bare ? null : it, bare };
  fulls.set(s, got);
  return got;
}
/** 두 곧은 것의 단면이 같은 자리에 똑같이 놓였는지: 어긋남이 얇은 쪽 판의 절반 안. 이음 고리나 보온재처럼 판 하나만큼 크거나 작은 것은 끼운 것이라 아니다 */
function coincide(a: Shape, b: Shape): boolean {
  const [p, q] = [spineOf(a), spineOf(b)];
  // 축이 거꾸로 적힌 것도 나란한 것이다
  if (!p || !q || Math.abs(dot(p.d, q.d)) < 1 - 5e-7) return false;
  const slack = Math.min(...[a, b].map((s) => s.vol / s.area));
  const mid = (p.lo + p.hi) / 2;
  const P = hull(p.P.map((c): P2 => {
    const x = [0, 1, 2].map((k) => p.u[k]! * c[0] + p.v[k]! * c[1] + p.d[k]! * mid);
    return [dot(q.u, x), dot(q.v, x)];
  }));
  return alike(P, q.P, slack);
}
/**
 * 판이 얇은 속 빈 것(run)이 상대와 정말 겹쳤는지(51차). 판이 최소 깊이보다 얇으면 판과 상대가 겹친 데에 그만한 공이 들지 않아 clashOf가 놓친다. 둘을 모두 지켜야 겹친 것이다:
 * - 속이 찬 것으로 보아 최소 깊이만큼 겹친다(깊이는 이것을 적는다). 맞닿기만 한 것은 여기서 빠진다
 * - 판이 상대의 속으로 최소 깊이만큼 들어간다. 덕트 속에 든 관이나 덕트를 끼운 구멍은 판이 상대의 살에 들지 않거나 반올림만큼만 들어 빠진다.
 *   상대가 최소 깊이의 두 배보다 얇으면(5 mm 판을 뚫은 덕트) 판이 가장 깊이 들어도 그 두께의 절반이므로, 겹친 깊이의 절반까지로 본다.
 *   상대도 얇은 껍질이면 서로의 판이 서로의 속에 들어야 한다: 큰 덕트 속을 지나는 작은 덕트는 한쪽만 들었다. 판끼리 똑같이 포개진 것(같은 크기의 덕트를 이어 그리며 겹침)은 단면으로 안다
 * 속을 메울 수 없는 것(테두리가 말린 이음쇠, 끝이 평평하지 않은 것)은 판이 최소 깊이만큼 들어갔는지만 보고 그 거리를 적는다(깊이를 덜 촘촘히 잰 것으로 센다).
 * 이때는 속이 찬 가는 막대와 가를 수 없으므로 두께를 어림한 값이 3 mm 언저리인 것까지만이다. 속이 비지 않은 널은 넣지 않는다(49차 그대로)
 */
export function* sunk(run: Shape, other: Shape, least: number): Generator<void, Clash | null> {
  if (!thin(run, least)) return null;
  const { it: full, bare } = yield* fullOf(run);
  if (bare) return null;
  const host = (thin(other, least) && (yield* fullOf(other)).it) || other;
  if (!full) {
    const hit = host === other && (2 * run.vol) / run.area <= LEAST * 1.5 ? yield* clashOf(skinOf(run), other, least) : null;
    return hit && { ...hit, kind: 'cross', rough: true };
  }
  const hit = yield* clashOf(full, host, least);
  if (!hit) return null;
  const enough = Math.min(least, hit.depth * 0.475);
  const both = (yield* clashOf(skinOf(run), host, enough)) && (host === other || (yield* clashOf(skinOf(other), full, enough)));
  return both || coincide(run, other) ? hit : null;
}

/**
 * 판이 얇은 속 빈 관·덕트가 부재의 두 면을 다 지나는지(49차). 두 면 사이의 관을 속이 찬 것으로 보고 부재와 겹친 깊이를 준다. 구멍을 지나면 속이 찬 것으로 보아도 닿지 않아 null이다. 자리가 여럿이면 가장 깊은 곳.
 * 51차부터는 속을 메울 수 없는 것의 깊이와, 50차까지의 앱도 찾았을 것인지(clash.ts)에 쓴다
 */
export function* shellThrough(run: Shape, member: Shape, least: number): Generator<void, Clash | null> {
  if (!thin(run, least)) return null;
  let best: Clash | null = null;
  for (const bar of (yield* passesOf(run, member, true)).bars) {
    const hit = yield* clashOf(bar, member, least);
    if (!hit || (best && hit.depth <= best.depth)) continue;
    // 판이 최소 깊이보다 두꺼운데도 닿지 않았으면 부재의 살은 관 속에 있는 것이다
    if (!(yield* clashOf(run, bar, least))) best = { ...hit, kind: 'cross' };
  }
  return best;
}

// ───────────────────────── 구멍 요청(48차) ─────────────────────────

/** 요청이 부재에 놓인 꼴: 두 면을 다 지나면 관과 같은 넷, 아니면 다 지나지 않음 · 가장자리에 걸침 · 걸친 부재 없음 */
export type PlotState = State | 'part' | 'edge' | 'away';
export interface Plot extends Omit<Pass, 'state'> {
  state: PlotState;
  /** 요청의 깊이(m): 뚫는 방향의 길이 */
  deep: number;
  /** 단면을 자를 수 없어 크기가 모형의 축에 맞춘 상자의 것이다 */
  rough?: true;
}

/** 그 방향으로 본 단면과 길이 */
function spineAlong(s: Shape, d: V3): Spine | null {
  const soups = soupsOf(s);
  const [u, v] = axesOf(d);
  const [lo, hi] = reachOf(soups, d);
  const P = slice(soups, d, u, v, (lo + hi) / 2)[0];
  return P ? { d, u, v, lo, hi, P } : null;
}

/** 부재의 면과 짝이 없는 요청의 크기와 가운데. 방향은 준 것이나, 단면이 둥근 방향, 그것도 없으면 가장 넓은 면의 방향 */
export function* sizeAlone(ask: Shape, state: PlotState, depth = 0, n?: V3): Generator<void, Plot> {
  const ways = n ? [n] : (yield* facesOf(ask)).map((f) => f.n);
  let best: Spine | null = null;
  for (const d of ways) {
    const s = spineAlong(ask, d);
    yield;
    if (!s) continue;
    best ??= s;
    if (roundOf(s.P)) {
      best = s;
      break;
    }
  }
  const mid = [0, 1, 2].map((k) => (ask.box[k]! + ask.box[k + 3]!) / 2) as V3;
  const none = { state, doubt: null, depth, gap: null, cut: null };
  if (!best) return { ...none, at: mid, n: [0, 0, 1], dir: [0, 0, 1], t: 0, angle: 0, dia: 0, w: ask.box[3]! - ask.box[0]!, h: ask.box[4]! - ask.box[1]!, turn: 0, slip: [0, 0], deep: ask.box[5]! - ask.box[2]!, rough: true };
  return { ...none, ...measure({ n: best.d, u: best.u, v: best.v }, best.P, middle(best.P).c, (best.lo + best.hi) / 2, 0, [0, 0]), deep: best.hi - best.lo };
}

/**
 * 요청 하나와 부재 하나(48차). 걸치지 않았으면 빈 목록이고, 떨어진 두 장에 걸치면 장마다 하나씩 준다(앞 장은 지나고 뒤 장 속에서 끝나면 지난 것과 다 지나지 않은 것).
 * 요청이 닿은 면 가운데 가장 넓은 면의 방향으로만 본다: 요청 옆의 구멍이나 벽 끝의 좁은 면으로는 뚫는 방향을 정할 수 없다
 */
export function* plotsOf(ask: Shape, member: Shape, holed: boolean): Generator<void, Plot[]> {
  let best: { size: number; clean: boolean; f: Family; got: { lo: number; hi: number; spans: Span[] } } | null = null;
  for (const f of yield* facesOf(member)) {
    const got = yield* spansOf(ask, f, holed);
    if (!got?.items.length) continue;
    const size = got.items.reduce((m, x) => Math.max(m, x.l.area), 0);
    const clean = got.spans.some(({ a, b }) => a && b && !a.edge && !b.edge);
    // 정사각 기둥처럼 넓이가 같은 두 방향이면 다 지나는 쪽
    if (!best || size > best.size * 1.001 || (size > best.size * 0.999 && clean && !best.clean)) best = { size, clean, f, got };
  }
  const out: Plot[] = [];
  let stop: PlotState | null = null;
  if (best) {
    const { f, got } = best;
    for (const { a, b } of got.spans) {
      if (!a || !b) {
        // 면에 닿기만 했거나 뒤 장의 구멍 속에서 끝난 것은 걸친 것이 아니다
        if ((a ? got.hi - a.l.z : b!.l.z - got.lo) > LEAST && (a ?? b)!.cover) stop ??= 'part';
      } else if (a.edge || b.edge) stop = 'edge';
      else {
        const x = yield* crossing(ask, member, f, a, b, true);
        if (!x || x === 'long') continue;
        const [lo, hi] = reachOf(soupsOf(ask), x.pass.dir);
        out.push({ ...x.pass, deep: hi - lo });
      }
    }
  }
  if (!out.length) {
    // 굽은 부재: 요청의 면들이 보는 방향마다. 닿은 면이 있으면 그 면을 뚫는 쪽만
    for (const { n } of yield* facesOf(ask)) {
      const s = !best || Math.abs(dot(n, best.f.n)) > 0.7 ? spineAlong(ask, n) : null;
      const x = s && (yield* bored(member, s));
      if (x) return [{ ...x.pass, deep: s.hi - s.lo }];
    }
  }
  if (stop || !out.length) {
    const hit = yield* clashOf(ask, member, LEAST);
    if (hit) {
      // 크기는 요청의 면으로 잰다: 굽은 벽의 조각이나 비스듬히 든 상자에서는 부재의 면으로 자르면 커진다
      const to = best?.f.n;
      const own = to && (yield* facesOf(ask)).map((f) => f.n).reduce((a, b) => (Math.abs(dot(b, to)) > Math.abs(dot(a, to)) + 1e-9 ? b : a));
      out.push(yield* sizeAlone(ask, stop ?? 'part', hit.depth, own && Math.abs(dot(own, to)) > 0.7 ? own : to));
    } else if (!out.length && holed) {
      // 이미 난 구멍 속에 통째로 들었다. 부재가 그 방향으로 평평하면 두 면까지 가지 못한 것이다
      const n = yield* ringedBy(ask, member);
      const flat = n && (yield* facesOf(member)).some((f) => Math.abs(dot(f.n, n)) > 1 - 5e-7 && f.levels.reduce((sum, l) => sum + l.area, 0) > member.area * 0.3);
      if (n) out.push({ ...(yield* sizeAlone(ask, flat ? 'part' : 'unsure', 0, n)), doubt: flat ? null : 'curved' });
    }
  }
  return out;
}
/**
 * 요청이 부재의 구멍 안에 있으면 그 구멍의 방향: 요청의 축 위에서, 그 방향에 나란한 부재의 면들(구멍의 옆면)이 보는 쪽으로 모두 막혔다.
 * 떨어진 두 장의 사이는 길이나 높이 쪽이 트여 있어 구멍이 아니다. 두 장의 구멍에 걸친 요청은 가운데가 그 사이일 수 있어 두 끝에서도 본다
 */
function* ringedBy(ask: Shape, member: Shape): Generator<void, V3 | null> {
  const len = Math.hypot(...[0, 1, 2].map((k) => member.box[k + 3]! - member.box[k]!));
  const faces = yield* facesOf(member);
  for (const { n } of yield* facesOf(ask)) {
    const beside = faces.filter((f) => Math.abs(dot(f.n, n)) < 0.01);
    if (beside.length < 2) continue;
    const [lo, hi] = reachOf(soupsOf(ask), n);
    for (const f of [0, 0.45, -0.45]) {
      const p = [0, 1, 2].map((k) => (ask.box[k]! + ask.box[k + 3]!) / 2 + n[k]! * f * (hi - lo) + 1.9e-6 * (k + 1)) as V3;
      let shut = [0, 1, 2].every((k) => p[k]! >= member.box[k]! && p[k]! <= member.box[k + 3]!);
      for (const { n: m } of beside) for (const w of [1, -1]) shut &&= !!(yield* pierced(soupsOf(member), p, unit([m[0] * w + 1.3e-7, m[1] * w - 1.7e-7, m[2] * w + 2.1e-7]), len)).length;
      if (shut) return n;
    }
  }
  return null;
}

/** 관의 기둥이 요청 안에 드는 꼴: 담김 · 걸치지만 벗어남 · 알 수 없음 */
export type Fit = 'in' | 'off' | 'unsure';
/** 두 면 사이의 관 기둥과 요청. 닿지 않으면 null */
export function* fitOf(bar: Shape, ask: Shape): Generator<void, Fit | null> {
  // 3 mm보다 얇은 판을 지나는 기둥은 그만큼 납작하다
  const least = Math.min(LEAST, ...[0, 1, 2].map((k) => (bar.box[k + 3]! - bar.box[k]!) / 2));
  if ([0, 1, 2].some((k) => Math.min(bar.box[k + 3]!, ask.box[k + 3]!) - Math.max(bar.box[k]!, ask.box[k]!) < least)) return null;
  if (ask.sheet || !ask.solids.length) return 'unsure';
  const all = bar.solids[0] ?? bar.sheet!;
  for (const s of ask.solids) {
    if (s.planes) {
      let out = -Infinity;
      for (let q = 0; q < s.planes.length; q += 4) for (let o = 0; o < all.P.length; o += 3) out = Math.max(out, dot(s.planes.subarray(q, q + 3), all.P.subarray(o, o + 3)) - s.planes[q + 3]!);
      if (out <= LEAST) return 'in';
      continue;
    }
    // 볼록하지 않은 요청: 기둥이 겹치면서 요청의 겉이 기둥 속으로 들지 않으면 담긴 것이다
    const skin: Shape = { solids: [], sheet: { ...s, rim: new Float64Array(0), rimTree: null }, box: s.box, tris: s.n, vol: 0, area: 0, tree: null };
    if ((yield* clashOf(bar, { ...skin, solids: [s], sheet: null }, least)) && !(yield* clashOf(bar, skin, LEAST))) return 'in';
  }
  return (yield* clashOf(bar, ask, least)) ? 'off' : null;
}
