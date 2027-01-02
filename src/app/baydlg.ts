/**
 * 「주차 칸마다 댈 수 있는지(PDF·DXF·CSV·XLSX)」의 창(136차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 차의 값을 넣는 칸은 cardesk.ts, 모으고 셈하는 것은 bayjobs.ts, 표와 그림은 baysheet.ts
 *
 * - 창을 먼저 열고 칸마다 찾는다: 칸이 많으면 오래 걸리므로 몇 개를 보았는지 말하고, 멈출 수 있다. 값을 바꾸면 하던 것을 그만두고 다시 찾는다
 * - 평면에서 칸을 누르면 대는 길을 차례로 그린다: 들어오는 줄, 움직임마다의 번호와 차의 자리
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import { BAY_RANGE, type BayBad, type BayNumber, type BayRow, bayRows, type BaySet, bayText, hasCar, keepBays, MOVES, readBays } from './baybook';
import type { BayState } from './bayfind';
import { type Bay, type BaysFound, type BaySite, stateOf } from './bayjobs';
import { BAY_LACKS, BAY_NUMBERS, BAY_STATES, BAY_WORDS, BayBoard } from './baysheet';
import type { NewIssue } from './bcfview';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import { CarDesk } from './cardesk';
import type { Counted } from './cutjobs';
import { data, h } from './dom';
import { type DriveSet, keepDrives, readDrives } from './drivebook';
import { ODD_WORDS } from './drivesheet';
import { type FloorPlan, floorPlan } from './floorplan';
import { fmtCount } from './format';
import type { JoineryFloor } from './joinery';
import { placeBoard } from './joinerydlg';
import { LOSS_PEN } from './losssheet';
import { loopsIn } from './planarea';
import { widen } from './planbar';
import { fileOf } from './plancut';
import { num, type P2, PlanView, svg } from './planview';
import { type PourUnit, pourUnit } from './pourbook';
import { uiText } from './screen';
import { Sheet } from './sheet';
import './pourpad.css';

const MUTE = '해석 기능이 멈춰 벽과 문과 바닥을 묻지 못했습니다. 주차 칸을 볼 수 없습니다.';
const NONE = '주차 칸을 찾지 못했습니다. 칸으로 볼 방의 이름에 든 말을 넣거나, 칸의 줄을 넣어 주세요.';
const WAIT = '칸마다 대는 길을 찾는 중입니다. 다 찾으면 저장할 수 있습니다.';
const HALTED = '찾기를 멈췄습니다. 「다시 찾기」를 누르거나 값을 바꾸면 처음부터 다시 찾습니다.';
const BAD_WORDS: Readonly<Record<BayBad, string>> = { cells: '칸의 수가 맞지 않습니다', name: '줄의 이름과 층을 넣어 주세요', number: '수를 확인해 주세요', twice: '같은 이름이 앞에 있습니다', size: '칸의 폭과 길이와 사이를 확인해 주세요', count: '칸의 수는 1 이상의 정수여야 합니다', lean: '칸의 각은 30° 이상이고 150° 이하여야 합니다' };

/** 셈한 뒤에 할 말들 */
export function bayTell(board: BayBoard): string[] {
  const { counts: c, found } = board;
  const n = fmtCount;
  return [
    ...(c.none ? [`정한 번수로는 대는 길을 찾지 못한 칸이 ${n(c.none)}개 있습니다. 댈 수 없다는 뜻은 아닙니다. 찾은 범위는 표에 적었습니다.`] : []),
    ...(c.tight ? [`댈 수 있지만 넣은 틈이 모자라는 칸이 ${n(c.tight)}개 있습니다.`] : []),
    ...(c.door ? [`댈 수 있지만 어느 쪽 문도 넣은 폭만큼 열 수 없는 칸이 ${n(c.door)}개 있습니다.`] : []),
    ...(c.small ? [`이 차보다 작은 칸이 ${n(c.small)}개 있습니다.`] : []),
    ...(c.unknown ? [`댈 수 있는지 모르는 칸이 ${n(c.unknown)}개 있습니다. 까닭을 비고에 적었습니다.`] : []),
    ...(found.large ? [`차 두 대가 들어가는 방 ${n(found.large)}개는 칸 하나가 아니라 셈하지 않았습니다. 칸을 나눠 그리거나 줄로 넣어 주세요.`] : []),
    ...(found.shapeless ? [`형상이 없는 칸 ${n(found.shapeless)}개는 셈하지 않았습니다.`] : []),
    ...(found.site.drive.mute.length ? [`해석 기능이 멈춰 묻지 못한 겹친 파일: ${found.site.drive.mute.join(' · ')}`] : []),
  ];
}
type Bays = BoardMade & { board: BayBoard };
/** 셈한 것에서 표를. 만들 것이 없으면 그 까닭 */
export function baysMade(found: BaysFound | null, index: Pick<ModelIndexData, 'lengthUnit'>): Bays | { why: string } {
  if (!found) return { why: MUTE };
  if (!found.bays.length) return { why: uiText(NONE) };
  if (found.missing.length) return { why: `${uiText('넣지 않은 값이 있어 셈하지 않았습니다:')} ${found.missing.map((k) => uiText(BAY_LACKS[k])).join(' · ')}` };
  if (found.odd) return { why: uiText(ODD_WORDS[found.odd]) };
  const board = new BayBoard(found, index.lengthUnit);
  const feet = Sheet.feet(index.lengthUnit.toMetre);
  return {
    board, pen: LOSS_PEN, count: `칸 ${fmtCount(board.bays.length)}개 가운데 ${fmtCount(board.counts.ok)}개에 넣은 틈을 두고 댈 수 있습니다.`,
    notes: bayTell(board), place: (type, ask) => placeBoard(board, type, ask, feet, feet ? [48, 384, 96] : [50, 400, 100]),
  };
}
/** 도면 묶음에 넣을 표 */
export const bayBound = async (counted: Counted, index: Pick<ModelIndexData, 'lengthUnit'>, stopped: () => boolean): Promise<Bays | { why: string }> => baysMade(await counted.bays(stopped), index);

