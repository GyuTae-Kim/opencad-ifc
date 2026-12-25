/**
 * 바닥이나 지붕이나 천장 하나의 두께와 넓이를 형상에서 잰다(88차 종류표, 순수 — DOM 없음). 모델 워커(src/worker/quantity.ts decks)가 부른다. 묶는 것은 decktypes.ts.
 *
 * - 두께가 고른지: 저마다 바로 맞은편의 나란한 면까지의 거리가 같고, 그 거리 × 두 면의 가운데 넓이를 모두 더한 것이 부피의 1% 안이면 그 거리가 두께다. 납작한 네모는 어느 쪽으로도 그러므로 켜의 합과 맞는 쪽, 아니면 넓은 쪽을 두께의 방향으로 본다.
 *   서 있는 면은 셋 가운데 하나로만 쳐, 넓이보다 두꺼운 기초판도 위아래가 두께다. 두 겹으로 나눠 적은 판을 두 배의 넓이로 읽지 않게, 위에서 본 넓이가 그림자의 1.5배를 넘는 두께는 버린다
 * - 두께가 고른 판 한 장: 넓이는 두께의 가운데를 지나는 평면에서 잘린 넓이다(벽 — 83차와 같다). 끝을 똑바로 자르든 비스듬히 맞대든 같은 뜻이 선다. 위에서 본 넓이는 그 넓이 × 기울기의 코사인이다
 * - 두께가 고르고 여러 면으로 꺾이거나 굽은 것(한 덩어리로 적은 박공 · 모임지붕, 둥근 지붕, 높이가 다른 천장): 넓이는 부피 ÷ 두께로, 두께의 가운데를 따라 편 넓이다. 위에서 본 넓이는 윗면들과 아랫면들을 내려다본 것의 가운데 값이다
 * - 두께가 고르지 않은 것(물매를 준 바닥, 골이 진 판, 세모 덩어리로 적은 지붕, 아래로 보가 붙은 판): 넓이는 위에서 보이는 윗면을 따라 잰 넓이이고, 두께는 가장 얇은 데와 두꺼운 데다. 두께는 수평인 면이 있으면 세로로, 없으면 가장 넓은 면에 똑바로 잰다
 * - 닫혀 있지 않거나 입체끼리 겹친 것은 부피 없이 윗면의 넓이만 잰다
 * - 개구부를 빼지 않은 넓이는 뚫기 전의 형상에서, 뺀 넓이는 뚫은 형상에서 같은 법으로 잰다. 두께의 가운데까지 닿지 않는 얕은 홈은 넓이에서 빠지지 않고 부피에서만 빠진다
 * - 일의 양: 삼각형의 수 × 로그와, 면의 수 × 볼 두께의 수(많아야 여덟). 두께가 고르지 않은 것은 삼각형의 꼭짓점마다 그 칸에 든 삼각형의 수를 더한다
 */
import type { DeckShape } from '../contracts';
import { across, shadow } from './solidgauge';

type V3 = [number, number, number];
type P2 = [number, number];
/** 잴 형상: 입체마다의 삼각형과 부피. 부피를 셈할 수 없으면 vol이 없다. outer는 입체끼리 맞닿은 면을 뺀 겉 */
export interface DeckBody {
  soups: readonly Float64Array[];
  outer?: readonly Float64Array[];
  vol?: number;
}
export type DeckMade = Pick<DeckShape, 'thick' | 'range' | 'gross' | 'net' | 'plan' | 'slope' | 'bent' | 'hollow'>;

/** 같은 거리로 보는 차이(m) */
const SAME = 5e-4;
/** 같은 평면으로 보는 각(라디안)과 거리(m) */
const TURN = 2e-3;
const LEVEL = 2e-4;
/** 두께가 고르다고 보는, 부피와의 차이의 몫 */
const FULL = 0.01;
/** 선 면으로 보는 법선의 세로 성분과, 평평하다고 보는 각(도) */
const STAND = 0.05;
const FLAT = 0.05;
/** 가운데 평면을 옮기는 거리(m): 켜마다의 입체가 맞닿은 면과 겹치지 않게 */
const NUDGE = 3e-6;
/** 두께로 볼 거리를 찾을 넓은 면의 수 */
const FACES = 8;

