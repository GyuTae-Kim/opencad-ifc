/**
 * 켜를 지나는 열과 습기의 셈(113차 결로 보기, 순수 — DOM 없음): 켜의 경계마다의 온도와 포화 수증기압, 안쪽 표면에 맺히는지, 켜 사이의 어디에서 얼마나 맺히고 마르는지(Glaser 방법 — 한 방향 · 정상 상태). 부위를 모으는 것은 dewjobs.ts.
 *
 * - 켜는 밖에서 안으로 놓는다. 온도는 열저항(표면 열저항까지)에, 수증기압은 습기 저항 sd에 곧게 이어진다
 * - 포화 수증기압: 0 °C부터는 물 위 610.78 · exp(17.27 θ ÷ (θ + 237.3)), 그 밑은 얼음 위 610.78 · exp(21.875 θ ÷ (θ + 265.5)) Pa(Tetens의 식 — 113차에 영어 위키백과 「Tetens equation」을 읽음). 이슬점은 그 식을 거꾸로 푼 것이다
 * - 수증기압의 선은 두 끝을 잇고 포화의 선을 넘지 않는 팽팽한 실이다: 닿는 자리에서 맺힌다(독일어 위키백과 「Glaser-Verfahren」의 실의 규칙을 읽음). sd를 가로로 놓은 점들의 아래쪽 볼록 껍질로 셈한다
 * - 맺히는 양은 그 자리로 드는 습기에서 나가는 습기를 뺀 것이고, 공기의 습기 투과율은 2 · 10⁻¹⁰ kg/(m·s·Pa)다(DIN 4108-3의 값 — 검색 요지로만 봄)
 * - 포화의 선은 켜 속에서 굽는다. 열저항이 0.25 m²·K/W를 넘는 켜는 그보다 작게 나눠 켜의 속도 본다(결정 2026-12-27 — 표준은 읽지 못했다)
 * - 젖은 자리는 다 마를 때까지 포화다. 한 달에 다 마르는 자리가 있으면 그때부터 다시 셈한다. 한 해는 맺히기 시작하는 달부터 열두 달이고, 끝에 남은 것은 해마다 쌓인다
 * - 보지 않는 것: 비와 바람, 틈으로 새는 공기, 재료가 물을 빨아올리고 머금는 것, 젖어 달라지는 열전도율, 귀와 이음
 * - 일의 양: 점의 수 × 달. 켜는 많아야 수십이다
 */
import type { Climate } from './dewbook';

/** 공기의 습기 투과율(kg/(m·s·Pa)) */
export const DELTA = 2e-10;
/** 이보다 열저항이 큰 켜는 나눠 본다(m²·K/W) */
const FINE = 0.25;
/** 달의 길이(일). 2월은 28일로 센다 */
export const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;
/** 이보다 적은 것은 맺혔다고 하지 않는다(kg/m²): 셈의 끝자리다 */
const LEAST = 1e-6;

/** 포화 수증기압(Pa) */
export const satOf = (t: number): number => 610.78 * Math.exp(t >= 0 ? (17.27 * t) / (t + 237.3) : (21.875 * t) / (t + 265.5));
/** 수증기압(Pa)에서 이슬점(°C). 습기가 없으면 −Infinity */
export function dewPoint(p: number): number {
  if (!(p > 0)) return -Infinity;
  const a = Math.log(p / 610.78);
  return a >= 0 ? (237.3 * a) / (17.27 - a) : (265.5 * a) / (21.875 - a);
}

/** 켜 하나: 열저항(m²·K/W)과 습기 저항(m) */
export interface Sheet {
  r: number;
  sd: number;
}
/** 부위 하나: 밖에서 안으로 놓은 켜들과 바깥쪽 · 안쪽의 표면 열저항 */
export interface Skin {
  sheets: readonly Sheet[];
  rse: number;
  rsi: number;
}
/** 재는 점: 그 켜의 바깥 면에서 켜 두께의 share만큼 들어온 자리. share가 0이면 앞 켜와의 경계다. 끝 점은 안쪽 표면(sheet = 켜의 수, share = 0) */
export interface Spot {
  sheet: number;
  share: number;
  r: number;
  s: number;
}
export function spotsOf({ sheets }: Skin): Spot[] {
  const out: Spot[] = [];
  let [r, s] = [0, 0];
  sheets.forEach((l, sheet) => {
    const n = Math.max(1, Math.ceil(l.r / FINE - 1e-9));
    for (let k = 0; k < n; k++) out.push({ sheet, share: k / n, r: r + (l.r * k) / n, s: s + (l.sd * k) / n });
    r += l.r;
    s += l.sd;
  });
  return [...out, { sheet: sheets.length, share: 0, r, s }];
}

