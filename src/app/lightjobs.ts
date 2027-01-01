/**
 * 방마다 창의 넓이와 열리는 넓이(125차, 순수 — DOM 없음). 방의 바닥 넓이와 방의 면에 난 문과 창은 방 마감표(roomgauge.ts)가, 그 너머가 밖인지는 outlooks.ts가(설계 점검표와 나눠 쓴다), 창짝의 갈래마다의 몫은 워커(src/ifc/model/windowshare.ts)가 준다. 넣은 값은 lightbook.ts, 표와 그림은 lightsheet.ts.
 *
 * - 값은 구간이다: 파일이 말하지 않아 모르는 만큼을 가장 작을 때와 클 때로 둔다. 가장 작을 때도 바라는 몫을 넘어야 됐다고 하고, 가장 클 때도 모자라야 모자라다고 한다. 그 사이면 모르는 것이고 무엇이 비었는지 준다
 * - 빛 드는 넓이: 잴 넓이(개구부 · 창틀의 바깥 · 유리만)에서 그 방의 면에 든 만큼이다. 바닥에서 넣은 높이까지는 빼고, 천창이면 넣은 몫을 곱한다. 바닥은 그 벽면의 밑이다. 기운 벽은 천창이 아니다: 지붕창은 누운 면에 난 것이다
 *   방을 벽의 가운데 선까지 그렸으면 벽 두께에 가린 띠는 뺀다: 유리벽과 두 방에 걸친 창에서 그 띠까지 창으로 세면 실제보다 크다
 * - 유리: 따로 적은 몫, 파일에 적힌 몫(GlazingAreaFraction — 창틀의 바깥에 견준 것), 비치는 그물을 면에 비춘 것(막힌 틀에 가린 데는 뺀다)의 차례다. 비치는 그물과 막힌 그물이 함께 있을 때만 잰다: 색이 없는 창은 온 창이 비치는 기본색이라 가를 수 없다
 * - 열리는 넓이: 창틀의 바깥(잴 넓이가 개구부면 개구부)에 창짝의 갈래마다의 몫과 사람이 넣은 몫을 곱한 것이다. 미닫이는 곁의 짝에 겹쳐 빌 수 있는 만큼을 넘지 않는다. 붙박이는 0이다. 여는 법이 적히지 않은 짝은 0에서 그 짝 전체까지다.
 *   두 방에 걸친 창에 붙박이와 여는 짝이 섞였으면 여는 짝이 어느 방 쪽인지 몰라, 모두 다른 방 쪽일 때에서 모두 이 방 쪽일 때까지다. 유리의 몫은 온 창에 고르게 퍼진 것으로 본다
 * - 밖: 너머에 방이 없고 외곽선 밖이면 바로 밖이다. 너머가 밖의 공간이라고 적힌 방이거나 사용자가 밖으로 볼 방이면 그 너머로 센 것이라 따로 준다. 그 밖의 방으로 난 창은 세지 않는다. 바깥 창이라고 적혔지만(IsExternal) 너머가 그런 방이거나 건물 안이면 어느 쪽이 맞는지 몰라 0에서 전체까지다
 * - 막힌 창: 창 너머 1 m 안을 벽이나 기둥이나 바닥판이 다섯 점에서 모두 막으면 0에서 전체까지다. 처마와 옆 건물의 그늘은 해와 그늘(112차)의 것이다
 * - 안팎으로 겹친 창(outlooks.ts layered)과 창과 겹친 문은 한 번만 세고, 저마다 낸 값 가운데 작은 쪽이다
 * - 문: 고르면 바깥 문의 유리를 빛으로, 그 문을 여는 법(OperationType)에 넣은 몫을 열리는 것으로 센다(126차 — 여닫이 · 미닫이 · 그 밖). 여는 법이 적히지 않은 문은 창처럼 0에서 전체까지다. 여닫는 짝과 붙박이 짝이 섞인 문은 가장 작을 때 0이다. 유리벽은 넣은 유리의 몫만큼이고, 거기 든 창과 문이 차지한 자리는 뺀 것이다
 * - 이어진 방: 적은 두 방이 문이나 트인 데로 정말 이어졌을 때만 묶어 바닥과 창을 더하고, 바라는 몫은 큰 쪽이다. 이어지지 않았으면 그 줄을 준다
 * - 일의 양: 방마다 면과 창의 수, 창마다 그 곁의 벽의 삼각형의 수와, 창틀이나 유리를 재면 그 창의 삼각형의 수
 */
import type { ExpressId, SashWay } from '../contracts';
import { namedIn } from './checkbook';
import type { CutHost, Counted } from './cutjobs';
import { soup } from './ductgauge';
import { pacer } from './dxf';
import type { Gauged, JoineryFloor } from './joinery';
import { doorShare, givenFor, type LightRow, type LightSet, rowFor, type ShareOf } from './lightbook';
import { areaOn, floorOf, layered, type Look, outlook, type P2, printsAt, type Seen, seenIn, solidsAt, spans, spotOf, type V3, within } from './outlooks';
import { areaOf as sizeOf, outlineOf, segsOf, shadowIn, type Segs } from './planarea';
import { type CutElement, type CutMesh, cutMesh, type Paced } from './plancut';
import { areaOf, clip, type Face, type RoomGauge, type RoomIn, type Shell } from './roomgauge';
import { boxOf, Shelf } from './shelf';
import type { WalkSite } from './walkjobs';

