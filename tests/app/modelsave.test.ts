// @vitest-environment jsdom
/**
 * 3D 모델로 저장(54차 — glb.ts·stl.ts·modelsave.ts). 쓴 파일을 따로 만든 읽개(modelread.ts)로 다시 읽어 화면의 요소와, 손으로 셈한 답(modelifc.ts)과 요소마다 견준다.
 * 앱 시험은 진짜 모델 워커로 손으로 적은 IFC를 열고, 저장 창을 눌러 나온 파일을 읽는다
 */
import type { Mesh3d } from 'opencad-viewer3d';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../site/i18n.mjs';
import type { Rgba } from '../../src/contracts';
import { frameOf, seated } from '../../src/app/align';
import { IfcApp, readBytes } from '../../src/app/app';
import { finish } from '../../src/app/clashgeom';
import { ModelClient } from '../../src/app/client';
import { glbOf, type ModelFile } from '../../src/app/glb';
import { installLocalization } from '../../src/app/i18n';
import { pickType } from '../../src/app/save';
import { stlOf } from '../../src/app/stl';
import { adorn, canon } from './extrasmake';
import { until } from './fakes';
import { asViewer, client, file, Seen3d } from './house';
import { checkGlb, checkStl, opened, type Opened, tally, together, whole } from './modelcheck';
import { dice, guid, mixed, modelIfc, type Body, type Thing, type V3 } from './modelifc';
import { type GlbNode, readGlb, readStl, upright, volumeOf } from './modelread';

const box = (x: number, y: number, h: number, more: Partial<Body> = {}): Body => ({ poly: [[0, 0], [x, 0], [x, y], [0, y]], h, ...more });
const glb = (files: readonly ModelFile[], shift: V3 = [0, 0, 0]) => {
  const w = finish(glbOf(files, shift));
  const bytes = together(w.parts);
  expect(bytes.length).toBe(w.bytes);
  return { bytes, lost: w.lost, ...readGlb(bytes) };
};

