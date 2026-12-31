/**
 * 설비와 기구 앞에 비워 둘 자리(121차): 규칙에 걸린 설비와 기구를 모으고, 앞을 정하고, 비워 둘 상자에 들어온 것을 찾는다(순수 — DOM 없음). 셈은 spacegauge.ts, 둘레의 것은 surround.ts, 규칙은 spacebook.ts, 표와 그림은 spacesheet.ts.
 *
 * - 무엇에: 규칙의 말이 클래스 · 종류 · 형식 · 이름에 든 요소다. 관 · 벽 · 바닥 · 보는 이름이 맞아도 넣지 않고 그 수를 말한다(「분전반 전선관」). 화면에서 고른 것은 가리지 않는다. 묶음과 그 부품이 함께 걸리면 묶음만 본다. 같은 자리에 두 번 적은 것은 한 번만 본다
 * - 막는 것: 기구를 이루는 부품과 같은 자리에 두 번 적은 것을 뺀 모든 요소(보이는 겹친 파일까지. 숨기기 · 격리와 상관없다). 기구에 끝이 닿은 관(20 mm)과 그 보온은 막는 것이 아니고, 그 수를 말한다. 앞을 가로질러 지나는 관은 기구에 스쳐도 막는 것이다
 * - 기구가 붙은 벽이 기구의 옆에서 앞면보다 100 mm까지 나온 것(묻힌 분전반의 둘레)은 막는 것으로 보지 않는다. 기구의 폭 안과 그보다 깊은 것은 막는 것이다
 * - 높이는 기구의 앞 0.1 m의 바닥(깐 마감까지)에서 잰다. 그 바닥에서 30 mm까지의 턱은 막는 것이 아니다. 바닥을 찾지 못하면(층의 높이보다 1 m 넘게 밑의 것은 아래층의 바닥이다) 층의 높이에서 재고 설 바닥이 없다고 한다. 바닥에서 시작하는 자리의 셋에 하나 넘게가 300 mm보다 깊이 꺼졌을 때도 그렇다
 * - 문은 닫힌 문짝을 막는 것으로 보고, 열리며 쓰는 부채꼴은 따로 적는다. 여는 쪽이 적혀 있지 않은 여닫이는 네 쪽 가운데 하나라도 닿으면 모른다고 적는다
 * - 형상이 없는 벽이 있는 층에서는 걸린 것이 없어도 비었다고 하지 않는다
 * - 파일에 적힌 빈 자리(122차 — 형상의 Clearance): 규칙이 없어도 본다. 그 입체와 다른 요소의 몸이 겹쳤는지는 간섭 찾기의 셈(clash.ts overlapOf)이고, 들어온 만큼은 그 깊이다. 빈 자리끼리 겹치는 것은 명세가 된다고 하므로 말하지 않는다.
 *   막는 것으로 보지 않는 것(기구의 부품 · 끝이 닿은 관 · 빼는 말 · 닫힌 문짝)은 규칙과 같다. 넣은 규칙의 줄과 합치지 않고 따로 적는다
 * - 결정(2026-12-28): 20 mm · 100 mm · 30 mm · 300 mm · 1 m는 스스로 정했다
 * - 일의 양: 기구 × 규칙마다 그 둘레의 삼각형의 수
 */
import type { ClearShape, ExpressId, StandAxes, StandFact } from '../contracts';
import type { Mesh3d } from 'opencad-viewer3d';
import { namedIn } from './checkbook';
import { LEAST, overlapOf } from './clash';
import { type Shape, shapeOf, trianglesOf } from './clashgeom';
import type { Counted, CutHost } from './cutjobs';
import { LEAVES, SHIFTS } from './doorswing';
import { pacer } from './dxf';
import type { JoineryFloor } from './joinery';
import { drawnId, fileOf, ownId, type Paced } from './plancut';
import { Seats, type Box } from './shelf';
import type { SpaceSet } from './spacebook';
import { bodyOf, boundsOf, byWall, cornersOf, faceNear, frontOf, meetOf, nearest, sizeOf, leansOn, touchedOf, zoneAt, zoneOver, type FrontKnown, type P2, type P3, type SpaceBody, type SpaceZone } from './spacegauge';
import { plumb, roleOf, type Surround, type Thing } from './surround';
import { doorOf, type Door } from './walkjobs';

