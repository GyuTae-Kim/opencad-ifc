/**
 * 기둥 · 보 일람표와 평면의 번호(86차 — framegauge.ts · framesection.ts · frametypes.ts · framejobs.ts · framesheet.ts · framemarks.ts · src/ifc/model/frames.ts). IFC는 부재의 표(framehouse.ts, mm)에서 짓고 형상은 진짜 모델 워커가 읽는다. 답은 그 표에서 손으로 셈했다.
 * 화면에서 저장하는 길은 planmore.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { beyondSteps } from '../../src/app/beyond';
import { sheetPicks, type CutHost } from '../../src/app/cutjobs';
import { DrawFiles, type Draft } from '../../src/app/drawfiles';
import { framesText as marksSaid, planDxf } from '../../src/app/dxf';
import { framesText } from '../../src/app/framedlg';
import { framesIn, type FramesFound } from '../../src/app/framejobs';
import { sectionText } from '../../src/app/framesection';
import { FRAME_PEN, FrameBoard } from '../../src/app/framesheet';
import { planElements, toEnd } from '../../src/app/plancut';
import { Visibility } from '../../src/app/visibility';
import { frameIfc, type FrameOpts, type FrameRow } from './framehouse';
import { opened, type Opened } from './modelcheck';

const all: Opened[] = [];
afterAll(() => all.forEach((o) => o.c.dispose()));
const hostOf = (o: Opened, over?: DrawFiles): CutHost => ({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c, ...(over ? { over } : {}) });
async function find(house: Parameters<typeof frameIfc>[0], opts?: FrameOpts): Promise<{ o: Opened; found: FramesFound }> {
  const o = await opened(frameIfc(house, opts));
  all.push(o);
  return { o, found: (await framesIn(hostOf(o), () => false))! };
}
const mm = (m: number): string => String(Number((m * 1e3).toFixed(1)));
const ONE = [{ name: '1층', z: 0 }];

describe('형상에서 읽은 단면과 길이와 부피', () => {
  type Row = [name: string, row: Omit<FrameRow, 'storey' | 'p'>, section: string, long: number, volume: number, more?: string];
  const poly = (add: (t: string) => string, L: (v: number) => string, p: number[][]): string => add(`IFCEXTRUDEDAREASOLID(${add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${add(`IFCPOLYLINE((${[...p, p[0]!].map((q) => add(`IFCCARTESIANPOINT((${q.map(L)}))`))}))`)})`)},$,${add('IFCDIRECTION((0.,0.,1.))')},${L(200)})`);
  const rows: Row[] = [
    ['돌려 세운 기둥', { cut: ['rect', 600, 400], long: 3000, roll: 30 }, '400×600', 3000, 0.72],
    ['원기둥', { cut: ['round', 500], long: 3000 }, 'Ø500', 3000, Math.PI * 0.0625 * 3],
    ['원관 기둥', { cut: ['pipe', 200, 10], long: 3000 }, 'Ø200×10', 3000, Math.PI * (0.01 - 0.0081) * 3],
    // 그물로 적어 24각인 원기둥도 이름의 지름으로(87차)
    ['24각 원기둥', { cut: ['round', 400], long: 3000, how: 'mesh' }, 'Ø400', 3000, Math.PI * 0.04 * 3],
    // 어느 쪽이 길이인지 형상만으로는 알 수 없는 토막: 기둥은 서 있는 쪽
    ['짧은 기둥', { cut: ['rect', 800, 800], long: 400, how: 'mesh' }, '800×800', 400, 0.256],
    ['가늘어지는 기둥', { cut: ['rect', 600, 600], long: 3000, end: ['rect', 300, 300] }, '600×600', 3000, 0.63, '가장 작은 데 300×300'],
    ['부품으로 된 기둥', { cut: ['rect', 400, 400], long: 3000, parts: true }, '400×400', 3000, 0.48],
    ['공', { cut: ['rect', 1, 1], long: 1, raw: (add, L) => add(`IFCSPHERE(${add(`IFCAXIS2PLACEMENT3D(${add('IFCCARTESIANPOINT((0.,0.,0.))')},$,$)`)},${L(500)})`) }, '', NaN, NaN, '축과 단면을'],
    // 보는 폭과 높이가 바뀌면 다른 것이다
    ['누운 보', { beam: true, cut: ['rect', 600, 300], long: 6000 }, '600×300', 6000, 1.08],
    ['H형 보', { beam: true, cut: ['H', 400, 200, 8, 13], long: 8000, how: 'outline' }, 'H-400×200×8×13', 8000, 0.065536],
    ['누운 H형', { beam: true, cut: ['H', 400, 200, 8, 13], long: 8000, how: 'mesh', roll: 90 }, 'H-400×200×8×13', 8000, 0.065536],
    ['ㄷ형 보', { beam: true, cut: ['C', 200, 80, 8, 11], long: 5000 }, 'C-200×80×8×11', 5000, (0.2 * 0.008 + 2 * 0.072 * 0.011) * 5],
    ['ㄱ형 보', { beam: true, cut: ['L', 100, 75, 10], long: 5000, roll: 180 }, 'L-100×75×10', 5000, 0.00825],
    ['T형 보', { beam: true, cut: ['T', 500, 400, 200, 150], long: 5000 }, 'T-500×400×200×150', 5000, 0.65],
    ['네모관 보', { beam: true, cut: ['box', 250, 200, 10], long: 5000, how: 'outline' }, '□-250×200×10', 5000, 0.043],
    // 옆에서 본 꼴을 폭만큼 민 보: 민 쪽이 축이 아니다
    ['옆 꼴을 민 보', { beam: true, cut: ['rect', 200, 400], long: 6000, how: 'side' }, '200×400', 6000, 0.48],
    ['기운 보', { beam: true, cut: ['rect', 200, 400], long: 5000, d: [1, 0.3, 0.6] }, '200×400', 5000, 0.4],
    // 끝에서 폭 200에 200과 100만큼 비스듬히, 긴 쪽까지 4000
    ['끝을 비스듬히 자른 보', { beam: true, cut: ['rect', 200, 400], long: 4000, miter: [[1, 1], [-1, 0.5]] }, '200×400', 4000, 0.308, '비스듬히'],
    ['귀를 파낸 보', { beam: true, cut: ['rect', 200, 400], long: 4000, cope: [300, 100] }, '200×400', 4000, 0.314, '비스듬히'],
    ['개구부 난 보', { beam: true, cut: ['rect', 300, 600], long: 6000, holes: [[1500, 150], [3000, 150]] }, '300×600', 6000, 1.08 - 2 * 0.3 * 0.0225],
    // 3000을 가다가 26.6° 꺾인 두께 400의 띠: 가운데 선은 3000 + √(3000² + 1500²)
    ['꺾인 보', { beam: true, cut: ['rect', 1, 1], long: 1, raw: (add, L) => poly(add, L, ((t) => [[0, -200], [3000 + t, -200], [6000 + 400 / Math.sqrt(20), 1500 - 800 / Math.sqrt(20)], [6000 - 400 / Math.sqrt(20), 1500 + 800 / Math.sqrt(20)], [3000 - t, 200], [0, 200]])(200 * Math.tan(Math.atan(0.5) / 2))) }, '200×400', 3000 + Math.hypot(3000, 1500), 0.08 * (3 + Math.hypot(3, 1.5)), '굽거나'],
  ];
  it('단면의 꼴과 치수, 축을 따라 잰 길이, 부피가 손셈과 같다. 알 수 없는 것은 비운다. 돌린 집과 측량 좌표의 피트 파일도 같다', async () => {
    const frames = rows.map(([type, r], i): FrameRow => ({ ...r, type, storey: 0, p: [(i % 5) * 9000, Math.floor(i / 5) * 9000, 0] }));
    for (const opts of [{}, { unit: 'ft', turn: 17.3, at: [2e8, 5e8, 40_000] }] as FrameOpts[]) {
      const { o, found } = await find({ storeys: ONE, frames }, opts);
      const board = new FrameBoard(found, o.index.lengthUnit).csv();
      const seen = rows.map(([type, , , long, volume, more = '']) => {
        const { name, items: [i] } = found.survey.kinds.find((k) => k.type === type)!;
        const [L, V] = [i!.shape.long! * 1e3, i!.shape.volume];
        const note = String(board.find((r) => r[0] === '합계' && r[3] === type)!.at(-1));
        // 그물이 float32라 먼 자리에서는 0.1 mm까지다
        return [type, name ? sectionText(name, mm) : '', Number.isNaN(long) ? i!.shape.long === undefined : Math.abs(L - long) < 0.2, Number.isNaN(volume) || Math.abs(V - volume) < 1e-4 * volume, !note === !more && (!!opts.unit || note.includes(more))];
      });
      expect(seen).toEqual(rows.map(([type, , section]) => [type, section, true, true, true]));
    }
  });
});

describe('종류와 층마다의 물량', () => {
  const [C, B] = [{ cut: ['rect', 400, 600], material: 'C24', long: 3300 }, { beam: true, cut: ['rect', 300, 600], material: 'C24' }] as [Omit<FrameRow, 'storey' | 'p'>, Omit<FrameRow, 'storey' | 'p' | 'long'>];
  const H: Omit<FrameRow, 'storey' | 'p'> = { cut: ['H', 300, 300, 10, 15], material: 'SM355', type: 'SC', profile: 'H-300x300x10x15', long: 3300 };
  /** 6 × 5 m 한 칸. 기둥 넷(둘은 돌려 세움)과, 기둥의 가운데까지 그린 x 쪽 보 둘. 2층에는 형강 기둥 둘 */
  const HOUSE: FrameRow[] = [
    { ...C, storey: 0, p: [0, 0, 0], type: '기둥', said: { Length: 3300, NetVolume: 0.792, CrossSectionArea: 0.24 } },
    { ...C, storey: 0, p: [6000, 0, 0], type: '기둥', roll: 90, said: { Length: 3200, NetVolume: 0.7 } },
    { ...C, storey: 0, p: [0, 5000, 0], type: '기둥', said: { Length: 3300 } },
    { ...C, cut: ['rect', 400, 601], storey: 0, p: [6000, 5000, 0], type: '기둥' },
    { ...B, storey: 0, p: [0, 0, 2900], long: 6000, type: '보' },
    { ...B, storey: 0, p: [0, 5000, 2900], long: 6000, type: '보' },
    { ...H, storey: 1, p: [0, 0, 3300] },
    { ...H, storey: 1, p: [6000, 0, 3300] },
    { ...C, storey: 1, p: [0, 5000, 3300], type: '기둥' },
    // 형상이 없는 것과, 같은 자리에 두 번 적은 것
    { ...H, storey: 1, p: [3000, 0, 3300], bare: true },
    { ...H, storey: 1, p: [6000, 0, 3300] },
  ];
  let o: Opened;
  let found: FramesFound;
  let board: FrameBoard;
  beforeAll(async () => {
    ({ o, found } = await find({ storeys: [...ONE, { name: '2층', z: 3300 }], frames: HOUSE, members: 3 }));
    board = new FrameBoard(found, o.index.lengthUnit);
  });

  it('돌려 세운 기둥은 같은 종류이고 1 mm 다른 단면은 다른 종류다. 층마다의 줄과 합, 파일과 다른 수량, 겹친 부피를 적는다', () => {
    const rows = board.csv();
    const at = (name: string): number => rows[0]!.indexOf(name);
    expect(rows.slice(1).map((r) => ['구분', '번호', '단면', '층', '개수', '길이 (mm)', '부피 (m³)', '비고'].map((n) => r[at(n)]))).toEqual([
      ['층', 'C1', '400×601', '1층', 1, 3300, 0.79332, ''],
      ['합계', 'C1', '400×601', '', 1, 3300, 0.79332, ''],
      ['층', 'C2', '400×600', '1층', 3, 9900, 2.376, ''],
      ['층', 'C2', '400×600', '2층', 1, 3300, 0.792, ''],
      ['합계', 'C2', '400×600', '', 4, 13200, 3.168, '파일에 적힌 수량이 다른 것 1개: Length · NetVolume'],
      // 300 × 15 × 2 + 270 × 10 = 11,700 mm²
      ['층', 'C3', 'H-300×300×10×15', '2층', 2, 6600, 0.07722, ''],
      ['합계', 'C3', 'H-300×300×10×15', '', 2, 6600, 0.07722, ''],
      ['층', 'C4', '', '2층', 1, null, null, ''],
      ['합계', 'C4', '', '', 1, null, null, '형상이 없거나 닫혀 있지 않아 더하지 않은 것 1개'],
      ['층', 'B1', '300×600', '1층', 2, 12000, 2.16, ''],
      ['합계', 'B1', '300×600', '', 2, 12000, 2.16, ''],
    ]);
    // 기둥 속까지 그린 보의 끝: (200 + 300) × 300 × 600(기둥은 폭 400과 600), 뒤쪽은 200 둘. 기둥은 3300까지이고 보는 2600 ~ 3200이다
    expect([found.twins, Number(found.lap.toFixed(6)), found.members]).toEqual([1, Number(((0.2 + 0.3 + 0.2 + 0.2) * 0.3 * 0.6).toFixed(6)), 3]);
    expect(framesText(board.counts, found).map((t) => t.split('.')[0])).toEqual(['기둥과 보 1개는 파일에 적힌 수량이 형상과 다릅니다', '기둥과 보가 서로 겹친 데는 빼지 않았습니다', '기둥과 보 1개는 형상이 없거나 닫혀 있지 않아 개수에만 넣었습니다', '다른 기둥이나 보와 같은 자리에 적힌 것 1개는 세지 않았습니다', '그 밖의 부재(IfcMember) 3개는 넣지 않았습니다']);
  });

  it('칸에는 단면의 그림과 폭과 높이의 치수가 있고, 글은 서로 겹치지 않는다. DXF로도 적는다', () => {
    const [page] = toEnd(board.lay(FRAME_PEN, { w: board.width(FRAME_PEN), h: Infinity }))!;
    const size = page!.elements.map((e) => ((p) => [0, 1].map((k) => p.filter((_, i) => i % 2 === k)).map((l) => Math.round(Math.max(...l) - Math.min(...l))))(e.lines.flatMap((l) => l.points)));
    expect([size, page!.tags!.map((t) => t.texts.map((x) => x.text))]).toEqual([[[400, 601], [400, 600], [300, 300], [300, 600]], [['400', '601'], ['400', '600'], ['300', '300'], ['300', '600']]]);
    const texts = [...page!.signs!, ...page!.tags!].flatMap((s) => s.texts);
    expect(texts.map((t) => t.text)).toEqual(expect.arrayContaining(['C1', '단면 H-300×300×10×15', 'SM355', '13200', '3.168', '기둥 4종류 8개, 보 1종류 2개']));
    expect(texts.map((t) => t.text).join(' ')).toContain('파일의 단면 이름: H-300x300x10x15');
    expect(texts.filter((t, i) => texts.some((u, j) => j > i && !t.turn && !u.turn && Math.abs(t.x - u.x) < (t.width + u.width) / 2 - 1 && Math.abs(t.y - u.y) < (t.height + u.height) / 2 - 1)).map((t) => t.text)).toEqual([]);
    expect(['IfcColumn-IDEN', 'IfcBeam-DIMS'].map((l) => planDxf(page!, 1e-3).includes(l))).toEqual([true, true]);
  });

  it('평면에는 잘린 기둥과 점선으로 그린 보에 일람표와 같은 번호를 붙인다. 형상이 없는 것은 센다', async () => {
    const { picks } = sheetPicks(hostOf(o), { planned: null, narrow: false, turn: 0, grids: () => [] }, null, false);
    const look = async (i: number, on?: boolean) => (await picks[i]!.draw(false, () => false, false, false, false, on))!.dress(true);
    const [plain, off, one, two] = [await look(0), await look(0, false), await look(0, true), await look(1, true)];
    expect([JSON.stringify(off.plan) === JSON.stringify(plain.plan), plain.plan.signs, plain.counts.frames]).toEqual([true, undefined, undefined]);
    /** 번호마다 가장 가까운 기둥이나 보(축의 가운데) */
    const at = (p: typeof one.plan): string[] => p.signs!.flatMap((s) => s.texts.map((t) => `${t.text} ${s.layer} ${s.layer === 'IfcBeam' ? (t.y < 2500 ? 0 : 5000) : `${t.x < 3000 ? 0 : 6000},${t.y < 2500 ? 0 : 5000}`}`)).sort();
    expect([at(one.plan), one.counts.frames]).toEqual([['B1 IfcBeam 0', 'B1 IfcBeam 5000', 'C1 IfcColumn 6000,5000', 'C2 IfcColumn 0,0', 'C2 IfcColumn 0,5000', 'C2 IfcColumn 6000,0'], { said: 6, tight: 0, unseen: 0 }]);
    // 두 번 적은 것은 하나만 붙인다
    expect([at(two.plan), two.counts.frames]).toEqual([['C2 IfcColumn 0,5000', 'C3 IfcColumn 0,0', 'C3 IfcColumn 6000,0'], { said: 3, tight: 0, unseen: 1 }]);
    expect(marksSaid(two.counts.frames!).map(([, t]) => t.split('.')[0])).toEqual(['기둥과 보 3개에 기둥·보 일람표와 같은 번호를 붙였습니다', '이 층의 기둥과 보 1개는 도면에 그려지지 않아 번호를 붙이지 않았습니다']);
  });

  it('부품으로 이룬 보도 위쪽에 파선으로 그리고 번호를 붙인다. 한 덩어리로 적은 같은 보와 차지하는 자리가 같다(87차)', async () => {
    const beam: FrameRow = { ...B, storey: 0, p: [0, 0, 2900], long: 6000, type: '보' };
    const a = await find({ storeys: ONE, frames: [{ ...C, storey: 0, p: [0, 9000, 0], type: '기둥' }, beam, { ...beam, p: [0, 4000, 2900], parts: true }] });
    const { picks } = sheetPicks(hostOf(a.o), { planned: null, narrow: false, turn: 0, grids: () => [] }, null, false);
    const { plan, counts } = (await picks[0]!.draw(false, () => false, false, false, false, true))!.dress(true);
    const box = (part: boolean): number[] => {
      const p = plan.overhead!.filter((e) => (e.layer === 'IfcMember') === part).flatMap((e) => e.lines.flatMap((l) => l.points));
      return [0, 1].flatMap((k) => ((l) => [Math.min(...l), Math.max(...l)])(p.filter((_, i) => i % 2 === k))).map(Math.round);
    };
    expect([box(false), box(true)]).toEqual([[0, 6000, -150, 150], [0, 6000, 3850, 4150]]);
    expect([plan.signs!.flatMap((e) => e.texts.map((t) => t.text)).sort(), counts.frames]).toEqual([['B1', 'B1', 'C1'], { said: 3, tight: 0, unseen: 0 }]);
  });

  it('종류마다 하나인 짧은 Reference가 있으면 그것이 번호다. 기둥과 보를 따로 본다. 겹친 파일의 같은 기둥은 하나만 센다', async () => {
    const frames: FrameRow[] = [{ ...C, storey: 0, p: [0, 0, 0], type: '기둥', reference: 'C-10' }, { ...H, storey: 0, p: [6000, 0, 0], reference: 'C-2' }, { ...B, storey: 0, p: [0, 0, 2900], long: 6000, type: '보', reference: 'B1' }, { ...B, cut: ['rect', 200, 400], storey: 0, p: [0, 5000, 2900], long: 6000, type: '보' }];
    const a = await find({ storeys: ONE, frames });
    expect([a.found.survey.tagged, a.found.survey.kinds.map((k) => k.mark)]).toEqual([[true, false], ['C-2', 'C-10', 'B2', 'B3']]);
    // 같은 자리에 겹친 파일: 기둥 하나가 같고 하나는 새것이다
    const b = await opened(frameIfc({ storeys: ONE, frames: [frames[0]!, { ...frames[0]!, p: [0, 9000, 0] }] }));
    all.push(b);
    const at = { c: 1, s: 0, at: [0, 0, 0] } as unknown as Draft['at'];
    const draft = { name: '구조.ifc', tree: b.tree, client: b.c, index: b.index, raw: { meshes: [], boxes: new Map() }, at, rise: 0, meshes: [], parts: new Map(), rooms: false, grids: false, gone: () => false } as Draft;
    const both = (await framesIn(hostOf(a.o, new DrawFiles(a.o.index, { files: [draft], far: [], storey: null, xray: false })), () => false))!;
    expect([both.twins, both.survey.kinds.map((k) => [k.mark, k.items.length, k.items.at(-1)!.floor!.name])]).toEqual([1, [['C-2', 1, '1층'], ['C-10', 2, '1층'], ['B2', 1, '1층'], ['B3', 1, '1층']]]);
  });
});