export type Span = readonly [lo: number, hi: number];
/** 값이 구간인 까닭: 여는 법이 없음 · 그 여는 법의 몫을 넣지 않음 · 나누는 선을 모름 · 열리는 짝이 어느 방 쪽인지 모름 · 레일을 모름 · 문의 짝이 섞임 · 유리의 몫을 모름 · 창의 형상이 없음 · 방의 형상보다 높이 올라감 · 너머를 모름 · 바깥 창이라는데 너머가 방 · 벽에 막힘 */
export type LightWhy = 'way' | 'share' | 'split' | 'seat' | 'slide' | 'leaf' | 'glass' | 'shape' | 'top' | 'side' | 'told' | 'wall';
export interface Lack {
  why: LightWhy;
  /** 몫을 넣지 않은 여는 법 */
  way?: ShareOf;
}
/** 방의 면에 난 창 하나(모은 것) */
export interface LightPane {
  seen: Seen;
  /** 방의 차례(site.rooms) */
  room: number;
  look: Look;
  roof: boolean;
  blocked: boolean;
  /** 방의 형상 위로 더 올라간 넓이(개구부) */
  above: number;
  /** 안팎으로 겹친 창이면 앞의 것의 차례, 조금 겹쳤으면 뺄 몫 */
  behind?: number;
  less: number;
  /** 창틀의 바깥과 잰 유리가 그 방의 면에 든 자리(면의 좌표). 처음 쓸 때 잰다 */
  frame?: Segs | null;
  clear?: Segs | null;
  /** 창틀의 바깥에서 개구부에 든 온 넓이 */
  whole?: number;
}
export interface LightRoom {
  room: RoomIn;
  title: string;
  /** 바닥의 넓이(m²). 형상이 없으면 null */
  floor: number | null;
  /** 바닥을 위에서 본 둘레 */
  segs: Segs;
}
export interface LightSite {
  rooms: LightRoom[];
  panes: LightPane[];
  /** 문이나 트인 데로 이어진 방의 짝들 */
  links: ReadonlySet<string>;
  walk: WalkSite;
  solidIn: ReturnType<typeof solidsAt>;
  /** 어느 방의 면에도 붙지 않은 창, 밖의 공간이라고 적힌 방의 수 */
  loose: number;
  outside: number;
  mute: readonly string[];
}
/** 센 창 하나 */
export interface LightLine {
  pane: number;
  /** 어디로 났는지: 바로 밖 · 밖으로 볼 방 너머 · 다른 방(세지 않음) · 모름 */
  to: 'out' | 'past' | 'room' | 'blind';
  /** 너머의 방들의 이름 */
  past: string[];
  /** 개구부와 창틀의 바깥과 유리의 넓이(그 방의 면에 든 만큼). 모르면 없다 */
  hole: number;
  frame?: number;
  glass?: Span;
  glassBy?: 'given' | 'file' | 'shape';
  /** 열리는 몫 */
  share: Span;
  light: Span;
  open: Span;
  lacks: Lack[];
  /** 걸친 창에서 여는 짝이 어느 방 쪽인지 모를 때: 온 창의 열리는 넓이와 온 창의 넓이, 그 방에 든 넓이. 걸친 방들을 묶으면 합쳐 본다 */
  split?: { all: Span; whole: number; own: Span };
  /** 앞의 창과 안팎으로 겹쳐 세지 않았다 */
  twin?: true;
  /** 파일에는 안의 창이라고 적혔다 */
  inner?: true;
}
export type LightState = 'short' | 'unsure' | 'fine';
export interface LightSum {
  v: Span;
  /** 그 가운데 밖으로 볼 방의 너머로 센 것 */
  past: Span;
  /** 바라는 몫과 있어야 하는 넓이, 견준 답 */
  want?: number;
  need?: number;
  state?: LightState;
  lacks: Lack[];
}
/** 방 하나(묶었으면 여럿)의 답 */
export interface LightGroup {
  rooms: number[];
  /** 바닥의 넓이의 합. 형상이 없는 방이 있으면 null */
  floor: number | null;
  /** 걸린 줄의 차례(lightbook.ts rowFor) */
  rows: number[];
  light: LightSum;
  open: LightSum;
  lines: LightLine[];
  /** 창 하나의 폭을 넓혀 채우려면: 그 창과 더할 폭(m) */
  widen: { what: 'light' | 'open'; line: LightLine; by: number }[];
}
export interface LightsFound {
  site: LightSite;
  set: LightSet;
  groups: LightGroup[];
  /** 걸린 줄이 없거나 둘 다 비운 줄의 방 */
  idle: number[];
  /** 아무 방에도 걸리지 않은 줄, 이어지지 않아 묶지 못한 줄, 어느 창에도 맞지 않은 줄 */
  lost: { rows: LightRow[]; joined: [string, string][]; given: string[] };
}

