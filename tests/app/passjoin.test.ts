/**
 * 가까이 지나는 관을 구멍 하나로 묶기(50차 — passjoin.ts): 거리의 뜻, 같은 두 면, 비스듬한 관, 다시 가린 상태와 요청, 표와 앞 결과와 견주기.
 * 무작위 모형은 축에 나란한 네모와 원만으로 따로 셈한 답과 견준다. 화면은 passjoinview.test.ts
 */
import { describe, expect, it, vi } from 'vitest';
import { inTurns, named, withTerms } from '../../src/app/clash';
import { finish } from '../../src/app/clashgeom';
import { toCsv } from '../../src/app/csv';
import { FITS, isJoin, KINDS, needed, passSheet, runPasses, sizeOf, STATES, tight, type Hole, type JoinRow, type PassResult, type PassRow } from '../../src/app/pass';
import { joinPasses, type Joined } from '../../src/app/passjoin';
import { comparePass, joinTurns, PASS_GROUPS, passTurnsCsv, STATE_WORDS, type PassDiff, type PassPast } from '../../src/app/passpast';
import { readPast } from '../../src/app/pasts';
import { passTerms } from '../../src/app/terms';
import de from '../../site/locales/de.json';
import en from '../../site/locales/en.json';
import ja from '../../site/locales/ja.json';
import zh from '../../site/locales/zh-CN.json';
import { sources } from './clashes';
import { file, utf8, type Opts, type Part } from './house';

vi.mock('../../src/ifc/geom/jobs', async (load) => (await import('./roomy')).roomy(await load()));

type V3 = [number, number, number];
interface Found {
  r: PassResult;
  shift: readonly number[];
}
async function run(...texts: string[]): Promise<Found> {
  const files = await sources(...texts);
  const r = (await runPasses(files, { files: files.length > 1 ? 'across' : 'within', classes: ['', ''] }, () => undefined, () => false))!;
  return { r, shift: files[0]!.place!().index.shift };
}
/** 묶는 거리와 여유(mm) */
const joined = async (r: PassResult, join: number, spare = 0): Promise<Joined> => (await inTurns(joinPasses(r, join / 1000, spare / 1000), () => undefined, () => false))!;
const mm = (m: number): number => Math.round(m * 1e4) / 10 + 0;
const nameOf = (r: PassResult, x: Hole): string => (isJoin(x) ? x.rows.map((i) => named(r, r.list[i]!.run).name).sort().join('+') : named(r, x.run).name);
/** 구멍마다 「관들 상태 크기」 */
const told = (r: PassResult, j: Joined): string[] => j.holes.map((x) => `${nameOf(r, x)} ${x.doubt ?? x.state} ${sizeOf(x)}`).sort();
const only = (j: Joined): JoinRow => {
  const all = j.holes.filter(isJoin);
  expect(all).toHaveLength(1);
  return all[0]!;
};

const wall = (o: Partial<Part> = {}): Part => ({ g: 20, name: '벽', at: [0, 0, 0], size: [9000, 200, 3000], ...o });
const cut = (g: number, x: number, z: number, w: number, h: number): NonNullable<Part['cuts']>[number] => ({ g, at: [x - w / 2, -100, z - h / 2], size: [w, 400, h] });
const pipe = (g: number, name: string, x: number, z = 1000, o: Partial<Part> = {}): Part => ({ g, name, cls: 'IFCPIPESEGMENT', at: [x, -500, z], turn: 90, round: 55, size: [1200, 1, 1], ...o });
/** 제 가운데를 지나는 축으로 turn(°) 돌아간 w × h 덕트 */
const duct = (g: number, name: string, x: number, z: number, w: number, h: number, turn = 0): Part => {
  const [c, s] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
  return { g, name, cls: 'IFCDUCTSEGMENT', at: [x + (c * w) / 2 - (s * h) / 2, -500, z - (s * w) / 2 - (c * h) / 2], size: [1200, w, h], axes: [[0, 1, 0], [s, 0, c]] };
};
const ask = (g: number, name: string, x: number, z: number, w: number, h: number, o: Partial<Part> = {}): Part => ({ g, name, cls: 'IFCBUILDINGELEMENTPROXY', tail: '$,.PROVISIONFORVOID.', at: [x - w / 2, -50, z - h / 2], size: [w, 300, h], ...o });

