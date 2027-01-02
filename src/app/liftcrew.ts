/**
 * 크레인 여러 대로 나누기(129차, 순수 — DOM 없음): 놓을 수 있는 데 안에서, 들 것마다 적어도 한 대가 들 수 있게 크레인의 자리를 고르고, 적어도 몇 대가 드는지를 함께 낸다. 자리의 크기와 반경은 liftplace.ts, 들 수 있는지는 부르는 쪽(liftjobs.ts)이 그 자리에 놓고 처음부터 다시 잰 것이다.
 *
 * - 고르는 법: 놓을 자리를 찾을 때와 같은 자리들을 본다. 아직 들지 못한 것을 가장 많이 드는 자리를 하나씩 고르고, 나머지가 다 드는 대는 뺀다. 그 뒤 한 대 적게 되는 짜임이 있는지를 가장 적은 자리에서만 드는 것부터 대어 본다.
 *   그만큼 적게 되면 다시 그보다 하나 적게 본다. 끝으로 저마다 꼭 맡아야 하는 것에서 반경이 더 많이 남는 자리로 옮긴다. 가장 적은 수라고 약속하지 않는다
 * - 적어도 드는 수(least): 어느 두 개도 한 자리에서 함께 들 수 없는 것들의 수다. 놓을 데를 모두 덮는 칸마다, 그 칸의 어딘가에서 들 수도 있는 것을 센다: 칸의 가운데에서 잰 반경에 칸의 반지름만큼을 봐준다. 함께 든 칸이 하나도 없으면 정말 함께 들 수 없다.
 *   붐의 길과 건물에 걸리는지는 보지 않으므로 정말로 드는 수는 이보다 많을 수 있다. 고른 수와 같으면 그보다 적게는 되지 않는다
 * - 함께 서 있으면 차지하는 크기와 뒤로 도는 원이 서로 겹치지 않는 자리만 쓴다. 차례로 쓰면(turns) 겹쳐도 된다
 * - 들 수 없는 것의 까닭: 무게 · 높이는 반경을 아무리 줄여도 안 되는 것, 반경은 놓을 데의 어디에서도 모자란 것, 나머지는 놓을 자리가 걸리거나 붐의 길이 막힌 것이다. 앞의 셋은 자리를 더 잘게 나눠도 그대로지만 뒤의 둘은 본 자리에서만이다
 * - 일의 양: 자리의 수(놓을 데와 크레인마다 1,500 ~ 12,000) × 들 것, 길까지 다시 재는 것은 많아야 LIFTS번
 */
import type { BodyRow, RateChart } from './liftbook';
import type { LiftRule, LiftYard, P2 } from './liftgauge';
import type { Arena, PairState } from './liftmeet';
import { anglesOf, away, type Block, clash, closeTo, frameOf, Ground, type PlaceLoad, POINT, pointsIn, ringsOf, risesOf, type Seated, type SeatWhy, type Span, spans, spare, stepFor, within, type Zone } from './liftplace';
import type { Paced } from './plancut';

