/**
 * 덕트·배관 행거(126차): 곧은 관과 덕트를 모아 이음쇠를 지나는 한 줄로 잇고, 줄마다 행거의 자리와 수와 달대의 길이를 셈한다(순수 — DOM 없음). 적힌 것과 잰 단면은 설비 물량표(servicejobs.ts servicesRead), 이음은 배수관의 물매와 나눠 쓰는 runjoints.ts와 draingauge.ts contactsOf, 둘레의 것은 surround.ts를 그대로 쓴다.
 * 자리를 놓는 셈은 hanggauge.ts, 위를 보는 셈은 hangtop.ts, 넣은 값은 hangbook.ts, 표와 그림은 hangsheet.ts.
 *
 * - 넣는 것: 배관 · 덕트 · 전선관 · 케이블 트레이 가운데 곧고 단면이 고른 것(IfcPipeSegment · IfcDuctSegment · IfcCableCarrierSegment · IfcFlowSegment). 케이블은 트레이에 얹히므로 보지 않는다. 굽었거나 단면을 재지 못한 것은 수를 준다. 속이 찬 상자로만 적힌 덕트는 훨씬 긴 쪽이 길이다(설비 물량표와 같다). 위에서 본 네모를 위로 민 낮은 상자는 누운 덕트일 수 있다: 위나 아래 끝이 이음쇠나 다른 관에 닿았으면 세운 토막이고, 아니면 재지 못한 것으로 둔다
 * - 한 줄: 맞댄 토막과, 이음쇠나 밸브를 곧게 지나는 토막(축이 1°와 10 mm 안)을 잇는다. 간격은 줄을 따라 이어서 잰다: 토막마다 처음부터 다시 세지 않는다
 * - 꺾이거나 갈라지는 이음쇠: 그 가운데에서 첫 행거까지가 저마다 간격의 절반 안이다. 그러면 어느 두 쪽을 골라도 사이가 간격을 넘지 않는다. 곧게 지나는 본관에서 갈라진 가지는 그 자리에서 절반 안이다. 간격이 다른 것이 만나면 좁은 쪽을 쓴다
 * - 넣은 길이보다 짧은 토막에는 달지 않고 두 이음쇠를 하나로 본다: 그 길이만큼 양쪽의 첫 행거가 가까워진다. 그래도 되지 않으면 그 토막에도 단다
 * - 보는 IfcBeam과, 중도리 · 서까래 · 현재라고 적힌 IfcMember다. 그 밖의 부재는 막는 것이다
 * - 45°보다 가파른 것은 세운 관이다: 세운 관의 간격으로 자리와 수만 준다. 무엇에 잡는지와 달대는 보지 않는다
 * - 보온은 덮은 관과 함께 잰다. 관계로 적히지 않은 보온은 관을 고르게 둘러싼 덮개(IfcCovering)를 찾는다
 * - 그려진 행거: 이름이나 형식에 넣은 말이 든 요소가 관의 겉에서 20 mm 안에 닿고 축을 가로지르면 그 관의 것이다: 나란히 지나는 곁의 관을 받친 것은 아니다. 어느 관의 것이면 막는 것으로 보지 않는다
 * - 한 달대에 묶은 것(127차 — hangtie.ts): 모두 함께 지나는 데에는 가로대의 행거만 두고, 묶인 줄마다 그것을 이미 선 행거로 보아 앞뒤를 채운다. 그래서 줄마다 제 간격을 넘지 않는지는 묶지 않은 것과 같은 셈이 본다
 * - 무게(130차 — hangload.ts): 이음쇠와 밸브가 든 자리를 이음과 줄에 함께 적어 둔다
 * - 결정(2027-01-01): 1° · 10 mm · 20 mm · 45°, 1 mm보다 좁은 틈은 달 데로 보지 않는 것은 스스로 정했다
 * - 일의 양: 설비를 읽는 일과, 관마다 그 위에 걸친 것의 세모의 수
 */
import type { ExpressId, StandFact } from '../contracts';
import { shadowOf } from './areajobs';
import { namedIn } from './checkbook';
import type { Counted, CutHost } from './cutjobs';
import { contactsOf, JOIN, steepOf } from './draingauge';
import { pacer } from './dxf';
import { DRAWN, type HangKind, type HangRow, type HangSet, ROOM, rowFor } from './hangbook';
import { type HangPart, type HangVoid, placeHangs, type Stretch } from './hanggauge';
import { type HangLoad, loadsOn, type LoadsOn } from './hangload';
import { type HangAsk, type HangBody, type HangRod, HangTop, type HangWhy, type V3 } from './hangtop';
import { barred, both, clip, moved, tieParts, type TieMiss, type TieSeed, tiesOf, toLine, toTie } from './hangtie';
import type { JoineryFloor } from './joinery';
import { Cover, type Segs } from './planarea';
import { drawnId, type Paced } from './plancut';
import { boxFar, jointsIn } from './runjoints';
import type { RoomIn } from './roomgauge';
import { type One, type ServicesRead, servicesRead, SIZED } from './servicejobs';
import { Seats } from './shelf';
import type { Surround, Thing } from './surround';
import { countBare } from './walkjobs';

