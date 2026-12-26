/**
 * 설계 점검표(97차)가 재는 것 가운데 다른 표에 없던 둘(순수 — DOM 없음): 바닥의 곳마다 머리 위에서 가장 낮은 면까지의 높이와, 방에서 가장 좁은 데. 무엇이 바닥이고 반자인지는 checkjobs.ts가 정한다. 좌표는 모두 장면의 m.
 *
 * - 높이는 어림하지 않는다: 위에 있는 면들을 평면마다 묶고, 바닥의 둘레 안에서 저보다 낮은 면에 가리지 않은 데의 둘레를 구해(planarea.ts) 거기서 가장 낮은 데와 부피를 셈한다. 부피 ÷ 넓이가 평균이다. 기운 바닥과 기운 천장은 두 평면의 차이로 본다
 * - 폭이 5 cm가 안 되는 평평한 자투리는 가장 낮은 데로 치지 않는다: 옆방의 낮은 반자가 벽을 1 cm 넘어온 것 같은 데다. 평균에는 든다
 * - 방의 폭은 지나가며 만나는 가장 좁은 데다: 튀어나온 귀에서 맞은편까지(walkmath.ts necksIn)와, 마주 보는 나란한 두 벽 사이. 그 선이 가르는 두 쪽이 모두 폭 × 폭보다 넓을 때만이다. 문이 들어간 자리나 얕은 벽감은 지나가는 데가 아니다.
 *   따로 선 기둥은 양옆 가운데 넓은 쪽으로 지난다. 기둥이 여럿이면 벽에서 기둥들을 거쳐 맞은편 벽까지 이은 틈들이 함께 방을 가르고, 그 가운데 가장 넓은 틈으로 지난다(106차 — 전에는 기둥마다 양옆만 보아, 복도를 따라 늘어선 기둥끼리의 틈이나 나란한 두 기둥의 좁은 쪽을 방의 폭이라고 했다). 벽이 없는 변(옆방과 트인 데)은 벽으로 보지 않는다. 5 m보다 넓으면 답하지 않는다
 *   기둥을 둘 넘게 거친 줄은 폭 × 그 줄의 길이보다 넓고 틈들이 줄에서 60° 안으로 놓일 때만이다: 벽에 바짝 붙어 늘어선 기둥의 뒤는 방이 아니다
 * - 결정(2026-12-26): 5 cm · 폭 × 폭 · 폭 × 줄의 길이는 스스로 정했다
 * - 일의 양: 면마다 저보다 낮고 자리가 겹친 면들의 변의 수(바닥이 다 가려지면 그친다). 폭은 귀마다, 변마다 5 m 안의 변의 수. 기둥이 여럿이면 벽에 닿은 틈마다 이미 찾은 것보다 좁은 틈으로 이어지는 기둥의 수
 */
import { patchesOf } from './areagauge';
import { areaOf, Cover, lengthOf, loopsIn, Mass, outlineOf, segsOf, shadowIn, type Segs } from './planarea';
import type { Paced } from './plancut';
import { boxOf, Near, Seats, type Box } from './shelf';
import { gap, necksIn, Sight, WIDEST, type Neck, type P2 } from './walkmath';

/** 평면 z = ax + by + c */
export type Plane = readonly [a: number, b: number, c: number];
/** 한 평면에 놓인 면: 점들(xyz)과 세모들(점의 자리). tag는 무엇의 면인지 */
export interface Sheet {
  tag: string;
  plane: Plane;
  P: number[];
  T: number[];
  box: Box;
  /** 둘레(한 번만 셈한다) */
  rim?: Segs;
}
/** 바닥에서 본 한 데: 어느 면의 것인지, 넓이, 넓이 × 높이, 가장 높은 높이, 가장 낮은 높이와 그 자리(자투리면 없다) */
export interface Piece {
  tag: string;
  area: number;
  bulk: number;
  high: number;
  low?: { h: number; at: P2 };
  /** keep이면 그 데의 둘레와 면의 평면(108차 — 천장도) */
  segs?: Segs;
  plane?: Plane;
}

