/**
 * 「설비를 꺼내 갈 길(PDF·DXF·CSV·XLSX)」의 창(123차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 모으고 셈하는 것은 movejobs.ts, 표와 그림은 movesheet.ts, 넣은 값은 movebook.ts.
 * 무엇을 옮길지와 여유와 끄는 높이를 넣고 나갈 데를 골라야 셈한다. 줄을 누르면 그 층의 평면에서 길과 빠듯한 데를 보고, 못 나가는 것을 이슈(BCF)로 보낼 수 있다. 값이 바뀌어도 형상을 다시 읽지 않는다
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import type { NewIssue } from './bcfview';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import type { Counted } from './cutjobs';
import { data, h } from './dom';
import { fmtCount, fmtNum, readNumber } from './format';
import { placeBoard } from './joinerydlg';
import { LOSS_PEN } from './losssheet';
import { keepMoves, MOVE_DOORS, MOVE_NEEDS, MOVE_PICKS, MOVE_SPAN, type MoveKey, type MoveLack, type MoveSet, type MoveTick, readMoves, rulesIn, rulesText } from './movebook';
import type { MovesFound, MoveSite } from './movejobs';
import { MoveBoard, type MoveLine, STATE_WORDS } from './movesheet';
import { widen } from './planbar';
import { fileOf } from './plancut';
import { uiText } from './screen';
import { Sheet } from './sheet';
import { ExitBook } from './walkbook';
import { ratioOf } from './wheelbook';

const MUTE = '해석 기능이 멈춰 설비와 문과 바닥을 묻지 못했습니다. 꺼내 갈 길을 찾을 수 없습니다.';
const BLANK = '무엇을 옮길지 적지 않아 아무것도 보지 않았습니다. 보일러처럼 이름에 든 말을 넣어 주세요.';
const NOBODY = '적은 말에 맞는 설비가 없어 아무것도 보지 않았습니다. 이름 · 형식 · 종류 · 클래스에 든 말로 넣어 주세요.';
const ASK = '여유와 끄는 높이와 턱과 물매와 문에서 뺄 값을 넣으면 셈합니다. 앱은 이 값들을 정하지 않습니다.';
const GATE = '나갈 문이나 나갈 방을 고르면 셈합니다.';
const LACKS: Readonly<Record<MoveLack, string>> = { cells: '무엇을 | 길이 | 폭 | 높이 꼴로 넣어 주세요', what: '무엇을 옮길지 넣어 주세요', size: '크기는 50 mm에서 30 m까지의 수로 넣거나 비워 주세요', twice: '같은 말이 앞에 있습니다' };

/** 셈한 뒤에 할 말들 */
export function moveText(board: MoveBoard): string[] {
  const { counts: c, found } = board;
  const n = fmtCount;
  const idle = (found.set.rules ?? []).flatMap((r, i) => (found.counts[i] ? [] : [r.what]));
  return [
    ...(c.no ? [`못 나가는 설비가 ${n(c.no)}개 있습니다. 막는 데와 떼면 나가는 것을 표에 적었습니다.`] : []),
    ...(c.tight ? [`넣은 여유를 두고는 못 나가고 여유 없이만 나가는 설비가 ${n(c.tight)}개 있습니다.`] : []),
    ...(c.unknown ? [`모르는 설비가 ${n(c.unknown)}개 있습니다. 까닭을 비고에 적었습니다.`] : []),
    ...(found.mutes.length ? ['칸의 안 치수가 다 적히지 않아 쓰지 않은 엘리베이터가 있습니다.'] : []),
    ...(idle.length ? [`걸린 설비가 없는 줄이 ${n(idle.length)}줄 있습니다: ${idle.join(' / ')}`] : []),
    ...(found.site.mute.length ? [`해석 기능이 멈춰 묻지 못한 겹친 파일: ${found.site.mute.join(' · ')}`] : []),
  ];
}
type Moves = BoardMade & { board: MoveBoard };
/** 셈한 것에서 표를. 만들 것이 없으면 그 까닭 */
export function movesMade(found: MovesFound | null, index: Pick<ModelIndexData, 'lengthUnit' | 'shift'>): Moves | { why: string } {
  if (!found) return { why: MUTE };
  if (!found.set.rules?.length) return { why: BLANK };
  if (!found.items.length) return { why: NOBODY };
  if (!found.rows) return { why: MOVE_NEEDS.some((k) => found.set[k] === undefined) ? ASK : GATE };
  const unit = index.lengthUnit;
  const board = new MoveBoard(found, unit);
  board.shift = [index.shift[0]!, index.shift[1]!, index.shift[2] ?? 0];
  const feet = Sheet.feet(unit.toMetre);
  return {
    board, pen: LOSS_PEN, count: `설비 ${fmtCount(board.counts.items)}개 가운데 ${fmtCount(board.counts.out)}개가 넣은 여유를 두고 나갑니다.`,
    notes: moveText(board), place: (type, ask) => placeBoard(board, type, ask, feet, feet ? [48, 192, 96] : [50, 200, 100]),
  };
}
/** 도면 묶음에 넣을 표 */
export const moveBound = async (counted: Counted, index: Pick<ModelIndexData, 'lengthUnit' | 'shift'>, stopped: () => boolean): Promise<Moves | { why: string }> => movesMade(await counted.moves(stopped), index);

