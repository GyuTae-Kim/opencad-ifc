/**
 * 준공 인수인계 장부가 읽는, 파일에 적힌 유지 보수의 일(IfcTask)과 자산(IfcAsset — 112차). 장부의 나머지는 assets.ts이고, 되풀이를 날로 옮기는 것은 화면 쪽(src/app/assetlog.ts)이다. 어느 기기의 것인지는 assets.ts가 셈한 기기들로 옮긴다.
 *
 * 근거(buildingSMART IFC4.3 — 112차에 모두 읽음):
 * - 「IfcTaskTypeEnum」: 손보는 일은 MAINTENANCE이고, INSPECTION · TESTING · CALIBRATION · ADJUSTMENT는 4.3에 더해졌다. 종류를 적지 않은 아래 일은 위 일의 종류를 따른다(스스로 정함). IFC2X3의 일에는 종류를 적을 데가 없어 읽지 않는다
 * - 「IfcTaskTimeRecurring」: 되풀이하는 일의 때. IfcTaskTime에 Recurrence(IfcRecurrencePattern)가 더 있다
 * - 「IfcRecurrencePattern」과 「IfcRecurrenceTypeEnum」: 갈래마다 쓰는 칸이 정해져 있다. Interval은 그 갈래의 단위로 잰 사이이고 없으면 1이다. Occurrences는 몇 번 하고 마치는지다. Position은 몇째인지이고 음수는 끝에서 센다.
 *   BY_DAY_COUNT와 BY_WEEKDAY_COUNT는 무엇을 세는지 적혀 있지 않아 읽지 않고 odd로 말한다. 몇째 요일(BY_POSITION)은 요일이 하나일 때만 읽는다
 * - 「IfcAsset」: 한 덩어리로 다루는 요소들의 묶음이다. Identification은 자산 대장의 번호, IncorporationDate는 공사에 편입하거나 설치하거나 완성한 날, 값은 취득한 값 · 지금의 값 · 바꾸는 값 · 장부의 값이다. IFC2X3에서는 번호가 AssetID이고 날이 IfcCalendarDate다
 */
import type { AssetDeed, AssetJob, AssetRepeat, EntityStore, ExpressId } from '../../contracts';
import { enumOf } from './plansymbols';
import { groupMembers } from './relations';
import { dayText } from './tasks';
import { modelUnits } from './units';
import { attr, attrAny, idsOf, isA, nameOf, numOf, ref, refs, str, textAttr } from './util';

const UPKEEP = /^(MAINTENANCE|INSPECTION|TESTING|CALIBRATION|ADJUSTMENT)$/;
/** 요소들을 장부의 기기로 옮긴 것과, 옮기지 못한 것의 수 */
export type Seated = (ids: Iterable<ExpressId>) => { items: ExpressId[]; more: number };

/** 되풀이. 읽을 수 없으면 null */
function repeatOf(store: EntityStore, id: ExpressId): AssetRepeat | null {
  const list = (name: string): number[] => ((v) => (Array.isArray(v) ? v.map(numOf).filter(Number.isInteger) : []))(attr(store, id, name)).sort((a, b) => a - b);
  const one = (name: string): number | undefined => ((v) => (Number.isInteger(v) ? v : undefined))(numOf(attr(store, id, name)));
  const [days, weekdays, months, nth, times] = [list('DayComponent'), list('WeekdayComponent'), list('MonthComponent'), one('Position'), one('Occurrences')];
  const every = one('Interval') ?? 1;
  if (every < 1 || (times !== undefined && times < 1)) return null;
  const base = { every, ...(times === undefined ? {} : { times }) };
  switch (enumOf(store, id, 'RecurrenceType')) {
    case 'DAILY':
      return { ...base, unit: 'day' };
    case 'WEEKLY':
      return { ...base, unit: 'week', ...(weekdays.length ? { weekdays } : {}) };
    case 'MONTHLY_BY_DAY_OF_MONTH':
      return { ...base, unit: 'month', ...(days.length ? { days } : {}) };
    case 'YEARLY_BY_DAY_OF_MONTH':
      return { ...base, unit: 'year', ...(days.length ? { days } : {}), ...(months.length ? { months } : {}) };
    case 'MONTHLY_BY_POSITION':
      return weekdays.length === 1 && nth ? { ...base, unit: 'month', weekdays, nth } : null;
    case 'YEARLY_BY_POSITION':
      return weekdays.length === 1 && nth && months.length ? { ...base, unit: 'year', weekdays, nth, months } : null;
    default:
      return null;
  }
}

