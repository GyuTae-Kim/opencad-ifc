/**
 * 굽거나 꺾인 벽을 재질마다 나누기(66차)의 시험이 쓰는 무작위 벽과 그 답(mm).
 * 답은 앱의 셈을 쓰지 않는다: 기준선에서 왼쪽으로 s만큼 옮긴 선을 곧은 선과 원호의 식으로 구하고(귀는 두 선이 만나는 점), 그 선을 따라 벽의 높이를 더한 것이 W(s)다.
 * 켜의 부피는 그 켜가 놓인 s의 구간에서 W를 더한 것이고, 넓이는 켜의 두 면의 W 가운데 큰 쪽이다. 문·홈·기운 위는 높이에서 뺀다
 */
import type { Curve, El, Item } from './solidifc';

export type P2 = [number, number];
/** 기준선의 토막: 앞 토막의 끝에서 corner만큼(도 — 왼쪽이 양) 꺾은 뒤, 곧게 long만큼 가거나 반지름 r로 deg만큼 돈다 */
export type Leg = { corner?: number } & ({ long: number } | { r: number; deg: number });
/** 벽에서 빼는 것: 토막 leg의 시작에서 at만큼(mm) 간 곳을 가운데로, 폭 wide, 높이 z. deep이 있으면 그쪽 면(side: 왼쪽이 1)에서 그 깊이까지만 */
export interface Gap {
  leg: number;
  at: number;
  wide: number;
  z: [number, number];
  deep?: number;
  side?: 1 | -1;
}
export interface Bent {
  legs: Leg[];
  /** 기준선에서 왼쪽으로 잰 두 면 */
  faces: [number, number];
  high: number;
  gaps?: Gap[];
  /** 두 끝: 기준선보다 긴 만큼과, 곧은 토막에서 깎인 각(도) */
  ends?: [[more: number, cut: number], [more: number, cut: number]];
  /** 위가 y를 따라 오르는 만큼(1 m마다 mm) */
  rise?: number;
  /** 온 바퀴 */
  closed?: boolean;
}

const RAD = Math.PI / 180;
const add = (p: P2, d: P2, s: number): P2 => [p[0] + d[0] * s, p[1] + d[1] * s];
const left = (d: P2): P2 => [-d[1], d[0]];
const at = (deg: number): P2 => [Math.cos(deg * RAD), Math.sin(deg * RAD)];

/** 토막이 놓인 자리: 곧은 토막은 시작점과 방향(도), 원호는 가운데와 시작 각 */
type Laid = { k: 'line'; p: P2; dir: number; long: number } | { k: 'arc'; c: P2; r: number; from: number; deg: number };
export function lay(legs: readonly Leg[]): Laid[] {
  let [p, dir]: [P2, number] = [[0, 0], 0];
  return legs.map((l): Laid => {
    dir += l.corner ?? 0;
    if ('long' in l) {
      const out: Laid = { k: 'line', p, dir, long: l.long };
      p = add(p, at(dir), l.long);
      return out;
    }
    const way = Math.sign(l.deg);
    const c = add(p, left(at(dir)), way * l.r);
    const from = dir - 90 * way;
    dir += l.deg;
    p = add(c, at(from + l.deg), l.r);
    return { k: 'arc', c, r: l.r, from, deg: l.deg };
  });
}
/** 왼쪽으로 s만큼 옮긴 토막에서 두 끝의 자리: 곧은 토막은 시작에서 간 거리(mm), 원호는 돈 각(도, 도는 쪽이 양) */
type Run = { l: Laid; s: number; a: number; b: number };
const radius = (l: Laid & { k: 'arc' }, s: number): number => l.r - Math.sign(l.deg) * s;
const point = ({ l, s }: Run, u: number): P2 => (l.k === 'line' ? add(add(l.p, left(at(l.dir)), s), at(l.dir), u) : add(l.c, at(l.from + Math.sign(l.deg) * u), radius(l, s)));

