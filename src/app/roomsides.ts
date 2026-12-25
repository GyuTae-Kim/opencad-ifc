/**
 * 방을 두르는 벽면들과 거기 난 문과 창(81차, 순수 — DOM 없음): 방 안의 치수(roomdims.ts)가 벽마다의 길이와 안벽의 문의 자리를 적을 때 쓴다.
 *
 * - 방의 빈칸(walldims.ts Ground)의 둘레를 칸의 변마다 따라가며 바로 앞의 벽면을 찾아, 같은 직선(1 cm 안)에 놓인 것끼리 한 벽면으로 묶는다. 칸은 차례를 찾는 데만 쓰고, 자리는 모두 도면에 그린 단면선에서 얻는다
 * - 두 벽면이 만나는 귀는 두 직선이 만나는 점이다. 거의 나란하면(10° 안으로 꺾인 벽, 두께가 달라 어긋난 벽) 그 자리의 꼭짓점이다.
 *   칸보다 좁은 벽면(문과 귀 사이의 60 mm)은 보이지 않으므로, 귀 바로 너머에 이웃한 벽이 있거나 제 벽이 끝났는지를 단면선으로 확인하고, 아니면 귀를 모르는 것으로 둔다(sure).
 *   벽면이 없는 데(문과 창, 벽에서 나온 기둥)는 0.7 m 안에서 이어진 것으로 본다. 유리벽이나 굽은 벽으로 끊기면 귀를 모른다. 모든 귀를 알 때만 방이 벽으로 닫힌 것이다(closed)
 * - 문설주와 벽 두께의 옆면은 방의 벽면이 아니다: 벽의 끝에서 문이나 창을 지나 마주 보는 벽까지의 네모(Bands)를 단면선에서 찾아, 그 안의 칸은 벽면이 없는 것으로 본다.
 *   벽이 거의 다 개구부라 벽면이 하나도 보이지 않으면 그 네모의 앞면이 그 벽의 직선이다
 * - 벽면에 난 문과 창: 벽면 바로 뒤에서 벽 · 기둥 · 마감이 없는 0.3 m 넘는 구간이다. 벽 너머가 바깥이면 바깥벽의 것이라 뺀다. 문이 없는 통로도 두 벽 끝이 한 벽의 것이면 든다
 * - 일의 양: 방마다 (둘레의 칸 수) × (그 자리의 벽면의 수)와 (벽면의 수) × (그 둘레의 변의 수)
 */
import type { Paced } from './plancut';
import { boxOf, Near, Shelf, touching, turned, within, type Box } from './shelf';
import { solidAt, type Edge, type Ground, type Walls } from './walldims';
import type { Wide } from './widest';

type P2 = [number, number];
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
/** 개구부의 가장 넓은 폭(m)과, 문틀이 문설주에서 떨어진 거리(m) */
const WIDE = 12;
const FRAME = 0.15;
/** 벽 끝에서 이보다 가까운 벽은 맞닿은 것으로 보고(m), 이보다 얇은 것은 벽의 두께로 보지 않는다(m) */
const SLIM = 0.02;
const TINY = 1e-6;

/** 벽에 난 문이나 창, 통로 하나. 자리는 벽면을 걷는 쪽(t)의 좌표다 */
export interface Hole {
  s: number;
  e: number;
  /** 앞쪽과 뒤쪽에서 벽을 따라 처음 막히는 자리: 방의 귀나 벽에서 나온 기둥. 모르면 null */
  lo: number | null;
  hi: number | null;
  /** 벽의 두께 가운데에서 본 가운데: 벽 너머의 방에서 본 것과 같은 것인지 */
  mid: P2;
  /** 절단 높이의 폭이 아니라 가장 넓은 폭으로 적은 것(82차), 이웃한 것과 겹쳐 그러지 못한 것 */
  wide?: Wide;
  kept?: true;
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
  bands: Bands;
  /** 높이마다 폭이 다른 개구부(82차)의 문설주 자리들 */
  wides: Shelf<{ from: P2; to: P2; wide: Wide }>;
}
/** 개구부들이 벽의 두께에서 차지하는 네모 */
export interface Bands {
  /** 점이 그 네모의 속인지. pad는 벽의 앞뒤로 넓힌 폭 */
  has: (p: Readonly<P2>, pad: number) => boolean;
  /** 점이 든 개구부들에서 out 쪽을 막는 앞면(여럿이면 방 쪽으로 가장 나온 것). 없으면 null */
  face: (p: Readonly<P2>, pad: number, out: Readonly<P2>) => Edge | null;
  /** 점이 든 개구부에서 벽의 두께. 없으면 0 */
  deep: (p: Readonly<P2>) => number;
  /** 점이 벽(기둥이 아니라)의 속인지 */
  wall: (p: P2) => boolean;
  list: readonly Band[];
}
/** 개구부 하나: 한 귀 o에서 개구부의 폭을 따라 n으로 wide, 벽의 두께를 따라 v로 deep */
interface Band {
  o: P2;
  n: P2;
  v: P2;
  wide: number;
  deep: number;
  /** 벽의 두 면을 이은 앞면들 */
  faces: [Edge, Edge];
}
/**
 * 층의 모든 개구부: 한 벽의 두 끝 사이(walldims.ts gaps)와, 문이나 창이 닿은 벽의 끝에서 마주 보는 벽까지. 벽 끝의 세 자리에서 곧게 나가 만난 거리가 모두 같아야 한다:
 * 귀에 붙은 문의 문설주이면서 그 너머로 방의 벽면이 이어지는 변은 방 쪽의 자리에서 더 먼 벽을 만난다. 문이나 창이 그 사이를 다 막아야 한다(짧은 벽면 앞에 다른 벽의 문이 있는 것은 아니다)
 */
