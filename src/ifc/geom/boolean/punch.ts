/**
 * 곧게 지나는 개구부를 면의 고리에서 한 번에 뚫는다(70차). 일반 길(clip.ts)은 개구부의 옆 평면마다 온 바탕을 쪼개, 각이 많은 둥근 개구부는 하나에 각의 수의
 * 제곱만큼 걸린다. 지름 300의 슬리브 넷이면 제품당 시간이 다 갔다.
 *
 * 개구부의 기둥이 바탕의 평평한 면들을 온전히 지나고(들고 남이 번갈아) 그 사이에서 바탕의 모서리에 닿지 않으면, 뺀 모양은 그 면마다 구멍 하나와
 * 두 면을 잇는 옆면이다. 면마다 원래 고리에 구멍들을 더해 한 번만 삼각화한다. 돌출 입체로 적은 벽이 아니어도(깎은 지붕선, 이미 문이 난 벽) 되고,
 * 면과 비스듬해도 된다.
 *
 * 하나라도 확실하지 않은 개구부는 고르지 않는다(plan의 others — 일반 길): 모서리에 닿거나 걸침, 두께를 다 지나지 않음, 다른 개구부와 닿거나 겹침, 굽은 면을 지남.
 */
import type { Rgba } from '../../../contracts';
import { add, cross, dot, len, mul, normalize, sub, transformDir, transformPoint, type M4, type V3 } from '../../../kernel/math';
import type { PrismInfo } from '../extrude';
import { mainTint, TriMesh, weldMesh } from '../mesh';
import { area2, farEps, type P2, pointInRing } from '../util';
import { edgesOf, fillRegions, idle, idRegions, planarFaces, traceRings } from './clip';

/** 개구부의 기둥(바탕의 좌표): 밑면의 고리와 민 벡터 */
export interface Bar {
  ring: V3[];
  d: V3;
}

/** 단면이 고리 하나인 돌출이면 그 기둥. 상자(단면이 평행사변형)는 나머지 두 방향으로 민 것이기도 하다 — 창을 바닥에서 위로 민 상자로 적는 파일이 많다 */
export function barsOf(p: PrismInfo | null | undefined, rel: M4, eps: number): Bar[] {
  if (p?.regions.length !== 1 || p.regions[0]!.holes.length) return [];
  const T = mul(rel, p.m);
  const ring = p.regions[0]!.outer.map((q) => transformPoint(T, [q[0], q[1], 0]));
  const d = transformDir(T, p.dir);
  const [a, b, c, e] = ring as [V3, V3, V3, V3];
  if (ring.length !== 4 || len(sub(sub(c, b), sub(e, a))) > farEps(eps, ring.flat())) return [{ ring, d }];
  const up = [a, b, e].map((q) => add(q, d)) as [V3, V3, V3];
  return [{ ring, d }, { ring: [a, e, up[2], up[0]], d: sub(b, a) }, { ring: [a, b, up[1], up[0]], d: sub(e, a) }];
}

/** 구멍 옆면의 이웃한 두 면을 매끈하게 잇는 꺾임(mesh.ts withCreaseNormals의 기본값과 같다) */
const SMOOTH_COS = Math.cos((35 * Math.PI) / 180);
/** 기둥과 이보다 나란한 면(84°)은 지나는 면으로 치지 않는다 */
const SLANT = 0.1;

