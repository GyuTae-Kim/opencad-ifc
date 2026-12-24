/** 요소끼리 겹친 곳의 부피(57차) — 진짜 모델 워커로. 답은 손셈이거나, 단면끼리 겹친 넓이를 넣고 빼기로 따로 셈한 것이다(tests/app/lapcases.ts). 일람표의 줄마다 가른 것(58차)은 그 줄의 요소만 따로 셈한 답과 견준다 */
import { describe, expect, it } from 'vitest';
import { Cancelled } from '../../src/app/client';
import { scheduleSpec } from '../../src/app/schedulespec';
import type { ScheduleSpec, ShapeOverlap } from '../../src/contracts';
import { cluster, type Part, type Stuff, truth } from '../app/lapcases';
import { layerScene, placed } from '../app/layerscene';
import { random } from './layercases';
import { guid, opened, solidIfc, type El, type Mat } from './solidifc';

type Said = [volume: number, pairs: number, same: [number, number], unsure: [number, number], other: [number, number], left?: number];
const none: [number, number] = [0, 0];
async function lap(els: readonly El[], opts?: Parameters<typeof solidIfc>[1], gs = els.map((e) => e.g)): Promise<ShapeOverlap> {
  const c = await opened(solidIfc(els, opts));
  const o = await c.overlap(await c.byGuid(gs.map(guid)));
  c.dispose();
  return o;
}
const said = (o: ShapeOverlap): Said => [o.volume, o.pairs, ...([o.kinds.same, o.kinds.unsure, o.kinds.other].map((k) => [k.volume, k.pairs]) as [[number, number], [number, number], [number, number]]), ...(o.left ? [o.left] : [])] as Said;

