/**
 * 「설비와 기구 앞에 비워 둘 자리(PDF·DXF·CSV·XLSX)」의 창(121차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 모으는 것은 spacejobs.ts, 셈은 spacegauge.ts, 표와 그림은 spacesheet.ts, 규칙은 spacebook.ts, 파일마다 기억하는 것은 spacepicks.ts.
 * 규칙을 넣거나 CSV로 주고받고, 앞을 모르는 기구의 앞을 고른다. 줄을 누르면 모형에서 그 기구와 비워 둘 상자를 보고(걸린 것은 빨강), 걸린 것을 이슈(BCF)로 보낼 수 있다. 규칙이 바뀌어도 형상을 다시 읽지 않는다
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import type { NewIssue } from './bcfview';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import { csvBlob, exportName, toCsv } from './csv';
import type { Counted } from './cutjobs';
import { data, h } from './dom';
import { fmtCount } from './format';
import { placeBoard } from './joinerydlg';
import { LOSS_PEN } from './losssheet';
import { widen } from './planbar';
import { cellsOf as csvCells, textOf } from './pricelist';
import { withRules } from './ruledesk';
import { saveBlob } from './save';
import { screenLanguage, uiText } from './screen';
import { Sheet } from './sheet';
import { AXES, cellsOf, keepSpaces, readSpaces, type RuleLack, rulesIn, rulesText, type SpaceAxis, type SpaceRule, type SpaceSet, spaceRules } from './spacebook';
import type { SpaceItem, SpacesFound } from './spacejobs';
import { openPicks } from './spacepicks';
import { BY_WORDS, FRONTLESS, SpaceBoard, type SpaceLine } from './spacesheet';

const MUTE = '해석 기능이 멈춰 설비와 기구를 묻지 못했습니다. 비워 둘 자리를 볼 수 없습니다.';
const BLANK = '규칙이 없어 아무것도 보지 않았습니다. 무엇의 어느 쪽에 얼마를 비워 둘지 넣어 주세요.';
const LAME = '파일에 적힌 빈 자리의 형상을 만들지 못했고 넣은 규칙도 없어 아무것도 보지 않았습니다.';
const NOBODY = '규칙의 말에 맞는 설비나 기구가 없어 아무것도 보지 않았습니다. 이름 · 형식 · 종류 · 클래스에 든 말로 넣어 주세요.';
const LACKS: Readonly<Record<RuleLack, string>> = { cells: '무엇에 | 쪽 | 깊이 | 폭 | 높이 꼴로 넣어 주세요', what: '무엇에 쓸 규칙인지 넣어 주세요', side: '쪽은 앞 · 양옆 · 뒤 · 위 · 아래 가운데 하나로 넣어 주세요', deep: '깊이는 0보다 크고 20 m보다 작은 수로 넣어 주세요', wide: '폭은 0보다 큰 수로 넣거나 비워 주세요', high: '높이는 0-2000 꼴로 넣거나 비워 주세요. 위와 아래에는 넣지 않습니다', twice: '같은 규칙이 앞에 있습니다' };

/** 본 뒤에 할 말들 */
export function spaceText(board: SpaceBoard): string[] {
  const { counts: { kinds: k, odd, unknown }, found } = board;
  const n = fmtCount;
  const none = (found.set.rules ?? []).filter((_, i) => !found.counts[i]);
  return [
    ...(k.blocked ? [`무엇이 들어와 있는 자리가 ${n(k.blocked)}곳 있습니다.`] : []),
    ...(k.pit ? [`설 바닥이 없는 자리가 ${n(k.pit)}곳 있습니다.`] : []),
    ...(k.swing ? [`비어 있지만 문이 열리며 쓰거나 다른 기구의 빈 자리와 겹치는 자리가 ${n(k.swing)}곳 있습니다.`] : []),
    ...(unknown ? [`앞을 모르는 기구가 ${n(unknown)}개 있습니다. 「앞을 고르기」에서 고르면 봅니다.`] : []),
    ...(odd ? [`배치 축과 벽이 다른 쪽을 말하는 기구가 ${n(odd)}개 있습니다. 앞이 맞는지 확인해 주세요.`] : []),
    ...(k.blind ? [`형상이 없는 벽이 있어 비었다고 할 수 없는 자리가 ${n(k.blind)}곳 있습니다.`] : []),
    ...(none.length ? [`걸린 기구가 없는 규칙이 ${n(none.length)}줄 있습니다: ${none.map((r) => r.what || uiText('고른 것')).join(' / ')}`] : []),
    ...(found.told ? [`파일에 적힌 빈 자리 ${n(found.told)}곳도 함께 보았습니다.`] : []),
    ...(found.lame.length ? [`적힌 빈 자리의 형상을 만들지 못한 것이 ${n(found.lame.length)}개 있습니다.`] : []),
    ...(found.bare.length ? [`형상이 없어 보지 못한 것이 ${n(found.bare.length)}개 있습니다.`] : []),
    ...(found.site.mute.length ? [`해석 기능이 멈춰 묻지 못한 겹친 파일: ${found.site.mute.join(' · ')}`] : []),
  ];
}
type Spaces = BoardMade & { board: SpaceBoard };
/** 본 것에서 표를. 만들 것이 없으면 그 까닭 */
export function spacesMade(found: SpacesFound | null, index: Pick<ModelIndexData, 'lengthUnit' | 'shift'>): Spaces | { why: string } {
  if (!found) return { why: MUTE };
  if (!found.set.rules?.length && !found.told) return { why: found.lame.length ? LAME : BLANK };
  if (!found.items.length) return { why: NOBODY };
  const unit = index.lengthUnit;
  const board = new SpaceBoard(found, unit);
  board.shift = [index.shift[0]!, index.shift[1]!, index.shift[2] ?? 0];
  const feet = Sheet.feet(unit.toMetre);
  const { items, rows, free } = board.counts;
  return {
    board, pen: LOSS_PEN, count: `기구 ${fmtCount(items)}개의 자리 ${fmtCount(rows)}곳 가운데 ${fmtCount(free)}곳이 비어 있습니다.`,
    notes: spaceText(board), place: (type, ask) => placeBoard(board, type, ask, feet, feet ? [48, 192, 96] : [50, 200, 100]),
  };
}
/** 도면 묶음에 넣을 표 */
export const spaceBound = async (counted: Counted, index: Pick<ModelIndexData, 'lengthUnit' | 'shift'>, stopped: () => boolean): Promise<Spaces | { why: string }> => spacesMade(await counted.spaces(stopped), index);

