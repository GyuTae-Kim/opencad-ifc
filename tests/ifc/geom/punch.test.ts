/** 곧게 지나는 개구부를 면에서 한 번에 뚫기(70차). 답은 손셈이다: 끝까지 지나는 구멍 하나는 부피를 넓이 × 두께만큼 빼고, 겉넓이를 두 면의 구멍만큼 빼고 둘레 × 두께만큼 더한다 */
import { describe, expect, it, vi } from 'vitest';
import { identity, type V3 } from '../../../src/kernel/math';
import { type Bar, barsOf, Shell } from '../../../src/ifc/geom/boolean/punch';
import { extrudeRegions } from '../../../src/ifc/geom/extrude';
import { areaOf, closedOf, meshOf, product, productOf, run, volumeOf } from './helpers';
import { area, type Hole, type P2, type Put, rect, round, volumeLeft, type Wall, wallText } from './touching';

const PLAIN: Put = { unit: 1e-3, turn: 0, at: [0, 0, 0], through: false, loose: false };
const wall = (holes: Hole[]): Wall => ({ long: 4500, thick: 300, high: 3200, holes });
const all: [number, number] = [-50, 350];
const girth = (r: P2[]): number => r.reduce((s, p, i) => s + Math.hypot(r[(i + 1) % r.length]![0] - p[0], r[(i + 1) % r.length]![1] - p[1]), 0);
/** 서로 닿지 않고 끝까지 지나는 구멍들만 있을 때의 겉넓이(m²) */
const skin = ({ long: l, thick: t, high: h, holes }: Wall): number => (2 * (l * t + t * h + h * l) + holes.reduce((s, { ring }) => s + girth(ring) * t - 2 * area(ring), 0)) * 1e-6;
/** 시계를 볼 때마다 1 ms가 간다: 시간 한도를 시간이 아니라 시계를 본 수로 센다 */
function ticking<T>(work: () => T): T {
  let t = 0;
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => t++);
  try {
    return work();
  } finally {
    clock.mockRestore();
  }
}
const shown = (w: Wall, put: Partial<Put> = {}, budgetMs = 1e6) => {
  const p = { ...PLAIN, ...put };
  return run(wallText(w, p), 'IFC4', { lengthToMetre: p.unit, shift: p.at.map((v) => v * 1e-3) as V3, budgetMs }).batch;
};

