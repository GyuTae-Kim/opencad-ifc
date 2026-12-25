/**
 * 전개도끼리 견준다(90차, 순수 — DOM 없음): 같은 방의 같은 글자의 그림에서 달라진 토막들. 견주는 셈은 층 평면과 같다(clouds.ts tracesOf).
 *
 * - 그림의 원점은 벽의 왼쪽 끝과 그 방의 바닥이다. 그래서 층의 높이만 달라진 방은 그대로다. 왼쪽 끝이 옮겨졌으면 벽의 자리에 맞춘 것과 왼쪽 끝에 맞춘 것 가운데 달라진 것이 적은 쪽으로 견준다:
 *   방이 통째로 옮겨졌으면 왼쪽 끝에, 왼쪽의 벽만 옮겨졌으면 벽의 자리에 맞는다
 * - 윤곽은 방 요소나 그 방의 벽이 달라졌을 때만 견준다
 */
import type { ExpressId } from '../contracts';
import { tracesOf, type Changed, type Trace } from './clouds';
import type { RoomViews, WallView } from './interior';
import type { Paced, PlanCut, PlanLine } from './plancut';

const EDGE: PlanCut = { z: 0, axis: 1, at: 0, elements: [], bounds: null };
/** 그림을 견줄 도면으로: 윤곽은 방의 것으로 친다 */
const flat = (id: ExpressId, v: WallView, dx: number): PlanCut => {
  const go = (l: PlanLine): PlanLine => (dx ? { ...l, points: l.points.map((p, i) => (i % 2 ? p : p + dx)) } : l);
  return { ...EDGE, elements: [{ id, layer: 'IfcWall', lines: v.outline.map(go) }], beyond: v.lines.map((e) => ({ ...e, lines: e.lines.map(go) })) };
};
/** 그림의 왼쪽 끝이 벽을 따라 놓인 자리 */
function leftOf({ at, bent }: WallView): { x: number; n: readonly [number, number] } | null {
  const [first] = at;
  if (!first || bent || at.some((a) => Math.hypot(a.n[0] - first.n[0], a.n[1] - first.n[1]) > 1e-3)) return null;
  const [r0, r1] = [first.n[1], 0 - first.n[0]];
  return { n: first.n, x: at.flatMap((a) => [a.p, a.q]).reduce((m, p) => Math.min(m, p[0] * r0 + p[1] * r1), Infinity) };
}
const long = (l: readonly Trace[]): number => l.reduce((s, { seg: [a, b, c, d] }) => s + Math.hypot(c - a, d - b), 0);

/** 그림마다 달라진 토막들과 앞 판의 자리에 그릴 빠진 것(그림의 m). was는 앞 판의 그 방(없었으면 없다) */
export function* viewTraces(now: RoomViews, was: RoomViews | undefined, of: Changed): Paced<Map<WallView, { traces: Trace[]; lost: PlanLine[] }>> {
  const out = new Map<WallView, { traces: Trace[]; lost: PlanLine[] }>();
  const [id, old] = [now.room.id, was?.room.id ?? -1];
  const wallsOf = (r: RoomViews | undefined, rows: ReadonlyMap<ExpressId, number>): number[] => (r?.views ?? []).flatMap((v) => v.walls.flatMap((w) => rows.get(w) ?? []));
  const row = of.shape.now.get(id) ?? wallsOf(now, of.shape.now)[0] ?? wallsOf(was, of.shape.was)[0];
  const with_ = (rows: ReadonlyMap<ExpressId, number>, room: ExpressId): ReadonlyMap<ExpressId, number> => (row === undefined ? rows : new Map([...rows, [room, row]]));
  const own: Changed = { ...of, shape: { now: with_(of.shape.now, id), was: with_(of.shape.was, old) } };
  for (const v of now.views) {
    const w = was?.views.find((o) => o.letter === v.letter);
    let best: { traces: Trace[]; lost: PlanLine[] } | null = null;
    const [a, b] = [leftOf(v), w && leftOf(w)];
    const move = a && b && Math.hypot(a.n[0] - b.n[0], a.n[1] - b.n[1]) < 1e-3 ? b.x - a.x : 0;
    for (const dx of Math.abs(move) > 5e-4 ? [0, move] : [0]) {
      const got = yield* tracesOf(flat(id, v, 0), w ? flat(old, w, dx) : null, own, 1);
      if (!best || long(got.traces) < long(best.traces)) best = got;
    }
    if (best!.traces.length) out.set(v, best!);
  }
  return out;
}
