/**
 * 어느 부재가 어느 부재에 얹혔는지(102차, 순수 — DOM 없음): 공정표에서 받치는 것보다 먼저 서는 부재를 찾는 데 쓴다. 부재를 모으는 것은 planjobs.ts.
 *
 * - 겉면의 삼각형마다 바깥으로 10 mm 띄운 자리가 다른 부재의 속이면 거기가 닿은(파고든) 자리다(lapvolume.ts faces — 57차의 셈). 상자가 닿은 것만으로는 얹혔다고 하지 않는다: ㄴ자 바닥판의 빈 귀나 비스듬한 부재의 상자는 닿지 않아도 겹친다
 * - 받치는 쪽: 밑면이 닿은 것, 그리고 옆면이 닿은 것 가운데 밑이 저보다 낮은 것(보의 끝이 닿은 기둥). 높이가 같으면(이은 바닥판 · 높이가 같은 두 보) 서로 받칠 수 있다. 윗면이 닿은 것은 그 위에 얹힌 것이라 받치는 것이 아니다. 마감은 위에 매달릴 수 있어 윗면이 닿은 것도 넣고, 매달리기만 한 마감은 무엇도 받치지 않는다
 * - 모자람: 무게 중심(위에서 본 자리)이 받친 자리들을 두른 볼록한 테두리의 안에 들어야 선다. 모두 있을 때는 들고 그때 있는 것만으로는 들지 않으면 모자란 것이다: 두 기둥 가운데 하나만 선 보. 내민 바닥판처럼 모두 있어도 들지 않는 것은 받치는 것이 하나라도 있으면 된다
 * - 밑의 높이가 같은 것끼리(이어 놓은 보 · 이은 바닥판)는 서로 받치기만 해서는 서지 못한다. 저보다 밑에서 받치는 것에서 이어져 와야 한다(standing). 이어진 것을 한 덩어리로 보아 그 무게 중심이 밑에서 받친 자리들의 안이면 모두 서는 것으로 본다(두 기둥 사이에서 이은 보): 틀림없이 뜬 것만 말한다
 * - 결정(2026-12-26): 틈 10 mm, 닿은 자리 1 cm²까지는 닿은 것이 아님, 무게 중심의 여유 20 mm는 스스로 정했다. 구조의 셈이 아니다: 동바리 · 앵커 · 용접은 모른다
 * - 일의 양: 부재의 삼각형마다 곁의 부재를 자른 선분의 수
 */
import { BoxTree, treeOf, type Soup } from './clashgeom';
import { faces, type Other, type Work } from './lapvolume';
import type { Paced } from './plancut';

type P2 = [number, number];
type V3 = [number, number, number];
const GAP = 1e-2;
const LEAST = 1e-4;
const SLACK = 2e-2;
/** 밑면과 윗면으로 보는 기울기(법선의 z) */
const FLAT = 0.35;

export interface RestBody {
  solids: readonly Soup[];
  /** 위에 매달릴 수 있는 것(마감) */
  hangs?: boolean;
}
export interface Rest {
  /** 무게 중심(위에서 본 자리)과 부피 */
  at: P2;
  size: number;
  /** 밑의 높이(m) */
  low: number;
  /** 받치는 부재(차례)와 닿은 자리의 볼록한 테두리. level이면 밑의 높이가 같다 */
  on: { to: number; spots: P2[]; level?: true }[];
}

/** 볼록한 테두리(반시계). 한 점이나 한 줄이면 그 끝들 */
export function hullOf(points: readonly P2[]): P2[] {
  const l = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (l.length < 3) return l;
  const half = (list: readonly P2[]): P2[] => {
    const out: P2[] = [];
    for (const p of list) {
      while (out.length > 1 && ((a, b) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) <= 1e-12)(out[out.length - 2]!, out[out.length - 1]!)) out.pop();
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(l), ...half(l.reverse())];
}
/** 점이 테두리의 안이나 그 곁(slack)에 있는지 */
export function within(p: P2, hull: readonly P2[], slack = SLACK): boolean {
  if (!hull.length) return false;
  let inside = hull.length > 2;
  for (const [i, a] of hull.entries()) {
    const b = hull[(i + 1) % hull.length]!;
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const l = dx * dx + dy * dy;
    const f = l ? Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
    if (Math.hypot(p[0] - a[0] - dx * f, p[1] - a[1] - dy * f) <= slack) return true;
    if (dx * (p[1] - a[1]) - dy * (p[0] - a[0]) < 0) inside = false;
  }
  return inside;
}
/** 있는 것만으로 받치는지. 받치는 것을 하나도 찾지 못한 부재(기초 · 땅에 놓인 것)는 모른다(true) */
export function held({ at, on }: Pick<Rest, 'at' | 'on'>, there: (to: number) => boolean): boolean {
  if (!on.length) return true;
  const now = on.filter((x) => there(x.to));
  if (!now.length) return false;
  if (now.length === on.length) return true;
  return within(at, hullOf(now.flatMap((x) => x.spots))) || !within(at, hullOf(on.flatMap((x) => x.spots)));
}

