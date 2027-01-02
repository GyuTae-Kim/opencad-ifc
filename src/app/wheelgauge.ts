/**
 * 바퀴로 갈 수 있는 길을 찾는 셈(116차, 순수 — DOM 없음). 무엇을 모으는지는 wheeljobs.ts, 넣은 값은 wheelbook.ts, 표와 그림은 wheelsheet.ts. 좌표는 장면의 m.
 *
 * - 바퀴 달린 것을 위에서 본 원으로 본다: 지름이 넣은 폭이다. 원의 가운데가 갈 수 있는 자리는 바닥에서 막는 것과 바닥의 끝을 반지름만큼 뗀 데다. 그 자리의 덩어리들이 이어졌는지로 갈 수 있는지를 안다
 * - 몸의 길이를 넣으면(117차) 원이 가 본 자리에서 긴 네모가 모퉁이와 문을 도는지를 wheelturn.ts가 다시 본다. 원으로 막힌 방은 그것을 고친 뒤에 길이로 다시 봐야 한다고만 한다
 * - 문을 여는 데 드는 옆자리(117차): 폭과 깊이를 넣으면, 여닫이를 당기는 쪽의 손잡이 옆이 그만큼 비었는지 본다. 모자라면 그 문은 열지 못하는 것이다. 들어가고 나와야 하니 어느 쪽에서 당기든 본다. 양쪽으로 열리는 문과 미닫이에는 들지 않는다. 어느 쪽으로 열리는지 모르는 문은 네 가지 가운데 하나라도 모자라면 모른다고 한다
 * - 열어 둔 문짝(117차): 여닫이마다 직각으로 열어 두었을 때 원이 지나지 못하게 되는 방과, 문짝의 끝에서 맞은편까지 남는 폭. 그 문으로만 가는 방은 적지 않는다
 * - 바닥은 그려진 윗면이다(바닥판 · 마감 · 경사로). 두 면이 맞닿은 데의 높이 차가 넣은 턱까지면 넘어가고, 넘으면 거기는 벽과 같다. 면과 면 사이의 틈은 30 mm까지만 이어진 것으로 본다. 기운 면은 넣은 물매까지만 간다. 계단(IfcStair)의 단은 단의 높이와 상관없이 바퀴가 가는 바닥이 아니다
 * - 막는 것은 바닥에서 넣은 턱보다 높이 솟은 것과 1.8 m 아래에 있는 모든 것이다. 기운 면에서는 그 면에서 잰 높이다
 * - 문: 개구부의 폭에서 넣은 값(문틀과 문짝의 두께)을 뺀 폭이 비었다. 두 짝이면 넓은 한 짝만 연 것으로 보고, 고르면 두 짝을 다 연 것으로 본다. 개구부의 밑이나 문틀의 밑틀이 바닥보다 높으면 그것도 턱이다. 회전문과, 높이가 1.5 m보다 낮은 문(점검구 — 119차)은 지나지 않는다.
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
import { boxOf, Seats, type Box } from './shelf';
import { CRAWL, printOf } from './walkjobs';
import { necksIn, Sight } from './walkmath';
import { slab } from './walksolve';
import { gaugeTurns, go, inset, pointIn, type TurnDoor, type TurnFound, type TurnMemo, turnMemo } from './wheelturn';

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
  /** 켜의 부품이면 그 온 벽(123차) */
  whole?: ExpressId;
  /** 옮길 설비에 붙은 관(123차): 설비가 놓인 자리의 둘레(WheelWorld.shy)에서만 막지 않는다 */
  tied?: true;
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
  /** 1.5 m보다 낮은 문의 높이(119차): 지나지 않는다 */
  tall?: number;
  /** 두 짝이면 왼쪽 짝의 몫, 한쪽이 붙박이면 여는 쪽 */
  split?: number;
  only?: 0 | 1;
  /** 개구부의 밑에서 머리까지(123차 — 설비를 꺼내 갈 길) */
  rise?: number;
  /** 문짝과 문틀을 떼어 낸 것: 뺄 값도 선 문짝도 없다(123차) */
  bare?: true;
  /** 닫아 둔 것: 고르지 않은 바깥 문(123차) */
  shut?: true;
  /** 어느 쪽이 밖인지(n의 뒤가 0, 앞이 1 — 123차). 없으면 방과 갈 수 있는 데로 가린다 */
  out?: 0 | 1;
}
export interface WheelRoom {
  id: ExpressId;
  segs: Segs;
  lo: number;
  hi: number;
  /** 이 방의 층에 형상이 없는 벽이나 기둥이 있다 */
  blind?: true;
  /** 방이 아니라 옮길 설비의 자리(123차): 가운데와 놓인 각(rad). 각이 없으면 어느 각에서 떠나도 된다 */
  pose?: { at: P2; turn?: number };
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
  /** 들어가는 문처럼 떠날 수 있는 방들(123차): 몸이 문 자리를 다 지나 그 안에 선다 */
  yards?: readonly { id: ExpressId; segs: Segs; lo: number; /** 이 각(rad)으로 선 것만 */ turn?: number }[];
  /** 붙은 관을 뗀 것으로 보는 둘레(123차) */
  shy?: Segs;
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
  /** 몸의 길이(117차). 없으면 원으로만 본다. flat이면 여닫이가 벽에 붙을 때까지 열린다 */
  long?: number | undefined;
  flat?: true | undefined;
  /** 여닫이를 당길 때 손잡이 옆에 비어야 하는 폭과 벽에서의 깊이(117차). 둘 다 있을 때만 본다 */
  side?: number | undefined;
  front?: number | undefined;
  /** 들어가는 문과 타는 엘리베이터 */
  from: ReadonlySet<ExpressId>;
  lifts: ReadonlySet<ExpressId>;
  /** 설비를 꺼내 갈 길(123차 — movejobs.ts): 막는 것과 문의 머리를 재는 옮기는 높이와, 문의 높이에서 뺄 값. 돌 자리와 열어 둔 문짝은 보지 않고, 갈 수 있으면 길을 함께 준다. within이면 그 속에서만 보고, ask면 갈 수 있는지만, way면 길까지만 본다(걸리는 모퉁이는 찾지 않는다) */
  haul?: { head: number; drop: number; within?: Segs; ask?: 'ask' | 'way' };
}

export type WheelState = 'yes' | 'door' | 'no' | 'unknown';
/** 모르는 까닭: 바닥이 그려지지 않음 · 형상이 없는 벽이 있음 · 문이 어느 쪽으로 열리는지 모름 · 도형을 셈하지 못함 */
export type WheelWhy = 'floor' | 'blind' | 'swing' | 'math' | /** 이어진 데가 없음: 다른 층이거나 문이 없음 */ 'apart' | /** 들어가는 문의 밖에 긴 몸을 놓을 자리가 없음 */ 'start' | /** 방에 긴 몸을 놓을 자리가 없음 */ 'fit' | /** 고른 엘리베이터의 칸에 몸이 다 들지 않음(118차) */ 'cabin';
/** 막는 것: 문의 폭 · 문의 높이 · 문의 밑틀 · 회전문 · 바닥의 턱 · 좁은 데 · 경사로의 물매 · 경사로의 폭 · 문 옆의 자리 · 긴 몸이 돌지 못하는 모퉁이(has는 지날 수 있는 가장 긴 몸) */
export type BarKind = 'door' | 'low' | 'sill' | 'spin' | 'step' | 'neck' | 'slope' | 'ramp' | 'beside' | 'corner';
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
  /** 폭으로 막힌 방: 막는 것을 고친 뒤에 몸의 길이로 다시 봐야 한다 */
  later?: true;
  /** 옮길 설비가 나가는 길(123차) */
  route?: WheelRoute;
}
/** 나가는 길: 몸의 가운데와 각(rad)이 차례로 있는 자리들, 지나는 문들(연 폭과 머리의 높이), 나간 문이나 방 */
export interface WheelRoute {
  poses: { at: P3; turn: number }[];
  gates: { id: ExpressId; clear: number; high?: number; line: [P3, P3] }[];
  exit: ExpressId;
}
/** 직각으로 열어 두면 길을 막는 문짝: 경첩에서 끝까지의 선, 맞은편까지 남는 폭, 그동안 갈 수 없는 방들(rooms의 차례) */
export interface WheelLeaf {
  id: ExpressId;
  line: [P3, P3];
  gap?: number;
  rooms: number[];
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
  /** 열어 두면 길을 막는 문짝들 */
  leaves: WheelLeaf[];
  /** 원의 가운데가 가 본 자리들(123차 — haul일 때만). 긴 몸의 가운데도 이 밖으로는 가지 못한다 */
  gone?: Segs;
}

