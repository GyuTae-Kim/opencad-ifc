/**
 * 층 평면의 문과 창 곁에 창호표의 번호를 붙인다(80차, 순수 — DOM 없음). 앱은 「창호 번호 넣기」를 켰을 때만 부른다(dxf.ts). 번호는 joinery.ts가 매긴 것이라 창호표와 같다.
 *
 * - 도면에 그린 것(절단 높이에서 잘렸거나 그 아래로 폭과 깊이가 보이는 것)에만 하나씩 붙인다. 절단 높이에 걸리지 않는 높은 창과 낮은 창은 도면에 없으므로 붙이지 않고 수를 말한다
 * - 여섯모를 두른 가로 글이고, 치수의 수와 섞이지 않는다. 제 것의 앞이나 뒤에 바로 놓고, 그럴 자리가 없으면 떨어진 데에 놓고 지시선으로 잇는다
 * - 다른 문이나 창의 번호로 읽히지 않게: 지시선이 없는 것은 글에서 가장 가까운 문이나 창이 제 것이고(다음 것이 1.4배 넘게 멀고), 글과 제 것 사이에 벽이 없어야 한다. 지시선은 다른 문과 창을 지나지 않는다
 * - 벽과 가구의 단면선 · 벽의 속 · 방의 글 · 격자의 이름 · 치수의 글과 선 · 덕트의 글에 겹치지 않고, 문 열림과 너머의 선은 되도록 비킨다. 자리가 없으면 줄이고(종이에서는 읽을 수 있는 크기까지), 그래도 안 되면 빼고 센다
 * - 일의 양: 문과 창마다 (글의 크기, 많아야 넷) × (자리, 많아야 120) × (그 둘레의 선과 글의 수). 벽의 번호가 다른 자리를 하나도 찾지 못했을 때만 보는 먼 자리(stray, 85차)는 면마다 많아야 넷 × 336 × 둘
 */
import type { ExpressId } from '../contracts';
import { inLoop } from './beyond';
import { DIM } from './chains';
import type { Gauged, JoineryKind } from './joinery';
import { plate } from './joinerysheet';
import type { CutOptions, Paced, PlanCut, PlanLine } from './plancut';
import type { Lettering } from './roomtext';
import { boxOf, meets, Shelf, within, type Box } from './shelf';
import { intoFrame, type Frame } from './turnedcut';
import { apart, type Quad } from './walldims';

/** 붙인 것, 자리가 없던 것, 이 층의 것이지만 도면에 그려지지 않은 것의 수 */
export interface MarkCounts {
  said: number;
  tight: number;
  unseen: number;
  /** 문이나 창 너머로 이어진 벽들에 하나만 붙인 번호의 수(84차 — 벽의 번호에만, 있을 때만) */
  once?: number;
  /** 자리가 없어 이름을 적지 못한 나가는 데의 수(99차 — 나가는 길에만) */
  unnamed?: number;
}
/** 위에서 보인다고 할 만한 깊이(m) */
const THIN = 0.01;
type P2 = [number, number];
type Line = [number, number, number, number];
/** 번호를 붙일 것 하나(도면의 m): 가운데, 폭의 방향과 앞뒤의 방향, 반 폭과 반 깊이. key가 같은 것끼리는 한 번호를 나눠 쓴다(벽 — 83차) */
export interface Spot {
  id: ExpressId;
  key: number;
  mark: string;
  layer: string;
  at: P2;
  u: P2;
  n: P2;
  w: number;
  d: number;
}
/** 창호표의 종류를 요소마다. owner는 문과 창을 이루는 부품에서 그 문이나 창으로 */
export interface MarkSource {
  of: ReadonlyMap<ExpressId, { kind: JoineryKind; one: Gauged }>;
  owner: ReadonlyMap<ExpressId, ExpressId>;
}

