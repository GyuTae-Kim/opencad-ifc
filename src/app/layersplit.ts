/**
 * 켜로 된 벽·슬래브를 재질마다 나누기(순수, DOM 없음 — 56차). 파일에서 켜를 읽는 쪽은 src/worker/materialcut.ts, 굽거나 꺾인 벽은 layerbend.ts.
 *
 * - 두께의 몫으로 나누지 않고 켜와 켜 사이의 평면에서 형상을 정말 자른다: 켜의 일부만 판 홈, 연귀로 깎인 끝에서는 켜마다 부피가 두께에 비례하지 않는다.
 * - 부피는 뚜껑을 만들지 않고 잰다. 자르는 평면 위의 한 점에서 잰 사면체를 더하면 그 평면에 놓일 뚜껑의 몫이 0이라, 잘린 겉면만으로 닫힌 입체의 부피가 된다.
 *   그 평면에서 자른 단면의 넓이도 남은 겉면의 넓이 벡터를 더해 얻는다(닫힌 겉면의 넓이 벡터는 모두 더하면 0). 뚜껑의 고리를 잇지 못해 실패하는 일이 없고, 켜마다의 부피를 더하면
 *   늘 입체의 부피가 된다(이웃한 두 켜가 같은 평면의 값을 하나는 더하고 하나는 뺀다).
 * - 켜의 넓이는 켜의 두 면 가운데 넓은 쪽이다(요소의 「넓은 면 넓이」와 같은 뜻). 두께가 0인 켜(방습층)도 넓이가 있다.
 * - 켜를 쌓는 쪽이 하나로 정해지지 않으면 놓일 수 있는 대로 다 나눠 보고, 재질마다의 값이 같을 때만 낸다.
 * - 켜의 자리(Stack)는 요소끼리 겹친 곳을 켜마다 가를 때도 쓴다(62차 — lapvolume.ts). 재질마다의 값이 같아도 뒤집으면 켜가 다른 자리에 놓이면 자리는 정해지지 않은 것이다.
 *   자리는 두께가 있는 켜로만 가린다(108차): 두께가 0인 막은 부피를 갖지 않으니, 앞뒤가 같은 켜의 한쪽 끝에 막이 붙어도 다른 켜의 자리는 정해진 것이다. 막이 어느 쪽인지에 따라 넓이가 다르면 그 넓이만 비운다.
 */
import { NO_CUT, NO_PLATE } from '../contracts';

/** 재질마다 나누지 못한 까닭(사전 열쇠) */
export const CUT_WHY = {
  none: NO_CUT,
  plate: NO_PLATE,
  path: '형상의 두 면이 기준선과 나란하지 않음',
  thick: '켜의 두께를 더한 것이 형상의 두께와 다름',
  side: '어느 쪽부터 쌓은 켜인지 정해지지 않음',
  varies: '자리마다 두께가 다른 켜',
  spot: '재질마다의 자리가 적혀 있지 않음',
} as const;
export type CutWhy = keyof typeof CUT_WHY;

type V3 = readonly [number, number, number];
type Soups = readonly Float64Array[];

/** 켜를 쌓는 축 하나(장면 좌표) */
export interface Axis {
  /** 축의 방향(단위) */
  d: V3;
  /** 첫 켜가 시작하는 자리(d와의 곱). 적혀 있지 않으면 NaN */
  base: number;
}
export interface Layers {
  /** 켜의 두께(m, 적힌 차례) */
  thick: readonly number[];
  /** 켜마다의 재질 번호(같은 재질은 같은 번호) */
  of: readonly number[];
  axes: readonly Axis[];
  /** 축의 어느 쪽으로 쌓는지(DirectionSense). 적혀 있지 않으면 0 */
  sense: 1 | -1 | 0;
}
/** 재질 번호마다의 몫(m³ · m²) */
export interface Share {
  volume: number;
  area: number;
}
/** 켜의 경계: i째 켜는 n과의 곱이 at[i]부터 at[i + 1]까지인 곳이다(at은 켜보다 하나 많고 커지는 차례) */
export interface Stack {
  n: V3;
  at: readonly number[];
}
/** stack이 null이면 재질마다의 값은 정해졌지만 켜가 놓인 자리는 정해지지 않은 것이다. either면 두께가 있는 켜가 앞뒤로 같아 두 쪽 가운데 하나를 쓴 것이라, 두께가 없는 막이 어느 쪽인지는 모른다(121차) */
export type Split = { shares: Share[]; stack: Stack | null; either?: true } | { why: CutWhy; layers?: number; shape?: number };

/** 켜의 합과 형상의 두께를 같다고 보는 어긋남(m) */
const FIT = 1e-4;
/** 기준선에서 잰 첫 켜의 자리는 좌표를 1 mm로 반올림해 적은 파일까지 받는다. 어느 쪽 끝에서 시작하는지만 가리면 된다 */
const PLACE = 1.5e-3;
/** 두 가지로 쌓아 보아 같은 값으로 보는 몫(요소의 부피 · 재질의 넓이에 대해) */
const SAME = 5e-5;

