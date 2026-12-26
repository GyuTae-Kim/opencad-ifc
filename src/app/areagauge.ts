/**
 * 층 하나의 넓이를 세 기준으로 잰다(91차, 순수 — DOM 없음): 바깥벽의 바깥 면 · 중심선 · 안쪽 면. 층마다 무엇을 모으는지는 areajobs.ts, 표와 그림은 areasheet.ts, 도형을 더하고 빼는 셈은 planarea.ts.
 *
 * - 외곽선: 절단 높이(바닥 + 1.2 m)에서 자른 벽 · 기둥 · 유리벽 · 문 · 창과 개구부의 틈을 2.5 cm씩 부풀려 이은 것의 둘레다. 그래서 5 cm까지 벌어진 벽끼리도 이어진다. 속에 빈칸이 1 m²도 없는 것(홀로 선 벽)은 건물이 아니다.
 *   부풀린 것은 어느 벽이 어떤 차례로 이어지는지에만 쓴다. 재는 선은 그 앞에 있는 벽면의 직선이고, 귀는 이웃한 두 직선이 만나는 점이다: 두 벽이 귀에서 서로 못 미쳐 비어 있어도 귀까지 잰다
 * - 두께: 바깥 면에서 안쪽으로 곧게 들어가 벽을 다 지난 데까지다. 켜를 나눠 적은 벽은 맞닿거나 15 cm 안에서 떨어진 켜까지 한 벽이다. 자리마다 재므로 한 직선에 두께가 다른 벽이 이어지면 거기서 중심선과 안쪽 면이 꺾인다.
 *   안벽이 바깥벽에 닿은 데와 벽의 끝(들어간 깊이가 폭의 두 배를 넘는 데)은 두께로 보지 않는다
 * - 결정(2026-12-26): 기둥이 벽면 밖이나 안으로 나온 만큼은 더하거나 빼지 않는다. 재는 선이 벽면의 직선이라 셋의 기준이 같다. 벽이 건물을 지나 밖으로 뻗은 데(날개벽 — 두 면이 다 바깥)도 넣지 않는다
 * - 문이나 창만 있는 변(양옆 벽의 끝 사이가 다 문)은 두 벽 끝을 이은 선이 바깥 면이고, 그 문이나 창의 안쪽까지가 두께다. 유리벽은 창틀과 유리를 다 담은 띠를 벽으로 본다
 * - 짐작하지 않는다: 바깥벽이 이어지지 않거나, 이웃한 두 벽면의 직선이 1.5 m 넘게 떨어진 데서 만나거나, 만든 선이 저를 지나면 그 까닭을 준다(why).
 *   거의 한 직선인 두 벽면(1° 안팎)은 개구부가 1.5 m보다 넓어도 멀지 않다(92차): 한 직선인 것과 같은 벽이다
 * - 굽은 벽은 화면에 그리는 다각형이라 원호로 잰 것과 조금 다르다. 그런 층인지 말한다(bent)
 * - 일의 양: 벽의 변마다 그 곁의 변의 수, 외곽선의 토막마다 그 앞 1.6 m 안의 변의 수의 제곱
 */
import type { ExpressId } from '../contracts';
import { inLoop, loopArea } from './beyond';
import type { Paced } from './plancut';
import { areaOf, Cover, lengthOf, loopsIn, outlineOf, segsOf, type Loops, type Segs } from './planarea';
import { boxOf, Near, Seats } from './shelf';
import { edgesOf, gapsOf, solidAt, type Edge } from './walldims';

type P2 = [number, number];
/** 한 요소의 잘린 면들: 면마다 [바깥 고리, 구멍…](장면 m) */
export interface Body {
  id: ExpressId;
  layer: string;
  regions: number[][][];
  /** 닫히지 않은 선들 */
  lines?: number[][];
}
/** 재지 못한 까닭: 건물을 두르는 벽이 없음(벽이 하나도 없음 · 이어지지 않음), 이웃한 벽면이 만나지 않음, 만든 선이 저를 지남 */
export type AreaWhy = 'none' | 'open' | 'corner' | 'odd';
/** 떨어진 데 하나: 고리들과 넓이 */
export interface Patch {
  loops: Loops;
  area: number;
}
export interface FloorOutline {
  why?: AreaWhy;
  /** 바깥 면 · 중심선 · 안쪽 면의 고리들(건물은 반시계, 안마당은 시계 방향) */
  lines: readonly [Loops, Loops, Loops];
  /** 이은 건물의 수와 안마당의 수, 문이나 창만 있는 변의 수, 홀로 서서 건물에 들지 않은 벽의 수, 굽은 벽이 있는지 */
  houses: number;
  yards: number;
  glassy: number;
  loose: number;
  bent: boolean;
}
/** 재는 선 셋의 자리: 바깥 면에서 두께의 몇 할 들어갔는지 */
const AT = [0, 0.5, 1] as const;
export const NONE: FloorOutline['lines'] = [[], [], []];

/** 부풀리는 거리, 두께를 찾는 깊이, 떨어진 켜를 한 벽으로 보는 거리, 이웃한 벽면이 만나는 데까지의 가장 먼 거리(m) */
const SWELL = 0.025;
const DEEP = 1.6;
const CAVITY = 0.15;
const FAR = 1.5;
/** 한 직선으로 보는 차이(m), 나란하다고 보는 각의 sin */
const SAME = 5e-4;
const LEVEL = 0.02;
/** 건물로 보는 속의 빈칸(m²) */
const ROOM = 1;

