/**
 * 층 평면의 벽 곁에 벽 종류표의 번호를 붙인다(83차, 순수 — DOM 없음). 앱은 「벽 번호 넣기」를 켰을 때만 부른다(dxf.ts). 번호는 walltypes.ts가 매긴 것이라 벽 종류표와 같다. 자리를 찾는 법은 창호의 번호와 같다(joinerymarks.ts seater).
 *
 * - 벽마다가 아니라 이어진 같은 종류에 하나씩: 같은 종류의 벽이 도면에서 2 cm 안으로 닿으면 한 무리이고, 문이나 창으로 끊긴 한 벽도 한 무리다. 다른 종류의 벽을 사이에 둔 것은 따로 붙인다.
 *   그래서 번호가 없는 벽은 그것과 이어진 벽의 번호를 따라간다
 * - 네모를 두른 글이라 여섯모인 창호의 번호와 갈린다. 무리에서 가장 긴 면부터 자리를 본다
 * - 도면에 잘린 벽에만 붙인다. 절단 높이에 걸리지 않는 낮은 벽과 높은 벽은 수를 말한다
 * - 일의 양: 벽의 면마다 가까운 벽의 면의 수, 무리마다 (본 면의 수, 많아야 12) × 자리 하나를 찾는 일
 */
import type { ExpressId } from '../contracts';
import { inLoop } from './beyond';
import { DIM } from './chains';
import { seater, type MarkCounts, type Seat, type Spot } from './joinerymarks';
import type { CutOptions, Paced, PlanCut, PlanLine } from './plancut';
import type { Lettering } from './roomtext';
import { boxOf, meets, Shelf } from './shelf';
import type { WallSurvey } from './walltypes';

export type WallMarkSource = Pick<WallSurvey, 'of' | 'gone'>;
type P2 = [number, number];
/** 이어졌다고 보는 틈(m)과, 번호를 붙일 면으로 볼 가장 짧은 길이(두께의 배) */
const TOUCH = 0.02;
const FACE = 1.2;
/** 한 무리에서 자리를 볼 면의 수 */
const TRIES = 12;

/** 번호를 두르는 네모(벽 종류표의 번호도) */
export const tile = (x: number, y: number, wide: number, high: number): PlanLine => ((a, b) => ({ points: [x - a, y - b, x + a, y - b, x + a, y + b, x - a, y + b], closed: true }))(wide / 2 + high * 0.45, high * 0.78);

/** 점과 선분 사이 */
function away([x, y]: P2, a: number, b: number, c: number, d: number): number {
  const [ux, uy] = [c - a, d - b];
  const t = Math.max(0, Math.min(1, ((x - a) * ux + (y - b) * uy) / (ux * ux + uy * uy || 1)));
  return Math.hypot(x - a - ux * t, y - b - uy * t);
}
const points = (p: readonly number[]): P2[] => Array.from({ length: p.length / 2 }, (_, i) => [p[i * 2]!, p[i * 2 + 1]!]);
/** 두 고리가 닿거나 겹치는지 */
function touching(p: readonly number[], q: readonly number[]): boolean {
  const near = (from: readonly number[], to: readonly number[]): boolean => points(from).some((v) => inLoop(to, ...v) || to.some((_, i) => i % 2 === 0 && away(v, to[i]!, to[i + 1]!, to[(i + 2) % to.length]!, to[(i + 3) % to.length]!) <= TOUCH));
  return near(p, q) || near(q, p) || p.some((_, i) => i % 2 === 0 && q.some((_v, j) => j % 2 === 0 && meets([p[i]!, p[i + 1]!, p[(i + 2) % p.length]!, p[(i + 3) % p.length]!], [q[j]!, q[j + 1]!, q[(j + 2) % q.length]!, q[(j + 3) % q.length]!])));
}

/** 잘린 면의 긴 변마다 벽의 두께만큼의 네모 */
function facesOf(loop: readonly number[], thick: number): Omit<Spot, 'id' | 'key' | 'mark' | 'layer'>[] {
  const p = points(loop);
  const area = p.reduce((s, [x, y], i) => ((q) => s + x * q[1] - q[0] * y)(p[(i + 1) % p.length]!), 0);
  const edges = p.map((a, i) => ({ a, b: p[(i + 1) % p.length]!, l: Math.hypot(p[(i + 1) % p.length]![0] - a[0], p[(i + 1) % p.length]![1] - a[1]) })).sort((x, y) => y.l - x.l);
  const long = edges.filter((e) => e.l >= FACE * thick);
  const seen = new Set<string>();
  return (long.length ? long : edges.slice(0, 1)).flatMap(({ a, b, l }) => {
    if (!l) return [];
    const u: P2 = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    // 속은 반시계 고리의 왼쪽이다
    const side = area > 0 ? 1 : -1;
    const n: P2 = [-u[1], u[0]];
    // 문설주 사이의 짧은 토막은 벽의 두께보다 얕을 수 있다
    const deep = Math.min(thick, p.reduce((m, [x, y]) => Math.max(m, ((x - a[0]) * n[0] + (y - a[1]) * n[1]) * side), 0));
    const at: P2 = [(a[0] + b[0]) / 2 + (n[0] * side * deep) / 2, (a[1] + b[1]) / 2 + (n[1] * side * deep) / 2];
    // 마주 보는 두 면의 네모는 같은 것이다
    const key = at.map((v) => Math.round(v * 20)).join();
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ at, u, n, w: l / 2, d: deep / 2 }];
  });
}