it('귀가 둥근 각관은 위 · 아래 · 앞 · 뒤 어디에서 보아도 두 옆선이 보인다: 평면에서 위쪽의 보가 사라지지 않는다', async () => {
  const { o } = await find({ storeys: ONE, frames: [{ storey: 0, beam: true, p: [0, 0, 3000], long: 6000, cut: ['box', 250, 200, 9] }] });
  const elements = planElements(o.b.products, o.b.meshes, () => true, () => 'IfcBeam');
  /** 보의 길이를 다 가는 선의 자리(mm) */
  const sides = (axis: 1 | 2, side: 1 | -1): number[] => toEnd(beyondSteps(elements, { axis, side, z: (axis === 2 ? 3 : 0) + side * 5, shift: [0, 0, 0], toMetre: 1e-3 })).beyond.flatMap((e) => e.lines.flatMap(({ points: p, closed }) => p.flatMap((v, i) => (i % 2 && (closed || i + 2 < p.length) && Math.abs(p[(i + 1) % p.length]! - p[i - 1]!) > 5999 ? [Math.round(v)] : [])))).sort((a, b) => a - b);
  expect([sides(2, 1), sides(2, -1), sides(1, 1), sides(1, -1)]).toEqual([[-100, 100], [-100, 100], [2875, 3125], [2875, 3125]]);
});
