/** 공정표를 파일의 일로 적기(103차 — src/ifc/write/taskwrite.ts). 저장한 글을 줄마다 풀어 손으로 적은 답과 견준다. 무작위로 고쳐 가며 견준 것은 README에 있다 */
import { expect, it } from 'vitest';
import type { EditCommand, TaskWrite } from '../../../src/contracts/edit';
import { restOf } from '../../../src/app/plancal';
import { planOf } from '../../../src/app/planbook';
import { dayOf, dayText } from '../../../src/app/plandays';
import type { TaskPlan } from '../../../src/contracts';
import { durationText } from '../../../src/ifc/write/taskwrite';
import { client, file, utf8 } from '../../app/house';

const day = (m: number, d: number): number => dayOf(2026, m, d)!;
const open = async (text: string) => {
  const c = client();
  await c.open(1, 'a.ifc', utf8(text), { geometry: false }).done;
  const save = async (): Promise<string> => new TextDecoder().decode(new Uint8Array(await (await c.save({ zip: false, touchHeader: false })).file.arrayBuffer()));
  const ids = [...(await c.byGuid(['10', '11', '12'].map((g) => g.padStart(22, '0'))))];
  return { c, save, ids, read: () => c.query<TaskPlan>({ q: 'tasks' }) };
};
const lines = (text: string, type: string): string[] => [...text.matchAll(new RegExp(`^#\\d+=${type}\\((.*)\\);$`, 'gm'))].map((m) => m[1]!);
const house = (more = {}): string => file([10, 11, 12].map((g, i) => ({ g, name: `벽 ${i}`, at: [i * 2000, 0, 0], tail: '$' })), more);
const order = (tasks: TaskWrite[], more: Partial<Extract<EditCommand, { c: 'schedule' }>> = {}): EditCommand => ({ c: 'schedule', targets: [], name: '골조 공정', made: day(3, 1), tasks, ...more });
const base = (ids: number[]): TaskWrite[] => [
  { key: 'a', name: '1층 벽', start: day(3, 2), end: day(3, 6), long: 5, worked: true, job: 'build', before: [], items: [ids[0]!, ids[1]!] },
  { key: 'b', name: '2층 벽', start: day(3, 9), end: day(3, 13), long: 5, worked: true, job: 'build', before: [{ key: 'a', tie: 'FS', lag: 2 }], items: [ids[2]!] },
  { key: 'c', name: '벽 헐기', start: day(3, 20), end: day(3, 20), long: 1, worked: true, job: 'remove', before: [], items: [ids[0]!] },
];

it('작업 일정 · 요약 일 · 날 · 차례 · 부재 · 달력을 명세의 관계로 적고, 앱이 같은 것으로 다시 읽는다', async () => {
  const { c, save, ids, read } = await open(house({ schema: 'IFC4' }));
  await c.edit(order(base(ids), { rest: { name: '쉬는 날', week: [5, 6], days: [[day(5, 5), day(5, 5)], [day(9, 24), day(9, 26)]] } }));
  const text = await save();
  expect([lines(text, 'IFCTASK').length, lines(text, 'IFCWORKSCHEDULE').length, lines(text, 'IFCRELDECLARES').length, lines(text, 'IFCRELASSIGNSTOPRODUCT').length, lines(text, 'IFCRELASSIGNSTOPROCESS').length]).toEqual([4, 1, 1, 3, 1]);
  // 끝나는 날은 그날의 끝이고, 달력의 요일은 월요일이 1이다
  expect([lines(text, 'IFCTASKTIME')[1], lines(text, 'IFCRECURRENCEPATTERN'), lines(text, 'IFCWORKTIME').slice(1), lines(text, 'IFCLAGTIME')]).toEqual([
    "$,$,$,.WORKTIME.,'P5D','2026-03-02T00:00:00','2026-03-06T23:59:59',$,$,$,$,$,$,$,$,$,$,$,$,$",
    ['.WEEKLY.,$,(1,2,3,4,5),$,$,$,$,$'],
    ["$,$,$,$,'2026-05-05','2026-05-05'", "$,$,$,$,'2026-09-24','2026-09-26'"],
    ["$,$,$,IFCDURATION('P2D'),.NOTDEFINED."],
  ]);
  const said = await read();
  expect(planOf(said).tasks.map((t) => [t.name, dayText(t.start!), dayText(t.end!), t.job, t.items, t.before.length])).toEqual([['1층 벽', '2026-03-02', '2026-03-06', 'build', ids.slice(0, 2), 0], ['2층 벽', '2026-03-09', '2026-03-13', 'build', [ids[2]], 1], ['벽 헐기', '2026-03-20', '2026-03-20', 'remove', [ids[0]], 0]]);
  expect(restOf(said.calendars![0]!)).toEqual({ name: '쉬는 날', week: [5, 6], days: [[day(5, 5), day(5, 5)], [day(9, 24), day(9, 26)]] });
  c.dispose();
});

