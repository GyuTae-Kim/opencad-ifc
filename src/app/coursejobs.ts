/**
 * 벽 나눔도(109차)에 쓸 벽들을 모아 앞에서 본 도형으로 펴고, 고른 대로 블록이나 스터드와 보드를 놓는다(순수 — DOM 없음). 놓는 셈은 coursegauge.ts, 넣은 값은 coursebook.ts, 그림과 표는 coursesheet.ts, 벽과 그 종류는 벽 종류표의 것이다(walljobs.ts).
 *
 * - 보는 쪽: 가로에 가까운 벽은 도면의 아래에서, 세로에 가까운 벽은 오른쪽에서 본 것이다. 그래서 그림의 왼쪽은 늘 도면의 왼쪽이거나 아래쪽이다. 조금 돌린 건물에서도 뒤집히지 않게 치수를 읽는 쪽(shelf.ts readable)을 쓰지 않는다
 * - 도형: 벽을 두께의 가운데에서 자른 것이다. 두 장으로 나뉘어 가운데가 빈 벽이면 가장 넓게 잘리는 데다. 굽거나 꺾인 벽은 두께의 가운데를 따라 토막마다 잘라 이어 편다. 기둥 · 보 · 바닥판 · 지붕판 · 기초와, 나누지 않는 벽이 지나는 자리를 뺀다. 보드 벽에서는 블록 벽의 자리도 뺀다
 * - 개구부: 뚫기 전의 형상에서 뚫은 것을 뺀 데다. 뚫기 전의 형상이 없으면(개구부를 따로 적지 않은 파일) 속에 난 구멍과, 밑에서 1.5 m 넘게 파인 데다
 * - 층: 벽이 위층의 바닥을 0.5 m 넘게 지나면 그 높이에서 나눠 층마다 놓는다
 * - 만나는 벽: 같은 것으로 나누는 곧은 벽끼리, 30°보다 크게 만나고 사이가 2 cm 안이면 맞물린다. 두께의 자리는 상대의 두께를 만나는 각으로 나눈 것이다. 귀에서는 turns.ts의 차례가 앞선 벽이 짝수 켜를, 가운데에 와서 닿는 벽과는 지나는 벽이 짝수 켜를 갖는다.
 *   보드 벽은 귀에서 앞선 벽이, 가운데에서는 지나는 벽이 이어지고 다른 벽이 그 면에서 멈춘다
 * - 블록 켜(110차): 켜와 그 자리가 적힌 블록 벽이면 만나는 자리를 블록 켜의 자리와 두께로 잰다. 미장이 붙은 벽의 귀에서 넘겨주는 것은 미장의 면이 아니라 블록의 면까지다. 블록 켜는 재료의 이름으로 찾고, 없으면 가장 두꺼운 켜다. 둘 이상이면 두꺼운 것 하나만 놓고 그렇다고 말한다.
 *   켜의 합이 형상의 두께와 1 mm 넘게 다르거나 쌓은 쪽이 적혀 있지 않으면 벽 전체의 두께로 재고 그 수를 말한다
 * - 천장까지만(110차): 고르면 보드의 면마다 그 면에서 5 cm 떨어진 데를 벽을 따라 잘라, 거기서 가장 낮은 천장(IfcCovering CEILING)의 밑에 넣은 높이를 더한 데까지만 붙인다. 벽의 밑에서 1.2 m보다 낮은 천장은 보지 않는다.
 *   0.6 m보다 좁게 비는 데(만나는 벽의 두께, 커튼 박스)는 양옆의 천장을 가운데까지 잇고, 그보다 넓게 천장이 없는 데는 벽의 위까지다. 스터드는 그대로 선다
 * - 결정(2026-12-27): 0.5 m · 2 cm · 30° · 1.5 m · 5 cm · 1.2 m · 0.6 m는 스스로 정했다
 * - 일의 양: 벽마다 그 곁의 요소의 삼각형의 수, 굽은 벽이면 × 토막의 수. 놓는 셈은 장의 자리 수
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import { nameKey } from './areagroups';
import { blockOf, boardOf, type CourseSet, type CourseUse, guessed, isBlock } from './coursebook';
import { bedsOf, type Blocks, blocksOn, boardFace, type Boards, boardsOn, coursesIn, type Face, type Frame, framesOn, packed, type Piece, rowsIn, uprights, type Zone } from './coursegauge';
import { type Bed, type End, startFor } from './courseseek';
import type { Counted, CutHost } from './cutjobs';
import { patchesOf } from './areagauge';
import { soup } from './ductgauge';
import { pacer } from './dxf';
import { isFoot } from './footinch';
import type { JoineryFloor } from './joinery';
import { areaOf, loopsIn, outlineOf, segsOf, type Segs } from './planarea';
import { fileOf, planElements, type Paced } from './plancut';
import { boxOf, Shelf, type Box } from './shelf';
import { turnOf, type Turn } from './turns';
import { stripsOf } from './wallband';
import type { WallIn } from './wallgauge';
import type { WallKind } from './walltypes';

type P2 = [number, number];
const dot = (a: Readonly<P2>, b: Readonly<P2>): number => a[0] * b[0] + a[1] * b[1];
const cross = (a: Readonly<P2>, b: Readonly<P2>): number => a[0] * b[1] - a[1] * b[0];
const low = (l: readonly number[]): number => l.reduce((m, v) => Math.min(m, v), Infinity);
const high = (l: readonly number[]): number => l.reduce((m, v) => Math.max(m, v), -Infinity);

/** 평면의 토막 하나를 따라 선 자르는 면: 시작과 방향과 길이, 편 그림에서의 자리 */
interface Leg {
  p: P2;
  u: P2;
  long: number;
  from: number;
}
/** 벽을 끊는 것의 갈래. 겹친 데는 앞의 것이다 */
const BREAKS = ['Column', 'Pile', 'Beam', 'Slab', 'Roof', 'Footing', 'Wall'] as const;
export type BreakKind = (typeof BREAKS)[number];
interface Solid {
  P: ArrayLike<number>;
  T: readonly number[] | null;
  back?: boolean;
}
/** 벽 하나를 편 것 */
export interface CourseBody {
  id: ExpressId;
  kind: WallKind;
  floor: JoineryFloor | null;
  name: string;
  thick: number;
  /** 자른 면에서 잰 두께의 두 면(보는 쪽이 +)과, 블록 켜의 두 면(110차 — 벽 전체가 블록이면 없다) */
  band: P2;
  core?: P2;
  /** 켜의 자리를 몰라 벽 전체의 두께를 쓴 것, 블록 켜가 둘 이상인 것 */
  vague?: true;
  twin?: true;
  bent: boolean;
  legs: Leg[];
  /** 뚫은 벽과 개구부(s, z — 속이 왼쪽)와 개구부의 상자들 */
  segs: Segs;
  open: Segs;
  holes: Box[];
  /** 삼각형들(아홉 수씩, 장면의 m) */
  P: readonly Float64Array[];
}
export interface CourseSite {
  bodies: CourseBody[];
  /** 벽을 끊는 것들(기둥 · 보 · 바닥판 …) */
  stops: Shelf<{ id: ExpressId; layer: string; kind: BreakKind; P: Float64Array; T: readonly number[]; back: boolean; box: ArrayLike<number> }>;
  /** 천장들(보드를 천장까지만 붙일 때만 모은다 — 110차) */
  tops?: Shelf<Solid & { box: ArrayLike<number> }>;
  /** 시작하는 자리를 옮겨 보는 걸음(m) */
  step: number;
  /** 닫히지 않아 어디가 속인지 몰라 빼지 못한 것의 수 */
  open: number;
  floors: readonly JoineryFloor[];
  turn: Turn;
  kinds: readonly WallKind[];
  /** 형상에서 두 면을 정하지 못한 벽(기운 벽 · 두께가 고르지 않은 벽), 세지 않은 겹친 파일 */
  odd: ExpressId[];
  mute: readonly string[];
}
/** 시작하는 자리: 오른쪽 끝인지, 첫 온 장을 거기서 민 거리(m), 사용자가 고른 끝의 온 장에서 옮겼는지 */
export interface Start {
  right: boolean;
  off: number;
  moved: boolean;
}
/** 나눈 벽 하나(층마다) */
export interface CoursePart {
  no: string;
  body: CourseBody;
  use: 'block' | 'board';
  floor: JoineryFloor | null;
  /** 그림의 도형: 왼쪽 아래(가장 왼쪽과 가장 낮은 데)가 원점이 되게 옮긴 것과, 옮긴 거리 */
  segs: Segs;
  at: P2;
  box: Box;
  holes: Box[];
  /** 벽의 속에서 벽을 끊은 것들이 차지한 데(벽의 끝에서 멈춘 것은 넣지 않는다) */
  breaks: { kind: BreakKind; box: Box; segs: Segs }[];
  blocks?: Blocks;
  frame?: Frame;
  /** cap이 같은 겹은 붙인 자리가 같다(110차 — 천장이 면마다 다르면 다르다) */
  boards?: { side: number; ply: number; cap: number; laid: Boards }[];
  /** 시작하는 자리를 옮겼으면(110차) 어느 끝에서 첫 온 장을 얼마나 밀었는지 */
  start?: Start;
  /** 면마다 보드를 붙인 높이(천장까지만 붙일 때): 가장 낮은 데와 높은 데, bare면 천장을 찾지 못한 데가 있다. 천장이 하나도 없으면 null */
  caps?: ({ lo: number; hi: number; bare: boolean } | null)[];
}
export interface CoursesFound {
  site: CourseSite;
  set: CourseSet;
  parts: CoursePart[];
  /** 종류마다 무엇으로 나누는지와, 사용자가 고른 것인지 */
  uses: ReadonlyMap<WallKind, { use: CourseUse; said: boolean }>;
  /** 층(열쇠)마다 바닥에서 1.2 m 위에서 자른 벽들과, 나눈 벽을 끊은 기둥들(post)의 평면 */
  plans: ReadonlyMap<string, readonly { id: ExpressId; segs: Segs; post?: string }[]>;
  /** 크기를 넣지 않아 나누지 못한 벽의 수(블록 · 보드), 셈하지 못한 벽 */
  blank: { block: number; board: number };
  failed: ExpressId[];
}

