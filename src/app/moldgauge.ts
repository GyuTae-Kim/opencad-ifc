/**
 * 거푸집을 대는 넓이의 셈(101차, 순수 — DOM 없음): 콘크리트 부재마다 겉면을 나눠, 다른 콘크리트에 닿은 데와 다른 부재가 세는 데와 대지 않는 데를 빼고 남은 것을 면의 갈래마다 낸다. 부재를 모으는 것은 moldjobs.ts, 표는 moldsheet.ts.
 *
 * - 셈은 겉면의 삼각형마다 다른 입체의 단면으로 덮인 넓이를 정확히 재는 것(lapvolume.ts faces)이다. 면을 바깥으로 2 mm 띄운 자리가 다른 콘크리트의 속이면 닿은 데(파고든 데도)이고, 안쪽으로 2 mm 들어간 자리만 다른 것의 속이면 두 부재의 겉이 한자리에 겹쳐 그려진 것이라
 *   차례가 앞선 부재가 한 번만 센다. 그래서 모형의 틈 2 mm까지는 닿은 것이고, 그보다 벌어진 신축 이음은 두 면을 다 센다
 * - 온 겉면은 언제나 넷으로 남김없이 나뉜다: 대는 면 + 닿은 데 + 다른 부재가 세는 데 + 대지 않는 면. 부재를 몇 개 겹쳐 그려도 대는 면을 모두 더한 것은 모든 콘크리트를 한 덩어리로 보았을 때의 겉면(대지 않는 면을 뺀 것)이다
 * - 옆면은 수평에서 45°보다 선 면, 밑면은 아래를 보는 그 밖의 면이다. 위를 보는 면은 기울기가 넣은 각보다 클 때만 댄다(넣지 않으면 45°보다 선 것만 옆면으로)
 * - 굽은 면: 이웃한 평면과 25° 안으로 꺾이며 이어진 좁은 평면들. 넓이는 평면으로 나누기 전의 원호로 바로잡는다(점이 원 위에 있으므로 꺾인 각에서 정해진다). 기운 면: 수직이나 수평에서 0.5° 넘게 벗어난 평면
 * - 개구부의 옆면: 평면 하나의 속에 난 고리에서 안쪽으로 들어간 면들이다. 어느 쪽을 보든(창의 밑턱도) 댄다. 부재의 가장자리에 닿은 문 자리는 고리가 아니라 그 양옆과 위가 벽의 옆면과 밑면이다
 *   고리의 넓이가 넣은 넓이보다 작으면 그 구멍은 없는 것으로 본다: 면은 메우고 옆면은 대지 않는다
 * - 작은 접합부(102차): 다른 부재에 닿은 자리의 넓이가 넣은 넓이보다 작으면 빼지 않는다. 맞댄 두 면 가운데 넓은 쪽(보의 끝이 닿은 기둥의 옆면)에서만이다: 좁은 쪽은 그 부재의 끝이라 거푸집이 없다.
 *   넓이가 같으면 두 면이 서로를 다 덮은 것이라 둘 다 뺀다. 파고든 자리에서는 차례가 앞선 부재의 면이 넓은 쪽이고, 뒤에 오는 부재의 묻힌 면은 언제나 뺀다. 자리의 넓이는 평면 하나(굽은 면은 이어진 면 모두)에서 한 부재에 닿은 만큼이다
 * - 밑면의 높이: 그 바로 밑에 있는 콘크리트의 윗면까지. 밑에 아무것도 없으면 맨 아래층의 바닥까지다. 넣은 높이보다 높은 데를 넓이로 가른다. 기운 밑면은 0.25 m마다 나눠 본다
 * - 일의 양: 평면(이웃한 나란한 삼각형의 묶음)마다 곁의 입체를 자른 선분의 수. 평면의 수 × 곁의 입체의 수를 넘지 않는다
 */
import { triangulateRegion } from '../ifc/geom/mesh';
import { groupLoops, inLoop, loopArea, traceLoops } from './beyond';
import { BoxTree, soup, type Soup, treeOf, weld } from './clashgeom';
import { faces, type Other, type Work } from './lapvolume';
import type { Paced } from './plancut';

