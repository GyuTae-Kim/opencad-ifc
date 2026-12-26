/**
 * 준공 인수인계 장부의 창에서 점검한 기록을 적고 지우고 주고받는 칸들(112차). 창은 assetdlg.ts, 기록과 셈은 assetlog.ts · assetjobs.ts.
 *
 * - 점검한 것은 형식이나 방으로 고르고, 그 가운데 한 층이나 하나만 고를 수 있다. 3D 보기나 트리에서 고른 것도 된다
 * - 파일에 적힌 일이 그 기기에 이어져 있으면 정기 점검인지 그 일인지 고른다
 * - 한 날은 오늘보다 뒤일 수 없다. 정말 점검했는지는 앱이 모른다
 */
import type { ExpressId } from '../contracts';
import type { Asset, AssetsFound } from './assetjobs';
import { type Base, BASES, erased, joinLogs, noted, packLog, unpackLog, type VisitLog } from './assetlog';
import type { AssetBook } from './assetbook';
import { BASE_WORDS, jobText, kindText, roomText } from './assetsheet';
import { exportName } from './csv';
import { data, h } from './dom';
import { fmtCount, readErrorText } from './format';
import { dayText, type Day } from './plandays';
import { dayIn } from './progpad';
import { saveBlob } from './save';
import { uiText } from './screen';

