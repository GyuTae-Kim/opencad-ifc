/**
 * 저절로 흘러내리는 관의 물매와 고이는 자리를 재는 셈(120차 배수관의 물매, 순수 — DOM 없음). 관과 이음을 모으는 것은 drainjobs.ts, 넣은 값은 drainbook.ts, 표와 그림은 drainsheet.ts. 좌표는 장면의 m.
 *
 * - 관저는 안쪽 바닥의 줄이다: 축의 바로 밑, 축에서 (반지름 − 두께) ÷ 기운 각의 cos만큼 아래. 두께를 모르는 관이 이어진 것 가운데 하나라도 있으면 그 이어진 것 모두를 겉의 바닥으로 잰다: 섞어서 견주면 두께만큼의 턱을 지어낸다
 * - 이어짐: 포트나 이음쇠로 아는 것(부르는 쪽이 준다)이 먼저고, 없는 끝은 형상으로 본다. 마주 본 두 끝은 축을 따라 20 mm(옆으로는 두 구멍이 겹칠 때까지), 꺾어 만난 두 끝은 굵은 쪽의 겉에서 20 mm, 관의 옆구리에 붙은 가지는 겉에서 20 mm까지다. 벌어진 거리를 함께 준다
 * - 흐르는 쪽은 그린 차례가 아니라 나가는 끝까지 이어진 길로 정한다. 나가는 끝은 고른 관의 것이고, 고르지 않았으면 이어진 것마다 아무 데도 이어지지 않은 가장 낮은 끝이다(기구가 붙은 끝은 뺀다)
 * - 고이는 높이: 어느 자리에서든 나가는 끝까지 가는 길에서 가장 높은 관저까지 차야 넘어간다. 고리가 있으면 그 높이가 가장 낮은 길이다(물을 낮은 데부터 채우는 것과 같다 — 가지로 되밀려 드는 것까지)
 * - 45°보다 가파른 관은 입상관이다: 물매와 턱을 따지지 않는다. 입상관의 끝은 만난 관의 바닥으로 본다(축의 가운데까지만 그린 것을 턱으로 보지 않게)
 * - 트랩: 물이 가파르게 내려갔다 다시 올라가는 자리가 짧고(위에서 보아 0.6 m) 얕으면(0.3 m) 일부러 물을 담는 데로 보고 틀렸다고 하지 않는다
 * - 결정(2026-12-28): 20 mm · 45° · 0.6 m와 0.3 m, 1 mm보다 낮은 턱과 얕은 물은 적지 않는 것, 1/2000보다 덜 기울었거나 온 길이에서 0.2 mm도 내려가지 않으면 평평한 것, 끝의 앞 0.3 m 안에 다른 관이 있으면 떨어진 것으로 알리는 것은 스스로 정했다
 * - 일의 양: 관마다 그 곁의 관의 수, 그리고 (끝과 가지의 수) × 그 로그
 */
import { type Box, Seats } from './shelf';