/** 곧은 선과 원의 만나는 점 가운데 귀에 가까운 것: [선에서 간 거리, 원에서 돈 각] */
function crossing(line: Laid & { k: 'line' }, arc: Laid & { k: 'arc' }, s: number, near: [number, number]): [number, number] {
  const o = add(line.p, left(at(line.dir)), s);
  const d = at(line.dir);
  const w: P2 = [o[0] - arc.c[0], o[1] - arc.c[1]];
  const b = w[0] * d[0] + w[1] * d[1];
  const q = Math.sqrt(b * b - (w[0] ** 2 + w[1] ** 2 - radius(arc, s) ** 2));
  if (!Number.isFinite(q)) throw new Error('만나지 않음');
  const u = [-b - q, -b + q].sort((x, y) => Math.abs(x - near[0]) - Math.abs(y - near[0]))[0]!;
  const p = add(o, d, u);
  const way = Math.sign(arc.deg);
  let t = way * (Math.atan2(p[1] - arc.c[1], p[0] - arc.c[0]) / RAD - arc.from);
  t -= 360 * Math.round((t - near[1]) / 360);
  return [u, t];
}
/** 기준선을 왼쪽으로 s만큼 옮긴 선 */
export function offset(w: Bent, laid: readonly Laid[], s: number): Run[] {
  const out = laid.map((l): Run => ({ l, s, a: 0, b: l.k === 'line' ? l.long : Math.abs(l.deg) }));
  for (let i = 0; i + 1 < out.length; i++) {
    const [p, q] = [out[i]!, out[i + 1]!];
    const corner = w.legs[i + 1]!.corner ?? 0;
    if (!corner) continue;
    if (p.l.k === 'line' && q.l.k === 'line') {
      const back = s * Math.tan((corner / 2) * RAD);
      p.b -= back;
      q.a += back;
    } else if (p.l.k === 'line' && q.l.k === 'arc') [p.b, q.a] = crossing(p.l, q.l, s, [p.b, 0]);
    else if (p.l.k === 'arc' && q.l.k === 'line') [q.a, p.b] = crossing(q.l, p.l, s, [0, p.b]);
    else throw new Error('원호와 원호의 귀는 짓지 않음');
  }
  const [[m0, c0], [m1, c1]] = w.ends ?? [[0, 0], [0, 0]];
  const [one, last] = [out[0]!, out.at(-1)!];
  const more = (r: Run, m: number, c: number): number => (r.l.k === 'line' ? m + s * Math.tan(c * RAD) : m / r.l.r / RAD);
  one.a -= more(one, m0, c0);
  last.b += more(last, m1, c1);
  return out;
}
const curveOf = (r: Run, back = false): Curve => {
  if (r.l.k === 'line') return back ? [point(r, r.b), point(r, r.a)] : [point(r, r.a), point(r, r.b)];
  const way = Math.sign(r.l.deg);
  const [x, y] = [r.l.from + way * r.a, r.l.from + way * r.b];
  return { arc: [...r.l.c, radius(r.l, r.s), back ? y : x, back ? x : y] };
};

/** 켜의 답이 되는 W(s): 옮긴 선을 따라 더한 높이(mm²) */
export function sheet(w: Bent, laid: readonly Laid[], s: number): number {
  let sum = 0;
  const runs = offset(w, laid, s);
  const slope = (w.rise ?? 0) / 1000;
  for (const r of runs) {
    if (r.l.k === 'line') {
      sum += (r.b - r.a) * (w.high + (slope * (point(r, r.a)[1] + point(r, r.b)[1])) / 2);
      continue;
    }
    const rho = radius(r.l, s);
    const way = Math.sign(r.l.deg);
    const [a, b] = [(r.l.from + way * r.a) * RAD, (r.l.from + way * r.b) * RAD];
    // ∫ (높이 + 비탈 · (가운데 y + ρ sin t)) ρ dt
    sum += rho * way * ((w.high + slope * r.l.c[1]) * (b - a) - slope * rho * (Math.cos(b) - Math.cos(a)));
  }
  for (const g of w.gaps ?? []) {
    const { l } = runs[g.leg]!;
    const face = g.side === 1 ? Math.max(...w.faces) : Math.min(...w.faces);
    if (g.deep !== undefined && Math.abs(s - face) > g.deep) continue;
    // 원호에서는 나란한 두 옆 사이에 든 호의 길이
    const rho = l.k === 'arc' ? radius(l, s) : 0;
    sum -= (l.k === 'line' ? g.wide : 2 * rho * Math.asin(g.wide / 2 / rho)) * (g.z[1] - g.z[0]);
  }
  return sum;
}
/** 켜 하나(왼쪽으로 lo부터 hi까지)의 부피(m³)와 넓은 면(m²). 홈의 바닥에서는 W가 뛰므로 거기서 나눠 더한다 */
export function layerOf(w: Bent, lo: number, hi: number): { volume: number; area: number } {
  const laid = lay(w.legs);
  if (hi - lo < 1e-9) return { volume: 0, area: Math.max(sheet(w, laid, lo - 1e-3), sheet(w, laid, lo + 1e-3)) * 1e-6 };
  const stops = [lo, hi, ...(w.gaps ?? []).flatMap((g) => (g.deep === undefined ? [] : [g.side === 1 ? Math.max(...w.faces) - g.deep : Math.min(...w.faces) + g.deep]))].filter((s) => s >= lo && s <= hi).sort((a, b) => a - b);
  let volume = 0;
  // 켜 하나 안에서 W는 거의 곧게 변한다: 심프슨 여덟 칸이면 끝자리까지 맞는다
  for (let i = 0; i + 1 < stops.length; i++) {
    const [a, b] = [stops[i]! + 1e-9, stops[i + 1]! - 1e-9];
    if (!(b > a)) continue;
    for (let k = 0; k <= 8; k++) volume += (((b - a) / 24) * (k % 8 ? (k % 2 ? 4 : 2) : 1)) * sheet(w, laid, a + ((b - a) * k) / 8);
  }
  return { volume: volume * 1e-9, area: Math.max(sheet(w, laid, lo + 1e-3), sheet(w, laid, hi - 1e-3)) * 1e-6 };
}

