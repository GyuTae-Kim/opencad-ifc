/**
 * 방마다 바닥 · 벽 · 천장의 넓이와 둘레를 재고, 방을 두르는 문과 창을 찾는다(82차, 순수 — DOM 없음): 방의 마감표(roomsheet.ts)가 쓴다. 파일에 적힌 것은 워커(src/ifc/model/rooms.ts)가, 문과 창의 번호는 joinery.ts가 준다.
 *
 * - 잰 것은 방 요소(IfcSpace)의 형상이다. 아래를 보는 면이 바닥(위에서 본 넓이 — 평면의 넓이 글과 같은 것), 위를 보는 면이 천장, 나머지가 벽이다. 천장과 벽은 그 면을 따라 잰다(명세 「Qto_SpaceBaseQuantities」:
 *   기운 천장은 비춘 넓이가 아니다). 결정(2026-12-25): 연직에서 30° 안으로 기운 면은 벽, 그보다 누운 면은 천장이나 바닥이다
 * - 둘레는 바닥의 가장자리다. 문을 뺀 둘레는 바닥까지 내려온 문과 통로, 벽이 없는 변을 뺀 것이다(걸레받이의 길이)
 * - 벽의 넓이: 벽 · 기둥이 있거나 문 · 창 · 유리벽으로 막힌 면이다. 옆방과 그냥 트인 변(가상의 경계)은 벽이 아니라 빼고 그 길이를 준다. 트인 데 위에 벽이 걸쳐 있으면(문 없는 통로) 그 밑만 개구부로 친다.
 *   밑에 낮은 벽이 있으면 그 위만 트인 것이고, 벽이 천장에 0.1 m 넘게 못 미치면 그 벽의 높이까지만 센다(천장이 평평한 데에서만). 유리벽(커튼월)은 벽에 넣되 문과 창처럼 뺀 넓이도 준다.
 *   곁에 벽이 하나도 없는 방(방만 든 파일)은 트인 데를 가를 수 없어 옆면을 모두 벽으로 센다(walled가 거짓)
 * - 문과 창: 개구부의 양쪽에서 가장 가까운 방의 면에 붙인다. 그 면에 비춘 개구부의 넓이를 벽에서 빼고, 겹친 것(겹벽의 두 개구부)은 한 번만 뺀다. 둥근 창은 둥근 넓이다(볼록한 둘레 — joinery.ts ringOf)
 *   좁은 틈 너머에 다른 벽이 있으면(ㄷ자 방의 두 날개 사이, 샤프트) 개구부의 뒤쪽에서 그 벽의 면이 가장 가깝다. 멀리(0.45 m 넘게) 있는 면은 그 자리가 정말 뚫렸는지 단면에서 보고, 앞쪽은 뚫렸는데 그 면은 막혔으면 뺀다(89차). 벽에서 얇게 나온 기둥의 앞면도 그렇게 본다
 *   거꾸로 벽이 거의 다 문이면 그 문 너머로 다른 날개의 벽이 단면에 보인다. 개구부의 가운데보다 먼 면은 그 폭에서 이 벽의 것이 아니다(105차 — 전에는 방의 윤곽이 그 벽까지 새어 다리 하나를 잃었다)
 * - 방의 윤곽이 벽면과 다르면(벽의 가운데 선까지 그린 파일 · 마감 두께만큼 들인 파일) 벽 속으로 가장 깊이 들어간 거리와 벽면에 가장 멀리 못 미친 거리를 따로 준다(100차 — 전에는 둘 가운데 큰 것 하나라 다른 것을 가렸다). 벽면은 그 방의 바닥에서 1.2 m 높이의 단면이다.
 *   창턱이나 문의 위가 꼭 단면의 높이이면 벽은 뚫리고 개구부는 걸리지 않아 어긋나므로, 단면을 1.3 mm 위에서 자른다(82차 검토)
 * - 일의 양: 방마다 삼각형의 수 × 면의 수(많아야 몇십), 개구부마다 그 둘레의 면의 수, 단면은 바닥과 천장의 높이마다, 트인 구간이 있으면 그 자리의 천장마다 한 번(벽의 수). 1 mm 안에서 같은 높이는 나눠 쓴다
 */
import type { ExpressId, RoomFact } from '../contracts';
import { cutRegions, inLoop, loopArea } from './beyond';
import { hullOf, soup } from './ductgauge';
import type { Gauged, JoineryFloor, JoineryKind } from './joinery';
import { cutEdges, fileOf, joinSegments, joinTol, straddles, type CutElement, type Paced } from './plancut';
import { seat } from './roomtext';
import { boxOf, Shelf } from './shelf';
import { PLAN_CUT_HEIGHT } from './section';
import { edgesOf, type Edge } from './walldims';

type V3 = [number, number, number];
type P2 = [number, number];
type Span = [number, number];
const dot = (a: ArrayLike<number>, b: ArrayLike<number>): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
const cross = (a: ArrayLike<number>, b: ArrayLike<number>): V3 => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
const unit = (a: ArrayLike<number>): V3 => ((l) => [a[0]! / l, a[1]! / l, a[2]! / l] as V3)(Math.hypot(a[0]!, a[1]!, a[2]!) || 1);

/** 방 하나: 파일에 적힌 것과 형상, 든 층 */
export interface RoomIn {
  id: ExpressId;
  fact: RoomFact;
  shape: CutElement | null;
  floor: JoineryFloor | null;
}
/** 벽에 뚫렸지만 문이나 창이 하나만 끼워지지 않은 개구부: 점들과 그 벽 */
export interface BareHole {
  points: readonly number[];
  wall: CutElement | null;
  /** 아무것도 끼워지지 않았는지(아니면 문과 창이 둘 넘게 함께 쓴다) */
  empty: boolean;
}
/** 잰 것(m · m²) */
export interface RoomGauge {
  /** 바닥(위에서 본 넓이)과, 층 평면을 자르는 높이에서 자른 윤곽의 넓이(평면의 넓이 글이 이것이다. 그 높이에 없는 방이면 없다) */
  floor: number;
  contour?: number;
  around: number;
  skirt: number;
  /** 가장 넓은 바닥에서 천장의 가장 낮은 데와 높은 데까지 */
  low: number;
  high: number;
  gross: number;
  net: number;
  ceiling: number;
  /** 방을 두르는 문과 창의 종류마다의 수, 문 없는 통로의 수 */
  marks: Map<JoineryKind, number>;
  passes: number;
  /** 유리벽의 넓이(net에서 뺀 것) */
  glass: number;
  /** 벽이 없는 변의 길이. 곁에 벽이 없으면 walled가 거짓 */
  open: number;
  /** 천장에 닿지 않는 벽의 길이(82차 검토) */
  short: number;
  /** 윤곽이 벽 속으로 가장 깊이 들어간 거리와, 벽면에 가장 멀리 못 미친 거리. 변마다 달라 둘 다 있을 수 있다 */
  into: number;
  shy: number;
  walled: boolean;
  /** 굽은 벽이 있어 둥근 데를 토막으로 나눈 만큼 작게 잰 것 */
  bent: boolean;
}

