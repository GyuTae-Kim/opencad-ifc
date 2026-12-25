/**
 * 「벽 종류표 저장(PDF·DXF·CSV)」의 창(83차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 벽을 재고 묶는 것은 walljobs.ts, 칸을 놓는 것은 wallsheet.ts.
 * 「맞춤」은 한 장에 다 들어가는 가장 큰 축척(1:5 ~ 1:20)이고, 한 장에 들어가지 않으면 1:10으로 여러 장이다: 12.5 mm의 마감이 종이에서 1 mm를 넘어야 켜로 보인다
 */
import type { ModelIndexData } from '../contracts';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import type { CutHost } from './cutjobs';
import { roughText } from './dxf';
import { fmtCount } from './format';
import { placeBoard } from './joinerydlg';
import { fileOf } from './plancut';
import { Sheet } from './sheet';
import type { WallsFound } from './walljobs';
import { WALL_PEN, WallBoard, type WallCounts } from './wallsheet';

/** 파일 이름의 꼬리 */
const WALLS_TAIL = 'wall-type-schedule';
/** 벽이 하나도 없을 때와, 물을 수 없을 때 */
const WALLS_EMPTY = '벽(IfcWall)이 없어 벽 종류표를 만들 수 없습니다.';
const WALLS_MUTE = '해석 기능이 멈춰 벽을 묻지 못했습니다. 벽 종류표를 만들 수 없습니다.';

/** 잰 뒤에 할 말들 */
export function wallsText(c: WallCounts, { survey, mute, curtains }: WallsFound, far: readonly string[] = []): string[] {
  const n = fmtCount;
  return [
    ...(c.off ? [`${n(c.off)}종류는 파일에 적힌 두께나 켜의 합이 형상의 두께와 다릅니다. 둘 다 적었습니다.`] : []),
    ...(c.differs ? [`벽 ${n(c.differs)}개는 파일에 적힌 수량이 형상과 다릅니다. 형상에서 잰 값을 적고, 모든 벽에 적혀 있는 수량은 그 합을 밑에 덧붙였습니다.`] : []),
    ...(c.unknown ? [`${n(c.unknown)}종류는 켜의 어느 쪽이 바깥인지 알 수 없어 파일에 적힌 차례로 적었습니다. 켜를 쌓는 쪽이 적혀 있지 않거나, 벽이 건물을 두르지 않습니다.`] : []),
    ...(c.bare ? [`벽 ${n(c.bare)}개는 형상이 없거나 닫혀 있지 않아 개수에만 넣었습니다.`] : []),
    ...(c.blind ? [`벽 ${n(c.blind)}개는 두 면을 정할 수 없어 길이와 넓이를 넣지 않고 부피만 더했습니다.`] : []),
    ...(survey.gone.size ? [`다른 벽과 같은 자리에 적힌 벽 ${n(survey.gone.size)}개는 세지 않았습니다.`] : []),
    ...(curtains ? [`커튼월 ${n(curtains)}개는 넣지 않았습니다.`] : []),
    ...(c.rough ? [roughText(c.rough)] : []),
    ...(mute.length ? [`해석 기능이 멈춰 벽을 세지 못한 겹친 파일: ${mute.join(' · ')}`] : []),
    ...(far.length ? [`아주 멀리 떨어져 있어 넣지 않은 겹친 파일: ${far.join(' · ')}`] : []),
  ];
}

/** 잰 벽들에서 벽 종류표를. 만들 것이 없으면 그 까닭 */
export function wallsMade(found: WallsFound | null, unit: ModelIndexData['lengthUnit'], over?: CutHost['over']): BoardMade | { why: string } {
  if (!found) return { why: WALLS_MUTE };
  if (!found.survey.kinds.length) return { why: WALLS_EMPTY };
  const feet = Sheet.feet(unit.toMetre);
  const board = new WallBoard(found, unit, (over?.names ?? []).filter((_, i) => [...found.survey.of.keys()].some((id) => fileOf(id) === i + 1)));
  return { board, pen: WALL_PEN, count: `벽 ${fmtCount(board.counts.kinds)}종류 ${fmtCount(board.counts.walls)}개를 적습니다.`, notes: wallsText(board.counts, found, over?.far), place: (type, ask) => placeBoard(board, type, ask, feet, feet ? [4, 24, 12] : [5, 20, 10]) };
}
/** 창을 연다 */
export function saveWalls(app: BoardApp): void {
  boardDialog(app, {
    title: '벽 종류표 저장',
    table: '벽 종류표',
    which: 'walls',
    tail: WALLS_TAIL,
    hint: '파일의 모든 벽(IfcWall)을 종류마다 셉니다. 숨기거나 격리한 것과 상관없습니다. 켜는 파일에 적힌 것이고, 길이와 넓이와 부피는 형상에서 잽니다. 층 평면에 같은 번호를 붙이려면 「벽 번호 넣기」를 켜세요.',
    early: '형상을 다 만든 뒤에 벽 종류표를 저장할 수 있습니다.',
    busy: '벽을 재는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '벽 종류표 CSV를 저장했습니다.', dxf: '벽 종류표 DXF를 저장했습니다.', pdf: '벽 종류표 PDF를 저장했습니다.' },
    scaled: true,
    find: async (host, stopped, counted) => wallsMade(await counted.walls(stopped), app.index.lengthUnit, host.over),
  });
}
