/** 도형을 더하고 빼는 셈이 끝나지 않으면(103차 — planarea.ts outlineOf가 null) 없다고 하지 않고 셈하지 못했다고 한다. 그런 도형은 드물어, 셈이 멈춘 것처럼 바꿔 넣는다 */
import { afterEach, expect, it, vi } from 'vitest';
import type { BoardMade } from '../../src/app/boarddlg';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { areasMade } from '../../src/app/areadlg';
import { toEnd } from '../../src/app/plancut';
import { Visibility } from '../../src/app/visibility';
import { walksMade } from '../../src/app/walkdlg';
import { walkOut } from '../../src/app/walkjobs';
import { box, siteIfc } from './areahouse';
import { opened, type Opened } from './modelcheck';
import { wall, walkIfc } from './walkhouse';

/** 이 수의 도형을 견주는 셈이 끝나지 않는다 */
const stuck = vi.hoisted(() => ({ of: new Set<number>() }));
vi.mock('../../src/app/planarea', async (load) => {
  const real = await load<typeof import('../../src/app/planarea')>();
  return { ...real, *outlineOf(...a: Parameters<typeof real.outlineOf>) { return stuck.of.has(a[0].length) ? null : yield* real.outlineOf(...a); } };
});
afterEach(() => stuck.of.clear());
const hostOf = (o: Opened): CutHost => ({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c });

it('넓이 표는 뚫린 데와 벽이 차지한 넓이를 0이나 「없음」으로 적지 않고 비운다', async () => {
  const ring = [box(0, 0, 10_000, 100), box(0, 7900, 10_000, 100), box(0, 100, 100, 7800), box(9900, 100, 100, 7800)];
  const o = await opened(siteIfc({ storeys: [{ name: '1층', z: 0 }, { name: '2층', z: 3000 }], blocks: [0, 1].flatMap((storey) => [...ring.map((r) => ({ storey, ring: r })), { storey, cls: 'SLAB', ring: box(-1000 * storey, 0, 10_000 + 1000 * storey, 8000), voids: [box(4000, 3000, 2000, 1000)], z: -200, h: 200 }]) }));
  const board = async (): Promise<{ row: unknown[]; note: string }> => {
    const csv = (areasMade((await new Counted(hostOf(o)).areas(() => false))!, o.index.lengthUnit) as BoardMade).board.csv();
    const line = csv.find((l) => l[2] === '1층' && l[3] === 80)!;
    return { row: line.slice(6, 10), note: String(line.at(-1)) };
  };
  expect((await board()).row).toEqual([2, 78, expect.any(Number), expect.any(Number)]);
  stuck.of.add(3);
  expect(await board()).toEqual({ row: [null, null, null, null], note: expect.stringMatching(/도형을 셈하지 못해 적지 않음: 뚫린 데$/) });
  o.c.dispose();
});

it('나가는 길은 바닥을 셈하지 못한 층의 방을 「이어지지 않음」이라고 하지 않는다', async () => {
  const walls = [wall([-100, 0], [10_100, 0]), wall([-100, 6000], [10_100, 6000]), wall([0, 0], [0, 6000]), wall([10_000, 0], [10_000, 6000])];
  const o = await opened(walkIfc([{ name: '1층', z: 0, rooms: [{ ring: box(100, 100, 9800, 5800), no: '101' }], things: walls.map((ring, i) => ({ ring, ...(i ? {} : { holes: [{ at: [9000, 0] as [number, number], w: 1000, outer: true }] }) })) }]));
  const site = (await new Counted(hostOf(o)).walks(() => false))!;
  const out = () => toEnd(walkOut(site, { off: 0, furniture: false, picked: new Map() }));
  expect([out().rooms.map((r) => r.why), out().failed]).toEqual([[undefined], []]);
  stuck.of.add(1).add(2).add(4).add(6);
  const found = out();
  expect([found.rooms.map((r) => r.why), found.failed.length]).toEqual([['math'], 1]);
  const made = walksMade(found, o.index.lengthUnit, {}) as BoardMade;
  expect(made.notes).toContain('방 1개는 바닥의 도형을 셈하지 못해 길을 알 수 없습니다.');
  // 그 층의 그림도 멈추지 않고 놓인다
  expect(toEnd(made.board.lay({ size: 1, wide: (t) => t.length * 0.6 }, { w: Infinity, h: Infinity }))!.length).toBe(1);
  o.c.dispose();
});
