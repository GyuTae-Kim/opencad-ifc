/**
 * 배치(Layout)가 든 DXF(87차 — dxfset.ts): 손으로 적은 도면을 목록 · 층 평면 둘 · 단면 · 표로 묶어, 같은 쪽의 PDF(pdfread.ts)와 배치(layoutread.ts — 짜임이 어긋나면 던진다)를 견준다.
 * 진짜 모델에서 묶는 길은 drawset.test.ts, 창과 메뉴는 planmore.test.ts
 */
import { describe, expect, it } from 'vitest';
import { DxfBook, mediaOf, seatsOf, type Cell, type SetPage } from '../../src/app/dxfset';
import type { Inker } from '../../src/app/glyphink';
import { JoineryBoard } from '../../src/app/joinerysheet';
import { pdfFile } from '../../src/app/pdf';
import { Type } from '../../src/app/pdftext';
import { drawnId, type PlanCut } from '../../src/app/plancut';
import { PAPERS, papersOf, Sheet } from '../../src/app/sheet';
import { readLayouts, unlike } from './layoutread';
import { readPdf } from './pdfread';

const boxes: Inker = { ink: (s) => ({ wide: 1.25 * s.length, lines: [[[0.1, 0], [1.1, 0], [1.1, 1], [0.1, 1], [0.1, 0]]] }) };
const type = new Type(boxes);
const [A3] = papersOf({ paper: 'A3', way: 'wide' }) as [ReturnType<typeof papersOf>[number]];
const line = (...points: number[]) => ({ points, closed: false });
const ring = (x: number, y: number, w: number, h: number): number[] => [x, y, x + w, y, x + w, y + h, x, y + h];
const say = (text: string, x: number, y: number, more: object = {}) => ({ text, x, y, height: 250, width: 250 * type.wide(text), ...more });
/** 벽 하나와 문 하나, 격자 축 하나(이름을 민 지시선까지), 치수와 방 글자. at은 모형의 자리(mm) */
const plan = ([x, y]: [number, number], over = false): PlanCut => ({
  z: 1200,
  axis: 2,
  at: 0,
  elements: [{ id: 1, layer: 'IfcWall', lines: [{ points: ring(x, y, 8000, 200), closed: true }] }, ...(over ? [{ id: drawnId(1, 5), layer: 'IfcColumn', lines: [{ points: ring(x + 3000, y + 2000, 400, 400), closed: true }] }] : [])],
  fills: [{ id: 1, layer: 'IfcWall', mat: '콘크리트', regions: [[ring(x, y, 8000, 200)]] }, ...(over ? [{ id: drawnId(1, 5), layer: 'IfcColumn', regions: [[ring(x + 3000, y + 2000, 400, 400)]] }] : [])],
  beyond: [{ id: 2, layer: 'IfcSlab', lines: [line(x, y + 3000, x + 8000, y + 3000)] }],
  overhead: [{ id: 3, layer: 'IfcBeam', lines: [line(x, y + 1500, x + 8000, y + 1500)] }],
  swings: [{ id: 4, layer: 'IfcDoor', leaves: [{ hinge: [x + 1000, y + 200], tip: [x + 1000, y + 1100], radius: 900, from: 0, to: 90 }] }],
  grids: [{ id: 6, layer: 'IfcGrid', lines: [line(x + 4000, y - 500, x + 4000, y + 4000)], leads: [line(x + 4000, y - 500, x + 4300, y - 900)], tags: [say('A', x + 4300, y - 1100)] }],
  dims: { layer: 'IfcWall', lines: [line(x, y - 1500, x + 8000, y - 1500)], texts: [say('8000', x + 4000, y - 1350)] },
  rooms: [{ id: 7, layer: 'IfcSpace', lines: [say('거실 100% ^ 가', x + 6000, y + 2200, { turn: 30 }), say('왼쪽', x + 1000, y + 2600, { left: true })] }],
  signs: [],
  bounds: [x, y - 1600, x + 8000, y + 4000],
  ...(over ? { files: ['구조, 1.ifc'] } : {}),
}) as unknown as PlanCut;
const unit = { name: 'mm', toMetre: 1e-3 };
const table: PlanCut = { z: 0, axis: 1, at: 0, elements: [{ id: drawnId(1, 9), layer: 'IfcDoor', lines: [{ points: ring(0, -2100, 900, 2100), closed: true }] }], bounds: [0, -2100, 900, 0], swings: [], tags: [], signs: [{ id: 9, layer: 'IfcDoor', lines: [], texts: [say('D1', 1200, -300, { left: true })] }] };
const empty: PlanCut = { z: 0, axis: 1, at: 0, elements: [], bounds: [0, 0, 0, 0], signs: [] };
const far: [number, number] = [2e8, 5e8];
/** 쪽들: 이름, 도면, 줄, 축척 */
const leaves: [string, PlanCut, 0 | 1 | 2, number][] = [['A-101 1층', plan(far, true), 0, 50], ['A-102 2층 <가/나>', plan(far), 0, 50], [`A-301 ${'아주 긴 단면의 이름 '.repeat(6)}`, plan([0, 0]), 1, 50], ['A-601 창호표', table, 2, 20], ['A-601 창호표', table, 2, 20]];
const pages = leaves.map(([name, p, row, scale], i): SetPage & { row: 0 | 1 | 2 } => {
  const b = p.bounds!;
  const info = { file: '집.ifc', title: name, date: '2026-12-25', unit, no: name.slice(0, 5), ...(i ? {} : { north: [0.3, 1] as const }) };
  return { row, sheet: new Sheet(JoineryBoard.drawing(p, 1e-3), info, type, p), at: { paper: A3, scale, plan: p }, among: { tones: ['콘크리트'], rows: 1, middle: [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], leaf: [i + 2, 6] }, name, part: name === leaves[i - 1]?.[0] ? 1 : 0 };
});
const list: SetPage = { ...pages[0]!, sheet: new Sheet(JoineryBoard.drawing(empty, 1e-3), { file: '집.ifc', title: '도면 목록', date: '2026-12-25', unit, no: 'A-001', table: true }, type, empty), at: { paper: A3, scale: 100, plan: empty }, name: 'A-001 도면 목록', part: 0, list: (page) => (page.line([20, 100], [200, 100]), type.draw(page, '번호', [22, 102], 2.5), []) };
const cells = pages.map(({ row, among, at }): Cell => ({ row, middle: among.middle, paper: at.paper, scale: at.scale }));
const written = async (): Promise<ReturnType<typeof readLayouts>> => {
  const book = new DxfBook(1e-3, ['콘크리트'], 50, cells);
  for (const p of [list, ...pages]) book.add(p);
  return readLayouts(await book.file().text());
};

