// @vitest-environment jsdom
/**
 * 17차 층 평면 DXF(README 「아직 안 되는 것」 DXF 평면 출력): 그물 자르기·폴리선 잇기(plancut.ts), DXF 쓰기(dxf.ts), 앱 문서 메뉴 「층 평면 DXF로 저장」.
 * 만든 DXF는 저장소 밖 도구 없이 아래 작은 읽개(readDxf)로 다시 읽어 그룹 코드 짝·절 짝·R2000 필수 표·두 공간 블록·루트 사전·핸들 겹침·주인(330)·도면층 정의·점 수를 본다.
 * 예제 집(public/samples/opencad-sample-house.ifc)은 실제 모델 세션으로 열어 층마다 단면선 수·넓이·범위를 그 집을 지은 수(tools/sample/make-sample.mjs)와 견준다.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { trackExport } from 'opencad-site-kit/analytics';
import type { Viewer3d } from 'opencad-viewer3d';
import { IfcApp, PLAN_DXF_HINT, readBytes } from '../../src/app/app';
import { ModelClient, type WorkerLike } from '../../src/app/client';
import { exportName } from '../../src/app/csv';
import { closeMenu } from '../../src/app/menu';
import { coordDecimals, dxfReal, insUnits, PLAN_DXF_EMPTY, planCounts, planDxf } from '../../src/app/dxf';
import { cutPlan, joinSegments, planElements, type CutElement } from '../../src/app/plancut';
import { pickType } from '../../src/app/save';
import { SceneBuilder } from '../../src/app/scene';
import { planCutZ } from '../../src/app/section';
import { TreeModel } from '../../src/app/tree';
import { Visibility } from '../../src/app/visibility';
import type { FromModel, GeometryBatch, ModelIndexData, ToModel } from '../../src/contracts';
import { ModelSession } from '../../src/worker/session';

vi.mock('opencad-site-kit/analytics', async (importOriginal) => ({ ...(await importOriginal<typeof import('opencad-site-kit/analytics')>()), trackExport: vi.fn() }));

const SAMPLE = join(import.meta.dirname, '../../public/samples/opencad-sample-house.ifc');
const mm = 0.001;

// ───────────────────────── DXF 읽개 ─────────────────────────

interface DxfObject {
  type: string;
  codes: [number, string][];
}
interface DxfRead {
  header: Map<string, string[]>;
  tables: { name: string; handle: string; count: number; records: DxfObject[] }[];
  blocks: DxfObject[];
  entities: DxfObject[];
  objects: DxfObject[];
  /** 모든 핸들(표·항목·블록·도형·객체) */
  handles: string[];
}

const all = (o: DxfObject, code: number): string[] => o.codes.filter(([c]) => c === code).map(([, v]) => v);
const one = (o: DxfObject, code: number): string => {
  const v = all(o, code);
  expect(v, `${o.type} ${code}`).toHaveLength(1);
  return v[0]!;
};
/** 표 항목의 핸들(DIMSTYLE은 105 — DXF Reference 「About Symbol Table Group Codes」) */
const recordHandle = (o: DxfObject): string => {
  expect(all(o, o.type === 'DIMSTYLE' ? 5 : 105), `${o.type} 다른 핸들 코드`).toEqual([]);
  return one(o, o.type === 'DIMSTYLE' ? 105 : 5);
};

/** R2000 파일이 갖출 표(AutoCAD가 쓰는 차례 — LTYPE은 LAYER보다 앞)와 표마다 있어야 할 항목 이름 */
const TABLES: [string, string[]][] = [
  ['VPORT', ['*ACTIVE']],
  ['LTYPE', ['ByBlock', 'ByLayer', 'Continuous']],
  ['LAYER', ['0']],
  ['STYLE', ['Standard']],
  ['VIEW', []],
  ['UCS', []],
  ['APPID', ['ACAD']],
  ['DIMSTYLE', ['Standard']],
  ['BLOCK_RECORD', ['*Model_Space', '*Paper_Space']],
];

