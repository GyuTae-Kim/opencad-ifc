/**
 * 「천장도 저장(PDF·DXF·CSV·XLSX)」의 창(108차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 모으고 재는 것은 ceilingjobs.ts, 그림과 표는 ceilingsheet.ts, 넣은 값은 ceilingbook.ts.
 * 판의 크기와 시작하는 자리를 이 창에서 넣고, 크기가 다른 방은 방을 골라 붙인다(109차). 값만 바뀌면 다시 재지 않는다
 */
import type { ModelIndexData } from '../contracts';
import { groupPanel } from './areadlg';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import { type CeilingSet, keepCeiling, readCeiling, sizeFits, TILE_LEAST, TILE_MOST, tileText } from './ceilingbook';
import { type CeilingFound, tileRooms } from './ceilingjobs';
import { CEILING_PEN, CeilingBoard } from './ceilingsheet';
import type { Counted } from './cutjobs';
import { data, h } from './dom';
import { fmtCount, fmtNum, readNumber } from './format';
import { placeBoard } from './joinerydlg';
import { uiText } from './screen';
import { Sheet } from './sheet';

const MUTE = '해석 기능이 멈춰 방과 천장을 묻지 못했습니다. 천장도를 만들 수 없습니다.';
const EMPTY = '방(IfcSpace)이 없어 천장도를 만들 수 없습니다.';
const BARE = '형상이 있는 방이 없어 천장도를 만들 수 없습니다.';

/** 잰 뒤에 할 말들 */
export function ceilingText({ counts: c, found }: CeilingBoard): string[] {
  const n = fmtCount;
  const { site, set } = found;
  return [
    ...(c.bared ? [`천장(IfcCovering)이 없는 방 ${n(c.bared)}개는 바닥판이나 지붕의 밑을 적었습니다.`] : []),
    ...(c.fixtures ? [`천장에 달린 것 ${n(c.fixtures)}개를 넣었습니다.`] : ['천장에 달린 등이나 기구를 찾지 못했습니다.']),
    ...(c.exposed ? [`천장에 가려지지 않은 덕트와 배관 ${n(c.exposed)}개의 자리와 밑의 높이를 적었습니다.`] : []),
    ...(c.tiled ? [`판을 놓은 천장 ${n(c.tiled)}개: 온 판 ${n(c.whole)}장, 자른 판 ${n(c.cut)}장입니다.`] : set.w && set.h ? ['판을 놓을 평평한 천장이 없습니다.'] : []),
    ...(c.stray ? [`판의 가운데에서 비킨 기구가 ${n(c.stray)}개 있습니다. 얼마나 비켰는지 표에 적었습니다.`] : []),
    ...(site.mute.length ? [`해석 기능이 멈춰 묻지 못한 겹친 파일: ${site.mute.join(' · ')}`] : []),
  ];
}
type Ceiling = BoardMade & { board: CeilingBoard };
/** 잰 것에서 표를. 만들 것이 없으면 그 까닭 */
export function ceilingsMade(found: CeilingFound | null, index: Pick<ModelIndexData, 'lengthUnit' | 'shift'>): Ceiling | { why: string } {
  if (!found) return { why: MUTE };
  const { site } = found;
  if (!site.rooms.length) return { why: site.bare || site.odd ? BARE : EMPTY };
  const unit = index.lengthUnit;
  const board = new CeilingBoard(found, unit);
  board.shift = [index.shift[0]!, index.shift[1]!];
  const feet = Sheet.feet(unit.toMetre);
  return {
    board,
    pen: CEILING_PEN,
    count: `방 ${fmtCount(board.counts.rooms)}개의 천장을 쟀습니다.`,
    notes: ceilingText(board),
    place: (type, ask) => placeBoard(board, type, ask, feet, feet ? [48, 192, 96] : [50, 200, 100]),
  };
}
/** 도면 묶음에 넣을 표 */
export const ceilingsBound = async (counted: Counted, index: Pick<ModelIndexData, 'lengthUnit' | 'shift'>, stopped: () => boolean): Promise<Ceiling | { why: string }> => ceilingsMade(await counted.ceilings(stopped), index);

