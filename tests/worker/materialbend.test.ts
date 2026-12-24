/**
 * 굽거나 꺾인 벽을 재질마다 나눈 물량(66차) — 진짜 모델 워커로. 답은 손셈이다: 원호 벽의 켜는 부채꼴 고리(각 ÷ 2 × (큰 반지름² − 작은 반지름²) × 높이), 꺾인 벽의 켜는 기준선을 옮긴 다각형의 넓이 × 높이.
 * 앱은 원 한 바퀴를 128토막으로 나누므로 원호는 0.04%까지 작다. 비워야 하는 꼴이 값을 내지 않는지도 함께 본다
 */
import { describe, expect, it } from 'vitest';
import type { MaterialSplit, ShapeQuantity } from '../../src/contracts';
import { CUT_WHY } from '../../src/app/layersplit';
import { WHY } from '../../src/app/solidgauge';
import { bendCase, differs, wallTruth, type BendCase } from './bendcases';
import { random } from './layercases';
import { guid, measured, opened, solidIfc, type Curve, type El, type Mat } from './solidifc';

const { thick, side, path } = CUT_WHY;
const said = (s: MaterialSplit | undefined): (string | number | undefined)[][] | string => (!s ? '없음' : (s.shares?.map((x) => [x.name, x.volume, x.area, x.thickness]) ?? s.reason!));
const volume = (q: ShapeQuantity): number => q.values.find((v) => v.key === 'volume')!.value!;

type P2 = [number, number];
type Layers = [string, number][];
const THREE: Layers = [['콘크리트', 100], ['단열재', 50], ['벽돌', 90]];
const TWO: Layers = [['콘크리트', 150], ['단열재', 50]];
const use = (layers: Layers, sense: 1 | -1 = 1, offset = 0): Mat => ({ layers, use: [2, sense, offset] });

/** 원점에서 +x로 떠나는 원호 벽: 기준선의 반지름 r, 도는 각(도 — 음수면 오른쪽으로), 기준선에서 왼쪽으로 잰 두 면 */
const arcAt = (r: number, deg: number, s: number, back = false): Curve => {
  const way = Math.sign(deg);
  const [from, to] = [-90 * way, -90 * way + deg];
  return { arc: [0, r * way, r - way * s, back ? to : from, back ? from : to] };
};
const spot = (r: number, deg: number, s: number, at: number): P2 => {
  const way = Math.sign(deg);
  const a = ((-90 * way + at) * Math.PI) / 180;
  return [(r - way * s) * Math.cos(a), r * way + (r - way * s) * Math.sin(a)];
};
const band = (r: number, deg: number, a: number, b: number): Curve[] => [arcAt(r, deg, a), [spot(r, deg, a, deg), spot(r, deg, b, deg)], arcAt(r, deg, b, true), [spot(r, deg, b, 0), spot(r, deg, a, 0)]];
const curved = (r: number, deg: number, a: number, b: number, h = 2400): Pick<El, 'items' | 'axis'> => ({ items: [{ plan: band(r, deg, a, b), h }], axis: [arcAt(r, deg, 0)] });
/** 부채꼴 고리: [부피 m³, 넓은 면 m²] */
const ring = (deg: number, a: number, b: number, h = 2.4): [number, number] => {
  const t = (Math.abs(deg) * Math.PI) / 180;
  return [(t / 2) * Math.abs(b * b - a * a) * h, t * Math.max(a, b) * h];
};

/** x = 0에서 꺾여 만나는 두 원호(반지름 r, 가운데 (±1000, 0)). back이면 거꾸로 간다 */
const kink = (r: number, back = false): Curve[] => {
  const t = (Math.acos(1000 / r) * 180) / Math.PI;
  const [one, two]: Curve[] = back ? [{ arc: [1000, 0, r, 20, 180 - t] }, { arc: [-1000, 0, r, t, 160] }] : [{ arc: [-1000, 0, r, 160, t] }, { arc: [1000, 0, r, 180 - t, 20] }];
  return [one!, two!];
};
const tip = (r: number, side: 1 | -1): P2 => [side * (1000 + r * Math.cos(Math.PI / 9)), r * Math.sin(Math.PI / 9)];
/** 반지름 r인 사분원을 10°마다의 점으로(가운데 (0, 5000)) */
const facets = (r: number): P2[] => Array.from({ length: 10 }, (_, k) => spot(5000, 90, 5000 - r, k * 10));
const chorded = (a: number, b: number): [number, number] => [(9 / 2) * Math.sin(Math.PI / 18) * (b * b - a * a) * 2.4, 18 * Math.sin(Math.PI / 36) * b * 2.4];
/** 1 m씩 가며 왼쪽 35°, 오른쪽 34.9°로 번갈아 꺾는 지그재그 벽(토막 n개, 두께 200)과, 왼쪽 a부터 b까지 든 켜의 [부피, 넓은 면] */
const zigzag = (n: number): { el: Pick<El, 'items' | 'line'>; strip: (a: number, b: number) => [number, number] } => {
  const deg = Array.from({ length: n }, (_, k) => Math.ceil(k / 2) * 35 - Math.floor(k / 2) * 34.9);
  const way = deg.map((d): P2 => [Math.cos((d * Math.PI) / 180), Math.sin((d * Math.PI) / 180)]);
  const line: P2[] = [[0, 0]];
  for (const [x, y] of way) line.push([line.at(-1)![0] + 1000 * x, line.at(-1)![1] + 1000 * y]);
  // 왼쪽으로 s만큼 옮긴 선: 귀에서는 두 법선의 합 쪽으로 s ÷ (1 + 두 법선의 곱)
  const moved = (s: number): P2[] => line.map(([x, y], k) => {
    const [a, b] = [way[Math.max(0, k - 1)]!, way[Math.min(n - 1, k)]!];
    const f = s / (1 + a[0] * b[0] + a[1] * b[1]);
    return [x - f * (a[1] + b[1]), y + f * (a[0] + b[0])];
  });
  // 귀마다 왼쪽으로 꺾인 만큼 안쪽이 짧다: 길이 = n − 떨어진 길이 × 2 × Σ tan(꺾인 각 ÷ 2)
  const tans = deg.slice(1).reduce((t, d, k) => t + 2 * Math.tan(((d - deg[k]!) * Math.PI) / 360), 0);
  const long = (s: number): number => n - (s / 1000) * tans;
  return { el: { items: [{ poly: [...moved(0), ...moved(200).reverse()], h: 2400 }], line }, strip: (a, b) => [(((long(a) + long(b)) / 2) * (b - a) * 2.4) / 1000, Math.max(long(a), long(b)) * 2.4] };
};
const ZIG = zigzag(500);
const L_LINE: P2[] = [[0, 0], [3000, 0], [3000, 2000]];
const L_WALL: P2[] = [[0, 0], [3000, 0], [3000, 2000], [2800, 2000], [2800, 200], [0, 200]];
/** 안으로 켜를 쌓는 닫힌 벽들(리드 검토): 바깥 둘레가 plan(0)이고 안으로 d만큼 들어간 둘레가 plan(d)인 두께 200의 벽. 켜의 부피는 두 둘레의 넓이의 차 × 높이, 넓은 면은 바깥 둘레 × 높이 */
const shut = (plan: (d: number) => Curve[], area: (d: number) => number, long: (d: number) => number, axis: Curve[]): [Omit<El, 'g'>, [string, number, number, number][]] => [
  { items: [{ plan: plan(0), inner: [plan(200)], h: 2400 }], axis, mat: use(TWO) },
  [['콘크리트', (area(0) - area(150)) * 2.4, long(0) * 2.4, 150], ['단열재', (area(150) - area(200)) * 2.4, long(150) * 2.4, 50]],
];
const BOX = [(d: number): Curve[] => [[[d, d], [5000 - d, d], [5000 - d, 4000 - d], [d, 4000 - d], [d, d]]], (d: number): number => (5 - d / 500) * (4 - d / 500), (d: number): number => 18 - d / 125] as const;
// 직각 세모: 안으로 d 들어가면 두 변이 d(2 + √2)만큼 짧다
const TRI_LEG = (d: number): number => 6 - (d / 1000) * (2 + Math.SQRT2);
const TRI = [(d: number): Curve[] => [[[d, d], [d + 1000 * TRI_LEG(d), d], [d, d + 1000 * TRI_LEG(d)], [d, d]]], (d: number): number => TRI_LEG(d) ** 2 / 2, (d: number): number => TRI_LEG(d) * (2 + Math.SQRT2)] as const;
// 곧은 변 4 m 둘과 반지름 1.5 m인 반원 둘
const PILL = [
  (d: number): Curve[] => [[[0, d], [4000, d]], { arc: [4000, 1500, 1500 - d, -90, 90] }, [[4000, 3000 - d], [0, 3000 - d]], { arc: [0, 1500, 1500 - d, 90, 270] }],
  (d: number): number => 8 * (1.5 - d / 1000) + Math.PI * (1.5 - d / 1000) ** 2,
  (d: number): number => 8 + 2 * Math.PI * (1.5 - d / 1000),
] as const;

