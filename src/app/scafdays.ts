/**
 * 층이 올라가는 차례에 따른 비계(132차, 순수 — DOM 없음): 면마다의 비계를 층마다 더 올리는 몫으로 나누고, 층마다 세우고 헐 날에서 날마다 서 있는 양과 가장 많은 때와 빌리는 넓이 × 날수를 낸다. 다 지은 건물의 비계는 scafjobs.ts(131차), 안쪽 비계는 scafrooms.ts, 표와 그래프는 scafdaysheet.ts.
 *
 * - 한 층의 몫: 그 층을 짓는 동안 서야 하는 높이(바로 위층의 바닥에서 더 올라가는 높이까지)까지의 비계에서 밑층까지의 몫을 뺀 것이다. 먼저 선 것을 다시 세지 않고, 모두 더하면 다 지은 건물의 비계와 같다. 맨 위층의 몫은 꼭대기까지다
 * - 층은 그 면에 닿는 것이 든 층만 본다. 바닥의 높이가 같은 층은 하나다. 지붕에 선 비계는 그 지붕의 층부터다
 * - 세우는 날부터 허는 날까지 날마다 서 있는 것이다(허는 날도). 쉬는 날도 센다. 같은 층을 여러 줄로 넣으면 겹친 날은 한 번이다
 * - 한 면에서 위층의 비계가 서 있는 동안은 밑층의 것도 서 있다: 밑의 날이 더 짧게 적혔거나 비었어도 그렇게 세고 말한다
 * - 날이 빈 층은 짐작하지 않는다: 세우는 날이 없으면 위층이 서 있는 동안만 서 있는 것이고, 허는 날이 없으면 아는 마지막 날까지만 센다. 그러면 가장 많은 때도 빌리는 날수도 「적어도」다
 * - 동: 땅에서 이어진 한 덩이가 하나이고(왼쪽부터 A, B …), 그 위에서 둘로 갈라지면 A1, A2 …다
 * - 공정표의 날(102차): 이름에 넣은 말이 든 일 가운데 그 동의 그 층에 부재가 있는 것이 처음 시작하는 날과 마지막으로 끝나는 날이다. 줄로 넣은 날이 먼저다
 * - 일의 양: 면의 수 × 층의 수 × 칸의 수, 날은 바뀌는 날의 수만큼만
 */
import type { ExpressId } from '../contracts';
import type { Counted, CutHost } from './cutjobs';
import { namedIn, plain } from './checkbook';
import type { JoineryFloor } from './joinery';
import { dayOf, type Day } from './plandays';
import type { PlanFound } from './planjobs';
import type { ScafDayRow, ScafSet } from './scafbook';
import { inRing, on, type P2, type Side } from './scafgauge';
import { addSum, noSum, type ScafFace, type ScafsFound, type ScafSum, sumAt } from './scafjobs';
import type { ScafRoom } from './scafrooms';
import type { Surround, Thing } from './surround';