/** 벽으로 보는 면의 법선의 z(30°), 같은 평면으로 보는 차이(m) */
const STEEP = 0.5;
const FLUSH = 1e-3;
/** 개구부의 가운데에서 방의 면까지(m): 면이 그 너머로 조금 들어간 것(벽의 가운데 선까지 그린 방)까지, 가장 가까운 면과 함께 보는 차이 */
const PAST = 0.35;
const REACH = 0.9;
const LAYER = 0.12;
/** 개구부가 정말 그 면에 났는지 볼 거리(개구부의 가운데에서 — m) */
const DOUBT = 0.45;
/** 개구부의 가운데에서 이보다 먼 벽면은 그 너머의 것이고(m), 개구부 요소가 없으면 앞의 벽면에서 이만큼 더 멀어야 한다(벽의 두께 — m) */
const BEHIND = 0.02;
const APART = 0.3;
/** 겹벽의 안쪽 겹에 낸 개구부가 창보다 이만큼까지는 클 수 있다(m — 133차) */
const REVEAL = 0.15;
/** 벽면을 찾는 거리, 벽이 없다고 보는 가장 짧은 길이(m), 벽면과 다르다고 보는 차이 */
const NEAR = 0.6;
const GAP = 0.5;
/** 트인 데의 위에 벽이 걸쳐 있는지 보는 자리와, 벽이 천장에 닿았다고 보는 거리(천장에서 내려온 거리, m) */
const TOP = 0.0087;
const SHORT = 0.1;
/** 단면을 개구부의 모서리에서 비키는 거리와, 천장이 1.2 m보다 낮은 데와 낮은 벽을 보는 자리(바닥에서 — m) */
const ASIDE = 0.0013;
const KNEE = 0.3;
const FOOT = 0.05;
/** 유리벽의 이웃한 판과 틀 사이를 잇는 거리의 반(m) */
const PANE = 0.1;
export const OFF = 2e-3;
/** 단면에서 방을 막는 것과, 그 가운데 유리벽 */
const HARD = /^Ifc(Wall|Column|Slab|Roof|Beam|Member|Plate|CurtainWall|BuildingElement|Covering|Pile|Footing|Chimney|ShadingDevice)/;
const GLASS = /^Ifc(CurtainWall|Plate|Member)/;

/** 한 평면에 놓인 방의 면: 바깥을 보는 법선과 그 자리, 그 면의 가로 u와 세로 v, 삼각형들((u, v) 좌표) */
export interface Face {
  room: Work;
  n: V3;
  at: number;
  u: V3;
  v: V3;
  tris: [P2, P2, P2][];
  area: number;
  /** 세로로 선 면인지(아니면 천장) */
  wall: boolean;
  z: Span;
  /** 비춘 개구부들. open은 벽이 없는 데. id와 kind는 거기 끼워진 문이나 창, key는 여러 면에 비춘 것이 같은 개구부인지(89차 전개도), mid는 면에서 개구부의 가운데까지(바깥이 +, 105차), past는 벽면에서 본 통로가 면의 끝을 넘어 어디까지 트였는지(106차 — 방이 벽면에 못 미치게 그려졌으면 면의 끝이 벽의 끝이 아니다), net은 유리벽에서 다른 개구부를 뺀 넓이(125차) */
  holes: { ring: P2[]; pass: boolean; glass?: true; open?: true; id?: ExpressId; kind?: JoineryKind; key?: number; mid?: number; past?: Span; net?: number }[];
  /** 벽면이 이 면에서 떨어진 거리(바깥이 +)와, 이 면을 이루는 벽들(89차 — 1.2 m 높이에서 본 것) */
  off: number;
  walls: ExpressId[];
}
/** 방의 면들과 위에서 본 바닥의 삼각형들(89차 — 전개도 interior.ts) */
export interface Shell {
  gauge: RoomGauge;
  faces: Face[];
  ground: P2[][];
}
interface Work extends Shell {
  base: number;
  top: number;
}
/** 볼록한 고리(반시계)를 볼록한 고리 안으로 */
export function clip(ring: readonly P2[], by: readonly P2[]): P2[] {
  let out = [...ring];
  by.forEach(([ax, ay], i) => {
    const [bx, by_] = by[(i + 1) % by.length]!;
    const side = (p: P2): number => (bx - ax) * (p[1] - ay) - (by_ - ay) * (p[0] - ax);
    const next: P2[] = [];
    out.forEach((p, j) => {
      const q = out[(j + 1) % out.length]!;
      const [s, t] = [side(p), side(q)];
      if (s >= 0) next.push(p);
      if (s >= 0 !== t >= 0) next.push([p[0] + ((q[0] - p[0]) * s) / (s - t), p[1] + ((q[1] - p[1]) * s) / (s - t)]);
    });
    out = next;
  });
  return out;
}
export const areaOf = (p: readonly P2[]): number => p.reduce((s, [x, y], i) => ((q) => s + (x * q[1] - q[0] * y) / 2)(p[(i + 1) % p.length]!), 0);
/** 겹친 구간을 합친다 */
function merged(list: readonly Span[]): Span[] {
  const out: Span[] = [];
  for (const [a, b] of [...list].sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + 1e-6) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}
/** 구간들에서 덮은 구간들을 뺀 것 */
function minus(list: readonly Span[], cover: readonly Span[]): Span[] {
  const by = merged(cover);
  return merged(list).flatMap(([a, b]) => {
    const out: Span[] = [];
    let from = a;
    for (const [c, d] of by) {
      if (d <= from || c >= b) continue;
      if (c > from) out.push([from, c]);
      from = Math.max(from, d);
    }
    if (from < b) out.push([from, b]);
    return out;
  });
}
const lengthOf = (l: readonly Span[]): number => l.reduce((n, [a, b]) => n + b - a, 0);
/** 볼록한 고리들이 세로 자리 h의 선과 만나는 구간들 */
const spansAt = (rings: readonly (readonly P2[])[], h: number): Span[] =>
  rings.flatMap((r) => {
    const hits = r.flatMap(([x, y], i): number[] => ((q) => (y > h === q[1] > h ? [] : [x + ((q[0] - x) * (h - y)) / (q[1] - y)]))(r[(i + 1) % r.length]!));
    return hits.length > 1 ? [[hits.reduce((m, v) => Math.min(m, v)), hits.reduce((m, v) => Math.max(m, v))] as Span] : [];
  });

/** 삼각형들의 가장자리: 이웃한 삼각형이 나눠 쓰는 변(한 변의 가운데에 다른 꼭짓점이 놓인 것까지)을 지운다. 방향은 삼각형을 도는 쪽이다. 일의 양: 남은 변의 수의 제곱 */
export function rimsOf(tris: readonly (readonly P2[])[]): [P2, P2][] {
  const key = ([x, y]: P2): string => `${Math.round(x * 2e4)},${Math.round(y * 2e4)}`;
  const by = new Map<string, { p: P2; q: P2; n: number }>();
  for (const t of tris) for (let i = 0; i < 3; i++) {
    const [p, q] = [t[i]!, t[(i + 1) % 3]!];
    const [a, b] = [key(p), key(q)];
    if (a === b) continue;
    const back = by.get(`${b} ${a}`);
    if (back) back.n--;
    else ((e) => (e ? e.n++ : by.set(`${a} ${b}`, { p, q, n: 1 })))(by.get(`${a} ${b}`));
  }
  let left = [...by.values()].filter((e) => e.n);
  const out: [P2, P2][] = [];
  while (left.length) {
    const { p, q } = left[0]!;
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const u: P2 = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
    const at = (r: P2): P2 => [(r[0] - p[0]) * u[0] + (r[1] - p[1]) * u[1], (r[1] - p[1]) * u[0] - (r[0] - p[0]) * u[1]];
    const stops: [number, number][] = [];
    left = left.filter((e, i) => {
      const [a, b] = [at(e.p), at(e.q)];
      if (i && (Math.abs(a[1]) > 2e-4 || Math.abs(b[1]) > 2e-4)) return true;
      const way = b[0] > a[0] ? e.n : -e.n;
      stops.push([Math.min(a[0], b[0]), way], [Math.max(a[0], b[0]), -way]);
      return false;
    });
    stops.sort((a, b) => a[0] - b[0]);
    let [n, from] = [0, 0];
    const to = (t: number): P2 => [p[0] + u[0] * t, p[1] + u[1] * t];
    for (const [t, way] of stops) {
      if (n && t > from) out.push(n > 0 ? [to(from), to(t)] : [to(t), to(from)]);
      n += way;
      from = t;
    }
  }
  return out;
}

