/**
 * 설비를 꺼내 갈 길(123차 — movejobs.ts · movepath.ts · movesheet.ts · movebook.ts, 셈은 wheelgauge.ts · wheelturn.ts): 표(mm)에서 지은 집을 진짜 모델 워커로 읽고, 나가는지와 빠듯한 데와 떼면 나가는 것이 손으로 낸 답과 같은지. 무작위 견줌은 저장소에 넣지 않았다. 창은 movedesk.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { LOSS_PEN } from '../../src/app/losssheet';
import { moveSetOf, type MoveSet, rulesIn, rulesText } from '../../src/app/movebook';
import { moveIssues, movesMade } from '../../src/app/movedlg';
import { boxAround, moveSite, movesOf, ringAt, type MovesFound, type MoveSite } from '../../src/app/movejobs';
import type { MoveBoard } from '../../src/app/movesheet';
import { segsOf } from '../../src/app/planarea';
import { toEnd } from '../../src/app/plancut';
import { compareTable } from '../../src/app/revise';
import type { Revision } from '../../src/app/revision';
import { formOf } from '../../src/app/setform';
import { Visibility } from '../../src/app/visibility';
import { wheelsOf } from '../../src/app/wheeljobs';
import { gaugeTurns, inset } from '../../src/app/wheelturn';
import { opened, type Opened } from './modelcheck';
import { box, thermIfc, type ThermItem, type ThermOpts } from './thermhouse';

const no = (): boolean => false;
const all: Opened[] = [];
afterAll(() => all.forEach((o) => o.c.dispose()));
interface Site {
  o: Opened;
  host: CutHost;
  counted: Counted;
  site: MoveSite;
}
type Hole = NonNullable<ThermItem['holes']>[number];
const T = (cls: ThermItem['cls'], ring: ThermItem['ring'], z: number, h: number, more: Partial<ThermItem> = {}): ThermItem => ({ cls, storey: 0, ring, z, h, name: cls, ...more });
const door = (name: string, ring: ThermItem['ring'], more: Partial<Hole> = {}): Hole => ({ cls: 'DOOR', ring, z: 0, h: 2100, name, op: 'SLIDING_TO_LEFT', ...more });
/** 기계실 6000 × 4000의 동쪽 벽에 문 D(폭 d), 그 밖은 북으로 난 폭 2000의 복도, 끝에 나가는 문 E(1200). 보일러 1400 × 800 × 1500은 (2000, 1500) */
const house = ({ d = 1200, at = [2000, 1500], more = [] }: { d?: number; at?: [number, number]; more?: ThermItem[] } = {}): ThermItem[] => [
  T('SLAB', box(-3000, -3000, 14000, 16000), -200, 200, { name: '판' }), T('WALL', box(-200, -200, 8600, 200), 0, 3000, { name: '남' }), T('WALL', box(-200, 0, 200, 4200), 0, 3000, { name: '서' }), T('WALL', box(0, 4000, 6000, 200), 0, 3000, { name: '북' }),
  T('WALL', box(6000, 0, 200, 8200), 0, 3000, { name: '사이', holes: [door('D', box(6000, 1500, 200, d))] }), T('WALL', box(8200, 0, 200, 8200), 0, 3000, { name: '동' }), T('WALL', box(6200, 8000, 2000, 200), 0, 3000, { name: '끝', holes: [door('E', box(6600, 8000, 1200, 200), { outer: true })] }),
  T('SPACE', box(0, 0, 6000, 4000), 0, 2800, { name: '기계실' }), T('BOILER', box(...at, 1400, 800), 0, 1500, { name: '보일러' }), ...more,
];
/** 여유를 더한 몸은 1500 × 900, 옮기는 높이는 1500 + 100 + 50 = 1650. 문은 폭에서 100, 높이에서 50을 뺀다 */
const SET: MoveSet = { rules: [{ what: '보일러' }], gap: 0.05, lift: 0.1, step: 0.02, slope: 0.1, less: 0.1, drop: 0.05 };
const siteOf = async (items: ThermItem[], opts: ThermOpts = {}, storeys = [{ name: '1층', z: 0 }]): Promise<Site> => {
  const o = await opened(thermIfc({ storeys, items }, opts));
  all.push(o);
  const host: CutHost = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
  const counted = new Counted(host);
  return { o, host, counted, site: (await moveSite(host, no, counted))! };
};
const solve = async ({ site }: Site, set: MoveSet = SET, exits: readonly string[] = ['E']): Promise<MovesFound> => {
  const on = (l: readonly { id: number; name: string }[]): Set<number> => new Set(l.flatMap((x) => (exits.includes(x.name) ? [x.id] : [])));
  return (await movesOf(site, set, { doors: on(site.wheel.doors), lifts: on(site.wheel.lifts), items: new Set() }, no))!;
};
const boardOf = ({ o }: Site, found: MovesFound): MoveBoard => ((m) => { if ('why' in m) throw new Error(m.why); return m.board; })(movesMade(found, o.index));
/** 결과 · 되는 여유 · 빠듯한 데와 막는 데 · 떼면 나가는 것 */
const told = (b: MoveBoard): string[] => b.lines.map((l) => [b.tables()[0]!.rows.find((r) => r[0] === l.no)![4], l.gap === undefined ? '' : `여유 ${b.gap(l)}`, ...l.marks.map((m) => `${b.told(m)}${m.id === undefined ? '' : ` ${b.name(m.id)}`}`), b.free(l), b.why(l)].filter(Boolean).join(' | '));

