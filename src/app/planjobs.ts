/**
 * 공정표(102차)에 쓸 부재와 물량을 모으고, 일마다 어느 부재를 하는지와 날마다 무엇이 서 있는지를 셈한다(순수 — DOM 없음). 일과 규칙은 planbook.ts, 날은 plandays.ts, 얹힌 것은 restgauge.ts, 표는 plansheet.ts, 날짜 막대는 planbar.ts.
 *
 * - 부재는 물량 내역서(93차)가 세는 것과 문과 창이다. 콘크리트는 거푸집 넓이표(101차)에서 거푸집을 대는 재료의 부피, 거푸집은 그 표의 넓이, 금액은 물량 내역서의 줄과 단가다
 * - 한 부재에 세우는 일이 여럿이면(거푸집 · 철근 · 타설) 처음 시작하는 날부터 마지막에 끝나는 날까지 하는 것이고, 물량은 마지막에 끝나는 일에 한 번만 싣는다
 * - 서 있는 것: 세우는 일이 끝난 뒤부터 철거를 시작하기 전까지. 철거만 있는 부재는 처음부터 서 있던 것이고, 어느 일에도 없거나 날을 모르는 부재는 언제 서는지 모르는 것이라 떠 있는지 볼 때 받칠 수 있는 것으로 본다
 * - 떠 있다고 하는 것은 분명한 것만이다: 그 부재의 일이 끝난 날에, 받치는 부재의 일이 아직 시작하지 않았거나 철거가 이미 끝났다. 한 일 안의 차례는 모르므로 말하지 않는다
 * - 물량을 싣는 주: 일이 끝나는 주, 또는 (고르면) 일하는 날에 고르게. 쉬는 날을 넣었으면(103차 plancal.ts) 쉬는 날에는 싣지 않고, 쉬는 날에만 하는 일은 그 날들에 고르게 싣고 말한다. 부재의 수는 언제나 끝나는 주에 센다. 주는 월요일부터다
 * - 일마다 다른 달력(104차): 물량을 나눠 싣는 날과 쉬는 날에 걸친 일은 그 일의 달력으로, 앞당김(음수 지연)은 뒤의 일의 달력으로 센다(결정 2026-12-26: 옮겨지는 것이 뒤의 일이다)
 * - 일의 양: 일의 수 × 규칙의 수 × 부재의 수, 얹힌 것은 restgauge.ts
 */
import type { ElementInfo, ExpressId, Filter, GroupMembers, TaskPlan } from '../contracts';
import type { BillPart } from './bill';
import type { BillFound } from './billjobs';
import { floorsBy, type Counted, type CutHost } from './cutjobs';
import type { JoineryFloor } from './joinery';
import type { MoldsFound } from './moldjobs';
import { useOf } from './moldbook';
import { blank, flawOf, type Flaw, type PartKind, type Plan, type Rule, type Task } from './planbook';
import { calendarsOf } from './plancal';
import { early, isWeekend, weekOf, type Day, type Tie } from './plandays';
import { fileOf, ownId } from './plancut';
import { pacer } from './dxf';
import { around, restsOf, standing, type Rest } from './restgauge';

export interface PlanElement {
  id: ExpressId;
  mark: string;
  floor: JoineryFloor | null;
  kind: PartKind;
  stuffs: string[];
  /** 거푸집을 대는 콘크리트(m³)와 거푸집(m²) */
  concrete: number;
  mold: number;
}
export interface PlanSite {
  elements: PlanElement[];
  at: ReadonlyMap<ExpressId, PlanElement>;
  bill: BillFound;
  molds: MoldsFound;
  floors: readonly JoineryFloor[];
  /** 금액을 셈할 줄들(물량 내역서와 같다) */
  priced: readonly BillPart[];
  /** 얹힌 것: 부재의 번호와 그 받치는 것들. 다 재기 전이면 없다 */
  rests: { ids: readonly ExpressId[]; list: readonly (Rest | null)[] } | null;
  said: TaskPlan;
}

