/**
 * 터파기와 되메우기(133차 — digbook.ts · diggauge.ts · digjobs.ts · digsheet.ts · soilname.ts): 표(mm)에서 지은 기초와 지하층에서 켜마다의 흙과 되메울 부피와 내갈 흙과 걸리는 거리가 손셈과 같은지. 무작위 견줌은 저장소에 넣지 않았다. 창은 digdesk.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { billMade } from '../../src/app/billdlg';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { cutRows, cutText, type DigSet, digSetOf, lacksIn, slopeIn, soilRows, soilText } from '../../src/app/digbook';
import { digIssues, digsMade, digTell } from '../../src/app/digdlg';
import { Pit, reachOf, widened } from '../../src/app/diggauge';
import type { DigsFound } from '../../src/app/digjobs';
import type { DigBoard } from '../../src/app/digsheet';
import { LOSS_PEN } from '../../src/app/losssheet';
import { areaOf, Cover, loopsIn, outlineOf, segsOf } from '../../src/app/planarea';
import { toEnd } from '../../src/app/plancut';
import { compareTable } from '../../src/app/revise';
import type { Revision } from '../../src/app/revision';
import { formOf } from '../../src/app/setform';
import { Visibility } from '../../src/app/visibility';
import { opened, type Opened } from './modelcheck';
import { box, thermIfc, type ThermItem, type ThermOpts } from './thermhouse';

const no = (): boolean => false;
const all: Opened[] = [];
afterAll(() => all.forEach((o) => o.c.dispose()));
const r3 = (v: number | undefined): number | undefined => (v === undefined ? v : Number(v.toFixed(3)));
const T = (cls: string, x: number, y: number, w: number, d: number, z: number, h: number, more: Partial<ThermItem> = {}): ThermItem => ({ cls: cls as ThermItem['cls'], storey: 0, ring: box(x, y, w, d), z, h, name: cls, ...more });
interface House { o: Opened; host: CutHost; counted: Counted }
const house = async (items: ThermItem[], opts: ThermOpts = {}): Promise<House> => {
  const o = await opened(thermIfc({ storeys: [{ name: '1층', z: 0 }], items }, opts));
  all.push(o);
  const host: CutHost = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
  return { o, host, counted: new Counted(host) };
};
const solve = async ({ counted }: House, set: DigSet): Promise<DigsFound> => ((counted.digSet = set), (await counted.digs(no))!);
const boardOf = async (h: House, set: DigSet): Promise<DigBoard> => ((m) => { if ('why' in m) throw new Error(m.why); return m.board; })(digsMade(await solve(h, set), h.o.index));
/** 기초 옆 0.5 m, 버림 0.06, 잡석 0.2(밖으로 0.1), 1 : 0.5 */
const SET: DigSet = { ground: 0, work: 0.5, lean: 0.06, gravel: 0.2, ext: 0.1, soils: [{ name: '흙', slope: 0.5 }], swell: 1.25, pack: 0.9, truck: 8 };
/** 기존 담은 건드리지 않는다 */
const KEEP: DigSet = { ...SET, keep: '기존' };
/** 밑이 a × b인 구덩이가 깊이 h까지: 깊이 z마다 두 변이 2 × 비탈만큼 넓어진다 */
const frustum = (a: number, b: number, h: number, slope = 0.5): number => a * b * h + ((a + b) * 2 * slope * h * h) / 2 + ((2 * slope) ** 2 * h ** 3) / 3;

