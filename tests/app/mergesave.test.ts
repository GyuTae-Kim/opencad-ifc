// @vitest-environment jsdom
/**
 * 겹친 파일과 합쳐 IFC로 저장(58차 — mergesave.ts). 진짜 모델 워커로 겹쳐 연 파일들을 창에서 저장하고, 저장한 파일을 앱으로 다시 열어 겹쳐 본 때의 자리·표의 수와 견준다.
 * 무엇이 바른 합본인지의 규칙마다의 시험은 tests/ifc/write/merge.test.ts에 있다
 */
import type { Mesh3d } from 'opencad-viewer3d';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import '../../site/i18n.mjs';
import { IfcApp, readBytes } from '../../src/app/app';
import { ModelClient } from '../../src/app/client';
import { installLocalization } from '../../src/app/i18n';
import type { ModelIndexData, ScheduleSpec } from '../../src/contracts';
import { scheduleCsv } from '../../src/app/schedulecsv';
import { zipStored } from '../../src/ifc/write/zip';
import { append, split } from '../ifc/write/lengthroster';
import { make, type Floor, type House, type Spec } from '../ifc/write/storeymake';
import { until } from './fakes';
import { asViewer, client, file, HOUSE, range, Seen3d, type Part } from './house';

type Inner = { index: ModelIndexData; dirty: boolean; btn: { more: HTMLButtonElement }; overlay: { layers: { client: ModelClient; name: string }[]; move(l: unknown, p: unknown): void } };
const $ = <T extends HTMLElement>(q: string): T => document.querySelector<T>(q)!;
const button = (text: string, at: ParentNode = document): HTMLButtonElement | undefined => [...at.querySelectorAll('button')].find((b) => b.textContent === text);
const status = (): string => $('.merge-dlg [role=status]').textContent!;
/** 창의 줄마다: 이름, 담는지, 적힌 글들 */
/** 「이름과 높이가 같은 층 묶기」를 누른다 */
const groupBox = (): HTMLInputElement => $('.merge-dlg .dlg-body > label input');
/** 「이름과 자리가 같은 건물·대지 묶기」 */
const hallBox = (): HTMLInputElement => document.querySelectorAll<HTMLInputElement>('.merge-dlg .dlg-body > label input')[1]!;
/** 파일마다의 직접 짝짓기 줄(건물·대지, 층의 차례): 층의 글, 고른 값의 글, 까닭 */
const pairs = (i: number): [string, string | null, ...string[]][] =>
  [...document.querySelectorAll(`.merge-list > li:nth-child(${i + 1}) .merge-picks:not([hidden]) li`)].map((li) => [li.querySelector('span')!.textContent!, li.querySelector('select')?.selectedOptions[0]!.textContent ?? null, ...[...li.querySelectorAll<HTMLElement>('.note')].filter((p) => !p.hidden).map((p) => p.textContent!)]);
const chooser = (i: number, floor: string): HTMLSelectElement => [...document.querySelectorAll(`.merge-list > li:nth-child(${i + 1}) .merge-picks:not([hidden]) li`)].find((li) => li.querySelector('span')!.textContent!.startsWith(floor))!.querySelector('select')!;
/** i째 겹친 파일의 층을 앞 파일의 층과 짝짓는다(빈 글이면 묶지 않음) */
const choose = async (i: number, floor: string, to: string): Promise<void> => {
  const select = chooser(i, floor);
  select.focus();
  select.value = to ? [...select.options].find((o) => o.textContent!.startsWith(to))!.value : '';
  select.dispatchEvent(new Event('change'));
  await ready();
};
/** 창의 줄에서 층을 말하는 글 */
const about = (i: number): string[] => [...document.querySelectorAll(`.merge-list > li:nth-child(${i + 1}) > div .note`)].map((p) => p.textContent!).filter((t) => t.includes('층'));
const listed = (): [string, boolean, ...string[]][] => [...document.querySelectorAll('.merge-list > li')].map((li) => [li.querySelector('label > span')!.textContent!, li.querySelector('input')!.checked, ...[...li.querySelectorAll('.note')].filter((p) => !p.closest('.merge-picks')).map((p) => p.textContent!)]);
const ready = (): Promise<unknown> => until(() => !document.body.textContent!.includes('살펴보는 중') && (!$<HTMLButtonElement>('.merge-dlg button.primary').disabled || !!status()));

let saves: { name: string; blob: Blob }[] = [];
let undo: (() => void) | null = null;
// jsdom의 Blob에는 arrayBuffer가 없다(워커의 Blob에는 있다)
const lacking = !('arrayBuffer' in Blob.prototype);
beforeAll(() => {
  if (!lacking) return;
  Object.assign(Blob.prototype, {
    arrayBuffer(this: Blob): Promise<ArrayBuffer> {
      const r = new FileReader();
      return new Promise((resolve, reject) => {
        r.onload = () => resolve(r.result as ArrayBuffer);
        r.onerror = () => reject(r.error);
        r.readAsArrayBuffer(this);
      });
    },
  });
});
afterAll(() => {
  if (lacking) Reflect.deleteProperty(Blob.prototype, 'arrayBuffer');
});
afterEach(() => {
  undo?.();
  undo = null;
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
  localStorage.clear();
  saves = [];
});

async function start(first: string, path = '/') {
  history.replaceState(null, '', path);
  document.body.innerHTML = '<div id="app"></div>';
  const view = new Seen3d();
  const app = new IfcApp($('#app'), { client: client(), otherClient: client, viewer: () => asViewer(view) });
  app.mount();
  if (path !== '/') undo = await installLocalization($('#app'));
  vi.stubGlobal('showSaveFilePicker', async (o: { suggestedName: string }) => ({ name: o.suggestedName, createWritable: async () => ({ write: async (blob: Blob) => void saves.push({ name: o.suggestedName, blob }), close: async () => {} }) }));
  await expect(app.openFile(new File([first], '건축.ifc'), '건축.ifc')).resolves.toBe(true);
  await until(() => view.ready);
  const inner = app as unknown as Inner;
  /** 요소마다의 범위(모형 좌표 mm)를 장면 차례로 */
  const boxes = (): number[][] => {
    const by = new Map<string, Mesh3d[]>();
    for (const m of view.scene!.meshes) {
      // 첫 모형, 겹친 차례대로
      const key = `${/^o\d+/.exec(m.id)?.[0] ?? ''}|${m.group}`;
      by.set(key, [...(by.get(key) ?? []), m]);
    }
    return [...by].map(([, list]) => range({ meshes: list, lines: [] }, inner.index.shift));
  };
  const open = async (label = '겹친 파일과 합쳐 IFC로 저장'): Promise<void> => {
    inner.btn.more.click();
    const item = (): HTMLButtonElement | undefined => [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === label);
    await until(item);
    item()!.click();
    await until(() => $('.merge-dlg'));
  };
  const save = async (): Promise<Blob> => {
    const n = saves.length;
    $('.merge-dlg button.primary').click();
    await until(() => saves.length > n && button('닫기', $('.merge-dlg')));
    return saves.at(-1)!.blob;
  };
  return { app, inner, view, boxes, open, save, lay: (...files: File[]) => app.layOver(files) };
}
const near = (a: number[][], b: number[][], tol: number): void => {
  expect(a.length).toBe(b.length);
  a.forEach((v, i) => v.forEach((n, k) => expect(Math.abs(n - b[i]![k]!), `${i}번 요소의 ${k}째 값 ${n} · ${b[i]![k]}`).toBeLessThanOrEqual(tol)));
};
/** GlobalId가 겹치지 않는 파일 */
const other = (k: number, text: string): string => text.replace(/'0{8}(\d{14})'/g, `'1zzzzzz${k}$1'`);
const rich = (list: readonly Part[], qty: number): Part[] => list.map((p, i) => ({ ...p, qty: qty + i, material: `재질 ${i % 2}`, props: [['내화', `IFCLABEL('#${i} ''등급''')`]] }));
const SPEC: ScheduleSpec = { filter: { k: 'tree', spatial: false }, groupBy: [], columns: [{ attr: 'GlobalId' }, { attr: 'Name' }, { storey: true }, { material: 'name' }, { pset: 'Pset_WallCommon', prop: '내화' }], sum: [{ qto: 'Qto_WallBaseQuantities', q: 'NetSideArea' }, { shape: 'volume' }, { shape: 'surface' }] };