const near = ({ at, u, n, w, d }: Spot, [x, y]: P2): P2 => {
  const [p, q] = [(x - at[0]) * u[0] + (y - at[1]) * u[1], (x - at[0]) * n[0] + (y - at[1]) * n[1]];
  const [s, t] = [Math.max(-w, Math.min(w, p)), Math.max(-d, Math.min(d, q))];
  return [at[0] + u[0] * s + n[0] * t, at[1] + u[1] * s + n[1] * t];
};

/** p에서 볼록한 고리의 속 q로 가는 선이 고리와 만나는 데 */
function met(p: P2, q: P2, ring: readonly number[]): P2 {
  const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
  let first = 1;
  ring.forEach((_, i) => {
    if (i % 2) return;
    const [ax, ay, bx, by] = [ring[i]! - p[0], ring[i + 1]! - p[1], ring[(i + 2) % ring.length]! - p[0], ring[(i + 3) % ring.length]! - p[1]];
    const [ex, ey] = [bx - ax, by - ay];
    const det = dx * ey - dy * ex;
    if (!det) return;
    const [t, u] = [(ax * ey - ay * ex) / det, (ax * dy - ay * dx) / det];
    if (t >= 0 && u >= 0 && u <= 1) first = Math.min(first, t);
  });
  return [p[0] + dx * first, p[1] + dy * first];
}

/** 위에서 본 네모: 틀의 상자의 여덟 귀를 폭의 방향과 그 직각으로 잰다. F는 돌린 도면의 틀 */
function spotOf(id: ExpressId, kind: JoineryKind, { frame, box, sized }: Gauged, F: Frame | undefined): Spot | null {
  if (!box) return null;
  const [X, Y, Z] = frame.map((v) => (F ? intoFrame(F, v) : v)) as [number[], number[], number[]];
  const l = Math.hypot(X[0]!, X[1]!);
  const u: P2 = l > 1e-6 ? [X[0]! / l, X[1]! / l] : [1, 0];
  const n: P2 = [0 - u[1], u[0]];
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const x of [sized[0], sized[2]]) for (const y of [box[4], box[5]]) for (const z of [box[1], box[3]]) {
    const p = [0, 1].map((i) => X[i]! * x + Y[i]! * y + Z[i]! * z) as P2;
    const [s, t] = [p[0] * u[0] + p[1] * u[1], p[0] * n[0] + p[1] * n[1]];
    [b[0], b[1], b[2], b[3]] = [Math.min(b[0]!, s), Math.min(b[1]!, t), Math.max(b[2]!, s), Math.max(b[3]!, t)];
  }
  const [s, t] = [(b[0]! + b[2]!) / 2, (b[1]! + b[3]!) / 2];
  return { id, key: id, mark: kind.mark, layer: kind.door ? 'IfcDoor' : 'IfcWindow', at: [u[0] * s + n[0] * t, u[1] * s + n[1] * t], u, n, w: (b[2]! - b[0]!) / 2, d: (b[3]! - b[1]!) / 2 };
}

