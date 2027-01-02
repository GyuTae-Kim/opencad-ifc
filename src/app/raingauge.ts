/**
 * 기운 지붕과 바닥에 떨어진 물이 어디로 가는지 재는 셈(114차, 순수 — DOM 없음): 위에서 보이는 면들(평면과 둘레)과 드레인에서, 드레인과 가장자리마다 모이는 넓이와 아무 데로도 나가지 못하고 고이는 자리의 깊이와 부피. 면을 모으는 것은 rainjobs.ts, 표와 그림은 rainsheet.ts. 좌표는 장면의 m(원점 가까이로 옮긴 것).
 *
 * - 어림하지 않는다: 면을 흐르는 쪽으로 나란한 띠로 나눠, 띠마다 물이 나가는 변과 그 너머의 띠를 잇는다. 띠의 끝이 갈리는 데에서만 다시 나누므로 넓이가 그대로 선다. 넓이는 위에서 본 것이다
 * - 변에 닿은 물: 너머의 면이 이어지면 그리로 흐르고, 낮으면 떨어지고, 높으면(턱 · 파라펫 · 받침) 변을 따라 낮은 쪽으로 간다. 두 면이 마주 흐르는 골도 변을 따라 간다. 귀에서는 가장 가파른 쪽으로 간다. 트인 가장자리에서는 떨어지고, 드레인의 둘레에 닿으면 드레인으로 간다
 * - 수평인 골: 골을 따라 가까운 드레인으로 간다. 평평한 면: 나가는 데가 하나면 그리로 가고, 여럿이면 어디로 가는지 모른다고 한다(지어내지 않는다)
 * - 고이는 자리: 나갈 데가 없는 가장 낮은 자리에서 물이 차올라 가장 낮은 넘는 자리까지다. 넘는 자리는 턱과 파라펫의 윗면까지 본다. 이웃한 웅덩이가 그 전에 만나면 하나다. 찬 뒤에 넘친 물이 가는 데도 함께 준다. 깊이가 1 mm가 안 되는 것은 세지 않는다
 * - 폭이 1 cm가 안 되는 띠는 온 띠에서 곁의 면을 늘인 것과 높이가 1 mm 안이면 그 면의 것으로 본다: 기운 켜의 얇은 끝에서 밑의 판이 실처럼 드러난 것이다
 * - 높이가 1 mm 안에서 다른 두 면은 이어진 것이다. 물이 스미거나 마르는 것, 흐르는 물의 두께와 빠르기는 보지 않는다
 * - 틈: 두 판의 가장자리가 gap 안으로 마주 보면 그 사이를 이어진 것으로 메운다. 1 mm 안의 틈은 그림의 오차로 보고 언제나 메운다. 메우지 않은 틈으로는 물이 빠진다
 * - 결정(2026-12-27): 1 mm · 0.5 mm 안의 귀를 한 점으로 보는 것 · 가장자리의 10 cm 안에 다른 판이 있으면 틈이라고 부르는 것은 스스로 정했다
 * - 일의 양: 면마다 (둘레의 귀의 수)², 띠마다 닿은 띠의 수, 귀의 수 × 로그
 */
import type { Plane } from './checkmath';
import { patchesOf } from './areagauge';
import { areaOf, Cover, lengthOf, loopsIn, Mass, outlineOf, segsOf, type Segs } from './planarea';
import type { Paced } from './plancut';
import { boxOf, Seats, type Box } from './shelf';

export type P2 = [number, number];
export interface RainFace {
  tag: string;
  plane: Plane;
  segs: Segs;
  /** 판이 아니라 물을 막는 것(파라펫 · 벽 · 받침)의 윗면. 넓이에 넣지 않는다 */
  block?: true;
  /** 틈을 메운 것 */
  joint?: true;
}
export interface RainSite {
  faces: readonly RainFace[];
  /** 드레인마다 위에서 본 둘레 */
  drains: readonly Segs[];
  /** 건물의 안: 거기 닿은 변은 벽이다 */
  indoors: Segs;
  /** 이 폭까지의 틈은 메운 것으로 본다(m) */
  gap: number;
}
/** 물이 가는 데: 드레인의 차례(0부터)이거나 가장자리 · 판 사이의 틈 · 어디인지 모름(평평한 자리) · 나갈 데 없음 */
export type Sink = number | 'edge' | 'gap' | 'level' | 'none';
export interface RainPiece {
  /** faces의 차례 */
  face: number;
  to: Sink;
  /** 고였다가 넘어가면 그 웅덩이의 차례 */
  pond?: number;
  /** 어디인지 모르면 갈 수 있는 데들 */
  among?: Sink[];
  segs: Segs;
  area: number;
}
export interface RainPond {
  /** 찬 물의 높이. 나갈 데가 없으면 없다 */
  level?: number;
  depth: number;
  area: number;
  volume: number;
  /** 가장 깊은 자리 */
  at: P2;
  to: Sink;
  parts: Segs[];
}
export interface RainFound {
  faces: readonly RainFace[];
  pieces: RainPiece[];
  ponds: RainPond[];
}

const SNAP = 5e-4;
const STEP = 1e-3;
const DEEP = 1e-3;
const NEAR = 0.1;
const TINY = 1e-9;
/** 높이의 차이가 없는 것인지: 끝자리의 반올림보다 넉넉한 차이 */
const even = (dz: number, long: number): boolean => Math.abs(dz) < 2e-5 + 2e-5 * long;

/** 물이 가는 데의 번호: 드레인은 0부터, 음수는 정해진 것, 웅덩이의 바닥은 PIT에서 묶음의 차례를 뺀 것 */
const [EDGE, GAP, LEVEL, CLOSED, NONE, LOOP] = [-1, -2, -3, -4, -5, -6];
const PIT = -100;
const named = (d: number): Sink => (d >= 0 ? d : d === EDGE ? 'edge' : d === GAP ? 'gap' : d === NONE ? 'none' : 'level');
/** [첫 자리, 끝 자리, 가는 데]: 자리는 변을 따라 0에서 1, 띠에서는 s */
type Bit = [number, number, number];

