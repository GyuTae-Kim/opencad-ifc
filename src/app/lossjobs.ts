/**
 * 방마다의 열손실(107차)을 셈한다(순수 — DOM 없음): 방의 면이 무엇에 닿는지(lossgauge.ts)와 부위마다의 열관류율(thermjobs.ts)과 넣은 온도와 환기(lossbook.ts)에서. 표와 그림은 losssheet.ts.
 *
 * - 전도 = 열관류율 × 넓이 × 온도 차. 넓이는 안쪽 치수다. 온도가 같은 방 사이는 0이고, 더 더운 방에서 들어오는 열은 뺀다
 * - 환기 = 부피 × 환기 횟수 × 공기의 열용량 × (방 − 바깥). 들어오는 공기는 모두 바깥 온도로 본다
 * - 이음: 창과 문의 둘레는 그 창이 난 방의 것으로, 바닥판의 옆면과 기둥과 보는 닿은 방에 나눠 셈한다(114차 — lossseams.ts). 방으로 적히지 않은 데에 닿은 몫만 층의 합에 따로 적는다. 난방하지 않는 방의 몫은 어디에도 넣지 않는다
 * - 방 사이의 켜는 열관류율 표와 같은 셈이고, 맞은쪽의 표면 열저항은 거기 넣은 「바깥쪽 — 난방하지 않는 방」이다: 옆방 쪽도 바람 없는 안쪽의 공기다. 바닥과 천장은 더운 방이 밑이면 위로 가는 열로 본다
 * - 난방하지 않는 방(열관류율 표에 넣은 이름)은 줄과 합에 넣지 않는다. 거기 닿는 면은 그 방에 넣은 온도로 셈하고, 넣지 않았으면 모르는 것이다
 * - 열관류율이나 온도를 몰라 빠진 면이 있으면 그 방의 합은 「적어도」다(least). 빠진 면으로 열이 들어올 수 있으면 많은지 적은지도 모른다(vague)
 * - 밖에 닿는 면은 난방하지 않는 방을 가르지 않은 채로 찾는다: 그 방의 바깥벽도 바깥벽이다. 열관류율 표에서 고른 방이 없으면 그 표에서 잰 것을 나눠 쓴다
 * - 일의 양: 열관류율 표를 모으는 일과 lossgauge.ts. 온도와 열관류율만 바뀌면 다시 재지 않는다
 */
import type { ExpressId } from '../contracts';
import { RoomGroups } from './areagroups';
import { namedIn } from './checkbook';
import type { Counted, CutHost } from './cutjobs';
import { soup as lump } from './clashgeom';
import { soup } from './ductgauge';
import { pacer } from './dxf';
import { AIR_HEAT, CHANGES_KEY, type LossSet, roomValue, TEMPS_KEY } from './lossbook';
import { gaugeLoss, type LossShape, type LossSkin } from './lossgauge';
import { shadowIn, type Segs } from './planarea';
import { areaOf, clip, type Face, type RoomIn } from './roomgauge';
import { type Cold, type Layer, type Part, type Seam, SEAMS, solve, type Solved, type ThermSet } from './thermbook';
import type { ThermBody } from './thermgauge';
import type { ThermKind, ThermParts, ThermsFound } from './thermjobs';
import { baseOf } from './walkjobs';

/** 모아 잰 것: 넣은 값이 바뀌어도 다시 재지 않는다 */
export interface LossParts {
  parts: ThermParts;
  /** 난방하지 않는 방을 가르지 않고 잰 바깥쪽 면들 */
  therm: ThermsFound;
  rooms: readonly { room: RoomIn; title: string; segs: Segs; shape: LossShape }[];
  /** skins의 차례마다 therm.rows의 차례 */
  rows: readonly number[];
  /** 창과 문마다 닿은 데. 방 사이의 것이면 없다 */
  colds: readonly (Cold | undefined)[];
  bare: number;
  outside: number;
  /** 두 높이 사이에 걸친 벽과 기둥을 위에서 본 자리(그림에 그릴 것) */
  prints(low: number, high: number): Segs[];
}
/** 무엇에 닿는지: 바깥 · 땅 · 옆방 · 난방하지 않는 방 · 트인 옆방 · 모름 */
export type Meets = 'air' | 'ground' | 'room' | 'cool' | 'open' | 'blank';
export interface LossLine {
  part: Part | 'none';
  to: Meets;
  /** 옆방(rooms의 차례) */
  other?: number;
  name: string;
  area: number;
  u?: number;
  /** 왜 모르는지 */
  solved?: Solved;
  /** 이 방에서 맞은쪽을 뺀 온도의 차 */
  dt?: number;
  watts?: number;
}
/** 방에 닿은 이음(114차): 갈래마다의 길이와, ψ와 온도를 알면 W */
export interface LossSeam {
  seam: Seam;
  long: number;
  psi?: number;
  watts?: number;
}
export interface LossRow {
  /** rooms의 차례 */
  at: number;
  temp?: number;
  change?: number;
  lines: LossLine[];
  /** W */
  conduct: number;
  air?: number;
  seams: number;
  joints: LossSeam[];
  /** 여유까지 넣은 합. 온도를 모르면 없다 */
  total?: number;
  /** 빠진 것이 있어 합이 「적어도」인지, 많은지 적은지도 모르는지 */
  least: boolean;
  vague: boolean;
  /** 직각으로 닿은 벽의 끝이라 세지 않은 넓이 */
  skipped: number;
}
export interface LossFound {
  parts: LossParts;
  set: LossSet;
  therm: ThermSet;
  rows: LossRow[];
  /** 난방하지 않는 방들(rooms의 차례)과 넣은 온도 */
  cools: { at: number; temp?: number }[];
  /** 방으로 나누지 못한 이음: 층마다 W */
  loose: { level: number; watts: number }[];
  /** ψ를 넣지 않아 셈하지 않은 이음의 길이(m) */
  unset: { seam: Seam; long: number }[];
}