/** 글자의 크기와 이미 놓은 글을 받아 번호를 놓는 함수 */
export type Marker = (pen: Lettering, laid: Pick<PlanCut, 'rooms' | 'grids' | 'dims' | 'inner' | 'tags'>) => Paced<{ signs: NonNullable<PlanCut['signs']>; counts: MarkCounts }>;
/** 도면(plan — 글과 치수를 놓기 전의 것)에서 붙일 것과 비킬 것을 한 번 읽고, 글자의 크기와 이미 놓은 글을 받아 번호를 놓는 함수를 돌려준다. own은 이 층에 그리는 요소인지 */
export function* joineryMarks(plan: PlanCut, cut: CutOptions, F: Frame | undefined, { of, owner }: MarkSource, own: (id: ExpressId) => boolean): Paced<Marker> {
  const k = cut.toMetre > 0 && Number.isFinite(cut.toMetre) ? cut.toMetre : 1;
  const [su, sv] = [cut.shift[0] ?? 0, cut.shift[1] ?? 0];
  const metre = (p: readonly number[]): number[] => p.map((v, i) => v * k - (i % 2 ? sv : su));
  const all = new Map<ExpressId, Spot | null>();
  const at = (id: ExpressId): Spot | null => {
    if (!all.has(id)) all.set(id, ((x) => x ? spotOf(id, x.kind, x.one, F) : null)(of.get(id)));
    return all.get(id)!;
  };
  const seen = new Set(plan.elements.flatMap((e) => owner.get(e.id) ?? []));
  // 자르지 않은 것은 위에서 보아 폭과 깊이가 있어야 한다: 벽 속에 든 낮은 창은 벽면과 겹친 선 하나로만 남는다
  const low = new Map<ExpressId, number[]>();
  for (const e of plan.beyond ?? []) {
    const id = owner.get(e.id);
    if (id === undefined || seen.has(id)) continue;
    const list = low.get(id) ?? [];
    low.set(id, list);
    for (const l of e.lines) for (const v of metre(l.points)) list.push(v);
  }
  for (const [id, p] of low) {
    const s = at(id);
    if (!s) continue;
    const reach = (d: P2): number => {
      let [a, b] = [Infinity, -Infinity];
      for (let i = 0; i + 1 < p.length; i += 2) ((v) => ([a, b] = [Math.min(a, v), Math.max(b, v)]))(p[i]! * d[0] + p[i + 1]! * d[1]);
      return b - a;
    };
    if (reach(s.u) > s.w && reach(s.n) > THIN) seen.add(id);
  }
  const spots = [...seen].sort((a, b) => a - b).flatMap((id) => at(id) ?? []);
  const unseen = [...of.keys()].filter((id) => own(id) && !seen.has(id)).length;
  yield;
  const place = yield* seater(plan, cut, (id) => owner.get(id), spots, plate);
  return function* (pen, laid) {
    const { seat, put } = place(pen, laid);
    const signs: NonNullable<PlanCut['signs']> = [];
    let tight = 0;
    for (const s of spots) {
      yield;
      const got = seat(s);
      if (got) signs.push(put(s, got));
      else tight++;
    }
    return { signs, counts: { said: signs.length, tight, unseen } };
  };
}

