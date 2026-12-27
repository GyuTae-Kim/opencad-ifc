/**
 * 바퀴로 갈 수 있는 길을 찾는 셈(116차, 순수 — DOM 없음). 무엇을 모으는지는 wheeljobs.ts, 넣은 값은 wheelbook.ts, 표와 그림은 wheelsheet.ts. 좌표는 장면의 m.
 *
 * - 바퀴 달린 것을 위에서 본 원으로 본다: 지름이 넣은 폭이다. 원의 가운데가 갈 수 있는 자리는 바닥에서 막는 것과 바닥의 끝을 반지름만큼 뗀 데다. 그 자리의 덩어리들이 이어졌는지로 갈 수 있는지를 안다. 몸이 긴 것이 모퉁이를 도는 것은 돌 자리로만 본다
 * - 바닥은 그려진 윗면이다(바닥판 · 마감 · 경사로). 두 면이 맞닿은 데의 높이 차가 넣은 턱까지면 넘어가고, 넘으면 거기는 벽과 같다. 면과 면 사이의 틈은 30 mm까지만 이어진 것으로 본다. 기운 면은 넣은 물매까지만 간다. 계단(IfcStair)의 단은 단의 높이와 상관없이 바퀴가 가는 바닥이 아니다
 * - 막는 것은 바닥에서 넣은 턱보다 높이 솟은 것과 1.8 m 아래에 있는 모든 것이다. 기운 면에서는 그 면에서 잰 높이다
 * - 문: 개구부의 폭에서 넣은 값(문틀과 문짝의 두께)을 뺀 폭이 비었다. 두 짝이면 넓은 한 짝만 연 것으로 보고, 고르면 두 짝을 다 연 것으로 본다. 개구부의 밑이나 문틀의 밑틀이 바닥보다 높으면 그것도 턱이다. 회전문은 지나지 않는다.
 *   문 자리의 마감이 그려지지 않아 양쪽 바닥보다 낮으면 낮은 쪽의 높이로 채운다. 벽을 뚫지 않고 문만 그린 데도 문이 있는 만큼은 뚫린 것이다
 * - 들어가는 문은 사용자가 고른다. 그 문의 밖에 그려진 바닥이 없으면 땅(지형)의 높이, 그것도 없으면 안과 같은 높이로 본다. 층은 경사로와, 사용자가 고른 엘리베이터로만 건넌다. 엘리베이터의 칸은 그려진 것의 자리이고, 원이 그 안에 다 들어야 탄다
 * - 방마다: 들어가서 돌 자리(넣은 지름의 원)까지 갈 수 있으면 갈 수 있는 것, 들어서기만 하면 문까지만, 아니면 갈 수 없는 것이다. 방에 그려진 바닥이 없으면 모르는 것이다
 * - 막는 것: 바닥을 폭보다 좁은 데마다 나눈 조각과, 조각 사이의 좁은 데 · 턱 · 가파른 경사로를 이은 그림에서, 가 본 조각과 그 방의 조각 사이가 하나로 이어지면 그것만 고치면 되는 것이다. 둘 넘게 지나야 하면 모두 적는다
 * - 결정(2026-12-27): 30 mm · 1.8 m와, 턱으로 적는 가장 큰 높이 차 0.6 m, 셈의 여유 0.5 mm는 스스로 정했다
 * - 일의 양: 바닥마다 막는 것의 변의 수. 고친 뒤를 보는 그림은 조각과 좁은 데의 수
 */
import type { ExpressId } from '../contracts';
import { patchesOf } from './areagauge';
import { shadowOf } from './areajobs';
import { hullOf, soup } from './ductgauge';
import { Print } from './firegauge';
import { areaOf, Cover, loopsIn, Mass, outlineOf, segsOf, type Loops, type Segs } from './planarea';
import type { CutElement, Paced } from './plancut';
import { boxOf, Near, Seats, type Box } from './shelf';
import { printOf } from './walkjobs';
import { necksIn, Sight } from './walkmath';
import { slab } from './walksolve';

export type P2 = [number, number];
export type P3 = [number, number, number];

/** 바퀴가 갈 수도 있는 윗면. ramp는 경사로 요소의 것 */
export interface WheelTop {
  id: ExpressId;
  at: (p: Readonly<P2>) => number;
  bare: Segs;
  ramp?: true;
}
/** 선 것. floor는 윗면이 바닥인 것(그 윗면의 곁은 바닥의 끝으로 안다), wall은 문이 뚫을 수 있는 것 */
export interface WheelBody {
  id: ExpressId;
  el: CutElement;
  floor?: true;
  wall?: true;
}
/** 문. swing은 짝마다 [경첩이 왼쪽(0)인지 오른쪽(1)인지, 두 짝의 하나인지, 양쪽으로 열리는지]. 여는 쪽을 모르면 없다. slide는 여닫이가 아닌 것 */
export interface WheelDoor {
  id: ExpressId;
  c: P2;
  u: P2;
  n: P2;
  half: number;
  deep: number;
  /** 개구부의 밑의 높이와, 문틀의 밑틀의 윗면 */
  z: number;
  sill?: number;
  swing?: readonly (readonly [0 | 1, boolean, boolean])[];
  slide?: true;
  spin?: true;
  /** 두 짝이면 왼쪽 짝의 몫, 한쪽이 붙박이면 여는 쪽 */
  split?: number;
  only?: 0 | 1;
}
export interface WheelRoom {
  id: ExpressId;
  segs: Segs;
  lo: number;
  hi: number;
  /** 이 방의 층에 형상이 없는 벽이나 기둥이 있다 */
  blind?: true;
}
export interface WheelLift {
  id: ExpressId;
  el: CutElement;
}
export interface WheelWorld {
  tops: readonly WheelTop[];
  bodies: readonly WheelBody[];
  doors: readonly WheelDoor[];
  rooms: readonly WheelRoom[];
  lifts: readonly WheelLift[];
  /** 땅의 높이들 */
  ground: (x: number, y: number) => readonly number[];
}
export interface WheelRule {
  /** 지나는 것의 폭, 돌 때 드는 지름, 넘을 수 있는 턱(m), 가장 가파른 물매(높이 ÷ 길이), 경사로의 폭, 문의 폭에서 뺄 값 */
  wide: number;
  turn: number;
  step: number;
  slope: number;
  ramp?: number | undefined;
  less: number;
  /** 두 짝 문은 두 짝을 다 연 폭으로, 문짝이 도는 자리에서는 돌지 않게, 바닥판이 없는 방은 방의 밑면을 바닥으로 */
  pair?: true | undefined;
  swing?: true | undefined;
  base?: true | undefined;
  /** 들어가는 문과 타는 엘리베이터 */
  from: ReadonlySet<ExpressId>;
  lifts: ReadonlySet<ExpressId>;
}

export type WheelState = 'yes' | 'door' | 'no' | 'unknown';
/** 모르는 까닭: 바닥이 그려지지 않음 · 형상이 없는 벽이 있음 · 문이 어느 쪽으로 열리는지 모름 · 도형을 셈하지 못함 */
export type WheelWhy = 'floor' | 'blind' | 'swing' | 'math' | /** 이어진 데가 없음: 다른 층이거나 문이 없음 */ 'apart';
/** 막는 것: 문의 폭 · 문의 밑틀 · 회전문 · 바닥의 턱 · 좁은 데 · 경사로의 물매 · 경사로의 폭 */
export type BarKind = 'door' | 'sill' | 'spin' | 'step' | 'neck' | 'slope' | 'ramp';
export interface WheelBar {
  kind: BarKind;
  line: [P3, P3];
  /** 지금의 값과 넣은 값 */
  has: number;
  need: number;
  id?: ExpressId;
}
export interface WheelSeen {
  /** rooms의 차례 */
  room: number;
  state: WheelState;
  why?: WheelWhy;
  /** 고칠 것(bars의 차례). 하나면 그것만 고치면 된다 */
  bars: number[];
  /** 그것 말고도 하나만 고치면 되는 다른 데의 수 */
  other: number;
  /** 돌 자리가 모자란 방에서 돌 수 있는 가장 큰 지름 */
  turn?: number;
  /** 갈 수 있는 방에서 닿지 못하는 바닥의 넓이(m² — 0.5 m²가 넘을 때만) */
  lost?: number;
}
/** 그림에 그릴 한 바닥: 높이, 바퀴가 닿는 바닥, 막는 것 */
export interface WheelFloor {
  z: number;
  reach: Segs;
  solid: Segs;
}
export interface WheelSolved {
  rooms: WheelSeen[];
  bars: WheelBar[];
  floors: WheelFloor[];
  /** 들어가지 못한 들어가는 문, 원이 다 들지 않거나 서는 데가 하나뿐인 엘리베이터 */
  shut: ExpressId[];
  small: ExpressId[];
  /** 땅이나 바닥이 그려지지 않아 밖의 높이를 모르는 들어가는 문 */
  level: ExpressId[];
}

const HEAD = 1.8;
/** 면과 면 사이의 이어진 것으로 보는 틈, 턱으로 적는 가장 큰 높이 차, 셈의 여유 */
const JOINT = 0.03;
const TALL = 0.6;
const HAIR = 5e-4;
/** 넘지 못하는 턱을 막는 띠의 반폭 */
const SLIT = 2e-3;
/** 문의 옆에서 바닥을 찾아보는 거리들, 엘리베이터에서 층의 바닥까지 */
const PROBE = [0.05, 0.15, 0.3, 0.5] as const;
const DOCK = 0.6;
/** 둥근 귀를 나누는 각 */
const ARC = Math.PI / 32;

