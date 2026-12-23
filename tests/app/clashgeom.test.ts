/**
 * 간섭 셈(43차): 손으로 깊이를 아는 그물로 견준다. 깊이 = 겹친 부분 안에 드는 가장 큰 공의 지름.
 */
import type { Mesh3d } from 'opencad-viewer3d';
import { describe, expect, it } from 'vitest';
import { BoxTree, clashOf, finish, shapeOf, tally, type Clash } from '../../src/app/clashgeom';
import { gapOf, pairs, reaches, type Gap } from '../../src/app/gapgeom';

type P3 = [number, number, number];
/** 점을 옮기는 함수(돌리기·반올림) */
type Turn = (p: P3) => P3;
const plain: Turn = (p) => p;
/** 수직축으로 돌리고 옮긴 뒤 소수 자릿수로 반올림 */
const spin = (deg: number, at: P3 = [0, 0, 0], digits?: number): Turn => {
  const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
  const r = (v: number): number => (digits === undefined ? v : Number(v.toFixed(digits)));
  return ([x, y, z]) => [r(x * c - y * s + at[0]), r(x * s + y * c + at[1]), r(z + at[2])];
};

let id = 0;
function mesh(points: P3[], faces: number[][], o: Partial<Mesh3d> = {}, to: Turn = plain): Mesh3d {
  const pos: number[] = [];
  const idx: number[] = [];
  for (const f of faces) {
    const base = pos.length / 3;
    for (const i of f) pos.push(...to(points[i]!));
    for (let k = 1; k + 1 < f.length; k++) idx.push(base, base + k, base + k + 1);
  }
  return { id: `m${id++}`, positions: Float32Array.from(pos), indices: Uint32Array.from(idx), closed: true, color: [1, 1, 1, 1], ...o } as Mesh3d;
}
const BOX = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]];
/** 상자 [자리, 크기] */
function box(at: P3, size: P3, to: Turn = plain, o: Partial<Mesh3d> = {}, faces = BOX): Mesh3d {
  return mesh([0, 1, 2, 3, 4, 5, 6, 7].map((i) => [at[0] + (i & 1 ? size[0] : 0), at[1] + (i & 2 ? size[1] : 0), at[2] + (i & 4 ? size[2] : 0)]), faces, o, to);
}
/** y축으로 뻗은 각기둥(원을 n조각으로 — 꼭짓점이 반지름 위) */
function pipe(x: number, z: number, r: number, y0: number, y1: number, n = 32, to: Turn = plain, o: Partial<Mesh3d> = {}): Mesh3d {
  const pts: P3[] = [];
  for (const y of [y0, y1]) for (let i = 0; i < n; i++) pts.push([x + r * Math.cos((2 * Math.PI * i) / n), y, z + r * Math.sin((2 * Math.PI * i) / n)]);
  const faces = [Array.from({ length: n }, (_, i) => i), Array.from({ length: n }, (_, i) => 2 * n - 1 - i), ...Array.from({ length: n }, (_, i) => [i, n + i, n + ((i + 1) % n), (i + 1) % n])];
  return mesh(pts, faces, o, to);
}
/** 가로 L·두께 t·높이 h인 벽에 [x0, x1]×[z0, z1] 구멍들(두께를 뚫음) — 구멍마다 네 옆면 */
function holed(L: number, t: number, h: number, holes: [number, number, number, number][], to: Turn = plain): Mesh3d {
  const xs = [...new Set([0, L, ...holes.flatMap((q) => [q[0], q[1]])])].sort((a, b) => a - b);
  const zs = [...new Set([0, h, ...holes.flatMap((q) => [q[2], q[3]])])].sort((a, b) => a - b);
  const open = (i: number, k: number): boolean => i < 0 || k < 0 || i > xs.length - 2 || k > zs.length - 2 || holes.some((q) => xs[i]! >= q[0] && xs[i + 1]! <= q[1] && zs[k]! >= q[2] && zs[k + 1]! <= q[3]);
  const pts: P3[] = [];
  const at = (i: number, y: number, k: number): number => pts.push([xs[i]!, y, zs[k]!]) - 1;
  const faces: number[][] = [];
  for (let i = 0; i < xs.length - 1; i++)
    for (let k = 0; k < zs.length - 1; k++) {
      if (open(i, k)) continue;
      faces.push([at(i, 0, k), at(i + 1, 0, k), at(i + 1, 0, k + 1), at(i, 0, k + 1)], [at(i, t, k), at(i, t, k + 1), at(i + 1, t, k + 1), at(i + 1, t, k)]);
      if (open(i - 1, k)) faces.push([at(i, 0, k), at(i, 0, k + 1), at(i, t, k + 1), at(i, t, k)]);
      if (open(i + 1, k)) faces.push([at(i + 1, 0, k), at(i + 1, t, k), at(i + 1, t, k + 1), at(i + 1, 0, k + 1)]);
      if (open(i, k - 1)) faces.push([at(i, 0, k), at(i, t, k), at(i + 1, t, k), at(i + 1, 0, k)]);
      if (open(i, k + 1)) faces.push([at(i, 0, k + 1), at(i + 1, 0, k + 1), at(i + 1, t, k + 1), at(i, t, k + 1)]);
    }
  return mesh(pts, faces, {}, to);
}