describe('요소끼리 겹친 곳(손셈)', () => {
  const C = '콘크리트';
  const slab: Omit<El, 'g'> = { cls: 'IFCSLAB', mat: C, items: [{ box: [6000, 4000, 200] }] };
  const column = (x: number, y: number, z = 0, mat: Mat | null = C): Omit<El, 'g'> => ({ cls: 'IFCCOLUMN', ...(mat ? { mat } : {}), at: [x, y, z], items: [{ box: [400, 400, 3000] }] });
  const wall = (at: [number, number, number], size: [number, number, number], mat: Mat | null = C): Omit<El, 'g'> => ({ ...(mat ? { mat } : {}), at, items: [{ box: size }] });
  const cavity: Mat = { layers: [[C, 150], ['단열재', 50]] };
  const rows: [string, Omit<El, 'g'>[], Said][] = [
    ['슬래브를 지나는 같은 재질의 기둥 둘', [slab, column(500, 500, -1000), column(5000, 3000, -1000)], [0.064, 2, [0.064, 2], none, none]],
    ['슬래브 위에 선 기둥은 맞닿았을 뿐', [slab, column(500, 500, 200)], [0, 0, none, none, none]],
    // 두 벽이 겹친 모서리(0.2 × 0.2 × 2.4 = 0.096)가 통째로 기둥 속이다: 셋이 겹친 0.096은 두 번 더 센 것이고, 기둥은 벽마다 0.096씩 더 겹친다. 짝마다의 부피를 더하면 0.48이다
    ['두 벽과 모서리 기둥: 셋이 겹친 곳은 세 짝이 아니라 두 번만 뺀다', [wall([0, 0, 0], [3000, 200, 2400]), wall([0, 0, 0], [200, 3000, 2400]), column(0, 0, 0)], [0.096 * 2 + 0.096 * 2, 3, [0.384, 3], none, none]],
    ['같은 벽을 두 번 넣은 것', [wall([0, 0, 0], [3000, 200, 2400]), wall([0, 0, 0], [3000, 200, 2400])], [1.44, 1, [1.44, 1], none, none]],
    ['면·변·점만 맞닿은 상자', [wall([0, 0, 0], [1000, 1000, 1000]), wall([1000, 0, 0], [1000, 1000, 1000]), wall([1000, 1000, 0], [1000, 1000, 1000]), wall([2000, 2000, 1000], [1000, 1000, 1000])], [0, 0, none, none, none]],
    // 둥근 철근은 한 바퀴 128토막이라 π보다 0.04% 작다
    ['콘크리트 보 속의 철근은 다른 재질', [{ cls: 'IFCBEAM', mat: C, items: [{ box: [6000, 300, 600] }] }, { cls: 'IFCREINFORCINGBAR', mat: '철근', items: [{ rod: 10, long: 5900, at: [50, 50, 50] }] }], [Math.PI * 1e-4 * 5.9, 1, none, none, [Math.PI * 1e-4 * 5.9, 1]]],
    ['재질을 적지 않은 벽은 정할 수 없음', [slab, wall([0, 0, 0], [1000, 200, 1000], null)], [0.04, 1, none, [0.04, 1], none]],
    ['재질이 하나만 같은 켜 벽은 정할 수 없고, 하나도 같지 않으면 다르다', [slab, wall([0, 0, 100], [1000, 200, 1000], cavity), wall([3000, 0, 100], [1000, 200, 1000], { layers: [['벽돌', 100], ['단열재', 100]] })], [0.04, 2, none, [0.02, 1], [0.02, 1]]],
    // 같은 재질의 두 벽이 겹친 자리(0.04 × 1)에 다른 재질의 관이 지나면: 같은 재질 0.04, 그 둘을 하나로 묶은 뒤 다른 재질과 겹친 것 0.1 × 0.1 × 0.2(두 벽 모두의 속)
    ['세 재질 사이는 같은 것부터 묶는다', [wall([0, 0, 0], [1000, 200, 1000]), wall([0, 0, 0], [200, 1000, 1000]), wall([0, 0, 500], [100, 200, 100], '강')], [0.042, 3, [0.04, 1], none, [0.002, 2]]],
    ['열린 면으로 된 벽은 보지 않고 그 수를 말한다', [slab, column(500, 500, -1000), { mat: C, items: [{ shell: [1000, 1000, 1000], skip: 1 }] }, { mat: C }], [0.032, 1, [0.032, 1], none, none, 1]],
    ['거울과 배율이 든 사상, 뚫린 창', [{ ...wall([0, 0, 0], [3000, 200, 2400]), cuts: [[[1000, 200, 1000], [1000, 0, 900]]] }, { mat: C, at: [900, 0, 0], items: [{ poly: [[0, 0], [600, 0], [600, 100], [0, 100]], h: 1200 }], map: { mirror: true, scale: 2, at: [0, 200, 0] } }], [1.2 * 0.2 * 2.4 - 0.2, 1, [0.376, 1], none, none]],
  ];
  it.each(rows)('%s', async (_, list, want) => {
    const got = said(await lap(list.map((e, i) => ({ g: i + 1, ...e }))));
    got.flat().forEach((v, i) => expect(Math.abs(v! - want.flat()[i]!), `${got} ≠ ${want}`).toBeLessThanOrEqual(5e-4 * want[0] + 1e-9));
    expect(got.flat()).toHaveLength(want.flat().length);
  });

  it('전체와 함께 고른 부품은 합에서 빠지므로 겹친 곳에서도 보지 않고, 부품만 고르면 본다', async () => {
    const els: El[] = [{ g: 1, ...wall([0, 0, 0], [3000, 200, 2400]) }, { g: 2, cls: 'IFCBUILDINGELEMENTPART', of: 1, ...wall([0, 0, 0], [3000, 100, 2400]) }, { g: 3, ...slab, at: [0, 0, -100] }];
    // 벽과 슬래브 3 × 0.2 × 0.1, 부품과 슬래브 3 × 0.1 × 0.1
    expect(said(await lap(els)).slice(0, 2)).toEqual([0.06, 1]);
    expect(said(await lap(els, {}, [2, 3])).slice(0, 2)).toEqual([0.03, 1]);
  });

  it('피트 모형은 세제곱피트로', async () => {
    const o = await lap([{ g: 1, ...slab }, { g: 2, ...column(500, 500, -1000) }], { unit: 'ft' });
    expect([o.volume, o.unit, o.pairs]).toEqual([1.13007, 'ft³', 1]);
  });
});

