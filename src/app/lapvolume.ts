/**
 * 요소끼리 겹친 곳의 부피(57차 — 모델 워커가 처음 쓸 때 받는다. 부르는 곳은 src/worker/quantity.ts).
 *
 * - 겹친 형상을 만들지 않고 겉면에서 셈한다(발산 정리): 부피 = Σ 면의 넓이 × 원점에서 면까지의 거리 ÷ 3. 요소마다 겉면 삼각형이 다른 요소의 속에 든 넓이를 정확히 재므로,
 *   면·변이 맞닿거나 똑같이 겹친 요소에서도 불리언처럼 열리거나 실패하는 일이 없다
 * - 덮은 넓이: 삼각형의 평면으로 다른 요소를 자른 선분들을 (u, v)로 내려놓고 v로 훑는다. 선분의 끝과 만나는 점 사이에서는 폭이 직선으로 변해 가운데의 폭 × 높이가 곧 넓이다
 * - 이웃이 많은 삼각형(기둥·배관이 수천 개 지나는 슬래브)은 한 높이에 선분이 몇 안 남을 때까지 u로 반씩 나눠 훑는다. 나란한 것 1,000개를 한꺼번에 훑으면 셈이 세제곱으로 는다
 * - 요소마다 몇십 nm씩 다른 쪽으로 밀어 놓고 셈한다. 똑같은 자리의 두 면 가운데 어느 쪽이 속인지가 늘 하나로 정해진다(어긋남은 닿은 넓이 × 40 nm 아래)
 * - 한 번만 세기: 한 점에 요소 n개가 겹치면 n−1번 더 센 것이다. 짝마다의 부피를 더하고, 셋 넘게 겹친 곳에서 그만큼 더 뺀 것을 바로잡는다
 * - 줄(row)로 가르기(58차): 같은 줄의 요소만 놓고 한 번만 셀 때 빠지는 부피를 줄마다 따로 낸다. 한 점에 줄 g의 요소가 n_g개면 n−1 = Σ(n_g−1) + (든 줄의 수−1)이라,
 *   전체에서 줄마다의 것을 뺀 나머지가 곧 서로 다른 줄 사이에 겹친 부피다
 * - 재질 사이(Kin)로 가르기: 같은 재질끼리 먼저 하나로 묶고, 정할 수 없는 것, 다른 재질의 차례로 묶는다. 셋을 더하면 늘 전체다
 */
import { BoxTree, type Shape, type Soup, treeOf } from './clashgeom';

type V3 = [number, number, number];

/** 두 요소의 재질 사이: 0 같음 · 1 정할 수 없음 · 2 다름 */
export type Kin = 0 | 1 | 2;

/** 요소의 형상과, 그 좌표에 더하면 모두의 좌표(m)가 되는 자리 */
export interface Body {
  shape: Shape;
  at: Readonly<V3>;
}
export interface Laps {
  /** 재질 사이마다 한 번만 셀 때 빠지는 부피(m³)와 겹친 짝의 수 */
  volume: [number, number, number];
  pairs: [number, number, number];
  /** 줄마다 그 줄의 요소끼리 겹친 부피(m³)와 짝의 수. 겹친 것이 없는 줄은 없다 */
  rows: Map<number, { volume: number; pairs: number }>;
}

/** 겹친 곳의 평균 두께가 이보다 얇으면 맞닿은 것이다(m — 요소 안의 입체끼리 겹침을 보는 0.1 mm와 같다) */
const THIN = 1e-4;
/** 요소마다 미는 거리(m) */
const NUDGE = 2e-8;

/** 상자(여섯 수씩)를 1 µm와 크기의 백만분의 일만큼 넓힌 것 */
function widen(boxes: Float64Array): Float64Array {
  return boxes.map((x, i) => {
    const o = i - (i % 6);
    const pad = 1e-6 * (1 + Math.max(boxes[o + 3]! - boxes[o]!, boxes[o + 4]! - boxes[o + 1]!, boxes[o + 5]! - boxes[o + 2]!));
    return i - o < 3 ? x - pad : x + pad;
  });
}

