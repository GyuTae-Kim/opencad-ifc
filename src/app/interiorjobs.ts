/**
 * 전개도에 쓸 방들을 모은다(89차, 순수 — DOM 없음): 마감표와 같은 방(roomjobs.ts)마다 벽을 마주 본 그림(interior.ts)을 낸다. 앱은 전개도나 그 표시를 고를 때만 받는다. 종이에 놓는 것은 interiorsheet.ts, 평면의 표시는 interiormarks.ts
 */
import type { ExpressId } from '../contracts';
import type { CutHost, joineryIn } from './cutjobs';
import { pacer } from './dxf';
import { Things, viewsOf, type RoomViews } from './interior';
import type { JoinerySurvey } from './joinery';
import { roomsIn, type Around } from './roomjobs';

/** 모든 방의 그림. of는 방마다, wallOf는 벽의 번호(벽을 물을 수 없었으면 없다), bare는 형상이 없는 방의 수 */
export interface InteriorsFound {
  rooms: readonly RoomViews[];
  of: ReadonlyMap<ExpressId, RoomViews>;
  survey: JoinerySurvey;
  wallOf?: ReadonlyMap<ExpressId, { mark: string }>;
  bare: number;
  twins: number;
  mute: readonly string[];
}
/** 처음 연 파일과 보이는 겹친 파일의 모든 방. 마감표처럼 숨기기 · 격리와 상관없다. walls는 벽의 번호를 세는 법. 그만두었거나 처음 연 파일의 해석이 멈췄으면 null */
export async function interiorsIn(host: CutHost, stopped: () => boolean, joinery?: typeof joineryIn, walls?: () => Promise<{ survey: { of: ReadonlyMap<ExpressId, { mark: string }> } } | null>): Promise<InteriorsFound | null> {
  const around: Around = { shells: new Map(), all: [], owner: new Map() };
  const found = await roomsIn(host, stopped, joinery, around);
  if (!found || stopped()) return null;
  const typed = found.rooms.length && walls ? await walls() : null;
  if (stopped()) return null;
  const things = new Things(around.all);
  const rooms = await pacer(() => !stopped())(
    (function* () {
      const out: RoomViews[] = [];
      for (const r of found.rooms) {
        const shell = around.shells.get(r.id);
        if (shell) out.push(yield* viewsOf(r, shell, things, around.owner));
      }
      return out;
    })(),
  );
  return rooms && { rooms, of: new Map(rooms.map((r) => [r.room.id, r])), survey: found.survey, ...(typed ? { wallOf: typed.survey.of } : {}), bare: found.rooms.length - rooms.length, twins: found.twins, mute: found.mute };
}
