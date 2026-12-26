/**
 * 방마다의 전개도(실내 입면도 — 89차, 순수 — DOM 없음): 방 안에서 벽을 마주 보고 그린 그림의 윤곽 · 개구부 · 보이는 선과 치수가 될 자리를 낸다. 종이에 놓는 것은 interiorsheet.ts, 평면의 표시는 interiormarks.ts, 방의 면과 거기 난 개구부를 찾는 것은 roomgauge.ts(82차 — 마감표와 같은 셈).
 *
 * - 결정(2026-12-25): 한 번에 곧게 보이는 벽이 한 그림이다. 같은 쪽을 보며 방 안에서 이어진 면은(ㄴ자 방의 앞뒤로 물러난 두 벽, 벽에서 나온 기둥의 앞면) 나란히 한 그림에 그리고 깊이가 바뀌는 데에 세로선을 긋는다.
 *   마주 서도 앞의 벽에 가리는 벽과 비스듬한 벽은 따로 그린다. 비스듬한 벽도 그 벽을 똑바로 본 것이라 폭이 벽의 길이다. 둥근 벽은 토막을 이어 편다. 폭이 0.6 m보다 좁은 것(기둥의 옆면)은 그리지 않고 센다
 * - 윤곽은 방 요소(IfcSpace)의 옆면이라 기운 천장과 높이가 다른 바닥이 그대로다. 방 요소가 벽면과 다르면(벽의 가운데 선까지 그린 파일, 마감만큼 들인 파일) 면을 벽면으로 옮기고 귀를 다시 구한다: 폭은 벽면 사이이고, 천장이 기울었으면 높이도 벽면에서의 것이다
 * - 그리는 것: 이 벽의 문 · 창 · 통로 · 유리벽, 이 벽에 붙은 가구 · 위생기구 · 기둥 · 보 · 덕트(벽에서 0.3 m 안까지 오는 것), 천장판과 바닥 마감과 걸레받이. 방 가운데에 선 것과 다른 방의 것과 등 뒤의 것은 그리지 않는다.
 *   앞에 선 것에 가린 선은 지운다(beyond.ts). 문과 창은 개구부로 보이는 데만이다. 천장판은 그 위를 가리지 않는다: 천장 속의 덕트와 보도 자리를 본다
 * - 글자는 위(모형의 +Y)에 가장 가까운 벽이 A이고 시계 방향으로 B · C · D다. 도면을 돌려도 같다
 * - 일의 양: 방마다 (면의 수)² × 면의 삼각형, 그림마다 그 벽에 붙은 것들에서 가려진 선을 지우는 일
 */
import type { ExpressId } from '../contracts';
import { beyondSteps } from './beyond';
import { soup } from './ductgauge';
import type { JoineryKind } from './joinery';
import { cutPlan, joinSegments, joinTol, type CutElement, type CutOptions, type Paced, type PlanLine } from './plancut';
import { areaOf, clip, rimsOf, type Face, type RoomIn, type Shell } from './roomgauge';
import { boxOf, Shelf } from './shelf';
import { frameOf, turnElements } from './turnedcut';

type P2 = [number, number];
type Seg = [P2, P2];
/** 방 안에서 본 벽에 난 것 하나(그림의 m). ring은 둘레들(둥근 벽에서는 토막마다), box는 [왼쪽, 아래, 오른쪽, 위] */
export interface ViewHole {
  id?: ExpressId;
  kind?: JoineryKind;
  /** 벽이 없는 데(옆방과 트인 변, 낮은 벽의 위), 유리벽 */
  open: boolean;
  glass: boolean;
  box: [number, number, number, number];
}
/** 그림 하나: 왼쪽 아래(가장 낮은 바닥)가 원점인 m */
export interface WallView {
  letter: string;
  w: number;
  h: number;
  /** 가장 낮은 바닥의 높이(장면의 z) */
  base: number;
  outline: PlanLine[];
  lines: { id: ExpressId; layer: string; lines: PlanLine[] }[];
  holes: ViewHole[];
  /** 깊이가 바뀌는 자리들, 천장과 바닥이 꺾이는 자리들, 바닥 · 천장 · 천장판의 높이들 */
  breaks: number[];
  bends: number[];
  heights: number[];
  /** 천장이 한 높이인지, 둥근 벽을 편 것인지 */
  flat: boolean;
  bent: boolean;
  /** 이 그림을 이루는 벽들 */
  walls: ExpressId[];
  /** 평면에 표시할 자리: 벽면의 토막들과 그 벽을 보는 방향 */
  at: { p: P2; q: P2; n: P2 }[];
}
/** 방 하나의 그림들과, 그리지 않은 좁은 벽 · 벽이 없는 변의 수 */
export interface RoomViews {
  room: RoomIn;
  views: WallView[];
  narrow: number;
  open: number;
  ground: readonly (readonly P2[])[];
}

