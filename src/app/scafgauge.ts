/**
 * 비계의 두 줄을 놓는 도형의 셈(131차, 순수 — DOM 없음): 둘레를 곧게 펴고, 거기서 떨어진 바깥 줄과 안쪽 줄을 내고, 딛고 설 수 없는 데를 빼고, 간격대로 나눈다. 좌표는 장면의 m. 무엇을 비키는지와 높이는 scafjobs.ts.
 *
 * - 둘레는 속이 왼쪽인 고리다(건물은 반시계, 안마당은 시계 방향). 바깥은 나아가는 쪽의 오른쪽이다
 * - 펴기: 나란한 두 변 사이의 들쭉날쭉이 넣은 값 안이면 가장 나온 줄로 편다. 한 줄에 모인 것들 사이의 차이도 그 값을 넘지 않는다(톱니가 줄줄이 밀려 나가지 않는다). 넣지 않아도 10 cm까지는 편다
 * - 바깥 줄은 편 둘레를 (떨어지는 거리 + 폭)만큼 넓힌 것의 테두리이고, 안쪽 줄은 거기서 폭만큼 들어온 것이다. 그래서 두 줄을 놓을 수 없는 좁은 홈과 두 동의 사이는 메워져 그 입구를 곧게 지나간다: 그 속의 면은 비계가 닿지 않는 데로 따로 준다(hidden)
 * - 귀: 나온 귀에서는 바깥 줄이 폭 × tan(꺾인 각 ÷ 2)만큼 길고 들어간 귀에서는 안쪽 줄이 그만큼 길다. 두 줄이 다 있는 데를 간격대로 나누고, 그 끝마다 안팎의 기둥이 선다. 직각의 귀에서는 두 면의 끝이 기둥 하나를 함께 쓰고 귀에 하나가 더 서므로 기둥은 넷이고, 칸의 수에서 센 것과 같다
 * - 짧은 변이 조금씩 꺾여 이어진 것은 휜 면 하나로 보아 귀를 두지 않는다. 안팎 가운데 긴 줄이 간격을 넘지 않게 나눈다
 * - 결정(2027-01-02): 10 cm, 귀로 보는 꺾임 30°, 나란한 것으로 보는 0.3°는 스스로 정했다
 * - 일의 양: 고리마다 변의 수의 제곱(펴기), 변마다 떨어진 둘레의 변의 수
 */
import { Cover, loopsIn, outlineOf, segsOf, type Segs } from './planarea';
import type { Paced } from './plancut';

export type P2 = [number, number];
/** 둘레의 변 하나. turn은 앞의 변에서 꺾인 각(왼쪽이 더하기 = 나온 귀), soft면 귀가 아니라 휜 면의 마디다 */
export interface Side {
  ring: number;
  a: P2;
  b: P2;
  u: P2;
  /** 바깥 */
  n: P2;
  l: number;
  turn: number;
  soft: boolean;
  /** 앞과 뒤의 변 */
  before: number;
  after: number;
  /** 안마당의 변 */
  hole: boolean;
}
/** 넣지 않아도 펴는 들쭉날쭉(m) */
export const ROUGH = 0.1;
/** 귀로 보는 꺾임, 나란한 것으로 보는 꺾임 */
const CORNER = Math.PI / 6;
const PARALLEL = Math.sin((0.3 * Math.PI) / 180);
/** 줄의 바로 바깥을 보는 거리와, 무시하는 짧은 토막(m) */
const EPS = 1e-3;
const BIT = 0.02;
/** 서지 못하는 데에 잘리고 남은 토막이 이보다 짧으면 세우지 않는다(m): 벽과 벽의 실틈을 잇느라 디딜 데를 30 mm 넓힌 몫이 양 끝에서 만들 수 있는 것이다 */
const CRUMB = 0.08;
/** 간격으로 꼭 나누어떨어지는 길이가 좌표의 반올림(0.1 mm) 때문에 한 칸 늘지 않게 보는 차이(m) */
export const EVEN = 1e-3;

