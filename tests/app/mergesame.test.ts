// @vitest-environment jsdom
/**
 * 합치는 창의 「이름과 내용이 모두 같은 재질·분류·도면층은 하나로」(65차 — mergesave.ts · write/same.ts). 창은 진짜 합치기 셈으로 몰고(mergebench.ts),
 * 저장한 파일은 앱의 모델 워커로 다시 열어 재질마다의 일람표·켜마다의 부피·속성·견주기의 답이 켜지 않고 저장한 것과 같은지 본다. 규칙마다의 시험은 tests/ifc/write/mergesame.test.ts에 있다
 */
import { afterEach, expect, it, vi } from 'vitest';
import '../../site/i18n.mjs';
import type { ModelClient } from '../../src/app/client';
import { compareModels } from '../../src/app/compare';
import { sideOf } from '../../src/app/compareview';
import { installLocalization } from '../../src/app/i18n';
import type { ScheduleSpec } from '../../src/contracts';
import { makeSame, type Mat, type SameSpec } from '../ifc/write/samemake';
import { solidIfc, type El } from '../worker/solidifc';
import { client, utf8 } from './house';
import { Bench, type Laid } from './mergebench';

let undo: (() => void) | null = null;
afterEach(() => {
  undo?.();
  undo = null;
  vi.restoreAllMocks();
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
  localStorage.clear();
});

const steel = (o: Partial<Mat> = {}): Mat => ({ n: 'S-275', props: [['Pset_MaterialCommon', [['MassDensity', ['density', 7850]]]]], look: { rgb: [0.2, 0.2, 0.2], n: 'Grey' }, ...o });
const spec = (walls: SameSpec['walls'], more: Partial<SameSpec> = {}): string => makeSame({ schema: 'IFC4', unit: 'mm', walls, ...more });
const uni = (edition: string) => ({ sys: true as const, n: 'Uniclass', edition });
const base = (): Laid => ({ name: 'a.ifc', text: spec([{ n: 'W1', m: { k: 'layers', n: 'EW-1', parts: [{ m: steel(), thick: 0.2 }] }, cls: [{ code: 'Ss_25', n: 'Wall', up: uni('1') }], sheets: [[{ n: 'A-WALL' }, 'rep']] }]) });
/** 하나로 할 것과, 이름만 같은 것이 섞인 파일 */
const mixed = (): Laid => ({
  name: 'b.ifc',
  text: spec([
    { n: 'W2', m: steel(), cls: [{ code: 'Ss_25', n: 'Wall', up: uni('2') }], sheets: [[{ n: 'A-WALL', text: 'x' }, 'rep'], [{ n: 'A-WALL' }, 'item']] },
    { n: 'W3', m: steel({ props: [['Pset_MaterialCommon', [['MassDensity', ['density', 7800]]]]], look: { rgb: [0.3, 0.2, 0.2], n: 'Grey' } }) },
    { n: 'W4', m: { k: 'layers', n: 'EW-1', parts: [{ m: steel(), thick: 0.25 }] } },
    { n: 'W5', m: { n: '' } },
  ]),
});
/** 파일의 줄에 적힌 말 */
const lines = (b: Bench, i = 1): string[] => [...b.row(i).querySelectorAll<HTMLElement>(':scope > div .note')].map((p) => p.textContent!);
const count = (text: string, cls: string): number => text.split(`=${cls}(`).length - 1;

it('처음에는 꺼져 있고, 켜면 파일마다 무엇이 하나가 되고 무엇이 달라 따로 두는지 말한다', async () => {
  const b = await (await Bench.of(base(), mixed())).open();
  expect([b.same, lines(b)]).toEqual([false, ['번호만 옮겨 그대로 담습니다.']]);
  const plain = await b.save();
  await b.turn(2);
  expect(lines(b)).toEqual([
    '앞 파일의 것과 하나로 하는 재질 2개 · 재질의 켜·구성 0개 · 분류 0개 · 도면층 1개',
    '이름은 같지만 내용이 달라 따로 두는 재질 1개 · S-275 — 속성, 색',
    '이름은 같지만 내용이 달라 따로 두는 재질의 켜·구성 1개 · EW-1 — 켜의 두께',
    '이름은 같지만 내용이 달라 따로 두는 분류 2개 · Uniclass — 판이나 날짜 · Ss_25 — 분류 체계나 상위 항목',
    '이름은 같지만 내용이 달라 따로 두는 도면층 1개 · A-WALL — 설명',
    '이름이 없어 따로 두는 재질·분류·도면층 1개',
  ]);
  const one = await b.save();
  expect([plain, one].map((t) => [count(t, 'IFCMATERIAL'), count(t, 'IFCPRESENTATIONLAYERASSIGNMENT')])).toEqual([[5, 3], [3, 2]]);
  // 닫았다 다시 열어도 남고, 끄면 켜기 전과 바이트까지 같다
  b.close();
  await b.open();
  expect([b.same, await b.save()]).toEqual([true, one]);
  await b.turn(2);
  expect([lines(b), await b.save()]).toEqual([['번호만 옮겨 그대로 담습니다.'], plain]);
  // 담지 않은 파일은 말하지도 하나로 하지도 않는다. 셈이 끝나기 전에 거듭 눌러도 마지막 것을 따른다
  await b.lay({ name: 'c.ifc', text: spec([{ n: 'W9', m: steel({ props: [['Pset_MaterialCommon', [['MassDensity', ['density', 7800]]]]], look: { rgb: [0.3, 0.2, 0.2], n: 'Grey' } }) }]) });
  b.close();
  await b.open();
  const box = b.body.querySelectorAll<HTMLInputElement>('.dlg-body > label input')[2]!;
  for (let i = 0; i < 3; i++) box.click();
  await b.ready();
  expect([b.same, lines(b, 2)]).toEqual([true, ['앞 파일의 것과 하나로 하는 재질 1개 · 재질의 켜·구성 0개 · 분류 0개 · 도면층 0개']]);
  await b.take(1);
  expect(lines(b, 2)).toEqual(['앞 파일과 이름과 내용이 모두 같은 재질·분류·도면층이 없습니다.', '이름은 같지만 내용이 달라 따로 두는 재질 1개 · S-275 — 속성, 색']);
});