/** 두 면을 따로 나눈 사분원 벽(바깥 반지름 5 m, 안 4.8 m): 모서리는 저마다 참된 원 위에 있다 */
const twoCuts = (a: number, b: number): P2[] => [...Array.from({ length: a + 1 }, (_, k) => spot(5000, 90, 0, (k * 90) / a)), ...Array.from({ length: b + 1 }, (_, k) => spot(5000, 90, 200, 90 - (k * 90) / b))];
/** 그 벽에서 두께의 f부터 g까지 든 켜의 [부피, 넓은 면]: 어느 면이든 모서리가 놓인 각마다 가운데에서 잘라 사다리꼴로 더한다 */
const twoStrip = (a: number, b: number, f: number, g: number): [number, number] => {
  const at = [...new Set([...Array.from({ length: a + 1 }, (_, k) => (k * 90) / a), ...Array.from({ length: b + 1 }, (_, k) => (k * 90) / b)])].sort((x, y) => x - y);
  // 가운데에서 각 t(도) 쪽으로 n토막 다각형의 변까지
  const out = (r: number, n: number, t: number): number => (r * Math.cos(Math.PI / 4 / n)) / Math.cos((((t % (90 / n)) - 45 / n) * Math.PI) / 180);
  const line = (x: number): P2[] => at.map((t) => {
    const [p, q] = [out(5, a, t), out(4.8, b, t)];
    const r = p + (q - p) * x;
    return [r * Math.cos((t * Math.PI) / 180), r * Math.sin((t * Math.PI) / 180)];
  });
  const [p, q] = [line(f), line(g)];
  const long = (l: P2[]): number => l.slice(1).reduce((t, [x, y], k) => t + Math.hypot(x - l[k]![0], y - l[k]![1]), 0);
  const cut = at.slice(1).reduce((t, _, k) => t + ground([p[k]!, p[k + 1]!, q[k + 1]!, q[k]!]), 0);
  return [cut * 2.4, Math.max(long(p), long(q)) * 2.4];
};
/** 다각형의 넓이 */
const ground = (p: P2[]): number => Math.abs(p.reduce((t, [x, y], k) => t + x * p[(k + 1) % p.length]![1] - y * p[(k + 1) % p.length]![0], 0)) / 2;
/** 곧은 4 m에서 왼쪽으로 1° 꺾여 반지름 5 m로 60° 도는 두께 200의 벽. 바깥 원호는 3.75°, 안쪽은 5°마다 나누고 곧은 바깥 면의 가운데에도 점이 있다 */
const JOIN = ((): { poly: P2[]; axis: Curve[]; strip: (a: number, b: number) => [number, number] } => {
  const [k, tan] = [Math.PI / 180, Math.tan(Math.PI / 360)];
  const c: P2 = [4000 - 5000 * Math.sin(k), 5000 * Math.cos(k)];
  const on = (r: number, t: number): P2 => [c[0] + r * Math.sin(t * k), c[1] - r * Math.cos(t * k)];
  const poly: P2[] = [[0, 0], [1700, 0], [4000, 0], ...Array.from({ length: 16 }, (_, i) => on(5000, 1 + (i + 1) * 3.75)), ...Array.from({ length: 12 }, (_, i) => on(4800, 61 - i * 5)), [4000 - 200 * tan, 200], [0, 200]];
  // 참된 원에서 왼쪽 a부터 b까지(m)의 바닥 넓이와 긴 쪽 길이. 귀에서 두 다리가 왼쪽으로 떨어진 만큼 × tan 0.5°씩 짧다
  const long = (s: number): number => 4 + (Math.PI / 3) * (5 - s) - 2 * s * tan;
  const strip = (a: number, b: number): [number, number] => [((long(a) + long(b)) / 2) * (b - a), long(a)];
  return { poly, axis: [[[0, 0], [4000, 0]], { arc: [c[0], c[1], 5000, -89, -29] }], strip };
})();
/** 문턱 높이의 창 하나(폭 900, 높이 1200)가 곧은 데를 지나는 그 벽의 켜: 부피는 몸체의 바닥 넓이를 참된 켜의 비로 나눠 창을 뺀 것 */
const joined = (a: number, b: number): [number, number] => [((ground(JOIN.poly) / 1e6) * JOIN.strip(a, b)[0] * 2.4) / JOIN.strip(0, 0.2)[0] - 0.9 * 1.2 * (b - a), JOIN.strip(a, b)[1] * 2.4 - 0.9 * 1.2];
/** 1° 꺾인 5 m와 1 m의 벽: 둘째 다리의 안쪽 끝이 1 mm 두꺼워진다 */
const TAPER: P2[] = ((): P2[] => {
  const [c, s] = [Math.cos(Math.PI / 180), Math.sin(Math.PI / 180)];
  return [[0, 0], [2100, 0], [5000, 0], [5000 + 1000 * c, 1000 * s], [5000 + 1000 * c - 201 * s, 1000 * s + 201 * c], [5000 - 200 * Math.tan(Math.PI / 360), 200], [900, 200], [0, 200]];
})();
const SANDWICH: Layers = [['석고보드', 25], ['단열재', 150], ['석고보드', 25]];
/** 꺾여 만나는 두 원호(kink)의 켜: 저마다 가운데에서 1 m 떨어진 선까지의 부채꼴과 세모의 차 */
const kinked = (a: number, b: number): [number, number] => {
  const [half, end] = [(r: number): number => Math.acos(1 / r), (160 * Math.PI) / 180];
  const inside = (r: number): number => (r * r * (end - half(r))) / 2 + (r * Math.sin(half(r))) / 2;
  return [2 * (inside(b) - inside(a)) * 2.4, 2 * b * (end - half(b)) * 2.4];
};

