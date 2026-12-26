/**
 * 진도의 표시와 기성의 마감(110차, 순수 — DOM 없음): 어느 부재의 어느 공종을 언제까지 몇 %나 했는지. 양과 금액으로 바꾸는 것은 progjobs.ts, 표는 progsheet.ts, 적는 칸은 progdlg.ts · progbar.ts.
 *
 * - 적은 것 하나는 「이 부재들의 이 공종을 이날까지 모두 해서 몇 %」다. 어느 날의 누계는 그날까지 적은 것 가운데 가장 큰 %다. 그래서 같은 것을 두 번 적어도, 두 사람이 적어도 한 번이고, 「모두 50 %」라고 적어도 이미 더 한 공종은 줄지 않는다
 * - 줄이려면 지운다: 지우면 그 앞에 적은 것(그 공종, 또는 모든 공종)이 없던 것이 되고, 이어서 다시 적는다. 차례는 적은 때(at)로 안다
 * - 마감: 기성을 낼 때의 양과 금액을 그대로 떠 둔다. 다음 기성의 「지난번까지」는 그것이라, 마감한 뒤에 지난달의 날짜로 적은 것이나 지운 것이나 모형이 바뀐 것이 모두 이번의 양에 한 번 든다(줄었으면 빼는 것으로). 날짜로만 나누면 그런 것은 어느 달에도 들지 않거나 두 번 든다
 * - 공종의 열쇠는 물량 내역서의 줄의 열쇠(재료 · 거푸집 · 문과 창의 크기)다. 빈 글이면 그 부재의 모든 것이다
 * - 두 기기의 표시는 저마다의 이름(id)으로 합친다: 같은 것은 한 번이고, 한쪽에서 되돌린 것은 다른 쪽에서도 없앤다
 * - 이 브라우저에 프로젝트(IfcProject의 GlobalId)마다 둔다. 부재는 GlobalId로 알아 다시 내보낸 파일에서도 이어진다. 적을 때의 번호와 양을 함께 두어 바뀐 부재를 말한다
 */
import type { Day } from './plandays';
import { safeLocalStorage } from './theme';

export const PROGRESS_KEY = 'opencad-ifc.progress';
const FORMAT = 'opencad-ifc progress';

/** 적은 것 하나. clear면 지운 것이다(pct와 day를 보지 않는다) */
export interface Act {
  id: string;
  /** 적은 때(ISO, ms까지) */
  at: string;
  day: Day;
  work: string;
  pct: number;
  keys: string[];
  clear?: true;
}
/** 적을 때의 부재: 번호 · 이름 · 층 · 양을 한 글로 적은 것 */
export type Face = [mark: string, name: string, floor: string, size: string];
/** 마감한 줄 하나: 층의 이름, 품목의 열쇠, 재는 것, 양과 그 단위(SI로 바꾸는 배), 금액(매기지 못했으면 null), 화면에 적을 이름. main은 금액을 매기는(표에 적는) 줄이다 */
export interface Closed {
  floor: string;
  key: string;
  measure: string;
  value: number;
  unit: string;
  toSI: number;
  main: boolean;
  amount: number | null;
  name: string;
  trade: string;
}
export interface Closing {
  id: string;
  at: string;
  day: Day;
  name: string;
  lines: Closed[];
}
export interface Progress {
  acts: Act[];
  closings: Closing[];
  faces: Record<string, Face>;
  /** 되돌리거나 지운 것의 이름들: 합칠 때 되살아나지 않게 */
  gone: string[];
}
export const emptyProgress = (): Progress => ({ acts: [], closings: [], faces: {}, gone: [] });

