/**
 * 비계의 물량과 자리(131차): 비계가 비켜 갈 것과 딛고 설 데를 모으고, 면마다의 두 줄과 높이와 기둥 · 띠장 · 발판 · 묶음의 수를 낸다(순수 — DOM 없음). 도형은 scafgauge.ts, 면을 바깥에서 보는 것은 scafront.ts, 넣은 값은 scafbook.ts, 표와 그림은 scafsheet.ts.
 *
 * - 딛고 서는 데는 둘이다: 땅과, 밑이 건물의 안인 평평한 지붕. 발코니 · 캐노피 · 처마 · 필로티 위의 판은 밑이 밖이라 서지 않는다. 그 판의 0.6 m와 1.2 m 밑을 벽과 문과 창이 두르고 있으면 밑이 안이다(층의 외곽선은 바닥에서 1.2 m 위를 잘라 높은 파라펫이 선 층에서는 재지 못한다)
 * - 땅에서 0.5 m까지의 판과 턱은 밟고 서고, 그보다 높은 것이 한 단보다 높이 솟은 것에 이어져 있거나 비계 자리에 걸리면 함께 비킨다. 한 단보다 낮은 판(테라스)은 땅처럼 딛고 선다. 꼭대기까지가 한 단이 안 되는 면에는 세우지 않는다
 * - 그 자리에서 한 단보다 높이 솟은 것들을 위에서 본 그림자가 비킬 둘레다. 그래서 발코니와 처마의 바깥으로 돌고, 낮은 지붕 위에 선 높은 벽은 그 지붕에서부터 선다. 땅에 묻힌 것은 땅 위로 나온 데만 본다
 * - 지붕의 턱이 좁거나 난간이 섰거나 발코니처럼 설 수 없는 판 위의 벽이면, 그 앞의 비계를 그 벽의 꼭대기까지 올린다((거리 + 폭)의 두 배 안일 때). 그것도 없으면 세울 데가 없는 면으로 적고 물량에 넣지 않는다
 * - 귀 사이가 한 칸인 짧은 면은 이웃한 두 면 가운데 낮은 쪽까지는 올린다: 발코니의 옆을 돌아가는 데에서 비계가 끊기지 않게
 * - 높이는 칸마다 낸다: 칸의 네 귀와 그 사이에서 가장 낮은 땅에서, 그 칸에서 가장 높이 솟은 데에 더 올라가는 높이를 더한 데까지. 단은 한 줄기에서 높이가 이어지게 가장 낮은 땅에서부터 센다: 땅이 높은 칸은 밑의 단이 빠진다
 * - 띠장은 단마다 안팎 두 줄(맨 밑의 것은 세지 않는다), 기둥의 길이는 단의 수 × 단의 높이, 발판은 맨 위 단부터 넣은 수마다 한 층이다. 이음쇠 · 난간대 · 가새 · 받침 · 계단은 세지 않는다
 * - 묶는 자리는 기둥과 띠장이 만나는 데에서 넣은 간격을 넘지 않게 고른다. 줄기의 두 끝에도 묶는다. 벽의 꼭대기보다 높은 단은 그 밑의 단으로 내린다. 창 · 문 · 유리벽에 걸린 것과 닿는 벽이 없는 것을 가려 말하고 옮기지는 않는다
 * - 사람이 오르내리는 데와, 비계가 버티는지 · 바람 · 규정은 보지 않는다
 * - 결정(2027-01-02): 벽을 찾으러 3 m까지 들어가 보는 것, 밑(바닥이 더 높으면 그 바닥)에서 1 m 높이에 3 m 안에 아무것도 없으면 트인 데로 보는 것, 기둥의 간격보다 작은 홀로 선 것은 세우지 않는 것은 스스로 정했다
 * - 일의 양: 요소의 수, 지붕의 높이마다 그 높이에 걸친 것들의 그림자, 칸마다 곁의 삼각형의 수
 */
import type { ExpressId } from '../contracts';
import { namedIn } from './checkbook';
import type { Counted, CutHost } from './cutjobs';
import { soup } from './ductgauge';
import { pacer } from './dxf';
import type { JoineryFloor } from './joinery';
import { areaOf, Cover, loopsIn, Mass, outlineOf, segsOf, type Segs, shadowIn } from './planarea';
import type { Paced } from './plancut';
import { filled, SCAF_MUST, type ScafRule, type ScafSet } from './scafbook';
import { Front, REACH } from './scafront';
import { cornerOf, EVEN, evened, frameAt, grown, hidden, loopsOf, on, type P2, ROUGH, type Run, runsIn, type Side, sidesOf, sliceOf, stretches, wallOf } from './scafgauge';
import { type Box, boxOf, Shelf } from './shelf';
import { type Top, topsIn } from './stairtops';
import { unfinished } from './mend';
import { patchesOf, regionSegs } from './areagauge';
import { bodyAt, shadowOf } from './areajobs';
import type { Surround, Thing } from './surround';
import type { ScafDays } from './scafdays';
import type { ScafRooms } from './scafrooms';

