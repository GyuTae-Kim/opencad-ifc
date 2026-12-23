/**
 * 구멍 요청의 속성에 적힌 크기와 형상을 견주기(50차 — asksize.ts, ifc/model/ties.ts): 세 판의 세트와 이름, 단위, 폭과 높이가 뒤바뀐 것, 둥근 요청, 깊이, 바닥과 돌아간 요청.
 */
import { describe, expect, it, vi } from 'vitest';
import { named } from '../../src/app/clash';
import { ODDS } from '../../src/app/asksize';
import { askSheet, runPasses, type PassResult } from '../../src/app/pass';
import { sources } from './clashes';
import { file, type Opts, type Part } from './house';

vi.mock('../../src/ifc/geom/jobs', async (load) => (await import('./roomy')).roomy(await load()));

const run = async (...texts: string[]): Promise<PassResult> => (await runPasses(await sources(...texts), { files: texts.length > 1 ? 'across' : 'within', classes: ['', ''] }, () => undefined, () => false))!;
const mm = (m: number): number => Math.round(m * 1e4) / 10;
/** 줄마다 「요청 상태: 다른 것(적힌 값/형상)」 */
const told = (r: PassResult): string[] => r.asks.map((x) => `${named(r, x.ask).name} ${x.state}: ${x.odd.map((o) => ('said' in o ? `${o.k} ${mm(o.said)}/${mm(o.is)}` : o.k)).join(', ')}`).sort();

type Sizes = { w?: number; h?: number; dia?: number; deep?: number; shape?: string };
const NAMES = { w: 'Width', h: 'Height', dia: 'Diameter', deep: 'Depth' } as const;
const set = (s: Sizes, name = 'Pset_BuildingElementProxyProvisionForVoid', shape = 'Shape'): Part['sets'] => [
  [name, [...(['w', 'h', 'dia', 'deep'] as const).flatMap((k): [string, string][] => (s[k] === undefined ? [] : [[NAMES[k], `IFCPOSITIVELENGTHMEASURE(L${s[k]})`]])), ...(s.shape ? [[shape, `IFCLABEL('${s.shape}')`] as [string, string]] : [])]],
];
const box = (g: number, name: string, at: [number, number, number], size: [number, number, number], s: Sizes | null, o: Partial<Part> = {}): Part => ({ g, name, cls: 'IFCBUILDINGELEMENTPROXY', tail: '$,.PROVISIONFORVOID.', at, size, ...(s ? { sets: set(s) } : {}), ...o });
/** y로 뻗은 둥근 요청 */
const tube = (g: number, name: string, x: number, round: number, s: Sizes): Part => box(g, name, [x, -50, 1000], [300, 1, 1], s, { round, turn: 90 });
const WALL: Part = { g: 20, name: '벽', at: [0, 0, 0], size: [9000, 200, 3000] };
const SLAB: Part = { g: 21, name: '바닥', cls: 'IFCSLAB', at: [0, 1000, -150], size: [9000, 5000, 150] };

const LIST: Part[] = [
  box(40, '가 맞음', [500, -50, 900], [300, 300, 200], { w: 300, h: 200, deep: 300, shape: 'Rectangle' }),
  box(41, '나 폭', [1000, -50, 900], [300, 300, 200], { w: 350, h: 200 }),
  box(42, '다 뒤바뀜', [1500, -50, 900], [300, 300, 200], { w: 200, h: 300, deep: 250 }),
  box(43, '라 없음', [2000, -50, 900], [300, 300, 200], null),
  box(44, '마 1 mm 안', [2500, -50, 900], [300, 300, 200], { w: 300.9, h: 199.1, deep: 300.9 }),
  tube(45, '바 둥근', 3000, 100, { dia: 200, deep: 300, shape: 'Round' }),
  tube(46, '사 지름', 3500, 100, { dia: 220, shape: 'ROUND' }),
  tube(47, '아 꼴', 4000, 100, { w: 200, h: 200, shape: 'Rectangular' }),
  box(48, '자 꼴', [4500, -50, 900], [300, 300, 300], { dia: 300 }),
  box(49, '차 모름', [5000, -50, 900], [300, 300, 200], { shape: 'Undefined' }),
  // 누운 면에는 폭과 높이가 따로 없다
  box(50, '카 바닥', [5500, 2000, -200], [400, 250, 250], { w: 250, h: 400, deep: 250 }),
  box(51, '타 바닥', [6500, 2000, -200], [400, 250, 250], { w: 250, h: 450, deep: 250 }),
  // 두 면을 다 지나지 않으면 어느 쪽이 깊이인지 모른다
  box(52, '파 걸침', [7000, 100, 900], [300, 300, 200], { w: 300, h: 200, deep: 300 }),
  box(53, '하 떨어짐', [7500, -900, 900], [100, 300, 200], { w: 300, h: 100, deep: 200 }),
  box(54, '허 떨어짐', [8000, -900, 900], [100, 300, 200], { w: 310, h: 100, deep: 200 }),
];
const ANSWER = [
  '가 맞음 none: ',
  '나 폭 none: w 350/300',
  '다 뒤바뀜 none: swap, deep 250/300',
  '라 없음 none: ',
  '마 1 mm 안 none: ',
  '바 둥근 none: ',
  '사 지름 none: dia 220/200',
  '아 꼴 none: shape',
  '자 꼴 none: shape',
  '차 모름 none: ',
  '카 바닥 none: ',
  '타 바닥 none: h 450/400',
  '파 걸침 part: ',
  '하 떨어짐 away: ',
  // 가장 덜 어긋나는 차례로 맞춘 뒤 남은 것만 적는다
  '허 떨어짐 away: w 310/300',
];

