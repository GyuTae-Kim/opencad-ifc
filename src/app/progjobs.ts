/**
 * 진도와 기성(110차)의 셈(순수 — DOM 없음): 적은 표시를 물량 내역서의 양과 단가에 곱해, 층 · 공종 · 재료마다 전체와 지난번까지와 이번과 누계와 남은 것을 낸다. 표시는 progbook.ts, 양은 billjobs.ts · bill.ts, 부재는 inspectjobs.ts, 일정은 planjobs.ts, 표는 progsheet.ts.
 *
 * - 양은 물량 내역서와 같은 것이다: 부재에서 재료마다의 몫(겹친 자리를 한 번만 센 것)에 그 부재의 그 공종의 누계 %를 곱해, 물량 내역서와 같은 셈(billRows)으로 더하고 매긴다. 그래서 모두 100 %면 물량 내역서의 층마다의 수와 꼭 같다
 * - 적은 수끼리 맞는다: 이번 = 누계 - 지난번까지, 남은 것 = 전체 - 누계다. 금액도 누계의 양에 매긴 금액에서 지난번까지의 금액을 뺀 것이라, 회차마다 끝수를 처리해도 더하면 누계의 금액이다
 * - 지난번까지: 마감한 회차를 고르면 그때 떠 둔 양과 금액이다. 마감한 뒤에 바뀐 것(지난 날짜로 적은 것 · 지운 것 · 모형의 양 · 단가)은 이번에 든다. 날짜를 고르면 그날까지 적은 것으로 셈한다
 * - 설비(111차): 배관 · 덕트 · 전선관 · 보온의 길이와 겉넓이, 이음쇠와 기구의 수는 설비 물량표(servicejobs.ts)의 줄과 같은 것이다. 하나하나가 부재다. 보온처럼 물량 내역서에도 재료로 든 것은 한쪽에서만 센다: 단가를 매긴 쪽, 가릴 수 없으면 설비 물량표
 * - 부재의 부품(켜 · 판)은 그 부재의 것이다. 방에 글로 적힌 마감은 방이 그 부재다. 겹친 파일의 부재는 표시할 수 없어 양에서도 뺀다
 * - 단가를 매기지 못했거나 재지 못한 것이 든 합은 「적어도」다. 까닭은 물량 내역서의 것이다
 * - 하는 그래프: 금액이 있으면 금액의 몫, 하나도 없으면 부재의 수의 몫이다. 일정의 줄은 부재마다 그것을 세우는 마지막 일이 끝나는 날에 모두 한 것으로 놓은 것이다
 * - 일의 양: 재료의 몫의 수 × (그 부재에 적은 것의 수), 층의 그림은 벽과 기둥의 수
 */
import type { ExpressId, ServiceKind } from '../contracts';
import { billRows, type BillPart, type BillRow, costIn, type Measure, skipsOf, type Skip, type Units, unitsOf } from './bill';
import type { BillFound } from './billjobs';
import type { PriceBook } from './billprices';
import { type Counted, type CutHost, floorsBy } from './cutjobs';
import { pacer } from './dxf';
import { type InspectElement, inspectSite, type InspectSite } from './inspectjobs';
import type { JoineryFloor } from './joinery';
import { sumOf } from './money';
import type { Act, Closing, Face, Progress } from './progbook';
import { Records } from './progbook';
import type { PartKind, Task } from './planbook';
import type { Day } from './plandays';
import type { PlanFound } from './planjobs';
import { outlineOf, type Segs } from './planarea';
import { fileOf, ownId, planElements } from './plancut';
import type { ServicesFound } from './servicejobs';
import { boxOf, Seats } from './shelf';
import { printOf } from './walkjobs';

/** 부재의 갈래: 골조와 마감, 또는 설비의 갈래(111차) */
export type ProgKind = PartKind | ServiceKind;