describe('지하층 하나와 기초 하나', () => {
  /** 벽의 온 높이를 뚫은 문과, 아무것도 끼우지 않은 개구부가 있는 지하층(10 × 8, 바닥의 윗면 −3). 기초는 20 m 옆. 동쪽에 남은 벽, 대지의 서쪽 경계는 x = −2.5 */
  const items: ThermItem[] = [
    T('SLAB', -300, -300, 10_600, 8600, -3500, 500, { name: '온통 기초' }), T('WALL', 0, 0, 10_000, 200, -3000, 3000, { holes: [{ cls: 'DOOR', ring: box(2000, 0, 1000, 200), z: -3000, h: 3000, name: 'D' }] }), T('WALL', 0, 7800, 10_000, 200, -3000, 3000), T('WALL', 0, 200, 200, 7600, -3000, 3000),
    T('WALL', 9800, 200, 200, 7600, -3000, 3000, { holes: [{ cls: 'NONE', ring: box(9800, 2000, 200, 1000), z: -3000, h: 2000 }] }),
    T('FOOTING', 20_000, 0, 2000, 2000, -1500, 500, { name: '기초 F1' }), T('COLUMN', 20_800, 800, 400, 400, -1000, 3000), T('PILE', 20_900, 900, 200, 200, -9000, 7500), T('PIPESEGMENT', 14_000, 20_000, 200, 200, -900, 200), T('WALL', 12_200, 0, 300, 8000, -600, 3000, { name: '기존 담' }), T('SLAB', 30_000, 0, 2000, 2000, 0, 200),
  ];
  let h: House;
  let f: DigsFound;
  beforeAll(async () => {
    h = await house(items, { unit: 'm', site: { ring: box(-2500, -6000, 40_000, 30_000), z: -200, h: 200 } });
    f = await solve(h, KEEP);
  });
  it('구덩이는 버림과 잡석의 밑에서 비탈로 올라오고, 되메울 부피는 기초와 지하층의 속과 버림과 잡석을 뺀 것이다', () => {
    const [base, pad] = [frustum(11.6, 9.6, 3.76), frustum(3, 3, 1.76)];
    expect([r3(f.dig), r3(f.buried), r3(f.hollow), r3(f.lean), r3(f.gravel)]).toEqual([r3(base + pad), r3(10.6 * 8.6 * 0.5 + 10 * 8 * 3 + 2 + 0.16), r3(9.6 * 7.6 * 3 + 1 * 3 * 0.2 + 1 * 2 * 0.2), r3((10.8 * 8.8 + 2.2 * 2.2) * 0.06), r3((10.8 * 8.8 + 2.2 * 2.2) * 0.2)]);
    const fill = f.dig - f.buried - f.lean - f.gravel;
    // 부풀음은 내갈 흙에만, 다짐은 되메우는 데 드는 흙에만
    expect([r3(f.fill), r3(f.need), r3(f.spare), r3(f.haul), f.trucks]).toEqual([r3(fill), r3(fill / 0.9), r3(f.dig - fill / 0.9), r3((f.dig - fill / 0.9) * 1.25), Math.ceil(((f.dig - fill / 0.9) * 1.25) / 8)]);
    expect([f.floors.map((x) => [r3(x.z + h.o.index.shift[2]!), r3(x.area)]), f.piles, f.runs, f.bare, f.open]).toEqual([[[-3.76, r3(11.6 * 9.6)], [-1.76, 9]], 1, 1, 0, 0]);
  });
  it('대지의 경계를 넘는 거리와, 건드리지 않을 담에 들어간 거리를 모자라지 않게 말하고 이슈로 보낸다', async () => {
    // 윗가는 0.3 + 0.5 + 3.76 ÷ 2 = 2.68 m 나간다: 경계(2.5)를 0.18, 담(12.2)에 0.48
    const [near, plot] = [f.clashes.find((c) => c.kind === 'near')!, f.clashes.find((c) => c.kind === 'plot')!];
    expect([plot.over >= 0.18 && plot.over < 0.19, near.over >= 0.48 && near.over < 0.49, near.name, f.things.some((t) => f.site.around.whom(t.id).name === '기존 담')]).toEqual([true, true, '기존 담', false]);
    const board = await boardOf(h, KEEP);
    expect(digTell(board).slice(0, 2)).toEqual([expect.stringMatching(/^구덩이의 윗가가 대지의 경계를 넘습니다: 넘는 거리 0\.1[89] m$/), expect.stringMatching(/^건드리지 않을 것에 구덩이가 걸립니다: 기존 담 들어간 거리 0\.4[89] m$/)]);
    const issues = digIssues(board, new Map([[near.id!, 'G'.repeat(22)]]));
    expect(issues.map((i) => [i.title, i.guid !== '', i.box.every(Number.isFinite)])).toEqual([['터파기 · 이웃한 것에 걸림 · 기존 담', true, true], ['터파기 · 대지의 경계를 넘음', false, true]]);
  });
  it('켜마다 비탈이 달라지고, 켜가 바닥까지 닿지 않거나 값이 비면 셈하지 않고 말한다', async () => {
    const soils = [{ name: '매립', thick: 1, slope: 1 }, { name: '점토', thick: 1, slope: 0 }, { name: '암', slope: 0.5 }];
    const got = await solve(h, { ...KEEP, soils, lean: 0, gravel: 0 });
    // 지하층: 밑 1.5 m는 0.5로 0.75씩, 가운데는 곧게, 위는 1 : 1. 기초(밑 −1.5)는 점토 0.5 m와 매립 1 m
    const wide = [11.6 + 1.5, 9.6 + 1.5] as const;
    expect(got.soils.map((s) => [s.name, r3(s.volume)])).toEqual([['매립', r3(frustum(...wide, 1, 1) + frustum(3, 3, 1, 1))], ['점토', r3(wide[0] * wide[1] + 9 * 0.5)], ['암', r3(frustum(11.6, 9.6, 1.5))]]);
    const why = async (set: DigSet): Promise<string> => ((m) => ('why' in m ? m.why : 'ok'))(digsMade(await solve(h, set), h.o.index));
    expect([await why({ ...SET, soils: soils.slice(0, 2) }), await why({ ground: 0, lean: 0.05 }), await why({ ...SET, ground: -9 })]).toEqual(['흙의 켜가 구덩이의 바닥까지 닿지 않아 셈하지 않았습니다. 모자란 깊이: 1.76 m', '넣지 않은 값이 있어 셈하지 않았습니다: 기초 옆의 작업 폭 · 잡석의 두께 · 흙의 켜와 비탈 · 버림과 잡석이 기초 밖으로 나온 폭', '넣은 땅의 높이보다 밑에 있는 기초나 벽이나 바닥이 없습니다. 땅의 높이를 확인해 주세요. 모형에서 가장 낮은 밑의 높이: -3.5 m']);
    // 부풀음이나 다짐이나 트럭이 비면 그것이 드는 값만 없다
    const bare = await solve(h, { ...KEEP, pack: undefined as never });
    expect([r3(bare.fill), bare.need, bare.spare, bare.haul, bare.trucks]).toEqual([r3(f.fill), undefined, undefined, undefined, undefined]);
  });
  it('표와 평면과 단면과 CSV와 모형의 선을 만들고, 내역서에 흙의 줄을 더하고, 앞 판과 견준다', async () => {
    const board = await boardOf(h, { ...KEEP, soils: [{ name: '점토', thick: 2, slope: 0.5 }, { name: '암', slope: 0.5 }] });
    const tables = board.tables();
    expect([tables.map((t) => t.mark), tables.every((t) => t.rows.every((r) => r.length === t.heads.length)), board.csv().every((r, _, l) => r.length === l[0]!.length)]).toEqual([['켜마다 파내는 흙', '되메우기와 내갈 흙', '파는 바닥의 높이마다', '경계와 이웃한 것', '넣은 값'], true, true]);
    expect(board.csv().filter((r) => r[0] === '넣은 값').map((r) => [r[1], r.at(-1)])).toEqual([['지금 땅의 높이 (m)', 0], ['기초 옆의 작업 폭 (m)', 0.5], ['버림 콘크리트의 두께 (m)', 0.06], ['잡석의 두께 (m)', 0.2], ['버림과 잡석이 기초 밖으로 나온 폭 (m)', 0.1], ['부풀음(파서 늘어난 부피 ÷ 제자리의 부피)', 1.25], ['다짐(다진 부피 ÷ 제자리의 부피)', 0.9], ['덤프트럭 한 대의 양 (m³)', 8]]);
    expect(tables[2]!.rows.map((r) => r.slice(0, 3))).toEqual([['-3.76', '3.76', '111.36'], ['-1.76', '1.76', '9']]);
    const pages = toEnd(board.lay(LOSS_PEN, { w: 400, h: 300 }))!;
    const texts = pages.flatMap((p) => p.signs!.flatMap((s) => s.texts.map((t) => t.text)));
    expect(['암 1:0.5', '대지의 경계 0.19', '지금 땅 0'].filter((t) => !texts.includes(t) && !texts.includes(t.replace('0.19', '0.18')))).toEqual([]);
    // 단면의 줄: 땅에서 시작해 가장 깊은 바닥에 닿고 땅으로 돌아온다
    const { cuts, ground, deepest } = board.found;
    expect(cuts.map(({ line }) => [line[0]![1] === ground, r3(line.reduce((m, p) => Math.min(m, p[1]), Infinity)) === r3(deepest), line.at(-1)![1] === ground])).toEqual([[true, true, true], [true, true, true]]);
    expect([board.wires()!.positions.length % 6, board.notes().some((t) => t.startsWith('모형에 그려진 대지와 지형의 높이는 쓰지 않았습니다. 그 높이의 범위: -0.2 ~ 0 m'))]).toEqual([0, true]);
    h.counted.digSet = { ...KEEP, bill: true };
    h.counted.moldSet = {};
    const bill = billMade(await h.counted.billed(no), h.o.index.lengthUnit);
    if ('why' in bill) throw new Error(bill.why);
    const soil = bill.board.rows.filter((r) => r.group === 'soil').map((r) => [bill.board.nameOf(r), Math.abs(r.lines[0]!.total - ({ '터파기: 흙': f.dig, '버림 콘크리트': f.lean, '잡석 깔기': f.gravel, 되메우기: f.fill, '남는 흙 내가기': f.haul! } as Record<string, number>)[bill.board.nameOf(r)]!) < 0.01]);
    expect(soil.sort()).toEqual([['남는 흙 내가기', true], ['되메우기', true], ['버림 콘크리트', true], ['잡석 깔기', true], ['터파기: 흙', true]]);
    // 넣은 값은 다른 파일에서도 남아 있으니 어느 높이로 셈했는지 적는다
    expect(bill.notes!.find((t) => t.startsWith('흙의 줄 5개를 함께 적습니다.'))).toContain('지금 땅의 높이를 0 m로 본 것입니다.');
    // 켜 두고 값을 비우면 말없이 빠뜨리지 않는다
    h.counted.digSet = { ...KEEP, work: undefined as never, bill: true };
    const dry = billMade(await h.counted.billed(no), h.o.index.lengthUnit);
    expect('why' in dry ? [] : [dry.board.rows.some((r) => r.group === 'soil'), ...[dry.notes, (dry.board as unknown as { notes(): string[] }).notes()].map((l) => l!.some((t) => t.includes('흙의 줄을 넣지 못했습니다')))]).toEqual([false, true, true]);
    h.counted.digSet = { ...KEEP, bill: true };
    // 공정표와 기성에는 넣지 않는다
    expect((await h.counted.billed(no, false))!.parts.some((p) => p.group === 'soil')).toBe(false);
    const past = await house(items.filter((i) => i.name !== '기초 F1'));
    const diff = await compareTable('digs', h.host, h.counted, { counted: past.counted, host: past.host, pairs: new Map(), changed: { any: { now: new Set() } } } as unknown as Revision, h.o.index.lengthUnit, no);
    expect(JSON.stringify(diff)).toContain('613.25 m³');
  });
});

