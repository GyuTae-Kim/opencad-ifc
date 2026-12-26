/**
 * 쉬는 날의 달력(103차 공정표, 순수 — DOM 없음): 사용자가 넣은 쉬는 요일과 쉬는 날들. 공정과 함께 planbook.ts가 기억하고, 물량을 나눠 싣는 것과 살펴볼 것은 planjobs.ts가 셈한다.
 *
 * - 앱은 공휴일을 짐작해 넣지 않는다: 나라와 현장마다 다르고 해마다 바뀐다. 파일에 달력(IfcWorkCalendar)이 있으면 사용자가 골라 쓴다
 * - 날은 해부터 적은 것만 읽는다(2026-05-05 · 2026.5.5 · 2026년 5월 5일). 날이 둘인 줄은 그 사이 모두다. 뒤에 붙인 글(어린이날)은 그대로 두고 보지 않는다
 * - 일의 양: 쉬는 날의 수, 일마다 그 기간의 날 수
 */
import type { TaskCalendar } from '../contracts';
import { dayOf, dayText, weekOf, type Day } from './plandays';
import { screenLanguage } from './screen';

/** 쉬는 요일(0이 월요일)과, 쉬는 날들(시작과 끝, 끝도 쉰다) */
export interface Rest {
  week: number[];
  days: [from: Day, to: Day][];
}
export interface Calendar {
  rests(d: Day): boolean;
  /** 두 날 사이(끝까지)의 일하는 날 수 */
  works(from: Day, to: Day): number;
  /** d에서 일하는 날로 n일 앞 */
  back(d: Day, n: number): Day;
}
const weekday = (d: Day): number => d - weekOf(d);

export function calendarOf(rest: Rest | undefined): Calendar | undefined {
  if (!rest || !hasRest(rest)) return undefined;
  const week = new Set(rest.week);
  const days = new Set<Day>();
  for (const [from, to] of rest.days) for (let d = from; d <= to; d++) days.add(d);
  const rests = (d: Day): boolean => week.has(weekday(d)) || days.has(d);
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
/** 화면 언어의 요일(0이 월요일). 1970-01-05가 월요일이다 */
export const dayName = (i: number, form: 'short' | 'long' = 'short'): string => new Intl.DateTimeFormat(screenLanguage(), { weekday: form, timeZone: 'UTC' }).format((4 + i) * 86_400_000);
export const restText = (r: Rest): string => [...(r.week.length ? [r.week.map((i) => dayName(i)).join(' · ')] : []), ...r.days.map(spanText)].join(', ');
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
/** 읽은 것에서. 꼴이 아니면 없는 것이다. 요일이 모두 쉬는 날이면 일하는 날이 없으므로 받지 않는다 */
export function restIn(x: unknown): Rest | undefined {
  const f = (x ?? {}) as Record<string, unknown>;
  const week = [...new Set((Array.isArray(f.week) ? f.week : []).filter((d): d is number => whole(d) && d >= 0 && d < 7))].sort((a, b) => a - b);
  const days = joined((Array.isArray(f.days) ? f.days : []).flatMap((d: unknown): Rest['days'] => (Array.isArray(d) && whole(d[0]) && whole(d[1]) && d[0] <= d[1] && dayOf(1900, 1, 1)! <= d[0] && d[1] <= dayOf(2200, 12, 31)! ? [[d[0], d[1]]] : [])));
  const rest = { week: week.length < 7 ? week : [], days };
  return hasRest(rest) ? rest : undefined;
}
/** 파일의 달력에서 */
export function restOf({ week, days }: TaskCalendar): Rest | undefined {
  const day = (s: string): Day | undefined => ((m) => (m ? dayOf(Number(m[1]), Number(m[2]), Number(m[3])) : undefined))(/^(\d{4})-?(\d\d)-?(\d\d)/.exec(s));
  return restIn({ week, days: days.map((d) => d.map(day)) });
}
