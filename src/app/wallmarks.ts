/**
 * 층 평면의 벽 곁에 벽 종류표의 번호를 붙인다(83차, 순수 — DOM 없음). 앱은 「벽 번호 넣기」를 켰을 때만 부른다(dxf.ts). 번호는 walltypes.ts가 매긴 것이라 벽 종류표와 같다. 자리를 찾는 법은 창호의 번호와 같다(joinerymarks.ts seater).
 *
 * - 벽마다가 아니라 이어진 같은 종류에 하나씩이다(wallruns.ts). 문이나 창을 사이에 두고 따로 그린 벽도 같은 줄이면 하나다(84차). 다른 종류의 벽을 사이에 둔 것은 따로 붙인다.
 *   그래서 번호가 없는 벽은 그것과 이어진 벽의 번호를 따라간다
 * - 네모를 두른 글이라 여섯모인 창호의 번호와 갈린다. 무리에서 가장 긴 면부터 자리를 본다
 * - 도면에 잘린 벽에만 붙인다. 절단 높이에 걸리지 않는 낮은 벽과 높은 벽은 수를 말한다
 * - 일의 양: 무리마다 (본 면의 수, 많아야 12) × 자리 하나를 찾는 일
 */
import type { ExpressId } from '../contracts';
import { DIM } from './chains';
import { seater, type MarkCounts, type Seat, type Spot } from './joinerymarks';
import type { CutOptions, Paced, PlanCut, PlanLine } from './plancut';
import type { Lettering } from './roomtext';
import type { Frame } from './turnedcut';
import { points, wallRuns, type WallMarkSource } from './wallruns';

type P2 = [number, number];
/** 번호를 붙일 면으로 볼 가장 짧은 길이(두께의 배) */
const FACE = 1.2;
/** 한 무리에서 자리를 볼 면의 수 */
const TRIES = 12;

/** 번호를 두르는 네모(벽 종류표의 번호도) */
export const tile = (x: number, y: number, wide: number, high: number): PlanLine => ((a, b) => ({ points: [x - a, y - b, x + a, y - b, x + a, y + b, x - a, y + b], closed: true }))(wide / 2 + high * 0.45, high * 0.78);

/** 잘린 면의 긴 변마다 벽의 두께만큼의 네모. every면 문설주의 끝면까지 5 cm 넘는 모든 변(85차) */
export function facesOf(loop: readonly number[], thick: number, every = false): Omit<Spot, 'id' | 'key' | 'mark' | 'layer'>[] {
  const p = points(loop);
  const area = p.reduce((s, [x, y], i) => ((q) => s + x * q[1] - q[0] * y)(p[(i + 1) % p.length]!), 0);
  const edges = p.map((a, i) => ({ a, b: p[(i + 1) % p.length]!, l: Math.hypot(p[(i + 1) % p.length]![0] - a[0], p[(i + 1) % p.length]![1] - a[1]) })).sort((x, y) => y.l - x.l);
  // 속은 반시계 고리의 왼쪽이다
  const side = area > 0 ? 1 : -1;
  const deepOf = ({ a, b, l }: (typeof edges)[number]): number => p.reduce((m, [x, y]) => Math.max(m, (((y - a[1]) * (b[0] - a[0]) - (x - a[0]) * (b[1] - a[1])) / l) * side), 0);
  const long = edges.filter((e) => e.l >= (every ? 0.05 : FACE * thick));
  // 문설주 사이의 짧은 토막은 벽의 두께보다 짧을 수 있다: 깊이가 두께인 변이 벽의 면이다(84차)
  const faces = long.length ? long : [edges.find((e) => e.l && Math.abs(deepOf(e) - thick) < 0.01) ?? edges[0]!];
  const seen = new Set<string>();
  return faces.flatMap((e) => {
    const { a, b, l } = e;
    if (!l) return [];
    const u: P2 = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    const n: P2 = [-u[1], u[0]];
    // 가운데에서 안쪽으로 곧게 가서 벽을 벗어나는 데까지. 비스듬히 맞댄 벽의 끝도 두께보다 길면 여기 드는데, 거기서는 두께보다 얕을 수 있다(84차 검토): 지시선의 끝은 늘 벽에 닿는다
    const [mx, my, dx, dy] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, n[0] * side, n[1] * side];
    let deep = Math.min(thick, deepOf(e));
    for (const [i, c] of p.entries()) {
      const q = p[(i + 1) % p.length]!;
      const [ex, ey] = [q[0] - c[0], q[1] - c[1]];
      const turn = dx * ey - dy * ex;
      if (Math.abs(turn) < 1e-12) continue;
      const [t, w] = [((c[0] - mx) * ey - (c[1] - my) * ex) / turn, ((c[0] - mx) * dy - (c[1] - my) * dx) / turn];
      if (t > 1e-6 && w >= 0 && w <= 1) deep = Math.min(deep, t);
    }
    const at: P2 = [(a[0] + b[0]) / 2 + (n[0] * side * deep) / 2, (a[1] + b[1]) / 2 + (n[1] * side * deep) / 2];
    // 마주 보는 두 면의 네모는 같은 것이다
    const key = [...at, ...(every ? n.map(Math.abs) : [])].map((v) => Math.round(v * 20)).join();
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ at, u, n, w: l / 2, d: deep / 2 }];
  });
}

