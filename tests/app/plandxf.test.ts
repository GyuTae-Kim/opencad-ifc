// @vitest-environment jsdom
/**
 * 17차 층 평면 DXF(README 「아직 안 되는 것」 DXF 평면 출력): 그물 자르기·폴리선 잇기(plancut.ts), DXF 쓰기(dxf.ts), 앱 문서 메뉴 「층 평면 DXF로 저장」.
 * 18차: 축 단면(X·Y·Z)·섹션 박스 면 단면 DXF(도면 축·상자 사각형으로 자르기·sectionJob, 문서 메뉴 「단면 DXF로 저장」과 섹션 박스 면 메뉴),
 * R2000 배치(ACAD_LAYOUT 사전·Model·Layout1 LAYOUT 객체·BLOCK_RECORD 340).
 * 만든 DXF는 저장소 밖 도구 없이 아래 작은 읽개(readDxf)로 다시 읽어 그룹 코드 짝·절 짝·R2000 필수 표·두 공간 블록·루트 사전·배치·핸들 겹침·주인(330)·도면층 정의·점 수를 본다.
 * 예제 집(public/samples/opencad-sample-house.ifc)은 실제 모델 세션으로 열어 층마다·단면마다 단면선 수·넓이·범위를 그 집을 지은 수(tools/sample/make-sample.mjs)와 견준다.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { trackExport } from 'opencad-site-kit/analytics';
import type { Viewer3d } from 'opencad-viewer3d';
import { IfcApp, PLAN_DXF_HINT, readBytes, SECTION_DXF_HINT } from '../../src/app/app';
import { ModelClient, type WorkerLike } from '../../src/app/client';
import { exportName } from '../../src/app/csv';
import { closeMenu } from '../../src/app/menu';
import { BOX_DXF_EMPTY, BOX_FACE_MENU, BOX_FACES, coordDecimals, dxfReal, insUnits, PLAN_DXF_EMPTY, planCounts, planDxf, SECTION_DXF_EMPTY, sectionJob, sectionSavedText } from '../../src/app/dxf';
import { clipSegments, cutPlan, joinSegments, planElements, type CutElement, type CutOptions } from '../../src/app/plancut';
import { pickType } from '../../src/app/save';
import { SceneBuilder } from '../../src/app/scene';
import { BOX_IDS, boxPlanes, planCutZ } from '../../src/app/section';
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
/** 주인(330): 반응자 묶음(102 {ACAD_REACTORS … 102 }) 밖의 첫 330 */
const ownerOf = (o: DxfObject): string => {
  let inGroup = false;
  for (const [c, v] of o.codes) {
    if (c === 102) inGroup = v.startsWith('{');
    else if (c === 330 && !inGroup) return v;
  }
  throw new Error(`${o.type} 주인 없음`);
};
/** 반응자 묶음(102 {ACAD_REACTORS … 102 })의 330들 */
const reactorsOf = (o: DxfObject): string[] => {
  const out: string[] = [];
  let inGroup = false;
  for (const [c, v] of o.codes) {
    if (c === 102) inGroup = v === '{ACAD_REACTORS';
    else if (c === 330 && inGroup) out.push(v);
  }
  return out;
};
/** 하위 클래스 표지(100 marker) 뒤부터 다음 100 앞까지의 칸(LAYOUT의 1·70은 AcDbPlotSettings와 AcDbLayout에 하나씩) */
const sub = (o: DxfObject, marker: string): DxfObject => {
  const at = o.codes.findIndex(([c, v]) => c === 100 && v === marker);
  expect(at, `${o.type} ${marker}`).toBeGreaterThanOrEqual(0);
  const end = o.codes.findIndex(([c], k) => k > at && c === 100);
  return { type: `${o.type}/${marker}`, codes: o.codes.slice(at + 1, end < 0 ? undefined : end) };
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
 * - 객체: 첫 객체는 루트 DICTIONARY(330 0), 사전마다 3·350 짝이고 350은 OBJECTS의 객체이며 그 객체의 주인(330)과 반응자는 가리킨 사전, 루트에 ACAD_GROUP·ACAD_LAYOUT.
 * - 배치(18차 — DXF Reference 「LAYOUT」·「BLOCK_RECORD」): ACAD_LAYOUT 사전의 Model·Layout1이 LAYOUT 객체(100 AcDbPlotSettings → AcDbLayout, 칸마다 하나씩),
 *   AcDbLayout의 330은 그 공간의 BLOCK_RECORD이고 그 BLOCK_RECORD의 340은 그 LAYOUT(70은 R2007부터라 없음), Model의 331은 VPORT *ACTIVE.
 * - 핸들: 모두 하나씩 · 겹치지 않는 16진수 · $HANDSEED보다 작음, 0이 아닌 330·331·340·350은 모두 있는 핸들을 가리킴, 도면층의 선 종류(6)는 LTYPE 표에.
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
  // 객체: 루트 사전과 그 안의 사전·배치
  const objs = objects(body('OBJECTS'));
  for (const o of objs) expect(['DICTIONARY', 'LAYOUT']).toContain(o.type);
  const root = objs[0]!;
  expect(root.type).toBe('DICTIONARY');
  expect(all(root, 330), '루트 사전 주인').toEqual(['0']);
  const byHandle = new Map(objs.map((o) => [one(o, 5), o]));
  for (const o of objs.filter((x) => x.type === 'DICTIONARY')) {
    expect(all(o, 100)).toEqual(['AcDbDictionary']);
    const keys = all(o, 3), refs = all(o, 350);
    expect(refs.length, '3·350 짝').toBe(keys.length);
    for (const h of refs) {
      const t = byHandle.get(h);
      expect(t && ownerOf(t), `객체 ${h} 주인`).toBe(one(o, 5));
      expect(reactorsOf(t!), `객체 ${h} 반응자`).toEqual([one(o, 5)]);
    }
  }
  expect(all(root, 3)).toEqual(['ACAD_GROUP', 'ACAD_LAYOUT']);
  // 배치: ACAD_LAYOUT 사전의 Model·Layout1 ↔ 두 공간의 BLOCK_RECORD
  const layoutDict = byHandle.get(all(root, 350)[1]!)!;
  expect(all(layoutDict, 3)).toEqual(['Model', 'Layout1']);
  const layouts = objs.filter((o) => o.type === 'LAYOUT');
  expect(layouts.map((l) => one(l, 5))).toEqual(all(layoutDict, 350));
  const vport = recordHandle(recordOf('VPORT', '*ACTIVE'));
  (
    [
      ['Model', '*Model_Space'],
      ['Layout1', '*Paper_Space'],
    ] as const
  ).forEach(([name, space], tab) => {
    const l = layouts[tab]!;
    expect(all(l, 100)).toEqual(['AcDbPlotSettings', 'AcDbLayout']);
    const plot = sub(l, 'AcDbPlotSettings');
    for (const c of [1, 2, 4, 6, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 140, 141, 142, 143, 70, 72, 73, 74, 7, 75]) one(plot, c);
    expect(one(plot, 2)).toBe('none_device');
    const lay = sub(l, 'AcDbLayout');
    for (const c of [70, 10, 20, 11, 21, 12, 22, 32, 14, 24, 34, 15, 25, 35, 146, 13, 23, 33, 16, 26, 36, 17, 27, 37, 76]) one(lay, c);
    expect([one(lay, 1), one(lay, 71)]).toEqual([name, String(tab)]);
    const rec = recordOf('BLOCK_RECORD', space);
    expect(one(lay, 330), `${name} 공간`).toBe(recordHandle(rec));
    expect(one(rec, 340), `${space} 배치`).toBe(one(l, 5));
    expect(all(rec, 70), `${space} 70(R2007부터)`).toEqual([]);
    expect(all(lay, 331), `${name} 뷰포트`).toEqual(tab === 0 ? [vport] : []);
  });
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
    for (const code of [330, 331, 340, 350]) for (const h of all(o, code)) if (h !== '0') expect(known.has(h), `${o.type} ${code} ${h}`).toBe(true);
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
    // 핸들: 표 9 + 항목(*ACTIVE 1 · 선 종류 3 · 도면층 4 · Standard 1 · ACAD 1 · Standard 1 · 두 공간 2) 13 + 블록 4 + 도형 4 + 객체 5(사전 셋 · 배치 둘 — 18차) = 35개(1~23) → 다음 24
    expect(d.handles).toHaveLength(35);
    expect(d.header.get('$HANDSEED')).toEqual(['24']);
    // 배치의 범위(18차): Model은 도면 범위, 미터법 용지(ISO A3 420 × 297 mm)
    const model = sub(d.objects.find((o) => o.type === 'LAYOUT')!, 'AcDbLayout');
    expect([14, 24, 34, 15, 25, 35].map((c) => one(model, c))).toEqual(['0.0', '0.0', '1200.0', '6000.0', '4000.0', '1200.0']);
    const plot = sub(d.objects.find((o) => o.type === 'LAYOUT')!, 'AcDbPlotSettings');
    expect([44, 45, 72].map((c) => one(plot, c))).toEqual(['420.0', '297.0', '1']);
    // 영국식 단위(피트)면 ANSI A 용지 · 용지 단위 인치(0)
    const ft = readDxf(planDxf(cut, 0.3048));
    expect([44, 45, 72].map((c) => one(sub(ft.objects.find((o) => o.type === 'LAYOUT')!, 'AcDbPlotSettings'), c))).toEqual(['279.4', '215.9', '0']);
  });
});

