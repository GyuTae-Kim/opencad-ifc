/**
 * 층 평면에 바닥 · 지붕 · 천장 종류표의 번호를 적는다(88차, 순수 — DOM 없음). 앱은 「바닥·지붕·천장 번호 넣기」를 켰을 때만 부른다(dxf.ts). 번호는 decktypes.ts가 매긴 것이라 종류표와 같다.
 *
 * - 번호는 제 판의 속에 놓는다: 번호가 놓인 자리의 바닥(지붕 · 천장)이 그 종류다. 여러 켜로 따로 그린 바닥판과 마감은 같은 자리에 번호가 나란히 놓인다. 판마다 하나이고, 판의 가운데에서 가까운 빈자리다
 * - 바닥: 이 층에 든 것 가운데 윗면이 절단 높이보다 낮은 것. 절단 높이보다 위에 있는 바닥판은 위층의 바닥이라 적지 않고 센다. 지붕: 이 층에 든 것과, 위쪽에 파선으로 그린 것(20차).
 *   천장: 이 층에 든 것 모두. 결정(2026-12-25): 천장은 평면에 선이 없지만, 마감을 읽는 사람은 그 방의 천장을 평면에서 찾으므로 그 밑에 번호를 적는다
 * - 기울어진 네모를 두른 글이라 여섯모인 창호, 네모인 벽, 양 끝이 둥근 기둥과 보의 번호와 갈린다. 벽 · 가구의 단면선과 속, 다른 글과 치수에 겹치지 않고 가는 선은 되도록 비킨다(joinerymarks.ts seater). 자리가 없으면 줄이고, 그래도 없으면 빼고 센다
 * - 일의 양: 판마다 (글의 크기, 많아야 넷) × (자리, 많아야 577) × 그 둘레의 선과 글과 삼각형의 수. 가까운 자리가 비었으면 거기서 그친다
 */
import type { ExpressId } from '../contracts';
import type { DeckIn, DeckKind } from './decktypes';
import { seater, type MarkCounts } from './joinerymarks';
import type { CutOptions, Paced, PlanCut, PlanLine } from './plancut';
import type { Lettering } from './roomtext';
import { boxOf, Shelf, type Box } from './shelf';
import { intoFrame, type Frame } from './turnedcut';

type P2 = [number, number];
/** 종류표의 종류를 요소마다. owner는 부품에서 그 판으로(제 것도) */
export interface DeckMarkSource {
  of: ReadonlyMap<ExpressId, DeckKind>;
  owner: ReadonlyMap<ExpressId, ExpressId>;
}
/** 자리를 볼 격자의 칸 수 */
const GRID = 24;
/** 테두리의 속에서 볼 점들(너비와 높이의 비). 네 귀부터 */
const SPOTS = [0, 1, 0.5, 0.25, 0.75, 0.125, 0.875, 0.375, 0.625].flatMap((p) => [0, 1, 0.5, 0.25, 0.75].map((q) => [p, q] as const));

/** 번호를 두르는 기울어진 네모(종류표의 번호도) */
export const slab = (x: number, y: number, wide: number, high: number): PlanLine => ((a, b, s) => ({ points: [x - a - s, y - b, x + a - s, y - b, x + a + s, y + b, x - a + s, y + b], closed: true }))(wide / 2 + high * 0.45, high * 0.78, high * 0.4);

type Tri = readonly [P2, P2, P2];
/** 판 하나의 위에서 본 자리(도면의 m)와 위아래의 높이(장면의 m) */
interface Region {
  id: ExpressId;
  mark: string;
  layer: string;
  tris: Shelf<Tri>;
  /** 볼 자리들: 판의 가운데에서 가까운 것부터 */
  at: P2[];
}
const within = ([a, b, c]: Tri, [x, y]: P2): boolean => {
  const side = (p: P2, q: P2): number => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]);
  const [d, e, f] = [side(a, b), side(b, c), side(c, a)];
  return (d >= 0 && e >= 0 && f >= 0) || (d <= 0 && e <= 0 && f <= 0);
};
const topOf = ({ shape: { solids, at } }: DeckIn): number => solids.reduce((m, P) => P.reduce((n, v, i) => (i % 3 === 2 ? Math.max(n, v + at[2]) : n), m), -Infinity);