/** 표시하는 부재 하나와, 거기서 센 재료의 몫들 */
export interface ProgElement {
  id: ExpressId;
  key: string;
  mark: string;
  name: string;
  floor: JoineryFloor | null;
  kind: ProgKind;
  /** 설비인지와 그 계통들 */
  service?: true;
  systems?: readonly string[];
  /** 화면에 그리는 것들 */
  drawn: readonly ExpressId[];
  /** 공종(물량 내역서의 줄의 열쇠)마다의 몫들 */
  works: Map<string, BillPart[]>;
}
export interface ProgSite {
  elements: ProgElement[];
  byKey: ReadonlyMap<string, ProgElement>;
  of(id: ExpressId): ProgElement | undefined;
  /** 셈할 몫들(겹친 파일의 것을 뺀 것)과 그 부재 */
  parts: readonly BillPart[];
  owner: ReadonlyMap<BillPart, ProgElement>;
  workOf: ReadonlyMap<BillPart, string>;
  bill: BillFound;
  piped: ServicesFound;
  /** 전체의 줄들(층마다 매긴 것) */
  rows: readonly BillRow[];
  units: Units;
  book: PriceBook;
  floors: readonly JoineryFloor[];
  /** 겹친 파일의 것이라 넣지 않은 요소의 수 */
  far: number;
  /** 물량 내역서와 설비 물량표에 모두 있어 한쪽에서만 센 것의 수 */
  both: number;
  /** 층(열쇠)마다 벽과 기둥처럼 바닥에서 선 부재가 위에서 보아 차지한 자리 */
  prints: ReadonlyMap<string, readonly { e: ProgElement; segs: Segs }[]>;
}
/** 층의 그림에 그리는 높이(바닥에서 — m) */
const [LOW, HIGH] = [0.5, 1.5];

