/**
 * 벽 나눔도(109차)에 쓸 벽들을 모아 앞에서 본 도형으로 펴고, 고른 대로 블록이나 스터드와 보드를 놓는다(순수 — DOM 없음). 놓는 셈은 coursegauge.ts, 넣은 값은 coursebook.ts, 그림과 표는 coursesheet.ts, 벽과 그 종류는 벽 종류표의 것이다(walljobs.ts).
 *
 * - 보는 쪽: 가로에 가까운 벽은 도면의 아래에서, 세로에 가까운 벽은 오른쪽에서 본 것이다. 그래서 그림의 왼쪽은 늘 도면의 왼쪽이거나 아래쪽이다. 조금 돌린 건물에서도 뒤집히지 않게 치수를 읽는 쪽(shelf.ts readable)을 쓰지 않는다
 * - 도형: 벽을 두께의 가운데에서 자른 것이다. 두 장으로 나뉘어 가운데가 빈 벽이면 가장 넓게 잘리는 데다. 굽거나 꺾인 벽은 두께의 가운데를 따라 토막마다 잘라 이어 편다. 기둥 · 보 · 바닥판 · 지붕판 · 기초와, 나누지 않는 벽이 지나는 자리를 뺀다. 보드 벽에서는 블록 벽의 자리도 뺀다
 * - 개구부: 뚫기 전의 형상에서 뚫은 것을 뺀 데다. 뚫기 전의 형상이 없으면(개구부를 따로 적지 않은 파일) 속에 난 구멍과, 밑에서 1.5 m 넘게 파인 데다
 * - 층: 벽이 위층의 바닥을 0.5 m 넘게 지나면 그 높이에서 나눠 층마다 놓는다
 * - 만나는 벽: 같은 것으로 나누는 곧은 벽끼리, 30°보다 크게 만나고 사이가 2 cm 안이면 맞물린다. 두께의 자리는 상대의 두께를 만나는 각으로 나눈 것이다. 귀에서는 turns.ts의 차례가 앞선 벽이 짝수 켜를, 가운데에 와서 닿는 벽과는 지나는 벽이 짝수 켜를 갖는다.
 *   보드 벽은 귀에서 앞선 벽이, 가운데에서는 지나는 벽이 이어지고 다른 벽이 그 면에서 멈춘다
 * - 결정(2026-12-27): 0.5 m · 2 cm · 30° · 1.5 m는 스스로 정했다. 두께는 켜를 가르지 않은 벽 전체의 것이다: 미장이 붙은 블록 벽의 귀는 미장의 면까지 잰다
 * - 일의 양: 벽마다 그 곁의 요소의 삼각형의 수, 굽은 벽이면 × 토막의 수. 놓는 셈은 장의 자리 수
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import { nameKey } from './areagroups';
import { blockOf, boardOf, type CourseSet, type CourseUse, guessed } from './coursebook';
import { type Blocks, blocksOn, boardFace, type Boards, boardsOn, type Face, type Frame, framesOn, packed, type Piece, uprights, type Zone } from './coursegauge';
import type { Counted, CutHost } from './cutjobs';
import { patchesOf } from './areagauge';
import { soup } from './ductgauge';
import { pacer } from './dxf';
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
  /** 닫히지 않아 어디가 속인지 몰라 빼지 못한 것의 수 */
  open: number;
  floors: readonly JoineryFloor[];
  turn: Turn;
  kinds: readonly WallKind[];
  /** 형상에서 두 면을 정하지 못한 벽(기운 벽 · 두께가 고르지 않은 벽), 세지 않은 겹친 파일 */
  odd: ExpressId[];
  mute: readonly string[];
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
  boards?: { side: number; ply: number; laid: Boards }[];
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
/** 두께의 가운데를 따라 놓인 토막들. 정하지 못하면 null */
function* legsOf(solids: readonly Float64Array[], n: readonly number[] | undefined): Paced<{ legs: Leg[]; thick: number } | null> {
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
    let best: { leg: Leg; area: number } | null = null;
    for (const f of [0.5, 0.25, 0.75, 0.1, 0.9]) {
      const leg = at(lo + (hi - lo) * f + 3e-6);
      const area = Math.abs(solids.reduce((s, P) => s + Math.abs(areaOf(sliced(P, null, leg))), 0));
      if (!best || area > best.area * 1.5) best = { leg, area };
      if (f === 0.5 && area > 0.5 * (to - from) * (hi - lo) && area > 0) break;
    }
    return best && best.area > 0 ? { legs: [best.leg], thick: hi - lo } : null;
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
  return legs.length ? { legs, thick: got.thick } : null;
}

