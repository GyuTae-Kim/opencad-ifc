/**
 * 함께 서 있는 크레인 두 대의 붐과 매단 것이 서로 닿는지를 높이와 도는 쪽까지 본다(132차, 순수 — DOM 없음). 반경으로 먼저 가르는 것은 liftcrew.ts(129차), 부재마다의 길은 liftpath.ts(128차).
 *
 * - 맡은 것마다 그 길에서 지나는 데를 토막으로 본다: 붐은 도는 각과 세운 각의 범위 안의 모든 자리, 매단 것은 그 반경에서 붐의 끝까지 이르는 둥근 통이다. 통의 밑은 나르는 높이이고, 들어 올리는 데에서는 끝없이 밑까지, 내려놓는 데에서는 놓일 자리까지다
 * - 두 대가 언제 무엇을 드는지는 모르므로, 저마다 지나는 데의 어느 두 자리도 함께 있을 수 있는 것으로 본다. 가장 가까운 데가 둘 여유보다 가까우면 닿을 수 있는 것이다
 * - 답은 넷이다: 한 바퀴를 다 돌아도 높이가 달라 닿지 않음 · 저마다의 길로는 닿지 않음 · 어느 것을 반대쪽으로 돌리면 닿지 않음 · 닿을 수 있음. 가르지 못하면 닿을 수 있다고 한다
 * - 빈 후크는 온 길로 되돌아오고, 다음 것을 집으러 갈 때는 들어 올리는 데들을 모두 지나는 좁은 쪽으로 도는 것으로 본다. 수평 붐은 쉬고 있어도 한 바퀴를 다 돌 수 있다. 차지하는 크기의 안은 높이를 몰라 어디서든 닿는 것으로 본다. 크기를 넣지 않았어도 가운데에는 기둥이 있으므로 굵기가 없는 선 하나로 본다: 상대의 붐이 그 위나 밑을 지나기만 해도 닿지 않는다고 하지 않는다
 * - 꼭대기 높이를 넣었으면(133차) 기둥과 차체는 그 높이까지다. 붐을 매단 줄은 꼭대기에서 붐의 끝(수평 붐이면 뒤로 뻗은 끝도)까지의 곧은 선이고, 그 선과 붐의 사이를 모두 찬 것으로 본다: 붐의 가운데에 맨 줄은 그 선의 밑이다
 * - 재는 법: 두 토막을 각과 반경으로 반씩 나눠, 그보다 가까울 수 없는 거리가 여유보다 먼 짝을 버린다. 두 자리를 실제로 재어 여유보다 가까우면 닿는 것이고, 2 mm까지 나눠도 갈리지 않으면 닿는 것으로 본다
 * - 도는 쪽은 둘뿐이라, 둘씩 어긋나는 짝이 없게 고르는 일이다(차례로 정하며 따라 정해지는 것을 모두 정한다). 모든 짝을 함께 보므로 한 쌍을 위해 돌린 것이 다른 쌍을 닿게 하지 않는다
 * - 일의 양: 맡은 것의 수 × 다른 크레인의 토막의 수, 어긋난 것끼리만 짝마다. 짝의 수가 TRIES를 넘으면 도는 쪽은 바꿔 보지 않는다
 */
import type { Sweeper, SweepPair } from './liftcrew';
import type { P2 } from './liftgauge';
import { type BoomSize, type Ends, halfOf, leanOf, type Path, type Spot, tipOf } from './liftpath';
import type { Paced } from './plancut';

const TAU = 2 * Math.PI;
/** 이보다 작은 조각은 나누지 않는다(m) */
const GRAIN = 2e-3;
/** 두 토막 묶음을 견줄 때 나눠 볼 수 */
const NODES = 30_000;
/** 도는 쪽을 바꿔 보며 짝마다 견줄 수 */
const TRIES = 20_000;
/** 덜 돌리는 것을 찾아 먼저 돌려 볼 수 */
const TURNS = 400;

