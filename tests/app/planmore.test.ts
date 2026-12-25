// @vitest-environment jsdom
/**
 * 화면에서 켜는 천장 설비와 방 안 치수(78차), 덕트의 크기와 높이(79차): 문서 메뉴의 「DXF에 방 안 치수 넣기」·「DXF에 천장 설비 그리기」·「DXF에 덕트·배관 크기와 높이 넣기」와 PDF 창의 세 칸. 진짜 모델 워커로 손으로 적은 집을 열고 저장한 파일을 다시 읽는다.
 * 재는 셈은 roomdims.test.ts와 ducttags.test.ts, 겉선은 ceiling.test.ts
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CEILING_HINT, IfcApp, INSIDE_HINT, readBytes, TAGS_HINT } from '../../src/app/app';
import { CEILING_TIP, PLAN_DXF_EMPTY } from '../../src/app/dxf';
import { closeMenu } from '../../src/app/menu';
import { until } from './fakes';
import { asViewer, client, file, Seen3d, type Part } from './house';
import { isText, readPdf, type PdfPath } from './pdfread';

const DUCT: Part = { g: 6, cls: 'IFCDUCTSEGMENT', at: [1000, 2000, 2500], size: [5000, 400, 300] };
const HOUSE: Part[] = [
  { g: 1, size: [8000, 200, 3000] },
  { g: 2, at: [0, 5800, 0], size: [8000, 200, 3000] },
  { g: 3, at: [0, 200, 0], size: [200, 5600, 3000] },
  { g: 4, at: [7800, 200, 0], size: [200, 5600, 3000] },
  { g: 5, name: '101', cls: 'IFCSPACE', at: [200, 200, 0], size: [7600, 5600, 2800], tail: `'거실',.ELEMENT.,.INTERNAL.,$` },
  DUCT,
  { g: 7, cls: 'IFCLIGHTFIXTURE', at: [2000, 2100, 2300], size: [600, 200, 80] },
];
let saves: { name: string; blob: Blob }[] = [];
let app: IfcApp;
beforeEach(() => {
  saves = [];
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.stubGlobal('showSaveFilePicker', async (o: { suggestedName: string }) => ({ name: o.suggestedName, createWritable: async () => ({ write: async (blob: Blob) => void saves.push({ name: o.suggestedName, blob }), close: async () => undefined }) }));
});
afterEach(() => {
  app.closeToStart();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

const item = (label: string): HTMLButtonElement => {
  closeMenu();
  document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  return [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === label)!;
};
const toasts = (): string[] => [...document.querySelectorAll('.toast-text')].map((t) => t.textContent!);
const text = async (): Promise<string> => new TextDecoder().decode(await readBytes(saves.at(-1)!.blob));
/** 도형이 놓인 도면층들 */
const layers = (dxf: string): string[] => [...new Set([...dxf.slice(dxf.indexOf('ENTITIES')).matchAll(/\r\n +8\r\n([^\r]+)/g)].map((m) => m[1]!))].filter((l) => /DIMS|CLNG/.test(l)).sort();
const save = async (): Promise<string> => {
  const n = saves.length;
  await app.savePlanDxf();
  expect(saves).toHaveLength(n + 1);
  return text();
};

