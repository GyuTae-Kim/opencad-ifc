/**
 * 배수관의 물매와 고이는 자리(120차)에 쓸 관과 이음을 모은다(순수 — DOM 없음). 관의 두 끝 · 지름 · 두께 · 포트 · 닿은 이음쇠는 설비 물량표(servicejobs.ts)가 읽은 것을 그대로 쓴다. 셈은 draingauge.ts, 넣은 값은 drainbook.ts, 표와 그림은 drainsheet.ts.
 *
 * - 관: 배관(IfcPipeSegment, 갈래를 모르는 IfcFlowSegment) 가운데 두 끝을 잰 것. 굽은 관은 속의 물매를 알 수 없어 이음으로 보고 그 수를 말한다. 두 끝도 이음도 아닌 것(형상이 없거나 재지 못한 것)도 수를 말한다
 * - 이음: 이음쇠 · 밸브 · 맨홀과 집수정(IfcDistributionChamberElement)에 닿은 관의 끝들. 포트로 이어졌거나, 끝의 앞 20 mm 안에 이음쇠의 면이 있는 것이다. 서로 맞댄 이음쇠는 하나로 본다
 * - 볼 관은 계통으로 고른다. 이음쇠는 계통이 달라도 이음으로 본다: 계통을 관에만 적은 파일이 많다
 * - 기구(배수구 · 변기 · 장비)에 포트로 이어진 끝은 나가는 끝으로 보지 않는다
 * - 적힌 흐르는 쪽(121차): 포트가 관의 어느 끝인지는 놓인 자리로 보고, 자리가 없거나 두 포트를 한 자리에 적었으면 그 포트로 이어진 요소가 닿은 끝으로 본다. 둘이 다르거나 관의 가운데에 붙은 포트는 쓰지 않는다. 포트들이 서로 다른 쪽을 말하면 쪽을 정하지 않고 그렇다고 한다
 * - 일의 양: 설비를 읽는 일과, 이음쇠마다 그 곁의 관의 끝의 수
 */
import type { ExpressId } from '../contracts';
import { namedIn } from './checkbook';
import { floorsBy, type CutHost } from './cutjobs';
import { type DrainLeast, type DrainSet, type DrainWhy, leastFor, whyDrain } from './drainbook';
import { type DrainEnd, type DrainJoint, type DrainPipe, type DrainsSolved, gaugeDrains, JOIN, type V3 } from './draingauge';
import { type LowsFound } from './drainlow';
import { soup } from './ductgauge';
import { pacer } from './dxf';
import type { JoineryFloor } from './joinery';
import type { Segs } from './planarea';
import { shadowOf } from './areajobs';
import { drawnId, fileOf, ownId, planElements, type Paced } from './plancut';
import { type One, type ServicesRead, servicesRead, touching, within } from './servicejobs';
import type { TreeModel } from './tree';

