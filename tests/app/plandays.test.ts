/** 공정의 날과 표 읽기(102차 — plandays.ts · plancsv.ts · planbook.ts). 앱도 모형도 띄우지 않는다. 모형에 잇는 것은 plans.test.ts */
import { expect, it } from 'vitest';
import { flawOf, planIn, planOf, withKept } from '../../src/app/planbook';
import { guessColumns, tasksIn, tieIn } from '../../src/app/plancsv';
import { calendarOf, calendarsOf, restDays, restIn, restLeft, restText } from '../../src/app/plancal';
import { dayOf, dayText, daysIn, early, isWeekend, ordersOf, rangeOf, weekOf } from '../../src/app/plandays';
import { cellsOf } from '../../src/app/pricelist';

const day = (s: string): number => Date.parse(`${s}T00:00:00Z`) / 86_400_000;
const said = (s: string): string[] => Object.values(daysIn(s) ?? {}).map(dayText);
const table = (text: string): string[][] => cellsOf(text);

it('여러 꼴의 날을 읽고, 없는 날은 날이 아니다', () => {
  const all = ['2026-03-02', '2026/3/2', '2026. 3. 2.', '2026년 3월 2일 (월)', '20260302', 'Mon 2 March 2026', '02-Mar-26', 'March 2nd, 2026', '2. März 2026', '46083', '2026-03-02T23:30:00-05:00', '２０２６年３月２日'];
  expect(all.filter((s) => new Set(said(s)).size !== 1 || said(s)[0] !== '2026-03-02')).toEqual([]);
  expect(['2026-02-30', '31.11.2026', '5일', '12345678', 'TBD', '1026-03-02'].map(said)).toEqual([[], [], [], [], [], []]);
  // 두 자리 해는 앞에도 뒤에도 올 수 있다
  expect(daysIn('26.03.02')).toEqual({ ymd: day('2026-03-02'), dmy: day('2002-03-26') });
});

it('월과 일의 차례는 모두 읽을 수 있는 것이 하나뿐일 때만 안다', () => {
  expect([ordersOf(['3/4/2026', '3/25/2026']), ordersOf(['3/4/2026', '25/3/2026']), ordersOf(['3/4/2026', '5/6/2026']), ordersOf(['3/3/2026', '2026-05-06']), ordersOf(['13/25/2026'])]).toEqual([['mdy'], ['dmy'], ['dmy', 'mdy'], ['dmy'], ['ymd', 'dmy', 'mdy'].slice(0, 1)]);
});

it('주는 월요일부터이고 해를 넘는다. 끝이 다음 날 0시이면 기간을 보고 하루를 뺀다', () => {
  expect(['2026-12-28', '2027-01-03', '1969-12-29'].map((d) => dayText(weekOf(day(d))))).toEqual(['2026-12-28', '2026-12-28', '1969-12-29']);
  expect(['2026-03-06', '2026-03-07', '2026-03-08'].map((d) => isWeekend(day(d)))).toEqual([false, true, true]);
  const of = (start: string, end: string, long?: string): string[] => Object.values(rangeOf({ start, end, long })).map(dayText);
  expect([
    of('2026-03-02T00:00:00', '2026-03-07T00:00:00', 'P5D'),
    // 기간이 없거나 두 때의 사이와 다르면 적힌 날이 마지막 날이다
    of('2026-03-02T00:00:00', '2026-03-07T00:00:00'),
    of('2026-03-02T00:00:00', '2026-03-06T00:00:00', 'P5D'),
    of('2026-03-02T08:00:00', '2026-03-06T17:00:00Z', 'PT40H'),
  ]).toEqual([['2026-03-02', '2026-03-06'], ['2026-03-02', '2026-03-07'], ['2026-03-02', '2026-03-06'], ['2026-03-02', '2026-03-06']]);
  expect([rangeOf({ start: '2026-13-01' }), dayOf(2026, 2, 29)]).toEqual([{}, undefined]);
});

it('앞선 일의 글에서 관계와 지연을 읽고, 며칠이나 이른지 센다', () => {
  expect(['3', '3FS+2d', '3SS-1 wk', '12EA+3 Tage', '3FF+50%', '3+2일', '2층 벽', '4AA'].map(tieIn)).toEqual([{ key: '3', tie: 'FS' }, { key: '3', tie: 'FS', lag: 2 }, { key: '3', tie: 'SS', lag: -7 }, { key: '12', tie: 'FS', lag: 3 }, { key: '3', tie: 'FF', lag: null }, { key: '3', tie: 'FS', lag: 2 }, { key: '2층 벽', tie: 'FS' }, { key: '4', tie: 'SS' }]);
  const [a, b] = [{ start: 10, end: 20 }, { start: 18, end: 25 }];
  // 끝난 날에 시작하는 것은 거꾸로가 아니다
  expect([early(a, b, 'FS'), early(a, { start: 20, end: 25 }, 'FS'), early(a, b, 'SS'), early(a, b, 'SS', 10), early(a, b, 'FF', 7), early(a, b, 'SF'), early(a, b, 'FS', -1)]).toEqual([2, 0, 0, 2, 2, 0, 0]);
});