/** 서 있는 날들: 끝 날까지. 허는 날을 모르면 Infinity */
export type Span = readonly [from: Day, to: Day];
/** 바닥의 높이가 같은 층들과, 거기까지 지을 때 서야 하는 높이 */
export interface ScafTier {
  floors: JoineryFloor[];
  z: number;
  cut: number;
}
/** 면 하나의 한 층 몫 */
export interface ScafStep {
  face: number;
  lump: string;
  tier: ScafTier;
  sum: ScafSum;
  /** 넣은 날들과, 위층까지 보아 정말 서 있는 날들 */
  own: Span[];
  stand: Span[];
}
/** 그 동의 한 층 */
export interface ScafPhase {
  lump: string;
  tier: ScafTier;
  sum: ScafSum;
  by?: 'row' | 'plan';
  own: Span[];
  /** 넓이 × 서 있는 날수(m²·일) */
  rent: number;
  /** 세우는 날을 모름 · 허는 날을 모름 · 위층 때문에 적은 날보다 더 서 있음 */
  blank?: true;
  open?: true;
  more?: true;
}
/** 서 있는 양: 바깥 비계의 것과, 안쪽의 벽을 따라 선 넓이와 가득 채운 부피 */
export interface ScafLoad {
  area: number;
  posts: number;
  postLong: number;
  plankArea: number;
  wall: number;
  bulk: number;
}
const LOADS = ['area', 'posts', 'postLong', 'plankArea', 'wall', 'bulk'] as const;
export type LoadKey = (typeof LOADS)[number];
/** 같은 것이 서 있는 날들. up과 down은 첫 날에 세운 것과 그 앞날까지 서 있다가 헌 것 */
export interface ScafSpell {
  from: Day;
  /** 마지막은 그 뒤로 바뀌지 않는 때라 없을 수 있다 */
  to?: Day;
  load: ScafLoad;
  up: ScafLoad;
  down: ScafLoad;
}
export interface ScafDays {
  /** 면마다의 동 */
  lumpOf: string[];
  lumps: string[];
  steps: ScafStep[];
  phases: ScafPhase[];
  spells: ScafSpell[];
  /** 가장 많이 선 때: 값과 그 날들 */
  most: Partial<Record<LoadKey, { v: number; spells: ScafSpell[] }>>;
  /** 빌리는 넓이 × 날수 · 안쪽 벽의 것 · 부피 × 날수 */
  rent: { area: number; wall: number; bulk: number };
  /** 날을 몰라 적게 센 것이 있다: 바깥 비계, 안쪽 비계 */
  least: boolean;
  loose: boolean;
  /** 맞는 층이나 동이 없는 줄, 맞는 일이 없는 말 */
  idle: string[];
  /** 공정표의 일 가운데 날이 빈 것 */
  vague: string[];
}

const noLoad = (): ScafLoad => ({ area: 0, posts: 0, postLong: 0, plankArea: 0, wall: 0, bulk: 0 });
const add = (to: ScafLoad, f: ScafLoad, k = 1): ScafLoad => (LOADS.forEach((x) => (to[x] += k * f[x])), to);
/** 층의 바닥이 같은 것으로 보는 차이(m) */
const LEVEL = 0.05;
/** 딛는 데보다 이만큼은 높이 올라야 그 면의 층이다(m) */
const RISE = 0.5;
export const dayIn = (s: string | undefined): Day | undefined => (s === undefined ? undefined : ((m) => dayOf(m[0]!, m[1]!, m[2]!))(s.split('-').map(Number)));

/** 날들을 더해 겹친 것을 하나로 */
export function union(all: readonly Span[]): Span[] {
  const out: [Day, Day][] = [];
  for (const [a, b] of [...all].sort((p, q) => p[0] - q[0])) ((last) => (last && a <= last[1] + 1 ? (last[1] = Math.max(last[1], b)) : out.push([a, b])))(out.at(-1));
  return out;
}
const lettered = (i: number): string => (i < 26 ? '' : lettered(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));