/** 지나는 데의 토막 하나: 축에서의 각과 거리(축의 뒤면 음수)와, 그 거리에서의 높이의 범위 */
export interface Part {
  from: number;
  to: number;
  r0: number;
  r1: number;
  /** 옆으로 차지하는 반지름(매단 것)과, 사방의 두께(붐) */
  wide: number;
  half: number;
  low: (r0: number, r1: number) => number;
  high: (r0: number, r1: number) => number;
}
export const column = (from: number, to: number, r0: number, r1: number, z0: number, z1: number, wide: number): Part => ({ from, to, r0, r1, wide, half: 0, low: () => z0, high: () => z1 });
/** 반경이 r0에서 r1 사이인 붐. z는 크레인이 놓인 높이 */
export function boomPart(b: BoomSize, z: number, from: number, to: number, [r0, r1]: readonly [number, number]): Part {
  const h = z + b.foot;
  const half = halfOf(b);
  if (b.flat) return { from, to, r0: b.ahead, r1: b.long, wide: 0, half, low: () => h, high: () => h };
  const [a0, a1] = [leanOf(b, r1) ?? 0, leanOf(b, r0) ?? Math.PI / 2];
  const [t0, t1] = [Math.tan(a0), Math.tan(a1)];
  return {
    from, to, r0: b.ahead, r1: b.ahead + b.long * Math.cos(a0), wide: 0, half,
    low: (p) => h + Math.max(0, p - b.ahead) * t0,
    high: (p, q) => h + Math.min(Math.max(0, q - b.ahead) * t1, Math.sqrt(Math.max(0, b.long ** 2 - Math.max(0, p - b.ahead) ** 2))),
  };
}
/** 붐을 매단 줄과 그 밑: 도는 가운데의 꼭대기(top — 놓인 데에서)에서 붐의 끝까지의 곧은 선과 붐의 사이. 꼭대기가 밑 점보다 높지 않으면 없다 */
export function tiePart(b: BoomSize, z: number, top: number, from: number, to: number, [r0, r1]: readonly [number, number]): Part[] {
  const rise = top - b.foot;
  if (!(rise > 0)) return [];
  const flat = z + b.foot;
  if (b.flat) {
    const back = Math.min(0, b.ahead);
    const tent = (r: number): number => flat + rise * Math.max(0, r >= 0 ? 1 - r / b.long : 1 - r / back);
    return [{ from, to, r0: back, r1: b.long, wide: 0, half: 0, low: () => flat, high: (p, q) => tent(Math.min(Math.max(0, p), q)) }];
  }
  const boom = boomPart(b, z, from, to, [r0, r1]);
  const [a0, a1] = [leanOf(b, r1) ?? 0, leanOf(b, r0) ?? Math.PI / 2];
  const tipAt = (a: number): readonly [number, number] => [b.ahead + b.long * Math.cos(a), flat + b.long * Math.sin(a)];
  const [[x0, h0], [x1, h1]] = [tipAt(a0), tipAt(a1)];
  /** 그 각으로 세웠을 때 r에서의 줄의 높이 */
  const rope = (x: number, h: number, r: number): number => z + top + ((h - z - top) * r) / (x || 1e-9);
  // 세울수록 줄이 높아지는 것은 붐이 꼭대기의 높이와 밑 점의 어긋남보다 길 때다. 아니면 가장 높은 데까지 찬 것으로 본다
  const plain = b.long > Math.abs(b.ahead) + rise;
  const most = (r: number): number => (r <= x1 ? rope(x1, h1, Math.max(0, r)) : flat + Math.sqrt(Math.max(0, b.long ** 2 - (r - b.ahead) ** 2)));
  return [{
    from, to, r0: 0, r1: x0, wide: 0, half: 0,
    low: (p, q) => Math.min(boom.low(p, q), rope(x0, h0, p), rope(x0, h0, q)),
    high: (p, q) => (plain ? Math.max(most(p), most(q), x1 > p && x1 < q ? h1 : -Infinity) : Math.max(z + top, h0, h1, boom.high(p, q))),
  }];
}
/** 붐의 끝에 매단 것: 그 반경에서 붐의 끝의 높이까지 */
const hung = (b: BoomSize, z: number, from: number, to: number, [r0, r1]: readonly [number, number], z0: number, wide: number): Part => ({
  ...column(from, to, r0, r1, z0, 0, wide), high: (r) => z + (leanOf(b, r) === null && r < r1 ? b.foot + b.long : tipOf(b, r)),
});
/** 길 하나를 지나는 동안의 토막들. round면 도는 토막을 한 바퀴로 넓힌다 */
export function partsOf(b: BoomSize, z: number, { pick, put, wide, low }: Ends, path: Path, round = false, top = 0): Part[] {
  const spot = (s: Spot, z0: number): Part => hung(b, z, s.mid - s.half, s.mid + s.half, s.r, z0, wide);
  const moves = path.moves ?? [];
  return [
    ...moves.flatMap((m) => {
      const [from, to] = round && m.round ? [0, TAU] : [m.from, m.to];
      return [boomPart(b, z, from, to, m.r), ...tiePart(b, z, top, from, to, m.r), hung(b, z, from, to, m.r, m.low, wide)];
    }),
    ...(pick ? [spot(pick, -Infinity)] : []), spot(put, Math.min(low, moves.at(-1)?.low ?? low)),
  ];
}
/** 들어 올리는 데들을 모두 지나는 좁은 쪽. 한 군데뿐이면 null */
export function hopOf(list: readonly { boom: BoomSize; z: number; ends: Ends; path: Path }[], top = 0): Part[] {
  const spots = list.flatMap(({ ends }) => ends.pick ?? []);
  const keys = new Set(spots.map((s) => JSON.stringify(s)));
  if (keys.size < 2) return [];
  const arcs = spots.map((s) => ((a) => [a, a + 2 * s.half] as const)((((s.mid - s.half) % TAU) + TAU) % TAU)).sort((p, q) => p[0] - q[0]);
  // 가장 넓게 빈 데의 반대쪽. 한 바퀴를 넘어간 것이 앞의 빈 데를 덮을 수 있어 그 끝에서 시작한다
  let [gap, from, end] = [-Infinity, 0, arcs.reduce((m, a) => Math.max(m, a[1]), 0) - TAU];
  for (const [a, z] of arcs) {
    if (a - end > gap) [gap, from] = [a - end, a];
    end = Math.max(end, z);
  }
  const to = from + TAU - Math.max(0, gap);
  const r = spots.reduce<[number, number]>((m, s) => [Math.min(m[0], s.r[0]), Math.max(m[1], s.r[1])], [Infinity, 0]);
  const low = list.reduce((m, { path }) => (path.moves ?? []).reduce((n, v) => Math.min(n, v.low), m), Infinity);
  const wide = list.reduce((m, { ends }) => Math.max(m, ends.wide), 0);
  const booms = [...new Map(list.map((x) => [JSON.stringify(x.boom), x])).values()];
  return booms.flatMap(({ boom, z }) => [boomPart(boom, z, from, to, r), ...tiePart(boom, z, top, from, to, r), hung(boom, z, from, to, r, low, wide)]);
}

