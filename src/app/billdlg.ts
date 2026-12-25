/**
 * 「물량 내역서 저장(PDF·DXF·CSV)」의 창(93차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 재료마다 모으는 것은 billjobs.ts, 표는 billsheet.ts, 단가를 기억하는 것은 billprices.ts.
 * 표에는 축척이 없어 용지와 방향만 고른다. 재료마다 단가와 할증률을 넣고, 그 재료가 든 요소만 화면에서 볼 수 있다
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import { type Measure, money, type Price } from './bill';
import type { BillFound } from './billjobs';
import { keepPrices, type PriceBook, readPrices } from './billprices';
import { BillBoard, type BillCounts, type ListBoard } from './billsheet';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import type { CutHost } from './cutjobs';
import { DeckBoard } from './decksheet';
import { data, h } from './dom';
import { fmtCount, fmtNum, readNumber } from './format';
import { FrameBoard } from './framesheet';
import { fileOf } from './plancut';
import { placeRooms } from './roomdlg';
import { RoomBoard } from './roomsheet';
import { WallBoard } from './wallsheet';

const PRICE_HINT = '부피나 넓이처럼 단가를 매길 것을 고르고 값을 넣으면 금액을 셈합니다. 할증은 양에 더하는 몫(%)입니다. 값은 재료의 이름마다 이 브라우저에만 저장하고, 같은 이름의 재료에 다시 씁니다.';
/** 파일 이름의 꼬리 */
const TAIL = 'quantity-takeoff';
const EMPTY = '재료를 셀 벽, 바닥, 기둥, 보, 문, 창이 없어 물량 내역서를 만들 수 없습니다.';
const MUTE = '해석 기능이 멈춰 재료를 묻지 못했습니다. 물량 내역서를 만들 수 없습니다.';

/** 파일에 적힌 수량(Qto_*)이 형상과 다른 것의 수 */
export function differsIn({ tables: { walls, decks, frames, stairs, rooms } }: BillFound, unit: ModelIndexData['lengthUnit']): number {
  return new WallBoard(walls, unit).counts.differs + new DeckBoard(decks, unit).counts.differs + new FrameBoard(frames, unit).counts.differs + new RoomBoard(rooms, unit).counts.differs + stairs.stairs.filter((s) => s.odd.length).length;
}
/** 잰 뒤에 할 말들 */
export function billText(c: BillCounts, found: BillFound, differs: number, far: readonly string[] = []): string[] {
  const n = fmtCount;
  return [
    ...(c.priced ? [`금액 합계는 ${money(c.sum)}입니다.`] : []),
    ...(c.priced && c.bare ? [`단가를 넣지 않은 재료 ${n(c.bare)}가지는 합계에 넣지 않았습니다.`] : []),
    ...(differs ? [`${n(differs)}개는 파일에 적힌 수량이 형상과 다릅니다. 이 표는 형상에서 잰 값입니다. 무엇이 다른지는 종류표에 있습니다.`] : []),
    ...(c.missed ? [`재료 ${n(c.missed)}가지에는 양을 재지 못한 요소가 있습니다. 비고에 번호와 수를 적었습니다.`] : []),
    ...(found.twins ? [`다른 것과 같은 자리에 두 번 적힌 요소 ${n(found.twins)}개는 한 번만 셌습니다.`] : []),
    ...(found.again.length ? [`방에 글로 적힌 마감 가운데 요소로 그려져 있거나 같은 이름의 재료가 이미 있는 것은 더하지 않았습니다: ${found.again.map(([name, rooms]) => `${name} ×${n(rooms)}`).join(' · ')}`] : []),
    ...(found.out.length ? [`재료로 세지 않은 설비와 가구: ${found.out.map(([cls, count]) => `${cls} ×${n(count)}`).join(' · ')}`] : []),
    ...(found.mute.length ? [`해석 기능이 멈춰 재료를 세지 못한 겹친 파일: ${found.mute.join(' · ')}`] : []),
    ...(far.length ? [`아주 멀리 떨어져 있어 넣지 않은 겹친 파일: ${far.join(' · ')}`] : []),
  ];
}

/** 모은 것에서 물량 내역서를. 만들 것이 없으면 그 까닭 */
export function billMade(found: BillFound | null, unit: ModelIndexData['lengthUnit'], over?: CutHost['over'], book: PriceBook = readPrices()): (BoardMade & { board: BillBoard }) | { why: string } {
  if (!found) return { why: MUTE };
  if (!found.parts.length) return { why: EMPTY };
  const board = new BillBoard(found, unit, book.prices, book.floors, (over?.names ?? []).filter((_, i) => found.parts.some((p) => fileOf(p.id) === i + 1)));
  const { counts: c } = board;
  return { board, count: c.joinery ? `재료 ${fmtCount(c.stuffs)}가지, 문과 창 ${fmtCount(c.joinery)}가지를 적습니다.` : `재료 ${fmtCount(c.stuffs)}가지를 적습니다.`, notes: billText(c, found, differsIn(found, unit), over?.far), place: (type, ask) => placeRooms(board, type, ask) };
}