/** 벽의 몸체와 뺄 것들(요소의 좌표) */
export function shapeOf(w: Bent): { items: Item[]; holes: Item[] } {
  const laid = lay(w.legs);
  const [a, b] = w.faces;
  const top = w.high + (w.rise ? 4000 : 0);
  const [one, two] = [offset(w, laid, a), offset(w, laid, b)];
  const holes: Item[] = (w.gaps ?? []).map((g) => {
    const l = laid[g.leg]!;
    const [lo, hi] = [Math.min(a, b), Math.max(a, b)];
    const [s0, s1] = g.deep === undefined ? [lo - 100, hi + 100] : g.side === 1 ? [hi - g.deep, hi + 100] : [lo - 100, lo + g.deep];
    // 원호에서는 홈의 바닥이 벽과 나란하게 부채꼴로 둘 수 없으므로(옆이 나란하다) 다 뚫는 것만 짓는다
    const turn = l.k === 'line' ? l.dir : l.from + Math.sign(l.deg) * (g.at / l.r / RAD) + 90 * Math.sign(l.deg);
    const o = l.k === 'line' ? add(l.p, at(l.dir), g.at) : add(l.c, at(l.from + Math.sign(l.deg) * (g.at / l.r / RAD)), l.r);
    const put = (x: number, s: number): P2 => add(add(o, at(turn), x), left(at(turn)), s);
    return { poly: [put(-g.wide / 2, s0), put(g.wide / 2, s0), put(g.wide / 2, s1), put(-g.wide / 2, s1)], h: g.z[1] - g.z[0], at: [0, 0, g.z[0]] };
  });
  if (w.rise) {
    const at = (y: number): number => w.high + (w.rise! * y) / 1000;
    holes.push({ side: [[-30000, at(-30000)], [30000, at(30000)], [30000, 90000], [-30000, 90000]], long: 80000, at: [-40000, 0, 0] });
  }
  if (w.closed) {
    const l = laid[0]! as Laid & { k: 'arc' };
    const [r0, r1] = [radius(l, a), radius(l, b)].sort((x, y) => y - x) as [number, number];
    return { items: [{ plan: [{ ring: [...l.c, r0] }], inner: [[{ ring: [...l.c, r1] }]], h: top }], holes };
  }
  const [p, q] = [point(one.at(-1)!, one.at(-1)!.b), point(two.at(-1)!, two.at(-1)!.b)];
  const [r, s] = [point(two[0]!, two[0]!.a), point(one[0]!, one[0]!.a)];
  return { items: [{ plan: [...one.map((x) => curveOf(x)), [p, q], ...[...two].reverse().map((x) => curveOf(x, true)), [r, s]], h: top }], holes };
}
/**
 * 두 면의 원호를 저마다 따로 나눈 몸체(68차): 원 하나를 곡선으로 적지 않고 평면 여럿으로 바꿔 내보내는 프로그램의 꼴이다. cuts는 면(0 · 1)과 원호의 각(도)에서 나누는 몫들(0과 1 사이, 커지는 차례),
 * round는 좌표를 반올림하는 mm. 꼭짓점은 모두 참된 원 위에 있다. 온 바퀴면 두 둘레를 따로 적는다
 */
export function facets(w: Bent, cuts: (face: 0 | 1, deg: number) => readonly number[], round = 0): Item[] {
  const laid = lay(w.legs);
  const near = (p: P2): P2 => (round ? (p.map((v) => Math.round(v / round) * round) as P2) : p);
  const [one, two] = ([0, 1] as const).map((face) => {
    const out: P2[] = [];
    for (const r of offset(w, laid, w.faces[face])) {
      const stops = [0, ...(r.l.k === 'line' ? [] : cuts(face, r.b - r.a)), 1];
      for (const f of stops) {
        const p = near(point(r, r.a + (r.b - r.a) * f));
        if (!out.length || Math.hypot(p[0] - out.at(-1)![0], p[1] - out.at(-1)![1]) > 1e-6) out.push(p);
      }
    }
    return out;
  }) as [P2[], P2[]];
  const h = w.high + (w.rise ? 4000 : 0);
  if (!w.closed) return [{ poly: [...one, ...two.reverse()], h }];
  const size = (ring: readonly P2[]): number => Math.abs(twice(ring));
  const [out, inner] = size(one) > size(two) ? [one, two] : [two, one];
  const shut = (ring: P2[]): Curve[] => [[...ring.slice(0, -1), ring[0]!]];
  return [{ plan: shut(out), inner: [shut(inner)], h }];
}
/** 기준선을 곡선들로. chords가 있으면 그 각(도)마다의 점을 이은 짧은 선으로(round는 좌표를 반올림하는 mm) */
export function axisOf(w: Bent, chords = 0, round = 0): Curve[] {
  const runs = lay(w.legs).map((l): Run => ({ l, s: 0, a: 0, b: l.k === 'line' ? l.long : Math.abs(l.deg) }));
  if (!chords) return w.closed ? [{ ring: [...(runs[0]!.l as Laid & { k: 'arc' }).c, (runs[0]!.l as Laid & { k: 'arc' }).r] }] : runs.map((r) => curveOf(r));
  const near = (v: number): number => (round ? Math.round(v / round) * round : v);
  const out: P2[] = [];
  for (const r of runs) {
    const n = r.l.k === 'line' ? 1 : Math.max(4, Math.ceil(r.b / chords));
    for (let k = out.length ? 1 : 0; k <= n; k++) out.push(point(r, (r.b * k) / n).map(near) as P2);
  }
  return [out];
}
/** 몸체의 둘레가 저를 지나지 않는지(100 mm마다의 점으로) */
export function simple(w: Bent): boolean {
  const laid = lay(w.legs);
  const ring: P2[] = [];
  const walk = (runs: Run[]): P2[] =>
    runs.flatMap((r) => {
      if (r.b <= r.a) throw new Error('뒤집힌 토막');
      const n = Math.ceil((r.l.k === 'line' ? r.b - r.a : (r.b - r.a) * RAD * radius(r.l, r.s)) / 150);
      return Array.from({ length: n + 1 }, (_, k) => point(r, r.a + ((r.b - r.a) * k) / n));
    });
  try {
    ring.push(...walk(offset(w, laid, w.faces[0])), ...walk(offset(w, laid, w.faces[1])).reverse());
  } catch {
    return false;
  }
  const side = (a: P2, b: P2, c: P2): number => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const n = ring.length;
  for (let i = 0; i < n; i++)
    for (let j = i + 2; j < n; j++) {
      if (!i && j === n - 1) continue;
      const [a, b, c, d] = [ring[i]!, ring[(i + 1) % n]!, ring[j]!, ring[(j + 1) % n]!];
      if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return false;
    }
  return true;
}

