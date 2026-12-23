/** 개구부끼리 겹치거나 맞닿은 벽(57차): 닫힌 채로 남고, 부피와 겉넓이가 손셈과 같은지 */
import { describe, expect, it } from 'vitest';
import { random } from '../../worker/layercases';
import { areaOf, closedOf, productOf, run, volumeOf } from './helpers';
import { dice, type Hole, type Put, rect, round, SHAPES, skinLeft, volumeLeft, type Wall, wallText } from './touching';

const PLAIN: Put = { unit: 1e-3, turn: 0, at: [0, 0, 0], through: false, loose: false };
const wall = (holes: Hole[]): Wall => ({ long: 4500, thick: 300, high: 3200, holes });
/** 어긋난 것들(없으면 빈 목록). slack은 받는 부피의 어긋남(m³). 0이 아니면 겉넓이는 보지 않는다(메운 틈의 양쪽 면이 답에는 있다) */
function wrong(w: Wall, put: Put, slack = 0): string[] {
  const shift = put.at.map((v) => v * 1e-3) as [number, number, number];
  const { batch } = run(wallText(w, put), 'IFC4', { lengthToMetre: put.unit, shift });
  const out: string[] = [];
  if (batch.warnings.length || productOf(batch).status !== 'ok') out.push(`알림 ${batch.warnings.map((x) => x.code)}`);
  if (closedOf(batch).join() !== 'true') out.push('열림');
  const near = (got: number, want: number): boolean => Math.abs(got - want) <= 1e-5 * want + slack;
  if (!near(volumeOf(batch), volumeLeft(w))) out.push(`부피 ${volumeOf(batch)} ≠ ${volumeLeft(w)}`);
  if (!slack && w.holes.every((h) => h.ring.length === 4) && !near(areaOf(batch), skinLeft(w))) out.push(`겉넓이 ${areaOf(batch)} ≠ ${skinLeft(w)}`);
  return out;
}

