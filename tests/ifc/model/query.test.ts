import { describe, expect, it } from 'vitest';
import type { Filter } from '../../../src/contracts';
import { parsePath } from '../../../src/app/format';
import { colorBy, COUNT_HEADER, invalidateModel, isSpatial, NO_VALUE_LABEL, OTHER_LABEL, pathValue, schedule, search, spatialTree } from '../../../src/ifc/model';
import { FakeStore } from './fakeStore';
import { IFC4_SAMPLE } from './fixtures';
import { ifc2x3, ifc4 } from './helpers';

const ids = (a: Uint32Array) => [...a];

describe('속성 조건 검색', () => {
  const s = ifc4();
  const wall = s.schema.code('IfcWall');
  const ext = (value: string | number | boolean, op: '=' | '!=' = '='): Filter => ({ k: 'prop', pset: 'Pset_WallCommon', prop: 'IsExternal', op, value });

  it('논리 값: 요소가 덮은 값과 타입 값', () => {
    expect(ids(search(s, ext(true)))).toEqual([300]);
    expect(ids(search(s, ext(false)))).toEqual([301, 302]);
    expect(ids(search(s, ext('yes')))).toEqual([300]);
    expect(ids(search(s, ext('FALSE')))).toEqual([301, 302]);
    expect(ids(search(s, ext(true, '!=')))).toEqual([301, 302]);
  });

  it('숫자 비교는 모형 단위(따로 붙은 단위도 맞춘 뒤)', () => {
    const vol = (op: '<' | '>' | '=', value: number | string): Filter => ({ k: 'prop', pset: 'Qto_WallBaseQuantities', prop: 'NetVolume', op, value });
    expect(ids(search(s, vol('>', 2)))).toEqual([300, 301]);
    expect(ids(search(s, vol('<', 2)))).toEqual([302]); // 1.2e9 mm³ = 1.2 m³
    expect(ids(search(s, vol('=', '2.4')))).toEqual([301]);
    // 쉼표가 든 글의 앞 숫자만 읽지 않는다(26차 — 전에는 「2.4,5」가 2.4)
    expect(ids(search(s, vol('=', '2.4,5')))).toEqual([]);
    expect(ids(search(s, vol('>', '2,400')))).toEqual([]);
    expect(ids(search(s, { k: 'prop', pset: 'Custom_Props', prop: 'Width', op: '=', value: 900 }))).toEqual([310]);
    expect(ids(search(s, { k: 'prop', pset: 'Qto_WallBaseQuantities', prop: 'Length', op: '>', value: '3000 mm' }))).toEqual([300, 301]);
  });

  it('글: = 는 대소문자 무시, ~ 는 포함, exists, 아무 세트(*)', () => {
    expect(ids(search(s, { k: 'prop', pset: 'Pset_WallCommon', prop: 'FireRating', op: '=', value: '1H' }))).toEqual([300, 301, 302]);
    expect(ids(search(s, { k: 'prop', pset: 'Custom_Props', prop: 'Finish', op: '=', value: 'oak' }))).toEqual([310]);
    expect(ids(search(s, { k: 'prop', pset: 'Custom_Props', prop: 'Hardware.Handle', op: '~', value: 'LEV' }))).toEqual([310]);
    expect(ids(search(s, { k: 'prop', pset: '*', prop: 'LoadBearing', op: 'exists' }))).toEqual([300, 301, 302]);
  });

  it('이름에 점이 든 세트도 찾는다 — 「세트.속성」 글은 첫 점에서 나뉘어 온다(34차)', () => {
    const dotted = new FakeStore(IFC4_SAMPLE.replace("'Custom_Props'", "'Custom v1.2'"));
    const at = (text: string) => pathValue(dotted, 310, parsePath(text)!)?.label;
    expect(parsePath('Custom v1.2.Width')).toEqual({ pset: 'Custom v1', prop: '2.Width' });
    expect(at('Custom v1.2.Width')).toBe('900 mm');
    // 겹친 속성은 점이 들지 않은 세트에서도, 든 세트에서도 그대로
    expect(at('Custom v1.2.Hardware.Handle')).toBe(pathValue(s, 310, parsePath('Custom_Props.Hardware.Handle')!)?.label);
    expect(ids(search(dotted, { k: 'prop', pset: 'Custom v1', prop: '2.Width', op: '=', value: 900 }))).toEqual([310]);
    // 없는 이름은 그대로 없다
    expect(at('Custom v1.3.Width')).toBeUndefined();
    expect(at('Custom v1.2')).toBeUndefined();
  });

  it('클래스(하위형)·속성·층·논리 조합', () => {
    expect(ids(search(s, { k: 'class', cls: [wall], subtypes: true }))).toEqual([300, 301, 302, 350]);
    expect(ids(search(s, { k: 'attr', name: 'Name', op: '~', value: 'wall' }))).toEqual([301, 302, 350]);
    expect(ids(search(s, { k: 'attr', name: 'Name', op: '=', value: '墙-01' }))).toEqual([300]);
    expect(ids(search(s, { k: 'attr', name: 'GlobalId', op: '=', value: '0000000000000000000310' }))).toEqual([310]);
    expect(ids(search(s, { k: 'attr', name: 'Tag', op: '=', value: 'w2' }))).toEqual([301]);
    expect(ids(search(s, { k: 'storey', ids: [130] }))).toEqual([140, 300, 301, 310, 320, 330, 340]);
    const notExternalWalls: Filter = { k: 'and', of: [{ k: 'class', cls: [wall], subtypes: true }, { k: 'not', of: ext(true) }] };
    expect(ids(search(s, notExternalWalls))).toEqual([301, 302, 350]);
    const either: Filter = { k: 'or', of: [{ k: 'storey', ids: [131] }, { k: 'attr', name: 'Name', op: '=', value: 'Orphan Wall' }] };
    expect(ids(search(s, either))).toEqual([302, 350, 360, 370]);
  });

  it('요소와 공간 구조: 공간 트리를 남김없이 둘로 가르고, 요소에는 공간 구조 요소(IfcSpatialElement·IfcSpatialStructureElement)와 프로젝트가 없다(26차)', () => {
    for (const store of [s, ifc2x3()]) {
      const spatial = ids(search(store, { k: 'tree', spatial: true }));
      const elements = ids(search(store, { k: 'tree', spatial: false }));
      expect([...spatial, ...elements].sort((a, b) => a - b)).toEqual([...spatialTree(store).products]);
      expect([...new Set(spatial.map((id) => store.typeName(id).toUpperCase()))].sort()).toEqual(['IFCBUILDING', 'IFCBUILDINGSTOREY', 'IFCPROJECT', 'IFCSITE', 'IFCSPACE'].filter((c) => spatial.some((id) => store.typeName(id).toUpperCase() === c)));
      expect(elements.some((id) => isSpatial(store, id))).toBe(false);
      expect(elements.length).toBeGreaterThan(0);
    }
    expect(ids(search(s, { k: 'tree', spatial: true }))).toContain(140); // 실
  });

  it('IFC2X3: 타입에서만 온 Pset으로 찾기', () => {
    const s2 = ifc2x3();
    expect(ids(search(s2, { k: 'prop', pset: 'Pset_WallCommon', prop: 'IsExternal', op: '=', value: true }))).toEqual([300, 301]);
    expect(ids(search(s2, { k: 'class', cls: [s2.schema.code('IfcWall')], subtypes: false }))).toEqual([]);
    expect(ids(search(s2, { k: 'class', cls: [s2.schema.code('IfcWall')], subtypes: true }))).toEqual([300, 301]);
  });
});