/** 나눈 조각: 평면에서 이를 두르는 원과 높이의 범위 */
interface Cell {
  of: Part;
  axis: P2;
  t0: number;
  t1: number;
  r0: number;
  r1: number;
  x: number;
  y: number;
  rad: number;
  z0: number;
  z1: number;
}
function cell(of: Part, axis: P2, t0: number, t1: number, r0: number, r1: number): Cell {
  const [h, m, rm] = [(t1 - t0) / 2, (t0 + t1) / 2, (r0 + r1) / 2];
  const wide = h >= Math.PI / 2;
  const far = (r: number): number => Math.max(Math.abs(r - rm), Math.sqrt(Math.max(0, r * r + rm * rm - 2 * r * rm * Math.cos(h))));
  return {
    of, axis, t0, t1, r0, r1, z0: of.low(r0, r1), z1: of.high(r0, r1),
    x: axis[0] + (wide ? 0 : rm * Math.cos(m)), y: axis[1] + (wide ? 0 : rm * Math.sin(m)), rad: wide ? Math.max(Math.abs(r0), Math.abs(r1)) : Math.max(far(r0), far(r1)),
  };
}
const root = (p: Part, axis: P2): Cell => cell(p, axis, p.from, Math.min(p.to, p.from + TAU), p.r0, p.r1);
const gapOf = (flat: number, a0: number, a1: number, b0: number, b1: number): number => Math.hypot(Math.max(0, flat), Math.max(0, a0 - b1, b0 - a1));
/** 이보다 가까울 수 없는 거리 */
const under = (a: Cell, b: Cell): number => gapOf(Math.hypot(a.x - b.x, a.y - b.y) - a.rad - b.rad - a.of.wide - b.of.wide, a.z0, a.z1, b.z0, b.z1) - a.of.half - b.of.half;
/** 두 조각의 가운데 자리끼리의 거리 */
function mids(a: Cell, b: Cell): number {
  const at = ({ of, axis, t0, t1, r0, r1 }: Cell): [number, number, number, number] => ((t, r) => [axis[0] + r * Math.cos(t), axis[1] + r * Math.sin(t), of.low(r, r), of.high(r, r)])((t0 + t1) / 2, (r0 + r1) / 2);
  const [p, q] = [at(a), at(b)];
  return gapOf(Math.hypot(p[0] - q[0], p[1] - q[1]) - a.of.wide - b.of.wide, p[2], p[3], q[2], q[3]) - a.of.half - b.of.half;
}
function halves(c: Cell): [Cell, Cell] {
  const { of, axis, t0, t1, r0, r1 } = c;
  if ((t1 - t0) * Math.max(Math.abs(r0), Math.abs(r1)) > r1 - r0) return ((t) => [cell(of, axis, t0, t, r0, r1), cell(of, axis, t, t1, r0, r1)] as [Cell, Cell])((t0 + t1) / 2);
  return ((r) => [cell(of, axis, t0, t1, r0, r), cell(of, axis, t0, t1, r, r1)] as [Cell, Cell])((r0 + r1) / 2);
}
/** 두 묶음이 room보다 가까워질 수 있는지. 가르지 못한 것도 그렇다고 한다 */
function meets(a: readonly Cell[], b: readonly Cell[], room: number): boolean {
  const stack: [Cell, Cell, number][] = [];
  for (const p of a) for (const q of b) ((d) => d < room && stack.push([p, q, d]))(under(p, q));
  stack.sort((p, q) => q[2] - p[2]);
  for (let n = 0; stack.length; n++) {
    const [p, q] = stack.pop()!;
    if (n > NODES || mids(p, q) < room || (p.rad < GRAIN && q.rad < GRAIN)) return true;
    const more = (p.rad >= q.rad ? halves(p).map((v) => [v, q, under(v, q)] as const) : halves(q).map((v) => [p, v, under(p, v)] as const)).filter((x) => x[2] < room).sort((x, y) => y[2] - x[2]);
    for (const x of more) stack.push([...x]);
  }
  return false;
}
/** 토막 묶음이 닿을 수 있는지(견줌과 시험이 쓴다) */
export const partsMeet = (a: readonly Part[], at: P2, b: readonly Part[], bt: P2, room: number): boolean => meets(a.map((p) => root(p, at)), b.map((p) => root(p, bt)), room);

