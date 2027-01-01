/**
 * 벽 나눔도(109차 — coursegauge.ts · coursejobs.ts · coursesheet.ts · coursebook.ts · coursedlg.ts): 표(mm)에서 지은 벽을 진짜 모델 워커로 읽어, 블록과 스터드와 보드의 수와 자리가 표에서 손으로 낸 답과 같은지. 무작위 벽과 집과의 견줌은 README에 적었다. 창에서 저장하는 길은 thermdesk.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bookSheets } from '../../src/app/boardbook';
import { type BlockAsk, blockOf, boardOf, courseSetOf, type CourseSet, guessed } from '../../src/app/coursebook';
import { coursesMade } from '../../src/app/coursedlg';
import { blocksOn, boardsOn, type Face, framesOn, packed, shiftOf, type Zone } from '../../src/app/coursegauge';
import { type CoursesFound, tallyOf } from '../../src/app/coursejobs';
import { startFor } from '../../src/app/courseseek';
import { COURSE_PEN, type CourseBoard } from '../../src/app/coursesheet';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { segsOf } from '../../src/app/planarea';
import { toEnd, type PlanCut } from '../../src/app/plancut';
import { compareTable } from '../../src/app/revise';
import type { Revision } from '../../src/app/revision';
import { formOf } from '../../src/app/setform';
import type { Box } from '../../src/app/shelf';
import { trimmed } from '../../src/app/tilegauge';
import { Visibility } from '../../src/app/visibility';
import { opened, type Opened } from './modelcheck';
import { box, thermIfc, type ThermItem, type ThermOpts } from './thermhouse';
import { type TypeRow, wallIfc } from './wallhouse';

const no = (): boolean => false;
const mm = (v: number): number => Math.round(v * 1e3);
const rect = (a: number, b: number, c: number, d: number): number[] => segsOf([a, b, c, b, c, d, a, d]);
const face = (w: number, h: number, holes: Box[] = [], zones: Zone[] = []): Face => ({ segs: [...rect(0, 0, w, h), ...holes.flatMap(([a, b, c, d]) => segsOf([a, b, a, d, c, d, c, b]))], holes, zones, stops: holes.flatMap((o) => rect(...o)) });
/** 온 장의 수와 자른 크기마다의 수(네모가 아니게 딴 것은 *) */
const cuts = (pieces: readonly { box: Box; area: number; whole: boolean }[]): string => {
  const by = new Map<string, number>();
  for (const p of pieces) if (!p.whole) ((k) => by.set(k, (by.get(k) ?? 0) + 1))(((w, h) => `${mm(w)}×${mm(h)}${p.area < w * h - 1e-6 ? '*' : ''}`)(p.box[2] - p.box[0], p.box[3] - p.box[1]));
  return [`온 ${pieces.filter((p) => p.whole).length}`, ...[...by].sort().map(([k, n]) => `${k} ${n}`)].join(' · ');
};