/** 살펴볼 줄: 걸렸거나, 앞을 모르거나 엇갈리거나, 비었다고 할 수 없는 것 */
export const doubtful = (l: SpaceLine): boolean => l.bad || l.state !== 'free' || (!!l.of.front.odd && !FRONTLESS.includes(l.way));
const titleOf = (l: SpaceLine): string => [l.no, l.of.floor?.name ?? '', l.of.name].filter(Boolean).join(' · ');
/** 줄마다의 이슈. 붙일 부재는 처음 연 파일의 것이다 */
export function spaceIssues(board: SpaceBoard, guids: ReadonlyMap<ExpressId, string>, shift: readonly number[]): NewIssue[] {
  return board.lines.filter(doubtful).map((l) => {
    const guid = guids.get(board.owner(l)) ?? '';
    const spots = l.zone || l.clear ? board.edges([l])! : null;
    const { faces, lo, hi } = l.of.body;
    const at = spots ? Array.from({ length: spots.positions.length / 3 }, (_, i) => [0, 1, 2].map((k) => spots.positions[i * 3 + k]! + spots.origin[k]!)) : faces.flatMap((f) => [lo, hi].map((z) => [f.d[0] * f.at + (f.u[0] * (f.from + f.to)) / 2, f.d[1] * f.at + (f.u[1] * (f.from + f.to)) / 2, z]));
    return {
      title: [uiText('비워 둘 자리'), board.state(l), titleOf(l), board.way(l)].join(' · '), description: [board.told(l), guid ? `GlobalId ${guid}` : ''].filter(Boolean).join('\n'), guid,
      box: [Math.min, Math.max].flatMap((far, s) => [0, 1, 2].map((k) => at.reduce((m, p) => far(m, p[k]!), s ? -Infinity : Infinity) + (s ? 0.2 : -0.2) + (shift[k] ?? 0))), image: null,
    };
  });
}