export interface ScafSite {
  around: Surround;
  floors: readonly JoineryFloor[];
  tops: readonly Top[];
  /** 대지의 형상의 높이들. 형상이 없으면 null */
  land: { at(p: Readonly<P2>): number | undefined; low: number; high: number } | null;
  /** 층의 높이의 기준에서 장면으로 */
  zero: number;
  mute: readonly string[];
  /** 형상을 끝까지 만들지 못해 구멍이 덜 뚫리거나 덜 잘린 요소들 */
  rough: ReadonlySet<ExpressId>;
}
/** 딛고 서는 데 하나 */
export interface ScafLevel {
  ground: boolean;
  /** 지붕의 높이(기운 것은 가장 낮은 데). 땅이면 가장 낮은 땅 */
  z: number;
  slope?: number;
  /** 비킬 둘레를 편 것과, 바깥 줄의 변들 */
  rings: P2[][];
  walls: Side[];
  sides: Side[];
  stubs: number[];
}
export interface ScafBay {
  /** 줄기의 잰 범위 */
  from: number;
  to: number;
  outer: number;
  inner: number;
  /** 딛는 데의 가장 낮은 데와 높은 데, 솟은 데, 올라갈 높이 */
  low: number;
  high: number;
  top: number;
  need: number;
  /** 단: k0에서 k1까지(줄기의 datum에서) */
  k0: number;
  k1: number;
  /** 밑의 비계가 대신 올라간 벽까지의 거리 */
  far?: number;
}
export type TieKind = 'wall' | 'pane' | 'none';
export interface ScafTie {
  frame: number;
  at: readonly [number, number, number];
  kind: TieKind;
  /** 닿은 데까지(안쪽 줄에서) */
  d?: number;
  by?: ExpressId;
}
/** 묶이지 않고 넣은 간격보다 크게 빈 데: 마지막 묶음(없으면 밑)에서 맨 위 단까지 · 위아래의 두 묶음 사이(밑에서 첫 묶음까지도) · 옆의 두 묶음 사이(면의 끝에서 첫 묶음까지도) */
export interface ScafBare {
  way: 'top' | 'rise' | 'side';
  /** 기둥의 차례. 옆으로 빈 것은 to까지다 */
  frame: number;
  to: number;
  low: number;
  high: number;
  long: number;
}
export interface ScafRun {
  run: Run;
  level: number;
  face: number;
  datum: number;
  bays: ScafBay[];
  frames: { inner: P2; outer: P2; k0: number; k1: number; at: number }[];
  ties: ScafTie[];
  bare: ScafBare[];
  /** 맨 위 단까지 묶이지 않고 남는 가장 큰 높이. 묶음을 세지 않았으면 없다 */
  left?: number;
  sum: ScafSum;
}
export interface ScafSum {
  outer: number;
  inner: number;
  /** 바깥 줄의 길이 × 높이 */
  area: number;
  posts: number;
  postLong: number;
  ledgers: number;
  ledgerLong: number;
  transoms: number;
  planks: number;
  plankArea: number;
  ties: number;
}
export const noSum = (): ScafSum => ({ outer: 0, inner: 0, area: 0, posts: 0, postLong: 0, ledgers: 0, ledgerLong: 0, transoms: 0, planks: 0, plankArea: 0, ties: 0 });
export const addSum = (to: ScafSum, f: ScafSum): ScafSum => ((Object.keys(f) as (keyof ScafSum)[]).forEach((k) => (to[k] += f[k])), to);
/** 비울 데: 문과, 밑이 트인 데 */
export interface ScafGap {
  face: number;
  run: number;
  kind: 'door' | 'open';
  id?: ExpressId;
  /** 면의 축의 범위가 놓인 안쪽 줄의 두 점과 폭 */
  ends: [P2, P2];
  wide: number;
  z: number;
  /** 그 앞에 선 기둥의 짝의 수 */
  frames: number;
}
/** 벽에서 멀어진 데: 층마다 */
export interface ScafAway {
  face: number;
  floor: JoineryFloor;
  long: number;
  /** 안쪽 줄에서 벽까지의 가장 먼 거리. 이 층의 어디에도 3 m 안에 벽이 없으면 없다 */
  far?: number;
  /** 가장 바깥으로 나온 것 */
  by?: ExpressId;
}
export interface ScafFace {
  no: number;
  level: number;
  sides: number[];
  runs: number[];
  /** 세우지 않을 면으로 적을 점과 그 높이 */
  at: P2;
  atZ: number;
  off: boolean;
  sum: ScafSum;
  /** 가장 낮은 딛는 데와 가장 높은 꼭대기 */
  low: number;
  top: number;
}
/** 비계가 닿지 않는 면: 두 줄을 놓을 사이가 없음 · 딛고 설 데가 없음 · 땅의 높이를 모름 */
export interface ScafLost {
  why: 'narrow' | 'footing' | 'ground';
  ends: [P2, P2];
  long: number;
  /** 꼭대기 */
  top: number;
  z: number;
  /** 맞은편까지의 거리 */
  room?: number;
}
export interface ScafsFound {
  site: ScafSite;
  set: ScafSet;
  /** 비어서 셈하지 못하게 하는 것들 */
  missing: ((typeof SCAF_MUST)[number] | 'ground')[];
  levels: ScafLevel[];
  runs: ScafRun[];
  faces: ScafFace[];
  gaps: ScafGap[];
  aways: ScafAway[];
  lost: ScafLost[];
  sum: ScafSum;
  /** 홀로 선 작은 것의 수, 없는 것으로 본 것의 수, 비계 자리에 걸치지만 비키지 않은 것(설비 · 갈래를 모르는 것)과 밑에 깔린 낮은 것 */
  lone: number;
  /** 한 단이 안 되어 세우지 않은 면의 길이 */
  short: number;
  skipped: number;
  across: ExpressId[];
  under: ExpressId[];
  /** 간격이 단이나 칸보다 좁아 그대로 맞추지 못했는지, 땅의 높이를 곁에서 가져온 칸의 수, 둘레를 셈하지 못했는지 */
  tight: boolean;
  guessed: number;
  broken: boolean;
  /** 형상을 끝까지 만들지 못한 것의 수 */
  rough: number;
  /** 고른 방의 안쪽 비계와, 날마다 서 있는 것(132차). 넣은 것이 있을 때만 */
  rooms?: ScafRooms;
  days?: ScafDays;
}

const HULL = /^Ifc(Wall|Slab|Roof|Column|Beam|Stair|Ramp|Railing|CurtainWall|Member|Plate|Door|Window|Covering|BuildingElementPart|ShadingDevice|Chimney)/;
const LAND = /^Ifc(Site|Geographic|Earthworks)/;
const SLIGHT = /^Ifc(Railing|ShadingDevice)/;
const LAID = /^Ifc(Slab|Roof|Pavement|Course)/;
/** 건물을 두르는 것 */
const ROUND = /^Ifc(Wall|CurtainWall|Plate|Member)/;
/** 판의 밑을 보는 높이들과, 벽 사이를 이어진 것으로 보는 틈의 반 */
const UNDER = [0.6, 1.2];
const SEAM = 0.03; // 늘리면 scafgauge.ts CRUMB도
/** 같은 높이의 지붕으로 묶는 차이, 그 위의 것으로 보는 높이 */
const LEVEL = 0.05;
const OVER = 0.1;
/** 밟고 서는 낮은 것의 높이 */
const STEP = 0.5;
/** 문을 찾는 곁의 거리와, 드나드는 데로 보는 가장 좁은 폭(m) */
const AIR = 1.5;
const PASS = 0.75;
/** 칸의 경계에 꼭 닿은 것은 그 칸의 것이 아니다 */
const TOUCH = 0.01;
/** 평평한 지붕으로 보는 물매 */
const FLAT = 0.05;

/** 모은다. 그만두었거나 처음 연 파일의 해석이 멈췄으면 null */
export async function scafSite(host: CutHost, stopped: () => boolean, counted: Counted): Promise<ScafSite | null> {
  const around = await counted.around(stopped);
  if (!around || stopped()) return null;
  const shelf = new Shelf<number[]>();
  const soil: number[][] = [];
  for (const t of around.things) {
    if (!LAND.test(t.cls)) continue;
    const { P, T } = soup(t.el);
    for (let k = 0; k + 2 < T.length; k += 3) {
      const p = [0, 1, 2].flatMap((j) => [P[T[k + j]!]!, P[T[k + j]! + 1]!, P[T[k + j]! + 2]!]);
      soil.push(p);
      shelf.add([Math.min(p[0]!, p[3]!, p[6]!), Math.min(p[1]!, p[4]!, p[7]!), Math.max(p[0]!, p[3]!, p[6]!), Math.max(p[1]!, p[4]!, p[7]!)], p);
    }
  }
  const at = ([x, y]: Readonly<P2>): number | undefined => {
    let best: number | undefined;
    shelf.some([x, y, x, y], (p) => {
      const [u, v, w] = [[3, 6], [6, 0], [0, 3]].map(([i, j]) => (p[i!]! - x) * (p[j! + 1]! - y) - (p[j!]! - x) * (p[i! + 1]! - y)) as [number, number, number];
      const s = u + v + w;
      if (Math.abs(s) > 1e-9 && ((u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0))) ((z) => (best === undefined || z > best) && (best = z))((p[2]! * u + p[5]! * v + p[8]! * w) / s);
      return false;
    });
    return best;
  };
  // 두께 있는 덩이의 밑면은 땅의 높이가 아니다: 삼각형의 귀마다 그 자리의 윗면을 본다
  let [low, high] = [Infinity, -Infinity];
  for (const p of soil) {
    const [cx, cy] = [(p[0]! + p[3]! + p[6]!) / 3, (p[1]! + p[4]! + p[7]!) / 3];
    for (const e of [0, 3, 6]) ((z) => z !== undefined && ([low, high] = [Math.min(low, z), Math.max(high, z)]))(at([p[e]! + (cx - p[e]!) * 0.01, p[e + 1]! + (cy - p[e + 1]!) * 0.01]));
  }
  const laid = around.things.filter((t) => LAID.test(t.cls) || (t.role === 'floor' && /^IfcCovering/.test(t.cls)));
  const tops = await pacer(() => !stopped())(topsIn(laid.map((t) => t.el), true));
  if (!tops) return null;
  return {
    around, floors: around.floorOf.all, tops, land: low < Infinity ? { at, low, high } : null, zero: 0 - (host.index.shift[2] ?? 0), mute: around.mute, rough: new Set([...unfinished(host.builder), ...(host.over?.rough ?? [])]),
  };
}

