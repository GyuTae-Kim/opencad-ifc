// @vitest-environment jsdom
/** 형상에서 셈한 수량(53차)이 화면에 이르는지 — 속성 칸 · 여러 요소의 합 · 일람표와 CSV · 색칠. 셈은 진짜 모델 워커 본체가 한다(값은 tests/worker/quantity.test.ts) */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IfcApp, readBytes } from '../../src/app/app';
import { installLocalization } from '../../src/app/i18n';
import { shapeView } from '../../src/app/shapeview';
import type { Watch } from '../../src/app/client';
import type { ShapeOverlap, ShapeQuantity } from '../../src/contracts';
import { guid, solidIfc, type El } from '../worker/solidifc';
import { until } from './fakes';
import { client } from './house';

const HANGUL = /[가-힣]/;
/** 파일 글이 아닌데 한국어로 남은 글 */
const left = (root: Element): string[] => {
  const out: string[] = [];
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) if (HANGUL.test(n.nodeValue!) && !n.parentElement!.closest('[translate="no"], option')) out.push(n.nodeValue!.trim());
  return out;
};

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const WALL: El = { g: 1, items: [{ box: [3000, 200, 2400] }], qty: ['Qto_WallBaseQuantities', [['NetVolume', 'VOLUME', 1.44], ['NetSideArea', 'AREA', 9]]] };
const HOUSE: El[] = [WALL, { g: 2, items: [{ box: [1000, 200, 1000] }, { box: [1000, 200, 1000], at: [500, 0, 0] }] }, { g: 3, cls: 'IFCBUILDINGELEMENTPART', items: [{ box: [3000, 200, 2400] }], of: 1 }, { g: 4 }, { g: 5, cls: 'IFCSLAB', items: [{ box: [6000, 4000, 200] }] }];

async function open(path: string, house = HOUSE) {
  history.replaceState(null, '', path);
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  const c = client();
  const app = new IfcApp(root, { client: c, noViewer: true });
  app.mount();
  dispose = await installLocalization(root);
  await expect(app.openFile(new Blob([solidIfc(house)]), 'a.ifc')).resolves.toBe(true);
  const ids = [...(await c.byGuid(house.map((e) => guid(e.g))))];
  const rows = (): string[] => [...root.querySelectorAll<HTMLElement>('.shape:not([hidden]) tr')].map((tr) => [...tr.querySelectorAll('th, td > *')].map((x) => x.textContent!.trim()).join(' | '));
  return { app, root, ids, rows };
}