describe('쓴 파일을 다시 읽으면', () => {
  it('요소마다 자리·색·이름·부피가 화면의 것과 손셈의 답과 같다(기운 면·기운 뻗기·구멍·거울·축마다 다른 배율·조립품·겹친 파일·먼 좌표)', async () => {
    const [a, b] = [tally(), tally()];
    const seen = { far: 0, over: 0, mirrored: 0, skewed: 0, thin: 0, holes: 0, slant: 0, lean: 0, cuts: 0, clear: 0, tinted: 0, torn: 0, parts: 0 };
    for (let k = 1; k <= 4; k++) {
      const r = dice(k * 7919);
      const move: V3 = k % 2 ? [200345678.5 + k, 450123456.25, 45000] : [0, 0, 0];
      const things = mixed(r, 14);
      const { text, truth } = modelIfc(things, { move, unit: k > 2 ? 'm' : 'mm' });
      const o = await opened(text);
      const files = [await whole(o, `모형 "${k}"`)];
      const s = o.index.shift;
      let more: Opened | null = null;
      if (k > 1) {
        // 겹친 파일: 돌리고 옮긴 자리
        more = await opened(modelIfc(mixed(r, 5), { move: k === 3 ? move : [5000, 1000, 0] }).text);
        const q = more.index.shift;
        const f = frameOf({ move: [r() * 50, r() * 50, 1], turn: r() * 360, origin: false }, { d: [q[0] - s[0], q[1] - s[1], q[2] - s[2]], mid: [0, 0, 0], zero: [-s[0], -s[1], -s[2]] });
        files.push(await whole(more, '겹친 파일', (m) => ({ ...m, ...seated(m, f) })));
        seen.over++;
      }
      // 못 만든 형상이 없어야 아래의 견줌이 모두를 본다
      expect([o.b.failed, o.b.warnings]).toEqual([[], []]);
      const g = finish(glbOf(files, s));
      checkGlb(together(g.parts), files, s, truth, a);
      const stl = finish(stlOf(files, s));
      checkStl(together(stl.parts), files, s, stl.open, truth, b);
      expect([g.lost, stl.lost]).toEqual([0, 0]);
      // 닫히지 않았다고 센 요소는 열린 껍질로 적은 요소다
      expect(stl.open.filter((x) => !x.file).map((x) => Number(files[0]!.guids.get(x.id))).sort()).toEqual(truth.filter((t) => t.vol === null).map((t) => t.g).sort());
      seen.torn += stl.open.length;
      seen.far += +!!s.some(Boolean);
      for (const t of things) {
        seen.mirrored += +!!t.map?.mirror;
        seen.skewed += +!!(t.map && new Set(t.map.scale).size > 1 && t.map.origin?.z);
        seen.cuts += +!!t.cut;
        seen.parts += +(t.of !== undefined);
        for (const x of t.bodies ?? []) {
          seen.thin += +x.poly.some((p, i) => Math.hypot(p[0] - x.poly[(i + 1) % x.poly.length]![0], p[1] - x.poly[(i + 1) % x.poly.length]![1]) < 1);
          seen.holes += +!!x.hole;
          seen.slant += +!!x.slant;
          seen.lean += +!!x.lean;
          seen.clear += +!!x.color?.[3];
          seen.tinted += +!!x.tints;
        }
      }
      for (const x of [o, more]) x?.c.dispose();
    }
    // 꼴이 골고루 들었는지
    expect(Object.entries(seen).filter(([, n]) => n < 2)).toEqual([]);
    expect([a.elements, a.points, a.triangles]).toEqual([b.elements, b.points, b.triangles]);
    expect([a.elements, a.points]).toEqual([71, 56]);
    expect(a.volumes).toBeGreaterThan(35);
    expect(a.pieces).toBeGreaterThan(a.elements);
  });

  /** 손으로 넣은 그물을 요소 하나로 */
  const alone = async (o: Opened, meshes: Mesh3d[], color?: Rgba): Promise<ModelFile> => {
    const f = await whole(o, 'a.ifc');
    return { ...f, items: [{ id: f.items[0]!.id, meshes, color }] };
  };
  /** 한 꼭짓점이 원점인 사면체(부피 1/6 m³) */
  const TETRA = { positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]), normals: new Int8Array([-73, -73, -73, 0, 127, 0, 0, 0, 0, 127, 0, 0, 0, 0, 127, 0]), indices: new Uint32Array([0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3]) };
  const tetra = (o: Partial<Mesh3d>): Mesh3d => ({ id: 'a', ...TETRA, color: [1, 0.5, 0, 1], doubleSided: false, ...o }) as Mesh3d;
  const ONE = modelIfc([{ g: 1, bodies: [box(1000, 200, 3000)] }]).text;

  it('거울·전단 자리의 겉이 바깥을 향한다. 풀리는 자리는 행렬로 적어 메시를 나눠 쓰고, 풀리지 않는 자리는 정점에 곱한다', async () => {
    const o = await opened(ONE);
    const mirror = [-2, 0, 0, 0, 0, 3, 0, 0, 0, 0, 1, 0, 5, 6, 7, 1];
    // x축이 z로 기운 전단과, 그 거울
    const skew = [1, 0, 0.5, 0, 0, 1, 0, 0, 0, 0, 2, 0, -5, 0, 0, 1];
    const both = skew.map((v, i) => (i < 4 ? -v : v));
    const meshes = [mirror, skew, both, null].map((m, i) => tetra({ id: `m${i}`, origin: [1, 2, 3], ...(m ? { matrix: Float64Array.from(m) } : {}) }));
    const f = await alone(o, meshes);
    const { json, nodes } = glb([f]);
    const pieces = nodes.flatMap((n) => n.pieces);
    const vol = (k: number): number[] => pieces.map((p) => volumeOf(upright(p.P))).filter((v) => Math.abs(v - k / 6) < 1e-6);
    // 부피의 부호가 양수다: 행렬식의 절댓값 6·2·2·1
    expect([vol(6).length, vol(2).length, vol(1).length, pieces.length]).toEqual([1, 2, 1, 4]);
    expect(json.nodes.filter((n) => n.matrix).map((n) => [n.matrix!.slice(0, 3), n.matrix!.slice(12, 15)])).toEqual([[[-2, 0, 0], [3, 12, 10]]]);
    expect(pieces.filter((p) => p.twoSided)).toEqual([]);
    // 꼭짓점의 법선은 가운데에서 바깥을 향한 채다
    for (const { P, N } of pieces) {
      const mid = [0, 1, 2].map((k) => P.reduce((t, v, i) => (i % 3 === k ? t + v : t), 0) / (P.length / 3));
      for (let i = 0; i < P.length; i += 3) expect([0, 1, 2].reduce((t, k) => t + N![i + k]! * (P[i + k]! - mid[k]!), 0)).toBeGreaterThan(0);
    }
    // 정점은 그대로인 것 하나와 곱한 것 둘
    expect([new Set(pieces.map((p) => p.position)).size, json.meshes!.length]).toEqual([3, 3]);
    const w = finish(stlOf([f], [0, 0, 0]));
    const { P, N } = readStl(together(w.parts));
    expect(volumeOf(P) / 1e9).toBeCloseTo((6 + 2 + 2 + 1) / 6, 6);
    // 삼각형마다 적은 법선이 세 점의 감는 방향과 같다
    for (let t = 0; t < N.length; t += 3) {
      const [u, v] = [3, 6].map((e) => [0, 1, 2].map((k) => P[t * 3 + e + k]! - P[t * 3 + k]!)) as [number[], number[]];
      expect((u[1]! * v[2]! - u[2]! * v[1]!) * N[t]! + (u[2]! * v[0]! - u[0]! * v[2]!) * N[t + 1]! + (u[0]! * v[1]! - u[1]! * v[0]!) * N[t + 2]!).toBeGreaterThan(0);
    }
    o.c.dispose();
  });

  it('색인은 정점 65,535개까지만 16비트다. 색인이 없는 그물과 면마다 옅은 색도 옮긴다', async () => {
    const o = await opened(ONE);
    const many = (n: number): Mesh3d => {
      const positions = new Float32Array(n * 3);
      positions.set(TETRA.positions);
      positions.set([0, 0, 1], (n - 1) * 3);
      return tetra({ id: `n${n}`, positions, normals: undefined, indices: new Uint32Array([0, 2, 1, 0, 1, n - 1]) });
    };
    const loose = tetra({ id: 'loose', indices: undefined, normals: undefined, positions: new Float32Array(0) });
    const flat = Float32Array.from([...TETRA.indices].flatMap((v) => [...TETRA.positions.subarray(v * 3, v * 3 + 3)]));
    const tinted = tetra({ id: 'tint', colors: Float32Array.from({ length: 16 }, (_, i) => (i % 4 === 3 ? (i < 4 ? 0.4 : 1) : 0.5)) } as Partial<Mesh3d>);
    const { json, nodes } = glb([await alone(o, [many(65535), many(65536), { ...loose, positions: flat }, tinted])]);
    const kinds = json.meshes!.flatMap((m) => m.primitives).map((p) => (p.indices === undefined ? 0 : json.accessors![p.indices]!.componentType));
    expect(kinds).toEqual([5123, 5125, 0, 5123]);
    const [, , c, d] = nodes.flatMap((n) => n.pieces);
    expect(volumeOf(upright(c!.P))).toBeCloseTo(1 / 6, 9);
    // sRGB 0.5는 선형 0.2140
    expect([d!.blend, c!.blend, [...d!.color.subarray(0, 4)].map((v) => Number(v.toFixed(3)))]).toEqual([true, false, [0.214, 0.214, 0.214, 0.4]]);
    o.c.dispose();
  });

  it('수가 아닌 좌표가 든 조각만 빼고 센다. 짝이 없는 대리 문자와 따옴표가 든 이름도 읽히는 JSON이 된다', async () => {
    const o = await opened(ONE);
    const bad = tetra({ id: 'bad', positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, NaN, 0, 0, 0, 1) });
    const f = await alone(o, [bad, tetra({ id: 'ok' }), tetra({ id: 'off', matrix: new Float64Array(16).fill(NaN) })], [0, 0, 1, 0.5]);
    const got = glb([{ ...f, name: '모형\ud800 "가"\n\\' }]);
    expect([got.lost, got.nodes[got.roots[0]!]!.name, got.nodes.flatMap((n) => n.pieces).map((p) => [p.blend, [...p.color.subarray(0, 4)]])]).toEqual([1, '모형\ufffd "가"\n\\', [[true, [0, 0, 1, 0.5]]]]);
    const s = finish(stlOf([f], [0, 0, 0]));
    expect([s.lost, readStl(together(s.parts)).P.length / 9, s.open]).toEqual([1, 4, []]);
    // 담을 것이 하나도 없어도 읽히는 파일이다
    const none = glb([{ ...f, items: [{ id: f.items[0]!.id, meshes: [bad] }] }]);
    expect([none.lost, none.json.buffers, none.nodes.length]).toEqual([1, undefined, 5]);
    o.c.dispose();
  });

  it('형상을 나눠 쓰는 요소들은 파일에서도 정점과 메시를 나눠 쓰고, 색만 다르면 정점만 나눠 쓴다', async () => {
    const kit = { bodies: [box(500, 300, 800, { color: [0.2, 0.4, 0.6, 0] })] };
    const things: Thing[] = Array.from({ length: 12 }, (_, i) => ({ g: 10 + i, at: [i * 1000, 0, 0], ...kit, map: { key: 'k', scale: i % 2 ? [1, 1, 1] : [1, 2, 1] } }));
    const o = await opened(modelIfc(things).text);
    const f = await whole(o, 'a.ifc');
    const same = glb([f]);
    const pieces = (nodes: GlbNode[]) => nodes.flatMap((n) => n.pieces);
    expect([pieces(same.nodes).length, same.json.meshes!.length, new Set(pieces(same.nodes).map((p) => p.position)).size]).toEqual([12, 1, 1]);
    const hued = glb([{ ...f, items: f.items.map((x, i) => ({ ...x, color: [i % 3 ? 1 : 0, 0, 0, 1] as Rgba })) }]);
    expect([pieces(hued.nodes).length, hued.json.meshes!.length, new Set(pieces(hued.nodes).map((p) => p.position)).size]).toEqual([12, 2, 1]);
    expect(hued.bytes.length).toBeLessThan(same.bytes.length + 1000);
    o.c.dispose();
  });
});

