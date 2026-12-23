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
import { zipStored } from '../../src/ifc/write/zip';
import { until } from './fakes';
import { asViewer, client, file, HOUSE, range, Seen3d, type Opts, type Part } from './house';

type Inner = { index: ModelIndexData; dirty: boolean; btn: { more: HTMLButtonElement }; overlay: { layers: { client: ModelClient; name: string }[]; move(l: unknown, p: unknown): void } };
const $ = <T extends HTMLElement>(q: string): T => document.querySelector<T>(q)!;
const button = (text: string, at: ParentNode = document): HTMLButtonElement | undefined => [...at.querySelectorAll('button')].find((b) => b.textContent === text);
const status = (): string => $('.merge-dlg [role=status]').textContent!;
/** 창의 줄마다: 이름, 담는지, 적힌 글들 */
const listed = (): [string, boolean, ...string[]][] => [...document.querySelectorAll('.merge-list > li')].map((li) => [li.querySelector('label > span')!.textContent!, li.querySelector('input')!.checked, ...[...li.querySelectorAll('.note')].map((p) => p.textContent!)]);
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
      ['구조.ifc', true, '돌리고 옮김: 30° · X 12500 mm · Y -3000 mm · Z 1250 mm', '지금 자리로 옮겨 적는 배치 2개'],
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

  it('합칠 수 없는 파일은 까닭을 보이고 빼며, 고르기를 바꾸면 겹치는 GlobalId를 다시 센다', async () => {
    const a = file(HOUSE.slice(0, 3));
    const { open, save, lay } = await start(a);
    const more: Opts = { unit: 'm' };
    expect(await lay(new File([other(1, file(HOUSE.slice(3, 5), more))], '미터.ifc'), new File([a], '같은.ifc'), new File([a], '또.ifc'), new File([other(3, file(HOUSE.slice(3, 5), { schema: 'IFC2X3' }))], '옛.ifc'))).toBe(4);
    await open();
    await ready();
    const same = ['앞 파일과 겹쳐 새로 짓는 GlobalId 7개(대지·건물·층·실 2개)', '요소 3개의 GlobalId가 모두 앞 파일에 있습니다. 같은 파일을 두 번 담는지 확인하세요.'];
    expect(listed().slice(1)).toEqual([
      ['미터.ifc', false, '합칠 수 없는 파일입니다.', '길이의 단위가 다릅니다(mm · m).'],
      ['같은.ifc', true, ...same],
      ['또.ifc', true, ...same],
      ['옛.ifc', false, '합칠 수 없는 파일입니다.', '스키마가 다릅니다(IFC4 · IFC2X3).'],
    ]);
    const boxes = [...document.querySelectorAll<HTMLInputElement>('.merge-list input')];
    expect(boxes.map((c) => c.disabled)).toEqual([true, true, false, false, true]);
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
    await lay(new File([latin(file(HOUSE.slice(0, 2), { map: [1, 2, 3] }))], 'a.ifc'), new File([latin(other(1, file(HOUSE.slice(3, 5), { unit: 'm' })))], 'b.ifc'));
    inner.overlay.move(inner.overlay.layers[0], { move: [1, 0, 0], turn: 0, origin: false });
    $<HTMLButtonElement>('[data-key="merge"]').click();
    await until(() => $('.merge-dlg'));
    // 옮긴 파일의 다섯 줄(자리·배치·GlobalId·같은 파일·지도)과 단위가 다른 파일의 두 줄까지
    await until(() => document.querySelectorAll('.merge-list .note').length === 8);
    const shown = (): string => $('.merge-dlg').textContent!.replaceAll('건축.ifc', '');
    await until(() => !/[가-힣]/.test(shown()));
    expect(shown().length).toBeGreaterThan(300);
    $('.merge-dlg button.primary').click();
    await until(() => saves.length && document.querySelector('.merge-dlg .mini'));
    await until(() => !/[가-힣]/.test(shown()));
    expect($('.over .hint').textContent).not.toMatch(/[가-힣]/);
  });
});
