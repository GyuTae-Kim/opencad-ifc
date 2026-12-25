/**
 * 도면 묶음의 틀을 다른 파일에 짝짓는 셈(95차 — setfit.ts · setform.ts · areagroups.ts keptIn · drawset.ts orderOf · titleblock.ts · logotrace.ts · pagethumb.ts). 앱도 파일도 열지 않고 층과 축과 방의 표에서 본다. 답은 손으로 적었다
 */
import { afterEach, expect, it } from 'vitest';
import { keptIn } from '../../src/app/areagroups';
import type { SheetPick } from '../../src/app/cutjobs';
import { orderOf } from '../../src/app/drawset';
import { sectionJob, type DxfJob } from '../../src/app/dxf';
import { traceLogo } from '../../src/app/logotrace';
import { paintPage } from '../../src/app/pagethumb';
import { Page } from '../../src/app/pdf';
import { cutName, fit, keysOf, remember, type SetDoc, type SetState } from '../../src/app/setfit';
import { formOf, type SetForm } from '../../src/app/setform';
import { TitleBook } from '../../src/app/titleblock';

type Axis = [tag: string, x0: number, y0: number, x1: number, y1: number];
interface House {
  project?: string;
  floors: (readonly [name: string, z: number])[];
  axes?: readonly Axis[];
  /** 화면에 켜 둔 단면: 축과 장면의 자리, 뒤집었는지 */
  cut?: readonly ['x' | 'y' | 'z', number, true?];
  shift?: [number, number, number];
  feet?: true;
  sides?: 0;
}
function docOf({ project = 'P', floors, axes = [], cut, shift = [0, 0, 0], feet, sides }: House): SetDoc {
  const pickOf = (job: DxfJob, more: Partial<SheetPick> = {}): SheetPick => ({ job, on: true, other: true, hidden: 0, draw: async () => null, ...more });
  const planes = ([axis, at, flip]: NonNullable<House['cut']>) => [{ normal: [0, 1, 2].map((k) => ('xyz'[k] === axis ? (flip ? -1 : 1) : 0)), offset: flip ? -at : at, axis }];
  const section = (l: Parameters<typeof sectionJob>[0]): SheetPick => pickOf(sectionJob(l, null, shift, 1)!);
  return {
    project,
    feet: !!feet,
    index: { storeys: floors.map(([name, elevation], i) => ({ id: i + 1, name, elevation, node: i })) as never, grids: [{ id: 9, axes: axes.map(([tag, ...p]) => ({ tag, points: [p[0] - shift[0], p[1] - shift[1], 0, p[2] - shift[0], p[3] - shift[1], 0] })) }], shift, lengthUnit: { name: 'm', toMetre: 1 } as never },
    picks: [
      ...floors.map(([name], i) => pickOf({ title: { what: '층 평면', storey: name || `#${i + 1}` }, symbols: true, cut: {} } as never, { storey: i + 1 })),
      ...(sides === 0 ? [] : ['앞', '오른쪽', '뒤', '왼쪽'].map((what) => pickOf({ title: { what }, face: true, cut: {} } as never))),
      ...(cut ? [section(planes(cut))] : []),
    ],
    cut: section,
  };
}
const state = (on: readonly boolean[], more: Partial<SetState> = {}): SetState => ({ on, tables: ['joinery'], ticks: ['sized'], sheet: { paper: 'A3', way: '', scale: 100, form: 'pdf' }, seq: [], drop: new Map(), ...more });
const only = (doc: SetDoc, ...names: string[]): boolean[] => doc.picks.map((p) => names.includes(p.job.title.storey ?? p.job.title.what));
/** 만든 파일에서 적은 틀을 파일로 옮긴 것처럼 다른 파일에 쓴다: [켜진 것들, 더한 단면의 자리, 빠진 것들] */
const moved = (from: House, names: string[], to: House): unknown[] => {
  const doc = docOf(from);
  const { form } = remember('틀', state(only(doc, ...names)), doc);
  const own = docOf(to);
  const got = fit(formOf(JSON.parse(JSON.stringify(form)))!, own);
  return [own.picks.flatMap((p, i) => (got.on[i] ? [p.job.title.storey ?? p.job.title.what] : [])), got.add.map((p) => [p.job.title.what, Number(p.job.cut.z.toFixed(6)), p.job.cut.side]), got.missing.map((m) => `${m.text}${m.names ? ` ${m.names.join(', ')}` : ''}`)];
};
const TWO: House['floors'] = [['1층', 0], ['2층', 3]];
const A: Axis = ['A', 0, -1, 0, 9];
const B: Axis = ['B', 6, -1, 6, 9];