/** 여닫는 문 하나 */
interface SpaceDoor extends Door {
  /** 짝마다 [경첩이 왼쪽(0)인지, 양쪽으로 열리는지, 짝의 폭]. 여는 쪽을 모르면 없다 */
  leaves: readonly (readonly [0 | 1, boolean, number])[] | null;
}
/** 한 번 모아 두고 규칙을 바꿔도 다시 쓰는 것 */
export interface SpaceSite {
  around: Surround;
  /** 모든 요소의 형식과 종류의 이름들과, 덮개가 덮은 것들 */
  facts: ReadonlyMap<ExpressId, StandFact>;
  doors: readonly SpaceDoor[];
  /** 물은 틀의 축. 아직 묻지 않았으면 없고, 풀지 못했으면 null */
  axes: Map<ExpressId, StandAxes | null>;
  /** 요소마다 한 번만 재는 것 */
  gauged: Map<ExpressId, Gauged | null>;
  ask(ids: readonly ExpressId[]): Promise<void>;
  /** 파일에 적힌 빈 자리(122차). 만들지 못한 것은 null */
  clears: ReadonlyMap<ExpressId, Clear | null>;
  /** 해석이 멈춘 겹친 파일들 */
  mute: readonly string[];
}
/** 적힌 비워 둘 입체: 삼각형마다 아홉 수(장면 m)와 상자. shape는 처음 견줄 때 만든다 */
export interface Clear {
  meshes: readonly Mesh3d[];
  P: Float64Array;
  box: [number, number, number, number, number, number];
  shape?: Shape;
}
interface Gauged {
  own: ReadonlySet<ExpressId>;
  things: readonly Thing[];
  body: SpaceBody;
  touched: boolean[];
  /** 틀의 가로 두 축(평면). 없으면 배치 축을 쓸 수 없다 */
  frame: { x: P2; y: P2 } | null;
}
export interface SpaceItem extends Omit<Gauged, 'frame'> {
  id: ExpressId;
  name: string;
  cls: string;
  floor: JoineryFloor | null;
  front: FrontKnown;
  /** 걸린 규칙들(rules의 차례) */
  rules: number[];
}
export interface SpaceHit {
  id: ExpressId;
  name: string;
  cls: string;
  /** 막는 것 · 문이 열리며 쓰는 것 · 여는 쪽을 모르는 문 · 다른 기구의 빈 자리 */
  kind: 'body' | 'swing' | 'maybe' | 'zone';
  /** 기구의 면에서 그것까지(m)와, 비워 둘 깊이에 들어온 만큼. 적힌 빈 자리에서는 들어온 만큼만 안다(left는 -1) */
  left: number;
  into: number;
  at: P3;
}
export type SpaceState = 'blocked' | 'pit' | 'swing' | 'front' | 'blind' | 'free';
/** 기구 하나의 한쪽 */
export interface SpaceRow {
  item: number;
  /** rules의 차례. 파일에 적힌 빈 자리면 -1이고 그 입체가 clear다 */
  rule: number;
  clear?: Clear;
  /** faces의 차례(앞 · 뒤 · 옆). 위와 아래와 앞을 모르는 것은 -1 */
  face: number;
  zone: SpaceZone | null;
  state: SpaceState;
  hits: SpaceHit[];
  /** 막는 것까지 남은 깊이. 막는 것이 없으면 넣은 깊이 */
  left: number;
  /** 지나가지만 막는 것으로 보지 않은 것: 이어진 관, 빼는 말, 닫힌 문짝 */
  tied: number;
  skipped: string[];
  /** 바닥을 찾지 못해 층의 높이나 기구의 밑에서 쟀다 */
  unfloored?: true;
}
export interface SpacesFound {
  site: SpaceSite;
  set: SpaceSet;
  items: SpaceItem[];
  rows: SpaceRow[];
  /** 규칙마다 걸린 기구의 수 */
  counts: number[];
  /** 이름이 맞지만 관이나 벽이나 바닥이라 넣지 않은 것, 형상이 없는 것(이름), 같은 자리에 두 번 적은 것 */
  runs: number;
  bare: { id: ExpressId; name: string }[];
  twins: number;
  /** 적힌 빈 자리의 수, 그 입체를 만들지 못한 것(이름), 형식에만 적혀 보지 않은 것 */
  told: number;
  lame: string[];
  typed: number;
}
export interface SpacePicks {
  items: ReadonlySet<ExpressId>;
  /** 사람이 고른 앞(faces의 차례) */
  fronts: ReadonlyMap<ExpressId, number>;
}

const TIED = 0.02;
const RECESS = 0.1;
const RISE = 0.03;
const PIT = 0.3;
const LOWER = 1;
const SAME = 1e-3;
const DEEP = 5;

