/**
 * 떨어질 수 있는 가장자리(115차)에 쓸 것을 모은다(순수 — DOM 없음): 설 수 있는 윗면, 막는 것, 문과 창, 땅, 방, 승강기. 셈은 fallgauge.ts, 표와 그림은 fallsheet.ts, 넣은 값은 fallbook.ts.
 *
 * - 설 수 있는 윗면: 바닥판과 지붕과 눕힌 마감(rainjobs.ts와 같은 것)의 35%까지 기운 윗면 가운데 위에 덮이지 않은 데이고 폭이 0.25 m가 넘는 것. 계단과 경사로는 그 부품들의 윗면이다(난간은 빼고). 기초의 윗면은 떨어져 닿는 데로만 본다
 * - 막는 것: 벽 · 난간 · 유리벽 · 판 · 형재 · 기둥 · 보 · 바닥판(턱) · 계단. 가구와 설비와 덮개는 막는 것이 아니다. 갈래를 정하지 않은 것(IfcBuildingElementProxy)과 가구로 적은 것은 이름이 난간이나 울타리일 때만이고 그 수를 말한다
 * - 창이 열리는지는 창호표(joinery.ts)의 여는 몫으로 안다(116차): 여는 짝이 없으면 고정창이고, 여는 방식이 적히지 않았으면 모른다. 고정창을 막은 것으로 보기로 했으면 그 창은 막는 것이다
 * - 창짝마다의 자리(119차 — windowshare.ts sashesOf): 붙박이 창짝 위에 여는 창짝이 있는 창은, 고정창을 막은 것으로 보기로 했으면 붙박이의 위까지 막힌 것이다. 공의 지름을 넣었으면 다 열어도 그 공이 지나가지 않는 창짝도 그렇다.
 *   왼쪽과 오른쪽이 다른 창은 어느 쪽이 앞인지 알 때만, 눕거나 기운 창은 보지 않는다
 * - 형상이 없는 난간은 어디에 있는지 모른다: 그 층의 가장자리가 막혔다고 하지 않고, 층마다의 수를 말한다
 * - 숨기거나 격리한 것과 상관없고, 보이는 겹친 파일의 것도 함께 본다
 * - 결정(2026-12-27): 35% · 0.25 m는 스스로 정했다
 * - 일의 양: 요소마다 한 번, 윗면을 찾는 셈(stairtops.ts), fallgauge.ts
 */
import type { ExpressId, Sash } from '../contracts';
import { shadowOf } from './areajobs';
import { floorsBy, type Counted, type CutHost } from './cutjobs';
import { soup } from './ductgauge';
import { pacer } from './dxf';
import { type FallSet, REACH } from './fallbook';
import { breadth, gaugeFalls, type FallBody, type FallSolved, type FallTop, type FallWorld } from './fallgauge';
import { Print } from './firegauge';
import type { Gauged, JoineryFloor } from './joinery';
import { areaOf, type Segs } from './planarea';
import { drawnId, fileOf, ownId, planElements, type CutElement, type Paced } from './plancut';
import { Shelf, type Box } from './shelf';
import { topsIn } from './stairtops';
import type { TreeModel } from './tree';
import { baseOf, countBare } from './walkjobs';

