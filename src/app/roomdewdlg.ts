/**
 * 「방마다의 결로 보기(PDF·DXF·CSV·XLSX)」의 창(117차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 셈은 roomdewjobs.ts, 표와 그림은 roomdewsheet.ts, 넣은 값은 roomdewbook.ts. 밖의 조건과 재료의 값을 넣는 칸은 결로 보기의 것(dewdlg.ts DewDesk)을 함께 쓴다.
 * 방의 갈래마다의 온도와 습도를 표로 넣는다. 맺히는 면의 줄을 누르면 그 자리에서 켜의 그림을 보이고, 거기서 그 층의 평면으로 간다
 */
import type { ModelIndexData } from '../contracts';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import { lineAt } from './checkdlg';
import type { Counted } from './cutjobs';
import { AIR_UNITS, airsIn, airText, type DewSet, readDew } from './dewbook';
import { DewDesk } from './dewdlg';
import { data, h } from './dom';
import { fmtCount, fmtNum, readNumber } from './format';
import { placeBoard } from './joinerydlg';
import { LOSS_PEN } from './losssheet';
import { loopsIn } from './planarea';
import { keepRoomDew, readRoomDew, roomRows, type RoomDewSet, type RowLack, rowsText } from './roomdewbook';
import type { RoomDewFound, RoomSide } from './roomdewjobs';
import { coreOf, faceOfSide, RoomDewBoard } from './roomdewsheet';
import { uiText } from './screen';
import { Sheet } from './sheet';
import { layerName } from './dewsheet';
import { dewPoint } from './dewgauge';
import { readTherm, SEAM_WORDS, SEAMS, stackText, type ThermSet } from './thermbook';

const MUTE = '해석 기능이 멈춰 방과 재료를 묻지 못했습니다. 결로를 셈할 수 없습니다.';
const EMPTY = '방(IfcSpace)이 없어 방마다의 결로를 볼 수 없습니다.';
const ROW_LACKS: Readonly<Record<RowLack, string>> = { cells: '이름과 온도와 상대습도의 세 칸이 있어야 합니다', count: '온도와 습도는 수 하나나 열두 수여야 합니다', number: '수로 넣어 주세요', range: '온도는 −60에서 60까지, 습도는 0에서 100까지입니다', twice: '같은 이름의 줄이 둘입니다' };

/** 셈한 뒤에 할 말들 */
export function roomDewText(board: RoomDewBoard): string[] {
  const { counts: c, found } = board;
  const n = fmtCount;
  return [
    ...(!found.set.rooms?.length ? ['방의 온도와 상대습도를 넣으면 셈합니다. 앱은 방의 조건을 짐작하지 않습니다.'] : c.blank ? [`조건을 넣지 않은 방이 ${n(c.blank)}개 있습니다. 나머지 방을 모두 같은 조건으로 보려면 이름에 *를 넣은 줄을 두세요.`] : []),
    ...(found.floats.some((f) => !f.t) ? ['온도를 셈하지 못한 방이 있습니다. 까닭은 표에 적었습니다.'] : []),
    ...(c.blind && found.set.rooms?.length ? [`겉에 맺히는지 모르는 면이 있는 방이 ${n(c.blind)}개 있습니다. 맺히지 않는다는 뜻이 아닙니다.`] : []),
  ];
}
type Dews = BoardMade & { board: RoomDewBoard };
/** 셈한 것에서 표를. 만들 것이 없으면 그 까닭 */
export function roomDewsMade(found: RoomDewFound | null, unit: ModelIndexData['lengthUnit']): Dews | { why: string } {
  if (!found) return { why: MUTE };
  if (!found.airs.length) return { why: EMPTY };
  const board = new RoomDewBoard(found, unit);
  const { counts: c } = board;
  const feet = Sheet.feet(unit.toMetre);
  return {
    board, pen: LOSS_PEN, count: found.sides.some((s) => s.face) ? `방 ${fmtCount(c.rooms)}개 가운데 겉에 맺히는 방 ${fmtCount(c.face)}개, 벽 속에 맺히는 방 ${fmtCount(c.core)}개` : `방 ${fmtCount(c.rooms)}개의 면을 쟀습니다. 아직 셈하지 못했습니다.`,
    notes: roomDewText(board), place: (type, ask) => placeBoard(board, type, ask, feet, feet ? [48, 192, 96] : [50, 200, 100]),
  };
}
/** 도면 묶음에 넣을 표 */
export const roomDewBound = async (counted: Counted, unit: ModelIndexData['lengthUnit'], stopped: () => boolean): Promise<Dews | { why: string }> => roomDewsMade(await counted.roomDews(stopped), unit);

