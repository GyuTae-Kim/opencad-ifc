/**
 * 층 평면과 단면을 종이에(75차 — sheet.ts · pdf.ts · pdftext.ts). 저장한 PDF를 따로 만든 읽개(pdfread.ts)로 다시 읽어, 벽의 표(mm)에서 손으로 셈한 종이의 길이와 같은 도면의 DXF에 견준다.
 * 창과 메뉴는 sheetdlg.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cutDxf, drawCut, floorsOf, planJob, sectionJob, type Drawing, type DxfJob } from '../../src/app/dxf';
import type { Inker } from '../../src/app/glyphink';
import { planCutZ } from '../../src/app/section';
import { JoineryBoard } from '../../src/app/joinerysheet';
import { pdfFile } from '../../src/app/pdf';
import { Type } from '../../src/app/pdftext';
import { drawnId, type PlanCut } from '../../src/app/plancut';
import { PAPERS, papersOf, scaleList, scales, scaleText, Sheet, type SheetAsk } from '../../src/app/sheet';
import { file, type Opts, type Part } from './house';
import { opened, type Opened } from './modelcheck';
import { cornersOf, isText, overlap, readPdf, type P2, type Pdf, type PdfPath, type PdfText } from './pdfread';

/** 8 × 6 m 집(두께 200): 남쪽 벽에 창 하나, 방 하나와 좁은 샤프트. 2층은 벽만 */
const room = (g: number, no: string, name: string, at: [number, number, number], size: [number, number, number]): Part => ({ g, name: no, cls: 'IFCSPACE', at, size, tail: `'${name}',.ELEMENT.,.INTERNAL.,$` });
const walls = (g: number, storey: 1 | 2): Part[] => [
  { g, storey, name: '남', size: [8000, 200, 3000], cuts: storey === 1 ? [{ g: g + 50, at: [1000, -100, 900], size: [1500, 400, 1500] }] : [] },
  { g: g + 1, storey, name: '북', at: [0, 5800, 0], size: [8000, 200, 3000] },
  { g: g + 2, storey, name: '서', at: [0, 200, 0], size: [200, 5600, 3000] },
  { g: g + 3, storey, name: '동', at: [7800, 200, 0], size: [200, 5600, 3000] },
];
const HOUSE: Part[] = [...walls(1, 1), ...walls(21, 2), room(7, '101', '거실 및 식당', [200, 200, 0], [6000, 5600, 2800]), room(8, 'PS-1', '샤프트', [6500, 1000, 0], [700, 700, 2800])];

/** 노드에는 캔버스가 없다: 한글마다 네모 하나를 그린다(너비 1.25) */
const boxes: Inker = { ink: (s) => ({ wide: 1.25 * s.length, lines: [[[0.1, 0], [1.1, 0], [1.1, 1], [0.1, 1], [0.1, 0]]] }) };
const isPath = (m: PdfPath | PdfText): m is PdfPath => !isText(m);
interface Made {
  o: Opened;
  job: DxfJob;
  d: Drawing;
  sheet: Sheet;
}
const ways = (o: Opened, job: DxfJob) => {
  const cls = (id: number): string => o.tree.className(o.tree.nodeOf(id));
  const ask = (ids: Uint32Array) => o.c.planSymbols(ids);
  return [o.b, (id: number) => cls(id) !== 'IfcSpace', cls, job.cut, () => true, job.symbols && ask, undefined, () => true, ask, undefined] as const;
};
const make = async (o: Opened, job: DxfJob, ink: Inker | null = boxes): Promise<Made> => {
  const d = (await drawCut(...ways(o, job), floorsOf(o.index.storeys, o.tree)))!;
  return { o, job, d, sheet: new Sheet(d, { file: '집.ifc', title: '층 평면 · 1층', date: '2026-12-25', unit: o.index.lengthUnit }, ink) };
};
const plan = (o: Opened, turn = 0): DxfJob => planJob(planCutZ(o.index.storeys[0]!, o.index.shift), '1층', o.index.shift, o.index.lengthUnit.toMetre, undefined, o.index.grids, turn);
const house = (opts: Opts = {}): Promise<Opened> => opened(file(HOUSE, opts));
const ask = (o: Partial<SheetAsk> = {}): SheetAsk => ({ paper: 'A3', way: '', scale: 0, sized: true, ...o });
const read = (m: Made, a: Partial<SheetAsk> = {}): Pdf => readPdf(m.sheet.pdf(m.sheet.place(ask(a))!));
/** 표제란의 글은 눈금 막대의 글로 끝난다 */
const art = (p: Pdf): Pdf['marks'] => p.marks.slice(p.marks.findIndex((m) => isText(m) && / = [\d.]+ (mm|in)$/.test(m.text)) + 1);
const words = (p: Pdf): PdfText[] => art(p).filter(isText);
/** 자른 벽의 선(굵은 것) */
const heavy = (p: Pdf): P2[][] => art(p).filter(isPath).filter((m) => !m.fill && Math.abs(m.width - 0.35) < 1e-6).map((m) => m.at[0]!);
const span = (l: readonly P2[], u: P2): number => {
  const at = l.map((q) => q[0] * u[0] + q[1] * u[1]);
  return Math.max(...at) - Math.min(...at);
};
/** 서로 겹치는 글의 짝과 용지의 테두리 밖으로 나간 글 */
const clash = (p: Pdf): string[] => {
  const list = words(p).map((t) => ({ t, b: cornersOf({ ...t, wide: t.wide * 0.95 }) }));
  return [
    ...list.flatMap(({ t, b }, i) => list.slice(0, i).filter((o) => overlap(b, o.b)).map((o) => `${t.text} · ${o.t.text}`)),
    ...list.filter(({ b }) => b.some(([x, y]) => x < 10 || y < 27 || x > p.w - 10 || y > p.h - 10)).map(({ t }) => `밖: ${t.text}`),
  ];
};

