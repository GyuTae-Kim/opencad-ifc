/**
 * 쉬는 날의 달력(103차 공정표, 순수 — DOM 없음): 사용자가 넣은 쉬는 요일과 쉬는 날들. 공정과 함께 planbook.ts가 기억하고, 물량을 나눠 싣는 것과 살펴볼 것은 planjobs.ts가 셈한다.
 *
 * - 앱은 공휴일을 짐작해 넣지 않는다: 나라와 현장마다 다르고 해마다 바뀐다. 파일에 달력(IfcWorkCalendar)이 있으면 사용자가 골라 쓴다
 * - 날은 해부터 적은 것만 읽는다(2026-05-05 · 2026.5.5 · 2026년 5월 5일). 날이 둘인 줄은 그 사이 모두다. 뒤에 붙인 글(어린이날)은 그대로 두고 보지 않는다
 * - 일하는 날들(104차): 쉬는 요일이나 쉬는 날과 겹쳐도 일하는 날이다(대체 근무)
 * - 이름 붙인 달력(104차): 일마다 고른다(양생은 쉬는 날이 없고, 마감은 토요일도 쉰다). 저마다 온전한 달력이라 일정의 쉬는 날을 이어받지 않는다. 고르지 않은 일은 일정의 것이다
 * - 일의 양: 쉬는 날의 수, 일마다 그 기간의 날 수
 */
import type { TaskCalendar } from '../contracts';
import type { Plan, Task } from './planbook';
import { dayOf, dayText, weekOf, type Day } from './plandays';
import { screenLanguage, uiText } from './screen';

/** 쉬는 요일(0이 월요일)과, 쉬는 날들(시작과 끝, 끝도 쉰다). work는 거기 들어도 일하는 날들 */
export interface Rest {
  week: number[];
  days: [from: Day, to: Day][];
  work?: [from: Day, to: Day][];
}
/** 일마다 고르는 달력. 쉬는 날이 하나도 없어도 된다 */
export interface NamedRest extends Rest {
  name: string;
}
export interface Calendar {
  rests(d: Day): boolean;
  /** 두 날 사이(끝까지)의 일하는 날 수 */
  works(from: Day, to: Day): number;
  /** d에서 일하는 날로 n일 앞 */
  back(d: Day, n: number): Day;
}
const weekday = (d: Day): number => d - weekOf(d);

/** 쉬는 날을 넣지 않았으면 모르는 것이다. 이름 붙인 달력(named)은 비어 있어도 쉬는 날이 없다는 뜻이다 */
export function calendarOf(rest: Rest | undefined, named = false): Calendar | undefined {
  if (!rest || !(named || hasRest(rest))) return undefined;
  const week = new Set(rest.week);
  const spread = (l: Rest['days'] = []): Set<Day> => {
    const out = new Set<Day>();
    for (const [from, to] of l) for (let d = from; d <= to; d++) out.add(d);
    return out;
  };
  const [days, work] = [spread(rest.days), spread(rest.work)];
  const rests = (d: Day): boolean => (week.has(weekday(d)) || days.has(d)) && !work.has(d);
  return {
    rests,
    works: (from, to) => {
      let n = 0;
      for (let d = from; d <= to; d++) if (!rests(d)) n++;
      return n;
    },
    back: (d, n) => {
      let at = d;
      // 쉬는 날들이 아무리 길어도 끝난다: 요일이 모두 쉬는 날일 수는 없다(restIn)
      for (let k = Math.ceil(n); k > 0; ) if (!rests(--at)) k--;
      return at;
    },
  };
}
/** 일마다의 달력: 고른 것, 없으면 일정의 것 */
export function calendarsOf({ rest, calendars = [] }: Pick<Plan, 'rest' | 'calendars'>): (t: Pick<Task, 'cal'>) => Calendar | undefined {
  const base = calendarOf(rest);
  const own = new Map(calendars.map((c) => [c.name, calendarOf(c, true)]));
  return (t) => (t.cal === undefined ? base : (own.get(t.cal) ?? base));
}
/** 화면 언어의 요일(0이 월요일). 1970-01-05가 월요일이다 */
export const dayName = (i: number, form: 'short' | 'long' = 'short'): string => namer(screenLanguage(), form).format((4 + i) * 86_400_000);
/** 언어와 꼴마다 하나 */
const namers = new Map<string, Intl.DateTimeFormat>();
const namer = (language: string, form: 'short' | 'long'): Intl.DateTimeFormat => ((key) => namers.get(key) ?? namers.set(key, new Intl.DateTimeFormat(language, { weekday: form, timeZone: 'UTC' })).get(key)!)(`${language} ${form}`);
export const restText = (r: Rest): string => [...(r.week.length ? [r.week.map((i) => dayName(i)).join(' · ')] : []), ...r.days.map(spanText)].join(', ') + (r.work?.length ? ` (${uiText('일하는 날:')} ${r.work.map(spanText).join(', ')})` : '');
export const hasRest = (r: Rest): boolean => r.week.length > 0 || r.days.length > 0;

