/**
 * 방을 두르는 벽면들과 거기 난 문과 창(81차, 순수 — DOM 없음): 방 안의 치수(roomdims.ts)가 벽마다의 길이와 안벽의 문의 자리를 적을 때 쓴다.
 *
 * - 방의 빈칸(walldims.ts Ground)의 둘레를 칸의 변마다 따라가며 바로 앞의 벽면을 찾아, 같은 직선(1 cm 안)에 놓인 것끼리 한 벽면으로 묶는다. 칸은 차례를 찾는 데만 쓰고, 자리는 모두 도면에 그린 단면선에서 얻는다
 * - 두 벽면이 만나는 귀는 두 직선이 만나는 점이다. 거의 나란하면(10° 안으로 꺾인 벽, 두께가 달라 어긋난 벽) 그 자리의 꼭짓점이다.
 *   벽면이 없는 데(문과 창, 벽에서 나온 기둥)는 0.7 m 안에서 이어진 것으로 본다. 유리벽이나 굽은 벽으로 끊기면 귀를 모른다. 모든 귀를 알 때만 방이 벽으로 닫힌 것이다(closed)
 * - 벽면에 난 문과 창: 벽면 바로 뒤에서 벽 · 기둥 · 마감이 없는 0.3 m 넘는 구간이다. 벽 너머가 바깥이면 바깥벽의 것이라 뺀다. 문이 없는 통로도 두 벽 끝이 한 벽의 것이면 든다
 * - 일의 양: 방마다 (둘레의 칸 수) × (그 자리의 벽면의 수)와 (벽면의 수) × (그 둘레의 변의 수)
 */
import type { Paced } from './plancut';
import type { Edge, Ground } from './walldims';

type P2 = [number, number];
type Box = [number, number, number, number];
const dot = (a: Readonly<P2>, b: Readonly<P2>): number => a[0] * b[0] + a[1] * b[1];
const cross = (a: Readonly<P2>, b: Readonly<P2>): number => a[0] * b[1] - a[1] * b[0];

/** 한 벽면으로 보는 차이(m)와 각의 sin(0.3°), 꼭짓점을 귀로 쓰는 각의 sin(10°)과 두 꼭짓점의 사이(m) */
const LOOSE = 0.01;
const LEVEL = 5e-3;
const BLUNT = 0.17;
const JOINT = 0.02;
/** 벽면이 끊긴 데를 잇는 거리(m), 문과 창으로 보는 가장 짧은 구간(m), 벽면에 붙여 적은 마감의 두께(m) */
const REACH = 0.7;
const HOLE = 0.3;
const SKIN = 0.15;
/** 문짝에서 벽면까지의 가장 깊은 데(m) */
const REVEAL = 0.65;

/** 벽에 난 문이나 창, 통로 하나. 자리는 벽면을 걷는 쪽(t)의 좌표다 */
export interface Hole {
  s: number;
  e: number;
  /** 앞쪽과 뒤쪽에서 벽을 따라 처음 막히는 자리: 방의 귀나 벽에서 나온 기둥. 모르면 null */
  lo: number | null;
  hi: number | null;
  /** 벽의 두께 가운데에서 본 가운데: 벽 너머의 방에서 본 것과 같은 것인지 */
  mid: P2;
}
/** 벽면 하나: 방을 보는 단위 벡터 n과 그 좌표 w, 방을 왼쪽에 두고 걷는 쪽 t와 그 좌표의 두 귀(모르면 null) */
export interface Side {
  n: P2;
  t: P2;
  w: number;
  a: number | null;
  b: number | null;
  /** 귀가 직각보다 좁으면 벽면에서 1 m 떨어진 데에 이웃한 벽이 파고든 길이 */
  lean: [number, number];
  holes: Hole[];
}
/** 층에서 찾는 것들: 상자에 닿는 벽면 · 마감의 변, 모든 벽과 기둥과 마감의 변 */
export interface Lookup {
  walls: (b: Box) => Edge[];
  skins: (b: Box) => Edge[];
  solids: (b: Box) => Edge[];
  solid: (p: P2) => boolean;
}
interface Run {
  /** 가장 긴 변, 처음과 끝에 닿은 변, 그 직선에 놓인 변들 */
  e: Edge;
  first: Edge;
  last: Edge;
  edges: Set<Edge>;
  /** 처음과 끝의 칸 변, 그 수 */
  from: P2;
  to: P2;
  n: number;
  /** 앞의 벽면과의 사이에 벽면이 없던 칸 변들 */
  gap: P2[];
}