const clash = (a: Mesh3d | Mesh3d[], b: Mesh3d | Mesh3d[], least = 0.003): Clash | null => finish(clashOf(finish(shapeOf([a].flat())), finish(shapeOf([b].flat())), least));
/** 깊이(mm)와 갈래 */
const seen = (a: Mesh3d | Mesh3d[], b: Mesh3d | Mesh3d[], least?: number): [number, string] | null => {
  const [p, q] = [clash(a, b, least), clash(b, a, least)];
  // 어느 쪽을 먼저 주어도 같은 깊이
  expect(q ? q.depth : null).toEqual(p ? expect.closeTo(p.depth, 3) : null);
  return p && [Math.round(p.depth * 1e4) / 10, p.kind];
};

describe('깊이를 아는 두 입체', () => {
  it('축에 나란한 상자 둘은 가장 얇은 겹침 폭이고, 그 자리는 겹친 곳 안이다', () => {
    const [a, b] = [box([0, 0, 0], [2, 1, 1]), box([1.95, 0.2, 0.3], [2, 1, 1])];
    expect(seen(a, b)).toEqual([50, 'cross']);
    const c = clash(a, b)!;
    expect(c.at[0]).toBeCloseTo(1.975, 6);
    expect(c.at[1] > 0.2 && c.at[1] < 1 && c.at[2] > 0.3 && c.at[2] < 1).toBe(true);
  });
  it('둘을 함께 돌려도 같은 깊이다', () => {
    for (const deg of [17, 45, 133]) expect(seen(box([0, 0, 0], [2, 1, 1], spin(deg)), box([1.95, 0.2, 0.3], [2, 1, 1], spin(deg)))![0]).toBe(50);
  });
  it('45° 돌린 모서리가 d만큼 파고들면 2(√2 − 1)·d다(직각 쐐기와 면 사이에 드는 공)', () => {
    // 모서리가 x = 1.9에 닿게: 1 m 상자를 45° 돌리면 왼쪽 끝이 x = 0
    const d = 0.1;
    expect(seen(box([0, -2, 0], [2, 5, 1]), box([0, 0, 0], [1, 1, 1], spin(45, [2 - d + Math.SQRT1_2, 0, 0])))![0]).toBeCloseTo(2000 * (Math.SQRT2 - 1) * d, 1);
  });
  it('맞닿은 것은 부딪힘이 아니다: 면·모서리, 돌린 것, 좌표를 셋째~다섯째 자리로 반올림한 것', () => {
    const [a, b, c]: [P3, P3][] = [[[0, 0, 0], [3, 0.2, 2.7]], [[3, -1, 0], [0.2, 4, 2.7]], [[-1, -1, -0.15], [6, 6, 0.15]]];
    for (const digits of [undefined, 3, 4, 5])
      for (const deg of [0, 12.34, 45, 71.9]) {
        const at: P3 = [12.3456, -7.6543, 3.2109];
        const [p, q, r] = [a, b, c].map(([o, s]) => box(o, s, spin(deg, at, digits)));
        expect([seen(p!, q!), seen(p!, r!), seen(q!, r!)], `${deg}° ${digits}`).toEqual([null, null, null]);
      }
  });
  it('끝보다 깊은 만큼만 찾는다', () => {
    const [a, b] = [box([0, 0, 0], [1, 1, 1]), box([0.996, 0, 0], [1, 1, 1])];
    expect(seen(a, b)).toEqual([4, 'cross']);
    expect(seen(a, b, 0.005)).toBeNull();
    expect(seen(a, b, 0.001)![0]).toBe(4);
  });
  it('통째로 든 것은 작은 쪽의 두께, 똑같이 겹친 것은 그 두께와 「같은 자리」', () => {
    const small = box([0.4, 0.4, 0.4], [0.3, 0.2, 0.25]);
    expect(clash(box([0, 0, 0], [2, 2, 2]), small)).toMatchObject({ kind: 'holds', depth: expect.closeTo(0.2, 6) });
    expect(clash(small, box([0, 0, 0], [2, 2, 2]))).toMatchObject({ kind: 'in', depth: expect.closeTo(0.2, 6) });
    expect(seen(box([0, 0, 0], [3, 0.2, 2.7], spin(30)), box([0, 0, 0], [3, 0.2, 2.7], spin(30)))).toEqual([200, 'same']);
  });
});