/** 두 가지로 쌓아 본 재질마다의 값을 하나로. 다르면 null이고, 두께가 0인 켜(막)가 든 재질의 넓이만 다르면 그 넓이만 비운다(NaN) */
export function agreed(one: readonly Share[], two: readonly Share[], vol: number, { thick, of }: Pick<Layers, 'thick' | 'of'>): Share[] | null {
  const out: Share[] = [];
  for (const [k, s] of one.entries()) {
    const { volume, area } = two[k]!;
    if (Math.abs(s.volume - volume) > SAME * vol) return null;
    const off = Math.abs(s.area - area) > SAME * Math.max(s.area, area);
    if (off && !thick.some((t, i) => !t && of[i] === k)) return null;
    out.push(off ? { ...s, area: NaN } : s);
  }
  return out;
}
/** 두께가 있는 켜들이 앞뒤가 같은지: 어느 쪽에서 쌓아도 같은 재질이 같은 곳에 놓인다 */
export function mirrored({ thick, of }: Pick<Layers, 'thick' | 'of'>): boolean {
  const solid = [...thick.keys()].filter((i) => thick[i]! > 0);
  return solid.every((i, k) => ((j) => Math.abs(thick[i]! - thick[j]!) <= FIT && of[i] === of[j])(solid.at(-1 - k)!));
}

const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const turn = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];