/** 부재와 양을 모은다. 그만두었거나 해석이 멈췄으면 null */
export async function progressSite(host: CutHost, stopped: () => boolean, counted: Counted, book: PriceBook): Promise<ProgSite | null> {
  const built = await counted.billed(stopped, false);
  const seen = built && (await inspectSite(host, stopped, counted));
  const piped = seen && (await counted.services(stopped));
  if (!piped || stopped()) return null;
  const { tree, index } = host;
  const units = unitsOf(built, index.lengthUnit.toMetre);
  const ledger = { ...book, floors: true };
  const { parts, both } = once(built.parts.filter((p) => !fileOf(p.id)), piped.parts.filter((p) => !fileOf(p.id)), (own) => billRows({ ...built, parts: own }, units, ledger));
  const floorKeys = new Set(built.floors.map((f) => f.key));
  const bill: BillFound = { ...built, floors: [...built.floors, ...piped.floors.filter((f) => !floorKeys.has(f.key))].sort((a, b) => (a.house ?? '').localeCompare(b.house ?? '') || a.z - b.z) };
  const rows = billRows({ ...bill, parts }, units, ledger);
  const pipes = new Map(parts.flatMap((p) => (p.svc ? [[p.id, p] as const] : [])));
  // 점검의 부재에 없는 것(철근 · 방에 글로 적힌 마감): 그 요소가 부재다
  const lone = [...new Set(parts.map((p) => p.id))].filter((id) => !seen.of(id));
  const guids = lone.length ? await host.client.query<string[]>({ q: 'guids', ids: Uint32Array.from(lone, ownId) }).catch(() => null) : [];
  if (!guids || stopped()) return null;
  const by = new Map<ExpressId, ProgElement>();
  const byKey = new Map<string, ProgElement>();
  const floorOf = floorsBy(host, undefined);
  const make = (key: string, e: Pick<ProgElement, 'id' | 'mark' | 'name' | 'floor' | 'kind' | 'service' | 'systems'>, drawn: readonly ExpressId[]): ProgElement => {
    let own = key;
    for (let n = 2; byKey.has(own); n++) own = `${key}#${n}`;
    const x: ProgElement = { id: e.id, key: own, mark: e.mark, name: e.name, floor: e.floor, kind: e.kind, ...(e.service ? { service: e.service, systems: e.systems! } : {}), drawn, works: new Map() };
    byKey.set(own, x);
    return x;
  };
  const wholes = new Map<InspectElement, ProgElement>();
  /** 설비면 갈래와 계통 */
  const piping = (pipe: BillPart): Pick<ProgElement, 'kind' | 'service' | 'systems'> => ({ kind: pipe.group as ServiceKind, service: true, systems: pipe.mark ? pipe.mark.split(' + ').map((x) => x.trim()) : [] });
  lone.forEach((id, i) => {
    const n = tree.nodeOf(id);
    const pipe = pipes.get(id);
    by.set(id, make(guids[i] || `#${id}`, { id, mark: '', name: n >= 0 ? tree.label(n) : `#${id}`, floor: pipe ? pipe.floor : floorOf(id), kind: 'other', ...(pipe ? piping(pipe) : {}) }, n >= 0 ? tree.subtreeIds(n) : [id]));
  });
  const elementOf = (id: ExpressId): ProgElement => {
    const own = by.get(id);
    if (own) return own;
    const e = seen.of(id)!;
    const pipe = pipes.get(e.id);
    return wholes.get(e) ?? wholes.set(e, make(e.key, pipe ? { ...e, ...piping(pipe) } : e, seen.drawn(e))).get(e)!;
  };
  const [owner, workOf] = [new Map<BillPart, ProgElement>(), new Map<BillPart, string>()];
  for (const r of rows)
    for (const p of r.parts) {
      const e = elementOf(p.id);
      // 설비의 mark는 번호가 아니라 계통이다
      if (!e.mark && !p.svc) e.mark = p.mark;
      (e.works.get(r.key) ?? e.works.set(r.key, []).get(r.key)!).push(p);
      owner.set(p, e);
      workOf.set(p, r.key);
    }
  const elements = [...byKey.values()].filter((e) => e.works.size);
  const known = new Map(elements.flatMap((e) => e.drawn.map((id) => [id, e] as const)));
  const prints = await pacer(() => !stopped())(standing(host, floorOf.all, new Map([...known].filter(([, e]) => !e.service))));
  if (!prints || stopped()) return null;
  return { elements, byKey: new Map(elements.map((e) => [e.key, e])), of: (id) => known.get(id), parts, owner, workOf, bill, piped, rows, units, book, floors: floorOf.all, both, far: new Set([...built.parts, ...piped.parts].flatMap((p) => (fileOf(p.id) ? [p.id] : []))).size, prints };
}
/** 물량 내역서의 몫과 설비 물량표의 몫을 함께: 둘에 모두 있는 요소(관을 덮은 보온)는 한쪽의 것만 남긴다 */
function once(bill: readonly BillPart[], piped: readonly BillPart[], rowsOf: (parts: BillPart[]) => BillRow[]): { parts: BillPart[]; both: number } {
  const pipes = new Set(piped.map((p) => p.id));
  const twice = new Set(bill.flatMap((p) => (pipes.has(p.id) ? [p.id] : [])));
  if (!twice.size) return { parts: [...bill, ...piped], both: 0 };
  const paid = (l: readonly BillPart[]): Set<ExpressId> => new Set(rowsOf(l.filter((p) => twice.has(p.id))).flatMap((r) => (costIn(r) ? [...r.ids] : [])));
  const [there, here] = [paid(bill), paid(piped)];
  const stays = new Set([...twice].filter((id) => there.has(id) && !here.has(id)));
  return { parts: [...bill.filter((p) => !twice.has(p.id) || stays.has(p.id)), ...piped.filter((p) => !stays.has(p.id))], both: twice.size };
}
function* standing({ builder }: Pick<CutHost, 'builder'>, floors: readonly JoineryFloor[], known: ReadonlyMap<ExpressId, ProgElement>): Generator<undefined, Map<string, { e: ProgElement; segs: Segs }[]>, void> {
  const out = new Map<string, { e: ProgElement; segs: Segs }[]>();
  for (const el of planElements(builder.products, builder.meshes, (id) => known.has(id), () => '')) {
    if (el.empty || !el.bbox) continue;
    const e = known.get(el.id)!;
    for (const f of floors) {
      if (!(el.bbox[2]! < f.z + HIGH && el.bbox[5]! > f.z + LOW)) continue;
      yield;
      const segs = yield* outlineOf([printOf(el, f.z + LOW, f.z + HIGH)], (has) => has(0));
      if (segs?.length) (out.get(f.key) ?? out.set(f.key, []).get(f.key)!).push({ e, segs });
    }
  }
  // 벽 속의 창과 문과 기둥은 저마다의 상태로 그린다: 벽의 자리에서 뺀다(110차 검토 — 하지 않은 창에 벽의 빗금이 지나갔다)
  for (const list of out.values()) {
    const set = list.filter((x) => x.e.kind === 'opening' || x.e.kind === 'column');
    const seats = new Seats(set.map((x) => boxOf(x.segs)));
    for (const x of list) {
      if (x.e.kind !== 'wall') continue;
      const own = seats.at(boxOf(x.segs)).map((k) => set[k]!.segs);
      if (!own.length) continue;
      yield;
      const left = yield* outlineOf([x.segs, ...own], (has) => has(0) && !own.some((_, k) => has(k + 1)));
      if (left?.length) x.segs = left;
    }
  }
  return out;
}