export type V3 = [number, number, number];
export interface DrainPipe {
  /** 축의 두 끝 */
  ends: readonly [Readonly<V3>, Readonly<V3>];
  /** 축에서 겉의 바닥과 안쪽 바닥까지(축에 곧은 거리) */
  outer: number;
  inner?: number;
  /** 축에서 겉까지 가장 먼 데: 닿았는지 볼 때 쓴다 */
  reach: number;
  /** 계통의 번호. 없으면 -1 */
  group: number;
}
export interface DrainEnd {
  pipe: number;
  end: 0 | 1;
}
/** 이음쇠나 포트로 서로 이어진 끝들. gaps는 끝마다 벌어진 거리 */
export interface DrainJoint {
  ends: readonly DrainEnd[];
  gaps: readonly number[];
  by: 'port' | 'fitting';
}
export interface DrainSite {
  pipes: readonly DrainPipe[];
  joints: readonly DrainJoint[];
  /** 기구에 이어진 끝(pipe × 2 + end): 고르지 않았으면 나가는 끝으로 보지 않는다 */
  fixed: ReadonlySet<number>;
  /** 나가는 관으로 고른 것들 */
  exits: ReadonlySet<number>;
}
/** 관의 끝이나 가지가 붙은 자리 */
export interface DrainNode {
  pipe: number;
  /** 축을 따라 처음 끝에서의 몫 */
  s: number;
  at: V3;
  /** 관저의 높이 */
  z: number;
  /** 나가는 끝까지의 거리(이은 길을 따라)와, 물이 넘어가려면 차야 하는 높이 */
  dist: number;
  level: number;
  /** 물이 가는 다음 자리. 나가는 끝이면 -1 */
  next: number;
  net: number;
  /** 아무 데도 이어지지 않은 관의 끝 */
  open?: true;
}
export type DrainState = 'steep' | 'rise' | 'back' | 'flat' | 'fall';
/** 한 관의 한쪽으로 흐르는 토막(거의 늘 온 관이다): 위의 자리에서 아래 자리로 */
export interface DrainRun {
  pipe: number;
  from: number;
  to: number;
  /** 위에서 본 길이, 내려간 높이(거꾸로면 음수) */
  run: number;
  fall: number;
  state: DrainState;
  /** 트랩의 토막 */
  trap?: true;
}
/** 이음에서 바닥이 올라간 턱 */
export interface DrainStep {
  from: number;
  to: number;
  rise: number;
}
/** 고이는 물 하나 */
export interface DrainPond {
  net: number;
  level: number;
  depth: number;
  /** 가장 깊은 자리와, 물이 넘어가는 자리 */
  at: number;
  sill: number;
  /** 물이 닿은 길이(위에서 본 것, 입상관은 뺌)와 걸친 관들 */
  long: number;
  pipes: number[];
  trap?: true;
}
/** 서로 이어진 관들 */
export interface DrainNet {
  pipes: number[];
  /** 나가는 끝들과, 사용자가 골랐는지 */
  exits: number[];
  chosen: boolean;
  /** 안쪽 바닥으로 쟀는지 */
  inner: boolean;
  /** 가장 낮은 끝이 둘 이상이라(1 mm 안) 어느 쪽으로 나가는지 알 수 없다 */
  vague?: true;
  /** 같은 계통의 다른 데에서 나가는 끝을 골랐는데 거기로 이어지지 않는다 */
  lost?: true;
  /** 고리로 이어진 데의 수 */
  loops: number;
}
/** 아무 데도 이어지지 않은 끝의 바로 앞에 다른 관이 있다 */
export interface DrainLoose {
  node: number;
  other: number;
  gap: number;
}
export interface DrainsSolved {
  nodes: DrainNode[];
  runs: DrainRun[];
  steps: DrainStep[];
  ponds: DrainPond[];
  nets: DrainNet[];
  loose: DrainLoose[];
  /** 이음마다 어떻게 알았는지의 수와, 1 mm 넘게 벌어진 이음의 거리들 */
  known: { port: number; fitting: number; touch: number };
  gaps: number[];
}

export const JOIN = 0.02;
export const LEAST = 1e-3;
export const FLAT = 1 / 2000;
const STILL = 2e-4;
const NEARBY = 0.3;
const TRAP = { long: 0.6, deep: 0.3 };
const EPS = 1e-9;
/** 이보다 얇은 물은 좌표의 반올림이다 */
const FILM = 1e-6;
const sub = (a: Readonly<V3>, b: Readonly<V3>): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Readonly<V3>, b: Readonly<V3>): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const far = (a: Readonly<V3>, b: Readonly<V3>): number => Math.hypot(...sub(a, b));
const along = ([p, q]: DrainPipe['ends'], s: number): V3 => [0, 1, 2].map((k) => p[k]! + (q[k]! - p[k]!) * s) as V3;
/** 45°부터 입상관이다 */
export const steepOf = ([p, q]: DrainPipe['ends']): boolean => Math.hypot(q[0] - p[0], q[1] - p[1]) < Math.abs(q[2] - p[2]) * (1 + 1e-6);
const boxOf3 = ({ ends: [p, q], reach }: DrainPipe): Box => [Math.min(p[0], q[0]) - reach, Math.min(p[1], q[1]) - reach, Math.max(p[0], q[0]) + reach, Math.max(p[1], q[1]) + reach];