/** 면마다의 동의 이름과, 그 동의 둘레 */
export function lumpsOf({ levels, faces, set }: ScafsFound): { name: string; ring: P2[] }[] {
  interface Node { level: number; ring: P2[]; inside: P2; name: string; x: number; y: number }
  const wide = set.gap! + set.deep!;
  const nodes: Node[] = [];
  const at = new Map<string, Node>();
  const ringOf = (own: readonly Side[]): P2[] => own.map((s) => s.a);
  const size = (ring: readonly P2[]): number => Math.abs(ring.reduce((m, p, i) => ((q) => m + p[0] * q[1] - p[1] * q[0])(ring[(i + 1) % ring.length]!), 0)) / 2;
  levels.forEach(({ sides }, level) => {
    const rings = [...new Set(sides.map((s) => s.ring))];
    const mine = rings.filter((r) => !sides.find((s) => s.ring === r)!.hole).map((r): Node => {
      const own = sides.filter((s) => s.ring === r);
      const long = own.reduce((a, b) => (b.l > a.l ? b : a));
      const ring = ringOf(own);
      const node: Node = { level, ring, inside: on(on(long.a, long.u, long.l / 2), long.n, 0 - wide - LEVEL), name: '', x: ring.reduce((m, p) => Math.min(m, p[0]), Infinity), y: ring.reduce((m, p) => Math.min(m, p[1]), Infinity) };
      at.set(`${level} ${r}`, node);
      return node;
    }).sort((a, b) => a.x - b.x || a.y - b.y);
    // 위의 것은 밑의 것 가운데 그것을 품은 가장 높은(같으면 작은) 덩이에서 이어진다
    const parent = new Map(mine.map((n) => [n, nodes.filter((o) => o.level < level && inRing(o.ring, n.inside)).sort((a, b) => b.level - a.level || size(a.ring) - size(b.ring))[0]]));
    for (const n of mine) {
      const up = parent.get(n);
      const kin = mine.filter((o) => parent.get(o) === up);
      if (up) n.name = kin.length > 1 ? `${up.name}${/\d$/.test(up.name) ? '-' : ''}${kin.indexOf(n) + 1}` : up.name;
      else n.name = lettered(nodes.filter((o) => !/\d/.test(o.name) && /^[A-Z]+$/.test(o.name)).map((o) => o.name).filter((v, i, l) => l.indexOf(v) === i).length);
      nodes.push(n);
    }
    // 안마당의 둘레는 그것을 품은 덩이의 것이다
    for (const r of rings) if (!at.has(`${level} ${r}`)) {
      const own = sides.filter((s) => s.ring === r);
      const home = mine.filter((n) => inRing(n.ring, own[0]!.a)).sort((a, b) => size(a.ring) - size(b.ring))[0] ?? mine[0];
      if (home) at.set(`${level} ${r}`, home);
    }
  });
  return faces.map((f) => ((n) => ({ name: n?.name ?? 'A', ring: n?.ring ?? [] }))(at.get(`${f.level} ${levels[f.level]!.sides[f.sides[0]!]!.ring}`)));
}
/** 그 둘레의 안에 걸친 것인지: 상자의 가운데나, 삼각형 하나의 가운데라도 들면. ㄷ자 바닥판은 상자의 가운데가 둘레의 밖이다 */
function stands(around: Surround, t: Thing, ring: readonly P2[]): boolean {
  if (!ring.length || inRing(ring, [(t.box[0]! + t.box[3]!) / 2, (t.box[1]! + t.box[4]!) / 2])) return true;
  const P = around.soup(t);
  for (let o = 0; o + 8 < P.length; o += 9) if (inRing(ring, [(P[o]! + P[o + 3]! + P[o + 6]!) / 3, (P[o + 1]! + P[o + 4]! + P[o + 7]!) / 3])) return true;
  return false;
}
/** 그 면에 닿는 것이 든 층들. 없으면 그 동의 층들 */
function tiersOf(found: ScafsFound, f: ScafFace, ring: readonly P2[]): ScafTier[] {
  const { site: { around, floors }, set, runs } = found;
  const wide = set.gap! + set.deep!;
  const own = f.runs.flatMap((i) => runs[i]!.frames.flatMap((q) => [q.inner, q.outer]));
  const box = own.reduce<[number, number, number, number]>((b, p) => [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])], [Infinity, Infinity, -Infinity, -Infinity]);
  const pick = (things: readonly Thing[]): JoineryFloor[] => {
    const keys = new Set<string>();
    for (const t of things) {
      if (!/^Ifc(Wall|CurtainWall|Slab|Roof|Column|Beam|Window|Door|Stair)/.test(t.cls)) continue;
      const floor = around.floorOf(t.of);
      if (floor && !keys.has(floor.key) && stands(around, t, ring)) keys.add(floor.key);
    }
    return floors.filter((x) => keys.has(x.key));
  };
  const near = pick(around.at([box[0] - 2 * wide, box[1] - 2 * wide, f.low, box[2] + 2 * wide, box[3] + 2 * wide, Infinity]));
  const list = [...(near.length ? near : ((l) => (l.length ? l : floors))(pick(around.things)))].sort((a, b) => a.z - b.z);
  const tiers: ScafTier[] = [];
  for (const x of list) ((last) => (last && x.z - last.z < LEVEL ? last.floors.push(x) : tiers.push({ floors: [x], z: x.z, cut: Infinity })))(tiers.at(-1));
  tiers.forEach((t, i) => tiers[i + 1] && (t.cut = tiers[i + 1]!.z + set.above!));
  // 밑이 딛는 데보다 낮은 층은 땅에 묻혔거나 그 지붕의 밑이다
  const above = tiers.filter((_, i) => (tiers[i + 1]?.z ?? Infinity) > f.low + RISE);
  return above.length ? above : tiers.slice(-1);
}