export interface HangRun {
  id: ExpressId;
  kind: HangKind | undefined;
  name: string;
  type: string;
  system: string;
  words: string;
  floor: JoineryFloor | null;
  round: boolean;
  /** 그려진 바깥의 폭과 높이, 줄에서 고를 크기(지름이나 긴 변) */
  w: number;
  h: number;
  size: number;
  ends: readonly [V3, V3];
  long: number;
  steep: boolean;
  /** 보온까지의 몸 */
  body: HangBody;
  covers: ExpressId[];
}
/** 줄에 든 관 하나. flip이면 관의 둘째 끝이 from 쪽이다 */
export interface HangPiece {
  run: number;
  from: number;
  to: number;
  flip: boolean;
  /** 앞과 뒤가 이음쇠 없이 맞댄 토막인지 */
  bare: [boolean, boolean];
}
export interface HangLine {
  pieces: HangPiece[];
  long: number;
  steep: boolean;
  /** 두 끝이 든 이음(site.joints의 차례). 열린 끝이나 기기면 -1. arm은 이음의 가운데까지의 거리 */
  ends: [{ joint: number; arm: number }, { joint: number; arm: number }];
  /** 옆구리에 붙은 가지의 자리와 그 반폭 */
  taps: { t: number; half: number }[];
}
export interface HangJoint {
  arms: { line: number; end: 0 | 1 }[];
  /** 곧게 지나는 줄 */
  mains: number[];
  /** mains마다 이 이음이 든 자리 */
  spots: number[];
  /** 옆구리에 바로 붙은 가지다: 이음쇠가 없다 */
  tap?: true;
}
/** 줄이나 이음에 든 이음쇠와 밸브(130차). gap이면 앞뒤 토막 사이, 아니면 줄의 끝이나 이음이다 */
export interface HangExtra {
  id: ExpressId;
  words: string;
  line?: number;
  t?: number;
  gap?: readonly [number, number];
  joint?: number;
}
export interface HangSite {
  runs: HangRun[];
  lines: HangLine[];
  joints: HangJoint[];
  extras: HangExtra[];
  around: Surround;
  facts: ReadonlyMap<ExpressId, StandFact>;
  rooms: readonly RoomIn[];
  /** 재지 못한 것과 굽은 것 */
  mute: { id: ExpressId; floor: JoineryFloor | null; bent: boolean }[];
  /** 형상이 없는 바닥판과 보가 든 층마다의 수 */
  bare: { floor: JoineryFloor | null; count: number }[];
  files: readonly string[];
  /** 넣은 조건마다 관의 위를 나눈 것: 간격만 바꾸면 다시 보지 않는다 */
  seen: { key: string; tops: Map<number, { top: HangTop; free: Stretch[]; shut: Shut[] }> };
  plans: Map<ExpressId, { base: number; cover: Cover } | null>;
}
type Shut = { from: number; to: number; why: HangWhy; id: ExpressId };
/** 행거 하나 */
export interface HangOne {
  /** 줄과 관을 따라 잰 자리 */
  t: number;
  run: number;
  s: number;
  /** 관의 축의 자리 */
  at: V3;
  /** 달대들. 세운 관과 그려진 행거에는 없다 */
  rods?: HangRod[];
  /** 그려진 행거 */
  drawn?: ExpressId;
  /** 막혀서 옮겼으면 처음 자리와 까닭 */
  moved?: { by: number; why: HangWhy; id: ExpressId };
  /** 달대가 넣은 길이보다 길다 */
  far?: true;
  /** 여러 줄을 함께 받친 행거의 묶음(127차 — found.ties의 차례). 수는 묶음에서 한 번만 센다 */
  tie?: number;
  /** 받는 무게(130차 — 무게를 넣었을 때). 묶은 것은 묶음의 행거에만 있다 */
  load?: HangLoad;
}
/** 한 달대에 묶은 줄들(127차) */
export interface HangTied extends TieSeed {
  /** 자리는 기준 줄을 따라 잰 것. 달대는 두 바깥에 하나씩이다 */
  at: HangOne[];
  /** 두 달대의 사이 */
  bar: number;
  /** 든 줄의 간격 가운데 가장 좁은 것 */
  gap: number;
  least: number;
}
export interface HangGap extends HangVoid {
  by: { why: HangWhy; id: ExpressId }[];
}
export interface HangResult {
  line: number;
  at: HangOne[];
  gaps: HangGap[];
  /** 막는 것이 하나도 없을 때의 수 */
  least: number;
  /** 넣은 길이보다 짧아 달지 않았다 */
  brief?: true;
}
export interface HangsFound {
  site: HangSite;
  set: HangSet;
  results: HangResult[];
  /** 간격이 빈 줄들(site.lines의 차례)과 그 관 */
  blank: { line: number; run: number }[];
  /** 빼는 말로 뺀 관의 수 */
  left: number;
  /** 그려진 행거 가운데 어느 관에도 닿지 않은 것의 수 */
  stray: number;
  /** 쓰이지 않은 줄 */
  idle: HangRow[];
  /** 한 달대에 묶은 것들과, 적었으나 묶지 못한 것 */
  ties: HangTied[];
  untied: TieMiss[];
  /** 무게를 넣었을 때(130차) */
  loads?: LoadsOn;
}
const STRAIGHT = 0.9998;
const ASIDE = 0.01;
const TOUCH = 0.02;
/** 이보다 좁은 틈은 달 데로 보지 않는다 */
const SLIM = 1e-3;
/** 놓은 자리의 달대들. 막힌 데의 꼭 끝에 놓인 것은 반올림만큼 막힌 쪽으로 들 수 있어, 바로 곁에서도 묻는다(136차) */
const rodsAt = (top: HangTop, s: number): HangRod[] => {
  for (const by of [0, 1e-5, -1e-5]) {
    const got = top.at(s + by);
    if (!('why' in got) && got.rods) return got.rods;
  }
  return [];
};
/** 행거일 수 없는 것 */
const NEVER = /^Ifc(Wall|Slab|Roof|Beam$|Column|Door|Window|Space|Covering|Stair|Ramp|Site|Building|Project|Pipe|Duct|Cable|Flow(Segment|Fitting))/;
/** 부재(IfcMember) 가운데 보로 볼 종류: 샛기둥과 멀리언과 난간에는 달지 않는다 */
const GIRTS = /^(PURLIN|RAFTER|CHORD)$/;
const sub = (a: Readonly<V3>, b: Readonly<V3>): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Readonly<V3>, b: Readonly<V3>): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const far = (a: Readonly<V3>, b: Readonly<V3>): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const unit = (a: Readonly<V3>): V3 => ((l) => [a[0] / l, a[1] / l, a[2] / l] as V3)(Math.hypot(...a) || 1);
const along = (p: Readonly<V3>, d: Readonly<V3>, s: number): V3 => [p[0] + d[0] * s, p[1] + d[1] * s, p[2] + d[2] * s];

/** 관의 틀: 축과, 수평으로 선 옆과, 둘에 곧은 위 */
function axesOf([p, q]: readonly [Readonly<V3>, Readonly<V3>]): { o: Readonly<V3>; long: number; ways: [V3, V3, V3] } {
  const d = unit(sub(q, p));
  const m: V3 = Math.hypot(d[0], d[1]) < 1e-6 ? [0, 1, 0] : unit([0 - d[1], d[0], 0]);
  return { o: p, long: far(p, q), ways: [d, m, [d[1] * m[2] - d[2] * m[1], d[2] * m[0] - d[0] * m[2], d[0] * m[1] - d[1] * m[0]]] };
}
/** 덮개가 관을 고르게 둘러쌌으면 축에서 옆과 위로 겉까지. 아니면 undefined */
function sleeve({ o, long, ways }: ReturnType<typeof axesOf>, w: number, h: number, P: Float64Array): readonly [number, number] | undefined {
  const [lo, hi] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
  let out = 0;
  for (let i = 0; i + 2 < P.length; i += 3) {
    const v = ways.map((d) => dot(sub([P[i]!, P[i + 1]!, P[i + 2]!], o), d));
    v.forEach((x, k) => ((lo[k] = Math.min(lo[k]!, x)), (hi[k] = Math.max(hi[k]!, x))));
    out = Math.max(out, Math.hypot(v[1]!, v[2]!));
  }
  // 둥근 것의 그물은 원보다 안쪽이다: 점이 놓인 원까지로 본다
  const [a, b] = [1, 2].map((k) => (Math.abs(lo[k]! + hi[k]!) > TOUCH ? -1 : ((v) => (out <= v * 1.04 ? out : v))((hi[k]! - lo[k]!) / 2))) as [number, number];
  return hi[0]! > 1e-3 && lo[0]! < long - 1e-3 && a >= w - 1e-3 && b >= h - 1e-3 && a <= w + 0.5 && b <= h + 0.5 ? [a, b] : undefined;
}