const LEVEL = 1e-4;
const SAME = 1e-4;
const SLIVER = 0.05;
/** 틈이 다른 기둥의 귀를 스친다고 보는 거리(m) */
const GRAZE = 1e-3;
/** 5 m를 재는 데 반올림을 더한 것 */
const FAR = WIDEST + 1e-3;
const at = (p: Plane, x: number, y: number): number => p[0] * x + p[1] * y + p[2];
const less = (p: Plane, q: Plane): Plane => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
const corners = (b: Box): P2[] => [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]];
const meet = (a: Box, b: Box): Box | null => ((m) => (m[2] - m[0] > SAME && m[3] - m[1] > SAME ? m : null))([Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])] as Box);

/** 세모들(점 아홉 수씩 — 원점에 가깝게 옮긴 것)을 평면마다 묶는다 */
export function sheetsOf(list: Iterable<{ tag: string; p: readonly number[] }>): Sheet[] {
  const by = new Map<string, Sheet>();
  for (const { tag, p } of list) {
    const [ux, uy, uz, vx, vy, vz] = [p[3]! - p[0]!, p[4]! - p[1]!, p[5]! - p[2]!, p[6]! - p[0]!, p[7]! - p[1]!, p[8]! - p[2]!];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    if (Math.abs(n[2]!) < 1e-9) continue;
    let [a, b] = [-n[0]! / n[2]!, -n[1]! / n[2]!];
    if (Math.hypot(a, b) < LEVEL) [a, b] = [0, 0];
    const c = a || b ? p[2]! - a * p[0]! - b * p[1]! : (p[2]! + p[5]! + p[8]!) / 3;
    const key = `${tag} ${Math.round(a * 1e3)} ${Math.round(b * 1e3)} ${Math.round(c * 1e3)}`;
    let own = by.get(key);
    if (!own) by.set(key, (own = { tag, plane: [a, b, c], P: [], T: [], box: [Infinity, Infinity, -Infinity, -Infinity] }));
    for (let i = 0; i < 9; i += 3) {
      own.T.push(own.P.length);
      own.P.push(p[i]!, p[i + 1]!, p[i + 2]!);
    }
    const box = boxOf([p[0]!, p[1]!, p[3]!, p[4]!, p[6]!, p[7]!]);
    own.box = [Math.min(own.box[0], box[0]), Math.min(own.box[1], box[1]), Math.max(own.box[2], box[2]), Math.max(own.box[3], box[3])];
  }
  return [...by.values()];
}
export const rimOf = (s: Sheet): Segs => (s.rim ??= shadowIn(s.P, s.T));
/** one의 자리(room)에서 o가 더 가까운(z가 작은) 데를 out에 더한다. 같은 높이면 first일 때만 가린다(110차에 lowest에서 떼어 냄 — 입면도의 해치도 쓴다) */
export function hides(o: Sheet, one: Sheet, room: Box, first: boolean, out: Segs): void {
  const both = meet(o.box, room);
  if (!both) return;
  const d = less(o.plane, one.plane);
  const h = corners(both).map((p) => at(d, ...p));
  const [lo, hi] = [Math.min(h[0]!, h[1]!, h[2]!, h[3]!), Math.max(h[0]!, h[1]!, h[2]!, h[3]!)];
  if (hi <= SAME && (lo < -SAME || first)) for (const v of rimOf(o)) out.push(v);
  else if (lo < -SAME) under(o, d, out);
}
/** 두 평면의 차이가 0보다 작은 쪽만 */
function under({ P, T }: Sheet, d: Plane, out: Segs): void {
  for (let t = 0; t + 2 < T.length; t += 3) {
    const ring = [0, 1, 2].map((k): P2 => [P[T[t + k]!]!, P[T[t + k]! + 1]!]);
    const cut: number[] = [];
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % 3]!;
      const [s, e] = [at(d, ...p), at(d, ...q)];
      if (s < 0) cut.push(...p);
      if (s < 0 !== e < 0) cut.push(p[0] + ((q[0] - p[0]) * s) / (s - e), p[1] + ((q[1] - p[1]) * s) / (s - e));
    });
    if (cut.length < 6) continue;
    const segs = segsOf(cut);
    const right = areaOf(segs) > 0 ? segs : segsOf(Array.from({ length: cut.length }, (_, i) => cut[cut.length - 2 - (i - (i % 2)) + (i % 2)]!));
    for (const v of right) out.push(v);
  }
}
/** 둘레 안에서 평면의 높이를 더한 것(넓이 × 높이)과 가장 낮은 귀 */
function pieceOf(tag: string, plane: Plane, segs: Segs): Piece {
  let [area, mx, my, h, high] = [0, 0, 0, Infinity, -Infinity];
  let low: P2 = [0, 0];
  for (let i = 0; i + 3 < segs.length; i += 4) {
    const [x, y, u, v] = [segs[i]!, segs[i + 1]!, segs[i + 2]!, segs[i + 3]!];
    const c = x * v - u * y;
    [area, mx, my] = [area + c / 2, mx + ((x + u) * c) / 6, my + ((y + v) * c) / 6];
    const z = at(plane, x, y);
    high = Math.max(high, z);
    if (z < h - 1e-7) [h, low] = [z, [x, y]];
  }
  const flat = !plane[0] && !plane[1];
  const thin = flat && (2 * area) / (lengthOf(segs) || 1) < SLIVER;
  // 평평하면 귀가 아니라 그 데의 가운데를 가리킨다
  return { tag, area, bulk: plane[0] * mx + plane[1] * my + plane[2] * area, high, ...(thin || !(area > 0) ? {} : { low: { h, at: flat ? [mx / area, my / area] : low } }) };
}

