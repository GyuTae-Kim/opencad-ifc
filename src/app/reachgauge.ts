/**
 * 감지기와 스프링클러가 닿는 범위(122차)의 셈(순수 — DOM 없음): 한 점에서 보이는 데, 덮이지 않은 조각의 가장 먼 점, 이웃한 짝, 벽까지. 무엇이 벽이고 기구인지는 reachjobs.ts, 넣은 값은 reachbook.ts. 좌표는 장면의 m.
 *
 * - 보이는 데: 둘레의 변의 끝마다 각을 나누고, 두 각 사이에서 가장 가까운 변까지다. 칸이나 표본으로 어림하지 않는다. 원은 그 안에 든 다각형으로 보아(변의 가운데가 0.25 mm까지 들어감) 덮인 데를 실제보다 넓게 보지 않는다
 * - 변의 속은 왼쪽이다(planarea.ts). 기구가 벽에 붙었거나 묻혔으면 가장 가까운 바닥으로 2 mm 들어선 점에서 보고, 닿는 거리는 기구의 가운데에서 잰다
 * - 가장 먼 점: 조각을 기구마다의 가장 가까운 데(보로노이)로 자르면, 한 기구에서 가장 먼 점은 잘린 조각의 귀에 있다. 귀를 모두 보므로 어림이 아니다
 * - 이웃한 짝: 두 기구를 지름으로 하는 원 안에 다른 기구가 없는 짝이다. 네모로 늘어놓은 것에서는 가로세로의 이웃이고 대각선은 아니다(원 위에 놓인 것은 1 mm까지 안으로 본다)
 * - 일의 양: 기구마다 그 곁의 변의 수(각의 사이마다 가장 가까운 변을 찾는다), 조각마다 귀의 수 × 곁의 기구의 수
 */
import { Cover, type Segs } from './planarea';
import { type Box, boxOf, Near } from './shelf';

export type P2 = [number, number];
/** 원을 나눈 변이 들어간 만큼(m)과, 벽에서 들어서는 거리 */
const SAG = 2.5e-4;
export const STEP_IN = 2e-3;
const far2 = (a: Readonly<P2>, b: Readonly<P2>): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** 닿는 데의 테두리(볼록, 반시계): 원 안의 다각형이나 u에 나란한 네모 */
export function rimOf(way: 'round' | 'square', c: Readonly<P2>, reach: number, u: Readonly<P2> = [1, 0]): P2[] {
  if (way === 'square') return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([p, q]): P2 => [c[0] + ((p * u[0] - q * u[1]) * reach) / 2, c[1] + ((p * u[1] + q * u[0]) * reach) / 2]);
  const n = Math.min(1440, Math.max(48, Math.ceil(Math.PI / Math.acos(Math.max(-1, 1 - SAG / reach)))));
  return Array.from({ length: n }, (_, i): P2 => ((a) => [c[0] + reach * Math.cos(a), c[1] + reach * Math.sin(a)])((2 * Math.PI * i) / n));
}

