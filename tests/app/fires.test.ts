/**
 * 방화구획도(106차 — firebook.ts · firegauge.ts · firejobs.ts · firesheet.ts · ifc/model/fire.ts): 표(mm)에서 지은 작은 건물을 진짜 모델 워커로 읽고, 구획과 뚫린 데가 표에서 손으로 낸 답과 같은지. 무작위 견줌은 저장소에 넣지 않았다. 창은 firedesk.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { minutesOf, type FireSet } from '../../src/app/firebook';
import { bareWalls, firesMade, issuesOf } from '../../src/app/firedlg';
import { fireOf, fireSite, type FireFound, type FireSite } from '../../src/app/firejobs';
import { fireDoorsIn } from '../../src/app/firedoors';
import { sendFires } from '../../src/app/firesend';
import { FIRE_PEN, type FireBoard } from '../../src/app/firesheet';
import { inspectSite } from '../../src/app/inspectjobs';
import { Inspection } from '../../src/app/inspectwork';
import { toEnd } from '../../src/app/plancut';
import { compareTable } from '../../src/app/revise';
import type { Revision } from '../../src/app/revision';
import { formOf } from '../../src/app/setform';
import { Visibility } from '../../src/app/visibility';
import { walksBound } from '../../src/app/walkdlg';
import { type P2 } from './areaifc';
import { box, fireIfc, type FireOpts, type FireThing } from './firehouse';
import { opened, type Opened } from './modelcheck';

const no = (): boolean => false;
const all: Opened[] = [];
afterAll(() => all.forEach((o) => o.c.dispose()));
interface Site {
  o: Opened;
  host: CutHost;
  site: FireSite;
}
async function siteOf(storeys: { name: string; z: number }[], things: FireThing[], opts: FireOpts = {}): Promise<Site> {
  const o = await opened(fireIfc(storeys, things, opts));
  all.push(o);
  const host: CutHost = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
  return { o, host, site: (await fireSite(host, no, new Counted(host)))! };
}
/** names는 방의 번호마다의 구획 */
const solve = async ({ site }: Site, set: FireSet = {}, names: Record<string, string> = {}): Promise<FireFound> =>
  (await fireOf(site, set, new Map(site.rooms.flatMap(({ room }) => (names[room.fact.number] ? [[room.id, names[room.fact.number]!] as const] : []))), no))!;
/** 구획(방의 번호들과 넓이)과 뚫린 데와 닫히지 않은 벽을 한 줄씩 */
function told({ site, solved }: FireFound): string[] {
  const name = (i: number): string => site.rooms[i]!.room.fact.number;
  return [
    ...solved.parts.map((c) => `구획 ${c.rooms.map(name).sort().join('+')} ${c.area.toFixed(1)}`).sort(),
    ...solved.breaches.map((b) => [b.kind, b.why ?? '', [b.a, b.b].map(name).sort().join('|'), b.ids[0] ? site.whom(b.ids[0]).name : '', b.need ? `<${b.need}` : '', b.gap === undefined ? '' : Math.round(b.gap * 1e3), b.area ? b.area.toFixed(2) : ''].filter((s) => s !== '').join(' ')).sort(),
    ...solved.loose.map((l) => `열림 ${site.whom(l.wall).name} ${l.through.map(name).join('>')} ${l.by.map((x) => x.is).join('>')}`).sort(),
  ];
}
/** 안쪽 4000 × 3000인 방 여섯이 2층에 셋씩 나란하고 벽은 200, 바닥판은 2800 ~ 3000. inset은 방 요소가 벽면에서 들어온 거리 */
const house = (inset = 0): FireThing[] =>
  [0, 1].flatMap((storey): FireThing[] => {
    const wall = (name: string, x: number, y: number, w: number, d: number, more: Partial<FireThing> = {}): FireThing => ({ cls: 'WALL', storey, name, ring: box(x, y, w, d), ...more });
    const pipe = (name: string, x: number, y: number, cls = 'PIPESEGMENT'): FireThing => ({ cls, storey, name, ring: box(x, y, 1200, 100), z: 2300, h: 100 });
    const outer = [wall('S', -200, -200, 12800, 200), wall('N', -200, 3000, 12800, 200), wall('W', -200, 0, 200, 3000), wall('E', 12400, 0, 200, 3000)];
    const rooms = [0, 1, 2].map((i): FireThing => ({ cls: 'SPACE', storey, name: `${storey + 1}0${i + 1}`, ring: box(i * 4200 + inset, inset, 4000 - 2 * inset, 3000 - 2 * inset), h: 2700 }));
    const door = (x: number, name: string, more: object) => ({ cls: 'DOOR' as const, ring: box(x, 1000, 200, 900), z: 0, h: 2100, name, ...more });
    return [
      ...outer, ...rooms,
      // 1층: P1은 60분(형식에만)이고 북쪽 끝이 50 모자란다. P2는 90분인데 300 낮고 빈 개구부가 났다. 2층: P1은 등급이 없고, P2는 등급이 있지만 구획이 아니라고 적혔다
      ...(storey ? [wall('P1', 4000, 0, 200, 3000), wall('P2', 8200, 0, 200, 3000, { rate: 'REI 120', line: false })] : [
        wall('P1', 4000, 0, 200, 2950, { typed: 'EI 60', holes: [door(4000, 'D1', { rate: 'EI2 30-C5' }), { cls: 'WINDOW', ring: box(4000, 2200, 200, 400), z: 1500, h: 600, name: 'W1' }] }),
        wall('P2', 8200, 0, 200, 3000, { rate: '1-1/2 HR', h: 2500, holes: [door(8200, '', { cls: 'NONE' })] }),
        pipe('관', 3500, 500), pipe('덕트', 7700, 500, 'DUCTSEGMENT'), { cls: 'DAMPER', storey, name: 'FD', pt: 'FIREDAMPER', ring: box(8250, 490, 100, 120), z: 2290, h: 120 },
      ]),
      { cls: 'SLAB', storey, name: '판', ring: box(-200, -200, 12800, 3400), z: 2800, h: 200, voids: storey ? [] : [box(500, 500, 2500, 1200), box(9000, 500, 400, 300)] },
    ];
  });