/** 곡선을 y로 뒤집은 것(거울로 놓는 사상 항목) */
const flip = (c: Curve): Curve => (Array.isArray(c) ? c.map(([x, y]): P2 => [x, -y]) : 'ring' in c ? { ring: [c.ring[0], -c.ring[1], c.ring[2]] } : { arc: [c.arc[0], -c.arc[1], c.arc[2], -c.arc[3], -c.arc[4]] });

/**
 * 요소의 넓은 면(m²)과 길이(m, 67차)를 적은 벽에서 바로: 두 면의 넓이 가운데 큰 쪽, 두께의 가운데로 옮긴 선의 길이. 비스듬히 자른 끝은 먼 쪽까지라 두께의 절반 × tan만큼 더 나간다.
 * slack은 원호를 토막으로 나눈 몫만큼 봐주는 비: 곧은 데는 십만분의 일까지 같아야 한다
 */
export function wallTruth(w: Bent): { face: number; long: number; slack: number } {
  const laid = lay(w.legs);
  const [a, b] = [Math.min(...w.faces), Math.max(...w.faces)];
  const arcs = offset(w, laid, (a + b) / 2).map((r) => (r.l.k === 'line' ? [r.b - r.a, 0] : [0, (r.b - r.a) * RAD * (r.l.r - (Math.sign(r.l.deg) * (a + b)) / 2)]) as [number, number]);
  const [line, arc] = [0, 1].map((k) => arcs.reduce((t, x) => t + x[k]!, 0)) as [number, number];
  const over = (w.ends ?? []).reduce((t, [, cut], i) => t + ('long' in (i ? w.legs.at(-1)! : w.legs[0]!) ? ((b - a) / 2) * Math.abs(Math.tan(cut * RAD)) : 0), 0);
  return { face: Math.max(sheet(w, laid, a + 1e-3), sheet(w, laid, b - 1e-3)) / 1e6, long: (line + arc + over) / 1000, slack: 1e-5 + (4e-4 * arc) / (line + arc) };
}

export interface BendCase {
  el: Omit<El, 'g'>;
  /** 벽과 켜: [이름, 두께(mm)]의 적힌 차례 */
  wall: Bent;
  layers: [name: string, thick: number][];
  /** 첫 켜가 시작하는 면이 faces의 어느 쪽인지. 쌓는 쪽을 알 수 없게 적었으면 null */
  first: 0 | 1 | null;
  /** 갈래의 이름들(센 뒤 하나도 나오지 않은 것이 없는지 본다) */
  kinds: string[];
  /** 비워야 하는 것이면 그 갈래 */
  spoil: string | null;
}
const NAMES = ['콘크리트', '단열재', '석고보드', '벽돌', '방습지'];

