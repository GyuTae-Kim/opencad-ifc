/**
 * 주차 칸에 대는 길을 찾는다(136차, 순수 — DOM 없음, 워커에서 돈다): 칸에 선 자리에서 거꾸로 나가 보아 차로에 나란히 선 자리에 이르는 길을 찾고, 찾은 길은 135차의 셈(drivegauge.ts)으로 다시 따라가 본다. 움직임의 꼴은 baypath.ts, 칸을 모으는 것은 bayjobs.ts
 *
 * - 대는 길을 거꾸로 가면 나가는 길이다. 그래서 칸에 선 자리에서 곧게 나오다가 한쪽으로 꺾으며 나가 보고, 막히기 앞의 자리마다 방향을 바꿔 차로에 나란해질 때까지 꺾어 본다
 * - 번수: 방향을 바꾸지 않고 이어 가는 것이 한 번이다. 차로에 나란히 곧게 선 자리에서부터 센다. 그 자리는 칸의 줄을 넘지 않는 차로 쪽이고, 뒤로 차의 길이만큼이 비어 있고, 거기까지 앞으로 올 데가 있어야 한다(막다른 쪽에서 나오며 대는 길은 쓰지 않는다)
 * - 평면에서 찾는다: 칸 둘레의 바닥에 맞춘 면에서 차의 바닥보다 높고 지붕보다 낮은 것의 둘레에서 넣은 틈만큼 떨어진 길만 간다. 지붕 위로 「위로 둘 틈」 안에 든 것은 차의 네모가 그 밑으로 들지 않게 한다.
 *   차의 바닥보다 낮은 것(바퀴막이)은 차의 밑으로는 지나가고 두 축은 넘지 않게 한다
 * - 한 걸음은 가장 가까운 것까지의 거리보다 길지 않다: 걸음 사이에 닿지 않는다. 마지막 답은 평면이 아니라 높이까지 보는 셈이 정한다. 그 셈에서 걸린 길은 버리고 다음 것을 본다
 * - 못 찾은 것은 댈 수 없다는 뜻이 아니다. 찾는 범위: 곧게 가는 거리 10 cm마다, 가장 작은 반지름의 1 · 1.4 · 2.2배의 원호(한 번에 대는 길은 둘까지, 나눠 대는 길은 움직임마다 하나), 향한 각 3°마다 방향을 바꿈, 칸에 설 자리 일곱(폭으로), 칸에서 차 길이 셋과 반지름 안
 * - 결정(2027-01-02): 위의 걸음과 배수, 차로에 곧게 들어오는 거리를 차의 길이로 본 것, 문은 앞뒤 바퀴 축 사이에서 재는 것, 다른 칸에 선 차는 폭의 가운데에 칸의 앞줄에 맞춰 선 것으로 본 것은 스스로 정했다
 * - 일의 양: 칸마다 (곧게 가는 걸음 × 원호 여섯 × 방향을 바꾸는 자리) × 둘레의 변의 수
 */
import { type At, backward, type Bit, go, type Move, Trip, turnIn } from './baypath';
import { bentFloor, Deck, type DriveSpot, type DriveThing, FLAT, half, LIP, normal, sweepOf } from './drivegauge';
import type { Car, P2 } from './drivepath';
import type { Paced } from './plancut';
import { prismOf } from './pourgauge';
import { type Box, Seats } from './shelf';

/** 네모난 칸 하나(장면 m). out은 긴 쪽의 방향이고, 들어올 수 있는 쪽은 out 쪽(1)과 그 반대(−1) */
export interface BayPlace {
  mid: P2;
  out: P2;
  wide: number;
  long: number;
  z: number;
  mouths: (1 | -1)[];
  /** 차로의 방향. 없으면 칸의 앞줄과 나란하다 */
  lane?: P2;
}
export interface BayRule {
  side: number;
  over: number;
  /** 문을 열 폭(0이면 보지 않음)과, 핸들을 끝까지 돌리는 동안 가는 거리(0이면 서서 돌림) */
  door: number;
  wind: number;
  /** 몇 번까지 */
  moves: number;
  /** 다른 칸이 비었다고 본다 */
  empty?: boolean;
  /** 앞으로 댄다. 없으면 뒤로 댄다 */
  nose?: boolean;
}
export interface BayWorld {
  car: Car;
  rule: BayRule;
  things: DriveThing[];
  /** 밟는 면의 삼각형들 */
  tops: Float64Array;
  /** 셈할 칸(ask)과, 차가 서 있다고만 볼 칸 */
  bays: BayPlace[];
  ask: boolean[];
}
/** 댐 · 닿지는 않지만 틈이 모자람 · 대지만 문을 열 폭이 없음 · 찾지 못함 · 칸이 차보다 작음 · 모름 */
export type BayState = 'ok' | 'tight' | 'door' | 'none' | 'small' | 'unknown';
/** 모르는 까닭: 칸에 바닥이 없음 · 바닥이 없는 데를 지남 · 바닥에 턱이 있음 · 뺄 값을 비운 문을 지남 · 바닥의 기울기가 바뀌는데 차의 바닥의 높이를 비움 · 막다른 쪽에서 들어와야 함 */
export type BayWhy = 'floor' | 'bare' | 'step' | 'gate' | 'belly' | 'trap';
export interface BayFound {
  state: BayState;
  why: BayWhy[];
  /** 번수와, 대는 차례대로의 움직임(첫째는 차로에 곧게 들어오는 것이라 번수에 들지 않는다 — 장면) */
  count?: number;
  moves?: Move[];
  /** 가장 가까운 것과 가장 낮은 것. id가 음수면 −1 − 칸의 차례(그 칸에 선 차) */
  near?: DriveSpot;
  low?: DriveSpot;
  /** 선 자리에서 차의 왼쪽과 오른쪽에 남는 폭(1.5 m까지) */
  doors?: [number, number];
  /** 차로에서 칸을 바라볼 때 어느 쪽에서 들어오는지 */
  from?: 'left' | 'right';
  mouth?: 1 | -1;
  /** 낮은 것 위로 지난다 */
  straddles?: true;
}
const EPS = 1e-3;
const LEAST = 5e-3;
/** 이보다 먼 것까지의 거리는 재지 않는다(m) */
const CAP = 1.2;
const PACE = 0.1;
const SWAY = (3 * Math.PI) / 180;
const LOCKS = [1, 1.4, 2.2];
/** 방향을 바꾸기 앞에 도는 가장 큰 각 */
const FAR = (110 * Math.PI) / 180;
/** 찾은 길이 이만큼 모이면 그 가운데에서 고른다, 다시 따라가 보는 길의 수 */
const ENOUGH = 30;
/** 바닥이 이어지는지 보는 걸음 */
const STRIDE = 0.5;
/** 나눠 대는 길을 더 나눌 때 펼치는 자리의 수 */
const MANY = 500;
const TRIES = 8;
/** 모르는 까닭으로 버린 길이 이만큼이면 그친다: 그 칸은 이미 모르는 것이고, 남은 길도 대개 같은 데를 지난다 */
const BLURS = 12;
const BIN = 3;
const SKIM = [0.5, 0.25, 0.75, 0.125, 0.375, 0.625, 0.875];
const DOOR = 1.5;
const LEVEL = 0.7;