const TWO = [{ name: '1층', z: 0 }, { name: '2층', z: 3000 }];
// 101과 위층은 계단실의 뚫린 바닥으로 이어진다. 103의 위는 400 × 300만 뚫렸다
const ANSWER = ['구획 101+201+202+203 48.0', '구획 102 12.0', '구획 103 12.0', 'door low 101|102 D1 <60', 'gap 101|102 50', 'hole 102|103 IfcOpeningElement', 'pass 101|102 관', 'short 102|103 P2 300', 'well 103|203 0.12', 'window none 101|102 W1 <60'];

it('등급의 글에서 분을 읽고, 두 가지로 읽히는 글은 읽지 않는다', () => {
  const texts: [string, number | undefined][] = [['REI 60', 60], ['EI2 30-C5', 30], ['EI120', 120], ['EI230', 30], ['F90-A', 90], ['T30-RS', 30], ['R 120 / EI 60', 60], ['1시간', 60], ['1시간 30분', 90], ['1.5시간', 90], ['60分', 60], ['1-1/2 HR', 90], ['1½ hr', 90], ['3/4 hr', 45], ['2 hours', 120], ['60/60/30', 30], ['120/-/-', 0], ['90', 90], ['없음', 0], ['N/A', 0], ['2', undefined], ['11/2 HR', undefined], ['1~2시간', undefined], ['30/60분', undefined], ['갑종', undefined]];
  expect(texts.map(([s]) => [s, minutesOf(s)])).toEqual(texts);
});

