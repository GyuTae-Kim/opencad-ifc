/**
 * 층 평면 DXF의 바깥벽 치수(72차 — walldims.ts)와, 절단 평면에 꼭 놓인 면 · 맞닿은 입체의 해치(plancut.ts · beyond.ts).
 * 답은 벽의 표(자리와 길이, mm)에서 손으로 셈한 것이다. 치수선 · 빗금 · 지시선 · 글을 자리로만 짝지어 되읽는다
 */
import { describe, expect, it } from 'vitest';
import { loopArea, traceLoops } from '../../src/app/beyond';
import { wallsText } from '../../src/app/dxf';
import { gridAxes } from '../../src/app/griddraw';
import { cutPlan, type PlanCut } from '../../src/app/plancut';
import { labelsOf, wallDims, type WallDims } from '../../src/app/walldims';

type P2 = [number, number];
type Plan = Pick<PlanCut, 'elements' | 'fills' | 'grids'>;
const far = (a: P2, b: P2): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const mid = (a: P2, b: P2): P2 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/** 잘린 면들로 된 층: 요소마다 [클래스, 잘린 면들(바깥 고리와 구멍의 점들, mm)] */
class Floor {
  readonly parts: { layer: string; regions: P2[][][] }[] = [];
  add(regions: P2[][][], layer = 'IfcWall'): this {
    this.parts.push({ layer, regions });
    return this;
  }
  /** 축에 나란한 벽 [x0, y0]~[x1, y1]. open은 긴 쪽을 따라 난 개구부들 [처음, 끝](벽의 좌표가 아니라 층의 좌표) */
  wall(x0: number, y0: number, x1: number, y1: number, open: P2[] = [], layer = 'IfcWall'): this {
    const flat = x1 - x0 > y1 - y0;
    const cuts = [flat ? x0 : y0, ...open.flat(), flat ? x1 : y1];
    const regions: P2[][][] = [];
    for (let i = 0; i < cuts.length; i += 2) {
      const [a, b] = [cuts[i]!, cuts[i + 1]!];
      regions.push([flat ? [[a, y0], [b, y0], [b, y1], [a, y1]] : [[x0, a], [x1, a], [x1, b], [x0, b]]]);
    }
    return this.add(regions, layer);
  }
  /** 두께 200인 네모 집: 남북 벽이 귀까지, 동서 벽이 그 사이 */
  house(x: number, y: number, w: number, h: number, open: { s?: P2[]; n?: P2[]; w?: P2[]; e?: P2[] } = {}): this {
    return this.wall(x, y, x + w, y + 200, open.s).wall(x, y + h - 200, x + w, y + h, open.n).wall(x, y + 200, x + 200, y + h - 200, open.w).wall(x + w - 200, y + 200, x + w, y + h - 200, open.e);
  }
  /** deg만큼 돌리고 k를 곱한 도면(단위 하나가 k⁻¹ mm) */
  plan(deg = 0, k = 1, at: P2 = [0, 0]): Plan {
    const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
    const all = this.parts.map(({ layer, regions }, i) => ({ id: i + 1, layer, regions: regions.map((r) => r.map((p) => p.flatMap(([x, y]) => [(x * c - y * s) * k + at[0], (x * s + y * c) * k + at[1]]))) }));
    return { fills: all, elements: all.map((e) => ({ id: e.id, layer: e.layer, lines: e.regions.flatMap((r) => r.map((points) => ({ points, closed: true }))) })) };
  }
}

/** 치수선마다 「방향 값 값 …」. 짝이 맞지 않는 것은 까닭을 적는다. k = 단위 하나가 몇 m인지 */
function rows(d: WallDims, k = 1e-3): string[] {
  const pts = (l: { points: number[] }): P2[] => l.points.flatMap((v, i): P2[] => (i % 2 ? [] : [[v, l.points[i + 1]!]]));
  const lines = d.lines.map(pts);
  const slash = (0.16 * Math.SQRT2) / k;
  const isTick = (l: P2[]): boolean => l.length === 2 && Math.abs(far(l[0]!, l[1]!) - slash) < 1e-6 * slash;
  const ticks = lines.filter(isTick).map((l) => mid(l[0]!, l[1]!));
  const leads = lines.filter((l) => l.length === 3);
  const eps = 1e-6 / k;
  const used = new Set<object>();
  const out = lines.flatMap((l): string[] => {
    const [p, q] = l as [P2, P2];
    if (l.length !== 2 || isTick(l) || ![p, q].every((e) => ticks.some((t) => far(t, e) < eps))) return [];
    const len = far(p, q);
    const u: P2 = [(q[0] - p[0]) / len, (q[1] - p[1]) / len];
    const along = (t: P2): number => (t[0] - p[0]) * u[0] + (t[1] - p[1]) * u[1];
    const on = ticks.filter((t) => Math.abs((t[0] - p[0]) * u[1] - (t[1] - p[1]) * u[0]) < eps && along(t) > -eps && along(t) < len + eps).sort((a, b) => along(a) - along(b));
    const values = on.slice(1).map((b, i) => {
      const m = mid(on[i]!, b);
      const lead = leads.find((x) => far(x[0]!, m) < eps);
      const seat = lead ? mid(lead[1]!, lead[2]!) : m;
      // 글은 구간의 가운데 위나 지시선의 받침 위에 있고, 줄 바로 위의 글은 구간보다 좁다
      const near = d.texts.filter((t) => Math.abs((t.x - seat[0]) * u[0] + (t.y - seat[1]) * u[1]) < eps && far([t.x, t.y], seat) < (lead ? 0.7 : 0.85) * t.height && !used.has(t));
      if (near.length !== 1) return `글 ${near.length}개`;
      used.add(near[0]!);
      return !lead && near[0]!.width > far(on[i]!, b) ? `${near[0]!.text}(넘침)` : near[0]!.text;
    });
    const deg = Math.round((Math.atan2(u[1], u[0]) * 1800) / Math.PI) / 10 + 0;
    return [`${deg}° ${values.join(' ')}`];
  });
  return used.size === d.texts.length ? out.sort() : [...out, `짝이 없는 글 ${d.texts.length - used.size}개`];
}
const of = (f: Floor, deg = 0): WallDims => wallDims(f.plan(deg), { shift: [0, 0, 0], toMetre: 1e-3 }, 2)!;
/** 줄과, 치수를 둔 쪽 · 두지 못한 면 · 홀로 선 벽의 수 */
const told = (f: Floor): string[] => { const d = of(f); return [...rows(d), `${d.sides} · ${d.bare} · ${d.loose}`]; };
/** 10 × 8 m 집을 두른 벽 하나(두께 200): 동쪽 변의 3 ~ 5.2 m가 1.7 m 들어갔고, 그 두 옆면에 40 깊이의 홈이, 안쪽에 창(3.6 ~ 4.6 m)이 있다 */
const NICHE: P2[] = [[8300, 4600], [8300, 5200], [8700, 5200], [8700, 5240], [9600, 5240], [9600, 5200], [10000, 5200], [10000, 8000], [0, 8000], [0, 0], [10000, 0], [10000, 3000], [9600, 3000], [9600, 2960], [8700, 2960], [8700, 3000], [8300, 3000], [8300, 3600], [8100, 3600], [8100, 2800], [9800, 2800], [9800, 200], [200, 200], [200, 7800], [9800, 7800], [9800, 5400], [8100, 5400], [8100, 4600]];
const arc = (r: number, from: number, to: number, n: number): P2[] => Array.from({ length: n + 1 }, (_, i): P2 => { const a = ((from + ((to - from) * i) / n) * Math.PI) / 180; return [r * Math.cos(a), r * Math.sin(a)]; });