/** 맡은 것 하나를 드는 동안: 고른 쪽과 반대쪽(막히지 않았을 때만), 한 바퀴를 다 돌 때 */
export interface Turns {
  ways: Part[][];
  round: Part[];
}
/** 크레인 하나가 지나는 데. works의 차례는 Sweeper의 것과 같고, 길을 보지 않은 것은 null이다 */
export interface Arena {
  rest: Part[];
  works: (Turns | null)[];
}
/** 그 데를 짓는다. body는 차지하는 데의 반지름(넣지 않았으면 0: 가운데의 선), flats는 수평 붐, works는 맡은 것마다의 길(보지 않았으면 null), top은 놓인 데에서 꼭대기까지(넣지 않았으면 끝없이 높은 것) */
export function arenaFrom(z: number, body: number, flats: readonly BoomSize[], works: readonly ({ boom: BoomSize; ends: Ends; path: Path; other?: Path | undefined } | null)[], top?: number): Arena {
  // 붐의 밑 점까지는 기둥이 있다
  const post = top === undefined ? Infinity : z + [...flats, ...works.flatMap((w) => (w ? [w.boom] : []))].reduce((m, b) => Math.max(m, b.foot), top);
  return {
    rest: [column(0, TAU, 0, body, -Infinity, post, 0), ...flats.flatMap((b) => [boomPart(b, z, 0, TAU, [0, b.long]), ...tiePart(b, z, top ?? 0, 0, TAU, [0, b.long])]), ...hopOf(works.flatMap((w) => (w ? [{ ...w, z }] : [])), top)],
    works: works.map((w) => w && { ways: [w.path, ...(w.other && !w.other.why ? [w.other] : [])].map((path) => partsOf(w.boom, z, w.ends, path, false, top)), round: partsOf(w.boom, z, w.ends, w.path, true, top) }),
  };
}
export type PairState = 'far' | 'high' | 'path' | 'turn' | 'touch';