describe('파일에서 방화구획을', () => {
  let own: Site;
  let found: FireFound;
  beforeAll(async () => {
    own = await siteOf(TWO, house());
    found = await solve(own);
  });
  const made = (f = found): FireBoard => (firesMade(f, own.o.index.lengthUnit) as { board: FireBoard }).board;

  it('등급이 적힌 벽을 따라 방을 묶고, 구획선에서 뚫린 데를 모두 찾는다', () => {
    expect(told(found)).toEqual(ANSWER);
    expect([...found.site.texts]).toEqual([['EI 60', 1], ['1-1/2 HR', 1], ['REI 120', 1], ['EI2 30-C5', 1]]);
  });
  it('방 요소를 벽면에서 들여 그리거나 벽 속까지 그렸고 돌린 피트 파일이어도 같다', async () => {
    const [inner, sunk] = [await siteOf(TWO, house(15), { turn: 30, at: [250_000, 480_000, 12_000], unit: 'ft' }), await siteOf(TWO, house(-100))];
    const bare = (l: string[]): string[] => l.map((s) => s.replace(/(구획 .*) [\d.]+$/, '$1'));
    expect([bare(told(await solve(inner))), bare(told(await solve(sunk)))]).toEqual([bare(ANSWER), bare(ANSWER)]);
  });
  it('넣은 값과 견주고, 바닥판에 등급이 없으면 이어진 것으로 볼 수 있다', async () => {
    const strict = told(await solve(own, { leaf: 30, wall: 120 }));
    expect(strict.filter((s) => /^(door|window|weak)/.test(s))).toEqual(['weak low 101|102 P1 <120', 'weak low 102|103 P2 <120', 'window none 101|102 W1 <30']);
    expect(told(await solve(own, { slabs: true }))[0]).toBe('구획 101+102+103+201+202+203 72.0');
    // 읽는 법을 바꾸면: EI 60이 등급 없는 것이면 P1은 구획선이 아니다
    expect(told(await solve(own, { texts: { 'EI 60': 0 } })).slice(0, 2)).toEqual(['구획 101+102+201+202+203 60.0', '구획 103 12.0']);
  });
  it('방에 붙인 구획의 이름이 앞서고, 그 구획선의 등급 없는 벽에 등급을 적으면 뚫린 데에서 빠진다', async () => {
    const names = { 201: 'A', 202: 'B', 203: 'B' };
    const before = await solve(own, {}, names);
    const walls = bareWalls(made(before));
    expect([told(before).filter((s) => s.startsWith('bare')), walls.map((id) => own.site.whom(id).name)]).toEqual([['bare 201|202 P1'], ['P1']]);
    await own.o.c.edit({ c: 'cells', targets: walls, changes: [{ path: { set: 'Pset_WallCommon', prop: 'FireRating' }, value: 'EI 90', type: 'IFCLABEL', ids: walls, at: [0] }] });
    const again = await solve({ ...own, site: (await fireSite(own.host, no, new Counted(own.host)))! }, {}, names);
    await own.o.c.undo();
    expect(told(again).filter((s) => s.startsWith('bare'))).toEqual([]);
  });
  it('현장 점검으로 보내면 그 부재의 구획이 되고, 다시 보내도 늘지 않고, 한 번에 되돌린다', async () => {
    const counted = new Counted(own.host);
    const site = (await inspectSite(own.host, no, counted))!;
    const desk = await Inspection.open(own.host, site, 'fires', '집.ifc');
    const guids = new Map([...found.site.solids.map((s) => [s.id, `g${s.id}`] as const)]);
    const send = () => sendFires(made(), desk, guids);
    const first = await send();
    const parts = site.elements.flatMap((e) => desk.stand.of(e).pieces.map((p) => `${e.name}: ${p.mark.part!.name} [${p.state}] ${p.mark.memo!.split('\n')[1]}`)).sort();
    const again = await send();
    desk.undo();
    expect([first, again, parts, desk.marks.parts(site.elements.find((e) => e.name === 'D1')!.key).length]).toEqual([
      { put: 7, same: 0, lost: 0, past: 0, saved: true }, { put: 0, same: 7, lost: 0, past: 0, saved: true },
      ['D1: 구획선의 문 [none] EI2 30-C5 (30분) · 필요한 등급 60분', 'P1: 배관과 덕트의 관통 · 관 [none] 채움이 적혀 있지 않음 · 100 × 100', 'P1: 벽 사이의 틈 [none] 폭 50', 'P2: 막지 않은 개구부 · 개구부 [none] 900 × 2100', 'P2: 윗바닥에 닿지 않는 벽 [none] 못 미친 높이 300', 'W1: 구획선의 창 [none] 등급이 적히지 않음 · 필요한 등급 60분', '판: 바닥의 구멍 [none] 400 × 300 · 0.12 m²'],
      0,
    ]);
  });
  it('표와 그림과 CSV와 이슈가 같은 것을 말하고, 넣은 값은 틀에 남는다', () => {
    const board = made();
    const [page] = toEnd(board.lay(FIRE_PEN, { w: board.width(FIRE_PEN), h: Infinity }))!;
    const texts = page!.signs!.flatMap((s) => s.texts.map((t) => t.text));
    expect([new Set(page!.fills!.map((f) => f.mat)).size, page!.fills!.length, page!.signs!.filter((s) => s.bold).length, ['구획의 뚫린 데', '방화구획 1', 'EI2 30-C5 (30분)', '필요한 등급 60분', '폭 50'].filter((s) => !texts.some((t) => t.includes(s)))]).toEqual([3, 6, 1, []]);
    const rows = board.csv();
    const kinds = rows.slice(1).map((r) => r[0]);
    expect([rows.every((r) => r.length === rows[0]!.length), ['방화구획', '방', '구획의 뚫린 데'].map((k) => kinds.filter((x) => x === k).length)]).toEqual([true, [3, 6, 7]]);
    const issues = issuesOf(board, new Map(found.site.solids.map((s) => [s.id, 'g'])), own.o.index.shift);
    const door = issues.find((x) => x.title.includes('D1'))!;
    expect([issues.length, door.title, door.description.split('\n')[1], door.box.map((v) => Math.round(v * 1e3))]).toEqual([7, '방화구획 · 구획선의 문 · D1 · 1층', 'EI2 30-C5 (30분) · 필요한 등급 60분', [3600, 950, 550, 4600, 1950, 1550]]);
    expect(formOf({ name: '틀', plans: [], sides: [], cuts: [], tables: ['fires'], ticks: [], fire: { leaf: 30, wall: 'x', texts: { 갑종: 60 }, area: -1 }, compartments: [['["1층","101",""]', 'A'], ['x', 'B'], ['["1층","102",""]', ' ']] })).toMatchObject({ fire: { texts: { 갑종: 60 }, leaf: 30 }, compartments: [['["1층","101",""]', 'A']] });
  });
});

it('앞 판과 견주면 새로 뚫린 데와 막힌 데와 방이 달라진 구획을 적는다', async () => {
  const [now, was] = [await siteOf(TWO, house()), await siteOf(TWO, house().filter((x) => x.name !== '관').map((x) => (x.name === 'P2' && !x.storey ? { ...x, h: 2800 } : x.name === 'P1' && x.storey ? { ...x, rate: 'EI 60' } : x)))];
  const rev = { host: was.host, counted: new Counted(was.host), pairs: new Map(), changed: { any: { now: new Set() } } } as unknown as Revision;
  const got = (await compareTable('fires', now.host, new Counted(now.host), rev, now.o.index.lengthUnit, no))!;
  expect(got.changes.map((c) => [c.key, c.how.split(' · ').filter((s) => /^(더해진|빠진) 것/.test(s)).sort()])).toEqual([
    ['구획의 뚫린 데', ['더해진 것: 배관과 덕트의 관통', '더해진 것: 윗바닥에 닿지 않는 벽']],
    ['방화구획', ['더해진 것: 101, 201, 202, 203 48 m²', '빠진 것: 101, 201 24 m²', '빠진 것: 202, 203 24 m²']],
  ]);
});

