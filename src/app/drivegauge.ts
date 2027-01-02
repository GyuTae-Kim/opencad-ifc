/**
 * 차가 길을 따라가며 쓸고 가는 자리와, 둘레의 것까지 남는 거리(135차, 순수 — DOM 없음). 차의 자리는 drivepath.ts, 모으는 것은 drivejobs.ts
 *
 * - 차는 밑면이 네모인 덩이다. 옆으로는 거울까지의 폭으로 온 길이를 본다: 거울이 어디에 달렸는지 모르므로 닿는 것을 닿지 않는다고 하지 않는 쪽이다. 넣은 틈보다 가까운 것은 거울을 뺀 몸까지의 거리도 함께 낸다
 * - 높이: 앞뒤 바퀴가 선 바닥을 이은 면에 차가 놓인다. 바닥은 길을 따라 이어서 찾는다(0.25 m까지 오르고 0.5 m까지 내려간 데). 축마다 가운데와 두 옆을 보아, 지붕에는 높은 쪽을 쓰고 배에는 낮은 쪽을 쓴다
 * - 옆의 거리: 그 면의 2 cm 위(바닥의 높이를 넣었으면 거기)부터 지붕까지에 든 것을 위에서 본 모양과 차의 네모 사이다. 들어가 있으면 가장 깊은 데에서 네모의 가까운 가까지가 음수로 나온다
 * - 위의 거리: 차의 네모 위에 있는 것의 가장 낮은 데에서 지붕을 뺀 것이다. 지붕보다 낮게 내려온 것은 옆으로 비키는 것과 위로 비키는 것 가운데 덜 비켜도 되는 쪽으로 말한다
 * - 걸음 사이를 건너뛰지 않는다: 두 걸음 사이에 차가 쓸고 가는 데는 두 네모를 함께 두른 볼록한 모양을 조금(굽은 정도 × 걸음² ÷ 8) 넓힌 것의 속이다. 거기까지의 거리가 지금까지 찾은 것보다 가까울 수 있는 사이만
 *   반씩 나눠 0.25 mm까지(이미 들어간 깊이는 2 mm까지) 좁히고, 답은 그만큼 가까운 쪽으로 낸다
 * - 비탈에서 차는 기운 덩이다: 높이 h의 점은 밑보다 h × sin만큼 뒤로 밀려 있다. 그래서 둘레의 것을 그만큼 밀어 놓고(밀림) 차의 네모와 견준다
 * - 바닥판과 경사로는 밟는 면이라 윗면을 걸리는 것으로 보지 않는다. 그 옆면은 옆의 바닥보다 2 cm 넘게 드러난 데만 본다(같은 높이로 이어 놓은 두 판의 이음은 걸리는 것이 아니다)
 * - 결정(2027-01-02): 2 cm · 0.25 m · 0.5 m · 0.25 mm · 2 mm · 1.5 m까지만 보는 것은 스스로 정했다
 * - 일의 양: 길의 길이 ÷ 0.25 m마다 곁의 것들의 삼각형의 수와, 가까운 것을 좁히는 몇십 번
 */
import type { ExpressId } from '../contracts';
import { type Car, cornersOf, type P2, type Pose, type Ride } from './drivepath';
import { hullOf } from './ductgauge';
import { outlineOf, segsOf, type Segs } from './planarea';
import type { Paced } from './plancut';
import { type Box, Seats } from './shelf';
import { insideAt } from './inside';

export type P3 = [number, number, number];
/** 이보다 낮게 솟은 것은 밟고 지나는 것이다(m) */
export const LIP = 0.02;
const RISE = 0.25;
const DROP = 0.5;
/** 이보다 먼 것은 보지 않는다, 이만큼까지 좁힌다, 처음에 보는 걸음, 바닥을 재는 걸음 */
export const REACH = 1.5;
const FINE = 2.5e-4;
/** 이미 들어간 것의 깊이는 이만큼까지만 좁힌다(m) */
const ROUGH = 2e-3;
const PACE = 0.25;
const NODE = 0.05;
/** 밟는 면으로 보는 기울기(법선의 z), 바닥의 옆면을 나눠 보는 폭(m), 바닥이 기우는 가장 큰 정도(걸음 사이의 높이) */
export const FLAT = 0.5;
const STRIP = 0.1;
/** 옆면의 양쪽에 이만큼 안에서 밟는 면이 덮고 있으면 드러난 데가 아니다(m) */
const THICK = 1;
const TILT = 0.35;
/** 쓸고 간 자리를 그릴 때 이어 두르는 두 자리 사이에 도는 각(rad) */
const SWING = 0.04;
/** 차의 면에서 이보다 높은 윗면은 밟는 면이 아니다 */
const OVER = 0.5;