/** 크레인 k의 i째 것 */
const nodeOf = (k: number, i: number): string => `${k} ${i}`;
/** 둘씩 함께 있을 수 없는 짝들에서 모두를 고른다. 첫째 쪽을 먼저 대어 본다. turn은 먼저 반대쪽으로 돌려 둘 것이다. 없으면 null */
function chosen(nodes: ReadonlyMap<string, readonly number[]>, bans: ReadonlyMap<string, ReadonlyMap<number, readonly (readonly [string, number])[]>>, turn?: string): Map<string, number> | null {
  const picked = new Map<string, number>();
  for (const [first, ways] of turn === undefined ? nodes : [[turn, nodes.get(turn)!.filter((v) => v > 0)] as const, ...nodes]) {
    if (picked.has(first)) continue;
    const fits = ways.some((way) => {
      const fresh = new Map<string, number>([[first, way]]);
      const queue: [string, number][] = [[first, way]];
      while (queue.length) {
        const [n, w] = queue.pop()!;
        for (const [m, v] of bans.get(n)?.get(w) ?? []) {
          const now = fresh.get(m) ?? picked.get(m);
          if (now !== undefined && now !== v) continue;
          const other = now === v ? undefined : nodes.get(m)!.find((x) => x !== v);
          if (other === undefined) return false;
          fresh.set(m, other);
          queue.push([m, other]);
        }
      }
      for (const [n, w] of fresh) picked.set(n, w);
      return true;
    });
    if (!fits) return null;
  }
  return picked;
}

