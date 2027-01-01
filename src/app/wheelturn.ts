/**
 * 바퀴 달린 것의 몸에 길이가 있을 때 좁은 데와 모퉁이를 지나는지 보는 셈(117차, 순수 — DOM 없음). 원으로 본 길과 문과 턱은 wheelgauge.ts, 넣은 값은 wheelbook.ts.
 *
 * - 몸은 위에서 본 네모(길이 × 폭)다. 앞뒤와 옆으로 가고 제자리에서 도는 것을 섞어 갈 수 있으면 지나는 것으로 본다: 몇 번 앞뒤로 움직여 돌리는 것까지다. 그러니 지나지 못한다는 답은 어떻게 몰아도 그렇다
 * - 몸의 대각선만큼 비어 어느 쪽으로도 도는 데는 하나로 보고, 그 사이의 좁은 데마다 몸의 가운데가 갈 수 있는 자리를 각을 나눠 셈한다.
 *   각의 조각 하나에서는 그 사이의 모든 각을 덮는 볼록한 것으로 본다: 그래서 갈 수 있다는 답은 나눈 각의 사이에서도 맞다. 벽과 꼭 나란한 각은 따로 본다(꼭 맞는 문)
 * - 거꾸로 그 사이의 모든 각에 든 것으로도 보아, 두 답이 갈리는 각만 반으로 나눈다. 조각이 0.06°가 되어도 갈리면 지나지 못하는 것으로 본다: 여유가 몇 mm뿐인 데다(123차 — 0.25°에서는 긴 몸이 도는 가는 틈을 1 cm 남기고도 놓쳤다)
 * - 여닫이가 직각까지만 열리는 것으로 보면, 문 자리에 걸친 몸은 그 문의 선 문짝에 닿지 않아야 한다. 문을 지나지 않는 몸에는 닫힌 문이다
 * - 일의 양: 좁은 데마다 각의 조각 × 그 곁의 벽의 변. 갈리지 않는 데는 처음의 열두 조각에서 끝난다. 나눠 보는 자리에는 몸이 닿는 벽과 문만 넣고, 자리만 다르고 꼴이 같은 문은 앞의 답을 옮겨 쓴다(119차)
 */
import { patchesOf } from './areagauge';
import { hullOf } from './ductgauge';
import { Print } from './firegauge';
import { areaOf, type Cover, loopsIn, Mass, outlineOf, segsOf, type Loops, type Segs } from './planarea';
import type { Paced } from './plancut';
import { boxOf, meets, Near, type Box } from './shelf';
import { all } from './walksolve';
import { type PathCell, pathFrom } from './movepath';

export type P2 = [number, number];

/** 셈의 여유와, 좁은 데의 곁까지 함께 보는 거리 */
const HAIR = 5e-4;
const BESIDE = 0.2;
/** 긴 복도를 나눠 보는 토막의 크기(m). 이웃한 토막은 몸의 대각선만큼 겹쳐, 도는 데 하나는 늘 어느 토막에 다 든다 */
const PART = 9;
/** 처음에 나누는 각의 조각과 가장 잘게 나눈 것(반 바퀴에서) */
const FIRST = 12;
const LEAST = Math.PI / 3072;
/** 지날 수 있는 가장 긴 몸을 찾는 걸음(m)과 그때 가장 잘게 나눈 각: 답은 적어도 그만큼은 지나는 길이다(참값보다 5 cm까지 짧다) */
const STEP = 0.02;
const ROUGH = Math.PI / 192;
/** 둥근 귀를 나누는 각 */
const ARC = Math.PI / 32;

const dot = (a: Readonly<P2>, b: Readonly<P2>): number => a[0] * b[0] + a[1] * b[1];
export const go = (o: Readonly<P2>, a: Readonly<P2>, s: number, b: Readonly<P2> = a, t = 0): P2 => [o[0] + a[0] * s + b[0] * t, o[1] + a[1] * s + b[1] * t];
/** 도형의 안쪽 점 하나 */
export function pointIn(cover: Cover, loops: Loops): P2 | null {
  for (const by of [1e-3, 2e-4, 5e-5]) for (const l of loops) for (let i = 0; i < l.length; i += 2) for (let k = 0; k < 8; k++) {
    const [x, y] = [l[i]! + Math.cos((k * Math.PI) / 4 + 0.2) * by, l[i + 1]! + Math.sin((k * Math.PI) / 4 + 0.2) * by];
    if (cover.has(x, y)) return [x, y];
  }
  return null;
}

/** 도형에서 d만큼 뗀 것. 튀어나온 귀는 둥글게(원의 밖에 그린 여러모꼴이라 0.12%까지 더 뗀다) */
export function* inset(floor: Segs, d: number): Paced<Segs | null> {
  const loops = loopsIn(floor);
  const band: Segs = [];
  const near = new Near(floor);
  for (const p of loops) {
    const n = p.length / 2;
    const at = (i: number): P2 => [p[((i + n) % n) * 2]!, p[((i + n) % n) * 2 + 1]!];
    const side = (i: number): P2 => ((a, b) => ((l) => [(a[1] - b[1]) / l, (b[0] - a[0]) / l] as P2)(Math.hypot(b[0] - a[0], b[1] - a[1]) || 1))(at(i), at(i + 1));
    for (let i = 0; i < n; i++) {
      if (i % 64 === 63) yield;
      const [a, b, m, o] = [at(i), at(i + 1), side(i), side(i + 1)];
      segsOf([...a, ...b, ...go(b, m, d), ...go(a, m, d)], band);
      const cross = m[0] * o[1] - m[1] * o[0];
      const cos = dot(m, o);
      if (cross >= 0 && cos > -0.999999) continue;
      const turn = Math.acos(Math.max(-1, Math.min(1, cos)));
      if (turn < 1e-6) continue;
      // 원 하나가 닿는 데에 이 귀의 두 변만 있으면 거칠게 나눠도 이어지는 데가 바뀌지 않는다
      const lone = near.at([b[0] - 2 * d - 0.02, b[1] - 2 * d - 0.02, b[0] + 2 * d + 0.02, b[1] + 2 * d + 0.02]).length <= 2;
      const parts = Math.max(1, Math.ceil(turn / (lone ? Math.PI / 5 : ARC)));
      const way = (k: number): P2 => ((t) => [m[0] * Math.cos(t) + m[1] * Math.sin(t), m[1] * Math.cos(t) - m[0] * Math.sin(t)])((turn * k) / parts);
      const fan = [...b, ...go(b, o, d)];
      for (let k = parts - 1; k >= 0; k--) ((v, w) => fan.push(...go(b, [v[0] + w[0], v[1] + w[1]], d / (1 + dot(v, w)))))(way(k), way(k + 1));
      segsOf([...fan, ...go(b, m, d)], band);
    }
  }
  return yield* outlineOf([floor, band], (has) => has(0) && !has(1));
}