it.each(['en', 'de', 'ja', 'zh-CN'])('%s 화면에서는 끼운 낱말까지 그 언어로 나오고, 파일의 이름은 그대로다', async (lang) => {
  history.replaceState(null, '', `/${lang}/`);
  document.body.innerHTML = '<div id="app"></div>';
  undo = await installLocalization(document.querySelector<HTMLElement>('#app')!);
  const b = await (await Bench.of(base(), mixed(), { name: 'c.ifc', text: spec([{ n: 'W8' }]) })).open();
  await b.turn(2);
  await vi.waitFor(() => expect(b.body.textContent).not.toMatch(/[가-힣]/));
  expect(b.body.textContent).not.toMatch(/\{\d\}|\de-\d|undefined|NaN/);
  const names = [...b.row(1).querySelectorAll('.note')].map((p) => p.textContent!.split(' · ').slice(1).map((x) => x.split(' — ')[0]));
  expect(names.slice(1, 5)).toEqual([['S-275'], ['EW-1'], ['Uniclass', 'Ss_25'], ['A-WALL']]);
});

const TABLES: ScheduleSpec[] = [
  { filter: { k: 'tree', spatial: false }, groupBy: [{ material: 'part' }], columns: [], sum: [{ shape: 'volume' }, { shape: 'face' }, { material: 'thickness' }] },
  { filter: { k: 'tree', spatial: false }, groupBy: [{ material: 'name' }], columns: [{ cls: true }], sum: [{ shape: 'volume' }] },
];
it('다시 열면 재질마다의 일람표와 켜마다의 부피가 켜지 않은 합본과 같고, 두 합본을 견주면 바뀐 요소가 없다', async () => {
  const LAYERS = { layers: [['벽돌', 90], ['공기', 50, 'T'], ['콘크리트', 100]] as [string, number, 'T'?][], use: [2, 1, 0] as [2, 1, 0], set: '외벽' };
  const wall = { items: [{ box: [3000, 240, 2400] as const }] };
  const part = (k: number): El[] => [
    { g: k + 1, ...wall, at: [0, k * 1000, 0], mat: LAYERS },
    { g: k + 2, cls: 'IFCCOLUMN', at: [9000, k * 1000, 0], items: [{ box: [400, 400, 3000] }], mat: '콘크리트' },
    { g: k + 3, ...wall, at: [20000, k * 1000, 0], mat: { layers: [['벽돌', 90], ['콘크리트', 150]], use: [2, 1, 0], set: '외벽' } },
  ];
  // 두 합본의 요소를 짝지을 수 있게 GlobalId는 파일마다 다르다(겹치면 저장할 때마다 새로 짓는다)
  const texts = (['mm', 'm', 'ft'] as const).map((unit, i) => solidIfc(part(i * 10), { unit }).replace(/'0{8}(\d{14})'/g, `'1zzzzzz${i}$1'`));
  const b = await (await Bench.of(...(texts.map((text, i) => ({ name: `${i}.ifc`, text })) as [Laid, Laid, Laid]))).open();
  const outs = [await b.save()];
  await b.turn(2);
  outs.push(await b.save());
  expect(outs.map((o) => ['IFCMATERIAL', 'IFCMATERIALLAYERSET', 'IFCMATERIALLAYERSETUSAGE'].map((c) => count(o, c)))).toEqual([[9, 6, 6], [3, 2, 6]]);
  const clients: ModelClient[] = [];
  const [off, on] = await Promise.all(
    outs.map(async (o) => {
      const c = client();
      clients.push(c);
      const { index } = await c.open(1, 'a.ifc', utf8(o), { geometry: false }).done;
      return { side: await sideOf(c, index!), tables: await Promise.all(TABLES.map((t) => c.schedule(t))) };
    }),
  );
  const seen = (t: typeof on): unknown => t!.tables.map((x) => [x.rows, x.totals, x.blank, x.whole]);
  expect(seen(on)).toEqual(seen(off));
  // 손셈: 벽 여섯의 벽돌 0.648 × 6, 콘크리트 0.72 × 3 + 1.08 × 3 + 기둥 0.48 × 3
  const volume = new Map(on!.tables[0]!.rows.map((r) => [r[0], Number((r[1] as number).toFixed(4))]));
  expect([volume.get('벽돌'), volume.get('콘크리트')]).toEqual([3.888, 6.84]);
  const r = (await compareModels(on!.side, off!.side, String, () => undefined, () => false))!;
  expect([r.rows, r.same]).toEqual([[], r.matched]);
  expect(r.matched).toBeGreaterThanOrEqual(9);
  for (const c of clients) c.dispose();
});
