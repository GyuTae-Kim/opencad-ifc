/**
 * 기성 내역서에 적을 것을 평평한 값으로(111차, 순수 — DOM 없음): 지금 셈한 것(ProgFound)과 마감할 때 떠 둔 것(Closing)에서 같은 꼴을 낸다. 표와 그림은 progsheet.ts, 떠 두는 꼴은 progbook.ts.
 *
 * - 마감한 회차를 다시 뽑는 것은 떠 둔 값을 적는 것이지 다시 셈하는 것이 아니다. 모형이나 표시나 단가를 읽지 않으므로 그 뒤에 무엇을 고쳐도 같은 표다
 * - 떠 두지 않는 것은 층의 평면과 부재마다의 목록뿐이다(형상까지 담으면 브라우저의 자리가 모자란다). 다시 뽑은 종이에 그렇다고 적는다
 * - 110차에 마감한 것에는 누계만 있다(bare). 전체와 지난번까지를 0으로 꾸미지 않고 누계만 적는다. 그때의 화폐도 모르므로 지금의 것을 붙이지 않는다
 */
import type { ExpressId } from '../contracts';
import type { Skip } from './bill';
import type { JoineryFloor } from './joinery';
import type { Cash } from './money';
import type { Segs } from './planarea';
import { dayText, type Day } from './plandays';
import { type Closed, type Closing, type Paper, WHYS } from './progbook';
import type { Pace, ProgElement, ProgFound, ProgLine, State } from './progjobs';

export interface SheetLine extends Omit<ProgLine, 'row' | 'name'> {
  name: string;
  /** 지금 모형에는 없는 줄 */
  gone?: true;
}
/** 일정의 일 하나와 견준 것 */
export type TaskRow = [name: string, start: Day, end: Day, count: number, done: number, some: number, none: number, last: Day | null, pace: Pace, days: number];
export interface Sheet {
  /** 그림의 칸에 붙일 요소의 번호(DXF의 도면층이 그 갈래다) */
  id: ExpressId;
  day: Day;
  /** 지난번: 없으면 처음부터 */
  since?: Paper['since'];
  lines: SheetLine[];
  priced: boolean;
  cash: Cash;
  /** 층마다의 부재의 수 */
  floors: Paper['floors'];
  curve: ProgFound['curve'];
  tasks: TaskRow[] | null;
  changed: Paper['changed'];
  missing: Paper['missing'];
  told: Paper['told'];
  /** 지금 셈한 것에만 있다 */
  live?: { states: ProgFound['states']; elements: readonly ProgElement[]; floors: readonly JoineryFloor[]; prints: ReadonlyMap<string, readonly { e: ProgElement; segs: Segs }[]> };
  /** 다시 뽑는 회차의 이름과 마감한 때. bare면 누계만 떠 둔 것 */
  past?: { name: string; at: string; bare?: true };
}
/** 층의 차례와 저마다의 상태의 수 */
function floorsIn({ site, states }: ProgFound): Paper['floors'] {
  const by = new Map<string, Record<State, number>>();
  for (const [e, s] of states) ((k) => (by.get(k) ?? by.set(k, { done: 0, now: 0, part: 0, left: 0 }).get(k)!)[s]++)(e.floor?.name ?? '');
  return [...new Set([...site.floors.map((f) => f.name), ''])].flatMap((name) => ((c) => (c ? [[name, c.done, c.now, c.part, c.left] as Paper['floors'][number]] : []))(by.get(name)));
}
export function sheetOf(found: ProgFound, nameOf: (l: ProgLine) => string): Sheet {
  const { site, period: { day, from }, tasks, missing } = found;
  const lost = new Map<string, Paper['missing'][number]>();
  for (const { key, face } of missing) ((k) => (lost.get(k) ?? lost.set(k, [face ? face[0] || face[1] : key, face?.[2] ?? '', 0]).get(k)!)[2]++)(face ? JSON.stringify([face[0] || face[1], face[2]]) : key);
  return {
    id: site.elements[0]?.id ?? 0, day,
    ...(from === undefined ? {} : { since: typeof from === 'number' ? ['day', dayText(from), from] : ['round', `${from.name} (${dayText(from.day)})`, from.day] }),
    lines: found.lines.map((x) => (({ row, ...l }): SheetLine => ({ ...l, name: nameOf(x), ...(row ? {} : { gone: true as const }) }))(x)),
    priced: found.priced, cash: site.book.cash ?? {}, floors: floorsIn(found), curve: found.curve,
    tasks: tasks && tasks.map((t): TaskRow => [t.task.name, t.task.start!, t.task.end!, t.count, t.done, t.some, t.none.length, t.last ?? null, t.pace, t.days]),
    changed: found.changed.map(({ e }) => [e.mark || e.name, e.floor?.name ?? '', e.name]),
    missing: [...lost.values()],
    told: { lost: found.lost, far: site.far, both: site.both, unmeasured: site.rows.filter((r) => !r.lines.length).map((r) => nameOf({ row: r } as ProgLine)), services: site.elements.filter((e) => e.service).length },
    live: { states: found.states, elements: site.elements, floors: site.floors, prints: site.prints },
  };
}