describe('walls with a bent axis (hand-worked, mm model)', () => {
  type Row = [name: string, el: Omit<El, 'g'>, want: [string, number, number?, number?][] | string, slack?: number];
  const rows: Row[] = [
    // 왼쪽(안쪽)으로 쌓는다: 반지름 5 → 4.9 → 4.85 → 4.76
    ['반지름 5 m, 90°, 안쪽으로 쌓음', { ...curved(5000, 90, 0, 240), mat: use(THREE) }, [['콘크리트', ...ring(90, 4.9, 5), 100], ['단열재', ...ring(90, 4.85, 4.9), 50], ['벽돌', ...ring(90, 4.76, 4.85), 90]]],
    ['반지름 5 m, 90°, 바깥쪽으로 쌓음', { ...curved(5000, 90, -240, 0), mat: use(THREE, -1) }, [['콘크리트', ...ring(90, 5, 5.1), 100], ['단열재', ...ring(90, 5.1, 5.15), 50], ['벽돌', ...ring(90, 5.15, 5.24), 90]]],
    ['오른쪽으로 도는 벽, 기준선이 가운데', { ...curved(5000, -60, -120, 120), at: [3e5, 1e5, 0], turn: 33, mat: use(THREE, 1, -120) }, [['콘크리트', ...ring(60, 4.88, 4.98), 100], ['단열재', ...ring(60, 4.98, 5.03), 50], ['벽돌', ...ring(60, 5.03, 5.12), 90]]],
    ['반 바퀴를 넘는 벽', { ...curved(3000, 250, 0, 200), mat: use(TWO) }, [['콘크리트', ...ring(250, 2.85, 3), 150], ['단열재', ...ring(250, 2.8, 2.85), 50]]],
    ['온 바퀴 도는 탑', { items: [{ plan: [{ ring: [0, 3000, 3000] }], inner: [[{ ring: [0, 3000, 2800] }]], h: 2400 }], axis: [{ ring: [0, 3000, 3000] }], mat: use(TWO, 1) }, [['콘크리트', ...ring(360, 2.85, 3), 150], ['단열재', ...ring(360, 2.8, 2.85), 50]]],
    // 기준선의 직각 귀: 바깥 켜 150의 두 다리와 안 켜 50의 두 다리
    ['ㄴ자 벽', { items: [{ poly: L_WALL, h: 2400 }], line: L_LINE, mat: use(TWO) }, [['콘크리트', (3 * 0.15 + 1.85 * 0.15) * 2.4, 5 * 2.4, 150], ['단열재', (2.85 * 0.05 + 1.8 * 0.05) * 2.4, (2.85 + 1.85) * 2.4, 50]]],
    // 귀에 걸친 500 × 500 × 1000 구멍: 바깥 켜에서 (500 + 350) × 150, 안 켜에서 (350 + 300) × 50을 뺀다
    ['ㄴ자 벽의 귀에 뚫린 구멍', { items: [{ poly: L_WALL, h: 2400 }], holes: [{ poly: [[2500, -50], [3050, -50], [3050, 500], [2500, 500]], h: 1000, at: [0, 0, 500] }], line: L_LINE, mat: use(TWO) }, [['콘크리트', 4.85 * 0.15 * 2.4 - 0.85 * 0.15, 5 * 2.4 - 1, 150], ['단열재', 4.65 * 0.05 * 2.4 - 0.65 * 0.05, 4.7 * 2.4 - 0.7, 50]]],
    ['굽은 벽의 방습지', { ...curved(5000, 90, 0, 200), mat: use([['콘크리트', 150], ['방습지', 0], ['단열재', 50]]) }, [['콘크리트', ...ring(90, 4.85, 5), 150], ['방습지', 0, (Math.PI / 2) * 4.85 * 2.4, 0], ['단열재', ...ring(90, 4.8, 4.85), 50]]],
    // 기준선을 5°마다의 점으로, 1 mm로 반올림해 적었다
    ['짧은 선으로 적은 원호 기준선', { ...curved(5000, 90, 0, 200), axis: [Array.from({ length: 19 }, (_, k) => spot(5000, 90, 0, k * 5).map(Math.round) as P2)], mat: use(TWO) }, [['콘크리트', ...ring(90, 4.85, 5), 150], ['단열재', ...ring(90, 4.8, 4.85), 50]]],
    // 몸체를 10°마다의 평면으로 적었다: 켜는 꼭짓점이 참된 원에 놓인 다각형이라 넓이가 9 × sin 10° ÷ 2 × (큰 반지름² − 작은 반지름²)
    ['10°마다의 평면으로 적은 굽은 벽', { ...curved(5000, 90, 0, 200), items: [{ poly: [...facets(5000), ...facets(4800).reverse()], h: 2400 }], mat: use(TWO) }, [['콘크리트', ...chorded(4.85, 5), 150], ['단열재', ...chorded(4.8, 4.85), 50]]],
    // 사상 항목의 배율은 몸체에만 걸린다. 켜와 기준선은 그대로다
    ['배율 2인 사상 항목으로 적은 굽은 벽', { items: [{ plan: band(2500, 90, 0, 100), h: 1200 }], map: { scale: 2 }, axis: [arcAt(5000, 90, 0)], mat: use(TWO) }, [['콘크리트', ...ring(90, 4.85, 5), 150], ['단열재', ...ring(90, 4.8, 4.85), 50]]],
    ['ㄴ자 벽의 한 다리가 갈수록 얇아짐', { items: [{ poly: [[0, 0], [3000, 0], [3000, 2000], [2850, 2000], [2800, 200], [0, 200]], h: 2400 }], line: L_LINE, mat: use(TWO) }, path],
    ['토막이 500개인 지그재그 벽', { ...ZIG.el, mat: use(TWO) }, [['콘크리트', ...ZIG.strip(0, 150), 150], ['단열재', ...ZIG.strip(150, 200), 50]]],
    ['네 변이 닫힌 벽', ...shut(...BOX, BOX[0](0))],
    // 닫힌 기준선이 변이나 원호의 가운데에서 시작한다: 이음매를 넘어 하나로 본다
    ['네 변이 닫힌 벽, 변의 가운데에서 시작', ...shut(...BOX, [[[2000, 0], [5000, 0], [5000, 4000], [0, 4000], [0, 0], [2000, 0]]])],
    ['세모로 닫힌 벽, 변의 가운데에서 시작', ...shut(...TRI, [[[3000, 0], [6000, 0], [0, 6000], [0, 0], [3000, 0]]])],
    ['경기장꼴 벽, 원호의 가운데에서 시작', ...shut(...PILL, [{ arc: [4000, 1500, 1500, 20, 90] }, ...PILL[0](0).slice(2), PILL[0](0)[0]!, { arc: [4000, 1500, 1500, -90, 20] }])],
    // 두 원호가 만나는 점까지를 따로 토막 내어 몸체부터 0.06% 작다
    ['꺾여 만나는 두 원호', { items: [{ plan: [...kink(5000), [tip(5000, 1), tip(4800, 1)], ...kink(4800, true), [tip(4800, -1), tip(5000, -1)]], h: 2400 }], axis: kink(5000), mat: use(TWO, -1) }, [['콘크리트', ...kinked(4.85, 5), 150], ['단열재', ...kinked(4.8, 4.85), 50]], 8e-4],
    ['ㄴ자 벽인데 기준선은 곧음', { items: [{ poly: L_WALL, h: 2400 }], line: [[0, 0], [3000, 0]], mat: use(TWO) }, side],
    ['ㄴ자 벽인데 기준선이 다른 쪽으로 꺾임', { items: [{ poly: L_WALL, h: 2400 }], line: [[0, 0], [3000, 0], [3000, -2000]], mat: use(TWO) }, path],
    ['ㄴ자 벽의 한 다리만 50 mm 두꺼움', { items: [{ poly: [[0, 0], [3000, 0], [3000, 2000], [2750, 2000], [2750, 200], [0, 200]], h: 2400 }], line: L_LINE, mat: use(TWO) }, thick],
    ['적힌 자리가 형상에서 벗어난 굽은 벽', { ...curved(5000, 90, 0, 200), mat: use(TWO, 1, 40) }, side],
    ['ㄴ자 벽인데 기준선이 없음', { items: [{ poly: L_WALL, h: 2400 }], mat: use(TWO) }, side],
    ['ㄴ자 벽의 두께가 켜의 합보다 5 mm 두꺼움', { items: [{ poly: L_WALL, h: 2400 }], line: L_LINE, mat: use([['콘크리트', 150], ['단열재', 45]]) }, thick],
    ['굽은 벽의 두께가 켜의 합보다 1 mm 얇음', { ...curved(5000, 90, 0, 199), mat: use(TWO) }, thick],
    ['굽은 벽의 두께가 켜의 합과 0.05 mm 다름', { ...curved(5000, 90, 0, 199.95), mat: use(TWO) }, [['콘크리트', ...ring(90, 4.8500375, 5), 150], ['단열재', ...ring(90, 4.80005, 4.8500375), 50]]],
    ['쌓는 쪽이 없는 굽은 벽', { ...curved(5000, 90, 0, 200), mat: { layers: TWO } }, side],
    ['쌓는 쪽이 없지만 앞뒤가 같은 굽은 벽', { ...curved(5000, 90, 0, 120), mat: { layers: [['석고보드', 10], ['단열재', 100], ['석고보드', 10]] } }, [['석고보드', ring(90, 4.99, 5)[0] + ring(90, 4.88, 4.89)[0], ring(90, 4.99, 5)[1] + ring(90, 4.88, 4.89)[1], 20], ['단열재', ...ring(90, 4.89, 4.99), 100]]],
    ['기준선이 형상과 다른 원', { ...curved(5000, 90, 0, 200), axis: [arcAt(6000, 90, 0)], mat: use(TWO) }, path],
    // 68차: 안팎을 따로 나눈 원호(바깥 24, 안 18)
    ['안팎의 토막 수가 다른 굽은 벽', { items: [{ poly: twoCuts(24, 18), h: 2400 }], axis: [arcAt(5000, 90, 0)], mat: use(TWO) }, [['콘크리트', ...twoStrip(24, 18, 0, 0.75), 150], ['단열재', ...twoStrip(24, 18, 0.75, 1), 50]]],
    ['안팎의 토막 수가 다른 굽은 벽, 안쪽 면에서 쌓음', { items: [{ poly: twoCuts(18, 30), h: 2400 }], axis: [arcAt(5000, 90, 0)], mat: use(TWO, -1, 200) }, [['콘크리트', ...twoStrip(18, 30, 0.25, 1), 150], ['단열재', ...twoStrip(18, 30, 0, 0.25), 50]]],
    ['안팎의 토막 수가 다르고 기준선이 없음', { items: [{ poly: twoCuts(24, 18), h: 2400 }], mat: use(TWO) }, side],
    ['안팎의 토막 수가 다르고 기준선이 없지만 앞뒤가 같은 켜', { items: [{ poly: twoCuts(24, 18), h: 2400 }], mat: { layers: SANDWICH } }, [['석고보드', twoStrip(24, 18, 0, 0.125)[0] + twoStrip(24, 18, 0.875, 1)[0], twoStrip(24, 18, 0, 0.125)[1] + twoStrip(24, 18, 0.875, 1)[1], 50], ['단열재', ...twoStrip(24, 18, 0.125, 0.875), 150]]],
    ['안팎의 토막 수가 다르고 켜의 합이 1 mm 다름', { items: [{ poly: twoCuts(24, 18), h: 2400 }], axis: [arcAt(5000, 90, 0)], mat: use([['콘크리트', 150], ['단열재', 49]]) }, thick],
    ['안팎의 토막 수가 다르고 기준선이 다른 원', { items: [{ poly: twoCuts(24, 18), h: 2400 }], axis: [arcAt(6000, 90, 0)], mat: use(TWO) }, path],
    ['1° 꺾여 이은 원호의 안팎을 따로 나누고 곧은 데에 창과 점이 있음', { items: [{ poly: JOIN.poly, h: 2400 }], holes: [{ poly: [[1500, -100], [2400, -100], [2400, 300], [1500, 300]], h: 1200, at: [0, 0, 800] }], axis: JOIN.axis, mat: use(TWO) }, [['콘크리트', ...joined(0, 0.15), 150], ['단열재', ...joined(0.15, 0.2), 50]]],
    // 켜는 두께의 몫으로 놓이므로 재질마다의 부피는 몸체의 1/4과 3/4이다
    ['1° 꺾이고 끝이 1 mm 두꺼워지는 벽, 창과 점이 있고 기준선이 없음', { items: [{ poly: TAPER, h: 2400 }], holes: [{ poly: [[1500, -100], [2400, -100], [2400, 300], [1500, 300]], h: 1200, at: [0, 0, 800] }], mat: { layers: SANDWICH } }, [['석고보드', ((ground(TAPER) / 1e6) * 2.4 - 0.2 * 1.08) / 4, 2 * (6 * 2.4 - 1.08), 50], ['단열재', ((ground(TAPER) / 1e6) * 2.4 - 0.2 * 1.08) * 0.75, 6 * 2.4 - 1.08, 150]]],
  ];

  it('splits along the axis where the shape follows it, and says why otherwise', async () => {
    const got = await measured(solidIfc(rows.map(([, e], i) => ({ g: i + 1, ...e, at: e.at ?? [0, i * 20000, 0] }))), rows.map((_, i) => i + 1));
    const near = (a: number, b: number, slack = 5e-4): boolean => Math.abs(a - b) <= slack * Math.max(Math.abs(b), 1e-6);
    const bad = rows.flatMap(([name, , want, slack], i) => {
      const is = said(got[i]!.split);
      const ok = typeof want === 'string' || typeof is === 'string' ? is === want : is.length === want.length && is.every((x, k) => x.every((v, j) => (typeof v === 'number' && typeof want[k]![j] === 'number' ? near(v, want[k]![j] as number, slack) : v === want[k]![j])));
      return ok ? [] : [`${name}: ${JSON.stringify(is)} / ${JSON.stringify(want)}`];
    });
    expect(bad).toEqual([]);
    for (const q of got) if (q.split?.shares) expect(Math.abs(q.split.shares.reduce((s, x) => s + x.volume, 0) / volume(q) - 1)).toBeLessThan(1e-9);
  });
});