/** 바닥(floor의 둘레, 평면 base) 위에서 보이는 면들. keep이면 데마다의 둘레까지. rest는 위에 아무 면도 없는 데의 둘레. 셈하지 못하면 null */
export function* lowest(floor: Segs, base: Plane, sheets: readonly Sheet[], keep = false): Paced<{ pieces: Piece[]; rest: Segs } | null> {
  const box = boxOf(floor);
  const whole = areaOf(floor);
  const list = sheets.flatMap((s) => {
    const room = meet(s.box, box);
    const plane = less(s.plane, base);
    const h = room && corners(room).map((p) => at(plane, ...p));
    return room && h ? [{ s, room, plane, lo: Math.min(h[0]!, h[1]!, h[2]!, h[3]!), hi: Math.max(h[0]!, h[1]!, h[2]!, h[3]!) }] : [];
  }).sort((a, b) => a.lo - b.lo);
  const pieces: Piece[] = [];
  const seen: Segs = [];
  let [left, top] = [whole, -Infinity];
  for (const [i, one] of list.entries()) {
    // 다 가려졌고 이 면이 지금까지의 모든 면보다 높으면 그 위의 것은 보이지 않는다
    if (left <= 1e-4 * whole + 1e-4 && one.lo >= top) break;
    const own = rimOf(one.s);
    const block: Segs = [];
    list.forEach((o, j) => {
      if (j !== i && o.lo < one.hi + SAME) hides(o.s, one.s, one.room, j < i, block);
    });
    yield;
    const got = yield* outlineOf([floor, own, block], (has) => has(0) && has(1) && !has(2));
    if (!got) return null;
    const area = got.length ? areaOf(got) : 0;
    if (area > 1e-6) {
      pieces.push({ ...pieceOf(one.s.tag, one.plane, got), ...(keep ? { segs: got, plane: one.s.plane } : {}) });
      left -= area;
      top = Math.max(top, one.hi);
    }
    for (const v of own) seen.push(v);
  }
  if (left <= 1e-4 * whole + 1e-4) return { pieces, rest: [] };
  const rest = yield* outlineOf([floor, seen], (has) => has(0) && !has(1));
  return rest && { pieces, rest };
}