/** 켜의 그림: 굵은 선은 온도, 끊은 선은 이슬점. 화면의 크기에 맞춰 늘고 준다 */
export function layerPicture(board: RoomDewBoard, s: RoomSide): HTMLElement {
  const own = s.solved!;
  const at = board.shown(own);
  const m = own.moments[at]!;
  const layers = s.layers!.filter((l) => !l.air || l.thick > 0);
  const { ti, te } = own.airs[at]!;
  const all = layers.reduce((v, l) => v + Math.max(0, l.thick), 0) || 1;
  const wides = layers.map((l) => Math.max(14, (l.thick / all) * 220));
  const starts = wides.reduce((l, w) => [...l, l.at(-1)! + w], [40]);
  const dews = m.p.map((v) => Math.max(-40, dewPoint(v)));
  const room = Math.max(-40, m.dew);
  const temps = [...m.t, ...dews, ti, te, room];
  const [low, top] = [Math.min(...temps) - 1, Math.max(...temps) + 1];
  const y = (v: number): number => 10 + ((top - v) / (top - low)) * 130;
  const on = (sheet: number, share: number): number => (starts[sheet] ?? starts.at(-1)!) + share * (wides[sheet] ?? 0);
  const end = starts.at(-1)!;
  const svg = (tag: string, attrs: Record<string, string | number>, ...kids: Node[]): SVGElement => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    el.append(...kids);
    return el;
  };
  const path = (l: readonly number[], a: number, b: number): string => `M0 ${y(a).toFixed(1)}H16L${own.spots.map((q, i) => `${on(q.sheet, q.share).toFixed(1)} ${y(l[i]!).toFixed(1)}`).join('L')}L${end + 24} ${y(b).toFixed(1)}H${end + 40}`;
  const wet = own.spots.flatMap((q, i) => (i && i < own.spots.length - 1 && (m.rate[i]! > 0 || (own.year?.months[at]!.held[i] ?? 0) > 1e-6) ? [[on(q.sheet, q.share), y(m.t[i]!)]] : [])).concat(m.wet ? [[end, y(m.t.at(-1)!)]] : []);
  const label = `${board.sideName(s)} — ${board.answer(s)}`;
  const picture = svg('svg', { viewBox: `0 0 ${end + 40} 162`, class: 'dew-picture', role: 'img', 'aria-label': label },
    ...starts.map((x) => svg('line', { x1: x, x2: x, y1: 10, y2: 140, class: 'edge' })),
    ...layers.map((_, i) => svg('text', { x: (on(i, 0) + on(i, 1)) / 2, y: 156, 'text-anchor': 'middle' }, document.createTextNode(String(i + 1)))),
    svg('path', { d: path(dews, dews[0]!, room), class: 'dew' }), svg('path', { d: path(m.t, te, ti), class: 'warm' }),
    ...wet.map(([cx, cy]) => svg('circle', { cx: cx!, cy: cy!, r: 4, class: 'wet' })));
  return h('figure', { class: 'dew-figure' }, picture as unknown as HTMLElement, h('figcaption', {}, data([...layers.map((l, i) => `${i + 1} ${layerName(l)} ${fmtNum(Number((l.thick * 1000).toPrecision(4)))} mm`), `${board.meets(s)} ${fmtNum(Number(te.toFixed(1)))} °C → ${board.room(s.room)} ${fmtNum(Number(ti.toFixed(1)))} °C`].join(' · ')), h('span', { class: 'sub' }, ' ', '굵은 선은 온도, 끊은 선은 이슬점이고, 까만 점에서 맺힙니다.')));
}

