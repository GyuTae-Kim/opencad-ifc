/**
 * 「준공 인수인계 장부(PDF·DXF·CSV·XLSX)」의 창(111차). 누를 때 나눠 받는다. 표의 창은 boarddlg.ts, 모으고 셈하는 것은 assetjobs.ts, 날과 넣은 것은 assetbook.ts, 표는 assetsheet.ts, 빈 칸을 채우는 것은 속성 표(celldlg.ts).
 *
 * - 창을 열면 한 번 모으고, 갈래나 주기를 바꾸면 다시 셈하기만 한다
 * - 점검한 기록(112차)을 적는 칸은 assetpad.ts다. 기록도 이 브라우저에 두고 파일로 주고받는다
 * - 넣은 주기는 이 브라우저에만 있다. 파일에 담으려면 속성 표로 넣는다고 말한다
 */
import type { AssetGroup, ExpressId, ModelIndexData } from '../contracts';
import { type AssetBook, type Cycle, GROUP_WORDS, GROUPS, keepAssets, NEED_PROPS, NEED_WORDS, NEEDS, propsFor, readAssets, UNIT_WORDS, UNITS, type Unit } from './assetbook';
import { type Asset, assetSite, assetsOf, type AssetsFound, type AssetSite, type Kind } from './assetjobs';
import { keepLog, readLog, type VisitLog } from './assetlog';
import { VisitPad } from './assetpad';
import { AssetBoard, kindText, roomText, spanText, type View } from './assetsheet';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import type { Counted, CutHost } from './cutjobs';
import { data, h } from './dom';
import { fmtCount, readNumber } from './format';
import { dayOf, dayText, type Day } from './plandays';
import { fileOf } from './plancut';
import { dayIn } from './progpad';
import { placeRooms } from './roomdlg';
import { uiText } from './screen';
import { projectOf } from './seats';

const EMPTY = '문, 창, 위생기구, 기계, 전기, 소방처럼 관리할 것이 없어 장부를 만들 수 없습니다.';
const NONE = '고른 갈래에 드는 것이 없습니다. 「관리할 것」에서 갈래를 고르세요.';
const MUTE = '해석 기능이 멈춰 기기를 묻지 못했습니다. 장부를 만들 수 없습니다.';
const today = (): Day => ((d) => dayOf(d.getFullYear(), d.getMonth() + 1, d.getDate())!)(new Date());
/** 이달의 첫날 */
const thisMonth = (): Day => ((d) => dayOf(d.getFullYear(), d.getMonth() + 1, 1)!)(new Date());