describe('도면 묶음의 배치', () => {
  it('쪽마다 배치 하나이고, 뷰포트로 본 모형의 선과 호와 채움과 글이 PDF의 같은 쪽과 같은 자리에 있다', async () => {
    const { layouts, layers, header, all } = await written();
    expect(layouts.map((l) => l.name)).toEqual(['A-001 도면 목록', 'A-101 1층', 'A-102 2층 _가_나_', expect.stringMatching(/^A-301 (아주 긴 단면의 이름 )+.*\.\.\.$/), 'A-601 창호표', 'A-601 창호표 (2)']);
    const seen = [list, ...pages].map(({ sheet, at, among, list: draw }, i) => {
      const page = sheet.page(at, among);
      draw?.(page);
      return unlike(readPdf(pdfFile(page, '쪽', type.fonts)), layouts[i]!, (t) => type.wide(t));
    });
    expect(seen.map((s) => s.bad)).toEqual(seen.map(() => []));
    expect([seen[1]!.count['호'], seen[1]!.count['겹친 파일의 채움(뺌)'], seen[3]!.count['채움의 고리']! > 1]).toEqual([1, 2, true]);
    // 모형의 도형은 저마다 한 배치에만 보인다
    expect(layouts.reduce((n, l) => n + l.model.length, 0)).toBe(all.length);
    // 뷰포트: 1:50이면 종이 1 mm가 모형 50 mm. 테두리는 인쇄하지 않는 도면층, 축척은 잠근다
    expect(layouts.map((l) => l.view && [Math.round(l.view.per * 1e6) / 1e6, l.view.locked, l.view.layer])).toEqual([undefined, ...[50, 50, 50, 20, 20].map((n) => [n, true, 'A-ANNO-NPLT'])]);
    const code = (name: string, c: number): string[] => layers.get(name)!.codes.filter(([k]) => k === c).map(([, v]) => v);
    expect([code('A-ANNO-NPLT', 290), code('A-ANNO-TTLB', 290)]).toEqual([['0'], []]);
    // 파선은 종이에서 1:100과 같게(12.7 × 10 mm ÷ 50 = 2.54 mm). 배치마다 다시 맞추지 않는다
    expect([header.get('$LTSCALE'), header.get('$PSLTSCALE')]).toEqual(['10.0', '0']);
  });

  it('도면층과 색은 따로 저장한 것과 같다. 표의 도형에는 겹친 파일의 이름이 붙지 않고, 재질의 견본은 그 해치의 색이다', async () => {
    const { layers, layouts } = await written();
    const color = (name: string): string => layers.get(name)!.codes.find(([c]) => c === 62)![1];
    const pattern = [...layers.keys()].find((n) => n.startsWith('IfcWall-PATT-'))!;
    expect([...layers.keys()].filter((n) => /Column|Door/.test(n))).toEqual(['IfcDoor', 'IfcDoor-IDEN', 'IfcDoor-SWNG', '\\U+AD6C\\U+C870_ 1$0$IfcColumn', '\\U+AD6C\\U+C870_ 1$0$IfcColumn-PATT']);
    expect([color('IfcDoor'), color('\\U+AD6C\\U+C870_ 1$0$IfcColumn')]).toEqual(['3', '20']);
    expect(layouts[3]!.own.filter((s) => s.fill && s.color !== undefined).map((s) => String(s.color))).toEqual([color(pattern)]);
  });
});

