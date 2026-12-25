/**
 * 층 평면의 계단과 경사로에 계단 상세도(92차)의 번호(ST1 · RP1)를 적는다(96차, 순수 — DOM 없음). 앱은 「계단 번호 넣기」를 켰을 때만 부른다(dxf.ts). 번호는 stairjobs.ts가 매긴 것이라 계단 상세도와 같다.
 *
 * - 번호를 붙이는 것: 이 도면에 선이 그려진 계단이다. 이 층에 든 계단인데 그려지지 않은 것은 센다
 * - 자리: 오르는 화살표의 꼬리 뒤(첫 단의 앞 바닥), 참의 속, 디딤판 위의 차례로 본다. 화살표에는 걸치지 않고, 벽 너머의 바닥에는 놓지 않는다. 벽과 가구의 선, 다른 글과 치수에는 겹치지 않고 가는 선은 되도록 비킨다(joinerymarks.ts seater).
 *   디딤판이 0.3 m보다 좁아 글이 디딤판의 선에 걸치는 것은 앞의 두 자리가 없을 때뿐이다. 그래도 자리가 없으면 줄이고, 그래도 없으면 빼고 센다
 * - 꼴: 네모 두 겹이다. 여섯모인 창호, 네모 하나인 벽, 양 끝이 둥근 기둥과 보, 기울어진 네모인 바닥의 번호와 갈린다
 * - 일의 양: 계단마다 (글의 크기, 많아야 넷) × (자리, 많아야 몇백) × 그 둘레의 선과 글의 수
 */
import type { ExpressId } from '../contracts';
import { seater, type MarkCounts } from './joinerymarks';
import { Cover, segsOf, type Segs } from './planarea';
import type { CutOptions, Paced, PlanCut, PlanLine } from './plancut';
import type { Lettering } from './roomtext';
import { boxOf, meets, Near, Shelf, type Box } from './shelf';
import type { StairGauge } from './stairgauge';
import { intoFrame, type Frame } from './turnedcut';

type P2 = [number, number];
/** 계단마다의 번호와 잰 것. owner는 부품에서 그 계단으로(제 것도) */
export interface StairMarkSource {
  of: ReadonlyMap<ExpressId, { mark: string; ramp: boolean; gauge: StairGauge }>;
  owner: ReadonlyMap<ExpressId, ExpressId>;
}
/** 화살표의 꼬리에서 볼 거리와 옆으로 비킨 거리(m) */
const BACK = Array.from({ length: 16 }, (_, i) => 0.25 + i * 0.12);
const ASIDE = [0, 0.3, -0.3, 0.6, -0.6];
/** 디딤판 위에서 볼 격자의 칸 수, 화살표에서 뗄 거리(m) */
const GRID = 12;
const OFF = 0.04;

export const plaque = (x: number, y: number, wide: number, high: number): PlanLine => ((a, b) => ({ points: [x - a, y - b, x + a, y - b, x + a, y + b, x - a, y + b], closed: true }))(wide / 2 + high * 0.6, high * 0.85);

interface Region {
  id: ExpressId;
  mark: string;
  layer: string;
  /** 꼬리 뒤의 자리들과, 참과 디딤판의 자리들 */
  tail: P2[];
  on: P2[];
  /** 디딤판과 참 */
  cover: Cover | null;
  arrow: Near;
  from: P2 | null;
}

