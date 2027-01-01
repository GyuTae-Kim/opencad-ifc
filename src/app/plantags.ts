/**
 * 표에 넣는 층 평면(배수 평면 120차 · 비워 둘 자리 121차)에서 번호와 짧은 글을 빈 자리에 놓는 것(121차에 drainsheet.ts에서 옮김, 순수 — DOM 없음), 그림 칸을 넘는 벽을 자르는 것
 */
import type { PlanCut, PlanLine } from './plancut';
import type { Lettering } from './roomtext';
import { type Box, Shelf } from './shelf';

type Sign = NonNullable<PlanCut['signs']>[number];
type P2 = readonly [number, number];

/** 그림 칸을 넘는 고리는 칸에서 자른다. dx와 dy는 옮길 만큼 */
export const clipped = (p: readonly number[], dx: number, dy: number, [x0, y0, x1, y1]: Box): PlanLine[] =>
  p.flatMap((_, i): PlanLine[] => {
    if (i % 2) return [];
    const j = (i + 2) % p.length;
    let [a, b] = [0, 1];
    const [ax, ay, bx, by] = [p[i]! + dx, p[i + 1]! + dy, p[j]! + dx, p[j + 1]! + dy];
    for (const [q, d, lo, hi] of [[ax, bx - ax, x0, x1], [ay, by - ay, y0, y1]] as const) {
      if (Math.abs(d) < 1e-12) {
        if (q < lo || q > hi) return [];
        continue;
      }
      const [e, f] = [(lo - q) / d, (hi - q) / d];
      [a, b] = [Math.max(a, Math.min(e, f)), Math.min(b, Math.max(e, f))];
    }
    return b - a > 1e-9 ? [{ points: [ax + (bx - ax) * a, ay + (by - ay) * a, ax + (bx - ax) * b, ay + (by - ay) * b], closed: false }] : [];
  });

export class PlanTags {
  private readonly taken: Shelf<true>;
  private readonly words: Shelf<true>;
  /** to는 글과 지시선을 적을 데, frame은 그림 칸, t는 글자의 높이 */
  constructor(
    private readonly to: Pick<Sign, 'lines' | 'texts'>,
    private readonly frame: Box,
    private readonly pen: Lettering,
    private readonly t: number,
  ) {
    [this.taken, this.words] = [new Shelf<true>(4 * t), new Shelf<true>(4 * t)];
  }
  /** 글을 놓지 않을 자리 */
  block(box: Box): void {
    this.taken.add(box, true);
  }
  /** 그 자리에 글을 놓을 수 있는지(125차 — 두 줄을 함께 놓을 때) */
  free(text: string, [cx, cy]: P2): boolean {
    const [w, h, [x0, y0, x1, y1]] = [this.pen.wide(text) * this.t, 1.2 * this.t, this.frame];
    const b: Box = [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2];
    return b[0] > x0 && b[2] < x1 && b[1] > y0 && b[3] < y1 && !this.taken.some(b, () => true);
  }
  /** 빈 자리에 글을 놓는다. 가리키는 데(from)에서 멀면 지시선을 긋는다. 글끼리 겹치지 않는 데가 없으면 적지 않는다: 표에 있다 */
  put(text: string, from: P2, spots: readonly P2[], must: boolean): boolean {
    const { t, to, frame: [x0, y0, x1, y1] } = this;
    const [w, h] = [this.pen.wide(text) * t, 1.2 * t];
    const boxAt = ([cx, cy]: P2): Box => [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2];
    const inside = (b: Box): boolean => b[0] > x0 && b[2] < x1 && b[1] > y0 && b[3] < y1;
    const open = (on: Shelf<true>): P2 | undefined => spots.find((s) => ((b) => inside(b) && !on.some(b, () => true))(boxAt(s)));
    const spot = open(this.taken) ?? (must ? open(this.words) : undefined);
    if (!spot) return false;
    for (const on of [this.taken, this.words]) on.add(boxAt(spot), true);
    to.texts.push({ text, x: spot[0], y: spot[1], height: t, width: w });
    const [ex, ey] = [Math.min(spot[0] + w / 2, Math.max(spot[0] - w / 2, from[0])), Math.min(spot[1] + h / 2, Math.max(spot[1] - h / 2, from[1]))];
    if (Math.hypot(ex - from[0], ey - from[1]) > 2.2 * t) to.lines.push({ points: [from[0], from[1], ex, ey], closed: false });
    return true;
  }
}
