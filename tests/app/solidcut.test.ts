/**
 * 단면에서 남은 쪽의 입체 만들기(55차 — solidcut.ts). 답은 손셈이거나, 앱의 자르기·뚜껑·닫힘 셈을 쓰지 않는 셈(cutcheck.ts)이다
 */
import type { Mesh3d } from 'opencad-viewer3d';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { finish } from '../../src/app/clashgeom';
import { type CutItem, type CutPlane, cutShape } from '../../src/app/solidcut';
import { checkCut, cross, cutTally, dot, keptVolume, soup } from './cutcheck';
import { opened, type Opened } from './modelcheck';
import { type Body, dice, guid, mixed, modelIfc, type Thing } from './modelifc';

/** 남는 쪽 = normal·p ≤ offset */
const plane = (normal: number[], offset: number): CutPlane => ({ normal, offset });
const back = (p: CutPlane): CutPlane => plane(p.normal.map((v) => -v), -p.offset);
const through = (n: number[], p: number[]): CutPlane => plane(n, dot(n, p));
/** 축을 Z 둘레로 돌린 상자(낮은 쪽·높은 쪽은 돌린 축에서 잰 값) */
const turned = (deg: number, lo: number[], hi: number[]): CutPlane[] => {
  const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
  return [[c, s, 0], [-s, c, 0], [0, 0, 1]].flatMap((a, k) => [plane(a, hi[k]!), back(plane(a, lo[k]!))]);
};
const volume = (r: CutItem): number => keptVolume(r.meshes.flatMap(soup), []);

const U: Body = { poly: [[0, 0], [3000, 0], [3000, 2000], [2000, 2000], [2000, 1000], [1000, 1000], [1000, 2000], [0, 2000]], h: 500 };
const SLAB: Body = { poly: [[0, 0], [2000, 0], [2000, 1000], [0, 1000]], h: 250, color: [0.25, 0.5, 0.75, 0] };
const THINGS: Thing[] = [
  { g: 1, bodies: [U] },
  { g: 2, bodies: [SLAB], cut: { at: [500, 250, -100], size: [500, 500, 600] } },
  { g: 3, bodies: [{ poly: [[0, 0], [1000, 0], [1000, 1000], [0, 1000]], h: 1000, open: true }] },
  { g: 4, bodies: [{ poly: [[0, 0], [1000, 0], [1000, 1000], [0, 1000]], h: 1000, tints: [[1, 0, 0], [0, 1, 0]] }] },
  { g: 5, bodies: [{ poly: [[0, 0], [500, 0], [500, 500], [0, 500]], h: 1000 }, { poly: [[250, 0], [1000, 0], [1000, 500], [250, 500]], h: 1000 }] },
];

