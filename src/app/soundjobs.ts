/**
 * 방과 방 사이의 소리(118차)를 모아 합친다(순수 — DOM 없음): 두 방 사이의 면과 넓이(lossgauge.ts — 방마다의 열손실과 같은 셈), 천장보다 높은 데(soundgauge.ts), 벽 끝의 틈과 두 겹 벽의 속(firegauge.ts — 방화구획도와 같은 셈), 벽과 바닥을 지나는 관(holejobs.ts — 구멍 도면과 같은 셈), 넣은 값과 파일에 적힌 값(soundbook.ts). 표와 그림은 soundsheet.ts.
 *
 * - 합친 값 = −10 log₁₀(Σ 넓이 × 10^(−dB/10) ÷ Σ 넓이): 면마다 지나가는 비율을 넓이로 고르게 한 것이다. 넓이는 두 방의 안쪽에서 마주 본 만큼이고, 창과 문은 그 크기다
 * - 부위 하나는 사이에 놓인 부재들의 번호가 같은 것이다(WT1 + 공기층 50 + WT2). 앞뒤를 뒤집은 것은 같은 부위다. 부재 하나로 된 부위만 파일에 적힌 값을 쓴다: 겹마다 적힌 값은 더하거나 고르지 않고 묻는다
 * - 값을 모르는 면이 하나라도 있으면 그 짝은 합치지 않고, 무엇이 비었는지 말한다
 * - 가장 약한 것: 지나가는 소리를 가장 많이 지나게 하는 부위다. 그것 하나를 고쳐 바라는 값이 되려면 몇 dB여야 하는지와, 그것이 다 막아도 넘지 못하는 값(나머지 부위의 몫)을 준다
 * - 뚫린 틈은 합친 값에 넣지 않고 넓이와 함께 따로 말한다. 틈이 있는 짝의 값은 「넣은 값보다 못함」이고, 바라는 값에 든다고 하지 않는다. 벽이 없는 자리가 폭 0.5 m · 높이 1.5 m를 넘으면 트인 것이다
 * - 관: 구멍이 관보다 크면 그 둘레의 넓이, 벽에 구멍을 그리지 않았으면 둘레를 모르는 것이다. 덕트는 둘레가 막혔어도 속으로 두 방을 잇는다고 말한다
 * - 이웃하지 않아도 두 겹 벽의 속으로 이어진 두 방은 짝으로 넣는다. 옆으로 돌아가는 소리(플랭킹)와 방의 울림, 틈에서 새는 양은 보지 않는다
 * - 결정(2026-12-28): 0.5 m · 1.5 m · 둘레로 보는 가장 작은 넓이 1 cm²는 스스로 정했다
 * - 일의 양: 방마다의 열손실과 구멍 도면과 방화구획도를 모으는 일. 값만 바뀌면 다시 재지 않는다
 */
import type { ExpressId, FireFacts } from '../contracts';
import type { Counted, CutHost } from './cutjobs';
import { pacer } from './dxf';
import { soup } from './clashgeom';
import { gaugeFire, levelsAt, type FireSolid } from './firegauge';
import type { LossPlace, LossVoid, V3 } from './lossgauge';
import { lossParts, type LossParts } from './lossjobs';
import { drawnId } from './plancut';
import { Cover } from './planarea';
import { boxOf, Seats, type Box } from './shelf';
import { combined, decibelsOf, passed, type SoundSet, type SoundWant, wantFor } from './soundbook';
import { gaugeAbove, stripsOf, type Strip } from './soundgauge';
import type { ThermBody } from './thermgauge';

