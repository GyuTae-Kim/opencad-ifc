/**
 * 「진도와 기성(PDF·DXF·CSV·XLSX)」의 창(110차). 누를 때 나눠 받는다. 표의 창은 boarddlg.ts, 셈은 progjobs.ts, 들고 적는 것은 progwork.ts, 표는 progsheet.ts, 적는 칸은 progpad.ts, 모형에서 적는 막대는 progbar.ts.
 *
 * - 표시와 마감은 이 기기에만 있다. 다른 사람과 합치는 길은 사용자가 저장하고 여는 파일뿐이다. 다른 프로젝트의 파일이면 받지 않고 그렇다고 말한다
 * - 마감한 회차를 고르면 그때의 표를 그대로 다시 뽑는다(111차). 적거나 때를 바꾸면 지금의 기성으로 돌아온다
 * - 파일에 적는 것은 파일에 든 일(IfcTask)뿐이다: 일의 부재에 적은 표시로 실제로 시작한 날과 마친 날과 마친 몫을 적는다. 표시가 하나도 없는 일은 건드리지 않는다
 */
import type { ExpressId, ModelIndexData, TaskPlan } from '../contracts';
import type { TaskWrite } from '../contracts/edit';
import { readPrices, type PriceBook } from './billprices';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import { exportName } from './csv';
import type { Counted, CutHost } from './cutjobs';
import { data, h } from './dom';
import { fmtCount, readErrorText } from './format';
import { money } from './money';
import { KIND_WORDS, KINDS, readPlan } from './planbook';
import { planNow } from './plandlg';
import { dayOf, dayText, type Day } from './plandays';
import { type Closing, packProgress, Records, unpackProgress } from './progbook';
import { doneOn, minus, overall, type ProgElement, type ProgKind, progressSite, type ProgSite } from './progjobs';
import { dayIn, MarkPad } from './progpad';
import { ProgBoard } from './progsheet';
import { ProgWork, type When } from './progwork';
import { placeRooms } from './roomdlg';
import { saveBlob } from './save';
import { uiText } from './screen';
import { projectOf } from './seats';
import { SERVICE_WORDS } from './servicesheet';

const EMPTY = '양을 잴 수 있는 벽, 바닥, 기둥, 보 같은 부재도 배관, 덕트 같은 설비도 없어 기성을 셈할 수 없습니다.';
const MUTE = '해석 기능이 멈춰 부재를 묻지 못했습니다. 기성을 셈할 수 없습니다.';
const today = (): Day => ((d) => dayOf(d.getFullYear(), d.getMonth() + 1, d.getDate())!)(new Date());