describe('the property panel', () => {
  it('shows the six values with the file quantity next to them, the reason for a blank, and nothing for an element without geometry', async () => {
    const { app, root, ids, rows } = await open('/');
    app.select([ids[0]!]);
    await until(() => rows().length > 1);
    expect(rows()).toEqual([
      '형상 부피 | 1.44 m³ | 파일의 수량(NetVolume 1.44 m³)과 같음',
      '형상 겉넓이 | 16.56 m²',
      '형상 위에서 본 넓이 | 0.6 m²',
      '형상 넓은 면 넓이 | 7.2 m² | 파일의 수량(NetSideArea 9 m²)과 다름',
      '형상 길이 | 3000 mm',
      '형상 높이 | 2400 mm',
    ]);
    app.select([ids[1]!]);
    await until(() => rows()[0]?.includes('겹침'));
    expect(rows().slice(0, 3)).toEqual(['형상 부피 | 입체끼리 겹침', '형상 겉넓이 | 입체끼리 겹침', '형상 위에서 본 넓이 | 0.3 m²']);
    // 형상이 없는 벽: 칸이 보이지 않는다
    app.select([ids[3]!]);
    await until(() => root.querySelector('.props-title')?.textContent === '4');
    await until(() => root.querySelectorAll('.shape tr').length === 6);
    expect(rows()).toEqual([]);
  });

  it('adds up the picked elements when asked, without counting a part inside its whole, in the screen language', async () => {
    const { app, root, ids, rows } = await open('/de/');
    app.select(ids);
    await until(() => root.querySelector('.shape button'));
    const go = root.querySelector<HTMLButtonElement>('.shape button')!;
    expect(go.textContent).toBe('5 ausgewählte summieren');
    go.focus();
    go.click();
    await until(() => rows().length > 1);
    // 벽 1.44 + 슬래브 4.8. 겹친 벽과 형상 없는 벽은 비고, 벽의 부품은 뺀다
    expect(rows()[0]).toBe('Geometrie: Volumen | 6.24 m³ | Elemente in dieser Summe: 2 | Nicht mitgezählte Teile, deren Ganzes auch ausgewählt ist: 1 | Volumenkörper überlappen sich 1 | Keine Geometrie 1');
    expect(rows().at(-1)).toContain('');
    expect(left(root.querySelector('.shape')!)).toEqual([]);
    expect(document.activeElement).toBe(root.querySelector('.shape summary'));
  });

  it('tells how far it is, drops an answer that came after another element was picked, and says when it failed', async () => {
    const doc = {};
    const answers: ((v: ShapeQuantity[] | Error) => void)[] = [];
    let stopped = false;
    const view = shapeView([1], { doc, stopped: () => stopped, measure: (_, w) => new Promise((ok, no) => (w.progress!(0.456), answers.push((v) => (v instanceof Error ? no(v) : ok(v))))) });
    expect([view.hidden, view.querySelector('[role="status"]')!.textContent]).toEqual([false, '형상을 셈하는 중… 45%']);
    const q: ShapeQuantity = { id: 1, matches: [], values: (['volume', 'surface', 'plan', 'face', 'length', 'height'] as const).map((key) => ({ key, value: 1, unit: 'm' })) };
    stopped = true;
    answers[0]!([q]);
    await Promise.resolve();
    expect(view.querySelectorAll('th')).toHaveLength(0);
    stopped = false;
    const next = shapeView([1], { doc, stopped: () => stopped, measure: () => Promise.reject(new Error('x')) });
    await vi.waitFor(() => expect(next.querySelector('[role="status"]')?.textContent).toBe('형상에서 셈하지 못했습니다'));
  });
});

describe('the schedule and the colours', () => {
  it('has the shape quantities to tick, tells what is blank and why, and leaves no Korean on an English screen or in its CSV', async () => {
    const { root, app } = await open('/en/');
    (root.querySelector('[aria-label="Schedule"]') as HTMLButtonElement).click();
    await until(() => document.querySelector('dialog'));
    const dlg = document.querySelector('dialog')!;
    const tick = (text: string): void => [...dlg.querySelectorAll('label')].find((l) => l.textContent === text)!.querySelector('input')!.click();
    for (const t of ['Class', 'Storey', 'Geometry volume', 'File quantities match geometry', 'Why geometry volume is blank']) tick(t);
    const button = (text: string): HTMLButtonElement => [...dlg.querySelectorAll('button')].find((b) => b.textContent === text)!;
    button('Preview').click();
    await until(() => !button('Save CSV').disabled);
    const status = (): string => dlg.querySelector('[role="status"]')!.textContent!;
    await until(() => status().includes('blank'));
    expect([...dlg.querySelectorAll('.sched tr')].map((tr) => [...tr.children].map((c) => c.textContent).join(' | '))).toEqual([
      'Name | File quantities match geometry | Why geometry volume is blank | Geometry volume (m³)',
      '1 | No |  | 1.44',
      '2 |  | Solids overlap each other | ',
      '3 |  |  | ',
      '4 |  | No geometry | ',
      '5 |  |  | 4.8',
      'Total |  |  | 6.24',
    ]);
    expect(status()).toBe('5 rows · Elements with blank geometry quantities: 2 (Solids overlap each other 1, No geometry 1) · Parts left out of the totals because their whole is also listed: 1');
    expect(left(dlg)).toEqual([]);
    const saved: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => (saved.push(b as Blob), 'blob:x'));
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    button('Save CSV').click();
    await until(() => saved.length);
    expect((new TextDecoder().decode(await readBytes(saved[0]!))).split('\r\n').slice(0, 3)).toEqual(['Name,File quantities match geometry,Why geometry volume is blank,Geometry volume (m³)', '1,FALSE,,1.44', '2,,Solids overlap each other,']);
    dlg.remove();

    // 색칠(형상이 있는 요소 넷): 파일 수량이 형상과 같은지 — 논리 값이라 범례도 화면 글
    await (app as unknown as { colorBy(p: { shape: 'match' | 'reason' }): Promise<void> }).colorBy({ shape: 'match' });
    const legend = (): string[] => [root.querySelector('.legend-path')!.textContent!, ...[...root.querySelectorAll('.legend-item')].map((b) => b.textContent!)];
    await until(() => legend()[0] === 'File quantities match geometry');
    expect(legend()).toEqual(['File quantities match geometry', 'No1', '(no value)3']);
    await (app as unknown as { colorBy(p: { shape: 'match' | 'reason' }): Promise<void> }).colorBy({ shape: 'reason' });
    await until(() => legend()[0] === 'Why geometry volume is blank');
    expect([legend().slice(1).sort(), left(root.querySelector('.legend')!)]).toEqual([['(no value)3', 'Solids overlap each other1'], []]);
  });
});

