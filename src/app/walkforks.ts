/**
 * 나가는 길이 하나뿐인 데와 갈라지는 데(98차, 순수 — DOM 없음). 바닥과 점과 문은 walkjobs.ts가, 거리는 walkmath.ts가 정한다. 좌표는 모두 장면의 m.
 *
 * - 바닥을 좁은 데에서 나눈다: 문과 단차, 그리고 마주 보는 두 벽의 사이가 넣은 폭(lane)보다 좁은 데다. 복도에서는 귀마다, 문 앞마다 나뉜다. 넓은 방은 나뉘지 않는다: 가로질러 다른 문으로 갈 수 있다
 * - 그 좁은 데 하나가 막히면 어느 나가는 데로도 갈 수 없는 데가 「길이 하나뿐인 데」다. 가장 먼 자리에서 그런 좁은 데 가운데 나가는 쪽의 마지막 것까지가 함께 가는 길이고, 거기서부터는 서로 다른 두 나가는 데로 겹치지 않고 갈 수 있다.
 *   가장 짧은 두 길이 어디까지 겹치는지로 재지 않는다: 두 길은 복도의 다른 벽을 스쳐 처음부터 갈라진 것처럼 보이고, 두 문으로 나와 같은 막다른 복도로 들기도 한다. 고리 복도에서는 거꾸로 돌아가는 길이 있다
 * - 나눈 조각과 좁은 데를 점으로 놓은 그림에서 한 점을 빼면 갈라지는 점(단절점)을 한 번 훑어 모두 찾는다. 일의 양은 조각과 좁은 데의 수에 비례한다
 * - 폭이 lane보다 작은 기둥은 없는 것으로 본다: 복도에 선 기둥의 양옆은 두 길이 아니다
 * - 둘째 길이 갈라진 뒤에 첫째 길과 같은 좁은 데를 지나면, 첫째 길이 지나는 데를 막고 다시 찾는다
 */
import type { Paced } from './plancut';
import { boxOf, Seats, Shelf, type Box } from './shelf';
import { inLoop, loopArea } from './beyond';
import { gap, necksIn, Sight, type P2, type Spot } from './walkmath';

const cross = (ax: number, ay: number, bx: number, by: number): number => ax * by - ay * bx;
/** 점을 벽에 붙은 것으로 보는 거리와, 귀를 도는 길을 귀에서 떼어 보는 거리(m) */
const ON = 2e-3;
const OFF = 2e-3;

/** 바닥을 나누는 좁은 데 하나: 두 끝, 양쪽의 조각(a에서 b를 볼 때 왼쪽과 오른쪽), 그 끝에 있는 문이나 계단 앞의 점들 */
export interface Chord {
  a: P2;
  b: P2;
  cells: [number, number];
  seats: number[];
}
/** 문이나 계단 앞의 점: 점의 차례와 자리와 들어선 방향 */
export interface Seat {
  spot: number;
  at: P2;
  way: P2;
}
/** 점 p에서 dir로 곧게 가서 처음 만나는 벽. most보다 멀면 null */
function cast(sight: Sight, p: P2, dir: P2, most: number): P2 | null {
  let best = most;
  const e = sight.edges;
  const q: P2 = [p[0] + dir[0] * most, p[1] + dir[1] * most];
  for (const i of sight.near(boxOf([...p, ...q]))) {
    const [ax, ay, bx, by] = [e[i]! - p[0], e[i + 1]! - p[1], e[i + 2]! - p[0], e[i + 3]! - p[1]];
    const [s, t] = [cross(...dir, ax, ay), cross(...dir, bx, by)];
    if (s > 0 === t > 0) continue;
    const at = ((k) => dir[0] * (ax + (bx - ax) * k) + dir[1] * (ay + (by - ay) * k))(s / (s - t));
    if (at > ON && at < best) best = at;
  }
  return best < most ? [p[0] + dir[0] * best, p[1] + dir[1] * best] : null;
}
/** 벽에 붙은 점을 바닥 쪽으로 조금 뗀 것 */
export function inward(sight: Sight, p: P2): P2 {
  const e = sight.edges;
  let [x, y] = [0, 0];
  for (const i of sight.near([p[0] - 1e-3, p[1] - 1e-3, p[0] + 1e-3, p[1] + 1e-3])) {
    const [dx, dy] = [e[i + 2]! - e[i]!, e[i + 3]! - e[i + 1]!];
    const l = Math.hypot(dx, dy) || 1;
    const t = Math.max(0, Math.min(l, ((p[0] - e[i]!) * dx + (p[1] - e[i + 1]!) * dy) / l));
    if (Math.hypot(p[0] - e[i]! - (dx * t) / l, p[1] - e[i + 1]! - (dy * t) / l) < 1e-3) [x, y] = [x - dy / l, y + dx / l];
  }
  const l = Math.hypot(x, y);
  return l < 1e-6 ? p : [p[0] + (x / l) * OFF, p[1] + (y / l) * OFF];
}
/** 점들 사이의 가장 먼 거리가 most보다 큰지 */
const spans = (l: readonly number[], most: number): boolean => {
  for (let i = 0; i < l.length; i += 2) for (let j = i + 2; j < l.length; j += 2) if (Math.hypot(l[i]! - l[j]!, l[i + 1]! - l[j + 1]!) > most) return true;
  return false;
};

