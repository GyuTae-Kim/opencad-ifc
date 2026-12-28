/**
 * 방을 둘러싼 면이 저마다 무엇에 닿는지 재는 셈(107차 — 방마다의 열손실, 순수 — DOM 없음): 바깥 · 땅 · 옆방 · 위아래의 방. 모으고 셈하는 것은 lossjobs.ts, 온도와 환기는 lossbook.ts, 표는 losssheet.ts. 좌표는 장면의 m.
 *
 * - 넓이는 안쪽 치수다: 방 요소의 면을 그 방의 벽면까지 옮겨 잰다. 벽의 가운데 선까지 그렸거나 벽면에서 들여 그린 방도 같은 답이다(변마다의 거리는 roomgauge.ts의 off). 높이는 방 요소의 것이다
 *   열관류율 표(thermgauge.ts)의 넓이는 바깥 치수라 서로 다르다. 바깥에 닿는 면은 거기서 찾은 바깥쪽 면을 방의 면에 비춰 겹친 데를 잰다: 어디가 밖이고 땅인지와 뒤에 쌓인 켜가 두 표에서 같다
 * - 면마다 가까운 것부터 자리를 갖는다: 창과 문 · 마주한 방의 면 · 바깥쪽 면. 그래서 한 벽이 두 방에 걸치거나, 한 방의 벽 뒤가 반은 옆방이고 반은 밖이거나, 창이 두 방에 걸쳐도 저마다의 넓이를 준다
 * - 두 방 사이의 면은 짝마다 한 번만 재어 두 방에 같은 넓이로 준다. 한쪽에서 나간 열이 다른 쪽에 들어온 열과 같다. 위아래의 방은 평면에서 겹친 넓이다
 * - 아무것도 마주하지 않은 자리: 폭이 0.65 m가 안 되면 직각으로 닿은 벽의 끝이나 위층 벽의 밑이다. 세지 않고 넓이만 준다. 더 넓으면 방으로 적히지 않은 데라 무엇에 닿는지 모른다
 *   가는 띠에 이어진 넓은 자리도 넓은 것이다(120차): 한 변 0.65 m인 네모가 들어가는 덩어리는 띠가 아니다
 * - 방 사이의 켜는 그 사이를 곧게 지나며 만난 부재들이다. 곁의 부재의 꼭짓점에서 나눠 자리마다 본다. 부재가 하나도 없으면 트인 데다
 * - 결정(2026-12-27): 마주한 벽면 1.2 m · 위아래의 방 1.5 m · 바깥쪽 면 1.5 m 안 · 10°까지 어긋난 면 · 0.65 m는 스스로 정했다
 * - trace를 켜면(117차 — 방마다의 결로) 바깥쪽 면에도 방에서 밖으로 지나는 부재들을 재고, 방과 바깥의 면마다 켜의 갈래마다 어디를 보는지와 자리를 함께 준다. 답의 넓이는 같다
 * - 일의 양: 방의 면의 수 × 그 곁의 면의 수. 마주한 짝마다 도형 한 번과, 나눈 조각마다 곁의 부재의 삼각형의 수. 바깥쪽 면은 온 외벽이 한 갈래라, 방의 면마다 거기 걸친 삼각형만 추린다
 */
import { triangulateRegion } from '../ifc/geom/mesh';
import { loopArea } from './beyond';
import { patchesOf } from './areagauge';
import { hullOf } from './ductgauge';
import { areaOf, loopsIn, outlineOf, segsOf, shadowIn, type Loops, type Segs } from './planarea';
import { type SeamIn, type SeamSide, seamShares } from './lossseams';
import type { Paced } from './plancut';
import { boxOf, Seats, type Box } from './shelf';
import { Rays, type ThermBody } from './thermgauge';

export type V3 = [number, number, number];
type P2 = [number, number];
/** 방 하나: 삼각형들(점마다 셋, 바깥을 본다)과, 세로 면마다 벽면까지의 거리(바깥이 +) */
export interface LossRoom {
  P: Float64Array;
  T: readonly number[];
  offs: readonly { n: Readonly<V3>; at: number; off: number }[];
}
/** 바깥쪽 면의 한 갈래(열관류율 표의 줄): 삼각형들과 그 층의 바닥 높이. glass면 두께가 있는 온 형상이다 */
export interface LossSkin {
  P: ArrayLike<number>;
  part: 'wall' | 'roof' | 'floor' | 'glass';
  level: number;
}
/** 창과 문: 가운데 자리와 벽에 곧은 방향과 크기. 밖에 닿는 것이면 outer */
export interface LossHole {
  at: Readonly<V3>;
  dir: Readonly<V3>;
  /** 폭과 높이의 방향 */
  sides: readonly [Readonly<V3>, Readonly<V3>];
  w: number;
  h: number;
  outer: boolean;
}
/** 면의 자리(trace일 때): 방에서 밖을 보는 방향과, 위에서 본 벽면의 토막들이나 바닥 · 천장의 둘레 */
export interface LossPlace {
  n: V3;
  runs: [P2, P2][];
  flat: Segs;
  /** 맞은쪽 면까지의 거리 */
  deep: number;
  /** 부재가 하나도 없는 자리면 그 하나하나(118차 — 방과 방 사이의 소리) */
  voids?: LossVoid[];
}
/** 두 방 사이에서 아무것도 막지 않는 자리 하나: 가운데, 두른 네모의 폭과 높이(바닥이면 x와 y), 넓이, 위에서 본 선 */
export interface LossVoid {
  at: V3;
  w: number;
  h: number;
  area: number;
  line: [P2, P2];
  /** 바닥에 난 것이면 폭을 잰 방향 */
  u?: P2;
}
/** 면 하나: 어디를 보는지, 무엇에 닿는지, 넓이 */
export type LossFace = { way: 'wall' | 'up' | 'down'; area: number; place?: LossPlace } & (
  | { to: 'skin'; skin: number; /** trace일 때: 방에서 밖으로 지나는 부재들과 공기층(음수) */ stack?: number[] }
  /** 창과 문. room이 없으면 바깥에 닿은 것, share는 그 창에서 이 방의 몫 */
  | { to: 'hole'; hole: number; room?: number; share: number }
  /** 옆방. stack은 이 방 쪽부터 지나는 부재들과 공기층(음수). 비었으면 트인 것 */
  | { to: 'room'; room: number; stack: number[] }
  /** seam은 직각으로 닿은 벽의 끝처럼 좁은 띠, blank는 방으로 적히지 않은 데 */
  | { to: 'seam' }
  | { to: 'blank' }
);
export interface LossShape {
  /** 바닥의 넓이와 부피(안쪽 치수) */
  floor: number;
  volume: number;
  faces: LossFace[];
  /** 이 방에 닿은 이음(site.seams의 차례)과 그 몫의 길이(114차 — lossseams.ts) */
  seams: { seam: number; long: number }[];
}
export interface LossSite {
  rooms: readonly LossRoom[];
  skins: readonly LossSkin[];
  holes: readonly LossHole[];
  bodies: readonly ThermBody[];
  seams?: readonly SeamIn[];
  trace?: true;
}