const sub = (a: Readonly<P2>, b: Readonly<P2>): P2 => [a[0] - b[0], a[1] - b[1]];
const dot = (a: Readonly<P2>, b: Readonly<P2>): number => a[0] * b[0] + a[1] * b[1];
const cross = (a: Readonly<P2>, b: Readonly<P2>): number => a[0] * b[1] - a[1] * b[0];
export const on = (o: Readonly<P2>, u: Readonly<P2>, s: number, n?: Readonly<P2>, t = 0): P2 => [o[0] + u[0] * s + (n ? n[0] * t : 0), o[1] + u[1] * s + (n ? n[1] * t : 0)];
const wayOf = (a: Readonly<P2>, b: Readonly<P2>): { u: P2; l: number } => ((d, l) => ({ u: [d[0] / (l || 1), d[1] / (l || 1)] as P2, l }))(sub(b, a), Math.hypot(b[0] - a[0], b[1] - a[1]));

/** 점이 고리의 안인지 */
export function inRing(ring: readonly Readonly<P2>[], [x, y]: Readonly<P2>): boolean {
  let odd = false;
  ring.forEach((a, i) => ((b) => a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0] && (odd = !odd))(ring[(i + 1) % ring.length]!));
  return odd;
}
/** 고리 하나의 들쭉날쭉을 바깥으로 편다 */
export function evened(ring: readonly P2[], jog: number): P2[] {
  type Edge = { a: P2; b: P2; /** 바깥으로 잰 것들의 가장 안쪽(제 축에서) */ low: number; u: P2 };
  let edges: Edge[] = ring.flatMap((a, i): Edge[] => ((b) => ((w) => (w.l > 1e-6 ? [{ a, b, u: w.u, low: dot([w.u[1], 0 - w.u[0]], a) }] : []))(wayOf(a, b)))(ring[(i + 1) % ring.length]!));
  // 꼭 넣은 값만큼 나온 것도 편다: 그림자의 점은 0.1 mm로 반올림된다
  const most = jog + 2e-3;
  for (let again = true; again && edges.length > 4; ) {
    again = false;
    for (let i = 0; i < edges.length && !again; i++) {
      const first = edges[i]!;
      const n: P2 = [first.u[1], 0 - first.u[0]];
      const base = dot(n, first.a);
      let [high, low] = [base, first.low];
      for (let k = 1; k < edges.length - 1; k++) {
        const e = edges[(i + k) % edges.length]!;
        const c = dot(n, e.a);
        [high, low] = [Math.max(high, c), Math.min(low, c)];
        if (high - low > most) break;
        if (Math.abs(cross(first.u, e.u)) > PARALLEL || dot(first.u, e.u) < 0) continue;
        // 되짚어 간 것(좁은 틈)은 펴지 않는다: 앞으로 나아간 것만
        const end = dot(n, e.b);
        [high, low] = [Math.max(high, end), Math.min(low, e.low, end)];
        if (high - low > most) break;
        if (dot(first.u, sub(e.b, first.a)) <= 0) continue;
        const rest = edges.length - k - 1;
        if (rest < 2) break;
        const [prev, next] = [edges[(i - 1 + edges.length) % edges.length]!, edges[(i + k + 1) % edges.length]!];
        const long = wayOf(first.a, first.b).l >= wayOf(e.a, e.b).l ? first : e;
        // 긴 쪽의 방향으로, 가장 나온 점을 지나게
        const m: P2 = [long.u[1], 0 - long.u[0]];
        let far = -Infinity;
        for (let j = 0; j <= k; j++) ((x) => (far = Math.max(far, dot(m, x.a), dot(m, x.b))))(edges[(i + j) % edges.length]!);
        const meet = (o: Edge, was: P2): P2 => {
          const d = cross(long.u, o.u);
          const foot: P2 = on(was, m, far - dot(m, was));
          if (Math.abs(d) < 0.035) return foot;
          // 이웃한 변의 줄과 만나는 데
          const t = (far - dot(m, o.a)) / dot(m, o.u);
          return on(o.a, o.u, t);
        };
        const made: Edge = { a: meet(prev, first.a), b: meet(next, e.b), u: long.u, low: Math.min(low, far) };
        if (dot(long.u, sub(made.b, made.a)) <= 1e-6) continue;
        prev.b = made.a;
        next.a = made.b;
        const gone = new Set(Array.from({ length: k + 1 }, (_, j) => (i + j) % edges.length));
        const list = [...edges.keys()].flatMap((j): Edge[] => (j === i ? [made] : gone.has(j) ? [] : [edges[j]!]));
        // 이웃한 변이 다 먹혔으면 없앤다
        edges = list.filter((x) => dot(x.u, sub(x.b, x.a)) > 1e-5);
        edges.forEach((x, j) => (edges[(j + 1) % edges.length]!.a = x.b));
        again = true;
        break;
      }
    }
  }
  return edges.map((e) => e.a);
}