describe('벽들의 사이와 구획의 이름과 현장 점검', () => {
  /** 저마다 12 m 떨어진 집들: 남쪽 방 S와 북쪽 방 N은 네모이고, 그 사이에 나란한 벽이 둘. deep은 두 방의 사이 */
  const plots: [name: string, walls: P2[][], deep?: number][] = [
    ['엇갈림', [box(0, 3000, 2100, 200), box(1900, 3300, 2100, 200)]],
    // 가장 좁은 데가 꼭 0.5 m다(122차 — 돌린 집의 이 자리에서는 반올림으로 0.5보다 조금 작다)
    ['꼭', [box(0, 3000, 3500, 200), box(1910, 3800, 2090, 200)], 1000],
    ['마개', [box(0, 3000, 2100, 200), box(1900, 3300, 2100, 200), box(1950, 3200, 100, 100)]],
    ['두겹', [box(0, 3000, 4000, 200), box(0, 3300, 4000, 200)]],
    ['한쪽', [box(0, 3000, 4000, 200), box(1900, 3300, 2100, 200)]],
    ['꺾임', [box(0, 3000, 2700, 200), box(1900, 3800, 2100, 200)], 1000],
  ];
  const at = (ring: readonly P2[], y: number): P2[] => ring.map(([a, b]) => [a, b + y]);
  const things = plots.flatMap(([name, walls, deep = 500], i): FireThing[] => {
    const wall = (ring: P2[], more: Partial<FireThing> = {}): FireThing => ({ cls: 'WALL', storey: 0, name: `${name}벽`, ring: at(ring, i * 12_000), ...more });
    const room = (no: string, y: number): FireThing => ({ cls: 'SPACE', storey: 0, name: `${name}${no}`, ring: at(box(0, y, 4000, 3000), i * 12_000), h: 2700 });
    return [wall(box(-200, -200, 4400, 200)), wall(box(-200, 6000 + deep, 4400, 200)), wall(box(-200, 0, 200, 6000 + deep)), wall(box(4000, 0, 200, 6000 + deep)), room('S', 0), room('N', 3000 + deep), ...walls.map((r) => wall(r, { rate: 'EI 60' }))];
  });
  let own: Site;
  beforeAll(async () => {
    own = await siteOf([{ name: '1층', z: 0 }], things, { turn: 20, at: [90_000, 40_000, 0] });
  });
  it('엇갈려 겹친 두 벽의 사이로 돌아 나가는 데를 찾는다. 막히거나 한쪽으로만 열린 것은 아니고, 0.5 m 넘게 트였으면 한 구획이다', async () => {
    const lines = told(await solve(own));
    expect([lines.filter((l) => !l.startsWith('구획')), lines.filter((l) => l.includes('+'))]).toEqual([['gap 엇갈림N|엇갈림S 100', '열림 꺾임벽 꺾임S>꺾임N open', '열림 꺾임벽 꺾임S>꺾임N open', '열림 꼭벽 꼭S>꼭N open', '열림 꼭벽 꼭S>꼭N open'], ['구획 꺾임N+꺾임S 24.0', '구획 꼭N+꼭S 24.0']]);
  });
  it('구획의 이름을 존으로 적으면 다시 읽히고, 뗀 방은 빠지고, 빈 존은 지운다', async () => {
    const id = (no: string): number => own.site.rooms.find((r) => r.room.fact.number === no)!.room.id;
    const zoned = async (): Promise<string[]> => [...(await fireSite(own.host, no, new Counted(own.host)))!.zoned].map(([r, name]) => `${own.site.rooms.find((x) => x.room.id === r)!.room.fact.number} ${name}`).sort();
    const put = (rooms: { id: number; name?: string }[]) => own.o.c.edit({ c: 'zones', targets: rooms.map((r) => r.id), rooms });
    await put([{ id: id('두겹S'), name: 'A 구획' }, { id: id('두겹N'), name: 'A  구획' }, { id: id('마개S'), name: 'B' }]);
    const first = await zoned();
    const groups = await new Counted(own.host).fireRooms(no);
    await put([{ id: id('두겹S'), name: 'B' }, { id: id('두겹N') }]);
    const again = await zoned();
    await own.o.c.undo();
    await own.o.c.undo();
    expect([first, groups!.spots().length, again, await zoned()]).toEqual([['두겹N A 구획', '두겹S A 구획', '마개S B'], 3, ['두겹S B', '마개S B'], []]);
  });
});

