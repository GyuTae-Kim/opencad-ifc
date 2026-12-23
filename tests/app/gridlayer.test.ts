// @vitest-environment jsdom
/** 3D 보기의 격자 축선과 축 이름(37차 — gridlayer.ts). 뷰어는 장면 (x, y, z) → 화면 (100x, 300 − 100y)인 위에서 본 대역이다 */
import type { Viewer3d } from 'opencad-viewer3d';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GridLayer, slide } from '../../src/app/gridlayer';
import { TreeModel } from '../../src/app/tree';
import { Visibility } from '../../src/app/visibility';
import type { GridLines, ModelIndexData } from '../../src/contracts';

const W = 400, H = 300;
const grid = (id: number, ...axes: [string, number[]][]): GridLines => ({ id, axes: axes.map(([tag, points]) => ({ tag, points })) });
/** A(가로 y 1), 1·2(세로 x 1·3), 닫힌 네모 R */
const G = grid(7, ['A', [0.5, 1, 0, 3.5, 1, 0]], ['1', [1, 0.5, 0, 1, 2.5, 0]], ['2', [3, 0.5, 0, 3, 2.5, 0]], ['', [2, 0.5, 0, 2, 2.5, 0]], ['R', [1.5, 1.5, 0, 2.5, 1.5, 0, 2.5, 2, 0, 1.5, 1.5, 0]]);

let layer: HTMLElement;
let v: { sections: { normal: number[]; offset: number }[]; setItemVisible: ReturnType<typeof vi.fn>; setItemLooks: ReturnType<typeof vi.fn>; project: ReturnType<typeof vi.fn> };
let zoom = 1;
let own: GridLayer;
beforeEach(() => {
  zoom = 1;
  layer = document.createElement('div');
  Object.defineProperties(layer, { clientWidth: { value: W }, clientHeight: { value: H } });
  const project = ([x, y]: number[]) => ({ x: 100 * zoom * x!, y: H - 100 * zoom * y!, behind: false, onScreen: 100 * zoom * x! >= 0 && 100 * zoom * x! <= W && 100 * zoom * y! >= 0 && 100 * zoom * y! <= H });
  v = { sections: [], setItemVisible: vi.fn(), setItemLooks: vi.fn(), project: vi.fn(project) };
  own = new GridLayer(v as unknown as Viewer3d, layer);
});
/** 보이는 이름과 자리 */
const tags = (): string[] => [...layer.querySelectorAll<HTMLElement>('.grid-tag')].filter((t) => !t.hidden).map((t) => `${t.textContent} ${/translate\((-?\d+)px, (-?\d+)px\)/.exec(t.style.transform)!.slice(1).join()}`);

describe('grid axes in the 3D view', () => {
  it('makes one dashed line set per grid around its own origin, left out of the fit range, with the names at both ends', () => {
    const far = grid(8, ['X', [2e5, 0, 1, 2e5 + 3, 0, 1]]);
    const [a, b] = own.load([G, far], false);
    expect(a).toMatchObject({ id: 'grid:7', dashed: true, fit: false, origin: [0.5, 1, 0] });
    // 토막 수: 직선 넷 + 네모 세 변
    expect(a!.positions).toHaveLength(7 * 6);
    // 200 km 밖에서도 float32가 mm를 잃지 않는다
    expect([b!.origin, [...b!.positions]]).toEqual([[2e5, 0, 1], [0, 0, 0, 3, 0, 0]]);
    expect('fit' in own.load([G], true)[0]!).toBe(false);
    own.show(() => true);
    expect(tags()).toEqual(['A 50,200', 'A 350,200', '1 100,250', '1 100,50', '2 300,250', '2 300,50', 'R 150,150']);
    expect(layer.querySelector('.grid-tag [translate="no"]')).not.toBeNull();
    own.clear();
    expect(layer.childElementCount).toBe(0);
  });

  it('hides a grid with its names, cannot be picked, and moves to the cut height in a storey plan', () => {
    own.load([G], false);
    own.show(() => false);
    expect([v.setItemVisible.mock.calls, tags()]).toEqual([[['grid:7', false]], []]);
    own.show(() => true, 1.2);
    expect(v.setItemLooks.mock.lastCall).toEqual([[['grid:7', { pickable: false, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 1.2, 1] }]]]);
    expect(v.project.mock.lastCall![0][2]).toBe(1.2);
    own.show(() => true);
    expect(v.setItemLooks.mock.lastCall![0]).toEqual([['grid:7', { pickable: false, matrix: null }]]);
  });

  // 저장한 그림에도 화면에 보이는 이름만, 같은 자리에 그림 배율로 그린다(38차)
  it('draws the names seen on screen into a saved picture at its own scale, and leaves the picture alone when none is seen', async () => {
    const calls: unknown[][] = [];
    const ctx = new Proxy({ measureText: (t: string) => ({ width: 7 * t.length }) } as Record<string, unknown>, {
      get: (o, k: string) => o[k] ?? ((...a: unknown[]) => void calls.push([k, ...a])),
      set: () => true,
    });
    const drawn = new Blob(['drawn']);
    let size: number[] = [];
    vi.stubGlobal('createImageBitmap', async () => ({ width: 2 * W, height: 2 * H }));
    const get = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
    const out = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, ok) {
      size = [this.width, this.height];
      ok(drawn);
    });
    try {
      const shot = new Blob(['shot']);
      own.load([G], false);
      own.show(() => false);
      expect([await own.stamp(shot), calls.length]).toEqual([shot, 0]);
      own.show(() => true);
      v.sections = [{ normal: [1, 0, 0], offset: 2 }]; // x 2보다 오른쪽(2와 A의 오른쪽 끝)은 잘렸다
      expect(await own.stamp(shot)).toBe(drawn);
      expect([size, calls.filter((c) => c[0] === 'scale')]).toEqual([[800, 600], [['scale', 2, 2]]]);
      expect(calls.filter((c) => c[0] === 'fillText').map(([, text, x, y]) => `${text} ${x},${y}`)).toEqual(['A 50,200.5', '1 100,250.5', '1 100,50.5', 'R 150,150.5']);
    } finally {
      vi.unstubAllGlobals();
      get.mockRestore();
      out.mockRestore();
    }
  });

  it('slides a name along its axis to the edge when its end is off the screen, and hides a name on top of another', () => {
    own.load([G], false);
    zoom = 1.25; // A의 오른쪽 끝 x 437, 세로 축의 위 끝 y −12
    own.show(() => true);
    expect(tags()).toEqual(['A 63,175', 'A 389,175', '1 125,238', '1 125,11', '2 375,238', '2 375,11', 'R 188,113']);
    own.load([grid(7, ['A', [1, 1, 0, 3, 1, 0]], ['1', [1.1, 1, 0, 1.1, 2, 0]], ['12', [3.25, 1, 0, 3.25, 2, 0]])], false);
    zoom = 1;
    own.show(() => true);
    // 1의 아래 끝은 A와 10 px 떨어져 숨고, 두 글자 이름은 25 px 떨어져도 겹친다
    expect(tags()).toEqual(['A 100,200', 'A 300,200', '1 110,100', '12 325,100']);
  });

  it('hides the names at the ends a section cuts off, but keeps them right below the cut of a storey plan', () => {
    own.load([G], false);
    v.sections = [{ normal: [1, 0, 0], offset: 2 }];
    own.show(() => true);
    expect(tags()).toEqual(['A 50,200', '1 100,250', '1 100,50', 'R 150,150']);
    // 돌린 단면(55차): x + y > 3.2인 끝의 이름만 걷는다
    v.sections = [{ normal: [Math.SQRT1_2, Math.SQRT1_2, 0], offset: 3.2 * Math.SQRT1_2 }];
    own.show(() => true);
    expect(tags()).toEqual(['A 50,200', '1 100,250', 'R 150,150']);
    v.sections = [{ normal: [0, 0, 1], offset: 1.2 }];
    own.show(() => true, 1.199);
    expect(tags()).toHaveLength(7);
    own.show(() => true, 1.201);
    expect(tags()).toEqual([]);
  });

  it('finds where the line enters the screen, if it does', () => {
    expect(slide({ x: -100, y: 50 }, { x: 100, y: 50 }, W, H)).toEqual([0, 50]);
    expect(slide({ x: 200, y: 500 }, { x: 200, y: 100 }, W, H)).toEqual([200, 300]);
    expect(slide({ x: -50, y: 50 }, { x: -50, y: 80 }, W, H)).toBeNull();
    expect(slide({ x: -100, y: 0 }, { x: 0, y: -100 }, W, H)).toBeNull();
  });
});

