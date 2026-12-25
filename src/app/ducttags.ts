/**
 * 천장의 곧은 덕트와 관에 크기와 높이를 적는다(79차, 순수 — DOM 없음). 앱은 「덕트·배관 크기와 높이 넣기」를 켰을 때만 부른다(dxf.ts). 재고 잇는 것은 ductgauge.ts.
 *
 * - 글: `400×250 +2800` · `Ø100 +2650`. 네모는 폭×높이, 둥근 것은 지름, 뒤의 것은 이 층의 바닥(파일에 적힌 층 높이)에서 밑면까지다. 기울어진 것은 글을 읽는 차례로 두 끝의 밑면이다: `Ø100 +2850 → +2790`.
 *   결정(2026-12-25): 두 끝의 차이가 1 mm보다 작으면 낮은 쪽 하나만 적는다. 무엇을 잰 값인지와 바닥의 높이는 도면 아래에 한 번 적는다(tagNote)
 * - 이어진 것에는 한 번만 적는다. 글은 덕트 안에 들어가면 안에, 아니면 곁에, 곁에도 자리가 없으면 떨어진 데에 놓고 지시선으로 잇는다
 * - 다른 덕트의 크기로 읽히지 않게: 안이나 곁의 글은 다른 설비와 겹치지 않고, 곁의 글은 제 옆선과의 사이나 그 너머에 바로 다른 설비가 있으면 놓지 않는다(나란한 관들의 사이). 그때는 지시선이 제 옆선에 닿는다
 * - 방의 글 · 격자 · 치수의 글과 선, 자른 벽과 기둥에 겹치지 않고, 지시선끼리는 엇갈리지 않는다. 문 열림과 가구와 격자의 선은 되도록 비킨다. 자리가 없으면 글을 줄이고(종이에서는 읽을 수 있는 크기까지), 그래도 안 되면 빼고 센다
 * - 일의 양: 이어진 것마다 (글의 크기, 많아야 넷) × (자리, 많아야 250) × (그 둘레의 선과 글의 수)
 */
import type { ExpressId } from '../contracts';
import { inLoop } from './beyond';
import { DIM, GAP, TICK } from './chains';
import { gauge, hullOf, soup, type Straight } from './ductgauge';
import { sayAt, sayer } from './footinch';
import type { CutElement, CutOptions, Paced, PlanCut, PlanLine } from './plancut';
import { readable, within } from './roomdims';
import type { Lettering, TextLine } from './roomtext';
import { uiText } from './screen';
import { apart, type Quad } from './walldims';

/** 크기를 적은 곳, 재지 못한 덕트와 관과 이음쇠, 글이 들어갈 자리가 없던 곳의 수 */
export interface TagCounts {
  said: number;
  odd: number;
  tight: number;
}
type Tags = NonNullable<PlanCut['tags']>;
type P2 = [number, number];
type Box = [number, number, number, number];
const dot = (a: Readonly<P2>, b: Readonly<P2>): number => a[0] * b[0] + a[1] * b[1];

/** 두 끝의 밑면을 다르다고 보는 차이(m) */
const LEVEL = 1e-3;
/** 제 옆선인지 다른 설비의 것인지 가를 수 있는 거리(m) */
const TIP = 0.02;