/** 무작위 벽 n개를 재어 갈래마다 센다: 값을 낸 것, 비운 까닭, 답과 다른 것 */
async function tally(cases: readonly BendCase[], unit: 'mm' | 'ft', schema: string): Promise<{ valued: Record<string, number>; why: Record<string, number>; bad: string[] }> {
  const got = await measured(solidIfc(cases.map((c, i) => ({ g: i + 1, ...c.el })), { unit, schema }), cases.map((_, i) => i + 1));
  const f = unit === 'mm' ? 1 : 0.3048;
  const out = { valued: {} as Record<string, number>, why: {} as Record<string, number>, bad: [] as string[] };
  cases.forEach((c, i) => {
    // 넓은 면과 길이(67차)는 켜와 기준선을 어떻게 적었든 같다. 형상부터 띠가 아닌 두 갈래는 비운다
    const [face, long] = (['face', 'length'] as const).map((k) => got[i]!.values.find((v) => v.key === k)!) as [ShapeQuantity['values'][number], ShapeQuantity['values'][number]];
    if (c.spoil === '한쪽 면의 가운데가 다름' || c.spoil === '토막마다 두께가 다름') {
      if (face.reason !== WHY.sides || long.reason !== WHY.sides) out.bad.push(`${i} ${c.spoil}: 넓은 면 ${face.value} 길이 ${long.value}`);
    } else {
      const own = wallTruth(c.wall);
      const off = [(face.value! * f * f) / own.face - 1, (long.value! * (unit === 'mm' ? 1 : 304.8)) / 1000 / own.long - 1];
      if (!off.every((x) => Math.abs(x) <= own.slack)) out.bad.push(`${i} ${c.kinds.join('/')}: 넓은 면 ${face.value ?? face.reason} 길이 ${long.value ?? long.reason} / ${own.face} ${own.long}`);
    }
    const s = got[i]!.split!;
    const kind = c.spoil ?? (c.first === null ? '쌓는 쪽이 없음' : '맞게 적음');
    // 재질이 하나뿐이면 까닭이 있어도 요소 전체의 부피를 적는다
    if (!s.shares || s.reason) {
      out.why[`${kind}: ${s.reason}`] = (out.why[`${kind}: ${s.reason}`] ?? 0) + 1;
      return;
    }
    out.valued[kind] = (out.valued[kind] ?? 0) + 1;
    const d = differs(c, s.shares.map((x) => ({ name: x.name, volume: x.volume * f ** 3, area: x.area! * f ** 2, thickness: x.thickness! * (unit === 'mm' ? 1 : 304.8) })));
    if (d) out.bad.push(`${i} ${c.kinds.join('/')} ${c.spoil ?? ''}: ${d}`);
  });
  return out;
}
describe('random bent walls against sums along the offset axis', () => {
  it('splits what is written right', async () => {
    const r = random(660);
    const cases = Array.from({ length: 70 }, () => bendCase(r));
    const [a, b] = [await tally(cases.slice(0, 35), 'mm', 'IFC4'), await tally(cases.slice(35), 'ft', 'IFC2X3')];
    expect([...a.bad, ...b.bad]).toEqual([]);
    // 비운 것은 쌓는 쪽을 적지 않은 벽뿐이고, 그 가운데 앞뒤가 같은 것은 값을 낸다
    expect([a.valued, a.why, b.valued, b.why]).toEqual([{ '맞게 적음': 32, '쌓는 쪽이 없음': 1 }, { [`쌓는 쪽이 없음: ${side}`]: 2 }, { '맞게 적음': 29, '쌓는 쪽이 없음': 1 }, { [`쌓는 쪽이 없음: ${side}`]: 5 }]);
    expect(new Set(cases.flatMap((c) => c.kinds)).size).toBe(22);
  });

  it('gives no wrong value when the axis, the sum of the layers or the side does not fit the geometry', async () => {
    const r = random(661);
    const cases = Array.from({ length: 70 }, () => bendCase(r, true));
    const { valued, why, bad } = await tally(cases, 'mm', 'IFC4');
    expect(bad).toEqual([]);
    // 자리가 어긋나거나 기준선이 없거나 달라도 값을 내는 것은 어느 쪽에서 쌓아도 재질마다의 값이 같은 벽이다
    expect([valued, why]).toEqual([
      { '자리가 어긋남': 4, '기준선의 반지름이나 각이 다름': 2, '기준선이 없음': 1 },
      {
        [`켜의 합이 1 mm 다름: ${thick}`]: 15,
        [`켜의 합이 5 mm 다름: ${thick}`]: 10,
        [`자리가 어긋남: ${side}`]: 12,
        [`기준선의 반지름이나 각이 다름: ${path}`]: 12,
        [`한쪽 면의 가운데가 다름: ${thick}`]: 2,
        [`토막마다 두께가 다름: ${thick}`]: 1,
        [`기준선이 없음: ${side}`]: 11,
      },
    ]);
    expect(new Set(cases.map((c) => c.spoil)).size).toBe(7);
  });
});