/** 부재의 크기를 한 글로: 재료마다 잰 양들. 적은 뒤에 양이 바뀌었는지 견준다 */
export const sizeOf = (e: ProgElement): string => [...e.works].map(([k, l]) => `${k}:${(['volume', 'area', 'length', 'count'] as const).map((m) => ((v) => (v ? Number(v.toPrecision(4)) : ''))(l.reduce((s, p) => s + (p.amounts[m] ?? 0), 0))).join(',')}`).sort().join(';');
/** 적어 둔 글의 양이 지금의 것과 같은지. 넷째 자리의 반올림은 다시 내보낸 파일에서 갈릴 수 있어(0.33115가 0.3311과 0.3312) 끝자리 하나까지는 같은 것이다(111차) */
export function sameSize(was: string, now: string): boolean {
  const cut = (s: string): { keys: string; nums: number[] } => {
    const nums: number[] = [];
    return { keys: s.replace(/:([\d.e+-]*),([\d.e+-]*),([\d.e+-]*),([\d.e+-]*)(?=;|$)/g, (_, ...v: string[]) => (nums.push(...v.slice(0, 4).map(Number)), ':')), nums };
  };
  const [a, b] = [cut(was), cut(now)];
  return a.keys === b.keys && a.nums.length === b.nums.length && a.nums.every((v, i) => ((m) => !m || Math.abs(v - b.nums[i]!) <= 1.01 * 10 ** (Math.floor(Math.log10(m)) - 3))(Math.max(v, b.nums[i]!)));
}
export const faceOf = (e: ProgElement): Face => [e.mark, e.name, e.floor?.name ?? '', sizeOf(e)];

/** 표에 넣을 때를 고른 것: 이번까지의 날과, 지난번(마감한 회차나 날짜, 없으면 처음) */
export interface Period {
  day: Day;
  from?: Closing | Day;
}
/** 줄 하나: 층과 재료와 재는 것. 양은 적는 단위의 것 */
export interface ProgLine {
  floor: string;
  /** 지금 모형에 있는 줄이면 */
  row?: BillRow;
  key: string;
  name?: string;
  trade: string;
  measure: Measure;
  unit: string;
  total: number;
  prev: number;
  cum: number;
  /** 금액을 매기는 줄인지와 그 금액들. 지난번에 금액이 없었으면 prevless */
  main: boolean;
  cost?: { price: number; per: string; total: number; prev: number; cum: number; prevless?: true };
  skips: readonly Skip[];
  /** 매길 것을 재지 못한 부재가 있다 */
  short?: true;
}
export type State = 'done' | 'now' | 'part' | 'left';
export const STATES: readonly State[] = ['done', 'now', 'part', 'left'];
export interface Sums {
  total: number;
  prev: number;
  cum: number;
  /** 매기지 못했거나 재지 못한 것이 든 칸들 */
  least: { total: boolean; prev: boolean; now: boolean; cum: boolean };
}
export interface ProgFound {
  site: ProgSite;
  book: Progress;
  period: Period;
  lines: ProgLine[];
  /** 금액을 매긴 줄이 있는지 */
  priced: boolean;
  states: ReadonlyMap<ProgElement, State>;
  /** 적은 뒤에 양이 바뀐 부재, 이 모형에 없는 표시(열쇠), 이 부재에 이제 없는 공종에 적은 것의 수 */
  changed: { e: ProgElement; was: Face }[];
  missing: { key: string; face: Face | undefined }[];
  lost: number;
  /** 누계의 그래프: 날과 몫(0 ~ 1). by는 무엇의 몫인지 */
  curve: { by: 'cost' | 'count'; real: { day: Day; v: number }[]; plan: { day: Day; v: number }[] };
  tasks: TaskLine[] | null;
}
/** 적은 수끼리 뺀 끝자리의 군더더기를 뗀다 */
export const minus = (a: number, b: number): number => sumOf([a, 0 - b]);
/** 누계 %만큼의 몫. 0이어도 줄은 남긴다: 줄의 열쇠와 재는 것이 전체와 같게 */
const shared = (p: BillPart, pct: number): BillPart => (pct >= 100 ? p : { ...p, amounts: Object.fromEntries(Object.entries(p.amounts).map(([k, v]) => [k, (v * pct) / 100])) });

