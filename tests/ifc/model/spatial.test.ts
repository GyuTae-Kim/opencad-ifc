import { describe, expect, it } from 'vitest';
import { TREE_HAS_GEOMETRY, TREE_OPENING, TREE_SPACE, TREE_SPATIAL } from '../../../src/contracts';
import { storeyHeights } from '../../../src/ifc/model/spatial';
import { classList, containerOf, layerList, spatialTree, storeyOf, typeList, UNASSIGNED_CLS, UNASSIGNED_NAME } from '../../../src/ifc/model';
import { FakeStore } from './fakeStore';
import { IFC4_SAMPLE } from './fixtures';
import { bare, childIds, ifc2x3, ifc4, ifc4x3, nodeOfId } from './helpers';

describe('공간 트리(IFC4)', () => {
  const s = ifc4();
  const st = spatialTree(s);
  const t = st.tree;

  it('프로젝트 → 대지 → 건물 → 층(높이순)', () => {
    expect(t.ids[0]).toBe(100);
    expect(t.parent[0]).toBe(-1);
    expect(childIds(t, 0)[0]).toBe(110);
    expect(childIds(t, nodeOfId(t, 110))).toEqual([120]);
    // 관계에는 (#131, #130) 순서로 적혔지만 높이순으로 놓는다
    expect(childIds(t, nodeOfId(t, 120))).toEqual([130, 131]);
    expect(t.names[nodeOfId(t, 130)]).toBe('Level 1');
  });

  it('층 밑: 실이 먼저, 요소는 클래스·이름 순. 문은 담긴 층에, 개구부는 벽 밑에', () => {
    const l1 = childIds(t, nodeOfId(t, 130));
    expect(l1[0]).toBe(140);
    expect(new Set(l1)).toEqual(new Set([140, 300, 301, 310, 320, 340]));
    expect(l1.indexOf(340)).toBeLessThan(l1.indexOf(310)); // IFCBUILDINGELEMENTPROXY < IFCDOOR
    expect(childIds(t, nodeOfId(t, 300))).toEqual([330]);
    expect(childIds(t, nodeOfId(t, 131))).toEqual([360, 302]); // IFCBEAM < IFCWALL
    // IFC4 IfcRelNests: 보에 끼운 프록시
    expect(childIds(t, nodeOfId(t, 360))).toEqual([370]);
  });

  it('플래그: 공간·실·개구부·형상', () => {
    const f = (id: number) => t.flags[nodeOfId(t, id)]!;
    expect(f(100) & TREE_SPATIAL).toBeTruthy();
    expect(f(130) & TREE_SPATIAL).toBeTruthy();
    expect(f(140) & TREE_SPACE).toBeTruthy();
    expect(f(140) & TREE_HAS_GEOMETRY).toBeTruthy();
    expect(f(330) & TREE_OPENING).toBeTruthy();
    expect(f(310) & TREE_OPENING).toBe(0); // 채움 요소(문)는 개구부가 아니다
    expect(f(300) & TREE_HAS_GEOMETRY).toBeTruthy();
    expect(f(370) & TREE_HAS_GEOMETRY).toBe(0);
    expect(f(300) & TREE_SPATIAL).toBe(0);
  });

  it('담기지 않은 요소는 「미배정」', () => {
    expect(st.unassigned).toBeGreaterThan(0);
    expect(t.ids[st.unassigned]).toBe(0);
    expect(t.cls[st.unassigned]).toBe(UNASSIGNED_CLS);
    expect(t.names[st.unassigned]).toBe(UNASSIGNED_NAME);
    expect(t.parent[st.unassigned]).toBe(0);
    expect(childIds(t, st.unassigned)).toEqual([350]);
    expect(st.unassignedIds).toEqual([350]);
  });

  it('연결 목록이 parent와 맞고 모든 제품이 한 번씩', () => {
    for (let n = 0; n < t.ids.length; n++) for (const c of childIds(t, n).map((id) => nodeOfId(t, id))) expect(t.parent[c]).toBe(n);
    const ids = [...t.ids].filter(Boolean);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(16); // 공간 6(프로젝트 포함) + 요소 9 + 개구부 1
  });

  it('층 목록(높이 m)', () => {
    expect(st.storeys.map((r) => [r.id, r.name, r.elevation])).toEqual([
      [130, 'Level 1', 0],
      [131, 'Level 2', 3],
    ]);
    expect(st.storeys[1]!.node).toBe(nodeOfId(t, 131));
  });

  it('요소의 층·담은 공간', () => {
    expect(storeyOf(s, 330)).toBe(130); // 개구부 → 벽 → 층
    expect(storeyOf(s, 370)).toBe(131); // 끼운 요소 → 보 → 층
    expect(storeyOf(s, 350)).toBe(0);
    expect(containerOf(s, 300)).toBe(130);
    expect(containerOf(s, 330)).toBe(130);
    expect(containerOf(s, 131)).toBe(120);
    expect(containerOf(s, 350)).toBe(0);
  });

  it('타입·클래스 목록', () => {
    const types = typeList(s);
    expect(types).toHaveLength(1);
    expect(types[0]!.id).toBe(500);
    expect(types[0]!.name).toBe('Basic Wall 200');
    expect([...types[0]!.instances]).toEqual([300, 301, 302]);
    const classes = classList(s, st.products);
    const wall = classes.find((c) => c.name === 'IfcWall')!;
    expect(wall.count).toBe(4);
    expect(wall.cls).toBe(s.schema.code('IfcWall'));
    expect(classes.find((c) => c.name === 'IfcBuildingElementProxy')!.count).toBe(2);
  });

  it('표현 층: 표현·사상 표현·형상 항목에서 제품으로', () => {
    const layers = layerList(s);
    expect(layers.map((l) => l.name)).toEqual(['A-DOOR', 'A-WALL']);
    expect([...layers[1]!.elements]).toEqual([300, 301, 302, 350]);
    expect([...layers[0]!.elements]).toEqual([310]);
  });
});