describe('나가는 설비', () => {
  let own: Site;
  let board: MoveBoard;
  beforeAll(async () => {
    own = await siteOf(house({ more: [T('BEAM', box(6200, 5000, 2000, 300), 1700, 300, { name: '보' }), T('PIPESEGMENT', box(0, 1800, 2000, 100), 1000, 100, { name: '관', joins: '보일러' })] }));
    board = boardOf(own, await solve(own));
  });
  it('문의 폭과 머리 위의 보에서 남는 만큼과, 사방으로 되는 가장 큰 여유를 말한다. 붙은 관은 제자리에서만 뗀 것으로 본다', () => {
    // 문은 1200 − 100 = 1100이라 (1100 − 800) / 2 = 150까지 된다. 두 문의 폭이 같아 어느 쪽에서 걸려도 된다
    expect(told(board)).toEqual([expect.stringMatching(/^나감 \| 여유 150 mm \| 머리 위의 것 1700 mm · 드는 값 1650 mm · 남음 50 mm 보 \|(.* \|)? 문의 폭 1100 mm · 드는 값 900 mm · 남음 200 mm (D|D\d D|E|D\d E) .*붙은 관과 보온 1개는 설비 둘레에서만 뗀 것으로 봄$/)]);
  });
  it('길은 놓인 자리에서 나가는 문 밖까지 걸리지 않고 이어진다', () => {
    const { route } = board.lines[0]!;
    const off = board.lines[0]!.of.at;
    const at = ([x, y]: readonly number[]): [number, number] => [(x! - off[0]) * 1e3 + 2700, (y! - off[1]) * 1e3 + 1900];
    // 표의 벽들과 문의 두 끝에서 뺀 50씩(벽의 가운데)과 몸의 귀와 변의 점들을 2 cm마다
    const walls = [[-200, -200, 8400, 0], [-200, 0, 0, 4200], [0, 4000, 6000, 4200], [6000, 0, 6200, 1500], [6099, 1500, 6101, 1550], [6099, 2650, 6101, 2700], [6000, 2700, 6200, 8200], [8200, 0, 8400, 8200], [6200, 8000, 6600, 8200], [6600, 8099, 6650, 8101], [7750, 8099, 7800, 8101], [7800, 8000, 8200, 8200]];
    const hits: string[] = [];
    route!.poses.forEach((b, i) => {
      const a = route!.poses[i - 1];
      if (!a) return;
      const n = Math.max(1, Math.ceil(Math.hypot(b.at[0] - a.at[0], b.at[1] - a.at[1]) / 0.02), Math.ceil(Math.abs(b.turn - a.turn) / 0.02));
      for (let k = 0; k <= n; k++) {
        const mix = (p: number, q: number): number => p + ((q - p) * k) / n;
        const ring = ringAt([mix(a.at[0], b.at[0]), mix(a.at[1], b.at[1])], mix(a.turn, b.turn), 0.748, 0.448).map(at);
        for (const [j, p] of ring.entries()) for (let s = 0; s < 1; s += 0.1) ((x, y) => walls.some((w) => x > w[0]! && x < w[2]! && y > w[1]! && y < w[3]!) && hits.push(`${x.toFixed(0)},${y.toFixed(0)}`))(p[0] + (ring[(j + 1) % 4]![0] - p[0]) * s, p[1] + (ring[(j + 1) % 4]![1] - p[1]) * s);
      }
    });
    const last = at(route!.poses.at(-1)!.at);
    expect([hits.slice(0, 3), last[1] > 8200 + 450, route!.gates.map((g) => own.site.wheel.whom(g.id).name).sort()]).toEqual([[], true, ['D', 'E']]);
  });
  it('표와 평면과 CSV와 이슈가 같은 것을 말하고, 넣은 값은 틀에 남는다', async () => {
    const [items, marks] = board.tables();
    expect([items!.rows[0]!.slice(0, 5), marks!.rows.length, board.lines[0]!.marks.length]).toEqual([['M1', '보일러', '1층', '1400 × 800 × 1500', '나감'], marks!.rows.length, marks!.rows.length]);
    const [page] = toEnd(board.lay(LOSS_PEN, { w: board.width(LOSS_PEN), h: Infinity }))!;
    const texts = page!.signs!.flatMap((s) => s.texts.map((t) => t.text));
    expect(['M1', ...board.lines[0]!.marks.map((m) => m.no)].filter((t) => !texts.includes(t))).toEqual([]);
    const csv = board.csv();
    expect([csv.every((r) => r.length === csv[0]!.length), csv[1]!.slice(3, 10), csv[1]![12], csv.find((r) => r[14] === '보')!.slice(13, 20)]).toEqual([true, ['M1', '보일러', 'IfcBoiler', '나감', 1400, 800, 1500], 150, ['머리 위의 것', '보', 1700, null, 1650, null, 50]]);
    // 나가는 것은 이슈로 보내지 않는다
    expect(moveIssues(board, new Map(), [0, 0, 0])).toEqual([]);
    expect(board.wires(board.lines[0]!)!.positions.length % 6).toBe(0);
    expect(formOf({ name: '틀', plans: [], sides: [], cuts: [], tables: ['moves'], ticks: [], move: { ...SET, step: 0, less: 9, lay: 'x', off: ' 칸막이 ' } })).toMatchObject({ tables: ['moves'], move: { gap: 0.05, step: 0, off: '칸막이', rules: [{ what: '보일러' }] } });
  });
  it('값이 비거나 나갈 데를 고르지 않으면 셈하지 않고, 바닥에 놓인 각과 크기는 파일의 것이다', async () => {
    const { gap: _, ...some } = SET;
    const why = (f: MovesFound): string => ((m) => ('why' in m ? m.why : ''))(movesMade(f, own.o.index));
    expect([why(await solve(own, some)), why(await solve(own, SET, [])), why(await solve(own, { ...SET, rules: [{ what: '변압기' }] }))]).toEqual([
      '여유와 끄는 높이와 턱과 물매와 문에서 뺄 값을 넣으면 셈합니다. 앱은 이 값들을 정하지 않습니다.', '나갈 문이나 나갈 방을 고르면 셈합니다.', '적은 말에 맞는 설비가 없어 아무것도 보지 않았습니다. 이름 · 형식 · 종류 · 클래스에 든 말로 넣어 주세요.',
    ]);
  });
});

