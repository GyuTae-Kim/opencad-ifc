// @vitest-environment jsdom
/**
 * 문서 메뉴의 「층 평면 PDF로 저장」·「단면 PDF로 저장」과 그 창(75차 — sheetdlg.ts). 진짜 모델 워커로 손으로 적은 집을 열고, 창에서 고른 대로 저장된 PDF를 읽개(pdfread.ts)로 다시 읽는다.
 * 종이에 놓는 셈은 sheet.test.ts
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../site/i18n.mjs';
import { IfcApp, readBytes, SHEET_HINT } from '../../src/app/app';
import { installLocalization } from '../../src/app/i18n';
import { closeMenu } from '../../src/app/menu';
import { northOf, titleOf } from '../../src/app/sheetdlg';
import { until } from './fakes';
import { asViewer, client, file, Seen3d, type Opts, type Part } from './house';
import { isText, readPdf, type Pdf } from './pdfread';

const HOUSE: Part[] = [
  { g: 1, name: '남', size: [8000, 200, 3000], material: '콘크리트' },
  { g: 2, name: '북', at: [0, 5800, 0], size: [8000, 200, 3000] },
  { g: 3, name: '서', at: [0, 200, 0], size: [200, 5600, 3000] },
  { g: 4, name: '동', at: [7800, 200, 0], size: [200, 5600, 3000] },
  { g: 5, name: '101', cls: 'IFCSPACE', at: [200, 200, 0], size: [7600, 5600, 2800], tail: `'거실',.ELEMENT.,.INTERNAL.,$` },
];
let saves: { name: string; blob: Blob }[] = [];
let undo: (() => void) | undefined;
/** 저장할 곳을 고르는 창을 닫는다 */
let refuse = false;
const apps: IfcApp[] = [];

/** 한 글자에 네모 하나를 그리는 캔버스 */
const canvas = (): void => {
  let ink: [number, number, number] | null = null;
  const c = { font: '', textBaseline: '', measureText: (s: string) => ({ width: 48 * s.length, actualBoundingBoxAscent: 45 }), fillText: (s: string, x: number, y: number) => void (ink = [x, y, 48 * s.length]) };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    return { ...c, getImageData: () => {
      const data = new Uint8ClampedArray(this.width * this.height * 4);
      if (ink) for (let y = ink[1] - 45; y < ink[1]; y++) for (let x = ink[0] + 3; x < ink[0] + ink[2] - 3; x++) data[(y * this.width + x) * 4 + 3] = 255;
      return { data, width: this.width, height: this.height };
    } } as never;
  } as never);
};
beforeEach(() => {
  [saves, refuse] = [[], false];
  canvas();
  vi.stubGlobal('showSaveFilePicker', async (o: { suggestedName: string }) => {
    if (refuse) throw Object.assign(new Error('closed'), { name: 'AbortError' });
    return { name: o.suggestedName, createWritable: async () => ({ write: async (blob: Blob) => void saves.push({ name: o.suggestedName, blob }), close: async () => undefined }) };
  });
});
afterEach(() => {
  for (const app of apps.splice(0)) app.closeToStart();
  undo?.();
  undo = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
  localStorage.clear();
});

const $ = <T extends HTMLElement = HTMLElement>(q: string): T => document.querySelector<T>(q)!;
const dlg = (): HTMLDialogElement | null => document.querySelector('.sheet-dlg');
const told = (): string => $('.sheet-dlg .told').textContent!;
const primary = (): HTMLButtonElement => $<HTMLButtonElement>('.sheet-dlg button.primary');
const toasts = (): string[] => [...document.querySelectorAll('.toast-text')].map((t) => t.textContent!);
/** 용지 · 방향 · 축척 */
const choose = (i: number, value: string): void => {
  const el = document.querySelectorAll<HTMLSelectElement>('.sheet-dlg select')[i]!;
  el.value = value;
  el.dispatchEvent(new Event('change'));
};
const chosen = (): string[] => [...document.querySelectorAll<HTMLSelectElement>('.sheet-dlg select')].map((x) => x.value);
const check = (i: number): void => document.querySelectorAll<HTMLInputElement>('.sheet-dlg .checks input')[i]!.click();
const item = (label: string): HTMLButtonElement => {
  closeMenu();
  $('button[aria-haspopup="menu"][aria-label="문서 메뉴"], button[aria-label="문서 메뉴"], button[aria-label="Document menu"]').click();
  return [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === label)!;
};
const ready = (): Promise<void> => until(() => dlg() && !/만드는 중|Making/.test(told()));