/** 손보는 일들. 때가 적힌 것과, 아래 일이 없는 것만 */
export function upkeepJobs(store: EntityStore, seated: Seated): AssetJob[] {
  const ids = [...idsOf(store, 'IfcTask')];
  if (!ids.length) return [];
  const known = new Set(ids);
  const up = new Map<ExpressId, ExpressId>();
  for (const rel of [...idsOf(store, 'IfcRelNests'), ...idsOf(store, 'IfcRelAggregates')]) {
    const whole = ref(attr(store, rel, 'RelatingObject'));
    if (known.has(whole)) for (const id of refs(attr(store, rel, 'RelatedObjects'))) if (known.has(id) && id !== whole && !up.has(id)) up.set(id, whole);
  }
  const kids = new Set(up.values());
  /** 이 일부터 맨 위까지. 돌고 도는 묶음은 거기서 끊는다 */
  const line = (id: ExpressId): ExpressId[] => {
    const out = [id];
    for (let at = up.get(id); at && !out.includes(at); at = up.get(at)) out.push(at);
    return out;
  };
  const kindOf = (id: ExpressId): string => line(id).map((x) => enumOf(store, x, 'PredefinedType')).find((k) => k && k !== 'NOTDEFINED') ?? '';
  const mine = ids.filter((id) => UPKEEP.test(kindOf(id)));
  if (!mine.length) return [];
  const made = new Map<ExpressId, ExpressId[]>();
  for (const r of idsOf(store, 'IfcRelDefinesByType')) made.set(ref(attr(store, r, 'RelatingType')), refs(attr(store, r, 'RelatedObjects')));
  const items = new Map<ExpressId, Set<ExpressId>>();
  const put = (task: ExpressId, to: ExpressId): void => {
    // 사람이나 자원에 이은 것은 손볼 것이 아니다
    if (!known.has(task) || !to || !store.has(to) || !['IfcGroup', 'IfcProduct', 'IfcTypeObject'].some((c) => isA(store, to, c))) return;
    const own = items.get(task) ?? items.set(task, new Set()).get(task)!;
    if (isA(store, to, 'IfcGroup')) for (const id of groupMembers(store, to)) own.add(id);
    else if (isA(store, to, 'IfcProduct')) own.add(to);
    // 형식에 이은 일은 그 형식의 것 모두의 일이다
    else for (const id of made.get(to) ?? []) own.add(id);
  };
  for (const rel of idsOf(store, 'IfcRelAssignsToProcess')) for (const id of refs(attr(store, rel, 'RelatedObjects'))) put(ref(attr(store, rel, 'RelatingProcess')), id);
  for (const rel of idsOf(store, 'IfcRelAssignsToProduct')) for (const id of refs(attr(store, rel, 'RelatedObjects'))) put(id, ref(attr(store, rel, 'RelatingProduct')));
  return mine.flatMap((id): AssetJob[] => {
    const time = ref(attr(store, id, 'TaskTime'));
    if (!time && kids.has(id)) return [];
    const said = (name: string): string => (time ? dayText(store, time, name) : '');
    const [start, done, ended] = [said('ScheduleStart') || said('ScheduleFinish'), said('ActualFinish'), numOf(time ? attr(store, time, 'Completion') : undefined)];
    const again = time && isA(store, time, 'IfcTaskTimeRecurring') ? ref(attr(store, time, 'Recurrence')) : 0;
    const every = again ? repeatOf(store, again) : undefined;
    // 어디에도 잇지 않은 아래 일은 위 일의 기기를 손본다. 놓인 것이 없는 형식에 이었으면 손볼 기기가 없는 일이다
    const own = line(id).map((x) => items.get(x)).find(Boolean);
    const above = line(id).slice(1).map((x) => nameOf(store, x).trim()).filter(Boolean).reverse();
    return [{
      guid: textAttr(store, id, 'GlobalId') || `#${id}`, name: nameOf(store, id).trim() || str(attrAny(store, id, ['Identification', 'TaskId'])).trim(), ...(above.length ? { path: above } : {}), type: kindOf(id), ...seated(own ?? []),
      ...(start ? { start } : {}), ...(done ? { done } : ended >= 1 && !again ? { done: said('ActualStart') || start } : {}), ...(every ? { every } : again ? { odd: true as const } : {}),
    }];
  });
}

/** 사람이나 회사의 이름 */
function actorOf(store: EntityStore, id: ExpressId): string {
  if (!id || !store.has(id)) return '';
  if (isA(store, id, 'IfcPersonAndOrganization')) return [ref(attr(store, id, 'ThePerson')), ref(attr(store, id, 'TheOrganization'))].map((x) => actorOf(store, x)).filter(Boolean).join(' · ');
  if (isA(store, id, 'IfcPerson')) return ['FamilyName', 'GivenName'].map((k) => textAttr(store, id, k).trim()).filter(Boolean).join(' ') || str(attrAny(store, id, ['Identification', 'Id'])).trim();
  return nameOf(store, id).trim() || str(attrAny(store, id, ['Identification', 'Id'])).trim();
}

/** 자산 대장의 줄들과 화폐 */
export function assetDeeds(store: EntityStore, seated: Seated): { deeds: AssetDeed[]; currency: string } {
  const ids = [...idsOf(store, 'IfcAsset')];
  if (!ids.length) return { deeds: [], currency: '' };
  const cost = (id: ExpressId, name: string): number | undefined => ((v) => (Number.isFinite(v) ? v : undefined))(((c) => (c ? numOf(attr(store, c, 'AppliedValue')) : NaN))(ref(attr(store, id, name))));
  return {
    currency: modelUnits(store).byType.get('MONETARYUNIT')?.symbol ?? '',
    deeds: ids.map((id): AssetDeed => {
      const said = (name: string): string => actorOf(store, ref(attr(store, id, name)));
      const costs = (['OriginalValue', 'CurrentValue', 'TotalReplacementCost', 'DepreciatedValue'] as const).map((k) => cost(id, k));
      const [owner, user, keeper, since] = [said('Owner'), said('User'), said('ResponsiblePerson'), dayText(store, id, 'IncorporationDate')];
      return { guid: textAttr(store, id, 'GlobalId') || `#${id}`, name: nameOf(store, id).trim(), number: str(attrAny(store, id, ['Identification', 'AssetID'])).trim(), ...(owner ? { owner } : {}), ...(user ? { user } : {}), ...(keeper ? { keeper } : {}), ...(since ? { since } : {}), costs: costs.map((c) => c ?? null) as AssetDeed['costs'], ...seated(groupMembers(store, id)) };
    }),
  };
}