const HEAD = 1.8;
/** 면과 면 사이의 이어진 것으로 보는 틈, 턱으로 적는 가장 큰 높이 차, 셈의 여유 */
const JOINT = 0.03;
const TALL = 0.6;
const HAIR = 5e-4;
/** 맞닿은 판의 저쪽에서 가운데를 볼 거리들 */
const FARS = [JOINT + 2e-3, 1.5e-3] as const;
/** 문이 난 벽에 붙은 마감으로 보는 가장 큰 두께(스스로 정함) */
const THIN = 0.05;
/** 넘지 못하는 턱을 막는 띠의 반폭 */
const SLIT = 2e-3;
/** 문의 옆에서 바닥을 찾아보는 거리들, 엘리베이터에서 층의 바닥까지 */
const PROBE = [0.05, 0.15, 0.3, 0.5] as const;
const DOCK = 0.6;

const dot = (a: Readonly<P2>, b: Readonly<P2>): number => a[0] * b[0] + a[1] * b[1];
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
  /** 문의 머리까지의 높이(haul일 때만) */
  high?: number;
  /** 당기는 쪽의 손잡이 옆이 모자람: 빈 폭과 그 줄 */
  beside?: { has: number; line: [P2, P2] };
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
export function openOf({ half, split, only, bare }: Pick<WheelDoor, 'half' | 'split' | 'only' | 'bare'>, { less, pair }: Pick<WheelRule, 'less' | 'pair'>): P2 {
  if (bare) return [-half, half];
  const mid = split === undefined ? half : -half + 2 * half * split;
  const left = only === undefined ? mid >= 0 : only === 0;
  const [from, to] = split === undefined || (pair && only === undefined) ? [-half, half] : left ? [-half, mid] : [mid, half];
  return [from + less / 2, to - less / 2];
}

/** 셈한 자리들을 값이 바뀌어도 다시 쓰게 간직하는 것(요소와 높이마다) */
export type WheelCache = Map<string, Segs>;

/** 원점을 건물의 가운데로 옮겨 셈한다: 원점에서 멀수록 도형을 셈할 때 하나로 보는 거리가 커져(planarea.ts), 가는 막이가 묻힌다 */
export function* gaugeWheels(world: WheelWorld, rule: WheelRule, cache: WheelCache = new Map(), turns: TurnMemo = turnMemo()): Paced<WheelSolved | null> {
  const all_ = world.tops.length ? boxOf(world.tops.flatMap((t) => ((b) => [b[0], b[1], b[2], b[3]])(boxOf(t.bare)))) : [0, 0, 0, 0];
  const o: P2 = [Math.round((all_[0]! + all_[2]!) / 2), Math.round((all_[1]! + all_[3]!) / 2)];
  const off = (segs: Segs, by: 1 | -1 = -1): Segs => segs.map((v, i) => v + by * o[(i % 2) as 0 | 1]);
  const back = (p: Readonly<P2>): P2 => [p[0] + o[0], p[1] + o[1]];
  const local: Parameters<typeof solved>[0] = {
    ...world, off, ground: (x, y) => world.ground(x + o[0], y + o[1]),
    tops: world.tops.map((t) => ({ ...t, bare: off(t.bare), at: (p) => t.at(back(p)) })), ...(world.shy ? { shy: off(world.shy) } : {}), ...(world.yards ? { yards: world.yards.map((y) => ({ ...y, segs: off(y.segs) })) } : {}),
    doors: world.doors.map((d) => ({ ...d, c: [d.c[0] - o[0], d.c[1] - o[1]] as P2 })),
    rooms: world.rooms.map((r) => ({ ...r, segs: off(r.segs), ...(r.pose ? { pose: { ...r.pose, at: [r.pose.at[0] - o[0], r.pose.at[1] - o[1]] as P2 } } : {}) })),
  };
  if (rule.haul?.within) rule = { ...rule, haul: { ...rule.haul, within: off(rule.haul.within) } };
  const put = ([x, y, z]: P3): P3 => [x + o[0], y + o[1], z];
  let got: (WheelSolved & { doubt: boolean }) | null = yield* solved(local, rule, cache, false, turns);
  // 어느 쪽으로 열리는지 모르는 문이 답을 가르면: 막힌 것으로 본 답과 견줘, 갈리는 방은 모르는 것이다
  if (got?.doubt) {
    const hard = yield* solved(local, rule, cache, true, turns);
    if (!hard) return null;
    got = { ...got, rooms: got.rooms.map((r, i) => ((h) => (h.state === r.state || r.state === 'no' || r.state === 'unknown' ? r : { room: r.room, state: 'unknown' as const, why: 'swing' as const, bars: [], other: 0 }))(hard.rooms[i]!)) };
  }
  return got && { ...got, ...(got.gone ? { gone: off(got.gone, 1) } : {}), rooms: got.rooms.map((r) => (r.route ? { ...r, route: { ...r.route, poses: r.route.poses.map((p) => ({ ...p, at: put(p.at) })), gates: r.route.gates.map((g) => ({ ...g, line: g.line.map(put) as [P3, P3] })) } } : r)), bars: got.bars.map((b) => ({ ...b, line: b.line.map(put) as [P3, P3] })), floors: got.floors.map((f) => ({ ...f, reach: off(f.reach, 1), solid: off(f.solid, 1) })), leaves: got.leaves.map((l) => ({ ...l, line: l.line.map(put) as [P3, P3] })) };
}