/** 갈래. 전선관과 트레이는 적힌 종류로, 없으면 단면으로 */
function kindOf({ fact: { kind, pre }, shape }: One): HangKind | undefined {
  if (kind === 'pipe' || kind === 'duct') return kind;
  if (kind !== 'carrier') return undefined;
  return /^CONDUIT/.test(pre) ? 'conduit' : /^CABLE(TRAY|LADDER|TRUNKING)/.test(pre) ? 'tray' : shape!.form === 'round' ? 'conduit' : 'tray';
}

/** 모은다. 처음 연 파일과 보이는 겹친 파일의 것이고 숨기기 · 격리와 상관없다. 그만두었거나 해석이 멈췄으면 null */
export async function hangSite(host: CutHost, stopped: () => boolean, counted: Counted): Promise<HangSite | null> {
  const read = await servicesRead(host, stopped);
  const space = read && !stopped() ? await counted.clearings(stopped) : null;
  const rooms = space && !stopped() ? await counted.rooms(stopped) : null;
  if (!read || !space || !rooms || stopped()) return null;
  const { around, facts } = space;
  const over = host.over?.names.length ? host.over : undefined;
  const { products } = over ? over.scene(host.builder) : host.builder;
  return pacer(() => !stopped())(fitted(read, around, facts, rooms.rooms, [...countBare(around.trees, products, /^Ifc(Slab|Roof|Beam)$/, around.floorOf).values()], [...new Set([...read.mute, ...space.mute, ...rooms.mute])]));
}
function* fitted(read: ServicesRead, around: Surround, facts: ReadonlyMap<ExpressId, StandFact>, rooms: readonly RoomIn[], bare: HangSite['bare'], files: readonly string[]): Paced<HangSite> {
  const { list, gone } = read;
  const isRun = (o: One): boolean => ['pipe', 'duct', 'carrier'].includes(o.fact.kind) || (o.fact.kind === 'flow' && /^IfcFlowSegment$/.test(o.fact.cls));
  const measured = ({ shape: s }: One): boolean => !!s?.ends && s.guess !== 'none' && !s.bent && !s.varies && s.w !== undefined && s.h !== undefined && far(...s.ends) > 1e-3;
  // ───────── 관과 보온 ─────────
  const boxes = list.flatMap((o) => ((b) => (b && (isRun(o) || o.fact.kind === 'fitting' || SIZED.test(o.fact.cls)) ? [{ id: o.id, b }] : []))(read.shapes.get(o.id)?.bbox));
  const boxSeats = new Seats(boxes.map(({ b }): [number, number, number, number] => [b[0]! - JOIN, b[1]! - JOIN, b[3]! + JOIN, b[4]! + JOIN]));
  /** 단면보다 짧게 선 상자는 위나 아래 끝이 이음쇠나 다른 관에 닿아야 세운 토막이다 */
  const stands = ({ id, shape: s }: One): boolean => !s!.short || !steepOf(s!.ends!) || s!.ends!.some((p) => [...boxSeats.at([p[0], p[1], p[0], p[1]])].some((k) => boxes[k]!.id !== id && boxFar(boxes[k]!.b, p) <= JOIN));
  const own = list.filter((o) => isRun(o) && measured(o) && stands(o));
  const seat = new Map(own.map((o, i) => [o.id, i]));
  const covers = own.map((): { id: ExpressId; skin?: readonly [number, number] }[] => []);
  const runSeats = new Seats(own.map(({ shape: s }) => ((r, [p, q]) => [Math.min(p[0], q[0]) - r, Math.min(p[1], q[1]) - r, Math.max(p[0], q[0]) + r, Math.max(p[1], q[1]) + r])(s!.w! + s!.h!, s!.ends!)));
  for (const o of list) for (const h of o.fact.kind === 'cover' ? (o.fact.hosts ?? []) : []) ((i) => i !== undefined && covers[i]!.push({ id: o.id, ...(o.shape?.w !== undefined && o.shape.h !== undefined ? { skin: [o.shape.w / 2, o.shape.h / 2] as const } : {}) }))(seat.get(gone.get(drawnId(o.file, h)) ?? drawnId(o.file, h)));
  for (const t of around.things) {
    if (t.cls !== 'IfcCovering' || t.role !== 'etc') continue;
    yield;
    for (const i of runSeats.at([t.box[0]!, t.box[1]!, t.box[3]!, t.box[4]!])) {
      const { ends, w, h } = own[i]!.shape!;
      const skin = covers[i]!.some((c) => c.id === t.id) ? undefined : sleeve(axesOf(ends!), w! / 2, h! / 2, around.soup(t));
      if (skin) covers[i]!.push({ id: t.id, skin });
    }
  }
  const runs = own.map((o, i): HangRun => {
    const { ends, w, h, form } = o.shape!;
    const [p, q] = ends!;
    const long = far(p, q);
    const flat = Math.hypot(q[0] - p[0], q[1] - p[1]) / long;
    const round = form === 'round';
    const system = [...o.fact.systems].sort().join(' + ');
    const { name } = around.whom(o.id);
    const [side, tall] = covers[i]!.reduce(([a, b], { skin }) => (skin ? [Math.max(a, skin[0]), Math.max(b, skin[1])] : [a, b]), [w! / 2, h! / 2]);
    const body: HangBody = { at: p, way: flat > 1e-6 ? [(q[0] - p[0]) / (long * flat), (q[1] - p[1]) / (long * flat)] : [1, 0], long, flat, rise: (q[2] - p[2]) / long, left: side, right: side, up: tall / (flat || 1), down: tall / (flat || 1), one: round };
    return { id: o.id, kind: kindOf(o), name, type: o.fact.type, system, words: [name, o.fact.type, o.fact.pre, system, ...o.fact.materials].join(' '), floor: around.floorOf(o.id), round, w: w!, h: h!, size: round ? w! : Math.max(w!, h!), ends: [p, q], long, steep: steepOf([p, q]), body, covers: covers[i]!.map((c) => c.id) };
  });
  yield;

  // ───────── 이음 ─────────
  const reach = runs.map((r) => Math.max(r.w, r.h) / 2);
  const { joints: known } = yield* jointsIn(read, new Map(runs.map((r, i) => [r.id, { ends: r.ends, reach: reach[i]! }])), (o) => o.fact.kind === 'fitting' || SIZED.test(o.fact.cls));
  const pipes = runs.map((r, i) => ({ ends: r.ends, outer: r.h / 2, reach: reach[i]!, group: -1 }));
  const contacts = contactsOf({ pipes, joints: known.map((j) => ({ ends: j.ends.map((e) => ({ pipe: seat.get(e.id)!, end: e.end })), gaps: [], by: j.by })), fixed: new Set(), exits: new Set() }, new Seats(pipes.map(({ ends: [p, q], reach: r }) => [Math.min(p[0], q[0]) - r, Math.min(p[1], q[1]) - r, Math.max(p[0], q[0]) + r, Math.max(p[1], q[1]) + r])))
    .filter(({ a, b }) => ((x, y) => x.kind === y.kind && (!x.system || !y.system || x.system === y.system))(runs[a[0]]!, runs[b[0]]!));
  /** 끝의 번호 = 관 × 2 + 끝 */
  const endAt = (k: number): V3 => runs[k >> 1]!.ends[(k & 1) as 0 | 1];
  const outOf = (k: number): V3 => unit(sub(endAt(k), endAt(k ^ 1)));
  const inLine = (a: number, b: number): number => {
    const [u, v, d] = [outOf(a), outOf(b), sub(endAt(b), endAt(a))];
    const ahead = dot(d, u);
    return dot(u, v) < 0 - STRAIGHT && ahead >= 0 - JOIN && Math.hypot(...sub(d, along([0, 0, 0], u, ahead))) <= ASIDE ? dot(u, v) : 1;
  };
  const hubs: { ends: number[]; bare: boolean; ids?: readonly ExpressId[] }[] = [
    ...known.map((j) => ({ ends: j.ends.map((e) => seat.get(e.id)! * 2 + e.end), bare: !j.ids.length, ids: j.ids })),
    ...contacts.filter((c) => c.b[1] === 0 || c.b[1] === 1).map(({ a, b }) => ({ ends: [a[0] * 2 + a[1], b[0] * 2 + b[1]], bare: true })),
  ];
  const mate = new Map<number, { to: number; bare: boolean }>();
  const taken = new Set<number>();
  const loose: { ends: number[]; through: number[]; ids: readonly ExpressId[] }[] = [];
  /** 이음쇠와 밸브: 곧게 지나는 관의 끝(through)이나, 이어진 것이 하나뿐인 끝(lone) */
  const inlay: { ids: readonly ExpressId[]; through?: number; lone?: number }[] = [];
  for (const { ends, bare: no, ids = [] } of hubs) {
    const mine = ends.filter((k) => !taken.has(k));
    for (const k of mine) taken.add(k);
    const pairs = mine.flatMap((a, i) => mine.slice(i + 1).flatMap((b) => ((v) => (v < 0 && a >> 1 !== b >> 1 ? [{ a, b, v }] : []))(inLine(a, b)))).sort((x, y) => x.v - y.v);
    const through: number[] = [];
    const used = new Set<number>();
    for (const { a, b } of pairs) {
      if (used.has(a) || used.has(b)) continue;
      used.add(a).add(b);
      mate.set(a, { to: b, bare: no });
      mate.set(b, { to: a, bare: no });
      through.push(a);
    }
    const rest = mine.filter((k) => !used.has(k));
    if (ids.length && through.length) inlay.push({ ids, through: through[0]! });
    else if (ids.length && rest.length === 1) inlay.push({ ids, lone: rest[0]! });
    if (rest.length && rest.length + through.length > 1) loose.push({ ends: rest, through, ids: through.length ? [] : ids });
  }
  // ───────── 줄 ─────────
  const lines: HangLine[] = [];
  const spot = new Map<number, { line: number; piece: number }>();
  for (let first = 0; first < runs.length * 2; first++) {
    if (mate.has(first) || spot.has(first >> 1)) continue;
    const pieces: HangPiece[] = [];
    let [k, t, no] = [first, 0, false];
    for (;;) {
      const run = k >> 1;
      const long = runs[run]!.long;
      const next = mate.get(k ^ 1);
      spot.set(run, { line: lines.length, piece: pieces.length });
      pieces.push({ run, from: t, to: t + long, flip: (k & 1) === 1, bare: [no, !!next?.bare] });
      if (!next || spot.has(next.to >> 1)) break;
      t += long + far(endAt(k ^ 1), endAt(next.to));
      [k, no] = [next.to, next.bare];
    }
    lines.push({ pieces, long: pieces.at(-1)!.to, steep: runs[pieces[0]!.run]!.steep, ends: [{ joint: -1, arm: 0 }, { joint: -1, arm: 0 }], taps: [] });
  }
  const joints: HangJoint[] = [];
  /** 끝들이 만나는 가운데: 본관이 있으면 그 축에서, 없으면 축들에 가장 가까운 점 */
  const join = (ends: readonly number[], through: readonly { run: number; line: number; t: number }[], tap = false): number => {
    const own = through.filter((x, i) => through.findIndex((y) => y.line === x.line) === i);
    const n = joints.push({ arms: [], mains: own.map((x) => x.line), spots: own.map((x) => x.t), ...(tap ? { tap: true as const } : {}) }) - 1;
    const pts = ends.map(endAt);
    const mid = pts.reduce<V3>((s, p) => [s[0] + p[0] / pts.length, s[1] + p[1] / pts.length, s[2] + p[2] / pts.length], [0, 0, 0]);
    for (const k of ends) {
      const [p, u] = [endAt(k), outOf(k)];
      const others = through.length ? through.map(({ run }) => [runs[run]!.ends[0], unit(sub(runs[run]!.ends[1], runs[run]!.ends[0])), reach[run]!] as const) : ends.filter((o) => o !== k).map((o) => [endAt(o), outOf(o), 0] as const);
      // 다른 축에 가장 가까운 데까지. 나란하면(비켜 지나는 이음) 가운데까지
      const arm = others.reduce((m, [q, v, w]) => {
        const [d, c] = [sub(q, p), dot(u, v)];
        const s = 1 - c * c;
        const reachTo = s > 1e-3 ? (dot(d, u) - c * dot(d, v)) / s : Infinity;
        // 가지를 본관의 축을 조금 지나서까지 그린 파일도 있다
        const near = reachTo >= 0 - JOIN - (through.length ? w : 0) && reachTo <= 2 * far(p, q) + JOIN ? Math.max(0, reachTo) : Infinity;
        return Math.max(m, near < Infinity ? near + (through.length ? 0 : Math.max(0, Math.hypot(...sub(sub(d, along([0, 0, 0], v, dot(d, v))), along([0, 0, 0], sub(u, along([0, 0, 0], v, c)), near))) / 2)) : through.length ? far(p, q) : far(p, mid));
      }, 0);
      const { line } = spot.get(k >> 1)!;
      const end = lines[line]!.pieces[0]!.run === k >> 1 && lines[line]!.pieces[0]!.flip === ((k & 1) === 1) ? 0 : 1;
      joints[n]!.arms.push({ line, end });
      lines[line]!.ends[end] = { joint: n, arm };
    }
    return n;
  };
  /** 관의 끝 k가 줄의 어디인지 */
  const along1 = (k: number): number => ((p) => ((k & 1) === 1 !== p.flip ? p.to : p.from))(((s) => lines[s.line]!.pieces[s.piece]!)(spot.get(k >> 1)!));
  const gapAt = (k: number): readonly [number, number] => ((a, b) => (a <= b ? [a, b] as const : [b, a] as const))(along1(k), along1(mate.get(k)!.to));
  const extras: HangExtra[] = [];
  const ones = new Map(list.map((o) => [o.id, o]));
  const wordsOf = (id: ExpressId): string => ((o) => [around.whom(id).name, ...(o ? [o.fact.type, o.fact.pre, o.fact.cls, ...o.fact.materials] : [])].join(' '))(ones.get(id));
  for (const { ends, through, ids } of loose) ((joint) => ids.forEach((id) => extras.push({ id, words: wordsOf(id), joint })))(join(ends, through.map((k) => ({ run: k >> 1, line: spot.get(k >> 1)!.line, t: ((g) => (g[0] + g[1]) / 2)(gapAt(k)) }))));
  for (const { ids, through, lone } of inlay) {
    const k = (through ?? lone)!;
    const at = through === undefined ? { t: along1(k) } : ((gap) => ({ t: (gap[0] + gap[1]) / 2, gap }))(gapAt(k));
    for (const id of ids) extras.push({ id, words: wordsOf(id), line: spot.get(k >> 1)!.line, ...at });
  }
  for (const { a, b } of contacts) {
    if (b[1] === 0 || b[1] === 1) continue;
    const [k, run] = [a[0] * 2 + a[1], b[0]];
    const { line, piece } = spot.get(run)!;
    const p = lines[line]!.pieces[piece]!;
    const s = b[1] * runs[run]!.long;
    lines[line]!.taps.push({ t: p.flip ? p.to - s : p.from + s, half: runs[a[0]]!.size / 2 });
    if (taken.has(k)) continue;
    taken.add(k);
    join([k], [{ run, line, t: p.flip ? p.to - s : p.from + s }], true);
  }
  return {
    runs, lines, joints, extras, around, facts, rooms, bare, files, seen: { key: '', tops: new Map() }, plans: new Map(),
    mute: list.filter((o) => isRun(o) && !seat.has(o.id)).map((o) => ({ id: o.id, floor: around.floorOf(o.id), bent: !!o.shape?.bent })),
  };
}