// ───────────────────────── 앱 ─────────────────────────

/** 1층: 기운 벽·투명 벽(개구부)·실·조립품(부품 하나), 2층: 보·열린 판 */
const HOUSE: Thing[] = [
  { g: 1, name: '기운 벽', bodies: [box(3000, 200, 2400, { slant: [0.1, 0], color: [0.8, 0.2, 0.2, 0] })] },
  { g: 2, name: '유리', at: [0, 3000, 0], bodies: [{ poly: [[0, 0], [2400, 0], [2400, 700], [0, 700]], h: 250, color: [0.2, 0.6, 0.9, 0.6] }], cut: { at: [500, 100, -100], size: [600, 300, 600] } },
  { g: 3, name: '거실', cls: 'IFCSPACE', at: [4000, 0, 0], bodies: [box(2000, 2000, 2400)] },
  { g: 4, name: '틀', cls: 'IFCELEMENTASSEMBLY' },
  { g: 5, name: '살', cls: 'IFCMEMBER', of: 4, at: [8000, 0, 0], bodies: [box(100, 100, 2000)] },
  { g: 6, name: '보', cls: 'IFCBEAM', storey: 1, at: [0, 0, 0], z: [1, 0, 0.2], x: [0, 1, 0], bodies: [box(200, 400, 4000)] },
  { g: 7, name: '열린 판', cls: 'IFCPLATE', storey: 1, at: [0, 5000, 0], bodies: [box(500, 500, 100, { open: true })] },
];
const SHOWN = ['기운 벽', '보', '살', '열린 판', '유리'];

let saves: { name: string; blob: Blob }[] = [];
let undo: (() => void) | undefined;
afterEach(() => {
  undo?.();
  undo = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
  localStorage.clear();
  saves = [];
});

const $ = <T extends HTMLElement = HTMLElement>(q: string): T => document.querySelector<T>(q)!;
const button = (text: string, at: ParentNode = document): HTMLButtonElement | undefined => [...at.querySelectorAll('button')].find((b) => b.textContent === text);
const texts = (q: string): string[] => [...document.querySelectorAll(q)].map((x) => x.textContent!);
const selects = (): HTMLSelectElement[] => [...document.querySelectorAll<HTMLSelectElement>('.model-dlg select')];
const choose = (i: number, value: string): void => {
  selects()[i]!.value = value;
  selects()[i]!.dispatchEvent(new Event('change'));
};
/** 「속성·수량·재질·분류도 담기」 */
const props = (): HTMLInputElement => $<HTMLInputElement>('.model-dlg .dlg-body > label.inline input');
const status = (): string => $('.model-dlg [role=status]').textContent!;
const tallied = (): string => $('.model-dlg .note').textContent!;
type Inner = { vis: { hidden: Set<number>; hiddenClasses: Set<number>; setColors(g: { ids: number[]; color: Rgba }[]): void }; visChanged(): void; btn: { more: HTMLButtonElement } };