/** 창짝 하나의 자리(119차): 밑과 위의 높이(장면 z), 다 열었을 때 비는 폭과 높이(m, 모르면 null), 막은 것으로 볼 때 세울 판 */
export interface SashAt {
  kind: Sash['kind'];
  lo: number;
  hi: number;
  wide: number | null;
  high: number | null;
  pane?: CutElement;
}
export interface FallSite {
  world: FallWorld;
  floorOf(id: ExpressId): JoineryFloor | null;
  floors: readonly JoineryFloor[];
  roomOf: ReadonlyMap<ExpressId, { number: string; name: string }>;
  whom(id: ExpressId): { name: string; cls: string };
  /** 이름으로 알아본 난간의 수, 형상이 없는 난간이 든 층마다의 수 */
  guessed: number;
  blind: readonly { floor: JoineryFloor | null; count: number }[];
  /** 창이 열리는지. 모르면 없다 */
  opens: ReadonlyMap<ExpressId, boolean>;
  sashes: ReadonlyMap<ExpressId, readonly SashAt[]>;
  /** 바닥으로 깐 것들과, 계단과 경사로마다의 부품들(116차 — 바퀴로 갈 수 있는 길이 윗면을 더 잘게 가른다) */
  laid: readonly CutElement[];
  steps: ReadonlyMap<ExpressId, readonly CutElement[]>;
  /** 층의 높이의 기준에서 장면으로 */
  zero: number;
  mute: readonly string[];
}
export interface FallsFound {
  set: FallSet;
  site: FallSite;
  /** 떨어지는 높이나 막는 높이를 넣지 않았으면 null */
  solved: FallSolved | null;
}
/** 층마다의 평면에 그릴 것: 바닥의 둘레와, 거기 선 벽과 난간과 기둥 */
export interface FallPlan {
  floor: JoineryFloor | null;
  /** 이 층의 가장자리(runs의 차례) */
  runs: number[];
  rims: Segs[];
  stands: { segs: Segs; rail: boolean }[];
}

const LAID = /^Ifc(Slab|Roof|Pavement|Course)/;
const MAYBE = /^Ifc(Covering|Plate|BuildingElement)/;
const GUARD = /^Ifc(Wall|CurtainWall|Railing|Plate|Member|Column|Beam|Slab|Roof|Stair|Ramp|Footing|Chimney|BuildingElementPart|Kerb)/;
const VAGUE = /^Ifc(BuildingElementProxy|Furni|SystemFurniture)/;
const NAMED = /난간|핸드레일|손스침|울타리|펜스|파라펫|railing|handrail|guard\s*rail|balustrade|parapet|fence|geländer|brüstung|attika|手すり|手摺|柵|パラペット|栏杆|护栏|女儿墙/i;
/** 디디고 설 수 있는 폭(넓이의 두 배 ÷ 둘레 — 긴 띠면 그 폭이다)과, 디딤판의 것 */
const WIDE = 0.25;
const TREAD = 0.1;
const LAND = /^Ifc(Site|Geographic|Earthworks|Footing)/;

/** 창짝들의 자리. 창이 서 있지 않으면 없다 */
function sashesAt(id: ExpressId, { frame, sure, sized, box, said: { sashes } }: Gauged): SashAt[] {
  if (!sashes || frame[2]![2]! < 0.999) return [];
  const [l, b, r, t] = sized;
  return sashes.map(({ at: [x0, y0, x1, y1], kind, clear: [w, h] }): SashAt => {
    const [lo, hi] = [b + (t - b) * y0, b + (t - b) * y1];
    const known = box && x0 !== null && x1 !== null && (sure || (x0 === 0 && x1 === 1));
    return { kind, lo, hi, wide: w === null ? null : w * (r - l), high: h === null ? null : h * (t - b), ...(known ? { pane: board(id, frame, [l + (r - l) * x0, box[4], lo, l + (r - l) * x1, box[5], hi]) } : {}) };
  });
}
/** 틀에서 본 상자를 장면의 판으로 */
function board(id: ExpressId, frame: Gauged['frame'], [x0, y0, z0, x1, y1, z1]: readonly [number, number, number, number, number, number]): CutElement {
  const at = Array.from({ length: 8 }, (_, i) => ((p) => [0, 1, 2].map((k) => p[0]! * frame[0]![k]! + p[1]! * frame[1]![k]! + p[2]! * frame[2]![k]!))([i & 1 ? x1 : x0, i & 2 ? y1 : y0, i & 4 ? z1 : z0]));
  const origin = at[0]!;
  const range = (k: number): [number, number] => at.reduce<[number, number]>((m, p) => [Math.min(m[0], p[k]!), Math.max(m[1], p[k]!)], [Infinity, -Infinity]);
  const [x, y, z] = [range(0), range(1), range(2)];
  return { id, layer: 'IfcWindow', bbox: [x[0], y[0], z[0], x[1], y[1], z[1]], meshes: [{ positions: Float32Array.from(at.flatMap((p) => p.map((v, k) => v - origin[k]!))), indices: Uint32Array.from([0, 2, 3, 0, 3, 1, 4, 5, 7, 4, 7, 6, 0, 1, 5, 0, 5, 4, 2, 6, 7, 2, 7, 3, 0, 4, 6, 0, 6, 2, 1, 3, 7, 1, 7, 5]), origin, closed: true }] };
}