/** 반 넘게 벽 없이 트인 면: 옮길 벽면이 없다. 거기서 잰 거리는 곁의 창턱이나 문설주의 것이다. 트인 자리는 벽의 위로 면보다 높이 적히기도 해 면에 든 만큼만 센다(108차 — 천장까지만 세운 벽의 면이 트인 것이 되어, 벽면에서 들여 그린 방이 그대로 남았다) */
export const bare = (f: Face): boolean => f.holes.reduce((s, h) => s + (h.open ? Math.abs(areaOf(clip(h.ring, [[-1e6, f.z[0]], [1e6, f.z[0]], [1e6, f.z[1]], [-1e6, f.z[1]]]))) : 0), 0) > f.area / 2;
/** 모아 잰다. glazed면 유리벽도 사이를 막는 것으로 본다(118차 — bodies의 뒤에 이어 놓은 차례다). 그만두었거나 해석이 멈췄으면 null */
export async function lossParts(stopped: () => boolean, counted: Counted, trace?: true, glazed?: true): Promise<LossParts | null> {
  const got = await counted.shelled(stopped);
  const therm = got && (await counted.envelope(stopped));
  if (!therm || stopped()) return null;
  const { found, around } = got;
  const { parts } = therm;
  const inside = found.rooms.filter((r) => !r.fact.outside);
  const own = inside.flatMap((room) => {
    const segs = room.shape?.bbox ? baseOf(room.shape) : [];
    return segs.length ? [{ room, title: [room.fact.number, room.fact.name === room.fact.number ? '' : room.fact.name].filter(Boolean).join(' '), segs }] : [];
  });
  const rows = therm.rows.flatMap((r, i) => (r.P.length && r.kind.part !== 'window' && r.kind.part !== 'door' ? [i] : []));
  const colds: (Cold | undefined)[] = parts.holes.map(() => undefined);
  for (const f of therm.found.faces) if (f.part === 'window') colds[f.body] = f.cold;
  const shapes = await pacer(() => !stopped())(gaugeLoss({
    rooms: own.map(({ room }) => ({ ...soup(room.shape!), offs: (around.shells.get(room.id)?.faces ?? []).flatMap((f) => (f.wall && !bare(f) ? [{ n: f.n, at: f.at, off: f.off }] : [])) })),
    skins: rows.map((i): LossSkin => ((r) => ({ P: r.P, part: r.kind.part === 'roof' || r.kind.part === 'floor' || r.kind.part === 'glass' ? r.kind.part : 'wall', level: parts.floors[r.level]?.floor.z ?? -Infinity }))(therm.rows[i]!)),
    holes: parts.holes.map((h, i) => ({ at: h.at, dir: h.dir, sides: h.sides!, w: h.w, h: h.h, outer: colds[i] !== undefined })),
    bodies: glazed ? [...parts.bodies, ...parts.glasses.map((g): ThermBody => ({ kind: 'other', rank: 9, solids: g.lumps.map((l) => lump(Float64Array.from(l))) }))] : parts.bodies,
    seams: therm.found.seams,
    ...(trace ? { trace } : {}),
  }));
  return shapes && !stopped() ? { parts, therm, rooms: own.map((r, i) => ({ ...r, shape: shapes[i]! })), rows, colds, bare: inside.length - own.length, outside: found.rooms.length - inside.length, prints: (low, high) => printsIn(parts, low, high) } : null;
}