describe('묶는 거리', () => {
  it('필요한 구멍의 가장자리끼리의 거리다: 여유를 더하면 그만큼 가까워지고, 묶지 않은 줄은 그대로다', async () => {
    // Ø 110 셋: 가장자리 사이는 90과 190
    const { r, shift } = await run(file([wall()]), file([pipe(30, '가', 1000), pipe(31, '나', 1200), pipe(32, '다', 1500)], { unit: 'm' }));
    const one = ['가 none Ø 110 mm', '나 none Ø 110 mm', '다 none Ø 110 mm'];
    expect(told(r, await joined(r, 89))).toEqual(one);
    expect((await joined(r, 89)).holes).toEqual(r.list);
    const two = await joined(r, 90);
    expect(told(r, two)).toEqual(['가+나 none 310 × 110 mm', '다 none Ø 110 mm']);
    const x = only(two);
    expect([x.at.map((v, k) => mm(v + shift[k]!)), mm(x.t), x.angle, mm(x.up), x.floor!.name, two.by.size]).toEqual([[1100, 100, 1000], 200, 0, 1000, '1층', 2]);
    expect(two.holes.filter((x) => !isJoin(x))).toEqual([r.list.find((x) => named(r, x.run).name === '다')]);
    // 여유 25면 사이는 40과 140
    expect([told(r, await joined(r, 39, 25)), told(r, await joined(r, 40, 25))]).toEqual([one, told(r, two)]);
    const need = needed(only(await joined(r, 40, 25)), 0.025);
    expect([mm(need.w), mm(need.h), need.dia]).toEqual([360, 160, 0]);
    expect(told(r, await joined(r, 190))).toEqual(['가+나+다 none 610 × 110 mm']);
    // 0이면 닿거나 겹칠 때만
    expect([told(r, await joined(r, 0, 44)), told(r, await joined(r, 0, 45))]).toEqual([one, told(r, two)]);
  });

  it('묶은 네모가 다른 구멍에 다가가면 그것까지 묶고, 끝나면 모두 그 거리보다 멀다', async () => {
    // 다는 가·나 어느 쪽에서도 265 넘게 떨어졌지만 둘을 담은 네모에서는 170이다
    const { r } = await run(file([wall()]), file([pipe(30, '가', 1000), pipe(31, '나', 1200, 1200), pipe(32, '다', 1480, 950)]));
    expect(told(r, await joined(r, 169))).toEqual(['가 none Ø 110 mm', '나 none Ø 110 mm', '다 none Ø 110 mm']);
    expect(told(r, await joined(r, 173))).toEqual(['가+나+다 none 590 × 360 mm']);
  });

  it('가까운 짝을 한꺼번에 묶어, 관을 적은 차례가 바뀌어도 답이 같다', async () => {
    // 가운데의 비스듬한 관은 홀로면 반지름 139.4가 필요해 덕트와 236 떨어졌지만, 아래의 관과 먼저 묶인 네모는 위로 80뿐이라 덕트와 295 떨어진다
    const parts = [pipe(30, '아래', 1660, 750, { round: 25 }), pipe(31, '빗금', 1700 + 300, 1100, { round: 80, turn: 90 + (Math.atan(0.5) * 180) / Math.PI, size: [1400 / Math.cos(Math.atan(0.5)), 1, 1] }), duct(32, '덕트', 1770, 1550, 100, 150)];
    for (const list of [parts, [...parts].reverse(), [parts[1]!, parts[2]!, parts[0]!]]) {
      const { r } = await run(file([wall()]), file(list));
      expect([await joined(r, 235), await joined(r, 237)].map((j) => told(r, j).map((x) => x.split(' ')[0]))).toEqual([['덕트', '빗금+아래'], ['덕트+빗금+아래']]);
    }
  });

  it('한 관의 구멍이 나머지를 모두 담으면 그 관의 것을 그대로 쓴다', async () => {
    const { r } = await run(file([wall()]), file([pipe(30, '관', 1000), pipe(31, '소켓', 1010, 1000, { round: 100 }), pipe(32, '곁', 1500)]));
    const j = await joined(r, 0);
    expect(told(r, j)).toEqual(['곁 none Ø 110 mm', '관+소켓 none Ø 200 mm']);
    expect(only(j)).toMatchObject({ ...r.list.find((x) => named(r, x.run).name === '소켓')!, rows: [0, 1] });
  });

  it('덕트가 모두 같은 각으로 돌아갔으면 그 각의 네모, 아니면 곧은 네모다', async () => {
    const [c, s] = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)];
    // 30° 돌아간 400 × 200 둘이 그 폭 쪽으로 450 떨어졌다
    const at = (g: number, name: string, d: number, turn = 30): Part => duct(g, name, 3000 + d * c, 1500 - d * s, 400, 200, turn);
    const { r } = await run(file([wall()]), file([at(30, '가', 0), at(31, '나', 450), pipe(32, '관', 3000 + 750 * c, 1500 - 750 * s)]));
    const x = only(await joined(r, 100));
    expect([nameOf(r, x), x.turn, mm(x.w), mm(x.h)]).toEqual(['가+관+나', expect.closeTo(30, 3), 1005, 200]);
    const { r: q } = await run(file([wall()]), file([at(30, '가', 0), at(31, '나', 480, 0)]));
    const y = only(await joined(q, 200));
    const [w, h] = [400 * c + 200 * s, 400 * s + 200 * c];
    expect([y.turn, mm(y.w), mm(y.h)]).toEqual([0, mm((w / 2 + 480 * c + 200) / 1000), mm(Math.max(h, h / 2 + 480 * s + 100) / 1000)]);
  });

  it('저마다 다른 각이면 어느 각끼리든 곧은 네모다(네모의 방향은 왼쪽을 가리킬 수도 있다)', async () => {
    const turns: [number, number][] = [[0, 15], [120, 45], [20, 100], [170, 60], [135, 200], [30, 120]];
    const parts = turns.flatMap(([p, q], i) => [duct(30 + i * 2, `가${i}`, 700 + 1400 * i, 1500, 400, 200, p), duct(31 + i * 2, `나${i}`, 1150 + 1400 * i, 1500, 300, 150, q)]);
    const { r } = await run(file([wall()]), file(parts));
    const all = (await joined(r, 250)).holes.filter(isJoin);
    expect(all.map((x) => [nameOf(r, x), Math.round(x.turn)]).sort()).toEqual(turns.map((_, i) => [`가${i}+나${i}`, i === 5 ? 30 : 0]));
  });
});