/** 어느 날(이나 어느 때까지 알던 것)의 줄들 */
function rowsAt(site: ProgSite, records: Records, day: Day): Map<string, BillRow> {
  const parts = site.parts.map((p) => shared(p, records.done(site.owner.get(p)!.key, site.workOf.get(p)!, day)));
  return new Map(billRows({ ...site.bill, parts }, site.units, { ...site.book, floors: true }).map((r) => [r.key, r]));
}
/** 표에 한 줄로 적을 것: 단가를 매긴 것, 없으면 물량 내역서의 첫째 양 */
const mainOf = (row: BillRow): Measure | undefined => (row.entry && row.lines.some((l) => l.measure === row.entry!.by) ? row.entry.by : row.lines[0]?.measure);
const spotOf = (floor: string, key: string, measure: string): string => JSON.stringify([floor, key, measure]);

function linesOf(site: ProgSite, records: Records, { day, from }: Period): ProgLine[] {
  const cum = rowsAt(site, records, day);
  const old = typeof from === 'number' ? rowsAt(site, records, from) : null;
  const kept = new Map(from !== undefined && typeof from !== 'number' ? from.lines.map((l) => [spotOf(l.floor, l.key, l.measure), l]) : []);
  /** 매길 것을 재지 못했는데 표시한 부재가 있는 줄과 층 */
  const blind = new Set<string>();
  for (const r of site.rows) for (const p of r.parts) if (p.miss.includes(((m) => (m === 'weight' ? 'volume' : m))(mainOf(r) ?? 'volume')) && records.done(site.owner.get(p)!.key, r.key, day) > 0) blind.add(`${r.key} ${p.floor?.key ?? ''}`);
  const floors = [...site.floors.map((f) => [f.key, f.name] as const), ['', ''] as const];
  const out: ProgLine[] = [];
  for (const [f, floor] of floors)
    for (const row of site.rows) {
      const main = mainOf(row);
      for (const l of row.lines) {
        const total = l.floors.get(f);
        if (total === undefined) continue;
        const [now, was] = [cum.get(row.key), old?.get(row.key)].map((r) => r?.lines.find((x) => x.measure === l.measure));
        const spot = spotOf(floor, row.key, l.measure);
        const had = kept.get(spot);
        kept.delete(spot);
        // 단위가 다른 파일이면 떠 둔 수를 지금의 단위로
        const { symbol: unit, toSI } = site.units[l.measure];
        const prev = had ? (Math.abs(had.toSI / toSI - 1) < 1e-9 ? had.value : Number(((had.value * had.toSI) / toSI).toPrecision(5))) : (was?.floors.get(f) ?? 0);
        const cost = l.cost && {
          price: l.cost.price, per: l.cost.per.symbol, total: l.cost.floors?.get(f)?.amount ?? 0,
          prev: had ? (had.amount ?? 0) : (was?.cost?.floors?.get(f)?.amount ?? 0),
          cum: now?.cost?.floors?.get(f)?.amount ?? 0,
          ...(had && had.amount === null && had.value ? { prevless: true as const } : {}),
        };
        out.push({ floor, row, key: row.key, trade: row.trade ?? '', measure: l.measure, unit, total, prev, cum: now?.floors.get(f) ?? 0, main: l.measure === main, ...(cost ? { cost } : {}), skips: l.measure === main ? skipsOf(row) : [], ...(blind.has(`${row.key} ${f}`) && l.measure === main ? { short: true as const } : {}) });
      }
    }
  // 마감한 뒤에 모형에서 사라진 줄: 지난번에 낸 것을 이번에 뺀다
  for (const l of kept.values()) {
    if (!l.value && !l.amount) continue;
    out.push({ floor: l.floor, key: l.key, name: l.name, trade: l.trade, measure: l.measure as Measure, unit: l.unit, total: 0, prev: l.value, cum: 0, main: l.main, ...(l.amount === null ? {} : { cost: { price: 0, per: '', total: 0, prev: l.amount, cum: 0 } }), skips: [] });
  }
  return out;
}
/** 줄들의 금액의 합 */
export function sumsOf(lines: readonly Pick<ProgLine, 'main' | 'cost' | 'short' | 'total' | 'prev' | 'cum'>[]): Sums {
  const own = lines.filter((l) => l.main);
  const bare = own.filter((l) => !l.cost || l.short);
  const add = (k: 'total' | 'prev' | 'cum'): number => sumOf(own.flatMap((l) => (l.cost ? [l.cost[k]] : [])));
  const some = (of: (l: (typeof lines)[number]) => number): boolean => bare.some((l) => of(l) !== 0 || l.short);
  return { total: add('total'), prev: add('prev'), cum: add('cum'), least: { total: some((l) => l.total), prev: some((l) => l.prev) || own.some((l) => l.cost?.prevless), now: some((l) => l.cum - l.prev), cum: some((l) => l.cum) } };
}

