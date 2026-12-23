/**
 * 관통 자리 찾기(47차): 실제 IFC 글을 읽어 만든 형상에서, 관이 벽·바닥을 지나는 자리와 층·격자·구멍. 하나씩의 셈은 passgeom.test.ts.
 */
import { describe, expect, it, vi } from 'vitest';
import { levelOf, nearAxes, needed, passSheet, runPasses, sizeOf, STATES, tight, type PassAsk, type PassResult, type PassRow } from '../../src/app/pass';
import { named } from '../../src/app/clash';
import { find, sources } from './clashes';
import { file, type Opts, type Part } from './house';

vi.mock('../../src/ifc/geom/jobs', async (load) => (await import('./roomy')).roomy(await load()));

const passes = async (files: Awaited<ReturnType<typeof sources>>, ask: Partial<PassAsk> = {}): Promise<PassResult> => (await runPasses(files, { files: files.length > 1 ? 'across' : 'within', classes: ['', ''], ...ask }, () => undefined, () => false))!;
const mm = (m: number): number => Math.round(m * 1e4) / 10 + 0;
/** 줄마다 관 → 부재, 상태, 크기 */
const told = (r: PassResult): string[] => r.list.map((x) => `${named(r, x.run).name}→${named(r, x.part).name} ${x.doubt ?? x.state} ${sizeOf(x)}`).sort();
const pipe = (g: number, name: string, at: [number, number, number], length: number, round = 55, o: Partial<Part> = {}): Part => ({ g, name, cls: 'IFCPIPESEGMENT', at, turn: 90, round, size: [length, 1, 1], ...o });
/** z로 뻗은 관 */
const UP: Part['axes'] = [[0, 0, 1], [0, 1, 0]];

const BUILDING: Part[] = [
  { g: 20, name: '벽', at: [0, 0, 0], size: [6000, 200, 3000], cuts: [{ g: 520, at: [2900, -50, 900], size: [300, 300, 400] }, { g: 521, at: [4900, -50, 0], size: [900, 300, 2100] }] },
  { g: 21, name: '바닥', cls: 'IFCSLAB', storey: 2, at: [0, 200, -150], size: [6000, 5000, 150], cuts: [{ g: 522, at: [500, 500, -10], size: [400, 400, 200] }] },
];
const PIPES: Part[] = [
  pipe(30, '막힘', [1000, -500, 1000], 1200),
  pipe(31, '빔', [3050, -500, 1100], 1200),
  pipe(32, '걸림', [3180, -500, 1100], 1200),
  { g: 33, name: '덕트', cls: 'IFCDUCTSEGMENT', at: [1500, -500, 2200], size: [400, 1200, 300] },
  pipe(34, '빗금', [4200, -500, 1500], 1700, 55, { turn: 60 }),
  pipe(35, '문 자리', [5300, -500, 1000], 1200),
  pipe(36, '입상관', [700, 900, 500], 4000, 50, { axes: UP }),
  pipe(37, '입상관 2', [2000, 3000, 500], 4000, 50, { axes: UP }),
  pipe(38, '박힌 관', [2500, -500, 500], 600, 25),
  pipe(39, '묻힌 관', [-500, 100, 300], 7000, 25, { turn: 0 }),
  { g: 40, name: '스친 덕트', cls: 'IFCDUCTSEGMENT', at: [3500, -500, 2950], size: [400, 700, 300] },
];
const AXES: Opts['axes'] = [['A', 0, 100, 6000, 100], ['1', 0, 0, 0, 6000], ['2', 6000, 0, 6000, 6000]];
const ALL = ['걸림→벽 short Ø 110 mm', '덕트→벽 none 400 × 300 mm', '막힘→벽 none Ø 110 mm', '문 자리→벽 brim Ø 110 mm', '빔→벽 hole Ø 110 mm', '빗금→벽 none Ø 110 mm', '입상관 2→바닥 none Ø 100 mm', '입상관→바닥 hole Ø 100 mm'];