/** 여닫이 하나: 문 자리와, 직각으로 연 문짝(모두 속이 왼쪽의 볼록한 것). 문짝이 여럿이면 그 가운데 하나로만 열면 된다(양쪽으로 열리는 문) */
export interface TurnDoor {
  hole: Segs;
  leaves: readonly Segs[];
}
export interface TurnSheet {
  /** 바닥에서 막는 것을 뺀 것(이웃한 판의 어귀까지)과, 원의 가운데가 가 본 자리 */
  whole: Segs;
  core: Segs;
  doors: readonly TurnDoor[];
}
/** 두 판이 맞닿은 데. n은 a의 판에서 b의 판으로, 두 쪽에서 가운데를 볼 거리들 */
export interface TurnJoint {
  a: number;
  b: number;
  at: P2;
  u: P2;
  n: P2;
  long: number;
  /** b 쪽에서 볼 거리들 */
  far: readonly number[];
}
export interface TurnSite {
  sheets: readonly TurnSheet[];
  joints: readonly TurnJoint[];
  /** 엘리베이터의 칸: 서는 층마다. 같은 lift끼리 오간다 */
  cabins: readonly { lift: number; sheet: number; ring: readonly P2[] }[];
  /** 들어가는 문의 밖에서 몸을 놓는 자리와, 아직 걸치지 않아야 하는 문 자리들. turn이면 그 각으로 놓은 것만 */
  starts: readonly { sheet: number; zone: Segs; holes: readonly Segs[]; turn?: number; /** 문의 바로 앞: 길을 적을 때 곁으로 비켜 나오는 것보다 먼저 고른다(123차) */ ahead?: Segs }[];
  /** 방: 판마다 그 방에 드는 데와, 돌 자리의 가운데들 */
  goals: readonly { rooms: readonly { sheet: number; segs: Segs }[]; turns: readonly { sheet: number; segs: Segs }[]; /** 옮길 설비의 가운데와 놓인 각(123차): 이 각으로 선 몸만 */ pose?: { at: P2; turn?: number } }[];
  /** 들어간 방마다 길을 함께(123차 — 들어가는 문에서가 아니라 방에서 문으로). ask면 갈 수 있는지만, way면 길까지만: 걸리는 모퉁이는 찾지 않는다 */
  trace?: 'route' | 'way' | 'ask';
}
export interface TurnCorner {
  sheet: number;
  /** 걸리는 데에 놓인 몸의 축의 두 끝 */
  line: [P2, P2];
  /** 지날 수 있는 가장 긴 몸(폭 넓이의 네모도 지나지 못하면 0) */
  has: number;
}
export interface TurnFound {
  /** 방마다(goals의 차례): 몸의 가운데가 들어갔는지, 돌 자리에 닿았는지, 거기까지 고쳐야 하는 모퉁이들(corners의 차례) */
  goals: { enter: boolean; turn: boolean; via: number[]; /** 몸을 놓을 자리가 그 방에 없음 */ none: boolean; /** 몸의 가운데와 각이 차례로 있는 자리들과, 닿은 자리(starts의 차례) */ route?: { poses: TurnPose[]; start: number } }[];
  corners: TurnCorner[];
  /** 몸을 놓을 자리가 하나도 없는 들어가는 문들(starts의 차례)과, 몸이 다 들지 않는 엘리베이터 */
  shut: number[];
  small: number[];
}
export interface TurnPose {
  sheet: number;
  at: P2;
  turn: number;
}

/** 덩어리 하나 */
export interface Area {
  print: Print;
  loops: Loops;
  at: P2;
}
const areaIn = (loops: Loops): Area | null => ((print) => ((at) => at && { print, loops, at })(pointIn(print.cover, loops)))(new Print(all(loops)));
const areasIn = (segs: Segs): Area[] => patchesOf(loopsIn(segs)).flatMap((p) => ((a) => (a ? [a] : []))(p.area > 1e-7 ? areaIn(p.loops) : null));
const over = (a: Box, b: Box): boolean => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
const grown = ([x0, y0, x1, y1]: Box, by: number): Box => [x0 - by, y0 - by, x1 + by, y1 + by];
const NEAR = Array.from({ length: 16 }, (_, k): P2 => [1e-4 * Math.cos((k * Math.PI) / 8 + 0.1), 1e-4 * Math.sin((k * Math.PI) / 8 + 0.1)]);
/** 두 덩어리의 속이 겹치는지. 겹친 데의 꼭짓점은 어느 한쪽의 꼭짓점이거나 변과 변이 만나는 데다 */
export function overlap(a: Area, b: Area): boolean {
  if (!over(a.print.box, b.print.box)) return false;
  if (b.print.cover.has(...a.at) || a.print.cover.has(...b.at)) return true;
  for (const [p, q] of [[a, b], [b, a]] as const) {
    const box = grown(q.print.box, 1e-4);
    for (const l of p.loops) for (let i = 0; i < l.length; i += 2) {
      const [x, y] = [l[i]!, l[i + 1]!];
      if (x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3] && NEAR.some(([u, v]) => q.print.cover.has(x + u, y + v) && p.print.cover.has(x + u, y + v))) return true;
    }
  }
  const [e, f] = [a.print.segs, b.print.segs];
  for (let i = 0; i + 3 < e.length; i += 4) for (let k = 0; k + 3 < f.length; k += 4) if (meets([e[i]!, e[i + 1]!, e[i + 2]!, e[i + 3]!], [f[k]!, f[k + 1]!, f[k + 2]!, f[k + 3]!])) return true;
  return false;
}

// ───────── 몸 ─────────
/** 볼록한 고리를 n·x ≤ c로 자른 것 */
function clipped(ring: readonly P2[], n: Readonly<P2>, c: number): P2[] {
  return ring.flatMap((p, i): P2[] => {
    const q = ring[(i + 1) % ring.length]!;
    const [a, b] = [dot(p, n) - c, dot(q, n) - c];
    return [...(a <= 0 ? [p] : []), ...((a < 0 && b > 0) || (a > 0 && b < 0) ? [[p[0] + ((q[0] - p[0]) * a) / (a - b), p[1] + ((q[1] - p[1]) * a) / (a - b)] as P2] : [])];
  });
}
const FAR: readonly P2[] = [[-1e4, -1e4], [1e4, -1e4], [1e4, 1e4], [-1e4, 1e4]];
/** 반 길이가 p와 q인 네모를 a에서 b까지 돌린 것을 모두 덮는 볼록한 것 */
export function swept(p: number, q: number, a: number, b: number): P2[] {
  const [d, m, r, c] = [(b - a) / 2, (a + b) / 2, Math.hypot(p, q), Math.atan2(q, p)];
  const at = (t: number, l: number): P2 => [Math.cos(t) * l, Math.sin(t) * l];
  return hullOf([c, Math.PI - c, Math.PI + c, 0 - c].flatMap((k) => (d > 1e-9 ? [at(m + k - d, r), at(m + k, r / Math.cos(d)), at(m + k + d, r)] : [at(m + k, r)])), 0);
}
/** 거꾸로 그 사이의 어느 각에서도 몸의 속인 볼록한 것 */
function kept(p: number, q: number, a: number, b: number): P2[] {
  const [d, m] = [(b - a) / 2, (a + b) / 2];
  let ring: P2[] = [...FAR];
  for (const [t, k] of [[a, 1], [b, 1], [m, Math.cos(d)]] as const) for (const [w, l] of [[0, p], [1, q], [2, p], [3, q]] as const) ring = clipped(ring, [Math.cos(t + (w * Math.PI) / 2), Math.sin(t + (w * Math.PI) / 2)], l * k);
  return ring;
}
/**
 * 꺾은 선을 따라 볼록한 것 s(반시계)의 가운데를 옮길 때 쓸고 간 자리의 둘레: 갔다가 되돌아오는 고리에 s를 두른 것. 감은 수는 그 자리에 놓은 s가 선을 자른 토막의 수라, 쓸고 간 데에서는 늘 1이 넘는다.
 * 변마다 네모를 따로 두면 서로 겹친 데에서 만나는 자리가 몇 배로 는다
 */
