/**
 * 층 평면의 기둥과 보 곁에 기둥 · 보 일람표의 번호를 붙인다(86차, 순수 — DOM 없음). 앱은 「기둥·보 번호 넣기」를 켰을 때만 부른다(dxf.ts). 번호는 frametypes.ts가 매긴 것이라 일람표와 같다. 자리를 찾는 법은 창호의 번호와 같다(joinerymarks.ts seater).
 *
 * - 기둥은 절단 높이에서 잘린 것, 보는 절단 높이 위에 있어 점선으로 그린 것(20차)과 잘린 것에 하나씩이다. 도면에 그려지지 않은 것은 수를 말한다
 * - 양 끝이 둥근 테두리라 여섯모인 창호, 네모인 벽의 번호와 갈린다. 기둥끼리, 보끼리만 어느 것의 번호인지 가린다: 기둥과 보의 번호는 글자부터 달라 서로 섞이지 않는다
 * - 기둥의 번호를 먼저 놓고 보가 비킨다. 보의 번호는 다른 보의 점선과 되도록 겹치지 않는다
 * - 일의 양: 기둥과 보마다 자리 하나를 찾는 일(joinerymarks.ts)
 */
import type { ExpressId } from '../contracts';
import type { FrameKind } from './frametypes';
import { seater, type MarkCounts, type Spot } from './joinerymarks';
import type { CutOptions, Paced, PlanCut, PlanLine } from './plancut';
import type { Lettering } from './roomtext';

/** 일람표의 종류를 요소마다. owner는 부품에서 그 기둥이나 보로(제 것도) */
export interface FrameMarkSource {
  of: ReadonlyMap<ExpressId, FrameKind>;
  owner: ReadonlyMap<ExpressId, ExpressId>;
}

/** 번호를 두르는 테두리(일람표의 번호도): 양 끝이 둥글어 여섯모인 창호와 네모인 벽의 번호와 갈린다 */
export function pill(x: number, y: number, wide: number, high: number): PlanLine {
  const [a, r] = [wide / 2 - high * 0.13, high * 0.78];
  const points = [1, -1].flatMap((s) => Array.from({ length: 9 }, (_, i) => (((i - 4) * Math.PI) / 8) * s).flatMap((w) => [x + s * (a + r * Math.cos(w)), y + r * Math.sin(w)]));
  return { points, closed: true };
}

/** 선들을 두른 네모: 가장 긴 변의 방향으로 */
function boxed(p: readonly number[][]): Omit<Spot, 'id' | 'key' | 'mark' | 'layer'> | null {
  let [long, u]: [number, [number, number]] = [0, [1, 0]];
  for (const l of p)
    for (let i = 0; i + 3 < l.length; i += 2) {
      const [x, y] = [l[i + 2]! - l[i]!, l[i + 3]! - l[i + 1]!];
      const d = Math.hypot(x, y);
      if (d > long + 1e-6) [long, u] = [d, [x / d, y / d]];
    }
  if (!long) return null;
  const n: [number, number] = [-u[1], u[0]];
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const l of p) for (let i = 0; i + 1 < l.length; i += 2) ((s, t) => ([b[0], b[1], b[2], b[3]] = [Math.min(b[0]!, s), Math.min(b[1]!, t), Math.max(b[2]!, s), Math.max(b[3]!, t)]))(l[i]! * u[0] + l[i + 1]! * u[1], l[i]! * n[0] + l[i + 1]! * n[1]);
  const [s, t] = [(b[0]! + b[2]!) / 2, (b[1]! + b[3]!) / 2];
  return { at: [u[0] * s + n[0] * t, u[1] * s + n[1] * t], u, n, w: (b[2]! - b[0]!) / 2, d: (b[3]! - b[1]!) / 2 };
}

/** 도면(plan — 글과 치수를 놓기 전의 것)에서 붙일 것을 한 번 읽고, 글자의 크기와 이미 놓은 글을 받아 번호를 놓는 함수를 돌려준다. own은 이 층에 그리는 요소인지 */
export function* frameMarks(plan: PlanCut, cut: CutOptions, { of, owner }: FrameMarkSource, own: (id: ExpressId) => boolean): Paced<(pen: Lettering, laid: Pick<PlanCut, 'rooms' | 'grids' | 'dims' | 'inner' | 'tags' | 'signs'>) => Paced<{ signs: NonNullable<PlanCut['signs']>; counts: MarkCounts }>> {
  const k = cut.toMetre > 0 && Number.isFinite(cut.toMetre) ? cut.toMetre : 1;
  const [su, sv] = [cut.shift[0] ?? 0, cut.shift[1] ?? 0];
  const metre = ({ points, closed }: PlanLine): number[] => [...points, ...(closed ? points.slice(0, 2) : [])].map((v, i) => v * k - (i % 2 ? sv : su));
  const seen = new Map<ExpressId, number[][]>();
  for (const list of [plan.elements, plan.overhead ?? []])
    for (const e of list) {
      const id = owner.get(e.id);
      const kind = id === undefined ? undefined : of.get(id);
      // 절단 높이 위의 기둥(위층에 걸린 것)은 이 층의 것이 아니다
      if (!kind || (list !== plan.elements && !kind.beam)) continue;
      const lines = seen.get(id!) ?? [];
      seen.set(id!, lines);
      for (const l of e.lines) lines.push(metre(l));
    }
  const spots = [...seen].sort(([a], [b]) => a - b).flatMap(([id, lines]): Spot[] => ((s, kind) => (s ? [{ ...s, id, key: id, mark: kind.mark, layer: kind.beam ? 'IfcBeam' : 'IfcColumn' }] : []))(boxed(lines), of.get(id)!));
  const unseen = [...of.keys()].filter((id) => own(id) && !seen.has(id)).length;
  yield;
  const places: [Spot[], ReturnType<typeof seater> extends Paced<infer P> ? P : never][] = [];
  for (const beam of ['IfcColumn', 'IfcBeam']) {
    const mine = spots.filter((s) => s.layer === beam);
    if (mine.length) places.push([mine, yield* seater(plan, cut, (id) => owner.get(id), mine, pill)]);
  }
  return function* (pen, laid) {
    const signs: NonNullable<PlanCut['signs']> = [];
    let tight = 0;
    for (const [mine, place] of places) {
      const { seat, put } = place(pen, { ...laid, signs: [...(laid.signs ?? []), ...signs] });
      for (const s of mine) {
        yield;
        const at = seat(s);
        if (at) signs.push(put(s, at));
        else tight++;
      }
    }
    return { signs, counts: { said: signs.length, tight, unseen } };
  };
}
