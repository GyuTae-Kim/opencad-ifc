/**
 * 터파기와 되메우기의 토량(133차): 땅에 묻히는 것을 모으고, 거기에 드는 구덩이와 켜마다의 흙, 되메울 부피, 내갈 흙과 차의 수, 대지의 경계와 이웃한 건물에 걸리는 데를 낸다(순수 — DOM 없음). 구덩이의 도형은 diggauge.ts, 넣은 값은 digbook.ts, 표와 그림은 digsheet.ts.
 *
 * - 묻히는 것: 땅의 높이보다 밑에 있는 벽 · 바닥판 · 기초 · 기둥 · 보 · 계단 · 덮개 · 갈래를 모르는 덩이다. 말뚝의 끝까지는 파지 않고, 관과 케이블의 도랑은 세지 않는다: 그 수를 말한다. 없는 것으로 볼 것과 건드리지 않을 것은 사람이 말로 고른다
 * - 구덩이는 땅에 바로 닿는 밑면에서 선다. 밑에 다른 것이 받치고 있는 데(기초 위의 벽)에서는 다시 파지 않는다. 기운 밑면은 높이 0.1 m마다 끊어 그 띠의 낮은 쪽까지 파는 것으로 본다: 덜 파는 것으로 말하지 않는다
 * - 되메울 부피 = 구덩이 − 묻힌 것 − 그 속의 빈 데 − 버림과 잡석. 속의 빈 데는 높이마다 벽과 문과 창이 두른 데 가운데 밑에 바닥이 그려진 데, 그리고 방(IfcSpace)이다. 벽만 두르고 바닥이 없는 데(줄기초 집의 안쪽)는 흙을 되메우는 것으로 본다. 지하층 지붕판 위의 흙은 되메우는 것이다
 * - 되메우는 높이는 지금 땅의 높이까지다. 다 지은 뒤의 땅을 돋우거나 깎는 것은 세지 않는다
 * - 되메우는 데 드는 흙 = 되메울 부피 ÷ 다짐. 내갈 흙 = 파낸 흙 − 그것이고, 차에 싣는 양은 거기에만 부풀음을 곱한다. 모자라면 들여올 흙이다. 파낸 흙을 모두 되메우는 데 쓸 수 있는 것으로 본다
 * - 지금 땅은 높이 하나이거나, 점을 이은 면이나 모형의 지형이다(134차 — landjobs.ts). 기운 땅에서는 땅 밑에 있는 몫만 센다: 밑면은 땅이 파는 바닥보다 높은 데만, 묻히는 것과 되메우는 것은 그 자리의 땅까지다. 켜의 두께는 어디서나 그 자리의 땅에서부터 잰다
 * - 땅을 모르는 데(점들 밖, 지형의 구멍)까지 파야 하면 셈하지 않고 그렇다고 말한다. 거기에만 선 것은 세지 않고 그 수를 말한다. 밑이 땅보다 높이 뜬 데는 파지 않고 그 넓이를 말한다
 * - 땅고르기는 따로 낸다(gradejobs.ts). 둘 다 지금 땅에서 센 것이라 겹친 데의 흙은 두 쪽에 다 들어 있다: 더하지 않고 겹친 넓이를 말한다
 * - 걸리는 데: 땅에서의 구덩이의 윗가가 대지(IfcSite)의 둘레를 얼마나 넘는지, 건드리지 않을 것의 자리에 얼마나 들어가는지다. 땅속에만 있는 것은 그 꼭대기의 높이에서 본다
 * - 비탈이 무너지지 않는지, 흙막이가 드는지, 물이 나는지는 말하지 않는다
 * - 결정(2027-01-02): 기운 밑면의 띠 0.1 m, 벽 사이를 이어진 것으로 보는 틈 6 cm, 두른 데의 9할에 바닥이 있으면 빈 데로 보는 것은 스스로 정했다
 * - 일의 양: 높이의 경계마다 거기 걸친 것들의 단면, 경계 사이마다 몇 높이에서 밑면의 변의 수
 */
import type { ExpressId, FireFacts } from '../contracts';
import { patchesOf, regionSegs } from './areagauge';
import { bodyAt, shadowOf } from './areajobs';
import { namedIn } from './checkbook';
import type { Counted, CutHost } from './cutjobs';
import { type DigLack, type DigSet, grading, lacksIn } from './digbook';
import { beyond, type DigBed, type DigLayer, hangOn, intrusion, OFF, Pit, roomFor, stacked, type Stratum, widened } from './diggauge';
import { hullOf } from './ductgauge';
import { pacer } from './dxf';
import { type DigOrder, ordered } from './digorder';
import { acrossZones, type GradeFound, gradeOf, plotIn, traced } from './gradejobs';
import type { Land } from './landgauge';
import { type Ground, groundIn, type LandBad, terrainIn } from './landjobs';
import { unfinished } from './mend';
import { areaOf, Cover, lengthOf, loopsIn, outlineOf, segsOf, type Segs, shadowIn } from './planarea';
import { type CutElement, drawnId, type Paced } from './plancut';
import type { RoomIn } from './roomgauge';
import { boxOf } from './shelf';
import type { Surround, Thing } from './surround';