const dot = (a: Readonly<V3>, x: number, y: number, z: number): number => a[0] * x + a[1] * y + a[2] * z;
const deg = (n: Readonly<V3>): number => (Math.acos(Math.min(1, Math.abs(n[2]))) * 180) / Math.PI;
/** 삼각형의 법선(단위)과 넓이. 넓이가 없으면 null */
function facing(P: Float64Array, o: number): { n: V3; a: number } | null {
  const [ax, ay, az, bx, by, bz] = [P[o + 3]! - P[o]!, P[o + 4]! - P[o + 1]!, P[o + 5]! - P[o + 2]!, P[o + 6]! - P[o]!, P[o + 7]! - P[o + 1]!, P[o + 8]! - P[o + 2]!];
  const n: V3 = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
  const l = Math.hypot(...n);
  return l > 1e-12 ? { n: [n[0] / l, n[1] / l, n[2] / l], a: l / 2 } : null;
}

/** 한 평면(n·p = c)에 놓이고 같은 쪽을 보는 면들과 그 상자. t는 바로 맞은편 면까지의 거리(없으면 0) */
interface Plane {
  n: V3;
  c: number;
  area: number;
  box: number[];
  t: number;
}
/** 평면들 */
class Planes {
  readonly list: Plane[] = [];
  private readonly cells = new Map<string, Plane[]>();
  constructor(soups: readonly Float64Array[]) {
    const all = soups.flatMap((P) => Array.from({ length: P.length / 9 }, (_, t) => ({ P, o: t * 9, f: facing(P, t * 9) }))).filter((x) => x.f);
    // 넓은 삼각형의 법선이 가장 바르다
    all.sort((a, b) => b.f!.a - a.f!.a);
    for (const { P, o, f } of all) {
      const { n, a } = f!;
      const c = dot(n, (P[o]! + P[o + 3]! + P[o + 6]!) / 3, (P[o + 1]! + P[o + 4]! + P[o + 7]!) / 3, (P[o + 2]! + P[o + 5]! + P[o + 8]!) / 3);
      const own = this.near(n).find((p) => Math.abs(dot(p.n, (P[o]! + P[o + 3]! + P[o + 6]!) / 3, (P[o + 1]! + P[o + 4]! + P[o + 7]!) / 3, (P[o + 2]! + P[o + 5]! + P[o + 8]!) / 3) - p.c) < LEVEL);
      const seen = (own ?? { box: [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity] }).box;
      for (let k = 0; k < 9; k++) (seen[k % 3] = Math.min(seen[k % 3]!, P[o + k]!)), (seen[3 + (k % 3)] = Math.max(seen[3 + (k % 3)]!, P[o + k]!));
      if (own) own.area += a;
      else {
        const p: Plane = { n, c, area: a, box: seen, t: 0 };
        this.list.push(p);
        const key = this.key(n);
        this.cells.get(key)?.push(p) ?? this.cells.set(key, [p]);
      }
    }
    this.list.sort((a, b) => b.area - a.area);
    for (const p of this.list) p.t = this.gap(p);
  }
  private key(n: Readonly<V3>, dx = 0, dy = 0, dz = 0): string {
    return `${Math.round(n[0] / TURN) + dx},${Math.round(n[1] / TURN) + dy},${Math.round(n[2] / TURN) + dz}`;
  }
  private near(n: Readonly<V3>): Plane[] {
    const out: Plane[] = [];
    for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) for (const dz of [-1, 0, 1]) for (const p of this.cells.get(this.key(n, dx, dy, dz)) ?? []) if (Math.hypot(p.n[0] - n[0], p.n[1] - n[1], p.n[2] - n[2]) < TURN) out.push(p);
    return out;
  }
  /** 바로 맞은편 면까지의 거리: 그쪽으로 옮겨 상자가 겹치는 것 가운데 가장 가까운 것 */
  private gap(p: Plane): number {
    let t = Infinity;
    for (const q of this.near([-p.n[0], -p.n[1], -p.n[2]])) {
      const g = p.c + q.c;
      if (g <= SAME || g >= t) continue;
      const over = [0, 1, 2].map((k) => Math.min(p.box[k + 3]!, q.box[k + 3]! + g * p.n[k]!) - Math.max(p.box[k]!, q.box[k]! + g * p.n[k]!));
      if (over.every((v) => v > -SAME) && over.filter((v) => v > 2 * SAME).length > 1) t = g;
    }
    return t === Infinity ? 0 : t;
  }
}
/** 두께 t로 마주 보는 면들. area는 두 쪽을 더한 넓이, flat은 그것을 위에서 본 것 */
interface Sheet {
  t: number;
  faces: Plane[];
  area: number;
  flat: number;
}
function sheetAt(planes: Planes, near: number): Sheet {
  const faces: Plane[] = [];
  let [sum, t] = [0, 0];
  for (const p of planes.list) {
    if (Math.abs(p.t - near) > SAME) continue;
    faces.push(p);
    // 면 하나에서 잰 거리는 그물의 끝자리만큼 틀리므로 넓이로 저울질해 고른다
    t += p.area * p.t;
    sum += p.area;
  }
  return { t: t / (sum || 1), faces, area: sum, flat: faces.reduce((s, p) => s + p.area * Math.abs(p.n[2]), 0) };
}
/** 고른 두께(맨 위 주석). 없으면 null */
function evenSheet(planes: Planes, vol: number, shade: number, sum: number | undefined): Sheet | null {
  const tried: number[] = [];
  const good: Sheet[] = [];
  for (const { t } of planes.list.slice(0, FACES)) {
    if (!t || tried.some((x) => Math.abs(x - t) < SAME / 2)) continue;
    tried.push(t);
    const s = sheetAt(planes, t);
    // 옆 꼴을 민 판은 두 끝면도 나란하다: 선 면이 두께의 두 면이려면 그림자보다 훨씬 넓어야 한다
    if (Math.abs((s.t * s.area) / 2 - vol) <= FULL * vol && s.flat / 2 <= 1.5 * shade && (s.flat >= STAND * s.area || s.area / 2 > 3 * shade)) good.push(s);
  }
  const near = good.filter((s) => sum !== undefined && Math.abs(s.t - sum) <= 2 * SAME);
  const rank = (s: Sheet): number => s.faces.reduce((n, p) => n + p.area * (Math.abs(p.n[2]) < STAND ? 1 / 3 : 1), 0);
  return near.length === 1 ? near[0]! : good.length ? good.reduce((a, b) => (rank(b) > rank(a) ? b : a)) : null;
}