/** 벽으로 보는 면의 법선의 z(roomgauge.ts와 같다) */
const STEEP = 0.5;
const REACH = 1.2;
const STOREY = 1.5;
const SKIN = 1.5;
const LEAN = Math.cos((10 * Math.PI) / 180);
const NARROW = 0.65;
/** 면이 서로 파고든 것까지 마주한 것으로 보는 거리 */
const SUNK = 0.1;
const LEAST = 1e-4;
/** 층의 바닥이 방의 천장보다 이만큼은 낮아야 그 층의 지붕이 이 방의 것이다 */
const LOW = 0.5;
/** 공기층으로 보는 틈 */
const CAVITY = 3e-3;

const dot = (a: ArrayLike<number>, b: ArrayLike<number>): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
/** 상자에 걸친 삼각형들만: 긴 외벽의 면을 방마다 통째로 견주면 일이 방의 수의 제곱이 된다 */
function nearby(P: ArrayLike<number>, tris: readonly number[], u: Readonly<P2> | null, box: Box): number[] {
  const at = (o: number, k: 0 | 1): number => (u ? (k ? P[o + 2]! : P[o]! * u[0] + P[o + 1]! * u[1]) : P[o + k]!);
  return tris.filter((_, i) => {
    const [a, b, c] = [0, 1, 2].map((j) => tris[i - (i % 3) + j]!) as [number, number, number];
    return ([0, 1] as const).every((k) => Math.min(at(a, k), at(b, k), at(c, k)) < box[2 + k]! && Math.max(at(a, k), at(b, k), at(c, k)) > box[k]!);
  });
}
const over = (a: Box, b: Box): boolean => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
const least = (l: readonly number[]): number => l.reduce((m, v) => Math.min(m, v), Infinity);
const most = (l: readonly number[]): number => l.reduce((m, v) => Math.max(m, v), -Infinity);

/** 한 평면의 삼각형들. 벽이면 u는 가로(밖에서 보아 오른쪽), 아니면 평면의 좌표를 그대로 쓴다 */
interface Plane {
  n: V3;
  at: number;
  tris: number[];
}
/** 삼각형들을 평면마다 */
function planesOf(P: ArrayLike<number>, T: readonly number[]): Plane[] {
  const out: Plane[] = [];
  for (let i = 0; i + 2 < T.length; i += 3) {
    const [a, b, c] = [T[i]!, T[i + 1]!, T[i + 2]!];
    const [ux, uy, uz, vx, vy, vz] = [P[b]! - P[a]!, P[b + 1]! - P[a + 1]!, P[b + 2]! - P[a + 2]!, P[c]! - P[a]!, P[c + 1]! - P[a + 1]!, P[c + 2]! - P[a + 2]!];
    const n: V3 = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const l = Math.hypot(...n);
    if (l < 1e-9) continue;
    for (const k of [0, 1, 2] as const) n[k] /= l;
    const at = dot(n, [P[a]!, P[a + 1]!, P[a + 2]!]);
    const own = out.find((p) => Math.abs(p.at - at) < 2e-3 && dot(p.n, n) > 0.99999);
    if (own) own.tris.push(a, b, c);
    else out.push({ n, at, tris: [a, b, c] });
  }
  return out;
}