export interface DigSite {
  around: Surround;
  rooms: readonly RoomIn[];
  /** 벽의 개구부(문과 창이 끼워진 것까지): 벽의 두께만큼의 둘레와 높이의 범위 */
  holes: { ring: Segs; low: number; high: number }[];
  /** 대지(IfcSite)를 위에서 본 둘레. 형상이 없으면 빈 것 */
  plot: Segs;
  /** 대지와 지형의 형상의 높이(장면) */
  land: { low: number; high: number } | null;
  /** 층의 높이의 기준에서 장면으로 */
  zero: number;
  /** 장면 좌표에 더하면 파일의 좌표(m)가 되는 것 */
  shift: readonly [number, number];
  mute: readonly string[];
  rough: ReadonlySet<ExpressId>;
}
/** 켜 하나에서 파내는 흙(장면의 높이, m³) */
interface DigSoil extends DigLayer {
  name: string;
  volume: number;
  /** 기운 땅에서: 그 자리의 땅에서부터의 깊이. 그때 위와 밑의 높이는 쓰지 않는다 */
  from?: number;
  to?: number;
}
/** 파는 바닥의 높이마다. 기운 밑면(경사로)은 띠를 묶어 하나로: top은 가장 높은 띠의 바닥, bands는 띠마다의 바닥 */
export interface DigFloor {
  z: number;
  top?: number;
  bands?: { z: number; segs: Segs }[];
  /** 그 높이에서 평평하게 파는 데의 넓이 */
  area: number;
  /** 그 높이의 밑면들이 드는 바닥(작업 폭까지)의 둘레 */
  rim: Segs;
  /** 그 높이에 놓이는 것들 */
  ids: ExpressId[];
  /** 기운 땅에서: 그 바닥이 땅에서 얼마나 깊은지의 가장 얕은 데와 깊은 데 */
  deep?: [number, number];
}
/** 경계나 이웃한 것 하나와: over는 넘거나 들어간 거리(m, 모자라지 않게 1 cm까지), room은 걸리지 않을 때 남는 거리 */
export interface DigClash {
  kind: 'plot' | 'near';
  id?: ExpressId;
  name: string;
  over: number;
  room: number;
  /** 걸린 넓이와 그 데 */
  area: number;
  spot: Segs;
}
/** 세로로 자른 것 하나 */
export interface DigCut {
  /** 자른 선의 두 끝(장면) */
  a: readonly [number, number];
  b: readonly [number, number];
  /** 구덩이의 줄: a에서의 거리와 높이. 파지 않는 데는 땅의 높이다 */
  line: [number, number][];
  /** 묻히는 것들의 겉의 선(거리 · 높이가 두 번씩) */
  solids: Segs;
  /** 기운 땅의 줄. 모르는 데에서 끊긴다 */
  land?: [number, number][][];
  /** 계획 땅의 줄. 손대지 않는 데에서 끊긴다 */
  plan?: [number, number][][];
}
export interface DigsFound {
  site: DigSite;
  set: DigSet;
  missing: DigLack[];
  /** 켜가 구덩이의 바닥까지 닿지 않는다: 모자란 깊이(m) */
  short?: number;
  /** 구덩이를 짓는 데 쓴 도형. 셈했을 때만 */
  pit: Pit | null;
  /** 장면의 높이: 땅(기운 땅이면 윗가에서 가장 높은 데), 가장 깊은 바닥 */
  ground: number;
  deepest: number;
  /** 기운 땅. 높이 하나로 넣었으면 없다 */
  earth?: Ground;
  /** 지금 땅을 얻지 못한 까닭 */
  lost?: LandBad;
  /** 기운 땅에서 가장 깊은 데의 땅에서의 깊이 */
  deep?: number;
  /** 땅을 모르는 데까지 파야 해 셈하지 않았다: 밑면 가운데 땅을 모르는 넓이와, 윗가가 그 끝에 닿은 길이 */
  blind?: { area: number; long: number };
  /** 땅을 모르는 데에만 선 것의 수, 밑이 땅보다 높이 뜬 데의 넓이와 가장 많이 뜬 높이 */
  outside: number;
  float: { area: number; most: number; segs: Segs };
  /** 대지의 둘레: 넣은 것, 없으면 모형의 대지의 바깥 가 */
  plot: Segs;
  /** 땅고르기. 계획 땅을 넣지 않았으면 없다 */
  grade?: GradeFound;
  /** 땅고르기와 구덩이의 차례를 정했을 때(135차). 고른 뒤의 땅에서 팠으면 ground와 켜는 그 땅의 것이다 */
  order?: DigOrder;
  soils: DigSoil[];
  floors: DigFloor[];
  /** 윗가의 둘레와, 켜의 경계에서의 둘레 */
  top: Segs;
  rings: { z: number; segs: Segs; /** 기운 땅에서: 땅에서 이만큼 내린 면 위의 둘레 */ drop?: number }[];
  cuts: DigCut[];
  /** m³ */
  dig: number;
  fill: number;
  lean: number;
  gravel: number;
  /** 구덩이 속에 묻히는 것과 그 속의 빈 데를 함께, 그 가운데 빈 데 */
  buried: number;
  hollow: number;
  /** 되메우는 데 드는 흙(제자리의 부피), 내갈 흙(음수면 들여올 흙), 차에 싣는 부피, 차의 수 */
  need?: number;
  spare?: number;
  haul?: number;
  trucks?: number;
  clashes: DigClash[];
  /** 묻히는 것들과, 그것이 하나도 없을 때 모형에서 가장 낮은 밑의 높이(장면) */
  things: Thing[];
  lowest?: number;
  /** 없는 것으로 본 것 · 땅에 묻힌 말뚝 · 관의 수, 이름이 지형이라 묻히는 것으로 세지 않은 것 */
  skipped: number;
  earths: number;
  piles: number;
  runs: number;
  /** 벽이 두르지만 밑에 바닥이 없어 되메우는 것으로 본 넓이, 벽으로 둘러싸이지 않아 위에 흙을 되메우는 것으로 본 바닥판의 넓이(m²) */
  bare: number;
  open: number;
  /** 버림이나 잡석으로 보이는 이름이 모형에 있는 것의 수 */
  beds: number;
  rough: number;
  broken: boolean;
}

const HULL = /^Ifc(Wall|Slab|Roof|Footing|Column|Beam|Member|Plate|Stair|Ramp|CurtainWall|Covering|BuildingElementPart|BuildingElementProxy|BuiltElement|Chimney|Tank|DistributionChamberElement|DeepFoundation|CaissonFoundation)/;
const PILE = /^Ifc(Pile)/;
const LAND = /^Ifc(Site|Geographic|Earthworks)/;
const DECK = /^Ifc(Slab|Roof|Footing|Ramp|Stair|Pavement|Course|DistributionChamberElement|Tank)/;
const VESSEL = /^Ifc(Tank|DistributionChamberElement)/;
/** 덩이로 그린 땅: 이름으로만 안다. 「지반층 바닥판」이나 「대지 경계 옹벽」을 지형으로 보면 흙을 적게 말하므로, 지형이 분명한 이름만 */
const EARTH = /지형|원지반|현황\s*지반|토사|성토|terrain|topograph|toposurface|toposolid|gel[äa]nde(?!r)|erdreich|地形|現況地盤|原地面|^(대지|지반|땅|site)[\s:_\-\d]*$/i;
const BEDDING = /(버림|밑창|잡석|자갈|blinding|lean\s*concrete|lean\s*mix|hardcore|gravel|crushed|sauberkeit|schotter|kies|捨て?コン|捨コン|砕石|割栗|垫层|碎石)/i;
/** 기운 밑면을 끊는 띠, 같은 높이로 보는 차이, 벽 사이의 틈의 반, 면의 바로 밑을 보는 거리(m) */
const BAND = 0.1;
const LEVEL = 1e-3;
const SEAM = 0.03;
/** 개구부의 양옆에서 벽의 두께를 재는 거리(m) */
const ASIDE = 0.15;
/** 두른 데의 이만큼에 바닥이 있으면 빈 데다. 줄기초의 바깥 턱은 좁은 데의 반이 넘기도 한다 */
const LAID = 0.9;
const UNDER = 2e-3;
/** 바닥판 위의 흙을 기운 땅에서 찾는 높이의 수 */
const SLICES = 12;
/** 이보다 누운 밑면만 수평으로 본다, 이보다 선 면은 밑면이 아니다(법선의 z) */
const FLAT = 0.99999;
const STEEP = 1e-3;