describe('블록(손셈): 390 × 190에 줄눈 10', () => {
  const B: BlockAsk = { w: 0.39, h: 0.19, joint: 0.01, bond: 'half', lintel: 0, bear: 0 };
  const said = (f: Face, more: Partial<BlockAsk> = {}, right = false): string => cuts(toEnd(blocksOn(f, { ...B, ...more }, right))!.pieces);
  const corner = (own: Zone['own'], a: number, b: number, at: Zone['at']): Zone => ({ a, b, lo: 0, hi: 9, own, at });
  it.each<[string, string, string]>([
    // 3990 = 10장, 1990 = 10켜. 홀수 켜는 반 장 둘과 아홉 장
    ['반 장 엇갈림', said(face(3.99, 1.99)), '온 95 · 190×190 10'],
    ['통줄눈', said(face(3.99, 1.99), { bond: 'stack' }), '온 100'],
    // 걸음 400의 삼분의 일은 133.3: 앞에 123.3과 256.7
    ['삼분의 일', said(face(3.99, 1.99), { bond: 'third' }), '온 94 · 123×190 6 · 257×190 6'],
    ['맨 위의 켜는 남은 높이로', said(face(3.99, 2.08)), '온 95 · 190×190 10 · 390×80 10'],
    // 창의 옆에 5 mm가 남는다. 켜 4 ~ 7에서 짝수 켜는 5, 홀수 켜는 205와 195
    ['창 옆의 5 mm 조각', said(face(3.99, 1.99, [[1.205, 0.8, 2.395, 1.6]])), '온 81 · 190×190 10 · 195×190 2 · 205×190 2 · 5×190 2'],
    // 창 위의 켜는 아래가 50 따이고, 두 장은 ㄴ자다
    ['창 위에서 ㄴ자로', said(face(3.99, 1.99, [[1.3, 0.8, 2.1, 1.65]])), '온 80 · 100×190 2 · 190×190 10 · 290×190 2 · 300×190 2 · 390×140 1 · 390×190* 2 · 90×190 2'],
    // 귀: 홀수 켜의 첫 190은 상대의 것이다
    ['귀에서 맞물림', said(face(3.99, 1.99, [], [corner(0, 0, 0.19, 'left')])), '온 95 · 190×190 5'],
    // 5190 = 13장. 넘겨준 켜는 200 ~ 4990의 12장: 제 것인 켜가 온 장으로 시작하면 자를 것이 없다(전에는 온 161 · 자른 것 28)
    ['제 것이 홀수 켜인 귀 둘', said(face(5.19, 2.79, [], [corner(1, 0, 0.19, 'left'), corner(1, 5, 5.19, 'right')])), '온 175'],
    ['제 것이 짝수 켜인 귀 둘', said(face(5.19, 2.79, [], [corner(0, 0, 0.19, 'left'), corner(0, 5, 5.19, 'right')])), '온 175'],
    // 시작하는 끝의 귀만 본다: 왼쪽 귀는 짝수 켜, 오른쪽 귀는 홀수 켜의 것
    ['오른쪽에서 시작하면 오른쪽 귀', said(face(5.39, 2.79, [], [corner(0, 0, 0.19, 'left'), corner(1, 5.2, 5.39, 'right')]), {}, true), '온 182'],
    ['시작하는 끝에 귀가 없으면 짝수 켜가 온 장', said(face(5.19, 2.79, [], [corner(1, 5, 5.19, 'right')])), '온 168 · 190×190 21'],
    ['삼분의 일은 그대로', said(face(1.19, 0.59, [], [corner(1, 0, 0.19, 'left')]), { bond: 'third' }), '온 6 · 123×190 2 · 190×190 1 · 257×190 1 · 57×190 1'],
    ['가운데에서 만나는 벽', said(face(3.99, 1.99, [], [corner(0, 2, 2.2, 'mid')])), '온 85 · 190×190 15 · 380×190 5'],
  ])('%s', (_, got, want) => expect(got).toBe(want));
  it('시작하는 끝을 바꾸면 그 끝에서 온 장으로 시작하고, 인방의 자리는 물리는 길이까지 비운다', () => {
    const lefts = (right: boolean): number[] => toEnd(blocksOn(face(1, 0.19), B, right))!.pieces.map((p) => mm(p.box[0]));
    expect([lefts(false), lefts(true)]).toEqual([[0, 400, 800], [0, 210, 610]]);
    const got = toEnd(blocksOn(face(3.99, 1.99, [[1, 0.4, 1.9, 1.2]]), { ...B, lintel: 0.2, bear: 0.2 }, false))!;
    expect([got.lintels.map((l) => l.map(mm)), got.pieces.filter((p) => p.box[0] < 2.1 - 1e-6 && p.box[2] > 0.8 + 1e-6 && p.box[1] < 1.4 - 1e-6 && p.box[3] > 1.2 + 1e-6)]).toEqual([[[800, 1200, 2100, 1400]], []]);
  });
  it('끝이 반올림으로 1 µm 어긋나도 남은 높이로 자른 장이고, 1.7 mm를 깎은 것은 온 장이 아니다', () => {
    const wall = rect(0, 0, 3.645, 1.57);
    const at = (x: number, y: number, w: number, h: number): (boolean | number)[] => ((b) => [b.whole, mm(b.box[3] - b.box[1])])(toEnd(trimmed(wall, [x, y, x + w, y + h]))![0]!);
    expect([at(3.645 - 0.28, 7 * (0.21 + 0.01), 0.28, 0.21), at(3.645 - 0.2683, 0, 0.27, 0.1), at(3.645 - 0.2695, 0, 0.27, 0.1)]).toEqual([[false, 30], [false, 100], [true, 100]]);
  });
});