/** 무작위 묶음을 IFC 요소로: 함께 돌려 놓고, 저마다 다른 곳을 원점으로 삼는다 */
function toEls(parts: readonly Part[], first: number, turn: number, [x, y, z]: [number, number, number]): El[] {
  const [c, s] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
  const mat = (m: Stuff): Mat | undefined => (m === null ? undefined : typeof m === 'string' ? m : { list: m });
  return parts.map((p, i): El => {
    const [u, v] = p.prisms[0]!.ring[0]!;
    const z0 = p.prisms[0]!.z[0];
    const m = mat(p.mat);
    return { g: first + i, cls: 'IFCBUILDINGELEMENTPROXY', ...(m ? { mat: m } : {}), turn, at: [x + c * u - s * v, y + s * u + c * v, z + z0], items: p.prisms.map((q) => ({ poly: q.ring.map(([a, b]): [number, number] => [a - u, b - v]), h: q.z[1] - q.z[0], at: [0, 0, q.z[0] - z0] })) };
  });
}

describe('무작위로 겹치고 맞닿은 요소들', () => {
  it.each([
    ['mm', 0],
    ['m', 5.5e8],
    ['ft', 2e6],
  ] as const)('%s 모형(원점에서 %d mm): 재질 사이마다의 부피와 짝의 수가 따로 셈한 것과 같고, 묶음을 모두 물으면 그 합이다', async (unit, far) => {
    const groups = Array.from({ length: 24 }, (_, i) => {
      const r = random(i * 7919 + unit.length * 31 + 7);
      return { parts: cluster(r, 2 + (i % 5)), turn: i % 3 ? r() * 360 : 0 };
    });
    let g = 1;
    const els = groups.map(({ parts, turn }, i) => toEls(parts, (g += 10), turn, [far + i * 60000, far, 0]));
    const c = await opened(solidIfc(els.flat(), { unit }));
    const cube = { mm: 1e-9, m: 1e-9, ft: 304.8 ** -3 }[unit];
    const total = [0, 0];
    // 줄마다 가른 것(58차): 요소를 한 줄부터 세 줄까지 아무렇게나 나눈다
    const dice = random(unit.length * 101 + 3);
    let [inRows, between] = [0, 0];
    for (const [i, { parts }] of groups.entries()) {
      const want = truth(parts);
      const o = await c.overlap(await c.byGuid(els[i]!.map((e) => guid(e.g))));
      const [, , ...got] = said(o);
      [0, 2, 1].forEach((l, k) => {
        const [v, n] = [got[0], got[2], got[1]][k] as [number, number];
        expect(Math.abs(v - want.volume[l]! * cube), `${i} ${l}: ${got} ≠ ${want.volume.map((x) => x * cube)}`).toBeLessThanOrEqual(1e-5 * want.sum * cube);
        expect(n, `${i} ${l}`).toBe(want.pairs[l]);
      });
      total[0]! += o.volume;
      total[1]! += o.pairs;
      const row = parts.map(() => Math.floor(dice() * (1 + ((i >> 2) % 3))));
      const { rows, across, ...rest } = await c.overlap(await c.byGuid(els[i]!.map((e) => guid(e.g))), undefined, { rows: Uint32Array.from(row) });
      expect(rest, '줄을 함께 물어도 전체는 그대로').toEqual(o);
      const own = Array.from({ length: Math.max(...row) + 1 }, (_, r) => truth(parts.filter((_, j) => row[j] === r)));
      const all = (t: { volume: number[] }): number => t.volume.reduce((s, v) => s + v, 0) * cube;
      expect(rows).toHaveLength(own.length);
      own.forEach((t, r) => expect(Math.abs(rows![r]! - all(t)), `${i} 줄 ${r}: ${rows} ≠ ${own.map(all)}`).toBeLessThanOrEqual(1e-5 * want.sum * cube));
      expect(Math.abs(across!.volume - (all(want) - own.reduce((s, t) => s + all(t), 0))), `${i} 줄 사이`).toBeLessThanOrEqual(1e-5 * want.sum * cube);
      expect(across!.pairs).toBe(o.pairs - own.reduce((s, t) => s + t.pairs.reduce((a, b) => a + b, 0), 0));
      expect(Number([...rows!, across!.volume].reduce((s, v) => s + v, 0).toPrecision(8))).toBe(Number(o.volume.toPrecision(8)));
      inRows += rows!.filter((v) => v > 0).length;
      between += across!.pairs;
    }
    expect([inRows > 8, between > 8], `${inRows}·${between}`).toEqual([true, true]);
    const all = await c.overlap(await c.byGuid(els.flat().map((e) => guid(e.g))), undefined, { rows: Uint32Array.from(els.flatMap((l, i) => l.map(() => i))) });
    // 묶음끼리는 떨어져 있다
    expect([all.across, all.rows!.length]).toEqual([{ volume: 0, pairs: 0 }, groups.length]);
    expect(all.pairs).toBe(total[1]);
    expect(Math.abs(all.volume - total[0]!)).toBeLessThanOrEqual(1e-4 * total[0]!);
    expect(total[1]).toBeGreaterThan(30);
    c.dispose();
  });
});