const swell = (b: Box, by: number): Box => [b[0] - by, b[1] - by, b[2] + by, b[3] + by];
const meet = (a: Box, b: Box): boolean => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
const boxIn = (t: Thing): Box => [t.box[0]!, t.box[1]!, t.box[3]!, t.box[4]!];
/** 높이 cut보다 위로 나온 데를 위에서 본 그림자 */
function aloft(around: Surround, t: Thing, cut: (x: number, y: number) => number): Segs {
  const P = around.soup(t);
  const out: number[] = [];
  for (let o = 0; o + 8 < P.length; o += 9) {
    const v = [0, 3, 6].map((e): [number, number, number] => [P[o + e]!, P[o + e + 1]!, P[o + e + 2]!]);
    const d = v.map((p) => p[2] - cut(p[0], p[1]));
    if (d.every((x) => x <= 0)) continue;
    const poly = v.flatMap((p, i): [number, number, number][] => {
      const j = (i + 1) % 3;
      const own = d[i]! > 0 ? [p] : [];
      if (d[i]! > 0 === d[j]! > 0) return own;
      const k = d[i]! / (d[i]! - d[j]!);
      return [...own, p.map((x, e) => x + (v[j]![e]! - x) * k) as [number, number, number]];
    });
    for (let i = 1; i + 1 < poly.length; i++) out.push(...poly[0]!, ...poly[i]!, ...poly[i + 1]!);
  }
  return shadowIn(out, Array.from({ length: out.length / 3 }, (_, i) => i * 3));
}

/** 높이 cut까지만 세웠을 때의 칸(132차): 밑이 그보다 높으면 단이 하나도 없다 */
const bayTo = (b: ScafBay, datum: number, lift: number, cut: number): ScafBay => {
  if (cut >= b.need - EVEN) return b;
  if (cut <= b.low + EVEN) return { ...b, need: b.low, k1: b.k0 };
  return { ...b, need: cut, k1: Math.min(b.k1, Math.max(b.k0 + 1, Math.ceil((cut - datum - EVEN) / lift))) };
};
export const baysTo = ({ set }: ScafsFound, r: ScafRun, cut = Infinity): ScafBay[] => r.bays.map((b) => bayTo(b, r.datum, set.lift!, cut));
/** 기둥마다의 맨 위 단. 곁의 칸이 아직 없으면 없다 */
export const framesTo = (r: ScafRun, bays: readonly ScafBay[]): { k0: number; k1: number }[] => r.frames.map((_, i) => {
  const own = [bays[i - 1] ?? (r.run.round ? bays.at(-1) : undefined), bays[i]].filter((x): x is ScafBay => !!x && x.k1 > x.k0);
  return own.length ? { k0: own.reduce((m, x) => Math.min(m, x.k0), Infinity), k1: own.reduce((m, x) => Math.max(m, x.k1), -Infinity) } : { k0: 0, k1: 0 };
});
/** 줄기 하나의 수. 귀의 네모는 두 줄기가 반씩. cut이 있으면 그 높이까지만 세웠을 때의 것이다(132차) */
export function sumAt(found: ScafsFound, r: ScafRun, cut = Infinity): ScafSum {
  const { set, levels, runs, faces } = found;
  const { run, level, datum, ties } = r;
  const [deep, lift] = [set.deep!, set.lift!];
  const { sides, stubs } = levels[level]!;
  const s = noSum();
  const every = set.plank;
  const bays = baysTo(found, r, cut);
  const layers = (x: ScafBay): number => (every ? Math.ceil((x.k1 - x.k0) / every) : 0);
  for (const x of bays) {
    const lifts = x.k1 - x.k0;
    if (!lifts) continue;
    s.outer += x.outer;
    s.inner += x.inner;
    s.area += x.outer * (x.need - x.low);
    s.ledgers += 2 * lifts;
    s.ledgerLong += (x.outer + x.inner) * lifts;
    s.planks += layers(x);
    s.plankArea += (layers(x) * (x.outer + x.inner) * deep) / 2;
  }
  for (const f of framesTo(r, bays)) if (f.k1 > f.k0) (s.posts += 2), (s.postLong += 2 * (f.k1 - f.k0) * lift), (s.transoms += f.k1 - f.k0);
  if (!run.round) for (const e of [0, 1] as const) {
    const p = run.parts.at(e ? -1 : 0)!;
    const x = bays.at(e ? -1 : 0)!;
    const lifts = x.k1 - x.k0;
    if (!p.ends[e] || !lifts) continue;
    const own = sides[p.side]!;
    const next = e ? own.after : own.before;
    const turn = e ? sides[next]!.turn : own.turn;
    // 이어지는 면이 없거나 세우지 않으면 귀의 네모도 없다
    const on2 = run.joins[e] >= 0 ? !faces[runs[run.joins[e]]!.face]!.off : stubs.includes(next);
    if (!on2) continue;
    const long = cornerOf(turn, deep);
    // 귀와 귀 사이가 아주 짧아 줄기가 없는 변들은 앞 줄기가 지난다
    let stub = 0;
    if (e) for (let i = next; stubs.includes(i) && i !== p.side; i = sides[i]!.after) stub += sides[i]!.l;
    s[turn > 0 ? 'outer' : 'inner'] += long;
    s.outer += stub;
    s.area += ((turn > 0 ? long : 0) + stub) * (x.need - x.low);
    s.ledgers += lifts;
    s.ledgerLong += (long + stub) * lifts;
    s.plankArea += (layers(x) * deep * long) / 2;
  }
  // 묶음은 그것이 놓인 단까지 세웠을 때
  const frames = cut === Infinity ? null : framesTo(r, bays);
  s.ties = frames ? ties.filter((t) => t.at[2] <= datum + frames[t.frame]!.k1 * lift + EVEN).length : ties.length;
  return s;
}