/** 켜로 된 벽 둘(하나는 켜의 합이 형상보다 얇다)과 기둥 */
const LAYERED: El[] = [
  { g: 1, items: [{ box: [3000, 240, 2400] }], mat: { layers: [['콘크리트', 150], ['공기', 40, 'T'], ['Brick', 50]], use: [2, 1, 0] } },
  { g: 2, at: [0, 9000, 0], items: [{ box: [1000, 200, 1000] }], mat: { layers: [['콘크리트', 100], ['Brick', 50]], use: [2, 1, 0] } },
  { g: 3, cls: 'IFCCOLUMN', at: [9000, 0, 0], items: [{ box: [400, 400, 3000] }], mat: '콘크리트' },
];

it('splits layered walls by material in the panel, the total and the schedule, in the screen language', async () => {
  const { app, root, ids, rows } = await open('/ja/', LAYERED);
  app.select([ids[0]!]);
  await until(() => rows().length > 6);
  // 파일의 재질 이름은 그대로, 공기층은 화면 낱말
  expect(rows().slice(6)).toEqual(['マテリアルごとの体積', '콘크리트 | 1.08 m³ | 広い面 7.2 m² | 厚さ 150 mm', '空気層 | 0.288 m³ | 広い面 7.2 m² | 厚さ 40 mm', 'Brick | 0.36 m³ | 広い面 7.2 m² | 厚さ 50 mm']);
  app.select([ids[1]!]);
  await until(() => rows().some((r) => r.includes('異なる')));
  expect(rows().slice(6)).toEqual(['マテリアルごとの体積', 'マテリアルごとに分けられない: 層の厚さの合計が形状の厚さと異なる | 層の厚さの合計 150 mm・形状の厚さ 200 mm']);
  // 재질이 하나뿐인 기둥에는 더 말하지 않는다
  app.select([ids[2]!]);
  await until(() => rows()[0]?.includes('0.48') );
  expect(rows()).toHaveLength(6);

  app.select(ids);
  await until(() => root.querySelector('.shape button'));
  root.querySelector<HTMLButtonElement>('.shape button')!.click();
  await until(() => rows().length > 1);
  expect(rows().slice(5, -2)).toEqual([
    'マテリアルごとの体積',
    // 기둥에는 넓은 면이 없다: 벽의 것만 더하고 말한다
    '콘크리트 | 1.56 m³ | 広い面 7.2 m² | 要素 2 件の合計 | 平らな板ではない 1',
    'Brick | 0.36 m³ | 広い面 7.2 m² | 要素 1 件の合計',
    '空気層 | 0.288 m³ | 広い面 7.2 m² | 要素 1 件の合計',
    '分けられなかった要素 | 0.2 m³ | 層の厚さの合計が形状の厚さと異なる 1',
  ]);
  expect(rows()[0]).toContain('2.408 m³');
  expect(left(root.querySelector('.shape')!)).toEqual([]);

  (root.querySelector('[aria-label="集計表"]') as HTMLButtonElement).click();
  await until(() => document.querySelector('dialog'));
  const dlg = document.querySelector('dialog')!;
  const tick = (text: string): void => [...dlg.querySelectorAll('label')].find((l) => l.textContent === text)!.querySelector('input')!.click();
  for (const t of ['Name', '階', '形状の体積', '形状の表面積']) tick(t);
  const group = dlg.querySelectorAll('select')[1]!;
  group.value = [...group.options].find((o) => o.textContent === 'マテリアル（分割）')!.value;
  const button = (text: string): HTMLButtonElement => [...dlg.querySelectorAll('button')].find((b) => b.textContent === text)!;
  button('プレビュー').click();
  await until(() => !button('CSV を保存').disabled);
  expect([...dlg.querySelectorAll('.sched tr')].map((tr) => [...tr.children].map((c) => c.textContent).join(' | '))).toEqual([
    'マテリアル（分割） | クラス | 形状の体積 (m³) | 形状の表面積 | 個数',
    '空気層 | IfcWall | 0.288 |  | 1',
    '콘크리트 | IfcWall, IfcColumn | 1.56 |  | 2',
    '콘크리트 + Brick | IfcWall | 0.2 |  | 1',
    'Brick | IfcWall | 0.36 |  | 1',
    '合計 |  | 2.408 |  | 3',
  ]);
  expect(dlg.querySelector('[role="status"]')!.textContent).toBe('4 行 · マテリアルごとに分けられなかった要素 1 件 (層の厚さの合計が形状の厚さと異なる 1) · マテリアルごとに分けられないため空欄にした合計: 形状の表面積');
  expect(left(dlg)).toEqual([]);
});

