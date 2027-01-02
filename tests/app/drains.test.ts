/**
 * 배수관의 물매와 고이는 자리(120차 — draingauge.ts · drainjobs.ts · drainbook.ts · drainsheet.ts · ifc/model/services.ts): 두 점을 이은 관의 표(plant.ts, mm)에서 지은 파일을 진짜 모델 워커로 읽고, 관마다의 물매와 흐르는 쪽과 턱과 고이는 깊이가 손셈과 같은지.
 * 무작위 견줌은 저장소에 넣지 않았다. 창은 draindesk.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ExpressId, ModelIndexData } from '../../src/contracts';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { drainSetOf, leastFor, leastRows, leastText, slopeOf, whyDrain } from '../../src/app/drainbook';
import { drainIssues, drainsMade } from '../../src/app/draindlg';
import { type DrainPipe, gaugeDrains, gradient, judge, type V3 } from '../../src/app/draingauge';
import { drainsOf, type DrainTube } from '../../src/app/drainjobs';
import { type LowsFound } from '../../src/app/drainlow';
import { DrainBoard } from '../../src/app/drainsheet';
import { LOSS_PEN } from '../../src/app/losssheet';
import { toEnd } from '../../src/app/plancut';
import { compareTable } from '../../src/app/revise';
import type { Revision } from '../../src/app/revision';
import { formOf } from '../../src/app/setform';
import { Visibility } from '../../src/app/visibility';
import { opened, type Opened } from './modelcheck';
import { plantIfc, type Item, type P3 } from './plant';

const no = (): boolean => false;
/** m로 적은 관들. r은 반지름, 두께는 모른다 */
const solve = (list: readonly (readonly [V3, V3, number?])[], exits: number[] = [], joints: Parameters<typeof gaugeDrains>[0]['joints'] = [], fixed: number[] = []) => {
  const got = gaugeDrains({ pipes: list.map(([a, b, r = 0.05]): DrainPipe => ({ ends: [a, b], outer: r, reach: r, group: 0 })), joints, fixed: new Set(fixed), exits: new Set(exits) });
  const mm = (v: number): number => Math.round(v * 1e4) / 10;
  return { got, runs: got.runs.map((r) => `${r.pipe} ${r.state}${r.trap ? '*' : ''} ${mm(r.fall)}/${mm(r.run)}`).sort(), steps: got.steps.map((s) => `${got.nodes[s.from]!.pipe}>${got.nodes[s.to]!.pipe} ${mm(s.rise)}`), ponds: got.ponds.map((p) => `${mm(p.depth)} x ${Math.round(p.long * 100) * 10} ${p.pipes.sort().join('+')}${p.trap ? '*' : ''}`) };
};

