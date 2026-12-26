/**
 * 공정표의 일들을 파일의 일(IfcTask)로 적을 것으로 바꾼다(103차, 순수 — DOM 없음). 적는 것은 모델 워커의 src/ifc/write/taskwrite.ts, 누르는 단추는 plandlg.ts.
 *
 * - 결정(2026-12-26) 시각: 공정표는 날까지만 안다. 시작은 그날 0시, 끝은 그날 23:59:59로 적는다. 끝을 0시로 적으면 다른 프로그램이 하루를 잃고, 8시나 17시로 적으면 앱이 일하는 시각을 지어낸 것이 된다
 * - 기간은 쉬는 날을 넣었으면 일하는 날(WORKTIME), 아니면 달력의 날(ELAPSEDTIME)이다. 지연은 어느 쪽인지 모르므로 말하지 않는다(NOTDEFINED)
 * - 일마다 고른 달력(104차)은 그 일에 건다. 고르지 않은 일은 요약 일의 달력을 따른다
 * - 파일에 든 일이면 규칙이나 고르기로 더 이은 부재만 적는다. 겹친 파일의 부재는 이 파일에 없어 적지 못한다
 */
import type { EditCommand, TaskWrite } from '../contracts/edit';
import { calendarsOf, restLeft, type Rest } from './plancal';
import type { Day } from './plandays';
import type { PlanFound } from './planjobs';
import { fileOf } from './plancut';

export interface TaskAsk {
  cmd: Extract<EditCommand, { c: 'schedule' }>;
  tasks: number;
  /** 이은 부재의 수(한 부재를 두 일이 하면 둘) */
  links: number;
  /** 겹친 파일의 것이라 적지 못한 부재의 수 */
  far: number;
}
/** 적을 것. said는 파일에 든 일들의 이음만으로 이은 것이다(파일의 일을 쓸 때) */
export function tasksToWrite(found: PlanFound, made: Day, words: { name: string; rest: string }, said?: PlanFound): TaskAsk {
  const { plan, of, site } = found;
  const calOf = calendarsOf(plan);
  /** 파일에는 예외가 일하는 때를 이기므로 쉬는 날들에서 대체 근무일을 도려내 적는다 */
  const written = (r: Rest): Pick<Rest, 'week' | 'days' | 'work'> => ({ week: r.week, days: restLeft(r), ...(r.work ? { work: r.work } : {}) });
  const flawed = new Set(found.flaws.map((f) => f.task));
  const ids = new Map(site.said.tasks.map((t) => [t.guid || `#${t.id}`, t.id]));
  const far = new Set<number>();
  const own = plan.tasks.flatMap((t): TaskWrite[] => {
    const known = new Set(said?.of.get(t.id));
    const items = of.get(t.id)!.filter((id) => (fileOf(id) ? (far.add(id), false) : !known.has(id)));
    const at = plan.from === 'file' ? ids.get(t.id) : undefined;
    if (plan.from === 'file' && (at === undefined || !items.length)) return [];
    const { start, end } = flawed.has(t) ? {} : t;
    const works = start === undefined || end === undefined ? undefined : calOf(t)?.works(start, end);
    return [{
      key: t.id, name: t.name.trim() || t.id, job: t.job, items,
      ...(at === undefined ? {} : { at }),
      ...(start === undefined ? {} : { start }),
      ...(end === undefined ? {} : { end }),
      ...(start === undefined || end === undefined ? {} : t.point ? { long: 0 } : works ? { long: works, worked: true as const } : { long: end - start + 1 }),
      ...(t.point ? { point: true as const } : {}),
      ...(t.cal === undefined ? {} : { cal: t.cal }),
      before: plan.from === 'file' ? [] : t.before.map(({ id, tie, lag }) => ({ key: id, tie, ...(lag ? { lag } : {}) })),
    }];
  });
  return {
    cmd: { c: 'schedule', targets: [], name: words.name, made, tasks: own, ...(plan.from === 'file' ? {} : { ...(plan.rest ? { rest: { name: words.rest, ...written(plan.rest) } } : {}), ...(plan.calendars ? { calendars: plan.calendars.map((c) => ({ name: c.name, ...written(c) })) } : {}) }) },
    tasks: own.length,
    links: own.reduce((n, t) => n + t.items.length, 0),
    far: far.size,
  };
}