it('층은 이름으로 찾고, 이 파일에 없는 것과 틀에 없던 것과 정할 수 없는 것을 모두 말한다', () => {
  // 모두 골랐으면 모든 층이다
  expect(moved({ floors: TWO }, ['1층', '2층', '앞'], { floors: [...TWO, ['3층', 6]] })).toEqual([['1층', '2층', '3층', '앞'], [], []]);
  expect(moved({ floors: [...TWO, ['지붕', 6]] }, ['1층', '지붕'], { floors: [['1층', 0], ['2F', 3]], sides: 0 })).toEqual([['1층'], [], ['이 파일에 없는 층: 지붕', '틀에 없어 넣지 않은 이 파일의 층: 2F']]);
  // 나눠 적은 자모와 전각과 겹친 빈칸은 같은 이름이다. 빈칸이 있고 없는 것은 다른 이름이다
  expect(moved({ floors: [['1층 A', 0], ['2층', 3], ['3층', 6]] }, ['1층 A', '2층'], { floors: [['1층  Ａ'.normalize('NFD'), 0], ['2 층', 3]] })).toEqual([['1층  Ａ'.normalize('NFD')], [], ['이 파일에 없는 층: 2층', '틀에 없어 넣지 않은 이 파일의 층: 2 층']]);
  // 같은 이름의 층: 수가 같으면 차례로, 다르면 정하지 않는다
  const twins: House['floors'] = [['기준층', 0], ['기준층', 3], ['지붕', 6]];
  const doc = docOf({ floors: twins });
  const second = remember('틀', state(doc.picks.map((_, i) => i === 1)), doc).form;
  expect([fit(second, docOf({ floors: twins })).on.slice(0, 3), fit(second, docOf({ floors: [['기준층', 0], ['옥탑', 3]] })).missing.map((m) => m.text)]).toEqual([[false, true, false], ['같은 이름의 층의 수가 달라 정하지 못한 층:', '틀에 없어 넣지 않은 이 파일의 층:']]);
  // 이름이 없는 층은 만든 파일에서만
  const bare: House = { floors: [['', 0], ['2층', 3]] };
  expect([moved(bare, ['#1'], bare)[0], moved(bare, ['#1'], { ...bare, project: 'Q' })]).toEqual([['#1'], [[], [], ['이름이 없어 만든 파일에서만 찾을 수 있는 층: #1', '틀에 없어 넣지 않은 이 파일의 층: #1, 2층']]]);
  // 그릴 입면도가 없는 파일
  expect(moved({ floors: TWO }, ['1층', '2층', '앞'], { floors: TWO, sides: 0 })[2]).toEqual(['이 파일에는 그릴 입면도가 없습니다.']);
});