type Made = BoardMade & { board: AssetBoard };
function assetsMade(found: AssetsFound, unit: ModelIndexData['lengthUnit'], view: View): Made {
  const board = new AssetBoard(found, unit, view);
  const n = fmtCount;
  const { assets, dues, ended, adrift, site, late, log } = found;
  const missing = assets.reduce((s, a) => s + a.missing.length, 0);
  const lacking = assets.filter((a) => a.missing.length).length;
  const checks = dues.reduce((s, d) => s + (d.what === 'check' ? d.days.length * d.items.length : 0), 0);
  const count = (of: (a: Asset) => unknown): number => assets.filter(of).length;
  const room = view.what === 'room' ? view.room : -1;
  const [apart, none] = [count((a) => a.thing.apart), count((a) => a.thing.by === 'none')];
  return {
    board,
    ...(assets.length ? (view.what === 'calendar' && !dues.length && !late.length ? { empty: '열두 달 안에 점검하거나 보증이 끝나는 것이 없습니다. 「점검 주기」에서 주기와 시작한 날을 넣으세요.' } : {}) : { empty: NONE }),
    ...(view.what === 'all' ? {} : view.what === 'calendar' ? { tail: 'maintenance-calendar', table: uiText('점검 달력') } : { tail: 'room-sheet', table: roomText(site.rooms[room]!) }),
    count: room >= 0 ? `이 방에 드는 기기와 문과 창 ${n(count((a) => a.thing.rooms.includes(room)))}개를 적습니다.` : `관리할 것 ${n(assets.length)}개, 형식 ${n(found.kinds.length)}가지입니다.`,
    notes: [
      ...(missing ? [`빠진 칸이 ${n(missing)}개 있습니다(${n(lacking)}개의 기기). 「빈 칸 채우기」에서 표로 채워 넣을 수 있습니다.`] : []),
      `${dayText(found.day)}부터 열두 달에 점검이 ${n(checks)}번, 보증이 끝나는 것이 ${n(dues.reduce((s, d) => s + (d.what === 'warranty' ? d.items.length : 0), 0))}개입니다.`,
      ...(late.length ? [`밀린 점검이 기기 ${n(new Set(late.flatMap((d) => d.items)).size)}개에 있습니다.`] : []),
      ...(site.jobs.length ? [`파일에 적힌 유지 보수의 일 ${n(site.jobs.length)}개를 함께 셌습니다.`] : []),
      ...(log.lost ? [`이 모형에서 기기를 찾지 못한 기록이 ${n(log.lost)}개 있습니다.`] : []),
      ...(ended ? [`보증이 이미 끝난 것이 ${n(ended)}개 있습니다.`] : []),
      ...(adrift ? [`주기는 있지만 시작한 날을 몰라 달력에 넣지 못한 것이 ${n(adrift)}개 있습니다.`] : []),
      ...(none ? [`방을 찾지 못한 것이 ${n(none)}개 있습니다. 「방 없음」에 층마다 셌습니다.`] : []),
      ...(apart ? [`파일에 적힌 방과 놓인 자리의 방이 다른 것이 ${n(apart)}개 있습니다. 파일을 따랐고 비고에 적었습니다.`] : []),
      ...(site.twins ? [`다른 것과 같은 자리에 두 번 적힌 요소 ${n(site.twins)}개는 한 번만 셌습니다.`] : []),
    ],
    place: (type, to) => placeRooms(board, type, to),
  };
}
async function siteIn(host: CutHost, counted: Counted, stopped: () => boolean): Promise<{ site: AssetSite; project: string } | { why: string }> {
  const site = await assetSite(host, stopped, counted);
  if (!site) return { why: MUTE };
  if (!site.things.length) return { why: EMPTY };
  return { site, project: await projectOf(host.index, (ids) => host.client.query<string[]>({ q: 'guids', ids })) };
}
/** 도면 묶음에 넣을 장부: 기억해 둔 갈래와 주기로, 이달부터 */
export async function assetsBound(host: CutHost, counted: Counted, stopped: () => boolean): Promise<Made | { why: string }> {
  const own = await siteIn(host, counted, stopped);
  return 'why' in own ? own : assetsMade(assetsOf(own.site, readAssets(own.project), thisMonth(), readLog(own.project, today())), host.index.lengthUnit, { what: 'all' });
}

