/**
 * 도면의 치수 줄(75차에 walldims.ts · griddraw.ts에서 옮김, 순수 — DOM 없음): 한 줄에 놓인 자리들 사이의 값과 전체를, 겹치지 않게 놓는다. 벽 치수 · 층 높이 · 종이의 격자 치수가 함께 쓴다.
 * 크기는 모두 1:100 종이에 맞춘 m이고, pen.size를 곱해 쓴다(DXF는 1 — 종이에 그릴 때는 고른 축척에서 글자가 종이의 mm로 같게 — sheet.ts)
 */
import type { Say } from './footinch';
import { PLAIN, type Lettering, type TextLine } from './roomtext';

/** 치수(m): 글자 높이(방 글자와 같다), 이름에서 첫 치수선까지·치수선 사이, 이름과 보조선 사이·보조선이 치수선을 넘는 길이, 빗금 반쪽 */
export const DIM = 0.2;
export const ROW = 0.5;
export const GAP = 0.1;
export const TICK = 0.08;
/** 첫 줄이 건물에서 떨어진 거리(m)와 줄의 위로 값을 쌓는 층의 높이(글자 높이의 비), 층의 수가 이보다 많으면 글자를 줄인다 */
export const FIRST = 0.5;
const LANE = 1.4;
const LANES = 3;

type P2 = [number, number];
const dot = (a: Readonly<P2>, b: Readonly<P2>): number => a[0] * b[0] + a[1] * b[1];

/** 오름차순의 자리들을 gap 넘게 벌린다(옮긴 거리의 제곱의 합이 가장 작게) */
export function spread(at: readonly number[], gap: number): number[] {
  const runs: { sum: number; n: number }[] = [];
  at.forEach((y, i) => {
    let run = { sum: y - i * gap, n: 1 };
    while (runs.length && runs[runs.length - 1]!.sum / runs[runs.length - 1]!.n > run.sum / run.n) {
      const last = runs.pop()!;
      run = { sum: last.sum + run.sum, n: last.n + run.n };
    }
    runs.push(run);
  });
  return runs.flatMap(({ sum, n }) => Array.from({ length: n }, () => sum / n)).map((v, i) => (Math.abs(v + i * gap - at[i]!) < 1e-9 ? at[i]! : v + i * gap));
}

/** 방향 dir을 따르는 축들을 가로지르는 단위 벡터: 치수를 읽는 쪽(-90°보다 크고 90° 이하) */
export function acrossOf([x, y]: P2): P2 {
  return y > 1e-12 || (y > -1e-12 && x < 0) ? [y, 0 - x] : [0 - y, x];
}

/** 치수 줄의 방향: n은 벽이 향하는 쪽, u는 줄을 읽는 쪽 */
export interface View {
  n: P2;
  u: P2;
}

/** 줄 하나의 값들: 가운데 자리, 글, 놓는 층(0 = 줄 바로 위)과 지시선에서 글이 놓이는 쪽 */
interface Label {
  text: string;
  mid: number;
  width: number;
  lane: number;
  side: -1 | 0 | 1;
}

/** 값들을 겹치지 않게 놓는다(walldims.ts 맨 위 주석). size는 글자 높이(m). 종이에서는 읽을 수 있는 크기(pen.least)까지만 줄이고 층을 더 쌓는다 */
export function labelsOf(spans: readonly { a: number; b: number; text: string }[], pen: Lettering = PLAIN): { size: number; lanes: number; labels: Label[] } {
  const full = DIM * pen.size;
  for (let size = full; ; size *= 0.8) {
    const labels = spans.map(({ a, b, text }): Label => ({ text, mid: (a + b) / 2, width: pen.wide(text) * size, lane: 0, side: 0 }));
    const short = labels.filter((l, i) => l.width * 1.08 > spans[i]!.b - spans[i]!.a);
    // 떼어 적을 값들의 무리: 왼쪽 반은 지시선 왼쪽으로, 오른쪽 반은 오른쪽으로. 두 무리의 글이 부딪치면 한 무리로 합친다
    const groups: Label[][] = [];
    const half = (g: readonly Label[]): number => g.length >> 1;
    const right = (g: readonly Label[]): number => g.slice(half(g)).reduce((m, l) => Math.max(m, l.mid + l.width), -Infinity);
    const left = (g: readonly Label[]): number => g.slice(0, half(g)).reduce((m, l) => Math.min(m, l.mid - l.width), g[0]!.mid);
    for (const l of short) {
      let g = [l];
      while (groups.length && right(groups[groups.length - 1]!) + size > left(g)) g = [...groups.pop()!, ...g];
      groups.push(g);
    }
    // 바깥 것이 낮은 층에: 안쪽 것의 지시선이 바깥 것의 글을 지나지 않는다
    for (const g of groups) g.forEach((l, i) => Object.assign(l, i < half(g) ? { side: -1, lane: i + 1 } : { side: 1, lane: g.length - i }));
    const lanes = labels.reduce((m, l) => Math.max(m, l.lane), 0);
    if (lanes <= LANES || (pen.least ? size * 0.8 < full * pen.least - 1e-9 : size < full * 0.3)) return { size, lanes, labels };
  }
}