export interface DriveThing {
  id: ExpressId;
  box: ArrayLike<number>;
  /** 삼각형마다 아홉 수(장면 m) */
  P: Float64Array;
  /** 밟고 지나는 바닥인지 */
  ground: boolean;
  /** 문의 자리에서 뺀 만큼으로 지은 기둥과 머리 */
  door?: true;
  /** 걸리는 것이 아니라, 지나는지만 볼 문의 자리 */
  gate?: true;
  /** 칸에 선 차의 뒤에 있는 것(136차 — bayfind.ts) */
  rear?: true;
}
export type DrivePart = 'fl' | 'fr' | 'bl' | 'br' | 'left' | 'right' | 'front' | 'back';
/** 걸리거나 가까운 데: 옆 · 지붕 · 배 · 밟거나 넘어야 하는 낮은 것 */
export interface DriveSpot {
  kind: 'side' | 'head' | 'belly' | 'low';
  id: ExpressId;
  /** 남는 거리. 음수면 그만큼 들어갔다. 낮은 것은 그 높이 */
  gap: number;
  /** 옆: 거울을 뺀 몸까지 */
  body?: number;
  /** 길의 어디에서인지와, 그 데 */
  s: number;
  at: P3;
  part?: DrivePart;
  door?: true;
  rear?: true;
}
export interface DriveSwept {
  spots: DriveSpot[];
  /** 것마다 옆으로 가장 가까운 데(1.5 m까지) */
  sides: DriveSpot[];
  /** 가장 가까운 것(옆)과 가장 낮은 것(위): 넣은 틈보다 멀어도 하나씩 */
  near?: DriveSpot;
  low?: DriveSpot;
  /** 바닥이 그려지지 않은 길이(m)와, 높이가 갑자기 바뀌는 데들 */
  lost: number;
  steps: { s: number; by: number; at: P3 }[];
  /** 지나는 문들 */
  gates: ExpressId[];
  /** 쓸고 간 자리(거울까지) */
  area: Segs;
  /** 길을 따라 본 줄: 앞바퀴 축 밑의 바닥과, 그 위에 차의 폭 안에서 가장 낮은 것(없으면 NaN) */
  line: { s: number; z: number; sky: number }[];
  /** 걸음마다의 바닥(앞 · 뒤) */
  seat: (s: number) => { front: number; rear: number };
}

/** 삼각형들을 자리로 담은 것 */
class Bin {
  private readonly seats: Seats | null;
  constructor(readonly P: Float64Array) {
    this.seats = P.length > 24 * 9 ? new Seats(Array.from({ length: P.length / 9 }, (_, i): Box => ((o) => [Math.min(P[o]!, P[o + 3]!, P[o + 6]!), Math.min(P[o + 1]!, P[o + 4]!, P[o + 7]!), Math.max(P[o]!, P[o + 3]!, P[o + 6]!), Math.max(P[o + 1]!, P[o + 4]!, P[o + 7]!)])(i * 9))) : null;
  }
  *at(b: Box): Generator<number> {
    const { P } = this;
    if (this.seats) for (const i of this.seats.at(b)) yield i * 9;
    else for (let o = 0; o + 8 < P.length; o += 9) if (Math.min(P[o]!, P[o + 3]!, P[o + 6]!) <= b[2] && Math.max(P[o]!, P[o + 3]!, P[o + 6]!) >= b[0] && Math.min(P[o + 1]!, P[o + 4]!, P[o + 7]!) <= b[3] && Math.max(P[o + 1]!, P[o + 4]!, P[o + 7]!) >= b[1]) yield o;
  }
}
export const normal = (P: ArrayLike<number>, o: number): P3 => {
  const [ax, ay, az, bx, by, bz] = [P[o + 3]! - P[o]!, P[o + 4]! - P[o + 1]!, P[o + 5]! - P[o + 2]!, P[o + 6]! - P[o]!, P[o + 7]! - P[o + 1]!, P[o + 8]! - P[o + 2]!];
  const n: P3 = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
  const l = Math.hypot(...n) || 1;
  return [n[0] / l, n[1] / l, n[2] / l];
};

/** 밟는 면들 */
export class Deck {
  private readonly bin: Bin;
  constructor(P: Float64Array) {
    this.bin = new Bin(P);
  }
  /** 그 자리의 면의 높이들 */
  *heights(x: number, y: number): Generator<number> {
    const { P } = this.bin;
    for (const o of this.bin.at([x - 1e-6, y - 1e-6, x + 1e-6, y + 1e-6])) {
      const [ax, ay, bx, by, cx, cy] = [P[o]!, P[o + 1]!, P[o + 3]!, P[o + 4]!, P[o + 6]!, P[o + 7]!];
      const [u, v, w] = [(bx - x) * (cy - y) - (by - y) * (cx - x), (cx - x) * (ay - y) - (cy - y) * (ax - x), (ax - x) * (by - y) - (ay - y) * (bx - x)];
      const sum = u + v + w;
      const slack = -1e-6 * (Math.abs(bx - ax) + Math.abs(by - ay) + Math.abs(cx - ax) + Math.abs(cy - ay));
      if (sum > 1e-12 && u >= slack && v >= slack && w >= slack) yield (P[o + 2]! * u + P[o + 5]! * v + P[o + 8]! * w) / sum;
    }
  }
  /** z에서 이어진 바닥: up만큼까지 높은 것 가운데 가장 높은 것. down보다 낮으면 없다(NaN) */
  on(x: number, y: number, z: number, up = RISE, down = DROP): number {
    let best = NaN;
    for (const h of this.heights(x, y)) if (h <= z + up && h >= z - down && !(h <= best)) best = h;
    return best;
  }
}