/** 모은다. 그만두었거나 처음 연 파일의 해석이 멈췄으면 null */
export async function spaceSite(host: CutHost, stopped: () => boolean, counted: Counted): Promise<SpaceSite | null> {
  const around = await counted.around(stopped);
  const joinery = around && (await counted.joinery(stopped));
  if (!around || !joinery || stopped()) return null;
  const over = host.over?.names.length ? host.over : undefined;
  type Asked = Pick<CutHost['client'], 'query'>;
  const files = [host.client as Asked, ...(over?.piercing(host.index.shift) ?? []).map((f) => f.client as unknown as Asked)];
  const lists = await Promise.all(files.map((c) => c.query<StandFact[]>({ q: 'stands' }).catch(() => null)));
  if (!lists[0] || stopped()) return null;
  const facts = new Map(lists.flatMap((l, f) => (l ?? []).map((x) => [drawnId(f, x.id), { ...x, id: drawnId(f, x.id), ...(x.hosts ? { hosts: x.hosts.map((h) => drawnId(f, h)) } : {}), ...(x.joins ? { joins: x.joins.map((h) => drawnId(f, h)) } : {}) }] as const)));
  const doors = [...joinery.survey.of].flatMap(([id, { kind, one }]): SpaceDoor[] => {
    const at = kind.door ? doorOf(id, kind.mark, one) : null;
    if (!at) return [];
    const { operation, split } = one.said;
    // 미닫이 · 접이 · 셔터 · 회전문은 문짝이 여는 부채꼴이 없다
    if (SHIFTS[operation] || at.roll || /REVOLV|SLID|FOLD|LIFT|ROLL/.test(operation)) return [];
    const [w, first] = [2 * at.half, split > 0 && split < 1 ? split : 0.5];
    return [{ ...at, leaves: LEAVES[operation]?.map(([hinge, half, both]) => [hinge, both, half ? w * (hinge ? 1 - first : first) : w] as const) ?? null }];
  });
  const axes = new Map<ExpressId, StandAxes | null>();
  const clears = new Map<ExpressId, Clear | null>();
  await Promise.all(files.map(async (c, f) => {
    const own = (lists[f] ?? []).filter((x) => x.clear === 'own').map((x) => x.id);
    if (!own.length) return;
    const got = await c.query<ClearShape[]>({ q: 'stands', ids: Uint32Array.from(own), clear: true }).catch(() => null);
    const t = f ? over!.turns[f - 1]! : undefined;
    // 겹친 파일의 것은 맞춘 자리로
    const matrix = t && Float64Array.from([t.c, t.s, 0, 0, 0 - t.s, t.c, 0, 0, 0, 0, 1, 0, ...t.at, 1]);
    own.forEach((id, i) => {
      const meshes = (got?.[i]?.parts ?? []).map(({ origin, positions, closed }, k): Mesh3d => ({ id: `clear ${id} ${k}`, positions, origin, closed, color: [0, 0, 0, 1], ...(matrix ? { matrix } : {}) }));
      const lists = meshes.map((m) => drained(trianglesOf(m)));
      const P = new Float64Array(lists.reduce((n, l) => n + l.length, 0));
      lists.reduce((o, l) => (P.set(l, o), o + l.length), 0);
      const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity] as Clear['box'];
      P.forEach((v, k) => ((box[k % 3] = Math.min(box[k % 3]!, v)), (box[3 + (k % 3)] = Math.max(box[3 + (k % 3)]!, v))));
      clears.set(drawnId(f, id), P.length ? { meshes, P, box } : null);
    });
  }));
  if (stopped()) return null;
  return {
    around, facts, doors, axes, clears, gauged: new Map(), mute: [...new Set([...around.mute, ...joinery.mute, ...(over ? over.names.filter((_, i) => !lists[i + 1]) : [])])],
    ask: async (ids) => {
      const lack = ids.filter((id) => !axes.has(id));
      await Promise.all(files.map(async (c, f) => {
        const own = lack.filter((id) => fileOf(id) === f);
        const got = own.length ? await c.query<(StandAxes | null)[]>({ q: 'stands', ids: Uint32Array.from(own, ownId) }).catch(() => null) : [];
        const t = f ? over!.turns[f - 1]! : { c: 1, s: 0 };
        own.forEach((id, i) => axes.set(id, ((a) => a && { ...a, axes: a.axes.map(([x, y, z]) => [t.c * x - t.s * y, t.s * x + t.c * y, z]) as StandAxes['axes'] })(got?.[i] ?? null)));
      }));
    },
  };
}