/** 도면(plan — 글과 치수를 놓기 전의 것)에서 무리를 한 번 짓고, 글자의 크기와 이미 놓은 글을 받아 번호를 놓는 함수를 돌려준다. own은 이 층에 그리는 요소인지 */
export function* wallMarks(plan: PlanCut, cut: CutOptions, { of, gone }: WallMarkSource, own: (id: ExpressId) => boolean): Paced<(pen: Lettering, laid: Pick<PlanCut, 'rooms' | 'grids' | 'dims' | 'inner' | 'tags' | 'signs'>) => Paced<{ signs: NonNullable<PlanCut['signs']>; counts: MarkCounts }>> {
  const k = cut.toMetre > 0 && Number.isFinite(cut.toMetre) ? cut.toMetre : 1;
  const [su, sv] = [cut.shift[0] ?? 0, cut.shift[1] ?? 0];
  const metre = (p: readonly number[]): number[] => p.map((v, i) => v * k - (i % 2 ? sv : su));
  const walls = (plan.fills ?? []).filter((e) => /^IfcWall/.test(e.layer) && !gone.has(e.id)).map((e) => ({ id: e.id, kind: of.get(e.id), loops: e.regions.map((r) => metre(r[0]!)) }));
  // 같은 종류끼리 닿은 것을 묶는다
  const up = walls.map((_, i) => i);
  const root = (i: number): number => {
    while (up[i] !== i) i = up[i] = up[up[i]!]!;
    return i;
  };
  const shelf = new Shelf<{ i: number; loop: number[] }>();
  for (const [i, w] of walls.entries()) {
    if (i % 32 === 31) yield;
    if (!w.kind) continue;
    for (const loop of w.loops) {
      const [a, b, c, d] = boxOf(loop);
      shelf.some([a - TOUCH, b - TOUCH, c + TOUCH, d + TOUCH], (o) => {
        if (walls[o.i]!.kind === w.kind && root(o.i) !== root(i) && touching(loop, o.loop)) up[root(o.i)] = root(i);
        return false;
      });
      shelf.add([a, b, c, d], { i, loop });
    }
  }
  const keyOf = new Map(walls.map((w, i) => [w.id, root(i)]));
  const spots = walls.flatMap(({ id, kind, loops }): Spot[] => loops.flatMap((l) => facesOf(l, kind?.thick ?? 0.1)).map((s) => ({ ...s, id, key: keyOf.get(id)!, mark: kind?.mark ?? '', layer: 'IfcWall' })));
  const groups = new Map<number, Spot[]>();
  for (const s of spots) if (s.mark) groups.get(s.key)?.push(s) ?? groups.set(s.key, [s]);
  const list = [...groups.values()].map((l) => l.sort((a, b) => b.w - a.w).slice(0, TRIES));
  const cutIds = new Set(walls.map((w) => w.id));
  const unseen = [...of.keys()].filter((id) => own(id) && !cutIds.has(id)).length;
  yield;
  const place = yield* seater(plan, cut, (id) => keyOf.get(id), spots, tile);
  return function* (pen, laid) {
    const { seat, put } = place(pen, laid);
    const signs: NonNullable<PlanCut['signs']> = [];
    let tight = 0;
    for (const faces of list) {
      let best: { s: Spot; at: Seat } | undefined;
      const rank = (x: Seat): number => (DIM * pen.size) / x.size + (x.lead ? 0.5 : 0) + x.cost * 0.3;
      for (const s of faces) {
        yield;
        const at = seat(s);
        if (at && (!best || rank(at) < rank(best.at) - 1e-9)) best = { s, at };
        if (best && rank(best.at) < 1.1) break;
      }
      if (best) signs.push(put(best.s, best.at));
      else tight++;
    }
    return { signs, counts: { said: signs.length, tight, unseen } };
  };
}