const STOP = /^Ifc(Column|Pile|Beam|Slab|Roof|Footing)/;
const PAST = 0.5;
const NEAR = 0.02;
const SKEW = 0.5;
const TALL = 1.5;
const PLAN = 1.2;

/** 세로 면으로 자른 토막들(s = u를 따라 p에서, z). 살이 왼쪽이다 */
function sliced(P: ArrayLike<number>, T: readonly number[] | null, { p, u }: Pick<Leg, 'p' | 'u'>, out: Segs = []): Segs {
  // 보는 쪽(오른쪽이 u이고 위가 z)
  const n: P2 = [u[1], 0 - u[0]];
  const count = T ? T.length : P.length / 3;
  for (let t = 0; t + 2 < count; t += 3) {
    const o = [0, 1, 2].map((k) => (T ? T[t + k]! : (t + k) * 3)) as [number, number, number];
    const d = o.map((i) => (P[i]! - p[0]) * n[0] + (P[i + 1]! - p[1]) * n[1]) as [number, number, number];
    const up = d.map((x) => x >= 0);
    if (up[0] === up[1] && up[1] === up[2]) continue;
    // 한 귀만 다른 쪽이다: 그 귀에서 나간 두 변에서 만난다
    const k = up[0] === up[1] ? 2 : up[0] === up[2] ? 1 : 0;
    const spot = (j: number): P2 => {
      const [a, b] = [o[k]!, o[j]!];
      const f = d[k]! / (d[k]! - d[j]!);
      const at = (i: number): number => P[a + i]! + (P[b + i]! - P[a + i]!) * f;
      return [(at(0) - p[0]) * u[0] + (at(1) - p[1]) * u[1], at(2)];
    };
    const [a, b] = [spot((k + 1) % 3), spot((k + 2) % 3)];
    // 세모를 도는 차례가 바깥에서 보아 반시계이므로, 앞쪽 귀가 하나면 a에서 b로 갈 때 살이 왼쪽이다(윗면: 앞의 귀에서 오른쪽 뒤 · 왼쪽 뒤로 돈다)
    const [from, to] = up[k] ? [a, b] : [b, a];
    if (from[0] !== to[0] || from[1] !== to[1]) out.push(...from, ...to);
  }
  return out;
}
const moved = (segs: Segs, x: number, y: number): Segs => segs.map((v, i) => v + (i % 2 ? y : x));
/** 부피의 부호: 뒤집힌 그물이면 토막을 거꾸로 */
const turnedIn = (P: ArrayLike<number>, T: readonly number[] | null = null): boolean => {
  let v = 0;
  const count = T ? T.length : P.length / 3;
  for (let t = 0; t + 2 < count; t += 3) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = [0, 1, 2].flatMap((k) => ((i) => [0, 1, 2].map((j) => P[i + j]! - P[j]!))(T ? T[t + k]! : (t + k) * 3)) as [number, number, number, number, number, number, number, number, number];
    v += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
  }
  return v < 0;
};
const flipped = (segs: Segs): Segs => segs.map((_, i) => segs[i - (i % 4) + ((i + 2) % 4)]!);