/** 이음마다 거기서 만나는 줄의 첫 행거가 들어야 하는 거리(이음의 가운데에서). 짧은 토막으로 이어진 이음들은 하나로 본다 */
function leadsOf({ lines, joints }: HangSite, gapOf: readonly (number | undefined)[], brief: Set<number>): (line: number, end: 0 | 1) => number {
  const lead = new Map<string, number>();
  const seen = new Set<number>();
  const near = joints.map((): { to: number; by: number; long: number }[] => []);
  const wire = (): void => {
    near.forEach((l) => (l.length = 0));
    for (const i of brief) ((l) => ((a, b) => a.joint >= 0 && b.joint >= 0 && a.joint !== b.joint && ((long) => (near[a.joint]!.push({ to: b.joint, by: i, long }), near[b.joint]!.push({ to: a.joint, by: i, long })))(a.arm + l.long + b.arm))(...l.ends))(lines[i]!);
  };
  wire();
  for (let j = 0; j < joints.length; j++) {
    if (seen.has(j)) continue;
    /** 짧은 토막으로 이어진 이음들과 j에서의 거리 */
    const farFrom = (o: number): Map<number, number> => {
      const d = new Map([[o, 0]]);
      for (const a of d.keys()) for (const { to, long } of near[a]!) if (!d.has(to) || d.get(to)! > d.get(a)! + long + 1e-9) (d.delete(to), d.set(to, d.get(a)! + long));
      return d;
    };
    const all = [...farFrom(j).keys()];
    const arms = all.flatMap((n) => joints[n]!.arms.filter((a) => !brief.has(a.line)).map((a) => ({ ...a, n })));
    const mains = all.flatMap((n) => joints[n]!.mains.map(() => n));
    const gap = [...new Set(all.flatMap((n) => [...joints[n]!.arms.map((a) => a.line), ...joints[n]!.mains]))].reduce((m, l) => Math.min(m, gapOf[l] ?? Infinity), Infinity);
    const spread = all.length > 1 ? all.flatMap((n) => ((d) => arms.map((a) => d.get(a.n)!))(farFrom(n))).reduce((a, b) => Math.max(a, b), 0) : 0;
    const from = mains.length ? farFrom(mains[0]!) : null;
    const made = arms.map((a) => ({ ...a, v: (from ? gap / 2 - from.get(a.n)! : (gap - spread) / 2) - lines[a.line]!.ends[a.end].arm }));
    // 짧은 토막을 건너뛰면 지킬 수 없다: 그 토막에도 단다
    if (all.length > 1 && (mains.length > 1 || made.some((a) => a.v <= 1e-3))) {
      for (const n of all) for (const { by } of near[n]!) brief.delete(by);
      wire();
      j--;
      continue;
    }
    for (const n of all) seen.add(n);
    for (const a of made) lead.set(`${a.line} ${a.end}`, Math.max(0, a.v));
  }
  return (line, end) => lead.get(`${line} ${end}`) ?? Infinity;
}
const cut = (l: readonly Stretch[], a: number, b: number): Stretch[] => l.flatMap(([x, y]): Stretch[] => (b <= x || a >= y ? [[x, y]] : [...(a > x ? [[x, a] as const] : []), ...(b < y ? [[b, y] as const] : [])]));