class Union {
  private readonly up: number[] = [];
  find(i: number): number {
    while (this.up[i] !== undefined && this.up[i] !== i) i = this.up[i] = this.up[this.up[i]!] ?? this.up[i]!;
    return i;
  }
  join(a: number, b: number): void {
    const [p, q] = [this.find(a), this.find(b)];
    if (p !== q) this.up[Math.max(p, q)] = Math.min(p, q);
  }
}
/** 가장 작은 것부터 꺼내는 더미 */
class Heap {
  private readonly list: [number, number, number, number][] = [];
  get size(): number {
    return this.list.length;
  }
  put(x: [number, number, number, number]): void {
    const l = this.list;
    let i = l.push(x) - 1;
    while (i) {
      const p = (i - 1) >> 1;
      if (l[p]![0] <= x[0]) break;
      [l[i], i] = [l[p]!, p];
    }
    l[i] = x;
  }
  take(): [number, number, number, number] {
    const l = this.list;
    const top = l[0]!;
    const x = l.pop()!;
    if (l.length) {
      let i = 0;
      for (;;) {
        let k = 2 * i + 1;
        if (k >= l.length) break;
        if (k + 1 < l.length && l[k + 1]![0] < l[k]![0]) k++;
        if (l[k]![0] >= x[0]) break;
        [l[i], i] = [l[k]!, k];
      }
      l[i] = x;
    }
    return top;
  }
}

/** 면들의 변을 서로의 귀에서 나눠 짝지은 것. 변은 속을 왼쪽에 두고 간다 */
interface Mesh {
  xs: number[];
  ys: number[];
  /** 변마다 두 귀와 면과 맞은편 변(없으면 -1) */
  from: number[];
  to: number[];
  face: number[];
  twin: number[];
  of: number[][];
}
const heightAt = (p: Plane, x: number, y: number): number => p[0] * x + p[1] * y + p[2];

function* meshOf(faces: readonly RainFace[]): Paced<Mesh> {
  const [xs, ys]: [number[], number[]] = [[], []];
  const fine = new Map<string, number[]>();
  const coarse = new Map<string, number[]>();
  const size = 0.5;
  const bin = (map: Map<string, number[]>, k: string, i: number): void => void (map.get(k)?.push(i) ?? map.set(k, [i]));
  const add = (x: number, y: number): number => {
    const i = xs.push(x) - 1;
    ys.push(y);
    bin(fine, `${Math.floor(x / SNAP)},${Math.floor(y / SNAP)}`, i);
    bin(coarse, `${Math.floor(x / size)},${Math.floor(y / size)}`, i);
    return i;
  };
  const spot = (x: number, y: number): number => {
    const [a, b] = [Math.floor(x / SNAP), Math.floor(y / SNAP)];
    for (let i = a - 1; i <= a + 1; i++) for (let j = b - 1; j <= b + 1; j++) for (const k of fine.get(`${i},${j}`) ?? []) if (Math.hypot(xs[k]! - x, ys[k]! - y) < SNAP) return k;
    return add(x, y);
  };
  const raw = faces.map(({ segs }) => Array.from({ length: segs.length / 4 }, (_, i): [number, number] => [spot(segs[i * 4]!, segs[i * 4 + 1]!), spot(segs[i * 4 + 2]!, segs[i * 4 + 3]!)]));
  /** 변 위에 놓인 귀들에서 나눈다 */
  const path = (a: number, b: number): number[] => {
    const [ax, ay, dx, dy] = [xs[a]!, ys[a]!, xs[b]! - xs[a]!, ys[b]! - ys[a]!];
    const long = Math.hypot(dx, dy);
    if (long < TINY) return [];
    const on: [number, number][] = [];
    const look = (i: number): void => {
      if (i === a || i === b) return;
      const [px, py] = [xs[i]! - ax, ys[i]! - ay];
      const s = (px * dx + py * dy) / long;
      if (s > 0 && s < long && Math.abs(dx * py - dy * px) / long <= SNAP) on.push([s, i]);
    };
    if (long > size * xs.length) xs.forEach((_, i) => look(i));
    else {
      const [x0, x1] = [Math.min(ax, ax + dx) - SNAP, Math.max(ax, ax + dx) + SNAP];
      for (let cx = Math.floor(x0 / size); cx <= Math.floor(x1 / size); cx++) {
        const [p, q] = Math.abs(dx) < TINY ? [0, 1] : [cx * size - SNAP, (cx + 1) * size + SNAP].map((x) => Math.min(1, Math.max(0, (x - ax) / dx))) as [number, number];
        const [y0, y1] = [Math.min(ay + dy * p, ay + dy * q) - SNAP, Math.max(ay + dy * p, ay + dy * q) + SNAP];
        for (let cy = Math.floor(y0 / size); cy <= Math.floor(y1 / size); cy++) for (const i of coarse.get(`${cx},${cy}`) ?? []) look(i);
      }
    }
    return [a, ...on.sort((p, q) => p[0] - q[0]).map((p) => p[1]), b];
  };
  const mesh: Mesh = { xs, ys, from: [], to: [], face: [], twin: [], of: [] };
  let list: [number, number][][] = [];
  for (const own of raw) {
    yield;
    // 같은 변을 두 쪽으로 지나는 것(폭이 없는 띠)은 지운다
    const count = new Map<string, { a: number; b: number; n: number }>();
    for (const [a, b] of own) ((l) => l.slice(1).forEach((q, i) => ((p) => {
      if (p === q) return;
      const [lo, hi] = p < q ? [p, q] : [q, p];
      const e = count.get(`${lo},${hi}`) ?? { a: lo, b: hi, n: 0 };
      e.n += p === lo ? 1 : -1;
      count.set(`${lo},${hi}`, e);
    })(l[i]!)))(path(a, b));
    list.push([...count.values()].flatMap(({ a, b, n }): [number, number][] => (n > 0 ? [[a, b]] : n < 0 ? [[b, a]] : [])));
  }
  const pairs = (): Map<string, number[]> => {
    const by = new Map<string, number[]>();
    list.forEach((own, f) => own.forEach(([a, b]) => ((k) => by.get(k)?.push(f) ?? by.set(k, [f]))(a < b ? `${a},${b}` : `${b},${a}`)));
    return by;
  };
  // 두 면의 높낮이가 뒤바뀌는 데에서 나눈다
  const splits = new Map<string, number>();
  for (const [k, fs] of pairs()) {
    if (fs.length !== 2) continue;
    const [a, b] = k.split(',').map(Number) as [number, number];
    const [d, e] = [a, b].map((v) => heightAt(faces[fs[0]!]!.plane, xs[v]!, ys[v]!) - heightAt(faces[fs[1]!]!.plane, xs[v]!, ys[v]!)) as [number, number];
    if (d * e < 0 && Math.max(Math.abs(d), Math.abs(e)) > STEP) ((t) => t > 1e-3 && t < 1 - 1e-3 && splits.set(k, add(xs[a]! + (xs[b]! - xs[a]!) * t, ys[a]! + (ys[b]! - ys[a]!) * t)))(d / (d - e));
  }
  if (splits.size) list = list.map((own) => own.flatMap(([a, b]): [number, number][] => ((m) => (m === undefined ? [[a, b]] : [[a, m], [m, b]]))(splits.get(a < b ? `${a},${b}` : `${b},${a}`))));
  const at = new Map<string, number>();
  list.forEach((own, f) => mesh.of.push(own.map(([a, b]) => {
    const e = mesh.from.push(a) - 1;
    mesh.to.push(b);
    mesh.face.push(f);
    mesh.twin.push(-1);
    const other = at.get(`${b},${a}`);
    if (other !== undefined && mesh.twin[other] === -1) (mesh.twin[e] = other), (mesh.twin[other] = e);
    at.set(`${a},${b}`, e);
    return e;
  })));
  return mesh;
}