/** 반경으로 가르지 못한 두 대를 높이와 길로 다시 본다. 답을 pairs에 적는다 */
export function* meetsOf(all: readonly Sweeper[], pairs: readonly SweepPair[], room: number): Paced<SweepPair[]> {
  const out = pairs.map((p): SweepPair => ({ ...p, state: p.over > 0 ? 'touch' : 'far' }));
  const at = new Map(all.map((s, i) => [s.name, i]));
  const most = ({ idle, works }: Sweeper): number => works.reduce((m, w) => Math.max(m, w.r), idle);
  const nodes = new Map<string, readonly number[]>();
  /** 지금까지 받아들인 쌍들에서 함께 있을 수 없는 짝들 */
  let bans = new Map<string, Map<number, (readonly [string, number])[]>>();
  let picked = new Map<string, number>();
  const open: { pair: SweepPair; own: string[] }[] = [];
  let tries = 0;
  for (const pair of out) {
    const [i, j] = [at.get(pair.one)!, at.get(pair.two)!];
    const [a, b] = [all[i]!, all[j]!];
    if (pair.state === 'far' || !a.arena || !b.arena) continue;
    yield;
    /** 반경으로 다른 쪽에 이를 수 있는 것들 */
    const near = (own: Sweeper, other: Sweeper): number[] => own.works.flatMap((w, k) => (w.r + most(other) + room > pair.far ? [k] : []));
    const sides = [{ k: i, s: a, near: near(a, b) }, { k: j, s: b, near: near(b, a) }].map(({ k, s, near }) => ({ k, s, near, blind: near.filter((n) => !s.arena!.works[n]), seen: near.filter((n) => s.arena!.works[n]) }));
    const [p, q] = sides as [(typeof sides)[number], (typeof sides)[number]];
    const cells = ({ s }: (typeof sides)[number], list: readonly Part[]): Cell[] => list.map((x) => root(x, s.at));
    const rests = [cells(p, p.s.arena!.rest), cells(q, q.s.arena!.rest)] as const;
    const blind = p.blind.length + q.blind.length > 0;
    if (!blind) {
      const [x, y] = [p, q].map((side, n) => [...rests[n as 0 | 1], ...side.seen.flatMap((w) => cells(side, side.s.arena!.works[w]!.round))]) as [Cell[], Cell[]];
      if (!meets(x, y, room)) {
        Object.assign(pair, { state: 'high', ones: [], twos: [] });
        continue;
      }
      yield;
    }
    // 길마다
    const ways = [p, q].map((side) => side.seen.map((w) => ({ w, ways: side.s.arena!.works[w]!.ways.map((l) => cells(side, l)) })));
    const first = [0, 1].map((n) => [...rests[n as 0 | 1], ...ways[n]!.flatMap((w) => w.ways[0]!)]) as [Cell[], Cell[]];
    const fixed = meets(rests[0], rests[1], room);
    const hits = [0, 1].map((n) => ways[n]!.filter((w) => meets(w.ways[0]!, first[1 - n]!, room)).map((w) => w.w));
    yield;
    const names = (n: 0 | 1): string[] => ((side) => side.near.filter((w) => side.blind.includes(w) || hits[n]!.includes(w)).map((w) => side.s.works[w]!.no))(sides[n]!);
    Object.assign(pair, { ones: names(0), twos: names(1), ...(fixed ? { rest: true as const } : {}) });
    if (fixed || blind) continue;
    // 반대쪽으로 돌리는 것까지: 함께 있을 수 없는 짝들
    const mine = new Map<string, readonly number[]>();
    const more: (readonly [string, number, string, number])[] = [];
    const whole = [0, 1].map((n) => ways[n]!.flatMap((w) => w.ways.flat())) as [Cell[], Cell[]];
    ways.forEach((list, n) => list.forEach((w) => mine.set(nodeOf(sides[n]!.k, w.w), w.ways.flatMap((l, v) => (meets(l, rests[(1 - n) as 0 | 1], room) ? [] : [v])))));
    let full = false;
    for (const u of ways[0]!) {
      yield;
      for (const [v, l] of u.ways.entries()) {
        if (!mine.get(nodeOf(i, u.w))!.includes(v) || !meets(l, whole[1], room)) continue;
        for (const o of ways[1]!) for (const [x, r] of o.ways.entries()) {
          if (++tries > TRIES) full = true;
          if (!full && mine.get(nodeOf(j, o.w))!.includes(x) && meets(l, r, room)) more.push([nodeOf(i, u.w), v, nodeOf(j, o.w), x]);
        }
      }
    }
    const clear = !hits[0]!.length && !hits[1]!.length;
    if (clear) pair.state = 'path';
    if (full) continue;
    // 앞의 쌍들과 함께 고를 수 있으면 받아들인다
    const both = new Map(nodes);
    for (const [n, l] of mine) both.set(n, (both.get(n) ?? l).filter((v) => l.includes(v)));
    const next = new Map([...bans].map(([n, m]) => [n, new Map([...m].map(([v, l]) => [v, [...l]]))]));
    const ban = (n: string, v: number, m: string, x: number): void => ((own) => void (own.get(v) ?? own.set(v, []).get(v)!).push([m, x]))(next.get(n) ?? next.set(n, new Map()).get(n)!);
    for (const [n, v, m, x] of more) (ban(n, v, m, x), ban(m, x, n, v));
    const got = [...both.values()].every((l) => l.length) ? chosen(both, next) : null;
    if (!got) continue;
    for (const [n, l] of both) nodes.set(n, l);
    [bans, picked] = [next, got];
    open.push({ pair, own: [...mine.keys()] });
  }
  // 처음 고른 것은 앞의 것을 그대로 두느라 뒤의 것을 여럿 돌릴 수 있다: 하나씩 먼저 돌려 보고 가장 적게 돌리는 것을 쓴다
  const turns = (m: ReadonlyMap<string, number>): number => [...m.values()].filter(Boolean).length;
  const doubt = [...bans.keys()].filter((n) => nodes.get(n)!.length > 1);
  for (const n of doubt.slice(0, TURNS)) {
    if (turns(picked) < 2) break;
    yield;
    const other = chosen(nodes, bans, n);
    if (other && turns(other) < turns(picked)) picked = other;
  }
  for (const { pair, own } of open) {
    const flips = own.flatMap((n) => (picked.get(n) ? [n.split(' ').map(Number) as [number, number]] : []));
    if (pair.state === 'path' && !flips.length) continue;
    pair.flips = flips.map(([k, i]) => ({ crane: all[k]!.name, no: all[k]!.works[i]!.no }));
    pair.state = 'turn';
  }
  return out;
}
