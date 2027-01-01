/** 표의 맞춤 축척(124차 — joinerydlg.ts placeBoard · joinerysheet.ts layCells): 화면 언어와 상관없이 같은 축척이고, 높은 그림과 긴 표는 한 줄에 놓지 못하면 다음 줄로 넘긴다 */
import { afterEach, expect, it } from 'vitest';
import { registerCatalog } from '../../site/i18n-core.mjs';
import { DIM } from '../../src/app/chains';
import { inKorean, placeBoard } from '../../src/app/joinerydlg';
import { layCells, type Cell, type Room } from '../../src/app/joinerysheet';
import { Type } from '../../src/app/pdftext';
import type { PlanCut } from '../../src/app/plancut';
import type { Lettering } from '../../src/app/roomtext';
import { screenLanguage, setScreenLanguage, uiText } from '../../src/app/screen';

afterEach(() => setScreenLanguage('ko'));
const put = (sheet: PlanCut, x: number, top: number, _base: number, _floor: number, low: number): void => void sheet.signs!.push({ id: 1, layer: 'A', lines: [{ points: [x, low, x, top], closed: false }], texts: [] });
const cell = (key: string, w: number, head: number, tall: number, foot: number): Cell => ({ key, w, head, tall, foot, drop: 0, marked: false, put });
/** 글의 너비가 언어마다 다른 표와, 모형의 크기 그대로인 평면(6 × 5 m) */
const board = {
  *lay(pen: Lettering, room: Room): Generator<undefined, PlanCut[] | null> {
    yield;
    const t = DIM * pen.size;
    return layCells([cell('표', pen.wide(uiText('벽')) * 30 * t, 2 * t, 0, 30 * t), cell('평면', 6, 2 * t, 5, 0)], null, 1, pen, room);
  },
};
const pen = { ink: (s: string) => ({ wide: s.length, lines: [[[0, 0], [1, 0], [1, 1], [0, 0]]] }) } as never;
const place = (code: string): [number, number] => {
  setScreenLanguage(code);
  const steps = placeBoard(board as never, new Type(pen), { paper: 'A4', way: 'wide', scale: 0 }, false, [20, 200, 100]);
  for (let s = steps.next(); ; s = steps.next()) {
    // 셈이 쉬는 동안 화면의 말은 그대로다
    expect(screenLanguage()).toBe(code);
    if (s.done) return [s.value!.scale, s.value!.pages.length];
  }
};

it('영어 표가 넓어도 평면의 축척은 한국어와 같고, 표가 한 장에 들지 않으면 쪽을 넘긴다', () => {
  registerCatalog('en', { 벽: 'Wall' });
  // 앞에서는 영어만 1:100 한 장이었다
  expect([place('ko'), place('en')]).toEqual([[60, 1], [60, 2]]);
});
it('걸음이 던져도 화면의 말을 되돌린다', () => {
  setScreenLanguage('en');
  const steps = inKorean((function* (): Generator<undefined, void> { yield; throw new Error(screenLanguage()); })());
  steps.next();
  expect(() => steps.next()).toThrow('ko');
  expect(screenLanguage()).toBe('en');
});
it('저마다는 들어가지만 한 줄에 놓으면 용지보다 높은 칸은 다음 줄이나 다음 쪽으로 넘긴다. 혼자서도 넘는 칸이면 놓지 못한다', () => {
  const one = { size: 1, wide: (s: string) => s.length } as Lettering;
  const keys = (cells: Cell[]): string[][] | undefined => layCells(cells, null, 1, one, { w: 10, h: 10 })?.map((p) => p.cells!.map((c) => c.key));
  // 그림 8과 글 6을 한 줄에 놓으면 15다
  expect(keys([cell('그림', 4, 1, 8, 0), cell('표', 4, 1, 0, 6)])).toEqual([['그림'], ['표']]);
  expect(keys([cell('그림', 4, 1, 3, 0), cell('표', 4, 1, 0, 4)])).toEqual([['그림', '표']]);
  expect(keys([cell('그림', 4, 1, 12, 0)])).toBeUndefined();
});