/** within이 보는 자리: 가운데부터, 남는 폭과 높이에 견준 비 */
const INSIDE = [0, 0.35, -0.35, 0.7, -0.7, 1, -1].flatMap((q) => [0, 0.35, -0.35, 0.7, -0.7, 1, -1].map((p): P2 => [p, q])).sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
/** stray가 보는 자리(글자 크기 배율 1에 견준 m): 면에서 글까지의 틈과 면을 따라 비킨 거리, 지시선의 길이로 삼는 값. 짧은 것부터 */
const STRAYS = [0.15, 0.35, 0.6, 0.8, 1.3, 1.9, 2.6, 3.4].flatMap((far) => Array.from({ length: 21 }, (_, i) => (i - 10) / 4).map((slide) => ({ far, slide, long: Math.hypot(far, slide) }))).sort((a, b) => a.long - b.long);
/** 번호를 놓은 자리: 글의 가운데와 크기, 있으면 지시선, 걸치는 것이 적을수록 작은 값 */
export interface Seat {
  x: number;
  y: number;
  size: number;
  lead?: Line;
  cost: number;
}
/** 자리를 찾고(없으면 null. clean이면 가는 선에도 걸치지 않고 그 너머도 아닌 바로 곁만 — 85차 입면도), 정한 자리에 번호를 놓는다. 놓은 것은 다음 번호가 비킨다 */
export interface Seater {
  seat(s: Spot, clean?: boolean): Seat | null;
  /** 제 네모의 속에서 어느 선에도 닿지 않는 자리(85차 입면도). least는 줄여도 되는 비 */
  within(s: Spot, least?: number): Seat | null;
  /** seat가 어느 면에서도 자리를 찾지 못했을 때(85차): 면을 따라 글의 너비보다 멀리 비켜 지시선으로 잇는다 */
  stray(s: Spot): Seat | null;
  /** 가운데를 놓을 후보 at(앞의 것이 나은 자리) 가운데 테두리가 holds를 만족하는 첫 빈자리(88차 — 바닥 · 지붕 · 천장의 번호). 빈자리가 없으면 가는 선에 가장 적게 걸치는 자리 */
  among(mark: string, at: readonly P2[], holds: (box: Box) => boolean): Seat | null;
  put(s: Pick<Spot, 'id' | 'mark' | 'layer'>, at: Seat): NonNullable<PlanCut['signs']>[number];
}
/** 번호의 자리 찾기(83차에 벽 번호 wallmarks.ts와 함께 쓰게 나눔). keyOf는 도면의 요소가 어느 것의 선인지, spots는 번호로 가릴 모든 것, frame은 글을 두르는 볼록한 테두리 */
export function* seater(plan: PlanCut, cut: CutOptions, keyOf: (id: ExpressId) => number | undefined, spots: readonly Spot[], frame: (x: number, y: number, wide: number, high: number) => PlanLine): Paced<(pen: Lettering, laid: Pick<PlanCut, 'rooms' | 'grids' | 'dims' | 'inner' | 'tags' | 'signs'>) => Seater> {
  const k = cut.toMetre > 0 && Number.isFinite(cut.toMetre) ? cut.toMetre : 1;
  const [su, sv] = [cut.shift[0] ?? 0, cut.shift[1] ?? 0];
  const metre = (p: readonly number[]): number[] => p.map((v, i) => v * k - (i % 2 ? sv : su));
  const [hard, soft] = [new Shelf<{ l: Line; key: number | undefined }>(), new Shelf<Line>()];
  const each = ({ points, closed }: PlanLine, put: (l: Line) => void): void => {
    const p = metre(points);
    for (let i = 0; i + 3 < p.length; i += 2) put([p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!]);
    if (closed) put([p[p.length - 2]!, p[p.length - 1]!, p[0]!, p[1]!]);
  };
  const lay = (shelf: Shelf<Line>, list: readonly PlanLine[]): void => list.forEach((l) => each(l, (s) => shelf.add(boxOf(s), s)));
  for (const e of plan.elements) for (const l of e.lines) each(l, (s) => hard.add(boxOf(s), { l: s, key: keyOf(e.id) }));
  const held = new Shelf<readonly (readonly number[])[]>();
  for (const e of plan.fills ?? []) for (const r of e.regions) ((m) => held.add(boxOf(m[0]!), m))(r.map(metre));
  yield;
  for (const list of [plan.beyond, plan.overhead, plan.climbs, plan.seams, plan.ceiling]) for (const e of list ?? []) lay(soft, e.lines);
  for (const { leaves, marks } of plan.swings ?? []) {
    lay(soft, (marks ?? []).flat());
    for (const { hinge, tip, radius, from, to } of leaves) {
      const sweep = (((to - from + 360) % 360) * Math.PI) / 180;
      lay(soft, [{ points: [...hinge, ...tip], closed: false }, { points: Array.from({ length: 9 }, (_, i) => (from * Math.PI) / 180 + (sweep * i) / 8).flatMap((a) => [hinge[0] + radius * Math.cos(a), hinge[1] + radius * Math.sin(a)]), closed: false }]);
    }
  }
  const rects = new Shelf<Spot>();
  const quadOf = ({ at, u, n, w, d }: Spot): Quad => [[-w, -d], [w, -d], [w, d], [-w, d]].map(([p, q]): P2 => [at[0] + u[0] * p! + n[0] * q!, at[1] + u[1] * p! + n[1] * q!]);
  for (const s of spots) rects.add(boxOf(quadOf(s).flat()), s);

  return (pen, { rooms, grids, dims, inner, tags, signs }) => {
    const full = DIM * pen.size;
    const [texts, lines, axes] = [new Shelf<Quad>(), new Shelf<Line>(), new Shelf<Line>()];
    for (const l of [...(rooms ?? []).flatMap((r) => r.lines), ...(grids ?? []).flatMap((g) => [...g.tags, ...(g.dims?.texts ?? [])]), ...(dims?.texts ?? []), ...(inner?.texts ?? []), ...(tags ?? []).flatMap((t) => t.texts), ...(signs ?? []).flatMap((t) => t.texts)]) {
      const a = ((l.turn ?? 0) * Math.PI) / 180;
      const [c, s, w, h] = [Math.cos(a), Math.sin(a), (l.width * k) / 2 + full / 8, (l.height * k) / 2 + full / 8];
      const [x, y] = metre([l.x, l.y]) as P2;
      const q = [[-w, -h], [w, -h], [w, h], [-w, h]].map(([p, r]): P2 => [x + p! * c - r! * s, y + p! * s + r! * c]);
      texts.add(boxOf(q.flat()), q);
    }
    for (const list of [...(grids ?? []).flatMap((g) => [g.leads, g.dims?.lines]), dims?.lines, inner?.lines, ...(tags ?? []).map((t) => t.lines), ...(signs ?? []).map((t) => t.lines)]) lay(lines, list ?? []);
    for (const g of grids ?? []) lay(axes, g.lines);
    const inside = (p: P2): boolean => held.some([...p, ...p], (r) => r.reduce((on, loop) => on !== inLoop(loop, ...p), false));
    const quad = ([a, b, c, d]: Box): Quad => [[a, b], [c, b], [c, d], [a, d]];
    /** 글을 놓을 수 없으면 null, 있으면 걸치는 것이 적을수록 작은 값 */
    const cost = (box: Box): number | null => {
      if (texts.some(box, (t) => !apart(t, quad(box))) || hard.some(box, ({ l }) => !!within(l, 0, box)) || lines.some(box, (l) => !!within(l, 0, box)) || inside([(box[0] + box[2]) / 2, (box[1] + box[3]) / 2])) return null;
      return Math.min(6, soft.count(box, (l) => !!within(l, 0, box))) * 0.1 + axes.count(box, (l) => !!within(l, 0, box)) * 0.15;
    };
    const clear = (l: Line, own: number): boolean => !texts.some(boxOf(l), (t) => !apart(t, [[l[0], l[1]], [l[2], l[3]], [l[2], l[3]], [l[0], l[1]]])) && !rects.some(boxOf(l), (s) => s.key !== own && !apart(quadOf(s), [[l[0], l[1]], [l[2], l[3]], [l[2], l[3]], [l[0], l[1]]]));
    const seat = (s: Spot, clean = false): Seat | null => {
      for (let size = full; size >= full * (pen.least ?? 0.5) - 1e-9; size *= 0.8) {
        // 여섯모까지의 반 너비와 반 높이
        const [hw, hh] = [(pen.wide(s.mark) * size) / 2 + size * 0.7, size * 0.85];
        const pad = size * 0.15;
        let best: Seat | null = null;
        const reach = Math.abs(s.n[0]) * hw + Math.abs(s.n[1]) * hh;
        for (const far of [0, 0.5, 1, 1.6, 2.4].map((v) => v * size)) {
          // 더 가까운 데에 걸리는 선이 있으면 조금 더 떨어진 데도 본다
          if (best && (far / size) * 0.08 >= best.cost) break;
          for (const side of [1, -1])
            for (const slide of [0, 0.35, -0.35, 0.7, -0.7].map((v) => v * s.w)) {
              const t = side * (s.d + far + pad + reach);
              const [x, y]: P2 = [s.at[0] + s.u[0] * slide + s.n[0] * t, s.at[1] + s.u[1] * slide + s.n[1] * t];
              const c = cost([x - hw - pad, y - hh - pad, x + hw + pad, y + hh + pad]);
              if (c === null || (clean && c)) continue;
              const all = c + (far / size) * 0.08 + (Math.abs(slide) / (s.w || 1)) * 0.1 + (side < 0 ? 0.02 : 0);
              if (best && all >= best.cost) continue;
              // 가장 가까운 문이나 창이 제 것이고 그 사이에 벽이 없는지
              const p = near(s, [x, y]);
              const gap = Math.hypot(x - p[0], y - p[1]);
              const wide = gap * 1.4;
              if (rects.some([x - wide, y - wide, x + wide, y + wide], (o) => o.key !== s.key && ((q) => Math.hypot(x - q[0], y - q[1]) <= wide)(near(o, [x, y])))) continue;
              if (hard.some(boxOf([x, y, ...p]), ({ l, key }) => key !== s.key && meets(l, [x, y, ...p]))) continue;
              // 제 것의 테두리에 닿기 바로 앞까지
              const to: Line = [x, y, p[0] + ((x - p[0]) * 0.01) / (gap || 1), p[1] + ((y - p[1]) * 0.01) / (gap || 1)];
              if (clean && soft.some(boxOf(to), (l) => meets(l, to))) continue;
              best = { x, y, size, cost: all };
            }
        }
        if (best) return best;
        if (clean) continue;
        // 떨어진 데: 지시선은 제 것의 앞이나 뒤의 가운데에서 나간다
        for (const far of [0.8, 1.3, 1.9, 2.6, 3.4].map((v) => v * pen.size)) {
          for (const side of [1, -1])
            for (const slide of [0, 0.4, -0.4, 0.9, -0.9, 1.5, -1.5].map((v) => v * pen.size)) {
              const t = side * (s.d + far + reach);
              const [x, y]: P2 = [s.at[0] + s.u[0] * slide + s.n[0] * t, s.at[1] + s.u[1] * slide + s.n[1] * t];
              const c = cost([x - hw - pad, y - hh - pad, x + hw + pad, y + hh + pad]);
              if (c === null) continue;
              const tip: P2 = [s.at[0] + s.n[0] * side * s.d, s.at[1] + s.n[1] * side * s.d];
              const lead: Line = [...tip, ...met(tip, [x, y], frame(x, y, pen.wide(s.mark) * size, size).points)];
              if (!clear(lead, s.key) || lines.some(boxOf(lead), (l) => meets(l, lead))) continue;
              const all = c + Math.abs(slide / pen.size) * 0.1 + (side < 0 ? 0.02 : 0);
              if (!best || all < best.cost) best = { x, y, size, lead, cost: all };
            }
          if (best) return best;
        }
      }
      return null;
    };
    // 짧은 토막은 귀나 문설주에 붙어 있어, 글을 그 앞에 두면 너비가 옆 벽에 걸린다(85차): 면에 더 가까운 데와, 글의 반 너비보다 멀리 비킨 데를 지시선이 짧은 것부터 본다. over면 지시선이 치수의 선을 지나도 된다
    const strays = (s: Spot, over: boolean): Seat | null => {
      for (let size = full; size >= full * (pen.least ?? 0.5) - 1e-9; size *= 0.8) {
        const [hw, hh, pad] = [(pen.wide(s.mark) * size) / 2 + size * 0.7, size * 0.85, size * 0.15];
        const reach = Math.abs(s.n[0]) * hw + Math.abs(s.n[1]) * hh;
        let best: Seat | null = null;
        for (const { far, slide, long } of STRAYS) {
          if (best && long >= best.cost) break;
          for (const side of [1, -1]) {
            const tip: P2 = [s.at[0] + s.n[0] * side * s.d, s.at[1] + s.n[1] * side * s.d];
            const t = side * (far * pen.size + reach);
            const [x, y]: P2 = [tip[0] + s.u[0] * slide * pen.size + s.n[0] * t, tip[1] + s.u[1] * slide * pen.size + s.n[1] * t];
            const c = cost([x - hw - pad, y - hh - pad, x + hw + pad, y + hh + pad]);
            if (c === null || (best && long + c >= best.cost)) continue;
            const end = met(tip, [x, y], frame(x, y, pen.wide(s.mark) * size, size).points);
            const l = Math.hypot(end[0] - tip[0], end[1] - tip[1]);
            // 벽면에 누운 선은 벽과 가려 볼 수 없다
            if (l < 0.1 * pen.size || Math.abs((end[0] - tip[0]) * s.n[0] + (end[1] - tip[1]) * s.n[1]) < l * 0.2) continue;
            const lead: Line = [...tip, ...end];
            const off: Line = [tip[0] + ((end[0] - tip[0]) * 0.001) / l, tip[1] + ((end[1] - tip[1]) * 0.001) / l, ...end];
            // 벽은 제 무리의 것이라도 지나지 않는다. 벽 속 5 mm부터 본다: 다른 벽에 묻힌 토막의 면은 그 벽의 면으로 보인다
            if (!clear([tip[0] - s.n[0] * side * 0.005, tip[1] - s.n[1] * side * 0.005, ...end], s.key) || hard.some(boxOf(off), (o) => meets(o.l, off))) continue;
            const passed = lines.count(boxOf(lead), (o) => meets(o, lead));
            if (passed && !over) continue;
            const all = long + c + passed * 0.5;
            if (!best || all < best.cost) best = { x, y, size, lead, cost: all };
          }
        }
        if (best) return best;
      }
      return null;
    };
    const stray: Seater['stray'] = (s) => strays(s, false) ?? strays(s, true);
    const inRect: Seater['within'] = (s, least = 0) => {
      for (let size = full; size >= full * Math.max(least, pen.least ?? 0.5) - 1e-9; size *= 0.8) {
        const pad = size * 0.15;
        const [hw, hh] = [(pen.wide(s.mark) * size) / 2 + size * 0.7 + pad, size * 0.85 + pad];
        const [a, b] = [s.w - hw, s.d - hh];
        if (a < 0 || b < 0) continue;
        for (const [p, q] of INSIDE) {
          const [x, y] = [s.at[0] + p * a, s.at[1] + q * b];
          if (cost([x - hw, y - hh, x + hw, y + hh]) === 0) return { x, y, size, cost: 0 };
        }
      }
      return null;
    };
    const among: Seater['among'] = (mark, at, holds) => {
      for (let size = full; size >= full * (pen.least ?? 0.5) - 1e-9; size *= 0.8) {
        const pad = size * 0.15;
        // 기울어진 테두리의 귀는 글에서 0.85배까지 나간다
        const [hw, hh] = [(pen.wide(mark) * size) / 2 + size * 0.85 + 2 * pad, size * 0.85 + pad];
        let best: Seat | null = null;
        for (const [x, y] of at) {
          const box: Box = [x - hw, y - hh, x + hw, y + hh];
          const c = holds(box) ? cost(box) : null;
          if (c !== null && (!best || c < best.cost)) best = { x, y, size, cost: c };
          if (best?.cost === 0) return best;
        }
        if (best) return best;
      }
      return null;
    };
    const back = (points: readonly number[]): number[] => points.map((v, i) => (v + (i % 2 ? sv : su)) / k);
    const put: Seater['put'] = (s, { x, y, size, lead }) => {
      const wide = pen.wide(s.mark) * size;
      const round = frame(x, y, wide, size);
      const [px, py] = back([x, y]) as P2;
      const b = boxOf(round.points);
      texts.add(b, quad(b));
      if (lead) lines.add(boxOf(lead), lead);
      return { id: s.id, layer: s.layer, lines: [{ points: back(round.points), closed: true }, ...(lead ? [{ points: back(lead), closed: false }] : [])], texts: [{ text: s.mark, x: px, y: py, height: size / k, width: wide / k }] };
    };
    return { seat, within: inRect, stray, among, put };
  };
}