/** 둘레의 변들: 상자의 곁만 꺼낸다. 속이 왼쪽인 닫힌 둘레에, 쪽이 없는 막는 줄(층진 천장)을 더할 수 있다 */
export class Rim {
  readonly edges: Segs;
  private readonly near: Near;
  private readonly cover: Cover;
  /** 닫힌 둘레의 변의 수(그 뒤는 막는 줄이다) */
  private readonly solid: number;
  constructor(loops: Segs, steps: Segs = []) {
    this.edges = steps.length ? [...loops, ...steps] : loops;
    this.solid = loops.length;
    this.near = new Near(this.edges);
    this.cover = new Cover(loops);
  }
  at(box: Box): number[] {
    return this.near.at(box);
  }
  has(p: Readonly<P2>): boolean {
    return this.cover.has(p[0], p[1]);
  }
  /** 둘레의 변에서 p까지의 가장 가까운 점과 그 변. most보다 멀면 null */
  foot(p: Readonly<P2>, most: number, only: (i: number) => boolean = () => true): { at: P2; i: number; d: number } | null {
    let best: { at: P2; i: number; d: number } | null = null;
    for (const i of this.at([p[0] - most, p[1] - most, p[0] + most, p[1] + most])) {
      if (i >= this.solid || !only(i)) continue;
      const at = footOn(this.edges, i, p);
      const d = far2(at, p);
      if (d <= most && (!best || d < best.d)) best = { at, i, d };
    }
    return best;
  }
  /** 변 i의 점에서 속으로 들어선 점 */
  within([x, y]: Readonly<P2>, i: number, by = STEP_IN): P2 {
    const e = this.edges;
    const [dx, dy] = [e[i + 2]! - e[i]!, e[i + 3]! - e[i + 1]!];
    const l = Math.hypot(dx, dy) || 1;
    return [x - (dy / l) * by, y + (dx / l) * by];
  }
  /** 기구가 바닥을 보는 점: 속이면 그 점, 벽에 붙거나 묻혔으면 곁의 바닥. 없으면 null */
  seat(p: Readonly<P2>, most: number): P2 | null {
    const near = this.foot(p, STEP_IN);
    if (this.has(p) && !near) return [p[0], p[1]];
    const tried = new Set<number>();
    for (let k = 0; k < 8; k++) {
      const f = this.foot(p, Math.max(most, 2 * STEP_IN), (i) => !tried.has(i));
      if (!f) return null;
      tried.add(f.i);
      // 귀에 떨어졌으면 변의 속으로 조금 옮긴다
      const e = this.edges;
      const l = Math.hypot(e[f.i + 2]! - e[f.i]!, e[f.i + 3]! - e[f.i + 1]!);
      const t = Math.min(STEP_IN, l / 2);
      const [ux, uy] = [(e[f.i + 2]! - e[f.i]!) / (l || 1), (e[f.i + 3]! - e[f.i + 1]!) / (l || 1)];
      const s = Math.min(l - t, Math.max(t, (f.at[0] - e[f.i]!) * ux + (f.at[1] - e[f.i + 1]!) * uy));
      const q = this.within([e[f.i]! + ux * s, e[f.i + 1]! + uy * s], f.i);
      if (this.has(q)) return q;
    }
    return null;
  }
  /** 막는 줄이 다른 변과 가로지르는 자리들을 o에서 본 각 */
  crossings(box: Box, o: Readonly<P2>): number[] {
    if (this.solid === this.edges.length) return [];
    const e = this.edges;
    return this.at(box).filter((i) => i >= this.solid).flatMap((i) => {
      const [ax, ay, bx, by] = [e[i]!, e[i + 1]!, e[i + 2]!, e[i + 3]!];
      return this.at([Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)]).flatMap((j): number[] => {
        const side = (x: number, y: number): number => (bx - ax) * (y - ay) - (by - ay) * (x - ax);
        const [s, t] = [side(e[j]!, e[j + 1]!), side(e[j + 2]!, e[j + 3]!)];
        if (j === i || s > 0 === t > 0) return [];
        const k = s / (s - t);
        return [Math.atan2(e[j + 1]! + (e[j + 3]! - e[j + 1]!) * k - o[1], e[j]! + (e[j + 2]! - e[j]!) * k - o[0])];
      });
    });
  }
  /** 두 점 사이를 막는 변이 없는지 */
  sees(a: Readonly<P2>, b: Readonly<P2>): boolean {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const l = Math.hypot(dx, dy);
    if (l < 1e-9) return true;
    const e = this.edges;
    return !this.at([Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]).some((i) => {
      const [px, py, qx, qy] = [e[i]! - a[0], e[i + 1]! - a[1], e[i + 2]! - a[0], e[i + 3]! - a[1]];
      const [s, t] = [(dx * py - dy * px) / l, (dx * qy - dy * qx) / l];
      if ((s > 0 && t > 0) || (s < 0 && t < 0) || s === t) return false;
      const k = s / (s - t);
      const at = ((px + (qx - px) * k) * dx + (py + (qy - py) * k) * dy) / l;
      return at > 1e-9 && at < l - 1e-9;
    });
  }
}
function footOn(e: Segs, i: number, p: Readonly<P2>): P2 {
  const [dx, dy] = [e[i + 2]! - e[i]!, e[i + 3]! - e[i + 1]!];
  const t = Math.max(0, Math.min(1, ((p[0] - e[i]!) * dx + (p[1] - e[i + 1]!) * dy) / (dx * dx + dy * dy || 1)));
  return [e[i]! + dx * t, e[i + 1]! + dy * t];
}

