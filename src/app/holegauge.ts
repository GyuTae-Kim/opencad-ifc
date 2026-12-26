/**
 * 구멍 도면(100차)의 셈(순수 — DOM 없음): 모은 자리(holejobs.ts)마다 번호 · 필요한 크기 · 층 바닥에서의 높이 · 축이나 벽면에서의 거리 · 이미 난 개구부와 모자라는 만큼을 내고, 벽과 보마다 정면의 그림을 자른다. 종이에 놓는 것은 holesheet.ts.
 *
 * - 크기는 부재의 면에 곧게 뚫어 두 면의 단면을 모두 담는 것이다(pass.ts needed): 비스듬한 관은 두 면에서 어긋난 만큼 넓다. 사방에 넣은 여유를 더한다
 * - 여유는 갈래와 크기마다 다를 수 있다(101차 — holebook.ts spareOf). 크기는 보온을 뺀 관의 지름이나 긴 변이다
 * - 구멍 요청(48차)이 있으면 요청의 단면과도 견준다(101차): 요청에 담기는지는 관으로 본 것이라, 여유까지 든 구멍이 요청 밖으로 나간 만큼을 따로 적는다
 * - 자리는 늘 구멍의 가운데에서 잰다. 결정(2026-12-26): 이름 있는 축이 있으면 축에서 잰다(골조를 치기 전에는 벽이 없다). 없으면 바닥판의 구멍은 가장 가까운 벽면이나 판의 끝에서, 벽의 구멍은 보이는 벽의 귀에서 잰다.
 *   벽의 구멍은 벽을 따라 잰다: 축이 벽에 비스듬하면 축에 곧은 거리와 다르다
 * - 1 m 안에 모인 구멍은 같은 축에서 잰다: 축과 축의 한가운데에 놓인 관 다발이 두 축으로 갈리지 않게. 무리의 가운데에서 가장 가까운 축이다. 무리가 6 m를 넘으면(복도를 따라 늘어선 것) 저마다의 가까운 축이다
 * - 벽의 그림은 두께의 가운데에서 자른 윤곽이라 문과 창과 이미 난 개구부가 모두 나온다. 보는 쪽은 평면에서 왼쪽이 왼쪽으로(세로로 선 벽은 평면의 아래가 왼쪽으로) 보이는 쪽이다. 그 앞 20 mm를 자른 다른 벽과 기둥이 벽의 끝을 가리면 그 면이 보이는 귀다
 * - 이미 난 개구부는 그 윤곽에서 구멍의 가운데가 든 고리다(가운데가 들지 않았으면 겹친 것 가운데 가장 가까운 것). 네모면 변마다, 둥글면 반지름으로 모자라는 만큼을 잰다
 * - 보는 구멍의 폭에서 위아래로 남는 춤 가운데 가장 작은 것과, 보이는 두 끝에서의 거리를 준다. 되는지는 말하지 않는다. 사용자가 한계를 넣으면 견준다
 * - 일의 양: 부재마다 그 곁의 요소의 삼각형 수, 층마다 벽의 삼각형 수, 구멍마다 축의 수
 */
import type { ExpressId } from '../contracts';
import { cutRegions } from './beyond';
import { soup } from './ductgauge';
import type { HolesFound, Wrap } from './holejobs';
import { spareOf, type HoleSet } from './holebook';
import type { JoineryFloor } from './joinery';
import { axesBy, isJoin, needed, type Hole, type PassResult, type PassRow, type Site } from './pass';
import { axesOf, boxOf as leastBox } from './passgeom';
import { cutMesh, type CutElement, type Paced } from './plancut';
import { boxOf, readable, type Box } from './shelf';

