/**
 * 공정표의 일들을 파일의 일(IfcTask)로 적는다(103차). 무엇을 적을지는 화면 쪽(src/app/plantasks.ts)이 정하고, 다시 읽는 것은 src/ifc/model/tasks.ts다.
 *
 * - 꼴(IFC4 · IFC4X3): 작업 일정(IfcWorkSchedule) ← IfcRelAssignsToControl − 요약 일 ← IfcRelNests − 일들. 요약 일과 작업 일정은 IfcRelDeclares로 프로젝트에 둔다. 날은 IfcTaskTime, 앞뒤는 IfcRelSequence와 IfcLagTime.
 *   일이 만들어 내는 부재는 IfcRelAssignsToProduct(제품마다 하나), 철거하거나 다루는 부재는 IfcRelAssignsToProcess(일마다 하나). 쉬는 날은 요약 일에 건 IfcWorkCalendar: 일하는 요일은 WorkingTimes의 매주 되풀이, 쉬는 날들은 ExceptionTimes. 일마다 고른 달력(104차)은 그 일들에 건 다른 IfcWorkCalendar
 * - IFC2X3에는 IfcTaskTime과 달력과 IfcRelDeclares가 없다. 날은 IfcRelAssignsTasks의 IfcScheduleTimeControl에 IfcCalendarDate로, 지연은 초로 적고 달력은 적지 못한다
 * - 근거(buildingSMART IFC4.3 문서를 읽음 — 103차): 「IfcWorkSchedule」 — 요약 일만 작업 일정에 걸면 되고, 맨 위의 일은 IfcProject에 선언하고, 달력은 작업 일정이 아니라 요약 일에 건다. 「IfcWorkCalendar」 — ExceptionTimes는 일하지 않는 예외다. 「IfcDayInWeekNumber」 — 월요일이 1, 일요일이 7
 *   104차에 읽음: 「IfcWorkTime」 — 되풀이가 없으면 시작하는 날 0시부터 끝나는 날 24시까지의 한 기간이다. 「IfcWorkCalendar」 — 예외가 일하는 때를 이기고, 일에 IfcRelAssignsToControl로 건다. 그래서 대체 근무일은 WorkingTimes에 날로 적고 예외에서 도려낸다
 * - 다시 적으면 앞에 적은 것을 고친다: 작업 일정과 일은 식별자(Identification · TaskId)로 알아보고 GlobalId를 지킨다. 다른 프로그램이 만든 일정은 건드리지 않는다. 이름만 같은 것을 제 것으로 보지 않게 식별자를 이 앱의 것으로 둔다
 * - 파일에 이미 있던 일(at)은 날과 이름을 고치지 않고 부재만 더 잇는다
 * - 실제로 한 날(110차 — 진도): 파일에 있던 일에 ActualStart · ActualFinish · Completion · StatusTime을 적는다. IFC2X3은 그 일을 건 IfcRelAssignsTasks의 IfcScheduleTimeControl이다. 두 일이 함께 쓰는 날이면 이 일의 것으로 떼어 적는다.
 *   읽음: buildingSMART 문서의 「IfcTaskTime」 — Completion은 마친 몫을 비나 백분율로 적는다고만 한다. 비(0 ~ 1)로 적는다. 하나도 하지 않은 일의 몫은 적을 수 없어(IfcPositiveRatioMeasure) 비운다
 * - 일의 양: 일 · 차례 · 이은 부재의 수
 */
import type { CalendarWrite, EditCommand, RawArg, TaskWrite } from '../../contracts/edit';
import type { ExpressId } from '../../contracts/ids';
import { enumRaw, formatReal, optStrRaw, refListRaw, refRaw, strRaw } from './encode';
import { EditError } from './errors';
import type { OwnerHistories } from './ownerhistory';
import { refOf, refsOf, textOf } from './raw';
import { buildArgs, type TxBuilder } from './view';

/** 이 앱이 적은 작업 일정과 요약 일의 식별자 */
const KEY = 'opencad-ifc.plan';
const SEQUENCE = { FS: 'FINISH_START', SS: 'START_START', FF: 'FINISH_FINISH', SF: 'START_FINISH' } as const;
type Values = Record<string, RawArg>;
type Command = Extract<EditCommand, { c: 'schedule' }>;