/**
 * DXF 글을 다시 읽어 짜임을 본다(틀리면 시험 실패):
 * - 글: ASCII·CRLF, 줄 짝(그룹 코드 줄 · 값 줄), 그룹 코드는 정수, 실수 값은 지수 꼴 없음, 끝은 EOF.
 * - 절: SECTION … ENDSEC 짝으로 HEADER → TABLES → BLOCKS → ENTITIES → OBJECTS 차례.
 * - 표: TABLE … ENDTAB 짝, 아홉 표(TABLES)가 그 차례로 모두, 머리는 5 핸들 · 330 0 · 100 AcDbSymbolTable · 70 항목 수,
 *   항목은 핸들(DIMSTYLE만 105) · 330 그 표 · 100 AcDbSymbolTableRecord, 꼭 있어야 할 항목(*ACTIVE·ByBlock·ByLayer·Continuous·0·Standard·ACAD·두 공간).
 * - 블록: 두 공간마다 BLOCK·ENDBLK 짝, 330은 그 이름의 BLOCK_RECORD, 100 AcDbEntity → AcDbBlockBegin/End, 8 0, 도면 공간은 67 1.
 * - 도형: 330은 *Model_Space BLOCK_RECORD, 100 AcDbEntity 다음 AcDbPolyline/AcDbLine, 도면층(8)은 LAYER 표에, LWPOLYLINE의 90은 10·20 점 수.
 * - 객체: 첫 객체는 루트 DICTIONARY(330 0), 사전마다 3·350 짝이고 350은 OBJECTS의 사전이며 그 사전의 330은 가리킨 사전, ACAD_GROUP 있음.
 * - 핸들: 모두 하나씩 · 겹치지 않는 16진수 · $HANDSEED보다 작음, 0이 아닌 330은 모두 있는 핸들을 가리킴, 도면층의 선 종류(6)는 LTYPE 표에.
 */
