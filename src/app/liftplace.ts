/**
 * 크레인을 놓을 자리(128차, 순수 — DOM 없음): 사람이 그린 「놓을 수 있는 데」 안에서, 크레인이 차지하는 크기가 밖으로 나가거나 건물과 쌓아 두는 곳에 걸리지 않고, 들 것을 모두 들 수 있는 자리를 찾는다. 들 수 있는지는 liftgauge.ts와 liftstage.ts가 그 자리에 놓고 처음부터 다시 잰 것이다.
 *
 * - 찾는 법: 놓을 수 있는 데를 칸으로 나누고(들 것의 수와 넓이에 따라 0.3 m부터) 둘레를 따라 붙인 자리와, 들 것이 적으면 허락된 반경의 원끼리 만나는 자리를 더한다. 부재마다 정격 표가 허락하는 반경까지 몇 m 남는지를 세어, 모두 남고 가장 적게 남는 것이 큰 자리부터 본다.
 *   좋은데 걸린 자리의 둘레는 칸을 아홉으로 더 나눠 보고, 좋은 것에서는 칸보다 잘게 옮겨 본다.
 *   그 가운데 붐의 길까지 다시 재어 모두 들 수 있는 첫 자리가 답이다. 찾지 못했다고 없는 것은 아니므로 얼마나 잘게 보았는지를 함께 준다
 * - 차지하는 크기: 아우트리거를 편 네모(놓을 데의 변들과 건물의 흔한 방향과 15°마다의 각으로 돌려 본다)와 뒤로 도는 원이 모두 놓을 데 하나의 안에 있어야 한다. 걸치면 안 되는 것은 크레인이 놓인 높이보다 5 cm 넘게 올라온 모든 부재(다 지은 것까지)를 위에서 본 그림자와 쌓아 두는 곳이다
 * - 답은 파일의 좌표에서 1 cm(피트 파일은 0.01 ft)에 맞춘 자리다: 적힌 수로 크레인을 놓아도 같은 답이 나온다. 맞춘 뒤의 자리에서 모두 잰다
 * - 바닥이 버티는지, 들어오고 나갈 길이 있는지는 보지 않는다
 * - 일의 양: 칸의 수(1,500, 들 것이 적으면 12,000까지) × 부재 × 표, 다시 재는 자리는 많아야 48곳
 */
import type { BodyRow, RateChart } from './liftbook';
import type { LiftLoad, LiftRule, LiftYard, P2 } from './liftgauge';
import { FLOOR } from './liftstage';
import { Cover, type Segs } from './planarea';
import type { Paced } from './plancut';

/** 위에서 본 그림자 하나: 가장 높은 데와 상자 */
export interface Block {
  id: number;
  top: number;
  box: readonly [number, number, number, number];
  segs: () => Segs;
}
export interface Zone {
  name: string;
  z: number;
  ring: readonly P2[];
}
/** 걸린 까닭: 놓을 데의 밖 · 건물 · 쌓아 두는 곳 */
export type SeatWhy = 'out' | 'house' | 'yard';
export interface Seated {
  /** 긴 쪽이 향한 각(라디안) */
  angle?: number;
  why?: SeatWhy;
  who?: number;
}
const TINY = 1e-6;
const away = (x: number, y: number, a: number, b: number, c: number, d: number): number => ((l) => ((k) => Math.hypot(x - a - (c - a) * k, y - b - (d - b) * k))(l > 0 ? Math.min(1, Math.max(0, ((x - a) * (c - a) + (y - b) * (d - b)) / l)) : 0))((c - a) ** 2 + (d - b) ** 2);
const within = (ring: readonly P2[], x: number, y: number): boolean => {
  let odd = false;
  ring.forEach(([ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length]!;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd;
  });
  return odd;
};
const flat = (ring: readonly P2[]): Segs => ring.flatMap((p, i) => ((q) => [p[0], p[1], q[0], q[1]])(ring[(i + 1) % ring.length]!));

