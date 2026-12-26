/**
 * 「방 마감표 저장(PDF·DXF·CSV)」의 창(82차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 방을 재는 것은 roomgauge.ts, 표를 놓는 것은 roomsheet.ts.
 * 표에는 축척이 없어 용지와 방향만 고른다
 */
import type { ModelIndexData } from '../contracts';
import { boardDialog, type BoardApp, type BoardMade, type BoardMemo } from './boarddlg';
import type { CutHost } from './cutjobs';
import { isFoot, sayer } from './footinch';
import { fmtCount, fmtLength } from './format';
import type { Placed } from './joinerydlg';
import type { Type } from './pdftext';
import { fileOf } from './plancut';
import { roomsIn, type RoomsFound } from './roomjobs';
import { RoomBoard } from './roomsheet';
import { papersOf, Sheet, type SheetAsk, type Steps } from './sheet';

/** 파일 이름의 꼬리 */
const ROOMS_TAIL = 'room-finish-schedule';
/** 방이 하나도 없을 때와, 물을 수 없을 때 */
const ROOMS_EMPTY = '방 요소(IfcSpace)가 없어 방 마감표를 만들 수 없습니다. 벽으로 닫힌 빈칸은 번호와 이름이 없고 샤프트와 가를 수 없어 방으로 세지 않습니다.';
const ROOMS_MUTE = '해석 기능이 멈춰 방을 묻지 못했습니다. 방 마감표를 만들 수 없습니다.';

/** 잰 뒤에 할 말들 */
export function roomsText(c: RoomBoard['counts'], found: RoomsFound, unit: ModelIndexData['lengthUnit'], far: readonly string[] = []): string[] {
  const n = fmtCount;
  const long = (m: number): string => (isFoot(unit.toMetre) ? sayer(unit.toMetre, 0)([m / unit.toMetre])[0]! : fmtLength(m, unit));
  return [
    ...(c.differs ? [`방 ${n(c.differs)}개는 파일에 적힌 수량이 형상과 다릅니다. 형상에서 잰 값을 적고, 적힌 값을 그 밑에 덧붙였습니다.`] : []),
    ...(c.into.rooms ? [`방 ${n(c.into.rooms)}개는 윤곽이 벽 속으로 들어갔습니다(가장 깊은 데 ${long(c.into.most)}). 벽의 가운데 선까지 그린 방입니다. 넓이와 둘레는 그 윤곽의 것입니다.`] : []),
    ...(c.shy.rooms ? [`방 ${n(c.shy.rooms)}개는 윤곽이 벽면에 못 미칩니다(가장 먼 데 ${long(c.shy.most)}). 마감 면까지 그린 방입니다. 넓이와 둘레는 그 윤곽의 것입니다.`] : []),
    ...(c.open ? [`방 ${n(c.open)}개는 옆방과 벽 없이 트여 있습니다. 트인 데는 벽 넓이에 넣지 않았습니다.`] : []),
    ...(c.loose ? [`방 ${n(c.loose)}개는 곁에 벽이 없어 옆면을 모두 벽 넓이로 셌습니다.`] : []),
    ...(c.bare ? [`방 ${n(c.bare)}개는 형상이 없습니다. 파일에 적힌 값만 적고 합에는 넣지 않았습니다.`] : []),
    ...(c.covered ? [] : ['마감이 적힌 방이 없어 마감 칸은 넣지 않았습니다.']),
    ...(found.parted ? [`부분으로 나눠 적은 방 ${n(found.parted)}개는 그 부분만 셌습니다.`] : []),
    ...(found.gross ? [`층의 연면적을 적은 방 요소 ${n(found.gross)}개는 넣지 않았습니다.`] : []),
    ...(found.twins ? [`다른 파일과 같은 자리에 적힌 방 ${n(found.twins)}개는 한 번만 셌습니다.`] : []),
    ...(found.mute.length ? [`해석 기능이 멈춰 방을 세지 못한 겹친 파일: ${found.mute.join(' · ')}`] : []),
    ...(far.length ? [`아주 멀리 떨어져 있어 넣지 않은 겹친 파일: ${far.join(' · ')}`] : []),
  ];
}

/** 축척이 없는 표(93차부터 물량 내역서도)를 이 용지에서 장수가 가장 적은 방향으로. 어느 쪽으로도 들어가지 않으면 null */
export function* placeRooms(board: Pick<RoomBoard, 'lay'>, type: Type, ask: Pick<SheetAsk, 'paper' | 'way'>): Steps<Placed | null> {
  let best: Placed | null = null;
  // 축척이 없는 표라 종이의 mm만 맞춘다
  const at = 100;
  for (const paper of papersOf(ask)) {
    const { w, h: high } = Sheet.area(paper, 0);
    const pages = yield* board.lay(Sheet.pen(type, at), { w: (w * at) / 1000, h: (high * at) / 1000 });
    if (pages && (!best || pages.length < best.pages.length)) best = { paper, scale: at, pages };
  }
  return best;
}

/** 잰 방들에서 마감표를. 만들 것이 없으면 그 까닭 */
export function roomsMade(found: RoomsFound | null, unit: ModelIndexData['lengthUnit'], over?: CutHost['over']): BoardMade | { why: string } {
  if (!found) return { why: ROOMS_MUTE };
  if (!found.rooms.length) return { why: ROOMS_EMPTY };
  const board = new RoomBoard(found, unit, (over?.names ?? []).filter((_, i) => found.rooms.some((r) => fileOf(r.id) === i + 1)));
  return { board, count: `방 ${fmtCount(board.counts.rooms)}개를 적습니다.`, notes: roomsText(board.counts, found, unit, over?.far), place: (type, ask) => placeRooms(board, type, ask) };
}
/** 창을 연다 */
export function saveRooms(app: BoardApp & { memo: BoardMemo }): void {
  const unit = app.index.lengthUnit;
  boardDialog(app, {
    title: '방 마감표 저장',
    table: '방 마감표',
    which: 'rooms',
    tail: ROOMS_TAIL,
    hint: '파일의 모든 방(IfcSpace)을 층마다 적습니다. 숨기거나 격리한 것과 상관없습니다. 넓이와 둘레는 방의 형상에서 재고, 문과 창의 번호는 창호표와 같습니다.',
    early: '형상을 다 만든 뒤에 방 마감표를 저장할 수 있습니다.',
    busy: '방을 재는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '방 마감표 CSV를 저장했습니다.', dxf: '방 마감표 DXF를 저장했습니다.', pdf: '방 마감표 PDF를 저장했습니다.' },
    find: async (host, stopped, counted) => roomsMade(await roomsIn(host, stopped, (_, s) => counted.joinery(s)), unit, host.over),
  });
}
