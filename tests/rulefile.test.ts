/** 규칙을 한 파일로(129차 — src/app/rulefile.ts): 담는 것과 담지 않는 것, 꼴이 아닌 줄의 수, 내 것과 다른 것, 바꾼 것. 고르는 칸은 tests/app/liftdesk.test.ts */
import { expect, it } from 'vitest';
import { filledIn, gapsOf, packRules, parseRules, type RuleSets, takenIn } from '../src/app/rulefile';

const same = (s: string): string => s;
const MINE: RuleSets = {
  space: { rules: [{ what: '분전반', side: 'front', deep: 1, wide: 0.8, high: [0, 2] }], shut: true },
  reach: { rules: [{ what: '감지기', rooms: '', way: 'round', reach: 6, block: 'wall' }], low: 1.8 },
  hang: { rows: [{ what: '배관', to: 0.05, gap: 2 }, { what: '배관', from: 0.05, gap: 3 }], tip: 0.3, loads: [{ what: '배관', from: 0.1, to: 0.1, wall: 0.0045, stuff: 7850, fill: 1000, most: 250 }, { what: '덕트', kgm: 12.5 }], hefts: [{ what: '밸브', kg: 18 }], bear: 200 },
  lift: { what: '보', charts: [{ name: '붐 30', near: 3, rows: [{ r: 6, kg: 25_000, high: 29 }, { r: 12, kg: 10_500 }] }], hook: 300, use: 0.8, cranes: [{ name: 'A', x: 1, y: 2, z: 0, charts: ['붐 30'] }], floors: '2층', zones: [{ name: '앞마당', z: 0, ring: [[0, 0], [9, 0], [9, 9]] }], hands: [{ crane: 'A', what: '보' }], over: 12 },
};
it('저장하면 현장의 것과 이름은 담지 않고, 다시 열면 그대로다', () => {
  const text = packRules(MINE);
  const back = parseRules(`\ufeff${text}`)!;
  const { cranes: _, floors: __, zones: ___, hands: ____, over: _____, ...lift } = MINE.lift!;
  expect([back, /앞마당|2층|cranes|hands/.test(text)]).toEqual([{ sets: { ...MINE, lift }, bad: 0, strange: 0, later: false }, false]);
  expect([filledIn(MINE), filledIn({ lift: { floors: '2층' }, space: {} })]).toEqual([['space', 'reach', 'hang', 'lift'], []]);
  // 피트 파일의 창에서 보아도 같은 것은 같다
  for (const unit of [1, 0.001, 0.3048]) expect((['space', 'reach', 'hang', 'lift'] as const).flatMap((k) => gapsOf(k, MINE, back.sets, unit, same))).toEqual([]);
});
it('꼴이 아닌 줄은 통째로 버리고 센다. 한 칸이 빠지면 뜻이 달라지는 줄도, 글 칸이 되읽지 못할 이름도, 같은 줄이 둘인 것도', () => {
  const rule = { what: '분전반', side: 'front', deep: 1 };
  const file = (rules: unknown, more: object = {}): string => JSON.stringify({ app: 'opencad-ifc', kind: 'rules', version: 1, rules, ...more });
  const got = parseRules(file({
    space: { rules: [rule, { ...rule, wide: -1 }, { ...rule, side: '위쪽' }, rule, { ...rule, what: '가 | 나' }, { ...rule, what: '다른 칸', later: 1 }], skip: 3, shut: true },
    hang: { rows: '없음', tip: 999 }, lift: { charts: [{ name: '붐', rows: [{ r: 5, kg: 100 }, { r: 9, kg: -1 }] }], hook: 0, cranes: [] }, reach: 7, 다른것: {},
  }, { version: 2 }))!;
  expect(got).toEqual({ sets: { space: { rules: [rule], shut: true }, lift: { hook: 0 } }, bad: 10, strange: 2, later: true });
  expect([parseRules('{'), parseRules('[]'), parseRules(file([])), parseRules(JSON.stringify({ app: 'opencad-ifc', kind: 'drawing-sets', sets: [] }))]).toEqual([null, null, null, null]);
});
it('다른 것은 줄마다: 내 것에만 있는 줄과 파일에만 있는 줄과 차례, 값은 앞뒤로. 바꾸면 현장의 것은 내 것이 남는다', () => {
  const theirs: RuleSets = { ...MINE, hang: { ...MINE.hang!, tip: undefined as never, rows: [...MINE.hang!.rows!].reverse(), loads: MINE.hang!.loads!.slice(0, 1) }, lift: { ...MINE.lift!, use: 0.75, charts: [{ name: '붐 30', near: 3, rows: [{ r: 6, kg: 25_000, high: 29 }, { r: 12, kg: 9000 }] }], cranes: [] } };
  expect(gapsOf('hang', MINE, theirs, 0.001, same)).toEqual([{ label: '종류와 크기마다의 간격', moved: true }, { label: '끝과 기기에서 첫 행거까지 (mm)', one: ['300', ''] }, { label: '관마다의 무게 (kg/m, kg)', gone: ['덕트 | * | 12.5'] }]);
  expect(gapsOf('lift', MINE, theirs, 1, same)).toEqual([{ label: '정격 표 (m, t)', gone: ['[붐 30] 12 | 10.5'], more: ['[붐 30] 12 | 9'] }, { label: '정격에서 쓸 몫', one: ['80%', '75%'] }]);
  const next = takenIn('lift', MINE, parseRules(packRules(theirs))!.sets);
  expect([next.use, next.charts![0]!.rows[1]!.kg, next.cranes, next.floors, next.hands]).toEqual([0.75, 9000, MINE.lift!.cranes, '2층', MINE.lift!.hands]);
});