it('다시 적으면 앞에 적은 것을 고친다: 남은 일의 GlobalId는 그대로이고 없앤 일은 관계까지 사라지며, 되돌리면 연 파일 그대로다', async () => {
  const { c, save, ids } = await open(house({ schema: 'IFC4' }));
  const first = await save();
  await c.edit(order(base(ids), { rest: { name: '쉬는 날', week: [6], days: [] } }));
  const once = await save();
  await c.edit(order(base(ids), { rest: { name: '쉬는 날', week: [6], days: [] } }));
  expect(await save()).toBe(once);
  const [, b] = base(ids);
  await c.edit(order([{ ...b!, name: '2층 벽 고침', before: [], items: [ids[1]!] }]));
  const twice = await save();
  const guid = (text: string, name: string): string | undefined => lines(text, 'IFCTASK').find((l) => l.includes(name))?.slice(0, 24);
  const key = "'b',";
  expect([guid(twice, key), lines(twice, 'IFCTASK').length, lines(twice, 'IFCTASKTIME').length]).toEqual([guid(once, key), 2, 2]);
  expect(['IFCRELSEQUENCE', 'IFCLAGTIME', 'IFCRELASSIGNSTOPROCESS', 'IFCWORKCALENDAR', 'IFCWORKTIME', 'IFCRECURRENCEPATTERN'].map((t) => lines(twice, t).length)).toEqual([0, 0, 0, 0, 0, 0]);
  expect(lines(twice, 'IFCRELASSIGNSTOPRODUCT').map((l) => l.split(',').at(-1))).toEqual([`#${ids[1]}`]);
  await c.undo();
  await c.undo();
  expect(await save()).toBe(first);
  c.dispose();
});

it('대체 근무일은 일하는 때로 적고, 일마다 고른 달력(104차)은 그 일들에 건다. 다시 읽으면 일마다의 달력이고, 고쳐 적으면 쓰지 않는 달력이 사라진다', async () => {
  for (const schema of ['IFC4', 'IFC4X3_ADD2']) {
    const { c, save, ids, read } = await open(house({ schema }));
    const first = await save();
    const tasks = base(ids).map((t) => (t.key === 'a' ? t : { ...t, cal: '양생' }));
    const cmd = order(tasks, { rest: { name: '쉬는 날', week: [5, 6], days: [], work: [[day(5, 9), day(5, 9)]] }, calendars: [{ name: '양생', week: [], days: [[day(5, 5), day(5, 5)]] }, { name: '안 씀', week: [6], days: [] }] });
    await c.edit(cmd);
    const text = await save();
    expect([lines(text, 'IFCWORKCALENDAR').map((l) => /'([^']*)',\$,\$,'([^']*)'/.exec(l)!.slice(2)), lines(text, 'IFCRECURRENCEPATTERN').map((l) => l.slice(0, 26)), lines(text, 'IFCWORKTIME').map((l) => l.split(',').slice(-2).join())]).toEqual([[['opencad-ifc.plan'], [expect.stringMatching(/^opencad-ifc\.plan:/)]], ['.WEEKLY.,$,(1,2,3,4,5),$,$,', '.WEEKLY.,$,(1,2,3,4,5,6,7)'].map((x) => x.slice(0, 26)), ['$,$', "'2026-05-09','2026-05-09'", '$,$', "'2026-05-05','2026-05-05'"]]);
    const said = await read();
    const name = new Map(said.tasks.map((t) => [t.id, t.name]));
    expect(said.calendars!.map((x) => [restOf(x), x.odd, x.tasks!.map((t) => name.get(t))])).toEqual([
      [{ name: '쉬는 날', week: [5, 6], days: [], work: [[day(5, 9), day(5, 9)]] }, undefined, ['골조 공정', '1층 벽']],
      [{ name: '양생', week: [], days: [[day(5, 5), day(5, 5)]] }, undefined, ['2층 벽', '벽 헐기']],
    ]);
    await c.edit(cmd);
    expect(await save()).toBe(text);
    await c.edit(order(base(ids).slice(0, 1).map((t) => ({ ...t, cal: '양생' })), { calendars: [{ name: '양생', week: [6], days: [] }] }));
    const next = await read();
    expect([next.calendars!.map((x) => [x.name, x.week, x.days, x.tasks!.length]), lines(await save(), 'IFCWORKTIME').length]).toEqual([[['양생', [6], [], 1]], 1]);
    for (let i = 0; i < 3; i++) await c.undo();
    expect(await save()).toBe(first);
    c.dispose();
  }
});

