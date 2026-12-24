// @vitest-environment jsdom
/** 층 직접 짝짓기의 칸(61차 — mergepick.ts). 묶는 셈은 mergestoreys.test.ts, 창에서 고르는 것은 mergesave.test.ts가 본다 */
import { expect, it } from 'vitest';
import { type MergePicks, StoreyPicks } from '../../src/app/mergepick';
import type { MergeLoose, MergeStorey } from '../../src/contracts';

it('층이 많으면 고르기 칸을 누를 때 채운다. 고른 층은 채우기 전에도 보이고, 높이가 가까운 층이 위에 온다', () => {
  const loose = (n: number): MergeLoose[] => Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `L${i}`, z: i * 3 }));
  const storeys = Array.from({ length: 140 }, (_, i) => ({ id: i + 1, from: [`#${i + 1}`], label: `${i}F`, houseName: '', kind: '', z: i * 3 + 0.5 })) as unknown as MergeStorey[];
  const picks: MergePicks = new Map([[2, { to: '#100', name: '99F' }]]);
  let changed = 0;
  const list = new StoreyPicks(picks, new Map([['', 'a.ifc']]), { name: 'mm', toMetre: 0.001 }, () => changed++);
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