describe('곧게 지나는 개구부(70차)', () => {
  it('둥근 슬리브 열둘을 낸 벽도 제품당 시간 안에 모두 뚫린다', () => {
    const w = wall(Array.from({ length: 12 }, (_, i) => ({ ring: round(400 + (i % 6) * 700, 700 + Math.floor(i / 6) * 1200 + (i % 3) * 50, 150, 48), y: all })));
    const batch = ticking(() => shown(w, {}, 6));
    expect([batch.warnings, productOf(batch).status, closedOf(batch)]).toEqual([[], 'ok', [true]]);
    expect(volumeOf(batch)).toBeCloseTo(volumeLeft(w), 6);
    expect(areaOf(batch)).toBeCloseTo(skin(w), 5);
  });

  const lot = Array.from({ length: 130 }, (_, i): Hole => ({ ring: rect(50 + (i % 26) * 170, 150 + (i % 26) * 170, 100 + Math.floor(i / 26) * 600, 300 + Math.floor(i / 26) * 600), y: all }));
  it('시간이 모자라면 앞의 것을 뚫고 나머지를 알린다', () => {
    const [some, whole] = [ticking(() => shown(wall(lot), {}, 1)), shown(wall(lot))];
    expect(some.warnings.map((w) => w.code)).toEqual(['time-budget']);
    expect(volumeOf(some)).toBeCloseTo(volumeLeft(wall([])) - 128 * 0.1 * 0.2 * 0.3, 6);
    expect(volumeOf(whole)).toBeCloseTo(volumeLeft(wall([])) - 130 * 0.1 * 0.2 * 0.3, 6);
    expect(closedOf(some).concat(closedOf(whole))).toEqual([true, true]);
  });

  it('바닥까지 닿는 문을 자르다 시간을 넘겨도 창과 슬리브는 뚫린다', () => {
    const doors = [0, 1, 2, 3].map((i): Hole => ({ ring: rect(100 + i * 1000, 900 + i * 1000, 0, 2000), y: all }));
    const high = [{ ring: rect(500, 1500, 2300, 2900), y: all }, { ring: round(2500, 2600, 150), y: all }] as Hole[];
    const batch = ticking(() => shown(wall([...doors, ...high]), {}, 3));
    expect(batch.warnings.map((w) => w.code)).toEqual(['time-budget']);
    const doorsCut = [0, 1, 2, 3, 4].filter((n) => Math.abs(volumeOf(batch) - volumeLeft(wall([...doors.slice(0, n), ...high]))) < 1e-5);
    expect(doorsCut).toEqual([2]);
    expect(closedOf(batch)).toEqual([true]);
  });

  const ring = round(1000, 1000, 150);
  const each: [string, Hole[], Partial<Put>?][] = [
    ['1 mm 떨어진 두 구멍', [{ ring, y: all }, { ring: round(1301, 1000, 150), y: all }]],
    ['가장자리에서 1 mm 안쪽', [{ ring: round(151, 1000, 150), y: all }, { ring: rect(3000, 4499, 1, 3199), y: all }]],
    ['두께와 똑같은 길이', [{ ring, y: [0, 300] }, { ring: rect(2000, 2500, 900, 2000), y: [0, 300] }]],
    ['변의 가운데에 점이 있는 오목한 창', [{ ring: [[1000, 1000], [1400, 1000], [2000, 1000], [2000, 1300], [1300, 1300], [1300, 2000], [1000, 2000]], y: all }]],
    ['돌아간 벽과 측량 좌표', [{ ring, y: all }, { ring: rect(2000, 2500, 900, 2000), y: all }], { turn: 0.7, at: [2.1e8, 5.5e8, 3e4], loose: true }],
    ['피트로 적은 바닥판', [{ ring, y: all }, { ring: rect(2000, 2500, 900, 2000), y: all }], { through: true, unit: 0.3048, turn: 2 }],
  ];
  it.each(each)('%s: 부피와 겉넓이', (_, holes, put) => {
    const batch = shown(wall(holes), put);
    const gone = holes.reduce((s, h) => s + area(h.ring) * 300, 0) * 1e-9;
    expect([batch.warnings, closedOf(batch)]).toEqual([[], [true]]);
    expect(volumeOf(batch)).toBeCloseTo(4.5 * 0.3 * 3.2 - gone, 5);
    expect(areaOf(batch)).toBeCloseTo(skin(wall(holes)), 4);
  });

  it('두께보다 1 mm 짧은 개구부는 막힌 구멍으로 남는다', () => {
    const batch = shown(wall([{ ring, y: [-50, 299] }]));
    expect(volumeOf(batch)).toBeCloseTo(4.5 * 0.3 * 3.2 - area(ring) * 299e-9, 6);
    expect(areaOf(batch)).toBeCloseTo((2 * (4500 * 300 + 300 * 3200 + 3200 * 4500) + girth(ring) * 299) * 1e-6, 5);
  });

  it('구조 바닥과 마감을 따로 적은 바닥판은 두 입체가 모두 뚫린다', () => {
    const slab = (id: number, z: number, h: number) => `#${id}=IFCEXTRUDEDAREASOLID(#${id + 1},#${id + 2},#2,${h});
#${id + 1}=IFCRECTANGLEPROFILEDEF(.AREA.,$,#9,4.,3.);
#${id + 2}=IFCAXIS2PLACEMENT3D(#${id + 3},$,$);
#${id + 3}=IFCCARTESIANPOINT((0.,0.,${z}));`;
    const shaft = `#190=IFCRELVOIDSELEMENT('gv',$,$,$,#100,#200);
#200=IFCOPENINGELEMENT('go',$,'O',$,$,#7,#201,$,$);
#201=IFCPRODUCTDEFINITIONSHAPE($,$,(#202));
#202=IFCSHAPEREPRESENTATION(#6,'Body','SweptSolid',(#203));
#203=IFCEXTRUDEDAREASOLID(#204,#205,#2,1.);
#204=IFCRECTANGLEPROFILEDEF(.AREA.,$,#9,0.5,0.5);
#205=IFCAXIS2PLACEMENT3D(#206,$,$);
#206=IFCCARTESIANPOINT((0.,0.,-0.5));`;
    const { batch } = run(product(`${slab(110, 0, 0.2)}\n${slab(120, 0.2, 0.06)}\n${shaft}`, '#110,#120', { cls: 'IFCSLAB' }));
    expect(volumeOf(batch)).toBeCloseTo((12 - 0.25) * 0.26, 6);
    expect(productOf(batch).status).toBe('ok');
  });

  it('둥근 구멍의 옆면은 매끈하고 벽면과 만나는 곳은 각진다', () => {
    const batch = shown(wall([{ ring: round(1000, 1000, 150, 24), y: all }]));
    const m = meshOf(batch, productOf(batch).pieces[0]!.mesh);
    let [side, off] = [0, 0];
    for (let v = 0; v < m.positions.length / 3; v++) {
      const [x, z] = [m.positions[v * 3]! - 1, m.positions[v * 3 + 2]! - 1];
      const n = [0, 1, 2].map((k) => m.normals[v * 4 + k]! / 127);
      if (Math.abs(Math.hypot(x, z) - 0.15) > 1e-5) continue;
      // 벽면의 법선이거나, 재료에서 구멍의 가운데를 보는 법선이다
      if (Math.abs(n[1]!) > 0.99) continue;
      side++;
      if (-(n[0]! * x + n[2]! * z) / 0.15 < 0.99) off++;
    }
    expect([side, off]).toEqual([48, 0]);
  });
});