it('줄기초가 두르기만 한 집의 안쪽은 되메우는 흙이고, 바닥이 있는 마당 쪽 방만 빈 데다. 돌린 피트 파일에서도 같다', async () => {
  // 10 × 8 m의 줄기초(폭 0.6, 높이 0.3, 밑 −1)와 그 위의 벽. 겹쳐 그린 귀는 한 번만 센다
  const strips = ([[0, 0, 10_000, 600], [0, 7400, 10_000, 600], [0, 0, 600, 8000], [9400, 0, 600, 8000]] as const).flatMap(([x, y, w, d]) => [T('FOOTING', x, y, w, d, -1000, 300), T('WALL', x + 200, y + 200, w - 400, d - 400, -700, 1000)]);
  const h = await house(strips, { unit: 'ft', turn: 23.5, at: [200_000_000, 450_000_000, 0] });
  const f = await solve(h, { ...SET, lean: 0, gravel: 0, soils: [{ name: '흙', slope: 0 }] });
  const ring = (a: number, b: number, t: number): number => a * b - (a - 2 * t) * (b - 2 * t);
  expect([r3(f.dig), r3(f.buried), f.hollow < 1e-3, Math.abs(f.bare - 9.2 * 7.2) < 0.02]).toEqual([r3(ring(11, 9, 1.6)), r3(ring(10, 8, 0.6) * 0.3 + ring(9.6, 7.6, 0.2) * 0.7), true, true]);
  const board = ((m) => { if ('why' in m) throw new Error(m.why); return m.board; })(digsMade(f, h.o.index));
  expect([board.unit.cube, digTell(board).some((t) => t.startsWith('벽이 두르지만 밑에 바닥이 그려지지 않아'))]).toEqual(['yd³', true]);
});
it('사이에 남는 흙이 넣은 폭보다 좁은 높이에서는 함께 파고, 이웃한 구덩이가 겹친 데는 한 번만 센다', async () => {
  const two = (gap: number): ThermItem[] => [T('FOOTING', 0, 0, 2000, 2000, -1000, 400), T('FOOTING', 2000 + gap, 0, 2000, 2000, -1000, 400)];
  const h = await house(two(2000));
  const set: DigSet = { ...SET, lean: 0, gravel: 0 };
  // 높이 z에서 구덩이는 3 + z, 사이는 1 − z: 저절로는 땅에서 꼭 만난다. 0.6보다 좁은 z > 0.4에서는 사이까지 판다
  const [plain, both] = [await solve(h, set), await solve(h, { ...set, neck: 0.6 })];
  const ridge = Array.from({ length: 6000 }, (_, i) => 0.4 + (i + 0.5) * 1e-4).reduce((s, z) => s + (1 - z) * (3 + z) * 1e-4, 0);
  const more = both.dig - 2 * frustum(3, 3, 1) - ridge;
  // 넓이가 뛰는 높이의 토막(1 mm)은 넓은 쪽으로 센다: 모자라게 말하지 않는다
  expect([r3(plain.dig), more > -1e-4 && more < 0.005]).toEqual([r3(2 * frustum(3, 3, 1)), true]);
  // 1 m 떨어지면 바닥부터 겹친다: 온 길이 6 × 3에서 벌어진다
  expect(r3((await solve(await house(two(1000)), set)).dig)).toBe(r3(frustum(6, 3, 1)));
});
it('기초가 여럿이어도 좁은 흙을 함께 파는 셈이 온 둘레를 높이마다 다시 더하지 않는다. 답은 높이마다의 둘레를 쌓은 것이다', () => {
  // 5 m마다 놓인 크기와 깊이가 다른 기초 16개: 사이는 저마다 다른 높이에서 0.8 m보다 좁아진다
  const beds = Array.from({ length: 16 }, (_, n) => ((x, y, s) => ({ loops: [[x, y, x + s, y, x + s, y + s, x, y + s]], floor: -1.5 - ((n * 3) % 4) * 0.2 }))((n % 4) * 5, Math.floor(n / 4) * 5, 1.6 + ((n * 7) % 5) * 0.1)).sort((a, b) => a.floor - b.floor);
  const made = (neck: number): { steps: number; volume: number; pit: Pit } => {
    const pit = new Pit(beds, [{ top: 0, bottom: -9, slope: 0.6 }], 0.4, neck);
    const it = pit.volume(-2.1, 0);
    for (let steps = 0; ; steps++) {
      const s = it.next();
      if (s.done) return { steps, volume: s.value!, pit };
    }
  };
  const [plain, both] = [made(0), made(0.8)];
  const slices = (pit: Pit): number => Array.from({ length: 300 }, (_, i) => areaOf(toEnd(pit.at(-2.1 + (i + 0.5) * 0.007))!) * 0.007).reduce((a, b) => a + b, 0);
  // 133차에는 7,970걸음이었다
  expect([both.steps < 600, both.volume > plain.volume + 20, Math.abs(both.volume - plain.volume - (slices(both.pit) - slices(plain.pit))) < 0.1]).toEqual([true, true, true]);
});
it('내려가는 경사로는 바닥 하나로 묶어 어디에서 어디까지인지 적고, 비워 둘 바닥으로 고르면 그 위를 메우지 않는다. 탱크의 속도 메우지 않고, 이름이 지형인 덩이만 묻히는 것에서 뺀다', async () => {
  // 8 m에 2.4 m 내려가는 폭 3 m의 경사로(두께 0.3)와 양옆의 옹벽, 4 × 2 m의 탱크(벽 0.2), 지반층 바닥판
  const ramp: ThermItem = { cls: 'RAMP' as never, storey: 0, ring: [], name: '경사로', side: { ring: [[0, -300], [8000, -2700], [8000, -2400], [0, 0]], from: 0, to: 3000 } };
  const h = await house([ramp, T('WALL', 0, -200, 8000, 200, -3000, 3000), T('WALL', 0, 3000, 8000, 200, -3000, 3000), T('TANK', 20_000, 0, 4000, 2000, -3000, 200), T('TANK', 20_000, 0, 4000, 2000, -2800, 1800, { voids: [box(20_200, 200, 3600, 1600)] }), T('SLAB', 30_000, 0, 3000, 2000, -500, 300, { name: '지반층 바닥판' }), T('BUILDINGELEMENTPROXY', -20_000, -20_000, 70_000, 50_000, -4000, 4000, { name: '현황 지형' })]);
  const set: DigSet = { ground: 0, work: 0, lean: 0, gravel: 0, soils: [{ name: '흙', slope: 0 }] };
  const [shut, open] = [await solve(h, set), await solve(h, { ...set, clear: '경사로' })];
  // 덮인 데는 땅의 바로 밑 2 cm에서 본다: 경사로의 맨 위 0.07 m는 뺀다
  expect([shut.earths, Math.abs(shut.open - (8 - 0.02 / 0.3) * 3 - 6) < 0.01, open.open, Math.abs(shut.fill - open.fill - 8 * 3 * 1.2) < 1e-3, r3(shut.buried - 8 * 3 * 0.3 - 2 * 8 * 0.2 * 3)]).toEqual([1, true, 6, true, r3(4 * 2 * 2 + 3 * 2 * 0.3)]);
  const [tilt] = open.floors.filter((f) => f.top !== undefined);
  expect([open.floors.length, r3(tilt!.area), tilt!.bands!.length, open.floors.map((f) => f.ids.length)]).toEqual([3, 24, 24, [3, 1, 1]]);
  const board = await boardOf(h, { ...set, clear: '경사로' });
  expect(board.tables()[2]!.rows.find((r) => r[3] === '경사로')!.slice(0, 2)).toEqual(['-2.7 ~ -0.4', '0.4 ~ 2.7']);
  expect(board.wires()!.positions.length).toBeGreaterThan(24 * 4 * 6);
});
it('비탈은 귀에서 두 면이 만나는 데까지 나가고, 60°보다 뾰족한 귀는 끊되 어느 쪽으로나 그만큼은 떨어진다. 점에서 바닥의 높이는 넓힌 둘레와 맞는다', () => {
  const grow = (ring: number[], d: number): number => areaOf(toEnd(outlineOf([widened([ring], d)], (has) => has(0)))!);
  const sharp = [0, 0, 4, 0, 4 * Math.cos(Math.PI / 6), 2];
  expect([r3(grow([0, 0, 2, 0, 2, 3, 0, 3], 1)), r3(grow([0, 0, 4, 0, 4, 1, 1, 1, 1, 4, 0, 4], 0.5)), grow(sharp, 0.5) > 4 + (8 + 8 * Math.sin(Math.PI / 12)) * 0.5 + Math.PI / 4]).toEqual([20, 16, true]);
  const loops = [[0, 0, 2, 0, 2, 2, 0, 2]];
  const pit = new Pit([{ loops, floor: -2 }], [{ top: 0, bottom: -1, slope: 1 }, { top: -1, bottom: -5, slope: 0 }], 0.5);
  // 작업 폭까지는 바닥, 그 밖은 곧게 선 켜를 지나 위의 켜에서 오른다
  expect([pit.under(2.4, 1), r3(pit.under(3, 1)), r3(pit.under(3, 3)), pit.under(4, 1)]).toEqual([-2, -0.5, -0.5, Infinity]);
  const top = toEnd(pit.at(0))!;
  const cover = new Cover(loops.flatMap((l) => segsOf(l)));
  const off = [[3.49, 1], [3.49, 3.49], [3.51, 1], [3.51, 3.51]].map(([x, y]) => [new Cover(top).has(x!, y!), reachOf(loops, cover, x!, y!) < 1.5]);
  // 돌린 밑면의 변 위에 꼭 놓인 점도 바닥이다
  const turned = [[1.8, 0.2], [0.9, 1.9], [-0.8, 1], [0.1, -0.7]].flatMap(([x, y]) => [x! * Math.cos(0.21) - y! * Math.sin(0.21), x! * Math.sin(0.21) + y! * Math.cos(0.21)]);
  const slant = new Pit([{ loops: [turned], floor: -2 }], [{ top: 0, bottom: -5, slope: 1 }], 0.5);
  expect(Array.from({ length: 40 }, (_, k) => ((i, f) => slant.under(turned[i * 2]! + (turned[(i * 2 + 2) % 8]! - turned[i * 2]!) * f, turned[i * 2 + 1]! + (turned[(i * 2 + 3) % 8]! - turned[i * 2 + 1]!) * f))(k % 4, k / 40)).filter((z) => z !== -2)).toEqual([]);
  expect([off, loopsIn(top)[0]!.length]).toEqual([[[true, true], [true, true], [false, false], [false, false]], 8]);
});
it('흙의 켜와 단면의 선을 읽고 다시 적는다. 틀린 줄은 까닭을 말하고, 꼴이 아닌 값은 버린다', () => {
  const text = '매립토 | 1.5 | 1:1\n점토\t3\t1：0.5\n암 | - | 0';
  const soils = soilRows(text, 1) as NonNullable<DigSet['soils']>;
  expect([soils, soilText(soils, 1), (soilRows('a | 10 | 2:1', 0.3048) as typeof soils)[0]]).toEqual([[{ name: '매립토', thick: 1.5, slope: 1 }, { name: '점토', thick: 3, slope: 0.5 }, { name: '암', slope: 0 }], '매립토 | 1.5 | 1\n점토 | 3 | 0.5\n암 | - | 0', { name: 'a', thick: expect.closeTo(3.048, 9), slope: 0.5 }]);
  const bad = (v: unknown): unknown => (Array.isArray(v) ? 'ok' : `${(v as { line: number }).line} ${(v as { why: string }).why}`);
  expect([soilRows('점토 | 3', 1), soilRows('점토 | | 1\n암 | 2 | 1', 1), soilRows(' | 1 | 1', 1), soilRows('a | 1 | 1:1:1', 1), soilRows('a | 0 | 1', 1), soilRows('a | 1 | 30', 1), cutRows('1 | 2 | 3', 1), cutRows('1 | 2 | 1 | 2', 1)].map(bad)).toEqual(['1 cells', '1 deep', '1 name', '1 number', '1 number', '1 number', '1 cells', '1 number']);
  expect([slopeIn('1:0.3'), slopeIn('0:1'), cutText(cutRows('0 | -4.5 | 24 | 4.5', 1) as never, 1)]).toEqual([0.3, NaN, '0 | -4.5 | 24 | 4.5']);
  const set: DigSet = { ...SET, skip: '담장', keep: '기존', cuts: [[[0, 1], [5, 1]]], bill: true };
  expect([digSetOf(JSON.parse(JSON.stringify({ ...set, neck: -1, cuts: [...set.cuts!, [[1, 2]]] }))), digSetOf({ soils: [{ name: 'a', slope: 1 }, { name: 'b', slope: 1 }], swell: 0.5, work: 11 }), formOf({ name: 'x', plans: [], sides: false, cuts: false, tables: ['digs'], ticks: [], sheet: null, dig: set })?.dig]).toEqual([set, {}, set]);
  expect([lacksIn({}), lacksIn({ ...SET, ext: undefined as never }), lacksIn({ ground: 1, work: 0, lean: 0, gravel: 0, soils })]).toEqual([['ground', 'work', 'lean', 'gravel', 'soils'], ['ext'], []]);
});