const around = (p: Readonly<P2>, r: number): Box => [p[0] - r, p[1] - r, p[0] + r, p[1] + r];
/** 변의 직선에서 n 쪽으로 떨어진 거리 */
const off = (e: Edge, p: Readonly<P2>): number => (p[0] - e.p[0]) * e.n[0] + (p[1] - e.p[1]) * e.n[1];
/** 걷는 쪽: 속이 왼쪽인 변을 거꾸로 */
const walk = (e: Edge): P2 => [(e.p[0] - e.q[0]) / e.len, (e.p[1] - e.q[1]) / e.len];
const toSeg = (p: P2, a: P2, b: P2): number => {
  const d: P2 = [b[0] - a[0], b[1] - a[1]];
  const f = Math.max(0, Math.min(1, dot([p[0] - a[0], p[1] - a[1]], d) / (dot(d, d) || 1)));
  return Math.hypot(p[0] - a[0] - d[0] * f, p[1] - a[1] - d[1] * f);
};
/** 점 p의 자리에서 두 변이 한 직선인지 */
const aligned = (e: Edge, f: Edge, p: P2): boolean => !e.bent && !f.bent && dot(e.n, f.n) > 0 && Math.abs(cross(e.n, f.n)) <= LEVEL && Math.abs(off(e, p) - off(f, p)) <= LOOSE;

/** 방 하나를 두르는 벽면들. cells와 own은 방의 빈칸, of는 칸마다의 방의 번호 */
export function* sidesOf(ground: Ground, cells: readonly number[], own: (i: number) => boolean, look: Lookup): Paced<{ sides: Side[]; closed: boolean }> {
  const c = ground.size;
  const sides: Side[] = [];
  let closed = false;
  for (const [i, loop] of (yield* ground.rim(cells, own)).entries()) {
    const runs = yield* runsOf(loop, c, look);
    // 벽이 닿지 않는 둘레: 바깥 둘레면 벽으로 닫힌 방이 아니고, 안의 것이면 기둥이다
    if (!runs.length) continue;
    const found = join(runs);
    if (!i) closed = true;
    if (!found.whole || runs.length < 3) closed = false;
    for (const s of found.sides) {
      yield;
      holesOf(s, ground, look);
      sides.push(s.side);
    }
  }
  return { sides, closed };
}

