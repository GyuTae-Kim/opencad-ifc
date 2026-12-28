/**
 * 떨어질 수 있는 가장자리를 찾는 셈(115차, 순수 — DOM 없음). 무엇을 모으는지는 falljobs.ts, 넣은 값은 fallbook.ts, 표와 그림은 fallsheet.ts. 좌표는 장면의 m.
 *
 * - 설 수 있는 윗면(stairtops.ts topsIn — 바닥 · 지붕 · 참 · 디딤판 · 경사로)의 둘레를 이웃한 것들의 귀마다 나눠, 토막마다 바깥으로 곧게 나가 본다. 넣은 거리(reach) 안에 넣은 높이(drop)보다 덜 낮은 바닥이 있으면 이어진 것이고, 없으면 떨어진다.
 *   곁의 바닥이 더 높으면(0.5 m 넘게) 거기까지 막혔는지 본다. 거기 선 벽과 좁은 턱(보의 윗면, 두꺼운 파라펫)은 디디고 서는 바닥이 아니라 지나가는 것이라, 그 바깥에서 다시 본다
 * - 떨어지는 높이는 가장자리에서 그 거리 안의 가장 높은 바닥까지다. 아래에 아무것도 그려지지 않았으면 모르는 것이고, 모형의 가장 낮은 바닥이면 땅에 놓인 것으로 본다
 * - 막는 것: 가장자리의 안쪽 0.3 m에서 바깥의 넣은 거리까지에 선 벽 · 난간 · 유리벽 · 판 · 형재 · 기둥 …을 가장자리를 따라 세운 평면에 비춘 그림자로 본다. 그림자의 윗선이 넣은 높이에 못 미치면 낮은 것이고, 비었으면 뚫린 것이다.
 *   폭이 0.2 m가 안 되게 빈 데(살 사이, 난간의 이음매)는 이어진 것으로 보고, 꺾인 귀의 양쪽에 빈 폭은 더한다
 * - 그림자에 난 구멍: 들어가는 가장 큰 원의 지름이 넣은 공보다 크면 틈이다. 공을 넣지 않아도 0.6 m가 넘으면 뚫린 것으로 본다(윗난간뿐인 것)
 * - 계단의 옆에서는 디딤판의 앞 끝들을 이은 면에서 높이를 재고(stairgauge.ts와 같다), 구멍은 디딤면에서 본다
 * - 문짝은 막는 것이 아니다. 창도 아니고, 밑벽의 높이를 적는다. 유리벽은 막는 것이다
 * - 사람이 갈 수 있는 데만 본다: 벽과 난간으로 나뉜 바닥의 조각마다 방이나 문이나 계단에 닿았는지, 닿은 조각과 막힘없이 이어졌는지 본다. 벽 밖의 처마와 캐노피가 빠진다. 난간의 바깥에 남은 턱은 그 난간이 막는지(높이와 구멍)를 본다. 창의 바깥에 턱이 있으면 넣지 않는다. 방도 문도 계단도 없는 파일은 모두 본다
 * - 결정(2026-12-27): 0.3 · 0.2 · 0.6 m, 난간이 들어와 선 거리 1.5 m는 스스로 정했다
 * - 일의 양: 윗면의 변마다 그 곁의 것들의 귀의 수 × 곁의 것들의 변의 수. 떨어지는 변마다 곁에 선 것들의 삼각형과, 비춘 그림자의 변의 수의 제곱(긴 난간 하나의 살의 수)
 */
import type { ExpressId } from '../contracts';
import { patchesOf, regionSegs } from './areagauge';
import { bodyAt, shadowOf } from './areajobs';
import { soup } from './ductgauge';
import { Print } from './firegauge';
import { areaOf, Cover, lengthOf, loopsIn, outlineOf, segsOf, shadowIn, type Segs } from './planarea';
import type { CutElement, Paced } from './plancut';
import { boxOf, Seats, type Box } from './shelf';
import { normalOf, sideOf, type Top } from './stairtops';

export type P2 = [number, number];
export type P3 = [number, number, number];

/** 설 수 있는 윗면 하나. walk가 없으면 떨어져 닿는 데일 뿐이다(기초의 윗면) */
export interface FallTop {
  top: Top;
  id: ExpressId;
  /** 이 면을 이루는 것의 가장 낮은 데 */
  under: number;
  walk?: true;
  /** 계단이나 경사로의 것이면 그 번호 */
  stair?: ExpressId;
  /** 이 면을 이루는 것마다의 자리 */
  owners: readonly { id: ExpressId; box: Box }[];
}
/** 선 것 하나: 막는 것 · 창 · 문 */
export interface FallBody {
  id: ExpressId;
  el: CutElement;
  kind: 'guard' | 'window' | 'door';
}
export interface FallWorld {
  tops: readonly FallTop[];
  bodies: readonly FallBody[];
  /** 땅의 높이들: 그 자리의 모든 면 */
  ground: (x: number, y: number) => readonly number[];
  /** 방의 자리와 높이 */
  rooms: readonly { id: ExpressId; print: Print; lo: number; hi: number }[];
  /** 승강기의 자리 */
  lifts: readonly Box[];
}
export interface FallRule {
  /** 이보다 많이 떨어지는 데를 본다(m) */
  drop: number;
  /** 막는 것의 높이(m). stair는 계단과 경사로의 옆 */
  high: number;
  stair: number;
  /** 지나가면 안 되는 공의 지름(m) */
  ball?: number | undefined;
  /** 바깥으로 보는 거리(m) */
  reach: number;
  /** 들어가는 데를 찾지 못한 바닥과 지붕까지 */
  all?: true | undefined;
}
/** 막은 것이 없음 · 문 · 창 · 낮음 · 구멍이 큼 */
export type FallKind = 'open' | 'door' | 'window' | 'low' | 'gap';
export interface FallRun {
  kind: FallKind;
  /** 가장자리의 선들(장면의 xyz) */
  lines: P3[][];
  /** 위에서 본 길이 */
  long: number;
  /** 떨어지는 높이의 가장 작은 것과 큰 것. 아래에 아무것도 없으면 null */
  drop: [number, number] | null;
  /** 막은 것의 높이(없으면 0)와, 있어야 하는 높이 */
  guard: [number, number];
  need: number;
  /** 지나가는 가장 큰 공 */
  hole?: number;
  /** 막은 것이나 문이나 창 */
  by?: ExpressId;
  /** 창의 밑벽이면 거기 걸친 창들 */
  panes?: ExpressId[];
  /** 바깥으로 */
  n: P2;
  top: number;
  /** 그 자리의 바닥(높이가 같아 하나로 본 판들 가운데 그 자리의 것)이나 계단 */
  base: ExpressId;
  room?: ExpressId;
}
export interface FallSolved {
  runs: FallRun[];
  /** 막힌 가장자리의 길이, 들어가는 데를 찾지 못해 넣지 않은 가장자리의 길이, 승강로로 난 문의 수, 셈하지 못한 가장자리의 수 */
  safe: number;
  outside: number;
  lifts: number;
  odd: number;
}

/** 디디고 서는 폭, 이어진 것으로 보는 빈 폭, 사람이 지나는 구멍, 난간이 안으로 들어와 선 거리 */
export const FOOT = 0.3;
const CLOSE = 0.2;
/** 이보다 좁게 홀로 선 것은 막는 것이 아니다 */
const STUB = 0.1;
export const BODY = 0.6;
const BACK = 1.5;
/** 벽과 난간이 바닥을 나누는 것으로 보는 높이, 벽을 자르는 높이 */
const PART = 0.7;
const CHEST = 0.5;
/** 이보다 깊으면 디딤판이 아니라 참이다 */
const TREAD = 0.5;
/** 방이 든 조각이라고 볼 폭 */
const ROOMY = 0.75;
/** 막는 것을 찾을 때 지나가는 턱과 벽의 가장 큰 폭 */
const DEEP = 0.6;
/** 지나가 보는 가장 먼 거리 */
const FAR = 1.5;
const SAME = 1e-3;
const HAIR = 1e-4;
/** 높이가 같다고 보는 차이: 이보다 적게 모자란 것은 모자란 것이 아니다 */
const LEVEL = 1e-3;