it('못 나가면 막는 데와 떼면 나가는 것을 말하고, 여유만 모자라면 그렇게 말한다. 돌린 피트 파일을 먼 자리에 놓아도 같고, 앞 판과 견준다', async () => {
  const wall = T('WALL', box(6200, 5000, 2000, 100), 0, 3000, { name: '칸막이', holes: [door('P', box(6700, 5000, 800, 100))] });
  const far = await siteOf(house({ more: [wall] }), { turn: 17, unit: 'ft', at: [350_000, 120_000, 30_000] });
  const near = await siteOf(house({ d: 990 }));
  for (const s of [far, near]) {
    s.counted.moveSet = { ...SET, off: '칸막이', leaf: true };
    s.counted.movePicks = new Map(s.site.wheel.doors.flatMap((d) => (d.name === 'E' ? [[d.id, true] as const] : [])));
  }
  const [row] = (await far.counted.moves(no))!.rows!;
  // P는 800 − 100 = 700이고 문짝과 문틀을 떼도 800이라, 900이 드는 몸은 칸막이를 떼야 나간다
  expect([row!.state, row!.bars.map((b) => [b.kind, Math.round(b.has * 1e3), Math.round(b.need * 1e3), far.site.wheel.whom(b.id!).name]), row!.free!.one.map((id) => far.site.wheel.whom(id).name)]).toEqual(['no', [['door', 700, 900, 'P']], ['칸막이']]);
  // 990 − 100 = 890: 여유 50은 못 두지만 45까지는 된다. 문짝과 문틀을 떼면 990이라 된다
  const slim = boardOf(near, (await near.counted.moves(no))!);
  expect([slim.lines[0]!.state, slim.gap(slim.lines[0]!), slim.free(slim.lines[0]!), slim.told(slim.lines[0]!.marks[0]!)]).toEqual(['tight', '45 mm', expect.stringMatching(/^하나만 떼면 됨: .*D$/), '문의 폭 890 mm · 드는 값 900 mm · 모자람 10 mm']);
  const [issue] = moveIssues(slim, new Map([[slim.lines[0]!.of.id, 'g']]), [0, 0, 0]);
  expect([issue!.title, issue!.guid, issue!.description.includes('모자람 10 mm')]).toEqual(['설비를 꺼내 갈 길 · 여유가 모자람 · 보일러 · 1층', 'g', true]);
  const got = (await compareTable('moves', near.host, near.counted, { counted: far.counted, host: far.host, pairs: new Map(), changed: { any: { now: new Set() } } } as unknown as Revision, near.o.index.lengthUnit, no))!;
  expect(got.changes[0]!.how).toMatch(/^1층 · 보일러: 못 나감, 문의 폭 700 mm → 여유가 모자람, 사방의 여유 45 mm$/);
});