/** 쓸 수 있는 크레인의 종류. 같은 것을 몇 대든 세울 수 있는 것으로 본다 */
export interface CrewKind {
  name: string;
  charts: readonly RateChart[];
  body?: BodyRow | undefined;
}
export interface CrewAsk {
  kinds: readonly CrewKind[];
  zones: readonly Zone[];
  blocks: readonly Block[];
  yards: readonly LiftYard[];
  loads: readonly PlaceLoad[];
  rule: LiftRule;
  snap: (at: P2) => P2;
  /** 그 종류를 그 자리에 놓으면 몇째 것을 들 수 있는지(처음부터 다시 잰다) */
  lifts: (kind: number, i: number, at: P2, z: number) => boolean;
  /** 차례로 쓴다: 서로 겹쳐도 된다 */
  turns?: boolean | undefined;
}
export interface CrewMate {
  kind: number;
  zone: Zone;
  at: P2;
  angle?: number;
}
/** 들지 못하는 까닭: 무게 · 후크의 높이 · 반경 · 놓을 자리가 걸림 · 붐의 길 */
export type MissWhy = 'kg' | 'high' | 'reach' | 'seat' | 'path';
export interface CrewMiss {
  i: number;
  why: MissWhy;
  /** 무게(kg)나 높이(m): 드는 데 있어야 하는 것과 될 수 있는 것. 반경이면 모자란 만큼(m — 본 자리 가운데 가장 가까운 데) */
  need?: number;
  have?: number;
  /** 걸린 까닭 */
  seat?: SeatWhy;
  /** 길이 막힌 것을 본 자리 */
  from?: CrewMate;
}
export interface Crew {
  mates: CrewMate[];
  /** 들지 못하는 것들 */
  missed: CrewMiss[];
  /** 나머지를 드는 데 적어도 드는 수와, 어느 둘도 함께 들 수 없는 것들(loads의 차례) */
  least: number;
  apart: number[];
  /** 나눠 본 칸(m) */
  step: number;
}
/** 길까지 다시 재어 볼 수 */
const LIFTS = 30_000;
/** 한 대를 고르는 동안 걸리는지 새로 볼 자리의 수 */
const SEATS = 20_000;
/** 겹쳐 남은 것마다 더 넣어 볼 묶음의 수 */
const TWINS = 24;
type Bits = Uint32Array;
const has = (b: Bits, i: number): boolean => ((b[i >>> 5]! >>> (i & 31)) & 1) === 1;
const put = (b: Bits, i: number): void => void (b[i >>> 5]! |= 1 << (i & 31));
const ones = (v: number): number => {
  const a = v - ((v >>> 1) & 0x55555555);
  const b = (a & 0x33333333) + ((a >>> 2) & 0x33333333);
  return (((b + (b >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
};
const count = (b: Bits): number => b.reduce((n, v) => n + ones(v), 0);
/** a에도 b에도 든 것의 수 */
const both = (a: Bits, b: Bits): number => {
  let n = 0;
  for (let k = 0; k < a.length; k++) n += ones(a[k]! & b[k]!);
  return n;
};
const inside = (a: Bits, b: Bits): boolean => a.every((v, k) => (v & ~b[k]!) === 0);
const less = (a: Bits, b: Bits): Bits => a.map((v, k) => v & ~b[k]!);
const list = (b: Bits): number[] => {
  const out: number[] = [];
  b.forEach((v, k) => {
    for (let w = v; w; w &= w - 1) out.push(k * 32 + 31 - Math.clz32(w & -w));
  });
  return out;
};

/** 종류와 놓을 데마다 한 번만 셈하는 것 */
interface Yard {
  kind: number;
  zone: Zone;
  own: Span[][];
  ground: Ground;
  angles: number[];
  step: number;
}
/** 볼 자리 하나 */
interface Cand {
  from: Yard;
  at: P2;
  /** 무게와 반경과 높이로는 들 수 있는 것들 */
  set: Bits;
  /** 길까지 재어 본 것들 */
  yes: Bits | null;
  no: Bits | null;
  seat: Seated | null;
  /** 혼자일 때 놓을 수 있는 각들. 다른 크레인과 겹칠 때만 모두 본다 */
  ways: number[] | null;
}
/** 세운 것 */
interface Mate {
  cand: Cand;
  angle?: number;
}

export function* crewOf({ kinds, zones, blocks, yards, loads, rule, snap, lifts, turns }: CrewAsk): Paced<Crew> {
  const size = Math.ceil(loads.length / 32);
  const none = (): Bits => new Uint32Array(size);
  let spent = 0;
  // ───────── 볼 자리마다 무엇을 들 수 있는지 ─────────
  const places = kinds.flatMap((kind, k) => zones.map((zone): Yard => ({
    kind: k, zone, own: loads.map((l) => spans(l, kind.charts, zone.z, rule)), ground: new Ground(blocks, zone.z, yards), angles: anglesOf([zone.ring], closeTo(zone, blocks)), step: stepFor(zone, loads.length * kind.charts.length),
  })));
  const cands: Cand[] = [];
  /** 가장 가까이 간 자리에서 남는 반경 */
  const closest = loads.map(() => -Infinity);
  /** 칸 하나만큼 옮기면 들 수도 있는 자리들 */
  const brink = loads.map((): { from: Yard; at: P2; left: number }[] => []);
  /** 그 칸의 어딘가에서는 그 자리에서보다 더 들 수도 있는 자리들 */
  const loose: { from: Yard; at: P2; set: Bits; n: number }[] = [];
  /** 자리 하나를 본다 */
  const add = (from: Yard, p: P2, coarse: boolean): void => {
    const at = snap(p);
    if (!within(from.zone.ring, ...at)) return;
    const [set, more] = [none(), none()];
    let [n, all] = [0, 0];
    for (let i = 0; i < loads.length; i++) {
      const left = spare(loads[i]!, from.own[i]!, at);
      if (left > closest[i]!) closest[i] = left;
      if (left >= 0) (put(set, i), n++);
      if (!coarse || left <= 0 - from.step) continue;
      brink[i]!.push({ from, at, left });
      if (left > -0.71 * from.step) (put(more, i), all++);
    }
    if (n) cands.push({ from, at, set, yes: null, no: null, seat: null, ways: null });
    if (all > n) loose.push({ from, at, set: more, n: all });
  };
  /** 자리 하나의 둘레를 아홉으로 더 나눠 본다. 이미 본 데에 붙은 것이면 하지 않는다 */
  const fine: { from: Yard; at: P2 }[] = [];
  const finely = (from: Yard, at: P2): boolean => {
    if (fine.some((t) => t.from === from && Math.max(Math.abs(t.at[0] - at[0]), Math.abs(t.at[1] - at[1])) < from.step * 0.9)) return false;
    fine.push({ from, at });
    for (let k = 0; k < 81; k++) add(from, [at[0] + (((k % 9) - 4) * from.step) / 9, at[1] + ((Math.floor(k / 9) - 4) * from.step) / 9], false);
    return true;
  };
  for (const from of places) for (const [n, p] of (yield* pointsIn(from.zone, from.step, kinds[from.kind]!.body, ringsOf(loads, from.own))).entries()) {
    if (n % 32 === 0) yield;
    add(from, p, true);
  }
  const bodyOf = (c: Cand): BodyRow | undefined => kinds[c.from.kind]!.body;
  /** 이미 세운 크레인과 겹쳐 서지 못한 것이 있었는지 */
  let crowded = false;
  /** 그 자리에 세운다. 이미 세운 것과 겹치면 다른 각으로 돌려 본다 */
  const stand = (c: Cand, mates: readonly Mate[]): Mate | null => {
    const body = bodyOf(c);
    const { ground, zone, angles } = c.from;
    c.seat ??= ground.seat(c.at, body, [zone], angles);
    if (c.seat.why) return null;
    const { angle: first } = c.seat;
    // 크기를 넣지 않은 종류도 가운데에는 서 있다(132차)
    const others = turns ? [] : mates.map(({ cand, angle = 0 }) => ({ at: cand.at, angle, body: bodyOf(cand) ?? POINT }));
    const clear = (angle: number): boolean => !others.some((o) => clash({ at: c.at, angle, body: body ?? POINT }, o));
    if (!body || first === undefined) {
      if (clear(first ?? 0)) return { cand: c, ...(first === undefined ? {} : { angle: first }) };
      crowded = true;
      return null;
    }
    const angle = clear(first) ? first : (c.ways ??= angles.filter((a) => a !== first && !ground.seat(c.at, body, [zone], [a]).why)).find(clear);
    if (angle === undefined) crowded = true;
    return angle === undefined ? null : { cand: c, angle };
  };
  /** 길까지 재어 들 수 있는지 */
  const test = (c: Cand, i: number): boolean => {
    if (!has(c.set, i)) return false;
    if (c.yes && has(c.yes, i)) return true;
    if (c.no && has(c.no, i)) return false;
    spent++;
    const ok = lifts(c.from.kind, i, c.at, c.from.zone.z);
    put(ok ? (c.yes ??= none()) : (c.no ??= none()), i);
    return ok;
  };
  const able = (c: Cand): Bits => (c.no ? less(c.set, c.no) : c.set);
  /** 이것들을 들 때 반경이 가장 적게 남는 것 */
  const margin = (c: Cand, of: Bits): number => list(of).reduce((m, i) => Math.min(m, spare(loads[i]!, c.from.own[i]!, c.at)), Infinity);

  // ───────── 하나씩 고른다 ─────────
  function* next(left: Bits, mates: readonly Mate[]): Paced<Mate | null> {
    const order = cands.flatMap((c) => ((n) => (n ? [{ c, n, left: 0 }] : []))(c.seat?.why ? 0 : both(able(c), left))).sort((a, b) => b.n - a.n);
    if (!order.length) return null;
    // 같은 수를 드는 자리 가운데에서는 반경이 넉넉한 것부터
    const top = order.filter((x) => x.n === order[0]!.n);
    const every = Math.ceil(top.length / 400);
    for (const [k, x] of top.entries()) {
      if (k % 32 === 0) yield;
      x.left = k % every ? -Infinity : margin(x.c, able(x.c).map((v, w) => v & left[w]!));
    }
    top.sort((a, b) => b.left - a.left);
    const line = [...top, ...order.slice(top.length)];
    let best: { mate: Mate; n: number } | null = null;
    const tried: Cand[] = [];
    let [looked, sat] = [0, 0];
    // 가까이 붙은 자리는 함께 막히기 쉬워 떨어진 것부터
    for (const gap of [4, 1, 0]) for (const { c, n } of line) {
      if (best && n <= best.n) break;
      if (looked >= (best ? 24 : 160) || sat > SEATS) return best?.mate ?? null;
      if (c.seat?.why || tried.includes(c) || (gap && tried.some((t) => t.from === c.from && Math.hypot(t.at[0] - c.at[0], t.at[1] - c.at[1]) < gap * c.from.step))) continue;
      if (!c.seat && ++sat % 8 === 0) yield;
      const mate = stand(c, mates);
      if (!mate) continue;
      tried.push(c);
      looked++;
      let got = 0;
      let rest = n;
      for (const i of list(able(c))) {
        if (!has(left, i)) continue;
        if (spent % 8 === 0) yield;
        rest--;
        if (test(c, i)) got++;
        else if (best && got + rest <= best.n) break;
      }
      if (got > (best?.n ?? 0)) best = { mate, n: got };
    }
    return best?.mate ?? null;
  }
  let left: Bits = none();
  loads.forEach((_, i) => put(left, i));
  let mates: Mate[] = [];
  function* pick(): Paced<void> {
    while (count(left)) {
      const mate = yield* next(left, mates);
      if (!mate) return;
      mates.push(mate);
      left = less(left, mate.cand.yes!);
    }
  }
  yield* pick();
  // 남은 것: 좁은 틈에 꼭 맞는 데나 반경의 끝이 칸의 사이에 있을 수 있다. 가까이 간 자리의 둘레를 더 나눠 본다
  for (const i of list(left)) {
    let more = 0;
    for (const { from, at } of brink[i]!.sort((a, b) => b.left - a.left)) {
      if (more >= 60) break;
      yield;
      if (finely(from, at)) more++;
    }
  }
  if (fine.length) yield* pick();
  /** 어느 자리에서든 무게와 반경과 높이로는 들 수 있는 것들과, 그 가운데 정말 드는 것들 */
  const seen = none();
  for (const c of cands) for (let k = 0; k < size; k++) seen[k]! |= c.set[k]!;
  let goal = less(seen, left);
  // ───────── 나머지가 다 드는 대는 뺀다 ─────────
  function* trim(all: Mate[]): Paced<Mate[]> {
    for (const { cand } of all) for (const i of list(cand.set)) {
      if (spent % 8 === 0) yield;
      if (has(goal, i)) test(cand, i);
    }
    let kept = all;
    for (;;) {
      const spareOne = kept.findIndex((m) => list(m.cand.yes ?? none()).every((i) => !has(goal, i) || kept.some((o) => o !== m && !!o.cand.yes && has(o.cand.yes, i))));
      if (spareOne < 0) return kept;
      kept = kept.filter((_, k) => k !== spareOne);
    }
  }
  mates = yield* trim(mates);

  // ───────── 한 대 적게 되는지 ─────────
  const failed: Cand[] = [];
  /** 혼자면 들 수 있는데 먼저 고른 크레인과 겹쳐 남은 것들 */
  const alone = none();
  const farFromFailed = (c: Cand): number => failed.reduce((m, f) => (f.from === c.from ? Math.min(m, Math.hypot(f.at[0] - c.at[0], f.at[1] - c.at[1])) : m), 1e9);
  function* fewer(most: number): Paced<Mate[] | null> {
    for (let round = 0; round < 12 && spent < LIFTS; round++) {
      // 같은 것을 드는 자리끼리 묶고, 다른 묶음이 다 드는 묶음은 뺀다
      const groups = new Map<string, { set: Bits; n: number; all: Cand[] }>();
      for (const [k, c] of cands.entries()) {
        if (k % 256 === 0) yield;
        if (c.seat?.why) continue;
        const set = able(c).map((v, w) => v & goal[w]!);
        const n = count(set);
        const key = n ? set.join() : '';
        if (key) (groups.get(key) ?? groups.set(key, { set, n, all: [] }).get(key)!).all.push(c);
      }
      const pool: { set: Bits; n: number; all: Cand[] }[] = [];
      const sorted = [...groups.values()].sort((a, b) => b.n - a.n);
      /** 세울 수 있는 자리가 있으면 묶음을 넣는다 */
      const enter = function* (g: (typeof pool)[number], twin = false): Paced<boolean> {
        if (pool.some((p) => (twin ? p.set === g.set : inside(g.set, p.set)))) return false;
        yield;
        // 세울 수 있는 자리 몇. 막힌 것을 본 데에서 먼 쪽이 앞
        const far = failed.length ? [...g.all].sort((a, b) => farFromFailed(b) - farFromFailed(a)) : g.all;
        const some: Cand[] = [];
        for (let k = 0, sat = 0; k < far.length + 64 && some.length < 24 && sat < 400; k++) {
          // 먼저 고루 흩어진 것들을, 그다음 차례로
          const c = far[k < 64 ? Math.floor(((k * 0.6180339887) % 1) * far.length) : k - 64]!;
          if (some.includes(c)) continue;
          if (!c.seat && ++sat % 16 === 0) yield;
          if (stand(c, [])) some.push(c);
        }
        if (some.length) pool.push({ ...g, all: some });
        return some.length > 0;
      };
      for (const g of sorted.slice(0, 2000)) {
        if (pool.length >= 300) break;
        yield* enter(g);
      }
      // 적은 자리에서만 드는 것은 수가 적은 묶음에만 들어 있다
      for (const i of list(goal)) {
        let own = pool.reduce((n, p) => n + Number(has(p.set, i)), 0);
        for (const g of sorted) {
          if (own >= 6) break;
          if (has(g.set, i) && (yield* enter(g))) own++;
        }
      }
      // 먼저 놓은 것과 겹쳐 남았던 것은, 더 많이 드는 묶음이 있어도 덜 드는 자리에서만 겹치지 않고 설 수 있다(133차)
      // 나머지를 맡을 것도 그렇다: 저만 드는 데가 남의 자리에서 가장 멀다
      if (!turns && count(alone)) for (const [l, most_, of] of [[list(alone), TWINS, sorted], [list(goal), 6, [...sorted].reverse()]] as const) for (const i of l) {
        let own = 0;
        for (const g of of) {
          if (own >= most_) break;
          if (has(g.set, i) && (yield* enter(g, true))) own++;
        }
      }
      let nodes = 0;
      const walk = function* (need: Bits, chosen: readonly Mate[]): Paced<readonly Mate[] | null> {
        const rest = count(need);
        if (!rest) return chosen;
        if (chosen.length >= most || ++nodes > 3000) return null;
        if (nodes % 16 === 0) yield;
        const more = pool.map((g) => ({ g, n: both(g.set, need) })).filter((x) => x.n);
        if (more.reduce((m, x) => Math.max(m, x.n), 0) * (most - chosen.length) < rest) return null;
        // 가장 적은 자리에서만 드는 것부터
        const pick = list(need).reduce<{ i: number; n: number }>((m, i) => ((n) => (n < m.n ? { i, n } : m))(more.reduce((n, x) => n + Number(has(x.g.set, i)), 0)), { i: -1, n: Infinity });
        for (const { g } of more.filter((x) => has(x.g.set, pick.i)).sort((a, b) => b.n - a.n)) {
          // 이미 세운 것에 가까운 자리부터: 빈 데를 남기지 않아야 뒤의 것이 설 데가 있다
          const line = turns || !chosen.length ? g.all : g.all.map((c) => ({ c, far: chosen.reduce((m, o) => Math.min(m, Math.hypot(o.cand.at[0] - c.at[0], o.cand.at[1] - c.at[1])), Infinity) })).sort((a, b) => a.far - b.far).map((x) => x.c);
          for (let k = 0, tries = 0; k < line.length && tries < 5; k++) {
            const mate = stand(line[k]!, chosen);
            if (!mate) continue;
            tries++;
            crowded = false;
            const got = yield* walk(less(need, g.set), [...chosen, mate]);
            if (got) return got;
            // 뒤의 것이 이것과 겹쳐 서지 못한 때만 같은 것을 드는 다른 자리를 대어 본다
            if (!crowded) break;
          }
        }
        return null;
      };
      const got = yield* walk(goal, []);
      if (!got) return null;
      // 길까지 다시 재어 모두 들 때만
      let sure = true;
      for (const i of list(goal)) {
        if (spent % 8 === 0) yield;
        if (!got.some((m) => test(m.cand, i))) sure = false;
      }
      if (sure) return [...got];
      for (const { cand } of got) if (cand.no) failed.push(cand);
    }
    return null;
  }
  // 혼자면 들 수 있는데 먼저 고른 크레인과 겹쳐 남은 것: 가장 들기 어려운 것부터 다시 짠다
  for (const i of list(left)) {
    const tried: Cand[] = [];
    for (const c of cands) {
      if (tried.length >= 48) break;
      if (c.seat?.why || !has(able(c), i) || tried.some((t) => t.from === c.from && Math.hypot(t.at[0] - c.at[0], t.at[1] - c.at[1]) < c.from.step)) continue;
      yield;
      if (!stand(c, [])) continue;
      tried.push(c);
      if (!test(c, i)) continue;
      put(alone, i);
      break;
    }
  }
  const shy = list(alone);
  if (shy.length) {
    const was = goal;
    goal = was.map((v, k) => v | alone[k]!);
    let got: Mate[] | null = null;
    for (let most = mates.length; !got && most <= mates.length + Math.min(4, shy.length); most++) got = yield* fewer(most);
    if (got) mates = yield* trim(got);
    else goal = was;
  }
  const { least, apart } = yield* leastFor(kinds, places, loads, goal, rule);
  for (let again = false; mates.length > Math.max(1, least); ) {
    const got = yield* fewer(mates.length - 1);
    if (got) mates = yield* trim(got);
    else if (again) break;
    else {
      // 칸의 사이에 더 많이 드는 데가 있을 수 있다: 본 자리의 어느 것도 다 들지 못한 묶음의 둘레를 더 나눠 본다
      again = true;
      let more = 0;
      const known = [...new Map(cands.map((c) => [c.set.join(), c.set])).values()];
      const held = new Map<string, boolean>();
      for (const { from, at, set } of loose.sort((a, b) => b.n - a.n)) {
        if (more >= 60) break;
        yield;
        const key = set.join();
        if (!held.has(key)) held.set(key, known.some((b) => inside(set, b)));
        if (!held.get(key) && finely(from, at)) more++;
      }
    }
  }
  // ───────── 꼭 맡아야 하는 것에서 반경이 더 남는 자리로 ─────────
  for (let k = 0; k < mates.length; k++) {
    const mine = mates[k]!;
    const rest = mates.filter((m) => m !== mine);
    const must = goal.map((v, w) => v & ~rest.reduce((s, m) => s | m.cand.yes![w]!, 0));
    let most = margin(mine.cand, must) + 0.25;
    const better: { c: Cand; left: number }[] = [];
    for (const [n, c] of cands.entries()) {
      if (n % 256 === 0) yield;
      if (c.seat?.why || !inside(must, able(c))) continue;
      const own = margin(c, must);
      if (own > most) better.push({ c, left: own });
    }
    let looked = 0;
    for (const { c } of better.sort((a, b) => b.left - a.left)) {
      if (looked >= 12) break;
      yield;
      const mate = stand(c, rest);
      if (!mate) continue;
      looked++;
      if (!list(must).every((i) => test(c, i))) continue;
      mates[k] = mate;
      most = Infinity;
      break;
    }
  }
  mates = yield* trim(mates);

  const shown = ({ cand, angle }: Mate): CrewMate => ({ kind: cand.from.kind, zone: cand.from.zone, at: cand.at, ...(angle === undefined ? {} : { angle }) });
  const missed = loads.flatMap((load, i): CrewMiss[] => {
    if (has(goal, i)) return [];
    if (!has(seen, i)) return [whyNot(load, i, kinds, zones, rule, closest[i]!)];
    // 혼자면 들 수 있는데 막은 것은 먼저 고른 크레인이다
    if (has(alone, i)) return [{ i, why: 'seat', seat: 'crane' }];
    const on = cands.filter((c) => has(c.set, i));
    const stuck = on.find((c) => c.no && has(c.no, i));
    if (stuck) return [{ i, why: 'path', from: shown(stand(stuck, []) ?? { cand: stuck }) }];
    return [{ i, why: 'seat', seat: on.find((c) => c.seat?.why)?.seat!.why ?? 'out' }];
  });
  return { mates: mates.map(shown), missed, least, apart, step: places.reduce((m, p) => Math.max(m, p.step), 0) };
}

/** 함께 서 있는 크레인 하나: 가운데와, 맡은 것마다 붐과 매단 것이 닿는 데까지의 반지름. idle은 쉬고 있어도 차지하는 반지름 */
export interface Sweeper {
  name: string;
  at: P2;
  idle: number;
  works: readonly { no: string; r: number }[];
  /** 맡은 것마다 지나는 데(132차 — liftmeet.ts). 붐의 치수를 넣지 않았으면 없다 */
  arena?: Arena | undefined;
  /** 넣지 않은 것: 차지하는 크기(가운데만 봄), 뒤로 도는 반지름 */
  bare?: 'body' | 'tail';
  /** 꼭대기 높이를 넣지 않았다(133차): 기둥을 끝없이 높은 것으로 보고, 붐 위로 솟은 것과 줄은 보지 않는다 */
  headless?: true;
}
/** 두 크레인: 사이의 거리와, 서로 닿지 않는 데 모자란 만큼(0보다 크면 함께 돌 때 닿을 수 있다). 그때의 맡은 것들 */
export interface SweepPair {
  one: string;
  two: string;
  far: number;
  over: number;
  ones: string[];
  twos: string[];
  /** 높이와 도는 쪽까지 본 답(132차) */
  state?: PairState;
  /** 아무것도 들지 않을 때도 닿을 수 있다 */
  rest?: true;
  /** 반대쪽으로 돌리면 닿지 않는 것들 */
  flips?: { crane: string; no: string }[];
  /** 굵기를 넣지 않아 가운데만 본 크레인과, 뒤로 도는 데를 보지 않은 크레인 */
  bare?: Partial<Record<'body' | 'tail', string[]>>;
  /** 꼭대기 높이를 넣지 않은 크레인 */
  headless?: string[];
}
/** 두 대씩 반경으로만. 떨어져 있다고 한 것만 정말이고, 나머지는 liftmeet.ts가 높이와 도는 쪽으로 다시 본다 */
export function pairsOf(all: readonly Sweeper[], room: number): SweepPair[] {
  const most = ({ idle, works }: Sweeper): number => works.reduce((m, w) => Math.max(m, w.r), idle);
  return all.flatMap((a, i) => all.slice(i + 1).map((b): SweepPair => {
    const far = Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]);
    const by = (own: Sweeper, other: Sweeper): string[] => own.works.filter((w) => w.r + most(other) + room > far).map((w) => w.no);
    const bare = (['body', 'tail'] as const).flatMap((k) => ((l) => (l.length ? [[k, l] as const] : []))([a, b].filter((s) => s.bare === k).map((s) => s.name)));
    return { one: a.name, two: b.name, far, over: most(a) + most(b) + room - far, ones: by(a, b), twos: by(b, a), ...(bare.length ? { bare: Object.fromEntries(bare) } : {}), ...((l) => (l.length ? { headless: l } : {}))([a, b].filter((s) => s.headless).map((s) => s.name)) };
  }));
}

/** 본 자리의 어디에서도 반경 안에 들지 않는 것의 까닭 */
function whyNot(load: PlaceLoad, i: number, kinds: readonly CrewKind[], zones: readonly Zone[], rule: LiftRule, left: number): CrewMiss {
  const need = load.load.kg + load.load.more;
  const rows = kinds.flatMap((k) => k.charts.flatMap((c) => c.rows));
  const most = rows.reduce((m, r) => Math.max(m, r.kg * rule.use), 0);
  if (most * (1 + 1e-9) < need) return { i, why: 'kg', need, have: most };
  const strong = rows.filter((r) => r.kg * rule.use * (1 + 1e-9) >= need);
  const tall = zones.flatMap((z) => ((up) => (up ? [Math.max(up[0], load.yards ? up[1] : -Infinity)] : []))(risesOf(load, z.z, rule))).reduce((m, v) => Math.min(m, v), Infinity);
  const high = strong.reduce((m, r) => Math.max(m, r.high ?? Infinity), -Infinity);
  if (left === -Infinity && high < tall) return { i, why: 'high', need: tall, have: high };
  return { i, why: 'reach', ...(Number.isFinite(left) ? { need: 0 - left } : {}) };
}

/** 어느 둘도 한 자리에서 함께 들 수 없는 것들 */
function* leastFor(kinds: readonly CrewKind[], places: readonly Yard[], loads: readonly PlaceLoad[], goal: Bits, rule: LiftRule): Paced<{ least: number; apart: number[] }> {
  const ids = list(goal);
  if (!ids.length) return { least: 0, apart: [] };
  const cells = ids.map((): number[] => []);
  let at = 0;
  for (const { kind, zone, step } of places) {
    const body = kinds[kind]!.body;
    const wide = ids.map((i) => spans(loads[i]!, kinds[kind]!.charts, zone.z, rule, true));
    // 차지하는 크기가 놓을 데의 안에 있으려면 가운데가 둘레에서 이만큼은 들어가야 한다
    const inset = body ? Math.max(Math.min(body.long, body.wide) / 2, body.tail ?? 0) : 0;
    const slack = (step * Math.SQRT2) / 2 + 1e-5;
    const [x0, y0, x1, y1] = frameOf(zone.ring);
    for (let y = y0 + step / 2; y < y1 + step / 2; y += step) {
      yield;
      for (let x = x0 + step / 2; x < x1 + step / 2; x += step) {
        const edge = zone.ring.reduce((m, p, k) => ((q) => Math.min(m, away(x, y, p[0], p[1], q[0], q[1])))(zone.ring[(k + 1) % zone.ring.length]!), Infinity);
        if ((within(zone.ring, x, y) ? edge : 0 - edge) < inset - slack) continue;
        for (let n = 0; n < ids.length; n++) if (spare(loads[ids[n]!]!, wide[n]!, [x, y]) >= 0 - slack) cells[n]!.push(at);
        at++;
      }
    }
  }
  const bits = cells.map((l) => {
    const b: Bits = new Uint32Array(Math.ceil(at / 32));
    for (const c of l) put(b, c);
    return b;
  });
  const order = ids.map((_, n) => n).sort((a, b) => cells[a]!.length - cells[b]!.length);
  let best: number[] = [];
  /** 적은 데에서만 드는 것부터 서로 만나지 않는 것을 모은다 */
  const gather = (first: number): number[] => {
    const all = Uint32Array.from(bits[first]!);
    const got = [first];
    for (const n of order) {
      if (n === first || both(all, bits[n]!)) continue;
      got.push(n);
      bits[n]!.forEach((v, k) => (all[k]! |= v));
    }
    return got;
  };
  for (const n of order.slice(0, 40)) {
    yield;
    const got = gather(n);
    if (got.length > best.length) best = got;
  }
  // 적으면 모두 대어 본다
  if (ids.length <= 30) {
    const meets = bits.map((a) => bits.map((b) => both(a, b) > 0));
    let nodes = 0;
    const walk = function* (rest: readonly number[], got: readonly number[]): Paced<void> {
      if (got.length > best.length) best = [...got];
      if (++nodes % 256 === 0) yield;
      for (let k = 0; k < rest.length && got.length + rest.length - k > best.length && nodes < 50_000; k++) yield* walk(rest.slice(k + 1).filter((n) => !meets[rest[k]!]![n]), [...got, rest[k]!]);
    };
    yield* walk(order, []);
  }
  return { least: best.length, apart: best.map((n) => ids[n]!).sort((a, b) => a - b) };
}
