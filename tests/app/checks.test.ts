/** 설계 점검표(97차): 표에서 지은 작은 집들에서 잰 값이 손셈과 같은지, 한계를 넘은 것과 견줄 수 없는 것을 가르는지. 무작위 견줌은 저장소에 넣지 않았다 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkSetOf, judge, limitOf, type CheckKind, type CheckRule } from '../../src/app/checkbook';
import { openShare } from '../../src/ifc/model/windowshare';
import { checksMade, lineAt } from '../../src/app/checkdlg';
import type { ChecksFound, CheckRow } from '../../src/app/checkjobs';
import { nearby } from '../../src/app/checkmath';
import { CHECK_PEN } from '../../src/app/checksheet';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { Cover, segsOf } from '../../src/app/planarea';
import { formOf } from '../../src/app/setform';
import { drive } from '../../src/app/sheetset';
import { Visibility } from '../../src/app/visibility';
import { opened, type Opened } from './modelcheck';
import { box, wall, walkIfc, type Hole, type Level, type P2, type Thing } from './walkhouse';

type Room = NonNullable<Level['rooms']>[number];
const SLIDE = ['SLIDINGHORIZONTAL', 'SLIDINGHORIZONTAL'];
const win = (x: number, y: number, more: Partial<Hole> = {}): Hole => ({ at: [x, y], w: 1500, h: 1200, z: 900, win: { glazed: 0.8, panels: SLIDE }, ...more });
/** 남쪽 벽의 바깥 문(유리 없음) */
const out = (y: number, more: Partial<Hole> = {}): Hole => ({ at: [500, y - 100], w: 900, outer: true, glazed: 0, ...more });
/** 안쪽이 w × d인 네 벽과 바닥판. 바닥판의 아랫면이 2800 */
const shell = (y: number, w: number, d: number, south: Hole[], north: Hole[] = [], top = true): Thing[] => [
  { ring: wall([-200, y - 100], [w + 200, y - 100]), holes: south }, { ring: wall([-200, y + d + 100], [w + 200, y + d + 100]), holes: north }, { ring: wall([-100, y], [-100, y + d]) }, { ring: wall([w + 100, y], [w + 100, y + d]) },
  ...(top ? [{ cls: 'SLAB', ring: box(-200, y - 200, w + 400, d + 400), z: 2800, h: 200 }] : []),
];
const ceiling = (x: number, y: number, w: number, d: number, z: number): Thing => ({ cls: 'COVERING', pt: 'CEILING', ring: box(x, y, w, d), z, h: 12 });
const slope = (y: number, side: P2[]) => ({ at: [0, y + 3000] as P2, side, wide: 3000 });
type Values = Partial<Record<CheckKind, number | [number, number] | null>>;
interface Plot {
  rooms: (Omit<Room, 'no'> & { want: Values })[];
  things: Thing[];
}
/** 붙박이(왼쪽 70%)와 여닫이, 위가 붙박이(40%)이고 아래가 미닫이 두 짝(1 : 2). as는 창짝을 적는 꼴 */
const mixed = (...as: ('own' | 'type' | 'plates')[]): ((y: number) => Plot) => (y) => ({ rooms: [{ ring: box(0, y, 4000, 3000), name: '공부방', want: { light: 30, air: [15 * (0.3 + 0.6 / 3), 15 * (0.3 + 0.6 / 3) + 15.75] } }], things: shell(y, 4000, 3000, [out(y)], [win(1000, y + 3100, { win: { panels: ['SIDEHUNGLEFTHAND', 'FIXEDCASEMENT'], seats: ['RIGHT', 'LEFT'], split: [0.7], ...(as[0] ? { as: as[0] } : {}) } }), win(3000, y + 3100, { win: { panels: ['FIXEDCASEMENT', ...SLIDE], seats: ['TOP', 'LEFT', 'RIGHT'], parts: 'TRIPLE_PANEL_TOP', split: [1 / 3, null, 0.6], ...(as[1] ? { as: as[1] } : {}) } })]) });
/** 저마다 20 m 떨어진 집들. 넓이는 4 × 3 = 12 m²가 많다 */
const PLOTS: Record<string, (y: number) => Plot> = {
  // 방의 형상은 2600까지, 윗바닥은 2800: 어느 쪽이 반자인지 모른다
  낮게: (y) => ({ rooms: [{ ring: box(0, y, 4000, 3000), h: 2600, name: '침실', want: { light: 15, glass: 12, air: [7.5, 23.25], low: [2600, 2800], mean: [2600, 2800], beam: null, door: 900, wide: 3000 } }], things: shell(y, 4000, 3000, [out(y)], [win(2000, y + 3100)]) }),
  // 반자는 절반, 드러난 보와 반자 속의 보. 창에는 적힌 것이 없고, 문의 유리도 모른다
  절반: (y) => ({ rooms: [{ ring: box(0, y, 4000, 3000), h: 2800, name: '거실', want: { light: [15, 30.75], glass: [0, 30.75], air: [0, 30.75], low: 2400, mean: 2600, beam: 2500 } }], things: [...shell(y, 4000, 3000, [out(y, { glazed: undefined })], [win(2000, y + 3100, { win: {} })]), ceiling(0, y, 2000, 3000, 2400), { cls: 'BEAM', ring: box(1000, y, 300, 3000), z: 2450, h: 350 }, { cls: 'BEAM', ring: box(3000, y, 300, 3000), z: 2500, h: 300 }] }),
  // 기운 지붕 밑의 상자인 방: 지붕은 2000 ~ 3000, 방은 2600까지
  경사: (y) => ({ rooms: [{ ring: box(0, y, 4000, 3000), h: 2600, name: '다락', want: { low: 2000, mean: [2420, 2500], light: 0 } }], things: [...shell(y, 4000, 3000, [out(y)], [], false).map((t) => ({ ...t, h: 2000 })), { cls: 'ROOF', slope: slope(y, [[0, 2000], [4000, 3000], [4000, 3200], [0, 2200]]) }] }),
  // 현관 1 m가 150 낮다
  단차: (y) => ({ rooms: [{ slope: slope(y, [[0, -150], [1000, -150], [1000, 0], [4000, 0], [4000, 2400], [0, 2400]]), name: '현관', want: { low: 2400, mean: 2437.5 } }], things: [...shell(y, 4000, 3000, [out(y)]), ceiling(0, y, 4000, 3000, 2400)] }),
  // 거실의 창은 발코니로 났다
  발코니: (y) => ({ rooms: [{ ring: box(0, y, 4000, 2000), name: '거실', want: { light: 0 } }, { ring: box(0, y + 2200, 4000, 800), name: '발코니', want: { light: 56.25 } }], things: [...shell(y, 4000, 3000, [out(y)], [win(2000, y + 3100)]), { ring: wall([0, y + 2100], [4000, y + 2100]), holes: [win(2000, y + 2100)] }] }),
  // 두 방에 걸친 창, 붙박이장처럼 딸린 방의 좁은 문
  걸침: (y) => ({ rooms: [{ ring: box(0, y, 1950, 3000), name: '침실', want: { light: (1.45 * 1.2 / 5.85) * 100, door: 900, wide: 1950 } }, { ring: box(2050, y, 1950, 3000), name: '붙박이장', want: { light: (1.45 * 1.2 / 5.85) * 100, door: 600 } }], things: [...shell(y, 4000, 3000, [out(y)], [win(2000, y + 3100, { w: 3000 })]), { ring: wall([2000, y], [2000, y + 3000], 100), holes: [{ at: [2000, y + 600], turn: 90, w: 600 }] }] }),
  // 안팎에 창을 따로 적은 겹창: 한 번만 세고, 안쪽이 붙박이면 열리지 않는다(125차)
  겹창: (y) => ({ rooms: [{ ring: box(0, y, 4000, 3000), name: '창고', want: { light: 15, air: [0, 15.75] } }], things: [...shell(y, 4000, 3000, [out(y)], [win(2000, y + 3100)]), { cls: 'WINDOW', ring: box(1250, y + 3020, 1500, 50), z: 900, h: 1200, name: '속창', win: { panels: ['FIXEDCASEMENT'] } }] }),
  // 두 방에 걸친 창의 왼쪽은 붙박이, 오른쪽은 여닫이: 열리는 짝이 어느 방 쪽인지 모른다(125차)
  반쪽걸침: (y) => ({ rooms: [{ ring: box(0, y, 1950, 3000), name: '서재', want: { light: (1.74 / 5.85) * 100 } }, { ring: box(2050, y, 1950, 3000), name: '창고', want: { light: (1.74 / 5.85) * 100, air: [0, (1.74 / 5.85) * 100] } }], things: [...shell(y, 4000, 3000, [out(y)], [win(2000, y + 3100, { w: 3000, win: { panels: ['FIXEDCASEMENT', 'SIDEHUNGLEFTHAND'], seats: ['LEFT', 'RIGHT'], parts: 'DOUBLE_PANEL_VERTICAL', split: [0.5, null, null] } })]), { ring: wall([2000, y], [2000, y + 3000], 100) }] }),
  // 벽에서 나온 기둥과 가운데 선 기둥, 문이 들어간 자리
  복도: (y) => ({ rooms: [{ ring: box(0, y, 8000, 2400), name: '복도', want: { wide: 1000 } }], things: [...shell(y, 8000, 2400, [out(y)]), { cls: 'COLUMN', ring: box(4000, y + 1000, 400, 400) }] }),
  // 나란히 선 두 기둥(틈 1200 · 500 · 600)과, 길이 쪽으로 늘어선 기둥(틈 900, 옆 2000)
  기둥둘: (y) => ({ rooms: [{ ring: box(0, y, 8000, 2900), name: '복도', want: { wide: 1200 } }], things: [...shell(y, 8000, 2900, [out(y)]), ...[1200, 2000].map((d) => ({ cls: 'COLUMN', ring: box(4000, y + d, 300, 300) }))] }),
  기둥줄: (y) => ({ rooms: [{ ring: box(0, y, 14000, 4300), name: '복도', want: { wide: 2000 } }], things: [...shell(y, 14000, 4300, [out(y)]), ...[0, 1, 2, 3, 4, 5, 6].map((i) => ({ cls: 'COLUMN', ring: box(3000 + i * 1200, y + 2000, 300, 300) }))] }),
  섞인창: mixed(),
  // IFC4.3이 권하는 속성 세트로 적은 것(107차)
  섞인창세트: mixed('own', 'plates'),
  섞인창형식: mixed('type', 'type'),
  벽감: (y) => ({ rooms: [{ ring: [[0, y], [8000, y], [8000, y + 1500], [4900, y + 1500], [4900, y + 2100], [4000, y + 2100], [4000, y + 1500], [0, y + 1500]], name: '중복도', want: { wide: 1200 } }], things: [...shell(y, 8000, 2100, [out(y)]), { ring: box(0, y + 1500, 4000, 600) }, { ring: box(4900, y + 1500, 3100, 600) }, { cls: 'COLUMN', ring: box(6000, y + 1200, 300, 300) }] }),
  // 벽의 가운데 선까지 그린 방: 넓이는 그 윤곽의 것이고 높이와 폭은 벽 안쪽이다
  중심선: (y) => ({ rooms: [{ ring: box(-100, y - 100, 4200, 3200), h: 2800, name: '서재', want: { light: (1.8 / 13.44) * 100, low: 2400, mean: 2400, wide: 3000 } }], things: [...shell(y, 4000, 3000, [out(y)], [win(2000, y + 3100)]), ceiling(0, y, 4000, 3000, 2400)] }),
  // 세 변은 벽의 가운데 선까지, 한 변은 벽면에 150 못 미치게 그린 방: 벽 속의 띠는 높이에 넣지 않는다(99차 검토 — 평균이 2430이었다)
  한변짧음: (y) => ({ rooms: [{ ring: box(-100, y - 100, 3950, 3200), h: 2800, name: '서재', want: { low: 2400, mean: 2400 } }], things: [...shell(y, 4000, 3000, [out(y)]), ceiling(0, y, 4000, 3000, 2400)] }),
};
const plots = Object.entries(PLOTS).map(([name, of], i) => ({ name, ...of(i * 20_000) }));
const noOf = (name: string, i = 0): string => `${name}${i}`;