const WALL = /^IfcWall/;
const COLUMN = /^IfcColumn/;
const GLASS = /^Ifc(CurtainWall|Plate|Member)/;

const dot = (a: Readonly<P2>, b: Readonly<P2>): number => a[0] * b[0] + a[1] * b[1];
const cross = (a: Readonly<P2>, b: Readonly<P2>): number => a[0] * b[1] - a[1] * b[0];
const sub = (a: Readonly<P2>, b: Readonly<P2>): P2 => [a[0] - b[0], a[1] - b[1]];
const along = (a: Readonly<P2>, d: Readonly<P2>, t: number): P2 => [a[0] + d[0] * t, a[1] + d[1] * t];
const unit = (d: Readonly<P2>): P2 => ((l) => [d[0] / l, d[1] / l] as P2)(Math.hypot(d[0], d[1]) || 1);

/** 잘린 면을 속이 왼쪽인 토막들로 */
export function regionSegs(region: readonly (readonly number[])[], out: Segs = []): Segs {
  region.forEach((p, i) => segsOf(loopArea(p) > 0 === !i ? p : p.reduceRight<number[]>((l, _, k) => (k % 2 ? l : (l.push(p[k]!, p[k + 1]!), l)), []), out));
  return out;
}
/** 토막 [p, q]를 사방으로 by만큼 넓힌 네모 */
function swollen([px, py]: Readonly<P2>, [qx, qy]: Readonly<P2>, by: number, out: Segs): void {
  const l = Math.hypot(qx - px, qy - py);
  if (!l) return;
  const [ux, uy] = [((qx - px) / l) * by, ((qy - py) / l) * by];
  segsOf([px - ux + uy, py - uy - ux, qx + ux + uy, qy + uy - ux, qx + ux - uy, qy + uy + ux, px - ux - uy, py - uy + ux], out);
}