const wrap = (v: number): number => Math.atan2(Math.sin(v), Math.cos(v));
/** 토막과 네모 [−b, f] × [−h, h] 사이의 거리. most보다 멀면 most */
function reach(ax: number, ay: number, bx: number, by: number, b: number, f: number, h: number, most: number): number {
  const du = Math.max(Math.min(ax, bx) - f, 0 - b - Math.max(ax, bx), 0);
  const dv = Math.max(Math.min(ay, by) - h, 0 - h - Math.max(ay, by), 0);
  if (du >= most || dv >= most) return most;
  const box = du * du + dv * dv;
  if (box >= most * most) return most;
  // 겹치는지: 두 네모의 축에서는 겹치니, 네모의 네 귀가 토막의 줄의 한쪽에만 있지 않으면 겹친다
  if (!box) {
    const nx = by - ay;
    const ny = ax - bx;
    const mid = nx * ((f - b) / 2 - ax) - ny * ay;
    if (Math.abs(mid) <= (Math.abs(nx) * (f + b)) / 2 + Math.abs(ny) * h) return 0;
  }
  let best = most * most;
  let p = Math.max(ax - f, 0 - b - ax, 0);
  let q = Math.max(ay - h, 0 - h - ay, 0);
  best = Math.min(best, p * p + q * q);
  p = Math.max(bx - f, 0 - b - bx, 0);
  q = Math.max(by - h, 0 - h - by, 0);
  best = Math.min(best, p * p + q * q);
  const dx = bx - ax;
  const dy = by - ay;
  const l = dx * dx + dy * dy;
  if (l > 0) for (let k = 0; k < 4; k++) {
    const x = k & 1 ? f : 0 - b;
    const y = k & 2 ? h : 0 - h;
    const t = ((x - ax) * dx + (y - ay) * dy) / l;
    if (t <= 0 || t >= 1) continue;
    p = ax + dx * t - x;
    q = ay + dy * t - y;
    best = Math.min(best, p * p + q * q);
  }
  return Math.sqrt(best);
}
/** 변들과, 네모까지의 거리. 3 m 칸에 나눠 담아 차의 곁에 있는 것만 보고, 그 가운데서도 먼 것은 변을 두른 원으로 먼저 거른다 */
class Edges {
  private readonly round: Float64Array;
  private readonly bins = new Map<number, number[]>();
  constructor(readonly l: Float64Array) {
    this.round = new Float64Array((l.length / 4) * 3);
    for (let i = 0, k = 0; i < l.length; i += 4, k += 3) {
      this.round[k] = (l[i]! + l[i + 2]!) / 2;
      this.round[k + 1] = (l[i + 1]! + l[i + 3]!) / 2;
      this.round[k + 2] = Math.hypot(l[i + 2]! - l[i]!, l[i + 3]! - l[i + 1]!) / 2;
      // 긴 변은 지나는 칸마다 담는다
      const n = Math.max(1, Math.ceil((this.round[k + 2]! * 2) / (BIN / 2)));
      let was = NaN;
      for (let j = 0; j <= n; j++) {
        const at = this.cell(Math.floor((l[i]! + ((l[i + 2]! - l[i]!) * j) / n) / BIN), Math.floor((l[i + 1]! + ((l[i + 3]! - l[i + 1]!) * j) / n) / BIN));
        if (at !== was) this.bins.get(at)?.push(i) ?? this.bins.set(at, [i]);
        was = at;
      }
    }
  }
  private cell = (x: number, y: number): number => (x + 4096) * 8192 + y + 4096;
  /** 자리 (x, y)에서 (c, s) 쪽을 향한 네모까지. most보다 멀면 most */
  from(x: number, y: number, c: number, s: number, b: number, f: number, h: number, most: number): number {
    const { l, round, bins } = this;
    let best = most;
    if (!bins.size) return best;
    const mx = x + (c * (f - b)) / 2;
    const my = y + (s * (f - b)) / 2;
    const own = Math.hypot((f + b) / 2, h);
    // 변은 칸의 반마다 담겼으니, 칸의 귀만 스치는 변은 반의반 칸만큼 넓혀 찾는다
    const wx = (Math.abs(c) * (f + b)) / 2 + Math.abs(s) * h + most + BIN / 4;
    const wy = (Math.abs(s) * (f + b)) / 2 + Math.abs(c) * h + most + BIN / 4;
    const y1 = Math.floor((my + wy) / BIN);
    for (let p = Math.floor((mx - wx) / BIN), x1 = Math.floor((mx + wx) / BIN); p <= x1; p++) for (let q = Math.floor((my - wy) / BIN); q <= y1; q++) {
      const list = bins.get(this.cell(p, q));
      if (list) for (const i of list) {
        if (best <= 0) return best;
        const k = (i / 4) * 3;
        const dx = round[k]! - mx;
        const dy = round[k + 1]! - my;
        const r = round[k + 2]! + own + best;
        if (dx * dx + dy * dy >= r * r) continue;
        const ax = l[i]! - x;
        const ay = l[i + 1]! - y;
        const bx = l[i + 2]! - x;
        const by = l[i + 3]! - y;
        best = reach(ax * c + ay * s, ay * c - ax * s, bx * c + by * s, by * c - bx * s, b, f, h, best);
      }
    }
    return best;
  }
}
interface Path {
  moves: Move[];
  /** 차로에 나란히 선 자리 */
  stand: At;
  worst: number;
  /** 꺾기 시작하는 데: 칸에서 얼마나 나왔는지(앞끝을 칸의 앞줄에 맞춘 자리가 0, 안쪽이 −) */
  turns: number;
  /** 칸의 앞줄에서 얼마나 더 안으로 들어갈 수 있는지 */
  reach: number;
}
interface Node {
  at: At;
  moves: Move[];
  worst: number;
  turns: number;
  reach: number;
}
/** 한 칸의 둘레와 거기서의 찾기. 좌표는 칸의 것: 원점은 들어오는 쪽의 가운데, y는 차로 쪽 */
class Search {
  /** 옆으로 틈을 둘 것 · 선 차의 뒤에 있는 것(닿지만 않으면 된다) · 지붕 위의 것 · 두 축이 넘지 않을 낮은 것의 변들 */
  private readonly flank: Edges;
  private readonly behind: Edges;
  private readonly above: Edges;
  private readonly under: Edges;
  private readonly all: Float64Array;
  private readonly fore: number;
  private readonly back: number;
  private readonly halfWide: number;
  private readonly lock: number;
  private readonly limit: number;
  /** 칸에 선 차가 향한 각과, 나올 때 가는 쪽(뒤로 댄 차는 앞으로 나온다) */
  private readonly faced: number;
  private readonly out: 1 | -1;
  /** 지금 둘 틈 */
  margin = 0;
  head = true;
  /** 막다른 쪽에서 들어와야 해서 버린 길이 있다 */
  trapped = false;
  private readonly arrived = new Map<string, boolean>();
  /** lane은 칸의 좌표에서 본 차로의 방향의 각(−90° ~ 90°) */
  constructor(private readonly car: Car, private readonly rule: BayRule, private readonly lane: number, private readonly wide: number, /** 칸의 좌표의 그 자리에 바닥이 있는지 */ private readonly floor: (x: number, y: number) => boolean, edges: Record<'flank' | 'above' | 'under', number[]>) {
    const [side, rear]: [number[], number[]] = [[], []];
    for (let i = 0; i < edges.flank.length; i += 4) {
      const [ax, ay, bx, by] = [edges.flank[i]!, edges.flank[i + 1]!, edges.flank[i + 2]!, edges.flank[i + 3]!];
      const at = 0 - car.long;
      if (ay > at && by > at) side.push(ax, ay, bx, by);
      else if (ay <= at && by <= at) rear.push(ax, ay, bx, by);
      else ((x) => (ay > at ? (side.push(ax, ay, x, at), rear.push(x, at, bx, by)) : (rear.push(ax, ay, x, at), side.push(x, at, bx, by))))(ax + ((bx - ax) * (at - ay)) / (by - ay));
    }
    [this.flank, this.behind, this.above, this.under] = [side, rear, edges.above, edges.under].map((l) => new Edges(Float64Array.from(l))) as [Edges, Edges, Edges, Edges];
    this.all = Float64Array.from(edges.flank);
    this.fore = car.base + car.front;
    this.back = car.long - this.fore;
    this.halfWide = car.mirror / 2;
    this.lock = Math.tan(car.most) / car.base;
    this.limit = 3 * car.long + 1 / this.lock;
    [this.faced, this.out] = rule.nose ? [0 - Math.PI / 2, -1] : [Math.PI / 2, 1];
  }
  /** 칸에 선 자리: 폭의 가운데에서 off, 칸의 앞줄에서 in_만큼 더 안으로 */
  seat = (off: number, in_: number): At => ({ x: off, y: 0 - (this.rule.nose ? this.back : this.fore) - in_, turn: this.faced, steer: 0 });
  /** 이 자리에서 가장 가까운 것까지 남는 거리에서 둘 틈을 뺀 것. 0보다 작으면 둘 수 없다 */
  clear({ x, y, turn }: At): number {
    if (Math.abs(x) > this.limit || y > this.limit) return -1;
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const { fore, back, halfWide: h, margin, car } = this;
    let best = this.flank.from(x, y, c, s, back, fore, h, CAP + margin) - margin;
    best = this.behind.from(x, y, c, s, back, fore, h, best);
    if (this.head) best = this.above.from(x, y, c, s, back, fore, h, best);
    // 뒷바퀴 축과 앞바퀴 축
    best = this.under.from(x, y, c, s, 0, 0, car.wide / 2, best);
    return this.under.from(x, y, c, s, 0 - car.base, car.base, car.wide / 2, best);
  }
  /** 차로에 나란히 선 차가 칸의 줄을 넘지 않고 온통 차로 쪽에 있는지 */
  private outside({ x, y }: At): boolean {
    const [nx, ny] = [0 - Math.sin(this.lane), Math.cos(this.lane)];
    return x * nx + y * ny - this.halfWide > (this.wide * Math.abs(nx)) / 2 - 0.01;
  }
  /** 토막을 따라 막힐 때까지. 간 길이와 그동안 가장 작게 남은 거리 */
  private along(from: At, way: 1 | -1, bit: Bit, worst: number): { s: number; worst: number } {
    const { base } = this.car;
    // 차의 점이 뒷바퀴 축의 가운데보다 빨리 가는 만큼
    const k = 1 + (Math.hypot(Math.max(this.fore, this.back), this.halfWide) * Math.tan(Math.max(Math.abs(bit.a), Math.abs(bit.b)))) / base;
    let [s, low] = [0, worst];
    for (;;) {
      const now = this.clear(go(from, way, bit, s, base));
      if (now < EPS) return { s: Math.max(0, s - LEAST), worst: -1 };
      low = Math.min(low, now);
      if (s >= bit.long - 1e-9) return { s: bit.long, worst: low };
      s = Math.min(bit.long, s + Math.max(LEAST, now / k));
    }
  }
  /** 토막들을 다 갈 수 있으면 끝 자리와 남은 거리, 아니면 null */
  private whole(from: At, way: 1 | -1, bits: readonly Bit[], worst: number): { at: At; worst: number } | null {
    let [at, low] = [from, worst];
    for (const b of bits) {
      if (b.long < 1e-9) continue;
      const got = this.along(at, way, b, low);
      if (got.worst < 0) return null;
      [at, low] = [go(at, way, b, b.long, this.car.base), got.worst];
    }
    return { at, worst: low };
  }
  private reached(from: At, way: 1 | -1, bits: readonly Bit[], far: number): At {
    let [at, left] = [from, far];
    for (const b of bits) {
      if (b.long < 1e-9) continue;
      at = go({ ...at, steer: b.a }, way, b, Math.min(left, b.long), this.car.base);
      left -= b.long;
      if (left <= 0) break;
    }
    return at;
  }
  /** 꺾은 각을 a에서 b로 바꾸는 동안의 토막. 서서 돌리면 길이가 0이다 */
  private ramp = (a: number, b: number): Bit => ({ long: (Math.abs(b - a) / this.car.most) * this.rule.wind, a, b });
  /** 꺾어 차로에 나란해지는 토막들(향한 각이 more만큼 더 돌아 꺾은 각 0으로 끝난다). 돌 것이 모자라 그만큼 꺾지 못하면 덜 꺾는다 */
  private closing(steer: number, more: number, way: 1 | -1, most: number): Bit[] | null {
    const { base } = this.car;
    const sign = Math.sign(more) * way;
    const turned = (b: Bit): number => way * turnIn(b, b.long, base);
    const plan = (v: number): { bits: Bit[]; left: number } => {
      const [p, q] = [this.ramp(steer, sign * v), this.ramp(sign * v, 0)];
      const left = (more - turned(p) - turned(q)) * Math.sign(more);
      return { left, bits: [p, { long: Math.max(0, (left * base) / Math.tan(v)), a: sign * v, b: sign * v }, q] };
    };
    const full = plan(most);
    if (full.left >= 0) return full.bits;
    let [lo, hi] = [0.01, most];
    if (plan(lo).left < 0) return null;
    for (let i = 0; i < 30; i++) ((m) => (plan(m).left >= 0 ? (lo = m) : (hi = m)))((lo + hi) / 2);
    return plan(lo).bits;
  }
  /** 이 자리까지 앞으로 올 데가 있는지: 곧게 물러나거나, 물러나다 한쪽으로 직각을 돈 뒤 곧게 물러나 트인 데에 이르러야 한다. 틈은 두지 않고 본다 */
  arrives(end: At): boolean {
    const { car } = this;
    const was = [this.margin, this.head] as const;
    [this.margin, this.head] = [0, false];
    const v = car.most;
    const lap = (Math.PI * car.base) / 2 / Math.tan(v);
    const { free, open } = this.behindOf(end);
    let found = open;
    for (let b = 0; !found && b <= free; b += 1.5) for (const side of [v, 0 - v]) if (!found) {
      const from = go(end, -1, { long: b, a: 0, b: 0 }, b, car.base);
      const bits = [this.ramp(0, side), { long: lap, a: side, b: side }, this.ramp(side, 0)];
      const total = bits.reduce((t, x) => t + x.long, 0);
      if (!SKIM.every((k) => ((at) => this.clear(at) >= EPS && this.grounded(at))(this.reached(from, -1, bits, total * k)))) continue;
      const met = this.whole(from, -1, bits, CAP);
      if (!met) continue;
      const next = this.behindOf({ ...met.at, steer: 0 });
      // 차 두 대의 길이는 되어야 다른 데로 이어지는 통로로 본다: 빈 칸이나 벽과 칸 사이의 틈에서 나온 것은 거기 들어간 것부터가 한 번이다
      found = next.open || next.free >= 2 * car.long;
    }
    [this.margin, this.head] = was;
    return found;
  }
  /** 곧게 물러날 수 있는 거리와, 그 끝이 막힌 데가 아닌지: 찾는 범위의 가에 이르거나, 걸리는 것 없이 그려진 바닥만 끝나면 트인 것으로 본다(그 밖은 모형에 없다. 구멍은 아니다) */
  private behindOf(from: At): { free: number; open: boolean } {
    const { car, limit } = this;
    const run: Bit = { long: 3 * limit, a: 0, b: 0 };
    const back = (b: number): At => go(from, -1, run, b, car.base);
    const most = this.along(from, -1, run, CAP).s;
    let free = 0;
    while (free < most && this.grounded(back(Math.min(most, free + STRIDE)))) free = Math.min(most, free + STRIDE);
    // 더 가면(걸리는 것의 너머라도) 다시 바닥이 있는 것은 구멍이다
    let over = free < most;
    for (let b = free + STRIDE; over && b <= 2 * limit; b += STRIDE) over = !((at) => this.floor(at.x, at.y))(back(b));
    const tail = back(free);
    const near = limit - 2 * LEAST - 1e-6;
    return { free, open: free >= car.long && (over || Math.abs(tail.x) > near || tail.y > near) };
  }
  /** 두 축의 밑에 바닥이 있는지 */
  private grounded = ({ x, y, turn }: At): boolean => this.floor(x, y) && this.floor(x + Math.cos(turn) * this.car.base, y + Math.sin(turn) * this.car.base);
  /** 이 자리에서 way로 꺾어 나란해지는 길들 */
  private *ends(n: Node, steer: number, way: 1 | -1, lead: Bit[], out: Path[]): Paced<void> {
    const { car } = this;
    for (const goal of [this.lane, this.lane + Math.PI]) {
      const more = wrap(goal - n.at.turn);
      if (Math.abs(more) > FAR || Math.abs(more) < 1e-6) continue;
      for (const k of LOCKS) {
        const bits = this.closing(steer, more, way, Math.atan(Math.tan(car.most) / k));
        if (!bits) continue;
        // 끝 자리와, 거기까지 곧게 들어온 자리부터 본다: 대개 여기서 걸린다
        let end: At = n.at;
        for (const b of bits) if (b.long > 1e-9) end = go({ ...end, steer: b.a }, way, b, b.long, car.base);
        end = { ...end, turn: n.at.turn + more, steer: 0 };
        if (!this.outside(end)) continue;
        // 막다른 쪽에서 나오며 대는 길은 거기까지 간 적이 있어야 한다: 앞으로 들어올 데가 있는 것만. 옆으로 10 cm, 앞뒤로 50 cm 안의 자리는 같은 것으로 보아 거르고, 낼 길은 제자리에서 다시 본다. 선 자리부터 바닥이 없으면 막다른 쪽의 일이 아니다: 바닥이 없다고 뒤에서 거른다
        const [cs, sn] = [Math.cos(this.lane), Math.sin(this.lane)];
        const spot = `${goal} ${Math.round((end.x * cs + end.y * sn) * 2)} ${Math.round((end.y * cs - end.x * sn) * 10)}`;
        const known = this.arrived.get(spot);
        if (known === false && this.trapped) continue;
        if (this.clear(end) < EPS) continue;
        const run: Bit = { long: car.long, a: 0, b: 0 };
        if (this.clear(go(end, -1, run, car.long, car.base)) < EPS) continue;
        // 가운데부터 몇 자리만 먼저 보아 막힌 것을 거른다: 걸음마다 가 보는 것은 그 뒤다
        const total = bits.reduce((t, b) => t + b.long, 0);
        if (!SKIM.every((k) => this.clear(this.reached(n.at, way, bits, total * k)) >= EPS)) continue;
        const free = known ?? this.arrived.set(spot, !this.grounded(end) || this.arrives(end)).get(spot)!;
        if (!free && this.trapped) continue;
        const met = this.whole(n.at, way, bits, n.worst);
        const came = met && this.along(end, -1, run, met.worst);
        if (!met || !came || came.worst < 0) continue;
        if (!free) {
          this.trapped = true;
          continue;
        }
        const own = bits.filter((b) => b.long > 1e-9);
        const last = n.moves.at(-1);
        const moves: Move[] = lead.length && last ? [...n.moves.slice(0, -1), { ...last, bits: [...last.bits, ...own] }] : [...n.moves, { way, from: { ...n.at, steer: own[0]?.a ?? 0 }, bits: own }];
        out.push({ moves: [...moves, { way: -1, from: end, bits: [run] }], stand: end, worst: came.worst, turns: n.turns, reach: n.reach });
      }
    }
    yield;
  }
  /** 이 자리에서 way로 꺾어 가며 방향을 바꿀 자리들 */
  private *turns(n: Node, steer: number, way: 1 | -1, lead: Bit[], out: Node[]): Paced<void> {
    const { car } = this;
    for (const side of [1, -1]) for (const k of LOCKS) {
      const v = side * Math.atan(Math.tan(car.most) / k);
      const r = this.ramp(steer, v);
      let now = this.whole(n.at, way, [r], n.worst);
      if (!now) continue;
      const step = (SWAY * car.base) / Math.tan(Math.abs(v));
      for (let held = step; ; held += step) {
        const got: { at: At; worst: number } | null = this.whole({ ...now.at, steer: v }, way, [{ long: step, a: v, b: v }], now.worst);
        if (!got) break;
        now = got;
        if (Math.abs(wrap(now.at.turn - this.faced)) > FAR) break;
        const bits = [...(r.long > 1e-9 ? [r] : []), { long: held, a: v, b: v }];
        const last = n.moves.at(-1);
        out.push({ at: { ...now.at, steer: v }, worst: now.worst, turns: n.turns, reach: n.reach, moves: lead.length && last ? [...n.moves.slice(0, -1), { ...last, bits: [...last.bits, ...bits] }] : [...n.moves, { way, from: { ...n.at, steer }, bits }] });
      }
    }
    yield;
  }
  /** 칸에 선 자리(off는 폭의 가운데에서 비낀 거리)에서 count번에 차로에 나란해지는 길들. deep은 앞끝이 칸의 앞줄에서 더 들어갈 수 있는 거리, twice면 마지막 움직임에서 꺾는 각을 한 번 바꾼다 */
  *paths(off: number, deep: number, count: number, twice: boolean, memo: Map<string, Node[]>): Paced<Path[]> {
    const { car, out: ahead } = this;
    const flush = this.seat(off, 0);
    const out: Path[] = [];
    const key = `${off} ${this.margin} ${this.head}`;
    const nodes = (k: number): Node[] => memo.get(`${key} ${k}`)!;
    if (!memo.has(`${key} 0`)) {
      const list: Node[] = [];
      // 설 수 있는 가장 안쪽에서부터 곧게 나온다: 앞줄에 맞춘 자리가 걸려도(바로 앞의 봉) 더 안에서 꺾어 나올 수 있다
      const inward = ahead > 0 ? -1 : 1;
      const spot = (d: number): At => go(flush, inward, { long: d, a: 0, b: 0 }, d, car.base);
      let in_ = deep;
      while (in_ > 0 && this.clear(spot(in_)) < EPS) in_ = in_ > 0.05 ? in_ - 0.05 : 0;
      const from = spot(in_);
      const straight = (long: number): Bit => ({ long, a: 0, b: 0 });
      if (this.clear(from) >= EPS) {
        const most = this.along(from, ahead, straight(in_ + this.limit), CAP).s;
        for (let a = 0; a <= most + 1e-9; a += PACE) {
          const at = go(from, ahead, straight(a), a, car.base);
          list.push({ at, moves: [{ way: ahead, from, bits: a > 1e-9 ? [straight(a)] : [] }], worst: this.clear(at), turns: a - in_, reach: in_ });
        }
      }
      memo.set(`${key} 0`, list);
      yield;
    }
    /** k번째 움직임의 쪽 */
    const wayOf = (k: number): 1 | -1 => (k % 2 ? ahead : ahead > 0 ? -1 : 1);
    const steerOf = (n: Node): number => (this.rule.wind ? n.at.steer : 0);
    const same: Bit[] = [{ long: 0, a: 0, b: 0 }];
    for (let k = 1; k < (twice ? count + 1 : count); k++) if (!memo.has(`${key} ${k}`)) {
      const list: Node[] = [];
      // 둘째 움직임부터는 거의 같은 자리에서 다시 퍼지지 않게, 칸마다 하나만 남긴다
      const seen = new Set<number>();
      const from = nodes(k - 1);
      // 세 번째 움직임을 위해 펼치는 자리는 고르게 골라 MANY개까지만 본다
      const skip = k > 1 ? Math.max(1, from.length / MANY) : 1;
      for (let i = 0; i < from.length; i += skip) {
        const n = from[Math.floor(i)]!;
        const more: Node[] = [];
        yield* this.turns(n, k > 1 ? steerOf(n) : 0, wayOf(k), k === 1 ? same : [], more);
        for (const m of more) {
          if (k > 1) {
            const at = ((Math.round(m.at.x / 0.2) + 500) * 1000 + Math.round(m.at.y / 0.2) + 500) * 1000 + Math.round(wrap(m.at.turn) / 0.09) * 8 + Math.round((m.at.steer / car.most) * 3);
            if (seen.has(at)) continue;
            seen.add(at);
          }
          list.push(m);
        }
      }
      memo.set(`${key} ${k}`, list);
    }
    // twice면 꺾으며 온 자리에서 멈추지 않고 꺾는 각만 바꿔 이어 간다(그 사이를 곧게 가는 것까지 보면 시간은 두 배인데 찾는 것은 거의 늘지 않았다)
    const own = nodes(twice ? count : count - 1);
    // 이웃한 자리의 길은 비슷하다: 건너뛰며 보아 고르게 모은다
    const hop = own.length > 40 ? [7919, 7907, 7901].find((p) => own.length % p)! : 1;
    for (let i = 0; i < own.length && ((count === 1 && !twice) || out.length < ENOUGH); i++) {
      const n = own[(i * hop) % own.length]!;
      yield* this.ends(n, count > 1 || twice ? steerOf(n) : 0, wayOf(count), count === 1 || twice ? same : [], out);
    }
    return out;
  }
  /** 칸의 앞줄에서 곧게 얼마나 나갈 수 있는지 */
  room = (from: At): number => this.along(from, this.out, { long: this.limit, a: 0, b: 0 }, CAP).s;
  /** 선 자리에서 앞뒤 바퀴 축 사이의 차의 왼쪽과 오른쪽에 남는 폭 */
  doors({ x, y, turn }: At): [number, number] {
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const own = this.car.wide / 2;
    const far = this.car.base + own + DOOR;
    const out: [number, number] = [DOOR, DOOR];
    const l = this.all;
    for (let i = 0; i < l.length; i += 4) {
      const [ax, ay, bx, by] = [l[i]! - x, l[i + 1]! - y, l[i + 2]! - x, l[i + 3]! - y];
      if (Math.min(ax, bx) > far || Math.max(ax, bx) < 0 - far || Math.min(ay, by) > far || Math.max(ay, by) < 0 - far) continue;
      let p: number[] = [ax * c + ay * s, ay * c - ax * s, 0, bx * c + by * s, by * c - bx * s, 0];
      // 축의 줄에 꼭 걸친 기둥은 곁에 있는 것으로 본다: 반올림으로 그 변의 일부만 남지 않게 1 mm 넓혀 자른다
      p = half(half(p, 0, 0 - EPS, 1), 0, this.car.base + EPS, -1);
      for (let k = 1; k < p.length; k += 3) ((v) => (v >= 0 ? (out[0] = Math.min(out[0], Math.max(0, v - own))) : (out[1] = Math.min(out[1], Math.max(0, 0 - v - own)))))(p[k]!);
    }
    return out;
  }
}
const fitsIn = (b: BayPlace, car: Car): boolean => b.wide >= car.wide - 1e-9 && b.long >= car.long - 1e-9;
/** 칸에 선 차의 네모(장면): 폭의 가운데에, 앞끝을 들어오는 쪽의 줄에 맞춰. 어느 쪽인지 모르면 칸의 길이를 다 차지한 것으로 */
function stood({ mid, out, wide: _, long, z, mouths }: BayPlace, car: Car, id: number): DriveThing {
  const [n, l] = [[0 - out[1], out[0]] as P2, mouths.length === 1 ? car.long : Math.max(car.long, long)];
  const way = mouths[0] ?? 1;
  const c: P2 = mouths.length === 1 ? [mid[0] + out[0] * way * (long / 2 - l / 2), mid[1] + out[1] * way * (long / 2 - l / 2)] : mid;
  const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([a, b]) => [c[0] + (out[0] * a! * l) / 2 + (n[0] * b! * car.mirror) / 2, c[1] + (out[1] * a! * l) / 2 + (n[1] * b! * car.mirror) / 2]);
  const { P } = prismOf([ring], z + 1e-3, z + car.high);
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  P.forEach((v, i) => ((box[i % 3] = Math.min(box[i % 3]!, v)), (box[3 + (i % 3)] = Math.max(box[3 + (i % 3)]!, v))));
  return { id, P: Float64Array.from(P), ground: false, box };
}
/** 칸 둘레의 바닥에 맞춘 면: 높이 = a + b x + c y(칸의 좌표). 바닥이 없으면 null */
function planeOf(deck: Deck, to: (x: number, y: number) => P2, long: number, z: number): [number, number, number] | null {
  const all: [number, number, number][] = [];
  for (const y of [0 - long, 0 - long / 2, 0, 2.5, 5]) for (const x of [-2.5, 0, 2.5]) ((h) => !Number.isNaN(h) && all.push([x, y, h - z]))(deck.on(...to(x, y), z, LEVEL, LEVEL));
  if (Number.isNaN(deck.on(...to(0, 0 - long / 2), z, LEVEL, LEVEL)) || all.length < 4) return null;
  const n = all.length;
  const [mx, my, mz] = [0, 1, 2].map((k) => all.reduce((s, p) => s + p[k]!, 0) / n) as [number, number, number];
  let [xx, xy, yy, xz, yz] = [0, 0, 0, 0, 0];
  for (const [x, y, h] of all) ((p, q, r) => ((xx += p * p), (xy += p * q), (yy += q * q), (xz += p * r), (yz += q * r)))(x - mx, y - my, h - mz);
  const det = xx * yy - xy * xy;
  const [b, c] = det > 1e-6 ? [(xz * yy - yz * xy) / det, (yz * xx - xz * xy) / det] : yy > 1e-6 ? [0, yz / yy] : [0, 0];
  return [z + mz - b * mx - c * my, b, c];
}

