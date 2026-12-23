// @vitest-environment jsdom
/** 형상에서 셈한 수량(53차)이 화면에 이르는지 — 속성 칸 · 여러 요소의 합 · 일람표와 CSV · 색칠. 셈은 진짜 모델 워커 본체가 한다(값은 tests/worker/quantity.test.ts) */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IfcApp, readBytes } from '../../src/app/app';
import { installLocalization } from '../../src/app/i18n';
import { shapeView } from '../../src/app/shapeview';
import type { ShapeQuantity } from '../../src/contracts';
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
  expect(rows().slice(5, -1)).toEqual([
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
