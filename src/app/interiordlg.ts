/**
 * 「전개도 저장(PDF·DXF·CSV)」의 창(89차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 방마다의 그림은 interiorjobs.ts · interior.ts, 칸을 놓는 것은 interiorsheet.ts.
 * 모든 방 · 한 층의 방 · 방 하나 가운데 고르고, 몇 장이 되는지 저장하기 전에 말한다
 */
import type { ModelIndexData } from '../contracts';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import type { CutHost } from './cutjobs';
import { roughText } from './dxf';
import { fmtCount } from './format';
import type { RoomViews } from './interior';
import type { InteriorsFound } from './interiorjobs';
import { InteriorBoard, ordered, roomName } from './interiorsheet';
import { placeBoard } from './joinerydlg';
import { fileOf } from './plancut';
import { uiText } from './screen';
import { Sheet } from './sheet';

/** 파일 이름의 꼬리 */
const TAIL = 'interior-elevations';
const EMPTY = '방 요소(IfcSpace)가 없거나 방에 형상이 없어 전개도를 만들 수 없습니다.';
const MUTE = '해석 기능이 멈춰 방을 묻지 못했습니다. 전개도를 만들 수 없습니다.';

/** 모은 것에서 전개도를. rooms는 그릴 방들(없으면 모두). 만들 것이 없으면 그 까닭 */
export function interiorsMade(found: InteriorsFound | null, unit: ModelIndexData['lengthUnit'], over?: CutHost['over'], rooms?: readonly RoomViews[]): BoardMade | { why: string } {
  if (!found) return { why: MUTE };
  const feet = Sheet.feet(unit.toMetre);
  const board = new InteriorBoard(found, unit, (over?.names ?? []).filter((_, i) => found.rooms.some((r) => fileOf(r.room.id) === i + 1)), rooms);
  const c = board.counts;
  if (!c.views) return { why: EMPTY };
  const n = fmtCount;
  return {
    board,
    count: `방 ${n(c.rooms)}개의 벽을 그림 ${n(c.views)}개로 그립니다.`,
    notes: [
      ...(c.bent ? [`둥근 벽이 있는 그림 ${n(c.bent)}개는 벽을 펴서 그립니다. 둥근 데를 토막으로 나눠 재므로 폭이 조금 짧습니다.`] : []),
      ...(c.narrow ? [`폭이 0.6 m보다 좁은 벽(기둥의 옆면 등) ${n(c.narrow)}곳은 그리지 않습니다.`] : []),
      ...(c.open ? [`옆방과 벽 없이 트인 변 ${n(c.open)}곳은 그리지 않습니다.`] : []),
      ...(!rooms && found.bare ? [`방 ${n(found.bare)}개는 형상이 없어 그리지 않습니다.`] : []),
      ...(found.twins ? [`다른 파일이 같은 자리에 적은 방 ${n(found.twins)}개는 한 번만 그립니다.`] : []),
      ...(c.rough ? [roughText(c.rough)] : []),
      ...(found.mute.length ? [`해석 기능이 멈춰 방을 묻지 못한 겹친 파일: ${found.mute.join(' · ')}`] : []),
      ...(over?.far.length ? [`아주 멀리 떨어져 있어 넣지 않은 겹친 파일: ${over.far.join(' · ')}`] : []),
    ],
    place: (type, ask) => placeBoard(board, type, ask, feet, feet ? [24, 48, 48] : [20, 50, 50]),
  };
}
/** 고를 수 있는 것: 모든 방, 층마다, 방마다 */
export function choicesOf(found: InteriorsFound): { label: string; rooms: RoomViews[] }[] {
  const all = ordered(found.rooms).filter((r) => r.views.length);
  const floors = new Map<string, RoomViews[]>();
  for (const r of all) ((key) => floors.get(key)?.push(r) ?? floors.set(key, [r]))(r.room.floor?.key ?? '');
  const named = (r: RoomViews): string => (r.room.floor ? `${r.room.floor.house ? `${r.room.floor.house} · ` : ''}${r.room.floor.name}` : uiText('층 없음'));
  return [
    { label: uiText(`모든 방 ${fmtCount(all.length)}개`), rooms: all },
    ...(floors.size > 1 ? [...floors.values()].map((rooms) => ({ label: `${named(rooms[0]!)} · ${uiText(`모든 방 ${fmtCount(rooms.length)}개`)}`, rooms })) : []),
    ...(all.length > 1 ? all.map((r) => ({ label: `${floors.size > 1 ? `${named(r)} · ` : ''}${roomName(r)}`, rooms: [r] })) : []),
  ];
}
/** 창을 연다 */
export function saveInteriors(app: BoardApp): void {
  const unit = app.index.lengthUnit;
  boardDialog(app, {
    title: '전개도 저장',
    table: '전개도',
    which: 'interiors',
    tail: TAIL,
    hint: '방 요소(IfcSpace)마다 방 안에서 벽을 마주 보고 그립니다. 숨기거나 격리한 것과 상관없습니다. 벽마다의 폭과 높이, 문과 창의 자리는 형상에서 잽니다. 층 평면에 어느 벽인지 표시하려면 「전개도 표시 넣기」를 켜세요.',
    early: '형상을 다 만든 뒤에 전개도를 저장할 수 있습니다.',
    busy: '방의 벽을 재는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '전개도의 벽 목록 CSV를 저장했습니다.', dxf: '전개도 DXF를 저장했습니다.', pdf: '전개도 PDF를 저장했습니다.' },
    scaled: true,
    find: async (host, stopped, counted) => {
      const found = await counted.interiors(stopped);
      const whole = interiorsMade(found, unit, host.over);
      if (!found || 'why' in whole) return whole;
      const list = choicesOf(found);
      return { ...whole, parts: { label: '그릴 방', names: list.map((c) => c.label), only: (i) => (i ? (interiorsMade(found, unit, host.over, list[i]!.rooms) as BoardMade) : whole) } };
    },
  });
}