describe('비스듬히 놓은 상자', () => {
  /** 회전 넷수(크기는 맞춘다)와 옮김 */
  const pose = (q: readonly number[], at: P3): Turn => {
    const l = Math.hypot(q[0]!, q[1]!, q[2]!, q[3]!);
    const [w, x, y, z] = q.map((v) => v / l) as [number, number, number, number];
    const M = [[1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)], [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)], [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)]];
    return (p) => [0, 1, 2].map((k) => M[k]![0]! * p[0] + M[k]![1]! * p[1] + M[k]![2]! * p[2] + at[k]!) as P3;
  };
  it('두 상자를 함께 어떻게 돌리고 옮겨도 깊이가 같고, 볼록한 둘은 칸 하나로 끝난다', () => {
    let s = 0;
    const r = (a: number, b: number): number => a + ((b - a) * (s = (s * 48271) % 2147483647)) / 2147483647;
    const quat = (): number[] => [r(-1, 1), r(-1, 1), r(-1, 1), r(-1, 1)];
    // 앞의 여덟은 전에 틀리던 짝이다: Float32로 어긋난 마주 보는 두 면(거의 평행)에서 풀이가 무너져, 50~200 mm 파고든 짝을 「없음」이나 얕게 답했다
    const seeds = [1830149565, 1155561974, 961709193, 824999189, 1956399832, 1984001583, 571959757, 601783515, ...Array.from({ length: 120 }, (_, i) => 11 + i * 7919)];
    let found = 0;
    for (const seed of seeds) {
      s = seed;
      const [p, q]: [P3, P3] = [[r(0.05, 0.9), r(0.05, 0.9), r(0.05, 0.9)], [r(0.05, 0.9), r(0.05, 0.9), r(0.05, 0.9)]];
      const inner = pose(quat(), [r(-0.2, 0.8), r(-0.2, 0.8), r(-0.2, 0.8)]);
      const outer = pose(quat(), [r(-9, 9), r(-9, 9), r(-9, 9)]);
      const still = clash(box([0, 0, 0], p), box([0, 0, 0], q, inner))?.depth ?? 0;
      tally.cells = 0;
      const moved = clash(box([0, 0, 0], p, outer), box([0, 0, 0], q, (v) => outer(inner(v))))?.depth ?? 0;
      expect(tally.cells, `${seed}`).toBeLessThanOrEqual(1);
      // 가운데 점이 이미 답에 가까우면 0.1 mm + 0.2% 안에서 끝낸다
      expect(Math.abs(moved - still), `${seed}`).toBeLessThan(0.0002 + still * 0.0025);
      if (still) found++;
    }
    expect(found).toBeGreaterThan(50);
  });
});