/** 바닥 하나를 좁은 데에서 나눈 조각들 */
export class Cells {
  private readonly shelf = new Shelf<number>();
  private readonly seats: Seats;
  private constructor(
    readonly chords: readonly Chord[],
    /** 조각마다의 바깥 고리 */
    private readonly loops: readonly number[][],
  ) {
    chords.forEach((c, i) => this.shelf.add(boxOf([...c.a, ...c.b]), i));
    this.seats = new Seats(loops.map((l) => boxOf(l)));
  }
  get count(): number {
    return this.loops.length;
  }
  /** 점이 든 조각. 벽 위의 점이면 1 mm 안쪽을 본다 */
  at(p: P2): number {
    const near = this.seats.at([p[0] - 1e-3, p[1] - 1e-3, p[0] + 1e-3, p[1] + 1e-3]);
    if (this.loops.length === 1 && !near.length) return 0;
    for (const [dx, dy] of [[0, 0], [1, 1], [-1, 1], [1, -1], [-1, -1], [1.4, 0], [-1.4, 0], [0, 1.4], [0, -1.4]] as const) {
      let best = -1;
      let size = Infinity;
      for (const i of near) if (inLoop(this.loops[i]!, p[0] + dx * 1e-3, p[1] + dy * 1e-3)) ((a) => a < size && ([best, size] = [i, a]))(loopArea(this.loops[i]!));
      if (best >= 0) return best;
    }
    return near[0] ?? 0;
  }
  /** 토막 pq의 상자에 걸친 좁은 데들 */
  near(p: P2, q: P2): number[] {
    const out = new Set<number>();
    this.shelf.some(boxOf([...p, ...q]), (k) => (out.add(k), false));
    return [...out];
  }
  /** 토막 pq가 좁은 데 k를 건너면 토막에서의 자리(0 ~ 1), 아니면 -1. p0와 q0는 벽에서 떼지 않은 두 끝이다: 자리는 거기서 잰다 */
  over(k: number, p: P2, q: P2, p0: P2, q0: P2): number {
    const { a, b } = this.chords[k]!;
    if (this.side(k, p) > 0 === this.side(k, q) > 0) return -1;
    const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
    if (cross(dx, dy, a[0] - p[0], a[1] - p[1]) > 0 === cross(dx, dy, b[0] - p[0], b[1] - p[1]) > 0) return -1;
    const [u, v] = [this.side(k, p0), this.side(k, q0)];
    return Math.abs(v) < 1e-6 ? 1 : Math.abs(u) < 1e-6 ? 0 : u > 0 === v > 0 ? (Math.abs(u) < Math.abs(v) ? 0 : 1) : u / (u - v);
  }
  /** 좁은 데의 왼쪽이면 + */
  side(k: number, p: P2): number {
    const { a, b } = this.chords[k]!;
    return cross(b[0] - a[0], b[1] - a[1], p[0] - a[0], p[1] - a[1]) / (gap(a, b) || 1);
  }
  static *of(whole: Sight, seats: readonly Seat[], lane: number): Paced<Cells> {
    const kept = whole.loops.filter((l, i) => !i || spans(l, lane));
    const sight = kept.length === whole.loops.length ? whole : new Sight(kept);
    const e = sight.edges;
    // 귀마다의 자리와 다음 귀. 변 i(planarea.ts segsOf의 차례)는 귀 from[i]에서 시작한다
    const spots: P2[] = [];
    const next: number[] = [];
    const back: number[] = [];
    const from: number[] = [];
    const known = new Map<string, number>();
    for (const l of sight.loops) {
      const [base, n] = [spots.length, l.length / 2];
      for (let i = 0; i < n; i++) {
        known.set(`${l[i * 2]},${l[i * 2 + 1]}`, base + i);
        spots.push([l[i * 2]!, l[i * 2 + 1]!]);
        next.push(base + ((i + 1) % n));
        back.push(base + ((i + n - 1) % n));
        from.push(base + ((i + n - 1) % n));
      }
    }
    const added = new Map<number, { t: number; v: number }[]>();
    /** 벽 위의 점의 번호. 벽에 붙지 않았으면 -1 */
    const locate = (p: P2): number => {
      const own = known.get(`${p[0]},${p[1]}`);
      if (own !== undefined) return own;
      let best = { d: ON, i: -1, t: 0, l: 1 };
      for (const i of sight.near([p[0] - ON, p[1] - ON, p[0] + ON, p[1] + ON])) {
        const [dx, dy] = [e[i + 2]! - e[i]!, e[i + 3]! - e[i + 1]!];
        const l = Math.hypot(dx, dy) || 1;
        const t = Math.max(0, Math.min(l, ((p[0] - e[i]!) * dx + (p[1] - e[i + 1]!) * dy) / l));
        const d = Math.hypot(p[0] - e[i]! - (dx * t) / l, p[1] - e[i + 1]! - (dy * t) / l);
        if (d < best.d) best = { d, i, t, l };
      }
      if (best.i < 0) return -1;
      const a = from[best.i / 4]!;
      if (best.t < 1e-4) return a;
      if (best.t > best.l - 1e-4) return next[a]!;
      const list = added.get(best.i) ?? added.set(best.i, []).get(best.i)!;
      const same = list.find((x) => Math.abs(x.t - best.t) < 1e-4);
      if (same) return same.v;
      const v = spots.push(p) - 1;
      list.push({ t: best.t, v });
      return v;
    };
    interface Cut {
      a: P2;
      b: P2;
      w: number;
      spot?: number;
      slant?: boolean;
    }
    /** 귀 v에서 u로 가는 것이 귀의 어느 벽에도 직각이 아닌지. 벽의 가운데에 내린 발은 늘 직각이다 */
    const slanted = (v: P2, u: P2): boolean => {
      const i = known.get(`${v[0]},${v[1]}`);
      if (i === undefined) return false;
      const l = gap(v, u);
      return [spots[next[i]!]!, spots[back[i]!]!].every((o) => Math.abs((o[0] - v[0]) * (u[0] - v[0]) + (o[1] - v[1]) * (u[1] - v[1])) > 0.02 * l * gap(o, v));
    };
    const cuts: Cut[] = (yield* necksIn(sight, lane)).map(({ a, b, w }) => ({ a, b, w, slant: slanted(a, b) && slanted(b, a) }));
    for (const { spot, at, way } of seats) {
      // 문 앞의 점이 벽에서 떨어졌으면 뒤로 가서 벽을 찾는다
      const foot = locate(at) >= 0 ? at : cast(sight, at, [0 - way[0], 0 - way[1]], 0.6);
      const far = cast(sight, at, way, lane);
      if (foot && far) cuts.push({ a: foot, b: far, w: gap(foot, far), spot });
    }
    yield;
    // 좁은 것부터, 서로 건너지 않는 것만. 두 귀를 비스듬히 이은 것은 나중에
    const order = cuts.map((c, i) => ({ c, i })).filter(({ c }) => c.w <= lane + 1e-6).sort((x, y) => Number(!!x.c.slant) - Number(!!y.c.slant) || x.c.w - y.c.w || x.i - y.i);
    const chosen: (Chord & { ends: [number, number]; w: number })[] = [];
    const taken = new Shelf<number>();
    const pairs = new Map<string, number>();
    for (const [n, { c: { a, b, w, spot, slant } }] of order.entries()) {
      if (n % 64 === 63) yield;
      const box = boxOf([...a, ...b]);
      const near: Box = [box[0] - ON, box[1] - ON, box[2] + ON, box[3] + ON];
      const l = gap(a, b);
      const [ux, uy] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
      /** 점이 토막의 가운데에 붙었는지 */
      const on = (x: number, y: number): boolean => ((t) => t > ON * 2 && t < l - ON * 2 && Math.abs(cross(ux, uy, x - a[0], y - a[1])) < ON / 2)(ux * (x - a[0]) + uy * (y - a[1]));
      if (sight.near(near).some((i) => on(e[i]!, e[i + 1]!))) continue;
      const meets = taken.some(near, (k) => {
        const o = chosen[k]!;
        const [s, t] = [cross(ux, uy, o.a[0] - a[0], o.a[1] - a[1]), cross(ux, uy, o.b[0] - a[0], o.b[1] - a[1])];
        const m = gap(o.a, o.b);
        const [vx, vy] = [(o.b[0] - o.a[0]) / m, (o.b[1] - o.a[1]) / m];
        const [p, q] = [cross(vx, vy, a[0] - o.a[0], a[1] - o.a[1]), cross(vx, vy, b[0] - o.a[0], b[1] - o.a[1])];
        const apart = (x: number, y: number): boolean => (x > ON / 2 && y < -ON / 2) || (x < -ON / 2 && y > ON / 2);
        return apart(s, t) && apart(p, q);
      });
      if (meets) continue;
      const ends: [number, number] = [locate(a), locate(b)];
      if (ends[0] < 0 || ends[1] < 0 || ends[0] === ends[1]) continue;
      const key = ends[0] < ends[1] ? `${ends[0]},${ends[1]}` : `${ends[1]},${ends[0]}`;
      const same = pairs.get(key);
      if (same !== undefined) {
        if (spot !== undefined) chosen[same]!.seats.push(spot);
        continue;
      }
      // 네거리의 맞은 두 귀를 비스듬히 이은 것은 좁은 데가 아니다: 곁에 곧게 건너는 더 좁은 데가 있다. 어긋나게 선 두 벽 끝의 사이는 둘레보다 좁다
      if (slant && taken.some([box[0] - w, box[1] - w, box[2] + w, box[3] + w], (k) => chosen[k]!.w < w)) continue;
      pairs.set(key, chosen.length);
      taken.add(box, chosen.length);
      chosen.push({ a: spots[ends[0]]!, b: spots[ends[1]]!, cells: [0, 0], seats: spot === undefined ? [] : [spot], ends, w });
    }
    // 변을 끼워 넣은 점에서 나눈다
    for (const [i, list] of added) {
      let v = from[i / 4]!;
      const end = next[v]!;
      for (const x of list.sort((p, q) => p.t - q.t)) v = next[v] = x.v;
      next[v] = end;
    }
    // 점마다 나가는 좁은 데들을, 나가는 벽에서 반시계로 잰 각의 차례로
    const V = spots.length;
    const fans = new Map<number, { half: number; a: number }[]>();
    chosen.forEach(({ ends }, k) => ends.forEach((v, side) => {
      const [p, q, r] = [spots[v]!, spots[next[v]!]!, spots[ends[1 - side]!]!];
      const [ox, oy, dx, dy] = [q[0] - p[0], q[1] - p[1], r[0] - p[0], r[1] - p[1]];
      const a = Math.atan2(cross(ox, oy, dx, dy), ox * dx + oy * dy);
      (fans.get(v) ?? fans.set(v, []).get(v)!).push({ half: V + k * 2 + side, a: a < -1e-6 ? a + 2 * Math.PI : a });
    }));
    for (const f of fans.values()) f.sort((x, y) => x.a - y.a);
    const headOf = (half: number): number => (half < V ? next[half]! : ((c, side) => c.ends[1 - side]!)(chosen[(half - V) >> 1]!, (half - V) & 1));
    const after = (half: number): number => {
      const v = headOf(half);
      const fan = fans.get(v);
      if (!fan) return v;
      // 들어온 쪽에서 시계 방향으로 처음 만나는 것
      const i = half < V ? fan.length : fan.findIndex((x) => x.half === ((half - V) ^ 1) + V);
      return i > 0 ? fan[i - 1]!.half : v;
    };
    const face = new Int32Array(V + chosen.length * 2).fill(-1);
    const rings: { loop: number[]; area: number }[] = [];
    for (let h = 0; h < face.length; h++) {
      if (face[h]! >= 0) continue;
      const loop: number[] = [];
      for (let k = h; face[k]! < 0; k = after(k)) {
        face[k] = rings.length;
        loop.push(...(k < V ? spots[k]! : spots[chosen[(k - V) >> 1]!.ends[(k - V) & 1]!]!));
      }
      rings.push({ loop, area: loopArea(loop) });
    }
    // 바깥 고리마다 조각 하나, 기둥을 두른 고리는 그것을 담은 가장 작은 조각의 것
    const outer = rings.flatMap(({ area }, i) => (area > -1e-9 ? [i] : [])).sort((x, y) => rings[x]!.area - rings[y]!.area);
    const cellOf = new Int32Array(rings.length).fill(-1);
    outer.forEach((r, i) => (cellOf[r] = i));
    const seat = new Seats(outer.map((r) => boxOf(rings[r]!.loop)));
    rings.forEach(({ loop }, i) => {
      if (cellOf[i]! >= 0) return;
      const [x, y] = [(loop[0]! + loop[2]!) / 2, (loop[1]! + loop[3]!) / 2];
      cellOf[i] = seat.at([x, y, x, y]).find((k) => inLoop(rings[outer[k]!]!.loop, x, y)) ?? 0;
    });
    return new Cells(chosen.map(({ a, b, seats: own }, k) => ({ a, b, seats: own, cells: [cellOf[face[V + k * 2]!]!, cellOf[face[V + k * 2 + 1]!]!] })), outer.map((r) => rings[r]!.loop));
  }
}