describe('요청에 적힌 크기', () => {
  it('폭·높이·지름·깊이·꼴을 저마다 견주고, 적히지 않은 것에는 아무 말도 하지 않는다', async () => {
    const plain = await run(file([WALL, SLAB]), file(LIST));
    expect(told(plain)).toEqual(ANSWER);
    // 돌리고 1 km 옮기고 다른 단위로 적어도 같다
    for (const o of [{ spin: 37, move: [1e6, -4e5, 2000], unit: 'm' }, { unit: 'ft', move: [0, 1e6, 0], spin: 90 }] as Opts[]) {
      expect(told(await run(file([WALL, SLAB, { ...WALL, g: 22, at: [-1e6, 0, 0] }], o), file(LIST, o))), JSON.stringify(o)).toEqual(ANSWER);
    }
  });

  it('세 판이 정한 세트와 꼴의 이름에서 읽고, 길이가 아닌 수와 0은 적지 않은 것으로 본다', async () => {
    const wrong = { w: 350, shape: 'Round' };
    const at = [500, -50, 900] as [number, number, number];
    const size = [300, 300, 200] as [number, number, number];
    const said = async (schema: Opts['schema'], o: Partial<Part>): Promise<string[]> => {
      const old = schema === 'IFC2X3' ? { tail: '$,$', object: 'ProvisionForVoid' } : {};
      return told(await run(file([WALL], { schema }), file([box(40, '요청', at, size, null, { ...old, ...o })], { schema })));
    };
    for (const [schema, name, shape] of [['IFC2X3', 'Pset_ProvisionForVoid', 'Shape'], ['IFC4', 'Pset_BuildingElementProxyProvisionForVoid', 'Shape'], ['IFC4X3_ADD2', 'Pset_ProvisionForVoid', 'VoidShape']] as const) expect(await said(schema, { sets: set(wrong, name, shape) }), schema).toEqual(['요청 none: shape']);
    // 두 세트가 다르게 적혔으면 제 판의 것이다
    expect(await said('IFC4', { sets: [...set({ w: 350 }, 'Pset_ProvisionForVoid')!, ...set({ w: 300 })!] })).toEqual(['요청 none: ']);
    expect(await said('IFC4X3_ADD2', { sets: [...set({ w: 300 })!, ...set({ w: 350 }, 'Pset_ProvisionForVoid')!] })).toEqual(['요청 none: w 350/300']);
    expect(await said('IFC4', { sets: [['Pset_BuildingElementProxyProvisionForVoid', [['Width', 'IFCREAL(350.)'], ['Height', 'IFCPOSITIVELENGTHMEASURE(0.)'], ['Depth', 'IFCINTEGER(1)']]]] })).toEqual(['요청 none: ']);
    // 이름이 다른 세트는 보지 않는다
    expect(await said('IFC4', { sets: set(wrong, 'Pset_Void') })).toEqual(['요청 none: ']);
  });

  it('돌아간 요청과 비스듬한 요청은 요청에 수직인 크기로 견주고, 옆 벽에도 걸친 요청은 다 지난 벽에서 본다', async () => {
    // 30° 비스듬히 선 요청: 벽의 면에서 자르면 폭이 300/cos 30°이다
    const lean = box(40, '비스듬', [1000, -200, 900], [300, 800, 200], { w: 300, h: 200, deep: 800 }, { turn: 30 });
    const side: Part = { g: 23, name: '옆 벽', at: [3000, -2000, 0], size: [200, 2000, 3000] };
    const corner = box(41, '구석', [2900, -150, 900], [300, 500, 200], { w: 300, h: 200, deep: 500 });
    const r = await run(file([WALL, side]), file([lean, corner]));
    expect(told(r).filter((x) => /비스듬|none/.test(x))).toEqual(expect.arrayContaining(['비스듬 none: ', '구석 none: ']));
    expect(r.asks.flatMap((x) => x.odd)).toEqual([]);
  });

  it('CSV에는 적힌 크기가 있는 결과에만 칸을 더한다', async () => {
    const ko = (s: string): string => s;
    const sheet = async (list: Part[]): Promise<(string | number)[][]> => {
      const r = await run(file([WALL]), file(list));
      return askSheet(r, r.asks, [0, 0, 0], ko);
    };
    const [head, one, two] = await sheet([LIST[1]!, LIST[2]!]);
    expect(head!.slice(-7)).toEqual(['Z (m)', '적힌 크기와 다른 것', '적힌 꼴', '적힌 지름 (mm)', '적힌 폭 (mm)', '적힌 높이 (mm)', '적힌 깊이 (mm)']);
    expect([one!.slice(-6), two!.slice(-6)]).toEqual([[ODDS.w, '', '', 350, 200, ''], [`${ODDS.swap} · ${ODDS.deep}`, '', '', 200, 300, 250]]);
    expect((await sheet([LIST[3]!]))[0]!.at(-1)).toBe('Z (m)');
  });
});