type Made = BoardMade & { board: ProgBoard };
/** 부재의 갈래의 이름과 차례 */
const WORDS: Readonly<Record<ProgKind, string>> = { ...KIND_WORDS, ...SERVICE_WORDS };
const ORDER = [...KINDS, ...Object.keys(SERVICE_WORDS)] as readonly ProgKind[];
/** 마감한 회차의 표를 그때의 값 그대로 */
function pastMade(own: ProgWork, closing: Closing, unit: ModelIndexData['lengthUnit']): Made {
  const board = new ProgBoard({ closing, site: own.site }, unit);
  const { sums, sheet: { past, priced, cash } } = board;
  return {
    board, fixed: true, tail: `progress-${dayText(closing.day)}`,
    count: `${closing.name}(${dayText(closing.day)}까지)의 기성 내역서를 마감할 때의 값 그대로 적습니다.`,
    notes: [
      ...(!priced ? [] : past?.bare ? [`${uiText('누계 금액:')} ${sums.least.cum ? '≥ ' : ''}${money(sums.cum, cash)}`] : [`${uiText('이번 금액:')} ${sums.least.now ? '≥ ' : ''}${money(minus(sums.cum, sums.prev), cash)}`]),
      past?.bare ? '이 회차는 마감할 때 누계만 떠 두어 전체와 지난번까지의 양은 적지 못합니다.' : '층의 평면과 부재마다의 목록은 떠 두지 않아 들지 않습니다.',
    ],
    place: (type, to) => placeRooms(board, type, to),
  };
}
/** 표와, 창에 적을 말 */
export function progressMade(own: ProgWork, unit: ModelIndexData['lengthUnit']): Made {
  const { found, site, past } = own;
  if (past) return pastMade(own, past, unit);
  const board = new ProgBoard(found, unit);
  const n = fmtCount;
  const { counts: c, sums } = board;
  const { from, day } = found.period;
  const late = (found.tasks ?? []).filter((t) => t.pace === 'late');
  const back = typeof from === 'number' ? from : from?.day;
  return {
    board,
    count: `부재 ${n(site.elements.length)}개 가운데 ${n(c.done + c.now)}개를 마쳤고 ${n(c.part)}개는 일부만 했습니다.`,
    notes: [
      ...(found.priced ? [`${uiText('이번 금액:')} ${sums.least.now ? '≥ ' : ''}${money(sums.cum - sums.prev, site.book.cash)}`] : ['단가를 넣지 않아 금액이 없습니다. 단가는 「물량 내역서 저장」과 「설비 물량표 저장」에서 넣습니다.']),
      ...(back !== undefined && back > day ? ['이번까지의 날이 지난번보다 앞섭니다.'] : []),
      ...(late.length ? [`끝나는 날이 지났는데 다 하지 않은 일이 ${n(late.length)}개 있습니다. 그 가운데 표시가 하나도 없는 부재는 ${n(late.reduce((s, t) => s + t.none.length, 0))}개입니다.`] : []),
      ...(found.changed.length ? [`적은 뒤에 양이 바뀐 부재가 ${n(found.changed.length)}개 있습니다. 표에 적었습니다.`] : []),
      ...(found.missing.length ? [`이 모형에 없는 부재의 표시가 ${n(found.missing.length)}개 있습니다. 그 부재는 셈에서 빠졌습니다.`] : []),
      ...(own.unsaved ? ['표시를 이 브라우저에 저장하지 못했습니다. 닫기 전에 표시를 파일로 저장하세요.'] : []),
      ...(own.project ? [] : ['이 파일은 프로젝트의 GlobalId가 없어 표시를 이 브라우저에 저장하지 못합니다. 표시를 파일로 저장하세요.']),
    ],
    place: (type, to) => placeRooms(board, type, to),
  };
}
/** 재료의 이름: 물량 내역서의 줄의 이름 */
export const namesOf = (board: ProgBoard, site: ProgSite): Map<string, string> => new Map(site.rows.map((row) => [row.key, board.nameOf({ row })]));

async function workIn(host: CutHost, counted: Counted, stopped: () => boolean, when: When, book: PriceBook): Promise<ProgWork | { why: string }> {
  const site = await progressSite(host, stopped, counted, book);
  if (!site) return { why: MUTE };
  if (!site.elements.length) return { why: EMPTY };
  const project = await projectOf(host.index, (ids) => host.client.query<string[]>({ q: 'guids', ids }));
  // 일정이 없으면 공정표의 셈(무엇에 얹혔는지까지 잰다)을 하지 않는다
  const dated = !!readPlan(project)?.tasks.length || !!(await host.client.query<TaskPlan>({ q: 'tasks' }).catch(() => null))?.tasks.length;
  const plan = dated && !stopped() ? await planNow(host, counted, stopped).catch((e: unknown) => (stopped() ? null : Promise.reject(e))) : null;
  if (stopped()) return { why: MUTE };
  let names: Map<string, string> | undefined;
  const own: ProgWork = new ProgWork(site, plan, project, when, today(), (l) => (l.row ? ((names ??= namesOf(new ProgBoard(own.found, host.index.lengthUnit), site)).get(l.key) ?? '') : (l.name ?? '')));
  return own;
}
/** 도면 묶음에 넣을 기성 내역서: 오늘까지이고 지난번은 마지막에 마감한 회차다. 표시는 프로젝트의 것이라 틀에는 담지 않는다 */
export async function progressBound(host: CutHost, counted: Counted, stopped: () => boolean, book?: PriceBook): Promise<Made | { why: string }> {
  const own = await workIn(host, counted, stopped, {}, book ?? readPrices());
  if ('why' in own) return own;
  return own.book.acts.length || own.book.closings.length ? progressMade(own, host.index.lengthUnit) : { why: '적은 진도가 없어 기성 내역서를 넣지 못했습니다. 「진도와 기성」에서 먼저 적으세요.' };
}