export type P2 = [number, number];
export type V3 = [number, number, number];
/** 거리를 잰 데 하나: 축의 이름(없으면 벽면 · 끝)과 거리, 그 위의 점(장면 x, y)과 거기서 구멍 쪽 */
export interface Ref {
  tag: string;
  from: 'axis' | 'wall' | 'slab' | 'end';
  far: number;
  foot: P2;
  way: 'right' | 'left' | 'up' | 'down';
  /** 축이면 그 방향 */
  dir?: P2;
}
/** 이미 난 개구부: 크기와 모자라는 만큼(왼쪽 · 오른쪽 · 아래 · 위, 둥글면 반지름으로) */
export interface Made {
  dia: number;
  w: number;
  h: number;
  short: [left: number, right: number, down: number, up: number] | null;
  round: number;
}
export interface HoleItem {
  no: string;
  hole: Hole;
  /** 구멍에 든 관의 자리들 */
  rows: readonly PassRow[];
  floor: JoineryFloor | null;
  /** 바닥판처럼 누운 면을 지나는지 */
  slab: boolean;
  member: ExpressId;
  at: V3;
  need: { dia: number; w: number; h: number };
  /** 두께 가운데에서 필요한 구멍의 둘레(장면 좌표) */
  ring: V3[];
  /** 층의 바닥에서(층이 없으면 장면의 0에서) */
  low: number;
  mid: number;
  high: number;
  refs: Ref[];
  made: Made | null;
  /** 사방에 더한 여유(m) */
  spare: number;
  /** 맞춘 구멍 요청의 크기와, 이 구멍이 그 밖으로 나간 만큼 */
  ask: Made | null;
  /** 비스듬하면 두 면에서의 자리(가운데에서 어긋난 만큼: 보는 쪽 면, 뒤쪽 면 — 오른쪽과 위가 +) */
  lean: [P2, P2] | null;
  wrap: Wrap;
  systems: string[];
  /** 보: 위와 아래로 남는 춤, 왼쪽과 오른쪽 끝에서 가운데까지 */
  beam?: { up: number; down: number; left: number; right: number };
  /** 나란한 두 면이 없어 크기와 그림을 낼 수 없는 자리(굽은 벽) */
  blind?: true;
  /** 그림의 이름(벽이나 보의 그림, 바닥판이면 층의 평면) */
  cell: string;
}
/** 벽이나 보 하나의 정면. 가로는 u를 따라 잰 장면 좌표, 세로는 장면의 높이 */
export interface HoleView {
  no: string;
  id: ExpressId;
  name: string;
  cls: string;
  beam: boolean;
  floor: JoineryFloor | null;
  t: number;
  /** 보는 쪽(장면 x, y)과 그림의 오른쪽 */
  look: P2;
  u: P2;
  /** 부재의 윤곽(고리마다 가로, 세로 차례)과, 그 앞에 선 것들 */
  loops: number[][];
  front: { id: ExpressId; loops: number[][] }[];
  /** 보이는 두 끝과, 구멍 곁에 선 벽의 면들 */
  ends: P2;
  stops: number[];
  /** 그림을 지나는 축들. used는 어느 구멍의 거리를 잰 축인지 */
  axes: { tag: string; s: number; used: boolean }[];
  /** 층 바닥과 다른, 앞의 바닥판의 윗면(층 바닥에서) */
  decks: number[];
  holes: HoleItem[];
}
/** 층 하나의 평면 */
export interface HolePlan {
  key: string;
  floor: JoineryFloor | null;
  /** 바닥판의 구멍과, 벽과 보의 구멍 */
  slabs: HoleItem[];
  sides: { view: HoleView; holes: HoleItem[] }[];
  /** 바닥에서 1.2 m 위에서 자른 벽과 기둥, 구멍이 난 바닥판의 윤곽 */
  walls: { id: ExpressId; loops: number[][] }[];
  decks: { id: ExpressId; loops: number[][] }[];
}
export interface HolesMade {
  items: HoleItem[];
  views: HoleView[];
  plans: HolePlan[];
}