describe('같은 두 면을 지나는 것끼리', () => {
  it('떨어진 두 장이면 장마다 묶고, 뒤 장까지 가지 않은 관은 앞 장에서만 묶는다', async () => {
    const leaf = (g: number, y: number): Part => ({ g, name: `장${g}`, cls: 'IFCBUILDINGELEMENTPART', storey: 0, at: [0, y, 0], size: [9000, 200, 3000] });
    const { r, shift } = await run(file([wall({ bare: true }), leaf(40, 0), leaf(41, 300)], { rels: [['IFCRELAGGREGATES', '@20,(@40,@41)']] }), file([pipe(30, '가', 1000), pipe(31, '나', 1200), pipe(32, '짧', 1400, 1000, { size: [750, 1, 1] })]));
    const j = await joined(r, 100);
    expect(j.holes.map((x) => [nameOf(r, x), sizeOf(x), mm(x.at[1]! + shift[1]!)]).sort((a, b) => Number(a[2]) - Number(b[2]))).toEqual([['가+나+짧', '510 × 110 mm', 100], ['가+나', '310 × 110 mm', 400]]);
    expect(new Set(j.holes.map((x) => x.part)).size).toBe(1);
  });

  it('다른 쪽 면으로 나가는 관은 묶지 않고, 바닥은 모형의 X쪽이 폭이다', async () => {
    const UP: Part['axes'] = [[0, 0, 1], [0, 1, 0]];
    const post = { g: 20, name: '기둥', cls: 'IFCCOLUMN', at: [0, 0, 0] as V3, size: [600, 600, 3000] as V3 };
    const { r } = await run(file([post]), file([pipe(30, '가', 200), pipe(31, '나', 400), { ...pipe(32, '옆', -300, 1130), at: [-300, 300, 1130], turn: 0 }]));
    expect(told(r, await joined(r, 200))).toEqual(['가+나 none 310 × 110 mm', '옆 none Ø 110 mm']);
    const slab = { g: 21, name: '바닥', cls: 'IFCSLAB', at: [0, 0, -150] as V3, size: [6000, 5000, 150] as V3 };
    const { r: q } = await run(file([slab], { spin: 20 }), file([pipe(30, '가', 0, 0, { at: [1000, 1000, -500], axes: UP }), pipe(31, '나', 0, 0, { at: [1200, 1000, -500], axes: UP })], { spin: 20 }));
    const x = only(await joined(q, 100));
    expect([mm(x.w), mm(x.h)]).toEqual([mm(0.2 * Math.cos(Math.PI / 9) + 0.11), mm(0.2 * Math.sin(Math.PI / 9) + 0.11)]);
  });

  it('비스듬한 관이 섞이면 두 면의 단면을 모두 담는다', async () => {
    // 30° 기운 관은 벽의 가운데(y 100)에서 x 1370이고, 두 면 사이에서 200·tan 30° = 115.5 간다. 홀로는 지름 242.5가 필요해 곧은 관의 구멍과 93.7 떨어졌다
    const tan = Math.tan(Math.PI / 6);
    const { r, shift } = await run(file([wall()]), file([pipe(30, '곧은', 1100), pipe(31, '빗금', 1370 - 600 * tan, 1000, { turn: 60, size: [1500, 1, 1] })]));
    expect(told(r, await joined(r, 93))).toEqual(['곧은 none Ø 110 mm', '빗금 none Ø 110 mm']);
    const x = only(await joined(r, 94));
    const [lo, hi] = [1100 - 55, 1370 + 100 * tan + 55 / Math.cos(Math.PI / 6)];
    expect([mm(x.w), mm(x.h), mm(x.at[0]! + shift[0]!), x.angle]).toEqual([mm((hi - lo) / 1000), 110, mm((hi + lo) / 2000), 0]);
  });
});