describe('파일에서', () => {
  let o: Opened;
  let host: CutHost;
  let counted: Counted;
  let found: ChecksFound;
  beforeAll(async () => {
    o = await opened(walkIfc([{ name: '1층', z: 0, entrance: true, rooms: [...plots.flatMap((p) => p.rooms.map((r, i) => ({ ...r, no: noOf(p.name, i) }))), { ring: box(0, -20_000, 1000, 1000), no: '마당', outside: true }], things: plots.flatMap((p) => p.things), stairs: [{ at: [20_000, 0], dir: 0, n: 11, rise: 180, going: 260, wide: 1100 }] }], { turn: 25, at: [40_000, -70_000, 0] }));
    host = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
    counted = new Counted(host);
    found = (await counted.checks(() => false))!;
  });
  afterAll(() => o.c.dispose());
  const row = (no: string, all = found): CheckRow => all.rooms.find((r) => r.room!.fact.number === no)!;

  it('창의 비와 높이와 폭이 손셈과 같고, 파일이 말하지 않은 것은 구간이다', () => {
    const off = plots.flatMap((p) => p.rooms.flatMap((r, i) => (Object.entries(r.want) as [CheckKind, Values[CheckKind]][]).flatMap(([kind, want]) => {
      const v = row(noOf(p.name, i)).values[kind]?.v?.map((x) => x * (/light|glass|air/.test(kind) ? 100 : 1000));
      const [lo, hi] = Array.isArray(want) ? want : [want, want];
      return want === null ? (v ? [`${p.name}${i} ${kind} ${v}`] : []) : v && Math.abs(v[0]! - lo!) < 0.5 && Math.abs(v[1]! - hi!) < 0.5 ? [] : [`${p.name}${i} ${kind} ${v} 답 ${want}`];
    })));
    expect(off).toEqual([]);
    expect([row('낮게0').values.low!.why, row('절반0').values.air!.why, row('발코니0').inner!.toFixed(2), row('마당'), found.outside]).toEqual([['top'], ['leaf', 'sash'], '1.80', undefined, 1]);
    const [stair] = found.stairs;
    expect(['rise', 'going', 'tread'].map((k) => Math.round(stair!.values[k as CheckKind]!.v![0] * 1e4) / 10)).toEqual([180, 260, 1100]);
  });

  it('밖으로 볼 방의 이름을 넣으면 그리로 난 창을 센다', async () => {
    const got = (await counted.checks(() => false, '발코니, 베란다'))!;
    expect([row('발코니0', got).values.light!.v!.map((v) => Math.round(v * 1e4) / 100), row('발코니0', got).inner]).toEqual([[22.5, 22.5], undefined]);
  });

  it('이름으로 고른 한계가 온 방의 것보다 먼저고, 구간이 한계에 걸치면 견줄 수 없다고 한다', async () => {
    const rules: CheckRule[] = [{ kind: 'low', names: '', limit: 2.3 }, { kind: 'low', names: '침실 · 거실', limit: 2.7 }, { kind: 'low', names: '침실', limit: 2.65 }, { kind: 'light', names: '거실', limit: 0.1 }, { kind: 'wide', names: '복도', limit: 1.2 }, { kind: 'rise', names: '', limit: 0.17 }];
    const made = checksMade(found, o.index.lengthUnit, { rules });
    if ('why' in made) throw new Error(made.why);
    const { board } = made;
    const says = (v: string): string[] => board.lines.filter((l) => l.verdict === v).map((l) => `${l.row.title} ${l.kind}`);
    expect(says('over').sort()).toEqual(['ST1 rise', '경사0 다락 low', '발코니0 거실 light', '복도0 복도 wide', '절반0 거실 low']);
    // 침실과 거실에는 2700을 댄다(2650보다 까다롭다). 방의 형상이 2600까지고 윗바닥이 2800이면 견줄 수 없다
    expect([says('unsure').sort(), board.lines.find((l) => l.row.title === '벽감0 중복도' && l.kind === 'wide')!.verdict, board.cell(row('복도0'), 'wide'), board.cell(row('절반0'), 'light'), board.cell(row('낮게0'), 'low')]).toEqual([['걸침0 침실 low', '낮게0 침실 low', '발코니0 거실 low'], 'fine', '1000 (-200) !', '15% ~ 30.7% (+5%)', '2600 ~ 2800 (-100) ?']);
    const csv = board.csv();
    expect([csv[0]!.length, csv.every((r) => r.length === csv[0]!.length), csv[1]!.slice(11, 12), csv.find((r) => r[2] === '복도0' && r[9] !== null && r[5] === '방의 폭(가장 좁은 데)')!.slice(6, 12)]).toEqual([14, true, ['넘음'], [1000, 1000, 'mm', 1200, -200, '넘음']]);
    const pages = (await drive(board.lay(CHECK_PEN, { w: board.width(CHECK_PEN), h: Infinity }), () => false))!;
    expect([...new Set(pages.flatMap((p) => p.cells!.map((c) => c.key)))]).toEqual(['한계를 넘은 것', '견줄 수 없는 것', '1층', '계단과 경사로']);
    // 넘은 것이 없고 비고가 빈 방까지 모두 한 줄씩
    const words = pages.flatMap((p) => p.signs!.flatMap((s) => s.texts.map((t) => t.text)));
    expect(found.rooms.filter((r) => !words.includes(r.title)).map((r) => r.title)).toEqual([]);
    // 버리고 올려 적는다는 것을 종이에 말한다
    expect(words.filter((t) => t.includes('0.1%까지 버리고'))).toHaveLength(1);
    // 좁은 용지에서는 갈래를 나눈 두 표로
    const half = (await drive(board.lay(CHECK_PEN, { w: board.width(CHECK_PEN) * 0.6, h: Infinity }), () => false))!;
    expect([...new Set(half.flatMap((p) => p.cells!.map((c) => c.key)).filter((k) => k.startsWith('1층')))]).toEqual(['1층', '1층 (이어서)']);
    // 한계가 없으면 잰 값만
    const bare = checksMade(found, o.index.lengthUnit, { rules: [] });
    expect('why' in bare ? bare.why : [bare.board.lines.length, bare.notes.some((t) => t.includes('한계'))]).toEqual([0, false]);
    // 화면의 자리: 바닥에 내려 그린 것까지
    const line = lineAt([[[0, 0, 2], [1, 0, 2]]], 0);
    expect([...line.positions]).toEqual([0, 0, 0, 1, 0, 0, 0, 0, Math.fround(-1.92), 1, 0, Math.fround(-1.92)]);
  });
});