const drained = <T>(steps: Generator<void, T>): T => {
  let s = steps.next();
  while (!s.done) s = steps.next();
  return s.value;
};
/** 평면의 고리를 z0에서 z1까지 세운 입체 */
function prism(ring: readonly P2[], z0: number, z1: number): Shape {
  const l = sizeOf(ring) && ring.reduce((s, p, i) => ((q) => s + p[0] * q[1] - q[0] * p[1])(ring[(i + 1) % ring.length]!), 0) < 0 ? [...ring].reverse() : ring;
  const [o] = l;
  const at = (p: Readonly<P2>, z: number): number[] => [p[0] - o![0], p[1] - o![1], z - z0];
  const out: number[] = [];
  l.forEach((p, i) => {
    const q = l[(i + 1) % l.length]!;
    out.push(...at(p, z0), ...at(q, z0), ...at(q, z1), ...at(p, z0), ...at(q, z1), ...at(p, z1));
    if (i > 0 && i + 1 < l.length) out.push(...at(o!, z0), ...at(q, z0), ...at(p, z0), ...at(o!, z1), ...at(p, z1), ...at(q, z1));
  });
  return drained(shapeOf([{ id: 'swing', positions: Float32Array.from(out), origin: [o![0], o![1], z0], closed: true, color: [0, 0, 0, 1] }]));
}
/** 문짝이 쓰는 부채꼴들(평면). 여는 쪽을 모르면 네 쪽 모두 */
function sweeps({ c, u, n, half, deep, leaves }: SpaceDoor): P2[][] {
  const sector = (hinge: 0 | 1, way: 1 | -1, long: number): P2[] => {
    const s = hinge ? half : 0 - half;
    const o: P2 = [c[0] + u[0] * s + n[0] * deep * way, c[1] + u[1] * s + n[1] * deep * way];
    const shut = hinge ? -1 : 1;
    // 부채꼴을 품는 다각형: 부채꼴보다 작게 보지 않는다
    const r = long / Math.cos(Math.PI / 32);
    return [o, ...Array.from({ length: 9 }, (_, i): P2 => ((a) => [o[0] + shut * u[0] * Math.cos(a) * r + n[0] * way * Math.sin(a) * r, o[1] + shut * u[1] * Math.cos(a) * r + n[1] * way * Math.sin(a) * r])((i * Math.PI) / 16))];
  };
  return leaves ? leaves.flatMap(([hinge, both, long]) => (both ? [1, -1] as const : [1] as const).map((way) => sector(hinge, way, long))) : ([0, 1] as const).flatMap((hinge) => ([1, -1] as const).map((way) => sector(hinge, way, 2 * half)));
}

/** 규칙의 말(whats — 비었으면 고른 것)에 걸린 것들과 그 규칙의 차례. 묶음과 부품이 함께 걸리면 묶음만. 관 · 벽 · 바닥 · 보는 이름이 맞아도 넣지 않고 수만 준다 */
export function namedBy({ around, facts }: Pick<SpaceSite, 'around' | 'facts'>, whats: readonly string[], picked: ReadonlySet<ExpressId>): { found: Map<ExpressId, number[]>; runs: number } {
  const found = new Map<ExpressId, number[]>();
  const runs = new Set<ExpressId>();
  for (const [id, { words }] of facts) {
    const { name, cls } = around.whom(id);
    const text = [name, cls, ...words].join(' ');
    const named = whats.flatMap((w, i) => (w && namedIn(w, text) ? [i] : []));
    const chosen = picked.has(id) ? whats.flatMap((w, i) => (w ? [] : [i])) : [];
    const plain = ['floor', 'wall', 'beam', 'run', 'ceiling'].includes(roleOf(cls) ?? '');
    if (plain && named.length) runs.add(id);
    const own = [...new Set([...(plain ? [] : named), ...chosen])].sort((a, b) => a - b);
    if (own.length) found.set(id, own);
  }
  for (const [id, own] of [...found]) {
    const [t, n] = around.nodeOf(id);
    for (let k = n < 0 ? -1 : t.t.parent[n]!; k >= 0; k = t.t.parent[k]!) {
      const up = found.get(drawnId(fileOf(id), t.t.ids[k]!));
      if (up) for (const r of up) if (own.includes(r)) own.splice(own.indexOf(r), 1);
    }
    if (!own.length) found.delete(id);
  }
  return { found, runs: runs.size };
}
const level = (v: readonly number[]): boolean => Math.abs(v[2]!) < 0.1;
const flat = (v: readonly number[]): P2 => ((l) => [v[0]! / l, v[1]! / l])(Math.hypot(v[0]!, v[1]!));