/** 모은다. 그만두었거나 처음 연 파일의 해석이 멈췄으면 null */
export async function fallSite(host: CutHost, stopped: () => boolean, counted: Counted): Promise<FallSite | null> {
  const { index, tree, builder } = host;
  const over = host.over?.names.length ? host.over : undefined;
  const decks = await counted.decks(stopped);
  const stairs = decks && (await counted.stairs(stopped));
  const rooms = stairs && (await counted.rooms(stopped));
  const joinery = rooms && (await counted.joinery(stopped));
  if (!rooms || stopped()) return null;
  const trees: TreeModel[] = [tree, ...(over?.piercing(index.shift) ?? []).map((f) => f.tree as TreeModel)];
  const nodeOf = (id: ExpressId): [TreeModel, number] => ((t) => [t, t.nodeOf(ownId(id))])(trees[fileOf(id)]!);
  const className = (id: ExpressId): string => ((t, n) => (n >= 0 ? t.className(n) : ''))(...nodeOf(id));
  const label = (id: ExpressId): string => ((t, n) => (n >= 0 ? t.label(n) : ''))(...nodeOf(id));
  /** 부품에서 그것을 품은 것으로: 문 · 창 · 난간 · 유리벽 */
  const wholeOf = (id: ExpressId, of: RegExp): ExpressId | undefined => {
    const [t, own] = nodeOf(id);
    for (let n = own; n >= 0; n = t.t.parent[n]!) if (of.test(t.className(n))) return drawnId(fileOf(id), t.t.ids[n]!);
    return undefined;
  };
  const scene = over ? over.scene(builder) : builder;
  const roleOf = (id: ExpressId) => ((d) => (d === undefined ? undefined : decks.survey.of.get(d)))(decks.owner.get(id))?.role;
  const spaces = new Set(rooms.rooms.map((r) => r.id));
  const floorOf = floorsBy(host, over);

  const laid: CutElement[] = [];
  const land: CutElement[] = [];
  const steps = new Map<ExpressId, CutElement[]>();
  const bodies: FallBody[] = [];
  const lifts: Box[] = [];
  const shelf = new Shelf<number[]>();
  let guessed = 0;
  const gather = function* (): Paced<true> {
    for (const el of planElements(scene.products, scene.meshes, (id) => !spaces.has(id), className)) {
      if (el.empty || !el.bbox) continue;
      yield;
      const { id, layer, bbox: b } = el;
      if (/^IfcTransportElement/.test(layer)) lifts.push([b[0]!, b[1]!, b[3]!, b[4]!]);
      if (/^Ifc(Site|Geographic|Earthworks)/.test(layer)) {
        const { P, T } = soup(el);
        for (let t = 0; t + 2 < T.length; t += 3) {
          const p = [0, 1, 2].flatMap((k) => [P[T[t + k]!]!, P[T[t + k]! + 1]!, P[T[t + k]! + 2]!]);
          shelf.add([Math.min(p[0]!, p[3]!, p[6]!), Math.min(p[1]!, p[4]!, p[7]!), Math.max(p[0]!, p[3]!, p[6]!), Math.max(p[1]!, p[4]!, p[7]!)], p);
        }
        continue;
      }
      const door = wholeOf(id, /^IfcDoor/);
      const fill = door ?? wholeOf(id, /^IfcWindow/);
      if (fill !== undefined) {
        bodies.push({ id: fill, el, kind: door === undefined ? 'window' : 'door' });
        continue;
      }
      const vague = VAGUE.test(layer) && NAMED.test(label(id));
      if (vague) guessed++;
      if (GUARD.test(layer) || vague) bodies.push({ id: wholeOf(id, /^Ifc(Railing|CurtainWall)/) ?? id, el, kind: 'guard' });
      if (vague || /^IfcRailing/.test(layer)) continue;
      const stair = stairs.owner.get(id);
      if (stair !== undefined) {
        if (wholeOf(id, /^IfcRailing/) === undefined) steps.get(stair)?.push(el) ?? steps.set(stair, [el]);
        continue;
      }
      if (LAND.test(layer)) land.push(el);
      const role = roleOf(id);
      if (role === 'ceiling') continue;
      const [w, d, h] = [0, 1, 2].map((k) => b[k + 3]! - b[k]!) as [number, number, number];
      if (LAID.test(layer) || role || (MAYBE.test(layer) && h < 0.3 * Math.min(w, d) && Math.abs(areaOf(shadowOf(el))) > (layer === 'IfcCovering' ? 0.5 : 2))) {
        laid.push(el);
        // 깐 마감도 그 옆의 낮은 바닥에서 보면 막는 턱이다
        if (!GUARD.test(layer)) bodies.push({ id, el, kind: 'guard' });
      }
    }
    return true;
  };
  const run = pacer(() => !stopped());
  if (!(await run(gather()))) return null;
  const tops: FallTop[] = [];
  const all = function* (): Paced<true> {
    const boxes = new Map([...laid, ...land, ...[...steps.values()].flat()].map((el) => [el.id, el.bbox!]));
    const put = function* (of: readonly CutElement[], more: Partial<FallTop>, wide: number): Paced<void> {
      for (const top of yield* topsIn(of, true)) {
        if (breadth(top.bare) < wide) continue;
        const ids = [...top.ids];
        tops.push({ top, id: ids[0]!, under: ids.reduce((m, id) => Math.min(m, boxes.get(id)?.[2] ?? Infinity), Infinity), owners: ids.flatMap((id) => ((b) => (b ? [{ id, box: [b[0]!, b[1]!, b[3]!, b[4]!] as Box }] : []))(boxes.get(id))), ...more });
      }
    };
    yield* put(laid, { walk: true }, WIDE);
    yield* put(land, {}, WIDE);
    for (const [stair, list] of steps) yield* put(list, { walk: true, stair }, TREAD);
    return true;
  };
  if (!(await run(all()))) return null;
  // 형상이 없는 난간: 제 것도 부품의 것도 없다
  const bare = countBare(trees, scene.products, /^IfcRailing$/, floorOf);
  const ground = (x: number, y: number): number[] => {
    const out: number[] = [];
    shelf.some([x, y, x, y], (p) => {
      const [u, v, w] = [[3, 6], [6, 0], [0, 3]].map(([i, j]) => (p[i!]! - x) * (p[j! + 1]! - y) - (p[j!]! - x) * (p[i! + 1]! - y)) as [number, number, number];
      const s = u + v + w;
      if (Math.abs(s) > 1e-9 && ((u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0))) out.push((p[2]! * u + p[5]! * v + p[8]! * w) / s);
      return false;
    });
    return out;
  };
  return {
    world: { tops, bodies, ground, lifts, rooms: rooms.rooms.flatMap((r) => ((segs) => (segs.length ? [{ id: r.id, print: new Print(segs), lo: r.shape!.bbox![2]!, hi: r.shape!.bbox![5]! }] : []))(r.shape?.bbox ? baseOf(r.shape) : [])) },
    floorOf,
    floors: floorOf.all,
    roomOf: new Map(rooms.rooms.map((r) => [r.id, { number: r.fact.number, name: r.fact.name }])),
    whom: (id) => ({ name: label(id), cls: className(id) }),
    guessed,
    blind: [...bare.values()],
    laid,
    steps,
    opens: new Map([...(joinery?.survey.of ?? [])].flatMap(([id, { kind, one }]) => ((share) => (kind.door || !share || (share[0] <= 0 && share[1] > 0) ? [] : [[id, share[1] > 0] as const]))(one.said.opens))),
    sashes: new Map([...(joinery?.survey.of ?? [])].flatMap(([id, { kind, one }]) => ((l) => (kind.door || !l.length ? [] : [[id, l] as const]))(sashesAt(id, one)))),
    zero: 0 - (index.shift[2] ?? 0),
    mute: [...new Set([...decks.mute, ...stairs.mute, ...rooms.mute])],
  };
}