/** 모은다. 그만두었거나 처음 연 파일의 해석이 멈췄으면 null */
export async function digSite(host: CutHost, stopped: () => boolean, counted: Counted): Promise<DigSite | null> {
  const around = await counted.around(stopped);
  const shells = around && (await counted.shelled(stopped));
  if (!shells || stopped()) return null;
  const { client, index, over } = host;
  const files = [client as Pick<CutHost['client'], 'query'>, ...(over?.names.length ? over.piercing(index.shift) : []).map((f) => f.client as unknown as Pick<CutHost['client'], 'query'>)];
  const lists = await Promise.all(files.map((c) => c.query<FireFacts>({ q: 'fire' }).catch(() => null)));
  if (stopped()) return null;
  const walls = new Map(around.things.filter((t) => t.role === 'wall').map((t) => [t.id, t]));
  const joinery = await counted.joinery(stopped);
  if (!joinery || stopped()) return null;
  const clip = function* (): Paced<DigSite['holes']> {
    const out: DigSite['holes'] = [];
    /** 점들이 두른 네모난 자리를 벽의 두께만큼만. 두께는 개구부의 양옆에 선 벽에서 잰다: 벽의 온 높이를 뚫었으면 그 자리에는 벽이 없다. along은 폭의 쪽(모르면 둘레의 변에서 고른다) */
    const put = function* (points: ArrayLike<number>, own: readonly Thing[], along?: readonly number[]): Paced<void> {
      if (!own.length || points.length < 9) return;
      const hull = hullOf(Array.from({ length: points.length / 3 }, (_, i): [number, number] => [points[i * 3]!, points[i * 3 + 1]!]), 1e-4);
      if (hull.length < 3) return;
      let [low, high] = [Infinity, -Infinity];
      for (let i = 2; i < points.length; i += 3) [low, high] = [Math.min(low, points[i]!), Math.max(high, points[i]!)];
      const ways = along ? [along] : hull.map((p, i) => ((q) => [q[0] - p[0], q[1] - p[1]])(hull[(i + 1) % hull.length]!));
      let best: { ring: [number, number][]; deep: number } | null = null;
      const seen: number[] = [];
      for (const w of ways) {
        const l = Math.hypot(w[0]!, w[1]!);
        const turn = ((Math.atan2(w[1]!, w[0]!) % Math.PI) + Math.PI) % Math.PI;
        if (!(l > 1e-3) || seen.some((s) => Math.abs(Math.sin(s - turn)) < 0.02)) continue;
        seen.push(turn);
        const u = [w[0]! / l, w[1]! / l] as const;
        const go = ([x, y]: readonly [number, number]): [number, number] => [x * u[0] + y * u[1], y * u[0] - x * u[1]];
        const ends = (l: readonly number[]): [number, number] => [l.reduce((m, v) => Math.min(m, v), Infinity), l.reduce((m, v) => Math.max(m, v), -Infinity)];
        const [s, t] = [ends(hull.map((p) => go(p)[0])), ends(hull.map((p) => go(p)[1]))];
        const from = ([a, b]: readonly [number, number]): [number, number] => [a * u[0] - b * u[1], a * u[1] + b * u[0]];
        const quad = (a: number, b: number, c: number, d: number): [number, number][] => [from([a, c]), from([b, c]), from([b, d]), from([a, d])];
        const sides = [quad(s[0] - ASIDE, s[0], t[0], t[1]), quad(s[1], s[1] + ASIDE, t[0], t[1])].flatMap((q) => segsOf(q.flat()));
        let band: [number, number] = [Infinity, -Infinity];
        for (const wall of own) {
          const piece = yield* outlineOf([sides, shadowOf(wall.el)], (has) => has(0) && has(1));
          if (!piece?.length || areaOf(piece) < 1e-5) continue;
          const [c, d] = ends(loopsIn(piece).flatMap((l) => l.flatMap((_, i) => (i % 2 ? [] : [go([l[i]!, l[i + 1]!])[1]]))));
          // 개구부의 깊이를 다 지나는 것은 직각으로 선 이웃 벽이거나, 벽과 깊이가 같은 것이다
          if (d - c < (t[1] - t[0]) * 0.98) band = [Math.min(band[0], c), Math.max(band[1], d)];
        }
        if (band[1] < band[0]) band = t;
        if (!best || band[1] - band[0] < best.deep) best = { ring: quad(s[0], s[1], ...band), deep: band[1] - band[0] };
      }
      if (best) out.push({ ring: segsOf(best.ring.flat()), low, high });
    };
    // 문과 창이 끼워진 것: 창호표가 잰 개구부와, 거기 걸친 벽들
    for (const { one } of joinery.survey.of.values()) {
      const points = one.by === 'opening' ? one.said.opening : undefined;
      if (!points) continue;
      yield;
      const box = points.reduce<number[]>((b, v, i) => ((b[i % 3] = Math.min(b[i % 3]!, v)), (b[3 + (i % 3)] = Math.max(b[3 + (i % 3)]!, v)), b), [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
      yield* put(points, around.at(box as [number, number, number, number, number, number]).filter((t) => t.role === 'wall'), one.frame[0]);
    }
    for (const [f, l] of lists.entries()) for (const h of l?.holes ?? []) {
      const own = h.host ? [...around.partsOf(drawnId(f, h.host))].flatMap((id) => walls.get(id) ?? []) : [];
      yield;
      yield* put(h.points, own);
    }
    return out;
  };
  const holes = await pacer(() => !stopped())(clip());
  if (!holes) return null;
  const soil = around.things.filter((t) => LAND.test(t.cls));
  const plot = await pacer(() => !stopped())(outlineOf([soil.filter((t) => t.cls === 'IfcSite').flatMap((t) => shadowOf(t.el))], (has) => has(0)));
  return {
    around, rooms: shells.found.rooms, holes, plot: plot ?? [], zero: 0 - (index.shift[2] ?? 0), shift: [index.shift[0] ?? 0, index.shift[1] ?? 0], mute: [...new Set([...around.mute, ...shells.found.mute])],
    land: soil.length ? { low: soil.reduce((m, t) => Math.min(m, t.box[2]!), Infinity), high: soil.reduce((m, t) => Math.max(m, t.box[5]!), -Infinity) } : null,
    rough: new Set([...unfinished(host.builder), ...(over?.rough ?? [])]),
  };
}
/** 넣은 값으로 셈한다. 그만두었으면 null */
export async function digsOf(site: DigSite, set: DigSet, stopped: () => boolean): Promise<DigsFound | null> {
  return pacer(() => !stopped())(both(site, set));
}
/** 구덩이와, 계획 땅을 넣었으면 땅고르기 */
function* both(site: DigSite, set: DigSet): Paced<DigsFound> {
  const earth = groundIn(site.around, set, (t) => wordsOf(site, t), site.shift, site.zero);
  const bad = typeof earth === 'string' ? earth : undefined;
  let found = yield* solved(site, set, bad ? null : (earth as Ground | null), bad);
  // 뜬 데가 겹친 것(줄기초의 귀)은 한 번만
  const { segs } = found.float;
  if (segs.length) found.float.area = areaOf((yield* outlineOf([segs], (has) => has(0))) ?? segs);
  if (!grading(set)) return found;
  const grade = (found.grade = yield* gradeOf(site, set, found.earth, found.top, bad));
  if (set.first) {
    const again = yield* ordered(found, grade, set, found.earth?.land, (set.ground ?? 0) + site.zero, site.zero, FILLED, (own, brim) => solved(site, own, null, undefined, brim));
    if (again !== found) found = Object.assign(again, { grade });
  }
  if (!grade.edge.length) return found;
  // 단면에 계획 땅의 줄을 더한다. 구덩이가 없으면 단면을 새로 낸다
  const told = toldIn(site, set);
  if (!found.cuts.length) for (const [a, b] of told.length ? told : acrossZones(grade)) {
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    found.cuts.push({ a, b, line: [], solids: [], land: found.earth ? found.earth.land.profile(a, b) : [[[0, found.ground], [long, found.ground]]] });
  }
  for (const c of found.cuts) {
    yield;
    const long = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]);
    c.plan = traced((s) => grade.at(c.a[0] + ((c.b[0] - c.a[0]) * s) / long, c.a[1] + ((c.b[1] - c.a[1]) * s) / long), long);
  }
  return found;
}
/** 단면을 자를 선으로 넣은 것(장면) */
const toldIn = ({ shift }: DigSite, set: DigSet): [[number, number], [number, number]][] => (set.cuts ?? []).map((l) => l.map(([x, y]): [number, number] => [x - shift[0], y - shift[1]]) as [[number, number], [number, number]]);
const wordsOf = ({ around }: DigSite, t: Thing): string => [around.whom(t.id).name, ...(t.of === t.id ? [] : [around.whom(t.of).name]), t.cls, around.floorOf(t.id)?.name ?? '', around.floorOf(t.id)?.house ?? ''].join(' ');

/** 위에서 본 상자의 둘레 */
const boxRing = ({ box: b }: Thing): number[] => [b[0]!, b[1]!, b[3]!, b[1]!, b[3]!, b[4]!, b[0]!, b[4]!];
/** 삼각형들(점 xyz 셋씩)에서 높이 lo와 hi의 사이만 */
function clippedTo(P: ArrayLike<number>, lo: number, hi: number): number[] {
  const out: number[] = [];
  for (let o = 0; o + 8 < P.length; o += 9) {
    let poly = [0, 3, 6].map((e): [number, number, number] => [P[o + e]!, P[o + e + 1]!, P[o + e + 2]!]);
    for (const [at, way] of [[lo, 1], [hi, -1]] as const) {
      if (!Number.isFinite(at)) continue;
      poly = poly.flatMap((p, i) => {
        const q = poly[(i + 1) % poly.length]!;
        const [s, r] = [(p[2] - at) * way, (q[2] - at) * way];
        return [...(s >= 0 ? [p] : []), ...((s > 0 && r < 0) || (s < 0 && r > 0) ? [p.map((x, d) => x + ((q[d]! - x) * s) / (s - r)) as [number, number, number]] : [])];
      });
    }
    for (let i = 1; i + 1 < poly.length; i++) out.push(...poly[0]!, ...poly[i]!, ...poly[i + 1]!);
  }
  return out;
}
/** 밑면 하나: 위에서 본 삼각형들을 둘레로 */
interface Draft {
  z: number;
  /** 삼각형의 점 xyz(z는 쓰지 않는다) */
  P: number[];
  /** 삼각형마다 무엇의 것인지와, 기운 밑면을 끊은 것인지 */
  own: { id: ExpressId; tilt: boolean }[];
}