/** 창이 들고 있는 것 */
export interface PadHost {
  readonly project: string;
  readonly name: string;
  readonly today: Day;
  found(): AssetsFound;
  log(): VisitLog;
  book(): AssetBook;
  /** 바꾼 기록과 주기를 기억하고 다시 셈한다. 하지 못했으면 false */
  put(log: VisitLog, book?: AssetBook): boolean;
  picked(): readonly ExpressId[];
}
export class VisitPad {
  readonly el: HTMLElement;
  private readonly told = h('p', { class: 'note', role: 'status' });
  private readonly base = h('select', {}, ...BASES.map((b) => h('option', { value: b }, BASE_WORDS[b])));
  private readonly whom = h('select', {});
  private readonly among = h('select', {});
  private readonly work = h('select', {});
  private readonly workRow: HTMLElement;
  private readonly add = h('button', { type: 'button', class: 'mini' }, '점검 적기');
  private readonly list = h('div', { class: 'mold-list' });
  constructor(private readonly own: PadHost) {
    const row = (label: string, el: HTMLElement): HTMLElement => h('label', { class: 'field' }, h('span', {}, label), el);
    const day = h('input', { type: 'date', value: dayText(own.today), max: dayText(own.today) });
    const who = h('input', { type: 'text', autocomplete: 'off' });
    const memo = h('input', { type: 'text', autocomplete: 'off' });
    this.base.addEventListener('change', () => this.put({ ...own.log(), base: this.base.value as Base }, ''));
    this.whom.addEventListener('change', () => this.narrow());
    this.among.addEventListener('change', () => this.jobs());
    this.add.addEventListener('click', () => {
      const [d, list] = [dayIn(day), this.targets()];
      const bad = d === undefined ? '한 날을 넣어 주세요' : d > own.today ? '오늘보다 뒤의 날은 넣을 수 없습니다' : '';
      bad ? day.setAttribute('aria-invalid', 'true') : day.removeAttribute('aria-invalid');
      if (bad || !list.length) return void (this.told.textContent = bad);
      const { site } = own.found();
      const at = new Map(site.things.map((t, i) => [t, i]));
      const marks = list.map((a) => site.marks[at.get(a.thing)!]!);
      this.put(noted(own.log(), { day: d!, work: this.work.value, who: who.value.trim(), memo: memo.value.trim(), keys: marks.map((m) => m.key) }, Object.fromEntries(marks.map((m) => [m.key, m.look]))), `기기 ${fmtCount(list.length)}개에 점검한 날을 적었습니다.`);
      memo.value = '';
    });
    for (const el of [who, memo])
      el.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        this.add.click();
      });
    const open = h('input', { type: 'file', accept: '.json', hidden: true, 'aria-hidden': 'true', tabindex: -1 });
    open.addEventListener('change', () => {
      const f = open.files?.[0];
      open.value = '';
      if (f) void this.take(f);
    });
    const button = (label: string, run: () => void): HTMLButtonElement => {
      const b = h('button', { type: 'button', class: 'mini' }, label);
      b.addEventListener('click', run);
      return b;
    };
    this.el = h('details', { class: 'groups' }, h('summary', {}, '점검한 기록'),
      h('p', { class: 'hint' }, '점검한 날을 적으면 다음 점검 날을 거기서부터 다시 셉니다. 기록은 이 브라우저에만 저장합니다. 파일로 저장해 다른 기기에서 열면 합칩니다.'),
      row('다음 점검을 세는 법', this.base), row('점검한 기기', this.whom), row('그 가운데', this.among), (this.workRow = row('한 일', this.work)), row('한 날', day), row('한 사람', who), row('메모', memo),
      h('div', { class: 'acts' }, this.add, button('기록을 파일로 저장', () => void this.save()), button('기록 파일 열기', () => open.click()), open), this.told, this.list);
    this.fresh();
  }
  private put(log: VisitLog, said: string, book?: AssetBook): void {
    const kept = this.own.put(log, book);
    this.told.textContent = [...(said ? [uiText(said)] : []), ...(kept ? [] : [uiText(this.own.project ? '기록을 이 브라우저에 저장하지 못했습니다. 닫기 전에 기록을 파일로 저장하세요.' : '이 파일은 프로젝트의 GlobalId가 없어 기록을 이 브라우저에 저장하지 못합니다. 기록을 파일로 저장하세요.')])].join(' ');
  }
  /** 형식(k)이나 방(r)이나 고른 것(p)의 기기들 */
  private group(): Asset[] {
    const { assets, kinds } = this.own.found();
    const v = this.whom.value;
    if (v === 'p') return ((ids) => assets.filter((a) => ids.has(a.thing.id)))(new Set(this.own.picked()));
    return v[0] === 'r' ? assets.filter((a) => a.thing.rooms.includes(Number(v.slice(1)))) : (kinds[Number(v.slice(1))]?.items ?? []);
  }
  private targets(): Asset[] {
    const [list, v] = [this.group(), this.among.value];
    return !v ? list : v[0] === 'f' ? list.filter((a) => (a.thing.floor?.key ?? '') === v.slice(1)) : list.filter((a) => String(a.thing.id) === v.slice(1));
  }
  private narrow(): void {
    const { site } = this.own.found();
    const list = this.group();
    const was = this.among.value;
    const floors = new Map(list.map((a) => [a.thing.floor?.key ?? '', a.thing.floor?.name ?? uiText('층 없음')]));
    const label = (a: Asset): string => [a.thing.fact.tag || a.thing.fact.name || `#${a.thing.fact.id}`, ...(this.whom.value[0] === 'r' ? [kindText(a.thing.kind)] : [a.thing.rooms.map((r) => roomText(site.rooms[r]!)).join(' / ')])].filter(Boolean).join(' · ');
    const options = [h('option', { value: '' }, `${uiText('모두')} (${fmtCount(list.length)})`), ...(floors.size > 1 ? [...floors].map(([k, name]) => h('option', { value: `f${k}`, translate: 'no' }, `${name} (${fmtCount(list.filter((a) => (a.thing.floor?.key ?? '') === k).length)})`)) : []), ...(list.length > 1 ? list.map((a) => h('option', { value: `i${a.thing.id}`, translate: 'no' }, label(a))) : [])];
    this.among.replaceChildren(...options);
    this.among.value = options.some((o) => o.value === was) ? was : '';
    this.jobs();
  }
  private jobs(): void {
    const { site } = this.own.found();
    const own = new Set(this.targets().map((a) => a.thing));
    const was = this.work.value;
    const list = site.jobs.filter((j) => j.of.some((i) => own.has(site.things[i]!)));
    this.work.replaceChildren(h('option', { value: '' }, '정기 점검'), ...list.map((j) => h('option', { value: j.guid, translate: 'no' }, jobText(j))));
    this.work.value = list.some((j) => j.guid === was) ? was : '';
    this.workRow.hidden = !list.length;
    this.add.disabled = !own.size;
  }
  /** 고를 것들과 적은 것들을 다시 */
  fresh(): void {
    const { kinds, assets, site, log } = this.own.found();
    const was = this.whom.value;
    const mine = new Set(this.own.picked());
    const picked = assets.filter((a) => mine.has(a.thing.id)).length;
    const rooms = [...new Set(assets.flatMap((a) => a.thing.rooms))].sort((a, b) => a - b);
    const options = [...(picked ? [h('option', { value: 'p' }, `고른 기기 ${fmtCount(picked)}개`)] : []), ...kinds.map(({ kind, items }, i) => h('option', { value: `k${i}`, translate: 'no' }, `${kindText(kind)} ×${fmtCount(items.length)}`)), ...rooms.map((r) => h('option', { value: `r${r}`, translate: 'no' }, [roomText(site.rooms[r]!), site.rooms[r]!.floor?.name].filter(Boolean).join(' · ')))];
    this.whom.replaceChildren(...options);
    if (options.some((o) => o.value === was)) this.whom.value = was;
    this.base.value = this.own.log().base;
    this.narrow();
    this.list.replaceChildren(...log.visits.map(({ visit, items, job }) => {
      const what = [...new Set(items.map((a) => kindText(a.thing.kind)))];
      const line = [dayText(visit.day), visit.who, ...(job ? [jobText(job)] : []), `${what.slice(0, 2).join(', ')}${what.length > 2 ? ' …' : ''} ×${fmtCount(items.length)}`, visit.memo].filter(Boolean).join(' · ');
      const off = h('button', { type: 'button', class: 'mini' }, '기록 지우기');
      off.setAttribute('aria-label', `${line} ${uiText('기록 지우기')}`);
      off.addEventListener('click', () => this.put(erased(this.own.log(), visit.id), '기록을 지웠습니다.'));
      return h('div', { class: 'acts' }, data(line), off);
    }));
  }
  private async save(): Promise<void> {
    const blob = new Blob([packLog(this.own.project, this.own.log(), this.own.book().cycles)], { type: 'application/json' });
    if ((await saveBlob(blob, exportName(this.own.name, 'inspections', 'json'))).via !== 'cancelled') this.told.textContent = uiText('기록을 파일로 저장했습니다.');
  }
  private async take(f: File): Promise<void> {
    try {
      const got = unpackLog(await f.text(), this.own.today);
      if (!got) return void (this.told.textContent = uiText('이 앱이 저장한 점검 기록 파일이 아닙니다.'));
      if (got.project !== this.own.project) return void (this.told.textContent = uiText('다른 프로젝트의 기록이라 합치지 않았습니다.'));
      const book = this.own.book();
      const cycles = [...got.cycles].filter(([k]) => !book.cycles.has(k));
      const { log, more, less } = joinLogs(this.own.log(), got.log);
      const said = [more || less || cycles.length ? `기록 ${fmtCount(more)}개를 더하고 ${fmtCount(less)}개를 지우고 주기 ${fmtCount(cycles.length)}가지를 더했습니다.` : '새로 합칠 기록이 없습니다.', ...(got.bad ? [`읽지 못한 것 ${fmtCount(got.bad)}개는 뺐습니다.`] : [])].map((t) => uiText(t)).join(' ');
      this.put(log, '', cycles.length ? { ...book, cycles: new Map([...book.cycles, ...cycles]) } : undefined);
      this.told.textContent = [said, this.told.textContent].filter(Boolean).join(' ');
    } catch (e) {
      this.told.textContent = uiText(readErrorText(e, false));
    }
  }
}