const dot = (a: Readonly<P2>, b: Readonly<P2>): number => a[0] * b[0] + a[1] * b[1];
const least = (l: readonly number[]): number => l.reduce((m, v) => Math.min(m, v), Infinity);
const most = (l: readonly number[]): number => l.reduce((m, v) => Math.max(m, v), -Infinity);
const grown = ([x0, y0, x1, y1]: Box, by: number): Box => [x0 - by, y0 - by, x1 + by, y1 + by];

interface Edge {
  a: P2;
  b: P2;
  u: P2;
  n: P2;
  long: number;
}
/** 가장자리의 한 점에서 바깥으로 나가 본 것. past는 지나간 턱과 벽의 끝까지의 거리 */
type Seen = { floor: number; at: P2; past: number } | { land: number | null; past: number; /** 그 거리 안의 더 높은 바닥 */ up: number };
/** 떨어지는 토막 하나 */
interface Fall extends Edge {
  top: number;
  from: number;
  to: number;
  z: P2;
  /** 두 끝에서의 떨어지는 높이 */
  drop: P2 | null;
  past: number;
  /** 바로 곁의 더 높은 바닥까지(없으면 Infinity). 거기까지 막혔으면 떨어지는 데가 아니다 */
  up: number;
  /** 가운데에서 안쪽으로 처음 만나는 바닥의 조각: 거기까지의 거리와 그 조각의 깊이, 그 뒤의 다른 조각 */
  part: { k: number; far: number; deep: number; behind?: { k: number; far: number } } | null;
}
const isFall = (s: Seen): s is Extract<Seen, { land: number | null }> => 'land' in s;