/** 볼 수 있는 관 하나 */
export interface DrainTube {
  id: ExpressId;
  name: string;
  /** 계통의 이름(여럿이면 +로 이은 것). 적히지 않았으면 빈 글 */
  system: string;
  uses: readonly string[];
  floor: JoineryFloor | null;
  pipe: Omit<DrainPipe, 'group'>;
  /** 둥글면 지름, 아니면 높이. told면 파일에 적힌 호칭이다 */
  size: number;
  told: boolean;
  round: boolean;
  wide: number;
  words: string;
  /** 파일에 적힌 것(121차): 물이 가는 끝(odd면 포트들이 서로 다른 쪽을 말함, lost면 어느 끝의 포트인지 모름)과 물매. invert는 적힌 관저의 높이(m, 122차 — 어디에서 잰 어느 끝의 것인지 몰라 견주지 않는다) */
  said?: { to?: 0 | 1 | 'odd' | 'lost'; slope?: number; invert?: number };
}
/** 고를 계통 하나 */
export interface DrainSystem {
  name: string;
  count: number;
  long: number;
  why?: DrainWhy;
}
/** 한 번 모아 두고 값과 고르기를 바꿔도 다시 쓰는 것 */
export interface DrainFit {
  tubes: DrainTube[];
  systems: DrainSystem[];
  /** ids는 그 이음을 이루는 이음쇠들 */
  joints: readonly { ends: readonly { id: ExpressId; end: 0 | 1; gap: number }[]; by: 'port' | 'fitting'; ids: readonly ExpressId[] }[];
  fixed: readonly { id: ExpressId; end: 0 | 1 }[];
  /** 두 끝을 재지 못한 관과 굽은 관(계통마다) */
  mute: readonly { id: ExpressId; system: string; uses: readonly string[]; words: string; bent: boolean }[];
  floors: readonly JoineryFloor[];
  /** 그 층의 벽과 기둥을 위에서 본 둘레(평면의 바탕) */
  walls(floor: JoineryFloor | null): Segs[];
  /** 해석이 멈춘 겹친 파일들 */
  files: readonly string[];
  /** 보온과 이음쇠처럼 관에 딸린 것들: 관을 가리는 것으로 보지 않는다(121차) */
  tails: ReadonlySet<ExpressId>;
}
export interface DrainsFound {
  site: DrainFit;
  set: DrainSet;
  picked: ReadonlyMap<ExpressId, boolean>;
  /** 본 관들(solved의 차례)과 볼 계통들 */
  tubes: DrainTube[];
  systems: readonly string[];
  least: (DrainLeast | undefined)[];
  /** 빼는 말로 뺀 관, 두 끝을 재지 못한 관, 이음으로 본 굽은 관의 수 */
  skipped: number;
  mute: number;
  bent: number;
  solved: DrainsSolved | null;
  /** 바닥 위로 드러난 가는 관(121차 — drainlow.ts). 바닥과 벽을 읽지 못했으면 null이고, 찾지 않았으면 없다 */
  lows?: LowsFound | null;
}
const JOINS = /^Ifc(FlowController|FlowTreatmentDevice|Valve|FlowMeter|Filter|Interceptor|DistributionChamberElement)$/;
/** 끝에서 상자까지 */
const boxFar = (b: ArrayLike<number>, p: Readonly<V3>): number => Math.hypot(...[0, 1, 2].map((k) => Math.max(0, b[k]! - p[k]!, p[k]! - b[k + 3]!)));
const apart = (a: Readonly<V3>, b: Readonly<V3>): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const nearer = ({ ends }: Pick<DrainPipe, 'ends'>, far: (p: Readonly<V3>) => number): 0 | 1 => (far(ends[1]) < far(ends[0]) ? 1 : 0);

/** 끝의 앞에서 이음쇠의 면이 시작하는 데까지. 관의 굵기 안에 든 점이 없으면 상자까지 */
function gapTo(P: Float64Array, box: ArrayLike<number>, ends: DrainPipe['ends'], end: 0 | 1, reach: number): number {
  const [at, o] = [ends[end], ends[1 - end as 0 | 1]];
  const long = Math.hypot(at[0] - o[0], at[1] - o[1], at[2] - o[2]) || 1;
  const way = [0, 1, 2].map((k) => (at[k]! - o[k]!) / long);
  let best = Infinity;
  for (let i = 0; i < P.length; i += 3) {
    const d = [P[i]! - at[0], P[i + 1]! - at[1], P[i + 2]! - at[2]];
    const ahead = d[0]! * way[0]! + d[1]! * way[1]! + d[2]! * way[2]!;
    if (Math.sqrt(Math.max(0, d[0]! ** 2 + d[1]! ** 2 + d[2]! ** 2 - ahead * ahead)) <= 1.5 * reach) best = Math.min(best, ahead);
  }
  return best < Infinity ? Math.max(0, best) : boxFar(box, at);
}

