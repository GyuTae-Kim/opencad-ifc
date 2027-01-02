/**
 * 차가 지나갈 점들을 잇는 길과, 그 길을 따라간 차의 자리(135차, 순수 — DOM 없음): 앞바퀴 축의 가운데가 길을 그대로 따라가고 뒷바퀴는 끌려온다. 무엇에 닿는지는 drivegauge.ts, 넣은 값은 drivebook.ts
 *
 * - 길은 곧은 토막과 원호다: 점마다 넣은 반지름(비우면 이 차가 돌 수 있는 가장 작은 것)의 원호로 꺾는다. 두 점 사이가 짧아 그 원호가 들지 않으면 들 수 있는 가장 큰 원호로 줄이고, 얼마나 모자라는지를 말한다
 * - 앞바퀴는 길의 접선 쪽으로 구르고 뒷바퀴 축은 차의 긴 쪽으로만 움직인다: 차가 향한 각 θ는 길을 ds만큼 갈 때 sin(길의 각 − θ) ÷ 축간 거리만큼 돈다. 그래서 뒷바퀴는 안쪽으로 들고, 다 돈 뒤에도 얼마 동안 비껴 있다
 * - 앞바퀴를 꺾은 각은 길의 각 − θ다. 이것이 이 차의 가장 큰 각을 넘는 데가 이 차로 돌 수 없는 데다. 핸들을 돌리는 데 드는 거리와 미끄러짐은 보지 않는다
 * - 처음에는 길의 첫 토막을 따라 곧게 서 있다. 앞으로만 간다
 * - 결정(2027-01-02): 셈하는 걸음 1 cm(네 번 고쳐 재는 룽게-쿠타라 거리의 어긋남이 1 µm보다 작다)와, 되돌아가는 것으로 보는 꺾임 170°는 스스로 정했다
 * - 일의 양: 길의 길이 ÷ 1 cm
 */
export type P2 = [number, number];
/** 차의 크기(m)와 앞바퀴를 꺾는 가장 큰 각(가운데로 본 것, rad) */
export interface Car {
  long: number;
  wide: number;
  mirror: number;
  high: number;
  base: number;
  front: number;
  most: number;
  /** 좌우 바퀴 사이. 없으면 차의 폭에 바퀴가 있는 것으로 본다 */
  track?: number;
  belly?: number;
}
/** 꺾는 데 하나: 몇째 점인지, 꺾는 각(왼쪽이 +), 쓸 반지름과 실제로 든 반지름, 원호가 시작하고 끝나는 데까지의 길이 */
export interface Bend {
  point: number;
  at: P2;
  turn: number;
  want: number;
  has: number;
  from: number;
  to: number;
}
interface Piece {
  from: number;
  long: number;
  at: P2;
  way: number;
  /** 굽은 정도(왼쪽이 +). 곧으면 0 */
  bend: number;
}
export interface Track {
  pieces: Piece[];
  bends: Bend[];
  long: number;
}
/** 길을 지을 수 없는 까닭: 점이 둘이 안 됨 · 되돌아감(몇째 점에서) */
export type TrackBad = { why: 'few' } | { why: 'back'; point: number };

const STEP = 0.01;
const BACK = (170 * Math.PI) / 180;
const SAME = 1e-4;