describe('종이에 놓은 층 평면', () => {
  let o: Opened;
  let m: Made;
  beforeAll(async () => void (m = await make((o = await house()), plan(o))));
  afterAll(() => o.c.dispose());

  it('종이의 길이가 벽의 길이 ÷ 축척이고, 글자와 선 굵기는 어느 축척에서도 같다', () => {
    const seen = [50, 100, 200].map((scale) => {
      const p = read(m, { scale });
      const all = heavy(p).flat();
      // 8,000 × 6,000 mm
      return [Math.abs(span(all, [1, 0]) - 8000 / scale) < 1e-3, Math.abs(span(all, [0, 1]) - 6000 / scale) < 1e-3, Math.max(...words(p).map((t) => t.h)).toFixed(2), Math.min(...words(p).map((t) => t.h)) > 1.1, [...new Set(art(p).filter(isPath).filter((x) => !x.fill).map((x) => x.width.toFixed(2)))].sort().join()];
    });
    expect(seen).toEqual(Array(3).fill([true, true, '2.50', true, '0.13,0.35']));
  });

  it('선과 해치가 같은 도면의 DXF와 수도 자리도 같다', async () => {
    const [scale, dxf] = [100, (await cutDxf(...ways(o, m.job), true, floorsOf(o.index.storeys, o.tree)))!];
    const p = read(m, { scale });
    expect([heavy(p).length, art(p).filter((x) => isPath(x) && x.fill && x.gray < 1).length]).toEqual([dxf.counts.lines, dxf.counts.fills]);
    // DXF의 닫힌 꺾은선마다 같은 자리에 하나(가운데끼리 맞춘다)
    const poly = [...dxf.text.matchAll(/LWPOLYLINE\r\n[^]*?\r\n {2}8\r\nIfcWall\r\n[^]*?(?=\r\n {2}0\r\n)/g)].map(([t]) => [...t.matchAll(/\r\n 10\r\n(\S+)\r\n 20\r\n(\S+)/g)].map((x): P2 => [Number(x[1]) / scale, Number(x[2]) / scale]));
    const low = (l: readonly P2[][], k: 0 | 1): number => Math.min(...l.flat().map((q) => q[k]));
    const move = [0, 1].map((k) => low(heavy(p), k as 0 | 1) - low(poly, k as 0 | 1));
    const key = (l: readonly P2[], by: readonly number[]): string => l.slice(0, 4).map((q) => q.map((v, k) => (v + by[k]!).toFixed(2)).join()).join(' ');
    expect(poly.map((l) => key(l, move)).sort()).toEqual(heavy(p).map((l) => key(l, [0, 0])).sort());
  });

  it('치수는 손셈의 값이고, 글이 서로 겹치거나 용지 밖으로 나가지 않는다', () => {
    const seen = [20, 50, 100, 200, 500].map((scale) => {
      const p = read(m, { paper: 'A1', scale });
      return [words(p).flatMap((t) => (/^\d{4}$/.test(t.text) ? [Number(t.text)] : [])).sort((a, b) => a - b).join(' '), clash(p)];
    });
    expect(seen).toEqual(Array(5).fill(['1000 1500 5500 6000 6000 8000 8000', []]));
  });

  it('좁은 방은 면적, 이름의 차례로 줄여 적고 뺀 방을 센다. DXF에는 전처럼 줄여 넣는다', async () => {
    const said = (scale: number): unknown[] => {
      const at = m.sheet.place(ask({ paper: 'A1', scale }))!;
      return [at.plan.rooms!.map((r) => r.lines.length), at.counts.brief ?? 0, at.counts.tight ?? 0];
    };
    // 샤프트는 종이에서 35 · 7 · 3.5 mm다: 1.6 mm로 줄여도 「샤프트」는 6.6 mm, 「PS-1」은 5.7 mm
    expect([20, 100, 200].map(said)).toEqual([[[3, 3], 0, 0], [[3, 2], 1, 0], [[3], 0, 1]]);
    const dxf = await cutDxf(...ways(o, m.job));
    expect([dxf!.counts.rooms, dxf!.counts.tight]).toEqual([2, undefined]);
  });

  it('들어가지 않으면 줄이지 않고, 들어가는 축척과 용지를 알린다', () => {
    const wanted = ask({ paper: 'A4', scale: 20 });
    expect(m.sheet.place(wanted)).toBeNull();
    const { smaller, larger } = m.sheet.other(wanted);
    expect([smaller!.scale, larger!.paper.name]).toEqual([50, 'A2']);
    // 용지에 맞춤은 흔한 축척 가운데 가장 큰 것이다: 그보다 큰 것은 들어가지 않는다
    const list = [10, 20, 30, 40, 50, 60, 100].filter((scale) => m.sheet.place(ask({ paper: 'A4', scale })));
    expect(list[0]).toBe(smaller!.scale);
    expect(m.sheet.place(ask({ paper: 'A4', way: 'tall' }))!.paper).toMatchObject({ w: 210, h: 297 });
  });

  it('표제란의 글은 뷰어에서 글로 찾아지고, 눈금 막대는 적힌 길이다. 글자를 그릴 수 없으면 번호로 적고 알린다', async () => {
    const p = read(m, { scale: 50 });
    const all = p.marks.filter(isText).map((t) => t.text);
    expect(all.slice(0, 13)).toEqual(['파일', '집.ifc', '도면', '층 평면 · 1층', '축척', '1:50', '용지', 'A3', '날짜', '2026-12-25', '치수 단위', 'mm', '2 m = 40 mm']);
    expect(p.title).toBe('집.ifc - 층 평면 · 1층');
    expect(words(p).map((t) => t.text)).toEqual(expect.arrayContaining(['거실 및 식당', '101']));
    const bar = p.marks.filter(isPath).find((x) => !x.fill && x.at[0]!.length === 5 && Math.abs(span(x.at[0]!, [0, 1]) - 1.4) < 1e-3)!;
    expect(span(bar.at[0]!, [1, 0])).toBeCloseTo(40, 3);
    expect(m.sheet.coded).toBe(false);
    const blind = await make(o, m.job, null);
    expect([read(blind).marks.filter(isText)[0]!.text, blind.sheet.coded]).toEqual(['<D30C><C77C>', true]);
  });
});