const titleOf = (l: MoveLine): string => [l.no, l.of.floor?.name ?? '', l.of.name].filter(Boolean).join(' · ');
/** 넣은 여유를 두고 나간다고 하지 못한 설비마다의 이슈 */
export const moveIssues = (board: MoveBoard, guids: ReadonlyMap<ExpressId, string>, shift: readonly number[]): NewIssue[] =>
  board.lines.filter((l) => l.state !== 'out').map((l) => {
    const guid = guids.get(board.owner(l)) ?? '';
    return {
      title: [uiText('설비를 꺼내 갈 길'), uiText(STATE_WORDS[l.state]), l.of.name, l.of.floor?.name ?? ''].filter(Boolean).join(' · '),
      description: [board.line(l), guid ? `GlobalId ${guid}` : ''].filter(Boolean).join('\n'), guid,
      box: board.bounds(l).map((v, i) => v + (i < 3 ? -0.2 : 0.2) + (shift[i % 3] ?? 0)), image: null,
    };
  });

interface Tools {
  solve(set: MoveSet): void;
  take?: (() => Promise<string>) | undefined;
  show?: ((l: MoveLine) => void) | undefined;
  issue?: (() => Promise<string>) | undefined;
}
/** 값을 넣고 나갈 데를 고르는 칸들과, 설비마다의 결과 */
class MoveDesk {
  readonly el = h('div', {});
  private readonly told = h('p', { class: 'note', role: 'status' });
  private readonly lines = h('div', { class: 'leaf-list walk-list' });
  private readonly list: HTMLElement;
  private was: string;
  constructor(private readonly set: MoveSet, private readonly unit: ModelIndexData['lengthUnit'], { wheel, holes }: MoveSite, private readonly book: ExitBook, private readonly to: Tools) {
    const k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1;
    const inches = Sheet.feet(unit.toMetre);
    const [name, small] = inches ? (['in', 0.0254] as const) : (['mm', 1e-3] as const);
    const u = uiText;
    const rules = h('textarea', { rows: 3, spellcheck: 'false', autocomplete: 'off', class: 'dew-rooms', 'aria-describedby': 'move-rules' });
    const eg = inches ? u('보일러 | 55 | 32 | 59') : u('보일러 | 1400 | 800 | 1500');
    rules.placeholder = eg;
    rules.value = this.was = rulesText(set.rules, small, u);
    rules.addEventListener('change', () => {
      if (rules.value === this.was) return;
      const got = rulesIn(rules.value, small);
      const bad = !Array.isArray(got);
      bad ? rules.setAttribute('aria-invalid', 'true') : rules.removeAttribute('aria-invalid');
      if (bad) return void this.told.replaceChildren(data(`${u('읽지 못한 줄')} ${fmtCount(got.line)}: ${u(LACKS[got.why])}`));
      if (got.length) set.rules = got;
      else delete set.rules;
      this.was = rules.value;
      this.keep();
    });
    const wait = (b: HTMLButtonElement, run: () => Promise<string>, lost: string): void => {
      b.disabled = true;
      void run().catch(() => lost).then((s) => {
        this.told.replaceChildren(h('span', {}, s));
        b.disabled = false;
      });
    };
    const button = (label: string, run: () => Promise<string>, lost: string): HTMLButtonElement => {
      const b = h('button', { type: 'button', class: 'mini' }, label);
      b.addEventListener('click', () => wait(b, run, lost));
      return b;
    };
    const doors = [...wheel.doors].sort((a, b) => Number(b.outer) - Number(a.outer) || (a.floor?.z ?? 0) - (b.floor?.z ?? 0) || a.mark.localeCompare(b.mark, undefined, { numeric: true }));
    this.list = h('details', { class: 'groups', open: '' }, h('summary', {}, '설비마다의 결과'), ...(to.show ? [h('p', { class: 'hint' }, '줄을 누르면 이 창을 닫고 그 층의 평면에서 길과 도는 자리의 몸과 빠듯한 데를 보입니다.')] : []), this.lines, h('div', { class: 'acts' }, ...(to.issue ? [button('못 나가는 것을 이슈로 보내기', to.issue, '이슈로 보내지 못했습니다.')] : [])));
    this.el.append(
      h('details', { class: 'groups', open: '' }, h('summary', {}, '꺼낼 설비와 옮길 크기'),
        h('p', { class: 'hint', id: 'move-rules' }, `한 줄에 「무엇을 | 길이 | 폭 | 높이」를 넣으세요(${eg}). 무엇을에는 이름 · 형식 · 종류 · 클래스에 든 말이고 쉼표로 여럿을 적습니다. [고른 것]은 화면에서 고른 것입니다. 크기는 떼어 낼 것을 떼어 낸 옮길 크기이고, 비우면 그려진 것을 두른 가장 작은 네모와 높이입니다. 길이는 ${name}입니다.`),
        h('label', { class: 'field tall' }, h('span', {}, '꺼낼 설비'), rules), ...(to.take ? [h('div', { class: 'acts' }, button('화면에서 고른 것 기억', to.take, '고른 것을 기억하지 못했습니다.'))] : [])),
      h('details', { class: 'groups', open: '' }, h('summary', {}, '여유와 넘을 수 있는 것'),
        h('p', { class: 'hint' }, '옮기는 쪽에 물어 넣으세요. 끄는 높이는 바퀴판이나 굴림대의 높이이고, 문에서 뺄 값은 문틀과 연 문짝이 차지하는 만큼입니다. 없으면 0을 넣으세요. 값은 이 브라우저에만 저장하고, 다른 파일에서도 씁니다.'),
        h('div', { class: 'mold-list' }, this.field('gap', '사방의 여유', k), this.field('lift', '끄는 높이', k), this.field('step', '넘을 수 있는 턱', k), this.field('slope', '가장 가파른 물매', 0.01), this.field('less', '문의 폭에서 뺄 값', k), this.field('drop', '문의 높이에서 뺄 값', k)),
        ...([['lay', '눕히거나 세워도 되는 것으로 보기'], ['pair', '두 짝 문은 두 짝을 다 연 폭으로 보기'], ['furniture', '가구도 막는 것으로 보기']] as const).map(([key, label]) => h('div', {}, this.tick(key, label)))),
      h('details', { class: 'groups', open: '' }, h('summary', {}, '떼어도 되는 것'),
        h('p', { class: 'hint' }, '못 나갈 때 무엇 하나를 떼면 나가는지 봅니다. 이름 · 형식 · 종류 · 클래스에 든 말을 쉼표로 적으세요. 비우면 보지 않습니다.'),
        this.words('off', '떼어도 되는 것의 이름에 든 말', '칸막이, 유리벽'), h('div', {}, this.tick('leaf', '문짝과 문틀을 떼어도 됨'))),
      h('details', { class: 'groups', open: '' }, h('summary', {}, '나갈 데'),
        h('p', { class: 'hint' }, '밖으로 나가는 문이나 개구부를 고르세요. 바깥 문이라고 적힌 것이 앞에 있습니다. 고른 것은 이 기기의 이 브라우저에만 저장하고, 같은 파일을 다시 열면 되살립니다.'),
        h('div', { class: 'leaf-list walk-list' }, ...[...doors.map((d) => ({ ...d, words: [d.floor?.name ?? '', d.mark, d.name] })), ...holes.map((x) => ({ ...x, outer: false, words: [x.floor?.name ?? '', u('개구부'), x.name] }))].map((d) => this.pick(d.id, d.words.filter(Boolean).join(' · '), [d.outer ? u('바깥 문') : '', `${u('폭')} ${fmtNum(Number((d.wide / k).toFixed(3)))} ${unit.name}`].filter(Boolean).join(' · ')))),
        this.words('rooms', '나갈 방의 번호나 이름에 든 말', '하역장')),
      ...(wheel.lifts.length ? [h('details', { class: 'groups', open: '' }, h('summary', {}, '타는 엘리베이터'), h('p', { class: 'hint' }, '칸의 안 치수(폭 · 깊이 · 높이)가 파일에 다 적힌 것만 씁니다. 고르지 않으면 층은 경사로로만 건넙니다.'), h('div', { class: 'leaf-list walk-list' }, ...wheel.lifts.map((l) => this.pick(l.id, l.name || `#${l.id}`, ''))))] : []),
      this.told,
      this.list,
    );
    this.show(null);
  }
  /** 셈한 표를 보인다 */
  show(board: MoveBoard | null): void {
    this.list.hidden = !board;
    this.lines.replaceChildren(...(board?.lines ?? []).map((l) => {
      const el = h('button', { type: 'button', class: 'walk-row', ...(this.to.show ? {} : { disabled: true }) }, data(titleOf(l)), h('span', {}, uiText(STATE_WORDS[l.state])), h('span', { class: 'sub', translate: 'no' }, board!.line(l)));
      el.addEventListener('click', () => this.to.show?.(l));
      return el;
    }));
  }
  private keep(): void {
    this.told.textContent = keepMoves(this.set) ? '' : uiText('값을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
    this.to.solve(structuredClone(this.set));
  }
  private pick(id: ExpressId, name: string, sub: string): HTMLElement {
    const el = h('input', { type: 'checkbox' });
    el.checked = !!this.book.picked.get(id);
    el.addEventListener('change', () => {
      this.told.textContent = this.book.set(id, el.checked || undefined) ? '' : uiText('켜고 끈 것을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
      this.to.solve(structuredClone(this.set));
    });
    return h('label', { class: 'inline' }, el, data(name), ...(sub ? [' ', h('span', { class: 'sub', translate: 'no' }, sub)] : []));
  }
  private tick(key: MoveTick, label: string): HTMLElement {
    const el = h('input', { type: 'checkbox' });
    el.checked = !!this.set[key];
    el.addEventListener('change', () => {
      if (el.checked) this.set[key] = true;
      else delete this.set[key];
      this.keep();
    });
    return h('label', { class: 'inline' }, el, h('span', {}, label));
  }
  /** 칸을 마치면 부르는 것. Enter는 창의 저장이 아니라 이 칸을 마치는 것이다 */
  private ends(el: HTMLInputElement, done: () => void): void {
    el.addEventListener('change', done);
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      done();
    });
  }
  private words(key: 'off' | 'rooms', label: string, eg: string): HTMLElement {
    const el = h('input', { type: 'text', autocomplete: 'off', value: this.set[key] ?? '', placeholder: uiText(eg) });
    let old = el.value.trim();
    this.ends(el, () => {
      const v = el.value.trim();
      if (v === old) return;
      old = v;
      if (v) this.set[key] = v;
      else delete this.set[key];
      this.keep();
    });
    return h('label', { class: 'field' }, h('span', {}, label), el);
  }
  /** 수 칸. 물매는 백분율이나 1/12 · 1:12. 비우면 넣지 않은 것이다 */
  private field(key: MoveKey, label: string, k: number): HTMLElement {
    const { set } = this;
    const unit = key === 'slope' ? '%' : this.unit.name;
    const el = h('input', { type: 'text', inputmode: key === 'slope' ? 'text' : 'decimal', autocomplete: 'off', placeholder: key === 'slope' ? '8.33 · 1/12' : '', value: set[key] === undefined ? '' : String(Number((set[key]! / k).toFixed(key === 'slope' ? 3 : 4))) });
    this.ends(el, () => {
      const none = !el.value.trim();
      const ratio = key === 'slope' ? ratioOf(el.value) : undefined;
      const { v, note } = none ? { v: undefined, note: '' } : ratio !== undefined ? { v: ratio * 100, note: '' } : readNumber(el.value, unit);
      const m = v === undefined ? undefined : Number((v * k).toPrecision(12));
      const [least, most] = MOVE_SPAN[key];
      const bad = none ? '' : m === undefined ? (note ?? '수로 넣어 주세요') : m >= least - 1e-9 && m <= most + 1e-9 ? '' : `${fmtNum(Number((least / k).toPrecision(4)))} ~ ${fmtNum(Number((most / k).toPrecision(4)))} ${unit} 안이어야 합니다`;
      this.told.textContent = uiText(bad || (note ?? ''));
      bad ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid');
      if (bad || m === set[key]) return;
      if (m === undefined) delete set[key];
      else set[key] = m;
      this.keep();
    });
    return h('label', { class: 'field' }, h('span', {}, label), h('span', { class: 'limit' }, el, data(unit)));
  }
}

