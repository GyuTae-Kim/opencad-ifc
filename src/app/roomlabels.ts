/**
 * 평면의 방마다 적는 글의 자리(118차에 roomdewsheet.ts에서 나눔, 순수 — DOM 없음): 방 안에 드는 것만 방에 적는다. 방보다 넓으면 빈칸에서 꺾고(낱말의 가운데는 끊지 않는다), 그래도 들지 않으면 번호만 적고 그 글은 그림 밑에 늘어놓는다. 그래서 옆 방의 글과 겹치지 않고, 빠지는 글도 없다.
 */
import { loopArea } from './beyond';
import { DIM } from './chains';
import { wrapped } from './joinerysheet';
import { loopsIn } from './planarea';
import { type Lettering, seat } from './roomtext';
import { boxOf } from './shelf';

export interface RoomLabel {
  lines: string[];
  /** 글의 가운데(방의 좌표) */
  x: number;
  y: number;
  /** 번호만 적은 것 */
  no?: true;
}
/** solid는 글을 놓지 않을 고리들(번호표) */
export function roomLabels(rooms: readonly { segs: readonly number[]; lines: readonly string[] }[], pen: Lettering, solid: readonly (readonly number[])[] = []): { said: RoomLabel[]; apart: string[] } {
  const t = DIM * pen.size;
  const apart: string[] = [];
  const said = rooms.map(({ segs, lines: whole }): RoomLabel => {
    const [a, b, c, d] = boxOf(segs);
    const at: [number, number] = [(a + c) / 2, (b + d) / 2];
    const region = loopsIn(segs).sort((p, q) => Math.abs(loopArea(q)) - Math.abs(loopArea(p)));
    const around = { solid, loose: [] };
    const word = whole.flatMap((v) => v.split(/\s+/)).reduce((m, v) => Math.max(m, pen.wide(v)), 0);
    for (const most of [Infinity, 0.9, 0.7, 0.5]) {
      const room = ((c - a) * most) / t;
      if (most < Infinity && word > room) break;
      const lines = most === Infinity ? [...whole] : whole.flatMap((v) => wrapped(v, room, pen.wide));
      // 벽을 따라 칠한 띠에 닿지 않게 양옆을 비운다
      const spot = region.length ? seat(region, (lines.reduce((m, v) => Math.max(m, pen.wide(v)), 0) + 0.9) * t, lines.length * 1.6 * t, at, around) : null;
      if (spot) return { lines, x: spot[0], y: spot[1] };
    }
    const no = String(apart.length + 1);
    apart.push(`${no} — ${whole.join(' · ')}`);
    const spot = region.length ? (seat(region, pen.wide(no) * t, t, at, around) ?? seat(region, pen.wide(no) * t, t, at)) : null;
    return { lines: [no], x: spot?.[0] ?? at[0], y: spot?.[1] ?? at[1], no: true };
  });
  return { said, apart };
}
