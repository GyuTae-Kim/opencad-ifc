/**
 * 땅고르기의 토량(134차, 순수 — DOM 없음): 지금 땅과 계획 땅 사이에서 깎는 흙과 돋우는 흙과 걷어 내는 겉흙을 따로 내고, 깎기와 돋우기가 바뀌는 선과 높이 차가 가장 큰 데와 대지의 경계를 넘는 비탈을 낸다. 땅의 셈은 landgauge.ts, 비탈은 구덩이의 것(diggauge.ts), 넣은 값은 digbook.ts.
 *
 * - 계획 땅은 구역마다 높이 하나다(기운 계획 땅은 없다). 구역의 둘레를 적지 않은 것은 대지의 둘레에서 다른 구역을 뺀 나머지다. 구역끼리 겹치면 셈하지 않는다
 * - 구역의 바깥 가에서는 넣은 깎은 비탈로 오르거나 돋운 비탈로 내려가 지금 땅과 만난다. 이웃한 구역 사이의 높이 차는 곧게 선 것으로 본다: 비탈은 어느 구역의 속에도 들어가지 않고, 다른 구역을 건너서 이어지지도 않는다. 맞닿은 가의 끝에서는 귀를 돌아 나간다
 * - 깎는 흙과 돋우는 흙은 서로 지우지 않는다. 깎은 비탈과 돋운 비탈이 한 자리에서 겹치면(높이가 다른 두 구역의 귀) 두 쪽에 다 센다: 모자라게 말하지 않는다
 * - 겉흙은 손대는 데(구역과 비탈) 모두에서 넣은 두께로 걷고, 깎기와 돋우기는 걷은 뒤의 땅에서 센다. 걷은 겉흙은 돋우는 데 쓰지 않는 것으로 보고 따로 적는다
 * - 부피는 세모마다 식으로 낸다. 구역 밖의 비탈은 구덩이처럼 높이로 쌓는다. 돋우는 쪽은 땅을 뒤집어 파는 것처럼 셈한다
 * - 땅을 모르는 데는 세지 않고 그 넓이를 말한다. 그때는 남는 흙과 차의 수를 내지 않는다
 * - 구덩이와 겹친 데의 흙은 두 쪽에 다 들어 있다: 어느 것을 먼저 하는지를 넣으면 한 번만 세고(digorder.ts — 135차), 넣지 않았거나 그 차례로 셈하지 못하면 더하지 않고 겹친 넓이를 말한다
 * - 일의 양: 구역의 변의 수와 거기 걸친 땅의 세모의 수에 그 로그를 곱한 것 + 비탈을 재는 높이 몇
 */
import { type DigLack, type DigSet, gradeLacks } from './digbook';
import { beyond, type DigBed, Pit, roomFor } from './diggauge';
import type { DigClash, DigSite } from './digjobs';
import { type P2, type Side, sidesOf } from './digshape';
import { Land, type Spot } from './landgauge';
import type { Ground, LandBad } from './landjobs';
import { areaOf, Cover, loopsIn, outlineOf, segsOf, type Segs } from './planarea';
import type { Paced } from './plancut';
import { boxOf } from './shelf';