/** 창을 연다 */
export function saveMoves(app: BoardApp): void {
  const { index } = app;
  boardDialog(app, {
    title: '설비를 꺼내 갈 길',
    table: '설비를 꺼내 갈 길',
    which: 'moves',
    tail: 'move-out',
    hint: '보일러나 공조기나 변압기를 통째로 갈 때, 놓인 자리에서 고른 문까지 끌어낼 길이 있는지 봅니다. 문의 폭과 높이, 복도의 모퉁이, 보와 배관의 밑, 턱을 형상에서 재어 가장 빠듯한 데와 남거나 모자란 만큼을 내고, 못 나가면 무엇 하나를 떼면 나가는지 봅니다. 숨기거나 격리한 것도 막는 것으로 봅니다. 바닥이 무게를 견디는지와 들어 올려 넘기는 것은 보지 않습니다.',
    early: '형상을 다 만든 뒤에 설비를 꺼내 갈 길을 찾을 수 있습니다.',
    busy: '설비와 문과 막는 것을 모아 꺼내 갈 길을 찾는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '설비를 꺼내 갈 길 CSV를 저장했습니다.', dxf: '설비를 꺼내 갈 길 DXF를 저장했습니다.', pdf: '설비를 꺼내 갈 길 PDF를 저장했습니다.' },
    scaled: true,
    find: async (host, stopped, counted) => {
      const site = await counted.movable(stopped);
      if (!site) return { why: MUTE };
      const book = await ExitBook.open(host, [...site.wheel.doors, ...site.holes, ...site.wheel.lifts].map((x) => x.id), MOVE_DOORS);
      counted.movePicks = book.picked;
      let now = await counted.moves(stopped);
      if (!now) return { why: MUTE };
      const set = structuredClone(counted.moveSet ?? readMoves());
      const storeys = new Set(index.storeys.map((s) => s.id));
      let turn = 0;
      let board: MoveBoard | null = null;
      // 셈하지 못해도 값을 고쳐 볼 수 있게 칸은 남긴다
      const made = (): BoardMade => ((m) => {
        board = 'why' in m ? null : m.board;
        return 'why' in m ? { count: '', notes: [], empty: m.why, place: () => null as never, board: { width: () => 1, lay: function* () { yield; return null; }, csv: () => [] } } : m;
      })(movesMade(now, index));
      const first = made();
      const panel: BoardMade['panel'] = (redo, close) => {
        const again = async (): Promise<void> => {
          const mine = ++turn;
          const found = await counted.moves(() => stopped() || mine !== turn);
          if (!found || mine !== turn || stopped()) return;
          now = found;
          redo(made());
          desk.show(board);
        };
        const desk: MoveDesk = new MoveDesk(set, index.lengthUnit, site, book, {
          solve: (next) => {
            counted.moveSet = next;
            void again();
          },
          take: app.chosen && (async () => {
            const { picked } = app.chosen!();
            const own = await ExitBook.open(host, [...site.space.facts.keys()], MOVE_PICKS);
            let kept = true;
            for (const id of [...own.picked.keys()]) kept = own.set(id, undefined) && kept;
            for (const id of picked) if (site.space.facts.has(id)) kept = own.set(id, true) && kept;
            counted.moveItems = new Set([...own.picked].flatMap(([id, on]) => (on ? [id] : [])));
            void again();
            const n = counted.moveItems.size;
            if (!n) return '화면에서 고른 것이 없어 기억해 둔 것을 지웠습니다.';
            return kept ? `고른 것 ${fmtCount(n)}개를 기억했습니다. 꺼낼 설비에 [고른 것]으로 적으면 봅니다.` : `고른 것 ${fmtCount(n)}개를 이 창을 닫을 때까지 기억합니다. 이 브라우저에는 저장하지 못했습니다.`;
          }),
          show: app.route && ((l) => {
            const wires = board!.wires(l);
            const label = [titleOf(l), uiText(STATE_WORDS[l.state]), board!.line(l)].filter(Boolean).join(' · ');
            const own = Number(l.of.floor?.key);
            close();
            // 휴대폰에서 이슈로 보낸 뒤에는 이슈 탭이 모형을 덮고 있다(122차)
            if (app.stage) widen(app.stage);
            if (wires) app.route!({ ...(storeys.has(own) ? { storey: own } : {}), label, words: ['설비를 꺼내 갈 길:', '길 지우기'], line: { id: 'way', positions: wires.positions, origin: wires.origin!, color: l.state === 'out' ? [0.07, 0.55, 0.3, 1] : [0.8, 0.15, 0.1, 1], width: 3, fit: false } });
          }),
          issue: app.issues && (async () => {
            if (!board) return '';
            const ids = [...new Set(board.lines.filter((l) => l.state !== 'out').map(board.owner))].filter((id) => id && !fileOf(id));
            const got = ids.length ? await host.client.query<string[]>({ q: 'guids', ids: Uint32Array.from(ids) }) : [];
            const list = moveIssues(board, new Map(ids.map((id, i) => [id, got[i] ?? ''])), index.shift);
            if (!list.length) return '이슈로 보낼 것이 없습니다.';
            const n = await app.issues!(list, '');
            return n ? `${fmtCount(n)}건을 새 이슈로 적었습니다. 「이슈」 탭에서 BCF 파일로 저장하세요.` : '모두 이미 이슈로 적혀 있습니다.';
          }),
        });
        desk.show(board);
        return desk.el;
      };
      return { ...first, panel };
    },
  });
}