it('한 토막만 등급이 없는 벽은 구획을 잇고, 어디로 이어지는지 말한다. 벽선의 기둥은 잇지 않는다', async () => {
  const wall = (name: string, x: number, y: number, w: number, d: number, rate?: string): FireThing => ({ cls: 'WALL', storey: 0, name, ring: box(x, y, w, d), ...(rate ? { rate } : {}) });
  const outer = [wall('S', -200, -200, 12800, 200), wall('N', -200, 3000, 12800, 200), wall('W', -200, 0, 200, 3000), wall('E', 12400, 0, 200, 3000)];
  const rooms = [0, 1, 2].map((i): FireThing => ({ cls: 'SPACE', storey: 0, name: `10${i + 1}`, ring: box(i * 4200, 0, 4000, 3000), h: 2700 }));
  const own = await siteOf([{ name: '1층', z: 0 }], [...outer, ...rooms, wall('P1', 4000, 0, 200, 1200, 'EI 60'), wall('X', 4000, 1200, 200, 1800), wall('P2', 8200, 0, 200, 1200, 'EI 60'), { cls: 'COLUMN', storey: 0, name: 'C', ring: box(8100, 1200, 400, 400) }, wall('P3', 8200, 1600, 200, 1400, 'EI 60')]);
  expect(told(await solve(own))).toEqual(['구획 101+102 24.0', '구획 103 12.0', '열림 P1 101>102 bare']);
});

it('두 끝이 모두 트인 구획벽은 틈이 둘이고, 두 겹 벽의 속은 방에서 방으로 가는 틈이 아니다(111차)', async () => {
  const wall = (x: number, y: number, w: number, d: number, rate?: string): FireThing => ({ cls: 'WALL', storey: 0, name: 'W', ring: box(x, y, w, d), ...(rate ? { rate } : {}) });
  const room = (name: string, x: number, y: number, w: number, d: number): FireThing => ({ cls: 'SPACE', storey: 0, name, ring: box(x, y, w, d), h: 2700 });
  const outer = [wall(-200, -200, 8600, 200), wall(-200, 7200, 8600, 200), wall(-200, 0, 200, 7200), wall(8200, 0, 200, 7200)];
  const gaps = async (things: FireThing[], names: Record<string, string>): Promise<string[]> => told(await solve(await siteOf([{ name: '1층', z: 0 }], [...outer, ...things]), {}, names)).filter((l) => l.startsWith('gap'));
  // 남쪽 끝 150, 북쪽 끝 200이 빈 벽
  expect(await gaps([wall(4000, 150, 200, 6850, 'EI 60'), room('101', 0, 0, 4000, 7200), room('102', 4200, 0, 4000, 7200)], {})).toEqual(['gap 101|102 150', 'gap 101|102 200']);
  // 방을 벽의 가운데 선까지 그렸고, 90 + 20 + 90인 두 겹 벽이 네 방이 만나는 데의 100 앞에서 끝난다: 속의 반(10)은 102와 112의 사이가 아니다
  expect(await gaps([wall(4000, 0, 90, 3500, 'EI 60'), wall(4110, 0, 90, 3500), room('101', -100, -100, 4200, 3700), room('102', 4100, -100, 4200, 3700), room('111', -100, 3600, 4200, 3700), room('112', 4100, 3600, 4200, 3700)], { 101: 'A', 102: 'B', 111: 'A', 112: 'C' })).toEqual(['gap 101|102 100']);
});

it('나가는 길의 표에 그 길이 지나는 방화구획의 문의 수와, 등급이 모자란 것이 있다. 등급이 하나도 없는 파일에는 그 칸이 없다(110차)', async () => {
  // 방 넷이 나란하고 바깥 문은 동쪽 끝 하나다. P1은 60분(문 D1은 등급이 없다), P2는 등급이 없고, P3은 60분(문 D3은 90분): 구획은 101 | 102 + 103 | 104
  const row = (rates: readonly (string | undefined)[], leaf: string | undefined): FireThing[] => {
    const wall = (x: number, name: string, rate?: string, own?: string): FireThing => ({ cls: 'WALL', storey: 0, name: `P${name}`, ring: box(x, 0, 200, 3000), ...(rate ? { rate } : {}), holes: [{ cls: 'DOOR', ring: box(x, 1000, 200, 900), z: 0, h: 2100, name, ...(own ? { rate: own } : {}) }] });
    return [
      ...[0, 1, 2, 3].map((i): FireThing => ({ cls: 'SPACE', storey: 0, name: `10${i + 1}`, ring: box(i * 4200, 0, 4000, 3000), h: 2700 })),
      ...[-200, 3000].map((y): FireThing => ({ cls: 'WALL', storey: 0, ring: box(-200, y, 17000, 200) })), { cls: 'WALL', storey: 0, ring: box(-200, 0, 200, 3000) },
      wall(4000, 'D1', rates[0]), wall(8200, 'D2', rates[1]), wall(12400, 'D3', rates[2], leaf), wall(16600, 'D4'),
    ];
  };
  const read = async (things: FireThing[]) => {
    const { host } = await siteOf([{ name: '1층', z: 0 }], things);
    const counted = new Counted(host);
    const made = await walksBound(counted, host.index.lengthUnit, host, no);
    if ('why' in made) throw new Error(made.why);
    const [heads, ...rows] = made.board.csv() as [string[], ...(string | number | null)[][]];
    const [no_, n, which, last] = ['번호', '지나는 방화구획의 문의 수', '지나는 방화구획의 문', '비고'].map((h) => heads.indexOf(h)) as [number, number, number, number];
    return { doors: await fireDoorsIn(host, counted, no), rows: rows.map((r) => [r[no_], r[n], r[which] ? String(r[which]).split(' → ').length : 0, /방화구획의 문인데 등급이 없거나 낮음/.test(String(r[last]))]).sort() };
  };
  const rated = await read(row(['EI 60', undefined, 'EI 60'], 'EI 90'));
  expect([[...rated.doors!.values()], rated.rows]).toEqual([['none', undefined], [['101', 2, 2, true], ['102', 1, 1, false], ['103', 1, 1, false], ['104', 0, 0, false]]]);
  const plain = await read(row([undefined, undefined, undefined], undefined));
  expect([plain.doors, plain.rows.map((r) => r[1])]).toEqual([undefined, [null, null, null, null]]);
});

