/**
 * 벽마다의 길이와 안벽의 문의 자리를 방 안에 놓는다(81차, 순수 — DOM 없음). 벽면과 문은 roomsides.ts가 찾고, 폭과 깊이는 roomdims.ts가 먼저 놓는다.
 *
 * - 줄은 제 벽면과 나란하고 그 벽면과의 사이에 다른 벽이 없는 데에 놓는다. 마주 보는 벽이 줄에 더 가까우면 그 벽의 것으로 읽히므로 놓지 않는다. 줄의 끝이 다른 벽에 닿지 않으면 벽면의 귀나 문설주에서 보조선을 긋는다
 * - 안벽의 문과 창: 가까운 귀(벽에서 나온 기둥이 먼저면 그 면)에서 문설주까지와 개구부의 폭을 한 줄에 적는다. 벽의 양쪽 방 가운데 문 열림이 없고 자리가 넓은 쪽에 한 번만 적는다
 * - 구간이 글보다 짧으면 줄에서 떼어 위에 적고 구간의 가운데에서 지시선을 긋는다(chains.ts와 같은 꼴). 벽 · 기둥 · 문과 창 · 문 열림 · 방의 글 · 다른 치수의 글과 선을 비킨다.
 *   들어가지 않으면 글을 줄이고(종이에서는 읽을 수 있는 크기까지), 그래도 안 되면 빼고 센다
 * - 일의 양: 줄마다 (글의 크기, 많아야 넷) × (벽에서의 거리 열 가지) × (그 줄이 놓일 띠에 닿는 토막의 수). 방이 커도 띠 밖의 것은 보지 않는다
 */
import { DIM, GAP, TICK } from './chains';
import type { Say } from './footinch';
import type { Lettering, TextLine } from './roomtext';
import type { Hole, Side } from './roomsides';
import { boxOf, readable, Shelf, touching, turned, within, type Box } from './shelf';
import { apart, type Quad } from './walldims';

type P2 = [number, number];
const dot = (a: Readonly<P2>, b: Readonly<P2>): number => a[0] * b[0] + a[1] * b[1];
const cross = (a: Readonly<P2>, b: Readonly<P2>): number => a[0] * b[1] - a[1] * b[0];

/** 줄과 글이 비킬 토막들(x0, y0, x1, y1 차례 — m): 벽면(속이 왼쪽인 차례), 벽과 기둥과 마감, 창과 문과 개구부의 옆선, 문 열림, 되도록 비킬 선들 */
type View = Record<'walls' | 'solid' | 'sills' | 'swings' | 'loose', number[]>;
/** 방 하나의 벽면들과, 상자에 닿는 비킬 것들을 찾는 함수 */
export interface Zone {
  sides: readonly Side[];
  near: (b: Box) => View;
}

/** 줄 하나로 적을 것: 읽는 쪽 u와 그 위쪽 up, u를 따라 놓인 자리들, 벽면의 좌표와 방이 놓인 쪽, 처음 놓아 볼 거리(글자 높이 1에) */
export interface Run {
  zone: Zone;
  u: P2;
  up: P2;
  stops: number[];
  /** 양 끝의 귀가 좁아 1 m 떨어진 데에 벽이 파고든 길이(roomsides.ts lean) */
  lean: [number, number];
  foot: number;
  sense: 1 | -1;
  /** 벽면의 길이인지(아니면 문의 자리) */
  whole: boolean;
  first: number;
  cost: number;
  /** 문의 자리면 그 개구부 */
  hole?: Hole;
}
export interface Laid {
  cost: number;
  lines: [P2, P2][];
  texts: TextLine[];
  /** 선들이 차지하는 상자(m — 놓은 뒤에만) */
  box: Box;
  /** 비킬 것으로 적어 둔 것(놓은 뒤에만) */
  marks: Mark<unknown>[];
}

/** 벽에서 줄까지의 거리들(m, 글자 크기 1에)과 그 끝(m — 작은 축척에서 제 벽을 알아보기 어렵게 멀어지지 않게), 떼어 적은 글의 층의 높이(글자 높이의 비) */
const FAR = [0.3, 0.4, 0.5, 0.6, 0.75, 0.9, 1.1, 1.35, 1.65, 2];
const MOST = 2.5;
const LANE = 1.4;
/** 같은 자리로 보는 차이(m) */
const SAME = 2e-3;
/** 길이를 적는 가장 짧은 벽면(m). 칸막이의 끝이나 얕은 턱처럼 벽의 두께만 한 것은 적지 않는다 */
const LEAST = 0.25;