describe('켜로 된 요소는 켜마다 재질을 가린다(62차)', () => {
  const C = '콘크리트';
  const layered = (use = true): Omit<El, 'g'> => ({ items: [{ box: [3000, 200, 1000] }], mat: { layers: [[C, 150], ['단열재', 50]], ...(use ? { use: [2, 1, 0] as [2, 1, number] } : {}) }, line: [[0, 0], [3000, 0]] });
  const column: Omit<El, 'g'> = { cls: 'IFCCOLUMN', mat: C, items: [{ box: [200, 1000, 1000] }] };

  it('같은 재질의 켜와 겹친 것과 다른 재질의 켜와 겹친 것이 갈리고, 켜의 자리를 모르면 전처럼 정할 수 없음이다', async () => {
    // 모서리 0.2 × 0.2 × 1 가운데 콘크리트 켜가 0.15, 단열재 켜가 0.05
    expect(said(await lap([{ g: 1, ...layered() }, { g: 2, ...column }]))).toEqual([0.04, 1, [0.03, 1], [0, 0], [0.01, 1]]);
    expect(said(await lap([{ g: 1, ...layered(false) }, { g: 2, ...column }]))).toEqual([0.04, 1, [0, 0], [0.04, 1], [0, 0]]);
    // 재질이 적히지 않은 켜는 정할 수 없다
    const bare: Omit<El, 'g'> = { ...layered(), mat: { layers: [[C, 150], [null, 50]], use: [2, 1, 0] } };
    expect(said(await lap([{ g: 1, ...bare }, { g: 2, ...column }]))).toEqual([0.04, 1, [0.03, 1], [0.01, 1], [0, 0]]);
  });

  it('무작위로 지은 켜 벽들: 재질 사이마다의 부피와 짝, 「나눈 재질」 표의 줄마다의 부피가 따로 셈한 답과 같고, 줄과 줄 사이를 더하면 전체다', async () => {
    const seen = { 줄: 0, '줄 사이': 0, 같음: 0, 모름: 0, 다름: 0 };
    const spec = scheduleSpec({ cls: -1, group: 8, columns: [], shape: [0], extra: 'Tag', sums: '' }) as ScheduleSpec;
    for (let i = 0; i < 12; i++) {
      const s = layerScene(100 + i);
      const unit = (['mm', 'm', 'ft'] as const)[i % 3]!;
      const cube = { mm: 1e-9, m: 1e-9, ft: 304.8 ** -3 }[unit];
      const els = placed(s, 1, i % 2 ? [3e8, 5e8, 0] : [0, 0, 0]);
      const c = await opened(solidIfc(els, { unit }));
      const table = await c.schedule(spec);
      const { ids, ...members } = table.members!;
      const o = await c.overlap(ids, undefined, members);
      c.dispose();
      const names = table.rows.map((r) => r[0]);
      const want = truth(s.parts, (e, slot) => names.indexOf(s.slots[e]?.[slot]!.name ?? (s.parts[e]!.mat as string)));
      const tol = 2e-6 * want.sum * cube;
      const near = (a: number, b: number, what: string): void => {
        if (Math.abs(a - b) > tol) expect.fail(`${i} ${what}: ${a} ≠ ${b}`);
      };
      [o.kinds.same, o.kinds.unsure, o.kinds.other].forEach((k, l) => {
        near(k.volume, want.volume[l]! * cube, `사이 ${l}`);
        expect(k.pairs, `${i} 사이 ${l}의 짝`).toBe(want.pairs[l]);
        seen[(['같음', '모름', '다름'] as const)[l]!] += k.pairs;
      });
      expect(o.pairs).toBe(want.count);
      o.rows!.forEach((v, r) => near(v, (want.rows.get(r) ?? 0) * cube, `줄 ${names[r]}`));
      near(o.across!.volume, want.across * cube, '줄 사이');
      expect(o.loose).toBeUndefined();
      expect(Number([...o.rows!, o.across!.volume].reduce((a, v) => a + v, 0).toPrecision(8))).toBe(Number(o.volume.toPrecision(8)));
      seen.줄 += o.rows!.filter((v) => v > tol).length;
      seen['줄 사이'] += +(o.across!.pairs > 0);
    }
    expect(seen).toEqual({ 줄: 14, '줄 사이': 12, 같음: 11, 모름: 12, 다름: 29 });
  });
});