it('방의 상자 밖을 버린 도형도 상자 안에서는 온 도형과 같은 답을 한다', () => {
  let s = 7;
  const r = (): number => ((s = (s * 48271) % 2147483647), s / 2147483647);
  let [off, inside] = [0, 0];
  for (let k = 0; k < 150; k++) {
    // 별 모양 고리 하나와, 상자의 변과 나란한 네모
    const [cx, cy, big, n] = [r() * 10, r() * 10, 2 + r() * 5, 4 + Math.floor(r() * 5)];
    const segs = segsOf(Array.from({ length: n }, (_, i) => ((a, q) => [cx + q * Math.cos(a), cy + q * Math.sin(a)])((i / n) * 2 * Math.PI, big * (0.4 + 0.6 * r()))).flat());
    const [x, y] = [Math.floor(r() * 8), Math.floor(r() * 8)];
    segsOf([x, y, x + 4, y, x + 4, y + 3, x, y + 3], segs);
    const at = [Math.floor(r() * 8), Math.floor(r() * 8)] as const;
    const own: number[] = [];
    nearby(segs, [at[0], at[1], at[0] + 3, at[1] + 2], own, [1, 2]);
    const [whole, part] = [new Cover(segs), new Cover(own)];
    for (let i = 0; i < 10; i++) {
      const p = [at[0] + r() * 3, at[1] + r() * 2] as const;
      if (whole.has(...p)) inside++;
      if (whole.has(...p) !== part.has(p[0] - 1, p[1] - 2)) off++;
    }
  }
  expect([off, inside > 300]).toEqual([0, true]);
});