it('제자리에서 빠져나오지 못하면 방이 넓어도 못 나간다. 눕혀도 되면 낮은 데를 지난다. 바닥이 없으면 모른다', async () => {
  // 5 mm씩 뜬 두 기둥 사이에 섰고 앞은 1300만 트였다: 1400은 곧게 나올 수 없고, 돌 자리도 없다
  const pinned = await siteOf(house({ more: [T('COLUMN', box(3405, 1400, 200, 1000), 0, 3000, { name: '기둥동' }), T('COLUMN', box(1795, 1400, 200, 1000), 0, 3000, { name: '기둥서' }), T('WALL', box(1700, 1200, 2000, 100), 0, 3000, { name: '뒤' }), T('WALL', box(1700, 2500, 300, 100), 0, 3000, { name: '앞서' }), T('WALL', box(3300, 2500, 400, 100), 0, 3000, { name: '앞동' })] }));
  const stuck = (await solve(pinned)).rows![0]!;
  expect([stuck.state, stuck.why, stuck.held.map((id) => pinned.site.wheel.whom(id).name).sort()]).toEqual(['no', 'fit', ['기둥동', '기둥서']]);
  // 복도의 보 밑이 1580: 여유 없이 세워서는 1600이 들고, 1500 × 800으로 눕히면 1500이 든다
  const low = await siteOf(house({ more: [T('BEAM', box(6200, 5000, 2000, 300), 1580, 400, { name: '보' })] }));
  const laid = (await solve(low, { ...SET, gap: 0, lay: true })).rows![0]!;
  expect([laid.state, laid.laid, [laid.size.long, laid.size.wide, laid.size.high].map((v) => Math.round(v * 1e3))]).toEqual(['out', true, [1500, 800, 1400]]);
  const bare = await siteOf(house().filter((i) => i.name !== '판'));
  expect((await solve(bare)).rows![0]).toMatchObject({ state: 'unknown', why: 'floor' });
  // 복도(방으로 적힘)에만 바닥판이 없다: 못 나가는 것이 아니라 모르는 것이다
  const gap = await siteOf(house({ more: [T('SPACE', box(6200, 0, 2000, 8000), 0, 2800, { name: '복도' })] }).map((i) => (i.name === '판' ? { ...i, ring: [[-3000, -3000], [6100, -3000], [6100, 8000], [11_000, 8000], [11_000, 13_000], [-3000, 13_000]] } : i)));
  expect((await solve(gap)).rows![0]).toMatchObject({ state: 'unknown', why: 'void' });
});

