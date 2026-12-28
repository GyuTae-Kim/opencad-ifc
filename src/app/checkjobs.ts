/**
 * 설계 점검표(97차)에 적을 값을 방과 계단마다 모은다(순수 — DOM 없음). 이미 재는 것은 다시 짓지 않고 부른다: 방의 바닥 넓이와 방을 두르는 문과 창(방 마감표 — roomgauge.ts), 문의 폭(창호표 — joinery.ts), 나가는 길(walkjobs.ts), 계단의 단과 폭과 머리 위(계단 상세도 — stairgauge.ts),
 * 건물의 외곽선(넓이의 표 — areajobs.ts). 새로 셈하는 것은 반자까지의 높이와 방에서 가장 좁은 데다(checkmath.ts). 한계는 checkbook.ts, 표는 checksheet.ts.
 *
 * - 값은 구간이다(checkbook.ts): 파일이 말하지 않아 모르는 만큼을 가장 작을 때와 클 때로 적고 까닭을 준다
 * - 창의 넓이: 개구부의 온 넓이에서 그 방의 벽면(지붕창이면 천장면)에 든 만큼이다. 두 방에 걸친 창은 방마다 제 몫만 든다. 유리는 거기에 파일에 적힌 유리의 몫(GlazingAreaFraction)을, 열리는 넓이는 창짝의 여는 방식에서 안 몫(src/ifc/model/joinery.ts)을 곱한다.
 *   적혀 있지 않은 창은 0에서 창 전체까지로 본다
 *   방의 형상이 윗바닥보다 낮은데 창이 그 위까지 올라갔으면, 방의 형상에 든 만큼에서 윗바닥까지 든 만큼으로 본다
 * - 어디로 난 창인지: 건너편에 다른 방이 있으면 밖이 아니다. 다만 그 방이 밖의 공간이라고 적혔거나(EXTERNAL), 사용자가 밖으로 볼 방(through — 발코니)으로 골랐거나, 창에 바깥 것이라고 적혔으면(IsExternal) 밖이다. 방이 없으면 창 너머의 자리가 층의 외곽선 밖이거나 안마당일 때 밖이다.
 *   외곽선 안인데 방이 없거나 외곽선을 모르면 모르는 것이고, 0에서 전체까지다. 지붕창은 위에 방이 없으면 밖이다
 * - 밖으로 난 문과 유리벽은 창이 아니지만 유리가 있을 수 있다. 가장 클 때에만 넣는다: 그것을 다 유리로 쳐도 모자라야 넘은 것이다
 *   바깥 것이라고 적힌 창이 두 방 사이에 있으면 어느 쪽이 밖인지 알 수 없어 두 방에서 모두 밖으로 본다
 * - 처마 · 옆 건물 · 붙박이장에 가린 것은 보지 않는다
 * - 반자 높이: 바닥의 곳마다 위에 있는 반자(IfcCovering CEILING) · 바닥판 · 지붕의 아랫면 가운데 가장 낮은 것까지다. 아무것도 없는 데는 방의 형상의 윗면까지다. 방의 형상이 그보다 낮으면 어느 쪽이 반자인지 모르므로 둘을 구간으로 준다: 반자를 그리지 않고 방만 반자까지 그린 파일도,
 *   방의 높이를 정해진 값으로 둔 파일도 있다. 방의 형상이 더 높으면 보지 않는다. 보는 반자보다 내려와 보이는 것만 따로 적는다. 바닥에서 0.3 m까지에 있는 면은 바닥에 놓인 것이다
 * - 방의 문: 나가는 길에서 그 방을 나설 때 지나는 문이다. 붙박이장이나 발코니의 문이 아니다. 길이 없으면 그 방의 문들 가운데 가장 좁은 것과 넓은 것의 구간이다
 * - 밖의 공간이라고 적힌 방은 점검하지 않는다
 * - 일의 양: 방마다 그 위에 걸친 면의 수, 창과 문마다 그 곁의 방과 벽의 수
 */
import type { ExpressId } from '../contracts';
import { namedIn, type CheckKind, type Range } from './checkbook';
import { lowest, nearby, rimOf, sheetsOf, tightest, type Piece, type Plane, type Sheet } from './checkmath';
import { shadowOf } from './areajobs';
import type { Counted } from './cutjobs';
import { soup } from './ductgauge';
import { pacer } from './dxf';
import type { Gauged, JoineryFloor } from './joinery';
import { areaOf as sizeOf, Cover, Mass, outlineOf, segsOf, type Segs } from './planarea';
import type { CutElement, Paced } from './plancut';
import { areaOf, clip, type Face, type RoomGauge, type RoomIn, type Shell } from './roomgauge';
import { boxOf, Shelf, type Box } from './shelf';
import type { StairIn } from './stairjobs';
import { valuesOf } from './stairlimits';
import { normalOf, sideOf } from './stairtops';
import { LANE, walkOut, type Funnel, type Gate, type WalkRoom, type WalkSite, type WalksFound } from './walkjobs';
import { partedAt, type P2 } from './walkmath';