describe('개구부끼리 겹치거나 맞닿은 벽(57차)', () => {
  it('답의 셈: 겹친 두 상자와 벽 밖으로 넘친 상자를 손으로 센 값', () => {
    const w: Wall = { long: 1000, thick: 100, high: 1000, holes: [{ ring: rect(100, 500, 100, 500), y: [0, 100] }, { ring: rect(300, 700, 300, 1200), y: [-20, 40] }] };
    // 0.4 × 0.4 × 0.1 + (0.4 × 0.7 − 0.2 × 0.2) × 0.04
    expect(volumeLeft(w)).toBeCloseTo(0.1 - 0.016 - 0.0096, 12);
    expect(skinLeft({ ...w, holes: [{ ring: rect(100, 500, 100, 500), y: [0, 100] }] })).toBeCloseTo(2 * (1 - 0.16) + 4 * 0.1 + 4 * 0.4 * 0.1, 12);
  });

  const each: [string, Hole[], Partial<Put>?][] = [
    ['뚫린 창 안에 다시 적은 얕은 홈', [{ ring: rect(800, 1810, 720, 1580), y: [-50, 350] }, { ring: rect(1510, 1740, 1120, 1180), y: [-50, 170] }]],
    ['앞에서 판 자리를 뒤에서 마저 판 문', [{ ring: rect(630, 1820, 0, 810), y: [0, 270] }, { ring: rect(630, 1820, 0, 810), y: [270, 300] }]],
    ['맞닿은 두 샤프트 사이에 두께 없는 막이 남지 않음', [{ ring: rect(1320, 1510, 220, 900), y: [0, 350] }, { ring: rect(650, 1320, 220, 900), y: [-100, 300] }], { through: true, unit: 0.3048, loose: true, turn: 0.7 }],
    ['문틀 위의 아치', [{ ring: rect(1500, 2500, 0, 1500), y: [0, 300] }, { ring: round(2000, 1500, 500), y: [0, 300] }]],
    ['같은 중심의 슬리브와 넓은 홈', [{ ring: round(2000, 1500, 150), y: [0, 300] }, { ring: round(2000, 1500, 250), y: [-50, 60] }]],
    ['서로 접한 원 넷(가운데에 떨어진 심이 남음)', [[0, -1], [1, 0], [0, 1], [-1, 0]].map(([a, b]) => ({ ring: round(2000 + 350 * a!, 1500 + 350 * b!, 350, 12), y: [-50, 350] }))],
    ['아치의 꼭대기에 접한 고창', [{ ring: round(2450, 1620, 505, 12), y: [-50, 350] }, { ring: rect(1945, 2955, 2125, 2325), y: [-50, 350] }, { ring: rect(1945, 2955, 0, 1620), y: [-50, 350] }], { unit: 1 }],
  ];
  it.each(each)('%s', (_, holes, put) => expect(wrong(wall(holes), { ...PLAIN, ...put })).toEqual([]));

  /** 꼴마다 여섯 씨. 앞쪽은 고치기 전에 열리거나 부피·겉넓이가 틀리거나 비던 것이다 */
  const SEEDS: [string, number[]][] = [
    ['한 개구부가 다른 개구부 안에 통째로 듦', [7, 11, 36, 155, 1, 2]],
    ['모서리나 띠로 겹침', [71, 239, 1, 2, 3, 4]],
    ['한 면에서 맞닿음', [4, 16, 11, 32, 1, 2]],
    ['변에서만 맞닿음', [47, 65, 1, 2, 3, 4]],
    ['같은 자리의 둘', [11, 13, 35, 299, 1, 2]],
    ['앞뒤에서 파서 속에서 맞닿음', [1, 2, 6, 23, 3, 4]],
    ['셋이 이어짐', [7, 14, 17, 23, 39, 1]],
    ['넷이 한곳에서', [8, 11, 12, 20, 23, 25]],
    ['네모와 원: 아치 · 모서리 · 속 · 접함', [22, 23, 31, 35, 1, 2]],
    ['원과 원: 같은 중심 · 접함 · 겹침', [7, 12, 19, 20, 1, 2]],
    ['원 넷이 서로 접함', [13, 37, 44, 71, 1, 2]],
    ['아치 문 위의 고창과 옆의 구멍', [47, 71, 1, 2, 3, 4]],
  ];
  it.each(SEEDS)('무작위: %s', (kind, seeds) => {
    const bad: string[] = [];
    let n = 0;
    for (const seed of seeds) {
      const r = random(seed * 7919 + kind.length * 104729);
      const holes = SHAPES[kind]!(dice(r));
      for (const through of [false, true]) {
        const [unit, turn, far] = [[1e-3, 1, 0.3048][seed % 3]!, seed % 2 ? r() * 6 : 0, seed % 4 === 3];
        const got = wrong(wall(holes), { unit, turn, at: far ? [2.1e8, 5.5e8, 3e4] : [0, 0, 0], through, loose: seed % 6 > 3 });
        n++;
        if (got.length) bad.push(`${seed} ${through} ${got}`);
      }
    }
    expect(bad).toEqual([]);
    expect(n).toBe(12);
  });

  it('개구부가 허용 거리의 언저리만큼 어긋나도 닫힌다(0.01 nm ~ 1 µm)', () => {
    const bad: string[] = [];
    const kinds = Object.keys(SHAPES);
    for (let i = 0; i < 48; i++) {
      const r = random(i * 6151 + 5);
      const off = 10 ** (-8 + (i % 6));
      const holes = SHAPES[kinds[i % kinds.length]!]!(dice(r)).map(({ ring, y }): Hole => {
        const [a, b] = [(r() - 0.5) * off, (r() - 0.5) * off];
        return { ring: ring.map(([x, z]) => [x + a, z + b]), y };
      });
      const got = wrong(wall(holes), { ...PLAIN, through: i % 4 === 0 }, 1e-7);
      if (got.length) bad.push(`${i} ${off} ${got}`);
    }
    expect(bad).toEqual([]);
  });
});