export const pointsOf = (loop: readonly number[]): P2[] => Array.from({ length: loop.length / 2 }, (_, i): P2 => [loop[i * 2]!, loop[i * 2 + 1]!]);
/** 고리들의 변들. bay는 기둥의 간격: 그보다 짧은 변이 조금 꺾여 이어지면 휜 면이다 */
export function sidesOf(rings: readonly (readonly P2[])[], bay: number): Side[] {
  const out: Side[] = [];
  rings.forEach((p, ring) => {
    const first = out.length;
    const hole = p.reduce((s, a, i) => s + cross(a, p[(i + 1) % p.length]!), 0) < 0;
    p.forEach((a, i) => ((b) => out.push({ ring, a, b, ...((w) => ({ u: w.u, n: [w.u[1], 0 - w.u[0]] as P2, l: w.l }))(wayOf(a, b)), turn: 0, soft: false, before: first + ((i - 1 + p.length) % p.length), after: first + ((i + 1) % p.length), hole }))(p[(i + 1) % p.length]!));
    for (let i = first; i < out.length; i++) ((s, was) => {
      s.turn = Math.atan2(cross(was.u, s.u), dot(was.u, s.u));
      s.soft = Math.abs(s.turn) < CORNER && (Math.min(s.l, was.l) < bay || Math.abs(s.turn) < Math.PI / 180);
    })(out[i]!, out[out[i]!.before]!);
  });
  return out;
}
const extOf = (turn: number, d: number): number => d * Math.tan(Math.max(-2.6, Math.min(2.6, turn)) / 2);

/** 둘레를 바깥으로 d만큼 넓힌 것. 셈하지 못하면 null */
export function* grown(sides: readonly Side[], d: number): Paced<Segs | null> {
  const all: Segs = sides.flatMap((s) => [...s.a, ...s.b]);
  if (!(d > 0)) return all;
  for (const s of sides) {
    segsOf([...s.a, ...on(s.a, s.n, d), ...on(s.b, s.n, d), ...s.b], all);
    if (s.turn <= 1e-9) continue;
    // 나온 귀: 앞 면의 줄과 이 면의 줄이 만나는 데까지
    const was = sides[s.before]!;
    const e = extOf(s.turn, d);
    segsOf([...s.a, ...on(s.a, was.n, d), ...on(on(s.a, was.n, d), was.u, e), ...on(on(s.a, s.n, d), s.u, 0 - e), ...on(s.a, s.n, d)], all);
  }
  return yield* outlineOf([all], (has) => has(0));
}

type Span = [number, number];
const less = (from: readonly Span[], cuts: readonly Span[]): Span[] => cuts.reduce<Span[]>((l, [p, q]) => l.flatMap(([a, b]): Span[] => (q <= a || p >= b ? [[a, b]] : [...(p > a ? [[a, p] as Span] : []), ...(q < b ? [[q, b] as Span] : [])])), [...from]);

