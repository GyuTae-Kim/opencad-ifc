// @vitest-environment jsdom
/** 층 직접 짝짓기의 칸(61차 — mergepick.ts). 묶는 셈은 mergestoreys.test.ts, 창에서 고르는 것은 mergesave.test.ts가 본다 */
import { expect, it } from 'vitest';
import { type MergePicks, PlacePicks } from '../../src/app/mergepick';
import type { MergeLoose, MergePlace } from '../../src/contracts';

it('층이 많으면 고르기 칸을 누를 때 채운다. 고른 층은 채우기 전에도 보이고, 높이가 가까운 층이 위에 온다', () => {
  const loose = (n: number): MergeLoose[] => Array.from({ length: n }, (_, i) => ({ rank: 'storey', id: i + 1, name: `L${i}`, z: i * 3 }));
  const storeys = Array.from({ length: 140 }, (_, i) => ({ rank: 'storey', id: i + 1, from: [`#${i + 1}`], label: `${i}F`, houseName: '', kind: '', z: i * 3 + 0.5 })) as unknown as MergePlace[];
  const picks: MergePicks = new Map([[2, { to: '#100', name: '99F' }]]);
  let changed = 0;
  const list = new PlacePicks(false, picks, new Map([['', 'a.ifc']]), { name: 'mm', toMetre: 0.001 }, () => changed++);
  document.body.append(list.el);
  list.show(loose(150), storeys);
  const all = [...document.querySelectorAll('select')];
  const filled = (): number[] => all.flatMap((s, i) => (s.options.length > 1 ? [i] : []));
  // 이미 고른 칸만 채웠다
  expect([all.length, filled(), all[1]!.value]).toEqual([150, [1], '#100']);
  all[40]!.dispatchEvent(new Event('focus'));
  all[40]!.dispatchEvent(new Event('pointerdown'));
  expect([filled(), all[40]!.options.length, all[40]!.value, [...all[40]!.options].slice(1, 4).map((o) => o.textContent)]).toEqual([[1, 40], 141, '', ['40F · 120500 mm (+500 mm)', '39F · 117500 mm (-2500 mm)', '41F · 123500 mm (+3500 mm)']]);
  all[40]!.value = '#40';
  all[40]!.dispatchEvent(new Event('change'));
  expect([picks.get(41), changed]).toEqual([{ to: '#40', name: '39F · a.ifc' }, 1]);
  // 적으면 바로 채운다
  list.show(loose(2), storeys);
  expect([...document.querySelectorAll('select')].map((s) => s.options.length)).toEqual([141, 141]);
});

it('건물·대지의 칸은 저마다 건물과 대지만 놓인 자리가 가까운 차례로 보이고, 똑같이 가까우면 이름이 같은 것부터다. 저절로 맞은 것을 풀면 묶지 않기로 적는다', () => {
  const loose: MergeLoose[] = [
    { rank: 'site', id: 1, name: '대지', z: 0, spot: [0, 0] },
    { rank: 'building', id: 2, name: 'B', z: 1, spot: [3, 4], auto: true, to: '#12' },
    { rank: 'building', id: 3, name: '', z: NaN },
    { rank: 'storey', id: 4, name: '1층', z: 0 },
  ];
  const place = (id: number, rank: MergePlace['rank'], label: string, houseName: string, z: number, spot?: [number, number], kind = ''): MergePlace => ({ rank, id, from: [`#${id}`], label, houseName, kind, z, spot }) as unknown as MergePlace;
  const places = [place(11, 'building', 'A', '남', 1, [3, 4]), place(12, 'building', 'B', '남', 1, [3, 4]), place(13, 'building', 'C', '북', 1, [0, 0]), place(14, 'building', 'D', '북', NaN), place(15, 'building', 'E', '남', 1, [3, 4], '-'), place(16, 'site', '남', '', 0, [0, 12]), place(17, 'storey', '1층', 'A', 0)];
  const picks: MergePicks = new Map();
  let changed = 0;
  const list = new PlacePicks(true, picks, new Map([['', 'a.ifc']]), { name: 'm', toMetre: 1 }, () => changed++);
  document.body.replaceChildren(list.el);
  list.show(loose, places);
  const all = [...document.querySelectorAll('select')];
  const offered = (i: number): string[] => [...all[i]!.querySelectorAll('optgroup option')].map((o) => o.textContent! + ((o as HTMLOptionElement).disabled ? ' ×' : ''));
  expect([...document.querySelectorAll('.merge-pick span')].map((s) => s.textContent)).toEqual(['IfcSite 대지', 'IfcBuilding B', 'IfcBuilding #3']);
  expect([offered(0), offered(1), offered(2)]).toEqual([['남 (12 m)'], ['남 · B (0 m)', '남 · A (0 m)', '북 · C (5 m)', '북 · D', '남 · E — 건물 안의 건물 ×'], ['남 · A', '남 · B', '북 · C', '북 · D', '남 · E — 건물 안의 건물 ×']]);
  expect(all.map((s) => s.value)).toEqual(['', '#12', '']);
  const choose = (i: number, value: string): void => {
    all[i]!.value = value;
    all[i]!.dispatchEvent(new Event('change'));
  };
  choose(1, '');
  choose(2, '#13');
  expect([[...picks], changed]).toEqual([[[2, { to: '', name: '', hall: true, rival: '#12' }], [3, { to: '#13', name: '북 · C · a.ifc', hall: true }]], 2]);
  // 저절로 맞지 않는 것은 고르기를 지우기만 한다
  choose(2, '');
  expect(picks.has(3)).toBe(false);
});