/** 부재 하나의 누계(%): 공종들의 가운데 */
export function overall(e: ProgElement, records: Records, day: Day): { least: number; most: number; mean: number } {
  const all = [...e.works.keys()].map((w) => records.done(e.key, w, day));
  return { least: all.reduce((m, v) => Math.min(m, v), 100), most: all.reduce((m, v) => Math.max(m, v), 0), mean: all.reduce((s, v) => s + v, 0) / (all.length || 1) };
}
/** 모든 공종을 마친 날(마치지 않았으면 없다) */
export function doneOn(e: ProgElement, records: Records): Day | undefined {
  let last = -Infinity;
  for (const w of e.works.keys()) {
    const at = records.steps(e.key, w).at(-1);
    if (!at || at.pct < 100) return undefined;
    last = Math.max(last, at.day);
  }
  return Number.isFinite(last) ? last : undefined;
}

export type Pace = 'late' | 'over' | 'early' | 'right' | 'doing' | 'ahead' | 'wait';
/** 일 하나와 견준 것: 부재의 수, 마친 것 · 하는 중인 것 · 표시가 없는 것, 마지막으로 마친 날, 어긋난 날 */
export interface TaskLine {
  task: Task;
  count: number;
  done: number;
  some: number;
  none: ProgElement[];
  left: ProgElement[];
  first?: Day;
  last?: Day;
  pace: Pace;
  days: number;
}
/** 일정과 견준다. 부재마다 그것을 세우는 일 가운데 마지막에 끝나는 일과 본다: 앞의 일(거푸집 · 철근)이 끝났는지는 부재의 표시로 알 수 없다 */
export function against(site: ProgSite, plan: PlanFound, records: Records, day: Day): TaskLine[] {
  const ends = new Map<ProgElement, Task>();
  for (const t of plan.plan.tasks) {
    if (t.job !== 'build' || t.start === undefined || t.end === undefined || t.end < t.start) continue;
    for (const id of plan.of.get(t.id) ?? []) {
      const e = fileOf(id) ? undefined : site.of(id);
      if (e && !((was) => was && was.end! > t.end!)(ends.get(e))) ends.set(e, t);
    }
  }
  const by = new Map<Task, ProgElement[]>();
  for (const [e, t] of ends) (by.get(t) ?? by.set(t, []).get(t)!).push(e);
  return [...by].map(([task, list]): TaskLine => {
    const now = list.map((e) => ({ e, ...overall(e, records, day) }));
    const [done, none] = [now.filter((x) => x.least >= 100), now.filter((x) => x.most <= 0)];
    const days = done.map((x) => doneOn(x.e, records)!).filter((d) => d <= day);
    const starts = list.flatMap((e) => [...e.works.keys()].flatMap((w) => records.steps(e.key, w).slice(0, 1).map((s) => s.day))).filter((d) => d <= day);
    const last = days.length ? days.reduce((m, d) => Math.max(m, d), -Infinity) : undefined;
    const whole = done.length === list.length;
    const pace: Pace = whole ? (last! > task.end! ? 'over' : last! < task.end! ? 'early' : 'right') : day > task.end! ? 'late' : day < task.start! ? (none.length < list.length ? 'ahead' : 'wait') : 'doing';
    return {
      task, count: list.length, done: done.length, some: list.length - done.length - none.length, none: none.map((x) => x.e), left: now.filter((x) => x.least < 100).map((x) => x.e),
      ...(starts.length ? { first: starts.reduce((m, d) => Math.min(m, d), Infinity) } : {}), ...(last === undefined ? {} : { last }),
      pace, days: whole ? Math.abs(last! - task.end!) : pace === 'late' ? day - task.end! : 0,
    };
  }).sort((a, b) => a.task.end! - b.task.end! || a.task.start! - b.task.start!);
}