/** 한 그림으로 볼 가장 좁은 폭, 벽에 붙은 것으로 보는 거리, 벽에서 나온 것으로 보는 가장 얇은 두께(m) */
export const LEAST = 0.6;
const BY = 0.3;
const PROUD = 2e-3;
/** 같은 자리로 보는 차이, 가려진 선을 셈할 때 문과 창을 보는 깊이(m) */
const SAME = 3e-3;
/** 옮기면 없어질 수 있는 좁은 면(m): 벽면이 어긋난 만큼의 턱 */
const OFFSET = 0.1;
const DEEP = 0.9;
/** 방을 두르거나 그리지 않는 것. 벽과 바닥은 윤곽이 말한다 */
const SHELL = /^Ifc(Wall|Slab|Roof|CurtainWall|Plate|Door|Window|Space|SpatialZone|External|Opening|Voiding|Virtual|Annotation|Grid|Site|Geographic|Footing|Pile|Reinforc|Tendon)/;
const GLASS = /^Ifc(CurtainWall|Plate|Member)/;
const COVER = /^IfcCovering/;

const dot = (a: readonly number[], b: readonly number[]): number => a[0]! * b[0]! + a[1]! * b[1]!;
const cross = (a: readonly number[], b: readonly number[]): number => a[0]! * b[1]! - a[1]! * b[0]!;
const least = (l: readonly number[]): number => l.reduce((m, v) => Math.min(m, v), Infinity);
const most = (l: readonly number[]): number => l.reduce((m, v) => Math.max(m, v), -Infinity);

/** 이어진 면 한 토막. 가로 x는 방 안에서 벽을 보고 오른쪽으로 잰 것, 세로는 장면의 z */
interface Piece {
  f: Face;
  /** 바깥을 보는 방향과 오른쪽 */
  n: P2;
  r: P2;
  /** 벽면의 자리(n을 따라)와 옮기기 전의 것 */
  at: number;
  raw: number;
  /** 왼쪽과 오른쪽 끝(벽면으로 옮긴 것)과 옮기기 전의 것 */
  a: number;
  b: number;
  from: number;
  to: number;
  tris: P2[][];
  low: number;
  high: number;
  /** 벽이 하나도 없는 변인지 */
  bare: boolean;
}
/** 면의 (가로, 세로) 자리를 (오른쪽, 높이)로 */
const seen = (f: Face, p: readonly number[]): P2 => [0 - p[0]!, p[1]! * f.v[2] + f.n[2] * f.at];
const planOf = (f: Face, p: readonly number[]): P2 => [0, 1].map((k) => f.u[k]! * p[0]! + f.v[k]! * p[1]! + f.n[k]! * f.at) as P2;

function piecesOf(faces: readonly Face[]): Piece[] {
  return faces.flatMap((f): Piece[] => {
    const l = Math.hypot(f.n[0], f.n[1]);
    const n: P2 = [f.n[0] / l, f.n[1] / l];
    const all = f.tris.map((t) => t.map((p) => seen(f, p)));
    // 맞닿은 삼각형들의 폭을 이어 토막으로
    const spans: P2[] = [];
    for (const [a, b] of all.map((t): P2 => [least(t.map((p) => p[0])), most(t.map((p) => p[0]))]).sort((p, q) => p[0] - q[0])) {
      const last = spans[spans.length - 1];
      if (last && a <= last[1] + 1e-4) last[1] = Math.max(last[1], b);
      else spans.push([a, b]);
    }
    const at = most(f.tris.flat().map((p) => dot(planOf(f, p), n)));
    return spans.filter(([a, b]) => b - a > 1e-3).map(([a, b]): Piece => {
      const tris = all.filter((t) => t[0]![0] >= a - 1e-4 && t[0]![0] <= b + 1e-4);
      const zs = tris.flat().map((p) => p[1]);
      const area = tris.reduce((s, t) => s + Math.abs(areaOf(t)), 0);
      const gone = f.holes.filter((o) => o.open).reduce((s, o) => s + tris.reduce((m, t) => m + Math.abs(areaOf(clip(turned(o.ring.map((p) => seen(f, p))), turned(t)))), 0), 0);
      return { f, n, r: [n[1], 0 - n[0]], at: at + f.off, raw: at, a, b, from: a, to: b, tris, low: least(zs), high: most(zs), bare: gone > 0.95 * area || (gone > 0 && !f.walls.length && !f.holes.some((o) => o.glass)) };
    });
  });
}
/** 반시계 방향으로 */
const turned = (p: readonly P2[]): P2[] => (areaOf(p) < 0 ? [...p].reverse() : [...p]);

/** 토막의 끝(평면의 점)에서 꺾인 면들: 그 점에 꼭짓점이 있는 다른 방향의 면 */
function cornersAt(p: P2, { n, low, high }: Pick<Piece, 'n' | 'low' | 'high'>, all: readonly Piece[]): Piece[] {
  const lap = (g: Piece): number => Math.min(g.high, high) - Math.max(g.low, low);
  return all.filter((g) => Math.abs(cross(g.n, n)) > 5e-3 && lap(g) > 0 && [g.from, g.to].some((x) => Math.hypot(g.r[0] * x + g.n[0] * g.raw - p[0], g.r[1] * x + g.n[1] * g.raw - p[1]) < SAME)).sort((g, h) => lap(h) - lap(g));
}
const endOf = ({ r, n, raw, from, to }: Piece, right: boolean): P2 => ((x) => [r[0] * x + n[0] * raw, r[1] * x + n[1] * raw])(right ? to : from);

