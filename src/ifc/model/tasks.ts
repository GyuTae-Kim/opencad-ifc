/**
 * 공정표(102차)에 쓸, 파일에 든 일(IfcTask)과 차례(IfcRelSequence)와 거기 이어진 요소들. 날을 어떻게 읽는지는 화면 쪽(src/app/plandays.ts)이 정한다: 여기서는 적힌 글을 그대로 넘긴다.
 *
 * 근거(buildingSMART IFC4.3 — 102차):
 * - 「IfcTask」를 읽음: 일은 IfcRelNests로 아래 일을 거느리고, 맨 위에 모든 일을 묶는 요약 일을 두라고 한다. 목록의 차례는 IfcRelNests의 것이고 일의 앞뒤(IfcRelSequence)와는 따로다. 마일스톤은 기간이 없다. TaskTime에 시작 · 끝 · 기간을 적는다
 * - 검색 요지: 「IfcRelSequence」의 RelatingProcess가 앞선 일이고 RelatedProcess가 뒤의 일이다. 「IfcProcess」에서 일이 쓰는(다루는) 제품은 IfcRelAssignsToProcess로, 일이 만들어 내는 제품은 IfcRelAssignsToProduct로 잇는다
 * - 철거인지는 PredefinedType(DEMOLITION · DISMANTLE · REMOVAL)이 말한다. 둘 가운데 어느 관계로 이었든 그 일의 부재로 본다: 내보내는 프로그램마다 쓰는 쪽이 다르다
 * - IFC2X3은 날을 일이 아니라 IfcRelAssignsTasks의 IfcScheduleTimeControl에 적고, 날의 꼴도 글이 아니라 IfcCalendarDate다
 */
import type { EntityStore, ExpressId, TaskFact, TaskLink, TaskPlan } from '../../contracts';
import { enumOf } from './plansymbols';
import { groupMembers } from './relations';
import { attr, attrAny, idsOf, isA, nameOf, numOf, ref, refs, str, textAttr } from './util';

const two = (v: number): string => String(v).padStart(2, '0');
/** 날의 글. IFC4는 적힌 글 그대로, IFC2X3은 달력의 날과 시각을 같은 꼴로 */
function dayText(store: EntityStore, id: ExpressId, name: string): string {
  const v = attr(store, id, name);
  const text = str(v).trim();
  if (text) return text;
  const at = ref(v);
  if (!at || !store.has(at)) return '';
  const [date, time] = isA(store, at, 'IfcDateAndTime') ? [ref(attr(store, at, 'DateComponent')), ref(attr(store, at, 'TimeComponent'))] : [at, 0];
  const [y, m, d] = ['YearComponent', 'MonthComponent', 'DayComponent'].map((k) => numOf(attr(store, date, k)));
  if (![y, m, d].every(Number.isInteger)) return '';
  const [h, min, s] = ['HourComponent', 'MinuteComponent', 'SecondComponent'].map((k) => (time ? numOf(attr(store, time, k)) || 0 : 0)) as [number, number, number];
  return `${String(y).padStart(4, '0')}-${two(m!)}-${two(d!)}${time ? `T${two(h)}:${two(min)}:${two(Math.floor(s))}` : ''}`;
}
/** 지연(날). 읽을 수 없으면 null, 없으면 undefined */
function lagOf(store: EntityStore, rel: ExpressId): number | null | undefined {
  const v = attr(store, rel, 'TimeLag');
  // IFC2X3은 초로 적는다(IfcTimeMeasure)
  const secs = numOf(v);
  if (Number.isFinite(secs)) return secs ? secs / 86_400 : undefined;
  const id = ref(v);
  if (!id) return undefined;
  const text = str(attr(store, id, 'LagValue')).trim();
  const m = /^([-+]?)P(?:(\d+(?:[.,]\d+)?)W)?(?:(\d+(?:[.,]\d+)?)D)?(?:T(?:(\d+(?:[.,]\d+)?)H)?(?:(\d+(?:[.,]\d+)?)M)?(?:(\d+(?:[.,]\d+)?)S)?)?$/.exec(text);
  if (!m) return null;
  const [w, d, h, min, s] = m.slice(2).map((x) => Number((x ?? '0').replace(',', '.'))) as [number, number, number, number, number];
  const days = (m[1] === '-' ? -1 : 1) * (w * 7 + d + (h + min / 60 + s / 3600) / 24);
  return days || undefined;
}