describe('IFC에서 찾기', () => {
  it('한 파일이든 건축과 설비를 나눈 두 파일이든 같고, 층·격자·높이를 부재의 파일에서 읽는다', async () => {
    const one = await passes(await sources(file([...BUILDING, ...PIPES], { axes: AXES })));
    expect(told(one)).toEqual(ALL);
    expect(one.missed).toEqual({ end: 1, along: 1, edge: 1 });
    const two = await passes(await sources(file(BUILDING, { axes: AXES }), file(PIPES, { unit: 'm' })));
    expect(told(two)).toEqual(ALL);
    const at = (r: PassResult, name: string): PassRow => r.list.find((x) => named(r, x.run).name === name)!;
    for (const r of [one, two]) {
      const [duct, lean, up] = ['덕트', '빗금', '입상관 2'].map((n) => at(r, n));
      expect([duct!.floor?.name, mm(duct!.up), mm(duct!.t), mm(duct!.angle)]).toEqual(['1층', 2350, 200, 0]);
      expect(duct!.axes.map((a) => [a.tag, mm(a.far)])).toEqual([['A', 0], ['1', 1700]]);
      expect([up!.floor?.name, mm(up!.up), mm(up!.t)]).toEqual(['2층', -75, 150]);
      expect(up!.axes.map((a) => [a.tag, mm(a.far)])).toEqual([['1', 2000], ['A', 2900]]);
      // 30° 기울면 폭은 110/cos 30°, 두 면에서 200·tan 30° 어긋난다
      expect([lean!.angle, mm(lean!.w), mm(lean!.h), mm(lean!.slip[0])]).toEqual([expect.closeTo(30, 3), 127, 110, 115.5]);
      expect(needed(lean!, 0.05)).toEqual({ dia: expect.closeTo(0.127 + 0.1155 + 0.1, 4), w: expect.closeTo(0.127 + 0.1155 + 0.1, 4), h: expect.closeTo(0.21, 4) });
      expect(mm(at(r, '빔').gap!)).toBe(95);
      expect([tight(at(r, '빔'), 0.095), tight(at(r, '빔'), 0.1), tight(duct!, 9)]).toEqual([false, true, false]);
      // 층의 차례, 그 안에서 부재의 차례
      expect(r.list.map((x) => x.floor!.name)).toEqual([...Array(6).fill('1층'), ...Array(2).fill('2층')]);
    }
  });

  it('모형을 통째로 돌리거나 옮기거나 기울여도, 점에 바로 적어도 같은 것을 같은 크기로 찾는다', async () => {
    const plain = PIPES.filter((p) => !p.axes && !p.round);
    for (const o of [{ spin: 33.3 }, { spin: 90, move: [4e5, -2e5, 1000] }, { spin: 12, tilt: 20 }, { unit: 'ft' }] as Opts[]) {
      const r = await passes(await sources(file([...BUILDING, ...PIPES], { axes: AXES, ...o })));
      expect(told(r), JSON.stringify(o)).toEqual(ALL);
      expect(r.missed, JSON.stringify(o)).toEqual({ end: 1, along: 1, edge: 1 });
      const duct = r.list.find((x) => named(r, x.run).name === '덕트')!;
      expect([mm(duct.t), mm(duct.angle)]).toEqual([200, 0]);
      // 기울인 모형은 수직축으로 돌린 것이 아니라 높이와 격자가 달라지는 것이 맞다
      if (!o.tilt) expect([mm(duct.up), ...duct.axes.map((a) => mm(a.far))]).toEqual([2350, 0, 1700]);
    }
    const points = await passes(await sources(file([...BUILDING.map((p) => ({ ...p, cuts: undefined })), ...plain], { inPoints: true, spin: 21 })));
    expect(told(points)).toEqual(['덕트→벽 none 400 × 300 mm']);
  });

  it('간섭 찾기와 맞는다: 구멍이 없거나 모자란 것과 지나지 않은 것을 더하면 겹친 짝이고, 구멍을 지나는 것은 겹치지 않는다', async () => {
    let seed = 12;
    const roll = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
    const parts: Part[] = [];
    // 칸마다 벽이나 바닥 하나와, 그 구멍 언저리를 노린 관 하나, 아무 데나 놓은 관과 덕트
    for (let i = 0; i < 40; i++) {
      const [x, y, turn] = [(i % 8) * 6000, Math.floor(i / 8) * 9000, roll(3) * 17];
      const wall = i % 2 === 0;
      const size: [number, number, number] = wall ? [3000, 100 + roll(300), 2500] : [3000, 3000, 100 + roll(300)];
      const cut: [number, number, number] = [600 + roll(1000), wall ? -50 : 600 + roll(1000), wall ? 500 + roll(1000) : -50];
      parts.push({ g: 100 + i, name: `부재${i}`, cls: wall ? 'IFCWALL' : 'IFCSLAB', at: [x, y, wall ? 0 : 1000], turn, size, cuts: [{ g: 700 + i, at: cut, size: wall ? [500, 600, 500] : [500, 500, 600] }] });
      const [c, q] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
      /** 부재의 좌표에서 모형의 자리로 */
      const put = (a: number, b: number, z: number): [number, number, number] => [x + a * c - b * q, y + a * q + b * c, z];
      const [a, b] = [cut[0] + 250 + roll(500) - 250, (wall ? cut[2] : cut[1]) + 250 + roll(500) - 250];
      parts.push(pipe(200 + i * 3, `노린 관${i}`, wall ? put(a, -500, b) : put(a, b, 500), 1500, 20 + roll(80), wall ? { turn: 90 + turn } : { axes: UP }));
      const at: [number, number, number] = wall ? [x + roll(3000), y - 400 - roll(600), roll(2700)] : [x + roll(3000), y + roll(3000), roll(900)];
      const lean = (roll(41) - 20) * (Math.PI / 180);
      parts.push(pipe(201 + i * 3, `관${i}`, at, 600 + roll(1500), 20 + roll(100), wall ? { turn: 70 + roll(40) } : { axes: [[Math.sin(lean), 0, Math.cos(lean)], [Math.cos(lean), 0, -Math.sin(lean)]] }));
      const [w, h, long] = [300 + roll(300), 200 + roll(300), 600 + roll(1500)];
      parts.push({ g: 202 + i * 3, name: `덕트${i}`, cls: 'IFCDUCTSEGMENT', at, size: wall ? [w, long, h] : [w, h, long] });
    }
    const files = await sources(file(parts.filter((p) => p.g < 200)), file(parts.filter((p) => p.g >= 200)));
    const [r, c] = [await passes(files), await find(files)];
    const key = (x: { files: PassResult['files']; file: ArrayLike<number>; id: ArrayLike<number> }, a: number, b: number): string => [a, b].map((e) => `${x.file[e]}:${x.id[e]}`).sort().join();
    const hits = new Set(Array.from({ length: c.count }, (_, i) => key(c, c.row(i).a, c.row(i).b)));
    const by = (...s: string[]): Set<string> => new Set(r.list.filter((x) => s.includes(x.state)).map((x) => key(r, x.run, x.part)));
    const [hit, clear, unsure] = [by('none', 'short'), by('hole'), by('unsure')];
    expect([...hit].filter((k) => !hits.has(k))).toEqual([]);
    expect([...clear].filter((k) => hits.has(k))).toEqual([]);
    const missed = Object.values(r.missed).reduce((a, b) => a + b);
    expect([c.count, hit.size + [...unsure].filter((k) => hits.has(k)).length + missed]).toEqual([c.count, c.count]);
    // 저마다 넉넉히 견줬는지
    expect([hit.size, clear.size, unsure.size, missed]).toEqual([52, 25, 0, 14]);
  });

  it('켜마다 부품으로 나뉜 벽은 전체를 한 줄로, 부품 클래스를 고르면 켜마다 적는다', async () => {
    const text = file(
      [
        { g: 20, name: '벽', bare: true },
        ...[[0, 100], [100, 50], [150, 20]].map(([y, t], i): Part => ({ g: 21 + i, name: `켜${i}`, cls: 'IFCBUILDINGELEMENTPART', storey: 0, at: [0, y!, 0], size: [4000, t!, 3000] })),
        pipe(30, '관', [1000, -500, 1000], 1200),
      ],
      { rels: [['IFCRELAGGREGATES', '@20,(@21,@22,@23)']] },
    );
    const files = await sources(text);
    const r = await passes(files);
    expect([told(r), r.list.map((x) => mm(x.t)), r.own(r.list[0]!.part).length, r.list[0]!.floor?.name]).toEqual([['관→벽 none Ø 110 mm'], [170], 3, '1층']);
    const own = await passes(files, { classes: ['IfcBuildingElementPart', '@mep'] });
    expect(own.list.map((x) => mm(x.t)).sort()).toEqual([100, 20, 50]);
    expect((await passes(files, { classes: ['IfcSlab', '@mep'] })).parts).toBe(0);
  });

  it('벽 속에서 이어진 두 관은 하나로, 문 자리는 확실하지 않음으로, 프록시로 적은 관은 골라야 본다', async () => {
    const files = await sources(
      file(
        [
          { ...BUILDING[0]!, name: '벽' },
          pipe(30, '앞', [1000, -500, 1000], 590),
          pipe(31, '뒤', [1000, 110, 1000], 590),
          pipe(32, '이음', [1000, 85, 1000], 30, 60, { cls: 'IFCPIPEFITTING' }),
          pipe(33, '문 자리', [5300, -500, 1000], 1200),
          { g: 34, name: '프록시', cls: 'IFCBUILDINGELEMENTPROXY', at: [2000, -500, 2000], size: [200, 1200, 200] },
        ],
      ),
    );
    const r = await passes(files);
    expect(told(r)).toEqual(['문 자리→벽 brim Ø 110 mm', '앞→벽 joined Ø 110 mm']);
    const joined = r.list.find((x) => x.also >= 0)!;
    expect([named(r, joined.also).name, mm(joined.t), mm(joined.angle), r.missed]).toEqual(['뒤', 200, 0, { end: 0, along: 1, edge: 0 }]);
    expect(told(await passes(files, { classes: ['IfcWall', 'IfcBuildingElementProxy'] }))).toEqual(['프록시→벽 none 200 × 200 mm']);
  });

  it('CSV: 층·격자·크기·필요한 구멍을 모형 좌표와 함께 적는다', async () => {
    const files = await sources(file(BUILDING, { axes: AXES, move: [100000, 0, 0] }), file(PIPES, { move: [100000, 0, 0] }));
    const r = await passes(files);
    const [head, ...lines] = await passSheet(r, r.list, 0.05, [100, 0, 0].map((v, i) => (i ? files[0]!.place!().index.shift[i]! : files[0]!.place!().index.shift[0] ?? v)), (t) => t);
    const row = (name: string): Record<string, string | number> => Object.fromEntries(lines.find((l) => l.includes(name))!.map((v, i) => [head![i]!, v]));
    expect(head).toHaveLength(31);
    expect(lines.every((l) => l.length === 31)).toBe(true);
    const duct = row('덕트');
    expect([duct['구멍 상태'], duct['층'], duct['층 바닥에서 높이 (mm)'], duct['격자 축 2'], duct['축 2까지 (mm)'], duct['지름 (mm)'], duct['폭 (mm)'], duct['필요한 구멍 폭 (mm)'], duct['필요한 구멍 높이 (mm)'], duct['X (m)'], duct['Y (m)'], duct['Z (m)']]).toEqual(['구멍 없음', '1층', 2350, '1', 1700, '', 400, 500, 400, 101.7, 0.1, 2.35]);
    expect([duct['부재 GlobalId'], duct['설비 GlobalId'], duct['설비 파일']]).toEqual(['0000000000000000000020', '0000000000000000000033', 'f1.ifc']);
    expect([row('빔')['구멍 상태'], row('빔')['구멍 벽까지 (mm)'], row('빔')['필요한 구멍 지름 (mm)']]).toEqual(['구멍 있음', 95, 210]);
  });
});