/** 평면 n·p = at에서 잘린 넓이. 바깥에서 보아 반시계인 삼각형에서 나온 토막들이 속을 왼쪽에 두므로, 잇지 않고 더하면 넓이다 */
function sliced(soups: readonly Float64Array[], n: Readonly<V3>, at: number): number {
  const [u, v] = across(n);
  let twice = 0;
  // 먼 자리의 끝자리를 잃지 않게 한 점에서 잰다
  let from: P2 | undefined;
  for (const P of soups)
    for (let o = 0; o < P.length; o += 9) {
      const d = [0, 3, 6].map((k) => dot(n, P[o + k]!, P[o + k + 1]!, P[o + k + 2]!) - at);
      const up = d.map((x) => x >= 0);
      if (up[0] === up[1] && up[1] === up[2]) continue;
      const ends: [P2, P2] = [[0, 0], [0, 0]];
      for (let i = 0; i < 3; i++) {
        const j = (i + 1) % 3;
        if (up[i] === up[j]) continue;
        const t = d[i]! / (d[i]! - d[j]!);
        const p = [0, 1, 2].map((k) => P[o + i * 3 + k]! + (P[o + j * 3 + k]! - P[o + i * 3 + k]!) * t) as V3;
        ends[up[i] ? 0 : 1] = [dot(u, ...p), dot(v, ...p)];
      }
      from ??= ends[0];
      twice += (ends[0][0] - from[0]) * (ends[1][1] - from[1]) - (ends[1][0] - from[0]) * (ends[0][1] - from[1]);
    }
  return Math.abs(twice) / 2;
}

