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
 */
import { BoxTree, clashOf, corner, inside, shapeOf, treeOf, type Shape, type Solid, type Soup } from './clashgeom';
import { gapOf } from './gapgeom';

export type V3 = [number, number, number];
export type P2 = [number, number];

/** 좌표의 반올림으로 보는 어긋남(m) — 간섭 찾기의 최소 깊이와 같다 */
const LEAST = 0.003;
/** 구멍의 여유를 재는 한도(m). 이보다 넓으면 넓다고만 적는다 */
export const WIDEST = 1;
/** 면의 폭보다 길지만 이 배수까지는 가를 수 없는 것으로 둔다(기초 보를 가로지르는 관) */
const THICK = 3;
const FAMILIES = 64;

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
const sidesOf = (P: readonly P2[]): V3[] =>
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
const outside = (S: readonly V3[], p: P2): number => S.reduce((m, [a, b, c]) => Math.max(m, a * p[0] + b * p[1] - c), -Infinity);
const alike = (P: readonly P2[], Q: readonly P2[]): boolean => {
  const [s, t] = [sidesOf(P), sidesOf(Q)];
  return P.every((p) => outside(t, p) <= LEAST) && Q.every((p) => outside(s, p) <= LEAST);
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
  n: V3;
  /** 면 위의 두 축: 벽이면 가로와 세로(위쪽), 바닥이면 모형의 X쪽과 Y쪽 */
  u: V3;
  v: V3;
  levels: Level[];
}

