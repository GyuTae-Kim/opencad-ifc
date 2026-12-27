/**
 * 천장도의 기구를 도면 기호로 그리는 셈(114차, 순수 — DOM 없음): 등 · 비상등 · 디퓨저 · 그릴 · 스프링클러 · 감지기 · 점검구. 어디에 놓고 번호를 적는지는 ceilingsheet.ts, 갈래와 종류는 src/ifc/model/ceiling.ts.
 *
 * - 기호의 꼴은 스스로 정했다(결정 2026-12-27). 회사마다 나라마다 다르므로 쓴 기호의 뜻을 그 평면의 밑에 적는다
 * - 등과 디퓨저와 그릴은 실제 크기와 방향으로 그린다. 종이에서 알아볼 수 없게 작은 것만 키운다. 스프링클러와 감지기는 종이에서 늘 같은 크기다. 곁의 기구와 겹치면 절반까지 줄인다
 * - 점검구는 여는 크기가 뜻이라 둘레 그대로이고 대각선 하나를 긋는다. 무엇인지 모르는 기구는 둘레만 그린다
 * - 종류(PredefinedType)로 가린다: 비상등은 SECURITYLIGHTING, 그릴은 GRILLE · LOUVRE · REGISTER, 감지기는 SMOKESENSOR · HEATSENSOR · FIRESENSOR · GASSENSOR와 COSENSOR · MOVEMENTSENSOR. 적히지 않은 공기 구멍은 디퓨저로 그리고 수를 말한다
 */
import type { FixtureKind } from '../contracts';
import { hullOf } from './ductgauge';
import { loopsIn, segsOf, type Segs } from './planarea';
import type { PlanLine } from './plancut';
import { boxOf, type Box } from './shelf';

type P2 = [number, number];
export const SYMBOLS = ['light', 'exit', 'air', 'grille', 'sprinkler', 'smoke', 'heat', 'fire', 'gas', 'motion', 'sensor', 'hatch', 'etc'] as const;
export type Glyph = (typeof SYMBOLS)[number];
export const SYMBOL_WORDS: Readonly<Record<Glyph, string>> = {
  light: '등', exit: '비상등과 유도등', air: '디퓨저', grille: '그릴과 루버', sprinkler: '스프링클러', smoke: '연기 감지기', heat: '열 감지기', fire: '화재 감지기', gas: '가스 감지기', motion: '움직임 감지기', sensor: '그 밖의 감지기', hatch: '점검구', etc: '그 밖의 기구(위에서 본 둘레)',
};
const LETTERS: Readonly<Partial<Record<Glyph, string>>> = { smoke: 'S', heat: 'H', fire: 'F', gas: 'G', motion: 'M' };
const SENSORS: Readonly<Record<string, Glyph>> = { SMOKESENSOR: 'smoke', HEATSENSOR: 'heat', FIRESENSOR: 'fire', GASSENSOR: 'gas', COSENSOR: 'gas', MOVEMENTSENSOR: 'motion' };

export function symbolOf(kind: FixtureKind, pre = ''): Glyph {
  if (kind === 'light') return pre === 'SECURITYLIGHTING' ? 'exit' : 'light';
  if (kind === 'air') return /^(GRILLE|LOUVRE|REGISTER)$/.test(pre) ? 'grille' : 'air';
  return kind === 'detector' ? (SENSORS[pre] ?? 'sensor') : kind;
}

export interface Look {
  lines: PlanLine[];
  /** 검게 칠할 고리들 */
  fills: number[][];
  text?: { text: string; at: P2 };
  box: Box;
  /** 덮은 자리(글이 피할 것) */
  rim: Segs;
  round: boolean;
}

/** 종이에서 고른 크기(글자 높이의 비): 둥근 기호의 반지름, 글자를 담는 반지름, 가는 등의 가장 좁은 반폭 */
const RING = 0.9;
const HOLD = 0.95;
const SLIM = 0.3;

/** 둘레를 감싼 가장 작은 네모: 가운데, 긴 쪽의 방향, 두 반폭, 둥근지 */
export function frameOf(rim: Segs): { at: P2; u: P2; long: number; short: number; round: boolean } {
  const ring = hullOf(rim.flatMap((_, i): P2[] => (i % 2 ? [] : [[rim[i]!, rim[i + 1]!]])), 1e-5);
  let best = { area: Infinity, at: [0, 0] as P2, u: [1, 0] as P2, a: 0, b: 0 };
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length]!;
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (l < 1e-6) return;
    const u: P2 = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
    const [s, t] = [ring.map((o) => o[0] * u[0] + o[1] * u[1]), ring.map((o) => o[1] * u[0] - o[0] * u[1])];
    const [s0, s1, t0, t1] = [Math.min(...s), Math.max(...s), Math.min(...t), Math.max(...t)];
    const area = (s1 - s0) * (t1 - t0);
    if (area > best.area - 1e-9) return;
    const [c, d] = [(s0 + s1) / 2, (t0 + t1) / 2];
    best = { area, at: [c * u[0] - d * u[1], c * u[1] + d * u[0]], u, a: (s1 - s0) / 2, b: (t1 - t0) / 2 };
  });
  const hull = Math.abs(ring.reduce((m, p, i) => ((q) => m + (p[0] * q[1] - q[0] * p[1]) / 2)(ring[(i + 1) % ring.length]!), 0));
  const { at, u, a, b } = best;
  // 정사각형이면 도면의 가로에 가까운 쪽을 긴 쪽으로: 나란한 등의 선이 저마다 다른 쪽을 보지 않게
  const wide = Math.abs(a - b) < 1e-3 * (a + b) ? Math.abs(u[0]) >= Math.abs(u[1]) : a > b;
  const round = hull < 0.87 * best.area && Math.min(a, b) > 0.9 * Math.max(a, b);
  // 둥근 것의 방향은 둘레를 이룬 각의 수에 달린 것이라 뜻이 없다: 도면의 가로로
  return { at, u: round ? [1, 0] : wide ? u : [0 - u[1], u[0]], long: Math.max(a, b), short: Math.min(a, b), round };
}

