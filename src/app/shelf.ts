/**
 * 도면에서 글과 치수를 놓을 때 함께 쓰는 것(81차에 ducttags.ts · roomdims.ts에서 옮김, 순수 — DOM 없음): 자리마다 나눠 담기, 상자와 토막이 닿는지, 글을 읽는 쪽
 */
type P2 = [number, number];
/** 상자 [왼쪽, 아래, 오른쪽, 위](m) */
export type Box = [number, number, number, number];

/** 이보다 많은 칸에 걸친 것은 칸에 담지 않고 따로 둔다: 비스듬히 놓인 긴 벽 하나의 상자가 온 건물을 덮는다(98차) */
const WIDE = 1024;
const cellsOf = ([x0, y0, x1, y1]: Box, size: number): number => (Math.floor(x1 / size) - Math.floor(x0 / size) + 1) * (Math.floor(y1 / size) - Math.floor(y0 / size) + 1);
/** 상자마다 칸(보통 2 m)에 나눠 담아, 상자에 닿는 것만 본다 */
export class Shelf<T> {
  private readonly bins = new Map<number, number[]>();
  private readonly items: { box: Box; v: T }[] = [];
  private readonly wide: number[] = [];
  constructor(private readonly size = 2) {}
  /** visit가 참을 돌려주면 그친다 */
  private each([x0, y0, x1, y1]: Box, visit: (key: number) => boolean | void): boolean {
    const { size } = this;
    for (let x = Math.floor(x0 / size); x <= Math.floor(x1 / size); x++) for (let y = Math.floor(y0 / size); y <= Math.floor(y1 / size); y++) if (visit((x + 2 ** 24) * 2 ** 26 + y + 2 ** 24)) return true;
    return false;
  }
  add(box: Box, v: T): void {
    const n = this.items.push({ box, v }) - 1;
    if (cellsOf(box, this.size) > WIDE) return void this.wide.push(n);
    this.each(box, (key) => void (this.bins.get(key)?.push(n) ?? this.bins.set(key, [n])));
  }
  /** 상자에 닿는 것 가운데 test를 지나는 것이 있는지 */
  some(b: Box, test: (v: T) => boolean): boolean {
    const on = (n: number): boolean => {
      const { box: o, v } = this.items[n]!;
      return o[0] <= b[2] && o[2] >= b[0] && o[1] <= b[3] && o[3] >= b[1] && test(v);
    };
    // 온 건물을 묻는 상자면 칸을 돌지 않고 담은 것을 모두 본다
    if (cellsOf(b, this.size) > Math.max(WIDE, this.items.length)) return this.items.some((_, n) => on(n));
    return this.each(b, (key) => this.bins.get(key)?.some(on)) || this.wide.some(on);
  }
  /** 상자에 닿는 것 가운데 test를 지나는 것의 수 */
  count(b: Box, test: (v: T) => boolean): number {
    const seen = new Set<T>();
    this.some(b, (v) => (test(v) && seen.add(v), false));
    return seen.size;
  }
}
/** 상자들의 차례를 나눠 담아, 상자에 닿는 것의 차례만 작은 것부터(98차) */
export class Seats {
  private readonly shelf = new Shelf<number>();
  constructor(boxes: readonly Box[]) {
    boxes.forEach((b, i) => this.shelf.add(b, i));
  }
  at(box: Box): number[] {
    const out = new Set<number>();
    this.shelf.some(box, (i) => (out.add(i), false));
    return [...out].sort((a, b) => a - b);
  }
}
/** 토막들(x0, y0, x1, y1 차례 — m)을 4 m 칸에 나눠 담아, 상자에 닿는 것만 꺼낸다 */
export class Near {
  private readonly bins = new Map<string, number[]>();
  private readonly wide: number[] = [];
  constructor(private readonly segs: readonly number[]) {
    for (let i = 0; i + 3 < segs.length; i += 4) ((b) => (cellsOf(b, 4) > WIDE ? void this.wide.push(i) : this.each(b, (key) => void (this.bins.get(key)?.push(i) ?? this.bins.set(key, [i])))))(this.boxOf(i));
  }
  private boxOf(i: number): Box {
    const [a, b, c, d] = [0, 1, 2, 3].map((j) => this.segs[i + j]!) as Box;
    return [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)];
  }
  private each([x0, y0, x1, y1]: Box, visit: (key: string) => void): void {
    for (let x = Math.floor(x0 / 4); x <= Math.floor(x1 / 4); x++) for (let y = Math.floor(y0 / 4); y <= Math.floor(y1 / 4); y++) visit(`${x},${y}`);
  }
  /** 상자에 닿는 토막들의 첫 자리 */
  at(b: Box): number[] {
    const out = new Set<number>(this.wide);
    if (cellsOf(b, 4) > Math.max(WIDE, this.segs.length / 4)) for (let i = 0; i + 3 < this.segs.length; i += 4) out.add(i);
    else this.each(b, (key) => this.bins.get(key)?.forEach((i) => out.add(i)));
    return [...out].filter((i) => ((o) => o[0] <= b[2] && o[2] >= b[0] && o[1] <= b[3] && o[3] >= b[1])(this.boxOf(i))).sort((p, q) => p - q);
  }
  in(b: Box): number[] {
    return this.at(b).flatMap((i) => this.segs.slice(i, i + 4));
  }
}