const CLASSES: readonly (readonly [RegExp, PartKind])[] = [[/^IfcFooting/, 'footing'], [/^Ifc(Pile|DeepFoundation|CaissonFoundation)/, 'pile'], [/^IfcColumn/, 'column'], [/^IfcBeam/, 'beam'], [/^Ifc(Wall|CurtainWall)/, 'wall'], [/^IfcSlab/, 'slab'], [/^IfcRoof/, 'roof'], [/^Ifc(Stair|Ramp)/, 'stair'], [/^IfcCovering/, 'skin'], [/^Ifc(Door|Window)/, 'opening']];

/** 부재와 물량과 얹힌 것과 파일에 든 일들. 그만두었거나 해석이 멈췄으면 null */
export async function planSite(host: CutHost, stopped: () => boolean, counted: Counted): Promise<PlanSite | null> {
  const bill = await counted.bill(stopped);
  const molds = bill && (await counted.molds(stopped));
  const priced = molds && (await counted.billed(stopped, false));
  if (!bill || !molds || !priced || stopped()) return null;
  const said = await host.client.query<TaskPlan>({ q: 'tasks' }).catch(() => null);
  if (!said || stopped()) return null;
  const { tree, over } = host;
  const className = (id: ExpressId): string => (fileOf(id) ? over!.className(id) : ((n) => (n >= 0 ? tree.className(n) : ''))(tree.nodeOf(id)));
  const kinds = new Map(bill.solids.map((s) => [s.id, s.kind]));
  const at = new Map<ExpressId, PlanElement>();
  for (const p of bill.parts) {
    if (p.group !== 'stuff' && p.group !== 'joinery') continue;
    const own: PlanElement = at.get(p.id) ?? { id: p.id, mark: p.mark, floor: p.floor, kind: p.group === 'joinery' ? 'opening' : (kinds.get(p.id) ?? CLASSES.find(([r]) => r.test(className(p.id)))?.[1] ?? 'other'), stuffs: [], concrete: 0, mold: 0 };
    at.set(p.id, own);
    if (p.group === 'joinery') continue;
    const stuff = p.word ? '' : p.stuff;
    if (stuff && !own.stuffs.includes(stuff)) own.stuffs.push(stuff);
    if (useOf(molds.set, stuff) === 'form' && !(molds.set.place !== false && bill.made?.has(p.id))) own.concrete += p.amounts.volume ?? 0;
  }
  for (const p of molds.parts) ((e) => e && (e.mold += p.amounts.area ?? 0))(at.get(p.id));
  const solids = bill.solids.filter((s) => at.has(s.id));
  const list = await pacer(() => !stopped())(restsOf(solids.map((s) => ({ solids: s.solids, ...(s.kind === 'skin' ? { hangs: true } : {}) }))));
  if (!list || stopped()) return null;
  return { elements: [...at.values()], at, bill, molds, floors: floorsBy(host, over).all, priced: priced.parts, rests: { ids: solids.map((s) => s.id), list }, said };
}