function readDxf(text: string): DxfRead {
  expect(/^[\x20-\x7e\r\n]*$/.test(text), 'ASCII').toBe(true);
  expect(text.endsWith('\r\n')).toBe(true);
  expect(text.replace(/\r\n/g, '').includes('\n'), 'CRLF만').toBe(false);
  const lines = text.slice(0, -2).split('\r\n');
  expect(lines.length % 2, '줄 짝').toBe(0);
  const pairs: [number, string][] = [];
  for (let i = 0; i < lines.length; i += 2) {
    expect(lines[i], `줄 ${i + 1}`).toMatch(/^ *\d{1,4}$/);
    const code = Number(lines[i]);
    const v = lines[i + 1]!;
    // 실수 값(10~59 · 210~239): 지수 꼴 없이
    if ((code >= 10 && code <= 59) || (code >= 210 && code <= 239)) expect(v, `실수 ${code}`).toMatch(/^-?\d+\.\d+$/);
    pairs.push([code, v]);
  }
  expect(pairs[pairs.length - 1], '끝').toEqual([0, 'EOF']);
  // 절 나누기
  const sections: { name: string; body: [number, string][] }[] = [];
  let i = 0;
  while (i < pairs.length - 1) {
    expect(pairs[i], `절 시작 ${i}`).toEqual([0, 'SECTION']);
    expect(pairs[i + 1]![0]).toBe(2);
    const name = pairs[i + 1]![1];
    let j = i + 2;
    while (j < pairs.length && !(pairs[j]![0] === 0 && pairs[j]![1] === 'ENDSEC')) {
      expect(pairs[j], '절 안 SECTION').not.toEqual([0, 'SECTION']);
      j++;
    }
    expect(j < pairs.length, `${name} ENDSEC`).toBe(true);
    sections.push({ name, body: pairs.slice(i + 2, j) });
    i = j + 1;
  }
  expect(i, 'EOF 앞까지 절').toBe(pairs.length - 1);
  expect(sections.map((s) => s.name)).toEqual(['HEADER', 'TABLES', 'BLOCKS', 'ENTITIES', 'OBJECTS']);
  const body = (name: string): [number, string][] => sections.find((s) => s.name === name)!.body;
  // 머리 변수
  const header = new Map<string, string[]>();
  let cur: string[] | null = null;
  for (const [c, v] of body('HEADER')) {
    if (c === 9) header.set(v, (cur = []));
    else {
      expect(cur, `머리 ${c}`).not.toBeNull();
      cur!.push(v);
    }
  }
  const objects = (b: [number, string][]): DxfObject[] => {
    const out: DxfObject[] = [];
    for (const [c, v] of b) {
      if (c === 0) out.push({ type: v, codes: [] });
      else {
        expect(out.length, `객체 밖 ${c}`).toBeGreaterThan(0);
        out[out.length - 1]!.codes.push([c, v]);
      }
    }
    return out;
  };
  // 표
  const tables: DxfRead['tables'] = [];
  let table: DxfRead['tables'][number] | null = null;
  for (const o of objects(body('TABLES'))) {
    if (o.type === 'TABLE') {
      expect(table, '표 안 TABLE').toBeNull();
      table = { name: one(o, 2), handle: one(o, 5), count: Number(one(o, 70)), records: [] };
      expect(one(o, 330), `${table.name} 표 주인`).toBe('0');
      expect(all(o, 100)).toEqual(['AcDbSymbolTable']);
    } else if (o.type === 'ENDTAB') {
      expect(table, 'ENDTAB 짝').not.toBeNull();
      tables.push(table!);
      table = null;
    } else {
      expect(table, `표 밖 ${o.type}`).not.toBeNull();
      expect(o.type).toBe(table!.name);
      expect(one(o, 330), `${o.type} 주인`).toBe(table!.handle);
      expect(all(o, 100)[0]).toBe('AcDbSymbolTableRecord');
      expect(all(o, 100)).toHaveLength(2);
      table!.records.push(o);
    }
  }
  expect(table, '끝난 표').toBeNull();
  expect(tables.map((t) => t.name), '표 차례').toEqual(TABLES.map(([n]) => n));
  for (const [name, need] of TABLES) {
    const t = tables.find((x) => x.name === name)!;
    expect(t.records.length, `${name} 70`).toBe(t.count);
    const names = t.records.map((r) => one(r, 2));
    for (const n of need) expect(names, `${name} 표`).toContain(n);
  }
  const recordOf = (tableName: string, name: string): DxfObject => tables.find((t) => t.name === tableName)!.records.find((r) => one(r, 2) === name)!;
  // 블록: 두 공간의 BLOCK·ENDBLK
  const blocks = objects(body('BLOCKS'));
  expect(blocks.map((o) => o.type)).toEqual(['BLOCK', 'ENDBLK', 'BLOCK', 'ENDBLK']);
  for (let k = 0; k < blocks.length; k += 2) {
    const [begin, end] = [blocks[k]!, blocks[k + 1]!];
    const name = one(begin, 2);
    const owner = recordHandle(recordOf('BLOCK_RECORD', name));
    expect(one(begin, 330), `${name} BLOCK 주인`).toBe(owner);
    expect(one(end, 330), `${name} ENDBLK 주인`).toBe(owner);
    expect(all(begin, 100)).toEqual(['AcDbEntity', 'AcDbBlockBegin']);
    expect(all(end, 100)).toEqual(['AcDbEntity', 'AcDbBlockEnd']);
    for (const o of [begin, end]) {
      expect(one(o, 8)).toBe('0');
      expect(all(o, 67), `${name} 공간`).toEqual(name === '*Paper_Space' ? ['1'] : []);
    }
  }
  expect(blocks.filter((o) => o.type === 'BLOCK').map((o) => one(o, 2))).toEqual(['*Model_Space', '*Paper_Space']);
  // 도형
  const model = recordHandle(recordOf('BLOCK_RECORD', '*Model_Space'));
  const layerNames = new Set(tables.find((t) => t.name === 'LAYER')!.records.map((l) => one(l, 2)));
  const entities = objects(body('ENTITIES'));
  for (const e of entities) {
    expect(['LINE', 'LWPOLYLINE']).toContain(e.type);
    expect(one(e, 330), '도형 주인 = *Model_Space').toBe(model);
    expect(layerNames.has(one(e, 8)), `도면층 ${one(e, 8)}`).toBe(true);
    if (e.type === 'LWPOLYLINE') {
      expect(all(e, 100)).toEqual(['AcDbEntity', 'AcDbPolyline']);
      const n = Number(one(e, 90));
      expect(all(e, 10)).toHaveLength(n);
      expect(all(e, 20)).toHaveLength(n);
      expect(['0', '1']).toContain(one(e, 70));
      one(e, 38);
    } else {
      expect(all(e, 100)).toEqual(['AcDbEntity', 'AcDbLine']);
      for (const c of [10, 20, 30, 11, 21, 31]) one(e, c);
    }
  }
  // 객체: 루트 사전과 그 안의 사전
  const objs = objects(body('OBJECTS'));
  expect(objs.every((o) => o.type === 'DICTIONARY')).toBe(true);
  const root = objs[0]!;
  expect(one(root, 330), '루트 사전 주인').toBe('0');
  const dicts = new Map(objs.map((o) => [one(o, 5), o]));
  for (const o of objs) {
    expect(all(o, 100)).toEqual(['AcDbDictionary']);
    const keys = all(o, 3), refs = all(o, 350);
    expect(refs.length, '3·350 짝').toBe(keys.length);
    for (const h of refs) expect(dicts.has(h) && one(dicts.get(h)!, 330), `사전 ${h} 주인`).toBe(one(o, 5));
  }
  expect(all(root, 3)).toContain('ACAD_GROUP');
  // 핸들: 하나씩 · 겹치지 않음 · $HANDSEED보다 작음, 330은 있는 핸들
  const handles = [
    ...tables.flatMap((t) => [t.handle, ...t.records.map(recordHandle)]),
    ...[...blocks, ...entities, ...objs].map((o) => one(o, 5)),
  ];
  for (const h of handles) expect(h).toMatch(/^[0-9A-F]{1,16}$/);
  expect(new Set(handles).size, '핸들 겹침').toBe(handles.length);
  const seed = parseInt(header.get('$HANDSEED')![0]!, 16);
  for (const h of handles) expect(parseInt(h, 16), `핸들 ${h} < $HANDSEED`).toBeLessThan(seed);
  const known = new Set(handles);
  for (const o of [...tables.flatMap((t) => t.records), ...blocks, ...entities, ...objs])
    for (const h of all(o, 330)) if (h !== '0') expect(known.has(h), `${o.type} 330 ${h}`).toBe(true);
  // 도면층의 선 종류
  const ltypes = new Set(tables.find((t) => t.name === 'LTYPE')!.records.map((r) => one(r, 2)));
  for (const l of tables.find((t) => t.name === 'LAYER')!.records) expect(ltypes.has(one(l, 6)), `${one(l, 2)} 선 종류`).toBe(true);
  return { header, tables, blocks, entities, objects: objs, handles };
}