/** 한쪽(d)에서 본 겉: 보이는 면이 기운 만큼 넓은 비와 그 기울기, 가장 얇은 데와 두꺼운 데 */
function* skinOf(soups: readonly Float64Array[], d: Readonly<V3>): Generator<void, { ratio: number; slope: [number, number]; thin: number; thick: number }> {
  const [u, v] = across(d);
  interface Tri { p: [P2, P2, P2]; h: V3; a: number; n: V3 }
  const tris: Tri[] = [];
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const P of soups)
    for (let o = 0; o < P.length; o += 9) {
      const f = facing(P, o);
      if (!f || Math.abs(dot(d, ...f.n)) < STAND) continue;
      const p = [0, 3, 6].map((k): P2 => [dot(u, P[o + k]!, P[o + k + 1]!, P[o + k + 2]!), dot(v, P[o + k]!, P[o + k + 1]!, P[o + k + 2]!)]) as Tri['p'];
      for (const [x, y] of p) (box[0] = Math.min(box[0]!, x)), (box[1] = Math.min(box[1]!, y)), (box[2] = Math.max(box[2]!, x)), (box[3] = Math.max(box[3]!, y));
      tris.push({ p, h: [0, 3, 6].map((k) => dot(d, P[o + k]!, P[o + k + 1]!, P[o + k + 2]!)) as V3, a: f.a, n: f.n });
    }
  const none = { ratio: 1, slope: [0, 0] as [number, number], thin: 0, thick: 0 };
  if (!tris.length) return none;
  const side = Math.max(1, Math.min(96, Math.ceil(Math.sqrt(tris.length))));
  const cell = (w: number, k: 0 | 1): number => Math.max(0, Math.min(side - 1, Math.floor(((w - box[k]!) / (box[k + 2]! - box[k]! || 1)) * side)));
  const cells = Array.from({ length: side * side }, (): Tri[] => []);
  for (const t of tris) {
    const [xs, ys] = [t.p.map((q) => cell(q[0], 0)), t.p.map((q) => cell(q[1], 1))];
    for (let x = Math.min(...(xs as V3)); x <= Math.max(...(xs as V3)); x++) for (let y = Math.min(...(ys as V3)); y <= Math.max(...(ys as V3)); y++) cells[y * side + x]!.push(t);
  }
  yield;
  /** 그 자리에서 가장 높은 데와 낮은 데 */
  const at = (x: number, y: number): [number, number] => {
    let [hi, lo] = [-Infinity, Infinity];
    for (const { p: [a, b, c], h } of cells[cell(y, 1) * side + cell(x, 0)]!) {
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
      const [s, t] = [((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / area, ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / area];
      if (!(s >= 0 && t >= 0 && s + t <= 1)) continue;
      const w = h[0] + (h[1] - h[0]) * s + (h[2] - h[0]) * t;
      [hi, lo] = [Math.max(hi, w), Math.min(lo, w)];
    }
    return [hi, lo];
  };
  let [real, flat, thin, thick, count] = [0, 0, Infinity, 0, 0];
  /** 0.5°마다의 넓이와 가장 작은 각과 큰 각 */
  const lean = new Map<number, [area: number, least: number, most: number]>();
  for (const { p, h, a, n } of tris) {
    if (!(++count & 255)) yield;
    const mid: P2 = [(p[0][0] + p[1][0] + p[2][0]) / 3, (p[0][1] + p[1][1] + p[2][1]) / 3];
    if (at(...mid)[0] <= (h[0] + h[1] + h[2]) / 3 + LEVEL) {
      real += a;
      flat += a * Math.abs(dot(d, ...n));
      const g = deg(n);
      const own = lean.get(Math.round(g * 2)) ?? [0, 90, 0];
      lean.set(Math.round(g * 2), [own[0] + a, Math.min(own[1], g), Math.max(own[2], g)]);
    }
    // 두께는 면마다 곧게 변하므로 가장 얇은 데와 두꺼운 데는 꼭짓점이다. 이웃한 면이 아니라 이 면의 위에서 재게 조금 안으로
    for (const q of p) {
      const [hi, lo] = at(q[0] + (mid[0] - q[0]) * 1e-4, q[1] + (mid[1] - q[1]) * 1e-4);
      if (hi > lo) [thin, thick] = [Math.min(thin, hi - lo), Math.max(thick, hi - lo)];
    }
  }
  if (!flat) return none;
  const slope = [...lean.values()].filter(([a]) => a >= 0.01 * real).reduce<[number, number]>(([p, q], [, a, b]) => [Math.min(p, a), Math.max(q, b)], [90, 0]);
  return { ratio: real / flat, slope, thin: Math.min(thin, thick), thick };
}

/**
 * full은 개구부를 뚫기 전, net은 뚫은 것(뚫지 않았으면 같은 것). sum은 파일에 적힌 켜의 합(m)
 */
export function* gaugeDeck(full: DeckBody, net: DeckBody, sum?: number): Generator<void, DeckMade> {
  const { soups, vol } = full;
  const shade = yield* shadow(soups, [1, 0, 0], [0, 1, 0]);
  yield;
  const planes = new Planes(full.outer ?? soups);
  const sloped = (slope: [number, number]): Pick<DeckMade, 'slope'> => (slope[1] > FLAT ? { slope } : {});
  const even = vol === undefined || net.vol === undefined ? null : evenSheet(planes, vol, shade, sum);
  if (even) {
    const { t, faces } = even;
    const [{ n }] = faces as [Plane];
    const one = faces.every((p) => Math.abs(dot(n, ...p.n)) > 1 - TURN * TURN);
    if (one) {
      const top = faces.filter((p) => dot(n, ...p.n) > 0);
      if (top.every((p) => Math.abs(p.c - top[0]!.c) < SAME)) {
        const at = top[0]!.c - t / 2 + NUDGE;
        const gross = sliced(soups, n, at);
        return { thick: t, gross, net: net === full ? gross : sliced(net.soups, n, at), plan: gross * Math.abs(n[2]), ...sloped([deg(n), deg(n)]) };
      }
    }
    const lying = faces.filter((p) => Math.abs(p.n[2]) >= STAND && p.area >= 0.01 * even.area);
    const slope = lying.reduce<[number, number]>(([a, b], p) => [Math.min(a, deg(p.n)), Math.max(b, deg(p.n))], [90, 0]);
    return { thick: t, gross: vol! / t, net: net.vol! / t, plan: even.flat / 2, ...(lying.length ? sloped(slope) : {}), ...(one ? {} : { bent: true as const }) };
  }
  yield;
  // 넓이는 바로 위에서 본다
  const skin = yield* skinOf(soups, [0, 0, 1]);
  const gross = shade * skin.ratio;
  const open = net === full ? gross : (yield* shadow(net.soups, [1, 0, 0], [0, 1, 0])) * (yield* skinOf(net.soups, [0, 0, 1])).ratio;
  const out: DeckMade = { gross, net: Math.min(open, gross), plan: shade, ...sloped(skin.slope) };
  // 닫히지 않은 면은 두께를 말하지 않는다
  if (vol === undefined || !(skin.thick > SAME)) return out;
  let { thin, thick } = skin;
  // 기운 판의 두께는 가장 넓은 면에 똑바로 잰다. 세로로 자른 끝에서는 그쪽으로 보면 얇아 보이고, 면에 똑바로 자른 끝에서는 위에서 보면 얇아 보이므로 둘 가운데 바른 것을 고른다
  const wide = planes.list.find((p) => Math.abs(p.n[2]) >= STAND)!;
  const level = planes.list.find((p) => Math.abs(p.n[2]) > 1 - 1e-9);
  if (!level || level.area < wide.area / 2) {
    yield;
    const own = yield* skinOf(soups, wide.n);
    const cos = Math.abs(wide.n[2]);
    [thin, thick] = [Math.max(own.thin, thin * cos), Math.min(own.thick, thick * cos)];
  }
  if (thick - thin > SAME) return { ...out, range: [thin, thick] };
  return { ...out, thick, ...(Math.abs(vol - gross * thick) > FULL * vol ? { hollow: true as const } : {}) };
}