/** 흐르는 쪽으로 나란한 띠 하나: 들어오는 변과 나가는 변. s는 흐르는 쪽에 직각으로 잰 자리 */
interface Strip {
  face: number;
  s0: number;
  s1: number;
  in: number;
  out: number;
  /** 두 끝에서 들어오는 데와 나가는 데의 t(흐르는 쪽으로 잰 자리) */
  t: [in0: number, in1: number, out0: number, out1: number];
  to?: Bit[];
}

export function* gaugeRain({ faces: given, drains, indoors, gap }: RainSite): Paced<RainFound | null> {
  // ───────── 면을 나눈다 ─────────
  const seats = new Seats(drains.map((d) => boxOf(d)));
  const [inner, edge] = [new Mass(indoors), indoors.length ? boxOf(indoors) : null];
  let faces: RainFace[] = [];
  for (const f of given) {
    yield;
    const box = boxOf(f.segs);
    const near = !!edge && edge[0] < box[2] && edge[2] > box[0] && edge[1] < box[3] && edge[3] > box[1];
    const segs: Segs | null = near ? yield* outlineOf([f.segs, inner], (has) => has(0) && !has(1)) : f.segs;
    if (!segs) return null;
    if (segs.length) faces.push({ ...f, segs });
  }
  // 실 같은 띠는 드레인을 빼기 앞에서 본다: 드레인 곁에 남은 작은 조각은 켜의 얇은 끝이 아니다. 뺀 뒤에 보면 그 조각이 곁의 면을 따라가, 비킨 드레인의 넘는 자리가 1 mm 안에서 낮아졌다(132차)
  if (threads(faces)) {
    faces = faces.flatMap((f) => parted(f));
    settled(faces, yield* meshOf(faces));
  }
  for (const [i, f] of faces.entries()) {
    // 곁의 드레인만: 면마다 모든 드레인을 빼면 일이 면의 수 × 드레인의 수가 된다
    const holes = seats.at(boxOf(f.segs)).flatMap((k) => drains[k]!);
    if (!holes.length) continue;
    yield;
    const segs: Segs | null = yield* outlineOf([f.segs, holes], (has) => has(0) && !has(1));
    if (!segs) return null;
    faces[i] = { ...f, segs };
  }
  faces = faces.filter((f) => f.segs.length);
  let mesh = yield* meshOf(faces);
  const inside = new Cover(indoors);
  const wells = drains.map((d) => new Cover(d));
  const middle = (m: Mesh, e: number, by: number): P2 => {
    const [ax, ay, bx, by_] = [m.xs[m.from[e]!]!, m.ys[m.from[e]!]!, m.xs[m.to[e]!]!, m.ys[m.to[e]!]!];
    const l = Math.hypot(bx - ax, by_ - ay) || 1;
    return [(ax + bx) / 2 + ((by_ - ay) / l) * by, (ay + by_) / 2 - ((bx - ax) / l) * by];
  };
  /** 맞은편 면이 없는 변의 너머 */
  const beyond = (m: Mesh, e: number): number => {
    const [x, y] = middle(m, e, 2e-3);
    const well = seats.at([x, y, x, y]).find((k) => wells[k]!.has(x, y));
    return well ?? (indoors.length && inside.has(x, y) ? CLOSED : EDGE);
  };
  const reach = Math.max(gap, STEP);
  const joints = jointsIn(mesh, faces, mesh.twin.flatMap((t, e) => (t < 0 && beyond(mesh, e) === EDGE ? [e] : [])), reach);
  if (joints.length) {
    faces.push(...joints);
    mesh = yield* meshOf(faces);
  }
  const { xs, ys, from, to, face, twin, of } = mesh;
  const count = from.length;
  const code = Array.from({ length: count }, (_, e) => (twin[e]! < 0 ? beyond(mesh, e) : NONE));
  const open = code.flatMap((c, e) => (c === EDGE ? [e] : []));
  // 틈의 이름: 트인 변의 10 cm 안에 다른 판의 변이 마주 본다. 메운 틈이 만나는 작은 구멍은 막힌 것이다
  const facing = new Seats(open.map((e) => boxOf([xs[from[e]!]!, ys[from[e]!]!, xs[to[e]!]!, ys[to[e]!]!])));
  const bridged = new Set(from.flatMap((_, e) => (faces[face[e]!]!.joint ? [from[e]!, to[e]!] : [])));
  for (const e of open) {
    if (faces[face[e]!]!.joint || (bridged.size && Math.hypot(xs[to[e]!]! - xs[from[e]!]!, ys[to[e]!]! - ys[from[e]!]!) < 1.5 * reach && bridged.has(from[e]!) && bridged.has(to[e]!))) {
      code[e] = CLOSED;
      continue;
    }
    const [p, q] = [middle(mesh, e, 0), middle(mesh, e, NEAR)];
    if (facing.at(boxOf([...p, ...q])).some((i) => open[i] !== e && crosses(p, q, open[i]!, mesh))) code[e] = GAP;
  }

  // ───────── 귀와 높이 ─────────
  const zOf = (f: number, v: number): number => heightAt(faces[f]!.plane, xs[v]!, ys[v]!);
  const corners = new Map<string, number>();
  const where: { f: number; v: number }[] = [];
  const corner = (f: number, v: number): number => ((k) => corners.get(k) ?? (corners.set(k, where.length), where.push({ f, v }) - 1))(`${f},${v}`);
  const [head, tail] = [from.map((v, e) => corner(face[e]!, v)), to.map((v, e) => corner(face[e]!, v))];
  const same = new Union();
  for (let e = 0; e < count; e++) {
    const o = twin[e]!;
    if (o < e) continue;
    for (const [c, d] of [[head[e]!, tail[o]!], [tail[e]!, head[o]!]] as const) if (Math.abs(zOf(where[c]!.f, where[c]!.v) - zOf(where[d]!.f, where[d]!.v)) <= STEP) same.join(c, d);
  }
  const nodeOf = where.map((_, c) => same.find(c));
  const [sum, many] = [new Map<number, number>(), new Map<number, number>()];
  where.forEach(({ f, v }, c) => ((n) => (sum.set(n, (sum.get(n) ?? 0) + zOf(f, v)), many.set(n, (many.get(n) ?? 0) + 1)))(nodeOf[c]!));
  const z = (n: number): number => sum.get(n)! / many.get(n)!;
  const [a, b] = [head.map((c) => nodeOf[c]!), tail.map((c) => nodeOf[c]!)];
  const long = from.map((v, e) => Math.hypot(xs[to[e]!]! - xs[v]!, ys[to[e]!]! - ys[v]!));
  const flat = faces.map(({ plane }) => !plane[0] && !plane[1]);
  const way = faces.map(({ plane: [p, q] }): P2 => ((l) => (l ? [0 - p / l, 0 - q / l] : [0, 0]))(Math.hypot(p, q)));
  /** 수평인 변: 그 면의 평면에서 본다. 귀의 높이는 1 mm 안에서 다른 두 면의 가운데 값이라, 그것으로 보면 수평인 골이 판의 경계에서 끊긴다. 메운 틈을 건너는 변은 1 mm 안이면 이어진 것이다(114차 검토) */
  const still = from.map((v, e) => ((f) => flat[f]! || ((dz) => even(dz, long[e]!) || (!!faces[f]!.joint && Math.abs(dz) <= STEP))(zOf(f, v) - zOf(f, to[e]!)))(face[e]!));
  /** 높이가 같은 채로 이어진 귀들 */
  const levels = new Union();
  for (let e = 0; e < count; e++) if (still[e]) levels.join(a[e]!, b[e]!);
  of.forEach((own, f) => flat[f] && own.forEach((e) => levels.join(a[own[0]!]!, a[e]!)));
  const edgesAt = new Map<number, number[]>();
  for (let e = 0; e < count; e++) for (const n of new Set([a[e]!, b[e]!])) edgesAt.get(n)?.push(e) ?? edgesAt.set(n, [e]);

  // ───────── 띠 ─────────
  const strips: Strip[] = [];
  /** 변으로 들어오는 띠들, 귀에서 시작하는 띠들 */
  const entering = new Map<number, Strip[]>();
  const starts = new Map<number, { strip: Strip; last: boolean }[]>();
  for (const [f, own] of of.entries()) {
    if (flat[f]) continue;
    yield;
    const d = way[f]!;
    const [s, t] = [(v: number): number => ys[v]! * d[0] - xs[v]! * d[1], (v: number): number => xs[v]! * d[0] + ys[v]! * d[1]];
    const cuts = [...new Set(own.map((e) => s(from[e]!)))].sort((p, q) => p - q).filter((v, i, l) => !i || v - l[i - 1]! > 1e-9);
    const list = own.map((e) => ({ e, s0: Math.min(s(from[e]!), s(to[e]!)), s1: Math.max(s(from[e]!), s(to[e]!)) })).sort((p, q) => p.s0 - q.s0);
    const on = (e: number, v: number): number => ((s0, s1, t0, t1) => t0 + ((t1 - t0) * (v - s0)) / (s1 - s0))(s(from[e]!), s(to[e]!), t(from[e]!), t(to[e]!));
    let live: typeof list = [];
    let next = 0;
    for (let i = 1; i < cuts.length; i++) {
      const [s0, s1] = [cuts[i - 1]!, cuts[i]!];
      const mid = (s0 + s1) / 2;
      while (next < list.length && list[next]!.s0 < mid) live.push(list[next++]!);
      live = live.filter((x) => x.s1 > mid);
      if (s1 - s0 < 1e-7) continue;
      const hit = live.map(({ e }) => ({ e, t: on(e, mid) })).sort((p, q) => p.t - q.t);
      for (let k = 0; k + 1 < hit.length; k += 2) {
        const [p, q] = [hit[k]!.e, hit[k + 1]!.e];
        const strip: Strip = { face: f, s0, s1, in: p, out: q, t: [on(p, s0), on(p, s1), on(q, s0), on(q, s1)] };
        strips.push(strip);
        entering.get(p)?.push(strip) ?? entering.set(p, [strip]);
        for (const v of [from[p]!, to[p]!]) {
          const last = Math.abs(s(v) - s1) < 1e-6;
          // 귀에서 길이가 없는 띠는 거기서 흘러가는 것이 아니다: 수평인 골의 귀에서 그 골로 되돌아올 뿐이다(114차 검토 — 그 귀를 나가는 데로 세어, 메운 틈에서 드레인까지의 거리를 0부터 다시 쟀다)
          const run = last ? strip.t[3] - strip.t[1] : strip.t[2] - strip.t[0];
          const fall = run * steep(faces[f]!.plane);
          // 1 mm 안에서 어긋난 두 판을 메운 좁은 면도 이어진 것이다: 가파르다고 나가는 데로 세면 골의 거리를 드레인이 아니라 이음에서 잰다(131차)
          if (even(fall, run) || (faces[f]!.joint && Math.abs(fall) <= STEP)) continue;
          if (last || Math.abs(s(v) - s0) < 1e-6) ((n) => starts.get(n)?.push({ strip, last }) ?? starts.set(n, [{ strip, last }]))(nodeOf[corner(f, v)]!);
        }
      }
    }
  }
  /** 띠의 s에서 변을 따라 잰 자리로 */
  const along = (e: number, s: number): number => {
    const d = way[face[e]!]!;
    const [p, q] = [from[e]!, to[e]!].map((v) => ys[v]! * d[0] - xs[v]! * d[1]) as [number, number];
    return Math.min(1, Math.max(0, (s - p) / (q - p)));
  };

  // ───────── 어디로 가는지 ─────────
  const leaving = new Map<number, Bit[] | null>();
  const arriving = new Map<number, Bit[]>();
  const nodes = new Map<number, number>();
  const busy = new Set<string>();
  /** 되돌아온 셈은 끊는다(높이의 반올림으로 생긴 실 같은 띠가 온 데로 되돌아간다). 끊은 것이 아직 도는 동안의 답은 반쪽이라 기억하지 않는다 */
  const torn = new Set<string>();
  const guard = <T>(key: string, stuck: T, run: () => T): T => {
    if (busy.has(key)) return torn.add(key), stuck;
    busy.add(key);
    const out = run();
    busy.delete(key);
    torn.delete(key);
    return out;
  };
  const stripTo = (x: Strip): Bit[] => {
    const out = x.to ?? stripFrom(x);
    if (!torn.size) x.to = out;
    return out;
  };
  const stripFrom = (x: Strip): Bit[] => guard(`s${x.s0},${x.face},${x.in}`, [[x.s0, x.s1, LOOP]], () => {
    const [l0, l1] = [along(x.out, x.s0), along(x.out, x.s1)];
    const back = l1 < l0;
    const [lo, hi] = back ? [l1, l0] : [l0, l1];
    const sAt = (l: number): number => x.s0 + ((x.s1 - x.s0) * (l - l0)) / (l1 - l0 || 1);
    const bits = edgeTo(x.out).flatMap(([p, q, d]): Bit[] => ((u, v) => (v - u > TINY ? [back ? [sAt(v), sAt(u), d] : [sAt(u), sAt(v), d]] : []))(Math.max(p, lo), Math.min(q, hi)));
    return joined(bits.length ? bits : [[x.s0, x.s1, edgeTo(x.out)[0]?.[2] ?? LEVEL]]);
  });
  /** 변 너머로 나가는 물. 나가지 못하고 변을 따라가야 하면 null */
  function leave(e: number): Bit[] | null {
    if (leaving.has(e)) return leaving.get(e)!;
    const o = twin[e]!;
    const out = ((): Bit[] | null => {
      if (o < 0) return code[e] === CLOSED ? null : [[0, 1, code[e]!]];
      const [f, g] = [face[e]!, face[o]!];
      const drop = (zOf(f, from[e]!) + zOf(f, to[e]!) - zOf(g, from[e]!) - zOf(g, to[e]!)) / 2;
      if (drop < 0 - STEP) return null;
      if (flat[g]) return flat[f] && drop <= STEP ? null : [[0, 1, pool(a[o]!)]];
      const own = entering.get(o);
      if (!own) return drop > STEP ? walk(o).map(([p, q, d]): Bit => [1 - q, 1 - p, d]).reverse() : null;
      return joined(own.flatMap((x) => stripTo(x).map(([p, q, d]): Bit => ((u, v) => [Math.min(u, v), Math.max(u, v), d])(1 - along(o, p), 1 - along(o, q)))).sort((p, q) => p[0] - q[0]));
    })();
    if (!torn.size) leaving.set(e, out);
    return out;
  }
  /** 변을 따라 낮은 쪽으로 */
  function walk(e: number): Bit[] {
    const [p, q] = [a[e]!, b[e]!];
    if (levels.find(p) !== levels.find(q)) return [[0, 1, nodeTo(z(p) < z(q) ? p : q)]];
    const { near, all } = poolOf(p);
    const [u, v] = [near?.get(p), near?.get(q)];
    if (all !== undefined || !u || !v) return [[0, 1, all ?? LEVEL]];
    const t = Math.min(1, Math.max(0, (v.d - u.d + long[e]!) / (2 * long[e]!)));
    return joined([[0, t, u.to], [t, 1, v.to]].filter((x) => x[1]! - x[0]! > TINY) as Bit[]);
  }
  function edgeTo(e: number): Bit[] {
    const out = arriving.get(e) ?? guard(`e${e}`, [[0, 1, LOOP]], () => leave(e) ?? walk(e));
    if (!torn.size) arriving.set(e, out);
    return out;
  }
  /** 귀에 닿은 물이 내려가는 데. 가파른 쪽부터 보고, 온 데로 되돌아가거나 not인 쪽은 뺀다. 더 낮은 데가 없으면 undefined */
  function down(n: number, not: (to: number) => boolean = () => false): number | undefined {
    const at = edgesAt.get(n)!;
    const well = at.find((e) => code[e]! >= 0);
    if (well !== undefined) return code[well]!;
    const ways: { slope: number; to: () => number }[] = [];
    const offer = (slope: number, go: () => number): void => void (slope > 1e-7 && ways.push({ slope, to: go }));
    for (const { strip, last } of starts.get(n) ?? []) offer(steep(faces[strip.face]!.plane), () => ((l) => l[last ? l.length - 1 : 0]![2])(stripTo(strip)));
    const brinks: (() => number)[] = [];
    for (const e of at) {
      const f = face[e]!;
      const here = a[e] === n ? from[e]! : to[e]!;
      const o = twin[e]!;
      const over = o >= 0 ? nodeOf[corner(face[o]!, here)]! : -1;
      const falls = o < 0 ? code[e] === EDGE || code[e] === GAP : z(over) < z(n) - STEP;
      const go = (): number => (o < 0 ? code[e]! : nodeTo(over));
      if (falls) brinks.push(go);
      if (!flat[f] && falls) {
        // 흐르는 쪽이 이 변을 넘어가면 떨어진다
        const [nx, ny] = [(ys[to[e]!]! - ys[from[e]!]!) / long[e]!, (xs[from[e]!]! - xs[to[e]!]!) / long[e]!];
        if (way[f]![0] * nx + way[f]![1] * ny > 1e-9) offer(steep(faces[f]!.plane), go);
      }
      const far = a[e] === n ? b[e]! : a[e]!;
      if (far !== n && levels.find(far) !== levels.find(n) && z(far) < z(n)) offer((z(n) - z(far)) / long[e]!, () => nodeTo(far));
    }
    for (const to of [...ways.sort((p, q) => q.slope - p.slope).map((x) => x.to), ...brinks]) {
      const d = to();
      if (d !== LOOP && !not(d)) return d;
    }
    return undefined;
  }
  interface Pool {
    /** 모두 한 데로 가면 그것 */
    all?: number;
    /** 수평인 골이면 귀마다 가까운 나가는 데와 거리 */
    near?: Map<number, { d: number; to: number }>;
    among?: number[];
  }
  const pools = new Map<number, Pool>();
  const members = new Map<number, number[]>();
  for (const n of edgesAt.keys()) ((c) => members.get(c)?.push(n) ?? members.set(c, [n]))(levels.find(n));
  const plates = new Map<number, number[]>();
  of.forEach((own, f) => flat[f] && own.length && ((c) => plates.get(c)?.push(f) ?? plates.set(c, [f]))(levels.find(a[own[0]!]!)));
  /** 높이가 같은 채로 이어진 데에서 물이 나가는 데들 */
  function poolOf(n: number): Pool {
    const c = levels.find(n);
    const was = pools.get(c);
    if (was) return was;
    const now = guard<Pool>(`p${c}`, { all: LOOP }, () => {
      const own = members.get(c)!;
      const outs = own.flatMap((m) => ((to) => (to === undefined ? [] : [{ m, to }]))(down(m)));
      const lies = plates.get(c) ?? [];
      const ways = new Set([...outs.map((o) => o.to), ...lies.flatMap((f) => of[f]!.flatMap((e) => (leave(e) ?? []).map((x) => x[2])))]);
      // 되돌아온 것은 새로 나가는 데가 아니다
      ways.delete(LOOP);
      const made: Pool = !ways.size ? { all: PIT - c } : ways.size === 1 ? { all: [...ways][0]! } : lies.length ? { all: LEVEL, among: [...ways] } : { near: nearest(outs.filter((o) => o.to !== LOOP)) };
      return made;
    });
    if (!torn.size) pools.set(c, now);
    return now;
  }
  const nearest = (outs: readonly { m: number; to: number }[]): Map<number, { d: number; to: number }> => {
    const out = new Map<number, { d: number; to: number }>();
    const heap = new Heap();
    for (const { m, to } of outs) heap.put([0, m, to, 0]);
    while (heap.size) {
      const [d, m, to] = heap.take();
      if (out.has(m)) continue;
      out.set(m, { d, to });
      for (const e of edgesAt.get(m)!) ((far) => far !== m && still[e] && heap.put([d + long[e]!, far, to, 0]))(a[e] === m ? b[e]! : a[e]!);
    }
    return out;
  };
  function pool(n: number): number {
    const { all, near } = poolOf(n);
    return all ?? near?.get(n)?.to ?? LEVEL;
  }
  function nodeTo(n: number): number {
    const out = nodes.get(n) ?? guard(`n${n}`, LOOP, () => pool(n));
    if (!torn.size) nodes.set(n, out);
    return out;
  }
  // 낮은 데부터 셈해 두면 되부르는 깊이가 얕다
  let work = 0;
  for (const n of [...edgesAt.keys()].sort((p, q) => z(p) - z(q))) {
    if (!(++work & 0x3f)) yield;
    nodeTo(n);
  }
  for (const x of [...strips].sort((p, q) => Math.min(z(a[p.out]!), z(b[p.out]!)) - Math.min(z(a[q.out]!), z(b[q.out]!)))) {
    if (!(++work & 0x3f)) yield;
    stripTo(x);
  }

  // ───────── 차오르는 높이 ─────────
  const links = new Map<number, { to: number; cost: number }[]>();
  const link = (p: number, q: number, cost: number): void => {
    if (p === q) return;
    for (const [u, v] of [[p, q], [q, p]] as const) links.get(u)?.push({ to: v, cost }) ?? links.set(u, [{ to: v, cost }]);
  };
  const heap = new Heap();
  for (let e = 0; e < count; e++) {
    link(a[e]!, b[e]!, Math.max(z(a[e]!), z(b[e]!)));
    const o = twin[e]!;
    if (o > e) for (const [p, q] of [[a[e]!, b[o]!], [b[e]!, a[o]!]] as const) link(p, q, Math.max(z(p), z(q)));
    if (o < 0 && code[e] !== CLOSED) for (const n of [a[e]!, b[e]!]) heap.put([z(n), n, code[e]!, z(n)]);
  }
  for (const [n, list] of starts) for (const { strip: { out } } of list) link(n, z(a[out]!) < z(b[out]!) ? a[out]! : b[out]!, z(n));
  of.forEach((own, f) => flat[f] && own.forEach((e) => link(a[own[0]!]!, a[e]!, z(a[e]!))));
  /** 귀마다 차는 높이와, 넘쳐 가는 쪽: 다음 귀이거나 나가는 데(out). 더미에는 귀를 1e9를 더해 담는다 */
  const full = new Map<number, { w: number; next: number; out?: number }>();
  while (heap.size) {
    const [w, n, next] = heap.take();
    if (full.has(n)) continue;
    full.set(n, next >= 1e9 ? { w, next: next - 1e9 } : { w, next: -1, out: next });
    for (const { to: m, cost } of links.get(n) ?? []) if (!full.has(m)) heap.put([Math.max(w, cost, z(m)), m, n + 1e9, cost]);
    if (!(++work & 0xff)) yield;
  }
  const wet = (n: number): number => full.get(n)?.w ?? Infinity;
  const joinedPonds = new Union();
  for (const [n, list] of links) for (const { to: m, cost } of list) if (cost < Math.min(wet(n), wet(m)) - 1e-7) joinedPonds.join(n, m);
  const ponds: RainPond[] = [];
  const lows: number[] = [];
  const pondOf = new Map<number, number>();
  for (const [n, [e]] of edgesAt) {
    const w = wet(n);
    if (!(w - z(n) > 1e-6)) continue;
    const root = joinedPonds.find(n);
    const i = pondOf.get(root) ?? ponds.push({ ...(Number.isFinite(w) ? { level: w } : {}), depth: 0, area: 0, volume: 0, at: [0, 0], to: 'none', parts: [] }) - 1;
    pondOf.set(root, i);
    if (z(n) >= (lows[i] ?? Infinity)) continue;
    const v = a[e!] === n ? from[e!]! : to[e!]!;
    Object.assign(ponds[i]!, { at: [xs[v]!, ys[v]!], ...(Number.isFinite(w) ? { depth: w - z(n) } : {}) });
    lows[i] = z(n);
  }
  const pondAt = (d: number): number | undefined => (d > PIT ? undefined : pondOf.get(joinedPonds.find(members.get(PIT - d)![0]!)));
  /** 웅덩이의 바닥에서 차오른 물이 넘쳐 마침내 가는 데: 넘는 귀에서 그 웅덩이가 아닌 가장 가파른 쪽 */
  const spill = (d: number, seen: ReadonlySet<number> = new Set()): number => {
    if (d > PIT) return d;
    let n = members.get(PIT - d)![0]!;
    const w = wet(n);
    if (seen.has(d) || !Number.isFinite(w)) return seen.has(d) ? LEVEL : NONE;
    const on = new Set([...seen, d]);
    for (;;) {
      const { next, out } = full.get(n)!;
      if (out !== undefined) return out;
      if (z(next) > w - 1e-6 && z(n) < w - 1e-6) {
        const to = down(next, (x) => x <= PIT && pondAt(x) === pondAt(d));
        if (to !== undefined) return spill(to, on);
      }
      if (wet(next) < w - 1e-6) return spill(nodeTo(next), on);
      n = next;
    }
  };
  const lost = (i: number): boolean => ponds[i]!.level !== undefined && ponds[i]!.depth < DEEP;

  // ───────── 넓이와 고인 물 ─────────
  const pieces: RainPiece[] = [];
  const put = (f: number, d: number, segs: Segs, area: number, among?: readonly number[]): void => {
    if (faces[f]!.block || faces[f]!.joint || area < 1e-9) return;
    const pond = pondAt(d);
    if (pond !== undefined) ponds[pond]!.to = named(spill(d));
    pieces.push({ face: f, to: named(spill(d)), segs, area, ...(pond === undefined || lost(pond) ? {} : { pond }), ...(d === LEVEL && among ? { among: among.map((x) => named(spill(x))) } : {}) });
  };
  const soak = (n: number, ring: readonly P2[], plane: Plane): void => {
    const w = wet(n);
    const i = pondOf.get(joinedPonds.find(n));
    if (i === undefined || !Number.isFinite(w) || lost(i)) return;
    const under = below(ring, (x, y) => w - heightAt(plane, x, y));
    if (under.length < 3) return;
    const p = ponds[i]!;
    for (let k = 1; k + 1 < under.length; k++) {
      const [o, u, v] = [under[0]!, under[k]!, under[k + 1]!];
      const area = Math.abs((u[0] - o[0]) * (v[1] - o[1]) - (u[1] - o[1]) * (v[0] - o[0])) / 2;
      p.area += area;
      p.volume += (area * [o, u, v].reduce((m, [x, y]) => m + w - heightAt(plane, x, y), 0)) / 3;
    }
    p.parts.push(under.flatMap(([x, y], k) => [x, y, ...under[(k + 1) % under.length]!]));
  };
  for (const x of strips) {
    if (!(++work & 0x3f)) yield;
    const d = way[x.face]!;
    const spot = (s: number, t: number): P2 => [t * d[0] - s * d[1], t * d[1] + s * d[0]];
    const at = (s: number, k: 0 | 2): number => x.t[k] + ((x.t[k + 1]! - x.t[k]) * (s - x.s0)) / (x.s1 - x.s0);
    for (const [p, q, to_] of stripTo(x)) {
      const ring = [spot(p, at(p, 0)), spot(p, at(p, 2)), spot(q, at(q, 2)), spot(q, at(q, 0))];
      put(x.face, to_, ring.flatMap(([u, v], k) => [u, v, ...ring[(k + 1) % 4]!]), ((q - p) * (at(p, 2) - at(p, 0) + at(q, 2) - at(q, 0))) / 2, to_ === LEVEL ? amongOf(x) : undefined);
    }
    soak(z(a[x.out]!) < z(b[x.out]!) ? a[x.out]! : b[x.out]!, [spot(x.s0, x.t[0]), spot(x.s0, x.t[2]), spot(x.s1, x.t[3]), spot(x.s1, x.t[1])], faces[x.face]!.plane);
  }
  /** 평평한 자리로 흘러든 띠가 갈 수 있는 데들 */
  function amongOf(x: Strip): number[] | undefined {
    const o = twin[x.out]!;
    return o >= 0 && flat[face[o]!] ? poolOf(a[o]!).among : poolOf(z(a[x.out]!) < z(b[x.out]!) ? a[x.out]! : b[x.out]!).among;
  }
  for (const [f, own] of of.entries()) {
    if (!flat[f] || !own.length) continue;
    yield;
    const n = a[own[0]!]!;
    const { segs, plane } = faces[f]!;
    const area = areaOf(segs);
    put(f, pool(n), segs, area, poolOf(n).among);
    const [w, i] = [wet(n), pondOf.get(joinedPonds.find(n))];
    if (i === undefined || !Number.isFinite(w) || lost(i)) continue;
    ponds[i]!.area += area;
    ponds[i]!.volume += area * (w - plane[2]);
    ponds[i]!.parts.push(segs);
  }
  // 얕아서 세지 않는 웅덩이를 빼고 차례를 다시 매긴다
  const kept = ponds.map((p, i) => (!lost(i) && (p.area > 1e-6 || p.level === undefined) ? i : -1)).filter((i) => i >= 0);
  const order = new Map(kept.map((i, k) => [i, k]));
  return { faces, pieces: pieces.map(({ pond, ...p }) => (pond !== undefined && order.has(pond) ? { ...p, pond: order.get(pond)! } : p)), ponds: kept.map((i) => ponds[i]!) };
}

