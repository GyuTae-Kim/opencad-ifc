/**
 * 견적의 돈(99차, 순수 — DOM 없음): 화폐 표시와 자릿수, 끝수 처리, 경비와 부가세. 재료마다 더하는 것은 bill.ts, 넣는 칸은 pricepanel.ts.
 *
 * - 십진수로 셈한다: 단가 1.005 × 100은 이진수로 100.49999…라 끝수가 손셈과 달라진다. 적은 수의 글을 그대로 곱하고 더하고, 끝수는 마지막에 한 번만 처리한다
 * - 적힌 수로 다시 셈해도 맞는다: 금액은 적은 양 × 적은 단가의 끝수를 처리한 것, 합은 적은 금액을 더한 것, 경비는 그 합의 몫, 부가세는 합에 경비를 더한 것의 몫이고 저마다 끝수를 처리한 뒤에 더한다
 * - 끝수는 반올림 · 올림 · 버림이고 음수(공제)는 부호를 떼고 처리한다: 1.5를 빼는 것과 더하는 것의 끝수가 같다
 * - 화폐도 자릿수도 앱이 정하지 않는다. 자릿수를 고르지 않으면 0.01까지 적고 끝의 0은 떼는, 99차 전의 꼴이다
 */
export const ROUNDS = ['near', 'up', 'down'] as const;
export type Round = (typeof ROUNDS)[number];
/** 넣은 것: 화폐 표시, 소수 자리, 끝수, 경비율과 부가세율(%) */
export interface Cash {
  sign?: string;
  digits?: number;
  round?: Round;
  extra?: number;
  vat?: number;
}
/** 십진수: n × 10^-e */
interface Dec {
  n: bigint;
  e: number;
}
const TEN = 10n;
/** 수의 글(String) 그대로 */
function dec(v: number): Dec {
  const [head, power = '0'] = String(v).split('e') as [string, string?];
  const [whole, part = ''] = head.split('.') as [string, string?];
  const e = part.length - Number(power);
  const n = BigInt(whole + part);
  return e < 0 ? { n: n * TEN ** BigInt(-e), e: 0 } : { n, e };
}
const times = (list: readonly number[]): Dec => list.map(dec).reduce((a, b) => ({ n: a.n * b.n, e: a.e + b.e }));
/** 소수 digits 자리까지 */
function cut({ n, e }: Dec, digits: number, round: Round): number {
  if (e <= digits) return Number(`${n}e-${e}`);
  const unit = TEN ** BigInt(e - digits);
  const size = n < 0n ? -n : n;
  const [whole, rest] = [size / unit, size % unit];
  const more = round === 'up' ? rest > 0n : round === 'near' && rest * 2n >= unit;
  const out = Number(`${whole + (more ? 1n : 0n)}e-${digits}`);
  return n < 0n && out ? -out : out;
}
/** 적은 수들을 그대로 더한다 */
export function sumOf(list: readonly number[]): number {
  const all = list.map(dec);
  const e = all.reduce((m, d) => Math.max(m, d.e), 0);
  return Number(`${all.reduce((s, d) => s + d.n * TEN ** BigInt(e - d.e), 0n)}e-${e}`);
}
const digitsOf = ({ digits }: Cash): number => digits ?? 2;
/** 양 × 단가의 금액 */
export const amountOf = (quantity: number, price: number, cash: Cash = {}): number => cut(times([quantity, price]), digitsOf(cash), cash.round ?? 'near');
/** 할증(%)하고 단위를 바꾼 양. 소수 셋째 자리나 유효 숫자 다섯 자리까지 적는다. 할증도 바꿀 단위도 없으면 그대로다 */
export function wasted(quantity: number, waste: number, ratio = 1): number {
  if (!waste && ratio === 1) return quantity;
  const own = times([quantity, sumOf([100, waste]), 0.01, ratio]);
  const size = Math.abs(Number(`${own.n}e-${own.e}`));
  return cut(own, size ? Math.min(12, Math.max(3, 4 - Math.floor(Math.log10(size)))) : 3, 'near');
}
/** 적은 금액의 합에 붙는 경비와 부가세, 모두 더한 것 */
export function withTax(supply: number, cash: Cash = {}): { extra: number; vat: number; total: number } {
  const part = (of: number, rate: number | undefined): number => (rate ? cut(times([of, rate, 0.01]), digitsOf(cash), cash.round ?? 'near') : 0);
  const extra = part(supply, cash.extra);
  const vat = part(sumOf([supply, extra]), cash.vat);
  return { extra, vat, total: sumOf([supply, extra, vat]) };
}

/** 화폐 기호는 앞에, 글로 적은 것(「원」 · 「CHF」)은 뒤에 */
const signed = (text: string, sign = ''): string => (!sign ? text : /^\p{Sc}$/u.test(sign) ? `${sign}${text}` : /^[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(sign) ? `${text}${sign}` : `${text} ${sign}`);
/** 자릿수의 짝마다 하나(112차): 수마다 새로 만들면 큰 내역서에서 글을 적는 일의 대부분이 이것이었다 */
const forms = new Map<string, Intl.NumberFormat>();
function formOf(least: number, most: number): Intl.NumberFormat {
  const key = `${least} ${most}`;
  return forms.get(key) ?? forms.set(key, new Intl.NumberFormat('en-US', { minimumFractionDigits: least, maximumFractionDigits: most })).get(key)!;
}
const spell = (v: number, least: number, most: number, sign?: string): string => `${v < 0 ? '-' : ''}${signed(formOf(least, most).format(Math.abs(v)), sign)}`;
/** 돈으로 읽는 수: 천 단위를 나누고, 고른 자릿수까지(고르지 않으면 0.01까지) */
export const money = (v: number, cash: Cash = {}): string => spell(v, cash.digits ?? 0, digitsOf(cash), cash.sign);
/** 단가: 넣은 자리까지 모두 적는다. 잘라 적으면 다시 곱한 것이 어긋난다 */
export const priceText = (v: number, { sign }: Cash = {}): string => spell(v, 0, 12, sign);
/** 늘고 준 돈 */
export const change = (v: number, cash: Cash = {}): string => `${v > 0 ? '+' : ''}${money(v, cash)}`;

/** 화폐의 이름(ISO 4217)에서 표시로. 모르면 이름 그대로 */
export const signOf = (code: string): string => ((c) => ({ KRW: '₩', USD: '$', EUR: '€', JPY: '¥', CNY: '¥', GBP: '£' })[c] ?? c)(code.trim().toUpperCase());

/** 읽은 것에서. 꼴이 아닌 것은 뺀다 */
export function cashOf(x: unknown): Cash {
  const f = (x ?? {}) as Partial<Record<keyof Cash, unknown>>;
  const rate = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
  return {
    ...(typeof f.sign === 'string' && f.sign.trim() ? { sign: f.sign.trim().slice(0, 12) } : {}),
    ...(Number.isInteger(f.digits) && (f.digits as number) >= 0 && (f.digits as number) <= 4 ? { digits: f.digits as number } : {}),
    ...(f.round === 'up' || f.round === 'down' ? { round: f.round } : {}),
    ...(rate(f.extra) ? { extra: f.extra } : {}),
    ...(rate(f.vat) ? { vat: f.vat } : {}),
  };
}