/** LWPOLYLINE의 점들 */
const points = (e: DxfObject): [number, number][] => all(e, 10).map((x, k) => [Number(x), Number(all(e, 20)[k])]);
/** 닫힌 폴리선 넓이(신발끈) */
function area(p: [number, number][]): number {
  let s = 0;
  for (let k = 0; k < p.length; k++) {
    const [x0, y0] = p[k]!, [x1, y1] = p[(k + 1) % p.length]!;
    s += x0 * y1 - x1 * y0;
  }
  return Math.abs(s) / 2;
}

// ───────────────────────── 자르기·잇기(순수) ─────────────────────────

/** 상자 [x0, x1]×[y0, y1]×[z0, z1]의 닫힌 그물. shared면 꼭짓점 8개를 나눠 쓰고, 아니면 면마다 따로(평면 음영 그물처럼 같은 좌표가 겹침) */
function boxMesh(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, shared = true): { positions: Float32Array; indices: Uint32Array } {
  const c = [
    [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
    [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
  ];
  const quads = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
  if (shared) return { positions: Float32Array.from(c.flat()), indices: Uint32Array.from(quads.flatMap(([a, b, cc, d]) => [a!, b!, cc!, a!, cc!, d!])) };
  const pos: number[] = [];
  const idx: number[] = [];
  for (const q of quads) {
    const base = pos.length / 3;
    for (const k of q) pos.push(...c[k]!);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return { positions: Float32Array.from(pos), indices: Uint32Array.from(idx) };
}

describe('plan cut (pure)', () => {
  it('cuts a closed box into one closed rectangle with its four corners, shared or split vertices alike', () => {
    for (const shared of [true, false]) {
      const el: CutElement = { id: 1, layer: 'IfcWall', meshes: [boxMesh(0, 0, 0, 4, 0.2, 3, shared)] };
      const cut = cutPlan([el], { z: 1.2, shift: [0, 0, 0], toMetre: mm });
      expect(cut.z).toBeCloseTo(1200, 9);
      expect(cut.elements, `shared ${shared}`).toHaveLength(1);
      const [line] = cut.elements[0]!.lines;
      expect(cut.elements[0]!.lines).toHaveLength(1);
      expect(line!.closed).toBe(true);
      expect(line!.points).toHaveLength(8);
      const pts = line!.points.map((v) => Math.round(v * 1000) / 1000);
      const corners = new Set<string>();
      for (let k = 0; k < pts.length; k += 2) corners.add(`${pts[k]},${pts[k + 1]}`);
      expect(corners).toEqual(new Set(['0,0', '4000,0', '4000,200', '0,200']));
      expect(cut.bounds!.map((v) => Math.round(v * 1000) / 1000)).toEqual([0, 0, 4000, 200]);
    }
  });

  it('puts the lines back in model coordinates: undoes the shift, follows the mesh matrix and origin, and uses the model length unit', () => {
    // 장면 = 모형(m) − shift. 모형(m)에서 상자는 x 1000~1001, y 2000~2002 — 그물은 원점 (0.5, 1, 0) 기준, 행렬은 z축 90° 돌림 + 옮김
    const shift = [1000, 2000, 50];
    const local = boxMesh(-0.5, -1, -0.5, 0.5, 1, 0.5);
    const origin = [0.5, 1, 0];
    // 돌림(열 우선): x' = −y, y' = x, 그다음 (0, 0, −49.5)만큼 — 세계 z −50 ~ −49
    const matrix = Float64Array.from([0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 1, 0, -49.5, 1]);
    const el: CutElement = { id: 7, layer: 'IfcColumn', meshes: [{ positions: local.positions, indices: local.indices, matrix, origin }] };
    const cut = cutPlan([el], { z: -49.5, shift, toMetre: 1 });
    expect(cut.z).toBeCloseTo(0.5, 12);
    // 그물 좌표 x −0.5~0.5 + 0.5 → 0~1, y −1~1 + 1 → 0~2. 돌리면 x' = −y ∈ [−2, 0], y' = x ∈ [0, 1], 옮기면 x' + 1 ∈ [−1, 1]
    const b = cut.bounds!;
    expect(b[0]).toBeCloseTo(999, 9);
    expect(b[2]).toBeCloseTo(1001, 9);
    expect(b[1]).toBeCloseTo(2000, 9);
    expect(b[3]).toBeCloseTo(2001, 9);
    expect(cut.elements[0]!.lines.map((l) => [l.closed, l.points.length])).toEqual([[true, 8]]);
    // 모형 단위가 피트면 m 값을 0.3048로 나눈다
    const ft = cutPlan([el], { z: -49.5, shift, toMetre: 0.3048 });
    expect(ft.bounds![0]).toBeCloseTo(999 / 0.3048, 6);
    expect(ft.z).toBeCloseTo(0.5 / 0.3048, 9);
  });

  it('skips elements whose box does not reach the cut height and elements that are not cut', () => {
    const low: CutElement = { id: 1, layer: 'IfcSlab', meshes: [boxMesh(0, 0, -0.2, 10, 6, 0)], bbox: Float32Array.from([0, 0, -0.2, 10, 6, 0]) };
    const lying: CutElement = { id: 2, layer: 'IfcSlab', meshes: [boxMesh(0, 0, 2, 10, 6, 2.2)] };
    const cut = cutPlan([low, lying], { z: 1.2, shift: [0, 0, 0], toMetre: mm });
    expect(cut.elements).toEqual([]);
    expect(cut.bounds).toBeNull();
    expect(planCounts(cut)).toEqual({ lines: 0, layers: 0 });
  });

  it('joins segments within the tolerance, keeps open chains and lone segments, splits at branch points and drops repeated segments', () => {
    // 열린 꺾은선 (0,0)→(1,0)→(1,1)(가운데 이음에 1e-9 어긋남) + 따로 떨어진 선분 + 같은 선분 거꾸로 한 번 더
    const lines = joinSegments([0, 0, 0.5, 0, 0.5, 1e-9, 1, 0, 1, 0, 1, 1, 5, 5, 6, 5, 6, 5, 5, 5], 1e-6);
    expect(lines).toEqual([
      { points: [0, 0, 1, 0, 1, 1], closed: false },
      { points: [5, 5, 6, 5], closed: false },
    ]);
    // 갈래 점(T 이음)에서 끊는다: 셋이 모이는 (0,0)
    const t = joinSegments([0, 0, 1, 0, 0, 0, -1, 0, 0, 0, 0, 1], 1e-6);
    expect(t.map((l) => l.points)).toEqual([[0, 0, 1, 0], [0, 0, -1, 0], [0, 0, 0, 1]]);
  });

  it('writes R2000 numbers and units from the DXF Reference header table', () => {
    expect([insUnits(0.001), insUnits(0.01), insUnits(1), insUnits(0.0254), insUnits(0.3048), insUnits(0.5)]).toEqual([4, 5, 6, 1, 2, 0]);
    expect([coordDecimals(0.001), coordDecimals(1), coordDecimals(0.3048), coordDecimals(0.0254)]).toEqual([2, 5, 5, 4]);
    expect([dxfReal(1200, 2), dxfReal(9999.9995, 2), dxfReal(-0.001, 2), dxfReal(0.1, 5), dxfReal(1e21 / 1e20, 0), dxfReal(-12.5, 2)]).toEqual(['1200.0', '10000.0', '0.0', '0.1', '10.0', '-12.5']);
    expect(pickType('house-1F-plan.dxf').accept).toEqual({ 'image/vnd.dxf': ['.dxf'] });
    // 층 이름(파일 글)도 파일 이름 규칙으로 다듬는다
    expect(exportName('house.ifc', '1/F: 계단*-plan', 'dxf')).toBe('house-1_F_ 계단_-plan.dxf');
  });

  it('writes a DXF that reads back with the same lines, handles and layers', () => {
    const cut = cutPlan(
      [
        { id: 1, layer: 'IfcWall', meshes: [boxMesh(0, 0, 0, 4, 0.2, 3)] },
        { id: 2, layer: 'IfcWall', meshes: [boxMesh(0, 0.2, 0, 0.2, 4, 3)] },
        { id: 3, layer: 'IfcColumn', meshes: [boxMesh(2, 2, 0, 2.3, 2.3, 3, false)] },
        // 열린 판 하나(사각형 면 — 삼각형 둘): 잘린 두 선분이 한 직선이라 선분 하나(LINE). 도면층 이름의 빈칸·/는 _
        { id: 4, layer: 'Ifc Proxy/X', meshes: [{ positions: Float32Array.from([5, 0, 0, 6, 0, 0, 6, 0, 3, 5, 0, 3]), indices: Uint32Array.from([0, 1, 2, 0, 2, 3]) }] },
      ],
      { z: 1.2, shift: [0, 0, 0], toMetre: mm },
    );
    const text = planDxf(cut, mm);
    const d = readDxf(text);
    expect(d.header.get('$ACADVER')).toEqual(['AC1015']);
    expect(d.header.get('$INSUNITS')).toEqual(['4']);
    expect(d.header.get('$MEASUREMENT')).toEqual(['1']);
    expect(d.header.get('$EXTMIN')).toEqual(['0.0', '0.0', '1200.0']);
    expect(d.header.get('$EXTMAX')).toEqual(['6000.0', '4000.0', '1200.0']);
    const layers = d.tables.find((t) => t.name === 'LAYER')!.records.map((r) => [one(r, 2), one(r, 62)]);
    expect(layers).toEqual([['0', '7'], ['IfcColumn', '1'], ['IfcWall', '7'], ['Ifc_Proxy_X', '5']]);
    expect(d.entities.map((e) => [e.type, one(e, 8), e.type === 'LINE' ? '-' : one(e, 70)])).toEqual([
      ['LWPOLYLINE', 'IfcWall', '1'],
      ['LWPOLYLINE', 'IfcWall', '1'],
      ['LWPOLYLINE', 'IfcColumn', '1'],
      ['LINE', 'Ifc_Proxy_X', '-'],
    ]);
    expect(area(points(d.entities[0]!))).toBeCloseTo(4000 * 200, 3);
    expect(area(points(d.entities[2]!))).toBeCloseTo(300 * 300, 3);
    const line = d.entities[3]!;
    expect([10, 20, 30, 11, 21, 31].map((c) => one(line, c))).toEqual(['6000.0', '0.0', '1200.0', '5000.0', '0.0', '1200.0']);
    // 핸들: 표 9 + 항목(*ACTIVE 1 · 선 종류 3 · 도면층 4 · Standard 1 · ACAD 1 · Standard 1 · 두 공간 2) 13 + 블록 4 + 도형 4 + 사전 2 = 32개(1~20) → 다음 21
    expect(d.handles).toHaveLength(32);
    expect(d.header.get('$HANDSEED')).toEqual(['21']);
  });
});

// ───────────────────────── 예제 집(실제 모델 세션) ─────────────────────────

/** 예제 집을 실제 모델 세션(해석·색인·형상)으로 열어 색인과 형상 묶음을 받는다 */
async function sampleScene(): Promise<{ index: ModelIndexData; builder: SceneBuilder }> {
  const buf = readFileSync(SAMPLE);
  const posts: (FromModel | { t: 'batch'; batch: GeometryBatch })[] = [];
  const session = new ModelSession((m) => void posts.push(m as FromModel));
  await session.receive({ t: 'open', req: 1, model: 1, name: 'opencad-sample-house.ifc', bytes: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer, opts: { geometry: true } } as ToModel);
  const index = (posts.find((m) => m.t === 'index') as { data: ModelIndexData }).data;
  const builder = new SceneBuilder(1);
  for (const m of posts) if (m.t === 'batch') builder.add((m as { batch: GeometryBatch }).batch);
  return { index, builder };
}

/** 앱 층 평면 보기와 같은 보이기(그 층 격리 · 실·개구부 클래스 숨김)로 층을 잘라 DXF를 쓴다 */
function storeyDxf(index: ModelIndexData, builder: SceneBuilder, storey: string, showSpaces = false): string {
  const tree = new TreeModel(index.tree, index.classes);
  const vis = new Visibility(tree);
  const s = index.storeys.find((x) => x.name === storey)!;
  vis.isolate(tree.subtreeIds(tree.nodeOf(s.id)), storey);
  if (showSpaces) for (const c of index.classes) if (c.name === 'IfcSpace') vis.setClassVisible(c.cls, true);
  const els = planElements(builder.products, builder.meshes, (id) => vis.visible(id) && !vis.ghosted(id), (id) => tree.className(tree.nodeOf(id)));
  return planDxf(cutPlan(els, { z: planCutZ(s, index.shift), shift: index.shift, toMetre: index.lengthUnit.toMetre }), index.lengthUnit.toMetre);
}

describe('storey plan DXF of the sample house', () => {
  it('cuts the 1F walls around the door and window openings, the door and the windows at floor + 1.2 m (and nothing of the slab or the hidden space)', async () => {
    const { index, builder } = await sampleScene();
    const d = readDxf(storeyDxf(index, builder, '1F'));
    const byLayer = (name: string) => d.entities.filter((e) => one(e, 8) === name);
    // 벽 넷을 개구부가 나눈 조각: 남쪽 문 하나·창 둘 → 4조각, 북쪽 창 둘 → 3, 서·동 창 하나씩 → 2·2
    expect(d.entities.every((e) => e.type === 'LWPOLYLINE' && one(e, 70) === '1' && one(e, 90) === '4' && one(e, 38) === '1200.0')).toBe(true);
    expect([byLayer('IfcWall').length, byLayer('IfcDoor').length, byLayer('IfcWindow').length]).toEqual([11, 1, 6]);
    expect(d.tables.find((t) => t.name === 'LAYER')!.records.map((r) => one(r, 2))).toEqual(['0', 'IfcDoor', 'IfcWall', 'IfcWindow']);
    // 벽 단면 넓이 = 벽 길이 × 두께 − 개구부 너비 × 두께(mm²): 남 10000·200 − 4000·200, 북 10000·200 − 3000·200, 서·동 5600·200 − 1200·200
    const wallArea = byLayer('IfcWall').reduce((s, e) => s + area(points(e)), 0);
    expect(wallArea).toBeCloseTo(1_200_000 + 1_400_000 + 2 * 880_000, 0);
    expect(area(points(byLayer('IfcDoor')[0]!))).toBeCloseTo(1000 * 60, 0);
    // 범위 = 집 바깥 둘레(모형 좌표 mm), 높이 = 1층 바닥 0 + 1200
    expect(d.header.get('$EXTMIN')).toEqual(['0.0', '0.0', '1200.0']);
    expect(d.header.get('$EXTMAX')).toEqual(['10000.0', '6000.0', '1200.0']);
    expect(d.header.get('$INSUNITS')).toEqual(['4']);
  });

  it('cuts the 2F at 4200 mm (two south windows), and adds the space when its class is shown', async () => {
    const { index, builder } = await sampleScene();
    const d = readDxf(storeyDxf(index, builder, '2F'));
    const count = (name: string) => d.entities.filter((e) => one(e, 8) === name).length;
    expect([count('IfcWall'), count('IfcDoor'), count('IfcWindow'), d.entities.length]).toEqual([10, 0, 6, 16]);
    expect(d.entities.every((e) => one(e, 38) === '4200.0')).toBe(true);
    const spaces = readDxf(storeyDxf(index, builder, '2F', true)).entities.filter((e) => one(e, 8) === 'IfcSpace');
    expect(spaces).toHaveLength(1);
    expect(area(points(spaces[0]!))).toBeCloseTo(9600 * 5600, 0);
  });
});

// ───────────────────────── 앱 문서 메뉴 ─────────────────────────

/** 실제 모델 세션을 같은 스레드에서 돌리는 워커 대역(메시지는 다음 차례에 넘긴다) */
class SessionWorker implements WorkerLike {
  onmessage: ((ev: MessageEvent) => unknown) | null = null;
  onerror: ((ev: ErrorEvent) => unknown) | null = null;
  onmessageerror: ((ev: MessageEvent) => unknown) | null = null;
  terminated = false;
  private readonly session = new ModelSession((data) => {
    setTimeout(() => {
      if (!this.terminated) this.onmessage?.({ data } as MessageEvent);
    }, 0);
  });
  postMessage(message: unknown): void {
    void Promise.resolve().then(() => this.session.receive(message as ToModel));
  }
  terminate(): void {
    this.terminated = true;
  }
}

/** 층 평면에 쓰는 뷰어 기능만 흉내 낸 가짜(단면 평면 목록·투영·고르기 알림) — 나머지는 아무 일 없음 */
class FakeViewer {
  planes: { normal: number[]; offset: number; id?: string }[] = [];
  readonly canvas = document.createElement('canvas');
  pickCb: unknown = null;
  get sections(): { normal: number[]; offset: number; id?: string }[] {
    return this.planes;
  }
  setSections(list: readonly { normal: readonly number[]; offset: number; id?: string }[] | null): void {
    this.planes = (list ?? []).map((p) => ({ normal: [...p.normal], offset: p.offset, id: p.id }));
  }
  async setView(): Promise<void> {}
  onPick(cb: unknown): () => void {
    this.pickCb = cb;
    return () => (this.pickCb = null);
  }
}
const asViewer = (f: FakeViewer): Viewer3d =>
  new Proxy(f, { get: (t, k) => (k in t ? Reflect.get(t, k, t) : typeof k === 'string' && k !== 'then' ? () => undefined : undefined) }) as unknown as Viewer3d;

let saved: { name: string; blob: Blob }[] = [];
let lastBlob: Blob | null = null;
const apps: IfcApp[] = [];

beforeEach(() => {
  saved = [];
  vi.mocked(trackExport).mockClear();
  URL.createObjectURL = vi.fn((b: Blob) => ((lastBlob = b), 'blob:dxf')) as unknown as typeof URL.createObjectURL;
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    saved.push({ name: this.download, blob: lastBlob! });
  });
});

afterEach(() => {
  for (const app of apps.splice(0)) app.closeToStart();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const toasts = (root: HTMLElement): string[] => [...root.querySelectorAll('.toast .toast-text')].map((t) => t.textContent ?? '');
function storeyChip(root: HTMLElement, storey: string, label: string): HTMLButtonElement {
  const row = [...root.querySelectorAll('.plist.storeys .plist-row')].find((r) => r.querySelector('.plist-name .ftext')?.textContent === storey)!;
  return [...row.querySelectorAll<HTMLButtonElement>('.chip')].find((b) => b.textContent === label)!;
}
/** 문서 메뉴를 열어 「층 평면 DXF로 저장」 항목을 찾는다(메뉴는 연 채로) */
function dxfItem(root: HTMLElement): HTMLButtonElement {
  root.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  return [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === '층 평면 DXF로 저장')!;
}

describe('「층 평면 DXF로 저장」 in the document menu', () => {
  it('is usable only while a storey plan is on and saves <name>-<storey>-plan.dxf of the cut storey', async () => {
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app')!;
    const box: { fake?: FakeViewer } = {};
    const app = new IfcApp(root, { client: new ModelClient({ createModelWorker: () => new SessionWorker() }), viewer: () => asViewer((box.fake = new FakeViewer())) });
    app.mount();
    apps.push(app);
    const done = app.openFile(new Blob([readFileSync(SAMPLE)]), 'opencad-sample-house.ifc');
    expect(await done).toBe(true);
    for (let i = 0; i < 400 && !box.fake?.pickCb; i++) await new Promise((r) => setTimeout(r, 10));
    expect(app.snapshot().products).toBeGreaterThan(20);
    // 층 평면이 꺼져 있으면 누를 수 없다(곁 안내는 켜는 길)
    let item = dxfItem(root);
    expect(item.disabled).toBe(true);
    expect(item.title).toBe(PLAN_DXF_HINT);
    closeMenu();
    storeyChip(root, '1F', '평면').click();
    expect(box.fake!.planes).toEqual([{ normal: [0, 0, 1], offset: 1.2, id: 'plan' }]);
    item = dxfItem(root);
    expect(item.disabled).toBe(false);
    item.click();
    for (let i = 0; i < 200 && !saved.length; i++) await tick();
    expect(saved.map((s) => s.name)).toEqual(['opencad-sample-house-1F-plan.dxf']);
    expect(saved[0]!.blob.type).toBe('image/vnd.dxf');
    const d = readDxf(new TextDecoder().decode(await readBytes(saved[0]!.blob)));
    expect(d.entities).toHaveLength(18);
    expect(vi.mocked(trackExport).mock.calls).toEqual([['dxf']]);
    expect(toasts(root)).toContain('층 평면 DXF를 저장했습니다(단면선 18개 · 도면층 3개).');
    // 층 평면을 끄면 다시 누를 수 없다
    storeyChip(root, '1F', '평면').click();
    expect(dxfItem(root).disabled).toBe(true);
  });

  it('tells why and saves nothing when the cut height crosses no visible geometry', async () => {
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app')!;
    const box: { fake?: FakeViewer } = {};
    const app = new IfcApp(root, { client: new ModelClient({ createModelWorker: () => new SessionWorker() }), viewer: () => asViewer((box.fake = new FakeViewer())) });
    app.mount();
    apps.push(app);
    expect(await app.openFile(new Blob([readFileSync(SAMPLE)]), 'opencad-sample-house.ifc')).toBe(true);
    for (let i = 0; i < 400 && !box.fake?.pickCb; i++) await new Promise((r) => setTimeout(r, 10));
    storeyChip(root, '1F', '평면').click();
    // 클래스 목록의 체크를 모두 끈다(보이는 요소가 없다)
    // 체크를 바꿀 때마다 목록을 다시 그리므로 매번 새로 찾는다
    const checked = (): HTMLInputElement | undefined => [...root.querySelectorAll<HTMLInputElement>('ul.plist[aria-label="클래스"] input[type="checkbox"]')].find((c) => c.checked);
    for (let c = checked(), n = 0; c && n < 50; c = checked(), n++) c.click();
    expect(checked()).toBeUndefined();
    await app.savePlanDxf();
    expect(saved).toEqual([]);
    expect(toasts(root)).toContain(PLAN_DXF_EMPTY);
    expect(vi.mocked(trackExport)).not.toHaveBeenCalled();
  });
});