/** 여는 창에서 지나갈 수 없는 창짝들: 붙박이와, 다 열어도 넣은 공이 지나가지 않는 것 */
export function closedPanes({ world, opens, sashes }: FallSite, { ball }: FallSet): FallBody[] {
  const ids = new Set(world.bodies.flatMap((b) => (b.kind === 'window' && opens.get(b.id) !== false ? [b.id] : [])));
  return [...ids].flatMap((id) => (sashes.get(id) ?? []).flatMap(({ kind, wide, high, pane }): FallBody[] => (pane && (kind === 'fixed' || (ball !== undefined && wide !== null && high !== null && Math.min(wide, high) <= ball + 1e-6)) ? [{ id, el: pane, kind: 'guard' }] : [])));
}

/** 넣은 값으로 셈한다. 도형을 셈하지 못했거나 그만두었으면 null */
export async function fallsOf(site: FallSite, set: FallSet, stopped: () => boolean): Promise<FallsFound | null> {
  const { drop, high } = set;
  if (drop === undefined || high === undefined) return { set, site, solved: null };
  const { zero } = site;
  // 고정창의 유리와, 여는 창의 붙박이 창짝을 막은 것으로
  const world: FallWorld = set.fixed ? { ...site.world, bodies: [...site.world.bodies.map((b) => (b.kind === 'window' && site.opens.get(b.id) === false ? { ...b, kind: 'guard' as const } : b)), ...closedPanes(site, set)] } : site.world;
  const flat = set.ground === undefined ? undefined : set.ground + zero;
  const solved = await pacer(() => !stopped())(gaugeFalls(flat === undefined ? world : { ...world, ground: (x, y) => [...world.ground(x, y), flat] }, { drop, high, stair: set.stair ?? high, ball: set.ball, reach: set.reach ?? REACH, all: set.all }));
  return solved && { set, site, solved };
}