it('IFC2X3은 날을 IfcScheduleTimeControl에, 지연을 초로 적는다. 파일에 있던 일에는 부재만 더 잇는다', async () => {
  const { c, save, ids, read } = await open(house({ schema: 'IFC2X3' }));
  await c.edit(order(base(ids).slice(0, 2), { rest: { name: '쉬는 날', week: [6], days: [] } }));
  const text = await save();
  expect([lines(text, 'IFCCALENDARDATE').includes('6,3,2026'), lines(text, 'IFCRELSEQUENCE')[0]!.split(',').slice(-2), lines(text, 'IFCRELASSIGNSTASKS').length]).toEqual([true, ['172800.', '.FINISH_START.'], 3]);
  const before = (await read()).tasks.find((t) => t.name === '2층 벽')!;
  await c.edit(order([{ key: 'x', at: before.id, name: '다른 이름', job: 'build', before: [], items: [ids[0]!, ids[2]!] }]));
  const after = (await read()).tasks.find((t) => t.id === before.id)!;
  expect([after.name, after.start, after.items.toSorted((a, b) => a - b), (await read()).tasks.length]).toEqual(['2층 벽', '2026-03-09', [ids[0], ids[2]], 3]);
  c.dispose();
});

it('기간의 글: 하루가 안 되는 지연과 앞당김', () => {
  expect([0, 2, 0.5, 1.25, -2, 1 / 1440].map(durationText)).toEqual(['P0D', 'P2D', 'PT12H', 'P1DT6H', '-P2D', 'PT1M']);
});

it('IFC2X3에서는 실제로 한 날(110차)을 일을 건 관계의 IfcScheduleTimeControl에 적고 다시 읽는다', async () => {
  const { c, save, ids, read } = await open(house({ schema: 'IFC2X3' }));
  await c.edit(order(base(ids)));
  const before = await save();
  const { id: at } = (await read()).tasks.find((t) => t.name === '1층 벽')!;
  await c.edit(order([{ key: 'x', at, name: '', job: 'build', before: [], items: [], real: { from: day(3, 4), to: day(3, 9), share: 1, seen: day(3, 31) } }]));
  const task = (await read()).tasks.find((t) => t.id === at)!;
  expect([task.start?.slice(0, 10), task.realStart?.slice(0, 10), task.realEnd?.slice(0, 10), lines(await save(), 'IFCSCHEDULETIMECONTROL').filter((l) => l.endsWith(',1.')).length]).toEqual(['2026-03-02', '2026-03-04', '2026-03-09', 1]);
  await c.undo();
  expect(await save()).toBe(before);
  c.dispose();
});

it('파일의 일에 실제로 한 날과 마친 몫을 적는다(110차): 계획의 날은 그대로이고, 다른 일과 함께 쓰던 날은 떼어 적으며, 되돌리면 연 파일 그대로다', async () => {
  const text = house({ schema: 'IFC4' }).replace('ENDSEC;\nEND-ISO', `#9001=IFCTASKTIME('함께',$,$,.WORKTIME.,'P5D','2026-03-02T08:00:00','2026-03-06T17:00:00',$,$,$,$,$,$,$,$,$,$,$,$,$);\n#9002=IFCTASK('${'t'.padStart(22, '0')}',$,'벽',$,$,$,$,$,$,.F.,$,#9001,.CONSTRUCTION.);\n#9003=IFCTASK('${'u'.padStart(22, '0')}',$,'보',$,$,$,$,$,$,.F.,$,#9001,.CONSTRUCTION.);\nENDSEC;\nEND-ISO`);
  const { c, save, read } = await open(text);
  const first = await save();
  const real = (at: number, from: number, to: number | undefined, share: number): TaskWrite => ({ key: String(at), at, name: '', job: 'build', before: [], items: [], real: { from, ...(to === undefined ? {} : { to }), share, seen: day(3, 31) } });
  await c.edit(order([real(9002, day(3, 3), undefined, 1 / 3)]));
  const once = await save();
  // 함께 쓰던 날은 그대로 남고, 새로 적은 것에 계획의 날과 이름이 옮겨져 있다
  expect(lines(once, 'IFCTASKTIME')).toEqual(["'함께',$,$,.WORKTIME.,'P5D','2026-03-02T08:00:00','2026-03-06T17:00:00',$,$,$,$,$,$,$,$,$,$,$,$,$", "'함께',$,$,.WORKTIME.,'P5D','2026-03-02T08:00:00','2026-03-06T17:00:00',$,$,$,$,$,$,$,'2026-03-31T23:59:59',$,'2026-03-03T00:00:00',$,$,0.3333"]);
  await c.edit(order([real(9002, day(3, 3), day(3, 9), 1)]));
  expect([lines(await save(), 'IFCTASKTIME').length, (await read()).tasks.map((t) => [t.name, t.realStart, t.realEnd])]).toEqual([2, [['벽', '2026-03-03T00:00:00', '2026-03-09T23:59:59'], ['보', undefined, undefined]]]);
  await c.undo();
  await c.undo();
  expect(await save()).toBe(first);
  c.dispose();
});