function axesOf(n: V3): [V3, V3] {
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
        levels.push({ z: z / area, way, open: part.some((x) => x.s === s.sheet), T, box, tree: null });
      }
    }
    out.push({ n, u, v, levels: levels.sort((a, b) => a.z - b.z) });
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
/** 단면이 면에 놓인 꼴. 그 자리에 면이 없으면 null. holed는 부재에 개구부가 적혔는지 */
function* lookAt(l: Level, P: readonly P2[], holed: boolean): Generator<void, Look | null> {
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
  const edge = Q.some((p, i) => i % step === 0 && !on(p) && !within(p));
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
interface Spine {
  d: V3;
  u: V3;
  v: V3;
  lo: number;
  hi: number;
  P: P2[];
}
const spines = new WeakMap<Shape, { it: Spine | null }>();
function spineOf(s: Shape): Spine | null {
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
/** 가를 수 없는 까닭: 닫히지 않은 형상 · 갈래가 여럿 · 곧지 않거나 끝이 면에 걸침 · 가장자리까지 트인 구멍 · 면의 폭보다 긴 두께 · 굽었거나 나란하지 않은 두 면 · 속에서 이어진 두 관 */
export type Doubt = 'open' | 'split' | 'bent' | 'brim' | 'thick' | 'curved' | 'joined';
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
}
/** 볼록 다각형 A(z0)를 D만큼 기울여 z1까지 뽑은 기둥 */
function* prism(f: Family, A: readonly P2[], z0: number, z1: number, D: P2): Generator<void, Shape> {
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

/** 관의 방향에 수직인 단면에서 둥근지 본다: 꼭짓점이 모두 가운데에서 같은 거리(반지름의 0.4 % 안)이고 여덟이 넘어야 한다. 지름은 꼭짓점을 지나는 원의 것 */
function roundOf(Q: readonly P2[]): number {
  if (Q.length < 8) return 0;
  const { c } = middle(Q);
  const [least, most] = Q.map((p) => Math.hypot(p[0] - c[0], p[1] - c[1])).reduce(([a, b], r) => [Math.min(a!, r), Math.max(b!, r)], [Infinity, 0]) as P2;
  return most - least <= Math.max(2e-4, most * 0.004) ? most * 2 : 0;
}

/** 면에서 자른 단면 P와 기울기 D(면에 곧은 1 m마다 면 위에서 가는 만큼)로 크기와 자리를 적는다 */
function measure(f: Family, P: readonly P2[], c: P2, z: number, t: number, D: P2): Omit<Pass, 'state' | 'doubt' | 'depth' | 'gap'> {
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

/** 점에서 그 방향으로 그은 선분이 부재를 뚫고 나가면 그 처음과 끝의 거리. 겉을 두 번 넘게 지나고 두 끝은 입체 밖이라야 한다 */
function* threads(soups: readonly Soup[], solids: readonly Solid[], p: V3, d: V3, len: number): Generator<void, P2 | null> {
  const q: V3 = [p[0] + d[0] * len, p[1] + d[1] * len, p[2] + d[2] * len];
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
  const [lo, hi] = [at.reduce((a, b) => Math.min(a, b), Infinity), at.reduce((a, b) => Math.max(a, b), -Infinity)];
  return hi - lo > 1e-4 && !solids.some((s) => inside(s, p) || inside(s, q)) ? [lo, hi] : null;
}

/**
 * 관 하나와 부재 하나. holed는 부재에 개구부가 적혔는지다. 지나는 자리마다 하나씩(떨어진 두 장을 뚫으면 둘) 주고, 지나지 않으면 겹친 것만 까닭을 준다
 */
export function* passesOf(run: Shape, member: Shape, holed: boolean): Generator<void, { list: Pass[]; ends: End[]; miss: Miss | null }> {
  const soups = soupsOf(run);
  const faces = yield* facesOf(member);
  const list: Pass[] = [];
  /** 자리마다 그것을 본 면의 묶음 */
  const from: number[] = [];
  const ends: End[] = [];
  let [along, edge, one] = [false, false, false];
  const mid = [0, 1, 2].map((k) => (run.box[k]! + run.box[k + 3]!) / 2);
  const side = [0, 1, 2].map((k) => (run.box[k + 3]! - run.box[k]!) / 2);
  const touches = (b: Float64Array): boolean => [0, 1, 2].every((k) => b[k]! <= run.box[k + 3]! + LEAST && b[k + 3]! >= run.box[k]! - LEAST);

  for (const [family, f] of faces.entries()) {
    const { n, u, v } = f;
    const [m, r] = [dot(n, mid), Math.abs(n[0]) * side[0]! + Math.abs(n[1]) * side[1]! + Math.abs(n[2]) * side[2]! + LEAST];
    if (!f.levels.some((l) => Math.abs(l.z - m) <= r && touches(l.box))) continue;
    yield;
    const [lo, hi] = reachOf(soups, n);
    const e = Math.min(LEAST, (hi - lo) / 4);
    interface Item extends Look {
      l: Level;
      z: number;
      P: P2[];
      split: boolean;
    }
    const items: Item[] = [];
    for (const l of f.levels) {
      if (l.z < lo - LEAST || l.z > hi + LEAST || !touches(l.box)) continue;
      const z = Math.min(hi - e, Math.max(lo + e, l.z + l.way * e));
      const cuts = slice(soups, n, u, v, z);
      yield;
      if (!cuts.length) continue;
      const look = yield* lookAt(l, cuts[0]!, holed);
      if (look) items.push({ l, z, P: cuts[0]!, split: cuts.length > 1, ...look });
    }
    // 맞닿은 켜에서는 앞 켜의 나는 면이 먼저다: 이미 살 속인데 드는 면이 3 mm 안으로 앞서면 바꾼다
    for (let i = 0, open = 0; i + 1 < items.length; open += items[i++]!.l.way) if (open > 0 && items[i]!.l.way > 0 && items[i + 1]!.l.way < 0 && items[i + 1]!.l.z - items[i]!.l.z <= LEAST) [items[i], items[i + 1]] = [items[i + 1]!, items[i]!];
    // 드는 면들과 나는 면들이 번갈아 나온다. 같은 쪽 면이 이어지면(움푹한 자리·층진 구멍) 가장 바깥 것을 쓰되, 관의 자리에 살이 있는 것을 먼저 본다
    const spans: { a: Item | null; b: Item | null }[] = [];
    const pick = (part: Item[]): Item | null => part.find((x) => x.cover > 0) ?? part[0] ?? null;
    for (let i = 0; i < items.length; ) {
      const first = i;
      while (i < items.length && items[i]!.l.way > 0) i++;
      const turn = i;
      while (i < items.length && items[i]!.l.way < 0) i++;
      const [a, b] = [pick(items.slice(first, turn)), pick(items.slice(turn, i).reverse())];
      const last = spans.at(-1);
      if (!last?.b || !a || a.l.z - last.b.l.z > LEAST) {
        spans.push({ a, b });
        continue;
      }
      // 맞닿은 켜는 한 두께다. 구멍이 뚫린 켜와 뚫리지 않은 켜가 이어지면 움푹한 자리처럼 살이 있는 켜만 센다
      const [was, now] = [last, { a, b }].map((x) => !!(x.a?.cover || x.b?.cover));
      if (was || !now) last.b = was && !now ? last.b : b;
      else spans[spans.length - 1] = { a, b };
    }
    const had = list.length;
    let long = false;
    for (const { a, b } of spans) {
      // 앞 켜에서 나오기만 하고 맞닿은 뒤 켜에 들기만 했다: 두 켜에 걸쳐 묻힌 것이라 지난 면이 없다
      if (!a && !b) continue;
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
      const [A, B] = [a!, b!];
      const t = B.l.z - A.l.z;
      if (A.edge || B.edge) edge = true;
      if (A.edge || B.edge || t < 1e-4 || B.z <= A.z) continue;
      const [ca, cb] = [middle(A.P).c, middle(B.P).c];
      const wide = Math.min(yield* widthAt(A.l, ca), yield* widthAt(B.l, cb));
      if (t > wide * THICK + LEAST) {
        along = long = true;
        continue;
      }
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
      const post = yield* prism(f, slide(A.P, A.l.z), A.l.z, B.l.z, D);
      const hit = yield* clashOf(post, member, LEAST);
      const gap = hit ? null : ((yield* gapOf(post, member, WIDEST))?.dist ?? Infinity);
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
      const twin = list.find((x, i) => from[i] !== family && Math.hypot(x.at[0] - size.at[0], x.at[1] - size.at[1], x.at[2] - size.at[2]) < Math.max(x.t, t));
      const pass: Pass = { state: doubt ? 'unsure' : !hit ? 'hole' : A.cover === 1 && B.cover === 1 ? 'none' : 'short', doubt, ...size, depth: hit?.depth ?? 0, gap };
      // 한 자리를 두 방향의 면에서 다 본 것이면 얇은 쪽
      if (!twin) {
        list.push(pass);
        from.push(family);
      } else if (t < twin.t) {
        from[list.indexOf(twin)] = family;
        list[list.indexOf(twin)] = pass;
      }
    }

    // 벽 속을 따라가며 문 자리와 그 옆의 좁은 살까지 지나는 관이면 그 살만 뚫은 것이 아니다
    if (long) list.length = from.length = had;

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
      for (const l of far) {
        const look = yield* lookAt(l, moved(x.P, D[0] * (l.z - x.z), D[1] * (l.z - x.z)), holed);
        if (!look) continue;
        const t = Math.abs(l.z - x.l.z);
        if (look.edge) return null;
        if (t > THICK * Math.min(yield* widthAt(x.l, c), yield* widthAt(l, [c[0] + D[0] * (l.z - x.z), c[1] + D[1] * (l.z - x.z)])) + LEAST) {
          along = true;
          return null;
        }
        const zm = (l.z + x.l.z) / 2;
        const at: P2 = [c[0] + D[0] * (zm - x.z), c[1] + D[1] * (zm - x.z)];
        const pass: Pass = { state: 'unsure', doubt: 'joined', ...measure(f, x.P, at, zm, t, D), depth: 0, gap: null };
        return { a: Math.min(l.z, x.l.z), b: Math.max(l.z, x.l.z), way, to: stop, c: at, size: Math.sqrt(area) / 2, pass };
      }
      return null;
    }
  }
  if (list.length) return { list, ends: [], miss: null };
  const s = spineOf(run);
  if (!along && !ends.length && s) {
    const inner = inset(s.P, LEAST);
    // 축에 나란한 0이 반직선 셈의 나눗셈에 들지 않게 아주 조금 비튼다
    const d = unit([s.d[0] + 1.3e-7, s.d[1] - 1.7e-7, s.d[2] + 2.1e-7]);
    const [start, len] = [s.lo - 1e-4, s.hi - s.lo + 2e-4];
    const { c } = middle(s.P);
    const thread = (p: P2): Generator<void, P2 | null> => threads(soupsOf(member), member.solids, [0, 1, 2].map((k) => s.u[k]! * p[0] + s.v[k]! * p[1] + s.d[k]! * start) as V3, d, len);
    const core = yield* thread(c);
    let through = !!core;
    for (const [i, p] of inner.entries()) {
      if (!through) break;
      if (i % Math.max(1, Math.floor(inner.length / 16))) continue;
      yield;
      through = !!(yield* thread(p));
    }
    if (core && through) {
      const own: Family = { n: s.d, u: s.u, v: s.v, levels: [] };
      return { list: [{ state: 'unsure', doubt: member.solids.length ? 'curved' : 'open', ...measure(own, s.P, c, start + (core[0] + core[1]) / 2, 0, [0, 0]), angle: NaN, depth: 0, gap: null }], ends: [], miss: null };
    }
  }
  if (!(yield* clashOf(run, member, LEAST))) return { list, ends, miss: null };
  if (along) return { list, ends, miss: 'along' };
  if (ends.length) return { list, ends, miss: 'end' };
  if (edge) return { list, ends, miss: 'edge' };
  // 한쪽 면이라도 지났거나 한쪽 끝이 밖이면 속에서 끝난 것이고, 겉을 지나지 않았으면 통째로 묻힌 것이다
  const reach = [0, 1, 2].some((k) => run.box[k]! < member.box[k]! - LEAST || run.box[k + 3]! > member.box[k + 3]! + LEAST);
  return { list, ends, miss: one || reach ? 'end' : 'along' };
}