/** 면을 벽면으로 옮긴 만큼 귀도 옮긴다: 옮긴 두 직선이 만나는 점. 옮긴 뒤에 왼쪽과 오른쪽이 뒤바뀐 면이 있으면 벽면을 잘못 찾은 것이라, 그 방은 파일의 윤곽 그대로 둔다(105차) */
function settle(all: readonly Piece[]): void {
  for (const p of all)
    for (const right of [false, true]) {
      const [g] = cornersAt(endOf(p, right), p, all);
      const { off } = p.f;
      if (!g || (Math.abs(off) < 5e-5 && Math.abs(g.f.off) < 5e-5)) continue;
      const det = cross(p.n, g.n);
      const q: P2 = [(p.at * g.n[1] - g.at * p.n[1]) / det, (g.at * p.n[0] - p.at * g.n[0]) / det];
      const x = dot(q, p.r);
      // 거의 나란한 두 면의 귀는 멀리 달아난다
      if (Math.abs(x - (right ? p.to : p.from)) < 0.7) right ? (p.b = x) : (p.a = x);
    }
  if (all.some((p) => p.to - p.from > OFFSET && !(p.b > p.a))) for (const p of all) [p.a, p.b, p.at] = [p.from, p.to, p.raw];
}

/** 방 안에서 이어진 토막들을 왼쪽부터. 같은 쪽을 보는 것과, 조금씩 꺾이며 넷 넘게 이어진 것(둥근 벽) */
function chainsIn(all: readonly Piece[]): { list: Piece[]; bent: boolean }[] {
  const next = new Map<Piece, Piece>();
  const taken = new Set<Piece>();
  const join = (p: Piece, q: Piece | undefined): void => void (q && q !== p && !taken.has(q) && !next.has(p) && (next.set(p, q), taken.add(q)));
  // 완만하게 꺾인 이음들. 양 끝이 이어진 것이 셋은 되어야 둥근 벽이다
  const soft = new Map<Piece, Piece>();
  for (const p of all) {
    const e = endOf(p, true);
    const q = all.find((g) => g !== p && dot(g.n, p.n) > 0.86 && dot(g.n, p.n) < 0.99996 && Math.hypot(endOf(g, false)[0] - e[0], endOf(g, false)[1] - e[1]) < SAME && Math.min(g.high, p.high) > Math.max(g.low, p.low));
    if (q) soft.set(p, q);
  }
  const before = new Map([...soft].map(([p, q]) => [q, p]));
  const run = (p: Piece): number => {
    let n = 0;
    for (let q = soft.get(p); q && q !== p && n < all.length; q = soft.get(q)) n++;
    for (let q = before.get(p); q && q !== p && n < all.length; q = before.get(q)) n++;
    return n;
  };
  const round = new Set([...soft.keys()].filter((p) => run(p) >= 3));
  for (const p of round) join(p, soft.get(p));
  for (const p of all) {
    if (next.has(p)) continue;
    const e = endOf(p, true);
    const near = all.filter((g) => g !== p && !taken.has(g) && dot(g.n, p.n) > 0.99996 && Math.abs(g.from - p.to) < SAME && Math.min(g.high, p.high) > Math.max(g.low, p.low));
    // 앞뒤로 물러난 두 면은 그 사이를 잇는 옆면이 있어야 한 방에서 이어진 것이다
    const tied = near.filter((g) => Math.abs(g.raw - p.raw) < SAME || cornersAt(e, p, all).some((s) => cornersAt(endOf(g, false), g, all).includes(s)));
    join(p, tied.sort((g, h) => Math.abs(g.raw - p.raw) - Math.abs(h.raw - p.raw))[0]);
  }
  const out: { list: Piece[]; bent: boolean }[] = [];
  const done = new Set<Piece>();
  // 앞에 이어진 것이 없는 토막부터, 끝으로 한 바퀴 이어진 것(둥근 방)
  for (const p of [...all.filter((g) => !taken.has(g)), ...all]) {
    if (done.has(p)) continue;
    const list: Piece[] = [];
    for (let q: Piece | undefined = p; q && !done.has(q); q = next.get(q)) list.push(q), done.add(q);
    out.push({ list, bent: list.some((q) => round.has(q)) });
  }
  return out;
}