/** 파일의 일마다 실제로 한 날과 몫. 표시가 없는 일은 없다 */
export function actualsOf({ site, plan, book, period }: Pick<ProgWork, 'site' | 'plan' | 'book' | 'period'>): TaskWrite[] {
  if (plan?.plan.from !== 'file') return [];
  const records = new Records(book.acts);
  const ids = new Map(plan.site.said.tasks.map((t) => [t.guid || `#${t.id}`, t.id]));
  const { day } = period;
  return plan.plan.tasks.flatMap((t): TaskWrite[] => {
    const at = ids.get(t.id);
    const list = [...new Set((plan.of.get(t.id) ?? []).flatMap((id) => site.of(id) ?? []))];
    if (at === undefined || !list.length || t.job !== 'build') return [];
    const all = list.map((e) => overall(e, records, day));
    if (!all.some((x) => x.most > 0)) return [];
    const starts = list.flatMap((e) => [...e.works.keys()].flatMap((w) => records.steps(e.key, w)[0]?.day ?? [])).filter((d) => d <= day);
    const whole = all.every((x) => x.least >= 100);
    return [{ key: t.id, at, name: t.name, job: t.job, before: [], items: [], real: { from: starts.reduce((m, d) => Math.min(m, d), Infinity), ...(whole ? { to: list.reduce((m, e) => Math.max(m, doneOn(e, records)!), -Infinity) } : {}), share: all.reduce((s, x) => s + x.mean, 0) / list.length / 100, seen: day } }];
  });
}