describe('the grids of a storey plan', () => {
  /** 건물 2 → 층 10(격자 100)·층 11·층 12(격자 120), 건물 3 → 층 13(격자 없음), 건물 밖 격자 */
  const model = (loose: boolean) => {
    const nodes: [number, number, number][] = [[1, -1, 0], [2, 0, 1], [10, 1, 2], [100, 2, 3], [11, 1, 2], [12, 1, 2], [120, 5, 3], [3, 0, 1], [13, 7, 2], ...(loose ? ([[130, 0, 3]] as [number, number, number][]) : [])];
    const first = nodes.map((_, i) => nodes.findIndex(([, p]) => p === i));
    const next = nodes.map(([, p], i) => nodes.findIndex(([, q], j) => j > i && q === p));
    const t = new TreeModel(
      { ids: Uint32Array.from(nodes, (n) => n[0]), parent: Int32Array.from(nodes, (n) => n[1]), first: Int32Array.from(first), next: Int32Array.from(next), cls: Uint16Array.from(nodes, (n) => n[2]), flags: new Uint8Array(nodes.length), names: nodes.map(() => '') } as unknown as ModelIndexData['tree'],
      ['IfcProject', 'IfcBuilding', 'IfcBuildingStorey', 'IfcGrid'].map((name, cls) => ({ cls, name, count: 1 })),
    );
    const storeys = ([[10, 0], [11, 3], [12, 5], [13, 0]] as const).map(([id, elevation]) => ({ node: t.nodeOf(id), id, name: '', elevation }));
    own.load([100, 120, ...(loose ? [130] : [])].map((id) => grid(id, ['A', [0, 0, 0, 1, 0, 0]])), false);
    const vis = new Visibility(t);
    const of = (id: number, whole = true): number[] => own.forPlan(storeys, storeys.find((s) => s.id === id)!, t, vis, whole).map((g) => g.id);
    return { vis, of, t };
  };

  it('are those of the storey, else those of no storey, else those of the nearest storey of the same building', () => {
    const { vis, of } = model(false);
    expect([of(10), of(11), of(12), of(13)]).toEqual([[100], [120], [120], []]);
    vis.hidden.add(120);
    expect(of(11)).toEqual([100]);
    const free = model(true);
    expect([free.of(10), free.of(11), free.of(13)]).toEqual([[100], [130], [130]]);
  });

  it('are only the visible ones while the user looks at picked elements inside the plan, and none once the class is off', () => {
    const { vis, of } = model(true);
    vis.isolate([100], '');
    expect([of(11, false), of(11)]).toEqual([[100], [130]]);
    vis.setClassVisible(3, false);
    expect([of(11, false), of(11)]).toEqual([[], []]);
  });
});