/** 점들을 u의 방향으로 잰 네모 [u를 따라 가장 앞, 끝, 옆으로 가장 안, 밖] */
const spanOf = (points: readonly P2[], u: P2): [number, number, number, number] => points.reduce<[number, number, number, number]>((b, p) => ((s, t) => [Math.min(b[0], s), Math.max(b[1], s), Math.min(b[2], t), Math.max(b[3], t)])(dot(p, u), cross(u, p)), [Infinity, -Infinity, Infinity, -Infinity]);
const pairs = (p: readonly number[]): P2[] => Array.from({ length: p.length / 2 }, (_, i) => [p[i * 2]!, p[i * 2 + 1]!]);
/** 유리벽을 띠로: 한 직선에 놓인 유리와, 거기 닿은 틀을 다 담는 네모들. 일의 양은 유리의 수 × 띠의 수 */
export function stripsOf(glass: readonly Body[]): Body[] {
  interface Strip {
    u: P2;
    box: [number, number, number, number];
    id: ExpressId;
    layer: string;
  }
  const strips: Strip[] = [];
  const posts: P2[][] = [];
  const list = glass.flatMap(({ id, layer, regions }) => regions.map((r) => {
    const points = pairs(r[0]!);
    const u = unit(points.reduce<P2>((m, p, i) => ((d) => (Math.hypot(...d) > Math.hypot(...m) ? d : m))(sub(points[(i + 1) % points.length]!, p)), [0, 0]));
    const flat: P2 = u[0] < -1e-9 || (Math.abs(u[0]) <= 1e-9 && u[1] < 0) ? [0 - u[0], 0 - u[1]] : u;
    const box = spanOf(points, flat);
    return { id, layer, points, u: flat, box, long: box[1] - box[0] };
  })).sort((a, b) => b.long - a.long);
  for (const { id, layer, points, u, box, long } of list) {
    if (long < 2 * (box[3] - box[2]) || long < 0.2) posts.push(points);
    else if (box[3] - box[2] <= 0.6) strips.push({ u, box, id, layer });
  }
  const meets = (a: Strip['box'], b: Strip['box'], gap: number, off: number): boolean => a[0] <= b[1] + gap && b[0] <= a[1] + gap && a[2] <= b[3] + off && b[2] <= a[3] + off;
  const grow = (a: Strip['box'], b: Strip['box']): Strip['box'] => [Math.min(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.max(a[3], b[3])];
  // 이어진 유리끼리 하나로. 틀은 닿은 띠마다 담는다
  for (let again = true; again; ) {
    again = false;
    for (let i = 0; i < strips.length; i++)
      for (let j = strips.length - 1; j > i; j--)
        if (Math.abs(cross(strips[i]!.u, strips[j]!.u)) < 5e-3 && meets(strips[i]!.box, spanOf(corners(strips[j]!), strips[i]!.u), 0.35, 0.05)) {
          strips[i]!.box = grow(strips[i]!.box, spanOf(corners(strips[j]!), strips[i]!.u));
          strips.splice(j, 1);
          again = true;
        }
  }
  for (const s of strips) {
    const { box } = s;
    for (const p of posts) if (((b) => meets(box, b, 0.05, 0.05) && b[3] - b[2] < 0.6)(spanOf(p, s.u))) s.box = grow(s.box, spanOf(p, s.u));
  }
  return strips.map((s) => ({ id: s.id, layer: s.layer, regions: [[corners(s).flat()]] }));
}
const corners = ({ u, box: [a, b, c, d] }: { u: P2; box: readonly [number, number, number, number] }): P2[] => [[a, c], [b, c], [b, d], [a, d]].map(([s, t]) => [u[0] * s! - u[1] * t!, u[1] * s! + u[0] * t!]);

/** 바깥에 드러난 벽면 한 토막: 바깥 면의 두 점과 안쪽 면의 두 점. weak는 안쪽 면이 비스듬하거나 방에 드러나지 않은 것(건물의 귀, 안벽이 닿은 데, 켜 사이의 틈)이라, 곁에 바로 본 것이 있으면 그것을 따른다 */
interface Piece {
  a: [P2, P2];
  b: [P2, P2];
  /** 바깥 면이 정말 시작하고 끝나는 데: 뺀 약한 것까지(105차 — 창과 귀 사이의 좁은 벽이 빠지면 귀가 창 너머로 멀어 보였다) */
  from: P2;
  till: P2;
  weak: boolean;
  bent: boolean;
  /** 앞의 벽면과의 사이에 있던 것들 */
  before: Blank[];
}
/** 벽면이 없던 토막: 두 끝, 벽의 끝(cap)인지, 거기 있는 문이나 창이 외곽선에서 얼마나 깊은 데까지인지 */
interface Blank {
  p: P2;
  q: P2;
  cap: boolean;
  deep?: number;
}

/** 벽과 유리벽의 변에서 곧게 들어가 재는 것 */
class Probe {
  private readonly near: Near;
  constructor(private readonly edges: readonly Edge[]) {
    this.near = new Near(edges.flatMap((e) => [...e.p, ...e.q]));
  }
  /** 점 o에서 m 쪽으로 [from, to] 사이에 만나는 변들: 거리와 들어가는지 */
  cast(o: P2, m: P2, from: number, to: number): { t: number; e: Edge; into: boolean }[] {
    const [p, q] = [along(o, m, from), along(o, m, to)];
    const out: { t: number; e: Edge; into: boolean }[] = [];
    for (const i of this.near.at(boxOf([...p, ...q]))) {
      const e = this.edges[i / 4]!;
      const [s, t] = [cross(m, sub(e.p, o)), cross(m, sub(e.q, o))];
      if (s > 0 === t > 0) continue;
      const at = dot(along(e.p, sub(e.q, e.p), s / (s - t)), m) - dot(o, m);
      if (at >= from && at <= to) out.push({ t: at, e, into: dot(e.n, m) < 0 });
    }
    return out.sort((a, b) => a.t - b.t);
  }
  /** 점 o에서 u를 따라 양쪽으로 면 part가 이어진 폭(양쪽 모두 most까지만 본다) */
  wide(o: P2, u: P2, part: number, most: number): number {
    let [lo, hi] = [-most, most];
    for (const { t, e } of this.cast(o, u, -most, most)) if (e.part === part) t < 0 ? (lo = Math.max(lo, t)) : (hi = Math.min(hi, t));
    return hi - lo;
  }
  /** 상자에 닿는 변들의 귀 */
  ends(b: [number, number, number, number]): P2[] {
    return this.near.at(b).flatMap((i) => [this.edges[i / 4]!.p, this.edges[i / 4]!.q]);
  }
}

/** 외곽선 하나(부풀린 것 — 속이 왼쪽)를 따라 드러난 벽면들. inside는 건물의 속인지, hall은 방의 속인지, gap은 개구부의 속인지 */
function piecesOn(loop: readonly number[], walls: Probe, fills: Probe, inside: (p: P2) => boolean, hall: (p: P2) => boolean, gap: (p: P2) => boolean): Piece[] {
  const out: Piece[] = [];
  let before: Blank[] = [];
  const points = pairs(loop);
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length]!;
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const u = unit(sub(b, a));
    /** 안쪽 */
    const m: P2 = [0 - u[1], u[0]];
    const stops = [0, long];
    for (const p of walls.ends(boxOf([...a, ...b, ...along(a, m, DEEP), ...along(b, m, DEEP)]))) ((s) => s > 0 && s < long && stops.push(s))(dot(sub(p, a), u));
    stops.sort((x, y) => x - y);
    for (let k = 1; k < stops.length; k++) {
      const [s0, s1] = [stops[k - 1]!, stops[k]!];
      if (s1 - s0 < 2e-3) continue;
      const o = along(a, u, (s0 + s1) / 2);
      const hits = walls.cast(o, m, 0, DEEP);
      const blank = (cap: boolean): void => {
        const way = cap ? undefined : fills.cast(o, m, 0, 0.7).filter((h) => !h.into).at(-1)?.t;
        before.push({ p: along(along(a, u, s0), m, SWELL), q: along(along(a, u, s1), m, SWELL), cap, ...(way === undefined ? {} : { deep: way - SWELL }) });
      };
      // 바로 앞의 벽면들(겹쳐 적은 벽이면 여럿)에서 그 벽을 나오는 데까지
      const first = hits.filter((h) => h.into && Math.abs(h.t - SWELL) < 1.5e-3);
      let best: { from: Edge; to: Edge; t: number; part: number } | null = null;
      for (const h of first) {
        const to = hits.find((x) => !x.into && x.e.part === h.e.part && x.t > h.t);
        // 나온 데가 개구부면 벽의 끝에서 문설주까지다
        if (to && !gap(along(o, m, to.t + 1e-3)) && walls.wide(along(o, m, (h.t + to.t) / 2), u, h.e.part, to.t - h.t) >= (to.t - h.t) / 2 && (!best || to.t > best.t)) best = { from: h.e, to: to.e, t: to.t, part: h.e.part };
      }
      if (!best) {
        blank(first.length > 0);
        continue;
      }
      // 맞닿거나 조금 떨어진 켜
      for (let more = true; more; ) {
        more = false;
        for (const h of hits) {
          if (!h.into || h.t > best.t + CAVITY) continue;
          const to = hits.find((x) => !x.into && x.e.part === h.e.part && x.t > h.t);
          if (!to || to.t < best.t + SAME || walls.wide(along(o, m, (h.t + to.t) / 2), u, h.e.part, to.t - h.t) < to.t - h.t) continue;
          best = { ...best, to: to.e, t: to.t };
          more = true;
        }
      }
      if (!inside(along(o, m, best.t + SWELL + 2e-3))) {
        // 두 면이 다 바깥이다
        blank(false);
        continue;
      }
      /** 변 e의 직선에서 s의 자리 */
      const on = (e: Edge, s: number): P2 => {
        const p = along(a, u, s);
        const d = sub(e.q, e.p);
        return along(p, m, cross(sub(e.p, p), d) / cross(m, d));
      };
      const { from, to, t } = best;
      const sunk = !hall(along(o, m, t + SWELL + 2e-3));
      const a_: [P2, P2] = [on(from, s0), on(from, s1)];
      out.push({ a: a_, b: [on(to, s0), on(to, s1)], from: a_[0], till: a_[1], weak: sunk || Math.abs(cross(from.n, to.n)) > LEVEL, bent: from.bent || to.bent, before });
      before = [];
    }
  });
  if (out.length) out[0]!.before = [...before, ...out[0]!.before];
  return out;
}