export type V3 = [number, number, number];
/** 값이 구간이거나 없는 까닭 */
export type CheckWhy = 'bare' | 'side' | 'pane' | 'sash' | 'wall' | 'leaf' | 'top' | 'math' | 'broad' | 'doorless' | 'doors' | 'unwalked' | 'steps' | 'sole' | 'stuck' | 'ghost';
export interface Measure {
  v?: Range;
  why: CheckWhy[];
  /** 문이나 계단의 번호 */
  mark?: string;
  /** 나가는 데들과, 갈라진 길이 밖까지 모두 지나는 한 데(99차). 이름은 나가는 길의 표와 같다 */
  gates?: readonly Gate[];
  via?: Funnel;
  /** 그 자리: 이은 점들(장면 좌표) */
  spots: V3[][];
}
export interface CheckRow {
  id: ExpressId;
  /** 방이나 계단. 둘 다 없으면 층이다(98차) */
  room?: RoomIn;
  stair?: StairIn;
  floor: JoineryFloor | null;
  title: string;
  values: Partial<Record<CheckKind, Measure>>;
  /** 다른 방으로 나서 세지 않은 창의 넓이(m²), 바닥 넓이, 벽 없이 옆방과 트였는지, 위에 아무것도 없어 방의 형상으로 잰 데가 있는지 */
  inner?: number;
  area?: number;
  open?: true;
  bared?: true;
  walk?: WalkRoom;
}
export interface ChecksFound {
  rooms: CheckRow[];
  stairs: CheckRow[];
  /** 나가는 데가 있는 층들(98차) */
  floors: CheckRow[];
  /** 한 길로 본 폭(m — 98차) */
  lane: number;
  /** 밖의 공간이라고 적혀 뺀 방, 어느 방의 것인지 알 수 없는 창, 재지 못한 계단의 수 */
  outside: number;
  loose: number;
  blind: number;
  mute: readonly string[];
}

/** 바닥에 놓인 것으로 보는 높이, 방의 면에서 창 너머의 자리를 찾는 거리, 벽을 벗어나 더 나가는 거리(m) */
const LAID = 0.3;
const PAST = 1.5;
const CLEAR = 0.3;
/** 반자 높이가 다르다고 보는 차이(m) */
const APART = 1e-3;
const LOW = 0.1;
const WALL = /^Ifc(Wall|Column|CurtainWall)/;

interface Tri {
  tag: string;
  p: number[];
  top: number;
}
/** 요소의 아래를 보는 세모들(닫히지 않은 것은 모든 눕힌 세모) */
function undersides(el: CutElement, tag: string, out: Shelf<Tri>): void {
  const { P, T } = soup(el);
  const side = sideOf(P, T, el.meshes.every((m) => m.closed));
  for (let t = 0; t + 2 < T.length; t += 3) {
    const n = normalOf(P, T[t]!, T[t + 1]!, T[t + 2]!);
    if (Math.abs(n[2]) < 0.1 * Math.hypot(...n) || (side && n[2] * side > 0)) continue;
    const p = [0, 1, 2].flatMap((k) => [0, 1, 2].map((i) => P[T[t + k]! + i]!));
    out.add(boxOf([p[0]!, p[1]!, p[3]!, p[4]!, p[6]!, p[7]!]), { tag, p, top: Math.max(p[2]!, p[5]!, p[8]!) });
  }
}
/** 방의 형상에서 바닥과 윗면 */
function shapeOf(shape: CutElement, [ox, oy]: P2): { floors: Sheet[]; tops: Sheet[] } {
  const { P, T } = soup(shape);
  const side = sideOf(P, T, true) || 1;
  const list: { tag: string; p: number[] }[] = [];
  for (let t = 0; t + 2 < T.length; t += 3) {
    const n = normalOf(P, T[t]!, T[t + 1]!, T[t + 2]!);
    const up = (n[2] * side) / (Math.hypot(...n) || 1);
    if (up > -0.5 && up < 0.1) continue;
    list.push({ tag: up < 0 ? 'floor' : 'top', p: [0, 1, 2].flatMap((k) => ((i) => [P[i]! - ox, P[i + 1]! - oy, P[i + 2]!])(T[t + k]!)) });
  }
  const all = sheetsOf(list);
  return { floors: all.filter((s) => s.tag === 'floor'), tops: all.filter((s) => s.tag === 'top') };
}