/** 둘레의 칸 변마다 바로 앞의 벽면을 찾아 이어진 것끼리 묶는다 */
function* runsOf(loop: readonly { at: P2; out: P2 }[], c: number, { walls, skins }: Lookup): Paced<Run[]> {
  const runs: Run[] = [];
  let gap: P2[] = [];
  for (const [n, { at, out }] of loop.entries()) {
    if (n % 512 === 511) yield;
    let [best, least] = [null as Edge | null, Infinity];
    for (const e of walls(around(at, 1.7 * c))) {
      const d = off(e, at);
      if (d < -1e-6 || d > 1.6 * c || dot(e.n, out) > -0.2) continue;
      const s = dot([at[0] - e.q[0], at[1] - e.q[1]], walk(e));
      const over = Math.max(0, 0 - s, s - e.len);
      if (over <= c && d + over < least) [best, least] = [e, d + over];
    }
    if (best && !best.bent) {
      let deep = 0;
      const base = best;
      for (const f of skins(around(at, 1.7 * c + SKIN))) {
        const h = off(base, f.p);
        const s = dot([at[0] - f.q[0], at[1] - f.q[1]], walk(f));
        if (dot(f.n, base.n) > 0 && Math.abs(cross(f.n, base.n)) <= LEVEL && h > deep && h <= SKIN && s > 0 - c && s < f.len + c) [best, deep] = [f, h];
      }
    }
    const last = runs[runs.length - 1];
    // 굽은 벽은 어느 귀로도 잇지 않는다(아래의 견줌이 모두 거짓이 되는 자리)
    if (!best || best.bent) gap.push(best ? [NaN, NaN] : at);
    else if (last && !gap.length && aligned(last.last, best, at)) {
      last.edges.add(best);
      if (best.len > last.e.len) last.e = best;
      [last.last, last.to] = [best, at];
      last.n++;
    } else {
      runs.push({ e: best, first: best, last: best, edges: new Set([best]), from: at, to: at, n: 1, gap });
      gap = [];
    }
  }
  if (!runs.length) return [];
  runs[0]!.gap = [...gap, ...runs[0]!.gap];
  const prev = (i: number): number => (i + runs.length - 1) % runs.length;
  // 같은 직선에 다시 놓인 것: 문과 창, 벽에서 나온 기둥, 칸 하나만 한 턱을 지난 것
  const merge = (a: Run, b: Run): boolean => {
    if (a === b || !aligned(a.last, b.first, b.from) || !b.gap.every((p) => Math.abs(off(a.e, p)) <= REACH) || dot([b.from[0] - a.to[0], b.from[1] - a.to[1]], walk(a.e)) < -2 * c) return false;
    b.edges.forEach((e) => a.edges.add(e));
    if (b.e.len > a.e.len) a.e = b.e;
    [a.last, a.to] = [b.last, b.to];
    a.n += b.n;
    return true;
  };
  /** 칸 하나만 보인 b가 한 벽면의 턱이거나, 귀에서 어느 한쪽 벽면에 바짝 붙은 조각(통로의 문설주)인지 */
  const tiny = (a: Run, b: Run, d: Run): boolean =>
    aligned(a.last, d.first, d.from) ? Math.abs(off(a.e, b.from)) <= 2 * c : Math.abs(cross(a.e.n, d.e.n)) > BLUNT && [a, d].some((x) => dot(x.e.n, b.e.n) > 0 && Math.abs(cross(x.e.n, b.e.n)) <= LEVEL && Math.abs(off(x.e, b.e.p)) <= 2 * c);
  const tidy = (): void => {
    for (let again = true; again; ) {
      again = false;
      for (let i = 0; i < runs.length && runs.length > 1; i++) {
        const [a, b, d] = [runs[prev(i)]!, runs[i]!, runs[(i + 1) % runs.length]!];
        if (!merge(a, b)) {
          if (!(runs.length > 2 && b.n === 1 && a !== d && tiny(a, b, d))) continue;
          d.gap = [...b.gap, b.from, ...d.gap];
        }
        runs.splice(i, 1);
        i = Math.max(-1, i - 2);
        again = true;
      }
    }
  };
  tidy();
  // 문짝이 든 벽 두께의 옆면: 칸이 벽 속으로 들어간 짧은 데다. 벽면에서 볼록하게 꺾여 들어가고, 거기서 문짝이 직각으로 뻗는다
  const jamb = (i: number): boolean => {
    const [a, r, b] = [runs[prev(i)]!, runs[i]!, runs[(i + 1) % runs.length]!];
    if (r.n * c > REVEAL || a === b) return false;
    // 두 문 사이에 남은 짧은 벽면: 문 너머에서 같은 직선의 벽면이 이어진다
    const near = [1, 2, 3].flatMap((d) => [runs[(i + d) % runs.length]!, runs[(i + d * (runs.length - 1)) % runs.length]!]);
    if (near.some((x) => x !== r && aligned(r.e, x.e, x.from))) return false;
    // 사이의 벽면이 칸보다 좁아 보이지 않았으면 그 너머의 나란한 벽으로 바로 넘어간다
    const into = (x: Run, y: Run): boolean => ((t) => t < -BLUNT || (Math.abs(t) <= LEVEL && dot(x.e.n, y.e.n) > 0 && Math.abs(off(x.e, y.e.p)) <= 2.5 * c))(cross(walk(x.e), walk(y.e)));
    const across = (p: P2, q: P2): boolean => ((d: P2) => Math.abs(dot(d, walk(r.e))) < Math.abs(cross(d, walk(r.e))))([q[0] - p[0], q[1] - p[1]]);
    return (b.gap.length * c >= HOLE / 2 && into(a, r) && across(r.to, b.gap[b.gap.length - 1]!)) || (r.gap.length * c >= HOLE / 2 && into(r, b) && across(r.gap[0]!, r.from));
  };
  for (let i = 0; i < runs.length; i++) {
    if (runs.length < 3 || !jamb(i)) continue;
    const [r, next] = [runs[i]!, runs[(i + 1) % runs.length]!];
    next.gap = [...r.gap, r.from, r.to, ...next.gap];
    runs.splice(i, 1);
    i = Math.max(-1, i - 2);
  }
  tidy();
  return runs;
}