describe('속성별 색칠', () => {
  const s = ifc4();

  it('논리 값 무리: 개수 순, 값 없음은 맨 끝, 개구부·형상 없는 제품은 뺀다', () => {
    const r = colorBy(s, { pset: 'Pset_WallCommon', prop: 'IsExternal' });
    expect(r.groups.map((g) => [g.label, ids(g.ids)])).toEqual([
      ['FALSE', [301, 302]],
      ['TRUE', [300]],
      [NO_VALUE_LABEL, [140, 310, 320, 340, 350, 360]],
    ]);
    // 28차: 논리 값만 든 결과임을 알려 범례가 속성 칸과 같은 화면 글로 보인다(글 값은 아니다)
    expect(r.logical).toBe(true);
    expect('logical' in colorBy(s, { attr: 'Name' })).toBe(false);
    expect('logical' in colorBy(s, { pset: 'Pset_WallCommon', prop: 'FireRating' })).toBe(false);
  });

  it('일람표도 논리 값만 든 열을 알리고(묶기 열 · 열), 칸 글은 TRUE·FALSE 그대로다(28차)', () => {
    const ext = { pset: 'Pset_WallCommon', prop: 'IsExternal' };
    const flat = schedule(s, { filter: { k: 'class', cls: [s.schema.code('IfcWall')], subtypes: true }, groupBy: [], columns: [{ attr: 'Name' }, ext], sum: [] });
    expect(flat.logical).toEqual([1]);
    expect(new Set(flat.rows.map((r) => r[1]))).toEqual(new Set(['TRUE', 'FALSE', null]));
    const grouped = schedule(s, { filter: { k: 'class', cls: [s.schema.code('IfcWall')], subtypes: true }, groupBy: [ext], columns: [{ attr: 'Name' }, ext], sum: [] });
    expect(grouped.logical).toEqual([0, 2]);
    expect('logical' in schedule(s, { filter: { k: 'class', cls: [s.schema.code('IfcWall')], subtypes: true }, groupBy: [], columns: [{ attr: 'Name' }], sum: [] })).toBe(false);
  });

  it('클래스·재질·층·타입·숫자 Qto', () => {
    const cls = colorBy(s, { cls: true });
    expect(cls.groups[0]!.label).toBe('IfcWall');
    expect(ids(cls.groups[0]!.ids)).toEqual([300, 301, 302, 350]);
    const mat = colorBy(s, { material: 'name' });
    expect(mat.groups[0]).toEqual({ label: 'Basic Wall 200', ids: Uint32Array.from([300, 301, 302]) });
    const th = colorBy(s, { material: 'thickness' });
    expect(th.groups[0]!.label).toBe('200 mm');
    const storey = colorBy(s, { storey: true });
    expect(storey.groups.map((g) => [g.label, g.ids.length])).toEqual([
      ['Level 1', 6],
      ['Level 2', 2],
      [NO_VALUE_LABEL, 1],
    ]);
    const vol = colorBy(s, { qto: 'Qto_WallBaseQuantities', q: 'NetVolume' });
    expect(vol.groups.slice(0, 3).map((g) => g.label)).toEqual(['1.2 m³', '2.4 m³', '3 m³']);
    const type = colorBy(s, { type: true });
    expect(type.groups[0]!.label).toBe('Basic Wall 200');
  });

  it('무리가 많으면 「기타」로 줄인다', () => {
    const r = colorBy(s, { attr: 'Name' }, 3);
    expect(r.groups).toHaveLength(3);
    expect(r.groups[2]!.label).toBe(OTHER_LABEL);
    expect(r.groups.reduce((n, g) => n + g.ids.length, 0)).toBe(9);
  });
});