describe('스터드와 보드(손셈)', () => {
  const S = { gap: 0.45, stud: 0.05, plate: 0 };
  const studs = (f: Face, ask = S): string => ((r) => `${r.studs.map((s) => `${mm((s.a + s.b) / 2)}:${mm(s.hi - s.lo)}`).join(' ')} / ${mm(r.runner)}`)(framesOn(f.segs, f, ask, false));
  it('끝과 개구부의 옆에 세우고 간격마다 세운다. 창의 위아래에는 짧은 것이 서고, 문턱에는 러너가 없다', () => {
    // 2250은 옆의 것(2200 ~ 2250)과 겹쳐 세우지 않는다. 러너 = 4000 × 2 + 1200 × 2
    expect(studs(face(4, 2.7, [[1, 0.9, 2.2, 2.1]]), { ...S, plate: 0.05 })).toBe('25:2600 450:2600 900:2600 975:2600 1350:800 1350:500 1800:800 1800:500 2225:2600 2700:2600 3150:2600 3600:2600 3975:2600 / 10400');
    const door: Face = { segs: segsOf([0, 0, 1, 0, 1, 2.1, 1.9, 2.1, 1.9, 0, 4, 0, 4, 2.7, 0, 2.7]), holes: [[1, 0, 1.9, 2.1]], zones: [], stops: [] };
    expect(studs(door)).toBe('25:2700 450:2700 900:2700 975:2700 1350:600 1800:600 1925:2700 2250:2700 2700:2700 3150:2700 3600:2700 3975:2700 / 8000');
    // 개구부 둘의 사이가 90이면 옆의 것이 하나만 서고, 간격의 것이 옆선에 걸치면 개구부 쪽에 붙어 위와 아래에 짧게 선다
    const two = face(4, 2.7, [[1, 0.9, 1.8, 2.1], [1.89, 0.9, 2.6, 2.1]]);
    const got = framesOn(two.segs, two, { ...S, gap: 0.63 }, false).studs;
    expect([got.filter((s) => s.a < 1.8899 && s.b > 1.891), got.filter((s) => mm(s.a) === 1890).map((s) => mm(s.hi - s.lo))]).toEqual([[], [900, 600]]);
  });
  it('개구부가 벽의 끝에서 스터드의 폭보다 가까우면 온 길이는 서지 못하지만 그 위와 아래의 끝에는 선다(130차)', () => {
    // 창의 오른쪽 끝에서 벽의 끝까지 40. 위 600과 아래 900에 끝의 스터드(1975)가 따로 선다
    expect(studs(face(2, 2.7, [[1, 0.9, 1.96, 2.1]]))).toBe('25:2700 450:2700 900:2700 975:2700 1350:900 1350:600 1800:900 1800:600 1975:900 1975:600 / 5920');
    // 문이면 위에만
    const door: Face = { segs: segsOf([0, 0, 1, 0, 1, 2.1, 1.96, 2.1, 1.96, 0, 2, 0, 2, 2.7, 0, 2.7]), holes: [[1, 0, 1.96, 2.1]], zones: [], stops: [] };
    expect(studs(door)).toBe('25:2700 450:2700 900:2700 975:2700 1350:600 1800:600 1975:600 / 4000');
  });
  it('위가 기울었으면 스터드의 긴 쪽이다', () => {
    const gable: Face = { segs: segsOf([0, 0, 2, 0, 2, 3, 0, 2]), holes: [], zones: [], stops: [] };
    expect(studs(gable)).toBe(`25:2025 450:2237 900:2462 1350:2687 1800:2912 1975:3000 / ${mm(2 + Math.hypot(2, 1))}`);
  });
  it('둘째 겹은 이음을 스터드 간격의 배수로 옮기고, 스터드에 걸리지 않는 이음을 찾는다', () => {
    const f = face(4, 2.7);
    const laid = (gap: number, nth: number, h = 1.8): { pieces: Parameters<typeof cuts>[0]; loose: readonly (readonly number[])[] } => toEnd(boardsOn(f.segs, { w: 0.9, h, lie: false, gap }, framesOn(f.segs, f, { ...S, gap }, false).studs, nth, false))!;
    expect([cuts(laid(0.45, 0).pieces), cuts(laid(0.45, 1).pieces), laid(0.45, 1).loose.length]).toEqual(['온 4 · 400×1800 1 · 400×900 1 · 900×900 4', '온 3 · 450×1800 1 · 450×900 1 · 850×1800 1 · 850×900 1 · 900×900 3', 0]);
    expect(laid(0.5, 0, 2.7).loose.map((l) => mm(l[0]!))).toEqual([900, 1800, 2700, 3600]);
    expect([shiftOf(0.9, 0.45), shiftOf(1.2, 0.4), shiftOf(0.6, 0.6)].map(mm)).toEqual([450, 400, 0]);
  });
  it('자른 나머지까지 쓰면 드는 온 장: 반 장 둘은 한 장에서, 200 둘은 390에서 나오지 않는다', () => {
    const of = (w: number, n: number): { w: number; h: number }[] => Array.from({ length: n }, () => ({ w, h: 0.19 }));
    expect([packed(of(0.19, 10), 0.39, 0.19), packed(of(0.2, 2), 0.39, 0.19), packed([{ w: 0.85, h: 0.9 }, { w: 0.85, h: 0.9 }, { w: 0.35, h: 1.8 }], 1.2, 1.8)]).toEqual([5, 2, 1]);
  });
});