/** 창에서 고른 것(닫아도 앱이 들고 있는다) */
interface Memo {
  day?: Day;
}
class AssetDesk {
  readonly el = h('div', {});
  private book: AssetBook;
  private log: VisitLog;
  private readonly pad: VisitPad;
  found: AssetsFound;
  view: View = { what: 'all' };
  private readonly told = h('p', { class: 'note', role: 'status' });
  private readonly list = h('div', {});
  private readonly whom = h('select', {});
  private readonly room = h('select', {});
  private readonly shown = h('select', {});
  private readonly need = h('p', { class: 'hint' });
  constructor(private readonly site: AssetSite, private readonly project: string, private readonly memo: Memo, private readonly redo: () => void, app: BoardApp, close: () => void) {
    this.book = readAssets(project);
    this.log = readLog(project, today());
    this.found = assetsOf(site, this.book, (memo.day ??= thisMonth()), this.log);
    this.pad = new VisitPad({
      project, name: app.name, today: today(), found: () => this.found, log: () => this.log, book: () => this.book, picked: () => app.chosen?.().picked ?? [],
      put: (log, book) => {
        const kept = [keepLog(project, (this.log = log)), !book || keepAssets(project, (this.book = book))].every(Boolean);
        this.again();
        return kept;
      },
    });
    const n = fmtCount;
    const button = (label: string, run: () => void, cls = 'mini'): HTMLButtonElement => {
      const b = h('button', { type: 'button', class: cls }, label);
      b.addEventListener('click', run);
      return b;
    };
    const row = (label: string, el: HTMLElement): HTMLElement => h('label', { class: 'field' }, h('span', {}, label), el);

    // 뽑을 것
    const what = h('select', {}, h('option', { value: 'all' }, '장부 전체'), h('option', { value: 'calendar' }, '점검 달력'), h('option', { value: 'room' }, '방 하나'));
    const roomRow = row('방', this.room);
    const day = h('input', { type: 'date', value: dayText(memo.day) });
    const look = (): void => {
      roomRow.hidden = what.value !== 'room';
      this.view = what.value === 'room' ? { what: 'room', room: Number(this.room.value) } : { what: what.value as 'all' | 'calendar' };
      this.redo();
    };
    what.addEventListener('change', look);
    this.room.addEventListener('change', look);
    roomRow.hidden = true;
    if (!site.rooms.length) what.lastElementChild!.remove();
    this.room.append(...site.rooms.map((r, i) => h('option', { value: i, translate: 'no' }, [roomText(r), r.floor?.name].filter(Boolean).join(' · '))));
    day.addEventListener('change', () => {
      const v = dayIn(day);
      v === undefined ? day.setAttribute('aria-invalid', 'true') : day.removeAttribute('aria-invalid');
      if (v === undefined) return;
      memo.day = v;
      this.again();
    });

    // 관리할 것과 빠진 것을 셀 칸
    const check = (label: string, on: boolean, turn: (on: boolean) => void, sub = ''): HTMLElement => {
      const el = h('input', { type: 'checkbox', checked: on });
      el.addEventListener('change', () => turn(el.checked));
      return h('label', { class: 'inline' }, el, h('span', {}, label), ...(sub ? [' ', h('span', { class: 'sub', translate: 'no' }, sub)] : []));
    };
    const toggled = <T>(set: ReadonlySet<T>, v: T, on: boolean): Set<T> => new Set(on ? [...set, v] : [...set].filter((x) => x !== v));
    const here = GROUPS.filter((g) => site.kinds.some((k) => k.group === g));
    const groups = here.map((g) => check(GROUP_WORDS[g], this.book.groups.has(g), (on) => this.put({ ...this.book, groups: toggled(this.book.groups, g, on) }), n(site.things.filter((t) => t.kind.group === g).length)));
    const needs = NEEDS.map((k) => check(NEED_WORDS[k], this.book.needs.has(k), (on) => this.put({ ...this.book, needs: toggled(this.book.needs, k, on) })));

    // 점검 주기
    const every = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', value: '1' });
    const unit = h('select', { 'aria-label': '주기의 단위' }, ...UNITS.map((u) => h('option', { value: u }, UNIT_WORDS[u])));
    unit.value = 'year';
    const from = h('input', { type: 'date' });
    const put = (): void => {
      const { v, note } = readNumber(every.value, '');
      const bad = v === undefined ? (note ?? '수를 넣어 주세요') : !Number.isInteger(v) || v < 1 || v > 9999 ? '1부터 9999까지의 정수로 넣어 주세요' : '';
      bad ? every.setAttribute('aria-invalid', 'true') : every.removeAttribute('aria-invalid');
      if (bad) return void (this.told.textContent = bad);
      const start = dayIn(from);
      const kinds = this.chosen();
      const cycles = new Map(this.book.cycles);
      for (const k of kinds) cycles.set(k.key, { every: v!, unit: unit.value as Unit, ...(start === undefined ? {} : { from: start }), alt: k.alt } satisfies Cycle);
      if (this.put({ ...this.book, cycles })) this.told.textContent = uiText(`형식 ${n(kinds.length)}가지에 주기를 넣었습니다.`);
    };
    const wipe = (): void => {
      const gone = new Set(this.chosen().map((k) => k.key));
      this.put({ ...this.book, cycles: new Map([...this.book.cycles].filter(([k]) => !gone.has(k))) });
    };
    every.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      put();
    });

    // 모형에서 보기와 빈 칸 채우기
    const targets = (): Asset[] => ((v) => this.found.assets.filter((a) => (v[0] === 'r' ? a.thing.rooms.includes(Number(v.slice(1))) : a.thing.kind.key === this.found.kinds[Number(v.slice(1))]?.kind.key)))(this.shown.value);
    const ids = (l: readonly Asset[]): ExpressId[] => l.map((a) => a.thing.id);
    const show = (plan: boolean): void => {
      const list = targets();
      const floor = list.map((a) => a.thing.floor?.key ?? '').find((k) => /^\d+$/.test(k));
      if (!list.length) return;
      if (!plan) return void (close(), app.show?.(ids(list)));
      if (floor === undefined || !app.stage?.floor) return void (this.told.textContent = '든 층을 몰라 평면에서 볼 수 없습니다.');
      close();
      app.stage.floor(Number(floor), true);
      app.stage.pick?.(...ids(list.filter((a) => a.thing.floor?.key === floor)));
    };
    const fill = (): void => {
      const list = this.found.assets.filter((a) => a.missing.some((k) => NEED_PROPS[k]) && !fileOf(a.thing.id));
      const lacks = NEEDS.filter((k) => NEED_PROPS[k] && list.some((a) => a.missing.includes(k)));
      if (!list.length) return void (this.told.textContent = '채울 빈 칸이 없습니다.');
      close();
      void import('./celldlg').then(({ openCells }) => app.alive() && openCells({ ...app, memo: {}, fill: { ids: ids(list), props: lacks.flatMap((k) => propsFor(k, app.index.schema === 'IFC2X3')) } }));
    };
    this.el.append(
      row('뽑을 것', what), roomRow, row('달력의 첫날', day),
      h('details', { class: 'groups' }, h('summary', {}, '관리할 것'), h('div', { class: 'leaf-list' }, ...groups)),
      h('details', { class: 'groups' }, h('summary', {}, '점검 주기'), h('p', { class: 'hint' }, '형식마다 얼마마다 점검하는지 넣습니다. 시작한 날을 비우면 기기마다 쓰기 시작한 날이나 설치한 날에서 셉니다. 넣은 것은 파일에 적힌 주기보다 먼저이고, 이 브라우저에만 저장합니다. 주기가 법에 맞는지는 앱이 모릅니다.'),
        row('어느 형식에', this.whom), row('주기', h('span', { class: 'limit' }, every, unit)), row('시작한 날', from), h('div', { class: 'acts' }, button('주기 넣기', put), button('넣은 주기 지우기', wipe)), this.list),
      this.pad.el,
      h('details', { class: 'groups' }, h('summary', {}, '빈 칸 채우기'), this.need, h('div', { class: 'leaf-list' }, ...needs), h('p', { class: 'hint' }, '빈 칸이 있는 기기와 그 속성만 든 표를 엑셀로 저장해 채운 뒤 「고친 표 넣기」로 다시 넣습니다. 날은 2026-03-02처럼, 기간은 P1Y(1년), P6M(6개월), P2W(2주)처럼 적습니다.'), h('div', { class: 'acts' }, button('속성 표로 채우기', fill))),
      ...(app.show || app.stage ? [h('details', { class: 'groups' }, h('summary', {}, '모형에서 보기'), row('볼 것', this.shown), h('div', { class: 'acts' }, ...(app.show ? [button('3D에서 보기', () => show(false))] : []), ...(app.stage?.floor ? [button('층 평면에서 보기', () => show(true))] : [])))] : []),
      this.told,
    );
    this.fresh();
  }
  /** 주기를 넣을 형식들: 갈래 하나나 형식 하나 */
  private chosen(): Kind[] {
    const v = this.whom.value;
    return v[0] === 'g' ? this.found.kinds.map((k) => k.kind).filter((k) => k.group === (v.slice(1) as AssetGroup)) : this.found.kinds.slice(Number(v.slice(1)), Number(v.slice(1)) + 1).map((k) => k.kind);
  }
  /** 고친 것을 기억한다. 저장했으면 참 */
  private put(book: AssetBook): boolean {
    this.book = book;
    const kept = keepAssets(this.project, book);
    this.told.textContent = kept ? '' : this.project ? '이 브라우저에 저장하지 못했습니다. 창을 닫으면 넣은 것이 사라집니다.' : '이 파일은 프로젝트의 GlobalId가 없어 넣은 주기를 저장하지 못합니다.';
    this.again();
    return kept;
  }
  private again(): void {
    this.found = assetsOf(this.site, this.book, this.memo.day!, this.log);
    this.fresh();
    this.pad.fresh();
    this.redo();
  }
  /** 고를 것들과 넣은 주기들을 다시 */
  private fresh(): void {
    const n = fmtCount;
    const { kinds, assets, site } = this.found;
    const keep = (el: HTMLSelectElement, options: HTMLOptionElement[]): void => {
      const was = el.value;
      el.replaceChildren(...options);
      if (options.some((o) => o.value === was)) el.value = was;
    };
    const groups = GROUPS.filter((g) => kinds.some((k) => k.kind.group === g));
    keep(this.whom, [...groups.map((g) => h('option', { value: `g${g}` }, `${uiText(GROUP_WORDS[g])} (${uiText('모두')})`)), ...kinds.map(({ kind, items }, i) => h('option', { value: `k${i}`, translate: 'no' }, `${kindText(kind)} ×${n(items.length)}`))]);
    const rooms = [...new Set(assets.flatMap((a) => a.thing.rooms))].sort((a, b) => a - b);
    keep(this.shown, [...kinds.map(({ kind, items }, i) => h('option', { value: `k${i}`, translate: 'no' }, `${kindText(kind)} ×${n(items.length)}`)), ...rooms.map((r) => h('option', { value: `r${r}`, translate: 'no' }, `${roomText(site.rooms[r]!)} · ${site.rooms[r]!.floor?.name ?? ''}`))]);
    const own = kinds.flatMap(({ kind, items }) => ((a) => (a?.how === 'own' ? [{ kind, span: a.span! }] : []))(items[0]));
    this.list.replaceChildren(...own.map(({ kind, span }) => h('div', { class: 'acts' }, data(`${kindText(kind)} · ${spanText(span)}`))));
    const lacking = assets.filter((a) => a.missing.length).length;
    this.need.textContent = lacking ? `${n(lacking)}개의 기기에 빠진 칸이 있습니다. 빠진 것으로 셀 칸을 고르세요.` : '빠진 칸이 없습니다. 빠진 것으로 셀 칸을 고르세요.';
  }
}