describe('묶은 네모로 다시 가린 것', () => {
  it('구멍 상태: 한 구멍 속이면 묶고, 저마다 맞게 뚫린 구멍은 묶지 않고, 막힌 관이 섞이면 묶어 모자라다고 적는다', async () => {
    const cuts = [cut(520, 1100, 1000, 500, 300), cut(521, 3000, 1000, 150, 150), cut(522, 3200, 1000, 150, 150), cut(523, 5000, 1000, 150, 150), cut(524, 7100, 1000, 200, 60)];
    const { r } = await run(file([wall({ cuts })]), file([pipe(30, '가', 1000), pipe(31, '나', 1200), pipe(32, '다', 3000), pipe(33, '라', 3200), pipe(34, '마', 5000), pipe(35, '바', 5200), pipe(36, '사', 7000, 1100), pipe(37, '아', 7200, 1100)]));
    const j = await joined(r, 100);
    expect(told(r, j)).toEqual(['가+나 hole 310 × 110 mm', '다 hole Ø 110 mm', '라 hole Ø 110 mm', '마+바 short 310 × 110 mm', '사+아 none 310 × 110 mm']);
    expect(mm(j.holes.find((x) => nameOf(r, x) === '가+나')!.gap!)).toBe(95);
    // 여유 96이면 한 구멍 속이어도 모자라다
    const more = await joined(r, 0, 96);
    const x = more.holes.find((x) => nameOf(r, x) === '가+나')!;
    expect([x.state, tight(x, 0.096), tight(x, 0.095)]).toEqual(['hole', true, false]);
  });

  it('두 관 사이의 문 자리에 걸치면 확실하지 않음이고, 관 하나라도 확실하지 않으면 묶은 것도 그렇다', async () => {
    const door = { g: 521, at: [1100, -50, 0] as V3, size: [300, 300, 2100] as V3 };
    const { r } = await run(file([wall({ cuts: [door] })]), file([pipe(30, '가', 1000), pipe(31, '나', 1500), pipe(32, '다', 4000), pipe(33, '라', 4120, 1000, { size: [600, 1, 1] }), pipe(34, '라', 4120, 1000, { at: [4120, 100, 1000], size: [700, 1, 1] })]));
    const j = await joined(r, 400);
    expect(j.holes.map((x) => [nameOf(r, x), x.state, x.doubt])).toEqual([['가+나', 'unsure', expect.stringMatching(/^(over|brim)$/)], ['다+라', 'unsure', 'joined']]);
    expect(only({ ...j, holes: j.holes.slice(1) }).rows).toHaveLength(2);
  });

  it('요청에 담기는지: 네모가 모두 들어야 담긴 것이고, 관은 모두 들었는데 모서리만 나간 둥근 요청은 확인이 필요하다', async () => {
    // 네모의 모서리는 가운데에서 164.5, 관은 155까지다
    const around = { round: 160, at: [5100, -50, 1000] as V3, turn: 90, size: [300, 1, 1] as V3 };
    const { r } = await run(
      file([wall()]),
      file([pipe(30, '가', 1000), pipe(31, '나', 1200), pipe(32, '다', 3000), pipe(33, '라', 3200), pipe(34, '마', 5000), pipe(35, '바', 5200), ask(60, '함께', 1100, 1000, 400, 200), ask(61, '저마다1', 3000, 1000, 150, 150), ask(62, '저마다2', 3200, 1000, 150, 150), { ...ask(63, '둥근', 5100, 1000, 340, 340), ...around }]),
    );
    expect(r.list.map((x) => x.fit)).toEqual(Array(6).fill('in'));
    const j = await joined(r, 100);
    expect(j.holes.map((x) => [nameOf(r, x), x.fit])).toEqual([['가+나', 'in'], ['다+라', 'unsure'], ['마+바', 'unsure']]);
    expect(named(r, j.holes[2]!.ask).name).toBe('둥근');
  });
});

// ───────────────────────── 무작위 ─────────────────────────