const offLine = ([p, q]: readonly [P2, P2], x: P2): number => cross(unit(sub(q, p)), sub(x, p));
/** 한 직선에 이어진 것끼리 하나로 */
function joined(list: readonly Piece[]): Piece[] {
  const size = ({ a: [p, q] }: Piece): number => Math.hypot(q[0] - p[0], q[1] - p[1]);
  const flush = (x: Piece, y: Piece): boolean => ([[x.a, y.a], [x.b, y.b]] as const).every(([p, q]) => dot(sub(p[1], p[0]), sub(q[1], q[0])) > 0 && (size(x) > size(y) ? q.every((v) => Math.abs(offLine(p, v)) < SAME) : p.every((v) => Math.abs(offLine(q, v)) < SAME)));
  const outer = (x: Piece, y: Piece): boolean => dot(sub(x.a[1], x.a[0]), sub(y.a[1], y.a[0])) > 0 && (size(x) > size(y) ? y.a.every((v) => Math.abs(offLine(x.a, v)) < SAME) : x.a.every((v) => Math.abs(offLine(y.a, v)) < SAME));
  const add = (x: Piece, y: Piece): Piece => ({ ...x, a: [x.a[0], y.a[1]], b: [x.b[0], y.b[1]], till: y.till, weak: x.weak && y.weak });
  const merged = (all: readonly Piece[]): Piece[] => {
    const out: Piece[] = [];
    for (const x of all) {
      const last = out.at(-1);
      if (last && flush(last, x)) out[out.length - 1] = add(last, x);
      else out.push(x);
    }
    while (out.length > 1 && flush(out.at(-1)!, out[0]!)) {
      const last = out.pop()!;
      out[0] = { ...add(last, out[0]!), before: last.before };
    }
    return out;
  };
  const all = merged(list);
  const plain: Piece[] = [];
  let left: Blank[] = [];
  // 같은 벽면에 바로 본 것이 있으면 약한 것은 뺀다
  const firm = (i: number, step: 1 | -1): Piece | null => {
    for (let k = 1; k < all.length; k++) {
      const y = all.at((i + step * k) % all.length)!;
      if (!outer(all[i]!, y)) return null;
      if (!y.weak) return y;
    }
    return null;
  };
  const gone = new Set<number>();
  for (const step of [-1, 1] as const)
    for (let n = 0; n < all.length; n++) {
      const i = step < 0 ? n : all.length - 1 - n;
      const y = all[i]!.weak ? firm(i, step) : null;
      if (!y) continue;
      gone.add(i);
      if (step < 0) y.till = all[i]!.till;
      else y.from = all[i]!.from;
    }
  all.forEach((x, i) => {
    if (gone.has(i)) return void left.push(...x.before);
    plain.push({ ...x, before: [...left, ...x.before] });
    left = [];
  });
  if (plain.length) plain[0]!.before = [...left, ...plain[0]!.before];
  return merged(plain);
}