const DATE = /(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})(?!\d)/g;
/** 줄마다 적은 쉬는 날들. 읽지 못한 줄은 bad에 */
export function restDays(text: string): { days: Rest['days']; bad: { line: number; text: string }[] } {
  const days: Rest['days'] = [];
  const bad: { line: number; text: string }[] = [];
  text.normalize('NFKC').split(/\r\n|\r|\n/).forEach((row, i) => {
    if (!row.trim()) return;
    const list = [...row.matchAll(DATE)].map((m) => dayOf(Number(m[1]), Number(m[2]), Number(m[3])));
    const [from, to = from] = list;
    if (from === undefined || to === undefined || list.length > 2 || list.includes(undefined) || to < from) bad.push({ line: i + 1, text: row.trim() });
    else days.push([from, to]);
  });
  return { days: joined(days), bad };
}
/** 차례대로 놓고, 겹치거나 맞붙은 것을 잇는다 */
function joined(days: Rest['days']): Rest['days'] {
  const out: Rest['days'] = [];
  for (const [a, z] of [...days].sort((p, q) => p[0] - q[0])) {
    const last = out.at(-1);
    if (last && a <= last[1] + 1) last[1] = Math.max(last[1], z);
    else out.push([a, z]);
  }
  return out;
}
export const spanText = ([a, z]: Rest['days'][number]): string => (a === z ? dayText(a) : `${dayText(a)} ~ ${dayText(z)}`);

const whole = (v: unknown): v is number => Number.isInteger(v);
/** 쉬는 날들에서 일하는 날들을 도려낸 것: 파일에는 예외가 일하는 때를 이긴다(plantasks.ts) */
export function restLeft({ days, work = [] }: Rest): Rest['days'] {
  let left = days;
  for (const [a, z] of work) left = left.flatMap(([p, q]): Rest['days'] => (z < p || q < a ? [[p, q]] : [...(p < a ? [[p, a - 1] as [Day, Day]] : []), ...(z < q ? [[z + 1, q] as [Day, Day]] : [])]));
  return left;
}
/** 읽은 것에서. 꼴이 아니면 없는 것이다 */
export const restIn = (x: unknown): Rest | undefined => ((r) => (hasRest(r) ? r : undefined))(restMade(x));
export const namedIn = (x: unknown): NamedRest | undefined => ((name) => (typeof name === 'string' && name.trim() ? { name: name.trim(), ...restMade(x) } : undefined))((x as { name?: unknown } | null)?.name);
/** 요일이 모두 쉬는 날이면 일하는 날이 없으므로 받지 않는다 */
function restMade(x: unknown): Rest {
  const f = (x ?? {}) as Record<string, unknown>;
  const week = [...new Set((Array.isArray(f.week) ? f.week : []).filter((d): d is number => whole(d) && d >= 0 && d < 7))].sort((a, b) => a - b);
  const spans = (l: unknown): Rest['days'] => joined((Array.isArray(l) ? l : []).flatMap((d: unknown): Rest['days'] => (Array.isArray(d) && whole(d[0]) && whole(d[1]) && d[0] <= d[1] && dayOf(1900, 1, 1)! <= d[0] && d[1] <= dayOf(2200, 12, 31)! ? [[d[0], d[1]]] : [])));
  const work = spans(f.work);
  return { week: week.length < 7 ? week : [], days: spans(f.days), ...(work.length ? { work } : {}) };
}
/** 파일의 달력에서 */
export function restOf({ name, week, days, work }: TaskCalendar): NamedRest {
  const day = (s: string): Day | undefined => ((m) => (m ? dayOf(Number(m[1]), Number(m[2]), Number(m[3])) : undefined))(/^(\d{4})-?(\d\d)-?(\d\d)/.exec(s));
  const spans = (l: TaskCalendar['days'] = []): (Day | undefined)[][] => l.map((d) => d.map(day));
  return { name, ...restMade({ week, days: spans(days), work: spans(work) }) };
}
