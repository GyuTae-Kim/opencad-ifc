/** 겹친 부피의 셈 자체(57차): 상자의 반올림, 이웃이 아주 많은 요소. 무작위 묶음과 재질은 tests/worker/overlap.test.ts, 켜로 된 벽은 laplayers.test.ts */
import { expect, it } from 'vitest';
import type { Mesh3d } from 'opencad-viewer3d';
import { finish, shapeOf } from '../../src/app/clashgeom';
import { lapVolumes, type LapPair, type Laps } from '../../src/app/lapvolume';
import { random } from '../worker/layercases';
import { between, cluster, truth } from './lapcases';

type Box = [x0: number, y0: number, z0: number, x1: number, y1: number, z1: number];
type V3 = [number, number, number];

/** 상자의 겉면. 면마다 g × g로 나눈다 */
function skin([x0, y0, z0, x1, y1, z1]: Box, g = 1): Mesh3d {
  const p: number[] = [];
  const at = (o: V3, u: V3, v: V3): void => {
    const corner = (i: number, j: number): V3 => [0, 1, 2].map((k) => o[k]! + (u[k]! * i) / g + (v[k]! * j) / g) as V3;
    for (let i = 0; i < g; i++) for (let j = 0; j < g; j++) p.push(...corner(i, j), ...corner(i + 1, j), ...corner(i + 1, j + 1), ...corner(i, j), ...corner(i + 1, j + 1), ...corner(i, j + 1));
  };
  const [X, Y, Z]: V3[] = [[x1 - x0, 0, 0], [0, y1 - y0, 0], [0, 0, z1 - z0]];
  for (const [o, u, v] of [[[x0, y0, z0], Y, X], [[x0, y0, z1], X, Y], [[x0, y0, z0], X, Z], [[x0, y1, z0], Z, X], [[x0, y0, z0], Z, Y], [[x1, y0, z0], Y, Z]] as [V3, V3, V3][]) at(o, u, v);
  return { positions: Float64Array.from(p), closed: true } as unknown as Mesh3d;
}
/** off는 이웃을 고를 상자의 어긋남(모든 수에 요소마다 다르게 더한다) */
function laps(boxes: readonly Box[], first = 1, off: (i: number) => number = () => 0): Laps & { steps: number } {
  const shapes = boxes.map((b, i) => finish(shapeOf([skin(b, i ? 1 : first)])));
  const run = lapVolumes(boxes.length, Float64Array.from(boxes.flatMap((b, i) => b.map((x) => x + off(i)))), function* (i) { return { shape: shapes[i]!, at: [0, 0, 0] as const }; }, { kin: (a, b) => ((a + b) % 3) as 0 | 1 | 2 });
  for (let steps = 0; ; steps++) {
    const r = run.next();
    if (r.done) return { ...r.value, steps };
  }
}
const sum = (v: readonly number[]): number => v.reduce((s, x) => s + x, 0);

it('이웃을 고르는 상자가 형상과 마지막 자리에서 어긋나도, 셋이 한 면에서 맞닿은 자리를 한쪽에서만 세지 않는다', () => {
  // 0과 3이 y = 1.5에서 끝나고 1이 거기서 시작한다. 2는 그 자리를 넘는다: 0·2·3이 함께 겹친 1.62 × 1.5 × 0.38은 두 번 더 센 것
  const four: Box[] = [[0, 0, 0, 2, 1.5, 1.2], [0, 1.5, 0, 1.96, 1.67, 1.2], [0.38, -0.2, 0, 2, 1.7, 0.42], [0, 0, 0, 2, 1.5, 0.38]];
  const want = 1.62 * 1.5 * 0.42 + 1.58 * 0.17 * 0.42 + 2 * 1.5 * 0.38;
  let seen = 0;
  for (let k = 0; k < 81; k++) {
    // 요소마다 -1e-12 · 0 · 1e-12
    const got = laps(four, 1, (i) => ((Math.floor(k / 3 ** i) % 3) - 1) * 1e-12);
    expect(sum(got.volume), `${k}`).toBeCloseTo(want, 6);
    expect(sum(got.pairs)).toBe(4);
    seen++;
  }
  expect(seen).toBe(81);
});