describe('배관과 벽', () => {
  const wall = holed(4, 0.2, 3, [[1, 1.4, 1, 1.4], [2, 2.9, 0, 2.1]]);
  it('벽을 뚫는 배관은 배관의 안쪽 지름과 벽 두께 가운데 작은 쪽', () => {
    // 32각기둥의 안쪽 반지름 r·cos(π/32)
    expect(seen(wall, pipe(3.4, 1.5, 0.05, -1, 1))![0]).toBeCloseTo(100 * Math.cos(Math.PI / 32), 1);
    expect(seen(wall, pipe(3.45, 1.5, 0.15, -1, 1))![0]).toBeCloseTo(200, 1);
  });
  it('구멍 안을 지나는 배관은 부딪힘이 아니고, 구멍 가장자리를 파고든 만큼은 찾는다', () => {
    expect(seen(wall, pipe(1.2, 1.2, 0.15, -1, 1))).toBeNull();
    // 구멍 벽에 닿는 배관(반지름 0.2 = 구멍 절반)
    expect(seen(wall, pipe(1.2, 1.2, 0.2, -1, 1, 32))).toBeNull();
    // 오른쪽 구멍 벽을 20 mm 파고든 상자 관
    expect(seen(wall, box([1.1, -1, 1.1], [0.32, 2, 0.1]))).toEqual([20, 'cross']);
    // 구멍 모서리를 두 쪽으로 20·30 mm 파고든 상자 관: 오목한 모서리를 감싸는 ㄱ자에 드는 가장 큰 공
    const c = clash(wall, box([1.2, -1, 1.2], [0.22, 2, 0.23]))!;
    // 모서리 (1.4, 1.4) 바깥쪽 20×30과 이어진 두 띠: 반지름 r인 공이 관 두 면(x ≤ 1.42, z ≤ 1.43)에 닿고 모서리 점에서 r 떨어짐
    // (0.02 − r)² + (0.03 − r)² = r² → r = 0.05 − √(2·0.02·0.03)
    expect(c.depth * 1000).toBeCloseTo(2000 * (0.05 - Math.sqrt(2 * 0.02 * 0.03)), 0);
    expect(c.rough).toBe(false);
  });
  it('돌려 놓은 벽에서도 같다', () => {
    const to = spin(27, [100, 50, 3]);
    const w = holed(4, 0.2, 3, [[1, 1.4, 1, 1.4]], to);
    expect(seen(w, pipe(1.2, 1.2, 0.15, -1, 1, 32, to))).toBeNull();
    expect(seen(w, box([1.1, -1, 1.1], [0.32, 2, 0.1], to))![0]).toBeCloseTo(20, 1);
    // 벽 밑면에 맞닿은 슬래브, 옆에 맞댄 벽(반올림까지)
    const r = spin(27, [100, 50, 3], 3);
    expect(seen(holed(4, 0.2, 3, [[1, 1.4, 1, 1.4], [2, 2.9, 0, 2.1]], r), box([-1, -1, -0.2], [6, 6, 0.2], r))).toBeNull();
    expect(seen(holed(4, 0.2, 3, [[1, 1.4, 1, 1.4], [2, 2.9, 0, 2.1]], r), box([1, 0.2, 0], [0.15, 3, 3], r))).toBeNull();
  });
  it('나란히 맞닿은 배관 둘은 부딪힘이 아니고, 겹친 만큼은 렌즈의 두께다', () => {
    // 32각기둥 두 개가 면끼리 마주 보게(면 가운데가 x축): 11.25°/2 돌린 각기둥 대신 폭 = 2r·cos(π/32)로 놓는다
    const w = 0.1 * Math.cos(Math.PI / 32);
    const half = (y: number, x: number): Mesh3d => {
      const m = pipe(0, 0, 0.05, 0, y);
      const [c, s] = [Math.cos(Math.PI / 32), Math.sin(Math.PI / 32)];
      for (let i = 0; i < m.positions.length; i += 3) {
        const [a, b] = [m.positions[i]!, m.positions[i + 2]!];
        m.positions[i] = a * c - b * s + x;
        m.positions[i + 2] = a * s + b * c;
      }
      return m;
    };
    expect(seen(half(3, 0), half(3, w))).toBeNull();
    expect(seen(half(3, 0), half(3, w - 0.01))![0]).toBeCloseTo(10, 1);
  });
});