interface Tools {
  solve(): void;
  show?: ((s: RoomSide) => void) | undefined;
}
class RoomDewDesk {
  readonly el = h('div', {});
  private readonly told = h('p', { class: 'note', role: 'status' });
  private readonly list = h('div', { class: 'leaf-list walk-list' });
  /** 고른 줄의 켜의 그림. 목록이 따로 굴러 가니 그 밑에 둔다: 낮은 화면에서도 온 그림이 보인다 */
  private readonly place = h('div', { class: 'dew-place', id: 'dew-place', hidden: true });
  private readonly box: HTMLElement;
  private opened = '';
  constructor(private readonly set: RoomDewSet, desk: HTMLElement, private readonly to: Tools) {
    const table = h('textarea', { rows: 6, spellcheck: 'false', autocomplete: 'off', class: 'dew-rooms', placeholder: '이름 | 온도 | 상대습도' });
    table.value = rowsText(set.rooms);
    let was = table.value;
    table.addEventListener('change', () => {
      if (table.value === was) return;
      const got = roomRows(table.value);
      const bad = !Array.isArray(got);
      bad ? table.setAttribute('aria-invalid', 'true') : table.removeAttribute('aria-invalid');
      if (bad) return void this.told.replaceChildren(data(`${uiText('읽지 못한 줄')} ${fmtCount(got.line)}: ${uiText(ROW_LACKS[got.why])}`));
      this.told.textContent = '';
      was = table.value;
      if (got.length) set.rooms = got;
      else delete set.rooms;
      this.keep();
    });
    const air = (label: string, key: 'earthT' | 'earthH'): HTMLElement => {
      const kind = key === 'earthT' ? 'inT' : 'inH';
      return this.text(label, airText(set[key]), AIR_UNITS[kind], (v) => {
        if (!v) return void delete set[key];
        const got = airsIn(kind, v);
        if (!Array.isArray(got)) return ROW_LACKS[got.why];
        set[key] = got;
        return undefined;
      });
    };
    const real = (label: string, value: number | undefined, unit: string, [least, most]: readonly [number, number], put: (v: number | undefined) => void): HTMLElement => this.text(label, value === undefined ? '' : String(value), unit, (text) => {
      const { v, note } = text ? readNumber(text, '') : { v: undefined, note: '' };
      if (text && v === undefined) return note ?? '수로 넣어 주세요';
      if (v !== undefined && (v < least || v > most)) return most === 1 ? '0에서 1까지의 수로 넣어 주세요' : '0에서 100까지의 수로 넣어 주세요';
      return put(v);
    });
    this.box = h('details', { class: 'groups', open: '' }, h('summary', {}, '맺히거나 모르는 면'), h('p', { class: 'hint' }, '줄을 누르면 켜의 그림이 열립니다.'), this.list, this.place);
    this.el.append(
      h('details', { class: 'groups', open: '' }, h('summary', {}, '방의 온도와 습도'),
        h('p', { class: 'hint' }, '한 줄에 방의 이름이나 번호, 온도(°C), 상대습도(%)를 넣으세요. 표 계산에서 붙여 넣어도 됩니다. 달마다 다르면 1월부터의 열두 수를 넣고, 난방하지 않는 방은 온도 자리에 =를 넣으면 둘레로 드나드는 열에서 셈합니다. 이름의 일부만 적어도 되고, 나머지 방은 *로 적습니다.'),
        h('label', { class: 'field tall' }, h('span', {}, '방마다의 조건'), table),
        real('온도를 셈할 방의 환기 횟수', set.change, '1/h', [0, 100], (v) => (v === undefined ? delete set.change : (set.change = v), undefined)),
        air('땅의 온도', 'earthT'), air('땅의 상대습도', 'earthH')),
      desk,
      h('details', { class: 'groups' }, h('summary', {}, '이음의 온도 계수'), h('p', { class: 'hint' }, '드러난 바닥판과 기둥과 보처럼 열이 새는 이음의 가장 찬 겉을 보려면, 열교 자료에서 읽은 온도 계수 f(0 ~ 1)를 넣으세요. 겉의 온도는 밖 + f × (방 − 밖)입니다. 넣지 않은 이음은 보지 않습니다.'), h('div', { class: 'mold-list' }, ...SEAMS.map((k) => real(SEAM_WORDS[k], set.f?.[k], '', [0, 1], (v) => {
        const own = { ...set.f };
        if (v === undefined) delete own[k];
        else own[k] = v;
        if (Object.keys(own).length) set.f = own;
        else delete set.f;
      })))),
      this.told,
      this.box,
    );
  }
  private keep(): void {
    if (!keepRoomDew(this.set)) this.told.textContent = uiText('값을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
    this.to.solve();
  }
  /** 글 칸 하나. put이 글을 주면 넣지 않은 까닭이다. Enter는 창의 저장이 아니라 이 칸을 마치는 것이다 */
  private text(label: string, value: string, unit: string, put: (v: string) => string | undefined | void): HTMLElement {
    const el = h('input', { type: 'text', inputmode: 'text', autocomplete: 'off', value });
    let was = value;
    el.addEventListener('change', () => {
      const v = el.value.trim();
      if (v === was) return;
      const bad = put(v) ?? '';
      this.told.textContent = uiText(bad);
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
    return h('label', { class: 'field' }, h('span', {}, label), unit ? h('span', { class: 'limit' }, el, data(unit)) : el);
  }
  /** 맺히거나 모르는 면의 목록 */
  show(board: RoomDewBoard): void {
    const rows = board.sides.filter((s) => !['dry', 'mean'].includes(faceOfSide(s)) || coreOf(s) !== 'dry');
    this.box.hidden = !rows.length || !board.found.set.rooms?.length;
    // 이름이 같고 두께만 다른 벽은 차례로 가른다
    const names = rows.map((s) => [board.sideName(s), stackText(s.name)].join(' '));
    const keys = new Map(rows.map((s, i) => [s, `${names[i]!} ${names.slice(0, i).filter((n) => n === names[i]).length}`]));
    const keyOf = (s: RoomSide): string => keys.get(s)!;
    const buttons = new Map<string, HTMLElement>();
    const open = (s: RoomSide | undefined, seen = false): void => {
      this.opened = s ? keyOf(s) : '';
      for (const [k, b] of buttons) b.setAttribute('aria-expanded', String(k === this.opened));
      this.place.hidden = !s;
      if (!s) return void this.place.replaceChildren();
      const go = h('button', { type: 'button', class: 'mini' }, '평면에서 자리 보기');
      go.addEventListener('click', () => this.to.show?.(s));
      this.place.replaceChildren(s.solved ? layerPicture(board, s) : s.what ? h('p', { class: 'hint' }, data(board.answer(s))) : h('p', { class: 'hint' }, '켜의 값을 모두 알아야 그림을 그릴 수 있습니다.'), ...(this.to.show && s.places.length ? [h('div', { class: 'acts' }, go)] : []));
      if (seen) this.place.scrollIntoView?.({ block: 'nearest' });
    };
    this.list.replaceChildren(...rows.map((s) => {
      const wet = [...(faceOfSide(s) === 'wet' ? [uiText('겉에 맺힘')] : []), ...(coreOf(s) === 'wet' ? [uiText('속에 맺힘')] : [])].join(' · ') || uiText(faceOfSide(s) === 'blind' ? '모름' : '속을 모름');
      const row = h('button', { type: 'button', class: 'walk-row', 'aria-expanded': 'false', 'aria-controls': 'dew-place' }, data(board.sideName(s)), h('span', {}, wet), h('span', { class: 'sub', translate: 'no' }, [stackText(s.name), s.face ? `${uiText('겉의 온도')} ${fmtNum(Number(s.face.t[s.face.worst]!.toFixed(1)))} °C · ${uiText('이슬점')} ${Number.isFinite(s.face.dew[s.face.worst]!) ? `${fmtNum(Number(s.face.dew[s.face.worst]!.toFixed(1)))} °C` : '-'}` : '', board.remark(s)].filter(Boolean).join(' · ')));
      buttons.set(keyOf(s), row);
      row.addEventListener('click', () => open(this.opened === keyOf(s) ? undefined : s, true));
      return row;
    }));
    // 값을 고쳐 다시 셈해도 보던 그림을 그대로 연다
    open(rows.find((s) => keyOf(s) === this.opened));
  }
}

/** 창을 연다 */
export function saveRoomDews(app: BoardApp): void {
  const { index } = app;
  const unit = index.lengthUnit;
  boardDialog(app, {
    title: '방마다의 결로 보기',
    table: '방마다의 결로',
    which: 'roomdews',
    tail: 'room-condensation',
    hint: '방(IfcSpace)마다 다른 온도와 습도로, 방과 방 사이의 벽과 바닥과 천장, 밖과 땅에 닿는 면의 겉과 속에 이슬이 맺히는지 봅니다. 난방하지 않는 방의 온도는 둘레에서 셈할 수 있습니다. 숨기거나 격리한 것과 상관없습니다. 어느 기준에 맞는지는 말하지 않습니다.',
    early: '형상을 다 만든 뒤에 결로를 셈할 수 있습니다.',
    busy: '방을 둘러싼 면과 그 너머의 켜를 재는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '방마다의 결로 CSV를 저장했습니다.', dxf: '방마다의 결로 DXF를 저장했습니다.', pdf: '방마다의 결로 PDF를 저장했습니다.' },
    scaled: true,
    find: async (_, stopped, counted) => {
      let found = await counted.roomDews(stopped);
      const made = roomDewsMade(found, unit);
      if ('why' in made) return made;
      const [set, dew, therm]: [RoomDewSet, DewSet, ThermSet] = [structuredClone(counted.roomDewSet ?? readRoomDew()), structuredClone(counted.dewSet ?? readDew()), structuredClone(counted.thermSet ?? readTherm())];
      const storeys = new Set(index.storeys.map((s) => s.id));
      let turn = 0;
      let board = made.board;
      return {
        ...made,
        panel: (redo, close) => {
          const again = (): void => {
            const mine = ++turn;
            (counted.roomDewSet = structuredClone(set)), (counted.dewSet = structuredClone(dew)), (counted.thermSet = structuredClone(therm));
            void counted.roomDews(() => stopped() || mine !== turn).then((next) => {
              if (!next || mine !== turn || stopped()) return;
              const fresh = roomDewsMade(next, unit);
              if ('why' in fresh) return;
              found = next;
              board = fresh.board;
              redo(fresh);
              desk.show(board);
            });
          };
          const desk: RoomDewDesk = new RoomDewDesk(set, new DewDesk(found!.sides, found!.parts.parts, dew, therm, again, undefined, true, found!.lights).el, {
            solve: again,
            show: app.route && ((s) => {
              const floor = board.floor(s.room);
              const { segs } = found!.parts.rooms[s.room]!;
              const z = found!.parts.rooms[s.room]!.room.shape!.bbox![2]!;
              // 천장과 바닥은 그 방의 둘레로 보인다
              const lines = s.places.flatMap((p) => p.runs.map((r) => r.map(([x, y]): [number, number, number] => [x, y, z])));
              const rim = loopsIn(segs).map((l) => Array.from({ length: l.length / 2 + 1 }, (_, i): [number, number, number] => [l[(i * 2) % l.length]!, l[(i * 2 + 1) % l.length]!, z]));
              close();
              const own = Number(floor?.key);
              app.route!({ label: [floor?.name ?? '', board.sideName(s), board.answer(s)].filter(Boolean).join(' · '), words: ['맺히는 면:', '자리 지우기'], ...(storeys.has(own) ? { storey: own } : {}), line: lineAt(lines.length ? lines : rim, z) });
            }),
          });
          desk.show(board);
          return desk.el;
        },
      };
    },
  });
}