/** 입체들을 토막마다 잘라 편 도형. 이어지지 않으면 null */
function* unrolled(solids: readonly Solid[], legs: readonly Leg[]): Paced<Segs | null> {
  const all: Segs = [];
  for (const leg of legs) {
    const cut = solids.flatMap(({ P, T, back }) => ((s) => (back ? flipped(s) : s))(sliced(P, T, leg)));
    if (!cut.length) continue;
    if (legs.length === 1) {
      all.push(...cut);
      continue;
    }
    yield;
    // 먼 데까지 뻗은 네모를 쓰지 않는다: 좌표가 크면 그만큼 거칠게 셈한다(planarea.ts)
    const [, low, , top] = boxOf(cut);
    const got = yield* outlineOf([cut, segsOf([0, low - 1, leg.long, low - 1, leg.long, top + 1, 0, top + 1])], (has) => has(0) && has(1));
    if (!got) return null;
    all.push(...moved(got, leg.from, 0));
  }
  return all.length ? yield* outlineOf([all], (has) => has(0)) : all;
}

/** 그림의 오른쪽이 될 방향: 가로에 가까우면 도면의 오른쪽, 세로에 가까우면 위쪽 */
const facing = ([x, y]: Readonly<P2>): P2 => ((Math.abs(x) >= Math.abs(y) ? x : y) >= 0 ? [x, y] : [0 - x, 0 - y]);
/** 두께의 속에서 블록 켜의 자리(110차). v는 두께의 방향, lo와 hi는 두 면 */
type Core = Pick<CourseBody, 'core' | 'vague' | 'twin'>;
function coreOf({ layers }: WallIn['fact'], way: WallIn['shape']['way'], v: P2, [lo, hi]: P2): Core {
  const list = layers.filter((l) => !(l.thick <= 0));
  if (list.length < 2) return {};
  const said = list.filter((l) => isBlock(l.name));
  const own = (said.length ? said : list).reduce((m, l) => (l.thick > m.thick ? l : m));
  const twin = said.length > 1 ? { twin: true as const } : {};
  const even = list.every((l, i) => ((o) => o.name === l.name && Math.abs(o.thick - l.thick) < 1e-6)(list.at(-1 - i)!));
  if (!(Math.abs(list.reduce((s, l) => s + l.thick, 0) - (hi - lo)) < 1e-3) || (!way && !even)) return { vague: true, ...twin };
  const before = list.slice(0, list.indexOf(own)).reduce((s, l) => s + l.thick, 0);
  const first = !way || way.d[0] * v[0] + way.d[1] * v[1] > 0;
  return { core: first ? [lo + before, lo + before + own.thick] : [hi - before - own.thick, hi - before], ...twin };
}
/** 두께의 가운데를 따라 놓인 토막들. 켜의 자리를 알면(core) 블록 켜의 가운데다. 정하지 못하면 null */
function* legsOf(solids: readonly Float64Array[], n: readonly number[] | undefined, core: (v: P2, band: P2) => Core): Paced<({ legs: Leg[]; thick: number; band: P2 } & Core) | null> {
  if (n) {
    // 기운 벽은 앞에서 본 도형이 두께마다 다르다
    if (Math.abs(n[2]!) > 0.02) return null;
    const flat = Math.hypot(n[0]!, n[1]!);
    const u = facing([0 - n[1]! / flat, n[0]! / flat]);
    const v: P2 = [u[1], 0 - u[0]];
    let [lo, hi, from, to] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const P of solids) for (let i = 0; i + 2 < P.length; i += 3) ((d, s) => ((lo = Math.min(lo, d)), (hi = Math.max(hi, d)), (from = Math.min(from, s)), (to = Math.max(to, s))))(dot([P[i]!, P[i + 1]!], v), dot([P[i]!, P[i + 1]!], u));
    const at = (d: number): Leg => ({ p: [u[0] * from + v[0] * d, u[1] * from + v[1] * d], u, long: to - from, from: 0 });
    // 두 장으로 나뉜 벽의 가운데는 비어 있다
    let best: { leg: Leg; area: number; d: number } | null = null;
    const own = core(v, [lo, hi]);
    for (const [i, f] of [...(own.core ? [((own.core[0] + own.core[1]) / 2 - lo) / (hi - lo)] : []), 0.5, 0.25, 0.75, 0.1, 0.9].entries()) {
      const d = lo + (hi - lo) * f + 3e-6;
      const leg = at(d);
      const area = Math.abs(solids.reduce((s, P) => s + Math.abs(areaOf(sliced(P, null, leg))), 0));
      if (!best || area > best.area * 1.5) best = { leg, area, d };
      if (!i && area > 0.5 * (to - from) * (hi - lo) && area > 0) break;
    }
    if (!best || !(best.area > 0)) return null;
    const { d } = best;
    return { legs: [best.leg], thick: hi - lo, band: [lo - d, hi - d], ...own, ...(own.core ? { core: [own.core[0] - d, own.core[1] - d] } : {}) };
  }
  const steps = stripsOf(solids, [1, 0, 0], [0, 1, 0]);
  let step = steps.next();
  for (; !step.done; step = steps.next()) yield;
  const got = step.value;
  if (!got || got.sides.length !== 1) return null;
  const [right, left] = got.sides[0]!;
  const back = [...left.p].reverse();
  if (back.length !== right.p.length) return null;
  let path = right.p.map((q, i): P2 => [(q[0] + back[i]![0]) / 2, (q[1] + back[i]![1]) / 2]);
  // 그림의 오른쪽이 도면의 오른쪽이나 위쪽이 되게
  const [a, b] = [path[0]!, path.at(-1)!];
  const way: P2 = [b[0] - a[0], b[1] - a[1]];
  if (Math.hypot(...way) > 1e-6 && dot(facing(way), way) < 0) path = path.reverse();
  const legs: Leg[] = [];
  let from = 0;
  path.slice(1).forEach((q, i) => {
    const p = path[i]!;
    const long = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (long < 1e-6) return;
    legs.push({ p, u: [(q[0] - p[0]) / long, (q[1] - p[1]) / long], long, from });
    from += long;
  });
  return legs.length ? { legs, thick: got.thick, band: [0 - got.thick / 2, got.thick / 2] } : null;
}