type V3 = [number, number, number];
type P2 = [number, number];
/** 부재 하나. rank가 작을수록 겹친 면을 먼저 갖는다. own이 아니면 닿은 데를 빼는 데만 쓰고(공장에서 만든 콘크리트 · 말뚝) 제 면은 세지 않는다 */
export interface MoldBody {
  solids: readonly Soup[];
  rank: number;
  own: boolean;
  /** 기초: 밑면이 땅이나 버림 콘크리트에 놓인다 */
  footing?: boolean;
}
/** 규칙(m · m² · 도). 없는 것은 쓰지 않는다. ground와 floor는 장면의 높이: 그보다 낮은 밑면은 땅에 닿은 것으로 보고, 밑에 아무것도 없으면 floor에서 높이를 잰다 */
export interface MoldRule {
  steep?: number;
  high?: number;
  hole?: number;
  joint?: number;
  ground: number;
  floor: number;
}
export const FACES = ['side', 'soffit', 'hole', 'slant', 'ground'] as const;
/** 옆면 · 밑면 · 개구부의 옆면 · 기운 윗면 · 땅에 닿은 밑면 */
export type Face = (typeof FACES)[number];
export const BENDS = ['', 'curved', 'sloped'] as const;
export type Bend = (typeof BENDS)[number];
/** 대는 면의 갈래 하나 */
export interface MoldFace {
  face: Face;
  bend: Bend;
  high: boolean;
  area: number;
}
export interface MoldGauge {
  /** 온 겉넓이 */
  skin: number;
  faces: MoldFace[];
  /** 대지 않는 윗면과, 그 가운데 기운 것(0.5° 넘게) */
  top: number;
  tilted: number;
  /** 닿아서 뺀 데: 다른 부재마다(부재의 차례). 제 다른 입체에 닿은 데는 inner */
  touch: Map<number, number>;
  /** touch 가운데 선 면(옆면과 개구부의 옆면)이 닿은 것(131차). 그 면의 자리를 앞선 부재가 가지면 세지 않는다: 파고든 데는 앞선 쪽의 면에서만 센다 */
  beside: Map<number, number>;
  inner: number;
  /** 다른 부재와 한자리에 겹쳐 그려져 그쪽이 세는 데 */
  shared: number;
  /** 작아서 메운 구멍: 수, 메운 넓이(faces에 들었다), 대지 않는 그 옆면 */
  holes: { count: number; filled: number; skipped: number };
  /** 작아서 빼지 않은 접합부: 수와 넓이(faces에 들었다) */
  joints: { count: number; area: number };
  /** 밑에 콘크리트가 없지만 맨 아래층의 바닥에서 재어 높은 곳이 아니라고 본 밑면 */
  bare: number;
}
/** 센 면의 조각을 받는다: 부재의 차례, 갈래, 삼각형들(아홉 수씩) */
export type Painted = (body: number, of: Omit<MoldFace, 'area'>, P: number[]) => void;

/** 닿았다고 보는 틈(m) */
const GAP = 2e-3;
const FLAT = Math.sin((0.5 * Math.PI) / 180);
const LEVEL = Math.cos((0.5 * Math.PI) / 180);
/** 같은 평면으로 보는 꺾임과, 굽은 면으로 보는 가장 큰 꺾임 */
const PLANE = Math.cos((0.06 * Math.PI) / 180);
const SMOOTH = Math.cos((25 * Math.PI) / 180);
/** 기운 밑면을 나눠 보는 높이와, 밑의 기운 윗면을 자르는 높이의 사이(m) */
const BAND = 0.25;
const STEP = 0.1;
const NEAR = 1e-3;

/** 덮은 것이 띄운 자리(out)에 있는지, 들어간 자리에 있는지(in은 겹친 면을 먼저 갖는 것, core는 그 밖), 밑에 있는지 */
type How = 'out' | 'in' | 'core' | 'low' | 'deep';
/** 칠할 조각: v의 두 끝과, 그 높이의 왼쪽과 오른쪽 u */
interface Strip {
  v0: number;
  v1: number;
  l: readonly [number, number];
  r: readonly [number, number];
  far: boolean;
}
/** 입체 하나의 평면 하나 */
interface Plane {
  tris: number[];
  n: V3;
  area: number;
  /** 원호로 바로잡는 배 */
  grow: number;
  curved: boolean;
  /** 이어진 굽은 평면들의 첫 차례. 평평한 것은 제 차례 */
  band: number;
}
const cross = (a: Readonly<V3>, b: Readonly<V3>): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Readonly<V3>, b: Readonly<V3>): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const at = (P: ArrayLike<number>, i: number): V3 => [P[i]!, P[i + 1]!, P[i + 2]!];