/** 둘레의 면 가운데 비계가 앞에 서지 않는 데(좁은 홈과 두 동의 사이): 면에서 d만큼 나간 자리가 넓힌 것의 속인 범위 */
export function hidden(sides: readonly Side[], d: number, outer: Segs): { side: number; from: number; to: number }[] {
  const region = new Cover(outer);
  return sides.flatMap((s, side) => {
    const o = on(s.a, s.n, d + EPS);
    // 들어간 귀의 곁은 이웃한 면의 비계가 선다
    const [from, to] = [Math.max(0, 0 - extOf(s.turn, d)), Math.min(s.l, s.l + extOf(sides[s.after]!.turn, d))];
    if (to - from <= BIT) return s.l > BIT ? [{ side, from: 0, to: s.l }] : [];
    const at = [from + EPS, to - EPS];
    for (let i = 0; i + 3 < outer.length; i += 4) {
      const [p, q] = [sub([outer[i]!, outer[i + 1]!], o), sub([outer[i + 2]!, outer[i + 3]!], o)];
      const [tp, tq] = [dot(p, s.n), dot(q, s.n)];
      if (tp > 0 === tq > 0) continue;
      const k = ((a, b) => a + ((b - a) * tp) / (tp - tq))(dot(p, s.u), dot(q, s.u));
      if (k > at[0]! && k < at[1]!) at.push(k);
    }
    at.sort((a, b) => a - b);
    // 들어간 귀까지 비었으면 그 귀의 곁도 비었다
    return at.slice(1).flatMap((b, i) => ((a) => (b - a > BIT && region.has(...on(o, s.u, (a + b) / 2)) ? [{ side, from: i ? a : 0, to: i === at.length - 2 ? s.l : b }] : []))(at[i]!));
  });
}

/** 두 줄을 놓는 토막: 바깥 줄의 변(sides는 바깥 줄의 것이다)의 축에서 안쪽 줄과 바깥 줄의 범위. ends는 변의 끝(귀나 마디)에 닿았는지 */
export interface Stretch {
  side: number;
  from: number;
  to: number;
  inner: Span;
  outer: Span;
  ends: [boolean, boolean];
}
/**
 * 바깥 줄의 변마다 두 줄을 놓는 토막들. bad는 딛고 설 수 없는 범위를 준다. stubs는 두 줄이 다 있는 데가 없을 만큼 짧은 변이다(길이는 앞 줄기의 것으로 센다)
 */
export function* stretches(sides: readonly Side[], deep: number, bad?: (s: Side, span: Span) => Paced<Span[]>): Paced<{ ok: Stretch[]; not: { side: number; from: number; to: number }[]; stubs: number[] }> {
  const ok: Stretch[] = [];
  const not: { side: number; from: number; to: number }[] = [];
  const stubs: number[] = [];
  for (const [side, s] of sides.entries()) {
    yield;
    const next = sides[s.after]!;
    const [i0, i1] = [extOf(s.turn, deep), s.l - extOf(next.turn, deep)];
    // 귀에서는 두 줄이 다 있는 데까지, 휜 면의 마디에서는 저마다의 마디까지
    const from = s.soft ? Math.min(i0, 0) : Math.max(i0, 0);
    const to = next.soft ? Math.max(i1, s.l) : Math.min(i1, s.l);
    if (to - from <= BIT) {
      stubs.push(side);
      continue;
    }
    const cuts = (bad ? yield* bad(s, [from, to]) : []).filter(([a, b]) => b - a > BIT);
    const stand = less([[from, to]], cuts).filter(([a, b]) => b - a > (a <= from + 1e-9 && b >= to - 1e-9 ? BIT : CRUMB));
    for (const [a, b] of less([[from, to]], stand)) not.push({ side, from: a, to: b });
    for (const [a, b] of stand) {
      const ends: [boolean, boolean] = [a <= from + 1e-9, b >= to - 1e-9];
      const row = (lo: number, hi: number): Span => [ends[0] && s.soft ? lo : a, ends[1] && next.soft ? hi : b];
      ok.push({ side, from: a, to: b, inner: row(i0, i1), outer: row(0, s.l), ends });
    }
  }
  return { ok, not, stubs };
}