function* bodyOf({ id, fact, shape, floor }: WallIn, kind: WallKind): Paced<CourseBody | null> {
  if (shape.why || !shape.solids.length) return null;
  const move = (l: readonly Float64Array[]): Float64Array[] => l.map((P) => P.map((v, i) => v + shape.at[i % 3]!));
  const net = move(shape.solids);
  const full = shape.whole ? move(shape.whole) : net;
  const way = yield* legsOf(full, shape.n, (v, band) => coreOf(fact, shape.way, v, band));
  if (!way) return null;
  const solid = (l: readonly Float64Array[]): { P: Float64Array; T: null; back: boolean }[] => l.map((P) => ({ P, T: null, back: turnedIn(P) }));
  const segs = yield* unrolled(solid(net), way.legs);
  if (!segs?.length) return null;
  let open: Segs = [];
  if (full !== net) {
    const whole = yield* unrolled(solid(full), way.legs);
    const got = whole && (yield* outlineOf([whole, segs], (has) => has(0) && !has(1)));
    if (!got) return null;
    open = got;
  } else {
    // 개구부를 따로 적지 않은 벽: 속에 난 구멍과, 밑에서 높이 파인 데
    const base = boxOf(segs)[1];
    for (const l of loopsIn(segs)) {
      const own = segsOf(l);
      if (areaOf(own) < 0) open.push(...flipped(own));
      else
        for (let i = 0; i < l.length; i += 2) {
          const p = Array.from({ length: 4 }, (_, k): P2 => [l[(i + k * 2) % l.length]!, l[(i + k * 2 + 1) % l.length]!]);
          if (Math.abs(p[0]![1] - base) < 0.02 && Math.abs(p[3]![1] - base) < 0.02 && Math.abs(p[0]![0] - p[1]![0]) < 1e-3 && Math.abs(p[2]![0] - p[3]![0]) < 1e-3 && p[1]![1] - base > TALL && p[2]![0] > p[1]![0]) open.push(...segsOf([p[0]![0], base, p[3]![0], base, ...p[2]!, ...p[1]!]));
        }
    }
  }
  const holes = loopsIn(open).filter((l) => areaOf(segsOf(l)) > 1e-3).map((l) => boxOf(l)).filter((b) => b[2] - b[0] > 0.02 && b[3] - b[1] > 0.02);
  const name = [fact.type, ...fact.layers.map((l) => l.name), ...fact.materials].find((s) => s.trim()) ?? '';
  return { id, kind, floor, name, ...way, bent: way.legs.length > 1, segs, open, holes, P: net };
}