/** 폭이 1 cm가 안 되는 띠인지 */
const thread = (area: number, around: number): boolean => 2 * area < 0.01 * around;
const patches = ({ segs }: RainFace): { area: number; segs: Segs }[] => patchesOf(loopsIn(segs)).map((p) => ({ area: p.area, segs: p.loops.flatMap((l) => segsOf(l)) }));
const threads = (faces: readonly RainFace[]): boolean => faces.some((f) => patches(f).some((p) => thread(p.area, lengthOf(p.segs))));
/** 실처럼 가는 데를 따로 뗀 것 */
function parted(f: RainFace): RainFace[] {
  const list = patches(f);
  const wide = list.filter((p) => !thread(p.area, lengthOf(p.segs)));
  return [...(wide.length ? [{ ...f, segs: wide.flatMap((p) => p.segs) }] : []), ...list.filter((p) => !wide.includes(p)).map((p) => ({ ...f, segs: p.segs }))];
}
/** 가는 띠에 가장 길게 닿은 곁의 면의 평면을 준다. 띠끼리 이어진 것은 넓은 면에 닿은 것부터 */
function settled(faces: RainFace[], { xs, ys, from, to, face, twin, of }: Mesh): void {
  const thin = new Set(faces.flatMap((f, i) => (thread(areaOf(f.segs), lengthOf(f.segs)) ? [i] : [])));
  for (let more = true; more; ) {
    more = false;
    for (const i of thin) {
      const by = new Map<number, number>();
      for (const e of of[i]!) {
        const o = twin[e]!;
        const g = o < 0 ? -1 : face[o]!;
        if (g < 0 || thin.has(g)) continue;
        by.set(g, (by.get(g) ?? 0) + Math.hypot(xs[to[e]!]! - xs[from[e]!]!, ys[to[e]!]! - ys[from[e]!]!));
      }
      const near = (g: number): boolean => of[i]!.every((e) => ((x, y) => Math.abs(heightAt(faces[g]!.plane, x, y) - heightAt(faces[i]!.plane, x, y)) <= STEP)(xs[from[e]!]!, ys[from[e]!]!));
      const best = [...by].sort((p, q) => q[1] - p[1]).find(([g]) => near(g));
      if (!best) continue;
      const { segs } = faces[i]!;
      faces[i] = { ...faces[best[0]]!, segs };
      thin.delete(i);
      more = true;
    }
  }
}
export const steep = (p: Plane): number => Math.hypot(p[0], p[1]);
/** 이웃한 조각이 같은 데로 가면 잇는다 */
function joined(bits: readonly Bit[]): Bit[] {
  const out: Bit[] = [];
  for (const [p, q, d] of bits) ((last) => (last && last[2] === d ? (last[1] = q) : out.push([p, q, d])))(out.at(-1));
  return out;
}
/** 볼록한 고리에서 f가 0보다 큰 데만 */
function below(ring: readonly P2[], f: (x: number, y: number) => number): P2[] {
  return ring.flatMap((p, i): P2[] => {
    const q = ring[(i + 1) % ring.length]!;
    const [u, v] = [f(...p), f(...q)];
    return [...(u >= 0 ? [p] : []), ...((u > 0 && v < 0) || (u < 0 && v > 0) ? [[p[0] + ((q[0] - p[0]) * u) / (u - v), p[1] + ((q[1] - p[1]) * u) / (u - v)] as P2] : [])];
  });
}
/** 선분 pq가 변 e를 지나는지 */
function crosses(p: P2, q: P2, e: number, { xs, ys, from, to }: Mesh): boolean {
  const [ax, ay, bx, by] = [xs[from[e]!]!, ys[from[e]!]!, xs[to[e]!]!, ys[to[e]!]!];
  const side = (o: P2, r: P2, x: number, y: number): number => (r[0] - o[0]) * (y - o[1]) - (r[1] - o[1]) * (x - o[0]);
  return side(p, q, ax, ay) * side(p, q, bx, by) <= 0 && side([ax, ay], [bx, by], ...p) * side([ax, ay], [bx, by], ...q) <= 0;
}