interface Found {
  side: Side;
  run: Run;
}
/** 이웃한 두 벽면의 귀(맨 위 주석)에서 벽면마다의 두 끝. whole은 귀를 모두 찾았는지 */
function join(runs: readonly Run[]): { sides: Found[]; whole: boolean } {
  const sides = runs.map((run): Found => {
    const { e, edges } = run;
    // 벽면이 조금 어긋난 토막들이면 방 쪽으로 가장 나온 것
    const w = [...edges].reduce((m, f) => Math.max(m, dot(f.p, e.n)), -Infinity);
    return { run, side: { n: e.n, t: walk(e), w, a: null, b: null, lean: [0, 0], holes: [] } };
  });
  let whole = runs.length > 1;
  runs.forEach((next, i) => {
    const [A, B] = [sides[(i + runs.length - 1) % runs.length]!, sides[i]!];
    const x = A === B ? null : corner(A.run, next);
    if (!x) return void (whole = false);
    A.side.b = dot(x[0], A.side.t);
    B.side.a = dot(x[1], B.side.t);
    const [c, s] = [dot(A.side.t, B.side.t), cross(A.side.t, B.side.t)];
    if (c < -1e-3 && s > 0) A.side.lean[1] = B.side.lean[0] = 0 - c / s;
  });
  return { sides, whole };
}
/** 벽면 a에서 b로 넘어가는 귀: 두 벽면 위의 자리 */
function corner(a: Run, b: Run): [P2, P2] | null {
  const [t, u] = [walk(a.e), walk(b.e)];
  const turn = cross(t, u);
  let at: [P2, P2];
  if (Math.abs(turn) > BLUNT) {
    // a.to + t · f 가 b의 직선 위에 있는 자리
    const f = (0 - off(b.e, a.e.p)) / dot(t, b.e.n);
    const x: P2 = [a.e.p[0] + t[0] * f, a.e.p[1] + t[1] * f];
    at = [x, x];
  } else {
    if (dot(t, u) < 0) return null;
    const [p, q] = [a.last.p, b.first.q];
    // 거의 나란한 두 벽: 꼭짓점이 맞닿았거나, 어긋난 데면 방 쪽으로 나온 벽의 꼭짓점
    if (Math.hypot(p[0] - q[0], p[1] - q[1]) <= JOINT) at = [p, q];
    else if (Math.abs(turn) > LEVEL) return null;
    else ((x: P2) => (at = [x, x]))(off(a.e, q) > 0 ? q : p);
    at = at!;
  }
  // 벽면에서 귀까지, 벽면이 없던 데가 그 가까이여야 한다
  const near = (p: P2): boolean => Math.min(toSeg(p, a.to, at[0]), toSeg(p, at[1], b.from)) <= REACH;
  if (dot([at[0][0] - a.to[0], at[0][1] - a.to[1]], t) < -0.2 || dot([b.from[0] - at[1][0], b.from[1] - at[1][1]], u) < -0.2 || !b.gap.every(near)) return null;
  return b.gap.length || Math.max(Math.hypot(at[0][0] - a.to[0], at[0][1] - a.to[1]), Math.hypot(at[1][0] - b.from[0], at[1][1] - b.from[1])) <= REACH ? at : null;
}