interface Link {
  a: number;
  b: number;
  long: number;
}
class Union {
  private readonly up: number[];
  constructor(n: number) {
    this.up = Array.from({ length: n }, (_, i) => i);
  }
  of(i: number): number {
    while (this.up[i] !== i) i = this.up[i] = this.up[this.up[i]!]!;
    return i;
  }
  join(a: number, b: number): void {
    const [p, q] = [this.of(a), this.of(b)];
    this.up[Math.max(p, q)] = Math.min(p, q);
  }
}

/** 자리 하나: 관의 번호와 축의 몫 */
type Spot = readonly [pipe: number, s: number];
export interface Contact {
  a: Spot;
  b: Spot;
  by: 'port' | 'fitting' | 'touch';
  gap: number;
}
/** 이음쇠나 포트로 이어지지 않은 끝들이 형상에서 닿은 데 */
export function contactsOf({ pipes, joints }: DrainSite, seats: Seats): Contact[] {
  const held = new Set(joints.flatMap((j) => (j.ends.length > 1 ? j.ends.map((e) => e.pipe * 2 + e.end) : [])));
  const out: Contact[] = [];
  const seen = new Set<string>();
  pipes.forEach((p, i) => {
    const long = far(...p.ends) || 1;
    for (const end of [0, 1] as const) {
      if (held.has(i * 2 + end)) continue;
      const e = p.ends[end];
      const way = sub(e, p.ends[1 - end as 0 | 1]).map((v) => v / long) as V3;
      const by = p.reach + JOIN;
      for (const j of seats.at([e[0] - by, e[1] - by, e[0] + by, e[1] + by])) {
        if (j === i) continue;
        const q = pipes[j]!;
        const wide = Math.max(p.reach, q.reach);
        const size = far(...q.ends) || 1;
        const axis = sub(q.ends[1], q.ends[0]).map((v) => v / size) as V3;
        let met = false;
        for (const o of [0, 1] as const) {
          if (held.has(j * 2 + o)) continue;
          const d = sub(q.ends[o], e);
          const theirs = axis.map((v) => (o ? v : 0 - v)) as V3;
          const facing = 0 - dot(way, theirs);
          const ahead = dot(d, way);
          const off = Math.sqrt(Math.max(0, dot(d, d) - ahead * ahead));
          // 같은 쪽을 보는 두 끝(나란히 지나가는 관)은 이은 것이 아니다
          const gap = facing > 0.9 ? (ahead <= JOIN && ahead >= 0 - p.reach - q.reach && off <= Math.max(wide + 5e-3, 0.9 * (p.reach + q.reach)) ? Math.max(0, ahead) : undefined) : facing > -0.9 && Math.hypot(...d) <= wide + JOIN ? Math.max(0, Math.hypot(...d) - wide) : undefined;
          if (gap === undefined) continue;
          met = true;
          const key = i < j ? `${i * 2 + end} ${j * 2 + o}` : `${j * 2 + o} ${i * 2 + end}`;
          if (!seen.has(key)) (seen.add(key), out.push({ a: [i, end], b: [j, o], by: 'touch', gap }));
        }
        if (met) continue;
        // 옆구리에 붙은 가지
        const t = dot(sub(e, q.ends[0]), axis);
        if (t < 0 || t > size || Math.abs(dot(way, axis)) > 0.9) continue;
        const off = far(e, along(q.ends, t / size));
        if (off > q.reach + JOIN) continue;
        // 물은 곧게 떨어진다: 가지의 끝 바로 밑의 자리다(가파른 관에서는 축에 곧은 발과 다르다)
        const flat = axis[0] ** 2 + axis[1] ** 2;
        const s = steepOf(q.ends) ? t : ((e[0] - q.ends[0][0]) * axis[0] + (e[1] - q.ends[0][1]) * axis[1]) / flat;
        out.push({ a: [i, end], b: [j, Math.min(1, Math.max(0, s / size))], by: 'touch', gap: Math.max(0, off - q.reach) });
      }
    }
  });
  return out;
}