/** 창 너머를 보는 거리와 그 점들(폭과 높이의 몫) */
const AHEAD = 1;
/** 방의 윤곽이 이만큼 넘게 벽 속으로 들어갔으면 벽에 가린 띠를 뺀다(m) */
const HID = 0.005;
const SPOTS: readonly P2[] = [[0.5, 0.5], [0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]];
const BLOCKS = /^Ifc(Wall|Column|Slab|Roof|Beam|Pile|Footing)/;
/** 견줄 때 봐주는 만큼(있어야 하는 넓이에 견준 비): 좌표를 적은 자리의 끝자리 */
const SLACK = 1e-5;
const titleOf = ({ fact: { number, name } }: RoomIn): string => [number, name === number ? '' : name].filter(Boolean).join(' ');
const pairKey = (a: number, b: number): string => (a < b ? `${a} ${b}` : `${b} ${a}`);
const isClear = (m: CutMesh): boolean => ((m as { color?: readonly number[] }).color?.[3] ?? 1) < 0.95;

/** p에서 n으로 from부터 long까지의 사이에 삼각형이 있는지 */
function hits({ P, T }: ReturnType<typeof soup>, p: Readonly<V3>, n: Readonly<V3>, from: number, long: number): boolean {
  for (let t = 0; t + 2 < T.length; t += 3) {
    const [a, b, c] = [T[t]!, T[t + 1]!, T[t + 2]!];
    const [ux, uy, uz, vx, vy, vz] = [P[b]! - P[a]!, P[b + 1]! - P[a + 1]!, P[b + 2]! - P[a + 2]!, P[c]! - P[a]!, P[c + 1]! - P[a + 1]!, P[c + 2]! - P[a + 2]!];
    const [hx, hy, hz] = [n[1] * vz - n[2] * vy, n[2] * vx - n[0] * vz, n[0] * vy - n[1] * vx];
    const det = ux * hx + uy * hy + uz * hz;
    if (Math.abs(det) < 1e-12) continue;
    const [sx, sy, sz] = [p[0] - P[a]!, p[1] - P[a + 1]!, p[2] - P[a + 2]!];
    const u = (sx * hx + sy * hy + sz * hz) / det;
    if (u < 0 || u > 1) continue;
    const [qx, qy, qz] = [sy * uz - sz * uy, sz * ux - sx * uz, sx * uy - sy * ux];
    const v = (n[0] * qx + n[1] * qy + n[2] * qz) / det;
    const far = (vx * qx + vy * qy + vz * qz) / det;
    if (v >= 0 && u + v <= 1 && far > from && far < long) return true;
  }
  return false;
}