export function taskPlan(store: EntityStore): TaskPlan {
  const ids = [...idsOf(store, 'IfcTask')];
  if (!ids.length) return { schedules: [], tasks: [], links: [] };
  const known = new Set(ids);
  const up = new Map<ExpressId, ExpressId>();
  const order = new Map<ExpressId, number>();
  // IFC2X3은 IfcRelNests가 일도 거느린다. IfcRelAggregates로 묶은 파일도 있다
  for (const rel of [...idsOf(store, 'IfcRelNests'), ...idsOf(store, 'IfcRelAggregates')]) {
    const whole = ref(attr(store, rel, 'RelatingObject'));
    if (known.has(whole)) refs(attr(store, rel, 'RelatedObjects')).forEach((id, i) => known.has(id) && id !== whole && !up.has(id) && (up.set(id, whole), order.set(id, i)));
  }
  const kids = new Set(up.values());
  const items = new Map<ExpressId, Set<ExpressId>>();
  const put = (task: ExpressId, to: ExpressId): void => {
    if (!known.has(task) || !to || !store.has(to)) return;
    const own = items.get(task) ?? new Set();
    items.set(task, own);
    if (isA(store, to, 'IfcGroup')) for (const id of groupMembers(store, to)) own.add(id);
    else if (isA(store, to, 'IfcProduct')) own.add(to);
  };
  for (const rel of idsOf(store, 'IfcRelAssignsToProcess')) for (const id of refs(attr(store, rel, 'RelatedObjects'))) put(ref(attr(store, rel, 'RelatingProcess')), id);
  for (const rel of idsOf(store, 'IfcRelAssignsToProduct')) for (const id of refs(attr(store, rel, 'RelatedObjects'))) put(id, ref(attr(store, rel, 'RelatingProduct')));
  const times = new Map<ExpressId, ExpressId>();
  for (const rel of idsOf(store, 'IfcRelAssignsTasks')) for (const id of refs(attr(store, rel, 'RelatedObjects'))) ((t) => t && times.set(id, t))(ref(attr(store, rel, 'TimeForTask')));
  /** 맨 위에서 이 일의 바로 위까지. 돌고 도는 묶음은 거기서 끊는다 */
  const over = (id: ExpressId): ExpressId[] => {
    const out: ExpressId[] = [];
    for (let at = up.get(id); at && !out.includes(at) && at !== id; at = up.get(at)) out.unshift(at);
    return out;
  };
  const facts = ids.map((id): { fact: TaskFact; key: number[] } => {
    const time = ref(attr(store, id, 'TaskTime')) || (times.get(id) ?? 0);
    const said = (name: string): string => (time ? dayText(store, time, name) : '');
    const [start, end, realStart, realEnd] = [said('ScheduleStart'), said('ScheduleFinish'), said('ActualStart'), said('ActualFinish')];
    const above = over(id);
    return {
      fact: {
        id,
        guid: store.guid(id) ?? '',
        name: nameOf(store, id).trim(),
        number: str(attrAny(store, id, ['Identification', 'TaskId'])).trim(),
        path: above.map((x) => nameOf(store, x).trim()).filter(Boolean),
        ...(start ? { start } : {}),
        ...(end ? { end } : {}),
        ...(realStart ? { realStart } : {}),
        ...(realEnd ? { realEnd } : {}),
        ...(time ? ((d) => (d ? { long: d } : {}))(textAttr(store, time, 'ScheduleDuration').trim()) : {}),
        ...(/^T(RUE)?$/.test(enumOf(store, id, 'IsMilestone')) ? { milestone: true as const } : {}),
        type: enumOf(store, id, 'PredefinedType'),
        ...(kids.has(id) ? { whole: true as const } : {}),
        items: [...(items.get(id) ?? [])],
      },
      key: [...above, id].map((x) => (up.has(x) ? order.get(x)! : x)),
    };
  });
  // 목록의 차례: 위 일의 차례, 그 안의 차례
  facts.sort((a, b) => {
    for (let i = 0; i < Math.min(a.key.length, b.key.length); i++) if (a.key[i] !== b.key[i]) return a.key[i]! - b.key[i]!;
    return a.key.length - b.key.length || a.fact.id - b.fact.id;
  });
  const links = [...idsOf(store, 'IfcRelSequence')].flatMap((rel): TaskLink[] => {
    const [from, to] = [ref(attr(store, rel, 'RelatingProcess')), ref(attr(store, rel, 'RelatedProcess'))];
    const lag = lagOf(store, rel);
    return known.has(from) && known.has(to) ? [{ from, to, type: enumOf(store, rel, 'SequenceType'), ...(lag === undefined ? {} : { lag }) }] : [];
  });
  return { schedules: [...idsOf(store, 'IfcWorkSchedule')].map((id) => nameOf(store, id).trim()).filter(Boolean), tasks: facts.map((x) => x.fact), links };
}