describe('한 번에 뚫을 수 있는 개구부 고르기(70차)', () => {
  const box: P2[] = [[0, 0], [4000, 0], [4000, 300], [0, 300]];
  const host = extrudeRegions([{ outer: box, holes: [] }], null, [0, 0, 3000]);
  const bar = (r: P2[], y0: number, d: V3) => ({ bars: [{ ring: r.map(([x, z]): V3 => [x, y0, z]), d }] });
  /** 바닥에서 위로 민 상자로 적은 창 */
  const tall = (x0: number, x1: number, y0: number, y1: number, z0: number, h: number) => {
    const m = identity();
    m[14] = z0;
    return { bars: barsOf({ regions: [{ outer: rect(x0, x1, y0, y1), holes: [] }], m, dir: [0, 0, h] }, identity(), 1e-6) };
  };
  const disc = (x: number, z: number, r = 150) => round(x, z, r, 16);
  const through: V3 = [0, 400, 0];
  const cases: [string, { bars: Bar[] }[], boolean[]][] = [
    ['곧게 지남(고리의 두 방향, 뒤에서 앞으로)', [bar(disc(500, 500), -50, through), bar(disc(1500, 500).reverse(), -50, through), bar(disc(2500, 500), 350, [0, -400, 0])], [true, true, true]],
    ['0.5°와 30° 기움', [bar(disc(500, 500), -50, [3.5, 400, 0]), bar(disc(1500, 500), -50, [0, 400, 231])], [true, true]],
    ['면을 스치듯 지남', [bar(disc(500, 1500), -50, [5000, 400, 0])], [false]],
    ['두께와 같음 · 1 nm 짧음 · 1 mm 짧음', [bar(disc(500, 500), 0, [0, 300, 0]), bar(disc(1500, 500), 0, [0, 300 - 1e-6, 0]), bar(disc(2500, 500), 0, [0, 299, 0])], [true, true, false]],
    ['속에서 시작함 · 속에 갇힘 · 벽 밖', [bar(disc(500, 500), 100, through), bar(disc(1500, 500), 100, [0, 100, 0]), bar(disc(2500, 500), 400, through)], [false, false, false]],
    ['가장자리: 1 mm 안 · 닿음 · 걸침 · 밖', [bar(disc(500, 151), -50, through), bar(disc(1500, 150), -50, through), bar(disc(2500, 100), -50, through), bar(disc(3500, -200), -50, through)], [true, false, false, false]],
    ['서로: 1 mm 떨어짐 · 닿음 · 하나가 속에 듦', [bar(disc(500, 500), -50, through), bar(disc(801, 500), -50, through), bar(disc(1500, 500), -50, through), bar(disc(1800, 500), -50, through), bar(disc(2700, 500), -50, through), bar(disc(2700, 500, 50), -50, through)], [true, true, false, false, false, false]],
    ['엇갈린 두 방향과 떨어진 것', [bar(disc(500, 500), -50, through), { bars: [{ ring: rect(480, 520, 130, 170).map(([x, y]): V3 => [x, y, -50]), d: [0, 0, 3100] }] }, bar(disc(1500, 500), -50, through)], [false, false, true]],
    ['위로 민 상자: 창 · 두께에서 1 mm 모자람 · 바닥까지 닿음', [tall(500, 1500, -50, 350, 900, 1200), tall(2000, 2500, -50, 299, 900, 1200), tall(3000, 3500, -50, 350, 0, 2000)], [true, false, false]],
    ['넓이가 없는 고리', [bar([[500, 500], [600, 500], [700, 500]], -50, through)], [false]],
  ];
  it.each(cases)('%s', (_, items, want) => {
    const { holes, others } = new Shell(host, 1e-6).plan(items);
    expect(items.map((x) => holes.some((h) => h.of === x))).toEqual(want);
    expect(others).toEqual(items.filter((_x, i) => !want[i]));
  });
});