async function start({ opts = {}, path = '/', parts = HOUSE }: { opts?: Opts; path?: string; parts?: Part[] } = {}): Promise<{ app: IfcApp; view: Seen3d; plan: () => void }> {
  history.replaceState(null, '', path);
  document.body.innerHTML = '<div id="app"></div>';
  const view = new Seen3d();
  const root = $('#app');
  const app = new IfcApp(root, { client: client(), viewer: () => asViewer(view) });
  app.mount();
  apps.push(app);
  if (path !== '/') undo = await installLocalization(root);
  await expect(app.openFile(new File([file(parts, opts)], '집.ifc'), '집.ifc')).resolves.toBe(true);
  await until(() => view.ready);
  return { app, view, plan: () => [...[...document.querySelectorAll('.plist.storeys .plist-row')].find((r) => r.textContent!.includes('1층'))!.querySelectorAll<HTMLButtonElement>('.chip')].find((b) => /^(평면|Plan)$/.test(b.textContent!))!.click() };
}
const last = async (): Promise<Pdf> => readPdf(new TextDecoder().decode(await readBytes(saves.at(-1)!.blob)));
const words = (p: Pdf): string[] => p.marks.filter(isText).map((t) => t.text);

describe('PDF로 저장하는 창', () => {
  it('층 평면을 켰을 때만 열리고, 고른 용지와 축척으로 저장한다. 다시 열면 지난번에 고른 대로다', async () => {
    const { app, plan } = await start({ opts: { north: [0, 1] } });
    expect([item('층 평면 PDF로 저장').disabled, item('단면 PDF로 저장').disabled, item('층 평면 PDF로 저장').title]).toEqual([true, true, SHEET_HINT]);
    plan();
    item('층 평면 PDF로 저장').click();
    await ready();
    // 1:30이면 치수까지 284 × 217 mm로 A3의 자리(394 × 254)에 들고, 1:20이면 벽만으로 400 mm다
    expect([chosen(), told(), primary().disabled]).toEqual([['A3', '', '0'], expect.stringMatching(/^A3 가로 · 1:30 도면의 크기\(종이 mm\): 284 × 217/), false]);
    choose(2, '20');
    expect([primary().disabled, told()]).toEqual([true, '고른 축척으로는 이 용지에 들어가지 않습니다.이 용지에 들어가는 가장 큰 축척: 1:30이 축척으로 들어가는 용지: A2 가로']);
    choose(0, 'A4');
    choose(1, 'tall');
    choose(2, '100');
    expect(told()).toContain('A4 세로 · 1:100');
    refuse = true;
    primary().click();
    await until(() => !primary().disabled);
    expect([saves.length, !!dlg()]).toEqual([0, true]);
    refuse = false;
    primary().click();
    await until(() => !dlg());
    expect([saves.map((s) => s.name), saves[0]!.blob.type]).toEqual([[expect.stringMatching(/^집-.+-plan\.pdf$/)], 'application/pdf']);
    const p = await last();
    expect([Math.round(p.w), Math.round(p.h)]).toEqual([210, 297]);
    expect(words(p)).toEqual(expect.arrayContaining(['N', '집.ifc', '1:100', 'A4', '101', '거실', '8000', '6000']));
    await until(() => toasts().some((t) => t === 'PDF를 저장했습니다(A4 세로, 1:100).'));
    // 치수를 끄면 벽의 치수가 없다
    item('층 평면 PDF로 저장').click();
    await ready();
    expect(chosen()).toEqual(['A4', 'tall', '100']);
    check(0);
    primary().click();
    await until(() => saves.length > 1);
    expect(words(await last()).filter((t) => /^\d{4}$/.test(t))).toEqual([]);
    app.closeToStart();
  });

  it('켜를 나누면 재질의 이름이 도면 아래에 있고, 다른 언어의 화면에서는 표제란도 그 언어다', async () => {
    const { plan } = await start({ path: '/en/' });
    plan();
    // 메뉴의 글은 번역층이 바꾼다
    item('');
    const label = (): HTMLButtonElement | undefined => [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.textContent === 'Save storey plan as PDF');
    await until(label);
    label()!.click();
    await ready();
    check(1);
    await ready();
    await until(() => dlg()!.querySelector('.field span')!.textContent === 'Paper');
    primary().click();
    await until(() => saves.length);
    const all = words(await last());
    expect(all).toEqual(expect.arrayContaining(['File', 'Drawing', 'Scale', 'Paper', 'Date', 'Dimensions in', '콘크리트']));
    expect(all.filter((t) => /[가-힣]/.test(t) && !/^(집|콘크리트|거실|.*층)/.test(t.replace('Storey plan · ', '')))).toEqual([]);
  });

  it('도면을 만드는 동안 문서를 닫으면 창도 닫히고, 그릴 것이 없으면 저장하지 못한다', async () => {
    const { app, plan } = await start();
    plan();
    // 문 열림과 방의 이름을 묻는 답을 붙잡아 둔다
    let go: () => void = () => undefined;
    const ask = app.client.planSymbols.bind(app.client);
    vi.spyOn(app.client, 'planSymbols').mockImplementation(async (ids) => (await new Promise<void>((r) => (go = r)), ask(ids)));
    item('층 평면 PDF로 저장').click();
    await until(() => dlg());
    expect([told(), primary().disabled]).toEqual(['도면을 만드는 중입니다. 큰 모형은 시간이 걸립니다.', true]);
    app.closeToStart();
    go();
    await until(() => !dlg());
    expect(saves).toEqual([]);

    const again = await start();
    again.plan();
    again.app.select([...(await again.app.client.byGuid([1, 2, 3, 4].map((g) => String(g).padStart(22, '0'))))]);
    again.app.hideSelected();
    item('층 평면 PDF로 저장').click();
    await ready();
    expect([told(), primary().disabled]).toEqual(['그릴 형상이 없습니다. 숨긴 요소와 단면의 자리를 확인해 주세요.', true]);
  });
});