function swung(path: readonly number[], s: readonly P2[], out: Segs): void {
  const pts: P2[] = [];
  for (let i = 0; i + 1 < path.length; i += 2) if (!pts.length || Math.hypot(path[i]! - pts.at(-1)![0], path[i + 1]! - pts.at(-1)![1]) > 1e-9) pts.push([path[i]!, path[i + 1]!]);
  if (pts.length < 2) return;
  const round = [...pts, ...pts.slice(1, -1).reverse()];
  const m = round.length;
  const ways = round.map((p, i): P2 => ((q) => ((l) => [(q[0] - p[0]) / l, (q[1] - p[1]) / l] as P2)(Math.hypot(q[0] - p[0], q[1] - p[1])))(round[(i + 1) % m]!));
  /** 그 방향으로 갈 때 가장 오른쪽인 꼭짓점 */
  const tips = ways.map(([x, y]) => {
    let best = 0;
    for (let k = 1; k < s.length; k++) if (s[k]![0] * y - s[k]![1] * x > s[best]![0] * y - s[best]![1] * x + 1e-12) best = k;
    return best;
  });
  const ring: number[] = [];
  round.forEach((p, i) => {
    const [from, to] = [(i + m - 1) % m, i];
    const cross = ways[from]![0] * ways[to]![1] - ways[from]![1] * ways[to]![0];
    const steps = (tips[to]! - tips[from]! + s.length) % s.length;
    // 왼쪽으로 꺾이거나 되돌아서면 반시계로, 오른쪽이면 시계로. 거의 곧으면 가까운 쪽으로
    const left = Math.abs(cross) < 1e-9 && dot(ways[from]!, ways[to]!) > 0 ? steps * 2 <= s.length : cross > -1e-9;
    for (let k = 0, n = left ? steps : (s.length - steps) % s.length; k <= n; k++) ((v) => ring.push(p[0] + v[0], p[1] + v[1]))(s[(tips[from]! + (left ? k : s.length - (k % s.length))) % s.length]!);
  });
  segsOf(ring, out);
}
/** 원의 밖에 그린 여덟모꼴 */
const eight = (r: number): P2[] => Array.from({ length: 8 }, (_, i): P2 => ((a) => [(Math.cos(a) * r) / Math.cos(Math.PI / 8), (Math.sin(a) * r) / Math.cos(Math.PI / 8)])((i * Math.PI) / 4 + Math.PI / 8));
/** 볼록한 것 s를 at에 놓았을 때 그 속을 지나는 벽이 있는지 */
function blocked(at: Readonly<P2>, s: readonly P2[], walls: readonly (readonly number[])[]): boolean {
  return walls.some((w) => {
    for (let i = 0; i + 3 < w.length; i += 2) {
      let [a, b] = [0, 1];
      const [px, py, dx, dy] = [w[i]! - at[0], w[i + 1]! - at[1], w[i + 2]! - w[i]!, w[i + 3]! - w[i + 1]!];
      for (let k = 0; k < s.length && a < b; k++) {
        const [u, v] = [s[k]!, s[(k + 1) % s.length]!];
        const [nx, ny] = [v[1] - u[1], u[0] - v[0]];
        const [p, d] = [(px - u[0]) * nx + (py - u[1]) * ny, dx * nx + dy * ny];
        if (Math.abs(d) < 1e-15) p > 0 && (b = a);
        else if (d > 0) b = Math.min(b, -p / d);
        else a = Math.max(a, -p / d);
      }
      if ((b - a) * Math.hypot(dx, dy) > 1e-5) return true;
    }
    return false;
  });
}
/** 볼록한 고리의 변에서 몸만큼 들어온 데 */
const insideOf = (ring: readonly P2[], s: readonly P2[]): P2[] => ring.reduce<P2[]>((l, a, i) => {
  const b = ring[(i + 1) % ring.length]!;
  const n: P2 = ((d) => [(b[1] - a[1]) / d, (a[0] - b[0]) / d])(Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);
  return clipped(l, n, dot(a, n) - s.reduce((m, v) => Math.max(m, dot(v, n)), -Infinity));
}, [...FAR]);
/** 볼록한 둘을 더한 것 */
const summed = (hole: Segs, s: readonly P2[]): Segs => segsOf(hullOf(Array.from({ length: hole.length / 4 }, (_, i) => i * 4).flatMap((i) => s.map(([x, y]): P2 => [hole[i]! + x, hole[i + 1]! + y])), 0).flat());

// ───────── 좁은 데 하나 ─────────
/** 좁은 데에서 이어지는지 볼 것: 어느 쪽으로도 도는 데 · 방 · 판의 이음 · 엘리베이터의 칸 · 몸을 놓는 자리 */
interface End {
  areas?: readonly Area[];
  /** 이음: 줄의 처음들과 방향과 길이 */
  line?: { from: readonly P2[]; u: P2; long: number };
  /** 이 각에서의 자리들 */
  turns?: readonly Comp[];
  spin?: number;
  /** 긴 데를 나눈 두 토막이 겹친 데 */
  seam?: number;
  joint?: number;
  cabin?: number;
  start?: number;
  room?: number;
  /** 이 각에서만 */
  pose?: number;
}
interface Zone {
  sheet: number;
  area: Area;
  /** 원의 가운데가 갈 수 있는 자리 */
  core: Area;
  /** 곁의 벽들: 이어진 꺾은 선마다 */
  walls: readonly (readonly number[])[];
  doors: readonly TurnDoor[];
  base: number;
  exact: readonly number[];
  ends: End[];
}
/** 각의 조각 하나에서 가운데가 이어서 갈 수 있는 자리 하나. ends는 닿은 끝들(zone.ends의 차례) */
interface Comp extends Area {
  from: number;
  to: number;
  no: number;
  ends: Set<number>;
}
/** 각의 조각 하나: 덮는 것으로 본 자리들과 든 것으로 본 자리들. 벽과 꼭 나란한 각은 둘이 같아 든 것을 두지 않는다 */
interface Slice {
  from: number;
  to: number;
  safe: Comp[];
  maybe?: Comp[];
}
interface Web {
  comps: Comp[];
  root(c: Comp): number;
}
class Ties {
  private readonly to: number[] = [];
  find(i: number): number {
    while ((this.to[i] ?? i) !== i) i = this.to[i] = this.to[this.to[i]!] ?? this.to[i]!;
    return i;
  }
  join(a: number, b: number): void {
    this.to[this.find(a)] = this.find(b);
  }
}
/**
 * 두 각의 조각에 같은 각이 있는지(반 바퀴 돌리면 같은 몸이다). 벽과 나란한 각은 판과 토막마다 제 벽에서 읽어 돌린 파일에서는 끝자리가 다르다: 몸의 끝이 0.5 mm(줄여 둔 HAIR)보다 덜 움직이는 어긋남까지는 같은 각이다.
 * 꼭 같을 때만 이으면 돌린 피트 파일에서 긴 몸이 경사로를 건너지 못한다고 했다
 */
const SAME = 2e-4;
export const sameTurn = (a: { from: number; to: number }, b: { from: number; to: number }): boolean => [-1, 0, 1].some((k) => a.from <= b.to + k * Math.PI + SAME && b.from + k * Math.PI <= a.to + SAME);
const spansOn = ({ print }: Area, { from, u, long }: NonNullable<End['line']>): P2[] => from.flatMap((o) => print.along(o, u).flatMap(([p, q]): P2[] => ((x, y) => (y - x > 1e-4 ? [[x, y]] : []))(Math.max(0, p), Math.min(long, q))));

/** 꺾은 선에서 상자에 걸친 변들만: 이어진 것끼리 */
function runsNear(path: readonly number[], [x0, y0, x1, y1]: Box): number[][] {
  const out: number[][] = [];
  let open = false;
  for (let i = 0; i + 3 < path.length; i += 2) {
    const [ax, ay, bx, by] = [path[i]!, path[i + 1]!, path[i + 2]!, path[i + 3]!];
    const on = Math.min(ax, bx) < x1 && Math.max(ax, bx) > x0 && Math.min(ay, by) < y1 && Math.max(ay, by) > y0;
    if (on && open) out.at(-1)!.push(bx, by);
    else if (on) out.push([ax, ay, bx, by]);
    open = on;
  }
  return out;
}

/** 몸의 가운데가 넓이 하나에 있을 때 닿을 수 있는 데(119차): 넓이를 몸만큼 넓힌, 좌표축과 몸의 긴 축과 짧은 축에 나란한 여덟 줄의 속. 이 밖의 벽과 문은 답에 들지 않는다 */
type Reach = readonly (readonly [nx: number, ny: number, most: number])[];
function reachOf({ loops }: Pick<Area, 'loops'>, s: readonly P2[], mid: number): Reach {
  return [0, mid].flatMap((t) => [0, 1, 2, 3].map((k) => {
    const n: P2 = [Math.cos(t + (k * Math.PI) / 2), Math.sin(t + (k * Math.PI) / 2)];
    let most = -Infinity;
    for (const l of loops) for (let i = 0; i < l.length; i += 2) most = Math.max(most, l[i]! * n[0] + l[i + 1]! * n[1]);
    // 몸은 가운데에서 보아 점대칭이다: 벽에서 가운데 쪽으로 뻗는 것과 같다
    return [...n, most + s.reduce((m, v) => Math.max(m, dot(v, n)), 0) + 1e-3] as const;
  }));
}
/** 꺾은 선에서 닿는 데에 든 것만: 그 가에서 끊고 이어진 것끼리 */
function runsIn(path: readonly number[], reach: Reach): number[][] {
  const out: number[][] = [];
  let open = false;
  for (let i = 0; i + 3 < path.length; i += 2) {
    const [ax, ay, bx, by] = [path[i]!, path[i + 1]!, path[i + 2]!, path[i + 3]!];
    let [from, to] = [0, 1];
    for (const [nx, ny, most] of reach) {
      const [a, b] = [ax * nx + ay * ny - most, bx * nx + by * ny - most];
      if (a > 0 && b > 0) to = -1;
      else if (a > 0) from = Math.max(from, a / (a - b));
      else if (b > 0) to = Math.min(to, a / (a - b));
    }
    if (to <= from) {
      open = false;
      continue;
    }
    const at = (t: number): P2 => (t === 0 ? [ax, ay] : t === 1 ? [bx, by] : [ax + (bx - ax) * t, ay + (by - ay) * t]);
    if (open && from === 0) out.at(-1)!.push(...at(to));
    else out.push([...at(from), ...at(to)]);
    open = to === 1;
  }
  return out;
}