describe('셈', () => {
  it('흐르는 쪽은 그린 차례가 아니라 나가는 끝까지의 길이고, 두 관 너머의 솟은 데까지 고이는 깊이에 든다', () => {
    // 뒤섞어 그린 네 토막: 2% 내려가고, 평평하고, 40 오르고, 내려간다
    const g = solve([[[3, 0, 2], [0, 0, 2.06]], [[3, 0, 2], [5, 0, 2]], [[7, 0, 2.04], [5, 0, 2]], [[7, 0, 2.04], [10, 0, 1.9]]]);
    expect([g.runs, g.steps, g.ponds, g.got.nets.map((n) => [n.chosen, n.inner, n.loops])]).toEqual([['0 fall 60/3000', '1 flat 0/2000', '2 back -40/2000', '3 fall 140/3000'], [], ['40 x 6000 0+1+2'], [[false, false, 0]]]);
    // 거꾸로 가운데 관이 나가는 관이면 모두 뒤집힌다: 0에서 60을 넘어야 한다
    expect(solve([[[3, 0, 2], [0, 0, 2.06]], [[3, 0, 2], [5, 0, 1.96]]], [0])).toMatchObject({ runs: ['0 back -60/3000', '1 back -40/2000'], ponds: ['100 x 5000 0+1'] });
  });
  it('동심 리듀서의 바닥은 반지름의 차만큼 오르고, 옆구리의 가지와 벌어진 끝과 입상관은 이어진 것으로 본다. 나란한 관은 아니다', () => {
    const joint = [{ ends: [{ pipe: 0, end: 1 as const }, { pipe: 1, end: 0 as const }], gaps: [0, 0], by: 'fitting' as const }];
    expect(solve([[[0, 0, 2], [3, 0, 1.94], 0.075], [[3.2, 0, 1.94], [6.2, 0, 1.88]]], [], joint)).toMatchObject({ steps: ['0>1 25'], ponds: ['25 x 1250 0'] });
    // 본관(1%)의 옆구리에 든 가지, 8 mm 벌어진 끝, 축의 가운데까지 그린 입상관
    const g = solve([[[0, 0, 5], [4, 0, 4.96]], [[2, 3, 5.02], [2, 0, 4.98], 0.03], [[4.008, 0, 4.96], [6, 0, 4.94]], [[6, 0, 4.94], [6, 0, 2]], [[6, 0, 2], [9, 0, 1.94]], [[0, 0.3, 5], [4, 0.3, 4.96]]]);
    expect([g.runs, g.steps, g.ponds, g.got.nets.map((n) => n.pipes.length), g.got.gaps.map((v) => v.toFixed(4)), g.got.loose]).toEqual([['0 fall 40/4000', '1 fall 40/3000', '2 fall 20/1992', '3 steep 2940/0', '4 fall 60/3000', '5 fall 40/4000'], [], [], [5, 1], ['0.0080'], []]);
  });
  it('떨어진 끝과 트랩과 거슬러 오르는 입상관을 가리고, 기구가 붙은 끝은 나가는 끝으로 보지 않는다', () => {
    const apart = solve([[[0, 0, 2], [2, 0, 1.96]], [[2.06, 0, 1.959], [4, 0, 1.92]]]);
    expect(apart.got.loose.map((l) => [l.other, l.gap.toFixed(3)])).toEqual([[1, '0.060'], [0, '0.060']]);
    const trap = solve([[[0, 0, 2.5], [0, 0, 1.9], 0.025], [[0, 0, 1.9], [0.2, 0, 1.9], 0.025], [[0.2, 0, 1.9], [0.2, 0, 2.02], 0.025], [[0.2, 0, 2.02], [3, 0, 1.96], 0.025]]);
    expect([trap.ponds, trap.runs.filter((r) => r.includes('*')).length]).toEqual([['120 x 200 0+1+2*'], 3]);
    const low: [V3, V3][] = [[[0, 0, 2], [3, 0, 2.06]], [[3, 0, 2.06], [3, 0, 3]], [[3, 0, 3], [6, 0, 2.9]]];
    expect([solve(low).runs, solve(low, [], [], [0]).runs]).toEqual([['0 fall 60/3000', '1 steep 940/0', '2 back -100/3000'], ['0 back -60/3000', '1 rise -940/0', '2 fall 100/3000']]);
    // 가장 낮은 끝이 둘이면 어느 쪽인지 모른다
    expect(solve([[[0, 0, 2], [2, 0, 2]]]).got.nets[0]!.vague).toBe(true);
  });
  it('넣은 물매는 %와 비로 읽고, 단위 없는 수는 받지 않는다. 지름의 줄은 그 지름까지다', () => {
    expect(['1/50', '1:100', '2%', '2 %', '1,5%', '5‰', '0.02', '2', '100%', '0%', '1/0'].map((t) => slopeOf(t)?.toFixed(4))).toEqual(['0.0200', '0.0100', '0.0200', '0.0200', '0.0150', '0.0050', undefined, undefined, undefined, undefined, undefined]);
    const rows = leastRows('75 | 1/50\n150A\t1%\n* 0.5%', 1e-3);
    if (!Array.isArray(rows)) throw new Error(rows.why);
    expect([rows, leastRows(leastText(rows, 1e-3), 1e-3), [0.05, 0.075, 0.0761, 0.2].map((d) => leastFor(rows, d)!.slope), leastRows('2 %', 1e-3)]).toEqual([[{ d: 0.075, slope: 0.02 }, { d: 0.15, slope: 0.01 }, { slope: 0.005 }], rows, [0.02, 0.02, 0.01, 0.005], [{ slope: 0.02 }]]);
    expect(['75', '75 | 2', 'x | 1%', '75 | 1% | 2', '* | 1%\n* | 2%'].map((t) => leastRows(t, 1e-3))).toEqual([{ line: 1, why: 'slope' }, { line: 1, why: 'slope' }, { line: 1, why: 'size' }, { line: 1, why: 'cells' }, { line: 2, why: 'twice' }]);
    // 꼭 2%인 관의 끝자리는 모자란 것이 아니다
    expect([judge({ run: 2, fall: 0.0399, state: 'fall' }, 0.02, undefined), judge({ run: 2, fall: 0.039, state: 'fall' }, 0.02, undefined), judge({ run: 2, fall: 0.3, state: 'fall' }, 0.02, 0.1), judge({ run: 0, fall: 3, state: 'steep' }, 0.02, 0.1)]).toEqual([undefined, 'short', 'over', undefined]);
    expect([['X', ['SEWAGE']], ['오수', ['VENT']], ['3층 오수', []], ['오수 통기', []], ['Schmutzwasser', []], ['급수', []]].map(([n, u]) => whyDrain(n as string, u as string[]))).toEqual(['told', undefined, 'name', undefined, 'name', undefined]);
    expect(drainSetOf({ least: [{ d: 0.1, slope: 0.01 }, { slope: 2 }, 3], most: 0.1, systems: { 오수: false, x: 1 }, skip: ' 압송 ' })).toEqual({ least: [{ d: 0.1, slope: 0.01 }], most: 0.1, systems: { 오수: false }, skip: '압송' });
  });
});