it('단면은 가까운 축과 층의 이름에서 잰 자리에 다시 놓고, 놓을 수 없으면 까닭을 말한다', () => {
  const from: House = { floors: TWO, axes: [A, B], cut: ['x', 5] };
  const named = (cut: NonNullable<House['cut']>): string => cut[0].toUpperCase();
  const put = (to: House, cut: NonNullable<House['cut']> = from.cut!): unknown[] => moved({ ...from, cut }, ['1층', '2층', `단면 ${named(cut)}`, '단면 Z(수평)'], { project: 'Q', ...to }).slice(1);
  // B에서 1 m 왼쪽: 축이 옮겨 간 파일에서는 옮겨 간 축에서
  expect(put({ floors: TWO, axes: [A, ['B', 7.5, 0, 7.5, 5]], shift: [100, 0, 0] })).toEqual([[['단면 X', -93.5, 1]], []]);
  expect(put({ floors: TWO, axes: [A, B] }, ['x', 5, true])).toEqual([[['단면 X', 5, -1]], []]);
  expect(put({ floors: TWO, axes: [A] })).toEqual([[], ['축이 없어 놓지 못한 단면: B − 1 m']]);
  expect(put({ floors: TWO, axes: [A, ['B', 0, 6, 9, 6]] })).toEqual([[], ['축의 방향이 달라 놓지 못한 단면: B − 1 m']]);
  expect(put({ floors: TWO, axes: [A, B, ['B', 9, 0, 9, 5]] })).toEqual([[], ['같은 이름의 축이 여럿이라 놓지 못한 단면: B − 1 m']]);
  // 층마다 적은 같은 줄의 격자는 하나다. 이름이 겹친 축과 나란하지 않은 축은 자리를 적는 데 쓰지 않는다
  expect(put({ floors: TWO, axes: [A, B, ['B', 6, 2, 6, 5]] })).toEqual([[['단면 X', 5, 1]], []]);
  expect(moved({ ...from, axes: [A, B, ['B', 9, 0, 9, 5], ['1', 0, 0, 9, 0]] }, ['단면 X'], { floors: TWO, axes: [A] })[1]).toEqual([['단면 X', 5, 1]]);
  // 수평 단면은 바로 아래의 층에서
  expect(put({ floors: [['1층', 0], ['2층', 4]] }, ['z', 4.5])).toEqual([[['단면 Z(수평)', 5.5, 1]], []]);
  expect(put({ floors: [['1층', 0]] }, ['z', 4.5])).toEqual([[], ['층이 없어 놓지 못한 단면: 2층 + 1.5 m']]);
  // 화면에 같은 자리의 단면을 켜 두었으면 그것을 고르고, 다른 자리의 것은 끄고 말한다
  expect(moved(from, ['단면 X'], { floors: TWO, axes: [A, B], cut: ['x', 5] })).toEqual([['단면 X'], [], ['틀에 없어 넣지 않은 이 파일의 층: 1층, 2층']]);
  expect(put({ floors: TWO, axes: [A, B], cut: ['x', 2] })).toEqual([[['단면 X', 5, 1]], ['화면에 켜 둔 단면은 이 틀에 없어 넣지 않았습니다.']]);
  // 이름으로 적을 수 없는 자리는 만든 파일에서만
  const bare: House = { floors: TWO, cut: ['y', 2.5], shift: [0, 10, 0] };
  const doc = docOf(bare);
  expect(remember('틀', state(only(doc, '단면 Y')), doc).left.map((m) => m.names)).toEqual([['Y 12.5 m']]);
  expect([moved(bare, ['1층', '2층', '단면 Y'], { floors: TWO, shift: [0, 4, 0] })[1], put({ floors: TWO }, ['y', 2])[1]]).toEqual([[['단면 Y', 8.5, 1]], ['축이나 층의 이름으로 적지 못해, 만든 파일에서만 쓸 수 있는 단면: Y 2 m']]);
});

it('피트 파일에 없는 축척은 맞춤으로 두고 말하고, 열쇠와 차례는 빠진 것이 있어도 이어진다', () => {
  const doc = docOf({ floors: TWO });
  const { form } = remember('틀', state(doc.picks.map(() => true)), doc);
  expect([fit(form, docOf({ floors: TWO, feet: true })).sheet, fit(form, docOf({ floors: TWO, feet: true })).missing, fit(form, doc).sheet]).toEqual([{ paper: 'A3', way: '', scale: 0, form: 'pdf' }, [{ text: '이 파일의 단위로는 고를 수 없는 축척이라 「용지에 맞춤」으로 두었습니다:', names: ['1:100'] }], form.sheet]);
  expect(keysOf(docOf({ floors: [['기준층', 0], ['기준층', 3], ['', 6]], axes: [B], cut: ['x', 5] }))).toEqual(['plan 기준층', 'plan 기준층 (2)', 'plan #3', 'side 0', 'side 1', 'side 2', 'side 3', 'cut x B − 1 m']);
  const by = (keys: string, seq: string): string => orderOf([...keys], [...seq]).map((i) => keys[i]).join('');
  // 차례에 없는 것은 처음에 앞이던 것의 뒤에
  expect([by('abcd', ''), by('abcd', 'dacb'), by('abcd', 'da'), by('abcd', 'zc'), by('abxcd', 'dcba')]).toEqual(['abcd', 'dacb', 'dabc', 'abcd', 'dcbxa']);
  expect([cutName({ as: 'x', grid: 'B', off: 1.2346 }), cutName({ as: 'x', grid: 'B', off: 0 })]).toEqual(['B + 1.235 m', 'B']);
});