export function* gaugeFalls(world: FallWorld, rule: FallRule): Paced<FallSolved | null> {
  const { tops, bodies } = world;
  const prints = tops.map((t) => new Print(t.top.bare));
  const seats = new Seats(prints.map((p) => p.box));
  const flat = (b: ArrayLike<number>): Box => [b[0]!, b[1]!, b[3]!, b[4]!];
  const guards = bodies.filter((b) => b.kind === 'guard');
  const stands = new Seats(guards.map((b) => flat(b.el.bbox!)));
  const others = bodies.filter((b) => b.kind !== 'guard');
  const wings = new Seats(others.map((b) => flat(b.el.bbox!)));
  /** 벽과 난간이 높이 z의 바닥을 나누는 자리. 벽은 그 높이에서 자른 것이라 문이 난 데로는 이어진다. 난간은 위에서 본 것이라 살 사이가 이어지지 않는다 */
  const walls = new Map<string, Print | null>();
  const wallOf = (b: FallBody, z: number): Print | null => {
    const [lo, hi] = [b.el.bbox![2]!, b.el.bbox![5]!];
    if (b.kind === 'door' || lo > z + CHEST || hi < z + PART) return null;
    if (b.kind === 'window' || !/^Ifc(Wall|Column|BuildingElement)/.test(b.el.layer)) return shadeOf(b);
    const key = `${b.el.id} ${Math.round(z * 100)}`;
    let own = walls.get(key);
    if (own === undefined) {
      const segs: Segs = [];
      for (const r of bodyAt(b.el, z + CHEST).regions) regionSegs(r, segs);
      walls.set(key, (own = segs.length ? new Print(segs) : shadeOf(b)));
    }
    return own;
  };
  const shades = new Map<FallBody, Print>();
  const shadeOf = (b: FallBody): Print => shades.get(b) ?? shades.set(b, new Print(shadowOf(b.el))).get(b)!;

  // ── 바닥의 조각: 벽과 난간으로 나눈 것 ──
  interface Part {
    top: number;
    print: Print;
    loops: number[][];
    open: boolean;
    /** 좁아서 난간 밖의 턱일 수 있는 것 */
    slim?: boolean;
  }
  const parts: Part[] = [];
  const partsOf: number[][] = tops.map(() => []);
  for (const [i, t] of tops.entries()) {
    if (!t.walk) continue;
    yield;
    const own: Segs[] = [];
    if (t.stair === undefined)
      for (const [from, list] of [[stands, guards], [wings, others]] as const)
        for (const k of from.at(prints[i]!.box)) {
          const b = list[k]!;
          const { box } = prints[i]!;
          const mid = [0, 1].map((c) => Math.min(Math.max((b.el.bbox![c]! + b.el.bbox![c + 3]!) / 2, box[c]!), box[c + 2]!)) as P2;
          const wall = wallOf(b, t.top.at(mid));
          if (wall) own.push(wall.segs);
        }
    const left = own.length ? yield* outlineOf([t.top.bare, own.flat()], (has) => has(0) && !has(1)) : t.top.bare;
    for (const p of patchesOf(loopsIn(left ?? t.top.bare))) {
      const segs = p.loops.flatMap((l) => segsOf(l));
      partsOf[i]!.push(parts.push({ top: i, print: new Print(segs), loops: p.loops, open: t.stair !== undefined }) - 1);
    }
  }
  /** 자리가 든 조각 */
  const partAt = (i: number, p: P2): number => partsOf[i]!.find((k) => parts[k]!.print.cover.has(...p)) ?? -1;
  const blank = !world.rooms.length && !others.some((b) => b.kind === 'door') && !tops.some((t) => t.stair !== undefined);
  /** 들어가는 데를 묻지 않고 모두: 좁은 것은 난간 밖의 턱일 수 있다 */
  const every = (): void => parts.forEach((p) => !p.open && ([p.open, p.slim] = [true, widest(p.loops) < ROOMY]));
  if (blank) every();
  else {
    const lobbies = new Seats(world.rooms.map((r) => r.print.box));
    /** 방마다 거기 든 조각들 */
    const inside = world.rooms.map(() => [] as Part[]);
    for (const p of parts) {
      yield;
      const { at } = tops[p.top]!.top;
      const spots = spotsIn(p.print.segs);
      for (const k of lobbies.at(p.print.box)) {
        const { print, lo, hi } = world.rooms[k]!;
        if (spots.some((s) => print.cover.has(...s) && ((z) => z > lo - BODY && z < hi - CHEST)(at(s)))) inside[k]!.push(p);
      }
    }
    // 방의 테두리가 난간 밖의 턱까지 덮기도 한다: 지름 ROOMY인 원이 들지 않는 조각은, 갈 수 있는 바닥이 난간 너머에 있으면 턱이다
    for (const list of inside) {
      const main = list.reduce<Part | null>((m, p) => (!m || Math.abs(areaOf(p.print.segs)) > Math.abs(areaOf(m.print.segs)) ? p : m), null);
      for (const p of list) if (!p.open) [p.open, p.slim] = [true, p !== main && widest(p.loops) < ROOMY];
    }
    for (const { el, kind } of others) {
      if (kind !== 'door') continue;
      const b = el.bbox!;
      const box = grown(flat(b), FOOT);
      for (const i of seats.at(box))
        for (let x = 0; x <= 6; x++)
          for (let y = 0; y <= 6; y++) {
            const p: P2 = [box[0] + ((box[2] - box[0]) * x) / 6, box[1] + ((box[3] - box[1]) * y) / 6];
            if (!tops[i]!.walk || Math.abs(tops[i]!.top.at(p) - b[2]!) > 0.5) continue;
            const k = partAt(i, p);
            if (k >= 0) [parts[k]!.open, parts[k]!.slim] = [true, false];
          }
    }
  }

  /** 모형의 가장 낮은 바닥: 그 밑에 아무것도 없는 것은 땅에 놓인 것이다 */
  const base = least(tops.flatMap((t) => (t.walk && t.stair === undefined ? [t.top.z] : [])));
  /** 디딤판의 앞 끝들을 이은 면: 계단 옆의 난간의 높이는 여기서 잰다. long은 다음 단에 닿은 변의 길이 */
  const pitch = new Map<number, { at: (p: P2) => number; long: number }>();
  // ── 둘레의 토막마다 바깥으로 ──
  const link: [number, number][] = [];
  const chains: Fall[][] = [];
  for (const [i, t] of tops.entries()) {
    if (!t.walk) continue;
    for (const loop of loopsIn(t.top.bare)) {
      const own: Fall[][] = [];
      const count = loop.length / 2;
      // 바깥으로 보는 거리보다 좁게 뚫린 데는 어느 쪽으로도 빠지지 않는다
      if (areaOf(segsOf(loop)) < 0 && slimmer(loop, rule.reach)) continue;
      for (let k = 0; k < count; k++) {
        yield;
        const [a, b]: [P2, P2] = [[loop[k * 2]!, loop[k * 2 + 1]!], [loop[((k + 1) % count) * 2]!, loop[((k + 1) % count) * 2 + 1]!]];
        const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (long < SAME) continue;
        const u: P2 = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
        const edge: Edge = { a, b, u, n: [u[1], 0 - u[0]], long };
        const falls = fallsOn(edge, i);
        for (const f of falls) {
          const was = own.at(-1)?.at(-1);
          // 앞의 토막에 바로 이어지면(같은 변의 다른 바닥 위이거나, 귀를 돌아) 한 줄이다
          if (was && (was.a === f.a ? f.from - was.to < SAME : was.to > was.long - SAME && f.from < SAME && Math.hypot(was.b[0] - f.a[0], was.b[1] - f.a[1]) < SAME)) own.at(-1)!.push(f);
          else own.push([f]);
        }
      }
      // 고리의 처음과 끝이 이어지면 하나로
      const [head, tail] = [own[0], own.at(-1)];
      if (head && tail && head !== tail && ((p, q) => p.to > p.long - SAME && q.from < SAME && Math.hypot(p.b[0] - q.a[0], p.b[1] - q.a[1]) < SAME)(tail.at(-1)!, head[0]!)) (head.unshift(...tail), own.pop());
      chains.push(...own);
    }
  }
  // 갈 수 있는 조각에서 막힘없이 이어진 조각도
  const next = new Map<number, number[]>();
  for (const [p, q] of link) (next.get(p) ?? next.set(p, []).get(p)!).push(q), (next.get(q) ?? next.set(q, []).get(q)!).push(p);
  const line = parts.flatMap((p, k) => (p.open ? [k] : []));
  for (let k = 0; k < line.length; k++) for (const j of next.get(line[k]!) ?? []) if (!parts[j]!.open) (parts[j]!.open = true), line.push(j);
  if (rule.all) every();

  /** 변 하나에서 떨어지는 토막들. 이어진 데는 link에 */
  function fallsOn(edge: Edge, i: number): Fall[] {
    const { a, u, n, long } = edge;
    const { at } = tops[i]!.top;
    const go = (s: number, t = 0): P2 => [a[0] + u[0] * s + n[0] * t, a[1] + u[1] * s + n[1] * t];
    const box = grown(boxOf([...edge.a, ...edge.b]), rule.reach + FAR);
    const near = seats.at(box);
    const [low, high] = [Math.min(at(a), at(edge.b)), Math.max(at(a), at(edge.b))];
    // 지나가는 것: 이 바닥의 높이에 걸친 벽과 보와 난간
    const solid = stands.at(box).map((k) => guards[k]!).filter((b) => b.el.bbox![5]! >= low - rule.drop && b.el.bbox![2]! <= high + BODY).map(shadeOf);
    const tall = [...stands.at(box).map((k) => guards[k]!), ...wings.at(box).map((k) => others[k]!)];
    const seen = (s: number): Seen => {
      const o = go(s);
      const z = at(o);
      let past = 0;
      let up = Infinity;
      for (let turn = 0; turn < 8; turn++) {
        const to = past + rule.reach;
        let land = -Infinity;
        let beside: { floor: number; at: P2; past: number } | null = null;
        for (const j of near) {
          for (const [t0, t1] of prints[j]!.along(o, n)) {
            if (t1 < past + SAME || t0 > to - HAIR) continue;
            const from = Math.max(t0, past);
            const p = go(s, Math.min(from + 5e-4, (from + t1) / 2));
            const h = tops[j]!.top.at(p);
            if (h < z - rule.drop - HAIR) land = Math.max(land, h);
            else if ((h <= z + CHEST || (tops[j]!.stair === undefined && tops[j]!.under <= z + BODY)) && t1 - from > 0.05) beside = !beside || from < beside.past ? { floor: j, at: go(s, from + Math.min(0.02, (t1 - from) / 2)), past: from } : beside;
            else up = Math.min(up, h - z);
          }
        }
        if (beside) return beside;
        for (const t of [past + SAME, past + rule.reach / 2, to - SAME]) for (const h of world.ground(...go(s, t))) if (h >= z - rule.drop - HAIR) return { floor: -1, at: go(s, t), past }; else land = Math.max(land, h);
        const next = most(solid.flatMap((p) => p.along(o, n).flatMap(([t0, t1]) => (t0 < to && t1 > past + SAME ? [t1] : []))));
        if (next <= past) return { land: Number.isFinite(land) ? land : null, past, up };
        if (next > FAR) {
          // 턱이 바깥으로 길게 이어지면(가장자리에 곧은 벽의 윗면) 그것을 밟고 닿는 바닥까지
          const j = near.find((k) => prints[k]!.along(o, n).some(([t0, t1]) => t1 > to && t0 < FAR && t1 - Math.max(t0, to) > 0.05 && Math.abs(tops[k]!.top.at(go(s, Math.max(t0, to) + SAME)) - z) <= rule.drop));
          return j === undefined ? { land: Number.isFinite(land) ? land : null, past, up } : { floor: j, at: go(s, to), past: to };
        }
        past = next;
      }
      return { land: null, past, up };
    };
    const stops = [0, long];
    const put = (x: number): void => void (x > HAIR && x < long - HAIR && stops.push(x));
    const halls = tall.flatMap((b) => wallOf(b, at(go(long / 2)))?.segs ?? []);
    for (const segs of [...near.map((j) => prints[j]!.segs), ...solid.map((p) => p.segs), halls])
      for (let k = 0; k + 3 < segs.length; k += 4) {
        const [d0, d1]: [P2, P2] = [[segs[k]! - a[0], segs[k + 1]! - a[1]], [segs[k + 2]! - a[0], segs[k + 3]! - a[1]]];
        const [x0, t0, x1, t1] = [dot(d0, u), dot(d0, n), dot(d1, u), dot(d1, n)];
        if (Math.max(t0, t1) < 0 - FOOT || Math.min(t0, t1) > rule.reach + FAR) continue;
        if (t0 > (segs === halls ? 0 - FOOT : 0 - SAME)) put(x0);
        for (const t of [SAME, rule.reach]) if (t0 > t !== t1 > t) put(x0 + ((x1 - x0) * (t - t0)) / (t1 - t0));
      }
    stops.sort((p, q) => p - q);
    const sameAs = (p: Seen, q: Seen): boolean => (isFall(p) ? isFall(q) && (p.land === null ? q.land === null : q.land !== null && Math.abs(p.land - q.land) < 0.05) : !isFall(q) && p.floor === q.floor);
    /** 두 자리의 사이에서 답이 바뀌는 데 */
    const turnAt = (s: number, p: Seen, e: number): number => {
      for (let k = 0; k < 24 && e - s > 2e-5; k++) ((m) => (sameAs(seen(m), p) ? (s = m) : (e = m)))((s + e) / 2);
      return (s + e) / 2;
    };
    const out: Fall[] = [];
    const push = (from: number, to: number, what: Seen): void => {
      const mid = (from + to) / 2;
      const part = innerOf(i, edge, mid);
      if (!isFall(what)) {
        if (tops[i]!.stair !== undefined && what.floor >= 0 && part && part.deep < TREAD && to - from > (pitch.get(i)?.long ?? 0)) {
          const o = go(mid);
          const rise = tops[what.floor]!.top.at(what.at) - at(o);
          if (rise > 0.02 && rise < CHEST) pitch.set(i, { long: to - from, at: (p) => at(p) + rise * Math.max(0, 1 + dot([p[0] - o[0], p[1] - o[1]], n) / part.deep) });
        }
        const j = what.floor < 0 ? -1 : partAt(what.floor, what.at);
        // 벽이나 난간이 사이에 서 있지 않을 때만 건너간다
        if (part && part.far < 0.02 && j >= 0 && Math.abs(tops[what.floor]!.top.at(what.at) - at(go(mid))) <= rule.drop && !tall.some((b) => wallOf(b, at(go(mid)))?.along(go(mid), n).some(([t0, t1]) => t1 > -SAME && t0 < what.past + SAME && t1 - t0 > SAME))) link.push([part.k, j]);
        return;
      }
      const z: P2 = [at(go(from)), at(go(to))];
      const [p, q] = [seen(from + Math.min(SAME, (to - from) / 4)), seen(to - Math.min(SAME, (to - from) / 4))];
      const drop = [p, q].every((x) => isFall(x) && x.land !== null) ? ([z[0] - (p as { land: number }).land, z[1] - (q as { land: number }).land] as P2) : null;
      if (!drop && Math.max(...z) - base <= rule.drop) return;
      const was = out.at(-1);
      const next: Fall = { ...edge, top: i, from, to, z, drop, past: what.past, up: what.up, part };
      if (was && from - was.to < SAME && (was.drop && drop ? Math.abs(was.drop[1] - drop[0]) < 5e-3 : was.drop === drop) && was.part?.k === part?.k && Math.abs(was.past - next.past) < 0.05 && Math.abs((was.part?.far ?? 0) - (part?.far ?? 0)) < 0.02 && (was.part?.deep ?? 0) < FOOT === (part?.deep ?? 0) < FOOT && Math.abs(Math.min(was.up, 9) - Math.min(next.up, 9)) < 0.01) {
        was.to = to;
        was.z[1] = z[1];
        if (was.drop) was.drop[1] = drop![1];
        was.past = Math.max(was.past, next.past);
        if (part && was.part) was.part.deep = Math.min(was.part.deep, part.deep);
      } else out.push(next);
    };
    for (let k = 1; k < stops.length; k++) {
      const [s, e] = [stops[k - 1]!, stops[k]!];
      if (e - s < 5e-5) continue;
      const pad = Math.min(5e-5, (e - s) / 4);
      const at3 = [s + pad, (s + e) / 2, e - pad];
      const got = at3.map(seen);
      let from = s;
      for (const j of [1, 2]) {
        if (sameAs(got[j - 1]!, got[j]!)) continue;
        const x = turnAt(at3[j - 1]!, got[j - 1]!, at3[j]!);
        push(from, x, got[j - 1]!);
        from = x;
      }
      push(from, e, got[2]!);
    }
    return out;
  }
  /** 변의 안쪽으로 처음 만나는 바닥의 조각. 갈 수 있는지는 나중에 안다 */
  function innerOf(i: number, { a, u, n }: Edge, s: number): Fall['part'] {
    const o: P2 = [a[0] + u[0] * s, a[1] + u[1] * s];
    const spans = partsOf[i]!.flatMap((k) => parts[k]!.print.along(o, n).flatMap(([t0, t1]) => (t1 < 0.02 && t1 - t0 > SAME ? [{ k, far: Math.max(0, 0 - t1), deep: t1 - t0 }] : []))).sort((p, q) => p.far - q.far);
    if (!spans.length) return null;
    // 디디고 설 수 없게 좁게 남은 띠는 그 뒤의 바닥에서 본다
    const wide = spans.find((x) => x.deep >= FOOT);
    const first = wide ?? spans[0]!;
    // 바닥은 더 이어지는데 선 것이 그 위를 따라간다(곧은 난간의 마구리, 벽 밑): 이 자리만으로는 모른다
    if (!wide && prints[i]!.along(o, n).some(([t0, t1]) => t1 > -0.02 && t0 < -2 * FOOT)) return null;
    const behind = spans.find((x) => x.far > first.far && x.k !== first.k);
    return { ...first, ...(behind ? { behind } : {}) };
  }

  // ── 막는 것 ──
  const runs: FallRun[] = [];
  const sum = { safe: 0, outside: 0, lifts: 0, odd: 0 };
  /** 토막에서 안쪽으로 볼 거리. set은 갈 수 없는 턱의 안쪽에 선 난간에서 보는 것, null은 갈 수 있는 데가 없는 것 */
  const viewOf = ({ part: p }: Fall): { back: number; set: boolean } | null => {
    if (!p || p.far > BACK) return null;
    const beyond = p.behind && parts[p.behind.k]!.open && p.behind.far <= BACK ? { back: p.behind.far + 0.02, set: true } : null;
    if (parts[p.k]!.open && !(beyond && parts[p.k]!.slim)) return { back: p.far > 0.02 ? Math.max(FOOT, p.far + 0.02) : Math.min(FOOT, p.deep / 2), set: false };
    return beyond;
  };
  /** 이웃과 같이 볼 만큼 짧은 토막인지 */
  const brief = (f: Fall): boolean => f.to - f.from < (f.part && f.part.far <= BACK ? FOOT : BACK);
  for (const own of chains) {
    yield;
    const joint = ((p, q) => p !== q && p.to > p.long - SAME && q.from < SAME && Math.hypot(p.b[0] - q.a[0], p.b[1] - q.a[1]) < SAME)(own.at(-1)!, own[0]!);
    // 온 둘레를 도는 줄은 갈 수 없는 데의 바로 뒤나 보는 데가 바뀌는 자리에서, 그런 데가 없으면 가장 긴 토막의 가운데에서 시작한다
    const looks = joint ? own.map((f) => ((v) => (v ? v.set : brief(f) ? undefined : null))(viewOf(f))) : [];
    const gone = looks.some((v) => v === null) ? looks.indexOf(null) : looks.findIndex((v, i) => v !== undefined && looks.slice(i + 1).concat(looks).find((x) => x !== undefined) !== v);
    const chain = !joint ? own : gone < 0 ? turnedAt(own) : [...own.slice(gone + 1), ...own.slice(0, gone + 1)];
    const views = chain.map(viewOf);
    // 귀의 곁에서는 안쪽으로 본 선이 옆 변의 난간이나 벽을 따라간다: 짧은 토막은 이웃과 같이 본다
    const groups: { list: Fall[]; back: number[]; set: boolean }[] = [];
    let was: { back: number; set: boolean } | null = null;
    chain.forEach((f, i) => {
      const long = f.to - f.from;
      const own = views[i] ?? (brief(f) ? (views.slice(0, i).reverse().find(Boolean) ?? views.slice(i + 1).find(Boolean) ?? null) : null);
      if (!own) {
        if (f.part && f.part.far <= BACK) sum.outside += long;
        was = null;
        return;
      }
      const last = groups.at(-1);
      if (last && was && (was.set === own.set || !views[i])) (last.list.push(f), last.back.push(own.back));
      else groups.push({ list: [f], back: [own.back], set: own.set });
      was = own;
    });
    // 온 둘레가 한 줄이면 처음과 끝이 이어진다
    const ring = joint && gone < 0 && groups.length === 1;
    for (const { list, back, set } of groups) {
      const got = yield* guarded(list, back, ring, set);
      if (!got) {
        sum.odd++;
        continue;
      }
      runs.push(...got.runs);
      if (set && !got.runs.length) sum.outside += got.safe;
      else sum.safe += got.safe;
    }
  }

  /** 한 줄로 이어진 토막들에서 막히지 않은 데들 */
  function* guarded(list: readonly Fall[], back: readonly number[], ring: boolean, set: boolean): Paced<{ runs: FallRun[]; safe: number } | null> {
    const { top, stair } = tops[list[0]!.top]!;
    const high = stair === undefined ? rule.high : rule.stair;
    /** 줄을 편 자리 */
    const starts = list.reduce<number[]>((l, f) => [...l, l.at(-1)! + f.to - f.from], [0]);
    const whole = starts.pop()!;
    const marks: { id: ExpressId; kind: FallBody['kind']; s0: number; s1: number; top: number }[] = [];
    /** 높이를 재는 면: 계단이면 앞 끝을 이은 면 */
    const lean = pitch.get(list[0]!.top)?.at;
    const flatten = (from: Seats, of: readonly FallBody[], kinds: FallBody['kind'], floor = lean ?? top.at): Shade => {
      const out: Shade = { P: [], T: [], caps: [] };
      list.forEach((f, i) => {
        const [lo, hi] = [Math.min(...f.z), Math.max(...f.z) + high];
        const out_ = Math.min(f.past, DEEP) + rule.reach;
        for (const k of from.at(grown(boxOf([...f.a, ...f.b]), Math.max(out_, back[i]!)))) {
          const body = of[k]!;
          const b = body.el.bbox!;
          if (body.kind !== kinds || b[5]! < lo + 5e-3 || b[2]! > hi) continue;
          const [s0, s1, t] = flattened(body, f, floor, starts[i]!, [0 - back[i]!, out_], high, out);
          if (t > 0 && floor === (lean ?? top.at)) marks.push({ id: body.id, kind: body.kind, s0, s1, top: t });
        }
      });
      return out;
    };
    // 온 둘레를 돌면 처음과 끝의 너머도 이어서 비춘다
    const pad = ring ? FOOT : 0;
    const wrap = ({ P, T, caps }: Shade): Segs => {
      const own = [...shadowIn(P, T), ...caps];
      return pad ? [...own, ...[whole, 0 - whole].flatMap((by) => own.map((v, i) => (i % 2 ? v : v + by)))] : own;
    };
    const rect = segsOf([0 - pad, 0, whole + pad, 0, whole + pad, high, 0 - pad, high]);
    const shown = wrap(flatten(stands, guards, 'guard'));
    // 곁의 더 높은 바닥의 위는 막힌 것과 같다: 거기까지만 막혔으면 된다
    const steps = list.flatMap((f, i) => (f.up < high ? segsOf([starts[i]!, f.up - 2e-3, starts[i]! + f.to - f.from, f.up - 2e-3, starts[i]! + f.to - f.from, high, starts[i]!, high]) : []));
    const solid = shown.length || steps.length ? yield* outlineOf([rect, [...shown, ...steps]], (has) => has(0) && has(1)) : [];
    if (!solid) return null;
    const glass = wrap(flatten(wings, others, 'window'));
    const panes = glass.length ? yield* outlineOf([rect, [...glass, ...solid]], (has) => has(0) && has(1)) : null;
    flatten(wings, others, 'door');
    const crest = new Crest(solid, [0 - pad, whole + pad], high);
    const sill = panes?.length ? new Crest(panes, [0 - pad, whole + pad], high) : null;
    const doors = marks.filter((m) => m.kind === 'door' && m.top > CHEST);
    // 낮거나 빈 데
    let pieces: { from: number; to: number; kind: FallKind | 'ok'; guard: [number, number]; hole?: number; by?: ExpressId }[] = [];
    const cuts = [...crest.cuts, ...(sill ? sill.cuts : []), ...doors.flatMap((d) => [d.s0, d.s1]), ...starts, whole].filter((s) => s >= 0 && s <= whole).sort((p, q) => p - q);
    for (let k = 1; k < cuts.length; k++) {
      const [from, to] = [cuts[k - 1]!, cuts[k]!];
      if (to - from < HAIR) continue;
      const mid = (from + to) / 2;
      const h = crest.at(mid);
      let piece: (typeof pieces)[number];
      if (h >= high - LEVEL) piece = { from, to, kind: 'ok', guard: [high, high] };
      else {
        const door = doors.find((d) => d.s0 < mid && d.s1 > mid);
        const ends = [crest.at(from + (to - from) * 1e-3), crest.at(to - (to - from) * 1e-3)] as const;
        const guard: [number, number] = [Math.min(...ends), Math.max(...ends)];
        piece = door ? { from, to, kind: 'door', guard, by: door.id } : sill && sill.at(mid) >= high - LEVEL ? { from, to, kind: 'window', guard } : { from, to, kind: h < 0.02 ? 'open' : 'low', guard: h < 0.02 ? [0, 0] : guard };
      }
      const was = pieces.at(-1);
      if (was && was.kind === piece.kind && was.by === piece.by && was.to > from - SAME && (piece.kind !== 'low' || Math.min(Math.abs(was.guard[0] - piece.guard[0]), Math.abs(was.guard[1] - piece.guard[1]), Math.abs(was.guard[1] - piece.guard[0]), Math.abs(was.guard[0] - piece.guard[1])) < 0.01)) {
        was.to = to;
        was.guard = [Math.min(was.guard[0], piece.guard[0]), Math.max(was.guard[1], piece.guard[1])];
      } else pieces.push(piece);
    }
    const loose = (x: (typeof pieces)[number] | undefined): boolean => !!x && /open|low/.test(x.kind);
    const joined = (): typeof pieces => pieces.reduce<typeof pieces>((l, p) => {
      const was = l.at(-1);
      if (was && was.kind === p.kind && was.by === p.by && was.to > p.from - SAME && (p.kind !== 'low' || Math.abs(was.guard[1] - p.guard[0]) < 0.01 || Math.abs(was.guard[0] - p.guard[1]) < 0.01)) {
        was.to = p.to;
        was.guard = [Math.min(was.guard[0], p.guard[0]), Math.max(was.guard[1], p.guard[1])];
      } else l.push({ ...p });
      return l;
    }, []);
    // 옆에서 본 난간의 마구리나 따로 선 동자처럼 좁게 솟은 것은 곁의 더 낮은 것과 하나다. 홀로 선 것부터
    for (const alone of [true, false]) {
      const was = pieces;
      pieces = was.map((p, k) => {
        const beside = [was[k - 1], was[k + 1]].filter((x): x is typeof p => loose(x) && x!.guard[1] < p.guard[0] - LEVEL);
        if (alone ? p.kind !== 'ok' || p.to - p.from >= STUB || beside.length < 2 : !loose(p) || p.to - p.from >= CLOSE || !beside.length) return p;
        const { kind, guard } = beside.reduce((m, x) => (x.guard[0] < m.guard[0] ? x : m));
        return { ...p, kind, guard: [...guard] };
      });
      pieces = joined();
    }
    // 높이가 되는 데의 구멍
    const ball = Math.min(rule.ball ?? BODY, BODY);
    const shut = pieces.filter((p) => p.kind === 'ok');
    // 구멍은 디딤면에서 본다
    const flush = lean && shut.length ? wrap(flatten(stands, guards, 'guard', top.at)) : solid;
    const free = shut.length ? yield* outlineOf([shut.flatMap((p) => segsOf([p.from, 0, p.to, 0, p.to, high, p.from, high])), flush], (has) => has(0) && !has(1)) : [];
    if (!free) return null;
    const filled = new Cover(glass);
    const holes: { from: number; to: number; d: number; sill?: number }[] = patchesOf(loopsIn(free)).flatMap(({ loops }) => {
      const b = boxOf(loops[0]!);
      const size = Math.min(b[2] - b[0], b[3] - b[1]);
      // 창이 낸 구멍이면 창이다: 밑벽의 높이를 적는다. 붙박이 창짝 곁의 좁은 여는 창짝도(119차)
      if (size > Math.min(CLOSE, ball + 5e-4) && glass.length > 0 && filled.has((b[0] + b[2]) / 2, (b[1] + b[3]) / 2)) return [{ from: b[0], to: b[2], d: size, sill: b[1] }];
      const d = size > ball ? widest(loops) : 0;
      return d > ball + 5e-4 ? [{ from: b[0], to: b[2], d }] : [];
    }).sort((p, q) => p.from - q.from);
    const gaps: typeof holes = [];
    for (const g of holes) ((l) => (l && l.sill === undefined && g.sill === undefined && g.from - l.to < FOOT ? ((l.to = Math.max(l.to, g.to)), (l.d = Math.max(l.d, g.d))) : gaps.push({ ...g })))(gaps.at(-1));
    const bad = pieces.flatMap((p) => (p.kind === 'ok' ? gaps.flatMap((g) => ((from, to) => (to - from > SAME ? [g.sill === undefined ? { from, to, kind: 'gap' as const, guard: [high, high] as [number, number], hole: g.d } : { from, to, kind: 'window' as const, guard: [g.sill, g.sill] as [number, number] }] : []))(Math.max(p.from, g.from), Math.min(p.to, g.to))) : p.to - p.from > 0.01 || (ring && (p.from < SAME || p.to > whole - SAME)) ? [p] : [])).filter((p) => !set || p.kind !== 'window');
    const out: FallRun[] = [];
    let short = 0;
    for (const p of bad) {
      short += p.to - p.from;
      const by = p.by ?? (p.kind === 'open' ? [] : marks).filter((m) => m.kind === (p.kind === 'window' ? 'window' : 'guard')).map((m) => ({ m, on: Math.min(m.s1, p.to) - Math.max(m.s0, p.from) })).filter((x) => x.on > SAME && (p.kind !== 'low' || x.m.top > p.guard[0] - 0.02)).sort((x, y) => y.on - x.on)[0]?.m.id;
      // 떨어지는 높이가 크게 바뀌는 데에서 나눈다
      const own: { f: Fall; from: number; to: number; drop: P2 | null }[] = [];
      list.forEach((f, i) => {
        const [from, to] = [Math.max(p.from, starts[i]!) - starts[i]!, Math.min(p.to, starts[i]! + f.to - f.from) - starts[i]!];
        if (to - from < HAIR) return;
        const l = f.to - f.from;
        own.push({ f, from: f.from + from, to: f.from + to, drop: f.drop && ([from, to].map((s) => f.drop![0] + ((f.drop![1] - f.drop![0]) * s) / l) as P2) });
      });
      let parted: (typeof own)[] = [];
      for (const x of own) ((l) => (l && (l.at(-1)!.drop && x.drop ? Math.abs(l.at(-1)!.drop![1] - x.drop[0]) < 0.1 : l.at(-1)!.drop === x.drop) ? l.push(x) : parted.push([x])))(parted.at(-1));
      // 아주 짧게 다른 것은 곁의 것에 넣는다. 떨어지는 높이는 곁의 것이다
      const size = (l: typeof own): number => l.reduce((n, x) => n + x.to - x.from, 0);
      parted = parted.reduce<typeof parted>((l, x, i) => {
        const was = l.at(-1);
        if (was && size(x) < STUB) was.push(...x.map((y) => ({ ...y, drop: null })));
        else if (was && i && size(was) < STUB) l[l.length - 1] = [...was.map((y) => ({ ...y, drop: null })), ...x];
        else l.push(x);
        return l;
      }, []);
      for (const l of parted) {
        const point = ({ a, u }: Edge, s: number): P3 => ((q: P2) => [...q, top.at(q)] as P3)([a[0] + u[0] * s, a[1] + u[1] * s]);
        const points = straightened(l.flatMap((x) => [point(x.f, x.from), point(x.f, x.to)]));
        const drops = l.flatMap((x) => x.drop ?? []);
        const mid = l.reduce((m, x) => (x.to - x.from > m.to - m.from ? x : m));
        const o: P2 = ((q) => [q[0], q[1]] as P2)(point(mid.f, (mid.from + mid.to) / 2));
        const { n } = mid.f;
        if (p.kind === 'door' && world.lifts.some((b) => ((x, y) => x > b[0] - 0.3 && x < b[2] + 0.3 && y > b[1] - 0.3 && y < b[3] + 0.3)(o[0] + n[0] * (mid.f.past + FOOT), o[1] + n[1] * (mid.f.past + FOOT)))) {
          sum.lifts++;
          continue;
        }
        const spot: P2 = [o[0] - n[0] * FOOT, o[1] - n[1] * FOOT];
        const z = top.at(spot);
        const room = world.rooms.find((r) => z > r.lo - 0.6 && z < r.hi - 0.5 && r.print.cover.has(...spot));
        out.push({ kind: p.kind as FallKind, lines: [points], long: l.reduce((s, x) => s + x.to - x.from, 0), drop: drops.length ? [least(drops), most(drops)] : null, guard: p.guard, need: high, ...(p.hole === undefined ? {} : { hole: p.hole }), ...(by === undefined ? {} : { by }), ...(p.kind === 'window' ? { panes: [...new Set(marks.flatMap((m) => (m.kind === 'window' && Math.min(m.s1, p.to) - Math.max(m.s0, p.from) > SAME ? [m.id] : [])))] } : {}), n, top: list[0]!.top, base: ownerAt(tops[list[0]!.top]!, [o[0] - n[0] * 0.02, o[1] - n[1] * 0.02]), ...(room ? { room: room.id } : {}) });
      }
    }
    const [head, tail] = [out[0], out.at(-1)];
    const across = bad.length ? bad[0]!.from + whole - bad.at(-1)!.to : Infinity;
    if (ring && head && tail && head !== tail && across < (head.kind === 'gap' ? FOOT : SAME) && head.kind === tail.kind && (head.by === tail.by || /open|low|gap/.test(head.kind)) && !head.drop === !tail.drop && Math.abs((head.drop?.[0] ?? 0) - (tail.drop?.[1] ?? 0)) < 0.1 && Math.abs(head.guard[0] - tail.guard[1]) < 0.01) {
      out.pop();
      out[0] = { ...(tail.long > head.long ? tail : head), lines: [[...tail.lines[0]!, ...head.lines[0]!.slice(1)]], long: head.long + tail.long + across, drop: head.drop && [Math.min(head.drop[0], tail.drop![0]), Math.max(head.drop[1], tail.drop![1])], ...(head.hole === undefined ? {} : { hole: Math.max(head.hole, tail.hole!) }) };
    }
    return { runs: out, safe: whole - short };
  }
  return { runs: joinRuns(runs, tops), ...sum };
}