/** 볼록한 고리(반시계) 안에 든 토막. 변에 놓인 것(0.2 mm 안)은 뺀다 */
function inside(ring: readonly P2[], [p, q]: Seg): Seg | null {
  let [s, t] = [0, 1];
  for (const [i, [ax, ay]] of ring.entries()) {
    const [bx, by] = ring[(i + 1) % ring.length]!;
    const l = Math.hypot(bx - ax, by - ay);
    if (l < 1e-9) continue;
    const far = ([x, y]: P2): number => ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / l;
    const [d, e] = [far(p), far(q)];
    if (d <= 2e-4 && e <= 2e-4) return null;
    if (d < 0) s = Math.max(s, d / (d - e));
    if (e < 0) t = Math.min(t, d / (d - e));
  }
  const to = (v: number): P2 => [p[0] + (q[0] - p[0]) * v, p[1] + (q[1] - p[1]) * v];
  return s < t && (t - s) * Math.hypot(q[0] - p[0], q[1] - p[1]) > 1e-3 ? [to(s), to(t)] : null;
}
const one = (s: Seg | null): Seg[] => (s ? [s] : []);
const segsOf = ({ points: p, closed }: PlanLine): Seg[] => Array.from({ length: p.length / 2 - (closed ? 0 : 1) }, (_, i): Seg => [[p[i * 2]!, p[i * 2 + 1]!], [p[(i * 2 + 2) % p.length]!, p[(i * 2 + 3) % p.length]!]]);
const joined = (list: readonly Seg[]): PlanLine[] => (list.length ? ((raw) => joinSegments(raw, joinTol(raw)))(list.flat(2)) : []);
const spanned = (list: readonly P2[]): P2[] => {
  const out: P2[] = [];
  for (const [a, b] of [...list].sort((p, q) => p[0] - q[0])) ((last) => (last && a <= last[1] + 1e-6 ? (last[1] = Math.max(last[1], b)) : out.push([a, b])))(out[out.length - 1]);
  return out;
};

/** 요소의 형상과 그 점들(장면 좌표) */
interface Thing {
  e: CutElement;
  P: Float64Array;
}
/** 장면의 요소들에서 방 곁의 것을 찾는다 */
export class Things {
  private readonly shelf = new Shelf<CutElement>();
  private readonly known = new Map<CutElement, Thing>();
  constructor(all: readonly CutElement[]) {
    for (const e of all) if (!e.empty && e.bbox) this.shelf.add([e.bbox[0]!, e.bbox[1]!, e.bbox[3]!, e.bbox[4]!], e);
  }
  near(box: readonly [number, number, number, number], low: number, high: number): Thing[] {
    const out = new Set<CutElement>();
    this.shelf.some([box[0] - BY, box[1] - BY, box[2] + BY, box[3] + BY], (e) => (e.bbox![2]! < high && e.bbox![5]! > low && out.add(e), false));
    return [...out].map((e) => this.known.get(e) ?? (this.known.set(e, { e, P: soup(e).P }), this.known.get(e)!));
  }
}

/** 방 하나의 그림들. owner는 문과 창을 이루는 부품에서 그 문이나 창으로 */
export function* viewsOf(room: RoomIn, { faces, ground }: Shell, things: Things, owner: ReadonlyMap<ExpressId, ExpressId>): Paced<RoomViews> {
  const pieces = piecesOf(faces.filter((f) => f.wall));
  const roofs = faces.filter((f) => !f.wall);
  settle(pieces);
  const out: RoomViews = { room, views: [], narrow: 0, open: 0, ground };
  if (!pieces.length) return out;
  const [low, high] = [least(pieces.map((p) => p.low)), most(pieces.map((p) => p.high))];
  const near = things.near(boxOf(pieces.flatMap((p) => [...endOf(p, false), ...endOf(p, true)])), low, high);
  const chains = chainsIn(pieces).flatMap(({ list, bent }) => {
    // 벽이 없는 변은 벽과 이어진 데에서만 그린다
    let [i, j] = [0, list.length];
    while (i < j && list[i]!.bare) i++;
    while (j > i && list[j - 1]!.bare) j--;
    const own = list.slice(i, j);
    if (own.length < list.length) out.open++;
    if (!own.length) return [];
    if (own.reduce((s, p) => s + p.b - p.a, 0) < LEAST - 1e-3) return void out.narrow++, [];
    const main = bent ? own[own.length >> 1]! : own.reduce((m, p) => (p.b - p.a > m.b - m.a ? p : m));
    return [{ list: own, bent, way: (((Math.atan2(main.n[0], main.n[1]) * 180) / Math.PI + 45.5 + 720) % 360) - 45.5, x: own[0]!.a, at: main.at }];
  });
  // 위에서부터 시계 방향으로, 같은 쪽을 보면 왼쪽부터
  chains.sort((a, b) => (Math.abs(a.way - b.way) > 0.3 ? a.way - b.way : a.x - b.x || b.at - a.at));
  for (const [i, c] of chains.entries()) {
    yield;
    out.views.push(yield* viewOf(c.list, c.bent, letterOf(i), pieces, roofs, near, owner));
  }
  return out;
}
/** A … Z, AA … */
export const letterOf = (i: number): string => (i < 26 ? '' : letterOf(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));