it('공간 구역(IfcSpatialZone)으로 적은 방화구획도 읽고, 이름을 바꾸거나 떼면 거기서도 뺀다. 방을 가리키지 않은 구역은 수만 말한다(108차)', async () => {
  const rooms = [0, 1, 2].map((i): FireThing => ({ cls: 'SPACE', storey: 0, name: `10${i + 1}`, ring: box(i * 4200, 0, 4000, 3000), h: 2700 }));
  const text = fireIfc([{ name: '1층', z: 0 }], [...rooms, { cls: 'WALL', storey: 0, name: 'W', ring: box(0, -200, 12400, 200) }]);
  const id = (no: string): string => new RegExp(`(#\\d+)=IFCSPACE\\('[^']*',\\$,'${no}'`).exec(text)![1]!;
  const more = [
    `#9001=IFCSPATIALZONE('${'z'.repeat(21)}1',$,'East',$,$,$,$,$,.FIRESAFETY.)`, `#9002=IFCRELREFERENCEDINSPATIALSTRUCTURE('${'z'.repeat(21)}2',$,$,$,(${id('101')},${id('102')}),#9001)`,
    // 갈래가 다른 구역과, 방을 가리키지 않은 구역
    `#9003=IFCSPATIALZONE('${'z'.repeat(21)}3',$,'Light',$,$,$,$,$,.LIGHTING.)`, `#9004=IFCRELREFERENCEDINSPATIALSTRUCTURE('${'z'.repeat(21)}4',$,$,$,(${id('103')}),#9003)`, `#9005=IFCSPATIALZONE('${'z'.repeat(21)}5',$,'Bare',$,'Fire Compartment',$,$,$,.USERDEFINED.)`,
  ];
  const o = await opened(text.replace('ENDSEC;\nEND-ISO', `${more.map((l) => `${l};`).join('\n')}\nENDSEC;\nEND-ISO`));
  all.push(o);
  const host: CutHost = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
  const read = async () => (await fireSite(host, no, new Counted(host)))!;
  const names = (s: FireSite): string[] => s.rooms.flatMap(({ room }) => (s.zoned.has(room.id) ? [`${room.fact.number} ${s.zoned.get(room.id)}`] : []));
  const first = await read();
  const at = (no_: string): number => first.rooms.find((r) => r.room.fact.number === no_)!.room.id;
  // 101은 떼고, 103은 있는 구역의 이름으로, 102는 그대로
  const list = [{ id: at('101') }, { id: at('103'), name: 'East' }];
  await o.c.edit({ c: 'zones', targets: list.map((r) => r.id), rooms: list });
  const next = names(await read());
  await o.c.undo();
  expect([names(first), first.blind, next, names(await read())]).toEqual([['101 East', '102 East'], 1, ['102 East', '103 East'], ['101 East', '102 East']]);
});

it('구획벽의 끝에 만나는 벽이 없으면 두 방이 벽 없이 맞닿은 만큼만 틈이고, 네 방이 만나는 데서는 두 벽의 사이를 마주 보는 방의 짝마다 한 번 적는다(110차 검토)', async () => {
  // 방은 벽의 가운데 선(x 4100, y 3100)까지 그렸다. 가로 벽은 없고 세로 벽 둘이 s에서 끝나고 n에서 시작한다
  const W = (name: string, x: number, y: number, w: number, d: number, more: Partial<FireThing> = {}): FireThing => ({ cls: 'WALL', storey: 0, name, ring: box(x, y, w, d), ...more });
  const R = (name: string, x: number, y: number, w = 4100): FireThing => ({ cls: 'SPACE', storey: 0, name, ring: box(x, y, w, 3100), h: 2700 });
  const plan = (rooms: FireThing[], s: number, n: number): FireThing[] => [
    W('O', -200, -200, 8600, 200), W('O', -200, 6200, 8600, 200), W('O', -200, 0, 200, 6200), W('O', 8200, 0, 200, 6200), ...(s ? [W('S', 4000, 0, 200, s, { rate: 'EI 60' })] : []), W('N', 4000, n, 200, 6200 - n, { rate: 'EI 60' }),
    ...rooms, { cls: 'SLAB', storey: 0, name: '판', ring: box(-200, -200, 8600, 6600), z: 2800, h: 200 },
  ];
  const upper = [R('21', 0, 3100), R('22', 4100, 3100)];
  const gaps = async (rooms: FireThing[], s: number, n: number, names?: Record<string, string>): Promise<string[]> => told(await solve(await siteOf([{ name: '1층', z: 0 }], plan(rooms, s, n), { turn: 17, unit: 'ft' }), {}, names)).filter((x) => x.startsWith('gap'));
  const hall = { 10: 'A', 21: 'B', 22: 'C' };
  expect([await gaps([R('10', 0, 0, 8200), ...upper], 0, 3200, hall), await gaps([R('10', 0, 0, 8200), ...upper], 0, 3100, hall)]).toEqual([['gap 21|22 100'], []]);
  // 전에는 11|22와 12|21의 틈도 적고, 11|12의 폭을 100이라고 했다
  expect(await gaps([R('11', 0, 0), R('12', 4100, 0), ...upper], 3000, 3200)).toEqual(['gap 11|12 200', 'gap 21|22 200']);
});