/** 요소 n개(상자는 여섯 수씩 모두의 좌표)의 겹친 부피. body는 형상을 주고(만들지 못하면 null), kin은 재질 사이, progress는 0~1, row는 요소가 든 줄 */
export function* lapVolumes(n: number, boxes: Float64Array, body: (i: number) => Generator<void, Body | null>, kin: (a: number, b: number) => Kin, progress: (f: number) => void, row: (i: number) => number = () => 0): Generator<void, Laps> {
  // 상자는 형상과 따로 셈한 것이라 마지막 자리가 다르다. 맞닿은 요소를 이웃에서 빠뜨리면 셋이 맞닿은 면을 한쪽에서만 세므로, 좌표의 반올림보다 넉넉히 넓혀 고른다
  const wide = widen(boxes);
  const tree = yield* BoxTree.grow(n, wide);
  const box = (i: number): Float64Array => boxes.subarray(i * 6, i * 6 + 6);
  /** 짝마다의 부피와, 겹친 곳을 두른 넓이 */
  const pairs = new Map<number, { a: number; b: number; vol: number; skin: number; mid: V3 }>();
  const pairOf = (i: number, j: number): { vol: number; skin: number; mid: V3 } => {
    const [a, b] = i < j ? [i, j] : [j, i];
    let p = pairs.get(a * n + b);
    // 거리는 두 상자가 겹친 곳의 가운데에서 잰다: 넓이의 반올림이 거리만큼 커지지 않게
    if (!p) pairs.set(a * n + b, (p = { a, b, vol: 0, skin: 0, mid: [0, 1, 2].map((k) => (Math.max(box(a)[k]!, box(b)[k]!) + Math.min(box(a)[k + 3]!, box(b)[k + 3]!)) / 2) as V3 }));
    return p;
  };
  const volume: V3 = [0, 0, 0];
  const rows: Laps['rows'] = new Map();
  const inRow = (r: number, vol: number, pair: number): void => {
    const x = rows.get(r);
    if (!x) return void rows.set(r, { volume: vol, pairs: pair });
    x.volume += vol;
    x.pairs += pair;
  };
  const nudge = (i: number, k: number): number => NUDGE * ((((i + 1) * [0.7548776662, 0.5698402909, 0.4301597091][k]!) % 1) - 0.5);
  const work = { n: 0 };
  // 가까운 요소끼리 이어서 보면 형상을 덜 다시 만든다
  for (let s = 0; s < n; s++) {
    const i = tree.order[s]!;
    progress(s / n);
    if ((work.n += 1000) > STEP) yield void (work.n = 0);
    const near = tree.hits(wide.subarray(i * 6, i * 6 + 6)).filter((j) => j !== i);
    if (!near.length) continue;
    const own = yield* body(i);
    if (!own) continue;
    const others: Other[] = [];
    for (const j of near) {
      const b = yield* body(j);
      if (!b) continue;
      const by = [0, 1, 2].map((k) => b.at[k]! - own.at[k]! + (nudge(j, k) - nudge(i, k))) as V3;
      for (const solid of b.shape.solids) others.push({ id: j, solid, tree: yield* treeOf(solid), by });
    }
    const memo = new Map<string, [m: number, jump: V3, mine: number][]>();
    /** 넓이 하나(du·dv)를 덮은 요소들 cover에 나눠 적는다. N은 바깥 법선(길이는 넓이의 두 배), a는 면 위의 점 */
    const add = (area: number, cover: number[], N: V3, a: V3, k: number): void => {
      const w = area / Math.abs(N[k]!);
      const lever = (mid: Readonly<V3>): number => (N[0] * (a[0] + own.at[0] - mid[0]) + N[1] * (a[1] + own.at[1] - mid[1]) + N[2] * (a[2] + own.at[2] - mid[2])) / 3;
      const skin = Math.hypot(...N) * w;
      for (const j of cover) {
        const p = pairOf(i, j);
        p.vol += lever(p.mid) * w;
        p.skin += skin;
      }
      if (cover.length < 2) return;
      const key = String(cover);
      let jumps = memo.get(key);
      if (!jumps) memo.set(key, (jumps = overcount([...cover, i], i, kin, row)));
      for (const [m, jump, mine] of jumps) {
        const b = box(m);
        const v = lever([(b[0]! + b[3]!) / 2, (b[1]! + b[4]!) / 2, (b[2]! + b[5]!) / 2]) * w;
        for (let l = 0; l < 3; l++) volume[l]! += jump[l]! * v;
        if (mine) inRow(row(i), mine * v, 0);
      }
    };
    const reach = new Float64Array(others.length * 6);
    others.forEach(({ solid, by }, o) => solid.box.forEach((x, k) => (reach[o * 6 + k] = x + by[k % 3]!)));
    const about = yield* BoxTree.grow(others.length, widen(reach));
    for (const solid of own.shape.solids) yield* faces(solid, others, about, work, add);
  }
  const count: V3 = [0, 0, 0];
  for (const p of pairs.values()) {
    // 맞닿은 두 면은 좌표의 반올림만큼 겹친다: 겹친 것으로 세지 않는다
    if (2 * p.vol <= THIN * p.skin) continue;
    const l = kin(p.a, p.b);
    volume[l]! += p.vol;
    count[l]!++;
    if (row(p.a) === row(p.b)) inRow(row(p.a), p.vol, 1);
  }
  return { volume: volume.map((v) => Math.max(0, v)) as V3, pairs: count, rows };
}