/** 줄 위의 자리 하나: 줄을 읽는 쪽의 좌표 t와, 보조선이 시작하는 깊이 w(m) */
export interface Mark {
  t: number;
  w: number;
}

/** 한쪽에 놓는 치수 줄들. foot · depth는 줄들이 차지하는 깊이(건물의 바깥 면에서), lo · hi는 줄 밖까지 나간 값의 끝 */
export interface Chains {
  lo: number;
  hi: number;
  foot: number;
  depth: number;
  /** base는 건물의 바깥 면. shy면 보조선을 줄 가까이에서만 긋는다(격자의 이름과 치수를 비켜 밀린 줄). 선과 글은 m로 넘긴다 */
  draw(base: number, shy: boolean, line: (...p: P2[]) => void, text: (l: TextLine) => void): void;
}

/**
 * 줄들이 위쪽에 파선으로 그린 지붕과 보(plan.overhead — 처마)에 걸치면 그 바깥으로 옮긴 base(89차): 처마에서 첫 줄까지가 벽에서 첫 줄까지와 같다. 걸치지 않으면 그대로다.
 * eaves는 그 토막들(m). 줄의 폭(lo ~ hi)에 든 데만 본다. 줄과 처마의 사이는 GAP까지이고 foot은 늘 그보다 크므로, 옮길 때마다 밖으로 나가 토막의 수 안에서 그친다
 */
export function pastEaves({ n, u }: View, { lo, hi, foot, depth }: Pick<Chains, 'lo' | 'hi' | 'foot' | 'depth'>, base: number, eaves: readonly (readonly [P2, P2])[], size = 1): number {
  const [gap, tick] = [GAP * size, TICK * size];
  /** 토막마다 줄의 폭에 든 데의 깊이 */
  const deep = eaves.flatMap(([p, q]): P2[] => {
    const [a, b, v, w] = [dot(p, u), dot(q, u), dot(p, n), dot(q, n)];
    const [from, to] = [lo - tick - gap, hi + tick + gap];
    if (Math.max(a, b) <= from || Math.min(a, b) >= to) return [];
    const at = (t: number): number => (a === b ? NaN : v + ((w - v) * (Math.max(Math.min(a, b), Math.min(Math.max(a, b), t)) - a)) / (b - a));
    return [a === b ? [Math.min(v, w), Math.max(v, w)] : ([at(from), at(to)].sort((x, y) => x - y) as P2)];
  });
  for (;;) {
    const past = deep.reduce((m, [near, far]) => (far > base + foot - gap && near < base + depth + gap ? Math.max(m, far) : m), base);
    if (past === base) return base;
    base = past;
  }
}