it('이웃이 수백 개인 슬래브: 지나는 기둥, 면에 걸쳐 나란히 누운 철근과 서로 겹친 띠, 같은 자리의 기둥 넷', () => {
  const n = 144;
  const slab: Box = [0, 0, 0, 12, 12, 0.2];
  const end = (i: number): number => ((i * 0.618) % 1) * 0.9;
  const columns = Array.from({ length: n }, (_, i): Box => [(i % 12) + 0.1 + end(i) / 2, Math.floor(i / 12) + 0.1 + end(i + 5) / 2, -1, (i % 12) + 0.4 + end(i) / 2, Math.floor(i / 12) + 0.4 + end(i + 5) / 2, 2]);
  // 면을 잘게 나눠도 같다
  for (const g of [1, 9]) {
    const got = laps([slab, ...columns], g);
    expect([sum(got.volume), sum(got.pairs)]).toEqual([expect.closeTo(n * 0.3 * 0.3 * 0.2, 6), n]);
    expect(got.steps).toBeGreaterThan(5);
  }
  // 위 면(z = 0.2)에 반쯤 묻혀 y로 길게 누운 것. 띠는 옆과 0.02씩 겹친다
  const lying = (wide: number): Box[] => Array.from({ length: n }, (_, i): Box => [i * 0.08 + 0.01, end(i), 0.15, i * 0.08 + 0.01 + wide, 12 - end(i + 7), 0.25]);
  const long = (i: number): number => 12 - end(i + 7) - end(i);
  const bars = laps([slab, ...lying(0.03)]);
  const inSlab = (wide: number): number => sum(Array.from({ length: n }, (_, i) => wide * long(i) * 0.05));
  expect([sum(bars.volume), sum(bars.pairs)]).toEqual([expect.closeTo(inSlab(0.03), 6), n]);
  const bands = laps([slab, ...lying(0.1)]);
  // 한 번만 세기: 슬래브와 겹친 것 + 띠끼리 겹친 것 − 슬래브 속에서 띠끼리 겹친 것
  const both = sum(Array.from({ length: n - 1 }, (_, i) => 0.02 * (Math.min(12 - end(i + 7), 12 - end(i + 8)) - Math.max(end(i), end(i + 1)))));
  // 끝의 띠(11.45~11.55)까지 모두 슬래브 안이다
  expect([sum(bands.volume), sum(bands.pairs)]).toEqual([expect.closeTo(inSlab(0.1) + both * 0.1 - both * 0.05, 6), 2 * n - 1]);
  const same = laps([slab, ...Array.from({ length: 4 }, () => columns[0]!)]);
  // 다섯이 겹친 0.018은 네 번 더, 슬래브 밖에서 넷이 겹친 0.09 × 2.8은 세 번 더 센 것
  expect([sum(same.volume), sum(same.pairs)]).toEqual([expect.closeTo(0.018 * 4 + 0.09 * 2.8 * 3, 6), 10]);
});