/** 토막을 볼록한 테두리의 속으로 자른다. 남지 않으면 null */
function inside(rim: readonly P2[], ax: number, ay: number, bx: number, by: number): [number, number, number, number] | null {
  let [t0, t1] = [0, 1];
  for (let i = 0; i < rim.length; i++) {
    const [p, q] = [rim[i]!, rim[(i + 1) % rim.length]!];
    const [ex, ey] = [q[0] - p[0], q[1] - p[1]];
    const [s, t] = [ex * (ay - p[1]) - ey * (ax - p[0]), ex * (by - p[1]) - ey * (bx - p[0])];
    if (s < 0 && t < 0) return null;
    if (s < 0) t0 = Math.max(t0, s / (s - t));
    else if (t < 0) t1 = Math.min(t1, s / (s - t));
    if (t0 >= t1) return null;
  }
  return [t0 ? ax + (bx - ax) * t0 : ax, t0 ? ay + (by - ay) * t0 : ay, t1 < 1 ? ax + (bx - ax) * t1 : bx, t1 < 1 ? ay + (by - ay) * t1 : by];
}
/** o에서 곧게 보이고 테두리(o를 품은 볼록한 것) 안에 드는 데의 둘레(반시계 한 고리) */
export function starOf(walls: Rim, o: Readonly<P2>, rim: readonly P2[]): P2[] {
  const box = boxOf(rim.flat());
  const e = walls.edges;
  /** 볼 변들: o에서 본 두 끝이 반시계 차례 */
  const list: { a: P2; b: P2 }[] = [];
  const put = (ax: number, ay: number, bx: number, by: number): void => {
    const turn = (ax - o[0]) * (by - o[1]) - (ay - o[1]) * (bx - o[0]);
    // 눈에서 뻗은 줄 위의 변은 가리는 것이 없다
    if (Math.abs(turn) < 1e-12) return;
    list.push(turn > 0 ? { a: [ax, ay], b: [bx, by] } : { a: [bx, by], b: [ax, ay] });
  };
  const steps: number[][] = [];
  for (const i of walls.at(box)) {
    const s = inside(rim, e[i]!, e[i + 1]!, e[i + 2]!, e[i + 3]!);
    if (s) steps.push(s);
  }
  for (const [ax, ay, bx, by] of steps as [number, number, number, number][]) put(ax, ay, bx, by);
  rim.forEach((p, i) => ((q) => put(p[0], p[1], q[0], q[1]))(rim[(i + 1) % rim.length]!));
  // 서로 가로지르는 변(층진 천장의 줄과 기둥)이 있으면 만나는 자리에서도 나눈다
  const angle = (p: Readonly<P2>): number => Math.atan2(p[1] - o[1], p[0] - o[0]);
  const marks: { t: number; k: number; end: 0 | 1 }[] = [];
  list.forEach(({ a, b }, k) => marks.push({ t: angle(a), k, end: 0 }, { t: angle(b), k, end: 1 }));
  for (const t of walls.crossings(box, o)) marks.push({ t, k: -1, end: 0 });
  marks.sort((p, q) => p.t - q.t);
  // 같은 각은 하나로
  const turns: number[] = [];
  const from = new Int32Array(list.length);
  const to = new Int32Array(list.length);
  for (const { t, k, end } of marks) {
    if (!turns.length || t - turns[turns.length - 1]! > 1e-12) turns.push(t);
    if (k >= 0) (end ? to : from)[k] = turns.length - 1;
  }
  const n = turns.length;
  const best = new Float64Array(n).fill(Infinity);
  const who = new Int32Array(n).fill(-1);
  const way = turns.map((t, i): P2 => ((m) => [Math.cos(m), Math.sin(m)])((t + (i + 1 < n ? turns[i + 1]! : turns[0]! + 2 * Math.PI)) / 2));
  const along = ({ a, b }: { a: P2; b: P2 }, [dx, dy]: Readonly<P2>): number => {
    const [ex, ey] = [b[0] - a[0], b[1] - a[1]];
    return ((a[0] - o[0]) * ey - (a[1] - o[1]) * ex) / (dx * ey - dy * ex);
  };
  list.forEach((s, k) => {
    for (let i = from[k]!; i !== to[k]!; i = (i + 1) % n) {
      const t = along(s, way[i]!);
      if (t > 0 && t < best[i]! - 1e-12) (best[i] = t), (who[i] = k);
    }
  });
  const out: P2[] = [];
  const push = (p: P2): void => {
    const last = out.at(-1);
    if (!last || far2(last, p) > 1e-9) out.push(p);
  };
  for (let i = 0; i < n; i++) {
    const k = who[i]!;
    if (k < 0) {
      push([o[0], o[1]]);
      continue;
    }
    const s = list[k]!;
    const spot = (at: number, end: P2, mark: number): P2 => (mark === at ? end : ((t) => ((d) => [o[0] + Math.cos(turns[at]!) * d, o[1] + Math.sin(turns[at]!) * d] as P2)(along(s, [Math.cos(t), Math.sin(t)])))(turns[at]!));
    const next = (i + 1) % n;
    if (who[(i + n - 1) % n] !== k || i === 0) push(spot(i, s.a, from[k]!));
    if (who[next] !== k || next === 0) push(spot(next, s.b, to[k]!));
  }
  while (out.length > 1 && far2(out[0]!, out.at(-1)!) <= 1e-9) out.pop();
  return out;
}