export interface Moment {
  /** 점마다의 온도 · 포화 수증기압 · 수증기압 */
  t: number[];
  sat: number[];
  p: number[];
  /** 점마다 맺히는(+) · 마르는(−) 빠르기(kg/(m²·s)) */
  rate: number[];
  /** 안의 공기의 이슬점과, 안쪽 표면에 맺히는지 */
  dew: number;
  wet: boolean;
}
/** 그 안팎에서의 온도와 수증기압. held는 물이 있어 포화인 점 */
export function momentOf(skin: Skin, spots: readonly Spot[], { ti, hi, te, he, films }: Climate, held: (i: number) => boolean = () => false): Moment {
  const [rse, rsi] = films ?? [skin.rse, skin.rsi];
  const all = rse + spots.at(-1)!.r + rsi;
  const t = spots.map((x) => te + ((ti - te) * (rse + x.r)) / all);
  const sat = t.map(satOf);
  const last = spots.length - 1;
  const [pi, pe] = [hi * satOf(ti), he * satOf(te)];
  const y = sat.map((v, i) => (i === last ? Math.min(v, pi) : i ? v : Math.min(v, pe)));
  // 두 끝과 젖은 점 사이마다 아래쪽 볼록 껍질
  const knots = [0];
  for (let i = 1; i <= last; i++) {
    while (knots.length > 1) {
      const [a, b] = [knots[knots.length - 2]!, knots[knots.length - 1]!];
      if (held(b) || (y[b]! - y[a]!) * (spots[i]!.s - spots[a]!.s) <= (y[i]! - y[a]!) * (spots[b]!.s - spots[a]!.s)) break;
      knots.pop();
    }
    knots.push(i);
  }
  const p = y.slice();
  const rate = spots.map(() => 0);
  const slope = (a: number, b: number): number => (y[b]! - y[a]!) / (spots[b]!.s - spots[a]!.s);
  for (let k = 1; k < knots.length; k++) {
    const [a, b] = [knots[k - 1]!, knots[k]!];
    for (let i = a + 1; i < b; i++) p[i] = y[a]! + slope(a, b) * (spots[i]!.s - spots[a]!.s);
    // 한 줄에 놓인 점들의 끝자리는 맺힌 것이 아니다
    if (k > 1) rate[a] = ((v) => (Math.abs(v) < 1e-17 ? 0 : v))(DELTA * (slope(a, b) - slope(knots[k - 2]!, a)));
  }
  return { t, sat, p, rate, dew: dewPoint(pi), wet: pi > satOf(t[last]!) * (1 + 1e-9) };
}

export interface MonthDew extends Moment {
  /** 그 달의 끝에 점마다 남은 물(kg/m²)과, 그 달에 모두 더해 늘어난 양 */
  held: number[];
  gain: number;
}
export interface YearDew {
  /** 1월부터의 열두 달 */
  months: MonthDew[];
  /** 셈을 시작한 달(0부터). 맺히지 않으면 −1 */
  from: number;
  /** 가장 많이 쌓인 달과 그 양(kg/m²), 그때 점마다의 양 */
  peak: { month: number; sum: number; held: number[] };
  /** 열두 달 뒤에 남은 것(kg/m²) */
  left: number;
}
const sum = (l: readonly number[]): number => l.reduce((a, b) => a + b, 0);
/** 점들에 물 held를 두고 한 달을 지난다 */
function pass(skin: Skin, spots: readonly Spot[], air: Climate, days: number, was: readonly number[]): MonthDew {
  const held = was.slice();
  let time = days * 86400;
  let gain = 0;
  let first: Moment | undefined;
  // 한 번에 적어도 한 점이 마르거나 달이 끝난다
  for (let guard = 0; time > 0 && guard <= 8 * spots.length; guard++) {
    const now = momentOf(skin, spots, air, (i) => held[i]! > 0);
    first ??= now;
    const step = now.rate.reduce((m, v, i) => (v < 0 && held[i]! > 0 ? Math.min(m, held[i]! / -v) : m), time);
    // 한 자리에서 마른 물이 옆 자리로 옮겨 간 것은 새로 맺힌 것이 아니다
    gain += Math.max(0, sum(now.rate)) * step;
    now.rate.forEach((v, i) => {
      if (!v) return;
      const next = held[i]! + v * step;
      held[i] = v < 0 && held[i]! / -v <= step * (1 + 1e-12) ? 0 : Math.max(0, next);
    });
    time -= step;
  }
  return { ...first!, held, gain };
}
export function yearOf(skin: Skin, spots: readonly Spot[], airs: readonly Climate[]): YearDew {
  const none = spots.map(() => 0);
  const alone = airs.map((a, m) => pass(skin, spots, a, DAYS[m]!, none));
  const wet = alone.map((m) => m.gain > LEAST);
  if (!wet.some(Boolean)) return { months: alone.map((m) => ({ ...m, held: none, gain: 0 })), from: -1, peak: { month: -1, sum: 0, held: none }, left: 0 };
  const run = (from: number): YearDew => {
    const months: MonthDew[] = new Array(12);
    let held: readonly number[] = none;
    let peak: YearDew['peak'] = { month: -1, sum: 0, held: none };
    for (let k = 0; k < 12; k++) {
      const m = (from + k) % 12;
      const now = (months[m] = pass(skin, spots, airs[m]!, DAYS[m]!, held));
      held = now.held;
      if (sum(now.held) > peak.sum) peak = { month: m, sum: sum(now.held), held: now.held };
    }
    return { months, from, peak, left: ((v) => (v > LEAST ? v : 0))(sum(held)) };
  };
  // 마른 채로 시작해 맺히기 시작하는 달. 여럿이면 열두 달 뒤에 다 마르는 것
  const starts = wet.flatMap((w, m) => (w && !wet[(m + 11) % 12] ? [m] : []));
  const all = (starts.length ? starts : [0]).map(run);
  return all.find((y) => !y.left) ?? all[0]!;
}