/**
 * 요소들이 한 점에 겹칠 때 재질 사이마다 (묶여서 줄어든 수 − 겹친 짝의 수): 셋 넘게 겹칠 때만 0이 아니다. 이 수를 번호가 작은 요소부터 하나씩 더해 가며 늘어난 몫으로 나눠 낸다.
 * 요소 m의 몫은 m의 속에만 있어 거리를 m의 가운데에서 잴 수 있다
 */
function excess(ids: readonly number[], kin: (a: number, b: number) => Kin): Map<number, V3> {
  /** 재질 사이가 l까지인 것을 묶은 무리 */
  const up = [0, 1, 2].map(() => ids.map((_, i) => i));
  const root = (l: number, i: number): number => {
    const to = up[l]!;
    while (to[i] !== i) i = to[i] = to[to[i]!]!;
    return i;
  };
  return new Map(
    ids.map((m, i): [number, V3] => {
      const out: V3 = [0, 0, 0];
      /** 새 요소가 이어 붙인 무리의 수 */
      const joined = [0, 0, 0];
      for (let j = 0; j < i; j++) {
        const k = kin(m, ids[j]!);
        out[k]!--;
        for (let l = k; l < 3; l++) {
          const [a, b] = [root(l, i), root(l, j)];
          if (a !== b) joined[l]!++;
          up[l]![a] = b;
        }
      }
      return [m, out.map((v, l) => v + joined[l]! - (joined[l - 1] ?? 0)) as V3];
    }),
  );
}

/** 같은 줄의 요소만 볼 때 k째(0부터) 요소의 몫: 앞의 k개와 짝을 짓지만 한 번만 줄어든다 */
const alone = (k: number): number => (k > 1 ? 1 - k : 0);

/** 요소 i의 면을 넘어 밖으로 나갈 때 위의 수가 줄어드는 만큼을 요소마다의 몫으로. all은 그 자리를 덮은 요소들과 i. mine은 i와 같은 줄의 요소만 볼 때의 것(다른 줄은 i가 빠져도 그대로다) */
function overcount(all: number[], i: number, kin: (a: number, b: number) => Kin, row: (i: number) => number): [m: number, jump: V3, mine: number][] {
  const sorted = [...all].sort((a, b) => a - b);
  const [inside, outside] = [excess(sorted, kin), excess(sorted.filter((m) => m !== i), kin)];
  const near = new Map(sorted.filter((m) => row(m) === row(i)).map((m, k) => [m, k]));
  const at = near.get(i)!;
  const mine = (m: number): number => {
    const k = near.get(m);
    return k === undefined || k < at ? 0 : k === at ? alone(k) : alone(k) - alone(k - 1);
  };
  return sorted.map((m): [number, V3, number] => [m, inside.get(m)!.map((v, l) => v - (outside.get(m)?.[l] ?? 0)) as V3, mine(m)]).filter(([, j, own]) => own || j.some((v) => v));
}

interface Other {
  id: number;
  solid: Soup;
  tree: BoxTree;
  /** 그 입체의 좌표에 더하면 보는 요소의 좌표가 되는 자리 */
  by: V3;
}
/** 평면에서 자른 선분: v가 lo~hi인 동안 u는 at + slope · (v − lo). turn은 u가 커지는 쪽으로 지날 때 속으로 들어가면 1, 나오면 −1 */
interface Line {
  lo: number;
  hi: number;
  at: number;
  slope: number;
  turn: 1 | -1;
  id: number;
}
type Add = (area: number, cover: number[], N: V3, a: V3, k: number) => void;

/** 한 걸음(쉬는 곳 사이)에 보는 선분의 수 */
const STEP = 20_000;
/** 한 높이에 걸리는 선분이 고르게 이보다 많으면 u로 반을 나눠 본다 */
const MANY = 16;