/** 상자마다 2 m 칸에 나눠 담아, 상자에 닿는 것만 본다 */
export class Shelf<T> {
  private readonly bins = new Map<number, number[]>();
  private readonly items: { box: Box; v: T }[] = [];
  /** visit가 참을 돌려주면 그친다 */
  private each([x0, y0, x1, y1]: Box, visit: (key: number) => boolean | void): boolean {
    for (let x = Math.floor(x0 / 2); x <= Math.floor(x1 / 2); x++) for (let y = Math.floor(y0 / 2); y <= Math.floor(y1 / 2); y++) if (visit((x + 2 ** 24) * 2 ** 26 + y + 2 ** 24)) return true;
    return false;
  }
  add(box: Box, v: T): void {
    const n = this.items.push({ box, v }) - 1;
    this.each(box, (key) => void (this.bins.get(key)?.push(n) ?? this.bins.set(key, [n])));
  }
  /** 상자에 닿는 것 가운데 test를 지나는 것이 있는지 */
  some(b: Box, test: (v: T) => boolean): boolean {
    return this.each(b, (key) => this.bins.get(key)?.some((n) => {
      const { box: o, v } = this.items[n]!;
      return o[0] <= b[2] && o[2] >= b[0] && o[1] <= b[3] && o[3] >= b[1] && test(v);
    }));
  }
  /** 상자에 닿는 것 가운데 test를 지나는 것의 수 */
  count(b: Box, test: (v: T) => boolean): number {
    const seen = new Set<T>();
    this.some(b, (v) => (test(v) && seen.add(v), false));
    return seen.size;
  }
}
export const boxOf = (p: readonly number[]): Box => p.reduce<Box>((b, v, i) => ((b[i % 2] = Math.min(b[i % 2]!, v)), (b[2 + (i % 2)] = Math.max(b[2 + (i % 2)]!, v)), b), [Infinity, Infinity, -Infinity, -Infinity]);

/** 두 토막이 만나는지 */
export function meets([ax, ay, bx, by]: Box, [cx, cy, dx, dy]: Box): boolean {
  const side = (px: number, py: number, qx: number, qy: number, x: number, y: number): number => (qx - px) * (y - py) - (qy - py) * (x - px);
  return side(ax, ay, bx, by, cx, cy) * side(ax, ay, bx, by, dx, dy) < 0 && side(cx, cy, dx, dy, ax, ay) * side(cx, cy, dx, dy, bx, by) < 0;
}

/** 이어진 것 하나를 읽는 쪽 u와 그 위쪽 up, 그 좌표에서의 가운데와 반 길이 · 반 폭, 적을 글 */
interface Way {
  run: Straight;
  u: P2;
  up: P2;
  s: number;
  v: number;
  half: number;
  side: number;
  text: string;
}
/** 놓은 글: 가운데와 높이, 지시선(u, up 좌표) */
interface Seat {
  s: number;
  v: number;
  size: number;
  leader?: P2[];
}

/** 이 층의 바닥(장면 좌표)과, 길이와 높이를 글로 바꾸는 함수 */
function wordsOf(cut: CutOptions, floor: number, digits: number, reach: number): { size: (m: number) => string; rise: (m: number) => string; at: string } {
  const k = cut.toMetre > 0 && Number.isFinite(cut.toMetre) ? cut.toMetre : 1;
  const blur = reach * 2 ** -21;
  const dec = Math.max(0, digits - (blur > 1e-4 ? 2 : 1));
  const say = sayer(k, dec, blur);
  return { size: (m) => say([m / k])[0]!, rise: (m) => sayAt((m - floor) / k, k, dec, true), at: sayAt((floor + (cut.shift[2] ?? 0)) / k, k, dec, true) };
}

/**
 * 천장의 설비 요소들(services — 도면을 돌렸으면 틀로 옮긴 것)을 한 번 재고, 글자의 크기와 이미 놓은 글을 받아 크기와 높이를 놓는 함수를 돌려준다. near는 끝을 맞댄 것을 찾을 때만 보는 것(숨긴 이음쇠),
 * floor는 이 층의 바닥(장면 z), digits는 도면 좌표의 소수 자리
 */