it('다른 프로그램의 표에서 열을 알아보고, 읽지 못한 것과 찾지 못한 앞선 일을 말한다', () => {
  expect([
    guessColumns(['ID', 'Task Name', 'Duration', 'Start', 'Finish', 'Predecessors']),
    guessColumns(['순번', '공종', '착수일', '완료일', '선행 작업', '층']),
    guessColumns(['Nr.', 'Vorgangsname', 'Dauer', 'Anfang', 'Ende', 'Vorgänger']),
    guessColumns(['名称', '開始', '終了', '先行', 'Baseline Start']),
  ]).toEqual([{ id: 0, name: 1, start: 3, end: 4, before: 5 }, { id: 0, name: 1, start: 2, end: 3, before: 4, floor: 5 }, { id: 0, name: 1, start: 3, end: 4, before: 5 }, { name: 0, start: 1, end: 2, before: 3 }]);
  const cells = table('ID;Task Name;Start;Finish;Predecessors;GlobalId\n1;"기초; 타설";02.03.2026;06.03.2026;;0000000000000000000011\n2;기둥;09.03.2026;곧;1;\n3;기존 벽 철거;;13.03.2026;기초; 타설;\n4;보;16.03.2026;20.03.2026;1FS+2d,99;\n;;;;;');
  const got = tasksIn(cells, guessColumns(cells[0]!));
  // 넷째 줄은 따옴표 없는 세미콜론 때문에 앞선 일이 「기초」까지만 들었다
  expect([got.orders, got.bad, got.lost]).toEqual([['dmy'], [{ line: 3, what: 'end', text: '곧' }], [{ task: '기존 벽 철거', text: '기초' }, { task: '보', text: '99' }]]);
  expect(got.tasks.map((t) => [t.name, t.start && dayText(t.start), t.end && dayText(t.end), t.job, t.before, t.picks.length, flawOf(t)])).toEqual([
    ['기초; 타설', '2026-03-02', '2026-03-06', 'build', [], 1, undefined],
    ['기둥', '2026-03-09', undefined, 'build', [{ id: '1', tie: 'FS' }], 0, 'end'],
    ['기존 벽 철거', undefined, '2026-03-13', 'remove', [], 0, 'start'],
    ['보', '2026-03-16', '2026-03-20', 'build', [{ id: '1', tie: 'FS', lag: 2 }], 0, undefined],
  ]);
  // 월과 일을 가릴 수 없는 표: 고르기 전에는 비우고, 틀렸다고 하지 않는다
  const vague = table('이름,시작,끝\n벽,3/4/2026,5/4/2026\n보,2026-05-06,2026-05-07');
  const [blind, told] = [tasksIn(vague, guessColumns(vague[0]!)), tasksIn(vague, guessColumns(vague[0]!), 'dmy')];
  expect([blind.orders, blind.bad, blind.tasks.map((t) => t.start && dayText(t.start)), told.tasks.map((t) => t.end && dayText(t.end))]).toEqual([['dmy', 'mdy'], [], [undefined, '2026-05-06'], ['2026-04-05', '2026-05-07']]);
});

it('파일의 일에서 요약 일을 빼고, 기억한 규칙은 얹고, 꼴이 아닌 것은 버린다', () => {
  const fact = { path: [], number: '', items: [] as number[] };
  const plan = planOf({
    schedules: [],
    tasks: [
      { ...fact, id: 1, guid: 'A', name: '공사', type: '', whole: true },
      { ...fact, id: 2, guid: 'B', name: '벽', path: ['공사', '1층'], type: 'CONSTRUCTION', realStart: '2026-03-02', realEnd: '2026-03-04', items: [7] },
      { ...fact, id: 3, guid: 'C', name: '', number: '1.3', type: 'DEMOLITION', start: '2026-03-02' },
      { ...fact, id: 4, guid: '', name: '상량', type: '', milestone: true, end: '2026-04-01T09:00:00' },
    ],
    links: [{ from: 2, to: 3, type: 'START_START', lag: null }, { from: 3, to: 4, type: 'NOTDEFINED' }],
  });
  expect(plan.tasks.map((t) => [t.id, t.name, t.job, t.start && dayText(t.start), t.end && dayText(t.end), t.before])).toEqual([
    ['B', '1층 > 벽', 'build', '2026-03-02', '2026-03-04', []],
    ['C', '1.3', 'remove', '2026-03-02', undefined, [{ id: 'B', tie: 'SS', lag: null }]],
    ['#4', '상량', 'none', '2026-04-01', '2026-04-01', [{ id: 'C', tie: 'FS' }]],
  ]);
  const kept = planIn(JSON.parse(JSON.stringify({ ...plan, spread: true, tasks: [{ ...plan.tasks[0], start: 1, job: 'remove', rules: [{ kind: 'wall', floor: ' ', x: 1 }] }, { id: '' }, 3] })))!;
  expect(withKept(plan, kept).tasks[0]).toEqual({ ...plan.tasks[0], job: 'remove', rules: [{ kind: 'wall' }] });
  expect([kept.tasks.length, planIn({ from: 'x', tasks: [] }), planIn(null)]).toEqual([1, undefined, undefined]);
});

