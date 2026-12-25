// @vitest-environment jsdom
/** 여러 모형 겹쳐 보기(42차 — overlay.ts). IFC는 손으로 적었고 형상과 속성은 진짜 모델 워커 본체(ModelSession)가 낸다. 자리의 답은 같은 부재를 하나의 파일로 연 것이다 */
import { readFileSync } from 'node:fs';
import type { Mesh3d } from 'opencad-viewer3d';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../site/i18n.mjs';
import { IfcApp, readBytes } from '../../src/app/app';
import { ModelClient, OUT_OF_MEMORY } from '../../src/app/client';
import { farApart, misfits, sameLevel, type Box, type Placed } from '../../src/app/overlay';
import { parseMeshId } from '../../src/app/scene';
import type { ModelIndexData, Rgba } from '../../src/contracts';
import { FakeWorker, smallIndex, tick, until } from './fakes';
import { asViewer, client, file, G, HOUSE, range, Seen3d, type Opts, type Part } from './house';
import { LocalWorker } from './localworker';

type Inner = {
  index: ModelIndexData;
  vis: { hidden: Set<number>; visible(id: number): boolean };
  builder: { products: Map<number, unknown>; meshes: Mesh3d[] };
  mtool: { host?: unknown };
  scene(): { bounds?: { min: number[]; max: number[] }; fitRange?: string };
};

let ended = 0;
class Watched extends LocalWorker {
  override terminate(): void {
    ended++;
  }
}
const watched = (): ModelClient => new ModelClient({ createModelWorker: () => new Watched() });

afterEach(() => {
  document.body.innerHTML = '';
  localStorage.clear();
});

const inner = (app: IfcApp): Inner => app as unknown as Inner;
const ifc = (text: string, name: string): File => new File([text], name);
const rows = (): string[] => [...document.querySelectorAll('.over-row')].map((r) => [r.querySelector('.over-name')!.textContent, r.querySelector('.sub')!.textContent, ...[...r.querySelectorAll('.note')].map((n) => n.textContent)].join(' | '));
const row = (i: number, label: string): HTMLButtonElement => document.querySelectorAll('.over-row')[i]!.querySelector<HTMLButtonElement>(`button[aria-label^="${label}"], button[title^="${label}"]`)!;
const toasts = (): string[] => [...document.querySelectorAll('.toast-text')].map((t) => t.textContent!);
const props = (): HTMLElement => document.getElementById('panel-props')!;
const button = (text: string, at: ParentNode = document): HTMLButtonElement => [...at.querySelectorAll('button')].find((b) => b.textContent === text)!;

/** 앱을 띄우고 첫 모형을 연다 */
async function start(first: string, other: () => ModelClient = watched) {
  ended = 0;
  document.body.innerHTML = '<div id="app"></div>';
  const view = new Seen3d();
  const app = new IfcApp(document.getElementById('app')!, { client: client(), otherClient: other, viewer: () => asViewer(view) });
  app.mount();
  await expect(app.openFile(ifc(first, 'first.ifc'), 'first.ifc')).resolves.toBe(true);
  await until(() => view.ready);
  const lay = (...texts: string[]): Promise<number> => app.layOver(texts.map((t, i) => ifc(t, `over${i + 1}.ifc`)));
  /** 겹친 그물의 요소마다 범위(모형 좌표 mm) */
  const boxes = (meshes: Mesh3d[]): Map<string, number[]> => {
    const by = new Map<string, Mesh3d[]>();
    for (const m of meshes) by.set(m.group!, [...(by.get(m.group!) ?? []), m]);
    return new Map([...by].map(([g, list]) => [g.replace(/^.*:/, ''), range({ meshes: list, lines: [] }, inner(app).index.shift)]));
  };
  return { app, view, lay, boxes };
}
/** 두 범위 목록이 tol(mm) 안에서 같은지 */
function near(a: Iterable<number[]>, b: Iterable<number[]>, tol = 0.15): void {
  const [x, y] = [[...a], [...b]];
  expect(x.length).toBe(y.length);
  x.forEach((v, i) => v.forEach((n, k) => expect(Math.abs(n - y[i]![k]!), `${i}번 요소의 ${k}째 값 ${n} · ${y[i]![k]}`).toBeLessThanOrEqual(tol)));
}
/** 큰 측량 좌표(mm) */
const SURVEY: [number, number, number] = [312345678.25, 4123456789.5, 45678.125];

describe('겹친 모형의 자리', () => {
  it('한 모형을 둘로 나눈 파일을 겹치면 하나로 연 것과 요소마다 같은 자리다', async () => {
    const whole = await start(file(HOUSE, { move: SURVEY }));
    const want = [...whole.boxes(whole.view.scene!.meshes).values()];
    // 나눈 두 파일은 저마다 다른 원점을 뺀다
    const { app, view, lay, boxes } = await start(file(HOUSE.slice(0, 1), { move: SURVEY }));
    const own = inner(app).index.shift;
    expect(await lay(file(HOUSE.slice(1, 5), { move: SURVEY }), file(HOUSE.slice(5), { move: SURVEY }))).toBe(2);
    expect(own).not.toEqual([0, 0, 0]);
    near([...boxes(view.scene!.meshes.filter((m) => !m.id.startsWith('o'))).values(), ...boxes(view.over().filter((m) => m.id.startsWith('o1:'))).values(), ...boxes(view.over().filter((m) => m.id.startsWith('o2:'))).values()], want);
    expect(rows()).toEqual(['over1.ifc | 요소 4개', 'over2.ifc | 요소 3개']);
    expect(toasts()).toEqual([]);
  });

  it.each<[string, Opts, Opts]>([
    ['밀리미터 위에 미터', {}, { unit: 'm' }],
    ['밀리미터 위에 피트', {}, { unit: 'ft' }],
    ['피트 위에 밀리미터', { unit: 'ft' }, {}],
    ['IFC4 위에 IFC2X3', {}, { schema: 'IFC2X3' }],
    ['IFC2X3 위에 IFC4X3', { schema: 'IFC2X3' }, { schema: 'IFC4X3_ADD2' }],
    ['측량 좌표에서 단위가 다름', { move: SURVEY }, { move: SURVEY, unit: 'm' }],
    ['측량 좌표에서 배치에 적은 것과 점에 적은 것', { move: SURVEY }, { move: SURVEY, inPoints: true, unit: 'm' }],
    ['점에 적은 것 위에 배치에 적은 것', { move: SURVEY, inPoints: true }, { move: SURVEY }],
    ['돌린 측량 좌표', { move: SURVEY, spin: 33 }, { move: SURVEY, spin: 33, unit: 'm' }],
  ])('같은 모형은 적는 법이 달라도 겹친다: %s', async (_, a, b) => {
    const { view, lay, boxes } = await start(file(HOUSE, a));
    expect(await lay(file(HOUSE, { from: 5000, ...b }))).toBe(1);
    // 점에 바로 적은 측량 좌표는 형상을 만들 때 float32가 되기 전에 원점을 뺀다
    near(boxes(view.over()).values(), boxes(view.scene!.meshes.filter((m) => !m.id.startsWith('o'))).values(), 0.2);
  });

  it.each([3, 4, 5])('미터로 소수 %i자리까지 반올림한 점의 파일도 반올림한 만큼만 다르다', async (digits) => {
    const { view, lay, boxes } = await start(file(HOUSE, { move: SURVEY }));
    await lay(file(HOUSE, { move: SURVEY, unit: 'm', digits, inPoints: true }));
    near(boxes(view.over()).values(), boxes(view.scene!.meshes.filter((m) => !m.id.startsWith('o'))).values(), 1000 * 10 ** -digits + 0.2);
    expect(toasts()).toEqual([]);
  });

  it('원점이 다른 측량 좌표의 두 파일은 떨어진 만큼 떨어지고, 형상을 나눠 쓰는 요소도 같다', async () => {
    const posts: Part[] = Array.from({ length: 6 }, (_, i) => ({ g: 100 + i, name: `기둥 ${i}`, at: [i * 2000, 0, 0], size: [300, 300, 3000], mapped: true }));
    const far: [number, number, number] = [SURVEY[0] + 40000, SURVEY[1] - 25000.5, SURVEY[2]];
    const { app, view, lay } = await start(file(posts, { move: SURVEY }));
    await lay(file(posts, { move: far }));
    const { shift } = inner(app).index;
    const at = (m: [number, number, number]): number[] => [m[0], m[1], m[2], m[0] + 10300, m[1] + 300, m[2] + 3000];
    near([range({ meshes: view.scene!.meshes.filter((m) => !m.id.startsWith('o')), lines: [] }, shift), range({ meshes: view.over(), lines: [] }, shift)], [at(SURVEY), at(far)]);
    // 나눠 쓴 것은 행렬에, 나머지는 원점에 더한다(둘 다 배정밀도라 mm가 남는다)
    expect(view.over().every((m) => !!m.matrix && !m.origin)).toBe(true);
    // 가까운 것은 전체 보기와 단면의 범위에 든다
    const { bounds, fitRange } = inner(app).scene();
    expect([bounds!.min[1]! + shift[1]!, bounds!.max[0]! + shift[0]!].map((v) => Math.round(v * 1000))).toEqual([far[1], far[0] + 10300].map(Math.round));
    expect([fitRange, view.over().some((m) => m.fit === false)]).toEqual(['visible', false]);
  });

  it('아주 멀리 떨어진 파일은 옮기지 않고 알리며, 전체 보기는 첫 모형에 남고 단추로 그 파일에 간다', async () => {
    const { app, view, lay } = await start(file(HOUSE));
    const before = inner(app).scene();
    await lay(file(HOUSE, { move: SURVEY }));
    expect(rows()).toEqual(['over1.ifc | 요소 8개 | 첫 모형에서 4140 km 떨어져 있음']);
    expect(toasts()).toEqual(['겹친 파일 "over1.ifc"의 자리를 확인해 주세요: 첫 모형에서 4140 km 떨어져 있음. 파일에 적힌 모형 좌표 그대로 놓았습니다.']);
    expect([before.bounds, view.over().every((m) => m.fit === false)]).toEqual([undefined, true]);
    const { min, max } = inner(app).scene().bounds!;
    expect(Math.max(...max.map((v, k) => v - min[k]!))).toBeLessThan(30);
    // mm도 남는다
    const box = range({ meshes: view.over(), lines: [] }, inner(app).index.shift);
    const own = range({ meshes: inner(app).builder.meshes, lines: [] }, inner(app).index.shift);
    near([box.map((v, k) => v - SURVEY[k % 3]!)], [own]);
    view.fits = [];
    button('그 파일로 가기').click();
    row(0, '이 파일로 가기').click();
    expect(view.fits).toEqual([view.over().map((m) => m.id), view.over().map((m) => m.id)]);
  });

  it('첫 모형에 그릴 것이 없으면 겹친 파일이 보이는 자리로 간다', async () => {
    const { view, lay } = await start(file([]));
    expect(await lay(file(HOUSE, { move: SURVEY }))).toBe(1);
    expect(view.fits.at(-1)).toEqual(view.over().map((m) => m.id));
    expect(toasts()).toEqual([]);
  });
});