/** 무작위 벽 하나. spoil이면 형상과 켜·기준선을 어긋나게 적는다 */
export function bendCase(r: () => number, spoil = false): BendCase {
  const int = (lo: number, hi: number, by = 1): number => lo + Math.floor(r() * (Math.floor((hi - lo) / by) + 1)) * by;
  for (;;) {
    const kinds: string[] = [];
    const shape = ['원호 하나', '반 바퀴 넘는 원호', '온 바퀴', 'ㄴ', 'ㄷ', 'Z', '둔각', '예각', '직선에 이은 원호', '원호에 꺾인 직선'][int(0, 9)]!;
    kinds.push(shape);
    const way = r() < 0.5 ? 1 : -1;
    const long = (): number => int(1800, 5000, 10);
    const bend = (): number => int(1500, 9000, 10);
    const turn = way * int(75, 105);
    const legs: Leg[] =
      shape === '원호 하나' ? [{ r: r() < 0.2 ? int(9000, 60000, 100) : bend(), deg: way * int(4, 175) }]
      : shape === '반 바퀴 넘는 원호' ? [{ r: bend(), deg: way * int(185, 320) }]
      : shape === '온 바퀴' ? [{ r: bend(), deg: way * 360 }]
      : shape === 'ㄴ' ? [{ long: long() }, { corner: way * 90, long: long() }]
      : shape === 'ㄷ' ? [{ long: long() }, { corner: turn, long: long() }, { corner: turn, long: long() }]
      : shape === 'Z' ? [{ long: long() }, { corner: turn, long: long() }, { corner: -turn, long: long() }]
      : shape === '둔각' ? [{ long: long() }, { corner: way * int(3, 60), long: long() }]
      : shape === '예각' ? [{ long: long() }, { corner: way * int(110, 135), long: long() }]
      : shape === '직선에 이은 원호' ? [{ long: long() }, { r: bend(), deg: way * int(10, 170) }, { long: long() }]
      : [{ long: long() }, { corner: -way * int(20, 80), r: int(3000, 9000, 10), deg: way * int(25, 100) }];
    const layers = Array.from({ length: int(2, 5) }, (_, i): [string, number] => (r() < 0.12 ? ['방습지', 0] : [NAMES[(i + int(0, 1)) % 4]!, int(10, 150, 5)]));
    if (layers.filter((l) => l[1]).length < 2) layers.push(['콘크리트', 120], ['석고보드', 25]);
    const even = r() < 0.2;
    if (even) layers.push(...layers.slice(0, -1).reverse());
    const total = layers.reduce((s, l) => s + l[1], 0);
    if (total > 420) continue;
    // 첫 켜의 자리(왼쪽이 양)와 쌓는 쪽. 온 원의 기준선이 벽의 가운데면 어느 쪽이 양의 쪽인지 적혀 있지 않은 것이라 비켜 놓는다
    const sense = r() < 0.5 ? 1 : -1;
    const start = [0, shape === '온 바퀴' ? 7 : -sense * Math.round(total / 2), -sense * total, int(-150, 150)][int(0, 3)]!;
    if (shape === '온 바퀴' && Math.abs(start + (sense * total) / 2) < 3) continue;
    kinds.push(sense > 0 ? '왼쪽으로 쌓음' : '오른쪽으로 쌓음', ...(layers.some((l) => !l[1]) ? ['두께 0인 막'] : []));
    const wall: Bent = { legs, faces: [start, start + sense * total], high: int(2200, 3600, 50), ...(shape === '온 바퀴' ? { closed: true } : {}) };
    if (!wall.closed && r() < 0.4) {
      const end = (l: Leg): [number, number] => ('long' in l ? [int(-100, 300, 10), r() < 0.5 ? int(-40, 40) : 0] : [int(0, 250, 10), 0]);
      wall.ends = [end(legs[0]!), end(legs.at(-1)!)];
      kinds.push('끝이 기준선과 다름');
    }
    const gaps: Gap[] = [];
    for (const [i, l] of legs.entries()) {
      if (r() < 0.45) continue;
      const own = 'long' in l ? l.long : l.r * Math.abs(l.deg) * RAD;
      if (own < 3200) continue;
      const [wide, z] = [int(500, 1000, 50), int(0, 900, 100)];
      const niche = 'long' in l && r() < 0.5;
      gaps.push({ leg: i, at: own / 2, wide, z: [z, z + int(600, 1200, 50)], ...(niche ? { deep: int(5, total - 5), side: r() < 0.5 ? 1 : -1 } : {}) });
      kinds.push(niche ? '한쪽만 판 홈' : 'long' in l ? '곧은 데의 문' : '원호의 문');
    }
    if (gaps.length) wall.gaps = gaps;
    // 위를 깎는 쐐기는 30 m까지만 덮는다
    if (r() < 0.15 && !legs.some((l) => 'r' in l && l.r > 9000)) {
      wall.rise = int(-60, 60);
      kinds.push('기운 위');
    }
    if (!simple(wall)) continue;
    // 벽이 멀리 뻗으면 기운 위가 문보다 낮아질 수 있다
    if (wall.rise && Math.abs(wall.rise) * 14 > wall.high - 2150) wall.rise = Math.sign(wall.rise) * 3;

    const { items, holes } = shapeOf(wall);
    const chords = r() < 0.25 && legs.some((l) => 'r' in l && Math.abs(l.deg) > 20) ? int(2, 9) : 0;
    const round = chords && r() < 0.5 ? 1 : 0;
    if (chords) kinds.push(round ? '반올림한 짧은 선 기준선' : '짧은 선 기준선');
    const axis = axisOf(wall, chords, round);
    let first: BendCase['first'] = 0;
    let use: [2, 1 | -1, number] | undefined = [2, sense, start];
    if (!spoil && r() < 0.15) {
      use = undefined;
      first = null;
      kinds.push('쌓는 쪽이 없음');
    }
    const el: Omit<El, 'g'> = {
      items,
      ...(holes.length ? { holes } : {}),
      axis,
      ...(axis.length > 1 && r() < 0.3 ? { loose: true } : {}),
      at: r() < 0.2 ? [int(1e8, 3e8), int(1e8, 3e8), int(0, 9000)] : [int(-20000, 20000), int(-20000, 20000), int(0, 9000)],
      turn: r() < 0.3 ? int(0, 3) * 90 : int(0, 3599) / 10,
      ...(r() < 0.15 ? { tilt: int(-300, 300) / 10 } : {}),
    };
    if (r() < 0.2 && 'plan' in items[0]!) {
      // 거울에 비춘 사상 항목: 정의는 뒤집어 적는다
      const it = items[0];
      el.items = [{ ...it, plan: it.plan.map(flip), ...(it.inner ? { inner: it.inner.map((x) => x.map(flip)) } : {}) }];
      el.map = { mirror: true };
      kinds.push('거울');
    }
    const out: BendCase = { el, wall, layers, first, kinds, spoil: null };
    if (!spoil) {
      el.mat = { layers, ...(use ? { use } : {}) };
      return out;
    }
    const how = ['켜의 합이 1 mm 다름', '켜의 합이 5 mm 다름', '자리가 어긋남', '기준선의 반지름이나 각이 다름', '한쪽 면의 가운데가 다름', '토막마다 두께가 다름', '기준선이 없음'][int(0, 6)]!;
    out.spoil = how;
    const only = legs[0]!;
    if (how.startsWith('켜의 합')) {
      const by = (how.includes('1 mm') ? 1 : 5) * (r() < 0.5 ? 1 : -1);
      const big = layers.reduce((a, l) => (l[1] > a[1] ? l : a));
      big[1] += by;
      out.layers = layers;
    } else if (how === '자리가 어긋남') {
      use![2] += (r() < 0.5 ? 1 : -1) * int(4, 90);
      out.first = null;
      // 온 원은 양의 쪽이 적혀 있지 않아 거울 자리도 맞는 자리다
      if (shape === '온 바퀴' && Math.abs(use![2] + start + sense * total) < 2) continue;
    } else if (how === '기준선의 반지름이나 각이 다름') {
      const other = legs.map((l, i): Leg => ('r' in l ? { ...l, r: l.r * (r() < 0.5 ? 1.02 : 0.97) } : i ? { ...l, corner: (l.corner ?? 0) + (r() < 0.5 ? 3 : -3) } : l));
      if (shape === '온 바퀴') continue;
      el.axis = axisOf({ ...wall, legs: other });
    } else if (how === '한쪽 면의 가운데가 다름') {
      if (!('r' in only) || Math.abs(only.deg) < 40 || wall.closed || wall.ends) continue;
      // 바깥 면을 다른 원으로: 한끝은 맞고 다른 끝으로 갈수록 두꺼워진다
      const laid = lay(legs);
      const [a, b] = [offset(wall, laid, wall.faces[0])[0]!, offset(wall, laid, wall.faces[1])[0]!];
      const [p0, pm, p1] = [point(b, b.a), point(b, b.b / 2), add(point(b, b.b), left(at((laid[0] as Laid & { k: 'arc' }).from + only.deg + 90)), sense * int(20, 80))];
      const ring = through(p0, pm, p1);
      el.items = [{ plan: [curveOf(a), [point(a, a.b), p1], { arc: [...ring.c, ring.r, ring.at(p1, only.deg), ring.at(p0, only.deg, true)] }, [p0, point(a, a.a)]], h: wall.high }];
      delete el.map;
      delete el.holes;
    } else if (how === '토막마다 두께가 다름') {
      if (shape !== 'ㄴ' || wall.ends || wall.gaps || wall.rise) continue;
      const [l0, l1] = legs as [{ long: number }, { long: number }];
      const [a, b] = wall.faces;
      const more = sense * int(20, 80);
      const c = way;
      // 둘째 다리의 둘째 면만 더 두껍다
      el.items = [{ poly: [[0, a], [l0.long - c * a, a], [l0.long - c * a, c * l1.long], [l0.long - c * (b + more), c * l1.long], [l0.long - c * (b + more), b], [0, b]], h: wall.high }];
      delete el.map;
    } else delete el.axis;
    el.mat = { layers: out.layers, use };
    return out;
  }
}
/** 세 점을 지나는 원 */
function through(a: P2, b: P2, c: P2): { c: P2; r: number; at(p: P2, deg: number, end?: boolean): number } {
  const [bx, by, cx, cy] = [b[0] - a[0], b[1] - a[1], c[0] - a[0], c[1] - a[1]];
  const d = 2 * (bx * cy - by * cx);
  const o: P2 = [a[0] + (cy * (bx * bx + by * by) - by * (cx * cx + cy * cy)) / d, a[1] + (bx * (cx * cx + cy * cy) - cx * (bx * bx + by * by)) / d];
  const ang = (p: P2): number => Math.atan2(p[1] - o[1], p[0] - o[0]) / RAD;
  return {
    c: o,
    r: Math.hypot(a[0] - o[0], a[1] - o[1]),
    // 돌아오는 쪽으로 간다: 끝 각은 시작 각에서 도는 쪽의 거꾸로
    at: (p, deg, end) => {
      if (!end) return ang(p);
      const from = ang(c);
      let t = ang(p) - from;
      t -= 360 * Math.round(t / 360);
      if (t * deg > 0) t -= 360 * Math.sign(deg);
      return from + t;
    },
  };
}

