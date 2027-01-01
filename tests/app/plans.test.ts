/**
 * 공정표(102차 — planjobs.ts · plansheet.ts · restgauge.ts, 파일의 일은 ifc/model/tasks.ts). 골조와 일은 표(mm)에서 짓고 형상과 일은 진짜 모델 워커가 읽는다. 답은 그 표에서 손으로 셈한 것이다. 날과 CSV는 plandays.test.ts, 창과 날짜 막대는 plandesk.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { lumpOf } from '../../src/app/moldgauge';
import { frameTasks, planOf, withKept, type Plan, type Task } from '../../src/app/planbook';
import { toEnd } from '../../src/app/plancut';
import { dayText } from '../../src/app/plandays';
import { linked, planBound, planMade } from '../../src/app/plandlg';
import { tasksToWrite } from '../../src/app/plantasks';
import { planSite, stateOn, type PlanFound, type PlanSite } from '../../src/app/planjobs';
import type { PlanBoard } from '../../src/app/plansheet';
import { held, hullOf, restsOf, standing, within } from '../../src/app/restgauge';
import { compareTable } from '../../src/app/revise';
import { openRevision } from '../../src/app/revision';
import { Visibility } from '../../src/app/visibility';
import { client, file, G, utf8, type Part } from './house';
import { opened, type Opened } from './modelcheck';

const C = '콘크리트 C24';
const box = (g: number, cls: string, at: [number, number, number], size: [number, number, number], more: Partial<Part> = {}): Part => ({ g, cls, name: `부재 ${g}`, at, size, material: C, ...more });
/** 기둥 둘, 그 사이의 보, 보와 기둥 위의 바닥판, 2층 기둥, 벽돌벽, 창 */
const HOUSE: Part[] = [
  box(1, 'IFCCOLUMN', [0, 0, 0], [400, 400, 2800]), box(2, 'IFCCOLUMN', [5000, 0, 0], [400, 400, 2800]),
  box(3, 'IFCBEAM', [400, 50, 2300], [4600, 300, 500]),
  box(4, 'IFCSLAB', [0, 0, 2800], [5400, 2000, 200]),
  box(5, 'IFCCOLUMN', [0, 0, 0], [400, 400, 2000], { storey: 2 }),
  box(6, 'IFCWALL', [1000, 1500, 0], [3000, 200, 2800], { material: '시멘트벽돌', props: [['LoadBearing', 'IFCBOOLEAN(.F.)']], cuts: [{ g: 506, at: [500, -10, 900], size: [1000, 220, 1200] }] }),
];
const no = (): boolean => false;
const day = (s: string): number => Date.parse(`2026-${s}T00:00:00Z`) / 86_400_000;
const said = (d: number | undefined): string | undefined => (d === undefined ? undefined : dayText(d).slice(5));
/** 일 하나: 세우는 날들과 규칙이나 고른 부재 */
const task = (id: string, from: string, to: string, has: Partial<Task> | number[], more: Partial<Task> = {}): Task => ({ id, name: id, start: day(from), end: day(to), job: 'build', before: [], rules: [], picks: Array.isArray(has) ? has.map(G) : [], ...(Array.isArray(has) ? {} : has), ...more });
/** 파일에 일들을 끼운다. `@3`은 g가 3인 부재나 구역 */
const withTasks = (text: string, lines: readonly string[]): string => {
  const at = (g: string): string => new RegExp(`#(\\d+)=IFC\\w+\\('${G(Number(g))}'`).exec(text)![1]!;
  return text.replace(/ENDSEC;\s*END-ISO/, (m) => `${lines.join('\n').replace(/@(\d+)/g, (_, g: string) => `#${at(g)}`)}\n${m}`);
};
const all: Opened[] = [];
afterAll(() => all.forEach((o) => o.c.dispose()));
async function load(text: string): Promise<{ o: Opened; host: CutHost; counted: Counted; site: PlanSite }> {
  const o = await opened(text);
  all.push(o);
  const host: CutHost = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
  const counted = new Counted(host);
  return { o, host, counted, site: (await planSite(host, no, counted))! };
}
/** 요소마다의 g */
const named = async (o: Opened, site: PlanSite): Promise<(id: number) => number> => ((g) => (id: number) => Number(g[site.elements.findIndex((e) => e.id === id)]))(await o.c.guids(Uint32Array.from(site.elements, (e) => e.id)));
const board = (f: PlanFound, o: Opened): PlanBoard => planMade(f, o.index.lengthUnit, undefined, { prices: new Map([[`["stuff","${C}"]`, { by: 'volume' as const, price: 1000, waste: 0 }]]), floors: false }).board;

describe('골조 하나', () => {
  let o: Opened, host: CutHost, counted: Counted, site: PlanSite, g: (id: number) => number;
  beforeAll(async () => {
    ({ o, host, counted, site } = await load(file(HOUSE, { zones: [{ g: 40, name: 'A 구역', has: [1, 2] }] })));
    g = await named(o, site);
  });
  const link = (tasks: Task[], more: Partial<Plan> = {}): Promise<PlanFound> => linked(host, { site, plan: { from: 'own', tasks, ...more } });

  it('규칙은 넣은 것을 모두 만족하는 부재만 잇는다: 층 · 갈래 · 번호 · 재료 · 속성 · 구역', async () => {
    const mark = site.elements.find((e) => g(e.id) === 5)!.mark;
    const f = await link([
      task('층과 갈래', '03-02', '03-03', { rules: [{ floor: '1층', kind: 'column' }] }), task('번호', '03-02', '03-03', { rules: [{ mark: `없음, ${mark}`, floor: '2층' }] }), task('재료', '03-02', '03-03', { rules: [{ stuff: '벽돌' }] }),
      task('속성', '03-02', '03-03', { rules: [{ prop: 'Pset_WallCommon.LoadBearing', value: 'FALSE' }] }), task('구역', '03-02', '03-03', { rules: [{ zone: 'a 구역' }] }), task('두 규칙', '03-02', '03-03', { rules: [{ kind: 'beam' }, { kind: 'slab' }] }),
      task('틀린 층', '03-02', '03-03', { rules: [{ floor: '1F', kind: 'column' }] }), task('빈 규칙', '03-02', '03-03', { rules: [{}, { value: 'FALSE' }] }), task('없는 구역', '03-02', '03-03', { rules: [{ zone: 'B 구역' }] }),
    ]);
    expect(Object.fromEntries([...f.of].map(([k, l]) => [k, l.map(g).sort()]))).toEqual({ '층과 갈래': [1, 2], 번호: [5], 재료: [6], 속성: [6], 구역: [1, 2], '두 규칙': [3, 4], '틀린 층': [], '빈 규칙': [], '없는 구역': [] });
    expect([f.empty.length, f.free.length, f.shared.map((s) => g(s.id)).sort()]).toEqual([3, 0, [1, 2, 6]]);
  });

  it('받치는 것보다 먼저 서는 부재: 한쪽 기둥만 선 보, 기둥도 보도 없는 바닥판. 같은 일의 것과 언제 서는지 모르는 것은 말하지 않는다', async () => {
    // 1번 기둥 → 보 → 바닥판 → 2번 기둥(늦음) → 2층 기둥. 바닥판의 무게 중심은 보와 일에 없는 벽의 사이에 든다
    const f = await link([task('기둥 하나', '03-02', '03-04', [1]), task('보', '03-05', '03-06', [3]), task('바닥판', '03-09', '03-10', [4]), task('기둥 둘', '03-12', '03-13', [2]), task('2층', '03-16', '03-17', [5])]);
    expect(f.floating.map((x) => [g(x.id), said(x.from), said(x.to), x.need.map(g), x.bare])).toEqual([[3, '03-06', '03-11', [2], false]]);
    // 바닥판을 가장 먼저: 일에 없는 벽은 서 있을 수 있어 하나도 없다고는 하지 않고, 벽도 뒤에 서면 하나도 없는 것이다. 한쪽의 보와 기둥만으로는 모자라 벽이 설 때까지다
    const early = [task('바닥판', '03-02', '03-03', [4]), task('골조', '03-05', '03-06', [1, 2, 3, 5])];
    expect([(await link(early)).floating.length, (await link([...early, task('벽', '03-09', '03-10', [6])])).floating.map((x) => [g(x.id), said(x.from), said(x.to), x.bare])]).toEqual([1, [[4, '03-03', '03-08', true]]]);
    // 일에 없는 벽만으로는 무게 중심이 가장자리 밖이다
    expect((await link(early)).floating[0]!.bare).toBe(false);
    // 서 있던 기둥을 헐면 그 위의 것이 뜬다. 받친 것이 헐린 다음 날부터다
    const down = await link([task('철거', '04-01', '04-03', [2], { job: 'remove' }), task('보 철거', '04-20', '04-21', [3], { job: 'remove' })]);
    expect(down.floating.map((x) => [g(x.id), said(x.from), said(x.to)])).toEqual([[3, '04-04', '04-19']]);
    const [at, life] = [(s: string) => stateOn(down.lives.get(site.elements.find((e) => g(e.id) === 2)!.id), day(s)), (s: string) => stateOn({ up: { from: day('03-02'), to: day('03-04') }, down: { from: day('05-01'), to: day('05-02') } }, day(s))];
    expect([at('03-01'), at('04-01'), at('04-04'), life('03-01'), life('03-04'), life('04-30'), life('05-02'), life('05-03'), stateOn({ vague: true }, 1), stateOn(undefined, 1)]).toEqual(['up', 'removing', 'gone', 'later', 'doing', 'up', 'removing', 'gone', 'vague', 'free']);
  });

  it('주마다의 콘크리트와 금액은 일이 끝나는 주에, 고르면 일하는 날에 나눠 싣는다. 두 일에 든 부재는 한 번만', async () => {
    // 기둥 하나 0.448, 보 0.69, 바닥판 2.16. 3월 8일은 일요일, 12월 28일의 주는 해를 넘는다
    const tasks = [task('기둥', '03-05', '03-10', [1, 2]), task('기둥 타설', '03-11', '03-12', [1, 2], { before: [{ id: '기둥', tie: 'FS' }] }), task('보', '03-10', '03-20', [3], { before: [{ id: '기둥 타설', tie: 'FS' }, { id: '기둥', tie: 'SS', lag: null }] }), task('바닥판', '12-28', '12-31', [4]), { ...task('벽', '03-05', '03-04', [6]) }, { ...task('2층', '03-05', '03-06', [5]), end: undefined } as unknown as Task];
    const f = await link(tasks);
    const b = board(f, o);
    expect(b.weeks.map((w) => [said(w.day), w.built, w.concrete, w.cost, w.sum])).toEqual([['03-02', 0, 0, 0, 0], ['03-09', 2, 0.896, 896, 896], ['03-16', 1, 0.69, 690, 1586], ['12-28', 1, 2.16, 2160, 3746]]);
    expect([b.weekName(day('12-28')), b.total.concrete, b.left.count, b.left.concrete]).toEqual(['2026-12-28 ~ 2027-01-03', 3.746, 2, 0.32]);
    expect([f.backward.map((x) => [x.task.id, x.before.id, x.days]), f.unsure, f.flaws.map((x) => [x.task.id, x.flaw]), f.shared.length, f.weekend.length]).toEqual([[['보', '기둥 타설', 2]], 1, [['벽', 'order'], ['2층', 'end']], 2, 0]);
    // 보는 열하루 가운데 엿새가 둘째 주다. 부재의 수는 그대로 끝나는 주다
    const even = board(await link(tasks, { spread: true }), o);
    expect(even.weeks.map((w) => [said(w.day), w.built, w.concrete])).toEqual([['03-02', 0, 0], ['03-09', 2, Number((0.896 + (0.69 * 6) / 11).toPrecision(5))], ['03-16', 1, Number(((0.69 * 5) / 11).toPrecision(5))], ['12-28', 1, 2.16]]);
    const rows = b.csv();
    expect([rows.filter((r) => r[0] === '주').length, rows.find((r) => r[0] === '합계')!.slice(6, 9), rows.find((r) => r[0] === '일' && r[1] === '보')!.slice(3, 8), rows.filter((r) => r[0] === '날짜를 쓸 수 없는 일').map((r) => r[12])]).toEqual([4, [4, 3.746, b.total.mold], ['2026-03-10', '2026-03-20', '세움', 1, 0.69], ['끝나는 날이 시작하는 날보다 앞섬 · 1', '끝나는 날이 없음 · 1']]);
    // 콘크리트를 치는 구획에 날짜를 넣어 두었으면 그 날들도 적는다(130차)
    const cast = planMade(f, o.index.lengthUnit, undefined, undefined, [{ day: '2026-03-11', names: ['2층 바닥-2', '1층 기둥'], volume: 11.5, trucks: 3 }]).board;
    const shown = toEnd(cast.lay({ size: 2, wide: (s) => s.length }, { w: 40, h: Infinity }))!.flatMap((p) => p.signs!.flatMap((s) => s.texts.map((t) => t.text)));
    expect([cast.csv().filter((r) => r[0] === '콘크리트를 치는 날').map((r) => [r[1], r[3], r[7], r[12]]), ['콘크리트를 치는 날', '2026-03-11', '2층 바닥-2 · 1층 기둥'].filter((w) => !shown.includes(w))]).toEqual([[['2층 바닥-2 · 1층 기둥', '2026-03-11', 11.5, '차 3대']], []]);
    // 종이에도 놓인다: 막대 그림과 표들
    const pages = toEnd(b.lay({ size: 2, wide: (s) => s.length }, { w: 40, h: Infinity }))!;
    const words = pages.flatMap((p) => p.signs!.flatMap((s) => s.texts.map((t) => t.text)));
    expect(['일정', '주마다의 물량', '앞선 일보다 먼저 하는 일', '어느 일에도 들지 않은 부재', '두 일 이상에 든 부재', '2026-12-28 ~ 2027-01-03'].filter((w) => !words.includes(w))).toEqual(['어느 일에도 들지 않은 부재']);
  });

  it('쉬는 날을 넣으면 일하는 날에만 나눠 싣고, 쉬는 날에 걸친 일을 말한다. 파일에 적을 일은 그 날들로 센 기간이다', async () => {
    // 3월 7 · 8일은 토 · 일, 9일은 넣은 쉬는 날. 보 0.69는 6일(금)과 10일(화) 이틀이 두 주에 반씩이다
    const rest = { week: [5, 6], days: [[day('03-09'), day('03-09')] as [number, number]] };
    const f = await link([task('보', '03-06', '03-10', [3]), task('바닥판', '03-07', '03-08', [4])], { spread: true, rest });
    const b = board(f, o);
    expect(b.weeks.map((w) => [said(w.day), w.concrete])).toEqual([['03-02', 2.505], ['03-09', 0.345]]);
    expect([f.weekend.map((t) => t.id), f.resting.map((t) => t.id), b.csv()[0]!.at(-1), b.csv().filter((r) => r[0] === '일').map((r) => r.at(-1))]).toEqual([['바닥판'], ['바닥판'], '일하는 날의 수', [2, 0]]);
    const { cmd, tasks, links } = tasksToWrite(f, day('03-01'), { name: '공정', rest: '쉬는 날' });
    expect([tasks, links, cmd.tasks.map((t) => [t.long, t.worked, t.items.map(g)]), cmd.rest]).toEqual([2, 2, [[2, true, [3]], [2, undefined, [4]]], { name: '쉬는 날', ...rest }]);
  });

  it('일마다 고른 달력(104차)으로 나눠 싣고 쉬는 날에 걸친 일과 앞당김을 센다. 표는 어느 일이 어느 달력인지 적는다', async () => {
    const rest = { week: [5, 6], days: [], work: [[day('03-07'), day('03-07')] as [number, number]] };
    const calendars = [{ name: '쉼 없음', week: [], days: [] }];
    // 보는 6일(금) · 7일(토, 대체 근무) · 9일(월) 사흘이라 두 주에 2 : 1, 바닥판은 7 · 8일(토 · 일)을 다 일한다
    const slab = { ...task('바닥판', '03-07', '03-08', [4]), cal: '쉼 없음', before: [{ id: '보', tie: 'FS' as const, lag: -2 }] };
    const f = await link([task('보', '03-06', '03-09', [3]), slab], { spread: true, rest, calendars });
    const b = board(f, o);
    expect([b.weeks.map((w) => [said(w.day), w.concrete]), f.weekend, f.resting, b.csv()[0]!.slice(-2), b.csv().filter((r) => r[0] === '일').map((r) => r.slice(-2))]).toEqual([[['03-02', 2.62], ['03-09', 0.23]], [], [], ['일하는 날의 수', '달력'], [[3, ''], [2, '쉼 없음']]]);
    // 앞당김 이틀은 뒤의 일의 달력으로 센다: 쉬는 날이 없으니 7일부터 된다
    expect([f.backward.length, b.notes().filter((n) => n.startsWith('달력')), b.notes().find((n) => n.startsWith('쉬는 날:'))?.endsWith('(일하는 날: 2026-03-07)')]).toEqual([0, ['달력 쉼 없음: 쉬는 날 없음 — 바닥판'], true]);
    const { cmd } = tasksToWrite(f, day('03-01'), { name: '공정', rest: '쉬는 날' });
    expect([cmd.tasks.map((t) => [t.long, t.cal]), cmd.calendars, cmd.rest]).toEqual([[[3, undefined], [2, '쉼 없음']], calendars, { name: '쉬는 날', ...rest }]);
    // 고르지 않은 일만 있고 일정의 쉬는 날이 없으면 주말이라고도 하지 않는다
    expect((await link([slab, task('보', '03-07', '03-09', [3])], { calendars })).weekend).toEqual([]);
  });

  it('앞 판의 모형에 같은 일정을 이어, 주마다의 양이 얼마나 달라졌는지 적는다', async () => {
    counted.planning = { from: 'own', tasks: [task('기둥', '03-02', '03-03', [1, 2]), task('바닥판', '03-09', '03-10', [4])] };
    const past = HOUSE.filter((p) => p.g !== 5).map((p) => (p.g === 4 ? { ...p, size: [5400, 2000, 150] as [number, number, number] } : p));
    const rev = (await openRevision({ ...host, client: o.c }, { name: '앞.ifc', bytes: async () => utf8(file(past, { from: 5000 })), client }, false, () => undefined, no))!;
    const got = (await compareTable('plan', host, counted, rev, o.index.lengthUnit, no))!;
    rev.dispose();
    expect(got.changes.map((c) => c.key)).toEqual(['주마다의 물량']);
    expect(got.changes[0]!.how).toMatch(/^2026-03-09 ~ 03-15: .*1\.62 → 2\.16/);
  });
});

it('파일의 일과 앞뒤와 이어진 요소를 읽는다: 요약 일 · 쓰는 것과 만드는 것 · 층 · 구역 · 철거 · 실적. 규칙은 더하기만 한다', async () => {
  const text = withTasks(file(HOUSE, { zones: [{ g: 40, name: 'A', has: [1, 2] }] }), [
    `#9001=IFCTASK('${G(9001)}',$,'공사',$,$,$,$,$,$,.F.,$,$,$);`,
    `#9002=IFCTASKTIME($,$,$,$,'P3D','2026-03-02T00:00:00','2026-03-05T00:00:00',$,$,$,$,$,$,$,$,$,$,$,$,$);`,
    `#9003=IFCTASK('${G(9003)}',$,'기둥',$,$,'1.1',$,$,$,.F.,$,#9002,.CONSTRUCTION.);`,
    `#9004=IFCTASKTIME($,$,$,$,$,$,$,$,$,$,$,$,$,$,$,$,'2026-03-05T08:00:00+09:00','2026-03-06T17:00:00+09:00',$,$);`,
    `#9005=IFCTASK('${G(9005)}',$,'위층',$,$,$,$,$,$,.F.,$,#9004,$);`,
    `#9006=IFCTASK('${G(9006)}',$,'벽 헐기',$,$,$,$,$,$,.F.,$,$,.DISMANTLE.);`,
    `#9007=IFCRELNESTS('${G(9007)}',$,$,$,#9001,(#9005,#9003));`,
    `#9008=IFCRELASSIGNSTOPROCESS('${G(9008)}',$,$,$,(@40),$,#9003,$);`,
    `#9009=IFCRELASSIGNSTOPRODUCT('${G(9009)}',$,$,$,(#9005),$,@902);`,
    `#9010=IFCRELASSIGNSTOPROCESS('${G(9010)}',$,$,$,(@6),$,#9006,$);`,
    `#9011=IFCLAGTIME($,$,$,IFCDURATION('P1DT12H'),.WORKTIME.);`,
    `#9012=IFCRELSEQUENCE('${G(9012)}',$,$,$,#9003,#9005,#9011,.FINISH_START.,$);`,
    `#9013=IFCWORKSCHEDULE('${G(9013)}',$,'본 공정',$,$,$,'2026-01-01T00:00:00',$,$,$,$,'2026-03-01T00:00:00',$,$);`,
  ]);
  const { o, host, site, counted } = await load(text);
  const g = await named(o, site);
  const plan = planOf(site.said);
  // 도면 묶음에는 파일에 든 일이 그대로 들어간다(103차)
  const bound = await planBound(host, counted, o.index.lengthUnit, () => false);
  expect('why' in bound ? bound.why : bound.count).toBe('일 3개를 1주에 적습니다. 끝나는 부재는 3개입니다.');
  expect([site.said.schedules, plan.tasks.map((t) => [t.name, said(t.start), said(t.end), t.job, t.before.map((b) => [b.tie, b.lag])])]).toEqual([['본 공정'], [['위층', '03-05', '03-06', 'build', [['FS', 1.5]]], ['기둥', '03-02', '03-04', 'build', []], ['벽 헐기', undefined, undefined, 'remove', []]]]);
  const f = await linked(host, { site, plan: withKept(plan, { from: 'file', tasks: [{ ...plan.tasks[0]!, rules: [{ kind: 'slab' }], start: 1 }] }) });
  expect(plan.tasks.map((t) => (f.of.get(t.id) ?? []).map(g).sort())).toEqual([[4, 5], [1, 2], [6]]);
  // 헐 날을 모르는 벽은 서 있는 것이다
  expect([said(f.range!.from), said(f.range!.to), stateOn(f.lives.get(site.elements.find((e) => g(e.id) === 6)!.id), day('03-05')), f.backward.length]).toEqual(['03-02', '03-06', 'up', 0]);
});

it('얹힌 것은 닿은 면으로 본다: ㄴ자의 빈 귀는 닿은 것이 아니고, 벌어진 것과 위에 얹힌 것은 받치지 않으며, 내민 판은 하나만 있어도 선다', () => {
  type P3 = [number, number, number];
  /** 위에서 본 고리를 z0에서 z1까지 민 것 */
  const prism = (ring: readonly (readonly [number, number])[], tris: readonly (readonly [number, number, number])[], z0: number, z1: number): ReturnType<typeof lumpOf> => {
    const at = (i: number, z: number): P3 => [ring[i]![0], ring[i]![1], z];
    const sides = ring.flatMap((_, i) => ((j) => [at(i, z0), at(j, z0), at(j, z1), at(i, z0), at(j, z1), at(i, z1)])((i + 1) % ring.length));
    return lumpOf(Float64Array.from([...tris.flatMap(([a, b, c]) => [at(a, z1), at(b, z1), at(c, z1), at(a, z0), at(c, z0), at(b, z0)]), ...sides].flat()));
  };
  const cube = (x: number, y: number, z: number, w: number, d: number, h: number): ReturnType<typeof lumpOf> => prism([[x, y], [x + w, y], [x + w, y + d], [x, y + d]], [[0, 1, 2], [0, 2, 3]], z, z + h);
  const ell = prism([[0, 0], [4, 0], [4, 1], [1, 1], [1, 4], [0, 4]], [[0, 1, 2], [0, 2, 3], [0, 3, 4], [0, 4, 5]], 3, 3.2);
  // 0 ㄴ자 판, 1 귀 밑의 기둥, 2 빈 귀의 기둥, 3 5 mm 벌어진 기둥, 4 30 mm 벌어진 기둥, 5 판 위의 기둥, 6 옆에 붙은 발코니
  const list = toEnd(restsOf([ell, cube(0, 0, 0, 0.4, 0.4, 3), cube(3, 3, 0, 0.4, 0.4, 3), cube(3.5, 0, 0, 0.4, 0.4, 2.995), cube(0, 3.5, 0, 0.4, 0.4, 2.97), cube(0, 0, 3.2, 0.4, 0.4, 3), cube(4, 0, 3, 1.5, 1, 0.2)].map((s) => ({ solids: [s] }))));
  expect(list.map((r) => r!.on.map((x) => x.to))).toEqual([[1, 3, 6], [], [], [], [], [0], [0]]);
  expect([held(list[6]!, (k) => k === 0), held(list[6]!, () => false), held(list[1]!, () => false), held(list[0]!, (k) => k === 1)]).toEqual([true, false, true, true]);
  // 무게 중심이 받친 자리의 안인지
  const square = hullOf([[0, 0], [2, 0], [2, 2], [0, 2], [1, 1], [1, 0]]);
  expect([square.length, within([1, 1], square), within([2.01, 1], square), within([2.1, 1], square), within([1, 0.01], hullOf([[0, 0], [2, 0]])), within([0, 0], [])]).toEqual([4, true, true, false, true, false]);
  // 가운데에서 이은 보: 두 기둥이 있으면 저마다는 한쪽뿐이어도 한 덩어리로 서고, 하나만 있거나 없으면 둘 다 뜬다. 서로 받치기만 해서는 서지 못한다
  const spliced = toEnd(restsOf([cube(0, 0, 3, 3, 0.3, 0.5), cube(3, 0, 3, 3, 0.3, 0.5), cube(0, 0, 0, 0.3, 0.3, 3), cube(5.7, 0, 0, 0.3, 0.3, 3)].map((s) => ({ solids: [s] }))));
  expect([[2, 3], [2], []].map((there) => ((f) => [f(0), f(1)])(standing(spliced, (k) => k < 2 || there.includes(k))))).toEqual([[true, true], [false, false], [false, false]]);
  // 천장은 위에 매달린다
  const hung = toEnd(restsOf([{ solids: [cube(0, 0, 3, 4, 4, 0.2)] }, { solids: [cube(1, 1, 2.98, 2, 2, 0.02)], hangs: true }]));
  expect(hung.map((r) => r!.on.length)).toEqual([0, 1]);
});

it('옆으로만 닿은 부재: 바닥판보다 먼저 선 발코니는 뜨고, 땅에 놓인 기둥은 곁의 벽을 헐어도 뜨지 않는다. 헐린 뒤의 것과 새로 설 것은 견주지 않는다', async () => {
  const { o, host, site } = await load(file([
    box(1, 'IFCWALL', [0, 0, 0], [4000, 200, 2800]), box(2, 'IFCWALL', [0, 3800, 0], [4000, 200, 2800]), box(3, 'IFCSLAB', [0, 0, 2800], [4000, 4000, 200]), box(4, 'IFCSLAB', [4000, 0, 2800], [1200, 4000, 200]),
    box(5, 'IFCCOLUMN', [6000, 0, 0], [400, 400, 2800]), box(6, 'IFCWALL', [6400, 100, 0], [2000, 200, 2800]), box(7, 'IFCBEAM', [6000, 0, 2800], [2400, 300, 300]),
  ]));
  const g = await named(o, site);
  const f = await linked(host, { site, plan: { from: 'own', tasks: [task('벽', '03-02', '03-03', [1, 2]), task('발코니', '03-04', '03-05', [4]), task('바닥판', '03-09', '03-10', [3]), task('헌 보 철거', '03-16', '03-17', [7], { job: 'remove' }), task('곁의 벽 철거', '04-01', '04-02', [6], { job: 'remove' }), task('새 기둥', '05-01', '05-02', [5])] } });
  expect([f.floating.map((x) => [g(x.id), said(x.from), said(x.to), x.need.map(g), x.bare]), f.unheld]).toEqual([[[4, '03-05', '03-08', [3], true]], 4]);
});

it('일도 콘크리트도 없는 파일에서도 멈추지 않고, 틀의 일에는 날이 없다', async () => {
  const { o, host, counted, site } = await load(file([{ g: 1, cls: 'IFCDOOR', name: '문', at: [0, 0, 0], size: [900, 100, 2100], tail: '$,2100.,900.,$,$,$' }]));
  const made = async (plan: Plan): Promise<string | undefined> => planMade(await linked(host, { site, plan }), o.index.lengthUnit).empty;
  const tasks = frameTasks([{ floor: '1층', kind: 'opening' }]);
  expect([await made({ from: 'own', tasks: [] }), await made({ from: 'own', tasks }), await made({ from: 'own', tasks: [{ ...tasks[0]!, start: 1, end: 2 }] })]).toEqual(['아직 일이 없습니다. 아래에서 일정을 넣어 주세요.', '날짜가 있는 일이 없습니다. 일마다 시작하는 날과 끝나는 날을 넣어 주세요.', undefined]);
  expect([tasks[0]!.name, tasks[0]!.start, counted.planning]).toEqual(['1층 문과 창', undefined, undefined]);
});