/** 방의 형상을 평면마다의 면으로 가르고, 바닥 · 천장 · 둘레를 잰다. 넓이가 없는 형상이면 null */
function facesOf({ shape, floor }: RoomIn): Work | null {
  const { P, T } = soup(shape!);
  const at = (i: number): V3 => [P[i]!, P[i + 1]!, P[i + 2]!];
  // 부호 있는 부피: 면이 안을 보게 적힌 형상은 뒤집는다
  let volume = 0;
  const o = at(T[0] ?? 0);
  const all = Array.from({ length: Math.floor(T.length / 3) }, (_, i) => {
    const [a, b, c] = [at(T[i * 3]!), at(T[i * 3 + 1]!), at(T[i * 3 + 2]!)];
    const m = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
    volume += dot([a[0] - o[0], a[1] - o[1], a[2] - o[2]], m);
    return { p: [a, b, c] as [V3, V3, V3], m };
  }).filter((t) => Math.hypot(...t.m) > 1e-10);
  if (!all.length) return null;
  if (volume < 0) for (const t of all) (t.m = t.m.map((v) => -v) as V3), t.p.reverse();
  const gauge: RoomGauge = { floor: 0, around: 0, skirt: 0, low: 0, high: 0, gross: 0, net: 0, ceiling: 0, marks: new Map(), passes: 0, glass: 0, open: 0, short: 0, into: 0, shy: 0, walled: false, bent: false };
  const ground: P2[][] = [];
  const work: Work = { gauge, faces: [], ground, base: Infinity, top: -Infinity };
  const levels: { z: number; area: number }[] = [];
  let [low, high] = [Infinity, -Infinity];
  for (const { p, m } of all) {
    const n = unit(m);
    const area = Math.hypot(...m) / 2;
    if (n[2] < -STEEP) {
      gauge.floor += area * -n[2];
      // 아래를 보는 면은 위에서 보면 시계 방향이다
      ground.push(p.map(([x, y]): P2 => [x, y]));
      const z = (p[0][2] + p[1][2] + p[2][2]) / 3;
      const level = levels.find((l) => Math.abs(l.z - z) <= FLUSH);
      if (level) level.area += area;
      else levels.push({ z, area });
      continue;
    }
    const wall = n[2] <= STEEP;
    if (!wall) {
      gauge.ceiling += area;
      for (const q of p) (low = Math.min(low, q[2])), (high = Math.max(high, q[2]));
    }
    const d = dot(n, p[0]);
    let face = work.faces.find((f) => f.wall === wall && dot(f.n, n) > 1 - 1e-6 && Math.abs(f.at - d) <= FLUSH);
    if (!face) {
      const u = Math.hypot(n[0], n[1]) > 1e-6 ? unit([0 - n[1], n[0], 0]) : ([1, 0, 0] as V3);
      work.faces.push((face = { room: work, n, at: d, u, v: cross(n, u), tris: [], area: 0, wall, z: [Infinity, -Infinity], holes: [], off: 0, walls: [] }));
    }
    const flat = p.map((q): P2 => [dot(q, face.u), dot(q, face.v)]) as [P2, P2, P2];
    face.tris.push(areaOf(flat) < 0 ? (flat.reverse() as [P2, P2, P2]) : flat);
    face.area += area;
    for (const q of p) face.z = [Math.min(face.z[0], q[2]), Math.max(face.z[1], q[2])];
  }
  gauge.around = rimsOf(ground).reduce((n, [p, q]) => n + Math.hypot(q[0] - p[0], q[1] - p[1]), 0);
  const widest = levels.reduce((m, l) => (l.area > m.area ? l : m), { z: work.faces.reduce((m, f) => Math.min(m, f.z[0]), Infinity), area: 0 });
  work.base = widest.z;
  work.top = Math.max(high, work.faces.reduce((m, f) => Math.max(m, f.z[1]), -Infinity));
  if (high > -Infinity) [gauge.low, gauge.high] = [low - widest.z, high - widest.z];
  // 이웃한 면과 조금씩 꺾인 면이 여럿이면 둥근 벽을 나눈 것이다
  const walls = work.faces.filter((f) => f.wall);
  gauge.bent = walls.filter((f) => walls.some((g) => ((c) => c > 0.86 && c < 0.9994)(dot(f.n, g.n)))).length > 3;
  // 층 평면의 넓이 글과 같은 셈(roomtext.ts): 그 층을 자르는 높이의 윤곽
  const z = floor ? floor.z + PLAN_CUT_HEIGHT : NaN;
  if (straddles(shape!.bbox, z, 2) && Number.isFinite(z)) {
    const cut = { z, shift: [0, 0, 0], toMetre: 1 };
    let sum = 0;
    for (const m of shape!.meshes) {
      const seg: number[] = [];
      cutEdges(m, cut, seg);
      if (seg.length) for (const r of cutRegions(m, seg, undefined)) r.forEach((p, i) => (sum += Math.abs(areaOf(Array.from({ length: p.length / 2 }, (_, k): P2 => [p[k * 2]!, p[k * 2 + 1]!]))) * (i ? -1 : 1)));
    }
    if (sum > 0) gauge.contour = sum;
  }
  return work;
}

/** 한 높이의 단면: 방을 막는 것들의 변과, 닫히지 않은 선(어느 쪽을 보는지 모른다) */
interface Section {
  edges: Shelf<{ e: Edge; from: CutElement }>;
}
function* sectionAt(z: number, hard: readonly CutElement[]): Paced<Section> {
  const edges = new Shelf<{ e: Edge; from: CutElement }>();
  const cut = { z, shift: [0, 0, 0], toMetre: 1 };
  let [n, part] = [0, 0];
  for (const el of hard) {
    if (!straddles(el.bbox, z, 2)) continue;
    if (++n % 32 === 0) yield;
    for (const m of el.meshes) {
      const seg: number[] = [];
      cutEdges(m, cut, seg);
      if (!seg.length) continue;
      const regions = cutRegions(m, seg, undefined);
      const list = regions.length ? edgesOf(regions, el.id, part, true) : joinSegments(seg, joinTol(seg)).flatMap(({ points: p }) => p.flatMap((_, i): Edge[] => {
        if (i % 2 || i + 3 >= p.length) return [];
        const [a, b]: [P2, P2] = [[p[i]!, p[i + 1]!], [p[i + 2]!, p[i + 3]!]];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        return len > 1e-6 ? [{ p: a, q: b, n: [0, 0], len, id: el.id, part: 0, wall: true, bent: false, cap: false, beside: [] }] : [];
      }));
      part += regions.length;
      for (const e of list) edges.add(boxOf([...e.p, ...e.q]), { e, from: el });
    }
  }
  return { edges };
}