describe('공간 트리(IFC2X3·IFC4X3·프로젝트 없음)', () => {
  it('IFC2X3: 피트 층 높이를 미터로', () => {
    const st = spatialTree(ifc2x3());
    expect(st.storeys.map((r) => [r.name, r.elevation])).toEqual([
      ['Ground', 0],
      ['First', expect.closeTo(3.048, 9)],
    ]);
    expect(st.unassignedIds).toEqual([341]);
  });

  it('IFC4X3: 시설(교량)과 시설 부분(상판)을 건물·층처럼', () => {
    const s = ifc4x3();
    const st = spatialTree(s);
    const t = st.tree;
    expect(childIds(t, nodeOfId(t, 110))).toEqual([120]);
    expect(childIds(t, nodeOfId(t, 120))).toEqual([130]);
    expect(childIds(t, nodeOfId(t, 130))).toEqual([140]);
    expect(t.flags[nodeOfId(t, 120)]! & TREE_SPATIAL).toBeTruthy();
    expect(st.storeys.map((r) => r.id)).toEqual([130]);
    expect(Number.isNaN(st.storeys[0]!.elevation)).toBe(true); // Elevation 속성이 없고 배치도 모른다
    expect(storeyOf(s, 140)).toBe(130);
    expect(st.unassigned).toBe(-1);
  });

  it('IFC4X3: 배치 콜백이 있으면 시설 부분 높이를 배치에서', () => {
    const s = ifc4x3();
    const st = spatialTree(s, { placement: (id) => (id === 130 ? [0, 0, 12.5] : null) });
    expect(st.storeys[0]!.elevation).toBe(12.5);
  });

  it('층에 적힌 높이(73차 — 단면 DXF): 층 목록의 높이와, 건물의 0.00에 Elevation을 더한 것을 함께', () => {
    // 건물을 10 m 들어 올렸고, 2층의 배치(13.2)는 Elevation(3000 mm)과 200 mm 다르다
    const s = ifc4();
    spatialTree(s, { placement: (id) => ({ 120: [0, 0, 10], 130: [0, 0, 10], 131: [0, 0, 13.2] } as Record<number, [number, number, number]>)[id] ?? null });
    const [first, second] = storeyHeights(s, [130, 131]);
    expect(first).toEqual({ id: 130, name: 'Level 1', z: 10, said: 10, base: 10, placed: true, house: 120, hall: 'Building A' });
    expect([second!.z, second!.said, second!.placed]).toEqual([13.2, 13, true]);
    // 배치가 높이를 싣지 않으면 적힌 높이다. 배치도 Elevation도 없으면 모른다
    const flat = ifc4();
    spatialTree(flat, { placement: () => [0, 0, 0] });
    expect(storeyHeights(flat, [131]).map((h) => [h.z, h.placed])).toEqual([[3, false]]);
    const bridge = ifc4x3();
    spatialTree(bridge);
    expect(storeyHeights(bridge, [130])[0]).toMatchObject({ z: NaN, said: NaN, base: 0, placed: false });
  });

  it('프로젝트가 없으면 뿌리 없이 「미배정」만', () => {
    const st = spatialTree(bare());
    expect(st.unassigned).toBe(0);
    expect(st.tree.parent[0]).toBe(-1);
    expect(new Set(childIds(st.tree, 0))).toEqual(new Set([300, 301]));
  });
});

