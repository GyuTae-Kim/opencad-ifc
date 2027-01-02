/**
 * 천장이 높은 방의 안쪽 비계(132차, 순수 — DOM 없음): 사용자가 고른 방에서, 바닥의 곳마다 위에 있는 천장이나 바닥판까지의 높이를 재어(설계 점검표의 반자 높이와 같은 셈 — checkmath.ts) 방을 가득 채우면 부피를, 벽을 따라 두 줄로 세우면 길이와 넓이를 낸다. 날은 scafdays.ts, 표와 그림은 scafdaysheet.ts.
 *
 * - 어느 방에 어떤 꼴로 세우는지는 사람이 고른다. 앱은 정하지 않는다
 * - 발판의 높이는 곳마다 천장까지의 높이에서 넣은 「비울 높이」를 뺀 것이다. 그것이 비었으면 셈하지 않는다
 * - 가득 채운 것: 발판의 높이를 바닥에 걸쳐 모은 부피다. 기운 천장은 기운 대로다. 벽에서 떼는 몫은 빼지 않는다
 * - 벽을 따라 선 것: 벽에서 넣은 거리만큼 떨어진 두 줄에서, 벽에서 먼 줄의 길이 × 칸마다 가장 높은 발판의 높이다(바깥 비계와 같은 줄이다). 홀로 선 기둥의 둘레에는 세우지 않는다. 벽 없이 트인 변에도 세우는 것으로 보고 그 길이를 말한다
 * - 위에 아무것도 없는 데는 방의 형상의 윗면까지다. 두 층이 트인 방은 위층의 바닥판에 난 개구부를 지나 그 위의 천장까지다. 보에 걸리는 것은 보지 않는다
 * - 일의 양: 방마다 그 위에 걸친 면의 수 × 둘레의 칸의 수
 */
import type { ExpressId } from '../contracts';
import { LAID, shapeOf, titleOf, type Tri, undersides } from './checkjobs';
import { namedIn, plain } from './checkbook';
import { lowest, type Piece, type Plane, rimOf, sheetsOf } from './checkmath';
import type { Counted } from './cutjobs';
import { pacer } from './dxf';
import type { JoineryFloor } from './joinery';
import { areaOf, Cover, outlineOf, type Segs, segsOf } from './planarea';
import type { Paced } from './plancut';
import type { RoomIn } from './roomgauge';
import type { RoomWay, ScafRoomRow, ScafSet } from './scafbook';
import { dayIn, type Span, union } from './scafdays';
import { EVEN, loopsOf, on, type P2, sidesOf } from './scafgauge';
import type { ScafSite } from './scafjobs';
import { Shelf } from './shelf';

