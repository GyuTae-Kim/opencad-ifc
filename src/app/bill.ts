/**
 * 재료마다의 양을 더한다(93차 물량 내역서, 순수 — DOM 없음). 모으는 것은 billjobs.ts, 단가를 기억하는 것은 billprices.ts, 종이와 CSV는 billsheet.ts.
 *
 * - 줄 하나는 재료 하나와 재는 것 하나(부피 · 넓이 · 길이 · 무게 · 개수)다. 양은 번호마다, 층마다 유효 숫자 다섯 자리로 적은 값을 더한 것이라 표의 수를 더한 것과 같고, 저마다의 종류표에 적힌 값과도 같다
 * - 무게는 재질에 밀도가 적힌 것만 부피에 곱해 낸다
 * - 설비 물량표(94차 — servicejobs.ts)도 같은 줄이다: 재료 대신 품목(갈래 · 크기 · 재료)이고, 번호 대신 계통이다
 * - 금액: 할증한 양 × 단가를 0.01까지 적고, 합은 적은 금액을 더한 것이다. 단가는 재료마다 재는 것 하나에만 매긴다. 넣지 않은 재료는 「값 없음」이고 합에 들지 않는다
 */
import type { ExpressId, RunForm, ServiceKind } from '../contracts';
import type { BillFound } from './billjobs';
import type { JoineryFloor } from './joinery';

export const MEASURES = ['volume', 'area', 'length', 'weight', 'count'] as const;
export type Measure = (typeof MEASURES)[number];
export type Group = 'stuff' | 'finish' | 'joinery' | ServiceKind;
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
  amounts: Partial<Record<Exclude<Measure, 'weight'>, number>>;
  miss: readonly Measure[];
}
/** 단가 하나: 무엇에 매기는지, 값, 할증률(%) */
export interface Price {
  by: Measure;
  price: number;
  waste: number;
}
export interface BillLine {
  measure: Measure;
  /** 적은 양 */
  total: number;
  /** 번호마다: 층마다 적은 양과 그 합 */
  from: { mark: string; value: number; floors: ReadonlyMap<string, number> }[];
  floors: ReadonlyMap<string, number>;
  /** 이 줄에 매긴 단가가 있으면 할증한 양과 금액 */
  cost?: Price & { with: number; amount: number };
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
}
/** 적는 단위: SI에서 나눌 수와 기호 */
export type Units = Readonly<Record<Measure, { symbol: string; toSI: number }>>;
export const unitsOf = ({ area, volume }: Pick<BillFound, 'area' | 'volume'>, toMetre: number): Units => ({
  volume,
  area,
  length: Math.abs(toMetre / 0.3048 - 1) < 1e-6 || Math.abs(toMetre / 0.0254 - 1) < 1e-6 ? { symbol: 'ft', toSI: 0.3048 } : { symbol: 'm', toSI: 1 },
  weight: { symbol: 'kg', toSI: 1 },
  count: { symbol: '', toSI: 1 },
});
const GROUPS: readonly Group[] = ['stuff', 'finish', 'joinery', 'pipe', 'duct', 'carrier', 'cable', 'flow', 'cover', 'fitting', 'device'];
/** 설비는 길이를 먼저 적는다 */
const RUNS: readonly Measure[] = ['length', 'area', 'count'];
const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
/** 여러 값을 더한 끝자리의 군더더기를 뗀다 */
const tidy = (v: number): number => Number(v.toFixed(9));
const five = (v: number): number => Number(v.toPrecision(5));

export function billRows({ parts, density, floors }: Pick<BillFound, 'parts' | 'density' | 'floors'>, units: Units, prices: ReadonlyMap<string, Price> = new Map()): BillRow[] {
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
    const heavy = group === 'stuff' && !word ? density.get(stuff) : undefined;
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
      const price = prices.get(key);
      const all = price && tidy(total * (1 + price.waste / 100));
      return [{ measure, total, from, floors: each, ...(price && price.by === measure ? { cost: { ...price, with: all!, amount: Number((all! * price.price).toFixed(2)) } } : {}) }];
    });
    const miss = (svc ? RUNS : MEASURES).flatMap((measure) => {
      const by = new Map<string, number>();
      for (const p of list) if (p.miss.includes(measure)) by.set(p.mark, (by.get(p.mark) ?? 0) + 1);
      return by.size ? [{ measure, marks: [...by].sort(([a], [b]) => natural.compare(a, b)) }] : [];
    });
    return { key, group, stuff, ...(word ? { word } : {}), ...(size ? { size, mark: mark! } : {}), ...(svc ? { svc, tag: tag! } : {}), parts: list, lines, ids: new Set(list.map((p) => p.id)), miss };
  });
  return rows.sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || Number(!!a.word) - Number(!!b.word) || (a.mark && b.mark ? Number(b.size!.door) - Number(a.size!.door) || natural.compare(a.mark, b.mark) : 0) || (a.svc && b.svc && a.group !== 'cover' && !/^(pipe|duct|carrier|cable|flow)$/.test(a.group) ? natural.compare(a.tag!, b.tag!) : 0) || natural.compare(a.stuff, b.stuff) || (a.tag && b.tag ? natural.compare(a.tag, b.tag) : 0) || a.key.localeCompare(b.key));
}
/** 돈으로 읽는 수: 천 단위를 나누고 0.01까지 */
export const money = (v: number): string => v.toLocaleString('en-US', { maximumFractionDigits: 2 });
/** 적은 금액의 합과 단가를 넣지 않은 재료의 수 */
export function costOf(rows: readonly BillRow[]): { sum: number; bare: number; priced: number } {
  const costs = rows.flatMap((r) => r.lines.flatMap((l) => (l.cost ? [l.cost.amount] : [])));
  return { sum: Number(costs.reduce((s, v) => s + v, 0).toFixed(2)), bare: rows.length - costs.length, priced: costs.length };
}