describe('바깥벽의 치수(손셈)', () => {
  // 줄마다 방향과 구간의 값들. 끝의 셋은 치수를 둔 쪽 · 두지 못한 바깥벽의 면 · 건물을 두르지 않는 벽의 수
  const cases: [string, Floor, string[]][] = [
    ['창 하나인 네모 집: 창이 난 쪽만 두 줄', new Floor().house(0, 0, 8000, 6000, { s: [[1000, 2500]] }), ['0° 1000 1500 5500', '0° 8000', '0° 8000', '90° 6000', '90° 6000', '4 · 0 · 0']],
    ['안벽은 두 면을 적고, 10 mm 모자라거나 바깥벽에 파고들어도 같다', new Floor().house(0, 0, 9000, 7000).wall(3000, 210, 3120, 6900).wall(200, 2500, 5000, 2600), ['0° 3000 120 5880', '0° 3000 120 5880', '0° 9000', '0° 9000', '90° 2500 100 4400', '90° 7000', '90° 7000', '4 · 0 · 0']],
    ['창 바로 곁에 붙은 안벽', new Floor().house(0, 0, 8000, 6000, { s: [[1000, 2500]] }).wall(2500, 200, 2650, 5800), ['0° 1000 1500 150 5350', '0° 2500 150 5350', '0° 8000', '0° 8000', '90° 6000', '90° 6000', '4 · 0 · 0']],
    // 남쪽에서 보면 앞으로 나온 벽과 물러난 벽이 한 줄에 놓인다
    ['ㄴ자 집', new Floor().wall(0, 0, 6000, 200, [[2000, 3000]]).wall(5800, 200, 6000, 4000).wall(5800, 4000, 12000, 4200, [[7800, 9600]]).wall(11800, 4200, 12000, 7800).wall(0, 7800, 12000, 8000).wall(0, 200, 200, 7800), ['0° 12000', '0° 12000', '0° 2000 1000 3000 1800 1800 2400', '90° 4000 4000', '90° 8000', '90° 8000', '4 · 0 · 0']],
    // 안마당의 두 옆면은 맞은편 벽에 가려 밖에서 곧게 보이지 않는다
    ['ㄷ자 집의 안마당', new Floor().wall(0, 0, 3000, 200).wall(2800, 200, 3000, 4200).wall(2800, 4200, 7200, 4400, [[3800, 5800]]).wall(7000, 200, 7200, 4200).wall(7000, 0, 10000, 200).wall(9800, 200, 10000, 7800).wall(0, 7800, 10000, 8000).wall(0, 200, 200, 7800), ['0° 10000', '0° 10000', '0° 3000 800 2000 1200 3000', '90° 8000', '90° 8000', '4 · 2 · 0']],
    ['두 채는 채마다', new Floor().house(0, 0, 6000, 5000).house(12000, 1000, 5000, 4000), ['0° 5000', '0° 5000', '0° 6000', '0° 6000', '90° 4000', '90° 4000', '90° 5000', '90° 5000', '8 · 0 · 0']],
    // 1 m 사이에 한 채의 줄만 들어간다
    ['1 m 떨어진 두 채', new Floor().house(0, 0, 6000, 5000).house(7000, 0, 5000, 5000), ['0° 5000', '0° 5000', '0° 6000', '0° 6000', '90° 5000', '90° 5000', '90° 5000', '7 · 1 · 0']],
    ['홀로 선 담은 세기만 한다', new Floor().house(0, 0, 8000, 6000).wall(-3000, -3000, 11000, -2850, [[0, 1000]]), ['0° 8000', '0° 8000', '90° 6000', '90° 6000', '4 · 0 · 1']],
    ['한쪽이 트인 벽들', new Floor().wall(0, 0, 9000, 200, [[1000, 1900]]).wall(0, 200, 200, 5200).wall(8800, 200, 9000, 5200), ['0 · 0 · 3']],
    ['기둥 사이의 벽은 한 면이다', new Floor().wall(0, 0, 500, 500, [], 'IfcColumn').wall(500, 0, 5000, 200).wall(5000, 0, 5500, 500, [], 'IfcColumn').wall(5000, 500, 5500, 4500).wall(0, 4500, 5500, 4700).wall(0, 500, 200, 4500), ['0° 5500', '0° 5500', '90° 4700', '90° 4700', '4 · 0 · 0']],
    // 서쪽은 벽의 한가운데를 덮고, 동쪽은 가운데 바로 곁에 닿는다
    ['바깥벽의 가운데를 덮은 기둥(77차)', new Floor().house(0, 0, 8000, 6000).wall(-100, 2800, 300, 3200, [], 'IfcColumn').wall(7700, 3020, 8100, 3420, [], 'IfcColumn'), ['0° 100 8000 100', '0° 100 8000 100', '0° 8200', '0° 8200', '90° 2800 400 2800', '90° 3020 400 2580', '90° 6000', '90° 6000', '4 · 0 · 0']],
    ['두께가 다른 턱과 바깥면의 홈', new Floor().add([[[[0, 0], [3000, 0], [3000, -50], [5000, -50], [5000, 0], [6000, 0], [6000, 80], [7000, 80], [7000, 0], [8000, 0], [8000, 200], [0, 200]]]]).wall(0, 200, 200, 5000).wall(7800, 200, 8000, 5000).wall(0, 5000, 8000, 5200), ['0° 3000 2000 1000 1000 1000', '0° 8000', '0° 8000', '90° 50 5200', '90° 50 5200', '90° 5250', '90° 5250', '4 · 0 · 0']],
    // 벽과 벽 사이가 문으로만 막혔고, 남쪽의 반은 커튼월이다. 커튼월에 닿은 벽의 끝은 벽의 귀다
    ['문과 커튼월로 막힌 집', new Floor().wall(0, 0, 3000, 200).wall(3000, 80, 3900, 120, [], 'IfcDoor').wall(3900, 0, 5000, 200).wall(5000, 80, 8800, 120, [], 'IfcCurtainWall').wall(7000, 130, 7100, 5800).wall(0, 200, 200, 5800).wall(8800, 0, 9000, 5800).wall(0, 5800, 9000, 6000), ['0° 3000 900 1100 2000 100 1700 200', '0° 7000 100 1900', '0° 9000', '0° 9000', '90° 6000', '90° 6000', '4 · 0 · 0']],
    // 바깥 겹의 창으로 안쪽 겹의 문설주가 25 mm씩 보여도 바깥 겹의 창만
    ['두 겹으로 적은 벽', new Floor().house(0, 0, 9000, 7000, { s: [[1000, 2500]] }).house(250, 250, 8500, 6500, { s: [[1025, 2475]] }).wall(4000, 450, 4120, 6550), ['0° 1000 1500 1500 120 4880', '0° 4000 120 4880', '0° 9000', '0° 9000', '90° 7000', '90° 7000', '4 · 0 · 0']],
    // 45°로 깎은 귀: 2000√2 = 2828.4
    ['귀를 깎은 집', new Floor().add([[[[2000, 0], [10000, 0], [10000, 200], [2082.8, 200]]]]).add([[[[0, 2000], [2000, 0], [2082.8, 200], [200, 2082.8]]]]).wall(0, 2000, 200, 7800).wall(0, 7800, 10000, 8000).wall(9800, 200, 10000, 7800), ['-45° 2828.4', '0° 10000', '0° 8000', '90° 6000', '90° 8000', '5 · 0 · 0']],
    // 두께 100인 벽의 양 끝이 두께 300인 벽과 비스듬히 만난다: 18.4° 꺾인 귀가 둘이지만 굽은 벽을 나눈 토막이 아니다(리드 검토 — 창 옆의 200이 빠졌다)
    ['얇은 벽이 두꺼운 벽과 비스듬히 만난 파인 집', new Floor().add([[[[0, 2000], [2200, 2000], [2200, 2100], [300, 2100]]], [[[2800, 2000], [3000, 2000], [3300, 2100], [2800, 2100]]]]).add([[[[3000, 0], [3300, 300], [3300, 2100], [3000, 2000]]]]).add([[[[3000, 0], [8000, 0], [7700, 300], [3300, 300]]]]).add([[[[8000, 0], [8000, 6000], [7700, 5700], [7700, 300]]]]).add([[[[0, 6000], [300, 5700], [7700, 5700], [8000, 6000]]]]).add([[[[0, 2000], [300, 2100], [300, 5700], [0, 6000]]]]), ['0° 2200 600 200 5000', '0° 8000', '0° 8000', '90° 2000 4000', '90° 6000', '90° 6000', '4 · 0 · 0']],
    // 굽은 벽에는 두지 않는다. 곧은 벽이 원호로 이어지는 자리는 벽의 귀다
    ['둥근 끝', new Floor().add([[[...arc(3000, 180, 360, 32), ...arc(2800, 360, 180, 32)]]]).wall(-3000, 0, -2800, 6000).wall(2800, 0, 3000, 6000, [[2000, 3200]]).wall(-3000, 6000, 3000, 6200), ['0° 6000', '90° 2000 1200 3000', '90° 6200', '90° 6200', '3 · 1 · 0']],
    // 움푹 들어간 자리의 두 옆면에 홈이 있으면 어귀가 개구부의 두 옆처럼 보인다(73차): 창도 문도 없고 안쪽까지 그 벽이면 바깥이라, 안의 창도 치수에 있다
    ['홈이 난 움푹 들어간 자리와 그 안의 창', new Floor().add([[NICHE]]), ['0° 10000', '0° 10000', '90° 3000 600 1000 600 2800', '90° 8000', '90° 8000', '4 · 4 · 0']],
    ['어귀를 유리로 막으면 방이다', new Floor().add([[NICHE]]).wall(9880, 3000, 9920, 5200, [], 'IfcWindow'), ['0° 10000', '0° 10000', '90° 3000 2200 2800', '90° 8000', '90° 8000', '4 · 0 · 0']],
    ['칸막이로 나눈 차고의 어귀는 개구부다', new Floor().add([[[[10000, 300], [9800, 300], [9800, 200], [200, 200], [200, 7800], [9800, 7800], [9800, 3200], [10000, 3200], [10000, 8000], [0, 8000], [0, 0], [10000, 0]]]]).wall(6800, 3300, 9800, 3500).wall(6600, 200, 6800, 3500, [[1200, 2100]]), ['0° 10000', '0° 10000', '0° 6600 200 3200', '90° 300 2900 100 200 4500', '90° 8000', '90° 8000', '4 · 0 · 0']],
    // 83차: 첫 0.3 m 안에 개구부가 난 안벽의 자리가 빠졌다. 남쪽 귀에서 100, 북쪽 귀에서 26(벽 끝까지 5574)
    ['귀 가까이에 문이 난 안벽', new Floor().house(0, 0, 9000, 6000).wall(3000, 200, 3100, 5800, [[300, 1200], [4874, 5774]]), ['0° 3000 100 5900', '0° 3000 100 5900', '0° 9000', '0° 9000', '90° 6000', '90° 6000', '4 · 0 · 0']],
    ['토막으로 나눠 그린 안벽과, 문만 바깥벽에 닿은 것', new Floor().house(0, 0, 9000, 6000).wall(3000, 200, 3100, 250).wall(3000, 1200, 3100, 5000).wall(3030, 5000, 3070, 5800, [], 'IfcDoor'), ['0° 3000 100 5900', '0° 3000 100 5900', '0° 9000', '0° 9000', '90° 6000', '90° 6000', '4 · 0 · 0']],
    // 두께보다 긴 날개벽은 안벽이다. 벽기둥(400 × 60)과 덧댄 벽, 바깥벽에 못 미쳐 끝난 벽은 아니다
    ['날개벽과 벽기둥', new Floor().house(0, 0, 9000, 6000).wall(2000, 200, 2100, 450).wall(4000, 200, 4400, 260).wall(6000, 5700, 7000, 5800).wall(8000, 1100, 8100, 4900), ['0° 2000 100 6900', '0° 9000', '0° 9000', '90° 6000', '90° 6000', '4 · 0 · 0']],
    // 60°로 선 안벽: 두 면이 바깥벽의 뒷면과 만나는 데는 2984.5와 3100이다. 귀에서 100인 문
    ['비스듬한 안벽의 문', new Floor().house(0, 0, 9000, 6000).add([[[[3100, 200], [3150, 286.6], [3063.4, 336.6], [3013.4, 250]]], [[[3600, 1066], [4100, 1932], [4013.4, 1982], [3513.4, 1116]]]]), ['0° 2984.5 115.5 5900', '0° 9000', '0° 9000', '90° 6000', '90° 6000', '4 · 0 · 0']],
    ['6 m보다 넓은 창에 붙은 안벽', new Floor().house(0, 0, 12000, 6000, { s: [[4100, 11000]] }).wall(4110, 80, 10990, 120, [], 'IfcWindow').wall(4000, 200, 4100, 5800), ['0° 12000', '0° 12000', '0° 4000 100 6900 1000', '0° 4000 100 7900', '90° 6000', '90° 6000', '4 · 0 · 0']],
    ['온 원으로 두른 건물', new Floor().add([[arc(5000, 0, 360, 64).slice(1), arc(4800, 0, 360, 64).slice(1)]]), ['0 · 1 · 0']],
  ];
  it('쪽마다 귀 · 개구부 · 안벽의 자리 사이와 전체를 적고, 둘 수 없는 것은 센다', () => {
    expect(cases.flatMap(([name, f, want]) => { const got = told(f); return got.join('|') === want.join('|') ? [] : [[name, got]]; })).toEqual([]);
  });

  it('귀까지 문이나 통로가 난 안벽은 그 위에 벽이 있을 때만 자리를 적는다. 굽은 안벽은 적지 않고 센다(83차)', () => {
    // 안벽이 1100에서 5800까지 잘렸다. 형상은 인방까지 바깥벽에 닿거나, 잘린 데서 끝난다
    const plan = new Floor().house(0, 0, 9000, 6000).wall(3000, 1100, 3100, 5800).plan();
    const top = (from: number) => (id: number): { P: number[]; T: number[] } | undefined => (id === 5 ? { P: [3, from, 3, 3.1, from, 3, 3.1, 5.8, 3, 3, 5.8, 3], T: [0, 3, 6, 0, 6, 9] } : undefined);
    const south = (from: number): string[] => rows(wallDims(plan, { shift: [0, 0, 0], toMetre: 1e-3 }, 2, [], top(from))!);
    expect([south(0.2).filter((r) => r === '0° 3000 100 5900').length, south(1.1).filter((r) => r === '0° 3000 100 5900').length]).toEqual([2, 1]);
    const ring = (r: number): P2[] => arc(r, 0, 90, 16).map(([x, y]) => [3000 + x, 200 + y]);
    const bent = of(new Floor().house(0, 0, 9000, 6000).add([[[...ring(3000), ...ring(2900).reverse()]]]));
    expect([bent.legs, rows(bent)[0]]).toEqual([1, '0° 9000']);
    expect(wallsText({ sides: 4, values: 4, bare: 0, loose: 0, legs: 1 }).map(([, t]) => t)).toEqual(['건물의 바깥 4쪽에 벽 치수 4개를 넣었습니다.', '굽은 안벽이 바깥벽에 닿는 자리 1곳은 치수에 적지 않았습니다.']);
  });

  it('돌려 놓은 집, 피트 도면, 측량 좌표에서도 같은 값이고 글은 아래나 오른쪽에서 읽힌다', () => {
    const f = new Floor().house(0, 0, 9144, 6096, { s: [[3048, 3962.4]] });
    const at: P2 = [203_000_000 / 304.8, 455_000_000 / 304.8];
    const d = wallDims(f.plan(27.4, 1 / 304.8, at), { shift: [at[0] * 0.3048, at[1] * 0.3048, 0], toMetre: 0.3048 }, 5)!;
    expect(rows(d, 0.3048)).toEqual([`-62.6° 20'-0"`, `-62.6° 20'-0"`, `27.4° 10'-0" 3'-0" 17'-0"`, `27.4° 30'-0"`, `27.4° 30'-0"`]);
    expect(d.texts.filter((t) => !(t.turn! > -90 && t.turn! <= 90))).toEqual([]);
    // 인치 도면(86차): 5500 mm = 216.5354″이고 전체 8000 mm = 314.9606″라, 저마다 적으면 더한 것이 314.960이다
    const inch = wallDims(new Floor().house(0, 0, 8000, 6000, { s: [[1000, 2500]] }).plan(0, 1 / 25.4), { shift: [0, 0, 0], toMetre: 0.0254 }, 4)!;
    expect(rows(inch, 0.0254)).toEqual(['0° 314.961', '0° 314.961', '0° 39.37 59.055 216.536', '90° 236.22', '90° 236.22']);
  });

  it('보조선은 벽의 귀 바로 밖에서 시작하고, 한 줄의 구간을 더하면 전체와 같다', () => {
    const d = of(cases[3]![1]);
    // 남쪽 줄의 자리마다 벽의 귀(물러난 벽은 y 4000)에서 100 떨어져 시작한다
    const feet = d.lines.map((l) => l.points).filter((p) => p.length === 4 && p[0] === p[2] && p[3]! < 0).map((p) => [p[0], p[1]]).sort((a, b) => a[0]! - b[0]!);
    expect(feet).toEqual([[0, -100], [2000, -100], [3000, -100], [6000, -100], [7800, 3900], [9600, 3900], [12000, 3900]]);
    const south = rows(d)[2]!.split(' ').slice(1).map(Number);
    expect(south.reduce((a, b) => a + b)).toBe(12000);
  });
});