/** 도면(plan — 글과 치수를 놓기 전의 것)에서 번호를 붙일 계단들을 한 번 읽고, 글자의 크기와 이미 놓은 글을 받아 번호를 놓는 함수를 돌려준다. F는 돌린 도면의 틀, own은 이 층에 그리는 요소인지 */
export function* stairMarks(plan: PlanCut, cut: CutOptions, F: Frame | undefined, { of, owner }: StairMarkSource, own: (id: ExpressId) => boolean): Paced<(pen: Lettering, laid: Pick<PlanCut, 'rooms' | 'grids' | 'dims' | 'inner' | 'tags' | 'signs'>) => Paced<{ signs: NonNullable<PlanCut['signs']>; counts: MarkCounts }>> {
  const k = cut.toMetre > 0 && Number.isFinite(cut.toMetre) ? cut.toMetre : 1;
  const [su, sv] = [cut.shift[0] ?? 0, cut.shift[1] ?? 0];
  const metre = (p: readonly number[]): number[] => p.map((v, i) => v * k - (i % 2 ? sv : su));
  const drawn = new Map<ExpressId, number[]>();
  for (const e of [...plan.elements, ...(plan.beyond ?? [])]) {
    const id = owner.get(e.id);
    if (id === undefined || !of.has(id)) continue;
    const list = drawn.get(id) ?? [];
    drawn.set(id, list);
    for (const l of e.lines) for (const v of metre(l.points)) list.push(v);
  }
  // 꼬리와 번호 사이에 벽이 없어야 한다
  const walls = new Shelf<Box>();
  for (const e of plan.elements) {
    if (owner.has(e.id)) continue;
    for (const { points, closed } of e.lines) {
      const p = metre(points);
      for (let i = 0; i + (closed ? 1 : 3) < p.length; i += 2) ((s) => walls.add(boxOf(s), s))([p[i]!, p[i + 1]!, p[(i + 2) % p.length]!, p[(i + 3) % p.length]!] as Box);
    }
  }
  const arrows = new Map<ExpressId, number[][]>();
  for (const c of plan.climbs ?? []) ((id) => id !== undefined && (arrows.get(id)?.push(...c.lines.map((l) => metre(l.points))) ?? arrows.set(id, c.lines.map((l) => metre(l.points)))))(owner.get(c.id));
  yield;
  const regions: Region[] = [];
  for (const [id, points] of drawn) {
    const { mark, ramp, gauge } = of.get(id)!;
    const shown = boxOf(points);
    const loops = gauge.runs.flatMap((r) => r.treads.filter((t) => t.z <= cut.z + 1e-3).map((t) => ({ landing: t.landing, loops: t.loops.map((l) => (F ? l.flatMap((_, i) => (i % 2 ? [] : intoFrame(F, [l[i]!, l[i + 1]!, 0]).slice(0, 2))) : l)) })));
    // 여러 층을 지나는 계단은 이 도면에 그린 데만
    const seen = loops.filter(({ loops: l }) => ((b) => b[0] < shown[2] + 0.01 && b[2] > shown[0] - 0.01 && b[1] < shown[3] + 0.01 && b[3] > shown[1] - 0.01)(boxOf(l.flat())));
    const segs: Segs = [];
    for (const t of seen) for (const l of t.loops) segsOf(l, segs);
    const cover = segs.length ? new Cover(segs) : null;
    const spots = (box: Box, n: number): P2[] => Array.from({ length: n * n }, (_, i): P2 => [box[0] + ((box[2] - box[0]) * ((i % n) + 0.5)) / n, box[1] + ((box[3] - box[1]) * (Math.floor(i / n) + 0.5)) / n]);
    const near = (l: P2[], [x, y]: P2): P2[] => l.sort((a, b) => Math.hypot(a[0] - x, a[1] - y) - Math.hypot(b[0] - x, b[1] - y));
    const mid = (b: Box): P2 => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
    const on = [...seen.filter((t) => t.landing).flatMap((t) => ((b) => near(spots(b, 7), mid(b)))(boxOf(t.loops.flat()))), ...near(spots(shown, GRID * 2), mid(shown))];
    const lines = arrows.get(id) ?? [];
    const path = lines[0];
    let tail: P2[] = [];
    let from: P2 | null = null;
    if (path) {
      from = [path[0]!, path[1]!];
      const l = Math.hypot(path[2]! - from[0], path[3]! - from[1]) || 1;
      const [ux, uy] = [(path[2]! - from[0]) / l, (path[3]! - from[1]) / l];
      tail = BACK.flatMap((t) => ASIDE.map((s) => ({ t: t + Math.abs(s) * 0.5, p: [from![0] - ux * t - uy * s, from![1] - uy * t + ux * s] as P2 }))).sort((a, b) => a.t - b.t).map((x) => x.p);
    }
    const flat = lines.flatMap((p) => Array.from({ length: p.length / 2 - 1 }, (_, i) => p.slice(i * 2, i * 2 + 4)).flat());
    regions.push({ id, mark, layer: ramp ? 'IfcRamp' : 'IfcStair', tail, on, cover, arrow: new Near(flat), from });
  }
  regions.sort((a, b) => a.id - b.id);
  const unseen = [...of.keys()].filter((id) => own(id) && !drawn.has(id)).length;
  const place = yield* seater(plan, cut, () => undefined, [], plaque);
  return function* (pen, laid) {
    const { among, put } = place(pen, laid);
    const signs: NonNullable<PlanCut['signs']> = [];
    let tight = 0;
    for (const r of regions) {
      yield;
      const clear = ([a, b, c, d]: Box): boolean => {
        const wide: Box = [a - OFF, b - OFF, c + OFF, d + OFF];
        const s = r.arrow.in(wide);
        for (let i = 0; i + 3 < s.length; i += 4) if (inBox(s.slice(i, i + 4) as Box, wide)) return false;
        return true;
      };
      const open = (box: Box): boolean => clear(box) && !walls.some(boxOf([...r.from!, (box[0] + box[2]) / 2, (box[1] + box[3]) / 2]), (w) => meets(w, [...r.from!, (box[0] + box[2]) / 2, (box[1] + box[3]) / 2]));
      const inside = (box: Box): boolean => clear(box) && (!r.cover || [[0, 0], [1, 0], [1, 1], [0, 1], [0.5, 0.5]].every(([p, q]) => r.cover!.has(box[0] + (box[2] - box[0]) * p!, box[1] + (box[3] - box[1]) * q!)));
      const [ahead, on] = [r.from ? among(r.mark, r.tail, open) : null, among(r.mark, r.on, inside)];
      const seat = ahead && (!on || ahead.cost <= on.cost) ? ahead : on;
      if (!seat) {
        tight++;
        continue;
      }
      const own = put(r, seat);
      // 바깥 네모 하나를 더: 글의 높이의 0.18배 밖
      const [x, y, h] = [own.texts[0]!.x, own.texts[0]!.y, own.texts[0]!.height * 0.18];
      own.lines.push({ closed: true, points: own.lines[0]!.points.map((v, i) => v + Math.sign(v - (i % 2 ? y : x)) * h) });
      signs.push(own);
    }
    return { signs, counts: { said: signs.length, tight, unseen } };
  };
}
/** 토막이 상자에 닿는지 */
export function inBox([ax, ay, bx, by]: Box, [x0, y0, x1, y1]: Box): boolean {
  let [s, t] = [0, 1];
  for (const [p, d, lo, hi] of [[ax, bx - ax, x0, x1], [ay, by - ay, y0, y1]] as const) {
    if (!d) {
      if (p < lo || p > hi) return false;
      continue;
    }
    const [e, f] = [(lo - p) / d, (hi - p) / d];
    s = Math.max(s, Math.min(e, f));
    t = Math.min(t, Math.max(e, f));
  }
  return s <= t;
}