export function* bandsOf({ edges, gaps, fillers, regions }: Pick<Walls, 'edges' | 'gaps' | 'fillers' | 'regions'>): Paced<Bands> {
  const list: Band[] = [];
  const shelf = new Shelf<Band>();
  const put = (o: Readonly<P2>, to: Readonly<P2>, side: Readonly<P2>): void => {
    const wide = Math.hypot(to[0] - o[0], to[1] - o[1]);
    if (!wide) return;
    const n: P2 = [(to[0] - o[0]) / wide, (to[1] - o[1]) / wide];
    // 두께는 폭에 직각으로: 굽은 벽에서는 문설주가 비스듬하다
    const across = cross(n, [side[0] - o[0], side[1] - o[1]]);
    const [v, deep]: [P2, number] = across < 0 ? [[n[1], 0 - n[0]], 0 - across] : [[0 - n[1], n[0]], across];
    if (deep < TINY) return;
    /** p에서 q로 가며 오른쪽을 보는 변(walldims.ts Edge) */
    const front = (p: P2, q: P2, m: P2): Edge => ((turned) => ({ p: turned ? q : p, q: turned ? p : q, n: m, len: wide, id: -1, part: -1, wall: false, bent: false, cap: false, beside: [] }))(cross([q[0] - p[0], q[1] - p[1]], m) > 0);
    const [near, far]: [P2, P2] = [[o[0] + v[0] * deep, o[1] + v[1] * deep], [to[0] + v[0] * deep, to[1] + v[1] * deep]];
    const band: Band = { o: [...o], n, v, wide, deep, faces: [front([...o], [...to], [0 - v[0], 0 - v[1]]), front(near, far, v)] };
    list.push(band);
    shelf.add(boxOf([...o, ...to, ...near, ...far]), band);
  };
  for (const { sides: [[p, q], [r]] } of gaps) put(p, q, r);
  const flat = (list: readonly (readonly [P2, P2])[]): number[] => list.flatMap(([p, q]) => [...p, ...q]);
  const [frames, walls] = [new Near(flat(fillers)), new Near(flat(edges.map((e) => [e.p, e.q] as const)))];
  yield;
  for (const [i, e] of edges.entries()) {
    if (i % 256 === 255) yield;
    if (!e.wall || !e.cap) continue;
    const v: P2 = [(e.q[0] - e.p[0]) / e.len, (e.q[1] - e.p[1]) / e.len];
    const out = (s: number, c: number): P2 => [e.p[0] + e.n[0] * s + v[0] * c, e.p[1] + e.n[1] * s + v[1] * c];
    const [a, b] = [dot(e.p, e.n), dot(e.p, v)];
    const local: Box = [a - LOOSE, b, a + FRAME, b + e.len];
    if (!touching(turned(frames.in(boxOf([...out(0, 0), ...out(FRAME, 0), ...out(0, e.len), ...out(FRAME, e.len)])), e.n, v), local, 1)) continue;
    const met = walls.at(boxOf([...out(0, 0), ...out(WIDE, 0), ...out(0, e.len), ...out(WIDE, e.len)])).map((i) => edges[i / 4]!).filter((g) => dot(g.n, e.n) < -0.5);
    const far = [0.1, 0.5, 0.9].map((f) => {
      const o = out(0, e.len * f);
      return met.reduce((m, g) => {
        const s = (0 - off(g, o)) / dot(e.n, g.n);
        const at = dot([o[0] + e.n[0] * s - g.q[0], o[1] + e.n[1] * s - g.q[1]], walk(g));
        return s > SLIM && at >= 0 && at <= g.len ? Math.min(m, s) : m;
      }, Infinity);
    }) as [number, number, number];
    const wide = far[1];
    if (wide > WIDE || Math.abs(far[0] - wide) > LOOSE || Math.abs(far[2] - wide) > LOOSE) continue;
    // 문이나 창의 선들이 폭을 따라 차지한 구간
    const lines = turned(frames.in(boxOf([...out(0, 0), ...out(wide, 0), ...out(0, e.len), ...out(wide, e.len)])), e.n, v);
    const spans: [number, number][] = [];
    for (let i = 0; i + 3 < lines.length; i += 4) {
      const cut = within(lines, i, [a - LOOSE, b, a + wide + LOOSE, b + e.len]);
      if (cut) spans.push(cut.map((f) => lines[i]! + (lines[i + 2]! - lines[i]!) * f - a).sort((x, y) => x - y) as [number, number]);
    }
    let reached = 0;
    for (const [x, y] of spans.sort((x, y) => x[0] - y[0])) if (x <= reached + FRAME) reached = Math.max(reached, y);
    if (reached >= wide - FRAME) put(e.p, out(wide, 0), e.q);
  }
  yield;
  const walled = new Set(edges.flatMap((e) => (e.wall ? [e.part] : [])));
  const wall = solidAt(regions.filter((_, i) => walled.has(i)));
  const inside = (p: Readonly<P2>, pad: number, visit: (b: Band) => boolean): boolean =>
    shelf.some([p[0] - pad, p[1] - pad, p[0] + pad, p[1] + pad], (b) => {
      const d: P2 = [p[0] - b.o[0], p[1] - b.o[1]];
      const [s, c] = [dot(d, b.n), dot(d, b.v)];
      return s > -1e-3 && s < b.wide + 1e-3 && c > -1e-3 - pad && c < b.deep + 1e-3 + pad && visit(b);
    });
  return {
    has: (p, pad) => inside(p, pad, () => true),
    face: (p, pad, out) => {
      let best: Edge | null = null;
      inside(p, pad, ({ faces }) => {
        for (const f of faces) if (dot(f.n, out) < -0.2 && (!best || dot(f.n, best.n) < 0.99 || off(best, f.p) > 0)) best = f;
        return false;
      });
      return best;
    },
    deep: (p) => ((d) => (inside(p, 0, (b) => ((d = b.deep), true)), d))(0),
    wall,
    list,
  };
}
/** 안벽의 개구부 가운데 벽면에서 찾은 것(mids — 그 가운데)에 없는 것의 수: 굽은 벽이나 귀를 모르는 벽에 난 문. 켜를 나눠 적은 벽의 것은 한 번만 센다 */
export function strays({ list }: Bands, mids: readonly P2[], ground: Ground): number {
  const seen = new Shelf<P2>();
  for (const p of mids) seen.add([...p, ...p], p);
  let count = 0;
  for (const { o, n, v, wide, deep } of list) {
    const at = (s: number, c: number): P2 => [o[0] + n[0] * s + v[0] * c, o[1] + n[1] * s + v[1] * c];
    const mid = at(wide / 2, deep / 2);
    const local = (p: P2): P2 => [Math.abs(dot([p[0] - mid[0], p[1] - mid[1]], n)), Math.abs(dot([p[0] - mid[0], p[1] - mid[1]], v))];
    if (seen.some(around(mid, Math.max(0.6, wide / 3)), (p) => ((d) => d[0] <= wide / 3 && d[1] <= 0.5)(local(p)))) continue;
    if ([-1, 1].some((side) => [1.6 * ground.size, 0.3, 0.5].some((d) => ground.outside(...at(wide / 2, deep / 2 + side * (deep / 2 + d)))))) continue;
    seen.add([...mid, ...mid], mid);
    count++;
  }
  return count;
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
  gap: Blank[];
}
/** 벽면이 없던 칸 변의 자리와, 개구부 안이면 그 앞면 */
interface Blank {
  at: P2;
  face?: Edge | null;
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
    const found = join(runs, look);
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
function* runsOf(loop: readonly { at: P2; out: P2 }[], c: number, { walls, skins, bands }: Lookup): Paced<Run[]> {
  const runs: Run[] = [];
  let gap: Blank[] = [];
  for (const [n, { at, out }] of loop.entries()) {
    if (n % 512 === 511) yield;
    let [best, least] = [null as Edge | null, Infinity];
    const open = bands.has(at, c);
    if (!open) for (const e of walls(around(at, 1.7 * c))) {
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
    if (!best || best.bent) gap.push(best ? { at: [NaN, NaN] } : { at, ...(open ? { face: bands.face(at, c, out) } : {}) });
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
    if (a === b || !aligned(a.last, b.first, b.from) || !b.gap.every((p) => Math.abs(off(a.e, p.at)) <= REACH) || dot([b.from[0] - a.to[0], b.from[1] - a.to[1]], walk(a.e)) < -2 * c) return false;
    b.edges.forEach((e) => a.edges.add(e));
    if (b.e.len > a.e.len) a.e = b.e;
    [a.last, a.to] = [b.last, b.to];
    a.n += b.n;
    return true;
  };
  const tidy = (): void => {
    for (let again = true; again; ) {
      again = false;
      for (let i = 0; i < runs.length && runs.length > 1; i++) {
        const [a, b, d] = [runs[prev(i)]!, runs[i]!, runs[(i + 1) % runs.length]!];
        if (!merge(a, b)) {
          if (!(runs.length > 2 && b.n === 1 && a !== d && aligned(a.last, d.first, d.from) && Math.abs(off(a.e, b.from)) <= 2 * c)) continue;
          d.gap = [...b.gap, { at: b.from }, ...d.gap];
        }
        runs.splice(i, 1);
        i = Math.max(-1, i - 2);
        again = true;
      }
    }
  };
  tidy();
  return runs.flatMap((b, i) => [...hidden(runs[prev(i)]!, b), b]);
}

/**
 * 이웃한 두 벽면 a와 b 사이에서 개구부의 앞면으로만 보이는 벽면들. a나 b와 나란하면(마감의 두께까지) 그 벽에 난 것이고, 폭의 반을 따라가지 않은 것은 문설주의 계단진 칸이다.
 * b의 gap은 남은 것으로 줄인다
 */
function hidden(a: Run, b: Run): Run[] {
  const own = (e: Edge): boolean => [a, b].some((r) => dot(r.e.n, e.n) > 0 && Math.abs(cross(r.e.n, e.n)) <= LEVEL && Math.abs(off(r.e, e.p)) <= SKIN);
  const groups: { face: Edge; edges: Set<Edge>; from: number; to: number }[] = [];
  b.gap.forEach(({ at, face }, i) => {
    if (!face || own(face)) return;
    const met = groups.find((g) => aligned(g.face, face, at));
    if (met) (met.to = i), met.edges.add(face);
    else groups.push({ face, edges: new Set([face]), from: i, to: i });
  });
  const out: Run[] = [];
  let used = 0;
  for (const { face, edges, from, to } of groups) {
    const [p, q] = [b.gap[from]!.at, b.gap[to]!.at];
    if (from < used || dot([q[0] - p[0], q[1] - p[1]], walk(face)) < face.len / 2) continue;
    out.push({ e: face, first: face, last: [...edges][edges.size - 1]!, edges, from: p, to: q, n: to - from + 1, gap: b.gap.slice(used, from) });
    used = to + 1;
  }
  b.gap = b.gap.slice(used);
  return out;
}

interface Found {
  side: Side;
  run: Run;
}
/** 이웃한 두 벽면의 귀(맨 위 주석)에서 벽면마다의 두 끝. whole은 귀를 모두 찾았는지 */
function join(runs: readonly Run[], look: Lookup): { sides: Found[]; whole: boolean } {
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
    const [c, s] = [dot(A.side.t, B.side.t), cross(A.side.t, B.side.t)];
    const lean = c < -1e-3 && s > 0 ? 0 - c / s : 0;
    if (!x || !sure(A.side, x[0], 1, s, lean, look) || !sure(B.side, x[1], -1, s, lean, look)) return void (whole = false);
    A.side.b = dot(x[0], A.side.t);
    B.side.a = dot(x[1], B.side.t);
    A.side.lean[1] = B.side.lean[0] = lean;
  });
  return { sides, whole };
}
/**
 * 벽면의 끝 x(걷는 쪽으로 way)가 정말 귀인지: 바로 너머의 앞이 이웃한 벽이거나 거기 난 개구부이고 그 앞에 튀어나온 것이 없거나, 앞도 뒤도 비어 제 벽이 끝났다.
 * 앞이 비었는데 뒤에 벽이 이어지면 다른 것의 자리를 귀로 본 것이다. turn은 두 벽면이 꺾인 각의 sin, lean은 이웃한 벽이 이쪽으로 기운 만큼
 */