describe('다른 단위와 자리', () => {
  it('피트 파일과 돌려 놓은 측량 좌표의 집도 종이의 길이가 같다. 축척은 건축 스케일이고 눈금은 인치다', async () => {
    const out: unknown[] = [];
    for (const [opts, turn, scale] of [[{ unit: 'ft' }, 0, 48], [{ unit: 'm', move: [203_456_789, 451_234_567, 38_000], spin: 27.4 }, 27.4, 50], [{ unit: 'ft', move: [203_456_789, 451_234_567, 0], spin: 27.4 }, 0, 96]] as [Opts, number, number][]) {
      const o = await house(opts);
      const m = await make(o, plan(o, turn));
      const p = read(m, { scale });
      const a = ((27.4 * Math.PI) / 180) * (opts.spin && !turn ? 1 : 0);
      const all = heavy(p).flat();
      out.push([Math.abs(span(all, [Math.cos(a), Math.sin(a)]) - 8000 / scale) < 0.02, Math.abs(span(all, [-Math.sin(a), Math.cos(a)]) - 6000 / scale) < 0.02, clash(p), p.marks.filter(isText).find((t) => / in$| mm$/.test(t.text))!.text]);
      o.c.dispose();
    }
    expect(out).toEqual([[true, true, [], '5 ft = 1.25 in'], [true, true, [], '2 m = 40 mm'], [true, true, [], '10 ft = 1.25 in']]);
  });

  it('축척의 목록', () => {
    const first = (feet: boolean): number[] => { const it = scales(feet); return Array.from({ length: 22 }, () => it.next().value as number); };
    expect([first(false), first(true)]).toEqual([[1, 2, 3, 4, 5, 6, 10, 20, 30, 40, 50, 60, 100, 200, 300, 400, 500, 600, 1000, 2000, 3000, 4000], [1, 2, 4, 8, 12, 16, 24, 32, 48, 64, 96, 120, 128, 192, 240, 360, 480, 600, 720, 1200, 2400, 3600]]);
    expect([scaleList(false).at(-1), scaleList(true).at(-1), scaleText(100, false), scaleText(48, true), scaleText(240, true), scaleText(50, true)]).toEqual([6000, 7200, '1:100', `1:48 (1/4" = 1'-0")`, `1:240 (1" = 20')`, '1:50']);
    expect(PAPERS.every(([, w, h]) => w > h)).toBe(true);
  });
});