it('넣은 값: 꼴이 아닌 것은 버리고, 다 넣지 않은 갈래는 나누지 않으며, 재료의 이름으로 짐작한다', () => {
  expect(courseSetOf({ bw: 0.39, bh: 0.001, joint: -1, bond: 'half', plies: 4, more: 5, kinds: { a: 'block', b: 'x' }, lie: 1 })).toEqual({ bw: 0.39, more: 5, kinds: { a: 'block' } });
  expect([blockOf({ bw: 0.39 }), boardOf({ gap: 0.45, stud: 0.05, pw: 0.9 }), boardOf({ gap: 0.45, stud: 0.05, pw: 1.8, ph: 0.9 })?.h]).toEqual([null, null, 1.8]);
  expect([['콘크리트 블록'], ['Kalksandstein'], ['경량 철골', '석고보드'], ['Concrete'], ['blocking']].map(guessed)).toEqual(['block', 'block', 'board', 'none', 'none']);
});

const all: Opened[] = [];
afterAll(() => all.forEach((o) => o.c.dispose()));
interface Site {
  o: Opened;
  host: CutHost;
  counted: Counted;
  found: CoursesFound;
}
const wall = (ring: ThermItem['ring'], type: string, stuff: string, more: Partial<ThermItem> = {}): ThermItem => ({ cls: 'WALL', storey: 0, ring, h: 2790, type, name: type, layers: [[stuff, 190]], ...more });
const siteOf = (items: ThermItem[], set: CourseSet, opts: ThermOpts = {}): Promise<Site> => siteIn(thermIfc({ storeys: [{ name: '1층', z: 0 }, { name: '2층', z: 3000 }], items }, opts), set);
async function siteIn(text: string, set: CourseSet): Promise<Site> {
  const o = await opened(text);
  all.push(o);
  const host: CutHost = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
  const counted = new Counted(host);
  counted.courseSet = set;
  return { o, host, counted, found: (await counted.courses(no))! };
}
/**
 * 두 층에 걸친 남쪽 벽(5990: 문, 벽을 끊는 기둥, 바닥판)과 1층의 서쪽 벽(귀에서 남쪽 벽의 면까지만 그림), 가운데의 보드 벽, 나누지 않는 콘크리트 벽
 */
const SET: CourseSet = { bw: 0.39, bh: 0.19, joint: 0.01, gap: 0.45, stud: 0.05, pw: 0.9, ph: 1.8, least: 0.05, more: 10 };
const HOUSE: ThermItem[] = [
  wall(box(0, 0, 3990, 190), '블록 190', '콘크리트 블록', { h: 5990, holes: [{ cls: 'DOOR', ring: box(1000, 0, 800, 190), z: 0, h: 1990 }] }), wall(box(0, 190, 190, 3800), '블록 옆', '콘크리트 블록'),
  wall(box(2000, 190, 100, 3610), '건식 100', '석고보드', { h: 2700 }), wall(box(0, 3990, 3990, 190), '옹벽', '콘크리트'),
  { cls: 'COLUMN', storey: 0, ring: box(2600, -100, 400, 400), h: 2800 }, { cls: 'SLAB', storey: 0, ring: box(-500, -500, 6000, 6000), z: 2800, h: 200 }, { cls: 'SPACE', storey: 1, name: '201', ring: box(200, 200, 1000, 1000), h: 2500 }, wall(box(6000, 0, 1000, 190), '옹벽', '콘크리트', { storey: 1, h: 1000 }),
];