/** 모형의 수. 이 파일이 몇 초 안에 끝날 만큼만 */
const RUNS = 10;
let seed = 5023;
const roll = (n: number): number => Math.floor(((seed = (seed * 48271) % 2147483647) / 2147483647) * n);
const pickOf = <T>(list: readonly T[]): T => list[roll(list.length)]!;
/** 벽 위의 네모 [x0, z0, x1, z1](mm) */
type Box = [number, number, number, number];
interface Run {
  name: string;
  x: number;
  z: number;
  /** 둥글면 반지름, 아니면 폭과 높이 */
  r: number;
  w: number;
  h: number;
  /** x쪽으로 1 mm마다 가는 만큼 */
  tan: number;
  short: boolean;
}
/** 필요한 구멍: 네모이거나 원 */
interface Need {
  box: Box;
  c?: [number, number, number];
}
const far = (a: Need, b: Need): number => {
  if (a.c && b.c) return Math.hypot(a.c[0] - b.c[0], a.c[1] - b.c[1]) - a.c[2] - b.c[2];
  const [p, q] = [a, b].map((x): Box => (x.c ? [x.c[0], x.c[1], x.c[0], x.c[1]] : x.box));
  return Math.hypot(Math.max(0, q![0] - p![2], p![0] - q![2]), Math.max(0, q![1] - p![3], p![1] - q![3])) - (a.c?.[2] ?? 0) - (b.c?.[2] ?? 0);
};
const inBox = (a: Box, b: Box, by = 0): boolean => a[0] >= b[0] - by && a[1] >= b[1] - by && a[2] <= b[2] + by && a[3] <= b[3] + by;
const holds = (a: Need, b: Need): boolean => {
  if (!a.c) return inBox(b.box, a.box, 0.01);
  if (b.c) return Math.hypot(a.c[0] - b.c[0], a.c[1] - b.c[1]) + b.c[2] <= a.c[2] + 0.01;
  return [0, 2].every((i) => [1, 3].every((k) => Math.hypot(b.box[i as 0] - a.c![0], b.box[k as 1] - a.c![1]) <= a.c![2] + 0.01));
};
const areaOf = (a: Need): number => (a.c ? Math.PI * a.c[2] ** 2 : (a.box[2] - a.box[0]) * (a.box[3] - a.box[1]));