describe('격자와 단면', () => {
  it('촘촘한 축의 이름은 벌려 놓고 이은 선이 다른 이름을 지나지 않는다. 좁은 칸의 값도 읽을 수 있는 크기다', async () => {
    const xs = [100, 400, 800, 1000, 4500, 7900];
    const o = await house({ axes: xs.map((x, i) => [`X${i + 1}`, x, -1500, x, 7500]) });
    const m = await make(o, plan(o));
    const p = read(m, { paper: 'A2', scale: 100 });
    const names = words(p).filter((t) => /^X\d$/.test(t.text));
    // 위와 아래에서 왼쪽부터 차례대로
    const rows = [true, false].map((up) => names.filter((t) => t.at[1] > p.h / 2 === up).sort((a, b) => a.at[0] - b.at[0]).map((t) => t.text).join(' '));
    expect(rows).toEqual(Array(2).fill('X1 X2 X3 X4 X5 X6'));
    expect(clash(p)).toEqual([]);
    const leads = m.sheet.place(ask({ paper: 'A2', scale: 100 }))!.plan.grids![0]!.leads!;
    expect(leads).toHaveLength(12);
    const thin = art(p).filter(isPath).filter((x) => !x.fill && x.width < 0.14 && x.gray === 0 && x.at[0]!.length === 2).map((x) => x.at[0]!);
    // 선의 가운데와 끝이 어느 이름의 네모에도 들지 않는다
    const inside = ([x, y]: P2, t: PdfText): boolean => x > t.at[0] && x < t.at[0] + t.wide * 0.95 && y > t.at[1] && y < t.at[1] + t.h;
    expect(thin.flatMap(([a, b]) => [0, 0.25, 0.5, 0.75, 1].map((f): P2 => [a![0] + (b![0] - a![0]) * f, a![1] + (b![1] - a![1]) * f])).filter((q) => names.some((t) => inside(q, t)))).toEqual([]);
    const values = words(p).filter((t) => ['300', '400', '200'].includes(t.text));
    expect([values.length, values.every((t) => t.h > 1.59)]).toEqual([3, true]);
    // DXF에는 전처럼 이은 선이 없다
    expect(m.d.dress(true).plan.grids![0]!.leads).toBeUndefined();
    o.c.dispose();
  });

  it('세로 단면은 층 사이의 치수와 이름을 축척대로 놓는다', async () => {
    const o = await house();
    const job = sectionJob([{ normal: [1, 0, 0], offset: 5 - o.index.shift[0], axis: 'x' }], null, o.index.shift, o.index.lengthUnit.toMetre)!;
    const m = await make(o, job);
    const p = read(m, { scale: 50 });
    // 북쪽 벽과 남쪽 벽 두 층: 가로 6,000 · 세로 6,000
    expect([span(heavy(p).flat(), [1, 0]), span(heavy(p).flat(), [0, 1])].map((v) => v.toFixed(2))).toEqual(['120.00', '120.00']);
    expect([words(p).map((t) => t.text).filter((t) => /3000/.test(t)).length > 1, clash(p)]).toEqual([true, []]);
    expect([job.title, plan(o, 17.3).title]).toEqual([{ what: '단면 X', at: '5000' }, { what: '층 평면', storey: '1층', turn: '17.3' }]);
    o.c.dispose();
  });
});

it('겹친 파일에서 센 종류의 그림도 표에 그린다(87차)', () => {
  // 표에는 겹친 파일의 목록이 없고, 도형의 번호에만 파일의 차례가 있다. 900 × 2100인 문을 1:20으로: 45 × 105 mm
  const plan: PlanCut = { z: 0, axis: 1, at: 0, elements: [{ id: drawnId(1, 9), layer: 'IfcDoor', lines: [{ points: [0, -2100, 900, -2100, 900, 0, 0, 0], closed: true }] }], bounds: [0, -2100, 900, 0], signs: [] };
  const type = new Type(boxes);
  const sheet = new Sheet(JoineryBoard.drawing(plan, 1e-3), { file: '집.ifc', title: '창호표', date: '2026-12-25', unit: { name: 'mm', toMetre: 1e-3 } }, type, plan);
  const [paper] = papersOf({ paper: 'A4', way: 'wide' });
  const p = readPdf(pdfFile(sheet.page({ paper: paper!, scale: 20, plan }), '표', type.fonts));
  expect(art(p).filter(isPath).map((m) => [span(m.at[0]!, [1, 0]), span(m.at[0]!, [0, 1])].map((v) => Math.round(v * 100) / 100))).toEqual([[45, 105]]);
});