/** 슬래브(콘크리트)에 기둥 둘(하나는 콘크리트, 하나는 재질 없음)과 강관이 지나고, 속이 열린 벽 하나 */
const CROSSED: El[] = [
  { g: 1, cls: 'IFCSLAB', items: [{ box: [6000, 4000, 200] }], mat: '콘크리트' },
  { g: 2, cls: 'IFCCOLUMN', at: [500, 500, -1000], items: [{ box: [400, 400, 3000] }], mat: '콘크리트' },
  { g: 3, cls: 'IFCCOLUMN', at: [5000, 3000, -1000], items: [{ box: [400, 400, 3000] }] },
  { g: 4, cls: 'IFCPIPESEGMENT', at: [3000, 2000, -1000], items: [{ box: [100, 100, 3000] }], mat: '강' },
  { g: 5, items: [{ shell: [1000, 200, 1000], skip: 1 }] },
];

describe('요소끼리 겹친 곳(57차)', () => {
  // 슬래브 4.8 + 기둥 0.48 × 2 + 관 0.03. 겹친 곳: 기둥 0.4 × 0.4 × 0.2 = 0.032씩, 관 0.1 × 0.1 × 0.2 = 0.002
  const SUM = ['5.79 m³', '0.066 m³', '5.724 m³'];

  it('속성 칸의 합과 일람표와 CSV가 같은 수를 말하고, 합은 그대로 두며, 화면 말로 적는다', async () => {
    const { app, root, ids, rows } = await open('/en/', CROSSED);
    app.select(ids);
    await until(() => root.querySelector('.shape button'));
    root.querySelector<HTMLButtonElement>('.shape button')!.click();
    await until(() => rows().length > 1);
    const box = root.querySelector('.shape')!;
    expect(rows()[0]).toContain(SUM[0]);
    expect(rows().slice(-2)).toEqual(['Overlaps between elements', 'Overlaps between elements are not subtracted. | Measure overlaps']);
    const ask = box.querySelector<HTMLButtonElement>('.lap button')!;
    ask.focus();
    ask.click();
    expect(ask.textContent).toBe('그만두기');
    await until(() => !box.querySelector('.lap'));
    const LAPS = ['Overlapping pairs: 3', 'Same material: 0.032 m³ (pairs: 1)', 'Different materials: 0.002 m³ (pairs: 1)', 'Unclear whether the materials match: 0.032 m³ (pairs: 1)', 'Elements not checked because their volume is blank: 1'];
    await until(() => rows().at(-1)!.startsWith('Volume'));
    expect(rows().slice(-3)).toEqual(['Overlaps between elements', `Overlapping volume | ${SUM[1]} | ${LAPS.join(' | ')}`, `Volume without double counting | ${SUM[2]}`]);
    expect([rows()[0]!.includes(SUM[0]!), document.activeElement?.textContent, left(box)]).toEqual([true, 'Overlaps between elements', []]);

    (root.querySelector('[aria-label="Schedule"]') as HTMLButtonElement).click();
    await until(() => document.querySelector('dialog'));
    const dlg = document.querySelector('dialog')!;
    const tick = (text: string): void => [...dlg.querySelectorAll('label')].find((l) => l.textContent === text)!.querySelector('input')!.click();
    const button = (text: string): HTMLButtonElement => [...dlg.querySelectorAll('button')].find((b) => b.textContent === text && !b.closest('[hidden]'))!;
    for (const t of ['Name', 'Storey', 'Geometry volume']) tick(t);
    button('Preview').click();
    await until(() => button('Measure overlaps'));
    const saved: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => (saved.push(b as Blob), 'blob:x'));
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const csv = async (): Promise<string[]> => {
      saved.length = 0;
      button('Save CSV').click();
      await until(() => saved.length);
      return new TextDecoder().decode(await readBytes(saved[0]!)).split('\r\n').filter(Boolean);
    };
    const plain = await csv();
    expect(plain.at(-1)).toBe('Total,5.79');
    button('Measure overlaps').focus();
    button('Measure overlaps').click();
    await until(() => dlg.querySelectorAll('tfoot tr').length === 3);
    expect([...dlg.querySelectorAll('tfoot tr')].map((tr) => [...tr.children].map((c) => c.textContent))).toEqual([['Total', '5.79'], ['Overlapping volume', '0.066'], ['Volume without double counting', '5.724']]);
    await until(() => dlg.textContent!.includes(LAPS.join(' · ')));
    expect([left(dlg), document.activeElement?.getAttribute('aria-label')]).toEqual([[], 'Overlaps between elements']);
    expect(await csv()).toEqual([...plain, 'Overlapping volume,0.066', 'Volume without double counting,5.724']);

    // 다시 만들면 앞의 답은 남지 않고, 형상 부피가 없는 표에는 단추도 없다
    tick('Geometry volume');
    tick('Name');
    button('Preview').click();
    await until(() => dlg.querySelectorAll('tfoot tr').length < 3);
    expect([button('Measure overlaps'), (await csv()).some((l) => /overlap/i.test(l))]).toEqual([undefined, false]);
  });

  it('진행과 그만두기, 겹친 곳이 없는 답과 못 셈한 답', async () => {
    const q = (id: number): ShapeQuantity => ({ id, matches: [], values: (['volume', 'surface', 'plan', 'face', 'length', 'height'] as const).map((key) => ({ key, value: 1, unit: 'm³' })) });
    const asked: { ids: number[]; w: Watch; ok: (o: ShapeOverlap) => void; no: (e: Error) => void }[] = [];
    const doc = {};
    const view = shapeView([1, 2], { doc, stopped: () => false, measure: () => Promise.resolve([q(1), q(2)]), overlap: (ids, w) => new Promise((ok, no) => asked.push({ ids: [...ids], w, ok, no })) });
    view.querySelector('button')!.click();
    await until(() => view.querySelector('.lap'));
    const box = view.querySelector('.lap')!;
    const [act, line] = [box.querySelector('button')!, box.querySelector('[role="status"]')!];
    act.click();
    expect([act.textContent, line.textContent, asked[0]!.ids]).toEqual(['그만두기', '겹친 곳을 셈하는 중…', [1, 2]]);
    asked[0]!.w.progress!(0.456);
    expect([line.textContent, asked[0]!.w.stopped!()]).toEqual(['겹친 곳을 셈하는 중… 45%', false]);
    act.click();
    // 그만둔 뒤에 온 진행과 답은 버린다
    asked[0]!.w.progress!(0.9);
    const none = { volume: 0, pairs: 0 };
    const empty: ShapeOverlap = { ...none, unit: 'm³', kinds: { same: none, unsure: none, other: none }, left: 0 };
    asked[0]!.ok(empty);
    await Promise.resolve();
    expect([act.textContent, line.textContent, asked[0]!.w.stopped!(), box.isConnected || view.contains(box)]).toEqual(['겹친 곳 재기', '', true, true]);
    act.click();
    asked[1]!.no(new Error('x'));
    await until(() => line.textContent === '겹친 곳을 셈하지 못했습니다');
    act.click();
    asked[2]!.ok(empty);
    await until(() => !view.contains(box));
    expect([...view.querySelectorAll('[data-at="shape/lap"]')].map((r) => r.textContent)).toEqual(['겹친 곳 없음']);
    // 칸을 다시 그려도 잰 답은 남는다
    const again = shapeView([1, 2], { doc, stopped: () => false, measure: () => Promise.reject(new Error('x')), overlap: () => Promise.reject(new Error('x')) });
    expect([...again.querySelectorAll('[data-at="shape/lap"]')].map((r) => r.textContent)).toEqual(['겹친 곳 없음']);
  });
});