/** 놓인 높이 하나의 땅: 걸리는 것들 */
export class Ground {
  private readonly blocks: readonly Block[];
  private readonly covers = new Map<number, Cover>();
  constructor(blocks: readonly Block[], z: number, private readonly yards: readonly LiftYard[]) {
    this.blocks = blocks.filter((b) => b.top > z + FLOOR);
  }
  private covered(b: Block, x: number, y: number): boolean {
    return (this.covers.get(b.id) ?? this.covers.set(b.id, new Cover(b.segs())).get(b.id)!).has(x, y);
  }
  /** 그 자리에 어느 쪽으로든 놓을 수 있는지. zones가 없으면 놓을 데의 밖인지는 보지 않는다 */
  seat([x, y]: P2, body: BodyRow | undefined, zones: readonly Zone[] | null, angles: readonly number[]): Seated {
    const home = zones?.filter((v) => within(v.ring, x, y));
    if (home && !home.length) return { why: 'out' };
    const [long, wide, tail] = [body?.long ?? 0, body?.wide ?? 0, body?.tail ?? 0];
    const far = Math.max(Math.hypot(long, wide) / 2, tail);
    const box = [x - far, y - far, x + far, y + far] as const;
    const edges = this.blocks.filter((b) => b.box[0] < box[2] && b.box[2] > box[0] && b.box[1] < box[3] && b.box[3] > box[1]).map((b) => ({ why: 'house' as const, who: b.id, segs: b.segs(), in: this.covered(b, x, y) }));
    const stacks = this.yards.map(({ box: [a, b, c, d] }) => ({ why: 'yard' as const, who: undefined, segs: [a, b, c, b, c, b, c, d, c, d, a, d, a, d, a, b], in: x >= a && x <= c && y >= b && y <= d }));
    const all = [...edges, ...stacks];
    const on = all.find((e) => e.in || crosses(e.segs, (...s) => away(x, y, ...s) < tail - TINY));
    if (on) return { why: on.why, ...(on.who === undefined ? {} : { who: on.who }) };
    const rings = home?.map((v) => flat(v.ring)).filter((segs) => !crosses(segs, (...s) => away(x, y, ...s) < tail - TINY));
    if (rings && !rings.length) return { why: 'out' };
    if (!body) return {};
    let last: Seated = { why: 'out' };
    for (const angle of angles) {
      const [c, s] = [Math.cos(angle), Math.sin(angle)];
      const hit = (a: number, b: number, p: number, q: number): boolean => inRect((a - x) * c + (b - y) * s, (b - y) * c - (a - x) * s, (p - x) * c + (q - y) * s, (q - y) * c - (p - x) * s, long / 2 - TINY, wide / 2 - TINY);
      if (rings && rings.every((segs) => crosses(segs, hit))) continue;
      const bad = all.find((e) => crosses(e.segs, hit));
      if (!bad) return { angle };
      last = { why: bad.why, ...(bad.who === undefined ? {} : { who: bad.who }) };
    }
    return last;
  }
}
function crosses(segs: readonly number[], hit: (a: number, b: number, c: number, d: number) => boolean): boolean {
  for (let i = 0; i + 3 < segs.length; i += 4) if (hit(segs[i]!, segs[i + 1]!, segs[i + 2]!, segs[i + 3]!)) return true;
  return false;
}
/** 토막이 가운데가 원점인 네모(반 길이 h · 반 폭 w)의 속을 지나는지 */
function inRect(a: number, b: number, c: number, d: number, h: number, w: number): boolean {
  let [lo, hi] = [0, 1];
  for (const [p, q, m] of [[a, c - a, h], [b, d - b, w]] as const) {
    if (Math.abs(q) < 1e-12) {
      if (Math.abs(p) >= m) return false;
      continue;
    }
    const [e, f] = [(0 - m - p) / q, (m - p) / q];
    lo = Math.max(lo, Math.min(e, f));
    hi = Math.min(hi, Math.max(e, f));
  }
  return hi > lo;
}
/** 돌려 볼 각들: 놓을 데의 변들을 먼저, 그다음 건물의 흔한 방향 둘, 그다음 15°마다(긴 쪽과 짧은 쪽을 바꿔) */
export function anglesOf(rings: readonly (readonly P2[])[], blocks: readonly Block[] = []): number[] {
  const out: number[] = [];
  const add = (a: number): void => ((v) => void (out.some((o) => Math.abs(Math.sin(o - v)) < 1e-3) || out.push(v)))(((a % Math.PI) + Math.PI) % Math.PI);
  for (const ring of rings) ring.forEach((p, i) => ((q) => ((a) => (add(a), add(a + Math.PI / 2)))(Math.atan2(q[1] - p[1], q[0] - p[0])))(ring[(i + 1) % ring.length]!));
  const ways = new Map<number, { long: number; a: number }>();
  for (const b of blocks) {
    const segs = b.segs();
    for (let i = 0; i + 3 < segs.length; i += 4) {
      const [x, y] = [segs[i + 2]! - segs[i]!, segs[i + 3]! - segs[i + 1]!];
      const a = ((Math.atan2(y, x) % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2);
      const way = ways.get(Math.round(a * 500)) ?? { long: 0, a };
      ways.set(Math.round(a * 500), way);
      way.long += Math.hypot(x, y);
    }
  }
  for (const { a } of [...ways.values()].sort((p, q) => q.long - p.long).slice(0, 2)) (add(a), add(a + Math.PI / 2));
  for (let k = 0; k < 12; k++) add((k * Math.PI) / 12);
  return out;
}

const closeTo = ({ ring, z }: Zone, blocks: readonly Block[]): Block[] => {
  const [x0, y0, x1, y1] = ring.reduce((b, [x, y]) => [Math.min(b[0]!, x), Math.min(b[1]!, y), Math.max(b[2]!, x), Math.max(b[3]!, y)], [Infinity, Infinity, -Infinity, -Infinity]) as [number, number, number, number];
  return blocks.filter((b) => b.top > z + FLOOR && b.box[0] < x1 && b.box[2] > x0 && b.box[1] < y1 && b.box[3] > y0);
};
/** 넣어 둔 크레인의 자리가 걸리는지. 놓을 데마다 자리를 찾을 때와 같은 각으로 돌려 본다 */
export function seatIn(blocks: readonly Block[], yards: readonly LiftYard[], zones: readonly Zone[], at: P2, z: number, body: BodyRow | undefined): Seated {
  const ground = new Ground(blocks, z, yards);
  if (!zones.length) return ground.seat(at, body, null, anglesOf([], blocks.filter(({ top, box: b }) => top > z + FLOOR && Math.max(b[0] - at[0], at[0] - b[2], b[1] - at[1], at[1] - b[3]) < 20)));
  let last: Seated = { why: 'out' };
  for (const zone of zones) {
    const got = ground.seat(at, body, [zone], anglesOf([zone.ring], closeTo(zone, blocks)));
    if (!got.why) return got;
    if (got.why !== 'out') last = got;
  }
  return last;
}

/** 부재 하나: 들어 올리는 데들(every면 모두에서) */
export interface PlaceLoad {
  load: LiftLoad;
  yards: readonly LiftYard[] | null;
  every: boolean;
}
/** 표마다 그 무게로 갈 수 있는 반경의 처음과 끝. 가까운 줄부터 이어서 되는 데까지 */
function spans({ load: { kg, more, low, top } }: PlaceLoad, charts: readonly RateChart[], z: number, { use, sling, clear, over }: LiftRule): (readonly [number, number])[] {
  const up = sling === undefined || clear === undefined ? undefined : Math.max(top, z + top - low, over === undefined ? -Infinity : over + top - low) + clear + sling - z;
  return charts.flatMap((c) => {
    const bad = c.rows.findIndex((r) => r.kg * use * (1 + 1e-9) < kg + more || (up !== undefined && r.high !== undefined && r.high < up));
    const last = (bad < 0 ? c.rows : c.rows.slice(0, bad)).at(-1);
    return last ? [[c.near ?? c.rows[0]!.r, last.r] as const] : [];
  });
}
/** 반경이 몇 m 남는지(모자라면 음수): 표와 쌓아 두는 곳 가운데 나은 것 */
function spare({ load: { at, slack }, yards, every }: PlaceLoad, own: readonly (readonly [number, number])[], [x, y]: P2): number {
  const put = Math.hypot(at[0] - x, at[1] - y);
  let best = -Infinity;
  for (const [near, far] of own) {
    const here = Math.min(far - put - slack, put - slack - near);
    let pick = yards ? (every ? Infinity : -Infinity) : Infinity;
    for (const { box: [a, b, c, d] } of yards ?? []) {
      const s = Math.min(far - Math.hypot(Math.max(x - a, c - x), Math.max(y - b, d - y)), Math.hypot(Math.max(a - x, x - c, 0), Math.max(b - y, y - d, 0)) - near);
      pick = every ? Math.min(pick, s) : Math.max(pick, s);
    }
    best = Math.max(best, Math.min(here, pick));
  }
  return best;
}
/** 찾은 자리. all이 아니면 가장 많이 드는 자리다 */
export interface Place {
  zone: Zone;
  at: P2;
  angle?: number;
  /** 들 수 있는 것의 수와, 들지 못하는 것들(loads의 차례) */
  lifted: number;
  missed: number[];
  all: boolean;
  /** 정격 표의 반경까지 가장 적게 남는 것(m) */
  spare: number;
}
export interface PlaceAsk {
  zones: readonly Zone[];
  blocks: readonly Block[];
  yards: readonly LiftYard[];
  body?: BodyRow | undefined;
  charts: readonly RateChart[];
  loads: readonly PlaceLoad[];
  rule: LiftRule;
  /** 적을 수 있는 자리로 맞춘다 */
  snap: (at: P2) => P2;
  /** 그 자리에서 몇째 것을 들 수 있는지(처음부터 다시 잰다) */
  lifts: (i: number, at: P2, z: number) => boolean;
}
interface Spot {
  at: P2;
  ok: number;
  /** 모두 되면 가장 적게 남는 것, 아니면 모자란 것의 합(음수) */
  left: number;
  worst: number;
}
const finer = (a: Spot, b: Spot): number => b.ok - a.ok || b.left - a.left;

/** 놓을 수 있는 데를 모두 보고 가장 나은 자리. 놓을 데가 하나도 없으면 null. step은 나눈 칸이다 */
export function* placeIn({ zones, blocks, yards, body, charts, loads, rule, snap, lifts }: PlaceAsk): Paced<{ best: Place | null; step: number; seats: number }> {
  let best: Place | null = null;
  let [widest, seats] = [0, 0];
  for (const zone of zones) {
    const ground = new Ground(blocks, zone.z, yards);
    const own = loads.map((l) => spans(l, charts, zone.z, rule));
    const seat = (at: P2): Seated => ground.seat(at, body, [zone], angles);
    const score = (spot: P2): Spot => {
      const at = snap(spot);
      let [ok, sum, worst] = [0, 0, Infinity];
      loads.forEach((l, i) => {
        const s = Math.max(-1e6, spare(l, own[i]!, at));
        if (s >= 0) ok++;
        else sum += s;
        worst = Math.min(worst, s);
      });
      return { at, ok, left: ok === loads.length ? worst : sum, worst };
    };
    // ───────── 볼 자리 ─────────
    const [x0, y0, x1, y1] = zone.ring.reduce((b, [x, y]) => [Math.min(b[0]!, x), Math.min(b[1]!, y), Math.max(b[2]!, x), Math.max(b[3]!, y)], [Infinity, Infinity, -Infinity, -Infinity]) as [number, number, number, number];
    const angles = anglesOf([zone.ring], closeTo(zone, blocks));
    // 들 것이 적으면 더 잘게 본다
    const step = Math.max(0.3, Math.sqrt(((x1 - x0) * (y1 - y0)) / Math.min(12_000, Math.max(1500, 200_000 / Math.max(1, loads.length * charts.length)))));
    widest = Math.max(widest, step);
    const spots: Spot[] = [];
    const put = (x: number, y: number): void => void (within(zone.ring, x, y) && spots.push(score([x, y])));
    for (let y = y0 + Math.min(step, y1 - y0) / 2; y < y1; y += step) {
      yield;
      for (let x = x0 + Math.min(step, x1 - x0) / 2; x < x1; x += step) put(x, y);
    }
    // 맞추면서 7 mm까지 밀리므로 1 cm 들인다
    const insets = (body ? [body.wide / 2, body.long / 2, body.tail ?? 0] : [0.01]).map((v) => (v > 0 ? v + 0.01 : 0));
    for (const [i, p] of zone.ring.entries()) {
      yield;
      const q = zone.ring[(i + 1) % zone.ring.length]!;
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (!(l > 0)) continue;
      const [ux, uy] = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
      const n = Math.max(1, Math.ceil(l / step));
      const deep = [...new Set([insets.reduce((m, v) => Math.max(m, v)), ...insets])].filter((v) => v > 0);
      // 귀에 붙인 것까지: 두 끝에서 그만큼 들어간 데
      const along = [...Array.from({ length: n }, (_, k) => ((k + 0.5) * l) / n), ...deep.flatMap((v) => [v, l - v])].filter((v) => v > 0 && v < l);
      for (const d of deep) for (const s of along) for (const w of [1, -1]) put(p[0] + ux * s - uy * w * d, p[1] + uy * s + ux * w * d);
    }
    // 가장 많이 드는 데의 귀는 허락된 반경의 원끼리 만나는 데다. 두 원의 안으로 2 cm 들인다
    const rings = [...new Map(loads.flatMap(({ load: { at }, yards: ys }, i) => own[i]!.flatMap(([, far]) => [[...at, far] as const, ...(ys ?? []).flatMap(({ box: [a, b, c, d] }) => [[a, b, far], [c, b, far], [c, d, far], [a, d, far]] as const)])).map((c) => [c.join(' '), c] as const)).values()];
    if (rings.length <= 80) for (const [i, [ax, ay, ar]] of rings.entries()) {
      yield;
      for (const [bx, by, br] of rings.slice(i + 1)) {
        const d = Math.hypot(bx - ax, by - ay);
        if (!(d > 1e-6) || d > ar + br || d < Math.abs(ar - br)) continue;
        const k = (d * d + ar * ar - br * br) / (2 * d);
        const h = Math.sqrt(Math.max(0, ar * ar - k * k));
        const [ux, uy] = [(bx - ax) / d, (by - ay) / d];
        for (const w of [1, -1]) put(ax + ux * k - uy * w * Math.max(0, h - 0.02), ay + uy * k + ux * w * Math.max(0, h - 0.02));
      }
    }
    // ───────── 좋은 것부터 놓아 보고, 잘게 옮겨 본다 ─────────
    spots.sort(finer);
    const firm: (Spot & { angle?: number })[] = [];
    const stuck: Spot[] = [];
    const settle = (s: Spot): boolean => {
      const got = seat(s.at);
      if (!got.why) firm.push({ ...s, ...(got.angle === undefined ? {} : { angle: got.angle }) });
      return !got.why;
    };
    for (const s of spots) {
      if (firm.length >= 400) break;
      yield;
      if (!settle(s) && !firm.length && stuck.length < 400) stuck.push(s);
    }
    // 더 나은데 걸린 자리: 좁은 틈에 꼭 맞는 데가 칸의 사이에 있을 수 있다. 서로 떨어진 것부터
    const tried: P2[] = [];
    for (const s of stuck) {
      if (tried.length >= 80) break;
      if (tried.some((p) => Math.max(Math.abs(p[0] - s.at[0]), Math.abs(p[1] - s.at[1])) < step * 0.9)) continue;
      tried.push(s.at);
      yield;
      const best = firm.length ? firm.reduce((m, x) => (finer(x, m) < 0 ? x : m)) : null;
      for (const t of Array.from({ length: 81 }, (_, k) => score([s.at[0] + (((k % 9) - 4) * step) / 9, s.at[1] + ((Math.floor(k / 9) - 4) * step) / 9])).filter((t) => within(zone.ring, ...t.at) && (!best || finer(t, best) < 0)).sort(finer)) if (settle(t)) break;
    }
    firm.sort(finer);
    seats += firm.length;
    const starts = firm.filter((_, i) => i < 12 || i % 40 === 0);
    for (const start of starts) {
      let here = start;
      for (let by = step / 2; by > step / 40; by /= 2) for (let more = 0; more < 4; more++) {
        yield;
        const next = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]].map(([dx, dy]) => score([here.at[0] + dx! * by, here.at[1] + dy! * by])).filter((s) => finer(s, here) < 0).sort(finer).flatMap((s) => ((g) => (g.why ? [] : [{ ...s, ...(g.angle === undefined ? {} : { angle: g.angle }) }]))(seat(s.at)))[0];
        if (!next) break;
        here = next;
      }
      if (here !== start) firm.push(here);
    }
    firm.sort(finer);
    // ───────── 처음부터 다시 잰다. 가까이 붙은 자리는 함께 막히기 쉬워 떨어진 것부터 ─────────
    const seen: P2[] = [];
    const tested = new Set<Spot>();
    search: for (const gap of [4 * step, step, 0]) for (const s of firm) {
      if (seen.length >= 48) break search;
      if (tested.has(s) || seen.some((p) => Math.hypot(p[0] - s.at[0], p[1] - s.at[1]) < gap)) continue;
      // 반경만으로도 지금의 답보다 적게 드는 자리는 더 나을 수 없다
      if (best && (best.all ? s.ok < loads.length || s.left <= best.spare : s.ok <= best.lifted)) continue;
      tested.add(s);
      seen.push(s.at);
      const missed: number[] = [];
      for (let i = 0; i < loads.length; i++) {
        if (i % 8 === 0) yield;
        if (!lifts(i, s.at, zone.z)) missed.push(i);
        if (best && loads.length - missed.length <= best.lifted && (!best.all || missed.length)) break;
      }
      const lifted = loads.length - missed.length;
      if (!best || lifted > best.lifted || (!missed.length && best.all && s.left > best.spare)) best = { zone, at: s.at, ...(s.angle === undefined ? {} : { angle: s.angle }), lifted, missed, all: !missed.length, spare: s.worst };
      if (!missed.length) break search;
    }
  }
  return { best, step: widest, seats };
}