/** 가장자리가 있는 층마다. 계단의 것은 그 계단이 든 층이다 */
export function fallPlans({ site, solved }: FallsFound): FallPlan[] {
  const { world, floorOf } = site;
  const by = new Map<string, FallPlan>();
  const own = world.tops.map((t) => floorOf(t.stair ?? t.id));
  solved?.runs.forEach((r, i) => ((f) => (by.get(f?.key ?? '') ?? by.set(f?.key ?? '', { floor: f, runs: [], rims: [], stands: [] }).get(f?.key ?? '')!).runs.push(i))(own[r.top]!));
  const plans = [...by.values()].sort((a, b) => (a.floor?.z ?? Infinity) - (b.floor?.z ?? Infinity) || (a.floor?.name ?? '').localeCompare(b.floor?.name ?? ''));
  for (const p of plans) {
    const tops = world.tops.filter((t, i) => t.walk && (own[i]?.key ?? '') === (p.floor?.key ?? ''));
    p.rims = tops.map((t) => t.top.bare);
    const levels = tops.filter((t) => t.stair === undefined).map((t) => t.top.z);
    const box = tops.reduce<Box>((m, t) => [Math.min(m[0], t.top.box[0]), Math.min(m[1], t.top.box[1]), Math.max(m[2], t.top.box[2]), Math.max(m[3], t.top.box[3])], [Infinity, Infinity, -Infinity, -Infinity]);
    for (const { el, kind } of world.bodies) {
      const b = el.bbox!;
      if (kind !== 'guard' || !/^Ifc(Wall|Railing|Column|CurtainWall|Plate|Member)/.test(el.layer) || b[0]! > box[2] || b[3]! < box[0] || b[1]! > box[3] || b[4]! < box[1] || !levels.some((z) => b[2]! < z + 0.5 && b[5]! > z + 0.3)) continue;
      p.stands.push({ segs: shadowOf(el), rail: !/^Ifc(Wall|Column)/.test(el.layer) });
    }
  }
  return plans;
}