it('두 겹 벽의 속으로 도는 길: 겹이 나란히 끝나도, 옆의 구획으로 트여도 찾는다. 이름이 다른 두 층 사이의 큰 구멍도 뚫린 데다(115차)', async () => {
  const W = (x: number, y: number, w: number, d: number, rate?: string): FireThing => ({ cls: 'WALL', storey: 0, name: 'W', ring: box(x, y, w, d), ...(rate ? { rate } : {}) });
  // 방은 벽의 가운데 선까지 그렸다
  const R = (name: string, x: number, y: number, w: number, d: number, storey = 0): FireThing => ({ cls: 'SPACE', storey, name, ring: box(x, y, w, d), h: 2700 });
  const outer = [W(-200, -200, 13000, 200), W(-200, 6200, 13000, 200), W(-200, 0, 200, 6200), W(12600, 0, 200, 6200)];
  const gaps = async (things: FireThing[]): Promise<string[]> => told(await solve(await siteOf([{ name: '1층', z: 0 }], [...outer, ...things], { turn: 17 }))).filter((l) => /^(gap|open)/.test(l));
  // 세로 벽(90 + 20 + 90)의 두 겹이 남쪽에서 300씩 모자라고, 북쪽 끝에서는 왼쪽의 가로 벽이 없어 겹 사이가 왼쪽으로 10 트였다. 전에는 두 겹의 폭이 같아 어느 겹을 먼저 보는지에 따라 10을 놓쳤다
  expect(await gaps([W(4000, 300, 90, 2700, 'EI 60'), W(4110, 300, 90, 2700), W(4100, 3000, 8500, 200, 'EI 60'), W(4000, 3200, 200, 3000, 'EI 60'), R('11', -100, -100, 4200, 3200), R('12', 4100, -100, 8600, 3200), R('21', -100, 3100, 4200, 3200), R('22', 4100, 3100, 8600, 3200)])).toEqual(['gap 11|12 10', 'gap 11|12 300']);
  // 누운 두 겹 벽(12와 22의 사이)의 왼쪽 끝은 22와 한 구획인 21로, 오른쪽 끝은 12로 트였다: 속의 폭 20으로 이어진다
  expect(await gaps([W(4100, 3000, 4200, 90, 'EI 60'), W(4100, 3110, 4200, 90), W(4000, 0, 200, 3000, 'EI 60'), W(8200, 3200, 200, 3000, 'EI 60'), R('11', -100, -100, 4200, 3200), R('12', 4100, -100, 8600, 3200), R('21', -100, 3100, 4200, 3200), R('22', 4100, 3100, 4200, 3200), R('23', 8300, 3100, 4400, 3200)])).toContain('gap 12|22 20');
  const deck: FireThing = { cls: 'SLAB', storey: 0, name: '판', ring: box(-200, -200, 13000, 6600), z: 2800, h: 200, voids: [box(1000, 1000, 1500, 1000)] };
  const two = await siteOf([{ name: '1층', z: 0 }, { name: '2층', z: 3000 }], [...outer, deck, R('11', 0, 0, 12600, 6200), R('21', 0, 0, 12600, 6200, 1)]);
  expect([told(await solve(two, {}, { 11: 'A', 21: 'B' })).filter((l) => l.startsWith('well')), told(await solve(two)).filter((l) => l.startsWith('구획'))]).toEqual([['well 11|21 1.50'], ['구획 11+21 156.2']]);
});

