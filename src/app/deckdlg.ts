/**
 * 「바닥·지붕·천장 종류표 저장(PDF·DXF·CSV)」의 창(88차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 모으고 묶는 것은 deckjobs.ts, 칸을 놓는 것은 decksheet.ts.
 * 「맞춤」은 벽 종류표와 같다: 한 장에 다 들어가는 가장 큰 축척(1:5 ~ 1:20)이고, 한 장에 들어가지 않으면 1:10으로 여러 장이다
 */
import type { ModelIndexData } from '../contracts';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import type { CutHost } from './cutjobs';
import type { DecksFound } from './deckjobs';
import { DECK_PEN, DeckBoard, type DeckCounts } from './decksheet';
import { roughText } from './dxf';
import { fmtCount, fmtNum } from './format';
import { placeBoard } from './joinerydlg';
import { fileOf } from './plancut';
import { Sheet } from './sheet';

/** 파일 이름의 꼬리 */
const DECKS_TAIL = 'floor-roof-ceiling-schedule';
/** 아무것도 없을 때와, 물을 수 없을 때 */
const DECKS_EMPTY = '바닥판(IfcSlab)과 지붕(IfcRoof)과 천장(IfcCovering)이 없어 바닥·지붕·천장 종류표를 만들 수 없습니다.';
const DECKS_MUTE = '해석 기능이 멈춰 바닥과 지붕과 천장을 묻지 못했습니다. 바닥·지붕·천장 종류표를 만들 수 없습니다.';

/** 잰 뒤에 할 말들 */
export function decksText(c: DeckCounts, { twins, lap, roofs, stairs, others, mute, volume }: DecksFound, far: readonly string[] = []): string[] {
  const n = fmtCount;
  const more = Number((lap / volume.toSI).toPrecision(2));
  return [
    ...(c.off ? [`${n(c.off)}종류는 파일에 적힌 두께나 켜의 합이 형상의 두께와 다릅니다. 둘 다 적었습니다.`] : []),
    ...(c.differs ? [`바닥·지붕·천장 ${n(c.differs)}개는 파일에 적힌 수량이 형상과 다릅니다. 형상에서 잰 값을 적고, 모두에 적혀 있는 수량은 그 합을 밑에 덧붙였습니다.`] : []),
    ...(roofs ? [`지붕(IfcRoof) ${n(roofs)}개는 파일에 적힌 넓이가 그것을 이루는 지붕판들을 형상에서 재어 더한 것과 다릅니다.`] : []),
    ...(c.unknown ? [`${n(c.unknown)}종류는 켜의 어느 쪽이 위인지 적혀 있지 않아 파일에 적힌 차례로 적었습니다.`] : []),
    ...(c.sloped ? [`기운 것 ${n(c.sloped)}개는 면을 따라 잰 넓이와 위에서 본 넓이를 둘 다 적었습니다.`] : []),
    ...(c.uneven ? [`두께가 고르지 않은 것 ${n(c.uneven)}개는 윗면의 넓이와, 가장 얇은 데와 두꺼운 데의 두께를 적었습니다.`] : []),
    ...(more > 0 ? [`판끼리 서로 겹친 데는 빼지 않았습니다. 두 번 더해진 부피는 모두 약 ${fmtNum(more)} ${volume.symbol}입니다.`] : []),
    ...(c.open ? [`바닥·지붕·천장 ${n(c.open)}개는 닫혀 있지 않거나 입체끼리 겹쳐 부피를 넣지 않고 넓이만 더했습니다.`] : []),
    ...(c.bare ? [`바닥·지붕·천장 ${n(c.bare)}개는 형상이 없어 개수에만 넣었습니다.`] : []),
    ...(twins ? [`다른 바닥이나 지붕이나 천장과 같은 자리에 적힌 것 ${n(twins)}개는 세지 않았습니다.`] : []),
    ...(stairs ? [`계단이나 경사로를 이루는 바닥판 ${n(stairs)}개는 넣지 않았습니다.`] : []),
    ...(others ? [`바닥·지붕·천장이 아닌 마감(IfcCovering) ${n(others)}개는 넣지 않았습니다.`] : []),
    ...(c.rough ? [roughText(c.rough)] : []),
    ...(mute.length ? [`해석 기능이 멈춰 바닥과 지붕과 천장을 세지 못한 겹친 파일: ${mute.join(' · ')}`] : []),
    ...(far.length ? [`아주 멀리 떨어져 있어 넣지 않은 겹친 파일: ${far.join(' · ')}`] : []),
  ];
}

/** 모은 것에서 바닥 · 지붕 · 천장 종류표를. 만들 것이 없으면 그 까닭 */
export function decksMade(found: DecksFound | null, unit: ModelIndexData['lengthUnit'], over?: CutHost['over']): BoardMade | { why: string } {
  if (!found) return { why: DECKS_MUTE };
  if (!found.survey.kinds.length) return { why: DECKS_EMPTY };
  const feet = Sheet.feet(unit.toMetre);
  const board = new DeckBoard(found, unit, (over?.names ?? []).filter((_, i) => [...found.survey.of.keys()].some((id) => fileOf(id) === i + 1)));
  const { kinds, items } = board.counts;
  const n = fmtCount;
  return {
    board,
    pen: DECK_PEN,
    count: `바닥 ${n(kinds[0])}종류 ${n(items[0])}개, 지붕 ${n(kinds[1])}종류 ${n(items[1])}개, 천장 ${n(kinds[2])}종류 ${n(items[2])}개를 적습니다.`,
    notes: decksText(board.counts, found, over?.far),
    place: (type, ask) => placeBoard(board, type, ask, feet, feet ? [4, 24, 12] : [5, 20, 10]),
  };
}
/** 창을 연다 */
export function saveDecks(app: BoardApp): void {
  boardDialog(app, {
    title: '바닥·지붕·천장 종류표 저장',
    table: '바닥·지붕·천장 종류표',
    which: 'decks',
    tail: DECKS_TAIL,
    hint: '파일의 모든 바닥판(IfcSlab)과 지붕(IfcRoof)과 바닥·지붕·천장 마감(IfcCovering)을 종류마다 셉니다. 숨기거나 격리한 것과 상관없습니다. 켜는 파일에 적힌 것이고, 두께와 넓이와 부피는 형상에서 잽니다. 층 평면에 같은 번호를 붙이려면 「바닥·지붕·천장 번호 넣기」를 켜세요.',
    early: '형상을 다 만든 뒤에 바닥·지붕·천장 종류표를 저장할 수 있습니다.',
    busy: '바닥과 지붕과 천장을 재는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '바닥·지붕·천장 종류표 CSV를 저장했습니다.', dxf: '바닥·지붕·천장 종류표 DXF를 저장했습니다.', pdf: '바닥·지붕·천장 종류표 PDF를 저장했습니다.' },
    scaled: true,
    find: async (host, stopped, counted) => decksMade(await counted.decks(stopped), app.index.lengthUnit, host.over),
  });
}