/** 누운 면으로 보는 법선의 z */
const FLAT = Math.SQRT1_2;
const FRONT = 0.02;
/** 한 무리로 보는 거리와, 무리가 이보다 길면 저마다 잰다(m) */
const GROUP = 1;
const LONG = 6;
const CUT = 1.2;
/** 같은 자리로 보는 차이(m) */
const SAME = 1e-3;
const dot = (a: ArrayLike<number>, b: ArrayLike<number>): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
const low = (l: readonly number[]): number => l.reduce((m, v) => Math.min(m, v), Infinity);
const high = (l: readonly number[]): number => l.reduce((m, v) => Math.max(m, v), -Infinity);
const crossOf = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** 틀 (u, v, n)에서 높이 w의 평면으로 자른 영역들(u, v 좌표의 고리들). clip을 주면 그 네모 안만 */
function sliceAt(e: CutElement, u: V3, v: V3, w: number, clip?: Box): number[][][] {
  const n = crossOf(u, v);
  return e.meshes.flatMap((m) => {
    const { P, T } = soup({ ...e, meshes: [m] });
    if (!P.length) return [];
    // 먼 좌표에서도 끝자리를 잃지 않게 첫 점에서 잰다
    const o = [P[0]!, P[1]!, P[2]!];
    const [a, b, c] = [dot(o, u), dot(o, v), dot(o, n)];
    const positions = new Float32Array(P.length);
    let [lo, hi] = [Infinity, -Infinity];
    for (let i = 0; i + 2 < P.length; i += 3) {
      const d = [P[i]! - o[0]!, P[i + 1]! - o[1]!, P[i + 2]! - o[2]!];
      const z = dot(d, n) + c - w;
      positions.set([dot(d, u), dot(d, v), z], i);
      [lo, hi] = [Math.min(lo, z), Math.max(hi, z)];
    }
    if (lo > 0 || hi < 0) return [];
    const M = m.matrix;
    const mirrored = !!M && dot([M[0]!, M[1]!, M[2]!], crossOf([M[4]!, M[5]!, M[6]!], [M[8]!, M[9]!, M[10]!])) < 0;
    const indices = Uint32Array.from(T, (_, i) => (mirrored ? T[i - (i % 3) + (2 - (i % 3))]! : T[i]!) / 3);
    const mesh = { positions, indices, closed: m.closed === true };
    const seg: number[] = [];
    cutMesh(mesh, 0, seg);
    if (!seg.length) return [];
    return cutRegions(mesh, seg, clip && [clip[0] - a, clip[1] - b, clip[2] - a, clip[3] - b]).map((r) => r.map((p) => p.map((x, i) => x + (i % 2 ? b : a))));
  });
}
/** 고리(x, y 차례) 안에 점이 드는지 */
export function within(p: readonly number[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if (p[i + 1]! > y !== p[j + 1]! > y && x < ((p[j]! - p[i]!) * (y - p[i + 1]!)) / (p[j + 1]! - p[i + 1]!) + p[i]!) inside = !inside;
  return inside;
}
/** 세로줄 s에서 고리가 덮은 구간들 */
const spansAt = (p: readonly number[], s: number): P2[] => {
  const at: number[] = [];
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if (p[i]! > s !== p[j]! > s) at.push(p[i + 1]! + ((p[j + 1]! - p[i + 1]!) * (s - p[i]!)) / (p[j]! - p[i]!));
  at.sort((a, b) => a - b);
  return at.flatMap((v, i): P2[] => (i % 2 ? [[at[i - 1]!, v]] : []));
};
/** 고리가 둥글면 그 가운데와 반지름 */
function circle(p: readonly number[]): { c: P2; r: number } | null {
  if (p.length < 24) return null;
  const [x0, y0, x1, y1] = boxOf(p);
  const [c, r]: [P2, number] = [[(x0 + x1) / 2, (y0 + y1) / 2], (x1 - x0 + y1 - y0) / 4];
  for (let i = 0; i < p.length; i += 2) if (Math.abs(Math.hypot(p[i]! - c[0], p[i + 1]! - c[1]) - r) > Math.max(1e-3, r * 0.02)) return null;
  return { c, r };
}
/** 구멍의 둘레(면 위의 좌표)가 이미 난 고리 밖으로 나간 만큼 */
function shortOf(ring: readonly P2[], need: { dia: number }, c: P2, loop: readonly number[]): Made {
  const [x0, y0, x1, y1] = boxOf(loop);
  const [w, h] = [x1 - x0, y1 - y0];
  const round = circle(loop);
  if (round) {
    const out = need.dia ? Math.hypot(c[0] - round.c[0], c[1] - round.c[1]) + need.dia / 2 : high(ring.map((p) => Math.hypot(p[0] - round.c[0], p[1] - round.c[1])));
    return { dia: round.r * 2, w, h, short: null, round: Math.max(0, out - round.r) };
  }
  const [xs, ys] = [ring.map((p) => p[0]), ring.map((p) => p[1])];
  return { dia: 0, w, h, short: [Math.max(0, x0 - low(xs)), Math.max(0, high(xs) - x1), Math.max(0, y0 - low(ys)), Math.max(0, high(ys) - y1)], round: 0 };
}
/** 이미 난 개구부의 고리: 구멍의 가운데가 든 것, 없으면 겹친 것 가운데 가운데가 가장 가까운 것 */
function openingIn(regions: readonly number[][][], ring: readonly P2[], c: P2): readonly number[] | null {
  const holes = regions.flatMap((r) => r.slice(1));
  const own = holes.filter((p) => within(p, ...c)).sort((a, b) => ((x, y) => (x[2] - x[0]) * (x[3] - x[1]) - (y[2] - y[0]) * (y[3] - y[1]))(boxOf(a), boxOf(b)))[0];
  if (own) return own;
  const b = boxOf(ring.flat());
  const far = (p: readonly number[]): number => ((x) => Math.hypot((x[0] + x[2]) / 2 - c[0], (x[1] + x[3]) / 2 - c[1]))(boxOf(p));
  return holes.filter((p) => ((x) => x[0] < b[2] - SAME && x[2] > b[0] + SAME && x[1] < b[3] - SAME && x[3] > b[1] + SAME)(boxOf(p))).sort((x, y) => far(x) - far(y))[0] ?? null;
}
const wayOf = ([x, y]: Readonly<P2>): Ref['way'] => (Math.abs(x) >= Math.abs(y) - 1e-9 ? (x >= 0 ? 'right' : 'left') : y >= 0 ? 'up' : 'down');

/** 선분들(x0, y0, x1, y1 차례)에서 점 p의 방향 ±d로 가장 가까운 것까지 */
function castTo(segs: readonly number[], p: P2, d: P2): { far: number; foot: P2 } | null {
  let best: { far: number; foot: P2 } | null = null;
  for (let i = 0; i + 3 < segs.length; i += 4) {
    const [ax, ay, bx, by] = [segs[i]! - p[0], segs[i + 1]! - p[1], segs[i + 2]! - p[0], segs[i + 3]! - p[1]];
    const [s, t] = [ax * d[1] - ay * d[0], bx * d[1] - by * d[0]];
    if (s > 0 === t > 0 || s === t) continue;
    const f = s / (s - t);
    const at = (ax + (bx - ax) * f) * d[0] + (ay + (by - ay) * f) * d[1];
    if (Math.abs(at) > SAME && (!best || Math.abs(at) < best.far)) best = { far: Math.abs(at), foot: [p[0] + d[0] * at, p[1] + d[1] * at] };
  }
  return best;
}
const segsOf = (loops: readonly (readonly number[])[]): number[] => loops.flatMap((p) => p.flatMap((_, i) => (i % 2 ? [] : [p[i]!, p[i + 1]!, p[(i + 2) % p.length]!, p[(i + 3) % p.length]!])));
/** 변들이 가장 길게 놓인 방향(직각끼리는 하나로 본다) */
function mainWay(segs: readonly number[]): P2 {
  const by = new Map<number, { long: number; x: number; y: number }>();
  for (let i = 0; i + 3 < segs.length; i += 4) {
    const [x, y] = [segs[i + 2]! - segs[i]!, segs[i + 3]! - segs[i + 1]!];
    const l = Math.hypot(x, y);
    const a = Math.atan2(y, x) * 4;
    const k = Math.round((((a / 4) * 180) / Math.PI + 360) % 90) % 90;
    const one = by.get(k) ?? { long: 0, x: 0, y: 0 };
    by.set(k, { long: one.long + l, x: one.x + Math.cos(a) * l, y: one.y + Math.sin(a) * l });
  }
  const best = [...by.values()].reduce<{ long: number; x: number; y: number } | null>((m, v) => (!m || v.long > m.long ? v : m), null);
  const a = best ? Math.atan2(best.y, best.x) / 4 : 0;
  return readable([Math.cos(a), Math.sin(a)]);
}
/** 점 at에서 잰 축들을, 무리의 가운데 around에서 가까운 차례로. 1 mm 안에서 같으면 파일의 차례(두 축의 한가운데에서 끝자리에 따라 갈리지 않게) */
function shared(axes: Site['axes'], at: V3, around: V3): ReturnType<typeof axesBy> {
  const own = new Map(axesBy(axes, at).map((x) => [x.i, x]));
  return axesBy(axes, around).sort((a, b) => Math.round(a.d * 1e3) - Math.round(b.d * 1e3) || a.i - b.i).flatMap(({ i }) => own.get(i) ?? []);
}
/** 구멍마다 그 무리(평면에서 1 m 안에 이어진 것)의 가운데. 무리가 너무 길면 제 자리. 일의 양: 수의 제곱(한 부재나 한 층의 구멍) */
function middles<T extends { at: V3 }>(list: readonly T[]): Map<T, V3> {
  const out = new Map<T, V3>();
  const left = new Set(list);
  for (const first of list) {
    if (!left.delete(first)) continue;
    const own = [first];
    for (const x of own) for (const y of left) if (Math.hypot(x.at[0] - y.at[0], x.at[1] - y.at[1]) <= GROUP) left.delete(y), own.push(y);
    const [a, b] = [[0, 1, 2].map((k) => low(own.map((x) => x.at[k]!))), [0, 1, 2].map((k) => high(own.map((x) => x.at[k]!)))];
    const mid = a.map((v, k) => (v + b[k]!) / 2) as V3;
    for (const x of own) out.set(x, Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!) > LONG ? x.at : mid);
  }
  return out;
}
/** 바닥판의 구멍에서 두 쪽으로 잰 거리: 축, 없으면 벽면, 그것도 없으면 바닥판의 끝 */
function refsOf(at: V3, around: V3, axes: Site['axes'], walls: readonly number[], deck: readonly number[], main: P2): Ref[] {
  const p: P2 = [at[0], at[1]];
  const list = shared(axes, at, around);
  const [one] = list;
  const two = one && list.find((x) => Math.abs(x.dir[0] * one.dir[1] - x.dir[1] * one.dir[0]) > 0.5);
  const out = [one, two].flatMap((x): Ref[] => (x ? [{ tag: x.tag, from: 'axis', far: x.far, foot: x.foot, way: wayOf([p[0] - x.foot[0], p[1] - x.foot[1]]), dir: x.dir }] : []));
  // 축이 한쪽뿐이면 그 축을 따라, 없으면 건물의 두 방향으로
  for (const d of out.length > 1 ? [] : out.length ? [out[0]!.dir!] : ([main, [0 - main[1], main[0]]] as P2[])) {
    const wall = castTo(walls, p, d);
    const got = wall ?? castTo(deck, p, d);
    if (got) out.push({ tag: '', from: wall ? 'wall' : 'slab', far: got.far, foot: got.foot, way: wayOf([p[0] - got.foot[0], p[1] - got.foot[1]]) });
  }
  // 가로로 잰 것부터
  const wide = ({ way }: Ref): number => (way === 'right' || way === 'left' ? 0 : 1);
  return out.sort((a, b) => wide(a) - wide(b));
}

