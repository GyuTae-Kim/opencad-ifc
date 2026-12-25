/**
 * 바깥벽의 뒷면에 닿은 안벽 찾기(72차 walldims.ts에서 옮김, 순수 — DOM 없음): 바깥벽의 치수에 적을 안벽의 두 면.
 *
 * - 뒷면의 바로 안쪽에 벽이 있고, 그 벽이 안으로 뻗으면 안벽이다. 뻗었다고 보는 것은 셋 가운데 하나다:
 *   같은 면이 0.3 m 안쪽에도 있다 · 안쪽 끝까지가 0.1 m와 제 두께보다 길다(짧은 날개벽) · 끝난 데가 개구부의 옆이다(83차 — 전에는 첫 0.3 m 안에 문이나 통로가 난 안벽이 말없이 빠졌다).
 *   그 밖의 짧은 턱(벽기둥, 덧댄 벽)은 안벽이 아니다
 * - 귀에 벽이 조금도 남지 않은 안벽(83차): 문설주에서 뒷면까지 그 벽이 머리 위나 발밑으로 이어지거나(인방 · 창턱 밑의 벽) 문이 그 사이를 채우면, 벽의 두 면을 뒷면까지 늘인 자리를 적는다.
 *   결정(2026-12-25): 절단 높이에 문틀만 남았어도 그 위의 벽은 바깥벽에 닿아 있다. 위에도 문에도 이어진 것이 없으면 벽이 거기서 끝난 것이라 적지 않는다
 * - 굽은 안벽은 화면에 그리는 다각형의 변이라 자리를 적지 않고 센다
 * - 일의 양: 방향마다 (벽 뒷면이 놓인 자리의 수) × (변의 수). 뒷면을 6 m 안에서 마주 보는 벽 끝에서만 그 벽의 삼각형을 0.1 m마다 본다
 */
import type { ExpressId } from '../contracts';
import type { View } from './chains';
import type { Edge, Gap, Run, Seg } from './walldims';

type P2 = [number, number];
export const dot = (a: Readonly<P2>, b: Readonly<P2>): number => a[0] * b[0] + a[1] * b[1];
export const cross = (a: Readonly<P2>, b: Readonly<P2>): number => a[0] * b[1] - a[1] * b[0];

/** 같은 자리로 보는 거리 · 벽끼리 덜 닿은 틈으로 보는 거리(m) */
export const SAME = 1e-3;
export const SLIT = 0.02;
/** 나란하다고 보는 각의 sin(0.1° — 10 m에서 길이의 차이 0.02 mm) */
export const PARALLEL = 0.00175;

/** 벽의 끝(cap)이나 문설주의 가운데 */
export const middle = (e: Edge): P2 => [(e.p[0] + e.q[0]) / 2, (e.p[1] + e.q[1]) / 2];
/** 마주 보는 두 벽 끝 사이의 거리. 두 끝의 한 면이나 가운데가 한 직선에 놓이지 않으면 Infinity */
export function facing(e: Edge, f: Edge): number {
  const [a, b] = [middle(e), middle(f)];
  const v: P2 = [b[0] - a[0], b[1] - a[1]];
  const l = Math.hypot(e.n[0] - f.n[0], e.n[1] - f.n[1]);
  const m: P2 = [(e.n[0] - f.n[0]) / l, (e.n[1] - f.n[1]) / l];
  const off = (p: P2, q: P2): number => Math.abs(cross([q[0] - p[0], q[1] - p[1]], m));
  if (!(dot(e.n, f.n) < -0.9 && dot(v, m) > SLIT) || Math.min(off(a, b), off(e.p, f.q), off(e.q, f.p)) > 0.005) return Infinity;
  return Math.hypot(...v);
}
/** 벽 끝 a와 b 사이에 다른 벽이 있거나, 끝이 다른 벽에 묻혔는지 */
export function blocked(a: Readonly<P2>, b: Readonly<P2>, solid: (p: P2) => boolean): boolean {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(2, Math.ceil(d / 0.1));
  return Array.from({ length: n + 1 }, (_, i) => (SLIT / 2 + ((d - SLIT) * i) / n) / d).some((t) => solid([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]));
}

/** 요소의 형상을 위에서 본 삼각형들(여섯 수씩). 알 수 없으면 없다 */
export type Bodies = (id: ExpressId) => readonly (readonly number[])[] | undefined;
/** 뒷면 바로 안쪽으로 보는 거리 · 안벽이 뻗었다고 보는 거리 · 날개벽의 가장 짧은 길이 · 가장 두꺼운 안벽 · 개구부의 가장 넓은 폭(m) */
const IN = 1.25 * SLIT;
const DEEP = 0.3;
const WING = 0.1;
const THICK = 1.2;
const WIDE = 6;
/** 문이 채웠다고 보는 가장 좁은 폭(m)과, 바깥벽 쪽을 본다고 보는 벽 끝의 기울기 */
const DOOR = 0.4;
const TILT = 0.17;