/** 온 둘레를 도는 줄을 가장 긴 토막의 가운데에서 시작하게: 귀의 곁에서 시작하면 귀의 양쪽을 함께 보지 못한다 */
function turnedAt(l: readonly Fall[]): Fall[] {
  const k = l.reduce((m, f, i) => (f.to - f.from > l[m]!.to - l[m]!.from ? i : m), 0);
  const f = l[k]!;
  const mid = (f.from + f.to) / 2;
  const half = ([p, q]: P2): number => (p + q) / 2;
  return [
    { ...f, from: mid, z: [half(f.z), f.z[1]], drop: f.drop && [half(f.drop), f.drop[1]] },
    ...l.slice(k + 1),
    ...l.slice(0, k),
    { ...f, to: mid, z: [f.z[0], half(f.z)], drop: f.drop && [f.drop[0], half(f.drop)] },
  ];
}
/** 그 자리를 덮은 것 가운데 가장 작은 것 */
function ownerAt({ id, stair, owners }: FallTop, [x, y]: P2): ExpressId {
  const on = owners.filter(({ box: b }) => x > b[0] && x < b[2] && y > b[1] && y < b[3]);
  const size = ({ box: b }: (typeof owners)[number]): number => (b[2] - b[0]) * (b[3] - b[1]);
  return stair ?? (on.length ? on.reduce((m, o) => (size(o) < size(m) ? o : m)).id : id);
}
/** 계단처럼 단마다 나뉜 것을 끝이 닿은 것끼리 한 줄로 */
function joinRuns(runs: readonly FallRun[], tops: readonly FallTop[]): FallRun[] {
  const out: FallRun[] = [];
  const root = runs.map((_, i) => i);
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i]!)));
  const ends = (r: FallRun): P3[] => ((l) => [l[0]!, l.at(-1)!])(r.lines[0]!);
  runs.forEach((a, i) => {
    const stair = tops[a.top]!.stair;
    if (stair === undefined) return;
    for (let j = 0; j < i; j++) {
      const b = runs[j]!;
      if (tops[b.top]!.stair !== stair || a.kind !== b.kind || !a.drop !== !b.drop || dot(a.n, b.n) < 0.7 || (a.kind === 'low' && Math.abs(a.guard[0] - b.guard[0]) > 0.01)) continue;
      if (ends(a).some((p) => ends(b).some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.06 && Math.abs(p[2] - q[2]) < 0.5))) root[find(i)] = find(j);
    }
  });
  const by = new Map<number, FallRun[]>();
  runs.forEach((r, i) => ((k) => by.get(k)?.push(r) ?? by.set(k, [r]))(find(i)));
  for (const l of by.values()) {
    const main = l.reduce((m, r) => ((r.drop?.[1] ?? 0) > (m.drop?.[1] ?? 0) ? r : m));
    const holes = l.flatMap((r) => r.hole ?? []);
    out.push({ ...main, lines: l.flatMap((r) => r.lines).sort((p, q) => p[0]![2] - q[0]![2]), long: l.reduce((s, r) => s + r.long, 0), drop: main.drop && [least(l.map((r) => r.drop![0])), most(l.map((r) => r.drop![1]))], guard: [least(l.map((r) => r.guard[0])), most(l.map((r) => r.guard[1]))], ...(holes.length ? { hole: most(holes) } : {}) });
  }
  return out;
}
/** 겹친 점과, 앞뒤의 점과 한 직선에 놓인 점을 뺀다 */
function straightened(l: readonly P3[]): P3[] {
  const out: P3[] = [];
  const apart = (p: P3, q: P3): number => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  for (const p of l) {
    if (out.length && apart(out.at(-1)!, p) < SAME) continue;
    const [a, b] = [out.at(-2), out.at(-1)];
    if (a && b && apart(a, b) + apart(b, p) - apart(a, p) < 1e-6) out.pop();
    out.push(p);
  }
  return out;
}
/** 도형의 속에 든 점들: 큰 세모 몇의 무게중심 대신 변마다 안으로 들어온 점 */
function spotsIn(segs: Segs): P2[] {
  const cover = new Cover(segs);
  const out: P2[] = [];
  for (let i = 0; i + 3 < segs.length; i += 4) {
    const [x, y, u, v] = [segs[i]!, segs[i + 1]!, segs[i + 2]!, segs[i + 3]!];
    const l = Math.hypot(u - x, v - y);
    if (l < 0.2) continue;
    for (const d of [0.35, 1]) ((p: P2) => cover.has(...p) && out.push(p))([(x + u) / 2 - ((v - y) / l) * d, (y + v) / 2 + ((u - x) / l) * d]);
  }
  return out;
}