describe('높이마다 폭이 다른 개구부(82차)', () => {
  /** 벽 1(남쪽)에 뚫린 원: 가운데 x · 반지름 · 가운데의 높이(m). 벽보다 100 mm씩 깊다 */
  const disc = (x: number, r: number, z: number): { id: number; points: number[] } => ({ id: 1, points: [-0.1, 0.3].flatMap((y) => Array.from({ length: 720 }, (_, i) => (i * Math.PI) / 360).flatMap((a) => [x + r * Math.cos(a), y, z + r * Math.sin(a)])) });
  /** 높이 1.2 m에서 잘린 자리(mm) */
  const chord = (x: number, r: number, z: number): P2 => ((h) => [(x - h) * 1000, (x + h) * 1000])(Math.sqrt(r * r - (1.2 - z) ** 2));
  const south = (list: [number, number, number][], deg = 0): [WallDims, string] => {
    const plan = new Floor().house(0, 0, 8000, 6000, { s: list.map((o) => chord(...o)) }).plan(deg);
    const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
    const turn = (p: number[]): number[] => p.flatMap((_, i) => (i % 3 ? [] : [p[i]! * c - p[i + 1]! * s, p[i]! * s + p[i + 1]! * c, p[i + 2]!]));
    const d = wallDims(plan, { shift: [0, 0, 0], toMetre: 1e-3, z: 1.2 }, 2, list.map((o) => ((h) => ({ ...h, points: turn(h.points) }))(disc(...o))))!;
    return [d, rows({ ...d, lines: d.lines.filter((l) => !short(l.points)) }).find((r) => r.split(' ').length > 2)!];
  };
  /** 점선의 토막: 벽 두께 200의 일곱째 */
  const short = ([x0, y0, x1, y1]: number[]): boolean => Math.abs(Math.hypot(x1! - x0!, y1! - y0!) - 200 / 7) < 1e-3;

  it('절단 높이의 폭이 아니라 가장 넓은 폭을 적고, 그 두 자리에 벽을 건너는 점선을 긋는다. 돌린 집도 같다', () => {
    const [d, row] = south([[3, 0.5, 1.4], [6, 0.4, 1]]);
    expect([row, d.wide, d.kept]).toEqual(['0° 2500 1000 2100 800 1600', 2, 0]);
    const marks = d.lines.filter((l) => short(l.points));
    expect([marks.length, [...new Set(marks.map((l) => Math.round(l.points[0]!)))].sort((a, b) => a - b)]).toEqual([16, [2500, 3500, 5600, 6400]]);
    expect(south([[3, 0.5, 1.4], [6, 0.4, 1]], 30)[1]).toBe('30° 2500 1000 2100 800 1600');
  });

  it('넓은 데가 이웃한 개구부와 겹치면 둘 다 절단 높이의 폭 그대로이고 센다. 다른 높이의 개구부와 네모난 개구부는 치수를 바꾸지 않는다', () => {
    const [d, row] = south([[3, 0.5, 1.6], [3.85, 0.5, 1.6]]);
    expect([row, d.wide, d.kept]).toEqual(['0° 2700 600 250 600 3850', 0, 2]);
    const plan = new Floor().house(0, 0, 8000, 6000, { s: [[1000, 2500]] }).plan();
    const box = { id: 1, points: [1, 2.5].flatMap((x) => [-0.1, 0.3].flatMap((y) => [0.9, 2.1].flatMap((z) => [x, y, z]))) };
    const at = (holes: Parameters<typeof wallDims>[3]): WallDims => wallDims(plan, { shift: [0, 0, 0], toMetre: 1e-3, z: 1.2 }, 2, holes)!;
    expect([at([box]), at([disc(1.75, 0.9, 2.4)]), at([{ ...disc(1.75, 0.9, 1.3), id: 2 }])]).toEqual([at([]), at([]), at([])]);
  });
});