/** 규칙의 CSV: 높이는 두 칸으로 나눈다(0-2000은 표 프로그램이 날짜로 바꾼다) */
export function rulesCsv(rules: readonly SpaceRule[], unit: number, name: string): string[][] {
  return [
    [uiText('무엇에'), uiText('비워 둘 쪽'), `${uiText('깊이')} (${name})`, `${uiText('폭')} (${name})`, `${uiText('높이의 아래')} (${name})`, `${uiText('높이의 위')} (${name})`],
    ...rules.map((r) => ((c) => [...c.slice(0, 4), ...(r.high ? c[4]!.split('-') : ['', ''])])(cellsOf(r, unit, uiText))),
  ];
}
/** 규칙의 CSV를 읽는다. 첫 줄은 열의 이름이다 */
export const rulesFrom = (text: string, unit: number): ReturnType<typeof spaceRules> => {
  const [, ...rows] = csvCells(text.replace(/^\u{feff}/u, ''));
  const got = spaceRules(rows.map(([what = '', side = '', deep = '', wide = '', lo = '', hi = '', ...more]) => [what, side, deep, wide, lo.trim() || hi.trim() ? `${lo.trim() || '0'}-${hi.trim()}` : '', ...more]), unit);
  return Array.isArray(got) ? got : { ...got, line: got.line + 1 };
};