interface Tall {
  low: Range;
  mean: Range;
  /** 가장 높은 데 */
  top: number;
  beam?: number;
  why: CheckWhy[];
  spots: V3[][];
  under?: V3[][];
  bared: boolean;
}
const least = (l: readonly Piece[]): Piece['low'] => l.reduce<Piece['low']>((m, p) => (p.low && (!m || p.low.h < m.h) ? p.low : m), undefined);
const at = (p: Plane, [x, y]: P2): number => p[0] * x + p[1] * y + p[2];
/** 방의 바닥에서 위의 면까지. walls는 방의 윤곽이 벽 속까지 갔을 때 뺄 벽의 자리(방의 좌표) */
function* tallOf(shape: CutElement, over: Shelf<Tri>, walls: ((o: P2) => Segs) | null): Paced<Tall | null> {
  const b = shape.bbox!;
  const o: P2 = [b[0]!, b[1]!];
  const { floors, tops } = shapeOf(shape, o);
  if (!floors.length) return null;
  const base = floors.reduce((m, s) => Math.min(m, s.P.reduce((n, v, i) => (i % 3 === 2 ? Math.min(n, v) : n), Infinity)), Infinity);
  const near = new Set<Tri>();
  over.some([b[0]!, b[1]!, b[3]!, b[4]!], (t) => (t.top > base + LAID && near.add(t), false));
  const all = sheetsOf([...near].map(({ tag, p }) => ({ tag, p: p.map((v, i) => (i % 3 === 0 ? v - o[0] : i % 3 === 1 ? v - o[1] : v)) })));
  const [above, beams] = [all.filter((s) => s.tag !== 'beam'), all.filter((s) => s.tag === 'beam')];
  const gone = walls?.(o) ?? [];
  const sum = [0, 1].map(() => ({ area: 0, bulk: 0, low: Infinity }));
  let bared = false;
  let peak = 0;
  let beam: { h: number; at: P2; z: number } | null = null;
  let spot: { h: number; at: P2; z: number } | null = null;
  for (const f of floors) {
    const rim = gone.length ? yield* outlineOf([rimOf(f), gone], (has) => has(0) && !has(1)) : rimOf(f);
    if (!rim) return null;
    if (!rim.length || sizeOf(rim) < 1e-3) continue;
    const got = yield* lowest(rim, f.plane, above);
    if (!got) return null;
    const pieces = [...got.pieces];
    if (got.rest.length && sizeOf(got.rest) > 1e-3) {
      const top = yield* lowest(got.rest, f.plane, tops);
      if (!top) return null;
      pieces.push(...top.pieces);
      bared ||= sizeOf(got.rest) > 0.01 * sizeOf(rim);
    }
    // 방의 형상이 더 낮은 데가 있으면 그것까지 넣은 것도
    const most = pieces.reduce((m, p) => Math.max(m, p.high), 0);
    peak = Math.max(peak, most);
    const cap = tops.reduce((m, s) => [0, 1, 2, 3].reduce((n, k) => ((p) => Math.min(n, at(s.plane, p) - at(f.plane, p)))([s.box[k & 1 ? 2 : 0], s.box[k & 2 ? 3 : 1]] as P2), m), Infinity);
    const both = got.pieces.length && cap < most - APART ? yield* lowest(rim, f.plane, [...above, ...tops]) : { pieces };
    if (!both) return null;
    for (const [k, l] of [pieces, both.pieces].entries()) {
      const own = least(l);
      for (const p of l) (sum[k]!.area += p.area), (sum[k]!.bulk += p.bulk);
      if (own && own.h < sum[k]!.low) {
        sum[k]!.low = own.h;
        if (!k) spot = { ...own, z: at(f.plane, own.at) };
      }
    }
    if (!beams.length) continue;
    const hung = yield* lowest(rim, f.plane, [...above, ...beams]);
    const own = hung && least(hung.pieces.filter((p) => p.tag === 'beam'));
    if (own && (!beam || own.h < beam.h)) beam = { ...own, z: at(f.plane, own.at) };
  }
  const [a, c] = sum as [(typeof sum)[number], (typeof sum)[number]];
  if (!(a.area > 0) || !Number.isFinite(a.low) || !Number.isFinite(c.low)) return null;
  const range = (p: number, q: number): Range => [Math.min(p, q), Math.max(p, q)];
  const post = (s: { h: number; at: P2; z: number }): V3[][] => ((x, y) => [[[x, y, s.z], [x, y, s.z + s.h]], [[x - 0.25, y, s.z + s.h], [x + 0.25, y, s.z + s.h]], [[x, y - 0.25, s.z + s.h], [x, y + 0.25, s.z + s.h]]] as V3[][])(s.at[0] + o[0], s.at[1] + o[1]);
  const [low, mean] = [range(a.low, c.low), range(a.bulk / a.area, c.bulk / c.area)];
  return { low, mean, top: peak, ...(beam ? { beam: beam.h, under: post(beam) } : {}), why: low[1] - low[0] > APART || mean[1] - mean[0] > APART ? ['top'] : [], spots: spot ? post(spot) : [], bared };
}