/** 이웃한 나란한 삼각형들을 평면으로. edges는 평면마다 그 둘레의 변들(두 점, 여섯 수씩) */
function* planesOf({ n, P, N }: Soup): Paced<{ planes: Plane[]; edges: number[][] }> {
  const V = yield* weld(P, 1e-5) as Generator<undefined, Int32Array>;
  const size = V.length;
  const by = new Map<number, number>();
  const live = (t: number): boolean => N[t * 3] !== 0 || N[t * 3 + 1] !== 0 || N[t * 3 + 2] !== 0;
  for (let t = 0; t < n; t++) for (let e = 0; e < 3; e++) by.set(V[t * 3 + e]! * size + V[t * 3 + ((e + 1) % 3)]!, t * 3 + e);
  const twin = (t: number, e: number): number => ((k) => (k === undefined ? -1 : Math.floor(k / 3)))(by.get(V[t * 3 + ((e + 1) % 3)]! * size + V[t * 3 + e]!));
  const of = new Int32Array(n).fill(-1);
  const planes: Plane[] = [];
  for (let t = 0; t < n; t++) {
    if (of[t]! >= 0 || !live(t)) continue;
    const p: Plane = { tris: [], n: at(N, t * 3), area: 0, grow: 1, curved: false, band: planes.length };
    const id = planes.push(p) - 1;
    of[t] = id;
    const todo = [t];
    for (let q = todo.pop(); q !== undefined; q = todo.pop()) {
      p.tris.push(q);
      const [a, b, c] = [at(P, q * 9), at(P, q * 9 + 3), at(P, q * 9 + 6)];
      p.area += Math.hypot(...cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]])) / 2;
      for (let e = 0; e < 3; e++) {
        const m = twin(q, e);
        // 넓이가 없는 바늘 삼각형은 법선이 없다: 이웃한 평면에 넣어, 구멍의 둘레가 거기서 끊기지 않게 한다
        if (m >= 0 && of[m]! < 0 && (!live(m) || dot(p.n, at(N, m * 3)) > PLANE)) (of[m] = id), todo.push(m);
      }
    }
    if (!(id & 0xff)) yield;
  }
  // 이웃한 평면과 매끄럽게 이어진 변: 평면마다 [이웃, 꺾인 각, 변의 길이]
  const smooth = planes.map((): [number, number, number][] => []);
  const edges = planes.map((): number[] => []);
  for (let t = 0; t < n; t++) {
    const id = of[t]!;
    if (id < 0) continue;
    for (let e = 0; e < 3; e++) {
      const m = twin(t, e);
      const to = m < 0 ? -1 : of[m]!;
      if (to === id) continue;
      const [a, b] = [at(P, t * 9 + e * 3), at(P, t * 9 + ((e + 1) % 3) * 3)];
      edges[id]!.push(...a, ...b);
      if (to < 0) continue;
      const c = dot(planes[id]!.n, planes[to]!.n);
      if (c > SMOOTH) smooth[id]!.push([to, Math.acos(Math.min(1, c)), Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])]);
    }
  }
  /** 매끄러운 변에 곧은 폭 */
  const wide = planes.map((p, i) => ((l) => (l ? p.area / l : Infinity))(smooth[i]!.reduce((m, [, , l]) => Math.max(m, l), 0)));
  const kin = (i: number): number => new Set(smooth[i]!.map(([to]) => to)).size;
  planes.forEach((p, i) => (p.curved = kin(i) > 1 && smooth[i]!.some(([to]) => kin(to) > 1 || wide[i]! < 1.5 * wide[to]!)));
  // 원호의 끝 토막은 매끄러운 이웃이 하나뿐이다. 거기 이어진 넓은 평면은 굽은 것이 아니다
  const ends = planes.flatMap((p, i) => (!p.curved && smooth[i]!.some(([to]) => planes[to]!.curved && wide[i]! < 1.5 * wide[to]!) ? [i] : []));
  for (const i of ends) planes[i]!.curved = true;
  planes.forEach((p, i) => {
    if (!p.curved) return;
    // 양쪽 변에서 꺾인 각의 반씩이 이 토막이 차지하는 각이다. 끝 토막은 한쪽만 안다
    const by = new Map<number, number>();
    for (const [to, a] of smooth[i]!) if (planes[to]!.curved) by.set(to, a);
    const all = [...by.values()].sort((a, b) => b - a).slice(0, 2);
    const half = all.length ? all.reduce((s, a) => s + a, 0) / all.length / 2 : 0;
    p.grow = half > 1e-6 ? half / Math.sin(half) : 1;
  });
  // 이어진 굽은 평면들을 한 면으로
  planes.forEach((p, i) => {
    if (!p.curved || p.band !== i) return;
    const todo = [i];
    for (let q = todo.pop(); q !== undefined; q = todo.pop()) for (const [to] of smooth[q]!) if (planes[to]!.curved && planes[to]!.band === to && to > i) (planes[to]!.band = i), todo.push(to);
  });
  return { planes, edges };
}

/** 평면 위의 두 축: u × v = n */
function frameOf(n: Readonly<V3>): [V3, V3] {
  const a: V3 = Math.abs(n[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
  const u = cross(a, n);
  const l = Math.hypot(...u);
  const x = u.map((v) => v / l) as V3;
  return [x, cross(n, x)];
}
/** 바늘 삼각형 하나로 이어져 한 고리로 나온 두 구멍(또는 구멍과 바깥 둘레)을, 같은 점을 두 번 지나는 데서 가른다. 일의 양: 점의 수 */
function apartOf(ring: readonly number[]): number[][] {
  const out: number[][] = [];
  const path: P2[] = [];
  const met = new Map<string, number>();
  const key = ([x, y]: P2): string => `${Math.round(x * 1e5)},${Math.round(y * 1e5)}`;
  for (let i = 0; i < ring.length; i += 2) {
    const p: P2 = [ring[i]!, ring[i + 1]!];
    const was = met.get(key(p));
    if (was !== undefined) {
      const own = path.splice(was);
      for (const q of own) met.delete(key(q));
      out.push(own.flat());
    }
    met.set(key(p), path.push(p) - 1);
  }
  out.push(path.flat());
  return out.filter((p) => p.length > 4 && Math.abs(loopArea(p)) > 1e-6);
}
/** 평면의 속에 난 구멍들: 고리(두 축의 좌표)와 넓이, 그 옆면의 삼각형들 */
function holesIn({ P, N, n: count }: Soup, plane: Plane, edges: readonly number[]): { ring: number[]; area: number; sides: number[]; frame: [V3, V3]; o: V3 }[] {
  if (edges.length < 36) return [];
  const o = at(P, plane.tris[0]! * 9);
  const frame = frameOf(plane.n);
  const flat = (p: Readonly<V3>): P2 => ((d: V3) => [dot(d, frame[0]), dot(d, frame[1])] as P2)([p[0] - o[0], p[1] - o[1], p[2] - o[2]]);
  const seg: number[] = [];
  for (let i = 0; i < edges.length; i += 6) seg.push(...flat(at(edges, i)), ...flat(at(edges, i + 3)));
  const regions = groupLoops(traceLoops(seg, 1e-5).flatMap(apartOf), true);
  const out: ReturnType<typeof holesIn> = [];
  for (const ring of regions.flatMap((r) => r.slice(1))) {
    const box = [0, 1].map((k) => ring.filter((_, i) => i % 2 === k)).map((l) => [l.reduce((m, v) => Math.min(m, v), Infinity) - NEAR, l.reduce((m, v) => Math.max(m, v), -Infinity) + NEAR] as const);
    const on = ([x, y]: P2): boolean => {
      if (x < box[0]![0] || x > box[0]![1] || y < box[1]![0] || y > box[1]![1]) return false;
      for (let i = 0; i < ring.length; i += 2) {
        const [ax, ay] = [ring[i]!, ring[i + 1]!];
        const [dx, dy] = [ring[(i + 2) % ring.length]! - ax, ring[(i + 3) % ring.length]! - ay];
        const l = dx * dx + dy * dy;
        const f = l ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / l)) : 0;
        if (Math.hypot(x - ax - dx * f, y - ay - dy * f) <= NEAR) return true;
      }
      return false;
    };
    const sides: number[] = [];
    let below = false;
    for (let t = 0; t < count; t++) {
      const n = at(N, t * 3);
      if (Math.abs(dot(n, plane.n)) > 0.5) continue;
      const T = [0, 3, 6].map((e) => at(P, t * 9 + e));
      const far = T.map((p) => dot([p[0] - o[0], p[1] - o[1], p[2] - o[2]] as V3, plane.n));
      if (far.some((d) => d > NEAR) || !T.every((p) => on(flat(p)))) continue;
      // 구멍의 옆면은 고리의 속을 본다. 판을 뚫고 위아래로 선 기둥까지 한 입체로 적은 것의 기둥은 밖을 본다
      const [cx, cy] = flat([0, 1, 2].map((k) => (T[0]![k]! + T[1]![k]! + T[2]![k]!) / 3) as V3);
      const [nx, ny] = [dot(n, frame[0]), dot(n, frame[1])];
      const l = Math.hypot(nx, ny) || 1;
      if (!inLoop(ring, cx + (nx / l) * 2 * NEAR, cy + (ny / l) * 2 * NEAR)) continue;
      below ||= far.some((d) => d < 0 - NEAR);
      sides.push(t);
    }
    // 튀어나온 것(판 위에 선 기둥까지 한 입체로 적은 것)의 자리는 구멍이 아니다
    if (below) out.push({ ring, area: Math.abs(loopArea(ring)), sides, frame, o });
  }
  return out;
}