/** 그 방향의 두 끝 */
export function span(soups: Soups, d: V3): [number, number] {
  let [lo, hi] = [Infinity, -Infinity];
  for (const P of soups)
    for (let i = 0; i < P.length; i += 3) {
      const v = d[0] * P[i]! + d[1] * P[i + 1]! + d[2] * P[i + 2]!;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  return [lo, hi];
}

/** 평면 n·p = c 아래(n·p < c)에 남은 부피와, 그 평면에서 자른 단면의 넓이. 평면에 면이 놓인 자리의 단면은 정해지지 않으니 넓이는 살짝 비켜 묻는다 */
export function* under(soups: Soups, n: V3, c: number): Generator<void, Share> {
  // 평면 위의 한 점: 형상 가까이에 두어 자릿수를 지킨다
  const at = soups[0]!;
  const off = c - dot(n, [at[0]!, at[1]!, at[2]!]);
  const o = [at[0]! + n[0] * off, at[1]! + n[1] * off, at[2]! + n[2] * off] as const;
  let [volume, area, work] = [0, 0, 0];
  const [X, Y, Z] = [new Float64Array(4), new Float64Array(4), new Float64Array(4)];
  const h = new Float64Array(3);
  for (const P of soups)
    for (let t = 0; t < P.length; t += 9) {
      if (!(++work & 0x3fff)) yield;
      for (let e = 0; e < 3; e++) h[e] = n[0] * (P[t + e * 3]! - o[0]) + n[1] * (P[t + e * 3 + 1]! - o[1]) + n[2] * (P[t + e * 3 + 2]! - o[2]);
      if (h[0]! >= 0 && h[1]! >= 0 && h[2]! >= 0) continue;
      let k = 0;
      for (let e = 0; e < 3; e++) {
        const f = (e + 1) % 3;
        const [i, j] = [t + e * 3, t + f * 3];
        const [u, v] = [h[e]!, h[f]!];
        const put = (s: number): void => {
          X[k] = P[i]! + (P[j]! - P[i]!) * s - o[0];
          Y[k] = P[i + 1]! + (P[j + 1]! - P[i + 1]!) * s - o[1];
          Z[k++] = P[i + 2]! + (P[j + 2]! - P[i + 2]!) * s - o[2];
        };
        if (u <= 0) put(0);
        if ((u < 0 && v > 0) || (u > 0 && v < 0)) put(u / (u - v));
      }
      for (let q = 1; q + 1 < k; q++) {
        const [ax, ay, az] = [X[q]! - X[0]!, Y[q]! - Y[0]!, Z[q]! - Z[0]!];
        const [bx, by, bz] = [X[q + 1]! - X[0]!, Y[q + 1]! - Y[0]!, Z[q + 1]! - Z[0]!];
        const [nx, ny, nz] = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
        volume += (X[0]! * nx + Y[0]! * ny + Z[0]! * nz) / 6;
        area -= (n[0] * nx + n[1] * ny + n[2] * nz) / 2;
      }
    }
  return { volume, area };
}

/** 켜가 놓일 수 있는 자리들: 첫 켜가 lo에서 시작해 n 쪽으로 쌓인다. 놓을 수 없으면 까닭 */
function* ways(soups: Soups, l: Layers, total: number, plate: { n: V3; thick: number } | null): Generator<void, { n: V3; lo: number }[] | Extract<Split, { why: CutWhy }>> {
  const from = (d: V3): { n: V3; lo: number } => ({ n: d, lo: span(soups, d)[0] });
  const sure: V3[] = [];
  const loose: V3[] = [];
  const add = (list: V3[], d: V3): void => void (list.some((x) => dot(x, d) > 1 - 1e-9) || list.push(d));
  for (const a of l.axes) {
    yield;
    const [lo, hi] = span(soups, a.d);
    if (Math.abs(hi - lo - total) > FIT) continue;
    if (l.sense && Math.abs(a.base - (l.sense > 0 ? lo : hi)) <= PLACE) add(sure, turn(a.d, l.sense));
    else (add(loose, a.d), add(loose, turn(a.d, -1)));
  }
  if (sure.length) return sure.map(from);
  if (loose.length) return loose.map(from);
  // 기운 벽처럼 판이 축과 나란하지 않으면 판의 두께 방향으로 쌓인 것이다(켜는 요소의 형상 안에 들어야 한다)
  if (!plate) return { why: 'plate' };
  if (Math.abs(plate.thick - total) > FIT) return { why: 'thick', layers: total, shape: plate.thick };
  const side = l.sense ? l.axes.map((a) => l.sense * dot(plate.n, a.d)).find((c) => Math.abs(c) >= 0.5) : undefined;
  return (side ? [turn(plate.n, Math.sign(side))] : [plate.n, turn(plate.n, -1)]).map(from);
}

const stackOf = ({ n, lo }: { n: V3; lo: number }, thick: readonly number[]): Stack => {
  const at = [lo];
  for (const t of thick) at.push(at.at(-1)! + t);
  return { n, at };
};

/** 켜마다 입체를 따로 적은 형상이면 어느 입체도 켜의 경계를 걸치지 않는다 */
function apart(soups: Soups, { n, at }: Stack): boolean {
  return soups.every((P) => {
    const [a, b] = span([P], n);
    return !at.some((c) => a < c - FIT && b > c + FIT);
  });
}

/** 놓일 수 있는 자리가 여럿이어도 어느 것이든 같은 재질이 같은 곳에 놓이면(두께가 있는 켜가 앞뒤로 같음) 그 자리다 */
function settled(list: readonly Stack[], l: Layers): Stack | null {
  const [one, ...rest] = list as [Stack, ...Stack[]];
  const ends = (s: Stack, c: number): [number, number] => (c > 0 ? [s.at[0]!, s.at.at(-1)!] : [-s.at.at(-1)!, -s.at[0]!]);
  const same = (s: Stack): boolean => {
    const c = dot(s.n, one.n);
    return Math.abs(c) >= 1 - 1e-9 && ends(s, c).every((x, i) => Math.abs(x - ends(one, 1)[i]!) <= FIT) && (c > 0 || mirrored(l));
  };
  return rest.every(same) ? one : null;
}

/** 재질마다의 부피와 넓이. plate는 납작한 판일 때 그 넓은 면의 법선과 두께, vol은 형상의 부피 */
export function* splitLayers(soups: Soups, vol: number, l: Layers, plate: { n: V3; thick: number } | null): Generator<void, Split> {
  const total = l.thick.reduce((s, t) => s + t, 0);
  const kinds = Math.max(...l.of) + 1;
  const all = yield* ways(soups, l, total, plate);
  if (!Array.isArray(all)) return all;
  let list = all.map((w) => stackOf(w, l.thick));
  if (list.length > 1 && soups.length > 1) {
    const fits = list.filter((w) => apart(soups, w));
    if (fits.length) list = fits;
  }
  let far = 8;
  for (const P of soups) for (let i = 0; i < P.length; i++) far = Math.max(far, Math.abs(P[i]!));
  /** 면의 자리가 반올림으로 흔들리는 거리(float32)보다 조금 크게 비켜 단면을 잰다 */
  const skip = far * 1e-6;
  let last = 0;
  l.thick.forEach((t, i) => t > 0 && (last = i));
  let out: Share[] | null = null;
  for (const { n, at } of list) {
    const got = Array.from({ length: kinds }, (): Share => ({ volume: 0, area: 0 }));
    let below = 0;
    for (const [i, t] of l.thick.entries()) {
      const [z, top] = [at[i]!, at[i + 1]!];
      // 두께가 없는 켜는 부피도 없고, 두께가 있는 마지막 켜는 남은 부피를 다 갖는다
      const upto = !t ? below : i === last ? vol : (yield* under(soups, n, top)).volume;
      const s = got[l.of[i]!]!;
      s.volume += upto - below;
      // 두께가 없는 켜는 맞닿은 두 쪽의 단면으로
      const [a, b] = t > 0 ? [z + Math.min(skip, t / 2), top - Math.min(skip, t / 2)] : [z - skip, z + skip];
      s.area += Math.max((yield* under(soups, n, a)).area, (yield* under(soups, n, b)).area);
      below = upto;
    }
    out = out ? agreed(out, got, vol, l) : got;
    if (!out) return { why: 'side' };
  }
  const stack = settled(list, l);
  return { shares: out!, stack, ...(stack && list.some((w) => dot(w.n, stack.n) < 0) ? { either: true as const } : {}) };
}