/** 모은다. 겹친 파일까지 보고 숨기기 · 격리와 상관없다. 그만두었거나 해석이 멈췄으면 null */
export async function lightSite(stopped: () => boolean, counted: Counted): Promise<LightSite | null> {
  const got = await counted.shelled(stopped);
  if (!got || stopped()) return null;
  const walk = await counted.walks(stopped);
  if (!walk || stopped()) return null;
  return pacer(() => !stopped())(gathered(got.found, got.around, walk));
}
function* gathered(found: { rooms: readonly RoomIn[]; gauges: ReadonlyMap<ExpressId, RoomGauge>; survey: { of: ReadonlyMap<ExpressId, { kind: { door: boolean; mark: string }; one: Gauged }> }; mute: readonly string[] }, around: { shells: ReadonlyMap<ExpressId, Shell>; all: readonly CutElement[] }, walk: WalkSite): Paced<LightSite> {
  const { shells } = around;
  const inner = found.rooms.filter((r) => !r.fact.outside);
  const rooms = inner.map((room): LightRoom => ({ room, title: titleOf(room) || `#${room.id}`, floor: room.shape?.bbox ? (found.gauges.get(room.id)?.floor || null) : null, segs: [] }));
  for (const r of rooms) {
    const shell = shells.get(r.room.id);
    const floor = shell ? floorOf(shell) : [];
    // 바닥의 삼각형들에서 둘레만
    r.segs = floor.length ? ((yield* outlineOf([floor], (has) => has(0))) ?? floor) : [];
  }
  const nth = new Map(inner.map((r, i) => [r.id, i]));
  const all = yield* seenIn(found.rooms, shells, found.survey.of, true);
  yield* printsAt(walk, inner.flatMap((r) => r.shape?.bbox?.[2] ?? []));
  const solidIn = solidsAt(walk);
  const look = outlook(found.rooms, shells, all, walk, solidIn);
  // 문과 겹친 창(문을 문과 창으로 나눠 적은 것)은 창이 앞이다: 문을 세지 않으면 창만 남는다
  const twice = layered([...all.filter((w) => !w.door), ...all.filter((w) => w.door)], true);
  /** 창마다 그것이 든 방들의 바닥의 높이: 위층의 방도 나눠 가진 창(층계참)은 방의 형상 위로 올라간 만큼이 그 방의 것이다 */
  const owners = new Map<ExpressId, number[]>();
  for (const w of all) if (w.id !== undefined) (owners.get(w.id) ?? owners.set(w.id, []).get(w.id)!).push(w.room.shape!.bbox![2]!);
  const walls = new Shelf<CutElement>();
  for (const e of around.all) if (BLOCKS.test(e.layer) && e.bbox && !e.empty) walls.add([e.bbox[0]!, e.bbox[1]!, e.bbox[3]!, e.bbox[4]!], e);
  const meshes = new Map<CutElement, ReturnType<typeof soup>>();
  const meshOf = (e: CutElement): ReturnType<typeof soup> => meshes.get(e) ?? meshes.set(e, soup(e)).get(e)!;
  const panes: LightPane[] = [];
  const at = new Map<Seen, number>();
  const wallsIn = (box: Parameters<typeof walls.some>[0]): Set<CutElement> => ((l) => (walls.some(box, (e) => (l.add(e), false)), l))(new Set<CutElement>());
  for (const was of all) {
    const room = nth.get(was.room.id);
    if (room === undefined) continue;
    yield;
    const into = found.gauges.get(was.room.id)?.into ?? 0;
    const { ring } = was;
    const n = was.face.n as V3;
    const face = into > HID && Math.hypot(n[0], n[1]) >= 0.7 ? unhidden(was, into, wallsIn(boxOf(ring.flatMap((p) => ((q) => [q[0], q[1], q[0] - n[0] * (into + 0.35), q[1] - n[1] * (into + 0.35)])(spotOf(was, p)))))) : was.face;
    const shown = face === was.face ? was.area : Math.max(0, areaOn(ring, face) - (was.one ? 0 : filledIn(ring, face)));
    if (shown < 1e-4) continue;
    const seen: Seen = { ...was, face, area: Math.min(shown, was.area) };
    const [x0, y0, x1, y1] = boxOf(ring.flat());
    const spots = SPOTS.map(([a, b]) => spotOf(seen, [x0 + (x1 - x0) * a, y0 + (y1 - y0) * b]));
    const near = wallsIn(boxOf(spots.flatMap((p) => [p[0], p[1], p[0] + n[0] * AHEAD, p[1] + n[1] * AHEAD])));
    const blocked = near.size > 0 && spots.every((p) => [...near].some((e) => hits(meshOf(e), p, n, 1e-3, AHEAD)));
    // 방의 형상보다 위로 올라간 창: 방을 반자나 정해진 높이까지만 그린 파일일 수 있다
    const roof = Math.hypot(n[0], n[1]) < 0.7;
    const top = roof ? Infinity : highIn(face);
    const [f0, , f1] = boxOf(face.tris.flat(2));
    const over = !roof && y1 > top + 0.01 && seen.id !== undefined && !owners.get(seen.id)!.some((z) => z > seen.room.shape!.bbox![2]! + 1) ? Math.abs(areaOf(within(ring, [Math.max(x0, f0), Math.max(top, y0), Math.min(x1, f1), y1]))) : 0;
    const layer = twice.get(was);
    at.set(was, panes.length);
    panes.push({ seen, room, look: look(was), roof, blocked, above: over, less: layer && !layer.same ? Math.min(1, layer.area / seen.area) : 0 });
  }
  for (const [was, i] of at) ((l) => l?.same && at.has(l.over) && (panes[i]!.behind = at.get(l.over)!))(twice.get(was));
  // 이어진 방: 두 방에 난 문과, 문 없는 통로와 트인 데의 너머
  const links = new Set<string>();
  const link = (a: RoomIn, l: readonly RoomIn[]): void => l.forEach((b) => ((i, j) => i !== undefined && j !== undefined && i !== j && links.add(pairKey(i, j)))(nth.get(a.id), nth.get(b.id)));
  for (const w of all) if (w.door) link(w.room, look(w).rooms);
  for (const room of inner) {
    yield;
    for (const face of shells.get(room.id)?.faces ?? []) for (const { ring, pass, open } of face.holes) if (pass || open) link(room, look({ door: true, mark: '', face, ring, area: 0, room }).rooms);
  }
  return { rooms, panes, links, walk, solidIn, outside: found.rooms.length - inner.length, mute: [...new Set([...found.mute, ...walk.mute])], loose: [...found.survey.of].filter(([id, x]) => !x.kind.door && !owners.has(id)).length };
}
/** 면에 든 문과 창이 그 둘레에서 차지한 넓이(유리벽에서 뺄 것) */
const filledIn = (ring: readonly P2[], face: Pick<Face, 'tris' | 'holes'>): number => face.holes.reduce((v, o) => v + (o.glass ? 0 : areaOn(clip(ring, o.ring), face)), 0);
/** 방을 벽 속까지 그렸을 때(into) 창에서 벽에 가린 띠를 뺀 면: 창의 가운데 높이에서, 면에서 안으로 조금씩 들어간 줄이 벽과 기둥에 든 데다 */
function unhidden({ face, ring }: Seen, into: number, near: Iterable<CutElement>): Face {
  const { u, n, at } = face;
  const [x0, y0, x1, y1] = boxOf(ring.flat());
  const z = spotOf({ face }, [(x0 + x1) / 2, (y0 + y1) / 2])[2];
  const hidden: [number, number][] = [];
  for (const e of near) {
    if (e.bbox![2]! >= z || e.bbox![5]! <= z) continue;
    const segs: number[] = [];
    for (const m of e.meshes) cutMesh(m, z, segs);
    for (const deep of [0.03, 0.1, 0.17, 0.24, 0.31, into + 0.03]) {
      const cuts: number[] = [];
      for (let i = 0; i + 3 < segs.length; i += 4) {
        const [a, b] = [i, i + 2].map((k) => segs[k]! * n[0] + segs[k + 1]! * n[1] + z * n[2] - at + deep) as [number, number];
        if (a > 0 === b > 0) continue;
        const [p, q] = [i, i + 2].map((k) => segs[k]! * u[0] + segs[k + 1]! * u[1]) as [number, number];
        cuts.push(p + ((q - p) * a) / (a - b));
      }
      cuts.sort((a, b) => a - b);
      for (let i = 0; i + 1 < cuts.length; i += 2) if (cuts[i + 1]! > x0 && cuts[i]! < x1) hidden.push([cuts[i]!, cuts[i + 1]!]);
    }
  }
  if (!hidden.length) return face;
  hidden.sort((a, b) => a[0] - b[0]);
  const open: [number, number][] = [];
  let from = x0;
  for (const [a, b] of hidden) (a > from && open.push([from, a]), (from = Math.max(from, b)));
  if (from < x1) open.push([from, x1]);
  // 볼록한 조각을 부채꼴로 나눈다
  const tris = open.flatMap(([a, b]) => face.tris.flatMap((t) => ((l) => l.slice(2).map((c, i): [P2, P2, P2] => [l[0]!, l[i + 1]!, c]))(within(t, [a, -Infinity, b, Infinity])))).filter((t) => Math.abs(areaOf(t)) > 1e-12);
  return { ...face, tris };
}
/** 면의 가장 높은 v(면의 좌표) */
const highIn = (face: Pick<Face, 'tris'>): number => face.tris.reduce((m, t) => t.reduce((k, p) => Math.max(k, p[1]), m), -Infinity);
/** 둘레의 토막들에서 y0보다 위의 넓이: 눕힌 선으로 자르면 자른 자리의 변은 넓이를 보태지 않는다 */
export function areaAbove(segs: readonly number[], y0: number): number {
  let sum = 0;
  for (let i = 0; i + 3 < segs.length; i += 4) {
    const [ax, ay, bx, by] = [segs[i]!, segs[i + 1]!, segs[i + 2]!, segs[i + 3]!];
    if (ay <= y0 && by <= y0) continue;
    const at = (y: number): number => ax + ((bx - ax) * (y - ay)) / (by - ay);
    const [p, q] = [ay < y0 ? [at(y0), y0] : [ax, ay], by < y0 ? [at(y0), y0] : [bx, by]] as [P2, P2];
    sum += ((p[0] + q[0]) / 2) * (q[1] - p[1]);
  }
  return Math.max(0, sum);
}
/** 그물을 면에 비춘 자리(겹쳐 센 것까지) */
function castOn(e: CutElement, { u, v }: Pick<Face, 'u' | 'v'>): Segs {
  const { P, T } = soup(e);
  const Q = new Float64Array(P.length);
  for (let i = 0; i + 2 < P.length; i += 3) (Q[i] = P[i]! * u[0] + P[i + 1]! * u[1] + P[i + 2]! * u[2]), (Q[i + 1] = P[i]! * v[0] + P[i + 1]! * v[1] + P[i + 2]! * v[2]);
  return shadowIn(Q, T);
}
/** 창틀의 바깥과 유리가 방의 면과 개구부에 든 자리를 잰다 */
function* framed(pane: LightPane): Paced<void> {
  const { seen: { one, face, ring } } = pane;
  if (pane.frame !== undefined) return;
  pane.frame = pane.clear = null;
  const { shape } = one ?? {};
  if (!shape?.meshes.length) return;
  const side = shadowIn(Float64Array.from(face.tris.flat().flatMap((p) => [p[0], p[1], 0])), face.tris.flatMap((_, i) => [i * 9, i * 9 + 3, i * 9 + 6]));
  const hole = ((s) => (sizeOf(s) > 0 ? s : segsOf([...ring].reverse().flat())))(segsOf(ring.flat()));
  const cast = castOn(shape, face);
  pane.frame = yield* outlineOf([cast, hole, side], (has) => has(0) && has(1) && has(2));
  pane.whole = ((all) => (all ? sizeOf(all) : 0))(yield* outlineOf([cast, hole], (has) => has(0) && has(1)));
  const [clear, hard] = [shape.meshes.filter(isClear), shape.meshes.filter((m) => !isClear(m))];
  if (!clear.length || !hard.length) return;
  const [glass, bars] = [clear, hard].map((meshes) => castOn({ ...shape, meshes }, face)) as [Segs, Segs];
  const seen = yield* outlineOf([glass, hole, side, bars], (has) => has(0) && has(1) && has(2) && !has(3));
  // 그 방에는 창틀만 든 것일 수 있다. 온 창에서도 막힌 것에 다 가렸으면 잰 것이 아니다
  const whole = seen && sizeOf(seen) <= 1e-3 ? yield* outlineOf([glass, bars], (has) => has(0) && !has(1)) : seen;
  if (seen && whole && sizeOf(whole) > 1e-3) pane.clear = seen;
}