const shadows = new WeakMap<object, Segs>();
function printsIn({ bodies }: ThermParts, low: number, high: number): Segs[] {
  return bodies.flatMap((b) => (b.kind !== 'wall' && b.kind !== 'column' ? [] : b.solids.flatMap((s) => {
    if (s.box[2]! >= high || s.box[5]! <= low) return [];
    if (!shadows.has(s)) shadows.set(s, shadowIn(s.P, Array.from({ length: s.P.length / 3 }, (_, i) => i * 3)));
    return [shadows.get(s)!];
  })));
}

export interface RoomValues {
  temps: RoomGroups;
  changes: RoomGroups;
}
/** 방마다 넣어 둔 온도와 환기 횟수 */
export async function roomValues(host: CutHost, { rooms }: LossParts): Promise<RoomValues> {
  const list = rooms.map(({ room, shape }) => ({ id: room.id, floor: room.floor?.name ?? '', number: room.fact.number, name: room.fact.name, area: shape.floor }));
  const [temps, changes] = await Promise.all([TEMPS_KEY, CHANGES_KEY].map((key) => RoomGroups.of(host, list, key))) as [RoomGroups, RoomGroups];
  return { temps, changes };
}

/** 넣은 값으로 방마다의 열손실을 */
export function lossOf(parts: LossParts, set: LossSet, therm: ThermSet, values: { temps: ReadonlyMap<ExpressId, string>; changes: ReadonlyMap<ExpressId, string> }): LossFound {
  const { rooms, rows: skins, colds, therm: base, parts: { holes, pieces, known, said } } = parts;
  const cool = rooms.map((r) => namedIn(therm.cool, r.title));
  const temp = rooms.map(({ room }, i) => roomValue(values.temps.get(room.id)) ?? (cool[i] ? undefined : set.inside));
  const solvedOf = new Map<string, Solved>();
  /** 켜들의 열관류율(같은 켜면 한 번만) */
  const uOf = (key: string, part: Part, cold: Cold, layers: Layer[] | null, told?: number): Solved => {
    const at = `${part} ${cold} ${told ?? ''} ${key}`;
    if (!solvedOf.has(at)) solvedOf.set(at, solve(layers, { key, part, cold }, therm, known, told));
    return solvedOf.get(at)!;
  };
  const kindU = (k: ThermKind): Solved => uOf(k.key, k.part, k.cold, k.layers, k.told.length === 1 ? k.told[0] : undefined);
  const holeU = (i: number, cold: Cold): Solved => ((h) => uOf(h.mark, h.door ? 'door' : 'window', cold, null, said.get(h.id)?.u))(holes[i]!);
  const stackOf = (stack: readonly number[]): { name: string; layers: Layer[] | null; told?: number } => {
    const own = stack.map((x) => (x < 0 ? [{ name: '', thick: 0 - x, air: true as const }] : pieces[x]!.layers));
    const flat = own.every((l) => l) ? own.flatMap((l) => l!) : null;
    const u = stack.length === 1 ? said.get(pieces[stack[0]!]!.id)?.u : undefined;
    return { name: stack.map((x) => (x < 0 ? `${Math.round(-x * 1000)}` : pieces[x]!.mark)).join(' + '), layers: flat && flat.every((l) => Number.isFinite(l.thick)) ? flat : null, ...(u === undefined ? {} : { told: u }) };
  };

  const rows = rooms.flatMap(({ shape }, at): LossRow[] => {
    if (cool[at]) return [];
    const own = temp[at];
    const lines = new Map<string, LossLine>();
    const joints = new Map<Seam, number>();
    let skipped = 0;
    const put = (line: Omit<LossLine, 'watts' | 'u'>): void => {
      const key = [line.part, line.to, line.other ?? '', line.solved?.u ?? '', line.name].join(' ');
      const was = lines.get(key);
      if (was) was.area += line.area;
      else lines.set(key, { ...line, ...(line.solved?.u === undefined ? {} : { u: line.solved.u }) });
    };
    const less = (other: number | undefined): { dt?: number } => (own === undefined || other === undefined ? {} : { dt: own - other });
    for (const f of shape.faces) {
      const flat: Part = f.way === 'wall' ? 'wall' : f.way === 'up' ? 'roof' : 'floor';
      if (f.to === 'seam') skipped += f.area;
      else if (f.to === 'blank') put({ part: flat, to: 'blank', name: '', area: f.area });
      else if (f.to === 'skin') {
        const { kind } = base.rows[skins[f.skin]!]!;
        put({ part: kind.part, to: kind.cold === 'ground' ? 'ground' : 'air', name: kind.name, area: f.area, solved: kindU(kind), ...less(kind.cold === 'ground' ? set.earth : set.outside) });
      } else if (f.to === 'hole') {
        const h = holes[f.hole]!;
        const part = h.door ? 'door' : 'window';
        if (f.room === undefined) {
          const cold = colds[f.hole]!;
          const dt = less(cold === 'ground' ? set.earth : set.outside);
          put({ part, to: cold === 'ground' ? 'ground' : 'air', name: h.mark, area: f.area, solved: holeU(f.hole, cold), ...dt });
          if (cold === 'air') joints.set('frame', (joints.get('frame') ?? 0) + f.share * 2 * (h.w + h.h));
        } else put({ part, to: cool[f.room] ? 'cool' : 'room', other: f.room, name: h.mark, area: f.area, solved: holeU(f.hole, 'cool'), ...less(temp[f.room]) });
      } else {
        const other = temp[f.room];
        if (!f.stack.length) {
          put({ part: 'none', to: 'open', other: f.room, name: '', area: f.area, ...less(other) });
          continue;
        }
        // 바닥판은 열이 가는 쪽마다 안쪽 표면의 열저항이 다르다. 온도가 같거나 모르면 두 방에서 같은 값이게 위로 가는 것으로 본다
        const [low, high] = f.way === 'up' ? [own, other] : [other, own];
        const up = low === undefined || high === undefined || low >= high;
        const { name, layers, told } = stackOf(f.stack);
        const part = f.way === 'wall' ? 'wall' : up ? 'roof' : 'floor';
        const back = stackOf([...f.stack].reverse()).name;
        const key = therm.given && Object.hasOwn(therm.given, back) ? back : name;
        put({ part: flat, to: cool[f.room] ? 'cool' : 'room', other: f.room, name: name < back ? name : back, area: f.area, solved: uOf(key, part, 'cool', layers, told), ...less(other) });
      }
    }
    for (const { seam, long } of shape.seams) ((kind) => joints.set(kind, (joints.get(kind) ?? 0) + long))(base.found.seams[seam]!.seam);
    const cold = less(set.outside).dt;
    const joined = SEAMS.flatMap((seam): LossSeam[] => {
      const [long, psi] = [joints.get(seam), therm.psi?.[seam]];
      return long ? [{ seam, long, ...(psi === undefined ? {} : { psi, ...(cold === undefined ? {} : { watts: psi * long * cold }) }) }] : [];
    });
    const seams = joined.reduce((s, j) => s + (j.watts ?? 0), 0);
    let [conduct, least, vague] = [0, false, false];
    const list = [...lines.values()];
    for (const l of list) {
      if (l.dt === 0) l.watts = 0;
      else if (l.u !== undefined && l.dt !== undefined) l.watts = l.u * l.area * l.dt;
      if (l.watts !== undefined) conduct += l.watts;
      else if (l.dt !== undefined && l.dt < 0) vague = true;
      else least = true;
    }
    const change = roomValue(values.changes.get(rooms[at]!.room.id)) ?? set.change;
    const air = own === undefined || set.outside === undefined || change === undefined ? undefined : shape.volume * change * (set.air ?? AIR_HEAT) * (own - set.outside);
    if (air === undefined) least = true;
    const total = own === undefined || set.outside === undefined ? undefined : (conduct + (air ?? 0) + seams) * (1 + (set.spare ?? 0) / 100);
    return [{ at, ...(own === undefined ? {} : { temp: own }), ...(change === undefined ? {} : { change }), lines: list, conduct, ...(air === undefined ? {} : { air }), seams, joints: joined, ...(total === undefined ? {} : { total }), least, vague, skipped }];
  });
  const loose = new Map<number, number>();
  const given = new Map<number, number>();
  for (const { shape } of rooms) for (const { seam, long } of shape.seams) given.set(seam, (given.get(seam) ?? 0) + long);
  const unset = new Map<Seam, number>();
  base.found.seams.forEach((s, i) => {
    const psi = therm.psi?.[s.seam];
    if (psi === undefined) return void unset.set(s.seam, (unset.get(s.seam) ?? 0) + s.long);
    const left = s.long - (given.get(i) ?? 0);
    if (s.seam !== 'frame' && left > 1e-3 && psi && set.inside !== undefined && set.outside !== undefined) loose.set(s.level, (loose.get(s.level) ?? 0) + psi * left * (set.inside - set.outside));
  });
  return { parts, set, therm, rows, cools: rooms.flatMap((_, at) => (cool[at] ? [{ at, ...(temp[at] === undefined ? {} : { temp: temp[at] }) }] : [])), loose: [...loose].map(([level, watts]) => ({ level, watts })), unset: SEAMS.flatMap((seam) => ((long) => (long ? [{ seam, long }] : []))(unset.get(seam))) };
}
