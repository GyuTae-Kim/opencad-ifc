/**
 * 공정의 날(102차, 순수 — DOM 없음): 적힌 글에서 날을 읽고, 주를 나누고, 앞선 일보다 먼저 하는지를 본다. 일을 기억하는 것은 planbook.ts, 표를 읽는 것은 plancsv.ts.
 *
 * - 날은 1970-01-01부터 센 수다. 시각과 시간대는 옮기지 않는다: 현장에서 적은 날 그대로다(`2026-03-02T23:00:00Z`도 3월 2일)
 * - 끝나는 날도 일하는 날이다. 시작과 끝이 모두 0시이고 적힌 기간이 두 때의 사이와 꼭 같으면 끝은 그 순간이므로 하루 앞이 마지막 날이다
 * - 「3/4/2026」은 어느 쪽이 달인지 한 줄로는 모른다. 표의 날을 모두 읽을 수 있는 차례가 하나뿐일 때만 그것으로 읽고, 둘 이상이면 사용자에게 묻는다(결정 2026-12-26)
 * - 없는 날(2월 30일)은 넘기지 않는다: 날이 아니다
 */
export type Day = number;
/** 수로만 적은 날의 차례 */
export const ORDERS = ['ymd', 'dmy', 'mdy'] as const;
export type DayOrder = (typeof ORDERS)[number];

const MS = 86_400_000;
export function dayOf(y: number, m: number, d: number): Day | undefined {
  if (y < 1900 || y > 2200) return undefined;
  const at = new Date(Date.UTC(y, m - 1, d));
  return at.getUTCFullYear() === y && at.getUTCMonth() === m - 1 && at.getUTCDate() === d ? at.getTime() / MS : undefined;
}
/** yyyy-mm-dd */
export const dayText = (d: Day): string => new Date(d * MS).toISOString().slice(0, 10);
/** 그 날이 든 주의 월요일(1970-01-01은 목요일) */
export const weekOf = (d: Day): Day => d - ((((d + 3) % 7) + 7) % 7);
export const isWeekend = (d: Day): boolean => d - weekOf(d) > 4;

const MONTHS = [/^jan/, /^(feb|fév)/, /^(mar|mär|maer|mrz)/, /^(apr|avr)/, /^(may|mai)/, /^(jun|juin)/, /^(jul|juil)/, /^(aug|aoû)/, /^sep/, /^(oct|okt)/, /^nov/, /^(dec|dez|déc)/];
const monthIn = (word: string): number => MONTHS.findIndex((m) => m.test(word)) + 1;
const year = (y: string): number => (y.length === 2 ? 2000 + Number(y) : Number(y));

/** 한 칸의 글이 뜻할 수 있는 날: 차례마다. 수로만 적은 것이 아니면 모든 차례에서 같다 */
export function daysIn(text: string): Partial<Record<DayOrder, Day>> | null {
  const s = text.normalize('NFKC').trim();
  const same = (d: Day | undefined): Partial<Record<DayOrder, Day>> | null => (d === undefined ? null : { ymd: d, dmy: d, mdy: d });
  // 표 프로그램의 날의 번호: 1899-12-30부터 센다
  if (/^\d{5}(\.\d+)?$/.test(s)) return same(((d) => (d >= dayOf(1990, 1, 1)! && d <= dayOf(2150, 1, 1)! ? d : undefined))(Math.floor(Number(s)) - 25_569));
  const solid = /^(\d{4})(\d\d)(\d\d)(?:T.*)?$/.exec(s);
  if (solid) return same(dayOf(Number(solid[1]), Number(solid[2]), Number(solid[3])));
  const long = /(?:^|[^\d])(\d{4})\s*[-./年년]\s*(\d{1,2})\s*[-./月월]\s*(\d{1,2})(?!\d)/.exec(s);
  if (long) return same(dayOf(Number(long[1]), Number(long[2]), Number(long[3])));
  const words = s.toLowerCase();
  const named = /(\d{1,2})(?:st|nd|rd|th|\.)?[\s-]+(?:de\s+)?(\p{L}{3,})\.?[\s,-]+(\d{4}|\d\d)(?!\d)/u.exec(words);
  if (named && monthIn(named[2]!)) return same(dayOf(year(named[3]!), monthIn(named[2]!), Number(named[1])));
  const front = /(\p{L}{3,})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4}|\d\d)(?!\d)/u.exec(words);
  if (front && monthIn(front[1]!)) return same(dayOf(year(front[3]!), monthIn(front[1]!), Number(front[2])));
  const short = /(?:^|[^\d])(\d{1,2})\s*[-./]\s*(\d{1,2})\s*[-./]\s*(\d{4}|\d\d)(?!\d)/.exec(s);
  if (!short) return null;
  const [a, b, c] = [short[1]!, short[2]!, short[3]!];
  const out: Partial<Record<DayOrder, Day>> = {};
  const put = (order: DayOrder, d: Day | undefined): void => void (d !== undefined && (out[order] = d));
  if (c.length === 2 && a.length === 2) put('ymd', dayOf(year(a), Number(b), Number(c)));
  put('dmy', dayOf(year(c), Number(b), Number(a)));
  put('mdy', dayOf(year(c), Number(a), Number(b)));
  return Object.keys(out).length ? out : null;
}
/** 칸들을 모두 읽을 수 있는 차례들. 어느 차례로 읽어도 같은 날이면 하나다. 날이 아닌 칸은 보지 않는다 */
export function ordersOf(texts: readonly string[]): DayOrder[] {
  const all = texts.flatMap((t) => daysIn(t) ?? []);
  const fit = ORDERS.filter((o) => all.every((d) => d[o] !== undefined));
  return fit.filter((o, i) => !fit.slice(0, i).some((p) => all.every((d) => d[o] === d[p])));
}