describe('일람표', () => {
  const s = ifc4();
  const wall = s.schema.code('IfcWall');
  const walls: Filter = { k: 'class', cls: [wall], subtypes: true };

  it('타입별 무리: 합계는 수량과 같고 단위는 모형 단위로 맞춘다', () => {
    const r = schedule(s, {
      filter: walls,
      groupBy: [{ type: true }],
      columns: [{ pset: 'Pset_WallCommon', prop: 'FireRating' }],
      sum: [
        { qto: 'Qto_WallBaseQuantities', q: 'NetVolume' },
        { qto: 'Qto_WallBaseQuantities', q: 'Length' },
      ],
    });
    // 16차: 형식 머리는 고르기·범례와 같은 「형식」(전에는 목록 탭 이름 「타입」)
    expect(r.header).toEqual(['형식', 'Pset_WallCommon.FireRating', 'Qto_WallBaseQuantities.NetVolume (m³)', 'Qto_WallBaseQuantities.Length (mm)', COUNT_HEADER]);
    expect(r.rows).toHaveLength(2);
    expect(r.rows[0]![0]).toBe('Basic Wall 200');
    expect(r.rows[0]![1]).toBe('1h');
    expect(r.rows[0]![2]).toBeCloseTo(3 + 2.4 + 1.2, 9);
    expect(r.rows[0]![3]).toBe(11000);
    expect(r.rows[0]![4]).toBe(3);
    expect(r.rows[1]).toEqual([null, null, null, null, 1]);
    expect(r.totals[0]).toBeNull();
    expect(r.totals[2]).toBeCloseTo(6.6, 9);
    expect(r.totals[3]).toBe(11000);
    expect(r.totals[4]).toBe(4);
  });

  it('무리 없이 제품마다 한 줄, 서로 다른 값은 잇는다', () => {
    const r = schedule(s, { filter: walls, groupBy: [], columns: [{ attr: 'Name' }], sum: [{ qto: 'Qto_WallBaseQuantities', q: 'NetSideArea' }] });
    expect(r.header).toEqual(['Name', 'Qto_WallBaseQuantities.NetSideArea (m²)']);
    expect(r.rows.map((row) => row[0])).toContain('墙-01');
    expect(r.rows).toHaveLength(4);
    expect(r.totals).toEqual([null, 27]);
    const byStorey = schedule(s, { filter: walls, groupBy: [{ storey: true }], columns: [{ attr: 'Name' }], sum: [] });
    const l1 = byStorey.rows.find((row) => row[0] === 'Level 1')!;
    expect(String(l1[1])).toMatch(/Wall-02/);
    expect(String(l1[1])).toMatch(/, /);
  });

  it('편집 뒤 캐시 버리기', () => {
    const before = search(s, { k: 'prop', pset: 'Pset_WallCommon', prop: 'IsExternal', op: '=', value: true });
    invalidateModel(s);
    expect(ids(search(s, { k: 'prop', pset: 'Pset_WallCommon', prop: 'IsExternal', op: '=', value: true }))).toEqual(ids(before));
  });
});