export function* ductTags(services: readonly CutElement[], near: readonly CutElement[], plan: PlanCut, cut: CutOptions, floor: number, digits: number): Paced<(pen: Lettering, laid: Pick<PlanCut, 'rooms' | 'grids' | 'dims' | 'inner'>) => Paced<{ tags: Tags; note: readonly string[]; counts: TagCounts }>> {
  const k = cut.toMetre > 0 && Number.isFinite(cut.toMetre) ? cut.toMetre : 1;
  const [su, sv] = [cut.shift[0] ?? 0, cut.shift[1] ?? 0];
  const metre = (p: readonly number[]): number[] => p.map((v, i) => v * k - (i % 2 ? sv : su));
  const shown = new Set((plan.ceiling ?? []).map((e) => e.id));
  const sliced = new Set(plan.elements.map((e) => e.id));
  /** 천장에 그린 것인지: 잘린 단면선으로만 보이는 것(곧게 선 입상관, 절단 높이에 걸친 관)은 적지도 세지도 않는다 */
  const hangs = (id: ExpressId): boolean => shown.has(id) || !sliced.has(id);
  const { runs: all, mute } = yield* gauge(services, near);
  const runs = all.filter((r) => [...r.ids].some(hangs));
  const words = wordsOf(cut, floor, digits, runs.reduce((m, r) => r.ends.reduce((n, p) => Math.max(n, Math.abs(p[0]), Math.abs(p[1])), m), 0));
  let tilted = false;
  const ways = runs.map((run): Way => {
    const [p, q] = run.ends;
    const long = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const u = readable([(q[0] - p[0]) / long, (q[1] - p[1]) / long]);
    const up: P2 = [0 - u[1], u[0]];
    const [a, b] = [p, q].map((e) => dot([e[0], e[1]], u)) as [number, number];
    const [left, right] = a < b ? run.low : [run.low[1], run.low[0]];
    const flat = Math.abs(left - right) <= LEVEL;
    tilted ||= !flat;
    const size = run.round ? `Ø${words.size(run.w)}` : `${words.size(run.w)}×${words.size(run.h)}`;
    return { run, u, up, s: (a + b) / 2, v: dot([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], up), half: long / 2, side: run.w / 2, text: `${size} ${flat ? words.rise(Math.min(left, right)) : `${words.rise(left)} → ${words.rise(right)}`}` };
  });
  const point = ({ u, up }: Way, x: number, y: number): P2 => [u[0] * x + up[0] * y, u[1] * x + up[1] * y];
  const quadOf = (w: Way, [a, b, c, d]: Box): Quad => [point(w, a, b), point(w, c, b), point(w, c, d), point(w, a, d)];

  // 비킬 것들: 자른 것의 선과 그 속, 다른 이어진 것의 자리, 그 밖의 설비의 선, 되도록 비킬 선
  type Line = [number, number, number, number];
  const [hard, loose, soft, seams] = [new Shelf<Line>(), new Shelf<{ l: Line; id: ExpressId }>(), new Shelf<Line>(), new Shelf<Line>()];
  const each = ({ points, closed }: PlanLine, put: (l: Line) => void): void => {
    const p = metre(points);
    for (let i = 0; i + 3 < p.length; i += 2) put([p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!]);
    if (closed) put([p[p.length - 2]!, p[p.length - 1]!, p[0]!, p[1]!]);
  };
  const lay = (shelf: Shelf<Line>, lines: readonly PlanLine[]): void => lines.forEach((l) => each(l, (s) => shelf.add(boxOf(s), s)));
  yield;
  for (const e of plan.elements) lay(hard, e.lines);
  const held = new Shelf<readonly (readonly number[])[]>();
  for (const e of plan.fills ?? []) for (const r of e.regions) ((m) => held.add(boxOf(m[0]!), m))(r.map(metre));
  yield;
  const known = new Set(runs.flatMap((r) => [...r.ids]));
  for (const e of plan.ceiling ?? []) if (known.has(e.id)) lay(seams, e.lines);
  else for (const l of [...e.lines, ...e.under]) each(l, (s) => loose.add(boxOf(s), { l: s, id: e.id }));
  // 재지 못한 것의 속(위에서 본 볼록한 둘레)에 놓인 글이나 지시선의 끝은 그것의 크기로 읽힌다
  const vague = new Shelf<readonly (readonly number[])[]>();
  for (const e of services) {
    if (known.has(e.id)) continue;
    yield;
    const { P } = soup(e);
    const m = [hullOf(Array.from({ length: P.length / 3 }, (_, i): P2 => [P[i * 3]!, P[i * 3 + 1]!]), LEVEL).flat()];
    for (const shelf of [held, vague]) shelf.add(boxOf(m[0]!), m);
  }
  const others = new Shelf<{ q: Quad; w: Way }>();
  for (const w of ways) ((q) => others.add(boxOf(q.flat()), { q, w }))(quadOf(w, [w.s - w.half, w.v - w.side, w.s + w.half, w.v + w.side]));
  for (const list of [plan.beyond, plan.overhead, plan.climbs]) {
    yield;
    for (const e of list ?? []) lay(soft, e.lines);
  }
  for (const { leaves, marks } of plan.swings ?? []) {
    lay(soft, (marks ?? []).flat());
    for (const { hinge, tip, radius, from, to } of leaves) {
      const sweep = (((to - from + 360) % 360) * Math.PI) / 180;
      lay(soft, [{ points: [...hinge, ...tip], closed: false }, { points: Array.from({ length: 9 }, (_, i) => (from * Math.PI) / 180 + (sweep * i) / 8).flatMap((a) => [hinge[0] + radius * Math.cos(a), hinge[1] + radius * Math.sin(a)]), closed: false }]);
    }
  }
  const odd = mute.filter(hangs).length;
  const note = !ways.length ? [] : [uiText('Ø · 폭×높이: 형상의 바깥을 잰 값'), uiText(`+ : 이 층의 바닥(${words.at})에서 밑면까지`), ...(tilted ? [uiText('→ : 기울어진 것의 두 끝')] : [])];

  return function* (pen, { rooms, grids, dims, inner }) {
    const full = DIM * pen.size;
    const texts = new Shelf<Quad>();
    const lines = new Shelf<Line>();
    for (const l of [...(rooms ?? []).flatMap((r) => r.lines), ...(grids ?? []).flatMap((g) => [...g.tags, ...(g.dims?.texts ?? [])]), ...(dims?.texts ?? []), ...(inner?.texts ?? [])]) {
      const a = ((l.turn ?? 0) * Math.PI) / 180;
      const [c, s, w, h] = [Math.cos(a), Math.sin(a), (l.width * k) / 2 + full / 8, (l.height * k) / 2 + full / 8];
      const [x, y] = metre([l.x, l.y]) as P2;
      const q = [[-w, -h], [w, -h], [w, h], [-w, h]].map(([p, r]): P2 => [x + p! * c - r! * s, y + p! * s + r! * c]);
      texts.add(boxOf(q.flat()), q);
    }
    for (const list of [...(grids ?? []).flatMap((g) => [g.leads, g.dims?.lines]), dims?.lines, inner?.lines]) lay(lines, list ?? []);
    const axes = new Shelf<Line>();
    for (const g of grids ?? []) lay(axes, g.lines);

    const crosses = (w: Way, [x0, y0, x1, y1]: Line, box: Box): boolean => !!within([dot([x0, y0], w.u), dot([x0, y0], w.up), dot([x1, y1], w.u), dot([x1, y1], w.up)], 0, box);
    /** 상자가 재지 못한 설비의 선에 걸치는지. 그런 것에는 제 글이 없어, 옆선이 겹치거나 가까우면 이 글이 그것의 크기로 읽힌다 */
    const mixes = (w: Way, box: Box): boolean => loose.some(boxOf(quadOf(w, box).flat()), ({ l, id }) => !w.run.ids.has(id) && crosses(w, l, box));
    /** 상자가 다른 설비에 걸치는지 */
    const met = (w: Way, box: Box): boolean => {
      const q = quadOf(w, box);
      return others.some(boxOf(q.flat()), (o) => o.w !== w && !apart(o.q, q)) || mixes(w, box);
    };
    const inside = (shelf: typeof held, p: P2): boolean => shelf.some([...p, ...p], (r) => r.reduce((on, loop) => on !== inLoop(loop, ...p), false));
    /** 글을 놓을 수 없으면 null, 있으면 걸치는 것이 적을수록 작은 값 */
    const cost = (w: Way, box: Box): number | null => {
      const q = quadOf(w, box);
      const b = boxOf(q.flat());
      const mid = point(w, (box[0] + box[2]) / 2, (box[1] + box[3]) / 2);
      if (met(w, box) || texts.some(b, (t) => !apart(t, q)) || [hard, lines].some((s) => s.some(b, (l) => crosses(w, l, box)))) return null;
      if (inside(held, mid)) return null;
      // 제 토막들의 이음매는 조금만 비킨다: 짧은 토막이 이어진 넓은 덕트에서도 글이 안에 놓이게
      return ([[soft, 0.15], [axes, 0.15], [seams, 0.01]] as const).reduce((n, [s, each]) => n + s.count(b, (l) => crosses(w, l, box)) * each, 0);
    };
    const seat = (w: Way): Seat | null => {
      for (let size = full; size >= full * (pen.least ?? 0.5) - 1e-9; size *= 0.8) {
        const [wide, pad] = [(pen.wide(w.text) * size) / 2, size * 0.15];
        let best: (Seat & { cost: number }) | null = null;
        const box = (s: number, v: number): Box => [s - wide - pad, v - size / 2 - pad, s + wide + pad, v + size / 2 + pad];
        // 안과 곁: 가운데에서 좌우로 번갈아. 글이 제 길이를 벗어나지 않게
        const room = w.half - wide;
        const steps = room >= 0 ? Math.min(12, Math.ceil(room / wide)) : -1;
        for (const [v, more] of [...(w.side >= size / 2 + pad ? [[0, 0]] : []), [w.side + 2 * pad + size / 2, 0.1], [-w.side - 2 * pad - size / 2, 0.15]] as [number, number][]) {
          for (let i = 0; i <= 2 * steps; i++) {
            const step = (i + 1) >> 1;
            if (best && step * 0.02 + more >= best.cost) break;
            const s = w.s + (steps ? (room / steps) * step * (i % 2 ? 1 : -1) : 0);
            const b = box(s, w.v + v);
            const c = cost(w, b);
            if (c === null || (best && c + step * 0.02 + more >= best.cost)) continue;
            // 곁의 글과 제 옆선의 사이나 글 너머에 바로 다른 설비가 있으면 어느 것의 글인지 알 수 없다
            if (v && met(w, v > 0 ? [b[0], w.v + w.side + 2 * LEVEL, b[2], b[3] + size * 0.7] : [b[0], b[1] - size * 0.7, b[2], w.v - w.side - 2 * LEVEL])) continue;
            if (v && mixes(w, v > 0 ? [b[0], w.v + w.side - TIP, b[2], w.v + w.side + TIP] : [b[0], w.v - w.side - TIP, b[2], w.v - w.side + TIP])) continue;
            best = { s, v: w.v + v, size, cost: c + step * 0.02 + more };
          }
        }
        if (best) return best;
        // 떨어진 데: 지시선은 제 옆선에서 비스듬히 나가 글의 밑줄로 이어진다
        for (const far of [0.4, 0.7, 1.1, 1.6, 2.2, 3].map((v) => v * pen.size)) {
          for (const to of [1, -1])
            for (const at of [0, 0.25, -0.25, 0.5, -0.5, 0.75, -0.75].map((f) => f * w.half))
              for (const way of [1, -1]) {
                const base = w.v + to * (w.side + far);
                if (to < 0 && far < size * 1.6) continue;
                const [tip, head] = [[w.s + at, w.v + to * w.side] as P2, w.s + at + way * far * 0.5];
                const [s, v] = [head + way * wide, base + size * 0.3 + size / 2];
                const c = cost(w, [s - wide - pad, base - pad / 2, s + wide + pad, v + size / 2 + pad]);
                if (c === null) continue;
                const [p, q] = [point(w, ...tip), point(w, head, base)];
                if (texts.some(boxOf([...p, ...q]), (t) => !apart(t, [p, q, q, p]))) continue;
                if ([[p, q], [q, point(w, head + way * 2 * wide, base)]].some(([a, b]) => ((l: Box) => lines.some(boxOf(l), (o) => meets(l, o)))([...a!, ...b!] as Box))) continue;
                // 지시선의 끝이 재지 못한 설비의 옆선이나 속이면 놓지 않는다. 제 글이 있는 설비와 겹친 것(위아래로 놓인 두 관)은 되도록만 비킨다
                const end: Box = [tip[0] - TIP, tip[1] - TIP, tip[0] + TIP, tip[1] + TIP];
                if (mixes(w, end) || inside(vague, p)) continue;
                const all = c + Math.abs(at / w.half) * 0.05 + (to < 0 ? 0.05 : 0) + (met(w, end) ? 0.5 : 0);
                if (!best || all < best.cost) best = { s, v, size, leader: [tip, [head, base], [head + way * 2 * wide, base]], cost: all };
              }
          if (best) return best;
        }
      }
      return null;
    };

    const tags: Tags = [];
    let tight = 0;
    for (const w of ways) {
      yield;
      const got = seat(w);
      if (!got) {
        tight++;
        continue;
      }
      const { s, v, size, leader } = got;
      const [x, y] = point(w, s, v);
      const turn = (Math.atan2(w.u[1], w.u[0]) * 180) / Math.PI;
      const out = (l: readonly P2[]): PlanLine => ({ points: l.flatMap((p) => ((q) => [(q[0] + su) / k, (q[1] + sv) / k])(point(w, ...p))), closed: false });
      const width = pen.wide(w.text) * size;
      tags.push({
        id: w.run.id,
        layer: w.run.layer,
        // 지시선의 끝에는 짧은 빗금
        lines: leader ? [out(leader), ((t) => out([[leader[0]![0] - t, leader[0]![1] - t], [leader[0]![0] + t, leader[0]![1] + t]]))(Math.min(TICK * pen.size, Math.max(TIP, w.side)) / 2)] : [],
        texts: [{ text: w.text, x: (x + su) / k, y: (y + sv) / k, height: size / k, width: width / k, ...(turn ? { turn } : {}) }],
      });
      const q = quadOf(w, [s - width / 2 - full / 8, v - size / 2 - full / 8, s + width / 2 + full / 8, v + size / 2 + full / 8]);
      texts.add(boxOf(q.flat()), q);
      if (leader) for (const [a, b] of [[0, 1], [1, 2]] as const) ((l: Line) => lines.add(boxOf(l), l))([...point(w, ...leader[a]!), ...point(w, ...leader[b]!)]);
    }
    return { tags, note: tags.length ? note : [], counts: { said: tags.length, odd, tight } };
  };
}

/** 무엇을 잰 값인지를 도면의 왼쪽 아래(범위의 밖)에 한 번 적는다. 도면보다 넓으면 줄인다. id는 도면층을 정할 요소(글을 적은 것 하나 — 그 파일의 도면층을 끄면 함께 꺼진다) */
export function tagNote(id: ExpressId, note: readonly string[], [x0, y0, x1]: readonly number[], pen: Lettering, toMetre: number): Tags[number] {
  const k = toMetre > 0 && Number.isFinite(toMetre) ? toMetre : 1;
  const full = (DIM * pen.size) / k;
  const most = note.reduce((m, t) => Math.max(m, pen.wide(t)), 0);
  const size = Math.max(full * (pen.least ?? 0.5), Math.min(full, (x1! - x0!) / most));
  return {
    id,
    layer: 'IfcDistributionElement',
    lines: [],
    texts: note.map((text, i): TextLine => {
      const width = pen.wide(text) * size;
      return { text, x: x0! + width / 2, y: y0! - (3 * GAP * pen.size) / k - size * (0.5 + 1.6 * i), height: size, width, left: true };
    }),
  };
}