const mul = ([a, b]: Span, [c, d]: Span): Span => [a * c, b * d];
/** 온 창에서 all만큼 열릴 때 own만큼 든 쪽에서 열리는 넓이: 남은 쪽이 먼저 다 열리는 데일 때에서, 이쪽이 먼저 열리는 데일 때까지 */
const halved = ({ all, whole, own }: NonNullable<LightLine['split']>): Span => [Math.max(0, all[0] - (whole - own[0])), Math.min(all[1], own[1])];
/** 창에서 열린 것으로 셀 몫(온 창에 견준 가장 작을 때와 클 때)과 모르는 까닭. even은 온 창이 한 갈래라 어느 쪽이나 고르게 열리는지 */
export function opensIn({ ways, parts, opens }: Pick<Gauged['said'], 'ways' | 'parts' | 'opens'>, shares: LightSet['shares'] = {}): { v: Span; lacks: Lack[]; even: boolean } {
  if (!ways?.length) return { v: [0, 1], lacks: [{ why: 'way' }], even: true };
  const even = ways.length === 1 && ways[0] !== 'slide';
  const lacks = new Map<string, Lack>();
  const lack = (why: LightWhy, way?: ShareOf): void => void lacks.set(`${why} ${way ?? ''}`, { why, ...(way ? { way } : {}) });
  /** 그 갈래가 온 창의 a를 차지할 때 */
  const of = (way: SashWay, a: number, slides: Span): Span => {
    if (way === 'fixed' || !a) return [0, 0];
    if (way === 'none') return lack('way'), [0, a];
    const s = shares[way];
    const [lo, hi] = way === 'slide' ? [Math.min(a, slides[0]), Math.min(a, slides[1])] : [a, a];
    if (s === undefined) return lack('share', way), [0, hi];
    const [few, many] = [Math.min(s * a, lo), Math.min(s * a, hi)];
    if (many - few > 1e-9) lack('slide');
    return [few, many];
  };
  if (parts?.length) {
    const all = parts.map(({ share, slides }) => (Object.entries(share) as [SashWay, number][]).reduce<Span>((s, [way, a]) => ((v) => [s[0] + v[0], s[1] + v[1]] as Span)(of(way, a, slides)), [0, 0]));
    const v = all.reduce<Span>((m, s) => [Math.min(m[0], s[0]), Math.max(m[1], s[1])], [Infinity, -Infinity]);
    if (v[1] - v[0] > 1e-9 && !lacks.size) lack('split');
    return { v, lacks: v[1] - v[0] > 1e-9 ? [...lacks.values()] : [], even };
  }
  // 갈래마다 얼마씩인지 모른다: 가장 덜 열리는 갈래가 온 창일 때에서 가장 많이 열리는 갈래가 온 창일 때까지
  const each = ways.map((way) => of(way, 1, [0, 1]));
  const v: Span = [each.reduce((m, s) => Math.min(m, s[0]), 1), Math.min(each.reduce((m, s) => Math.max(m, s[1]), 0), opens?.[1] ?? 1)];
  if (v[1] - v[0] > 1e-9) lack('split');
  return { v, lacks: v[1] - v[0] > 1e-9 ? [...lacks.values()] : [], even };
}