/** i에서 밑의 높이가 같은 것으로 이어진 덩어리 */
export function around(list: readonly (Rest | null)[], i: number, there: (i: number) => boolean): number[] {
  const body = [i];
  const seen = new Set(body);
  for (const j of body) for (const x of list[j]!.on) if (x.level && !seen.has(x.to) && list[x.to] && there(x.to)) seen.add(x.to), body.push(x.to);
  return body;
}
/**
 * 그날 있는 것들 가운데 틀림없이 떠 있지는 않은 것인지를 부재마다. there는 그날 있는지. 밑의 높이가 같은 것끼리 이어진 덩어리마다 한 번만 셈한다(일의 양: 덩어리의 부재와 맞닿은 짝의 수)
 */
export function standing(list: readonly (Rest | null)[], there: (i: number) => boolean): (i: number) => boolean {
  const known = new Map<number, boolean>();
  return (i) => {
    const was = known.get(i);
    if (was !== undefined) return was;
    const body = around(list, i, there);
    const seen = new Set(body);
    // 밑에서 받친 것부터 이웃으로 번져 간다
    const firm = new Set<number>();
    const todo = [...body];
    for (const j of todo) {
      if (firm.has(j) || !held(list[j]!, (k) => there(k) && (firm.has(k) || !list[j]!.on.some((x) => x.to === k && x.level)))) continue;
      firm.add(j);
      for (const x of list[j]!.on) if (x.level && seen.has(x.to) && !firm.has(x.to)) todo.push(x.to);
    }
    if (firm.size < body.length) {
      const on = body.flatMap((j) => list[j]!.on.filter((x) => !x.level));
      const size = body.reduce((s, j) => s + list[j]!.size, 0) || 1;
      const at = [0, 1].map((k) => body.reduce((s, j) => s + list[j]!.at[k]! * list[j]!.size, 0) / size) as P2;
      if (body.length > 1 && held({ at, on }, there)) for (const j of body) firm.add(j);
    }
    for (const j of body) known.set(j, firm.has(j));
    return known.get(i)!;
  };
}

