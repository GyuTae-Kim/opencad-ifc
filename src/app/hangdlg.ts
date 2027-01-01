/**
 * 「덕트·배관 행거(PDF·DXF·CSV·XLSX)」의 창(126차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 모으고 셈하는 것은 hangjobs.ts, 표와 그림은 hangsheet.ts, 넣은 값은 hangbook.ts.
 * 간격과 거리와 달 수 있는 데를 이 창에서 넣는다. 줄을 누르면 모형에서 그 줄의 관과 달대를 보고, 달 데가 없는 것과 긴 달대를 이슈(BCF)로 보낼 수 있다. 값이 바뀌어도 설비를 다시 읽지 않는다
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import type { NewIssue } from './bcfview';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import type { Counted } from './cutjobs';
import { data, h } from './dom';
import { fmtCount } from './format';
import { DRAWN, heftUnit, type HangLack, hangRows, type HangSet, hangText, keepHangs, loadRows, loadText, type LONGS, readHangs, ROOM } from './hangbook';
import { type LiftBad, weightRows, weightText } from './liftbook';
import type { HangResult, HangsFound } from './hangjobs';
import { HangBoard } from './hangsheet';
import type { V3 } from './hangtop';
import { placeBoard } from './joinerydlg';
import { LOSS_PEN } from './losssheet';
import { widen } from './planbar';
import { withRules } from './ruledesk';
import { uiText } from './screen';
import { Sheet } from './sheet';

const MUTE = '해석 기능이 멈춰 덕트와 배관을 묻지 못했습니다. 행거를 셈할 수 없습니다.';
const NONE = '길이와 단면을 잴 수 있는 덕트나 배관이나 전선관이 없어 행거를 셈할 수 없습니다.';
const GAPS = '가장 먼 간격을 넣지 않아 셈하지 않았습니다. 종류와 크기마다의 간격을 넣어 주세요.';
const TIPS = '끝과 기기에서 첫 행거까지의 거리를 넣지 않아 셈하지 않았습니다.';
const MISS = '간격의 줄에 맞는 관이 없어 셈하지 않았습니다. 종류나 이름과 크기를 확인해 주세요.';
const LACKS: Readonly<Record<HangLack, string>> = { cells: '무엇 | 크기 | 눕힌 관의 간격 | 세운 관의 간격 꼴로 넣어 주세요', size: '크기는 -50이나 50-100이나 100- 꼴로 넣거나 *로 적어 주세요', gap: '간격은 0보다 크고 200 m보다 작은 수로 넣어 주세요', blank: '간격을 하나는 넣어 주세요', twice: '같은 것이 앞에 있습니다', load: '무게는 「12.5」나 「두께 x 재료의 단위 무게 + 속의 단위 무게」 꼴의 수로 넣어 주세요', most: '받아도 되는 무게는 0보다 큰 수로 넣어 주세요' };

/** 따로 무거운 것의 줄을 읽지 못한 까닭 */
const HEFT_LACKS: Readonly<Partial<Record<LiftBad, string>>> = { cells: '「이름에 든 말 | 무게」 꼴로 넣어 주세요', name: '이름에 든 말을 넣어 주세요', number: '무게는 0보다 큰 수로 넣어 주세요', twice: '같은 것이 앞에 있습니다' };