it('한계를 고르고 견주는 법: 가장 까다로운 것, 큰 것이 나쁜 갈래, 틀에 담기', () => {
  const rules: CheckRule[] = [{ kind: 'long', names: '', limit: 30 }, { kind: 'long', names: 'office', limit: 20 }, { kind: 'long', names: '1층', limit: 25 }];
  expect([limitOf(rules, 'long', '101 회의실'), limitOf(rules, 'long', '1층 ＯＦＦＩＣＥ'), limitOf(rules, 'low', '101')]).toEqual([30, 20, undefined]);
  expect([judge('long', [30, 30], 30), judge('long', [29, 31], 30), judge('long', [31, 32], 30), judge('low', [2, 2.3], 2.3), judge('low', [2, 2.2], 2.3)]).toEqual(['fine', 'unsure', 'over', 'unsure', 'over']);
  const checks = { rules: [{ kind: 'light', names: '침실', limit: 0.1 }], through: '발코니' };
  expect(checkSetOf({ rules: [...checks.rules, { kind: '없는 것', names: '', limit: 1 }, { kind: 'low', names: 3, limit: -1 }, null], through: ' 발코니 ' })).toEqual(checks);
  expect(formOf({ name: '가', plans: 'all', sides: [], cuts: [], tables: ['checks'], ticks: [], checks })).toMatchObject({ tables: ['checks'], checks });
});