/** 자리들을 구멍 도면의 구멍과 그림으로. holes는 묶었거나 묶지 않은 목록 */
export function* gaugeHoles(found: HolesFound, holes: readonly Hole[], set: HoleSet): Paced<HolesMade> {
  const { r, axes, solids } = found;
  const byId = new Map(solids.map((e) => [e.id, e]));
  const spare = sparesIn(found, set);
  const shapeOf = (part: number): CutElement[] => found.own(part).flatMap((id) => byId.get(id) ?? []);
  const items: (HoleItem & { u: V3; v: V3; range: P2 })[] = [];
  for (const hole of holes) {
    const rows = isJoin(hole) ? hole.rows.map((i) => r.list[i]!) : [hole];
    const slab = Math.abs(hole.n[2]) > FLAT;
    const floor = found.floorOf(hole, slab);
    const more = isJoin(hole) ? hole.spare : spare(hole);
    const need = needed(hole, more);
    // 그림의 틀: 바닥판은 평면의 x · y, 벽은 보는 사람의 오른쪽과 위
    const [fu, fv] = axesOf(hole.n);
    let [u, v] = [fu, fv];
    if (slab) [u, v] = Math.abs(hole.n[2]) > 0.9999 ? [[1, 0, 0], [0, 1, 0]] : hole.n[2] > 0 ? [fu, fv] : [fu, fv.map((x) => 0 - x) as V3];
    else {
      const flat = readable(((l) => [fu[0] / l, fu[1] / l] as P2)(Math.hypot(fu[0], fu[1])));
      u = [flat[0], flat[1], 0];
      v = Math.abs(hole.n[2]) < 1e-3 ? [0, 0, 1] : ((x) => (x[2] < 0 ? (x.map((c) => 0 - c) as V3) : x))(crossOf(hole.n, u));
    }
    const ring = ringOf(hole, need, fu, fv);
    const zs = ring.map((p) => p[2]);
    const z = floor?.z ?? 0;
    const span = [hole.t / 2, -hole.t / 2].map((h) => dot(hole.at, crossOf(u, v)) + h);
    const ids = [...new Set(rows.flatMap((x) => [x.run, ...(x.also < 0 ? [] : [x.also])]))].map((e) => found.whom(e).id);
    items.push({
      no: '', hole, rows, floor, slab, member: found.whom(hole.part).id, at: hole.at, need, ring, low: low(zs) - z, mid: hole.at[2] - z, high: high(zs) - z, refs: [], made: null, spare: more, ask: askOf(r, hole, ring, need, u, v),
      lean: leanOf(hole, u, v), wrap: rows.map((x) => found.wraps.get(x)).find(Boolean) ?? {}, systems: [...new Set(ids.flatMap((id) => found.systems.get(id) ?? []))], ...(hole.t && hole.cut ? {} : { blind: true as const }), cell: '', u, v, range: [low(span), high(span)],
    });
  }
  // 낮은 층부터, 층마다 바닥판 · 벽 · 보의 차례로, 부재마다 왼쪽부터
  const rank = (x: HoleItem): number => (x.slab ? 0 : /^Ifc(Beam|Member)/.test(found.whom(x.hole.part).cls) ? 2 : 1);
  const along = (x: (typeof items)[number]): number => dot(x.at, x.u);
  const first = new Map<number, number>();
  for (const x of items) first.set(x.hole.part, Math.min(first.get(x.hole.part) ?? Infinity, x.at[0] - x.at[1] * 1e-3));
  items.sort((a, b) => Number(!a.floor) - Number(!b.floor) || (a.floor?.z ?? 0) - (b.floor?.z ?? 0) || (a.floor?.key ?? '').localeCompare(b.floor?.key ?? '') || rank(a) - rank(b) || (a.slab ? 0 : first.get(a.hole.part)! - first.get(b.hole.part)! || a.hole.part - b.hole.part) || along(a) - along(b) || a.at[1] - b.at[1] || a.at[2] - b.at[2]);
  items.forEach((x, i) => (x.no = `OP${i + 1}`));
  yield;

  // 벽과 보마다: 같은 두 면 사이를 지나는 것끼리 그림 하나
  const views: HoleView[] = [];
  const groups = new Map<string, (typeof items)[number][]>();
  for (const x of items) if (!x.slab && !x.blind) ((k) => groups.get(k)?.push(x) ?? groups.set(k, [x]))(`${x.floor?.key} ${x.hole.part} ${x.u.map((c) => c.toFixed(3)).join()}`);
  for (const all of groups.values()) {
    // 두께의 구간이 겹치는 것끼리(ㄷ자로 적은 벽 하나의 두 날개는 따로)
    const parts: { range: P2; list: typeof all }[] = [];
    for (const x of [...all].sort((a, b) => a.range[0] - b.range[0])) {
      const last = parts.at(-1);
      if (last && x.range[0] < last.range[1] - SAME) last.list.push(x), (last.range[1] = Math.max(last.range[1], x.range[1]));
      else parts.push({ range: [...x.range], list: [x] });
    }
    for (const { range, list } of parts) {
      yield;
      const [one] = list;
      const { u, v } = one!;
      const who = found.whom(one!.hole.part);
      const beam = /^Ifc(Beam|Member)/.test(who.cls);
      const own = new Set(found.own(one!.hole.part));
      const shape = shapeOf(one!.hole.part);
      const w = (one!.range[0] + one!.range[1]) / 2;
      const regions = shape.flatMap((e) => sliceAt(e, u, v, w));
      const loops = regions.flat();
      const toward = crossOf(u, v);
      const box = boxOf(loops.flat());
      const wide: Box = [box[0] - 0.5, box[1] - 0.5, box[2] + 0.5, box[3] + 0.5];
      const spot = (x: HoleItem): P2 => [dot(x.at, u), dot(x.at, v)];
      // 보는 쪽 면의 바로 앞을 자른 다른 것들
      const front: HoleView['front'] = [];
      const plane = range[1] + FRONT;
      for (const e of solids) {
        if (own.has(e.id) || !/^Ifc(Wall|Column|Slab|Beam|CurtainWall|Footing|Roof)/.test(e.layer) || !e.bbox) continue;
        const b = e.bbox;
        const reach = [0, 1, 2].reduce<P2>(([lo, hi], k) => ((p, q) => [lo + Math.min(p, q), hi + Math.max(p, q)])(toward[k]! * b[k]!, toward[k]! * b[k + 3]!), [0, 0]);
        const side = [0, 1, 2].reduce<P2>(([lo, hi], k) => ((p, q) => [lo + Math.min(p, q), hi + Math.max(p, q)])(u[k]! * b[k]!, u[k]! * b[k + 3]!), [0, 0]);
        if (reach[0] > plane || reach[1] < plane || side[0] > wide[2] || side[1] < wide[0] || b[2]! > wide[3] + 1 || b[5]! < wide[1] - 1) continue;
        const got = sliceAt(e, u, v, plane, wide).flat();
        if (got.length) front.push({ id: e.id, loops: got });
      }
      /** 앞에 선 벽과 기둥이 구멍의 높이에서 차지한 데 */
      const blocks = front.flatMap(({ id, loops: l }) => (/^Ifc(Wall|Column|CurtainWall)/.test(byId.get(id)!.layer) ? l.map((p) => ({ b: boxOf(p), p })) : []));
      const [ends, stops]: [P2, Set<number>] = [[box[0], box[2]], new Set()];
      for (const { b } of blocks) {
        if (b[0] <= ends[0] + 0.05 && b[2] > ends[0] && b[2] < ends[1]) ends[0] = b[2];
        if (b[2] >= ends[1] - 0.05 && b[0] < ends[1] && b[0] > ends[0]) ends[1] = b[0];
      }
      const cross = axes.filter(({ points: q }) => q.length > 5 && ((x, y) => Math.abs(x * u[1] - y * u[0]) > 0.5 * Math.hypot(x, y))(q[q.length - 3]! - q[0]!, q[q.length - 2]! - q[1]!));
      const used = new Map<string, number>();
      const around = middles(list);
      for (const x of list) {
        const [s, h] = spot(x);
        const faces = blocks.flatMap(({ b }) => (b[1] < h && b[3] > h ? [b[0], b[2]] : [])).filter((f) => f > ends[0] + SAME && f < ends[1] - SAME);
        const [left, right] = [high([ends[0], ...faces.filter((f) => f <= s)]), low([ends[1], ...faces.filter((f) => f >= s)])];
        stops.add(left).add(right);
        // 벽의 가운데 면에서 축과 만나는 자리
        const near = shared(cross, x.at, around.get(x)!)[0];
        if (near) {
          const [dx, dy] = near.dir;
          const k = ((near.foot[0] - x.at[0]) * dy - (near.foot[1] - x.at[1]) * dx) / (u[0] * dy - u[1] * dx);
          used.set(near.tag, s + k);
          x.refs.push({ tag: near.tag, from: 'axis', far: Math.abs(k), foot: [x.at[0] + u[0] * k, x.at[1] + u[1] * k], way: wayOf([0 - u[0] * k, 0 - u[1] * k]), dir: near.dir });
        } else {
          // 꼭 가운데면 왼쪽에서(끝자리에 따라 갈리지 않게)
          const [end, k] = s - left <= right - s + SAME ? [left, left - s] : [right, right - s];
          x.refs.push({ tag: '', from: 'end', far: Math.abs(end - s), foot: [x.at[0] + u[0] * k, x.at[1] + u[1] * k], way: wayOf([0 - u[0] * k, 0 - u[1] * k]) });
        }
        const flat = x.ring.map((p): P2 => [dot(p, u), dot(p, v)]);
        const loop = openingIn(regions, flat, [s, h]);
        if (loop && x.hole.state !== 'none') x.made = shortOf(flat, x.need, [s, h], loop);
        if (beam) {
          const [a, b] = [low(flat.map((p) => p[0])), high(flat.map((p) => p[0]))];
          const depth = [a, s, b].flatMap((at) => ((l) => (l.length ? [[low(l.map((q) => q[0])), high(l.map((q) => q[1]))] as P2] : []))(regions.flatMap((q) => spansAt(q[0]!, at)).filter((q) => q[0] < h && q[1] > h)));
          if (depth.length) x.beam = { up: low(depth.map((d) => d[1])) - high(flat.map((p) => p[1])), down: low(flat.map((p) => p[1])) - high(depth.map((d) => d[0])), left: s - left, right: right - s };
        }
      }
      const view: HoleView = {
        no: String(views.length + 1), id: who.id, name: who.name, cls: who.cls, beam, floor: one!.floor, t: one!.hole.t, look: [0 - toward[0], 0 - toward[1]], u: [u[0], u[1]], loops, front, ends, stops: [...stops].sort((a, b) => a - b),
        axes: [...[...used].map(([tag, s]) => ({ tag, s, used: true })), ...passing(cross, u, one!.at).filter(({ tag, s }) => !used.has(tag) && s > ends[0] - 0.5 && s < ends[1] + 0.5).map((x) => ({ ...x, used: false }))].sort((a, b) => a.s - b.s), decks: decksBy(solids, list, one!.floor, toward, range[1]), holes: list.sort((a, b) => along(a) - along(b)),
      };
      for (const x of list) x.cell = view.no;
      views.push(view);
    }
  }

  // 층마다 평면
  const plans: HolePlan[] = [];
  const byFloor = new Map<string, (typeof items)[number][]>();
  for (const x of items) ((k) => byFloor.get(k)?.push(x) ?? byFloor.set(k, [x]))(x.floor?.key ?? '');
  for (const [key, list] of byFloor) {
    yield;
    const floor = list[0]!.floor;
    const walls: HolePlan['walls'] = [];
    const z = (floor?.z ?? low(list.map((x) => x.at[2]))) + CUT;
    for (const e of solids) {
      if (!e.bbox || e.bbox[2]! > z || e.bbox[5]! < z || !/^Ifc(Wall|Column|CurtainWall|Plate|Member|Pile)/.test(e.layer)) continue;
      const loops = sliceAt(e, [1, 0, 0], [0, 1, 0], z).flat();
      if (loops.length) walls.push({ id: e.id, loops });
    }
    const segs = segsOf(walls.flatMap((w) => w.loops));
    const decks: HolePlan['decks'] = [];
    const made = new Map<number, { regions: number[][][]; flat: number[] }>();
    const around = middles(list.filter((x) => x.slab));
    for (const x of list) {
      // 굽은 벽을 지나는 자리도 평면에서는 두 축에서 잰다
      if (x.blind && !x.slab) x.refs = refsOf(x.at, x.at, axes, segs, [], mainWay(segs));
      if (!x.slab) continue;
      const to = (p: readonly number[], w: number): number[] => p.flatMap((_, i) => (i % 2 ? [] : [0, 1].map((k) => x.u[k]! * p[i]! + x.v[k]! * p[i + 1]! + crossOf(x.u, x.v)[k]! * w)));
      let own = made.get(x.hole.part);
      if (!own) {
        const w = dot(x.at, crossOf(x.u, x.v));
        const regions = shapeOf(x.hole.part).flatMap((e) => sliceAt(e, x.u, x.v, w));
        const loops = regions.flat().map((p) => to(p, w));
        made.set(x.hole.part, (own = { regions, flat: segsOf(regions.map((q) => to(q[0]!, w))) }));
        decks.push({ id: x.member, loops });
      }
      x.refs = refsOf(x.at, around.get(x)!, axes, segs, own.flat, mainWay(segs.length ? segs : own.flat));
      const flat = x.ring.map((p): P2 => [dot(p, x.u), dot(p, x.v)]);
      const c: P2 = [dot(x.at, x.u), dot(x.at, x.v)];
      const loop = openingIn(own.regions, flat, c);
      if (loop && x.hole.state !== 'none') x.made = shortOf(flat, x.need, c, loop);
      x.cell = `plan ${key}`;
    }
    const sides = views.filter((v) => v.holes.some((h) => list.includes(h as (typeof items)[number]))).map((view) => ({ view, holes: view.holes }));
    for (const x of list) if (x.blind) x.cell = `plan ${key}`;
    plans.push({ key, floor, slabs: list.filter((x) => x.slab || x.blind), sides, walls, decks });
  }
  return { items, views, plans };
}