/** 방의 점들을 벽면까지 옮긴다. 평면의 둘레를 변마다 제 거리만큼 밀고, 꼭짓점은 민 두 변이 만나는 데다 */
export function settled({ P, T, offs }: LossRoom): Float64Array {
  if (offs.every((o) => Math.abs(o.off) < 1e-4)) return P;
  const loops = loopsIn(shadowIn(P, T));
  const moved: { from: P2; to: P2 }[] = [];
  const edges: { p: P2; q: P2; n: P2; off: number }[] = [];
  for (const l of loops) {
    const m = l.length / 2;
    const own = Array.from({ length: m }, (_, i) => {
      const [p, q]: [P2, P2] = [[l[i * 2]!, l[i * 2 + 1]!], [l[((i + 1) % m) * 2]!, l[((i + 1) % m) * 2 + 1]!]];
      const long = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      const n: P2 = [(q[1] - p[1]) / long, (p[0] - q[0]) / long];
      const at = n[0] * p[0] + n[1] * p[1];
      return { p, q, n, off: offs.find((o) => o.n[0] * n[0] + o.n[1] * n[1] > 0.9999 && Math.abs(o.at - at) < 5e-3)?.off ?? 0 };
    });
    edges.push(...own);
    own.forEach((b, i) => {
      const a = own[(i + m - 1) % m]!;
      const turn = a.n[0] * b.n[1] - a.n[1] * b.n[0];
      const [x, y] = b.p;
      // 거의 한 줄인 변이면 저마다의 거리의 가운데로
      const d: P2 = Math.abs(turn) < 0.02 ? [((a.off + b.off) / 2) * b.n[0], ((a.off + b.off) / 2) * b.n[1]] : [(a.off * b.n[1] - b.off * a.n[1]) / turn, (b.off * a.n[0] - a.off * b.n[0]) / turn];
      moved.push({ from: [x, y], to: [x + d[0], y + d[1]] });
    });
  }
  const out = Float64Array.from(P);
  for (let i = 0; i + 2 < P.length; i += 3) {
    const [x, y] = [P[i]!, P[i + 1]!];
    const corner = moved.find(({ from }) => Math.abs(from[0] - x) < 5e-4 && Math.abs(from[1] - y) < 5e-4);
    if (corner) {
      [out[i], out[i + 1]] = corner.to;
      continue;
    }
    // 변의 가운데에 놓인 점(기운 천장의 용마루)
    const on = edges.find(({ p, q, n }) => Math.abs((x - p[0]) * n[0] + (y - p[1]) * n[1]) < 5e-4 && (x - p[0]) * (x - q[0]) + (y - p[1]) * (y - q[1]) <= 0);
    if (on) (out[i] = x + on.n[0] * on.off), (out[i + 1] = y + on.n[1] * on.off);
  }
  return out;
}

/** 방의 면 하나와 그 자리에서 이미 가진 것 */
interface Side {
  room: number;
  way: LossFace['way'];
  n: V3;
  at: number;
  /** 벽이면 가로 축 */
  u: P2;
  segs: Segs;
  box: Box;
  taken: Segs;
  /** 비춘 넓이에서 면을 따라 잰 넓이로 */
  by: number;
}
const flatOf = (P: ArrayLike<number>, tris: readonly number[], u: Readonly<P2> | null): Segs => {
  if (!u) return shadowIn(P, tris);
  const Q = new Float64Array(tris.length * 3);
  tris.forEach((o, i) => ((Q[i * 3] = P[o]! * u[0] + P[o + 1]! * u[1]), (Q[i * 3 + 1] = P[o + 2]!)));
  return shadowIn(Q, tris.map((_, i) => i * 3));
};
const right = (n: Readonly<V3>): P2 => ((l): P2 => [(0 - n[1]) / l, n[0] / l])(Math.hypot(n[0], n[1]) || 1);
/** 면의 자리(s, t)에서 d만큼 바깥의 점 */
const spotOn = ({ way, n, at, u }: Pick<Side, 'way' | 'n' | 'at' | 'u'>, s: number, t: number, d: number): V3 => {
  if (way !== 'wall') return [s, t, (at - n[0] * s - n[1] * t) / n[2] + (way === 'up' ? d : 0 - d)];
  const l = Math.hypot(n[0], n[1]);
  const f = (at - n[2] * t) / l + d;
  return [u[0] * s + (n[0] / l) * f, u[1] * s + (n[1] / l) * f, t];
};
const heightAt = ({ n, at }: Pick<Side, 'n' | 'at'>, [x, y]: P2): number => (at - n[0] * x - n[1] * y) / n[2];
/** 넓이와 둘레가 같은 네모의 좁은 쪽: 띠의 폭. 꺾인 띠에서도, 돌린 건물에서도 같다 */
const wideOf = (loops: Loops, area: number): number => ((half) => (half - Math.sqrt(Math.max(0, half * half - 4 * area))) / 2)(loops.reduce((l, p) => l + rim(p), 0) / 2);

/**
 * 한 변이 NARROW인 네모가 도형의 변 어느 하나와 나란히 들어가는지(120차). 띠의 폭을 온 덩어리의 넓이와 둘레로만 보면, 넓은 자리에 벽 끝의 가는 띠가 이어진 덩어리가 띠로 보인다.
 * 띠끼리 엇갈린 자리에는 들어가지 않는다. 네모의 왼쪽 아래 귀가 설 수 있는 데 = 도형에서, 변마다 네모만큼 쓸고 간 데를 뺀 것
 */
