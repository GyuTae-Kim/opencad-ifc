/**
 * 재료의 장부(93차 단가, 99차에 밀도 · 공종 · 단위 · 화폐)를 기억한다(순수 — DOM 없음). 넣는 칸은 pricepanel.ts, 표 프로그램과 주고받는 것과 비슷한 이름을 찾는 것은 pricelist.ts, 금액의 셈은 bill.ts · money.ts.
 *
 * - 결정(2026-12-26): 파일마다가 아니라 재료의 이름마다 하나다. 같은 이름의 재료는 다른 파일에서도 같은 단가로 시작한다. 이 브라우저의 localStorage에만 두고 파일에는 적지 않는다
 * - 단가와 할증률과 밀도와 공종을 앱이 정해 주지 않는다. 화폐를 고르지 않으면 금액은 넣은 단가의 화폐다
 * - 단가마다 무엇의 단가인지(m³ · ft³ · t …)와 넣을 때의 화폐를 함께 둔다(99차). 단위가 다른 파일에서 그 수를 그대로 곱하지 않고, 화폐가 다른 단가를 한 합에 더하지 않는다. 99차 전에 넣은 것에는 단위가 없어 연 파일의 단위로 본다
 * - 이름이 다른 재료를 장부의 줄과 이은 것(alias)도 기억한다. 사용자가 그렇다고 한 것만이고, 아니라고 한 것은 다시 묻지 않는다
 */
import { MEASURES, type Ledger, type Measure, type Per, type Price } from './bill';
import { cashOf } from './money';
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.prices';
/** 두는 재료의 수. 넘으면 오래전에 고친 것부터 버린다 */
const MOST = 2000;
/** 적는 꼴: 열쇠 · 무엇에 · 단가(없으면 null) · 할증률, 이어서 있는 것만 단위 · 화폐 · 밀도 · 공종 */
export type Kept = [key: string, by: Measure, price: number | null, waste: number, more?: { per?: [symbol: string, toSI: number]; cur?: string; density?: number; trade?: string }];

export interface PriceBook extends Ledger {
  prices: Map<string, Price>;
  /** 층마다 나눠 적을지, 공종마다 모을지 */
  floors: boolean;
  trades?: boolean;
  alias?: Map<string, string>;
}
const real = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const word = (v: unknown): v is string => typeof v === 'string' && !!v.trim();
export const keptOf = (key: string, { by, price, waste, per, cur, density, trade }: Price): Kept => {
  const more = { ...(per ? { per: [per.symbol, per.toSI] as [string, number] } : {}), ...(cur ? { cur } : {}), ...(density ? { density } : {}), ...(trade ? { trade } : {}) };
  return [key, by, price ?? null, waste, ...(Object.keys(more).length ? ([more] as const) : ([] as const))];
};
/** 읽은 줄 하나. 꼴이 아니면 없다 */
export function lineOf(x: unknown): [key: string, price: Price] | undefined {
  if (!Array.isArray(x) || typeof x[0] !== 'string' || !MEASURES.includes(x[1] as Measure) || !(x[2] === null || real(x[2])) || !real(x[3]) || x[3] < -100) return undefined;
  const { per, cur, density, trade } = (x[4] ?? {}) as Record<string, unknown>;
  const unit: Per | undefined = Array.isArray(per) && typeof per[0] === 'string' && real(per[1]) && per[1] > 0 ? { symbol: per[0], toSI: per[1] } : undefined;
  return [x[0], { by: x[1] as Measure, ...(x[2] === null ? {} : { price: x[2] as number }), waste: x[3], ...(unit ? { per: unit } : {}), ...(word(cur) ? { cur: cur.trim() } : {}), ...(real(density) && density > 0 ? { density } : {}), ...(word(trade) ? { trade: trade.trim() } : {}) }];
}
const pairs = (x: unknown): [string, string][] => (Array.isArray(x) ? x.filter((e): e is [string, string] => Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'string') : []);

/** 적어 둔 꼴(브라우저와 묶음의 틀이 같다) */
export interface Stored {
  prices: Kept[];
  floors: boolean;
  trades?: true;
  alias?: [string, string][];
  cash?: NonNullable<Ledger['cash']>;
}
export const storedOf = ({ prices, floors, trades, alias, cash }: PriceBook): Stored => ({ prices: [...prices].slice(-MOST).map(([key, p]) => keptOf(key, p)), floors, ...(trades ? { trades } : {}), ...(alias?.size ? { alias: [...alias].slice(-MOST) } : {}), ...(cash && Object.keys(cash).length ? { cash } : {}) });
export function bookIn(x: unknown): PriceBook {
  const f = (x ?? {}) as Partial<Record<keyof Stored, unknown>>;
  const [alias, cash] = [pairs(f.alias), cashOf(f.cash)];
  return { prices: new Map((Array.isArray(f.prices) ? f.prices : []).flatMap((e: unknown) => ((l) => (l ? [l] : []))(lineOf(e)))), floors: f.floors === true, ...(f.trades === true ? { trades: true } : {}), ...(alias.length ? { alias: new Map(alias) } : {}), ...(Object.keys(cash).length ? { cash } : {}) };
}
export function readPrices(): PriceBook {
  try {
    return bookIn(JSON.parse(safeLocalStorage()?.getItem(KEY) ?? '{}'));
  } catch {
    return bookIn({});
  }
}
/** 기억한다. 하지 못했으면 false */
export function keepPrices(book: PriceBook): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(KEY, JSON.stringify(storedOf(book)));
    return !!to;
  } catch {
    return false;
  }
}