/** 층마다 나눌지와, 단가와 할증률을 넣는 칸들(94차 설비 물량표도 쓴다) */
export function pricePanel(board: Pick<ListBoard, 'rows' | 'nameOf' | 'kindOf'>, book: PriceBook, redo: () => void, show: ((ids: readonly ExpressId[]) => void) | undefined, hint = PRICE_HINT): HTMLElement {
  const told = h('p', { class: 'note', role: 'status' });
  const keep = (): void => {
    if (!keepPrices(book)) told.textContent = '단가를 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.';
    redo();
  };
  const floors = h('input', { type: 'checkbox' });
  floors.checked = book.floors;
  floors.addEventListener('change', () => {
    book.floors = floors.checked;
    keep();
  });
  const rows = board.rows.map((row, i) => {
    const was = book.prices.get(row.key);
    const name = data(board.nameOf(row));
    name.id = `bill-${i}`;
    const by = h('select', { 'aria-labelledby': `bill-${i} bill-by` }, ...row.lines.map((l) => h('option', { value: l.measure, translate: 'no' }, `${board.kindOf(l.measure)}: ${fmtNum(l.total)}`)));
    const field = (label: string, of: string, v: number | undefined): HTMLInputElement => h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', value: v === undefined ? '' : String(v), placeholder: label, 'aria-labelledby': `bill-${i} ${of}` });
    const price = field('단가', 'bill-price', was?.price);
    const waste = field('할증 %', 'bill-waste', was?.waste || undefined);
    if (was && row.lines.some((l) => l.measure === was.by)) by.value = was.by;
    /** 쓰는 동안에도 셈한다. 잘못은 칸을 마칠 때 말한다 */
    const read = (el: HTMLInputElement, mine: boolean, done: boolean): number | undefined | null => {
      const { v, note } = el.value.trim() ? readNumber(el.value, el === waste ? '%' : '') : { v: undefined, note: '' };
      const bad = el.value.trim() && v === undefined ? note! : v !== undefined && v < 0 ? '0 이상으로 넣어 주세요' : '';
      if (mine && (done || !bad)) {
        told.textContent = bad || (note ?? '');
        bad ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid');
      }
      return bad ? null : v;
    };
    const apply = (el: HTMLInputElement | null, done: boolean): void => {
      const [p, w] = [read(price, el === price, done), read(waste, el === waste, done)];
      if (p === null || w === null) return;
      const now: Price | undefined = p === undefined ? undefined : { by: by.value as Measure, price: p, waste: w ?? 0 };
      const old = book.prices.get(row.key);
      if (JSON.stringify(now) === JSON.stringify(old)) return;
      // 고친 것이 맨 뒤로(오래전 것부터 버린다)
      book.prices.delete(row.key);
      if (now) book.prices.set(row.key, now);
      keep();
    };
    by.addEventListener('change', () => apply(null, true));
    for (const el of [price, waste]) {
      el.addEventListener('input', () => apply(el, false));
      el.addEventListener('change', () => apply(el, true));
      // Enter는 창의 저장이 아니라 이 칸을 마치는 것이다
      el.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        apply(el, true);
      });
    }
    const own = [...row.ids].filter((id) => !fileOf(id));
    const see = h('button', { type: 'button', 'aria-labelledby': `bill-${i} bill-see-${i}`, disabled: !own.length }, h('span', { id: `bill-see-${i}` }, '모형에서 보기'));
    see.addEventListener('click', () => show?.(own));
    if (!row.lines.length) by.disabled = price.disabled = waste.disabled = true;
    return h('div', { class: 'priced' }, name, by, price, waste, ...(show ? [see] : []));
  });
  const list = h(
    'details',
    { class: 'groups' },
    h('summary', {}, '단가와 할증 넣기'),
    h('p', { class: 'hint' }, hint),
    h('div', { class: 'price-list' }, h('div', { class: 'priced heads' }, ...([['bill-by', '단가를 매길 것'], ['bill-price', '단가'], ['bill-waste', '할증 %']] as const).map(([id, text]) => h('span', { id }, text))), ...rows),
    told,
  );
  return h('div', {}, h('label', { class: 'inline' }, floors, h('span', {}, '층마다 나눠 적기')), list);
}

/** 창을 연다 */
export function saveBill(app: BoardApp): void {
  const unit = app.index.lengthUnit;
  boardDialog(app, {
    title: '물량 내역서 저장',
    table: '물량 내역서',
    which: 'bill',
    tail: TAIL,
    hint: '재료마다 부피, 넓이, 길이, 무게, 개수를 어느 표의 어느 번호에서 온 것인지와 함께 적습니다. 서로 파고든 자리와 두 번 적힌 것은 한 번만 셉니다. 숨기거나 격리한 것과 상관없습니다.',
    early: '형상을 다 만든 뒤에 물량 내역서를 저장할 수 있습니다.',
    busy: '재료마다의 양을 모으는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '물량 내역서 CSV를 저장했습니다.', dxf: '물량 내역서 DXF를 저장했습니다.', pdf: '물량 내역서 PDF를 저장했습니다.' },
    find: async (host, stopped, counted) => {
      const found = await counted.bill(stopped);
      const book = readPrices();
      const made = billMade(found, unit, host.over, book);
      if ('why' in made) return made;
      return { ...made, panel: (redo, close) => pricePanel(made.board, book, () => redo(billMade(found, unit, host.over, book) as BoardMade), app.show && ((ids) => (close(), app.show!(ids)))) };
    },
  });
}
