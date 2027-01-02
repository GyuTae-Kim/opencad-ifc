/**
 * 「물량 내역서 저장(PDF·DXF·CSV)」의 창(93차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 재료마다 모으는 것은 billjobs.ts, 표는 billsheet.ts, 재료의 장부를 넣는 칸은 pricepanel.ts(99차에 여기서 옮김), 기억하는 것은 billprices.ts.
 * 표에는 축척이 없어 용지와 방향만 고른다. 재료마다 단가 · 할증률 · 밀도 · 공종을 넣고, 그 재료가 든 요소만 화면에서 볼 수 있다
 */
import type { ModelIndexData } from '../contracts';
import type { BillFound } from './billjobs';
import { type PriceBook, readPrices } from './billprices';
import { BillBoard, type BillCounts } from './billsheet';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import type { CutHost } from './cutjobs';
import { DeckBoard } from './decksheet';
import { fmtCount } from './format';
import { FrameBoard } from './framesheet';
import type { Cash } from './money';
import { fileOf } from './plancut';
import { costText, pricePanel } from './pricepanel';
import { placeRooms } from './roomdlg';
import { RoomBoard } from './roomsheet';
import { WallBoard } from './wallsheet';

/** 파일 이름의 꼬리 */
const TAIL = 'quantity-takeoff';
const EMPTY = '재료를 셀 벽, 바닥, 기둥, 보, 문, 창이 없어 물량 내역서를 만들 수 없습니다.';
const MUTE = '해석 기능이 멈춰 재료를 묻지 못했습니다. 물량 내역서를 만들 수 없습니다.';

/** 파일에 적힌 수량(Qto_*)이 형상과 다른 것의 수 */
export function differsIn({ tables: { walls, decks, frames, stairs, rooms } }: BillFound, unit: ModelIndexData['lengthUnit']): number {
  return new WallBoard(walls, unit).counts.differs + new DeckBoard(decks, unit).counts.differs + new FrameBoard(frames, unit).counts.differs + new RoomBoard(rooms, unit).counts.differs + stairs.stairs.filter((s) => s.odd.length).length;
}
/** 잰 뒤에 할 말들 */
export function billText(c: BillCounts, found: BillFound, differs: number, far: readonly string[] = [], cash: Cash = {}): string[] {
  const n = fmtCount;
  return [
    ...(c.molds ? [`거푸집의 갈래 ${n(c.molds)}가지를 함께 적습니다. 무엇을 넣고 뺄지는 「거푸집 넓이표 저장」의 창에서 고른 것입니다.`] : []),
    ...(c.soils ? [found.landed ? `흙의 줄 ${n(c.soils)}개를 함께 적습니다. 지금 땅은 넣은 점이나 모형의 지형으로 본 것입니다. 이 파일에 맞지 않으면 「터파기와 되메우기」의 창에서 고치세요.` : `흙의 줄 ${n(c.soils)}개를 함께 적습니다. 지금 땅의 높이를 ${found.groundAt ?? ''}로 본 것입니다. 이 파일에 맞지 않으면 「터파기와 되메우기」의 창에서 고치세요.`] : []),
    ...(found.soilSaid ? [found.soilSaid] : []),
    ...(found.dry ? ['「물량 내역서에도 적기」를 켰지만 터파기를 셈하지 못해 흙의 줄을 넣지 못했습니다. 「터파기와 되메우기」의 창에서 빈 값을 넣어 주세요.'] : []),
    ...costText(c, cash),
    ...(c.skips.price ? [`단가를 넣지 않은 재료 ${n(c.skips.price)}가지는 합계에 넣지 않았습니다.`] : []),
    ...(c.heavy ? [`재료 ${n(c.heavy)}가지는 파일에 적힌 무게가 부피 × 밀도와 다릅니다. 비고에 두 값을 적었습니다.`] : []),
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
  const board = new BillBoard(found, unit, book, (over?.names ?? []).filter((_, i) => found.parts.some((p) => fileOf(p.id) === i + 1)));
  const { counts: c } = board;
  return { board, count: c.joinery ? `재료 ${fmtCount(c.stuffs)}가지, 문과 창 ${fmtCount(c.joinery)}가지를 적습니다.` : `재료 ${fmtCount(c.stuffs)}가지를 적습니다.`, notes: billText(c, found, differsIn(found, unit), over?.far, book.cash), place: (type, ask) => placeRooms(board, type, ask) };
}

/** 창을 연다 */
export function saveBill(app: BoardApp): void {
  const unit = app.index.lengthUnit;
  boardDialog(app, {
    title: '물량 내역서 저장',
    table: '물량 내역서',
    which: 'bill',
    tail: TAIL,
    hint: '재료마다 부피, 넓이, 길이, 무게, 개수를 어느 표의 어느 번호에서 온 것인지와 함께 적습니다. 단가를 넣으면 견적이 됩니다. 서로 파고든 자리와 두 번 적힌 것은 한 번만 셉니다. 숨기거나 격리한 것과 상관없습니다.',
    early: '형상을 다 만든 뒤에 물량 내역서를 저장할 수 있습니다.',
    busy: '재료마다의 양을 모으는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '물량 내역서 CSV를 저장했습니다.', dxf: '물량 내역서 DXF를 저장했습니다.', pdf: '물량 내역서 PDF를 저장했습니다.' },
    find: async (host, stopped, counted) => {
      const found = await counted.billed(stopped);
      const book = (counted.prices = readPrices());
      const made = billMade(found, unit, host.over, book);
      if ('why' in made) return made;
      const redone = (redo: (next: BoardMade) => void): BillBoard => ((next) => (redo(next), next.board))(billMade(found, unit, host.over, book) as BoardMade & { board: BillBoard });
      return { ...made, panel: (redo, close) => pricePanel(made.board, book, { redo: () => redone(redo), show: app.show && ((ids) => (close(), app.show!(ids))), currency: found!.currency }) };
    },
  });
}