describe('표제란에 적을 것', () => {
  it('도면의 이름은 종류 · 층 · 자리 · 돌린 각이고, 방위는 파일에 적힌 북쪽을 도면의 틀로 옮긴 것이다', () => {
    expect([titleOf({ what: '층 평면', storey: '지하 1층', turn: '17.3' }, 'mm'), titleOf({ what: '섹션 박스', face: 'Y 최소 면(앞)', at: '-1.2' }, 'm')]).toEqual(['층 평면 · 지하 1층 · 17.3°', '섹션 박스 · Y 최소 면(앞) · -1.2 m']);
    const unit = { name: 'mm', toMetre: 0.001 };
    const cut = { z: 0, shift: [0, 0, 0], toMetre: 0.001 };
    const at = (v?: [number, number]): string => (v ? v.map((x) => (x + 0).toFixed(3)).join() : '없음');
    // 진북이 +Y에서 시계 반대로 30° 돌았으면 왼쪽 위다. 도면을 30° 돌리면 바로 위
    const [c, s] = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)];
    const frame = [[c, s, 0], [-s, c, 0], [0, 0, 1]];
    expect([at(northOf({ lengthUnit: unit, north: 30 }, cut)), at(northOf({ lengthUnit: unit, north: 30 }, { ...cut, frame })), at(northOf({ lengthUnit: unit, north: 0 }, cut))]).toEqual(['-0.500,0.866', '0.000,1.000', '0.000,1.000']);
    // 지도 변환이 앞선다. 적혀 있지 않거나 세로로 자른 도면이면 그리지 않는다
    const map = { unit: 'm', toMetre: 1, digits: 3, rows: [[0, -1, 0, 0], [1, 0, 0, 0], [0, 0, 1, 0]] as never };
    expect([at(northOf({ lengthUnit: unit, north: 30, map }, cut)), at(northOf({ lengthUnit: unit }, cut)), at(northOf({ lengthUnit: unit, north: 30 }, { ...cut, axis: 0 }))]).toEqual(['1.000,0.000', '없음', '없음']);
  });
});