function regionOf({ id, shape: { solids, at } }: DeckIn, kind: DeckKind, F: Frame | undefined): Region | null {
  const tris = new Shelf<Tri>();
  let [area, sx, sy] = [0, 0, 0];
  const all: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const P of solids)
    for (let o = 0; o < P.length; o += 9) {
      const t = [0, 3, 6].map((k) => ((p) => (F ? intoFrame(F, p) : p).slice(0, 2))([P[o + k]! + at[0], P[o + k + 1]! + at[1], P[o + k + 2]! + at[2]])) as unknown as Tri;
      const a = Math.abs((t[1][0] - t[0][0]) * (t[2][1] - t[0][1]) - (t[2][0] - t[0][0]) * (t[1][1] - t[0][1])) / 2;
      if (a < 1e-6) continue;
      const b = boxOf(t.flat());
      tris.add(b, t);
      [area, sx, sy] = [area + a, sx + (a * (t[0][0] + t[1][0] + t[2][0])) / 3, sy + (a * (t[0][1] + t[1][1] + t[2][1])) / 3];
      for (const k of [0, 1] as const) (all[k] = Math.min(all[k], b[k])), (all[k + 2] = Math.max(all[k + 2]!, b[k + 2]!));
    }
  if (!area) return null;
  const mid: P2 = [sx / area, sy / area];
  const [w, h] = [all[2] - all[0], all[3] - all[1]];
  const far = (p: P2): number => Math.hypot(p[0] - mid[0], p[1] - mid[1]);
  const list = [mid, ...Array.from({ length: GRID * GRID }, (_, i): P2 => [all[0] + (w * ((i % GRID) + 0.5)) / GRID, all[1] + (h * (Math.floor(i / GRID) + 0.5)) / GRID])];
  return { id, mark: kind.mark, layer: kind.items[0]!.fact.cls, tris, at: list.filter((p) => tris.some([...p, ...p], (t) => within(t, p))).sort((a, b) => far(a) - far(b)) };
}

/** 도면(plan — 글과 치수를 놓기 전의 것)에서 번호를 적을 판들을 한 번 읽고, 글자의 크기와 이미 놓은 글을 받아 번호를 놓는 함수를 돌려준다. F는 돌린 도면의 틀, own은 이 층에 그리는 요소인지 */
export function* deckMarks(plan: PlanCut, cut: CutOptions, F: Frame | undefined, { of, owner }: DeckMarkSource, own: (id: ExpressId) => boolean): Paced<(pen: Lettering, laid: Pick<PlanCut, 'rooms' | 'grids' | 'dims' | 'inner' | 'tags' | 'signs'>) => Paced<{ signs: NonNullable<PlanCut['signs']>; counts: MarkCounts }>> {
  const above = new Set((plan.overhead ?? []).flatMap((e) => owner.get(e.id) ?? []));
  const regions: Region[] = [];
  let unseen = 0;
  for (const kind of new Set(of.values()))
    for (const deck of kind.items) {
      const { id } = deck;
      if (!own(id) && !(kind.role === 'roof' && above.has(id))) continue;
      yield;
      const r = kind.role === 'floor' && topOf(deck) > cut.z ? null : regionOf(deck, kind, F);
      if (r) regions.push(r);
      else unseen++;
    }
  // 작은 판부터: 넓은 바닥은 다른 데로 비킬 수 있다
  regions.sort((a, b) => a.at.length - b.at.length || a.id - b.id);
  const place = yield* seater(plan, cut, () => undefined, [], slab);
  return function* (pen, laid) {
    const { among, put } = place(pen, laid);
    const signs: NonNullable<PlanCut['signs']> = [];
    let tight = 0;
    for (const { id, mark, layer, tris, at } of regions) {
      yield;
      // 테두리가 모두 제 판의 속이어야 한다: 작은 구멍에도 걸치지 않게 촘촘히 본다
      const seat = among(mark, at, ([a, b, c, d]) => SPOTS.every(([p, q]) => ((x, y) => tris.some([x, y, x, y], (t) => within(t, [x, y])))(a + (c - a) * p, b + (d - b) * q)));
      if (seat) signs.push(put({ id, mark, layer }, seat));
      else tight++;
    }
    return { signs, counts: { said: signs.length, tight, unseen } };
  };
}
