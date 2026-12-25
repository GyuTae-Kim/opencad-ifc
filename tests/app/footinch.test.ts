/**
 * 피트 파일의 치수를 피트-인치와 분수로(76차 — footinch.ts). 답은 인치의 분수와 mm에서 손으로 셈했다.
 * 도면에 놓인 것은 walldims.test.ts · levelmarks.test.ts · plandxf.test.ts · sheet.test.ts
 */
import { describe, expect, it } from 'vitest';
import { isRough, sayAt, sayer } from '../../src/app/footinch';

const FT = 0.3048;
const inch = (n: number): number => n / 12;
const mm = (n: number): number => n / 304.8;
const wrong = <T>(list: readonly (readonly [T, string])[], say: (v: T) => string): string[] => list.flatMap(([v, want]) => (say(v) === want ? [] : [`${say(v)} ≠ ${want}`]));

describe('피트-인치로 적은 치수', () => {
  it('떨어지는 값은 분수까지 그대로, 0인치도 적고, 1피트보다 짧으면 인치만 적는다', () => {
    const list = [
      [14 + inch(7 + 5 / 8), `14'-7 5/8"`], [14, `14'-0"`], [inch(12), `1'-0"`], [14 + inch(5 / 8), `14'-0 5/8"`], [100 + inch(0.5), `100'-0 1/2"`],
      [inch(7 + 5 / 8), `7 5/8"`], [inch(4), `4"`], [inch(23 / 32), `23/32"`], [inch(11.999), `1'-0"`],
    ] as const;
    expect(wrong(list, (v) => sayer(FT, 4)([v])[0]!)).toEqual([]);
  });

  it('1/32인치로 떨어지지 않으면 가장 가까운 값 앞에 ~를 붙인다. 0.1 mm 안의 차이는 떨어지는 것으로 본다', () => {
    // 3000 mm = 9′ 10.110″(1/8 = .125), 200 mm = 7.8740″(7/8에서 0.025 mm), 4460 mm = 14′ 7.5906″(19/32에서 0.08 mm), 1/64″는 0.4 mm 벗어난다
    const list = [[mm(3000), `~9'-10 1/8"`], [mm(200), `7 7/8"`], [mm(4460), `14'-7 19/32"`], [inch(5 + 1 / 64), `~5 1/32"`], [inch(11.99), `~1'-0"`]] as const;
    expect(wrong(list, (v) => sayer(FT, 4)([v])[0]!)).toEqual([]);
    expect([`~9'-10 1/8"`, `2층 ~+9'-10 1/8"`, `9'-10"`, '~3000', '~실'].map(isRough)).toEqual([true, true, false, false, false]);
  });

  it('한 줄의 값은 ~ 없이 적은 것끼리 더해 전체와 어긋나지 않는다', () => {
    const say = sayer(FT, 4);
    // 4460 mm 하나는 0.08 mm 벗어날 뿐이지만 여덟이면 0.63 mm라, 더하면 117′-0 3/4″이고 전체는 117′-0 23/32″다
    expect([say(Array<number>(8).fill(mm(4460))), say([mm(35680)])]).toEqual([Array(8).fill(`~14'-7 19/32"`), [`~117'-0 23/32"`]]);
    // 많이 벗어난 것에만 붙는다: 떨어지는 칸은 그대로
    expect(say([10, ...Array<number>(6).fill(mm(4460)), inch(3.5)])).toEqual([`10'-0"`, ...Array<string>(6).fill(`~14'-7 19/32"`), `3 1/2"`]);
  });

  it('층의 높이는 부호와 피트부터 적는다. 자리가 거친 층은 눈금도 거칠다', () => {
    const list = [[0, `±0'-0"`], [10, `+10'-0"`], [-3.5, `-3'-6"`], [0.5, `+0'-6"`], [-0.25, `-0'-3"`], [mm(3000), `~+9'-10 1/8"`]] as const;
    expect(wrong(list, (v) => sayAt(v, FT, 4, true))).toEqual([]);
    // 0.5 mm까지만 믿을 수 있으면 1/8인치
    expect(sayer(FT, 4, 5e-4)([inch(7 + 5 / 8), inch(7 + 5 / 16)])).toEqual([`7 5/8"`, `~7 3/8"`]);
  });

  it('미국 측량 피트도 같고, 인치와 미터법 파일은 전처럼 그 단위의 소수다', () => {
    const seen = [sayer(1200 / 3937, 4)([14 + inch(7 + 5 / 8)]), sayer(0.0254, 3)([175.625, 4]), sayer(0.001, 1)([4460.04]), sayer(1, 4)([14.63255]), sayer(0.9144, 4)([2.5])];
    expect(seen).toEqual([[`14'-7 5/8"`], ['175.625', '4'], ['4460'], ['14.6326'], ['2.5']]);
    expect([sayAt(0, 0.001, 1, true), sayAt(3000, 0.001, 1, true), sayAt(-3.5, 1, 3), sayAt(16.4041, 0.0254, 3)]).toEqual(['±0', '+3000', '-3.5', '16.404']);
  });
});