/** 재질마다의 답: first째 면에서 쌓았을 때 */
export function answer(c: BendCase, first: 0 | 1): Map<string, { volume: number; area: number; thick: number }> {
  const [a, b] = c.wall.faces;
  const [from, way] = first ? [b, Math.sign(a - b)] : [a, Math.sign(b - a)];
  const out = new Map<string, { volume: number; area: number; thick: number }>();
  let s = from;
  for (const [name, thick] of c.layers) {
    const [lo, hi] = [Math.min(s, s + way * thick), Math.max(s, s + way * thick)];
    const x = layerOf(c.wall, lo, hi);
    const old = out.get(name) ?? { volume: 0, area: 0, thick: 0 };
    out.set(name, { volume: old.volume + x.volume, area: old.area + x.area, thick: old.thick + thick });
    s += way * thick;
  }
  return out;
}
/**
 * 앱의 답을 그 벽의 답과 견준다. 맞으면 null. 형상의 원호는 128토막으로 나눠 부피가 0.04%까지 작고, 꺾인 귀에서 만나는 원호는 두 면의 토막 수가 달라 얇은 벽에서 0.3%까지 어긋난다(나누기 전의 부피도 그렇다).
 * 그래서 전체는 그만큼 보고, 재질마다의 몫은 전체에 대한 비로 더 좁게 본다
 */