describe('층과 격자 고르기', () => {
  const floors = [{ node: 1, name: '1층', z: 0 }, { node: 2, name: '2층', z: 3 }, { node: 3, name: '3층', z: 6 }];
  it('층에 들지 않은 부재는 높이로, 가장 낮은 층보다 아래면 그 층에서 잰다', () => {
    expect([-1, 0, 2.9, 3, 9].map((z) => levelOf(floors, null, 1, z))).toEqual([[floors[0], -1], [floors[0], 0], [floors[0], 2.9], [floors[1], 0], [floors[2], 3]].map(([f, up]) => ({ floor: { name: (f as (typeof floors)[0]).name, z: (f as (typeof floors)[0]).z }, up })));
    expect(levelOf([{ node: 1, name: '모름', z: NaN }], null, 1, 0)).toEqual({ floor: null, up: 0 });
  });
  it('가장 가까운 축과, 그와 나란하지 않은 가장 가까운 축. 이름 없는 축은 빼고, 굽은 축은 그려진 선까지 잰다', () => {
    const axis = (tag: string, ...points: number[]) => ({ tag, points });
    const grid = [axis('A', 0, 0, 0, 10, 0, 0), axis('B', 0, 5, 0, 10, 5, 0), axis('1', 0, 0, 0, 0, 10, 0), axis('2', 7, 0, 0, 7, 10, 0), axis(' ', 3, 0, 0, 3, 10, 0)];
    expect(nearAxes(grid, [2.5, 4, 1])).toEqual([{ tag: 'B', far: 1 }, { tag: '1', far: 2.5 }]);
    // 축의 끝을 지난 자리에서도 늘인 선에 수직으로 잰다
    expect(nearAxes(grid, [7.5, 12, 0])).toEqual([{ tag: '2', far: 0.5 }, { tag: 'B', far: 7 }]);
    expect(nearAxes([axis('R', 0, 5, 0, 5, 5, 0, 5, 0, 0)], [2, 4, 0])).toEqual([{ tag: 'R', far: 1 }]);
    expect(Object.keys(STATES)).toHaveLength(4);
  });
});