it('읽은 파일의 모르는 값은 버리고 말한다. 틀이 아닌 것은 틀로 읽지 않는다', () => {
  const strange = new Set<string>();
  const good: SetForm = { name: '가', plans: 'all', sides: [0, 2], cuts: [{ as: 'x', grid: 'B', off: 1 }], tables: ['joinery'], ticks: ['marks'], sheet: { paper: 'A1', way: 'wide', scale: 50, form: 'dxf' } };
  expect(formOf({ ...good, tables: ['joinery', '달'], sides: [2, 0, 7], limits: { rise: 0.18, moon: 3, head: -1 }, groups: [['["1층","101","방"]', '전용'], ['1층', '전용']], prices: { list: [['["stuff","벽돌"]', 'volume', 100, 5], ['x', '달', 1, 1]] }, drop: [['joinery', ['q']], ['달', ['q']]] }, strange)).toEqual({ ...good, limits: { rise: 0.18 }, groups: [['["1층","101","방"]', '전용']], prices: { list: [['["stuff","벽돌"]', 'volume', 100, 5]], floors: false }, drop: [['joinery', ['q']]] });
  expect([...strange]).toEqual(['달']);
  expect([null, 3, {}, { name: ' ', plans: 'all' }, { name: '가' }].map((x) => formOf(x))).toEqual([null, null, null, null, null]);
  expect(formOf({ ...good, sheet: { paper: 'B4', way: '', scale: 1, form: 'pdf' }, cuts: [{ as: 'face', off: 1 }, { as: 'x', off: null }] })).toEqual({ ...good, sheet: undefined, cuts: [] });
});

it('방의 묶음은 층과 번호와 이름이 모두 같은 방에만 붙인다. 같은 방이 여럿이면 수와 묶음이 다 같을 때만', () => {
  const room = (id: number, floor: string, number: string, name: string) => ({ id, floor, number, name, area: 1, guid: '' });
  const rooms = [room(1, '1층', '101', '거실'), room(2, '1층', '', '창고'), room(3, '1층', '', '창고'), room(4, '2층', '101', '거실')];
  const got = keptIn(rooms, [['["1층","１０１","거실"]', '전용'], ['["1층","","창고"]', '공용'], ['["1층","","창고"]', '공용'], ['["3층","301","301"]', '전용']]);
  expect([[...got.of], got.lost, got.twice]).toEqual([[[1, '전용'], [2, '공용'], [3, '공용']], ['3층 · 301'], []]);
  expect(keptIn(rooms, [['["1층","","창고"]', '공용']]).twice).toEqual(['1층 · 창고']);
});

afterEach(() => (globalThis as { localStorage?: Storage }).localStorage?.clear?.());
it('번호의 규칙: 갈래마다거나 쪽의 차례대로이고, 하나씩 고친 것이 앞선다', () => {
  const book = new TitleBook('');
  const list = ['A-001', 'A-102', 'A-601'].map((no, i) => ({ key: 'abc'[i]!, no }));
  book.rule = { lead: 'S', way: 'kind' };
  expect(book.number(list)).toEqual(['S001', 'S102', 'S601']);
  book.rule = { lead: 'S', way: 2 };
  book.rename('b', ' 가 ', 'S02');
  expect([book.number(list), book.more]).toEqual([['S01', '가', 'S03'], undefined]);
  book.rename('b', 'S02', 'S02');
  expect(book.nos.size).toBe(0);
});