/** 이어진 비계 한 줄기: 간격대로 나눈 칸들. 귀에서 끊기고 휜 면에서는 이어진다 */
export interface Run {
  parts: (Stretch & { /** 이 토막이 시작하는 자리(잰 길이) */ at: number; long: number })[];
  /** 안팎 가운데 긴 쪽으로 잰 길이와 칸의 수 */
  long: number;
  bays: number;
  /** 한 바퀴를 다 도는 휜 면 */
  round: boolean;
  /** 앞 끝과 뒤 끝의 귀에서 이어지는 줄기의 차례. 없으면 -1 */
  joins: [number, number];
}
const sizeOf = (s: Stretch): number => Math.max(s.inner[1] - s.inner[0], s.outer[1] - s.outer[0]);
export function runsIn(sides: readonly Side[], ok: readonly Stretch[], bay: number): Run[] {
  const starts = new Map(ok.flatMap((s) => (s.ends[0] ? [[s.side, s] as const] : [])));
  const enders = new Map(ok.flatMap((s) => (s.ends[1] ? [[s.side, s] as const] : [])));
  const used = new Set<Stretch>();
  const runs: Run[] = [];
  const chain = (first: Stretch): void => {
    const parts: Stretch[] = [first];
    used.add(first);
    let round = false;
    for (let s = first; s.ends[1]; ) {
      const next = starts.get(sides[s.side]!.after);
      if (!next || !sides[next.side]!.soft) break;
      if (used.has(next)) {
        round = next === first;
        break;
      }
      parts.push((s = next));
      used.add(next);
    }
    let sum = 0;
    const own = parts.map((s) => ((long) => ({ ...s, at: (sum += long) - long, long }))(sizeOf(s)));
    runs.push({ parts: own, long: sum, bays: Math.max(1, Math.ceil((sum - EVEN) / bay)), round, joins: [-1, -1] });
  };
  // 앞에서 이어지는 것이 없는 것부터: 휜 면의 가운데에서 시작하지 않는다
  for (const s of ok) if (!used.has(s) && !(s.ends[0] && sides[s.side]!.soft && enders.has(sides[s.side]!.before))) chain(s);
  for (const s of ok) if (!used.has(s)) chain(s);
  const heads = new Map(runs.flatMap((r, i) => (r.parts[0]!.ends[0] && !r.round ? [[r.parts[0]!.side, i] as const] : [])));
  runs.forEach((r, i) => {
    const end = r.parts.at(-1)!;
    const to = r.round || !end.ends[1] ? undefined : heads.get(sides[end.side]!.after);
    if (to === undefined) return;
    r.joins[1] = to;
    runs[to]!.joins[0] = i;
  });
  return runs;
}
/** 줄기의 잰 자리 v(0에서 long까지)에서 안쪽 줄과 바깥 줄의 점 */
export function frameAt(sides: readonly Side[], run: Run, v: number, deep: number): { inner: P2; outer: P2; side: number; s: number } {
  const p = run.parts.find((x, i) => v < x.at + x.long - 1e-9 || i === run.parts.length - 1)!;
  const s = sides[p.side]!;
  const k = p.long ? Math.min(1, Math.max(0, (v - p.at) / p.long)) : 0;
  const [i, o] = [p.inner, p.outer].map(([a, b]) => a + (b - a) * k) as [number, number];
  return { inner: on(on(s.a, s.u, i), s.n, 0 - deep), outer: on(s.a, s.u, o), side: p.side, s: (i + o) / 2 };
}
/** 줄기의 잰 범위가 지나는 변의 축의 범위들과, 그 안의 안쪽 줄과 바깥 줄의 길이 */
export function sliceOf(run: Run, from: number, to: number): { side: number; from: number; to: number; inner: number; outer: number }[] {
  return run.parts.flatMap((p) => {
    const [a, b] = [Math.max(from, p.at), Math.min(to, p.at + p.long)];
    if (b - a <= 1e-9) return [];
    const [k0, k1] = [(a - p.at) / p.long, (b - p.at) / p.long];
    const row = ([x, y]: Span): Span => [x + (y - x) * k0, x + (y - x) * k1];
    const [i, o] = [row(p.inner), row(p.outer)];
    return [{ side: p.side, from: Math.min(i[0], o[0]), to: Math.max(i[1], o[1]), inner: i[1] - i[0], outer: o[1] - o[0] }];
  });
}
/** 바깥 줄의 변에서 그 앞의 편 둘레가 놓인 범위. wide는 둘의 거리 */
export const wallOf = (sides: readonly Side[], i: number, wide: number): [number, number] => ((s) => [extOf(s.turn, wide), s.l - extOf(sides[s.after]!.turn, wide)])(sides[i]!);
/** 귀에서 한쪽으로 더 나간 길이. 나온 귀(turn > 0)면 바깥 줄, 들어간 귀면 안쪽 줄이 더 길다 */
export const cornerOf = (turn: number, deep: number): number => Math.abs(extOf(turn, deep));
export const loopsOf = (segs: Segs): P2[][] => loopsIn(segs).map(pointsOf);