/** 이름을 견줄 글: 빈칸과 대소문자와 전각을 고른다 */
const plain = (s: string): string => s.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
const listOf = (s: string): string[] => s.split(/[,;]/).map(plain).filter(Boolean);
/** 속성과 구역의 규칙마다 거기 맞는 요소(처음 연 파일의 것). 없는 구역은 null */
export type Asked = Map<string, ReadonlySet<ExpressId> | null>;
export const askKey = (r: Rule): string[] => [...(r.prop ? [JSON.stringify(['prop', r.prop, r.value ?? ''])] : []), ...(r.zone ? [JSON.stringify(['zone', plain(r.zone)])] : [])];
export async function askRules(host: Pick<CutHost, 'client' | 'tree'>, plan: Plan, known: Asked): Promise<Asked> {
  const { client, tree } = host;
  let groups: { name: string; ids: ExpressId[] }[] | undefined;
  for (const r of plan.tasks.flatMap((t) => t.rules)) {
    for (const key of askKey(r)) {
      if (known.has(key)) continue;
      const [what, name, value] = JSON.parse(key) as [string, string, string?];
      if (what === 'prop') {
        const dot = name.lastIndexOf('.');
        const [pset, prop] = dot > 0 ? [name.slice(0, dot), name.slice(dot + 1)] : ['*', name];
        const filter: Filter = value ? { k: 'prop', pset, prop, op: '=', value } : { k: 'prop', pset, prop, op: 'exists' };
        const got = await client.query<Uint32Array>({ q: 'search', filter }).catch(() => null);
        known.set(key, got && whole(tree, got));
      } else {
        if (!groups) {
          const all = await client.query<GroupMembers[]>({ q: 'groups' }).catch((): GroupMembers[] => []);
          groups = await Promise.all(all.map(async ({ id }) => ({ name: plain((await client.query<ElementInfo>({ q: 'element', id }).catch(() => null))?.name ?? ''), ids: await client.query<ExpressId[]>({ q: 'members', id }).catch((): ExpressId[] => []) })));
        }
        const own = groups.filter((g) => g.name === name);
        known.set(key, own.length ? whole(tree, own.flatMap((g) => g.ids)) : null);
      }
    }
  }
  return known;
}
/** 요소와 그 아래의 부품까지 */
function whole(tree: CutHost['tree'], ids: Iterable<ExpressId>): Set<ExpressId> {
  const out = new Set<ExpressId>();
  for (const id of ids) {
    out.add(id);
    const n = tree.nodeOf(id);
    if (n >= 0) for (const x of tree.subtreeIds(n)) out.add(x);
  }
  return out;
}
/** 층의 이름이 같은지: 「1층」과 「1F」처럼 다르게 적은 것은 같다고 하지 않는다 */
const sameFloor = (e: PlanElement, name: string): boolean => !!e.floor && (plain(e.floor.name) === name || (!!e.floor.house && plain(e.floor.name.slice(e.floor.house.length + 3)) === name));
/** 규칙에 맞는지. 넣은 것을 모두 만족해야 한다. 재료는 이름의 일부여도 된다 */
export function fits(e: PlanElement, r: Rule, asked: Asked): boolean {
  if (blank(r)) return false;
  return (!r.floor || sameFloor(e, plain(r.floor))) && (!r.kind || e.kind === r.kind) && (!r.mark || listOf(r.mark).includes(plain(e.mark))) && (!r.stuff || listOf(r.stuff).some((s) => e.stuffs.some((x) => plain(x).includes(s)))) && askKey(r).every((k) => !!asked.get(k)?.has(e.id));
}

export interface Life {
  /** 세우는 날들과 철거하는 날들 */
  up?: { from: Day; to: Day };
  down?: { from: Day; to: Day };
  /** 날을 모르는 세우는 일이 있다 */
  vague?: true;
}
export type State = 'free' | 'vague' | 'later' | 'doing' | 'up' | 'removing' | 'gone';
export function stateOn(l: Life | undefined, day: Day): State {
  if (!l) return 'free';
  if (l.up && day < l.up.from) return 'later';
  if (l.up && day <= l.up.to) return 'doing';
  if (!l.up && l.vague) return 'vague';
  const down = l.down && (!l.up || l.down.to >= l.up.to) ? l.down : undefined;
  return !down || day < down.from ? 'up' : day <= down.to ? 'removing' : 'gone';
}
export interface Floating {
  id: ExpressId;
  /** 이날부터, 이날까지(끝까지 그대로면 없다) */
  from: Day;
  to?: Day;
  /** 그날 없는 받치는 것들과, 하나도 없는지 */
  need: ExpressId[];
  bare: boolean;
}
export interface Backward {
  task: Task;
  before: Task;
  tie: Tie;
  lag?: number;
  /** 며칠이나 이른지 */
  days: number;
}
export interface Week {
  /** 월요일 */
  day: Day;
  tasks: Task[];
  built: ExpressId[];
  removed: ExpressId[];
  concrete: number;
  mold: number;
  /** 금액을 셈할 줄(싣는 몫만큼) */
  parts: BillPart[];
}
export interface PlanFound {
  site: PlanSite;
  plan: Plan;
  /** 일마다의 부재 */
  of: ReadonlyMap<string, readonly ExpressId[]>;
  lives: ReadonlyMap<ExpressId, Life>;
  range?: { from: Day; to: Day };
  weeks: Week[];
  /** 날을 알 수 없는 일에만 든 부재와 물량 */
  loose: Pick<Week, 'built' | 'concrete' | 'mold' | 'parts'>;
  flaws: { task: Task; flaw: Flaw }[];
  backward: Backward[];
  /** 앞선 일의 날을 모르거나 지연을 읽지 못해 견주지 못한 것의 수 */
  unsure: number;
  floating: Floating[];
  /** 받치는 것을 찾지 못한 부재의 수(기초와 땅에 놓인 것이 여기 든다) */
  unheld: number;
  /** 어느 일에도 들지 않은 부재 */
  free: PlanElement[];
  /** 두 일 이상에 든 부재(세우는 일끼리, 철거하는 일끼리) */
  shared: { id: ExpressId; tasks: Task[] }[];
  /** 세우기 전에 철거하는 부재 */
  undone: ExpressId[];
  /** 부재가 없는 일 */
  empty: Task[];
  /** 쉬는 날을 넣었는지: 일정의 것이나, 일이 고른 달력(104차) */
  rested: boolean;
  /** 토요일이나 일요일에 시작하거나 끝나는 일. 쉬는 날을 넣었으면 쉬는 날에 그러는 일이다(103차). 달력마다 그 일의 것으로 본다 */
  weekend: Task[];
  /** 온 기간이 쉬는 날인 일(103차) */
  resting: Task[];
  /** 파일에 없는, 고른 부재의 수 */
  missing: number;
}