function* roomy(loops: Loops): Paced<boolean> {
  const ways: P2[] = [];
  for (const l of loops)
    for (let i = 0, j = l.length - 2; i < l.length; j = i, i += 2) {
      const [x, y] = [l[i]! - l[j]!, l[i + 1]! - l[j + 1]!];
      const long = Math.hypot(x, y);
      // 0 ~ 90°로 접은 방향
      const [c, s] = [Math.abs(x) / long, Math.abs(y) / long];
      const way: P2 = s < 1e-3 || c < 1e-3 ? [1, 0] : x * y > 0 ? [c, s] : [s, c];
      if (long > 0.05 && !ways.some((w) => w[0] * way[0] + w[1] * way[1] > 0.9999)) ways.push(way);
    }
  for (const [c, s] of ways) {
    const own = loops.map((l) => l.map((v, i) => (i % 2 ? v * c - l[i - 1]! * s : v * c + l[i + 1]! * s)));
    const [x0, y0, x1, y1] = boxOf(own.flat());
    if (x1 - x0 < NARROW || y1 - y0 < NARROW) continue;
    const swept = own.flatMap((l) => Array.from({ length: l.length / 2 }, (_, i) => {
      const [a, b] = [i * 2, ((i + 1) * 2) % l.length];
      return segsOf(hullOf([a, b].flatMap((k) => [0, NARROW].flatMap((p) => [0, NARROW].map((q): P2 => [l[k]! - p, l[k + 1]! - q]))), 0).flat());
    })).flat();
    const free = yield* outlineOf([own.flatMap((l) => segsOf(l)), swept], (has) => has(0) && !has(1));
    // 잇지 못했으면 모르는 쪽으로 둔다
    if (!free || Math.abs(areaOf(free)) > LEAST) return true;
  }
  return false;
}

/** 도형이 가로로 덮은 구간들: 한 평면에 놓인 두 날개(ㄷ자 방) 사이는 덮지 않은 데다 */
function spansOf(segs: Segs): P2[] {
  const out: P2[] = [];
  const all = Array.from({ length: segs.length / 4 }, (_, i): P2 => [Math.min(segs[i * 4]!, segs[i * 4 + 2]!), Math.max(segs[i * 4]!, segs[i * 4 + 2]!)]).filter(([a, b]) => b - a > 1e-6);
  for (const [a, b] of all.sort((p, q) => p[0] - q[0])) ((last) => (last && a <= last[1] + 1e-4 ? (last[1] = Math.max(last[1], b)) : out.push([a, b])))(out.at(-1));
  return out;
}

/** 도형에서 가장 긴 변의 방향(0 ~ 90°). 축에 나란하면 null */
function leanOf(segs: Segs): P2 | null {
  let best: P2 = [0, 0];
  for (let i = 0; i + 3 < segs.length; i += 4) ((d: P2) => Math.hypot(...d) > Math.hypot(...best) + 1e-6 && (best = d))([segs[i + 2]! - segs[i]!, segs[i + 3]! - segs[i + 1]!]);
  const l = Math.hypot(...best);
  const [c, s] = [Math.abs(best[0]) / l, Math.abs(best[1]) / l];
  if (!(l > 0) || Math.min(c, s) < 1e-4) return null;
  return best[0] * best[1] > 0 ? [c, s] : [s, c];
}
/** 볼록한 조각을 a·p = c에서 둘로 */
function halves(ring: readonly P2[], k: 0 | 1, c: number): [P2[], P2[]] {
  const cut = (sign: 1 | -1): P2[] => ring.flatMap((p, i): P2[] => {
    const q = ring[(i + 1) % ring.length]!;
    const [a, b] = [(p[k] - c) * sign, (q[k] - c) * sign];
    return [...(a >= 0 ? [p] : []), ...((a > 0 && b < 0) || (a < 0 && b > 0) ? [[p[0] + ((q[0] - p[0]) * a) / (a - b), p[1] + ((q[1] - p[1]) * a) / (a - b)] as P2] : [])];
  });
  return [cut(-1), cut(1)];
}
const sizeOf = (ring: readonly P2[]): number => Math.abs(ring.reduce((s, [x, y], i) => ((q) => s + (x * q[1] - q[0] * y) / 2)(ring[(i + 1) % ring.length]!), 0));
function trianglesIn(loops: Loops): P2[][] {
  const ring = (l: readonly number[]): P2[] => Array.from({ length: l.length / 2 }, (_, i) => [l[i * 2]!, l[i * 2 + 1]!]);
  const [outer, ...voids] = [...loops].sort((a, b) => Math.abs(loopArea(b)) - Math.abs(loopArea(a)));
  if (!outer) return [];
  const pts = [...ring(outer), ...voids.flatMap(ring)];
  const t = triangulateRegion({ outer: ring(outer), holes: voids.map(ring) });
  return Array.from({ length: Math.floor(t.length / 3) }, (_, i) => [pts[t[i * 3]!]!, pts[t[i * 3 + 1]!]!, pts[t[i * 3 + 2]!]!]);
}