describe('모형 공간에 놓는 자리', () => {
  const box = (c: Cell, [dx, dy]: readonly [number, number], k: number): number[] => {
    const [{ w, h }, mm] = [Sheet.area(c.paper, 0), Sheet.unit(k, c.scale)];
    return [c.middle[0] + dx - w / 2 / mm, c.middle[1] + dy - h / 2 / mm, c.middle[0] + dx + w / 2 / mm, c.middle[1] + dy + h / 2 / mm];
  };
  it('첫 층은 제자리이고, 옮긴 거리는 10 m(피트 파일은 30 ft)의 배수다. 한 건물의 층은 같은 거리씩, 같은 줄은 위아래로 같은 거리이고, 어느 둘도 겹치지 않는다', () => {
    for (const [k, step] of [[1e-3, 10_000], [1, 10], [0.3048, 30], [0.0254, 360]] as const) {
      const at = (x: number, y: number): [number, number] => [x / k, y / k];
      const sheet = (row: 0 | 1 | 2, middle: [number, number], scale = 100, paper = A3): Cell => ({ row, middle, paper, scale });
      // 층 셋과 멀리 떨어진 동의 층, 단면과 입면도, 표 둘
      const list = [...[0, 1, 2].map(() => sheet(0, at(2e5, 5e5))), sheet(0, at(2.01e5, 4.99e5)), sheet(1, at(2e5, 6)), sheet(1, at(-5e5, 4)), sheet(2, at(0.4, -0.2), 20), sheet(2, at(0.4, -0.2), 50, papersOf({ paper: 'A4', way: 'tall' })[0])];
      const moved = seatsOf(list, k);
      expect(moved[0]).toEqual([0, 0]);
      expect(moved.flat().filter((v) => Math.abs(v / step - Math.round(v / step)) > 1e-6)).toEqual([]);
      expect([moved[2]![0] - 2 * moved[1]![0], moved[4]![1] - moved[5]![1], moved[6]![1] - moved[7]![1]].map((v) => Math.abs(v) < 1e-6 * step)).toEqual([true, true, true]);
      const boxes = list.map((c, i) => box(c, moved[i]!, k));
      expect(boxes.flatMap((a, i) => boxes.slice(0, i).filter((b) => a[0]! < b[2]! && b[0]! < a[2]! && a[1]! < b[3]! && b[1]! < a[3]!))).toEqual([]);
    }
    // 층 평면이 없으면 단면이 제자리다
    expect(seatsOf([{ row: 1, middle: [5, 5], paper: A3, scale: 100 }], 1)).toEqual([[0, 0]]);
  });
  it('용지의 이름은 놓은 방향의 크기다', () => {
    const names = PAPERS.map(([paper]) => mediaOf(papersOf({ paper, way: 'wide' })[0]!));
    expect([names[1], names[5], names[6], mediaOf(papersOf({ paper: 'A4', way: 'tall' })[0]!)]).toEqual(['ISO_full_bleed_A3_(420.00_x_297.00_MM)', 'ANSI_full_bleed_A_(11.00_x_8.50_Inches)', 'ANSI_full_bleed_B_(17.00_x_11.00_Inches)', 'ISO_full_bleed_A4_(210.00_x_297.00_MM)']);
  });
});