function sure({ n, t, w }: Side, x: P2, way: 1 | -1, turn: number, lean: number, { solid, bands }: Lookup): boolean {
  if (Math.abs(turn) > LEVEL && Math.abs(turn) <= BLUNT) return true;
  const s = dot(x, t);
  const at = (along: number, d: number): P2 => [t[0] * (s + way * along) + n[0] * (w + d), t[1] * (s + way * along) + n[1] * (w + d)];
  const held = (p: P2): boolean => solid(p) || bands.has(p, 0);
  const past = JOINT / Math.max(BLUNT, Math.min(1, Math.abs(turn) || 1));
  if ([LOOSE + 2e-3, 0.03].some((d) => held(at(past, d)))) return !bands.wall(at(0 - 0.03 * (1 + lean), 0.03));
  return !held(at(past, 0 - LOOSE - 4e-3));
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
  const near = (p: Blank): boolean => Math.min(toSeg(p.at, a.to, at[0]), toSeg(p.at, at[1], b.from)) <= REACH;
  if (dot([at[0][0] - a.to[0], at[0][1] - a.to[1]], t) < -0.2 || dot([b.from[0] - at[1][0], b.from[1] - at[1][1]], u) < -0.2 || !b.gap.every(near)) return null;
  return b.gap.length || Math.max(Math.hypot(at[0][0] - a.to[0], at[0][1] - a.to[1]), Math.hypot(at[1][0] - b.from[0], at[1][1] - b.from[1])) <= REACH ? at : null;
}