/** 2층의 가로 관 둘(하나는 거꾸로) → 입상관 → 1층 바닥 밑의 관 둘(동심 리듀서), 3% 가지, 떨어진 관, 급수관 */
const pipe = (name: string, a: P3, b: P3, d: number, more: Partial<Item> = {}): Item => ({ name, path: [a, b], sec: { d, t: 3 }, systems: ['오수'], ...more });
const fit = (pieces: readonly (readonly [P3, P3, number])[]): Item => ({ cls: 'PIPEFITTING', name: 'F', pieces: pieces.map(([p, q, d]) => [p, q, { d }] as const) });
const HOUSE: Item[] = [
  pipe('가로', [3600, 3000, 3072], [600, 3000, 3102], 114, { storey: 1 }), pipe('거꾸로', [3600, 3000, 3072], [4200, 3000, 3090], 114, { storey: 1 }),
  fit([[[4200, 3000, 3090], [4300, 3000, 3090], 114], [[4300, 3000, 3090], [4300, 3000, 2950], 114]]), pipe('입상관', [4300, 3000, -200], [4300, 3000, 2950], 114), fit([[[4300, 3000, -200], [4300, 3000, -350], 114], [[4300, 3000, -350], [4450, 3000, -352], 114]]),
  pipe('밑 1', [4450, 3000, -352], [7000, 3000, -378], 114), fit([[[7000, 3000, -378], [7100, 3000, -378], 114], [[7100, 3000, -378], [7200, 3000, -378], 89]]), pipe('밑 2', [9800, 3000, -430], [7200, 3000, -378], 89),
  pipe('가지', [6200, 800, -300], [6200, 3000, -366], 76, { props: { NominalDiameter: 65 } }), pipe('떨어진 관', [8000, 5600, -330], [8000, 3130, -380], 60), pipe('압송관', [0, 9000, 0], [3000, 9000, 60], 60), pipe('급수', [0, 100, 2500], [8000, 100, 2600], 25, { systems: ['급수'] }),
  { cls: 'WALL', name: '벽', box: [[4000, 0, 0], [150, 6000, 2800]] },
];
it('작은 축척의 평면에서도 걸린 관의 번호와 물매를 모두 적고, 글끼리 겹치지 않는다. 멀리 적은 글은 지시선으로 잇는다', () => {
  // 1.2 m마다 가지가 붙은 24 m 본관: 가지 스물이 모두 덜 기울었다
  const tubes: DrainTube[] = [];
  const put = (a: V3, b: V3, r: number): void => void tubes.push({ id: tubes.length + 1, name: '관', system: '오수', uses: ['SEWAGE'], floor: { key: '1', name: '1층', z: 0 } as DrainTube['floor'], pipe: { ends: [a, b], outer: r, reach: r }, size: 2 * r, told: false, round: true, wide: 2 * r, words: '' });
  for (let k = 0; k < 20; k++) put([k * 1.2, 0, k * -0.02], [k * 1.2 + 1.2, 0, k * -0.02 - 0.02], 0.06), put([k * 1.2 + 0.6, k % 2 ? 3 : -3, 0.02 - k * 0.02], [k * 1.2 + 0.6, 0, -0.01 - k * 0.02], 0.04);
  const board = new DrainBoard(drainsOf({ tubes, systems: [{ name: '오수', count: 40, long: 1, why: 'told' }], joints: [], fixed: [], mute: [], floors: [], walls: () => [], files: [], tails: new Set() }, { least: [{ slope: 0.015 }] }, new Map()), { name: 'mm', toMetre: 1e-3 } as ModelIndexData['lengthUnit']);
  for (const size of [1, 2, 4]) {
    const pen = { ...LOSS_PEN, size: LOSS_PEN.size * size };
    const plan = toEnd(board.lay(pen, { w: board.width(pen), h: Infinity }))![0]!.signs!.filter((s) => s.layer === 'IfcPipeSegment');
    const words = plan.flatMap((s) => s.texts).filter((t) => /^(P\d+ -?[\d.]+%|[SW]\d+)$/.test(t.text));
    const over = words.flatMap((a, i) => words.slice(i + 1).filter((c) => Math.abs(a.x - c.x) < (a.width + c.width) / 2 - 1e-6 && Math.abs(a.y - c.y) < (a.height + c.height) / 2 - 1e-6).map((c) => `${a.text} × ${c.text}`));
    expect([size, over, board.lines.filter((l) => l.bad && !words.some((t) => t.text.startsWith(`${l.no} `))).map((l) => l.no), board.counts.bad]).toEqual([size, [], [], 20]);
  }
});