describe('무작위 모형', () => {
  it('묶음·크기·자리·상태가 모형의 치수로 따로 셈한 것과 같다(돌리고 1 km까지 떨어뜨린 것, 두 장, 비스듬한 관)', async () => {
    let [rows, groups, held, short] = [0, 0, 0, 0];
    for (let n = 0; n < RUNS; n++) {
      const twin = n % 3 === 1;
      const runs: Run[] = Array.from({ length: 5 + roll(5) }, (_, i) => {
        const round = roll(3) > 0;
        return { name: `관${i}`, x: 1000 + 10 * roll(220), z: 700 + 10 * roll(120), r: round ? pickOf([25, 55, 80, 110]) : 0, w: pickOf([100, 200, 400]), h: pickOf([100, 150, 300]), tan: round && !roll(3) ? pickOf([-0.5, 0.25, 0.6]) : 0, short: twin && !roll(4) };
      });
      // 관 하나나 이웃한 둘을 담는 구멍. 서로 겹치지 않는다
      const holes: Box[] = [];
      const extent = (a: Run): [number, number] => (a.r ? [a.r * Math.hypot(1, a.tan) + Math.abs(a.tan) * 250, a.r] : [a.w / 2, a.h / 2]);
      for (let k = 0; k < 3; k++) {
        const [a, b] = [pickOf(runs), pickOf(runs)];
        const own = Math.hypot(a.x - b.x, a.z - b.z) < 500 ? [a, b] : [a];
        const by = 10 + 10 * roll(6);
        const slide = roll(3) ? 0 : 60;
        const box = own.reduce<Box>((m, p) => { const [w, h] = extent(p); return [Math.min(m[0], p.x - w), Math.min(m[1], p.z - h), Math.max(m[2], p.x + w), Math.max(m[3], p.z + h)]; }, [1e9, 1e9, -1e9, -1e9]);
        const hole: Box = [Math.floor(box[0] - by) + slide, Math.floor(box[1] - by), Math.ceil(box[2] + by) + slide, Math.ceil(box[3] + by)];
        if (holes.every((h) => hole[0] > h[2] + 20 || hole[2] < h[0] - 20 || hole[1] > h[3] + 20 || hole[3] < h[1] - 20)) holes.push(hole);
      }
      const o: Opts = { spin: n % 2 ? roll(3600) / 10 : 0, move: n % 4 < 2 ? [0, 0, 0] : [(roll(2) ? 1 : -1) * 1e6, roll(1e6), roll(50000)] };
      const cuts = holes.map((h, i) => ({ g: 500 + i, at: [h[0], -100, h[1]] as V3, size: [h[2] - h[0], 400, h[3] - h[1]] as V3 }));
      const leaf = (g: number, y: number, at: number): Part => ({ ...wall({ g, name: `장${g}`, at: [0, y, 0], cuts: cuts.map((c) => ({ ...c, g: c.g + at })) }), cls: 'IFCBUILDINGELEMENTPART', storey: 0 });
      // 원점에 부재를 하나 두면 나머지는 장면의 원점에서 1 km 떨어진다
      const anchor: Part = { g: 90, name: '먼 벽', at: [n % 4 === 3 ? -1e6 : -3000, 0, 0], size: [1000, 200, 3000] };
      const arch = twin ? [wall({ bare: true }), leaf(40, 0, 0), leaf(41, 300, 20)] : [wall({ cuts })];
      const mep = runs.map((p, i): Part => {
        const len = p.short ? 750 : 1400;
        const a = Math.atan(p.tan);
        if (!p.r) return { ...duct(1000 + i, p.name, p.x, p.z, p.w, p.h), size: [len, p.w, p.h] };
        return pipe(1000 + i, p.name, p.x - 600 * p.tan, p.z, { round: p.r, turn: 90 - (a * 180) / Math.PI, size: [len / Math.cos(a), 1, 1] });
      });
      const { r, shift } = await run(file([...arch, anchor], { ...o, ...(twin ? { rels: [['IFCRELAGGREGATES', '@20,(@40,@41)']] as [string, string][] } : {}) }), file(mep, o));
      const [c, s] = [Math.cos((-o.spin! * Math.PI) / 180), Math.sin((-o.spin! * Math.PI) / 180)];
      /** 모형 좌표를 벽의 좌표(mm)로 */
      const local = (at: readonly number[]): V3 => {
        const [x, y, z] = at.map((v, k) => (v + shift[k]!) * 1000 - o.move![k]!) as V3;
        return [x * c - y * s, x * s + y * c, z];
      };
      const [join, spare] = [pickOf([0, 40, 100, 250]), pickOf([0, 0, 20, 50])];
      const got = await joined(r, join, spare);
      const seen = got.holes.map((x) => {
        const [lx, ly, lz] = local(x.at);
        return { who: nameOf(r, x), leaf: ly < 250 ? 0 : 1, x: lx, z: lz, hole: x };
      });
      for (const l of twin ? [0, 1] : [0]) {
        const y = l ? 400 : 100;
        const mine = runs.filter((p) => !(l && p.short));
        const single = (p: Run): PassRow => r.list.find((x) => named(r, x.run).name === p.name && (local(x.at)[1] < 250 ? 0 : 1) === l)!;
        /** 두 면의 단면을 모두 담는 네모 */
        const sect = (p: Run): Box => {
          const cx = p.x + p.tan * (y - 100);
          const [w, h] = p.r ? [p.r * Math.hypot(1, p.tan) + Math.abs(p.tan) * 100, p.r] : [p.w / 2, p.h / 2];
          return [cx - w, p.z - h, cx + w, p.z + h];
        };
        const alone = (p: Run): Need => {
          const b = sect(p);
          const box: Box = [b[0] - spare, b[1] - spare, b[2] + spare, b[3] + spare];
          return p.r ? { box, c: [p.x + p.tan * (y - 100), p.z, p.r * Math.hypot(1, p.tan) + Math.abs(p.tan) * 100 + spare] } : { box };
        };
        const good = (p: Run): boolean => single(p).state === 'hole' && !tight(single(p), spare / 1000);
        const needOf = (g: Run[]): Need => {
          const lead = g.map(alone).sort((a, b) => areaOf(b) - areaOf(a))[0]!;
          if (g.every((p) => holds(lead, alone(p)))) return lead;
          const b = g.map(sect).reduce<Box>((m, q) => [Math.min(m[0], q[0]), Math.min(m[1], q[1]), Math.max(m[2], q[2]), Math.max(m[3], q[3])], [1e9, 1e9, -1e9, -1e9]);
          return { box: [b[0] - spare, b[1] - spare, b[2] + spare, b[3] + spare] };
        };
        // 가까운 짝이 없을 때까지, 차례마다 가까운 짝을 모두 한꺼번에 합친다
        let sets = mine.map((p) => [p]);
        const linked = (a: Run[], b: Run[]): boolean => {
          const [p, q] = [needOf(a), needOf(b)];
          if (far(p, q) > join + 0.2) return false;
          if (![...a, ...b].every(good) || holds(p, q) || holds(q, p)) return true;
          return holes.some((h) => inBox(needOf([...a, ...b]).box, h, 1));
        };
        for (let was = 0; was !== sets.length; ) {
          was = sets.length;
          const to = sets.map((_, i) => i);
          sets.forEach((a, i) => sets.forEach((b, k) => { if (i < k && linked(a, b)) { const [p, q] = [to[i]!, to[k]!]; to.forEach((v, m) => { if (v === q) to[m] = p; }); } }));
          sets = [...new Set(to)].map((v) => sets.filter((_, m) => to[m] === v).flat());
        }
        const want = sets.map((g) => {
          const need = needOf(g);
          const b = need.box.map((v, k) => v + (k < 2 ? spare : -spare)) as Box;
          const over = holes.filter((h) => Math.min(b[2], h[2]) - Math.max(b[0], h[0]) > 0 && Math.min(b[3], h[3]) - Math.max(b[1], h[1]) > 0);
          const state = g.length < 2 || need.c ? null : over.some((h) => inBox(b, h, 0.2)) ? 'hole' : over.length ? 'short' : 'none';
          return { who: g.map((p) => p.name).sort().join('+'), b, state, round: !!need.c };
        });
        const label = `모형 ${n} 장 ${l} 거리 ${join} 여유 ${spare}`;
        const here = seen.filter((x) => x.leaf === l);
        expect(here.map((x) => x.who).sort(), label).toEqual(want.map((x) => x.who).sort());
        for (const w of want) {
          const { x, z, hole } = here.find((q) => q.who === w.who)!;
          rows += w.who.split('+').length;
          if (!isJoin(hole)) continue;
          groups++;
          // 좌표가 Float32라 1 km에서 0.06 mm씩 끊긴다
          const near = (a: number, b: number): void => expect(Math.abs(a - b), `${label} ${w.who} ${a} ${b}`).toBeLessThan(0.3);
          near(x, (w.b[0] + w.b[2]) / 2);
          near(z, (w.b[1] + w.b[3]) / 2);
          if (!w.round) {
            near(hole.w * 1000, w.b[2] - w.b[0]);
            near(hole.h * 1000, w.b[3] - w.b[1]);
            expect(hole.state, `${label} ${w.who}`).toBe(w.state);
            if (w.state === 'hole') held++;
            if (w.state === 'short') short++;
          }
        }
      }
    }
    expect([rows > 70, groups > 12, held > 0, short > 5], `${rows} ${groups} ${held} ${short}`).toEqual([true, true, true, true]);
  });
});