/** 위에서 본 무게 중심과 부피 */
function centreOf(solids: readonly Soup[]): Pick<Rest, 'at' | 'size'> {
  const o = solids[0]!.P;
  let [v, x, y] = [0, 0, 0];
  for (const { P } of solids)
    for (let i = 0; i < P.length; i += 9) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = Array.from({ length: 9 }, (_, k) => P[i + k]! - o[k % 3]!) as [number, number, number, number, number, number, number, number, number];
      const d = ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
      v += d;
      x += (d * (ax + bx + cx)) / 4;
      y += (d * (ay + by + cy)) / 4;
    }
  if (Math.abs(v) > 1e-12) return { at: [o[0]! + x / v, o[1]! + y / v], size: Math.abs(v) / 6 };
  const box = solids.reduce((m, s) => m.map((w, k) => (k < 3 ? Math.min : Math.max)(w, s.box[k]!)), [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
  return { at: [(box[0]! + box[3]!) / 2, (box[1]! + box[4]!) / 2], size: 0 };
}

/** 부재마다 무엇에 얹혔는지. 형상이 없는 부재는 null */
export function* restsOf(bodies: readonly RestBody[]): Paced<(Rest | null)[]> {
  const all = bodies.flatMap((b, body) => b.solids.map((s) => ({ s, body })));
  const boxes = new Float64Array(all.length * 6);
  all.forEach(({ s }, i) => boxes.set(s.box, i * 6));
  const tree = yield* BoxTree.grow(all.length, boxes) as Generator<undefined, BoxTree>;
  const low = bodies.map((b) => b.solids.reduce((m, s) => Math.min(m, s.box[2]!), Infinity));
  const out: (Rest | null)[] = [];
  const work: Work = { n: 0 };
  /** 위에 매달리기만 한 마감: 무엇도 받치지 않는다 */
  const hung = new Set<number>();
  for (const [me, { solids, hangs }] of bodies.entries()) {
    yield;
    if (!solids.length) {
      out.push(null);
      continue;
    }
    const found = new Map<number, { area: number; spots: P2[] }>();
    let under = false;
    for (const { P, N, box, n } of solids) {
      const mates = tree.hits(Float64Array.from(box, (v, k) => v + (k < 3 ? 0 - GAP : GAP))).filter((j) => all[j]!.body !== me);
      if (!mates.length) continue;
      const near = Float64Array.from(mates.flatMap((j) => [...all[j]!.s.box]));
      const about = yield* BoxTree.grow(mates.length, near) as Generator<undefined, BoxTree>;
      for (let t = 0; t < n; t++) {
        const nz = N[t * 3 + 2]!;
        if (!nz && !N[t * 3] && !N[t * 3 + 1]) continue;
        const T = P.slice(t * 9, t * 9 + 9);
        const by = [0, 1, 2].map((k) => N[t * 3 + k]! * GAP) as V3;
        const lo = [0, 1, 2].map((k) => Math.min(T[k]!, T[k + 3]!, T[k + 6]!) + by[k]!);
        const hi = [0, 1, 2].map((k) => Math.max(T[k]!, T[k + 3]!, T[k + 6]!) + by[k]!);
        // 받칠 수 있는 것만 자른다
        const others: Other[] = [];
        for (const m of about.hits([...lo, ...hi])) {
          const { s, body } = all[mates[m]!]!;
          if (nz > FLAT ? !hangs : nz >= 0 - FLAT && low[body]! > low[me]! + GAP) continue;
          others.push({ id: others.length, code: body, solid: s, tree: yield* treeOf(s) as Generator<undefined, BoxTree>, by: by.map((v) => 0 - v) as V3 });
        }
        if (!others.length) continue;
        const reach = yield* BoxTree.grow(others.length, Float64Array.from(others.flatMap((o) => [...o.solid.box].map((v, k) => v + o.by[k % 3]! + (k < 3 ? -1e-6 : 1e-6))))) as Generator<undefined, BoxTree>;
        const [ax, ay, az] = [Math.abs(N[t * 3]!), Math.abs(N[t * 3 + 1]!), Math.abs(nz)];
        const axis = ax >= ay && ax >= az ? 0 : ay >= az ? 1 : 2;
        const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
        const size = Math.hypot(ax, ay, az) / [ax, ay, az][axis]!;
        const flat = (x: number, y: number): P2 => {
          const p: V3 = [0, 0, 0];
          [p[u], p[v]] = [x, y];
          p[axis] = T[axis]! - (N[t * 3 + u]! * (x - T[u]!) + N[t * 3 + v]! * (y - T[v]!)) / N[t * 3 + axis]!;
          return [p[0], p[1]];
        };
        const trace: Work['trace'] = (cover, v0, v1, l, r) => {
          for (const to of new Set(cover)) {
            if (nz <= FLAT) under = true;
            const own = found.get(to) ?? { area: 0, spots: [] };
            found.set(to, own);
            own.area += (((r[0] - l[0] + r[1] - l[1]) * (v1 - v0)) / 2) * size;
            own.spots.push(flat(l[0], v0), flat(r[0], v0), flat(r[1], v1), flat(l[1], v1));
            if (own.spots.length > 256) own.spots = hullOf(own.spots);
          }
        };
        const w: Work = { n: work.n, trace };
        yield* faces(T, others, reach, new Map(), null, w, () => undefined) as Generator<undefined, void>;
        work.n = w.n;
      }
    }
    if (hangs && !under) hung.add(me);
    out.push({ ...centreOf(solids), low: low[me]!, on: [...found].flatMap(([to, { area, spots }]) => (area > LEAST ? [{ to, spots: hullOf(spots), ...(Math.abs(low[to]! - low[me]!) <= GAP ? { level: true as const } : {}) }] : [])).sort((a, b) => a.to - b.to) });
  }
  return hung.size ? out.map((r) => r && { ...r, on: r.on.filter((x) => !hung.has(x.to)) }) : out;
}
