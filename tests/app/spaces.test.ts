/**
 * 설비와 기구 앞에 비워 둘 자리(121차 — spacegauge.ts · spacejobs.ts · spacebook.ts · spacesheet.ts · ifc/model/stands.ts): 표(spaceroom.ts, mm)에서 지은 방을 진짜 모델 워커로 읽고, 앞과 들어온 것과 남은 깊이가 손셈과 같은지.
 * 「비어 있음」이라고 틀리게 말할 일마다 하나씩이다. 무작위 견줌은 저장소에 넣지 않았다. 창은 spacedesk.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ExpressId, ModelIndexData } from '../../src/contracts';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { LOSS_PEN } from '../../src/app/losssheet';
import { toEnd } from '../../src/app/plancut';
import { formOf } from '../../src/app/setform';
import de from '../../site/locales/de.json';
import en from '../../site/locales/en.json';
import ja from '../../site/locales/ja.json';
import zh from '../../site/locales/zh-CN.json';
import { cellsOf, ruleOf, rulesIn, rulesText, SIDE_WORDS, sideOf, SIDES, type SpaceRule, type SpaceSet, spaceSetOf } from '../../src/app/spacebook';
import { rulesCsv, rulesFrom, spaceIssues, spacesMade } from '../../src/app/spacedlg';
import { bodyOf, byWall, frontOf, nearest, zoneAt, type P2 } from '../../src/app/spacegauge';
import { type SpacePicks, spacesOf, type SpacesFound, spaceSite, type SpaceSite } from '../../src/app/spacejobs';
import type { SpaceBoard } from '../../src/app/spacesheet';
import { Visibility } from '../../src/app/visibility';
import { opened, type Opened } from './modelcheck';
import { roomIfc, type LocalBox, type RoomThing } from './spaceroom';

const no = (): boolean => false;
const ko = (s: string): string => s;
/** 상자의 삼각형들(밖을 본다) */
const boxOf = ([x0, y0, z0, x1, y1, z1]: LocalBox): Float64Array => {
  const p = (i: number): number[] => [i & 1 ? x1 : x0, i & 2 ? y1 : y0, i & 4 ? z1 : z0];
  return Float64Array.from([0, 2, 3, 0, 3, 1, 4, 5, 7, 4, 7, 6, 0, 1, 5, 0, 5, 4, 2, 6, 7, 2, 7, 3, 0, 4, 6, 0, 6, 2, 1, 3, 7, 1, 7, 5].flatMap(p));
};