it('문을 끼우지 않은 바깥 개구부로도 나간다. 머리가 낮으면 그 높이를 말하고, 고르지 않은 문 E로 돌아 나가 그 앞에 서는 것을 나갔다고 하지 않는다', async () => {
  const seen: unknown[] = [];
  for (const h of [2300, 1500]) {
    const s = await siteOf(house().map((i) => (i.name === '동' ? { ...i, holes: [{ cls: 'NONE', ring: box(8200, 5000, 200, 1400), z: 0, h }] } : i)));
    const [hole] = s.site.holes;
    const { rows } = (await movesOf(s.site, SET, { doors: new Set([hole!.id]), lifts: new Set(), items: new Set() }, no))!;
    seen.push([s.site.holes.length, hole!.name, Math.round(hole!.wide * 1e3), rows![0]!.state, rows![0]!.route?.exit === hole!.id, rows![0]!.bars.map((b) => [b.kind, Math.round(b.has * 1e3)]), rows![0]!.high && Math.round(rows![0]!.high * 1e3)]);
  }
  expect(seen).toEqual([[1, '동', 1400, 'out', true, [], undefined], [1, '동', 1400, 'no', false, [['low', 1500]], 1500]]);
});

it('다른 층은 적힌 칸의 안 치수에 몸이 드는 엘리베이터로만 건넌다', async () => {
  const items = (cabin?: [number, number, number]): ThermItem[] => [0, 1].flatMap((storey): ThermItem[] => [
    T('SLAB', storey ? box(-200, -200, 8400, 4400) : box(-3000, -3000, 14000, 10000), -200, 200, { name: '판' }), T('WALL', box(-200, -200, 8400, 200), 0, 2800, { holes: storey ? [] : [door('E', box(6000, -200, 1200, 200))] }), T('WALL', box(-200, 0, 200, 4000), 0, 2800), T('WALL', box(8000, 0, 200, 4000), 0, 2800),
    T('WALL', box(-200, 4000, 8400, 200), 0, 2800, { holes: [door(`L${storey}`, box(4400, 4000, 1200, 200))] }), T('WALL', box(3900, 4200, 100, 2100), 0, 2800), T('WALL', box(6200, 4200, 100, 2100), 0, 2800), T('WALL', box(3900, 6300, 2400, 100), 0, 2800),
  ].map((i) => ({ ...i, storey }))).concat([{ ...T('BOILER', box(1000, 1000, 1400, 800), 0, 1500, { name: '보일러' }), storey: 1 }, T('TRANSPORTELEMENT', box(4000, 4200, 2200, 2100), 0, 2300, { name: '승강기', ...(cabin ? { cabin } : {}) })]);
  const floors = [{ name: '1층', z: 0 }, { name: '2층', z: 3000 }];
  const seen: unknown[] = [];
  for (const cabin of [[1450, 1700, 2300], [1300, 1380, 2300], undefined] as const) {
    const s = await siteOf(items(cabin as [number, number, number] | undefined), {}, floors);
    const f = await solve(s, SET, ['E', '승강기']);
    const spot = f.rows![0]!.spots.find((x) => x.kind === 'cabin');
    seen.push([f.rows![0]!.state, spot && [spot.has, spot.need].map((v) => Math.round(v * 1e3)), f.mutes.length]);
  }
  // 폭 1450에는 1500이 가로로 들지 않으니 세로로: 깊이 1700에 1500, 폭 1450에 900이 든다
  expect(seen).toEqual([['out', [1700, 1500], 0], ['no', undefined, 0], ['no', undefined, 1]]);
});