/** 조각(고리들)에서 가장 가까운 기구까지가 가장 먼 점. 기구가 없으면 null */
export function farthestIn(loops: readonly (readonly number[])[], eyes: readonly Readonly<P2>[]): { at: P2; eye: number; d: number } | null {
  if (!eyes.length || !loops.length) return null;
  const cover = new Cover(loops.flatMap((l) => l.flatMap((_, i) => (i % 2 ? [] : [l[i]!, l[i + 1]!, l[(i + 2) % l.length]!, l[(i + 3) % l.length]!]))));
  const rims = loops.map((l) => Array.from({ length: l.length / 2 }, (_, i): P2 => [l[i * 2]!, l[i * 2 + 1]!]));
  const e = new Near(cover.segs as number[]);
  /** 조각의 속이거나 가장자리(0.1 mm) */
  const on = (p: P2): boolean => cover.has(p[0], p[1]) || e.at([p[0] - 1e-4, p[1] - 1e-4, p[0] + 1e-4, p[1] + 1e-4]).some((i) => far2(footOn(cover.segs as number[], i, p), p) <= 1e-4);
  let best: { at: P2; eye: number; d: number } | null = null;
  // 조각에서 가까운 기구부터: 가장 먼 점을 일찍 안다
  const box = boxOf(loops.flat());
  const mid: P2 = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
  const all = eyes.map((p, i) => ({ i, d: far2(p, mid) })).sort((a, b) => a.d - b.d || a.i - b.i);
  // 조각의 어느 점에서든 가장 가까운 기구는 이보다 멀지 않다
  const most = all[0]!.d + Math.hypot(box[2] - box[0], box[3] - box[1]) + 1e-6;
  const order = all.filter((x) => x.d <= most).map((x) => x.i);
  for (const i of order) {
    const c = eyes[i]!;
    const near = order.map((j) => ({ j, d: far2(eyes[j]!, c) })).filter((x) => x.j !== i).sort((a, b) => a.d - b.d);
    // 같은 자리의 둘은 앞의 것만
    if (near[0] && near[0].d < 1e-9 && near[0].j < i) continue;
    for (const ring of rims) {
      let poly: P2[] = ring;
      let most = poly.reduce((m, p) => Math.max(m, far2(p, c)), 0);
      for (const { j, d } of near) {
        if (d >= 2 * most || !poly.length) break;
        if (d < 1e-9) continue;
        const q = eyes[j]!;
        const [nx, ny] = [(q[0] - c[0]) / d, (q[1] - c[1]) / d];
        const side = (p: P2): number => d / 2 - ((p[0] - c[0]) * nx + (p[1] - c[1]) * ny);
        const next: P2[] = [];
        poly.forEach((a, k) => {
          const b = poly[(k + 1) % poly.length]!;
          const [s, t] = [side(a), side(b)];
          if (s >= 0) next.push(a);
          if (s >= 0 !== t >= 0) next.push([a[0] + ((b[0] - a[0]) * s) / (s - t), a[1] + ((b[1] - a[1]) * s) / (s - t)]);
        });
        poly = next;
        most = poly.reduce((m, p) => Math.max(m, far2(p, c)), 0);
      }
      for (const p of poly) {
        const d = far2(p, c);
        // 옴폭한 고리를 자르며 생긴 이음 위의 점은 조각의 밖일 수 있다
        if ((!best || d > best.d + 1e-9) && on(p)) best = { at: p, eye: i, d };
      }
    }
  }
  return best;
}

/** 이웃한 짝들과 그 사이. sees는 두 기구 사이가 트였는지 */
export function neighbours(eyes: readonly Readonly<P2>[], sees: (i: number, j: number) => boolean): { i: number; j: number; d: number }[] {
  const out: { i: number; j: number; d: number }[] = [];
  const order = eyes.map((_, i) => i).sort((a, b) => eyes[a]![0] - eyes[b]![0]);
  for (let i = 0; i < eyes.length; i++) for (let j = i + 1; j < eyes.length; j++) {
    const [a, b] = [eyes[i]!, eyes[j]!];
    const d = far2(a, b);
    const mid: P2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    // 같은 줄의 것만: 원의 왼쪽 끝부터
    let [lo, hi] = [0, order.length];
    while (lo < hi) ((m) => (eyes[order[m]!]![0] < mid[0] - d / 2 - 1e-3 ? (lo = m + 1) : (hi = m)))((lo + hi) >> 1);
    let free = true;
    for (let k = lo; free && k < order.length && eyes[order[k]!]![0] <= mid[0] + d / 2 + 1e-3; k++) ((n) => n !== i && n !== j && far2(eyes[n]!, mid) <= d / 2 + 1e-3 && far2(eyes[n]!, a) > 1e-3 && far2(eyes[n]!, b) > 1e-3 && (free = false))(order[k]!);
    if (free && sees(i, j)) out.push({ i, j, d });
  }
  return out;
}