type P2 = [number, number];
export type SoundPart = 'wall' | 'floor' | 'door' | 'window' | 'glass';
/** 부위 하나. name의 음수는 공기층(mm) */
export interface SoundKind {
  key: string;
  part: SoundPart;
  /** 부재의 번호와 공기층의 두께(mm) */
  name: readonly (string | number)[];
  area: number;
  ids: ExpressId[];
  /** 파일에 적힌 글들 */
  told: string[];
  /** 겹마다 다른 부재라 파일의 값을 쓰지 않는지 */
  many: boolean;
}
/** 벽이 없이 트임 · 비어 있는 구멍 · 관의 둘레 · 구멍을 그리지 않은 관 · 덕트의 속 · 벽이 위에 닿지 않음 · 벽 사이의 좁은 틈 · 두 겹 벽의 속 · 위에 판이 없어 모름 */
export type GapKind = 'open' | 'hole' | 'pass' | 'tight' | 'duct' | 'short' | 'slit' | 'hollow' | 'blind';
export interface SoundGap {
  kind: GapKind;
  at: V3;
  line: [P2, P2];
  area?: number;
  w?: number;
  h?: number;
  /** 지나는 관 */
  ids: ExpressId[];
}
interface Piece {
  /** kinds의 차례 */
  kind: number;
  area: number;
  told?: string;
}
export interface SoundJoint {
  /** 두 방(loss.rooms의 차례) */
  a: number;
  b: number;
  /** 나란한 방인지 위아래의 방인지(a가 아래다) */
  way: 'side' | 'stack';
  pieces: Piece[];
  gaps: SoundGap[];
  /** 두 방 사이의 가운데 선들(평면)과 번호를 놓을 자리 */
  lines: [P2, P2][];
  /** 그 벽을 두 방 쪽으로 3 cm씩 넓혀 두른 네모들(화면에 보일 것) */
  rims: P2[][];
  at: V3;
}
export interface SoundSite {
  loss: LossParts;
  joints: SoundJoint[];
  kinds: SoundKind[];
  /** 방마다 방으로 적히지 않은 데에 닿은 넓이 */
  blank: number[];
  whom(id: ExpressId): string;
  /** 관이 지나는 자리를 찾지 못했는지 */
  dry: boolean;
  mute: readonly string[];
}
/** 어느 값인지 */
export type SoundState = 'low' | 'open' | 'gap' | 'blind' | 'fine' | 'free';
export interface SoundPair {
  joint: SoundJoint;
  want?: SoundWant;
  /** 합친 값(틈을 뺀 것). 모르는 면이 있으면 없다 */
  db?: number;
  /** 값을 모르는 부위들(kinds의 차례) */
  lacks: number[];
  state: SoundState;
  /** 가장 약한 부위: 그 값과 넓이, 바라는 값이 되려면 드는 dB(이것만으로 안 되면 없다), 다 막아도 넘지 못하는 값 */
  weak?: { kind: number; db: number; area: number; need?: number; cap: number };
}
export interface SoundFound {
  site: SoundSite;
  set: SoundSet;
  pairs: SoundPair[];
}

