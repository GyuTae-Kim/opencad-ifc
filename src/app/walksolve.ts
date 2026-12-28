/**
 * 나가는 길의 바닥과 점을 이어 방마다의 길을 셈한다(98차에 walkjobs.ts에서 나눔, 순수 — DOM 없음). 무엇이 바닥이고 문이고 목적지인지는 walkjobs.ts, 가장 짧은 길은 walkmath.ts, 길이 하나뿐인 데와 갈라지는 데는 walkforks.ts.
 *
 * - 나가는 문을 지나면 나간 것이다: 비상구로 적힌 문이 계단실로 나고 그 안의 계단이 하나뿐이면, 그 문들은 몇 개라도 나가는 데 하나다. 문 뒤의 계단을 둘째 나가는 데로 세지 않는다
 * - 밖까지의 거리는 따로 셈한다: 계단을 단의 앞 끝에서 앞 끝까지 곧게 이은 길로 보고 아래층의 바깥 문까지 잇는다. 나가는 데까지의 길과 다른 계단으로 갈 수 있다(그쪽이 밖까지는 더 짧으면)
 * - 갈라진 두 계단이 다른 층에서 한 문이나 한 계단으로 모이면 그것을 말한다(99차). 이 층의 길의 수는 그대로 둘이다
 * - 막다른 거리: 방의 귀마다 길이 하나뿐인 데의 길이를 재어 가장 긴 것이다
 * - 일의 양: 바닥마다 귀의 수의 제곱(서로 보이는 짝 가운데 가장 짧은 길이 될 수 있는 것만), 방마다 귀의 수. 둘째 길을 다시 찾는 방은 그 바닥들의 귀의 수의 제곱
 */
import type { ExpressId } from '../contracts';
import { patchesOf, type Patch } from './areagauge';
import type { Paced } from './plancut';
import { areaOf, Cover, lengthOf, loopsIn, Mass, outlineOf, segsOf, type Loops, type Segs } from './planarea';
import { boxOf, Seats, type Box } from './shelf';
import { headOver, type Climb, type Deck, type Door, type Gate, type Goal, type Link, type Mouth, type Usable, type WalkRoom, type Way } from './walkjobs';
import { Cells, cutsTo, eased, gatesTo, inward, type Seat } from './walkforks';
import { around, farthest, Field, gap, headOf, shrunk, Sight, spread, Straits, Web, type Neck, type P2, type Seen, type Spot, type Step } from './walkmath';

/** 지나갈 수 있는 가장 좁은 틈, 뚫린 데로 보는 가장 작은 넓이(m²), 두 길의 거리가 같다고 보는 차이(m) */
export const SLIM = 0.4;
export const HOLE = 0.5;
/** 바닥과 바닥을 잇는 낮은 계단의 가장 큰 높이(m). 이만큼 떨어진 바닥은 다른 층이다 */
export const SHORT = 1.2;
const TIE = 1e-4;
/** 막힌 데를 먼저 찾아보는 거리(m) */
const AHEAD = 5;

export const width = (segs: Segs): number => (2 * Math.abs(areaOf(segs))) / (lengthOf(segs) || 1);
export const all = (loops: Loops): Segs => loops.reduce<Segs>((l, p) => segsOf(p, l), []);
export const pour = (to: Segs, from: Segs): void => {
  for (const v of from) to.push(v);
};
/** 토막을 양옆과 양 끝으로 by만큼 넓힌 네모 */
export function slab([ax, ay]: Readonly<P2>, [bx, by_]: Readonly<P2>, by: number, out: Segs): void {
  const l = Math.hypot(bx - ax, by_ - ay);
  if (!l) return;
  const [ux, uy] = [((bx - ax) / l) * by, ((by_ - ay) / l) * by];
  segsOf([ax - ux + uy, ay - uy - ux, bx + ux + uy, by_ + uy - ux, bx + ux - uy, by_ + uy + ux, ax - ux - uy, ay - uy + ux], out);
}
type Solved = Omit<WalkRoom, 'room' | 'floor' | 'via'> & { via?: { id: ExpressId; sole?: true } };
interface Floor {
  deck: Deck;
  doors: readonly { door: Door; mouths: readonly [Mouth, Mouth] }[];
}
/** 바닥마다 서로 다른 두 나가는 데 가운데 가장 떨어진 것과 그 자리. 하나뿐이면 b가 없다 */
export interface Pair {
  a: Gate;
  b?: Gate;
  ends?: [P2, P2];
}
/** 점들을 이은 그림 하나. seats는 문과 계단 앞의 점들, doors는 문마다 가운데의 점들과 양쪽의 seats, gates는 목적지인 점의 문이나 계단, climbs는 계단을 오르내리는 짝 */
interface Wired {
  spots: Spot[];
  heights: number[];
  seats: Seat[];
  doors: { door: Door; hubs: number[]; sides: [number[], number[]]; exit: boolean }[];
  links: { ends: [number, number]; seats: number[] }[];
  gates: Map<number, Gate>;
  climbs: Map<number, { mark: string; long: number }>;
  /** 계단의 끝인 점마다 그 계단 */
  steps: Map<number, Gate>;
}

