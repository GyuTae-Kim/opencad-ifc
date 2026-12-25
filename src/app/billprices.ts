/**
 * 물량 내역서(93차)에 넣은 단가와 할증률, 층마다 나눌지를 기억한다(순수 — DOM 없음). 넣는 칸은 billdlg.ts.
 *
 * - 결정(2026-12-26): 파일마다가 아니라 재료의 이름마다 하나다. 같은 이름의 재료는 다른 파일에서도 같은 단가로 시작한다. 이 브라우저의 localStorage에만 두고 파일에는 적지 않는다
 * - 단가와 할증률을 앱이 정해 주지 않는다. 화폐도 묻지 않는다: 금액은 넣은 단가의 화폐다
 */
import { MEASURES, type Measure, type Price } from './bill';
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.prices';
/** 두는 재료의 수. 넘으면 오래전에 고친 것부터 버린다 */
const MOST = 2000;
type Kept = [key: string, by: Measure, price: number, waste: number];

export interface PriceBook {
  prices: Map<string, Price>;
  /** 층마다 나눠 적을지 */
  floors: boolean;
}
export function readPrices(): PriceBook {
  try {
    const x = JSON.parse(safeLocalStorage()?.getItem(KEY) ?? '{}') as { prices?: unknown; floors?: unknown };
    const list = Array.isArray(x?.prices) ? x.prices.filter((e): e is Kept => Array.isArray(e) && typeof e[0] === 'string' && MEASURES.includes(e[1] as Measure) && [e[2], e[3]].every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0)) : [];
    return { prices: new Map(list.map(([key, by, price, waste]) => [key, { by, price, waste }])), floors: x?.floors === true };
  } catch {
    return { prices: new Map(), floors: false };
  }
}
/** 기억한다. 하지 못했으면 false */
export function keepPrices({ prices, floors }: PriceBook): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(KEY, JSON.stringify({ prices: [...prices].slice(-MOST).map(([key, p]): Kept => [key, p.by, p.price, p.waste]), floors }));
    return !!to;
  } catch {
    return false;
  }
}