const soups = new WeakMap<CutElement, ReturnType<typeof soup>>();
/** 세운 평면에 비춘 것: 삼각형들과, 보는 데를 꿰뚫고 지나가 겉면이 비치지 않는 것의 단면(방향이 있는 토막들) */
interface Shade {
  P: number[];
  T: number[];
  caps: Segs;
}
/** 선 것 하나를 가장자리를 따라 세운 평면(편 자리, 바닥에서의 높이)에 비춰 out에 더한다. 비친 데의 처음과 끝과 가장 높은 데(없으면 0)를 준다 */
function flattened({ el }: FallBody, f: Fall, floor: (p: P2) => number, start: number, [t0, t1]: readonly [number, number], high: number, out: Shade): [number, number, number] {
  const { P, T } = soups.get(el) ?? soups.set(el, soup(el)).get(el)!;
  const { a, u, n, from, to } = f;
  const long = Math.max(f.long, 1e-3);
  const z0 = floor(a);
  const rise = (floor([a[0] + u[0] * long, a[1] + u[1] * long]) - z0) / long;
  let [lo, hi, top] = [Infinity, -Infinity, 0];
  const LIMITS = [[0, from, 1], [0, to, -1], [2, 0, 1], [2, high, -1], [1, t0, 1], [1, t1, -1]] as const;
  // 보는 데보다 더 안에서 더 밖으로 지나가는 것(가장자리에 곧은 벽)은 가운데에서 자른 단면으로 안다: 그 너머의 겉면을 안팎의 부호대로 더하면 속인 데만 남는다
  const b = el.bbox!;
  const reach = [0, 1, 2, 3].map((k) => (b[k & 1 ? 3 : 0]! - a[0]) * n[0] + (b[k & 2 ? 4 : 1]! - a[1]) * n[1]);
  const side = least(reach) < t0 && most(reach) > t1 ? sideOf(P, T, el.meshes.every((m) => m.closed)) : 0;
  const mid = (t0 + t1) / 2;
  for (let t = 0; t + 2 < T.length; t += 3) {
    let ring = [0, 1, 2].map((k): P3 => {
      const i = T[t + k]!;
      const [x, y] = [P[i]! - a[0], P[i + 1]! - a[1]];
      const s = x * u[0] + y * u[1];
      return [s, x * n[0] + y * n[1], P[i + 2]! - z0 - rise * s];
    });
    if (side) {
      const past = trimmed(ring, [...LIMITS.slice(0, 4), [1, mid, 1]]);
      const flat = past.flatMap((p) => [start + p[0] - from, p[2]]);
      const area = past.length < 3 ? 0 : areaOf(segsOf(flat));
      if (Math.abs(area) > 1e-9) {
        const m = normalOf(P, T[t]!, T[t + 1]!, T[t + 2]!);
        const out_ = (m[0] * n[0] + m[1] * n[1]) * side > 0;
        segsOf(out_ === area > 0 ? flat : flat.map((_, i) => flat[flat.length - 2 - (i - (i % 2)) + (i % 2)]!), out.caps);
        for (const p of past) [lo, hi, top] = [Math.min(lo, start + p[0] - from), Math.max(hi, start + p[0] - from), Math.max(top, p[2])];
      }
    }
    ring = trimmed(ring, LIMITS);
    if (ring.length < 3) continue;
    const at = out.P.length;
    for (const p of ring) {
      const s = start + p[0] - from;
      [lo, hi, top] = [Math.min(lo, s), Math.max(hi, s), Math.max(top, p[2])];
      out.P.push(s, p[2], 0);
    }
    for (let i = 1; i + 1 < ring.length; i++) out.T.push(at, at + i * 3, at + i * 3 + 3);
  }
  return [lo, hi, top];
}