/** 자리마다의 여유 */
export const sparesIn = ({ kinds, wraps, whom }: Pick<HolesFound, 'kinds' | 'wraps' | 'whom'>, set: HoleSet): ((x: PassRow) => number) => (x) => (set.by?.length ? spareOf(set, kinds.get(whom(x.run).id), (x.dia || Math.max(x.w, x.h)) - 2 * (wraps.get(x)?.thick ?? 0)) : set.spare);
/**
 * 맞춘 요청의 단면과, 구멍이 그 밖으로 나간 만큼. 요청이 그 부재에 걸치지 않았으면 없다.
 * 요청이 부재의 가를 벗어났으면(춤이 작은 보의 큰 요청 — 109차) 부재에서 자른 단면이 없어 요청만의 크기다. 네모가 돌아갔으면 어느 쪽으로 돌았는지 몰라 크기만 준다
 */
function askOf(r: PassResult, hole: Hole, ring: readonly V3[], need: { dia: number; w: number; h: number }, u: V3, v: V3): Made | null {
  const x = hole.ask < 0 ? undefined : r.asks.find((a) => a.ask === hole.ask && a.part === hole.part);
  if (!x || x.rough || (!x.cut && x.state !== 'edge')) return null;
  if (!x.cut && !x.dia && x.turn > 0.05) return { dia: 0, w: x.w, h: x.h, short: null, round: 0 };
  const flat = (p: V3): P2 => [dot(p, u), dot(p, v)];
  const own = ringOf(x, x, ...axesOf(x.n)).map(flat);
  const made = shortOf(ring.map(flat), need, flat(hole.at), own.flat());
  return x.dia ? made : { ...made, w: x.w, h: x.h };
}
/** 두께 가운데에서 필요한 구멍의 둘레. 둥글면 서른두 점 */
function ringOf(hole: Pick<Hole, 'at' | 'cut'>, { dia, w, h }: { dia: number; w: number; h: number }, u: V3, v: V3): V3[] {
  const put = (x: number, y: number): V3 => [0, 1, 2].map((k) => hole.at[k]! + u[k]! * x + v[k]! * y) as V3;
  if (dia) return Array.from({ length: 32 }, (_, i) => ((a) => put((Math.cos(a) * dia) / 2, (Math.sin(a) * dia) / 2))((i * Math.PI) / 16));
  const e = hole.cut ? leastBox(hole.cut.P).e : ([1, 0] as P2);
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as P2[]).map(([i, j]) => put((e[0] * w * i - e[1] * h * j) / 2, (e[1] * w * i + e[0] * h * j) / 2));
}
/** 비스듬히 지나면 두 면에서의 자리 */
function leanOf(x: Hole, u: V3, v: V3): HoleItem['lean'] {
  const n = crossOf(u, v);
  const k = dot(x.dir, n);
  if (!x.t || Math.abs(k) < 1e-6 || isJoin(x)) return null;
  const by = x.t / 2 / k;
  const near: P2 = [dot(x.dir, u) * by, dot(x.dir, v) * by];
  return Math.hypot(...near) * 2 > SAME ? [near, [0 - near[0], 0 - near[1]]] : null;
}
/** 곧은 축들이 점 p를 지나 u로 가는 벽과 만나는 자리 */
function passing(axes: Site['axes'], u: V3, p: V3): { tag: string; s: number }[] {
  return axes.flatMap(({ tag, points: q }) => {
    if (!tag.trim() || q.length !== 6) return [];
    const [dx, dy] = [q[3]! - q[0]!, q[4]! - q[1]!];
    const d = u[0] * dy - u[1] * dx;
    // 그려진 선이 이 벽에 닿는 것만(다른 동의 축을 늘여 긋지 않는다)
    const k = ((q[0]! - p[0]) * dy - (q[1]! - p[1]) * dx) / d;
    const at = [p[0] + u[0] * k - q[0]!, p[1] + u[1] * k - q[1]!];
    const f = (at[0]! * dx + at[1]! * dy) / (dx * dx + dy * dy);
    return f > -0.05 && f < 1.05 ? [{ tag, s: dot(p, u) + k }] : [];
  });
}
/** 벽의 앞(보는 쪽)에서 구멍 밑의 바닥판의 윗면이 층 바닥과 다르면 그 높이들 */
function decksBy(solids: readonly CutElement[], list: readonly HoleItem[], floor: JoineryFloor | null, toward: V3, face: number): number[] {
  if (!floor) return [];
  const out = new Set<number>();
  const slabs = solids.filter((e) => /^IfcSlab/.test(e.layer) && e.bbox && e.bbox[5]! > floor.z - 0.6 && e.bbox[2]! < floor.z + 0.6);
  for (const x of list) {
    const by = face + 0.1 - dot(x.at, toward);
    const p: P2 = [x.at[0] + toward[0] * by, x.at[1] + toward[1] * by];
    let best = -Infinity;
    for (const e of slabs) {
      const b = e.bbox!;
      if (p[0] < b[0]! || p[0] > b[3]! || p[1] < b[1]! || p[1] > b[4]!) continue;
      const { P, T } = soup(e);
      for (let i = 0; i + 2 < T.length; i += 3) {
        const [a, c, d] = [T[i]!, T[i + 1]!, T[i + 2]!];
        const [ax, ay, bx, by_, cx, cy] = [P[a]! - p[0], P[a + 1]! - p[1], P[c]! - p[0], P[c + 1]! - p[1], P[d]! - p[0], P[d + 1]! - p[1]];
        const [r, s, t] = [bx * cy - by_ * cx, cx * ay - cy * ax, ax * by_ - ay * bx];
        const all = r + s + t;
        if (Math.abs(all) < 1e-12 || (r > 0 || s > 0 || t > 0) === (r < 0 || s < 0 || t < 0)) continue;
        const z = (P[a + 2]! * r + P[c + 2]! * s + P[d + 2]! * t) / all;
        if (z < x.at[2] && Math.abs(z - floor.z) < 0.6) best = Math.max(best, z);
      }
    }
    if (best > -Infinity && Math.abs(best - floor.z) > SAME) out.add(Math.round((best - floor.z) * 1e4) / 1e4);
  }
  return [...out].sort((a, b) => a - b);
}