/** 부풀린 폭보다 짧은 약한 토막을 뺀 것(108차). 비스듬한 귀에서 연귀로 깎은 벽의 끝이 몇 mm 드러나면 그 면도 벽면으로 보여, 이웃한 두 벽면이 그것과는 만나지 않았다. 그대로는 이을 수 없을 때만 쓴다 */
function shed(list: readonly Piece[]): Piece[] {
  const small = ({ weak, a: [p, q] }: Piece): boolean => weak && Math.hypot(q[0] - p[0], q[1] - p[1]) < SWELL;
  const out: Piece[] = [];
  let left: Blank[] = [];
  for (const x of list) {
    if (small(x)) left.push(...x.before);
    else (out.push(left.length ? { ...x, before: [...left, ...x.before] } : x), (left = []));
  }
  if (left.length && out.length) out[0] = { ...out[0]!, before: [...left, ...out[0]!.before] };
  return out;
}

/** 이웃한 두 벽면 사이에 문이나 창만 있는 변: 벽의 끝들을 이은 직선 */
function doorSide(x: Piece, y: Piece): Piece | null {
  const [u, v] = [x, y].map(({ a }) => unit(sub(a[1], a[0]))) as [P2, P2];
  const long = (b: Blank): number => Math.hypot(b.q[0] - b.p[0], b.q[1] - b.p[1]);
  const side = y.before.filter((b) => ((d) => Math.abs(cross(d, u)) > 0.3 && Math.abs(cross(d, v)) > 0.3)(unit(sub(b.q, b.p))));
  // 비스듬한 귀를 문이 다 차지했으면 두 벽면이 가까이서 만나도 그 사이에 변이 있다
  if (!apart(x, y) && !side.some((b) => b.deep !== undefined && long(b) >= 0.3)) return null;
  const [cap] = [true, false].flatMap((want) => side.filter((b) => b.cap === want && (want || b.deep !== undefined)).sort((a, b) => long(b) - long(a)).slice(0, 1));
  if (!cap) return null;
  const w = unit(sub(cap.q, cap.p));
  const m: P2 = [0 - w[1], w[0]];
  const near = side.filter((b) => dot(unit(sub(b.q, b.p)), w) > 0.99);
  const deep = near.reduce((n, b) => (b.deep === undefined ? n : Math.max(n, b.deep + dot(sub(b.p, cap.p), m))), 0) || Math.hypot(x.b[1][0] - x.a[1][0], x.b[1][1] - x.a[1][1]);
  return { a: [cap.p, cap.q], b: [along(cap.p, m, deep), along(cap.q, m, deep)], from: cap.p, till: cap.q, weak: false, bent: false, before: y.before };
}

/** 벽면들을 이어 재는 선 셋을. 이을 수 없으면 null */
function ringsOf(list: readonly Piece[]): [number[], number[], number[]] | null {
  const lines = AT.map((f) => {
    const out: number[] = [];
    const at = ({ a, b }: Piece): [P2, P2] => [0, 1].map((i) => along(a[i]!, sub(b[i]!, a[i]!), f)) as [P2, P2];
    for (const [i, y] of list.entries()) {
      const x = list.at(i - 1)!;
      const [p, q] = [at(x), at(y)];
      const [u, v] = [unit(sub(p[1], p[0])), unit(sub(q[1], q[0]))];
      const X = meetOf(p[1], u, q[0], v);
      if (X) {
        if (!level(u, v) && tooFar(X, f ? p[1] : x.till, f ? q[0] : y.from, y) && tooFar(X, x.till, y.from, y)) return null;
        out.push(...X);
        continue;
      }
      if (dot(u, v) < 0) return null;
      const step = offLine(p, q[0]);
      if (Math.abs(step) < SAME) continue;
      // 어긋난 두 벽면: 그 사이에 드러난 벽의 끝에서 꺾인다. 부풀린 폭보다 덜 어긋났으면 더 나온 벽이 끝나는 데이고, 문이나 창이 그 사이를 가리면 가운데다
      const jog = y.before.filter((b) => Math.abs(dot(unit(sub(b.q, b.p)), u)) < 0.3).reduce<Blank | null>((m, b) => (!m || Math.hypot(...sub(b.q, b.p)) > Math.hypot(...sub(m.q, m.p)) ? b : m), null);
      const [from_, to] = [dot(sub(p[1], p[0]), u), dot(sub(q[0], p[0]), u)];
      const s = jog ? (dot(sub(jog.p, p[0]), u) + dot(sub(jog.q, p[0]), u)) / 2 : Math.abs(to - from_) > 2 * SWELL + 1e-3 ? (from_ + to) / 2 : offLine(x.a, y.a[0]) < 0 ? to : from_;
      const from = along(p[0], u, s);
      out.push(...from, ...along(from, [0 - u[1], u[0]], step));
    }
    return out;
  });
  return lines.every((l) => l && l.length >= 6) ? (lines as [number[], number[], number[]]) : null;
}