/** 이보다 작게 겹친 구역은 반올림이다(m²), 땅을 모르는 넓이로 세는 가장 작은 것(m²) */
const LAP = 1e-3;
/** 가의 바로 밖을 보는 거리(m) */
const BESIDE = 2e-3;
const HID = 1e-3;
export interface GradeZone {
  name: string;
  /** 계획 땅의 높이(장면)와 둘레 */
  z: number;
  rim: Segs;
  area: number;
  /** 구역 안에서 깎는 흙과 돋우는 흙(m³) */
  cut: number;
  fill: number;
}
export interface GradeFound {
  missing: DigLack[];
  /** 지금 땅을 얻지 못한 까닭 */
  lost?: LandBad;
  /** 겹친 두 구역과 그 넓이 */
  lap?: { names: [string, string]; area: number };
  /** 나머지로 적은 구역에 남는 데가 없다 */
  none?: string;
  broken: boolean;
  zones: GradeZone[];
  /** 대지의 둘레와, 그것이 모형에서 온 것인지 */
  plot: Segs;
  drawn: boolean;
  /** 깎는 흙(겉흙은 뺀 것 — 제자리의 부피)과 돋우는 흙(다진 뒤의 부피), 그 가운데 구역 밖의 비탈의 몫 */
  cut: number;
  fill: number;
  cutSide: number;
  fillSide: number;
  /** 손대는 넓이와 걷어 내는 겉흙 */
  worked: number;
  strip: number;
  /** 깎는 데와 돋우는 데(겉흙을 걷은 뒤), 손대는 데의 둘레, 깎기와 돋우기가 바뀌는 선 */
  cutIn: Segs;
  fillIn: Segs;
  edge: Segs;
  turn: Segs;
  /** 구역 안에서 가장 깊이 깎는 데와 가장 높이 돋우는 데: 자리와 높이 차(계획 땅과 지금 땅) */
  deepest?: { at: Spot; by: number };
  highest?: { at: Spot; by: number };
  /** 땅을 모르는 넓이와, 비탈이 땅을 아는 데의 끝에 닿은 길이 */
  blind: { area: number; long: number };
  /** 돋우는 데 드는 흙(제자리의 부피), 남는 흙(음수면 모자람), 차에 싣는 부피, 차의 수. 겉흙은 따로 */
  need?: number;
  spare?: number;
  haul?: number;
  trucks?: number;
  stripHaul?: number;
  stripTrucks?: number;
  /** 대지의 경계를 넘는지 */
  over?: DigClash;
  /** 구덩이와 겹친 넓이 */
  pit: number;
  /** 그 자리의 계획 땅의 높이. 손대지 않는 데면 NaN */
  at: (x: number, y: number) => number;
}
/** 파일의 좌표로 넣은 둘레를 장면의 토막들로(속이 왼쪽) */
const ringAt = (p: readonly (readonly [number, number])[], shift: readonly [number, number]): Segs => ((l) => segsOf(areaOf(segsOf(l)) < 0 ? l.reduceRight<number[]>((m, _, k) => (k % 2 ? m : (m.push(l[k]!, l[k + 1]!), m)), []) : l))(p.flatMap(([x, y]) => [x - shift[0], y - shift[1]]));
/** 대지의 둘레: 넣은 것, 없으면 모형의 대지의 바깥 가 */
export const plotIn = (site: DigSite, set: DigSet): Segs => (set.plot ? ringAt(set.plot, site.shift) : [...site.plot]);
const both = (has: (g: number) => boolean): boolean => has(0) && has(1);
const any = (has: (g: number) => boolean): boolean => has(0);