/** 공정표에서 날을 아는 것들: 세우는 때와 허는 때의 일마다 그 부재의 자리 */
export interface ScafPlan {
  up: PlanBit[];
  down: PlanBit[];
  /** 그 말이 든 일이 없다 */
  idle: string[];
  vague: string[];
}
interface PlanBit {
  start?: Day;
  end?: Day;
  /** 부재마다 층과, 그 둘레에 걸쳤는지 */
  spots: { floor: string; in: (ring: readonly P2[]) => boolean }[];
}
export function planBits({ plan, of }: Pick<PlanFound, 'plan' | 'of'>, { around }: ScafsFound['site'], set: Pick<ScafSet, 'upTask' | 'downTask'>): ScafPlan {
  const at = new Map<ExpressId, Thing[]>();
  for (const t of around.things) for (const id of new Set([t.id, t.of])) at.get(id)?.push(t) ?? at.set(id, [t]);
  const out: ScafPlan = { up: [], down: [], idle: [], vague: [] };
  for (const [key, words] of [['up', set.upTask], ['down', set.downTask]] as const) {
    if (!words) continue;
    const tasks = plan.tasks.filter((t) => namedIn(words, t.name));
    if (!tasks.length) out.idle.push(words);
    for (const t of tasks) {
      const spots = (of.get(t.id) ?? []).flatMap((id) => ((floor, own) => (floor && own ? [{ floor: floor.key, in: (ring: readonly P2[]) => own.some((t) => stands(around, t, ring)) }] : []))(around.floorOf(id), at.get(id)));
      if (!spots.length) continue;
      if ((key === 'up' ? t.start : t.end) === undefined) out.vague.push(t.name);
      out[key].push({ ...(t.start === undefined ? {} : { start: t.start }), ...(t.end === undefined ? {} : { end: t.end }), spots });
    }
  }
  return out;
}

const mine = (row: ScafDayRow, name: string): boolean => !row.lump || row.lump.split(/[,;、]/).some((x) => ((a, b) => b === a || (b.startsWith(a) && /^[\d-]/.test(b.slice(a.length)) && !(/\d$/.test(a) && /^\d/.test(b.slice(a.length)))))(plain(x), plain(name)));
const names = (row: ScafDayRow): string[] => row.floor.split(/[,;、]/).map(plain).filter(Boolean);
const any = (row: ScafDayRow): boolean => names(row).includes('*');