/** 규칙에 걸린 것마다 앞을 정하고 빈 자리를 본다. 그만두었으면 null */
export async function spacesOf(site: SpaceSite, set: SpaceSet, picks: SpacePicks, stopped: () => boolean): Promise<SpacesFound | null> {
  const { around, facts, axes, gauged } = site;
  const rules = set.rules ?? [];
  const { found, runs } = namedBy(site, rules.map((r) => r.what), picks.items);
  // 빈 자리가 적힌 것은 규칙에 걸리지 않아도 본다
  for (const [id, clear] of site.clears) if (clear && !found.has(id)) found.set(id, []);
  await site.ask([...found.keys()]);
  if (stopped()) return null;
  const byId = new Map<ExpressId, Thing[]>();
  for (const t of around.things) byId.get(t.id)?.push(t) ?? byId.set(t.id, [t]);

  const gauge = (id: ExpressId): Gauged | null => {
    const own = around.partsOf(id);
    const things = [...own].flatMap((p) => byId.get(p) ?? []);
    if (!things.length) return null;
    const sides = (axes.get(id)?.axes ?? []).filter(level).slice(0, 2).map(flat);
    // 두 축이 서로 곧지 않으면(전단) 쓰지 않는다
    const frame = sides.length === 2 && Math.abs(sides[0]![0] * sides[1]![0] + sides[0]![1] * sides[1]![1]) < 0.02 ? { x: sides[0]!, y: sides[1]! } : null;
    const body = bodyOf(things.map((t) => around.soup(t)), frame);
    if (!body) return null;
    const box = [0, 1, 2, 3, 4, 5].map((k) => things.reduce((m, t) => (k < 3 ? Math.min : Math.max)(m, t.box[k]!), k < 3 ? Infinity : -Infinity) + (k < 3 ? -0.1 : 0.1)) as [number, number, number, number, number, number];
    const walls = around.at(box).filter((t) => !own.has(t.id) && (t.role === 'wall' || /^IfcCovering$/.test(t.cls)));
    return { own, things, body, frame, touched: touchedOf(body, walls.map((t) => around.soup(t))) };
  };
  const bare: SpacesFound['bare'] = [];
  const all: (SpaceItem & { frame: Gauged['frame'] })[] = [];
  let twins = 0;
  const work = function* (): Paced<SpacesFound> {
    const boxes: { box: number[]; cls: string }[] = [];
    for (const [id, own] of found) {
      yield;
      if (!gauged.has(id)) gauged.set(id, gauge(id));
      const clear = site.clears.get(id);
      const shaped = gauged.get(id);
      // 빈 자리만 있고 몸이 없는 것(빈 자리만 적은 가상 요소)은 그 입체의 상자를 기구로 본다
      const g = shaped ?? (clear ? { own: around.partsOf(id), things: [], body: bodyOf([clear.P], null)!, touched: [false, false, false, false], frame: null } : null);
      const { name, cls } = around.whom(id);
      const label = name || facts.get(id)?.words[0] || cls;
      if (!shaped && own.length) bare.push({ id, name: label });
      if (!g) continue;
      const box = shaped ? [0, 1, 2, 3, 4, 5].map((k) => g.things.reduce((m, t) => (k < 3 ? Math.min : Math.max)(m, t.box[k]!), k < 3 ? Infinity : -Infinity)) : [...clear!.box];
      if (boxes.some((b) => b.cls === cls && b.box.every((v, k) => Math.abs(v - box[k]!) <= SAME))) {
        twins++;
        continue;
      }
      boxes.push({ box, cls });
      all.push({ ...g, id, name: label, cls, floor: around.floorOf(id), front: { side: -1 }, rules: shaped ? own : [] });
    }
    // 같은 형식의 다른 것들이 벽에 붙은 꼴에서 배운 앞(틀의 축에서 본 방향)
    const kinds = new Map<string, { item: number; way: P2 }[]>();
    const keyOf = (i: SpaceItem): string => ((k) => (k ? `${fileOf(i.id)} ${k}` : ''))(axes.get(i.id)?.kind);
    all.forEach((item, i) => {
      const side = byWall(item.touched);
      const key = keyOf(item);
      if (side < 0 || !key || !item.frame) return;
      const { d } = item.body.faces[side]!;
      const { x, y } = item.frame;
      const way: P2 = [d[0] * x[0] + d[1] * x[1], d[0] * y[0] + d[1] * y[1]];
      kinds.get(key)?.push({ item: i, way }) ?? kinds.set(key, [{ item: i, way }]);
    });
    const axisOf = (item: SpaceItem & { frame: Gauged['frame'] }, i: number): number => {
      const { frame } = item;
      if (!frame) return -1;
      let way: P2 | undefined;
      if (set.axis) way = ({ '+x': [1, 0], '-x': [-1, 0], '+y': [0, 1], '-y': [0, -1] } as const)[set.axis] as unknown as P2;
      else {
        const others = (kinds.get(keyOf(item)) ?? []).filter((k) => k.item !== i);
        const [one] = others;
        way = one && others.every((o) => o.way[0] * one.way[0] + o.way[1] * one.way[1] > 0.9962) ? one.way : undefined;
      }
      return way ? faceNear(item.body.faces, [frame.x[0] * way[0] + frame.y[0] * way[1], frame.x[1] * way[0] + frame.y[1] * way[1]]) : -1;
    };
    all.forEach((item, i) => void (item.front = frontOf(item.touched, axisOf(item, i), picks.fronts.get(item.id) ?? -1)));

    const blind = new Set(around.blind.map((b) => b.floor?.key ?? ''));
    const doorSeats = new Seats(site.doors.map((d): Box => ((r) => [d.c[0] - r, d.c[1] - r, d.c[0] + r, d.c[1] + r])(3 * d.half + d.deep)));
    const rows: SpaceRow[] = [];
    for (const [i, item] of all.entries()) for (const rule of item.rules) {
      const { side, deep, wide, high } = rules[rule]!;
      const { faces, lo, hi } = item.body;
      const blank: SpaceRow = { item: i, rule, face: -1, zone: null, state: 'front', hits: [], left: deep, tied: 0, skipped: [] };
      if (side === 'top' || side === 'bottom') {
        yield;
        rows.push(look(item, blank, zoneOver(item.body, side === 'top', deep, wide), null));
        continue;
      }
      const { side: front } = item.front;
      if (front < 0) {
        rows.push(blank);
        continue;
      }
      for (const face of side === 'front' ? [front] : side === 'back' ? [(front + 2) % 4] : [(front + 1) % 4, (front + 3) % 4]) {
        yield;
        const f = faces[face]!;
        const toe = Math.min(0.1, deep / 2);
        const mid = (f.from + f.to) / 2 + 2.3e-4;
        const at = (a: number, b: number): P2 => [f.d[0] * (f.at + a) + f.u[0] * b, f.d[1] * (f.at + a) + f.u[1] * b];
        const ground = [at(toe, mid), at(-0.02, mid)].map((p) => floorUnder(p, hi)).find((z) => z !== undefined);
        // 아래층의 바닥은 이 기구 앞의 바닥이 아니다
        const base = ground !== undefined && item.floor && ground < item.floor.z - LOWER ? undefined : ground;
        const from = base ?? (item.floor && item.floor.z < hi ? item.floor.z : lo);
        const range: [number, number] = high ? [from + high[0], from + high[1]] : hi > from + 0.05 ? [from, hi] : [lo, Math.max(hi, lo + 0.05)];
        const got = look(item, { ...blank, face, ...(base === undefined ? { unfloored: true as const } : {}) }, zoneAt(f, deep, wide, range), from);
        // 설 바닥이 있는지: 바닥에서 시작하는 자리만
        if (base === undefined && got.state !== 'blocked') got.state = 'pit';
        else if (base !== undefined && range[0] <= base + 0.1 && got.state !== 'blocked') {
          const half = (wide ?? f.to - f.from) / 2;
          let gone = 0;
          for (const a of [0.15, 0.5, 0.85]) for (const b of [-0.7, 0, 0.7]) ((z) => (z === undefined || z < base - PIT) && gone++)(floorUnder(at(deep * a, mid + half * b), base + 0.1));
          if (gone > 3) got.state = 'pit';
        }
        rows.push(got);
      }
    }
    // 파일에 적힌 빈 자리
    const shapes = new Map<Thing, Shape>();
    for (const [i, item] of all.entries()) {
      const clear = site.clears.get(item.id);
      if (!clear) continue;
      yield;
      rows.push(yield* within(item, { item: i, rule: -1, clear, face: -1, zone: null, state: 'free', hits: [], left: 0, tied: 0, skipped: [] }, clear, shapes));
    }
    // 두 기구의 빈 자리끼리
    if (set.pairs) {
      const quads = rows.map((r) => (r.zone && !r.zone.d[2] ? cornersOf(r.zone) : null));
      const ringOf = (c: P3[]): P2[] => [c[0]!, c[1]!, c[5]!, c[4]!].map((p): P2 => [p[0], p[1]]);
      const seats = new Seats(quads.map((c): Box => (c ? ((b) => [b[0], b[1], b[3], b[4]] as Box)(boundsOf(rows[quads.indexOf(c)]!.zone!)) : [0, 0, 0, 0])));
      for (const [k, r] of rows.entries()) {
        const mine = quads[k];
        if (!mine) continue;
        yield;
        const b = boundsOf(r.zone!);
        for (const j of seats.at([b[0], b[1], b[3], b[4]])) {
          const other = quads[j];
          if (!other || rows[j]!.item === r.item || Math.min(mine[2]![2], other[2]![2]) - Math.max(mine[0]![2], other[0]![2]) < SAME) continue;
          const met = meetOf(ringOf(mine), ringOf(other));
          if (sizeOf(met) < 1e-4) continue;
          const whom = all[rows[j]!.item]!;
          r.hits.push(reached(r, met, { id: whom.id, name: whom.name, cls: whom.cls, kind: 'zone' }));
        }
      }
    }
    return { site, set, items: all.map(({ frame: _, ...item }) => item), rows, counts: rules.map((_, r) => all.filter((x) => x.rules.includes(r)).length), runs, bare, twins, told: rows.filter((r) => r.clear).length, lame: [...site.clears].flatMap(([id, c]) => (c ? [] : [around.whom(id).name || facts.get(id)?.words[0] || around.whom(id).cls])), typed: [...facts.values()].filter((x) => x.clear === 'type').length };

    /** 평면의 고리가 상자에 들어온 만큼 */
    function reached({ zone }: SpaceRow, ring: readonly P2[], whom: Pick<SpaceHit, 'id' | 'name' | 'cls' | 'kind'>): SpaceHit {
      const z = zone!;
      const far = (p: P2): number => (p[0] - z.o[0]) * z.d[0] + (p[1] - z.o[1]) * z.d[1];
      const p = ring.reduce((m, x) => (far(x) < far(m) ? x : m));
      const left = Math.min(z.deep, Math.max(0, far(p)));
      return { ...whom, left, into: z.deep - left, at: [p[0], p[1], z.o[2]] };
    }
    /** 점의 밑에서 위(top)보다 낮은 가장 높은 바닥 */
    function floorUnder([x, y]: P2, top: number): number | undefined {
      let best: number | undefined;
      for (const t of around.at([x, y, top - DEEP, x, y, top])) if (t.role === 'floor') for (const z of plumb(around.local(t, [x, y, x, y]), x, y)) if (z < top - SAME && (best === undefined || z > best)) best = z;
      return best !== undefined && best > top - DEEP ? best : undefined;
    }
    /** 기구를 이루는 부품이거나 같은 자리에 두 번 적은 것 */
    function mine(item: SpaceItem, t: Thing): boolean {
      return item.own.has(t.id) || item.things.some((o) => o.cls === t.cls && [0, 1, 2, 3, 4, 5].every((k) => Math.abs(o.box[k]! - t.box[k]!) <= SAME));
    }
    /** 빈 자리에 든 것 t를 막는 것으로 볼지. 아니면 까닭을 줄에 적고 거짓 */
    function counts({ own, things, body: { faces, lo, hi } }: SpaceItem, row: SpaceRow, t: Thing): boolean {
      /** 관의 끝이 기구에 닿았는지: 곧은 관의 점은 두 끝에만 있다 */
      const tied = (o: Thing): boolean => {
        const P = around.soup(o);
        for (let k = 0; k + 2 < P.length; k += 3) if (P[k + 2]! > lo - TIED && P[k + 2]! < hi + TIED && faces.every((s) => s.d[0] * P[k]! + s.d[1] * P[k + 1]! < s.at + TIED)) return true;
        return false;
      };
      const { name, cls } = around.whom(t.of);
      const words = [name, cls, ...(facts.get(t.of)?.words ?? [])].join(' ');
      if (namedIn(set.skip, words) || (t.role === 'door' && set.shut)) {
        if (!row.skipped.includes(name || cls)) row.skipped.push(name || cls);
        return false;
      }
      const hosts = facts.get(t.id)?.hosts;
      if (things.length && (t.role === 'run' ? tied(t) : !!hosts?.length && hosts.every((h) => own.has(h) || (byId.get(h) ?? []).some((x) => x.role === 'run' && tied(x))))) {
        row.tied++;
        return false;
      }
      return true;
    }
    /** 들어온 것을 부르는 이름: 부품이면 그것을 품은 것 */
    function blocker(item: SpaceItem, t: Thing): Pick<SpaceHit, 'id' | 'name' | 'cls'> {
      const id = t.of !== t.id ? t.of : around.wholeOf(t.id, (x) => around.partsOf(x).has(item.id));
      const w = around.whom(id);
      return { id, name: w.name || facts.get(id)?.words[0] || '', cls: w.cls };
    }
    /** 적힌 입체에 든 것들 */
    function* within(item: SpaceItem, row: SpaceRow, clear: Clear, shapes: Map<Thing, Shape>): Paced<SpaceRow> {
      const solid = (clear.shape ??= drained(shapeOf(clear.meshes)));
      const by = new Map<ExpressId, SpaceHit>();
      for (const t of around.at(clear.box)) {
        if (mine(item, t) || [0, 1, 2].some((k) => Math.min(t.box[k + 3]!, clear.box[k + 3]!) < Math.max(t.box[k]!, clear.box[k]!))) continue;
        yield;
        const other = shapes.get(t) ?? shapes.set(t, drained(shapeOf(t.el.meshes as readonly Mesh3d[]))).get(t)!;
        const met = drained(overlapOf(solid, other, false, !!facts.get(t.id)?.mep, LEAST));
        if (!met || !counts(item, row, t)) continue;
        const whom = blocker(item, t);
        const was = by.get(whom.id);
        if (!was || met.depth > was.into) by.set(whom.id, { ...whom, kind: 'body', left: -1, into: met.depth, at: met.at });
      }
      const hits = [...by.values()].sort((a, b) => b.into - a.into || a.id - b.id);
      const [x0, y0, z0, x1, y1, z1] = clear.box;
      for (const k of doorSeats.at([x0, y0, x1, y1])) {
        const door = site.doors[k]!;
        const { name, cls } = around.whom(door.id);
        if (item.own.has(door.id) || hits.some((h) => h.id === door.id) || Math.min(z1, door.top) - Math.max(z0, door.z) < SAME || namedIn(set.skip, [name, cls, ...(facts.get(door.id)?.words ?? [])].join(' '))) continue;
        yield;
        const met = sweeps(door).flatMap((s) => drained(overlapOf(solid, prism(s, door.z, door.top), false, false, LEAST)) ?? []).reduce<{ depth: number; at: P3 } | null>((m, x) => (m && m.depth >= x.depth ? m : x), null);
        if (met) hits.push({ id: door.id, name: name || door.mark, cls, kind: door.leaves ? 'swing' : 'maybe', left: -1, into: met.depth, at: met.at });
      }
      return { ...row, hits, state: hits.some((h) => h.kind === 'body') ? 'blocked' : hits.length ? 'swing' : blind.has(item.floor?.key ?? '') ? 'blind' : 'free' };
    }
    function look(item: SpaceItem, blank: SpaceRow, zone: SpaceZone, floor: number | null): SpaceRow {
      const row: SpaceRow = { ...blank, zone };
      const f = row.face < 0 ? null : item.body.faces[row.face]!;
      const half = f ? (f.to - f.from) / 2 : zone.hu;
      const by = new Map<ExpressId, SpaceHit>();
      const bounds = boundsOf(zone);
      const plan: Box = [bounds[0], bounds[1], bounds[3], bounds[4]];
      for (const t of around.at(bounds)) {
        if (mine(item, t)) continue;
        // 바닥은 낮은 턱을 뺀 높이에서만
        const low = zone.o[2] - zone.hv;
        const cut = t.role === 'floor' && floor !== null && !zone.d[2] && low < floor + RISE ? ((hv) => ({ ...zone, o: [zone.o[0], zone.o[1], floor + RISE + hv] as P3, hv }))((zone.o[2] + zone.hv - floor - RISE) / 2) : zone;
        if (!(cut.hv > 0)) continue;
        const P = around.local(t, plan);
        // 기구가 붙은 벽이 옆에서 조금 나온 것. 그보다 앞까지 이어진 벽은 처음부터 막은 것이다
        const broad = t.role === 'wall' && f && zone.hu > half + SAME;
        const leans = broad && leansOn(item.body, around.soup(t));
        const parts = broad ? [nearest(P, cut, [0 - half, half]), ...([[0 - zone.hu, 0 - half], [half, zone.hu]] as const).map((side) => ((x) => (x && (x.deep <= RECESS || !leans) ? nearest(P, cut, side) : x))(nearest(P, cut, side, leans ? RECESS : 0)))] : [nearest(P, cut)];
        const met = parts.reduce((m, x) => (x && (!m || x.deep < m.deep) ? x : m), null);
        if (!met || !counts(item, row, t)) continue;
        const whom = blocker(item, t);
        const was = by.get(whom.id);
        if (!was || met.deep < was.left) by.set(whom.id, { ...whom, kind: 'body', left: met.deep, into: zone.deep - met.deep, at: met.at });
      }
      const hits = [...by.values()].sort((a, b) => a.left - b.left || a.id - b.id);
      // 문이 열리며 쓰는 자리
      if (!zone.d[2]) {
        const b = boundsOf(zone);
        const ring = ((c) => [c[0]!, c[1]!, c[5]!, c[4]!].map((p): P2 => [p[0], p[1]]))(cornersOf(zone));
        for (const k of doorSeats.at([b[0], b[1], b[3], b[4]])) {
          const door = site.doors[k]!;
          if (item.own.has(door.id) || Math.min(b[5], door.top) - Math.max(b[2], door.z) < SAME) continue;
          const met = sweeps(door).map((s) => meetOf(ring, s)).filter((r) => sizeOf(r) > 1e-4);
          if (!met.length) continue;
          const { name, cls } = around.whom(door.id);
          if (namedIn(set.skip, [name, cls, ...(facts.get(door.id)?.words ?? [])].join(' '))) continue;
          hits.push(reached(row, met.flat(), { id: door.id, name: name || door.mark, cls, kind: door.leaves ? 'swing' : 'maybe' }));
        }
      }
      const block = hits.find((h) => h.kind === 'body');
      const state: SpaceState = block ? 'blocked' : hits.length ? 'swing' : blind.has(item.floor?.key ?? '') ? 'blind' : 'free';
      return { ...row, hits, state, left: block?.left ?? zone.deep };
    }
  };
  return pacer(() => !stopped())(work());
}