export function differs(c: BendCase, got: { name: string; volume: number; area?: number; thickness?: number }[], tol = 3e-4): string | null {
  const says = (first: 0 | 1): string | null => {
    const want = answer(c, first);
    if (got.length !== want.size) return `재질 ${got.length} ≠ ${want.size}`;
    const [is, whole] = [got.reduce((t, x) => t + x.volume, 0), [...want.values()].reduce((t, x) => t + x.volume, 0)];
    if (Math.abs(is / whole - 1) > (c.kinds.includes('원호에 꺾인 직선') ? 4e-3 : 5e-4)) return `전체 ${is} ≠ ${whole}`;
    for (const g of got) {
      const w = want.get(g.name);
      if (!w) return `없는 재질 ${g.name}`;
      // 홈이 켜 하나를 거의 다 파면 남은 것이 작아 요소의 부피에 대해 본다
      if (Math.abs((g.volume * whole) / is - w.volume) > tol * Math.max(w.volume, whole / 20)) return `${g.name} 부피 ${g.volume} ≠ ${w.volume}`;
      if (g.area !== undefined && Math.abs(g.area - w.area) > 3e-4 * w.area) return `${g.name} 넓이 ${g.area} ≠ ${w.area}`;
      if (Math.abs((g.thickness ?? NaN) - w.thick) > 1e-5 * w.thick) return `${g.name} 두께 ${g.thickness} ≠ ${w.thick}`;
    }
    return null;
  };
  // 쌓는 쪽을 알 수 없으면 어느 쪽에서 쌓아도 맞아야 한다
  return c.first !== null ? says(c.first) : (says(0) ?? says(1));
}

// ───────────────────────── 겹친 곳 ─────────────────────────