/** 날의 수(1970-01-01부터) → 그날의 글 */
const dateOf = (d: number): string => new Date(d * 86_400_000).toISOString().slice(0, 10);
/** 날의 수 → 기간의 글. 하루가 안 되는 것은 분까지 */
export function durationText(days: number): string {
  const all = Math.round(Math.abs(days) * 1440);
  const [d, h, m] = [Math.floor(all / 1440), Math.floor((all % 1440) / 60), all % 60];
  return `${days < 0 && all ? '-' : ''}P${d || !(h || m) ? `${d}D` : ''}${h || m ? `T${h ? `${h}H` : ''}${m ? `${m}M` : ''}` : ''}`;
}

export function writeTasks(b: TxBuilder, oh: OwnerHistories, cmd: Command): void {
  const v = b.view;
  const old = b.schema.code('IFCTASKTIME') < 0;
  const id = old ? 'Identifier' : 'Identification';
  const taskId = old ? 'TaskId' : 'Identification';
  if (!cmd.tasks.length) throw new EditError('target.empty', '적을 일이 없습니다');
  for (const t of cmd.tasks) {
    if (t.at && !(v.has(t.at) && v.isA(t.at, 'IFCTASK'))) throw new EditError('target.missing', `#${t.at} 개체가 없습니다`, t.at);
    for (const x of t.items) if (!v.has(x) || !v.isA(x, 'IFCPRODUCT')) throw new EditError('target.missing', `#${x} 개체가 없습니다`, x);
  }

  /** 있으면(at) 다른 칸만 고치고, 없으면 만든다. once는 만들 때만 적는 칸 */
  const put = (type: string, at: ExpressId, values: Values, once: () => Values = () => ({})): ExpressId => {
    if (at) {
      for (const [k, raw] of Object.entries(values)) {
        const was = old ? refOf(v.attr(at, k)) : 0;
        b.setAttr(at, k, raw);
        // 바꾼 날(IFC2X3)은 이번에 만든 것만 지운다. 연 파일의 것은 다른 데서 함께 쓸 수 있다
        if (was && was !== refOf(v.attr(at, k)) && v.isA(was, 'IFCCALENDARDATE') && b.isCreated(was)) b.remove(was);
      }
      return at;
    }
    const code = b.schema.code(type);
    const rooted = b.schema.attrIndex(code, 'GlobalId') >= 0;
    return b.create(type, buildArgs(b.schema, type, { ...(rooted ? { GlobalId: strRaw(b.guid()), OwnerHistory: oh.forNew(b) } : {}), ...once(), ...values }));
  };
  /** 그 관계들 가운데 of에 건 것 */
  const rels = (of: ExpressId, type: string, slot: string): ExpressId[] => v.relationsOf(of, type).filter((r) => refOf(v.attr(r, slot)) === of || refsOf(v.attr(r, slot)).includes(of));
  const calendarDate = (d: number): RawArg => {
    const [y, m, day] = dateOf(d).split('-').map(Number) as [number, number, number];
    return refRaw(b.create('IFCCALENDARDATE', buildArgs(b.schema, 'IFCCALENDARDATE', { DayComponent: String(day), MonthComponent: String(m), YearComponent: String(y) })));
  };
  /** IFC2X3: 칸에 적힌 날이 다를 때만 새 날로 */
  const sameDate = (at: ExpressId, slot: string, d: number): boolean => ((x) => !!x && v.isA(x, 'IFCCALENDARDATE') && ['YearComponent', 'MonthComponent', 'DayComponent'].map((k) => Number(v.attrRaw(x, k))).join() === dateOf(d).split('-').map(Number).join())(at ? refOf(v.attr(at, slot)) : 0);
  const dates = (at: ExpressId, list: readonly [slot: string, day: number | undefined, late: boolean][]): Values => Object.fromEntries(list.flatMap(([slot, d, late]): [string, RawArg][] => (old ? (d === undefined ? [[slot, '$']] : sameDate(at, slot, d) ? [] : [[slot, calendarDate(d)]]) : [[slot, d === undefined ? '$' : strRaw(`${dateOf(d)}T${late ? '23:59:59' : '00:00:00'}`)]])));

  const fresh = cmd.tasks.filter((t) => !t.at);
  const at = new Map<string, ExpressId>(cmd.tasks.flatMap((t): [string, ExpressId][] => (t.at ? [[t.key, t.at]] : [])));
  if (fresh.length) {
    const days = fresh.flatMap((t) => [t.start, t.end].filter((d): d is number => d !== undefined));
    if (!days.length) throw new EditError('value.empty', '날짜가 있는 일이 없습니다');
    const [from, to] = [days.reduce((m, d) => Math.min(m, d), Infinity), days.reduce((m, d) => Math.max(m, d), -Infinity)];
    const was = v.idsOf('IFCWORKSCHEDULE').find((x) => textOf(v.attr(x, id)) === KEY) ?? 0;
    const plan = put('IFCWORKSCHEDULE', was, { Name: strRaw(cmd.name), ...dates(was, [['StartTime', from, false], ['FinishTime', to, true]]), [old ? 'WorkControlType' : 'PredefinedType']: '.PLANNED.' }, () => ({ [id]: strRaw(KEY), CreationDate: old ? calendarDate(cmd.made) : strRaw(`${dateOf(cmd.made)}T00:00:00`) }));
    const control = old ? 'IFCRELASSIGNSTASKS' : 'IFCRELASSIGNSTOCONTROL';
    const top = was ? (rels(was, control, 'RelatingControl').flatMap((r) => refsOf(v.attr(r, 'RelatedObjects'))).find((x) => v.isA(x, 'IFCTASK') && textOf(v.attr(x, taskId)) === KEY) ?? 0) : 0;
    /** 일 하나와 그 날 */
    const task = (own: ExpressId, t: Omit<TaskWrite, 'before' | 'items'>): ExpressId => {
      const values: Values = { Name: strRaw(t.name), IsMilestone: t.point ? '.T.' : '.F.' };
      const time: [string, number | undefined, boolean][] = [['ScheduleStart', t.start, false], ['ScheduleFinish', t.end, !t.point]];
      if (!old) {
        const had = own ? refOf(v.attr(own, 'TaskTime')) : 0;
        if (t.start === undefined && t.end === undefined) values.TaskTime = '$';
        else values.TaskTime = refRaw(put('IFCTASKTIME', had, { ...dates(had, time), ScheduleDuration: t.long === undefined ? '$' : strRaw(durationText(t.long)), DurationType: t.long === undefined ? '$' : t.worked ? '.WORKTIME.' : '.ELAPSEDTIME.' }));
        values.PredefinedType = enumRaw(t.job === 'build' ? 'CONSTRUCTION' : t.job === 'remove' ? 'DEMOLITION' : 'NOTDEFINED');
        const next = put('IFCTASK', own, values, () => ({ [taskId]: strRaw(t.key) }));
        if (had && values.TaskTime === '$') b.remove(had);
        return next;
      }
      const next = put('IFCTASK', own, values, () => ({ [taskId]: strRaw(t.key) }));
      const rel = rels(next, control, 'RelatedObjects').find((r) => refOf(v.attr(r, 'RelatingControl')) === plan) ?? 0;
      const had = rel ? refOf(v.attr(rel, 'TimeForTask')) : 0;
      const dated = t.start !== undefined || t.end !== undefined;
      put(control, rel, { RelatedObjects: refListRaw([next]), RelatingControl: refRaw(plan), TimeForTask: dated ? refRaw(put('IFCSCHEDULETIMECONTROL', had, dates(had, time))) : '$' });
      if (had && !dated) b.remove(had);
      return next;
    };
    const root = task(top, { key: KEY, name: cmd.name, start: from, end: to, job: 'none' });
    if (!old) {
      if (!top) put(control, 0, { RelatedObjects: refListRaw([root]), RelatingControl: refRaw(plan) });
      const project = v.idsOf('IFCPROJECT')[0];
      if (project && !rels(plan, 'IFCRELDECLARES', 'RelatedDefinitions').length) put('IFCRELDECLARES', 0, { RelatingContext: refRaw(project), RelatedDefinitions: refListRaw([plan, root]) });
    }
    const nest = top ? (rels(top, 'IFCRELNESTS', 'RelatingObject')[0] ?? 0) : 0;
    const before = new Map((nest ? refsOf(v.attr(nest, 'RelatedObjects')) : []).map((x) => [textOf(v.attr(x, taskId)) ?? '', x]));
    /** 앞에 이 앱이 건 달력들: 일을 지우기 전에 찾는다 */
    const hung = new Map(old ? [] : [...(top ? [top] : []), ...before.values()].flatMap((x) => rels(x, control, 'RelatedObjects')).flatMap((r): [string, ExpressId][] => ((c) => ((key) => (key === KEY || key?.startsWith(`${KEY}:`) ? [[key, c] as [string, ExpressId]] : []))(v.isA(c, 'IFCWORKCALENDAR') ? textOf(v.attr(c, 'Identification')) : undefined))(refOf(v.attr(r, 'RelatingControl')))));
    for (const t of fresh) {
      at.set(t.key, task(before.get(t.key) ?? 0, t));
      before.delete(t.key);
    }
    put('IFCRELNESTS', nest, { RelatingObject: refRaw(root), RelatedObjects: refListRaw(fresh.map((t) => at.get(t.key)!)) });
    for (const gone of before.values()) drop(b, gone);
    sequences(fresh);
    if (!old) calendars(root, hung);
  }
  products();
  actuals();

  /** 파일의 일에 실제로 한 날(110차) */
  function actuals(): void {
    const type = old ? 'IFCSCHEDULETIMECONTROL' : 'IFCTASKTIME';
    const slot = old ? 'TimeForTask' : 'TaskTime';
    const holders = old ? 'IFCRELASSIGNSTASKS' : 'IFCTASK';
    const uses = new Map<ExpressId, number>();
    if (cmd.tasks.some((t) => t.real)) for (const x of v.idsOf(holders)) ((had) => had && uses.set(had, (uses.get(had) ?? 0) + 1))(refOf(v.attr(x, slot)));
    for (const t of cmd.tasks) {
      if (!t.real || !t.at) continue;
      const { from, to, share, seen } = t.real;
      // IFC2X3은 날을 건 관계가 없으면 적을 데가 없다. 떼어 적을 때 이름표(GlobalId)는 새 것이다
      const holder = old ? (rels(t.at, holders, 'RelatedObjects').find((r) => refOf(v.attr(r, slot))) ?? 0) : t.at;
      if (!holder) continue;
      const had = refOf(v.attr(holder, slot));
      const lone = had && uses.get(had) === 1 ? had : 0;
      const kept: Values = had && !lone ? Object.fromEntries((b.schema.table.attrs[b.schema.code(type)] ?? []).flatMap(({ name }) => (name === 'GlobalId' || name === 'OwnerHistory' ? [] : [[name, v.attrRaw(had, name) ?? '$']]))) : {};
      const values = { ...dates(lone, [['ActualStart', from, false], ['ActualFinish', to, true], ['StatusTime', seen, true]]), Completion: share > 0 ? formatReal(Number(share.toFixed(4))) : '$' };
      const next = put(type, lone, values, () => kept);
      if (next !== had) b.setAttr(holder, slot, refRaw(next));
    }
  }

  /** 앞뒤의 차례: 이 앱이 적은 일끼리의 것만 지금의 것으로 맞춘다 */
  function sequences(list: readonly TaskWrite[]): void {
    const mine = new Set(list.map((t) => at.get(t.key)!));
    const had = new Map<string, ExpressId>();
    for (const x of mine) for (const r of rels(x, 'IFCRELSEQUENCE', 'RelatedProcess')) if (mine.has(refOf(v.attr(r, 'RelatingProcess')))) had.set(`${refOf(v.attr(r, 'RelatingProcess'))} ${x} ${v.attrRaw(r, 'SequenceType')}`, r);
    for (const t of list)
      for (const { key, tie, lag } of t.before) {
        const from = at.get(key);
        const to = at.get(t.key)!;
        if (!from || from === to) continue;
        const type = enumRaw(SEQUENCE[tie]);
        const rel = had.get(`${from} ${to} ${type}`) ?? 0;
        had.delete(`${from} ${to} ${type}`);
        if (old) {
          put('IFCRELSEQUENCE', rel, { RelatingProcess: refRaw(from), RelatedProcess: refRaw(to), TimeLag: `${Math.round((lag ?? 0) * 86_400)}.`, SequenceType: type });
          continue;
        }
        const own = rel ? refOf(v.attr(rel, 'TimeLag')) : 0;
        // 일하는 날로 센 지연인지 달력의 날인지 표가 말하지 않으므로 짐작하지 않는다(NOTDEFINED)
        put('IFCRELSEQUENCE', rel, { RelatingProcess: refRaw(from), RelatedProcess: refRaw(to), TimeLag: lag ? refRaw(put('IFCLAGTIME', own, { LagValue: `IFCDURATION(${strRaw(durationText(lag))})`, DurationType: '.NOTDEFINED.' })) : '$', SequenceType: type });
        if (own && !lag) b.remove(own);
      }
    for (const r of had.values()) dropSequence(b, r);
  }

  /** 일마다 이은 부재 */
  function products(): void {
    const list = cmd.tasks.map((t) => ({ t, id: at.get(t.key)! }));
    const mine = new Map(list.filter(({ t }) => !t.at).map(({ t, id: x }) => [x, t]));
    /** 부재마다 그것을 세우는 일들 */
    const made = new Map<ExpressId, ExpressId[]>();
    for (const { t, id: x } of list) if (t.job === 'build') for (const p of new Set(t.items)) made.get(p)?.push(x) ?? made.set(p, [x]);
    // 한 관계에 이 앱의 일이 여럿 들 수 있어 관계마다 한 번만 본다
    const known = new Set([...mine.keys()].flatMap((x) => rels(x, 'IFCRELASSIGNSTOPRODUCT', 'RelatedObjects')));
    for (const r of known) {
      const p = refOf(v.attr(r, 'RelatingProduct'));
      // 다른 일이 함께 든 관계면 그 일은 둔다
      const next = refsOf(v.attr(r, 'RelatedObjects')).filter((o) => !mine.has(o) || made.get(p)?.includes(o));
      const left = made.get(p)?.filter((o) => !next.includes(o));
      if (left) made.delete(p), next.push(...left);
      if (next.length) b.setAttr(r, 'RelatedObjects', refListRaw(next));
      else b.remove(r);
    }
    for (const [p, tasks] of made) {
      const todo = tasks.filter((x) => mine.has(x) || !rels(x, 'IFCRELASSIGNSTOPRODUCT', 'RelatedObjects').some((r) => refOf(v.attr(r, 'RelatingProduct')) === p));
      if (todo.length) put('IFCRELASSIGNSTOPRODUCT', 0, { RelatedObjects: refListRaw(todo), RelatingProduct: refRaw(p) });
    }
    for (const { t, id: x } of list) {
      const all = rels(x, 'IFCRELASSIGNSTOPROCESS', 'RelatingProcess');
      const want = t.job === 'build' ? [] : [...new Set(t.items)];
      if (t.at) {
        const known = new Set(all.flatMap((r) => refsOf(v.attr(r, 'RelatedObjects'))));
        const more = want.filter((p) => !known.has(p));
        if (more.length) put('IFCRELASSIGNSTOPROCESS', 0, { RelatedObjects: refListRaw(more), RelatingProcess: refRaw(x) });
        continue;
      }
      // 부재가 아닌 것(자원 따위)을 함께 이은 관계는 그것만 남긴다
      all.forEach((r, i) => {
        const other = refsOf(v.attr(r, 'RelatedObjects')).filter((o) => !v.isA(o, 'IFCPRODUCT'));
        const next = [...other, ...(i ? [] : want)];
        if (next.length) b.setAttr(r, 'RelatedObjects', refListRaw(next));
        else b.remove(r);
      });
      if (!all.length && want.length) put('IFCRELASSIGNSTOPROCESS', 0, { RelatedObjects: refListRaw(want), RelatingProcess: refRaw(x) });
    }
  }

  /** 이 앱이 건 달력들: 요약 일의 것(KEY)과 일마다 고른 것(KEY:이름 — 104차). 앞에 적은 것(was)을 고치고, 쓰지 않게 된 것은 뗀다 */
  function calendars(root: ExpressId, was: ReadonlyMap<string, ExpressId>): void {
    // IFC4는 Start · Finish, IFC4X3은 StartDate · FinishDate
    const [start, finish] = b.schema.attrIndex(b.schema.code('IFCWORKTIME'), 'StartDate') < 0 ? (['Start', 'Finish'] as const) : (['StartDate', 'FinishDate'] as const);
    const want = new Map<string, { rest: CalendarWrite; tasks: ExpressId[] }>(cmd.rest ? [[KEY, { rest: cmd.rest, tasks: [root] }]] : []);
    for (const rest of cmd.calendars ?? []) ((tasks) => tasks.length && want.set(`${KEY}:${rest.name}`, { rest, tasks }))(fresh.flatMap((t) => (t.cal === rest.name ? [at.get(t.key)!] : [])));
    const timesOf = (own: ExpressId, slot: string): ExpressId[] => (own ? refsOf(v.attr(own, slot)) : []);
    const wipe = (times: readonly ExpressId[]): void => {
      for (const t of times) {
        const p = refOf(v.attr(t, 'RecurrencePattern'));
        b.remove(t);
        if (p) b.remove(p);
      }
    };
    /** 때 하나의 글: 요일의 되풀이나 시작과 끝 */
    const said = (t: ExpressId): string => ((p) => `${p ? v.attrRaw(p, 'WeekdayComponent') : ''} ${v.attrRaw(t, start)} ${v.attrRaw(t, finish)}`)(refOf(v.attr(t, 'RecurrencePattern')));
    const span = ([a, z]: readonly [number, number]): { text: string; make: () => ExpressId } => ({ text: ` ${strRaw(dateOf(a))} ${strRaw(dateOf(z))}`, make: () => put('IFCWORKTIME', 0, { [start]: strRaw(dateOf(a)), [finish]: strRaw(dateOf(z)) }) });
    for (const [key, own] of was) {
      if (want.has(key)) continue;
      const times = [...timesOf(own, 'WorkingTimes'), ...timesOf(own, 'ExceptionTimes')];
      for (const r of rels(own, 'IFCRELASSIGNSTOCONTROL', 'RelatingControl')) b.remove(r);
      b.remove(own);
      wipe(times);
    }
    for (const [key, { rest, tasks }] of want) {
      const own = was.get(key) ?? 0;
      const week = `(${[1, 2, 3, 4, 5, 6, 7].filter((d) => !rest.week.includes(d - 1)).join(',')})`;
      // 되풀이가 없는 때는 시작부터 끝까지 한 기간이다: 쉬는 요일이어도 일하는 날(104차)
      const lists = {
        WorkingTimes: [{ text: `${week} $ $`, make: () => put('IFCWORKTIME', 0, { RecurrencePattern: refRaw(put('IFCRECURRENCEPATTERN', 0, { RecurrenceType: '.WEEKLY.', WeekdayComponent: week })) }) }, ...(rest.work ?? []).map(span)],
        ExceptionTimes: rest.days.map(span),
      };
      const values: Values = { Name: optStrRaw(rest.name) };
      const gone: ExpressId[] = [];
      for (const slot of ['WorkingTimes', 'ExceptionTimes'] as const) {
        const [had, list] = [timesOf(own, slot), lists[slot]];
        if (own && had.length === list.length && had.every((t, i) => said(t) === list[i]!.text)) continue;
        values[slot] = list.length ? refListRaw(list.map((x) => x.make())) : '$';
        gone.push(...had);
      }
      const now = put('IFCWORKCALENDAR', own, values, () => ({ Identification: strRaw(key) }));
      wipe(gone);
      put('IFCRELASSIGNSTOCONTROL', own ? (rels(own, 'IFCRELASSIGNSTOCONTROL', 'RelatingControl')[0] ?? 0) : 0, { RelatedObjects: refListRaw(tasks), RelatingControl: refRaw(now) });
    }
  }
}