interface Face {
  /** 합친 정점 번호의 삼각형(번호 × 3) */
  tris: number[];
  /** 바깥으로 드러난 변들(정점 번호 짝) */
  edges: number[];
  /** 넓이로 무게를 둔 법선과 n·(p − 원점)의 가운데 값. 폭이 거의 없는 면이면 null */
  n: V3 | null;
  c: number;
}
/** 한 방향에서 본 바탕: 정점마다 (x, y)와 그 방향의 자리 t, 면마다 그 상자 */
interface View {
  u: V3;
  e1: V3;
  e2: V3;
  at: Float64Array;
  box: Float64Array;
}
/** 뚫을 개구부 하나 */
export interface Hole<T> {
  of: T;
  view: View;
  /** 밑면의 고리(u 둘레로 반시계)와 그 (x, y, t) */
  base: V3[];
  flat: P2[];
  from: number[];
  /** 지나는 면과 고리의 점마다 그 면의 t(들어가는 면, 나오는 면, …) */
  through: { face: number; t: number[] }[];
  /** 기둥의 상자 */
  lo: V3;
  hi: V3;
}

export class Shell {
  private readonly pos: number[];
  private readonly tris: number[];
  /** 남은 삼각형의 원래 번호 */
  private readonly origin: number[];
  private readonly faces: Face[] = [];
  private readonly of: Int32Array;
  private readonly views: View[] = [];
  private readonly eps: number;
  private readonly tol: number;
  private readonly o: V3;

  constructor(
    private readonly m: TriMesh,
    eps: number,
  ) {
    const dropped = new Set<number>();
    const w = weldMesh(m, dropped);
    this.pos = w.pos;
    this.tris = w.tris;
    this.origin = [];
    for (let t = 0; t < m.triangleCount; t++) if (!dropped.has(t)) this.origin.push(t);
    this.eps = farEps(eps, w.pos);
    // 닿았는지는 자르기와 같은 거리로 본다(clip.ts는 4 eps 안의 정점을 하나로 모은다)
    this.tol = 4 * this.eps;
    this.o = [w.pos[0] ?? 0, w.pos[1] ?? 0, w.pos[2] ?? 0];
    const f = planarFaces(w.pos, w.tris, this.eps, m.tint && this.origin.map((t) => m.tint![t] ?? null));
    this.of = f.of;
    for (let k = 0; k < f.count; k++) this.faces.push({ tris: [], edges: [], n: f.normal[k] ?? null, c: 0 });
    const side = new Map<number, number>();
    for (let t = 0; t < w.tris.length; t += 3) {
      this.faces[f.of[t / 3]!]!.tris.push(t);
      for (let e = 0; e < 3; e++) side.set(w.tris[t + e]! * K + w.tris[t + ((e + 1) % 3)]!, f.of[t / 3]!);
    }
    for (let t = 0; t < w.tris.length; t += 3)
      for (let e = 0; e < 3; e++) {
        const [a, b] = [w.tris[t + e]!, w.tris[t + ((e + 1) % 3)]!];
        if (side.get(b * K + a) !== f.of[t / 3]!) this.faces[f.of[t / 3]!]!.edges.push(a, b);
      }
    for (const face of this.faces) if (face.n) this.level(face);
  }

  private from(v: number): V3 {
    return [this.pos[v * 3]! - this.o[0], this.pos[v * 3 + 1]! - this.o[1], this.pos[v * 3 + 2]! - this.o[2]];
  }

  /** 삼각형 하나의 법선은 가늘수록 반올림이 크다. 면 전체로 다시 셈한다 */
  private level(face: Face): void {
    const s: V3 = [0, 0, 0];
    for (const t of face.tris) {
      const [a, b, c] = [this.from(this.tris[t]!), this.from(this.tris[t + 1]!), this.from(this.tris[t + 2]!)];
      const n = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
      for (let k = 0; k < 3; k++) s[k]! += n[k]!;
    }
    face.n = normalize(s);
    let [lo, hi] = [Infinity, -Infinity];
    for (const v of face.edges) {
      const c = dot(face.n, this.from(v));
      lo = Math.min(lo, c);
      hi = Math.max(hi, c);
    }
    face.c = (lo + hi) / 2;
    if (!(hi - lo <= 8 * this.eps)) face.n = null;
  }