function* viewOf(list: readonly Piece[], bent: boolean, letter: string, all: readonly Piece[], roofs: readonly Face[], near: readonly Thing[], owner: ReadonlyMap<ExpressId, ExpressId>): Paced<WallView> {
  const base = least(list.map((p) => p.low));
  const w = list.reduce((s, p) => s + p.b - p.a, 0);
  const rim: Seg[] = [];
  /** 이음마다 왼쪽 토막과 오른쪽 토막의 세로 변 */
  const joints: { x: number; smooth: boolean; left: P2[]; right: P2[] }[] = [];
  const holes = new Map<number, ViewHole>();
  const parts = new Map<string, { id: ExpressId; layer: string; segs: Seg[] }>();
  const draw = (id: ExpressId, layer: string, segs: readonly Seg[]): void => {
    const key = `${id} ${layer}`;
    const one = parts.get(key) ?? { id, layer, segs: [] };
    parts.set(key, one);
    one.segs.push(...segs);
  };
  const plates: number[] = [];
  const spans = new Map<number, number>();
  let x0 = 0;
  for (const [i, p] of list.entries()) {
    yield;
    const by = x0 - p.a;
    /** 모형에서 잰 (오른쪽, 높이)를 그림으로 */
    const go = ([x, z]: P2): P2 => [x + by, z - base];
    // 윤곽: 끝을 벽면으로 옮기고, 거기 닿는 기운 변은 그 기울기로 늘인다. 천장의 점이면 옮긴 자리에서 그 천장의 높이다
    const slope = (at: P2, to: P2): P2 => {
      const x = Math.abs(at[0] - p.from) < 1e-4 ? p.a : Math.abs(at[0] - p.to) < 1e-4 ? p.b : at[0];
      if (x === at[0] && Math.abs(p.at - p.raw) < 5e-5) return at;
      const spot = (u: number, d: number): P2 => [p.r[0] * u + p.n[0] * d, p.r[1] * u + p.n[1] * d];
      const from = spot(at[0], p.raw);
      const roof = roofs.find((c) => Math.abs(dot(c.n, from) + c.n[2] * at[1] - c.at) < 1e-3);
      if (roof) return [x, (roof.at - dot(roof.n, spot(x, p.at))) / roof.n[2]];
      return x === at[0] ? at : [x, Math.abs(to[0] - at[0]) < 1e-4 ? at[1] : at[1] + ((to[1] - at[1]) * (x - at[0])) / (to[0] - at[0])];
    };
    const rims = rimsOf(p.tris);
    const tall = most([p.low, ...rims.map(([s, t]) => slope(s, t)[1]), ...rims.map(([s, t]) => slope(t, s)[1])]);
    const [left, right]: [P2[], P2[]] = [[], []];
    const heightAt = new Map<string, number>();
    const name = (v: P2): string => `${Math.round(v[0] * 1e4)},${Math.round(v[1] * 1e4)}`;
    for (const [s, t] of rims) if (Math.abs(s[0] - t[0]) >= 1e-4) for (const [v, o] of [[s, t], [t, s]] as const) heightAt.set(name(v), slope(v, o)[1]);
    for (const [s, t] of rims) {
      const end = Math.abs(s[0] - t[0]) >= 1e-4 ? null : Math.abs(s[0] - p.from) < 1e-4 ? left : Math.abs(s[0] - p.to) < 1e-4 ? right : null;
      if (end) end.push([s, t].map((v) => (heightAt.get(name(v)) ?? v[1]) - base).sort((m, o) => m - o) as P2);
      else rim.push([go(slope(s, t)), go(slope(t, s))]);
    }
    const last = joints[joints.length - 1];
    if (last) last.right = spanned(left);
    else joints.push({ x: 0, smooth: true, left: [], right: spanned(left) });
    const after = list[i + 1];
    x0 += p.b - p.a;
    joints.push({ x: x0, smooth: !after || dot(after.n, p.n) < 0.99996 || Math.abs(after.at - p.at) < SAME, left: spanned(right), right: [] });
    // 개구부: 겹벽의 두 개구부는 문이나 창이 끼워진 것 하나만. 단면에서 본 것은 면의 끝에서 끊겼으므로 옮긴 귀까지 늘인다(통로는 그 너머의 벽면까지만 — 106차)
    const own = p.f.holes.map((o) => ({ o, ring: turned(o.ring.map((v): P2 => ((q) => (o.open || o.glass || o.past ? [Math.abs(q[0] - p.from) < SAME ? Math.max(p.a, 0 - (o.past?.[1] ?? Infinity)) : Math.abs(q[0] - p.to) < SAME ? Math.min(p.b, 0 - (o.past?.[0] ?? -Infinity)) : q[0], q[1]] : q))(seen(p.f, v)))) }));
    const rings: { ring: P2[]; hole: ViewHole; id?: ExpressId; glass: boolean }[] = [];
    const edge = turned([[p.a, p.low - 1], [p.b, p.low - 1], [p.b, tall + 1], [p.a, tall + 1]]);
    const body = loopsOf(rims.map(([s, t]): Seg => [slope(s, t), slope(t, s)].map((v, k) => (Math.abs(s[0] - t[0]) < 1e-4 ? [v[0], heightAt.get(name(k ? t : s)) ?? v[1]] : v)) as Seg));
    for (const [k, { o, ring: full }] of own.entries()) {
      if (!o.kind && !o.glass && own.some((e) => e.o.kind && ((c) => c.length > 2 && areaOf(c) > areaOf(full) / 2)(clip(full, e.ring)))) continue;
      // 방의 윤곽 밖으로 나간 데(두 방에 걸친 창, 천장 위로 나간 창)를 뺀다
      const cutOff = tidy(body.length === 1 ? clip(turned(body[0]!), full) : clip(full, edge));
      const ring = cutOff.length > 2 && Math.abs(areaOf(cutOff)) > areaOf(full) * 0.9999 ? full : turned(cutOff);
      if (ring.length < 3 || Math.abs(areaOf(ring)) < 1e-4) continue;
      const box = boxOf(ring.flatMap(go));
      const key = o.key ?? -1 - i * 1000 - k;
      const was = holes.get(key);
      const hole: ViewHole = was ?? { ...(o.id === undefined ? {} : { id: o.id }), ...(o.kind ? { kind: o.kind } : {}), open: !!o.open, glass: !!o.glass, box };
      if (was) was.box = [Math.min(was.box[0], box[0]), Math.min(was.box[1], box[1]), Math.max(was.box[2], box[2]), Math.max(was.box[3], box[3])];
      else holes.set(key, hole);
      rings.push({ ring, hole, ...(o.id === undefined ? {} : { id: o.id }), glass: !!o.glass });
    }
    // 가려진 선: 이 벽을 보는 틀에서
    const F = frameOf([0 - p.n[0], 0 - p.n[1], 0])!;
    const wall = 0 - p.at;
    /** 등 뒤의 벽까지의 자리 */
    const back = least(all.filter((g) => dot(g.n, p.n) < -0.5 && ((a, b) => Math.min(Math.max(a, b), p.b) - Math.max(Math.min(a, b), p.a) > SAME)(dot(endOf(g, false), p.r), dot(endOf(g, true), p.r))).map((g) => 0 - least([false, true].map((e) => dot(endOf(g, e), p.n)))).filter((v) => v > wall + SAME));
    const found = near.map((t) => {
      const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
      for (let k = 0; k + 2 < t.P.length; k += 3) for (const [m, v] of [0 - (t.P[k]! * p.n[0] + t.P[k + 1]! * p.n[1]), t.P[k]! * p.r[0] + t.P[k + 1]! * p.r[1], t.P[k + 2]!].entries()) (b[m] = Math.min(b[m]!, v)), (b[m + 3] = Math.max(b[m + 3]!, v));
      return { ...t, b };
    }).filter(({ b }) => b[1]! < p.b - PROUD && b[4]! > p.a + PROUD && b[2]! < tall - PROUD && b[5]! > p.low + PROUD && b[0]! < Math.min(back, wall + 1e6));
    const covers = found.filter(({ e, b }) => COVER.test(e.layer) && b[3]! > wall - 5e-3 && b[0]! <= wall + BY);
    const fixed = found.filter(({ e, b }) => !COVER.test(e.layer) && !SHELL.test(e.layer) && !owner.has(e.id) && b[3]! > wall + PROUD && b[0]! <= wall + BY);
    const framed = found.filter(({ e }) => rings.some((r) => r.id !== undefined && owner.get(e.id) === r.id));
    const panes = rings.some((r) => r.glass) ? found.filter(({ e, b }) => GLASS.test(e.layer) && b[3]! > wall - DEEP && b[0]! < wall + BY) : [];
    // 바닥 마감과 천장판은 두 방향으로 넓고 얇다
    for (const { b } of covers) if (b[5]! - b[2]! < 0.25 && b[3]! - b[0]! > BY) (([z, v]) => spans.set(z!, (spans.get(z!) ?? 0) + v!))([Math.round(((b[2]! + b[5]!) / 2 > (p.low + p.high) / 2 ? b[2]! : b[5]!) * 1e4) / 1e4, Math.min(b[4]!, p.b) - Math.max(b[1]!, p.a)]);
    const cut = (z: number, depth: number): CutOptions => ({ z, axis: 0, side: 1, depth, clip: [p.a, p.low, p.b, tall], shift: [0, 0, 0], toMetre: 1, snap: 1e-6 });
    const front = Math.min(back - 1e-3, most(fixed.map(({ b }) => b[3]!)) + 1e-2, wall + 1e6);
    const veil = turnElements(F, fixed.map(({ e }) => e));
    const hiding = new Set(veil.map((e) => e.id));
    /** only의 보이는 선(모형의 오른쪽 · 높이). 등 뒤의 벽에서 잘린 것은 잘린 자리의 선까지 */
    const look = function* (what: readonly CutElement[], z: number, depth: number, only: ReadonlySet<ExpressId>): Paced<{ id: ExpressId; layer: string; segs: Seg[] }[]> {
      const o = cut(z, depth);
      const { beyond } = yield* beyondSteps(what, o, only, hiding);
      const cutLines = cutPlan(what.filter((e) => only.has(e.id)), o).elements;
      return [...beyond, ...cutLines].map((e) => ({ id: e.id, layer: e.layer, segs: e.lines.flatMap(segsOf) }));
    };
    const frame = turned([[p.a - (i ? 1 : 0), p.low], [p.b + (after ? 1 : 0), p.low], [p.b + (after ? 1 : 0), tall], [p.a - (i ? 1 : 0), tall]]);
    const put = (id: ExpressId, layer: string, segs: readonly Seg[]): void => draw(id, layer, segs.map(([s, t]): Seg => [go(s), go(t)]));
    // 개구부의 둘레와 깊이가 바뀌는 선은 벽면의 것이라 앞에 선 것에 가린다
    const marks: { id: ExpressId; layer: string; segs: Seg[] }[] = rings.map(({ ring, hole }) => ({
      id: hole.id ?? p.f.walls[0] ?? 0,
      layer: hole.kind ? (hole.kind.door ? 'IfcDoor' : 'IfcWindow') : hole.glass ? 'IfcCurtainWall' : 'IfcOpeningElement',
      // 바닥과 천장에 놓인 변은 윤곽이 말한다
      segs: ring.map((v, k): Seg => [v, ring[(k + 1) % ring.length]!]).filter(([s, t]) => !(Math.abs(s[1] - t[1]) < 1e-6 && (s[1] < p.low + 1e-4 || s[1] > tall - 1e-4)) && !(Math.abs(s[0] - t[0]) < 1e-6 && ((i > 0 && Math.abs(s[0] - p.a) < 1e-6 && joints[i]!.smooth) || (after && Math.abs(s[0] - p.b) < 1e-6 && joints[i + 1]!.smooth)))),
    }));
    if (fixed.length) {
      for (const e of yield* look(veil, front, front - wall + 1e-3, hiding)) put(e.id, e.layer, e.segs.flatMap((s) => one(inside(frame, s))));
      for (const m of marks) {
        const ghost: CutElement = { id: -1, layer: m.layer, meshes: [{ positions: new Float32Array(0), edges: Float32Array.from(m.segs.flat().flatMap(([x, z]) => [wall + 5e-4, x, z])) }], bbox: [wall, p.a, p.low, wall + 1e-3, p.b, tall] };
        for (const e of yield* look([ghost, ...veil], front, front - wall + 1e-3, new Set([-1]))) put(m.id, m.layer, e.segs);
      }
    } else for (const m of marks) put(m.id, m.layer, m.segs);
    if (covers.length) {
      const list = turnElements(F, covers.map(({ e }) => e));
      const z = Math.min(back - 1e-3, Math.max(front, most(covers.map(({ b }) => b[3]!)) + 1e-2));
      const holesIn = rings.filter((r) => !r.glass).map((r) => r.ring);
      for (const e of yield* look([...list, ...veil], z, z - wall + 5e-3, new Set(list.map((c) => c.id)))) put(e.id, e.layer, e.segs.flatMap((s) => outsideOf(holesIn, inside(frame, s))));
    }
    const doors = turnElements(F, [...framed, ...panes].map(({ e }) => e));
    if (doors.length) {
      const z = Math.max(front, most([...framed, ...panes].map(({ b }) => Math.min(b[3]!, wall + BY))) + 1e-2, wall + 1e-2);
      for (const e of yield* look([...doors, ...veil], z, z - wall + DEEP, new Set(doors.map((d) => d.id))))
        for (const r of rings) if (r.id === undefined ? r.glass && GLASS.test(e.layer) : owner.get(e.id) === r.id) put(r.id ?? e.id, r.id === undefined ? e.layer : r.hole.kind?.door ? 'IfcDoor' : 'IfcWindow', e.segs.flatMap((s) => one(inside(r.ring, s))));
    }
  }
  for (const [z, long] of spans) if (long > w / 2) plates.push(z - base);
  const breaks: number[] = [];
  const steps: Seg[] = [];
  for (const { x, smooth, left, right } of joints) {
    const both = spanned([...left, ...right]);
    const same = left.flatMap(([a, b]) => right.flatMap(([c, d]): P2[] => (Math.min(b, d) - Math.max(a, c) > 1e-6 ? [[Math.max(a, c), Math.min(b, d)]] : [])));
    const lines = smooth ? less(both, same) : both;
    for (const [a, b] of lines) steps.push([[x, a], [x, b]]);
    if (!smooth) breaks.push(x);
  }
  const edges = [...rim, ...steps];
  // 바닥과 천장이 꺾이는 점: 완만하게 나눈 둥근 천장은 양 끝과 꼭대기만 본다
  const knots = rim.flat();
  const [ends, inner] = [knots.filter((v) => v[0] < SAME || v[0] > w - SAME), knots.filter((v) => v[0] >= SAME && v[0] <= w - SAME)];
  const top = most(knots.map((v) => v[1]));
  const turns = merge(inner.filter((v) => turning(v, rim)).map((v) => v[0]));
  const many = turns.length > 6;
  const peak = inner.find((v) => v[1] > top - 1e-6);
  const kept = many ? [...ends, ...(peak ? [peak] : [])] : [...ends, ...inner.filter((v) => turning(v, rim))];
  const ceilings = merge(kept.map((v) => v[1]));
  const upper = rim.filter(([s, t]) => (s[1] + t[1]) / 2 > (top / 2));
  return {
    letter,
    w,
    h: top,
    base,
    outline: joined(edges),
    lines: [...parts.values()].flatMap(({ id, layer, segs }) => (segs.length ? [{ id, layer, lines: joined(segs) }] : [])),
    holes: gathered([...holes.values()].sort((a, b) => a.box[0] - b.box[0] || a.box[1] - b.box[1])),
    breaks,
    bends: many ? (peak ? [peak[0]] : []) : turns.filter((x) => !breaks.some((b) => Math.abs(b - x) < SAME)),
    heights: merge([0, ...ceilings, ...plates.filter((z) => z > 1e-3 && z < top - 1e-3)]),
    flat: upper.every(([s, t]) => Math.abs(s[1] - top) < 1e-3 && Math.abs(t[1] - top) < 1e-3),
    bent,
    walls: [...new Set(list.flatMap((p) => p.f.walls))],
    at: list.map(({ r, n, at, a, b }) => ({ p: [r[0] * a + n[0] * at, r[1] * a + n[1] * at], q: [r[0] * b + n[0] * at, r[1] * b + n[1] * at], n })),
  };
}
/** 맞닿은 벽 없는 데들은 하나로(둥근 벽의 토막마다 나뉜 것) */
function gathered(list: readonly ViewHole[]): ViewHole[] {
  const out: ViewHole[] = [];
  for (const h of list) {
    const last = out.find((o) => o.open && h.open && Math.abs(o.box[2] - h.box[0]) < SAME && Math.abs(o.box[1] - h.box[1]) < SAME && Math.abs(o.box[3] - h.box[3]) < SAME);
    if (last) last.box = [last.box[0], last.box[1], h.box[2], last.box[3]];
    else out.push(h);
  }
  return out;
}
/** 1 mm 안에서 같은 값은 하나로(오름차순) */
const merge = (l: readonly number[]): number[] => [...l].sort((a, b) => a - b).filter((v, i, all) => !i || v - all[i - 1]! > 1e-3);
/** 구간들에서 구간들을 뺀 것 */
const less = (list: readonly P2[], gone: readonly P2[]): P2[] =>
  gone.reduce<P2[]>((l, [c, d]) => l.flatMap(([a, b]): P2[] => (d <= a || c >= b ? [[a, b]] : [...(c > a + 1e-6 ? [[a, c] as P2] : []), ...(d < b - 1e-6 ? [[d, b] as P2] : [])])), [...list]);