/** 마주 보는 트인 변들 사이의 좁은 틈을 메우는 면들 */
function jointsIn(m: Mesh, faces: readonly RainFace[], open: readonly number[], gap: number): RainFace[] {
  const { xs, ys, from, to, face } = m;
  const grow = ([x0, y0, x1, y1]: Box): Box => [x0 - gap, y0 - gap, x1 + gap, y1 + gap];
  const boxes = open.map((e) => boxOf([xs[from[e]!]!, ys[from[e]!]!, xs[to[e]!]!, ys[to[e]!]!]));
  const seats = new Seats(boxes);
  const out: RainFace[] = [];
  open.forEach((e, i) => {
    const [ax, ay] = [xs[from[e]!]!, ys[from[e]!]!];
    const l = Math.hypot(xs[to[e]!]! - ax, ys[to[e]!]! - ay);
    const u: P2 = [(xs[to[e]!]! - ax) / l, (ys[to[e]!]! - ay) / l];
    // 속이 왼쪽이라 밖은 오른쪽이다
    const at = (v: number): P2 => [(xs[v]! - ax) * u[0] + (ys[v]! - ay) * u[1], (xs[v]! - ax) * u[1] - (ys[v]! - ay) * u[0]];
    for (const j of seats.at(grow(boxes[i]!))) {
      const o = open[j]!;
      const [f, g] = [faces[face[e]!]!, faces[face[o]!]!];
      if (j <= i || (f.block && g.block)) continue;
      const [p, q] = [at(from[o]!), at(to[o]!)];
      // 마주 보는 변은 거꾸로 간다
      if (p[0] - q[0] < 0.995 * Math.hypot(p[0] - q[0], p[1] - q[1])) continue;
      const [s0, s1] = [Math.max(0, q[0]), Math.min(l, p[0])];
      if (s1 - s0 < 1e-3) continue;
      const far = (s: number): number => q[1] + ((p[1] - q[1]) * (s - q[0])) / (p[0] - q[0]);
      if (Math.min(far(s0), far(s1)) < 1e-4 || Math.max(far(s0), far(s1)) > gap * 1.001) continue;
      const spot = (s: number, t: number): P2 => [ax + u[0] * s + u[1] * t, ay + u[1] * s - u[0] * t];
      const ends = [spot(s0, 0), spot(s1, 0), spot(s0, far(s0)), spot(s1, far(s1))] as [P2, P2, P2, P2];
      const zs = [heightAt(f.plane, ...ends[0]), heightAt(f.plane, ...ends[1]), heightAt(g.plane, ...ends[2]), heightAt(g.plane, ...ends[3])];
      // 파라펫과의 틈은 판의 높이로 메운다
      if (f.block) (zs[0] = Math.min(zs[0]!, zs[2]!)), (zs[1] = Math.min(zs[1]!, zs[3]!));
      if (g.block) (zs[2] = Math.min(zs[2]!, zs[0]!)), (zs[3] = Math.min(zs[3]!, zs[1]!));
      for (const tri of [[2, 3, 1], [2, 1, 0]]) {
        const [A, B, C] = tri.map((k) => [...ends[k]!, zs[k]!] as const) as unknown as [readonly number[], readonly number[], readonly number[]];
        const det = (B[0]! - A[0]!) * (C[1]! - A[1]!) - (B[1]! - A[1]!) * (C[0]! - A[0]!);
        let [ga, gb] = [((B[2]! - A[2]!) * (C[1]! - A[1]!) - (C[2]! - A[2]!) * (B[1]! - A[1]!)) / det, ((C[2]! - A[2]!) * (B[0]! - A[0]!) - (B[2]! - A[2]!) * (C[0]! - A[0]!)) / det];
        if (Math.hypot(ga, gb) < 1e-4) [ga, gb] = [0, 0];
        out.push({ tag: 'joint', joint: true, plane: [ga, gb, A[2]! - ga * A[0]! - gb * A[1]!], segs: [A[0]!, A[1]!, B[0]!, B[1]!, B[0]!, B[1]!, C[0]!, C[1]!, C[0]!, C[1]!, A[0]!, A[1]!] });
      }
    }
  });
  return out;
}