/** 모은다. 처음 연 파일과 보이는 겹친 파일의 것이고 숨기기 · 격리와 상관없다. 그만두었거나 해석이 멈췄으면 null */
export async function drainSite(host: CutHost, stopped: () => boolean): Promise<DrainFit | null> {
  const read = await servicesRead(host, stopped);
  if (!read || stopped()) return null;
  return pacer(() => !stopped())(fitted(read, host));
}
function* fitted({ list, shapes, gone, mute: files }: ServicesRead, host: CutHost): Paced<DrainFit> {
  const over = host.over?.names.length ? host.over : undefined;
  const floorOf = floorsBy(host, over);
  const trees = [host.tree, ...(over ? over.piercing(host.index.shift).map((f) => f.tree as TreeModel) : [])];
  const nameOf = (id: ExpressId): string => ((t) => ((n) => (n >= 0 ? (t!.t.names[n] ?? '') : ''))(t?.nodeOf(ownId(id)) ?? -1))(trees[fileOf(id)]);
  const isTube = (o: One): boolean => o.fact.kind === 'pipe' || (o.fact.kind === 'flow' && /^IfcFlowSegment$/.test(o.fact.cls));
  const measured = (o: One): boolean => !!o.shape?.ends && !o.shape.guess && o.shape.w !== undefined && o.shape.h !== undefined && Math.hypot(...[0, 1, 2].map((k) => o.shape!.ends![1][k]! - o.shape!.ends![0][k]!)) > 1e-3;
  const isJoint = (o: One): boolean => o.fact.kind === 'fitting' || JOINS.test(o.fact.cls) || (isTube(o) && !measured(o));
  const about = (o: One): Pick<DrainTube, 'id' | 'system' | 'uses' | 'words'> => {
    const system = [...o.fact.systems].sort().join(' + ');
    return { id: o.id, system, uses: o.fact.uses ?? [], words: [nameOf(o.id), o.fact.type, o.fact.pre, system].join(' ') };
  };
  const tubes = list.filter((o) => isTube(o) && measured(o)).map((o): DrainTube => {
    const { ends, w, h, wall, form } = o.shape!;
    const nominal = o.fact.said.nominal?.[0];
    // 폭과 높이는 관을 따라 본 것이다. 기운 관의 밑은 높이의 반, 곧게 선 것은 어느 쪽이든 같다
    return { ...about(o), name: nameOf(o.id), floor: floorOf(o.id), pipe: { ends: ends!, outer: h! / 2, ...(wall === undefined ? {} : { inner: h! / 2 - wall }), reach: Math.max(w!, h!) / 2 }, size: nominal ?? h!, told: nominal !== undefined, round: form === 'round', wide: w! };
  });
  const by = new Map(tubes.map((t) => [t.id, t]));
  yield;

  // ───────── 이음쇠에 닿은 끝들 ─────────
  const met = yield* touching(list, shapes, gone, { slack: JOIN, joins: isJoint });
  const joints = list.filter(isJoint);
  const seat = new Map(joints.map((o, i) => [o.id, i]));
  const up = joints.map((_, i) => i);
  const root = (i: number): number => {
    while (up[i] !== i) i = up[i] = up[up[i]!]!;
    return i;
  };
  const join = (a: number, b: number): void => void (up[root(a)] = root(b));
  // 서로 맞댄 이음쇠: 포트로, 없으면 한쪽의 점이 다른 쪽의 면에 닿은 것
  const mates = new Map(joints.map((o) => [o.id, (o.fact.mates ?? []).map((m) => drawnId(o.file, m)).map((m) => gone.get(m) ?? m)]));
  joints.forEach((o, i) => mates.get(o.id)!.forEach((m) => seat.has(m) && join(i, seat.get(m)!)));
  const boxed = joints.flatMap((o, i) => ((e) => (e?.bbox ? [{ i, box: e.bbox, id: o.id }] : []))(shapes.get(o.id))).sort((a, b) => a.box[0]! - b.box[0]!);
  const mesh = new Map<ExpressId, ReturnType<typeof soup>>();
  const soupOf = (id: ExpressId): ReturnType<typeof soup> => mesh.get(id) ?? mesh.set(id, soup(shapes.get(id)!)).get(id)!;
  const TOUCH = 5e-3;
  for (const [k, a] of boxed.entries()) {
    yield;
    for (let j = k + 1; j < boxed.length && boxed[j]!.box[0]! <= a.box[3]! + TOUCH; j++) {
      const b = boxed[j]!;
      if (root(a.i) === root(b.i) || [1, 2].some((c) => b.box[c]! > a.box[c + 3]! + TOUCH || a.box[c]! > b.box[c + 3]! + TOUCH)) continue;
      const hit = (p: typeof a, q: typeof a): boolean => {
        const { P } = soupOf(p.id);
        for (let n = 0; n < P.length; n += 3) {
          const at: V3 = [P[n]!, P[n + 1]!, P[n + 2]!];
          if (boxFar(q.box, at) <= TOUCH && within(soupOf(q.id), at, TOUCH)) return true;
        }
        return false;
      };
      if (hit(a, b) || hit(b, a)) join(a.i, b.i);
    }
  }
  const groups = new Map<number, { id: ExpressId; end: 0 | 1; gap: number }[]>();
  const taken = new Set<string>();
  joints.forEach((o, i) => {
    const el = shapes.get(o.id);
    for (const id of met.get(o.id) ?? []) {
      const t = by.get(id);
      if (!t) continue;
      const end = el?.bbox ? nearer(t.pipe, (p) => boxFar(el.bbox!, p)) : 0;
      if (taken.has(`${id} ${end}`)) continue;
      taken.add(`${id} ${end}`);
      const own = groups.get(root(i)) ?? groups.set(root(i), []).get(root(i))!;
      own.push({ id, end, gap: el?.bbox ? gapTo(soupOf(o.id).P, el.bbox, t.pipe.ends, end, t.pipe.reach) : 0 });
    }
  });
  // 관과 관을 바로 이은 포트
  const direct: DrainFit['joints'][number][] = [];
  const fixed: { id: ExpressId; end: 0 | 1 }[] = [];
  for (const o of list) {
    const t = by.get(o.id);
    if (!t) continue;
    for (const m of (o.fact.mates ?? []).map((x) => drawnId(o.file, x)).map((x) => gone.get(x) ?? x)) {
      const q = by.get(m);
      if (q) {
        if (m < o.id) continue;
        const pairs = ([[0, 0], [0, 1], [1, 0], [1, 1]] as const).map(([a, b]) => ({ a, b, d: Math.hypot(...[0, 1, 2].map((k) => t.pipe.ends[a][k]! - q.pipe.ends[b][k]!)) })).filter((x) => !taken.has(`${o.id} ${x.a}`) && !taken.has(`${m} ${x.b}`));
        if (!pairs.length) continue;
        const { a, b, d } = pairs.reduce((s, x) => (x.d < s.d ? x : s));
        taken.add(`${o.id} ${a}`).add(`${m} ${b}`);
        // 바닥을 맞춘 두 관의 가운데는 지름의 차의 반만큼 비킨다: 그만큼은 벌어진 것이 아니다
        const gap = Math.max(0, d - Math.max(t.pipe.reach, q.pipe.reach));
        direct.push({ by: 'port', ids: [], ends: [{ id: o.id, end: a, gap }, { id: m, end: b, gap }] });
      } else if (!seat.has(m)) {
        const box = shapes.get(m)?.bbox;
        const end = box ? nearer(t.pipe, (p) => boxFar(box, p)) : undefined;
        if (end !== undefined && !taken.has(`${o.id} ${end}`)) fixed.push({ id: o.id, end });
      }
    }
  }
  // 포트에 적힌 흐르는 쪽을 관의 끝으로
  const endOf = new Map<string, 0 | 1>();
  joints.forEach((o, i) => groups.get(root(i))?.forEach((e) => endOf.set(`${e.id} ${o.id}`, e.end)));
  for (const { ends: [a, b] } of direct) endOf.set(`${a!.id} ${b!.id}`, a!.end), endOf.set(`${b!.id} ${a!.id}`, b!.end);
  for (const o of list) {
    const t = by.get(o.id);
    const { flows = [], said: { slope, invert } } = o.fact;
    if (!t || (!flows.length && slope === undefined && invert === undefined)) continue;
    const [p, q] = t.pipe.ends;
    const long = apart(p, q);
    const ways = flows.map(({ way, at, to }) => {
      const [a, b] = at ? [apart(at, p), apart(at, q)] : [Infinity, Infinity];
      const met = to.map((m) => drawnId(o.file, m)).map((m) => endOf.get(`${o.id} ${gone.get(m) ?? m}`)).find((e) => e !== undefined);
      const near = !at ? undefined : Math.min(a, b) <= Math.max(t.pipe.reach + JOIN, long / 4) && Math.abs(a - b) > long / 4 ? (a < b ? 0 : 1) : null;
      // 가운데에 붙은 포트거나, 놓인 자리와 이어진 끝이 다르다
      if (near === null || (near !== undefined && met !== undefined && near !== met)) return undefined;
      const end = near ?? met;
      return end === undefined ? undefined : way === 'out' ? end : ((1 - end) as 0 | 1);
    });
    const known = [...new Set(ways.filter((w) => w !== undefined))];
    t.said = { ...(flows.length ? { to: known.length > 1 ? 'odd' : (known[0] ?? 'lost') } : {}), ...(slope === undefined ? {} : { slope }), ...(invert === undefined ? {} : { invert }) };
  }
  const systems = new Map<string, DrainSystem & { uses: Set<string> }>();
  for (const t of tubes) {
    const own = systems.get(t.system) ?? { name: t.system, count: 0, long: 0, uses: new Set<string>() };
    systems.set(t.system, own);
    own.count++;
    own.long += Math.hypot(...[0, 1, 2].map((k) => t.pipe.ends[1][k]! - t.pipe.ends[0][k]!));
    for (const u of t.uses) own.uses.add(u);
  }
  // 벽은 그 층의 평면을 그릴 때 처음 한 번만
  const kept = new Map<string, Segs[]>();
  const walls = (floor: JoineryFloor | null): Segs[] => {
    const key = floor?.key ?? '';
    const known = kept.get(key);
    if (known) return known;
    const scene = over ? over.scene(host.builder) : host.builder;
    const classOf = (id: ExpressId): string => ((t) => ((n) => (n >= 0 ? t!.className(n) : ''))(t?.nodeOf(ownId(id)) ?? -1))(trees[fileOf(id)]);
    const own = floor ? planElements(scene.products, scene.meshes, (id) => /^Ifc(Wall|Column)/.test(classOf(id)) && floorOf(id)?.key === floor.key, classOf).filter((e) => e.bbox && !e.empty).map(shadowOf) : [];
    kept.set(key, own);
    return own;
  };
  const floors = new Map(tubes.flatMap((t) => (t.floor ? [[t.floor.key, t.floor] as const] : [])));
  return {
    tubes,
    systems: [...systems.values()].map(({ uses, ...s }) => ((why) => ({ ...s, ...(why ? { why } : {}) }))(whyDrain(s.name, [...uses]))).sort((a, b) => Number(!!b.why) - Number(!!a.why) || (a.name === '' ? 1 : b.name === '' ? -1 : a.name.localeCompare(b.name, 'en', { numeric: true }))),
    joints: [...[...groups].map(([i, ends]) => ({ ends, by: 'fitting' as const, ids: joints.flatMap((o, k) => (root(k) === i ? [o.id] : [])) })), ...direct],
    fixed,
    mute: list.filter((o) => isTube(o) && !measured(o)).map((o) => ({ ...about(o), bent: !!o.shape?.bent })),
    floors: [...floors.values()].sort((a, b) => (a.house ?? '').localeCompare(b.house ?? '') || a.z - b.z),
    walls,
    files,
    tails: new Set(list.filter((o) => o.fact.kind !== 'device' || JOINS.test(o.fact.cls)).map((o) => o.id)),
  };
}
export const onSystem = (set: DrainSet, s: Pick<DrainSystem, 'name' | 'why'>): boolean => (set.systems && Object.hasOwn(set.systems, s.name) ? set.systems[s.name]! : !!s.why);