const dot = (a: Readonly<P2>, b: Readonly<P2>): number => a[0] * b[0] + a[1] * b[1];
const go = (o: Readonly<P2>, a: Readonly<P2>, s: number, b: Readonly<P2> = a, t = 0): P2 => [o[0] + a[0] * s + b[0] * t, o[1] + a[1] * s + b[1] * t];
const grown = ([x0, y0, x1, y1]: Box, by: number): Box => [x0 - by, y0 - by, x1 + by, y1 + by];
const all = (loops: Loops): Segs => loops.reduce<Segs>((l, p) => segsOf(p, l), []);
const pour = (to: Segs, from: Segs): void => {
  for (const v of from) to.push(v);
};
/** o에서 u로 s0 ~ s1, n으로 t0 ~ t1인 네모(속이 왼쪽) */
function quad(o: Readonly<P2>, u: Readonly<P2>, n: Readonly<P2>, [s0, s1]: Readonly<P2>, [t0, t1]: Readonly<P2>): Segs {
  const p = [go(o, u, s0, n, t0), go(o, u, s1, n, t0), go(o, u, s1, n, t1), go(o, u, s0, n, t1)];
  return segsOf((u[0] * n[1] - u[1] * n[0] > 0 ? p : p.reverse()).flat());
}
/** 고리를 속이 왼쪽이 되게 */
const wound = (p: readonly number[]): Segs => segsOf(areaOf(segsOf(p)) > 0 ? p : Array.from({ length: p.length }, (_, i) => p[p.length - 2 - (i - (i % 2)) + (i % 2)]!));
/** 구간들에서 다른 구간들을 뺀 것 */
function minus(from: readonly P2[], off: readonly P2[]): P2[] {
  return off.reduce<P2[]>((l, [a, b]) => l.flatMap(([p, q]): P2[] => (b <= p || a >= q ? [[p, q]] : [...(a > p ? [[p, a] as P2] : []), ...(b < q ? [[b, q] as P2] : [])])), from.map(([p, q]): P2 => [p, q]));
}
/** 도형의 안쪽 점 하나 */
function pointIn(cover: Cover, loops: Loops): P2 | null {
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

/** 바닥 한 면 */
interface Face {
  id: ExpressId;
  at: (p: Readonly<P2>) => number;
  segs: Segs;
  print: Print;
  /** x와 y로 1 m 갈 때 오르는 높이 */
  lean: P2;
  slope: number;
  /** 넣은 물매보다 가파름 */
  steep: boolean;
  /** 다른 면과 한 판으로 묶지 않는 기운 면 */
  apart: boolean;
}
/** 맞닿은 두 면의 변. n은 i에서 j로. dz는 두 끝에서의 높이 차 */
interface Seam {
  i: number;
  j: number;
  a: P2;
  b: P2;
  u: P2;
  n: P2;
  long: number;
  dz: P2;
  pass: boolean;
}
/** 문의 자리를 바닥에 맞춰 잰 것: 벽의 두 면, 빈 폭, 가운데 줄의 자리, 문을 통째로 막는 턱 */
interface Gate {
  door: WheelDoor;
  t: P2;
  /** 연 폭의 두 끝(u를 따라) */
  open: P2;
  clear: number;
  z: number;
  lip: number;
}
/** 서로 이어진 면들의 판 */
interface Sheet {
  faces: number[];
  wide: number;
  free: Segs;
  solid: Segs;
  /** 이웃한 판의 어귀까지 더한 것 */
  whole: Segs;
  steep: boolean;
}
/** 원의 가운데가 이어서 갈 수 있는 자리 하나 */
interface Spot {
  sheet: number;
  /** 방마다 견주므로 나눠 담아 둔다 */
  segs: Mass;
  print: Print;
  at: P2;
}
/** 바닥을 좁은 데마다 나눈 조각 */
interface Piece {
  sheet: number;
  segs: Mass;
  print: Print;
  cost: WheelBar[];
}

/** 기운 면에서 잰 높이가 되게 요소를 눌러 편 것 */
function pressed(el: CutElement, { at }: Face, off: (segs: Segs) => Segs): CutElement {
  const box = el.bbox!;
  const o = [box[0]!, box[1]!, 0] as const;
  let [lo, hi] = [Infinity, -Infinity];
  const meshes = el.meshes.map((m) => {
    const { P, T } = soup({ ...el, meshes: [m] });
    const positions = new Float32Array(P.length);
    for (let i = 0; i < P.length; i += 3) {
      const z = P[i + 2]! - at(off([P[i]!, P[i + 1]!]) as P2);
      [lo, hi] = [Math.min(lo, z), Math.max(hi, z)];
      positions.set([P[i]! - o[0], P[i + 1]! - o[1], z], i);
    }
    return { positions, indices: Uint32Array.from(T, (v) => v / 3), origin: o, ...(m.closed === undefined ? {} : { closed: m.closed }) };
  });
  return { ...el, meshes, bbox: [box[0]!, box[1]!, lo, box[3]!, box[4]!, hi] };
}

/** 문의 연 폭: 두 짝이면 넓은 한 짝만(pair면 둘 다). 넣은 값을 양쪽에서 반씩 뺀다 */
export function openOf({ half, split, only }: Pick<WheelDoor, 'half' | 'split' | 'only'>, { less, pair }: Pick<WheelRule, 'less' | 'pair'>): P2 {
  const mid = split === undefined ? half : -half + 2 * half * split;
  const left = only === undefined ? mid >= 0 : only === 0;
  const [from, to] = split === undefined || (pair && only === undefined) ? [-half, half] : left ? [-half, mid] : [mid, half];
  return [from + less / 2, to - less / 2];
}

/** 셈한 자리들을 값이 바뀌어도 다시 쓰게 간직하는 것(요소와 높이마다) */
export type WheelCache = Map<string, Segs>;

/** 원점을 건물의 가운데로 옮겨 셈한다: 원점에서 멀수록 도형을 셈할 때 하나로 보는 거리가 커져(planarea.ts), 가는 막이가 묻힌다 */
export function* gaugeWheels(world: WheelWorld, rule: WheelRule, cache: WheelCache = new Map()): Paced<WheelSolved | null> {
  const all_ = world.tops.length ? boxOf(world.tops.flatMap((t) => ((b) => [b[0], b[1], b[2], b[3]])(boxOf(t.bare)))) : [0, 0, 0, 0];
  const o: P2 = [Math.round((all_[0]! + all_[2]!) / 2), Math.round((all_[1]! + all_[3]!) / 2)];
  const off = (segs: Segs, by: 1 | -1 = -1): Segs => segs.map((v, i) => v + by * o[(i % 2) as 0 | 1]);
  const back = (p: Readonly<P2>): P2 => [p[0] + o[0], p[1] + o[1]];
  const got = yield* solved({
    ...world, off, ground: (x, y) => world.ground(x + o[0], y + o[1]),
    tops: world.tops.map((t) => ({ ...t, bare: off(t.bare), at: (p) => t.at(back(p)) })),
    doors: world.doors.map((d) => ({ ...d, c: [d.c[0] - o[0], d.c[1] - o[1]] as P2 })),
    rooms: world.rooms.map((r) => ({ ...r, segs: off(r.segs) })),
  }, rule, cache);
  return got && { ...got, bars: got.bars.map((b) => ({ ...b, line: b.line.map(([x, y, z]) => [x + o[0], y + o[1], z]) as [P3, P3] })), floors: got.floors.map((f) => ({ ...f, reach: off(f.reach, 1), solid: off(f.solid, 1) })) };
}

function* solved(world: WheelWorld & { /** 장면의 도형을 셈하는 자리로 */ off(segs: Segs): Segs }, rule: WheelRule, cache: WheelCache): Paced<WheelSolved | null> {
  const { wide, step } = rule;
  const { off } = world;
  const boxed = ({ el: { bbox: b } }: Pick<WheelBody, 'el'>): Box => off([b![0]!, b![1]!, b![3]!, b![4]!]) as Box;
  const faces: Face[] = [];
  const put = (id: ExpressId, at: Face['at'], segs: Segs, ramp?: true): number => {
    const print = new Print(segs);
    const [x, y] = [(print.box[0] + print.box[2]) / 2, (print.box[1] + print.box[3]) / 2];
    const z = at([x, y]);
    const lean: P2 = [at([x + 1, y]) - z, at([x, y + 1]) - z];
    const slope = Math.hypot(...lean);
    const steep = slope > rule.slope + 1e-5 && slope > 1e-3;
    return faces.push({ id, at, segs, print, lean, slope, steep, apart: steep || slope > 0.025 || (!!ramp && slope > 1e-3) }) - 1;
  };
  for (const t of world.tops) if (t.bare.length) put(t.id, t.at, t.bare, t.ramp);
  const real = faces.length;
  // 바닥이 그려지지 않은 방
  const early = new Seats(faces.map((f) => f.print.box));
  const masses = faces.map((f) => new Mass(f.segs));
  const bald = new Set<number>();
  for (const [k, room] of world.rooms.entries()) {
    yield;
    const own = early.at(boxOf(room.segs)).filter((i) => ((z) => z > room.lo - 0.35 && z < room.lo + 1.2)(faces[i]!.at([(faces[i]!.print.box[0] + faces[i]!.print.box[2]) / 2, (faces[i]!.print.box[1] + faces[i]!.print.box[3]) / 2])));
    const laid = own.length ? yield* outlineOf([room.segs, ...own.map((i) => masses[i]!)], (has) => has(0) && own.some((_, i) => has(i + 1))) : [];
    if (!laid) return null;
    if (areaOf(laid) >= 0.5 * Math.abs(areaOf(room.segs))) continue;
    if (!rule.base) bald.add(k);
    else {
      const rest = laid.length ? yield* outlineOf([room.segs, ...own.map((i) => masses[i]!)], (has) => has(0) && !own.some((_, i) => has(i + 1))) : room.segs;
      if (!rest) return null;
      put(room.id, () => room.lo, rest);
    }
  }
  // 고른 엘리베이터의 칸: 그 곁에 있는 층의 바닥마다 하나
  const cabins: { lift: number; z: number; segs: Segs }[] = [];
  for (const [k, { id, el }] of world.lifts.entries()) {
    if (!rule.lifts.has(id)) continue;
    const { P } = soup(el);
    const ring = off(hullOf(Array.from({ length: P.length / 3 }, (_, i): P2 => [P[i * 3]!, P[i * 3 + 1]!]), 1e-3).flat());
    if (ring.length < 6) continue;
    const segs = segsOf(ring);
    const levels = new Seats(faces.map((f) => f.print.box)).at(grown(boxOf(ring), DOCK)).flatMap((i) => {
      const f = faces[i]!;
      if (f.apart) return [];
      // 칸의 변에서 바깥으로 나가 본 데에 그 바닥이 있는지
      const met = ring.some((_, p) => p % 2 === 0 && [0.25, 0.5, 0.75].some((s) => [0.02, 0.15, 0.3, 0.45, DOCK].some((t) => {
        const [a, b]: [P2, P2] = [[ring[p]!, ring[p + 1]!], [ring[(p + 2) % ring.length]!, ring[(p + 3) % ring.length]!]];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        return f.print.cover.has(a[0] + (b[0] - a[0]) * s + ((b[1] - a[1]) / l) * t, a[1] + (b[1] - a[1]) * s + ((a[0] - b[0]) / l) * t);
      })));
      return met ? [f.at([ring[0]!, ring[1]!])] : [];
    }).sort((a, b) => a - b).filter((z, i, l) => !i || z - l[i - 1]! > 0.02);
    for (const z of levels) {
      cabins.push({ lift: k, z, segs });
      put(id, () => z, segs);
    }
  }

  // 문: 벽의 두께와 양쪽 바닥의 높이, 문 자리의 바닥
  const walls = world.bodies.filter((b) => b.wall);
  const wallSeats = new Seats(walls.map(boxed));
  const shadows = new Map<WheelBody, Print>();
  const shadow = (b: WheelBody): Print => shadows.get(b) ?? shadows.set(b, new Print(off(shadowOf(b.el)))).get(b)!;
  const thick = ({ c, u, n, half, deep, z }: WheelDoor): P2 => {
    const by = wallSeats.at([c[0] - half - 0.2, c[1] - half - 0.2, c[0] + half + 0.2, c[1] + half + 0.2]).map((i) => walls[i]!).filter(({ el: { bbox: b } }) => b![2]! < z + 1.5 && b![5]! > z + 0.3);
    // 문 위에 걸친 벽이 문이 난 벽이다(복도의 끝을 다 차지한 문은 양옆이 직각인 벽이다). 문이 벽만큼 높으면 옆의 벽으로
    for (const s of [0, half + 0.03, 0 - half - 0.03]) {
      const spans = by.flatMap((b) => shadow(b).along(go(c, u, s), n)).filter(([a, b]) => a < 0.3 && b > -0.3 && b - a < 1);
      if (spans.length) return [spans.reduce((m, x) => Math.min(m, x[0]), Infinity), spans.reduce((m, x) => Math.max(m, x[1]), -Infinity)];
    }
    return [-Math.max(deep, 0.05), Math.max(deep, 0.05)];
  };
  const level: ExpressId[] = [];
  /** 밖의 자리를 따로 둔 문과 그 쪽(n의 뒤가 0, 앞이 1) */
  const yards = new Map<ExpressId, 0 | 1>();
  const gates: Gate[] = [];
  /** 문 자리에 높인 바닥이 덮은 낮은 면들 */
  const raised: { segs: Segs; z: number }[] = [];
  /** 문을 통째로 막는지, 지나지 못하는지 */
  const sealed = ({ door: { spin }, lip, clear }: Gate): boolean => !!spin || lip > step + HAIR || clear < 0.05;
  const barred = (g: Gate): boolean => sealed(g) || g.clear < wide - 2 * HAIR;
  const faceAt = (p: P2, from: number, to: number, near: number): number => {
    let best = -1;
    let far = Infinity;
    faces.forEach((f, i) => {
      if (p[0] < f.print.box[0] || p[0] > f.print.box[2] || p[1] < f.print.box[1] || p[1] > f.print.box[3]) return;
      const z = f.at(p);
      if (z < from || z > to || Math.abs(z - near) >= far || !f.print.cover.has(...p)) return;
      [best, far] = [i, Math.abs(z - near)];
    });
    return best;
  };
  for (const door of world.doors) {
    yield;
    const { c, u, n, half, id } = door;
    const t = thick(door);
    const look = (s: 1 | -1): { z: number; t: number } | null => {
      for (const more of PROBE) {
        const far = (s > 0 ? t[1] : t[0]) + s * more;
        const p = go(c, n, far);
        const f = faceAt(p, door.z - TALL, door.z + 0.3, door.z);
        if (f >= 0) return { z: faces[f]!.at(p), t: far };
      }
      return null;
    };
    let ends = [look(-1), look(1)] as [ReturnType<typeof look>, ReturnType<typeof look>];
    if (rule.from.has(id) && ends.some((e) => e) && !ends.every((e) => e)) {
      // 들어가는 문의 밖: 땅의 높이나, 안과 같은 높이로 자리를 하나 둔다
      const s = ends[0] ? 1 : -1;
      const inner = (ends[0] ?? ends[1])!.z;
      const face = s > 0 ? t[1] : t[0];
      const land = world.ground(...go(c, n, face + s * 0.4)).filter((z) => z > inner - 1.5 && z < inner + 0.3);
      const z = land.length ? land.reduce((m, v) => Math.max(m, v)) : inner;
      if (!land.length) level.push(id);
      yards.set(id, s > 0 ? 1 : 0);
      const reach: P2 = s > 0 ? [face, face + 2 * wide + 0.6] : [face - 2 * wide - 0.6, face];
      put(id, () => z, quad(c, u, n, [-half - wide, half + wide], reach));
      ends = [look(-1), look(1)];
    }
    const [a, b] = ends;
    const open = openOf(door, rule);
    const z = a && b ? Math.min(a.z, b.z) : (a?.z ?? b?.z ?? door.z);
    // 양쪽 바닥의 높은 쪽보다 솟은 것만 밑틀이다. 넘는 높이는 낮은 쪽에서 잰다
    const top = Math.max(door.z, door.sill ?? -Infinity);
    const lip = top > Math.max(a?.z ?? z, b?.z ?? z) + 1e-3 ? top - z : 0;
    if (a ?? b) gates.push({ door, t, open, clear: open[1] - open[0], z, lip: lip < TALL + 0.3 ? lip : 0 });
    if (!a || !b) continue;
    // 벽 밑과 문 자리에 바닥이 없거나 양쪽보다 낮으면 채운다
    const on: P2[] = [];
    faces.forEach((f) => {
      if (f.print.box[0] > c[0] + 1.6 || f.print.box[2] < c[0] - 1.6 || f.print.box[1] > c[1] + 1.6 || f.print.box[3] < c[1] - 1.6) return;
      const here = f.at(c);
      if (here > z - 1e-3 && here < z + 0.3) on.push(...f.print.along(c, n));
    });
    for (const [t0, t1] of minus([[a.t, b.t]], on)) {
      if (t1 - t0 < 2e-3) continue;
      // 벽의 두께를 지난 데(엘리베이터의 칸까지의 틈)는 벽이 좁히지 않는다
      const segs = [[Math.max(t0, t[0]), Math.min(t1, t[1]), half + 0.02], [t0, Math.min(t1, t[0]), half + wide], [Math.max(t0, t[1]), t1, half + wide]].flatMap(([p, q, w]) => (q! - p! > 1e-4 ? quad(c, u, n, [-w!, w!], [p!, q!]) : []));
      put(id, () => z, segs);
      raised.push({ segs, z });
    }
  }
  for (const f of faces) {
    const over = raised.filter((r) => ((b) => b[0] < f.print.box[2] && b[2] > f.print.box[0] && b[1] < f.print.box[3] && b[3] > f.print.box[1])(boxOf(r.segs)) && ((z) => z < r.z - 1e-3 && z > r.z - TALL)(f.at([r.segs[0]!, r.segs[1]!])));
    if (!over.length) continue;
    const left = yield* outlineOf([f.segs, over.flatMap((r) => r.segs)], (has) => has(0) && !has(1));
    if (!left) return null;
    [f.segs, f.print] = [left, new Print(left)];
  }

  // 면마다 막는 것
  const bodySeats = new Seats(world.bodies.map(boxed));
  const riding = new Set(world.lifts.flatMap((l) => (rule.lifts.has(l.id) ? [l.id] : [])));
  const stands: Segs[] = [];
  for (const f of faces) {
    yield;
    const grow = [...f.segs];
    for (let i = 0; i + 3 < f.segs.length; i += 4) slab([f.segs[i]!, f.segs[i + 1]!], [f.segs[i + 2]!, f.segs[i + 3]!], JOINT + 2e-3, grow);
    const [walled, other]: [Segs, Segs] = [[], []];
    const box = f.print.box;
    const tilt = Math.abs(f.lean[0]) * (box[2] - box[0]) + Math.abs(f.lean[1]) * (box[3] - box[1]) > 2e-3;
    const z = f.at([(box[0] + box[2]) / 2, (box[1] + box[3]) / 2]);
    for (const k of f.segs.length ? bodySeats.at(grown(box, JOINT)) : []) {
      const b = world.bodies[k]!;
      if (riding.has(b.id)) continue;
      const low = b.floor ? 0.5 : step + HAIR;
      const print = (el: CutElement, base: number): Segs => (el.bbox![2]! >= base + HEAD || el.bbox![5]! <= base + low ? [] : off(printOf(el, base + low, base + HEAD)));
      let segs: Segs;
      if (tilt) segs = print(pressed(b.el, f, off), 0);
      else {
        const key = `${b.id} ${k} ${z.toFixed(4)} ${low}`;
        segs = cache.get(key) ?? cache.set(key, print(b.el, z)).get(key)!;
      }
      if (segs.length) (pour(b.wall ? walled : other, segs), yield);
    }
    const holes = gates.flatMap(({ door: { c, u, n, half }, t, z: at }) => (Math.abs(f.at(c) - at) < TALL && c[0] > box[0] - 2 && c[0] < box[2] + 2 && c[1] > box[1] - 2 && c[1] < box[3] + 2 ? quad(c, u, n, [-half, half], [t[0] - 0.01, t[1] + 0.01]) : []));
    const own = walled.length || other.length ? yield* outlineOf([grow, walled, other, holes], (has) => has(0) && (has(2) || (has(1) && !has(3)))) : [];
    if (!own) return null;
    stands.push(own);
  }

  // 면과 면의 이음
  const seams: Seam[] = [];
  const seats = new Seats(faces.map((f) => f.print.box));
  for (const [i, f] of faces.entries()) {
    yield;
    for (let k = 0; k + 3 < f.segs.length; k += 4) {
      const [a, b]: [P2, P2] = [[f.segs[k]!, f.segs[k + 1]!], [f.segs[k + 2]!, f.segs[k + 3]!]];
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (long < 2e-3) continue;
      const u: P2 = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
      const n: P2 = [u[1], 0 - u[0]];
      const found: { j: number; from: number; to: number; dz: P2; pass: boolean }[] = [];
      for (const j of seats.at(grown(boxOf([...a, ...b]), JOINT + 2e-3))) {
        const o = faces[j]!;
        for (const [s0, s1] of o.print.along(go(a, n, JOINT + 1e-3), u)) {
          const [from, to] = [Math.max(0, s0), Math.min(long, s1)];
          if (to - from < 2e-3) continue;
          const rise = (s: number): number => ((p) => o.at(p) - f.at(p))(go(a, u, s));
          const [z0, z1] = [rise(from), rise(to)];
          // 높이 차가 턱의 값과 같아지는 자리에서 나눈다
          const cuts = [step + HAIR, -step - HAIR, TALL, -TALL].flatMap((v) => (z0 < v !== z1 < v ? [from + ((to - from) * (v - z0)) / (z1 - z0)] : [])).sort((p, q) => p - q);
          [from, ...cuts, to].forEach((s, m, l) => {
            const e = l[m + 1];
            if (e === undefined || e - s < 1e-3) return;
            const mid = Math.abs(rise((s + e) / 2));
            if (mid <= TALL) found.push({ j, from: s, to: e, dz: [rise(s), rise(e)], pass: mid <= step + HAIR });
          });
        }
      }
      const pass = found.filter((x) => x.pass);
      const add = (j: number, [s, e]: Readonly<P2>, dz: P2, ok: boolean): void => void (e - s > 1e-3 && seams.push({ i, j, a: go(a, u, s), b: go(a, u, e), u, n, long: e - s, dz, pass: ok }));
      for (const x of pass) add(x.j, [x.from, x.to], x.dz, true);
      for (const x of found) if (!x.pass) for (const part of minus([[x.from, x.to]], pass.map((y): P2 => [y.from, y.to]))) add(x.j, part, x.dz, false);
    }
  }

  // 판: 평평한 면은 이어진 것끼리, 기운 면은 저마다
  const root = faces.map((_, i) => i);
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i]!)));
  for (const s of seams) if (s.pass && !faces[s.i]!.apart && !faces[s.j]!.apart) root[find(s.i)] = find(s.j);
  const by = new Map<number, number[]>();
  faces.forEach((f, i) => f.segs.length && ((r) => by.get(r)?.push(i) ?? by.set(r, [i]))(find(i)));
  const sheets: Sheet[] = [];
  const sheetOf = faces.map(() => -1);
  /** 문이 놓인 판 */
  const home = gates.map(() => -1);
  for (const own of by.values()) {
    yield;
    const k = sheets.length;
    for (const i of own) sheetOf[i] = k;
    const { apart, steep } = faces[own[0]!]!;
    const floor = own.flatMap((i) => faces[i]!.segs);
    const shut: Segs = [];
    /** 막은 것이 정말 막혔는지 볼 점들 */
    const stops: P2[] = [];
    for (const s of seams) {
      if (sheetOf[s.i] !== k) continue;
      if (s.pass && find(s.j) === find(s.i)) pour(floor, quad(s.a, s.u, s.n, [0, s.long], [-1e-3, JOINT + 2e-3]));
      else if (!s.pass) (slab(s.a, s.b, SLIT, shut), stops.push(go(s.a, s.u, s.long / 2)));
    }
    gates.forEach((g, m) => {
      const { door: { c, u, n, half }, t, open } = g;
      const mid = (t[0] + t[1]) / 2;
      const on = own.some((i) => Math.abs(faces[i]!.at(go(c, n, mid)) - g.z) < 0.3 && faces[i]!.print.cover.has(...go(c, n, mid)));
      if (!on) return;
      home[m] = k;
      const shutAll = sealed(g);
      if (shutAll) (pour(shut, quad(c, u, n, [-half - 0.1, half + 0.1], [mid - 5e-3, mid + 5e-3])), stops.push(go(c, n, mid)));
      // 연 폭의 끝을 뾰족하게: 좁은 데가 하나다
      else for (const [tip, back] of [[open[0], -half - 0.1], [open[1], half + 0.1]] as const) pour(shut, wound([...go(c, u, tip, n, mid), ...[[tip, -1], [back, -1], [back, 1], [tip, 1]].flatMap(([x, y], e) => go(c, u, x! + (e % 3 ? 0 : 0.01 * Math.sign(back - tip)), n, mid + 0.01 * y!))]));
    });
    const solid = own.flatMap((i) => stands[i]!);
    const free = yield* outlineOf([floor, [...solid, ...shut]], (has) => has(0) && !has(1));
    if (!free) return null;
    // 가는 막이가 셈에서 묻혔으면 답하지 않는다: 막힌 데를 갈 수 있다고 하지 않게
    const seen = new Cover(free);
    if (stops.some((p) => seen.has(...p))) return null;
    sheets.push({ faces: own, wide: apart && !steep ? Math.max(wide, rule.ramp ?? 0) : apart ? Math.max(wide, rule.ramp ?? 0) : wide, free, solid, whole: free, steep });
  }
  const joints = seams.filter((s) => s.pass && sheetOf[s.i]! !== sheetOf[s.j]!);
  const frees = sheets.map((s) => new Cover(s.free));
  /** 판마다 이어진 이웃 판들 */
  const beyond = sheets.map((_, k) => [...new Set(joints.flatMap((x) => (sheetOf[x.i] === k ? [sheetOf[x.j]!] : [])))]);
  for (const [k, s] of sheets.entries()) {
    const own = joints.filter((x) => sheetOf[x.i] === k);
    if (!own.length) continue;
    yield;
    const r = s.wide / 2 + 0.05;
    const aprons: Segs = [];
    for (const x of own) {
      const part = yield* outlineOf([sheets[sheetOf[x.j]!]!.free, quad(x.a, x.u, x.n, [-r, x.long + r], [-1e-3, r])], (has) => has(0) && has(1));
      if (!part) return null;
      pour(aprons, part);
      pour(aprons, quad(x.a, x.u, x.n, [0, x.long], [-1e-3, JOINT + 2e-3]));
    }
    const whole = yield* outlineOf([[...s.free, ...aprons], [...s.solid, ...own.flatMap((x) => stands[x.j]!)]], (has) => has(0) && !has(1));
    if (!whole) return null;
    s.whole = whole;
  }

  // 원의 가운데가 갈 수 있는 자리들
  const spots: Spot[] = [];
  for (const [k, s] of sheets.entries()) {
    const core = yield* inset(s.whole, s.wide / 2 - HAIR);
    const kept = core && s.whole !== s.free ? yield* outlineOf([core, s.free], (has) => has(0) && has(1)) : core;
    if (!kept) return null;
    for (const { loops } of patchesOf(loopsIn(kept))) {
      const segs = all(loops);
      const print = new Print(segs);
      const at = pointIn(print.cover, loops);
      if (at) spots.push({ sheet: k, segs: new Mass(segs), print, at });
    }
    yield;
  }
  const zAt = (sheet: number, p: P2): number => sheets[sheet]!.faces.reduce((m, i) => (faces[i]!.print.cover.has(...p) ? Math.max(m, faces[i]!.at(p)) : m), -Infinity);
  const spotSeats = new Seats(spots.map((s) => s.print.box));
  const next: number[][] = spots.map(() => []);
  const link = (a: number, b: number): void => void (next[a]!.push(b), next[b]!.push(a));
  /** 변을 따라 by만큼 안으로 들어간 줄에서 그 판의 자리마다의 구간 */
  const ranges = (sheet: number, s: Seam, by: number): { k: number; span: P2 }[] => {
    const o = go(s.a, s.n, by);
    return spotSeats.at(grown(boxOf([...o, ...go(o, s.u, s.long)]), 1e-3)).flatMap((k) => (spots[k]!.sheet === sheet ? spots[k]!.print.along(o, s.u).flatMap(([p, q]) => ((x, y) => (y - x > 1e-4 ? [{ k, span: [x, y] as P2 }] : []))(Math.max(0, p), Math.min(s.long, q))) : []));
  };
  for (const s of joints) {
    if (sheetOf[s.i]! > sheetOf[s.j]!) continue;
    const [here, there] = [ranges(sheetOf[s.i]!, s, -1.5e-3), ranges(sheetOf[s.j]!, s, JOINT + 2e-3).concat(ranges(sheetOf[s.j]!, s, 1.5e-3))];
    for (const a of here) for (const b of there) if (Math.min(a.span[1], b.span[1]) - Math.max(a.span[0], b.span[0]) > 1e-4) link(a.k, b.k);
  }
  // 엘리베이터: 칸 안에 원이 다 드는 자리
  const small: ExpressId[] = [];
  const fits = new Set<ExpressId>();
  const decks = cabins.map((): number[] => []);
  for (const [k, { id }] of world.lifts.entries()) {
    if (!riding.has(id)) continue;
    const own = cabins.flatMap((c, i) => (c.lift === k ? [i] : []));
    const core = own.length ? yield* inset(cabins[own[0]!]!.segs, wide / 2 - HAIR) : [];
    if (!core) return null;
    for (const i of core.length ? own : [])
      for (const s of spotSeats.at(boxOf(core))) {
        const met = Math.abs(zAt(spots[s]!.sheet, spots[s]!.at) - cabins[i]!.z) < 2 ? yield* outlineOf([core, spots[s]!.segs], (has) => has(0) && has(1)) : [];
        if (!met) return null;
        const q = met.length ? pointIn(new Cover(met), loopsIn(met)) : null;
        if (q && Math.abs(zAt(spots[s]!.sheet, q) - cabins[i]!.z) < 0.02) decks[i]!.push(s);
      }
    const stops = own.map((i) => decks[i]!);
    if (core.length) fits.add(id);
    if (stops.filter((l) => l.length).length < 2) small.push(id);
    stops.flat().forEach((s, i, l) => i && link(l[0]!, s));
  }

  // 돌 자리: 평평한 판에서. 문짝이 도는 자리를 빼고, 어느 쪽으로 열리는지 모르는 문은 양쪽을 다 뺀 것과 견준다
  const [sure, maybe]: [Segs[], Segs[]] = [sheets.map(() => []), sheets.map(() => [])];
  if (rule.swing)
    gates.forEach(({ door, t }, m) => {
      const k = home[m]!;
      if (k < 0 || door.slide || door.spin) return;
      const [left, right] = door.split === undefined ? [2 * door.half, 2 * door.half] : [2 * door.half * door.split, 2 * door.half * (1 - door.split)];
      const sector = (side: 0 | 1, way: 1 | -1, long: number): Segs => {
        const o = go(door.c, door.u, side ? door.half : -door.half, door.n, way > 0 ? t[1] : t[0]);
        const shutWay: P2 = side ? [0 - door.u[0], 0 - door.u[1]] : door.u;
        const p = [...o, ...Array.from({ length: 9 }, (_, i) => ((a) => go(o, shutWay, (Math.cos(a) * long) / Math.cos(Math.PI / 32), door.n, (way * Math.sin(a) * long) / Math.cos(Math.PI / 32)))((i * Math.PI) / 16)).flat()];
        return wound(p);
      };
      if (door.swing) for (const [side, , both] of door.swing) for (const way of both ? ([1, -1] as const) : ([1] as const)) pour(sure[k]!, sector(side, way, side ? right : left));
      else for (const side of [0, 1] as const) for (const way of [1, -1] as const) pour(maybe[k]!, sector(side, way, 2 * door.half));
    });
  // 문은 닫고 돈다: 문 자리는 돌 자리가 아니다
  gates.forEach(({ door: { c, u, n, half }, t }, m) => home[m]! >= 0 && pour(sure[home[m]!]!, quad(c, u, n, [-half - 0.05, half + 0.05], t)));
  const turn = Math.max(rule.turn, wide);
  /** 판마다 돌 자리의 가운데들. hard면 모르는 문까지 뺀 것 */
  const offs = [sheets.map((_, k) => new Mass(sure[k]!)), sheets.map((_, k) => new Mass([...sure[k]!, ...maybe[k]!]))] as const;
  const halls = sheets.map((s) => new Mass(s.free));
  const whirl = function* (k: number, d: number, hard: boolean, box?: Box): Paced<Segs | null> {
    const s = sheets[k]!;
    if (faces[s.faces[0]!]!.apart) return [];
    const off = offs[hard ? 1 : 0][k]!;
    const own = box ? yield* outlineOf([halls[k]!, off, segsOf([box[0], box[1], box[2], box[1], box[2], box[3], box[0], box[3]])], (has) => has(2) && has(0) && !has(1)) : off.segs.length ? yield* outlineOf([s.free, [...off.segs]], (has) => has(0) && !has(1)) : s.free;
    return own && (yield* inset(own, d / 2 - (box && d > wide ? HAIR / 5 : HAIR)));
  };
  const turns: (Segs | null)[] = [];
  const strict: (Segs | null)[] = [];
  for (const k of sheets.keys()) {
    turns.push(yield* whirl(k, turn, false));
    strict.push(maybe[k]!.length ? yield* whirl(k, turn, true) : turns[k]!);
  }

  // 조각과 좁은 데
  const pieces: Piece[] = [];
  const bars: WheelBar[] = [];
  /** 조각에서 조각으로: 지나려면 고칠 것들 */
  const ways: { to: number; bars: number[] }[][] = [];
  const join = (a: number, b: number, own: number[]): void => void (ways[a]!.push({ to: b, bars: own }), ways[b]!.push({ to: a, bars: own }));
  const bar = (b: WheelBar): number => {
    // 같은 자리의 같은 것은 하나다
    const mid = (x: WheelBar): P3 => [0, 1, 2].map((i) => (x.line[0][i]! + x.line[1][i]!) / 2) as P3;
    const own = bars.findIndex((x) => x.kind === b.kind && x.id === b.id && Math.abs(x.has - b.has) < 2e-3 && Math.hypot(...mid(x).map((v, i) => v - mid(b)[i]!)) < 0.05);
    return own >= 0 ? own : bars.push(b) - 1;
  };
  const first: number[] = [];
  const cracks: { sheet: number; a: P2; b: P2; w: number }[] = [];
  for (const [k, s] of sheets.entries()) {
    first.push(pieces.length);
    const necks: { a: P2; b: P2; w: number }[] = [];
    const close = (p: P2, q: P2): boolean => Math.hypot(p[0] - q[0], p[1] - q[1]) < 5e-3;
    // 문은 연 폭의 두 끝 사이 하나로 본다. 문 자리 안의 다른 것(벽의 구멍의 폭, 문짝의 끝과 턱의 사이)은 좁은 데로 세지 않는다
    for (const { door: { c, u, n }, t, open, clear } of gates.filter((g, m) => home[m] === k && barred(g) && !sealed(g))) ((l) => necks.push(l))({ a: go(c, u, open[0], n, (t[0] + t[1]) / 2), b: go(c, u, open[1], n, (t[0] + t[1]) / 2), w: clear });
    const inDoor = (l: { a: P2; b: P2 }): boolean => gates.some((g) => {
      const { door: { c, u, n, half }, t, z, open } = g;
      if (Math.abs(faces[s.faces[0]!]!.at(l.a) - z) >= TALL) return false;
      const [p, q] = [l.a, l.b].map((x) => [dot([x[0] - c[0], x[1] - c[1]], u), dot([x[0] - c[0], x[1] - c[1]], n)] as P2) as [P2, P2];
      const [e, f] = [p, q].map(([v, w]) => Math.abs(v) < half + 0.02 && w > t[0] - 0.02 && w < t[1] + 0.02) as [boolean, boolean];
      // 폭이 모자란 문이면 연 폭의 끝에서 문 밖까지도: 문을 넓히면 그 끝도 물러난다
      const tip = ([v, w]: P2): boolean => Math.abs(w - (t[0] + t[1]) / 2) < 0.013 && open.some((o) => Math.abs(v - o) < 5e-3);
      return (e && f) || (barred(g) && ((e && tip(p)) || (f && tip(q))));
    });
    /** 어귀를 자른 변(그 너머도 이웃한 판의 바닥이다)에 닿는 것 */
    const open = (from: P2, to: P2): boolean => {
      const l = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
      const u: P2 = [(to[0] - from[0]) / l, (to[1] - from[1]) / l];
      // 양옆으로 조금씩 비켜 둘 다 바닥일 때만: 난간의 끝처럼 귀에 닿은 것은 그 한쪽이 막는 것이다
      return s.whole !== s.free && [3e-3, -3e-3].every((x) => ((p) => beyond[k]!.some((m) => frees[m]!.has(...p)))(go(to, u, 2e-3, [0 - u[1], u[0]], x)));
    };
    for (const { loops } of patchesOf(loopsIn(s.whole)))
      for (const n of (yield* necksIn(new Sight(loops), s.wide - 2 * HAIR, 0.02)).sort((p, q) => p.w - q.w)) if (!inDoor(n) && !open(n.a, n.b) && !open(n.b, n.a) && !necks.some((o) => (close(o.a, n.a) && close(o.b, n.b)) || (close(o.a, n.b) && close(o.b, n.a)))) (necks.push(n), cracks.push({ sheet: k, ...n }));
    const cut: Segs = [];
    // 두 끝을 막는 것의 속으로 5 mm 넘긴다: 끝이 꼭 닿기만 하면 도형을 셈할 때 새는 데가 생긴다
    for (const { a, b, w } of necks) ((u: P2) => pour(cut, quad(a, u, [0 - u[1], u[0]], [-5e-3, w + 5e-3], [-SLIT, SLIT])))([(b[0] - a[0]) / w, (b[1] - a[1]) / w]);
    const left = cut.length ? yield* outlineOf([s.whole, cut], (has) => has(0) && !has(1)) : s.whole;
    if (!left) return null;
    for (const { loops } of patchesOf(loopsIn(left))) {
      const segs = all(loops);
      const f = faces[s.faces[0]!]!;
      const c = s.steep ? pointIn(new Cover(segs), loops) : null;
      pieces.push({ sheet: k, segs: new Mass(segs), print: new Print(segs), cost: c ? [{ kind: 'slope', line: slopeLine(f, sheets[k]!), has: f.slope, need: rule.slope, id: f.id }] : [] });
      ways.push([]);
    }
  }
  first.push(pieces.length);
  const tolls = pieces.map((p) => p.cost.map(bar));
  const pieceAt = (sheet: number, p: P2): number => {
    for (let i = first[sheet]!; i < first[sheet + 1]!; i++) if (pieces[i]!.print.cover.has(...p)) return i;
    return -1;
  };
  const lift = (sheet: number, p: P2): P3 => [...p, ((z) => (Number.isFinite(z) ? z : faces[sheets[sheet]!.faces[0]!]!.at(p)))(zAt(sheet, p))];
  const doorBar = ({ door: { id, c, u, n }, t, open, clear, z }: Gate): WheelBar => ({ kind: 'door', line: [open[0], open[1]].map((s): P3 => [...go(c, u, s, n, (t[0] + t[1]) / 2), z]) as [P3, P3], has: Math.max(0, clear), need: wide, id });
  /** 점이 어느 문의 자리인지 */
  const gateAt = (p: P2, z: number, slack = 0.02): Gate | undefined => gates.find(({ door: { c, u, n, half }, t, z: at }) => ((s, q) => Math.abs(s) <= half + slack && q > t[0] - slack && q < t[1] + slack && Math.abs(z - at) < TALL)(dot([p[0] - c[0], p[1] - c[1]], u), dot([p[0] - c[0], p[1] - c[1]], n)));
  for (const { sheet, a, b, w } of cracks) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const n: P2 = [(a[1] - b[1]) / l, (b[0] - a[0]) / l];
    const mid: P2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const [p, q] = [1, -1].map((s) => pieceAt(sheet, go(mid, n, s * 5e-3))) as [number, number];
    if (p < 0 || q < 0 || p === q) continue;
    const own = { kind: faces[sheets[sheet]!.faces[0]!]!.apart && w >= wide - 2 * HAIR ? ('ramp' as const) : ('neck' as const), line: [lift(sheet, a), lift(sheet, b)] as [P3, P3], has: w, need: sheets[sheet]!.wide };
    join(p, q, [bar(own)]);
  }
  // 지나지 못하는 문: 폭이 모자라거나 밑틀이 높거나 회전문이거나
  gates.forEach((g, m) => {
    const { door: { id, c, u, n, half, spin }, t, open, clear, lip, z } = g;
    if (home[m]! < 0 || !barred(g)) return;
    const s = clear > 0 ? (open[0] + open[1]) / 2 : 0;
    /** 문 가운데의 바로 곁의 조각과 그 면. 두 쪽이 다른 판일 수 있다 */
    const by = (x: number): { p: number; f: number } | undefined => {
      const at = go(c, u, s, n, (t[0] + t[1]) / 2 + x * 0.01);
      const f = faceAt(at, z - TALL, z + TALL, z);
      return f < 0 ? undefined : ((p) => (p < 0 ? undefined : { p, f }))(pieceAt(sheetOf[f]!, at));
    };
    const [p, q] = [by(1), by(-1)];
    if (!p || !q || p.p === q.p) return;
    const across = [-half, half].map((x): P3 => [...go(c, u, x, n, (t[0] + t[1]) / 2), z]) as [P3, P3];
    // 두 바닥이 꼭 문의 가운데에서 만나면 그 턱도 여기에 묻힌다
    const [zp, zq] = [p, q].map(({ f }) => faces[f]!.at(c)) as [number, number];
    join(p.p, q.p, [...(spin ? [bar({ kind: 'spin', line: across, has: 0, need: 0, id })] : []), ...(lip > step + HAIR ? [bar({ kind: 'sill', line: across, has: lip, need: step, id })] : []), ...(clear < wide - 2 * HAIR ? [bar(doorBar(g))] : []), ...(Math.abs(zp - zq) > step + HAIR ? [bar({ kind: 'step', line: across, has: Math.abs(zp - zq), need: step, id: faces[zp > zq ? p.f : q.f]!.id })] : [])]);
  });
  // 판 사이의 이음: 같은 자리를 두 판에서 본 조각끼리. 덜 비워도 되는 판의 쪽에서 이어야 어귀의 좁은 데를 지나친다
  for (const s of joints) {
    const [k, m] = [sheetOf[s.i]!, sheetOf[s.j]!];
    if (sheets[k]!.wide > sheets[m]!.wide) continue;
    const o = go(s.a, s.n, -5e-3);
    const tied = new Set<string>();
    for (let p = first[k]!; p < first[k + 1]!; p++) for (const [a0, a1] of pieces[p]!.print.along(o, s.u))
      for (let q = first[m]!; q < first[m + 1]!; q++) for (const [b0, b1] of pieces[q]!.print.along(o, s.u)) if (Math.min(a1, b1, s.long) - Math.max(a0, b0, 0) > 2e-3 && !tied.has(`${p} ${q}`)) (tied.add(`${p} ${q}`), join(p, q, []));
  }
  // 턱
  for (const s of seams) {
    if (s.i > s.j || s.pass) continue;
    const [k, m] = [sheetOf[s.i]!, sheetOf[s.j]!];
    const at = (by: number): P2 => go(s.a, s.n, by);
    const met = new Map<string, { p: number; q: number; span: P2 }>();
    for (let p = first[k]!; p < first[k + 1]!; p++) {
      const near = pieces[p]!.print.along(at(-5e-3), s.u);
      if (!near.length) continue;
      for (let q = first[m]!; q < first[m + 1]!; q++) {
        if (p === q) continue;
        for (const [a0, a1] of near) for (const [b0, b1] of pieces[q]!.print.along(at(JOINT + 5e-3), s.u)) {
          const span: P2 = [Math.max(0, a0, b0), Math.min(s.long, a1, b1)];
          const key = `${p} ${q}`;
          if (span[1] - span[0] > 2e-3 && span[1] - span[0] > ((o) => (o ? o.span[1] - o.span[0] : 0))(met.get(key))) met.set(key, { p, q, span });
        }
      }
    }
    for (const { p, q, span } of met.values()) {
      const long = span[1] - span[0];
      const mid = go(s.a, s.u, (span[0] + span[1]) / 2);
      const top = Math.max(Math.abs(s.dz[0]), Math.abs(s.dz[1]));
      const z = faces[s.i]!.at(mid);
      const ends = span.map((x): P3 => [...go(s.a, s.u, x), z]) as [P3, P3];
      const g = gateAt(mid, z);
      // 지나지 못하는 문의 바로 그 자리의 턱은 문에서 함께 말했다
      if (g && barred(g) && Math.abs(dot([mid[0] - g.door.c[0], mid[1] - g.door.c[1]], g.door.n) - (g.t[0] + g.t[1]) / 2) < 0.012) continue;
      join(p, q, [bar({ kind: 'step', line: ends, has: top, need: step, id: faces[faces[s.i]!.at(mid) > faces[s.j]!.at(mid) ? s.i : s.j]!.id }), ...(!g && long < wide - 2 * HAIR ? [bar({ kind: 'neck', line: ends, has: long, need: wide })] : [])]);
    }
  }
  for (const [k, { id }] of world.lifts.entries()) {
    if (!riding.has(id)) continue;
    const own = cabins.flatMap((c) => {
      if (c.lift !== k) return [];
      const [x0, y0, x1, y1] = boxOf(c.segs);
      const mid: P2 = [(x0 + x1) / 2, (y0 + y1) / 2];
      const sheet = sheets.findIndex((s, i) => Math.abs(zAt(i, mid) - c.z) < 0.02 && s.faces.length);
      return sheet < 0 ? [] : ((p) => (p < 0 ? [] : [p]))(pieceAt(sheet, mid));
    });
    if (fits.has(id)) own.forEach((p, i) => i && p !== own[0] && join(own[0]!, p, []));
  }
  // 원이 설 데가 없는 조각의 양쪽이 같은 데면 하나다: 나란한 벽 사이의 두 끝, 문턱의 돌의 오르는 쪽과 내리는 쪽
  const roomy = new Set(spots.map((s) => pieceAt(s.sheet, s.at)));
  const grouped = new Set<number>();
  pieces.forEach((_, i) => {
    if (grouped.has(i) || roomy.has(i)) return;
    // 판 사이에서 거저 이어진, 원이 설 데가 없는 조각들은 한 덩어리다
    const lump = [i];
    grouped.add(i);
    for (let k = 0; k < lump.length; k++) for (const { to, bars: b } of ways[lump[k]!]!) if (!b.length && !grouped.has(to) && !roomy.has(to) && !tolls[to]!.length) (grouped.add(to), lump.push(to));
    const inside = new Set(lump);
    const own = lump.flatMap((p) => ways[p]!.flatMap((w) => (inside.has(w.to) ? [] : [w])));
    if (own.length < 2 || own.some((w) => w.bars.length !== 1)) return;
    const used = [...new Set(own.map((w) => w.bars[0]!))].map((b) => bars[b]!);
    if (used.length < 2) return;
    const mids = used.map((b) => [0, 1].map((k) => (b.line[0][k]! + b.line[1][k]!) / 2) as P2);
    const far = mids.reduce((m, p) => mids.reduce((n, q) => Math.max(n, Math.hypot(p[0] - q[0], p[1] - q[1])), m), 0);
    const size = lump.reduce((m, p) => Math.max(m, areaOf(pieces[p]!.segs.segs)), 0);
    const steps = used.every((b) => b.kind === 'step' && b.id === used[0]!.id);
    if (!steps && !(used.every((b) => b.kind === 'neck' || b.kind === 'ramp') && size < 1.05 * far * used.reduce((m, b) => Math.max(m, b.has), 0) + 2e-3)) return;
    const kept = own.map((w) => w.bars[0]!).reduce((m, b) => ((steps ? bars[b]!.has > bars[m]!.has : bars[b]!.has < bars[m]!.has) ? b : m));
    const ends = [...new Set(own.map((w) => w.to))];
    // 가파른 경사로는 지나는 값이 따로 있으니, 두 끝의 이름만 하나로
    if (tolls[i]!.length) return own.forEach((w) => ((w.bars = [kept]), ways[w.to]!.forEach((x) => inside.has(x.to) && x.bars.length === 1 && (x.bars = [kept]))));
    for (const e of ends) ways[e] = ways[e]!.filter((w) => !inside.has(w.to));
    for (const p of lump) ways[p] = ways[p]!.filter((w) => inside.has(w.to));
    // 덩어리로 들어가는 데에서 한 번만 센다
    ends.forEach((e, n) => (join(i, e, [kept]), ends.slice(n + 1).forEach((o) => join(e, o, [kept]))));
  });
  // 들어가는 문에서
  const known = new Uint8Array(spots.length);
  const line: number[] = [];
  const reach = (s: number): void => void (!known[s] && !sheets[spots[s]!.sheet]!.steep && ((known[s] = 1), line.push(s)));
  const shut: ExpressId[] = [];
  const inRoom = (p: P2, z: number): boolean => world.rooms.some((r) => z > r.lo - 0.35 && z < r.hi && ((b) => p[0] > b[0] && p[0] < b[2] && p[1] > b[1] && p[1] < b[3])(boxOf(r.segs)) && new Cover(r.segs).has(...p));
  for (const g of gates) {
    const { door: { id, c, u, n }, t, open, z } = g;
    if (!rule.from.has(id)) continue;
    const starts = ([-1, 1] as const).map((s): number[] => {
      for (const more of [HAIR, 0.1, 0.2, 0.35, 0.5]) {
        const o = go(c, n, s > 0 ? t[1] + wide / 2 + more : t[0] - wide / 2 - more);
        const own = spotSeats.at(boxOf([...go(o, u, open[0]), ...go(o, u, open[1])])).filter((k) => spots[k]!.print.along(o, u).some(([p, q]) => Math.min(q, open[1]) - Math.max(p, open[0]) > 1e-4) && Math.abs(zAt(spots[k]!.sheet, go(o, u, 0)) - z) < TALL + 0.9);
        if (own.length) return own;
      }
      return [];
    }) as [number[], number[]];
    // 밖: 방이 아닌 쪽, 밖의 자리를 따로 둔 쪽, 이 문을 지나지 않고 이어진 방이 적은 쪽. 가리지 못하면 둘 다
    const rooms = [t[0] - 0.25, t[1] + 0.25].map((s) => inRoom(go(c, n, s), z)) as [boolean, boolean];
    const yard = yards.get(id);
    const count = (list: readonly number[]): number => {
      const met = new Set(list.map((k) => pieceAt(spots[k]!.sheet, spots[k]!.at)));
      const walk = [...met];
      // 이 문의 폭과 밑틀, 이 문 자리의 턱은 건너지 않는다
      const here = (b: WheelBar): boolean => b.id === id || gateAt([(b.line[0][0] + b.line[1][0]) / 2, (b.line[0][1] + b.line[1][1]) / 2], b.line[0][2], 0.05) === g;
      while (walk.length) for (const { to, bars: own } of ways[walk.pop()!] ?? []) if (!met.has(to) && !own.some((x) => here(bars[x]!))) (met.add(to), walk.push(to));
      return world.rooms.filter((r) => ((box) => [...met].some((p) => p >= 0 && ((o) => o[0] < box[2] && o[2] > box[0] && o[1] < box[3] && o[3] > box[1])(pieces[p]!.print.box) && Math.abs(faces[sheets[pieces[p]!.sheet]!.faces[0]!]!.at([box[0], box[1]]) - r.lo) < TALL))(boxOf(r.segs))).length;
    };
    const side = rooms[0] !== rooms[1] ? (rooms[0] ? 1 : 0) : yard !== undefined ? yard : ((p, q) => (p === q ? -1 : p < q ? 0 : 1))(count(starts[0]), count(starts[1]));
    const own = side < 0 ? starts.flat() : starts[side as 0 | 1];
    if (!own.length) shut.push(id);
    own.forEach(reach);
  }
  while (line.length) for (const s of next[line.pop()!]!) reach(s);

  const hit = pieces.map((_) => false);
  spots.forEach((s, i) => known[i] && ((p) => p >= 0 && (hit[p] = true))(pieceAt(s.sheet, s.at)));
  // 고칠 것이 적은 차례로 퍼진다
  const dist = pieces.map((_, i) => (hit[i] ? 0 : Infinity));
  const from: ({ at: number; bars: number[] } | null)[] = pieces.map(() => null);
  const queue: number[][] = [pieces.flatMap((_, i) => (hit[i] ? [i] : []))];
  for (let d = 0; d < queue.length; d++)
    for (const p of queue[d] ?? []) {
      if (dist[p] !== d) continue;
      for (const { to, bars: own } of ways[p]!) {
        const more = [...own, ...tolls[to]!];
        const far = d + more.length;
        if (far >= dist[to]!) continue;
        [dist[to], from[to]] = [far, { at: p, bars: more }];
        if (more.length) (queue[far] ??= []).push(to);
        else queue[d]!.push(to);
      }
    }

  /** 도형이 방과 겹친 데의 넓이와 안쪽 점. 높이가 그 방의 바닥이 아니면 없다 */
  const meeting = function* (segs: Segs | Mass, sheet: number, room: WheelRoom): Paced<{ area: number; at: P2; segs: Segs } | null | undefined> {
    const got = yield* outlineOf([segs, room.segs], (has) => has(0) && has(1));
    if (!got) return undefined;
    const at = got.length ? pointIn(new Cover(got), loopsIn(got)) : null;
    const z = at ? zAt(sheet, at) : NaN;
    return at && z > room.lo - 0.35 && z < Math.min(room.hi, room.lo + 1.2) ? { area: areaOf(got), at, segs: got } : null;
  };
  /** 이 조각들까지 가려면 고칠 것들. 이어진 데가 없으면 거짓 */
  const blame = (own: WheelSeen, goals: readonly { p: number; area: number }[]): boolean => {
    const large = goals.reduce((m, g) => Math.max(m, g.area), 0);
    const near = goals.filter((g) => g.area > 0.2 * large).reduce<{ p: number; area: number } | null>((m, g) => (!m || dist[g.p]! < dist[m.p]! || (dist[g.p] === dist[m.p] && g.area > m.area) ? g : m), null);
    if (!near || !Number.isFinite(dist[near.p]!) || !dist[near.p]) return false;
    if (dist[near.p]! > 1) {
      const chain: number[] = [];
      for (let p = near.p; from[p] && dist[p]; p = from[p]!.at) chain.unshift(...from[p]!.bars);
      own.bars = [...new Set(chain)];
      return true;
    }
    // 하나만 고치면 되는 데들 가운데 가장 적게 모자란 것
    const same = new Set([near.p]);
    const walk = [near.p];
    while (walk.length) for (const { to, bars: b } of ways[walk.pop()!]!) if (!b.length && !tolls[to]!.length && !same.has(to)) (same.add(to), walk.push(to));
    const fits = new Set<number>();
    for (const p of same) {
      if (tolls[p]!.length) for (const { to, bars: b } of ways[p]!) if (!b.length && dist[to] === 0) fits.add(tolls[p]![0]!);
      for (const { to, bars: b } of ways[p]!) {
        if (b.length === 1 && !tolls[p]!.length && !tolls[to]!.length && dist[to] === 0) fits.add(b[0]!);
        if (!b.length && tolls[to]!.length === 1 && ways[to]!.some((w) => !w.bars.length && dist[w.to] === 0)) fits.add(tolls[to]![0]!);
      }
    }
    const list = [...fits].sort((a, b) => short(bars[a]!) - short(bars[b]!) || a - b);
    own.bars = list.length ? list.slice(0, 1) : from[near.p]!.bars;
    own.other = Math.max(0, list.length - 1);
    return true;
  };
  const turnSeats = turns.map((t) => (t ? new Print(t) : null));
  const [turnMass, strictMass] = [turns, strict].map((l) => l.map((t) => (t?.length ? new Mass(t) : t))) as [(Mass | Segs | null)[], (Mass | Segs | null)[]];
  const some = (t: Mass | Segs | null | undefined): t is Mass | Segs => !!t && (t instanceof Mass || t.length > 0);
  const seen: WheelSeen[] = [];
  for (const [i, room] of world.rooms.entries()) {
    yield;
    const box = boxOf(room.segs);
    const own: WheelSeen = { room: i, state: 'no', bars: [], other: 0 };
    seen.push(own);
    if (bald.has(i)) {
      Object.assign(own, { state: 'unknown', why: 'floor' });
      continue;
    }
    let odd = false;
    const mine: { k: number; area: number }[] = [];
    let lost = 0;
    for (const k of spotSeats.at(box)) {
      const met = yield* meeting(spots[k]!.segs, spots[k]!.sheet, room);
      if (met === undefined) odd = true;
      if (!met) continue;
      if (known[k]) mine.push({ k, area: met.area });
      else lost += met.area;
    }
    /** 돌 자리의 가운데가 이 방의 가 본 자리에 드는지. 셈하지 못했으면 null */
    const whirled = function* (t: Segs | Mass, sheet: number): Paced<boolean | null> {
      const met = yield* meeting(t, sheet, room);
      if (met === undefined) return null;
      for (const { k } of met ? mine : []) {
        if (spots[k]!.sheet !== sheet) continue;
        const both = yield* outlineOf([met!.segs, spots[k]!.segs], (has) => has(0) && has(1));
        if (!both) return null;
        if (both.length && areaOf(both) > 1e-8) return true;
      }
      return false;
    };
    if (mine.length) {
      own.state = 'door';
      for (const [k, list] of [turnMass, strictMass].entries()) {
        let ok = false;
        for (const sheet of new Set(mine.map((m) => spots[m.k]!.sheet))) {
          const t = list[sheet];
          if (t === null) odd = true;
          if (ok || !some(t) || !turnSeats[sheet] || turnSeats[sheet]!.box[0] > box[2] || turnSeats[sheet]!.box[2] < box[0] || turnSeats[sheet]!.box[1] > box[3] || turnSeats[sheet]!.box[3] < box[1]) continue;
          const met = yield* whirled(t, sheet);
          if (met === null) odd = true;
          else if (met) ok = true;
        }
        if (!k && !ok) break;
        own.state = ok ? 'yes' : 'unknown';
        if (!ok) own.why = 'swing';
      }
      if (own.state === 'door') {
        // 돌 수 있는 가장 큰 원: 지름을 반씩 좁힌다
        let [lo, hi] = [0, turn];
        const near = grown(box, turn);
        for (let n = 0; n < 14 && hi - lo > 5e-4; n++) {
          // 폭만큼도 돌지 못하면 적지 않는다
          const d = n ? (lo + hi) / 2 : wide;
          let ok = false;
          for (const sheet of new Set(mine.map((m) => spots[m.k]!.sheet))) {
            const t = ok ? null : yield* whirl(sheet, d, false, near);
            if (t?.length && (yield* whirled(t, sheet))) ok = true;
          }
          if (ok) lo = d;
          else if (!n) break;
          else hi = d;
        }
        // 1 mm까지: 반씩 좁힌 끝자리를 적지 않는다
        if (lo) own.turn = Math.round(lo * 1e3) / 1e3;
        // 방의 다른 쪽에는 돌 자리가 있는데 거기까지 막혔을 수도 있다
        const goals: { p: number; area: number }[] = [];
        for (const [sheet, t] of turnMass.entries()) {
          if (!some(t) || turnSeats[sheet]!.box[0] > box[2] || turnSeats[sheet]!.box[2] < box[0] || turnSeats[sheet]!.box[1] > box[3] || turnSeats[sheet]!.box[3] < box[1]) continue;
          const met = yield* meeting(t, sheet, room);
          for (const { loops, area } of met ? patchesOf(loopsIn(met.segs)) : []) ((q) => q && ((p) => p >= 0 && goals.push({ p, area: area + 0.01 }))(pieceAt(sheet, q)))(pointIn(new Cover(all(loops)), loops));
        }
        blame(own, goals);
      }
      if (lost > 0.5) own.lost = lost;
    } else if (odd) Object.assign(own, { state: 'unknown', why: 'math' });
    else {
      // 이 방의 조각들: 원이 설 수 있는 데가 있으면 그것만
      const goals: { p: number; area: number }[] = [];
      for (let p = 0; p < pieces.length; p++) {
        const b = pieces[p]!.print.box;
        if (b[0] > box[2] || b[2] < box[0] || b[1] > box[3] || b[3] < box[1]) continue;
        const met = yield* meeting(pieces[p]!.segs, pieces[p]!.sheet, room);
        if (met && met.area > 0.02) goals.push({ p, area: met.area });
      }
      if (!blame(own, goals)) own.why = 'apart';
    }
    if (room.blind && (own.state === 'yes' || own.state === 'door')) Object.assign(own, { state: 'unknown', why: 'blind' });
  }
  // 쓰인 것만 남기고 낮은 바닥부터, 위에서 왼쪽부터 번호를 매긴다
  const used = [...new Set(seen.flatMap((s) => s.bars))];
  const place = (b: WheelBar): P3 => [0, 1, 2].map((i) => (b.line[0][i]! + b.line[1][i]!) / 2) as P3;
  used.sort((a, b) => ((p, q) => Math.round(p[2] * 2) - Math.round(q[2] * 2) || q[1] - p[1] || p[0] - q[0])(place(bars[a]!), place(bars[b]!)));
  const no = new Map(used.map((b, i) => [b, i]));
  for (const s of seen) s.bars = s.bars.map((b) => no.get(b)!);
  const floors = sheets.flatMap((s, k): WheelFloor[] => {
    const reach = pieces.flatMap((p, i) => (p.sheet === k && hit[i] ? [...p.segs.segs] : []));
    return reach.length || s.faces.some((i) => i < real) ? [{ z: faces[s.faces[0]!]!.at([boxOf(s.free.length ? s.free : faces[s.faces[0]!]!.segs)[0], boxOf(s.free.length ? s.free : faces[s.faces[0]!]!.segs)[1]]), reach, solid: s.solid }] : [];
  });
  return { rooms: seen, bars: used.map((b) => bars[b]!), floors, shut, small, level };
}
/** 모자란 만큼을 넣은 값에 견준 몫 */
const short = ({ has, need, kind }: WheelBar): number => (kind === 'spin' ? 10 : Math.abs(need - has) / Math.max(need, 0.05));
/** 가파른 면에서 오르는 쪽으로 그은 선 */
function slopeLine({ print: { box }, at, lean, slope }: Face, { free }: Sheet): [P3, P3] {
  const [x0, y0, x1, y1] = free.length ? boxOf(free) : box;
  const mid: P2 = [(x0 + x1) / 2, (y0 + y1) / 2];
  const up: P2 = [lean[0] / slope, lean[1] / slope];
  const half = (Math.abs(up[0]) * (x1 - x0) + Math.abs(up[1]) * (y1 - y0)) / 2;
  return [-half, half].map((s): P3 => ((p) => [...p, at(p)] as P3)(go(mid, up, s))) as [P3, P3];
}