async function start(text = modelIfc(HOUSE).text, path = '/', first: ModelClient = client()) {
  history.replaceState(null, '', path);
  document.body.innerHTML = '<div id="app"></div>';
  const view = new Seen3d();
  const root = $('#app');
  const app = new IfcApp(root, { client: first, otherClient: client, viewer: () => asViewer(view) });
  app.mount();
  if (path !== '/') undo = await installLocalization(root);
  vi.stubGlobal('showSaveFilePicker', async (o: { suggestedName: string }) => ({ name: o.suggestedName, createWritable: async () => ({ write: async (blob: Blob) => void saves.push({ name: o.suggestedName, blob }), close: async () => {} }) }));
  await expect(app.openFile(new File([text], '집.ifc'), '집.ifc')).resolves.toBe(true);
  await until(() => view.ready);
  const ids = await app.client.byGuid([1, 2, 3, 4, 5, 6, 7].map(guid));
  const inner = app as unknown as Inner;
  const lay = (...list: [string, string][]): Promise<number> => app.layOver(list.map(([t, name]) => new File([t], name)));
  /** 문서 메뉴로 창을 연다 */
  const open = async (label = '3D 모델로 저장(GLB·STL)'): Promise<void> => {
    $('.model-dlg')?.remove();
    inner.btn.more.click();
    const item = (): HTMLButtonElement | undefined => [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === label);
    await until(item);
    item()!.click();
    await until(() => $('.model-dlg') || texts('.toast-text').some((t) => t.includes('형상을 다 만든 뒤에')));
  };
  /** 저장을 누르고 끝나기를 기다려 새 파일을 준다 */
  const save = async (closing = '닫기'): Promise<Uint8Array> => {
    const n = saves.length;
    $('.model-dlg button.primary').click();
    await until(() => saves.length > n && button(closing, $('.model-dlg')));
    return new Uint8Array(await readBytes(saves.at(-1)!.blob));
  };
  /** 저장한 GLB에서 형상을 가진 요소의 이름 */
  const names = async (): Promise<string[]> => shapes(readGlb(await save()).nodes).map((n) => n.name!).sort();
  return { app, inner, view, ids, lay, open, save, names };
}
const shapes = (nodes: GlbNode[]): GlbNode[] => nodes.filter((n) => n.extras.class && (n.pieces.length || n.children.some((c) => !nodes[c]!.extras.class && nodes[c]!.pieces.length)));

