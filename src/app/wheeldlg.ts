/**
 * 「바퀴로 갈 수 있는 길(PDF·DXF·CSV·XLSX)」의 창(116차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 모으는 것은 wheeljobs.ts, 셈은 wheelgauge.ts, 표와 그림은 wheelsheet.ts, 넣은 값은 wheelbook.ts.
 * 값을 넣고 들어가는 문을 골라야 셈한다. 엘리베이터도 여기서 고른다. 막는 것과 방을 누르면 그 층의 평면에서 자리를 보고, 막는 것을 모두 이슈(BCF)로 보낼 수 있다
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import type { NewIssue } from './bcfview';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import { lineAt } from './checkdlg';
import type { Counted } from './cutjobs';
import { data, h } from './dom';
import { fmtCount, fmtNum, readNumber } from './format';
import { placeBoard } from './joinerydlg';
import { LOSS_PEN } from './losssheet';
import { loopsIn } from './planarea';
import { fileOf } from './plancut';
import { uiText } from './screen';
import { boxOf } from './shelf';
import { Sheet } from './sheet';
import { ExitBook } from './walkbook';
import { keepWheels, ratioOf, readWheels, WHEEL_DOORS, WHEEL_NEEDS, WHEEL_SPAN, type WheelSet, type WheelTick } from './wheelbook';
import type { WheelsFound, WheelSite } from './wheeljobs';
import { type BarLine, middleOf, type RoomLine, STATE_WORDS, WheelBoard } from './wheelsheet';

const MUTE = '해석 기능이 멈춰 방과 문과 바닥을 묻지 못했습니다. 바퀴로 갈 수 있는 길을 찾을 수 없습니다.';
const EMPTY = '방(IfcSpace)이 없어 어디까지 갈 수 있는지 볼 수 없습니다.';
const ASK = '폭과 지름과 턱과 물매와 문의 폭에서 뺄 값을 넣으면 셈합니다. 앱은 규정의 값을 정하지 않습니다.';
const GATE = '들어가는 문을 고르면 셈합니다.';
const MATH = '도형을 셈하지 못해 갈 수 있는 길을 찾지 못했습니다.';

/** 셈한 뒤에 할 말들 */
export function wheelText(board: WheelBoard): string[] {
  const { counts: c, found } = board;
  const n = fmtCount;
  const { solved, site, set } = found;
  return [
    ...(c.no || c.door || c.unknown ? [`갈 수 없는 방 ${n(c.no)}개, 문까지만 갈 수 있는 방 ${n(c.door)}개, 모르는 방 ${n(c.unknown)}개가 있습니다.`] : ['모든 방에 갈 수 있습니다.']),
    ...(c.only ? [`하나만 고치면 되는 데가 ${n(c.only)}곳 있습니다. 표에 모자란 값을 적었습니다.`] : []),
    ...(set.long !== undefined && set.long < set.wide! ? ['몸의 길이가 폭보다 짧습니다. 폭과 같은 길이로 보았습니다.'] : []),
    ...((set.side === undefined) !== (set.front === undefined) ? ['문 옆의 자리는 폭과 깊이를 둘 다 넣어야 봅니다.'] : []),
    ...(solved?.leaves.length ? [`열어 두면 길을 막는 문이 ${n(solved.leaves.length)}개 있습니다. 표에 남는 폭과 그동안 갈 수 없는 방을 적었습니다.`] : []),
    ...(solved?.shut.length ? [`밖에서 앞에 서지 못하는 들어가는 문이 ${n(solved.shut.length)}개 있습니다.`] : []),
    ...(solved?.level.length ? ['들어가는 문의 밖에 땅이나 바닥이 그려지지 않아, 안과 같은 높이로 보았습니다.'] : []),
    ...(solved?.small.length ? ['칸이 작거나 서는 층이 하나뿐인 엘리베이터가 있습니다.'] : []),
    ...(!set.base && solved?.rooms.some((r) => r.why === 'floor') ? ['바닥판이 없는 방은 모르는 것으로 두었습니다. 방의 밑면을 바닥으로 볼 수 있습니다.'] : []),
    ...(site.mute.length ? [`해석 기능이 멈춰 묻지 못한 겹친 파일: ${site.mute.join(' · ')}`] : []),
  ];
}
type Wheels = BoardMade & { board: WheelBoard };
/** 셈한 것에서 표를. 만들 것이 없으면 그 까닭 */
export function wheelsMade(found: WheelsFound | null, index: Pick<ModelIndexData, 'lengthUnit' | 'shift'>): Wheels | { why: string } {
  if (!found) return { why: MUTE };
  if (!found.site.rooms.length) return { why: EMPTY };
  if (found.odd) return { why: MATH };
  if (!found.solved) return { why: WHEEL_NEEDS.some((k) => found.set[k] === undefined) ? ASK : GATE };
  const unit = index.lengthUnit;
  const board = new WheelBoard(found, unit);
  board.shift = [index.shift[0]!, index.shift[1]!, index.shift[2] ?? 0];
  const feet = Sheet.feet(unit.toMetre);
  return {
    board, pen: LOSS_PEN, count: `방 ${fmtCount(board.counts.rooms)}개 가운데 ${fmtCount(board.counts.yes)}개에 갈 수 있습니다.`,
    notes: wheelText(board), place: (type, ask) => placeBoard(board, type, ask, feet, feet ? [48, 192, 96] : [50, 200, 100]),
  };
}
/** 도면 묶음에 넣을 표 */
export const wheelBound = async (counted: Counted, index: Pick<ModelIndexData, 'lengthUnit' | 'shift'>, stopped: () => boolean): Promise<Wheels | { why: string }> => wheelsMade(await counted.wheels(stopped), index);