/** 마감할 때 떠 둘 것 */
function packed({ lines, since, priced, cash, floors, curve, tasks, changed, missing, told }: Sheet, toSI: (l: SheetLine) => number): Pick<Closing, 'lines' | 'paper'> {
  return {
    lines: lines.map((l): Closed => ({
      floor: l.floor, key: l.key, measure: l.measure, value: l.cum, unit: l.unit, toSI: toSI(l), main: l.main, amount: l.cost ? l.cost.cum : null, name: l.name, trade: l.trade, total: l.total, prev: l.prev,
      ...(l.cost ? { cost: [l.cost.price, l.cost.per, l.cost.total, l.cost.prev] as NonNullable<Closed['cost']> } : {}),
      ...((why) => (why.length ? { why } : {}))([...l.skips, ...(l.short ? ['short' as const] : []), ...(l.cost?.prevless ? ['prevless' as const] : []), ...(l.gone ? ['gone' as const] : [])]),
    })),
    paper: { ...(since ? { since } : {}), priced, cash, floors, curve: { by: curve.by, real: curve.real.map((p) => [p.day, p.v]), plan: curve.plan.map((p) => [p.day, p.v]) }, ...(tasks ? { tasks } : {}), changed, missing, told },
  };
}
/** 지금 셈한 것을 마감할 때 떠 둘 것으로 */
export const closingOf = (found: ProgFound, nameOf: (l: ProgLine) => string): Pick<Closing, 'lines' | 'paper'> => packed(sheetOf(found, nameOf), (l) => found.site.units[l.measure].toSI);
/** 떠 둔 회차에서 */
export function sheetOfPast({ name, at, day, lines, paper }: Closing, id: ExpressId): Sheet {
  const past = { name, at, ...(paper ? {} : { bare: true as const }) };
  const points = (l: readonly (readonly [Day, number])[] = []): { day: Day; v: number }[] => l.map(([d, v]) => ({ day: d, v }));
  return {
    id, day, past,
    ...(paper?.since ? { since: paper.since } : {}),
    lines: lines.filter((l) => paper || l.value || l.amount).map((l): SheetLine => {
      const has = (w: (typeof WHYS)[number]): boolean => !!l.why?.includes(w);
      return {
        floor: l.floor, key: l.key, name: l.name, trade: l.trade, measure: l.measure as SheetLine['measure'], unit: l.unit, total: l.total ?? 0, prev: l.prev ?? 0, cum: l.value, main: l.main,
        ...(l.amount === null ? {} : { cost: { price: l.cost?.[0] ?? 0, per: l.cost?.[1] ?? '', total: l.cost?.[2] ?? 0, prev: l.cost?.[3] ?? 0, cum: l.amount, ...(has('prevless') ? { prevless: true as const } : {}) } }),
        skips: (l.why ?? []).filter((w): w is Skip => w !== 'short' && w !== 'prevless' && w !== 'gone'), ...(has('short') ? { short: true as const } : {}), ...(has('gone') ? { gone: true as const } : {}),
      };
    }),
    priced: paper?.priced ?? lines.some((l) => l.amount !== null), cash: paper?.cash ?? {}, floors: paper?.floors ?? [],
    curve: { by: paper?.curve.by ?? 'cost', real: points(paper?.curve.real), plan: points(paper?.curve.plan) },
    tasks: (paper?.tasks as TaskRow[] | undefined) ?? null, changed: paper?.changed ?? [], missing: paper?.missing ?? [], told: paper?.told ?? { lost: 0, far: 0, both: 0, unmeasured: [], services: 0 },
  };
}