/** 창이나 문 하나가 방의 면에 든 것 */
interface Seen {
  id: ExpressId;
  one: Gauged;
  door: boolean;
  mark: string;
  face: Face;
  ring: P2[];
  area: number;
  row: CheckRow;
}
/** 건너편: 밖, 다른 방, 모름, 건물 안인데 방이 없는 데 */
type Side = 'out' | 'room' | 'blind' | 'inside';

/** 재는 셈. walks는 나가는 길 */
function* measured(found: { rooms: readonly RoomIn[]; gauges: ReadonlyMap<ExpressId, RoomGauge>; shells: ReadonlyMap<ExpressId, Shell> }, of: ReadonlyMap<ExpressId, { kind: { door: boolean; mark: string }; one: Gauged }>, over: Shelf<Tri>, site: WalkSite, walks: ReadonlyMap<ExpressId, WalkRoom>, through: string): Paced<{ rows: CheckRow[]; seen: Set<ExpressId> }> {
  // 벽과 기둥이 차지한 자리(나가는 길이 바닥의 높이마다 재어 둔 것)
  const hard = new Set(site.solids.flatMap(({ el, soft }) => (soft ? [] : [el.id])));
  const decks = new Map<number, Shelf<Mass>>();
  for (const [key, segs] of site.prints) {
    const [id, from] = key.split(' ').map(Number) as [number, number];
    if (!hard.has(id) || !segs.length) continue;
    const own = decks.get(from) ?? decks.set(from, new Shelf()).get(from)!;
    own.add(boxOf(segs), new Mass(segs));
  }
  const deckAt = (z: number) => [...decks].reduce<{ d: number; own: Shelf<Mass> | null }>((m, [from, own]) => ((d) => (d < m.d ? { d, own } : m))(Math.abs(from - LOW - z)), { d: 0.3, own: null }).own;
  /** 상자에 걸친 막는 것들(원점을 옮겨서) */
  const solidIn = (z: number, box: Box, o: P2 = [0, 0]): Segs => {
    const out: Segs = [];
    const seen = new Set<Mass>();
    deckAt(z)?.some(box, (segs) => {
      if (!seen.has(segs)) seen.add(segs), nearby(segs, box, out, o);
      return false;
    });
    return out;
  };
  /** 위에서 본 벽과 기둥: 문과 창의 위아래까지 온전하다 */
  const walls = new Shelf<{ el: CutElement; segs?: Mass }>();
  for (const { el } of site.solids) if (WALL.test(el.layer)) ((b) => walls.add([b[0]!, b[1]!, b[3]!, b[4]!], { el }))(el.bbox!);
  const wallsIn = (z: number, box: Box, o: P2): Segs => {
    const out: Segs = [];
    const own = new Set<{ el: CutElement; segs?: Mass }>();
    walls.some(box, (w) => (w.el.bbox![2]! < z + 1 && w.el.bbox![5]! > z + LAID && own.add(w), false));
    for (const w of own) nearby((w.segs ??= new Mass(shadowOf(w.el))), box, out, o);
    return out;
  };
  const doors = new Shelf<Segs>();
  for (const { c, u, n, half, deep } of site.doors) {
    const t = Math.min(0.5, Math.max(0.05, deep));
    const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([a, b]) => [c[0] + u[0] * half * a! + n[0] * t * b!, c[1] + u[1] * half * a! + n[1] * t * b!]);
    const segs = segsOf(ring);
    const own = sizeOf(segs) > 0 ? segs : segsOf([0, 3, 2, 1].flatMap((i) => [ring[i * 2]!, ring[i * 2 + 1]!]));
    doors.add(boxOf(own), own);
  }

  /** 문의 자리들(원점을 옮겨서) */
  const doorsIn = (box: Box, [ox, oy]: P2): Segs => {
    const own = new Set<Segs>();
    doors.some(box, (s) => (own.add(s), false));
    return [...own].flatMap((s) => s.map((v, i) => v - (i % 2 ? oy : ox)));
  };

  const rows: CheckRow[] = [];
  const outer = (r: RoomIn): boolean => !!r.fact.outside || namedIn(through, titleOf(r));
  const places = new Shelf<{ r: RoomIn; z: number; cover: Cover }>();
  const wins: Seen[] = [];
  for (const r of found.rooms) {
    yield;
    const row: CheckRow = { id: r.id, room: r, floor: r.floor, title: titleOf(r), values: {}, ...((w) => (w ? { walk: w } : {}))(walks.get(r.id)) };
    if (!r.fact.outside) rows.push(row);
    const shell = found.shells.get(r.id);
    if (!shell) continue;
    const floor: Segs = [];
    for (const t of shell.ground) for (const v of ((s) => (sizeOf(s) > 0 ? s : segsOf([...t].reverse().flat())))(segsOf(t.flat()))) floor.push(v);
    if (floor.length) places.add(boxOf(floor), { r, z: r.shape!.bbox![2]!, cover: new Cover(floor) });
    for (const face of shell.faces)
      for (const { ring, id, kind } of face.holes) {
        const known = id === undefined || !kind ? undefined : of.get(id);
        if (!known) continue;
        const area = face.tris.reduce((s, t) => s + Math.abs(areaOf(clip(ring, t))), 0);
        if (area > 1e-4) wins.push({ id: id!, one: known.one, door: known.kind.door, mark: known.kind.mark, face, ring, area, row });
      }
  }
  const doorBook = new Map<ExpressId, [ExpressId, Seen][]>();
  for (const w of wins) if (w.door) (doorBook.get(w.row.id) ?? doorBook.set(w.row.id, []).get(w.row.id)!).push([w.id, w]);
  // 위의 면까지의 높이
  const talls = new Map<CheckRow, Tall>();
  for (const row of rows) {
    const [shape, gauge] = [row.room!.shape, found.gauges.get(row.id)];
    if (!shape?.bbox || !gauge) continue;
    yield;
    const b = shape.bbox;
    const tall = yield* tallOf(shape, over, gauge.into ? (o) => wallsIn(b[2]!, [b[0]!, b[1]!, b[3]!, b[4]!], o) : null);
    if (tall) talls.set(row, tall);
  }
  /** 방의 형상이 윗바닥보다 낮아 창이 그 위까지 올라갔으면, 윗바닥까지 본 넓이 */
  const tallest = ({ face: f, ring, area, row }: Seen): number => {
    const tall = talls.get(row);
    if (!tall?.why.length || Math.abs(f.n[2]) > 0.01) return area;
    const u = f.tris.reduce<[number, number]>((m, t) => t.reduce((n, p) => [Math.min(n[0], p[0]), Math.max(n[1], p[0])], m), [Infinity, -Infinity]);
    const [lo, hi] = [f.z[0], row.room!.shape!.bbox![2]! + tall.top].map((z) => (z - f.n[2] * f.at) / f.v[2]) as [number, number];
    return Math.max(area, Math.abs(areaOf(clip(ring, [[u[0], lo], [u[1], lo], [u[1], hi], [u[0], hi]]))));
  };
  // 어디로 났는지
  const facing = new Map<ExpressId, Seen[]>();
  for (const w of wins) facing.get(w.id)?.push(w) ?? facing.set(w.id, [w]);
  const spotOf = ({ face: { u, v, n, at: d } }: Seen, [x, y]: P2): V3 => [0, 1, 2].map((k) => u[k]! * x + v[k]! * y + n[k]! * d) as V3;
  /** 층의 외곽선과 안마당 */
  const outlines = new Map<WalkSite['rims'][number], [Cover[], Cover[]]>();
  const rimsOf = (rim: WalkSite['rims'][number]): [Cover[], Cover[]] => {
    const cover = (p: readonly number[]): Cover => new Cover(((s) => (sizeOf(s) > 0 ? s : segsOf(p.map((_, i) => p[p.length - 2 - (i - (i % 2)) + (i % 2)]!))))(segsOf(p)));
    return outlines.get(rim) ?? outlines.set(rim, [rim.outer.map(cover), rim.yards.map(cover)]).get(rim)!;
  };
  const sideAt = (w: Seen): Side => {
    const { n } = w.face;
    const back = facing.get(w.id)!.filter((o) => o.face.n[0] * n[0] + o.face.n[1] * n[1] + o.face.n[2] * n[2] < 0);
    const told = w.one.said.outer === true;
    if (back.length) return told || back.every((o) => outer(o.row.room!)) ? 'out' : 'room';
    const flat = Math.hypot(n[0], n[1]);
    // 지붕창: 위에 방이 없다
    if (flat < 0.7) return 'out';
    const mid = spotOf(w, [0, 1].map((k) => w.ring.reduce((s, p) => s + p[k]!, 0) / w.ring.length) as P2);
    const z = w.row.room!.shape!.bbox![2]!;
    const solid = new Cover(solidIn(z, [mid[0] - PAST, mid[1] - PAST, mid[0] + PAST, mid[1] + PAST]));
    let t = 0.05;
    while (t < PAST && solid.has(mid[0] + (n[0] / flat) * t, mid[1] + (n[1] / flat) * t)) t += 0.05;
    const [x, y] = [mid[0] + (n[0] / flat) * (t + CLEAR), mid[1] + (n[1] / flat) * (t + CLEAR)];
    let there: RoomIn | null = null;
    places.some([x, y, x, y], (p) => Math.abs(p.z - z) < 1.5 && p.r !== w.row.room && p.cover.has(x, y) && ((there = p.r), true));
    if (there) return told || outer(there) ? 'out' : 'room';
    if (told) return 'out';
    const house = w.row.floor?.house ?? '';
    const rim = site.rims.filter((r) => !r.floor.house || r.floor.house === house).sort((a, b) => Math.abs(a.floor.z - z) - Math.abs(b.floor.z - z))[0];
    if (!rim || Math.abs(rim.floor.z - z) >= 1) return 'blind';
    const [outside, yards] = rimsOf(rim);
    return yards.some((c) => c.has(x, y)) || !outside.some((c) => c.has(x, y)) ? 'out' : 'inside';
  };
  const lit = new Map<CheckRow, { lo: Record<'light' | 'glass' | 'air', number>; hi: Record<'light' | 'glass' | 'air', number>; why: Set<CheckWhy>[]; spots: V3[][] }>();
  const KEYS = ['light', 'glass', 'air'] as const;
  for (const w of wins) {
    const own = lit.get(w.row) ?? { lo: { light: 0, glass: 0, air: 0 }, hi: { light: 0, glass: 0, air: 0 }, why: KEYS.map(() => new Set<CheckWhy>()), spots: [] };
    lit.set(w.row, own);
    const side = sideAt(w);
    const { glazed, opens } = w.one.said;
    if (side === 'room') {
      if (!w.door) w.row.inner = (w.row.inner ?? 0) + w.area;
      continue;
    }
    if (w.door) {
      // 건물 안의 모르는 데로 난 문은 빛이 들지 않는다
      if (side === 'inside' || glazed === 0) {
        if (side !== 'inside') (own.hi.air += w.area), own.why[2]!.add('leaf');
        continue;
      }
      for (const [k, key] of KEYS.entries()) (own.hi[key] += w.area * (key === 'air' ? 1 : (glazed ?? 1))), own.why[k]!.add('leaf');
      continue;
    }
    const sure = side === 'out';
    const most = tallest(w);
    const share: Record<(typeof KEYS)[number], readonly [number, number]> = { light: [1, 1], glass: glazed === undefined ? [0, 1] : [glazed, glazed], air: opens ?? [0, 1] };
    for (const [k, key] of KEYS.entries()) {
      const [least, full] = share[key];
      if (sure) own.lo[key] += w.area * least;
      own.hi[key] += most * full;
      if (most > w.area + 1e-4) own.why[k]!.add('top');
      if (!sure) own.why[k]!.add('side');
      if (full - least > 1e-9) own.why[k]!.add(key === 'glass' ? 'pane' : 'sash');
    }
    own.spots.push([...w.ring, w.ring[0]!].map((p) => spotOf(w, p)));
  }

  const doorAt = new Map(site.doors.map((d) => [d.id, d]));
  for (const row of rows) {
    yield;
    const r = row.room!;
    const [gauge, walk] = [found.gauges.get(r.id), row.walk];
    const { values } = row;
    const none = (why: CheckWhy): Measure => ({ why: [why], spots: [] });
    if (!gauge || !r.shape?.bbox) {
      for (const key of ['light', 'glass', 'air', 'low', 'mean', 'door', 'wide', 'long', 'way', 'ways', 'alone', 'pass', 'out'] as const) values[key] = none('bare');
      continue;
    }
    row.area = gauge.floor;
    if (gauge.open > 0) row.open = true;
    // 창
    const own = lit.get(row);
    for (const [k, key] of KEYS.entries()) {
      const why = [...(own?.why[k] ?? [])];
      if (gauge.glass > 1e-3) why.push('wall');
      const [lo, hi] = [own?.lo[key] ?? 0, (own?.hi[key] ?? 0) + gauge.glass];
      values[key] = gauge.floor > 0 ? { v: [lo / gauge.floor, hi / gauge.floor], why: hi - lo > 1e-6 ? why : [], spots: own?.spots ?? [] } : none('bare');
    }
    // 높이
    const box = r.shape.bbox;
    const plan: Box = [box[0]!, box[1]!, box[3]!, box[4]!];
    const tall = talls.get(row);
    values.low = tall ? { v: tall.low, why: tall.why, spots: tall.spots } : none('math');
    values.mean = tall ? { v: tall.mean, why: tall.why, spots: tall.spots } : none('math');
    if (tall?.beam !== undefined) values.beam = { v: [tall.beam, tall.beam], why: [], spots: tall.under! };
    if (tall?.bared) row.bared = true;
    // 폭
    const o: P2 = [plan[0], plan[1]];
    const floor: Segs = [];
    for (const f of shapeOf(r.shape, o).floors) for (const v of rimOf(f)) floor.push(v);
    const solid = solidIn(box[2]!, [plan[0] - 0.1, plan[1] - 0.1, plan[2] + 0.1, plan[3] + 0.1], o);
    const free = solid.length ? yield* outlineOf([floor, solid], (has) => has(0) && !has(1)) : floor;
    const neck = free?.length ? yield* tightest(free, gauge.walled ? new Cover([...solid, ...doorsIn([plan[0] - 0.5, plan[1] - 0.5, plan[2] + 0.5, plan[3] + 0.5], o)]) : null) : null;
    const z = box[2]! + 0.1;
    values.wide = neck ? { v: [neck.w, neck.w], why: [], spots: [[[...neck.a, z], [...neck.b, z]].map(([x, y, h]): V3 => [x! + o[0], y! + o[1], h!])] } : none(free ? 'broad' : 'math');
    // 문과 길
    const mine = new Map(doorBook.get(r.id));
    const line = (id: ExpressId): V3[][] => ((d) => (d ? [[[d.c[0] - d.u[0] * d.half, d.c[1] - d.u[1] * d.half, z], [d.c[0] + d.u[0] * d.half, d.c[1] + d.u[1] * d.half, z]]] : []))(doorAt.get(id));
    const first = walk?.first?.doors[0];
    if (first && mine.has(first.id)) values.door = { v: [first.w, first.w], why: [], mark: first.mark, spots: line(first.id) };
    else if (!mine.size || walk?.first) values.door = none('doorless');
    else {
      const all = [...mine.values()].sort((a, b) => a.one.w - b.one.w);
      const [a, b] = [all[0]!, all.at(-1)!];
      values.door = { v: [a.one.w, b.one.w], why: b.one.w - a.one.w > 5e-4 ? ['doors'] : [], mark: [...new Set([a.mark, b.mark])].join(' ~ '), spots: line(a.id) };
    }
    const way = walk?.first;
    const thin = way?.doors.reduce<(typeof way.doors)[number] | null>((m, d) => (!m || d.w < m.w ? d : m), null);
    const maybe: CheckWhy[] = walk?.maybe ? ['ghost'] : [];
    values.long = way ? { v: [way.long, way.long], why: maybe, gates: [way.gate], spots: [way.points.map((p, i): V3 => [...p, way.heights[i]! + 0.08])] } : none('unwalked');
    // 두 길과 막다른 데와 밖까지(98차 — walkforks.ts)
    const lines = (points: readonly P2[], h: number): V3[][] => [points.map((p): V3 => [...p, h + 0.08])];
    const exact = (v: number, spots: V3[][], why: CheckWhy[] = [], mark?: string): Measure => ({ v: [v, v], why, spots, ...(mark ? { mark } : {}) });
    if (way && walk) {
      const sole: CheckWhy[] = [...(walk.ways === 1 ? ['sole' as const] : []), ...maybe];
      const { alone = 0, dead, through = [], out } = walk;
      // 계단실은 이미 나가는 데라 두 길을 점검하지 않는다
      if (walk.ways) {
        values.ways = { ...exact(walk.ways, values.long.spots, sole), ...(walk.via ? { via: walk.via } : {}) };
        values.alone = exact(alone, lines(partedAt(way.points, alone)[0], way.heights[0]!), sole);
      }
      values.pass = exact(through.length, values.long.spots);
      if (dead) values.dead = exact(dead.long, lines(dead.points, dead.z));
      // 드나드는 층의 방은 나가는 데가 밖이다
      values.out = out ? exact(out.long, values.long.spots, [], out.marks.join(' · ')) : way.gate.door ? exact(way.long, values.long.spots) : none('stuck');
    } else for (const key of ['ways', 'alone', 'pass', 'out'] as const) values[key] = none('unwalked');
    values.way = way ? (thin ? { v: [thin.w, thin.w], why: [], mark: thin.mark, spots: line(thin.id) } : none('doorless')) : none('unwalked');
  }
  return { rows, seen: new Set(wins.filter((w) => !w.door).map((w) => w.id)) };
}