/** 막는 것마다의 이슈: 제목은 무엇과 부재와 층, 설명은 값과 이것만 고치면 되는 방. 상자는 자리의 둘레(모형 좌표) */
export function wheelIssues(board: WheelBoard, guids: ReadonlyMap<ExpressId, string>, shift: readonly number[]): NewIssue[] {
  return board.bars.map(({ bar, floor, only }) => {
    const guid = (bar.id !== undefined && guids.get(bar.id)) || '';
    return {
      title: [uiText('바퀴로 갈 수 있는 길'), board.kind(bar), board.by(bar), floor?.name ?? ''].filter(Boolean).join(' · '),
      description: [board.told(bar), only.length ? `${uiText('이것만 고치면 되는 방')}: ${only.map((r) => board.name(r)).join(', ')}` : '', guid ? `GlobalId ${guid}` : ''].filter(Boolean).join('\n'),
      guid,
      box: [-1, 1].flatMap((s) => middleOf(bar).map((v, k) => v + s * 0.6 + (shift[k] ?? 0))),
      image: null,
    };
  });
}

interface Tools {
  solve(set: WheelSet): void;
  show?: ((l: BarLine) => void) | undefined;
  visit?: ((l: RoomLine) => void) | undefined;
  issue?: (() => Promise<string>) | undefined;
}
/** 값을 넣고 문을 고르는 칸들과, 막는 것과 방의 목록. 고칠 때마다 다시 셈한다 */
class WheelDesk {
  readonly el = h('div', {});
  private readonly told = h('p', { class: 'note', role: 'status' });
  private readonly bars = h('div', { class: 'leaf-list walk-list' });
  private readonly rooms = h('div', { class: 'leaf-list walk-list' });
  private readonly barBox: HTMLElement;
  private readonly roomBox: HTMLElement;
  private readonly send = h('button', { type: 'button', class: 'mini' }, '막는 것을 이슈로 보내기');
  constructor(private readonly set: WheelSet, private readonly unit: ModelIndexData['lengthUnit'], site: WheelSite, private readonly book: ExitBook, private readonly to: Tools) {
    this.send.addEventListener('click', () => {
      this.send.disabled = true;
      void to.issue!().catch(() => '이슈로 보내지 못했습니다.').then((s) => {
        this.told.replaceChildren(h('span', {}, s));
        this.send.disabled = false;
      });
    });
    const k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1;
    const where = (to_: unknown): HTMLElement[] => (to_ ? [h('p', { class: 'hint' }, '줄을 누르면 이 창을 닫고 그 층의 평면에서 자리를 보입니다.')] : []);
    this.barBox = h('details', { class: 'groups', open: '' }, h('summary', {}, '막는 것'), ...where(to.show), this.bars, h('div', { class: 'acts' }, ...(to.issue ? [this.send] : [])));
    this.roomBox = h('details', { class: 'groups', open: '' }, h('summary', {}, '방마다의 결과'), this.rooms);
    const doors = [...site.doors].sort((a, b) => Number(b.outer) - Number(a.outer) || (a.floor?.z ?? 0) - (b.floor?.z ?? 0) || a.mark.localeCompare(b.mark, undefined, { numeric: true }));
    this.el.append(
      h('details', { class: 'groups', open: '' }, h('summary', {}, '지나는 것과 넘을 수 있는 것'), h('p', { class: 'hint' }, '규정의 값은 나라와 쓰임마다 달라 앱이 적지 않습니다. 문의 폭에서 뺄 값은 문틀과 연 문짝이 차지하는 만큼이고, 없으면 0을 넣으세요. 값은 이 브라우저에만 저장하고, 다른 파일에서도 씁니다.'), h('div', { class: 'mold-list' },
        this.field('wide', '지나는 것의 폭', k),
        this.field('turn', '돌 때 드는 지름', k),
        this.field('step', '넘을 수 있는 턱', k),
        this.field('slope', '가장 가파른 물매', 0.01),
        this.field('less', '문의 폭에서 뺄 값', k),
        this.field('ramp', '경사로의 폭', k, '폭과 같음')),
      h('p', { class: 'hint' }, '몸의 길이를 넣으면 긴 것이 모퉁이와 문을 도는지도 봅니다. 발판이나 손잡이까지의 온 길이를 넣으세요. 손잡이 옆의 폭과 깊이를 넣으면, 여닫이를 당기는 쪽에서 손잡이 옆이 그만큼 비었는지 봅니다.'), h('div', { class: 'mold-list' },
        this.field('long', '몸의 길이', k, '보지 않음'),
        this.field('side', '손잡이 옆의 폭', k, '보지 않음'),
        this.field('front', '손잡이 옆의 깊이', k, '보지 않음')),
      ...([['pair', '두 짝 문은 두 짝을 다 연 폭으로 보기'], ['swing', '문짝이 도는 자리에서는 돌지 않는 것으로 보기'], ['furniture', '가구도 막는 것으로 보기'], ['base', '바닥판이 없는 방은 방의 밑면을 바닥으로 보기'], ['flat', '여닫이가 벽에 붙을 때까지 열리는 것으로 보기(몸의 길이를 넣었을 때)']] as const).map(([key, label]) => h('div', {}, this.tick(key, label)))),
      h('details', { class: 'groups', open: '' }, h('summary', {}, '들어가는 문'), h('p', { class: 'hint' }, '밖에서 들어오는 문을 고르세요. 바깥 문이라고 적힌 것이 앞에 있습니다. 고른 것은 이 기기의 이 브라우저에만 저장하고, 같은 파일을 다시 열면 되살립니다.'), h('div', { class: 'leaf-list walk-list' }, ...doors.map((d) => this.pick(d.id, [d.floor?.name ?? '', d.mark, d.name].filter(Boolean).join(' · '), [d.outer ? uiText('바깥 문') : '', `${uiText('폭')} ${fmtNum(Number((d.wide / k).toFixed(3)))} ${unit.name}`].filter(Boolean).join(' · '))))),
      ...(site.lifts.length ? [h('details', { class: 'groups', open: '' }, h('summary', {}, '타는 엘리베이터'), h('p', { class: 'hint' }, '고르지 않으면 층은 경사로로만 건넙니다.'), h('div', { class: 'leaf-list walk-list' }, ...site.lifts.map((l) => this.pick(l.id, l.name || `#${l.id}`, ''))))] : []),
      this.told,
      this.barBox,
      this.roomBox,
    );
    this.show(null);
  }
  /** 셈한 표를 보인다 */
  show(board: WheelBoard | null): void {
    this.barBox.hidden = !board?.bars.length;
    this.roomBox.hidden = !board;
    const row = (words: readonly string[], kind: string, sub: string, go?: () => void): HTMLElement => {
      const el = h('button', { type: 'button', class: 'walk-row', ...(go ? {} : { disabled: true }) }, data(words.filter(Boolean).join(' · ')), h('span', {}, kind), h('span', { class: 'sub', translate: 'no' }, sub));
      el.addEventListener('click', () => go?.());
      return el;
    };
    this.bars.replaceChildren(...(board?.bars ?? []).map((l) => row([l.no, l.floor?.name ?? '', board!.by(l.bar)], board!.kind(l.bar), [board!.told(l.bar), l.only.length ? `${uiText('이것만 고치면 되는 방')} ${l.only.map((r) => board!.name(r)).join(', ')}` : ''].filter(Boolean).join(' · '), this.to.show && (() => this.to.show!(l)))));
    this.rooms.replaceChildren(...(board?.rooms ?? []).map((r) => row([r.room.floor?.name ?? '', board!.name(r.room)], uiText(STATE_WORDS[r.seen.state]), [board!.fixes(r.seen), board!.why(r.seen)].filter(Boolean).join(' · '), this.to.visit && (() => this.to.visit!(r)))));
  }
  private keep(): void {
    this.told.textContent = keepWheels(this.set) ? '' : uiText('값을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
    this.to.solve({ ...this.set });
  }
  private pick(id: ExpressId, name: string, sub: string): HTMLElement {
    const el = h('input', { type: 'checkbox' });
    el.checked = !!this.book.picked.get(id);
    el.addEventListener('change', () => {
      this.told.textContent = this.book.set(id, el.checked || undefined) ? '' : uiText('켜고 끈 것을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
      this.to.solve({ ...this.set });
    });
    return h('label', { class: 'inline' }, el, data(name), ...(sub ? [' ', h('span', { class: 'sub', translate: 'no' }, sub)] : []));
  }
  private tick(key: WheelTick, label: string): HTMLElement {
    const el = h('input', { type: 'checkbox' });
    el.checked = !!this.set[key];
    el.addEventListener('change', () => {
      if (el.checked) this.set[key] = true;
      else delete this.set[key];
      this.keep();
    });
    return h('label', { class: 'inline' }, el, h('span', {}, label));
  }
  /** 수 칸. 물매는 백분율이나 1/12 · 1:12. 비우면 넣지 않은 것이다 */
  private field(key: keyof typeof WHEEL_SPAN, label: string, k: number, blank = ''): HTMLElement {
    const { set } = this;
    const unit = key === 'slope' ? '%' : this.unit.name;
    const show = (v: number): string => String(Number((v / k).toFixed(key === 'slope' ? 3 : 4)));
    const el = h('input', { type: 'text', inputmode: key === 'slope' ? 'text' : 'decimal', autocomplete: 'off', placeholder: blank || (key === 'slope' ? '8.33 · 1/12' : ''), value: set[key] === undefined ? '' : show(set[key]!) });
    el.addEventListener('change', () => {
      const none = !el.value.trim();
      const ratio = key === 'slope' ? ratioOf(el.value) : undefined;
      const { v, note } = none ? { v: undefined, note: '' } : ratio !== undefined ? { v: ratio * 100, note: '' } : readNumber(el.value, unit);
      const m = v === undefined ? undefined : Number((v * k).toPrecision(12));
      const [least, most] = WHEEL_SPAN[key];
      const bad = none ? '' : m === undefined ? (note ?? '수로 넣어 주세요') : m >= least - 1e-9 && m <= most + 1e-9 ? '' : `${fmtNum(Number((least / k).toPrecision(4)))} ~ ${fmtNum(Number((most / k).toPrecision(4)))} ${unit} 안이어야 합니다`;
      this.told.textContent = uiText(bad || (note ?? ''));
      bad ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid');
      if (bad || m === set[key]) return;
      if (m === undefined) delete set[key];
      else set[key] = m;
      this.keep();
    });
    // Enter는 창의 저장이 아니라 이 칸을 마치는 것이다
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      el.dispatchEvent(new Event('change'));
    });
    return h('label', { class: 'field' }, h('span', {}, label), h('span', { class: 'limit' }, el, data(unit)));
  }
}