/** 먼저 고르고 팔 때 지금 땅 위에 더해진 켜의 이름 */
export const FILLED = '돋운 흙';
/** brim은 되메우는 높이(장면 — 평평한 땅에서만). 없으면 땅까지다 */
function* solved(site: DigSite, set: DigSet, earth: Ground | null, lost?: LandBad, brim?: number): Paced<DigsFound> {
  const { around, zero } = site;
  const land = earth?.land;
  let ground = land ? land.high : (set.ground ?? 0) + zero;
  const found: DigsFound = {
    site, set, missing: lacksIn(set), pit: null, ground, deepest: ground, soils: [], floors: [], top: [], rings: [], cuts: [], dig: 0, fill: 0, lean: 0, gravel: 0, buried: 0, hollow: 0, clashes: [], things: [], skipped: 0, earths: 0, piles: 0, runs: 0, bare: 0, open: 0, beds: 0, rough: 0, broken: false, plot: plotIn(site, set), outside: 0, float: { area: 0, most: 0, segs: [] }, ...(earth ? { earth } : {}), ...(lost ? { lost } : {}),
  };
  if (lost || (set.ground === undefined && !land)) return found;
  const wordsOn = (t: Thing): string => wordsOf(site, t);
  /** 그 자리에서 가장 높은 땅. 땅을 모르면 -Infinity */
  const tops = new Map<Thing, number>();
  const topOn = (t: Thing): number => {
    if (!land) return ground;
    let z = tops.get(t);
    if (z === undefined) tops.set(t, (z = land.ends([boxRing(t)])?.high[2] ?? -Infinity));
    return z;
  };
  const terrain = new Set(terrainIn(around, set, wordsOn));
  // 기운 땅의 기초는 버림과 잡석의 밑이 땅에 묻히면 그만큼 판다
  const laid = (t: Thing): number => (land && /^IfcFooting/.test(t.cls) ? (set.lean ?? 0) + (set.gravel ?? 0) : 0);
  const sunk = around.things.filter((t) => t.box[2]! - laid(t) < ground - LEVEL && !LAND.test(t.cls) && !terrain.has(t) && (!land || t.box[2]! - laid(t) < topOn(t) - LEVEL || topOn(t) === -Infinity));
  const kept = sunk.length || set.keep ? around.things.filter((t) => !LAND.test(t.cls) && !!set.keep && namedIn(set.keep, wordsOn(t))) : [];
  const keeps = new Set(kept);
  for (const t of sunk) {
    if (keeps.has(t)) continue;
    if (set.skip && namedIn(set.skip, wordsOn(t))) found.skipped++;
    else if (PILE.test(t.cls)) found.piles++;
    else if (t.role === 'run') found.runs++;
    else if (/^Ifc(Slab|BuildingElementProxy|BuiltElement)/.test(t.cls) && EARTH.test(around.whom(t.id).name)) found.earths++;
    else if (HULL.test(t.cls)) topOn(t) === -Infinity ? found.outside++ : found.things.push(t);
  }
  found.beds = found.things.filter((t) => BEDDING.test(around.whom(t.id).name)).length;
  found.rough = found.things.filter((t) => site.rough.has(t.id)).length;
  const { things } = found;
  if (!things.length) {
    const low = around.things.reduce((m, t) => (HULL.test(t.cls) && !keeps.has(t) && !terrain.has(t) ? Math.min(m, t.box[2]!) : m), Infinity);
    if (low < Infinity) found.lowest = low;
  }
  // 온통 땅 위에 뜬 기초: 파지는 않지만 그 밑을 돋우어야 한다
  if (land) for (const t of around.things) if (/^IfcFooting/.test(t.cls) && !keeps.has(t) && !(set.skip && namedIn(set.skip, wordsOn(t))) && topOn(t) > -Infinity && t.box[2]! - laid(t) >= topOn(t) - LEVEL) {
    const own = yield* outlineOf([shadowOf(t.el)], (has) => has(0));
    if (!own) continue;
    for (const v of own) found.float.segs.push(v);
    found.float.most = Math.max(found.float.most, t.box[2]! - (land.ends(loopsIn(own))?.low[2] ?? t.box[2]!));
  }
  // 집의 둘레에서 가장 높은 땅까지만 본다
  if (land && things.length) ground = things.reduce((m, t) => Math.max(m, topOn(t), laid(t) ? t.box[2]! + 2 * LEVEL : m), -Infinity);
  if (found.missing.length || !things.length) return found;
  const [lean, gravel, ext] = [set.lean!, set.gravel!, set.ext ?? 0];
  const thick = lean + gravel;
  // 버림과 잡석이 작업 폭보다 넓게 나오면 거기까지 판다
  const work = Math.max(set.work!, thick ? ext : 0);
  const broken = (): DigsFound => ((found.broken = true), found);
  /** 높이 z보다 높은 땅의 밑에 든 넓이 */
  const sunkIn = (segs: Segs, z: number): number => (land && segs.length && !(z < land.low) ? land.areaOver(loopsIn(segs), z) : areaOf(segs));

  // ───────── 높이마다 무엇이 차 있는지 ─────────
  const sections = new Map<string, Segs>();
  const sectionOf = (t: { el: CutElement; box: ArrayLike<number> }, z: number, key: string, vessel = false): Segs => {
    if (!(t.box[2]! < z && t.box[5]! > z)) return [];
    const own = `${key} ${z}`;
    let got = sections.get(own);
    if (!got) {
      got = [];
      // 탱크와 맨홀의 속에는 흙을 메우지 않는다
      for (const r of bodyAt(t.el, z).regions) regionSegs(vessel ? r.slice(0, 1) : r, got);
      sections.set(own, got);
    }
    return got;
  };
  /** 위를 메우지 않을 바닥(경사로 · 선큰): 높이 z보다 밑에 있는 윗면의 그림자 위는 빈 데다 */
  const clears = set.clear ? things.filter((t) => DECK.test(t.cls) && namedIn(set.clear, wordsOn(t))) : [];
  const below = (t: Thing, z: number): Segs => {
    if (t.box[2]! >= z) return [];
    if (t.box[5]! <= z) return shade(t);
    const P = clippedTo(around.soup(t), -Infinity, z);
    return shadowIn(P, Array.from({ length: P.length / 3 }, (_, i) => i * 3));
  };
  const panes = around.things.filter((t) => (t.role === 'door' || t.role === 'window') && t.box[2]! < ground).map((t) => ({ t, ring: segsOf(hullOf(((P) => Array.from({ length: P.length / 3 }, (_, i): [number, number] => [P[i * 3]!, P[i * 3 + 1]!]))(around.soup(t)), 1e-4).flat()) }));
  const decks = things.filter((t) => DECK.test(t.cls) || t.role === 'floor');
  const shades = new Map<Thing, Segs>();
  const shade = (t: Thing): Segs => shades.get(t) ?? shades.set(t, shadowOf(t.el)).get(t)!;
  const spaces = site.rooms.flatMap(({ id, fact, shape }) => (shape?.bbox && !fact.outside && shape.bbox[2]! < ground ? [{ el: shape, box: shape.bbox, key: `r${id}` }] : []));
  /** 벽만 두르고 바닥이 없는 데: 높이마다 더한 것 가운데 가장 넓은 것 */
  let bare = 0;
  interface Full {
    /** 단단한 것과 그 속의 빈 데, 단단한 것만 */
    all: Segs;
    solid: Segs;
  }
  /** 높이 z에서 차 있는 데. count면 바닥이 없는 두른 데의 넓이를 센다 */
  const fullAt = function* (z: number, count = false): Paced<Full | null> {
    const solid: Segs = [];
    things.forEach((t) => sectionOf(t, z, String(t.id), VESSEL.test(t.cls)).forEach((v) => solid.push(v)));
    const filled: Segs = [...solid];
    for (const { t, ring } of panes) if (t.box[2]! < z && t.box[5]! > z) for (const v of ring) filled.push(v);
    for (const h of site.holes) if (h.low < z && h.high > z) for (const v of h.ring) filled.push(v);
    yield;
    const walled = filled.length ? yield* outlineOf([filled], (has) => has(0)) : [];
    if (!walled) return null;
    // 틈을 메우고 남는 구멍이 두른 데다
    const sealed = walled.length ? yield* outlineOf([widened(loopsIn(walled), SEAM)], (has) => has(0)) : [];
    if (!sealed) return null;
    const rooms: Segs = [];
    for (const s of spaces) for (const v of sectionOf(s, z, s.key)) rooms.push(v);
    const inner: Segs = [];
    let empty = 0;
    const loops = loopsIn(sealed);
    const back = (l: readonly number[]): number[] => l.reduceRight<number[]>((m, _, k) => (k % 2 ? m : (m.push(l[k]!, l[k + 1]!), m)), []);
    for (const hole of loops) {
      if (areaOf(segsOf(hole)) >= -1e-3) continue;
      const turned = back(hole);
      const room = new Cover(segsOf(turned));
      // 그 속에 선 것(안마당을 두른 벽)은 저대로 본다
      const rings = [turned, ...loops.filter((l) => l !== hole && areaOf(segsOf(l)) > 0 && room.has(l[0]!, l[1]!)).map(back)];
      const own = rings.flatMap((l) => segsOf(l));
      const a = 0 - areaOf(own);
      const floor = decks.filter((t) => t.box[5]! <= z + LEVEL).flatMap(shade);
      const laid = floor.length ? yield* outlineOf([own, floor], (has) => has(0) && has(1)) : [];
      if (!laid) return null;
      if (areaOf(laid) >= LAID * (0 - a)) widened(rings, SEAM + 1e-3, inner);
      else empty += land ? sunkIn(own, z) : lengthOf(own) * SEAM - a;
    }
    if (count) bare = Math.max(bare, empty);
    // 두른 데에 닿은 개구부와 문의 자리도 빈 데다. 홀로 선 벽의 것은 그대로 흙이다
    const more: Segs = [];
    for (const ring of [...panes.filter(({ t }) => t.box[2]! < z && t.box[5]! > z).map((p) => p.ring), ...site.holes.filter((h) => h.low < z && h.high > z).map((h) => h.ring)]) {
      if (!inner.length) break;
      const touch = yield* outlineOf([widened(loopsIn(ring), SEAM), inner], (has) => has(0) && has(1));
      if (touch && areaOf(touch) > 1e-6) for (const v of ring) more.push(v);
    }
    const whole = [...solid, ...inner, ...more, ...rooms, ...clears.flatMap((t) => below(t, z))];
    const out = whole.length ? yield* outlineOf([whole], (has) => has(0)) : [];
    const only = solid.length ? yield* outlineOf([solid], (has) => has(0)) : [];
    return out && only && { all: out, solid: only };
  };

  // ───────── 땅에 닿는 밑면 ─────────
  const drafts: Draft[] = [];
  /** 높이의 차례로 늘어놓고 앞의 것에서 1 mm 안이면 같은 높이로 */
  const flats: { z: number; P: number[]; id: ExpressId; tilt: boolean }[] = [];
  /** 수평인 면의 높이들과, 기운 면이 있는 것들: 그 사이에서는 단면이 그대로다 */
  const steps: number[] = [];
  const slanted = new Set<Thing>();
  for (const t of things) {
    const P = around.soup(t);
    yield;
    for (let o = 0; o + 8 < P.length; o += 9) {
      const v = [0, 3, 6].map((e): [number, number, number] => [P[o + e]!, P[o + e + 1]!, P[o + e + 2]!]) as [[number, number, number], [number, number, number], [number, number, number]];
      const [a, b] = [1, 2].map((k) => v[k]!.map((x, d) => x - v[0][d]!)) as [number[], number[]];
      const n = [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
      const l = Math.hypot(...n);
      const low = Math.min(v[0][2], v[1][2], v[2][2]);
      const high = Math.max(v[0][2], v[1][2], v[2][2]);
      if (!(l > 1e-12) || low >= ground) continue;
      if (Math.abs(n[2]! / l) > FLAT || high - low < LEVEL) steps.push(low);
      else if (Math.abs(n[2]! / l) > 1e-4) slanted.add(t);
      if (n[2]! / l > 0 - STEEP || low >= ground - LEVEL) continue;
      if (n[2]! / l < 0 - FLAT || high - low < LEVEL) {
        flats.push({ z: low, P: v.flat(), id: t.id, tilt: false });
        continue;
      }
      // 기운 밑면: 띠마다 끊는다
      for (let k = Math.floor(low / BAND); k * BAND < Math.min(high, ground); k++) {
        const [z0, z1] = [Math.max(low, k * BAND), Math.min(high, ground, (k + 1) * BAND)];
        if (!(z1 - z0 > 1e-6)) continue;
        const fan = clippedTo(v.flat(), z0, z1);
        if (fan.length) flats.push({ z: z0, P: fan, id: t.id, tilt: true });
      }
    }
  }
  flats.sort((a, b) => a.z - b.z);
  for (const f of flats) {
    const last = drafts.at(-1);
    const own = last && f.z - last.z < LEVEL ? last : (drafts.push({ z: f.z, P: [], own: [] }), drafts.at(-1)!);
    for (const v of f.P) own.P.push(v);
    for (let o = 0; o < f.P.length; o += 9) own.own.push(f);
  }
  interface Foot extends DigBed {
    z: number;
    ids: Set<ExpressId>;
    tilt: boolean;
  }
  const feet: Foot[] = [];
  const blind = { area: 0, long: 0 };
  for (const d of drafts) {
    yield;
    const shadow = shadowIn(d.P, Array.from({ length: d.P.length / 3 }, (_, i) => i * 3));
    const below = yield* fullAt(d.z - UNDER);
    const own = below && (yield* outlineOf([shadow, below.all], (has) => has(0) && !has(1)));
    if (!own) return broken();
    if (land && own.length) {
      // 땅이 파는 바닥보다 높은 데만 판다. 땅을 모르는 데에 놓인 밑면이 있으면 온 것을 말하지 않는다
      const loops = loopsIn(own);
      const hid = areaOf(own) - land.known(loops);
      if (hid > 1e-3 && hid > 1e-6 * areaOf(own)) blind.area += hid;
      const near = land.near(boxOf(own));
      if (near.low <= d.z) {
        const up = areaOf(own) - Math.max(0, hid) - land.areaOver(loops, d.z);
        const high = up > 1e-3 ? yield* outlineOf([own, near.over(d.z)], (has) => has(0) && !has(1)) : [];
        if (!high) return broken();
        for (const v of high) found.float.segs.push(v);
        if (up > 1e-3) ((found.float.most = Math.max(found.float.most, d.z - (land.ends(loops)?.low[2] ?? d.z))));
      }
    }
    // 그물의 반올림으로 남은 실 같은 띠는 밑면이 아니다
    for (const p of patchesOf(loopsIn(own))) {
      if (!(p.area > 1e-4 && p.area > 5e-4 * p.loops.reduce((m, l) => m + lengthOf(segsOf(l)), 0))) continue;
      // 온통 땅 위에 뜬 밑면에는 팔 것이 없다. 조금이라도 땅에 묻히면 온 밑면의 둘레에 작업 폭이 든다
      if (land && !(land.areaOver(p.loops, d.z - thick) > 1e-4)) continue;
      // 그 데에 놓이는 것만: 같은 높이에서 다른 것 위에 선 벽은 아니다
      const cover = new Cover(p.loops.flatMap((l) => segsOf(l)));
      const on = d.own.filter((_, i) => cover.has((d.P[i * 9]! + d.P[i * 9 + 3]! + d.P[i * 9 + 6]!) / 3, (d.P[i * 9 + 1]! + d.P[i * 9 + 4]! + d.P[i * 9 + 7]!) / 3));
      const by = on.length ? on : d.own;
      feet.push({ z: d.z, floor: d.z - thick, loops: p.loops, ids: new Set(by.map((f) => f.id)), tilt: by.every((f) => f.tilt) });
    }
  }
  if (blind.area) return ((found.blind = blind), found);
  if (!feet.length) return found;
  found.deepest = feet.reduce((m, f) => Math.min(m, f.floor), Infinity);
  // ───────── 켜 ─────────
  let top = ground;
  let soils: DigSoil[];
  let pit: Pit;
  /** 기운 땅에서의 윗가 */
  let lit: Segs | null = null;
  if (land) {
    const strata = (set.soils ?? []).reduce<(Stratum & { name: string })[]>((l, r) => ((from) => [...l, { name: r.name, slope: r.slope, from, to: r.thick === undefined ? Infinity : from + r.thick }])(l.at(-1)?.to ?? 0), []);
    const last = strata.at(-1)!.to;
    const lack = last === Infinity ? 0 : feet.reduce((m, f) => Math.max(m, (land.ends(loopsIn(widened(f.loops, work)))?.high[2] ?? -Infinity) - f.floor - last), 0);
    if (lack > 1e-6) return ((found.short = lack), found);
    const hung = yield* hangOn(feet.map(({ loops, floor }) => ({ loops, floor })), strata, work, land);
    pit = new Pit(hung.sort((p, q) => p.floor - q.floor), [], work, set.neck ?? 0, land);
    const day = yield* pit.daylight();
    if (!day) return broken();
    blind.long = pit.beyondLand(day.edge);
    if (blind.long) return ((found.blind = blind), found);
    if (day.cut) pit.keep(day.edge);
    lit = yield* pit.shut(day.edge);
    if (!lit) return broken();
    // 켜 하나의 흙 = 땅을 켜의 위만큼 내린 면 밑의 흙 − 밑만큼 내린 면 밑의 흙
    const under = yield* pit.volumes(found.deepest, land.high, [0, ...strata.flatMap((r) => (r.to === Infinity ? [] : [r.to]))]);
    if (!under) return broken();
    soils = strata.flatMap((r, i): DigSoil[] => ((over) => (over > 1e-9 ? [{ ...r, top: 0 - r.from, bottom: 0 - r.to, volume: Math.max(0, over - (under[i + 1] ?? 0)) }] : []))(under[i]!));
    found.dig = soils.reduce((m, r) => m + r.volume, 0);
    found.soils = soils;
  } else {
    soils = (set.soils ?? []).flatMap((s): DigSoil[] => {
      const bottom = s.thick === undefined ? Math.min(top, found.deepest) - 1 : top - s.thick;
      const own = { name: s.name, slope: s.slope, top, bottom, volume: 0 };
      top = bottom;
      return own.top > found.deepest + 1e-9 ? [own] : [];
    });
    if (soils.at(-1)!.bottom > found.deepest + 1e-6) {
      found.short = soils.at(-1)!.bottom - found.deepest;
      return found;
    }
    found.soils = soils;
    feet.sort((a, b) => a.floor - b.floor);
    pit = new Pit(feet, soils, work, set.neck ?? 0);
    for (const s of soils) {
      const volume = yield* pit.volume(Math.max(s.bottom, found.deepest), s.top);
      if (volume === null) return broken();
      s.volume = volume;
      found.dig += volume;
    }
  }
  // ───────── 높이의 경계마다 쌓는다 ─────────
  const upto = brim === undefined ? ground : Math.max(found.deepest, Math.min(ground, brim));
  const marks = [upto, ...(land ? [] : soils.map((s) => s.bottom)), ...feet.flatMap((f) => [f.floor, f.z, f.z - lean]), ...[...things, ...spaces].flatMap((t) => [t.box[2]!, t.box[5]!]), ...steps, ...site.holes.flatMap((h) => [h.low, h.high]), ...panes.flatMap(({ t }) => [t.box[2]!, t.box[5]!])]
    .filter((z) => z >= found.deepest - 1e-9 && z <= upto + 1e-9).sort((a, b) => a - b);
  const levels = marks.filter((z, i) => !i || z - marks[i - 1]! > 1e-7).reduce<number[]>((l, z) => (l.length && z - l.at(-1)! < 1e-5 ? l : [...l, z]), []);
  if (upto - levels.at(-1)! > 1e-9) levels.push(upto);
  /** 둘레가 모두 높이 z의 구덩이 속인지: 귀와 변의 가운데를 본다 */
  const within = (segs: Segs, z: number): boolean => {
    for (let i = 0; i + 3 < segs.length; i += 4) for (const k of land ? [0, 0.25, 0.5, 0.75] : [0, 0.5]) {
      const [px, py] = [segs[i]! + (segs[i + 2]! - segs[i]!) * k, segs[i + 1]! + (segs[i + 3]! - segs[i + 1]!) * k];
      // 땅 위로 나온 데는 세지 않으므로 보지 않는다
      if (pit.under(px, py) > z + 1e-3 && !(land && !(land.at(px, py) > z))) return false;
    }
    return true;
  };
  /** 이보다 낮은 데에서는 모두 땅속이다 */
  const low = land ? land.near(boxOf(feet.flatMap((f) => widened(f.loops, work + 1)))).low : Infinity;
  /** 땅 밑에 든 버림과 잡석: 넣는 부피는 땅 위로 나온 몫까지다 */
  let bedded = 0;
  const upright = [...things.map((t) => ({ box: t.box, still: !slanted.has(t) })), ...spaces.map((s) => ({ box: s.box, still: false })), ...clears.map((t) => ({ box: [0, 0, t.box[2]!, 0, 0, Infinity], still: !slanted.has(t) }))];
  for (let i = 1; i < levels.length; i++) {
    const [a, b] = [levels[i - 1]!, levels[i]!];
    yield;
    // 그 사이에 차 있는 것: 위아래가 같으면 한 번만 잰다
    const [x, y] = b - a > 4 * OFF ? [a + OFF, b - OFF] : [a + (b - a) / 8, b - (b - a) / 8];
    const bed = (from: number, to: number): Segs => feet.reduce<Segs>((l, f) => (f.z - from >= b - 1e-6 && f.z - to <= a + 1e-6 ? widened(f.loops, ext, l) : l), []);
    const [under, stones] = [bed(0, lean), bed(lean, thick)];
    interface Share<T> {
      buried: T;
      solid: T;
      lean: T;
      gravel: T;
    }
    // 네 가지를 한 번에 재고 높이마다 적어 둔다
    const known = new Map<number, (Share<Segs> & { inside: boolean }) | null>();
    const shareAt = function* (z: number): Paced<(Share<Segs> & { inside: boolean }) | null> {
      const was = known.get(z);
      if (was !== undefined) return was;
      const got = yield* sharing(z);
      known.set(z, got);
      return got;
    };
    const sharing = function* (z: number): Paced<(Share<Segs> & { inside: boolean }) | null> {
      const full = yield* fullAt(z, z === (x + y) / 2);
      if (!full) return null;
      const first = under.length ? yield* outlineOf([under, full.all], (has) => has(0) && !has(1)) : [];
      const second = stones.length ? yield* outlineOf([stones, full.all, under], (has) => has(0) && !has(1) && !has(2)) : [];
      if (!first || !second) return null;
      // 버림과 잡석은 작업 폭 안이라 늘 구덩이의 속이다. 묻히는 것이 구덩이의 밖까지 나가면(방이 땅속에 홀로 그려진 것) 구덩이의 속만 센다
      if (within(full.all, a)) return { buried: full.all, solid: full.solid, lean: first, gravel: second, inside: true };
      const own = yield* pit.at(z);
      if (!own) return null;
      const cut = function* (segs: Segs): Paced<Segs | null> {
        return segs.length ? yield* outlineOf([own, segs], (has) => has(0) && has(1)) : [];
      };
      const [inside, hard] = [yield* cut(full.all), yield* cut(full.solid)];
      return inside && hard && { buried: inside, solid: hard, lean: first, gravel: second, inside: false };
    };
    const m = yield* shareAt((x + y) / 2);
    // 곧게 선 것만 걸친 사이는 가운데에서 한 번만 잰다. 기운 땅에서 구덩이의 밖까지 나간 것은 높이마다 다르다
    const still = upright.every((u) => u.still || u.box[2]! >= b - 1e-6 || u.box[5]! <= a + 1e-6) && !(land && !m?.inside);
    const [p, q] = still ? [m, m] : [yield* shareAt(x), yield* shareAt(y)];
    if (!p || !m || !q) return broken();
    for (const key of ['buried', 'solid', 'lean', 'gravel'] as const) {
      const [f0, fm, f1] = still && b > low ? [0, 0, 0] : [sunkIn(p[key], x), sunkIn(m[key], (x + y) / 2), sunkIn(q[key], y)];
      const flat = Math.abs(f0 - f1) <= 1e-7 * (1 + f0) && Math.abs(f0 - fm) <= 1e-7 * (1 + f0);
      // 기운 땅에 걸친 높이: 위아래가 같은 것은 땅까지의 부피를 식으로
      const got = still && b > low ? land!.volume(loopsIn(m[key]), a, b) : flat ? fm * (b - a) : yield* stacked(function* (z) {
        return ((g) => g && sunkIn(g[key], z))(yield* shareAt(z));
      }, a, b);
      if (got === null) return broken();
      if (key === 'solid') found.hollow -= got;
      else if (land && key !== 'buried') ((bedded += got), (found[key] += ((areaOf(p[key]) + 4 * areaOf(m[key]) + areaOf(q[key])) / 6) * (b - a)));
      else found[key] += got;
      if (key === 'buried') found.hollow += got;
    }
    sections.clear();
  }
  found.bare = bare;
  const room = upto < ground ? yield* pit.volume(found.deepest, upto) : found.dig;
  if (room === null) return broken();
  found.fill = Math.max(0, land ? room - found.buried - bedded : room - found.buried - found.lean - found.gravel);
  found.hollow = Math.max(0, found.hollow);
  found.pit = pit;
  if (set.pack !== undefined) {
    found.need = found.fill / set.pack;
    found.spare = found.dig - found.need;
    if (set.swell !== undefined) {
      found.haul = Math.abs(found.spare) * set.swell;
      if (set.truck !== undefined) found.trucks = Math.ceil(found.haul / set.truck - 1e-6);
    }
  }
  // ───────── 바닥과 가 ─────────
  const edge = lit ?? (yield* pit.at(ground));
  if (!edge) return broken();
  found.top = edge;
  if (land) {
    const ends = land.ends(loopsIn(edge));
    if (ends) found.ground = ends.high[2];
    for (const s of soils.slice(0, -1)) ((got) => got?.edge.length && found.rings.push({ z: 0, drop: s.to!, segs: got.edge }))(yield* pit.daylight(s.to));
  } else for (const s of soils.slice(0, -1)) ((got) => got?.length && found.rings.push({ z: s.bottom, segs: got }))(yield* pit.at(s.bottom));
  const ranks = [...feet].sort((a, b) => a.floor - b.floor).reduce<Foot[][]>((l, f) => (l.length && f.floor - l.at(-1)![0]!.floor < LEVEL ? l.at(-1)!.push(f) : l.push([f]), l), []);
  const tilted = new Map<string, DigFloor[]>();
  for (const own of ranks) {
    const z = own.at(-1)!.floor;
    const before = yield* pit.at(own[0]!.floor - 2e-6);
    if (!before) return broken();
    const flatOf = function* (list: readonly Foot[]): Paced<DigFloor | null> {
      const parts = list.reduce<Segs>((l, f) => widened(f.loops, work, l), []);
      const over = land && ((near) => (near.low > z ? undefined : near.over(z)))(land.near(boxOf(parts)));
      const rim = yield* outlineOf(over ? [parts, over] : [parts], (has) => has(0) && (!over || has(1)));
      const flat = rim && (before.length ? yield* outlineOf([rim, before], (has) => has(0) && !has(1)) : rim);
      const ends = land && rim?.length ? land.ends(loopsIn(rim)) : null;
      return flat && { z, area: areaOf(flat), rim, ids: [...new Set(list.flatMap((f) => [...f.ids]))], ...(ends ? { deep: [Math.max(0, ends.low[2] - z), ends.high[2] - z] as [number, number] } : {}) };
    };
    const level = own.filter((f) => !f.tilt);
    if (level.length) {
      const floor = yield* flatOf(level);
      if (!floor) return broken();
      if (floor.area > 1e-3) found.floors.push(floor);
    }
    for (const f of own) if (f.tilt) {
      const floor = yield* flatOf([f]);
      if (!floor) return broken();
      if (floor.area > 1e-3) ((key) => tilted.get(key)?.push(floor) ?? tilted.set(key, [floor]))([...f.ids].sort((a, b) => a - b).join());
    }
  }
  for (const list of tilted.values()) {
    const rim = yield* outlineOf([list.flatMap((f) => f.rim)], (has) => has(0));
    if (!rim) return broken();
    found.floors.push({ z: list[0]!.z, top: list.at(-1)!.z, area: list.reduce((s, f) => s + f.area, 0), rim, ids: list[0]!.ids, bands: list.map((f) => ({ z: f.z, segs: f.rim })), ...(land ? { deep: [list.reduce((m, f) => Math.min(m, f.deep?.[0] ?? m), Infinity), list.reduce((m, f) => Math.max(m, f.deep?.[1] ?? m), 0)] as [number, number] } : {}) });
  }
  found.floors.sort((a, b) => a.z - b.z);
  if (land) found.deep = found.floors.reduce((m, f) => Math.max(m, f.deep?.[1] ?? 0), 0);
  // 벽으로 둘러싸이지 않아 위에 흙을 덮는 것으로 본 넓은 바닥판
  for (const t of decks) {
    if (!/^Ifc(Slab|Roof|Ramp|Stair)/.test(t.cls)) continue;
    if (land) {
      // 땅의 높이가 자리마다 다르다: 기운 바닥판은 높이를 몇으로 끊어, 그 높이에서 바닥판의 바로 위이고 땅의 밑인 데를 모은다
      const [low, high] = [t.box[2]! + UNDER, Math.min(topOn(t), t.box[5]! + UNDER)];
      const count = slanted.has(t) ? SLICES : 1;
      const all: Segs = [];
      for (let k = 1; k <= count; k++) {
        const z = low + ((high - low) * k) / count;
        if (!(high > low)) break;
        const [on, full] = [below(t, z), yield* fullAt(z)];
        const got = full && on.length ? yield* outlineOf([on, full.all, land.near(boxOf(on)).over(z + 0.05)], (has) => has(0) && !has(1) && has(2)) : [];
        if (!got) return broken();
        for (const v of got) all.push(v);
      }
      const whole = all.length ? yield* outlineOf([all], (has) => has(0)) : [];
      for (const s of whole ? patchesOf(loopsIn(whole)) : []) if (s.area > 1 && (2 * s.area) / s.loops.reduce((m, l) => m + lengthOf(segsOf(l)), 0) > 0.5) found.open += s.area;
      continue;
    }
    // 땅까지 올라오는 경사로는 땅의 바로 밑에서 본다
    const above = yield* fullAt(t.box[5]! >= ground - 0.05 ? ground - 0.02 : t.box[5]! + UNDER);
    const left = above && (yield* outlineOf([shade(t), above.all], (has) => has(0) && !has(1)));
    for (const s of left ? patchesOf(loopsIn(left)) : []) if (s.area > 1 && (2 * s.area) / s.loops.reduce((m, l) => m + lengthOf(segsOf(l)), 0) > 0.5) found.open += s.area;
  }
  // ───────── 경계와 이웃 ─────────
  const { plot } = found;
  if (plot.length) {
    const over = yield* beyond(edge, plot);
    const spot = yield* outlineOf([edge, plot], (has) => has(0) && !has(1));
    if (over === null || !spot) return broken();
    found.clashes.push({ kind: 'plot', name: '', over, room: over ? 0 : roomFor(edge, plot), area: areaOf(spot), spot });
  }
  /** 기운 땅에서 높이 z의 구덩이 */
  const pitUnder = function* (z: number): Paced<Segs | null> {
    const own = yield* pit.at(z);
    return own?.length ? yield* outlineOf([own, land!.near(boxOf(own)).over(z)], (has) => has(0) && has(1)) : own;
  };
  const near = new Map<ExpressId, Thing[]>();
  for (const t of kept) if (HULL.test(t.cls) || PILE.test(t.cls) || t.role !== 'etc') ((id) => near.get(id)?.push(t) ?? near.set(id, [t]))(t.of);
  const house = boxOf(edge);
  for (const [id, own] of near) {
    yield;
    const [low, high] = [own.reduce((m, t) => Math.min(m, t.box[2]!), Infinity), own.reduce((m, t) => Math.max(m, t.box[5]!), -Infinity)];
    const ring = yield* outlineOf([own.flatMap(shade)], (has) => has(0));
    const here = land && ring?.length ? (land.ends(loopsIn(ring))?.high[2] ?? ground) : ground;
    // 땅에서 뜬 것은 걸리지 않는다
    if (low > here + 0.3 || high <= found.deepest) continue;
    const at = high >= here ? edge : land ? yield* pitUnder(high) : yield* pit.at(high);
    if (!ring || !at) return broken();
    if (!ring.length) continue;
    const b = boxOf(ring);
    const far = Math.max(b[0] - house[2], house[0] - b[2], b[1] - house[3], house[1] - b[3]);
    const over = far > 0 || !at.length ? 0 : yield* intrusion(at, ring);
    const spot = over ? yield* outlineOf([at, ring], (has) => has(0) && has(1)) : [];
    if (over === null || !spot) return broken();
    found.clashes.push({ kind: 'near', id, name: around.whom(id).name || around.whom(id).cls, over, room: over ? 0 : roomFor(at.length ? at : edge, ring), area: areaOf(spot), spot });
  }
  found.clashes.sort((a, b) => b.over - a.over || a.room - b.room);
  // ───────── 단면 ─────────
  const told = toldIn(site, set);
  for (const [a, b] of told.length ? told : crossing(feet, edge)) found.cuts.push(yield* cutOf(pit.along(a, b), things.map((t) => around.soup(t)), a, b, found.ground, found.deepest, land));
  return found;
}
/** 선을 넣지 않았을 때: 가장 깊은 밑면의 가운데를 지나는 두 선(그 밑면의 가장 긴 변의 쪽과 직각) */
function crossing(feet: readonly DigBed[], edge: Segs): [[number, number], [number, number]][] {
  const deep = feet.reduce((m, f) => (f.floor < m.floor - LEVEL ? f : m));
  const loop = deep.loops.reduce((m, l) => (areaOf(segsOf(l)) > areaOf(segsOf(m)) ? l : m));
  const segs = segsOf(loop);
  const [cx, cy] = ((b) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2])(boxOf(loop));
  let [ux, uy, most] = [1, 0, 0];
  for (let i = 0; i + 3 < segs.length; i += 4) ((dx, dy) => ((l) => l > most * 1.001 && ([ux, uy, most] = [dx / l, dy / l, l]))(Math.hypot(dx, dy)))(segs[i + 2]! - segs[i]!, segs[i + 3]! - segs[i + 1]!);
  return ([[ux, uy], [0 - uy, ux]] as const).map(([x, y]) => {
    let [lo, hi] = [Infinity, -Infinity];
    for (let i = 0; i < edge.length; i += 2) ((s) => ([lo, hi] = [Math.min(lo, s), Math.max(hi, s)]))((edge[i]! - cx) * x + (edge[i + 1]! - cy) * y);
    return [[cx + x * (lo - 1), cy + y * (lo - 1)], [cx + x * (hi + 1), cy + y * (hi + 1)]];
  });
}
/** 자른 선을 따라 보는 점의 수, 사이에 남는 흙을 찾는 높이의 수, 뛰는 데로 보는 높이(m) */
const DOTS = 500;
const STEPS = 40;
const JUMP = 0.02;
function* cutOf(pit: Pit, soups: readonly Float64Array[], a: [number, number], b: [number, number], ground: number, deepest: number, land?: Land): Paced<DigCut> {
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [ux, uy] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
  const covers: [number, Cover][] = [];
  // 함께 파는 좁은 흙은 높이마다의 둘레에서 찾는다
  if (pit.neck) for (let k = 0; k <= STEPS; k++) ((z, got) => got && covers.push([z, new Cover(got)]))(deepest + ((ground - deepest) * k) / STEPS, yield* pit.at(deepest + ((ground - deepest) * k) / STEPS));
  const at = (s: number): number => {
    const [x, y] = [a[0] + ux * s, a[1] + uy * s];
    return Math.min(land ? land.at(x, y) : ground, pit.under(x, y), covers.find(([, c]) => c.has(x, y))?.[0] ?? Infinity);
  };
  const line: [number, number][] = [];
  let [was, high] = [0, at(0)];
  if (!Number.isNaN(high)) line.push([0, high]);
  for (let i = 1; i <= DOTS; i++) {
    const s = (long * i) / DOTS;
    const z = at(s);
    // 곧게 선 데는 그 자리를 찾아 두 점으로 둔다
    if (Math.abs(z - high) > JUMP) {
      let [lo, hi, zl, zh] = [was, s, high, z];
      for (let k = 0; k < 24; k++) ((m) => ((v) => (Math.abs(v - zl) <= Math.abs(v - zh) ? ([lo, zl] = [m, v]) : ([hi, zh] = [m, v])))(at(m)))((lo + hi) / 2);
      if (Math.abs(zh - zl) > JUMP / 2) line.push([lo, zl], [hi, zh]);
    }
    // 땅을 모르는 데(구덩이의 밖)에서는 줄을 긋지 않는다
    if (!Number.isNaN(z)) line.push([s, z]);
    [was, high] = [s, z];
    if (i % 50 === 0) yield;
  }
  // 한 줄에 놓인 점은 뺀다
  const thin = line.filter((p, i) => {
    const [q, r] = [line[i - 1], line[i + 1]];
    return !q || !r || Math.abs((r[0] - q[0]) * (p[1] - q[1]) - (r[1] - q[1]) * (p[0] - q[0])) > 2e-3 * (Math.hypot(r[0] - q[0], r[1] - q[1]) || 1) || Math.abs(r[0] - p[0]) < 1e-5 || Math.abs(p[0] - q[0]) < 1e-5;
  });
  const solids: Segs = [];
  for (const P of soups) {
    yield;
    for (let o = 0; o + 8 < P.length; o += 9) {
      const v = [0, 3, 6].map((e) => [(P[o + e]! - a[0]) * ux + (P[o + e + 1]! - a[1]) * uy, P[o + e + 2]!, (P[o + e + 1]! - a[1]) * ux - (P[o + e]! - a[0]) * uy] as const);
      const met: number[] = [];
      for (let i = 0; i < 3; i++) ((p, q) => {
        if (p[2] >= 0 === q[2] >= 0) return;
        const k = p[2] / (p[2] - q[2]);
        met.push(p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k);
      })(v[i]!, v[(i + 1) % 3]!);
      if (met.length === 4) for (const x of met) solids.push(x);
    }
  }
  return { a, b, line: thin, solids, ...(land ? { land: land.profile(a, b) } : {}) };
}