/** 그려진 행거들: 부품까지의 요소들 */
function drawnIn({ around, facts }: HangSite, words: string): Map<ExpressId, Thing[]> {
  const out = new Map<ExpressId, Thing[]>();
  for (const t of around.things) {
    if (NEVER.test(t.cls) && t.role !== 'etc') continue;
    const own = around.wholeOf(t.id);
    const id = [t.id, own].find((x) => ((w) => !NEVER.test(w.cls) && namedIn(words, [w.name, ...(facts.get(x)?.words ?? [])].join(' ')))(around.whom(x)));
    if (id !== undefined) (out.get(id) ?? out.set(id, []).get(id)!).push(t);
  }
  return out;
}
/** 행거의 몸이 관의 겉에서 20 mm 안에 든 데의 가운데(관을 따라). 그 가운데가 관의 끝을 벗어났으면 다른 관의 것이다: 본관을 두른 행거는 거기 붙은 가지의 것이 아니다 */
function touches({ body: { long, flat, left, up }, steep, ends }: HangRun, P: Float64Array): number | undefined {
  let [lo, hi] = [Infinity, -Infinity];
  const side = [Infinity, -Infinity];
  const { o: at, ways: [d, m, n] } = axesOf(ends);
  const [w, h] = [left + TOUCH, up * (flat || 1) + TOUCH];
  for (let o = 0; o + 8 < P.length; o += 9) {
    let ring = [0, 3, 6].map((k): V3 => ((v) => [dot(v, d), dot(v, m), dot(v, n)] as V3)(sub([P[o + k]!, P[o + k + 1]!, P[o + k + 2]!], at)));
    for (const [k, lim, s] of [[1, 0 - w, 1], [1, w, -1], [2, 0 - h, 1], [2, h, -1]] as const) {
      const was = ring;
      ring = was.flatMap((p, i) => ((q, a, b) => [...(a >= 0 ? [p] : []), ...(a >= 0 !== b >= 0 ? [along(p, sub(q, p), a / (a - b))] : [])])(was[(i + 1) % was.length]!, (p[k] - lim) * s, (was[(i + 1) % was.length]![k] - lim) * s));
      if (!ring.length) break;
    }
    for (const p of ring) (([lo, hi] = [Math.min(lo, p[0]), Math.max(hi, p[0])]), (side[0] = Math.min(side[0]!, p[1])), (side[1] = Math.max(side[1]!, p[1])));
  }
  const mid = (lo + hi) / 2;
  // 나란히 지나는 곁의 덕트를 받친 것은 축을 가로지르지 않는다
  const across = steep || (side[0]! <= 5 * SLIM && side[1]! >= 0 - 5 * SLIM);
  return lo < Infinity && across && mid >= 0 - SLIM && mid <= long + SLIM ? Math.max(0, Math.min(long, mid)) : undefined;
}