it('바닥판 위에 얹은 경사로로 오르고, 경사로의 뒤는 낭떠러지라 지나지 못한다(바퀴로 갈 수 있는 길에서도)', async () => {
  const items = (deck: boolean): ThermItem[] => [
    T('SLAB', box(-3000, -3000, 16000, 10000), -200, 200, { name: '판' }), T('WALL', box(-200, -200, 9400, 200), 0, 2800), T('WALL', box(-200, 4000, 9400, 200), 0, 2800), T('WALL', box(9000, 0, 200, 4000), 0, 2800), T('WALL', box(-200, 0, 200, 4000), 0, 2800, { holes: [door('E', box(-200, 1500, 200, 1200))] }),
    { cls: 'RAMP', storey: 0, ring: [], side: { ring: [[3000, 0], [6000, 300], [6000, 0]], from: 0, to: 4000 }, name: '경사로' }, ...(deck ? [T('SLAB', box(6000, 0, 3000, 4000), 0, 300, { name: '단' })] : []),
    T('SPACE', box(6200, 200, 2600, 3600), deck ? 300 : 0, 2400, { name: '안' }), T('BOILER', box(7000, 1500, 1000, 700), deck ? 300 : 0, 1000, { name: '보일러' }),
  ];
  const seen: unknown[] = [];
  for (const deck of [true, false]) {
    const s = await siteOf(items(deck));
    const wheels = await wheelsOf(s.site.wheel, { wide: 0.7, turn: 0.9, step: 0.02, slope: 0.12, less: 0.05 }, new Map(s.site.wheel.doors.map((d) => [d.id, true])), no);
    seen.push([(await solve(s, { ...SET, slope: 0.12 })).rows![0]!.state, wheels!.solved!.rooms.map((r) => r.state)]);
  }
  expect(seen).toEqual([['out', ['yes']], ['no', ['no']]]);
});

it('넓은 방의 벽 가운데에 붙어 놓인 설비도 나간다. 벽 없이 나뉜 얕은 방에도 긴 몸이 들어간다(바퀴로 갈 수 있는 길에서도)', async () => {
  const s = await siteOf(house({ at: [2000, 60] }));
  expect((await solve(s)).rows![0]!.state).toBe('out');
  const strip = await siteOf([T('SLAB', box(-2000, -2000, 12_000, 10_000), -200, 200), T('WALL', box(-200, -200, 8400, 200), 0, 2800), T('WALL', box(-200, 6000, 8400, 200), 0, 2800), T('WALL', box(8000, 0, 200, 6000), 0, 2800), T('WALL', box(-200, 0, 200, 6000), 0, 2800, { holes: [door('E', box(-200, 2500, 200, 1000))] }), T('SPACE', box(0, 640, 8000, 5360), 0, 2700, { name: '홀' }), T('SPACE', box(2000, 0, 4000, 640), 0, 2700, { name: '얕은 방' })]);
  const wheels = await wheelsOf(strip.site.wheel, { wide: 0.7, turn: 0.9, step: 0.02, slope: 0.1, less: 0.05, long: 1.2 }, new Map(strip.site.wheel.doors.map((d) => [d.id, true] as const)), no);
  // 얕은 방(깊이 640)에는 들어가지만 0.9 m 원으로 돌지는 못한다
  expect(wheels!.solved!.rooms.map((r) => r.state)).toEqual(['yes', 'door']);
});

it('문 바로 뒤를 다른 벽이 막고 서면 지나지 못한다(바퀴로 갈 수 있는 길에서도). 붙은 얇은 마감이나 두 겹이 다 뚫린 것은 지난다', async () => {
  const seen: unknown[] = [];
  for (const wall of [T('WALL', box(6280, 0, 100, 8000), 0, 3000), T('WALL', box(6200, 0, 20, 8000), 0, 3000), T('WALL', box(6280, 0, 100, 8000), 0, 3000, { holes: [{ cls: 'NONE', ring: box(6280, 1500, 100, 1200), z: 0, h: 2100 }] })]) {
    const s = await siteOf(house({ more: [wall] }));
    const wheels = await wheelsOf(s.site.wheel, { wide: 0.7, turn: 0.9, step: 0.02, slope: 0.12, less: 0.05 }, new Map(s.site.wheel.doors.flatMap((d) => (d.name === 'E' ? [[d.id, true] as const] : []))), no);
    seen.push([wheels!.solved!.rooms.map((r) => r.state), ...(seen.length ? [] : [(await solve(s)).rows![0]!.state])]);
  }
  expect(seen).toEqual([[['no'], 'no'], [['yes']], [['yes']]]);
});