/** 창을 연다 */
export function saveAssets({ past: _, ...app }: BoardApp): void {
  const unit = app.index.lengthUnit;
  boardDialog(app, {
    title: '준공 인수인계 장부',
    table: '준공 인수인계 장부',
    which: 'assets',
    tail: 'handover',
    hint: '건물을 넘겨받은 사람이 관리할 것을 방과 형식마다 적습니다. 두 방 사이의 문은 두 방에 모두 적고, 천장 속의 기기는 그 아래 방에 적습니다. 숨기거나 격리한 것과 상관없습니다. 어느 나라나 단체의 서식도 아닙니다.',
    early: '형상을 다 만든 뒤에 장부를 저장할 수 있습니다.',
    busy: '기기와 방을 모으는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '인수인계 장부 CSV를 저장했습니다.', dxf: '인수인계 장부 DXF를 저장했습니다.', pdf: '인수인계 장부 PDF를 저장했습니다.' },
    find: async (host, stopped, counted) => {
      const own = await siteIn(host, counted, stopped);
      if ('why' in own) return own;
      const memo = app.memo as Memo;
      const found = assetsOf(own.site, readAssets(own.project), (memo.day ??= thisMonth()), readLog(own.project, today()));
      return {
        ...assetsMade(found, unit, { what: 'all' }),
        panel: (redo, close) => {
          const desk: AssetDesk = new AssetDesk(own.site, own.project, memo, () => redo(assetsMade(desk.found, unit, desk.view)), app, close);
          return desk.el;
        },
      };
    },
  });
}