/** 면 f를 덮은 것 하나: 가로 구간과, 면에서 떨어진 거리(면의 바깥이 +). 면이 벽의 속을 지나는 데면 d가 NaN이다 */
interface Cover {
  span: Span;
  d: number;
  glass: boolean;
  from: CutElement;
}
/** 높이 h에서 면 f의 구간들(spans)을 덮는 벽면들(가까운 것부터)과, 면이 벽의 속을 지나는 데들(벽의 가운데 선까지 그린 방의 귀) */
function coverOf(f: Face, h: number, { edges }: Section, spans: readonly Span[]): Cover[] {
  if (!spans.length) return [];
  const flat = Math.hypot(f.n[0], f.n[1]);
  const n: P2 = [f.n[0] / flat, f.n[1] / flat];
  /** 가로 자리 s에서 이 높이의 점 */
  const point = (s: number): P2 => [f.u[0] * s + f.v[0] * h + f.n[0] * f.at, f.u[1] * s + f.v[1] * h + f.n[1] * f.at];
  const [p, q] = [point(spans.reduce((m, x) => Math.min(m, x[0]), Infinity)), point(spans.reduce((m, x) => Math.max(m, x[1]), -Infinity))];
  const box = boxOf([...p, ...q]);
  const out: Cover[] = [];
  /** 면이 놓인 선이 저마다의 단면과 만나는 자리들 */
  const met = new Map<number, { at: number[]; from: CutElement }>();
  const seen = new Set<Edge>();
  edges.some([box[0] - NEAR, box[1] - NEAR, box[2] + NEAR, box[3] + NEAR], ({ e, from }) => {
    if (seen.has(e)) return false;
    seen.add(e);
    const glass = GLASS.test(from.layer);
    const [i, j] = [e.p, e.q].map((x) => (x[0] - p[0]) * n[0] + (x[1] - p[1]) * n[1]) as [number, number];
    if (!glass && (e.n[0] || e.n[1]) && i > 0 !== j > 0) {
      const at = [0, 1].reduce((s, k) => s + (e.p[k]! + ((e.q[k]! - e.p[k]!) * i) / (i - j)) * f.u[k]!, 0);
      met.get(e.part)?.at.push(at) ?? met.set(e.part, { at: [at], from });
    }
    const facing = e.n[0] * n[0] + e.n[1] * n[1];
    // 벽은 방을 보는 면만. 유리벽의 틀과 닫히지 않은 벽은 어느 쪽이든
    if (!glass && (e.n[0] || e.n[1]) && facing > -0.98) return false;
    if (!glass && !(e.n[0] || e.n[1]) && Math.abs((e.q[0] - e.p[0]) * n[0] + (e.q[1] - e.p[1]) * n[1]) > 0.2 * e.len) return false;
    const mid: P2 = [(e.p[0] + e.q[0]) / 2, (e.p[1] + e.q[1]) / 2];
    const d = (mid[0] - p[0]) * n[0] + (mid[1] - p[1]) * n[1];
    if (Math.abs(d) > NEAR) return false;
    const [a, b] = [e.p, e.q].map((x) => x[0] * f.u[0] + x[1] * f.u[1]) as Span;
    out.push({ span: [Math.min(a, b), Math.max(a, b)], d, glass, from });
    return false;
  });
  out.sort((x, y) => Math.abs(x.d) - Math.abs(y.d));
  for (const { at, from } of met.values()) for (const [i, s] of at.sort((x, y) => x - y).entries()) if (i % 2) out.push({ span: [at[i - 1]!, s], d: NaN, glass: false, from });
  return out;
}

/**
 * 높이 z에서 면 f를 덮은 것들 가운데 이 면의 벽인 것(105차): 문이나 창 너머로 보이는 다른 벽의 구간을 뺀다. 개구부 요소 없이 벽의 형상에만 파인 자리는, 천장 바로 밑에서 그 앞을 같은 벽이 막고 있으면 그렇다
 */
function* ownOf(f: Face, z: number, spans: readonly Span[], section: (z: number) => Paced<Section>): Paced<Cover[]> {
  const h = heightIn(f, z);
  const all = coverOf(f, h, yield* section(z), spans);
  const holes = f.holes.flatMap((o) => (o.mid === undefined ? [] : spansAt([o.ring], h).map((span) => ({ span, d: o.mid! }))));
  // 방의 건너편에 선 벽은 이 면의 앞벽이 아니다: 벽에서 0.6 m 안에 선 기둥의 옆면에서, 건너편 벽의 바깥 면이 기둥의 제 벽을 가린 것으로 보았다(123차)
  const solid = (c: Cover): boolean => !c.glass && c.d > 0 - APART && /^IfcWall/.test(c.from.layer);
  const top = f.z[1] - SHORT;
  if (top > z && all.some((c) => solid(c) && all.some((n) => solid(n) && c.d > n.d + APART))) {
    // 같은 벽이 이 높이에도 남아 있을 때만(문설주): 천장에 붙인 상자는 그 뒤의 벽을 가리지 않는다
    const over = coverOf(f, heightIn(f, top), yield* section(top), spans);
    for (const o of over) if (solid(o) && all.some((n) => n.from === o.from && Math.abs(n.d - o.d) < FLUSH)) holes.push({ span: o.span, d: o.d + APART - BEHIND });
  }
  return holes.length ? all.flatMap((c) => (c.glass || !(c.d > 0) ? [c] : minus([c.span], holes.filter((o) => c.d > o.d + BEHIND).map((o) => o.span)).map((span) => ({ ...c, span })))) : all;
}

/** 요소의 형상에서 점 (x, y)의 위(up) 또는 아래로 z에서 가장 가까운 면의 높이. 없으면 끝없는 수. way가 top이면 가장 높은 면 */
function reachOf(el: CutElement, x: number, y: number, z: number, way: 'up' | 'down' | 'top'): number {
  const { P, T } = soup(el);
  let best = way === 'up' ? Infinity : -Infinity;
  for (let i = 0; i + 2 < T.length; i += 3) {
    const [a, b, c] = [T[i]!, T[i + 1]!, T[i + 2]!];
    const [ax, ay, bx, by, cx, cy] = [P[a]! - x, P[a + 1]! - y, P[b]! - x, P[b + 1]! - y, P[c]! - x, P[c + 1]! - y];
    const [u, v, w] = [bx * cy - by * cx, cx * ay - cy * ax, ax * by - ay * bx];
    const s = u + v + w;
    if (Math.abs(s) < 1e-9 || (u > 0 || v > 0 || w > 0) === (u < 0 || v < 0 || w < 0)) continue;
    const h = (P[a + 2]! * u + P[b + 2]! * v + P[c + 2]! * w) / s;
    if (way === 'up' ? h > z && h < best : (way === 'top' || h < z) && h > best) best = h;
  }
  return best;
}