function* bodyOf({ id, fact, shape, floor }: WallIn, kind: WallKind): Paced<CourseBody | null> {
  if (shape.why || !shape.solids.length) return null;
  const move = (l: readonly Float64Array[]): Float64Array[] => l.map((P) => P.map((v, i) => v + shape.at[i % 3]!));
  const net = move(shape.solids);
  const full = shape.whole ? move(shape.whole) : net;
  const way = yield* legsOf(full, shape.n);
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
  return { id, kind, floor, name, thick: way.thick, bent: way.legs.length > 1, legs: way.legs, segs, open, holes, P: net };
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
  return bodies && { bodies, stops, open, floors: survey.floors, turn, kinds: survey.kinds, odd, mute: found.mute };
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

/** 곧은 두 벽이 만나는 자리: a에서 본 b의 구간. 만나지 않으면 null */
function meeting(a: CourseBody, b: CourseBody): { a: number; b: number; at: Zone['at'] } | null {
  const [p, q] = [a.legs[0]!, b.legs[0]!];
  const sin = Math.abs(cross(p.u, q.u));
  if (sin < SKEW) return null;
  const cos = Math.abs(dot(p.u, q.u));
  // 두 가운데 선이 만나는 자리
  const s = cross([q.p[0] - p.p[0], q.p[1] - p.p[1]], q.u) / cross(p.u, q.u);
  const half = (b.thick / 2 + (a.thick / 2) * cos) / sin;
  const [x0, , x1] = boxOf(a.segs);
  const zone = { a: s - half, b: s + half };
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
    const pad = b.thick / 2 + NEAR;
    const l = b.legs.flatMap((x) => [x.p, [x.p[0] + x.u[0] * x.long, x.p[1] + x.u[1] * x.long]]).flat();
    return ((o) => [o[0] - pad, o[1] - pad, o[2] + pad, o[3] + pad] as Box)(boxOf(l));
  };
  const near = new Shelf<CourseBody>();
  for (const b of site.bodies) near.add(planOf(b), b);
  const right = !!set.right;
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
          zones.push({ ...mine, lo, hi, own: use === 'block' ? (first ? 0 : 1) : first ? 'all' : 'none' });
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
            const laid = yield* blocksOn(face, block!, right);
            if (!laid) {
              failed.push(body.id);
              break;
            }
            // 만나는 자리까지: 그림의 원점은 놓은 것과 벽의 왼쪽 아래다
            out.push(shiftedPart({ ...base, breaks: yield* broken(body.segs, gaps, b), blocks: laid, segs: own, at: [0, 0], box: b }));
            continue;
          }
          const ground = yield* boardFace(face);
          if (!ground) {
            failed.push(body.id);
            break;
          }
          if (!ground.length) continue;
          const frame = framesOn(ground, face, board!, right);
          const boards: NonNullable<CoursePart['boards']> = [];
          for (let side = 0; side < board!.sides; side++)
            for (let ply = 0; ply < board!.plies; ply++) {
              yield;
              const laid = yield* boardsOn(ground, board!, frame.studs, side + ply, right);
              if (laid) boards.push({ side, ply, laid });
            }
          if (boards.length < board!.sides * board!.plies) {
            failed.push(body.id);
            break;
          }
          out.push(shiftedPart({ ...base, breaks: yield* broken(body.segs, gaps, boxOf(ground)), frame, boards, segs: ground, at: [0, 0], box: boxOf(ground) }));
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