/** 창을 연다 */
export function saveWheels(app: BoardApp): void {
  const { index } = app;
  boardDialog(app, {
    title: '바퀴로 갈 수 있는 길',
    table: '바퀴로 갈 수 있는 길',
    which: 'wheels',
    tail: 'wheel-routes',
    hint: '휠체어나 유모차나 카트로 들어가는 문에서 방마다 갈 수 있는지를 봅니다. 문의 폭과 밑틀, 바닥의 턱, 좁은 데, 경사로의 물매와 폭, 돌 자리를 형상에서 재어, 막는 것과 하나만 고치면 되는 것을 모자란 값과 함께 냅니다. 숨기거나 격리한 것과 상관없습니다. 규정에 맞는지는 말하지 않습니다.',
    early: '형상을 다 만든 뒤에 바퀴로 갈 수 있는 길을 찾을 수 있습니다.',
    busy: '바닥과 문과 막는 것을 모아 갈 수 있는 길을 찾는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '바퀴로 갈 수 있는 길 CSV를 저장했습니다.', dxf: '바퀴로 갈 수 있는 길 DXF를 저장했습니다.', pdf: '바퀴로 갈 수 있는 길 PDF를 저장했습니다.' },
    scaled: true,
    find: async (host, stopped, counted) => {
      const site = await counted.wheelbase(stopped);
      if (!site) return { why: MUTE };
      if (!site.rooms.length) return { why: EMPTY };
      const book = await ExitBook.open(host, [...site.doors, ...site.lifts].map((x) => x.id), WHEEL_DOORS);
      counted.wheelPicks = book.picked;
      let now = await counted.wheels(stopped);
      if (!now) return { why: MUTE };
      const set = structuredClone(counted.wheelSet ?? readWheels());
      const storeys = new Set(index.storeys.map((s) => s.id));
      let turn = 0;
      let board: WheelBoard | null = null;
      // 셈하지 못해도 값을 고쳐 볼 수 있게 칸은 남긴다
      const made = (): BoardMade => ((m) => {
        board = 'why' in m ? null : m.board;
        return 'why' in m ? { count: '', notes: [], empty: m.why, place: () => null as never, board: { width: () => 1, lay: function* () { yield; return null; }, csv: () => [] } } : m;
      })(wheelsMade(now, index));
      const first = made();
      const panel: BoardMade['panel'] = (redo, close) => {
        const go = (label: string, floorKey: string | undefined, lines: [number, number, number][][], z: number): void => {
          close();
          const own = Number(floorKey);
          app.route!({ label, words: ['바퀴로 갈 수 있는 길:', '자리 지우기'], ...(storeys.has(own) ? { storey: own } : {}), line: lineAt(lines, z) });
        };
        const cross = ([x, y, z]: readonly [number, number, number]): [number, number, number][][] => [[[x - 0.25, y - 0.25, z], [x + 0.25, y + 0.25, z]], [[x - 0.25, y + 0.25, z], [x + 0.25, y - 0.25, z]]];
        const desk: WheelDesk = new WheelDesk(set, index.lengthUnit, site, book, {
          solve: (next) => {
            const mine = ++turn;
            counted.wheelSet = next;
            void counted.wheels(() => stopped() || mine !== turn).then((found) => {
              if (!found || mine !== turn || stopped()) return;
              now = found;
              redo(made());
              desk.show(board);
            });
          },
          show: app.route && (({ no, bar, floor }) => go([no, floor?.name ?? '', board!.kind(bar), board!.told(bar)].filter(Boolean).join(' · '), floor?.key, [[...bar.line], ...cross(middleOf(bar))], middleOf(bar)[2])),
          visit: app.route && (({ room, seen }) => {
            const own = site.world.rooms[seen.room]!;
            const [x0, y0, x1, y1] = boxOf(own.segs);
            const rim = loopsIn(own.segs).map((l) => Array.from({ length: l.length / 2 + 1 }, (_, i): [number, number, number] => [l[(i * 2) % l.length]!, l[(i * 2 + 1) % l.length]!, own.lo]));
            go([room.floor?.name ?? '', board!.name(room), uiText(STATE_WORDS[seen.state]), board!.fixes(seen)].filter(Boolean).join(' · '), room.floor?.key, [...rim, ...seen.bars.flatMap((i) => ((b) => [[...b.line], ...cross(middleOf(b))])(board!.bars[i]!.bar)), ...(seen.bars.length ? [] : cross([(x0 + x1) / 2, (y0 + y1) / 2, own.lo]))], own.lo);
          }),
          issue: app.issues && (async () => {
            if (!board) return '';
            const ids = [...new Set(board.bars.flatMap(({ bar: { id } }) => (id !== undefined && !fileOf(id) ? [id] : [])))];
            const got = ids.length ? await host.client.query<string[]>({ q: 'guids', ids: Uint32Array.from(ids) }) : [];
            const n = await app.issues!(wheelIssues(board, new Map(ids.map((id, i) => [id, got[i] ?? ''])), index.shift), '');
            return n ? `막는 것 ${fmtCount(n)}곳을 새 이슈로 적었습니다. 「이슈」 탭에서 BCF 파일로 저장하세요.` : '모두 이미 이슈로 적혀 있습니다.';
          }),
        });
        desk.show(board);
        return desk.el;
      };
      return { ...first, panel };
    },
  });
}
