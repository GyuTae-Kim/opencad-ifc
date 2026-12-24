/**
 * 겹친 파일을 합치며 같은 건물·대지 묶기(63차 — storeys.ts). 답은 손으로 적거나 파일을 만든 표에서 나오고, 합친 파일은 앱의 파서와 행렬을 쓰지 않는 읽개로 본다
 */
import { describe, expect, it } from 'vitest';
import type { MergeRank, MergeSeat } from '../../../src/contracts';
import { append } from './lengthroster';
import { HERE, merge, notes, turned } from './mergekit';
import { plainArgs } from './plainstep';
import { make, type Floor, type FloorFact, type House, type Made, type Spec } from './storeymake';
import { check, deals } from './storeyround';

const ALL: MergeRank[] = ['site', 'building', 'storey'];
const HALLS: MergeRank[] = ['site', 'building'];
const F = (name: string | null, z = 0, more: Partial<Floor> = {}): Floor => ({ name, z, walls: 1, ...more });
/** 처음 연 파일의 원점에 놓인 대지와 건물(파일의 원점이 달라도) */
const LAND = { name: '대지', spot: [0, 0, 0] as [number, number, number] };
const H = (name: string, floors: Floor[], more: Partial<House> = {}): House => ({ name, z: 0, spot: [0, 0, 0], floors, ...more });
type Pick = [file: number, place: string, to: number, place: string | null];

/** 표로 만든 파일들을 묶어 합친다. picks는 「파일의 것 → 앞 파일의 것(null이면 묶지 않음)」의 이름이다 */
const joined = async (specs: Spec[], join: readonly MergeRank[] = ALL, picks: Pick[] = [], seats: MergeSeat[] = []) => {
  const seat = specs.slice(1).map((_, i) => seats[i] ?? HERE);
  const files = specs.map((s, i) => make({ ...s, seat: i ? seat[i - 1] : undefined }));
  const all = (f: Made): FloorFact[] => [...f.halls, ...f.floors];
  const guid = (i: number, name: string): string => all(files[i]!).find((f) => f.name === name)!.guid;
  const m = await check(files, seat, {}, undefined, new Map(picks.map(([i, a, j, b]) => [guid(i, a), b === null ? '' : guid(j, b)])), join);
  const places = [...m.now.halls, ...m.now.floors];
  const name = (g: string): string => (g === 'P' ? '프로젝트' : places.find((p) => p.guid === g)!.name);
  return {
    ...m,
    /** 남은 것마다 「바깥 › 이름」과 바로 든 요소의 수 */
    tree: places.map((p) => [`${m.now.parents(p).map(name)} › ${p.name}`, m.now.walls.filter((w) => w.floor === p.guid).length]),
    says: m.parts.map((p) => notes(p.notes)),
    detail: (code: string, i = 0): string | undefined => m.parts[i]!.notes.find((n) => n.code === code)?.detail,
  };
};