// ───────────────────────── 표와 견주기 ─────────────────────────

const LANGS = { ko: {}, en, de, ja, zh } as Record<string, Record<string, string>>;
const to = (lang: string) => (s: string): string => LANGS[lang]![s] ?? s;
const ko = to('ko');
/** 저장한 CSV. join이 null이면 묶지 않은 것 */
async function saved({ r, shift }: Found, join: number | null, spare = 0, lang = 'ko', keep = (x: Hole): boolean => !!x, only: string | null = null): Promise<string> {
  const j = join === null ? null : await joined(r, join, spare);
  const [head, ...rows] = await passSheet(r, (j?.holes ?? r.list).filter(keep), spare / 1000, shift, to(lang), j);
  return withTerms(head as string[], rows, to(lang), passTerms(r, 'pass', only, spare / 1000, join === null ? null : join / 1000));
}
const read = (csv: string): PassPast => finish(readPast('앞.csv', utf8(csv))) as PassPast;
/** 견주고, 갈래마다의 줄: 이름과 달라진 것 */
async function against({ r, shift }: Found, csv: string, join: number | null, spare = 0): Promise<{ d: PassDiff; j: Joined | null; why: string | null; told: string[] }> {
  const d = (await inTurns(comparePass(r, read(csv), shift, spare / 1000), () => undefined, () => false))!;
  const j = join === null ? null : await joined(r, join, spare);
  const why = joinTurns(d, r, j, shift);
  const said = PASS_GROUPS.flatMap((g) => d.groups[g].map((i) => `${g} ${i < 0 ? d.past.rows[~i]!.sides[1]!.name : named(r, r.list[i]!.run).name}${i >= 0 && d.what.has(i) ? ` [${d.what.get(i)!}]` : ''}`));
  return { d, j, why, told: said.sort() };
}
const THREE = [pipe(30, '가', 1000), pipe(31, '나', 1200), pipe(32, '다', 3000)];
const ARCH = file([wall()]);