/** 덩어리의 바깥 고리와 그 속의 구멍들 */
export function patchesOf(loops: Loops): Patch[] {
  const outer = loops.filter((l) => loopArea(l) > 0).map((l): Patch => ({ loops: [l], area: loopArea(l) })).sort((a, b) => a.area - b.area);
  const holes = loops.filter((l) => loopArea(l) < 0);
  const seats = holes.length ? new Seats(outer.map((o) => boxOf(o.loops[0]!))) : null;
  for (const hole of holes) {
    // 가장 작은 바깥 고리에
    const [x, y] = [(hole[0]! + hole[2]!) / 2, (hole[1]! + hole[3]!) / 2];
    const own = seats!.at([x, y, x, y]).map((i) => outer[i]!).find((o) => inLoop(o.loops[0]!, x, y));
    if (own) (own.loops.push(hole), (own.area += loopArea(hole)));
  }
  return outer;
}

type Roofed = (room: Segs, area: number) => Paced<boolean>;
/** 덩어리의 구멍 하나와, 그 속에 바로 선 덩어리들 */
interface Hall {
  loop: number[];
  kids: Mass[];
  open: boolean;
  room: boolean;
}
interface Mass {
  outer: number[];
  halls: Hall[];
}
/** 구멍의 넓이에서 그 속에 선 덩어리들을 뺀 것 */
const sized = (h: Hall): number => 0 - loopArea(h.loop) - h.kids.reduce((s, k) => s + loopArea(k.outer), 0);
/** 덩어리와 구멍을 품은 차례로. top은 어느 구멍에도 들지 않은 덩어리들 */
function nested(all: readonly Patch[]): { top: Mass[]; halls: Hall[] } {
  const masses = all.map(({ loops: [outer, ...holes] }): Mass => ({ outer: outer!, halls: holes.map((loop) => ({ loop, kids: [], open: false, room: false })) }));
  const halls = masses.flatMap((m) => m.halls).sort((a, b) => loopArea(b.loop) - loopArea(a.loop));
  const seats = new Seats(halls.map((h) => boxOf(h.loop)));
  const top = masses.filter((m) => {
    // 넓이가 음수라 뒤집어 작은 것부터
    const [x, y] = [m.outer[0]!, m.outer[1]!];
    const mine = new Set(m.halls);
    const own = seats.at([x, y, x, y]).map((i) => halls[i]!).find((h) => !mine.has(h) && -loopArea(h.loop) > loopArea(m.outer) && inLoop(h.loop, x, y));
    own?.kids.push(m);
    return !own;
  });
  return { top, halls };
}
/** 이은 덩어리들에서 건물마다의 바깥 고리와 안마당들. 방 속에 따로 선 덩어리(안마당을 두른 벽, 가운데의 계단실)는 그 건물의 것이고, 안마당 속에 선 것은 다른 건물이다 */
function* housesOf(top: readonly Mass[], roofed: Roofed): Paced<{ outer: number[]; yards: number[][] }[]> {
  const out: { outer: number[]; yards: number[][] }[] = [];
  const todo = [...top];
  for (let m = todo.shift(); m; m = todo.shift()) {
    const own: Hall[] = [];
    const walk = (x: Mass): void => x.halls.forEach((h) => (own.push(h), h.kids.forEach(walk)));
    walk(m);
    if (own.reduce((s, h) => s + Math.max(0, sized(h)), 0) < ROOM) continue;
    for (const h of own) {
      const area = sized(h);
      h.room = area >= ROOM;
      // 방의 둘레: 속이 왼쪽이 되게 뒤집고, 속에 선 덩어리를 뺀다
      if (h.room) h.open = !(yield* roofed([...segsOf(h.loop), ...h.kids.flatMap((k) => segsOf(k.outer))].flatMap((_, i, l) => (i % 4 ? [] : [l[i + 2]!, l[i + 3]!, l[i]!, l[i + 1]!])), area));
    }
    // 모두 트였으면 지붕을 그리지 않은 것이다
    const bare = own.every((h) => h.open || !h.room);
    const yards: number[][] = [];
    const mine = (x: Mass): void =>
      x.halls.forEach((h) => {
        if (h.open && !bare) (yards.push(h.loop), todo.push(...h.kids));
        else h.kids.forEach(mine);
      });
    mine(m);
    out.push({ outer: m.outer, yards });
  }
  return out;
}