it('넣는 표를 읽고 적으며, 두른 가장 작은 네모는 돌아 놓인 것도 그 각으로 두른다', () => {
  expect([rulesIn('보일러 | 1400 | 800\n[고른 것]\n공조기|||1,8', 1e-3), rulesIn('보일러\n보일러 | 900', 1e-3), rulesIn('보일러 | 1,400', 1e-3), rulesIn('| 900', 1e-3), rulesIn('a|1|2|3|4', 1)].map((x) => (Array.isArray(x) ? rulesText(x, 1e-3, (s) => s) : x))).toEqual([{ line: 3, why: 'size' }, { line: 2, why: 'twice' }, { line: 1, why: 'size' }, { line: 1, why: 'what' }, { line: 1, why: 'cells' }]);
  expect(rulesText(rulesIn('보일러 | 1400 | 800\n[고른 것]\n공조기|||1800', 1e-3) as MoveSet['rules'], 1e-3, (s) => s)).toBe('보일러 | 1400 | 800\n[고른 것]\n공조기 |  |  | 1800');
  expect(moveSetOf({ rules: [{ what: 'a', long: 99 }, 3], gap: -1, lift: 0, off: '' })).toEqual({ rules: [{ what: 'a' }], lift: 0 });
  const got = boxAround([...ringAt([5, 3], 0.4, 0.7, 0.4), [5, 3], [5.1, 3]])!;
  expect([got.at.map((v) => v.toFixed(6)), got.long.toFixed(6), got.wide.toFixed(6), (((got.turn - 0.4) % Math.PI) + Math.PI) % Math.PI < 1e-9 || Math.abs((((got.turn - 0.4) % Math.PI) + Math.PI) % Math.PI - Math.PI) < 1e-9]).toEqual([['5.000000', '3.000000'], '1.400000', '0.800000', true]);
});

it('모퉁이를 도는 데에서 먼저 걸리는데 문의 폭만큼 남는다고 하지 않는다(133차)', async () => {
  // 1180과 1100 폭의 복도가 직각으로 만나고 끝의 문은 1000이다. 1083 × 850을 돌리며 지날 때 되는 여유는 min_θ (a cosθ + b sinθ − w) ÷ (sinθ cosθ)에서 72.9이고 문에서는 75다
  const [a, b, l, w] = [1180, 1100, 1083, 850];
  const most = (v: number): number => Array.from({ length: 899 }, (_, i) => ((i + 1) / 900) * (Math.PI / 2)).reduce((m, t) => Math.min(m, (a * Math.cos(t) + b * Math.sin(t) - v) / (Math.sin(t) * Math.cos(t))), Infinity);
  const free = Array.from({ length: 1000 }, (_, i) => i / 10).filter((g) => l + 2 * g <= most(w + 2 * g)).at(-1)!;
  const site = await siteOf([
    T('SLAB', box(-3000, -3000, 14000, 16000), -200, 200), T('WALL', box(-200, -200, 6400 + b, 200), 0, 3000), T('WALL', box(-200, 0, 200, a + 200), 0, 3000), T('WALL', box(0, a, 6000, 200), 0, 3000), T('WALL', box(5800, a + 200, 200, 6800 - a), 0, 3000), T('WALL', box(6000 + b, 0, 200, 7000), 0, 3000),
    T('WALL', box(5800, 7000, b + 400, 200), 0, 3000, { holes: [door('E', box(6050, 7000, b - 100, 200), { outer: true })] }), T('SPACE', box(0, 0, 6000, a), 0, 2800, { name: '복도' }), T('BOILER', box(4500, (a - w) / 2, l, w), 0, 1500, { name: '보일러' }),
  ]);
  const [row] = (await solve(site, { ...SET, less: 0, drop: 0 })).rows!;
  const gap = row!.gap! * 1e3;
  expect([row!.state, Math.round(free), gap <= free + 0.5, gap >= free - 5.2]).toEqual(['out', 73, true, true]);
});

