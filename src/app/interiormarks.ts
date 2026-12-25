/**
 * 층 평면의 방마다 전개도의 글자를 적는다(89차, 순수 — DOM 없음). 앱은 「전개도 표시 넣기」를 켰을 때만 부른다(dxf.ts). 글자와 그림은 interior.ts가 낸 것이라 전개도와 같다.
 *
 * - 물방울 모양의 테두리이고 뾰족한 쪽이 그 그림이 보는 벽이다. 그 벽의 앞, 방 안에 놓는다: 표시와 벽 사이에 다른 벽이 없다. 벽 가까이의 가운데부터 보고, 벽 · 가구의 단면선과 속, 다른 글과 치수에 겹치지 않게 놓는다(joinerymarks.ts seater).
 *   자리가 없으면 줄이고, 그래도 없으면 빼고 센다
 * - 일의 양: 그림마다 (글의 크기, 많아야 넷) × (자리, 많아야 45) × 그 둘레의 선과 글과 바닥 삼각형의 수
 */
import type { ExpressId } from '../contracts';
import type { RoomViews } from './interior';
import { seater, type MarkCounts } from './joinerymarks';
import type { CutOptions, Paced, PlanCut, PlanLine } from './plancut';
import type { Lettering } from './roomtext';
import { boxOf, Shelf } from './shelf';
import type { Frame } from './turnedcut';

type P2 = [number, number];
/** 방마다의 그림들 */
export interface InteriorMarkSource {
  of: ReadonlyMap<ExpressId, Pick<RoomViews, 'views' | 'ground'>>;
}
/** 물방울 모양의 테두리: way가 뾰족한 쪽. 전개도의 칸 머리에도 같은 것이 있다 */
export function drop(x: number, y: number, wide: number, high: number, way: Readonly<P2>): PlanLine {
  const r = Math.max(wide / 2 + high * 0.35, high * 0.85);
  const from = Math.atan2(way[1], way[0]);
  // 접선이 만나는 점까지가 반지름의 √2배다
  const round = Array.from({ length: 19 }, (_, i) => from + Math.PI / 4 + (i * Math.PI) / 12).flatMap((a) => [x + r * Math.cos(a), y + r * Math.sin(a)]);
  return { points: [x + way[0] * r * Math.SQRT2, y + way[1] * r * Math.SQRT2, ...round], closed: true };
}
/** 벽에서 떨어진 거리(글자 크기 1에 견준 m)와, 벽을 따라 비킨 자리(그 토막의 반 폭의 비) */
const AWAY = [0.7, 1, 1.4, 1.9, 2.5];
/** 벽면 앞에서 방의 윤곽 밖일 수 있는 거리(m — 마감만큼 들인 방) */
const EDGE = 0.2;
const SLIDE = [0, 0.2, -0.2, 0.4, -0.4, 0.6, -0.6, 0.8, -0.8];

/** 도면(plan)에서 방들의 표시를 한 번 읽고, 글자의 크기와 이미 놓은 글을 받아 놓는 함수를 돌려준다. own은 이 층에 그리는 방인지 */
export function* interiorMarks(plan: PlanCut, cut: CutOptions, F: Frame | undefined, { of }: InteriorMarkSource, own: (id: ExpressId) => boolean): Paced<(pen: Lettering, laid: Pick<PlanCut, 'rooms' | 'grids' | 'dims' | 'inner' | 'tags' | 'signs'>) => Paced<{ signs: NonNullable<PlanCut['signs']>; counts: MarkCounts }>> {
  const into = ([x, y]: Readonly<P2>): P2 => (F ? [F[0]![0]! * x + F[0]![1]! * y, F[1]![0]! * x + F[1]![1]! * y] : [x, y]);
  const list = [...of].filter(([id]) => own(id)).flatMap(([id, { views, ground }]) => {
    const floor = new Shelf<P2[]>();
    for (const t of ground) ((p) => floor.add(boxOf(p.flat()), p))(t.map(into));
    return views.map((v) => ({ id, floor, letter: v.letter, at: [...v.at].map(({ p, q, n }) => ({ p: into(p), q: into(q), n: into(n) })).sort((a, b) => Math.hypot(b.q[0] - b.p[0], b.q[1] - b.p[1]) - Math.hypot(a.q[0] - a.p[0], a.q[1] - a.p[1])) }));
  });
  let way: P2 = [0, 1];
  const place = yield* seater(plan, cut, () => undefined, [], (x, y, wide, high) => drop(x, y, wide, high, way));
  return function* (pen, laid) {
    const { among, put } = place(pen, laid);
    const signs: NonNullable<PlanCut['signs']> = [];
    let tight = 0;
    for (const { id, floor, letter, at } of list) {
      yield;
      const inside = (x: number, y: number): boolean => floor.some([x, y, x, y], (t) => t.reduce((s, [px, py], i) => ((q) => s + Math.sign((q[0] - px) * (y - py) - (q[1] - py) * (x - px)))(t[(i + 1) % 3]!), 0) ** 2 >= 4);
      let done = false;
      // 넓은 토막부터: 기둥이 나온 벽에서는 기둥 옆의 벽면 앞
      for (const { p, q, n } of at) {
        way = n;
        const mid: P2 = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
        const spots = AWAY.flatMap((far) => SLIDE.map((s): P2 => [mid[0] + ((q[0] - p[0]) / 2) * s - n[0] * far * pen.size, mid[1] + ((q[1] - p[1]) / 2) * s - n[1] * far * pen.size]));
        const seat = among(letter, spots, ([a, b, c, d]) => {
          const [x, y] = [(a + c) / 2, (b + d) / 2];
          // 표시의 네 귀와, 표시에서 벽까지가 모두 방의 바닥 위다
          const reach = Math.max(0, (mid[0] - x) * n[0] + (mid[1] - y) * n[1] - EDGE);
          return [[a, b], [c, b], [c, d], [a, d]].every(([u, v]) => inside(u!, v!)) && [0, 0.25, 0.5, 0.75, 1].every((f) => inside(x + n[0] * reach * f, y + n[1] * reach * f));
        });
        if (!seat) continue;
        signs.push(put({ id, mark: letter, layer: 'IfcSpace' }, seat));
        done = true;
        break;
      }
      if (!done) tight++;
    }
    return { signs, counts: { said: signs.length, tight, unseen: 0 } };
  };
}