it('속이 틈만큼 넓은 두 겹 벽에서도 등급이 있는 겹의 틈을 막고 남은 속의 길을 말한다. 마주 난 두 틈은 구획마다 제 겹의 것을 짚는다(127차)', async () => {
  const W = (x: number, y: number, w: number, d: number, rate?: string): FireThing => ({ cls: 'WALL', storey: 0, name: 'W', ring: box(x, y, w, d), h: 2800, ...(rate ? { rate } : {}) });
  const R = (name: string, x: number, y: number): FireThing => ({ cls: 'SPACE', storey: 0, name, ring: box(x, y, 2000, 2000), h: 2700 });
  /** 두 겹(속 slot)이 왼쪽 끝에서 50 모자라고 오른쪽 끝에서는 옆 칸으로 트였다. low와 high는 옆 칸이 아래 · 위와 한 구획이 아닌지 */
  const gaps = async (slot: number, low: boolean, high: boolean): Promise<string[]> => {
    const k = (200 - slot) / 2;
    const f = await solve(await siteOf([{ name: '1층', z: 0 }], [W(-200, -200, 4600, 200), W(-200, 4200, 4600, 200), W(-200, 0, 200, 4200), W(4200, 0, 200, 4200), W(50, 2000, 2050, k, 'EI 60'), W(50, 2000 + k + slot, 2050, k), W(2000, 0, 200, 2000, low ? 'EI 60' : undefined), W(2000, 2200, 200, 2000, high ? 'EI 60' : undefined), R('11', 0, 0), R('12', 2200, 0), R('21', 0, 2200), R('22', 2200, 2200), { cls: 'SLAB', storey: 0, name: '판', ring: box(-200, -200, 4600, 4600), z: 2800, h: 200 }]));
    return f.solved.breaches.flatMap((b) => (b.kind === 'gap' ? [`${[b.a, b.b].map((i) => f.site.rooms[i]!.room.fact.number).sort().join('|')} ${Math.round(b.gap! * 1e3)} y${Math.round(((b.line[0][1] + b.line[1][1]) / 2) * 1e3)}`] : [])).sort();
  };
  // 옆 칸이 등급이 있는 아래쪽과 한 구획: 위쪽 방에서 등급이 없는 겹의 틈 → 속 → 옆 칸으로 돈다. 전에는 속이 60이면 50만 말했다
  expect([await gaps(20, false, true), await gaps(60, false, true)]).toEqual([['11|21 20 y2100', '11|21 50 y2045'], ['11|21 50 y2035', '11|21 60 y2100']]);
  // 위쪽과 한 구획이면 등급이 있는 겹만 막아도 끊긴다
  expect(await gaps(60, true, false)).toEqual(['11|21 50 y2035']);
  // 셋 다 다른 구획: 21과 옆 칸의 사이는 위 겹의 틈(2180)이다. 전에는 아래 겹의 것을 짚었다
  expect((await gaps(120, true, true)).map((x) => x.replace(/(?<=\d\d\|)[12]2|[12]2(?=\|)/, '옆')).sort()).toEqual(['11|21 50 y2020', '11|옆 50 y2020', '21|옆 50 y2180'].map((x) => (x.startsWith('21|옆') ? expect.stringMatching(/^(21\|옆|옆\|21) 50 y2180$/) : x)));
});

it('두 겹 벽의 속이 양쪽이 아닌 셋째와 넷째 구획을 이으면 그 틈과 폭을 적는다(116차)', async () => {
  const W = (x: number, y: number, w: number, d: number, rate = 'EI 60'): FireThing => ({ cls: 'WALL', storey: 0, name: 'W', ring: box(x, y, w, d), ...(rate ? { rate } : {}) });
  const R = (name: string, x: number, y: number, w: number, d: number): FireThing => ({ cls: 'SPACE', storey: 0, name, ring: box(x, y, w, d), h: 2700 });
  // 두 겹(90 + 20 + 90)인 가운데 벽의 두 끝이 왼쪽 방 103과 오른쪽 방 104로 트였다. 101과 102는 그 벽의 위아래다. right가 아니면 오른쪽 끝은 막혔다
  const plan = (right: boolean, leaves: FireThing[]): FireThing[] => [
    W(-3200, -200, 12400, 200, ''), W(-3200, 6200, 12400, 200, ''), W(-3200, 0, 200, 6200, ''), W(9000, 0, 200, 6200, ''), W(-200, 0, 200, 3000), W(-200, 3200, 200, 3000), W(6000, 0, 200, right ? 3000 : 3200), W(6000, 3200, 200, 3000), ...leaves, W(0, 3110, 6000, 90, ''),
    R('102', 0, 0, 6000, 3000), R('101', 0, 3200, 6000, 3000), R('103', -3000, 0, 2800, 6200), R('104', 6200, 0, 2800, 6200),
  ];
  const gaps = async (things: FireThing[]): Promise<string[]> => ((f) => [...told(f).filter((l) => /^(gap|open)/.test(l)), ...new Set(f.solved.breaches.flatMap((b) => (b.hollow ? [((m) => m.board.why(b))(firesMade(f, { name: 'mm', toMetre: 1e-3 }) as { board: FireBoard })] : [])))])(await solve(await siteOf([{ name: '1층', z: 0 }], things, { turn: 17 })));
  expect(await gaps(plan(true, [W(0, 3000, 6000, 90)]))).toEqual(['gap 103|104 20', '폭 20 · 두 겹 벽의 속을 지나 이어짐']);
  // 아래 겹에 60이 비었고 왼쪽 끝만 트였다: 102에서 속을 지나 103으로
  expect(await gaps(plan(false, [W(0, 3000, 4000, 90), W(4060, 3000, 1940, 90)]))).toEqual(['gap 102|103 20', '폭 20 · 두 겹 벽의 속을 지나 이어짐']);
});