/** 부재마다 적힌 것을 모아 그날의 누계를 답한다. until을 주면 그때까지 적은 것만 본다(마감할 때 알던 것) */
export class Records {
  private readonly of = new Map<string, { list: { day: Day; pct: number; work: string; i: number }[]; bar: Map<string, number> }>();
  constructor(acts: readonly Act[], until?: string) {
    const list = [...acts].filter((a) => until === undefined || a.at <= until).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : 1));
    list.forEach((a, i) => {
      for (const key of a.keys) {
        const own = this.of.get(key) ?? this.of.set(key, { list: [], bar: new Map() }).get(key)!;
        if (a.clear) own.bar.set(a.work, i);
        else own.list.push({ day: a.day, pct: a.pct, work: a.work, i });
      }
    });
  }
  private live(key: string, work: string): { day: Day; pct: number }[] {
    const own = this.of.get(key);
    if (!own) return [];
    const from = Math.max(own.bar.get('') ?? -1, own.bar.get(work) ?? -1);
    return own.list.filter((r) => r.i > from && (!r.work || r.work === work));
  }
  /** 그날까지의 누계(%) */
  done(key: string, work: string, day: Day): number {
    return this.live(key, work).reduce((m, r) => (r.day <= day ? Math.max(m, r.pct) : m), 0);
  }
  /** 누계가 늘어난 날들: 그날과 그날의 누계 */
  steps(key: string, work: string): { day: Day; pct: number }[] {
    const out: { day: Day; pct: number }[] = [];
    let top = 0;
    for (const r of this.live(key, work).sort((a, b) => a.day - b.day || b.pct - a.pct)) if (r.pct > top) out.push({ day: r.day, pct: (top = r.pct) });
    return out;
  }
  /** 적힌 부재들(지운 것만 있는 것은 빼고)과, 거기 따로 적힌 공종들 */
  get keys(): string[] {
    return [...this.of].flatMap(([k, v]) => (v.list.some((r) => this.live(k, r.work).length) ? [k] : []));
  }
  works(key: string): string[] {
    return [...new Set((this.of.get(key)?.list ?? []).filter((r) => r.work && this.live(key, r.work).length).map((r) => r.work))];
  }
}

const newId = (): string => Array.from(crypto.getRandomValues(new Uint8Array(9)), (v) => v.toString(36).padStart(2, '0')).join('').slice(0, 16);
/** 앞에 적은 것보다 늦은 때. 기기의 시계가 뒤로 가도 적은 차례가 지켜진다 */
export function nextAt({ acts, closings }: Progress, now = Date.now()): string {
  const last = [...acts, ...closings].reduce((m, a) => (a.at > m ? a.at : m), '');
  const at = new Date(now).toISOString();
  return at > last ? at : new Date(Date.parse(last) + 1).toISOString();
}
/** 적는다. 새 것을 준다 */
export function mark(book: Progress, what: Pick<Act, 'day' | 'work' | 'pct' | 'keys'> & { clear?: boolean }, faces: Record<string, Face>): Progress {
  const { clear, ...rest } = what;
  const act: Act = { id: newId(), at: nextAt(book), ...rest, ...(clear ? { clear: true as const } : {}) };
  return { ...book, acts: [...book.acts, act], faces: { ...book.faces, ...faces } };
}
/** 마지막에 적은 것을 되돌린다 */
export function undone(book: Progress): Progress {
  const last = book.acts.reduce<Act | null>((m, a) => (!m || a.at > m.at ? a : m), null);
  return last ? { ...book, acts: book.acts.filter((a) => a !== last), gone: [...book.gone, last.id] } : book;
}
export const closed = (book: Progress, what: Pick<Closing, 'day' | 'name' | 'lines'>): Progress => ({ ...book, closings: [...book.closings, { id: newId(), at: nextAt(book), ...what }] });
export const reopened = (book: Progress, id: string): Progress => ({ ...book, closings: book.closings.filter((c) => c.id !== id), gone: [...book.gone, id] });
/** 받은 표시를 합친다. 새로 든 것의 수를 함께 준다 */
export function joined(mine: Progress, theirs: Progress): { book: Progress; acts: number; closings: number } {
  const gone = new Set([...mine.gone, ...theirs.gone]);
  const both = <T extends { id: string }>(a: readonly T[], b: readonly T[]): T[] => ((had) => [...a, ...b.filter((x) => !had.has(x.id))].filter((x) => !gone.has(x.id)))(new Set(a.map((x) => x.id)));
  const more = <T extends { id: string }>(a: readonly T[], b: readonly T[]): number => ((had) => b.filter((x) => !had.has(x.id) && !gone.has(x.id)).length)(new Set(a.map((x) => x.id)));
  const order = <T extends { at: string }>(l: T[]): T[] => l.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  return { book: { acts: order(both(mine.acts, theirs.acts)), closings: order(both(mine.closings, theirs.closings)), faces: { ...theirs.faces, ...mine.faces }, gone: [...gone] }, acts: more(mine.acts, theirs.acts), closings: more(mine.closings, theirs.closings) };
}