/**
 * 자리만 다르고 꼴이 같은 데의 답(119차): 같은 문이 되풀이되는 복도에서 한 번만 셈한다. 열쇠는 닿는 데의 벽과 문을 그 자리에서 잰 것(0.001 mm)이고, 값은 거기서 잰 고리들이다.
 * 반올림의 경계에 걸려 열쇠가 갈리면 한 번 더 셈할 뿐이다
 */
type Seen = Map<string, readonly Loops[]>;
/** 좁은 데 하나를 어느 길이의 몸으로 보는 것 */
class Study {
  private count = 0;
  private readonly met = new Map<number, boolean>();
  constructor(private readonly z: Zone, private readonly p: number, private readonly q: number, private readonly seen: Seen, private readonly least = LEAST) {}
  /** 각 from ~ to에서 가운데가 갈 수 있는 자리들 */
  private *comps(from: number, to: number, safe: boolean, area: Area = this.z.area): Paced<Comp[] | null> {
    const { z } = this;
    const s = (safe ? swept : kept)(this.p, this.q, from, to);
    const band: Segs = [];
    const reach = reachOf(area, s, (from + to) / 2);
    const walls = z.walls.flatMap((path) => runsIn(path, reach));
    for (const path of walls) swung(path, s, band);
    const groups = [area.print.segs, band];
    const near = z.doors.filter(({ hole }) => reach.every(([nx, ny, most]) => {
      for (let i = 0; i < hole.length; i += 2) if (hole[i]! * nx + hole[i + 1]! * ny < most) return true;
      return false;
    }));
    const gates = near.map((d) => [d.hole, ...d.leaves].map((l) => groups.push(summed(l, s)) - 1));
    const made = (areas: readonly (Area | null)[]): Comp[] => areas.flatMap((a) => (a ? [{ ...a, from, to, no: this.count++, ends: new Set(z.ends.flatMap((e, k) => (((e.pose === undefined || sameTurn({ from, to }, { from: e.pose, to: e.pose })) && e.areas?.some((x) => overlap(a, x))) || e.turns?.some((t) => sameTurn({ from, to }, t) && overlap(a, t)) || (e.line && spansOn(a, e.line).length) ? [k] : []))) }] : []));
    // 나눠 보는 작은 자리만: 처음의 넓은 자리는 꼴이 같은 일이 드물다
    const [ox, oy] = area.print.box;
    const moved = (l: readonly number[], by: 1 | -1): number[] => l.map((v, i) => v + by * (i % 2 ? oy : ox));
    const key = area === z.area ? '' : [[from, to, +safe, this.p, this.q].map((v) => Math.round(v * 1e9)), ...[area.print.segs, ...walls, ...near.flatMap((d) => [[], d.hole, ...d.leaves])].map((l) => l.map((v, i) => Math.round((v - (i % 2 ? oy : ox)) * 1e6)))].join(';');
    const was = key && this.seen.get(key);
    if (was) return made(was.map((loops) => areaIn(loops.map((l) => moved(l, 1)))));
    const got = yield* outlineOf(groups, (has) => has(0) && !has(1) && !gates.some((l) => l.every(has)));
    // 셈의 끝자리만큼 스친 것은 막힌 것이 아니다: 조금 줄여 본다
    const slim = s.map(([x, y]): P2 => [x * 0.99, y * 0.99]);
    const own = got && areasIn(got).filter((a) => !blocked(a.at, slim, walls));
    if (own && key) this.seen.set(key, own.map((a) => a.loops.map((l) => moved(l, -1))));
    return own && made(own);
  }
  private *slice(from: number, to: number): Paced<Slice | null> {
    const safe = yield* this.comps(from, to, true);
    return safe && { from, to, safe };
  }
  private touch(a: Comp, b: Comp): boolean {
    const key = Math.min(a.no, b.no) * 1e6 + Math.max(a.no, b.no);
    return this.met.get(key) ?? this.met.set(key, overlap(a, b)).get(key)!;
  }
  private web(ring: readonly Slice[], exact: readonly Slice[], of: 'safe' | 'maybe'): Web {
    const ties = new Ties();
    const link = (a: Slice, b: Slice): void => {
      for (const x of a[of]!) for (const y of b[of]!) if (ties.find(x.no) !== ties.find(y.no) && this.touch(x, y)) ties.join(x.no, y.no);
    };
    ring.forEach((s, i) => link(s, ring[(i + 1) % ring.length]!));
    if (!ring.length) exact.forEach((s, i) => exact.slice(i + 1).forEach((o) => sameTurn(s, o) && link(s, o)));
    if (of === 'safe') for (const e of exact) for (const s of ring) if (sameTurn(e, s)) link(e, s);
    const comps = [...new Set([...ring, ...(of === 'safe' ? exact : [])].flatMap((s) => s[of]!))];
    // 어느 쪽으로도 도는 데에 닿은 것끼리는 이어진 것이다
    const spun = new Map<number, number>();
    for (const c of comps) for (const k of c.ends) if (this.z.ends[k]!.spin !== undefined) spun.has(k) ? ties.join(c.no, spun.get(k)!) : spun.set(k, c.no);
    return { comps, root: (c) => ties.find(c.no) };
  }
  /** 두 답이 갈리지 않을 때까지 갈리는 각만 나눈다. ask가 있으면 그 두 무리의 끝이 이어지는지만 본다 */
  *solve(ask?: readonly [readonly number[], readonly number[]]): Paced<{ web: Web; ok: boolean } | null> {
    const { z } = this;
    const ring: Slice[] = [];
    const exact: Slice[] = [];
    const torn = z.ends.some((e) => e.seam !== undefined);
    const joined = (l: Iterable<ReadonlySet<number>>): boolean => !!ask && [...l].some((e) => ask[0].some((k) => e.has(k)) && ask[1].some((k) => e.has(k)));
    // 벽과 나란한 각만으로 다 이어지면 거기서 끝난다: 곧게 지나는 문은 대개 그렇다
    for (const t of z.exact) {
      const s = yield* this.slice(t, t);
      if (!s) return null;
      exact.push(s);
    }
    for (;;) {
      yield;
      const web = this.web(ring, exact, 'safe');
      const mine = classesOf(web);
      if (ask ? joined(mine.values()) : [...mine.values()].some((e) => e.size === z.ends.length) && !(torn && [...mine.values()].filter((e) => e.size).length > 1)) return { web, ok: true };
      if (!ring.length) {
        for (let i = 0; i < FIRST; i++) {
          const s = yield* this.slice(z.base + (i * Math.PI) / FIRST, z.base + ((i + 1) * Math.PI) / FIRST);
          if (!s) return null;
          ring.push(s);
        }
        continue;
      }
      for (const r of ring) {
        if (r.maybe) continue;
        const own = yield* this.comps(r.from, r.to, false);
        if (!own) return null;
        r.maybe = own;
      }
      const loose = this.web(ring, exact, 'maybe');
      const all_ = classesOf(loose);
      if (ask && !joined(all_.values())) return { web, ok: false };
      // 든 것으로 본 덩어리마다 덮는 것으로 본 덩어리들
      const inside = new Map<Comp, Comp[]>();
      // 나누지 않은 자리는 여러 조각이 함께 쓴다: 한 번만 넣는다
      for (const s of ring) for (const c of s.safe) ((m) => m && !inside.get(m)?.includes(c) && (inside.get(m)?.push(c) ?? inside.set(m, [c])))(s.maybe!.find((m) => m.print.cover.has(...c.at)));
      const roots = new Map<number, Set<number>>();
      for (const [m, l] of inside) for (const c of l) if (mine.get(web.root(c))!.size) (roots.get(loose.root(m)) ?? roots.set(loose.root(m), new Set()).get(loose.root(m))!).add(web.root(c));
      const open = new Set([...all_].flatMap(([k, ends]) => {
        const own = [...(roots.get(k) ?? [])];
        // 이웃한 토막과 겹친 데 안에 모퉁이가 다 들면 두 쪽이 같은 끝에만 닿는다
        if (ends.size < 2 ? !(torn && own.length > 1) : (ask && !joined([ends])) || (own.length === 1 && mine.get(own[0]!)!.size === ends.size)) return [];
        return [k];
      }));
      if (!open.size) return { web, ok: true };
      /** 갈리는 자리들. 나눈 조각은 거기만 다시 셈하고, 갈리지 않은 자리는 그대로 쓴다 */
      const split = new Map<number, Set<Comp>>();
      const put = (i: number, m: Comp): void => void (split.get(i) ?? split.set(i, new Set()).get(i)!).add(m);
      ring.forEach((s, i) => {
        const next = ring[(i + 1) % ring.length]!;
        for (const m of s.maybe!) {
          if (!open.has(loose.root(m))) continue;
          const own = inside.get(m) ?? [];
          const kinds = new Set(own.map((c) => web.root(c)));
          // 한 덩어리 안이 갈렸거나, 닿아야 할 끝에 닿지 못했거나, 옆의 각으로 넘어가지 못했다
          if (kinds.size !== 1 || [...m.ends].some((k) => !mine.get([...kinds][0]!)!.has(k))) put(i, m);
          for (const o of next.maybe!) if (this.touch(m, o)) ((theirs) => own.length && theirs.length && !theirs.some((c) => kinds.has(web.root(c))) && (put(i, m), put((i + 1) % ring.length, o)))(inside.get(o) ?? []);
        }
      });
      const wideAt = (i: number): number => ring[i]!.to - ring[i]!.from;
      const thick = (i: number): boolean => wideAt(i) > this.least * 1.5;
      /** 조각은 다 나눴어도 자리는 넓은 각에서 물려받은 것일 수 있다: 갈리지 않는다고 두었는데 곁이 나뉜 뒤에야 갈린 것이다. 그 자리는 이 조각의 각에서 다시 셈한다(124차 — 놓인 각에 따라 되는 여유가 두 배로 달랐다) */
      const rough = (i: number, m: Comp): boolean => thick(i) || m.to - m.from > wideAt(i) * 1.5;
      const finer = (): number[] => [...split].filter(([i, bad]) => [...bad].some((m) => rough(i, m))).map(([i]) => i).sort((a, b) => b - a);
      let fine = finer();
      // 더 나눌 것이 없으면, 갈린 자리에 닿은 옆의 각의 자리도 제 각에서 본다: 한쪽에서만 갈린 것은 옆이 거칠어서일 수 있다
      if (!fine.length) {
        for (const [i, bad] of [...split]) for (const by of [1, ring.length - 1]) ((k) => ring[k]!.maybe!.forEach((o) => rough(k, o) && [...bad].some((m) => this.touch(m, o)) && put(k, o)))((i + by) % ring.length);
        fine = finer();
      }
      if (!fine.length) return { web, ok: !ask };
      for (const i of fine) {
        const { from, to, maybe } = ring[i]!;
        const bad = split.get(i)!;
        const still = maybe!.filter((m) => !bad.has(m));
        const halves = (thick(i) ? [[from, (from + to) / 2], [(from + to) / 2, to]] : [[from, to]]).map(([p, q]): Required<Slice> => ({ from: p!, to: q!, safe: still.flatMap((m) => inside.get(m) ?? []), maybe: [...still] }));
        for (const half of halves) for (const m of bad) for (const safe of [true, false]) {
          const own = yield* this.comps(half.from, half.to, safe, m);
          if (!own) return null;
          half[safe ? 'safe' : 'maybe'].push(...own);
        }
        ring.splice(i, 1, ...halves);
      }
    }
  }
}
/** 이어진 것끼리: 닿은 끝들 */
function classesOf({ comps, root }: Web): Map<number, Set<number>> {
  const out = new Map<number, Set<number>>();
  for (const c of comps) ((own) => c.ends.forEach((e) => own.add(e)))(out.get(root(c)) ?? out.set(root(c), new Set()).get(root(c))!);
  return out;
}
/** 벽들의 방향: 긴 것부터, 90°마다 하나 */
function leansOf(paths: readonly (readonly number[])[]): number[] {
  const list: { t: number; long: number; most: number }[] = [];
  const quarter = Math.PI / 2;
  for (const walls of paths) for (let i = 0; i + 3 < walls.length; i += 2) {
    const [dx, dy] = [walls[i + 2]! - walls[i]!, walls[i + 3]! - walls[i + 1]!];
    const long = Math.hypot(dx, dy);
    if (long < 0.02) continue;
    const t = ((Math.atan2(dy, dx) % quarter) + quarter) % quarter;
    const own = list.find((x) => ((d) => Math.min(d, quarter - d) < 5e-4)(Math.abs(x.t - t)));
    if (!own) list.push({ t, long, most: long });
    else ((own.long += long), long > own.most && ((own.t = t), (own.most = long)));
  }
  return list.sort((a, b) => b.long - a.long).slice(0, 6).map((x) => x.t);
}

