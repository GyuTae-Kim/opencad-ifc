/**
 * 재료마다의 양을 더하고 장부의 단가를 매긴다(93차 물량 내역서 · 99차 견적, 순수 — DOM 없음). 모으는 것은 billjobs.ts, 장부를 기억하는 것은 billprices.ts, 돈의 셈은 money.ts, 종이와 CSV는 billsheet.ts.
 *
 * - 줄 하나는 재료 하나와 재는 것 하나(부피 · 넓이 · 길이 · 무게 · 개수)다. 양은 번호마다, 층마다 유효 숫자 다섯 자리로 적은 값을 더한 것이라 표의 수를 더한 것과 같고, 저마다의 종류표에 적힌 값과도 같다
 * - 무게는 밀도를 아는 재료만 부피에 곱해 낸다. 장부에 넣은 밀도가 파일에 적힌 것에 앞선다(99차)
 * - 설비 물량표(94차 — servicejobs.ts)도 같은 줄이다: 재료 대신 품목(갈래 · 크기 · 재료)이고, 번호 대신 계통이다
 * - 금액: 할증한 양 × 단가이고, 합은 적은 금액을 더한 것이다. 단가는 재료마다 재는 것 하나에만 매기고, 무엇의 단가인지(m³ · t …)를 함께 기억한다: 단위가 다른 파일에서는 양을 단가의 단위로 바꿔 곱한다(99차)
 * - 층마다 나눠 적으면 금액도 층마다 셈하고, 재료의 금액은 그것을 더한 것이다. 그래야 적힌 수를 어느 쪽으로 더해도 맞는다
 * - 금액을 적지 못한 재료는 까닭을 적는다: 단가를 넣지 않음, 매길 것을 재지 못함, 밀도를 모름, 단가의 화폐가 다름. 합에 들지 않는다
 */
import type { ExpressId, RunForm, ServiceKind } from '../contracts';
import type { BillFound } from './billjobs';
import type { JoineryFloor } from './joinery';
import { amountOf, sumOf, wasted, type Cash } from './money';