/** 벽들을 모아 편다. 그만두었거나 해석이 멈췄으면 null */
export async function courseSite(host: CutHost, stopped: () => boolean, counted: Counted): Promise<CourseSite | null> {
  const found = await counted.walls(stopped);
  if (!found || stopped()) return null;
  const { survey, walls } = found;
  const { builder, tree } = host;
  const over = host.over?.names.length ? host.over : undefined;
  const scene = over ? over.scene(builder) : builder;
  const className = (id: ExpressId): string => (fileOf(id) ? over!.className(id) : ((n) => (n >= 0 ? tree.className(n) : ''))(tree.nodeOf(id)));
  const stops: CourseSite['stops'] = new Shelf();
  let open = 0;
  for (const e of planElements(scene.products, scene.meshes, (id) => STOP.test(className(id)), className)) {
    if (!e.bbox || e.empty) continue;
    if (!e.meshes.every((m) => m.closed)) {
      open++;
      continue;
    }
    const { P, T } = soup(e);
    stops.add([e.bbox[0]!, e.bbox[1]!, e.bbox[3]!, e.bbox[4]!], { id: e.id, layer: e.layer, kind: STOP.exec(e.layer)![1] as BreakKind, P, T, back: turnedIn(P, T), box: e.bbox });
  }
  const own = walls.filter((w) => survey.of.has(w.id));
  const turn = await turnOf(host, own.map((w) => w.id));
  const odd: ExpressId[] = [];
  const bodies = await pacer(() => !stopped())(
    (function* () {
      const out: CourseBody[] = [];
      for (const w of own) {
        yield;
        const b = yield* bodyOf(w, survey.of.get(w.id)!);
        b ? out.push(b) : odd.push(w.id);
      }
      return out;
    })(),
  );
  return bodies && { bodies, stops, open, floors: survey.floors, turn, kinds: survey.kinds, odd, mute: found.mute, step: isFoot(host.index.lengthUnit.toMetre) || Math.abs(host.index.lengthUnit.toMetre / 0.0254 - 1) < 1e-4 ? 0.0254 / 16 : 1e-3 };
}
/** 천장들을 모은다(110차). 그만두었거나 해석이 멈췄으면 null */
export async function ceilingShelf(host: CutHost, stopped: () => boolean, counted: Counted): Promise<CourseSite['tops'] | null> {
  const decks = await counted.decks(stopped);
  if (!decks || stopped()) return null;
  const over = host.over?.names.length ? host.over : undefined;
  const scene = over ? over.scene(host.builder) : host.builder;
  const tops: NonNullable<CourseSite['tops']> = new Shelf();
  const ceiling = (id: ExpressId): boolean => ((d) => d !== undefined && decks.survey.of.get(d)?.role === 'ceiling')(decks.owner.get(id));
  for (const e of planElements(scene.products, scene.meshes, ceiling, () => 'IfcCovering')) {
    if (!e.bbox || e.empty) continue;
    const { P, T } = soup(e);
    tops.add([e.bbox[0]!, e.bbox[1]!, e.bbox[3]!, e.bbox[4]!], { P, T, box: e.bbox });
  }
  return tops;
}
/** 천장을 잰 자리: 벽의 면에서 떨어진 거리, 그보다 낮으면 천장이 아닌 높이, 양옆의 천장으로 잇는 가장 넓은 틈(m) */
const [BESIDE, HEAD, BRIDGE] = [0.05, 1.2, 0.6];
/** 벽의 한 면에서 천장(밑 + rise)보다 위인 데(s, z). 천장이 하나도 없으면 null */
function overCeiling(tops: NonNullable<CourseSite['tops']>, body: CourseBody, side: number, [x0, y0, x1, y1]: Box, rise: number): { segs: Segs; lo: number; hi: number; bare: boolean } | null {
  const d = side ? body.band[0] - BESIDE : body.band[1] + BESIDE;
  const lines: [a: number, za: number, b: number, zb: number][] = [];
  for (const { p, u, long, from } of body.legs) {
    const leg = { p: [p[0] + u[1] * d, p[1] - u[0] * d] as P2, u };
    const ends = [leg.p, [leg.p[0] + u[0] * long, leg.p[1] + u[1] * long]].flat();
    const near = new Set<Solid>();
    tops.some(((b) => [b[0] - 1e-3, b[1] - 1e-3, b[2] + 1e-3, b[3] + 1e-3] as Box)(boxOf(ends)), (t) => (t.box[5]! > y0 + HEAD && t.box[2]! < y1 && near.add(t), false));
    for (const { P, T } of near) {
      const cut = sliced(P, T, leg);
      for (let i = 0; i + 3 < cut.length; i += 4) {
        const [s0, z0, s1, z1] = cut[i]! < cut[i + 2]! ? [cut[i]!, cut[i + 1]!, cut[i + 2]!, cut[i + 3]!] : [cut[i + 2]!, cut[i + 3]!, cut[i]!, cut[i + 1]!];
        // 꺾인 벽은 토막에 든 데만
        const [a, b] = body.legs.length > 1 ? [Math.max(0, s0), Math.min(long, s1)] : [s0, s1];
        const at = (s: number): number => z0 + ((z1 - z0) * (s - s0)) / (s1 - s0);
        if (b - a > 1e-6 && Math.min(z0, z1) > y0 + HEAD) lines.push([a + from, at(a), b + from, at(b)]);
      }
    }
  }
  const cuts = [...new Set([x0, x1, ...lines.flatMap((l) => [l[0], l[2]])])].filter((s) => s >= x0 && s <= x1).sort((a, b) => a - b);
  const under: [a: number, za: number, b: number, zb: number][] = [];
  cuts.forEach((b, i) => {
    const a = cuts[i - 1];
    if (a === undefined || b - a < 1e-6) return;
    const mid = (a + b) / 2;
    const at = (l: (typeof lines)[number], s: number): number => l[1] + ((l[3] - l[1]) * (s - l[0])) / (l[2] - l[0]);
    const own = lines.filter((l) => l[0] <= mid && l[2] >= mid).reduce<(typeof lines)[number] | null>((m, l) => (!m || at(l, mid) < at(m, mid) ? l : m), null);
    if (own) under.push([a, at(own, a), b, at(own, b)]);
  });
  if (!under.length) return null;
  // 좁게 비는 데를 잇는다
  let bare = false;
  const full: typeof under = [];
  const fill = (a: number, b: number, left: number | undefined, right: number | undefined): void => {
    if (b - a < 1e-6) return;
    // 꼭 0.6 m인 것은 좁은 것이 아니다: 끝자리의 반올림(0.1 mm까지)으로 갈리지 않게
    if (b - a > BRIDGE - 1e-4) return void (bare = true);
    const m = left === undefined ? a : right === undefined ? b : (a + b) / 2;
    if (left !== undefined) full.push([a, left, m, left]);
    if (right !== undefined) full.push([m, right, b, right]);
  };
  under.forEach((l, i) => {
    const was = under[i - 1];
    fill(was ? was[2] : x0, l[0], was?.[3], l[1]);
    full.push(l);
  });
  fill(under.at(-1)![2], x1, under.at(-1)![3], undefined);
  const heights = full.flatMap((l) => [l[1], l[3]]).map((z) => Math.min(y1, z + rise));
  return { segs: full.flatMap(([a, za, b, zb]) => (Math.min(za, zb) + rise < y1 ? segsOf([a, za + rise, b, zb + rise, b, y1 + 1, a, y1 + 1]) : [])), lo: low(heights), hi: high(heights), bare };
}

const solidsOf = ({ P }: Pick<CourseBody, 'P'>): Solid[] => P.map((p) => ({ P: p, T: null, back: turnedIn(p) }));
/** 높이 z에서 자른 평면(속이 왼쪽): 형상을 x축으로 눕혀 같은 셈으로 자른다 */
function* planAt(solids: readonly Solid[], z: number): Paced<Segs> {
  const segs = solids.flatMap(({ P: p, T, back }) => {
    const laid = Float64Array.from(p, (_, i) => (i % 3 === 0 ? p[i]! : i % 3 === 1 ? 0 - p[i + 1]! : p[i - 1]!));
    const cut = sliced(laid, T, { p: [0, 0 - z], u: [1, 0] });
    return back ? flipped(cut) : cut;
  });
  return segs.length ? ((yield* outlineOf([segs], (has) => has(0))) ?? []) : [];
}

/** 벽 종류를 기억하는 열쇠: 이름과 켜 */
export const kindKey = ({ type, layers, materials }: Pick<WallKind, 'type' | 'layers' | 'materials'>): string => nameKey([type, ...layers.map((l) => `${l.name} ${Number.isFinite(l.thick) ? Math.round(l.thick * 1e3) : '?'}`), ...materials].join(' | '));
/** 종류를 무엇으로 나눌지 */
export const useOf = (kind: WallKind, { kinds }: CourseSet): { use: CourseUse; said: boolean } => ((x) => (x ? { use: x, said: true } : { use: guessed([kind.type, ...kind.layers.map((l) => l.name), ...kind.materials]), said: false }))(kinds?.[kindKey(kind)]);