/** 날과 시각의 글(ISO 8601)에서: 날과, 그날의 0시인지 */
export function stampOf(text: string | undefined): { day: Day; dawn: boolean } | undefined {
  const m = /^\s*(\d{4})-?(\d\d)-?(\d\d)(?:[T ](\d\d):?(\d\d)(?::?(\d\d)(?:[.,]\d+)?)?)?/.exec(text ?? '');
  const day = m && dayOf(Number(m[1]), Number(m[2]), Number(m[3]));
  if (!m || day === null || day === undefined) return undefined;
  // 24시는 그날의 끝이다
  return { day, dawn: m[4] !== undefined && [m[4], m[5], m[6]].every((x) => !Number(x ?? 0)) };
}
/** 기간의 글(P5D · P1W · PT40H)이 달력으로 며칠인지. 모르면 undefined */
function spanOf(text: string | undefined): number | undefined {
  const m = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:0+M)?(?:0+S)?)?$/.exec((text ?? '').trim());
  return m ? Number(m[1] ?? 0) * 7 + Number(m[2] ?? 0) + Number(m[3] ?? 0) / 24 : undefined;
}
/** 파일에 적힌 시작과 끝과 기간에서 첫 날과 마지막 날 */
export function rangeOf({ start, end, long }: { start?: string | undefined; end?: string | undefined; long?: string | undefined }): { start?: Day; end?: Day } {
  const [a, b] = [stampOf(start), stampOf(end)];
  const last = b && (a && a.dawn && b.dawn && b.day > a.day && spanOf(long) === b.day - a.day ? b.day - 1 : b.day);
  return { ...(a ? { start: a.day } : {}), ...(last === undefined ? {} : { end: last }) };
}

/** 앞선 일과의 관계: 앞(F · S)의 끝이나 시작 뒤에 이 일이 시작하거나 끝난다 */
export const TIES = ['FS', 'SS', 'FF', 'SF'] as const;
export type Tie = (typeof TIES)[number];
export interface Span {
  start: Day;
  end: Day;
}
/**
 * 앞선 일과의 차례가 거꾸로인지: 며칠이나 이른지(지키면 0). 같은 날에 끝나고 시작하는 것은 하루 안에서 이어질 수 있어 거꾸로가 아니다.
 * 지연은 적어도 그만큼 뒤라는 뜻으로만 본다. 앞당김(음수)은 일하는 날로 적었을 수 있어 달력으로 늘려 잡는다(닷새를 이레로). 쉬는 날을 알면(back — 103차) 일하는 날로 꼭 그만큼 앞이다
 */
export function early(before: Span, after: Span, tie: Tie, lag = 0, back?: (d: Day, n: number) => Day): number {
  const from = tie[0] === 'F' ? before.end : before.start;
  const to = tie[1] === 'S' ? after.start : after.end;
  const least = lag < 0 && back ? back(from, 0 - lag) : from + (lag < 0 ? 0 - Math.ceil((0 - lag) * 1.4) - 2 : Math.floor(lag));
  return Math.max(0, least - to);
}