/** 날마다의 비계. 날을 하나도 넣지 않았으면 null */
export function scafDays(found: ScafsFound, rooms: readonly ScafRoom[], plan: ScafPlan | null): ScafDays | null {
  const { set, faces, runs } = found;
  const rows = set.days ?? [];
  if (!rows.length && !plan && !rooms.some((r) => r.spans.length)) return null;
  const used = new Set<ScafDayRow>();
  const homes = lumpsOf(found);
  const out: ScafDays = { lumpOf: homes.map((h) => h.name), lumps: [...new Set(homes.map((h) => h.name))].sort(), steps: [], phases: [], spells: [], most: {}, rent: { area: 0, wall: 0, bulk: 0 }, least: false, loose: false, idle: [...(plan?.idle ?? [])], vague: [...new Set(plan?.vague ?? [])] };
  const phases = new Map<string, ScafPhase>();
  /** 적힌 날들. 허는 날을 모르는 것은 그 가운데 마지막 날까지만 센다 */
  const dated: Day[] = rooms.flatMap((r) => r.spans.flatMap((s) => s.filter((v) => Number.isFinite(v))));
  /** 그 동의 그 층에 적은 날들 */
  const told = (name: string, ring: readonly P2[], tier: ScafTier): Pick<ScafPhase, 'by' | 'own' | 'blank' | 'open'> => {
    const all = rows.filter((r) => mine(r, name) && (any(r) || names(r).some((w) => tier.floors.some((f) => plain(f.name) === w))));
    for (const r of all) used.add(r);
    // 날이 하나도 없는 줄은 채우다 만 것이다: 공정표의 날이 있으면 그것을 쓴다
    const own = plan ? all.filter((r) => r.from || r.to) : all;
    if (own.length) {
      const spans = own.flatMap((r): Span[] => ((a, b) => (a === undefined ? [] : [[a, b ?? Infinity]]))(dayIn(r.from), dayIn(r.to)));
      for (const [a, b] of spans) dated.push(a, ...(Number.isFinite(b) ? [b] : []));
      return { by: 'row', own: union(spans), ...(own.some((r) => !r.from) ? { blank: true as const } : {}), ...(own.some((r) => r.from && !r.to) ? { open: true as const } : {}) };
    }
    const keys = new Set(tier.floors.map((f) => f.key));
    const here = (l: readonly PlanBit[]): PlanBit[] => l.filter((b) => b.spots.some((s) => keys.has(s.floor) && s.in(ring)));
    const [ups, downs] = [here(plan?.up ?? []), here(plan?.down ?? [])];
    const [starts, ends] = [ups.flatMap((b) => b.start ?? []), downs.flatMap((b) => b.end ?? [])];
    if (!starts.length) return { ...(plan ? { by: 'plan' as const } : {}), own: [], blank: true };
    const a = starts.reduce((m, v) => Math.min(m, v), Infinity);
    const b = ends.reduce((m, v) => Math.max(m, v), -Infinity);
    const known = ends.length > 0 && b >= a && ends.length === downs.length;
    dated.push(...starts, ...ends.filter((v) => v >= a));
    return { by: 'plan', own: [[a, known ? b : Infinity]], ...(known ? {} : { open: true as const }), ...(starts.length < ups.length ? { blank: true as const } : {}) };
  };
  for (const [i, f] of faces.entries()) {
    // 바깥 비계의 날을 하나도 넣지 않았으면 안쪽 비계의 날만 본다
    if (f.off || (!rows.length && !plan)) continue;
    const { name, ring } = homes[i]!;
    const mineRuns = f.runs.map((k) => runs[k]!);
    let was = noSum();
    const own: ScafStep[] = [];
    for (const tier of tiersOf(found, f, ring)) {
      const now = mineRuns.reduce((s, r) => addSum(s, sumAt(found, r, tier.cut)), noSum());
      const sum = noSum();
      for (const k of Object.keys(sum) as (keyof ScafSum)[]) sum[k] = now[k] - was[k];
      was = now;
      if (!(sum.area > 1e-9) && !sum.posts && !(sum.postLong > 1e-9)) continue;
      const key = `${name} ${tier.floors.map((x) => x.key).join()}`;
      const phase = phases.get(key) ?? phases.set(key, { lump: name, tier, sum: noSum(), rent: 0, ...told(name, ring, tier) }).get(key)!;
      addSum(phase.sum, sum);
      own.push({ face: i, lump: name, tier, sum, own: phase.own, stand: [] });
    }
    // 위가 서 있는 동안은 밑도 서 있다
    own.reduceRight<Span[]>((over, s) => (s.stand = union([...s.own, ...over])), []);
    out.steps.push(...own);
  }
  for (const r of rows) if (!used.has(r)) out.idle.push([r.floor, ...(r.lump ? [r.lump] : [])].join(' | '));
  out.phases = [...phases.values()].sort((a, b) => a.lump.localeCompare(b.lump, 'en', { numeric: true }) || a.tier.z - b.tier.z);
  // ───────── 바뀌는 날마다 ─────────
  const bits: { span: Span; load: ScafLoad }[] = [
    ...out.steps.flatMap(({ stand, sum }) => stand.map((span) => ({ span, load: { ...noLoad(), area: sum.area, posts: sum.posts, postLong: sum.postLong, plankArea: sum.plankArea } }))),
    ...rooms.flatMap((r) => (r.why ? [] : r.spans.map((span) => ({ span, load: { ...noLoad(), wall: r.face ?? 0, bulk: r.bulk ?? 0 } })))),
  ];
  const last = dated.reduce((m, v) => Math.max(m, v), -Infinity);
  const long = ([a, b]: Span): number => Math.min(b, last) - a + 1;
  for (const { span, load } of bits) ((out.rent.area += load.area * long(span)), (out.rent.wall += load.wall * long(span)), (out.rent.bulk += load.bulk * long(span)));
  for (const s of out.steps) ((p) => {
    p.rent += s.stand.reduce((n, x) => n + s.sum.area * long(x), 0);
    if (JSON.stringify(s.stand) !== JSON.stringify(s.own)) p.more = true;
  })(phases.get(`${s.lump} ${s.tier.floors.map((x) => x.key).join()}`)!);
  const days = new Map<Day, { up: ScafLoad; down: ScafLoad }>();
  const dayAt = (d: Day): { up: ScafLoad; down: ScafLoad } => days.get(d) ?? days.set(d, { up: noLoad(), down: noLoad() }).get(d)!;
  for (const { span: [a, b], load } of bits) {
    add(dayAt(a).up, load);
    if (Number.isFinite(b)) add(dayAt(b + 1).down, load);
  }
  const order = [...days.keys()].sort((a, b) => a - b);
  for (const [i, d] of order.entries()) {
    const { up, down } = days.get(d)!;
    // 빼고 더한 끝자리가 쌓이지 않게 날마다 서 있는 것을 처음부터 더한다
    const load = bits.reduce((s, b) => (b.span[0] <= d && d <= b.span[1] ? add(s, b.load) : s), noLoad());
    out.spells.push({ from: d, ...(i + 1 < order.length ? { to: order[i + 1]! - 1 } : {}), load, up, down });
  }
  for (const k of LOADS) {
    const v = out.spells.reduce((m, s) => Math.max(m, s.load[k]), 0);
    if (v > 1e-9) out.most[k] = { v, spells: out.spells.filter((s) => s.load[k] >= v * (1 - 1e-9) - 1e-9) };
  }
  out.least = out.phases.some((p) => p.blank || p.open) || out.vague.length > 0;
  out.loose = rooms.some((r) => !r.why && (r.blank || !r.spans.length || r.spans.some((s) => s[1] === Infinity)));
  return out;
}
/** 방의 비계와 날들을 더한다(132차). 그만두었으면 false */
export async function staged(host: CutHost, counted: Counted, found: ScafsFound, stopped: () => boolean): Promise<boolean> {
  const { site, set } = found;
  if (found.missing.length) return true;
  const rooms = await (await import('./scafrooms')).scafRooms(counted, site, set, stopped);
  if (!rooms || stopped()) return false;
  if (set.rooms?.length) found.rooms = rooms;
  let plan: ScafPlan | null = null;
  if (set.upTask || set.downTask) {
    const got = await (await import('./plandlg')).planNow(host, counted, stopped);
    if (!got || stopped()) return false;
    plan = planBits(got, site, set);
  }
  const days = scafDays(found, rooms.rooms, plan);
  if (days) found.days = days;
  return true;
}
/** 그날 면마다 서 있는 높이. 서 있지 않으면 없다. 날이 없으면 다 선 것이다 */
export function cutsOn({ steps }: ScafDays, day: Day): Map<number, number> {
  const out = new Map<number, number>();
  for (const s of steps) if (s.stand.some(([a, b]) => a <= day && day <= b)) out.set(s.face, Math.max(out.get(s.face) ?? -Infinity, s.tier.cut));
  return out;
}