/** 벽에서 off만큼 띄워 모든 방(only가 있으면 그 방들)의 길을. lane보다 좁은 데는 한 길로 본다 */
export function* solveAt(floors: readonly Floor[], { goals, usable, links, climbs }: { goals: readonly Goal[]; usable: readonly Usable[]; links: readonly Link[]; climbs: readonly Climb[] }, off: number, lane: number, only?: ReadonlySet<ExpressId>): Paced<{ rooms: Map<ExpressId, Solved>; pairs: (Pair | null)[] }> {
  const areas: Sight[] = [];
  const decks: number[] = [];
  const wides: Sight[][] = [];
  /** 바닥마다 띄우지 않은 덩어리들의 자리와 그 변들 */
  const plots: { seats: Seats; all: Mass }[] = [];
  for (const [i, { deck }] of floors.entries()) {
    const loops = loopsIn(deck.floor);
    const wide = patchesOf(loops).map((p) => new Sight(p.loops));
    wides.push(wide);
    plots.push({ seats: new Seats(wide.map((s) => s.box)), all: new Mass(wide.flatMap((s) => s.edges)) });
    const segs = off ? yield* shrunk(deck.floor, loops, off) : deck.floor;
    for (const p of segs ? patchesOf(loopsIn(segs)) : []) {
      if (p.area < 1e-4) continue;
      decks.push(i);
      areas.push(new Sight(p.loops));
    }
    yield;
  }
  const zOf = (deck: number): number => floors[deck]!.deck.z;
  const horns = areas.flatMap((s, area) => s.horns().map((h) => ({ at: h.at, area, bend: [h.prev, h.next] as const })));
  /** 바닥마다의 덩어리들과 그 자리 */
  const areasOf = floors.map((_, i) => ((list) => ({ list, seats: new Seats(list.map((a) => areas[a]!.box)) }))(areas.flatMap((_a, area) => (decks[area] === i ? [area] : []))));
  const areasAt = (deck: number, box: Box): number[] => areasOf[deck]!.seats.at(box).map((i) => areasOf[deck]!.list[i]!);
  /** 점이 든 띄우지 않은 덩어리 */
  const wideAt = (deck: number, x: number, y: number, by?: number): Sight | undefined => ((r) => plots[deck]!.seats.at([x - r, y - r, x + r, y + r]).map((i) => wides[deck]![i]!).find((s) => s.has(x, y, by)))(by ?? 1e-3);
  /** 벽면의 점에서 바닥으로 들어선 점. 없으면 null. other는 문의 다른 면: 그쪽에 더 가까운 점은 문의 건너편이다(바깥 문의 바깥쪽) */
  const seatIn = (deck: number, { at, way }: Mouth, other?: Mouth): { p: P2; area: number } | null => {
    const to: P2 = [at[0] + way[0] * off, at[1] + way[1] * off];
    const near = areasAt(deck, [to[0] - off - 0.3, to[1] - off - 0.3, to[0] + off + 0.3, to[1] + off + 0.3]).flatMap((area) => areas[area]!.closest(to, off + 0.3).slice(0, 12).map((p) => ({ p, area, far: gap(p, to) }))).sort((a, b) => a.far - b.far);
    const own = wideAt(deck, at[0] + way[0] * 1e-3, at[1] + way[1] * 1e-3, 5e-3) ?? null;
    return near.find((x) => (!other || gap(x.p, at) <= gap(x.p, other.at)) && (x.far < 1e-3 || !own || own.sees(at, x.p) || own.sees([at[0] + way[0] * 2e-3, at[1] + way[1] * 2e-3], x.p))) ?? null;
  };
  /** 목적지인 문 */
  const exits = new Map(usable.flatMap((u) => (u.door ? [[u.door.id, u.goal] as const] : [])));

  /** 점들을 잇는다. out이면 계단으로 다른 층까지 이어 밖으로 난 문만 목적지로 둔다 */
  const wire = (out: boolean): Wired => {
    const made: Wired = { spots: horns.map((h): Spot => ({ ...h, to: [] })), heights: horns.map((h) => zOf(decks[h.area]!)), seats: [], doors: [], links: [], gates: new Map(), climbs: new Map(), steps: new Map() };
    const { spots } = made;
    const put = (spot: Spot, z: number): number => (made.heights.push(z), spots.push(spot) - 1);
    const join = (a: number, b: number, long = gap(spots[a]!.at, spots[b]!.at)): void => {
      spots[a]!.to.push({ spot: b, long });
      spots[b]!.to.push({ spot: a, long });
    };
    /** 벽면의 점과 그 앞의 점을 잇는다. 앞의 점이 없으면 -1 */
    const enter = (deck: number, mouth: Mouth, end: number, other?: Mouth): number => {
      const got = seatIn(deck, mouth, other);
      if (!got) return -1;
      const s = put({ at: got.p, area: got.area, to: [], bend: null }, zOf(deck));
      made.seats.push({ spot: s, at: got.p, way: mouth.way });
      join(end, s);
      return s;
    };
    const own = new Map<ExpressId, { door: Door; mid: P2; z: number; faces: [number[], number[]]; sides: [number[], number[]] }>();
    for (const [i, f] of floors.entries())
      for (const { door, mouths } of f.doors) {
        const [a, b] = mouths;
        const d = own.get(door.id) ?? own.set(door.id, { door, mid: [(a.at[0] + b.at[0]) / 2, (a.at[1] + b.at[1]) / 2], z: f.deck.z, faces: [[], []], sides: [[], []] }).get(door.id)!;
        mouths.forEach((m, k) => {
          const face = put({ at: m.at, area: -1, to: [] }, f.deck.z);
          const s = enter(i, m, face, mouths[1 - k]);
          if (s >= 0) (d.faces[k]!.push(face), d.sides[k]!.push(s));
        });
      }
    let serial = 0;
    for (const [id, { door, mid, z, faces, sides }] of own) {
      const goal = exits.get(id);
      const both = sides.every((s) => s.length > 0);
      const exit = goal !== undefined && !(out && both);
      // 양쪽이 다 바닥인 나가는 문은 지나갈 수 없다: 쪽마다 끝나는 점을 따로 둔다
      const hubs = (exit && both ? faces : [faces.flat()]).map((l) => {
        const hub = put({ at: mid, area: -1, to: [], door: serial, ...(exit ? { goal: -1 } : {}) }, z);
        for (const face of l) join(face, hub);
        if (exit) made.gates.set(hub, goals[goal]!.gate);
        return hub;
      });
      made.doors.push({ door, hubs, sides, exit });
      serial++;
    }
    if (!out)
      for (const { deck, goal, mouth } of usable) {
        if (!mouth) continue;
        const end = put({ at: mouth.at, area: -1, to: [], goal: -1 }, zOf(deck));
        made.gates.set(end, goals[goal]!.gate);
        enter(deck, mouth, end);
      }
    else
      for (const { gate, stops } of climbs) {
        let last: { end: number; at: number } | null = null;
        for (const { deck, mouth, at } of stops) {
          const end = put({ at: mouth.at, area: -1, to: [] }, zOf(deck));
          made.steps.set(end, gate);
          enter(deck, mouth, end);
          if (last) {
            join(last.end, end, at - last.at);
            made.climbs.set(last.end * 2 ** 26 + end, { mark: gate.mark || gate.name, long: at - last.at });
          }
          last = { end, at };
        }
      }
    for (const { ends, long } of links) {
      const pair = ends.map(({ deck, mouth }) => ((end) => ({ end, seat: enter(deck, mouth, end) }))(put({ at: mouth.at, area: -1, to: [] }, zOf(deck))));
      join(pair[0]!.end, pair[1]!.end, long);
      made.links.push({ ends: [pair[0]!.end, pair[1]!.end], seats: pair.flatMap((x) => (x.seat < 0 ? [] : [x.seat])) });
    }
    return made;
  };

  const net = wire(false);
  const { spots } = net;
  yield;
  // 나가는 문을 지나지 않고 이어진 바닥들
  const group = areas.map((_, i) => i);
  const rootOf = (a: number): number => {
    while (group[a] !== a) a = group[a] = group[group[a]!]!;
    return a;
  };
  const tie = (list: readonly number[]): void => list.forEach((s) => (group[rootOf(spots[s]!.area)] = rootOf(spots[list[0]!]!.area)));
  for (const { sides, exit } of net.doors) if (!exit) tie(sides.flat());
  for (const { seats } of net.links) tie(seats);
  const groupOf = (seat: number): number => rootOf(spots[seat]!.area);
  /** 이어진 바닥마다 나가는 데들. to는 그 문 너머의 바닥 */
  const leads = new Map<number, Map<string, number | undefined>>();
  const lead = (g: number, key: string, to?: number): void => void (leads.get(g) ?? leads.set(g, new Map()).get(g)!).set(key, to);
  const ends: { spot: number; seat: number; key: string }[] = [];
  for (const { door, sides, exit } of net.doors) if (exit) sides.forEach((l, k) => l.length && lead(groupOf(l[0]!), `d${door.id}`, ((o) => (o.length ? groupOf(o[0]!) : undefined))(sides[1 - k]!)));
  for (const [end, gate] of net.gates) if (spots[end]!.door === undefined) for (const { spot } of spots[end]!.to) lead(groupOf(spot), `s${gate.id}`);
  // 계단실: 제 계단이 있고, 나가는 문들이 모두 저보다 넓은 바닥으로 난 데. 거기서 그 문들은 나가는 데가 아니라 들어온 데다
  const sizes = new Map<number, number>();
  areas.forEach((s, a) => sizes.set(rootOf(a), (sizes.get(rootOf(a)) ?? 0) + areaOf(s.edges)));
  const shafts = new Set([...leads].flatMap(([g, l]) => ((doors) => (doors.length && [...l.keys()].some((k) => k[0] === 's') && doors.every((o) => sizes.get(o)! > sizes.get(g)!) ? [g] : []))([...l.values()].flatMap((o) => (o === undefined ? [] : [o])))));
  for (const g of shafts) for (const [key, o] of [...leads.get(g)!]) if (o !== undefined) leads.get(g)!.delete(key);
  /** 문 너머의 바닥에서 나가는 데가 하나뿐이면 그 문들은 나가는 데 하나다 */
  const alone = (from: number, to: number | undefined): boolean => to !== undefined && to !== from && [...(leads.get(to) ?? [])].filter(([, o]) => o !== from).length === 1;
  for (const { door, sides, hubs, exit } of net.doors) {
    if (!exit) continue;
    sides.forEach((l, k) => {
      if (!l.length) return;
      const [from, to] = [groupOf(l[0]!), ((o) => (o.length ? groupOf(o[0]!) : undefined))(sides[1 - k]!)];
      if (to !== undefined && shafts.has(from)) return;
      const spot = hubs.length > 1 ? hubs[k]! : hubs[0]!;
      for (const seat of l) ends.push({ spot, seat, key: alone(from, to) ? `g${to}|${from}` : `d${door.id}|${from}` });
    });
  }
  for (const [end, gate] of net.gates) if (spots[end]!.door === undefined) for (const { spot } of spots[end]!.to) ends.push({ spot: end, seat: spot, key: `s${gate.id}|${groupOf(spot)}` });
  const goalOf = new Map<string, number>();
  for (const { spot, key } of ends) spots[spot]!.goal = goalOf.get(key) ?? goalOf.set(key, goalOf.size).get(key)!;
  for (const s of spots) if (s.goal === -1) delete s.goal;

  const web = new Web(areas, spots);
  const reaches = yield* spread(web);
  const fields = areas.map((s, area) => new Field(s, area, spots, reaches, web.byArea[area]!));
  // 바닥을 좁은 데에서 나누고, 조각과 좁은 데를 점으로 잇는다. 점 0은 밖이다
  const cells: Cells[] = [];
  const seatsIn = areas.map((): Seat[] => []);
  for (const s of net.seats) seatsIn[spots[s.spot]!.area]!.push(s);
  for (const [a, s] of areas.entries()) cells.push(yield* Cells.of(s, seatsIn[a]!, Math.max(0, lane - 2 * off)));
  const to: number[][] = [[]];
  const node = (): number => to.push([]) - 1;
  const tied = (a: number, b: number): void => void (to[a]!.push(b), to[b]!.push(a));
  const cellAt = cells.map((c) => Array.from({ length: c.count }, node));
  /** 좁은 데마다의 점: 문 앞이면 앞뒤로 하나씩이고, 문은 그 사이에 붙는다 */
  const passAt = cells.map((c, a) => c.chords.map(({ cells: [l, r], seats }) => {
    const [first, last] = [node(), seats.length ? node() : -1];
    tied(first, cellAt[a]![l]!);
    if (last < 0) return tied(first, cellAt[a]![r]!), { first, last: first, mid: -1 };
    const mid = node();
    tied(first, mid);
    tied(mid, last);
    tied(last, cellAt[a]![r]!);
    return { first, last, mid };
  }));
  const chordOf = new Map<number, number>();
  cells.forEach((c) => c.chords.forEach(({ seats }, k) => seats.forEach((s) => chordOf.set(s, k))));
  const nodeOf = (a: number, p: P2): number => cellAt[a]![cells[a]!.at(p)]!;
  const standsAt = new Map(net.seats.map(({ spot, at, way }) => ((a, k) => [spot, k === undefined ? nodeOf(a, [at[0] + way[0] * 5e-3, at[1] + way[1] * 5e-3]) : passAt[a]![k]!.mid] as const)(spots[spot]!.area, chordOf.get(spot))));
  const chordAt = new Map(passAt.flatMap((l, area) => l.flatMap(({ first, last }, k) => [[first, { area, k }], [last, { area, k }]] as const)));
  const passes = to.map(() => false);
  for (const l of passAt) for (const { first, last } of l) passes[first] = passes[last] = true;
  /** 문의 가운데와 단차의 끝을 지나면 지나는 점 */
  const hubNode = new Map<number, number>();
  for (const { hubs, sides, exit } of net.doors) {
    if (exit) continue;
    const own = node();
    passes[own] = true;
    hubNode.set(hubs[0]!, own);
    for (const s of sides.flat()) tied(own, standsAt.get(s)!);
  }
  for (const { ends: [a, b], seats } of net.links) {
    const own = node();
    passes[own] = true;
    hubNode.set(a, own);
    hubNode.set(b, own);
    for (const s of seats) tied(own, standsAt.get(s)!);
  }
  const firstExit = to.length;
  const exitNode = new Map<number, number>();
  for (const { spot, seat } of ends) {
    const goal = spots[spot]!.goal!;
    let own = exitNode.get(goal);
    if (own === undefined) (exitNode.set(goal, (own = node())), tied(0, own));
    tied(own, standsAt.get(seat)!);
  }
  const top = gatesTo(to, (n) => n >= firstExit || !!passes[n]);
  yield;

  const wayIn = new Map(net.seats.map(({ spot, way }) => [spot, way]));
  const soft = spots.map((s, i) => eased(s, wayIn.get(i)));
  /** 참을 돌려주면 그친다 */
  type Visit = (node: number, t: number) => boolean | void;
  /** 토막(점 i에서 점 j로, 출발한 자리 p면 i는 -1. u와 v는 벽에서 조금 뗀 두 끝)이 바닥 a의 좁은 데 k를 지나면 그 점과 토막에서의 자리(0 ~ 1)를 알린다 */
  const meet = (a: number, k: number, i: number, j: number, p: P2, u: P2, v: P2, visit: Visit): boolean => {
    const [c, own] = [cells[a]!, passAt[a]![k]!];
    const [from, last] = [i < 0 ? undefined : chordOf.get(i), chordOf.get(j)];
    if (k === from || k === last) {
      // 문 앞에서 떠나거나 문 앞에 닿으면 그쪽의 하나만 지난다
      const d = from === last ? 0 : c.side(k, k === from ? v : u);
      return Math.abs(d) > 1e-6 && !!visit(d > 0 ? own.first : own.last, k === from ? 0 : 1);
    }
    // 출발한 자리가 바로 좁은 데 위면 그것은 지나는 것이 아니다
    if (i < 0 && Math.abs(c.side(k, p)) <= 1e-3) return false;
    const t = c.over(k, u, v, i < 0 ? p : spots[i]!.at, spots[j]!.at);
    return t >= 0 && (!!visit(own.first, t) || (own.mid >= 0 && !!visit(own.last, t)));
  };
  const endsOf = (i: number, j: number, p: P2): [P2, P2] => [i < 0 ? inward(areas[spots[j]!.area]!, p) : soft[i]!, soft[j]!];
  const inside = (i: number, j: number): boolean => spots[j]!.area >= 0 && (i < 0 || spots[i]!.area === spots[j]!.area);
  /** 문이나 단차를 지나는 토막이면 그 점, 아니면 -1 */
  const hubOf = (i: number, j: number): number => ((hub) => (hub !== undefined && (spots[j]!.door !== undefined || hubNode.get(i) === hub) ? hub : -1))(hubNode.get(j));
  /** 토막이 지나는 모든 좁은 데와 문. 차례는 가리지 않는다. first면 떠난 자리의 곁부터(같은 것을 거듭 알릴 수 있다) */
  const across = (i: number, j: number, p: P2, visit: Visit, first = false): boolean => {
    if (inside(i, j)) {
      const [u, v] = endsOf(i, j, p);
      const { area } = spots[j]!;
      const on = (k: number): boolean => meet(area, k, i, j, p, u, v, visit);
      const l = gap(u, v);
      // 막힌 데는 대개 떠난 자리의 곁에 있다: 긴 복도에서는 앞머리부터 본다
      const some = first && l > 3 * AHEAD && cells[area]!.near(u, [u[0] + ((v[0] - u[0]) * AHEAD) / l, u[1] + ((v[1] - u[1]) * AHEAD) / l]).some(on);
      if (some || cells[area]!.near(u, v).some(on)) return true;
    }
    const hub = hubOf(i, j);
    return hub >= 0 && !!visit(hub, 1);
  };
  /** 길이 지나는 좁은 데와 문들과, 거기까지 걸은 거리 */
  const along = (p: P2, steps: readonly Step[], visit: Visit): boolean => {
    let last: Step = { spot: -1, done: 0 };
    return steps.some((s) => {
      const { spot, done } = last;
      last = s;
      return across(spot, s.spot, p, (n, t) => visit(n, done + (s.done - done) * t));
    });
  };
  /** 길이 좁은 데나 문 하나에 닿기까지 걸은 거리. 지나지 않으면 -1 */
  const doneAt = (p: P2, steps: readonly Step[], node: number): number => {
    const on = chordAt.get(node);
    let got = -1;
    let last: Step = { spot: -1, done: 0 };
    for (const s of steps) {
      const { spot: i, done } = last;
      if (on && inside(i, s.spot) && spots[s.spot]!.area === on.area) meet(on.area, on.k, i, s.spot, p, ...endsOf(i, s.spot, p), (n, t) => n === node && ((got = done + (s.done - done) * t), true));
      else if (!on && hubOf(i, s.spot) === node) got = s.done;
      if (got >= 0) return got;
      last = s;
    }
    return got;
  };
  const goalAt = new Map([...exitNode].map(([goal, n]) => [n, goal]));
  const lasts = new Map<number, Float64Array>();
  /** 목적지 하나까지의 거리(점마다) */
  const farTo = function* (goal: number): Paced<Float64Array> {
    let got = lasts.get(goal);
    if (!got) lasts.set(goal, (got = Float64Array.from(yield* spread(web, goal), (l) => l[0]?.long ?? Infinity)));
    return got;
  };
  /** 조각 n에서 막힌 데(shut)를 지나지 않고 닿는 목적지들 */
  const goalsFrom = (n: number, shut: (n: number) => boolean): number[] => {
    const seen = new Uint8Array(to.length);
    const line = [n];
    seen[0] = seen[n] = 1;
    const got: number[] = [];
    for (const x of line) {
      if (x >= firstExit) got.push(goalAt.get(x)!);
      else for (const y of to[x]!) if (!seen[y] && !shut(y)) (seen[y] = 1), line.push(y);
    }
    return got;
  };
  /** 첫째 길이 갈라진 뒤에 지나는 데마다 그 방의 차례를 적어 둔다 */
  const marked = new Int32Array(to.length);
  let turn = 0;
  const stepsOf = ({ long, spot, goal }: Seen): Step[] => {
    const out: Step[] = [];
    for (let s = spot; s >= 0; ) {
      const reach = reaches[s]!.find((r) => r.goal === goal)!;
      out.push({ spot: s, done: long - reach.long });
      s = reach.next;
    }
    return out;
  };

  // 다른 층의 밖까지
  const wired = climbs.length ? wire(true) : null;
  if (wired) for (const [end] of wired.gates) wired.spots[end]!.goal = end;
  const webOut = wired && new Web(areas, wired.spots);
  const reachOut = webOut && (yield* spread(webOut));
  const fieldsOut = webOut && areas.map((s, area) => new Field(s, area, wired!.spots, reachOut!, webOut.byArea[area]!));
  // 밖까지의 모든 길이 지나는 문과 계단(99차). 바닥마다 점 하나로 보고 문과 계단의 끝을 그 사이에 놓는다: 넓은 데의 좁은 자리는 보지 않는다
  const cuts = wired && ((own) => {
    const at = (s: number): number => ((a) => (a < 0 ? 1 + areas.length + s : 1 + a))(own[s]!.area);
    const to: number[][] = Array.from({ length: 1 + areas.length + own.length }, () => []);
    own.forEach((x, s) => x.to.forEach(({ spot }) => at(s) !== at(spot) && to[at(s)]!.push(at(spot))));
    for (const [end] of wired.gates) (to[0]!.push(at(end)), to[at(end)]!.push(0));
    return cutsTo(to);
  })(wired.spots);
  /** 바닥 하나에서 밖까지 늘 지나는, 다른 층의 문이나 계단 가운데 첫째. 이 층의 계단 하나를 늘 지나면 다른 계단은 밖까지 이어지지 않은 것이다 */
  const viaOf = (deck: number, area: number): Solved['via'] => {
    for (let n = cuts?.[1 + area] ?? -1; n > 0; n = cuts![n]!) {
      const s = n - 1 - areas.length;
      if (s < 0) continue;
      const [stair, door] = [wired!.steps.get(s), wired!.spots[s]!.door];
      const far = Math.abs(wired!.heights[s]! - zOf(deck)) >= SHORT;
      if (stair) return { id: stair.id, ...(far ? {} : { sole: true as const }) };
      if (door !== undefined && far) return { id: wired!.doors[door]!.door.id };
    }
    return undefined;
  };
  const outOf = (area: number, p: P2): WalkRoom['out'] => {
    const one = fieldsOut?.[area]?.from(p);
    if (!one) return undefined;
    let [stairs, end] = [0, one.spot];
    const marks: string[] = [];
    for (let s = one.spot; s >= 0; ) {
      const next = reachOut![s]!.find((r) => r.goal === one.goal)!.next;
      const climb = next < 0 ? undefined : wired!.climbs.get(Math.min(s, next) * 2 ** 26 + Math.max(s, next));
      if (climb) (stairs += climb.long), marks.at(-1) !== climb.mark && marks.push(climb.mark);
      end = s;
      s = next;
    }
    return { long: one.long, stairs, marks, gate: wired!.gates.get(end)! };
  };

  /** 넓은 덩어리는 방마다 다시 나눠 담지 않는다 */
  const masses = new Map<number, Mass>();
  const massOf = (area: number): Mass => masses.get(area) ?? masses.set(area, new Mass(areas[area]!.edges)).get(area)!;
  const straits = new Map<Sight, Straits>();
  /** 바닥마다 방들의 자리 */
  const roomsOf = floors.map(({ deck }) => ({ seats: new Seats(deck.rooms.map((r) => boxOf(r.segs))), covers: deck.rooms.map((r) => new Cover(r.segs)), rims: new Mass(deck.rooms.flatMap((r) => r.segs)) }));
  interface Leg {
    neck: Neck | null;
    loose: boolean;
    rooms: ExpressId[];
  }
  /** 길의 한 토막: 가장 좁은 데와, 지나는 방들과, 방으로 적히지 않은 바닥을 지나는지 */
  const legOf = function* (deck: number, a: P2, b: P2): Paced<Leg> {
    const wide = wideAt(deck, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    if (wide && !straits.has(wide)) straits.set(wide, yield* Straits.of(wide));
    const { extra, rooms: list } = floors[deck]!.deck;
    const at = (t: number): P2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    let loose = false;
    if (extra) for (let k = 1; k < 8 && !loose; k++) loose = extra.has(...at(k / 8));
    const rooms: ExpressId[] = [];
    // 방의 둘레를 건너는 자리마다 나눠, 그 사이의 가운데가 어느 방인지
    const { seats, covers, rims } = roomsOf[deck]!;
    const cuts = [0, 1];
    const e = rims.in(boxOf([...a, ...b]));
    for (let i = 0; i + 3 < e.length; i += 4) {
      const [s, t] = [0, 2].map((k) => (b[0] - a[0]) * (e[i + k + 1]! - a[1]) - (b[1] - a[1]) * (e[i + k]! - a[0])) as [number, number];
      if (s > 0 === t > 0) continue;
      const [x, y] = [e[i]! + ((e[i + 2]! - e[i]!) * s) / (s - t), e[i + 1]! + ((e[i + 3]! - e[i + 1]!) * s) / (s - t)];
      const k = ((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / (gap(a, b) ** 2 || 1);
      if (k > 0 && k < 1) cuts.push(k);
    }
    cuts.sort((x, y) => x - y);
    for (let k = 1; k < cuts.length; k++) {
      if ((cuts[k]! - cuts[k - 1]!) * gap(a, b) < 0.05) continue;
      const [x, y] = at((cuts[k]! + cuts[k - 1]!) / 2);
      const i = seats.at([x, y, x, y]).find((r) => covers[r]!.has(x, y));
      if (i !== undefined && rooms.at(-1) !== list[i]!.room.id) rooms.push(list[i]!.room.id);
    }
    return { neck: wide ? straits.get(wide)!.at(a, b) : null, loose, rooms };
  };
  /** 점과 점 사이의 토막은 여러 방의 길이 나눠 쓴다 */
  const legs = new Map<number, Leg>();
  /** 자리 at에서 목적지까지의 길을 짚는다 */
  const wayOf = function* (deck: number, area: number, at: P2, long: number, steps: readonly Step[]): Paced<{ way: Way; loose: boolean; rooms: Set<ExpressId> }> {
    const [points, heights, doors]: [P2[], number[], Way['doors']] = [[at], [zOf(deck)], []];
    let neck: Neck | null = null;
    let loose = false;
    const rooms = new Set<ExpressId>();
    let from: Pick<Spot, 'at' | 'area' | 'door'> = { at, area };
    let last = -1;
    for (const { spot: s } of steps) {
      const own = spots[s]!;
      // 문과 낮은 계단의 속이 아닌 토막에서. 문 앞에서 띄운 자리까지도 바닥이다
      if (own.door !== undefined) ((d) => doors.push({ id: d.id, mark: d.mark, w: d.w, ...((h) => (!d.pane && h > 0.05 && h < 1.8 - 1e-3 ? { low: h } : {}))(headOver(d, d.z)), ...(d.roll ? { roll: true as const } : {}) }))(net.doors[own.door]!.door);
      else if (from.door === undefined && (own.area >= 0 || from.area >= 0) && gap(from.at, own.at) > 1e-6) {
        const key = last * spots.length + s;
        const leg = (last < 0 ? undefined : legs.get(key)) ?? (yield* legOf(decks[own.area >= 0 ? own.area : from.area]!, from.at, own.at));
        if (last >= 0) legs.set(key, leg);
        if (leg.neck && (!neck || leg.neck.w < neck.w - 1e-9)) neck = leg.neck;
        loose ||= leg.loose;
        for (const r of leg.rooms) rooms.add(r);
      }
      if (gap(points.at(-1)!, own.at) > 1e-6 || heights.at(-1) !== net.heights[s]) {
        points.push(own.at);
        heights.push(net.heights[s]!);
      }
      from = own;
      last = s;
    }
    return { way: { gate: net.gates.get(last)!, long, ...straight(points, heights), doors, neck }, loose, rooms };
  };
  const out = new Map<ExpressId, Solved>();
  for (const [i, { deck, doors }] of floors.entries()) {
    const solid = new Mass(deck.solid);
    /** 문의 두 면에서 조금 들어간 점들 */
    const inner = doors.flatMap(({ mouths }) => mouths.map((m): P2 => [m.at[0] + m.way[0] * 0.05, m.at[1] + m.way[1] * 0.05]));
    const doorsteps = new Seats(inner.map((p): Box => [...p, ...p]));
    for (const { room, segs } of deck.rooms) {
      if (only && !only.has(room.id)) continue;
      yield;
      const box = boxOf(segs);
      const cover = new Cover(segs);
      const parts: { area: number; patch: Patch }[] = [];
      let unsure = false;
      for (const area of areasAt(i, box)) {
        const s = areas[area]!;
        // 덩어리가 모두 이 방의 것이면 그대로, 여러 방이 트였으면 이 방의 몫만
        const whole = s.loops.every((l) => l.every((v, k) => k % 2 || cover.has(v, l[k + 1]!) || onRim(segs, v, l[k + 1]!)));
        if (whole) {
          parts.push({ area, patch: { loops: s.loops, area: areaOf(s.edges) } });
          continue;
        }
        const own = yield* outlineOf([massOf(area), segs], (has) => has(0) && has(1));
        // 이 방의 몫을 셈하지 못한 것을 바닥이 없는 것으로 보지 않는다(103차)
        unsure ||= !own;
        for (const patch of own ? patchesOf(loopsIn(own)) : []) if (patch.area > 1e-4) parts.push({ area, patch });
      }
      if (unsure) {
        out.set(room.id, { why: 'math' });
        continue;
      }
      if (!parts.length) {
        // 바닥이 없는 까닭: 뚫렸거나, 붙은 것이 다 차지했거나
        const free = yield* outlineOf([segs, solid], (has) => has(0) && !has(1));
        out.set(room.id, { why: !free ? 'math' : areaOf(free) > 0.25 && deck.laid && !off ? 'void' : 'full' });
        continue;
      }
      // 띄운 바닥이 방의 좁은 데를 빠뜨렸는지: 그러면 띄우는 거리를 줄여야 한다
      if (off && (yield* missed(segs, plots[i]!.all, parts, off))) {
        out.set(room.id, { why: 'full' });
        continue;
      }
      let far: { at: P2; long: number; area: number } | null = null;
      let lost = 0;
      for (const { area, patch } of parts) {
        const got = yield* farthest(fields[area]!, patch.loops);
        if (!got) lost += patch.area;
        else if (!far || got.long > far.long) far = { ...got, area };
      }
      if (!far) {
        const open = parts.some(({ area }) => web.byArea[area]!.some((s) => spots[s]!.to.length));
        const linked = open || doorsteps.at(box).some((k) => cover.has(...inner[k]!)) || parts.some(({ area }) => areas[area]!.edges.some((v, k, e) => k % 2 === 0 && !cover.has(v, e[k + 1]!) && !onRim(segs, v, e[k + 1]!)));
        out.set(room.id, { why: linked ? 'cut' : 'shut' });
        continue;
      }
      const { at, area } = far;
      const field = fields[area]!;
      let one = field.from(at)!;
      let two = field.from(at, one.goal);
      // 가장 먼 자리는 대개 두 길의 거리가 같은 데다: 어느 쪽이 첫째인지가 끝자리의 반올림으로 갈리지 않게 문과 계단의 차례로 고른다
      if (two && two.goal < one.goal && two.long - one.long < TIE) [one, two] = [two, one];
      const steps = stepsOf(one);
      const first = yield* wayOf(i, area, at, one.long, steps);
      const shaft = shafts.has(rootOf(area));
      const solved: Solved = { first: first.way, ...(shaft ? {} : { ways: two ? (2 as const) : (1 as const) }), through: [...first.rooms].filter((r) => r !== room.id), ...(lost > 1 ? { lost } : {}), ...(first.loose ? { loose: true as const } : {}) };
      // 길이 하나뿐인 데의 끝
      const gate = top[nodeOf(area, at)]!;
      if (shaft) {
        // 계단실에서는 이미 나가는 데에 들었다: 두 길을 따지지 않는다
        if (two) solved.second = (yield* wayOf(i, area, at, two.long, stepsOf(two))).way;
      } else if (!two) solved.alone = one.long;
      else {
        // 자리가 바로 그 좁은 데 위에 있으면(귀에서 재는 방) 건너는 데가 없고, 함께 가는 길도 없다
        const both = gate < 0 ? 0 : Math.max(0, doneAt(at, steps, gate));
        solved.alone = both;
        const other = stepsOf(two);
        turn++;
        along(at, steps, (n, done) => void (n !== gate && (gate < 0 || done > both + 1e-6) && (marked[n] = turn)));
        solved.second = (yield* wayOf(i, area, at, two.long, other)).way;
        // 갈라진 뒤에 첫째 길과 만나면, 첫째 길이 지나는 데를 막고 다시 찾는다
        const taken = (n: number): boolean => marked[n] === turn;
        if (along(at, other, taken)) {
          const open = goalsFrom(nodeOf(area, at), taken).filter((g) => g !== one!.goal);
          const rests: Float64Array[] = [];
          for (const g of open) rests.push(yield* farTo(g));
          const got = open.length ? yield* around(web, (s) => rests.reduce((m, l) => Math.min(m, l[s]!), Infinity), at, area, (a, b) => !across(a, b, at, taken, true), (goal) => open.includes(goal)) : null;
          if (got) solved.other = (yield* wayOf(i, area, at, got.long, got.steps)).way;
          else solved.again = true;
        }
      }
      // 막다른 데: 방의 귀마다
      if (two && !shaft)
        for (const { area: a, patch } of parts)
          for (const l of patch.loops)
            for (let k = 0; k < l.length; k += 2) {
              const p: P2 = [l[k]!, l[k + 1]!];
              const g = top[nodeOf(a, p)]!;
              if (g < 0 || g >= firstExit) continue;
              const near = fields[a]!.from(p);
              const own = near && stepsOf(near);
              const done = own ? doneAt(p, own, g) : -1;
              if (!own || done <= (solved.dead?.long ?? 0)) continue;
              solved.dead = { long: done, points: headOf([{ at: p, done: 0 }, ...own.map(({ spot, done: d }) => ({ at: spots[spot]!.at, done: d }))], done), z: deck.z };
            }
      const outer = outOf(area, at);
      if (outer) solved.out = outer;
      const via = solved.ways === 2 ? viaOf(i, area) : undefined;
      if (via) solved.via = via;
      out.set(room.id, solved);
    }
  }
  return { rooms: out, pairs: floors.map((_, i) => pairOn(i)) };

  /** 바닥 i에서 가장 넓게 이어진 데의 나가는 데들 가운데 가장 떨어진 둘 */
  function pairOn(i: number): Pair | null {
    const size = new Map<number, number>();
    areas.forEach((s, a) => decks[a] === i && !shafts.has(rootOf(a)) && size.set(rootOf(a), (size.get(rootOf(a)) ?? 0) + areaOf(s.edges)));
    const own = [...size].filter(([g]) => leads.has(g)).sort((a, b) => b[1] - a[1])[0]?.[0];
    const list = ends.filter(({ seat }) => own !== undefined && groupOf(seat) === own && decks[spots[seat]!.area] === i).map(({ spot }) => ({ at: spots[spot]!.at, goal: spots[spot]!.goal!, gate: net.gates.get(spot)! }));
    if (!list.length) return null;
    let best: { a: (typeof list)[number]; b: (typeof list)[number]; d: number } | null = null;
    list.forEach((a, k) => {
      for (const b of list.slice(k + 1)) if (a.goal !== b.goal && gap(a.at, b.at) > (best?.d ?? -1)) best = { a, b, d: gap(a.at, b.at) };
    });
    const got = best as { a: (typeof list)[number]; b: (typeof list)[number] } | null;
    return got ? { a: got.a.gate, b: got.b.gate, ends: [got.a.at, got.b.at] } : { a: list[0]!.gate };
  }
}
/** 방에서 벽에서 off만큼 띄워 설 수 없는 넓은 데가 있는지: 띄운 바닥을 다시 부풀려도 덮이지 않는 데 */
function* missed(segs: Segs, floor: Mass, parts: readonly { patch: Patch }[], off: number): Paced<boolean> {
  const band: Segs = [];
  for (const { patch } of parts) {
    const rim = all(patch.loops);
    pour(band, rim);
    for (let i = 0; i + 3 < rim.length; i += 4) slab([rim[i]!, rim[i + 1]!], [rim[i + 2]!, rim[i + 3]!], off * 1.5, band);
  }
  const left = yield* outlineOf([segs, floor, band], (has) => has(0) && has(1) && !has(2));
  return (left ? patchesOf(loopsIn(left)) : []).some((p) => p.area >= HOLE && width(all(p.loops)) >= SLIM / 2);
}
/** 점이 둘레의 토막에 붙었는지 */
function onRim(segs: Segs, x: number, y: number): boolean {
  for (let i = 0; i + 3 < segs.length; i += 4) {
    const [dx, dy] = [segs[i + 2]! - segs[i]!, segs[i + 3]! - segs[i + 1]!];
    const t = Math.max(0, Math.min(1, ((x - segs[i]!) * dx + (y - segs[i + 1]!) * dy) / (dx * dx + dy * dy || 1)));
    if (Math.hypot(x - segs[i]! - dx * t, y - segs[i + 1]! - dy * t) <= 1e-3) return true;
  }
  return false;
}
/** 한 직선에 놓인 가운데 점을 뺀다 */
function straight(points: P2[], heights: number[]): { points: P2[]; heights: number[] } {
  const [out, high]: [P2[], number[]] = [[], []];
  points.forEach((p, i) => {
    const h = heights[i]!;
    // 같은 자리에 거듭 놓인 점은 하나로
    if (out.length && high.at(-1) === h && gap(out.at(-1)!, p) < 1e-4 && i < points.length - 1) return;
    const [a, b] = [out.at(-2), out.at(-1)];
    if (a && b && high.at(-1) === h && high.at(-2) === h && gap(a, b) + gap(b, p) - gap(a, p) <= 1e-7) (out.pop(), high.pop());
    out.push(p);
    high.push(h);
  });
  return { points: out, heights: high };
}