it('measures a wall that turns a corner, and gives a wall whose faces it cannot tell the same reason in the panel and in the material sum', async () => {
  const L: [number, number][] = [[0, 0], [3000, 0], [3000, 2000], [2800, 2000], [2800, 200], [0, 200]];
  const T: [number, number][] = [[0, 0], [4000, 0], [4000, 200], [2100, 200], [2100, 2000], [1900, 2000], [1900, 200], [0, 200]];
  const { app, root, ids, rows } = await open('/en/', [
    { g: 1, items: [{ poly: L, h: 2400 }], mat: '콘크리트' },
    { g: 2, at: [0, 9000, 0], items: [{ poly: T, h: 2400 }], mat: '콘크리트' },
  ]);
  app.select([ids[0]!]);
  await until(() => rows().length === 6);
  expect(rows().slice(3, 5)).toEqual(['Geometry main face area | 12 m²', 'Geometry length | 4800 mm']);
  app.select([ids[1]!]);
  await until(() => rows()[0]?.includes('2.784'));
  expect(rows().slice(3, 5)).toEqual(['Geometry main face area | Cannot determine the two faces of the wall', 'Geometry length | Cannot determine the two faces of the wall']);
  app.select(ids);
  await until(() => root.querySelector('.shape button'));
  root.querySelector<HTMLButtonElement>('.shape button')!.click();
  await until(() => rows().length > 1);
  expect(rows().filter((r) => /main face/i.test(r))).toEqual([
    'Geometry main face area | 12 m² | Elements in this total: 1 | Cannot determine the two faces of the wall 1',
    '콘크리트 | 5.088 m³ | Main face 12 m² | Elements in this total: 2 | Cannot determine the two faces of the wall 1',
  ]);
});
