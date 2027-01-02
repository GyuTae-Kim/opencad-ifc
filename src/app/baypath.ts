/**
 * 앞뒤로 움직여 주차 칸에 드는 차의 자리(136차, 순수 — DOM 없음): 한 번의 움직임은 곧은 데와 원호를 이은 것이고, 그 사이에서 핸들을 돌린다. 길을 찾는 것은 bayfind.ts, 둘레까지의 거리는 drivegauge.ts
 *
 * - 길이는 뒷바퀴 축의 가운데가 간 거리다. 앞바퀴를 꺾은 각이 δ면 차가 향한 각은 간 거리마다 tan δ ÷ 축간만큼 돈다
 * - 핸들을 끝까지 돌리는 동안 가는 거리를 넣으면, 꺾은 각은 그 거리에 고르게 바뀐다(곧은 데와 원호 사이가 이어진다). 0이면 서서 돌리는 것이라 곧은 데에서 원호로 바로 든다
 * - 가며 꺾는 사이의 자리는 향한 각을 식으로 내고(−ln cos의 차), 자리는 10 cm마다 세 점으로 잰다: 어긋남이 1 µm보다 작다
 */
import type { P2, Pose, Ride } from './drivepath';

/** 꺾은 각이 a에서 b로 고르게 바뀌며 long만큼 가는 토막 */
export interface Bit {
  long: number;
  a: number;
  b: number;
}
export interface At {
  x: number;
  y: number;
  /** 향한 각과 앞바퀴를 꺾은 각(rad, 왼쪽이 +) */
  turn: number;
  steer: number;
}
/** 워커에서 화면으로 건네는 꼴 */
export interface Move {
  /** 앞으로 1, 뒤로 −1 */
  way: 1 | -1;
  from: At;
  bits: Bit[];
}
const lean = (v: number): number => 0 - Math.log(Math.cos(v));
/** 토막의 s까지 가며 도는 각(앞으로 갈 때) */
export function turnIn({ long, a, b }: Bit, s: number, base: number): number {
  const k = (b - a) / (long || 1);
  return Math.abs(b - a) < 1e-9 ? (s * Math.tan(a)) / base : (lean(a + k * s) - lean(a)) / (k * base);
}
const SPOTS = [[0 - Math.sqrt(0.6), 5 / 9], [0, 8 / 9], [Math.sqrt(0.6), 5 / 9]] as const;
/** 토막의 s까지 간 자리 */
export function go(from: At, way: 1 | -1, bit: Bit, s: number, base: number): At {
  const { x, y, turn } = from;
  const { long, a, b } = bit;
  if (Math.abs(b - a) < 1e-9) {
    const k = Math.tan(a) / base;
    const to = turn + way * s * k;
    if (Math.abs(k) < 1e-9) return { x: x + way * s * Math.cos(turn), y: y + way * s * Math.sin(turn), turn, steer: a };
    return { x: x + (Math.sin(to) - Math.sin(turn)) / k, y: y - (Math.cos(to) - Math.cos(turn)) / k, turn: to, steer: a };
  }
  let [dx, dy] = [0, 0];
  const n = Math.max(1, Math.ceil(s / 0.1));
  for (let i = 0; i < n; i++) for (const [p, w] of SPOTS) {
    const t = turn + way * turnIn(bit, ((i + (1 + p) / 2) * s) / n, base);
    dx += (w * s * Math.cos(t)) / (2 * n);
    dy += (w * s * Math.sin(t)) / (2 * n);
  }
  return { x: x + way * dx, y: y + way * dy, turn: turn + way * turnIn(bit, s, base), steer: a + ((b - a) * s) / (long || 1) };
}
/** 한 번의 움직임 */
export class Trip implements Ride {
  readonly long: number;
  readonly stops: readonly number[];
  readonly rush: number;
  private readonly starts: { s: number; at: At }[] = [];
  constructor(readonly move: Move, readonly base: number) {
    let [s, at] = [0, move.from];
    for (const b of move.bits) {
      this.starts.push({ s, at: { ...at, steer: b.a } });
      at = go(at, move.way, b, b.long, base);
      s += b.long;
    }
    this.long = s;
    this.stops = this.starts.slice(1).map((b) => b.s);
    // 앞바퀴 축의 가운데는 1 ÷ cos δ만큼, 바깥 바퀴는 거기서 더 빨리 간다
    const most = move.bits.reduce((m, b) => Math.max(m, Math.abs(b.a), Math.abs(b.b)), 0);
    this.rush = 1 / Math.cos(most) + Math.tan(most) / 2;
  }
  pose(at: number): Pose {
    const s = Math.min(this.long, Math.max(0, at));
    const { starts, move, base } = this;
    let i = starts.length - 1;
    while (i > 0 && starts[i]!.s > s) i--;
    const { x, y, turn, steer } = starts.length ? go(starts[i]!.at, move.way, move.bits[i]!, s - starts[i]!.s, base) : move.from;
    return { s, rear: [x, y], front: [x + Math.cos(turn) * base, y + Math.sin(turn) * base], turn, steer };
  }
  bulge(a: number, b: number, far: number): number {
    let [bend, rate] = [0, 0];
    this.move.bits.forEach((t, i) => {
      const { s } = this.starts[i]!;
      if (s >= b || s + t.long <= a) return;
      const most = Math.max(Math.abs(t.a), Math.abs(t.b));
      bend = Math.max(bend, Math.tan(most) / this.base);
      rate = Math.max(rate, Math.abs(t.b - t.a) / (t.long || 1) / (this.base * Math.cos(most) ** 2));
    });
    return ((bend + far * (rate + bend * bend)) * (b - a) ** 2) / 8;
  }
}
/** 거꾸로 간 같은 길 */
export function backward(m: Move, base: number): Move {
  const end = m.bits.reduce((at, b) => go({ ...at, steer: b.a }, m.way, b, b.long, base), m.from);
  return { way: m.way > 0 ? -1 : 1, from: { ...end, steer: m.bits.at(-1)?.b ?? 0 }, bits: [...m.bits].reverse().map(({ long, a, b }) => ({ long, a: b, b: a })) };
}
export type { P2 };