/** 공정을 모형에 잇는다. guids는 고른 부재의 GlobalId마다의 요소 */
export function linkPlan(site: PlanSite, plan: Plan, asked: Asked, guids: ReadonlyMap<string, ExpressId>, tree: CutHost['tree']): PlanFound {
  const of = new Map<string, ExpressId[]>();
  let missing = 0;
  for (const t of plan.tasks) {
    const ids = new Set<ExpressId>();
    const add = (id: ExpressId): void => {
      // 층이나 묶음에 이은 일은 그 아래의 부재 모두다
      for (const x of whole(tree, [id])) if (site.at.has(x) || x === id) ids.add(x);
    };
    for (const id of t.items ?? []) add(id);
    for (const g of t.picks) ((id) => (id ? add(id) : missing++))(guids.get(g));
    for (const r of t.rules) if (!blank(r)) for (const e of site.elements) if (fits(e, r, asked)) ids.add(e.id);
    // 층이나 묶음 자체는 부재가 아니다
    of.set(t.id, [...ids].filter((id) => site.at.has(id) || ((n) => n >= 0 && tree.subtreeIds(n).length === 1 && !/^Ifc(Project|Site|Building|BuildingStorey|Space|Facility|FacilityPart)$/.test(tree.className(n)))(tree.nodeOf(id))));
  }
  const flaws = plan.tasks.flatMap((task) => ((flaw) => (flaw ? [{ task, flaw }] : []))(flawOf(task)));
  const bad = new Set(flaws.map((f) => f.task));
  const by = new Map<ExpressId, { build: Task[]; remove: Task[] }>();
  for (const t of plan.tasks) if (t.job !== 'none') for (const id of of.get(t.id)!) ((o) => (by.set(id, o), o[t.job as 'build' | 'remove'].push(t)))(by.get(id) ?? { build: [], remove: [] });
  const lives = new Map<ExpressId, Life>();
  const last = new Map<Task, ExpressId[]>();
  const undone: ExpressId[] = [];
  const shared: PlanFound['shared'] = [];
  const loose = new Set<ExpressId>();
  const span = (l: readonly Task[]): { from: Day; to: Day } | undefined => ((k) => (k.length ? { from: k.reduce((m, t) => Math.min(m, t.start!), Infinity), to: k.reduce((m, t) => Math.max(m, t.end!), -Infinity) } : undefined))(l.filter((t) => !bad.has(t)));
  for (const [id, { build, remove }] of by) {
    const [up, down] = [span(build), span(remove)];
    const vague = build.some((t) => bad.has(t));
    lives.set(id, { ...(up ? { up } : {}), ...(down ? { down } : {}), ...(vague ? { vague: true as const } : {}) });
    if (up && down && down.from <= up.to) undone.push(id);
    if (build.length > 1 || remove.length > 1) shared.push({ id, tasks: [...(build.length > 1 ? build : []), ...(remove.length > 1 ? remove : [])] });
    if (up) {
      // 마지막에 끝나는 일. 같은 날이면 뒤에 적힌 것
      const end = build.filter((t) => !bad.has(t)).reduce((m, t) => (t.end! >= m.end! ? t : m));
      (last.get(end) ?? last.set(end, []).get(end)!).push(id);
    } else if (build.length) loose.add(id);
  }

  const dated = plan.tasks.filter((t) => !bad.has(t));
  const calOf = calendarsOf(plan);
  const rested = plan.tasks.some((t) => calOf(t)) || !!plan.rest;
  const range = dated.length ? { from: dated.reduce((m, t) => Math.min(m, t.start!), Infinity), to: dated.reduce((m, t) => Math.max(m, t.end!), -Infinity) } : undefined;
  const lines = new Map<ExpressId, BillPart[]>();
  for (const p of site.priced) (lines.get(p.id) ?? lines.set(p.id, []).get(p.id)!).push(p);
  const weeks = new Map<Day, Week>();
  const week = (d: Day): Week => ((w) => weeks.get(w) ?? weeks.set(w, { day: w, tasks: [], built: [], removed: [], concrete: 0, mold: 0, parts: [] }).get(w)!)(weekOf(d));
  for (const t of dated) for (let d = weekOf(t.start!); d <= t.end!; d += 7) week(d).tasks.push(t);
  const load = (to: Pick<Week, 'concrete' | 'mold' | 'parts'>, id: ExpressId, part: number): void => {
    const e = site.at.get(id);
    to.concrete += (e?.concrete ?? 0) * part;
    to.mold += (e?.mold ?? 0) * part;
    for (const p of lines.get(id) ?? []) to.parts.push(part === 1 ? p : { ...p, amounts: Object.fromEntries(Object.entries(p.amounts).map(([k, v]) => [k, v * part])) });
  };
  for (const [t, ids] of last) {
    for (const id of ids) week(t.end!).built.push(id);
    if (!plan.spread) {
      for (const id of ids) load(week(t.end!), id, 1);
      continue;
    }
    // 쉬는 날에만 하는 일은 그 날들에 고르게 싣는다
    const cal = calOf(t);
    const works = cal?.works(t.start!, t.end!) ? cal.works : (a: Day, z: Day): number => z - a + 1;
    const long = works(t.start!, t.end!);
    for (let d = weekOf(t.start!); d <= t.end!; d += 7) {
      const days = works(Math.max(d, t.start!), Math.min(d + 6, t.end!));
      if (days) for (const id of ids) load(week(d), id, days / long);
    }
  }
  for (const [id, { down }] of lives) if (down) week(down.to).removed.push(id);
  const rest: PlanFound['loose'] = { built: [...loose], concrete: 0, mold: 0, parts: [] };
  for (const id of loose) load(rest, id, 1);

  const byId = new Map(plan.tasks.map((t) => [t.id, t]));
  let unsure = 0;
  const backward = plan.tasks.flatMap((task) =>
    task.before.flatMap(({ id, tie, lag }): Backward[] => {
      const before = byId.get(id);
      if (!before) return [];
      if (bad.has(task) || bad.has(before) || lag === null) return unsure++, [];
      const days = early({ start: before.start!, end: before.end! }, { start: task.start!, end: task.end! }, tie, lag ?? 0, calOf(task)?.back);
      return days ? [{ task, before, tie, ...(lag ? { lag } : {}), days }] : [];
    }),
  );
  const rests = floatingIn(site, lives);
  return {
    site, plan, of, lives, rested, ...(range ? { range } : {}), weeks: [...weeks.values()].sort((a, b) => a.day - b.day), loose: rest, flaws, backward, unsure, ...rests,
    free: site.elements.filter((e) => !by.has(e.id)),
    shared,
    undone,
    empty: plan.tasks.filter((t) => t.job !== 'none' && !of.get(t.id)!.length),
    weekend: dated.filter((t) => ((rests) => rests(t.start!) || rests(t.end!))(calOf(t)?.rests ?? (rested ? () => false : isWeekend))),
    resting: dated.filter((t) => !t.point && calOf(t)?.works(t.start!, t.end!) === 0),
    missing,
  };
}