// ───────────────────────── 축 단면·섹션 박스(순수, 18차) ─────────────────────────

/** 단면선의 점들을 소수 셋째 자리로 둥글린 「x,y」 모음 */
const corners = (pts: readonly number[]): Set<string> => {
  const out = new Set<string>();
  for (let k = 0; k < pts.length; k += 2) out.add(`${Math.round(pts[k]! * 1000) / 1000},${Math.round(pts[k + 1]! * 1000) / 1000}`);
  return out;
};

describe('section cut (pure)', () => {
  it('puts X sections on Y·Z and Y sections on X·Z with the height up, writes them flat (elevation 0) and keeps the plan on X·Y', () => {
    const el: CutElement = { id: 1, layer: 'IfcWall', meshes: [boxMesh(0, 0, 0, 4, 0.2, 3)] };
    const cut = (o: Partial<CutOptions>) => cutPlan([el], { z: 0, shift: [0, 0, 0], toMetre: mm, ...o });
    const x = cut({ axis: 0, z: 2 });
    expect([x.axis, x.at, x.z]).toEqual([0, 2000, 0]);
    expect(x.elements[0]!.lines.map((l) => [l.closed, corners(l.points)])).toEqual([[true, new Set(['0,0', '200,0', '200,3000', '0,3000'])]]);
    expect(x.bounds!.map((v) => Math.round(v * 1000) / 1000)).toEqual([0, 0, 200, 3000]);
    const y = cut({ axis: 1, z: 0.1 });
    expect([y.axis, y.at, y.z]).toEqual([1, 100, 0]);
    expect(corners(y.elements[0]!.lines[0]!.points)).toEqual(new Set(['0,0', '4000,0', '4000,3000', '0,3000']));
    const z = cut({ axis: 2, z: 1.2 });
    expect([z.axis, z.at, z.z]).toEqual([2, 1200, 1200]);
    expect(corners(z.elements[0]!.lines[0]!.points)).toEqual(new Set(['0,0', '4000,0', '4000,200', '0,200']));
    // 평면을 걸치지 않는 요소(상자)는 건너뛴다
    expect(cut({ axis: 0, z: 5 }).elements).toEqual([]);
    // DXF 높이: 수직 단면은 38·$EXTMIN/$EXTMAX z가 0
    const d = readDxf(planDxf(x, mm));
    expect(one(d.entities[0]!, 38)).toBe('0.0');
    expect([d.header.get('$EXTMIN'), d.header.get('$EXTMAX')]).toEqual([['0.0', '0.0', '0.0'], ['200.0', '3000.0', '0.0']]);
  });

  it('follows the mesh matrix, origin and shift on the other axes too', () => {
    // 17차 같은 그물(z축 90° 돌림 + 옮김): 모형(m) x 999~1001 · y 2000~2001 · z 0~1
    const shift = [1000, 2000, 50];
    const local = boxMesh(-0.5, -1, -0.5, 0.5, 1, 0.5);
    const matrix = Float64Array.from([0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 1, 0, -49.5, 1]);
    const el: CutElement = { id: 7, layer: 'IfcColumn', meshes: [{ positions: local.positions, indices: local.indices, matrix, origin: [0.5, 1, 0] }] };
    const x = cutPlan([el], { z: 0, axis: 0, shift, toMetre: 1 });
    expect(x.at).toBeCloseTo(1000, 9);
    expect(x.bounds!.map((v) => Math.round(v * 1e6) / 1e6)).toEqual([2000, 0, 2001, 1]);
    const y = cutPlan([el], { z: 0.5, axis: 1, shift, toMetre: 1 });
    expect(y.at).toBeCloseTo(2000.5, 9);
    expect(y.bounds!.map((v) => Math.round(v * 1e6) / 1e6)).toEqual([999, 0, 1001, 1]);
    expect([x, y].map((c) => c.elements[0]!.lines.map((l) => [l.closed, l.points.length]))).toEqual([[[true, 8]], [[true, 8]]]);
  });

  it('clips segments to the section box face rectangle, keeping inner end points bit for bit', () => {
    const r = [0, 0, 1, 1];
    const inside = [0.1, 0.2, 0.3, 0.4];
    expect(clipSegments(inside, r)).toEqual(inside);
    expect(clipSegments([-1, 0.5, 2, 0.5], r)).toEqual([0, 0.5, 1, 0.5]);
    expect(clipSegments([0.5, 0.5, 0.5, 3], r)).toEqual([0.5, 0.5, 0.5, 1]);
    // 밖 · 경계 위 · 밖의 평행선
    expect(clipSegments([2, 2, 3, 3], r)).toEqual([]);
    expect(clipSegments([0, 0, 1, 0], r)).toEqual([0, 0, 1, 0]);
    expect(clipSegments([-1, 2, 3, 2], r)).toEqual([]);
    // 긴 벽을 상자 x 2~5 m로: 양 끝 변은 빠지고 두 긴 변만 열린 선으로 남는다(상자 경계를 따라 닫지 않음). 상자와 겹치지 않는 요소는 건너뛴다
    const wall: CutElement = { id: 1, layer: 'IfcWall', meshes: [boxMesh(0, 0, 0, 10, 0.2, 3)], bbox: Float32Array.from([0, 0, 0, 10, 0.2, 3]) };
    const far: CutElement = { id: 2, layer: 'IfcColumn', meshes: [boxMesh(20, 0, 0, 21, 1, 3)], bbox: Float32Array.from([20, 0, 0, 21, 1, 3]) };
    const cut = cutPlan([wall, far], { z: 1.2, axis: 2, clip: [2, -1, 5, 1], shift: [0, 0, 0], toMetre: mm });
    expect(cut.elements.map((e) => e.id)).toEqual([1]);
    const lines = cut.elements[0]!.lines.map((l) => [l.closed, [...corners(l.points)].sort()]);
    expect(lines.sort()).toEqual([
      [false, ['2000,0', '5000,0']],
      [false, ['2000,200', '5000,200']],
    ]);
    expect(cut.bounds!.map((v) => Math.round(v * 1000) / 1000)).toEqual([2000, 0, 5000, 200]);
  });

  it('picks the cut plane of the section that is on: axis sections (flipped or not) and one face of the section box', () => {
    const k = mm;
    const x = sectionJob([{ normal: [1, 0, 0], offset: 5, axis: 'x' }], null, [0, 0, 0], k)!;
    expect([x.cut.axis, x.cut.z, x.cut.clip, x.tail, x.empty, x.saved(9, 3)]).toEqual([0, 5, undefined, 'section-X-5000', SECTION_DXF_EMPTY, sectionSavedText(9, 3)]);
    // 「방향 뒤집기」(법선 −X)도 같은 평면, 원점 이동은 이름에 되돌림
    const flipped = sectionJob([{ normal: [-1, 0, 0], offset: -5, axis: 'x' }], null, [100, 0, 0], k)!;
    expect([flipped.cut.z, flipped.tail]).toEqual([5, 'section-X-105000']);
    expect(sectionJob([{ normal: [0, 0, 1], offset: 1.2, axis: 'z' }], null, [0, 0, 0], k)!.tail).toBe('section-Z-1200');
    // 층 평면·꺼짐은 단면 DXF가 아니다
    expect(sectionJob([{ normal: [0, 0, 1], offset: 1.2, id: 'plan', axis: 'z' }], null, [0, 0, 0], k)).toBeNull();
    expect(sectionJob([], null, [0, 0, 0], k)).toBeNull();
    // 섹션 박스: 면 번호 = boxPlanes 차례(+x −x +y −y +z −z), 자를 사각형 = 상자의 다른 두 축(도면 축 차례)
    const box = boxPlanes([0, 0, 0, 10, 6, 4.2]).map((p) => ({ normal: p.normal, offset: p.offset, id: p.id }));
    const top = sectionJob(box, 4, [0, 0, 0], k)!;
    expect([top.cut.axis, top.cut.z, top.cut.clip, top.tail, top.empty]).toEqual([2, 4.2, [0, 0, 10, 6], 'box-Zmax-4200', BOX_DXF_EMPTY]);
    const left = sectionJob(box, 1, [0, 0, 0], k)!;
    expect([left.cut.axis, left.cut.z, left.cut.clip, left.tail]).toEqual([0, 0, [0, 0, 6, 4.2], 'box-Xmin-0']);
    expect(sectionJob(box, 2, [0, 0, 0], k)!.cut.clip).toEqual([0, 0, 10, 4.2]);
    // 면을 주지 않거나 상자가 아니면 null
    expect(sectionJob(box, null, [0, 0, 0], k)).toBeNull();
    expect(sectionJob([{ normal: [1, 0, 0], offset: 5, axis: 'x' }], 4, [0, 0, 0], k)).toBeNull();
    // 면 메뉴는 여섯 면을 한 번씩
    expect(BOX_FACES.map(([i]) => i).sort()).toEqual(BOX_IDS.map((_, i) => i));
  });
});