/** 놓은 글의 네모나 선의 두 끝(m). 걷은 것은 off */
interface Mark<T> {
  at: T;
  off: boolean;
}
/** 이미 놓은 글과 선 */
export class Taken {
  private readonly texts: Shelf<Mark<Quad>>;
  private readonly lines: Shelf<Mark<number[]>>;
  /** size: 나눠 담는 칸의 크기(m) */
  constructor(size?: number) {
    this.texts = new Shelf(size);
    this.lines = new Shelf(size);
  }
  text(at: Quad): Mark<Quad> {
    const m = { at, off: false };
    this.texts.add(boxOf(at.flat()), m);
    return m;
  }
  line(p: Readonly<P2>, q: Readonly<P2>): Mark<number[]> {
    const m = { at: [...p, ...q], off: false };
    this.lines.add(boxOf(m.at), m);
    return m;
  }
  /** 네모 q에 닿는 글이나, test를 지나는 선이 있는지. each가 있으면 닿는 글마다 부른다. b는 q의 상자(이미 셈했으면) */
  said(q: Quad, each?: (t: Quad) => void, b = boxOf(q.flat())): boolean {
    return this.texts.some(b, (t) => !t.off && !apart(q, t.at) && (each ? (each(t.at), false) : true));
  }
  drawn(q: Quad, test: (l: number[]) => boolean, b = boxOf(q.flat())): boolean {
    return this.lines.some(b, (l) => !l.off && test(l.at));
  }
}

/** 선(x0, y0, x1, y1)이 상자에 닿는지: plancut.ts clipSegments와 같은 셈이되 자른 토막을 만들지 않는다(109차) */
export function crossesBox(l: readonly number[], x0: number, y0: number, x1: number, y1: number): boolean {
  const [ax, ay, bx, by] = [l[0]!, l[1]!, l[2]!, l[3]!];
  const [dx, dy] = [bx - ax, by - ay];
  if ((dx === 0 && (ax < x0 || ax > x1)) || (dy === 0 && (ay < y0 || ay > y1))) return false;
  let [t0, t1] = [0, 1];
  if (dx !== 0) (t0 = Math.max(t0, ((dx > 0 ? x0 : x1) - ax) / dx)), (t1 = Math.min(t1, ((dx > 0 ? x1 : x0) - ax) / dx));
  if (dy !== 0) (t0 = Math.max(t0, ((dy > 0 ? y0 : y1) - ay) / dy)), (t1 = Math.min(t1, ((dy > 0 ? y1 : y0) - ay) / dy));
  return t0 <= t1;
}
/** 선(x0, y0, x1, y1)이 네모를 지나는지 */
export const crosses = (l: readonly number[], q: Quad): boolean => ((b) => crossesBox(l, b[0], b[1], b[2], b[3]))(boxOf(q.flat()));

/** 벽면 위의 자리들에서 줄 하나를 */
function runOf(zone: Zone, { n, t, w, lean }: Side, at: readonly number[], first: number, cost?: number): Run {
  const u = readable(t);
  const up: P2 = [0 - u[1], u[0]];
  const point = (s: number): P2 => [t[0] * s + n[0] * w, t[1] * s + n[1] * w];
  return { zone, u, up, stops: at.map((s) => dot(point(s), u)).sort((a, b) => a - b), lean: dot(u, t) > 0 ? lean : [lean[1], lean[0]], foot: dot(point(at[0]!), up), sense: dot(up, n) > 0 ? 1 : -1, whole: cost === undefined, first, cost: cost ?? 0 };
}