/** 넣은 값으로 셈한다 */
export function* lightsOf(site: LightSite, set: LightSet): Paced<LightsFound> {
  const { rooms, panes } = site;
  const { basis, shares = {}, doors, roof = 1, low, given } = set;
  const outer = (r: RoomIn): boolean => !!r.fact.outside || namedIn(set.through, titleOf(r));
  const used = new Set<object>();
  const lines: (LightLine | null)[] = [];
  for (const [i, pane] of panes.entries()) {
    yield;
    const { seen, look } = pane;
    const { one, face, door, area: whole } = seen;
    if (door && !doors) {
      lines.push(null);
      continue;
    }
    const told = one?.said.outer;
    const past = look.rooms.map((r) => titleOf(r) || `#${r.id}`);
    const to = look.rooms.length ? (look.rooms.every(outer) ? 'past' : told === true ? 'blind' : 'room') : look.side === 'out' ? 'out' : look.side === 'blind' && told === true ? 'out' : 'blind';
    // 안으로 난 문은 세지도 적지도 않는다
    if (door && (to === 'room' || (to === 'blind' && look.side === 'inside' && told !== true))) {
      lines.push(null);
      continue;
    }
    const lacks: Lack[] = [];
    const keep = 1 - pane.less;
    const hole = whole * keep;
    const base: LightLine = { pane: i, to, past, hole, share: [0, 0], light: [0, 0], open: [0, 0], lacks, ...(told === false && to !== 'room' ? { inner: true as const } : {}) };
    lines.push(base);
    if (to === 'room') continue;
    if (basis || door) yield* framed(pane);
    // 벽에서 바닥에 가까운 데를 뺀다: 그 벽면의 밑에서 잰다
    const cut = low === undefined || pane.roof ? -Infinity : (face.z[0] + low - face.n[2] * face.at) / face.v[2];
    const sized = (segs: Segs): number => (cut === -Infinity ? Math.abs(sizeOf(segs)) : areaAbove(segs, cut)) * keep;
    const high = cut === -Infinity ? [] : within(seen.ring, [-Infinity, cut, Infinity, Infinity]);
    // 유리벽은 거기 든 문과 창의 자리를 뺀다
    const opening = cut === -Infinity ? hole : Math.max(0, areaOn(high, face) - (one ? 0 : filledIn(high, face))) * keep;
    const row = one && givenFor(given, { mark: seen.mark, tag: one.said.tag, type: one.said.type });
    if (row) used.add(row);
    const full = pane.frame ? Math.abs(sizeOf(pane.frame)) * keep : undefined;
    if (full !== undefined) base.frame = full;
    // ───────── 유리 ─────────
    const frame = pane.frame ? sized(pane.frame) : undefined;
    const needs = door || basis === 'glass' || !one;
    const ratio = !one ? shares.wall : (row?.glass ?? one.said.glazed);
    const pick = (): Span => {
      if (ratio !== undefined) return (base.glassBy = one && row?.glass === undefined ? 'file' : 'given'), ((v) => [v, v] as const)(ratio * (frame ?? opening));
      if (pane.clear) return (base.glassBy = 'shape'), ((v) => [v, v] as const)(sized(pane.clear));
      if (needs) lacks.push(one ? { why: 'glass' } : { why: 'share', way: 'wall' });
      return [0, frame ?? opening];
    };
    const glass = needs || ratio !== undefined || pane.clear ? pick() : undefined;
    if (glass) base.glass = glass;
    // ───────── 빛 드는 넓이 ─────────
    let light: Span = needs ? glass! : basis === 'frame' ? (frame === undefined ? (lacks.push({ why: 'shape' }), [0, opening]) : [frame, frame]) : [opening, opening];
    // ───────── 열리는 넓이 ─────────
    const field: Span = basis && one ? (full === undefined ? [0, hole] : [full, full]) : [hole, hole];
    if (basis && one && full === undefined && !lacks.some((l) => l.why === 'shape')) lacks.push({ why: 'shape' });
    const mixed = door && /FIXED/.test(one!.said.operation);
    const hand = door ? doorShare(one!.said.operation) : undefined;
    const given_ = hand && shares[hand];
    const swing = !one ? { v: [0, 0] as Span, lacks: [], even: true } : row?.open !== undefined ? { v: [row.open, row.open] as Span, lacks: [], even: false }
      : door ? (given_ === undefined ? { v: [0, 1] as Span, lacks: [hand ? { why: 'share' as const, way: hand } : { why: 'way' as const }], even: true } : { v: [mixed ? 0 : given_, given_] as Span, lacks: mixed && given_ ? [{ why: 'leaf' as const }] : [], even: true }) : opensIn(one.said, shares);
    base.share = swing.v;
    lacks.push(...swing.lacks);
    // 방의 형상보다 위로 올라간 만큼은 들 수도 있다
    const most = field[1] + pane.above;
    let open = mul([field[0], most], swing.v);
    if (pane.above > 1e-4) {
      lacks.push({ why: 'top' });
      light = [light[0], light[1] + pane.above * (needs && ratio !== undefined ? ratio : 1)];
    }
    // 다른 방이나 벽에 나눠 든 창에서 여는 짝이 어느 쪽인지 모르면, 모두 저쪽일 때에서 모두 이쪽일 때까지
    const whole_ = !one || door ? 0 : basis && pane.whole ? pane.whole : Math.abs(areaOf(seen.ring));
    // 옆이 잘리지 않고 위만 방의 형상보다 높으면, 나란히 선 짝들은 어느 높이에서나 고르게 열린다
    const even = swing.even || (!!one && row?.open === undefined && !spans(seen) && !/(HORIZONTAL|BOTTOM|TOP|LEFT|RIGHT)$/.test(one.said.operation));
    if (!even && whole_ > field[1] * 1.01) {
      const was = open;
      const split = { all: [swing.v[0] * whole_, swing.v[1] * whole_] as Span, whole: whole_, own: [field[0], most] as Span };
      open = halved(split);
      if (open[1] - open[0] > Math.max(1e-6, was[1] - was[0])) lacks.push({ why: 'seat' }), (base.split = split);
    }
    if (pane.roof) light = [light[0] * roof, light[1] * roof];
    const doubt: LightWhy | null = to === 'blind' ? (told === true ? 'told' : 'side') : pane.blocked ? 'wall' : null;
    if (doubt) {
      lacks.push({ why: doubt });
      delete base.split;
      [light, open] = [[0, light[1]], [0, open[1]]];
    }
    [base.light, base.open] = [light, open];
  }
  // 안팎으로 겹친 창: 저마다 낸 것 가운데 작은 쪽
  const least = (a: Span, b: Span): Span => [Math.min(a[0], b[0]), Math.min(a[1], b[1])];
  lines.forEach((l, i) => {
    const behind = panes[i]!.behind;
    if (!l || behind === undefined) return;
    const front = lines[behind];
    if (front) delete front.split;
    delete l.split;
    if (front && front.to !== 'room' && l.to !== 'room') [front.light, front.open, front.lacks] = [least(front.light, l.light), least(front.open, l.open), [...front.lacks, ...l.lacks]];
    [l.light, l.open, l.lacks, l.twin] = [[0, 0], [0, 0], [], true];
  });

  // ───────── 이어진 방 ─────────
  const head = rooms.map((_, i) => i);
  const root = (i: number): number => (head[i] === i ? i : (head[i] = root(head[i]!)));
  const torn: [string, string][] = [];
  for (const pair of set.joined ?? []) {
    let some = false;
    for (const key of site.links) {
      const [a, b] = key.split(' ').map(Number) as [number, number];
      const fits = (p: number, q: number): boolean => namedIn(pair[0], rooms[p]!.title) && namedIn(pair[1], rooms[q]!.title);
      if (fits(a, b) || fits(b, a)) (some = true), (head[root(a)] = root(b));
    }
    if (!some) torn.push(pair);
  }
  const packs = new Map<number, number[]>();
  rooms.forEach((_, i) => ((r) => packs.get(r)?.push(i) ?? packs.set(r, [i]))(root(i)));
  const mine = rooms.map((): LightLine[] => []);
  for (const l of lines) if (l) mine[panes[l.pane]!.room]!.push(l);
  const rows = rooms.map(({ title }) => rowFor(set.rows, title));
  const hit = new Set(rows);
  const groups: LightGroup[] = [];
  const idle: number[] = [];
  for (const list of packs.values()) {
    yield;
    const own = [...new Set(list.map((i) => rows[i]!))].filter((r) => r >= 0).sort((a, b) => a - b);
    const wants = own.map((r) => set.rows![r]!);
    // 줄을 넣었으면 걸린 방만, 넣지 않았으면 모든 방을 잰다
    if (set.rows?.length && !wants.some((w) => w.light !== undefined || w.open !== undefined)) {
      idle.push(...list);
      continue;
    }
    const floor = list.some((i) => rooms[i]!.floor === null) ? null : list.reduce((s, i) => s + rooms[i]!.floor!, 0);
    const at = list.flatMap((i) => mine[i]!);
    // 묶은 방들에 걸친 창은 함께 든 만큼으로 한 번에 본다
    const shared = new Map<ExpressId, LightLine[]>();
    if (list.length > 1) for (const l of at) ((id) => l.split && id !== undefined && (shared.get(id) ?? shared.set(id, []).get(id)!).push(l))(panes[l.pane]!.seen.id);
    const joined = [...shared.values()].filter((l) => l.length > 1).map((l) => ({ lines: l, open: halved({ ...l[0]!.split!, own: l.reduce<Span>((s, x) => [s[0] + x.split!.own[0], s[1] + x.split!.own[1]], [0, 0]) }) }));
    const merged = new Set(joined.flatMap((j) => j.lines));
    const sum = (what: 'light' | 'open'): LightSum => {
      const counted = at.filter((l) => l.to !== 'room');
      const total = (l: readonly LightLine[]): Span => [
        ...l.filter((x) => what === 'light' || !merged.has(x)).map((x) => x[what]), ...(what === 'open' ? joined.filter((j) => l.includes(j.lines[0]!)).map((j) => j.open) : []),
      ].reduce<Span>((s, x) => [s[0] + x[0], s[1] + x[1]], [0, 0]);
      const want = wants.reduce<number | undefined>((m, w) => (w[what] === undefined ? m : Math.max(m ?? 0, w[what])), undefined);
      const v = total(counted);
      const need = want === undefined || floor === null ? undefined : want * floor;
      const blurs = counted.filter((l) => l[what][1] - l[what][0] > 1e-9).flatMap((l) => l.lacks.filter(({ why, way }) => (what === 'light' ? why === 'glass' || why === 'shape' || why === 'top' || why === 'side' || why === 'told' || why === 'wall' || way === 'wall' : why !== 'glass' && way !== 'wall')));
      return {
        v, past: total(counted.filter((l) => l.to === 'past')), ...(want === undefined ? {} : { want }), ...(need === undefined ? {} : { need, state: v[0] >= need * (1 - SLACK) ? 'fine' as const : v[1] < need * (1 - SLACK) ? 'short' as const : 'unsure' as const }),
        lacks: [...new Map(blurs.map((l) => [`${l.why} ${l.way ?? ''}`, l])).values()],
      };
    };
    const [light, open] = [sum('light'), sum('open')];
    groups.push({ rooms: list, floor, rows: own, light, open, lines: at, widen: [widened('light', light, at, panes), widened('open', open, at, panes)].flatMap((w) => (w ? [w] : [])) });
  }
  return { site, set, groups, idle, lost: { rows: (set.rows ?? []).filter((_, i) => !hit.has(i)), joined: torn, given: (given ?? []).filter((g) => !used.has(g)).map((g) => g.what) } };
}
/** 모자란 넓이를 창 하나의 폭으로: 바로 밖으로 난 창 가운데 폭에 견주어 가장 많이 드는 것을 지금 높이 그대로 넓힌다. 값을 꼭 알 때만 낸다 */
function widened(what: 'light' | 'open', { v, need, state }: LightSum, lines: readonly LightLine[], panes: readonly LightPane[]): LightGroup['widen'][number] | undefined {
  if (state !== 'short' || need === undefined || v[1] - v[0] > 1e-9) return undefined;
  const best = lines.filter((l) => l.to === 'out' && !panes[l.pane]!.roof && panes[l.pane]!.seen.one && !panes[l.pane]!.seen.door && l[what][0] > 1e-4).map((line) => ((w) => ({ line, rate: line[what][0] / w }))(acrossOf(panes[line.pane]!))).reduce<{ line: LightLine; rate: number } | null>((m, x) => (m && m.rate >= x.rate ? m : x), null);
  return best ? { what, line: best.line, by: (need - v[0]) / best.rate } : undefined;
}
/** 창이 그 방의 면에 든 폭 */
export function acrossOf({ seen: { ring, face } }: Pick<LightPane, 'seen'>): number {
  const [x0, , x1] = boxOf(ring.flat());
  const [f0, , f1] = boxOf(face.tris.flat(2));
  return Math.max(1e-6, Math.min(x1, f1) - Math.max(x0, f0));
}
export const titleIn = (site: LightSite, i: number): string => site.rooms[i]!.title;
export type { CutHost, JoineryFloor };