describe('형상의 꼴', () => {
  it('색이 달라 그물이 나뉜 상자, 면으로 적었어도 닫힌 상자는 입체로 본다', () => {
    const parts = BOX.map((f) => box([0, 0, 0], [1, 1, 1], plain, { closed: false }, [f]));
    expect(finish(shapeOf(parts))).toMatchObject({ sheet: null, solids: [{ n: 12, vol: expect.closeTo(1, 6) }] });
    expect(seen(parts, box([0.95, 0.1, 0.1], [1, 0.5, 0.5]))).toEqual([50, 'cross']);
    // 안팎을 뒤집어 적은 상자도
    const flipped = box([0, 0, 0], [1, 1, 1], plain, { closed: false }, BOX.map((f) => [...f].reverse()));
    expect(finish(shapeOf([flipped])).vol).toBeCloseTo(1, 6);
  });
  it('한 그물에 든 입체 여럿과 속이 빈 입체', () => {
    const two = mesh([...Array(16).keys()].map((i): P3 => [(i & 1 ? 1 : 0) + (i > 7 ? 5 : 0), i & 2 ? 1 : 0, i & 4 ? 1 : 0]), [...BOX, ...BOX.map((f) => f.map((v) => v + 8))]);
    expect(finish(shapeOf([two])).solids.length).toBe(2);
    expect(seen(two, box([2, 0, 0], [2, 1, 1]))).toBeNull();
    expect(seen(two, box([5.9, 0, 0], [2, 1, 1]))![0]).toBe(100);
    // 바깥 2 m, 속 1 m가 빈 상자: 빈 곳에 든 것은 부딪힘이 아니다
    const hollow = mesh([...Array(16).keys()].map((i): P3 => (i < 8 ? [i & 1 ? 2 : 0, i & 2 ? 2 : 0, i & 4 ? 2 : 0] : [i & 1 ? 1.5 : 0.5, i & 2 ? 1.5 : 0.5, i & 4 ? 1.5 : 0.5])), [...BOX, ...BOX.map((f) => f.map((v) => v + 8).reverse())]);
    expect(finish(shapeOf([hollow])).vol).toBeCloseTo(7, 6);
    expect(seen(hollow, box([0.7, 0.7, 0.7], [0.5, 0.5, 0.5]))).toBeNull();
    expect(seen(hollow, box([0.7, 0.7, 0.7], [0.9, 0.5, 0.5]))).toEqual([100, 'cross']);
  });
  it('면만 있는 형상: 입체를 뚫은 면은 들어간 거리, 면끼리는 가장자리까지 남은 거리, 맞닿은 것은 아님', () => {
    const quad = (p: P3[], to: Turn = plain): Mesh3d => mesh(p, [[0, 1, 2, 3]], { closed: false }, to);
    const floor = quad([[-1, -1, 0.5], [3, -1, 0.5], [3, 3, 0.5], [-1, 3, 0.5]]);
    // 가로지르는 면이 1 m 상자 한가운데를 지남: 겉까지 500
    expect(seen(floor, box([0, 0, 0], [1, 1, 1]))).toEqual([500, 'sheet']);
    // 위 면 바로 아래 20 mm
    expect(seen(floor, box([0, 0, -0.48], [1, 1, 1]))).toEqual([20, 'sheet']);
    // 상자 윗면에 얹힌 면은 아님(반올림 1 mm까지)
    expect(seen(floor, box([0, 0, -0.5], [1, 1, 1]))).toBeNull();
    expect(seen(floor, box([0, 0, -0.499], [1, 1, 1]))).toBeNull();
    // 수직으로 0.2 m 뚫고 올라온 면
    expect(seen(floor, quad([[0, 0, -1], [1, 0, -1], [1, 0, 0.7], [0, 0, 0.7]]))).toEqual([200, 'sheet']);
    expect(seen(floor, quad([[0, 0, -1], [1, 0, -1], [1, 0, 0.5], [0, 0, 0.5]]))).toBeNull();
    // 같은 면을 두 번: 깊이 없이 「같은 자리」
    expect(seen(floor, floor)).toEqual([0, 'same']);
    // 입체 안에 통째로 든 면
    expect(clash(quad([[0.2, 0.2, 0.9], [0.8, 0.2, 0.9], [0.8, 0.8, 0.9], [0.2, 0.8, 0.9]]), box([0, 0, 0], [1, 1, 1]))).toMatchObject({ kind: 'in', depth: expect.closeTo(0.1, 6) });
  });
});

describe('셈 횟수', () => {
  /** 짝 하나에서 본 칸 */
  const cells = (a: Mesh3d, b: Mesh3d): number => {
    tally.cells = 0;
    clash(a, b);
    return tally.cells;
  };
  it('맞닿은 면이 넓어지거나 구멍이 늘어도 칸은 구멍 수에 비례한 만큼만 늘고, 볼록한 둘은 칸 하나다', () => {
    const to = spin(31);
    expect(cells(box([0, 0, 0], [300, 0.2, 3], to), box([0, 0.199, 0], [300, 0.2, 3], to))).toBeLessThanOrEqual(1);
    const holes = (n: number): [number, number, number, number][] => Array.from({ length: n }, (_, i) => [i * 3 + 1, i * 3 + 2, 1, 2]);
    // 창이 뚫린 벽 뒤에 맞닿은 벽(1 mm 어긋남)
    const [few, many] = [4, 16].map((n) => cells(holed(n * 3, 0.2, 3, holes(n), to), box([0, 0.199, 0], [n * 3, 0.2, 3], to)));
    expect(many!).toBeLessThan(few! * 6);
    expect(many!).toBeLessThan(3000);
    // 긴 오목 모서리: 길이가 열 배라도 칸은 두 배를 넘지 않는다
    const groove = (L: number): number => {
      const g = holed(1.4, L, 1.4, [[0, 1, 0, 1]]);
      return cells(g, box([0.5, 0, 0.5], [0.52, L, 0.53]));
    };
    expect(groove(20)).toBeLessThan(groove(2) * 2);
    expect(groove(20)).toBeLessThan(1000);
  });
});