describe('창에서 열리는 몫(106차)', () => {
  const F = 'FIXEDCASEMENT';
  const H = 'TILTANDTURNLEFTHAND';
  const S = 'SLIDINGHORIZONTAL';
  /** 짝을 「자리:방식」으로 */
  const share = (shape: string, list: string, split: (number | undefined)[] = []): string => ((r) => (r ? r.map((v) => Math.round(v * 1e3) / 10).join('~') : '모름'))(openShare(shape, list.split(' ').map((p) => ((q) => ({ at: q[0]!, way: q[1]! }))(p.split(':'))), split));
  it('나누는 선의 자리에서 짝마다의 넓이를 얻어 여는 짝만 센다', () => {
    const told = [
      share('DOUBLE_PANEL_VERTICAL', `LEFT:${F} RIGHT:${H}`, [0.7]), share('DOUBLE_PANEL_HORIZONTAL', `TOP:TOPHUNG BOTTOM:${F}`, [undefined, undefined, 0.75]),
      share('TRIPLE_PANEL_VERTICAL', `LEFT:${H} MIDDLE:${F} RIGHT:${H}`, [0.2, 0.7]), share('TRIPLE_PANEL_LEFT', `LEFT:${H} TOP:${F} BOTTOM:TOPHUNG`, [0.4, undefined, 0.5]), share('TRIPLE_PANEL_BOTTOM', `BOTTOM:${F} LEFT:${H} RIGHT:${F}`, [0.5, undefined, 0.2]),
    ];
    expect(told).toEqual(['30~30', '25~25', '50~50', '70~70', '40~40']);
  });
  it('미닫이는 곁의 짝에 겹치는 만큼이고, 세 짝이면 레일의 수를 몰라 두 값이다', () => {
    const told = [share('DOUBLE_PANEL_VERTICAL', `LEFT:${S} RIGHT:${S}`, [0.4]), share('DOUBLE_PANEL_VERTICAL', `LEFT:${F} RIGHT:${S}`, [0.4]), share('TRIPLE_PANEL_VERTICAL', `LEFT:${S} MIDDLE:${S} RIGHT:${S}`, [1 / 3, 2 / 3]), share('TRIPLE_PANEL_VERTICAL', `LEFT:${S} MIDDLE:${H} RIGHT:${F}`, [0.25, 0.75])];
    expect(told).toEqual(['40~40', '40~40', '33.3~66.7', '50~75']);
  });
  it('짝의 자리나 방식이나 나누는 선이 적히지 않았으면 모르는 만큼을 남긴다', () => {
    const N = 'NOTDEFINED';
    const told = [share('DOUBLE_PANEL_VERTICAL', `${N}:${F} ${N}:${H}`, [0.7]), share('DOUBLE_PANEL_VERTICAL', `LEFT:${N} RIGHT:${H}`, [0.7]), share('DOUBLE_PANEL_VERTICAL', `LEFT:${F} RIGHT:${H}`), share('DOUBLE_PANEL_VERTICAL', `LEFT:${F} RIGHT:${S}`), share('DOUBLE_PANEL_VERTICAL', `LEFT:${S} RIGHT:${S}`), share('TRIPLE_PANEL_VERTICAL', `${N}:${H} ${N}:${H} ${N}:${H}`), share('DOUBLE_PANEL_VERTICAL', `LEFT:${F}`, [0.5])];
    expect(told).toEqual(['30~70', '30~100', '모름', '0~50', '50~50', '100~100', '모름']);
  });
});