/** 차의 좌표에서 본 것: 뒷바퀴 축의 가운데가 원점, u는 차의 긴 쪽(비탈을 따라 잰 것), v는 왼쪽, h는 차가 놓인 면에서 위로 잰 높이 */
type Poly = number[];
/** k째 수가 at보다 큰(way 1) 쪽이나 작은(−1) 쪽만. 점은 u v h 셋씩 */
export function half(p: Poly, k: number, at: number, way: 1 | -1): Poly {
  const out: Poly = [];
  const n = p.length;
  for (let i = 0, j = n - 3; i < n; j = i, i += 3) {
    const [s, t] = [(p[j + k]! - at) * way, (p[i + k]! - at) * way];
    if ((s > 0 && t < 0) || (s < 0 && t > 0)) ((f) => out.push(p[j]! + (p[i]! - p[j]!) * f, p[j + 1]! + (p[i + 1]! - p[j + 1]!) * f, p[j + 2]! + (p[i + 2]! - p[j + 2]!) * f))(s / (s - t));
    if (t >= 0) out.push(p[i]!, p[i + 1]!, p[i + 2]!);
  }
  return out;
}
/** 높이 at의 자리로 밀어 놓는다: 그 높이의 면에서 위아래로 그은 줄로 잰다 */
function slid(p: Poly, at: number, sin: number): Poly {
  if (sin) for (let i = 0; i < p.length; i += 3) p[i]! += (at - p[i + 2]!) * sin;
  return p;
}
/** 차의 네모: 뒤 · 앞 · 반 폭 */
export interface Foot {
  back: number;
  fore: number;
  side: number;
}
/** 볼록한 모양(반시계, u v 차례)과 그 변들: 변마다 바깥 법선과 거리 */
interface Shape {
  p: number[];
  edges: readonly (readonly [nu: number, nv: number, c: number])[];
}
function shapeOf(points: readonly P2[]): Shape {
  const ring = hullOf([...points], 1e-9);
  return { p: ring.flat(), edges: ring.map((a, i) => ((b) => ((l) => ((n) => [n[0], n[1], n[0] * a[0] + n[1] * a[1]] as const)([(b[1] - a[1]) / l, (a[0] - b[0]) / l] as const))(Math.hypot(b[0] - a[0], b[1] - a[1]) || 1))(ring[(i + 1) % ring.length]!)) };
}
/** 모양을 by만큼 넓힌 것(음수면 줄인 것)의 속만 */
function inside(p: Poly, { edges }: Shape, by = 0): Poly {
  let q = p;
  for (const [nu, nv, c] of edges) {
    const out: Poly = [];
    const n = q.length;
    for (let i = 0, j = n - 3; i < n; j = i, i += 3) {
      const [s, t] = [c + by - nu * q[j]! - nv * q[j + 1]!, c + by - nu * q[i]! - nv * q[i + 1]!];
      if ((s > 0 && t < 0) || (s < 0 && t > 0)) ((f) => out.push(q[j]! + (q[i]! - q[j]!) * f, q[j + 1]! + (q[i + 1]! - q[j + 1]!) * f, q[j + 2]! + (q[i + 2]! - q[j + 2]!) * f))(s / (s - t));
      if (t >= 0) out.push(q[i]!, q[i + 1]!, q[i + 2]!);
    }
    if (!out.length) return out;
    q = out;
  }
  return q;
}
/** 모양에서 가장 깊이 든 데까지의 거리: 모양을 t만큼 줄여도 걸리는 가장 큰 t. least보다 얕으면 null */
function depthIn(p: Poly, f: Shape, least: number): { deep: number; u: number; v: number } | null {
  let own = inside(p, f, 0 - least);
  if (!own.length) return null;
  let [lo, hi] = [least, 8];
  for (let k = 0; k < 20; k++) {
    const mid = (lo + hi) / 2;
    const got = inside(own, f, 0 - mid);
    if (got.length) (lo = mid), (own = got);
    else hi = mid;
  }
  const n = own.length / 3;
  let [u, v] = [0, 0];
  for (let i = 0; i < own.length; i += 3) (u += own[i]! / n), (v += own[i + 1]! / n);
  return { deep: lo, u, v };
}
/** 점에서 토막 위의 가장 가까운 데 */
const onto = (x: number, y: number, ax: number, ay: number, bx: number, by: number): [d: number, u: number, v: number] => ((l) => ((k) => ((u, v) => [Math.hypot(x - u, y - v), u, v] as [number, number, number])(ax + (bx - ax) * k, ay + (by - ay) * k))(l > 0 ? Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l)) : 0))((bx - ax) ** 2 + (by - ay) ** 2);
/** 토막과 모양 사이(겹치지 않은 것)의 거리와 토막 위의 점, 모양 위의 점 */
function apart(ax: number, ay: number, bx: number, by: number, { p }: Shape): [d: number, u: number, v: number, pu: number, pv: number] {
  let best: [number, number, number, number, number] = [Infinity, 0, 0, 0, 0];
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const [cx, cy, dx, dy] = [p[j]!, p[j + 1]!, p[i]!, p[i + 1]!];
    for (const [x, y] of [[ax, ay], [bx, by]] as const) ((g) => g[0] < best[0] && (best = [g[0], x, y, g[1], g[2]]))(onto(x, y, cx, cy, dx, dy));
    ((g) => g[0] < best[0] && (best = [g[0], g[1], g[2], dx, dy]))(onto(dx, dy, ax, ay, bx, by));
  }
  return best;
}
interface Meet {
  gap: number;
  /** 것의 점과 차의 점(차의 좌표) */
  u: number;
  v: number;
  h: number;
  pu: number;
  pv: number;
}
/** 높이로 자른 조각과 모양 사이. 겹치면 음수 */
function between(p: Poly, f: Shape, least: number): Meet | null {
  const d = depthIn(p, f, Math.max(0, 0 - least));
  if (d) return 0 - d.deep < least ? { gap: 0 - d.deep, u: d.u, v: d.v, h: p[2]!, pu: d.u, pv: d.v } : null;
  if (least <= 0) return null;
  let best = null as Meet | null;
  for (let i = 0, j = p.length - 3; i < p.length; j = i, i += 3) {
    const [gap, u, v, pu, pv] = apart(p[j]!, p[j + 1]!, p[i]!, p[i + 1]!, f);
    if (gap < (best?.gap ?? least)) best = { gap, u, v, h: Math.min(p[j + 2]!, p[i + 2]!), pu, pv };
  }
  return best;
}
/** 차의 어느 데인지 */
function partOf({ pu, pv }: Meet, { back, fore, side }: Foot): DrivePart {
  const near = 0.15;
  const [f, b, l, r] = [fore - pu, pu + back, side - pv, pv + side];
  const [end, flank] = [f < b ? 'f' : 'b', l < r ? 'l' : 'r'] as const;
  if (Math.min(f, b) < near && Math.min(l, r) < near) return `${end}${flank}`;
  return Math.min(f, b) < Math.min(l, r) ? (end === 'f' ? 'front' : 'back') : flank === 'l' ? 'left' : 'right';
}