interface Tools {
  solve(set: SpaceSet): void;
  front(id: ExpressId, side: number): boolean;
  /** 화면에서 고른 것을 규칙의 [고른 것]으로 기억한다. 기억한 수 */
  take?: (() => Promise<string>) | undefined;
  show?: ((lines: readonly SpaceLine[]) => void) | undefined;
  issue?: (() => Promise<string>) | undefined;
  file: string;
}
/** 규칙과 앞을 넣는 칸들과, 살펴볼 자리의 목록 */
class SpaceDesk {
  readonly el = h('div', {});
  private readonly told = h('p', { class: 'note', role: 'status' });
  private readonly fronts = h('div', { class: 'leaf-list walk-list' });
  private readonly lines = h('div', { class: 'leaf-list walk-list' });
  private readonly list: HTMLElement;
  private readonly rules = h('textarea', { rows: 5, spellcheck: 'false', autocomplete: 'off', class: 'dew-rooms', 'aria-describedby': 'space-rules' });
  private board: SpaceBoard | null = null;
  /** 앞을 고르는 줄의 차례는 처음 보인 때의 것이다: 고른 뒤에 줄이 자리를 옮기지 않는다 */
  private readonly order = new Map<ExpressId, number>();
  private was: string;
  constructor(private readonly set: SpaceSet, unit: ModelIndexData['lengthUnit'], private readonly to: Tools) {
    const inches = Sheet.feet(unit.toMetre);
    const [name, k] = inches ? (['in', 0.0254] as const) : (['mm', 1e-3] as const);
    const { rules } = this;
    const eg = inches ? `${uiText('분전반')} | ${uiText('앞')} | 36 | 30 | 0-78` : `${uiText('분전반')} | ${uiText('앞')} | 1000 | 800 | 0-2000`;
    rules.placeholder = eg;
    rules.value = this.was = rulesText(set.rules, k, uiText);
    const use = (got: ReturnType<typeof spaceRules>): boolean => {
      const bad = !Array.isArray(got);
      bad ? rules.setAttribute('aria-invalid', 'true') : rules.removeAttribute('aria-invalid');
      if (bad) {
        this.told.replaceChildren(data(`${uiText('읽지 못한 줄')} ${fmtCount(got.line)}: ${uiText(LACKS[got.why])}`));
        return false;
      }
      if (got.length) set.rules = got;
      else delete set.rules;
      this.was = rules.value;
      this.keep();
      return true;
    };
    rules.addEventListener('change', () => void (rules.value !== this.was && use(rulesIn(rules.value, k))));
    const input = h('input', { type: 'file', accept: '.csv,.txt,text/csv', hidden: true, 'aria-hidden': 'true', tabindex: -1 });
    const button = (label: string, run: () => void): HTMLButtonElement => {
      const b = h('button', { type: 'button', class: 'mini' }, label);
      b.addEventListener('click', run);
      return b;
    };
    input.addEventListener('change', () => {
      const f = input.files?.[0];
      input.value = '';
      if (f) void f.arrayBuffer().then((bytes) => {
        const got = rulesFrom(textOf(bytes, screenLanguage()), k);
        if (Array.isArray(got) && !got.length) return void (this.told.textContent = uiText('이 파일에서 규칙을 읽지 못했습니다. 첫 줄은 열의 이름이고, 다음 줄부터 규칙입니다.'));
        if (!use(got)) return;
        rules.value = this.was = rulesText(got as SpaceRule[], k, uiText);
        this.say(`규칙 ${fmtCount((got as SpaceRule[]).length)}줄을 읽었습니다.`);
      }, () => void (this.told.textContent = uiText('파일을 읽지 못했습니다.')));
    });
    const acts = h('div', { class: 'acts' }, button('규칙을 CSV로 저장', () => saveBlob(csvBlob(toCsv(rulesCsv(set.rules ?? [], k, name))), exportName(to.file, 'space-rules', 'csv'))), button('CSV에서 규칙 읽기', () => input.click()), input);
    const wait = (b: HTMLButtonElement, run: () => Promise<string>, lost: string): void => {
      b.disabled = true;
      void run().catch(() => lost).then((s) => {
        this.told.replaceChildren(h('span', {}, s));
        b.disabled = false;
      });
    };
    if (to.take) ((b) => (b.addEventListener('click', () => wait(b, to.take!, '고른 것을 기억하지 못했습니다.')), acts.append(b)))(h('button', { type: 'button', class: 'mini' }, '화면에서 고른 것 기억'));
    const axis = h('select', {}, h('option', { value: '' }, '같은 형식의 벽에 붙은 것에서 배움'), ...AXES.map((a) => h('option', { value: a }, `배치 축의 ${a.replace('-', '\u2212').toUpperCase()}`)));
    axis.value = set.axis ?? '';
    axis.addEventListener('change', () => {
      if (axis.value) set.axis = axis.value as SpaceAxis;
      else delete set.axis;
      this.keep();
    });
    const skip = h('input', { type: 'text', autocomplete: 'off', value: set.skip ?? '', placeholder: '예: 의자, 커튼' });
    let old = skip.value;
    const skipped = (): void => {
      const v = skip.value.trim();
      if (v === old) return;
      old = v;
      if (v) set.skip = v;
      else delete set.skip;
      this.keep();
    };
    skip.addEventListener('change', skipped);
    // Enter는 창의 저장이 아니라 이 칸을 마치는 것이다
    skip.addEventListener('keydown', (e) => void (e.key === 'Enter' && !e.isComposing && (e.preventDefault(), skipped())));
    const tick = (key: 'shut' | 'pairs', label: string): HTMLElement => {
      const box = h('input', { type: 'checkbox' });
      box.checked = !!set[key];
      box.addEventListener('change', () => {
        if (box.checked) set[key] = true;
        else delete set[key];
        this.keep();
      });
      return h('label', { class: 'inline' }, box, label);
    };
    const all = h('button', { type: 'button', class: 'mini' }, '모든 자리를 모형에서 보기');
    all.addEventListener('click', () => this.board && to.show?.(this.board.lines));
    const send = h('button', { type: 'button', class: 'mini' }, '이슈로 보내기');
    send.addEventListener('click', () => wait(send, to.issue!, '이슈로 보내지 못했습니다.'));
    this.list = h('details', { class: 'groups', open: '' }, h('summary', {}, '살펴볼 자리'), ...(to.show ? [h('p', { class: 'hint' }, '줄을 누르면 이 창을 닫고 모형에서 그 기구와 비워 둘 상자를 보입니다. 걸린 상자는 빨강입니다.')] : []), this.lines, h('div', { class: 'acts' }, ...(to.show ? [all] : []), ...(to.issue ? [send] : [])));
    this.el.append(
      h('details', { class: 'groups', open: '' }, h('summary', {}, '비워 둘 자리의 규칙'),
        h('p', { class: 'hint', id: 'space-rules' }, `한 줄에 「무엇에 | 쪽 | 깊이 | 폭 | 높이」를 넣으세요(${eg}). 무엇에는 이름 · 형식 · 종류 · 클래스에 든 말이고 쉼표로 여럿을 적습니다. [고른 것]은 화면에서 고른 것입니다. 쪽은 앞 · 양옆 · 뒤 · 위 · 아래입니다. 폭을 비우면 기구의 폭, 높이를 비우면 바닥에서 기구의 위까지입니다. 길이는 ${name}입니다. 앱은 규정의 치수를 적지 않습니다.`),
        h('label', { class: 'field tall' }, h('span', {}, '규칙'), rules), acts,
        h('label', { class: 'field' }, h('span', {}, '배치 축에서 앞이 되는 쪽'), axis),
        h('label', { class: 'field' }, h('span', {}, '막는 것으로 보지 않을 것의 이름에 든 말'), skip),
        h('div', { class: 'leaf-list walk-list' }, tick('shut', '닫힌 문짝은 막는 것으로 보지 않음'), tick('pairs', '두 기구의 빈 자리끼리 겹치는 것도 적음'))),
      h('details', { class: 'groups' }, h('summary', {}, '앞을 고르기'), h('p', { class: 'hint' }, '벽에 한쪽만 붙은 것은 그 반대쪽을 앞으로 봅니다. 떨어져 섰거나 귀에 놓여 앞을 모르는 것과 배치 축과 벽이 다른 쪽을 말하는 것은 여기서 고르세요. 쪽은 도면의 위 · 오른쪽 · 아래 · 왼쪽입니다. 고른 것은 이 기기의 이 브라우저에만 저장합니다.'), this.fronts),
      this.told,
      this.list,
    );
    this.show(null);
  }
  private say(text: string): void {
    this.told.replaceChildren(h('span', {}, text));
  }
  private keep(): void {
    this.told.textContent = keepSpaces(this.set) ? '' : uiText('값을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
    this.to.solve(structuredClone(this.set));
  }
  /** 본 표를 보인다 */
  show(board: SpaceBoard | null): void {
    this.board = board;
    this.list.hidden = !board;
    const rows = board?.lines.filter(doubtful) ?? [];
    this.lines.replaceChildren(...(rows.length ? rows.map((l) => {
      const el = h('button', { type: 'button', class: 'walk-row', ...(this.to.show ? {} : { disabled: true }) }, data([titleOf(l), board!.way(l)].join(' · ')), h('span', {}, board!.state(l)), h('span', { class: 'sub', translate: 'no' }, board!.told(l)));
      el.addEventListener('click', () => this.to.show?.([l]));
      return el;
    }) : [h('p', { class: 'hint' }, '살펴볼 자리가 없습니다.')]));
    const need = board?.found.items.filter((i) => i.rules.length && (i.front.side < 0 || i.front.odd || i.front.by === 'picked')) ?? [];
    for (const i of need) if (!this.order.has(i.id)) this.order.set(i.id, this.order.size);
    // 한 번 보인 것은 앞을 고른 뒤에도 남긴다
    const list = (board?.found.items ?? []).filter((i) => this.order.has(i.id)).sort((a, b) => this.order.get(a.id)! - this.order.get(b.id)!);
    const held = document.activeElement instanceof HTMLSelectElement && this.fronts.contains(document.activeElement) ? [...this.fronts.querySelectorAll('select')].indexOf(document.activeElement) : -1;
    this.fronts.replaceChildren(...(list.length ? list.map((i) => this.front(i, board!)) : [h('p', { class: 'hint' }, '앞을 모르는 기구가 없습니다.')]));
    if (held >= 0) this.fronts.querySelectorAll('select')[held]?.focus({ preventScroll: true });
  }
  private front(i: SpaceItem, board: SpaceBoard): HTMLElement {
    // 네 옆을 도면의 위 · 오른쪽 · 아래 · 왼쪽에: 도면에서 도는 차례로 놓고 위에 가장 가까운 것부터
    const turned = i.body.faces.map((f, k) => ({ k, a: Math.atan2(f.d[0], f.d[1]) })).sort((p, q) => p.a - q.a);
    const top = turned.reduce((m, x, n) => (Math.abs(x.a) < Math.abs(turned[m]!.a) - 1e-9 ? n : m), 0);
    const sides = ['도면의 위쪽', '도면의 오른쪽', '도면의 아래쪽', '도면의 왼쪽'].map((word, n) => [String(turned[(top + n) % 4]!.k), word] as const);
    const auto = i.front.by === 'picked' ? '고른 것을 지움' : i.front.side < 0 ? '앞을 모름' : '앱이 본 대로';
    const el = h('select', {}, h('option', { value: '-1' }, auto), ...sides.map(([v, word]) => h('option', { value: v }, word)));
    el.value = i.front.by === 'picked' ? String(i.front.side) : '-1';
    el.addEventListener('change', () => {
      const kept = this.to.front(i.id, Number(el.value));
      this.told.textContent = kept ? '' : uiText('고른 것을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
    });
    const no = board.lines.find((l) => l.of === i)?.no ?? '';
    return h('label', { class: 'field' }, data([no, i.floor?.name ?? '', i.name].filter(Boolean).join(' · ')), el, ...(i.front.side < 0 ? [] : [h('span', { class: 'sub' }, BY_WORDS[i.front.by!], ...(i.front.odd ? [' · ', '배치 축과 벽이 다름'] : []))]));
  }
}

/** 창을 연다 */
export function saveSpaces(app: BoardApp): void {
  const { index } = app;
  boardDialog(app, {
    title: '설비와 기구 앞에 비워 둘 자리',
    table: '비워 둘 자리',
    which: 'spaces',
    tail: 'clear-spaces',
    hint: '분전반이나 보일러나 세면기의 앞처럼 문을 열고 사람이 서서 일할 자리에 다른 것이 들어와 있는지 봅니다. 비워 둘 깊이와 폭과 높이는 넣은 규칙의 것이고, 숨기거나 격리한 것도 막는 것으로 봅니다. 앞을 모르는 것은 모른다고 하고 보지 않습니다. 파일에 빈 자리(Clearance)가 적혀 있으면 규칙이 없어도 봅니다. 어느 규정에 맞는지는 말하지 않습니다.',
    early: '형상을 다 만든 뒤에 비워 둘 자리를 볼 수 있습니다.',
    busy: '설비와 기구와 그 둘레를 보는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '비워 둘 자리 CSV를 저장했습니다.', dxf: '비워 둘 자리 DXF를 저장했습니다.', pdf: '비워 둘 자리 PDF를 저장했습니다.' },
    scaled: true,
    find: async (host, stopped, counted) => {
      const site = await counted.clearings(stopped);
      if (!site) return { why: MUTE };
      const set = structuredClone(counted.spaceSet ?? readSpaces());
      let now = await counted.spaces(stopped);
      let turn = 0;
      let board: SpaceBoard | null = null;
      // 규칙이 없어도 넣을 수 있게 칸은 남긴다
      const made = (): BoardMade => ((m) => {
        board = 'why' in m ? null : m.board;
        return 'why' in m ? { count: '', notes: [], empty: m.why, place: () => null as never, board: { width: () => 1, lay: function* () { yield; return null; }, csv: () => [] } } : m;
      })(spacesMade(now, index));
      const first = made();
      const panel: BoardMade['panel'] = (redo, close) => {
        const again = async (): Promise<void> => {
          const mine = ++turn;
          const found = await counted.spaces(() => stopped() || mine !== turn);
          if (!found || mine !== turn || stopped()) return;
          now = found;
          redo(made());
          desk.show(board);
        };
        const solve = (next: SpaceSet): void => {
          counted.spaceSet = next;
          void again();
        };
        const build = (): SpaceDesk => new SpaceDesk(set, index.lengthUnit, {
          file: app.name,
          solve,
          front: (id, side) => {
            const kept = counted.spaceFronts?.set(id, side) ?? false;
            void again();
            return kept;
          },
          take: app.chosen && (async () => {
            const { picked } = app.chosen!();
            const book = await openPicks(host, [...site.facts.keys()]);
            let kept = true;
            for (const id of [...book.picked.keys()]) kept = book.set(id, undefined) && kept;
            for (const id of picked) if (site.facts.has(id)) kept = book.set(id, true) && kept;
            counted.spaceItems = new Set([...book.picked].flatMap(([id, on]) => (on ? [id] : [])));
            void again();
            const n = counted.spaceItems.size;
            if (!n) return '화면에서 고른 것이 없어 기억해 둔 것을 지웠습니다.';
            return kept ? `고른 것 ${fmtCount(n)}개를 기억했습니다. 규칙에 [고른 것]으로 적으면 봅니다.` : `고른 것 ${fmtCount(n)}개를 이 창을 닫을 때까지 기억합니다. 이 브라우저에는 저장하지 못했습니다.`;
          }),
          show: app.show && app.route && ((lines) => {
            const edges = board!.edges(lines);
            const [l] = lines;
            const label = lines.length === 1 ? [titleOf(l!), board!.way(l!), board!.told(l!)].join(' · ') : uiText(`자리 ${fmtCount(lines.length)}곳`);
            close();
            // 휴대폰에서 이슈로 보낸 뒤에는 이슈 탭이 모형을 덮고 있다(122차)
            if (app.stage) widen(app.stage);
            app.show!([...new Set(lines.flatMap((x) => board!.near(x)))]);
            if (edges) app.route!({ label, words: ['비워 둘 자리:', '자리 지우기'], line: { id: 'way', positions: edges.positions, origin: edges.origin, color: [0.25, 0.25, 0.28, 1], fit: false }, faces: board!.boxes(lines) });
          }),
          issue: app.issues && (async () => {
            if (!board) return '';
            const ids = [...new Set(board.lines.filter(doubtful).map(board.owner))].filter(Boolean);
            const got = ids.length ? await host.client.query<string[]>({ q: 'guids', ids: Uint32Array.from(ids) }) : [];
            const list = spaceIssues(board, new Map(ids.map((id, i) => [id, got[i] ?? ''])), index.shift);
            if (!list.length) return '이슈로 보낼 것이 없습니다.';
            const n = await app.issues!(list, '');
            return n ? `${fmtCount(n)}건을 새 이슈로 적었습니다. 「이슈」 탭에서 BCF 파일로 저장하세요.` : '모두 이미 이슈로 적혀 있습니다.';
          }),
        });
        let desk = build();
        const fresh = (): HTMLElement => ((desk = build()).show(board), desk.el);
        desk.show(board);
        return withRules(desk.el, { kind: 'space', set, toMetre: index.lengthUnit.toMetre, counted, fresh, solve });
      };
      return { ...first, panel };
    },
  });
}