/**
 * 도형(닫힌 고리들의 토막)에서 상자 안의 점이 속인지 아는 데 드는 것만 out에 더한다: 상자에 든 토막은 상자에서 자르고, 왼쪽과 위아래의 것은 버리고, 오른쪽의 것은 높이마다 감은 수만 상자의 바로 오른쪽에 세운다.
 * 창이 수백 개인 긴 벽 하나를 방마다 통째로 견주면 방의 수의 제곱이 된다(점이 속인지는 오른쪽으로 그은 선이 만나는 토막으로 안다 — planarea.ts Cover)
 */
export function nearby(all: Segs | Mass, [x0, y0, x1, y1]: Box, out: Segs, [ox, oy]: P2 = [0, 0]): void {
  // 나눠 담아 둔 도형이면 걸친 토막만 본다. 오른쪽의 것은 상자의 오른쪽 변에서 물어 안다(98차)
  const segs = all instanceof Mass ? all.in([x0, y0, x1, y1]) : all;
  const turns: [y: number, way: number][] = [];
  for (let i = 0; i + 3 < segs.length; i += 4) {
    let [ax, ay, bx, by] = [segs[i]!, segs[i + 1]!, segs[i + 2]!, segs[i + 3]!];
    if (Math.max(ax, bx) < x0 || Math.max(ay, by) < y0 || Math.min(ay, by) > y1) continue;
    // 위아래에서 자른다
    const at = (y: number): number => ax + ((bx - ax) * (y - ay)) / (by - ay);
    if (ay !== by) {
      const [p, q] = [ay, by].map((y) => Math.min(y1, Math.max(y0, y))) as [number, number];
      [ax, bx, ay, by] = [p === ay ? ax : at(p), q === by ? bx : at(q), p, q];
    }
    /** 오른쪽으로 나간 몫 */
    const past = (p: number, q: number): void => void (p !== q && turns.push([Math.min(p, q), q > p ? 1 : -1], [Math.max(p, q), q > p ? -1 : 1]));
    if (Math.min(ax, bx) > x1) {
      past(ay, by);
      continue;
    }
    const on = (x: number): number => ay + ((by - ay) * (x - ax)) / (bx - ax);
    const [u, v] = [ax, bx].map((x) => Math.min(x1, Math.max(x0, x))) as [number, number];
    const [s, t] = [u === ax ? ay : on(u), v === bx ? by : on(v)];
    if (ax > x1) past(ay, s);
    if (bx > x1) past(t, by);
    if (u !== v || s !== t) out.push(u - ox, s - oy, v - ox, t - oy);
  }
  if (all instanceof Mass) {
    const stops = [y0, y1];
    for (let i = 0; i + 3 < segs.length; i += 4) {
      const [ax, ay, bx, by] = [segs[i]!, segs[i + 1]!, segs[i + 2]!, segs[i + 3]!];
      if (Math.max(ax, bx) < x1) continue;
      stops.push(ay, by);
      if (ax > x1 !== bx > x1) stops.push(ay + ((by - ay) * (x1 - ax)) / (bx - ax));
    }
    const on = [...new Set(stops)].filter((y) => y >= y0 && y <= y1).sort((a, b) => a - b);
    turns.length = 0;
    let was = 0;
    on.forEach((y, i) => {
      const now = i + 1 < on.length ? all.wind(x1, (y + on[i + 1]!) / 2) : 0;
      if (now !== was) turns.push([y, now - was]);
      was = now;
    });
  }
  turns.sort((a, b) => a[0] - b[0]);
  let [n, from] = [0, 0];
  for (const [y, way] of turns) {
    if (n && y > from) for (let k = Math.abs(n); k > 0; k--) out.push(x1 + 0.1 - ox, (n > 0 ? from : y) - oy, x1 + 0.1 - ox, (n > 0 ? y : from) - oy);
    [n, from] = [n + way, y];
  }
}

