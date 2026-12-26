/**
 * 준공 인수인계 장부의 점검한 기록(112차, 순수 — DOM 없음): 한 날과 한 사람과 메모를 적고, 거기서 남은 점검 날을 셈한다. 파일에 적힌 되풀이하는 일(IfcTask)의 날도 여기서 낸다. 적는 칸은 assetdlg.ts, 장부는 assetjobs.ts, 표는 assetsheet.ts.
 *
 * - 다음 점검을 세는 법은 둘이다. 「정한 날에서」는 시작한 날에서 주기마다의 날이 그대로이고, 「한 날에서」는 마지막으로 한 날에서 다시 센다
 * - 정한 날에서 셀 때 어느 날의 점검을 한 것인지: 한 날까지의 정한 날은 모두 한 것이고, 그 뒤의 정한 날은 주기의 4분의 1 안쪽으로 남았을 때만 미리 한 것으로 본다.
 *   결정(2026-12-27 — 원칙: 늦게 말하는 쪽을 좁게): 가장 가까운 정한 날로 보면, 일곱 달 늦게 한 해마다의 점검이 다섯 달 뒤의 것까지 한 것이 되어 다음이 열일곱 달 뒤가 된다. 이 법으로는 두 점검 사이가 주기의 1.25배를 넘지 않는다
 * - 시작한 날(설치한 날)보다 앞의 기록은 세지 않는다: 기기를 갈기 전의 것이다
 * - 기록은 이 브라우저에 프로젝트(IfcProject의 GlobalId)마다 두고 파일로 주고받는다. 두 기기의 기록은 저마다의 이름(id)으로 합친다: 같은 것은 한 번이고, 한쪽에서 지운 것은 다른 쪽에서도 없앤다(progbook.ts와 같다)
 * - 기기는 GlobalId로 알아 다시 내보낸 파일에서도 이어진다. GlobalId가 바뀌었으면 형식 · 번호 · 층 · 방이 모두 같은 것이 하나뿐일 때 잇는다. 이을 수 없는 기록은 버리지 않고 그 수를 말한다
 * - 날은 달력의 날이고, 오늘보다 뒤의 날은 기록이 될 수 없다: 받은 파일의 것도 빼고 그 수를 말한다(시간대가 다를 수 있어 하루는 봐준다)
 */
import type { AssetRepeat } from '../contracts';
import { addSpan, type Cycle, cyclesIn, type Span } from './assetbook';
import { type Day, weekOf } from './plandays';
import { safeLocalStorage } from './theme';

const FORMAT = 'opencad-ifc inspections';
const LOG_KEY = 'opencad-ifc.inspections';
export const BASES = ['plan', 'done'] as const;
export type Base = (typeof BASES)[number];
/** 적을 때의 기기: 형식의 갈래와 이름 · 번호 · 층 · 방 */
export type Look = readonly [kind: string, tag: string, floor: string, rooms: string];
/** 기록 하나. work는 파일에 적힌 일의 GlobalId이고, 빈 글이면 정기 점검이다 */
export interface Visit {
  id: string;
  /** 적은 때(ISO, ms까지) */
  at: string;
  day: Day;
  work: string;
  who: string;
  memo: string;
  keys: string[];
}
export interface VisitLog {
  base: Base;
  visits: Visit[];
  looks: Record<string, Look>;
  /** 지운 것의 이름들: 합칠 때 되살아나지 않게 */
  gone: string[];
}
export const emptyLog = (): VisitLog => ({ base: 'plan', visits: [], looks: {}, gone: [] });

/** 마지막으로 한 날 뒤에 남은, from에서 되풀이하는 날들(end는 들지 않는다) */
export function dueAfter(from: Day, span: Span, last: Day, end: Day): Day[] {
  const out: Day[] = [];
  for (let n = Math.max(1, Math.floor((last - from) / (span.months * 31 + span.days))); ; n++) {
    const d = addSpan(from, span, n);
    if (d >= end) return out;
    if (d > last && (d - last) * 4 > d - addSpan(from, span, n - 1)) out.push(d);
  }
}

