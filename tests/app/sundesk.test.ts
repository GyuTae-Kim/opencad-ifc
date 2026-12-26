// @vitest-environment jsdom
/** 해와 그늘의 창과 3D의 막대(112차 — sundlg.ts · sunbar.ts): 문서 메뉴에서 열어 모르는 것을 넣고, 날과 옆 건물을 바꾸고, CSV로 뽑고, 3D에서 시각마다 본다. 셈은 sunlight.test.ts. 인수인계 장부의 창에서 점검한 기록을 적고 주고받는 것도 여기서 본다(assetpad.ts — 셈은 upkeep.test.ts) */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { IfcApp, readBytes } from '../../src/app/app';
import { closeMenu } from '../../src/app/menu';
import { assetIfc, type Block } from './assethouse';
import { until } from './fakes';
import { asViewer, client, Seen3d, utf8 } from './house';

let app: IfcApp;
const view = new Seen3d();
const saves: { name: string; blob: Blob }[] = [];
const box = (...b: number[]): Block => b as unknown as Block;
beforeAll(async () => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 27, 9) });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.stubGlobal('showSaveFilePicker', async (o: { suggestedName: string }) => ({ name: o.suggestedName, createWritable: async () => ({ write: async (blob: Blob) => void saves.push({ name: o.suggestedName, blob }), close: async () => undefined }) }));
  document.body.innerHTML = '<div id="app"></div>';
  app = new IfcApp(document.querySelector<HTMLElement>('#app')!, { client: client(), otherClient: client, viewer: () => asViewer(view) });
  app.mount();
  const text = assetIfc({
    storeys: [{ name: '1층', z: 0 }],
    rooms: [{ key: 'A', storey: 0, no: '101', name: '방', ring: [[0, 0], [4000, 0], [4000, 3000], [0, 3000]], h: 2600 }],
    walls: [{ storey: 0, box: box(-200, -200, 4400, 200, 0, 2800), fits: ['남창'] }, { storey: 0, box: box(-200, 3000, 4400, 200, 0, 2800) }, { storey: 0, box: box(-200, 0, 200, 3000, 0, 2800) }, { storey: 0, box: box(4000, 0, 200, 3000, 0, 2800) }, { storey: 0, cls: 'SLAB', box: box(-200, -200, 4400, 3400, 2800, 200) }],
    types: { P: { cls: 'PUMPTYPE', name: '펌프', sets: { Pset_MaintenanceTriggerDuration: { DurationMaintenanceLevel: "IFCDURATION('P6M')" } } } },
    items: [{ cls: 'WINDOW', storey: 0, box: box(1000, -200, 2000, 200, 900, 1200), name: '남창' }, ...[0, 1].map((i) => ({ cls: 'PUMP', storey: 0, box: box(500 + i * 1000, 500, 300, 300, 0, 300), name: `p${i}`, type: 'P' }))],
  }, { spot: { lat: [37, 30, 0], lon: [127, 0, 0] } });
  expect(await app.openFile(new File([text], '집.ifc'), '집.ifc')).toBe(true);
  await until(() => view.ready);
});
afterAll(() => {
  app.closeToStart();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});
const all = <T extends HTMLElement>(q: string): T[] => [...document.querySelectorAll<T>(`.sheet-dlg ${q}`)];
const told = (): string => all('.told')[0]?.textContent ?? '';
const press = (label: string, root: ParentNode = document): void => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === label)!.click();
const field = <T extends HTMLElement>(label: string): T => all('label.field').find((l) => l.textContent!.startsWith(label))!.querySelector<T>('select, input')!;
const choose = (el: HTMLSelectElement | HTMLInputElement, v: string): void => {
  el.value = v;
  el.dispatchEvent(new Event('change'));
};
const save = (): HTMLButtonElement => all<HTMLButtonElement>('button.primary')[0]!;
const open = (label: string): void => {
  closeMenu();
  document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === label)!.click();
};
const saved = async (form: string): Promise<string> => {
  choose(all<HTMLSelectElement>('select').find((s) => [...s.options].some((o) => o.value === 'csv'))!, form);
  await until(() => !save().disabled);
  const n = saves.length;
  save().click();
  await until(() => saves.length === n + 1);
  return new TextDecoder().decode(await readBytes(saves[n]!.blob));
};
const LABEL = '해와 그늘(PDF·DXF·CSV·XLSX)';