// ───────────────────────── 예제 집(실제 모델 세션) ─────────────────────────

/**
 * 예제 집을 실제 모델 세션(해석·색인·형상)으로 열어 색인과 형상 묶음을 받는다.
 * 18차: 형상은 제품마다 시간 한도(50 ms — src/ifc/geom/jobs.ts)가 있어 시험을 여럿 함께 돌리는 부하로 넘으면 개구부를 빼지 못한 벽이 나온다
 * (경고 time-budget — 18차 첫 전체 실행에서 1층 남쪽 벽이 창 자리까지 통째로 잘림). 그 경고가 있으면 다시 연다(네 번까지)
 */
async function sampleScene(): Promise<{ index: ModelIndexData; builder: SceneBuilder }> {
  const buf = readFileSync(SAMPLE);
  for (let attempt = 0; ; attempt++) {
    const posts: (FromModel | { t: 'batch'; batch: GeometryBatch })[] = [];
    const session = new ModelSession((m) => void posts.push(m as FromModel));
    await session.receive({ t: 'open', req: 1, model: 1, name: 'opencad-sample-house.ifc', bytes: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer, opts: { geometry: true } } as ToModel);
    const index = (posts.find((m) => m.t === 'index') as { data: ModelIndexData }).data;
    const builder = new SceneBuilder(1);
    const batches = posts.filter((m) => m.t === 'batch').map((m) => (m as { batch: GeometryBatch }).batch);
    for (const b of batches) builder.add(b);
    if (attempt >= 4 || !batches.some((b) => b.warnings.some((w) => w.code === 'time-budget'))) return { index, builder };
  }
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

/** 앱과 같은 보이기(실·개구부 클래스 숨김, 격리 없음)로 sectionJob의 평면에서 잘라 DXF를 쓴다 */
function sectionDxf(index: ModelIndexData, builder: SceneBuilder, cut: CutOptions): string {
  const tree = new TreeModel(index.tree, index.classes);
  const vis = new Visibility(tree);
  const els = planElements(builder.products, builder.meshes, (id) => vis.visible(id) && !vis.ghosted(id), (id) => tree.className(tree.nodeOf(id)));
  return planDxf(cutPlan(els, cut), cut.toMetre);
}
const shape = (d: DxfRead, layer: string): number[] => d.entities.filter((e) => one(e, 8) === layer).map((e) => Math.round(area(points(e))));

describe('section DXF of the sample house (18차)', () => {
  it('cuts X = 5000 mm on Y·Z: the south walls around the 1F window, the north walls, the window, both floor slabs and the roof', async () => {
    const { index, builder } = await sampleScene();
    const k = index.lengthUnit.toMetre;
    const job = sectionJob([{ normal: [1, 0, 0], offset: 5000 * k - index.shift[0]!, axis: 'x' }], null, index.shift, k)!;
    expect(job.tail).toBe('section-X-5000');
    const d = readDxf(sectionDxf(index, builder, job.cut));
    expect(d.entities.every((e) => e.type === 'LWPOLYLINE' && one(e, 70) === '1' && one(e, 90) === '4' && one(e, 38) === '0.0')).toBe(true);
    // 벽 두께 200 × 높이: 1층 남쪽은 창(바닥 900~2100) 위아래 900씩, 1층 북쪽·2층 남북은 3000 통째
    expect(shape(d, 'IfcWall').sort((a, b) => a - b)).toEqual([180_000, 180_000, 600_000, 600_000, 600_000]);
    expect(shape(d, 'IfcWindow')).toEqual([60 * 1200]);
    // 슬래브: 층 바닥 아래 200 × 집 폭 6000 둘, 지붕 200 × 6600(처마 300씩)
    expect(shape(d, 'IfcSlab').sort((a, b) => a - b)).toEqual([1_200_000, 1_200_000, 1_320_000]);
    expect([d.header.get('$EXTMIN'), d.header.get('$EXTMAX')]).toEqual([['-300.0', '-200.0', '0.0'], ['6300.0', '6200.0', '0.0']]);
  });

  it('cuts Y = 3000 mm on X·Z through the west and east windows of both storeys', async () => {
    const { index, builder } = await sampleScene();
    const k = index.lengthUnit.toMetre;
    const job = sectionJob([{ normal: [0, -1, 0], offset: -(3000 * k - index.shift[1]!), axis: 'y' }], null, index.shift, k)!;
    expect(job.tail).toBe('section-Y-3000');
    const d = readDxf(sectionDxf(index, builder, job.cut));
    expect([shape(d, 'IfcWall').length, shape(d, 'IfcWindow').length, shape(d, 'IfcSlab').length]).toEqual([8, 4, 3]);
    expect(shape(d, 'IfcWall').every((a) => a === 180_000)).toBe(true);
    expect(shape(d, 'IfcSlab').sort((a, b) => a - b)).toEqual([2_000_000, 2_000_000, 2_120_000]);
    expect([d.header.get('$EXTMIN'), d.header.get('$EXTMAX')]).toEqual([['-300.0', '-200.0', '0.0'], ['10300.0', '6200.0', '0.0']]);
  });

  it('cuts the top face of a section box at 4200 mm and keeps only what lies inside the box (x up to 5000 mm): the walls crossing the box side stay open', async () => {
    const { index, builder } = await sampleScene();
    const k = index.lengthUnit.toMetre;
    const sh = index.shift;
    const box = boxPlanes([-1 - sh[0]!, -1 - sh[1]!, -1 - sh[2]!, 5000 * k - sh[0]!, 7 - sh[1]!, 4200 * k - sh[2]!]).map((p) => ({ normal: p.normal, offset: p.offset, id: p.id }));
    const job = sectionJob(box, 4, sh, k)!;
    expect(job.tail).toBe('box-Zmax-4200');
    const d = readDxf(sectionDxf(index, builder, job.cut));
    // 2층 벽: 남쪽 창 사이 조각 0~1750·3250~(5000), 북쪽 0~2250·3750~(5000), 서쪽 창 위아래 둘 — 동쪽 벽은 상자 밖. 창: 남·북·서 하나씩
    const walls = d.entities.filter((e) => one(e, 8) === 'IfcWall');
    expect([walls.length, shape(d, 'IfcWindow').length, d.entities.length]).toEqual([6, 3, 9]);
    expect(walls.filter((e) => one(e, 70) === '0').map((e) => [one(e, 90), Math.max(...points(e).map(([x]) => x))])).toEqual([
      ['4', 5000],
      ['4', 5000],
    ]);
    expect(d.entities.every((e) => one(e, 38) === '4200.0')).toBe(true);
    expect(d.header.get('$EXTMAX')![0]).toBe('5000.0');
    // 상자 앞면(Y 최소)은 형상 밖이라 잘린 것이 없다
    const front = sectionJob(box, 3, sh, k)!;
    expect(cutPlan(planElements(builder.products, builder.meshes, () => true, () => 'X'), front.cut).elements).toEqual([]);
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

/** 층 평면·단면에 쓰는 뷰어 기능만 흉내 낸 가짜(단면 평면 목록·투영·고르기 알림) — 나머지는 아무 일 없음 */
class FakeViewer {
  planes: { normal: number[]; offset: number; id?: string; axis?: 'x' | 'y' | 'z' }[] = [];
  /** 축 단면 0.5(범위 가운데)의 장면 좌표(18차 — 예제 집 범위 x −0.3~10.3 · y −0.3~6.3 · z −0.2~6.2 m의 가운데) */
  mid = [5, 3, 3];
  readonly canvas = document.createElement('canvas');
  pickCb: unknown = null;
  get sections(): { normal: number[]; offset: number; id?: string }[] {
    return this.planes;
  }
  setSections(list: readonly { normal: readonly number[]; offset: number; id?: string }[] | null): void {
    this.planes = (list ?? []).map((p) => ({ normal: [...p.normal], offset: p.offset, id: p.id }));
  }
  /** 축 단면(코어처럼 id 없이 축을 알린다 — section.ts sectionKind). 0.5만 쓴다(앱 메뉴) */
  setSectionAxis(axis: 'x' | 'y' | 'z'): void {
    const k = 'xyz'.indexOf(axis);
    const normal = [0, 0, 0];
    normal[k] = 1;
    this.planes = [{ normal, offset: this.mid[k]!, axis }];
  }
  /** 평면 index를 축 좌표 value로(world — 섹션 박스 손잡이·범위 입력과 같은 부름) */
  setSectionPosition(value: number, opts: { world?: boolean; index?: number } = {}): void {
    const p = this.planes[opts.index ?? 0]!;
    const k = p.normal.findIndex((v) => v !== 0);
    p.offset = value * p.normal[k]!;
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
/** 문서 메뉴를 열어 「층 평면 DXF로 저장」(18차: 다른 항목도) 항목을 찾는다(메뉴는 연 채로) */
function dxfItem(root: HTMLElement, label = '층 평면 DXF로 저장'): HTMLButtonElement {
  root.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  return [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === label)!;
}
/** 단면 메뉴 항목을 누른다 */
function sectionMenu(root: HTMLElement, label: string): void {
  root.querySelector<HTMLButtonElement>('button[aria-label="단면"]')!.click();
  [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === label)!.click();
}
/** 문서 메뉴를 고르는 실제 모델 세션·가짜 뷰어 앱(예제 집을 열고 형상을 다 받은 뒤) */
async function sampleApp(): Promise<{ app: IfcApp; root: HTMLElement; fake: FakeViewer }> {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  const box: { fake?: FakeViewer } = {};
  const app = new IfcApp(root, { client: new ModelClient({ createModelWorker: () => new SessionWorker() }), viewer: () => asViewer((box.fake = new FakeViewer())) });
  app.mount();
  apps.push(app);
  expect(await app.openFile(new Blob([readFileSync(SAMPLE)]), 'opencad-sample-house.ifc')).toBe(true);
  for (let i = 0; i < 400 && !box.fake?.pickCb; i++) await new Promise((r) => setTimeout(r, 10));
  return { app, root, fake: box.fake! };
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

describe('「단면 DXF로 저장」 in the document menu (18차)', () => {
  // 앱 시험의 단면은 개구부가 없는 자리(X 9000 mm · Z 5500 mm)를 자른다 — 앱 안 모델 세션도 시험 부하로 형상 시간 한도를 넘을 수 있어(sampleScene) 개구부를 뺐든 못 뺐든 같은 단면선이 되게
  it('is usable only while an axis section or the section box is on and saves <name>-section-X-<position>.dxf of the axis section', async () => {
    const { root, fake } = await sampleApp();
    let item = dxfItem(root, '단면 DXF로 저장');
    expect(item.disabled).toBe(true);
    expect(item.title).toBe(SECTION_DXF_HINT);
    closeMenu();
    fake.mid[0] = 9;
    sectionMenu(root, '단면 X');
    expect(fake.planes).toEqual([{ normal: [1, 0, 0], offset: 9, axis: 'x' }]);
    // 층 평면 DXF는 층 평면 보기에서만
    expect(dxfItem(root).disabled).toBe(true);
    closeMenu();
    item = dxfItem(root, '단면 DXF로 저장');
    expect(item.disabled).toBe(false);
    item.click();
    for (let i = 0; i < 200 && !saved.length; i++) await tick();
    expect(saved.map((s) => s.name)).toEqual(['opencad-sample-house-section-X-9000.dxf']);
    expect(saved[0]!.blob.type).toBe('image/vnd.dxf');
    // 남북 벽 두 층(개구부 사이) 넷 · 슬래브 둘 · 지붕
    const d = readDxf(new TextDecoder().decode(await readBytes(saved[0]!.blob)));
    expect(d.entities.map((e) => one(e, 8)).sort()).toEqual(['IfcSlab', 'IfcSlab', 'IfcSlab', 'IfcWall', 'IfcWall', 'IfcWall', 'IfcWall']);
    expect(vi.mocked(trackExport).mock.calls).toEqual([['dxf']]);
    expect(toasts(root)).toContain('단면 DXF를 저장했습니다(단면선 7개 · 도면층 2개).');
    // 층 평면 보기는 단면 DXF가 아니다
    storeyChip(root, '1F', '평면').click();
    expect(dxfItem(root, '단면 DXF로 저장').disabled).toBe(true);
    closeMenu();
    // 단면을 끄면 다시 누를 수 없다
    sectionMenu(root, '단면 Y');
    sectionMenu(root, '단면 끄기');
    expect(dxfItem(root, '단면 DXF로 저장').disabled).toBe(true);
  });

  it('asks which face of the section box to cut, tells how to move the face when it crosses nothing, and saves the face cut inside the box', async () => {
    const { root, fake } = await sampleApp();
    sectionMenu(root, '섹션 박스(고른 것 둘레)');
    expect(fake.planes.map((p) => p.id)).toEqual([...BOX_IDS]);
    const pickFace = async (label: string): Promise<void> => {
      dxfItem(root, '단면 DXF로 저장').click();
      let menu: Element | null = null;
      for (let i = 0; i < 200 && !menu; i++) {
        await tick();
        menu = document.querySelector(`.menu[aria-label="${BOX_FACE_MENU}"]`);
      }
      expect([...menu!.querySelectorAll('.menu-label')].map((l) => l.textContent)).toEqual(BOX_FACES.map(([, l]) => l));
      [...menu!.querySelectorAll<HTMLButtonElement>('.menu-item')].find((b) => b.textContent === label)!.click();
    };
    // 처음 만든 상자는 형상 둘레에 여유가 있어 윗면이 형상을 지나지 않는다
    await pickFace('Z 최대 면(위)');
    for (let i = 0; i < 200 && !toasts(root).includes(BOX_DXF_EMPTY); i++) await tick();
    expect(toasts(root)).toContain(BOX_DXF_EMPTY);
    expect(saved).toEqual([]);
    // 윗면을 5500 mm로 옮기면(손잡이·범위 입력과 같은 코어 부름) 2층 창 위의 벽 넷을 자른다(상자가 집 전체를 덮음)
    fake.setSectionPosition(5.5, { world: true, index: 4 });
    await pickFace('Z 최대 면(위)');
    for (let i = 0; i < 200 && !saved.length; i++) await tick();
    expect(saved.map((s) => s.name)).toEqual(['opencad-sample-house-box-Zmax-5500.dxf']);
    const d = readDxf(new TextDecoder().decode(await readBytes(saved[0]!.blob)));
    expect(d.entities.map((e) => [one(e, 8), one(e, 70), one(e, 38)])).toEqual(Array(4).fill(['IfcWall', '1', '5500.0']));
    expect(toasts(root)).toContain('단면 DXF를 저장했습니다(단면선 4개 · 도면층 1개).');
    expect(vi.mocked(trackExport).mock.calls).toEqual([['dxf']]);
  });
});