/** 벽마다의 길이가 될 줄들(칸막이의 두 면은 어느 쪽에 적어도 된다). said는 폭과 깊이로 이미 적은 것(읽는 쪽과 두 끝) */
export function lengthsOf(zone: Zone, said: readonly { u: P2; a: number; b: number }[]): Run[][] {
  const runs = zone.sides.flatMap((side) => {
    if (side.a === null || side.b === null || side.b - side.a < LEAST) return [];
    // 안벽의 문이 난 벽이면 그 줄을 놓을 자리를 벽 가까이에 남긴다
    return [runOf(zone, side, [side.a, side.b], side.holes.length ? 0.9 : 0.4)];
  });
  // 긴 것부터: 짧은 것이 자리를 막지 않게
  runs.sort((p, q) => q.stops[1]! - q.stops[0]! - p.stops[1]! + p.stops[0]!);
  const same = (r: Run, u: P2, a: number, b: number): boolean => Math.abs(cross(r.u, u)) < 0.0175 && Math.abs(r.stops[0]! - a) <= 0.01 && Math.abs(r.stops[1]! - b) <= 0.01;
  const out: Run[][] = [];
  // 첫 자리가 가까운 것끼리만 견준다
  const by = new Map<number, Run[][]>();
  for (const r of runs) {
    if (said.some((o) => same(r, o.u, o.a, o.b))) continue;
    const key = Math.floor(r.stops[0]! / 0.05);
    const back = [key - 1, key, key + 1].flatMap((k) => by.get(k) ?? []).find(([o]) => o!.sense !== r.sense && Math.abs(o!.foot - r.foot) <= 0.6 && (o!.foot - r.foot) * r.sense < 0 && same(r, o!.u, o!.stops[0]!, o!.stops[1]!));
    if (back) back.push(r);
    else {
      const own = [r];
      out.push(own);
      by.get(key)?.push(own) ?? by.set(key, [own]);
    }
  }
  return out;
}

/** 안벽의 문과 창마다 놓아 볼 줄들(양쪽 방에서, 가까운 귀부터). 귀를 하나도 모르면 빈 것 */
export function holesIn(zones: readonly Zone[]): Run[][] {
  const seen = new Shelf<{ mid: P2; n: P2; runs: Run[] }>();
  const out: Run[][] = [];
  for (const zone of zones)
    for (const side of zone.sides)
      for (const hole of side.holes) {
        const runs = ways(zone, side, hole);
        const { mid } = hole;
        const box: Box = [mid[0] - 0.05, mid[1] - 0.05, mid[0] + 0.05, mid[1] + 0.05];
        let twin: Run[] | undefined;
        seen.some(box, (o) => dot(o.n, side.n) < -0.99 && !!(twin = o.runs));
        if (twin) twin.push(...runs);
        else {
          seen.add([...mid, ...mid], { mid, n: side.n, runs });
          out.push(runs);
        }
      }
  return out;
}
function ways(zone: Zone, side: Side, hole: Hole): Run[] {
  const { s, e, lo, hi } = hole;
  const [left, right] = [lo === null ? Infinity : s - lo, hi === null ? Infinity : hi - e];
  const run = (far: number, corner: number, other: number): Run[] => (far === Infinity ? [] : [{ ...runOf(zone, side, far > SAME ? [corner, s, e] : [s, e], 0.3, 0.03 * far + (far > other + SAME ? 0.6 : 0)), hole }]);
  return [...run(left, lo!, right), ...run(right, hi!, left)];
}