/** 삼각형들을 수평면들로 잘라, 높이의 띠마다 */
function bandsOf(P: readonly number[]): { z: number; P: number[] }[] {
  const zs = P.filter((_, i) => i % 3 === 2);
  const [lo, hi] = [zs.reduce((m, v) => Math.min(m, v), Infinity), zs.reduce((m, v) => Math.max(m, v), -Infinity)];
  if (hi - lo <= BAND) return [{ z: (lo + hi) / 2, P: [...P] }];
  const out: { z: number; P: number[] }[] = [];
  const count = Math.ceil((hi - lo) / BAND);
  for (let i = 0; i < count; i++) {
    const [a, b] = [lo + ((hi - lo) * i) / count, lo + ((hi - lo) * (i + 1)) / count];
    const own: number[] = [];
    for (let o = 0; o < P.length; o += 9) {
      let poly = [at(P, o), at(P, o + 3), at(P, o + 6)];
      for (const [z, way] of [[a, 1], [b, -1]] as const) {
        const next: V3[] = [];
        poly.forEach((p, k) => {
          const q = poly[(k + 1) % poly.length]!;
          const [s, t] = [(p[2] - z) * way, (q[2] - z) * way];
          if (s >= 0) next.push(p);
          if (s >= 0 !== t >= 0) next.push([0, 1, 2].map((j) => p[j]! + ((q[j]! - p[j]!) * s) / (s - t)) as V3);
        });
        poly = next;
      }
      for (let k = 1; k + 1 < poly.length; k++) own.push(...poly[0]!, ...poly[k]!, ...poly[k + 1]!);
    }
    if (own.length) out.push({ z: (a + b) / 2, P: own });
  }
  return out;
}
/** 윗면의 높이 바로 밑(5 mm). 끝자리만 다른 것은 하나로 */
const topAt = (z: number): number => Math.round(z * 1e4) / 1e4 - 5e-3;
/** 입체의 윗면의 높이들 바로 밑: 거기서 자르면 그 윗면의 넓이가 나온다 */
function topsOf({ n, P, N }: Soup): number[] {
  const out = new Set<number>();
  for (let t = 0; t < n; t++) {
    const up = N[t * 3 + 2]!;
    if (up < 0.02) continue;
    const z = [P[t * 9 + 2]!, P[t * 9 + 5]!, P[t * 9 + 8]!];
    const [lo, hi] = [Math.min(...z), Math.max(...z)];
    if (up > LEVEL) out.add(topAt(hi));
    else for (let k = Math.ceil(lo / STEP); k * STEP < hi; k++) out.add(k * STEP);
  }
  return [...out].sort((a, b) => a - b);
}