const RINGS = 2000;
/** 왼쪽으로 lo부터 hi까지 놓인 켜의 평면 꼴을 볼록한 네모들로. 원호는 참된 원의 점들을 잘게 이은 것이다 */
export function strips(w: Bent, lo: number, hi: number): P2[][] {
  const laid = lay(w.legs);
  const [one, two] = [offset(w, laid, lo), offset(w, laid, hi)];
  return one.flatMap((p, i) => {
    const q = two[i]!;
    const n = p.l.k === 'line' ? 1 : RINGS;
    return Array.from({ length: n }, (_, k) => [point(p, p.a + ((p.b - p.a) * k) / n), point(p, p.a + ((p.b - p.a) * (k + 1)) / n), point(q, q.a + ((q.b - q.a) * (k + 1)) / n), point(q, q.a + ((q.b - q.a) * k) / n)]);
  });
}
const twice = (ring: readonly P2[]): number => ring.reduce((s, [x, y], i) => s + x * ring[(i + 1) % ring.length]![1] - ring[(i + 1) % ring.length]![0] * y, 0);
/** 볼록한 두 다각형이 겹친 넓이 */
export function shared(a: readonly P2[], b: readonly P2[]): number {
  let out = [...a];
  const way = Math.sign(twice(b));
  for (const [i, p] of b.entries()) {
    const q = b[(i + 1) % b.length]!;
    const d = out.map(([x, y]) => way * ((q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0])));
    out = out.flatMap((v, k): P2[] => {
      const [n, e, f] = [out[(k + 1) % out.length]!, d[k]!, d[(k + 1) % out.length]!];
      const cut: P2[] = e >= 0 !== f >= 0 ? [[v[0] + ((n[0] - v[0]) * e) / (e - f), v[1] + ((n[1] - v[1]) * e) / (e - f)]] : [];
      return e >= 0 ? [v, ...cut] : cut;
    });
  }
  return Math.abs(twice(out)) / 2;
}
/** 벽의 길을 따라 leg의 시작에서 u만큼 간 데의 점과 왼쪽 방향(요소의 좌표) */
export function spotOn(w: Bent, leg: number, u: number): { p: P2; left: P2 } {
  const l = lay(w.legs)[leg]!;
  if (l.k === 'line') return { p: add(l.p, at(l.dir), u), left: left(at(l.dir)) };
  const way = Math.sign(l.deg);
  const dir = at(l.from + way * (u / l.r / RAD));
  return { p: add(l.c, dir, l.r), left: [-way * dir[0], -way * dir[1]] };
}
/** 굽거나 꺾인 벽 하나와 그것을 지나는 각재 넷. 문과 기운 위는 없고, want는 각재마다 벽의 켜(두께가 있는 것, 적힌 차례)와 겹친 부피(m³)다. tol은 봐줄 만큼(m³) */
export interface BendScene {
  c: BendCase;
  els: Omit<El, 'g'>[];
  want: { kind: string; tol: number; list: { name: string; thick: number; volume: number }[] }[];
}
export function bendScene(r: () => number): BendScene {
  const int = (lo: number, hi: number): number => lo + Math.floor(r() * (hi - lo + 1));
  for (;;) {
    const c = bendCase(r);
    const { wall: w, layers } = c;
    if (c.first === null || w.rise || w.gaps) continue;
    delete c.el.tilt;
    const [a, b] = [Math.min(...w.faces), Math.max(...w.faces)];
    const own = strips(w, a, b);
    // 앱은 원호를 128토막으로 나눈다: 켜의 경계가 반지름의 0.03%까지 안으로 든다
    const sag = Math.max(0, ...w.legs.map((l) => ('r' in l ? l.r * 3.1e-4 : 0)));
    const out: BendScene = { c, els: [{ cls: 'IFCWALL', ...c.el, mat: c.el.mat! }], want: [] };
    for (const way of ['다 지남', '켜 속에서 끝남', '속에 묻힘', '귀나 끝'] as const) {
      const leg = int(0, w.legs.length - 1);
      const l = w.legs[leg]!;
      const long = 'long' in l ? l.long : l.r * Math.abs(l.deg) * RAD;
      const { p, left: n } = spotOn(w, leg, way === '귀나 끝' ? (r() < 0.5 ? 0 : long) : long * (0.1 + 0.8 * r()));
      const wide = int(40, 500);
      const [s0, s1] = way === '속에 묻힘' ? [a + (b - a) * 0.1, a + (b - a) * (0.3 + 0.6 * r())] : [a - 200, way === '켜 속에서 끝남' ? a + (b - a) * (0.2 + 0.7 * r()) : b + 200];
      const lean = r() < 0.4 ? int(-50, 50) * RAD : 0;
      const m = (s0 + s1) / 2;
      const ring = ([[-wide / 2, s0], [wide / 2, s0], [wide / 2, s1], [-wide / 2, s1]] as P2[]).map(([x, s]): P2 => add(add(p, [n[1], -n[0]], x * Math.cos(lean) - (s - m) * Math.sin(lean)), n, m + x * Math.sin(lean) + (s - m) * Math.cos(lean)));
      const z0 = int(-300, w.high - 800);
      const tall = int(100, 700);
      const high = Math.max(0, Math.min(w.high, z0 + tall) - Math.max(0, z0)) * 1e-9;
      out.els.push({ cls: 'IFCBUILDINGELEMENTPROXY', items: [{ poly: ring, h: tall, at: [0, 0, z0] }], at: c.el.at!, turn: c.el.turn! });
      const near = own.map((q) => shared(q, ring) > 0);
      let s = w.faces[0];
      const list = layers.flatMap(([name, thick]) => {
        const lo = s;
        s += Math.sign(w.faces[1] - w.faces[0]) * thick;
        return thick ? [{ name, thick, volume: strips(w, lo, s).reduce((t, q, i) => t + (near[i] || near[i - 1] || near[i + 1] ? shared(q, ring) : 0), 0) * high }] : [];
      });
      out.want.push({ kind: way + (lean ? ' · 비스듬히' : ''), tol: 2e-6 + (sag + 0.01) * (wide + s1 - s0) * high, list });
    }
    return out;
  }
}
/** 겹친 켜들(파일의 켜의 차례)을 답과 견준다. 맞으면 null */
export function lapDiffers(want: BendScene['want'][0], volume: number, side: readonly { name: string; thick?: number; volume: number }[]): string | null {
  const { tol, list } = want;
  const all = list.reduce((s, l) => s + l.volume, 0);
  if (Math.abs(side.reduce((s, l) => s + l.volume, 0) - volume) > 1e-9) return `켜의 합이 짝의 부피 ${volume}과 다름`;
  if (Math.abs(volume - all) > tol) return `짝 ${volume} ≠ ${all}`;
  let k = 0;
  for (const l of list) {
    const got = side[k];
    const same = got && got.name === l.name && Math.abs(got.thick! * 1000 - l.thick) < 1e-2;
    if (same && Math.abs(got.volume - l.volume) <= tol) k++;
    else if (l.volume > tol) return `${l.name} ${l.thick}: ${same ? got.volume : '없음'} ≠ ${l.volume}`;
  }
  const more = side.slice(k).find((x) => x.volume > tol);
  return more ? `${more.name}이 더 있음` : null;
}