/** 셈한 뒤에 할 말들 */
export function hangTell(board: HangBoard): string[] {
  const { counts: c, holes, found } = board;
  const n = fmtCount;
  const bare = holes.filter((x) => x.gap.end === 'both').length;
  const blank = board.blanks().reduce((s, b) => s + b.count, 0);
  return [
    ...(holes.length - bare ? [`달 데가 없어 간격을 넘긴 데가 ${n(holes.length - bare)}곳 있습니다.`] : []),
    ...(bare ? [`하나도 달 수 없는 줄이 ${n(bare)}개 있습니다.`] : []),
    ...(c.far ? [`달대가 넣은 길이보다 긴 행거가 ${n(c.far)}개 있습니다.`] : []),
    ...(c.over ? [`받아도 되는 무게를 넘은 행거가 ${n(c.over)}개 있습니다.`] : []),
    ...(c.open ? [`행거를 놓지 않은 줄이 이어져 그 무게가 빠진 행거가 ${n(c.open)}개 있습니다.`] : []),
    ...(found.loads?.bare ? [`무게를 모르는 관이 ${n(found.loads.bare)}개 있어 거기 걸친 행거는 무게를 셈하지 않았습니다.`] : []),
    ...(c.moved ? [`막혀서 자리를 옮긴 행거가 ${n(c.moved)}개 있습니다.`] : []),
    ...(c.drawn ? [`이미 그려진 행거 ${n(c.drawn)}개를 세고 모자란 데만 더했습니다.`] : []),
    ...(board.ties.length ? [`한 달대에 묶은 것은 ${n(board.ties.length)}곳이고 행거 ${n(board.posts.filter((p) => p.tie).length)}개입니다.`] : []),
    ...(found.set.ties?.length && (found.set.beside === undefined || found.set.level === undefined) ? ['묶을 관의 옆면의 사이나 높이 차가 비어 묶지 않았습니다.'] : []),
    ...board.untied(),
    ...(blank ? [`간격이 비어 셈하지 않은 줄이 ${n(blank)}개 있습니다.`] : []),
    ...(found.site.mute.length ? [`형상이 없거나 굽었거나 단면을 재지 못해 셈하지 않은 것이 ${n(found.site.mute.length)}개 있습니다.`] : []),
    ...(found.site.files.length ? [`${uiText('해석 기능이 멈춰 넣지 못한 겹친 파일:')} ${found.site.files.join(' · ')}`] : []),
  ];
}
type Hangs = BoardMade & { board: HangBoard };
/** 셈한 것에서 표를. 만들 것이 없으면 그 까닭 */
export function hangsMade(found: HangsFound | null, index: Pick<ModelIndexData, 'lengthUnit' | 'shift'>): Hangs | { why: string } {
  if (!found) return { why: MUTE };
  if (!found.site.runs.length) return { why: NONE };
  if (!found.set.rows?.length) return { why: GAPS };
  if (found.set.tip === undefined) return { why: TIPS };
  if (!found.results.length) return { why: MISS };
  const unit = index.lengthUnit;
  const board = new HangBoard(found, unit);
  board.shift = [index.shift[0]!, index.shift[1]!, index.shift[2] ?? 0];
  const feet = Sheet.feet(unit.toMetre);
  return {
    board, pen: LOSS_PEN, count: `곧은 줄 ${fmtCount(board.counts.lines)}개에 더할 행거는 ${fmtCount(board.counts.fresh)}개입니다.`,
    notes: hangTell(board), place: (type, ask) => placeBoard(board, type, ask, feet, feet ? [48, 192, 96] : [50, 200, 100]),
  };
}
/** 도면 묶음에 넣을 표 */
export const hangBound = async (counted: Counted, index: Pick<ModelIndexData, 'lengthUnit' | 'shift'>, stopped: () => boolean): Promise<Hangs | { why: string }> => hangsMade(await counted.hangs(stopped), index);

/** 살펴볼 것마다의 줄: 넘긴 데, 받아도 되는 무게를 넘은 것, 긴 달대 */
interface Row {
  text: string;
  what: string;
  sub: string;
  results: HangResult[];
  spots: readonly Readonly<V3>[];
}
export function hangRowsOf(board: HangBoard): Row[] {
  return [
    ...board.holes.map((x): Row => ({ text: `${x.no} · ${board.place(x)}`, what: uiText(x.gap.end === 'both' ? '하나도 달 수 없음' : '간격을 넘긴 데'), sub: board.told(x), results: [x.result], spots: x.line })),
    ...board.heavies().map(({ result, posts }): Row => ({ text: board.place(posts[0]!), what: uiText('무거운 행거'), sub: board.tellHeavy(posts), results: [result], spots: posts.map((p) => p.one.at) })),
    ...board.longs().map(({ result, posts }): Row => ({ text: board.place(posts[0]!), what: uiText('긴 달대'), sub: board.tellLong(posts), results: [result], spots: posts.map((p) => p.one.at) })),
  ];
}
/** 줄마다의 이슈. 붙일 부재는 처음 연 파일의 것이다 */
export function hangIssues(board: HangBoard, guids: ReadonlyMap<ExpressId, string>, shift: readonly number[]): NewIssue[] {
  return hangRowsOf(board).map((r) => {
    const guid = guids.get(board.owner(r.results[0]!)) ?? '';
    return {
      title: [uiText('행거'), r.what, r.text].join(' · '), description: [r.sub, guid ? `GlobalId ${guid}` : ''].filter(Boolean).join('\n'), guid,
      box: [Math.min, Math.max].flatMap((far, s) => [0, 1, 2].map((k) => r.spots.reduce((m, p) => far(m, p[k]!), s ? -Infinity : Infinity) + (s ? 0.5 : -0.5) + (shift[k] ?? 0))), image: null,
    };
  });
}