/** 그 층에서 자른 것들(solid — 벽 · 기둥 · 유리벽 · 문 · 창)의 외곽선을 재는 선 셋으로. roofed는 방(그 둘레의 토막들과 넓이)이 무언가로 덮였는지(덮이지 않았으면 안마당이다) */
export function* outlineFloor(all: readonly Body[], roofed: Roofed): Paced<FloorOutline & { solids: Segs }> {
  const strips = stripsOf(all.filter((b) => GLASS.test(b.layer)));
  const walls = [...all.filter((b) => WALL.test(b.layer)), ...strips];
  const columns = all.filter((b) => COLUMN.test(b.layer));
  const rest = all.filter((b) => !WALL.test(b.layer) && !COLUMN.test(b.layer));
  const base = { lines: NONE, houses: 0, yards: 0, glassy: 0, loose: walls.length, bent: false };
  const regions: number[][][] = [];
  const cut = (list: readonly Body[], wall: boolean): Edge[] => list.flatMap((b) => edgesOf(b.regions.map((r) => (regions.push(r), r)), b.id, regions.length - b.regions.length, wall));
  const edges = cut(walls, true);
  const posts = cut(columns, false);
  const gaps = gapsOf([...edges, ...posts], solidAt(regions));
  /** 부풀리지 않은 것들: 벽이 차지한 넓이를 잴 때 쓴다. 개구부도 벽이다 */
  const solids: Segs = [];
  for (const r of regions) regionSegs(r, solids);
  const doors = gaps.map(({ sides: [[p, q], [r, s]] }) => [[...p, ...q, ...s, ...r]]);
  for (const r of doors) regionSegs(r, solids);
  const gapped = solidAt(doors);
  if (!walls.length) return { ...base, why: 'none', solids };
  yield;
  const swell = [...solids];
  for (const e of [...edges, ...posts]) swollen(e.p, e.q, SWELL, swell);
  for (const { sides } of gaps) for (const [p, q] of sides) swollen(p, q, SWELL, swell);
  const fills = cut(rest, false);
  for (const b of rest) for (const r of b.regions) regionSegs(r, swell);
  for (const e of fills) swollen(e.p, e.q, SWELL, swell);
  for (const b of all) for (const l of b.lines ?? []) pairs(l).forEach((q, i, p) => i && swollen(p[i - 1]!, q, SWELL, swell));
  const rim = yield* outlineOf([swell], (has) => has(0));
  if (!rim) return { ...base, why: 'odd', solids };
  const [walled, filled] = [new Probe(edges), new Probe(fills)];
  const lines: [Loops, Loops, Loops] = [[], [], []];
  const kept: Loops = [];
  let [houses, yards, glassy, bent] = [0, 0, 0, false];
  let why: AreaWhy | undefined;
  const whole = loopsIn(rim);
  const nest = nested(patchesOf(whole));
  // 켜 사이의 좁은 틈은 방이 아니다. 따로 선 두 겹의 사이는 바깥 겹의 구멍에서 안쪽 겹을 뺀 고리꼴이다(105차 — 전에는 그 구멍을 통째로 방으로 보아, 건물을 다 두른 틈에서 안쪽 면이 저를 지났다)
  const halls = new Cover(nest.halls.flatMap((h) => {
    const [own, kids] = [segsOf(h.loop), h.kids.flatMap((k) => segsOf(k.outer))];
    return (2 * sized(h)) / (lengthOf(own) + lengthOf(kids)) > CAVITY ? [...own, ...kids].map((_, i, s) => s[i - (i % 4) + ((i + 2) % 4)]!) : [];
  }));
  const hall = ([x, y]: P2): boolean => halls.has(x, y);
  for (const { outer, yards: yard } of yield* housesOf(nest.top, roofed)) {
    yield;
    kept.push(outer);
    houses++;
    yards += yard.length;
    const [round, ...open] = [outer, ...yard].map((l) => new Cover(rightward(l)));
    const inside = ([x, y]: P2): boolean => round!.has(x, y) && !open.some((h) => h.has(x, y));
    for (const loop of [outer, ...yard]) {
      const list = joined(piecesOn(loop, walled, filled, inside, hall, gapped));
      bent ||= list.some((x) => x.bent);
      const filledIn = list.flatMap((y, i) => {
        const own = list.length > 1 ? doorSide(list.at(i - 1)!, y) : null;
        return own ? (glassy++, [own, { ...y, before: [] }]) : [y];
      });
      const rings = filledIn.length > 1 ? (ringsOf(filledIn) ?? ringsOf(shed(filledIn))) : null;
      if (!rings) {
        why ??= 'corner';
        continue;
      }
      rings.forEach((r, i) => lines[i]!.push(r));
    }
  }
  if (!houses) return { ...base, why: 'open', solids };
  // 만든 선이 저를 지나지 않는지: 이은 것의 넓이가 고리의 넓이와 같다
  if (!why)
    for (const l of lines) {
      const segs = l.flatMap((p) => segsOf(p));
      const own = yield* outlineOf([segs], (has) => has(0));
      if (!own || Math.abs(areaOf(own) - areaOf(segs)) > 1e-3 + 1e-5 * Math.abs(areaOf(segs))) why = 'odd';
    }
  const rounds = kept.map((o) => new Cover(rightward(o)));
  const loose = walls.filter((b) => !b.regions.some((r) => rounds.some((o) => o.has(r[0]![0]!, r[0]![1]!)))).length;
  return { ...base, ...(why ? { why } : { lines }), houses, yards, glassy, loose, bent, solids };
}
/** 고리의 속이 왼쪽인 토막들 */
const rightward = (l: readonly number[]): Segs => ((s) => (loopArea(l) > 0 ? s : s.map((_, i) => s[i - (i % 4) + ((i + 2) % 4)]!)))(segsOf(l));
/** 같은 쪽으로 거의 나란한지(1° 안팎) */
const level = (u: P2, v: P2): boolean => dot(u, v) > 0 && Math.abs(cross(u, v)) <= LEVEL;
/** 점 p에서 끝난 u의 직선과 점 q에서 시작하는 v의 직선이 만나는 점. 거의 나란하면(1° 안팎) 두 끝의 사이에서 만날 때만이고(조금 꺾인 벽), 아니면 어긋난 두 벽면이라 null이다 */
function meetOf(p: P2, u: P2, q: P2, v: P2): P2 | null {
  const c = cross(u, v);
  if (Math.abs(c) < 1e-5) return null;
  const X = along(p, u, cross(sub(q, p), v) / c);
  return Math.abs(c) > LEVEL || (dot(u, v) > 0 && dot(sub(X, p), u) > -0.5 && dot(sub(q, X), v) > -0.5) ? X : null;
}
/** 두 직선이 만나는 점이 벽면들의 끝에서 먼지. 그 점까지 문이나 창이 이어져 있으면(귀에 낸 창) 멀지 않다 */
const tooFar = (X: P2, p: P2, q: P2, { before }: Piece): boolean => (Math.hypot(...sub(X, p)) > FAR || Math.hypot(...sub(X, q)) > FAR) && !before.some((b) => b.deep !== undefined && [b.p, b.q].some((e) => Math.hypot(...sub(X, e)) < 0.6));
/** 두 벽면의 직선이 가까이서 만나지 않는지 */
function apart(x: Piece, y: Piece): boolean {
  const [u, v] = [x, y].map(({ a }) => unit(sub(a[1], a[0]))) as [P2, P2];
  const X = meetOf(x.a[1], u, y.a[0], v);
  return X ? !level(u, v) && tooFar(X, x.till, y.from, y) : dot(u, v) < 0;
}