describe('파일에서', () => {
  const all: Opened[] = [];
  let host: CutHost;
  let counted: Counted;
  let index: Opened['index'];
  const load = async (items: readonly Item[]): Promise<CutHost> => {
    const o = await opened(plantIfc(items, { storeys: [{ name: '1층', z: 0 }, { name: '2층', z: 3300 }], uses: { 오수: 'SEWAGE' } }));
    all.push(o);
    return { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
  };
  beforeAll(async () => {
    host = await load(HOUSE);
    index = host.index as Opened['index'];
    counted = new Counted(host);
    counted.drainSet = drainSetOf({ least: [{ d: 0.08, slope: 0.025 }, { slope: 0.01 }], skip: '압송' });
  });
  afterAll(() => all.forEach((o) => o.c.dispose()));
  const board = async (): Promise<DrainBoard> => {
    const made = drainsMade(await counted.drains(no), index);
    if ('why' in made) throw new Error(made.why);
    return made.board;
  };
  const row = (b: DrainBoard, name: string): string => ((l) => `${b.slope(l)} ${b.verdict(l)}`.trim())(b.lines.find((l) => l.tube.name === name)!);

  it('계통의 갈래로 관을 고르고, 관마다의 물매와 턱과 고이는 자리를 낸다. 표와 평면과 종단면과 CSV와 이슈가 같은 것을 든다', async () => {
    const b = await board();
    // 떨어진 관은 50 / 2470 = 2.02%라 65 mm까지의 2.5%보다 덜 기울었다. 가지는 호칭 65로 본다
    expect([['가로', '거꾸로', '입상관', '밑 1', '밑 2', '가지', '떨어진 관'].map((n) => row(b, n)), b.found.skipped, b.found.site.systems.map((s) => [s.name, s.count, s.why])]).toEqual([['1% 넣은 물매 안', '-3% 거꾸로 기욺', '입상관', '1.02% 넣은 물매 안', '2% 넣은 물매 안', '3% 넣은 물매 안', '2.02% 넣은 물매보다 덜 기욺'], 1, [['오수', 8, 'told'], ['급수', 1, undefined]]]);
    expect([b.steps.map((s) => b.one(s.of.rise)), b.ponds.map((p) => [b.one(p.of.depth), Math.round(p.of.long * 1e3)]), b.counts, b.found.solved!.nets.every((n) => n.inner)]).toEqual([['12.5'], [['12.5', 1225], ['18', 2398]], expect.objectContaining({ tubes: 7, nets: 2, bad: 2, loose: 1, vague: 0 }), true]);
    const [page] = toEnd(b.lay(LOSS_PEN, { w: b.width(LOSS_PEN), h: Infinity }))!;
    const texts = page!.signs!.flatMap((s) => s.texts.map((t) => t.text));
    const back = b.lines.find((l) => l.verdict === 'back')!;
    // 평면과 종단면의 제목이 같은 글이다. 종단면에는 나가는 끝까지의 거리와 고인 물이 있다
    expect([texts.filter((t) => t === `${back.no} -3%`).length, page!.fills!.filter((f) => f.mat === '고인 물').length, ['1층 배수 평면', '2층 배수 평면', '종단면 1', 'S1', 'W2'].filter((t) => !texts.includes(t)), page!.signs!.some((s) => s.layer === 'IfcWall' && s.lines.length > 0)]).toEqual([2, 3, [], true]);
    const csv = b.csv();
    expect([csv.every((r) => r.length === csv[0]!.length), ['배수관', '이음의 턱', '고이는 자리', '떨어진 끝'].map((k) => csv.filter((r) => r[0] === k).length)]).toEqual([true, [7, 1, 2, 1]]);
    const issues = drainIssues(b, new Map([[back.tube.id, 'x'.repeat(22)]]), index.shift);
    expect([issues.length, issues.filter((i) => i.guid).map((i) => i.title.split(' · ')[1]), issues.every((i) => i.box.length === 6 && i.box.every(Number.isFinite))]).toEqual([6, ['거꾸로 기욺'], true]);
    // 그 관과 이어진 두 관, 입상관과의 사이의 엘보
    expect(b.near([back.run.pipe]).map((id) => b.found.tubes.find((t) => t.id === id)?.name ?? '이음쇠').sort()).toEqual(['가로', '거꾸로', '이음쇠', '입상관']);
  });
  it('적힌 흐르는 쪽과 물매를 형상과 견주고, 바닥 위로 드러난 가는 관을 벽에 붙은 것 · 가구의 밑과 갈라 적는다(121차)', async () => {
    // 물은 이름의 차례로 흐른다. 둘째의 포트는 거꾸로 적혔고 물매는 %의 수(1)이며, 셋째는 두 끝이 다 들어오는 쪽이고 물매가 다르다. 넷째는 자리도 이어짐도 없는 포트다
    const thin = (name: string, a: P3, b: P3, more: Partial<Item> = {}): Item => ({ name, path: [a, b], sec: { d: 32, t: 2 }, systems: ['응축수'], ...more });
    const low = await load([
      thin('첫째', [1000, 1000, 76], [4000, 1000, 46], { ports: ['', 'k'], flows: ['SINK', 'SOURCE'], slope: 0.01, invert: -1200 }), thin('둘째', [4000, 1000, 46], [4000, 3000, 26], { ports: ['k', ''], flows: ['SOURCE', 'SINK'], loosePorts: true, slope: 1 }),
      thin('셋째', [4000, 3000, 26], [6000, 3000, 6], { ports: ['', ''], flows: ['SINK', 'SINK'], slope: 0.02 }), thin('넷째', [7000, 5000, 1000], [5000, 5000, 1020], { ports: ['', ''], flows: ['SINK', ''], onePort: true }),
      thin('급수', [182, 500, 100], [182, 4000, 100], { systems: ['급수'] }), thin('매설', [500, 4500, -100], [5000, 4500, -100], { systems: ['급수'] }),
      // 두 걸음(50 mm) 사이에서 바닥이 150 내려간다: 가장 높은 데는 그 턱의 바로 너머다(132차)
      thin('턱 위', [7000, 1000, 316], [7000, 2000, 116], { systems: ['급수'] }), { cls: 'COVERING', pre: 'FLOORING', name: '마감', box: [[6500, 900, 0], [1000, 510, 150]] },
      { cls: 'SLAB', name: '바닥판', box: [[0, 0, -200], [8000, 6000, 200]] }, { cls: 'WALL', name: '벽', box: [[0, 0, 0], [150, 6000, 2800]] },
      { cls: 'FURNITURE', name: '장', box: [[2000, 500, 60], [1000, 1000, 800]] }, { cls: 'FURNITURE', name: '걸린 장', box: [[3400, 500, 1200], [400, 1000, 800]] },
    ]);
    const made = drainsMade(await new Counted(low).drains(no), low.index as Opened['index']);
    if ('why' in made) throw new Error(made.why);
    const { board: b } = made;
    const said = (name: string): unknown => ((l) => [l.said?.way, l.said?.slope && [l.said.slope.off, l.said.slope.share]])(b.lines.find((l) => l.tube.name === name)!);
    // 둘째의 포트는 자리가 없어 첫째와 이어진 끝으로 안다: 그 끝으로 나간다고 적었다
    expect(['첫째', '둘째', '셋째', '넷째'].map(said)).toEqual([['same', [false, false]], ['against', [false, true]], ['odd', [true, false]], ['lost', undefined]]);
    const lows = (b.found.lows as LowsFound).spans.map((s) => `${s.tube.name} ${s.kind} ${Math.round(s.long * 1e3)} ${Math.round(s.lo * 1e3)}~${Math.round(s.hi * 1e3)}`).sort();
    expect([lows, b.found.lows!.seen]).toEqual([['급수 wall 3500 84~84', '둘째 open 2000 10~30', '셋째 open 2000 -10~10', '첫째 open 1000 30~40', '첫째 open 1000 50~60', '첫째 under 1000 40~50', '턱 위 open 1020 68~218'], 7]);
    const text = [...made.notes, ...b.notes(), ...b.tables().flatMap((t) => [t.mark, ...t.rows.flat()])].join('\n');
    expect(['흐르는 쪽이 형상과 다른 관이 2개', '적힌 물매가 잰 것과 다른 관이 1개', '열린 바닥을 지나는 가는 관이 5토막', '반대(적힌 쪽으로는 올라감)', '포트마다 다른 쪽을 말함', '%의 수로 적은 것으로 보고 읽은 관 1개', '알 수 없는 관 1개는 견주지', '기구나 가구의 밑'].filter((t) => !text.includes(t))).toEqual([]);
    expect([b.csv().every((r) => r.length === b.csv()[0]!.length), drainIssues(b, new Map(), low.index.shift).filter((i) => /적힌 것과 다름|드러남/.test(i.title)).length]).toEqual([true, 7]);
    // 적힌 관저의 높이는 기준을 몰라 견주지 않고 값만 준다(122차)
    expect([b.csv().filter((r) => r.at(-1) !== null).map((r) => [r[5], r.at(-1)]), b.notes().filter((s) => s.startsWith('관저의 높이가 적힌 관 1개')).length]).toEqual([[['이름', '적힌 관저의 높이 (mm)'], ['첫째', -1200]], 1]);
    // 적힌 것이 없으면 견주지 않았다고만 한다
    expect((await board()).notes()).toContain('파일에 흐르는 쪽도 물매도 적혀 있지 않아 적힌 것과는 견주지 않았습니다.');
    expect([gradient({ run: 2, fall: 0.0405 }, 0.02), gradient({ run: 2, fall: 0.044 }, 0.02), gradient({ run: 2, fall: -0.01 }, 0.5)]).toEqual([{ slope: 0.02, off: false, share: false }, { slope: 0.02, off: true, share: false }, { slope: 0.005, off: false, share: true }]);
  });
  it('나가는 관을 고르면 흐르는 쪽이 바뀌고, 앞 판과 견주면 달라진 것을 말하고, 넣은 값은 틀에 남는다', async () => {
    const past = await load(HOUSE.map((i) => (i.name === '거꾸로' ? { ...i, path: [[3600, 3000, 3072], [4200, 3000, 3060]] as P3[] } : i)));
    const diff = (await compareTable('drains', host, counted, { counted: new Counted(past), host: past, pairs: new Map(), changed: { any: { now: new Set() } } } as unknown as Revision, index.lengthUnit, no))!;
    expect(diff.changes.map((c) => c.how.includes('오수 · 거꾸로 기욺'))).toEqual([true]);
    const own = (await board()).found.tubes.find((t) => t.name === '가로')!.id;
    counted.drainPicks = new Map<ExpressId, boolean>([[own, true]]);
    const b = await board();
    // 물이 2층의 가로 관 쪽으로 가려면 입상관을 거슬러야 한다. 떨어진 관은 고른 끝까지 이어지지 않는다
    expect([row(b, '가로'), row(b, '입상관'), row(b, '밑 2'), b.counts.lost]).toEqual(['-1% 거꾸로 기욺', '입상관을 거슬러 올라감', '-2% 거꾸로 기욺', 1]);
    expect(formOf({ name: '틀', plans: [], sides: [], cuts: [], tables: ['drains'], ticks: [], drain: { least: [{ slope: 0.02 }] } })).toMatchObject({ tables: ['drains'], drain: { least: [{ slope: 0.02 }] } });
  });
});