type From = 'picked' | 'found' | 'by';
class ProgDesk {
  readonly el = h('div', {});
  private readonly told = h('p', { class: 'note', role: 'status' });
  private readonly list = h('div', {});
  private readonly since = h('select', {});
  private readonly sinceDay = h('input', { type: 'date', 'aria-label': '지난번의 날' });
  /** 다시 뽑을 회차 */
  private readonly view = h('select', {});
  private readonly viewRow: HTMLElement;
  private readonly now = h('div', {});
  private readonly pad: MarkPad;
  private readonly close = h('button', { type: 'button', class: 'mini' }, '이번 기성 마감');
  constructor(private readonly own: ProgWork, names: ReadonlyMap<string, string>, private readonly redo: () => void, app: Pick<BoardApp, 'chosen' | 'edit' | 'name'>, film?: () => void) {
    const { site } = own;
    const until = h('input', { type: 'date', value: dayText(own.period.day) });
    until.addEventListener('change', () => {
      const day = dayIn(until);
      day === undefined ? until.setAttribute('aria-invalid', 'true') : until.removeAttribute('aria-invalid');
      if (day === undefined) return;
      own.when.day = day;
      this.fresh();
    });
    this.since.addEventListener('change', () => {
      const v = this.since.value;
      this.sinceDay.hidden = v !== 'day';
      if (v === 'day') own.when.from = dayIn(this.sinceDay) ?? own.period.day - 30;
      else if (v) own.when.from = v;
      else own.when.from = undefined as never;
      this.fresh();
    });
    this.sinceDay.addEventListener('change', () => {
      const day = dayIn(this.sinceDay);
      if (day === undefined) return;
      own.when.from = day;
      this.fresh();
    });
    this.view.addEventListener('change', () => {
      if (this.view.value) own.when.view = this.view.value;
      else delete own.when.view;
      this.told.textContent = '';
      this.closings();
      this.redo();
    });
    this.close.addEventListener('click', () => {
      const name = uiText(`${fmtCount(own.book.closings.length + 1)}회`);
      own.close(name);
      this.told.textContent = uiText(`${name}를 ${dayText(own.last!.day)}까지로 마감했습니다. 다음 기성의 「지난번까지」는 이 양과 금액입니다.`);
      this.fresh();
    });

    const wholes = (ids: ArrayLike<ExpressId>): ProgElement[] => [...new Set(Array.from(ids).flatMap((id) => site.of(id) ?? []))];
    const { picked = [], found = [] } = app.chosen?.() ?? {};
    const [mine, seen] = [wholes(picked), wholes(found)];
    const pick = (options: readonly (readonly [string, string, boolean?])[], value = ''): HTMLSelectElement => {
      const el = h('select', {}, ...options.map(([v, text, file]) => h('option', { value: v, ...(file ? { translate: 'no' } : {}) }, text)));
      el.value = value;
      return el;
    };
    const n = fmtCount;
    const what = pick([...(mine.length ? [['picked', `고른 부재 ${n(mine.length)}개`] as const] : []), ...(seen.length ? [['found', `검색에서 찾은 부재 ${n(seen.length)}개`] as const] : []), ['by', '층과 갈래로 고르기']], mine.length ? 'picked' : 'by');
    const floor = pick([['', '모든 층'], ...site.floors.filter((f) => site.elements.some((e) => e.floor?.key === f.key)).map((f) => [f.key, f.name, true] as const)]);
    const kind = pick([['', '모든 갈래'], ...ORDER.filter((k) => site.elements.some((e) => e.kind === k)).map((k) => [k, WORDS[k]] as const)]);
    const row = (label: string, el: HTMLElement): HTMLElement => h('label', { class: 'field' }, h('span', {}, label), el);
    /** 설비의 계통(111차): 계통마다 끝내는 일이 많다 */
    const lines = [...new Set(site.elements.flatMap((e) => e.systems ?? []))].filter(Boolean).sort(new Intl.Collator('en', { numeric: true }).compare);
    const system = pick([['', '모든 계통'], ...lines.map((x) => [x, x, true] as const)]);
    const by = h('div', {}, row('층', floor), row('부재의 갈래', kind), ...(lines.length ? [row('설비의 계통', system)] : []));
    const targets = (): readonly ProgElement[] => ({ picked: mine, found: seen, by: site.elements.filter((e) => (!floor.value || e.floor?.key === floor.value) && (!kind.value || e.kind === kind.value) && (!system.value || !!e.systems?.includes(system.value))) })[what.value as From];
    this.pad = new MarkPad(own, targets, names, () => this.fresh());
    const choose = (): void => {
      by.hidden = what.value !== 'by';
      this.pad.show();
    };
    for (const el of [what, floor, kind, system]) el.addEventListener('change', choose);
    by.hidden = what.value !== 'by';

    const button = (label: string, run: () => void | Promise<void>, cls = 'mini'): HTMLButtonElement => {
      const b = h('button', { type: 'button', class: cls }, label);
      b.addEventListener('click', () => void run());
      return b;
    };
    const open = h('input', { type: 'file', accept: '.json', hidden: true, 'aria-hidden': 'true', tabindex: -1 });
    open.addEventListener('change', () => {
      const f = open.files?.[0];
      open.value = '';
      if (f) void this.take(f);
    });
    this.el.append(
      h('details', { class: 'groups', open: '' }, h('summary', {}, '이번 기성'), h('p', { class: 'hint' }, '이번은 누계에서 지난번까지를 뺀 것입니다. 기성을 내면 마감하세요. 마감한 뒤에 지난 날짜로 적거나 지운 것도 다음 기성에 한 번만 셉니다.'),
        this.viewRow = row('뽑을 회차', this.view), this.now, this.list, this.told),
      h('details', { class: 'groups', open: '' }, h('summary', {}, '한 것 표시하기'), h('p', { class: 'hint' }, '부재마다 그날까지 모두 해서 몇 %인지 적습니다. 재료를 고르면 그것만 적습니다. 정말 했는지는 앱이 모릅니다. 표시는 이 브라우저에만 저장합니다.'),
        ...(film ? [h('div', { class: 'acts' }, button('모형에서 표시하기', film))] : []), row('무엇을', what), by, this.pad.el),
      h('details', { class: 'groups' }, h('summary', {}, '표시를 주고받기'), h('p', { class: 'hint' }, '표시와 마감을 파일로 저장해 다른 기기에서 열면 합칩니다. 같은 부재를 둘이 적어도 한 번만 셉니다.'),
        h('div', { class: 'acts' }, button('표시를 파일로 저장', async () => {
          const blob = new Blob([packProgress(own.project, own.book)], { type: 'application/json' });
          if ((await saveBlob(blob, exportName(app.name, 'progress', 'json'))).via !== 'cancelled') this.told.textContent = uiText('표시를 파일로 저장했습니다.');
        }), button('표시 파일 열기', () => open.click()), open,
        ...(app.edit && own.plan?.plan.from === 'file' ? [button('파일의 일에 실제로 한 날 적기', async () => {
          const tasks = actualsOf(own);
          if (tasks.length) await app.edit!({ c: 'schedule', targets: [], name: '', made: today(), tasks });
          this.told.textContent = uiText(tasks.length ? `일(IfcTask) ${n(tasks.length)}개에 실제로 시작한 날과 마친 날과 마친 몫을 적었습니다. IFC로 저장하면 파일에 들어가고, 「되돌리기」로 무를 수 있습니다.` : '표시한 부재가 있는 일이 없어 적지 않았습니다.');
        })] : []))),
    );
    this.now.append(row('이번까지', until), row('지난번까지', this.since), this.sinceDay, h('div', { class: 'acts' }, this.close));
    this.closings();
  }
  private fresh(): void {
    // 적거나 때를 바꾸면 지금의 기성을 본다
    delete this.own.when.view;
    this.closings();
    this.redo();
  }
  /** 지난번으로 고를 수 있는 것들과 마감한 회차들 */
  private closings(): void {
    const { own } = this;
    const { from } = own.when;
    const list = [...own.book.closings].sort((a, b) => (a.at < b.at ? -1 : 1));
    this.since.replaceChildren(h('option', { value: '' }, '없음(처음부터)'), ...list.map((c) => h('option', { value: c.id, translate: 'no' }, `${c.name} (${dayText(c.day)})`)), h('option', { value: 'day' }, '날짜로 고르기'));
    this.view.replaceChildren(h('option', { value: '' }, '지금의 기성'), ...list.map((c) => h('option', { value: c.id, translate: 'no' }, `${c.name} (${dayText(c.day)})`)));
    this.view.value = own.past?.id ?? '';
    this.viewRow.hidden = !list.length;
    this.now.hidden = !!own.past;
    this.since.value = typeof from === 'number' ? 'day' : (from ?? '');
    this.sinceDay.hidden = typeof from !== 'number';
    if (typeof from === 'number') this.sinceDay.value = dayText(from);
    this.close.disabled = !own.book.acts.length;
    this.list.replaceChildren(...list.map((c) => {
      const off = h('button', { type: 'button', class: 'mini' }, '마감 지우기');
      off.setAttribute('aria-label', `${c.name} ${uiText('마감 지우기')}`);
      off.addEventListener('click', () => {
        own.reopen(c.id);
        this.told.textContent = '';
        this.fresh();
      });
      const costs = c.lines.flatMap((l) => (l.main && l.amount !== null ? [l.amount] : []));
      // 그때 금액을 넣지 못한 것이 있었으면 그 합은 적어도 그만큼이다
      const least = c.lines.some((l) => l.main && l.amount === null && l.value > 0) ? '≥ ' : '';
      return h('div', { class: 'acts' }, data(`${c.name} · ${dayText(c.day)}${costs.length ? ` · ${least}${money(costs.reduce((s, v) => s + v, 0), own.site.book.cash)}` : ''}`), off);
    }));
    this.pad.show();
  }
  private async take(f: File): Promise<void> {
    try {
      const got = unpackProgress(await f.text());
      if (!got) return void (this.told.textContent = uiText('이 앱이 저장한 진도의 표시 파일이 아닙니다.'));
      if (got.project !== this.own.project) return void (this.told.textContent = uiText('다른 프로젝트의 표시라 합치지 않았습니다.'));
      const { acts, closings } = this.own.join(got.book);
      this.told.textContent = uiText(acts || closings ? `표시 ${fmtCount(acts)}번과 마감 ${fmtCount(closings)}번을 합쳤습니다.` : '새로 합칠 표시가 없습니다.') + (got.bad ? ` ${uiText(`읽지 못한 것 ${fmtCount(got.bad)}개는 뺐습니다.`)}` : '');
      this.fresh();
    } catch (e) {
      this.told.textContent = uiText(readErrorText(e, false));
    }
  }
}