  /** 방향 d에서 본 바탕(같은 방향은 한 번만 셈한다. 앞뒤는 같은 방향이다) */
  private view(d: V3): View {
    let u = normalize(d);
    const big = [0, 1, 2].reduce((a, k) => (Math.abs(u[k]!) > Math.abs(u[a]!) ? k : a), 0);
    if (u[big]! < 0) u = [-u[0], -u[1], -u[2]];
    const old = this.views.find((v) => len(cross(v.u, u)) <= 1e-13);
    if (old) return old;
    const e1 = normalize(cross(Math.abs(u[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], u));
    const e2 = cross(u, e1);
    const nv = this.pos.length / 3;
    const at = new Float64Array(nv * 3);
    for (let v = 0; v < nv; v++) {
      const p = this.from(v);
      at[v * 3] = dot(p, e1);
      at[v * 3 + 1] = dot(p, e2);
      at[v * 3 + 2] = dot(p, u);
    }
    const box = new Float64Array(this.faces.length * 6);
    this.faces.forEach((f, i) => {
      for (let k = 0; k < 3; k++) {
        let [lo, hi] = [Infinity, -Infinity];
        for (const v of f.edges) {
          lo = Math.min(lo, at[v * 3 + k]!);
          hi = Math.max(hi, at[v * 3 + k]!);
        }
        box[i * 6 + k] = lo;
        box[i * 6 + 3 + k] = hi;
      }
    });
    const made = { u, e1, e2, at, box };
    this.views.push(made);
    return made;
  }

  /**
   * 뚫을 수 있는 것(holes)과 일반 길로 갈 것(others — 받은 차례대로)을 가른다. 일의 양은 개구부 수 × 면의 수에, 상자가 겹치는 면의 변 수 × 고리의 점 수를 더한 것이다
   */
  plan<T extends { bars: readonly Bar[] }>(items: readonly T[]): { holes: Hole<T>[]; others: T[] } {
    const holes: Hole<T>[] = [];
    for (const x of items)
      for (const bar of x.bars) {
        const h = this.bore(x, bar);
        if (!h) continue;
        holes.push(h);
        break;
      }
    const met = new Set<T>();
    // 서로 닿거나 겹치는 개구부는 둘 다 일반 길로 보낸다. 가장 넓게 퍼진 축을 따라 훑어 상자가 겹치는 짝만 본다
    const wide = [0, 1, 2].map((k) => holes.reduce((a, h) => Math.max(a, h.hi[k]!), -Infinity) - holes.reduce((a, h) => Math.min(a, h.lo[k]!), Infinity));
    const k = wide.indexOf(holes.length ? wide.reduce((a, b) => Math.max(a, b)) : NaN);
    const row = k < 0 ? [] : holes.slice().sort((a, b) => a.lo[k]! - b.lo[k]!);
    row.forEach((a, i) => {
      for (let j = i + 1; j < row.length && row[j]!.lo[k]! <= a.hi[k]! + this.tol; j++) {
        const b = row[j]!;
        if ([0, 1, 2].some((q) => a.lo[q]! > b.hi[q]! + this.tol || b.lo[q]! > a.hi[q]! + this.tol)) continue;
        if (a.view === b.view && !ringsMeet(a.flat, b.flat, this.tol)) continue;
        met.add(a.of);
        met.add(b.of);
      }
    });
    const good = holes.filter((h) => !met.has(h.of));
    const kept = new Set(good.map((h) => h.of));
    return { holes: good, others: items.filter((x) => !kept.has(x)) };
  }

  /** 기둥이 지나는 면들. 확실하지 않으면 null */
  private bore<T>(of: T, bar: Bar): Hole<T> | null {
    const { eps, tol } = this;
    if (!(len(bar.d) > tol) || bar.ring.length < 3) return null;
    const view = this.view(bar.d);
    const seat = (p: V3): V3 => {
      const q: V3 = [p[0] - this.o[0], p[1] - this.o[1], p[2] - this.o[2]];
      return [dot(q, view.e1), dot(q, view.e2), dot(q, view.u)];
    };
    let base = bar.ring;
    let on = base.map(seat);
    const area = area2(on.map((p): P2 => [p[0], p[1]]));
    if (!(Math.abs(area) > tol * tol)) return null;
    if (area < 0) [base, on] = [base.slice().reverse(), on.reverse()];
    const flat = on.map((p): P2 => [p[0], p[1]]);
    const long = dot(bar.d, view.u);
    const from = on.map((p) => p[2]);
    const start = from.map((t) => Math.min(t, t + long) - eps);
    const end = from.map((t) => Math.max(t, t + long) + eps);
    const [x0, y0, x1, y1] = [least(flat, 0) - tol, least(flat, 1) - tol, -least(flat, 0, -1) + tol, -least(flat, 1, -1) + tol];
    const [t0, t1] = [start.reduce((a, b) => Math.min(a, b)), end.reduce((a, b) => Math.max(a, b))];
    const through: Hole<T>['through'] = [];
    for (let i = 0; i < this.faces.length; i++) {
      const { box, at } = view;
      const b = i * 6;
      if (box[b]! > x1 || box[b + 3]! < x0 || box[b + 1]! > y1 || box[b + 4]! < y0 || box[b + 2]! > t1 || box[b + 5]! < t0) continue;
      const f = this.faces[i]!;
      const cos = f.n ? dot(f.n, view.u) : 0;
      const slant = Math.abs(cos) < SLANT;
      /** 고리의 점마다 기둥이 이 면을 만나는 자리 */
      const t = slant ? [] : flat.map(([x, y]) => (f.c - x * dot(f.n!, view.e1) - y * dot(f.n!, view.e2)) / cos);
      if (!slant && (t.every((v, k) => v < start[k]!) || t.every((v, k) => v > end[k]!))) continue;
      let odd = false;
      const [px, py] = flat[0]!;
      for (let e = 0; e < f.edges.length; e += 2) {
        const [a, c] = [f.edges[e]! * 3, f.edges[e + 1]! * 3];
        const [ax, ay, cx, cy] = [at[a]!, at[a + 1]!, at[c]!, at[c + 1]!];
        if (ay > py !== cy > py && px < ((cx - ax) * (py - ay)) / (cy - ay) + ax) odd = !odd;
        if (Math.max(ax, cx) < x0 || Math.min(ax, cx) > x1 || Math.max(ay, cy) < y0 || Math.min(ay, cy) > y1) continue;
        if (pointInRing(ax, ay, flat) || flat.some((p, k) => segmentsTouch([ax, ay], [cx, cy], p, flat[(k + 1) % flat.length]!, tol))) return null;
      }
      if (!odd) continue;
      if (slant || !t.every((v, k) => v >= start[k]! && v <= end[k]!)) return null;
      through.push({ face: i, t });
    }
    through.sort((a, b) => a.t[0]! - b.t[0]!);
    if (!through.length || through.length % 2) return null;
    for (let k = 0; k < through.length; k++) {
      // 들어가는 면은 기둥이 오는 쪽을 본다
      if (dot(this.faces[through[k]!.face]!.n!, view.u) > 0 !== k % 2 > 0) return null;
      if (k && !through[k]!.t.every((v, i) => v - through[k - 1]!.t[i]! > tol)) return null;
    }
    const ends = base.flatMap((p) => [p, [p[0] + bar.d[0], p[1] + bar.d[1], p[2] + bar.d[2]] as V3]);
    const lo = [0, 1, 2].map((k) => least(ends, k)) as V3;
    const hi = [0, 1, 2].map((k) => -least(ends, k, -1)) as V3;
    return { of, view, base, flat, from, through, lo, hi };
  }

  /** 구멍들을 뚫은 그물. 어느 면을 다시 나누지 못하면 null(그대로 둔다). 손대지 않은 면은 원래 정점과 법선 그대로다 */
  punch(holes: readonly Hole<unknown>[]): TriMesh | null {
    const { m, eps } = this;
    const pos = this.pos.slice();
    const out = new TriMesh();
    const tint: (Rgba | null)[] | undefined = m.tint && [];
    const fresh = tint ? mainTint(m, true) : null;
    const cut = new Map<number, number[][]>();
    for (const h of holes) {
      const n = h.base.length;
      const { u } = h.view;
      const sides = h.base.map((p, k): V3 => {
        const q = h.base[(k + 1) % n]!;
        return normalize(cross(u, [q[0] - p[0], q[1] - p[1], q[2] - p[2]]));
      });
      const wide = h.flat.map((p, k) => Math.hypot(h.flat[(k + 1) % n]![0] - p[0], h.flat[(k + 1) % n]![1] - p[1]));
      h.through.forEach(({ face, t }, k) => {
        const ids = h.base.map((p, i) => {
          const s = t[i]! - h.from[i]!;
          return pos.push(p[0] + u[0] * s, p[1] + u[1] * s, p[2] + u[2] * s) / 3 - 1;
        });
        const list = cut.get(face);
        if (list) list.push(ids);
        else cut.set(face, [ids]);
        if (!(k % 2)) return;
        // 옆면: 앞 면의 고리(ids − n)와 이 면의 고리 사이. 변의 양 끝마다 [들어가는 점, 나오는 점]
        const post = (i: number, nrm: V3): number => {
          const v = ids[i]! * 3;
          out.vertex(pos[v - n * 3]!, pos[v - n * 3 + 1]!, pos[v - n * 3 + 2]!, ...nrm);
          return out.vertex(pos[v]!, pos[v + 1]!, pos[v + 2]!, ...nrm) - 1;
        };
        const [first, last]: number[][] = [[], []];
        for (let i = 0; i < n; i++) {
          const j = (i + n - 1) % n;
          const [a, b] = [sides[j]!, sides[i]!];
          if (dot(a, b) >= SMOOTH_COS) first![i] = last![j] = post(i, normalize([a[0] * wide[j]! + b[0] * wide[i]!, a[1] * wide[j]! + b[1] * wide[i]!, a[2] * wide[j]! + b[2] * wide[i]!]));
          else [last![j], first![i]] = [post(i, a), post(i, b)];
        }
        for (let i = 0; i < n; i++) {
          const [a, b] = [first![i]!, last![i]!];
          out.tri(a, a + 1, b + 1);
          out.tri(a, b + 1, b);
          tint?.push(fresh, fresh);
        }
      });
    }
    const slits: number[][] = [];
    for (const [i, rings] of cut) {
      const f = this.faces[i]!;
      const r = traceRings(edgesOf(f.tris.map((t) => [this.tris[t]!, this.tris[t + 1]!, this.tris[t + 2]!])));
      const list: number[] = [];
      if (!r.ok || !fillRegions(idRegions([...r.rings, ...rings], f.n!, pos, eps, slits), list, false, eps)) return null;
      const seat = new Map<number, number>();
      for (const v of list) {
        let id = seat.get(v);
        if (id === undefined) seat.set(v, (id = out.vertex(pos[v * 3]!, pos[v * 3 + 1]!, pos[v * 3 + 2]!, ...f.n!)));
        out.i.push(id);
      }
      const own = tint && (m.tint![this.origin[f.tris[0]! / 3]!] ?? null);
      for (let k = 0; tint && k < list.length; k += 3) tint.push(own!);
    }
    // 뚫은 면에서 넓이가 없어 버린 고리를 메우던 삼각형도 함께 버린다(108차)
    const thin = slits.length ? this.faces.filter((f) => !f.n).flatMap((f) => f.tris) : [];
    const gone = new Set([...idle(thin.map((t) => [0, 1, 2].map((e) => this.tris[t + e]!)), slits)].map((i) => thin[i]! / 3));
    const seat = new Map<number, number>();
    this.origin.forEach((t, k) => {
      if (cut.has(this.of[k]!) || gone.has(k)) return;
      for (let e = 0; e < 3; e++) {
        const v = m.i[t * 3 + e]!;
        let id = seat.get(v);
        if (id === undefined) seat.set(v, (id = out.vertex(m.p[v * 3]!, m.p[v * 3 + 1]!, m.p[v * 3 + 2]!, m.n[v * 3]!, m.n[v * 3 + 1]!, m.n[v * 3 + 2]!)));
        out.i.push(id);
      }
      tint?.push(m.tint![t] ?? null);
    });
    if (tint) out.tint = tint;
    return out;
  }
}

/** 정점 번호 짝의 열쇠: a·K + b */
const K = 2 ** 26;

/** k째 좌표의 가장 작은 값(sign이 −1이면 가장 큰 값에 −1을 곱한 것) */
function least(list: readonly (readonly number[])[], k: number, sign = 1): number {
  let v = Infinity;
  for (const p of list) v = Math.min(v, p[k]! * sign);
  return v;
}

/** 두 고리의 상자가 tol보다 떨어져 있는지 */
function ringsApart(a: readonly P2[], b: readonly P2[], tol: number): boolean {
  return [0, 1].some((k) => least(a, k) > tol - least(b, k, -1) || least(b, k) > tol - least(a, k, -1));
}

/** 두 고리가 닿거나 엇갈리거나 하나가 다른 하나 안에 드는지 */
export function ringsMeet(a: P2[], b: P2[], tol: number): boolean {
  return !ringsApart(a, b, tol) && (crossesRing(a, b, tol) || a.some((p) => pointInRing(p[0], p[1], b)) || b.some((p) => pointInRing(p[0], p[1], a)));
}

/** 두 고리의 변이 엇갈리거나 tol 안으로 닿는지 */
export function crossesRing(a: P2[], b: P2[], tol: number): boolean {
  for (let i = 0; i < a.length; i++) {
    const p = a[i]!, q = a[(i + 1) % a.length]!;
    for (let j = 0; j < b.length; j++) if (segmentsTouch(p, q, b[j]!, b[(j + 1) % b.length]!, tol)) return true;
  }
  return false;
}

/** 두 선분이 엇갈리거나 tol 안으로 닿는지(닿음도 참 — 보수적으로). 엇갈리지 않으면 가장 가까운 곳은 늘 한 선분의 끝점이다 */
function segmentsTouch(p: P2, q: P2, a: P2, b: P2, tol: number): boolean {
  if (Math.max(p[0], q[0]) < Math.min(a[0], b[0]) - tol || Math.max(a[0], b[0]) < Math.min(p[0], q[0]) - tol) return false;
  if (Math.max(p[1], q[1]) < Math.min(a[1], b[1]) - tol || Math.max(a[1], b[1]) < Math.min(p[1], q[1]) - tol) return false;
  const o = (x: P2, y: P2, z: P2) => (y[0] - x[0]) * (z[1] - x[1]) - (y[1] - x[1]) * (z[0] - x[0]);
  const d1 = o(p, q, a), d2 = o(p, q, b), d3 = o(a, b, p), d4 = o(a, b, q);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  return nearSegment(p, q, a, tol) || nearSegment(p, q, b, tol) || nearSegment(a, b, p, tol) || nearSegment(a, b, q, tol);
}

/** 점 z가 선분 xy에서 tol 안인지 */
function nearSegment(x: P2, y: P2, z: P2, tol: number): boolean {
  const dx = y[0] - x[0], dy = y[1] - x[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.min(1, Math.max(0, ((z[0] - x[0]) * dx + (z[1] - x[1]) * dy) / l2)) : 0;
  return Math.hypot(z[0] - x[0] - dx * t, z[1] - x[1] - dy * t) <= tol;
}