it('로고는 검은 데의 테두리가 되고 구멍과 매끄러운 가장자리를 지킨다. 종이와 가를 수 없으면 null이다', () => {
  const [w, h] = [40, 24];
  /** 점마다의 검은 정도 0 ~ 1 */
  const image = (ink: (x: number, y: number) => number, paint = [0, 0, 0]): number[] => Array.from({ length: w * h }, (_, i) => ((a) => [...paint.map((c) => 255 - (255 - c) * a), 255])(ink(i % w, Math.floor(i / w)))).flat();
  const inside = (x: number, y: number, [a, b, c, d]: number[]): boolean => x >= a! && x < c! && y >= b! && y < d!;
  const area = (l: readonly number[]): number => Math.abs(l.reduce((s, x, i) => (i % 2 ? s : s + x * l[(i + 3) % l.length]! - l[(i + 2) % l.length]! * l[i + 1]!), 0) / 2);
  // 10 × 6에서 4 × 2를 파낸 네모. 귀는 점 반 개쯤 깎인다
  const frame = traceLogo(image((x, y) => Number(inside(x, y, [5, 5, 15, 11]) && !inside(x, y, [8, 7, 12, 9]))), w, h)!;
  expect([frame.w, frame.h, frame.rings.length, frame.rings.map(area).sort((a, b) => b - a).map((v) => Math.round(v))]).toEqual([10, 6, 2, [60, 8]]);
  // 반지름 8의 원: 넓이가 1% 안
  const round = traceLogo(image((x, y) => Math.min(1, Math.max(0, 8.5 - Math.hypot(x - 19.5, y - 11.5)))), w, h)!;
  expect([round.rings.length, Math.abs(area(round.rings[0]!) / (Math.PI * 64) - 1) < 0.01, Math.abs(round.w - 16) < 0.25]).toEqual([1, true, true]);
  // 노란 바탕의 검은 글자는 검은 데만 남는다. 흰 그림과 투명한 그림은 아니다
  const yellow = traceLogo(Array.from({ length: w * h }, (_, i) => (inside(i % w, Math.floor(i / w), [10, 8, 30, 12]) ? [0, 0, 0, 255] : [255, 230, 0, 255])).flat(), w, h)!;
  expect([yellow.w, yellow.h].map(Math.round)).toEqual([20, 4]);
  expect([traceLogo(image(() => 0), w, h), traceLogo(new Array(w * h * 4).fill(0), w, h)]).toEqual([null, null]);
});

it('작은 그림은 쪽의 명령을 그대로 그린다: 선의 굵기와 파선과 채움, 빗금은 건너뛰고 글의 자리에는 띠를 놓는다', () => {
  const log: string[] = [];
  const say = (name: string) => (...a: unknown[]): void => void log.push(`${name} ${a.map((v) => (Array.isArray(v) ? `[${v}]` : typeof v === 'number' ? Number(v.toFixed(3)) : v)).join(' ')}`.trim());
  const ctx = { fillStyle: '', strokeStyle: '', lineWidth: 0, lineCap: '', lineJoin: '', ...Object.fromEntries(['setTransform', 'fillRect', 'beginPath', 'moveTo', 'lineTo', 'bezierCurveTo', 'closePath', 'fill', 'setLineDash'].map((n) => [n, say(n)])), stroke: () => log.push(`stroke ${ctx.lineWidth} ${ctx.strokeStyle}`) };
  const page = new Page(100, 50);
  page.pen(0.13, [2, 1], 0.4);
  page.line([10, 10], [20, 10]);
  page.pen(2);
  page.fill([[0, 0, 5, 0, 5, 5]]);
  page.shade([[0, 0, 5, 0, 5, 5]], 1, 1, 0.1);
  page.arc([10, 10], 5, 0, 45);
  page.put('BT 1 0 0 1 30 20 Tm /F1 10 Tf (A\\)B) Tj /F2 10 Tf <0102> Tj ET');
  paintPage(ctx as never, page.body(), 100, 50, 0.5);
  expect(log.filter((l) => !l.startsWith('beginPath'))).toEqual([
    'setTransform 0.5 0 0 -0.5 0 25', 'fillRect 0 0 100 50',
    'setLineDash [2,1]', 'moveTo 10 10', 'lineTo 20 10', 'stroke 1.2 rgb(102,102,102)',
    'setLineDash []', 'moveTo 0 0', 'lineTo 5 0', 'lineTo 5 5', 'fill evenodd',
    'moveTo 15 10', 'bezierCurveTo 15 11.326 14.473 12.598 13.536 13.536', 'stroke 2 rgb(0,0,0)',
    'setTransform 0.5 0 0 -0.5 15 15', 'fillRect 0 1 34.5 5.2', 'setTransform 0.5 0 0 -0.5 0 25',
  ]);
});