/** 점 0(밖)에서 훑어, 점마다 밖까지의 모든 길이 지나는 점 가운데 저에게 가장 가까운 것. 그 점의 것을 이어 따라가면 밖까지 지나는 차례다. 없으면 -1, 밖과 이어지지 않으면 -2. line에는 훑은 차례를 넣는다 */
export function cutsTo(to: readonly (readonly number[])[], line: number[] = []): Int32Array {
  const next = new Int32Array(to.length).fill(-2);
  const [order, low, parent, at] = [new Int32Array(to.length).fill(-1), new Int32Array(to.length), new Int32Array(to.length).fill(-1), new Int32Array(to.length)];
  let n = 0;
  const stack = [0];
  order[0] = low[0] = n++;
  line.push(0);
  while (stack.length) {
    const u = stack[stack.length - 1]!;
    const v = to[u]![at[u]!++];
    if (v === undefined) {
      stack.pop();
      const p = parent[u]!;
      if (p >= 0) low[p] = Math.min(low[p]!, low[u]!);
    } else if (order[v]! < 0) {
      parent[v] = u;
      order[v] = low[v] = n++;
      line.push(v);
      stack.push(v);
    } else if (v !== parent[u]) low[u] = Math.min(low[u]!, order[v]!);
  }
  next[0] = -1;
  for (const v of line) ((p) => p >= 0 && (next[v] = p > 0 && low[v]! >= order[p]! ? p : next[p]!))(parent[v]!);
  return next;
}
/** 점마다 밖까지의 모든 길이 지나는 점 가운데 밖에 가장 가까운 것(want가 참인 것만). 없으면 -1, 밖과 이어지지 않으면 -2 */
export function gatesTo(to: readonly (readonly number[])[], want: (n: number) => boolean): Int32Array {
  const line: number[] = [];
  const top = cutsTo(to, line);
  for (const v of line) ((p) => p >= 0 && (top[v] = top[p]! >= 0 ? top[p]! : want(p) ? p : -1))(top[v]!);
  return top;
}

/** 길이 어느 좁은 데를 지나는지 볼 때의 자리. 좁은 데의 끝은 벽 위라, 귀를 돌거나 벽을 따라가는 길은 거기에 닿기만 한다: 튀어나온 귀에서는 빈 데로, 문 앞에서는 들어선 쪽(way)으로 조금 뗀다 */
export function eased({ at, bend }: Spot, way?: P2): P2 {
  if (!bend) return way ? [at[0] + way[0] * OFF, at[1] + way[1] * OFF] : at;
  const [x, y] = bend.reduce<P2>((s, p) => ((l) => [s[0] + (p[0] - at[0]) / l, s[1] + (p[1] - at[1]) / l] as P2)(gap(p, at) || 1), [0, 0]);
  const l = Math.hypot(x, y);
  return l < 1e-9 ? at : [at[0] - (x / l) * OFF, at[1] - (y / l) * OFF];
}