/** 넣은 값으로 셈한다. 그만두었으면 null */
export async function scafsOf(site: ScafSite, set: ScafSet, stopped: () => boolean, shift: ArrayLike<number>): Promise<ScafsFound | null> {
  return pacer(() => !stopped())(solved(site, set, shift));
}
function* solved(site: ScafSite, set: ScafSet, shift: ArrayLike<number>): Paced<ScafsFound> {
  const { around, land, zero } = site;
  const found: ScafsFound = { site, set, missing: [...SCAF_MUST.filter((k) => set[k] === undefined), ...(land || set.ground !== undefined ? [] : ['ground' as const])], levels: [], runs: [], faces: [], gaps: [], aways: [], lost: [], sum: noSum(), lone: 0, short: 0, skipped: 0, across: [], under: [], tight: false, guessed: 0, broken: false, rough: 0 };
  if (found.missing.length || !filled(set)) return found;
  const rule: ScafRule = set;
  const { gap, deep, bay, lift } = rule;
  const wide = gap + deep;
  const jog = Math.max(ROUGH, rule.jog ?? 0);
  const flat = set.ground === undefined ? undefined : set.ground + zero;
  const groundAt = (p: Readonly<P2>): number | undefined => land?.at(p) ?? flat;
  const lowest = Math.min(land?.low ?? Infinity, flat ?? Infinity);
  const highest = Math.max(land?.high ?? -Infinity, flat ?? -Infinity);

  const ignored = (t: Thing): boolean => !!set.skip && [t.id, t.of].some((id) => ((w) => namedIn(set.skip, [w.name, w.cls].join(' ')))(around.whom(id)));
  const solid = around.things.filter((t) => HULL.test(t.cls) || t.role === 'door' || t.role === 'window');
  const things = solid.filter((t) => !ignored(t));
  found.skipped = solid.length - things.length;
  const hull = new Set(things);
  const rough = new Set(things.filter((t) => site.rough.has(t.id)));
  found.rough = rough.size;
  const whole = new Map<Thing, Segs>();
  const shade = (t: Thing): Segs => whole.get(t) ?? whole.set(t, shadowOf(t.el)).get(t)!;

  // ───────── 비킬 둘레: 딛고 서는 데마다 ─────────
  interface Draft { level: ScafLevel; /** 딛고 설 수 있는 데. 없으면 어디나 */ stand: Mass | null; ok: Parameters<typeof runsIn>[1]; not: { side: number; from: number; to: number }[] }
  const drafts: Draft[] = [];
  const lone: P2[] = [];
  /** 기둥의 간격보다 작은 홀로 선 것에는 세우지 않는다 */
  const broad = (r: readonly P2[]): boolean => ((b) => Math.max(b[2] - b[0], b[3] - b[1]) >= bay)(boxOf(r.flat()));
  const draft = function* (of: Omit<ScafLevel, 'rings' | 'walls' | 'sides' | 'stubs'>, tall: Segs, stand: Segs | null, bare: Segs = []): Paced<void> {
    const near = stand && swell(boxOf(bare), wide);
    const rings = loopsOf(tall).filter((r) => {
      const b = boxOf(r.flat());
      if (near && !meet(b, near)) return false;
      if (broad(r)) return true;
      if (r.reduce((m, p, i) => ((q) => m + p[0] * q[1] - p[1] * q[0])(r[(i + 1) % r.length]!), 0) > 0 && !lone.some((c) => Math.hypot(c[0] - (b[0] + b[2]) / 2, c[1] - (b[1] + b[3]) / 2) < LEVEL)) lone.push([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]);
      return false;
    }).map((r) => evened(r, jog)).filter((r) => r.length > 2);
    if (!rings.length) return;
    const walls = sidesOf(rings, bay);
    const outline = yield* grown(walls, wide);
    if (!outline) return void (found.broken = true);
    const sides = sidesOf(loopsOf(outline).map((r) => evened(r, 5e-3)), bay);
    const mass = stand && new Mass(stand);
    const { ok, not, stubs } = yield* stretches(sides, deep, mass ? function* (s, [a, b]): Paced<[number, number][]> {
      const quad = segsOf([...on(s.a, s.u, a), ...on(s.a, s.u, b), ...on(on(s.a, s.u, b), s.n, 0 - deep), ...on(on(s.a, s.u, a), s.n, 0 - deep)]);
      const left = yield* outlineOf([quad, mass], (has) => has(0) && !has(1));
      // 셈하지 못했으면 설 수 없는 것으로
      if (!left) return [[a, b]];
      return loopsOf(left).flatMap((p): [number, number][] => {
        const [x, y] = [p.map((q) => (q[0] - s.a[0]) * s.u[0] + (q[1] - s.a[1]) * s.u[1]), p.map((q) => (q[0] - s.a[0]) * s.n[0] + (q[1] - s.a[1]) * s.n[1])];
        return Math.max(...y) - Math.min(...y) > 5e-3 ? [[Math.min(...x), Math.max(...x)]] : [];
      }).sort((p, q) => p[0] - q[0]);
    } : undefined);
    drafts.push({ level: { ...of, rings, walls, sides, stubs }, stand: mass, ok, not });
    // 좁은 홈과 두 동의 사이. 비계의 폭보다 짧은 것은 그 앞을 지나는 비계의 것이다
    for (const h of hidden(walls, wide, outline)) if (h.to - h.from > wide) ((s) => buried.push({ level: drafts.length - 1, side: s, from: h.from, to: h.to }))(walls[h.side]!);
  };
  const buried: { level: number; side: Side; from: number; to: number }[] = [];

  // 높은 데부터 내려오며 그 위의 것들의 그림자를 쌓는다
  let sky: { z: number; segs: Segs } = { z: Infinity, segs: [] };
  const above = function* (z: number): Paced<Segs | null> {
    if (z >= sky.z - 1e-9) return sky.segs;
    const all = [...sky.segs];
    for (const t of things) if (t.box[5]! > z + 1e-6 && t.box[2]! < sky.z) for (const v of t.box[2]! >= z ? shade(t) : aloft(around, t, () => z)) all.push(v);
    yield;
    const segs = all.length ? yield* outlineOf([all], (has) => has(0)) : [];
    if (!segs) return null;
    sky = { z, segs };
    return segs;
  };
  const open = site.tops.filter((t) => t.z > lowest + STEP && Math.abs(areaOf(t.bare)) > deep * deep).sort((a, b) => b.z - a.z);
  const even = open.filter((t) => (t.grade?.slope ?? 0) <= FLAT);
  const groups: Top[][] = [];
  for (const t of even) groups.at(-1) && groups.at(-1)![0]!.z - t.z < LEVEL ? groups.at(-1)!.push(t) : groups.push([t]);
  /** 밑이 건물의 안인 데: 그 판의 바로 밑을 벽이 두르고 있다 */
  const housed = function* (bare: Segs, z: number): Paced<Segs | null> {
    const rings: Segs = [];
    for (const under of UNDER) {
      const cut = things.filter((t) => t.box[2]! < z - under && t.box[5]! > z - under && (t.role === 'door' || t.role === 'window' || ROUND.test(t.cls)));
      const one = yield* outlineOf([cut.flatMap((t) => (/^IfcWall/.test(t.cls) ? [...shade(t)] : bodyAt(t.el, z - under).regions.flatMap((r) => regionSegs(r))))], (has) => has(0));
      // 벽은 그 그림자로 본다: 그 높이에 창이 있으면 자른 자리는 유리뿐이라, 지붕의 끝이 창이 들어간 만큼 밖이 된다. 벽과 벽의 실틈은 잇는다
      const joined = one && (yield* grown(sidesOf(loopsOf(one), bay), SEAM));
      if (!joined) return null;
      for (const r of loopsOf(joined)) if (r.reduce((m, p, i) => ((q) => m + p[0] * q[1] - p[1] * q[0])(r[(i + 1) % r.length]!), 0) > 0) segsOf(r.flat(), rings);
    }
    return rings.length ? yield* outlineOf([bare, new Mass(rings)], (has) => has(0) && has(1)) : [];
  };
  /** 땅에서 한 단보다 낮은 판 */
  const deckLow = (bare: Segs, z: number): boolean => Array.from({ length: bare.length / 4 }, (_, i) => groundAt([bare[i * 4]!, bare[i * 4 + 1]!]) ?? -Infinity).every((g) => z - g <= lift);
  for (const g of groups) {
    const z = g.reduce((m, t) => Math.min(m, t.z), Infinity);
    const box = swell(g.map((t) => t.box).reduce<Box>((m, b) => [Math.min(m[0], b[0]), Math.min(m[1], b[1]), Math.max(m[2], b[2]), Math.max(m[3], b[3])], [Infinity, Infinity, -Infinity, -Infinity]), wide);
    if (!things.some((t) => t.box[5]! > z + lift && meet(boxIn(t), box))) continue;
    const tall = yield* above(z + lift);
    const over = tall && (yield* above(z + OVER));
    if (!tall || !over) {
      found.broken = true;
      continue;
    }
    const bare = yield* outlineOf([g.flatMap((t) => t.bare), new Mass(over)], (has) => has(0) && !has(1));
    // 위가 트인 데가 없으면 방의 바닥이다
    if (bare && !(areaOf(bare) > gap * gap + LEVEL)) continue;
    const stand = bare && (deckLow(bare, z) ? bare : yield* housed(bare, z));
    if (!stand) found.broken = true;
    yield* draft({ ground: false, z }, tall, stand ?? [], bare ?? []);
  }
  // 기운 지붕: 그 면에서 잰다. 설 수 있는지는 사람이 본다
  for (const t of open.filter((x) => (x.grade?.slope ?? 0) > FLAT)) {
    const near = things.filter((x) => x.box[5]! > t.z && meet(boxIn(x), swell(t.box, wide)) && !t.ids.has(x.id));
    const at = (by: number) => (x: number, y: number): number => t.at([x, y]) + by;
    const over = yield* outlineOf([near.flatMap((x) => aloft(around, x, at(OVER)))], (has) => has(0));
    const tall = yield* outlineOf([near.flatMap((x) => aloft(around, x, at(lift)))], (has) => has(0));
    if (!over || !tall) {
      found.broken = true;
      continue;
    }
    if (!tall.length) continue;
    const bare = yield* outlineOf([t.bare, new Mass(over)], (has) => has(0) && !has(1));
    if (bare && !(areaOf(bare) > gap * gap + LEVEL)) continue;
    const stand = bare && (yield* housed(bare, t.z));
    if (!stand) found.broken = true;
    yield* draft({ ground: false, z: t.z, slope: t.grade!.slope }, tall, stand ?? [], bare ?? []);
  }
  const roofAt = (l: ScafLevel, p: Readonly<P2>): number => (l.slope ? (site.tops.find((t) => t.z === l.z && t.grade?.slope === l.slope)?.at(p) ?? l.z) : l.z);
  {
    const cut = (by: number) => (x: number, y: number): number => (groundAt([x, y]) ?? lowest) + by;
    const over = function* (by: number): Paced<Segs | null> {
      const all: Segs = [];
      for (const t of things) {
        if (t.box[5]! <= lowest + by) continue;
        yield;
        for (const v of t.box[2]! >= highest + by ? shade(t) : aloft(around, t, cut(by))) all.push(v);
      }
      return all.length ? yield* outlineOf([all], (has) => has(0)) : [];
    };
    const [low, tall] = [yield* over(STEP), yield* over(lift)];
    if (!low || !tall) found.broken = true;
    else {
      // 높이 솟은 것에 이어진 낮은 것까지가 한 덩이다
      const lumps = patchesOf(loopsIn(low)).map((p) => ({ segs: regionSegs(p.loops), cover: new Cover(regionSegs(p.loops)) }));
      const spots = loopsOf(tall).map((r) => ((w) => on(on(w.a, w.u, w.l / 2), w.n, 0 - 2e-3))(sidesOf([r], bay)[0]!));
      const mine = new Set(lumps.flatMap((l, i) => (spots.some((p) => l.cover.has(...p)) ? [i] : [])));
      for (let more = true; more && mine.size; ) {
        more = false;
        const segs = [...mine].flatMap((i) => lumps[i]!.segs);
        const around0 = yield* grown(sidesOf(loopsOf(segs).filter(broad).map((r) => evened(r, jog)), bay), wide);
        if (!around0) break;
        for (const [i, l] of lumps.entries()) {
          if (mine.has(i) || !meet(boxOf(l.segs), boxOf(around0))) continue;
          const both = yield* outlineOf([l.segs, around0], (has) => has(0) && has(1));
          if (both && areaOf(both) > 1e-3) mine.add(i), (more = true);
        }
      }
      yield* draft({ ground: true, z: lowest }, [...mine].flatMap((i) => lumps[i]!.segs), null);
    }
  }
  // 높은 데부터
  const order = drafts.map((_, i) => i).sort((a, b) => Number(drafts[a]!.level.ground) - Number(drafts[b]!.level.ground) || drafts[b]!.level.z - drafts[a]!.level.z);
  const rank = new Map(order.map((d, i) => [d, i]));

  // ───────── 높이 ─────────
  const fronts = new Map<string, Front>();
  const front = (d: number, side: number): Front => ((key) => fronts.get(key) ?? fronts.set(key, new Front(drafts[d]!.level.sides[side]!, wide, around, hull, drafts[d]!.level.z + OVER, rough)).get(key)!)(`${d} ${side}`);
  /** 밑의 비계가 대신 올라갈 벽들: 제 면의 축의 범위와, 그 벽의 면(d · side)과 축의 차이와 거기까지의 거리 */
  const raised = new Map<string, { from: number; to: number; d: number; side: number; shift: number; far: number }[]>();
  /** 면의 범위에서 가장 높이 솟은 데와, 그것이 대신 맡은 벽이면 거기까지의 거리 */
  const topOf = (d: number, side: number, from: number, to: number): { top: number; far: number } => (raised.get(`${d} ${side}`) ?? []).reduce((m, r) => {
    const [a, b] = [Math.max(from, r.from), Math.min(to, r.to)];
    if (b - a <= TOUCH) return m;
    const top = front(r.d, r.side).top(a + r.shift, b + r.shift, wide);
    return top > m.top + 1e-6 ? { top, far: r.far } : m;
  }, { top: front(d, side).top(from, to, wide), far: 0 });
  for (const d of order) {
    const { level, not } = drafts[d]!;
    for (const { side, ...all } of not) {
      yield;
      const s = level.sides[side]!;
      // 벽의 끝보다 나간 귀의 몫은 넘기지 않는다
      const [w0, w1] = wallOf(level.sides, side, wide);
      const n = { side, from: Math.max(all.from, w0), to: Math.min(all.to, w1) };
      if (n.to - n.from <= TOUCH) continue;
      const top = front(d, n.side).top(n.from, n.to, wide);
      if (!(top > level.z + OVER)) continue;
      const p = on(s.a, s.u, n.from);
      /** 앞에 정말 선 낮은 데의 비계들: 가까운 것부터 제 앞의 몫을 맡는다 */
      const fore = order.slice(rank.get(d)! + 1).flatMap((e) => drafts[e]!.level.sides.flatMap((x, side) => {
        if (x.u[0] * s.u[0] + x.u[1] * s.u[1] < 0.95) return [];
        const far = (x.a[0] - p[0]) * s.n[0] + (x.a[1] - p[1]) * s.n[1];
        if (far < 0 - jog - LEVEL || far > 2 * wide) return [];
        // 이 면의 축에서 저 면이 놓인 범위
        const shift = (x.a[0] - s.a[0]) * s.u[0] + (x.a[1] - s.a[1]) * s.u[1];
        return drafts[e]!.ok.flatMap((k) => (k.side !== side ? [] : ((from, to) => (to > n.from + 1e-3 && from < n.to - 1e-3 ? [{ e, side, from, to, far, shift }] : []))(shift + (k.ends[0] ? Math.min(0, k.from) : k.from), shift + (k.ends[1] ? Math.max(x.l, k.to) : k.to))));
      })).sort((x, y) => x.far - y.far || rank.get(x.e)! - rank.get(y.e)!);
      let rest: [number, number][] = [[n.from, n.to]];
      const met = new Set<number>();
      for (const x of fore) {
        const mine = rest.flatMap(([a, b]): [number, number][] => ((c: [number, number]): [number, number][] => (c[1] - c[0] > 1e-3 ? [c] : []))([Math.max(a, x.from), Math.min(b, x.to)]));
        if (!mine.length) continue;
        for (const c of mine) for (const v of c) met.add(v);
        rest = rest.flatMap(([a, b]): [number, number][] => ([[a, Math.min(b, x.from)], [Math.max(a, x.to), b]] as [number, number][]).filter(([c, e]) => e - c > 1e-3));
        const key = `${x.e} ${x.side}`;
        const list = raised.get(key) ?? raised.set(key, []).get(key)!;
        for (const [a, b] of mine) list.push({ from: a - x.shift, to: b - x.shift, d, side: n.side, shift: x.shift, far: Math.max(0, x.far) });
      }
      // 끝의 자투리와, 앞에 선 비계가 꺾여 나가는 귀의 곁은 직각으로 선 면의 비계가 지난다
      for (const [c, e] of rest) if (e - c > wide) for (const [a, b] of [[met.has(c) ? c + wide : c, met.has(e) ? e - wide : e] as const]) if (b - a > (met.has(c) || met.has(e) ? deep / 2 : LEVEL)) found.lost.push({ why: 'footing', ends: [on(on(s.a, s.u, a), s.n, 0 - wide), on(on(s.a, s.u, b), s.n, 0 - wide)], long: b - a, top, z: level.z });
    }
  }
  for (const { level, side: s, from, to } of buried) {
    yield;
    const { ground, z, walls } = drafts[level]!.level;
    const [p, q] = [on(s.a, s.u, from), on(s.a, s.u, to)];
    const mid: P2 = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    const top = new Front(s, 0, around, hull, z + OVER).top(from, to, wide);
    const room = walls.reduce((m, x) => {
      const k = x.n[0] * s.n[0] + x.n[1] * s.n[1];
      const far = Math.abs(k) < 1e-6 ? -1 : ((x.a[0] - mid[0]) * x.n[0] + (x.a[1] - mid[1]) * x.n[1]) / k;
      const on0 = on(mid, s.n, far);
      const at = (on0[0] - x.a[0]) * x.u[0] + (on0[1] - x.a[1]) * x.u[1];
      return x !== s && far > 1e-6 && at >= 0 && at <= x.l ? Math.min(m, far) : m;
    }, Infinity);
    // 땅까지 내려가는 틈을 지붕에서도 보았으면 땅의 것만
    const again = found.lost.findIndex((x) => x.why === 'narrow' && x.ends.every((e, i) => ((v) => Math.hypot(e[0] - v[0], e[1] - v[1]) < LEVEL)([p, q][i]!)));
    if (again >= 0 && ground) found.lost.splice(again, 1);
    else if (again >= 0) continue;
    if (ground || top > z + lift) found.lost.push({ why: 'narrow', ends: [p, q], long: to - from, top, z, ...(room < Infinity ? { room } : {}) });
  }

  // 낮은 데에서도 좁은 사이로 적힌 면은 한 번만
  const narrow = found.lost.filter((x) => x.why === 'narrow');
  found.lost = found.lost.filter((x) => x.why !== 'footing' || !narrow.some(({ ends: [a, b] }) => ((l) => x.ends.every((p) => ((s, t) => s > -0.1 && s < l + 0.1 && Math.abs(t) < 0.1)(((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l, ((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / l)))(Math.hypot(b[0] - a[0], b[1] - a[1]) || 1)));

  // ───────── 칸과 단 ─────────
  const offs = (set.off ?? []).map(([x, y, z]): [number, number, number] => [x - shift[0]!, y - shift[1]!, z - shift[2]!]);
  for (const d of [...order].reverse()) {
    const { level, ok } = drafts[d]!;
    const at = found.levels.push(level) - 1;
    const { sides } = level;
    const runs = runsIn(sides, ok, bay);
    // 면: 귀에서 귀까지. 번호는 남쪽(아래)을 보는 면부터 고리를 따라
    const faceOf = new Int32Array(sides.length).fill(-1);
    const rings = [...new Set(sides.map((s) => s.ring))].map((r) => ({ r, own: sides.flatMap((s, i) => (s.ring === r ? [i] : [])) })).sort((p, q) => Number(sides[p.own[0]!]!.hole) - Number(sides[q.own[0]!]!.hole) || q.own.reduce((m, i) => m + sides[i]!.l, 0) - p.own.reduce((m, i) => m + sides[i]!.l, 0));
    for (const { own } of rings) {
      const heads = own.filter((i) => !sides[i]!.soft && !level.stubs.includes(i));
      const south = heads.length ? heads.reduce((m, i) => ((v) => (v(i) > v(m) + 1e-6 ? i : m))((k: number) => 0 - sides[k]!.n[1] + sides[k]!.l * 1e-3)) : own[0]!;
      for (let k = 0, i = south; k < own.length; k++, i = sides[i]!.after) {
        if (k === 0 || (!sides[i]!.soft && !level.stubs.includes(i))) {
          const s = sides[i]!;
          const mid = on(on(s.a, s.u, s.l / 2), s.n, 0 - wide);
          const atZ = level.ground ? (groundAt(mid) ?? level.z) : level.z;
          const off = offs.some((o) => Math.abs(o[2] - atZ) < 1 && ((v) => v[0] >= 0 - wide && v[0] <= s.l + wide && Math.abs(v[1] + wide) < 0.3 + jog)([(o[0] - s.a[0]) * s.u[0] + (o[1] - s.a[1]) * s.u[1], (o[0] - s.a[0]) * s.n[0] + (o[1] - s.a[1]) * s.n[1]]));
          found.faces.push({ no: found.faces.length + 1, level: at, sides: [], runs: [], at: mid, atZ, off, sum: noSum(), low: Infinity, top: -Infinity });
        }
        found.faces.at(-1)!.sides.push(i);
        faceOf[i] = found.faces.length - 1;
      }
    }
    const made: (ScafRun | null)[] = [];
    const pending: { r: Run; own: ScafBay[]; based: boolean[] }[] = [];
    for (const r of runs) {
      yield;
      const own: ScafBay[] = [];
      const lows: (number | undefined)[] = [];
      for (let b = 0; b < r.bays; b++) {
        const [from, to] = [(r.long * b) / r.bays, (r.long * (b + 1)) / r.bays];
        const slices = sliceOf(r, from, to);
        let [top, far] = [-Infinity, 0];
        for (const x of slices) {
          const got = topOf(d, x.side, x.from, x.to);
          if (got.top > top) [top, far] = [got.top, got.far];
        }
        const spots = [0, 0.25, 0.5, 0.75, 1].flatMap((k) => ((f) => [f.inner, f.outer])(frameAt(sides, r, from + (to - from) * k, deep)));
        const zs = spots.flatMap((p) => ((z) => (z === undefined ? [] : [z]))(level.ground ? groundAt(p) : roofAt(level, p)));
        lows.push(zs.length ? Math.min(...zs) : undefined);
        // 발밑보다 낮은 것(땅속의 지하 벽)은 앞에 선 것이 아니다
        if (top <= (lows[b] ?? level.z) + OVER) top = -Infinity;
        own.push({ from, to, outer: slices.reduce((s, x) => s + x.outer, 0), inner: slices.reduce((s, x) => s + x.inner, 0), low: lows[b] ?? 0, high: zs.length ? Math.max(...zs) : 0, top, need: 0, k0: 0, k1: 0, ...(far > 1e-3 ? { far } : {}) });
      }
      // 홈의 입구처럼 앞에 아무것도 없는 칸은 곁의 높이로, 땅의 형상이 없는 칸은 곁의 땅으로
      const near = (b: number, has: (i: number) => boolean): number => own.map((_, i) => i).filter(has).reduce((m, i) => (m < 0 || Math.abs(i - b) < Math.abs(m - b) ? i : m), -1);
      const [tall, based] = [own.map((x) => x.top > -Infinity), lows.map((v) => v !== undefined)];
      own.forEach((x, b) => {
        if (!tall[b]) ((i) => (x.top = i < 0 ? Math.max(...things.filter((t) => meet(boxIn(t), swell(boxOf([...frameAt(sides, r, x.from, deep).inner, ...frameAt(sides, r, x.to, deep).inner]), wide))).map((t) => t.box[5]!), level.z) : Math.max(own[i]!.top, ...[own[2 * b - i]].flatMap((y) => (y && tall[2 * b - i] ? [y.top] : [])))))(near(b, (i) => tall[i]!));
        if (!based[b]) ((i) => i >= 0 && (found.guessed++, (x.low = own[i]!.low), (x.high = own[i]!.high)))(near(b, (i) => based[i]!));
      });
      pending.push({ r, own, based });
    }
    const ends = pending.map(({ own }) => [own[0]!.top, own.at(-1)!.top] as const);
    for (const { r, own, based } of pending) {
      const [prev, next] = r.joins;
      if (r.bays === 1 && prev >= 0 && next >= 0) own[0]!.top = Math.max(own[0]!.top, Math.min(ends[prev]![1], ends[next]![0]));
      const face = faceOf[r.parts[0]!.side]!;
      // 한 단이 안 되는 면에는 세우지 않는다
      if (based.some(Boolean) && own.every((x) => x.top - x.low <= lift)) {
        made.push(null);
        found.short += r.long;
        continue;
      }
      if (!based.some(Boolean)) {
        made.push(null);
        const [p, q] = [frameAt(sides, r, 0, deep).inner, frameAt(sides, r, r.long, deep).inner];
        found.lost.push({ why: 'ground', ends: [p, q], long: r.long, top: own.reduce((m, x) => Math.max(m, x.top), -Infinity), z: level.z });
        continue;
      }
      const datum = own.reduce((m, x) => Math.min(m, x.low), Infinity);
      for (const x of own) {
        x.need = x.top + rule.above;
        x.k0 = Math.floor((x.low - datum + EVEN) / lift);
        x.k1 = Math.max(x.k0 + 1, Math.ceil((x.need - datum - EVEN) / lift));
      }
      const count = r.bays + (r.round ? 0 : 1);
      const frames = Array.from({ length: count }, (_, i) => {
        const v = (r.long * i) / r.bays;
        const sidesBy = [own[i - 1] ?? (r.round ? own.at(-1) : undefined), own[i]].filter((x) => !!x);
        return { ...((f) => ({ inner: f.inner, outer: f.outer }))(frameAt(sides, r, v, deep)), at: v, k0: Math.min(...sidesBy.map((x) => x.k0)), k1: Math.max(...sidesBy.map((x) => x.k1)) };
      });
      made.push({ run: r, level: at, face, datum, bays: own, frames, ties: [], bare: [], sum: noSum() });
    }
    // 줄기의 차례를 온 것의 차례로
    const seat = new Map<number, number>();
    made.forEach((m, i) => m && seat.set(i, found.runs.push(m) - 1));
    made.forEach((m) => m && (m.run.joins = m.run.joins.map((j) => seat.get(j) ?? -1) as [number, number]));
    for (const m of made) if (m) found.faces[m.face]!.runs.push(found.runs.indexOf(m));
    yield* about(at, d);
  }
  found.faces = found.faces.filter((f) => f.runs.length);
  const renumber = new Map(found.faces.map((f, i) => [f.no - 1, i]));
  for (const r of found.runs) r.face = renumber.get(r.face)!;
  for (const l of [found.gaps, found.aways]) for (const g of l) g.face = renumber.get(g.face)!;
  found.faces.forEach((f, i) => (f.no = i + 1));
  for (const r of found.runs) {
    if (found.faces[r.face]!.off) continue;
    r.sum = sumAt(found, r);
  }
  for (const f of found.faces) {
    for (const i of f.runs) {
      const r = found.runs[i]!;
      addSum(f.sum, r.sum);
      for (const b of r.bays) (f.low = Math.min(f.low, b.low)), (f.top = Math.max(f.top, b.top));
    }
    addSum(found.sum, f.sum);
  }
  found.lone = lone.length;
  for (const k of ['across', 'under'] as const) found[k] = [...new Set(found[k])];
  return found;

  /** 줄기마다의 묶음, 비울 데, 벽에서 멀어진 데, 걸치는 것 */
  function* about(at: number, d: number): Paced<void> {
    const { sides } = found.levels[at]!;
    /** 면의 축의 자리를 벽이 있는 범위로: 귀의 기둥은 벽의 끝보다 나가 있다 */
    const inWall = (side: number, k: number): number => (([a, b]) => Math.min(b - 0.02, Math.max(a + 0.02, k)))(wallOf(sides, side, wide));
    const others = around.things.filter((t) => !LAND.test(t.cls) && !/^Ifc(Footing|Pile)/.test(t.cls) && !ignored(t));
    for (const [index, r] of found.runs.entries()) {
      if (r.level !== at) continue;
      yield;
      const { run, bays, frames, datum, face } = r;
      const size = run.long / run.bays;
      if (set.tieX !== undefined && set.tieY !== undefined) {
        const [q, p] = [Math.floor((set.tieX + EVEN) / size), Math.floor((set.tieY + EVEN) / lift)];
        if (!q || !p) found.tight = true;
        const [step, rise] = [Math.max(1, q), Math.max(1, p)];
        const cols = frames.flatMap((_, i) => (i % step === 0 || (!run.round && i === frames.length - 1) ? [i] : []));
        const laid = cols.map((i) => {
          const f = frames[i]!;
          const top = Math.min(...[bays[i - 1] ?? (run.round ? bays.at(-1) : undefined), bays[i]].flatMap((x) => (x ? [x.top] : [])));
          const spot = frameAt(sides, run, f.at, deep);
          // 벽의 꼭대기보다 높은 단은 그 밑의 단으로. 낮은 비계도 한 번은 묶는다
          const tie = (k: number, up = 0): { k: number } & ScafTie => {
            const z = datum + k * lift + up;
            const hit = front(d, spot.side).hit(inWall(spot.side, spot.s), z);
            const whole = hit ? around.whom(around.wholeOf(hit.thing.id)).cls : '';
            // 난간과 차양에는 묶지 못한다
            const near = hit && hit.t >= 0 - jog - LEVEL && !SLIGHT.test(hit.thing.cls) && !SLIGHT.test(whole);
            const pane = hit && (hit.thing.role === 'window' || hit.thing.role === 'door' || /^Ifc(CurtainWall|Plate)/.test(hit.thing.cls) || (/^IfcMember/.test(hit.thing.cls) && /^IfcCurtainWall/.test(whole)));
            return { k, frame: i, at: [...f.inner, z], kind: !near ? 'none' : pane ? 'pane' : 'wall', ...(hit ? { d: gap - hit.t, by: hit.thing.of } : {}) };
          };
          const solid = (k: number): boolean => tie(k).kind === 'wall' && tie(k, LEVEL).kind === 'wall';
          let most = Math.max(f.k0 + 1, Math.min(f.k1, Math.floor((top - LEVEL - datum) / lift)));
          // 벽의 높이가 바뀌는 자리에 꼭 선 기둥은 높은 쪽에 묶는다
          for (let k = f.k1; k > most; k--) if (solid(k)) most = k;
          const ties = [...new Set(Array.from({ length: Math.max(1, Math.floor((f.k1 - f.k0) / rise)) }, (_, k) => Math.min(most, f.k0 + (k + 1) * rise)))].map((k) => tie(k));
          // 맨 위의 묶음이 창에 걸렸거나 벽이 없으면, 밑의 묶음과 맨 위 단까지 둘 다 넣은 간격을 지키는 가장 높은 벽으로 옮긴다. 없으면 그대로 두고 말한다
          const from = ties.reduce((m, x) => (x.kind === 'wall' ? x.k : m), f.k0);
          if (ties.at(-1)!.kind !== 'wall') for (let k = Math.min(f.k1, from + rise); k > from && f.k1 - k <= rise; k--) if (solid(k)) {
            ties[ties.length - 1] = tie(k);
            break;
          }
          for (const { k: _, ...x } of ties) r.ties.push(x);
          // 위아래로 빈 데
          const [foot, high] = [Math.max(datum + f.k0 * lift, Math.min(...[bays[i - 1] ?? (run.round ? bays.at(-1) : undefined), bays[i]].flatMap((x) => (x ? [x.low] : [])))), datum + f.k1 * lift];
          const marks = [foot, ...ties.flatMap((x) => (x.kind === 'wall' ? [x.at[2]] : [])), high];
          r.left = Math.max(r.left ?? 0, high - marks.at(-2)!);
          marks.slice(1).forEach((z, n) => ((long) => long > Math.max(set.tieY!, lift) + EVEN && r.bare.push({ way: n === marks.length - 2 ? 'top' : 'rise', frame: i, to: i, low: marks[n]!, high: z, long }))(z - marks[n]!));
          return { i, at: f.at, ties };
        });
        // 옆으로 빈 데: 세로 간격만큼의 띠마다, 그 띠에 묶음을 둔 기둥들이 이어진 데에서 벽에 닿은 것끼리
        const bands = new Set(laid.flatMap((c) => c.ties.map((x) => Math.ceil(x.k / rise))));
        for (const band of [...bands].sort((a, b) => a - b)) {
          const row = laid.map((c) => ({ i: c.i, at: c.at, ties: c.ties.filter((x) => Math.ceil(x.k / rise) === band) })).map((c) => ({ ...c, held: c.ties.some((x) => x.kind === 'wall') }));
          const next = <T extends { at: number }>(c: T): T => ({ ...c, at: c.at + run.long });
          const hole = run.round ? row.findIndex((c) => !c.ties.length) : -1;
          const start = Math.max(0, hole >= 0 ? hole : run.round ? row.findIndex((c) => c.held) : 0);
          // 한 바퀴를 도는 면은 처음으로 돌아온 데까지 잇는다
          const line = [...row.slice(start), ...row.slice(0, start).map(next), ...(run.round ? [next(row[start]!)] : [])];
          let last: { i: number; at: number } | null = null;
          line.forEach((c, n) => {
            if (!c.ties.length) return void (last = null);
            last ??= c;
            if (!c.held && line[n + 1]?.ties.length) return;
            const long = c.at - last.at;
            const z = c.ties[0]!.at[2];
            if (long > Math.max(set.tieX!, size) + EVEN) r.bare.push({ way: 'side', frame: last.i, to: c.i, low: z, high: z, long });
            last = c;
          });
        }
      }
      // 비울 데: 밑의 문과 트인 데
      for (const p of run.parts) {
        const s = sides[p.side]!;
        const f = front(d, p.side);
        const [w0, w1] = wallOf(sides, p.side, wide);
        const [lo, hi] = [Math.max(p.from, w0), Math.min(p.to, w1)];
        const lowAt = (k: number): number => bays[Math.min(run.bays - 1, Math.max(0, Math.floor((p.at + k - p.from) / size)))]!.low;
        const put = (kind: ScafGap['kind'], a: number, b: number, z: number, id?: ExpressId): void => {
          const inFront = frames.filter((x) => x.at >= p.at - 1e-6 && x.at <= p.at + p.long + 1e-6 && ((k) => k > a + 1e-3 && k < b - 1e-3)(p.from + (x.at - p.at))).length;
          found.gaps.push({ face, run: index, kind, ...(id === undefined ? {} : { id }), ends: [on(on(s.a, s.u, a), s.n, 0 - deep), on(on(s.a, s.u, b), s.n, 0 - deep)], wide: b - a, z, frames: inFront });
        };
        const doors = new Map<ExpressId, [number, number, number, number]>();
        const box = swell(boxOf([...on(s.a, s.u, lo), ...on(s.a, s.u, hi)]), wide + AIR);
        for (const t of around.at([box[0], box[1], datum - 1, box[2], box[3], Infinity])) {
          if (t.role !== 'door' || !hull.has(t)) continue;
          const P = around.soup(t);
          const m = doors.get(t.of) ?? [Infinity, -Infinity, Infinity, -Infinity];
          for (let o = 0; o + 2 < P.length; o += 3) ((k) => ((m[0] = Math.min(m[0], k)), (m[1] = Math.max(m[1], k)), (m[2] = Math.min(m[2], P[o + 2]!)), (m[3] = Math.max(m[3], P[o + 2]!))))((P[o]! - s.a[0]) * s.u[0] + (P[o + 1]! - s.a[1]) * s.u[1]);
          doors.set(t.of, m);
        }
        for (const [id, [a, b, z0, z1]] of doors) {
          const mid = (a + b) / 2;
          if (mid < lo || mid > hi) continue;
          const base = lowAt(mid);
          if (z0 > base + lift || z1 < base + 0.5 || front(d, p.side).hit(mid, (Math.max(z0, base) + z1) / 2)?.thing.of !== id) continue;
          // 비울 폭은 이 면에 걸친 만큼이 아니라 문의 폭이다
          put('door', a, b, z0, id);
        }
        // 바닥이 땅보다 높으면 그 바닥에서 본다: 그리지 않은 기초의 자리는 드나드는 데가 아니다
        const under = lowAt((lo + hi) / 2);
        const sill = site.floors.reduce((m, x) => (x.z > under - STEP && x.z <= under + lift ? Math.max(m, x.z) : m), under);
        if (hi > lo) for (const [a, b] of f.open(sill + 1, lo, hi, REACH)) if (b - a > PASS) put('open', a, b, lowAt((a + b) / 2));
        // 층마다 벽까지
        for (const floor of site.floors) {
          const z = floor.z + 1.2;
          let [long, far, bare, seen, where] = [0, 0, 0, false, -1];
          for (const x of bays) {
            const mid = (x.from + x.to) / 2;
            if (z < x.low || z > x.top || mid < p.at || mid > p.at + p.long) continue;
            const c = p.from + (mid - p.at);
            const hit = f.hit(inWall(p.side, c), z);
            if (!hit) {
              bare += x.to - x.from;
              if (where < 0) where = c;
              continue;
            }
            seen = true;
            if (gap - hit.t <= gap + jog + LEVEL) continue;
            long += x.to - x.from;
            far = Math.max(far, gap - hit.t);
            where = c;
          }
          if (long > 0 || (bare > bay && !seen)) ((by) => found.aways.push({ face, floor, long: long || bare, ...(long ? { far } : {}), ...(by ? { by: by.of } : {}) }))(f.edge(where - size / 2, where + size / 2));
        }
      }
      // 비키지 않은 것과 밑에 깔린 낮은 것
      const quad = frames.flatMap((f) => [...f.inner, ...f.outer]);
      const strip = boxOf(quad);
      const top = bays.reduce((m, x) => Math.max(m, x.need), -Infinity);
      for (const t of others) {
        if (!meet(boxIn(t), strip) || t.box[2]! > top || t.box[5]! < datum + OVER) continue;
        const P = around.soup(t);
        let met = false;
        for (let o = 0; o + 8 < P.length && !met; o += 9) for (const p of run.parts) {
          const s = sides[p.side]!;
          const c = [0, 3, 6].map((e) => ((dx, dy) => [dx * s.u[0] + dy * s.u[1], dx * s.n[0] + dy * s.n[1]])(P[o + e]! - s.a[0], P[o + e + 1]! - s.a[1]));
          const [k0, k1, t0, t1] = [Math.min(...c.map((v) => v[0]!)), Math.max(...c.map((v) => v[0]!)), Math.min(...c.map((v) => v[1]!)), Math.max(...c.map((v) => v[1]!))];
          if (k1 > p.from + 1e-3 && k0 < p.to - 1e-3 && t1 > 0 - deep + 1e-3 && t0 < 0 - 1e-3) {
            met = true;
            break;
          }
        }
        if (met) (hull.has(t) ? found.under : found.across).push(t.of);
      }
    }
  }
}
