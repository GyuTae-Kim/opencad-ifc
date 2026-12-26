/**
 * 공정표(102차)의 일들과, 일마다 어느 부재를 하는지의 규칙(순수 — DOM 없음). 날의 셈은 plandays.ts, 표에서 읽는 것은 plancsv.ts, 부재와 잇는 것은 planjobs.ts, 넣는 칸은 plandlg.ts.
 *
 * - 일은 파일에 든 것(IfcTask) · CSV에서 읽은 것 · 층과 갈래로 만든 틀 가운데 하나다. 앱이 날짜와 앞뒤의 차례를 지어내지 않는다: 틀의 날은 비어 있다
 * - 파일의 일은 날과 차례를 언제나 파일에서 읽고, 더한 규칙과 고른 부재와 갈래만 기억한다
 * - 값은 프로젝트(IfcProject의 GlobalId)마다 이 브라우저에만 두고, 파일에는 적지 않는다. 고른 부재는 GlobalId로 둔다: 다시 내보낸 파일에서도 같은 부재다
 */
import type { TaskPlan } from '../contracts';
import { namedIn, restIn, type NamedRest, type Rest } from './plancal';
import { rangeOf, TIES, type Day, type Tie } from './plandays';
import { uiText } from './screen';
import { safeLocalStorage } from './theme';

export const PLANS_KEY = 'opencad-ifc.plans';
/** 기억하는 프로젝트의 수. 넘으면 오래된 것부터 버린다 */
const MOST = 20;

/** 세움 · 철거 · 부재를 세우지도 헐지도 않음(운반 · 유지 관리 · 마일스톤) */
export const JOBS = ['build', 'remove', 'none'] as const;
export type Job = (typeof JOBS)[number];
export const KINDS = ['footing', 'pile', 'column', 'beam', 'wall', 'slab', 'roof', 'stair', 'other', 'opening', 'skin'] as const;
export type PartKind = (typeof KINDS)[number];
export const KIND_WORDS: Readonly<Record<PartKind, string>> = { footing: '기초', pile: '말뚝', column: '기둥', beam: '보', wall: '벽', slab: '바닥판', roof: '지붕판', stair: '계단과 경사로', other: '그 밖의 부재', opening: '문과 창', skin: '마감' };

/** 규칙 하나: 넣은 것을 모두 만족하는 부재. 층은 이름, 번호와 재료는 쉼표로 나눈 것 가운데 하나, 속성은 「세트.속성」과 값, 구역은 이름 */
export interface Rule {
  floor?: string;
  kind?: PartKind;
  mark?: string;
  stuff?: string;
  prop?: string;
  value?: string;
  zone?: string;
}
export const RULE_KEYS = ['floor', 'kind', 'mark', 'stuff', 'prop', 'value', 'zone'] as const;
export interface Before {
  id: string;
  tie: Tie;
  /** 지연(날). 읽지 못했으면 null */
  lag?: number | null;
}
export interface Task {
  id: string;
  name: string;
  start?: Day;
  end?: Day;
  job: Job;
  /** 마일스톤: 날이 하나다 */
  point?: true;
  before: Before[];
  rules: Rule[];
  /** 고른 부재의 GlobalId */
  picks: string[];
  /** 고른 달력의 이름(104차). 없으면 일정의 쉬는 날이다 */
  cal?: string;
  /** 파일에서 이 일에 이어진 요소(파일의 일만) */
  items?: readonly number[];
}
export const SOURCES = ['file', 'csv', 'own'] as const;
export type Source = (typeof SOURCES)[number];
export interface Plan {
  from: Source;
  /** 읽은 표의 파일 이름 */
  name?: string;
  tasks: Task[];
  /** 물량을 일하는 날에 고르게 나눠 싣는다. 없으면 일이 끝나는 주에 */
  spread?: true;
  /** 쉬는 날(103차 — 사용자가 넣은 것). 없으면 모르는 것이다 */
  rest?: Rest;
  /** 일마다 고르는 달력들(104차). 이름이 겹치지 않는다 */
  calendars?: NamedRest[];
}