function dropSequence(b: TxBuilder, rel: ExpressId): void {
  const lag = b.view.isA(refOf(b.view.attr(rel, 'TimeLag')), 'IFCLAGTIME') ? refOf(b.view.attr(rel, 'TimeLag')) : 0;
  b.remove(rel);
  if (lag) b.remove(lag);
}
/** 이 앱이 적었다가 공정표에서 없앤 일: 그 일이 든 관계에서 빼고 날과 함께 지운다 */
function drop(b: TxBuilder, task: ExpressId): void {
  const v = b.view;
  const times = new Set<ExpressId>();
  for (const r of v.relationsOf(task)) {
    if (!v.has(r)) continue;
    if (v.isA(r, 'IFCRELSEQUENCE')) {
      dropSequence(b, r);
      continue;
    }
    if (v.attrIndex(r, 'TimeForTask') >= 0) ((t) => t && times.add(t))(refOf(v.attr(r, 'TimeForTask')));
    // 여럿을 적는 칸에서는 이 일만 빼고, 하나를 적는 칸이거나 비게 되면 관계를 지운다
    const rest = refsOf(v.attr(r, 'RelatedObjects'));
    const next = rest.filter((x) => x !== task);
    if (next.length && next.length < rest.length) b.setAttr(r, 'RelatedObjects', refListRaw(next));
    else b.remove(r);
  }
  if (v.attrIndex(task, 'TaskTime') >= 0) ((t) => t && times.add(t))(refOf(v.attr(task, 'TaskTime')));
  b.remove(task);
  for (const t of times) b.remove(t);
}