describe('같은 건물·대지 묶기(63차)', () => {
  const arch: Spec = { mark: 0, lands: [{ name: '대지', geo: [135000, 457200] }], houses: [H('본관', [F('1층', 0, { walls: 2 }), F('2층', 3000)], { sets: [['개요', 100]], address: '가 1' })] };
  // 구조: 이름과 자리가 같은 건물에 기초 둘이 바로 담겼다. 단위도 모형의 원점도 다르다
  const frame: Spec = { mark: 1, unit: 'm', spin: 30, move: [5000, 100, 40], lands: [LAND], houses: [H('본관', [F('1층'), F('2층', 3000), F('지붕', 6000)], { walls: 2, stuff: 300, tags: true, sets: [['개요', 100], ['구조 개요', 7]], note: '골조' })] };
  // 설비: 이름이 다르고 500 mm 옆, 200 mm 아래에 놓였다
  const pipes: Spec = { mark: 2, unit: 'ft', lands: [{ name: 'Site' }], houses: [H('Building', [F('1F', 200), F('2F', 3200)], { spot: [500, 0, -200], turn: 90, walls: 1, address: '나 2' })] };

  it('건축을 열고 구조와 설비를 겹치면 건물 하나 밑에 층이 모이고, 요소는 제자리에 있다', async () => {
    const m = await joined([arch, frame, pipes], ALL, [[2, 'Site', 0, '대지'], [2, 'Building', 0, '본관'], [2, '1F', 0, '1층'], [2, '2F', 0, '2층']]);
    expect(m.tree).toEqual([['프로젝트 › 대지', 0], ['대지 › 본관', 3], ['본관 › 1층', 4], ['본관 › 2층', 3], ['본관 › 지붕', 1]]);
    expect(m.says[0]).toMatchObject({ '건물 group': 2, '건물 groupText': 1, group: 2, 'group.of': 1, apartNew: 1 });
    expect(m.says[0]!.groupEmpty).toBeUndefined();
    expect(m.detail('groupText')).toBe('IfcBuilding 본관 Description');
    expect(m.says[1]).toMatchObject({ '건물 group': 2, '건물 groupPick': 2, '건물 groupLevel': 1, '건물 groupText': 1, group: 2, groupPick: 2 });
    // √(500² + 200²)
    expect(m.detail('groupLevel', 1)).toBe('IfcBuilding Building 538.516 mm');
    // 설비의 층 높이는 -200 + 200이라 같은 높이다
    expect(m.says[1]!.groupLevel).toBeUndefined();
    const main = m.now.halls.find((h) => h.name === '본관')!;
    expect([...main.sets].sort()).toEqual([['개요', [100]], ['구조 개요', [7]], ['재질', [300]]]);
    // 문서·계통·참조
    expect(main.links.length).toBe(3);
  });

  it('돌리고 옮긴 셈의 끝자리(1 nm보다 작은 높이)는 창에서 0으로 말한다', async () => {
    // 겹쳐 저장했던 파일을 다시 열면 층의 높이가 0이 아니라 1e-10 m쯤으로 적혀 있을 수 있다
    const again: Spec = { mark: 0, unit: 'in', lands: [LAND], houses: [H('본관', [F('1층', 4e-7)])] };
    const m = await joined([again, { mark: 1, lands: [LAND], houses: [H('본관', [F('1F', 254)])] }], ALL, [[1, '1F', 0, '1층']]);
    expect(m.detail('groupLevel')).toBe('1F 10 → 0 in');
  });

  it('건물·대지만 묶으면 층은 파일마다 남고, 앞 건물의 높이가 다르면 Elevation을 그만큼 다시 적는다', async () => {
    const m = await joined([arch, pipes], HALLS, [[1, 'Site', 0, '대지'], [1, 'Building', 0, '본관']]);
    expect(m.tree).toEqual([['프로젝트 › 대지', 0], ['대지 › 본관', 1], ['본관 › 1층', 2], ['본관 › 2층', 1], ['본관 › 1F', 1], ['본관 › 2F', 1]]);
    // 설비 건물의 0은 앞 건물에서 -200 mm다: 200 → 0, 3200 → 3000
    expect(m.now.floors.map((f) => Math.round(f.rise * 1e6) / 1e6 + 0)).toEqual([0, 3000, 0, 3000]);
    expect(m.detail('groupRise')).toBe('1F 200 → 0 mm, 2F 3200 → 3000 mm');
    expect(m.says[0]).toEqual({ '건물 group': 2, '건물 groupPick': 2, '건물 groupLevel': 1, '건물 groupText': 1, '건물 groupSeat': m.says[0]!['건물 groupSeat'], groupRise: 2, length: m.says[0]!.length });
    // 배치가 없는 건물의 층은 파일을 옮긴 만큼 올려 적는다
    const bare: Spec = { mark: 1, lands: [{ name: '대지' }], houses: [{ name: '본관', z: 0, bare: true, floors: [F('1층', 0, { seat: 'none' }), F('2층', 3000, { seat: 'none' })] }] };
    const up = await joined([arch, bare], HALLS, [[1, '본관', 0, '본관']], [turned(0, [0, 0, 1.5])]);
    expect(up.now.floors.map((f) => f.rise)).toEqual([0, 3000, 1500, 4500]);
    expect(up.says[0]).toMatchObject({ groupRise: 2 });
    expect(up.says[0]!.groupShift).toBeUndefined();
    // 옮긴 높이를 적었으므로 못 적는다는 말도 없다
    expect(up.says[0]!.storey).toBeUndefined();
    expect((await joined([arch, bare], ['storey'], [], [turned(0, [0, 0, 1.5])])).says[0]).toMatchObject({ liftHall: 1 });
  });

  it('자리가 5 mm보다 멀거나, 적힌 기준 높이·위경도·대지가 다르거나, 이름이 같은 건물이 둘이면 저절로 묶지 않고 까닭을 말한다', async () => {
    const base: Spec = { mark: 0, lands: [{ name: '대지', geo: [135000, 457200] }], houses: [H('본관', [], { datum: 35200 })] };
    const at = async (houses: House[], land: object = {}): Promise<Record<string, number | undefined>> => {
      const { '건물 groupSeat': _, ...more } = (await joined([base, { mark: 1, lands: [{ name: '대지', ...land }], houses }], HALLS)).says[0]!;
      return more;
    };
    const both = { '건물 group': 2 };
    const one = { '건물 group': 1, '건물 group.of': 1 };
    // 3·4·0의 거리는 5 mm지만 축마다 견준다
    expect(await at([H('본관 ', [], { spot: [5, -5, 5], datum: 35205 })], { geo: [135000.9, 457199.1] })).toEqual({ ...both, '건물 groupText': 2 });
    expect(await at([H('본관', [], { spot: [6, 0, 0] })])).toEqual({ ...one, '건물 apartLevel': 1 });
    expect(await at([H('본관', [], { spot: [0, 0, 6] })])).toEqual({ ...one, '건물 apartLevel': 1 });
    expect(await at([H('본관', [], { datum: 35206 })])).toEqual({ ...one, '건물 apartSaid': 1 });
    expect(await at([H('본관', [])], { geo: [135002, 457200] })).toEqual({ '건물 group': 1, '건물 group.of': 1, '건물 apartSaid': 1, '건물 groupEmpty': 1 });
    expect(await at([H('본관', []), H('본관', [], { spot: [2, 0, 0] })])).toEqual({ '건물 group': 1, '건물 group.of': 2, '건물 apartTwice': 2 });
    expect(await at([H('본관', [], { bare: true })])).toEqual({ ...one, '건물 apartHigh': 1 });
    expect(await at([H('본관', [], { kind: 'PARTIAL' }), H('', [])])).toEqual({ '건물 group': 1, '건물 group.of': 2, '건물 apartPart': 1, '건물 apartBlank': 1 });
    // 대지가 다른 대지에 묶이면 그 건물은 이름과 자리가 같아도 묶지 않는다
    const lands: Spec = { ...base, lands: [{ name: '대지' }, { name: '옆 대지', spot: [9000, 0, 0] }] };
    const m = await joined([lands, { mark: 1, lands: [{ name: '옆 대지', spot: [9000, 0, 0] }], houses: [H('본관', [])] }], HALLS);
    expect(m.says[0]).toMatchObject({ ...one, '건물 apartHouse': 1 });
    const far = await joined([base, { mark: 1, lands: [{ name: '대지' }], houses: [H('본관', [], { spot: [1200, 0, 0] })] }], HALLS);
    expect(far.detail('apartLevel')).toBe('IfcBuilding 본관 1200 mm');
  });

  it('건물이 묶이면 그 층은 그 건물의 층하고만 저절로 묶이고, 묶지 않기로 고른 건물은 층까지 따로 둔다', async () => {
    const base: Spec = { mark: 0, houses: [H('본관', [F('1층'), F('2층', 3000)])] };
    // 별관의 2층은 이름과 높이가 맞는 층이 하나뿐이지만 본관의 층이다
    const two: Spec = { mark: 1, houses: [H('본관', [F('1층')]), H('별관', [F('1층'), F('2층', 3000)], { spot: [20000, 0, 0] })] };
    const m = await joined([base, two]);
    expect(m.tree).toEqual([['프로젝트 › 대지', 0], ['대지 › 본관', 0], ['대지 › 별관', 0], ['본관 › 1층', 2], ['본관 › 2층', 1], ['별관 › 1층', 1], ['별관 › 2층', 1]]);
    expect(m.says[0]).toMatchObject({ group: 1, 'group.of': 2, apartHouse: 2 });
    // 층만 묶으면 60차와 같다
    expect((await joined([base, two], ['storey'])).says[0]).toMatchObject({ group: 2, 'group.of': 1, groupHouse: 1 });
    // 이름 없는 건물에 묶은 건물의 층도 다른 건물의 층과 섞이지 않는다
    const blank = await joined([{ mark: 0, houses: [H('', [F('1층')], { land: null })] }, two], ALL, [[1, '본관', 0, '']]);
    expect(blank.tree).toEqual([['프로젝트 › 대지', 0], ['프로젝트 › ', 0], ['대지 › 별관', 0], [' › 1층', 2], ['별관 › 1층', 1], ['별관 › 2층', 1]]);
    // 저절로 맞는 건물을 묶지 않기로 하면 그 층도 남는다. 별관의 층은 60차처럼 맞는 층이 하나뿐이라 묶이고, 건물 이름이 다르다고 말한다
    const not = await joined([base, two], ALL, [[1, '본관', 0, null]]);
    expect(not.says[0]).toMatchObject({ '건물 group': 1, '건물 apartPick': 1, group: 2, 'group.of': 1, apartHouse: 1, groupHouse: 2 });
    expect(not.tree.filter(([name]) => name === '대지 › 본관').length).toBe(2);
    expect(not.parts[0]!.loose!.filter((l) => l.auto).map((l) => [l.name, !!l.to])).toEqual([['대지', true], ['본관', false]]);
  });

  it('꼭 겹친 꼴: 같은 표의 파일 둘은 모두 묶여 요소만 더해지고, 돌려 맞춘 자리에서 제자리로 온 건물도 묶인다', async () => {
    const same = (mark: number, more: Partial<Spec> = {}): Spec => ({ mark, lands: [{ ...LAND, walls: 1 }], houses: [H('본관', [F('1층'), F('2층', 3000)], { walls: 1 })], ...more });
    const m = await joined([same(0), same(1), same(2, { unit: 'in', spin: 77, move: [312345678.25, 4123456789.5, 45678.125], wcs: [1000, -500, 250] })], ALL, [], [HERE, turned(133, [-12, 40, 3])]);
    expect(m.tree).toEqual([['프로젝트 › 대지', 3], ['대지 › 본관', 3], ['본관 › 1층', 3], ['본관 › 2층', 3]]);
    // 배치까지 같으면 자리를 다시 적지 않는다
    expect(m.says[0]).toEqual({ '건물 group': 2, group: 2 });
    // 파일의 차례를 바꿔도 요소마다의 층과 자리가 같다
    const swap = await joined([same(0), same(2, { unit: 'in', spin: 77 }), same(1)], ALL, [], [turned(133, [-12, 40, 3]), HERE]);
    const placed = (x: typeof m): unknown[] => x.now.walls.map((w) => [w.name.slice(0, 2), w.floor, w.at.map((v) => Math.round(v * 1e3) / 1e3 + 0)]).sort();
    expect(placed(swap)).toEqual(placed(m));
  });

  it('형상이 있거나 옮길 줄 모르는 관계가 있거나 안에 든 건물은 고를 수 없고, 함께 옮길 수 없는 세트가 있으면 묶지 않는다', async () => {
    const base: Spec = { mark: 0, lands: [{ name: '대지' }], houses: [H('본관', [F('1층')], { sets: [['개요', 100]] }), H('나래', [], { inside: 0, kind: 'PARTIAL' })] };
    const other: Spec = { mark: 1, bundled: 'whole', lands: [{ name: '대지', shape: true }], houses: [H('A', [], { odd: true }), H('B', [], { off: true }), H('C', [F('1층')], { sets: [['개요', 100], ['넓이', 5]] }), H('D', [F('1층')], { inside: 2, kind: 'PARTIAL', spot: [5000, 0, 0] })] };
    const m = await joined([base, other], HALLS, [[1, '대지', 0, '대지'], [1, 'A', 0, '본관'], [1, 'B', 0, '본관'], [1, 'C', 0, '본관'], [1, 'D', 0, '본관']]);
    expect(m.parts[0]!.loose!.map((l) => [l.name, l.stuck, l.detail ?? l.failed])).toEqual([['대지', 'shape', undefined], ['A', 'link', 'IfcRelDefinesByType'], ['B', 'loose', undefined], ['C', undefined, 'IfcRelDefinesByProperties'], ['D', 'inner', undefined]]);
    expect(m.says[0]).toMatchObject({ '건물 group': 0, '건물 group.of': 5 });
    // 세트를 하나씩 단 파일이면 묶이고, 안의 건물은 그 밑으로 따라간다. 앞 파일의 안의 건물은 고를 수 없다
    const ok = await joined([base, { ...other, bundled: false }], HALLS, [[1, 'C', 0, '본관'], [1, 'A', 0, '나래']]);
    expect(ok.tree.filter(([name]) => /D|A$/.test(String(name)))).toEqual([['대지 › A', 0], ['본관 › D', 0], ['D › 1층', 1]].map(([a, b]) => [a, b]));
    expect(ok.says[0]).toMatchObject({ '건물 group': 1, '건물 groupPick': 1 });
  });

  it('대지가 없는 파일의 건물은 대지 밑의 건물에 묶이고, 거꾸로는 골라야 묶이며 대지에 들지 않게 됨을 말한다', async () => {
    const [bare, under]: Spec[] = [{ mark: 0, site: false, houses: [H('본관', [F('1층')])] }, { mark: 1, lands: [{ name: '대지' }], houses: [H('본관', [F('1층')])] }] as [Spec, Spec];
    const flip = (s: Spec, mark: number): Spec => ({ ...s, mark });
    expect((await joined([flip(under!, 0), flip(bare!, 1)])).tree).toEqual([['프로젝트 › 대지', 0], ['대지 › 본관', 0], ['본관 › 1층', 2]]);
    expect((await joined([bare!, under!], HALLS)).says[0]).toMatchObject({ '건물 group': 0, '건물 group.of': 2, '건물 apartNew': 1, '건물 apartHouse': 1 });
    const m = await joined([bare!, under!], ALL, [[1, '본관', 0, '본관']]);
    expect(m.tree).toEqual([['프로젝트 › 대지', 0], ['프로젝트 › 본관', 0], ['본관 › 1층', 2]]);
    expect(m.says[0]).toMatchObject({ '건물 groupBare': 1, '건물 groupEmpty': 1, group: 1 });
    expect(m.detail('groupEmpty')).toBe('IfcSite 대지');
  });

  it('층의 Elevation은 길이 단위를 바꿔 적고, 교량 같은 다른 시설은 묶지 않는다. 묶인 건물의 주소는 남지 않는다', async () => {
    const m = await joined([{ mark: 0, houses: [H('본관', [], { spot: [0, 0, 100] })] }, { mark: 1, unit: 'm', houses: [H('본관', [F('2층', 3000)], { spot: [0, 0, 1100], address: '나 2' })] }], HALLS, [[1, '본관', 0, '본관']]);
    // 1100 + 3000 - 100
    const floor = m.list.find((p) => p.type === 'IFCBUILDINGSTOREY')!;
    expect(plainArgs(floor)[9]).toBe('4000.');
    expect(m.list.some((p) => p.type === 'IFCPOSTALADDRESS')).toBe(false);
    const bridge = (mark: number): string => append(make({ mark, schema: 'IFC4X3_ADD2', site: false, houses: [] }).text, `#90001=IFCBRIDGE('${mark}${'9'.repeat(21)}',$,'다리',$,$,$,$,$,.ELEMENT.,.ARCHED.);`);
    expect(notes((await merge(bridge(0), [[bridge(1)]], { join: ALL })).parts[0]!.notes)).toEqual({ '건물 group': 0, group: 0 });
  });

  it('배치가 없는 건물은 옮긴 자리를 배치로 받고, 건물 없이 붙은 층은 Elevation을 옮긴 만큼 다시 적는다(65차)', async () => {
    const arch: Spec = { mark: 0, lands: [LAND], houses: [H('본관', [F('1층'), F('2층', 3000)])] };
    // 구조: m로 적었고 건물에도 층에도 배치가 없다. 1.5 m 올려 겹쳤다
    const frame: Spec = { mark: 1, unit: 'm', lands: [{ name: '구조' }], houses: [{ name: '별동', z: 0, bare: true, floors: [F('1F', 0, { seat: 'none' }), F('2F', 3000, { seat: 'none' })] }] };
    // 설비: ft로 적었고 층이 프로젝트에 바로 붙어 있다. 0.5 m 내려 겹쳤다
    const pipes: Spec = { mark: 2, unit: 'ft', site: false, houses: [{ name: null, z: 0, floors: [F('B1', -3000), F('M1', 609.6, { seat: 'none' })] }] };
    const said = (m: Awaited<ReturnType<typeof joined>>): string[] => m.list.filter((p) => p.type === 'IFCBUILDINGSTOREY').map((p) => plainArgs(p)[9]!);
    for (const join of [[], ALL]) {
      const m = await joined([arch, frame, pipes], join, [], [turned(0, [0, 0, 1.5]), turned(0, [0, 0, -0.5])]);
      // 건물의 0이 1500으로 올라갔으므로 구조 층의 Elevation은 적힌 그대로다. 설비는 -3000 - 500, 609.6 - 500
      expect(said(m)).toEqual(['0.', '3000.', '0.', '3000.', '-3500.', '109.6']);
      expect(m.listed).toEqual({ '1층': 0, '2층': 3000, '1F': 1500, '2F': 4500, B1: -3500, M1: 109.6 });
      expect(m.says[0]).toMatchObject({ liftHall: 1 });
      expect(m.detail('liftHall')).toBe('별동');
      expect(m.says[1]).toMatchObject({ liftRise: 2 });
      expect(m.detail('liftRise', 1)).toBe('B1 -3000 → -3500 mm, M1 609.6 → 109.6 mm');
      for (const n of m.says) expect(n.storey).toBeUndefined();
    }
    // 옆으로만 옮기거나 겹친 그대로면 적지 않는다
    const flat = await joined([arch, frame, pipes], [], [], [turned(90, [4, 2, 0])]);
    expect(said(flat)).toEqual(['0.', '3000.', '0.', '3000.', '-3000.', '609.6']);
    for (const n of flat.says) expect(Object.keys(n).filter((c) => /^lift|^storey/.test(c))).toEqual([]);
    // 층의 배치가 모두 0에 있고 요소가 높이를 싣는 파일: 옮기면 층의 배치도 0이 아니게 되어, 다시 열면 배치의 높이로 읽힌다
    const carried = await joined([arch, { ...pipes, houses: [{ name: null, z: 0, floors: [F('B1', -3000, { seat: 'flat' }), F('M1', 600, { seat: 'flat' })] }] }], [], [], [turned(0, [0, 0, 1.5])]);
    expect(carried.says[0]).toMatchObject({ liftRise: 2, storey: 2 });
    expect(carried.detail('storey')).toBe('B1 -1500 → 1500 mm, M1 2100 → 1500 mm');
  });

  it('건물 없이 붙은 층은 파일이 달라도 한데 읽히므로, 앞에 담은 층의 높이가 달라지는 것도 말한다(65차)', async () => {
    const free = (mark: number, floors: Floor[], unit: Spec['unit'] = 'mm'): Spec => ({ mark, unit, site: false, houses: [{ name: null, z: 0, floors }] });
    // 층의 배치는 0에 있고 Elevation만 적힌 파일과, 층의 배치가 높이를 싣는 파일
    const [flat, seated] = [free(0, [F('B1', -250, { seat: 'flat' })]), free(1, [F('RF', 3000)], 'm')];
    const last = free(2, [F('M1', 600, { seat: 'flat' })], 'ft');
    for (const join of [[], ALL]) {
      const m = await joined([flat, seated, last], join);
      // 층 하나의 배치가 높이를 실으면 모두 배치에서 읽는다: B1은 0, M1도 0. 이미 말한 B1은 셋째 파일에서 다시 말하지 않는다
      expect(m.listed).toEqual({ B1: 0, RF: 3000, M1: 0 });
      expect([m.detail('storey'), m.detail('storey', 1)]).toEqual(['B1 -250 → 0 mm', 'M1 600 → 0 mm']);
      const back = await joined([{ ...seated, mark: 0, unit: 'mm' }, { ...flat, mark: 1 }], join);
      expect([back.listed, back.detail('storey')]).toEqual([{ RF: 3000, B1: 0 }, 'B1 -250 → 0 mm']);
      // 배치가 모두 0에 있는 파일끼리는 Elevation으로 읽히고, 건물에 든 층은 다른 파일의 층과 섞이지 않는다
      const calm = await joined([flat, { ...flat, mark: 1 }, { mark: 2, lands: [LAND], houses: [H('본관', [F('1층', 900, { seat: 'flat' })])] }], join.filter((r) => r !== 'storey'));
      for (const n of calm.says) expect([n.storey, n.groupShift]).toEqual([undefined, undefined]);
    }
  });

  it('대지·건물·층을 무작위로 지은 파일 둘셋을 묶어도 요소마다의 층과 자리, 남는 것마다의 세트와 관계와 바깥, 층의 높이, 창이 말하는 수가 표와 같다', async () => {
    const sum: Record<string, number> = {};
    for (let seed = 1; seed <= 200; seed++) await deals(seed, sum, seed % 2 === 0, true);
    expect(['벌', '요소', '묶은 건물·대지', '따로 둔 건물·대지', '묶은 층', '따로 둔 층', '층 높이', '견주지 않은 층 높이'].map((k) => sum[k])).toMatchInlineSnapshot(`
      [
        200,
        2823,
        73,
        441,
        131,
        509,
        1326,
        8,
      ]
    `);
    const apart = ['New', 'Level', 'Said', 'Twice', 'Blank', 'High', 'Part', 'House', 'Shape', 'Link', 'Pick'].map((k) => `건물 apart${k}`);
    const group = ['Pick', 'Level', 'House', 'Bare', 'Set', 'Text', 'Seat', 'Empty'].map((k) => `건물 group${k}`);
    for (const key of [...apart, ...group, 'groupRise', 'groupShift', '건물·대지: 묶지 않기로 고름: free(권함)', '건물·대지: 고른 층: picked(권함)', '다른 등급의 것을 고름', '돌아간 건물·대지', '배치 없는 것', '바로 담긴 요소', '재질', '주소', '빈 주소', '기준 높이', '위도·경도', '대지의 배치에 놓인 건물', '대지 없이 프로젝트에 붙은 건물', '부분 건물', '건물 안의 건물', '대지 여럿', '측량 좌표', '문맥의 좌표계', '단위가 다른 파일', 'IFC2X3', 'IFC4', 'IFC4X3_ADD2']) expect([key, sum[key] ?? 0]).not.toEqual([key, 0]);
  });
});