it('나눠 셈하며 진행을 말하고, 그만두면 버리며, 다른 질의가 사이에 끼어들어도 답이 같다', async () => {
  const els: El[] = Array.from({ length: 12 }, (_, i) => ({ g: i + 1, at: [i * 900, 0, 0], items: [{ box: [1000, 200, 1000] }], mat: '콘크리트' }));
  const c = await opened(solidIfc(els));
  const ids = await c.byGuid(els.map((e) => guid(e.g)));
  // 한 걸음씩만 셈하게 시계를 빨리 돌린다
  const real = performance.now.bind(performance);
  let fast = 0;
  const clock = Object.getOwnPropertyDescriptor(performance, 'now');
  Object.defineProperty(performance, 'now', { configurable: true, value: () => real() + (fast += 1000) });
  try {
    const seen: number[] = [];
    const quit = c.overlap(ids, { stopped: () => seen.length > 3, progress: (f) => seen.push(f) });
    await expect(quit).rejects.toBeInstanceOf(Cancelled);
    seen.length = 0;
    const [o, name] = await Promise.all([c.overlap(ids, { progress: (f) => seen.push(f) }), c.element(ids[0]!).then((e) => e.guid)]);
    expect([said(o).slice(0, 3), name]).toEqual([[0.22, 11, [0.22, 11]], guid(1)]);
    expect(seen.length).toBeGreaterThan(5);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect([seen[0]! >= 0, seen.at(-1)! <= 1]).toEqual([true, true]);
  } finally {
    if (clock) Object.defineProperty(performance, 'now', clock);
    else delete (performance as { now?: unknown }).now;
  }
  c.dispose();
});
