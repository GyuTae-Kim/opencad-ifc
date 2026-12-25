/**
 * 「기둥·보 일람표 저장(PDF·DXF·CSV)」의 창(86차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 기둥과 보를 모으고 묶는 것은 framejobs.ts, 칸을 놓는 것은 framesheet.ts.
 * 「맞춤」은 한 장에 다 들어가는 가장 큰 축척(1:5 ~ 1:50)이고, 한 장에 들어가지 않으면 1:20으로 여러 장이다: 두께 8 mm의 웨브가 종이에서 0.4 mm다
 */
import type { ModelIndexData } from '../contracts';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import type { CutHost } from './cutjobs';
import { roughText } from './dxf';
import { fmtCount, fmtNum } from './format';
import type { FramesFound } from './framejobs';
import { FRAME_PEN, FrameBoard, type FrameCounts } from './framesheet';
import { placeBoard } from './joinerydlg';
import { fileOf } from './plancut';
import { Sheet } from './sheet';

/** 파일 이름의 꼬리 */
const FRAMES_TAIL = 'column-beam-schedule';
/** 기둥도 보도 없을 때와, 물을 수 없을 때 */
const FRAMES_EMPTY = '기둥(IfcColumn)과 보(IfcBeam)가 없어 기둥·보 일람표를 만들 수 없습니다.';
const FRAMES_MUTE = '해석 기능이 멈춰 기둥과 보를 묻지 못했습니다. 기둥·보 일람표를 만들 수 없습니다.';

/** 잰 뒤에 할 말들 */
export function framesText(c: FrameCounts, { twins, lap, members, mute, volume }: FramesFound, far: readonly string[] = []): string[] {
  const n = fmtCount;
  const more = Number((lap / volume.toSI).toPrecision(2));
  return [
    ...(c.differs ? [`기둥과 보 ${n(c.differs)}개는 파일에 적힌 수량이 형상과 다릅니다. 형상에서 잰 값을 적고, 모두에 적혀 있는 수량은 그 합을 밑에 덧붙였습니다.`] : []),
    ...(more > 0 ? [`기둥과 보가 서로 겹친 데는 빼지 않았습니다. 두 번 더해진 부피는 모두 약 ${fmtNum(more)} ${volume.symbol}입니다.`] : []),
    ...(c.varies ? [`기둥과 보 ${n(c.varies)}개는 길이를 따라 단면이 달라집니다. 가장 큰 데를 그렸습니다.`] : []),
    ...(c.bent ? [`굽거나 꺾인 기둥과 보 ${n(c.bent)}개의 길이는 단면의 가운데를 따라 잰 것입니다.`] : []),
    ...(c.bare ? [`기둥과 보 ${n(c.bare)}개는 형상이 없거나 닫혀 있지 않아 개수에만 넣었습니다.`] : []),
    ...(c.blind ? [`기둥과 보 ${n(c.blind)}개는 축과 단면을 알 수 없어 길이를 넣지 않고 부피만 더했습니다.`] : []),
    ...(twins ? [`다른 기둥이나 보와 같은 자리에 적힌 것 ${n(twins)}개는 세지 않았습니다.`] : []),
    ...(members ? [`그 밖의 부재(IfcMember) ${n(members)}개는 넣지 않았습니다.`] : []),
    ...(c.rough ? [roughText(c.rough)] : []),
    ...(mute.length ? [`해석 기능이 멈춰 기둥과 보를 세지 못한 겹친 파일: ${mute.join(' · ')}`] : []),
    ...(far.length ? [`아주 멀리 떨어져 있어 넣지 않은 겹친 파일: ${far.join(' · ')}`] : []),
  ];
}

/** 모은 것에서 기둥 · 보 일람표를. 만들 것이 없으면 그 까닭 */
export function framesMade(found: FramesFound | null, unit: ModelIndexData['lengthUnit'], over?: CutHost['over']): BoardMade | { why: string } {
  if (!found) return { why: FRAMES_MUTE };
  if (!found.survey.kinds.length) return { why: FRAMES_EMPTY };
  const feet = Sheet.feet(unit.toMetre);
  const board = new FrameBoard(found, unit, (over?.names ?? []).filter((_, i) => [...found.survey.of.keys()].some((id) => fileOf(id) === i + 1)));
  const { kinds, columns, beams } = board.counts;
  return {
    board,
    pen: FRAME_PEN,
    count: `기둥 ${fmtCount(kinds[0])}종류 ${fmtCount(columns)}개와 보 ${fmtCount(kinds[1])}종류 ${fmtCount(beams)}개를 적습니다.`,
    notes: framesText(board.counts, found, over?.far),
    place: (type, ask) => placeBoard(board, type, ask, feet, feet ? [4, 48, 24] : [5, 50, 20]),
  };
}
/** 창을 연다 */
export function saveFrames(app: BoardApp): void {
  boardDialog(app, {
    title: '기둥·보 일람표 저장',
    table: '기둥·보 일람표',
    which: 'frames',
    tail: FRAMES_TAIL,
    hint: '파일의 모든 기둥(IfcColumn)과 보(IfcBeam)를 종류마다 셉니다. 숨기거나 격리한 것과 상관없습니다. 단면과 길이와 부피는 형상에서 잽니다. 층 평면에 같은 번호를 붙이려면 「기둥·보 번호 넣기」를 켜세요.',
    early: '형상을 다 만든 뒤에 기둥·보 일람표를 저장할 수 있습니다.',
    busy: '기둥과 보를 재는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '기둥·보 일람표 CSV를 저장했습니다.', dxf: '기둥·보 일람표 DXF를 저장했습니다.', pdf: '기둥·보 일람표 PDF를 저장했습니다.' },
    scaled: true,
    find: async (host, stopped, counted) => framesMade(await counted.frames(stopped), app.index.lengthUnit, host.over),
  });
}