/** 곧은 벽 a의 띠(mine — 두께의 두 면)에서 b의 띠(his)가 차지한 s의 구간 */
function spanOn(a: CourseBody, b: CourseBody, mine: P2, his: P2): { a: number; b: number } {
  const [p, q] = [a.legs[0]!, b.legs[0]!];
  const [m, n]: [P2, P2] = [[p.u[1], 0 - p.u[0]], [q.u[1], 0 - q.u[0]]];
  const far = dot([p.p[0] - q.p[0], p.p[1] - q.p[1]], n);
  const at = mine.flatMap((d) => his.map((e) => (e - far - d * dot(m, n)) / dot(p.u, n)));
  return { a: low(at), b: high(at) };
}
/** 곧은 두 벽이 만나는 자리: a에서 본 b의 구간. 만나지 않으면 null */
function meeting(a: CourseBody, b: CourseBody): { a: number; b: number; at: Zone['at'] } | null {
  const [p, q] = [a.legs[0]!, b.legs[0]!];
  if (Math.abs(cross(p.u, q.u)) < SKEW) return null;
  const [x0, , x1] = boxOf(a.segs);
  const zone = spanOn(a, b, a.band, b.band);
  if (zone.a > x1 + NEAR || zone.b < x0 - NEAR) return null;
  return { ...zone, at: zone.a <= x0 + NEAR ? 'left' : zone.b >= x1 - NEAR ? 'right' : 'mid' };
}