it('keeps apart walls of one shape whose axes differ, and adds the materials of bent walls up in the schedule', async () => {
  const shape = { items: [{ poly: L_WALL, h: 2400 }] };
  const els: El[] = [
    { g: 1, ...shape, line: L_LINE, mat: use(TWO) },
    // 같은 형상인데 기준선이 안쪽 면이라 콘크리트가 안쪽에 있다
    { g: 2, at: [0, 9000, 0], ...shape, line: [[0, 200], [2800, 200], [2800, 2000]], mat: use(TWO, -1) },
    { g: 3, at: [0, 18000, 0], ...shape, mat: use(TWO) },
    { g: 4, at: [0, 27000, 0], items: [{ box: [3000, 200, 2400] }], mat: use(TWO) },
  ];
  const c = await opened(solidIfc(els));
  const ids = await c.byGuid(els.map((e) => guid(e.g)));
  const volumes = (await c.measure(ids)).map((q) => q.split!.shares?.map((x) => Number(x.volume.toFixed(6))) ?? q.split!.reason);
  // 둘째 벽: 바깥 50의 켜는 (3 + 1.95) × 0.05 × 2.4, 콘크리트는 나머지 (0.96 − 0.2475) × 2.4
  expect(volumes).toEqual([[1.746, 0.558], [1.71, 0.594], side, [1.08, 0.36]]);
  const sum = [{ shape: 'volume' }] as const;
  const by = await c.schedule({ filter: { k: 'tree', spatial: false }, groupBy: [{ material: 'part' }], columns: [], sum: [...sum, { material: 'thickness' }] });
  expect(by.rows.map((x) => x.map((v) => (typeof v === 'number' ? Number(v.toFixed(6)) : v)))).toEqual([['단열재', 1.512, 150, 3], ['콘크리트', 4.536, 450, 3], ['콘크리트 + 단열재', 2.304, 200, 1]]);
  expect(by.whole).toEqual([[side, 1]]);
  // 요소의 넓은 면과 길이는 기준선과 재질을 보지 않으므로 셋 다 같고, 합계에서 빠지는 벽이 없다(67차): 12 × 3 + 7.2 m², 4.8 × 3 + 3 m
  const plain = await c.schedule({ filter: { k: 'tree', spatial: false }, groupBy: [{ cls: true }], columns: [], sum: [{ shape: 'face' }, { shape: 'length' }] });
  expect([plain.totals.map((v) => (typeof v === 'number' ? Number(v.toFixed(6)) : v)), plain.blank]).toEqual([[null, 43.2, 17400, 4], undefined]);
  c.dispose();
});