export function gaugeDrains(site: DrainSite): DrainsSolved {
  const { pipes, joints, fixed, exits: picked } = site;
  const seats = new Seats(pipes.map(boxOf3));
  const contacts: Contact[] = [
    // 여러 끝이 만나는 이음쇠는 끝마다 서로 잇는다
    ...joints.flatMap(({ ends, gaps, by }) => ends.flatMap((a, i) => ends.slice(i + 1).map((b, k): Contact => ({ a: [a.pipe, a.end], b: [b.pipe, b.end], by, gap: Math.max(gaps[i]!, gaps[i + 1 + k]!) })))),
    ...contactsOf(site, seats),
  ];

  // ───────── 자리들 ─────────
  const steep = pipes.map((p) => steepOf(p.ends));
  const stations = pipes.map(() => new Set([0, 1]));
  for (const { a, b } of contacts) for (const [pipe, s] of [a, b]) stations[pipe]!.add(s);
  const nodes: DrainNode[] = [];
  const index = new Map<string, number>();
  const rows = stations.map((l, pipe) => [...l].sort((a, b) => a - b).map((s) => {
    index.set(`${pipe} ${s}`, nodes.length);
    return nodes.push({ pipe, s, at: along(pipes[pipe]!.ends, s), z: 0, dist: Infinity, level: Infinity, next: -1, net: -1 }) - 1;
  }));
  const idOf = ([pipe, s]: Spot): number => index.get(`${pipe} ${s}`)!;
  const pieces: Link[] = rows.flatMap((l) => l.slice(1).map((b, i) => ({ a: l[i]!, b, long: far(nodes[l[i]!]!.at, nodes[b]!.at) })));
  const links: Link[] = contacts.map(({ a, b }) => ((i, j) => ({ a: i, b: j, long: far(nodes[i]!.at, nodes[j]!.at) }))(idOf(a), idOf(b)));
  const near: { to: number; long: number }[][] = nodes.map(() => []);
  const sets = new Union(nodes.length);
  for (const { a, b, long } of [...pieces, ...links]) {
    near[a]!.push({ to: b, long });
    near[b]!.push({ to: a, long });
  }
  const linked = new Set(links.flatMap((l) => [l.a, l.b]));
  // 고리의 수 = 토막 − 서로 다른 자리 + 1. 한 이음에서 만난 끝들은 한 자리다
  const seat = new Union(nodes.length);
  for (const { a, b } of links) (sets.join(a, b), seat.join(a, b));
  for (const { a, b } of pieces) sets.join(a, b);

  // ───────── 이어진 것마다 관저의 높이 ─────────
  const nets: DrainNet[] = [];
  const netOf = new Map<number, number>();
  nodes.forEach((n, i) => {
    const root = sets.of(i);
    if (!netOf.has(root)) netOf.set(root, nets.push({ pipes: [], exits: [], chosen: false, inner: true, loops: 1 }) - 1);
    n.net = netOf.get(root)!;
    const net = nets[n.net]!;
    if (net.pipes.at(-1) !== n.pipe) net.pipes.push(n.pipe);
    if (pipes[n.pipe]!.inner === undefined) net.inner = false;
    if (seat.of(i) === i) net.loops--;
  });
  for (const { a } of pieces) nets[nodes[a]!.net]!.loops++;
  for (const n of nodes) {
    const { ends: [p, q], outer, inner } = pipes[n.pipe]!;
    const r = nets[n.net]!.inner ? inner! : outer;
    n.z = steep[n.pipe] ? n.at[2] : n.at[2] - (r * far(p, q)) / (Math.hypot(q[0] - p[0], q[1] - p[1]) || 1);
  }
  // 입상관의 끝은 만난 관의 바닥으로: 위의 끝과 옆구리는 그보다 높지 않고, 밑의 끝은 그보다 낮지 않다
  const clamp = new Map<number, number>();
  for (const { a, b } of links) for (const [v, u] of [[a, b], [b, a]] as const) {
    const [up, flat] = [nodes[v]!, nodes[u]!];
    if (!steep[up.pipe] || steep[flat.pipe] || Math.abs(up.at[2] - flat.at[2]) > pipes[up.pipe]!.reach + pipes[flat.pipe]!.reach + JOIN) continue;
    const other = pipes[up.pipe]!.ends[up.s === 1 ? 0 : 1][2];
    const low = up.s !== 0 && up.s !== 1 ? false : other > up.at[2];
    clamp.set(v, (low ? Math.max : Math.min)(clamp.get(v) ?? up.z, flat.z));
  }
  for (const [v, z] of clamp) nodes[v]!.z = z;

  // ───────── 나가는 끝 ─────────
  const free = nodes.map((n, i) => (n.s === 0 || n.s === 1) && !linked.has(i));
  nodes.forEach((n, i) => free[i] && (n.open = true));
  const members: number[][] = nets.map(() => []);
  nodes.forEach((n, i) => members[n.net]!.push(i));
  const lowest = (l: readonly number[]): number => l.reduce((m, i) => (nodes[i]!.z < nodes[m]!.z - EPS ? i : m));
  const chosenGroups = new Set([...picked].flatMap((p) => (pipes[p] ? [pipes[p]!.group] : [])));
  nets.forEach((net, k) => {
    const own = members[k]!;
    const mine = net.pipes.filter((p) => picked.has(p));
    if (mine.length) {
      net.chosen = true;
      net.exits = mine.map((p) => ((ends) => lowest(((l) => (l.length ? l : ends))(ends.filter((i) => free[i]))))([rows[p]![0]!, rows[p]!.at(-1)!]));
      return;
    }
    const open = own.filter((i) => free[i]);
    const bare = open.filter((i) => !fixed.has(nodes[i]!.pipe * 2 + nodes[i]!.s));
    const list = bare.length ? bare : open.length ? open : own;
    const exit = lowest(list);
    net.exits = [exit];
    if (list.some((i) => i !== exit && nodes[i]!.z < nodes[exit]!.z + LEAST)) net.vague = true;
    if (net.pipes.some((p) => pipes[p]!.group >= 0 && chosenGroups.has(pipes[p]!.group))) net.lost = true;
  });

  // ───────── 낮은 데부터 채운다 ─────────
  const heap: { i: number; level: number; dist: number; next: number }[] = [];
  const before = (a: (typeof heap)[number], b: (typeof heap)[number]): boolean => a.level < b.level || (a.level === b.level && a.dist < b.dist);
  const push = (x: (typeof heap)[number]): void => {
    let k = heap.push(x) - 1;
    for (; k > 0 && before(x, heap[(k - 1) >> 1]!); k = (k - 1) >> 1) heap[k] = heap[(k - 1) >> 1]!;
    heap[k] = x;
  };
  const pop = (): (typeof heap)[number] => {
    const top = heap[0]!;
    const x = heap.pop()!;
    if (heap.length) {
      let k = 0;
      for (;;) {
        let c = 2 * k + 1;
        if (c >= heap.length) break;
        if (c + 1 < heap.length && before(heap[c + 1]!, heap[c]!)) c++;
        if (!before(heap[c]!, x)) break;
        heap[k] = heap[c]!;
        k = c;
      }
      heap[k] = x;
    }
    return top;
  };
  for (const net of nets) for (const i of net.exits) push({ i, level: nodes[i]!.z, dist: 0, next: -1 });
  const order: number[] = [];
  while (heap.length) {
    const { i, level, dist, next } = pop();
    const n = nodes[i]!;
    if (n.dist < Infinity) continue;
    [n.level, n.dist, n.next] = [level, dist, next];
    order.push(i);
    for (const { to, long } of near[i]!) if (nodes[to]!.dist === Infinity) push({ i: to, level: Math.max(level, nodes[to]!.z), dist: dist + long, next: i });
  }

  // ───────── 관마다 ─────────
  const down = (a: number, b: number): boolean => (nodes[a]!.next === b ? true : nodes[b]!.next === a ? false : nodes[a]!.dist > nodes[b]!.dist);
  const flat = (a: number, b: number): number => Math.hypot(nodes[a]!.at[0] - nodes[b]!.at[0], nodes[a]!.at[1] - nodes[b]!.at[1]);
  const runs: DrainRun[] = rows.flatMap((l, pipe) => {
    const own: { from: number; to: number }[] = [];
    l.slice(1).forEach((b, i) => {
      const a = l[i]!;
      const [from, to] = down(a, b) ? [a, b] : [b, a];
      const last = own.at(-1);
      if (last && last.to === from) last.to = to;
      else if (last && last.from === to) last.from = from;
      else own.push({ from, to });
    });
    return own.map(({ from, to }): DrainRun => {
      const run = flat(from, to);
      // 축의 물매다: 입상관의 끝을 옮긴 것과 상관없다
      const fall = nodes[from]!.at[2] - nodes[to]!.at[2];
      return { pipe, from, to, run, fall, state: steep[pipe] ? (fall < 0 - STILL ? 'rise' : 'steep') : Math.abs(fall) <= Math.max(STILL, FLAT * run) ? 'flat' : fall < 0 ? 'back' : 'fall' };
    });
  });
  const steps: DrainStep[] = links.flatMap(({ a, b }): DrainStep[] => {
    const [from, to] = nodes[a]!.next === b ? [a, b] : nodes[b]!.next === a ? [b, a] : [-1, -1];
    if (from < 0 || steep[nodes[from]!.pipe] || steep[nodes[to]!.pipe]) return [];
    const rise = nodes[to]!.z - nodes[from]!.z;
    return rise > LEAST ? [{ from, to, rise }] : [];
  });

  // ───────── 고인 물 ─────────
  const wet = nodes.map((n) => n.level > n.z + FILM);
  const pools = new Union(nodes.length);
  for (const { a, b } of [...pieces, ...links]) if (wet[a] && wet[b] && Math.abs(nodes[a]!.level - nodes[b]!.level) < FILM) pools.join(a, b);
  const by = new Map<number, DrainPond & { drop: boolean; lift: boolean }>();
  nodes.forEach((n, i) => {
    if (!wet[i]) return;
    const root = pools.of(i);
    const own = by.get(root) ?? { net: n.net, level: n.level, depth: 0, at: i, sill: i, long: 0, pipes: [], drop: false, lift: false };
    by.set(root, own);
    if (n.level - n.z > own.depth) (own.depth = n.level - n.z), (own.at = i);
  });
  // 관마다 그 물에 가장 깊이 잠긴 데
  const sunk = new Map<string, number>();
  nodes.forEach((n, i) => wet[i] && ((k) => sunk.set(k, Math.max(sunk.get(k) ?? 0, n.level - n.z)))(`${pools.of(i)} ${n.pipe}`));
  for (const { a, b } of pieces) {
    const [from, to] = down(a, b) ? [a, b] : [b, a];
    const level = nodes[to]!.level;
    const [lo, hi] = [Math.min(nodes[a]!.z, nodes[b]!.z), Math.max(nodes[a]!.z, nodes[b]!.z)];
    if (level <= lo + FILM) continue;
    const root = pools.of(wet[to] ? to : from);
    const pond = by.get(root);
    const { pipe } = nodes[a]!;
    // 0.2 mm보다 얕게만 덮인 관은 고인 것으로 세지 않는다: 평평한 관이 넘치는 높이와 끝자리만 다르면 온 관이 젖은 것이 된다
    if (!pond || sunk.get(`${root} ${pipe}`)! <= STILL) continue;
    if (!pond.pipes.includes(pipe)) pond.pipes.push(pipe);
    if (steep[pipe]) nodes[from]!.at[2] < nodes[to]!.at[2] ? (pond.lift = true) : (pond.drop = true);
    else pond.long += flat(a, b) * (level >= hi ? 1 : (level - lo) / (hi - lo));
  }
  const ponds = [...by.values()].filter((p) => p.depth > LEAST).map(({ drop, lift, ...p }): DrainPond => {
    let sill = p.at;
    while (nodes[sill]!.next >= 0 && nodes[sill]!.z < p.level - EPS) sill = nodes[sill]!.next;
    return { ...p, sill, ...(drop && lift && p.long <= TRAP.long && p.depth <= TRAP.deep ? { trap: true as const } : {}) };
  });
  const traps = new Set(ponds.flatMap((p) => (p.trap ? p.pipes : [])));
  for (const r of runs) if (traps.has(r.pipe) && r.run <= TRAP.long) r.trap = true;

  // ───────── 떨어진 끝 ─────────
  const loose = nodes.flatMap((n, i): DrainLoose[] => {
    if (!free[i] || fixed.has(n.pipe * 2 + n.s)) return [];
    const p = pipes[n.pipe]!;
    const way = sub(p.ends[n.s as 0 | 1], p.ends[1 - n.s as 0 | 1]);
    const size = Math.hypot(...way) || 1;
    let best: DrainLoose | null = null;
    for (const j of seats.at([n.at[0] - NEARBY, n.at[1] - NEARBY, n.at[0] + NEARBY, n.at[1] + NEARBY])) {
      const q = pipes[j]!;
      if (nodes[rows[j]![0]!]!.net === n.net || (q.group !== p.group && q.group >= 0 && p.group >= 0)) continue;
      const axis = sub(q.ends[1], q.ends[0]);
      const t = Math.min(1, Math.max(0, dot(sub(n.at, q.ends[0]), axis) / (dot(axis, axis) || 1)));
      const d = sub(along(q.ends, t), n.at);
      const gap = Math.hypot(...d);
      // 옆에 나란한 관이 아니라 끝의 앞에 있는 것만
      if (dot(d, way) < Math.SQRT1_2 * gap * size) continue;
      const open = t > 0 && t < 1 ? Math.max(0, gap - q.reach) : gap;
      if (open <= NEARBY && (!best || open < best.gap)) best = { node: i, other: j, gap: open };
    }
    return best ? [best] : [];
  });
  const known = { port: 0, fitting: 0, touch: 0 };
  for (const j of joints) if (j.ends.length > 1) known[j.by]++;
  for (const c of contacts) if (c.by === 'touch') known.touch++;
  return { nodes, runs, steps, ponds, nets, loose, known, gaps: [...joints.flatMap((j) => (j.ends.length > 1 ? j.gaps : [])), ...contacts.flatMap((c) => (c.by === 'touch' ? [c.gap] : []))].filter((v) => v > LEAST) };
}

