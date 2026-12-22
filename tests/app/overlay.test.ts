// @vitest-environment jsdom
/** 여러 모형 겹쳐 보기(42차 — overlay.ts). IFC는 손으로 적었고 형상과 속성은 진짜 모델 워커 본체(ModelSession)가 낸다. 자리의 답은 같은 부재를 하나의 파일로 연 것이다 */
import type { Mesh3d } from 'opencad-viewer3d';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../site/i18n.mjs';
import { IfcApp, readBytes } from '../../src/app/app';
import { ModelClient, OUT_OF_MEMORY } from '../../src/app/client';
import { farApart, misfits, type Box, type Placed } from '../../src/app/overlay';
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
    expect([inner(app).index.north, inner(app).index.map!.toMetre]).toEqual([undefined, 1]);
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

  it('층 평면 DXF에는 겹친 파일이 들지 않는다', async () => {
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
      await lay(file(HOUSE), file(WALL));
      expect(await save()).toBe(before);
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