const turned = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
/** 점들을 원호로 꺾어 잇는다 */
export function trackOf(points: readonly P2[], radius: number): Track | TrackBad {
  const own = points.map((p, i) => ({ p, i })).filter(({ p }, i, l) => !i || Math.hypot(p[0] - l[i - 1]!.p[0], p[1] - l[i - 1]!.p[1]) > SAME);
  if (own.length < 2) return { why: 'few' };
  const legs = own.slice(1).map(({ p }, i) => ((a) => ({ long: Math.hypot(p[0] - a[0], p[1] - a[1]), way: Math.atan2(p[1] - a[1], p[0] - a[0]) }))(own[i]!.p));
  const turns = legs.slice(1).map((l, i) => turned(l.way - legs[i]!.way));
  const back = turns.findIndex((t) => Math.abs(t) > BACK);
  if (back >= 0) return { why: 'back', point: own[back + 1]!.i };
  // 원호가 두 토막을 차지하는 길이. 토막 하나를 양쪽의 원호가 나눠 쓰다 모자라면 둘 다 같은 몫으로 줄인다
  const takes = turns.map((t) => radius * Math.tan(Math.abs(t) / 2));
  const fits = legs.map((l, i) => Math.min(1, l.long / ((takes[i - 1] ?? 0) + (takes[i] ?? 0) || 1e-9)));
  const track: Track = { pieces: [], bends: [], long: 0 };
  const put = (long: number, at: P2, way: number, bend: number): void => {
    if (long > 1e-9) track.pieces.push({ from: track.long, long, at, way, bend });
    track.long += long;
  };
  let [at, used] = [own[0]!.p, 0];
  legs.forEach((l, i) => {
    const t = turns[i];
    const has = t === undefined || Math.abs(t) < 1e-9 ? 0 : radius * Math.min(fits[i]!, fits[i + 1]!);
    const take = t === undefined ? 0 : has * Math.tan(Math.abs(t) / 2);
    put(l.long - used - take, at, l.way, 0);
    used = take;
    if (t === undefined || !has) return void (at = own[i + 1]!.p);
    const { p } = own[i + 1]!;
    const from = track.long;
    put(has * Math.abs(t), [p[0] - Math.cos(l.way) * take, p[1] - Math.sin(l.way) * take], l.way, Math.sign(t) / has);
    track.bends.push({ point: own[i + 1]!.i, at: p, turn: t, want: radius, has, from, to: track.long });
    at = [p[0] + Math.cos(legs[i + 1]!.way) * take, p[1] + Math.sin(legs[i + 1]!.way) * take];
  });
  return track;
}
/** 앞바퀴 축의 가운데가 돌 수 있는 가장 작은 반지름 */
export const least = (car: Pick<Car, 'base' | 'most'>): number => car.base / Math.sin(car.most);