type Limit = readonly [axis: 0 | 1 | 2, at: number, way: 1 | -1];
/** 볼록한 고리를 한계들로 자른다. 한계에 닿기만 한 것은 버린다 */
function trimmed(ring: P3[], limits: readonly Limit[]): P3[] {
  if (limits.some(([k, v, way]) => ring.every((p) => (p[k] - v) * way <= 0))) return [];
  for (const [k, v, way] of limits) {
    if (ring.every((p) => (p[k] - v) * way >= 0)) continue;
    const next: P3[] = [];
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length]!;
      const [d, e] = [(p[k] - v) * way, (q[k] - v) * way];
      if (d >= 0) next.push(p);
      if (d >= 0 !== e >= 0) next.push(p.map((c, j) => (j === k ? v : c + ((q[j]! - c) * d) / (d - e))) as P3);
    });
    ring = next;
  }
  return ring;
}

/** 비춘 그림자의 윗선. 폭이 CLOSE가 안 되게 꺼진 데는 메운다: 그 자리를 덮는 폭 CLOSE의 창마다 가장 높은 데 가운데 가장 낮은 것 */
class Crest {
  readonly cuts: number[];
  private readonly cols: { from: number; to: number; y: P2 }[] = [];
  constructor(segs: Segs, private readonly span: P2, high: number) {
    const [start, end] = span;
    const xs = [...new Set([start, end, ...segs.filter((_, i) => i % 2 === 0)])].filter((x) => x >= start && x <= end).sort((a, b) => a - b).filter((x, i, l) => !i || x - l[i - 1]! > 2e-5);
    xs[xs.length - 1] = end;
    const lines: [number, number, number, number][] = [];
    for (let i = 0; i + 3 < segs.length; i += 4) if (segs[i] !== segs[i + 2]) lines.push(segs[i]! < segs[i + 2]! ? [segs[i]!, segs[i + 1]!, segs[i + 2]!, segs[i + 3]!] : [segs[i + 2]!, segs[i + 3]!, segs[i]!, segs[i + 1]!]);
    lines.sort((a, b) => a[0] - b[0]);
    let live: typeof lines = [];
    let next = 0;
    for (let k = 1; k < xs.length; k++) {
      const [from, to] = [xs[k - 1]!, xs[k]!];
      const mid = (from + to) / 2;
      while (next < lines.length && lines[next]![0] < mid) live.push(lines[next++]!);
      live = live.filter((l) => l[2] > mid);
      const on = ([x0, y0, x1, y1]: (typeof lines)[number], x: number): number => y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
      const best = live.reduce<(typeof lines)[number] | null>((m, l) => (!m || on(l, mid) > on(m, mid) ? l : m), null);
      this.cols.push({ from, to, y: best ? [on(best, from), on(best, to)] : [0, 0] });
    }
    // 기운 윗선이 있어야 하는 높이를 지나는 데
    this.cuts = [...xs, ...this.cols.flatMap(({ from, to, y: [p, q] }) => (p < high - LEVEL !== q < high - LEVEL ? [from + ((to - from) * (high - LEVEL - p)) / (q - p)] : []))].sort((a, b) => a - b);
  }
  private over(from: number, to: number): number {
    let top = 0;
    for (let k = this.seat(from); k < this.cols.length && this.cols[k]!.from < to - 1e-6; k++) {
      const { from: a, to: b, y } = this.cols[k]!;
      if (b <= from + 1e-6) continue;
      const on = (x: number): number => y[0] + ((y[1] - y[0]) * (x - a)) / (b - a);
      top = Math.max(top, on(Math.max(a, from)), on(Math.min(b, to)));
    }
    return top;
  }
  /** x가 든 칸의 차례 */
  private seat(x: number): number {
    let [lo, hi] = [0, this.cols.length - 1];
    while (lo < hi) ((m) => (this.cols[m]!.to > x ? (hi = m) : (lo = m + 1)))((lo + hi) >> 1);
    return lo;
  }
  at(s: number): number {
    const [from, to] = this.span;
    if (to - from <= CLOSE) return this.over(from, to);
    const [lo, hi] = [Math.max(from, s - CLOSE), Math.min(s, to - CLOSE)];
    const starts = [lo, hi];
    for (let k = this.seat(lo); k < this.cols.length && this.cols[k]!.from <= hi + CLOSE; k++) for (const x of [this.cols[k]!.from, this.cols[k]!.to - CLOSE]) if (x > lo && x < hi) starts.push(x);
    return least(starts.map((x) => this.over(x, x + CLOSE)));
  }
}