function* solved(world: WheelWorld & { /** 장면의 도형을 셈하는 자리로 */ off(segs: Segs): Segs }, rule: WheelRule, cache: WheelCache, hard: boolean, memo: TurnMemo): Paced<(WheelSolved & { doubt: boolean }) | null> {
  const { wide, step, haul } = rule;
  /** 막는 것을 보는 높이 */
  const top_ = haul ? haul.head - HAIR : HEAD;
  /** 몸의 길이와 대각선. 길이가 없으면 0 */
  const long = rule.long === undefined ? 0 : Math.max(rule.long, wide);
  const round = long && Math.hypot(long, wide);
  const [aside, front] = rule.side && rule.front ? [rule.side, rule.front] : [0, 0];
  let doubt = false;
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
  /**
   * 문이 난 벽이 아니라 문 바로 앞이나 뒤를 막고 선 벽(123차 — 문을 두고 새 벽으로 막은 데): 문이 놓인 두께에 걸치지 않고, 문이 난 벽에 붙은 얇은 마감(50 mm까지)도 그 벽의 켜도 아닌데, 문의 가운데에 뚫리지 않고 서 있다.
   * 전에는 0.3 m 안의 벽을 모두 문이 난 벽의 한 겹으로 보아 뚫고 지나갔다. shut은 문의 가운데를 막고 선 것, guests는 문의 폭 어디든 들어온 것이다(문과 함께 뚫지 않는다)
   */
  const barriers = (by: readonly WheelBody[], { c, u, n, half, deep, z }: WheelDoor): { shut: ReadonlySet<WheelBody>; guests: WheelBody[] } => {
    const at = by.map((b) => [0, half + 0.03, 0 - half - 0.03].map((s) => shadow(b).along(go(c, u, s), n).filter(([p, q]) => p < 0.3 && q > -0.3)));
    const dd = Math.max(deep, 0.02);
    const far = at.map((l) => l.flat().reduce((m, [p, q]) => Math.min(m, p > dd ? p - dd : q < -dd ? -dd - q : 0), Infinity));
    const least = far.reduce((m, v) => Math.min(m, v), Infinity);
    const own = new Set(by.flatMap((_, i) => (far[i]! <= Math.max(least, 0) + 1e-3 && Number.isFinite(far[i]!) ? [i] : [])));
    if (own.size === by.length) return { shut: new Set(), guests: [] };
    for (let more = true; more; ) {
      more = false;
      const wholes = new Set([...own].flatMap((i) => by[i]!.whole ?? []));
      const spans = [...own].flatMap((i) => at[i]!.flat());
      by.forEach((b, i) => {
        const mine = at[i]!.flat();
        const thin = mine.length > 0 && mine.every(([p, q]) => q - p <= THIN && spans.some(([x, y]) => p <= y + 5e-3 && q >= x - 5e-3));
        if (!own.has(i) && (thin || (b.whole !== undefined && wholes.has(b.whole)))) ((more = true), own.add(i));
      });
    }
    const shut = new Set<WheelBody>();
    const guests = by.filter((b, i) => {
      if (own.has(i)) return false;
      const print = new Print(off(printOf(b.el, z + 0.4, z + 1)));
      const [mid, ...rest] = [0, 0.5, -0.5, 0.9, -0.9].map((s) => print.along(go(c, u, s * half), n).some(([p, q]) => p < 0.3 && q > -0.3 && q - p > 1e-3)) as [boolean, ...boolean[]];
      if (mid) shut.add(b);
      return mid || rest.some(Boolean);
    });
    return { shut, guests };
  };
  /** 문마다 문의 폭에 들어온 남의 벽들: 문이 뚫은 데에서도 그대로 막는다 */
  const guestsOf = new Map<WheelBody, WheelDoor[]>();
  const thick = (door: WheelDoor): P2 => {
    const { c, u, n, half, deep, z } = door;
    const near = wallSeats.at([c[0] - half - 0.2, c[1] - half - 0.2, c[0] + half + 0.2, c[1] + half + 0.2]).map((i) => walls[i]!).filter(({ el: { bbox: b } }) => b![2]! < z + 1.5 && b![5]! > z + 0.3);
    const { shut, guests } = near.length > 1 ? barriers(near, door) : { shut: null, guests: [] };
    for (const b of guests) (guestsOf.get(b) ?? guestsOf.set(b, []).get(b)!).push(door);
    const by = shut?.size ? near.filter((b) => !shut.has(b)) : near;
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
  const lows = ({ door: { tall }, high }: Gate): boolean => (haul ? high !== undefined && high < haul.head - 2 * HAIR : tall !== undefined);
  const sealed = (g: Gate): boolean => ((({ door: { spin, shut }, lip, clear, beside }) => !!spin || !!shut || lows(g) || lip > step + HAIR || clear < 0.05 || !!beside)(g));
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
      const deep = Math.max(2 * wide + 0.6, round && 2 * round + 0.6, front + 0.1);
      const span = half + Math.max(wide, round, aside + 0.1);
      put(id, () => z, quad(c, u, n, [0 - span, span], s > 0 ? [face, face + deep] : [face - deep, face]));
      ends = [look(-1), look(1)];
    }
    const [a, b] = ends;
    const open = openOf(door, rule);
    const z = a && b ? Math.min(a.z, b.z) : (a?.z ?? b?.z ?? door.z);
    // 양쪽 바닥의 높은 쪽보다 솟은 것만 밑틀이다. 넘는 높이는 낮은 쪽에서 잰다
    const top = Math.max(door.z, door.sill ?? -Infinity);
    const lip = top > Math.max(a?.z ?? z, b?.z ?? z) + 1e-3 ? top - z : 0;
    if (a ?? b) gates.push({ door, t, open, clear: open[1] - open[0], z, lip: lip < TALL + 0.3 ? lip : 0, ...(haul && door.rise !== undefined ? { high: door.z + door.rise - (door.bare ? 0 : haul.drop) - Math.max(a?.z ?? z, b?.z ?? z) } : {}) });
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
    const [walled, other, tied]: [Segs, Segs, Segs] = [[], [], []];
    const box = f.print.box;
    const tilt = Math.abs(f.lean[0]) * (box[2] - box[0]) + Math.abs(f.lean[1]) * (box[3] - box[1]) > 2e-3;
    const z = f.at([(box[0] + box[2]) / 2, (box[1] + box[3]) / 2]);
    for (const k of f.segs.length ? bodySeats.at(grown(box, JOINT)) : []) {
      const b = world.bodies[k]!;
      if (riding.has(b.id)) continue;
      const low = b.floor ? 0.5 : step + HAIR;
      const print = (el: CutElement, base: number): Segs => (el.bbox![2]! >= base + top_ || el.bbox![5]! <= base + low ? [] : off(printOf(el, base + low, base + top_)));
      let segs: Segs;
      if (tilt) segs = print(pressed(b.el, f, off), 0);
      else {
        // 설비마다 몸들의 차례가 달라, 요소와 그 상자로 안다(123차)
        const key = haul ? `${b.id} ${Array.from(b.el.bbox!).join()} ${z.toFixed(4)} ${low} ${top_}` : `${b.id} ${k} ${z.toFixed(4)} ${low}`;
        segs = cache.get(key) ?? cache.set(key, print(b.el, z)).get(key)!;
      }
      if (segs.length) (pour(b.tied ? tied : b.wall ? walled : other, segs), yield);
      for (const door of segs.length && !b.tied ? (guestsOf.get(b) ?? []) : []) {
        const g = gates.find((x) => x.door === door);
        const part = g && Math.abs(f.at(door.c) - g.z) < TALL ? yield* outlineOf([segs, quad(door.c, door.u, door.n, [-door.half, door.half], [g.t[0] - 0.01, g.t[1] + 0.01])], (has) => has(0) && has(1)) : [];
        if (!part) return null;
        pour(other, part);
      }
    }
    const holes = gates.flatMap(({ door: { c, u, n, half }, t, z: at }) => (Math.abs(f.at(c) - at) < TALL && c[0] > box[0] - 2 && c[0] < box[2] + 2 && c[1] > box[1] - 2 && c[1] < box[3] + 2 ? quad(c, u, n, [-half, half], [t[0] - 0.01, t[1] + 0.01]) : []));
    const own = tied.length ? yield* outlineOf([grow, walled, other, holes, tied, world.shy ?? []], (has) => has(0) && (has(2) || (has(1) && !has(3)) || (has(4) && !has(5)))) : walled.length || other.length ? yield* outlineOf([grow, walled, other, holes], (has) => has(0) && (has(2) || (has(1) && !has(3)))) : [];
    if (!own) return null;
    stands.push(own);
  }

  // 여닫이를 당기는 쪽의 손잡이 옆
  for (const g of aside ? gates : []) {
    const { door: { c, u, n, half, swing, slide, spin, split, only }, t } = g;
    if (slide || spin || swing?.every((x) => x[2])) continue;
    const mid = split === undefined ? half : -half + 2 * half * split;
    /** 경첩이 hinge 쪽인 짝을 way 쪽으로 당길 때 */
    const checked = function* (hinge: 0 | 1, way: 1 | -1): Paced<NonNullable<Gate['beside']> | null> {
      const [latch, to] = hinge ? [split === undefined ? -half : mid, -1] : [mid, 1];
      const face = way > 0 ? t[1] : t[0];
      const at = go(c, u, latch + to * 0.02, n, face + way * 0.05);
      const own = faceAt(at, g.z - 0.05, g.z + TALL, g.z);
      const base = own < 0 ? g.z : faces[own]!.at(at);
      const place = quad(c, u, n, [Math.min(latch, latch + to * aside), Math.max(latch, latch + to * aside)], [Math.min(face + way * 2e-3, face + way * front), Math.max(face + way * 2e-3, face + way * front)]);
      const [floor, solid]: [Segs, Segs] = [[], []];
      faces.forEach((f, i) => ((b) => b[0] < f.print.box[2] && b[2] > f.print.box[0] && b[1] < f.print.box[3] && b[3] > f.print.box[1] && !f.steep && Math.abs(f.at(at) - base) <= step + HAIR && (pour(floor, f.segs), pour(solid, stands[i]!)))(boxOf(place)));
      const shut = yield* outlineOf([place, floor, solid], (has) => has(0) && (!has(1) || has(2)));
      if (!shut) return null;
      let has = aside;
      for (let i = 0; i < shut.length; i += 2) has = Math.min(has, Math.abs(dot([shut[i]! - c[0], shut[i + 1]! - c[1]], u) - latch));
      const deep = face + way * Math.min(front / 2, 0.3);
      return { has: has >= aside - 2 * HAIR ? aside : has < 2e-3 ? 0 : has, line: [go(c, u, latch, n, deep), go(c, u, latch + to * aside, n, deep)] };
    };
    /** 쓰는 짝: 두 짝이면 넓은 쪽, 두 짝을 다 열면 어느 쪽이든 */
    const hands = swing ? (split === undefined ? swing.map((x) => x[0]) : only !== undefined ? [only] : rule.pair ? ([0, 1] as const) : [mid >= 0 ? 0 : 1] as const) : ([0, 1] as const);
    const found: NonNullable<Gate['beside']>[] = [];
    for (const hinge of hands) for (const way of swing ? ([1] as const) : ([1, -1] as const)) {
      yield;
      const one = yield* checked(hinge, way);
      if (!one) return null;
      found.push(one);
    }
    const best = found.reduce((m, x) => (x.has > m.has ? x : m));
    if (best.has < aside) g.beside = best;
    else if (!swing && found.some((x) => x.has < aside)) {
      doubt = true;
      if (hard) g.beside = found.reduce((m, x) => (x.has < m.has ? x : m));
    }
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
    const free = yield* outlineOf(haul?.within ? [floor, [...solid, ...shut], haul.within] : [floor, [...solid, ...shut]], (has) => has(0) && !has(1) && (!haul?.within || has(2)));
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
  // 긴 몸은 이웃한 판의 이웃까지 걸친다(짧은 참의 양쪽의 경사로)
  for (const pass of round ? [0, 1] : [0]) {
    const was = sheets.map((s) => (pass ? s.whole : s.free));
    for (const [k, s] of sheets.entries()) {
      const own = joints.filter((x) => sheetOf[x.i] === k);
      if (!own.length) continue;
      yield;
      const r = Math.max(s.wide, round) / 2 + 0.05;
      const aprons: Segs = [];
      for (const x of own) {
        const part = yield* outlineOf([was[sheetOf[x.j]!]!, quad(x.a, x.u, x.n, [-r, x.long + r], [-1e-3, r])], (has) => has(0) && has(1));
        if (!part) return null;
        pour(aprons, part);
        pour(aprons, quad(x.a, x.u, x.n, [0, x.long], [-1e-3, JOINT + 2e-3]));
      }
      const whole = yield* outlineOf([[...s.free, ...aprons], [...s.solid, ...own.flatMap((x) => stands[x.j]!)]], (has) => has(0) && !has(1));
      if (!whole) return null;
      s.whole = whole;
    }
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
  /** 자리에서 이웃한 자리로: 제 쪽의 줄(처음과 방향)에서 이 구간에 닿아야 간다 */
  interface Way {
    to: number;
    o: P2;
    u: P2;
    span: P2;
    /** 타고 건너는 엘리베이터 */
    lift?: ExpressId;
  }
  const next: Way[][] = spots.map(() => []);
  const link = (a: number, b: number, here: Omit<Way, 'to'>, there: Omit<Way, 'to'>): void => void (next[a]!.push({ to: b, ...here }), next[b]!.push({ to: a, ...there }));
  /** 변을 따라 by만큼 안으로 들어간 줄에서 그 판의 자리마다의 구간 */
  const ranges = (sheet: number, s: Seam, by: number): { k: number; span: P2 }[] => {
    const o = go(s.a, s.n, by);
    return spotSeats.at(grown(boxOf([...o, ...go(o, s.u, s.long)]), 1e-3)).flatMap((k) => (spots[k]!.sheet === sheet ? spots[k]!.print.along(o, s.u).flatMap(([p, q]) => ((x, y) => (y - x > 1e-4 ? [{ k, span: [x, y] as P2 }] : []))(Math.max(0, p), Math.min(s.long, q))) : []));
  };
  for (const s of joints) {
    if (sheetOf[s.i]! > sheetOf[s.j]!) continue;
    const here = ranges(sheetOf[s.i]!, s, -1.5e-3);
    for (const by of FARS) for (const b of ranges(sheetOf[s.j]!, s, by)) for (const a of here) if (Math.min(a.span[1], b.span[1]) - Math.max(a.span[0], b.span[0]) > 1e-4) link(a.k, b.k, { o: go(s.a, s.n, -1.5e-3), u: s.u, span: b.span }, { o: go(s.a, s.n, by), u: s.u, span: a.span });
  }
  // 엘리베이터: 칸 안에 원이 다 드는 자리
  const small: ExpressId[] = [];
  const fits = new Set<ExpressId>();
  const decks = cabins.map((): { s: number; q: P2 }[] => []);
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
        if (q && Math.abs(zAt(spots[s]!.sheet, q) - cabins[i]!.z) < 0.02) decks[i]!.push({ s, q });
      }
    const stops = own.map((i) => decks[i]!);
    if (core.length) fits.add(id);
    if (stops.filter((l) => l.length).length < 2) small.push(id);
    stops.flat().forEach((x, i, l) => i && link(l[0]!.s, x.s, ...([l[0]!, x].map(({ q }) => ({ o: q, u: [1, 0] as P2, span: [-0.01, 0.01] as P2, lift: id })) as [Omit<Way, 'to'>, Omit<Way, 'to'>])));
  }

  /** 도형이 방과 겹친 데의 넓이와 안쪽 점. 높이가 그 방의 바닥이 아니면 없다 */
  const meeting = function* (segs: Segs | Mass, sheet: number, room: WheelRoom): Paced<{ area: number; at: P2; segs: Segs } | null | undefined> {
    const got = yield* outlineOf([segs, room.segs], (has) => has(0) && has(1));
    if (!got) return undefined;
    const at = got.length ? pointIn(new Cover(got), loopsIn(got)) : null;
    const z = at ? zAt(sheet, at) : NaN;
    return at && z > room.lo - 0.35 && z < Math.min(room.hi, room.lo + 1.2) ? { area: areaOf(got), at, segs: got } : null;
  };
  // ───────── 문에서 나눈 칸들(117차) ─────────
  // 원의 자리를 문마다 나눈다: 들어가는 문의 밖을 가리고, 문짝 하나를 세울 때 온 층이 아니라 그 칸만 다시 셈하게
  interface Hop {
    to: number;
    o: P2;
    u: P2;
    span: P2;
    /** 저쪽에서 볼 줄의 처음 */
    back: P2;
    gate?: number;
  }
  const cells: { k: number; mass: Mass; print: Print }[] = [];
  const cellsOf: number[][] = spots.map(() => []);
  const hops: Hop[][] = [];
  const spansAt = (print: Print, o: P2, u: P2, [from, to]: Readonly<P2>): P2[] => print.along(o, u).flatMap(([p, q]): P2[] => ((x, y) => (y - x > 1e-4 ? [[x, y]] : []))(Math.max(p, from), Math.min(q, to)));
  const plugs = sheets.map((_, k) => gates.flatMap(({ door: { c, u, n, half }, t }, m) => (home[m] === k ? quad(c, u, n, [-half - 0.02, half + 0.02], [(t[0] + t[1]) / 2 - 5e-3, (t[0] + t[1]) / 2 + 5e-3]) : [])));
  for (const [k, s] of spots.entries()) {
    const parts = plugs[s.sheet]!.length ? yield* outlineOf([[...s.segs.segs], plugs[s.sheet]!], (has) => has(0) && !has(1)) : s.segs.segs;
    if (!parts) return null;
    for (const { loops } of patchesOf(loopsIn(parts))) {
      const segs = all(loops);
      cellsOf[k]!.push(cells.push({ k, mass: new Mass(segs), print: new Print(segs) }) - 1);
      hops.push([]);
    }
  }
  const cellSeats = new Seats(cells.map((c) => c.print.box));
  const hop = (a: number, b: number, o: P2, back: P2, u: P2, span: P2, gate?: number): void => {
    const more = gate === undefined ? {} : { gate };
    hops[a]!.push({ to: b, o, back, u, span, ...more });
    hops[b]!.push({ to: a, o: back, back: o, u, span, ...more });
  };
  gates.forEach(({ door: { c, u, n, half }, t }, m) => {
    const [o, back] = [-9e-3, 9e-3].map((d) => go(c, n, (t[0] + t[1]) / 2 + d)) as [P2, P2];
    const near = cellSeats.at(grown(boxOf([...go(c, u, -half), ...go(c, u, half)]), 0.05)).filter((i) => spots[cells[i]!.k]!.sheet === home[m]);
    for (const a of near) for (const p of spansAt(cells[a]!.print, o, u, [-half, half])) for (const b of near) if (cells[a]!.k === cells[b]!.k) for (const q of spansAt(cells[b]!.print, back, u, p)) hop(a, b, o, back, u, q, m);
  });
  next.forEach((l, k) => l.forEach(({ to, o, u, span }) => {
    if (to < k || sheets[spots[k]!.sheet]!.steep || sheets[spots[to]!.sheet]!.steep) return;
    const back = (next[to]!.find((x) => x.to === k && Math.hypot(x.o[0] - o[0], x.o[1] - o[1]) < 0.1) ?? next[to]!.find((x) => x.to === k)!).o;
    for (const a of cellsOf[k]!) for (const p of spansAt(cells[a]!.print, o, u, span)) for (const b of cellsOf[to]!) for (const q of spansAt(cells[b]!.print, back, u, p)) hop(a, b, o, back, u, q);
  }));
  /** 방마다 든 칸들 */
  const nests: number[][] = [];
  for (const [i, room] of world.rooms.entries()) {
    const own: number[] = (nests[i] = []);
    for (const a of cellSeats.at(boxOf(room.segs))) if (yield* meeting(cells[a]!.mass, spots[cells[a]!.k]!.sheet, room)) own.push(a);
  }
  /** 처음 선 자리들 */
  const firsts: { k: number; o: P2; u: P2; span: P2; gate: Gate; side: 1 | -1 }[] = [];
  /** 칸 몇을 나눈 조각들로 바꾸거나 문 하나를 닫고 다시 갔을 때 닿는 방들 */
  const walk = function* (cut: ReadonlyMap<number, readonly { print: Print }[]>, shutGate = -1, sources: readonly Omit<(typeof firsts)[number], 'gate' | 'side'>[] = firsts): Paced<Set<number>> {
    const met = new Set<string>();
    const todo: { cell: number; part: number }[] = [];
    const onto = (cell: number, o: P2, u: P2, span: P2): void => (cut.get(cell) ?? [{ print: null }]).forEach(({ print }, part) => !met.has(`${cell} ${part}`) && (!print || spansAt(print, o, u, span).length) && (met.add(`${cell} ${part}`), todo.push({ cell, part })));
    for (const f of sources) for (const cell of cellsOf[f.k]!) if (spansAt(cells[cell]!.print, f.o, f.u, f.span).length) onto(cell, f.o, f.u, f.span);
    while (todo.length) {
      const { cell, part } = todo.pop()!;
      const print = cut.get(cell)?.[part]!.print;
      for (const h of hops[cell]!) if (h.gate !== shutGate || shutGate < 0) for (const span of print ? spansAt(print, h.o, h.u, h.span) : [h.span]) onto(h.to, h.back, h.u, span);
    }
    const found = new Set<number>();
    for (const [i, own] of nests.entries()) {
      let ok = own.some((c) => !cut.has(c) && met.has(`${c} 0`));
      for (const c of ok ? [] : own) for (const [part, { print }] of (cut.get(c) ?? []).entries()) if (!ok && met.has(`${c} ${part}`)) ok = !!(yield* meeting(print.segs, spots[cells[c]!.k]!.sheet, world.rooms[i]!));
      if (ok) found.add(i);
    }
    return found;
  };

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
  const turn = Math.max(rule.turn, wide, round);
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
    turns.push(haul ? [] : yield* whirl(k, turn, false));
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
      // 폭이 모자란 문이면 연 폭의 끝에서 문 밖까지도: 문을 넓히면 그 끝도 물러난다. 끝은 1 cm 뾰족하게 그렸으니 그 어깨까지 본다(124차)
      const tip = ([v, w]: P2): boolean => Math.abs(w - (t[0] + t[1]) / 2) < 0.013 && open.some((o) => Math.abs(v - o) < 0.013);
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
    const { door: { id, c, u, n, half, spin, tall }, t, open, clear, lip, z, high } = g;
    if (home[m]! < 0 || !barred(g) || g.door.shut) return;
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
    join(p.p, q.p, [...(spin ? [bar({ kind: 'spin', line: across, has: 0, need: 0, id })] : []), ...(lows(g) ? [bar({ kind: 'low', line: across, has: haul ? Math.max(0, high!) : tall!, need: haul?.head ?? CRAWL, id })] : []), ...(lip > step + HAIR ? [bar({ kind: 'sill', line: across, has: lip, need: step, id })] : []), ...(clear < wide - 2 * HAIR ? [bar(doorBar(g))] : []), ...(g.beside ? [bar({ kind: 'beside', line: g.beside.line.map(([x, y]): P3 => [x, y, z]) as [P3, P3], has: g.beside.has, need: aside, id })] : []), ...(Math.abs(zp - zq) > step + HAIR ? [bar({ kind: 'step', line: across, has: Math.abs(zp - zq), need: step, id: faces[zp > zq ? p.f : q.f]!.id })] : [])]);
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
  // 턱. 면의 가에 놓인 점에서 나뉘었을 뿐인 것은 이어서 하나로 본다(136차): 나뉜 채로 두면 한 턱을 「다른 데를 고쳐도 됨」이라고 하고, 짧은 토막은 좁은 데라고도 한다
  const ledges = new Map<string, Seam[]>();
  for (const s of seams) {
    if (s.i > s.j || s.pass) continue;
    const own = ledges.get(`${s.i} ${s.j}`) ?? ledges.set(`${s.i} ${s.j}`, []).get(`${s.i} ${s.j}`)!;
    const level = ({ dz }: Seam): boolean => Math.abs(dz[0] - s.dz[0]) < 1e-3 && Math.abs(dz[1] - s.dz[1]) < 1e-3 && Math.abs(dz[0] - dz[1]) < 1e-3;
    const met = (p: P2, q: P2): boolean => Math.hypot(p[0] - q[0], p[1] - q[1]) < 2e-3;
    let now = s;
    for (;;) {
      const at = own.findIndex((o) => level(o) && dot(o.u, now.u) > 1 - 1e-8 && (met(o.b, now.a) || met(now.b, o.a)));
      if (at < 0) break;
      const [o] = own.splice(at, 1) as [Seam];
      const [a, b] = met(o.b, now.a) ? [o.a, now.b] : [now.a, o.b];
      now = { ...now, a, b, long: Math.hypot(b[0] - a[0], b[1] - a[1]) };
    }
    own.push(now);
  }
  for (const s of [...ledges.values()].flat()) {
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
  /** 칸에 원이 들지 않는 엘리베이터마다 서는 조각들 */
  const cramped: number[][] = [];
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
    else cramped.push(own);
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
    const starts = ([-1, 1] as const).map((s): { k: number; o: P2 }[] => {
      for (const more of [HAIR, 0.1, 0.2, 0.35, 0.5]) {
        const o = go(c, n, s > 0 ? t[1] + wide / 2 + more : t[0] - wide / 2 - more);
        const own = spotSeats.at(boxOf([...go(o, u, open[0]), ...go(o, u, open[1])])).filter((k) => spots[k]!.print.along(o, u).some(([p, q]) => Math.min(q, open[1]) - Math.max(p, open[0]) > 1e-4) && Math.abs(zAt(spots[k]!.sheet, go(o, u, 0)) - z) < TALL + 0.9);
        if (own.length) return own.map((k) => ({ k, o }));
      }
      return [];
    }) as [{ k: number; o: P2 }[], { k: number; o: P2 }[]];
    // 밖: 방이 아닌 쪽, 밖의 자리를 따로 둔 쪽, 이 문을 지나지 않고 이어진 방이 적은 쪽. 가리지 못하면 둘 다
    const rooms = [t[0] - 0.25, t[1] + 0.25].map((s) => inRoom(go(c, n, s), z)) as [boolean, boolean];
    const yard = yards.get(id);
    // 이 문을 닫고 두 쪽에서 가 보아, 닿는 방이 적은 쪽이 밖이다. 막는 것이 없는 문은 두 쪽이 한 덩어리라, 닫아 보아야 가려진다(117차)
    const count = function* (list: readonly { k: number; o: P2 }[]): Paced<number> {
      return (yield* walk(new Map(), gates.indexOf(g), list.map((x) => ({ ...x, u, span: open })))).size;
    };
    /** 두 쪽 다 같은 수에 닿으면: 막는 것을 고치면 갈 수 있는 방까지. 이 문의 폭과 밑틀, 이 문 자리의 턱은 건너지 않는다 */
    const fixed = function* (list: readonly { k: number }[]): Paced<number> {
      const met = new Set(list.map(({ k }) => pieceAt(spots[k]!.sheet, spots[k]!.at)));
      const line = [...met];
      const here = (b: WheelBar): boolean => b.id === id || gateAt([(b.line[0][0] + b.line[1][0]) / 2, (b.line[0][1] + b.line[1][1]) / 2], b.line[0][2], 0.05) === g;
      while (line.length) for (const { to, bars: own } of ways[line.pop()!] ?? []) if (!met.has(to) && !own.some((x) => here(bars[x]!))) (met.add(to), line.push(to));
      let n = 0;
      for (const r of world.rooms) {
        const box = boxOf(r.segs);
        let ok = false;
        for (const p of met) {
          if (ok || p < 0) continue;
          const { print: { box: o }, sheet, segs } = pieces[p]!;
          if (o[0] < box[2] && o[2] > box[0] && o[1] < box[3] && o[3] > box[1]) ok = !!(yield* meeting(segs, sheet, r));
        }
        if (ok) n++;
      }
      return n;
    };
    const less = (p: number, q: number): -1 | 0 | 1 => (p === q ? -1 : p < q ? 0 : 1);
    let side: number = g.door.out !== undefined ? g.door.out : rooms[0] !== rooms[1] ? (rooms[0] ? 1 : 0) : yard !== undefined ? yard : less(yield* count(starts[0]), yield* count(starts[1]));
    if (side < 0) side = less(yield* fixed(starts[0]), yield* fixed(starts[1]));
    // 옮길 설비는 문 안쪽에 선 것을 나갔다고 하면 안 된다: 밖을 모르는 문은 쓰지 않는다(123차)
    const own = side < 0 ? (haul ? [] : starts.flat()) : starts[side as 0 | 1];
    if (!own.length) shut.push(id);
    for (const { k, o } of own) (reach(k), firsts.push({ k, o, u, span: open, gate: g, side: starts[1].some((x) => x.k === k && x.o === o) ? 1 : -1 }));
  }
  /** 떠날 수 있는 방들(123차)과 거기 든 자리들 */
  const yards_: { k: number; id: ExpressId; segs: Segs; turn?: number }[] = [];
  for (const y of world.yards ?? []) {
    let any = false;
    for (const k of spotSeats.at(boxOf(y.segs))) {
      const met = yield* meeting(spots[k]!.segs, spots[k]!.sheet, { ...y, hi: y.lo + 3 });
      if (met) ((any = true), reach(k), yards_.push({ k, id: y.id, segs: met.segs, ...(y.turn === undefined ? {} : { turn: y.turn }) }));
    }
    if (!any) shut.push(y.id);
  }
  while (line.length) for (const s of next[line.pop()!]!) reach(s.to);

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

  // 칸이 작은 엘리베이터를 탈 수 있다면 닿는 조각들: 거기에만 있는 방은 이어진 데가 없는 것이 아니라 칸이 작은 것이다(118차)
  const aboard = new Set<number>();
  for (let more = cramped; more.length; ) {
    const [now, rest] = [true, false].map((v) => more.filter((l) => l.some((p) => aboard.has(p) || Number.isFinite(dist[p]!)) === v)) as [number[][], number[][]];
    const line = now.flat().filter((p) => !Number.isFinite(dist[p]!));
    for (let p = line.pop(); p !== undefined; p = line.pop()) if (!aboard.has(p)) (aboard.add(p), line.push(...ways[p]!.map((w) => w.to)));
    if (!now.length) break;
    more = rest;
  }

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
  /** 방마다 그 방에 든 가 본 자리들 */
  const homes: number[][] = [];
  for (const [i, room] of world.rooms.entries()) {
    yield;
    const box = boxOf(room.segs);
    const own: WheelSeen = { room: i, state: 'no', bars: [], other: 0 };
    seen.push(own);
    homes[i] = [];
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
      if (known[k]) (mine.push({ k, area: met.area }), homes[i]!.push(k));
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
    if (mine.length && haul) own.state = 'yes';
    else if (mine.length) {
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
        if (met && met.area > (haul ? 1e-6 : 0.02)) goals.push({ p, area: met.area });
      }
      if (!blame(own, goals)) own.why = goals.some((g) => aboard.has(g.p)) ? 'cabin' : 'apart';
    }
  }

  // ───────── 긴 몸(117차) ─────────
  const leafOf = ({ door: { c, u, n, half, split }, t }: Gate, hinge: 0 | 1, way: 1 | -1): { line: [P2, P2]; segs: Segs } => {
    const [edge, to] = hinge ? [half, -1] : [-half, 1];
    const wideOf = split === undefined ? 2 * half : 2 * half * (hinge ? 1 - split : split);
    const face = way > 0 ? t[1] : t[0];
    const [s0, s1] = [edge - to * 0.02, edge + (to * rule.less) / 2];
    return { line: [go(c, u, edge, n, face), go(c, u, edge, n, face + way * wideOf)], segs: quad(c, u, n, [Math.min(s0, s1), Math.max(s0, s1)], [Math.min(face, face + way * wideOf), Math.max(face, face + way * wideOf)]) };
  };
  /** 원은 가지만 긴 몸은 들어가지 못하는 방들: 닿는 바닥으로 칠하지 않는다 */
  const barredRooms: WheelRoom[] = [];
  if (round) {
    const doors = sheets.map((): TurnDoor[] => []);
    gates.forEach((g, m) => {
      const { door: { c, u, n, half, swing, slide, spin, split, only, bare }, t } = g;
      if (home[m]! < 0 || slide || spin || bare || rule.flat) return;
      const hole = quad(c, u, n, [-half, half], t);
      const put = (leaves: Segs[]): void => void doors[home[m]!]!.push({ hole, leaves });
      if (!swing) {
        doubt = true;
        if (hard) for (const hinge of [0, 1] as const) for (const way of [1, -1] as const) put([leafOf(g, hinge, way).segs]);
        return;
      }
      const used = split === undefined || (rule.pair && only === undefined) ? swing : swing.filter(([hinge]) => (only ?? (split >= 0.5 ? 0 : 1)) === hinge);
      for (const [hinge, , both] of used) put(both ? [leafOf(g, hinge, 1).segs, leafOf(g, hinge, -1).segs] : [leafOf(g, hinge, 1).segs]);
    });
    const places: number[] = [];
    const goals: Parameters<typeof gaugeTurns>[0]['goals'][number][] = [];
    for (const [i, own] of seen.entries()) {
      if (own.state === 'no' || own.why === 'floor' || own.why === 'math') {
        if (own.bars.length) own.later = true;
        continue;
      }
      yield;
      if (own.state === 'door' && own.bars.length) own.later = true;
      const [inside, wheels]: [{ sheet: number; segs: Segs }[], { sheet: number; segs: Segs }[]] = [[], []];
      for (const k of homes[i]!) ((met) => met && inside.push({ sheet: spots[k]!.sheet, segs: met.segs }))(yield* meeting(spots[k]!.segs, spots[k]!.sheet, world.rooms[i]!));
      for (const sheet of new Set(inside.map((x) => x.sheet))) ((t) => t && wheels.push({ sheet, segs: t.segs }))(some(turnMass[sheet]) ? yield* meeting(turnMass[sheet] as Mass, sheet, world.rooms[i]!) : null);
      places.push(i);
      goals.push({ rooms: inside, turns: wheels, ...(world.rooms[i]!.pose ? { pose: world.rooms[i]!.pose! } : {}) });
    }
    const pits: { sheet: number; zone: Segs; holes: Segs[]; id: ExpressId; turn?: number; ahead?: Segs }[] = [];
    for (const { k, gate: { door: { id, c, u, n, half }, t }, side } of firsts) {
      const { sheet } = spots[k]!;
      const face = side > 0 ? t[1] : t[0];
      const near = yield* outlineOf([sheets[sheet]!.whole, quad(c, u, n, [-half - round, half + round], side > 0 ? [face, face + 2.5 * round] : [face - 2.5 * round, face]), gates.flatMap((x, m) => (home[m] === sheet ? quad(x.door.c, x.door.u, x.door.n, [-x.door.half, x.door.half], x.t) : []))], (has) => has(0) && has(1) && !has(2));
      if (!near) return null;
      // 문 앞에서 다른 문을 지나지 않고 이어진 데만: 건너편의 다른 채가 아니다
      const own = patchesOf(loopsIn(near)).find(({ loops }) => new Cover(all(loops)).has(...go(c, n, face + side * 0.05)));
      if (own) pits.push({ sheet, zone: all(own.loops), holes: [quad(c, u, n, [-half, half], t)], id, ...(haul ? { ahead: quad(c, u, n, [-half, half], side > 0 ? [face, face + 3 * round] : [face - 3 * round, face]) } : {}) });
    }
    for (const { k, id, segs, turn: way } of yards_) {
      const { sheet } = spots[k]!;
      const near = grown(boxOf(segs), round / 2);
      pits.push({ sheet, zone: segs, id, holes: way === undefined ? gates.flatMap(({ door: { c, u, n, half }, t }, m) => ((q) => ((b) => home[m] === sheet && b[0] < near[2] && b[2] > near[0] && b[1] < near[3] && b[3] > near[1])(boxOf(q)) ? [q] : [])(quad(c, u, n, [-half, half], t))) : [], ...(way === undefined ? {} : { turn: way }) });
    }
    const stops = cabins.flatMap(({ lift, z, segs }) => {
      const [x0, y0, x1, y1] = boxOf(segs);
      const sheet = sheets.findIndex((s, i) => s.faces.length && Math.abs(zAt(i, [(x0 + x1) / 2, (y0 + y1) / 2]) - z) < 0.02);
      return sheet < 0 ? [] : [{ lift, sheet, ring: Array.from({ length: segs.length / 4 }, (_, i): P2 => [segs[i * 4]!, segs[i * 4 + 1]!]) }];
    });
    const got = goals.length || haul ? yield* gaugeTurns({
      sheets: sheets.map((s, k) => ({ whole: s.whole, doors: doors[k]!, core: spots.reduce<Segs>((l, x, i) => (known[i] && x.sheet === k ? (pour(l, [...x.segs.segs]), l) : l), []) })),
      joints: joints.flatMap((s) => (sheetOf[s.i]! < sheetOf[s.j]! ? [{ a: sheetOf[s.i]!, b: sheetOf[s.j]!, at: s.a, u: s.u, n: s.n, long: s.long, far: FARS }] : [])),
      cabins: stops, starts: pits, goals, ...(haul ? { trace: haul.ask ?? ('route' as const) } : {}),
    }, wide, long, memo) : { goals: [], corners: [], shut: [], small: [] };
    for (const k of got?.small ?? []) if (!small.includes(world.lifts[k]!.id)) small.push(world.lifts[k]!.id);
    for (const k of got?.shut ?? []) if (!shut.includes(pits[k]!.id)) shut.push(pits[k]!.id);
    const stuck = !!got && got.shut.length === pits.length;
    // 긴 몸이 들지 않는 엘리베이터를 빼고 가 본 자리들: 거기 없는 방은 칸이 작아 못 가는 것이다(118차)
    const tight = new Set((got?.small ?? []).map((k) => world.lifts[k]!.id));
    const still = new Set(firsts.map((f) => f.k));
    if (tight.size) for (const k of still) for (const w of next[k]!) if (known[w.to] && !(w.lift !== undefined && tight.has(w.lift))) still.add(w.to);
    /** 길이 지나는 문들: 몸의 가운데가 문 자리의 가운데 줄을 넘는 데마다, 지나는 차례로 */
    const routed = ({ poses }: NonNullable<TurnFound['goals'][number]['route']>, exit: ExpressId): WheelRoute => ({
      exit, poses: poses.map(({ sheet, at, turn: way }) => ({ at: lift(sheet, at), turn: way })),
      gates: poses.flatMap((b, i) => {
        const a = poses[i - 1];
        if (!a || a.sheet !== b.sheet) return [];
        return gates.flatMap(({ door: { id, c, u, n, half }, t, open, clear, high, z }, m) => {
          if (home[m] !== a.sheet) return [];
          const mid = (t[0] + t[1]) / 2;
          const [p, q] = [a, b].map(({ at }) => dot([at[0] - c[0], at[1] - c[1]], n) - mid) as [number, number];
          if (p < 0 === q < 0) return [];
          const s = p / (p - q);
          const across = [0, 1].map((k) => a.at[k]! + (b.at[k]! - a.at[k]!) * s) as P2;
          if (Math.abs(dot([across[0] - c[0], across[1] - c[1]], u)) > half) return [];
          return [{ s, gate: { id, clear, ...(high === undefined ? {} : { high }), line: [open[0], open[1]].map((v): P3 => [...go(c, u, v, n, mid), z]) as [P3, P3] } }];
        }).sort((x, y) => x.s - y.s).map((x) => x.gate);
      }),
    });
    const turned = (got?.corners ?? []).map(({ sheet, line, has }) => bar({ kind: 'corner', line: line.map((p) => [p[0], p[1], ((z) => z[2])(lift(sheet, [(line[0][0] + line[1][0]) / 2, (line[0][1] + line[1][1]) / 2]))]) as [P3, P3], has, need: long }));
    places.forEach((i, k) => {
      const own = seen[i]!;
      const goal = got?.goals[k];
      if (!goal) Object.assign(own, { state: 'unknown', why: 'math' });
      else if (haul && goal.enter) goal.route && (own.route = routed(goal.route, pits[goal.route.start]!.id));
      else if (!goal.enter || (!goal.turn && own.state !== 'door')) {
        const bars_ = goal.via.map((c) => turned[c]!);
        if (!goal.enter) barredRooms.push(world.rooms[i]!);
        seen[i] = { room: i, state: goal.enter ? 'door' : 'no', bars: [...new Set(bars_)], other: 0, ...(goal.enter || bars_.length ? {} : { why: stuck ? 'start' : goal.none ? 'fit' : tight.size && !homes[i]!.some((s) => still.has(s)) ? 'cabin' : 'apart' }) };
      }
    });
  }
  for (const [i, own] of seen.entries()) if (world.rooms[i]!.blind && (own.state === 'yes' || own.state === 'door')) seen[i] = { ...own, state: 'unknown', why: 'blind' };

  // ───────── 열어 둔 문짝(117차) ─────────
  const leaves: WheelLeaf[] = [];
  const reached = haul ? new Set<number>() : yield* walk(new Map());
  for (const [m, g] of haul ? [] : gates.entries()) {
    const { door: { id, u, n, swing }, z } = g;
    if (home[m]! < 0 || !swing) continue;
    let worst: WheelLeaf | null = null;
    for (const [hinge, , both] of swing) for (const way of both ? ([1, -1] as const) : ([1] as const)) {
      yield;
      const { line: [from_, tip] } = leafOf(g, hinge, way);
      const r = wide / 2 - HAIR;
      const v: P2 = [n[0] * way, n[1] * way];
      // 선 문짝에서 반지름만큼: 끝은 둥글다
      const round_ = (p: P2, from: number): number[] => Array.from({ length: 33 }, (_, i) => ((a) => go(p, u, Math.cos(a) * r, v, Math.sin(a) * r))(from + (i * Math.PI) / 32)).flat();
      const stadium = wound([...round_(tip, 0), ...round_(from_, Math.PI)]);
      const box = boxOf(stadium);
      const cut = new Map<number, { print: Print }[]>();
      const [x0, y0, x1, y1] = grown(box, 0.05);
      const window = segsOf([x0, y0, x1, y0, x1, y1, x0, y1]);
      for (const a of cellSeats.at(box)) {
        const { sheet } = spots[cells[a]!.k]!;
        if (![from_, tip].some((p) => Math.abs(zAt(sheet, p) - z) < TALL)) continue;
        // 그 둘레에서 갈리지 않으면 온 칸에서도 갈리지 않는다
        const local = yield* outlineOf([cells[a]!.mass, window, stadium], (has) => has(0) && has(1) && !has(2));
        if (!local || patchesOf(loopsIn(local)).length < 2) continue;
        const rest = yield* outlineOf([cells[a]!.print.segs, stadium], (has) => has(0) && !has(1));
        const parts = rest ? patchesOf(loopsIn(rest)) : [];
        if (parts.length > 1) cut.set(a, parts.map(({ loops }) => ({ print: new Print(all(loops)) })));
      }
      if (!cut.size) continue;
      const still = yield* walk(cut);
      const lost = [...reached].filter((i) => !still.has(i));
      if (!lost.length) continue;
      // 이 문을 닫아도 갈 수 없는 방은 이 문으로만 가는 방이다
      const own = yield* walk(new Map(), m);
      const rooms = lost.filter((i) => own.has(i));
      if (!rooms.length || (worst && worst.rooms.length >= rooms.length)) continue;
      // 문짝의 끝에서 앞쪽의 가장 가까운 벽까지
      const e = sheets[home[m]!]!.whole;
      let gap = Infinity;
      for (let i = 0; i + 3 < e.length; i += 4) {
        const [dx, dy] = [e[i + 2]! - e[i]!, e[i + 3]! - e[i + 1]!];
        const s = Math.max(0, Math.min(1, ((tip[0] - e[i]!) * dx + (tip[1] - e[i + 1]!) * dy) / (dx * dx + dy * dy || 1)));
        const to: P2 = [e[i]! + dx * s - tip[0], e[i + 1]! + dy * s - tip[1]];
        const far = Math.hypot(...to);
        if (dot(to, v) > far / 2) gap = Math.min(gap, far);
      }
      worst = { id, line: [[...from_, z], [...tip, z]], rooms, ...(gap < wide ? { gap } : {}) };
    }
    if (worst) leaves.push(worst);
  }
  // 쓰인 것만 남기고 낮은 바닥부터, 위에서 왼쪽부터 번호를 매긴다
  const used = [...new Set(seen.flatMap((s) => s.bars))];
  const place = (b: WheelBar): P3 => [0, 1, 2].map((i) => (b.line[0][i]! + b.line[1][i]!) / 2) as P3;
  used.sort((a, b) => ((p, q) => Math.round(p[2] * 2) - Math.round(q[2] * 2) || q[1] - p[1] || p[0] - q[0])(place(bars[a]!), place(bars[b]!)));
  const no = new Map(used.map((b, i) => [b, i]));
  for (const s of seen) s.bars = s.bars.map((b) => no.get(b)!);
  const floors: WheelFloor[] = [];
  for (const [k, s] of sheets.entries()) {
    let reach = pieces.flatMap((p, i) => (p.sheet === k && hit[i] ? [...p.segs.segs] : []));
    if (!reach.length && !s.faces.some((i) => i < real)) continue;
    const box = boxOf(s.free.length ? s.free : faces[s.faces[0]!]!.segs);
    const z = faces[s.faces[0]!]!.at([box[0], box[1]]);
    const off_ = reach.length ? barredRooms.flatMap((r) => (z > r.lo - 0.35 && z < r.lo + 1.2 ? r.segs : [])) : [];
    if (off_.length) {
      const left = yield* outlineOf([reach, off_], (has) => has(0) && !has(1));
      if (!left) return null;
      reach = left;
    }
    floors.push({ z, reach, solid: s.solid });
  }
  return { rooms: seen, bars: used.map((b) => bars[b]!), floors, shut, small, level, leaves, doubt, ...(haul ? { gone: spots.flatMap((s, i) => (known[i] ? [...s.segs.segs] : [])) } : {}) };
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