it('모퉁이를 겨우 도는 설비도 먼 자리에 놓이면 여유를 비우지 않는다. 길을 적지 못하면 조금 덜 두고 찾는다(134차)', async () => {
  // 폭 1460과 1220의 복도가 꺾인 데를 2310 × 570이 돈다: 식에서 되는 여유는 55.1 mm이고 넣은 것은 50 mm다
  const [a, b] = [1460, 1220];
  const items = [
    T('SLAB', box(-3000, -3000, 14000, 16000), -200, 200),
    ...[box(-200, -200, 6400 + b, 200), box(-200, 0, 200, a + 200), box(0, a, 6000, 200), box(5800, a + 200, 200, 6800 - a), box(6000 + b, 0, 200, 7000)].map((r) => T('WALL', r, 0, 3000)),
    T('WALL', box(5800, 7000, b + 400, 200), 0, 3000, { holes: [door('E', box(6050, 7000, b - 100, 200), { outer: true })] }),
    T('SPACE', box(0, 0, 6000, a), 0, 2800), T('BOILER', box(800, 445, 2310, 570), 0, 1500, { name: '보일러' }),
  ];
  const own = await siteOf(items, { turn: 240.2, unit: 'ft', at: [410_000, -230_000, 12_000] });
  const row = (await solve(own, { ...SET, less: 0, drop: 0 })).rows![0]!;
  expect([row.state, !!row.route, row.gap! > 0.05 && row.gap! < 0.0556]).toEqual(['out', true, true]);
});
it('모퉁이를 도는 답은 밖의 바닥이 어떻게 잘렸는지에 따라 달라지지 않는다(124차 — 같은 복도를 놓은 각에 따라 되는 여유가 22와 38 mm였다)', () => {
  const box_ = (x: number, y: number, w: number, h: number): number[] => segsOf([x, y, x + w, y, x + w, y + h, x, y + h]);
  // 폭 1.2의 복도 둘이 직각으로 만나고, 북쪽 끝의 문 밖은 길의 둘레로 자른 바닥이다
  const whole = segsOf([3.4, -5.2, -3.924, -5.2, -3.66, -5.837, -2.223, -6.432, 2.06, -6.2, 3.497, -5.604, 3.689, -5.458, 3.89, -5.066, 4.486, -3.629, 4.574, -2.934, 4.51, 3.137, 3.915, 4.574, 2.478, 5.169, 1.763, 5.253, 1.629, 5.248, 1.501, 5.209, 0.063, 4.614, -0.532, 3.176, -0.776, 2.205, -0.18, 0.768, 0.474, 0.497, 0.503, -2.33, -2.223, -2.368, -3.66, -2.963, -3.924, -3.6, 1.8, -3.6, 1.8, 2.2, 2.05, 2.2, 2.05, 2, 2, 2, 2, -3.8, -5, -3.8, -5, -5, 3.2, -5, 3.2, 2, 3.15, 2, 3.15, 2.2, 3.4, 2.2]);
  const goes = (long: number, wide: number): boolean => toEnd(gaugeTurns({ sheets: [{ whole, core: toEnd(inset(whole, wide / 2 - 5e-4))!, doors: [] }], joints: [], cabins: [], starts: [{ sheet: 0, zone: box_(1.5, 3.3, 2.2, 1), holes: [] }], goals: [{ rooms: [{ sheet: 0, segs: box_(-3.25, -4.43, 0.06, 0.06) }], turns: [], pose: { at: [-3.22, -4.4], turn: 0 } }], trace: 'ask' }, wide, long))!.goals[0]!.enter;
  // 한계는 길이 = 2 × (1.2√2 − 폭): 0.67에서 2.054, 0.7에서 1.994
  expect([goes(2.024, 0.67), goes(2.054, 0.7)]).toEqual([true, false]);
});