describe('상자 나무', () => {
  it('찾는 답이 전수와 같다', () => {
    const n = 300;
    const B = new Float64Array(n * 6);
    let s = 7;
    const r = (): number => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < n; i++) {
      const p = [r() * 10, r() * 10, r() * 3];
      for (let k = 0; k < 3; k++) {
        B[i * 6 + k] = p[k]!;
        B[i * 6 + k + 3] = p[k]! + r();
      }
    }
    const t = finish(BoxTree.grow(n, B));
    for (let q = 0; q < 20; q++) {
      const b = [r() * 9, r() * 9, r() * 2];
      const w = [...b, ...b.map((v) => v + r())];
      const all = [...Array(n).keys()].filter((i) => [0, 1, 2].every((k) => B[i * 6 + k]! <= w[k + 3]! && B[i * 6 + k + 3]! >= w[k]!));
      expect(t.hits(w).sort((x, y) => x - y)).toEqual(all);
    }
  });
});

describe('떨어진 거리(45차)', () => {
  type Some = Mesh3d | Mesh3d[];
  const shape = (m: Some) => finish(shapeOf([m].flat()));
  const gap = (a: Some, b: Some, limit = 10): Gap | null => finish(gapOf(shape(a), shape(b), limit));
  /** 거리(mm, 0.01까지). 차례를 바꿔도 같고, 답한 두 점의 사이가 곧 그 거리다 */
  const far = (a: Some, b: Some, limit?: number): number | null => {
    const [g, back] = [gap(a, b, limit), gap(b, a, limit)];
    expect(back?.dist ?? null).toEqual(g ? expect.closeTo(g.dist, 6) : null);
    if (g) expect(Math.hypot(...g.a.map((v, k) => v - g.b[k]!))).toBeCloseTo(g.dist, 6);
    return g && Math.round(g.dist * 1e5) / 100 + 0;
  };

  it('나란한 두 상자는 마주 보는 면의 사이, 어긋난 두 상자는 모서리나 꼭짓점의 사이', () => {
    const a = box([0, 0, 0], [1, 1, 1]);
    expect(far(a, box([1.05, 0.2, 0.3], [1, 2, 0.4]))).toBe(50);
    // 모서리와 모서리: √(30² + 40²), 꼭짓점과 꼭짓점: √(30² + 40² + 120²)
    expect(far(a, box([1.03, 1.04, 0], [1, 1, 1]))).toBe(50);
    expect(far(a, box([1.03, 1.04, 1.12], [1, 1, 1]))).toBe(130);
    const g = gap(a, box([1.03, 1.04, 1.12], [1, 1, 1]))!;
    expect(g.a.map((v) => Math.round(v * 1000))).toEqual([1000, 1000, 1000]);
    expect(g.b.map((v) => Math.round(v * 1000))).toEqual([1030, 1040, 1120]);
  });
  it('돌린 상자의 모서리와 면, 꼭짓점과 면 안쪽', () => {
    // 45° 돌린 1 m 상자의 왼쪽 모서리를 면에서 70 mm에. 높이가 어긋나 꼭짓점이 면 안쪽을 마주 본다
    const wall = box([0, -3, -1], [2, 6, 4]);
    for (const z of [-1, 0.5]) expect(far(wall, box([0, 0, z], [1, 1, 1], spin(45, [2.07 + Math.SQRT1_2, 0, 0])))).toBe(70);
    // 한 꼭짓점으로 선 상자: 그 꼭짓점과 바닥
    const stand: Turn = ([x, y, z]) => [x * 0.8 - z * 0.6, y, x * 0.6 + z * 0.8 + 0.025];
    const tip: Turn = (p) => {
      const [x, y, z] = stand(p);
      return [x, y * 0.8 - (z - 0.025) * 0.6, y * 0.6 + (z - 0.025) * 0.8 + 0.025];
    };
    expect(far(box([-5, -5, -1], [10, 10, 1]), box([0, 0, 0], [1, 1, 1], tip))).toBe(25);
  });
  it('관과 관: 나란한 것과 엇갈려 지나는 것', () => {
    const own = pipe(0, 0, 0.05, 0, 3);
    expect(far(own, pipe(0.2, 0, 0.1, 1, 5))).toBe(50);
    // x축으로 뻗은 관이 0.3 m 위를 지난다(두 다각형 모두 위아래에 꼭짓점이 있다)
    expect(far(own, pipe(0, 0, 0.1, -2, 2, 32, ([x, y, z]) => [y, 1.5 - x, z + 0.3]))).toBe(150);
    // 끝이 마주 보는 관: 끝면의 사이
    expect(far(own, pipe(0, 0, 0.05, 3.04, 6))).toBe(40);
  });
  it('오목한 곳: 구멍을 지나는 관은 구멍 벽까지, ㄷ자 안의 막대는 가장 가까운 벽까지', () => {
    const wall = holed(4, 0.2, 3, [[1, 1.4, 1, 1.4]]);
    expect(far(wall, pipe(1.2, 1.2, 0.15, -1, 1))).toBe(50);
    expect(far(wall, pipe(1.22, 1.2, 0.15, -1, 1))).toBe(30);
    const ditch = holed(1, 2, 1, [[0.3, 0.7, 0.2, 1]]);
    expect(far(ditch, box([0.4, 0.5, 0.26], [0.2, 0.3, 2]))).toBe(60);
    expect(far(ditch, box([0.32, 0.5, 0.26], [0.2, 0.3, 2]))).toBe(20);
  });
  it('함께 옮기고 돌려도, 큰 좌표에서도 같은 거리다. 좌표를 m의 셋째 자리로 반올림하면 2 mm 안에서 어긋난다', () => {
    for (const deg of [0, 23.7, 45, 133])
      for (const digits of [undefined, 3]) {
        const to = spin(deg, [1234.5, -987.25, 12.5], digits);
        const [p, q] = [gap(box([0, 0, 0], [1, 1, 1], to), box([1.03, 1.04, 0], [1, 1, 1], to))!, gap(holed(4, 0.2, 3, [[1, 1.4, 1, 1.4]], to), pipe(1.2, 1.2, 0.15, -1, 1, 32, to))!];
        // Float32로 적은 큰 좌표는 0.1 mm쯤 어긋난다
        for (const g of [p, q]) expect(Math.abs(g.dist - 0.05), `${deg}° ${digits}`).toBeLessThan(digits ? 0.002 : 0.0002);
      }
  });
  it('닿거나 지나가면 0이고, 정한 거리와 같으면 찾지 않는다', () => {
    const a = box([0, 0, 0], [1, 1, 1]);
    expect(far(a, box([1, 0.5, 0.5], [1, 1, 1]))).toBe(0);
    expect(far(a, box([0.5, 0.5, -1], [0.1, 0.1, 3]))).toBe(0);
    // 꼭짓점이 상대의 면을 지나지 않고 변만 지나는 얇은 판
    expect(far(a, box([0.5, -1, 0.5], [0.001, 3, 3]))).toBe(0);
    expect(far(a, box([1.5, 0, 0], [1, 1, 1]), 0.5)).toBeNull();
    expect(far(a, box([1.5, 0, 0], [1, 1, 1]), 0.5001)).toBe(500);
    // 속에 든 것은 겉에서 멀어도 0이고, 속이 빈 곳에 있으면 벽까지의 거리다
    expect(far(a, box([0.5, 0.2, 0.2], [0.002, 0.3, 0.3]), 0.05)).toBe(0);
    expect(far(holed(4, 0.2, 3, [[1, 1.4, 1, 1.4]]), box([2, 0.1, 1], [0.5, 0.001, 0.5]), 0.05)).toBe(0);
    expect(far(holed(4, 0.2, 3, [[1, 1.4, 1, 1.4]]), box([1.1, 0.1, 1.2], [0.1, 0.001, 0.1]), 0.05)).toBeNull();
  });
  it('넓이가 없는 삼각형이 섞여도, 입체가 여럿이거나 면만 있어도 같은 거리다', () => {
    const a = box([0, 0, 0], [1, 1, 1]);
    const line = mesh([[1.02, 0.5, 0.5], [3, 0.5, 0.5], [2, 0.5, 0.5]], [[0, 1, 2]], { closed: false });
    expect(far(a, line)).toBe(20);
    expect(far(a, [box([1.05, 0, 0], [1, 1, 1]), line, box([5, 5, 5], [1, 1, 1])])).toBe(20);
    const sheet = mesh([[-1, -1, 1.07], [2, -1, 1.07], [2, 2, 1.07], [-1, 2, 1.07]], [[0, 1, 2, 3]], { closed: false });
    expect(far(a, sheet)).toBe(70);
  });
  it('무작위로 놓은 두 상자: 두 볼록한 것에 번갈아 내린 점이 모이는 거리와 같다', () => {
    let s = 7;
    const r = (a: number, b: number): number => a + ((b - a) * (s = (s * 48271) % 2147483647)) / 2147483647;
    const frame = (): { size: P3; at: P3; M: P3[] } => {
      const q = [r(-1, 1), r(-1, 1), r(-1, 1), r(-1, 1)];
      const l = Math.hypot(...q);
      const [w, x, y, z] = q.map((v) => v / l) as [number, number, number, number];
      return { size: [r(0.05, 1), r(0.05, 1), r(0.05, 1)], at: [r(-1, 1), r(-1, 1), r(-1, 1)], M: [[1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)], [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)], [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)]] };
    };
    const out = (f: ReturnType<typeof frame>, p: P3): P3 => f.M.map((m, k) => m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + f.at[k]!) as P3;
    /** 상자 안에서 p에 가장 가까운 점 */
    const drop = (f: ReturnType<typeof frame>, p: P3): P3 => out(f, [0, 1, 2].map((k) => Math.min(f.size[k]!, Math.max(0, [0, 1, 2].reduce((v, i) => v + f.M[i]![k]! * (p[i]! - f.at[i]!), 0)))) as P3);
    let apart = 0;
    for (let i = 0; i < 150; i++) {
      const [f, g] = [frame(), frame()];
      let p = drop(f, g.at);
      let q = p;
      for (let k = 0; k < 4000; k++) {
        q = drop(g, p);
        p = drop(f, q);
      }
      const want = Math.hypot(...p.map((v, k) => v - q[k]!));
      const got = gap(box([0, 0, 0], f.size, (v) => out(f, v)), box([0, 0, 0], g.size, (v) => out(g, v)))!.dist;
      if (want < 1e-3) continue;
      apart++;
      expect(Math.abs(got - want), `${i}`).toBeLessThan(2e-4);
    }
    expect(apart).toBeGreaterThan(50);
  });
  it('잘게 나눈 두 판: 견준 삼각형 짝이 삼각형 수에 견주어 늘고 제곱으로 늘지 않는다', () => {
    const plate = (n: number, z: number): Mesh3d => {
      const pts: P3[] = [];
      for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) pts.push([i / n, j / n, z]);
      return mesh(pts, Array.from({ length: n * n }, (_, c) => [Math.floor(c / n) * (n + 1) + (c % n), (Math.floor(c / n) + 1) * (n + 1) + (c % n), (Math.floor(c / n) + 1) * (n + 1) + (c % n) + 1, Math.floor(c / n) * (n + 1) + (c % n) + 1]), { closed: false });
    };
    const seen = (n: number): number => {
      pairs.tris = 0;
      expect(far(plate(n, 0), plate(n, 0.05))).toBe(50);
      return pairs.tris;
    };
    const [few, many] = [seen(8), seen(16)];
    // 삼각형이 네 배면 제곱은 열여섯 배다
    expect(many).toBeLessThan(few * 6);
    expect(many).toBeLessThan(512 * 40);
  });
  it('상자 밖의 꼭짓점이 상대 가까이에 있는지', () => {
    const [a, b, c] = [pipe(0, 0, 0.05, 0, 3), pipe(0.15, 0, 0.05, 0, 3), pipe(0, 0, 0.05, 0, 3, 32, ([x, y, z]) => [y + 0.1, x, z])].map(shape);
    const joint = [-0.2, -0.2, -0.2, 0.2, 0.2, 0.2];
    expect([finish(reaches(a!, b!, joint, 0.053)), finish(reaches(a!, c!, joint, 0.053)), finish(reaches(a!, b!, [-1, -1, -1, 4, 4, 4], 0.053))]).toEqual([true, false, false]);
  });
});