it('여러 요소가 함께 겹친 자리를 저마다 아무 방향의 켜로 나눠도(62차): 재질 사이·줄·짝마다 켜의 짝이 따로 셈한 답과 같고, 켜를 더하면 짝의 부피다', () => {
  const seen = { 짝: 0, 자리: 0, '모르는 줄': 0 };
  for (let i = 0; i < 36; i++) {
    const r = random(i * 7919 + 13);
    const parts = cluster(r, 2 + (i % 5));
    const mats = ['콘크리트', '단열재', null];
    for (const p of parts) {
      if (r() < 0.3) continue;
      const turn = r() < 0.5 ? (Math.floor(r() * 4) * Math.PI) / 2 : r() * 6.28;
      const way = r() < 0.3 ? 'z' : ([Math.cos(turn), Math.sin(turn)] as [number, number]);
      const reach = p.prisms.flatMap((q) => (way === 'z' ? q.z : q.ring.map(([x, y]) => x * way[0] + y * way[1])));
      const [lo, hi] = [Math.min(...reach), Math.max(...reach)];
      const at = Array.from({ length: 1 + Math.floor(r() * 3) }, () => lo + r() * (hi - lo)).sort((a, b) => a - b).filter((v, k, l) => v > lo + 1 && v < hi - 1 && (!k || v - l[k - 1]! > 1));
      if (at.length) p.layers = { way, at, mat: [...at, 0].map(() => mats[Math.floor(r() * 3)]!) };
    }
    const homes = parts.map((p) => (p.layers?.mat ?? [0]).map(() => (r() < 0.15 ? -1 : Math.floor(r() * 3))));
    const want = truth(parts, (e, s) => homes[e]![s]!);
    const m = (v: number): number => v / 1000;
    const shapes = parts.map((p) =>
      finish(
        shapeOf(
          p.prisms.map(({ ring, z }) => {
            const [low, top] = z.map((h) => ring.map(([x, y]): V3 => [m(x), m(y), m(h)])) as [V3[], V3[]];
            const tris = ring.flatMap((_, k) => {
              const l = (k + 1) % ring.length;
              return [low[k]!, low[l]!, top[l]!, low[k]!, top[l]!, top[k]!, ...(k && l ? [top[0]!, top[k]!, top[l]!, low[0]!, low[l]!, low[k]!] : [])];
            });
            return { positions: Float64Array.from(tris.flat()), closed: true } as unknown as Mesh3d;
          }),
        ),
      ),
    );
    const mat = (e: number, s: number) => (parts[e]!.layers ? parts[e]!.layers!.mat[s]! : parts[e]!.mat);
    const pairs: LapPair[] = [];
    const boxes = Float64Array.from(shapes.flatMap((s) => [...s.box]));
    const got = finish(
      lapVolumes(
        parts.length,
        boxes,
        function* (e) {
          const { layers } = parts[e]!;
          return { shape: shapes[e]!, at: [0, 0, 0] as const, ...(layers ? { cuts: { n: layers.way === 'z' ? ([0, 0, 1] as const) : ([...layers.way, 0] as const), at: layers.at.map(m) } } : {}) };
        },
        { kin: (a, b, s, t) => between(mat(a, s), mat(b, t)), row: (e, s) => homes[e]![s]!, pair: (p) => void pairs.push(p) },
      ),
    );
    const near = (a: number, b: number, what: string): void => {
      if (Math.abs(a - b * 1e-9) > 1e-7 * want.sum * 1e-9) expect.fail(`${i} ${what}: ${a} ≠ ${b * 1e-9}`);
    };
    got.volume.forEach((v, l) => near(v, want.volume[l]!, `사이 ${l}`));
    for (const k of new Set([...got.rows.keys(), ...want.rows.keys()])) near(got.rows.get(k)?.volume ?? 0, want.rows.get(k) ?? 0, `줄 ${k}`);
    near(got.across.volume, want.across, '줄 사이');
    near(got.loose.volume, want.loose, '모르는 줄');
    expect([got.count, pairs.length]).toEqual([want.count, want.count]);
    for (const p of pairs) {
      const cells = want.cells.get(`${p.a},${p.b}`)!;
      near(p.volume, sum([...cells.values()]), '짝');
      expect(sum(p.cells.map((c) => c.volume))).toBeCloseTo(p.volume, 12);
      expect(p.cells.map((c) => `${c.s},${c.t}`).sort()).toEqual([...cells.keys()].sort());
      for (const c of p.cells) near(c.volume, cells.get(`${c.s},${c.t}`)!, `자리 ${c.s},${c.t}`);
      seen.자리 += p.cells.length;
    }
    seen.짝 += pairs.length;
    seen['모르는 줄'] += +(got.loose.pairs > 0);
  }
  expect(seen).toEqual({ 짝: 71, 자리: 268, '모르는 줄': 16 });
});

it('꼭 겹쳐 놓인 두 벽의 켜 경계가 거의 한 평면이면(62차): 다른 파일에서 옮겨 온 법선의 길이가 1에서 조금 벗어나도 켜마다의 부피가 틀어지지 않는다', () => {
  const wall = finish(shapeOf([skin([0, 0, 0, 4, 0.28, 3])]));
  const box = Float64Array.from([0, 0, 0, 4, 0.28, 3]);
  const bad: string[] = [];
  let seen = 0;
  // 요소마다 미는 거리(수십 nm)와 상쇄되는 자리를 지나도록 경계를 0.5 nm씩 옮긴다. 둘째 벽의 법선은 10억분의 1만큼 기울고 길이가 1에서 벗어났다(측량 좌표로 옮긴 두 파일)
  for (const long of [1 - 1e-10, 1, 1 + 1e-10])
    for (let k = -40; k <= 40; k++) {
      const cuts = [{ n: [0, 1, 0] as V3, at: [0.11] }, { n: [1e-9, long, 1e-9] as V3, at: [0.11 + k * 5e-10] }];
      const got: LapPair[] = [];
      finish(lapVolumes(2, Float64Array.from([...box, ...box]), function* (i) { return { shape: wall, at: [0, 0, 0] as const, cuts: cuts[i]! }; }, { kin: () => 2, pair: (p) => void got.push(p) }));
      const cells = got[0]!.cells.map((c) => `${c.s},${c.t} ${c.volume.toFixed(5)}`).join(' · ');
      if (got.length !== 1 || cells !== '0,0 1.32000 · 1,1 2.04000') bad.push(`${long} ${k}: ${cells}`);
      seen++;
    }
  expect(bad).toEqual([]);
  expect(seen).toBe(243);
});