/** 넣은 값으로 놓는다. 그만두었으면 null */
export async function coursesOf(site: CourseSite, set: CourseSet, stopped: () => boolean): Promise<CoursesFound | null> {
  const uses = new Map(site.kinds.map((k) => [k, useOf(k, set)]));
  const [block, board] = [blockOf(set), boardOf(set)];
  const blank = { block: 0, board: 0 };
  const failed: ExpressId[] = [];
  const useAt = (b: CourseBody): CourseUse => uses.get(b.kind)!.use;
  const planOf = (b: CourseBody): Box => {
    // 자른 면이 블록 켜의 가운데면(110차) 두 면이 거기서 같은 거리가 아니다
    const pad = Math.max(0 - b.band[0], b.band[1]) + NEAR;
    const l = b.legs.flatMap((x) => [x.p, [x.p[0] + x.u[0] * x.long, x.p[1] + x.u[1] * x.long]]).flat();
    return ((o) => [o[0] - pad, o[1] - pad, o[2] + pad, o[3] + pad] as Box)(boxOf(l));
  };
  const near = new Shelf<CourseBody>();
  for (const b of site.bodies) near.add(planOf(b), b);
  const right = !!set.right;
  /** 시작하는 자리를 찾는다(110차 — 찾게 했고 좁은 조각의 폭을 넣었을 때만) */
  function* seek(from: ((right: boolean) => End) | null): Paced<Start> {
    if (!from || !set.seek || !set.least) return { right, off: 0, moved: false };
    const { end, off } = yield* startFor([from(right), from(!right)], set.least, site.step);
    return { right: end ? !right : right, off, moved: end > 0 || off > 0 };
  }
  const plans = new Map<string, { id: ExpressId; segs: Segs; post?: string }[]>();
  /** 나눈 벽마다 그 벽을 끊은 기둥들 */
  const posts = new Map<ExpressId, Set<{ id: ExpressId; layer: string; box: ArrayLike<number> } & Solid>>();
  const made = await pacer(() => !stopped())(
    (function* (): Paced<Omit<CoursePart, 'no'>[]> {
      const out: Omit<CoursePart, 'no'>[] = [];
      for (const body of site.bodies) {
        const use = useAt(body);
        if (use === 'none') continue;
        if (use === 'block' ? !block : !board) {
          blank[use]++;
          continue;
        }
        yield;
        const plan = planOf(body);
        const [, z0, , z1] = boxOf(body.segs);
        // 끊는 것들
        const cuts = new Map<BreakKind, Set<Solid>>();
        const cutBy = (kind: BreakKind, s: Solid): unknown => (cuts.get(kind) ?? cuts.set(kind, new Set()).get(kind)!).add(s);
        site.stops.some(plan, (e) => {
          if (e.box[2]! >= z1 || e.box[5]! <= z0) return false;
          cutBy(e.kind, e);
          if ((e.kind === 'Column' || e.kind === 'Pile') && body.legs.some((l) => ((s) => s.length > 0 && ((b) => b[2] > 1e-3 && b[0] < l.long - 1e-3)(boxOf(s)))(sliced(e.P, e.T, l)))) (posts.get(body.id) ?? posts.set(body.id, new Set()).get(body.id)!).add(e);
          return false;
        });
        const around: CourseBody[] = [];
        near.some(plan, (o) => (o !== body && !around.includes(o) && around.push(o), false));
        for (const o of around) if (useAt(o) === 'none' || (use === 'board' && useAt(o) === 'block')) for (const s of solidsOf(o)) cutBy('Wall', s);
        const torn: { kind: BreakKind; segs: Segs }[] = [];
        let lost = false;
        for (const kind of BREAKS) {
          const own = cuts.get(kind);
          const segs = own ? yield* unrolled([...own], body.legs) : [];
          lost ||= !segs;
          if (segs?.length) torn.push({ kind, segs });
        }
        const stops = torn.flatMap((x) => x.segs);
        const left = lost ? null : (stops.length ? yield* outlineOf([body.segs, stops], (has) => has(0) && !has(1)) : body.segs);
        if (!left) {
          failed.push(body.id);
          continue;
        }
        if (!left.length) continue;
        // 만나는 벽들
        const zones: Zone[] = [];
        for (const o of body.bent ? [] : around) {
          if (useAt(o) !== use || o.bent) continue;
          const [mine, his] = [meeting(body, o), meeting(o, body)];
          const [, lo, , hi] = boxOf(o.segs);
          if (!mine || !his || Math.min(hi, z1) - Math.max(lo, z0) < 0.1) continue;
          const first = mine.at === 'mid' && his.at !== 'mid' ? true : mine.at !== 'mid' && his.at === 'mid' ? false : site.turn(body.id, o.id) < 0;
          // 가운데끼리 만나는 자리에서도 앞선 벽이 짝수 켜다
          const core = use === 'block' && o.core ? { ...spanOn(body, o, body.core ?? body.band, o.core), fill: true as const } : {};
          zones.push({ ...mine, ...core, lo, hi, own: use === 'block' ? (first ? 0 : 1) : first ? 'all' : 'none' });
        }
        // 층마다
        const house = body.floor?.house;
        const floors = site.floors.filter((f) => f.house === house);
        const levels = [...new Set(floors.filter((f) => f.z > z0 + PAST && f.z < z1 - PAST).map((f) => f.z))].sort((a, b) => a - b);
        // 나눈 벽의 맨 밑은 거기서 가장 가까운 아래의 층이다: 위층에 적힌 벽이 아래층부터 서기도 한다
        const lowest = levels.length ? floors.reduce<JoineryFloor | null>((m, f) => (f.z <= z0 + PAST && (!m || f.z > m.z) ? f : m), null) : null;
        const [x0, y0, x1, y1] = boxOf(left);
        const steps = [Math.min(y0, z0) - 1, ...levels, Math.max(y1, z1) + 1];
        for (let k = 0; k + 1 < steps.length; k++) {
          yield;
          const [from, to] = [steps[k]!, steps[k + 1]!];
          const own = levels.length ? yield* outlineOf([left, segsOf([x0 - 1, from, x1 + 1, from, x1 + 1, to, x0 - 1, to])], (has) => has(0) && has(1)) : left;
          if (!own) {
            failed.push(body.id);
            break;
          }
          if (areaOf(own) < 1e-3) continue;
          const clip = (o: Box): Box => [o[0], Math.max(o[1], from), o[2], Math.min(o[3], to)];
          const holes = body.holes.map(clip).filter((o) => o[3] - o[1] > 0.02);
          const b = boxOf(own);
          const face: Face = { segs: own, holes, zones: zones.map((z) => ({ ...z, lo: Math.max(z.lo, b[1]), hi: Math.min(z.hi, to) })).filter((z) => z.hi > z.lo + 0.02), stops: [...body.open, ...stops] };
          const floor = k ? (floors.find((f) => f.z === from) ?? null) : (lowest ?? body.floor);
          const base = { body, use, floor, holes };
          // 보드 벽끼리 가운데에서 엇갈리면 한 벽이 끊긴다
          const gaps = [...torn, ...(use === 'board' ? face.zones.filter((z) => z.own === 'none' && z.at === 'mid').map((z) => ({ kind: 'Wall' as const, segs: segsOf([z.a, z.lo, z.b, z.lo, z.b, z.hi, z.a, z.hi]) })) : [])];
          if (use === 'block') {
            const beds = yield* bedsOf(face, block!);
            const start = yield* seek(beds ? (side) => {
              const { all: [, bottom, , top], from: end, pitch, rise, shift } = coursesIn(face, block!, side);
              // 시작하는 끝의 귀를 넘겨준 켜는 상대의 면에서 줄눈만큼 떨어진 데가 끝이다
              const corners = face.zones.filter((z) => z.at === (side ? 'right' : 'left') && typeof z.own === 'number');
              const list: Bed[] = [];
              for (let k = 0; bottom + k * rise < top - 5e-4; k++) {
                const y = bottom + k * rise;
                const lost = corners.find((z) => z.own !== k % 2 && z.lo < y + block!.h && z.hi > y);
                list.push({ segs: beds.beds[k % 2]!, y, shift: shift(k), ...(lost ? { lead: (side ? end - lost.a : lost.b - end) + block!.joint } : {}) });
              }
              return { beds: list, grid: { w: block!.w, h: block!.h, pitch, from: end, right: side } };
            } : null);
            const laid = beds && (yield* blocksOn(face, block!, start.right, start.off, beds));
            if (!laid) {
              failed.push(body.id);
              break;
            }
            // 만나는 자리까지: 그림의 원점은 놓은 것과 벽의 왼쪽 아래다
            out.push(shiftedPart({ ...base, breaks: yield* broken(body.segs, gaps, b), blocks: laid, segs: own, at: [0, 0], box: b, ...(start.moved ? { start } : {}) }));
            continue;
          }
          const ground = yield* boardFace(face);
          if (!ground) {
            failed.push(body.id);
            break;
          }
          if (!ground.length) continue;
          const whole = boxOf(ground);
          // 면마다 보드를 붙일 데: 천장까지만이면 천장보다 위를 뺀다
          const caps = set.ceil && site.tops ? Array.from({ length: board!.sides }, (_, side) => overCeiling(site.tops!, body, side, whole, set.rise ?? 0)) : undefined;
          const faces: Segs[] = [];
          for (let side = 0; side < board!.sides; side++) {
            const over = caps?.[side]?.segs;
            const own = over?.length ? yield* outlineOf([ground, over], (has) => has(0) && !has(1)) : ground;
            if (own) faces.push(own);
          }
          const twin = faces.length > 1 && JSON.stringify(faces[0]) === JSON.stringify(faces[1]);
          const start = yield* seek(faces.length === board!.sides ? (from) => {
            const list: Bed[] = [];
            const size = board!.lie ? { w: board!.h, h: board!.w } : { w: board!.w, h: board!.h };
            faces.forEach((segs, side) => {
              for (let ply = 0; segs.length && ply < board!.plies; ply++) for (const { y, shift } of rowsIn(boxOf(segs), board!, side + ply).rows) list.push({ segs, y, shift });
            });
            return { beds: list, grid: { ...size, pitch: size.w, from: from ? whole[2] : whole[0], right: from } };
          } : null);
          const frame = framesOn(ground, face, board!, start.right, start.off);
          const boards: NonNullable<CoursePart['boards']> = [];
          for (const [side, segs] of faces.entries())
            for (let ply = 0; ply < board!.plies; ply++) {
              yield;
              const laid = segs.length ? yield* boardsOn(segs, board!, frame.studs, side + ply, start.right, start.off, whole) : { w: board!.lie ? board!.h : board!.w, h: board!.lie ? board!.w : board!.h, pieces: [], loose: [] };
              if (laid) boards.push({ side, ply, cap: twin ? 0 : side, laid });
            }
          if (boards.length < board!.sides * board!.plies) {
            failed.push(body.id);
            break;
          }
          out.push(shiftedPart({ ...base, breaks: yield* broken(body.segs, gaps, whole), frame, boards, segs: ground, at: [0, 0], box: whole, ...(start.moved ? { start } : {}), ...(caps ? { caps: caps.map((c) => c && { lo: c.lo, hi: c.hi, bare: c.bare }) } : {}) }));
        }
      }
      for (const floor of new Map(out.map((p) => [p.floor?.key ?? '', p.floor])).values()) {
        const list: { id: ExpressId; segs: Segs; post?: string }[] = [];
        const z = (floor?.z ?? 0) + PLAN;
        for (const b of site.bodies) {
          yield;
          const segs = yield* planAt(solidsOf(b), z);
          if (segs.length) list.push({ id: b.id, segs });
        }
        const own = new Set(out.filter((p) => p.floor?.key === floor?.key).flatMap((p) => [...(posts.get(p.body.id) ?? [])]));
        for (const e of own) {
          if (e.box[2]! >= z || e.box[5]! <= z) continue;
          yield;
          const segs = yield* planAt([e], z);
          if (segs.length) list.push({ id: e.id, segs, post: e.layer });
        }
        plans.set(floor?.key ?? '', list);
      }
      return out;
    })(),
  );
  if (!made) return null;
  // 번호: 층마다 도면의 위에서 아래로, 왼쪽에서 오른쪽으로
  const spot = ({ body: { legs } }: Omit<CoursePart, 'no'>): P2 => ((a, b) => [(a.p[0] + b.p[0] + b.u[0] * b.long) / 2, (a.p[1] + b.p[1] + b.u[1] * b.long) / 2] as P2)(legs[0]!, legs.at(-1)!);
  const sorted = made.map((p) => ({ p, z: p.floor?.z ?? Infinity, at: spot(p) })).sort((a, b) => a.z - b.z || Math.round(b.at[1] * 2) - Math.round(a.at[1] * 2) || a.at[0] - b.at[0] || a.p.body.id - b.p.body.id);
  return { site, set, parts: sorted.map(({ p }, i) => ({ ...p, no: String(i + 1) })), uses, plans, blank, failed: [...new Set(failed)] };
}
/** 벽에서 끊긴 데들: 갈래마다 그림(box)에 든 덩어리. 폭이나 높이가 2 cm가 안 되는 것은 말하지 않는다 */
function* broken(wall: Segs, torn: readonly { kind: BreakKind; segs: Segs }[], [x0, y0, x1, y1]: Box): Paced<CoursePart['breaks']> {
  const out: CoursePart['breaks'] = [];
  const before: Segs = [];
  for (const { kind, segs } of torn) {
    const b = boxOf(segs);
    if (b[0] < x1 && b[2] > x0 && b[1] < y1 && b[3] > y0) {
      const got = yield* outlineOf([wall, segs, segsOf([x0, y0, x1, y0, x1, y1, x0, y1]), before], (has) => has(0) && has(1) && has(2) && !has(3));
      for (const { loops } of patchesOf(loopsIn(got ?? []))) {
        const box = boxOf(loops[0]!);
        if (box[2] - box[0] > NEAR && box[3] - box[1] > NEAR) out.push({ kind, box, segs: loops.flatMap((l) => segsOf(l)) });
      }
    }
    before.push(...segs);
  }
  return out.sort((a, b) => a.box[0] - b.box[0] || a.box[1] - b.box[1]);
}
/** 그림의 원점을 왼쪽 아래로 */
function shiftedPart(p: Omit<CoursePart, 'no'>): Omit<CoursePart, 'no'> {
  const all = boxOf([...p.box, ...(p.blocks?.pieces.flatMap((x) => x.box) ?? [])]);
  const [x, y] = [0 - all[0], 0 - all[1]];
  const go = (l: readonly number[]): number[] => l.map((v, i) => v + (i % 2 ? y : x));
  const piece = (q: Piece): Piece => ({ ...q, box: go(q.box) as Box, loops: q.loops.map(go) });
  return {
    ...p, at: [all[0], all[1]], segs: go(p.segs), box: go(all) as Box, holes: p.holes.map((o) => go(o) as Box), breaks: p.breaks.map((x) => ({ ...x, box: go(x.box) as Box, segs: go(x.segs) })),
    ...(p.blocks ? { blocks: { ...p.blocks, pieces: p.blocks.pieces.map(piece), lintels: p.blocks.lintels.map((l) => go(l) as Box) } } : {}),
    ...(p.caps ? { caps: p.caps.map((c) => c && { ...c, lo: c.lo + y, hi: c.hi + y }) } : {}),
    ...(p.frame ? { frame: { ...p.frame, studs: p.frame.studs.map((s) => ({ ...s, a: s.a + x, b: s.b + x, lo: s.lo + y, hi: s.hi + y })) } } : {}),
    ...(p.boards ? { boards: p.boards.map((b) => ({ ...b, laid: { ...b.laid, pieces: b.laid.pieces.map(piece), loose: b.laid.loose.map(([s, lo, hi]) => [s + x, lo + y, hi + y] as [number, number, number]) } })) } : {}),
  };
}