/** 도형에 들어가는 가장 큰 원의 지름(0.2 mm까지): 칸을 넷으로 나눠 가며 더 클 수 있는 칸만 본다 */
export function widest(loops: readonly (readonly number[])[]): number {
  const segs = loops.flatMap((l) => segsOf(l));
  const cover = new Cover(segs);
  const [x0, y0, x1, y1] = boxOf(loops[0]!);
  const far = (x: number, y: number): number => {
    let d = Infinity;
    for (let i = 0; i + 3 < segs.length; i += 4) {
      const [ax, ay, dx, dy] = [segs[i]!, segs[i + 1]!, segs[i + 2]! - segs[i]!, segs[i + 3]! - segs[i + 1]!];
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      d = Math.min(d, Math.hypot(x - ax - dx * t, y - ay - dy * t));
    }
    return cover.has(x, y) ? d : 0 - d;
  };
  const size = Math.min(x1 - x0, y1 - y0);
  let best = 0;
  let cells: [number, number, number, number][] = [];
  const add = (x: number, y: number, h: number): void => {
    const d = far(x, y);
    best = Math.max(best, d);
    if (d + h * Math.SQRT2 > best + 1e-4) cells.push([x, y, h, d]);
  };
  for (let x = x0; x < x1 - 1e-9; x += size) for (let y = y0; y < y1 - 1e-9; y += size) add(x + size / 2, y + size / 2, size / 2);
  while (cells.length) {
    const now = cells.filter(([, , h, d]) => d + h * Math.SQRT2 > best + 1e-4);
    cells = [];
    for (const [x, y, h] of now) for (const i of [-1, 1]) for (const j of [-1, 1]) add(x + (i * h) / 2, y + (j * h) / 2, h / 2);
  }
  return 2 * best;
}
/** 뚫린 데의 고리(속이 오른쪽)에 지름 by인 원이 들지 않는지 */
function slimmer(loop: readonly number[], by: number): boolean {
  const [x0, y0, x1, y1] = boxOf(loop);
  return Math.min(x1 - x0, y1 - y0) <= by || (0 - areaOf(segsOf(loop)) < 4 * by * (x1 - x0 + y1 - y0) && widest([Array.from({ length: loop.length }, (_, i) => loop[loop.length - 2 - (i - (i % 2)) + (i % 2)]!)]) <= by);
}
/** 윗면의 폭(넓이의 두 배 ÷ 둘레) */
export const breadth = (segs: Segs): number => (2 * Math.abs(areaOf(segs))) / (lengthOf(segs) || 1);