export function* gradeOf(site: DigSite, set: DigSet, earth: Ground | undefined, top: Segs, lost?: LandBad): Paced<GradeFound> {
  const { shift, zero } = site;
  const found: GradeFound = {
    missing: gradeLacks(set), broken: false, zones: [], plot: [], drawn: false, cut: 0, fill: 0, cutSide: 0, fillSide: 0, worked: 0, strip: 0, cutIn: [], fillIn: [], edge: [], turn: [], blind: { area: 0, long: 0 }, pit: 0, at: () => NaN, ...(lost ? { lost } : {}),
  };
  const broken = (): GradeFound => ((found.broken = true), found);
  const ringOf = (p: readonly (readonly [number, number])[]): Segs => ringAt(p, shift);
  found.drawn = !set.plot;
  found.plot = plotIn(site, set);
  const rows = set.zones ?? [];
  if (rows.some((r) => !r.ring) && !found.plot.length) found.missing.push('plot');
  if (found.missing.length || lost) return found;
  const { strip: bare = 0, shave = 0, bank = 0 } = set;
  // ───────── 구역 ─────────
  const given = rows.map((r) => ({ name: r.name, z: r.z + zero, rim: r.ring ? ringOf(r.ring) : ([] as Segs), rest: !r.ring }));
  const drawn = given.filter((g) => !g.rest);
  for (const [i, a] of drawn.entries()) for (const b of drawn.slice(0, i)) {
    const lap = yield* outlineOf([a.rim, b.rim], both);
    if (!lap) return broken();
    if (areaOf(lap) > LAP) return ((found.lap = { names: [b.name, a.name], area: areaOf(lap) }), found);
  }
  for (const g of given) if (g.rest) {
    const left = yield* outlineOf([found.plot, drawn.flatMap((d) => d.rim)], (has) => has(0) && !has(1));
    if (!left) return broken();
    if (areaOf(left) < LAP) return ((found.none = g.name), found);
    g.rim = left;
  }
  const all = yield* outlineOf([given.flatMap((g) => g.rim)], any);
  if (!all) return broken();
  // ───────── 땅 ─────────
  const land = earth?.land ?? level((set.ground ?? 0) + zero, given, found.plot, Math.max(shave, bank));
  const down = land.flipped();
  const loops = loopsIn(all);
  const hid = areaOf(all) - land.known(loops);
  if (hid > HID && hid > 1e-6 * areaOf(all)) found.blind.area = hid;
  for (const g of given) {
    yield;
    const own = loopsIn(g.rim);
    found.zones.push({ name: g.name, z: g.z, rim: g.rim, area: areaOf(g.rim), cut: land.volume(own, g.z + bare), fill: down.volume(own, 0 - g.z - bare) });
    const ends = land.ends(own);
    if (ends && ends.high[2] - g.z > (found.deepest?.by ?? 1e-6)) found.deepest = { at: ends.high, by: ends.high[2] - g.z };
    if (ends && g.z - ends.low[2] > (found.highest?.by ?? 1e-6)) found.highest = { at: ends.low, by: g.z - ends.low[2] };
    const near = land.near(boxOf(g.rim));
    const upper = yield* outlineOf([g.rim, near.over(g.z + bare)], both);
    const lower = yield* outlineOf([g.rim, down.near(boxOf(g.rim)).over(0 - g.z - bare)], both);
    if (!upper || !lower) return broken();
    for (const v of upper) found.cutIn.push(v);
    for (const v of lower) found.fillIn.push(v);
    // 바뀌는 선: 깎는 데의 가 가운데 구역의 가가 아닌 것
    for (const v of inner(upper, g.rim, (x, y) => Math.abs(land.at(x, y) - g.z - bare) < 2e-3)) found.turn.push(v);
  }
  // ───────── 구역 밖의 비탈 ─────────
  const sides = given.flatMap((g, i) => outward(loopsIn(g.rim), given.flatMap((o, j) => (j === i ? [] : o.rim))).map((side) => ({ side, z: g.z })));
  const beds = (sign: 1 | -1): DigBed[] => sides.map(({ side, z }): DigBed => ({ loops: [[...side.a, ...side.b]], side, floor: sign * z })).sort((a, b) => a.floor - b.floor);
  const slopes = (on: Land, slope: number): Pit => new Pit(beds(on === land ? 1 : -1), [{ top: on.high + 1e4, bottom: -1e9, slope }], 0, 0, on);
  const pits: { pit: Pit; sign: 1 | -1 }[] = [];
  const touched: Segs = [...all];
  for (const [on, slope, sign] of [[land, shave, 1], [down, bank, -1]] as const) {
    if (!slope) continue;
    const pit = slopes(on, slope);
    const drop = sign * bare;
    const day = yield* pit.daylight(drop, all);
    // 깎는 비탈은 겉흙을 걷기 전의 땅까지 손댄다
    const wide = sign > 0 && bare ? yield* pit.daylight(0, all) : day;
    if (!day || !wide) return broken();
    found.blind.long += pit.beyondLand(wide.edge, sign > 0 ? 0 : drop);
    if (day.cut) pit.keep(day.edge);
    const floor = pit.beds[0]!.floor;
    const volume = yield* pit.volume(floor, on.high - drop, drop, all);
    if (volume === null) return broken();
    for (const v of day.edge) (sign > 0 ? found.cutIn : found.fillIn).push(v);
    for (const v of wide.edge) touched.push(v);
    if (sign > 0) found.cutSide = volume;
    else found.fillSide = volume;
    pits.push({ pit, sign });
  }
  const edge = yield* outlineOf([touched], any);
  if (!edge) return broken();
  found.edge = edge;
  found.worked = land.known(loopsIn(edge));
  found.strip = found.worked * bare;
  found.cut = found.zones.reduce((s, z) => s + z.cut, 0) + found.cutSide;
  found.fill = found.zones.reduce((s, z) => s + z.fill, 0) + found.fillSide;
  const covers = found.zones.map((z) => ({ z: z.z, cover: new Cover(z.rim) }));
  const reach = new Cover(edge);
  found.at = (x, y) => {
    const own = covers.find((c) => c.cover.has(x, y));
    if (own) return own.z;
    const now = land.at(x, y);
    if (!reach.has(x, y) || Number.isNaN(now)) return NaN;
    for (const { pit, sign } of pits) {
      const z = pit.under(x, y) * sign;
      if (sign > 0 ? z < now : z > now) return z;
    }
    return now;
  };
  settle(found, set);
  if (found.plot.length) {
    const over = yield* beyond(edge, found.plot);
    const spot = yield* outlineOf([edge, found.plot], (has) => has(0) && !has(1));
    if (over === null || !spot) return broken();
    found.over = { kind: 'plot', name: '', over, room: over ? 0 : roomFor(edge, found.plot), area: areaOf(spot), spot };
  }
  if (top.length) ((got) => got && (found.pit = areaOf(got)))(yield* outlineOf([edge, top], both));
  return found;
}
/** 남는 흙과 차. 땅을 모르는 데가 있으면 내지 않는다 */
export function settle(found: GradeFound, set: DigSet): void {
  if (found.blind.area || found.blind.long) return;
  if (set.pack !== undefined) {
    found.need = found.fill / set.pack;
    found.spare = found.cut - found.need;
    if (set.swell !== undefined) {
      found.haul = Math.abs(found.spare) * set.swell;
      if (set.truck !== undefined) found.trucks = Math.ceil(found.haul / set.truck - 1e-6);
    }
  }
  if (set.swell !== undefined && found.strip > 0) {
    found.stripHaul = found.strip * set.swell;
    if (set.truck !== undefined) found.stripTrucks = Math.ceil(found.stripHaul / set.truck - 1e-6);
  }
}
/** 고리들의 바깥으로 나가는 쪽들: 다른 도형(others)에 맞닿은 가는 빼되, 그 끝의 귀를 도는 쪽은 남긴다 */
function outward(loops: readonly number[][], others: Segs): Side[] {
  const cover = new Cover(others);
  const out: Side[] = [];
  for (const s of sidesOf(loops as number[][])) {
    const { a, b, n, ma, mb } = s;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!(l > 0)) {
      out.push(s);
      continue;
    }
    const at = (t: number): P2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const shut = (t: number): boolean => ((p) => cover.has(p[0] + n[0] * BESIDE, p[1] + n[1] * BESIDE))(at(t));
    // 가의 바로 밖에서 다른 도형의 가를 지나는 데들
    const stops = [0, 1];
    for (let i = 0; i + 3 < others.length; i += 4) {
      const side = (x: number, y: number): number => (x - a[0]) * n[0] + (y - a[1]) * n[1] - BESIDE;
      const [p, q] = [side(others[i]!, others[i + 1]!), side(others[i + 2]!, others[i + 3]!)];
      if (p >= 0 === q >= 0) continue;
      const k = p / (p - q);
      const t = ((others[i]! + (others[i + 2]! - others[i]!) * k - a[0]) * (b[0] - a[0]) + (others[i + 1]! + (others[i + 3]! - others[i + 1]!) * k - a[1]) * (b[1] - a[1])) / (l * l);
      if (t * l > BESIDE && (1 - t) * l > BESIDE) stops.push(t);
    }
    stops.sort((p, q) => p - q);
    for (let i = 1; i < stops.length; i++) {
      const [s0, s1] = [stops[i - 1]!, stops[i]!];
      // 귀의 바로 밖이 다른 도형이면 그쪽으로는 돌지 않는다
      const round = (p: P2, m: P2): P2 => (cover.has(p[0] + m[0] * BESIDE, p[1] + m[1] * BESIDE) ? n : m);
      const [p, q] = [at(s0), at(s1)];
      const ends = { a: p, b: q, n, ma: s0 ? n : round(p, ma), mb: s1 < 1 ? n : round(q, mb) };
      if (!shut((s0 + s1) / 2)) out.push(ends);
      else {
        if (ends.ma !== n) out.push({ ...ends, b: p, mb: n });
        if (ends.mb !== n) out.push({ ...ends, a: q, ma: n });
      }
    }
  }
  return out;
}
/** 도형의 가 가운데 둘레 rim 위에 놓이지 않고 level인 데의 토막들(지형의 구멍의 가는 바뀌는 선이 아니다) */
function inner(segs: Segs, rim: Segs, level: (x: number, y: number) => boolean): Segs {
  const out: Segs = [];
  for (let i = 0; i + 3 < segs.length; i += 4) {
    const [x, y] = [(segs[i]! + segs[i + 2]!) / 2, (segs[i + 1]! + segs[i + 3]!) / 2];
    let on = false;
    for (let j = 0; j + 3 < rim.length && !on; j += 4) {
      const [px, py, dx, dy] = [rim[j]!, rim[j + 1]!, rim[j + 2]! - rim[j]!, rim[j + 3]! - rim[j + 1]!];
      const k = Math.min(1, Math.max(0, ((x - px) * dx + (y - py) * dy) / (dx * dx + dy * dy || 1)));
      on = Math.hypot(x - px - dx * k, y - py - dy * k) < 1e-3;
    }
    if (!on && level(x, y)) out.push(segs[i]!, segs[i + 1]!, segs[i + 2]!, segs[i + 3]!);
  }
  return out;
}
/** 높이 하나로 넣은 땅: 비탈이 닿을 수 있는 데보다 넓은 네모 */
function level(z: number, zones: readonly { z: number; rim: Segs }[], plot: Segs, slope: number): Land {
  const [x0, y0, x1, y1] = boxOf([...plot, ...zones.flatMap((g) => g.rim)]);
  const by = 10 + 2.5 * slope * zones.reduce((m, g) => Math.max(m, Math.abs(g.z - z) + 6), 0);
  const [a, b, c, d] = [x0 - by, y0 - by, x1 + by, y1 + by];
  return new Land([a, b, z, c, b, z, c, d, z, a, b, z, c, d, z, a, d, z]);
}