describe('3D 모델로 저장 창', () => {
  it('보이는 요소만 담고(숨김·격리·X-ray), 「모든 요소」는 숨긴 것도 담는다. 실은 켰을 때만 담는다', async () => {
    const { app, inner, ids, open, names, save } = await start();
    await open();
    expect(tallied()).toMatch(/^요소 5개 · 삼각형 [\d,]+개$/);
    expect(await names()).toEqual(SHOWN);
    expect([saves[0]!.name, saves[0]!.blob.type, status()]).toEqual(['집.glb', 'model/gltf-binary', expect.stringMatching(/^저장했습니다: 요소 5개 · [\d.]+ [KM]?B$/)]);
    app.select([ids[0]!]);
    app.hideSelected();
    await open();
    expect(await names()).toEqual(SHOWN.slice(1));
    choose(1, 'whole');
    expect(await names()).toEqual(SHOWN);
    app.select([ids[5]!]);
    app.isolateSelected();
    await open();
    expect(await names()).toEqual(['보']);
    // X-ray로 옅게 보이는 것은 담지 않는다
    app.setXray(true);
    await open();
    expect(await names()).toEqual(['보']);
    app.setXray(false);
    app.showAll();
    inner.vis.hiddenClasses.clear();
    await open();
    expect(await names()).toEqual(['거실', ...SHOWN].sort());
    choose(1, 'whole');
    expect(await names()).toEqual(SHOWN);
    // 고른 층만 보면 그 층의 것만. 나무에는 위의 층과 건물만 남는다
    app.showAll();
    app.onlyStorey((await app.client.byGuid([guid(9003)]))[0]!);
    await open();
    const { nodes, roots } = readGlb(await save());
    expect(nodes.map((n) => n.name).sort()).toEqual(['2층', '가동', '보', '열린 판', '집.ifc', '프로젝트']);
    expect(nodes[roots[0]!]!.name).toBe('집.ifc');
    // 모두 숨기면 저장하지 않는다
    ids.forEach((id) => inner.vis.hidden.add(id));
    await open();
    expect(tallied()).toBe('담을 요소가 없습니다.');
    expect($<HTMLButtonElement>('.model-dlg button.primary').disabled).toBe(true);
    choose(1, 'whole');
    expect([tallied(), $<HTMLButtonElement>('.model-dlg button.primary').disabled]).toEqual([expect.stringMatching(/^요소 5개/), false]);
  });

  it('형상을 만들지 못해 빠지는 요소의 수를 적는다. 고른 범위에 드는 것만 센다', async () => {
    const { app, open } = await start(file([{ g: 1, name: '벽' }, { g: 2, name: '깨진 벽', dot: 1 }]));
    await open();
    expect(tallied()).toBe('요소 1개 · 삼각형 12개 · 형상을 만들지 못해 빠지는 요소 1개');
    app.select([(await app.client.byGuid([guid(1)]))[0]!]);
    app.isolateSelected();
    await open();
    expect(tallied()).toBe('요소 1개 · 삼각형 12개');
    choose(1, 'whole');
    expect(tallied()).toContain('빠지는 요소 1개');
  });

  it('조립품의 부품은 조립품 아래에 있고, 이름·GlobalId·클래스가 파일의 것이다', async () => {
    const { open, save } = await start();
    await open();
    const { nodes } = readGlb(await save());
    const chain = (name: string): unknown[] => {
      const out: unknown[] = [];
      for (let n = nodes.findIndex((x) => x.name === name); n >= 0; n = nodes[n]!.parent) out.push([nodes[n]!.name, nodes[n]!.extras.class, nodes[n]!.extras.GlobalId]);
      return out;
    };
    expect(chain('살')).toEqual([['살', 'IfcMember', guid(5)], ['틀', 'IfcElementAssembly', guid(4)], ['1층', 'IfcBuildingStorey', guid(9002)], ['가동', 'IfcBuilding', guid(9001)], ['프로젝트', 'IfcProject', guid(9000)], ['집.ifc', undefined, undefined]]);
    const [glass, wall] = ['유리', '기운 벽'].map((x) => nodes.find((n) => n.name === x)!.pieces);
    expect([glass!.every((p) => p.blend && Math.abs(p.color[3]! - 0.4) < 1e-4), wall!.some((p) => p.blend)]).toEqual([true, false]);
    // 개구부만큼 뺀 부피(m³): 2.4 × 0.7 × 0.25 − 0.6 × 0.3 × 0.25
    expect(glass!.reduce((s, p) => s + volumeOf(upright(p.P)), 0)).toBeCloseTo(0.375, 6);
  });

  it('색칠이 켜졌으면 칠한 색이 기본이고 파일의 색도 고를 수 있다. STL에서는 색을 묻지 않는다', async () => {
    const { inner, ids, open, save } = await start();
    await open();
    expect(selects().length).toBe(2);
    inner.vis.setColors([{ ids: [ids[0]!, ids[1]!], color: [0, 1, 0, 1] }]);
    await open();
    expect([selects().length, selects()[2]!.value, selects()[2]!.closest('label')!.hidden]).toEqual([3, 'now', false]);
    const hue = (nodes: GlbNode[], name: string): string => [...nodes.find((n) => n.name === name)!.pieces[0]!.color.subarray(0, 4)].map((v) => v.toFixed(2)).join();
    const now = readGlb(await save()).nodes;
    choose(2, 'own');
    const own = readGlb(await save()).nodes;
    // 0.8은 선형 0.60, 0.2는 0.03
    expect([hue(now, '기운 벽'), hue(now, '유리'), hue(own, '기운 벽'), hue(now, '보') === hue(own, '보')]).toEqual(['0.00,1.00,0.00,1.00', '0.00,1.00,0.00,1.00', '0.60,0.03,0.03,1.00', true]);
    choose(0, 'stl');
    expect(selects()[2]!.closest('label')!.hidden).toBe(true);
  });

  it('STL은 mm로 적고 닫히지 않은 요소의 수를 알려 고를 수 있게 한다. 단면을 켜도 통째로 담는다고 적는다', async () => {
    const { app, view, ids, open, save } = await start();
    view.sections = [{}];
    await open();
    expect(texts('.model-dlg .hint').some((t) => t.startsWith('단면은 보기만 자르는 것이라'))).toBe(true);
    choose(0, 'stl');
    expect(texts('.model-dlg .hint')[0]).toContain('단위를 mm로 고르세요');
    const size = tallied();
    const bytes = await save();
    const { head, P } = readStl(bytes);
    expect([head, saves[0]!.name, saves[0]!.blob.type]).toEqual(['OpenCAD IFC, unit mm, Z up, add origin in m: 0 0 0', '집.stl', 'model/stl']);
    expect(size).toContain(`삼각형 ${P.length / 9}개 · ${bytes.length >= 1024 ? (bytes.length / 1024).toFixed(1) : bytes.length}`);
    // 살: 8000 mm에서 100 mm
    expect(Math.min(...[...P].map((v) => Math.abs(v - 8100)))).toBeLessThan(0.001);
    expect(status()).toContain('닫히지 않은 요소 1개: 3D 인쇄 프로그램이 속을 채우지 못할 수 있습니다.');
    button('닫히지 않은 요소 고르기')!.click();
    expect([$('.model-dlg'), [...(app as unknown as { selected: Set<number> }).selected]]).toEqual([null, [ids[6]]]);
  });

  it('단면이 켜졌을 때 「자른 모양으로」를 고르면 보이는 쪽만 담고 잘린 자리를 막는다. 막지 못한 요소는 세어 고를 수 있게 한다(55차)', async () => {
    const { app, view, ids, open, save } = await start();
    const vol = (nodes: GlbNode[], name: string): number => Number(nodes.find((n) => n.name === name)!.pieces.reduce((s, p) => s + volumeOf(upright(p.P)), 0).toFixed(5));
    // 단면이 없으면 묻지 않는다
    await open();
    expect(selects().length).toBe(2);
    view.sections = [{ normal: [1, 0, 0], offset: 1.5 }];
    await open();
    expect([selects().length, selects()[2]!.value, tallied()]).toEqual([3, 'full', expect.stringMatching(/^요소 5개/)]);
    // 고르지 않으면 온전한 모양이다: 3 × 0.2 × (2.4 + 0.15)
    expect(vol(readGlb(await save()).nodes, '기운 벽')).toBe(1.53);
    choose(2, 'cut');
    expect([tallied(), texts('.model-dlg .hint').some((t) => t.startsWith('단면에서 보이는 쪽만 담습니다.'))]).toEqual([expect.stringMatching(/^자르기 전: 요소 5개 · 삼각형 [\d,]+개$/), true]);
    const { nodes } = readGlb(await save());
    expect([saves.map((x) => x.name), shapes(nodes).map((n) => n.name).sort(), status()]).toEqual([['집.glb', '집-cut.glb'], ['기운 벽', '보', '열린 판', '유리'], expect.stringMatching(/^저장했습니다: 요소 4개 · [\d.]+ [KM]?B$/)]);
    // 0.2 × ∫(2.4 + 0.1x)dx, 1.5 × 0.7 × 0.25 − 개구부 0.6 × 0.3 × 0.25
    expect([vol(nodes, '기운 벽'), vol(nodes, '유리')]).toEqual([0.7425, 0.2175]);
    // 뚜껑도 요소의 색과 투명이다
    const glass = nodes.find((n) => n.name === '유리')!.pieces;
    expect([glass.length, glass[0]!.blend, new Set([...glass[0]!.color].filter((_, i) => i % 4 === 3).map((v) => v.toFixed(2)))]).toEqual([1, true, new Set(['0.40'])]);
    // 열린 판에 걸치면 막지 못했다고 알린다
    view.sections = [{ normal: [1, 0, 0], offset: 0.25 }, { normal: [-1, 0, 0], offset: 1 }];
    await open();
    choose(0, 'stl');
    choose(2, 'cut');
    expect(tallied()).not.toContain('KB');
    const { P } = readStl(await save());
    expect(P.reduce((m, v, i) => (i % 3 ? m : Math.max(m, v)), -Infinity)).toBeCloseTo(250, 3);
    expect(status()).toContain('닫히지 않은 요소 1개');
    expect(status()).toContain('닫히지 않아 잘린 자리를 막지 못한 요소 1개');
    button('닫히지 않은 요소 고르기')!.click();
    expect([...(app as unknown as { selected: Set<number> }).selected]).toEqual([ids[6]]);
    // 다 잘려 나가면 저장하지 않는다
    view.sections = [{ normal: [1, 0, 0], offset: -5 }];
    await open();
    choose(2, 'cut');
    const n = saves.length;
    $('.model-dlg button.primary').click();
    await until(() => status().startsWith('단면에서 보이는 쪽에 남는 요소가 없어'));
    expect([saves.length, !!button('닫기', $('.model-dlg'))]).toEqual([n, true]);
  });

  it('원점에서 먼 모형은 뺀 값을 창과 파일에 적고, 더하면 원래 좌표다', async () => {
    const move: V3 = [200345678.5, 450123456.25, 45000];
    const { open, save } = await start(modelIfc(HOUSE, { move }).text);
    await open();
    const { nodes, roots } = readGlb(await save());
    const shift = nodes[roots[0]!]!.extras.originShift as number[];
    expect(shift.every(Number.isInteger)).toBe(true);
    const [x, y, z] = shift;
    expect(texts('.model-dlg .hint').at(-1)).toBe(`원점에서 먼 모형이라 X ${x} m · Y ${y} m · Z ${z} m를 뺀 자리로 적습니다. 되돌릴 수 있게 뺀 값을 파일에도 적습니다. (GLB: extras.originShift · STL: header)`);
    // 살의 가장 작은 모서리: 옮긴 자리 + (8 m, 0, 0)
    const P = upright(nodes.find((n) => n.name === '살')!.pieces[0]!.P);
    const low = [0, 1, 2].map((k) => P.reduce((m, v, i) => (i % 3 === k ? Math.min(m, v) : m), Infinity) + shift[k]!);
    [200353.6785, 450123.45625, 45].forEach((v, k) => expect(Math.abs(low[k]! - v)).toBeLessThan(2e-5));
    choose(0, 'stl');
    expect(readStl(await save()).head.endsWith(` ${shift.join(' ')}`)).toBe(true);
  });

  it('겹친 파일은 맞춘 자리에 놓고 파일마다 고른다. 감춘 파일과 층이 다른 요소는 보이는 요소가 아니고, 먼 파일은 처음에 빼 둔다', async () => {
    const over: Thing[] = [{ g: 21, name: '덕트', cls: 'IFCMEMBER', at: [1000, 0, 0], bodies: [box(500, 300, 200)] }, { g: 22, name: '위 덕트', cls: 'IFCMEMBER', storey: 1, bodies: [box(500, 300, 200)] }, { g: 23, name: '빈 방', cls: 'IFCSPACE', bodies: [box(500, 300, 200)] }];
    const { app, open, lay, save, names } = await start();
    await lay([modelIfc(over).text, '설비.ifc'], [modelIfc([{ g: 31, name: '먼 것', bodies: [box(500, 500, 500)] }], { move: [90000000, 0, 0] }).text, '먼.ifc']);
    // 첫 겹친 파일을 90° 돌리고 옮긴다(파일의 가운데 둘레)
    const layers = (app as unknown as { overlay: { layers: { shown: boolean }[]; move(l: unknown, p: unknown): void } }).overlay;
    layers.move(layers.layers[0], { move: [10, 0, 0], turn: 90, origin: true });
    await open();
    const checks = (): HTMLInputElement[] => [...document.querySelectorAll<HTMLInputElement>('.model-dlg .checks input')];
    expect([texts('.model-dlg .checks label'), checks().map((c) => c.checked)]).toEqual([['집.ifc요소 5개', '설비.ifc요소 2개', '먼.ifc요소 1개'], [true, true, false]]);
    const { nodes, roots } = readGlb(await save());
    expect([roots.map((r) => nodes[r]!.name), shapes(nodes).map((n) => n.name).sort()]).toEqual([['집.ifc', '설비.ifc'], [...SHOWN, '덕트', '위 덕트'].sort()]);
    // 원점 둘레로 90° 돌고 10 m 옮긴 덕트: x 10 − (0~0.3), y 1~1.5
    const P = upright(nodes.find((n) => n.name === '덕트')!.pieces[0]!.P);
    const at = [0, 1, 2].map((k) => [Math.min, Math.max].map((f) => Number(P.reduce((m, v, i) => (i % 3 === k ? f(m, v) : m), f === Math.min ? Infinity : -Infinity).toFixed(4)) || 0));
    expect(at).toEqual([[9.7, 10], [1, 1.5], [0, 0.2]]);
    checks()[0]!.click();
    checks()[2]!.click();
    expect(await names()).toEqual(['덕트', '먼 것', '위 덕트']);
    app.onlyStorey((await app.client.byGuid([guid(9002)]))[0]!);
    await open();
    checks()[0]!.click();
    expect(await names()).toEqual(['덕트']);
    // 감춘 파일은 보이는 요소가 없어 고를 수 없고, 「모든 요소」에서는 담는다(실은 뺀다)
    app.showAll();
    $<HTMLButtonElement>('.over-row button[aria-pressed]').click();
    await open();
    expect([checks()[1]!.disabled, texts('.model-dlg .checks label')[1]]).toEqual([true, '설비.ifc요소 0개']);
    choose(1, 'whole');
    checks()[0]!.click();
    expect(await names()).toEqual(['덕트', '위 덕트']);
  });

  it('GlobalId를 읽지 못하면 그렇다고 알리고 저장하며, 그만두거나 저장 창을 닫으면 저장하지 않는다', async () => {
    const { app, open, save } = await start();
    const guids = vi.spyOn(app.client, 'guids').mockRejectedValue(new Error('gone'));
    await open();
    const { nodes } = readGlb(await save());
    expect([shapes(nodes).length, nodes.some((n) => 'GlobalId' in n.extras), status()]).toEqual([5, false, expect.stringContaining('GlobalId를 읽지 못해 이름과 클래스만 적었습니다.')]);
    guids.mockRestore();
    const go = $<HTMLButtonElement>('.model-dlg button.primary');
    go.click();
    button('그만두기', $('.model-dlg'))!.click();
    await until(() => status() === '저장하지 않았습니다.');
    vi.stubGlobal('showSaveFilePicker', async () => Promise.reject(new DOMException('closed', 'AbortError')));
    go.click();
    await until(() => status() !== '저장하지 않았습니다.');
    await until(() => status() === '저장하지 않았습니다.');
    expect(saves.length).toBe(1);
    // 만드는 동안 창을 닫아도 저장하지 않는다
    const picker = vi.fn();
    vi.stubGlobal('showSaveFilePicker', picker);
    await until(() => button('닫기', $('.model-dlg')));
    const held = vi.spyOn(app.client, 'guids');
    let free!: () => void;
    held.mockImplementation(() => new Promise((r) => (free = () => r([]))));
    go.click();
    $('.model-dlg').dispatchEvent(new Event('cancel', { cancelable: true }));
    $<HTMLDialogElement>('.model-dlg')?.close?.();
    free();
    await until(() => !$('.model-dlg'));
    expect(picker).not.toHaveBeenCalled();
  });

  it('속성·수량·재질·분류는 고르면 담고(처음에는 끔), 느는 크기를 저장하기 전에 말한다. 고친 값과 겹친 파일의 속성도 담는다(61차)', async () => {
    const all = [1, 2, 3, 4, 5, 6, 7];
    const mine = adorn(modelIfc(HOUSE).text, all, dice(11));
    const other = adorn(modelIfc([{ g: 21, name: '덕트', cls: 'IFCMEMBER', bodies: [box(500, 300, 200)] }]).text, [21], dice(12));
    const { app, ids, open, lay, save } = await start(mine.text);
    await lay([other.text, '설비.ifc']);
    const asked = vi.spyOn(app.client, 'extras');
    await open();
    expect([props().checked, props().closest('label')!.hidden, tallied()]).toEqual([false, false, expect.stringMatching(/^요소 6개 · 삼각형 [\d,]+개$/)]);
    const bare = await save();
    expect([asked.mock.calls.length, readGlb(bare).nodes.some((n) => 'psets' in n.extras || 'types' in n.extras)]).toEqual([0, false]);
    props().click();
    expect(tallied()).toMatch(/ · 속성을 불러오는 중… 0%$/);
    await until(() => tallied().includes('속성으로 느는 크기'));
    const grown = / · 속성으로 느는 크기 ([\d.]+) KB$/.exec(tallied())!;
    const calls = asked.mock.calls.length;
    const full = await save();
    // 창에 말한 만큼 늘고, 읽은 것을 다시 묻지 않는다
    expect([Math.abs((full.length - bare.length) / 1024 - Number(grown[1])) < 0.06, asked.mock.calls.length]).toEqual([true, calls]);
    const { nodes, roots } = readGlb(full);
    const at = (list: GlbNode[], g: number): Record<string, unknown> => list.find((n) => n.extras.GlobalId === guid(g))!.extras;
    for (const [g, want] of [[1, mine], [6, mine], [9001, mine], [21, other]] as const) expect(canon(at(nodes, g).psets ?? {}), String(g)).toBe(canon(want.truth.get(guid(g))!.psets));
    // 형식·재질·분류의 목록은 파일마다 뿌리 마디에 있다
    expect(roots.map((r) => [nodes[r]!.name, ...Object.keys(nodes[r]!.extras).sort(), (nodes[r]!.extras.types as unknown[]).length])).toEqual([['집.ifc', 'classifications', 'materials', 'types', 3], ['설비.ifc', 'classifications', 'materials', 'types', 1]]);
    // 요소를 덜 담으면 덜 늘고, STL에서는 묻지 않는다
    app.select([ids[0]!]);
    app.isolateSelected();
    await open();
    expect(props().checked).toBe(false);
    props().click();
    await until(() => tallied().includes('속성으로 느는 크기'));
    choose(1, 'whole');
    expect(tallied()).toMatch(/^요소 6개/);
    await until(() => tallied().endsWith(grown[0]));
    choose(0, 'stl');
    expect([props().closest('label')!.hidden, tallied().includes('속성')]).toEqual([true, false]);
    app.showAll();
    // 앱에서 고친 값
    await app.client.edit({ c: 'setProp', targets: [ids[5]!], pset: 'Pset_New', prop: 'FireRating', value: { type: 'IFCLABEL', value: 'EI 90' }, scope: 'occurrence' });
    await open();
    props().click();
    expect((at(readGlb(await save()).nodes, 6).psets as Record<string, unknown>).Pset_New).toEqual({ FireRating: 'EI 90' });
  });

  it('속성을 불러오지 못하면 그렇다고 알리고 속성 없이 저장한다. 불러오는 동안 그만두면 저장하지 않고, 창을 닫으면 더 묻지 않는다(61차)', async () => {
    const { app, open, save } = await start(adorn(modelIfc(HOUSE).text, [1, 2, 3, 4, 5, 6, 7], dice(11)).text);
    const asked = vi.spyOn(app.client, 'extras').mockRejectedValue(new Error('gone'));
    await open();
    props().click();
    await until(() => tallied().endsWith('속성을 불러오지 못했습니다.'));
    const { nodes } = readGlb(await save());
    expect([shapes(nodes).length, nodes.some((n) => 'psets' in n.extras), nodes.some((n) => 'GlobalId' in n.extras), status()]).toEqual([5, false, true, expect.stringContaining('속성을 불러오지 못해 담지 않았습니다.')]);
    let free!: () => void;
    asked.mockImplementation(() => new Promise((r) => (free = () => r({ rows: [], types: [], pool: [] }))));
    $<HTMLButtonElement>('.model-dlg button.primary').click();
    expect(status()).toBe('속성을 불러오는 중… 0%');
    button('그만두기', $('.model-dlg'))!.click();
    free();
    await until(() => status() === '저장하지 않았습니다.' && button('닫기', $('.model-dlg')));
    expect(saves.length).toBe(1);
    // 켜 둔 채 창을 닫으면 읽던 것을 그만둔다
    props().click();
    props().click();
    const calls = asked.mock.calls.length;
    $('.model-dlg').dispatchEvent(new Event('cancel', { cancelable: true }));
    free();
    await until(() => !$('.model-dlg'));
    expect(asked.mock.calls.length).toBe(calls);
  });

  it('메모리가 모자라면 까닭을 알리고, 형상을 만드는 동안에는 열지 않는다', async () => {
    const { app, open } = await start();
    await open();
    vi.spyOn(app.client, 'guids').mockRejectedValue(new Error('x'));
    vi.spyOn(TextEncoder.prototype, 'encode').mockImplementation(() => {
      throw new RangeError('Array buffer allocation failed');
    });
    $('.model-dlg button.primary').click();
    await until(() => status().startsWith('저장하지 못했습니다.'));
    expect(status()).toBe('저장하지 못했습니다. 브라우저 메모리가 모자랍니다.');
    vi.restoreAllMocks();
    $('.model-dlg').remove();
    vi.spyOn(app.client, 'openReq', 'get').mockReturnValue(1);
    await open();
    expect([$('.model-dlg'), texts('.toast-text')]).toEqual([null, ['형상을 다 만든 뒤에 3D 모델로 저장할 수 있습니다.']]);
  });

  it.each(['en', 'de', 'ja', 'zh-CN'])('%s 화면의 저장 창과 결과에 한국어가 남지 않는다', async (code) => {
    const move: V3 = [200345678.5, 450123456.25, 45000];
    const plain = HOUSE.map((t) => ({ ...t, name: `e${t.g}` }));
    const { app, inner, view, ids, open, lay, save } = await start(modelIfc(plain, { move }).text, `/${code}/`);
    const { translate } = await import('../../site/i18n-core.mjs');
    await lay([modelIfc([{ g: 21, name: 'd', bodies: [box(500, 300, 200)] }], { move }).text, 'b.ifc']);
    inner.vis.setColors([{ ids: [ids[0]!], color: [0, 1, 0, 1] }]);
    view.sections = [{}];
    vi.spyOn(app.client, 'guids').mockRejectedValue(new Error('gone'));
    const asked = vi.spyOn(app.client, 'extras');
    await open(translate('3D 모델로 저장(GLB·STL)', code, true));
    /** 화면의 글과 이름표에서 파일 글(translate="no")을 뺀 한국어 */
    const korean = (): string[] => {
      const out: string[] = [];
      const walk = (n: Node): void => {
        if (n instanceof HTMLElement && n.getAttribute('translate') === 'no') return;
        if (n instanceof HTMLElement) out.push(...['title', 'aria-label', 'placeholder'].map((a) => n.getAttribute(a) ?? ''));
        if (n.nodeType === 3) out.push(n.textContent!);
        n.childNodes.forEach(walk);
      };
      walk($('.model-dlg'));
      return out.filter((t) => /[가-힣]/.test(t));
    };
    await until(() => !korean().length);
    await save(translate('닫기', code, true));
    await until(() => !korean().length);
    props().click();
    await until(() => !korean().length && tallied().includes(translate('속성으로 느는 크기 {0}', code, true).split('{0}')[0]!.trim()));
    asked.mockRejectedValue(new Error('gone'));
    $('.model-dlg').remove();
    await open(translate('3D 모델로 저장(GLB·STL)', code, true));
    props().click();
    await until(() => !korean().length && tallied().includes(translate('속성을 불러오지 못했습니다.', code, true)));
    await save(translate('닫기', code, true));
    await until(() => !korean().length && status().includes(translate('속성을 불러오지 못해 담지 않았습니다.', code, true)));
    choose(0, 'stl');
    choose(1, 'whole');
    await until(() => !korean().length);
    await save(translate('닫기', code, true));
    await until(() => !korean().length && button(translate('닫히지 않은 요소 고르기', code, true)));
    expect(status()).toContain(translate('닫히지 않은 요소 1개: 3D 인쇄 프로그램이 속을 채우지 못할 수 있습니다.', code, true));
  });
});

it('고르기 창의 형식은 확장자를 따른다', () => {
  expect(['a.glb', 'a.stl', 'a-seats.json'].map((n) => pickType(n).accept)).toEqual([{ 'model/gltf-binary': ['.glb'] }, { 'model/stl': ['.stl'] }, { 'application/json': ['.json'] }]);
});