describe('좌표 기준이 다른 파일', () => {
  const box: Box = [0, 0, 0, 20, 14, 6];
  const MAP = { unit: 'm', toMetre: 1, digits: 3 };
  const turned = (deg: number, e: number, n: number, h = 0): NonNullable<ModelIndexData['map']> => {
    const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
    return { ...MAP, rows: [[c, -s, 0, e], [s, c, 0, n], [0, 0, 1, h]] };
  };
  const at = (index: Partial<Placed['index']> = {}, b: Box | null = box): Placed => ({ index: { shift: [0, 0, 0], ...index }, box: b });

  it('떨어진 거리는 두 상자 사이의 틈으로 재고, 100 m나 큰 쪽의 열 배를 넘을 때만 멀다', () => {
    const to = (x: number, s = 1): Box => [x, 0, 0, x + 20 * s, 14 * s, 6 * s];
    expect([farApart(box, to(120)), farApart(box, to(19)), farApart(box, null), farApart(null, box)]).toEqual([0, 0, 0, 0]);
    // 대각선 25.1 m의 열 배
    expect([farApart(box, to(260)), Math.round(farApart(box, to(280)))]).toEqual([0, 260]);
    // 작은 두 모형도 100 m까지는 멀다 하지 않는다
    expect([farApart([0, 0, 0, 1, 1, 1], [100, 0, 0, 101, 1, 1]), farApart([0, 0, 0, 1, 1, 1], [102, 0, 0, 103, 1, 1])]).toEqual([0, 101]);
    // 큰 대지 모형 옆의 작은 모형
    expect(farApart([0, 0, 0, 2000, 2000, 30], [9000, 0, 0, 9010, 10, 3])).toBe(0);
  });

  it('지도 변환은 두 파일이 같은 점을 놓는 자리로 견준다(뺀 원점과 지도 단위가 달라도 같으면 같다)', () => {
    const a = at({ map: turned(30, 200000, 500000, 12) });
    expect(misfits(a, at({ map: turned(30, 200000, 500000, 12) }))).toEqual({ far: 0, notes: [], differs: false });
    // 둘째 파일은 원점을 [1000, 2000, 0]만큼 뺐다
    const [c, s] = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)];
    const moved = { ...turned(30, 200000 + c * 1000 - s * 2000, 500000 + s * 1000 + c * 2000, 12) };
    expect(misfits(a, at({ map: moved, shift: [1000, 2000, 0] }, [-1000, -2000, 0, -980, -1986, 6])).notes).toEqual([]);
    // 지도 단위가 킬로미터
    const km = { ...moved, unit: 'km', toMetre: 1000, rows: moved.rows.map((r) => r.map((v) => v / 1000)) as typeof moved.rows };
    expect(misfits(a, at({ map: km, shift: [1000, 2000, 0] }, [-1000, -2000, 0, -980, -1986, 6])).notes).toEqual([]);
    expect(misfits(a, at({ map: turned(30, 200005, 500000, 12) }))).toEqual({ far: 0, notes: ['지도 좌표 변환이 달라 같은 모형 좌표가 지도에서는 5 m 떨어진 곳임'], differs: true });
    // 돌림만 다르면 먼 꼭짓점에서 벌어진 만큼
    expect(misfits(a, at({ map: turned(31, 200000, 500000, 12) })).notes).toEqual(['지도 좌표 변환이 달라 같은 모형 좌표가 지도에서는 426 mm 떨어진 곳임']);
    // 1 cm 안
    expect(misfits(a, at({ map: turned(30, 200000.009, 500000, 12) })).notes).toEqual([]);
  });

  it('진북은 지도 변환이 두 파일에 다 있지 않을 때만 견주고, 한쪽에만 있는 변환은 줄에만 적는다', () => {
    expect(misfits(at({ north: 30 }), at({ north: 30.005 })).notes).toEqual([]);
    expect(misfits(at(), at({ north: -12.5 }))).toEqual({ far: 0, notes: ['진북이 첫 모형과 12.5° 다름'], differs: true });
    expect(misfits(at({ north: 179.9 }), at({ north: -179.9 })).notes).toEqual(['진북이 첫 모형과 0.2° 다름']);
    const map = turned(0, 1, 2);
    expect(misfits(at({ north: 30, map }), at({ map })).notes).toEqual([]);
    expect(misfits(at({ map }), at())).toEqual({ far: 0, notes: ['지도 좌표 변환이 두 파일 가운데 하나에만 있음'], differs: false });
  });

  it('파일에 적힌 진북과 지도 변환을 읽어 알린다', async () => {
    const MAPPED: Opts = { map: [200000, 500000, 12, 30] };
    const { app, lay } = await start(file(HOUSE, { ...MAPPED, north: [0, 1] }));
    expect([inner(app).index.north, inner(app).index.map!.toMetre]).toEqual([0, 1]);
    await lay(
      file(HOUSE, { ...MAPPED, unit: 'm', move: [0, 0, 0] }),
      file(HOUSE, { map: [200000, 500100, 12, 30] }),
      file(HOUSE, { north: [-0.5, Math.sqrt(3) / 2] }),
    );
    expect(rows()).toEqual([
      'over1.ifc | 요소 8개',
      'over2.ifc | 요소 8개 | 지도 좌표 변환이 달라 같은 모형 좌표가 지도에서는 100 m 떨어진 곳임',
      'over3.ifc | 요소 8개 | 진북이 첫 모형과 30° 다름 | 지도 좌표 변환이 두 파일 가운데 하나에만 있음',
    ]);
    expect(toasts()).toEqual([
      '겹친 파일 "over2.ifc"의 자리를 확인해 주세요: 지도 좌표 변환이 달라 같은 모형 좌표가 지도에서는 100 m 떨어진 곳임. 파일에 적힌 모형 좌표 그대로 놓았습니다.',
      '겹친 파일 "over3.ifc"의 자리를 확인해 주세요: 진북이 첫 모형과 30° 다름 · 지도 좌표 변환이 두 파일 가운데 하나에만 있음. 파일에 적힌 모형 좌표 그대로 놓았습니다.',
    ]);
  });
});