/** 줄들을 놓는다. say는 길이들(m)을 글로 */
export class SideTags {
  constructor(
    private readonly pen: Lettering,
    private readonly say: Say,
    private readonly taken: Taken,
  ) {}
  /** 줄 하나가 놓일 수 있는 띠: 벽면에서 가장 먼 줄과 그 글까지, 옆으로는 떼어 적은 글까지 */
  private strip({ u, up, stops, foot, sense }: Run, words: readonly string[]): Quad {
    const { size } = this.pen;
    const aside = words.reduce((m, w) => Math.max(m, this.pen.wide(w)), 1) * DIM * size + size;
    const [x0, x1, y0, y1] = [stops[0]! - aside, stops[stops.length - 1]! + aside, foot - sense * 0.1, foot + sense * 2 * (MOST + size)];
    return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]): P2 => [u[0] * x! + up[0] * y!, u[1] * x! + up[1] * y!]);
  }
  /** 이 줄들이 놓일 띠에 이미 놓은 것이 닿는지 */
  meets(runs: readonly Run[], { box }: Laid): boolean {
    return runs.some((r) => ((o) => o[0] <= box[2] && o[2] >= box[0] && o[1] <= box[3] && o[3] >= box[1])(boxOf(this.strip(r, []).flat())));
  }
  /** 줄 하나를 고른 것 가운데 가장 나은 데에 놓는다. 자리가 없으면 null */
  put(runs: readonly Run[]): Laid | null {
    const full = DIM * this.pen.size;
    const ready = runs.map((run) => {
      const words = this.say(run.stops.slice(1).map((s, i) => s - run.stops[i]!));
      const near = run.zone.near(boxOf(this.strip(run, words).flat()));
      return { run, words, view: Object.fromEntries(Object.entries(near).map(([k, l]) => [k, turned(l, run.u, run.up)])) as View };
    });
    // 글을 지나지 않는 줄이 먼저고, 그런 자리가 없으면 벽의 길이는 글에서 끊는다(폭과 깊이의 줄과 같다)
    for (const [size, broken] of [1, 0.8, 0.64, 0.512].filter((f) => f >= (this.pen.least ?? 0.5) - 1e-9).flatMap((f) => (runs[0]?.whole ? [false, true] : [false]).map((b) => [f * full, b] as const))) {
      let best: Laid | null = null;
      for (const { run, words, view } of ready)
        for (const far of FAR) {
          const cost = run.cost + Math.abs(far - run.first) * 0.3;
          if ((best && cost >= best.cost) || far * this.pen.size > MOST) continue;
          for (const dir of [1, -1] as const) {
            const laid = this.lay(run, view, words, far * this.pen.size, size, dir, cost, broken);
            if (laid && (!best || laid.cost < best.cost)) best = laid;
          }
        }
      if (!best) continue;
      best.box = boxOf(best.lines.flat(2));
      best.marks = [...best.lines.map((l) => this.taken.line(...l)), ...best.texts.map((t) => this.taken.text(quadOf(t, full / 8)))];
      return best;
    }
    return null;
  }
  /** 놓은 것을 걷거나 되살린다 */
  show({ marks }: Laid, on: boolean): void {
    for (const m of marks) m.off = !on;
  }
  /** 벽에서 far 떨어진 줄. dir은 떼어 적는 글이 나가는 쪽, broken이면 다른 글에서 줄을 끊는다 */
  private lay(run: Run, view: View, words: readonly string[], far: number, size: number, dir: 1 | -1, before: number, broken: boolean): Laid | null {
    const { u, up, stops, foot, sense, lean } = run;
    const { pen, taken } = this;
    const full = DIM * pen.size;
    const [gap, tick] = [GAP * pen.size, TICK * pen.size];
    const [a, b, v] = [stops[0]!, stops[stops.length - 1]!, foot + sense * far];
    const point = (x: number, y: number): P2 => [u[0] * x + up[0] * y, u[1] * x + up[1] * y];
    const quad = ([x0, y0, x1, y1]: Box): Quad => [point(x0, y0), point(x1, y0), point(x1, y1), point(x0, y1)];
    const said = (box: Box): boolean => taken.said(quad(box));
    // 줄과 벽면 사이에 벽이 없고, 줄이 벽과 기둥과 글을 지나지 않는다
    const [low, high] = sense > 0 ? [foot + 0.02, v] : [v, foot - 0.02];
    // 귀가 직각보다 좁으면 줄의 끝이 이웃한 벽에 걸친다: 그 벽의 두께 안에서만
    if (lean.some((l) => l * far > 0.15)) return null;
    const [from, to] = [a + 0.01 + lean[0] * far, b - 0.01 - lean[1] * far];
    if (touching(view.solid, [from, v - 1e-3, to, v + 1e-3], 1) || touching(view.walls, [from, low, to, high], 1)) return null;
    const gaps: [number, number][] = [];
    const band = taken.said(quad([a, v - full * 0.1, b, v + full * 0.1]), broken ? (q) => ((l) => gaps.push([l.reduce((m, x) => Math.min(m, x), Infinity), l.reduce((m, x) => Math.max(m, x), -Infinity)]))(q.map((p) => dot(p, u))) : undefined);
    gaps.sort((x, y) => x[0] - y[0]);
    // 줄의 끝이 가려지거나 반 넘게 끊기면 놓지 않는다
    if (band || gaps.some(([g, h]) => g < a + full / 2 || h > b - full / 2) || gaps.reduce((n, [g, h]) => n + h - g, 0) > (b - a) / 2) return null;
    // 마주 보는 벽이 더 가깝지 않은지
    for (let i = 0; i + 3 < view.walls.length; i += 4) {
      const [x0, y0, x1, y1] = [0, 1, 2, 3].map((k) => view.walls[i + k]!) as Box;
      const d = ((y0 + y1) / 2 - v) * sense;
      if (Math.abs(y1 - y0) < 0.02 * Math.abs(x1 - x0) && (x1 < x0 ? 1 : -1) !== sense && d > 0 && d < far && Math.min(Math.max(x0, x1), b) - Math.max(Math.min(x0, x1), a) > 0.15) return null;
    }
    // 그 벽이 거의 다 문이나 창이어도
    for (let i = 0; i + 3 < view.sills.length; i += 4) {
      const [x0, y0, x1, y1] = [0, 1, 2, 3].map((k) => view.sills[i + k]!) as Box;
      const d = ((y0 + y1) / 2 - v) * sense;
      if (Math.abs(y1 - y0) < 0.02 * Math.abs(x1 - x0) && d > 0 && d < far && Math.min(Math.max(x0, x1), b) - Math.max(Math.min(x0, x1), a) > 0.15) return null;
    }
    // 나란한 다른 치수선에 붙지 않는지
    const strip = quad([a, v - full * 1.2, b, v + full * 1.2]);
    if (taken.drawn(strip, (l) => ((p) => !!within(p, 0, [a + 0.01, v - full * 1.2, b - 0.01, v + full * 1.2]) && Math.abs(p[3]! - p[1]!) < 0.1 * Math.abs(p[2]! - p[0]!))(turned(l, u, up)))) return null;

    let cost = before + 0.2 * Math.min(3, touching(view.swings, [a, v - 1e-3, b, v + 1e-3], 3)) + 0.01 * touching(view.loose, [a, v - 1e-3, b, v + 1e-3], 10);
    const lift = pen.least ? tick * 1.1 : DIM * 0.3 * pen.size;
    const wide = words.map((w) => pen.wide(w) * size);
    const boxes: Box[] = [];
    const at: [number, number][] = [];
    const leads: [P2, P2][] = [];
    /** 글이 놓일 수 있으면 걸치는 것의 수, 없으면 -1 */
    const crowd = (box: Box): number => {
      const down: Box = [box[0], v + 1e-3, box[2], box[3]];
      if (touching(view.solid, down, 1) || touching(view.sills, down, 1) || touching(view.swings, box, 1) || said(box) || boxes.some((o) => o[0] < box[2] && o[2] > box[0] && o[1] < box[3] && o[3] > box[1])) return -1;
      if (taken.drawn(quad(box), (l) => !!within(turned(l, u, up), 0, box))) return -1;
      return touching(view.loose, box, 8);
    };
    const short: number[] = [];
    for (let i = 0; i < words.length; i++) {
      const [p, q] = [stops[i]!, stops[i + 1]!];
      const half = wide[i]! / 2 + size * 0.2;
      const room = (q - p) / 2 - half - size * 0.1;
      if (room < 0) {
        short.push(i);
        continue;
      }
      let best: { s: number; cost: number } | null = null;
      for (let k = 0; k < 9; k++) {
        const s = (p + q) / 2 + (room / 4) * ((k + 1) >> 1) * (k % 2 ? 1 : -1);
        const c = ((k + 1) >> 1) * 0.05;
        if (best && c >= best.cost) break;
        const n = crowd([s - half, v + lift * 0.8, s + half, v + lift + size * 1.15]);
        if (n >= 0 && (!best || c + n * 0.15 < best.cost)) best = { s, cost: c + n * 0.15 };
      }
      if (!best) return null;
      cost += best.cost;
      at[i] = [best.s, v + lift + size / 2];
      boxes.push([best.s - half, v + lift * 0.8, best.s + half, v + lift + size * 1.15]);
    }
    // 짧은 구간의 글은 떼어 위에. 나가는 쪽의 끝에 있는 것이 낮은 층이라 안쪽 것의 지시선이 글을 지나지 않는다
    if ((dir < 0 && !short.length) || (gaps.length && short.length)) return null;
    const order = dir > 0 ? short : [...short].reverse();
    for (const [k, i] of order.entries()) {
      const mid = (stops[i]! + stops[i + 1]!) / 2;
      const rise = v + lift + (order.length - k) * LANE * size;
      const end = mid + dir * (wide[i]! + size * 0.2);
      const box: Box = [Math.min(mid, end), rise - size * 0.15, Math.max(mid, end), rise + size * 1.15];
      const n = crowd(box);
      // 글 밑의 선이 다른 치수선에 포개지면 그 줄의 글로 읽힌다
      if (n < 0 || taken.drawn(quad([box[0], box[1] - size * 0.35, box[2], box[1]]), (l) => !!within(turned(l, u, up), 0, [box[0], box[1] - size * 0.35, box[2], box[1] + size * 0.1]))) return null;
      const lead: Box = [mid, v, mid, rise - size * 0.15];
      if (boxes.some((o) => !!within(lead, 0, o)) || said([mid - 1e-3, v, mid + 1e-3, rise])) return null;
      cost += 0.1 + n * 0.15;
      at[i] = [(mid + end) / 2, rise + size / 2];
      boxes.push(box);
      leads.push([[mid, v], [mid, rise - size * 0.15]], [[mid, rise - size * 0.15], [end, rise - size * 0.15]]);
    }
    const pieces: [number, number][] = [];
    let seen = a;
    for (const [g, h] of [...gaps, [b, b]] as const) {
      if (g > seen) pieces.push([seen, g]);
      seen = Math.max(seen, h);
    }
    const lines: [P2, P2][] = [...pieces.map(([p, q]): [P2, P2] => [point(p, v), point(q, v)]), ...stops.map((s): [P2, P2] => [point(s - tick, v - tick), point(s + tick, v + tick)]), ...leads.map(([p, q]): [P2, P2] => [point(...p), point(...q)])];
    // 보조선: 줄의 끝이 벽면에 닿으면 긋지 않고, 제 글이 있는 데는 띄운다
    for (const s of stops) {
      let start = foot + sense * gap;
      const end = v + sense * gap;
      if ((end - start) * sense <= gap || onWall(view.solid, s, v)) continue;
      const cuts = boxes.filter((o) => o[0] < s && o[2] > s).sort((x, y) => (x[1] - y[1]) * sense);
      for (const o of [...cuts, [0, end, 0, end] as Box]) {
        const [near, past] = sense > 0 ? [o[1], o[3]] : [o[3], o[1]];
        const stop = (near - end) * sense > 0 ? end : near;
        if ((stop - start) * sense > 1e-6) {
          const line: Box = [s - 1e-3, Math.min(start, stop), s + 1e-3, Math.max(start, stop)];
          if (said(line)) return null;
          // 다른 치수선 위에 포개진 보조선은 그 줄의 끝으로 읽힌다
          const near: Box = [s - full * 0.25, line[1], s + full * 0.25, line[3]];
          if (taken.drawn(quad(near), (l) => ((p) => !!within(p, 0, near) && Math.abs(p[2]! - p[0]!) < 0.1 * Math.abs(p[3]! - p[1]!))(turned(l, u, up)))) cost += 0.5;
          lines.push([point(s, start), point(s, stop)]);
        }
        if ((past - start) * sense > 0) start = past;
      }
    }
    const turn = (Math.atan2(u[1], u[0]) * 180) / Math.PI;
    return { cost, box: [0, 0, 0, 0], marks: [], lines, texts: words.map((text, i): TextLine => ((p) => ({ text, x: p[0], y: p[1], height: size, width: wide[i]!, ...(turn ? { turn } : {}) }))(point(...at[i]!))) };
  }
}

/** 자리 (s, v)에 벽이나 기둥의 면이 서 있는지 */
function onWall(solid: readonly number[], s: number, v: number): boolean {
  for (let i = 0; i + 3 < solid.length; i += 4) {
    const [x0, y0, x1, y1] = [0, 1, 2, 3].map((k) => solid[i + k]!) as Box;
    if (y0 > v !== y1 > v && Math.abs(x0 + ((x1 - x0) * (v - y0)) / (y1 - y0) - s) <= SAME) return true;
  }
  return false;
}
/** 글이 차지하는 네모(m). pad는 둘레의 여백 */
export function quadOf(l: TextLine, pad: number): Quad {
  const a = ((l.turn ?? 0) * Math.PI) / 180;
  const [c, s, w, h] = [Math.cos(a), Math.sin(a), l.width / 2 + pad, l.height / 2 + pad];
  return ([[-w, -h], [w, -h], [w, h], [-w, h]] as P2[]).map(([p, r]): P2 => [l.x + p * c - r * s, l.y + p * s + r * c]);
}