describe('셈', () => {
  it('규칙의 줄은 말 · 쪽 · 깊이 · 폭 · 높이이고, 천인지 1인지 모르는 수와 쪽이 아닌 말은 받지 않는다. CSV로 주고받아도 같다', () => {
    const rules = rulesIn('분전반, IfcBoiler | 앞 | 1000 | 800 | 0-2000\n[고른 것]\tsides\t600\n\n세면기 | 위 | 12,5 | *', 1e-3) as SpaceRule[];
    expect(rules).toEqual([{ what: '분전반, IfcBoiler', side: 'front', deep: 1, wide: 0.8, high: [0, 2] }, { what: '', side: 'sides', deep: 0.6 }, { what: '세면기', side: 'top', deep: 0.0125 }]);
    expect([rulesIn(rulesText(rules, 1e-3, ko), 1e-3), rulesFrom(rulesCsv(rules, 1e-3, 'mm').map((r) => r.map((c) => `"${c}"`).join(',')).join('\r\n'), 1e-3), cellsOf(rules[0]!, 0.0254, ko)[2]]).toEqual([rules, rules, '39.37']);
    expect([['a', '앞'], ['', '앞', '1'], ['a', '옆구리', '1'], ['a', '앞', '1,000'], ['a', '앞', '-3'], ['a', '앞', '1', 'x'], ['a', '앞', '1', '', '20-10'], ['a', '위', '1', '', '0-10'], ['a', '앞', '1', '', '', 'x'], ['a', '앞', '30000']].map((c) => ruleOf(c, 1e-3))).toEqual(['cells', 'what', 'side', 'deep', 'deep', 'wide', 'high', 'high', 'cells', 'deep']);
    // 어느 언어의 화면에서 저장한 규칙이든 읽는다
    expect([en, de, ja, zh].flatMap((d) => SIDES.filter((x) => sideOf((d as Record<string, string>)[SIDE_WORDS[x]]!) !== x).map((x) => (d as Record<string, string>)[SIDE_WORDS[x]]))).toEqual([]);
    expect([rulesIn('a | 앞 | 1\na | front | 1', 1), rulesFrom('무엇에,쪽,깊이\na,앞,0', 1e-3)]).toEqual([{ line: 2, why: 'twice' }, { line: 2, why: 'deep' }]);
    expect(spaceSetOf({ rules: [{ what: 'a', side: 'front', deep: 1, high: [2, 1] }, { what: 'b', side: 'x', deep: 1 }, 3], axis: '+z', skip: ' 의자 ', shut: 1, pairs: true })).toEqual({ rules: [{ what: 'a', side: 'front', deep: 1 }], skip: '의자', pairs: true });
    expect(formOf({ name: '틀', plans: [], sides: [], cuts: [], tables: ['spaces'], ticks: [], space: { rules: [{ what: 'a', side: 'back', deep: 1 }] } })).toMatchObject({ tables: ['spaces'], space: { rules: [{ what: 'a', side: 'back', deep: 1 }] } });
  });
  it('앞은 한쪽만 붙었으면 맞은쪽, 세 쪽이 붙었으면 남은 쪽이다. 귀와 떨어진 것은 모른다. 배치 축이 벽을 보면 벽을 따르고 다르다고 한다', () => {
    const on = (...l: number[]): boolean[] => [0, 1, 2, 3].map((k) => l.includes(k));
    expect([on(3), on(0, 1), on(0, 2), on(0, 1, 2), on(), on(0, 1, 2, 3)].map(byWall)).toEqual([1, -1, -1, 3, -1, -1]);
    expect([frontOf(on(3), -1, -1), frontOf(on(3), 1, -1), frontOf(on(3), 3, -1), frontOf(on(3), 0, -1), frontOf(on(0, 3), 2, -1), frontOf(on(), -1, -1), frontOf(on(3), 1, 2)]).toEqual([{ side: 1, by: 'wall' }, { side: 1, by: 'both' }, { side: 1, by: 'wall', odd: true }, { side: 0, by: 'axis', odd: true }, { side: 2, by: 'axis' }, { side: -1 }, { side: 2, by: 'picked' }]);
  });
  it('배치 축에서 20° 돌아간 형상은 제 네모의 축을 쓰고, 거울로 놓은 틀에서는 옆들이 거꾸로 돈다', () => {
    const [c, s] = [Math.cos(0.35), Math.sin(0.35)];
    const lean = boxOf([0, 0, 0, 2, 0.5, 1]).map((v, i, P) => (i % 3 === 0 ? c * v - s * P[i + 1]! : i % 3 === 1 ? s * P[i - 1]! + c * v : v));
    const [a, b, d] = [bodyOf([lean], { x: [1, 0], y: [0, 1] })!, bodyOf([lean], { x: [c, s], y: [0 - s, c] })!, bodyOf([boxOf([0, 0, 0, 2, 0.5, 1])], { x: [-1, 0], y: [0, 1] })!];
    expect([a.askew, b.askew, a.faces[0]!.d.map((v) => v.toFixed(3)), a.faces.map((f) => (f.to - f.from).toFixed(2)), d.faces[1]!.d.map((v) => Math.round(v))]).toEqual([true, false, [c.toFixed(3), s.toFixed(3)], ['0.50', '2.00', '0.50', '2.00'], [0, 1]]);
  });
  it('상자를 통째로 품은 입체는 면이 지나지 않아도 다 막은 것이고, 맞닿은 것은 아니다. 얇은 낱장도 걸린다', () => {
    const face = { d: [0, 1] as P2, at: 0, u: [-1, 0] as P2, from: -0.5, to: 0.5 };
    const zone = zoneAt(face, 1, undefined, [0, 2]);
    const deep = (b: LocalBox): number | null => ((n) => n && Number(n.deep.toFixed(4)))(nearest(boxOf(b), zone));
    expect([deep([-5, -5, -5, 5, 5, 5]), deep([-1, 1, 0, 1, 2, 2]), deep([-2, 0.4, 0, 2, 0.6, 0.1]), deep([-1, -1, 2, 1, 1, 3]), deep([0.4, 0.7, 1, 3, 3, 1.5]), deep([-5, -5, -5, 5, 0.3, 5])]).toEqual([0, null, 0.4, null, 0.7, 0]);
    expect(nearest(Float64Array.from([-1, 0.25, 0, 1, 0.25, 0, 0, 0.25, 2]), zone)!.deep).toBeCloseTo(0.25, 6);
  });
});