describe('겹친 파일과 합쳐 IFC로 저장', () => {
  it('저장한 파일을 다시 열면 겹쳐 본 때와 요소마다 자리가 같고, 일람표의 줄과 합계가 파일마다의 것을 이은 것과 같다', async () => {
    const [a, b, c] = [file(rich(HOUSE.slice(0, 3), 10)), other(1, file(rich(HOUSE.slice(3, 6), 20), { from: 7, by: 3 })), other(2, file(rich(HOUSE.slice(6), 30), { move: [5000, 0, 0], spin: 20 }))];
    const { app, inner, boxes, save, lay } = await start(a);
    const zip = new Blob(zipStored('설비.ifc', [new TextEncoder().encode(c)], new Date(0)) as BlobPart[]);
    expect(await lay(new File([b], '구조.ifc'), new File([zip], '설비.ifczip'))).toBe(2);
    inner.overlay.move(inner.overlay.layers[0], { move: [12.5, -3, 1.25], turn: 30, origin: false });
    const want = boxes();
    const tables = await Promise.all([app.client, ...inner.overlay.layers.map((l) => l.client)].map((k) => k.schedule(SPEC)));
    // 메뉴와 목록의 단추가 같은 창을 연다
    button('IFC 하나로 저장')!.click();
    await until(() => $('.merge-dlg'));
    await ready();
    expect(listed()).toEqual([
      ['건축.ifc', true, '처음 연 파일'],
      ['구조.ifc', true, '돌리고 옮김: 30° · X 12500 mm · Y -3000 mm · Z 1250 mm', '건물 없이 붙어 있어 옮긴 만큼 Elevation을 다시 적는 층 2개(1층 0 → 1250 mm, 2층 3000 → 4250 mm)', '지금 자리로 옮겨 적는 배치 2개'],
      ['설비.ifczip', true, '번호만 옮겨 그대로 담습니다.'],
    ]);
    await save();
    expect(saves[0]!.name).toBe('건축-merged.ifc');
    expect(status()).toMatch(/^저장했습니다: 더한 엔터티 \d+개 · [\d.]+ KB 합친 파일 열기$/);
    expect(inner.dirty).toBe(false);

    button('합친 파일 열기')!.click();
    await until(() => inner.index && document.querySelector('.over-row') === null && boxes().length === want.length);
    near(boxes(), want, 0.2);
    const now = await app.client.schedule(SPEC);
    expect(now.rows.length).toBe(8);
    // 줄의 차례는 층과 이름을 따르므로 GlobalId로 맞춘다
    const lined = (rows: typeof now.rows): typeof now.rows => rows.map((r) => r.slice(0, 6)).sort((x, y) => (String(x[0]) < String(y[0]) ? -1 : 1));
    expect(lined(now.rows)).toEqual(lined(tables.flatMap((t) => t.rows)));
    now.totals.forEach((v, i) => {
      if (v === null) return;
      const sum = tables.reduce((n, t) => n + t.totals[i]!, 0);
      expect(Math.abs(v - sum), `${now.header[i]} ${v} · ${sum}`).toBeLessThan(1e-6 * Math.abs(sum));
    });
    expect(now.totals.filter((v) => v !== null).length).toBe(3);
    expect(inner.index.storeys.length).toBe(6);
  });

  it('길이의 단위가 다른 파일들도 처음 연 파일의 단위로 바꿔 적어, 다시 열면 자리·층·속성·수량·일람표·CSV가 겹쳐 본 때와 같다', async () => {
    // 답은 만든 치수(mm)다
    const long = (i: number): number => 3000 + i * 111;
    const parts: Part[] = HOUSE.map((p, i) => ({ ...p, qty: 10 + i, long: long(i), mapped: i % 3 === 1, ...(i % 3 === 0 ? { hole: 700 } : {}), sets: [['치수', [['두께', `IFCPOSITIVELENGTHMEASURE(L${200 + i / 2})`], ['수', `IFCREAL(${200 + i / 2})`]]]] }));
    const units = ['mm', 'm', 'ft', 'cm', 'in'] as const;
    const cut = [[0, 2], [2, 4], [4, 5], [5, 6], [6, 8]] as const;
    const texts = units.map((unit, i) => (i ? (t: string) => other(i, t) : (t: string) => t)(file(parts.slice(...cut[i]!), { unit, from: 100 + i, storeyZ: 3100 })));
    const { app, inner, view, boxes, save, lay } = await start(texts[0]!);
    expect(await lay(...texts.slice(1).map((t, i) => new File([t], `${units[i + 1]}.ifc`)))).toBe(4);
    inner.overlay.move(inner.overlay.layers[0], { move: [2.5, -3, 1.25], turn: 15, origin: false });
    const want = boxes();
    const spec: ScheduleSpec = { filter: { k: 'attr', name: 'Name', op: '~', value: '벽' }, groupBy: [], columns: [{ attr: 'Name' }, { pset: '치수', prop: '두께' }, { pset: '치수', prop: '수' }, { qto: 'Qto_WallBaseQuantities', q: 'Length' }], sum: [{ pset: '치수', prop: '두께' }, { qto: 'Qto_WallBaseQuantities', q: 'Length' }, { qto: 'Qto_WallBaseQuantities', q: 'NetSideArea' }, { shape: 'volume' }] };
    const apart = await Promise.all([app.client, ...inner.overlay.layers.map((l) => l.client)].map((k) => k.schedule(spec)));
    button('IFC 하나로 저장')!.click();
    await until(() => $('.merge-dlg'));
    await ready();
    const said = listed().slice(1).map((l) => l.find((t) => typeof t === 'string' && t.startsWith('처음 연 파일의 길이 단위로')) as string);
    // 바꾼 수는 같은 파일을 mm로 적어 서로 다른 수를 센 것과 같다. 옮긴 파일의 2층 배치는 자리를 새로 적으므로 그 높이 하나는 빠진다
    const counts = units.slice(1).map((unit, i) => {
      const [x, y] = ([unit, 'mm'] as const).map((u) => split(file(parts.slice(...cut[i + 1]!), { unit: u, storeyZ: 3100 }).split('\n').filter((l) => !/UNIT|DIMENSIONAL/.test(l)).map((l) => l.replace(/#\d+/g, '#')).join('\n')));
      return x!.filter((t, k) => k % 2 && Number(t) !== Number(y![k])).length - (i ? 0 : 1);
    });
    expect(said).toEqual(units.slice(1).map((u, i) => `처음 연 파일의 길이 단위로 바꿔 적는 수 ${counts[i]}개(${u} → mm)`));
    expect(Math.min(...counts)).toBeGreaterThan(10);
    await save();
    button('합친 파일 열기')!.click();
    await until(() => inner.index && document.querySelector('.over-row') === null && boxes().length === want.length);
    near(boxes(), want, 0.2);
    expect(view.scene!.meshes.length).toBeGreaterThan(7);
    // m로 적은 파일은 1.25 m 올려 겹쳤다
    expect(inner.index.storeys.map((s) => Math.round(s.elevation * 1e9) / 1e9)).toEqual(units.flatMap((u) => (u === 'm' ? [1.25, 4.35] : [0, 3.1])).sort((x, y) => x - y));

    const now = await app.client.schedule(spec);
    expect(now.header.slice(1, 6)).toEqual(['치수.두께 (mm)', '치수.수', 'Qto_WallBaseQuantities.Length (mm)', '치수.두께 (mm)', 'Qto_WallBaseQuantities.Length (mm)']);
    const rows = now.rows.map((r) => r.slice(0, 4)).sort((x, y) => (String(x[0]) < String(y[0]) ? -1 : 1));
    rows.forEach((r, i) => {
      expect([r[0], r[2]]).toEqual([`벽 ${i}`, 200 + i / 2]);
      expect(r[1]).toBeCloseTo(200 + i / 2, 9);
      expect(r[3]).toBeCloseTo(long(i), 9);
    });
    const sum = (f: (i: number) => number): number => HOUSE.reduce((n, _, i) => n + f(i), 0);
    const cols = now.totals.slice(4);
    expect(cols[0]).toBeCloseTo(sum((i) => 200 + i / 2), 8);
    expect(cols[1]).toBeCloseTo(sum(long), 8);
    expect(cols[2]).toBe(sum((i) => 10 + i));
    // 개구부 0.9 × 0.2 × 2.1 m를 뺀 부피
    const volume = sum((i) => (long(i) * 200 * 2700 - (i % 3 ? 0 : 900 * 200 * 2100)) / 1e9);
    expect(Math.abs(cols[3]! - volume)).toBeLessThan(1e-6 * volume);
    expect(Math.abs(apart.reduce((n, t) => n + t.totals[7]!, 0) - volume)).toBeLessThan(1e-6 * volume);
    const csv = scheduleCsv(now).trim().split('\r\n').map((l) => l.split(','));
    expect(csv.length).toBe(10);
    expect(Number(csv[9]![5])).toBe(sum(long));
    // 속성 칸
    const [id] = await app.client.byGuid([`1zzzzzz2${'24'.padStart(14, '0')}`]);
    const shown = (await app.client.element(id!)).sets.flatMap((s) => s.props).filter((p) => ['두께', '수', 'Length'].includes(p.name)).map((p) => (p.value.k === 'num' ? [p.name, Math.round(p.value.v * 1e9) / 1e9, p.value.unit] : p.value.k));
    expect(shown).toEqual([['두께', 202, 'mm'], ['수', 202, undefined], ['Length', 3444, 'mm']]);
  });

  it('같은 층 묶기를 켜면 다시 연 파일의 층이 하나씩이고, 요소의 자리와 일람표의 합계는 겹쳐 본 때와 같다', async () => {
    const parts = rich(HOUSE, 10);
    // 1층과 2층에 하나씩 든 파일 셋. 설비는 피트로 적었고 돌려 놓은 채 겹친 것을 맞춘다
    const texts = [file([parts[0]!, parts[4]!]), other(1, file([parts[1]!, parts[5]!], { unit: 'ft' })), other(2, file([parts[2]!, parts[6]!, { ...parts[7]!, name: '지붕' }], { storeyZ: 3004 }))];
    const { app, inner, boxes, open, save, lay } = await start(texts[0]!);
    await lay(new File([texts[1]!], '설비.ifc'), new File([texts[2]!], '구조.ifc'));
    inner.overlay.move(inner.overlay.layers[0], { move: [20, 3, 0], turn: 30, origin: false });
    const want = boxes();
    await open();
    await ready();
    expect(groupBox().checked).toBe(false);
    const off = listed();
    expect(off.flat().filter((t) => typeof t === 'string' && t.includes('묶'))).toEqual([]);
    groupBox().click();
    await until(() => document.body.textContent!.includes('앞 파일의 층에 묶는 층'));
    await ready();
    const on = listed();
    expect(on.slice(1).map((l) => l.filter((t) => typeof t === 'string' && t.includes('층')))).toEqual([
      ['앞 파일의 층에 묶는 층 2개 · 따로 두는 층 0개', '층의 배치가 달라도 요소가 제자리에 있도록 다시 적는 배치 2개'],
      ['앞 파일의 층에 묶는 층 2개 · 따로 두는 층 0개', '층의 배치가 달라도 요소가 제자리에 있도록 다시 적는 배치 2개'],
    ]);
    // 다시 끄면 처음 본 말로 돌아온다
    groupBox().click();
    await ready();
    await until(() => !document.body.textContent!.includes('앞 파일의 층에 묶는 층'));
    expect(listed()).toEqual(off);
    groupBox().click();
    await until(() => document.body.textContent!.includes('앞 파일의 층에 묶는 층'));
    await ready();
    await save();
    button('합친 파일 열기')!.click();
    await until(() => inner.index && document.querySelector('.over-row') === null && boxes().length === want.length);
    near(boxes(), want, 0.2);
    expect(inner.index.storeys.map((s) => [s.name, Math.round(s.elevation * 1000)])).toEqual([['1층', 0], ['2층', 3000]]);
    // 층 탭과 나무에도 하나씩이다
    button('층')!.click();
    await until(() => document.querySelectorAll('.plist.storeys > li').length === 2);
    const { parent } = inner.index.tree;
    expect(inner.index.storeys.map((s) => parent.filter((p) => p === s.node).length)).toEqual([3, 4]);
    const table = await app.client.schedule({ filter: { k: 'tree', spatial: false }, groupBy: [{ storey: true }], columns: [], sum: [{ qto: 'Qto_WallBaseQuantities', q: 'NetSideArea' }] });
    expect(table.rows).toEqual([['1층', 10 + 11 + 12, 3], ['2층', 14 + 15 + 16 + 17, 4]]);
    const [, ...lines] = scheduleCsv(table).trim().split('\r\n');
    expect(lines.filter((l) => /층/.test(l)).length).toBe(2);
  });

  /** 층의 표로 지은 파일 */
  const tower = (mark: number, floors: Floor[], more: Partial<Spec> & { house?: Partial<House> } = {}): string => make({ mark, houses: [{ name: '본관', z: 0, floors, ...more.house }], ...more }).text;
  const wall = (name: string | null, z: number, more: Partial<Floor> = {}): Floor => ({ name, z, walls: 1, ...more });

  it('이름과 높이가 다른 층을 사람이 짝지으면 그 층에 묶이고, 다시 연 파일의 나무·층 탭·일람표·CSV·층 평면이 같은 수를 말한다', async () => {
    const texts = [
      tower(0, [wall('1층', 0, { walls: 2 }), wall('2층', 3000)]),
      // 바닥을 150 mm 높게 잡고 다르게 부른 파일. 설비 파일은 같은 이름과 높이를 쓴다
      tower(1, [wall('1F', 150), wall('2F', 3150, { walls: 2 }), wall('RF', 6150)], { unit: 'ft' }),
      tower(2, [wall('1F', 150, { rooms: 1 }), wall('Roof', 6300)], { unit: 'm' }),
    ];
    const { app, inner, view, boxes, open, save, lay } = await start(texts[0]!);
    await lay(new File([texts[1]!], '구조.ifc'), new File([texts[2]!], '설비.ifc'));
    const want = boxes();
    await open();
    await ready();
    expect([pairs(1), pairs(2)]).toEqual([[], []]);
    groupBox().click();
    await until(() => about(2).length);
    await ready();
    // 저절로 고른 것은 없다
    expect(pairs(1)).toEqual([['1F · 150 mm', '묶지 않음'], ['2F · 3150 mm', '묶지 않음'], ['RF · 6150 mm', '묶지 않음']]);
    // 셋째 파일의 1F는 둘째 파일의 1F와 저절로 묶인다
    expect(pairs(2)).toEqual([['Roof · 6300 mm', '묶지 않음']]);
    // 앞에 담은 파일마다, 높이가 가까운 차례다
    const offered = (select: HTMLSelectElement): [string, string[]][] => [...select.querySelectorAll('optgroup')].map((g) => [g.label, [...g.querySelectorAll('option')].map((o) => o.textContent!)]);
    expect(offered(chooser(1, '2F'))).toEqual([['건축.ifc', ['2층 · 3000 mm (-150 mm)', '1층 · 0 mm (-3150 mm)']]]);
    expect(offered(chooser(2, 'Roof'))).toEqual([['건축.ifc', ['2층 · 3000 mm (-3300 mm)', '1층 · 0 mm (-6300 mm)']], ['구조.ifc', ['RF · 6150 mm (-150 mm)', '2F · 3150 mm (-3150 mm)', '1F · 150 mm (-6150 mm)']]]);

    const held = chooser(1, '1F');
    await choose(1, '1F', '1층');
    // 고른 칸을 그대로 두어 초점이 남는다
    expect([chooser(1, '1F') === held, document.activeElement === held, held.selectedOptions[0]!.textContent]).toEqual([true, true, '1층 · 0 mm (-150 mm)']);
    await choose(1, '2F', '2층');
    await choose(2, 'Roof', 'RF');
    const said = '층 평면이 자르는 높이와 「관통 자리」의 층 바닥에서 높이는 남는 층의 바닥에서 잽니다.';
    const shift = '설명·긴 이름·ObjectType·Elevation·CompositionType이 앞 파일의 층과 달라 그것을 빼는 층';
    expect(about(1)).toEqual([
      '앞 파일의 층에 묶는 층 2개 · 따로 두는 층 1개',
      '그 가운데 직접 짝지은 층 2개',
      `바닥 높이가 다르거나 알 수 없는 층에 묶는 층 2개(1F 150 → 0 mm, 2F 3150 → 3000 mm). ${said}`,
      `${shift} 2개(1F, 2F)`,
      '앞 파일에 이름이 같은 층이 없어 따로 두는 층 1개(RF)',
      '층의 배치가 달라도 요소가 제자리에 있도록 다시 적는 배치 3개',
    ]);
    // 설비의 1F는 구조의 1F를 따라 1층에 묶인다
    expect(about(2)).toEqual([
      '앞 파일의 층에 묶는 층 2개 · 따로 두는 층 0개',
      '그 가운데 직접 짝지은 층 1개',
      `바닥 높이가 다르거나 알 수 없는 층에 묶는 층 2개(1F 150 → 0 mm, Roof 6300 → 6150 mm). ${said}`,
      `${shift} 2개(1F, Roof)`,
      '층이 모두 묶여 층이 남지 않는 건물 1개(본관)',
      '층의 배치가 달라도 요소가 제자리에 있도록 다시 적는 배치 3개',
    ]);

    // 창을 닫고 자리를 다시 맞춰도 짝과 켠 묶기는 남는다
    button('닫기', $('.merge-dlg'))!.click();
    inner.overlay.move(inner.overlay.layers[1], { move: [1, 2, 0], turn: 10, origin: false });
    const moved = boxes();
    await open();
    await ready();
    const idle = (): string[] => [...document.querySelectorAll<HTMLElement>('.merge-dlg .dlg-body > .note:not([role])')].filter((p) => !p.hidden).map((p) => p.textContent!);
    expect([groupBox().checked, hallBox().checked, idle(), pairs(1).length]).toEqual([true, false, [], 3]);
    groupBox().click();
    await until(() => !pairs(1).length);
    await ready();
    expect(idle()).toEqual(['고른 층의 짝 3개는 「이름과 높이가 같은 층 묶기」를 켜야 묶습니다.']);
    groupBox().click();
    await until(() => pairs(2).length);
    await ready();
    expect([idle(), pairs(1).map((p) => p[1]), pairs(2)]).toEqual([[], ['1층 · 0 mm (-150 mm)', '2층 · 3000 mm (-150 mm)', '묶지 않음'], [['Roof · 6300 mm', 'RF · 6150 mm (-150 mm)']]]);
    // 짝지은 층이 든 파일을 담지 않으면 쉬었다가, 다시 담으면 돌아온다
    const take = $<HTMLInputElement>('.merge-list > li:nth-child(2) input[type=checkbox]');
    take.click();
    await ready();
    expect(pairs(2)).toEqual([['1F · 150 mm', '묶지 않음'], ['Roof · 6300 mm', 'RF · 구조.ifc', '고른 것이 든 파일을 담지 않아 묶지 않습니다.']]);
    take.click();
    await ready();
    expect(pairs(2)).toEqual([['Roof · 6300 mm', 'RF · 6150 mm (-150 mm)']]);

    await save();
    expect(chooser(1, '1F').disabled).toBe(false);
    button('합친 파일 열기')!.click();
    await until(() => inner.index && document.querySelector('.over-row') === null && boxes().length === want.length);
    near(boxes(), moved, 0.2);
    // 층마다의 요소(실 포함)와 바닥: 나무, 층 탭, 일람표와 CSV, 층 평면
    const floors: [string, number, number][] = [['1층', 0, 2 + 1 + 1 + 1], ['2층', 3000, 1 + 2], ['RF', 6150, 1 + 1]];
    const { tree, storeys, shift: at } = inner.index;
    const under = (n: number): number => tree.parent.reduce((sum, p, i) => sum + (p === n ? +/w\d/.test(tree.names[i]!) + under(i) : 0), 0);
    expect(storeys.map((s) => [s.name, Math.round(s.elevation * 1000), under(s.node)])).toEqual(floors);
    button('층')!.click();
    await until(() => document.querySelectorAll('.plist.storeys > li').length === 3);
    expect([...document.querySelectorAll('.plist.storeys .plist-name')].map((b) => [...b.querySelectorAll('span')].map((x) => x.textContent))).toEqual([['RF', '6150 mm'], ['2층', '3000 mm'], ['1층', '0 mm']]);
    const table = await app.client.schedule({ filter: { k: 'attr', name: 'Name', op: '~', value: 'w' }, groupBy: [{ storey: true }], columns: [], sum: [] });
    expect(table.rows).toEqual(floors.map(([name, , n]) => [name, n]));
    expect(scheduleCsv(table).trim().split('\r\n').slice(1, 4)).toEqual(floors.map(([name, , n]) => `${name},${n}`));
    for (const [i, [, z]] of [...floors].reverse().entries()) {
      document.querySelectorAll<HTMLButtonElement>('.plist.storeys > li')[i]!.querySelectorAll<HTMLButtonElement>('.chip')[1]!.click();
      expect((view.sections as { offset: number }[]).map((p) => Math.round((p.offset + at[2]) * 1000))).toEqual([z + 1200]);
      expect(view.scene!.meshes.filter((m) => view.shown.get(m.id) !== false).length).toBe(floors[2 - i]![2]);
    }
  });

  it('건물·대지를 묶으면 다시 연 파일의 나무에 건물이 하나이고, 저절로 맞은 짝은 골라 둔 채로 보여 묶지 않음으로 바꿀 수 있다', async () => {
    const plan = (mark: number, name: string, at: [number, number, number], z: number, more: Partial<Spec> = {}): string =>
      make({ mark, lands: [{ name: '대지', spot: [0, 0, 0] }], houses: [{ name, z: 0, spot: at, walls: 1, floors: [wall('1층', z), wall('2층', z + 3000)] }], ...more }).text;
    const { app, inner, boxes, open, save, lay } = await start(plan(0, '본관', [0, 0, 0], 0));
    await lay(new File([plan(1, '본관', [2, 0, 0], 0, { unit: 'm', move: [5000, 100, 0], spin: 30 })], '구조.ifc'), new File([plan(2, 'Building', [500, 0, -200], 200)], '설비.ifc'));
    const want = boxes();
    await open();
    await ready();
    hallBox().click();
    await until(() => pairs(1).length);
    await ready();
    const auto = '이름과 자리가 같아 묶습니다. 같은 것이 아니면 「묶지 않음」을 고르세요.';
    expect([pairs(1), pairs(2)]).toEqual([
      [['IfcSite 대지', '대지 (0 mm)', auto], ['IfcBuilding 본관', '본관 (2 mm)', auto]],
      [['IfcSite 대지', '대지 (0 mm)', auto], ['IfcBuilding Building', '묶지 않음']],
    ]);
    expect([...document.querySelectorAll('.merge-list > li:nth-child(2) summary')].filter((s) => !(s.parentElement as HTMLElement).hidden).map((s) => s.textContent)).toEqual(['건물·대지 직접 짝짓기(고를 수 있는 건물·대지 2개)']);
    // 대지에는 대지만, 건물에는 건물만 고를 수 있다
    expect([...chooser(2, 'IfcBuilding').querySelectorAll('optgroup option')].map((o) => o.textContent)).toEqual(['본관 (538.516 mm)']);
    const lines = (i: number): string[] => listed()[i]!.slice(2) as string[];
    expect(lines(1).filter((t) => t.includes('건물·대지'))).toEqual(['앞 파일의 것에 묶는 건물·대지 2개 · 따로 두는 건물·대지 0개', '건물·대지의 배치가 달라도 요소가 제자리에 있도록 다시 적는 배치 3개']);

    // 저절로 맞은 짝을 풀면 까닭을 말하고, 다시 고르면 사람이 고른 것이다
    await choose(1, 'IfcBuilding', '');
    expect(pairs(1)[1]).toEqual(['IfcBuilding 본관', '묶지 않음']);
    expect(lines(1)).toContain('이름과 자리가 같지만 묶지 않기로 고른 건물·대지 1개(IfcBuilding 본관)');
    // 끄면 묶지 않기로 한 것은 말하지 않는다
    const idle = (): string[] => [...document.querySelectorAll<HTMLElement>('.merge-dlg .dlg-body > .note:not([role])')].filter((p) => !p.hidden).map((p) => p.textContent!);
    await choose(2, 'IfcBuilding', '본관');
    hallBox().click();
    await until(() => !pairs(1).length);
    await ready();
    expect(idle()).toEqual(['고른 건물·대지의 짝 1개는 「이름과 자리가 같은 건물·대지 묶기」를 켜야 묶습니다.']);
    groupBox().click();
    hallBox().click();
    await until(() => pairs(2).length === 2);
    await ready();
    await choose(1, 'IfcBuilding', '본관');
    expect([pairs(1)[1], idle()]).toEqual([['IfcBuilding 본관', '본관 (2 mm)'], []]);
    expect(lines(2)).toEqual([
      '앞 파일의 것에 묶는 건물·대지 2개 · 따로 두는 건물·대지 0개',
      '그 가운데 직접 짝지은 건물·대지 1개',
      '놓인 자리가 다르거나 알 수 없는 것에 묶는 건물·대지 1개(IfcBuilding Building 538.516 mm). 요소는 제자리에 있습니다.',
      '앞 파일의 층에 묶는 층 2개 · 따로 두는 층 0개',
      '건물·대지의 배치가 달라도 요소가 제자리에 있도록 다시 적는 배치 1개',
      '층의 배치가 달라도 요소가 제자리에 있도록 다시 적는 배치 2개',
    ]);

    await save();
    button('합친 파일 열기')!.click();
    await until(() => inner.index && document.querySelector('.over-row') === null && boxes().length === want.length);
    near(boxes(), want, 0.2);
    const { tree, storeys } = inner.index;
    const kids = (n: number): string[] => tree.names.filter((_, i) => tree.parent[i] === n && !/^w\d/.test(tree.names[i]!));
    const main = tree.names.indexOf('본관');
    expect([tree.names.filter((n) => n === '대지').length, tree.names.filter((n) => n === '본관' || n === 'Building').length, kids(main)]).toEqual([1, 1, ['1층', '2층']]);
    // 건물에 바로 담긴 요소 셋과 층마다의 요소 셋
    expect([main, ...storeys.map((s) => s.node)].map((n) => tree.names.filter((x, i) => tree.parent[i] === n && /^w\d/.test(x)).length)).toEqual([3, 3, 3]);
    const table = await app.client.schedule({ filter: { k: 'attr', name: 'Name', op: '~', value: 'w' }, groupBy: [{ storey: true }], columns: [], sum: [] });
    expect(table.rows.map((r) => r.at(-1)).sort()).toEqual([3, 3, 3]);
  });

  it('구조 때문에 묶을 수 없는 층은 고를 수 없고 까닭을 보이며, 함께 옮길 수 없는 짝은 고른 채로 까닭을 보인다', async () => {
    const a = tower(0, [wall('1층', 0, { inner: '중층', sets: [['가', 1]] }), wall('2층', 3000), wall(null, 6000, { said: null, seat: 'none' }), wall('떠도는 층', 0, { off: true })]);
    const b = tower(1, [wall('A', 0), wall('B', 3000, { shape: true, inner: 'C' }), wall('D', 0, { off: true }), wall('E', 100, { odd: true }), wall('F', 200, { sets: [['가', 1], ['나', 2]] })], { bundled: 'whole', tied: true });
    const { inner, open, lay } = await start(a);
    await lay(new File([b], '구조.ifc'));
    await open();
    await ready();
    groupBox().click();
    await until(() => pairs(1).length);
    await ready();
    const stuck: [string, null, string][] = [
      ['B · 3000 mm', null, '층에 형상이 있어 묶을 수 없습니다.'],
      ['C · 4500 mm', null, '층 안의 층이라 묶을 수 없습니다.'],
      ['D · 0 mm', null, '프로젝트에 이어지지 않아 묶을 수 없습니다.'],
      ['E · 100 mm', null, '옮길 수 없는 관계가 있어 묶을 수 없습니다(IfcRelDefinesByType).'],
    ];
    expect(pairs(1)).toEqual([['A · 0 mm', '묶지 않음'], ...stuck, ['F · 200 mm', '묶지 않음']]);
    expect($('.merge-list > li:nth-child(2) details:not([hidden]) summary').textContent).toBe('층 직접 짝짓기(고를 수 있는 층 2개)');
    // 앞 파일의 층도 그렇다. 높이를 모르는 층은 끝에 두되 고를 수 있다
    const options = [...chooser(1, 'F').querySelectorAll('optgroup option')] as HTMLOptionElement[];
    expect(options.map((o) => [o.textContent!.replace(/#\d+/, '#'), o.disabled])).toEqual([
      ['1층 · 0 mm (-200 mm)', false],
      ['2층 · 3000 mm (+2800 mm)', false],
      ['# · ?', false],
      ['중층 · 1500 mm — 층 안의 층', true],
      ['떠도는 층 · 0 mm — 프로젝트에 이어지지 않음', true],
    ]);
    // 두 세트가 한 묶음인데 하나만 앞 층에 있으면 나눌 수 없다
    await choose(1, 'F', '1층');
    expect(pairs(1).at(-1)).toEqual(['F · 200 mm', '1층 · 0 mm (-200 mm)', '함께 옮길 수 없는 관계가 있어 고른 것과 묶지 않습니다(IfcRelDefinesByProperties).']);
    expect(about(1)[0]).toBe('앞 파일의 층에 묶는 층 0개 · 따로 두는 층 6개');
    await choose(1, 'F', '2층');
    expect(pairs(1).at(-1)).toEqual(['F · 200 mm', '2층 · 3000 mm (+2800 mm)']);
    await choose(1, 'F', '');
    expect([pairs(1).at(-1), about(1)[0]]).toEqual([['F · 200 mm', '묶지 않음'], '앞 파일의 층에 묶는 층 0개 · 따로 두는 층 6개']);
    // 짝지은 것이 든 파일을 겹친 파일에서 빼면 짝을 지우고 그렇다고 말한다
    button('닫기', $('.merge-dlg'))!.click();
    await lay(new File([tower(2, [wall('Z', 0)])], '설비.ifc'));
    await open();
    await until(() => pairs(2).length);
    await ready();
    await choose(2, 'Z', 'A');
    button('닫기', $('.merge-dlg'))!.click();
    $<HTMLButtonElement>(`[data-key="off${(inner.overlay.layers[0] as unknown as { k: number }).k}"]`).click();
    await open();
    await ready();
    expect(listed()[1]!.at(-1)).toBe('짝지은 것이 든 파일을 겹친 파일에서 빼서 지운 짝 1개');
    await until(() => pairs(1).length);
    await ready();
    expect(pairs(1)).toEqual([['Z · 0 mm', '묶지 않음']]);
  });

  it('고른 짝은 겹친 파일을 뺐다 다시 겹쳐도, 다른 문서를 열었다 돌아와도 다시 쓴다', async () => {
    const [a, b] = [tower(0, [wall('1층', 0), wall('2층', 3000)]), tower(1, [wall('L1', 0), wall('L2', 3150)])];
    const { app, inner, open, lay } = await start(a);
    const top = (): string => $('.merge-dlg .dlg-body > .merge-memo').textContent!;
    await lay(new File([b], '구조.ifc'));
    await open();
    await ready();
    groupBox().click();
    await until(() => pairs(1).length);
    await ready();
    await choose(1, 'L2', '2층');
    await until(() => localStorage.getItem('opencad-ifc.merge-picks'));
    $('.merge-dlg .dlg-foot button').click();
    const again = async (n: number): Promise<void> => {
      await lay(new File([b], '구조.ifc'));
      await open();
      await until(() => pairs(1).length);
      await ready();
      expect([groupBox().checked, pairs(1)]).toEqual([true, [['L1 · 0 mm', '묶지 않음'], ['L2 · 3150 mm', '2층 · 3000 mm (-150 mm)', '앞에 고른 짝입니다.']]]);
      expect(top()).toMatch(new RegExp(`^앞에 고른 짝 ${n}개를 다시 골라 두었습니다\\.`));
      $('.merge-dlg .dlg-foot button').click();
    };
    $<HTMLButtonElement>(`[data-key="off${(inner.overlay.layers[0] as unknown as { k: number }).k}"]`).click();
    await again(1);
    await app.openFile(new File([file(HOUSE.slice(0, 1))], '다른.ifc'), '다른.ifc');
    expect(inner.overlay.layers.length).toBe(0);
    await app.openFile(new File([a], '건축.ifc'), '건축.ifc');
    await again(1);
  });

  it('합칠 수 없는 파일은 까닭을 보이고 빼며, 고르기를 바꾸면 겹치는 GlobalId를 다시 센다', async () => {
    const a = file(HOUSE.slice(0, 3));
    const { open, save, lay } = await start(a);
    const lost = other(1, file(HOUSE.slice(3, 5), { unit: 'm' }));
    const metre = /#(\d+)=IFCSIUNIT\(\*,\.LENGTHUNIT\.,\$/.exec(lost)![1];
    // 형을 적지 않은 값은 길이인지 알 수 없다
    const vague = append(other(4, file(HOUSE.slice(3, 5), { unit: 'm' })), "#9001=IFCPROPERTYSINGLEVALUE('x',$,3.,$);");
    expect(await lay(new File([lost.replace(`((#${metre},`, '((')], '미터.ifc'), new File([a], '같은.ifc'), new File([a], '또.ifc'), new File([other(3, file(HOUSE.slice(3, 5), { schema: 'IFC2X3' }))], '옛.ifc'), new File([vague], '형.ifc'))).toBe(5);
    await open();
    await ready();
    const same = ['앞 파일과 겹쳐 새로 짓는 GlobalId 7개(대지·건물·층·실 2개)', '요소 3개의 GlobalId가 모두 앞 파일에 있습니다. 같은 파일을 두 번 담는지 확인하세요.'];
    expect(listed().slice(1)).toEqual([
      ['미터.ifc', false, '합칠 수 없는 파일입니다.', '길이의 단위가 다릅니다(mm · m).', '길이의 단위가 미터로 얼마인지 파일에 다 적혀 있지 않아 바꿔 적을 수 없습니다.'],
      ['같은.ifc', true, ...same],
      ['또.ifc', true, ...same],
      ['옛.ifc', false, '합칠 수 없는 파일입니다.', '스키마가 다릅니다(IFC4 · IFC2X3).'],
      ['형.ifc', false, '합칠 수 없는 파일입니다.', '길이의 단위가 다릅니다(mm · m).', '길이로 바꿔 적어야 하는지 가릴 수 없는 곳이 있습니다(IfcPropertySingleValue.NominalValue #9001).'],
    ]);
    const boxes = [...document.querySelectorAll<HTMLInputElement>('.merge-list input')];
    expect(boxes.map((c) => c.disabled)).toEqual([true, true, false, false, true, true]);
    const toggle = async (i: number): Promise<void> => {
      boxes[i]!.click();
      await ready();
    };
    await toggle(2);
    await toggle(3);
    expect([status(), $<HTMLButtonElement>('.merge-dlg button.primary').disabled]).toEqual(['합쳐 저장할 파일이 없습니다.', true]);
    await toggle(3);
    const text = new TextDecoder().decode(await readBytes(await save()));
    expect([text.match(/=IFCWALL\(/g)!.length, text.match(/=IFCPROJECT\(/g)!.length]).toEqual([6, 1]);
  });

  it('고친 첫 파일은 고친 내용까지 담고, 연 문서의 저장 안 한 편집은 그대로 남는다', async () => {
    const { app, inner, open, save, lay } = await start(file(HOUSE.slice(0, 2)));
    await lay(new File([other(1, file(HOUSE.slice(3, 5)))], '구조.ifc'));
    const [id] = await app.client.byGuid(['0000000000000000000020']);
    await (app as unknown as { edit(c: unknown): Promise<unknown> }).edit({ c: 'setAttr', targets: [id], attr: 'Name', value: '고친 벽' });
    await until(() => inner.dirty);
    await open();
    await ready();
    const text = new TextDecoder().decode(await readBytes(await save()));
    expect(text).toContain(`#${id}=IFCWALL('0000000000000000000020',$,'\\X2\\ACE0CE5C\\X0\\ \\X2\\BCBD\\X0\\'`);
    expect(inner.dirty).toBe(true);
  });

  it('겹친 파일이 없으면 메뉴에 없고, 첫 파일에 프로젝트가 없으면 그 까닭을 말하고 저장하지 못한다', async () => {
    const { inner, open, lay } = await start(file(HOUSE.slice(0, 2)).replace(/#\d+=IFCPROJECT\([^;]*;/, ''));
    inner.btn.more.click();
    expect([...document.querySelectorAll('.menu-label')].map((m) => m.textContent)).not.toContain('겹친 파일과 합쳐 IFC로 저장');
    inner.btn.more.click();
    await lay(new File([file(HOUSE.slice(3, 5))], '구조.ifc'));
    await open();
    await ready();
    expect(listed()[0]).toEqual(['건축.ifc', true, '처음 연 파일', '프로젝트(IfcProject)가 없습니다.']);
    expect($<HTMLButtonElement>('.merge-dlg button.primary').disabled).toBe(true);
  });

  it.each(['en', 'de', 'ja', 'zh-CN'])('창의 글이 모두 그 언어로 보인다: %s', async (lang) => {
    const { inner, lay } = await start(file(HOUSE.slice(0, 2), { map: [1, 2, 3] }).replace(/벽|층/g, 'x'), `/${lang}/`);
    document.querySelectorAll('.toast').forEach((t) => t.remove());
    const latin = (t: string): string => t.replace(/벽|층/g, 'x');
    const metres = (k: number): string => latin(other(k, file(HOUSE.slice(3, k === 3 ? 4 : 5), { unit: 'm' })));
    await lay(new File([latin(file(HOUSE.slice(0, 2), { map: [1, 2, 3] }))], 'a.ifc'), new File([append(metres(1), "#9001=IFCPROPERTYSINGLEVALUE('x',$,IFCMASSDENSITYMEASURE(1.),$);\n#9002=IFCPROPERTYSINGLEVALUE('x',$,IFCREAL(3.),$);").replace("(''),(''),'','',''", "('Hong'),(''),'','CAD',''")], 'b.ifc'), new File([metres(2).replace(/(IFCUNITASSIGNMENT\(\()#\d+,/, '$1')], 'c.ifc'), new File([append(metres(3), "#9001=IFCPROPERTYSINGLEVALUE('x',$,3.,$);")], 'd.ifc'));
    inner.overlay.move(inner.overlay.layers[0], { move: [1, 0, 0], turn: 0, origin: false });
    $<HTMLButtonElement>('[data-key="merge"]').click();
    await until(() => $('.merge-dlg'));
    // 옮긴 파일의 다섯 줄(자리·배치·GlobalId·같은 파일·지도), 바꿔 적는 파일의 네 줄, 합칠 수 없는 두 파일의 세 줄씩
    await until(() => document.querySelectorAll('.merge-list .note').length === 16);
    const shown = (): string => $('.merge-dlg').textContent!.replaceAll('건축.ifc', '');
    await until(() => !/[가-힣]/.test(shown()));
    expect(shown().length).toBeGreaterThan(300);
    // 하나뿐인 요소는 단수로 적는다
    expect([...document.querySelectorAll('.merge-list .count')].at(-1)!.textContent).toBe({ en: '1 element', de: '1 Element', ja: '要素 1 件', 'zh-CN': '1 个构件' }[lang]);
    groupBox().click();
    // 첫 파일과 같은 a.ifc는 두 층을 묶고, m로 적은 b.ifc도 그렇다
    await until(() => document.querySelectorAll('.merge-list .note').length === 18);
    await until(() => !/[가-힣]/.test(shown()));
    $('.merge-dlg button.primary').click();
    await until(() => saves.length && document.querySelector('.merge-dlg .mini'));
    await until(() => !/[가-힣]/.test(shown()));
    expect($('.over .hint').textContent).not.toMatch(/[가-힣]/);
  });

  it.each(['en', 'de', 'ja', 'zh-CN'])('층 직접 짝짓기의 글이 모두 그 언어로 보인다: %s', async (lang) => {
    const latin = (t: string): string => t.replace(/[가-힣]+/g, 'x');
    const a = latin(tower(0, [], { houses: [{ name: 'H', z: 0, floors: [wall('1', 0, { inner: '1a', sets: [['s', 1]] }), wall('2', 3000), wall('off', 0, { off: true })] }, { name: null, z: 0, floors: [wall('bare', 9000)] }] }));
    // 높이를 싣던 층이 묶이면 남는 층은 적힌 높이로 읽힌다
    const b = latin(tower(1, [wall('A', 0, { said: 500 }), wall('B', 3000), wall('S', 0, { shape: true }), wall('L', 0, { odd: true }), wall('O', 0, { off: true }), wall('F', 0, { sets: [['s', 1], ['t', 2]] })], { bundled: 'whole' }));
    const c = latin(tower(2, [wall('Z', 100), wall('Y', 200), wall('X', 0, { inner: 'Xa' })]));
    const { inner, lay } = await start(a, `/${lang}/`);
    document.querySelectorAll('.toast').forEach((t) => t.remove());
    await lay(new File([b], 'b.ifc'), new File([c], 'c.ifc'));
    const shown = (): string => $('.merge-dlg').textContent!.replaceAll('건축.ifc', '');
    $<HTMLButtonElement>('[data-key="merge"]').click();
    await until(() => $('.merge-dlg'));
    const settled = (): Promise<unknown> => until(() => !$<HTMLButtonElement>('.merge-dlg button.primary').disabled && !/[가-힣]/.test(shown()));
    await settled();
    groupBox().click();
    await until(() => pairs(2).length);
    await settled();
    const pick = async (i: number, floor: string, to: string): Promise<void> => {
      const select = chooser(i, floor);
      select.value = [...select.options].find((o) => o.textContent!.startsWith(to))!.value;
      select.dispatchEvent(new Event('change'));
      await settled();
    };
    await pick(1, 'B', 'bare');
    await pick(1, 'F', '1 ');
    await pick(2, 'Z', 'A ');
    await pick(2, 'Y', 'S ');
    expect(shown()).toContain('IfcRelDefinesByProperties');
    expect(document.querySelectorAll('.merge-picks li .note:not([hidden])').length).toBe(5);
    $<HTMLInputElement>('.merge-list > li:nth-child(2) input[type=checkbox]').click();
    await until(() => document.querySelectorAll('.merge-list > li:nth-child(3) .merge-picks li .note:not([hidden])').length === 3);
    await settled();
    groupBox().click();
    await settled();
    expect(document.querySelectorAll('.merge-dlg .dlg-body > .note:not([role]):not([hidden])').length).toBe(1);
    $<HTMLButtonElement>('.merge-dlg .dlg-x').click();
    $<HTMLButtonElement>(`[data-key="off${(inner.overlay.layers[0] as unknown as { k: number }).k}"]`).click();
    $<HTMLButtonElement>('[data-key="merge"]').click();
    await until(() => $('.merge-dlg'));
    await settled();
    expect(document.querySelectorAll('.merge-list > li:last-child > .note').length).toBe(1);
  });

  it.each(['en', 'de', 'ja', 'zh-CN'])('건물·대지 짝짓기의 글이 모두 그 언어로 보인다: %s', async (lang) => {
    const hall = (name: string, x: number, more: Partial<House> = {}): House => ({ name, z: 0, spot: [x, 0, 0], floors: [], ...more });
    const at = { spot: [0, 0, 0] as [number, number, number] };
    const a = make({ mark: 0, lands: [{ name: 'S', ...at, geo: [100, 200] }, { name: 'N', ...at }, { name: 'T', ...at }], houses: [hall('H', 0, { sets: [['s', 1]], floors: [wall('1', 0)] }), hall('W', 0), hall('W', 0), hall('P', 0, { land: null }), hall('In', 0, { inside: 0 }), hall('Off', 0, { off: true }), hall('K', 0, { kind: 'COMPLEX' }), hall('Far', 0), hall('Y', 0), hall('Lk', 0), hall('Br', 0), hall('Z', 0, { land: 2 })] }).text;
    const b = make({
      mark: 1,
      lands: [{ name: 'S', ...at, geo: [300, 200] }, { name: 'N', ...at, shape: true }, { name: 'New', ...at }, { name: 'T', ...at }],
      // 이름이 다름 · 여럿 · 이름이 다름 · 안의 것 · 이어지지 않음 · 종류 · 자리 · 옮길 수 없는 관계 · 이름 없음 · 배치 없음 · 대지 이름이 다름 · 묶인 대지의 것과 이름이 같음
      houses: [hall('H2', 0, { spot: [9000, 0, 50], sets: [['s', 2]], note: 'x', land: 2, floors: [wall('A', 200)] }), hall('W', 0), hall('P2', 0), hall('In2', 0, { inside: 0 }), hall('Off', 0, { off: true }), hall('K', 0), hall('Far', 70), hall('Lk', 0, { odd: true }), hall('', 0), hall('Br', 0, { bare: true }), hall('Y', 0, { land: 1 }), hall('Z', 0, { land: 2 })],
    }).text;
    const { lay } = await start(a, `/${lang}/`);
    document.querySelectorAll('.toast').forEach((t) => t.remove());
    await lay(new File([b], 'b.ifc'));
    const shown = (): string => $('.merge-dlg').textContent!.replaceAll('건축.ifc', '');
    $<HTMLButtonElement>('[data-key="merge"]').click();
    await until(() => $('.merge-dlg'));
    const settled = (): Promise<unknown> => until(() => !$<HTMLButtonElement>('.merge-dlg button.primary').disabled && !/[가-힣]/.test(shown()));
    await settled();
    const lines = (): number => document.querySelectorAll('.merge-list > li:last-child > div > .note').length;
    hallBox().click();
    await until(() => pairs(1).length);
    await settled();
    // 고를 수 없는 넷(형상·안의 것·이어지지 않음·옮길 수 없음)
    // 묶는 수, 대지 이름이 다른 것, 빈 대지, 따로 두는 까닭 열 가지
    expect([lines(), pairs(1).filter((p) => p[1] === null).length]).toEqual([13, 4]);
    const pick = async (name: string, to: string): Promise<void> => {
      const select = chooser(1, name);
      select.value = to && [...select.options].find((o) => o.textContent!.startsWith(to) && !o.disabled)!.value;
      select.dispatchEvent(new Event('change'));
      await settled();
    };
    await pick('IfcBuilding H2', 'S · H');
    await pick('IfcBuilding P2', 'P');
    await pick('IfcSite T', '');
    // 직접 짝지은 수, 자리, 대지에 들지 않음, 세트, 빼는 속성, 다시 적는 배치와 층 높이가 더해지고, 「대지가 달라」가 「묶지 않기로」로 바뀐다
    expect(lines()).toBe(20);
    hallBox().click();
    await until(() => !pairs(1).length);
    await settled();
    expect(document.querySelectorAll('.merge-dlg .dlg-body > .note:not([role]):not([hidden])').length).toBe(1);
  });
});