/** 좁은 데마다의 답: 모르는 여닫이를 막힌 것으로 보고 다시 셈할 때, 그 문이 곁에 없는 데는 그대로 쓴다(118차) */
export interface TurnMemo {
  webs: Map<string, Web>;
  parts: Seen;
}
export const turnMemo = (): TurnMemo => ({ webs: new Map(), parts: new Map() });

export function* gaugeTurns({ sheets, joints, cabins, starts, goals, trace }: TurnSite, wide: number, long: number, memo: TurnMemo = turnMemo()): Paced<TurnFound | null> {
  const round = Math.hypot(long, wide);
  const rho = (round - wide) / 2 + 0.02;
  const spins: { sheet: number; area: Area; mass: Mass }[] = [];
  const zones: Zone[] = [];
  let seams = 0;
  const both = function* (a: Segs | Mass, b: Segs | Mass): Paced<Area[] | null> {
    const got = yield* outlineOf([a, b], (has) => has(0) && has(1));
    return got && areasIn(got);
  };
  /**
   * 긴 데를 겹치게 나눈 토막들. 자르는 줄이 가장 짧은 데(복도를 가로지르는 쪽)에서 둘로 나누기를 되풀이한다: 겹친 데는 두 번 셈하므로, 겹친 데가 넓으면 나누지 않는다.
   * 전에는(117차) 바둑판으로 나눠, 복도를 따라 난 줄에서 긴 복도가 통째로 두 토막에 들었다
   */
  const pieces = function* (area: Area): Paced<Area[]> {
    const { box } = area.print;
    const size = Math.max(PART, 2 * round);
    const pad = round / 2 + 0.05;
    const full = areaOf(area.print.segs);
    let best: { k: 0 | 1; at: number; long: number } | null = null;
    for (const k of [0, 1] as const) {
      const [from, to] = [box[k], box[k + 2]!];
      if (to - from < 1.5 * size) continue;
      for (let n = 0; n <= 10; n++) {
        const at = from + (to - from) * 0.5 + ((to - from) / 2 - 0.75 * size) * (n / 10) * (n % 2 ? 1 : -1);
        const long = [-pad / 2, 0, pad / 2].reduce((m, d) => m + area.print.along(k ? [0, at + d] : [at + d, 0], k ? [1, 0] : [0, 1]).reduce((v, [p, q]) => v + q - p, 0) / 3, 0);
        if (!best || long < best.long * 0.98) best = { k, at, long };
      }
    }
    if (!best || best.long * 2 * pad > 0.35 * full) return [area];
    const out: Area[] = [];
    const [x0, y0, x1, y1] = grown(box, 1);
    for (const [a, z] of [[-Infinity, best.at + pad], [best.at - pad, Infinity]] as const) {
      const [b, c, d, e] = best.k ? [x0, Math.max(y0, a), x1, Math.min(y1, z)] : [Math.max(x0, a), y0, Math.min(x1, z), y1];
      const met = yield* both(area.print.segs, segsOf([b, c, d, c, d, e, b, e]));
      if (!met) return [area];
      for (const m of met) out.push(...(yield* pieces(m)));
    }
    return out;
  };
  const places = goals.map((g) => ({ rooms: g.rooms.map((r) => ({ ...r, box: boxOf(r.segs) })), turns: g.turns.map((r) => ({ ...r, areas: areasIn(r.segs) })) }));
  const pits = starts.map((s) => ({ ...s, areas: areasIn(s.zone) }));
  const rings = cabins.map((c) => ({ ...c, areas: areasIn(segsOf(c.ring.flat())) }));
  for (const [sheet, { whole, core, doors }] of sheets.entries()) {
    if (!core.length) continue;
    yield;
    const open = doors.length ? yield* outlineOf([whole, doors.flatMap((d) => d.hole)], (has) => has(0) && !has(1)) : whole;
    const room = open && (yield* inset(open, round / 2 - HAIR));
    const own = room && (room.length ? yield* both(room, core) : []);
    if (!own) return null;
    const first = spins.length;
    for (const area of own) spins.push({ sheet, area, mass: new Mass(area.print.segs) });
    const fat = (segs: Segs, by: number): Segs => {
      const out = [...segs];
      for (const l of loopsIn(segs)) swung([...l, l[0]!, l[1]!], eight(by), out);
      return out;
    };
    const fats = own.map((a) => fat(a.print.segs, rho));
    // 가야 할 데(옮길 설비가 놓인 자리, 벽 없이 나뉜 얕은 방)는 도는 데의 바로 곁이어도 꼭 셈한다: 그 자리가 어디에도 들지 않아 몸을 놓지 못한다고 했다(123차)
    const posed: Segs = [];
    for (const g of places) for (const r of g.rooms) {
      if (r.sheet !== sheet) continue;
      yield;
      if (!areasIn(r.segs).some((a) => own.some((x) => over(a.print.box, x.print.box) && overlap(a, x)))) for (const v of r.segs) posed.push(v);
    }
    const tight = fats.length ? yield* outlineOf([core, ...fats, posed], (has) => {
      if (!has(0)) return false;
      if (has(fats.length + 1)) return true;
      let n = 0;
      for (let k = 1; k <= fats.length && n < 2; k++) if (has(k)) n++;
      return n !== 1;
    }) : core;
    if (!tight) return null;
    const some = patchesOf(loopsIn(tight)).filter((p) => p.area > 1e-5).flatMap((p) => all(p.loops));
    if (!some.length) continue;
    const near = yield* both(core, fat(some, rho + BESIDE));
    if (!near) return null;
    const paths = loopsIn(whole).map((l) => [...l, l[0]!, l[1]!]);
    for (const part of near) {
      // 원의 자리는 둥근 귀마다 짧은 토막이 많다. 몸이 설 데는 벽이 정하니, 벽까지 넓힌 곧은 도형으로 바꿔 셈한다
      const broad = yield* both(whole, fat(part.print.segs, wide / 2));
      if (!broad) return null;
      const whole_ = broad.find((a) => a.print.cover.has(...part.at)) ?? part;
      const first_ = zones.length;
      for (const area of yield* pieces(whole_)) {
      const reach = grown(area.print.box, round / 2 + 0.05);
      const by = paths.flatMap((l) => runsNear(l, reach));
      const leans = leansOf(by);
      const base = leans[0] ?? 0;
      const ends: End[] = [];
      for (let k = first; k < spins.length; k++) {
        const met = over(spins[k]!.area.print.box, area.print.box) ? yield* both(area.print.segs, spins[k]!.mass) : [];
        if (!met) return null;
        if (met.length) ends.push({ spin: k, areas: met });
      }
      /** 놓인 각들: 벽과 나란하지 않아도 꼭 그 각에서 본다 */
      const poses: number[] = [];
      for (const [g, { rooms }] of places.entries()) for (const r of rooms) {
        const met = r.sheet === sheet && over(r.box, area.print.box) ? yield* both(area.print.segs, r.segs) : [];
        if (!met) return null;
        const pose = goals[g]!.pose?.turn;
        if (met.length) ends.push({ room: g, areas: met, ...(pose === undefined ? {} : { pose }) });
        if (met.length && pose !== undefined) poses.push(pose);
      }
      joints.forEach((j, joint) => {
        for (const from of [...(j.a === sheet ? [[go(j.at, j.n, -1.5e-3)]] : []), ...(j.b === sheet ? [j.far.map((d) => go(j.at, j.n, d))] : [])])
          if (over(grown(boxOf([...j.at, ...go(j.at, j.u, j.long)]), 0.05), area.print.box)) ends.push({ joint, line: { from, u: j.u, long: j.long } });
      });
      rings.forEach((c, cabin) => c.sheet === sheet && c.areas.some((a) => overlap(a, area)) && ends.push({ cabin, areas: c.areas }));
      pits.forEach((s, start) => s.sheet === sheet && s.areas.some((a) => overlap(a, area)) && (ends.push({ start, areas: s.areas, ...(s.turn === undefined ? {} : { pose: s.turn }) }), s.turn !== undefined && poses.push(s.turn)));
      const boxes = doors.filter((d) => over(grown(boxOf(d.hole), round / 2), area.print.box));
      zones.push({ sheet, area, core: part, walls: by, doors: boxes, base, exact: [...leans.flatMap((t) => [t, t + Math.PI / 2]), ...poses.filter((t) => !leans.some((l) => ((d) => Math.min(d, Math.PI / 2 - d) < 1e-9)(Math.abs(t - l) % (Math.PI / 2))))].map((t) => base + ((((t - base) % Math.PI) + Math.PI) % Math.PI)), ends });
      }
      // 겹친 토막끼리
      for (let a = first_; a < zones.length; a++) for (let b = a + 1; b < zones.length; b++) {
        const met = over(zones[a]!.area.print.box, zones[b]!.area.print.box) ? yield* both(zones[a]!.area.print.segs, zones[b]!.area.print.segs) : [];
        if (!met) return null;
        if (!met.length) continue;
        zones[a]!.ends.push({ seam: seams, areas: met });
        zones[b]!.ends.push({ seam: seams++, areas: met });
      }
    }
  }
  const webs: Web[] = [];
  const [p, q] = [long / 2 - HAIR, wide / 2 - HAIR];
  for (const z of zones) {
    // 끝은 번호가 아니라 갈래와 자리로: 평면이 같은 층은 한 번만 셈한다
    const key = [z.area.print.segs, ...z.walls, ...z.doors.flatMap((d) => [d.hole, ...d.leaves.flatMap((l) => [[], l])]), z.exact, [z.base, p, q], ...z.ends.flatMap((e) => [[+(e.spin !== undefined), +(e.seam !== undefined), ...(e.pose === undefined ? [] : [e.pose, 9]), ...(e.line ? [...e.line.from.flat(), ...e.line.u, e.line.long] : [])], ...(e.areas ?? []).map((a) => a.print.segs)])].map((l) => l.join()).join(';');
    const was = memo.webs.get(key);
    const got = was ? { web: was } : yield* new Study(z, p, q, memo.parts).solve();
    if (!got) return null;
    memo.webs.set(key, got.web);
    webs.push(got.web);
  }

  // ───────── 모두 잇는다 ─────────
  const ties = new Ties();
  const firsts = zones.reduce<number[]>((l, _, i) => [...l, l[i]! + webs[i]!.comps.reduce((m, c) => Math.max(m, c.no + 1), 0)], [spins.length]);
  const node = (zone: number, comp: Comp): number => firsts[zone]! + webs[zone]!.root(comp);
  const each = function* (pick: (e: End) => boolean): Generator<{ node: number; comp: Comp; end: End; zone: number }> {
    for (const [zone, z] of zones.entries()) for (const [k, end] of z.ends.entries()) if (pick(end)) for (const comp of webs[zone]!.comps) if (comp.ends.has(k)) yield { node: node(zone, comp), comp, end, zone };
  };
  for (const { node: n, end } of each((e) => e.spin !== undefined)) ties.join(n, end.spin!);
  for (let k = 0; k < seams; k++) {
    yield;
    const l = [...each((e) => e.seam === k)];
    for (const a of l) for (const b of l) if (a.zone < b.zone && ties.find(a.node) !== ties.find(b.node) && sameTurn(a.comp, b.comp) && overlap(a.comp, b.comp)) ties.join(a.node, b.node);
  }
  for (const [k, j] of joints.entries()) {
    yield;
    type Side = { node: number; spans: P2[]; turn?: Comp };
    const [here, there]: [Side[], Side[]] = [[], []];
    const lines = [{ from: [go(j.at, j.n, -1.5e-3)], u: j.u, long: j.long }, { from: j.far.map((d) => go(j.at, j.n, d)), u: j.u, long: j.long }];
    spins.forEach((s, n) => [j.a, j.b].forEach((sheet, i) => s.sheet === sheet && ((spans) => spans.length && (i ? there : here).push({ node: n, spans }))(spansOn(s.area, lines[i]!))));
    for (const { node: n, comp, zone, end } of each((e) => e.joint === k)) (zones[zone]!.sheet === j.a && end.line!.from.length === 1 ? here : there).push({ node: n, spans: spansOn(comp, end.line!), turn: comp });
    for (const a of here) for (const b of there) if ((!a.turn || !b.turn || sameTurn(a.turn, b.turn)) && a.spans.some((p) => b.spans.some((q) => Math.min(p[1], q[1]) - Math.max(p[0], q[0]) > 1e-4))) ties.join(a.node, b.node);
  }
  // 엘리베이터: 칸 안에 몸이 다 드는 자리와 각이 두 층에서 같으면 건넌다
  const small: number[] = [];
  for (const lift of new Set(cabins.map((c) => c.lift))) {
    const stops = rings.flatMap((c, i) => (c.lift === lift ? [{ ...c, i }] : []));
    const found: { node: number; from: number; to: number; area: Area }[][] = [];
    let fits = false;
    for (const c of stops) {
      const own: (typeof found)[number] = [];
      found.push(own);
      const straight = leansOf([[...c.ring, c.ring[0]!].flat()]).flatMap((t) => [t, t + Math.PI / 2]);
      const turns = [...straight.map((t): P2 => [t, t]), ...Array.from({ length: FIRST }, (_, i): P2 => [(i * Math.PI) / FIRST, ((i + 1) * Math.PI) / FIRST])];
      const put = function* (n: number, segs: Segs | Mass, from: number, to: number): Paced<boolean> {
        const room = insideOf(c.ring, swept(p, q, from, to));
        if (room.length < 3) return true;
        fits = true;
        const met = yield* both(segsOf(room.flat()), segs);
        for (const area of met ?? []) own.push({ node: n, from, to, area });
        return !!met;
      };
      for (const [n, s] of spins.entries()) if (s.sheet === c.sheet && c.areas.some((a) => over(a.print.box, s.area.print.box))) for (const [from, to] of turns) if (!(yield* put(n, s.mass, from, to))) return null;
      for (const { node: n, comp } of each((e) => e.cabin === c.i)) if (!(yield* put(n, comp.print.segs, comp.from, comp.to))) return null;
      if (!own.length && straight.some((t) => insideOf(c.ring, swept(p, q, t, t)).length > 2)) fits = true;
    }
    if (!fits) small.push(lift);
    found.forEach((a, i) => found.slice(i + 1).forEach((b) => a.forEach((x) => b.forEach((y) => ties.find(x.node) !== ties.find(y.node) && sameTurn(x, y) && overlap(x.area, y.area) && ties.join(x.node, y.node)))));
  }

  // ───────── 몸을 놓고 간다 ─────────
  const roots = new Set<number>();
  const shut: number[] = [];
  /** 길이 끝나는 자리들(123차) */
  const ends_: { start: number; comp?: Comp; spin?: number; turn?: number; areas: readonly Area[]; late?: true }[] = [];
  const finish = function* (e: (typeof ends_)[number], ahead: Segs | undefined): Paced<void> {
    const front = ahead && trace !== 'ask' ? yield* both(e.areas.flatMap((a) => a.print.segs), ahead) : null;
    if (front?.length) ends_.push({ ...e, areas: front }, { ...e, late: true });
    else ends_.push(e);
  };
  for (const [k, s] of pits.entries()) {
    const own = trace ? [] : spins.flatMap((x, n) => (x.sheet === s.sheet && s.areas.some((a) => overlap(a, x.area)) ? [n] : []));
    // 문 자리에 걸치지 않고 다 나온 몸만: 어느 쪽으로도 도는 데에서도 각을 정해 본다(123차)
    if (trace) for (const [n, x] of spins.entries()) {
      if (x.sheet !== s.sheet || !s.areas.some((a) => overlap(a, x.area))) continue;
      const ways = s.turn !== undefined ? [s.turn] : [...new Set(s.holes.flatMap((l) => ((t) => [t, t + Math.PI / 2])(Math.atan2(l[3]! - l[1]!, l[2]! - l[0]!)))), ...(s.holes.length ? [] : [0])];
      for (const turn of ways) {
        const body = swept(p, q, turn, turn);
        const met = yield* outlineOf([x.mass, s.zone, ...s.holes.map((l) => summed(l, body))], (has) => has(0) && has(1) && !s.holes.some((_, i) => has(i + 2)));
        if (!met) return null;
        const areas = areasIn(met);
        if (areas.length) {
          own.push(n);
          yield* finish({ start: k, spin: n, turn, areas }, s.ahead);
        }
      }
    }
    for (const { node: n, comp } of each((e) => e.start === k)) {
      const body = swept(p, q, comp.from, comp.to);
      const met = yield* outlineOf([comp.print.segs, s.zone, ...s.holes.map((l) => summed(l, body))], (has) => has(0) && has(1) && !s.holes.some((_, i) => has(i + 2)));
      if (!met) return null;
      const areas = areasIn(met);
      if (areas.length) {
        own.push(n);
        if (trace) yield* finish({ start: k, comp, areas }, s.ahead);
      }
    }
    if (!own.length) shut.push(k);
    for (const n of own) roots.add(ties.find(n));
  }
  /** 좁은 데마다 거기 있는 덩어리들. 서로 이어지지 않은 둘 사이가 모퉁이다 */
  const crowds = zones.map((z, i) => [...new Set([...webs[i]!.comps.map((c) => ties.find(node(i, c))), ...z.ends.flatMap((e) => (e.spin === undefined ? [] : [ties.find(e.spin)]))])]);
  const from = new Map<number, number | null>([...roots].map((r) => [r, null]));
  const dist = new Map<number, number>([...roots].map((r) => [r, 0]));
  const line = [...roots];
  for (let k = 0; k < line.length; k++) crowds.forEach((l) => l.includes(line[k]!) && l.forEach((r) => dist.has(r) || (dist.set(r, dist.get(line[k]!)! + 1), from.set(r, line[k]!), line.push(r))));

  const corners: TurnCorner[] = [];
  const known = new Map<string, number>();
  type Spot = { at: P2; turn?: number };
  /** 좁은 데 하나에서 두 덩어리의 자리와 각이 가장 가까운 데. 둘 사이가 원의 자리로 곧게 이어진 것이 먼저고, 그다음이 바닥으로만 이어진 것이다(안쪽 귀를 도는 데). 벽을 사이에 두고 가까운 것은 걸린 데가 아니다 */
  const closest = (zone: number, a: number, b: number): { far: number; mid: P2; turn: number }[] => {
    const [z, web] = [zones[zone]!, webs[zone]!];
    const pointsOf = (areas: readonly Area[], turn?: number): Spot[] => areas.flatMap((s) => s.loops.flatMap((l) => Array.from({ length: l.length / 2 }, (_, k): Spot => ({ at: [l[k * 2]!, l[k * 2 + 1]!], ...(turn === undefined ? {} : { turn }) }))));
    const [mine, theirs] = [a, b].map((r) => {
      const l = [...web.comps.flatMap((c) => (ties.find(node(zone, c)) === r ? pointsOf([c], (c.from + c.to) / 2) : [])), ...z.ends.flatMap((e) => (e.spin !== undefined && ties.find(e.spin) === r ? pointsOf(e.areas!) : []))];
      return l.filter((_, i) => i % Math.ceil(l.length / 1500) === 0);
    }) as [Spot[], Spot[]];
    const best: ({ far: number; s: Spot; t: Spot } | undefined)[] = [];
    for (const s of mine) for (const t of theirs) {
      const bend = s.turn === undefined || t.turn === undefined ? 0 : ((d) => Math.min(d, Math.PI - d))(Math.abs(s.turn - t.turn) % Math.PI);
      const far = Math.hypot(s.at[0] - t.at[0], s.at[1] - t.at[1]) + (bend * round) / 2;
      [z.core, z.area].forEach((area, k) => far < (best[k]?.far ?? Infinity) && [0.1, 0.3, 0.5, 0.7, 0.9].every((v) => area.print.cover.has(s.at[0] + (t.at[0] - s.at[0]) * v, s.at[1] + (t.at[1] - s.at[1]) * v)) && (best[k] = { far, s, t }));
    }
    // 바닥으로만 이어진 것은 뒤로
    return best.flatMap((x, k) => (x ? [{ far: x.far + k * 100, mid: [(x.s.at[0] + x.t.at[0]) / 2, (x.s.at[1] + x.t.at[1]) / 2] as P2, turn: x.s.turn ?? x.t.turn ?? z.base }] : []));
  };
  /** 서로 이어지지 않은 두 덩어리 사이의 모퉁이. 둘이 만나는 데가 여럿이면 가까운 데부터 보아 짧은 몸이 지나는 첫 데다 */
  const cornerAt = function* (a: number, b: number): Paced<number | null> {
    const key = `${a} ${b}`;
    if (known.has(key)) return known.get(key)!;
    const near = crowds.flatMap((l, zone) => (l.includes(a) && l.includes(b) ? closest(zone, a, b).map((c) => ({ zone, ...c })) : [])).sort((x, y) => x.far - y.far);
    yield;
    let found: TurnCorner | null = null;
    for (const { zone, mid, turn } of near) {
      const [z, web] = [zones[zone]!, webs[zone]!];
      const u: P2 = [Math.cos(turn), Math.sin(turn)];
      // 걸린 데의 둘레에서만 몸을 줄여 가며 두 쪽이 이어지는지 본다. 짧은 몸은 긴 몸이 서는 자리에 모두 선다
      const local = yield* both(z.area.print.segs, segsOf([mid[0] - round, mid[1] - round, mid[0] + round, mid[1] - round, mid[0] + round, mid[1] + round, mid[0] - round, mid[1] + round]));
      if (!local) return null;
      const area = local.find((x) => x.print.cover.has(...mid));
      let low = 0;
      if (area) {
        const box = grown(area.print.box, round / 2);
        const mineIn = (own: number): End => ({ turns: web.comps.filter((c) => ties.find(node(zone, c)) === own && over(c.print.box, box)), areas: z.ends.flatMap((e) => (e.spin !== undefined && ties.find(e.spin) === own ? e.areas! : [])) });
        const own: Zone = { ...z, area, doors: z.doors.filter((d) => over(grown(boxOf(d.hole), round / 2), area.print.box)), walls: z.walls.flatMap((l) => runsNear(l, box)), ends: [mineIn(a), mineIn(b)] };
        const passes = function* (l: number): Paced<boolean | null> {
          const got = yield* new Study(own, l / 2 - HAIR, q, memo.parts, ROUGH).solve([[0], [1]]);
          return got && got.ok;
        };
        let top = long;
        for (low = wide; top - low > STEP; ) {
          const l = (low + top) / 2;
          const ok = yield* passes(l);
          if (ok === null) return null;
          if (ok) low = l;
          else top = l;
        }
        if (low === wide && !(yield* passes(wide))) low = 0;
      }
      if (!found || low) found = { sheet: z.sheet, line: [go(mid, u, 0 - long / 2), go(mid, u, long / 2)], has: Math.floor(low * 100 + 1e-6) / 100 };
      if (low) break;
    }
    // 두 쪽이 곧게 보이지 않으면 자리만 적는다
    found ??= ((z) => ({ sheet: z.sheet, line: [z.core.at, z.core.at] as [P2, P2], has: 0 }))(zones[crowds.findIndex((l) => l.includes(a) && l.includes(b))]!);
    known.set(key, corners.push(found) - 1);
    return known.get(key)!;
  };
  const out: TurnFound['goals'] = [];
  const inRooms = places.map((): Set<number> => new Set());
  for (const { node: n, end } of each((e) => e.room !== undefined)) inRooms[end.room!]!.add(ties.find(n));
  for (const [g, { rooms, turns }] of places.entries()) {
    yield;
    const halls = inRooms[g]!;
    for (const r of rooms) {
      const areas = areasIn(r.segs);
      spins.forEach((s, n) => s.sheet === r.sheet && !halls.has(ties.find(n)) && areas.some((a) => overlap(a, s.area)) && halls.add(ties.find(n)));
    }
    const wheels = new Set(spins.flatMap((s, n) => (turns.some((t) => t.sheet === s.sheet && t.areas.some((a) => overlap(a, s.area))) ? [ties.find(n)] : [])));
    const [enter, turn] = [halls, wheels].map((l) => [...l].some((r) => roots.has(r))) as [boolean, boolean];
    const own = { enter, turn, via: [] as number[], none: !halls.size };
    out.push(own);
    const target = [...(enter ? wheels : halls)].reduce<number | null>((m, r) => (dist.has(r) && (m === null || dist.get(r)! < dist.get(m)!) ? r : m), null);
    if (turn || target === null || trace === 'ask' || trace === 'way') continue;
    for (let r = target, was = from.get(r) ?? null; was !== null; r = was, was = from.get(r) ?? null) {
      const c = yield* cornerAt(was, r);
      if (c === null) return null;
      own.via.unshift(c);
    }
  }
  if (!trace || trace === 'ask') return { goals: out, corners, shut, small };
  // 들어간 방마다의 길: 서로 겹친 자리들을 이어 간다
  const cells: PathCell[] = [...spins.map(({ sheet, area }): PathCell => ({ sheet, area })), ...zones.flatMap((z, i) => webs[i]!.comps.map((c): PathCell => ({ sheet: z.sheet, area: c, from: c.from, to: c.to, zone: i, spins: z.ends.flatMap((e, k) => (e.spin !== undefined && c.ends.has(k) ? [e.spin] : [])), seams: z.ends.flatMap((e, k) => (e.seam !== undefined && c.ends.has(k) ? [e.seam] : [])) })))];
  const at = new Map<Comp, number>(cells.flatMap((c, i) => (c.from === undefined ? [] : [[c.area as Comp, i] as const])));
  const links = joints.map((j) => ({ a: j.a, b: j.b, from: go(j.at, j.n, -1.5e-3), to: j.far.map((d) => go(j.at, j.n, d)), u: j.u, long: j.long }));
  const rides = rings.map((c) => ({ lift: c.lift, sheet: c.sheet, ring: c.ring }));
  for (const [g, { rooms }] of places.entries()) {
    if (!out[g]!.enter) continue;
    const { pose } = goals[g]!;
    const areas = rooms.flatMap((r) => areasIn(r.segs).map((area) => ({ sheet: r.sheet, area })));
    const from = cells.flatMap((c, i) => (areas.some((a) => a.sheet === c.sheet && (pose?.turn === undefined || c.from === undefined || sameTurn({ from: c.from, to: c.to! }, { from: pose.turn, to: pose.turn })) && overlap(a.area, c.area)) ? [i] : []));
    const route = yield* pathFrom({ cells, from, areas, pose, links, rides, inside: (ring, t) => insideOf(ring, swept(p, q, t, t)), ends: ends_.map((e) => ({ start: e.start, cell: e.spin ?? at.get(e.comp!)!, areas: e.areas, ...(e.turn === undefined ? {} : { turn: e.turn }), ...(e.late ? { late: true as const } : {}) })), sheets, body: [p, q] });
    if (route) out[g]!.route = route;
  }
  return { goals: out, corners, shut, small };
}