interface Tools {
  solve(set: HangSet): void;
  show?: ((rows: readonly Row[] | null) => void) | undefined;
  issue?: (() => Promise<string>) | undefined;
}
/** 값을 넣는 칸들과, 살펴볼 것의 목록 */
class HangDesk {
  readonly el = h('div', {});
  private readonly told = h('p', { class: 'note', role: 'status' });
  private readonly lines = h('div', { class: 'leaf-list walk-list' });
  private readonly list: HTMLElement;
  constructor(private readonly set: HangSet, unit: ModelIndexData['lengthUnit'], private readonly to: Tools) {
    const inches = Sheet.feet(unit.toMetre);
    const [name, k] = inches ? (['in', 0.0254] as const) : (['mm', 1e-3] as const);
    const u = uiText;
    const shown = (v: number | undefined): string => (v === undefined ? '' : String(Number((v / k).toFixed(3))));
    const real = (label: string, key: (typeof LONGS)[number], bare?: number): HTMLElement => this.text(`${u(label)} (${name})`, shown(set[key] ?? bare), (v) => {
      const got = v ? (/^\d{1,6}([.,]\d{1,6})?$/.test(v) && !/^\d{1,3},\d{3}$/.test(v) ? Number(v.replace(',', '.')) * k : NaN) : undefined;
      if (got !== undefined && !(got > 0 && got <= 200)) return u('길이는 0보다 크고 200 m보다 작은 수로 넣거나 비워 주세요.');
      if (got === undefined || (bare !== undefined && Math.abs(got - bare) < 1e-9)) delete set[key];
      else set[key] = got;
      return undefined;
    });
    const tick = (label: string, on: boolean, put: (on: boolean) => void): HTMLElement => {
      const box = h('input', { type: 'checkbox' });
      box.checked = on;
      box.addEventListener('change', () => (put(box.checked), this.keep()));
      return h('label', { class: 'inline' }, box, h('span', {}, label));
    };
    const words = (label: string, key: 'skip' | 'leave' | 'drawn', bare = ''): HTMLElement => this.text(label, set[key] ?? bare, (v) => void (v && v !== bare ? (set[key] = v) : delete set[key]));
    const button = (label: string, run: () => void): HTMLButtonElement => {
      const b = h('button', { type: 'button', class: 'mini' }, label);
      b.addEventListener('click', run);
      return b;
    };
    const send = button('이슈로 보내기', () => {
      send.disabled = true;
      void to.issue!().catch(() => '이슈로 보내지 못했습니다.').then((s) => {
        this.told.replaceChildren(h('span', {}, s));
        send.disabled = false;
      });
    });
    const rows = h('textarea', { rows: 4, spellcheck: 'false', autocomplete: 'off', class: 'dew-rooms', placeholder: inches ? `${u('배관')} | -2 | 84 | 120\n${u('배관')} | 2- | 120 | 120\n${u('덕트')} | * | 96` : `${u('배관')} | -50 | 2000 | 3000\n${u('배관')} | 50- | 3000 | 3500\n${u('덕트')} | * | 2400`, 'aria-describedby': 'hang-rows' });
    rows.value = hangText(set.rows, k);
    let was = rows.value;
    rows.addEventListener('change', () => {
      if (rows.value === was) return;
      const got = hangRows(rows.value, k);
      const bad = !Array.isArray(got);
      bad ? rows.setAttribute('aria-invalid', 'true') : rows.removeAttribute('aria-invalid');
      if (bad) return void this.told.replaceChildren(data(`${u('읽지 못한 줄')} ${fmtCount(got.line)}: ${u(LACKS[got.why])}`));
      was = rows.value;
      if (got.length) set.rows = got;
      else delete set.rows;
      this.keep();
    });
    const ties = h('textarea', { rows: 3, spellcheck: 'false', autocomplete: 'off', class: 'dew-rooms', placeholder: `${u('급수 주관')}, ${u('환수 주관')}`, 'aria-describedby': 'hang-ties' });
    ties.value = (set.ties ?? []).join('\n');
    ties.addEventListener('change', () => {
      const got = ties.value.split(/\r?\n/).flatMap((v) => (v.trim() ? [v.trim()] : []));
      if (got.join('\n') === (set.ties ?? []).join('\n')) return;
      if (got.length) set.ties = got;
      else delete set.ties;
      this.keep();
    });
    const w = heftUnit(inches);
    /** 줄을 여럿 넣는 칸 */
    const area = <T>(label: string, rows_: number, first: string, hint: string, by: string, read: (s: string) => T[] | { line: number; why: string }, put: (l: T[]) => void): HTMLElement => {
      const el = h('textarea', { rows: rows_, spellcheck: 'false', autocomplete: 'off', class: 'dew-rooms', placeholder: hint, 'aria-describedby': by });
      el.value = first;
      let old = first;
      el.addEventListener('change', () => {
        if (el.value === old) return;
        const got = read(el.value);
        const bad = !Array.isArray(got);
        bad ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid');
        if (bad) return void this.told.replaceChildren(data(`${u('읽지 못한 줄')} ${fmtCount(got.line)}: ${u(got.why)}`));
        old = el.value;
        put(got);
        this.keep();
      });
      return h('label', { class: 'field tall' }, h('span', {}, label), el);
    };
    const why = <T>(got: T[] | { line: number; why: string }, words_: Readonly<Record<string, string>>): T[] | { line: number; why: string } => (Array.isArray(got) ? got : { line: got.line, why: words_[got.why]! });
    const weigh = (label: string, key: 'bear' | 'bearTie'): HTMLElement => this.text(`${u(label)} (${w.heavy})`, set[key] === undefined ? '' : String(Number((set[key]! / w.kg).toFixed(3))), (v) => {
      const got = v ? (/^\d{1,6}([.,]\d{1,6})?$/.test(v) && !/^\d{1,3},\d{3}$/.test(v) ? Number(v.replace(',', '.')) * w.kg : NaN) : undefined;
      if (got !== undefined && !(got > 0 && got <= 1e5)) return u(LACKS.most);
      if (got === undefined) delete set[key];
      else set[key] = got;
      return undefined;
    });
    const heavy = h('details', { class: 'groups', ...(set.loads ? { open: '' } : {}) }, h('summary', {}, '행거가 받는 무게'),
      h('p', { class: 'hint', id: 'hang-loads' }, `한 줄에 「무엇 | 크기 | 1 m의 무게 | 행거 하나가 받아도 되는 무게」를 넣으세요(${w.per}, ${w.heavy}). 1 m의 무게 대신 「두께 x 재료의 단위 무게 + 속의 단위 무게」를 넣으면 그려진 바깥 크기에서 냅니다(${name}, ${w.dense}). 보온과 속에 찬 것의 무게도 넣은 만큼만 셈합니다. 비우면 무게는 보지 않습니다.`),
      area(u('관마다의 무게'), 3, loadText(set.loads, k, w), inches ? `${u('배관')} | 4 | 16.3 | 500\n${u('배관')} | 6 | 0.28 x 490 + 62.4` : `${u('배관')} | 114.3 | 20.5 | 200\n${u('배관')} | 165.2 | 5 x 7850 + 1000`, 'hang-loads', (s) => why(loadRows(s, k, w), LACKS), (l) => void (l.length ? (set.loads = l) : delete set.loads)),
      area(`${u('따로 무거운 것')} (${w.heavy})`, 2, weightText(set.hefts, w.kg), `${u('밸브')} | ${inches ? 40 : 18}`, 'hang-hefts', (s) => why(weightRows(s, w.kg, 1e5), HEFT_LACKS), (l) => void (l.length ? (set.hefts = l) : delete set.hefts)),
      h('p', { class: 'hint', id: 'hang-hefts' }, '따로 무거운 것은 한 줄에 「이음쇠나 밸브의 이름이나 종류에 든 말 | 하나의 무게」입니다. 넣지 않은 이음쇠와 밸브는 그 길이만큼 관이 이어진 것으로 봅니다.'),
      weigh('행거 하나가 받아도 되는 무게', 'bear'), weigh('가로대 하나가 받아도 되는 무게', 'bearTie'));
    this.list = h('details', { class: 'groups', open: '' }, h('summary', {}, '달 데가 없는 것과 무겁거나 긴 것'), ...(to.show ? [h('p', { class: 'hint' }, '줄을 누르면 이 창을 닫고 모형에서 그 줄의 관과 달대를 보입니다.')] : []), this.lines,
      h('div', { class: 'acts' }, ...(to.show ? [button('모든 행거를 모형에서 보기', () => to.show!(null))] : []), ...(to.issue ? [send] : [])));
    this.el.append(
      h('details', { class: 'groups', open: '' }, h('summary', {}, '가장 먼 간격'),
        h('p', { class: 'hint', id: 'hang-rows' }, `한 줄에 「무엇 | 크기 | 눕힌 관의 간격 | 세운 관의 간격」을 넣으세요(${name}). 무엇은 덕트 · 배관 · 전선관 · 트레이거나, 이름 · 형식 · 재료 · 계통에 든 말입니다. 크기는 그려진 바깥의 지름이나 긴 변이고 「-50」 「50-100」 「100-」 꼴이며, *는 모든 크기입니다. 앞의 줄부터 맞춰 봅니다. 앱은 간격을 정하지 않습니다.`),
        h('label', { class: 'field tall' }, h('span', {}, '종류와 크기마다의 간격'), rows),
        real('끝과 기기에서 첫 행거까지', 'tip'), real('꺾이거나 갈라지는 이음쇠에서 첫 행거까지', 'bend'), real('이음쇠와 끝에서 띄울 거리', 'near'), real('이보다 짧은 토막에는 달지 않기', 'short'),
        h('p', { class: 'hint' }, '첫 행거까지의 두 칸은 가장 멀어도 되는 거리입니다. 이음쇠의 칸을 비우면 이음쇠의 가운데에서 간격의 절반까지로 봅니다.')),
      h('details', { class: 'groups', ...(set.ties ? { open: '' } : {}) }, h('summary', {}, '나란한 관을 한 달대에 묶기'),
        h('p', { class: 'hint', id: 'hang-ties' }, '한 줄에 한 묶음씩, 함께 받칠 관의 이름이나 계통에 든 말을 쉼표로 나눠 넣으세요. 그 말이 든 줄 가운데 아래의 두 거리 안에서 나란한 것만 묶습니다. 무엇을 묶을지 앱이 정하지 않습니다.'),
        h('label', { class: 'field tall' }, h('span', {}, '한 달대에 묶을 것'), ties),
        real('묶을 관의 옆면의 사이', 'beside'), real('묶을 관의 밑면의 높이 차', 'level')),
      heavy,
      h('details', { class: 'groups', open: '' }, h('summary', {}, '다는 데와 달대'),
        tick('바닥판과 지붕의 밑에 달기', !set.noSlab, (on) => (on ? delete set.noSlab : (set.noSlab = true))), tick('보의 밑에 달기', !set.noBeam, (on) => (on ? delete set.noBeam : (set.noBeam = true))),
        real('보의 옆면에서 이만큼 안이면 옆에 달기', 'side'), real('달대의 가장 긴 길이', 'most'), real('달대가 다른 것에서 떨어질 거리', 'room', ROOM),
        tick('천장판은 뚫고 올라가기', !!set.pierce, (on) => (on ? (set.pierce = true) : delete set.pierce)),
        words('막는 것으로 보지 않을 것의 이름에 든 말', 'skip'), words('행거를 달지 않을 관의 이름이나 계통에 든 말', 'leave'), words('그려진 행거의 이름에 든 말', 'drawn', DRAWN)),
      this.told,
      this.list,
    );
    this.show(null);
  }
  private keep(): void {
    this.told.textContent = keepHangs(this.set) ? '' : uiText('값을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
    this.to.solve(structuredClone(this.set));
  }
  /** 글 칸 하나. put이 글을 주면 넣지 않은 까닭이다. Enter는 창의 저장이 아니라 이 칸을 마치는 것이다 */
  private text(label: string, value: string, put: (v: string) => string | undefined | void): HTMLElement {
    const el = h('input', { type: 'text', autocomplete: 'off', value });
    let was = value;
    el.addEventListener('change', () => {
      const v = el.value.normalize('NFKC').trim();
      if (v === was) return;
      const bad = put(v) ?? '';
      this.told.textContent = bad;
      bad ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid');
      if (bad) return;
      was = v;
      this.keep();
    });
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      el.dispatchEvent(new Event('change'));
    });
    return h('label', { class: 'field tall' }, h('span', {}, label), el);
  }
  /** 셈한 표를 보인다 */
  show(board: HangBoard | null): void {
    this.list.hidden = !board;
    const rows = board ? hangRowsOf(board) : [];
    this.lines.replaceChildren(...(rows.length ? rows.map((r) => {
      const el = h('button', { type: 'button', class: 'walk-row', ...(this.to.show ? {} : { disabled: true }) }, data(r.text), h('span', {}, r.what), h('span', { class: 'sub', translate: 'no' }, r.sub));
      el.addEventListener('click', () => this.to.show?.([r]));
      return el;
    }) : [h('p', { class: 'hint' }, '걸린 것이 없습니다.')]));
  }
}