describe('짧은 구간과 비켜 놓기', () => {
  it('글자가 들어가지 않는 값은 지시선으로 떼어 서로 겹치지 않게 쌓고, 세 층으로 모자라면 그 줄의 글자를 줄인다', () => {
    const spans = (list: number[]): { a: number; b: number; text: string }[] => { let t = 0; return list.map((v) => ({ a: t, b: (t += v / 1000), text: String(v) })); };
    const pile = labelsOf(spans([2000, 100, 100, 100, 100, 2000]));
    expect([pile.size, pile.lanes, pile.labels.map((l) => [l.lane, l.side])]).toEqual([0.2, 2, [[0, 0], [1, -1], [2, -1], [2, 1], [1, 1], [0, 0]]]);
    // 떨어져 있는 짧은 구간들은 저마다 첫 층에
    expect(labelsOf(spans([1500, 100, 1500, 100, 1500])).labels.map((l) => l.lane)).toEqual([0, 1, 0, 1, 0]);
    const thick = labelsOf(spans(Array.from({ length: 24 }, (_, i) => (i % 2 ? 250 : 150))));
    expect(thick.size).toBeLessThan(0.2);
    // 겹침: 층마다 글의 상자끼리, 그리고 더 높은 층으로 가는 지시선이 낮은 층의 글을 지나지 않는지
    const clash = [pile, thick].flatMap(({ labels }) =>
      labels.flatMap((l, i) => {
        const [a, b] = l.side ? [Math.min(l.mid, l.mid + l.side * l.width), Math.max(l.mid, l.mid + l.side * l.width)] : [l.mid - l.width / 2, l.mid + l.width / 2];
        return labels.flatMap((o, j) => {
          if (i === j) return [];
          const [c, d] = o.side ? [Math.min(o.mid, o.mid + o.side * o.width), Math.max(o.mid, o.mid + o.side * o.width)] : [o.mid - o.width / 2, o.mid + o.width / 2];
          return (o.lane === l.lane && a < d - 1e-9 && c < b - 1e-9) || (o.lane > l.lane && o.mid > a + 1e-9 && o.mid < b - 1e-9) ? [[l.text, o.text]] : [];
        });
      }),
    );
    expect(clash).toEqual([]);
  });

  it('줄의 끝과 아래쪽 · 오른쪽 줄에서 떼어 적은 값을 보조선이 지나지 않는다(73차)', () => {
    // 두께 120인 벽이 물러나 네 쪽의 첫 구간과 끝 구간이 짧고, 안벽도 얇다
    const f = new Floor().add([[[[0, 120], [120, 120], [120, 0], [7880, 0], [7880, 120], [8000, 120], [8000, 5880], [7880, 5880], [7880, 6000], [120, 6000], [120, 5880], [0, 5880]], [[200, 200], [200, 5800], [7800, 5800], [7800, 200]]]]).wall(3000, 200, 3100, 5800).wall(200, 2000, 3000, 2100).wall(3100, 4000, 7800, 4100);
    const d = of(f);
    expect(rows(d)).toEqual(['0° 120 2880 100 4780 120', '0° 120 2880 100 4780 120', '0° 8000', '0° 8000', '90° 120 1880 100 3780 120', '90° 120 3880 100 1780 120', '90° 6000', '90° 6000']);
    const crossed = d.texts.filter((t) => {
      const [w, h] = t.turn ? [t.height, t.width].map((v) => v * 0.47) as P2 : [t.width, t.height].map((v) => v * 0.47) as P2;
      // 선은 모두 가로나 세로이거나 지시선 · 빗금이다: 1 mm마다 점을 찍어 본다
      return d.lines.some(({ points: p }) => p.some((_, i) => i % 2 === 0 && i > 1 && Array.from({ length: 101 }, (_x, n) => n / 100).some((s) => Math.abs(p[i - 2]! + (p[i]! - p[i - 2]!) * s - t.x) < w && Math.abs(p[i - 1]! + (p[i + 1]! - p[i - 1]!) * s - t.y) < h)));
    });
    expect(crossed.map((t) => t.text)).toEqual([]);
  });

  it('격자의 축 이름과 축 사이 치수를 비켜 그 안이나 바깥에 놓는다', () => {
    const cut = { shift: [0, 0, 0], toMetre: 1e-3 };
    const f = new Floor().house(0, 0, 8000, 6000, { s: [[1000, 2500]] });
    /** 축이 벽에서 reach(m)만큼 나온 격자 */
    const south = (reach: number): number[] => {
      const line = (tag: string, ...points: number[]) => ({ tag, points });
      const grids = gridAxes([{ id: 9, axes: [line('1', 0.1, -reach, 0, 0.1, 6 + reach, 0), line('2', 7.9, -reach, 0, 7.9, 6 + reach, 0), line('A', -reach, 0.1, 0, 8 + reach, 0.1, 0), line('B', -reach, 5.9, 0, 8 + reach, 5.9, 0)] }], cut, 2);
      const d = wallDims({ ...f.plan(), grids }, cut, 2)!;
      expect(rows(d)).toEqual(['0° 1000 1500 5500', '0° 8000', '0° 8000', '90° 6000', '90° 6000']);
      const taken = grids.flatMap((g) => [...g.tags, ...g.dims!.texts]).filter((t) => t.y < 0 && t.x > 0 && t.x < 8000);
      const mine = d.texts.filter((t) => t.y < 0 && !t.turn);
      expect(mine.filter((t) => taken.some((o) => Math.abs(t.y - o.y) < (t.height + o.height) / 2 && Math.abs(t.x - o.x) < (t.width + o.width) / 2))).toEqual([]);
      return [Math.max(...mine.map((t) => t.y)), Math.min(...taken.map((t) => t.y))];
    };
    // 축이 넉넉히 나와 있으면 벽과 축 이름 사이에, 0.6 m만 나와 있으면 격자 치수의 바깥에
    const [near, wide] = [south(0.6), south(2.5)];
    expect([near[0]! < near[1]!, wide[0]! > -1500]).toEqual([true, true]);
  });

  describe('위쪽에 파선으로 그린 처마(89차)', () => {
    const cut = { shift: [0, 0, 0], toMetre: 1e-3 };
    const f = new Floor().house(0, 0, 8000, 6000, { s: [[1000, 2500]] }).wall(3000, 200, 3200, 5800);
    /** 벽에서 저마다 이만큼(mm) 나온 지붕과 가운데의 용마루. 서 · 남 · 동 · 북 */
    const roof = (w: number, s: number, e: number, n: number): NonNullable<PlanCut['overhead']> => [{ id: 90, layer: 'IfcSlab', lines: [{ points: [-w, -s, 8000 + e, -s, 8000 + e, 6000 + n, -w, 6000 + n], closed: true }, { points: [-w, 3000, 8000 + e, 3000], closed: false }] }];
    const segs = (list: NonNullable<PlanCut['overhead']>): [P2, P2][] => list.flatMap((x) => x.lines).flatMap(({ points: p, closed }) => Array.from({ length: p.length / 2 - (closed ? 0 : 1) }, (_, i): [P2, P2] => [[p[i * 2]!, p[i * 2 + 1]!], [p[(i * 2 + 2) % p.length]!, p[(i * 2 + 3) % p.length]!]]));
    /** 파선이 지나는 글. 파선은 모두 가로나 세로다 */
    const crossed = (texts: readonly { text: string; x: number; y: number; width: number; height: number; turn?: number }[], over: NonNullable<PlanCut['overhead']>): string[] =>
      texts.filter((t) => ((w, h) => segs(over).some(([p, q]) => Math.min(p[0], q[0]) < t.x + w && Math.max(p[0], q[0]) > t.x - w && Math.min(p[1], q[1]) < t.y + h && Math.max(p[1], q[1]) > t.y - h))((t.turn ? t.height : t.width) / 2, (t.turn ? t.width : t.height) / 2)).map((t) => t.text);
    const plain = wallDims(f.plan(), cut, 2)!;

    it('줄이 파선에 걸치는 쪽만 처마 밖으로 0.5 m를 띄우고, 값과 줄의 수는 그대로다', () => {
      for (const over of [roof(300, 600, 300, 600), roof(100, 900, 1300, 2000), roof(420, 500, 0, 700)]) {
        expect(crossed(plain.texts, over)).not.toEqual([]);
        const d = wallDims({ ...f.plan(), overhead: over }, cut, 2)!;
        expect([crossed(d.texts, over), rows(d), d.sides]).toEqual([[], rows(plain), plain.sides]);
      }
      // 남쪽의 첫 줄은 벽에서 0.6 m인 처마에서 0.5 m 더 밖이고, 벽에서 처마를 지나 보조선이 이어진다
      const { lines, texts } = wallDims({ ...f.plan(), overhead: roof(300, 600, 300, 600) }, cut, 2)!;
      const south = lines.filter(({ points: p }) => p.length === 4 && p[0] === p[2] && p[0] === 0 && Math.max(p[1]!, p[3]!) < 0).map(({ points: p }) => [Math.max(p[1]!, p[3]!), Math.min(p[1]!, p[3]!)].map(Math.round));
      expect(Math.max(...texts.filter((t) => t.y < 0 && !t.turn).map((t) => t.y + t.height / 2))).toBeLessThan(-600);
      expect(south.some(([a, b]) => a! > -600 && b! < -600)).toBe(true);
    });

    it('줄에 걸치지 않는 파선(집 안의 보, 벽면에서 끝난 지붕, 줄보다 먼 것)은 아무것도 바꾸지 않는다', () => {
      for (const over of [roof(0, 0, 0, 0), roof(-500, -500, -500, -500), roof(9000, 9000, 9000, 9000).map((e) => ({ ...e, lines: e.lines.slice(0, 1) })), []]) expect(wallDims({ ...f.plan(), overhead: over }, cut, 2)).toEqual(plain);
    });

    it('처마 밖으로 옮기면 이웃한 건물과 겹치는 쪽은 옮기지 않고 전의 자리에 둔다', () => {
      const pair = new Floor().house(0, 0, 8000, 6000).house(0, -7800, 8000, 6000);
      const over = roof(300, 600, 300, 600);
      const [was, now] = [[], over].map((x) => wallDims({ ...pair.plan(), overhead: x }, cut, 2)!);
      expect([now!.sides, rows(now!)]).toEqual([was!.sides, rows(was!)]);
    });

    it('축 이름은 축을 따라 처마 밖으로 밀고 선으로 잇는다. 축 치수도 그 밖이다. 걸치지 않으면 그대로다', () => {
      const axes = (reach: number) => [{ id: 9, axes: [['1', 0.1, -reach, 0.1, 6 + reach], ['2', 7.9, -reach, 7.9, 6 + reach], ['A', -reach, 0.1, 8 + reach, 0.1], ['B', -reach, 5.9, 8 + reach, 5.9]].map(([tag, a, b, c, d]) => ({ tag: String(tag), points: [a, b, 0, c, d, 0] as number[] })) }];
      const over = roof(600, 600, 600, 600);
      const of = (reach: number, x = over) => gridAxes(axes(reach), cut, 2, undefined, x)[0]!;
      const [was, now] = [of(0.45, []), of(0.45)];
      expect([crossed(was.tags, over).length, crossed([...now.tags, ...now.dims!.texts], over), now.leads?.length, now.dims!.texts.map((t) => t.text)]).toEqual([8, [], 8, was.dims!.texts.map((t) => t.text)]);
      expect(now.tags.map((t, i) => (Math.abs(t.x - was.tags[i]!.x) < 1e-6 ? 'y' : 'x')).join('')).toBe('yyyyxxxx');
      expect(of(2)).toEqual(of(2, []));
      // 건물 속에서 용마루를 따라 끝나는 축의 이름은 멀리 밀지 않는다
      const ridge = [{ id: 9, axes: [{ tag: 'C', points: [2, 3, 0, 5, 3, 0] }] }];
      expect(gridAxes(ridge, cut, 2, undefined, roof(9000, 600, 9000, 600))).toEqual(gridAxes(ridge, cut, 2));
    });
  });

  it('알림은 둔 수와 두지 못한 까닭을 말한다', () => {
    const say = (sides: number, values: number, bare: number, loose: number): string[] => wallsText({ sides, values, bare, loose }).map(([k, t]) => `${k}: ${t.split('.')[0]}`);
    expect(say(4, 16, 0, 0)).toEqual(['info: 건물의 바깥 4쪽에 벽 치수 16개를 넣었습니다']);
    expect(say(3, 9, 2, 1)).toEqual(['info: 건물의 바깥 3쪽에 벽 치수 9개를 넣었습니다', 'warn: 바깥벽의 2개 면에는 치수를 넣지 않았습니다', 'warn: 벽 1개는 건물을 두르지 않아 어느 쪽이 바깥인지 알 수 없습니다']);
    expect(say(0, 0, 0, 0)).toEqual(['warn: 이 층의 절단 높이에서 잘린 벽이 없어 벽 치수를 넣지 않았습니다']);
    expect(wallDims({ elements: [], fills: [] }, { shift: [0, 0, 0], toMetre: 1 }, 5)).toBeNull();
  });
});