/** 길의 s에서의 차 */
export interface Pose {
  s: number;
  /** 앞바퀴 축의 가운데와 뒷바퀴 축의 가운데 */
  front: P2;
  rear: P2;
  /** 차가 향한 각과 앞바퀴를 꺾은 각(rad, 왼쪽이 +) */
  turn: number;
  steer: number;
}
/** 따라가며 둘레를 잴 수 있는 길(drivegauge.ts): 앞으로 가는 길(아래 Drive)과, 앞뒤로 움직여 칸에 드는 길(136차 — baypath.ts) */
export interface Ride {
  readonly long: number;
  pose(at: number): Pose;
  /** a에서 b까지 가는 동안, 뒷바퀴 축의 가운데에서 far 안에 있는 차의 점이 두 끝의 자리를 이은 줄에서 벗어나는 가장 먼 거리 */
  bulge(a: number, b: number, far: number, own: readonly Pose[]): number;
  /** 서서 핸들을 돌려 차의 도는 빠르기가 뛰는 데들: 둘레를 재는 사이가 여기를 넘지 않는다 */
  readonly stops?: readonly number[];
  /** 바퀴가 long보다 빨리 가는 만큼(없으면 1). 바닥을 재는 사이를 그만큼 좁힌다 */
  readonly rush?: number;
}
export class Drive implements Ride {
  /** 걸음마다의 앞바퀴를 꺾은 각 */
  private readonly steers: Float64Array;
  /** 셈한 데까지의 길이: 앞바퀴를 직각 가까이 꺾어야 하면 거기서 그친다 */
  readonly long: number;
  constructor(readonly track: Track, readonly base: number) {
    const count = Math.ceil(track.long / STEP);
    this.steers = new Float64Array(count + 1);
    let end = track.long;
    for (let i = 0; i < count; i++) {
      const next = this.step(this.steers[i]!, i * STEP, Math.min(track.long, (i + 1) * STEP));
      this.steers[i + 1] = next;
      if (Math.abs(next) > 1.5) {
        end = i * STEP;
        break;
      }
    }
    this.long = end;
  }
  private pieceAt(s: number): Piece {
    const { pieces } = this.track;
    let [lo, hi] = [0, pieces.length - 1];
    while (lo < hi) ((m) => (pieces[m]!.from <= s ? (lo = m) : (hi = m - 1)))((lo + hi + 1) >> 1);
    return pieces[lo]!;
  }
  /** 앞바퀴의 각을 a에서 b까지: 길이 꺾이는 데에서 나눠 잰다 */
  private step(steer: number, a: number, b: number): number {
    let [d, s] = [steer, a];
    while (b - s > 1e-12) {
      // 토막이 바뀌는 데에 꼭 서면 다음 토막이다: 반올림으로 앞 토막을 고르면 한 걸음을 통째로 잘못 꺾는다
      const p = this.pieceAt(s + 1e-9);
      const end = p.from + p.long;
      const to = end > s + 1e-12 ? Math.min(b, end) : b;
      const h = to - s;
      const go = (x: number): number => p.bend - Math.sin(x) / this.base;
      const k1 = go(d);
      const k2 = go(d + (h * k1) / 2);
      const k3 = go(d + (h * k2) / 2);
      const k4 = go(d + h * k3);
      d += (h * (k1 + 2 * k2 + 2 * k3 + k4)) / 6;
      s = to;
    }
    return d;
  }
  pose(at: number): Pose {
    const s = Math.min(this.long, Math.max(0, at));
    const p = this.pieceAt(s);
    const go = s - p.from;
    const way = p.way + go * p.bend;
    const front: P2 = p.bend
      ? [p.at[0] + (Math.sin(way) - Math.sin(p.way)) / p.bend, p.at[1] - (Math.cos(way) - Math.cos(p.way)) / p.bend]
      : [p.at[0] + Math.cos(p.way) * go, p.at[1] + Math.sin(p.way) * go];
    const i = Math.min(this.steers.length - 1, Math.floor(s / STEP));
    const steer = this.step(this.steers[i]!, i * STEP, s);
    const turn = way - steer;
    return { s, front, rear: [front[0] - Math.cos(turn) * this.base, front[1] - Math.sin(turn) * this.base], turn, steer };
  }
  bulge(a: number, b: number, far: number, own: readonly Pose[]): number {
    const bend = this.track.pieces.reduce((m, p) => (p.from < b && p.from + p.long > a ? Math.max(m, Math.abs(p.bend)) : m), 0);
    const w = Math.sin(Math.min(Math.PI / 2, own.reduce((m, p) => Math.max(m, Math.abs(p.steer)), 0) + bend * (b - a))) / this.base;
    return ((bend + far * ((bend + w) / this.base + w * w)) * (b - a) ** 2) / 8;
  }
  /** 앞바퀴를 most보다 더 꺾어야 하는 데들: 시작과 끝, 가장 크게 꺾는 데와 그 각 */
  tooFar(most: number): { from: number; to: number; at: number; steer: number }[] {
    const out: { from: number; to: number; at: number; steer: number }[] = [];
    let now: (typeof out)[number] | null = null;
    const last = Math.min(this.steers.length - 1, Math.round(this.long / STEP));
    for (let i = 0; i <= last; i++) {
      const [s, d] = [Math.min(this.long, i * STEP), this.steers[i]!];
      if (Math.abs(d) <= most + 1e-6) {
        now = null;
        continue;
      }
      if (!now) out.push((now = { from: s, to: s, at: s, steer: d }));
      now.to = s;
      if (Math.abs(d) > Math.abs(now.steer)) [now.at, now.steer] = [s, d];
    }
    return out;
  }
  /** 가장 크게 꺾는 각과 그 데 */
  widest(): { at: number; steer: number } {
    let [at, steer] = [0, 0];
    this.steers.forEach((d, i) => i * STEP <= this.long + 1e-9 && Math.abs(d) > Math.abs(steer) && ([at, steer] = [Math.min(this.long, i * STEP), d]));
    return { at, steer };
  }
}
/** 차의 네모의 네 귀(뒤 오른쪽부터 반시계). 앞뒤와 옆으로 more만큼 더 */
export function cornersOf({ rear, turn }: Pick<Pose, 'rear' | 'turn'>, back: number, fore: number, half: number): [P2, P2, P2, P2] {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const at = (u: number, v: number): P2 => [rear[0] + u * c - v * s, rear[1] + u * s + v * c];
  return [at(0 - back, 0 - half), at(fore, 0 - half), at(fore, half), at(0 - back, half)];
}
/** 넣은 것에서 앞바퀴를 꺾는 가장 큰 각(가운데로 본 것). 각과 회전 반지름(바깥 앞바퀴가 도는 길)을 다 넣었으면 덜 꺾는 쪽 */
export function mostOf({ base, steer, round, track }: { base: number; steer?: number | undefined; round?: number | undefined; track?: number | undefined }): number | null {
  const all: number[] = [];
  if (steer !== undefined) all.push((steer * Math.PI) / 180);
  // 바깥 앞바퀴는 뒤 축의 줄에서 축간만큼 앞, 뒤 축의 가운데에서 바퀴 사이의 반만큼 바깥이다
  if (round !== undefined && track !== undefined && round > base) ((mid) => mid > 0 && all.push(Math.atan(base / mid)))(Math.sqrt(round * round - base * base) - track / 2);
  return all.length ? all.reduce((m, v) => Math.min(m, v), Infinity) : null;
}