/** 받치는 것 없이 서 있는 부재들. 일의 양: 받치는 것이 달라지는 날의 수 × 부재의 수 */
function floatingIn({ rests, molds }: PlanSite, lives: ReadonlyMap<ExpressId, Life>): Pick<PlanFound, 'floating' | 'unheld'> {
  if (!rests) return { floating: [], unheld: 0 };
  const { ids } = rests;
  // 땅의 높이에 놓였고 밑에 닿은 것이 없는 부재(기초 없이 그린 기둥)는 땅이 받친다. 곁의 벽을 헐어도 뜨지 않는다
  const list = rests.list.map((r) => (r && r.low <= molds.rule.ground + 0.05 && r.on.every((x) => x.level) ? { ...r, on: [] } : r));
  const mine = ids.map((id) => lives.get(id));
  /** 그날 틀림없이 없는지: 일이 시작하지 않았거나 철거가 끝났다 */
  const absent = (i: number, day: Day): boolean => ((s) => s === 'later' || s === 'gone')(stateOn(mine[i], day));
  const days = [...new Set(mine.flatMap((m) => [...(m?.up ? [m.up.from, m.up.to] : []), ...(m?.down ? [m.down.to + 1] : [])]))].sort((a, b) => a - b);
  const known = new Map<Day, (i: number) => boolean>();
  const stands = (i: number, day: Day): boolean => (known.get(day) ?? known.set(day, standing(list, (k) => !absent(k, day))).get(day)!)(i);
  /** 처음부터 서 있던 것은 그날 서 있다: 무엇이 헐릴 때부터만 본다 */
  const razed = mine.reduce((m, x) => (x?.down ? Math.min(m, x.down.to + 1) : m), Infinity);
  let unheld = 0;
  const floating: Floating[] = [];
  list.forEach((r, i) => {
    if (!r) return;
    const life = mine[i];
    if (!r.on.length) return void unheld++;
    // 날을 모르는 부재는 언제 서는지 모른다
    if (life?.vague && !life.up) return;
    const from = life?.up?.to ?? razed;
    const to = life?.down && (!life.up || life.down.to >= life.up.to) ? life.down.from - 1 : Infinity;
    let open: Floating | undefined;
    for (const d of days) {
      if (d < from || d > to) continue;
      const ok = stands(i, d);
      if (!ok && !open) {
        const gone = r.on.flatMap(({ to: k }) => (absent(k, d) ? [k] : []));
        // 곁의 것은 다 있는데 뜬 것: 이어진 것들을 밑에서 받칠 것이 없다
        const need = gone.length ? gone : [...new Set(around(list, i, (k) => !absent(k, d)).flatMap((j) => list[j]!.on.flatMap((x) => (!x.level && absent(x.to, d) ? [x.to] : []))))];
        floating.push((open = { id: ids[i]!, from: d, need: need.map((k) => ids[k]!), bare: !r.on.some((x) => !x.level && !absent(x.to, d)) }));
      } else if (ok && open) {
        open.to = d - 1;
        open = undefined;
      }
    }
    if (open && to !== Infinity) open.to = to;
  });
  return { floating: floating.sort((a, b) => a.from - b.from), unheld };
}

/** 고른 부재의 GlobalId마다의 요소(처음 연 파일) */
export async function pickedIn({ client }: Pick<CutHost, 'client'>, plan: Plan, known: Map<string, ExpressId>): Promise<Map<string, ExpressId>> {
  const ask = [...new Set(plan.tasks.flatMap((t) => t.picks))].filter((g) => !known.has(g));
  if (ask.length) {
    const got = await client.query<Uint32Array>({ q: 'byGuid', guids: ask }).catch(() => null);
    got?.forEach((id, i) => known.set(ask[i]!, id));
  }
  return known;
}
/** 화면에 그릴 요소들: 부재와 그것을 이루는 부품. 겹친 파일의 것은 화면의 보이기 상태가 다루지 않는다 */
export const drawnOf = (tree: CutHost['tree'], id: ExpressId): readonly ExpressId[] => (fileOf(id) ? [] : ((n) => (n >= 0 ? tree.subtreeIds(n) : [ownId(id)]))(tree.nodeOf(id)));