const text = (v: unknown): v is string => typeof v === 'string';
const real = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const STAMP = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;
/** 날로 읽을 수 있는 수(1696 ~ 2243년) */
const dayIn = (v: unknown): v is Day => Number.isInteger(v) && Math.abs(v as number) < 1e5;
const stamp = (v: unknown): v is string => text(v) && STAMP.test(v) && Number.isFinite(Date.parse(v));
/** 읽은 것에서. 꼴이 아닌 것은 빼고 그 수를 준다 */
export function progressIn(x: unknown): { book: Progress; bad: number } {
  const f = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v : []).map((e) => (e && typeof e === 'object' ? (e as Record<string, unknown>) : {}));
  let bad = 0;
  const keep = <T>(ok: boolean, make: () => T): T[] => (ok ? [make()] : (bad++, []));
  const acts = list(f.acts).flatMap((a) => keep(text(a.id) && stamp(a.at) && dayIn(a.day) && text(a.work) && real(a.pct) && a.pct >= 0 && a.pct <= 100 && Array.isArray(a.keys) && a.keys.every(text), (): Act => ({ id: a.id as string, at: a.at as string, day: a.day as Day, work: a.work as string, pct: a.pct as number, keys: a.keys as string[], ...(a.clear === true ? { clear: true as const } : {}) })));
  const line = (l: Record<string, unknown>): boolean => text(l.floor) && text(l.key) && text(l.measure) && real(l.value) && text(l.unit) && real(l.toSI) && l.toSI > 0 && typeof l.main === 'boolean' && (l.amount === null || real(l.amount)) && text(l.name) && text(l.trade);
  const closings = list(f.closings).flatMap((c) => keep(text(c.id) && stamp(c.at) && dayIn(c.day) && text(c.name) && Array.isArray(c.lines) && list(c.lines).every(line), (): Closing => ({ id: c.id as string, at: c.at as string, day: c.day as Day, name: c.name as string, lines: list(c.lines).map(({ floor, key, measure, value, unit, toSI, main, amount, name, trade }) => ({ floor, key, measure, value, unit, toSI, main, amount, name, trade }) as unknown as Closed) })));
  const faces = Object.fromEntries(Object.entries(f.faces && typeof f.faces === 'object' ? f.faces : {}).filter((e): e is [string, Face] => Array.isArray(e[1]) && e[1].length === 4 && e[1].every(text)));
  return { book: { acts, closings, faces, gone: (Array.isArray(f.gone) ? f.gone : []).filter(text) }, bad };
}
export const packProgress = (project: string, book: Progress): string => JSON.stringify({ format: FORMAT, version: 1, project, ...book });
/** 받은 파일. 이 꼴이 아니면 null */
export function unpackProgress(s: string): { project: string; book: Progress; bad: number } | null {
  try {
    const f = JSON.parse(s) as Record<string, unknown> | null;
    return f?.format === FORMAT && f.version === 1 ? { project: text(f.project) ? f.project : '', ...progressIn(f) } : null;
  } catch {
    return null;
  }
}
const keyOf = (project: string): string => `${PROGRESS_KEY}.${project}`;
export function readProgress(project: string): Progress {
  try {
    return progressIn(JSON.parse(safeLocalStorage()?.getItem(keyOf(project)) ?? '{}')).book;
  } catch {
    return emptyProgress();
  }
}
/** 기억한다. 프로젝트를 모르거나 자리가 모자라면 false */
export function keepProgress(project: string, book: Progress): boolean {
  try {
    const to = project ? safeLocalStorage() : null;
    to?.setItem(keyOf(project), JSON.stringify(book));
    return !!to;
  } catch {
    return false;
  }
}