/** 칸마다 찾는다. 하나가 끝날 때마다 done에 준다 */
export function* findBays({ car, rule, things, tops, bays, ask }: BayWorld, done: (i: number, found: BayFound) => void): Paced<true> {
  const deck = new Deck(tops);
  const cars = rule.empty ? [] : bays.map((b, i) => stood(b, car, -1 - i));
  // 차가 들지 않는 칸에는 같은 차가 서 있을 수 없다
  const solid = [...things, ...cars.filter((_, i) => fitsIn(bays[i]!, car))];
  const seats = new Seats(solid.map(({ box: b }): Box => [b[0]!, b[1]!, b[3]!, b[4]!]));
  const near = (b: readonly [number, number, number, number, number, number], own: number): DriveThing[] => seats.at([b[0], b[1], b[3], b[4]]).map((i) => solid[i]!).filter((t) => t.id !== own && t.box[2]! <= b[5] && t.box[5]! >= b[2]);
  for (const [i, bay] of bays.entries()) {
    if (!ask[i]) continue;
    yield;
    if (!fitsIn(bay, car)) {
      done(i, { state: 'small', why: [] });
      continue;
    }
    let best: BayFound | null = null;
    const rank = (f: BayFound): number => ['ok', 'tight', 'door', 'unknown', 'none'].indexOf(f.state) * 10 + (f.count ?? 0);
    // 들어올 수 있는 쪽이 둘이면 앞이 더 트인 쪽부터. 거기서 한 번에 대면 다른 쪽은 더 나을 수 없다
    const sides = [];
    for (const mouth of bay.mouths) sides.push(yield* one(bay, mouth, i));
    // 바로 앞에 바닥이 없는 쪽은 차로가 아니다
    const open = sides.filter((s) => s.room >= 0);
    for (const { solve } of (open.length ? open : sides).sort((a, b) => b.room - a.room)) {
      const got: BayFound = yield* solve();
      if (!best || rank(got) < rank(best)) best = got;
      if (best.state === 'ok' && best.count === 1) break;
    }
    done(i, best ?? { state: 'none', why: [] });
  }
  return true;

  /** 한쪽에서 들어오는 것으로 보아: 앞이 얼마나 트였는지(바닥이 없으면 −1)와, 찾는 법 */
  function* one(bay: BayPlace, mouth: 1 | -1, index: number): Paced<{ room: number; solve: () => Paced<BayFound> }> {
    const o: P2 = [bay.mid[0] + (bay.out[0] * mouth * bay.long) / 2, bay.mid[1] + (bay.out[1] * mouth * bay.long) / 2];
    const yy: P2 = [bay.out[0] * mouth, bay.out[1] * mouth];
    const xx: P2 = [yy[1], 0 - yy[0]];
    const to = (x: number, y: number): P2 => [o[0] + xx[0] * x + yy[0] * y, o[1] + xx[1] * x + yy[1] * y];
    const plane = planeOf(deck, to, bay.long, bay.z);
    if (!plane) return { room: -1, solve: function* () { yield; return { state: 'unknown', why: ['floor'], mouth }; } };
    if (Number.isNaN(deck.on(...to(0, 1), bay.z, LEVEL, LEVEL))) return { room: -1, solve: function* () { yield; return { state: 'unknown', why: ['bare'], mouth }; } };
    // ───────── 둘레의 변들 ─────────
    const radius = car.base / Math.tan(car.most);
    const far = 3 * car.long + radius + car.long;
    const ring = [to(0 - far, 0 - bay.long - 1), to(far, 0 - bay.long - 1), to(far, far), to(0 - far, far)];
    const [x0, y0, x1, y1] = [Math.min(...ring.map((p) => p[0])), Math.min(...ring.map((p) => p[1])), Math.max(...ring.map((p) => p[0])), Math.max(...ring.map((p) => p[1]))];
    const sway = (Math.abs(plane[1]) + Math.abs(plane[2])) * far;
    const around = near([x0, y0, bay.z - sway - 1, x1, y1, bay.z + sway + car.high + rule.over + 1], -1 - index);
    const floorAt = Math.max(LIP, car.belly ?? LIP);
    /** 선 차의 꼬리의 줄에서 나눈 것들: 그 뒤에는 둘 틈을 쓰지 않는다 */
    const parted = new Map<DriveThing, DriveThing[]>();
    const partOf = (t: DriveThing): DriveThing[] => {
      if (t.gate) return [t];
      const was = parted.get(t);
      if (was) return was;
      const tail = (x: number, y: number): number => (x - o[0]) * yy[0] + (y - o[1]) * yy[1] + car.long;
      let [lo, hi] = [Infinity, -Infinity];
      for (let k = 0; k + 2 < t.P.length; k += 3) ((v) => ((lo = Math.min(lo, v)), (hi = Math.max(hi, v))))(tail(t.P[k]!, t.P[k + 1]!));
      if (lo >= -1e-4) return parted.set(t, [t]).get(t)!;
      // 밟는 것은 나누지 않는다: 그 옆면이 드러났는지는 온 것으로 본다
      if (t.ground && hi > 1e-4) return [t];
      if (hi <= 1e-4) return parted.set(t, [{ ...t, rear: true }]).get(t)!;
      const cut = (way: 1 | -1): number[] => {
        const out: number[] = [];
        for (let k = 0; k + 8 < t.P.length; k += 9) {
          // 가로의 둘째 자리를 꼬리까지의 거리로 바꿔 자르고 되돌린다
          const q = half([0, 3, 6].flatMap((v) => ((x, y, z) => [(x - o[0]) * xx[0] + (y - o[1]) * xx[1], tail(x, y), z])(t.P[k + v]!, t.P[k + v + 1]!, t.P[k + v + 2]!)), 1, 0, way);
          for (let v = 3; v + 5 < q.length; v += 3) for (const w of [0, v, v + 3]) ((x, y) => out.push(...to(x, y - car.long), q[w + 2]!))(q[w]!, q[w + 1]!);
        }
        return out;
      };
      return parted.set(t, [{ ...t, P: Float64Array.from(cut(1)) }, { ...t, P: Float64Array.from(cut(-1)), rear: true }]).get(t)!;
    };
    const edges = { flank: [] as number[], above: [] as number[], under: [] as number[] };
    const seen = new Set<string>();
    for (const t of around) {
      yield;
      // 뺄 값을 비운 문은 막는 것이 아니다: 지나면 모른다고 한다
      if (t.gate) continue;
      for (let k = 0; k + 8 < t.P.length; k += 9) {
        const nz = t.ground ? normal(t.P, k)[2] : 0;
        if (nz > FLAT) continue;
        const p: number[] = [];
        for (let v = 0; v < 9; v += 3) {
          const [dx, dy] = [t.P[k + v]! - o[0], t.P[k + v + 1]! - o[1]];
          const [x, y] = [dx * xx[0] + dy * xx[1], dx * yy[0] + dy * yy[1]];
          p.push(x, y, t.P[k + v + 2]! - plane[0] - plane[1] * x - plane[2] * y);
        }
        if (Math.max(p[0]!, p[3]!, p[6]!) < 0 - far || Math.min(p[0]!, p[3]!, p[6]!) > far || Math.max(p[1]!, p[4]!, p[7]!) < 0 - bay.long - 1 || Math.min(p[1]!, p[4]!, p[7]!) > far) continue;
        for (const [key, lo, hi] of [['flank', floorAt, car.high], ['above', car.high, car.high + rule.over], ['under', LIP, floorAt]] as const) {
          if (!(hi - lo > 1e-9)) continue;
          const q = half(half(p, 2, lo, 1), 2, hi, -1);
          for (let a = 0, b = q.length - 3; a < q.length; b = a, a += 3) {
            const [ax, ay, bx, by] = [q[a]!, q[a + 1]!, q[b]!, q[b + 1]!];
            if (Math.hypot(bx - ax, by - ay) < 1e-6 && q.length > 6) continue;
            // 세운 면의 두 삼각형은 같은 변을 낸다: 빠르게 하려고 한 번만 담는다(답은 같다)
            const [m, n] = [`${Math.round(ax * 1e5)},${Math.round(ay * 1e5)}`, `${Math.round(bx * 1e5)},${Math.round(by * 1e5)}`];
            const name = `${key} ${m < n ? `${m} ${n}` : `${n} ${m}`}`;
            if (seen.has(name)) continue;
            seen.add(name);
            edges[key].push(ax, ay, bx, by);
          }
        }
      }
    }
    const way = bay.lane ?? xx;
    const search = new Search(car, rule, ((v) => (v > Math.PI / 2 ? v - Math.PI : v <= 0 - Math.PI / 2 ? v + Math.PI : v))(Math.atan2(way[0] * yy[0] + way[1] * yy[1], way[0] * xx[0] + way[1] * xx[1])), bay.wide, (x, y) => !Number.isNaN(deck.on(...to(x, y), plane[0] + plane[1] * x + plane[2] * y, 2, 2)), edges);
    // ───────── 칸에 설 자리들 ─────────
    const { seat } = search;
    const slack = (bay.wide - car.wide) / 2;
    const deep = bay.long - car.long;
    const depths = [0, 0.25, 0.5, 0.75, 1].map((k) => k * deep).filter((v, k, l) => !k || v - l[k - 1]! > 0.02);
    const level = (d: readonly [number, number]): boolean => !(rule.door > 0) || d[0] >= rule.door - 1e-9 || d[1] >= rule.door - 1e-9;
    const [left, right] = search.doors(seat(0, 0));
    const offs = [0, rule.door - left, right - rule.door, slack / 2, 0 - slack / 2, slack, 0 - slack].map((v) => (rule.door > 0 || Math.abs(v) < slack + 1e-9 ? Math.min(slack, Math.max(0 - slack, v)) : 0)).filter((v, k, l) => l.findIndex((w) => Math.abs(v - w) < 0.01) === k);
    /** 자리마다: 문을 열 수 있는 깊이들 */
    const opens = new Map(offs.map((off) => [off, depths.filter((d) => level(search.doors(seat(off, d))))]));
    return { room: search.room(seat(0, 0)), solve: function* (): Paced<BayFound> {
      const memo = new Map<string, Node[]>();
      const why = new Set<BayWhy>();
      let blurs = 0;
      const sets: { margin: number; head: boolean; state: 'ok' | 'tight' }[] = [{ margin: rule.side, head: true, state: 'ok' }, ...(rule.side > 0 || rule.over > 0 ? [{ margin: 0, head: false, state: 'tight' as const }] : [])];
      const ways = new Map<string, Path[]>();
      for (const open of [true, false]) for (const { margin, head, state } of sets) {
        if (!open && !(rule.door > 0)) break;
        // 한 번에 대는 길은 꺾는 각을 한 번 바꾸는 것까지 본다: 비켜 나갔다가 돌아야 하는 칸이 많다
        for (let count = 1; count <= rule.moves; count++) for (const twice of count === 1 ? [false, true] : [false]) for (const off of offs) {
          if (blurs >= BLURS) return { state: 'unknown', why: [...why], mouth };
          const own = opens.get(off)!;
          // 어느 깊이에서도 문을 열 수 있는 자리는 앞에서 이미 다 찾아 보았다
          if (open ? !own.length : own.length === depths.length) continue;
          [search.margin, search.head] = [Math.max(0, margin - 1.5 * EPS), head];
          // 문을 열 수 있는 자리와 아닌 자리에서 나가는 길은 같다: 두 번 찾지 않는다
          const key = [off, margin, head, count, twice].join(' ');
          const all = ways.get(key) ?? ways.set(key, yield* search.paths(off, deep, count, twice, memo)).get(key)!;
          const list = all.flatMap((p) => {
            // 꺾기 시작하는 데보다 안쪽이고 들어갈 수 있는 데보다는 앞에 서야 한다
            const least = Math.max(0, 0 - p.turns);
            const fit = [least, ...depths].filter((d) => d >= least - 1e-9 && d <= p.reach + 1e-9).sort((a, b) => a - b).find((d) => !open || level(search.doors(seat(off, d))));
            return fit === undefined ? [] : [{ p, park: fit }];
          }).sort((a, b) => b.p.worst - a.p.worst);
          let tries = 0;
          for (const { p, park } of list) {
            // 바닥이 없는 데로 나가는 길은 둘레를 재기 앞서 거른다
            if (!grounded(p)) {
              why.add('bare');
              continue;
            }
            if (!search.arrives(p.stand)) {
              search.trapped = true;
              continue;
            }
            if (++tries > TRIES || blurs >= BLURS) break;
            const got = yield* walked(p, off, park, margin, head, count);
            if (typeof got === 'object') return { ...got, state: open ? state : 'door', mouth, doors: search.doors(seat(off, park)) };
            if (got) (why.add(got), blurs++);
          }
        }
      }
      if (search.trapped) why.add('trap');
      return why.size ? { state: 'unknown', why: [...why], mouth } : { state: 'none', why: [], mouth };
    } };

    /** 0.3 m마다 바퀴 넷의 밑에 바닥이 있는지 */
    function grounded(path: Path): boolean {
      const half_ = (car.track ?? car.wide) / 2 - 1e-3;
      for (const m of path.moves) {
        const trip = new Trip(m, car.base);
        let z = bay.z;
        for (let s = 0, n = Math.ceil(trip.long / 0.3); s <= n; s++) {
          const { rear, front, turn } = trip.pose((trip.long * s) / (n || 1));
          const [dx, dy] = [0 - Math.sin(turn) * half_, Math.cos(turn) * half_];
          for (const [x, y] of [rear, front]) for (const k of [1, -1]) {
            const h = deck.on(...to(x + dx * k, y + dy * k), z, LEVEL, LEVEL);
            if (Number.isNaN(h)) return false;
            z = h;
          }
        }
      }
      return true;
    }
    /** 찾은 길을 대는 차례로 돌려 높이까지 따라가 본다. 걸리면 빈 글, 모르면 그 까닭 */
    function* walked(path: Path, off: number, park: number, margin: number, head: boolean, count: number): Paced<BayFound | BayWhy | ''> {
      const turn = Math.atan2(xx[1], xx[0]);
      const scene = (a: At): At => ((p) => ({ x: p[0], y: p[1], turn: a.turn + turn, steer: a.steer }))(to(a.x, a.y));
      // 첫 움직임은 선 자리에서 시작하게 고친다
      const [first, ...rest] = path.moves as [Move, ...Move[]];
      const start = seat(off, park);
      const lead = first.bits[0] && first.bits[0].a === 0 && first.bits[0].b === 0 ? first.bits.slice(1) : first.bits;
      const straight = path.turns + park;
      const moves = [{ ...first, from: start, bits: [...(straight > 1e-9 ? [{ long: straight, a: 0, b: 0 }] : []), ...lead] }, ...rest].map((m) => backward({ ...m, from: scene(m.from) }, car.base)).reverse();
      let [near_, low_, soft]: [DriveSpot | undefined, DriveSpot | undefined, BayWhy | ''] = [undefined, undefined, ''];
      let over_ = false;
      for (const m of moves) {
        const trip = new Trip(m, car.base);
        const p = trip.pose(0);
        const z = [p.rear, p.front].map((q) => deck.on(...q, bay.z, LEVEL + sway, LEVEL + sway)).find((h) => !Number.isNaN(h));
        if (z === undefined) return 'bare';
        const swept = yield* sweepOf(trip, car, deck, z, (b) => near(b, -1 - index).flatMap(partOf), rule.side, rule.over, true);
        // 선 차의 뒤에 있는 것에는 둘 틈을 쓰지 않는다
        const rear = (s: DriveSpot): boolean => !!s.rear;
        if (swept.spots.some((s) => (s.kind === 'side' ? s.gap < (rear(s) ? 0 : margin) - EPS : s.kind === 'head' ? s.gap < (head ? rule.over : 0) - EPS : s.kind === 'belly'))) return '';
        if (swept.lost > 1e-3) soft ||= 'bare';
        if (swept.steps.length) soft ||= 'step';
        if (swept.gates.length) soft ||= 'gate';
        if (car.belly === undefined && bentFloor(trip, deck, swept, car)) soft ||= 'belly';
        over_ ||= swept.spots.some((s) => s.kind === 'low');
        for (const s of swept.sides) if ((rear(s) ? !near_ || (rear(near_) && s.gap < near_.gap) : !near_ || rear(near_) || s.gap < near_.gap)) near_ = s;
        if (swept.low && (!low_ || swept.low.gap < low_.gap)) low_ = swept.low;
      }
      if (soft) return soft;
      return { state: 'ok', why: [], count, moves, ...(near_ ? { near: near_ } : {}), ...(low_ ? { low: low_ } : {}), from: Math.cos(path.stand.turn) > 0 ? 'right' : 'left', ...(over_ ? { straddles: true as const } : {}) };
    }
  }
}