/** 길의 한 사이에서의 차. 놓인 면은 가운데 자리의 낮은 쪽 면(뒤 축의 높이와 기울기)이고, 사이의 면들은 거기서 low와 high 사이에 있다 */
interface Look {
  a: number;
  b: number;
  pose: Pose;
  plane: readonly [number, number];
  low: number;
  high: number;
  /** 사이에 차가 쓸고 가는 모양(거울까지 · 몸)과, 거기서 더 나갈 수 있는 거리 */
  foot: Shape;
  body: Shape;
  by: number;
  /** 놓인 면의 기울기의 cos과 sin, 가장 가파른 정도 */
  cos: number;
  sin: number;
  lean: number;
}

/** 길을 따라 둘레를 잰다. at은 상자에 걸친 것들, side와 over는 넣은 틈 */
export function* sweepOf(drive: Ride, car: Car, deck: Deck, z0: number, at: (b: readonly [number, number, number, number, number, number]) => readonly DriveThing[], side: number, over: number, /** 그림에 쓸 것(쓸고 간 자리와 길을 따라 본 줄)은 셈하지 않는다 */ brief = false): Paced<DriveSwept> {
  const { base, high } = car;
  const long = drive.long;
  const rearOut = car.long - base - car.front;
  const foot: Foot = { back: rearOut, fore: base + car.front, side: car.mirror / 2 };
  const body: Foot = { ...foot, side: car.wide / 2 };
  const floorAt = car.belly === undefined ? LIP : Math.max(LIP, car.belly);
  // ───────── 바퀴 밑의 바닥 ─────────
  const count = Math.max(1, Math.ceil((long * (drive.rush ?? 1)) / NODE));
  const front = new Float64Array(count + 1);
  const rear = new Float64Array(count + 1);
  const steps: DriveSwept['steps'] = [];
  let lost = 0;
  const first = drive.pose(0);
  let [zf, zr] = [deck.on(...first.front, z0), deck.on(...first.rear, z0)];
  if (Number.isNaN(zf)) zf = Number.isNaN(zr) ? z0 : zr;
  if (Number.isNaN(zr)) zr = zf;
  for (let i = 0; i <= count; i++) {
    if (!(i & 255)) yield;
    const p = drive.pose((long * i) / count);
    const [a, b] = [deck.on(...p.front, zf), deck.on(...p.rear, zr)];
    // 바퀴마다 밑에 바닥이 있어야 한다: 가운데만 보면 한쪽 바퀴가 지나는 피트를 놓친다
    const half_ = (car.track ?? car.wide) / 2 - 1e-3;
    const [sx, sy] = [0 - Math.sin(p.turn) * half_, Math.cos(p.turn) * half_];
    const bare = Number.isNaN(a) || Number.isNaN(b) || [1, -1].some((k) => Number.isNaN(deck.on(p.front[0] + sx * k, p.front[1] + sy * k, a)) || Number.isNaN(deck.on(p.rear[0] + sx * k, p.rear[1] + sy * k, b)));
    // 처음 선 자리도 센다(136차): 바퀴가 피트의 가에 걸친 채 떠나는 것을 놓쳤다
    if (bare) lost += long / count;
    if (i && !Number.isNaN(a) && Math.abs(a - zf) > LIP + (TILT * long) / count) steps.push({ s: p.s, by: a - zf, at: [...p.front, a] });
    if (!Number.isNaN(a)) zf = a;
    if (!Number.isNaN(b)) zr = b;
    [front[i], rear[i]] = [zf, zr];
  }
  const nodeAt = (l: Float64Array, s: number): number => l[Math.min(count, Math.max(0, Math.round((s / (long || 1)) * count)))]!;
  const seat = (s: number): { front: number; rear: number } => ({ front: nodeAt(front, s), rear: nodeAt(rear, s) });
  /** 축 하나의 바닥: 가운데와 두 옆 가운데 가장 낮은 것과 높은 것 */
  const axle = (c: P2, turn: number, z: number): [number, number] => {
    let [lo, hi] = [Infinity, -Infinity];
    for (const v of [0, 0.5, -0.5]) {
      const h = deck.on(c[0] - Math.sin(turn) * v * car.wide, c[1] + Math.cos(turn) * v * car.wide, z, LIP + RISE / 2, RISE);
      if (!Number.isNaN(h)) [lo, hi] = [Math.min(lo, h), Math.max(hi, h)];
    }
    return lo <= hi ? [lo, hi] : [z, z];
  };
  const far = Math.hypot(Math.max(base + rearOut, car.front), car.mirror / 2);
  /** 길의 a에서 b까지. 같으면 그 자리의 차 */
  const lookAt = (a: number, b: number): Look => {
    const pose = drive.pose((a + b) / 2);
    const [cs, sn] = [Math.cos(pose.turn), Math.sin(pose.turn)];
    const own = b > a ? [drive.pose(a), pose, drive.pose(b)] : [pose];
    const sets = own.map((p) => {
      const z = seat(p.s);
      const [f, r] = [axle(p.front, p.turn, z.front), axle(p.rear, p.turn, z.rear)];
      const [x, y] = [p.rear[0] - pose.rear[0], p.rear[1] - pose.rear[1]];
      return { p, f, r, lo: (f[0] - r[0]) / base, hi: (f[1] - r[1]) / base, u: x * cs + y * sn, v: y * cs - x * sn, c: Math.cos(p.turn - pose.turn), s: Math.sin(p.turn - pose.turn) };
    });
    const mid = sets[sets.length >> 1]!;
    const [down, up] = [sets.reduce((m, e) => Math.min(m, e.lo, e.hi), Infinity), sets.reduce((m, e) => Math.max(m, e.lo, e.hi), -Infinity)];
    const tilt = (m: number): readonly [cos: number, sin: number] => ((l) => [1 / l, m / l] as const)(Math.hypot(1, m));
    const [cos, sin] = tilt(mid.lo);
    // 사이에 기울기가 바뀌면 지붕은 밑과 다르게 밀린다: 밑과 지붕의 높이에서 두른 것을 함께 두른다
    const ring = (half_: number): P2[] => sets.flatMap(({ u, v, c, s, lo }) => {
      const [co, si] = tilt(lo);
      return (down || up ? [0, high / co] : [0]).flatMap((z) => ([[0 - rearOut, 0 - half_], [base / co + car.front, 0 - half_], [base / co + car.front, half_], [0 - rearOut, half_]] as const).map(([x, y]): P2 => ((w) => [(u + w * c - y * s) / cos + z * sin, v + w * s + y * c])((x - z * si) * co)));
    });
    const foot_ = shapeOf(ring(foot.side));
    let [low, top] = [0, 0];
    const plane = [mid.r[0], mid.lo] as const;
    if (sets.some((e) => e.lo || e.hi || e.r[0] !== plane[0] || e.r[1] !== plane[0])) for (let i = 0; i < foot_.p.length; i += 2) {
      const [x, y] = [foot_.p[i]! * cos, foot_.p[i + 1]!];
      const at0 = plane[0] + plane[1] * x;
      for (const e of sets) ((u) => ((low = Math.min(low, e.r[0] + e.lo * u - at0)), (top = Math.max(top, e.r[1] + e.hi * u - at0))))((x - e.u) * e.c + (y - e.v) * e.s);
    }
    // 사이에서 바닥이 꺾이면 두 끝을 이은 것보다 높거나 낮을 수 있다
    const bow = sets.length > 1 ? Math.max(...(['f', 'r'] as const).flatMap((k) => [0, 1].map((i) => Math.abs(mid[k][i]! - (sets[0]![k][i]! + sets[2]![k][i]!) / 2)))) : 0;
    const rise = bow > 1e-7 ? Math.min(2 * bow, (TILT * (b - a)) / 2) : 0;
    const by = b > a ? drive.bulge(a, b, far, own) : 0;
    return { a, b, pose, plane, low: low - rise, high: top + rise, foot: foot_, body: shapeOf(ring(body.side)), by, cos, sin, lean: Math.max(Math.abs(down), Math.abs(up)) };
  };
  /** rest는 걸리는 면, top은 밟는 윗면, flat은 바닥의 윗면과 밑면: 기운 차의 면이 바닥 밑으로 지나는 데에서 밟고 있는 바닥을 걸리는 것으로 보지 않게, 차의 면에서 OVER보다 높은 데만 본다 */
  interface Bins {
    rest: Bin;
    top: Bin | null;
    flat: Bin | null;
  }
  const bins = new Map<DriveThing, Bins>();
  const binsOf = (t: DriveThing): Bins => {
    const was = bins.get(t);
    if (was) return was;
    if (!t.ground) return bins.set(t, { rest: new Bin(t.P), top: null, flat: null }).get(t)!;
    const [rest, top, flat]: [number[], number[], number[]] = [[], [], []];
    for (let o = 0; o + 8 < t.P.length; o += 9) {
      const n = normal(t.P, o);
      if (n[2] > FLAT) for (let k = 0; k < 9; k++) top.push(t.P[o + k]!);
      if (Math.abs(n[2]) > FLAT) for (let k = 0; k < 9; k++) flat.push(t.P[o + k]!);
      else shown(t.P, o, n, deck, reach, rest);
    }
    return bins.set(t, { rest: new Bin(Float64Array.from(rest)), top: new Bin(Float64Array.from(top)), flat: new Bin(Float64Array.from(flat)) }).get(t)!;
  };
  /** 길의 둘레: 바닥의 옆면은 이 안만 본다 */
  const reach: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i <= Math.ceil(long / PACE); i++) for (const [x, y] of cornersOf(drive.pose(i * PACE), foot.back, foot.fore, foot.side)) {
    [reach[0], reach[1], reach[2], reach[3]] = [Math.min(reach[0], x - REACH), Math.min(reach[1], y - REACH), Math.max(reach[2], x + REACH), Math.max(reach[3], y + REACH)];
  }
  /** 삼각형을 차의 좌표로 */
  const seen = function* (bin: Bin, { pose: { rear: c, turn }, plane, cos, sin }: Look, { p: ring }: Pick<Shape, 'p'>, by: number): Generator<Poly> {
    const [cs, sn] = [Math.cos(turn), Math.sin(turn)];
    let [a0, a1, b0, b1, x0, y0, x1, y1] = [Infinity, -Infinity, Infinity, -Infinity, Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < ring.length; i += 2) {
      const [u, v] = [ring[i]!, ring[i + 1]!];
      const [x, y] = [c[0] + u * cos * cs - v * sn, c[1] + u * cos * sn + v * cs];
      [a0, a1, b0, b1] = [Math.min(a0, u - by), Math.max(a1, u + by), Math.min(b0, v - by), Math.max(b1, v + by)];
      [x0, y0, x1, y1] = [Math.min(x0, x - by), Math.min(y0, y - by), Math.max(x1, x + by), Math.max(y1, y + by)];
    }
    // 밀린 지붕까지
    const more = Math.abs(sin) * (high + REACH);
    [x0, y0, x1, y1] = [x0 - more, y0 - more, x1 + more, y1 + more];
    const { P } = bin;
    for (const o of bin.at([x0, y0, x1, y1])) {
      const p: Poly = [];
      let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
      for (let k = 0; k < 9; k += 3) {
        const [x, y] = [P[o + k]! - c[0], P[o + k + 1]! - c[1]];
        const [w, v] = [x * cs + y * sn, y * cs - x * sn];
        const z = P[o + k + 2]! - plane[0] - plane[1] * w;
        const u = w / cos + z * sin;
        p.push(u, v, z);
        [u0, u1, v0, v1] = [Math.min(u0, u), Math.max(u1, u), Math.min(v0, v), Math.max(v1, v)];
      }
      if (u0 <= a1 + more && u1 >= a0 - more && v0 <= b1 && v1 >= b0) yield p;
    }
  };
  const roofOf = (look: Look): number => high * Math.hypot(1, look.lean) + look.high;
  /** 옆의 거리. 놓인 면이 사이에서 바뀌는 만큼 위아래로 넓혀 본다 */
  const sideAt = (t: DriveThing, look: Look, key: 'foot' | 'body', least: number): Meet | null => {
    const { rest, flat } = binsOf(t);
    let best = null as Meet | null;
    for (const [bin, from] of [[rest, floorAt + look.low], [flat, OVER]] as const) if (bin) for (const p of seen(bin, look, look[key], Math.max(0, best?.gap ?? least))) {
      const q = half(half(p, 2, from, 1), 2, roofOf(look), -1);
      const got: Meet | null = q.length ? between(q, look[key], best?.gap ?? least) : null;
      if (got) best = got;
    }
    return best;
  };
  /** 위의 거리: 모양의 위에 있는 것의 가장 낮은 데 − 지붕 */
  const headAt = (t: DriveThing, look: Look, least: number): Meet | null => {
    const { rest, flat } = binsOf(t);
    const roof = roofOf(look);
    let best = null as Meet | null;
    // 지붕보다 높은 것은 지붕에서 위로 그은 줄로, 낮은 것은 차의 속에 든 데에서
    for (const [bin, from] of [[rest, floorAt + look.low], [flat, OVER]] as const) if (bin) for (const p of seen(bin, look, look.foot, look.by)) for (const part of [slid(half(p, 2, Math.max(roof, from), 1), roof, look.sin), from < roof ? half(half(p, 2, from, 1), 2, roof, -1) : []]) {
      const q = part.length ? inside(part, look.foot, look.by) : part;
      for (let i = 0; i < q.length; i += 3) {
        const gap = q[i + 2]! - roof;
        if (gap < (best?.gap ?? least)) best = { gap, u: q[i]!, v: q[i + 1]!, h: q[i + 2]!, pu: q[i]!, pv: q[i + 1]! };
      }
    }
    return best;
  };
  /** 배의 거리: 모양의 밑의 바닥의 가장 높은 데까지 */
  const bellyAt = (t: DriveThing, look: Look, least: number): Meet | null => {
    const { top } = binsOf(t);
    let best = null as Meet | null;
    if (top) for (const p of seen(top, look, look.body, look.by)) {
      const under = car.belly! / look.cos + look.low;
      const q = inside(slid(half(p, 2, OVER, -1), under, look.sin), look.body, look.by);
      for (let i = 0; i < q.length; i += 3) {
        const gap = under - q[i + 2]!;
        if (gap < (best?.gap ?? least)) best = { gap, u: q[i]!, v: q[i + 1]!, h: q[i + 2]!, pu: q[i]!, pv: q[i + 1]! };
      }
    }
    return best;
  };
  /** 낮은 것: 모양의 밑에 든 것의 가장 높은 데(바닥의 높이까지) */
  const lowAt = (t: DriveThing, look: Look): number => {
    let best = -Infinity;
    for (const p of seen(binsOf(t).rest, look, look.body, look.by)) {
      const q = inside(half(half(p, 2, LIP, 1), 2, floorAt, -1), look.body, look.by);
      for (let i = 2; i < q.length; i += 3) best = Math.max(best, q[i]!);
    }
    return best;
  };
  // ───────── 처음 보는 사이마다 곁의 것들 ─────────
  const spans = [...(drive.stops ?? []), long].flatMap((to, i, l): [number, number][] => {
    const from = l[i - 1] ?? 0;
    const halves = Math.max(1, Math.ceil((to - from) / PACE));
    return to - from > 1e-9 || l.length === 1 ? Array.from({ length: halves }, (_, k): [number, number] => [from + ((to - from) * k) / halves, from + ((to - from) * (k + 1)) / halves]) : [];
  });
  const looks: Look[] = [];
  const by = new Map<DriveThing, number[]>();
  for (const [i, [a, b]] of spans.entries()) {
    yield;
    const look = lookAt(a, b);
    looks.push(look);
    const all = cornersOf(look.pose, foot.back + PACE, foot.fore + PACE, foot.side + PACE);
    const pad = REACH + look.by + look.lean * high;
    const [x0, y0, x1, y1] = [Math.min(...all.map((p) => p[0])) - pad, Math.min(...all.map((p) => p[1])) - pad, Math.max(...all.map((p) => p[0])) + pad, Math.max(...all.map((p) => p[1])) + pad];
    const z = Math.min(look.plane[0], look.plane[0] + look.plane[1] * base);
    for (const t of at([x0, y0, z - 3, x1, y1, z + high + 3])) by.get(t)?.push(i) ?? by.set(t, [i]);
  }
  /** 사이들을 반씩 나누며 가장 작은 값을 찾는다. of는 그 사이에서 나올 수 있는 가장 작은 값이고, 그 자리 하나에서의 값과 FINE 안으로 같아지면 그친다 */
  const seek = function* (list: readonly number[], least: number, of: (look: Look, least: number) => Meet | null, slack: boolean): Paced<{ meet: Meet; look: Look } | null> {
    const found: { best: { meet: Meet; look: Look } | null } = { best: null };
    const todo: { a: number; b: number; low: number }[] = [];
    const limit = (): number => found.best?.meet.gap ?? least;
    const fine = (): number => (limit() < 0 ? ROUGH : FINE);
    /** 더 나누지 않은 사이들에서 나올 수 있는 가장 작은 값 */
    let floor = Infinity;
    const see = (look: Look): void => {
      const by = slack ? look.by : 0;
      const got: Meet | null = of(look, limit() + by);
      if (!got) return;
      if (got.gap - by >= limit() - fine()) return void (floor = Math.min(floor, got.gap - by));
      // 그 사이의 한가운데에 선 차
      const one = lookAt((look.a + look.b) / 2, (look.a + look.b) / 2);
      const real: Meet | null = of(one, limit());
      if (real) found.best = { meet: real, look: one };
      if (got.gap - by < limit() - fine() && look.b - look.a > 1e-5) todo.push({ a: look.a, b: look.b, low: got.gap - by });
      else floor = Math.min(floor, got.gap - by);
    };
    for (const i of list) see(looks[i]!);
    for (let work = 1; todo.length; work++) {
      if (!(work & 31)) yield;
      // 가장 작을 수 있는 사이부터
      let k = 0;
      for (let i = 1; i < todo.length; i++) if (todo[i]!.low < todo[k]!.low) k = i;
      const { a, b, low } = todo[k]!;
      todo[k] = todo.at(-1)!;
      todo.pop();
      if (low >= limit() - fine()) {
        floor = Math.min(floor, low);
        continue;
      }
      const m = (a + b) / 2;
      see(lookAt(a, m));
      see(lookAt(m, b));
    }
    const { best } = found;
    return best && { meet: { ...best.meet, gap: Math.min(best.meet.gap, Math.max(best.meet.gap - fine(), floor)) }, look: best.look };
  };
  const spotOf = (t: DriveThing, kind: DriveSpot['kind'], { meet, look }: { meet: Meet; look: Look }, f: Foot): DriveSpot => {
    const { rear: c, turn, s } = look.pose;
    const [cs, sn] = [Math.cos(turn), Math.sin(turn)];
    const tall = kind === 'head' ? Math.min(meet.h, roofOf(look)) : kind === 'belly' ? car.belly! / look.cos : meet.h;
    const u = (meet.u - tall * look.sin) * look.cos;
    return { kind, id: t.id, gap: meet.gap, s, at: [c[0] + u * cs - meet.v * sn, c[1] + u * sn + meet.v * cs, meet.h + look.plane[0] + look.plane[1] * u], ...(kind === 'side' ? { part: partOf(meet, f) } : {}), ...(t.door ? { door: true as const } : {}), ...(t.rear ? { rear: true as const } : {}) };
  };
  const spots: DriveSpot[] = [];
  const sides: DriveSpot[] = [];
  const gates: ExpressId[] = [];
  let [near, low]: [DriveSpot | undefined, DriveSpot | undefined] = [undefined, undefined];
  const start = lookAt(0, 0);
  for (const [t, list] of by) {
    yield;
    if (t.gate) {
      if (list.some((i) => (sideAt(t, looks[i]!, 'foot', 0)?.gap ?? 0) < 0)) gates.push(t.id);
      continue;
    }
    const wide = yield* seek(list, REACH, (look, least) => sideAt(t, look, 'foot', least), true);
    const up = yield* seek(list, REACH, (look, least) => headAt(t, look, least), false);
    // 처음 선 자리에서 이미 것의 속에 들어 있으면 겉면과는 만나지 않는다
    const [cx, cy] = start.pose.rear;
    if (!(wide && wide.meet.gap < 0) && !t.ground && !t.door && insideAt(t.P, cx, cy, start.plane[0] + high / 2)) {
      const sunk: DriveSpot = { kind: 'side', id: t.id, gap: 0 - foot.side, body: 0 - body.side, s: 0, at: [cx, cy, start.plane[0]], part: 'left' };
      spots.push(sunk);
      sides.push(sunk);
      if (!near || sunk.gap < near.gap) near = sunk;
      continue;
    }
    const head = up && !(wide && wide.meet.gap < 0 && up.meet.gap < wide.meet.gap) ? spotOf(t, 'head', up, foot) : undefined;
    const flank = wide && !(head && head.gap < 0 && wide.meet.gap < 0) ? spotOf(t, 'side', wide, foot) : undefined;
    if (flank) {
      sides.push(flank);
      if (flank.gap < side) {
        const own = yield* seek(list, side + (car.mirror - car.wide) / 2 + 2 * FINE, (look, least) => sideAt(t, look, 'body', least), true);
        spots.push({ ...flank, body: own?.meet.gap ?? flank.gap });
      }
      if (!near || flank.gap < near.gap) near = flank;
    }
    if (head) {
      if (head.gap < over) spots.push(head);
      if (!low || head.gap < low.gap) low = head;
    }
    if (t.ground && car.belly !== undefined) {
      const own = yield* seek(list, 0, (look, least) => bellyAt(t, look, least), false);
      if (own) spots.push(spotOf(t, 'belly', own, body));
    }
    if (car.belly !== undefined && floorAt > LIP && !(wide && wide.meet.gap < 0)) {
      let best: { h: number; look: Look } | null = null;
      for (const i of list) ((h) => h > (best?.h ?? -Infinity) && (best = { h, look: looks[i]! }))(lowAt(t, looks[i]!));
      if (best) ((b: { h: number; look: Look }) => spots.push({ kind: 'low', id: t.id, gap: b.h, s: b.look.pose.s, at: [...b.look.pose.front, b.look.plane[0] + b.h] }))(best);
    }
  }
  const order = (x: DriveSpot): number => (x.kind === 'low' ? 1e3 : x.gap);
  spots.sort((a, b) => order(a) - order(b) || a.s - b.s);
  const own = { spots, sides, ...(near ? { near } : {}), ...(low ? { low } : {}), lost, steps, gates, seat };
  if (brief) return { ...own, area: [], line: [] };
  // ───────── 쓸고 간 자리 ─────────
  // 도는 동안 안쪽 옆은 뒷바퀴 축의 곁에서 엇갈린다: 축의 앞과 뒤로 나눠 이어 두르면 그 데가 메워지지 않는다
  const parts: Segs = [];
  const halved = (p: Pose): P2[][] => [cornersOf(p, 0, foot.fore, foot.side), cornersOf(p, foot.back, 0, foot.side)];
  let was = halved(drive.pose(0));
  let [s, turn] = [0, drive.pose(0).turn];
  for (let i = 1, n = Math.max(1, Math.ceil(long / NODE)); i <= n; i++) {
    const now = drive.pose((long * i) / n);
    if (i < n && now.s - s < 1 && Math.abs(now.turn - turn) < SWING) continue;
    const next = halved(now);
    next.forEach((p, k) => segsOf(hullOf([...was[k]!, ...p], 1e-6).flat(), parts));
    [was, s, turn] = [next, now.s, now.turn];
  }
  if (!(long > 0)) for (const p of was) segsOf(p.flat(), parts);
  const area = (yield* outlineOf([parts], (has) => has(0))) ?? parts;
  // ───────── 길을 따라 본 줄 ─────────
  const line: DriveSwept['line'] = [];
  for (const [i, look] of looks.entries()) {
    if (!(i & 15)) yield;
    const strip = shapeOf([[base - PACE / 2, 0 - foot.side], [base + PACE / 2, 0 - foot.side], [base + PACE / 2, foot.side], [base - PACE / 2, foot.side]]);
    const { front: z } = seat(look.pose.s);
    let sky = Infinity;
    for (const [t, list] of by) if (!t.gate && list.includes(i)) for (const [bin, from] of [[binsOf(t).rest, floorAt + 0.1], [binsOf(t).flat, OVER]] as const) if (bin) for (const p of seen(bin, { ...look, plane: [z, 0], cos: 1, sin: 0 }, strip, 0)) {
      const q = inside(half(p, 2, from, 1), strip);
      for (let k = 2; k < q.length; k += 3) sky = Math.min(sky, q[k]!);
    }
    line.push({ s: look.pose.s, z, sky: sky < Infinity ? z + sky : NaN });
  }
  return { ...own, area, line };
}
/** 차의 밑에서 바닥의 기울기가 1%p 넘게 바뀌는지: 두 축을 이은 기울기와, 두 축의 가운데 · 앞 끝 · 뒤 끝까지의 기울기를 견준다(136차 — 전에는 앞뒤 축의 높이 차만 보아, 고르게 기운 바닥에서 돌기만 해도 바뀐다고 했다) */
export function bentFloor(drive: Ride, deck: Deck, { seat }: Pick<DriveSwept, 'seat'>, { base, front, long }: Pick<Car, 'base' | 'front' | 'long'>): boolean {
  const spots = [base / 2, base + front, base + front - long];
  for (let s = 0; ; s = Math.min(drive.long, s + 0.25)) {
    const { front: zf, rear: zr } = seat(s);
    const { rear: [x, y], turn } = drive.pose(s);
    const lean = (zf - zr) / base;
    for (const u of spots) {
      const h = deck.on(x + Math.cos(turn) * u, y + Math.sin(turn) * u, zr + lean * u, RISE, DROP);
      // 기울기가 1%p 바뀐 데에서 잴 데까지: 축의 가운데는 축간의 반, 끝은 축에서 나온 만큼
      const arm = u > base ? u - base : u < 0 ? 0 - u : base / 2;
      if (!Number.isNaN(h) && Math.abs(h - zr - lean * u) > Math.max(2e-3, (0.01 * arm) / (u > 0 && u < base ? 2 : 1))) return true;
    }
    if (s >= drive.long) return false;
  }
}
/** 바닥의 옆면을 좁게 나눠, 옆의 바닥보다 2 cm 넘게 드러난 데만 담는다 */
function shown(P: Float64Array, o: number, n: P3, deck: Deck, within: Box, out: number[]): void {
  const l = Math.hypot(n[0], n[1]) || 1;
  const [nx, ny] = [n[0] / l, n[1] / l];
  // 면을 따라 가로로 잰 자리와 높이. 세모를 가로로 STRIP마다 자른다
  const p: Poly = [];
  for (let k = 0; k < 9; k += 3) p.push(P[o + k + 1]! * nx - P[o + k]! * ny, P[o + k]! * nx + P[o + k + 1]! * ny, P[o + k + 2]!);
  const [x0, y0, x1, y1] = [Math.min(P[o]!, P[o + 3]!, P[o + 6]!), Math.min(P[o + 1]!, P[o + 4]!, P[o + 7]!), Math.max(P[o]!, P[o + 3]!, P[o + 6]!), Math.max(P[o + 1]!, P[o + 4]!, P[o + 7]!)];
  if (x0 > within[2] || x1 < within[0] || y0 > within[3] || y1 < within[1]) return;
  const [s0, s1] = [Math.min(p[0]!, p[3]!, p[6]!), Math.max(p[0]!, p[3]!, p[6]!)];
  for (let s = s0; s < s1 - 1e-9 || s === s0; s += STRIP) {
    const q = s1 - s0 > STRIP ? half(half(p, 0, s, 1), 0, Math.min(s1, s + STRIP), -1) : p;
    if (q.length < 9) continue;
    let top = 0;
    for (let i = 3; i < q.length; i += 3) if (q[i + 2]! > q[top + 2]!) top = i;
    const [u, v, z] = [q.reduce((m, x, i) => (i % 3 ? m : m + x / (q.length / 3)), 0), q[top + 1]!, q[top + 2]!];
    const at = (by: number): number => deck.on(0 - u * ny + (v + by) * nx, u * nx + (v + by) * ny, z, THICK, LIP);
    if (!Number.isNaN(at(4e-3)) && !Number.isNaN(at(-4e-3))) continue;
    for (let i = 3; i + 3 < q.length; i += 3) for (const k of [0, i, i + 3]) out.push(0 - q[k]! * ny + q[k + 1]! * nx, q[k]! * nx + q[k + 1]! * ny, q[k + 2]!);
  }
}