it('쉬는 날(103차): 해부터 적은 줄만 읽고, 겹친 기간은 잇고, 일하는 날로 세고 되짚는다. 요일을 모두 쉬게 하지는 않는다', () => {
  const got = restDays('2026-05-05 어린이날\r\n2026. 9. 24 ~ 2026년 9월 26일 추석\n\n2026/9/26\n5/5\n2026-02-30\n2026-05-05 ~ 2026-05-01');
  expect([got.days.map((d) => d.map(dayText)), got.bad.map((b) => b.line)]).toEqual([[['2026-05-05', '2026-05-05'], ['2026-09-24', '2026-09-26']], [5, 6, 7]]);
  const cal = calendarOf({ week: [5, 6], days: [[day('2026-03-04'), day('2026-03-05')]] })!;
  // 3월 2일은 월요일이다
  expect([cal.works(day('2026-03-02'), day('2026-03-08')), cal.works(day('2026-03-07'), day('2026-03-08')), dayText(cal.back(day('2026-03-09'), 2)), cal.rests(day('2026-03-06'))]).toEqual([3, 0, '2026-03-03', false]);
  expect([restIn({ week: [0, 1, 2, 3, 4, 5, 6], days: [] }), restIn({ week: [6, 6, 9], days: [[5, 3]] }), calendarOf(undefined)]).toEqual([undefined, { week: [6], days: [] }, undefined]);
  // 앞당김 이틀: 달력을 모르면 닷새까지 늘려 잡고, 알면 일하는 날로 이틀이다
  const [a, b] = [{ start: day('2026-03-02'), end: day('2026-03-09') }, { start: day('2026-03-02'), end: day('2026-03-20') }];
  expect([early(a, b, 'FS', -2), early(a, b, 'FS', -2, cal.back)]).toEqual([2, 1]);
});

it('대체 근무일은 쉬는 요일과 쉬는 날을 이기고, 일마다 고른 달력은 일정의 쉬는 날을 이어받지 않는다(104차)', () => {
  const [mon, sat] = [day('2026-03-02'), day('2026-03-07')];
  const rest = { week: [5, 6], days: [[mon, mon + 2] as [number, number]], work: [[mon + 1, mon + 1], [sat, sat]] as [number, number][] };
  const cal = calendarOf(rest)!;
  expect([[0, 1, 2, 3, 4, 5, 6].map((i) => cal.rests(mon + i)), cal.works(mon, sat + 1), restLeft(rest), restText(rest).endsWith('(일하는 날: 2026-03-03, 2026-03-07)')]).toEqual([[true, false, true, false, false, false, true], 4, [[mon, mon], [mon + 2, mon + 2]], true]);
  const task = { id: 't', name: '양생', job: 'none', before: [], rules: [], picks: [], cal: '양생' };
  // 없는 달력을 고른 일과 이름이 겹친 달력은 받지 않는다
  const plan = planIn({ from: 'own', tasks: [task, { ...task, id: 'u', cal: '없음' }, { ...task, id: 'v', cal: undefined }], rest, calendars: [{ name: '양생', week: [], days: [] }, { name: '양생', week: [6] }, { name: ' ' }] })!;
  const of = calendarsOf(plan);
  expect([plan.calendars, plan.tasks.map((t) => [t.cal, of(t)!.works(mon, sat + 1)])]).toEqual([[{ name: '양생', week: [], days: [] }], [['양생', 7], [undefined, 4], [undefined, 4]]]);
  // 일정에 쉬는 날이 없으면 고르지 않은 일의 쉬는 날은 모른다
  expect([calendarsOf({ calendars: plan.calendars! })({}), planIn(JSON.parse(JSON.stringify(plan)))]).toEqual([undefined, plan]);
});