/** 층에서 읽은 것(walldims.ts Walls)과 문의 선들, 건물의 바깥인지 */
interface Around {
  outside: (x: number, y: number) => boolean;
  solid: (p: P2) => boolean;
  gaps: readonly Gap[];
  fillers: readonly Seg[];
  doors: readonly Seg[];
  body: Bodies;
}
/** 안벽 하나가 뒷면과 만나는 자리. lost면 굽어서 적지 못한다 */
interface Leg {
  a: number;
  b: number;
  lost: boolean;
}

/** 바깥벽의 뒷면에 닿은 안벽들의 두 면이 줄 위에 놓이는 자리와, 자리를 적지 못한 안벽의 수 */
export function legsOf(V: View, runs: readonly Run[], edges: readonly Edge[], { solid, gaps, fillers, doors, body, outside }: Around): { legs: { t: number; run: Run }[]; lost: number } {
  type Flat = { a: number; b: number; w: number; part: number };
  const flat = (p: P2, q: P2, part: number): Flat => {
    const [a, b] = [dot(p, V.u), dot(q, V.u)];
    return { a: Math.min(a, b), b: Math.max(a, b), w: (dot(p, V.n) + dot(q, V.n)) / 2, part };
  };
  const [backs, fronts]: [Flat[], Map<number, Flat[]>] = [[], new Map()];
  const walls = edges.filter((e) => e.wall);
  for (const e of walls) {
    if (Math.abs(cross(e.n, V.n)) > PARALLEL) continue;
    const f = flat(e.p, e.q, e.part);
    if (dot(e.n, V.n) < 0) backs.push(f);
    else fronts.get(e.part)?.push(f) ?? fronts.set(e.part, [f]);
  }
  // 개구부의 틈도 뒷면이 이어진 것으로 본다(창 바로 곁에 닿은 안벽)
  const holes = gaps.flatMap(({ sides }) => {
    const [x, y] = sides.map(([p, q]) => flat(p, q, -1)) as [Flat, Flat];
    return x.b - x.a > 1e-6 ? [x.w < y.w ? x : y] : [];
  });
  const over = (x: { a: number; b: number }, y: { a: number; b: number }): boolean => Math.min(x.b, y.b) - Math.max(x.a, y.a) > SAME;
  /** 깊이 w의 선이 지나는 벽의 속들 [왼쪽 변, 오른쪽 변] */
  const scan = (w: number): [Edge, Edge][] => {
    const hits = new Map<number, { t: number; e: Edge }[]>();
    for (const e of walls) {
      const [v0, v1] = [dot(e.p, V.n), dot(e.q, V.n)];
      if (v0 > w === v1 > w) continue;
      const t = dot(e.p, V.u) + ((dot(e.q, V.u) - dot(e.p, V.u)) * (w - v0)) / (v1 - v0);
      hits.get(e.part)?.push({ t, e }) ?? hits.set(e.part, [{ t, e }]);
    }
    const spans = [...hits.values()].flatMap((l) => l.sort((x, y) => x.t - y.t).flatMap((x, i) => (i % 2 ? [[l[i - 1]!, x] as const] : [])));
    spans.sort((x, y) => x[0].t - y[0].t);
    const out: { a: Edge; b: Edge; to: number }[] = [];
    for (const [x, y] of spans) {
      const last = out[out.length - 1];
      if (last && x.t <= last.to + SAME) {
        if (y.t > last.to) (last.to = y.t), (last.b = y.e);
      } else out.push({ a: x.e, b: y.e, to: y.t });
    }
    return out.map((s) => [s.a, s.b]);
  };

  const caps = walls.filter((e) => e.cap);
  /** 벽 끝에서 d 떨어진 데의 양옆이 모두 건물 속인지: 바깥벽에 난 창의 옆이 아니다 */
  const indoors = (c: Edge, d: number): boolean => ([-WING, c.len + WING] as const).every((t) => !outside(c.p[0] + ((c.q[0] - c.p[0]) * t) / c.len + c.n[0] * d, c.p[1] + ((c.q[1] - c.p[1]) * t) / c.len + c.n[1] * d));
  /** 안쪽을 보는 벽의 끝들: 두 귀가 볼록하다 */
  const ends = new Map<number, Edge[]>();
  for (const e of walls) if (e.len <= THICK && dot(e.n, V.n) < -TILT && cross(e.beside[0]!.n, e.n) > 0.7 && cross(e.n, e.beside[1]!.n) > 0.7) ends.get(e.part)?.push(e) ?? ends.set(e.part, [e]);
  /** 벽 끝 c의 앞에 놓인 자리: 끝에서 떨어진 거리와, 끝을 따라간 거리 */
  const seat = (c: Edge, p: Readonly<P2>): P2 => {
    const v: P2 = [p[0] - c.p[0], p[1] - c.p[1]];
    return [dot(v, c.n), (v[0] * (c.q[0] - c.p[0]) + v[1] * (c.q[1] - c.p[1])) / c.len];
  };
  /** 벽 끝의 앞을 채운 선들이 그 끝에서 떨어진 가장 가까운 거리와 가장 먼 거리 */
  const filled = (c: Edge, list: readonly Seg[], most: number): P2 =>
    list.reduce<P2>((m, s) => {
      const on = s.map((p) => seat(c, p)).filter(([d, t]) => d > -SLIT && d < most + SLIT && t > -SLIT && t < c.len + SLIT);
      return on.reduce<P2>((x, [d]) => [Math.min(x[0], d), Math.max(x[1], d)], m);
    }, [Infinity, -Infinity]);
  /** 그 벽이 벽 끝에서 d 떨어진 데의 머리 위나 발밑에 있는지 */
  const above = (c: Edge, d: number): boolean => {
    const [x, y] = [middle(c)[0] + c.n[0] * d, middle(c)[1] + c.n[1] * d];
    return !!body(c.id)?.some((t) => {
      const side = [0, 2, 4].map((i) => (t[(i + 2) % 6]! - t[i]!) * (y - t[i + 1]!) - (t[(i + 3) % 6]! - t[i + 1]!) * (x - t[i]!));
      return side.every((v) => v >= 0) || side.every((v) => v <= 0);
    });
  };
  /** 벽 끝이 개구부의 옆인지: 맞은편에 짝인 끝이 있거나, 그 벽이나 창 · 문이 바로 앞에 이어진다 */
  const jamb = (c: Edge): boolean =>
    indoors(c, SLIT) &&
    (caps.some((f) => f !== c && facing(c, f) <= WIDE && !blocked(middle(c), middle(f), solid)) || above(c, 2 * SLIT) || filled(c, fillers, WING)[0] <= WING);

  const known = new Map<number, Leg[]>();
  /** 깊이 w의 뒷면에 닿은 벽들의 두 면 */
  const legs = (w: number): Leg[] => {
    const key = Math.round(w / SAME);
    let list = known.get(key);
    if (list) return list;
    const far = scan(w - DEEP);
    const [deep, parts] = [new Set(far.map(([x]) => x)), new Set(far.map(([x]) => x.part))];
    const at = (e: Edge, deep = w): number => {
      const [v0, v1] = [dot(e.p, V.n), dot(e.q, V.n)];
      return dot(e.p, V.u) + ((dot(e.q, V.u) - dot(e.p, V.u)) * (deep - v0)) / (v1 - v0);
    };
    const leg = (a: number, b: number, lost: boolean): Leg[] => (b > a && b - a <= THICK ? [{ a, b, lost }] : []);
    /** 이 벽의 안쪽 끝: 거기까지가 제 두께보다 길거나 개구부의 옆이다 */
    const foot = (part: number): Edge | undefined => ends.get(part)?.find((c) => ((long) => long > 0 && (long >= Math.max(WING, c.len) || jamb(c)))((w - dot(middle(c), V.n)) / -dot(c.n, V.n)));
    list = scan(w - IN).flatMap(([x, y]): Leg[] => {
      const own = deep.has(x) ? leg(at(x), at(y), x.bent || y.bent) : [];
      if (own.length) return own;
      if (x.bent || y.bent) return parts.has(x.part) ? leg(at(x), at(y), true) : [];
      // 끝에서 바깥벽까지 두 면을 늘인다. 바로 안쪽에 보이는 벽이 그 두 면 사이에 있어야 한다
      const [p, q] = [foot(x.part), foot(y.part)];
      if (!p || !q) return [];
      const faces = [...p.beside, ...q.beside];
      const near = (e: Edge): number => at(e, w - IN);
      const [lo, hi] = [faces.reduce((m, e) => (near(e) < near(m) ? e : m)), faces.reduce((m, e) => (near(e) > near(m) ? e : m))];
      return near(x) >= near(lo) - SAME && near(y) <= near(hi) + SAME ? leg(at(lo), at(hi), lo.bent || hi.bent) : [];
    });
    // 귀에 벽이 남지 않은 안벽: 문설주에서 뒷면까지
    for (const c of caps) {
      const slope = dot(c.n, V.n);
      const m = middle(c);
      const d = (w - dot(m, V.n)) / slope;
      if (!(slope > TILT && d > IN && d <= WIDE)) continue;
      const [stop, steps] = [d - IN / slope, Math.ceil(d / 0.1)];
      // 벽의 가운데와 두 면의 바로 안쪽이 모두 비어 있어야 한다
      const rays = [m, ...[SLIT / 2, c.len - SLIT / 2].map((v): P2 => [c.p[0] + ((c.q[0] - c.p[0]) * v) / c.len, c.p[1] + ((c.q[1] - c.p[1]) * v) / c.len])];
      if (stop <= SLIT || !indoors(c, d / 2) || rays.some((p) => blocked(p, [p[0] + c.n[0] * stop, p[1] + c.n[1] * stop], solid))) continue;
      const [near, reach] = filled(c, doors, d);
      const stub = caps.some((f) => f !== c && Math.abs(f.len - c.len) <= SLIT && Math.abs(facing(c, f) - d) <= IN);
      if (!stub && !(d >= DOOR && near <= WING && reach >= d - WING) && !Array.from({ length: steps }, (_, i) => SLIT / 2 + ((stop - SLIT / 2) * i) / Math.max(1, steps - 1)).every((v) => above(c, v))) continue;
      const [a, b] = [c.p, c.q].map((p) => dot(p, V.u) + (dot(c.n, V.u) * (w - dot(p, V.n))) / slope).sort((x, y) => x - y) as P2;
      if (b - a <= THICK) list.push({ a, b, lost: c.beside.some((e) => e.bent) });
    }
    known.set(key, list);
    return list;
  };
  const meets = (l: readonly Flat[], w: number, t: number): boolean => l.some((f) => Math.abs(f.w - w) <= 2 * SAME && t >= f.a - SAME && t <= f.b + SAME);
  /** 6 m보다 넓은 창은 틈으로 짝짓지 않는다: 벽의 두께 안에 창 · 문의 선이 그만큼 이어지면 뒷면이 이어진 것이다(83차) */
  const panes = fillers.map(([p, q]) => flat(p, q, -1)).filter((f) => f.b - f.a > DEEP).sort((x, y) => x.a - y.a);
  const pane = (w: number, top: number, t: number): boolean => {
    let [from, to] = [Infinity, -Infinity];
    for (const f of panes) {
      if (f.w < w - SLIT || f.w > top + SLIT) continue;
      if (f.a > to + WING) {
        if (to > t - WING) break;
        from = f.a;
      }
      to = Math.max(to, f.b);
    }
    return to - from > WIDE - 2 * WING && t > from - WING && t < to + WING;
  };
  const out: { t: number; run: Run }[] = [];
  const lost = new Set<number>();
  for (const run of runs) {
    if (!run.wall) continue;
    // 앞면에서 이어진 뒷면들: 벽을 여러 겹으로 따로 적은 파일은 겹 사이가 0.15 m 안이면 한 벽으로 본다
    const top = Math.min(run.wa, run.wb);
    const own: Flat[] = [{ a: run.a, b: run.b, w: top, part: -1 }];
    for (const b of backs.filter((x) => over(x, run) && x.w < top - SLIT && x.w > top - 1).sort((x, y) => y.w - x.w)) {
      const both = { a: Math.max(b.a, run.a), b: Math.min(b.b, run.b) };
      const face = (fronts.get(b.part) ?? []).reduce((m, f) => (f.w > b.w && f.w < m && over(f, both) ? f.w : m), Infinity);
      if (face < Infinity && own.some((o) => face >= o.w - 0.15 && over(o, both))) own.push(b);
    }
    own.shift();
    for (const w of new Set(own.map((o) => o.w)))
      for (const { a, b, lost: bent } of legs(w)) {
        // 양쪽에 모두 이 뒷면이 있어야 안벽이다(건물의 귀에서 꺾인 바깥벽은 한쪽에만 있다). 두 창 사이의 짧은 벽을 다 덮은 안벽이면 그 벽의 뒷면은 안벽의 속에 있다
        const [l, r] = [a - 0.01, b + 0.01].map((t) => (meets(own, w, t) ? 2 : meets(holes, w, t) || pane(w, top, t) ? 1 : 0)) as [number, number];
        if (!(l && r && (l + r > 2 || meets(own, w, (a + b) / 2)))) continue;
        if (bent) lost.add(Math.round((a + b) / 2 / SLIT));
        else for (const t of [a, b]) if (t > run.a + SAME && t < run.b - SAME) out.push({ t, run });
      }
  }
  return { legs: out, lost: lost.size };
}
