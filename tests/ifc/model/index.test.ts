import { describe, expect, it } from 'vitest';
import { applicationName, buildModelIndex, diagnose } from '../../../src/ifc/model';
import { bare, childIds, ifc2x3, ifc4, ifc4x3 } from './helpers';

const byCode = (d: ReturnType<typeof diagnose>) => new Map(d.map((x) => [x.code, x]));

describe('모델 진단', () => {
  it('IFC4: 스키마·작성 프로그램·단위·프록시 비율·미배정·수량 누락·원점 거리', () => {
    const s = ifc4();
    const d = byCode(diagnose(s, { placement: (id) => (id === 350 ? [20_000, 0, 0] : [0, 0, 0]) }));
    expect(d.get('schema')!.detail).toBe('IFC4');
    expect(d.get('application')!.detail).toBe('Hand IFC Writer 1.0');
    expect(d.get('lengthUnit')!.detail).toBe('mm');
    expect(d.has('noUnits')).toBe(false);
    expect(d.has('noProject')).toBe(false);
    // 요소 9개 중 프록시 2개 = 22.2%
    expect(d.get('proxyRatio')).toMatchObject({ level: 'warn', count: 2, detail: '22.2%' });
    expect(d.get('uncontained')).toMatchObject({ level: 'warn', count: 1 });
    // 수량 없는 요소: 슬래브·프록시 2·담기지 않은 벽·보
    expect(d.get('noQuantities')).toMatchObject({ level: 'info', count: 5 });
    expect(d.get('farFromOrigin')).toMatchObject({ level: 'warn', count: 1 });
    expect(d.has('duplicateGuid')).toBe(false);
    // 배치 콜백이 없으면 원점 거리는 보지 않는다
    expect(byCode(diagnose(s)).has('farFromOrigin')).toBe(false);
  });

  it('IFC2X3: 같은 GlobalId, 타입 Qto가 있으면 수량 누락 아님', () => {
    const s = ifc2x3();
    const d = byCode(diagnose(s));
    expect(d.get('schema')!.detail).toBe('IFC2X3');
    expect(d.get('application')!.detail).toBe('Legacy Writer 2.0');
    expect(d.get('lengthUnit')!.detail).toBe('ft');
    expect(d.get('duplicateGuid')).toMatchObject({ level: 'error', count: 2, detail: '1000000000000000000340' });
    expect(d.get('uncontained')!.count).toBe(1);
    expect(d.get('noQuantities')!.count).toBe(2); // 벽 둘은 타입 Qto가 있고 프록시 둘은 없다
  });

  it('프로젝트·단위가 없는 파일, 머리 originating_system으로 작성 프로그램', () => {
    const s = bare();
    const d = byCode(diagnose(s));
    expect(d.get('noProject')!.level).toBe('error');
    expect(d.get('noUnits')!.level).toBe('warn');
    expect(d.get('lengthUnit')!.detail).toBe('m');
    expect(d.get('noQuantities')).toMatchObject({ level: 'warn', count: 2 });
    expect(d.has('application')).toBe(false);
    expect(applicationName(ifc4x3())).toBe('Bridge Tool');
  });
});

describe('모델 색인', () => {
  it('IFC4 색인 한 번에', () => {
    const s = ifc4();
    const m = buildModelIndex(s, { model: 3, name: 'sample4.ifc' });
    expect(m.model).toBe(3);
    expect(m.schema).toBe('IFC4');
    expect(m.name).toBe('Sample Project');
    expect(m.application).toBe('Hand IFC Writer 1.0');
    expect(m.lengthUnit.name).toBe('mm');
    expect(m.lengthUnit.toMetre).toBeCloseTo(0.001, 12);
    // 8차 면적 측정 글의 넓이 단위: 길이가 mm여도 모형이 정한 AREAUNIT(SQUARE_METRE)
    expect(m.areaUnit).toEqual({ name: 'm²', toSquareMetre: 1 });
    expect(m.shift).toEqual([0, 0, 0]);
    expect(m.tree.ids.length).toBe(m.tree.parent.length);
    expect(m.tree.names.length).toBe(m.tree.ids.length);
    expect(m.tree.cls).toBeInstanceOf(Uint16Array);
    expect(childIds(m.tree, 0)[0]).toBe(110);
    expect(m.storeys.map((x) => x.elevation)).toEqual([0, 3]);
    expect(m.types[0]!.name).toBe('Basic Wall 200');
    expect(m.classes.find((c) => c.name === 'IfcDoor')!.count).toBe(1);
    expect(m.layers.map((l) => l.name)).toEqual(['A-DOOR', 'A-WALL']);
    expect(m.diagnostics.find((x) => x.code === 'uncontained')!.count).toBe(1);
    // 이전 가능한 값만(구조화 복제)
    expect(() => structuredClone(m)).not.toThrow();
  });

  it('이름이 비면 파일 이름', () => {
    const m = buildModelIndex(bare(), { model: 1, name: 'bare.ifc' });
    expect(m.name).toBe('bare.ifc');
    expect(m.application).toBeUndefined();
    // 단위 지정이 없으면 속성 칸 Qto와 같은 SI 기본(m²)
    expect(m.areaUnit).toEqual({ name: 'm²', toSquareMetre: 1 });
  });

  it('넓이 단위: 환산 단위(제곱피트)도 속성 칸 Qto와 같은 읽기(8차)', () => {
    const m = buildModelIndex(ifc2x3(), { model: 2 });
    expect(m.areaUnit!.name).toBe('ft²');
    expect(m.areaUnit!.toSquareMetre).toBeCloseTo(0.09290304, 12);
  });
});
