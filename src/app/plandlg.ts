/**
 * 「공정표 저장(PDF·DXF·CSV)」의 창(102차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 부재와 물량을 모으고 잇는 것은 planjobs.ts, 표는 plansheet.ts, 일을 기억하는 것은 planbook.ts, 날짜 막대는 planbar.ts.
 *
 * - 일을 넣는 길 셋: 파일에 든 일, 다른 프로그램의 표(CSV), 층과 갈래마다의 틀. 앱은 날짜를 짐작해 넣지 않는다
 * - 달력(104차): 일정의 쉬는 날과 대체 근무일, 이름을 붙여 일마다 고르는 달력. 다른 탭에서 고친 일정은 바로 가져온다: 나중에 고친 탭이 앞의 것을 지우지 않게
 * - 일마다 규칙이나 고른 부재로 잇는다. 고칠 때마다 다시 잇고, 형상과 물량은 다시 모으지 않는다
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import { type PriceBook, readPrices } from './billprices';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import type { Counted, CutHost } from './cutjobs';
import { data, h } from './dom';
import { fmtCount, fmtNum, readErrorText } from './format';
import { cellsOf, textOf } from './pricelist';
import { blank, frameTasks, JOBS, keepPlan, KIND_WORDS, KINDS, planIn, planOf, PLANS_KEY, readPlan, withKept, type Job, type PartKind, type Plan, type Rule, type Task } from './planbook';
import { COLUMN_WORDS, COLUMNS, guessColumns, tasksIn, type Column, type Columns, type CsvPlan } from './plancsv';
import { dayName, hasRest, restDays, restIn, restOf, spanText, type NamedRest, type Rest } from './plancal';
import { dayOf, dayText, type Day, type DayOrder } from './plandays';
import { askRules, linkPlan, pickedIn, planSite, type Asked, type PlanFound, type PlanSite } from './planjobs';
import { JOB_WORDS, PlanBoard, type PourDay } from './plansheet';
import { fileOf, ownId } from './plancut';
import { tasksToWrite } from './plantasks';
import { placeRooms } from './roomdlg';
import { screenLanguage, uiText } from './screen';
import { projectOf } from './seats';

const EMPTY = '벽, 바닥, 기둥, 보처럼 공정에 이을 부재가 없어 공정표를 만들 수 없습니다.';
const MUTE = '해석 기능이 멈춰 부재를 묻지 못했습니다. 공정표를 만들 수 없습니다.';
const ORDER_WORDS: Readonly<Record<DayOrder, string>> = { ymd: '년 · 월 · 일', dmy: '일 · 월 · 년', mdy: '월 · 일 · 년' };

/** 창에서 고치는 공정: 앞 판과 견줄 때도 같은 것을 쓴다 */
export interface Planning {
  site: PlanSite;
  plan: Plan;
}
/** 공정 하나를 모형에 잇는다. 물은 것은 known에 남겨 다시 묻지 않는다 */
export async function linked(host: Pick<CutHost, 'client' | 'tree'>, { site, plan }: Planning, known: { asked: Asked; guids: Map<string, ExpressId> } = { asked: new Map(), guids: new Map() }): Promise<PlanFound> {
  await askRules(host, plan, known.asked);
  await pickedIn(host, plan, known.guids);
  return linkPlan(site, plan, known.asked, known.guids, host.tree);
}
/** 앞 판의 모형에 같은 공정을 잇는다. 파일의 일이면 앞 판의 파일에 든 일과 날이다 */
export async function plannedIn(host: CutHost, counted: Counted, stopped: () => boolean, plan: Plan): Promise<PlanFound | null> {
  const site = await planSite(host, stopped, counted);
  return site && linked(host, { site, plan: plan.from === 'file' ? withKept(planOf(site.said), plan) : plan });
}

const guidsIn = (host: Pick<CutHost, 'client'>) => (ids: Uint32Array): Promise<string[]> => host.client.query<string[]>({ q: 'guids', ids });
/** 처음 보일 공정: 이 브라우저에 기억해 둔 것, 없으면 파일에 든 일 */
async function firstPlan(host: CutHost, { said }: PlanSite): Promise<{ project: string; first: Plan }> {
  const project = await projectOf(host.index, guidsIn(host));
  const kept = readPlan(project);
  return { project, first: said.tasks.length && (!kept || kept.from === 'file') ? withKept(planOf(said), kept) : (kept ?? { from: 'own', tasks: [] }) };
}
/** 창을 열었을 때와 같은 일정을 모형에 이은 것(103차 현장 점검). 그만두었거나 해석이 멈췄으면 null */
export async function planNow(host: CutHost, counted: Counted, stopped: () => boolean): Promise<PlanFound | null> {
  const site = await planSite(host, stopped, counted);
  return site && linked(host, { site, plan: (await firstPlan(host, site)).first });
}
/** 도면 묶음에 넣을 공정표(103차): 창을 열었을 때와 같은 일정이다. 일정은 프로젝트의 것이라 틀에는 담지 않는다 */
export async function planBound(host: CutHost, counted: Counted, unit: ModelIndexData['lengthUnit'], stopped: () => boolean, book?: PriceBook): Promise<Planned | { why: string }> {
  const site = await planSite(host, stopped, counted);
  if (!site) return { why: MUTE };
  if (!site.elements.length) return { why: EMPTY };
  const { first } = await firstPlan(host, site);
  counted.planning = first;
  const made = planMade(await linked(host, { site, plan: first }), unit, host.over, book, await poursOn(counted, stopped));
  return made.empty ? { why: '날짜가 있는 일이 없어 공정표를 넣지 못했습니다. 「공정표 저장」에서 먼저 일정을 넣으세요.' } : made;
}