/** 층의 두 나가는 데의 사이(98차). 나가는 데가 없는 층은 적지 않는다 */
function floorRow({ floor, rooms, apart }: WalksFound['floors'][number]): CheckRow[] {
  if (!apart) return [];
  const { a, b, long, span, points } = apart;
  return [{ id: rooms[0]!.room.id, floor, title: floor.name, values: { apart: b && span > 0 ? { v: [long / span, long / span], why: [], gates: [a, b], ...(apart.via ? { via: apart.via } : {}), spots: [points.map((p): V3 => [...p, floor.z + 0.1])] } : { why: ['sole'], gates: [a], spots: [] } } }];
}
const titleOf = ({ fact: { number, name } }: RoomIn): string => [number, name === number ? '' : name].filter(Boolean).join(' ');

/** 계단의 값들: 오르는 길 가운데 가장 나쁜 데 */
function stairRow(s: StairIn): CheckRow {
  const row: CheckRow = { id: s.id, stair: s, floor: s.floor, title: [s.mark, s.name].filter(Boolean).join(' '), values: {} };
  for (const [kind, key, most] of [['rise', 'rise', true], ['going', 'going', false], ['tread', 'wide', false], ['head', 'head', false]] as const) {
    // 경사로에는 단이 없다
    if (s.ramp && (kind === 'rise' || kind === 'going')) continue;
    const all = s.gauge.runs.flatMap((run) => valuesOf(run)[key].map((x) => ({ ...x, run })));
    if (!all.length) {
      if (!s.gauge.runs.length) row.values[kind] = { why: ['steps'], spots: [] };
      continue;
    }
    const worst = all.reduce((m, x) => ((most ? x.v > m.v : x.v < m.v) ? x : m));
    const i = Math.min(worst.at, worst.run.treads.length) - 1;
    const [nose, tread] = [worst.run.noses[i], worst.run.treads[i]];
    row.values[kind] = { v: [worst.v, worst.v], why: [], mark: s.mark, spots: nose && tread ? [[[...nose.p, tread.z + 0.02], [...nose.q, tread.z + 0.02]]] : [] };
  }
  return row;
}