/** 개구부 하나: 벽을 보는 단위 벡터와 가운데, 볼록한 둘레의 점들 */
export interface Opening {
  n: V3;
  mid: V3;
  ring: V3[];
  kind?: JoineryKind;
  id?: ExpressId;
  pass?: boolean;
}
const spread = (P: ArrayLike<number>, a: ArrayLike<number>): Span => {
  let [lo, hi] = [Infinity, -Infinity];
  for (let i = 0; i + 2 < P.length; i += 3) ((v) => ([lo, hi] = [Math.min(lo, v), Math.max(hi, v)]))(P[i]! * a[0]! + P[i + 1]! * a[1]! + P[i + 2]! * a[2]!);
  return [lo, hi];
};
/** 점들을 틀(폭 · 앞 · 위)에서 본 볼록한 둘레로 */
function openingOf(P: ArrayLike<number>, [X, Y, Z]: readonly ArrayLike<number>[], deep: number, kind?: JoineryKind): Opening {
  const flat = hullOf(Array.from({ length: Math.floor(P.length / 3) }, (_, i): P2 => [0, 1, 2].reduce(([x, z], k) => [x + P[i * 3 + k]! * X![k]!, z + P[i * 3 + k]! * Z![k]!], [0, 0] as P2)), 1e-6);
  const to = ([x, z]: P2): V3 => [0, 1, 2].map((k) => X![k]! * x + Y![k]! * deep + Z![k]! * z) as V3;
  const [x, z] = [0, 1].map((i) => (flat.reduce((m, p) => Math.min(m, p[i]!), Infinity) + flat.reduce((m, p) => Math.max(m, p[i]!), -Infinity)) / 2) as P2;
  return { n: [Y![0]!, Y![1]!, Y![2]!], mid: to([x, z]), ring: flat.map(to), ...(kind ? { kind } : {}) };
}
/** 창호표의 문과 창에서. 형상도 개구부도 없으면 자리를 모른다 */
function fitted({ one, kind }: { one: Gauged; kind: JoineryKind }): Opening[] {
  const { frame, said, shape, box, by } = one;
  if (by !== 'opening' && by !== 'frame') return [];
  const P = by === 'opening' ? said.opening! : [...soup(shape!).P, ...(said.rim ?? [])];
  const [a, b] = spread(P, frame[1]!);
  // 개구부를 벽보다 훨씬 깊게 적은 파일은 문틀의 자리를 쓴다
  return [openingOf(P, frame, b - a > 1.5 && box ? (box[4] + box[5]) / 2 : (a + b) / 2, kind)];
}
/** 문도 창도 하나만 끼워지지 않은 개구부: 벽에서 그 둘레의 가장 넓은 세로 면이 보는 쪽이 앞이다 */
export function bareOf({ points, wall, empty }: BareHole): Opening[] {
  if (!wall || points.length < 9) return [];
  const b = [0, 1, 2].map((k) => spread(points, [Number(k === 0), Number(k === 1), Number(k === 2)]));
  const [x, y] = [(b[0]![0] + b[0]![1]) / 2, (b[1]![0] + b[1]![1]) / 2];
  const reach = Math.hypot(b[0]![1] - b[0]![0], b[1]![1] - b[1]![0]) / 2 + 0.3;
  const { P, T } = soup(wall);
  const by = new Map<string, V3>();
  for (let i = 0; i + 2 < T.length; i += 3) {
    const p = [0, 1, 2].map((k) => T[i + k]!) as V3;
    const [X, Y] = [0, 1].map((k) => p.map((j) => P[j + k]!));
    if (X!.every((v) => v < x - reach) || X!.every((v) => v > x + reach) || Y!.every((v) => v < y - reach) || Y!.every((v) => v > y + reach)) continue;
    const m = cross([0, 1, 2].map((k) => P[p[1] + k]! - P[p[0] + k]!), [0, 1, 2].map((k) => P[p[2] + k]! - P[p[0] + k]!));
    if (Math.abs(m[2]) > 0.3 * Math.hypot(...m)) continue;
    const s = m[0] > 1e-9 || (Math.abs(m[0]) <= 1e-9 && m[1] > 0) ? 1 : -1;
    const key = [m[0], m[1]].map((v) => Math.round((v * s * 50) / Math.hypot(m[0], m[1]))).join();
    const sum = by.get(key) ?? [0, 0, 0];
    by.set(key, [sum[0] + m[0] * s, sum[1] + m[1] * s, 0]);
  }
  const best = [...by.values()].reduce((m, v) => (Math.hypot(...v) > Math.hypot(...m) ? v : m), [0, 0, 0] as V3);
  if (!(Math.hypot(...best) > 0)) return [];
  const n = unit(best);
  const [lo, hi] = spread(points, n);
  return [{ ...openingOf(points, [[n[1], 0 - n[0], 0], n, [0, 0, 1]], (lo + hi) / 2), pass: empty }];
}