/** 도면(plan — 글과 치수를 놓기 전의 것)에서 무리를 한 번 짓고, 글자의 크기와 이미 놓은 글을 받아 번호를 놓는 함수를 돌려준다. F는 돌린 도면의 틀, own은 이 층에 그리는 요소인지 */
export function* wallMarks(plan: PlanCut, cut: CutOptions, F: Frame | undefined, source: WallMarkSource, own: (id: ExpressId) => boolean): Paced<(pen: Lettering, laid: Pick<PlanCut, 'rooms' | 'grids' | 'dims' | 'inner' | 'tags' | 'signs'>) => Paced<{ signs: NonNullable<PlanCut['signs']>; counts: MarkCounts }>> {
  const k = cut.toMetre > 0 && Number.isFinite(cut.toMetre) ? cut.toMetre : 1;
  const [su, sv] = [cut.shift[0] ?? 0, cut.shift[1] ?? 0];
  const metre = (p: readonly number[]): number[] => p.map((v, i) => v * k - (i % 2 ? sv : su));
  const { walls, joined } = yield* wallRuns(plan, metre, F, source, own);
  const keyOf = new Map(walls.map((w) => [w.id, w.run]));
  const spots = walls.flatMap(({ id, kind, loops, run }): Spot[] => loops.flatMap((l) => facesOf(l, kind?.thick ?? 0.1)).map((s) => ({ ...s, id, key: run, mark: kind?.mark ?? '', layer: 'IfcWall' })));
  const groups = new Map<number, Spot[]>();
  for (const s of spots) if (s.mark) groups.get(s.key)?.push(s) ?? groups.set(s.key, [s]);
  const list = [...groups.values()].map((l) => l.sort((a, b) => b.w - a.w).slice(0, TRIES));
  const runs = new Map<number, typeof walls>();
  for (const w of walls) runs.get(w.run)?.push(w) ?? runs.set(w.run, [w]);
  /** 한 무리의 모든 변. 긴 것부터 */
  const ends = ({ key }: Spot): Spot[] =>
    runs
      .get(key)!
      .flatMap(({ id, kind, loops }) => loops.flatMap((l) => facesOf(l, kind?.thick ?? 0.1, true)).map((s): Spot => ({ ...s, id, key, mark: kind?.mark ?? '', layer: 'IfcWall' })))
      .sort((a, b) => b.w - a.w)
      .slice(0, TRIES);
  const cutIds = new Set(walls.map((w) => w.id));
  const unseen = [...source.of.keys()].filter((id) => own(id) && !cutIds.has(id)).length;
  yield;
  const place = yield* seater(plan, cut, (id) => keyOf.get(id), spots, tile);
  return function* (pen, laid) {
    const { seat, stray, put } = place(pen, laid);
    const signs: NonNullable<PlanCut['signs']> = [];
    let once = 0;
    const left: Spot[][] = [];
    for (const faces of list) {
      let best: { s: Spot; at: Seat } | undefined;
      const rank = (x: Seat): number => (DIM * pen.size) / x.size + (x.lead ? 0.5 : 0) + x.cost * 0.3;
      for (const s of faces) {
        yield;
        const at = seat(s);
        if (at && (!best || rank(at) < rank(best.at) - 1e-9)) best = { s, at };
        if (best && rank(best.at) < 1.1) break;
      }
      if (!best) {
        left.push(faces);
        continue;
      }
      signs.push(put(best.s, best.at));
      if (joined.has(best.s.key)) once++;
    }
    // 문설주와 귀 곁의 짧은 토막에만 남은 무리(85차). 다른 번호의 자리가 바뀌지 않게 모두 놓은 뒤에 본다
    let tight = 0;
    for (const faces of left) {
      let best: { s: Spot; at: Seat } | undefined;
      for (const s of ends(faces[0]!)) {
        yield;
        const at = stray(s);
        if (at && (!best || at.size > best.at.size + 1e-9 || (at.size > best.at.size - 1e-9 && at.cost < best.at.cost))) best = { s, at };
      }
      if (best) {
        signs.push(put(best.s, best.at));
        if (joined.has(best.s.key)) once++;
      } else tight++;
    }
    return { signs, counts: { said: signs.length, tight, unseen, ...(once ? { once } : {}) } };
  };
}
