/**
 * 「설비 물량표 저장(PDF·DXF·CSV)」의 창(94차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 모으는 것은 servicejobs.ts, 표는 servicesheet.ts, 재료의 장부를 넣는 칸과 그것을 기억하는 것은 물량 내역서(pricepanel.ts · billprices.ts)와 같다.
 */
import type { ModelIndexData } from '../contracts';
import { type PriceBook, readPrices } from './billprices';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import type { CutHost } from './cutjobs';
import { fmtCount } from './format';
import type { Cash } from './money';
import { fileOf } from './plancut';
import { costText, pricePanel } from './pricepanel';
import { placeRooms } from './roomdlg';
import type { ServicesFound } from './servicejobs';
import { ServiceBoard } from './servicesheet';

const EMPTY = '배관, 덕트, 전선관, 기구가 없어 설비 물량표를 만들 수 없습니다.';
const MUTE = '해석 기능이 멈춰 설비를 묻지 못했습니다. 설비 물량표를 만들 수 없습니다.';

const PRICE_HINT = '길이나 겉넓이처럼 단가를 매길 것을 고르고 값을 넣으면 금액을 셈합니다. 할증은 양에 더하는 몫(%)입니다. 음수인 단가는 공제입니다. 값은 품목마다 이 브라우저에만 저장하고, 같은 품목이면 다른 파일에서도 씁니다.';

/** 잰 뒤에 할 말들 */
function serviceText(board: ServiceBoard, found: ServicesFound, far: readonly string[] = [], cash: Cash = {}): string[] {
  const n = fmtCount;
  const { counts: c } = board;
  const t = board.tally();
  return [
    ...costText(c, cash),
    ...(c.skips.price ? [`단가를 넣지 않은 품목 ${n(c.skips.price)}가지는 합계에 넣지 않았습니다.`] : []),
    ...(t.loose ? [`계통이 적히지 않은 것은 ${n(t.loose)}개입니다. 「계통 없음」으로 적었습니다.`] : []),
    ...(!found.ported ? ['포트가 적혀 있지 않아 끊긴 관이 있는지는 알 수 없습니다.'] : found.lone ? [`포트가 적혀 있는데 아무것과도 이어지지 않은 것은 ${n(found.lone)}개입니다.`] : []),
    ...(t.differs ? [`${n(t.differs)}개는 파일에 적힌 길이나 치수가 형상과 다릅니다. 이 표는 형상에서 잰 값입니다. 비고에 적었습니다.`] : []),
    ...(c.missed ? [`품목 ${n(c.missed)}가지에는 길이나 겉넓이를 재지 못한 것이 있습니다. 비고에 계통과 수를 적었습니다.`] : []),
    ...(t.blind ? [`이음쇠 ${n(t.blind)}개는 닿은 관이 없는 입구가 있어 크기를 다 적지 못했습니다.`] : []),
    ...(found.twins ? [`다른 것과 같은 자리에 두 번 적힌 요소 ${n(found.twins)}개는 한 번만 셌습니다.`] : []),
    ...(found.mute.length ? [`해석 기능이 멈춰 설비를 세지 못한 겹친 파일: ${found.mute.join(' · ')}`] : []),
    ...(far.length ? [`아주 멀리 떨어져 있어 넣지 않은 겹친 파일: ${far.join(' · ')}`] : []),
  ];
}

/** 모은 것에서 설비 물량표를. 만들 것이 없으면 그 까닭 */
export function servicesMade(found: ServicesFound | null, unit: ModelIndexData['lengthUnit'], over?: CutHost['over'], book: PriceBook = readPrices()): (BoardMade & { board: ServiceBoard }) | { why: string } {
  if (!found) return { why: MUTE };
  if (!found.parts.length) return { why: EMPTY };
  const board = new ServiceBoard(found, unit, book, (over?.names ?? []).filter((_, i) => found.parts.some((p) => fileOf(p.id) === i + 1)));
  return { board, count: `설비 ${fmtCount(found.parts.length)}개를 품목 ${fmtCount(board.rows.length)}가지로 적습니다.`, notes: serviceText(board, found, over?.far, book.cash), place: (type, ask) => placeRooms(board, type, ask) };
}

/** 창을 연다 */
export function saveServices(app: BoardApp): void {
  const unit = app.index.lengthUnit;
  boardDialog(app, {
    title: '설비 물량표 저장',
    table: '설비 물량표',
    which: 'services',
    tail: 'services',
    hint: '배관, 덕트, 전선관, 보온의 길이와 겉넓이를 크기마다, 이음쇠와 밸브와 기구의 수를 종류마다 적고 계통마다 나눕니다. 크기와 길이는 형상에서 잽니다. 숨기거나 격리한 것과 상관없습니다.',
    early: '형상을 다 만든 뒤에 설비 물량표를 저장할 수 있습니다.',
    busy: '설비마다의 크기와 길이를 재는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '설비 물량표 CSV를 저장했습니다.', dxf: '설비 물량표 DXF를 저장했습니다.', pdf: '설비 물량표 PDF를 저장했습니다.' },
    find: async (host, stopped, counted) => {
      const found = await counted.services(stopped);
      const book = (counted.prices = readPrices());
      const made = servicesMade(found, unit, host.over, book);
      if ('why' in made) return made;
      const redone = (redo: (next: BoardMade) => void): ServiceBoard => ((next) => (redo(next), next.board))(servicesMade(found, unit, host.over, book) as BoardMade & { board: ServiceBoard });
      return { ...made, panel: (redo, close) => pricePanel(made.board, book, { redo: () => redone(redo), show: app.show && ((ids) => (close(), app.show!(ids))), hint: PRICE_HINT }) };
    },
  });
}