/** 넣은 물매와 견줌: 온 길이에서 모자라거나 넘는 높이가 0.2 mm나 0.5%를 넘을 때만 */
export function judge({ run, fall, state }: Pick<DrainRun, 'run' | 'fall' | 'state'>, least: number | undefined, most: number | undefined): 'short' | 'over' | undefined {
  if (state !== 'fall' && state !== 'flat') return undefined;
  const by = (slope: number): number => Math.max(STILL, 5e-3 * slope * run);
  if (least !== undefined && fall < least * run - by(least)) return 'short';
  return most !== undefined && fall > most * run + by(most) ? 'over' : undefined;
}
/** 적힌 물매와 잰 것(121차): 온 길이에서 1 mm와 2%를 넘게 다르면 off다. 비로 적을 것을 %의 수로 적은 것(2%를 2로)은 %로 읽고 share로 준다: 45°보다 덜 기운 관에 적힌 1부터의 수와, %로 읽어야만 맞는 수다 */
export function gradient({ run, fall }: Pick<DrainRun, 'run' | 'fall'>, told: number): { slope: number; off: boolean; share: boolean } {
  const near = (v: number): boolean => Math.abs(Math.abs(fall) - v * run) <= Math.max(LEAST, 0.02 * v * run);
  const share = told >= 1 || (!near(told) && near(told / 100) && told / 100 >= FLAT);
  const slope = share ? told / 100 : told;
  return { slope, off: !near(slope), share };
}
/** 자리에서 나가는 끝까지 물이 가는 자리들 */
export function pathFrom(nodes: readonly DrainNode[], from: number): number[] {
  const out = [from];
  while (nodes[out.at(-1)!]!.next >= 0) out.push(nodes[out.at(-1)!]!.next);
  return out;
}