it('시작 자리(110차): 두 끝에서 1 mm씩 밀어 본 것 가운데 좁은 조각이 가장 적고, 그 가운데 자른 장이 적고 덜 민 자리다. 끝에 줄눈만 남는 자리는 쓰지 않는다', () => {
  // 길이 2020, 걸음 400: 왼쪽에서 시작하면 끝에 20이 남는다. 첫 장을 w로 자르면(민 거리 w + 10) 끝은 20 + 390 - w이고 둘 다 50 이상인 가장 작은 w는 50
  const at = (long: number, least: number, joint = 0.01, y = 0.19): string => ((g) => `${g.end} ${mm(g.off)}`)(toEnd(startFor([false, true].map((right) => ({ beds: [{ segs: rect(0, 0, long, y), y: 0, shift: 0 }], grid: { w: 0.39, h: 0.19, pitch: 0.39 + joint, from: right ? long : 0, right } })), least, 1e-3)));
  // 390 두 장과 줄눈으로 떨어지는 벽은 옮기지 않고, 맨 위가 낮아 좁은 것은 옮겨도 줄지 않는다
  expect([at(2.02, 0.05), at(1.99, 0.05), at(2.02, 0.01), at(1.99, 0.05, 0.01, 0.03)]).toEqual(['0 60', '0 0', '0 0', '0 0']);
  // 창(1210 ~ 2010)이 있는 3990: 왼쪽에서 시작하면 창의 왼쪽에 10이 남는다. 오른쪽에서 380으로 시작하면 [2010, 2400]과 [810, 1200]이 창에 맞아 자를 것이 그 한 장뿐이다
  const f = face(3.99, 0.19, [[1.21, 0, 2.01, 0.19]]);
  const seen = toEnd(startFor([false, true].map((right) => ({ beds: [{ segs: f.segs, y: 0, shift: 0 }], grid: { w: 0.39, h: 0.19, pitch: 0.4, from: right ? 3.99 : 0, right } })), 0.05, 1e-3));
  const laid = (off: number, right: boolean): string => cuts(toEnd(blocksOn(f, { w: 0.39, h: 0.19, joint: 0.01, bond: 'stack', lintel: 0, bear: 0 }, right, off))!.pieces);
  expect([laid(0, false), `${seen.end} ${mm(seen.off)}`, laid(seen.off, seen.end === 1)]).toEqual(['온 7 · 10×190 1 · 380×190 1', '1 390', '온 7 · 380×190 1']);
});

it('시작 자리(119차): 귀를 넘겨준 켜는 상대의 면에서 줄눈만큼 떨어진 데가 끝이다. 거기에 줄눈만 남는 자리도 쓰지 않는다', () => {
  // 길이 1153.3, 두께 140.3의 상대에 넘겨준 홀수 켜는 150.3에서 시작한다. 353을 밀면 자르는 것이 둘뿐이지만 홀수 켜의 첫 장이 153에서 시작해 상대와의 사이가 12.7로 벌어진다. 그다음으로 적게 자르는 것은 153(셋)이다
  const bed = (from: number, shift: number, lead?: number) => ({ segs: rect(from, 0, 1.1533, 0.19), y: 0, shift, ...(lead ? { lead } : {}) });
  const at = (lead?: number): string => ((g) => `${g.end} ${mm(g.off)}`)(toEnd(startFor([{ beds: [bed(0, 0), bed(0.1503, 0.2, lead)], grid: { w: 0.39, h: 0.19, pitch: 0.4, from: 0, right: false } }], 0.05, 1e-3)));
  expect([at(), at(0.1503)]).toEqual(['0 353', '0 153']);
});