/** 콘크리트를 치는 구획에 날짜를 넣어 두었으면(130차) 날마다의 구획과 양 */
async function poursOn(counted: Counted, stopped: () => boolean): Promise<PourDay[]> {
  const { readPours } = await import('./pourbook');
  if (!(counted.pourSet ?? readPours()).days?.length) return [];
  const found = await counted.pours(stopped);
  const by = new Map<string, PourDay>();
  for (const p of found?.pours ?? []) {
    if (!p.day) continue;
    const own = by.get(p.day) ?? { day: p.day, names: [], volume: 0 };
    by.set(p.day, own);
    own.names.push(p.name);
    own.volume += p.volume;
    if (p.trucks !== undefined) own.trucks = (own.trucks ?? 0) + p.trucks;
  }
  return [...by.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
}
/** 잇고 나서 할 말들 */
export function planText(board: PlanBoard): string[] {
  const { found, units, left } = board;
  const n = fmtCount;
  return [
    ...(found.flaws.length ? [`날짜를 쓸 수 없는 일 ${n(found.flaws.length)}개는 막대와 주마다의 물량에 넣지 못했습니다.`] : []),
    ...(found.backward.length ? [`앞선 일보다 먼저 하는 일이 ${n(found.backward.length)}개 있습니다.`] : []),
    ...(found.floating.length ? [`받치는 것보다 먼저 서는 부재가 ${n(new Set(found.floating.map((f) => f.id)).size)}개 있습니다.`] : []),
    ...(found.plan.tasks.length && found.free.length ? [`어느 일에도 들지 않은 부재가 ${n(found.free.length)}개 있습니다.`] : []),
    ...(found.shared.length ? [`두 일 이상에 든 부재가 ${n(found.shared.length)}개 있습니다. 물량은 마지막에 끝나는 일에 한 번만 실었습니다.`] : []),
    ...(found.undone.length ? [`세우기를 마치기 전에 철거하는 부재가 ${n(found.undone.length)}개 있습니다.`] : []),
    ...(found.empty.length ? [`부재가 없는 일이 ${n(found.empty.length)}개 있습니다.`] : []),
    ...(found.weekend.length ? [found.rested ? `쉬는 날에 시작하거나 끝나는 일이 ${n(found.weekend.length)}개 있습니다.` : `토요일이나 일요일에 시작하거나 끝나는 일이 ${n(found.weekend.length)}개 있습니다.`] : []),
    ...(found.resting.length ? [`쉬는 날에만 하는 일이 ${n(found.resting.length)}개 있습니다. 나눈 물량은 그 쉬는 날들에 넣었습니다.`] : []),
    ...(found.missing ? [`골라서 이은 부재 가운데 ${n(found.missing)}개는 이 파일에 없습니다.`] : []),
    ...(found.plan.tasks.length && left.concrete ? [`주에 싣지 못한 콘크리트는 ${fmtNum(left.concrete)} ${units.volume.symbol}입니다.`] : []),
  ];
}
type Planned = BoardMade & { board: PlanBoard };
export function planMade(found: PlanFound, unit: ModelIndexData['lengthUnit'], over?: CutHost['over'], book: PriceBook = readPrices(), pours: readonly PourDay[] = []): Planned {
  const files = (over?.names ?? []).filter((_, i) => found.site.elements.some((e) => fileOf(e.id) === i + 1));
  const board = new PlanBoard(found, unit, book, files, pours);
  const { tasks } = found.plan;
  return {
    board,
    ...(!tasks.length ? { empty: '아직 일이 없습니다. 아래에서 일정을 넣어 주세요.' } : !found.range ? { empty: '날짜가 있는 일이 없습니다. 일마다 시작하는 날과 끝나는 날을 넣어 주세요.' } : {}),
    count: `일 ${fmtCount(tasks.length)}개를 ${fmtCount(board.weeks.length)}주에 적습니다. 끝나는 부재는 ${fmtCount(board.total.built)}개입니다.`,
    notes: planText(board),
    place: (type, ask) => placeRooms(board, type, ask),
  };
}

/** 같은 공정인지: 기억하는 꼴로 견준다(파일의 요소는 기억하지 않는다) */
const samePlan = (a: Plan, b: Plan): boolean => JSON.stringify(planIn(a)) === JSON.stringify(planIn(b));
const dayIn = (el: HTMLInputElement): Day | undefined => ((m) => (m ? dayOf(Number(m[1]), Number(m[2]), Number(m[3])) : undefined))(/^(\d{4})-(\d\d)-(\d\d)$/.exec(el.value));

/** 창 안의 칸들 */
class PlanDesk {
  readonly el = h('div', {});
  private readonly told = h('p', { class: 'note', role: 'status' });
  private readonly list = h('div', { class: 'plan-list' });
  private readonly sheet = h('div', {});
  private readonly looks = h('div', { class: 'plan-looks' });
  private readonly rest = h('details', { class: 'groups' });
  private readonly count = h('span', {});
  /** 일마다 이어진 부재의 수를 적는 칸 */
  private readonly counts = new Map<string, HTMLElement>();
  constructor(
    private plan: Plan,
    private readonly site: PlanSite,
    private readonly picked: readonly ExpressId[],
    private readonly ways: {
      /** 고친 공정으로 다시 잇는다 */
      solve(plan: Plan): Promise<PlanFound | null>;
      keep(plan: Plan): boolean;
      /** 이 브라우저에 지금 기억해 둔 공정 */
      kept(): Plan | undefined;
      live(): boolean;
      guids(ids: readonly ExpressId[]): Promise<string[]>;
      show?: (ids: readonly ExpressId[]) => void;
      film?: () => void;
      /** 일들을 파일의 일로 적는다(103차). 한 일을 말로 준다 */
      write?: () => Promise<string[]>;
      board(): PlanBoard;
    },
  ) {
    const file = planOf(site.said).tasks.length;
    const act = (label: string, run: () => void): HTMLButtonElement => {
      const b = h('button', { type: 'button', class: 'mini' }, label);
      b.addEventListener('click', run);
      return b;
    };
    const csv = h('input', { type: 'file', accept: '.csv,.tsv,.txt,text/csv', hidden: true });
    csv.addEventListener('change', () => {
      const f = csv.files?.[0];
      csv.value = '';
      if (f) void this.read(f);
    });
    const spread = h('select', {}, h('option', { value: '' }, '일이 끝나는 주에'), h('option', { value: 'even' }, '일하는 날에 고르게 나눠'));
    spread.value = plan.spread ? 'even' : '';
    spread.addEventListener('change', () => {
      const { spread: _, ...own } = this.plan;
      this.set(spread.value ? { ...own, spread: true } : own);
    });
    this.calendar();
    const stored = (e: StorageEvent): void => {
      if (!ways.live()) return removeEventListener('storage', stored);
      const kept = e.key === null || e.key === PLANS_KEY ? ways.kept() : undefined;
      if (!kept || samePlan(kept, this.plan)) return;
      this.plan = kept;
      spread.value = kept.spread ? 'even' : '';
      this.calendar();
      this.fill();
      this.sheet.replaceChildren();
      this.say('다른 탭에서 고친 일정을 가져왔습니다.');
      void ways.solve(kept).then((f) => f && this.after());
    };
    addEventListener('storage', stored);
    this.el.append(
      h('details', { class: 'groups', open: '' },
        h('summary', {}, '일정 넣기'),
        h('div', { class: 'acts' },
          ...(file ? [act(`파일에 든 일 ${fmtCount(file)}개 쓰기`, () => this.replace(withKept(planOf(site.said), undefined)))] : []),
          act('공정표 CSV 읽기', () => csv.click()), csv,
          act('층과 갈래로 틀 만들기', () => this.frame())),
        h('p', { class: 'hint' }, file ? '파일에 일(IfcTask)이 들어 있습니다. 다른 프로그램의 표를 읽거나, 층과 갈래마다 일을 만들어 날짜를 넣을 수도 있습니다.' : '이 파일에는 일(IfcTask)이 없습니다. 다른 프로그램의 표를 읽거나, 층과 갈래마다 일을 만들어 날짜를 넣으세요.'),
        h('p', { class: 'hint' }, '앱은 날짜를 짐작해 넣지 않습니다. 일정은 이 브라우저에만 저장합니다. 파일에 넣으려면 「일정을 파일에 적기」를 누르세요.'),
        this.sheet,
        h('label', { class: 'field' }, h('span', {}, '물량을 싣는 주'), spread), this.told, this.rest),
      h('details', { class: 'groups' }, h('summary', {}, '일마다 부재 잇기', ' ', this.count), h('p', { class: 'hint' }, '규칙에 넣은 것을 모두 만족하는 부재를 잇습니다. 모형에서 부재를 고른 뒤 이 창을 열면 고른 것도 이을 수 있습니다.'), this.list),
      this.looks,
    );
    this.fill();
    this.after();
  }
  private say(...text: string[]): void {
    this.told.replaceChildren(...text.flatMap((t, i) => [...(i ? [' '] : []), h('span', {}, t)]));
  }
  /** 고친 공정을 기억하고 다시 잇는다 */
  private set(plan: Plan): void {
    this.plan = plan;
    if (!this.ways.keep(plan)) this.say('일정을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
    void this.ways.solve(plan).then((f) => f && this.after());
  }
  private replace(plan: Plan): void {
    this.say('');
    this.set({ ...plan, ...(this.plan.spread ? { spread: true } : {}), ...(this.plan.rest ? { rest: this.plan.rest } : {}), ...(this.plan.calendars ? { calendars: this.plan.calendars } : {}) });
    this.fill();
  }
  private edit(id: string, change: (t: Task) => Task): void {
    this.set({ ...this.plan, tasks: this.plan.tasks.map((t) => (t.id === id ? change(t) : t)) });
  }
  /** 달력 하나의 칸들: 쉬는 요일, 쉬는 날들, 거기 들어도 일하는 날들 */
  private restRows(now: Rest, put: (rest: Rest) => void): HTMLElement[] {
    const bad = h('p', { class: 'note', role: 'status' });
    const boxes = [0, 1, 2, 3, 4, 5, 6].map((i) => h('input', { type: 'checkbox', value: String(i), ...(now.week.includes(i) ? { checked: '' } : {}) }));
    const lines = (label: string, hint: string, days: Rest['days']): HTMLTextAreaElement => {
      const el = h('textarea', { rows: '3', placeholder: hint, translate: 'no', autocomplete: 'off', spellcheck: 'false', 'aria-label': label });
      el.value = days.map(spanText).join('\n');
      return el;
    };
    const [off, on] = [lines('쉬는 날들', '2026-05-05\n2026-09-24 ~ 2026-09-26', now.days), lines('일하는 날들', '2026-05-09', now.work ?? [])];
    const read = (): void => {
      const [a, b] = [restDays(off.value), restDays(on.value)];
      const lost = [...a.bad, ...b.bad];
      const week = boxes.flatMap((x, i) => (x.checked ? [i] : []));
      bad.replaceChildren(
        ...(week.length === 7 ? [h('span', {}, '일하는 요일이 하나는 있어야 합니다. 쉬는 요일은 쓰지 않았습니다.'), ' '] : []),
        ...(lost.length ? [h('span', {}, `읽지 못한 줄 ${fmtCount(lost.length)}개: ${lost.slice(0, 5).map((x) => uiText(`${fmtCount(x.line)}번째 줄 「${x.text}」`)).join(', ')}${lost.length > 5 ? ' …' : ''}`), ' ', h('span', {}, '2026-05-05처럼 해부터 적어 주세요.')] : []),
      );
      put({ week: week.length < 7 ? week : [], days: a.days, ...(b.days.length ? { work: b.days } : {}) });
    };
    for (const el of [...boxes, off, on]) el.addEventListener('change', read);
    return [
      h('div', { class: 'plan-week' }, ...boxes.map((b, i) => h('label', { class: 'inline' }, b, data(dayName(i))))),
      h('label', { class: 'field' }, h('span', {}, '쉬는 날들(한 줄에 하루나 기간 하나)'), off),
      h('label', { class: 'field' }, h('span', {}, '쉬는 요일이나 쉬는 날이어도 일하는 날들(대체 근무)'), on),
      bad,
    ];
  }
  /** 쉬는 날(103차)과 일마다 고르는 달력들(104차)을 넣는 칸 */
  private calendar(): void {
    const put = (rest: Rest | undefined): void => {
      const { rest: _, ...own } = this.plan;
      this.set(rest ? { ...own, rest } : own);
    };
    const act = (label: string, run: () => void, name = ''): HTMLButtonElement => {
      const b = h('button', { type: 'button', class: 'mini' }, h('span', {}, label), ...(name ? [' ', data(name)] : []));
      b.addEventListener('click', run);
      return b;
    };
    const files = this.site.said.calendars ?? [];
    const odd = (l: readonly { odd?: true }[]): void => void (l.some((c) => c.odd) && this.say('이 달력의 되풀이 가운데 읽지 못한 것이 있습니다. 쉬는 날을 확인하세요.'));
    // 파일의 일을 쓰는 중이고 일마다 다른 달력이 걸려 있으면 그대로 옮길 수 있다
    const used = this.plan.from === 'file' ? files.filter((c) => c.tasks?.length) : [];
    const each = (): void => {
      const ids = new Map(this.site.said.tasks.map((t) => [t.id, t.guid || `#${t.id}`]));
      const list: NamedRest[] = [];
      const of = new Map<string, string>();
      for (const c of used) {
        const name = this.freeName(c.name || uiText('파일의 달력'), list);
        list.push({ ...restOf(c), name });
        for (const t of c.tasks!) of.set(ids.get(t)!, name);
      }
      this.set({ ...this.plan, calendars: list, tasks: this.plan.tasks.map(({ cal: _, ...t }) => ((name) => (name === undefined ? t : { ...t, cal: name }))(of.get(t.id))) });
      this.calendar();
      this.fill();
      odd(used);
    };
    this.rest.replaceChildren(
      h('summary', {}, '쉬는 날'),
      ...this.restRows(this.plan.rest ?? { week: [], days: [] }, (rest) => put(restIn(rest))),
      ...files.flatMap((c) => ((rest) => (hasRest(rest) ? [act('파일의 달력 쓰기', () => (put(restIn(rest)), this.calendar(), odd([c])), c.name)] : []))(restOf(c))),
      ...(used.length > 1 ? [act('파일의 달력을 일마다 쓰기', each)] : []),
      h('p', { class: 'hint' }, '쉬는 날을 넣으면 일하는 날에만 물량을 나눠 싣고, 쉬는 날에 시작하거나 끝나는 일을 말합니다. 앱은 공휴일을 짐작해 넣지 않습니다.'),
      ...(this.plan.calendars ?? []).map((c) => this.named(c)),
      act('다른 달력 더하기', () => {
        const name = this.freeName(uiText('새 달력'));
        // 일정의 쉬는 날에서 시작한다: 대개 한두 가지만 다르다
        this.set({ ...this.plan, calendars: [...(this.plan.calendars ?? []), { ...(this.plan.rest ?? { week: [], days: [] }), name }] });
        this.opened.add(name);
        this.calendar();
        this.fill();
      }),
      h('p', { class: 'hint' }, '쉬지 않는 양생이나 토요일에도 일하는 골조처럼 달력이 다른 일이 있으면 달력을 더하고, 일마다 고르거나 이름에 든 말로 한꺼번에 고릅니다.'),
    );
  }
  /** 이미 있는 이름이면 뒤에 수를 붙인다 */
  private freeName(name: string, list: readonly NamedRest[] = this.plan.calendars ?? [], but?: string): string {
    for (let n = 1; ; n++) {
      const next = n > 1 ? `${name} (${n})` : name;
      if (!list.some((c) => c.name !== but && c.name === next)) return next;
    }
  }
  /** 펼쳐 둔 달력들의 이름 */
  private readonly opened = new Set<string>();
  /** 이름 붙인 달력 하나의 칸 */
  private named(c: NamedRest): HTMLElement {
    const swap = (next: NamedRest | null): void => {
      const { calendars = [], ...own } = this.plan;
      const list = calendars.flatMap((x) => (x.name === c.name ? (next ?? []) : x));
      this.set({ ...own, ...(list.length ? { calendars: list } : {}), tasks: own.tasks.map(({ cal, ...t }) => (cal === undefined ? t : cal !== c.name ? { ...t, cal } : next ? { ...t, cal: next.name } : t)) });
    };
    const many = h('span', { class: 'sub' });
    const count = (): void => void (many.textContent = `일 ${fmtCount(this.plan.tasks.filter((t) => t.cal === c.name).length)}개`);
    count();
    const name = h('input', { type: 'text', autocomplete: 'off', value: c.name });
    name.addEventListener('change', () => {
      const to = this.freeName(name.value.trim() || c.name, undefined, c.name);
      this.opened.delete(c.name);
      this.opened.add(to);
      swap({ ...this.plan.calendars!.find((x) => x.name === c.name)!, name: to });
      this.calendar();
      this.fill();
    });
    const word = h('input', { type: 'text', autocomplete: 'off', placeholder: uiText('양생') });
    const button = (label: string, run: () => void): HTMLButtonElement => {
      const b = h('button', { type: 'button', class: 'mini' }, label);
      b.addEventListener('click', run);
      return b;
    };
    const use = (): void => {
      const want = word.value.normalize('NFKC').trim().toLowerCase();
      const hit = want ? this.plan.tasks.filter((t) => t.name.normalize('NFKC').toLowerCase().includes(want)) : [];
      if (!hit.length) return this.say('이름에 그 말이 든 일이 없습니다.');
      this.set({ ...this.plan, tasks: this.plan.tasks.map((t) => (hit.includes(t) ? { ...t, cal: c.name } : t)) });
      this.say(`일 ${fmtCount(hit.length)}개가 이 달력을 씁니다.`);
      this.calendar();
      this.fill();
    };
    word.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      use();
    });
    const box = h('details', { class: 'groups plan-calendar', ...(this.opened.has(c.name) ? { open: '' } : {}) },
      h('summary', {}, data(c.name), ' ', many),
      h('label', { class: 'field' }, h('span', {}, '달력의 이름'), name),
      ...this.restRows(c, (rest) => swap({ ...rest, name: c.name })),
      h('div', { class: 'plan-row' }, h('label', { class: 'field' }, h('span', {}, '이름에 이 말이 든 일'), word), button('이 달력을 쓰기', use)),
      button('이 달력 지우기', () => (swap(null), this.calendar(), this.fill())));
    box.addEventListener('toggle', () => void (box.open ? this.opened.add(c.name) : this.opened.delete(c.name)));
    return box;
  }
  /** 일의 달력을 고르는 칸. 더한 달력이 없으면 두지 않는다 */
  private calendarOf(id: string): HTMLElement[] {
    const { calendars = [] } = this.plan;
    if (!calendars.length) return [];
    const el = h('select', {}, h('option', { value: '' }, '일정의 쉬는 날'), ...calendars.map((c, i) => h('option', { value: String(i + 1), translate: 'no' }, c.name)));
    el.value = String(1 + calendars.findIndex((c) => c.name === this.plan.tasks.find((t) => t.id === id)?.cal) || '');
    el.addEventListener('change', () => {
      this.edit(id, ({ cal: _, ...t }) => (el.value ? { ...t, cal: calendars[Number(el.value) - 1]!.name } : t));
      this.calendar();
    });
    return [h('label', { class: 'field' }, h('span', {}, '달력'), el)];
  }
  /** 이은 뒤: 일마다의 수와, 살펴볼 것을 모형에서 보는 단추 */
  private after(): void {
    const { found, troubles } = this.ways.board();
    for (const [id, el] of this.counts) el.textContent = `부재 ${fmtCount(found.of.get(id)?.length ?? 0)}개`;
    this.count.textContent = `(${fmtCount(this.plan.tasks.length)})`;
    const { show, film, write } = this.ways;
    const see = troubles.filter((t) => t.rows.some((r) => r.ids.length) && t.key !== 'flaw');
    const play = h('button', { type: 'button' }, '모형에서 날짜별로 보기');
    play.addEventListener('click', () => film?.());
    const put = h('button', { type: 'button' }, '일정을 파일에 적기');
    put.addEventListener('click', () => {
      put.disabled = true;
      void write!().then((l) => this.say(...l), () => undefined).finally(() => (put.disabled = false));
    });
    this.looks.replaceChildren(
      ...(film && found.range ? [play] : []),
      ...(write && found.range ? [put] : []),
      ...(show ? see.map((t) => {
        const b = h('button', { type: 'button', class: 'mini' }, data(t.title), ' ', h('span', {}, '모형에서 보기'));
        b.addEventListener('click', () => show([...new Set(t.rows.flatMap((r) => r.ids))]));
        return b;
      }) : []),
    );
  }

  /** 층과 갈래마다의 틀: 부재가 있는 짝만, 낮은 층부터 */
  private frame(): void {
    const { elements, floors } = this.site;
    const rank = new Map(floors.map((f, i) => [f.key, i]));
    const cells = new Map<string, { floor: string; kind: PartKind; at: number }>();
    for (const e of elements) if (e.kind !== 'skin') cells.set(`${e.floor?.name ?? ''}\n${e.kind}`, { floor: e.floor?.name ?? '', kind: e.kind, at: e.floor ? (rank.get(e.floor.key) ?? floors.length) : -1 });
    const list = [...cells.values()].sort((a, b) => a.at - b.at || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
    this.sheet.replaceChildren();
    this.replace({ from: 'own', tasks: frameTasks(list) });
    this.say(`층과 갈래마다 일 ${fmtCount(list.length)}개를 만들었습니다. 날짜는 비어 있습니다.`);
    (this.list.parentElement as HTMLDetailsElement).open = true;
  }

  /** CSV를 읽어 열을 고르는 칸을 놓는다 */
  private async read(f: File): Promise<void> {
    let why = '';
    const bytes = await f.arrayBuffer().catch((e: unknown) => ((why = readErrorText(e, false)), null));
    if (!bytes) return this.say(why);
    const text = textOf(bytes, screenLanguage()).replace(/^\u{feff}/u, '');
    const cells = cellsOf(text);
    // 머리줄 앞에 제목을 적은 표가 있다: 이름과 날을 알아본 첫 줄부터다
    const top = Math.max(0, cells.slice(0, 20).findIndex((r) => ((g) => g.name !== undefined && (g.start !== undefined || g.end !== undefined))(guessColumns(r))));
    const rows = cells.slice(top);
    if (rows.length < 2) return this.say('이 파일에서 표를 읽지 못했습니다. 첫 줄에 열의 이름이 있는 CSV 파일이어야 합니다.');
    const at: Columns = guessColumns(rows[0]!);
    let order: DayOrder | undefined;
    const ask = h('div', {});
    const use = (): void => {
      const got = tasksIn(rows, at, order);
      const { from } = this.plan;
      // 같은 표를 다시 읽으면 이은 것은 그대로 둔다
      const old = from === 'csv' ? new Map(this.plan.tasks.map((t) => [t.id, t])) : new Map<string, Task>();
      this.replace({ from: 'csv', name: f.name, tasks: got.tasks.map((t) => ((o) => (o && o.name === t.name && !t.rules.length && !t.picks.length ? { ...t, rules: o.rules, picks: o.picks, ...(o.cal === undefined ? {} : { cal: o.cal }) } : t))(old.get(t.id))) });
      this.heard(got, ask, (o) => ((order = o), use()));
    };
    const pick = (c: Column): HTMLElement => {
      const el = h('select', {}, h('option', { value: '' }, '없음'), ...rows[0]!.map((s, i) => h('option', { value: String(i), translate: 'no' }, s.trim() || String(i + 1))));
      el.value = at[c] === undefined ? '' : String(at[c]);
      el.addEventListener('change', () => {
        if (el.value) at[c] = Number(el.value);
        else delete at[c];
        order = undefined;
        use();
      });
      return h('label', { class: 'field' }, h('span', {}, COLUMN_WORDS[c]), el);
    };
    this.sheet.replaceChildren(h('details', { class: 'groups', open: '' }, h('summary', {}, '표의 열 고르기'), h('p', { class: 'hint' }, data(f.name)), h('div', { class: 'plan-columns' }, ...COLUMNS.map(pick)), ask));
    use();
  }
  /** 읽은 표에서 할 말과, 월과 일의 차례를 묻는 칸 */
  private heard({ tasks, bad, orders, lost }: CsvPlan, ask: HTMLElement, choose: (o: DayOrder) => void): void {
    const n = fmtCount;
    this.say(
      `표에서 일 ${n(tasks.length)}개를 읽었습니다.`,
      ...(bad.length ? [`날짜로 읽지 못한 칸 ${n(bad.length)}개: ${bad.slice(0, 5).map((b) => uiText(`${n(b.line)}번째 줄 「${b.text}」`)).join(', ')}${bad.length > 5 ? ' …' : ''}`] : []),
      ...(lost.length ? [`찾지 못한 앞선 일 ${n(lost.length)}개: ${lost.slice(0, 5).map((l) => `${l.task} ← ${l.text}`).join(', ')}${lost.length > 5 ? ' …' : ''}`] : []),
    );
    if (orders.length < 2) return ask.replaceChildren();
    const el = h('select', {}, h('option', { value: '' }, '고르세요'), ...orders.map((o) => h('option', { value: o }, ORDER_WORDS[o])));
    el.addEventListener('change', () => el.value && choose(el.value as DayOrder));
    ask.replaceChildren(h('label', { class: 'field' }, h('span', {}, '날짜의 차례'), el), h('p', { class: 'note' }, '이 표의 날짜는 어느 쪽이 월이고 어느 쪽이 일인지 알 수 없습니다. 고르기 전에는 그 날짜를 비워 둡니다.'));
  }

  private fill(): void {
    this.counts.clear();
    this.list.replaceChildren(...this.plan.tasks.map((t) => this.row(t)));
  }
  /** 일 하나의 칸. 규칙은 펼칠 때 만든다 */
  private row(t: Task): HTMLElement {
    const fixed = this.plan.from === 'file';
    const count = h('span', { class: 'sub' });
    this.counts.set(t.id, count);
    const date = (key: 'start' | 'end', label: string): HTMLElement => {
      const el = h('input', { type: 'date', value: t[key] === undefined ? '' : dayText(t[key]!), ...(fixed ? { disabled: '' } : {}) });
      el.addEventListener('change', () => this.edit(t.id, ({ [key]: _, ...own }) => ((d) => (d === undefined ? own : { ...own, [key]: d }) as Task)(dayIn(el))));
      return h('label', { class: 'field' }, h('span', {}, label), el);
    };
    const job = h('select', {}, ...JOBS.map((j) => h('option', { value: j }, JOB_WORDS[j])));
    job.value = t.job;
    job.addEventListener('change', () => this.edit(t.id, (x) => ({ ...x, job: job.value as Job })));
    const box = h('details', { class: 'plan-task' }, h('summary', {}, data(t.name), ' ', count));
    box.addEventListener('toggle', () => {
      if (!box.open || box.childElementCount > 1) return;
      box.append(h('div', { class: 'plan-days' }, date('start', '시작'), date('end', '끝'), h('label', { class: 'field' }, h('span', {}, '하는 일'), job), ...this.calendarOf(t.id)), this.rules(t.id));
    });
    return box;
  }
  private rules(id: string): HTMLElement {
    const box = h('div', { class: 'plan-rules' });
    const draw = (): void => {
      const t = this.plan.tasks.find((x) => x.id === id)!;
      const rules = t.rules.length ? t.rules : [{}];
      const put = (i: number, r: Rule | null): void => this.edit(id, (x) => ({ ...x, rules: (r ? rules.map((o, k) => (k === i ? r : o)) : rules.filter((_, k) => k !== i)).filter((o) => !blank(o) || !!o.value) }));
      const more = h('button', { type: 'button', class: 'mini' }, '규칙 더하기');
      more.addEventListener('click', () => {
        const at = this.rule({}, rules.length, (r) => this.edit(id, (x) => ({ ...x, rules: r && !blank(r) ? [...x.rules.slice(0, rules.length), r] : x.rules.slice(0, rules.length) })));
        more.before(at);
        at.querySelector('select')!.focus({ preventScroll: true });
        more.disabled = true;
      });
      const own = this.picked.filter((x) => !fileOf(x));
      const link = h('button', { type: 'button', class: 'mini' }, `모형에서 고른 ${fmtCount(own.length)}개 잇기`);
      link.addEventListener('click', () => void this.ways.guids(own).then((g) => (this.edit(id, (x) => ({ ...x, picks: [...new Set([...x.picks, ...g.filter(Boolean)])] })), draw())));
      const cut = h('button', { type: 'button', class: 'mini' }, `골라서 이은 ${fmtCount(t.picks.length)}개 풀기`);
      cut.addEventListener('click', () => (this.edit(id, (x) => ({ ...x, picks: [] })), draw()));
      box.replaceChildren(...rules.map((r, i) => this.rule(r, i, (next) => (put(i, next), next || draw()))), more, ...(own.length ? [link] : []), ...(t.picks.length ? [cut] : []), ...(t.items?.length ? [h('p', { class: 'hint' }, `파일에서 이 일에 이어진 요소 ${fmtCount(t.items.length)}개는 언제나 넣습니다.`)] : []));
    };
    draw();
    return box;
  }
  /** 규칙 하나의 칸들. put(null)이면 지운다 */
  private rule(was: Rule, i: number, put: (r: Rule | null) => void): HTMLElement {
    const now: Rule = { ...was };
    const names = [...new Set(this.site.floors.map((f) => f.name))];
    if (now.floor && !names.includes(now.floor)) names.push(now.floor);
    const change = <K extends keyof Rule>(k: K, v: string): void => {
      if (v.trim()) now[k] = v.trim() as NonNullable<Rule[K]>;
      else delete now[k];
      put({ ...now });
    };
    const floor = h('select', {}, h('option', { value: '' }, '모든 층'), ...names.map((s) => h('option', { value: s, translate: 'no' }, s)));
    floor.value = now.floor ?? '';
    const kind = h('select', {}, h('option', { value: '' }, '모든 갈래'), ...KINDS.map((k) => h('option', { value: k }, KIND_WORDS[k])));
    kind.value = now.kind ?? '';
    floor.addEventListener('change', () => change('floor', floor.value));
    kind.addEventListener('change', () => change('kind', kind.value));
    const field = (k: 'mark' | 'stuff' | 'prop' | 'value' | 'zone', label: string, hint: string): HTMLElement => {
      const el = h('input', { type: 'text', autocomplete: 'off', value: now[k] ?? '', placeholder: hint });
      el.addEventListener('change', () => change(k, el.value));
      // Enter는 창의 저장이 아니라 이 칸을 마치는 것이다
      el.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        el.dispatchEvent(new Event('change'));
      });
      return h('label', { class: 'field' }, h('span', {}, label), el);
    };
    const drop = h('button', { type: 'button', class: 'mini' }, '규칙 지우기');
    drop.addEventListener('click', () => put(null));
    return h('fieldset', { class: 'plan-rule' }, h('legend', {}, `규칙 ${fmtCount(i + 1)}`), h('label', { class: 'field' }, h('span', {}, '층'), floor), h('label', { class: 'field' }, h('span', {}, '부재의 갈래'), kind), field('mark', '부재 번호', 'C1, C2'), field('stuff', '재료', 'C24'), field('prop', '속성 이름', 'Pset_WallCommon.LoadBearing'), field('value', '속성 값', 'TRUE'), field('zone', '구역', 'Zone A'), drop);
  }
}