const DOWN = /^(DEMOLITION|DISMANTLE|REMOVAL)$/;
/** 부재를 세우거나 헐지 않는 일 */
const IDLE = /^(ATTENDANCE|LOGISTIC|MAINTENANCE|MOVE|OPERATION|DISPOSAL|ADJUSTMENT|CALIBRATION|EMERGENCY|INSPECTION|SAFETY|SHUTDOWN|STARTUP|TESTING|TROUBLESHOOTING)$/;
/** 파일의 일들. 아래에 일을 거느린 일은 부재가 바로 이어진 것만 넣는다: 요약 일의 기간은 아래 일들의 것이다 */
export function planOf({ tasks, links }: TaskPlan): Plan {
  const kept = tasks.filter((t) => !t.whole || t.items.length);
  const idOf = new Map(tasks.map((t) => [t.id, t.guid || `#${t.id}`]));
  const before = new Map<number, Before[]>();
  for (const l of links) {
    const tie = TIES.find((x) => l.type === `${x[0] === 'F' ? 'FINISH' : 'START'}_${x[1] === 'F' ? 'FINISH' : 'START'}`) ?? 'FS';
    ((b) => before.get(l.to)?.push(b) ?? before.set(l.to, [b]))({ id: idOf.get(l.from)!, tie, ...(l.lag === undefined ? {} : { lag: l.lag }) });
  }
  return {
    from: 'file',
    tasks: kept.map((t): Task => {
      const plan = rangeOf(t);
      const { start, end } = plan.start === undefined && plan.end === undefined ? rangeOf({ start: t.realStart, end: t.realEnd }) : plan;
      const point = !!t.milestone;
      const at = point ? (start ?? end) : undefined;
      return {
        id: idOf.get(t.id)!,
        name: [...t.path.slice(1), t.name || t.number || `#${t.id}`].join(' > '),
        ...(at !== undefined ? { start: at, end: at } : { ...(start === undefined ? {} : { start }), ...(end === undefined ? {} : { end }) }),
        job: DOWN.test(t.type) ? 'remove' : IDLE.test(t.type) || point ? 'none' : 'build',
        ...(point ? { point: true as const } : {}),
        before: before.get(t.id) ?? [],
        rules: [],
        picks: [],
        items: t.items,
      };
    }),
  };
}
/** 파일의 일에, 기억해 둔 규칙과 고른 부재와 갈래를 얹는다 */
export function withKept(plan: Plan, kept: Plan | undefined): Plan {
  if (kept?.from !== 'file') return plan;
  const own = new Map(kept.tasks.map((t) => [t.id, t]));
  return { ...plan, ...(kept.spread ? { spread: true } : {}), ...(kept.rest ? { rest: kept.rest } : {}), ...(kept.calendars ? { calendars: kept.calendars } : {}), tasks: plan.tasks.map((t) => ((k) => (k ? { ...t, job: k.job, rules: k.rules, picks: k.picks, ...(k.cal === undefined ? {} : { cal: k.cal }) } : t))(own.get(t.id))) };
}

/** 날을 쓸 수 없는 까닭: 시작이 없음 · 끝이 없음 · 둘 다 없음 · 끝이 시작보다 앞섬 */
export type Flaw = 'start' | 'end' | 'both' | 'order';
export const FLAWS: Readonly<Record<Flaw, string>> = { start: '시작하는 날이 없음', end: '끝나는 날이 없음', both: '날짜가 없음', order: '끝나는 날이 시작하는 날보다 앞섬' };
export function flawOf({ start, end }: Pick<Task, 'start' | 'end'>): Flaw | undefined {
  if (start === undefined && end === undefined) return 'both';
  if (start === undefined) return 'start';
  return end === undefined ? 'end' : end < start ? 'order' : undefined;
}