/** 벽면에 난 문과 창을 찾는다 */
function holesOf({ side, run }: Found, ground: Ground, { solids, solid, bands, wides }: Lookup): void {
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
  // 이 직선에 놓인 모든 벽면의 끝: 칸보다 좁아 보이지 않은 조각까지
  const ends = near.flatMap((e) => (dot(e.n, n) > 0.99 && Math.abs(off(e, at((from + to) / 2, w))) <= 2 * LOOSE ? [dot(e.p, t), dot(e.q, t)] : []));
  /** 비스듬한 문설주면 벽면 위의 꼭짓점 */
  const exact = (s: number): number => ((x) => (Math.abs(x - s) <= 0.05 ? x : s))(ends.reduce((m, x) => (Math.abs(x - s) < Math.abs(m - s) ? x : m), Infinity));
  let last = from;
  for (const [x, y] of [...full, [to, to] as [number, number]]) {
    const [s, e] = [last, Math.min(x, to)];
    last = Math.max(last, y);
    if (e - s < HOLE) continue;
    const hole = [s > from ? exact(s) : s, e < to ? exact(e) : e] as const;
    /** 문설주에서 잰 벽의 두께(사이가 SKIN 안으로 빈 겹벽까지) */
    const thick = [hole[0] - LOOSE, hole[1] + LOOSE].reduce((m, x) => {
      let [d, seen] = [LOOSE + 5e-3, 0];
      for (; d < 1.5 && d - seen <= SKIN; d += 0.01) if (solid(at(x, w - d))) seen = d;
      // 귀에 붙은 문은 한쪽 문설주가 다른 벽의 면이라 그쪽은 끝없이 깊다
      return seen ? Math.min(m, seen) : m;
    }, Infinity);
    const deep = thick < Infinity ? thick : bands.deep(at((hole[0] + hole[1]) / 2, w - LOOSE));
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
  // 가장 넓은 폭으로: 귀나 이웃한 개구부에 닿으면 절단 높이의 폭 그대로다
  const wider = side.holes.map((h): Hole => {
    let [s, e, wide] = [h.s, h.e, undefined as Wide | undefined];
    for (const x of [h.s, h.e]) wides.some(around(at(x, w), JOINT), (m) => {
      if (Math.hypot(m.from[0] - at(x, w)[0], m.from[1] - at(x, w)[1]) > JOINT) return false;
      wide = m.wide;
      if (x === h.s) s = dot(m.to, t);
      else e = dot(m.to, t);
      return true;
    });
    return wide ? { ...h, s, e, wide } : h;
  });
  side.holes = wider.map((h, i) => {
    const { s, e, lo, hi, wide } = h;
    if (!wide || ((lo === null || s >= lo) && (hi === null || e <= hi) && (!i || wider[i - 1]!.e < s) && (i + 1 === wider.length || wider[i + 1]!.s > e))) return h;
    return { ...side.holes[i]!, ...(wide.marks.length ? { kept: true as const } : {}) };
  });
}