export function boxOf(p: readonly number[]): Box {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 2) {
    x0 = Math.min(x0, p[i]!);
    x1 = Math.max(x1, p[i]!);
    if (i + 1 >= p.length) break;
    y0 = Math.min(y0, p[i + 1]!);
    y1 = Math.max(y1, p[i + 1]!);
  }
  return [x0, y0, x1, y1];
}

/** 두 토막이 만나는지 */
export function meets([ax, ay, bx, by]: Box, [cx, cy, dx, dy]: Box): boolean {
  const side = (px: number, py: number, qx: number, qy: number, x: number, y: number): number => (qx - px) * (y - py) - (qy - py) * (x - px);
  return side(ax, ay, bx, by, cx, cy) * side(ax, ay, bx, by, dx, dy) < 0 && side(cx, cy, dx, dy, ax, ay) * side(cx, cy, dx, dy, bx, by) < 0;
}

/** 치수를 읽는 쪽(-90°보다 크고 90° 이하). 축과 거의 나란하면 축으로 */
export function readable([x, y]: Readonly<P2>): P2 {
  const [a, b] = [Math.abs(x) < 1e-5 ? 0 : Math.abs(y) < 1e-5 ? Math.sign(x) : x, Math.abs(y) < 1e-5 ? 0 : Math.abs(x) < 1e-5 ? Math.sign(y) : y];
  return a > 0 || (a === 0 && b > 0) ? [a, b] : [0 - a, 0 - b];
}

/** (x, y) 토막들을 (u, up) 좌표로 */
export const turned = (segs: readonly number[], u: P2, up: P2): number[] => segs.map((_, i) => (i % 2 ? segs[i - 1]! * up[0] + segs[i]! * up[1] : segs[i]! * u[0] + segs[i + 1]! * u[1]));

/** i에서 시작하는 토막이 상자의 속을 지나는 구간(토막의 길이에 견준 비). 지나지 않으면 null */
export function within(segs: readonly number[], i: number, [x0, y0, x1, y1]: Box): [number, number] | null {
  const [ax, ay, bx, by] = [segs[i]!, segs[i + 1]!, segs[i + 2]!, segs[i + 3]!];
  if ((ax <= x0 && bx <= x0) || (ax >= x1 && bx >= x1) || (ay <= y0 && by <= y0) || (ay >= y1 && by >= y1)) return null;
  let [s, t] = [0, 1];
  for (const [p, d, lo, hi] of [[ax, bx - ax, x0, x1], [ay, by - ay, y0, y1]] as const) {
    if (!d) continue;
    const [e, f] = [(lo - p) / d, (hi - p) / d];
    s = Math.max(s, Math.min(e, f));
    t = Math.min(t, Math.max(e, f));
  }
  return s < t ? [s, t] : null;
}
/** 토막들 가운데 상자의 속을 지나는 것의 수(most까지만 센다) */
export function touching(segs: readonly number[], box: Box, most = Infinity): number {
  let n = 0;
  for (let i = 0; i + 3 < segs.length && n < most; i += 4) if (within(segs, i, box)) n++;
  return n;
}