/** 넣은 값으로 셈한다. 끝에서 첫 행거까지의 거리가 비었으면 아무것도 셈하지 않는다 */
export function* hangsOf(site: HangSite, set: HangSet): Paced<HangsFound> {
  const { runs, lines, around, facts } = site;
  const out: HangsFound = { site, set, results: [], blank: [], left: 0, stray: 0, idle: [], ties: [], untied: [] };
  const used = new Set<HangRow>();
  const off = lines.map((l) => l.pieces.some((p) => namedIn(set.leave, runs[p.run]!.words)));
  const gaps = lines.map((l, i) => l.pieces.map((p) => ((r) => (r && !off[i] && used.add(r), l.steep ? r?.rise : r?.gap))(rowFor(set.rows, runs[p.run]!))));
  out.left = lines.reduce((n, l, i) => n + (off[i] ? l.pieces.length : 0), 0);
  out.idle = (set.rows ?? []).filter((r) => !used.has(r));
  const gapOf = gaps.map((l) => l.reduce<number | undefined>((m, v) => (v === undefined ? m : Math.min(m ?? Infinity, v)), undefined));
  lines.forEach((l, i) => off[i] || ((k) => k >= 0 && out.blank.push({ line: i, run: l.pieces[k]!.run }))(gaps[i]!.indexOf(undefined)));
  if (set.tip === undefined) return out;
  const { tip, near = 0, bend = Infinity, room = ROOM } = set;

  // ───────── 그려진 행거 ─────────
  const drawn = drawnIn(site, set.drawn ?? DRAWN);
  /** 어느 관에 닿은 행거의 몸: 막는 것으로 보지 않는다. 이름만 맞고 닿지 않은 것은 다른 것이다 */
  const hung = new Set<Thing>();
  const fixed = lines.map((): { t: number; id: ExpressId }[] => []);
  const seats = drawn.size ? new Seats(runs.map(({ ends: [p, q], body: { left } }) => [Math.min(p[0], q[0]) - left, Math.min(p[1], q[1]) - left, Math.max(p[0], q[0]) + left, Math.max(p[1], q[1]) + left])) : null;
  const where = new Map<number, [line: number, piece: HangPiece]>(lines.flatMap((l, i) => l.pieces.map((p) => [p.run, [i, p]] as const)));
  for (const [id, parts] of drawn) {
    yield;
    const box = parts.reduce((m, t) => [Math.min(m[0]!, t.box[0]!), Math.min(m[1]!, t.box[1]!), Math.max(m[2]!, t.box[3]!), Math.max(m[3]!, t.box[4]!)], [Infinity, Infinity, -Infinity, -Infinity]) as [number, number, number, number];
    const met = new Map<number, number[]>();
    for (const r of seats!.at([box[0] - TOUCH, box[1] - TOUCH, box[2] + TOUCH, box[3] + TOUCH])) {
      const s = parts.flatMap((t) => touches(runs[r]!, around.soup(t)) ?? []);
      if (s.length) ((v, [line, p]) => (met.get(line) ?? met.set(line, []).get(line)!).push(p.flip ? p.to - v : p.from + v))(s.reduce((a, b) => a + b, 0) / s.length, where.get(r)!);
    }
    // 맞댄 두 토막에 걸친 행거는 하나다
    for (const [line, l] of met) fixed[line]!.push({ t: l.reduce((a, b) => a + b, 0) / l.length, id });
    if (met.size) for (const t of parts) hung.add(t);
    else out.stray++;
  }

  // ───────── 관마다 위를 나눈다 ─────────
  const key = JSON.stringify([room, set.noSlab, set.noBeam, set.side, set.pierce, set.skip, set.drawn]);
  if (site.seen.key !== key) site.seen = { key, tops: new Map() };
  const spared = new Map<Thing, boolean>();
  const spare = (t: Thing): boolean => spared.get(t) ?? spared.set(t, hung.has(t) || (t.role === 'ceiling' && !!set.pierce) || namedIn(set.skip, ((w) => [w.name, w.cls, t.cls, ...(facts.get(t.of)?.words ?? [])].join(' '))(around.whom(t.of)))).get(t)!;
  const girder = (t: Thing): boolean => /^IfcBeam/.test(t.cls) || (t.cls === 'IfcMember' && !!facts.get(t.id)?.words.some((w) => GIRTS.test(w)));
  const topOf = (line: HangLine, run: number): { top: HangTop; free: Stretch[]; shut: Shut[] } => {
    const known = site.seen.tops.get(run);
    if (known) return known;
    const own = new Set(line.pieces.flatMap((p) => [runs[p.run]!.id, ...runs[p.run]!.covers]).flatMap((id) => [...around.partsOf(id)]));
    const ask: HangAsk = { room, slab: !set.noSlab, beam: !set.noBeam, ...(set.side === undefined ? {} : { side: set.side }), skip: (t) => own.has(t.id) || spare(t), girder };
    const top = new HangTop(around, runs[run]!.body, ask);
    const made = { top, ...top.split(0, runs[run]!.long) };
    site.seen.tops.set(run, made);
    return made;
  };

  const ready = lines.map((_, i) => !off[i] && gaps[i]!.every((g) => g !== undefined));
  // 가지가 기대는 본관은 짧아도 단다
  const mains = new Set(site.joints.flatMap((j) => j.mains));
  const brief = new Set(lines.flatMap((l, i) => (set.short !== undefined && ready[i] && !fixed[i]!.length && !mains.has(i) && l.long < set.short - 1e-6 ? [i] : [])));
  const lead = leadsOf(site, gapOf, brief);
  const partsOf = (i: number): HangPart[] => lines[i]!.pieces.map((p, k): HangPart => ({ from: p.from, to: p.to, gap: gaps[i]![k]! }));
  /** 이음쇠와 가지를 비켜 달 수 있는 데 */
  const openOf = (i: number): Stretch[] => lines[i]!.taps.reduce<Stretch[]>((l, { t, half }) => cut(l, t - half - near, t + half + near), lines[i]!.pieces.flatMap((p): Stretch[] => ((a, b) => (b >= a ? [[a, b]] : []))(p.from + (p.bare[0] ? 0 : near), p.to - (p.bare[1] ? 0 : near))));
  const endsOf = (i: number): [number, number] => ([0, 1] as const).map((e) => (lines[i]!.ends[e].joint < 0 ? tip : Math.min(bend, lead(i, e)))) as [number, number];
  const posed = (run: HangRun, s: number): V3 => along(run.ends[0], unit(sub(run.ends[1], run.ends[0])), s);
  /** 줄의 자리 t에 있는 관과, 그 관의 축을 따라 잰 자리 */
  const runAt = ({ pieces }: HangLine, t: number): { run: number; s: number } => ((p) => ({ run: p.run, s: Math.max(0, Math.min(runs[p.run]!.long, p.flip ? p.to - t : t - p.from)) }))(pieces.find((p) => t <= p.to + 1e-6) ?? pieces.at(-1)!);

  // ───────── 한 달대에 묶은 것 ─────────
  const { seeds, misses } = tiesOf(runs, lines, (i) => ready[i]! && !brief.has(i), set);
  out.untied = misses;
  /** 묶음에 든 줄마다: 함께 지나는 데, 거기 놓인 행거의 자리, 막힌 까닭 */
  const tied = new Map<number, { from: number; to: number; at: { t: number; tie: number; id?: ExpressId }[]; shut: Shut[] }>();
  for (const seed of seeds) {
    yield;
    const { arms, from, to, body } = seed;
    const long = to - from;
    const inside = new Set(arms.flatMap((a) => lines[a.line]!.pieces.flatMap((p) => [runs[p.run]!.id, ...runs[p.run]!.covers])).flatMap((id) => [...around.partsOf(id)]));
    const skip = (t: Thing): boolean => inside.has(t.id) || spare(t);
    const top = new HangTop(around, body, { room, slab: !set.noSlab, beam: !set.noBeam, ...(set.side === undefined ? {} : { side: set.side }), skip, girder });
    const k = long / body.long;
    const seen = top.split(0, body.long);
    const under = barred(around, body, room, skip);
    const shut: Shut[] = [...seen.shut.map((x) => ({ ...x, from: x.from * k, to: x.to * k })), ...under.map((x): Shut => ({ why: 'body', id: x.id, from: Math.max(0, x.from * k), to: Math.min(long, x.to * k) })).filter((x) => x.to > x.from)];
    const open = arms.reduce<Stretch[]>((l, a) => both(l, moved((t) => toTie(a, t) - from, openOf(a.line))), [[0, long]]);
    const free = under.reduce<Stretch[]>((l, x) => cut(l, x.from * k, x.to * k), both(open, seen.free.map(([a, b]): Stretch => [a * k, b * k]))).filter(([a, b]) => b - a >= SLIM);
    // 모든 줄에 닿은 그려진 행거는 묶음의 것이다
    const held = fixed[arms[0]!.line]!.flatMap((f) => ((t) => (t >= 0 && t <= long && arms.every((a) => fixed[a.line]!.some((x) => x.id === f.id)) ? [{ t, id: f.id }] : []))(toTie(arms[0]!, f.t) - from));
    /** 끝에서 첫 행거까지: 함께 지나는 데보다 먼저 시작한 줄은 그 앞에 제 행거를 달 수 있으면 그것에 맡긴다 */
    const first = (e: 0 | 1): number => arms.reduce((m, a) => {
      const end = a.c > 0 === !e ? 0 : 1;
      const before = Math.max(0, e ? toTie(a, end ? lines[a.line]!.long : 0) - to : from - toTie(a, end ? lines[a.line]!.long : 0));
      const v = endsOf(a.line)[end] - before;
      return before < near + SLIM || v >= Math.max(near, endsOf(a.line)[end] / 2) ? Math.min(m, Math.max(0, v)) : m;
    }, Infinity);
    const parts = tieParts(seed, partsOf);
    // 저마다 앞에서 이어 온 줄은 첫 자리를 묶지 않는다: 그래도 간격 안에는 와야 한다
    const gap = parts.reduce((m, p) => Math.min(m, p.gap), Infinity);
    const ask = { long, parts, lead: [Math.min(gap, first(0)), Math.min(gap, first(1))] as const, fixed: held.map((h) => h.t) };
    const plan = placeHangs({ ...ask, free });
    const bare = placeHangs({ ...ask, free: open });
    const n = out.ties.length;
    const at = plan.at.map(({ t, fixed: own }, i): HangOne => {
      const spot = runAt(lines[arms.find((a) => !a.x0 && a.c === 1)!.line]!, t + from);
      const one: HangOne = { t: t + from, ...spot, at: along(body.at, [body.way[0] * body.flat, body.way[1] * body.flat, body.rise], t / k), tie: n };
      if (own) return { ...one, drawn: held.find((h) => Math.abs(h.t - t) < 1e-9)!.id };
      const rods = rodsAt(top, t / k);
      const was = plan.at.length === bare.at.length ? bare.at[i]! : undefined;
      const by = was && Math.abs(was.t - t) > 1e-3 ? shut.find((x) => was.t >= x.from - 1e-5 && was.t <= x.to + 1e-5) : undefined;
      return { ...one, rods, ...(by ? { moved: { by: t - was!.t, why: by.why, id: by.id } } : {}), ...(set.most !== undefined && rods.some((r) => r.high - r.low > set.most! + 1e-4) ? { far: true as const } : {}) };
    });
    out.ties.push({ ...seed, at, bar: body.left + body.right + 2 * room, gap, least: bare.at.length });
    for (const a of arms) {
      const [lo, hi] = moved((t) => toLine(a, t + from), [[0, long]])[0]!;
      tied.set(a.line, {
        from: Math.max(0, lo), to: Math.min(lines[a.line]!.long, hi), at: at.map((o) => ({ t: Math.max(0, Math.min(lines[a.line]!.long, toLine(a, o.t))), tie: n, ...(o.drawn ? { id: o.drawn } : {}) })),
        shut: shut.map((x) => ((s) => ({ ...x, from: s[0], to: s[1] }))(moved((t) => toLine(a, t + from), [[x.from, x.to]])[0]!)),
      });
    }
  }

  for (const [i, line] of lines.entries()) {
    if (!ready[i]) continue;
    if (brief.has(i)) {
      out.results.push({ line: i, at: [], gaps: [], least: 0, brief: true });
      continue;
    }
    yield;
    const tie = tied.get(i);
    let open = openOf(i);
    const shut: Shut[] = [];
    let free = open;
    if (!line.steep) {
      free = line.pieces.flatMap((p): Stretch[] => {
        if (tie && p.from >= tie.from - 1e-6 && p.to <= tie.to + 1e-6) return [];
        const own = topOf(line, p.run);
        const turn = ([a, b]: Stretch): Stretch => (p.flip ? [p.to - b, p.to - a] : [p.from + a, p.from + b]);
        for (const x of own.shut) ((s) => shut.push({ ...x, from: s[0], to: s[1] }))(turn([x.from, x.to]));
        return (p.flip ? [...own.free].reverse() : own.free).map(turn).flatMap(([a, b]) => clip(open, a, b));
      });
      // 맞댄 토막의 이음매를 넘어 이어진 데는 하나로
      free = free.reduce<[number, number][]>((l, [a, b]) => ((w) => (w && a - w[1] <= 1e-5 ? ((w[1] = b), l) : (l.push([a, b]), l)))(l.at(-1)), []);
    }
    if (tie) {
      // 함께 지나는 데에는 묶음의 행거만 둔다
      [open, free] = [open, free].map((l) => cut(l, tie.from, tie.to)) as [Stretch[], Stretch[]];
      shut.splice(0, shut.length, ...shut.flatMap((x) => cut([[x.from, x.to]], tie.from, tie.to).map(([a, b]) => ({ ...x, from: a, to: b }))), ...tie.shut);
    }
    free = free.filter(([a, b]) => b - a >= SLIM);
    const solo = fixed[i]!.filter((f) => !tie?.at.some((x) => x.id === f.id));
    const ask = { long: line.long, parts: partsOf(i), lead: endsOf(i), fixed: [...solo.map((f) => f.t), ...(tie?.at ?? []).map((x) => x.t)] };
    const plan = placeHangs({ ...ask, free });
    const bare = placeHangs({ ...ask, free: open });
    const at = plan.at.map(({ t, fixed: drawn_ }, n): HangOne => {
      const { run: r, s } = runAt(line, t);
      const one: HangOne = { t, run: r, s, at: posed(runs[r]!, s) };
      if (drawn_) return ((x, f) => (x && !(f && Math.abs(f.t - t) < Math.abs(x.t - t)) ? { ...one, tie: x.tie, ...(x.id ? { drawn: x.id } : {}) } : { ...one, drawn: f!.id }))(tie?.at.find((x) => Math.abs(x.t - t) < 1.1e-3), solo.find((x) => Math.abs(x.t - t) < 1.1e-3));
      if (line.steep) return one;
      const rods = rodsAt(topOf(line, r).top, s);
      const was = plan.at.length === bare.at.length ? bare.at[n]! : undefined;
      const by = was && Math.abs(was.t - t) > 1e-3 ? shut.find((x) => was.t >= x.from - 1e-5 && was.t <= x.to + 1e-5) : undefined;
      return { ...one, rods, ...(by ? { moved: { by: t - was!.t, why: by.why, id: by.id } } : {}), ...(set.most !== undefined && rods.some((r_) => r_.high - r_.low > set.most! + 1e-4) ? { far: true as const } : {}) };
    });
    out.results.push({
      line: i, at, least: bare.at.length,
      gaps: plan.voids.map((v): HangGap => ({ ...v, by: [...new Map(shut.filter((x) => x.to > v.from && x.from < v.to).sort((a, b) => b.to - b.from - a.to + a.from).map((x) => [`${x.why} ${x.id}`, { why: x.why, id: x.id }])).values()] })),
    });
  }
  if (set.loads?.length) out.loads = loadsOn(out);
  return out;
}

/** 행거가 어느 방 위에 있는지: 평면에서 그 방 안이고 방의 바닥이 밑에 있는 것 가운데 가장 가까운 것 */
export function roomAt({ rooms, plans }: HangSite, [x, y, z]: Readonly<V3>): RoomIn | undefined {
  let best: { room: RoomIn; base: number } | undefined;
  for (const room of rooms) {
    const box = room.shape?.bbox;
    if (!box || room.fact.outside || x < box[0]! || x > box[3]! || y < box[1]! || y > box[4]! || z < box[2]! || (best && best.base >= box[2]!) || (room.floor && z > box[5]! + 3)) continue;
    const own = plans.get(room.id) ?? plans.set(room.id, { base: box[2]!, cover: new Cover(shadowOf(room.shape!) satisfies Segs) }).get(room.id)!;
    if (own.cover.has(x, y)) best = { room, base: box[2]! };
  }
  return best?.room;
}