class TileDesk {
  readonly el = h('div', {});
  private readonly told = h('p', { class: 'note', role: 'status' });
  constructor(private readonly set: CeilingSet, private readonly unit: ModelIndexData['lengthUnit'], private readonly solve: (set: CeilingSet) => void, rooms: HTMLElement) {
    const pick = (label: string, options: readonly (readonly [string, string])[], value: string, put: (v: string) => void): HTMLElement => {
      const el = h('select', {}, ...options.map(([v, text]) => h('option', { value: v }, text)));
      el.value = value;
      el.addEventListener('change', () => (put(el.value), this.keep()));
      return h('label', { class: 'field' }, h('span', {}, label), el);
    };
    this.el.append(
      pick('기구를 그리는 법', [['', '도면 기호와 범례'], ['rims', '위에서 본 둘레']], set.rims ? 'rims' : '', (v) => (v ? (set.rims = true) : delete set.rims)),
      pick('행거의 자리와 번호', [['', '그리지 않음'], ['hangs', '「덕트·배관 행거」의 것을 넣기']], set.hangs ? 'hangs' : '', (v) => (v ? (set.hangs = true) : delete set.hangs)),
      h('details', { class: 'groups', open: '' }, h('summary', {}, '천장판 나누기'), h('p', { class: 'hint' }, '판의 크기를 넣으면 방마다 나눔선을 긋고 온 판과 자른 판을 셉니다. 비워 두면 나누지 않습니다. 값은 이 브라우저에만 저장하고, 다른 파일에서도 씁니다.'), h('div', { class: 'mold-list' },
        this.field('w', '판의 긴 쪽'),
        this.field('h', '판의 짧은 쪽'),
        pick('시작하는 자리', [['mid', '가운데 맞춤'], ['corner', '방의 귀']], set.start ?? 'mid', (v) => (v === 'corner' ? (set.start = 'corner') : delete set.start)),
        pick('판의 긴 쪽의 방향', [['', '방의 긴 쪽을 따라'], ['across', '방의 긴 쪽을 가로질러']], set.across ? 'across' : '', (v) => (v ? (set.across = true) : delete set.across)))),
      rooms,
      this.told,
    );
  }
  private keep(): void {
    this.told.textContent = keepCeiling(this.set) ? '' : uiText('값을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
    this.solve({ ...this.set });
  }
  /** 길이를 넣는 칸(파일의 단위). 비우면 넣지 않은 것이다. Enter는 창의 저장이 아니라 이 칸을 마치는 것이다 */
  private field(key: 'w' | 'h', label: string): HTMLElement {
    const { set, unit: { name, toMetre } } = this;
    const k = toMetre > 0 && Number.isFinite(toMetre) ? toMetre : 1;
    const shown = (v: number | undefined): string => (v === undefined ? '' : String(Number((v / k).toFixed(4))));
    const el = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', value: shown(set[key]) });
    el.addEventListener('change', () => {
      const none = !el.value.trim();
      const { v, note } = none ? { v: undefined, note: '' } : readNumber(el.value, name);
      const m = v === undefined ? undefined : v * k;
      const bad = none ? '' : m === undefined ? note! : sizeFits(m) ? '' : `${fmtNum(Number((TILE_LEAST / k).toPrecision(4)))} ~ ${fmtNum(Number((TILE_MOST / k).toPrecision(6)))} ${name}`;
      bad ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid');
      if (bad) return void (this.told.textContent = m === undefined ? uiText(bad) : uiText(`판의 크기는 ${bad} 안이어야 합니다`));
      if (m === set[key]) return void (this.told.textContent = uiText(note ?? ''));
      if (m === undefined) delete set[key];
      else set[key] = m;
      this.keep();
    });
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      el.dispatchEvent(new Event('change'));
    });
    return h('label', { class: 'field' }, h('span', {}, label), h('span', { class: 'limit' }, el, data(name)));
  }
}

/** 창을 연다 */
export function saveCeilings(app: BoardApp): void {
  const { index } = app;
  boardDialog(app, {
    title: '천장도 저장',
    table: '천장도',
    which: 'ceilings',
    tail: 'ceiling-plan',
    hint: '층마다 천장 바로 아래에서 자르고 위를 올려다본 그림에 방마다의 천장 높이와 재료, 보의 밑, 등과 디퓨저와 스프링클러와 감지기와 점검구의 자리를 적습니다. 방향은 바닥 평면과 같습니다. 숨기거나 격리한 것과 상관없습니다.',
    early: '형상을 다 만든 뒤에 천장도를 저장할 수 있습니다.',
    busy: '방마다 위의 천장과 거기 달린 것을 재는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '천장도 CSV를 저장했습니다.', dxf: '천장도 DXF를 저장했습니다.', pdf: '천장도 PDF를 저장했습니다.' },
    scaled: true,
    find: async (host, stopped, counted) => {
      const found = await counted.ceilings(stopped);
      const made = ceilingsMade(found, index);
      if ('why' in made) return made;
      const { groups } = await tileRooms(host, found!.site);
      let turn = 0;
      return {
        ...made,
        panel: (redo) => {
          const again = (set?: CeilingSet): void => {
            const mine = ++turn;
            if (set) counted.ceilingSet = set;
            void counted.ceilings(() => stopped() || mine !== turn, groups.of).then((next) => {
              if (!next || mine !== turn || stopped()) return;
              const fresh = ceilingsMade(next, index);
              if (!('why' in fresh)) redo(fresh);
            });
          };
          const words = { title: '판의 크기가 다른 방', hint: '방을 골라 판의 두 쪽을 붙입니다. 나누지 않을 방에는 -를 붙입니다. 붙이지 않은 방은 위에 넣은 크기입니다. 값은 이 브라우저에만 저장합니다.', name: '붙일 판의 크기', eg: '예: 300 × 600', list: 'room-tiles', bad: (text: string): string => (tileText(text, index.lengthUnit) === undefined ? '두 쪽을 「300 × 600」처럼 넣어 주세요' : '') };
          return new TileDesk({ ...(counted.ceilingSet ?? readCeiling()) }, index.lengthUnit, again, groupPanel(groups, { symbol: 'm²', toSI: 1 }, () => again(), words)).el;
        },
      };
    },
  });
}