/** 세우지 않는 까닭: 비울 높이보다 낮은 방 · 두 줄을 놓을 사이가 없음 · 형상이 없거나 재지 못함 */
export type RoomWhy = 'low' | 'narrow' | 'shape';
export interface ScafRoom {
  id: ExpressId;
  title: string;
  floor: JoineryFloor | null;
  way: RoomWay;
  /** 서 있는 날들(같은 방을 여러 줄로 넣으면 모두 더한 것). blank면 세우는 날이 빈 줄이 있다 */
  spans: Span[];
  blank?: true;
  why?: RoomWhy;
  /** 바닥의 넓이와, 바닥에서 천장까지 가장 낮은 데와 높은 데 */
  size: number;
  low: number;
  high: number;
  /** 단의 수(가장 높은 데) */
  lifts: number;
  /** 가득 채운 부피 */
  bulk?: number;
  /** 벽에서 먼 줄의 길이와 넓이 */
  long?: number;
  face?: number;
  /** 벽 없이 트인 변의 길이 */
  open: number;
  /** 위에 아무것도 없어 방의 형상으로 잰 데가 있다 */
  bared: boolean;
  /** 바닥과 발판의 높이(장면 m), 세우는 데의 둘레 */
  base: number;
  top: number;
  rings: P2[][];
}
export interface ScafRooms {
  rooms: ScafRoom[];
  /** 맞는 방이 없는 줄들, 넣은 높이보다 낮아 뺀 방의 수 */
  idle: string[];
  shy: number;
  /** 비울 높이가 비었다 */
  lack?: true;
}
const at = (p: Plane, [x, y]: Readonly<P2>): number => p[0] * x + p[1] * y + p[2];
/** 도형에서 평면의 높이를 모은 것 */
function gathered(segs: Segs, [a, b, c]: Plane): number {
  let [area, mx, my] = [0, 0, 0];
  for (let i = 0; i + 3 < segs.length; i += 4) {
    const [x0, y0, x1, y1] = [segs[i]!, segs[i + 1]!, segs[i + 2]!, segs[i + 3]!];
    const k = x0 * y1 - x1 * y0;
    area += k / 2;
    mx += ((x0 + x1) * k) / 6;
    my += ((y0 + y1) * k) / 6;
  }
  return a * mx + b * my + c * area;
}
/** 조각 하나에서 높이 work를 넘는 데의 부피 */
function* bulkOver(segs: Segs, plane: Plane, work: number): Paced<number | null> {
  const over: Plane = [plane[0], plane[1], plane[2] - work];
  const hs = Array.from({ length: segs.length / 2 }, (_, i) => at(over, [segs[i * 2]!, segs[i * 2 + 1]!]));
  const [low, high] = [hs.reduce((m, v) => Math.min(m, v), Infinity), hs.reduce((m, v) => Math.max(m, v), -Infinity)];
  if (high <= 0) return 0;
  if (low >= 0) return gathered(segs, over);
  // 높이가 꼭 work인 선에서 오르는 쪽만
  const k = Math.hypot(over[0], over[1]);
  const u: P2 = [over[0] / k, over[1] / k];
  const foot: P2 = [segs[0]! - u[0] * (hs[0]! / k), segs[1]! - u[1] * (hs[0]! / k)];
  const far = segs.reduce((m, v, i) => Math.max(m, Math.abs(v - foot[i % 2]!)), 1) * 3;
  const quad = segsOf([...on(foot, [u[1], 0 - u[0]], far), ...on(on(foot, [u[1], 0 - u[0]], far), u, far), ...on(on(foot, [0 - u[1], u[0]], far), u, far), ...on(foot, [0 - u[1], u[0]], far)]);
  const part = yield* outlineOf([segs, quad], (has) => has(0) && has(1));
  return part && gathered(part, over);
}
/** 둘레에서 안으로 d만큼 들어간 것 */
function* inset(region: Segs, d: number, bay: number): Paced<Segs | null> {
  if (!(d > 0)) return region;
  const bands: Segs = [];
  for (const s of sidesOf(loopsOf(region), bay)) ((a, b) => segsOf([...a, ...b, ...on(b, s.n, 0 - d), ...on(a, s.n, 0 - d)], bands))(on(s.a, s.u, 0 - d), on(s.b, s.u, d));
  return yield* outlineOf([region, bands], (has) => has(0) && !has(1));
}
const turnOf = (ring: readonly P2[]): number => ring.reduce((m, p, i) => ((q) => m + p[0] * q[1] - p[1] * q[0])(ring[(i + 1) % ring.length]!), 0);