/** 창을 연다 */
export function saveHangs(app: BoardApp): void {
  const { index } = app;
  boardDialog(app, {
    title: '덕트·배관 행거',
    table: '덕트·배관 행거',
    which: 'hangs',
    tail: 'hangers',
    hint: '곧은 덕트와 배관마다 몇 m에 하나씩 어디에 몇 개를 달고 달대가 얼마나 긴지 셈합니다. 곧게 위로 올라가 처음 닿는 것을 보고, 다른 설비에 막히면 넣은 간격 안에서 옮기거나 달 데가 없다고 합니다. 간격은 넣은 것만 쓰고, 무게를 견디는지와 어느 규정에 맞는지는 말하지 않습니다. 숨기거나 격리한 것과 상관없습니다.',
    early: '형상을 다 만든 뒤에 행거를 셈할 수 있습니다.',
    busy: '덕트와 배관과 그 위를 보는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '덕트·배관 행거 CSV를 저장했습니다.', dxf: '덕트·배관 행거 DXF를 저장했습니다.', pdf: '덕트·배관 행거 PDF를 저장했습니다.' },
    scaled: true,
    find: async (host, stopped, counted) => {
      const site = await counted.hangable(stopped);
      if (!site) return { why: MUTE };
      if (!site.runs.length) return { why: NONE };
      const set = structuredClone(counted.hangSet ?? readHangs());
      let now = await counted.hangs(stopped);
      let turn = 0;
      let board: HangBoard | null = null;
      // 간격이 비었어도 넣을 수 있게 칸은 남긴다
      const made = (): BoardMade => ((m) => {
        board = 'why' in m ? null : m.board;
        return 'why' in m ? { count: '', notes: [], empty: m.why, place: () => null as never, board: { width: () => 1, lay: function* () { yield; return null; }, csv: () => [] } } : m;
      })(hangsMade(now, index));
      const first = made();
      const panel: BoardMade['panel'] = (redo, close) => {
        const solve = (next: HangSet): void => {
          counted.hangSet = next;
          const mine = ++turn;
          void counted.hangs(() => stopped() || mine !== turn).then((found) => {
            if (!found || mine !== turn || stopped()) return;
            now = found;
            redo(made());
            desk.show(board);
          });
        };
        const build = (): HangDesk => new HangDesk(set, index.lengthUnit, {
          solve,
          show: app.show && app.route && ((rows) => {
            const results = rows ? rows.flatMap((r) => r.results) : board!.found.results;
            const wires = board!.wires(results);
            const label = rows ? rows.map((r) => [r.text, r.what, r.sub].join(' · ')).join(' / ') : uiText(`행거 ${fmtCount(board!.posts.length)}개`);
            const ids = board!.near(results);
            close();
            // 휴대폰에서 이슈로 보낸 뒤에는 이슈 탭이 모형을 덮고 있다
            if (app.stage) widen(app.stage);
            app.show!(ids);
            if (wires) app.route!({ label, words: ['행거:', '달대 지우기'], line: { id: 'way', positions: wires.positions, origin: wires.origin!, color: [0.8, 0.2, 0.1, 1], fit: false } });
          }),
          issue: app.issues && (async () => {
            if (!board) return '';
            const ids = [...new Set(hangRowsOf(board).map((r) => board!.owner(r.results[0]!)))].filter(Boolean);
            const got = ids.length ? await host.client.query<string[]>({ q: 'guids', ids: Uint32Array.from(ids) }) : [];
            const list = hangIssues(board, new Map(ids.map((id, i) => [id, got[i] ?? ''])), index.shift);
            if (!list.length) return '이슈로 보낼 것이 없습니다.';
            const n = await app.issues!(list, '');
            return n ? `${fmtCount(n)}건을 새 이슈로 적었습니다. 「이슈」 탭에서 BCF 파일로 저장하세요.` : '모두 이미 이슈로 적혀 있습니다.';
          }),
        });
        let desk = build();
        const fresh = (): HTMLElement => ((desk = build()).show(board), desk.el);
        desk.show(board);
        return withRules(desk.el, { kind: 'hang', set, toMetre: index.lengthUnit.toMetre, counted, fresh, solve });
      };
      return { ...first, panel };
    },
  });
}