describe('단면에서 남은 쪽의 입체', () => {
  let o: Opened;
  const of = new Map<number, Mesh3d[]>();
  beforeAll(async () => {
    o = await opened(modelIfc(THINGS).text);
    const ids = await o.c.byGuid(THINGS.map((t) => guid(t.g)));
    THINGS.forEach((t, i) => of.set(t.g, o.b.meshes.filter((m) => m.group === `1:${ids[i]}`)));
  });
  afterAll(() => o.c.dispose());
  /** 잘라서 따로 셈한 것과 견주고, 부피(m³)를 준다 */
  const kept = (g: number, ...planes: CutPlane[]): number => {
    const r = finish(cutShape(of.get(g)!, planes));
    checkCut(of.get(g)!, r, planes, g !== 3);
    return Number(volume(r).toFixed(6));
  };

  it('볼록하지 않은 것·구멍 난 것·여러 섬으로 나뉘는 것의 부피가 손셈과 같고 닫혀 있다. 평면이 면이나 구멍의 가장자리에 놓여도 그렇다', () => {
    const [x, y] = [[1, 0, 0], [0, 1, 0]];
    // ㄷ자: 두 섬으로 나뉘는 곳, 안쪽 면과 겹치는 곳(양쪽), 바깥 면과 겹치는 곳(양쪽)
    expect([plane(y!, 1.5), back(plane(y!, 1.5)), plane(y!, 1), back(plane(y!, 1)), plane(y!, 2), back(plane(y!, 2))].map((p) => kept(1, p))).toEqual([2, 0.5, 1.5, 1, 2.5, 0]);
    // 구멍의 가장자리에 놓인 평면과, 구멍을 가로지르는 평면
    expect([plane(x!, 0.5), back(plane(x!, 0.5)), plane(x!, 0.75), plane(y!, 0.75), back(plane(y!, 0.75))].map((p) => kept(2, p))).toEqual([0.125, 0.3125, 0.15625, 0.3125, 0.125]);
    // 두 꼭짓점을 지나는 대각선과, 위 모서리를 지나는 비스듬한 평면
    expect([kept(4, through([Math.SQRT1_2, Math.SQRT1_2, 0], [1, 0, 0])), kept(4, through([Math.SQRT1_2, 0, Math.SQRT1_2], [1, 0.5, 0]))]).toEqual([0.5, 0.5]);
    // 겹쳐 놓인 두 입체는 저마다 자른다: 겹친 곳이 구멍이 되지 않는다
    expect(kept(5, plane([0, 0, 1], 0.4))).toBe(0.25);
  });

  it('섹션 박스는 여섯 평면으로 자른다. 돌린 상자도, 요소 안에 통째로 든 상자도 막힌다', () => {
    expect([kept(1, ...turned(0, [0.5, -1, 0.1], [2.5, 0.5, 0.3])), kept(1, ...turned(0, [0.2, 0.2, 0.1], [0.4, 0.5, 0.3]))]).toEqual([0.2, 0.012]);
    // 30°로 돌린 0.2 × 0.3 × 0.1 상자가 ㄷ자의 왼쪽 다리 안에 든다
    expect([30, -37.4, 17.3].map((d) => {
      const [c, s] = [Math.cos((d * Math.PI) / 180), Math.sin((d * Math.PI) / 180)];
      const mid = [0.5 * c + 0.5 * s, -0.5 * s + 0.5 * c];
      return kept(1, ...turned(d, [mid[0]! - 0.1, mid[1]! - 0.15, 0.2], [mid[0]! + 0.1, mid[1]! + 0.15, 0.3]));
    })).toEqual([0.006, 0.006, 0.006]);
  });

  it('단면에 걸치지 않는 그물은 그대로 돌려주고, 다 잘려 나간 것은 빈 것이다. 뚜껑은 요소의 색이다', () => {
    const [slab] = of.get(2)!;
    const [all, none, some] = [plane([1, 0, 0], 5), plane([1, 0, 0], -1), plane([1, 0, 0], 0.25)].map((p) => finish(cutShape([slab!], [p])));
    expect([all!.meshes.length, all!.meshes[0], none!.meshes, all!.open || none!.open || some!.open]).toEqual([1, slab, [], false]);
    expect([some!.meshes[0]!.color!.map((v) => Number(v.toFixed(3))), some!.meshes[0]!.closed, some!.meshes[0]!.doubleSided, some!.meshes[0]!.id]).toEqual([[0.25, 0.5, 0.75, 1], true, false, slab!.id]);
    // 면마다 색이 다른 입체의 색은 checkCut이 삼각형마다 본다
    expect(kept(4, plane([0, 0, 1], 0.25))).toBe(0.25);
  });

  it('닫히지 않은 요소는 자르기만 하고 막지 않으며, 그렇다고 알린다', () => {
    const m = of.get(3)!;
    const p = plane([0, 0, 1], 0.5);
    const r = finish(cutShape(m, [p]));
    expect([r.open, r.meshes[0]!.closed, r.meshes[0]!.doubleSided, r.meshes.flatMap(soup).some((t) => t.every((q) => q[2]! > 0.499))]).toEqual([true, false, true, false]);
    checkCut(m, r, [p], false);
    // 걸치지 않으면 막지 못한 것도 아니다
    expect(finish(cutShape(m, [plane([0, 0, 1], 3)])).open).toBe(false);
  });

  it('색이 다른 면마다 그물이 나뉜 입체도 한 입체로 막는다', () => {
    const [m] = of.get(1)!;
    const lists: number[][] = [[], [], []];
    for (let t = 0; t < m!.indices!.length; t += 3) lists[(t / 3) % 3]!.push(...m!.indices!.subarray(t, t + 3));
    const parts = lists.map((l, i) => ({ ...m!, closed: undefined, indices: Uint32Array.from(l), color: [i / 2, 0.5, 0, 1] })) as unknown as Mesh3d[];
    const p = through([0.6, 0.8, 0], [1.5, 1, 0]);
    const r = finish(cutShape(parts, [p]));
    checkCut(parts, r, [p], true);
    expect([r.open, r.meshes.length, r.meshes[0]!.closed, !!r.meshes[0]!.colors]).toEqual([false, 1, true, true]);
    expect(volume(r)).toBeCloseTo(kept(1, p), 5);
  });

  it('읽을 수 없는 좌표가 든 그물은 자르지 않고 그대로 넘겨, 쓰는 쪽이 빼고 그 수를 알리게 한다', () => {
    const at = (...v: number[]): Mesh3d => ({ id: '1:1', group: '1:1', color: [1, 1, 1, 1], closed: true, positions: new Float32Array(v), indices: new Uint32Array([0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3]) }) as Mesh3d;
    const sound = at(0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1);
    for (const v of [NaN, Infinity]) {
      const broken = at(0, 0, 0, 1, 0, 0, 0, v, 0, 0, 0, 1);
      const out = finish(cutShape([sound, broken, { ...broken, closed: false }], [plane([1, 0, 0], 0.5)]));
      expect(out.meshes.filter((m) => m.positions === broken.positions)).toHaveLength(2);
      // 온전한 그물은 잘린다: 사면체 1/6에서 절반 크기의 꼭지를 뺀 7/48
      expect(volume({ ...out, meshes: out.meshes.filter((m) => m.positions !== broken.positions) })).toBeCloseTo(7 / 48, 6);
    }
  });

  it('꼴을 고루 섞은 요소를 여러 평면으로 자르면 따로 셈한 부피·겉넓이·색과 같고, 두 조각의 합이 온전한 부피다', async () => {
    const sum = cutTally();
    let halves = 0;
    for (const seed of [3, 11]) {
      const r = dice(seed * 7919);
      const { text, truth } = modelIfc(mixed(r, 12), { move: seed === 3 ? [200345678.5, 450123456.25, 45000] : [0, 0, 0] });
      const more = await opened(text);
      const by = new Map<string, Mesh3d[]>();
      for (const m of more.b.meshes) by.set(m.group!, [...(by.get(m.group!) ?? []), m]);
      const ids = await more.c.byGuid(truth.map((t) => guid(t.g)));
      for (const [i, t] of truth.entries()) {
        const meshes = by.get(`1:${ids[i]}`)!;
        const tris = meshes.flatMap(soup);
        const any = (): number[] => tris[Math.floor(r() * tris.length)]![Math.floor(r() * 3)]!;
        const mid = (): number[] => ((a, b) => a.map((v, k) => (v + b[k]!) / 2))(any(), any());
        const unit = (a: number[]): number[] => a.map((v) => v / Math.hypot(...a));
        const way = (): number[] => unit([r() - 0.5, r() - 0.5, r() - 0.5]);
        const [a, b, c] = tris.reduce((x, y) => (r() < 0.3 ? y : x));
        const [u, v] = [b.map((e, k) => e - a[k]!), c.map((e, k) => e - a[k]!)];
        const box = (deg: number, at: () => number[]): CutPlane[] => {
          const [p, q] = [at(), at()].map((e) => turned(deg, [0, 0, 0], [0, 0, 0]).filter((_, k) => !(k % 2)).map((s) => dot([...s.normal], e)));
          return turned(deg, p!.map((e, k) => Math.min(e, q![k]!)), p!.map((e, k) => Math.max(e, q![k]!) + 0.01));
        };
        const one = through(way(), mid());
        const sides = [
          [one], [back(one)],
          // 면·모서리·꼭짓점과 겹침
          [through(unit(cross(u, v)), a)], [back(through(unit(cross(u, v)), a))], [through(unit(cross(u, way())), a)], [through(way(), any())],
          box(0, mid), box([17.3, 0.02, 179.98, -37.4][i % 4]!, any),
        ].map((planes) => {
          const out = finish(cutShape(meshes, planes));
          checkCut(meshes, out, planes, t.vol !== null, sum);
          return volume(out);
        });
        if (t.vol !== null && Math.abs(sides[0]! + sides[1]! - t.vol) < 1e-5 * Math.max(1, t.vol)) halves++;
      }
      more.c.dispose();
    }
    expect([sum.cuts, sum.nudged]).toEqual([192, 0]);
    // 24개 가운데 열린 껍질이 든 여덟을 뺀 열여섯
    expect([sum.volumes, halves]).toEqual([16 * 8, 16]);
    expect([sum.crossed > 130, sum.caps > 90, sum.gone > 5, sum.open > 20]).toEqual([true, true, true, true]);
  });
});