/** 넣은 틈을 두고 댈 수 있다고 하지 못한 칸마다의 이슈 */
export const bayIssues = (board: BayBoard, guids: ReadonlyMap<ExpressId, string>): NewIssue[] =>
  board.bays.filter((b) => stateOf(b) !== 'ok').map((b) => {
    const guid = (b.id !== undefined && guids.get(b.id)) || '';
    const { shift } = board.found.site.drive;
    const at = (k: 0 | 1, f: (a: number, b: number) => number): number => b.ring.reduce((m, p) => f(m, p[k]), b.ring[0]![k]) + shift[k];
    return {
      title: [uiText('주차 칸'), b.name, board.state(b)].join(' · '), description: [b.floor?.name ?? '', board.line(b), guid ? `GlobalId ${guid}` : ''].filter(Boolean).join('\n'), guid,
      box: [at(0, Math.min), at(1, Math.min), b.z + shift[2], at(0, Math.max), at(1, Math.max), b.z + shift[2] + (board.found.car?.high ?? 2)], image: null,
    };
  });

interface Tools {
  site: BaySite;
  plan(floor: JoineryFloor): Promise<FloorPlan | null>;
  solve(): void;
  halt(): void;
  show?: ((b: Bay) => void) | undefined;
  issue?: (() => Promise<string>) | undefined;
}
const WORST: readonly BayState[] = ['none', 'small', 'unknown', 'door', 'tight', 'ok'];
/** 값을 넣는 칸들과 층의 평면과 칸마다의 결과 */
class BayDesk extends CarDesk {
  private readonly view = new PlanView('주차 칸과 대는 길의 평면');
  private readonly level = h('select', {});
  private readonly ground = svg('g');
  private readonly cells = svg('g');
  private readonly path = svg('g');
  private readonly marks = svg('g');
  private readonly told_ = h('p', { class: 'hint', role: 'status' });
  private readonly shown: HTMLButtonElement;
  private readonly lines = h('div', { class: 'leaf-list walk-list' });
  private readonly list: HTMLElement;
  private readonly pace = h('p', { class: 'note', role: 'status' });
  private readonly stop = h('button', { type: 'button', class: 'mini' }, '멈추기');
  private readonly rowsField: { el: HTMLElement; write(text: string): void };
  private readonly place = h('button', { type: 'button', class: 'mini', 'aria-pressed': 'false' }, '평면에 칸의 줄 놓기');
  private board: BayBoard | null = null;
  private bays: readonly Bay[] = [];
  private picked: Bay | null = null;
  private drawn: JoineryFloor | null = null;
  private running = false;
  /** 줄을 놓는 중이면 첫 점(아직 없으면 null) */
  private laying: { from: P2 | null } | null = null;
  private cross: P2 | null = null;
  /** 놓을 칸의 폭과 길이 */
  private size: { wide?: number; long?: number } = {};
  constructor(private readonly set: BaySet, car: DriveSet, unit: PourUnit, private readonly to: Tools) {
    super(car, unit);
    const u = uiText;
    const last = set.rows?.at(-1);
    if (last) this.size = { wide: last.wide, long: last.long };
    const put = (list: BayRow[]): void => {
      if (list.length) set.rows = list;
      else delete set.rows;
    };
    this.rowsField = this.rows<BayRow>({
      label: `${u('칸의 줄')} (${unit.long})`, rows: 2, help: 'bay-rows', hint: unit.m !== 1 ? 'A | B1 | 0 | 0 | 0 | 8.5 | 18 | 10' : 'A | B1 | 0 | 0 | 0 | 2.5 | 5 | 10', value: bayText(set.rows, unit.m),
      read: (text) => ((got) => (Array.isArray(got) ? got : { line: got.line, why: BAD_WORDS[got.why] }))(bayRows(text, unit.m)), put,
    });
    const choice = (label: string, options: readonly (readonly [string, string])[], value: string, run: (v: string) => void): HTMLElement => {
      const el = h('select', {}, ...options.map(([v, text]) => h('option', { value: v }, text)));
      el.value = value;
      el.addEventListener('change', () => {
        run(el.value);
        this.keep();
      });
      return h('label', { class: 'field' }, h('span', {}, label), el);
    };
    const number = (key: BayNumber): HTMLElement => this.number(BAY_NUMBERS[key], set[key], [this.small.m, this.small.name], BAY_RANGE[key], (v) => {
      if (v === undefined) delete set[key];
      else set[key] = v;
    });
    // 놓을 칸의 크기는 셈에 쓰는 값이 아니라 기억하지 않는다
    const size = (key: 'wide' | 'long', label: string): HTMLElement => {
      const el = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', value: this.size[key] === undefined ? '' : String(Number((this.size[key]! / unit.m).toFixed(3))) });
      el.addEventListener('input', () => {
        const v = Number(el.value.normalize('NFKC').replace(',', '.')) * unit.m;
        if (v >= 0.5 && v <= 60) this.size[key] = v;
        else delete this.size[key];
      });
      return h('label', { class: 'field' }, h('span', {}, label), h('span', { class: 'limit' }, el, data(unit.long)));
    };
    this.shown = h('button', { type: 'button', class: 'mini' }, '모형에서 보기');
    this.shown.addEventListener('click', () => this.picked && to.show?.(this.picked));
    this.stop.addEventListener('click', () => (this.running ? to.halt() : to.solve()));
    this.place.addEventListener('click', () => this.lay(!this.laying));
    this.view.el.append(hatches(), this.ground, this.cells, this.path, this.marks);
    this.view.onPick = (p) => this.pick(p);
    this.view.onView = () => this.mark();
    this.view.el.addEventListener('keydown', (e) => this.key(e));
    const { floors } = to.site.drive;
    this.level.append(...floors.map((f, i) => h('option', { value: String(i), translate: 'no' }, f.house ? `${f.house} ${f.name}` : f.name)));
    this.level.addEventListener('change', () => {
      this.picked = null;
      void this.load();
    });
    this.list = this.group('칸마다의 결과', '칸을 고르면 위의 평면에 대는 길을 차례로 그립니다.', true, this.lines, ...(to.issue ? [h('div', { class: 'acts' }, this.sender(to.issue))] : []));
    this.el.append(
      ...this.measures(false, !hasCar(car)),
      this.group('주차 칸', '정해진 형이 PARKING인 방을 칸으로 봅니다. 다른 방은 이름에 든 말로 고릅니다.', true,
        this.text('칸으로 볼 방의 이름에 든 말', set.words ?? '', (v) => {
          if (v) set.words = v;
          else delete set.words;
          return '';
        }, u('주차, P-')),
        h('p', { class: 'hint', id: 'bay-rows' }, '칸이 그려져 있지 않으면 한 줄에 「이름 | 층 | X | Y | 줄의 각 | 폭 | 길이 | 수 | 사이 | 칸의 각」으로 넣으세요. X와 Y는 첫 칸이 시작하는 데이고, 줄이 가는 쪽을 보고 왼쪽에 칸이, 오른쪽에 차로가 있습니다. 사이를 비우면 칸을 붙여 놓고, 칸의 각을 비우면 직각입니다.'),
        this.rowsField.el, this.skip(u('주차한 차, 바퀴막이'))),
      this.group('대는 법', '문을 열 폭은 사람이 타고 내릴 만큼입니다. 보지 않으려면 0을 넣으세요. 핸들을 서서 돌린다고 보려면 가는 거리에 0을 넣으세요.', true, h('div', { class: 'mold-list' }, number('door'), number('wind')),
        choice('대는 쪽', [['', '뒤로 대기'], ['nose', '앞으로 대기']], set.nose ? 'nose' : '', (v) => void (v ? (set.nose = true) : delete set.nose)),
        choice('몇 번까지', [['1', '1'], ['2', '2'], ['3', '3']], String(set.moves ?? MOVES), (v) => void (set.moves = Number(v) as 1 | 2 | 3)),
        choice('다른 칸', [['', '같은 차가 서 있음'], ['empty', '비어 있음']], set.empty ? 'empty' : '', (v) => void (v ? (set.empty = true) : delete set.empty))),
      this.told, h('div', { class: 'acts' }, this.pace, this.stop),
      this.group('평면', '', true, h('label', { class: 'field' }, h('span', {}, '층'), this.level), h('div', {}, this.view.el), legend(), this.told_,
        h('div', { class: 'acts' }, ...(to.show ? [this.shown] : []), this.place), h('div', { class: 'mold-list' }, size('wide', '놓을 칸의 폭'), size('long', '놓을 칸의 길이')), this.view.tools),
      this.list,
    );
    this.show(null, []);
  }
  protected save(): boolean {
    const kept = [keepBays(this.set), keepDrives(this.car)].every(Boolean);
    this.to.solve();
    return kept;
  }
  /** 몇 개를 보았는지. 끝났거나 멈췄으면 그 말 */
  progress(running: boolean, text: string): void {
    this.running = running;
    this.pace.textContent = uiText(text);
    this.stop.textContent = running ? '멈추기' : '다시 찾기';
    this.stop.parentElement?.toggleAttribute('hidden', !text);
  }
  /** 결과를. board가 없으면 칸만 */
  show(board: BayBoard | null, bays: readonly Bay[]): void {
    const was = this.picked;
    [this.board, this.bays] = [board, bays];
    this.picked = (was && bays.find((b) => b.name === was.name && b.floor?.key === was.floor?.key)) ?? null;
    this.list.hidden = !board;
    const order = board ? [...bays].sort((a, b) => WORST.indexOf(stateOf(a)) - WORST.indexOf(stateOf(b))) : [];
    this.lines.replaceChildren(...order.map((b) => {
      const el = h('button', { type: 'button', class: 'walk-row' }, data(b.name), h('span', {}, board!.state(b)), h('span', { class: 'sub', translate: 'no' }, board!.line(b)));
      el.addEventListener('click', () => {
        this.choose(b);
        this.view.el.scrollIntoView?.({ block: 'nearest' });
      });
      return el;
    }));
    const { floors } = this.to.site.drive;
    // 처음에는 칸이 있는 층을 보인다
    if (!this.drawn) this.level.value = String(Math.max(0, floors.findIndex((f) => bays.some((b) => b.floor?.key === f.key))));
    void this.load();
  }
  private get floor(): JoineryFloor | null {
    return this.to.site.drive.floors[Number(this.level.value) || 0] ?? null;
  }
  private here(): Bay[] {
    return this.bays.filter((b) => b.floor?.key === this.floor?.key);
  }
  private choose(b: Bay | null): void {
    this.picked = b;
    const i = b ? this.to.site.drive.floors.findIndex((f) => f.key === b.floor?.key) : -1;
    if (i >= 0 && this.level.value !== String(i)) {
      this.level.value = String(i);
      return void this.load();
    }
    this.paint();
  }
  private async load(): Promise<void> {
    const { floor } = this;
    if (!floor) return this.paint();
    const got = await this.to.plan(floor);
    if (!got || this.floor !== floor) return;
    if (this.drawn !== floor) {
      this.drawn = floor;
      // 칸이 있으면 칸 둘레를, 없으면 온 층을 담는다
      const own = this.here().flatMap((b) => b.ring);
      this.view.frame([...got.rim, ...got.walls], got.turn);
      if (own.length) this.view.aim(own, 4);
      const ring = (segs: readonly number[]): string => loopsIn(segs).map((p) => this.view.path(p, true)).join('');
      this.ground.replaceChildren(svg('path', { d: ring(got.rim), class: 'rim thin' }), svg('path', { d: ring(got.walls), class: 'drive-wall thin', 'fill-rule': 'evenodd' }));
    }
    this.paint();
  }
  private paint(): void {
    const { view, board, picked } = this;
    this.cells.replaceChildren(...this.here().map((b) => svg('path', { d: view.path(b.ring.flat(), true), class: `bay bay-${board ? stateOf(b) : 'idle'} thin${b === picked ? ' on' : ''}` })));
    const trips = board && picked && picked.floor?.key === this.floor?.key ? board.trips(picked) : [];
    this.path.replaceChildren(...trips.flatMap((t, i) => {
      const n = Math.max(1, Math.ceil(t.long / 0.2));
      const poses = Array.from({ length: n + 1 }, (_, k) => t.pose((t.long * k) / n));
      const car = (k: number, cls: string): SVGElement => svg('path', { d: view.path(board!.corners(poses[k]!).flat(), true), class: `${cls} thin` });
      return [
        ...poses.flatMap((_, k) => (i && k % 3 === 0 && k && k < n ? [car(k, 'bay-sweep')] : [])),
        svg('path', { d: view.path(poses.flatMap((p) => p.rear)), class: `${i ? (t.move.way > 0 ? 'drive-way' : 'bay-back') : 'drive-rear dash'} thin` }),
        ...(i ? [] : [car(0, 'drive-car dash')]), car(n, i === trips.length - 1 ? 'bay-end' : 'drive-car'),
      ];
    }));
    this.shown.disabled = !trips.length;
    this.mark();
  }
  /** 번호와 십자와 지금 무엇을 보고 있는지의 말 */
  private mark(): void {
    const { view, board, picked } = this;
    const u = view.px;
    const size = 11 * u;
    const text = (p: P2, s: string, cls = ''): SVGElement => ((q) => svg('text', { x: num(q[0]), y: num(q[1]), 'text-anchor': 'middle', 'font-size': size.toFixed(4), translate: 'no', ...(cls ? { class: cls } : {}) }, s))(view.put(p));
    const own = this.here();
    const mid = (b: Bay): P2 => [b.ring.reduce((s, p) => s + p[0] / b.ring.length, 0), b.ring.reduce((s, p) => s + p[1] / b.ring.length, 0)];
    // 칸에 번호가 들 만큼 크게 볼 때만 적는다: 고른 칸은 늘 적는다
    const fits = (b: Bay): boolean => !!b.place && b.place.wide > b.name.length * 0.62 * size;
    const trips = board && picked && picked.floor?.key === this.floor?.key ? board.trips(picked) : [];
    const c = this.cross && view.put(this.cross);
    const from = this.laying?.from && view.put(this.laying.from);
    this.marks.replaceChildren(
      ...own.filter((b) => (b === picked ? !trips.length : fits(b))).map((b) => text(mid(b), b.name)),
      ...trips.slice(1).map((t, i) => text(t.pose(t.long / 2).rear, String(i + 1), 'step')),
      ...(from ? [svg('circle', { cx: num(from[0]), cy: num(from[1]), r: (4.5 * u).toFixed(4), class: 'new knob' })] : []),
      ...(c ? [svg('path', { d: `M${num(c[0] - 9 * u)} ${num(c[1])}H${num(c[0] + 9 * u)}M${num(c[0])} ${num(c[1] - 9 * u)}V${num(c[1] + 9 * u)}`, class: 'mark thin' })] : []),
    );
    if (this.laying) return void this.told_.replaceChildren(h('span', {}, this.laying.from ? '줄이 끝나는 데를 누르세요. 폭만큼씩 나눠 칸을 놓습니다.' : '첫 칸이 시작하는 데를 누르세요. 줄이 가는 쪽을 보고 왼쪽에 칸이 놓입니다.'));
    this.told_.replaceChildren(...(picked ? [data(picked.name), ' ', h('span', {}, board ? board.state(picked) : ''), ' ', h('span', { translate: 'no' }, board ? board.line(picked) : '')] : [h('span', {}, own.length ? '칸을 누르면 대는 길을 차례로 그립니다.' : '이 층에는 칸이 없습니다.')]));
  }
  private lay(on: boolean): void {
    const ready = this.size.wide !== undefined && this.size.long !== undefined;
    this.laying = on && ready ? { from: null } : null;
    this.place.setAttribute('aria-pressed', String(!!this.laying));
    this.mark();
    if (on && !ready) this.told_.replaceChildren(h('span', {}, '놓을 칸의 폭과 길이를 먼저 넣어 주세요.'));
  }
  private pick(p: P2): void {
    const { laying } = this;
    if (!laying) return this.choose(this.here().find((b) => b.ring.every((a, i) => ((q) => (q[0] - a[0]) * (p[1] - a[1]) - (q[1] - a[1]) * (p[0] - a[0]) >= 0)(b.ring[(i + 1) % b.ring.length]!))) ?? null);
    if (!laying.from) {
      laying.from = p;
      return this.mark();
    }
    const [a, b] = [laying.from, this.view.straight(p, [laying.from])];
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const { floor } = this;
    if (long < 0.1 || !floor) return;
    const { shift, floors } = this.to.site.drive;
    const rows = this.set.rows ?? [];
    let n = 0;
    const letter = (k: number): string => (k < 26 ? '' : letter(Math.floor(k / 26) - 1)) + String.fromCharCode(65 + (k % 26));
    while (rows.some((r) => r.name === letter(n))) n++;
    const alone = floor.name.trim() && !floor.name.includes('|') && floors.filter((f) => f.name.trim() === floor.name.trim()).length === 1 && Number.isNaN(Number(floor.name));
    const z = Number((floor.z + shift[2]).toFixed(4));
    const round = (v: number, d: number): number => Number(v.toFixed(d));
    this.set.rows = [...rows, {
      name: letter(n), floor: alone ? floor.name.trim() : String(z), ...(alone ? {} : { z }), x: round(a[0] + shift[0], 3), y: round(a[1] + shift[1], 3), way: round((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI, 3),
      wide: this.size.wide!, long: this.size.long!, count: Math.max(1, Math.floor(long / this.size.wide! + 0.05)),
    }];
    this.rowsField.write(bayText(this.set.rows, this.unit.m));
    this.lay(false);
    this.keep();
  }
  private key(e: KeyboardEvent): void {
    const step = this.view.stepOf(e);
    const own = this.here();
    if (step) ((p) => (this.cross = [p[0] + step[0], p[1] + step[1]]))(this.cross ?? this.view.middle);
    else if (e.key === 'Enter') this.pick(this.cross ?? this.view.middle);
    else if (e.key === 'PageDown' || e.key === 'PageUp') {
      if (!own.length) return;
      const k = this.picked ? own.indexOf(this.picked) : -1;
      this.choose(own[e.key === 'PageDown' ? (k + 1) % own.length : k <= 0 ? own.length - 1 : k - 1]!);
    } else if (e.key === 'Escape' && (this.laying || this.picked)) {
      e.stopPropagation();
      if (this.laying) this.lay(false);
      else this.choose(null);
    } else return;
    e.preventDefault();
    this.mark();
  }
}
/** 결과마다의 빗금: 쪽과 사이가 달라 빛깔을 못 보아도 갈린다 */
function hatches(): SVGElement {
  const defs = svg('defs');
  const line = (d: string): SVGElement => svg('path', { d, class: 'hatch' });
  for (const [id, size, ...d] of [['tight', 1.4, 'M0 1.4L1.4 0'], ['door', 0.8, 'M0 0L0.8 0.8'], ['none', 0.8, 'M0 0L0.8 0.8', 'M0 0.8L0.8 0'], ['unknown', 0.5, 'M0 0.25H0.5']] as const) {
    const p = svg('pattern', { id: `bay-${id}-hatch`, width: size, height: size, patternUnits: 'userSpaceOnUse', class: `bay-${id}-lines` });
    p.append(...d.map(line));
    defs.append(p);
  }
  return defs;
}
/** 평면의 무늬가 무엇인지 */
const legend = (): HTMLElement => h('ul', { class: 'bay-legend' }, ...BAY_STATES.map((s) => {
  const box = svg('svg', { viewBox: '0 0 3 2', width: 24, height: 16, 'aria-hidden': 'true', class: 'pour-plan bay-chip' });
  box.append(svg('path', { d: 'M0.1 0.1H2.9V1.9H0.1Z', class: `bay bay-${s} thin` }));
  return h('li', {}, box as unknown as HTMLElement, h('span', {}, BAY_WORDS[s]));
}));

/** 표가 없을 때: 그 까닭만 */
const blank = (empty: string): BoardMade => ({ count: '', notes: [], empty, place: () => null as never, board: { width: () => 1, lay: function* () { yield; return null; }, csv: () => [] } });
/** 창을 연다 */
export function saveBays(app: BoardApp): void {
  const { index } = app;
  boardDialog(app, {
    title: '주차 칸마다 댈 수 있는지',
    table: '주차 칸마다 댈 수 있는지',
    which: 'bays',
    tail: 'parking-bays',
    hint: '주차 칸마다, 넣은 크기의 차가 차로에서 앞뒤로 몇 번 움직여 댈 수 있는지를 찾습니다. 기둥과 벽과 다른 칸에 선 차까지 남는 거리, 보와 배관의 밑까지의 높이, 선 자리에서 문을 열 폭을 함께 냅니다. 찾지 못했다는 것은 댈 수 없다는 뜻이 아닙니다. 법의 칸 크기와 대수는 보지 않습니다.',
    early: '형상을 다 만든 뒤에 주차 칸을 볼 수 있습니다.',
    busy: '벽과 기둥과 문과 바닥을 모으는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '주차 칸마다 댈 수 있는지 CSV를 저장했습니다.', dxf: '주차 칸마다 댈 수 있는지 DXF를 저장했습니다.', pdf: '주차 칸마다 댈 수 있는지 PDF를 저장했습니다.' },
    scaled: true,
    find: async (host, stopped, counted) => {
      const site = await counted.bayable(stopped);
      if (!site) return { why: MUTE };
      const set = structuredClone(counted.baySet ?? readBays());
      const car = structuredClone(counted.driveSet ?? readDrives());
      const storeys = new Set(index.storeys.map((s) => s.id));
      const { baysIn } = await import('./bayjobs');
      const panel: BoardMade['panel'] = (redo, close) => {
        let turn = 0;
        let board: BayBoard | null = null;
        const solve = (): void => {
          const mine = ++turn;
          const stale = (): boolean => stopped() || mine !== turn;
          [counted.baySet, counted.driveSet] = [structuredClone(set), structuredClone(car)];
          board = null;
          redo(blank(WAIT));
          desk.show(null, baysIn(site, set, null, car.skip).bays);
          desk.progress(true, '칸 둘레의 것을 모으는 중입니다.');
          void counted.bays(stale, (done, all) => !stale() && desk.progress(true, `칸 ${fmtCount(all)}개 가운데 ${fmtCount(done)}개를 보았습니다.`)).then((found) => {
            if (stale()) return;
            const made = baysMade(found, index);
            board = 'why' in made ? null : made.board;
            redo('why' in made ? blank(made.why) : made);
            desk.progress(false, board ? `칸 ${fmtCount(board.bays.length)}개를 다 보았습니다.` : '');
            desk.show(board, found?.bays ?? []);
          });
        };
        const desk: BayDesk = new BayDesk(set, car, pourUnit(index.lengthUnit.toMetre), {
          site, solve, plan: (f) => floorPlan(site.drive, f.z, stopped),
          halt: () => {
            turn++;
            redo(blank(HALTED));
            desk.progress(false, HALTED);
          },
          show: app.route && ((b) => {
            const wires = board?.wires(b);
            if (!wires) return;
            const label = [b.name, board!.state(b), board!.near(b)].filter(Boolean).join(' · ');
            const own = Number(b.floor?.key);
            close();
            if (app.stage) widen(app.stage);
            app.route!({ ...(storeys.has(own) ? { storey: own } : {}), label, words: ['대는 길:', '길 지우기'], line: { id: 'way', positions: wires.positions, origin: wires.origin!, color: stateOf(b) === 'ok' ? [0.07, 0.55, 0.3, 1] : [0.8, 0.15, 0.1, 1], width: 3, fit: false } });
          }),
          issue: app.issues && (async () => {
            if (!board) return '';
            const own = board;
            const ids = own.bays.flatMap((b) => (stateOf(b) !== 'ok' && b.id !== undefined && !fileOf(b.id) ? [b.id] : []));
            const got = ids.length ? await host.client.query<string[]>({ q: 'guids', ids: Uint32Array.from(ids) }) : [];
            const list = bayIssues(own, new Map(ids.map((id, i) => [id, got[i] ?? ''])));
            if (!list.length) return '이슈로 보낼 것이 없습니다.';
            const n = await app.issues!(list, '');
            return n ? `${fmtCount(n)}건을 새 이슈로 적었습니다. 「이슈」 탭에서 BCF 파일로 저장하세요.` : '모두 이미 이슈로 적혀 있습니다.';
          }),
        });
        // 창의 칸들을 놓은 뒤에 찾기 시작한다
        queueMicrotask(solve);
        return desk.el;
      };
      return { ...blank(WAIT), panel };
    },
  });
}