const WIDE = 0.5;
const TALL = 1.5;
/** 그물의 반올림으로 넘은 것은 넘은 것이 아니다(m, 134차): 꼭 0.5 m인 구멍이 돌린 건물과 피트 파일에서만 트인 데가 되었다 */
const EVEN = 5e-4;
const RIM = 1e-4;
/** 이보다 좁고 위까지 트인 것은 벽 끝의 틈 */
const NARROW = 0.1;
const dot = (a: readonly number[], b: readonly number[]): number => a[0]! * b[0]! + a[1]! * b[1]!;
/** 점에서 토막까지 */
const away = ([x, y]: readonly number[], [a, b]: readonly [P2, P2]): number => {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const s = Math.max(0, Math.min(1, ((x! - a[0]) * dx + (y! - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(a[0] + dx * s - x!, a[1] + dy * s - y!);
};

/** 그만두었거나 해석이 멈췄으면 null */
export async function soundSite(host: CutHost, stopped: () => boolean, counted: Counted): Promise<SoundSite | null> {
  const loss = await lossParts(stopped, counted, true, true);
  const site = loss && (await counted.fireBase(stopped));
  const runs = site && (await counted.holes(stopped).catch((e: unknown) => (stopped() ? null : Promise.reject(e))));
  if (!loss || !site || stopped()) return null;
  const { rooms, parts } = loss;
  const over = host.over?.names.length ? host.over : undefined;
  const files = [host.client as Pick<CutHost['client'], 'query'>, ...(over?.piercing(host.index.shift) ?? []).map((f) => f.client as unknown as Pick<CutHost['client'], 'query'>)];
  const facts = await Promise.all(files.map((c) => c.query<FireFacts>({ q: 'fire' }).catch(() => null)));
  if (!facts[0] || stopped()) return null;
  const said = new Map(facts.flatMap((l, f) => (l?.said ?? []).flatMap((x) => (x.sound ? [[drawnId(f, x.id), x.sound] as const] : []))));

  // ───────── 부위 ─────────
  const kinds: SoundKind[] = [];
  const by = new Map<string, number>();
  const kindOf = (part: SoundPart, name: readonly (string | number)[], ids: readonly ExpressId[], area: number): Omit<Piece, 'area'> => {
    // 앞뒤를 뒤집은 것은 같은 부위다
    const [one, two] = [name, [...name].reverse()].map((l) => l.map((x) => (typeof x === 'number' ? `air ${x}` : x)).join(' + ')) as [string, string];
    const key = `${part} ${one < two ? one : two}`;
    const told = ids.length === 1 ? said.get(ids[0]!) : undefined;
    let i = by.get(key);
    if (i === undefined) by.set(key, (i = kinds.push({ key, part, name: one < two ? name : [...name].reverse(), area: 0, ids: [], told: [], many: ids.length > 1 }) - 1));
    const own = kinds[i]!;
    own.area += area;
    for (const id of ids) if (!own.ids.includes(id)) own.ids.push(id);
    if (told !== undefined && !own.told.includes(told)) own.told.push(told);
    return { kind: i, ...(told === undefined ? {} : { told }) };
  };
  const glassAt = (x: number): LossParts['parts']['glasses'][number] | undefined => parts.glasses[x - parts.bodies.length];

  // ───────── 짝마다의 면 ─────────
  const joints = new Map<string, SoundJoint & { places: LossPlace[]; voids: LossVoid[]; flat: number[] }>();
  const jointOf = (i: number, j: number, way: SoundJoint['way']): NonNullable<ReturnType<typeof joints.get>> => {
    const [a, b] = way === 'side' ? [Math.min(i, j), Math.max(i, j)] : [i, j];
    const key = `${a} ${b} ${way}`;
    return joints.get(key) ?? joints.set(key, { a, b, way, pieces: [], gaps: [], lines: [], rims: [], at: [0, 0, 0], places: [], voids: [], flat: [] }).get(key)!;
  };
  rooms.forEach(({ shape }, i) => {
    for (const f of shape.faces) {
      if ((f.to !== 'room' && f.to !== 'hole') || f.room === undefined) continue;
      // 두 방이 저마다 같은 면을 든다: 벽은 차례가 앞선 방, 위아래는 아래의 방에서 본다
      if (f.way === 'wall' ? f.room < i : f.way === 'down') continue;
      const own = jointOf(i, f.room, f.way === 'wall' ? 'side' : 'stack');
      const put = (x: Omit<Piece, 'area'>): void => void ((was) => (was ? (was.area += f.area) : own.pieces.push({ ...x, area: f.area })))(own.pieces.find((p) => p.kind === x.kind && p.told === x.told));
      if (f.to === 'hole') {
        const h = parts.holes[f.hole]!;
        put(kindOf(h.door ? 'door' : 'window', [h.mark], [h.id], f.area));
        // 문의 위도 벽을 따라 본다
        if (f.place) own.places.push(f.place);
        continue;
      }
      if (f.place) (own.places.push(f.place), own.flat.push(...f.place.flat));
      if (!f.stack.length) {
        // 폭이 1 mm도 안 되는 것은 좌표의 끝자리다
        if (f.place?.voids) own.voids.push(...f.place.voids.filter((v) => Math.min(v.w, v.h) > 1e-3));
        continue;
      }
      const glass = f.stack.flatMap((x) => (x >= parts.bodies.length ? [glassAt(x)!] : []));
      const ids = f.stack.flatMap((x) => (x < 0 ? [] : [glassAt(x)?.id ?? parts.pieces[x]!.id]));
      put(kindOf(f.way !== 'wall' ? 'floor' : glass.length && ids.length === glass.length ? 'glass' : 'wall', f.stack.map((x) => (x < 0 ? Math.round(x * -1000) : glassAt(x) ? site.whom(glassAt(x)!.id).name || `#${glassAt(x)!.id}` : parts.pieces[x]!.mark || `#${parts.pieces[x]!.id}`)), [...new Set(ids)], f.area));
    }
  });

  // ───────── 벽의 끝의 틈과 두 겹 벽의 속 ─────────
  // 방마다 다른 구획이고 모든 벽이 구획선이라고 보면, 방화구획도의 셈이 이웃한 방 사이의 틈을 모두 찾는다
  const at = new Map(rooms.map((r, i) => [r.room.id, i]));
  const known = site.rooms.filter((r) => at.has(r.room.id));
  const solids = site.solids.map((s): FireSolid => (s.kind === 'wall' ? { ...s, line: true, text: '60', min: 60 } : s));
  const slits = await pacer(() => !stopped())(gaugeFire({ rooms: known.map(({ room, ...r }) => ({ id: room.id, ...r, name: `${room.id}` })), solids, holes: [] }));
  if (!slits || stopped()) return null;
  /** 세로 틈이 트인 높이의 처음과 끝 */
  const spans = new Map<SoundGap, P2>();
  const slit = (to: SoundGap[], gap: SoundGap, z: P2): void => void (to.push(gap), spans.set(gap, z));
  for (const x of slits.breaches) {
    if (x.kind !== 'gap' && x.kind !== 'open') continue;
    const [i, j] = [x.a, x.b].map((k) => at.get(known[k]!.room.id)!) as [number, number];
    const own = jointOf(i, j, 'side');
    if (own.voids.some((v) => away(x.at, v.line) < 0.15 + v.w / 100)) continue;
    const [p, q] = [known[x.a]!, known[x.b]!];
    const h = Math.max(0, Math.min(p.hi, q.hi) - Math.max(p.lo, q.lo));
    const w = x.gap ?? 0;
    const low = Math.max(p.lo, q.lo);
    slit(own.gaps, { kind: x.kind === 'open' ? 'open' : x.hollow ? 'hollow' : 'slit', at: x.at, line: x.line, w, h, area: w * h, ids: [] }, [low, low + h]);
  }

  // ───────── 천장보다 높은 데와 관 ─────────
  const bodies: ThermBody[] = [...parts.bodies, ...parts.glasses.map((g): ThermBody => ({ kind: 'other', rank: 9, solids: g.lumps.map((l) => soup(Float64Array.from(l))) }))];
  const seats = new Seats(bodies.map((b): Box => b.solids.reduce<Box>((m, { box: x }) => [Math.min(m[0], x[0]!), Math.min(m[1], x[1]!), Math.max(m[2], x[3]!), Math.max(m[3], x[4]!)], [Infinity, Infinity, -Infinity, -Infinity])));
  /** 그 자리의 방의 천장. 방을 벽면에서 들여 그렸으면 더 들어간 데에서 */
  const topOf = (i: number, p: Readonly<P2>, inward: Readonly<P2>): number => {
    const { shape } = rooms[i]!.room;
    for (const d of [0, 0.1, 0.25, 0.45]) {
      const z = levelsAt(shape!, p[0] + inward[0] * d + 1.3e-4, p[1] + inward[1] * d + 0.7e-4).reduce((m, v) => Math.max(m, v), -Infinity);
      if (Number.isFinite(z)) return z;
    }
    return shape!.bbox![5]!;
  };
  const passes = (runs?.r.list ?? []).map((x) => ({ x, id: runs!.whom(x.run).id, flat: Math.abs(x.n[2]!) > 0.7, duct: runs!.kinds.get(runs!.whom(x.run).id) === 'duct', size: x.dia ? (Math.PI / 4) * x.dia * x.dia : x.w * x.h }));
  const out: SoundJoint[] = [];
  for (const j of joints.values()) {
    if (stopped()) return null;
    const { a, b, way, places, voids, flat, ...own } = j;
    const [lo, hi] = [Math.max(rooms[a]!.room.shape!.bbox![2]!, rooms[b]!.room.shape!.bbox![2]!), Math.min(rooms[a]!.room.shape!.bbox![5]!, rooms[b]!.room.shape!.bbox![5]!)];
    const strips = way === 'side' ? stripsOf(places) : [];
    /** 구멍들: 두른 네모와 거기 든 관 */
    const thin = (v: LossVoid): boolean => way === 'side' && v.w < NARROW && v.h > 1;
    for (const v of voids) if (thin(v)) slit(own.gaps, { kind: 'slit', at: v.at, line: v.line, w: v.w, h: v.h, area: v.area, ids: [] }, [v.at[2] - v.h / 2, v.at[2] + v.h / 2]);
    const holes = voids.filter((v) => !thin(v)).map((v) => ({ ...v, z: [v.at[2] - v.h / 2, v.at[2] + v.h / 2] as P2, pipes: [] as typeof passes }));
    let roof = hi;
    if (strips.length) {
      const reach = boxOf(strips.flatMap((s) => [...s.from, ...s.to]));
      const near = seats.at([reach[0] - 1.5, reach[1] - 1.5, reach[2] + 1.5, reach[3] + 1.5]).map((k) => bodies[k]!);
      const up = await pacer(() => !stopped())(gaugeAbove(strips, near, (side, p) => ((n: P2) => topOf(side ? b : a, p, side ? n : [0 - n[0], 0 - n[1]]))(strips.reduce((m, s) => (away(p, [s.from, s.to]) < away(p, [m.from, m.to]) ? s : m)).n)));
      if (!up) return null;
      roof = Math.max(roof, up.roof);
      for (const g of up.gaps) {
        const w = Math.hypot(g.line[1][0] - g.line[0][0], g.line[1][1] - g.line[0][1]);
        const mid: V3 = [(g.line[0][0] + g.line[1][0]) / 2, (g.line[0][1] + g.line[1][1]) / 2, (g.z[0] + g.z[1]) / 2];
        // 벽 끝의 좁은 틈은 천장 속으로 이어진 것이다. 벽이 아예 없는 데의 위는 따로 말하지 않는다. 사이에 벽이 막고 있으면 다른 틈이다(128차)
        const below = w < NARROW ? own.gaps.find((x) => x.kind === 'slit' && away(mid, x.line) < 0.3 && ((z) => !!z && z[1] > g.z[0] - 0.05 && z[0] < g.z[1] + 0.05)(spans.get(x))) : undefined;
        if (below) (below.area! += g.area), (below.h! += g.high), spans.set(below, ((z) => [Math.min(z[0], g.z[0]), Math.max(z[1], g.z[1])] as P2)(spans.get(below)!));
        else if (g.top && voids.some((v) => v.w > WIDE + EVEN && v.h > TALL + EVEN && away(mid, v.line) < 0.15 && w < v.w + 0.02)) continue;
        else if (g.top) own.gaps.push({ kind: w < NARROW && strips.every((x) => Math.hypot(x.to[0] - x.from[0], x.to[1] - x.from[1]) > w + 0.05) ? 'slit' : 'short', at: mid, line: g.line, w, h: g.high, area: g.area, ids: [] });
        else holes.push({ at: mid, w, h: g.z[1] - g.z[0], area: g.area, line: g.line, z: g.z, pipes: [] });
      }
      const cover = strips.reduce((m, s) => m + Math.hypot(s.to[0] - s.from[0], s.to[1] - s.from[1]), 0);
      if (up.blind > 0.01) {
        const s = strips[0]!;
        own.gaps.push({ kind: 'blind', at: [(s.from[0] + s.to[0]) / 2, (s.from[1] + s.to[1]) / 2, hi], line: [s.from, s.to], w: Math.min(up.blind, cover), ids: [] });
      }
    }
    const cover = flat.length ? new Cover(flat) : null;
    const floors = way === 'stack' ? [rooms[a]!.room.shape!.bbox![5]!, rooms[b]!.room.shape!.bbox![2]!] : [];
    for (const p of passes) {
      const [x, y, z] = p.x.at as unknown as V3;
      let strip: Strip | undefined;
      if (way === 'side') {
        if (p.flat || z < lo - 0.05 || z > roof + 0.05) continue;
        strip = strips.find((s) => {
          const u: P2 = [s.to[0] - s.from[0], s.to[1] - s.from[1]];
          const l = Math.hypot(...u);
          const [k, t] = [dot(u, [x - s.from[0], y - s.from[1]]) / l, dot(s.n, [x - s.from[0], y - s.from[1]])];
          return k > 1e-3 - p.x.w / 2 && k < l + p.x.w / 2 - 1e-3 && t > -0.15 && t < s.deep + 0.15 && Math.abs(dot(s.n, p.x.n as unknown as number[])) > 0.5;
        });
        if (!strip) continue;
      } else if (!p.flat || z < Math.min(...floors) - 0.2 || z > Math.max(...floors) + 0.2 || !cover?.has(x, y)) continue;
      if (p.duct && !own.gaps.some((g) => g.kind === 'duct' && g.ids[0] === p.id)) own.gaps.push({ kind: 'duct', at: [x, y, z], line: [[x, y], [x, y]], ids: [p.id] });
      // 벽이 없는 데나 벽의 위로 지나는 관은 따로 말하지 않는다
      if (own.gaps.some((g) => g.kind === 'short' && away([x, y], g.line) < (strip?.deep ?? 0) + 0.2 && z > g.at[2] - g.h! / 2 - 0.05)) continue;
      const hole = holes.find((h) => (way === 'side' ? away([x, y], h.line) < (strip?.deep ?? 0) / 2 + 0.2 && z > h.z[0] - 1e-3 && z < h.z[1] + 1e-3 : ((u: P2) => Math.abs((x - h.at[0]) * u[0] + (y - h.at[1]) * u[1]) <= h.w / 2 + 1e-3 && Math.abs((y - h.at[1]) * u[0] - (x - h.at[0]) * u[1]) <= h.h / 2 + 1e-3)('u' in h && h.u ? h.u : [1, 0])));
      if (hole) hole.pipes.some((q) => q.id === p.id) || hole.pipes.push(p);
      else if (!own.gaps.some((g) => g.kind === 'tight' && g.ids[0] === p.id && Math.hypot(...g.at.map((v, k) => v - [x, y, z][k]!)) < 0.6)) own.gaps.push({ kind: 'tight', at: [x, y, z], line: [[x, y], [x, y]], w: p.x.dia || p.x.w, h: p.x.dia || p.x.h, ids: [p.id] });
    }
    for (const h of holes) {
      const u: P2 = way === 'stack' ? (('u' in h && h.u) || [1, 0]) : ((l) => (l > 0 ? [(h.line[1][0] - h.line[0][0]) / l, (h.line[1][1] - h.line[0][1]) / l] : [1, 0]) as P2)(Math.hypot(h.line[1][0] - h.line[0][0], h.line[1][1] - h.line[0][1]));
      // 옆방에 걸친 구멍이면 관도 이 짝에 든 만큼만 뺀다
      const within = (d: number, pipe: number, hole: number): number => Math.max(0, Math.min(d + pipe / 2, hole / 2) - Math.max(d - pipe / 2, 0 - hole / 2)) / pipe;
      const area = h.area - h.pipes.reduce((m, { x, size }) => {
        const [dx, dy, dz] = [0, 1, 2].map((k) => x.at[k]! - h.at[k]!) as [number, number, number];
        return m + size * within(dx * u[0] + dy * u[1], x.w, h.w) * within(way === 'stack' ? dy * u[0] - dx * u[1] : dz, x.h, h.h);
      }, 0);
      if (h.pipes.length && area < RIM) continue;
      own.gaps.push({ kind: h.pipes.length ? 'pass' : h.w > WIDE + EVEN && h.h > (way === 'side' ? TALL : WIDE) + EVEN ? 'open' : 'hole', at: h.at, line: h.line, w: h.w, h: h.h, area, ids: h.pipes.map((p) => p.id) });
    }
    const lines = strips.map((s): [P2, P2] => [s.from, s.to].map((p) => [p[0] + (s.n[0] * s.deep) / 2, p[1] + (s.n[1] * s.deep) / 2]) as [P2, P2]);
    const long = lines.reduce<[P2, P2] | null>((m, l) => (!m || Math.hypot(l[1][0] - l[0][0], l[1][1] - l[0][1]) > Math.hypot(m[1][0] - m[0][0], m[1][1] - m[0][1]) ? l : m), null);
    const spot = flat.length ? boxOf(flat) : null;
    own.at = long ? [(long[0][0] + long[1][0]) / 2, (long[0][1] + long[1][1]) / 2, lo] : spot ? [(spot[0] + spot[2]) / 2, (spot[1] + spot[3]) / 2, rooms[a]!.room.shape!.bbox![2]!] : (own.gaps[0]?.at ?? [0, 0, 0]);
    if (own.pieces.length || own.gaps.length) out.push({ ...own, a, b, way, lines, rims: strips.map(({ from: p, to: q, n, deep }) => ([[p, -0.03], [q, -0.03], [q, deep + 0.03], [p, deep + 0.03], [p, -0.03]] as const).map(([o, d]): P2 => [o[0] + n[0] * d, o[1] + n[1] * d])) });
  }
  const blank = rooms.map(({ shape }) => shape.faces.reduce((m, f) => m + (f.to === 'blank' ? f.area : 0), 0));
  return { loss, joints: out, kinds, blank, whom: (id) => site.whom(id).name || `#${id}`, dry: site.dry, mute: [...new Set([...site.mute, ...parts.mute])] };
}

/** 부위의 값: 넣은 것이 앞서고, 없으면 파일의 글에서 */
export function valueOf(kind: SoundKind, told: string | undefined, { given }: SoundSet): { db: number; by: 'given' | 'file' } | undefined {
  if (given && Object.hasOwn(given, kind.key)) return { db: given[kind.key]!, by: 'given' };
  const db = told === undefined ? undefined : decibelsOf(told);
  return db === undefined ? undefined : { db, by: 'file' };
}

/** 넣은 값으로 합친다 */
export function soundsOf(site: SoundSite, set: SoundSet): SoundFound {
  const { rooms } = site.loss;
  return {
    site, set,
    pairs: site.joints.map((joint): SoundPair => {
      const want = wantFor(set.wants, rooms[joint.a]!.room.fact, rooms[joint.b]!.room.fact);
      const list = joint.pieces.map((p) => ({ ...p, db: valueOf(site.kinds[p.kind]!, p.told, set)?.db }));
      const lacks = [...new Set(list.flatMap((p) => (p.db === undefined ? [p.kind] : [])))];
      const own: Pick<SoundPair, 'joint' | 'lacks' | 'want'> = { joint, lacks, ...(want ? { want } : {}) };
      if (joint.gaps.some((g) => g.kind === 'open')) return { ...own, state: 'open' };
      if (lacks.length) return { ...own, state: 'blind' };
      if (!list.length) return { ...own, state: 'gap' };
      const full = list as (Piece & { db: number })[];
      const db = combined(full);
      const area = full.reduce((m, p) => m + p.area, 0);
      const through = new Map<number, number>();
      for (const p of full) through.set(p.kind, (through.get(p.kind) ?? 0) + passed([p]));
      const kind = [...through].reduce((m, x) => (x[1] > m[1] ? x : m))[0];
      const mine = full.filter((p) => p.kind === kind);
      const size = mine.reduce((m, p) => m + p.area, 0);
      const rest = passed(full.filter((p) => p.kind !== kind));
      const low = !!want && db < want.db - 1e-9;
      // 나머지가 지나게 하는 것을 빼고 이 부위에 남는 몫
      const left = want ? area * 10 ** (-want.db / 10) - rest : 0;
      return {
        ...own, db, state: low ? 'low' : joint.gaps.length ? 'gap' : want ? 'fine' : 'free',
        weak: { kind, db: combined(mine), area: size, cap: rest > 0 ? -10 * Math.log10(rest / area) : Infinity, ...(low && left > 0 ? { need: -10 * Math.log10(left / size) } : {}) },
      };
    }),
  };
}