/** 넣은 값과 고른 관으로 셈한다 */
export function drainsOf(site: DrainFit, set: DrainSet, picked: ReadonlyMap<ExpressId, boolean>): DrainsFound {
  const on = new Set(site.systems.filter((s) => onSystem(set, s)).map((s) => s.name));
  const mine = <T extends Pick<DrainTube, 'system' | 'words'>>(l: readonly T[]): T[] => l.filter((t) => on.has(t.system));
  const all = mine(site.tubes);
  const tubes = all.filter((t) => !namedIn(set.skip, t.words));
  const seats = new Map(tubes.map((t, i) => [t.id, i]));
  const groups = [...on];
  const lost = mine(site.mute).filter((t) => !namedIn(set.skip, t.words));
  const ends = (l: DrainFit['joints'][number]['ends']): (DrainEnd & { gap: number })[] => l.flatMap(({ id, end, gap }) => ((pipe) => (pipe === undefined ? [] : [{ pipe, end, gap }]))(seats.get(id)));
  const solved = tubes.length ? gaugeDrains({
    pipes: tubes.map((t) => ({ ...t.pipe, group: t.system ? groups.indexOf(t.system) : -1 })),
    joints: site.joints.flatMap((j): DrainJoint[] => ((l) => (l.length ? [{ ends: l, gaps: l.map((e) => e.gap), by: j.by }] : []))(ends(j.ends))),
    fixed: new Set(site.fixed.flatMap(({ id, end }) => ((i) => (i === undefined ? [] : [i * 2 + end]))(seats.get(id)))),
    exits: new Set(tubes.flatMap((t, i) => (picked.get(t.id) ? [i] : []))),
  }) : null;
  return { site, set, picked, tubes, systems: groups, least: tubes.map((t) => leastFor(set.least, t.size)), skipped: all.length - tubes.length, mute: lost.filter((t) => !t.bent).length, bent: lost.filter((t) => t.bent).length, solved };
}