/** 처음 연 파일과 보이는 겹친 파일의 방과 계단을 모두 잰다. 표들처럼 숨기기 · 격리와 상관없다. 그만두었거나 처음 연 파일의 해석이 멈췄으면 null */
export async function checksIn(stopped: () => boolean, counted: Counted, through: string, bare: boolean): Promise<ChecksFound | null> {
  const got = await counted.shelled(stopped);
  if (!got || stopped()) return null;
  const { found, around } = got;
  const stairs = await counted.stairs(stopped);
  const site = await counted.walks(stopped);
  if (stopped() || !site) return null;
  const decks = await counted.decks(stopped);
  const run = pacer(() => !stopped());
  const walks = !found.rooms.length ? null : bare ? await run(walkOut(site, { off: 0, furniture: false, picked: new Map() })) : ((await counted.routes(stopped))?.found ?? null);
  if (stopped() || (found.rooms.length && !walks)) return null;
  const over = new Shelf<Tri>();
  for (const e of around.all) {
    const deck = decks?.owner.get(e.id);
    const role = deck === undefined ? undefined : decks!.survey.of.get(deck)?.role;
    const tag = role === 'ceiling' ? 'ceiling' : role ? 'slab' : e.layer === 'IfcBeam' ? 'beam' : '';
    if (tag && e.bbox && !e.empty) undersides(e, tag, over);
  }
  const made = await run(measured({ rooms: found.rooms, gauges: found.gauges, shells: around.shells }, found.survey.of, over, site, new Map(walks?.rooms.map((r) => [r.room.id, r])), through));
  if (!made) return null;
  const windows = [...found.survey.of].filter(([, x]) => !x.kind.door);
  const order = new Intl.Collator('en', { numeric: true });
  const rank = (a: CheckRow, b: CheckRow): number => (a.floor?.house ?? '').localeCompare(b.floor?.house ?? '') || (a.floor?.z ?? 0) - (b.floor?.z ?? 0) || order.compare(a.title, b.title) || a.id - b.id;
  return {
    rooms: made.rows.sort(rank),
    stairs: (stairs?.stairs ?? []).map(stairRow),
    floors: (walks?.floors ?? []).flatMap(floorRow),
    lane: walks?.lane ?? LANE,
    outside: found.rooms.length - made.rows.length,
    loose: windows.filter(([id]) => !made.seen.has(id)).length,
    blind: (stairs?.stairs ?? []).filter((s) => !s.gauge.runs.length).length,
    mute: [...new Set([...found.mute, ...site.mute, ...(decks?.mute ?? [])])],
  };
}