/** 몫 하나의 무게: 매긴 금액(끝수를 처리하지 않은 것) */
function costOfPart(row: BillRow, p: BillPart, units: Units): number {
  const { entry } = row;
  if (!costIn(row) || entry?.price === undefined) return 0;
  const v = entry.by === 'weight' ? (p.amounts.volume ?? 0) * (row.density?.v ?? 0) : (p.amounts[entry.by] ?? 0);
  return ((v / (entry.per ?? units[entry.by]).toSI) * entry.price * (100 + entry.waste)) / 100;
}
function curveOf(site: ProgSite, records: Records, day: Day, plan: PlanFound | null): ProgFound['curve'] {
  const weights = new Map<ProgElement, Map<string, number>>();
  let all = 0;
  for (const r of site.rows) for (const p of r.parts) ((e, w) => ((m) => m.set(r.key, (m.get(r.key) ?? 0) + w))(weights.get(e) ?? weights.set(e, new Map()).get(e)!))(site.owner.get(p)!, ((v) => ((all += v), v))(costOfPart(r, p, site.units)));
  const by = all > 0 ? 'cost' : 'count';
  if (by === 'count') {
    all = site.elements.length;
    for (const m of weights.values()) for (const k of m.keys()) m.set(k, 1 / m.size);
  }
  const add = (list: Iterable<readonly [Day, number]>): { day: Day; v: number }[] => {
    const at = new Map<Day, number>();
    for (const [d, v] of list) at.set(d, (at.get(d) ?? 0) + v);
    let sum = 0;
    return [...at].sort((a, b) => a[0] - b[0]).map(([d, v]) => ({ day: d, v: (sum += v) / (all || 1) }));
  };
  const real = add([...weights].flatMap(([e, m]) => [...m].flatMap(([w, v]) => records.steps(e.key, w).filter((s) => s.day <= day).map((s, i, l): readonly [Day, number] => [s.day, (v * (s.pct - (l[i - 1]?.pct ?? 0))) / 100]))));
  const due = new Map<ProgElement, Day>();
  for (const [id, l] of plan?.lives ?? []) ((e) => e && l.up && due.set(e, Math.max(due.get(e) ?? -Infinity, l.up.to)))(fileOf(id) ? undefined : site.of(id));
  return { by, real, plan: add([...due].map(([e, d]): readonly [Day, number] => [d, [...weights.get(e)!.values()].reduce((s, v) => s + v, 0)])) };
}

/** 그 때의 표를 만든다 */
export function progressOf(site: ProgSite, book: Progress, period: Period, plan: PlanFound | null): ProgFound {
  const records = new Records(book.acts);
  const { day, from } = period;
  // 지난번의 상태는 마감할 때 알던 것이다
  const past = from === undefined ? null : typeof from === 'number' ? { records, day: from } : { records: new Records(book.acts, from.at), day: from.day };
  const lines = linesOf(site, records, period);
  const states = new Map(site.elements.map((e): [ProgElement, State] => {
    const now = overall(e, records, day);
    const was = past ? overall(e, past.records, past.day) : { least: 0 };
    return [e, now.least >= 100 ? (was.least >= 100 ? 'done' : 'now') : now.most > 0 ? 'part' : 'left'];
  }));
  const keys = records.keys;
  const marked = keys.flatMap((k) => ((e) => (e ? [e] : []))(site.byKey.get(k)));
  return {
    site, book, period, lines, states,
    priced: lines.some((l) => l.cost),
    changed: marked.flatMap((e) => ((was) => (was && !sameSize(was[3], sizeOf(e)) ? [{ e, was }] : []))(book.faces[e.key])),
    missing: keys.filter((k) => !site.byKey.has(k)).map((key) => ({ key, face: book.faces[key] })),
    lost: marked.reduce((n, e) => n + records.works(e.key).filter((w) => !e.works.has(w)).length, 0),
    curve: curveOf(site, records, day, plan),
    tasks: plan && plan.plan.tasks.length ? against(site, plan, records, day) : null,
  };
}
export type { Act, InspectSite };