describe('파일에서', () => {
  let own: Site;
  beforeAll(async () => {
    own = await siteOf(HOUSE, SET, { turn: 25, unit: 'm', at: [90_000, 40_000, 7000] });
  });
  const boardOn = ({ found, o }: Pick<Site, 'found' | 'o'>): CourseBoard => ((m) => { if ('why' in m) throw new Error(m.why); return m.board; })(coursesMade(found, o.index.lengthUnit));
  const told = (f: CoursesFound): string[] => f.parts.map((p) => `${p.no} ${p.floor?.name} ${p.body.name} ${mm(p.box[2])}×${mm(p.box[3])} ${p.blocks ? cuts(p.blocks.pieces) : `${p.frame!.studs.length} ${cuts(p.boards!.flatMap((b) => b.laid.pieces))}`}`);

  it('층에서 나눠 놓고, 기둥과 바닥판의 자리를 빼고, 귀는 켜마다 번갈아 두 벽의 것이다', () => {
    const { parts, failed, site, uses } = own.found;
    expect([failed, site.odd, [...uses].map(([k, x]) => `${k.type} ${x.use}`).sort()]).toEqual([[], [], ['건식 100 board', '블록 190 block', '블록 옆 block', '옹벽 none']]);
    const [south, west] = [parts.find((p) => p.floor?.name === '1층' && p.body.name === '블록 190')!, parts.find((p) => p.body.name === '블록 옆')!];
    // 귀의 네모(190 × 190)는 켜마다 한 벽의 것이다: 짝수 켜와 홀수 켜에서 서로 다른 벽이 0에서 시작한다
    const starts = (p: typeof south): boolean[] => [0, 1].map((k) => p.blocks!.pieces.some((x) => x.row % 2 === k && x.box[0] < 1e-6));
    expect(starts(south).map((v, i) => v !== starts(west)[i])).toEqual([true, true]);
    // 1층은 바닥판의 밑 2800까지, 2층은 3000에서 5990까지. 기둥의 자리(2600 ~ 3000)에는 놓지 않는다
    expect([mm(south.box[3]), south.blocks!.pieces.filter((x) => x.box[0] < 3 - 1e-6 && x.box[2] > 2.6 + 1e-6)]).toEqual([2800, []]);
    expect(told(own.found).filter((t) => t.includes('2층'))).toEqual([expect.stringMatching(/ 2층 블록 190 3990×2990 온 143 · 190×190 14$/)]);
    // 보드 벽 3610 × 2700, 두 면: 앞면은 900 × 4와 10, 뒷면은 450 · 900 × 3 · 460
    expect(told(own.found).find((t) => t.includes('건식'))!.split(' ').slice(3).join(' ')).toBe('100 3610×2700 9 온 7 · 10×1800 1 · 10×900 1 · 450×1800 1 · 450×900 1 · 460×1800 1 · 460×900 1 · 900×900 7');
    expect(tallyOf(parts.flatMap((p) => p.boards?.map((b) => b.laid) ?? []), 0.05).slim).toBe(2);
  });

  it('벽을 끊은 기둥은 앞에서 본 그림과 평면에 그 자리와 이름이 있고, 치수 줄과 비고와 CSV에 그 폭이 있다(109차 검토)', async () => {
    // 전에는 2600 ~ 3000이 빈 띠였고 치수는 1000 · 800 · 2190으로 이어졌다
    const board = boardOn(own);
    const south = own.found.parts.find((p) => p.floor?.name === '1층' && p.body.name === '블록 190')!;
    expect(own.found.parts.flatMap((p) => p.breaks.map((b) => `${p.no} ${b.kind} ${b.box.map(mm).join(' ')}`))).toEqual([`${south.no} Column 2600 0 3000 2800`]);
    const [page] = toEnd(board.lay(COURSE_PEN, { w: board.width(COURSE_PEN), h: Infinity }))! as [PlanCut];
    expect(page.signs!.flatMap((s) => s.texts).filter((t) => t.text === '기둥')).toHaveLength(1);
    const chain = page.tags!.filter((s) => s.id === south.body.id).map((s) => s.texts.filter((t) => !t.turn).map((t) => Number(t.text)));
    expect(chain).toContainEqual([1, 0.8, 0.8, 0.4, 0.99, 3.99]);
    // 평면의 기둥: 네모와 맞은 귀를 잇는 두 선
    expect(page.beyond!.filter((e) => e.layer === 'IfcColumn').map((e) => e.lines.map((l) => `${l.points.length / 2}${l.closed ? '닫힘' : ''}`))).toEqual([['4닫힘', '2', '2']]);
    expect(board.tables()[0]!.rows.map((r) => r.at(-1))).toEqual(own.found.parts.map((p) => (p === south ? '벽을 끊은 것: 기둥 0.4 × 2.8' : expect.not.stringContaining('끊은'))));
    expect(board.csv().filter((r) => r[0] === '벽을 끊은 것').map((r) => [r[1], ...r.slice(8, 13), r.at(-1)])).toEqual([[south.no, 2.6, 0, 0.4, 2.8, 1.12, '기둥']]);
    // 글이 들어가지 않는 좁은 것은 비고에만, 앞의 갈래와 겹친 데는 한 번만. 끝에서 멈춘 것은 끊은 것이 아니다
    const post = (x: number, w: number, more: Partial<ThermItem> = {}): ThermItem => ({ cls: 'COLUMN', storey: 0, ring: box(x, -100, w, 400), h: 2790, ...more });
    const thin = await siteOf([wall(box(0, 0, 5190, 190), '블록 190', '콘크리트 블록', { h: 2790 }), post(1000, 30), post(2000, 400, { h: 1000 }), post(2000, 400, { z: 1000, h: 1790 }), post(1900, 600, { cls: 'BEAM', z: 2300, h: 490 }), post(5000, 400)], SET);
    const sheet = boardOn(thin);
    expect(sheet.tables()[0]!.rows[0]!.at(-1)).toMatch(/벽을 끊은 것: 기둥 30 × 2790, 보 100 × 490 \(2\), 기둥 400 × 2790$/);
    const words = toEnd(sheet.lay(COURSE_PEN, { w: sheet.width(COURSE_PEN), h: Infinity }))![0]!.signs!.flatMap((s) => s.texts).filter((t) => /^(기둥|보)$/.test(t.text));
    expect(words.map((t) => `${t.text}${t.turn ? ' 세움' : ''}`)).toEqual(['기둥']);
  });

  it('켜가 적힌 블록 벽의 귀는 미장이 아니라 블록의 면까지다. 켜의 자리를 모르면 벽 전체의 두께이고 그렇다고 말한다(110차)', async () => {
    // 미장 20 · 블록 190 · 미장 20. 남쪽 벽은 서쪽 끝까지, 서쪽 벽은 남쪽 벽의 안쪽 면(230)부터 그렸다
    const house = (layers: ThermItem['layers']): ThermItem[] => [wall(box(0, 0, 4000, 230), '남', '', { layers: layers! }), wall(box(0, 230, 230, 3000), '서', '', { layers: layers! })];
    const plaster = [['미장', 20], ['콘크리트 블록', 190], ['미장', 20]] as const;
    /** 켜의 짝마다 첫 블록이 시작하는 자리(그린 벽의 끝에서 mm) */
    const starts = (f: CoursesFound): number[][] => ['남', '서'].map((name) => ((p) => [0, 1].map((k) => mm(p.blocks!.pieces.filter((x) => x.row === k)[0]!.box[0] + p.at[0])).sort((a, b) => a - b))(f.parts.find((p) => p.body.name === name)!));
    const [known, vague] = [await siteOf(house(plaster), SET), await siteOf(house([['미장', 20], ['콘크리트 블록', 190], ['단열재', 20]]), SET)];
    // 제 켜는 상대의 블록의 먼 면(20)부터, 넘겨준 켜는 가까운 면 + 줄눈(220)부터. 서쪽 벽은 그린 끝(230)에서 -210과 -10
    expect([starts(known.found), starts(vague.found)]).toEqual([[[20, 220], [-210, -10]], [[0, 240], [-230, 10]]]);
    expect([known, vague].map((x) => boardOn(x).notes().filter((t) => t.startsWith('켜의 자리를 알 수')))).toEqual([[], ['켜의 자리를 알 수 없어 벽 전체의 두께로 잰 블록 벽 2개']]);
    // 안쪽에 두꺼운 단열이 붙어 블록(12 ~ 152)에서 그린 면(376)까지가 두께의 반보다 먼 벽에 맞댄 벽: 단열을 지나 블록에서 만난다
    const types = [{ name: '남', layers: [['미장', 12], ['콘크리트 블록', 90], ['미장', 24]] }, { name: '서', layers: [['미장', 12], ['콘크리트 블록', 140], ['미장', 24], ['단열재', 200]] }] satisfies TypeRow[];
    const row = { storey: 0, high: 3000 };
    const lined = await siteIn(wallIfc({ storeys: [{ name: '1층', z: 0 }], types, walls: [{ ...row, p: [376, 0], long: 4000, thick: 126, type: 0, sense: 1 }, { ...row, p: [376, 0], turn: 90, long: 3000, thick: 376, type: 1, sense: -1 }] }), SET);
    expect(starts(lined.found)[0]).toEqual([12 - 376, 162 - 376]);
  });

  it('보드를 천장까지만 붙이면 면마다 그 면의 천장까지이고, 천장이 없는 면은 벽의 위까지다(110차)', async () => {
    const top = (x: number, y: number, z: number): ThermItem => ({ cls: 'COVERING', pt: 'CEILING', storey: 0, ring: box(x, y, 1800, 1500), z, h: 12, material: '석고' });
    const partition = wall(box(0, 0, 3600, 100), '건식 100', '석고보드', { h: 2700, layers: [['석고보드', 100]] });
    const set: CourseSet = { gap: 0.45, stud: 0.05, pw: 0.9, ph: 2.7, ceil: true, rise: 0.1 };
    // 앞(남)에는 2400과 2550, 뒤에는 2300이 반만: 나머지 1800은 0.6 m보다 넓게 비어 벽의 위까지
    const { found, o } = await siteOf([partition, top(0, -1500, 2400), top(1800, -1500, 2550), top(0, 100, 2300)], set);
    const [p] = found.parts;
    const tops = (side: number): number[] => p!.boards!.find((b) => b.side === side)!.laid.pieces.map((x) => mm(x.box[3]));
    // 뒷면은 이음을 반 장 옮긴다: 다섯 장 가운데 1800에 걸친 것은 ㄴ자
    expect([tops(0), tops(1), boardOn({ found, o }).tables()[0]!.rows[0]!.at(-1)]).toEqual([[2500, 2500, 2650, 2650], [2400, 2400, 2700, 2700, 2700], '앞면: 천장까지 2500 ~ 2650 · 뒷면: 천장까지 2400 (천장이 없는 데 있음)']);
    // 꼭 0.6 m 빈 데는 좁은 것이 아니다: 자리마다 끝자리의 반올림으로 0.59999…가 되어 이어지던 것이 있었다(114차 검토)
    const over = (x: number, long: number): ThermItem => ({ ...top(0, 0, 2400), ring: box(x, -1500, long, 1500) });
    const bare = async (gap: number): Promise<number> => {
      let n = 0;
      for (const a of [1036, 1236, 1536, 2236]) n += +String(boardOn(await siteOf([partition, over(-300, a + 300), over(a + gap, 3900 - a - gap)], set)).tables()[0]!.rows[0]!.at(-1)).split(' · ')[0]!.includes('천장이 없는 데');
      return n;
    };
    expect([await bare(599), await bare(600), await bare(601)]).toEqual([0, 4, 4]);
    expect([courseSetOf({ ...set, seek: true, least: 0.05 }), courseSetOf({ ceil: 1, seek: 'x', rise: -1 })]).toEqual([{ ...set, seek: true, least: 0.05 }, {}]);
  });

  it('위층에 적혔지만 아래층부터 선 벽은 아래 토막을 아래층의 것으로 센다', async () => {
    const { found } = await siteOf([wall(box(0, 0, 3990, 190), '블록 190', '콘크리트 블록', { storey: 1, z: -3000, h: 5990 }), wall(box(0, 4000, 3990, 190), '블록 190', '콘크리트 블록', { h: 190 })], SET);
    expect(told(found)).toEqual(['1 1층 블록 190 3990×190 온 10', '2 1층 블록 190 3990×3000 온 143 · 190×190 14', '3 2층 블록 190 3990×2990 온 143 · 190×190 14']);
  });

  it('그림에는 벽마다의 칸과 층의 평면이 있고, 용지보다 긴 벽은 나눠 이으며, 표에는 더 살 몫까지의 장수가 있다', () => {
    const board = boardOn(own);
    const [page] = toEnd(board.lay(COURSE_PEN, { w: board.width(COURSE_PEN), h: Infinity }))! as [PlanCut];
    const texts = page.signs!.flatMap((s) => s.texts).map((t) => t.text);
    expect(['1층', '2층', '벽 2', '벽마다의 나눔', '층마다의 장수', '자른 크기마다', '스터드의 길이마다', '러너의 길이', '더 살 몫 10 %까지'].filter((t) => !texts.some((x) => x === t || (t === '벽 2' && x.startsWith(t)) || (t.startsWith('더') && t.startsWith(x))))).toEqual([]);
    const narrow = toEnd(board.lay({ ...COURSE_PEN, size: 0.25 }, { w: 3.6, h: 6 }))!.flatMap((p) => p.signs!.flatMap((s) => s.texts)).map((t) => t.text);
    expect([narrow.some((t) => /^벽 \d+ \(이어서\)$/.test(t)), narrow.some((t) => /^왼쪽 끝에서 0 ~ /.test(t))]).toEqual([true, true]);
    const floors = board.tables().find((t) => t.mark === '층마다의 장수')!;
    for (const r of floors.rows) expect([Number(r[3]) + Number(r[5]), Math.ceil(Number(r[6]) * 1.1 - 1e-9)]).toEqual([Number(r[6]), Number(r[7])]);
  });

  it('엑셀에는 벽 · 층 · 자른 장 · 스터드가 시트마다 있고, 앞 판과는 같은 벽끼리 견주며, 값은 틀에 담긴다', async () => {
    const board = boardOn(own);
    const books = bookSheets(board.csv(), '벽 나눔도');
    expect(books.map((s) => `${s.name} ${s.rows.length - 1}`)).toEqual([`벽마다 ${own.found.parts.length}`, '층마다 3', `자른 장 ${board.counts.cut}`, '벽을 끊은 것 1', '스터드마다 9']);
    const was = await siteOf(HOUSE.map((x) => (x.type === '건식 100' ? { ...x, h: 1800 } : x)), {}, { turn: 25, unit: 'm', at: [90_000, 40_000, 7000] });
    const pairs = new Map(own.found.site.bodies.map((b, i) => [b.id, was.found.site.bodies[i]!.id]));
    const got = (await compareTable('courses', own.host, own.counted, { counted: was.counted, host: was.host, pairs, changed: { any: { now: new Set() } } } as unknown as Revision, own.o.index.lengthUnit, no))!;
    expect(got.changes.map((c) => c.what)).toEqual(['벽마다의 나눔']);
    expect(got.changes[0]!.how).toMatch(/^1층 · 벽 \d: 온 장 7 · 자른 장 3 · 스터드 9 → 온 장 7 · 자른 장 \d+ · 스터드 9$/);
    expect(formOf({ name: '가', plans: 'all', tables: ['courses'], ticks: [], courses: { ...SET, bond: 'third' } })!.courses).toEqual({ ...SET, bond: 'third' });
  });
});