/** 입체의 삼각형마다 다른 입체들(그 상자의 나무 about)이 덮은 넓이를 add로 낸다 */
function* faces(s: Soup, others: readonly Other[], about: BoxTree, work: { n: number }, add: Add): Generator<void, void> {
  const { P } = s;
  for (let o = 0; o < P.length; o += 9) {
    if ((work.n += 80) > STEP) yield void (work.n = 0);
    const T = [0, 3, 6].map((e): V3 => [P[o + e]!, P[o + e + 1]!, P[o + e + 2]!]) as [V3, V3, V3];
    const [a, b, c] = T;
    const [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const N: V3 = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const k = Math.abs(N[0]) >= Math.abs(N[1]) && Math.abs(N[0]) >= Math.abs(N[2]) ? 0 : Math.abs(N[1]) >= Math.abs(N[2]) ? 1 : 2;
    if (!N[k]) continue;
    const [u, v] = [(k + 1) % 3, (k + 2) % 3];
    const sheets: Line[][] = [];
    // 상자가 떨어져 있으면 이 삼각형을 덮지 못한다
    for (const q of about.hits([...[0, 1, 2].map((x) => Math.min(a[x]!, b[x]!, c[x]!)), ...[0, 1, 2].map((x) => Math.max(a[x]!, b[x]!, c[x]!))])) {
      const lines = section(others[q]!, T, N, k, u, v);
      if (lines.length) sheets.push(lines);
      if ((work.n += lines.length + 20) > STEP) yield void (work.n = 0);
    }
    if (sheets.length)
      yield* halves(
        T.map((p): P2 => [p[u]!, p[v]!]) as [P2, P2, P2],
        [-Infinity, Infinity],
        sheets,
        Infinity,
        3,
        work,
        (area, cover) => add(area, cover, N, a, k),
      );
  }
}

type P2 = [number, number];
type Cover = (area: number, cover: number[]) => void;

/** 삼각형에서 u가 창 안에 든 곳을 훑는다. 한 높이에 걸리는 선분이 많으면 창을 반으로 나눈다. crowd는 나누기 전의 그 수, spare는 나눠도 줄지 않을 때 더 나눠 볼 횟수 */
function* halves(T: readonly [P2, P2, P2], window: P2, sheets: readonly Line[][], crowd: number, spare: number, work: { n: number }, add: Cover): Generator<void, void> {
  const u0 = Math.max(window[0], Math.min(T[0][0], T[1][0], T[2][0]));
  const u1 = Math.min(window[1], Math.max(T[0][0], T[1][0], T[2][0]));
  /** 창 안에 든 꼭짓점과, 변이 창의 가장자리를 지나는 자리의 높이 */
  const stops: number[] = [];
  T.forEach((p, e) => {
    const q = T[(e + 1) % 3]!;
    if (p[0] >= u0 && p[0] <= u1) stops.push(p[1]);
    for (const w of [u0, u1]) if (p[0] < w !== q[0] < w) stops.push(p[1] + ((q[1] - p[1]) * (w - p[0])) / (q[0] - p[0]));
  });
  const [v0, v1] = [Math.min(...stops), Math.max(...stops)];
  if (!(u1 > u0 && v1 > v0)) return;
  const here: Line[][] = [];
  let long = 0;
  for (const lines of sheets) {
    if ((work.n += lines.length) > STEP) yield void (work.n = 0);
    const left = within(lines, [u0, v0, u1, v1]);
    if (!left.length) continue;
    here.push(left);
    for (const l of left) long += Math.min(l.hi, v1) - Math.max(l.lo, v0);
  }
  if (!here.length) return;
  const now = long / (v1 - v0);
  const more = now < crowd * 0.9 ? 3 : spare - 1;
  if (now <= MANY || more < 0) return yield* sweep(T, [u0, u1], stops, here.flat(), work, add);
  const mid = (u0 + u1) / 2;
  yield* halves(T, [u0, mid], here, now, more, work, add);
  yield* halves(T, [mid, u1], here, now, more, work, add);
}

/**
 * 한 입체를 자른 선분 가운데 상자에서 볼 것. 상자를 지나는 선분이 없으면 통째로 속이거나 밖이다: 속이면 왼쪽에 선 선분 하나로 줄인다.
 * 가로로 누운 선분은 담아 두지 않으므로, 왼쪽 선분의 끝이 다른 선분의 끝과 맞물리지 않으면 그 높이로 상자를 지나는 것이 있다고 본다
 */
function within(lines: readonly Line[], [u0, v0, u1, v1]: readonly [number, number, number, number]): Line[] {
  let deep = 0;
  let cut = false;
  const ends = new Map<number, number>();
  const end = (y: number, turn: number): void => void ends.set(y, (ends.get(y) ?? 0) + turn);
  const out = lines.filter((l) => {
    if (l.hi <= v0 || l.lo >= v1) return false;
    const [p, q] = [l.at + l.slope * (Math.max(l.lo, v0) - l.lo), l.at + l.slope * (Math.min(l.hi, v1) - l.lo)];
    if (p > u1 && q > u1) return false;
    if (p >= u0 || q >= u0) cut = true;
    else if (!cut) {
      if (l.lo > v0) end(l.lo, l.turn);
      else deep += l.turn;
      if (l.hi < v1) end(l.hi, -l.turn);
    }
    return true;
  });
  if (!cut) for (const x of ends.values()) if (x) cut = true;
  return cut ? out : deep > 0 ? [{ lo: v0, hi: v1, at: u0 - 1, slope: 0, turn: 1, id: lines[0]!.id }] : [];
}

/** 삼각형 T의 평면으로 q를 자른 선분 가운데 T의 v 범위에 들고 T보다 오른쪽이 아닌 것 */
function section(q: Other, T: readonly V3[], N: V3, k: number, u: number, v: number): Line[] {
  const out: Line[] = [];
  const { P } = q.solid;
  const [a] = T as [V3];
  const reach = [-Infinity, -Infinity, -Infinity, Infinity, Infinity, Infinity];
  reach[v] = Math.min(T[0]![v]!, T[1]![v]!, T[2]![v]!) - q.by[v]!;
  reach[v + 3] = Math.max(T[0]![v]!, T[1]![v]!, T[2]![v]!) - q.by[v]!;
  reach[u] = q.solid.box[u]!;
  reach[u + 3] = Math.max(T[0]![u]!, T[1]![u]!, T[2]![u]!) - q.by[u]!;
  // 평면이 그 (u, v) 안에서 지나는 곳만(먼 자리의 반올림보다 넉넉히 1 µm)
  const at = [reach[u]!, reach[u + 3]!].flatMap((x) => [reach[v]!, reach[v + 3]!].map((y) => a[k]! - q.by[k]! - (N[u]! * (x + q.by[u]! - a[u]!) + N[v]! * (y + q.by[v]! - a[v]!)) / N[k]!));
  reach[k] = Math.min(...at) - 1e-6;
  reach[k + 3] = Math.max(...at) + 1e-6;
  const side = (o: number): number => N[0] * (P[o]! + q.by[0] - a[0]) + N[1] * (P[o + 1]! + q.by[1] - a[1]) + N[2] * (P[o + 2]! + q.by[2] - a[2]);
  for (const t of q.tree.hits(reach)) {
    const o = t * 9;
    const s = [side(o), side(o + 3), side(o + 6)];
    const up = s.map((x) => x > 0);
    if (up[0] === up[1] && up[1] === up[2]) continue;
    const [from, to]: [number, number][] = [[0, 0], [0, 0]];
    for (let e = 0; e < 3; e++) {
      const f = (e + 1) % 3;
      if (up[e] === up[f]) continue;
      // 변을 함께 쓰는 두 삼각형이 같은 점을 얻게, 늘 아래쪽 끝에서 위쪽 끝으로 셈한다
      const [lo, hi] = up[f] ? [e, f] : [f, e];
      const w = s[lo]! / (s[lo]! - s[hi]!);
      const end = up[f] ? to : from;
      end[0] = P[o + lo * 3 + u]! + w * (P[o + hi * 3 + u]! - P[o + lo * 3 + u]!) + q.by[u]!;
      end[1] = P[o + lo * 3 + v]! + w * (P[o + hi * 3 + v]! - P[o + lo * 3 + v]!) + q.by[v]!;
    }
    if (from[1] === to[1]) continue;
    const rising = to[1] > from[1];
    const [p, r] = rising ? [from, to] : [to, from];
    out.push({ lo: p[1], hi: r[1], at: p[0], slope: (r[0] - p[0]) / (r[1] - p[1]), turn: rising === N[k]! > 0 ? -1 : 1, id: q.id });
  }
  return out;
}

/** 삼각형의 창 안을 v로 훑으며, 같은 요소들이 덮은 조각의 넓이(du·dv)를 낸다 */
function* sweep(T: readonly P2[], [u0, u1]: P2, stops: number[], lines: Line[], work: { n: number }, add: Cover): Generator<void, void> {
  const [a, b, c] = [...T].sort((p, q) => p[1] - q[1]) as [P2, P2, P2];
  const along = (p: P2, q: P2, y: number): number => (q[1] === p[1] ? p[0] : p[0] + ((q[0] - p[0]) * (y - p[1])) / (q[1] - p[1]));
  const clamp = (x: number): number => Math.min(Math.max(x, u0), u1);
  const [low, high] = [Math.min(...stops), Math.max(...stops)];
  for (const l of lines) for (const y of [l.lo, l.hi]) if (y > low && y < high) stops.push(y);
  const ys = Float64Array.from(stops).sort();
  lines.sort((p, q) => p.lo - q.lo);
  let next = 0;
  let live: Line[] = [];
  for (let s = 0; s + 1 < ys.length; s++) {
    const [y0, y1] = [ys[s]!, ys[s + 1]!];
    if (!(y1 > y0)) continue;
    if ((work.n += live.length + 4) > STEP) yield void (work.n = 0);
    live = live.filter((l) => l.hi > y0);
    while (next < lines.length && lines[next]!.lo <= y0) {
      const l = lines[next++]!;
      if (l.hi > y0) live.push(l);
    }
    const short: [P2, P2] = y0 < b[1] ? [a, b] : [b, c];
    const [long0, long1, short0, short1] = [along(a, c, y0), along(a, c, y1), along(...short, y0), along(...short, y1)];
    const [L0, L1, R0, R1] = (long0 + long1 < short0 + short1 ? [long0, long1, short0, short1] : [short0, short1, long0, long1]).map(clamp) as [number, number, number, number];
    if (!(R0 > L0 || R1 > L1)) continue;
    /** 왼쪽 밖에서 이미 들어간 요소들의 겹 */
    const base = new Map<number, number>();
    /** 삼각형 안을 지나는 선분: 두 끝의 u */
    const inner: { p: number; q: number; turn: number; id: number }[] = [];
    for (const l of live) {
      const [p, q] = [l.at + l.slope * (y0 - l.lo), l.at + l.slope * (y1 - l.lo)];
      if (p <= L0 && q <= L1) base.set(l.id, (base.get(l.id) ?? 0) + l.turn);
      else if (p < R0 || q < R1) inner.push({ p, q, turn: l.turn, id: l.id });
    }
    const cover = (m: ReadonlyMap<number, number>): number[] => [...m].flatMap(([id, x]) => (x > 0 ? [id] : [])).sort((x, y) => x - y);
    if (!inner.length) {
      const on = cover(base);
      if (on.length) add(((R0 - L0 + R1 - L1) / 2) * (y1 - y0), on);
      continue;
    }
    // 두 끝 사이에서 선분끼리나 삼각형의 변과 엇갈리면 그 자리에서 다시 나눈다
    const cuts = [0, 1];
    // 아래 끝의 차례로 놓고 위 끝의 차례로 끼워 넣으며 옮긴다: 서로 자리를 바꾼 짝이 엇갈린 짝이다
    const all = [...inner, { p: L0, q: L1 }, { p: R0, q: R1 }].sort((x, y) => x.p - y.p || x.q - y.q);
    for (let i = 1; i < all.length; i++) {
      const x = all[i]!;
      let j = i;
      for (; j && all[j - 1]!.q > x.q; j--) {
        const y = (all[j] = all[j - 1]!);
        if (x.p > y.p) cuts.push((x.p - y.p) / (x.p - y.p - (x.q - y.q)));
      }
      all[j] = x;
    }
    cuts.sort((x, y) => x - y);
    for (let i = 0; i + 1 < cuts.length; i++) {
      const [w, tall] = [(cuts[i]! + cuts[i + 1]!) / 2, (cuts[i + 1]! - cuts[i]!) * (y1 - y0)];
      if (!(tall > 0)) continue;
      const mix = (p: number, q: number): number => p + (q - p) * w;
      const [L, R] = [mix(L0, L1), mix(R0, R1)];
      const now = new Map(base);
      let at = L;
      for (const x of inner.map((l) => ({ u: mix(l.p, l.q), l })).sort((p, q) => p.u - q.u)) {
        const to = Math.min(Math.max(x.u, L), R);
        if (to > at) {
          const on = cover(now);
          if (on.length) add((to - at) * tall, on);
          at = to;
        }
        now.set(x.l.id, (now.get(x.l.id) ?? 0) + x.l.turn);
      }
      const on = cover(now);
      if (R > at && on.length) add((R - at) * tall, on);
    }
  }
}