/** 층과 갈래마다의 틀. 날과 차례는 비워 둔다 */
export function frameTasks(cells: readonly { floor: string; kind: PartKind }[]): Task[] {
  return cells.map(({ floor, kind }, i): Task => ({ id: `t${i + 1}`, name: `${floor} ${uiText(KIND_WORDS[kind])}`.trim(), job: 'build', before: [], rules: [{ ...(floor ? { floor } : {}), kind }], picks: [] }));
}

const text = (v: unknown): v is string => typeof v === 'string' && !!v.trim();
const whole = (v: unknown): v is number => Number.isInteger(v);
export function ruleOf(x: unknown): Rule {
  const f = (x ?? {}) as Record<string, unknown>;
  return Object.fromEntries(RULE_KEYS.flatMap((k) => (text(f[k]) && (k !== 'kind' || KINDS.includes(f[k] as PartKind)) ? [[k, (f[k] as string).trim()]] : [])));
}
/** 규칙에 아무것도 넣지 않았는지. 값만 넣은 것도 그렇다 */
export const blank = (r: Rule): boolean => !RULE_KEYS.some((k) => k !== 'value' && r[k]);
/** 읽은 것에서. 꼴이 아닌 일은 뺀다 */
export function planIn(x: unknown): Plan | undefined {
  const f = (x ?? {}) as Record<string, unknown>;
  if (!SOURCES.includes(f.from as Source) || !Array.isArray(f.tasks)) return undefined;
  const calendars = (Array.isArray(f.calendars) ? f.calendars : []).flatMap((c) => namedIn(c) ?? []).filter((c, i, l) => l.findIndex((x) => x.name === c.name) === i);
  const named = new Set(calendars.map((c) => c.name));
  const tasks = f.tasks.flatMap((e: unknown): Task[] => {
    const t = (e ?? {}) as Record<string, unknown>;
    if (!text(t.id) || typeof t.name !== 'string') return [];
    const before = (Array.isArray(t.before) ? t.before : []).flatMap((b: Record<string, unknown> | null): Before[] => (b && text(b.id) && TIES.includes(b.tie as Tie) ? [{ id: b.id, tie: b.tie as Tie, ...(b.lag === null || (typeof b.lag === 'number' && Number.isFinite(b.lag)) ? { lag: b.lag } : {}) }] : []));
    return [{ id: t.id, name: t.name, ...(whole(t.start) ? { start: t.start } : {}), ...(whole(t.end) ? { end: t.end } : {}), job: JOBS.includes(t.job as Job) ? (t.job as Job) : 'build', ...(t.point === true ? { point: true as const } : {}), before, rules: (Array.isArray(t.rules) ? t.rules : []).map(ruleOf), picks: (Array.isArray(t.picks) ? t.picks : []).filter(text), ...(named.has(t.cal as string) ? { cal: t.cal as string } : {}) }];
  });
  return { from: f.from as Source, ...(text(f.name) ? { name: f.name } : {}), tasks, ...(f.spread === true ? { spread: true as const } : {}), ...((r) => (r ? { rest: r } : {}))(restIn(f.rest)), ...(calendars.length ? { calendars } : {}) };
}

type Store = [project: string, plan: unknown][];
const stored = (): Store => {
  try {
    const x: unknown = JSON.parse(safeLocalStorage()?.getItem(PLANS_KEY) ?? 'null');
    return Array.isArray(x) ? x.filter((e): e is Store[number] => Array.isArray(e) && typeof e[0] === 'string') : [];
  } catch {
    return [];
  }
};
export const readPlan = (project: string): Plan | undefined => (project ? planIn(stored().find(([p]) => p === project)?.[1]) : undefined);
/** 기억한다. 프로젝트를 모르거나 하지 못했으면 false */
export function keepPlan(project: string, plan: Plan): boolean {
  if (!project) return false;
  try {
    const to = safeLocalStorage();
    const own: Plan = { ...plan, tasks: plan.tasks.map(({ items: _, ...t }) => t) };
    to?.setItem(PLANS_KEY, JSON.stringify([...stored().filter(([p]) => p !== project), [project, own]].slice(-MOST)));
    return !!to;
  } catch {
    return false;
  }
}