/** 창을 연다 */
export function savePlan(app: BoardApp): void {
  const unit = app.index.lengthUnit;
  boardDialog(app, {
    title: '공정표 저장',
    table: '공정표',
    which: 'plan',
    tail: 'schedule',
    hint: uiText('일마다 부재를 이어 날짜마다 무엇이 서는지 보고, 주마다의 콘크리트와 거푸집과 금액을 적습니다. 받치는 것보다 먼저 서는 부재와 차례가 뒤바뀐 일도 말합니다.'),
    early: '형상을 다 만든 뒤에 공정표를 저장할 수 있습니다.',
    busy: '부재와 물량을 모으고 무엇에 얹혔는지 재는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '공정표 CSV를 저장했습니다.', dxf: '공정표 DXF를 저장했습니다.', pdf: '공정표 PDF를 저장했습니다.' },
    find: async (host, stopped, counted) => {
      const site = await planSite(host, stopped, counted);
      if (!site) return { why: MUTE };
      if (!site.elements.length) return { why: EMPTY };
      const book = (counted.prices = readPrices());
      const guids = guidsIn(host);
      const { project, first } = await firstPlan(host, site);
      const known = { asked: new Map() as Asked, guids: new Map<string, ExpressId>() };
      counted.planning = first;
      const pours = await poursOn(counted, stopped);
      let made = planMade(await linked(host, { site, plan: first }, known), unit, host.over, book, pours);
      let turn = 0;
      return {
        ...made,
        panel: (redo, close) =>
          new PlanDesk(first, site, [...app.vis.selected], {
            solve: async (plan) => {
              const mine = ++turn;
              counted.planning = plan;
              const found = await linked(host, { site, plan }, known);
              if (mine !== turn || stopped()) return null;
              made = planMade(found, unit, host.over, book, pours);
              redo(made);
              return found;
            },
            keep: (plan) => keepPlan(project, plan),
            kept: () => ((kept) => (kept?.from === 'file' ? withKept(planOf(site.said), kept) : kept))(readPlan(project)),
            live: () => !stopped(),
            guids: (ids) => guids(Uint32Array.from(ids, ownId)).catch(() => []),
            board: () => made.board,
            ...(app.edit ? {
              write: async () => {
                const { found } = made.board;
                const d = new Date();
                const words = { name: found.plan.name ?? uiText('공정표'), rest: uiText('쉬는 날') };
                const { cmd, tasks, links, far } = tasksToWrite(found, dayOf(d.getFullYear(), d.getMonth() + 1, d.getDate())!, words, found.plan.from === 'file' ? await linked(host, { site, plan: planOf(site.said) }) : undefined);
                if (!tasks) return ['파일의 일에 더 이을 부재가 없습니다.'];
                await app.edit!(cmd);
                return [
                  `일 ${fmtCount(tasks)}개와 부재 ${fmtCount(links)}개의 이음을 파일의 일(IfcTask)로 적었습니다. IFC로 저장하면 파일에 들어가고, 「되돌리기」로 무를 수 있습니다.`,
                  ...(cmd.rest && host.index.schema === 'IFC2X3' ? ['IFC2X3에는 달력이 없어 쉬는 날은 적지 못했습니다.'] : []),
                  ...(far ? [`겹친 파일의 부재 ${fmtCount(far)}개는 이 파일에 없어 적지 못했습니다.`] : []),
                ];
              },
            } : {}),
            ...(app.show ? { show: (ids: readonly ExpressId[]) => (close(), app.show!(ids)) } : {}),
            ...(app.stage ? {
              film: () => void import('./planbar').then(({ planBar }) => {
                const { found } = made.board;
                if (!found.range || stopped()) return;
                close();
                planBar(found, app, app.stage!, app.alive);
              }),
            } : {}),
          }).el,
      };
    },
  });
}
