/** 같은 모형을 두 탭에서 점검하기(104차 — inspectstore.ts · inspectwork.ts): 나중에 저장한 탭이 앞의 것을 지우지 않고, 적은 것이 서로 바로 보이고, 되돌리기는 제 탭에서 적은 것만 무른다 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ModelIndexData } from '../../src/contracts';
import { isBare, type Mark } from '../../src/app/inspectbook';
import { beside } from '../../src/app/inspectbar';
import type { InspectElement, InspectSite } from '../../src/app/inspectjobs';
import { Inspection } from '../../src/app/inspectwork';
import { FakeDisk } from './fakeidb';

const elements = ['a', 'b', 'c'].map((key, id): InspectElement => ({ id, key, mark: key, name: '', cls: 'IfcSlab', kind: 'slab', floor: null, type: '', stuff: '' }));
const site: InspectSite = { elements, byKey: new Map(elements.map((e) => [e.key, e])), floors: [], of: () => undefined, drawn: () => [], sig: () => undefined, spot: () => '', shared: 0 };
const [a, b] = elements as [InspectElement, InspectElement, InspectElement];
let disk: FakeDisk;
beforeEach(() => {
  disk = new FakeDisk();
  for (const [k, v] of Object.entries(disk.globals)) vi.stubGlobal(k, v);
});
afterEach(() => void vi.unstubAllGlobals());
/** 탭 하나: 문서마다 책이 하나다 */
const tab = (): Promise<Inspection> => Inspection.open({ tree: {} as never, index: { lengthUnit: { name: 'mm', toMetre: 0.001 } } as ModelIndexData }, site, 'P', '집.ifc');
const settled = async (t: Inspection): Promise<void> => void (await t.say(a, {}), await new Promise((r) => setTimeout(r)));
const kept = async (): Promise<Mark[]> => [...(await tab()).marks.of.values()];
const said = (t: Inspection, e: InspectElement): string => ((m) => [m?.verdict ?? '-', m?.memo ?? '-'].join(' '))(t.marks.of.get(e.key));

it('한 탭에서 적은 것이 다른 탭에 바로 보이고, 이어 적은 것은 둘 다 남는다', async () => {
  const [one, two] = [await tab(), await tab()];
  const news: string[] = [];
  two.heard.add((keys) => void (keys && news.push([...keys].join())));
  await one.say(a, { verdict: 'fix', memo: '균열' });
  await vi.waitFor(() => expect(said(two, a)).toBe('fix 균열'));
  await two.say(a, { verdict: 'ok' });
  await vi.waitFor(() => expect(said(one, a)).toBe('ok 균열'));
  expect([news, one.stand.of(a).state, (await kept()).map((m) => [m.key, m.verdict, m.memo, m.log?.length])]).toEqual([['a'], 'ok', [['a', 'ok', '균열', 1]]]);
});

it('서로 모르고 적은 것도 나중 것이 앞의 것을 지우지 않는다. 되돌리면 다른 탭의 것이 남는다', async () => {
  // 알리는 길이 없는 브라우저: 저장할 때에야 안다
  vi.stubGlobal('BroadcastChannel', undefined);
  const [one, two] = [await tab(), await tab()];
  await one.say(a, { verdict: 'fix', memo: '균열' });
  await one.say(b, { verdict: 'ok' });
  await two.say(b, { memo: '피복 확인' });
  await two.say(a, { verdict: 'ok', memo: '수직 확인' });
  // 어느 쪽 메모든 남고, 한쪽이라도 고칠 것이면 고칠 것이다
  expect([said(two, a), said(two, b), two.joined, two.unsaved, (await kept()).map((m) => m.verdict)]).toEqual([expect.stringMatching(/^fix (균열\n수직 확인|수직 확인\n균열)$/), 'ok 피복 확인', 2, 0, ['fix', 'ok']]);
  two.undo();
  await settled(two);
  expect([said(two, a), (await kept()).find((m) => m.key === 'a')?.memo]).toEqual(['fix 균열', '균열']);
  // 더 되돌려도 다른 탭이 적은 합격은 그대로다
  two.undo();
  two.undo();
  await settled(two);
  expect([said(two, a), said(two, b), (await kept()).filter((m) => !isBare(m)).length]).toEqual(['fix 균열', 'ok -', 2]);
});

it('구획도 탭마다 나눠 적을 수 있고, 뺀 사진은 다른 탭이 열려 정리한 뒤에도 되돌리면 살아난다. 저장하지 못한 것은 다른 탭이 적으면 함께 다시 저장한다', async () => {
  const [one, two] = [await tab(), await tab()];
  const first = one.split(a, '1구획')!;
  await vi.waitFor(() => expect(two.marks.parts('a')).toHaveLength(1));
  const second = two.split(a, '2구획')!;
  await one.say(a, { verdict: 'ok' }, undefined, first);
  await two.say(a, { verdict: 'fix' }, undefined, second);
  await vi.waitFor(() => expect([one, two].map((t) => t.stand.of(a).pieces.map((p) => p.state))).toEqual([['ok', 'fix'], ['ok', 'fix']]));
  await one.say(b, { photos: ['p1'] }, new Map([['p1', new Blob(['x'])]]));
  await one.say(b, { photos: [] });
  await kept();
  expect([await two.photo('p1'), one.undo()]).toEqual([null, ['b']]);
  await settled(one);
  expect(await (await two.photo('p1'))?.text()).toBe('x');
  disk.full = true;
  expect([await two.say(b, { memo: '못 적음' }), two.unsaved]).toEqual([false, 1]);
  disk.full = false;
  await one.say(a, { memo: '전체' });
  await vi.waitFor(() => expect([two.unsaved, said(one, b)]).toEqual([0, '- 못 적음']));
});

it('글을 적는 동안 다른 탭이 고친 칸은 뒤에 잇는다. 그대로거나 같은 글이면 잇지 않는다', () => {
  expect([beside('균열', '균열', '균열 0.2', '\n'), beside('', '피복', '수직', '\n'), beside('a', 'b', 'b', ' / '), beside('a', undefined, 'c', ' / '), beside('a', 'b', '', ' / ')]).toEqual(['균열 0.2', '피복\n수직', 'b', 'c', 'b']);
});