describe('CSV와 앞 결과', () => {
  it('묶지 않으면 표가 49차와 한 글자도 다르지 않고, 묶으면 묶은 구멍 아래에 든 자리마다 같은 줄을 적는다', async () => {
    const got = await run(ARCH, file(THREE));
    const plain = (await saved(got, null)).trim().split('\r\n');
    expect(plain[0]).toMatch(/""spare"":0,""files""/);
    expect(plain[0]).not.toMatch(/묶|join/);
    const both = (await saved(got, 100, 25)).trim().split('\r\n').map((l) => l.split(','));
    const at = (name: string): number => both[0]!.findIndex((c) => c.replace(/^\ufeff?"?|"$/g, '') === name);
    const cells = (row: string[], ...names: string[]): string[] => names.map((n) => row[at(n)]!);
    expect(both.slice(1).map((l) => cells(l, '줄의 뜻', '묶음 번호', '설비 이름', '폭 (mm)', '필요한 구멍 폭 (mm)', '필요한 구멍 지름 (mm)', '묶은 구멍 폭 (mm)', '묶은 구멍 높이 (mm)', '묶은 구멍 X (m)', '묶은 구멍 Z (m)'))).toEqual([
      [KINDS.all, '1', '가 + 나', '310', '360', '', '360', '160', '1.1', '1'],
      [KINDS.in, '1', '가', '110', '160', '160', '360', '160', '1.1', '1'],
      [KINDS.in, '1', '나', '110', '160', '160', '360', '160', '1.1', '1'],
      [KINDS.one, '', '다', '110', '160', '160', '', '', '', ''],
    ]);
    expect(cells(both[1]!, '설비 GlobalId')).toEqual([[30, 31].map((g) => String(g).padStart(22, '0')).join(' + ')]);
    // 든 자리의 줄은 묶지 않고 저장한 줄과 앞부분이 같다(맨 끝은 찾은 조건의 칸)
    const bare = (await saved(got, null, 25)).trim().split('\r\n').slice(1).map((l) => l.split(','));
    expect([2, 3, 4].map((i) => both[i]!.slice(0, bare[0]!.length - 1))).toEqual(bare.map((l) => l.slice(0, -1)));
  });

  it('줄의 뜻의 다섯 언어가 사전과 같다', () => {
    for (const [k, word] of Object.entries(KINDS)) expect(STATE_WORDS.kind[k as 'one'], k).toEqual(Object.keys(LANGS).map((l) => to(l)(word)));
  });

  it.each(['ko', 'de', 'ja'])('묶었는지가 앞뒤에서 달라도 없어지거나 새로 생긴 줄이 없다(%s)', async (lang) => {
    const got = await run(ARCH, file(THREE));
    const same = ['same 가', 'same 나', 'same 다'];
    for (const [was, now, why] of [[null, null, null], [100, 100, null], [null, 100, /^앞 CSV에는 묶은 조건이 없어/], [100, null, /묶는 거리 100 mm, 구멍 여유 0 mm로/], [100, 5000, /지금과 달라/]] as const) {
      const x = await against(got, await saved(got, was, 0, lang), now);
      expect(x.told, `${was} ${now}`).toEqual(same);
      if (why) expect(x.why).toMatch(why);
      else expect(x.why).toBeNull();
    }
    // 여유만 달라도 묶은 구멍은 견주지 않는다
    expect((await against(got, await saved(got, 100, 10, lang), 100, 20)).why).toMatch(/구멍 여유 10 mm/);
  });

  it('곁의 관이 옮겨 가면 그대로인 관도 함께 뚫을 구멍이 달라진 것이다', async () => {
    const got = await run(ARCH, file(THREE));
    const csv = await saved(got, 100);
    const next = async (...parts: Part[]): Promise<string[]> => (await against(await run(ARCH, file(parts)), csv, 100)).told;
    // 나가 멀리 갔다: 가는 홀로 남고, 나는 다와 묶인다
    expect(await next(THREE[0]!, pipe(31, '나', 2800), THREE[2]!)).toEqual(['moved 가 [join]', 'moved 나 [place,join]', 'moved 다 [join]']);
    // 폭이 5 mm 넓어졌다
    expect(await next(THREE[0]!, pipe(31, '나', 1205), THREE[2]!)).toEqual(['moved 가 [join]', 'moved 나 [place,join]', 'same 다']);
    // 폭은 그대로인데 둘이 함께 올라갔다
    expect(await next(pipe(30, '가', 1000, 1010), pipe(31, '나', 1200, 1010), THREE[2]!)).toEqual(['moved 가 [place,join]', 'moved 나 [place,join]', 'same 다']);
    expect(await next(THREE[0]!, THREE[2]!)).toEqual(['moved 가 [join]', 'removed 나', 'same 다']);
  });

  it('견준 결과를 저장한 CSV로 이어 견줘도 같고, 거른 채 저장한 묶은 목록에 없는 줄은 알 수 없음이다', async () => {
    const [one, two] = [await run(ARCH, file(THREE)), await run(ARCH, file([THREE[0]!, pipe(31, '나', 1205), THREE[2]!, pipe(33, '라', 6000)]))];
    const x = await against(two, await saved(one, 100), 100);
    expect(x.told).toEqual(['moved 가 [join]', 'moved 나 [place,join]', 'new 라', 'same 다']);
    const turns = await passTurnsCsv(x.d, two.r, 0, two.shift, ko, x.j);
    const row = turns.trim().split('\r\n').find((l) => l.includes('가'))!;
    expect(row).toMatch(/^달라짐,묶은 구멍,/);
    // 앞의 값: 폭 310
    expect(row.split(',').slice(-6, -1)).toEqual(['310', '110', '1.1', '0.1', '1']);
    expect(await against(two, turns, 100)).toMatchObject({ why: null, told: ['same 가', 'same 나', 'same 다', 'same 라'] });
    // 묶은 것만 저장했으면
    const some = await saved(one, 100, 0, 'ko', isJoin, 'none/');
    expect((await against(two, some, 100)).told).toEqual(['moved 가 [join]', 'moved 나 [place,join]', 'unsure 다', 'unsure 라']);
  });

  it('상태와 요청의 글은 묶은 줄에도 낱줄과 같은 말로 적는다', async () => {
    const got = await run(ARCH, file([...THREE, ask(60, '함께', 1100, 1000, 400, 200)]));
    const csv = await saved(got, 100);
    const all = csv.split('\r\n').slice(1).find((l) => l.includes(KINDS.all))!;
    expect([all.startsWith(STATES.none), all.includes(FITS.in)]).toEqual([true, true]);
    expect(toCsv([['묶은']])).toContain('묶은');
  });
});