/** 온 장 하나의 크기마다 센 것 */
export interface Tally {
  whole: number;
  cut: number;
  /** 자른 장을 저마다 새 장에서 잘라 낼 때와, 나머지까지 쓸 때 드는 온 장 */
  fresh: number;
  reuse: number;
  /** 가장 좁은 조각의 폭(m) */
  least?: number;
  /** 넣은 값보다 좁은 조각의 수 */
  slim: number;
}
export function tallyOf(laid: readonly { w: number; h: number; pieces: readonly Piece[] }[], least = 0): Tally {
  const pieces = laid.flatMap((l) => l.pieces);
  const cut = pieces.filter((p) => !p.whole);
  const size = (p: Piece): { w: number; h: number } => ({ w: p.box[2] - p.box[0], h: p.box[3] - p.box[1] });
  const thin = cut.map(size).map((s) => Math.min(s.w, s.h));
  const [w, h] = [laid[0]?.w ?? 0, laid[0]?.h ?? 0];
  return { whole: pieces.length - cut.length, cut: cut.length, fresh: cut.length, reuse: cut.length ? packed(cut.map(size), w, h) : 0, ...(thin.length ? { least: low(thin) } : {}), slim: thin.filter((v) => v < least - 5e-4).length };
}
/** 놓은 것들(블록이거나 보드의 겹들) */
export const laidIn = ({ blocks, boards }: Pick<CoursePart, 'blocks' | 'boards'>): readonly { w: number; h: number; pieces: readonly Piece[] }[] => (blocks ? [blocks] : (boards ?? []).map((b) => b.laid));
/** 벽의 넓이(개구부를 뺀 것)와 가장 높은 데 */
export const sizesOf = ({ segs, box }: Pick<CoursePart, 'segs' | 'box'>): { long: number; tall: number; area: number } => ({ long: box[2] - box[0], tall: high(uprights(segs, (box[0] + box[2]) / 2).map((s) => s[1]).concat(box[3])) - box[1], area: areaOf(segs) });
export type CourseUnit = ModelIndexData['lengthUnit'];