/** 방들을 잰다. all은 장면의 모든 요소 가운데 방을 막을 수 있는 것을 고를 것들. 형상이 없는 방은 답에 없다. shells를 주면 방마다의 면과 거기 난 개구부를 담는다(89차 전개도) */
export function* gaugeRooms(rooms: readonly RoomIn[], of: ReadonlyMap<ExpressId, { kind: JoineryKind; one: Gauged }>, bare: readonly BareHole[], all: readonly CutElement[], shells?: Map<ExpressId, Shell>): Paced<Map<ExpressId, RoomGauge>> {
  const out = new Map<ExpressId, RoomGauge>();
  const works: Work[] = [];
  const faces = new Shelf<Face>();
  for (const r of rooms) {
    yield;
    const work = r.shape && facesOf(r);
    if (!work) continue;
    works.push(work);
    out.set(r.id, work.gauge);
    shells?.set(r.id, work);
    for (const f of work.faces) faces.add(boxOf(f.tris.flat().flatMap(([s, t]) => [0, 1].map((k) => f.u[k]! * s + f.v[k]! * t + f.n[k]! * f.at))), f);
  }
  // 개구부마다 양쪽에서 가장 가까운 면에
  let count = 0;
  /** 그 면이 뚫렸는지 볼 것: 가까운 쪽과 먼 쪽의 면들, 개구부의 가운데 높이, 뺀 면의 방에서 덜 셀 종류 */
  const doubts: { near: readonly Face[]; far: readonly Face[]; key: number; z: number; less: (f: readonly Face[]) => void }[] = [];
  const lessBy = (kind: JoineryKind | undefined) => (rooms: Iterable<Work>): void => {
    if (kind) for (const { gauge } of rooms) ((n) => (n > 1 ? gauge.marks.set(kind, n - 1) : gauge.marks.delete(kind)))(gauge.marks.get(kind)!);
  };
  const put = ({ n, mid, ring, kind, id, pass = false }: Opening): void => {
    const key = ++count;
    const [x0, y0, x1, y1] = boxOf(ring.flatMap((p) => [p[0], p[1]]));
    const seen = new Set<Face>();
    const met: { f: Face; s: number; mid: number; ring: P2[]; way: 1 | -1 }[] = [];
    faces.some([x0 - REACH, y0 - REACH, x1 + REACH, y1 + REACH], (f) => {
      if (seen.has(f)) return false;
      seen.add(f);
      const facing = dot(f.n, n);
      const s = dot(f.n, mid) - f.at;
      if (Math.abs(facing) < 0.85 || s < -PAST || s > REACH) return false;
      const flat = ring.map((p): P2 => [dot(p, f.u), dot(p, f.v)]);
      if (areaOf(flat) < 0) flat.reverse();
      if (f.tris.reduce((a, t) => a + Math.abs(areaOf(clip(flat, t))), 0) > 1e-3) met.push({ f, s: Math.abs(s), mid: s, ring: flat, way: facing > 0 ? 1 : -1 });
      return false;
    });
    const sides = ([1, -1] as const).map((way) => ({ way, s: met.reduce((m, x) => (x.way === way ? Math.min(m, x.s) : m), Infinity) })).sort((a, b) => a.s - b.s);
    const [here, there] = sides.map(({ way, s }) => met.filter((m) => m.way === way && m.s <= s + LAYER).map((m) => m.f)) as [Face[], Face[]];
    const less = lessBy(kind);
    if (there.length && sides[1]!.s > DOUBT) doubts.push({ near: here, far: there, key, z: mid[2], less: (l) => less(new Set(l.map((f) => f.room))) });
    for (const way of [1, -1] as const) {
      const own = met.filter((m) => m.way === way);
      const least = own.reduce((m, x) => Math.min(m, x.s), Infinity);
      const near = own.filter((m) => m.s <= least + LAYER);
      const [flush, proud] = [true, false].map((x) => near.filter((m) => m.s <= least + 5e-3 === x).map((m) => m.f)) as [Face[], Face[]];
      // 앞면에서 뺀 것이 그 방의 다른 면에 남으면 덜 세지 않는다
      for (const f of proud) doubts.push({ near: flush, far: [f], key, z: mid[2], less: () => (near.some((m) => m.f.room === f.room && m.f.holes.some((o) => o.key === key)) ? undefined : less([f.room])) });
      for (const m of near) m.f.holes.push({ ring: m.ring, pass, id, kind, key, mid: m.mid });
      for (const { gauge } of new Set(near.map((m) => m.f.room))) {
        if (kind) gauge.marks.set(kind, (gauge.marks.get(kind) ?? 0) + 1);
      }
    }
  };
  for (const [id, v] of of) {
    yield;
    for (const o of fitted(v)) put({ ...o, id });
  }
  for (const h of bare) {
    yield;
    bareOf(h).forEach(put);
  }
  const hard = all.filter((e) => !e.empty && HARD.test(e.layer));
  const cuts = new Map<number, Section>();
  const section = function* (z: number): Paced<Section> {
    const key = Math.round(z * 1e3);
    let s = cuts.get(key);
    if (!s) cuts.set(key, (s = yield* sectionAt(key / 1e3, hard)));
    return s;
  };
  for (const { near, far, key: own, z, less } of doubts) {
    const at = yield* section(z + ASIDE);
    /** 이 면의 벽에 난 다른 개구부인지: 개구부의 가운데가 이 개구부보다 면에 가깝다. 문도 창도 끼워지지 않은 것은 겹벽의 안쪽 겹에 낸 이 창의 자리일 수 있다: 두 가운데가 가깝고 창보다 얼마 크지 않은 것이다 */
    const other = (o: Face['holes'][number], mine: Face['holes'][number]): boolean => {
      if (o.key === undefined || o.key === own || Math.abs(o.mid!) > Math.abs(mine.mid!) - BEHIND) return false;
      const [a, b] = [boxOf(o.ring.flat()), boxOf(mine.ring.flat())];
      return !!o.kind || Math.abs(mine.mid! - o.mid!) > NEAR || a.some((v, i) => (i < 2 ? b[i]! - v : v - b[i]!) > REVEAL);
    };
    /** 개구부의 자리를 벽이 다 막고 있는지. 그 벽의 다른 문이나 창이나 통로(133차)가 뚫은 데는 이 개구부가 뚫은 것이 아니다(115차 — 좁은 틈을 두고 마주 선 두 벽의 창) */
    const shut = (f: Face): boolean => {
      const mine = f.holes.find((o) => o.key === own);
      const all = spansAt(f.holes.filter((o) => o.key === own).map((o) => o.ring), heightIn(f, z));
      const spans = minus(all, minus(all, spansAt(f.tris, heightIn(f, z))));
      const rest = minus(spans, mine ? spansAt(f.holes.filter((o) => other(o, mine)).map((o) => o.ring), heightIn(f, z)) : []);
      return spans.length > 0 && lengthOf(minus(rest, coverOf(f, heightIn(f, z), at, rest).filter((c) => /^IfcWall/.test(c.from.layer) && Math.abs(c.d) < NEAR / 2).map((c) => c.span))) < 0.1 * lengthOf(spans);
    };
    if (near.every(shut) || !far.every(shut)) continue;
    for (const f of far) f.holes = f.holes.filter((o) => o.key !== own);
    less(far);
  }
  for (const work of works) {
    yield;
    const { gauge, base, top } = work;
    const z = (top - base > PLAN_CUT_HEIGHT + 0.1 ? base + PLAN_CUT_HEIGHT : (base + top) / 2) + ASIDE;
    /** 면마다 두 높이에서 본 구간들과 그것을 덮은 것: 단면의 높이와, 천장이 그보다 낮은 데는 바닥 가까이 */
    const looked: { f: Face; views: { z: number; spans: Span[]; cover: Cover[] }[] }[] = [];
    for (const f of work.faces) {
      if (!f.wall || f.z[0] >= z) continue;
      const low = f.z[0] + KNEE + ASIDE;
      const high = f.z[1] > z ? spansAt(f.tris, heightIn(f, z)) : [];
      const under = low < z && f.z[1] > low ? minus(spansAt(f.tris, heightIn(f, low)), high).filter(([a, b]) => b - a > SHORT) : [];
      looked.push({ f, views: [
        ...(high.length ? [{ z, spans: high, cover: yield* ownOf(f, z, high, section) }] : []),
        ...(under.length ? [{ z: low, spans: under, cover: yield* ownOf(f, low, under, section) }] : []),
      ] });
    }
    gauge.walled = looked.some((l) => l.views.some((v) => v.cover.length > 0));
    let [into, shy] = [0, 0];
    for (const { f, views } of looked) {
      if (!gauge.walled) break;
      const whole = lengthOf(views.flatMap((v) => v.spans));
      for (const { spans, cover } of views) {
        // 윤곽과 벽면: 가까운 벽면부터 아직 덮지 않은 데를 덮은 길이
        let rest = spans;
        for (const c of cover) {
          if (c.glass || Number.isNaN(c.d)) continue;
          const next = minus(rest, [c.span]);
          const long = lengthOf(rest) - lengthOf(next);
          if (long >= 0.3 || long > whole / 2) {
            into = Math.max(into, -c.d);
            shy = Math.max(shy, c.d);
          }
          rest = next;
          if (long && !/Proxy/.test(c.from.layer) && !f.walls.includes(c.from.id)) f.walls.push(c.from.id);
        }
        // 유리벽: 판과 틀을 이어 한 구간으로 보고, 그 요소들의 높이까지
        const panes = cover.filter((c) => c.glass);
        for (const [a, b] of minus(spans, minus(spans, panesOf(cover).map(([p, q]): Span => [p + PANE, q - PANE]))).flatMap((s) => minus([s], cover.filter((c) => !c.glass).map((c) => c.span)))) {
          if (b - a < GAP) continue;
          const own = panes.filter(({ span: [p, q] }) => q > a && p < b).map((c) => c.from.bbox!);
          const [lo, hi] = [own.reduce((m, x) => Math.min(m, x[2]!), Infinity), own.reduce((m, x) => Math.max(m, x[5]!), -Infinity)].map((v) => heightIn(f, v)) as Span;
          const before = union(f);
          const hole: Face['holes'][number] = { ring: [[a, lo], [b, lo], [b, hi], [a, hi]], pass: false, glass: true };
          f.holes.push(hole);
          hole.net = union(f) - before;
          gauge.glass += hole.net;
        }
      }
      if (shells) f.off = yield* offOf(f, views, section);
      const foot = f.tris.flat().reduce((m, p) => Math.min(m, p[1]), Infinity);
      /** 벽이 아닌 데를 면에서 뺀다(문과 창을 빼지 않은 넓이에서도) */
      const lose = ([a, b]: Span, from: number, to: number): void => {
        const ring: P2[] = [[a, from], [b, from], [b, to], [a, to]];
        const gone = f.tris.reduce((n, t) => n + Math.abs(areaOf(clip(ring, t))), 0);
        f.area -= gone;
        f.holes.push({ ring, pass: false, open: true });
        gauge.net += gone;
      };
      /** 구간의 가운데에서 그 벽을 따라 z의 위아래로 */
      const edge = (c: Cover, [a, b]: Span, from: number, way: 'up' | 'down' | 'top'): number => {
        const [s, h] = [(Math.max(c.span[0], a) + Math.min(c.span[1], b)) / 2, heightIn(f, from)];
        return reachOf(c.from, ...([0, 1].map((k) => f.u[k]! * s + f.v[k]! * h + f.n[k]! * (f.at + c.d + 0.02)) as P2), from, way);
      };
      /** 구간이 면의 끝에 닿았으면 그 너머로 같은 벽면이 다시 나올 때까지 */
      const beyond = ([a, b]: Span, seen: typeof views): Span => {
        const jambs = seen.flatMap((v) => v.cover.flatMap((c) => (!c.glass && Math.abs(c.d - f.off) < TOP ? [c.span] : [])));
        return [jambs.reduce((m, [, q]) => (q <= a + FLUSH ? Math.max(m, q) : m), -Infinity), jambs.reduce((m, [p]) => (p >= b - FLUSH ? Math.min(m, p) : m), Infinity)];
      };
      const rings = f.holes.filter((o) => !o.glass).map((o) => o.ring);
      const gaps = merged(views.flatMap(({ z: at, spans, cover }) => minus(spans, [...cover.map((c) => c.span), ...panesOf(cover), ...spansAt(rings, heightIn(f, at))]))).filter(([a, b]) => b - a >= GAP);
      for (const wide of gaps) {
        const tall = heightOf(f, topOf(f, wide)[1]);
        const from = tall > z ? z : f.z[0] + KNEE + ASIDE;
        // 위에 벽이 걸쳐 있으면 그 밑면까지가 통로다. 천장이 기울었으면 그 구간에서 가장 높은 데를 본다
        const over = tall - TOP > from + SHORT ? coverOf(f, heightIn(f, tall - TOP), yield* section(tall - TOP), [wide]).filter((c) => !c.glass) : [];
        const under = f.z[0] + FOOT + ASIDE < from - SHORT ? coverOf(f, heightIn(f, f.z[0] + FOOT + ASIDE), yield* section(f.z[0] + FOOT + ASIDE), [wide]).filter((c) => !c.glass) : [];
        // 가운데 선까지 그린 방의 귀에서 직각인 벽에 창이 나 있으면 단면에서는 비어 보인다: 위나 밑에서 벽의 속이면 트인 데가 아니다
        const ends = [...over, ...under].filter(({ d, span: [a, b] }) => Number.isNaN(d) && b - a <= NEAR && (a <= wide[0] + FLUSH || b >= wide[1] - FLUSH)).map((c) => c.span);
        const [gap] = minus([wide], ends).sort((a, b) => b[1] - b[0] - a[1] + a[0]);
        if (!gap || gap[1] - gap[0] < GAP) continue;
        // 걸친 벽을 토막으로 나눠 적었어도 통로는 하나다
        let told = false;
        for (const { span, c, sill } of partsOf(gap, over, GAP).flatMap(({ span: s, c: top }) => partsOf(s, under.filter((o) => o.d <= NEAR), GAP).map((p) => ({ span: p.span, c: top, sill: p.c })))) {
          for (const x of [sill, c]) if (x && !/Proxy/.test(x.from.layer) && !f.walls.includes(x.from.id)) f.walls.push(x.from.id);
          const [lintel, low] = [c ? edge(c, span, from, 'up') : Infinity, sill ? edge(sill, span, from, 'down') : -Infinity];
          const bottom = low > -Infinity ? heightIn(f, low) : foot;
          // 걸친 벽의 밑면이 그 자리의 천장보다 높으면 방에서는 보이지 않는다
          if (lintel < heightOf(f, topOf(f, span)[1]) - TOP) f.holes.push({ ring: [[span[0], bottom], [span[1], bottom], [span[1], heightIn(f, lintel)], [span[0], heightIn(f, lintel)]], pass: !told, past: beyond(span, views) }), (told = true);
          else {
            gauge.open += span[1] - span[0];
            lose(span, bottom, heightIn(f, f.z[1]) + 1);
          }
        }
      }
      // 천장에 닿지 않는 벽: 그 위는 벽이 아니다. 천장이 기운 데에서는 벽도 따라 기울었는지 알 수 없어 보지 않는다
      const main = views.find((v) => v.z === z);
      for (const wall of main ? minus(main.spans, gaps) : []) {
        const [flat, tall] = topOf(f, wall).map((v) => heightOf(f, v)) as Span;
        if (tall - flat > OFF || tall - SHORT <= z + SHORT) continue;
        const h = heightIn(f, tall - SHORT);
        const upper = coverOf(f, h, yield* section(tall - SHORT), [wall]);
        for (const bare of minus([wall], [...upper.map((c) => c.span), ...panesOf(upper), ...spansAt(rings, h)])) {
          if (bare[1] - bare[0] < GAP) continue;
          for (const { span, c } of partsOf(bare, main!.cover, Infinity)) {
            const end = !c ? Infinity : c.glass ? c.from.bbox![5]! : edge(c, span, z, 'top');
            if (!(end < tall - SHORT) || end < z) continue;
            gauge.short += span[1] - span[0];
            lose(span, heightIn(f, end), heightIn(f, tall) + 1);
          }
        }
      }
    }
    gauge.into = into > OFF ? into : 0;
    gauge.shy = shy > OFF ? shy : 0;
    gauge.skirt = gauge.around;
    for (const f of work.faces) {
      if (!f.wall) continue;
      gauge.gross += f.area;
      gauge.net += f.area - union(f);
      // 바닥까지 내려온 개구부와 트인 데는 걸레받이가 없다
      if (Math.abs(f.z[0] - base) > 0.3 || !f.holes.length) continue;
      const h = heightIn(f, f.z[0] + 0.02);
      const spans = spansAt(f.tris, h);
      gauge.skirt -= lengthOf(spans) - lengthOf(minus(spans, spansAt(f.holes.filter((o) => !o.glass).map((o) => o.ring), h)));
    }
    // 문이 끼워진 데의 다른 겹에 뚫린 개구부는 통로가 아니다
    gauge.passes = work.faces.reduce((n, f) => n + f.holes.filter((o) => o.pass && !f.holes.some((k) => !k.pass && areaOf(clip(o.ring, k.ring)) > areaOf(o.ring) / 2)).length, 0);
  }
  return out;
}
/** 방의 면에서 벽면까지의 거리(89차): 같은 거리의 벽면이 덮은 길이가 가장 긴 것(엇비슷하면 가까운 것 — 짧은 면에서는 옮긴 만큼 옆의 면에 걸친다). 창이 폭을 거의 다 차지해 단면에 벽이 반도 없으면 천장 바로 밑과 바닥 가까이에서도 본다. 벽인지 알 수 없는 것(IfcBuildingElementProxy)은 보지 않는다 */
function* offOf(f: Face, views: readonly { spans: Span[]; cover: Cover[] }[], section: (z: number) => Paced<Section>): Paced<number> {
  let best = { d: 0, long: 0 };
  const look = (list: typeof views): boolean => {
    const by = new Map<number, typeof best>();
    for (const { spans, cover } of list) {
      let rest: Span[] = spans;
      for (const c of cover) {
        if (c.glass || Number.isNaN(c.d) || /Proxy/.test(c.from.layer)) continue;
        const next = minus(rest, [c.span]);
        const key = Math.round(c.d * 1e3);
        const e = by.get(key) ?? { d: c.d, long: 0 };
        by.set(key, e);
        e.long += lengthOf(rest) - lengthOf(next);
        rest = next;
      }
    }
    const rank = (e: typeof best): number => e.long - Math.abs(e.d) / 2;
    for (const e of by.values()) if (e.long > FLUSH && (!best.long || rank(e) > rank(best) + FLUSH)) best = e;
    return best.long > lengthOf(list.flatMap((v) => v.spans)) / 2;
  };
  /** 멀리 있는 벽을 골랐으면 천장 바로 밑에서 한 번 더 본다(105차): 그 앞에 다른 벽이 폭의 반을 넘게 서 있으면 그것이 이 면의 벽이고, 고른 것은 폭을 다 차지한 통로 너머의 것이다 */
  const sure = function* (): Paced<number> {
    if (!(best.d > APART)) return best.d;
    const z = f.z[1] - SHORT;
    const spans = spansAt(f.tris, heightIn(f, z));
    const near = (yield* ownOf(f, z, spans, section)).filter((c) => /^IfcWall/.test(c.from.layer) && c.d < best.d - APART);
    return near.length && lengthOf(minus(spans, near.map((c) => c.span))) < lengthOf(spans) / 2 ? near[0]!.d : best.d;
  };
  if (look(views)) return yield* sure();
  for (const z of [f.z[1] - SHORT, f.z[0] + FOOT + ASIDE]) {
    const spans = spansAt(f.tris, heightIn(f, z));
    if (look([{ spans, cover: yield* ownOf(f, z, spans, section) }])) break;
  }
  return yield* sure();
}
/** 유리벽의 판과 틀을 이은 구간들 */
const panesOf = (cover: readonly Cover[]): Span[] => merged(cover.filter((c) => c.glass).map(({ span: [p, q] }): Span => [p - PANE, q + PANE]));
/** 구간을 덮은 것마다 나눈다(가까운 것부터). 덮지 않은 자투리가 least보다 짧으면 바로 옆의 것에 붙인다 */
function partsOf(whole: Span, cover: readonly Cover[], least: number): { span: Span; c?: Cover }[] {
  const out: { span: Span; c?: Cover }[] = [];
  let rest: Span[] = [whole];
  for (const c of cover) {
    if (Number.isNaN(c.d)) continue;
    const next = minus(rest, [c.span]);
    for (const span of minus(rest, next)) out.push({ span, c });
    rest = next;
  }
  const own = [...out];
  for (const span of rest) {
    if (!own.length || span[1] - span[0] >= least) out.push({ span });
    else {
      const apart = ({ span: [a, b] }: { span: Span }): number => Math.max(a - span[1], span[0] - b);
      const near = own.reduce((m, o) => (apart(o) < apart(m) ? o : m));
      near.span = [Math.min(near.span[0], span[0]), Math.max(near.span[1], span[1])];
    }
  }
  return out;
}
/** 구간에서 면의 위 끝이 가장 낮은 데와 높은 데(면의 세로 자리) */
function topOf(f: Face, [a, b]: Span): Span {
  const at = (s: number): number => f.tris.reduce((m, t) => t.reduce((n, p, i) => ((q) => (p[0] > s === q[0] > s ? n : Math.max(n, p[1] + ((q[1] - p[1]) * (s - p[0])) / (q[0] - p[0]))))(t[(i + 1) % 3]!), m), -Infinity);
  const all = [a + 1e-4, b - 1e-4, ...f.tris.flat().flatMap(([s]) => (s > a + 1e-4 && s < b - 1e-4 ? [s - 1e-5, s + 1e-5] : []))].map(at).filter(Number.isFinite);
  return [all.reduce((m, v) => Math.min(m, v), Infinity), all.reduce((m, v) => Math.max(m, v), -Infinity)];
}
/** 높이 z에서 면의 세로 자리 */
const heightIn = (f: Face, z: number): number => (z - f.n[2] * f.at) / f.v[2];
const heightOf = (f: Face, v: number): number => v * f.v[2] + f.n[2] * f.at;
/** 면에 비춘 개구부들이 차지하는 넓이: 겹친 데는 한 번만. 거의 같은 것이 겹쳤으면(겹벽의 두 개구부) 넓은 것 하나만 본다 */
function union(f: Face): number {
  const size = (r: readonly P2[]): number => f.tris.reduce((n, t) => n + Math.abs(areaOf(clip(r, t))), 0);
  const kept: P2[][] = [];
  for (const { ring } of [...f.holes].sort((a, b) => Math.abs(areaOf(b.ring)) - Math.abs(areaOf(a.ring)))) if (!kept.some((k) => Math.abs(areaOf(clip(ring, k))) > 0.99 * Math.abs(areaOf(ring)))) kept.push(ring);
  return kept.reduce((n, r, i) => n + size(r) - kept.slice(0, i).reduce((m, k) => ((both) => m + (both.length > 2 ? size(both) : 0))(clip(r, k)), 0), 0);
}
/** 겹친 파일이 앞 파일의 방과 같은 자리에 적은 방(건축의 방과 설비의 공간)을 뺀다: 평면의 글자(roomtext.ts)처럼 한 방의 속이 다른 방에 들면 같은 자리다 */
export function loneRooms(rooms: readonly RoomIn[]): RoomIn[] {
  if (!rooms.some((r) => fileOf(r.id))) return [...rooms];
  const kept: { r: RoomIn; region: number[][]; at: [number, number]; z: Span }[] = [];
  return rooms.filter((r) => {
    const b = r.shape?.bbox;
    if (!b) return true;
    const cut = { z: (b[2]! + b[5]!) / 2, shift: [0, 0, 0], toMetre: 1 };
    const region = r.shape!.meshes.flatMap((m) => ((seg) => (cutEdges(m, cut, seg), seg.length ? cutRegions(m, seg, undefined) : []))([] as number[])).sort((x, y) => Math.abs(loopArea(y[0]!)) - Math.abs(loopArea(x[0]!)))[0];
    if (!region) return true;
    const at = seat(region, 0.01, 0.01, [(b[0]! + b[3]!) / 2, (b[1]! + b[4]!) / 2]) ?? [(b[0]! + b[3]!) / 2, (b[1]! + b[4]!) / 2];
    const holds = (list: number[][], p: readonly number[]): boolean => list.reduce((on, l) => on !== inLoop(l, p[0]!, p[1]!), false);
    const twin = kept.some((o) => fileOf(o.r.id) !== fileOf(r.id) && Math.min(o.z[1], b[5]!) - Math.max(o.z[0], b[2]!) > (b[5]! - b[2]!) / 2 && (holds(o.region, at) || holds(region, o.at)));
    if (!twin) kept.push({ r, region, at, z: [b[2]!, b[5]!] });
    return !twin;
  });
}