describe('length and main face of a wall that bends (hand-worked)', () => {
  const { sides, apart, plate: flat, kind } = WHY;
  const box = (x0: number, y0: number, x1: number, y1: number): P2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const tall = (poly: P2[], more: Omit<El, 'g'> = {}): Omit<El, 'g'> => ({ items: [{ poly, h: 2400 }], ...more });
  const loop = (d: number): Curve[] => BOX[0](d);
  /** 두 다리(바깥 길이 a, b)가 왼쪽으로 deg 꺾인 두께 200의 벽 */
  const legs = (a: number, b: number, deg: number, t = 200): P2[] => {
    const [k, c, s] = [t * Math.tan((deg * Math.PI) / 360), Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
    return [[0, 0], [a, 0], [a + b * c, b * s], [a + b * c - t * s, b * s + t * c], [a - k, t], [0, t]];
  };
  /** 가운데로 잰 길이: 바깥으로 더한 두 다리에서 두께 × tan(꺾인 각 ÷ 2)을 뺀 것 */
  const bentRow = (a: number, b: number, deg: number): [Omit<El, 'g'>, number, number] => [tall(legs(a, b, deg)), ((a + b) / 1000) * 2.4, a + b - 200 * Math.tan((deg * Math.PI) / 360)];
  const turned = (r: number, deg: number): P2 => [r * Math.cos((deg * Math.PI) / 180), r * Math.sin((deg * Math.PI) / 180)];
  /** 3.9 m 간 뒤 왼쪽으로 4° 꺾인 다리 위의 점(다리를 따라 u, 왼쪽으로 v) */
  const on = (u: number, v: number): P2 => [3900 + turned(u, 4)[0] + turned(v, 94)[0], turned(u, 4)[1] + turned(v, 94)[1]];
  const arcLong = (deg: number, r: number): number => (Math.abs(deg) * Math.PI * r) / 180;
  const Z: P2[] = [[0, 0], [3000, 0], [3000, 1800], [6000, 1800], [6000, 2000], [2800, 2000], [2800, 200], [0, 200]];
  /** 반지름 5 m인 사분원 벽의 한가운데를 가로지르는 폭 900의 상자. 바깥 면에서 지우는 호의 길이(m) */
  const gate: P2[] = ([[4600, -450], [5200, -450], [5200, 450], [4600, 450]] as P2[]).map(([u, v]) => [(u + v) * Math.SQRT1_2, 5000 - (u - v) * Math.SQRT1_2]);
  const gone = 10 * Math.asin(0.09);
  const rows: [name: string, el: Omit<El, 'g'>, face: number | string, long: number | string][] = [
    // 53차의 곧은 벽과 이어진다: 반지름이 커지거나 꺾임이 작아지거나 한 다리가 두께까지 줄면 곧은 벽 3 m의 값으로 간다
    ['곧은 벽 3 m', tall(box(0, 0, 3000, 200)), 7.2, 3000],
    ['바깥 길이가 3 m인 반지름 60 m의 원호', curved(60000, 3000 / 60 / (Math.PI / 180) / 1000, 0, 200), 7.2, 3000 * (59.9 / 60)],
    ['둘째 다리가 두께보다 60 긴 ㄴ자', ...bentRow(3000, 260, 90)],
    ['0.2°만 꺾임', ...bentRow(6000, 6000, 0.2)],
    // 고치기 전에는 긴 다리만 넓은 면으로 적었다
    ['1°만 꺾인 긴 다리와 짧은 다리', ...bentRow(5000, 1500, 1)],
    // 덧기둥 때문에 띠로 재지 못하는 벽: 긴 다리의 12 m²만 적지 않는다. 길이는 곧은 벽처럼 두 끝 사이라 0.03% 안에서 맞는다
    ['1°만 꺾인 벽의 안쪽에 얕은 덧기둥', tall([...legs(5000, 1500, 1).slice(0, 5), [1500, 200], [1500, 220], [1100, 220], [1100, 200], [0, 200]]), sides, 6500 - 200 * Math.tan(Math.PI / 360)],
    // 한 면만 기운 곧은 벽은 전처럼 곧은 뒷면으로 잰다
    ['아래가 조금 두꺼운 곧은 벽', { items: [{ side: [[0, 0], [250, 0], [240, 2400], [0, 2400]], long: 5000 }] }, 12, 5000],
    ['조금씩 얇아지는 곧은 벽', tall([[0, 0], [5000, 0], [5000, 210], [0, 200]]), 12, 5000],
    // 두 면이 조금 어긋나면 재는 방향이 어느 면에도 똑바로 서지 않는다. 고치기 전에는 창이나 점으로 나뉜 면의 삼각형들이 흩어져 13.785와 20을 적었다
    ['창이 있고 끝이 2 mm 얇아지는 곧은 벽', tall([[0, 0], [7000, 0], [7000, 198], [5000, 200], [0, 200]], { cuts: [[[900, 600, 1200], [1000, -200, 900]]] }), 16.8 - 1.08, 7000],
    ['바닥의 가운데에 점이 있고 윗면 끝이 1 mm 처진 슬래브', { cls: 'IFCSLAB', items: [{ side: [[0, 0], [5000, 0], [6000, 0], [6000, 199], [5000, 200], [0, 200]], long: 4000 }] }, 24, kind],
    ['둔각 30°', ...bentRow(3000, 2000, 30)],
    ['예각 120°', ...bentRow(3000, 2500, 120)],
    // 비스듬히 잘라도 바깥 귀는 제자리라 똑바로 자른 것과 길이가 같다
    ['조금 꺾인 다리의 끝을 꺾임의 절반만큼 비스듬히 자름', tall([[0, 0], [3900, 0], on(2920, 0), on(2920 - 200 * Math.tan(Math.PI / 90), 200), [3900 - 200 * Math.tan(Math.PI / 90), 200], [0, 200]]), 6.82 * 2.4, 6820 - 200 * Math.tan(Math.PI / 90)],
    ['문과 바깥 면의 온 높이 홈이 있는 ㄴ자', tall([[0, 0], [1000, 0], [1000, 80], [1500, 80], [1500, 0], ...L_WALL.slice(1)], { cuts: [[[600, 900, 2100], [2600, 700, 0]]] }), 4.6 * 2.4 - 1.89, 4800],
    ['끝을 45°로 자른 ㄴ자', tall([[0, 0], [3000, 0], [3000, 2000], [2800, 1800], [2800, 200], [0, 200]]), 12, 4800],
    ['다리마다 높이가 다른 ㄴ자(맞댄 두 입체)', { items: [{ poly: box(0, 0, 3000, 200), h: 2400 }, { poly: box(2800, 200, 3000, 2000), h: 1200 }] }, 3.2 * 2.4 + 1.8 * 1.2, 4800],
    ['켜마다 입체가 하나인 ㄴ자', { items: [{ poly: [[0, 0], [3000, 0], [3000, 2000], [2850, 2000], [2850, 150], [0, 150]], h: 2400 }, { poly: [[0, 150], [2850, 150], [2850, 2000], [2800, 2000], [2800, 200], [0, 200]], h: 2400 }] }, 12, 4800],
    ['ㄷ자, 안쪽 사이가 두께보다 좁음', tall([[0, 0], [3000, 0], [3000, 480], [0, 480], [0, 280], [2800, 280], [2800, 200], [0, 200]]), 6.48 * 2.4, 6080],
    ['Z자를 기울여 놓음', tall(Z, { turn: 20, tilt: 25 }), 7.8 * 2.4, 7800],
    ['한 다리가 위까지 끊긴 Z자', tall(Z, { cuts: [[[600, 900, 2600], [2600, 500, -50]]] }), 6.9 * 2.4, apart],
    ['사분원 벽의 문', { ...curved(5000, 90, 0, 200), holes: [{ poly: gate, h: 2100 }] }, 2.5 * Math.PI * 2.4 - gone * 2.1, arcLong(90, 4900)],
    ['사분원 벽이 위까지 끊김', { ...curved(5000, 90, 0, 200), holes: [{ poly: gate, h: 2600, at: [0, 0, -50] }] }, (2.5 * Math.PI - gone) * 2.4, apart],
    ['바깥이 오른쪽인 원호', curved(3000, -250, -200, 0), ring(250, 2.8, 3)[1], arcLong(250, 2900)],
    ['온 바퀴 도는 벽', { items: [{ plan: [{ ring: [0, 0, 3000] }], inner: [[{ ring: [0, 0, 2800] }]], h: 2400 }] }, 6 * Math.PI * 2.4, arcLong(360, 2900)],
    ['네 변으로 닫힌 벽', { items: [{ plan: loop(0), inner: [loop(200)], h: 2400 }] }, 18 * 2.4, 17200],
    ['네 변으로 닫힌 벽의 한 변이 위까지 끊김', { items: [{ plan: loop(0), inner: [loop(200)], h: 2400 }], cuts: [[[900, 600, 2600], [2000, -200, -50]]] }, 17.1 * 2.4, 16300],
    ['세모로 닫힌 벽', { items: [{ plan: TRI[0](0), inner: [TRI[0](200)], h: 2400 }] }, TRI[2](0) * 2.4, TRI[2](100) * 1000],
    ['경기장꼴로 닫힌 벽', { items: [{ plan: PILL[0](0), inner: [PILL[0](200)], h: 2400 }] }, PILL[2](0) * 2.4, PILL[2](100) * 1000],
    // 안팎을 따로 나눈 토막: 바깥 24, 안 18
    ['안팎의 토막 수가 다른 사분원', tall([...Array.from({ length: 25 }, (_, k) => spot(5000, 90, 0, k * 3.75)), ...Array.from({ length: 19 }, (_, k) => spot(5000, 90, 200, 90 - k * 5))]), 48 * 5 * Math.sin((3.75 * Math.PI) / 360) * 2.4, 24 * 5000 * Math.sin((3.75 * Math.PI) / 360) + 18 * 4800 * Math.sin((5 * Math.PI) / 360)],
    // 비우던 꼴은 지금도 비운다. 위에서 본 것이 곧은 네모면 까닭도 그대로다
    ['정사각 기둥', tall(box(0, 0, 400, 400)), sides, sides],
    ['둥근 기둥', { items: [{ plan: [{ ring: [0, 0, 300] }], h: 3000 }] }, sides, sides],
    ['직각에 가까운 부채꼴 기둥', { items: [{ plan: [{ arc: [0, 0, 1177, 0, 94] }, [turned(1177, 94), [0, 0], [1177, 0]]], h: 2700 }] }, sides, sides],
    ['T자', tall([[0, 0], [4000, 0], [4000, 200], [2100, 200], [2100, 2000], [1900, 2000], [1900, 200], [0, 200]]), sides, sides],
    ['두께와 폭이 비슷한 덧기둥이 붙은 ㄴ자', tall([[0, 0], [3330, 0], [3330, 1531], [3083, 1531], [3083, 247], [846, 247], [846, 513], [583, 513], [583, 247], [0, 247]]), sides, sides],
    ['한 다리만 두꺼운 ㄴ자', tall([[0, 0], [3000, 0], [3000, 2000], [2750, 2000], [2750, 200], [0, 200]]), sides, sides],
    ['계단처럼 층진 옆모습', { items: [{ side: [[0, 0], [900, 0], [900, 450], [600, 450], [600, 300], [300, 300], [300, 150], [0, 150]], long: 1000 }] }, flat, flat],
    ['방 둘을 두른 벽', { items: [{ plan: loop(0), inner: [[[...box(200, 200, 2400, 3800), [200, 200]]], [[...box(2600, 200, 4800, 3800), [2600, 200]]]], h: 2400 }] }, sides, sides],
    // 나란한 두 장(공간쌓기)이나 마주 선 두 벽을 한 벽으로 보면 면을 두 번 센다. 귀나 가운데가 끊긴 벽은 이어진 한 벽이다
    ['나란히 선 곧은 두 장', { items: [{ poly: box(0, 0, 3000, 100), h: 2400 }, { poly: box(0, 200, 3000, 300), h: 2400 }] }, sides, sides],
    ['끝이 나란한 ㄴ자 두 장', { items: [{ poly: [[0, 0], [3158, 0], [3158, 2921], [2923, 2921], [2923, 235], [0, 235]], h: 2700 }, { poly: [[0, 272], [2886, 272], [2886, 2921], [2651, 2921], [2651, 507], [0, 507]], h: 2700 }] }, sides, sides],
    ['마주 선 두 벽', { items: [{ poly: box(0, 0, 3000, 200), h: 2400 }, { poly: box(0, 3000, 3000, 3200), h: 2400 }] }, sides, sides],
    ['귀가 끊긴 ㄴ자', { items: [{ poly: box(0, 0, 2300, 200), h: 2400 }, { poly: box(2800, 700, 3000, 3000), h: 2400 }] }, 4.6 * 2.4, apart],
    ['ㄴ자 바닥판', tall(L_WALL, { cls: 'IFCSLAB' }), flat, kind],
    // 면적으로 세는 마감과 판은 굽어도 넓은 면을 낸다(68차). 난간과 부재는 어느 면을 세는지 정해져 있지 않다
    ['굽은 마감', { cls: 'IFCCOVERING', ...curved(5000, 90, 0, 20) }, 2.5 * Math.PI * 2.4, kind],
    ['안팎의 토막 수가 다른 굽은 판', { cls: 'IFCPLATE', ...tall(twoCuts(24, 18)) }, 48 * 5 * Math.sin((3.75 * Math.PI) / 360) * 2.4, kind],
    ['1°만 꺾인 마감', { cls: 'IFCCOVERING', ...tall(legs(5000, 1500, 1, 20)) }, 6.5 * 2.4, kind],
    ['1°만 꺾인 마감의 안쪽에 얕은 덧댐', { cls: 'IFCCOVERING', ...tall([...legs(5000, 1500, 1).slice(0, 5), [1500, 200], [1500, 220], [1100, 220], [1100, 200], [0, 200]]) }, flat, kind],
    ['방의 귀를 도는 걸레받이', { cls: 'IFCCOVERING', items: [{ poly: legs(3000, 2000, 90, 15), h: 100 }] }, 0.5, kind],
    ['가운데가 1 mm 솟은 바닥 마감', { cls: 'IFCCOVERING', items: [{ side: [[0, 0], [6000, 0], [6000, 20], [4000, 21], [0, 20]], long: 4000 }] }, 24, kind],
    ['굽은 난간', { cls: 'IFCRAILING', ...curved(5000, 90, 0, 50) }, flat, kind],
    ['굽은 부재', { cls: 'IFCMEMBER', ...curved(5000, 90, 0, 200) }, flat, WHY.bent],
  ];

  it('measures along the middle of the thickness, and stays silent where no two faces run side by side', async () => {
    const got = await measured(solidIfc(rows.map(([, e], i) => ({ g: i + 1, ...e, at: [0, i * 20000, 0] as const }))), rows.map((_, i) => i + 1));
    const bad = rows.flatMap(([name, , ...want], i) => {
      const is = ['face', 'length'].map((k) => got[i]!.values.find((v) => v.key === k)!).map((v) => v.value ?? v.reason!);
      return is.every((v, k) => (typeof v === 'number' && typeof want[k] === 'number' ? Math.abs(v / (want[k] as number) - 1) < 5e-4 : v === want[k])) ? [] : [`${name}: ${is.join(' · ')} / ${want.join(' · ')}`];
    });
    expect(bad).toEqual([]);
  });

  it('gives a one-layer wall and its material the same number, and compares only the length with the file', async () => {
    const Q = 'Qto_WallBaseQuantities';
    const one = { ...curved(5000, 90, 0, 200), mat: use([['콘크리트', 200]]) };
    const [a, b, c] = await measured(
      solidIfc([
        { g: 1, ...one, qty: [Q, [['Length', 'LENGTH', arcLong(90, 4900)], ['NetSideArea', 'AREA', 18.4726]]] },
        { g: 2, ...tall(L_WALL), at: [0, 9000, 0], qty: [Q, [['Length', 'LENGTH', 5000]]] },
        // 비스듬히 자른 끝은 어디까지가 길이인지 파일마다 달라 견주지 않는다
        { g: 3, ...tall([[0, 0], [3000, 0], [3000, 2000], [2800, 1800], [2800, 200], [0, 200]]), at: [0, 18000, 0], qty: [Q, [['Length', 'LENGTH', 5000]]] },
      ]),
      [1, 2, 3],
    );
    expect(a!.split!.shares![0]!.area).toBe(a!.values.find((v) => v.key === 'face')!.value);
    expect([a, b, c].map((q) => q!.matches.map((m) => `${m.name} ${m.same}`))).toEqual([['Length true'], ['Length false'], []]);
  });
});