describe('층 사이에 층이 아닌 공간 구조가 낀 건물(12차)', () => {
  // 건물 분해(#402)에 층과 실(건물에 바로 든 실)이 섞여 적힌 파일. #130 Level 1(0) · #131 Level 2(3000) · #132 높이 없음 · #141 Atrium · #142 Lobby(실)
  const mixed = (members: string): FakeStore => {
    const text = IFC4_SAMPLE.replace("#402=IFCRELAGGREGATES('0000000000000000000402',#5,$,$,#120,(#131,#130));", `#402=IFCRELAGGREGATES('0000000000000000000402',#5,$,$,#120,(${members}));`).replace(
      '#140=IFCSPACE',
      [
        "#132=IFCBUILDINGSTOREY('0000000000000000000132',#5,'Level ?',$,$,$,$,$,.ELEMENT.,$);",
        "#141=IFCSPACE('0000000000000000000141',#5,'Atrium',$,$,$,$,$,.ELEMENT.,.SPACE.,$);",
        "#142=IFCSPACE('0000000000000000000142',#5,'Lobby',$,$,$,$,$,.ELEMENT.,.SPACE.,$);",
      ]
        // 분해에 든 것만 둔다(나머지는 「미배정」으로 가 층 목록에 섞이므로)
        .filter((line) => members.split(',').includes(line.slice(0, line.indexOf('='))))
        .concat('#140=IFCSPACE')
        .join('\n'),
    );
    if (!text.includes(`(${members})`) || !text.includes('#141=')) throw new Error('시험 파일을 만들지 못함');
    return new FakeStore(text);
  };
  // 층은 높이순, 높이를 모르는 층은 그 뒤, 층이 아닌 것은 맨 뒤에 파일 차례로 — 층 목록(storeys)과 같은 층 차례
  const cases: [string, number[]][] = [
    // 전에는 그대로 [131, 141, 130] — 트리에서 Level 2가 Level 1 위
    ['#131,#141,#130', [130, 131, 141]],
    ['#141,#131,#130', [130, 131, 141]],
    ['#132,#142,#131,#141,#130', [130, 131, 132, 142, 141]],
  ];
  for (const [members, want] of cases)
    it(`건물 분해 (${members})`, () => {
      const st = spatialTree(mixed(members));
      expect(childIds(st.tree, nodeOfId(st.tree, 120))).toEqual(want);
      expect(st.storeys.map((r) => r.id)).toEqual(want.filter((id) => id < 140));
    });
});