it('시각을 세는 법과 북쪽을 넣기 전에는 만들지 않고, 넣으면 창마다의 시간이 나온다. 옆 건물을 놓으면 줄고, 다시 열어도 남는다', async () => {
  open(LABEL);
  await until(() => told().includes('시각을 세는 법을 골라 주세요'));
  expect([save().disabled, told().includes('북쪽을 넣어 주세요'), field<HTMLInputElement>('위도').placeholder]).toEqual([true, true, '37.5° N']);
  // 모르는 값이 있으면 3D로 가지 않고 창에서 말한다
  press('3D에서 시각마다 보기');
  await until(() => all('.note').some((p) => p.textContent!.startsWith('시각을 세는 법을 골라 주세요') && !p.closest('.told')));
  choose(field('시각을 세는 법'), 'solar');
  await until(() => told().includes('북쪽을 넣어 주세요') && !told().includes('시각을 세는 법'));
  choose(field('북쪽'), '열');
  expect(field('북쪽').getAttribute('aria-invalid')).toBe('true');
  choose(field('북쪽'), '0');
  choose(field('모두 더해 적어도'), '4');
  await until(() => told().includes('넣은 시간보다 모자란 창이 0개, 방이 0개입니다.') && !save().disabled);
  // 남쪽 10 m 앞의 10 m 높이는 2 m 높이의 창에 정오의 해를 막는다
  press('옆 건물 놓기');
  await until(() => told().includes('모자란 창이 1개') || told().includes('모자란 창이 0개, 방이 0개') && all('.sun-box').length === 1);
  choose(field('너비'), '60');
  await until(() => told().includes('모자란 창이 1개, 방이 1개') && !save().disabled);
  const rows = (await saved('csv')).split('\r\n').filter((l) => l.startsWith('창,'));
  expect([saves.at(-1)!.name, rows.length, rows[0]!.includes('남 180°')]).toEqual(['집-sunlight.csv', 1, true]);
  open(LABEL);
  await until(() => told().includes('모자란 창이 1개') && !save().disabled);
});
it('3D의 막대는 해가 드는 창을 칠하고 땅에 그늘을 얹으며, 닫으면 모두 걷는다', async () => {
  const before = view.scene!.meshes.length;
  press('3D에서 시각마다 보기');
  const bar = (): HTMLElement | null => document.querySelector('.plan-bar');
  await until(() => !!bar()?.textContent?.includes('들지 않는 창 1개'));
  const shadow = (): number => view.scene!.meshes.filter((m) => m.id === 'sun shadow').length;
  expect([shadow(), view.scene!.meshes.length - before, bar()!.querySelector('.plan-when')!.textContent]).toEqual([1, 2, '2026-12-22 12:00']);
  const slide = bar()!.querySelector<HTMLInputElement>('input[type="range"]')!;
  // 남은 값은 「그늘을 그릴 시각」이 된다
  slide.value = '525';
  slide.dispatchEvent(new Event('input'));
  await until(() => !!bar()?.textContent?.includes('08:45'));
  slide.dispatchEvent(new Event('change'));
  expect(JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('opencad-ifc.sun.'))!)!).at).toBe(8.75);
  press('닫기', bar()!);
  expect([bar(), view.scene!.meshes.length]).toEqual([null, before]);
});

it('점검한 날을 적으면 달력이 거기서부터 다시 서고, 파일로 내어 지운 뒤 다시 열면 돌아온다. 오늘보다 뒤의 날은 받지 않는다', async () => {
  open('준공 인수인계 장부(PDF·DXF·CSV·XLSX)');
  await until(() => told().includes('시작한 날을 몰라 달력에 넣지 못한 것이 2개') && !save().disabled);
  const day = field<HTMLInputElement>('한 날');
  day.value = '2026-12-28';
  press('점검 적기');
  expect([day.getAttribute('aria-invalid'), all('.note').some((p) => p.textContent === '오늘보다 뒤의 날은 넣을 수 없습니다')]).toEqual(['true', true]);
  day.value = '2026-03-31';
  field<HTMLInputElement>('한 사람').value = '김';
  choose(field('점검한 기기'), [...field<HTMLSelectElement>('점검한 기기').options].find((o) => o.textContent!.startsWith('펌프'))!.value);
  choose(field('그 가운데'), field<HTMLSelectElement>('그 가운데').options[1]!.value);
  press('점검 적기');
  // 시작한 날을 몰라도 한 날에서 센다: 9월 30일은 밀렸고 다음은 3월 31일과 9월 30일이다
  await until(() => told().includes('밀린 점검이 기기 1개에 있습니다') && told().includes('점검이 2번'));
  press('기록을 파일로 저장');
  await until(() => saves.at(-1)!.name === '집-inspections.json');
  const file = await readBytes(saves.at(-1)!.blob);
  press('기록 지우기');
  await until(() => !told().includes('밀린 점검'));
  const input = all<HTMLInputElement>('input[type="file"]').find((i) => i.accept === '.json')!;
  const take = async (bytes: ArrayBuffer, say: string): Promise<void> => {
    Object.defineProperty(input, 'files', { value: [Object.assign(new File([bytes], 'a.json'), { text: async () => new TextDecoder().decode(bytes) })], configurable: true });
    input.dispatchEvent(new Event('change'));
    await until(() => all('.note').some((p) => p.textContent!.includes(say)));
  };
  // 지운 것은 되살아나지 않는다
  await take(file, '새로 합칠 기록이 없습니다.');
  await take(utf8('{}'), '이 앱이 저장한 점검 기록 파일이 아닙니다.');
  const other = JSON.parse(new TextDecoder().decode(file));
  other.visits[0].id = 'x';
  await take(utf8(JSON.stringify(other)), '기록 1개를 더하고 0개를 지우고');
  await until(() => told().includes('밀린 점검이 기기 1개에 있습니다') && !save().disabled);
  choose(field('다음 점검을 세는 법'), 'done');
  await until(() => told().includes('점검이 2번') && !save().disabled);
  const rows = (await saved('csv')).split('\r\n');
  expect([rows.filter((l) => l.startsWith('밀린 점검,')).length, rows.filter((l) => l.startsWith('점검한 기록,') && l.includes('2026-03-31,1,김')).length]).toEqual([1, 1]);
});