const parts = (d: Day): [y: number, m: number, d: number] => ((t) => [t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()] as [number, number, number])(new Date(d * 86_400_000));
const dayAt = (y: number, m: number, d: number): Day => Date.UTC(y, m, d) / 86_400_000;
/** 그 달의 날들: 몇째 요일이거나 며칠들. 그 달에 없는 날은 마지막 날이다(주기의 셈과 같다) */
function daysOf({ days, weekdays, nth }: AssetRepeat, y: number, m: number, own: number): Day[] {
  const [first, last] = [dayAt(y, m, 1), dayAt(y, m + 1, 0)];
  if (!nth) return (days ?? [own]).filter((d) => d >= 1 && d <= 31).map((d) => Math.min(first + d - 1, last));
  const want = weekdays![0]! - 1;
  const day = nth > 0 ? first + ((want - (first - weekOf(first)) + 7) % 7) + 7 * (nth - 1) : last - ((last - weekOf(last) - want + 7) % 7) + 7 * (nth + 1);
  return day >= first && day <= last ? [day] : [];
}
/** 파일에 적힌 되풀이의 날들: 시작한 날부터(그날도 든다) end 앞까지 */
export function repeatDays(r: AssetRepeat, start: Day, end: Day): Day[] {
  const out: Day[] = [];
  const put = (list: readonly Day[]): void => {
    for (const d of [...new Set(list)].sort((a, b) => a - b)) if (d >= start && d < end && out.length < (r.times ?? Infinity)) out.push(d);
  };
  const [y0, m0, d0] = parts(start);
  if (r.unit === 'day') for (let d = start; d < end; d += r.every) put([d]);
  else if (r.unit === 'week') for (let w = weekOf(start); w < end; w += 7 * r.every) put((r.weekdays ?? [start - weekOf(start) + 1]).map((k) => w + k - 1));
  else if (r.unit === 'month') for (let k = 0; dayAt(y0, m0 + k, 1) < end; k += r.every) put(daysOf(r, ...((d) => [d[0], d[1]] as const)(parts(dayAt(y0, m0 + k, 1))), d0));
  else for (let y = y0; dayAt(y, 0, 1) < end; y += r.every) put((r.months ?? [m0 + 1]).filter((m) => m >= 1 && m <= 12).flatMap((m) => daysOf(r, y, m - 1, d0)));
  return out;
}
/** 시작한 날이 없어도 날을 알 수 있는 되풀이인지: 달마다 15일, 해마다 3월 1일 */
export const fixedDays = ({ unit, every, times, days, weekdays, months, nth }: AssetRepeat): boolean => every === 1 && times === undefined && (unit === 'day' || (unit === 'week' ? !!weekdays : (!!days || !!nth) && (unit === 'month' || !!months)));
/** 되풀이의 날들 가운데 last에 한 뒤에 남은 것. 다음 날까지 그 사이의 4분의 1 안쪽이면 미리 한 것이다 */
export function undoneOf({ unit, every }: AssetRepeat, list: readonly Day[], last: Day): Day[] {
  const step = every * { day: 1, week: 7, month: 30, year: 365 }[unit];
  return list.filter((d, i) => d > last && (d - last) * 4 > Math.min(step, i ? d - list[i - 1]! : list.length > 1 ? list[1]! - d : step));
}

const newId = (): string => Array.from(crypto.getRandomValues(new Uint8Array(9)), (v) => v.toString(36).padStart(2, '0')).join('').slice(0, 16);
/** 앞에 적은 것보다 늦은 때. 기기의 시계가 뒤로 가도 적은 차례가 지켜진다 */
function nextAt({ visits }: VisitLog): string {
  const last = visits.reduce((m, v) => (v.at > m ? v.at : m), '');
  const at = new Date().toISOString();
  return at > last ? at : new Date(Date.parse(last) + 1).toISOString();
}
export const noted = (log: VisitLog, what: Pick<Visit, 'day' | 'work' | 'who' | 'memo' | 'keys'>, looks: Readonly<Record<string, Look>>): VisitLog => ({ ...log, visits: [...log.visits, { id: newId(), at: nextAt(log), ...what }], looks: { ...log.looks, ...looks } });
export const erased = (log: VisitLog, id: string): VisitLog => ({ ...log, visits: log.visits.filter((v) => v.id !== id), gone: [...log.gone, id] });
/** 받은 기록을 합친다. 새로 든 것과 지워진 것의 수를 함께 준다. 세는 법은 여기 기록이 없을 때만 받은 것을 따른다 */
export function joinLogs(mine: VisitLog, theirs: VisitLog): { log: VisitLog; more: number; less: number } {
  const gone = new Set([...mine.gone, ...theirs.gone]);
  const had = new Set(mine.visits.map((v) => v.id));
  const kept = mine.visits.filter((v) => !gone.has(v.id));
  const fresh = theirs.visits.filter((v) => !had.has(v.id) && !gone.has(v.id));
  return { log: { base: mine.visits.length ? mine.base : theirs.base, visits: [...kept, ...fresh].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)), looks: { ...theirs.looks, ...mine.looks }, gone: [...gone] }, more: fresh.length, less: mine.visits.length - kept.length };
}