/** 단면의 줄에서 보는 점의 수와, 뛰는 데로 보는 높이(m) */
const DOTS = 400;
const JUMP = 0.02;
/** 선을 따라 본 줄: at이 NaN인 데에서 끊고, 곧게 선 데는 그 자리의 두 점으로 둔다 */
export function traced(at: (s: number) => number, long: number): [number, number][][] {
  const out: [number, number][][] = [];
  let [was, high] = [0, at(0)];
  if (!Number.isNaN(high)) out.push([[0, high]]);
  for (let i = 1; i <= DOTS; i++) {
    const s = (long * i) / DOTS;
    const z = at(s);
    const gone = Number.isNaN(z) !== Number.isNaN(high);
    if (gone || Math.abs(z - high) > JUMP) {
      let [lo, hi, zl, zh] = [was, s, high, z];
      for (let k = 0; k < 24; k++) ((m) => ((v) => ((gone ? Number.isNaN(v) === Number.isNaN(zl) : Math.abs(v - zl) <= Math.abs(v - zh)) ? ([lo, zl] = [m, v]) : ([hi, zh] = [m, v])))(at(m)))((lo + hi) / 2);
      if (gone) Number.isNaN(zl) ? out.push([[hi, zh]]) : out.at(-1)!.push([lo, zl]);
      else if (Math.abs(zh - zl) > JUMP / 2) out.at(-1)!.push([lo, zl], [hi, zh]);
    }
    if (!Number.isNaN(z)) out.at(-1)!.push([s, z]);
    [was, high] = [s, z];
  }
  // 한 줄에 놓인 점은 뺀다
  return out.map((l) => l.filter((p, i) => {
    const [q, r] = [l[i - 1], l[i + 1]];
    return !q || !r || Math.abs((r[0] - q[0]) * (p[1] - q[1]) - (r[1] - q[1]) * (p[0] - q[0])) > 2e-3 * (Math.hypot(r[0] - q[0], r[1] - q[1]) || 1) || r[0] - p[0] < 1e-5 || p[0] - q[0] < 1e-5;
  })).filter((l) => l.length > 1);
}
/** 단면의 선을 넣지 않았고 구덩이도 없을 때: 가장 넓은 구역의 가운데를 지나는 두 선(그 구역의 가장 긴 변의 쪽과 직각) */
export function acrossZones(g: GradeFound): [[number, number], [number, number]][] {
  const zone = g.zones.reduce((m, z) => (z.area > m.area ? z : m));
  const [x0, y0, x1, y1] = boxOf(zone.rim);
  const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
  let [ux, uy, most] = [1, 0, 0];
  for (let i = 0; i + 3 < zone.rim.length; i += 4) ((dx, dy) => ((l) => l > most * 1.001 && ([ux, uy, most] = [dx / l, dy / l, l]))(Math.hypot(dx, dy)))(zone.rim[i + 2]! - zone.rim[i]!, zone.rim[i + 3]! - zone.rim[i + 1]!);
  return ([[ux, uy], [0 - uy, ux]] as const).map(([x, y]) => {
    let [lo, hi] = [Infinity, -Infinity];
    for (let i = 0; i < g.edge.length; i += 2) ((s) => ([lo, hi] = [Math.min(lo, s), Math.max(hi, s)]))((g.edge[i]! - cx) * x + (g.edge[i + 1]! - cy) * y);
    return [[cx + x * (lo - 1), cy + y * (lo - 1)], [cx + x * (hi + 1), cy + y * (hi + 1)]];
  });
}