/** 벽면에 난 문과 창을 찾는다 */
function holesOf({ side, run }: Found, ground: Ground, { solids, solid }: Lookup): void {
  const { n, t, w } = side;
  const c = ground.size;
  const [from, to] = [side.a ?? dot(run.from, t), side.b ?? dot(run.to, t)];
  if (to - from < HOLE) return;
  const at = (s: number, d: number): P2 => [t[0] * s + n[0] * d, t[1] * s + n[1] * d];
  const [p, q] = [at(from, w), at(to, w)];
  const near = solids([Math.min(p[0], q[0]) - 0.1, Math.min(p[1], q[1]) - 0.1, Math.max(p[0], q[0]) + 0.1, Math.max(p[1], q[1]) + 0.1]);
  /** 깊이 d의 선에서 벽이나 기둥의 속인 구간들(걷는 쪽으로 차례대로, 0.02 m 안의 틈은 이어서) */
  const scan = (d: number): [number, number][] => {
    const stops = near.flatMap((e) => {
      const [v0, v1] = [dot(e.p, n), dot(e.q, n)];
      const s = dot(e.p, t) + ((dot(e.q, t) - dot(e.p, t)) * (d - v0)) / (v1 - v0);
      return v0 > d !== v1 > d && s > from && s < to ? [s] : [];
    });
    const out: [number, number][] = [];
    let last = from;
    for (const s of [...stops.sort((x, y) => x - y), to]) {
      if (s - last > 1e-6 && solid(at((last + s) / 2, d))) {
        const run = out[out.length - 1];
        if (run && last - run[1] <= JOINT) run[1] = s;
        else out.push([last, s]);
      }
      last = s;
    }
    return out;
  };
  // 바로 뒤: 조금 어긋난 토막들까지 지나는 깊이. 바로 앞에는 벽에서 나온 기둥이 있다
  const [full, posts] = [scan(w - LOOSE - 2e-3), scan(w + 0.03)];
  const ends = [...run.edges].flatMap((e) => [dot(e.p, t), dot(e.q, t)]);
  /** 비스듬한 문설주면 벽면 위의 꼭짓점 */
  const exact = (s: number): number => ((x) => (Math.abs(x - s) <= 0.05 ? x : s))(ends.reduce((m, x) => (Math.abs(x - s) < Math.abs(m - s) ? x : m), Infinity));
  let last = from;
  for (const [x, y] of [...full, [to, to] as [number, number]]) {
    const [s, e] = [last, Math.min(x, to)];
    last = Math.max(last, y);
    if (e - s < HOLE) continue;
    const hole = [s > from ? exact(s) : s, e < to ? exact(e) : e] as const;
    /** 문설주에서 잰 벽의 두께(사이가 SKIN 안으로 빈 겹벽까지) */
    const deep = [hole[0] - 0.03, hole[1] + 0.03].reduce((m, x) => {
      let [d, seen] = [LOOSE + 5e-3, 0];
      for (; d < 1.5 && d - seen <= SKIN; d += 0.01) if (solid(at(x, w - d))) seen = d;
      // 귀에 붙은 문은 한쪽 문설주가 다른 벽의 면이라 그쪽은 끝없이 깊다
      return seen ? Math.min(m, seen) : m;
    }, 1.5);
    const mid = (hole[0] + hole[1]) / 2;
    if ([1.6 * c, 0.3, 0.5].some((d) => ((o: P2) => ground.outside(...o))(at(mid, w - deep - d)))) continue;
    const lo = posts.reduce((m, [, y1]) => (y1 <= hole[0] + JOINT ? Math.max(m, Math.min(y1, hole[0])) : m), -Infinity);
    const hi = posts.reduce((m, [x1]) => (x1 >= hole[1] - JOINT ? Math.min(m, Math.max(x1, hole[1])) : m), Infinity);
    side.holes.push({
      s: hole[0],
      e: hole[1],
      lo: side.a === null ? (lo > -Infinity ? lo : null) : Math.max(lo, side.a),
      hi: side.b === null ? (hi < Infinity ? hi : null) : Math.min(hi, side.b),
      mid: at(mid, w - deep / 2),
    });
  }
}