/** 기호 하나. rim은 위에서 본 둘레, t는 글자의 높이, near는 가장 가까운 다른 기구까지의 거리 */
export function lookOf(symbol: Glyph, rim: Segs, t: number, near = Infinity): Look {
  const { at, u, long, short, round } = frameOf(rim);
  const spot = (a: number, b: number): P2 => [at[0] + a * u[0] - b * u[1], at[1] + a * u[1] + b * u[0]];
  const ring = (r: number, n = 24, c: P2 = at): number[] => Array.from({ length: n }, (_, k) => [c[0] + r * Math.cos((2 * Math.PI * k) / n), c[1] + r * Math.sin((2 * Math.PI * k) / n)]).flat();
  const line = (...p: P2[]): PlanLine => ({ points: p.flat(), closed: false });
  const done = (outer: number[][], lines: PlanLine[], more: Partial<Look> = {}): Look => {
    const segs = outer.flatMap((p) => segsOf(p));
    return { lines: [...outer.map((points): PlanLine => ({ points, closed: true })), ...lines], fills: [], box: boxOf(segs), rim: segs, round, ...more };
  };
  if (symbol === 'hatch' || symbol === 'etc') {
    const loops = loopsIn(rim);
    return done(loops, symbol === 'hatch' ? [line(spot(0 - long, 0 - short), spot(long, short))] : []);
  }
  const small = Math.max(0.5 * RING * t, Math.min(RING * t, 0.45 * near));
  if (LETTERS[symbol]) return done([ring(HOLD * t)], [], { text: { text: LETTERS[symbol]!, at } });
  if (symbol === 'sensor') return done([ring(small)], [], { fills: [ring(0.35 * small, 12)] });
  if (symbol === 'sprinkler') {
    const ticks = [45, 135, 225, 315].map((d) => ((a): PlanLine => line([at[0] + 0.55 * small * Math.cos(a), at[1] + 0.55 * small * Math.sin(a)], [at[0] + small * Math.cos(a), at[1] + small * Math.sin(a)]))((d * Math.PI) / 180));
    return done([ring(0.55 * small)], ticks, { fills: [ring(0.25 * small, 12)], box: [at[0] - small, at[1] - small, at[0] + small, at[1] + small] });
  }
  // 등과 공기 구멍: 실제 크기, 작으면 키운 것. 둘 다 작은 등은 둥근 기호다
  const disc = round || (symbol !== 'grille' && symbol !== 'air' && long < RING * t);
  const [a, b] = [Math.max(long, disc ? small : 0.8 * small), Math.max(short, disc ? small : symbol === 'light' || symbol === 'exit' ? SLIM * t : 0.8 * small)];
  const outer = disc ? ring(a) : [spot(0 - a, 0 - b), spot(a, 0 - b), spot(a, b), spot(0 - a, b)].flat();
  const [p, q] = disc ? [a / Math.SQRT2, a / Math.SQRT2] : [a, b];
  if (symbol === 'air') return done([outer], [line(spot(0 - p, 0 - q), spot(p, q)), line(spot(0 - p, q), spot(p, 0 - q))], { round: disc });
  if (symbol === 'grille') return done([outer], [-0.5, 0, 0.5].map((k) => ((w) => line(spot(0 - w, k * b), spot(w, k * b)))(disc ? a * Math.sqrt(1 - k * k) : a)), { round: disc });
  const lines = disc ? [line(spot(0 - a, 0), spot(a, 0)), line(spot(0, 0 - a), spot(0, a))] : [line(spot(-0.85 * a, 0), spot(0.85 * a, 0))];
  // 비상등은 반을 검게: 흑백으로 뽑아도 갈린다
  const half = disc ? ring(a).slice(0, 26) : [spot(0 - a, 0 - b), spot(a, 0 - b), spot(a, b)].flat();
  return done([outer], symbol === 'exit' ? [] : lines, { round: disc, ...(symbol === 'exit' ? { fills: [half] } : {}) });
}
/** 범례에 그릴 본보기의 둘레: 긴 네모나 둥근 것이나 네모 */
export function sampleRim(symbol: Glyph, round: boolean, [x, y]: Readonly<P2>, t: number): Segs {
  if (round) return segsOf(Array.from({ length: 24 }, (_, k) => [x + 0.8 * t * Math.cos((Math.PI * k) / 12), y + 0.8 * t * Math.sin((Math.PI * k) / 12)]).flat());
  const [w, h] = symbol === 'light' || symbol === 'exit' ? [1.1 * t, 0.4 * t] : symbol === 'grille' ? [1.1 * t, 0.6 * t] : [0.8 * t, 0.8 * t];
  return segsOf([x - w, y - h, x + w, y - h, x + w, y + h, x - w, y + h]);
}