describe('절단면의 해치', () => {
  /** 상자 [x0, x1] × [y0, y1] × [z0, z1]의 닫힌 그물 */
  const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => ({
    positions: Float32Array.from([x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1]),
    indices: Uint32Array.from([[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]].flatMap(([a, b, c, d]) => [a!, b!, c!, a!, c!, d!])),
    closed: true,
  });

  it('절단 평면과 꼭 같은 높이에 놓인 면은 층마다 같게 센다: 바닥에서 1.2 m인 창턱 위는 뚫리고, 윗면이 1.2 m인 가구는 잘리지 않는다', () => {
    // float32의 1.2는 1.2보다 크고 4.2는 4.2보다 작다. 창턱 아래의 벽(0 ~ 1.2)과 1.2에서 시작하는 선반
    const cut = [0, 3, 6, 9, 30].map((floor) => {
      const el = (id: number, z0: number, z1: number) => ({ id, layer: 'IfcWall', meshes: [box(id, 0, floor + z0, id + 0.5, 1, floor + z1)] });
      return cutPlan([el(1, 0, 1.2), el(2, 1.2, 2), el(3, 0, 1.201), el(4, 1.201, 2)], { z: floor + 1.2, shift: [0, 0, 0], toMetre: 1 }).elements.map((e) => e.id).join();
    });
    expect(cut).toEqual(['2,3', '2,3', '2,3', '2,3', '2,3']);
  });

  it('맞닿은 두 입체의 고리는 점이 float32로 반올림돼도 따로 닫힌다', () => {
    // 830 × 185에서 380 × 122를 파낸 켜와, 그 위에 맞닿아 옆으로 더 긴 10 mm 켜(mm). 맞닿은 변은 두 입체가 거꾸로 지난다
    const layer: P2[] = [[810, 460], [1020, 460], [1020, 582], [1400, 582], [1400, 460], [1640, 460], [1640, 645], [810, 645]];
    const thin: P2[] = [[340, 645], [1640, 645], [1640, 655], [340, 655]];
    const off = Array.from({ length: 24 }, (_, i) => i * 15 + 3.7).flatMap((deg) => {
      const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
      const at = ([x, y]: P2): P2 => [Math.fround((x * c - y * s) / 1000), Math.fround((x * s + y * c) / 1000)];
      const seg = [thin, layer].flatMap((p) => p.flatMap((q, i) => [...at(q), ...at(p[(i + 1) % p.length]!)]));
      const areas = traceLoops(seg, 2e-6).map((l) => Math.round(loopArea(l) * 1e6)).sort((a, b) => a - b);
      return areas.join() === '13000,107190' ? [] : [[deg, areas]];
    });
    expect(off).toEqual([]);
  });
});