/** 6 × 5 m의 방. 남벽(문)과 서벽과 북벽이 있고, 바닥에 30 mm 마감 */
const wall = (name: string, box: LocalBox, more: Partial<RoomThing> = {}): RoomThing => ({ cls: 'WALL', name, at: [0, 0, 0], boxes: [box], ...more });
const board = (name: string, x: number, more: Partial<RoomThing> = {}): RoomThing => ({ cls: 'ELECTRICDISTRIBUTIONBOARD', name, at: [x, 0, 1030], boxes: [[-250, 0, 0, 250, 120, 800]], ...more });
const basin = (name: string, at: RoomThing['at'], turn: number, more: Partial<RoomThing> = {}): RoomThing => ({ cls: 'SANITARYTERMINAL', name, type: '세면기 A', at, turn, boxes: [[-300, 0, 600, 300, 450, 850]], ...more });
const ROOM: RoomThing[] = [
  { cls: 'SLAB', name: '바닥판', at: [0, 0, 0], boxes: [[-150, -150, -200, 6000, 5150, 0]] },
  { cls: 'COVERING', name: '마감', pre: 'FLOORING', at: [0, 0, 0], boxes: [[0, 0, 0, 6000, 5000, 30]] },
  wall('남벽', [-150, -150, 0, 6000, 0, 2800], { door: { x: 4600, w: 900, h: 2100, op: 'SINGLE_SWING_LEFT', name: '방문' } }),
  wall('서벽', [-150, 0, 0, 0, 5000, 2800], { second: true }),
  wall('북벽', [-150, 5000, 0, 6000, 5150, 2800]),
  board('분전반 책상', 1000), { cls: 'FURNITURE', name: '책상', at: [1000, 800, 30], boxes: [[-400, 0, 0, 400, 600, 720]] },
  board('분전반 문곁', 4350), board('분전반 빈', 2600, { parts: true }), board('분전반 빈', 2600, { parts: true }),
  // 앞을 스쳐 가로지르는 남의 관과, 앞면에서 나온 제 관
  basin('세면기 서', [0, 1900, 30], -90), { cls: 'PIPESEGMENT', name: '남의 관', at: [900, 1500, 400], turn: 90, boxes: [[0, -20, -20, 800, 20, 20]], second: true }, { cls: 'PIPESEGMENT', name: '제 관', at: [450, 1900, 730], boxes: [[0, -15, -15, 300, 15, 15]] },
  basin('세면기 귀', [0, 4700, 30], -90), basin('세면기 섬', [3300, 2700, 30], 45), basin('세면기 거울', [1800, 5000, 30], 180, { mirror: true }),
  { cls: 'BOILER', name: '보일러', at: [4600, 3600, 30], boxes: [[-300, -200, 0, 300, 200, 1500]] }, { cls: 'BEAM', name: '보', at: [4600, 3600, 1900], boxes: [[-1500, -100, 0, 1500, 100, 400]] },
  { cls: 'PIPESEGMENT', name: '분전반 전선관', at: [2600, 60, 1900], boxes: [[-10, -10, 0, 10, 10, 800]] },
];
const RULES: SpaceRule[] = [{ what: '분전반', side: 'front', deep: 1, wide: 0.8, high: [0, 2] }, { what: 'IfcSanitaryTerminal', side: 'front', deep: 0.7 }, { what: '보일러', side: 'front', deep: 0.6 }, { what: '보일러', side: 'top', deep: 0.5 }, { what: '소화전', side: 'front', deep: 1 }];
const NONE: SpacePicks = { items: new Set(), fronts: new Map() };