const text = (v: unknown): v is string => typeof v === 'string';
const STAMP = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;
/** 읽은 것에서. 꼴이 아니거나 오늘(today)보다 뒤의 것은 빼고 그 수를 준다 */
export function logIn(x: unknown, today: Day): { log: VisitLog; bad: number } {
  const f = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  let bad = 0;
  const visits = (Array.isArray(f.visits) ? f.visits : []).flatMap((e: unknown): Visit[] => {
    const v = (e && typeof e === 'object' ? e : {}) as Record<string, unknown>;
    const { id, at, day, work, who, memo, keys } = v;
    if (text(id) && text(at) && STAMP.test(at) && Number.isFinite(Date.parse(at)) && Number.isInteger(day) && (day as number) > -1e5 && (day as number) <= today + 1 && text(work) && text(who) && text(memo) && Array.isArray(keys) && keys.length && keys.every(text)) return [{ id, at, day: day as Day, work, who, memo, keys }];
    bad++;
    return [];
  });
  const looks = Object.fromEntries(Object.entries(f.looks && typeof f.looks === 'object' ? f.looks : {}).filter((e): e is [string, Look] => Array.isArray(e[1]) && e[1].length === 4 && e[1].every(text)));
  return { log: { base: f.base === 'done' ? 'done' : 'plan', visits, looks, gone: (Array.isArray(f.gone) ? f.gone : []).filter(text) }, bad };
}
/** 주고받는 파일: 기록과, 형식마다 넣은 주기(받는 쪽에 없는 것만 더한다) */
export const packLog = (project: string, log: VisitLog, cycles: ReadonlyMap<string, Cycle>): string => JSON.stringify({ format: FORMAT, version: 1, project, ...log, cycles: [...cycles] });
export function unpackLog(s: string, today: Day): { project: string; log: VisitLog; bad: number; cycles: Map<string, Cycle> } | null {
  try {
    const f = JSON.parse(s) as Record<string, unknown> | null;
    return f?.format === FORMAT && f.version === 1 ? { project: text(f.project) ? f.project : '', ...logIn(f, today), cycles: cyclesIn(f.cycles) } : null;
  } catch {
    return null;
  }
}
export function readLog(project: string, today: Day): VisitLog {
  try {
    return project ? logIn(JSON.parse(safeLocalStorage()?.getItem(`${LOG_KEY}.${project}`) ?? '{}'), today).log : emptyLog();
  } catch {
    return emptyLog();
  }
}
/** 기억한다. 프로젝트를 모르거나 자리가 모자라면 false */
export function keepLog(project: string, log: VisitLog): boolean {
  try {
    const to = project ? safeLocalStorage() : null;
    to?.setItem(`${LOG_KEY}.${project}`, JSON.stringify(log));
    return !!to;
  } catch {
    return false;
  }
}

/** 기록의 기기를 이 모형의 것으로: 열쇠가 같은 것, 없으면 보이는 것이 모두 같은 하나. of는 기록의 열쇠에서 이 모형의 차례로 */
export function linkKeys(log: VisitLog, here: readonly { key: string; look: Look }[]): { of: Map<string, number>; guessed: number; lost: number } {
  const at = new Map(here.map((h, i) => [h.key, i]));
  const used = new Set(log.visits.flatMap((v) => v.keys));
  const of = new Map<string, number>();
  const spare = new Map<string, number[]>();
  here.forEach((h, i) => used.has(h.key) || ((k) => spare.get(k)?.push(i) ?? spare.set(k, [i]))(JSON.stringify(h.look)));
  const old = new Map<string, string[]>();
  let lost = 0;
  for (const key of used) {
    const i = at.get(key);
    if (i !== undefined) of.set(key, i);
    else ((k) => old.get(k)?.push(key) ?? old.set(k, [key]))(JSON.stringify(log.looks[key] ?? [key]));
  }
  let guessed = 0;
  for (const [look, keys] of old) {
    const own = spare.get(look) ?? [];
    if (keys.length === 1 && own.length === 1) of.set(keys[0]!, own[0]!), guessed++;
    else lost += keys.length;
  }
  return { of, guessed, lost };
}