/** 점에서 윤곽이 꺾이는지: 거기 닿는 두 변이 한 직선이 아니다 */
function turning(v: P2, rim: readonly Seg[]): boolean {
  const ways = rim.flatMap(([s, t]): P2[] => [[s, t], [t, s]].flatMap(([a, b]): P2[] => (Math.hypot(a![0] - v[0], a![1] - v[1]) < 1e-4 ? [((l) => [(b![0] - a![0]) / l, (b![1] - a![1]) / l] as P2)(Math.hypot(b![0] - a![0], b![1] - a![1]) || 1)] : [])));
  return ways.length !== 2 || Math.abs(cross(ways[0]!, ways[1]!)) > 0.01;
}
/** 겹친 점을 뺀 고리 */
const tidy = (p: readonly P2[]): P2[] => p.filter((v, i) => ((q) => Math.hypot(v[0] - q[0], v[1] - q[1]) > 1e-6)(p[(i + 1) % p.length]!));
/** 토막에서 볼록한 고리들 속에 든 데를 뺀 것 */
function outsideOf(rings: readonly (readonly P2[])[], seg: Seg | null): Seg[] {
  let list = seg ? [seg] : [];
  for (const r of rings)
    list = list.flatMap(([p, q]): Seg[] => {
      const cut = inside(r, [p, q]);
      if (!cut) return [[p, q]];
      return ([[p, cut[0]], [cut[1], q]] as Seg[]).filter(([a, b]) => Math.hypot(a[0] - b[0], a[1] - b[1]) > 1e-3);
    });
  return list;
}
/** 가장자리의 토막들을 고리로 */
function loopsOf(rims: readonly Seg[]): P2[][] {
  return joined(rims).filter((l) => l.closed).map((l) => Array.from({ length: l.points.length / 2 }, (_, i): P2 => [l.points[i * 2]!, l.points[i * 2 + 1]!]));
}