describe('파일에서', () => {
  const all: Opened[] = [];
  let host: CutHost;
  let site: SpaceSite;
  let index: Opened['index'];
  const load = async (things: readonly RoomThing[], opts: Parameters<typeof roomIfc>[1] = {}): Promise<CutHost> => {
    const o = await opened(roomIfc(things.map(({ second: _, ...t }) => t), opts));
    all.push(o);
    return { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
  };
  beforeAll(async () => {
    host = await load(ROOM);
    index = host.index as Opened['index'];
    site = (await spaceSite(host, no, new Counted(host)))!;
  });
  afterAll(() => all.forEach((o) => o.c.dispose()));
  const look = async (set: SpaceSet, picks = NONE, at = site): Promise<SpacesFound> => (await spacesOf(at, set, picks, no))!;
  const lines = (f: SpacesFound): string[] => f.rows.map((r) => `${f.items[r.item]!.name} ${r.state} ${Math.round(r.left * 1000)} ${r.hits.map((h) => `${h.name}:${h.kind}:${Math.round(h.left * 1000)}`).join(',')}`.trim());
  const made = (f: SpacesFound): SpaceBoard => ((m) => { if ('why' in m) throw new Error(m.why); return m.board; })(spacesMade(f, index as unknown as ModelIndexData));

  it('기구마다 앞을 알아 비워 둘 상자에 들어온 것과 남은 깊이를 낸다. 앞을 모르면 보지 않고, 배운 앞은 떨어진 것과 귀에 놓인 것에도 쓴다', async () => {
    const f = await look({ rules: RULES });
    expect(lines(f)).toEqual([
      '분전반 책상 blocked 680 책상:body:680', '분전반 문곁 swing 1000 방문:swing:0', '분전반 빈 free 1000',
      '세면기 서 blocked 430 남의 관:body:430', '세면기 귀 free 700', '세면기 섬 free 700', '세면기 거울 free 700',
      '보일러 front 600', '보일러 blocked 370 보:body:370',
    ]);
    expect([f.items.map((i) => i.front.by ?? '-'), f.counts, f.runs, f.twins, f.rows[3]!.tied]).toEqual([['wall', 'wall', 'wall', 'both', 'axis', 'axis', 'both', '-'], [3, 4, 1, 1, 0], 1, 1, 1]);
    // 귀에 놓인 것은 같은 형식이 없으면 앞을 모른다
    const alone = await load(ROOM.filter((t) => !/세면기 (서|거울|섬)/.test(t.name!)));
    expect(lines(await look({ rules: [RULES[1]!] }, NONE, (await spaceSite(alone, no, new Counted(alone)))!))).toEqual(['세면기 귀 front 700']);
  });
  it('고른 앞과 배치 축, 빼는 말, 닫힌 문짝, 빈 자리끼리의 겹침은 넣은 대로다', async () => {
    const id = (name: string): ExpressId => site.around.things.find((t) => site.around.whom(t.id).name === name)!.id;
    const boiler = id('보일러');
    expect(lines(await look({ rules: [RULES[2]!, { what: '보일러', side: 'sides', deep: 0.5 }] }, { items: new Set(), fronts: new Map([[boiler, 3]]) }))).toEqual(['보일러 free 600', '보일러 free 500', '보일러 free 500']);
    expect((await look({ rules: [RULES[2]!], axis: '-y' })).items[0]!.front).toEqual({ side: 3, by: 'axis' });
    expect(lines(await look({ rules: [{ what: '분전반 책상', side: 'front', deep: 1 }], skip: '책상' })).concat((await look({ rules: [{ what: '분전반 책상', side: 'front', deep: 1 }], skip: '책상' })).rows[0]!.skipped)).toEqual(['분전반 책상 free 1000', '책상']);
    // 고른 것은 관이라도 본다
    expect(lines(await look({ rules: [{ what: '', side: 'top', deep: 0.2 }] }, { items: new Set([id('분전반 전선관')]), fronts: new Map() }))).toEqual(['분전반 전선관 free 200']);
    const pairs = await look({ rules: [{ what: '분전반', side: 'sides', deep: 1.2 }], pairs: true });
    // 사이가 1.1 m면 서로의 옆까지 겹치고, 1.25 m면 50 mm를 남기고 겹친다
    expect(pairs.rows.flatMap((r) => r.hits.filter((h) => h.kind === 'zone').map((h) => `${pairs.items[r.item]!.name}>${h.name}:${Math.round(h.left * 1000)}`)).sort()).toEqual(['분전반 문곁>분전반 빈:50', '분전반 빈>분전반 문곁:50', '분전반 빈>분전반 책상:0', '분전반 책상>분전반 빈:0']);
  });
  it('벽에 묻힌 것의 둘레는 막는 것이 아니고 앞으로 나온 벽은 막는 것이다. 바닥이 없거나 형상이 없는 벽이 있으면 비었다고 하지 않는다. 돌린 건물의 피트 파일에서도 같다', async () => {
    const things: RoomThing[] = [
      { cls: 'SLAB', name: '바닥판', at: [0, 0, 0], boxes: [[0, -300, -200, 3500, 3000, 0]] },
      // 80 mm 깊이로 파낸 벽 속의 소화전, 옆으로 400 나온 벽 곁의 소화전, 바닥이 없는 데의 소화전
      wall('벽', [0, -300, 0, 1000, 0, 2600]), wall('벽 뒤', [1000, -300, 0, 1600, -280, 2600]), wall('벽 오른', [1600, -300, 0, 6000, 0, 2600]), wall('나온 벽', [2850, 0, 0, 2950, 400, 2600]),
      ...([['묻힌', 1300, -280, 200], ['곁', 2500, 0, 200], ['허공', 5000, 0, 200]] as const).map(([n, x, y, d]): RoomThing => ({ cls: 'FIRESUPPRESSIONTERMINAL', name: `소화전 ${n}`, at: [x, y, 300], boxes: [[-300, 0, 0, 300, d, 900]] })),
    ];
    const rules: SpaceRule[] = [{ what: '소화전', side: 'front', deep: 1, wide: 0.8 }];
    const far = await load(things, { unit: 'ft', turn: 27, at: [250_000, 480_000, 0], floor: 3300 });
    const f = await look({ rules }, NONE, (await spaceSite(far, no, new Counted(far)))!);
    expect(lines(f)).toEqual(['소화전 묻힌 free 1000', '소화전 곁 blocked 0 나온 벽:body:0', '소화전 허공 pit 1000']);
    const bare = await load([...things, { cls: 'WALL', name: '형상 없음', at: [0, 0, 0], boxes: [], bare: true }]);
    expect(lines(await look({ rules }, NONE, (await spaceSite(bare, no, new Counted(bare)))!))[0]).toBe('소화전 묻힌 blind 1000');
  });
  it('파일에 적힌 빈 자리(Clearance)는 규칙이 없어도 보고, 들어온 깊이를 간섭 찾기의 셈으로 낸다. 넣은 규칙의 줄과 따로 적고, 형식에만 적힌 것은 보지 않았다고 한다(122차)', async () => {
    const clear: LocalBox[] = [[-400, 120, -1030, 400, 1120, 1000]];
    const own = await load([
      ROOM[0]!, wall('남벽', [-150, -150, 0, 6000, 0, 2800], { door: { x: 4600, w: 900, h: 2100, op: 'SINGLE_SWING_LEFT', name: '방문' } }),
      board('분전반 책상', 1000, { at: [1000, 0, 1030], clear }), { cls: 'FURNITURE', name: '책상', at: [1000, 800, 0], boxes: [[-600, 0, 0, 600, 600, 720]] },
      // 빈 자리끼리 겹치는 것은 말하지 않는다. 문이 열리며 쓰는 데와는 겹친다
      board('분전반 빈', 2600, { clear }), board('분전반 곁', 3300, { clear }), board('분전반 문곁', 4350, { clear }),
      basin('세면기 서', [0, 1900, 30], -90, { clear: [[-300, 450, 0, 300, 1050, 2000]], how: 'type' }),
    ]);
    const at = (await spaceSite(own, no, new Counted(own)))!;
    const f = await look({}, NONE, at);
    const told = (x: SpacesFound): string[] => x.rows.map((r) => `${x.items[r.item]!.name} ${r.clear ? '적힘' : '규칙'} ${r.state} ${r.hits.map((h) => `${h.name}:${h.kind}:${Math.round(h.into * 1000)}`).join(',')}`.trim());
    expect(told(f)).toEqual(['분전반 책상 적힘 blocked 책상:body:320', '분전반 빈 적힘 free', '분전반 곁 적힘 free', '분전반 문곁 적힘 swing 방문:swing:150']);
    expect([f.told, f.typed, f.lame]).toEqual([4, 1, []]);
    const b = made(f);
    expect([b.tables().map((t) => t.mark), b.lines.map((l) => b.way(l)), b.counts.unknown, b.csv().every((r) => r.length === b.csv()[0]!.length), b.boxes(b.lines).length, b.edges([b.lines[0]!])!.positions.length]).toEqual([['비워 둘 자리', '들어온 것'], Array(4).fill('파일에 적힌 자리'), 0, true, 4, 24 * 3]);
    expect(b.notes().slice(0, 3).map((s) => s.slice(0, 24))).toEqual(['파일에 적힌 빈 자리 4곳을 보았습니다. 다', '형식에만 빈 자리가 적힌 요소 1개는 그 자', '넣은 규칙은 없습니다.']);
    // 같은 기구에 넣은 규칙이 있으면 두 줄이다
    expect(told(await look({ rules: [{ what: '분전반 책상', side: 'front', deep: 0.6 }], skip: '책상' }, NONE, at)).slice(0, 2)).toEqual(['분전반 책상 규칙 free', '분전반 책상 적힘 free']);
  });
  it('표와 평면과 CSV와 이슈와 모형의 상자가 같은 것을 든다. 걸린 기구가 없는 규칙과 보지 않은 것을 말한다', async () => {
    const b = made(await look({ rules: RULES }));
    expect([b.counts.kinds, b.counts.unknown, b.lines.filter((l) => l.bad).map((l) => l.of.name)]).toEqual([{ blocked: 3, swing: 1, free: 4, front: 1 }, 1, ['세면기 서', '보일러', '분전반 책상', '분전반 문곁']].map((x, i) => (i === 2 ? expect.arrayContaining(x as string[]) : x)));
    const [page] = toEnd(b.lay(LOSS_PEN, { w: b.width(LOSS_PEN), h: Infinity }))!;
    const texts = page!.signs!.flatMap((s) => s.texts.map((t) => t.text));
    const boiler = b.lines.find((l) => l.of.name === '보일러')!.no;
    expect(['1층 비워 둘 자리 평면', `${boiler}?`, '비워 둘 자리', '들어온 것', '넣은 규칙', '소화전'].filter((t) => !texts.includes(t))).toEqual([]);
    const notes = b.notes().join('\n');
    expect(['앞을 모르는 기구 1개', '걸린 기구가 없는 규칙: 소화전', '넣지 않은 것 1개', '한 번만 본 것 1개'].filter((t) => !notes.includes(t))).toEqual([]);
    const csv = b.csv();
    expect([csv.every((r) => r.length === csv[0]!.length), csv.filter((r) => r[0] === '비워 둘 자리').length, csv.filter((r) => r[0] === '들어온 것').map((r) => r[4])]).toEqual([true, 9, expect.arrayContaining(['책상', '방문', '남의 관', '보'])]);
    const issues = spaceIssues(b, new Map([[b.owner(b.lines.find((l) => l.of.name === '분전반 책상')!), 'x'.repeat(22)]]), index.shift);
    expect([issues.length, issues.filter((i) => i.guid).length, issues.every((i) => i.box.length === 6 && i.box.every(Number.isFinite))]).toEqual([5, 1, true]);
    const boxes = b.boxes(b.lines);
    expect([boxes.length, boxes.filter((m) => m.color[0]! > 0.8 && m.color[1]! < 0.3).length, b.edges(b.lines)!.positions.length]).toEqual([8, 4, 8 * 24 * 3]);
    expect([spacesMade({ ...b.found, set: {} }, index as unknown as ModelIndexData), spacesMade({ ...b.found, items: [] }, index as unknown as ModelIndexData)].map((m) => ('why' in m ? m.why.split(' ')[0] : ''))).toEqual(['규칙이', '규칙의']);
  });
});