/** 고리 하나: 점이 어느 변에 붙었는지와, 두 점 사이를 돈 데의 넓이. 변을 나눠 담고 넓이를 앞에서부터 더해 두어, 기둥이 늘어선 긴 복도에서 자리마다 온 둘레를 돌지 않는다(98차) */
class Ring {
  private readonly n: number;
  private readonly near: Near;
  /** 처음부터 i번째 귀까지 돈 데의 넓이의 두 배(첫 귀에서 본 것) */
  private readonly swept: number[] = [0];
  constructor(private readonly loop: readonly number[]) {
    const n = (this.n = loop.length / 2);
    this.near = new Near(Array.from({ length: n }, (_, i) => [...this.at(i), ...this.at(i + 1)]).flat());
    for (let i = 0; i < 2 * n; i++) this.swept.push(this.swept[i]! + this.turn(this.at(i), this.at(i + 1)));
  }
  private at(i: number): P2 {
    return [this.loop[(i % this.n) * 2]!, this.loop[(i % this.n) * 2 + 1]!];
  }
  private turn(p: P2, q: P2): number {
    const [ox, oy] = [this.loop[0]!, this.loop[1]!];
    return (p[0] - ox) * (q[1] - oy) - (q[0] - ox) * (p[1] - oy);
  }
  /** 점이 붙은 변과 그 변에서의 자리(1 mm까지) */
  on(x: P2): [number, number] | null {
    let best: [number, number] | null = null;
    let near = 1e-3;
    for (const j of this.near.at([x[0] - near, x[1] - near, x[0] + near, x[1] + near])) {
      const i = j / 4;
      const [[ax, ay], [bx, by]] = [this.at(i), this.at(i + 1)];
      const t = Math.max(0, Math.min(1, ((x[0] - ax) * (bx - ax) + (x[1] - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1)));
      const d = Math.hypot(x[0] - ax - (bx - ax) * t, x[1] - ay - (by - ay) * t);
      if (d < near) [near, best] = [d, [i, t]];
    }
    return best;
  }
  /** 고리에서 p를 지나 q까지 돈 데의 넓이(반시계) */
  side(p: P2, q: P2): number | null {
    const [a, b] = [this.on(p), this.on(q)];
    if (!a || !b) return null;
    if (a[0] === b[0] && b[1] >= a[1]) return 0;
    const [from, to] = [a[0] + 1, b[0] <= a[0] ? b[0] + this.n : b[0]];
    return Math.abs(this.turn(p, this.at(from)) + this.swept[to]! - this.swept[from]! + this.turn(this.at(to), q) + this.turn(q, p)) / 2;
  }
}

/** 기둥에서 나가는 틈: a가 그 기둥에, b가 to에 붙는다(-1이면 벽). back은 건너편에서 본 것 */
interface Step extends Neck {
  to: number;
  back?: Step;
}

/** 방의 바닥(벽과 기둥을 뺀 것)에서 가장 좁은 데. solid가 null이면(벽이 없는 파일) 모든 변을 벽으로 본다. 5 m보다 넓거나 정할 수 없으면 null */
export function* tightest(floor: Segs, solid: Cover | null): Paced<Neck | null> {
  let best: Neck | null = null;
  const put = (n: Neck): void => void ((!best || n.w < best.w - 1e-6) && (best = n));
  /** p의 바깥(a에서 멀어지는 쪽)이 벽인지. 귀에서는 그 바깥이 벽의 옆면과 나란하므로 양옆으로도 조금 비켜 본다 */
  const hard = (p: P2, a: P2): boolean => {
    if (!solid) return true;
    const l = gap(a, p) || 1;
    const [x, y] = [(p[0] - a[0]) / l, (p[1] - a[1]) / l];
    return [0.01, 0.06].some((t) => [0, 5e-3, -5e-3].some((s) => solid.has(p[0] + x * t - y * s, p[1] + y * t + x * s)));
  };
  const patches = patchesOf(loopsIn(floor)).sort((a, b) => b.area - a.area);
  for (const patch of patches) {
    // 기구 뒤에 남은 조각은 방이 아니다
    if (patch.area < 0.2 * patches[0]!.area) break;
    yield;
    const sight = new Sight(patch.loops);
    const [outer, ...holes] = patch.loops;
    const size = areaOf(segsOf(outer!));
    const rim = new Ring(outer!);
    const rings = holes.map((h) => new Ring(h));
    const seats = new Seats(holes.map((h) => boxOf(h)));
    const loopOf = (p: P2): number => seats.at([p[0] - 1e-3, p[1] - 1e-3, p[0] + 1e-3, p[1] + 1e-3]).find((k) => rings[k]!.on(p)) ?? -1;
    const round = new Map<number, Step[]>();
    /** 두 점 사이에서 다른 것의 귀를 스치는지: 한 줄로 늘어선 기둥의 옆면을 따라 멀리 있는 것까지 이은 것은 틈이 아니다 */
    const grazes = ({ a, b, w }: Neck): boolean =>
      sight.near(boxOf([...a, ...b])).some((i) => {
        const [x, y] = [sight.edges[i]! - a[0], sight.edges[i + 1]! - a[1]];
        const [dx, dy] = [(b[0] - a[0]) / w, (b[1] - a[1]) / w];
        return Math.abs(x * dy - y * dx) < GRAZE && x * dx + y * dy > GRAZE && x * dx + y * dy < w - GRAZE;
      });
    const tie = (n: Neck, i: number, j: number): void => {
      if (i === j || grazes(n)) return;
      const [there, back]: Step[] = [{ ...n, to: j }, { a: n.b, b: n.a, w: n.w, to: i }] as [Step, Step];
      [there!.back, back!.back] = [back!, there!];
      for (const [k, s] of [[i, there], [j, back]] as const) if (k >= 0) round.get(k)?.push(s!) ?? round.set(k, [s!]);
    };
    for (const n of yield* necksIn(sight, WIDEST)) {
      if (!hard(n.a, n.b) || !hard(n.b, n.a)) continue;
      const [i, j] = [loopOf(n.a), loopOf(n.b)];
      if (i < 0 && j < 0) {
        const one = rim.side(n.a, n.b);
        if (one !== null && Math.min(one, size - one) >= n.w * n.w) put(n);
        continue;
      }
      tie(n, i, j);
    }
    const wide: Neck[] = [];
    const e = sight.edges;
    for (let i = 0; i < e.length; i += 4) {
      const [ax, ay, l] = [e[i]!, e[i + 1]!, Math.hypot(e[i + 2]! - e[i]!, e[i + 3]! - e[i + 1]!)];
      const [ux, uy] = [(e[i + 2]! - ax) / l, (e[i + 3]! - ay) / l];
      for (const j of sight.near(((b) => [b[0] - FAR, b[1] - FAR, b[2] + FAR, b[3] + FAR] as Box)(boxOf(e.slice(i, i + 4))))) {
        if (j <= i) continue;
        const [sx, sy, tx, ty] = [e[j]! - ax, e[j + 1]! - ay, e[j + 2]! - ax, e[j + 3]! - ay];
        const m = Math.hypot(tx - sx, ty - sy);
        if ((ux * (tx - sx) + uy * (ty - sy)) / m > -0.9999) continue;
        const [lo, hi] = [Math.max(0, ux * tx + uy * ty), Math.min(l, ux * sx + uy * sy)];
        const w = (ux * (sy + ty) - uy * (sx + tx)) / 2;
        if (hi - lo < 0.3 * w || w <= SAME || w > FAR) continue;
        const s = (lo + hi) / 2;
        const p: P2 = [ax + ux * s, ay + uy * s];
        const q: P2 = [p[0] - uy * w, p[1] + ux * w];
        if (!hard(p, q) || !hard(q, p) || !sight.sees(p, q)) continue;
        const [m0, m1] = [loopOf(p), loopOf(q)];
        if (m0 < 0 && m1 < 0) hi - lo >= w - 1e-3 ? put({ a: p, b: q, w }) : wide.push({ a: p, b: q, w });
        // 기둥의 옆면과 벽 사이
        else tie({ a: p, b: q, w }, m0, m1);
      }
    }
    // 벽에 닿은 틈에서 시작해, 기둥마다 들어온 쪽의 맞은편 틈으로 나가 다시 벽에 닿을 때까지. 이미 찾은 것보다 좁은 틈으로만 간다
    const starts = [...round].flatMap(([k, l]) => l.flatMap((first) => (first.to < 0 ? [{ first, k }] : []))).sort((p, q) => p.first.w - q.first.w);
    for (const { first, k } of starts) {
      if (best && first.w >= (best as Neck).w - 1e-6) break;
      yield;
      const o = first.b;
      const cross = (p: P2, q: P2): number => (p[0] - o[0]) * (q[1] - o[1]) - (q[0] - o[0]) * (p[1] - o[1]);
      /** 지나온 틈들과 그 가운데 가장 넓은 것, 그 길이 벽과 이루는 넓이의 두 배 */
      const open: { in: Step; at: number; most: Step; swept: number; path: readonly Step[] }[] = [{ in: first, at: k, most: first, swept: 0, path: [first] }];
      const been = new Set<Step>();
      while (open.length) {
        // 가장 좁은 것부터: 처음 닿은 것이 가장 좁다
        const [now] = open.splice(open.reduce((m, x, i) => (x.most.w < open[m]!.most.w ? i : m), 0), 1);
        const { in: was, at, most, swept, path } = now!;
        if (been.has(was)) continue;
        been.add(was);
        if (best && most.w >= (best as Neck).w - 1e-6) break;
        for (const s of round.get(at) ?? []) {
          if (((was.b[0] - was.a[0]) * (s.b[0] - s.a[0]) + (was.b[1] - was.a[1]) * (s.b[1] - s.a[1])) / (was.w * s.w) > -0.5) continue;
          const top = s.w > most.w ? s : most;
          const area = swept + cross(was.a, s.a) + cross(s.a, s.b);
          if (s.to >= 0) {
            open.push({ in: s.back!, at: s.to, most: top, swept: area, path: [...path, s.back!] });
            continue;
          }
          const side = rim.side(o, s.b);
          const one = side === null ? null : side - area / 2;
          // 기둥을 둘 넘게 거친 줄은 그 뒤의 깊이도 폭만큼은 되어야 하고(벽에 바짝 붙어 늘어선 기둥의 뒤는 지나가는 데가 아니다), 틈마다 줄을 따라야 한다(옆 줄로 건너갔다 돌아오면 그 사이의 칸을 두를 뿐이다)
          const long = path.length > 1 ? gap(o, s.b) : 0;
          const along = (t: Step, way: 1 | -1): boolean => ((t.b[0] - t.a[0]) * (s.b[0] - o[0]) + (t.b[1] - t.a[1]) * (s.b[1] - o[1])) * way >= t.w * long * 0.5;
          if (long && !(along(s, 1) && path.every((t) => along(t, -1)))) continue;
          const room = one === null ? Infinity : Math.min(one, size - one);
          const neck: Neck = { a: top.a, b: top.b, w: top.w };
          if (room >= neck.w * Math.max(neck.w, long)) put(neck);
          else if (room >= neck.w * neck.w && room > 0.3 * size && long * long <= size) wide.push(neck);
        }
      }
    }
    // 양 끝이 트인 짧은 데나, 방의 가운데를 짧은 쪽으로 가로지르는데 뒤가 얕은 줄뿐이면
    if (!best) for (const n of wide) put(n);
  }
  return best;
}