/** 부재마다의 거푸집. 콘크리트만 준다. 일부만 칠할 때는 그 밖의 것을 own이 아닌 것으로 주고, 겹친 면을 누가 갖는지는 whole에서 본다 */
export function* gaugeMolds(bodies: readonly MoldBody[], rule: MoldRule, paint?: Painted, whole: readonly MoldBody[] = bodies): Paced<(MoldGauge | null)[]> {
  const all = bodies.flatMap((b, body) => b.solids.map((s) => ({ s, body })));
  /** 겹친 면을 j가 i보다 먼저 갖는지 */
  const before = (j: number, i: number): boolean => ((a, b) => (a === b ? j < i : a < b))(bodies[all[j]!.body]!.rank, bodies[all[i]!.body]!.rank);
  const boxes = new Float64Array(all.length * 6);
  all.forEach(({ s }, i) => boxes.set(s.box, i * 6));
  const tree = yield* BoxTree.grow(all.length, boxes) as Generator<undefined, BoxTree>;
  const tops = new Map<number, number[]>();
  const work: Work = { n: 0 };
  const out: (MoldGauge | null)[] = bodies.map((b) => (b.own ? { skin: 0, faces: [], top: 0, tilted: 0, touch: new Map(), beside: new Map(), inner: 0, shared: 0, holes: { count: 0, filled: 0, skipped: 0 }, joints: { count: 0, area: 0 }, bare: 0 } : null));

  /** 입체마다의 평면과, 구멍의 옆면인 삼각형(메울 만큼 작은지)과, 평면마다 메울 삼각형. plugs는 메운 윗면의 높이와 그 마개 */
  const cuts: { planes: Plane[]; small: Map<number, boolean>; fills: number[][]; count: number; plugs: { c: number; s: Soup }[] }[] = [];
  for (const { s, body } of all) {
    yield;
    const own: (typeof cuts)[number] = { planes: [], small: new Map(), fills: [], count: 0, plugs: [] };
    cuts.push(own);
    // 공장에서 만든 바닥판의 작은 구멍도 그 위의 밑면에서는 메운 바닥이다: 접합부의 규칙을 함께 넣었을 때만 메워, 같은 구멍의 위가 높은 곳으로 갈렸다(127차)
    if (!bodies[body]!.own && !whole[body]!.own && rule.joint === undefined && (rule.hole === undefined || rule.high === undefined)) continue;
    const { planes, edges } = yield* planesOf(s);
    own.planes = planes;
    own.fills = planes.map((): number[] => []);
    const met: (readonly number[])[] = [];
    planes.forEach((p, i) => {
      if (p.curved) return;
      for (const { ring, area, sides, frame, o } of holesIn(s, p, edges[i]!)) {
        // 꼭 1 m²인 구멍은 1 m²보다 작지 않다: 형상의 좌표에서 끝자리가 모자랄 수 있다
        const tiny = rule.hole !== undefined && area < rule.hole * (1 - 1e-4);
        for (const t of sides) own.small.set(t, tiny && own.small.get(t) !== false);
        if (!tiny) continue;
        const pts = ring.flatMap((_, k): P2[] => (k % 2 ? [] : [[ring[k]!, ring[k + 1]!]]));
        const outer = loopArea(ring) < 0 ? [...pts].reverse() : pts;
        const spot = (q: P2, by = 0): V3 => [0, 1, 2].map((k) => o[k]! + frame[0][k]! * q[0] + frame[1][k]! * q[1] + p.n[k]! * by) as V3;
        const T = triangulateRegion({ outer, holes: [] });
        for (const k of T) own.fills[i]!.push(...spot(outer[k]!));
        // 메운 구멍은 그 위의 밑면에서 보아도 바닥이다
        if (p.n[2] > LEVEL) own.plugs.push({ c: topAt(o[2]), s: soup(Float64Array.from([...T.flatMap((k) => spot(outer[k]!)), ...[...T].reverse().flatMap((k) => spot(outer[k]!, -0.01)), ...outer.flatMap((q, k) => ((w) => [...spot(q), ...spot(q, -0.01), ...spot(w, -0.01), ...spot(q), ...spot(w, -0.01), ...spot(w)])(outer[(k + 1) % outer.length]!))])) });
        // 뚫린 구멍은 두 면에 고리가 하나씩이다: 옆면을 나눠 쓰면 구멍 하나다
        if (!met.some((c) => sides.some((t) => c.includes(t)))) met.push(sides);
      }
    });
    own.count = met.length;
  }

  /** 빼지 않을 만큼 작은지 끝에서 정할 자리: 면과 닿은 부재마다. put은 그 면에 넣는다 */
  const joints = new Map<string, { me: number; planes: Set<number>; to: number; core: boolean; area: number; put: (() => void)[] }>();
  const kept = new Set<string>();
  const spotOf = (me: number, i: number, to: string): string => `${me} ${cuts[me]!.planes[i]!.band} ${to.split(':', 2).join(':')}`;
  const draws: (() => Paced<void>)[] = [];
  /** covered가 마지막으로 잰 면에서, 닿았지만 그 자리를 앞선 부재가 갖는 넓이 */
  const veiled = new Map<string, number>();
  const solidsOf = bodies.map((): number[] => []);
  all.forEach(({ body }, j) => solidsOf[body]!.push(j));

  for (const [me, { s, body }] of all.entries()) {
    const g = out[body];
    if (!g) continue;
    yield;
    const { planes, small, fills, count } = cuts[me]!;
    g.holes.count += count;

    for (const [i, p] of planes.entries()) {
      if (work.n > 2e4) yield void (work.n = 0);
      const { n, grow } = p;
      // 평면의 삼각형을 구멍의 옆면인 것과 아닌 것으로
      const groups = new Map<'' | 'hole' | 'skip' | 'fill', number[]>();
      for (const t of p.tris) {
        const kind = small.has(t) ? (small.get(t) ? 'skip' : 'hole') : '';
        const own = groups.get(kind) ?? [];
        groups.set(kind, own);
        for (let k = t * 9; k < t * 9 + 9; k++) own.push(s.P[k]!);
      }
      if (fills[i]!.length) groups.set('fill', fills[i]!);
      const up = n[2];
      const bend: Bend = p.curved ? 'curved' : Math.abs(up) > FLAT && Math.abs(up) < LEVEL ? 'sloped' : '';
      const tilt = Math.acos(Math.min(1, Math.abs(up)));
      const stands = tilt > Math.PI / 4 - 1e-4;
      for (const [kind, P] of groups) {
        const area = areaOf(P) * grow;
        if (kind !== 'fill') g.skin += area;
        if (kind === 'skip') {
          g.holes.skipped += area;
          continue;
        }
        const idle = kind !== 'hole' && up > FLAT / 100 && (rule.steep === undefined ? !stands : (tilt * 180) / Math.PI <= rule.steep + 0.01);
        const down = !stands && up < 0;
        // 대지 않는 윗면은 무엇에 닿았든 대지 않는다. 기운 것만 덮이지 않은 넓이를 센다
        if (idle) {
          if (kind === 'fill') continue;
          g.top += area;
          if (up < LEVEL) g.tilted += area - [...(yield* covered(me, P, n, null)).values()].reduce((m, v) => m + v * grow, 0);
          continue;
        }
        const zs = P.filter((_, k) => k % 3 === 2);
        for (const band of down && kind !== 'hole' && bend && rule.high !== undefined ? bandsOf(P) : [{ z: zs.reduce((m, v) => Math.min(m, v), Infinity), P }]) {
          const face: Face = kind === 'hole' ? 'hole' : stands ? 'side' : !down ? 'slant' : bodies[body]!.footing || band.z <= rule.ground + 0.05 ? 'ground' : 'soffit';
          const z = face === 'soffit' && rule.high !== undefined ? band.z : null;
          /** 밑에 무엇이 있는지 모르는 조각이 높은 곳인지: 맨 아래층의 바닥에서 잰다 */
          const lofty = z !== null && z - rule.floor > rule.high! + 1e-3;
          const put = (area: number, high: boolean): void => {
            if (area < 1e-9) return;
            const f = g.faces.find((x) => x.face === face && x.bend === bend && x.high === high);
            if (f) f.area += area;
            else g.faces.push({ face, bend, high, area });
            if (kind === 'fill') g.holes.filled += area;
          };
          let open = areaOf(band.P) * grow;
          const least = 1e-9 * open;
          for (const [to, a0] of yield* covered(me, band.P, n, z)) {
            const a = a0 * grow;
            open -= a;
            if (!to.startsWith('t') && to !== 'shared') put(a, to === 'high');
            else if (kind === 'fill') continue;
            else if (to === 'shared') g.shared += a;
            else if (Number.parseInt(to.slice(1), 10) === body) g.inner += a;
            else {
              const o = Number.parseInt(to.slice(1), 10);
              const real = face === 'side' || face === 'hole' ? a - (veiled.get(to) ?? 0) * grow : 0;
              const cut = (): void => void (g.touch.set(o, (g.touch.get(o) ?? 0) + a), real > 1e-9 && g.beside.set(o, (g.beside.get(o) ?? 0) + real));
              if (rule.joint === undefined) cut();
              else {
                const key = spotOf(me, i, to);
                const j = joints.get(key) ?? { me, planes: new Set(), to: o, core: to.includes(':core'), area: 0, put: [] };
                joints.set(key, j);
                j.planes.add(i);
                j.area += a;
                j.put.push(() => {
                  if (!kept.has(key)) return cut();
                  g.joints.area += a;
                  put(a, to.endsWith(':high') || (lofty && !to.endsWith(':low')));
                  if (z !== null && !lofty && to.endsWith(':')) g.bare += a;
                });
              }
            }
          }
          // 아무것에도 덮이지 않았고, 밑면이면 그 밑에 콘크리트도 없다
          if (open > least) {
            put(open, lofty);
            if (z !== null && !lofty) g.bare += open;
          }
          if (!paint) continue;
          const draw = (): Paced<void> => drawn(me, i, band.P, n, z, (high, P) => paint(body, { face, bend, high }, P));
          if (rule.joint === undefined) yield* draw();
          else draws.push(draw);
        }
      }
    }
  }
  for (const [key, j] of joints) {
    if (work.n > 2e4) yield void (work.n = 0);
    // 끝이 스친 자리(1 cm²까지)는 접합부가 아니다
    if (j.area >= 1e-4 && j.area < rule.joint! * (1 - 1e-4) && broad(j)) {
      kept.add(key);
      out[all[j.me]!.body]!.joints.count++;
    }
    for (const put of j.put) put();
  }
  for (const draw of draws) yield* draw();
  return out;

  /** 맞댄 두 면 가운데 이쪽이 넓은지 */
  function broad({ me, planes, to, core, area }: NonNullable<ReturnType<typeof joints.get>>): boolean {
    const { body } = all[me]!;
    const sizeOf = (l: readonly Plane[], band: number): number => l.reduce((m, p) => (p.band === band ? m + p.area * p.grow : m), 0);
    const mine = sizeOf(cuts[me]!.planes, cuts[me]!.planes[[...planes][0]!]!.band);
    if (core) return (bodies[body]!.rank - bodies[to]!.rank || body - to) < 0 && mine > area * (1 + 1e-4);
    let theirs = -1;
    for (const i of planes) {
      const p = cuts[me]!.planes[i]!;
      const box = boxAt(all[me]!.s, p);
      for (const j of solidsOf[to]!) {
        const x = all[j]!;
        const l = cuts[j]!.planes;
        work.n += l.length;
        for (const q of l) if (dot(q.n, p.n) < -0.96 && boxAt(x.s, q).every((v, k) => (k < 3 ? v <= box[k + 3]! + 2 * GAP : v >= box[k - 3]! - 2 * GAP))) theirs = Math.max(theirs, sizeOf(l, q.band));
      }
    }
    return theirs >= 0 && mine > theirs * (1 + 1e-4);
  }

  /** 곁의 입체들: 면을 띄운 자리에서 자를 것과, 밑에 있는 것의 윗면 */
  function* around(me: number, P: readonly number[], n: V3, z: number | null): Paced<{ others: Other[]; about: BoxTree; says: ((c: number) => { how: How; of: number }) }> {
    const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    P.forEach((v, i) => ((box[i % 3] = Math.min(box[i % 3]!, v)), (box[(i % 3) + 3] = Math.max(box[(i % 3) + 3]!, v))));
    const pad = 2 * GAP;
    const others: Other[] = [];
    const meta: { how: How; of: number }[] = [];
    const reach: number[] = [];
    const push = (of: number, how: (typeof meta)[number]['how'], by: V3, tree: BoxTree, flat?: Other['flat'], solid = all[of]!.s): void => {
      const code = meta.push({ how, of }) - 1;
      others.push({ id: code, code, solid, tree, by, ...(flat ? { flat, far: true as const } : {}) });
      const b = [...solid.box].map((v, k) => v + by[k % 3]!);
      if (flat) [b[2], b[5]] = [box[2]! - 1, box[5]! + 1];
      reach.push(b[0]! - 1e-6, b[1]! - 1e-6, b[2]! - 1e-6, b[3]! + 1e-6, b[4]! + 1e-6, b[5]! + 1e-6);
    };
    for (const j of tree.hits([box[0]! - pad, box[1]! - pad, box[2]! - pad, box[3]! + pad, box[4]! + pad, box[5]! + pad])) {
      if (j === me) continue;
      const t = yield* treeOf(all[j]!.s) as Generator<undefined, BoxTree>;
      push(j, 'out', n.map((v) => 0 - v * GAP) as V3, t);
      // 뒤에 오는 것은 이 면을 갖지 않는다
      const first = before(j, me) && whole[all[j]!.body]!.own;
      if (first || rule.joint !== undefined) push(j, first ? 'in' : 'core', n.map((v) => v * GAP) as V3, t);
    }
    // 맨 아래층의 바닥에서도 넣은 높이보다 높으면, 그보다 밑에 무엇이 있든 높은 곳이다: 층이 많아도 바로 밑의 층까지만 본다
    const reachDown = z === null ? 0 : z - rule.floor > rule.high! + 1e-3 ? z - rule.high! - 0.02 : -Infinity;
    if (z !== null)
      for (const j of tree.hits([box[0]!, box[1]!, reachDown, box[3]!, box[4]!, z])) {
        if (j === me) continue;
        let own = tops.get(j);
        if (!own) tops.set(j, (own = topsOf(all[j]!.s)));
        const t = yield* treeOf(all[j]!.s) as Generator<undefined, BoxTree>;
        const under = (c: number, t: BoxTree, solid?: Soup): void => void (c < z - 0.01 && c > reachDown - 0.02 && push(j, z - c - 5e-3 <= rule.high! + 1e-3 ? 'low' : 'deep', [0, 0, 0], t, { n: [0, 0, -1], c: 0 - c }, solid));
        for (const c of own) under(c, t);
        for (const plug of cuts[j]!.plugs) under(plug.c, yield* treeOf(plug.s) as Generator<undefined, BoxTree>, plug.s);
      }
    return { others, about: yield* BoxTree.grow(others.length, Float64Array.from(reach)) as Generator<undefined, BoxTree>, says: (c) => meta[c]! };
  }
  /** 덮은 것들이 뜻하는 것: 닿은 부재(t와 그 차례. 작은 접합부를 가를 때는 파고든 자리인지와 밑이 가까운지까지 — t3:core:low) · 다른 부재가 셈(shared) · 밑이 가까움(low) · 멂(high) */
  function verdict(cover: readonly number[], says: (c: number) => { how: string; of: number }, me: number): string {
    let [touch, shared] = [-1, false];
    for (const c of cover) {
      const { how, of } = says(c);
      if (how === 'out') ((b) => (touch = touch < 0 || touch === all[me]!.body || (b !== all[me]!.body && bodies[b]!.rank * 1e6 + b < bodies[touch]!.rank * 1e6 + touch) ? b : touch))(all[of]!.body);
      else if (how === 'in') shared = true;
    }
    if (touch >= 0 && (rule.joint === undefined || touch === all[me]!.body)) return `t${touch}`;
    if (touch < 0 && shared) return 'shared';
    const met = cover.map(says);
    // 이 자리까지 올라온 입체는 그 중간의 윗면(창의 밑턱)이 바닥이 아니다
    const below = (how: How): boolean => met.some((x) => x.how === how && (touch < 0 || !met.some((y) => y.how === 'out' && y.of === x.of)));
    const under = below('low') ? 'low' : below('deep') ? 'high' : '';
    return touch < 0 ? under : `t${touch}:${met.some((x) => (x.how === 'in' || x.how === 'core') && all[x.of]!.body === touch) ? 'core' : ''}:${under}`;
  }
  function* covered(me: number, P: readonly number[], n: V3, z: number | null): Paced<Map<string, number>> {
    const { others, about, says } = yield* around(me, P, n, z);
    const sum = new Map<string, number>();
    veiled.clear();
    if (others.length)
      yield* faces(Float64Array.from(P), others, about, new Map(), null, work, (area, cover, N, _, k) => {
        const to = verdict(cover, says, me);
        const size = (area * Math.hypot(...N)) / Math.abs(N[k]!);
        sum.set(to, (sum.get(to) ?? 0) + size);
        if (to.startsWith('t') && cover.some((c) => says(c).how === 'in')) veiled.set(to, (veiled.get(to) ?? 0) + size);
      }) as Generator<undefined, void>;
    return sum;
  }
  /** 대는 조각들을 삼각형으로 */
  function* drawn(me: number, plane: number, P: readonly number[], n: V3, z: number | null, put: (high: boolean, P: number[]) => void): Paced<void> {
    const { others, about, says } = yield* around(me, P, n, z);
    const parts: Record<'low' | 'high', number[]> = { low: [], high: [] };
    for (let o = 0; o < P.length; o += 9) {
      const T = P.slice(o, o + 9);
      const [a, b, c] = [at(T, 0), at(T, 3), at(T, 6)];
      const N = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
      const axis = Math.abs(N[0]) >= Math.abs(N[1]) && Math.abs(N[0]) >= Math.abs(N[2]) ? 0 : Math.abs(N[1]) >= Math.abs(N[2]) ? 1 : 2;
      const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
      if (!N[axis]) continue;
      const spot = (x: number, y: number): V3 => {
        const p: V3 = [0, 0, 0];
        [p[u], p[v]] = [x, y];
        p[axis] = a[axis]! - (N[u]! * (x - a[u]!) + N[v]! * (y - a[v]!)) / N[axis]!;
        return p;
      };
      /** 위로 이어 갈 조각: 위쪽 두 끝마다. 같은 두 선 사이의 띠들을 하나로 잇는다 */
      let open = new Map<string, Strip>();
      let next = new Map<string, Strip>();
      let level = NaN;
      const flush = (list: Iterable<Strip>): void => {
        for (const { v0, v1, l, r, far } of list) {
          const quad = [spot(l[0], v0), spot(r[0], v0), spot(r[1], v1), spot(l[1], v1)];
          const ring = N[axis]! > 0 ? quad : [...quad].reverse();
          for (const [i, j, m] of [[0, 1, 2], [0, 2, 3]] as const) if (Math.hypot(...cross([0, 1, 2].map((q) => ring[j]![q]! - ring[i]![q]!) as V3, [0, 1, 2].map((q) => ring[m]![q]! - ring[i]![q]!) as V3)) > 1e-9) for (const q of [i, j, m]) parts[far ? 'high' : 'low'].push(...ring[q]!);
        }
      };
      const key = (l: number, r: number, far: boolean): string => `${Math.round(l * 1e6)},${Math.round(r * 1e6)},${far}`;
      const w: Work = {
        n: 0,
        trace: (cover, v0, v1, l, r) => {
          const to = verdict(cover, says, me);
          const joint = to.includes(':') && kept.has(spotOf(me, plane, to));
          if ((to.startsWith('t') && !joint) || to === 'shared') return;
          const under = joint ? to.slice(to.lastIndexOf(':') + 1) : to;
          const far = under === 'high' || (!under && z !== null && z - rule.floor > rule.high! + 1e-3);
          if (v0 !== level) {
            flush(open.values());
            [open, next, level] = [next, new Map(), v0];
          }
          const was = open.get(key(l[0], r[0], far));
          const slope = (p: readonly [number, number], a: number, b: number): number => (p[1] - p[0]) / (b - a);
          const goes = was && Math.abs(was.v1 - v0) < 1e-9 && Math.abs(slope(was.l, was.v0, was.v1) - slope(l, v0, v1)) < 1e-4 && Math.abs(slope(was.r, was.v0, was.v1) - slope(r, v0, v1)) < 1e-4;
          const strip: Strip = goes ? { v0: was.v0, v1, l: [was.l[0], l[1]], r: [was.r[0], r[1]], far } : { v0, v1, l, r, far };
          if (goes) open.delete(key(l[0], r[0], far));
          // 한 점으로 모이는 두 조각은 위쪽 끝이 같다
          const top = key(l[1], r[1], far);
          const twin = next.get(top);
          if (twin) flush([twin]);
          next.set(top, strip);
        },
      };
      yield* faces(Float64Array.from(T), others, about, new Map(), null, w, () => undefined) as Generator<undefined, void>;
      flush(open.values());
      flush(next.values());
    }
    if (parts.low.length) put(false, parts.low);
    if (parts.high.length) put(true, parts.high);
  }
}
const reaches = new WeakMap<Plane, Float64Array>();
/** 평면의 상자(다시 물으면 앞의 것) */
function boxAt({ P }: Soup, p: Plane): Float64Array {
  const was = reaches.get(p);
  if (was) return was;
  const b = new Float64Array([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
  for (const t of p.tris) for (let k = 0; k < 9; k++) ((v) => ((b[k % 3] = Math.min(b[k % 3]!, v)), (b[(k % 3) + 3] = Math.max(b[(k % 3) + 3]!, v))))(P[t * 9 + k]!);
  reaches.set(p, b);
  return b;
}
/** 삼각형들의 넓이 */
export function areaOf(P: ArrayLike<number>): number {
  let s = 0;
  for (let o = 0; o + 8 < P.length; o += 9) s += Math.hypot(...cross([P[o + 3]! - P[o]!, P[o + 4]! - P[o + 1]!, P[o + 5]! - P[o + 2]!], [P[o + 6]! - P[o]!, P[o + 7]! - P[o + 1]!, P[o + 8]! - P[o + 2]!])) / 2;
  return s;
}
/** 삼각형들을 입체로(장면 좌표) */
export const lumpOf = (P: Float64Array, to: readonly number[] = [0, 0, 0]): Soup => soup(P.map((v, i) => v + to[i % 3]!));