it('두 항목은 꺼져 있고, 켜면 그것만 더해지고, 끄면 처음과 바이트까지 같다. PDF 창에서도 고르고, 설비만 든 파일에서는 켜 보라고 말한다', async () => {
  document.body.innerHTML = '<div id="app"></div>';
  const view = new Seen3d();
  app = new IfcApp(document.querySelector<HTMLElement>('#app')!, { client: client(), otherClient: client, viewer: () => asViewer(view) });
  app.mount();
  const open = async (parts: Part[], name: string): Promise<void> => {
    expect(await app.openFile(new File([file(parts)], name), name)).toBe(true);
    await until(() => view.ready);
    const row = [...document.querySelectorAll('.plist.storeys .plist-row')].find((x) => x.textContent!.includes('1층'))!;
    [...row.querySelectorAll<HTMLButtonElement>('.chip')].find((b) => b.textContent === '평면')!.click();
  };
  await open(HOUSE, '집.ifc');
  const plain = await save();
  expect([layers(plain), toasts().join().includes('설비'), toasts().join().includes('안쪽')]).toEqual([[], false, false]);

  const [inside, ceiling] = ['DXF에 방 안 치수 넣기', 'DXF에 천장 설비 그리기'];
  expect([inside, ceiling].map((l) => { const b = item(l); return [b.getAttribute('role'), b.getAttribute('aria-checked'), b.title]; })).toEqual([['menuitemcheckbox', 'false', INSIDE_HINT], ['menuitemcheckbox', 'false', CEILING_HINT]]);
  item(inside).click();
  const roomy = await save();
  expect([layers(roomy), toasts().at(-1)]).toEqual([['IfcSpace-DIMS'], '방 1개에 안쪽 치수 2개를 넣었습니다. 도면에 그린 벽면 사이를 잰 값입니다.']);
  expect([...roomy.matchAll(/\r\n +1\r\n(\d{4})\r\n/g)].map((m) => m[1]).sort()).toEqual(['5600', '7600']);
  item(inside).click();
  item(ceiling).click();
  expect([layers(await save()), toasts().at(-1)]).toEqual([['IfcDuctSegment-CLNG', 'IfcLightFixture-CLNG-HIDN'], '절단 높이 위의 설비 2개를 위에서 본 모양으로 그렸습니다. 다른 설비에 가려진 데는 파선입니다.']);
  item(ceiling).click();
  expect(await save()).toBe(plain);
  // 크기와 높이를 켜면 천장 설비도 켜지고, 천장 설비를 끄면 함께 꺼진다
  const tags = 'DXF에 덕트·배관 크기와 높이 넣기';
  const on = (): (string | null)[] => [ceiling, tags].map((l) => item(l).getAttribute('aria-checked'));
  expect([item(tags).title, on()]).toEqual([TAGS_HINT, ['false', 'false']]);
  item(tags).click();
  // 열어 둔 메뉴에서도 두 표시가 함께 바뀐다
  const now = [...document.querySelectorAll('.menu [aria-checked=true]')].map((b) => b.textContent);
  expect([now, on()]).toEqual([[`✓${ceiling}`, `✓${tags}`], ['true', 'true']]);
  const sized = await save();
  expect(layers(sized)).toEqual(['IfcDistributionElement-DIMS', 'IfcDuctSegment-CLNG', 'IfcDuctSegment-DIMS', 'IfcLightFixture-CLNG-HIDN']);
  expect(sized).toContain('\r\n400\\U+00D7300 +2500\r\n');
  expect(toasts().at(-1)).toBe('곧은 덕트와 배관 1곳에 크기와 높이를 적었습니다. 형상의 바깥을 잰 값이고, 높이는 이 층의 바닥에서 밑면까지입니다.');
  item(ceiling).click();
  expect([on(), await save()]).toEqual([['false', 'false'], plain]);

  // PDF 창의 두 칸도 처음에는 꺼져 있다
  item('층 평면 PDF로 저장').click();
  const box = (label: string): HTMLInputElement => [...document.querySelectorAll<HTMLElement>('.sheet-dlg .checks label')].find((l) => l.textContent === label)!.querySelector('input')!;
  const primary = (): HTMLButtonElement | null => document.querySelector('.sheet-dlg button.primary');
  await until(() => primary() && !primary()!.disabled);
  expect([...document.querySelectorAll<HTMLInputElement>('.sheet-dlg .checks input')].map((x) => x.checked)).toEqual([true, false, false, false, false]);
  box('방 안 치수 넣기').click();
  box('덕트·배관 크기와 높이 넣기').click();
  expect(box('천장 설비 그리기').checked).toBe(true);
  await until(() => !primary()!.disabled);
  expect(document.querySelector('.sheet-dlg .told')!.textContent).toMatch(/절단 높이 위의 설비 2개를.*방 1개에 안쪽 치수 2개를.*곧은 덕트와 배관 1곳에/);
  primary()!.click();
  await until(() => !document.querySelector('.sheet-dlg'));
  const { marks } = readPdf(await text());
  expect(marks.filter(isText).map((t) => t.text)).toEqual(expect.arrayContaining(['7600', '5600', '8000', '400×300 +2500']));
  // 덕트의 네모는 0.18의 검은 실선, 그 밑의 전등은 0.13의 검은 파선
  const strokes = (width: number, dash: number): number => marks.filter((m): m is PdfPath => !isText(m) && !m.fill && !m.clip && Math.abs(m.width - width) < 1e-6 && m.dash.length === dash && m.gray === 0).length;
  expect([strokes(0.18, 0), strokes(0.13, 2)]).toEqual([1, 1]);

  // 설비만 든 파일
  await open([DUCT], '설비.ifc');
  await app.savePlanDxf();
  await until(() => toasts().includes(CEILING_TIP));
  expect(toasts().slice(-2)).toEqual([PLAN_DXF_EMPTY, CEILING_TIP]);
  item(ceiling).click();
  expect(layers(await save())).toEqual(['IfcDuctSegment-CLNG']);
});