/** 벽에 못 미친 틈으로 보는 가장 깊은 데(m), 벽면이 바닥판의 변과 어긋난 각의 sin의 처음과 끝(0.1° · 5°), 그 각을 재는 벽면의 가장 짧은 길이(m) */
const SHALLOW = 0.3;
const [SKEW, SLANT] = [1.75e-3, 0.0872];
const FACE = 0.3;
/**
 * 바닥판도 벽도 없는 데가, 뚫은 것이 아니라 바닥판의 가장자리가 조금 기운 벽에 못 미쳐 남은 틈인지(94차). 셋이 다 참일 때만이다.
 *
 * - 바닥판에 닿은 변이 한 줄이고, 거기에 바닥판을 파낸 귀가 없다. 샤프트는 바닥판을 파낸 것이라 귀가 있거나 둘레가 다 바닥판이다.
 *   귀가 하나인데 반대쪽 끝이 뾰족하면(5°가 안 된다) 틈이 이어진 발코니에서 끊긴 것이라 여전히 틈이다. 방 구석의 샤프트는 두 끝이 다 뭉툭하다
 * - 가장 깊은 데가 30 cm가 안 된다
 * - 마주한 벽면이 바닥판의 그 변과 나란하지 않다(0.1° ~ 5°). 벽 끝에서 끝까지 곧게 남긴 얕은 홈(나란하다)은 뚫린 데다
 *
 * laid는 바닥판, walled는 벽이 있는 데다
 */
export function fellShort({ loops }: Patch, laid: Cover, walled: Cover): boolean {
  if (loops.length !== 1) return false;
  const p = pairs(loops[0]!);
  const ways = p.map((a, i) => unit(sub(p[(i + 1) % p.length]!, a)));
  // 바로 바깥이 바닥판인 변들
  const deck = p.map((a, i) => {
    const [b, u] = [p[(i + 1) % p.length]!, ways[i]!];
    const [x, y] = [(a[0] + b[0]) / 2 + u[1] * 1e-3, (a[1] + b[1]) / 2 - u[0] * 1e-3];
    return laid.has(x, y) && !walled.has(x, y);
  });
  const starts = deck.flatMap((on, i) => (on && !deck.at(i - 1) ? [i] : []));
  if (starts.length !== 1) return false;
  const run: number[] = [];
  for (let i = starts[0]!; deck[i % p.length]; i++) run.push(i % p.length);
  const slant = (i: number, j: number): number => (dot(ways[i]!, ways[j]!) < 0 ? Math.abs(cross(ways[i]!, ways[j]!)) : 1);
  const turns = run.flatMap((i, k) => (k && cross(ways[run[k - 1]!]!, ways[i]!) > LEVEL ? [k] : []));
  if (turns.length > 1) return false;
  const [head, tail] = [run[0]!, run.at(-1)!];
  if (turns.length && !(turns[0] === 1 && slant(tail, (tail + 1) % p.length) <= SLANT) && !(turns[0] === run.length - 1 && slant(head, (head || p.length) - 1) <= SLANT)) return false;
  const off = (q: P2): number => Math.min(...run.map((i) => ((a, b) => ((t) => Math.hypot(...sub(q, along(a, sub(b, a), t))))(Math.min(1, Math.max(0, dot(sub(q, a), sub(b, a)) / (dot(sub(b, a), sub(b, a)) || 1)))))(p[i]!, p[(i + 1) % p.length]!)));
  if (p.some((q) => off(q) >= SHALLOW)) return false;
  return p.some((a, i) => !deck[i] && Math.hypot(...sub(p[(i + 1) % p.length]!, a)) >= FACE && run.some((k) => ((c) => c > SKEW && c <= SLANT)(slant(k, i))));
}

/** 고리들의 넓이와 둘레 */
export const measureOf = (loops: Loops): { area: number; around: number } => ((s) => ({ area: areaOf(s), around: lengthOf(s) }))(loops.flatMap((l) => segsOf(l)));