export const MEASURES = ['volume', 'area', 'length', 'weight', 'count'] as const;
export type Measure = (typeof MEASURES)[number];
/** mold는 거푸집(101차 — moldjobs.ts): stuff가 갈래의 글(moldname.ts)이다. soil은 흙(133차 — soilname.ts) */
export type Group = 'stuff' | 'mold' | 'soil' | 'finish' | 'joinery' | ServiceKind;
/** 단면 하나의 꼴과 크기(m) */
export interface RunSize {
  form: RunForm;
  w: number;
  h: number;
}
/** 설비의 품목(94차): 이름을 지을 것들. 크기는 관이면 제 것 하나, 이음쇠와 밸브면 닿은 관들의 것(큰 것부터) */
export interface ServiceTag {
  cls: string;
  pre: string;
  type: string;
  sizes: readonly RunSize[];
  /** 단면이 달라지는 관의 작은 쪽 */
  least?: RunSize;
  /** 잰 크기와 다른 호칭 */
  nominal?: readonly number[];
  /** 이 요소에는 호칭이 적혀 있지 않고 같은 관의 것을 따랐다(95차) */
  silent?: true;
  /** 보온의 두께(모르면 null)와 그것이 덮은 관들의 크기 */
  thick?: number | null;
  on?: readonly RunSize[];
}
/** 요소 하나에서 재료 하나의 몫(m³ · m² · m · 개). miss는 재지 못한 것 */
export interface BillPart {
  id: ExpressId;
  mark: string;
  floor: JoineryFloor | null;
  group: Group;
  stuff: string;
  /** stuff가 화면 낱말이다 */
  word?: true;
  /** 문과 창 */
  size?: { door: boolean; w: number; h: number };
  /** 설비의 품목과, 같은 품목을 찾는 열쇠 */
  svc?: ServiceTag;
  tag?: string;
  /** 파일에 적힌 길이(m)와, 파일의 치수나 수량이 형상과 다른지 */
  told?: number;
  odd?: true;
  /** 재지 못한 까닭(사전 열쇠) */
  why?: string;
  /** 크기를 모르는 입구가 있는 이음쇠 */
  blind?: true;
  /** 파일에 적힌 무게(kg, 가공한 데를 뺀 것이면 net)와 이 요소의 온 부피(m³ — 99차) */
  heft?: { kg: number; net: boolean; volume: number };
  amounts: Partial<Record<Exclude<Measure, 'weight'>, number>>;
  miss: readonly Measure[];
}
/** 단위 하나: 기호와 SI로 바꾸는 배 */
export interface Per {
  symbol: string;
  toSI: number;
}
/** 장부의 한 줄: 무엇에 매기는지, 단가(음수는 공제), 할증률(%). 99차부터 단가의 단위(없으면 연 파일의 것)와 화폐, 밀도(kg/m³), 공종 */
export interface Price {
  by: Measure;
  price?: number;
  waste: number;
  per?: Per;
  cur?: string;
  density?: number;
  trade?: string;
}
/** 장부: 품목의 열쇠마다의 줄, 다른 이름을 어느 줄로 볼지(빈 글이면 다른 재료라고 답한 것), 화폐, 층마다 나눌지 */
export interface Ledger {
  prices?: ReadonlyMap<string, Price>;
  alias?: ReadonlyMap<string, string>;
  cash?: Cash;
  floors?: boolean;
  /** 공종마다 모을지(장부에 공종이 하나라도 있을 때) */
  trades?: boolean;
}
/** 금액을 적지 못한 까닭 */
export const SKIPS = ['price', 'measure', 'density', 'currency'] as const;
export type Skip = (typeof SKIPS)[number];
export interface Cost {
  price: number;
  waste: number;
  /** 단가의 단위. 파일의 단위와 다르면 with는 이 단위로 바꾼 것이다 */
  per: Per;
  with: number;
  amount: number;
  /** 층마다 나눴으면 층마다의 것 */
  floors?: ReadonlyMap<string, { with: number; amount: number }>;
}
export interface BillLine {
  measure: Measure;
  /** 적은 양 */
  total: number;
  /** 번호마다: 층마다 적은 양과 그 합 */
  from: { mark: string; value: number; floors: ReadonlyMap<string, number> }[];
  floors: ReadonlyMap<string, number>;
  /** 이 줄에 매긴 단가가 있으면 할증한 양과 금액 */
  cost?: Cost;
}
export interface BillRow {
  /** 두 판에서 같은 재료를 찾고 단가를 기억하는 열쇠 */
  key: string;
  group: Group;
  stuff: string;
  word?: true;
  size?: NonNullable<BillPart['size']>;
  svc?: ServiceTag;
  tag?: string;
  parts: readonly BillPart[];
  /** 문과 창의 번호 */
  mark?: string;
  lines: BillLine[];
  ids: ReadonlySet<ExpressId>;
  /** 재지 못한 것: 무엇이, 번호마다 몇 개 */
  miss: { measure: Measure; marks: [string, number][] }[];
  /** 장부의 줄과, 거기 넣은 공종 */
  entry?: Price;
  trade?: string;
  /** 금액을 적지 못한 까닭. 금액이 있는데 매긴 것을 재지 못한 요소가 있으면 그 수(short) */
  skip?: Skip;
  /** skip(재지 못함 · 밀도 없음)에 더해 단가의 화폐도 다른지: 하나를 고쳐도 아직 금액이 나오지 않는다(100차) */
  foreign?: true;
  short?: number;
  /** 무게에 쓴 밀도(kg/m³). told는 그것과 다른, 파일에 적힌 밀도 */
  density?: { v: number; told?: number };
  /** 파일에 무게가 적힌 요소들: 적힌 무게의 합과, 같은 요소의 부피 × 밀도(밀도를 모르면 없다 — kg) */
  heft?: { count: number; kg: number; is?: number };
}
/** 적는 단위: SI에서 나눌 수와 기호 */
export type Units = Readonly<Record<Measure, Per>>;
/** 무게의 단가를 매길 수 있는 둘째 단위 */
export const TON: Per = { symbol: 't', toSI: 1000 };
export const unitsOf = ({ area, volume }: Pick<BillFound, 'area' | 'volume'>, toMetre: number): Units => ({
  volume,
  area,
  length: Math.abs(toMetre / 0.3048 - 1) < 1e-6 || Math.abs(toMetre / 0.0254 - 1) < 1e-6 ? { symbol: 'ft', toSI: 0.3048 } : { symbol: 'm', toSI: 1 },
  weight: { symbol: 'kg', toSI: 1 },
  count: { symbol: '', toSI: 1 },
});
const GROUPS: readonly Group[] = ['stuff', 'mold', 'soil', 'finish', 'joinery', 'pipe', 'duct', 'carrier', 'cable', 'flow', 'cover', 'fitting', 'device'];
/** 설비는 길이를 먼저 적는다 */
const RUNS: readonly Measure[] = ['length', 'area', 'count'];
const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
/** 여러 값을 더한 끝자리의 군더더기를 뗀다 */
const tidy = (v: number): number => Number(v.toFixed(9));
const five = (v: number): number => Number(v.toPrecision(5));