/** 창을 연다 */
export function saveProgress(app: BoardApp): void {
  const unit = app.index.lengthUnit;
  boardDialog(app, {
    title: '진도와 기성',
    table: '기성 내역서',
    which: 'progress',
    tail: 'progress',
    hint: '한 부재를 표시하면 층과 재료마다 지난번까지와 이번과 누계의 양과 금액을 적습니다. 양과 단가는 물량 내역서의 것이고, 숨기거나 격리한 것과 상관없습니다. 어느 규격의 기성 서식도 아닙니다.',
    early: '형상을 다 만든 뒤에 진도와 기성을 셈할 수 있습니다.',
    busy: '부재와 물량을 모으는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '기성 내역서 CSV를 저장했습니다.', dxf: '기성 내역서 DXF를 저장했습니다.', pdf: '기성 내역서 PDF를 저장했습니다.' },
    find: async (host, stopped, counted) => {
      const memo = app.memo as { when?: When };
      // 다시 열면 지금의 기성부터다
      delete (memo.when ??= {}).view;
      const own = await workIn(host, counted, stopped, memo.when, readPrices());
      if ('why' in own) return own;
      const made = progressMade(own, unit);
      const names = namesOf(made.board, own.site);
      return {
        ...made,
        panel: (redo, close) => new ProgDesk(own, names, () => redo(progressMade(own, unit)), app, app.stage && (() => void import('./progbar').then(({ progBar }) => {
          if (stopped()) return;
          close();
          progBar(own, app, app.stage!, names);
        }))).el,
      };
    },
  });
}