export function* gaugeLoss({ rooms, skins, holes, bodies, seams = [], trace }: LossSite): Paced<LossShape[] | null> {
  const rays = new Rays(bodies);
  const out: LossShape[] = [];
  const sides: Side[] = [];
  for (const [i, room] of rooms.entries()) {
    yield;
    const P = settled(room);
    let volume = 0;
    for (let k = 0; k + 2 < room.T.length; k += 3) {
      const [a, b, c] = [room.T[k]!, room.T[k + 1]!, room.T[k + 2]!];
      const [o, p, q] = [a, b, c].map((v): V3 => [P[v]! - P[0]!, P[v + 1]! - P[1]!, P[v + 2]! - P[2]!]) as [V3, V3, V3];
      volume += (o[0] * (p[1] * q[2] - p[2] * q[1]) + o[1] * (p[2] * q[0] - p[0] * q[2]) + o[2] * (p[0] * q[1] - p[1] * q[0])) / 6;
    }
    const own = planesOf(P, room.T);
    const flip = volume < 0 ? -1 : 1;
    let floor = 0;
    for (const { n: m, at, tris } of own) {
      const n = m.map((v) => v * flip) as V3;
      const way = Math.abs(n[2]) < STEEP ? 'wall' : n[2] > 0 ? 'up' : 'down';
      const u = right(n);
      const segs = flatOf(P, tris, way === 'wall' ? u : null);
      if (!segs.length) continue;
      const by = 1 / (way === 'wall' ? Math.hypot(n[0], n[1]) : Math.abs(n[2]));
      if (way === 'down') floor += Math.abs(areaOf(segs));
      sides.push({ room: i, way, n, at: at * flip, u, segs, box: boxOf(segs), taken: [], by });
    }
    out.push({ floor, volume: Math.abs(volume), faces: [], seams: [] });
  }

  seamShares(seams, sides.flatMap((s): SeamSide[] => {
    if (s.way !== 'wall') return [];
    const l = Math.hypot(s.n[0], s.n[1]);
    // 기운 벽면은 가운데 높이의 자리로 본다
    return [{ room: s.room, n: [s.n[0] / l, s.n[1] / l], at: (s.at - (s.n[2] * (s.box[1] + s.box[3])) / 2) / l, z: [s.box[1], s.box[3]], runs: spansOf(s.segs).map(([a, b]) => [a, b].map((v) => ((p): P2 => [p[0], p[1]])(spotOn(s, v, (s.box[1] + s.box[3]) / 2, 0))) as [P2, P2]) }];
  })).forEach((of, seam) => of.forEach((long, room) => out[room]!.seams.push({ seam, long })));

  /** 한 면에서 할 일: 가까운 것부터 */
  const jobs: { d: number; run: () => Paced<boolean> }[] = [];
  const zOf = ({ segs }: Side): P2 => ((b): P2 => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2])(boxOf(segs));
  const plan = (s: Side): Box => (s.way === 'wall' ? boxOf([s.box[0], s.box[2]].flatMap((a) => ((p) => [p[0], p[1]])(spotOn(s, a, s.box[1], 0)))) : s.box);
  const grow = ([x0, y0, x1, y1]: Box, by: number): Box => [x0 - by, y0 - by, x1 + by, y1 + by];
  const plans = sides.map(plan);
  const seats = new Seats(plans);
  /** 면 t의 좌표로 적은 토막들을 면 s의 좌표로(벽끼리 — 평면의 방향이 반대다) */
  const turned = (segs: Segs, t: Side, s: Side): Segs => {
    if (s.way !== 'wall') return segs;
    const go = (a: number, z: number): P2 => ((p): P2 => [p[0] * s.u[0] + p[1] * s.u[1], z])(spotOn(t, a, z, 0));
    const res: Segs = [];
    for (let k = 0; k + 3 < segs.length; k += 4) ((p, q) => res.push(...q, ...p))(go(segs[k]!, segs[k + 1]!), go(segs[k + 2]!, segs[k + 3]!));
    return res;
  };
  const put = (list: Segs, more: Segs): void => {
    for (const v of more) list.push(v);
  };
  /** 창의 네 귀를 그 면의 좌표로 */
  const rectOf = ({ at, sides: [x, z], w, h }: LossHole, s: Side): Segs => {
    const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([p, q]) => ((c) => (s.way === 'wall' ? [c[0]! * s.u[0] + c[1]! * s.u[1], c[2]!] : [c[0]!, c[1]!]))([0, 1, 2].map((k) => at[k]! + (x[k]! * w * p! + z[k]! * h * q!) / 2)));
    const segs = segsOf(ring);
    return areaOf(segs) < 0 ? segsOf([0, 3, 2, 1].flatMap((i) => [ring[i * 2]!, ring[i * 2 + 1]!])) : segs;
  };
  /** 두 면 사이를 지나는 부재가 자리마다 같게 나눠, 켜마다의 넓이를 */
  const layered = function* (s: Side, region: Segs, deep: number): Paced<Map<string, { stack: number[]; area: number; parts: P2[][] }>> {
    const found = new Map<string, { stack: number[]; area: number; parts: P2[][] }>();
    const [x0, y0, x1, y1] = boxOf(region);
    const reach = deep + 2 * SUNK;
    const ends = [x0, x1].flatMap((a) => [y0, y1].flatMap((b) => [0 - SUNK, reach].map((d) => spotOn(s, a, b, d))));
    const [lo, hi] = [[0, 1, 2].map((k) => least(ends.map((p) => p[k]!))), [0, 1, 2].map((k) => most(ends.map((p) => p[k]!)))];
    const cuts: [Set<number>, Set<number>] = [new Set(), new Set()];
    // 돌린 건물의 바닥판은 그 방향으로 나눈다(118차 — 축으로 나누면 비스듬한 구멍의 귀가 뭉개져 넓이가 틀렸다)
    const lean = s.way === 'wall' ? null : leanOf(region);
    const turn = (p: P2, way: 1 | -1): P2 => (lean ? [p[0] * lean[0] + way * p[1] * lean[1], p[1] * lean[0] - way * p[0] * lean[1]] : p);
    const [u0, v0, u1, v1] = lean ? boxOf(Array.from({ length: region.length / 2 }, (_, i) => turn([region[i * 2]!, region[i * 2 + 1]!], 1)).flat()) : [x0, y0, x1, y1];
    for (const b of rays.beside(lo, hi))
      for (let o = 0; o < b.P.length; o += 3) {
        const [a, c] = s.way === 'wall' ? [b.P[o]! * s.u[0] + b.P[o + 1]! * s.u[1], b.P[o + 2]!] : turn([b.P[o]!, b.P[o + 1]!], 1);
        if (a > u0 + 0.01 && a < u1 - 0.01) cuts[0].add(Math.round(a * 1e4) / 1e4);
        if (c > v0 + 0.01 && c < v1 - 0.01) cuts[1].add(Math.round(c * 1e4) / 1e4);
      }
    for (const { loops } of patchesOf(loopsIn(region))) {
      let parts = trianglesIn(loops);
      if (lean) parts = parts.map((r) => r.map((p) => turn(p, 1)));
      for (const k of [0, 1] as const) for (const c of cuts[k]) parts = parts.flatMap((r) => halves(r, k, c).filter((x) => x.length > 2 && sizeOf(x) > 1e-7));
      if (lean) parts = parts.map((r) => r.map((p) => turn(p, -1)));
      const dir = s.way === 'wall' ? ((l): V3 => [s.n[0] / l, s.n[1] / l, 0])(Math.hypot(s.n[0], s.n[1])) : ([0, 0, s.way === 'up' ? 1 : -1] as V3);
      for (const r of parts) {
        yield;
        const w = r.map((_, i) => 1 + 0.137 * ((i * 7) % 5));
        const all = w.reduce((a, b) => a + b, 0);
        const [a, b] = [0, 1].map((k) => r.reduce((m, p, i) => m + (p[k]! * w[i]!) / all, 0)) as P2;
        const stack: number[] = [];
        let end = 0;
        for (const { body, from, to } of rays.through(spotOn(s, a, b, 0 - 1e-3), dir, deep + 2e-3)) {
          if (to <= end + 1e-4 || to - from < 1e-4) continue;
          if (stack.length && from - end > CAVITY) stack.push(end - from);
          stack.push(body);
          end = to;
        }
        const key = stack.map((v) => (v < 0 ? v.toFixed(3) : v)).join();
        const own = found.get(key) ?? { stack, area: 0, parts: [] };
        found.set(key, own);
        own.area += sizeOf(r);
        if (trace) own.parts.push(r);
      }
    }
    return found;
  };

  /** 부재가 하나도 없는 조각들을 이어진 것끼리 */
  const voidsOf = (s: Side, parts: readonly P2[][], deep: number): LossVoid[] => {
    const lean = s.way === 'wall' ? null : (leanOf(s.segs) ?? ([1, 0] as P2));
    const seen = (p: P2): P2 => (lean ? [p[0] * lean[0] + p[1] * lean[1], p[1] * lean[0] - p[0] * lean[1]] : p);
    const back = ([a, b]: P2): P2 => (lean ? [a * lean[0] - b * lean[1], b * lean[0] + a * lean[1]] : [a, b]);
    const boxes = parts.map((r) => boxOf(r.flatMap(seen)));
    const left = new Set(parts.keys());
    const res: LossVoid[] = [];
    for (const first of left) {
      left.delete(first);
      const lump = [first];
      for (let k = 0; k < lump.length; k++) for (const j of left) if (over(grow(boxes[lump[k]!]!, 1e-3), boxes[j]!)) (left.delete(j), lump.push(j));
      const [x0, y0, x1, y1] = lump.reduce<Box>((m, k) => ((b): Box => [Math.min(m[0], b[0]), Math.min(m[1], b[1]), Math.max(m[2], b[2]), Math.max(m[3], b[3])])(boxes[k]!), [Infinity, Infinity, -Infinity, -Infinity]);
      const [a, b] = [x0, x1].map((x, i): P2 => ((p) => [p[0], p[1]])(spotOn(s, ...back([x, lean ? [y0, y1][i]! : (y0 + y1) / 2]), deep / 2))) as [P2, P2];
      res.push({ at: spotOn(s, ...back([(x0 + x1) / 2, (y0 + y1) / 2]), deep / 2), w: x1 - x0, h: y1 - y0, area: lump.reduce((m, k) => m + sizeOf(parts[k]!), 0) * s.by, line: [a, b], ...(lean ? { u: lean } : {}) });
    }
    return res;
  };
  /** 면 s의 조각들의 자리. other면 마주한 면에서 본 것 */
  const placed = (s: Side, parts: readonly P2[][], deep: number, bare: boolean, other?: Side): { place?: LossPlace } => {
    if (!trace) return {};
    const own = other ?? s;
    const more = { deep, ...(bare ? { voids: voidsOf(s, parts, deep) } : {}) };
    if (s.way !== 'wall') return { place: { ...more, n: own.n, runs: [], flat: parts.flatMap((r) => segsOf(sizeOf(r) && r.reduce((v, [x, y], i) => ((q) => v + x * q[1] - q[0] * y)(r[(i + 1) % r.length]!), 0) < 0 ? [...r].reverse().flat() : r.flat())) } };
    const spans = parts.map((r): P2 => [least(r.map((p) => p[0])), most(r.map((p) => p[0]))]).sort((a, b) => a[0] - b[0]).reduce<P2[]>((l, [a, b]) => ((last) => (last && a <= last[1] + 1e-3 ? ((last[1] = Math.max(last[1], b)), l) : [...l, [a, b]]))(l.at(-1)), []);
    const z = (own.box[1] + own.box[3]) / 2;
    const on = (a: number): P2 => {
      const p = spotOn(s, a, (s.box[1] + s.box[3]) / 2, 0);
      return other ? ((q): P2 => [q[0], q[1]])(spotOn(other, p[0] * other.u[0] + p[1] * other.u[1], z, 0)) : [p[0], p[1]];
    };
    return { place: { ...more, n: own.n, runs: spans.map(([a, b]): [P2, P2] => [on(a), on(b)]), flat: [] } };
  };

  /** 자리를 적을 고리들(trace일 때) */
  const ringsOf = (segs: Segs): P2[][] => (trace ? loopsIn(segs).map((l) => Array.from({ length: l.length / 2 }, (_, k): P2 => [l[k * 2]!, l[k * 2 + 1]!])) : []);

  // ───────── 방과 방 ─────────
  const inner = holes.flatMap((h, i) => (h.outer ? [] : [{ h, i }]));
  for (const [i, s] of sides.entries())
    for (const j of seats.at(grow(plans[i]!, s.way === 'wall' ? REACH : 0))) {
      const t = sides[j]!;
      // 벽은 짝마다 한 번, 위아래는 밑의 방의 천장에서 본다
      if (s.way === 'wall' ? t.way !== 'wall' || j <= i : s.way !== 'up' || t.way !== 'down') continue;
      let d: number;
      if (s.way === 'wall') {
        if (s.n[0] * t.n[0] + s.n[1] * t.n[1] > 0 - LEAN * Math.hypot(s.n[0], s.n[1]) * Math.hypot(t.n[0], t.n[1]) || s.box[1] > t.box[3] || s.box[3] < t.box[1]) continue;
        // 기울어 마주한 면이면 겹친 데의 가운데에서
        const theirs = boxOf(turned(t.segs, t, s));
        const [a, b] = [Math.max(s.box[0], theirs[0]), Math.min(s.box[2], theirs[2])];
        if (b - a < 1e-3) continue;
        const [p, l] = [spotOn(s, (a + b) / 2, s.box[1], 0), Math.hypot(t.n[0], t.n[1])];
        d = (t.n[0] * p[0] + t.n[1] * p[1] + t.n[2] * p[2] - t.at) / l;
        if (d < 0 - SUNK || d > REACH) continue;
      } else {
        if (!over(s.box, t.box)) continue;
        const c: P2 = [(Math.max(s.box[0], t.box[0]) + Math.min(s.box[2], t.box[2])) / 2, (Math.max(s.box[1], t.box[1]) + Math.min(s.box[3], t.box[3])) / 2];
        d = heightAt(t, c) - heightAt(s, c);
        if (d < -0.3 || d > STOREY) continue;
      }
      jobs.push({
        d,
        run: function* () {
          const region = yield* outlineOf([s.segs, turned(t.segs, t, s), s.taken, turned(t.taken, t, s)], (has) => has(0) && has(1) && !has(2) && !has(3));
          if (!region) return false;
          if (Math.abs(areaOf(region)) < LEAST) return true;
          put(s.taken, region);
          put(t.taken, turned(region, s, t));
          if (s.room === t.room) return true;
          let wall: Segs = region;
          const own = boxOf(region);
          for (const { h, i: hole } of inner) {
            if (s.way === 'wall' ? Math.abs(h.dir[0] * s.n[0] + h.dir[1] * s.n[1]) < LEAN || ((x) => x < 0 - SUNK - 0.2 || x > d + SUNK + 0.2)((h.at[0] * s.n[0] + h.at[1] * s.n[1] + h.at[2] * s.n[2] - s.at) / Math.hypot(s.n[0], s.n[1])) : Math.abs(h.dir[2]) < STEEP || ((x) => x < 0 - SUNK || x > d + SUNK)(h.at[2] - heightAt(s, [h.at[0], h.at[1]]))) continue;
            const rect = rectOf(h, s);
            if (!over(own, boxOf(rect))) continue;
            const [on, off] = [yield* outlineOf([wall, rect], (has) => has(0) && has(1)), yield* outlineOf([wall, rect], (has) => has(0) && !has(1))];
            if (!on || !off) return false;
            const area = Math.abs(areaOf(on));
            if (area < LEAST) continue;
            const share = area / (h.w * h.h);
            const ring = ringsOf(on);
            out[s.room]!.faces.push({ way: s.way, area, to: 'hole', hole, room: t.room, share, ...placed(s, ring, Math.max(0, d), false) });
            out[t.room]!.faces.push({ way: t.way, area, to: 'hole', hole, room: s.room, share, ...placed(s, ring, Math.max(0, d), false, t) });
            wall = off;
          }
          if (Math.abs(areaOf(wall)) < LEAST) return true;
          for (const { stack, area, parts } of (yield* layered(s, wall, Math.max(0, d))).values()) {
            out[s.room]!.faces.push({ way: s.way, area, to: 'room', room: t.room, stack, ...placed(s, parts, Math.max(0, d), !stack.length) });
            out[t.room]!.faces.push({ way: t.way, area, to: 'room', room: s.room, stack: [...stack].reverse(), ...placed(s, parts, Math.max(0, d), !stack.length, t) });
          }
          return true;
        },
      });
    }

  // ───────── 바깥 ─────────
  const claim = (s: Side, d: number, shape: Segs, tell: (area: number) => LossFace, deep = 0): void => void jobs.push({
    d,
    run: function* () {
      const region = yield* outlineOf([s.segs, shape, s.taken], (has) => has(0) && has(1) && !has(2));
      if (!region) return false;
      const area = Math.abs(areaOf(region)) * s.by;
      if (area < LEAST) return true;
      put(s.taken, region);
      if (trace && deep > 0) for (const x of (yield* layered(s, region, deep)).values()) out[s.room]!.faces.push({ ...(tell(x.area * s.by) as LossFace & { to: 'skin' }), stack: x.stack, ...placed(s, x.parts, deep, false) });
      else out[s.room]!.faces.push({ ...tell(area), ...placed(s, ringsOf(region), 0, false) });
      return true;
    },
  });
  for (const [skin, { P, part, level }] of skins.entries()) {
    yield;
    const T = Array.from({ length: Math.floor(P.length / 9) * 3 }, (_, i) => i * 3);
    if (part === 'roof' || part === 'floor') {
      const box = boxOf(T.flatMap((o) => [P[o]!, P[o + 1]!]));
      for (const i of seats.at(box)) {
        const s = sides[i]!;
        if (s.way !== (part === 'roof' ? 'up' : 'down') || !over(s.box, box)) continue;
        const own = nearby(P, T, null, s.box);
        if (!own.length) continue;
        const zs = own.map((o) => P[o + 2]!);
        const [low, high] = [least(zs), most(zs)];
        const z = heightAt(s, zOf(s));
        // 지붕은 그 방의 꼭대기를 담은 층의 것만: 위층에 방이 적히지 않았으면 위층의 지붕을 이 방의 것으로 보지 않는다
        if (part === 'roof' ? high < z - 0.3 || level > z - LOW : low > z + SUNK || high < z - SKIN) continue;
        claim(s, part === 'roof' ? Math.max(0, low - z) : z - high, shadowIn(P, own), (area) => ({ way: s.way, area, to: 'skin', skin }), Math.max(1e-3, part === 'roof' ? high - z : z - low));
      }
      continue;
    }
    // 유리벽은 온 형상이 밖에 닿은 면 하나다. 벽면은 평면마다
    const planes: Plane[] = part === 'glass' ? [{ n: [0, 0, 0], at: 0, tris: T }] : planesOf(P, T);
    for (const { n, tris } of planes) {
      const box = boxOf(tris.flatMap((o) => [P[o]!, P[o + 1]!]));
      for (const i of seats.at(grow(box, SKIN))) {
        const s = sides[i]!;
        if (s.way !== 'wall') continue;
        const l = Math.hypot(s.n[0], s.n[1]);
        if (part !== 'glass' && n[0] * s.n[0] + n[1] * s.n[1] < LEAN * l * Math.hypot(n[0], n[1])) continue;
        const own = nearby(P, tris, s.u, s.box);
        if (!own.length) continue;
        const far = own.map((o) => (P[o]! * s.n[0] + P[o + 1]! * s.n[1] + P[o + 2]! * s.n[2] - s.at) / l);
        const d = part === 'glass' ? least(far) : (least(far) + most(far)) / 2;
        if (part === 'glass' ? d < 0 - SUNK || most(far) > SKIN : d < 0 - SUNK || d > SKIN) continue;
        const shape = flatOf(P, own, s.u);
        if (shape.length) claim(s, d, shape, (area) => ({ way: s.way, area, to: 'skin', skin }), part === 'glass' ? 0 : Math.max(1e-3, most(far)));
      }
    }
  }
  for (const [hole, h] of holes.entries()) {
    if (!h.outer) continue;
    const reach = SKIN + Math.max(h.w, h.h);
    for (const i of seats.at([h.at[0] - reach, h.at[1] - reach, h.at[0] + reach, h.at[1] + reach])) {
      const s = sides[i]!;
      if (s.way === 'wall' ? Math.abs(h.dir[0] * s.n[0] + h.dir[1] * s.n[1]) < LEAN * Math.hypot(s.n[0], s.n[1]) : s.way !== 'up' || Math.abs(h.dir[2]) < STEEP) continue;
      const d = s.way === 'wall' ? (dot(h.at, s.n) - s.at) / Math.hypot(s.n[0], s.n[1]) : h.at[2] - heightAt(s, [h.at[0], h.at[1]]);
      if (d < 0 - SUNK - 0.2 || d > (s.way === 'wall' ? SKIN : 3)) continue;
      const rect = rectOf(h, s);
      const whole = Math.abs(areaOf(rect));
      // 창의 넓이는 그 면을 따라 잰 것이 아니라 창의 크기에서 이 방의 몫이다
      if (whole > LEAST && over(s.box, boxOf(rect))) claim(s, Math.max(0, d) - 1e-3, rect, (area) => ((share) => ({ way: s.way, area: share * h.w * h.h, to: 'hole', hole, share }))(area / s.by / whole));
    }
  }
  jobs.sort((a, b) => a.d - b.d);
  for (const { run } of jobs) {
    yield;
    if (!(yield* run())) return null;
  }

  // ───────── 남은 자리 ─────────
  for (const s of sides) {
    yield;
    const rest = yield* outlineOf([s.segs, s.taken], (has) => has(0) && !has(1));
    if (!rest) return null;
    let [seam, blank] = [0, 0];
    for (const { loops, area } of patchesOf(loopsIn(rest))) {
      if (area < LEAST) continue;
      if (wideOf(loops, area) < NARROW && !(area > NARROW * NARROW && (yield* roomy(loops)))) seam += area * s.by;
      else blank += area * s.by;
    }
    if (seam > 0) out[s.room]!.faces.push({ way: s.way, area: seam, to: 'seam' });
    if (blank > 0) out[s.room]!.faces.push({ way: s.way, area: blank, to: 'blank' });
  }
  return out;
}
const rim = (p: readonly number[]): number => {
  let l = 0;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) l += Math.hypot(p[i]! - p[j]!, p[i + 1]! - p[j + 1]!);
  return l;
};