/** 이웃한 자리 사이의 줄과, 자리가 셋 이상이면 첫 자리에서 끝 자리까지의 줄(맨 위 주석). say는 한 줄의 값들(m)과 그 전체를 글로(footinch.ts). 단면의 층 사이 치수도 이것이다(levelmarks.ts) */
export function chainsOf({ n, u }: View, marks: readonly Mark[], say: Say, pen: Lettering = PLAIN): Chains {
  const [dim, step, gap, tick, near] = [DIM, ROW, GAP, TICK, FIRST].map((v) => v * pen.size) as [number, number, number, number, number];
  // 줄에서 글까지. 종이에서는 빗금의 위 끝보다 높이 — 좁은 칸의 글에 빗금이 걸치지 않게
  const lift = pen.least ? tick * 1.1 : dim * 0.3;
  const [from, to] = [marks[0]!.t, marks[marks.length - 1]!.t];
  const said = say(marks.slice(1).map((m, i) => m.t - marks[i]!.t), to - from);
  const rows = [marks, ...(marks.length > 2 ? [[marks[0]!, marks[marks.length - 1]!]] : [])].map((row, i) => {
    const texts = i ? said.slice(-1) : said;
    return { row, ...labelsOf(row.slice(1).map((m, i) => ({ a: row[i]!.t, b: m.t, text: texts[i]! })), pen) };
  });
  const up: P2 = [0 - u[1], u[0]];
  const sense = dot(up, n) > 0 ? 1 : -1;
  // 줄마다 위(글이 놓이는 쪽)로 쓰는 높이
  const tall = rows.map((r) => lift + r.size * (1 + LANE * r.lanes));
  const seat: number[] = [];
  rows.forEach((_, i) => seat.push(i ? seat[i - 1]! + Math.max(step, (sense > 0 ? tall[i - 1]! : tall[i]!) + gap) : sense > 0 ? near : Math.max(near, tall[0]! + 2 * gap)));
  const depth = seat[seat.length - 1]! + (sense > 0 ? tall[tall.length - 1]! : 0) + gap;
  const point = (t: number, w: number): P2 => [u[0] * t + n[0] * w, u[1] * t + n[1] * w];
  /**
   * 떼어 적은 값들이 시작하는 자리: 구간의 가운데. 안쪽 줄의 끝에서는 바깥 줄까지 가는 보조선이 글을 지나지 않게 그 너머에서 시작한다.
   * 비스듬해진 지시선이 다른 글을 지나지 않게, 끝까지의 구간이 모두 떼어 적은 것일 때만 함께 옮긴다
   */
  const starts = rows.map(({ labels }, i): number[] => {
    const at = labels.map((l) => l.mid);
    for (const side of [-1, 1] as const) {
      const [end, list] = side < 0 ? [from, labels.map((_, j) => j)] : [to, labels.map((_, j) => labels.length - 1 - j)];
      let count = 0;
      while (count < list.length && labels[list[count]!]!.side === side) count++;
      const over = (l: Label): boolean => (l.mid + side * 1.2 * l.width - end) * side > 0;
      const last = list.slice(0, count).reduce((m, j, n) => (over(labels[j]!) ? n : m), -1);
      if (i + 1 < rows.length) for (const j of list.slice(0, last + 1)) at[j] = end;
    }
    return at;
  });
  // 줄의 끝에서 떼어 적은 값은 줄 밖까지 나간다
  const [lo, hi] = rows.flatMap((r, i) => r.labels.map((l, j) => ({ ...l, at: starts[i]![j]! }))).reduce(([a, b], l) => [Math.min(a, l.at - (l.side < 0 ? 1.2 * l.width : 0)), Math.max(b, l.at + (l.side > 0 ? 1.2 * l.width : 0))], [from, to] as [number, number]);
  const foot = seat[0]! - (sense < 0 ? tall[0]! : 0) - tick;
  return {
    lo,
    hi,
    foot,
    depth,
    draw(base, shy, line, text) {
      // 아래쪽 · 오른쪽의 줄은 값이 건물 쪽에 있다: 떼어 적은 값이 있으면 보조선이 글을 지나지 않게 그 사이를 띄운다(73차)
      const broken = sense < 0 && rows[0]!.lanes > 0;
      for (const m of marks) {
        const [start, end] = [shy ? base + foot : m.w + gap, base + seat[rows.length > 1 && (m === marks[0] || m === marks[marks.length - 1]) ? 1 : 0]! + gap];
        if (broken && base + foot - start >= gap) line(point(m.t, start), point(m.t, base + foot));
        line(point(m.t, broken ? base + seat[0]! - dim * 0.2 : start), point(m.t, end));
      }
      const turn = (Math.atan2(u[1], u[0]) * 180) / Math.PI;
      rows.forEach(({ row, size, labels }, i) => {
        const w = base + seat[i]!;
        line(point(from, w), point(to, w));
        for (const m of row) line(point(m.t - tick, w - sense * tick), point(m.t + tick, w + sense * tick));
        labels.forEach((l, j) => {
          const rise = lift + l.lane * LANE * size;
          const head = starts[i]![j]!;
          const at = head + (l.side * (l.width + size * 0.2)) / 2;
          if (l.side) line(point(l.mid, w), point(head, w + sense * (rise - size * 0.15)), point(head + l.side * (l.width + size * 0.2), w + sense * (rise - size * 0.15)));
          const [x, y] = point(at, w + sense * (rise + size / 2));
          text({ text: l.text, x, y, height: size, width: l.width, ...(turn ? { turn } : {}) });
        });
      });
    },
  };
}