/** 요소의 재료와 방에 글로 적힌 마감은 이름이 같으면 장부의 같은 줄이다 */
const twin = (key: string): string => (key.startsWith('["finish",') ? key.replace('finish', 'stuff') : key.startsWith('["stuff",') ? key.replace('stuff', 'finish') : key);
/** 품목의 장부의 줄의 열쇠. 없으면 다른 이름으로 이은 것(alias) */
export function entryKey({ prices, alias }: Ledger, key: string): string | undefined {
  const own = [key, twin(key)].find((k) => prices?.has(k));
  if (own) return own;
  const to = alias?.get(key);
  return to && prices?.has(to) ? to : undefined;
}
/** 파일에 적힌 것이 이만큼 넘게 다르면 다르다고 한다 */
const APART = 0.01;

export function billRows({ parts, density, floors }: Pick<BillFound, 'parts' | 'density' | 'floors'>, units: Units, ledger: Ledger = {}): BillRow[] {
  const { prices, cash = {} } = ledger;
  const groups = new Map<string, BillPart[]>();
  for (const p of parts) {
    const key = JSON.stringify([p.group, p.stuff, ...(p.word ? [1] : p.size ? [p.size.door, Math.round(p.size.w * 1e3), Math.round(p.size.h * 1e3)] : []), ...(p.tag === undefined ? [] : [p.tag])]);
    // 폭과 높이가 같아도 번호가 다른 문과 창(여는 방식이 다른 것)은 다른 줄이다
    const own = groups.get(key);
    const to = p.size && own && own[0]!.mark !== p.mark ? `${key} ${p.mark}` : key;
    groups.get(to)?.push(p) ?? groups.set(to, [p]);
  }
  const order = new Map(floors.map((f, i) => [f.key, i]));
  const rows = [...groups].map(([key, list]): BillRow => {
    const { group, stuff, word, size, mark, svc, tag } = list[0]!;
    const at = entryKey(ledger, key);
    const entry = at === undefined ? undefined : prices!.get(at);
    const told = group === 'stuff' && !word ? density.get(stuff) : undefined;
    const heavy = group === 'stuff' && !word ? (entry?.density ?? told) : undefined;
    const lines = (svc ? RUNS : MEASURES).flatMap((measure): BillLine[] => {
      const by = new Map<string, Map<string, number>>();
      for (const p of list) {
        const v = measure === 'weight' ? (heavy && p.amounts.volume !== undefined ? p.amounts.volume * heavy : undefined) : p.amounts[measure];
        if (v === undefined) continue;
        const own = by.get(p.mark) ?? new Map<string, number>();
        by.set(p.mark, own);
        const at = p.floor?.key ?? '';
        own.set(at, (own.get(at) ?? 0) + v);
      }
      if (!by.size) return [];
      const from = [...by].map(([m, l]) => {
        const own = new Map([...l].sort(([a], [b]) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity)).map(([f, v]): [string, number] => [f, five(v / units[measure].toSI)]));
        return { mark: m, value: tidy([...own.values()].reduce((s, v) => s + v, 0)), floors: own };
      });
      from.sort((a, b) => natural.compare(a.mark, b.mark));
      const each = new Map<string, number>();
      for (const f of [...floors.map((x) => x.key), '']) ((l) => l.length && each.set(f, tidy(l.reduce((s, v) => s + v, 0))))(from.flatMap((x) => x.floors.get(f) ?? []));
      const total = tidy(from.reduce((s, x) => s + x.value, 0));
      return [{ measure, total, from, floors: each }];
    });
    const miss = (svc ? RUNS : MEASURES).flatMap((measure) => {
      const by = new Map<string, number>();
      for (const p of list) if (p.miss.includes(measure)) by.set(p.mark, (by.get(p.mark) ?? 0) + 1);
      return by.size ? [{ measure, marks: [...by].sort(([a], [b]) => natural.compare(a, b)) }] : [];
    });
    const row: BillRow = { key, group, stuff, ...(word ? { word } : {}), ...(size ? { size, mark: mark! } : {}), ...(svc ? { svc, tag: tag! } : {}), parts: list, lines, ids: new Set(list.map((p) => p.id)), miss };
    if (entry) row.entry = entry;
    if (entry?.trade) row.trade = entry.trade;
    if (heavy && lines.some((l) => l.measure === 'weight')) row.density = { v: heavy, ...(told && Math.abs(told - heavy) > 1e-6 * heavy ? { told } : {}) };
    // 파일의 무게와는 그것이 적힌 요소끼리 견준다. 겹친 데를 넘겨주기 전의 온 부피다
    const hefts = list.flatMap((p) => p.heft ?? []);
    if (hefts.length && group === 'stuff') row.heft = { count: hefts.length, kg: hefts.reduce((s, h) => s + h.kg, 0), ...(heavy ? { is: hefts.reduce((s, h) => s + h.volume * heavy, 0) } : {}) };
    price(row, ledger, units, cash);
    return row;
  });
  return rows.sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || Number(!!a.word) - Number(!!b.word) || (a.mark && b.mark ? Number(b.size!.door) - Number(a.size!.door) || natural.compare(a.mark, b.mark) : 0) || (a.svc && b.svc && a.group !== 'cover' && !/^(pipe|duct|carrier|cable|flow)$/.test(a.group) ? natural.compare(a.tag!, b.tag!) : 0) || natural.compare(a.stuff, b.stuff) || (a.tag && b.tag ? natural.compare(a.tag, b.tag) : 0) || a.key.localeCompare(b.key));
}
/** 파일에 적힌 무게가 부피 × 밀도와 다른지 */
export const heftOff = ({ heft }: BillRow): boolean => heft?.is !== undefined && Math.abs(heft.kg - heft.is) > APART * Math.max(heft.kg, heft.is);
/** 장부의 줄로 금액을 매기거나, 매기지 못한 까닭을 적는다 */
function price(row: BillRow, { floors: split }: Ledger, units: Units, cash: Cash): void {
  const { entry, lines } = row;
  if (entry?.price === undefined) return void (row.skip = 'price');
  const line = lines.find((l) => l.measure === entry.by);
  const foreign = !!entry.cur && !!cash.sign && entry.cur !== cash.sign;
  if (!line) return void ((row.skip = entry.by === 'weight' && row.group === 'stuff' && lines.some((l) => l.measure === 'volume') ? 'density' : 'measure'), foreign && (row.foreign = true));
  if (foreign) return void (row.skip = 'currency');
  const per = entry.per ?? units[entry.by];
  const ratio = Math.abs(units[entry.by].toSI / per.toSI - 1) < 1e-12 ? 1 : units[entry.by].toSI / per.toSI;
  const of = (v: number): { with: number; amount: number } => ((w) => ({ with: w, amount: amountOf(w, entry.price!, cash) }))(wasted(v, entry.waste, ratio));
  const base = { price: entry.price, waste: entry.waste, per };
  if (split && line.floors.size) {
    const floors = new Map([...line.floors].map(([f, v]) => [f, of(v)]));
    line.cost = { ...base, with: sumOf([...floors.values()].map((x) => x.with)), amount: sumOf([...floors.values()].map((x) => x.amount)), floors };
  } else line.cost = { ...base, ...of(line.total) };
  const short = row.miss.find((m) => m.measure === (entry.by === 'weight' ? 'volume' : entry.by))?.marks.reduce((s, [, n]) => s + n, 0);
  if (short) row.short = short;
}
/** 금액을 적지 못한 까닭들 */
export const skipsOf = ({ skip, foreign }: BillRow): Skip[] => (skip ? [skip, ...(foreign ? (['currency'] as const) : [])] : []);
export const costIn = (row: BillRow): Cost | undefined => row.lines.find((l) => l.cost)?.cost;
/** 적은 금액의 합과, 금액이 있는 재료와 없는 재료의 수 */
export function costOf(rows: readonly BillRow[]): { sum: number; bare: number; priced: number } {
  const costs = rows.flatMap((r) => costIn(r)?.amount ?? []);
  return { sum: sumOf(costs), bare: rows.length - costs.length, priced: costs.length };
}