describe('첫 모형과 섞이지 않는다', () => {
  const WALL: Part[] = [{ g: 1, name: '벽 하나', size: [4000, 200, 3000], props: [['FireRating', "IFCLABEL('F30')"]], material: '콘크리트' }, { g: 2, name: '벽 둘', at: [6000, 0, 0] }];

  it('같은 파일을 두 번 겹쳐도 그물의 이름이 겹치지 않고, 고른 것·숨긴 것·보던 자리·단면이 그대로다', async () => {
    const text = file(HOUSE);
    const { app, view, lay } = await start(text);
    const [a, b] = [...inner(app).builder.products.keys()];
    app.select([a!]);
    app.hideSelected();
    app.select([b!]);
    view.camera = { yaw: 1.25, pitch: 0.75 };
    const lit = [...view.lit];
    const hidden = [...view.shown].filter(([, on]) => !on);
    const same = (): void => {
      expect([app.snapshot().selected, view.lit, view.camera, view.kept.at(-1)]).toEqual([[b], lit, { yaw: 1.25, pitch: 0.75 }, true]);
      expect([...view.shown].filter(([, on]) => !on)).toEqual(hidden);
      expect(inner(app).vis.visible(a!)).toBe(false);
    };
    const own = view.scene!.meshes.map((m) => m.id);
    expect(await lay(text, text)).toBe(2);
    same();
    const ids = view.scene!.meshes.map((m) => m.id);
    expect([new Set(ids).size, ids.length, ids.slice(0, own.length)]).toEqual([own.length * 3, own.length * 3, own]);
    // 앱의 다른 자리는 모두 이 꼴로 첫 모형의 그물을 안다
    expect(view.over().map((m) => [parseMeshId(m.id), parseMeshId(m.group!)]).flat().every((x) => x === null)).toBe(true);
    expect([inner(app).builder.products.size, inner(app).builder.meshes.length]).toEqual([8, own.length]);
    // 첫 모형의 숨기기는 겹친 같은 요소에 걸리지 않는다
    expect(view.over().every((m) => view.shown.get(m.id) !== false)).toBe(true);
    row(1, '빼기').click();
    same();
    expect(rows()).toHaveLength(1);
    row(0, '빼기').click();
    same();
    expect([view.scene!.meshes.map((m) => m.id), document.querySelector('.over'), ended]).toEqual([own, null, 2]);
    expect(inner(app).scene().bounds).toBeUndefined();
  });

  it('겹친 것을 누르면 어느 파일의 무엇인지 읽기만 하는 속성으로 보이고, 첫 모형의 것과 함께 골라지지 않는다', async () => {
    const { app, view, lay } = await start(file(WALL));
    const [first] = [...inner(app).builder.products.keys()];
    app.select([first!]);
    await until(() => props().textContent!.includes('FireRating'));
    const pens = (): number => props().querySelectorAll('[aria-label="값 고치기"], [aria-label="고칠 수 없는 까닭"]').length;
    expect([pens() > 0, !!button('분류 붙이기', props())]).toEqual([true, true]);
    await lay(file([{ ...WALL[0]!, name: '다른 벽', props: [['FireRating', "IFCLABEL('F60')"]] }], { from: 3000 }));
    const [mesh] = view.over();
    view.click(mesh!.id);
    expect([app.snapshot().selected, view.lit]).toEqual([[], [mesh!.id]]);
    await until(() => props().textContent!.includes('FireRating'));
    for (const word of ['겹친 파일(보기만): over1.ifc', 'IfcWall', '다른 벽', G(1), 'F60', '콘크리트']) expect(props().textContent).toContain(word);
    expect(props().textContent).not.toContain('F30');
    expect([pens(), button('분류 붙이기', props())]).toEqual([0, undefined]);
    expect(document.querySelector('.statusbar, footer')!.textContent).toContain('겹친 파일의 요소 1개');
    // 더하기 키로는 섞이지 않는다
    app.select([first!]);
    view.click(mesh!.id, { shiftKey: true });
    expect([app.snapshot().selected, toasts().at(-1)]).toEqual([[first], '겹친 파일의 요소는 다른 것과 함께 고를 수 없습니다.']);
    // 두 번 누르면 그 요소로
    view.click(mesh!.id, { clicks: 2 });
    expect(view.fits.at(-1)).toEqual([mesh!.id]);
    // 숨기기·격리는 첫 모형만
    app.hideSelected();
    app.isolateSelected();
    expect([inner(app).vis.hidden.size, toasts().filter((t) => t.startsWith('겹친 파일의 요소는 따로'))]).toEqual([0, expect.arrayContaining([expect.any(String)])]);
    // 첫 모형의 것을 고르거나, 빈 곳을 누르거나, 감추거나, Esc를 누르면 풀린다
    view.click(inner(app).builder.meshes[0]!.id);
    expect([app.snapshot().selected.length, view.lit.includes(mesh!.id)]).toEqual([1, false]);
    const over = (): void => {
      view.click(mesh!.id);
      expect(view.lit).toEqual([mesh!.id]);
    };
    over();
    view.click('');
    expect(view.lit).toEqual([]);
    over();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(view.lit).toEqual([]);
    over();
    row(0, '보이기').click();
    expect([view.lit, view.shown.get(mesh!.id), row(0, '보이기').getAttribute('aria-pressed')]).toEqual([[], false, 'false']);
    expect(props().textContent).toContain('요소를 고르면 속성이 보입니다.');
    row(0, '보이기').click();
    expect([view.shown.get(mesh!.id), row(0, '보이기').getAttribute('aria-pressed')]).toEqual([true, 'true']);
  });

  it('감춘 파일은 다른 파일을 얹거나 걷어도 감춘 채이고, 첫 모형을 고쳐도 겹친 것이 남는다', async () => {
    const { app, view, lay } = await start(file(WALL));
    await lay(file(WALL), file(HOUSE));
    row(0, '보이기').click();
    const off = (): string[] => [...view.shown].filter(([, on]) => !on).map(([id]) => id);
    const first = view.over().filter((m) => m.id.startsWith('o1:')).map((m) => m.id);
    expect(off()).toEqual(first);
    await lay(file(HOUSE));
    expect(off()).toEqual(first);
    row(1, '빼기').click();
    expect([off(), rows().length]).toEqual([first, 2]);
    // 「모두 보이기」도 첫 모형의 것이다
    app.showAll();
    expect(off()).toEqual(first);
  });

  it('저장한 파일은 겹치기 전과 바이트까지 같고, 고친 것으로 치지 않는다', async () => {
    const { app, lay } = await start(file(WALL));
    const bytes = async (): Promise<string> => new TextDecoder().decode(await readBytes((await app.client.save({ zip: false, touchHeader: false })).file as Blob));
    const before = await bytes();
    await lay(file(HOUSE));
    expect(await bytes()).toBe(before);
    expect(app.snapshot()).toMatchObject({ dirty: false, elements: 2, products: 2 });
  });

  it('층 평면 DXF에 보이는 겹친 파일이 제 도면층으로 함께 들고, 감추면 겹치기 전과 바이트까지 같다(77차)', async () => {
    let text = '';
    vi.stubGlobal('showSaveFilePicker', async (o: { suggestedName: string }) => ({ name: o.suggestedName, createWritable: async () => ({ write: async (b: Blob) => void (text = new TextDecoder().decode(await readBytes(b))), close: async () => {} }) }));
    try {
      const { app, lay } = await start(file(WALL));
      const save = async (): Promise<string> => {
        text = '';
        app.planStorey((await app.client.byGuid([G(901)]))[0]!);
        await app.savePlanDxf();
        return text;
      };
      const before = await save();
      expect(before).toContain('IfcWall');
      // 둘째는 층의 높이가 5 m 다르고, 셋째는 4,000 km 떨어져 있다
      await lay(file(HOUSE), file(WALL, { move: [0, 0, 5000] }), file(WALL, { move: SURVEY }));
      const both = await save();
      const layers = (t: string): string[] => [...new Set([...t.matchAll(/AcDbEntity\r\n +8\r\n(.*)\r\n/g)].map((m) => m[1]!))].filter((n) => n !== '0').sort();
      expect([layers(before), layers(both)]).toEqual([['IfcWall', 'IfcWall-PATT'], ['IfcWall', 'IfcWall-PATT', 'over1$0$IfcWall', 'over1$0$IfcWall-PATT']]);
      // 1층의 벽 넷만
      expect(both.match(/\nover1\$0\$IfcWall\r\n100\r\nAcDbPolyline/g)).toHaveLength(4);
      expect(toasts().slice(-3)).toEqual(['겹친 파일 1개를 함께 그렸습니다. 그 파일의 도면층 이름은 「파일 이름$0$」으로 시작합니다.', '그릴 것이 없는 겹친 파일: over2.ifc', '아주 멀리 떨어져 있어 넣지 않은 겹친 파일: over3.ifc']);
      for (const i of [0, 1, 2]) row(i, '보이기').click();
      expect(await save()).toBe(before);
      // 만드는 동안 빼면 저장하지 않고 말한다
      row(0, '보이기').click();
      let go: () => void = () => undefined;
      const ask = app.client.planSymbols.bind(app.client);
      vi.spyOn(app.client, 'planSymbols').mockImplementation(async (ids) => (await new Promise<void>((r) => (go = r)), ask(ids)));
      const saving = save();
      await until(() => vi.mocked(app.client.planSymbols).mock.calls.length > 0);
      row(0, '빼기').click();
      go();
      expect([await saving, toasts().at(-1)]).toEqual(['', '도면을 만드는 동안 겹친 파일을 빼서 저장하지 않았습니다. 다시 저장해 주세요.']);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('색칠을 켠 채 X-ray를 끄면 모두 제 진하기로 돌아와 눌리고, X-ray에서 색칠을 끄면 옅은 것의 색이 가신다(43차)', async () => {
    const { app, view } = await start(file(HOUSE));
    const ids = [...inner(app).builder.products.keys()];
    const paint = (groups: { value: string; label: string; color: Rgba; ids: number[] }[]): void => (app as unknown as { paint(p: null, g: unknown, l: HTMLElement): void }).paint(null, groups, Object.assign(document.createElement('div'), { className: 'legend-list' }));
    paint([{ value: 'a', label: 'a', color: [1, 0, 0, 1], ids }]);
    app.select([ids[0]!]);
    app.setXray(true);
    const own = (): { opacity?: number; pickable?: boolean; color?: Rgba }[] => inner(app).builder.meshes.map((m) => view.looks.get(m.id) ?? {});
    expect(own().filter((l) => l.opacity).length).toBeGreaterThan(0);
    app.setXray(false);
    expect(own().filter((l) => l.opacity !== undefined || l.pickable !== undefined)).toEqual([]);
    expect(own().every((l) => l.color?.[0] === 1)).toBe(true);
    app.setXray(true);
    app.clearColors();
    expect(own().filter((l) => l.color)).toEqual([]);
    expect(own().filter((l) => l.opacity).length).toBeGreaterThan(0);
  });

  it('X-ray에서 고른 것만 남길 때 겹친 것도 옅어지고, 섹션 박스는 고른 겹친 것이나 보이는 것 모두를 감싼다', async () => {
    const { app, view, lay } = await start(file(WALL));
    await lay(file(HOUSE), file(HOUSE, { move: SURVEY }));
    const near1 = view.over().filter((m) => m.id.startsWith('o1:'));
    const dim = (): boolean[] => near1.map((m) => view.looks.get(m.id)?.pickable === false);
    app.setXray(true);
    expect(dim().some(Boolean)).toBe(false);
    app.select([[...inner(app).builder.products.keys()][0]!]);
    expect(dim().every(Boolean)).toBe(true);
    app.setXray(false);
    expect(dim().some(Boolean)).toBe(false);
    // 아무것도 고르지 않으면 가까운 겹친 것까지. 아주 먼 것은 뺀다
    app.select([]);
    app.sectionBox();
    const wide = (): number => Math.round(Math.max(...(view.sections as { normal: number[]; offset: number }[]).filter((s) => s.normal[0] === 1).map((s) => s.offset)) + inner(app).index.shift[0]!);
    expect(wide()).toBeGreaterThan(18);
    expect(wide()).toBeLessThan(30);
    expect(view.fits.at(-1)!.filter((id) => id.startsWith('o')).sort()).toEqual(near1.map((m) => m.id).sort());
    // 감춘 파일은 빼고
    row(0, '보이기').click();
    app.sectionBox();
    expect(wide()).toBeLessThan(10);
    row(0, '보이기').click();
    view.click(near1[0]!.id);
    app.sectionBox();
    expect(view.fits.at(-1)).toEqual([near1[0]!.id]);
  });

  it('실과 개구부는 얹지 않고, 요소가 없는 파일은 그릴 형상이 없다고 적는다', async () => {
    const { view, lay } = await start(file(WALL));
    const own = view.scene!.meshes.length;
    await lay(file([]), file([{ g: 5, name: '방', cls: 'IFCSPACE' }, { g: 6, name: '벽', hole: 1000, size: [4000, 200, 3000] }]));
    expect(rows()).toEqual(['over1.ifc | 요소 0개 | 그릴 형상이 없음', expect.stringMatching(/^over2\.ifc \| 요소 \d+개$/)]);
    expect([view.over().length, view.scene!.meshes.length - own]).toEqual([1, 1]);
    // 그릴 것이 없는 줄에는 「이 파일로 가기」가 없다
    expect([row(0, '이 파일로 가기'), !!row(1, '이 파일로 가기')]).toEqual([null, true]);
  });
});

/** 줄의 「자리 맞추기」 대화 상자 */
const dialog = {
  open: (i = 0): void => button('자리 맞추기', document.querySelectorAll('.over-row')[i]!).click(),
  get box(): HTMLElement {
    return document.querySelector<HTMLElement>('.align-dlg')!;
  },
  get values(): string[] {
    return [...this.box.querySelectorAll<HTMLInputElement | HTMLSelectElement>('.align-grid input, .align-grid select')].map((x) => x.value);
  },
  /** X · Y · Z(mm) · 각 · 중심. 없는 칸은 그대로 둔다 */
  fill(...values: (string | undefined)[]): void {
    this.box.querySelectorAll<HTMLInputElement | HTMLSelectElement>('.align-grid input, .align-grid select').forEach((x, i) => {
      if (values[i] === undefined) return;
      x.value = values[i]!;
      x.dispatchEvent(new Event('input'));
    });
  },
  apply(): void {
    button('적용', this.box).click();
  },
};
const mm = (p: readonly number[]): string[] => p.map((v) => String(Number(v.toFixed(3))));

describe('자리 맞추기(44차)', () => {
  /** 첫 모형의 그물(장면에 든 것) */
  const own = (view: Seen3d): Mesh3d[] => view.scene!.meshes.filter((m) => !m.id.startsWith('o'));
  /** 그물 하나의 점(장면 좌표) — 뷰어와 같은 법으로 놓는다 */
  const corner = (m: Mesh3d, i = 0): number[] => {
    const q = [0, 1, 2].map((k) => m.positions[i * 3 + k]! + (m.origin?.[k] ?? 0));
    const t = m.matrix;
    return t ? [0, 1, 2].map((k) => t[k]! * q[0]! + t[k + 4]! * q[1]! + t[k + 8]! * q[2]! + t[k + 12]!) : q;
  };
  const far = (m: Mesh3d, i = 0): number => {
    const n = m.positions.length / 3;
    const at = corner(m, i);
    let [best, most] = [0, -1];
    for (let k = 0; k < n; k++) {
      const p = corner(m, k);
      const d = Math.hypot(p[0]! - at[0]!, p[1]! - at[1]!);
      if (d > most) [best, most] = [k, d];
    }
    return best;
  };

  it.each<[string, Opts, Opts, string[]]>([
    ['원점 둘레로 비스듬히 돌린 큰 측량 좌표', { move: SURVEY, spin: 33 }, {}, [...mm(SURVEY), '33', '1']],
    ['원점 둘레로 90° 돌린 피트 파일', { spin: 90 }, { unit: 'ft' }, ['0', '0', '0', '90', '1']],
    ['측량 좌표에서 1.25 m 옮긴 미터 파일', { move: SURVEY }, { move: [SURVEY[0] - 1250, SURVEY[1], SURVEY[2] + 300], unit: 'm' }, ['1250', '0', '-300', '0', '']],
    ['두 파일이 모두 측량 좌표이고 원점 둘레로 돌린 것', { move: SURVEY, spin: 33 }, { move: [SURVEY[0] * Math.cos(0.5) + SURVEY[1] * Math.sin(0.5), -SURVEY[0] * Math.sin(0.5) + SURVEY[1] * Math.cos(0.5), SURVEY[2]], spin: 33 - (0.5 * 180) / Math.PI }, ['0', '0', '0', String((0.5 * 180) / Math.PI), '1']],
  ])('수로 넣으면 하나로 적은 파일과 요소마다 같은 자리다: %s', async (_, a, b, typed) => {
    const { view, lay, boxes } = await start(file(HOUSE, a));
    await lay(file(HOUSE, { from: 5000, ...b }));
    dialog.open();
    expect(dialog.values).toEqual(['0', '0', '0', '0', '']);
    dialog.fill(...typed);
    dialog.apply();
    near(boxes(view.over()).values(), boxes(own(view)).values(), 0.2);
    expect([dialog.box, rows()[0]!.includes('떨어져 있음')]).toEqual([null, false]);
  });

  it('줄과 알림에 얼마나 옮겼는지 적고, 되돌리기·「파일에 적힌 자리로」는 그물까지 처음과 같다. 바꾸지 않은 칸은 값이 깎이지 않는다', async () => {
    const { app, view, lay } = await start(file(HOUSE));
    await lay(file(HOUSE));
    const where = (): unknown[] => view.over().map((m) => [m.id, m.origin && [...m.origin], m.matrix && [...m.matrix]]);
    const before = where();
    dialog.open();
    dialog.fill('1200.56', undefined, '-3,000', '30.123456789');
    expect(dialog.box.querySelector('[role=status]')!.textContent).toBe('');
    dialog.fill(undefined, undefined, '-3,000');
    dialog.apply();
    expect(rows()).toEqual(['over1.ifc | 요소 8개 | 돌리고 옮김: 30.1235° · X 1200.6 mm · Y 0 mm · Z -3000 mm']);
    expect(toasts()).toEqual(['"over1.ifc" 파일을 보기에서만 움직였습니다. 돌리고 옮김: 30.1235° · X 1200.6 mm · Y 0 mm · Z -3000 mm.']);
    const moved = where();
    expect(moved).not.toEqual(before);
    // 다시 열면 지금 값이 보이고, 그대로 적용하면 아무 일도 없다. 한 칸만 고치면 나머지는 보인 글이 아니라 넣은 값이다
    dialog.open();
    expect(dialog.values).toEqual(['1200.6', '0', '-3000', '30.1235', '']);
    dialog.apply();
    expect([where(), toasts().length]).toEqual([moved, 1]);
    dialog.open();
    dialog.fill(undefined, '10');
    dialog.apply();
    expect((app as unknown as { overlay: { layers: { pose: unknown }[] } }).overlay.layers[0]!.pose).toEqual({ move: [1.20056, 0.01, -3], turn: 30.123456789, origin: false });
    [...document.querySelectorAll<HTMLButtonElement>('.toast-act')].at(-1)!.click();
    expect(where()).toEqual(moved);
    dialog.open();
    button('파일에 적힌 자리로', dialog.box).click();
    // 자리에 대한 알림은 마지막 것만 남는다(앞 알림의 「되돌리기」는 두 걸음을 되돌린다)
    expect([where(), rows(), toasts()]).toEqual([before, ['over1.ifc | 요소 8개'], ['"over1.ifc" 파일을 파일에 적힌 자리로 되돌렸습니다.']]);
    dialog.open();
    expect(button('파일에 적힌 자리로', dialog.box).disabled).toBe(true);
    // 수가 아니면 까닭을 적고 닫지 않는다
    dialog.fill('이만큼');
    dialog.apply();
    expect([dialog.box.querySelector('[role=alert]')!.textContent, dialog.box.querySelectorAll('[aria-invalid]').length, where()]).toEqual(['수를 넣어 주세요', 1, before]);
  });

  it('두 점을 찍으면 옮기고 돌려 요소마다 같은 자리에 놓는다. 찍을 차례인 파일만 눌린다', async () => {
    const { app, view, lay, boxes } = await start(file(HOUSE, { move: SURVEY, spin: 33 }));
    await lay(file(HOUSE, { move: [5000, -7000, 1000], unit: 'm' }), file(HOUSE));
    row(0, '보이기').click();
    app.setMeasure('area');
    dialog.open();
    button('두 점으로 맞추기', dialog.box).click();
    const mine = (id: string): boolean => id.startsWith('o1:');
    const shut = (): boolean[] => [true, false].map((x) => view.scene!.meshes.filter((m) => mine(m.id) === x).every((m) => view.looks.get(m.id)?.pickable === false));
    const step = (): string => document.querySelector('.over-step')!.textContent!;
    expect([shut(), view.measuring, app.snapshot(), step(), view.scene!.meshes.filter((m) => mine(m.id)).every((m) => view.shown.get(m.id) !== false)]).toEqual([[false, true], true, expect.anything(), '옮길 파일의 첫째 꼭짓점을 찍어 주세요.', true]);
    expect(document.activeElement!.textContent).toBe('취소');
    // 먼 파일이라 그 파일이 보이는 자리로 데려간다
    expect(view.fits.at(-1)!.every(mine)).toBe(true);
    // 보기 방향을 바꾸면 첫 모형으로 가므로 돌아올 단추가 있고, 다른 파일의 차례에는 없다
    const home = button('그 파일로 가기', document.querySelector('.over')!);
    const trips = view.fits.length;
    home.click();
    expect([view.fits.length, view.fits.at(-1)!.every(mine), home.hidden]).toEqual([trips + 1, true, false]);
    // 두 파일은 단위와 뺀 원점이 달라도 요소와 점의 차례가 같다
    const from = view.over().filter((m) => mine(m.id));
    const [a, b] = [from[2]!, from[7]!];
    const [i, j] = [0, far(b)];
    view.press(corner(a, i), null);
    expect([document.querySelector('.over [role=alert]')!.textContent, view.notes.length]).toEqual(['꼭짓점에 붙지 않았습니다. 꼭짓점 가까이를 눌러 주세요.', 0]);
    view.press(corner(a, i));
    view.press(corner(a, i));
    expect([document.querySelector('.over [role=alert]')!.textContent, view.notes.map((n) => n.label)]).toEqual(['첫째와 같은 점입니다. 다른 점을 찍어 주세요.', ['1']]);
    expect(step()).toMatch(/^옮길 파일의 둘째/);
    view.press(corner(b, j));
    expect([shut(), step(), view.measuring]).toEqual([[true, false], '첫째 점이 놓일 자리를 다른 파일에서 찍어 주세요.', true]);
    expect(home.hidden).toBe(true);
    view.press(corner(own(view)[2]!, i));
    view.press(corner(own(view)[7]!, j));
    near(boxes(view.over().filter((m) => mine(m.id))).values(), boxes(own(view)).values(), 0.2);
    expect([view.measuring, view.notes, shut(), rows().length]).toEqual([false, [], [false, false], 2]);
    expect(rows()[0]).toMatch(/^over1\.ifc \| 요소 8개 \| 돌리고 옮김: 33° · X [\d.]+ mm · Y [\d.]+ mm · Z 44678\.1 mm$/);
    expect(toasts().filter((t) => t.includes('어긋나'))).toEqual([]);
  });

  it('점을 찍는 동안에는 작은 화면에서 지나가는 알림을 감추고 오류는 남긴다(45차)', async () => {
    // jsdom은 화면 크기로 가르지 않으므로, 스타일의 고름이 실제 화면의 알림에 맞는지를 본다
    const rule = /@media \(max-width: 759px\), \(max-height: 500px\) \{\s*([^{}]+?)\s*\{\s*display: none;/.exec(readFileSync('src/app/overlay.css', 'utf8'))![1]!;
    const hidden = (): string[] => [...document.querySelectorAll(rule)].map((t) => t.querySelector('.toast-text')!.textContent!);
    const { app, lay } = await start(file(HOUSE));
    await lay(file(HOUSE, { move: [5000, 0, 0] }));
    const { notify } = app as unknown as { notify(kind: string, text: string): void };
    notify.call(app, 'info', '안내');
    notify.call(app, 'error', '오류');
    expect([toasts().slice(-2), hidden()]).toEqual([['안내', '오류'], []]);
    dialog.open();
    button('한 점으로 맞추기', dialog.box).click();
    expect(toasts()).toContain('오류');
    expect(hidden()).toEqual(toasts().filter((t) => t !== '오류'));
    expect(hidden()).toContain('안내');
    button('취소', document.querySelector('.over')!).click();
    expect(hidden()).toEqual([]);
  });

  it('한 점은 옮기기만 하고, 두 점의 사이가 다르면 옮기지 않고 두 파일의 값을 말한다', async () => {
    const { view, lay, boxes } = await start(file(HOUSE, { move: SURVEY }));
    await lay(file(HOUSE));
    dialog.open();
    button('한 점으로 맞추기', dialog.box).click();
    view.press(corner(view.over()[3]!, 2));
    view.press(corner(own(view)[3]!, 2));
    near(boxes(view.over()).values(), boxes(own(view)).values(), 0.2);
    const still = rows();
    dialog.open();
    button('두 점으로 맞추기', dialog.box).click();
    const [m, n] = [view.over()[0]!, own(view)[1]!];
    const at = (p: number[], q: number[]): number => Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!);
    for (const x of [m, n]) for (const i of [0, far(x)]) view.press(corner(x, i));
    // 벽 0은 3000 × 200, 벽 1은 3111 × 200이다
    const [p, q] = [m, n].map((x) => at(corner(x, 0), corner(x, far(x))) * 1000) as [number, number];
    expect(Math.abs(q - p)).toBeGreaterThan(100);
    const text = toasts().at(-1)!;
    expect(text).toMatch(/^두 점의 사이가 두 파일에서 [\d.]+ mm 달라 맞추지 않았습니다\. 옮길 파일은 수평 [\d.]+ mm·높이 -?[\d.]+ mm, 다른 파일은 수평 [\d.]+ mm·높이 -?[\d.]+ mm입니다\./);
    [p, q].forEach((v) => expect(text).toContain(`수평 ${Number(v.toFixed(1))} mm`));
    expect([rows(), view.measuring]).toEqual([still, false]);
    button('다시 찍기').click();
    expect([view.measuring, document.querySelector('.over-step')!.textContent]).toEqual([true, '옮길 파일의 첫째 꼭짓점을 찍어 주세요.']);
  });

  it('점 찍기는 취소·Esc·측정 시작·보기 바꾸기·파일 걷기·모형 닫기로 끝나고, 보기와 고르기가 돌아온다', async () => {
    const { app, view, lay } = await start(file(HOUSE));
    await lay(file(HOUSE), file(HOUSE));
    const begin = (n = '두 점으로 맞추기'): void => {
      dialog.open();
      button(n, dialog.box).click();
      expect(view.measuring).toBe(true);
    };
    const back = (list = 2): void => {
      expect([document.querySelectorAll('.over-row').length, document.querySelector('.over-step'), [...view.looks.values()].some((l) => l?.pickable === false), view.notes]).toEqual([list, null, false, []]);
    };
    begin();
    button('취소').click();
    back();
    expect([view.measuring, (document.activeElement as HTMLElement).dataset.key]).toEqual([false, 'set1']);
    begin();
    view.press([0, 0, 0]);
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.body.dispatchEvent(esc);
    back();
    expect([view.measuring, esc.defaultPrevented]).toEqual([false, true]);
    begin('한 점으로 맞추기');
    app.setMeasure('distance');
    back();
    expect(view.measuring).toBe(true);
    app.setMeasure(null);
    begin();
    app.showAll();
    back();
    begin('한 점으로 맞추기');
    view.press([0, 0, 0]);
    app.setXray(true);
    app.setXray(false);
    // 옮길 파일을 다 찍은 뒤에는 보기를 바꿔도 이어 간다
    expect(view.measuring).toBe(true);
    (app as unknown as { overlay: { layers: unknown[]; remove(l: unknown): void } }).overlay.remove((app as unknown as { overlay: { layers: unknown[] } }).overlay.layers[1]);
    back(1);
    begin();
    app.closeToStart();
    expect([view.measuring, document.querySelector('.over')]).toEqual([false, null]);
  });

  it('지도 변환이 다른 파일은 알림이나 대화 상자의 단추로 지도 좌표를 맞추고, 좌표계가 다르면 까닭을 적는다', async () => {
    const [E, N] = [200000, 500000];
    const { view, lay, boxes } = await start(file(HOUSE, { map: [E, N, 12, 30], move: SURVEY }));
    // 같은 건물을 원점 가까이에 두고, 그 원점이 지도에서 놓이는 곳을 적은 파일(m → 지도: 30° 돌리고 옮김)
    const [c, s] = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)];
    const [x, y, z] = SURVEY.map((v) => v / 1000) as [number, number, number];
    const turn = 41.5;
    const text = file(HOUSE, { from: 7000, unit: 'm', spin: -turn, map: [E + c * x - s * y, N + s * x + c * y, 12 + z, 30 + turn] });
    await lay(text);
    expect(rows()[0]).toMatch(/첫 모형에서 41\d0 km 떨어져 있음 \| 지도 좌표 변환이 달라 같은 모형 좌표가 지도에서는 [\d.]+ km 떨어진 곳임$/);
    button('지도 좌표로 맞추기').click();
    near(boxes(view.over()).values(), boxes(own(view)).values(), 0.5);
    expect(rows()[0]).toMatch(/^over1\.ifc \| 요소 8개 \| 돌리고 옮김: 41\.5° · X [\d.]+ mm · Y [\d.]+ mm · Z 45678\.1 mm$/);
    // 「자리를 확인해 주세요」는 맞춘 뒤에는 낡은 말이다
    expect(toasts()).toEqual([expect.stringMatching(/^"over1\.ifc" 파일을 보기에서만 움직였습니다/)]);
    dialog.open();
    expect([button('지도 좌표로 맞추기', dialog.box), dialog.box.textContent]).toEqual([undefined, expect.stringContaining('두 파일의 지도 좌표가 지금 자리에서 같습니다.')]);
    dialog.box.remove();
    await lay(text.replace('EPSG:5186', 'EPSG:5179'));
    expect(rows()[1]).toMatch(/ \| 지도 좌표계가 첫 모형과 다름\(EPSG:5186 · EPSG:5179\)$/);
    dialog.open(1);
    expect([button('지도 좌표로 맞추기', dialog.box), dialog.box.textContent]).toEqual([undefined, expect.stringContaining('지도 좌표계가 달라(EPSG:5186 · EPSG:5179) 지도 좌표로는 맞출 수 없습니다.')]);
  });

  it('옮긴 뒤에는 고른 것·섹션 박스·전체 범위·측정이 모두 새 자리를 보고, 다른 파일을 얹거나 고쳐도 옮긴 채다', async () => {
    const WALLS = HOUSE.slice(0, 2);
    const { app, view, lay } = await start(file(WALLS));
    await lay(file(WALLS));
    const shift = inner(app).index.shift;
    dialog.open();
    dialog.fill('40000', '0', '0', '90', '');
    dialog.apply();
    const id = view.over()[0]!.id;
    const want = range({ meshes: view.over().filter((m) => m.id === id), lines: [] }, shift);
    view.click(id);
    app.sectionBox();
    const cut = (): number[] => (view.sections as { normal: number[]; offset: number }[]).map((s) => s.offset * (s.normal.find(Boolean)! > 0 ? 1 : -1));
    const [px, nx, py, ny] = cut() as [number, number, number, number];
    // 상자는 그 벽의 가운데를 가운데로 한다(여유는 네 쪽이 같다)
    const mid = [(px + nx) / 2 + shift[0]!, (py + ny) / 2 + shift[1]!].map((v) => v * 1000);
    expect(Math.hypot(mid[0]! - (want[0]! + want[3]!) / 2, mid[1]! - (want[1]! + want[4]!) / 2)).toBeLessThan(0.5);
    expect([want[3]! - want[0]!, want[4]! - want[1]!]).toEqual([200, 3000]);
    // 재는 도구가 보는 그물과 전체 범위도 옮긴 것이다
    const tool = (app as unknown as { mtool: { host: { mesh(id: string): Mesh3d } } }).mtool.host.mesh(id);
    expect(tool).toBe(view.over()[0]);
    expect(inner(app).scene().bounds!.max[0]! * 1000 + shift[0]! * 1000).toBeGreaterThan(40000);
    const now = [...tool.matrix!];
    await lay(file(HOUSE));
    expect([...view.over()[0]!.matrix!]).toEqual(now);
  });
});

describe('층·실·격자(44차)', () => {
  it('첫 모형에서 층을 고르면 겹친 파일도 바닥 높이가 같은 층만 보이고, 짝이 없는 층의 수를 적는다', async () => {
    const parts: Part[] = [...HOUSE, { g: 60, name: '층 없음', storey: 0 }];
    const { app, view, lay } = await start(file(parts));
    // 구조: 슬래브 윗면이 120 mm 낮고 위층 높이는 3100, 원점이 다르고 단위가 다르다. 둘째는 층 높이가 4.2 m
    await lay(file(parts, { move: [0, 0, -120], storeyZ: 3100, unit: 'm' }), file(parts, { storeyZ: 4200 }));
    const names = (k: number): string[] => {
      const { tree } = (app as unknown as { overlay: { layers: { k: number; tree: { nodeOf(id: number): number; label(n: number): string } }[] } }).overlay.layers[k - 1]!;
      return view.over().filter((m) => m.id.startsWith(`o${k}:`) && view.shown.get(m.id) !== false).map((m) => tree.label(tree.nodeOf(Number(m.group!.split(':')[1]))));
    };
    const [one, two] = [HOUSE.slice(0, 4), HOUSE.slice(4)].map((l) => l.map((p) => p.name!)) as [string[], string[]];
    const floors = await app.client.byGuid([G(901), G(902)]);
    expect([names(1).length, rows()]).toEqual([9, ['over1.ifc | 요소 9개', 'over2.ifc | 요소 9개']]);
    app.onlyStorey(floors[0]!);
    expect([names(1), names(2)]).toEqual([one, one]);
    expect(rows()).toEqual(['over1.ifc | 요소 9개', 'over2.ifc | 요소 9개 | 첫 모형에 높이가 같은 층이 없는 층 1개는 층을 고르면 보이지 않음']);
    app.onlyStorey(floors[1]!);
    expect([names(1), names(2)]).toEqual([two, []]);
    expect(rows()[1]).toContain('고른 층과 높이가 같은 층이 없어 보이지 않음');
    // 보이는 것 전체의 섹션 박스도 보이는 층만
    app.sectionBox();
    expect(view.fits.at(-1)!.filter((id) => id.startsWith('o1:')).length).toBe(4);
    // 1.2 m 내린 둘째 파일은 2층이 맞는다. 층 평면도 같다
    dialog.open(1);
    dialog.fill('0', '0', '-1200');
    dialog.apply();
    expect([names(1), names(2), rows()[1]]).toEqual([two, two, expect.stringMatching(/첫 모형에 높이가 같은 층이 없는 층 1개는 층을 고르면 보이지 않음$/)]);
    app.planStorey(floors[1]!);
    expect([names(1), names(2)]).toEqual([two, two]);
    // X-ray에서는 첫 모형처럼 다른 층을 숨기지 않고 옅게 둔다
    app.planStorey(null);
    app.onlyStorey(floors[0]!);
    app.setXray(true);
    const dim = (): number => view.over().filter((m) => m.id.startsWith('o1:') && view.looks.get(m.id)?.pickable === false).length;
    expect([names(1).length, dim()]).toEqual([9, 5]);
    app.setXray(false);
    app.showAll();
    expect([names(1).length, names(2).length, dim(), rows()[0]]).toEqual([9, 9, 0, 'over1.ifc | 요소 9개']);
  });

  it('층은 0.5 m 안에서 가장 가까운 것끼리 짝이 되고, 높이가 같은 층이 둘이면 둘 다다', () => {
    const floors = [0, 0, 3, 3.4, Number.NaN];
    const of = (at: number): number[] => floors.flatMap((z, i) => (sameLevel(floors, z, at) ? [i] : []));
    expect([0.12, -0.5, -0.51, 3.1, 3.21, 3.2, 3.9, 3.91, Number.NaN].map(of)).toEqual([[0, 1], [0, 1], [], [2], [3], [2, 3], [3], [], []]);
  });

  it('겹친 파일의 실과 격자는 꺼 두고 파일마다 켠다. 켠 것도 옮긴 자리에 놓이고 간섭 찾기에는 들지 않는다', async () => {
    const axes: Opts['axes'] = [['A', 0, -1000, 0, 9000], ['1', -1000, 0, 9000, 0]];
    const parts: Part[] = [{ g: 20, name: '벽' }, { g: 21, name: '방', cls: 'IFCSPACE', at: [0, 200, 0], size: [3000, 3000, 2500], tail: '$,.ELEMENT.,.INTERNAL.,$' }];
    const { app, view, lay } = await start(file([{ g: 1 }]));
    await lay(file(parts, { axes }), file([{ g: 1 }]));
    const acts = (i: number): string[] => [...document.querySelectorAll('.over-row')[i]!.querySelectorAll('.over-acts button')].map((b) => `${b.textContent}${b.getAttribute('aria-pressed') ?? ''}`);
    expect([acts(0), acts(1), view.over().length, view.scene!.lines!.length]).toEqual([['자리 맞추기', '실false', '격자false'], ['자리 맞추기'], 2, 0]);
    const press = (text: string): void => button(text, document.querySelector('.over-row')!).click();
    press('실');
    press('격자');
    dialog.open();
    dialog.fill('0', '0', '500', '90', '1');
    dialog.apply();
    expect([acts(0), view.over().length, view.scene!.lines!.length]).toEqual([['자리 맞추기', '실true', '격자true'], 3, 1]);
    const { shift } = inner(app).index;
    // x축으로 -1000 ~ 9000이던 축이 돌아 y축으로 가고, y축의 것은 -x로 간다
    expect(range({ meshes: [], lines: [...view.scene!.lines!] }, shift, 'lines')).toEqual([-9000, -1000, 500, 1000, 9000, 500]);
    const room = view.over().find((m) => m.group!.endsWith(String((app as unknown as { overlay: { layers: { raw: { rooms: Set<number> } }[] } }).overlay.layers[0]!.raw.rooms.values().next().value)))!;
    expect(range({ meshes: [room], lines: [] }, shift)).toEqual([-3200, 0, 500, -200, 3000, 3000]);
    expect([...document.querySelectorAll('.grid-tag')].map((t) => t.textContent).sort()).toEqual(['1', '1', 'A', 'A']);
    const sources = (app as unknown as { overlay: { sources(): { meshes: unknown[] }[] } }).overlay.sources();
    expect(sources.map((s) => s.meshes.length)).toEqual([1, 1]);
    press('실');
    press('격자');
    expect([view.over().length, view.scene!.lines!.length, document.querySelectorAll('.grid-tag').length]).toEqual([2, 0, 0]);
  });
});

describe('겹친 파일의 워커', () => {
  /** n째 겹친 파일만 가짜 워커로 연다 */
  const mixed = (n: number): { make: () => ModelClient; fake: FakeWorker } => {
    const fake = new FakeWorker();
    let i = 0;
    return { fake, make: () => new ModelClient({ createModelWorker: () => (++i === n ? fake : new Watched()) }) };
  };

  it('깨진 파일·빈 파일·멈춘 워커·메모리 부족은 까닭을 알리고 그 파일만 걷는다', async () => {
    const { app, view, lay } = await start(file(HOUSE));
    expect(await lay(file(HOUSE), 'ISO-10303-21 아님', '')).toBe(1);
    expect(rows()).toEqual(['over1.ifc | 요소 8개']);
    expect(toasts()).toHaveLength(2);
    expect(toasts()[0]).toMatch(/^"over2\.ifc" 파일을 겹치지 못했습니다\. ./);
    expect(toasts()[1]).toBe('"over3.ifc" 파일을 겹치지 못했습니다. 빈 파일입니다.');
    expect([app.snapshot().products, view.over().length]).toEqual([8, 8]);

    for (const [stop, why] of [
      [(w: FakeWorker) => w.crash('Out of memory'), /멈췄습니다|메모리/],
      [(w: FakeWorker) => w.emit({ t: 'error', req: w.last('open')!.req, code: 'memory', message: 'Array buffer allocation failed' }), /메모리/],
    ] as const) {
      const { fake, make } = mixed(1);
      const next = await start(file(HOUSE), make);
      const done = next.lay(file(HOUSE), file(HOUSE));
      await until(() => fake.last('open'));
      stop(fake);
      expect(await done).toBe(1);
      expect(rows()).toEqual(['over2.ifc | 요소 8개']);
      expect(toasts()[0]).toMatch(why);
      expect(fake.terminated).toBe(true);
      expect(next.app.snapshot()).toMatchObject({ products: 8, busy: false });
      await expect(next.app.client.element([...inner(next.app).builder.products.keys()][0]!)).resolves.toMatchObject({ name: '벽 0' });
    }
  });

  it('화면이 형상을 받다가 메모리를 잡지 못해도 그 파일만 걷는다', async () => {
    const { fake, make } = mixed(1);
    const { view, lay } = await start(file(HOUSE), make);
    const done = lay(file(HOUSE));
    await until(() => fake.last('open'));
    const req = fake.last('open')!.req;
    fake.emit({ t: 'index', req, data: smallIndex() });
    const short = (): never => {
      throw new RangeError('Array buffer allocation failed');
    };
    fake.emit({ t: 'batch', batch: { model: 1, seq: 0, meshes: [], warnings: [], get products() { return short(); } } });
    expect(await done).toBe(0);
    expect([rows(), view.over(), toasts(), fake.terminated]).toEqual([[], [], [`"over1.ifc" 파일을 겹치지 못했습니다. ${OUT_OF_MEMORY}`], true]);
  });

  it('다 연 뒤에 워커가 멈추면 모형은 남고 속성만 볼 수 없다', async () => {
    const workers: Watched[] = [];
    const { app, view, lay } = await start(file(HOUSE), () => new ModelClient({ createModelWorker: () => (workers.push(new Watched()), workers.at(-1)!) }));
    await lay(file(HOUSE));
    (workers[0] as unknown as { onerror: (e: unknown) => void }).onerror({ message: 'boom', preventDefault() {} });
    await tick();
    expect(rows()).toEqual(['over1.ifc | 요소 8개 | 해석 기능이 멈춰 속성을 볼 수 없음']);
    expect(toasts()).toEqual([expect.stringMatching(/^겹친 파일 "over1\.ifc"의 해석 기능이 멈췄습니다/)]);
    view.click(view.over()[0]!.id);
    await until(() => props().querySelector('.empty'));
    expect([view.over().length, workers.length, app.snapshot().products]).toEqual([8, 1, 8]);
    row(0, '빼기').click();
    expect(rows()).toEqual([]);
  });

  it('여는 중에 걷거나, 첫 모형을 닫거나 다른 파일을 열면 모두 걷히고 워커가 끝난다', async () => {
    const { fake, make } = mixed(2);
    const { app, view, lay } = await start(file(HOUSE), make);
    const done = lay(file(HOUSE), file(HOUSE), file(HOUSE));
    await until(() => fake.last('open'));
    expect(rows().slice(1)).toEqual([expect.stringMatching(/^over2\.ifc \| /), 'over3.ifc | 차례를 기다리는 중']);
    row(1, '빼기').click();
    expect(await done).toBe(2);
    expect([fake.terminated, rows(), toasts()]).toEqual([true, ['over1.ifc | 요소 8개', 'over3.ifc | 요소 8개'], []]);
    const before = ended;
    await expect(app.openFile(ifc(file(HOUSE.slice(0, 2)), 'next.ifc'), 'next.ifc')).resolves.toBe(true);
    expect([ended - before, rows(), view.over(), document.querySelector('.over')]).toEqual([2, [], [], null]);
    await lay(file(HOUSE));
    app.closeToStart();
    expect([ended - before, document.querySelector('.over')]).toEqual([3, null]);
  });

  it('첫 모형을 닫은 뒤에 끝난 열기는 새로 연 모형에 얹히지 않는다', async () => {
    const { fake, make } = mixed(1);
    const { app, view, lay } = await start(file(HOUSE), make);
    const done = lay(file(HOUSE), file(HOUSE));
    await until(() => fake.last('open'));
    await app.openFile(ifc(file(HOUSE), 'next.ifc'), 'next.ifc');
    expect(await done).toBe(0);
    expect([view.over(), rows(), fake.terminated]).toEqual([[], [], true]);
  });
});

describe('겹칠 파일을 고르는 길', () => {
  const pick = (files: File[]): void => {
    const input = document.querySelector<HTMLInputElement>('#app > input[type=file]')!;
    Object.defineProperty(input, 'files', { value: files, configurable: true });
    input.dispatchEvent(new Event('change'));
  };

  it('문서 메뉴에서 여럿을 골라 얹고, 「파일 열기」로 고른 파일은 전처럼 연다', async () => {
    const { app, view } = await start(file(HOUSE));
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    const item = (text: string): HTMLButtonElement => [...document.querySelectorAll<HTMLButtonElement>('[role=menu] button, [role^=menuitem]')].find((b) => b.textContent!.startsWith(text))!;
    const open = (text: string): void => {
      document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
      item(text).click();
    };
    try {
      open('다른 IFC 겹쳐 보기');
      expect(click).toHaveBeenCalledTimes(1);
      pick([ifc(file(HOUSE), 'a.ifc'), ifc('x', 'b.txt'), ifc(file(HOUSE), 'c.ifc')]);
      await until(() => rows().filter((r) => r.includes('요소')).length === 2);
      expect([rows(), toasts()]).toEqual([['a.ifc | 요소 8개', 'c.ifc | 요소 8개'], ['.ifc·.ifczip 파일만 열 수 있습니다.']]);
      open('파일 열기');
      pick([ifc(file(HOUSE.slice(0, 3)), 'new.ifc')]);
      await until(() => app.snapshot().docName === 'new.ifc' && app.snapshot().products === 3);
      expect([rows(), view.over()]).toEqual([[], []]);
    } finally {
      click.mockRestore();
    }
  });

  it('IFC 여럿을 한꺼번에 놓으면 첫 것을 열고, 알림의 단추로 나머지를 겹친다', async () => {
    const { app } = await start(file(HOUSE));
    const done = app.openFirst([ifc(file(HOUSE), 'a.ifc'), ifc('x', 'b.txt'), ifc(file(HOUSE.slice(0, 2)), 'c.ifc'), ifc(file(HOUSE.slice(2)), 'd.ifczip.ifc')]);
    // 여는 동안 눌러도 다 연 뒤에 얹는다
    button('나머지 겹쳐 보기').click();
    await expect(done).resolves.toBe(true);
    await until(() => rows().filter((r) => r.includes('요소')).length === 2);
    expect([app.snapshot().docName, rows()]).toEqual(['a.ifc', ['c.ifc | 요소 2개', 'd.ifczip.ifc | 요소 6개']]);
  });
});