/** 방 하나 */
function* roomOf(r: RoomIn, way: RoomWay, over: Shelf<Tri>, { work = 0, lift = 0, bay = 0, gap = 0, deep = 0 }: ScafSet, open: number): Paced<ScafRoom> {
  const out: ScafRoom = { id: r.id, title: titleOf(r), floor: r.floor, way, size: 0, low: Infinity, high: 0, lifts: 0, open, spans: [], bared: false, base: r.floor?.z ?? 0, top: 0, rings: [] };
  const b = r.shape?.bbox;
  if (!r.shape || !b) return { ...out, why: 'shape' };
  const o: P2 = [b[0]!, b[1]!];
  const { floors, tops } = shapeOf(r.shape, o);
  const base = floors.reduce((m, s) => s.P.reduce((n, v, i) => (i % 3 === 2 ? Math.min(n, v) : n), m), Infinity);
  if (!Number.isFinite(base)) return { ...out, why: 'shape' };
  const near = new Set<Tri>();
  over.some([b[0]!, b[1]!, b[3]!, b[4]!], (t) => (t.top > base + LAID && near.add(t), false));
  const above = sheetsOf([...near].map(({ tag, p }) => ({ tag, p: p.map((v, i) => (i % 3 === 0 ? v - o[0] : i % 3 === 1 ? v - o[1] : v)) })));
  const pieces: { piece: Piece; plane: Plane }[] = [];
  const all: Segs = [];
  for (const f of floors) {
    const rim = rimOf(f);
    if (areaOf(rim) < 1e-3) continue;
    const got = yield* lowest(rim, f.plane, above, true);
    const rest = got && got.rest.length && areaOf(got.rest) > 1e-3 ? yield* lowest(got.rest, f.plane, tops, true) : { pieces: [] };
    if (!got || !rest) return { ...out, why: 'shape' };
    out.size += areaOf(rim);
    out.bared ||= rest.pieces.length > 0 && areaOf(got.rest) > 0.01 * areaOf(rim);
    for (const piece of [...got.pieces, ...rest.pieces]) pieces.push({ piece, plane: [piece.plane![0] - f.plane[0], piece.plane![1] - f.plane[1], piece.plane![2] - f.plane[2]] });
    for (const v of rim) all.push(v);
  }
  if (!pieces.length) return { ...out, why: 'shape' };
  for (const { piece } of pieces) ((out.high = Math.max(out.high, piece.high)), piece.low && (out.low = Math.min(out.low, piece.low.h)));
  out.low = Math.min(out.low, out.high);
  out.base = base;
  out.top = base + out.high - work;
  const shown = (segs: Segs): P2[][] => loopsOf(segs).map((l) => l.map(([x, y]): P2 => [x + o[0], y + o[1]]));
  const region = yield* outlineOf([all], (has) => has(0));
  if (!region) return { ...out, why: 'shape' };
  out.rings = shown(region);
  if (!(out.high - work > EVEN)) return { ...out, why: 'low' };
  out.lifts = Math.ceil((out.high - work - EVEN) / lift);
  if (way === 'full') {
    out.bulk = 0;
    for (const { piece, plane } of pieces) {
      const v = yield* bulkOver(piece.segs!, plane, work);
      if (v === null) return { ...out, why: 'shape' };
      out.bulk += v;
    }
    return out;
  }
  const row = yield* inset(region, gap + deep, bay);
  if (!row) return { ...out, why: 'shape' };
  const rings = loopsOf(row).filter((l) => turnOf(l) > 0);
  if (!rings.length) return { ...out, why: 'narrow' };
  const covers = pieces.map(({ piece, plane }) => ({ has: new Cover(piece.segs!), plane }));
  const highAt = (p: P2): number => covers.reduce((m, c) => (c.has.has(...p) ? Math.max(m, at(c.plane, p)) : m), -Infinity);
  [out.long, out.face, out.lifts] = [0, 0, 0];
  for (const s of sidesOf(rings, bay)) {
    yield;
    const n = Math.max(1, Math.ceil(s.l / bay - EVEN));
    for (let i = 0; i < n; i++) {
      // 칸의 두 줄에서 가장 높은 데. 천장이 바뀌는 선에 꼭 놓인 점은 1 mm 비켜 높은 쪽을 본다
      const hs = [0.001, 0.25, 0.5, 0.75, 0.999].flatMap((k) => [0, deep].flatMap((back) => ((p) => [p, ...[[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => on(p, s.u, a! * EVEN, s.n, b! * EVEN))])(on(s.a, s.u, (s.l * (i + k)) / n, s.n, back)))).map(highAt).filter(Number.isFinite);
      const h = (hs.length ? hs.reduce((m, v) => Math.max(m, v)) : out.high) - work;
      if (!(h > EVEN)) continue;
      out.long += s.l / n;
      out.face += (s.l / n) * h;
      out.lifts = Math.max(out.lifts, Math.ceil((h - EVEN) / lift));
    }
  }
  return { ...out, rings: shown(row) };
}
/** 넣은 줄마다 방을 찾아 잰다. 그만두었으면 null */
export async function scafRooms(counted: Counted, { around }: ScafSite, set: ScafSet, stopped: () => boolean): Promise<ScafRooms | null> {
  const rows = set.rooms ?? [];
  const out: ScafRooms = { rooms: [], idle: [], shy: 0 };
  if (!rows.length) return out;
  if (set.work === undefined) return { ...out, lack: true };
  const got = await counted.shelled(stopped);
  const decks = got && (await counted.decks(stopped));
  if (!got || !decks || stopped()) return null;
  const over = new Shelf<Tri>();
  for (const e of got.around.all) {
    const deck = decks.owner.get(e.id);
    const role = deck === undefined ? undefined : decks.survey.of.get(deck)?.role;
    if (!role || !e.bbox || e.empty || (set.skip && ((w) => namedIn(set.skip, [w.name, w.cls].join(' ')))(around.whom(e.id)))) continue;
    undersides(e, role === 'ceiling' ? 'ceiling' : 'slab', over);
  }
  const fits = (r: ScafRoomRow, x: RoomIn): boolean => plain(r.rooms) === '*' || namedIn(r.rooms, [titleOf(x), x.floor?.name ?? ''].join(' '));
  const run = pacer(() => !stopped());
  for (const row of rows) {
    const [from, to] = [dayIn(row.from), dayIn(row.to)];
    const date = (r: ScafRoom): void => void (from === undefined ? (r.blank = true) : (r.spans = union([...r.spans, [from, to ?? Infinity]])));
    let n = 0;
    for (const x of got.found.rooms) {
      if (x.fact.outside || !fits(row, x)) continue;
      n++;
      // 같은 방을 같은 꼴로 두 번 적으면 날만 더한다
      const known = out.rooms.find((r) => r.id === x.id && r.way === row.way);
      if (known) {
        date(known);
        continue;
      }
      const one = await run(roomOf(x, row.way, over, set, got.found.gauges.get(x.id)?.open ?? 0));
      if (!one) return null;
      if (set.tall !== undefined && one.why !== 'shape' && !(one.high > set.tall + EVEN)) {
        out.shy++;
        continue;
      }
      date(one);
      out.rooms.push(one);
    }
    if (!n) out.idle.push(row.rooms);
  }
  return out;
}
