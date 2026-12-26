// @vitest-environment jsdom
/**
 * 17차 층 평면 DXF(README 「아직 안 되는 것」 DXF 평면 출력): 그물 자르기·폴리선 잇기(plancut.ts), DXF 쓰기(dxf.ts), 앱 문서 메뉴 「층 평면 DXF로 저장」.
 * 18차: 축 단면(X·Y·Z)·섹션 박스 면 단면 DXF(도면 축·상자 사각형으로 자르기·sectionJob, 문서 메뉴 「단면 DXF로 저장」과 섹션 박스 면 메뉴),
 * R2000 배치(ACAD_LAYOUT 사전·Model·Layout1 LAYOUT 객체·BLOCK_RECORD 340).
 * 19차: 잘린 면 해치와 너머로 보이는 모서리(beyond.ts — 가려진 선 지우기, 무작위 상자들을 점마다 센 답과 견줌), 남은 필수 사전
 * (ACAD_MLINESTYLE·ACAD_PLOTSETTINGS·ACAD_PLOTSTYLENAME)·CLASSES 절·도면층 370·390, 형상 시간 한도의 시계를 멈춰 시험 부하에 흔들리지 않게(stopClock).
 * 20차: 층 평면의 문 열림(doorswing.ts — 여는 방식마다)과 절단 높이 위의 보·지붕 파선, 그 자료를 내는 워커 질의(src/ifc/model/plansymbols.ts).
 * 21차: 다른 층에 든 바로 위의 보·지붕(storeyAbove — 층 격리로만 안 보이는 것, 바로 위층 절단 높이까지, 층 사이 바닥 슬래브가 가림).
 * 22차: 미닫이·접이문의 여는 쪽 표시(doorswing.ts)와 계단 오름 화살표(planmarks.ts — 디딤면의 높이 차례, 확실하지 않은 계단은 그리지 않음).
 * 36차: 방 번호·이름·면적 글자(roomtext.ts — 오목한 방·구멍·작은 샤프트에서도 방 안, 수량이 없으면 자른 윤곽 넓이, 방이 없으면 전과 같은 글).
 * 37차: 격자 축선과 축 이름(gridAxes·IfcGrid-GRID·CENTER), 단면의 방 번호·이름. 격자가 없으면 전과 같은 글.
 * 38차: 층 평면의 축 사이 치수(IfcGrid-DIMS), 단면의 격자 축선(gridCuts), 글자가 들어갈 자리가 없는 방.
 * 39차: 돌려 놓은 격자의 치수(그 축을 따라), 자른 평면에 끝이 닿기만 한 축.
 * 69차: 돌린 층 평면과 수평 단면(문 열림·계단·위쪽 보·방 글자·격자 치수까지 돌리지 않은 집의 도면과 같은지).
 * 71차: 문서 메뉴 「DXF에 켜 나눠 그리기」(켜고 끄기, 메뉴를 닫지 않음, 숨긴 요소, 알림). 나눈 넓이와 자리는 layerdraw.test.ts.
 * 72차: 문서 메뉴 「DXF에 치수 넣기」(켜고 끄기, 숨긴 벽, 알림). 치수의 값과 자리는 walldims.test.ts.
 * 73차: 같은 항목을 켜고 저장한 단면의 층 높이. 값과 자리는 levelmarks.test.ts.
 * 만든 DXF는 저장소 밖 도구 없이 아래 작은 읽개(readDxf)로 다시 읽어 그룹 코드 짝·절 짝·R2000 필수 표·두 공간 블록·루트 사전·배치·핸들 겹침·주인(330)·도면층 정의·점 수를 본다.
 * 예제 집(public/samples/opencad-sample-house.ifc)은 실제 모델 세션으로 열어 층마다·단면마다 단면선 수·넓이·범위를 그 집을 지은 수(tools/sample/make-sample.mjs)와 견준다.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { trackExport } from 'opencad-site-kit/analytics';
import type { Viewer3d } from 'opencad-viewer3d';
import { IfcApp, readBytes } from '../../src/app/app';
import { LAYERS_HINT, PLAN_DXF_HINT, SECTION_DXF_HINT, DIMS_HINT } from '../../src/app/hints';
import { ModelClient } from '../../src/app/client';
import { exportName } from '../../src/app/csv';
import { closeMenu } from '../../src/app/menu';
import { groupLoops, lookBeyond, traceLoops } from '../../src/app/beyond';
import { doorSwings, swingPoints } from '../../src/app/doorswing';
import { BEYOND_LAYER, BOX_DXF_EMPTY, BOX_FACE_MENU, BOX_FACES, CLIMB_LAYER, coordDecimals, cutDxf, DIM_LAYER, dxfReal, dxfText, DXF_WORKING, GRID_LAYER, HATCH_LAYER, insUnits, OVERHEAD_LAYER, PLAN_DXF_EMPTY, planCounts, planDxf, planJob, planSavedText, ROOM_LAYER, storeyAbove, SECTION_DXF_EMPTY, sectionJob, sectionSavedText, SWING_LAYER, tightText, type DrawingCounts, type DxfJob } from '../../src/app/dxf';
import { gridAxes, gridCuts } from '../../src/app/griddraw';
import { clipSegments, cutPlan, joinSegments, planElements, type CutElement, type CutMesh, type CutOptions, type SceneMesh } from '../../src/app/plancut';
import { arrow, stairClimbs } from '../../src/app/planmarks';
import { encodeStepString } from '../../src/ifc/write/encode';
import { pickType } from '../../src/app/save';
import { SceneBuilder } from '../../src/app/scene';
import { BOX_IDS, boxPlanes, planCutZ } from '../../src/app/section';
import { turnedPlanes } from '../../src/app/sectionturn';
import { TreeModel } from '../../src/app/tree';
import { Visibility } from '../../src/app/visibility';
import type { DoorSwing, FromModel, GeometryBatch, ModelIndexData, PlanSymbols, ToModel } from '../../src/contracts';
import { featureEdges } from '../../src/ifc/geom/pack';
import { ModelSession } from '../../src/worker/session';
import { tick, until } from './fakes';
import { LocalWorker } from './localworker';
import { solidIfc, type El, type Mat } from '../worker/solidifc';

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
  // DXF 하나에 수천 번 부른다: 어긋날 때만 expect를 만든다
  if (v.length !== 1) expect(v, `${o.type} ${code}`).toHaveLength(1);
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
 * - 절: SECTION … ENDSEC 짝으로 HEADER → CLASSES → TABLES → BLOCKS → ENTITIES → OBJECTS 차례. CLASSES는 이 파일이 쓰는 클래스 객체 셋(19차).
 * - 표: TABLE … ENDTAB 짝, 아홉 표(TABLES)가 그 차례로 모두, 머리는 5 핸들 · 330 0 · 100 AcDbSymbolTable · 70 항목 수,
 *   항목은 핸들(DIMSTYLE만 105) · 330 그 표 · 100 AcDbSymbolTableRecord, 꼭 있어야 할 항목(*ACTIVE·ByBlock·ByLayer·Continuous·0·Standard·ACAD·두 공간).
 * - 블록: 두 공간마다 BLOCK·ENDBLK 짝, 330은 그 이름의 BLOCK_RECORD, 100 AcDbEntity → AcDbBlockBegin/End, 8 0, 도면 공간은 67 1.
 * - 도형: 330은 *Model_Space BLOCK_RECORD, 100 AcDbEntity 다음 AcDbPolyline/AcDbLine/AcDbHatch, 도면층(8)은 LAYER 표에, LWPOLYLINE의 90은 10·20 점 수,
 *   HATCH(19차 — hatchLoops)는 단색 채움과 닫힌 폴리선 경계만.
 * - 객체: 첫 객체는 루트 DICTIONARY(330 0), 사전마다 3·350 짝이고 350은 OBJECTS의 객체이며 그 객체의 주인(330)과 반응자는 가리킨 사전, 루트에 ACAD_GROUP·ACAD_LAYOUT과
 *   19차 ACAD_MLINESTYLE(Standard)·ACAD_PLOTSETTINGS·ACAD_PLOTSTYLENAME(기본값 340 = Normal 자리 표시).
 * - 배치(18차 — DXF Reference 「LAYOUT」·「BLOCK_RECORD」): ACAD_LAYOUT 사전의 Model·Layout1이 LAYOUT 객체(100 AcDbPlotSettings → AcDbLayout, 칸마다 하나씩),
 *   AcDbLayout의 330은 그 공간의 BLOCK_RECORD이고 그 BLOCK_RECORD의 340은 그 LAYOUT(70은 R2007부터라 없음), Model의 331은 VPORT *ACTIVE.
 * - 핸들: 모두 하나씩 · 겹치지 않는 16진수 · $HANDSEED보다 작음, 0이 아닌 330·331·340·350·390은 모두 있는 핸들을 가리킴, 도면층의 선 종류(6)는 LTYPE 표에.
 * - 도면층(19차): 390은 Normal 자리 표시, 370 선가중치.
 */
function readDxf(text: string): DxfRead {
  expect(/^[\x20-\x7e\r\n]*$/.test(text), 'ASCII').toBe(true);
  expect(text.endsWith('\r\n')).toBe(true);
  expect(text.replace(/\r\n/g, '').includes('\n'), 'CRLF만').toBe(false);
  const lines = text.slice(0, -2).split('\r\n');
  expect(lines.length % 2, '줄 짝').toBe(0);
  const pairs: [number, string][] = [];
  for (let i = 0; i < lines.length; i += 2) {
    if (!/^ *\d{1,4}$/.test(lines[i]!)) expect.unreachable(`줄 ${i + 1}: ${lines[i]}`);
    const code = Number(lines[i]);
    const v = lines[i + 1]!;
    // 실수 값(10~59 · 210~239): 지수 꼴 없이
    if (((code >= 10 && code <= 59) || (code >= 210 && code <= 239)) && !/^-?\d+\.\d+$/.test(v)) expect.unreachable(`실수 ${code}: ${v}`);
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
      if (pairs[j]![0] === 0 && pairs[j]![1] === 'SECTION') expect.unreachable(`절 안 SECTION: ${j}`);
      j++;
    }
    expect(j < pairs.length, `${name} ENDSEC`).toBe(true);
    sections.push({ name, body: pairs.slice(i + 2, j) });
    i = j + 1;
  }
  expect(i, 'EOF 앞까지 절').toBe(pairs.length - 1);
  expect(sections.map((s) => s.name)).toEqual(['HEADER', 'CLASSES', 'TABLES', 'BLOCKS', 'ENTITIES', 'OBJECTS']);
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
        if (!out.length) expect.unreachable(`객체 밖 ${c}`);
        out[out.length - 1]!.codes.push([c, v]);
      }
    }
    return out;
  };
  // 클래스(19차): 칸마다 하나씩, 91 개수는 R2004부터라 없다
  const classes = objects(body('CLASSES'));
  for (const c of classes) {
    expect(c.type).toBe('CLASS');
    expect([3, 90, 280, 281].map((k) => one(c, k))).toEqual(['ObjectDBX Classes', '0', '0', '0']);
    expect(all(c, 91)).toEqual([]);
  }
  expect(classes.map((c) => [one(c, 1), one(c, 2)])).toEqual([
    ['ACDBDICTIONARYWDFLT', 'AcDbDictionaryWithDefault'],
    ['ACDBPLACEHOLDER', 'AcDbPlaceHolder'],
    ['LAYOUT', 'AcDbLayout'],
  ]);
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
    if (!['LINE', 'LWPOLYLINE', 'HATCH', 'ARC', 'TEXT'].includes(e.type)) expect.unreachable(`종류 ${e.type}`);
    if (one(e, 330) !== model) expect(one(e, 330), '도형 주인 = *Model_Space').toBe(model);
    if (!layerNames.has(one(e, 8))) expect.unreachable(`없는 도면층 ${one(e, 8)}`);
    if (e.type === 'LWPOLYLINE') {
      expect(all(e, 100)).toEqual(['AcDbEntity', 'AcDbPolyline']);
      const n = Number(one(e, 90));
      expect(all(e, 10)).toHaveLength(n);
      expect(all(e, 20)).toHaveLength(n);
      // 128(선 무늬를 꼭짓점마다 다시 시작하지 않음)은 격자 축선만(37차)
      expect(one(e, 8).endsWith(GRID_LAYER) ? ['128', '129'] : ['0', '1']).toContain(one(e, 70));
      one(e, 38);
    } else if (e.type === 'HATCH') {
      expect(all(e, 100)).toEqual(['AcDbEntity', 'AcDbHatch']);
      expect(hatchLoops(e).length).toBeGreaterThan(0);
    } else if (e.type === 'ARC') {
      // 20차 문 열림 호: 가운데·반지름은 AcDbCircle, 각(도, 0~360)은 AcDbArc
      expect(all(e, 100)).toEqual(['AcDbEntity', 'AcDbCircle', 'AcDbArc']);
      for (const c of [10, 20, 30, 40]) one(sub(e, 'AcDbCircle'), c);
      for (const c of [50, 51]) expect(Number(one(sub(e, 'AcDbArc'), c))).toBeLessThan(360);
    } else if (e.type === 'TEXT') {
      // 36차 방 글자: 하위 표지 둘(뒤의 것에 세로 맞춤 73), 가운데 맞춤, 글자 모양은 표에 있는 것
      expect(all(e, 100)).toEqual(['AcDbEntity', 'AcDbText', 'AcDbText']);
      expect([one(e, 72), one(e, 73)]).toEqual(['1', '2']);
      for (const c of [10, 20, 30, 11, 21, 31]) one(e, c);
      expect(Number(one(e, 40))).toBeGreaterThan(0);
      recordOf('STYLE', one(e, 7));
    } else {
      if (all(e, 100).join() !== 'AcDbEntity,AcDbLine') expect(all(e, 100)).toEqual(['AcDbEntity', 'AcDbLine']);
      for (const c of [10, 20, 30, 11, 21, 31]) one(e, c);
    }
  }
  // 객체: 루트 사전과 그 안의 사전·배치
  const objs = objects(body('OBJECTS'));
  for (const o of objs) expect(['DICTIONARY', 'LAYOUT', 'ACDBDICTIONARYWDFLT', 'MLINESTYLE', 'ACDBPLACEHOLDER']).toContain(o.type);
  const root = objs[0]!;
  expect(root.type).toBe('DICTIONARY');
  expect(all(root, 330), '루트 사전 주인').toEqual(['0']);
  const byHandle = new Map(objs.map((o) => [one(o, 5), o]));
  for (const o of objs.filter((x) => x.type.includes('DICTIONARY'))) {
    expect(all(o, 100)).toEqual(o.type === 'DICTIONARY' ? ['AcDbDictionary'] : ['AcDbDictionary', 'AcDbDictionaryWithDefault']);
    const keys = all(o, 3), refs = all(o, 350);
    expect(refs.length, '3·350 짝').toBe(keys.length);
    for (const h of refs) {
      const t = byHandle.get(h);
      expect(t && ownerOf(t), `객체 ${h} 주인`).toBe(one(o, 5));
      expect(reactorsOf(t!), `객체 ${h} 반응자`).toEqual([one(o, 5)]);
    }
  }
  expect(all(root, 3)).toEqual(['ACAD_GROUP', 'ACAD_LAYOUT', 'ACAD_MLINESTYLE', 'ACAD_PLOTSETTINGS', 'ACAD_PLOTSTYLENAME']);
  // 다중선 스타일 Standard와 플롯 스타일 이름 사전(19차 — OpenCAD DWG 앱이 필수로 두는 꼴)
  const inRoot = (name: string): DxfObject => byHandle.get(all(root, 350)[all(root, 3).indexOf(name)]!)!;
  expect(all(inRoot('ACAD_MLINESTYLE'), 3)).toEqual(['Standard']);
  const mline = byHandle.get(one(inRoot('ACAD_MLINESTYLE'), 350))!;
  expect([mline.type, all(mline, 100), one(mline, 2), one(mline, 71), all(mline, 49), all(mline, 6)]).toEqual(['MLINESTYLE', ['AcDbMlineStyle'], 'Standard', '2', ['0.5', '-0.5'], ['BYLAYER', 'BYLAYER']]);
  expect([inRoot('ACAD_PLOTSETTINGS').type, all(inRoot('ACAD_PLOTSETTINGS'), 3)]).toEqual(['DICTIONARY', []]);
  const plotStyles = inRoot('ACAD_PLOTSTYLENAME');
  expect([plotStyles.type, all(plotStyles, 3)]).toEqual(['ACDBDICTIONARYWDFLT', ['Normal']]);
  expect(one(plotStyles, 340), '기본 플롯 스타일').toBe(one(plotStyles, 350));
  expect(byHandle.get(one(plotStyles, 340))!.type).toBe('ACDBPLACEHOLDER');
  for (const l of tables.find((t) => t.name === 'LAYER')!.records) {
    expect(one(l, 390), `${one(l, 2)} 플롯 스타일`).toBe(one(plotStyles, 340));
    expect(['-3', '13']).toContain(one(l, 370));
  }
  expect(header.get('$PSTYLEMODE')).toEqual(['1']);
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
  expect(handles.filter((h) => !/^[0-9A-F]{1,16}$/.test(h))).toEqual([]);
  expect(new Set(handles).size, '핸들 겹침').toBe(handles.length);
  const seed = parseInt(header.get('$HANDSEED')![0]!, 16);
  expect(handles.filter((h) => !(parseInt(h, 16) < seed)), '$HANDSEED보다 작지 않은 핸들').toEqual([]);
  const known = new Set(handles);
  for (const o of [...tables.flatMap((t) => t.records), ...blocks, ...entities, ...objs])
    for (const code of [330, 331, 340, 350, 390]) for (const h of all(o, code)) if (h !== '0' && !known.has(h)) expect.unreachable(`없는 핸들: ${o.type} ${code} ${h}`);
  // 선 종류 무늬(20차 DASHED): 73 = 49·74의 수, 40 = 길이의 합. 무늬를 쓰면 $LTSCALE이 있다
  for (const l of tables.find((t) => t.name === 'LTYPE')!.records) {
    const dashes = all(l, 49).map(Number);
    expect([Number(one(l, 73)), all(l, 74)], `${one(l, 2)} 무늬`).toEqual([dashes.length, dashes.map(() => '0')]);
    expect(Number(one(l, 40))).toBeCloseTo(dashes.reduce((a, v) => a + Math.abs(v), 0), 6);
    if (dashes.length) expect(Number(header.get('$LTSCALE')![0])).toBeGreaterThan(0);
  }
  // 도면층의 선 종류
  const ltypes = new Set(tables.find((t) => t.name === 'LTYPE')!.records.map((r) => one(r, 2)));
  for (const l of tables.find((t) => t.name === 'LAYER')!.records) expect(ltypes.has(one(l, 6)), `${one(l, 2)} 선 종류`).toBe(true);
  return { header, tables, blocks, entities, objects: objs, handles };
}

/** 19차 HATCH의 경계 고리들(칸 차례 — DXF Reference 「HATCH」·「Boundary Path Data」): 단색(2 SOLID · 70 1), 경계마다 92 · 72 0 · 73 1 · 93 · 점 · 97 0 */
function hatchLoops(e: DxfObject): [number, number][][] {
  const c = e.codes.slice(e.codes.findIndex(([k, v]) => k === 100 && v === 'AcDbHatch') + 1);
  let at = 0;
  const take = (code: number): string => {
    if (c[at]?.[0] !== code) expect(c[at]?.[0], `HATCH 칸 ${at}`).toBe(code);
    return c[at++]![1];
  };
  expect([take(10), take(20)]).toEqual(['0.0', '0.0']);
  take(30);
  expect([take(210), take(220), take(230), take(2), take(70), take(71)]).toEqual(['0.0', '0.0', '1.0', 'SOLID', '1', '0']);
  const loops = Array.from({ length: Number(take(91)) }, (_, k) => {
    // 92: 바깥 1 + 폴리선 2, 구멍은 16 + 2
    expect([take(92), take(72), take(73)]).toEqual([k ? '18' : '3', '0', '1']);
    const p = Array.from({ length: Number(take(93)) }, (): [number, number] => [Number(take(10)), Number(take(20))]);
    expect(p.length).toBeGreaterThanOrEqual(3);
    expect(take(97)).toBe('0');
    return p;
  });
  expect([take(75), take(76), take(98)]).toEqual(['0', '1', '0']);
  expect(at).toBe(c.length);
  return loops;
}
/** 도면층 꼬리가 tail인 도형(단면선은 꼬리가 없다) */
const TAILS = ['-LAYR', BEYOND_LAYER, HATCH_LAYER, SWING_LAYER, OVERHEAD_LAYER, CLIMB_LAYER, ROOM_LAYER, GRID_LAYER];
const onLayers = (d: DxfRead, tail: string): DxfObject[] => d.entities.filter((e) => (tail ? one(e, 8).endsWith(tail) : !TAILS.some((t) => one(e, 8).endsWith(t))));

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
    expect(planCounts(cut)).toEqual({ lines: 0, fills: 0, beyond: 0, swings: 0, climbs: 0, overhead: 0, rooms: 0, layers: 0 });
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
    // 핸들: 표 9 + 항목(*ACTIVE 1 · 선 종류 3 · 도면층 4 · Standard 1 · ACAD 1 · Standard 1 · 두 공간 2) 13 + 블록 4 + 도형 4 + 객체 10(사전 여섯 · 배치 둘 · 다중선 스타일 ·
    // 플롯 스타일 자리 표시 — 18·19차) = 40개(1~28) → 다음 29
    expect(d.handles).toHaveLength(40);
    expect(d.header.get('$HANDSEED')).toEqual(['29']);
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
    const n = { lines: 9, fills: 8, beyond: 1200, swings: 0, climbs: 0, overhead: 0, rooms: 0, layers: 5 };
    expect([x.cut.axis, x.cut.z, x.cut.clip, x.tail, x.empty, x.saved(n)]).toEqual([0, 5, undefined, 'section-X-5000', SECTION_DXF_EMPTY, sectionSavedText(n)]);
    expect(x.saved(n)).toBe('단면 DXF를 저장했습니다(단면선 9개 · 해치 8개 · 너머 선 1,200개 · 도면층 5개).');
    // 「방향 뒤집기」(법선 −X)도 같은 평면, 원점 이동은 이름에 되돌림
    const flipped = sectionJob([{ normal: [-1, 0, 0], offset: -5, axis: 'x' }], null, [100, 0, 0], k)!;
    expect([flipped.cut.z, flipped.tail]).toEqual([5, 'section-X-105000']);
    // 19차 잘라 낸 쪽: 법선의 부호(뒤집으면 반대쪽에서 본다)
    expect([x.cut.side, flipped.cut.side]).toEqual([1, -1]);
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
    // 19차: 최대 면은 +쪽에서, 최소 면은 −쪽에서 상자 안(맞은편 면까지)을 본다
    expect([0, 1, 2, 3, 4, 5].map((f) => sectionJob(box, f, [0, 0, 0], k)!.cut).map((c) => [c.side, c.depth])).toEqual([[1, 10], [-1, 10], [1, 6], [-1, 6], [1, 4.2], [-1, 4.2]]);
    // 면을 주지 않거나 상자가 아니면 null
    expect(sectionJob(box, null, [0, 0, 0], k)).toBeNull();
    expect(sectionJob([{ normal: [1, 0, 0], offset: 5, axis: 'x' }], 4, [0, 0, 0], k)).toBeNull();
    // 면 메뉴는 여섯 면을 한 번씩
    expect(BOX_FACES.map(([i]) => i).sort()).toEqual(BOX_IDS.map((_, i) => i));
  });
});

// ───────────────────────── 해치·너머 모서리(순수, 19차) ─────────────────────────

/** 닫힌 그물(특징 모서리까지 — 형상 워커와 같은 셈) */
const solid = (m: { positions: Float32Array; indices: Uint32Array }): CutMesh => ({ ...m, closed: true, edges: Float32Array.from(featureEdges(m.positions, m.indices)) });
/** 여러 그물을 하나로(색이 같은 조각은 한 그물로 온다 — src/ifc/geom/jobs.ts) */
function merged(...list: { positions: Float32Array; indices: Uint32Array }[]): { positions: Float32Array; indices: Uint32Array } {
  let base = 0;
  const idx = list.flatMap((m) => {
    const out = [...m.indices].map((i) => i + base);
    base += m.positions.length / 3;
    return out;
  });
  return { positions: Float32Array.from(list.flatMap((m) => [...m.positions])), indices: Uint32Array.from(idx) };
}
const reversed = (m: { positions: Float32Array; indices: Uint32Array }) => ({ positions: m.positions, indices: Uint32Array.from([...m.indices].reverse()) });
const el = (id: number, ...meshes: CutMesh[]): CutElement => ({ id, layer: `Ifc${id}`, meshes });
const flatArea = (p: readonly number[]): number => area(Array.from({ length: p.length / 2 }, (_, k) => [p[k * 2]!, p[k * 2 + 1]!]));
/** 너머 모서리의 [요소, 닫힘, 점(mm로 둥글림)]들 */
const seen = (o: { beyond: { id: number; lines: { points: number[]; closed: boolean }[] }[] }) =>
  o.beyond.flatMap((e) => e.lines.map((l) => [e.id, l.closed, [...corners(l.points)].sort()] as const));
const top = { z: 2, shift: [0, 0, 0], toMetre: mm };

describe('hatches of the cut faces (pure, 19차)', () => {
  it('traces one loop per solid even when two solids of one mesh touch, and puts holes into the smallest loop around them', () => {
    // 맞닿은 두 상자(한 그물): 단면선은 갈래 점에서 끊기지만 고리는 둘 다 닫힌다
    const pair = lookBeyond([el(1, solid(merged(boxMesh(0, 0, 0, 1, 1, 3), boxMesh(1, 0, 0, 2, 1, 3))))], top);
    expect(pair.fills.map((f) => [f.id, f.regions.map((r) => [r.length, Math.round(flatArea(r[0]!))])])).toEqual([[1, [[1, 1e6], [1, 1e6]]]]);
    // 속 빈 기둥(안쪽 면은 거꾸로 감김): 영역 하나에 구멍 하나
    const hollow = lookBeyond([el(2, solid(merged(boxMesh(0, 0, 0, 4, 4, 3), reversed(boxMesh(1, 1, 0, 3, 3, 3)))))], top);
    expect(hollow.fills[0]!.regions.map((r) => r.map((p) => Math.round(flatArea(p))))).toEqual([[16e6, 4e6]]);
    // 감기가 한결같지 않은 그물(닫힘 표시 없음)은 이어서 닫힌 선으로 채운다
    const mixed = boxMesh(0, 0, 0, 1, 1, 3);
    for (let t = 0; t < mixed.indices.length; t += 6) mixed.indices.subarray(t, t + 3).reverse();
    expect(lookBeyond([el(3, { ...mixed })], top).fills[0]!.regions.map((r) => r.map((p) => Math.round(flatArea(p))))).toEqual([[1e6]]);
    // 방향을 모르는 고리의 구멍은 든 수의 짝홀로, 섬은 다시 바깥
    const sq = (a: number, b: number) => [a, a, b, a, b, b, a, b];
    expect(groupLoops([sq(0, 10), sq(1, 9), sq(2, 3), sq(20, 21)], false)).toEqual([[sq(0, 10), sq(1, 9)], [sq(2, 3)], [sq(20, 21)]]);
    // 닫히지 않는 갈래는 버린다
    expect(traceLoops([0, 0, 1, 0, 1, 0, 1, 1], 1e-6)).toEqual([]);
  });

  it('hatches neither open surfaces nor spaces and openings, and clips the hatch to the section box face', () => {
    const plate: CutMesh = { positions: Float32Array.from([5, 0, 0, 6, 0, 0, 6, 0, 3, 5, 0, 3]), indices: Uint32Array.from([0, 1, 2, 0, 2, 3]) };
    expect(lookBeyond([el(1, plate), { ...el(2, solid(boxMesh(0, 0, 0, 1, 1, 3))), empty: true }], top).fills).toEqual([]);
    const products = new Map([1, 2, 3].map((id) => [id, { meshes: [`m${id}`], bbox: Float32Array.from([0, 0, 0, 1, 1, 3]) }]));
    const names = ['', 'IfcSpace', 'IfcOpeningElement', 'IfcWall'];
    expect(planElements(products, [1, 2, 3].map((id) => ({ id: `m${id}`, ...boxMesh(0, 0, 0, 1, 1, 3) })), () => true, (id) => names[id]!).map((e) => e.empty)).toEqual([true, true, false]);
    const wall = lookBeyond([el(1, solid(boxMesh(0, 0, 0, 10, 0.2, 3)))], { ...top, clip: [2, -1, 5, 1] });
    expect(corners(wall.fills[0]!.regions[0]![0]!)).toEqual(new Set(['2000,0', '5000,0', '5000,200', '2000,200']));
  });
});

/** 둘레를 n으로 나눈 세운 원기둥 */
function cylinder(cx: number, cy: number, r: number, z0: number, z1: number, n: number): { positions: Float32Array; indices: Uint32Array } {
  const p: number[] = [], idx: number[] = [];
  for (let k = 0; k < n; k++) for (const z of [z0, z1]) p.push(cx + r * Math.cos(((k + 0.5) * 2 * Math.PI) / n), cy + r * Math.sin(((k + 0.5) * 2 * Math.PI) / n), z);
  for (let k = 0; k < n; k++) {
    const a = k * 2, b = ((k + 1) % n) * 2;
    idx.push(a, b, b + 1, a, b + 1, a + 1);
    if (k > 1) idx.push(0, a, a - 2, 1, a - 1, a + 1);
  }
  return { positions: Float32Array.from(p), indices: Uint32Array.from(idx) };
}

describe('edges seen beyond the cut (pure, 19차)', () => {
  it('breaks a line exactly where a nearer face starts to hide it and draws nothing that lies behind', () => {
    // 위에서 본 판(x 0~2 · y 0~2 m) 아래로 지나는 긴 막대: 판 밖 두 토막만, 끊긴 자리는 판의 변 그대로
    const view = lookBeyond([el(1, solid(boxMesh(0, 0, 1, 2, 2, 1.1))), el(2, solid(boxMesh(-1, 0.5, 0, 3, 1.5, 0.1))), el(3, solid(boxMesh(0.5, 0.5, 0.2, 1, 1, 0.4)))], top);
    expect(view.fills).toEqual([]);
    expect(seen(view)).toEqual([
      [1, true, ['0,0', '0,2000', '2000,0', '2000,2000']],
      [2, false, ['2000,1500', '2000,500', '3000,1500', '3000,500']],
      [2, false, ['-1000,1500', '-1000,500', '0,1500', '0,500']],
    ]);
  });

  it('hides what lies under the cut faces, also when nothing but the hatch covers it, and never lets spaces or openings hide', () => {
    // 잘린 벽(z 0~3) 바로 아래 슬래브: 벽 자리의 슬래브 변은 해치가 가리고 벽의 아래 변도 단면선과 겹쳐 그리지 않는다
    const wall = el(1, solid(boxMesh(0, 0, 0, 4, 0.2, 3)));
    const slab = el(2, solid(boxMesh(0, 0, -0.2, 6, 3, 0)));
    expect(seen(lookBeyond([wall, slab], top))).toEqual([[2, false, ['0,200', '0,3000', '4000,0', '6000,0', '6000,3000']]]);
    // 실(보이게 켠 것)은 단면선만: 바닥을 가리지 않고 제 모서리도 없다
    const room: CutElement = { ...el(3, solid(boxMesh(1, 1, 0, 5, 2, 3))), empty: true };
    expect(seen(lookBeyond([room, slab], top))).toEqual([[2, true, ['0,0', '0,3000', '6000,0', '6000,3000']]]);
  });

  it('draws the outline of round columns, which have no feature edge along their sides', () => {
    // 32각 · 10각(36° 꺾임 — 특징 모서리 40°에 못 미침) 원기둥을 앞(−Y)에서: 위아래 변과 좌우 윤곽 하나씩, 앞에 보이는 완만한 변은 없다
    for (const n of [32, 10]) {
      const view = lookBeyond([el(1, solid(cylinder(1, 5, 0.25, 0, 3, n)))], { z: 0, axis: 1, shift: [0, 0, 0], toMetre: mm });
      expect(view.beyond.map((e) => e.lines.map((l) => [l.closed, l.points.length]))).toEqual([[[true, 8]]]);
      const p = view.beyond[0]!.lines[0]!.points;
      const w = 250 * Math.cos(Math.PI / n);
      expect(Math.min(p[0]!, p[2]!, p[4]!)).toBeCloseTo(1000 - w, 2);
      expect(Math.max(p[0]!, p[2]!, p[4]!)).toBeCloseTo(1000 + w, 2);
    }
    // 네모 기둥의 옆 윤곽은 특징 모서리라 한 번만 그린다
    expect(seen(lookBeyond([el(2, solid(boxMesh(0, 5, 0, 1, 6, 3)))], { z: 0, axis: 1, shift: [0, 0, 0], toMetre: mm }))).toEqual([[2, true, ['0,0', '0,3000', '1000,0', '1000,3000']]]);
  });

  it('looks from the side that is cut away: a flipped X section and an unflipped Y section are seen from the left and the back (drawing x = −Y, −X)', () => {
    // x 0~1 쪽에 낮은 상자, x 3~4 쪽에 높은 상자(둘 다 y 1~2)
    const list = [el(1, solid(boxMesh(0, 1, 0, 1, 2, 1))), el(2, solid(boxMesh(3, 1, 0, 4, 2, 2)))];
    const view = (o: Partial<CutOptions>) => {
      const opts = { ...top, ...o };
      return [seen(lookBeyond(list, opts)), cutPlan(list, opts)] as const;
    };
    expect(view({ axis: 0, z: 2, side: 1 })[0]).toEqual([[1, true, ['1000,0', '1000,1000', '2000,0', '2000,1000']]]);
    expect(view({ axis: 0, z: 2, side: -1 })[0]).toEqual([[2, true, ['-1000,0', '-1000,2000', '-2000,0', '-2000,2000']]]);
    // 단면선도 같은 부호(y 1~2 m 상자를 자름), 자른 자리 너머로는 옆 변이 없다
    const [front, back] = [view({ axis: 1, z: 1.5, side: -1 })[1], view({ axis: 1, z: 1.5, side: 1 })[1]];
    expect([front, back].map((c) => c.bounds!.map((x) => Math.round(x) || 0))).toEqual([[0, 0, 4000, 2000], [-4000, 0, 0, 2000]]);
    // 위로 올려다본 수평 단면(천장 평면도)은 X·Y 그대로
    expect(view({ z: -1, side: -1 })[0]).toEqual([[1, true, ['0,1000', '0,2000', '1000,1000', '1000,2000']], [2, true, ['3000,1000', '3000,2000', '4000,1000', '4000,2000']]]);
  });

  it('keeps to the section box: its face rectangle and its depth', () => {
    const list = [el(1, solid(boxMesh(0, 0, 0, 10, 1, 1))), el(2, solid(boxMesh(2, 2, -5, 3, 3, -4)))];
    expect(seen(lookBeyond(list, { ...top, clip: [1, -1, 6, 4], depth: 3 }))).toEqual([
      [1, false, ['1000,0', '6000,0']],
      [1, false, ['1000,1000', '6000,1000']],
    ]);
    expect(seen(lookBeyond(list, { ...top, clip: [1, -1, 6, 4], depth: 10 })).map((l) => l[0])).toEqual([1, 1, 2]);
  });

  it('draws lines that lie on each other once', () => {
    // 앞면이 한 평면인 두 벽을 쌓고(높이 3 m에서 맞닿음) 아래 벽이 더 길다: 맞닿은 변은 아래 벽의 것 하나
    const list = [el(1, solid(boxMesh(0, 0, 0, 5, 0.2, 3))), el(2, solid(boxMesh(1, 0, 3, 4, 0.2, 6)))];
    expect(seen(lookBeyond(list, { z: -1, axis: 1, shift: [0, 0, 0], toMetre: mm }))).toEqual([
      [1, true, ['0,0', '0,3000', '5000,0', '5000,3000']],
      [2, false, ['1000,3000', '1000,6000', '4000,3000', '4000,6000']],
    ]);
    // 벽 앞면(y 0)을 뚫고 나온 45° 기둥: 밑변이 벽의 밑변과 겹치되 앞뒤가 엇갈린다. 한 선도 빠지지 않고 x 0~5 m가 빈틈없이 이어진다
    const turned = boxMesh(-0.5, -0.5, 0, 0.5, 0.5, 3);
    for (let i = 0; i < turned.positions.length; i += 3) {
      const [x, y] = [turned.positions[i]!, turned.positions[i + 1]!];
      turned.positions[i] = 2 + (x - y) * Math.SQRT1_2;
      turned.positions[i + 1] = 0.3 + (x + y) * Math.SQRT1_2;
    }
    const crossing = lookBeyond([el(1, solid(boxMesh(0, 0, 0, 5, 1, 3))), el(2, solid(turned))], { z: -1, axis: 1, shift: [0, 0, 0], toMetre: mm });
    const floor = crossing.beyond
      .flatMap((e) => e.lines.flatMap((l) => Array.from({ length: l.points.length / 2 - (l.closed ? 0 : 1) }, (_, k) => [0, 1, 2, 3].map((j) => l.points[(k * 2 + j) % l.points.length]!))))
      .filter((s) => Math.abs(s[1]!) < 0.1 && Math.abs(s[3]!) < 0.1)
      .map((s) => [Math.min(s[0]!, s[2]!), Math.max(s[0]!, s[2]!)])
      .sort((a, b) => a[0]! - b[0]!);
    expect(floor[0]![0]).toBeCloseTo(0, 1);
    expect(floor.at(-1)![1]).toBeCloseTo(5000, 1);
    for (let i = 1; i < floor.length; i++) expect(floor[i]![0]).toBeCloseTo(floor[i - 1]![1]!, 1);
    // 기둥이 벽 앞으로 나온 자리: 가운데에서 0.5·√2 − 0.3 m씩
    const reach = (Math.SQRT1_2 - 0.3) * 1000;
    expect(floor.some((s) => Math.abs(s[0]! - (2000 - reach)) < 0.1 && Math.abs(s[1]! - 2000) < 0.1)).toBe(true);
  });

  it('agrees with a point by point count on random tilted boxes: every sampled edge point is drawn exactly when no face or cut solid lies in front of it', () => {
    // 되풀이할 수 있는 난수(LCG)
    let n = 20261222;
    const rnd = (): number => (n = (Math.imul(n, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff;
    type V = [number, number, number];
    const boxes = Array.from({ length: 24 }, () => {
      // 임의 축으로 돌린 상자: 직교 축 셋 · 가운데 · 반 길이
      const a: V = [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5], b: V = [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5];
      const unit = (v: V): V => v.map((x) => x / Math.hypot(...v)) as V;
      const cross = (p: V, q: V): V => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
      const x = unit(a), y = unit(cross(x, b)), w = cross(x, y);
      const c: V = [rnd() * 6, rnd() * 6, rnd() * 6 - 4], h: V = [0.3 + rnd() * 1.5, 0.2 + rnd(), 0.1 + rnd() * 0.6];
      const m = boxMesh(-h[0], -h[1], -h[2], h[0], h[1], h[2]);
      for (let i = 0; i < m.positions.length; i += 3) {
        const [p, q, r] = m.positions.slice(i, i + 3);
        for (let k = 0; k < 3; k++) m.positions[i + k] = c[k]! + x[k]! * p! + y[k]! * q! + w[k]! * r!;
      }
      return { mesh: solid(m), axes: [x, y, w], c, h };
    });
    const cutZ = 0.5;
    const view = lookBeyond(boxes.map((b, i) => el(i, b.mesh)), { z: cutZ, shift: [0, 0, 0], toMetre: 1 });
    const segs = view.beyond.flatMap((e) => e.lines.flatMap((l) => Array.from({ length: l.points.length / 2 - (l.closed ? 0 : 1) }, (_, k) => [0, 1, 2, 3].map((j) => l.points[(k * 2 + j) % l.points.length]!))));
    const near = (s: number[], x: number, y: number): number => {
      const dx = s[2]! - s[0]!, dy = s[3]! - s[1]!;
      const t = Math.max(0, Math.min(1, ((x - s[0]!) * dx + (y - s[1]!) * dy) / (dx * dx + dy * dy)));
      return Math.hypot(x - s[0]! - dx * t, y - s[1]! - dy * t);
    };
    /** 높이 lo에서 절단 평면까지 올라가는 수직선 (x, y)가 상자 b를 지나는지(상자 좌표에서 구간 자르기). 여유 pad만큼 상자를 줄이거나 늘린다 */
    const hides = (b: (typeof boxes)[number], x: number, y: number, lo: number, pad: number): boolean => {
      let hi = cutZ;
      for (let k = 0; k < 3; k++) {
        const ax = b.axes[k]!, at = (x - b.c[0]) * ax[0] + (y - b.c[1]) * ax[1] - b.c[2] * ax[2], h = b.h[k]! + pad;
        const [p, q] = [(-h - at) / ax[2], (h - at) / ax[2]];
        lo = Math.max(lo, Math.min(p, q));
        hi = Math.min(hi, Math.max(p, q));
      }
      return lo < hi;
    };
    const own = boxes.flatMap((b) => Array.from({ length: b.mesh.edges!.length / 6 }, (_, k) => [...b.mesh.edges!.subarray(k * 6, k * 6 + 6)]));
    expect(own).toHaveLength(boxes.length * 12);
    let drawn = 0, hidden = 0;
    const wrong: string[] = [];
    own.forEach((e, i) => {
      for (let k = 1; k < 40; k++) {
        const t = k / 40;
        const [x, y, z] = [0, 1, 2].map((j) => e[j]! + (e[j + 3]! - e[j]!) * t) as V;
        if (z > cutZ - 5e-3) continue;
        // 제 상자는 모서리가 그 겉에 있어 줄이기만 한다(늘리면 늘 가린다)
        const answers = [0, 1].map((k) => boxes.some((b, j) => (j === Math.floor(i / 12) ? hides(b, x, y, z, k ? -1e-5 : -2e-3) : hides(b, x, y, z + 2e-3, k ? 2e-3 : -2e-3))));
        // 경계에 걸친 점과 다른 모서리가 지나는 점은 어느 쪽인지 가리지 않는다
        if (answers[0] !== answers[1] || own.some((o, j) => j !== i && near([o[0]!, o[1]!, o[3]!, o[4]!], x, y) < 2e-3)) continue;
        const on = segs.some((s) => near(s, x, y) < 2e-4);
        if (answers[0]) hidden++;
        else drawn++;
        if (on === answers[0]) wrong.push(`${i}@${t}`);
      }
    });
    expect(wrong).toEqual([]);
    expect(Math.min(drawn, hidden)).toBeGreaterThan(1000);
  });
});

// ───────────────────────── 예제 집(실제 모델 세션) ─────────────────────────

/**
 * 형상 시간 한도의 시계를 멈춘다(19차): 형상은 제품마다 시간 한도(50 ms — src/ifc/geom/jobs.ts, performance.now)가 있어 시험을 여럿 함께 돌리는 부하로 넘으면
 * 개구부를 빼지 못한 벽이 나온다(경고 time-budget — 18차 첫 전체 실행에서 1층 남쪽 벽이 창 자리까지 통째로 잘림. 18차는 그때마다 다시 열었고, 앱 안 모델 세션을
 * 쓰는 17차 앱 시험은 그 위험이 남아 있었다). 시계가 가지 않으면 한도에 닿지 않아 부하와 상관없이 같은 형상이 나온다. 한도 값은 그대로이고
 * 한도를 넘을 때의 동작은 tests/ifc/geom/booleans.test.ts가 본다. afterEach의 restoreAllMocks가 되돌린다
 */
const stopClock = (): void => void vi.spyOn(performance, 'now').mockReturnValue(1000);

/** 예제 집을 실제 모델 세션(해석·색인·형상)으로 열어 색인과 형상 묶음을 받는다 */
async function sampleScene(): Promise<Scene> {
  return openScene(readFileSync(SAMPLE));
}
interface Scene {
  index: ModelIndexData;
  builder: SceneBuilder;
  /** 앱이 워커에 묻는 층 평면 덧그림 자료(20차) */
  symbols: (ids: Uint32Array) => Promise<PlanSymbols>;
}
async function openScene(buf: Uint8Array): Promise<Scene> {
  stopClock();
  const posts: (FromModel | { t: 'batch'; batch: GeometryBatch })[] = [];
  const session = new ModelSession((m) => void posts.push(m as FromModel));
  await session.receive({ t: 'open', req: 1, model: 1, name: 'opencad-sample-house.ifc', bytes: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer, opts: { geometry: true } } as ToModel);
  const index = (posts.find((m) => m.t === 'index') as { data: ModelIndexData }).data;
  const builder = new SceneBuilder(1);
  for (const m of posts) if (m.t === 'batch') builder.add((m as { batch: GeometryBatch }).batch);
  expect(builder.warnings.filter((w) => w.code === 'time-budget')).toEqual([]);
  const symbols = async (ids: Uint32Array): Promise<PlanSymbols> => {
    await session.receive({ t: 'query', req: 2, q: { q: 'planSymbols', ids } } as ToModel);
    return (posts[posts.length - 1] as { value: PlanSymbols }).value;
  };
  return { index, builder, symbols };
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

/** 지붕 슬래브(#577)를 2층에서 빼 지붕층(RF — 바닥 6000 mm)에 넣은 예제 집(21차) */
function roofStoreyHouse(): Uint8Array {
  const parts: [string, string][] = [
    ['#549,#577),#320);', '#549),#320);'],
    ['#33,(#50,#320));', '#33,(#50,#320,#9003));'],
    [
      '#578=',
      `#9000=IFCCARTESIANPOINT((0.,0.,6000.));
#9001=IFCAXIS2PLACEMENT3D(#9000,$,$);
#9002=IFCLOCALPLACEMENT(#32,#9001);
#9003=IFCBUILDINGSTOREY('2000000000000000000RF1',$,'RF',$,$,#9002,$,$,.ELEMENT.,6000.);
#9004=IFCRELCONTAINEDINSPATIALSTRUCTURE('2000000000000000000RF2',$,$,$,(#577),#9003);
#578=`,
    ],
  ];
  let text = readFileSync(SAMPLE, 'latin1');
  for (const [from, to] of parts) {
    expect(text.split(from)).toHaveLength(2);
    text = text.replace(from, () => to);
  }
  return new Uint8Array(Buffer.from(text, 'latin1'));
}

describe('sections of a turned building (pure, 55차)', () => {
  type P = readonly [number, number, number];
  /** 집: 면이 x = 5 · y = 0.25(float32에 딱 적히는 수)에 놓인 벽 둘, 문구멍 낸 벽(상자 셋을 한 요소로), 둥근 기둥, 바닥, 방. 좌표는 돌리기 전의 것 */
  const HOUSE: { id: number; layer: string; parts: { positions: Float32Array; indices: Uint32Array }[] }[] = [
    { id: 1, layer: 'IfcWall', parts: [boxMesh(0, 0, 0, 8, 0.25, 3)] },
    { id: 2, layer: 'IfcWallStandardCase', parts: [boxMesh(5, 0.25, 0, 5.2, 6, 3)] },
    { id: 3, layer: 'IfcDoor', parts: [boxMesh(0, 6, 0, 2, 6.25, 3), boxMesh(3, 6, 0, 8, 6.25, 3), boxMesh(2, 6, 2.1, 3, 6.25, 3)] },
    { id: 4, layer: 'IfcColumn', parts: [cylinder(6.5, 3, 0.25, 0, 3, 12)] },
    { id: 5, layer: 'IfcSlab', parts: [boxMesh(-0.5, -0.5, -0.2, 8.5, 6.75, 0)] },
    { id: 6, layer: 'IfcSpace', parts: [boxMesh(0.1, 0.25, 0, 5, 6, 2.8)] },
  ];
  const AXES = [{ tag: 'A', at: [1.5, -2, 0, 1.5, 8, 0] }, { tag: 'B', at: [6.5, -2, 0, 6.5, 8, 0] }, { tag: '1', at: [-2, 3, 0, 10, 3, 0] }];
  const ROOMS: PlanSymbols = { rooms: [{ id: 6, number: '101', name: 'Office' }], areaUnit: { symbol: 'm2', toSI: 1 }, doors: [], overhead: [] } as unknown as PlanSymbols;
  /** 측량 좌표의 원점(모형 m) */
  const FAR: P = [200000, 450000, 30];
  const turn = (p: ArrayLike<number>, deg: number): [number, number, number] => {
    const [c, s] = deg % 90 ? [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)] : [Math.round(Math.cos((deg * Math.PI) / 180)), Math.round(Math.sin((deg * Math.PI) / 180))];
    return [c * p[0]! - s * p[1]!, s * p[0]! + c * p[1]!, p[2]!];
  };
  /** 집을 deg만큼 돌린 장면. baked면 점에 바로 적고, 아니면 배치(행렬)로 돌린다. shift는 측량 좌표에서 뺄 값 */
  const house = (deg: number, baked: boolean, parts = HOUSE) => {
    const o = turn(FAR, deg);
    const shift = o.map(Math.round);
    const rest = o.map((v, i) => v - shift[i]!);
    const at = (p: ArrayLike<number>): number[] => turn(p, deg).map((v, i) => v + rest[i]!);
    const meshes: SceneMesh[] = [];
    const products = new Map<number, { meshes: string[]; bbox: Float32Array }>();
    for (const e of parts) {
      const world: number[][] = [];
      const ids = e.parts.map((part, k) => {
        const moved = Array.from({ length: part.positions.length / 3 }, (_, i) => at(part.positions.subarray(3 * i, 3 * i + 3)));
        world.push(...moved);
        const matrix = baked ? undefined : Float64Array.from([...turn([1, 0, 0], deg), 0, ...turn([0, 1, 0], deg), 0, 0, 0, 1, 0, ...rest, 1]);
        const id = `m${e.id}/${k}`;
        meshes.push({ ...solid(baked ? { positions: Float32Array.from(moved.flat()), indices: part.indices } : part), ...(matrix ? { matrix } : {}), id } as SceneMesh);
        return id;
      });
      products.set(e.id, { meshes: ids, bbox: Float32Array.from([Math.min, Math.max].flatMap((f) => [0, 1, 2].map((i) => f(...world.map((p) => p[i]!))))) });
    }
    const grids = [{ id: 9, axes: AXES.map(({ tag, at: a }) => ({ tag, points: [...at(a.slice(0, 3)), ...at(a.slice(3))] })) }];
    return { scene: { products, meshes }, shift, grids, rest };
  };
  /** 코어가 알리는 평면(±축이면 그 축으로, 비스듬하면 법선 쪽으로) */
  const plane = (n: P, offset: number, flip: boolean, id: string) => {
    const k = n.findIndex((v) => Math.abs(v) === 1);
    return { normal: n.map((v) => (flip ? -v : v)), offset: flip ? -offset : offset, id, axis: k < 0 ? null : ('xyz'[k] as 'x'), dir: k < 0 ? n : n.map(Math.abs), flip: flip !== (k >= 0 && n[k]! < 0) };
  };
  const draw = async (h: ReturnType<typeof house>, job: DxfJob | null) => {
    const out = await cutDxf(h.scene, (id) => id !== 6, (id) => HOUSE[id - 1]!.layer, job!.cut, () => true, undefined, undefined, () => true, async () => ROOMS);
    return { tail: job!.tail, text: out!.text, counts: out!.counts };
  };
  /** 도형의 종류·도면층마다 글자와 선분들, 호와 글자의 각(DXF 글을 짝으로만 읽는다 — 파일의 짜임은 위 시험들이 본다) */
  const lines = (text: string): Map<string, { n: number; long: number; ends: number[][]; words: string[]; turns: string[] }> => {
    const l = text.slice(text.indexOf('ENTITIES'), text.indexOf('OBJECTS')).split('\r\n').slice(1);
    const out = new Map<string, { n: number; long: number; ends: number[][]; words: string[]; turns: string[] }>();
    let e: [number, string][] = [];
    const flush = (): void => {
      const get = (c: number): string[] => e.filter(([k]) => k === c).map(([, v]) => v);
      const kind = e[0]?.[1];
      if (!kind || kind === 'ENDSEC' || kind === 'HATCH') return;
      const key = `${kind} ${get(8)[0]}`;
      const row = out.get(key) ?? { n: 0, long: 0, ends: [], words: [], turns: [] };
      out.set(key, row);
      const p = [...get(10).map((x, i) => [Number(x), Number(get(20)[i])]), ...(kind === 'LINE' ? [[Number(get(11)[0]), Number(get(21)[0])]] : [])];
      row.n++;
      row.ends.push(...p);
      row.words.push(...get(1));
      if (kind === 'ARC' || kind === 'TEXT') row.turns.push([...get(50), ...get(51)].map((v) => (Math.round(Number(v) * 100) / 100 + 360) % 360).join('~') || '0');
      if (kind === 'LWPOLYLINE' && get(70)[0] === '1') p.push(p[0]!);
      for (let i = 1; i < p.length; i++) row.long += Math.hypot(p[i]![0]! - p[i - 1]![0]!, p[i]![1]! - p[i - 1]![1]!);
    };
    for (let i = 0; i + 1 < l.length; i += 2) {
      if (Number(l[i]) === 0) {
        flush();
        e = [];
      }
      e.push([Number(l[i]), l[i + 1]!]);
    }
    return out;
  };
  /** 두 도면이 0.05 mm 안에서 같은가: 다른 것을 글로 */
  const differ = (a: string, b: string): string[] => {
    const [x, y] = [lines(a), lines(b)];
    const out: string[] = [];
    for (const key of new Set([...x.keys(), ...y.keys()])) {
      const [p, q] = [x.get(key), y.get(key)];
      if (!p || !q || p.n !== q.n || p.words.sort().join('|') !== q.words.sort().join('|')) out.push(`${key}: ${p?.n} ${p?.words} / ${q?.n} ${q?.words}`);
      else if (Math.abs(p.long - q.long) > 0.05 * p.n) out.push(`${key}: 길이 ${p.long} / ${q.long}`);
      else if (p.turns.sort().join() !== q.turns.sort().join()) out.push(`${key}: 각 ${p.turns} / ${q.turns}`);
      else for (const [s, t] of [[p.ends, q.ends], [q.ends, p.ends]] as const) if (s.some((u) => !t.some((v) => Math.hypot(u[0]! - v[0]!, u[1]! - v[1]!) < 0.05))) out.push(`${key}: 자리가 다름`);
    }
    return out;
  };
  const dotP = (a: ArrayLike<number>, b: ArrayLike<number>): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
  const ANGLES = [30, 45, 90, 17.3, 0.02, 179.98, 180, -37.4, -120];

  it('draws a house turned by any angle, cut along its own walls, as the unturned house cut on the axes: also on survey coordinates, through faces and around a room', async () => {
    const flat = house(0, true);
    const compared: string[] = [];
    let shapes = 0;
    for (const [k, deg] of ANGLES.entries()) {
      const h = house(deg, k % 2 === 0);
      // 축 단면: 벽의 면과 겹친 x = 5, 기둥과 문을 지나는 y = 3(뒤집어서), 문구멍 x = 2.5
      for (const [axis, at, flip] of [['x', 5, false], ['y', 3, true], ['x', 2.5, true]] as const) {
        const n: P = axis === 'x' ? [1, 0, 0] : [0, 1, 0];
        // 90°의 배수에서 앞이 −축이 되면 겹친 면을 세는 쪽이 전부터 달랐다(뒤집은 축 단면) — 겹치지 않는 자리로 옮겨 견준다
        const place = at === 5 && (deg % 90 === 0) ? 5.1 : at;
        const straight = await draw(flat, sectionJob([plane(n, place, flip, `cut${axis}`)], null, flat.shift, mm, flat.grids));
        const dir = turn(n, deg);
        const turned = await draw(h, sectionJob([plane(dir, place + dotP(dir, h.rest), flip, `cut${axis}`)], null, h.shift, mm, h.grids));
        expect(differ(straight.text, turned.text), `${deg}° ${axis} ${at}`).toEqual([]);
        expect(turned.counts, `${deg}° ${axis} ${at}`).toEqual(straight.counts);
        compared.push(turned.tail);
        shapes += [...lines(turned.text).values()].reduce((t, v) => t + v.n, 0);
      }
      // 섹션 박스: 옆면 하나는 벽의 면과 겹친다
      const b = [0.05, 0.25, -0.1, 6.5, 6.1, 2.5] as [number, number, number, number, number, number];
      const inFrame = turn(h.rest, -deg);
      const moved = b.map((v, i) => v + inFrame[i % 3]!) as typeof b;
      for (const face of [0, 3, 4]) {
        const straight = await draw(flat, sectionJob(boxPlanes(b), face, flat.shift, mm, flat.grids));
        const turned = await draw(h, sectionJob(turnedPlanes(moved, deg), face, h.shift, mm, h.grids));
        expect(differ(straight.text, turned.text), `${deg}° 상자 면 ${face}`).toEqual([]);
        expect(turned.counts, `${deg}° 상자 면 ${face}`).toEqual(straight.counts);
        compared.push(turned.tail);
        shapes += [...lines(turned.text).values()].reduce((t, v) => t + v.n, 0);
      }
    }
    expect(compared).toHaveLength(ANGLES.length * 6);
    expect(shapes).toBeGreaterThan(600);
    // 이름: 모형 원점에서 단면의 앞쪽으로 잰 자리와 각. 90°면 전부터 있던 축 단면의 이름
    expect(compared.slice(0, 6)).toEqual(['section-X-200005000-30deg', 'section-Y-450003000-30deg', 'section-X-200002500-30deg', 'box-Xmax-200006500-30deg', 'box-Ymin-450000250-30deg', 'box-Zmax-32500-30deg']);
    expect(compared[12]).toBe('section-Y-200005100');
  });

  it('draws the storey plan and the level section of a turned house as those of the unturned house: door swings, stairs, beams above, room names and dimensions too (69차)', async () => {
    // 여닫이문(북쪽 벽의 문구멍), +y를 따라 놓은 두 짝 미닫이문, 계단, 다른 층에 든 보, 윗면이 절단 높이에 딱 놓인 가구
    const FULL = [
      ...HOUSE,
      { id: 7, layer: 'IfcDoor', parts: [boxMesh(2, 6.1, 0, 3, 6.15, 2.1)] },
      { id: 8, layer: 'IfcDoor', parts: [boxMesh(5.05, 2, 0, 5.1, 3.5, 2.1)] },
      { id: 9, layer: 'IfcStairFlight', parts: Array.from({ length: 9 }, (_, i) => boxMesh(5.5 + 0.25 * i, 4, 0, 5.75 + 0.25 * i, 5, 0.17 * (i + 1))) },
      { id: 10, layer: 'IfcBeam', parts: [boxMesh(0.25, 2, 2.6, 5, 2.2, 2.9)] },
      { id: 11, layer: 'IfcFurnishingElement', parts: [boxMesh(1, 1, 0, 2, 1.5, 1.2)] },
    ];
    const plan = async (deg: number, baked: boolean, level?: { z: number; flip: boolean }) => {
      const h = house(deg, baked, FULL);
      const door = (id: number, operation: string, way: P): DoorSwing => ({ id, operation, width: 0, split: 0.5, x: turn(way, deg).slice(0, 2) as [number, number], y: turn([-way[1], way[0], 0], deg).slice(0, 2) as [number, number] });
      const symbols = async (): Promise<PlanSymbols> => ({ ...ROOMS, doors: [door(7, 'SINGLE_SWING_LEFT', [1, 0, 0]), door(8, 'DOUBLE_DOOR_SLIDING', [0, 1, 0])], overhead: Uint32Array.from([10]) });
      const job = level ? sectionJob([plane([0, 0, 1], level.z, level.flip, undefined as unknown as string)], null, h.shift, mm, h.grids, deg)! : planJob(1.2, '1F', h.shift, mm, { ids: new Set([10]), top: 4 }, h.grids, deg);
      const out = await cutDxf(h.scene, (id) => id !== 6 && id !== 10, (id) => FULL[id - 1]!.layer, job.cut, () => true, job.symbols && symbols, job.above && { include: (id) => job.above!.ids.has(id), top: job.above.top }, () => true, symbols);
      return { tail: job.tail, text: out!.text, counts: out!.counts };
    };
    const straight = [await plan(0, true), await plan(0, true, { z: 1, flip: false }), await plan(0, true, { z: 1, flip: true })];
    expect(straight.map((x) => x.tail)).toEqual(['1F-plan', 'section-Z-31000', 'section-Z-31000']);
    expect(straight[0]!.counts).toMatchObject({ swings: 3, climbs: 1, overhead: 1, rooms: 1, grids: 3, dims: 1 });
    const wrong: string[] = [];
    const tails: string[] = [];
    for (const [k, deg] of ANGLES.entries())
      for (const [i, level] of [undefined, { z: 1, flip: false }, { z: 1, flip: true }].entries()) {
        const got = await plan(deg, k % 2 === 0, level);
        wrong.push(...differ(straight[i]!.text, got.text).map((d) => `${deg}° ${i} ${d}`));
        if (JSON.stringify(got.counts) !== JSON.stringify(straight[i]!.counts)) wrong.push(`${deg}° ${i} ${JSON.stringify(got.counts)}`);
        tails.push(got.tail);
      }
    expect(wrong).toEqual([]);
    expect(tails).toHaveLength(ANGLES.length * 3);
    expect([tails[0], tails[1], tails[12], tails[21]]).toEqual(['1F-plan-30deg', 'section-Z-31000-30deg', '1F-plan-0.02deg', '1F-plan--37.4deg']);
    // 고른 각이 도면의 오른쪽이다: 돌리지 않은 집을 90° 돌려 보면 +y가 오른쪽, −x가 위
    const side = lines((await cutDxf(house(0, true).scene, (id) => id === 4, () => 'IfcColumn', planJob(1.2, '1F', [0, 0, 0], mm, undefined, undefined, 90).cut))!.text).get('LWPOLYLINE IfcColumn')!.ends;
    expect([0, 1].map((k) => Math.round(side.reduce((t, p) => t + p[k]!, 0) / side.length))).toEqual([3000, -6500]);
  });

  it('draws a sloping plane at its true size: the width of the plane across and its slope up, with the elements below it', async () => {
    // 3 : 4로 기운 평면이 8 × 6 × 3 상자를 자른다: 가로 6(y), 세로는 빗변. 0.6x + 0.8z = 3 → z = 0에서 x = 5, z = 3에서 x = 1 → 빗변 5
    const block = { products: new Map([[1, { meshes: ['b'], bbox: Float32Array.from([0, 0, 0, 8, 6, 3]) }]]), meshes: [{ ...solid(boxMesh(0, 0, 0, 8, 6, 3)), id: 'b' } as SceneMesh] };
    for (const flip of [false, true]) {
      const job = sectionJob([plane([0.6, 0, 0.8], 3, flip, 'face')], null, [0, 0, 0], mm)!;
      expect(job.tail).toBe('section-face-3000');
      const out = await cutDxf(block, () => true, () => 'IfcRoof', job.cut, () => true);
      const cut = readDxf(out!.text).entities.filter((e) => e.type === 'LWPOLYLINE' && one(e, 8) === 'IfcRoof');
      expect(cut).toHaveLength(1);
      expect(area(points(cut[0]!))).toBeCloseTo(6000 * 5000, 0);
      const size = [0, 1].map((k) => Math.max(...points(cut[0]!).map((q) => q[k]!)) - Math.min(...points(cut[0]!).map((q) => q[k]!)));
      expect(size.map((v) => Math.round(v * 1000) / 1000)).toEqual([6000, 5000]);
      expect(out!.counts.fills).toBe(1);
    }
    // 이슈 시점의 기운 평면도 쓴다. 섹션 박스의 면은 섹션 박스일 때만이다
    expect(sectionJob([plane([0.6, 0, 0.8], 3, false, 'view')], null, [0, 0, 0], mm)!.tail).toBe('section-view-3000');
    expect(sectionJob([plane([0.6, 0, 0.8], 3, false, 'view')], 0, [0, 0, 0], mm)).toBeNull();
  });
});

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

/** 앱이 저장하는 그대로(cutDxf — 단면선·해치·너머 모서리)의 DXF. storey를 주면 그 층 격리 */
async function drawing(index: ModelIndexData, builder: SceneBuilder, job: DxfJob, storey?: string, symbols?: Scene['symbols']): Promise<{ d: DxfRead; counts: DrawingCounts }> {
  const tree = new TreeModel(index.tree, index.classes);
  const vis = new Visibility(tree);
  if (storey) vis.isolate(tree.subtreeIds(tree.nodeOf(index.storeys.find((x) => x.name === storey)!.id)), storey);
  const above = job.above && { include: (id: number) => job.above!.ids.has(id) && vis.outside(id), top: job.above.top };
  const out = (await cutDxf(builder, (id) => vis.visible(id) && !vis.ghosted(id), (id) => tree.className(tree.nodeOf(id)), job.cut, undefined, symbols, above))!;
  return { d: readDxf(out.text), counts: out.counts };
}
const lineEnds = (e: DxfObject): string => [10, 20, 11, 21].map((c) => Number(one(e, c))).join(' ');

describe('hatches and edges beyond in the sample house DXF (19차)', () => {
  it('draws the 1F plan with one hatch per cut face, the window sills and the slab edge in the doorway below, on their own layers', async () => {
    const { index, builder } = await sampleScene();
    const s = index.storeys.find((x) => x.name === '1F')!;
    const { d, counts } = await drawing(index, builder, planJob(planCutZ(s, index.shift), '1F', index.shift, mm), '1F');
    expect(counts).toEqual({ lines: 18, fills: 18, beyond: 13, swings: 0, climbs: 0, overhead: 0, rooms: 0, layers: 8 });
    // 그리는 차례: 해치 → 너머 모서리 → 단면선
    expect(d.entities.map((e) => (e.type === 'HATCH' ? 'H' : one(e, 8).endsWith(BEYOND_LAYER) ? 'B' : 'L')).join('')).toBe('H'.repeat(18) + 'B'.repeat(13) + 'L'.repeat(18));
    // 도면층: 단면선은 클래스 색·기본 선가중치, 너머 모서리는 회색 8·0.13 mm, 해치는 회색 9
    expect(d.tables.find((t) => t.name === 'LAYER')!.records.map((l) => [one(l, 2), one(l, 62), one(l, 370)])).toEqual([
      ['0', '7', '-3'],
      ['IfcDoor', '3', '-3'],
      ['IfcDoor-PATT', '9', '-3'],
      ['IfcSlab-MBND', '8', '13'],
      ['IfcWall', '7', '-3'],
      ['IfcWall-MBND', '8', '13'],
      ['IfcWall-PATT', '9', '-3'],
      ['IfcWindow', '4', '-3'],
      ['IfcWindow-PATT', '9', '-3'],
    ]);
    // 해치 = 단면선이 두른 넓이(벽 조각 11 · 문 1 · 창 6), 높이는 절단 높이
    const hatch = onLayers(d, HATCH_LAYER);
    const total = (list: number[]): number => Math.round(list.reduce((a, b) => a + b, 0));
    expect(hatch.every((e) => hatchLoops(e).length === 1 && one(e, 30) === '1200.0')).toBe(true);
    expect(total(hatch.map((e) => area(hatchLoops(e)[0]!)))).toBe(total(onLayers(d, '').map((e) => area(points(e)))));
    // 너머: 창마다 문턱 두 변(벽 안팎), 문 자리에는 슬래브의 바깥 변
    const beyond = onLayers(d, BEYOND_LAYER);
    expect(beyond.every((e) => e.type === 'LINE')).toBe(true);
    expect(beyond.filter((e) => one(e, 8) === 'IfcWall-MBND')).toHaveLength(12);
    expect(beyond.filter((e) => one(e, 8) === 'IfcSlab-MBND').map(lineEnds)).toEqual(['1000 0 2000 0']);
    // 같은 도면을 CAD 도면층만 끄면 17차 단면선 그대로
    const drawnAs = (list: DxfObject[]) => list.map((e) => e.codes.filter(([c]) => c !== 5 && c !== 330));
    expect(drawnAs(onLayers(d, ''))).toEqual(drawnAs(readDxf(storeyDxf(index, builder, '1F')).entities));
  });

  it('sees the south wall from the back in an unflipped Y section and the north wall from the front in a flipped one, each with its own windows', async () => {
    const { index, builder } = await sampleScene();
    const plane = (s: 1 | -1) => sectionJob([{ normal: [0, s, 0], offset: s * 3, axis: 'y' }], null, index.shift, mm)!;
    /** 너머 창의 [왼쪽, 아래](벽 구멍의 변 — 창은 벽 가운데라 구멍의 변에 겹친다) */
    const holes = (d: DxfRead) => onLayers(d, BEYOND_LAYER).filter((e) => e.type === 'LWPOLYLINE' && one(e, 70) === '1').map((e) => [Math.min(...points(e).map((p) => p[0])), Math.min(...points(e).map((p) => p[1]))]).sort((a, b) => a[1]! - b[1]! || a[0]! - b[0]!);
    const back = await drawing(index, builder, plane(1));
    // 뒤에서 본 남쪽: 도면 x = −X, 1층 창(4000~5500 · 7000~8500)·2층 창(1750~3250 · 6750~8250). 문은 바닥 슬래브 단면에 닿아 세 변만
    expect(holes(back.d)).toEqual([[-8500, 900], [-5500, 900], [-8250, 3900], [-3250, 3900]]);
    expect(back.d.header.get('$EXTMIN')![0]).toBe('-10300.0');
    const front = await drawing(index, builder, plane(-1));
    expect(holes(front.d)).toEqual([[2250, 900], [6250, 900], [2250, 3900], [6250, 3900]]);
    expect([back.counts.lines, back.counts.fills, front.counts.lines, front.counts.fills]).toEqual([15, 15, 15, 15]);
  });

  it('lets the page run between slices of a long drawing without changing it, and stops when the document is gone', async () => {
    const { index, builder } = await sampleScene();
    const cut = sectionJob([{ normal: [1, 0, 0], offset: 5, axis: 'x' }], null, index.shift, mm)!.cut;
    const all = () => true;
    const whole = await cutDxf(builder, all, String, cut);
    // 잴 때마다 1초가 지난 시계: 쉴 자리마다 차례를 넘긴다
    let ms = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (ms += 1000));
    let turns = 0;
    expect(await cutDxf(builder, all, String, cut, () => !!++turns)).toEqual(whole);
    // 제품마다 쉬고(해치), 너머로 보는 제품과 모서리 묶음마다 또 쉰다
    expect(turns).toBeGreaterThan(builder.products.size);
    turns = 0;
    expect(await cutDxf(builder, all, String, cut, () => ++turns < 3)).toBeNull();
    expect(turns).toBe(3);
  });
});

// ───────────────────────── 문 열림·절단 높이 위(20차) ─────────────────────────

describe('door swings and beams or roofs above the storey plan cut (20차)', () => {
  /** 문 하나의 단면(문틀 두 토막 50 mm + 문짝 두께 40 mm — 도면 mm)을 배치 축 x·y의 자리(at)에 놓는다. 문짝은 +Y 쪽 면에 붙는다 */
  const door = (operation: string, x: [number, number], y: [number, number], opts: Partial<DoorSwing> = {}, trim = 0) => {
    const at = [5000, 3000];
    const rect = (s0: number, t0: number, s1: number, t1: number) => ({
      closed: true,
      points: [[s0, t0], [s1, t0], [s1, t1], [s0, t1]].flatMap(([s, t]) => [at[0]! + x[0] * s! + y[0] * t!, at[1]! + x[1] * s! + y[1] * t!]),
    });
    const lines = [rect(-trim, 0, 50, 200), rect(950, 0, 1000 + trim, 200), rect(50, 160, 950, 200)];
    const plan = { z: 1200, axis: 2 as const, at: 1200, bounds: null, elements: [{ id: 7, layer: 'IfcDoor', lines }] };
    return doorSwings(plan, [{ id: 7, operation, width: 1, split: 0.5, x, y, ...opts }], mm)[0]?.leaves.map((l) => {
      // 도면 → 배치 좌표로 되돌려 견준다
      const local = (p: readonly number[]): number[] => [x, y].map((a) => Math.round((p[0]! - at[0]!) * a[0] + (p[1]! - at[1]!) * a[1]) + 0); // + 0: -0을 0으로
      const end = (deg: number): number[] => local([l.hinge[0] + l.radius * Math.cos((deg * Math.PI) / 180), l.hinge[1] + l.radius * Math.sin((deg * Math.PI) / 180)]);
      // 호는 반시계로 90°이고, 한 끝은 열린 문짝 끝 · 다른 끝은 닫힌 자리다
      expect((l.to - l.from + 360) % 360).toBeCloseTo(90, 5);
      const ends = [end(l.from), end(l.to)];
      const tip = local(l.tip);
      const shut = ends.find((e) => e.join() !== tip.join())!;
      expect(ends).toContainEqual(tip);
      return [local(l.hinge), tip, shut];
    });
  };
  const EAST: [number, number] = [1, 0], NORTH: [number, number] = [0, 1];

  it('hangs each leaf where IfcDoorTypeOperationEnum says: left is −X seen along +Y, leaves open to +Y of the door placement', () => {
    const left = [[0, 200], [0, 1200], [1000, 200]];
    const right = [[1000, 200], [1000, 1200], [0, 200]];
    expect(door('SINGLE_SWING_LEFT', EAST, NORTH)).toEqual([left]);
    expect(door('SINGLE_SWING_RIGHT', EAST, NORTH)).toEqual([right]);
    // 돌린 배치: 30° · 180°(−Y 쪽으로 열리는 문) · 270°
    for (const deg of [30, 180, 270]) {
      const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
      expect(door('SINGLE_SWING_LEFT', [c, s], [-s, c])).toEqual([left]);
      expect(door('SINGLE_SWING_RIGHT', [c, s], [-s, c])).toEqual([right]);
    }
    // 두 짝: 바깥쪽 끝에 달려 가운데에서 만난다. 양쪽으로 열리는 문은 −Y 쪽(문짝의 반대 면)으로도
    const pair = [[[0, 200], [0, 700], [500, 200]], [[1000, 200], [1000, 700], [500, 200]]];
    expect(door('DOUBLE_DOOR_SINGLE_SWING', EAST, NORTH)).toEqual(pair);
    expect(door('DOUBLE_SWING_LEFT', EAST, NORTH)).toEqual([left, [[0, 160], [0, -840], [1000, 160]]]);
    expect(door('DOUBLE_SWING_RIGHT', EAST, NORTH)).toHaveLength(2);
    expect(door('DOUBLE_DOOR_DOUBLE_SWING', EAST, NORTH)).toHaveLength(4);
    // 한 짝 고정: 여닫이 짝만, 너비는 IfcDoorPanelProperties의 비
    expect(door('SWING_FIXED_LEFT', EAST, NORTH, { split: 0.6 })).toEqual([[[0, 200], [0, 800], [600, 200]]]);
    expect(door('SWING_FIXED_RIGHT', EAST, NORTH, { split: 0.6 })).toEqual([[[1000, 200], [1000, 600], [600, 200]]]);
  });

  it('keeps to OverallWidth when the casing is wider, and draws nothing for doors whose operation the plan cannot show, that are not cut or are tilted', () => {
    expect(door('SINGLE_SWING_LEFT', EAST, NORTH, {}, 80)).toEqual([[[0, 200], [0, 1200], [1000, 200]]]);
    // 너비를 적지 않은 문은 잘린 단면의 너비
    expect(door('SINGLE_SWING_LEFT', EAST, NORTH, { width: 0 }, 80)).toEqual([[[-80, 200], [-80, 1360], [1080, 200]]]);
    for (const kind of ['REVOLVING', 'REVOLVING_VERTICAL', 'ROLLINGUP', 'LIFTING_HORIZONTAL', 'LIFTING_VERTICAL_LEFT', 'DOUBLE_DOOR_LIFTING_VERTICAL', 'NOTDEFINED', 'DOUBLE_DOOR_SINGLE_SWING_OPPOSITE_LEFT']) expect(door(kind, EAST, NORTH), kind).toBeUndefined();
    // Y 축이 누운 문(바닥 문): 평면에서 열림을 그릴 수 없다
    expect(door('SINGLE_SWING_LEFT', EAST, [0, 0])).toBeUndefined();
    expect(doorSwings({ z: 0, axis: 2, at: 0, bounds: null, elements: [] }, [{ id: 7, operation: 'SINGLE_SWING_LEFT', width: 1, split: 0.5, x: EAST, y: NORTH }], mm)).toEqual([]);
    // 도면 범위는 호의 꼭대기까지(45° ~ 135° 호의 맨 위는 90°)
    const pts = swingPoints({ hinge: [0, 0], tip: [-1, 1], radius: Math.SQRT2, from: 45, to: 135 });
    expect(Math.max(...pts.filter((_, i) => i % 2))).toBeCloseTo(Math.SQRT2, 12);
  });

  it('draws the open 1F entrance door of the sample house (hinged on the left, opening into the room) and grows the drawing extents with it', async () => {
    const { index, builder, symbols } = await sampleScene();
    const s = index.storeys.find((x) => x.name === '1F')!;
    const { d, counts } = await drawing(index, builder, planJob(planCutZ(s, index.shift), '1F', index.shift, mm), '1F', symbols);
    expect(counts).toEqual({ lines: 18, fills: 18, beyond: 13, swings: 1, climbs: 0, overhead: 0, rooms: 0, layers: 9 });
    const [leaf, arc] = onLayers(d, SWING_LAYER);
    // 문 단면 x 1000~2000 · y 70~130(벽 두께 가운데): 경첩은 왼쪽(−X) 끝의 실내 쪽(+Y) 면
    expect([one(leaf!, 8), lineEnds(leaf!)]).toEqual(['IfcDoor-SWNG', '1000 130 1000 1130']);
    expect([arc!.type, ...[10, 20, 30, 40, 50, 51].map((c) => Number(one(arc!, c)))]).toEqual(['ARC', 1000, 130, 1200, 1000, 0, 90]);
    expect(d.tables.find((t) => t.name === 'LAYER')!.records.filter((l) => one(l, 2) === 'IfcDoor-SWNG').map((l) => [one(l, 62), one(l, 6), one(l, 370)])).toEqual([['3', 'Continuous', '13']]);
    // 파선을 쓰지 않는 도면에는 파선 선 종류도 없다
    expect(d.tables.find((t) => t.name === 'LTYPE')!.records).toHaveLength(3);
    expect(d.header.has('$LTSCALE')).toBe(false);
  });

  it('draws the eaves of the roof above the 2F plan dashed, with a dash that is 254 mm long in the model', async () => {
    const { index, builder, symbols } = await sampleScene();
    const s = index.storeys.find((x) => x.name === '2F')!;
    const { d, counts } = await drawing(index, builder, planJob(planCutZ(s, index.shift), '2F', index.shift, mm), '2F', symbols);
    expect([counts.swings, counts.overhead]).toEqual([0, 1]);
    const [eaves, ...rest] = onLayers(d, OVERHEAD_LAYER);
    expect(rest).toEqual([]);
    // 지붕 둘레(벽 바깥 300 mm), 방 안에는 아무것도(위 슬래브 밑면에는 모서리가 없다)
    expect([one(eaves!, 8), area(points(eaves!)), Math.min(...points(eaves!).flat())]).toEqual(['IfcSlab-OVHD', 10600 * 6600, -300]);
    expect([d.header.get('$EXTMIN')![0], d.header.get('$EXTMAX')![0]]).toEqual(['-300.0', '10300.0']);
    const layer = d.tables.find((t) => t.name === 'LAYER')!.records.find((l) => one(l, 2) === 'IfcSlab-OVHD')!;
    expect([one(layer, 62), one(layer, 6), one(layer, 370)]).toEqual(['8', 'DASHED', '13']);
    const dashed = d.tables.find((t) => t.name === 'LTYPE')!.records.find((l) => one(l, 2) === 'DASHED')!;
    expect(all(dashed, 49)).toEqual(['12.7', '-6.35']);
    expect(12.7 * Number(d.header.get('$LTSCALE')![0]) * mm).toBeCloseTo(0.254, 9);
    // 피트 도면: 영국식 무늬(인치 수)로도 같은 길이
    const feet = readDxf(planDxf({ z: 0, axis: 2, at: 0, bounds: null, elements: [], overhead: [{ id: 1, layer: 'IfcBeam', lines: [{ points: [0, 0, 9, 0], closed: false }] }] }, 0.3048));
    const half = Number(all(feet.tables.find((t) => t.name === 'LTYPE')!.records[3]!, 49)[0]);
    expect([half, half * Number(feet.header.get('$LTSCALE')![0]) * 0.3048]).toEqual([0.5, expect.closeTo(0.254, 6)]);
  });

  it('shows beams from below, hides them where a wall is cut and where another beam hangs lower, and leaves other elements above out', async () => {
    const box = (id: number, layer: string, ...b: [number, number, number, number, number, number]) => ({ id, layer, mesh: { id: String(id), ...solid(boxMesh(...b)) }, bbox: b });
    const parts = [
      box(1, 'IfcWall', 0, 0, 0, 4, 0.2, 3),
      box(2, 'IfcBeam', 1, 0, 2.4, 1.3, 3, 3), // 낮은 보(벽 위를 지남)
      box(3, 'IfcBeam', 0, 1, 2.6, 4, 1.2, 3), // 높은 보(낮은 보 위로 지남)
      box(4, 'IfcSlab', 0, 0, 3, 4, 3, 3.2), // 위층 바닥
      box(5, 'IfcBeam', 3, 0, -0.5, 3.2, 3, -0.1), // 절단 높이 아래의 보
    ];
    const scene = { products: new Map(parts.map((p) => [p.id, { meshes: [p.mesh.id], bbox: p.bbox }])), meshes: parts.map((p) => p.mesh) };
    const cut = { z: 1.2, shift: [0, 0, 0], toMetre: 1 };
    const asked: number[][] = [];
    const out = (await cutDxf(scene, () => true, (id) => parts.find((p) => p.id === id)!.layer, cut, undefined, async (ids) => {
      asked.push([...ids]);
      return { doors: [], overhead: Uint32Array.of(2, 3, 5) };
    }))!;
    expect(asked).toEqual([[1, 2, 3, 4, 5]]);
    // 폴리선은 어느 쪽 끝에서 시작해도 같은 선이다 — 두 차례 가운데 글자 차례가 앞선 쪽으로 견준다
    const above = onLayers(readDxf(out.text), OVERHEAD_LAYER).map((e) => {
      const p = points(e).map(String);
      return [p.join(' '), [...p].reverse().join(' ')].sort()[0];
    });
    // 낮은 보: 벽 단면(y 0~0.2) 밖에서만 옆 두 변과 끝 변(한 폴리선). 높은 보: 낮은 보에 가린 x 1~1.3이 끊긴다
    expect(above.sort()).toEqual(['1,0.2 1,3 1.3,3 1.3,0.2', '1,1 0,1 0,1.2 1,1.2', '1.3,1 4,1 4,1.2 1.3,1.2']);
    // 자료를 받지 못하면(워커가 멈춤) 그것만 빼고 그린다
    const plain = (await cutDxf(scene, () => true, () => 'X', cut, undefined, async () => null))!;
    expect([plain.counts.lines, plain.counts.overhead]).toEqual([1, 0]);
  });

  it('draws the beams and roofs that another storey holds, up to the cut height of the next storey, with the floor slab in between hiding what lies above it (21차)', async () => {
    const box = (id: number, layer: string, ...b: [number, number, number, number, number, number]) => ({ id, layer, mesh: { id: String(id), ...solid(boxMesh(...b)) }, bbox: b });
    const parts = [
      box(1, 'IfcWall', 0, 0, 0, 0.2, 3, 2.8), // 이 층
      box(2, 'IfcBeam', 1, 0, 2.4, 1.3, 3, 2.8), // 위층에 든 보(위층 바닥을 받침)
      box(3, 'IfcSlab', 0, 0, 2.8, 4, 3, 3), // 위층 바닥
      box(4, 'IfcRoof', -0.5, -0.5, 2.9, 4.5, 3.5, 3.1), // 지붕층의 지붕: 위층 바닥 위로 처마가 나온다
      box(5, 'IfcRoof', 2, 1, 3.2, 3, 2, 3.4), // 위층 바닥에 가려 보이지 않는 것
      box(6, 'IfcBeam', 6, 0, 4.2, 6.3, 3, 4.6), // 위층 절단 높이(4.2)부터인 보: 위층 평면의 몫
      box(7, 'IfcWall', 6, 0, 3, 6.2, 3, 5.8), // 보·지붕이 아닌 것
      box(8, 'IfcBeam', 7, 0, 2.4, 7.3, 3, 2.8), // 사용자가 숨긴 보
      box(9, 'IfcBeam', 9, 0, -0.6, 9.3, 3, -0.2), // 이 층 바닥 아래의 보
    ];
    const scene = { products: new Map(parts.map((p) => [p.id, { meshes: [p.mesh.id], bbox: p.bbox }])), meshes: parts.map((p) => p.mesh) };
    const cut = { z: 1.2, shift: [0, 0, 0], toMetre: 1 };
    const layer = (id: number): string => parts.find((p) => p.id === id)!.layer;
    const asked: number[][] = [];
    const symbols = async (ids: Uint32Array): Promise<PlanSymbols> => {
      asked.push([...ids]);
      return { doors: [], overhead: ids.filter((id) => /Beam|Roof/.test(layer(id))) };
    };
    const above = { include: (id: number) => id !== 1 && id !== 8, top: 4.2 };
    const out = (await cutDxf(scene, (id) => id === 1, layer, cut, undefined, symbols, above))!;
    expect(asked).toEqual([[1, 2, 3, 4, 5, 7]]);
    const d = readDxf(out.text);
    const spans = onLayers(d, OVERHEAD_LAYER).map((e) => [one(e, 8), ...[0, 1].flatMap((k) => [Math.min, Math.max].map((f) => f(...points(e).map((p) => p[k]!))))].join(' '));
    // 보의 밑면 둘레 · 처마 둘레(바닥 슬래브에 가린 것도, 슬래브의 모서리도 없다)
    expect(spans.sort()).toEqual(['IfcBeam-OVHD 1 1.3 0 3', 'IfcRoof-OVHD -0.5 4.5 -0.5 3.5']);
    // 다른 층의 것은 파선만: 단면선·해치·너머 모서리는 이 층의 벽뿐
    expect([...new Set(d.entities.map((e) => one(e, 8)))].sort()).toEqual(['IfcBeam-OVHD', 'IfcRoof-OVHD', 'IfcWall', 'IfcWall-PATT']);
    // 이 층에 그릴 것이 없으면 다른 층의 것만으로 도면을 만들지 않는다
    expect(await cutDxf(scene, () => false, layer, cut, undefined, symbols, above)).toBeNull();
  });

  it('gives the 2F plan the same drawing whether the roof slab is in 2F or in a roof storey, and none of it to 1F (21차)', async () => {
    const plan = async (scene: Scene, storey: string, wide: boolean) => {
      const { index, builder, symbols } = scene;
      const s = index.storeys.find((x) => x.name === storey)!;
      const above = storeyAbove(index, new TreeModel(index.tree, index.classes), s.id);
      const r = await drawing(index, builder, planJob(planCutZ(s, index.shift), storey, index.shift, mm, wide ? above : undefined), storey, symbols);
      return { ...r, top: above.top };
    };
    const own = await plan(await sampleScene(), '2F', true);
    const scene = await openScene(roofStoreyHouse());
    const two = await plan(scene, '2F', true);
    expect(two.d).toEqual(own.d);
    expect([two.top, two.counts.overhead, (await plan(scene, '2F', false)).counts.overhead]).toEqual([expect.closeTo(7.2, 9), 1, 0]);
    // 1층: 바로 위층(2F) 절단 높이 4.2 m까지만 본다
    const one = await plan(scene, '1F', true);
    expect([one.top, one.counts.overhead]).toEqual([expect.closeTo(4.2, 9), 0]);
    expect((await plan(scene, 'RF', true)).top).toBe(Infinity);
  });

  it('looks for the storey above within the same building, past levels closer than the cut height (21차)', () => {
    // 프로젝트 1 ⊃ 건물 10(층 11·12·13·14, 건물에 바로 든 지붕 15) · 건물 20(층 21 — 보 22)
    const nodes: [id: number, parent: number, cls: number][] = [[1, -1, 0], [10, 0, 1], [11, 1, 2], [12, 1, 2], [13, 1, 2], [14, 1, 2], [15, 1, 3], [20, 0, 1], [21, 7, 2], [22, 8, 3]];
    const kids = (n: number): number[] => nodes.flatMap(([, p], i) => (p === n ? [i] : []));
    const tree = new TreeModel(
      {
        ids: Uint32Array.from(nodes, ([id]) => id),
        parent: Int32Array.from(nodes, ([, p]) => p),
        first: Int32Array.from(nodes, (_, i) => kids(i)[0] ?? -1),
        next: Int32Array.from(nodes, ([, p], i) => (p < 0 ? -1 : (kids(p)[kids(p).indexOf(i) + 1] ?? -1))),
        cls: Uint16Array.from(nodes, ([, , c]) => c),
        flags: new Uint8Array(nodes.length),
        names: nodes.map(() => ''),
      } as unknown as ModelIndexData['tree'],
      ['IfcProject', 'IfcBuilding', 'IfcBuildingStorey', 'IfcBeam'].map((name, cls) => ({ cls, name, count: 1 })) as unknown as ModelIndexData['classes'],
    );
    const storeys = [[11, 0], [12, 0.1], [13, 3], [14, NaN], [21, 2]].map(([id, elevation]) => ({ node: tree.nodeOf(id!), id: id!, name: '', elevation: elevation! }));
    const d = { storeys, shift: [0, 0, 0.5] } as unknown as ModelIndexData;
    const got = storeyAbove(d, tree, 11);
    expect([[...got.ids].sort((a, b) => a - b), got.top]).toEqual([[10, 11, 12, 13, 14, 15], 3 - 0.5 + 1.2]);
    expect(storeyAbove(d, tree, 13).top).toBe(Infinity);
    expect([...storeyAbove(d, tree, 21).ids].sort((a, b) => a - b)).toEqual([20, 21, 22]);
  });

  it('reads the door operation from the door type or style (else the door), panel widths, and beams and roofs with their parts', async () => {
    const guid = (n: number): string => `'3${String(n).padStart(21, '0')}'`;
    const file = (schema: string, body: string): Uint8Array =>
      new TextEncoder().encode(`ISO-10303-21;
HEADER;
FILE_DESCRIPTION((''),'2;1');
FILE_NAME('','',(''),(''),'','','');
FILE_SCHEMA(('${schema}'));
ENDSEC;
DATA;
#1=IFCPROJECT(${guid(1)},$,$,$,$,$,$,(#2),#3);
#2=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#5,$);
#3=IFCUNITASSIGNMENT((#4));
#4=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);
#5=IFCAXIS2PLACEMENT3D(#6,$,$);
#6=IFCCARTESIANPOINT((0.,0.,0.));
#7=IFCDIRECTION((0.,0.,1.));
#8=IFCDIRECTION((0.,1.,0.));
#9=IFCAXIS2PLACEMENT3D(#6,#7,#8);
#10=IFCLOCALPLACEMENT($,#9);
${body}
ENDSEC;
END-ISO-10303-21;
`);
    const typed = (rel: number, door: number, type: number): string => `#${rel}=IFCRELDEFINESBYTYPE(${guid(rel)},$,$,$,(#${door}),#${type});`;
    const ifc4 = await openScene(
      file(
        'IFC4',
        [
          // 타입이 정한 여는 방식이 문의 값보다 앞선다(IfcDoor.OperationType: 타입이 없을 때만)
          `#20=IFCDOOR(${guid(20)},$,$,$,$,#10,$,$,2100.,900.,.DOOR.,.SINGLE_SWING_LEFT.,$);`,
          `#21=IFCDOORTYPE(${guid(21)},$,$,$,$,(#22,#23),$,$,$,.DOOR.,.SWING_FIXED_RIGHT.,$,$);`,
          `#22=IFCDOORLININGPROPERTIES(${guid(22)},$,$,$,$,$,$,$,$,$,$,$,$,$,$,$,$);`,
          `#23=IFCDOORPANELPROPERTIES(${guid(23)},$,$,$,45.,.SWINGING.,0.7,.RIGHT.,$);`,
          typed(24, 20, 21),
          // 타입이 NOTDEFINED면 문이 적은 값, 타입이 없으면 문의 값
          `#30=IFCDOOR(${guid(30)},$,$,$,$,#10,$,$,2100.,$,.DOOR.,.SINGLE_SWING_RIGHT.,$);`,
          `#31=IFCDOORTYPE(${guid(31)},$,$,$,$,$,$,$,$,.DOOR.,.NOTDEFINED.,$,$);`,
          typed(32, 30, 31),
          `#33=IFCDOOR(${guid(33)},$,$,$,$,#10,$,$,2100.,900.,.DOOR.,.DOUBLE_SWING_LEFT.,$);`,
          // 미닫이(22차). 평면에 여는 쪽이 없는 문(셔터)은 내지 않는다
          `#34=IFCDOOR(${guid(34)},$,$,$,$,#10,$,$,2100.,900.,.DOOR.,.SLIDING_TO_LEFT.,$);`,
          `#35=IFCDOOR(${guid(35)},$,$,$,$,#10,$,$,2100.,900.,.DOOR.,.ROLLINGUP.,$);`,
          // 보 · 지붕 · 지붕을 이루는 슬래브·서까래 · 지붕 슬래브 · 바닥 슬래브 · 벽
          `#40=IFCBEAM(${guid(40)},$,$,$,$,#10,$,$,.BEAM.);`,
          `#41=IFCROOF(${guid(41)},$,$,$,$,#10,$,$,.FLAT_ROOF.);`,
          `#42=IFCSLAB(${guid(42)},$,$,$,$,#10,$,$,$);`,
          `#43=IFCMEMBER(${guid(43)},$,$,$,$,#10,$,$,.RAFTER.);`,
          `#44=IFCRELAGGREGATES(${guid(44)},$,$,$,#41,(#42,#43));`,
          `#45=IFCSLAB(${guid(45)},$,$,$,$,#10,$,$,.ROOF.);`,
          `#46=IFCSLAB(${guid(46)},$,$,$,$,#10,$,$,.FLOOR.);`,
          `#47=IFCWALL(${guid(47)},$,$,$,$,#10,$,$,$);`,
        ].join('\n'),
      ),
    );
    const got = await ifc4.symbols(Uint32Array.of(20, 30, 33, 34, 35, 40, 41, 42, 43, 45, 46, 47, 999));
    const axes = { x: [0, 1], y: [-1, 0] };
    expect(got.doors).toEqual([
      { id: 20, operation: 'SWING_FIXED_RIGHT', width: expect.closeTo(0.9, 9), split: expect.closeTo(0.3, 9), ...axes },
      { id: 30, operation: 'SINGLE_SWING_RIGHT', width: 0, split: 0.5, ...axes },
      { id: 33, operation: 'DOUBLE_SWING_LEFT', width: expect.closeTo(0.9, 9), split: 0.5, ...axes },
      { id: 34, operation: 'SLIDING_TO_LEFT', width: expect.closeTo(0.9, 9), split: 0.5, ...axes },
    ]);
    expect([...got.overhead]).toEqual([40, 41, 42, 43, 45]);
    // IFC2X3: 문에는 여는 방식이 없고 IfcDoorStyle에 있다
    const old = await openScene(
      file('IFC2X3', [`#20=IFCDOOR(${guid(20)},#11,$,$,$,#10,$,$,2100.,900.);`, `#21=IFCDOORSTYLE(${guid(21)},#11,$,$,$,$,$,$,.DOUBLE_DOOR_SINGLE_SWING.,.WOOD.,.T.,.F.);`, typed(24, 20, 21)].join('\n')),
    );
    expect((await old.symbols(Uint32Array.of(20))).doors).toEqual([{ id: 20, operation: 'DOUBLE_DOOR_SINGLE_SWING', width: expect.closeTo(0.9, 9), split: 0.5, ...axes }]);
  });
});

// ───────────────────────── 앱 문서 메뉴 ─────────────────────────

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
  fitBounds = { min: [-0.3, -0.3, -0.2], max: [10.3, 6.3, 6.2] };
  getCamera = (): object => ({ target: [0, 0, 0], distance: 9, yaw: 0, pitch: 0.5, projection: 'orthographic', fovY: 0.8 });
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
async function sampleApp(file: Uint8Array = readFileSync(SAMPLE)): Promise<{ app: IfcApp; root: HTMLElement; fake: FakeViewer }> {
  stopClock();
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  const box: { fake?: FakeViewer } = {};
  const app = new IfcApp(root, { client: new ModelClient({ createModelWorker: () => new LocalWorker() }), viewer: () => asViewer((box.fake = new FakeViewer())) });
  app.mount();
  apps.push(app);
  expect(await app.openFile(new Blob([file as Uint8Array<ArrayBuffer>]), 'opencad-sample-house.ifc')).toBe(true);
  await until(() => box.fake?.pickCb);
  return { app, root, fake: box.fake! };
}

// ───────────────────────── 미닫이·접이문과 계단 오름(22차) ─────────────────────────

describe('sliding and folding doors in the storey plan (pure, 22차)', () => {
  const EAST: [number, number] = [1, 0], NORTH: [number, number] = [0, 1];
  /** 문틀 두 토막 + 문짝들([왼 끝, 오른 끝, 아래 면, 위 면] — 배치 mm)의 단면에서 그린 표시(짝마다 선들의 점 — 배치 좌표로 되돌림) */
  const marks = (operation: string, leaves: number[][], x = EAST, y = NORTH, opts: Partial<DoorSwing> = {}): number[][][] | undefined => {
    const at = [5000, 3000];
    const lines = [[0, 50, 0, 200], [950, 1000, 0, 200], ...leaves].map(([s0, s1, t0, t1]) => ({
      closed: true,
      points: [[s0, t0], [s1, t0], [s1, t1], [s0, t1]].flatMap(([s, t]) => [at[0]! + x[0] * s! + y[0] * t!, at[1]! + x[1] * s! + y[1] * t!]),
    }));
    const got = doorSwings({ z: 1200, axis: 2, at: 1200, bounds: null, elements: [{ id: 7, layer: 'IfcDoor', lines }] }, [{ id: 7, operation, width: 1, split: 0.5, x, y, ...opts }], mm)[0];
    if (got) expect(got.leaves).toEqual([]);
    return got?.marks!.map((panel) =>
      panel.map((l) => {
        expect(l.closed).toBe(false);
        return Array.from({ length: l.points.length / 2 }, (_, i) => [x, y].map((a) => Math.round((l.points[2 * i]! - at[0]!) * a[0] + (l.points[2 * i + 1]! - at[1]!) * a[1]) + 0)).flat();
      }),
    );
  };
  /** 화살표의 꼬리 → 끝과 화살촉의 가운데 점(끝) */
  const shafts = (m: number[][][] | undefined): number[][] | undefined => m?.map(([shaft, head]) => (expect(head!.slice(2, 4)).toEqual(shaft!.slice(2)), shaft!));
  const whole = [[50, 950, 80, 120]];
  const pair = [[50, 498, 80, 120], [502, 950, 80, 120]];

  it('points an arrow beside the leaf to the side it slides to: left is −X seen along +Y, as for the hinges', () => {
    expect(shafts(marks('SLIDING_TO_LEFT', whole))).toEqual([[750, 220, 250, 220]]);
    expect(shafts(marks('SLIDING_TO_RIGHT', whole))).toEqual([[250, 220, 750, 220]]);
    // 화살촉은 끝에서 뒤로 벌어진다
    expect(marks('SLIDING_TO_LEFT', whole)![0]![1]).toEqual([370, 274, 250, 220, 370, 166]);
    // 돌린 배치에서도 배치 좌표로는 같다
    for (const deg of [30, 180, 270]) {
      const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
      expect(shafts(marks('SLIDING_TO_LEFT', whole, [c, s], [-s, c]))).toEqual([[750, 220, 250, 220]]);
    }
    // 두 짝: 가운데에서 양쪽으로(짝 너비 비를 따름)
    expect(shafts(marks('DOUBLE_DOOR_SLIDING', pair))).toEqual([[375, 220, 125, 220], [625, 220, 875, 220]]);
    expect(shafts(marks('DOUBLE_DOOR_SLIDING', [[50, 598, 80, 120], [602, 950, 80, 120]], EAST, NORTH, { split: 0.6 }))).toEqual([[450, 220, 150, 220], [700, 220, 900, 220]]);
  });

  it('draws no arrows for two leaves on two tracks: the text does not say which leaf goes which way', () => {
    expect(marks('DOUBLE_DOOR_SLIDING', [[50, 540, 60, 100], [460, 950, 100, 140]])).toBeUndefined();
    // 문짝을 한 장으로 그린 두 짝 문은 줄이 하나다
    expect(shafts(marks('DOUBLE_DOOR_SLIDING', whole))).toHaveLength(2);
  });

  it('draws a folding leaf as a half open zigzag gathered at the side it folds to, even on both faces of the leaf', () => {
    // 네 폭(250 mm)을 60°로: 한 폭에 125 mm씩 나아가고 217 mm 오르내린다. 문짝 줄(100)에서 위아래로 똑같이
    expect(marks('FOLDING_TO_LEFT', whole)).toEqual([[[0, -8, 125, 208, 250, -8, 375, 208, 500, -8]]]);
    expect(marks('FOLDING_TO_RIGHT', whole)).toEqual([[[1000, -8, 875, 208, 750, -8, 625, 208, 500, -8]]]);
    const two = marks('DOUBLE_DOOR_FOLDING', pair)!;
    expect(two.map(([l]) => [l![0], l!.at(-2)])).toEqual([[0, 250], [1000, 750]]);
  });

  it('writes the marks on the swing layer, counts one per leaf and grows the drawing', async () => {
    const box = (id: number, layer: string, ...b: [number, number, number, number, number, number]) => ({ id, layer, mesh: { id: String(id), ...solid(boxMesh(...b)) }, bbox: b });
    const parts = [box(1, 'IfcDoor', 0, 0, 0, 1, 0.04, 2)];
    const scene = { products: new Map(parts.map((p) => [p.id, { meshes: [p.mesh.id], bbox: p.bbox }])), meshes: parts.map((p) => p.mesh) };
    const save = (operation: string) =>
      cutDxf(scene, () => true, () => 'IfcDoor', { z: 1.2, shift: [0, 0, 0], toMetre: mm }, undefined, async () => ({ doors: [{ id: 1, operation, width: 1, split: 0.5, x: EAST, y: NORTH }], overhead: new Uint32Array() }));
    const slide = (await save('SLIDING_TO_LEFT'))!;
    expect(slide.counts).toMatchObject({ swings: 1, climbs: 0 });
    const d = readDxf(slide.text);
    expect(onLayers(d, SWING_LAYER).map((e) => [e.type, one(e, 8)])).toEqual([['LINE', 'IfcDoor-SWNG'], ['LWPOLYLINE', 'IfcDoor-SWNG']]);
    // 문짝 면 40 + 틈 100 + 화살촉 반 폭 54
    expect(Number(d.header.get('$EXTMAX')![1])).toBeCloseTo(194, 6);
    const fold = (await save('DOUBLE_DOOR_FOLDING'))!;
    expect([fold.counts.swings, onLayers(readDxf(fold.text), SWING_LAYER).map((e) => points(e).length)]).toEqual([2, [5, 5]]);
  });
});

describe('arrows up the stairs in the storey plan (pure, 22차)', () => {
  const R = 0.17, G = 0.28;
  const cut: CutOptions = { z: 1.2, shift: [0, 0, 0], toMetre: 1 };
  const stair = (meshes: CutMesh[], layer = 'IfcStairFlight'): CutElement => ({ id: 5, layer, meshes });
  /** 디딤판 n장(두께 50 mm, 너비 1 m) — 오르는 쪽 +X. rise(i)는 i번째 판의 윗면 높이 */
  const treads = (n: number, rise = (i: number): number => (i + 1) * R): CutMesh[] => Array.from({ length: n }, (_, i) => solid(boxMesh(i * G, 0, rise(i) - 0.05, (i + 1) * G, 1, rise(i))));
  const climb = (el: CutElement, opts: CutOptions = cut): number[][] | undefined => stairClimbs([el], opts, opts.z - 1.2)[0]?.lines.map((l) => l.points.map((v) => Math.round(v * 1e3) / 1e3 + 0));

  it('runs from the front of the first tread to the last tread below the cut height, whichever way the treads were written', () => {
    // 1.2 m 아래의 윗면은 일곱(0.17 … 1.19)
    const up = climb(stair(treads(16)))!;
    expect(up[0]).toEqual([0, 0.5, 6.5 * G, 0.5].map((v) => Math.round(v * 1e3) / 1e3));
    expect(up[1]!.slice(2, 4)).toEqual(up[0]!.slice(2));
    expect(climb(stair(treads(16).reverse()))).toEqual(up);
    // 제 형상이 있는 IfcStair도, 절단 높이보다 낮은 계단은 맨 위 디딤면까지
    expect(climb(stair(treads(4), 'IfcStair'))![0]).toEqual([0, 0.5, 0.98, 0.5]);
    // 내려가는 쪽으로 놓인 계단은 화살표가 반대다
    const down = climb(stair(treads(16, (i) => (16 - i) * R)))!;
    expect(down[0]![0]).toBeGreaterThan(down[0]![2]!);
  });

  it('keeps the file coordinates and units, and follows a winding stair tread by tread', () => {
    const moved = climb(stair(treads(16).map((m) => ({ ...m, origin: [2, 0, 3] }))), { z: 4.2, shift: [100, 50, 0], toMetre: mm })!;
    expect(moved[0]).toEqual([102000, 50500, 103820, 50500]);
    // 돌음 계단: 디딤판을 30°씩 돌린다(행렬)
    const turn = Array.from({ length: 12 }, (_, i): CutMesh => {
      const a = (i * Math.PI) / 6, c = Math.cos(a), s = Math.sin(a);
      return { ...solid(boxMesh(0.4, -0.15, 0, 1.2, 0.15, 0.05)), matrix: [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, (i + 1) * R - 0.05, 1] };
    });
    const path = climb(stair(turn))![0]!;
    // 앞 끝(첫 디딤면 가운데와 한 직선) + 디딤면 여섯, 마지막은 180° 돌아간 자리
    expect(path).toHaveLength(14);
    expect(path.slice(-2)).toEqual([-0.8, 0]);
  });

  /** 네 단 +X · 계단참(1 m × depth) · 그 뒤 두 단(i번째 단의 평면 상자 next) — 1.2 m 아래에 일곱 */
  const landed = (next: (i: number) => [number, number, number, number], depth: number, extra = 0): CutMesh[] => [
    ...treads(4),
    solid(boxMesh(4 * G, 0, 5 * R - 0.05, 4 * G + 1, depth, 5 * R)),
    ...[0, 1].map((i) => {
      const [x0, y0, x1, y1] = next(i), z = (6 + i) * R + extra;
      return solid(boxMesh(x0, y0, z - 0.05, x1, y1, z));
    }),
  ];

  it('goes on over a landing that turns below the cut, when the steps go on after it (23차)', () => {
    // 전에는 계단참에서 꺾이면 화살표가 없었다. 디딤면 가운데 → 계단참 가운데 → 다음 디딤면 가운데
    const quarter = climb(stair(landed((i) => [4 * G, 1 + i * G, 4 * G + 1, 1 + (i + 1) * G], 1)))!;
    expect(quarter[0]).toEqual([0, 0.5, 1.62, 0.5, 1.62, 1.42]);
    // 되돌아 오르는 계단(두 줄이 나란하고 계단참이 두 줄 너비)
    const half = climb(stair(landed((i) => [(3 - i) * G, 1.1, (4 - i) * G, 2.1], 2.1)))!;
    expect(half[0]).toEqual([0, 0.5, 0.98, 0.5, 1.62, 1.05, 0.98, 1.6, 0.7, 1.6]);
    // 화살촉은 꺾인 뒤의 쪽을 가리킨다
    expect(half[1]!.slice(2, 4)).toEqual([0.7, 1.6]);
    expect(half[1]![0]).toBeGreaterThan(0.7);
  });

  it('draws nothing where the way up is not certain', () => {
    // 네 단 뒤에 +Y로 꺾여 너비 w로 이어지는 계단
    const turned = (w: number): CutMesh[] =>
      treads(4).concat([4, 5, 6].map((i) => solid(boxMesh(3 * G, 1 + (i - 4) * G, (i + 1) * R - 0.05, 3 * G + w, 1 + (i - 3) * G, (i + 1) * R))));
    const none = {
      'two steps': treads(2),
      'uneven risers': treads(16, (i) => (i + 1) * R + (i === 3 ? 0.04 : 0)),
      'a pile of slabs that does not move on': Array.from({ length: 8 }, (_, i) => solid(boxMesh(0, 0, (i + 1) * R - 0.05, 1, 1, (i + 1) * R))),
      'a turn on an ordinary tread, not on a landing': turned(1),
      // 계단참(1×1 m) 앞에 단이 하나뿐이거나, 계단참 뒤의 단 높이가 다르면 이어지는지 알 수 없다
      'a landing right after the first step': [...treads(1), solid(boxMesh(G, 0, 2 * R - 0.05, G + 1, 1, 2 * R)), ...[2, 3].map((i) => solid(boxMesh(G, 1 + (i - 2) * G, (i + 1) * R - 0.05, G + 1, 1 + (i - 1) * G, (i + 1) * R)))],
      'another riser after the landing': landed((i) => [4 * G, 1 + i * G, 4 * G + 1, 1 + (i + 1) * G], 1, 0.04),
      'steps that go on much narrower after the turn': turned(0.25),
      'undersides mixed in (not a closed solid)': treads(16).map((m) => ({ ...m, closed: false })),
      'treads above the cut only': treads(16, (i) => 1.3 + (i + 1) * R),
      'treads below the floor': treads(7, (i) => -1.3 + (i + 1) * R),
    };
    for (const [why, meshes] of Object.entries(none)) expect(climb(stair(meshes)), why).toBeUndefined();
    expect(climb(stair(treads(16), 'IfcRailing'))).toBeUndefined();
  });

  it('shortens the head of a short arrow and writes the arrow on its own layer only in a storey plan', async () => {
    expect(arrow([0, 0, 0.1, 0], 1)[1]!.points.map((v) => Math.round(v * 1e4) / 1e4)).toEqual([0.05, -0.0225, 0.1, 0, 0.05, 0.0225]);
    const meshes = treads(16).map((m, i) => ({ ...m, id: String(i) }));
    const scene = { products: new Map([[5, { meshes: meshes.map((m) => m.id), bbox: [0, 0, 0, 16 * G, 1, 16 * R] }]]), meshes };
    const save = (symbols: boolean) => cutDxf(scene, () => true, () => 'IfcStairFlight', { z: 1.2, shift: [0, 0, 0], toMetre: mm }, undefined, symbols ? async () => null : undefined);
    // 덧그림 자료를 받지 못해도(워커가 멈춤) 화살표는 형상만으로 그린다
    const plan = (await save(true))!;
    expect(plan.counts.climbs).toBe(1);
    const d = readDxf(plan.text);
    expect(onLayers(d, CLIMB_LAYER).map((e) => [e.type, one(e, 8)])).toEqual([['LINE', 'IfcStairFlight-SYMB'], ['LWPOLYLINE', 'IfcStairFlight-SYMB']]);
    expect(d.tables.find((t) => t.name === 'LAYER')!.records.filter((l) => one(l, 2) === 'IfcStairFlight-SYMB').map((l) => [one(l, 62), one(l, 6), one(l, 370)])).toEqual([['2', 'Continuous', '13']]);
    expect((await save(false))!.counts.climbs).toBe(0);
  });
});

// ───────────────────────── 방 번호·이름·면적(36차) ─────────────────────────

/** 층 하나에 벽 하나(x 100~140 m)와 방들: 고리는 m, 높이 2.5 m(tall로 바꿈), 수량은 m² 줄. 모형 단위 mm */
interface Room {
  number?: string;
  name?: string;
  ring: number[][];
  hole?: number[][];
  tall?: number;
  areas?: Record<string, number>;
}
const boxRing = (x: number, y: number, w: number, d: number): number[][] => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];
function roomFile(rooms: Room[], areaUnit = 'IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)', extra: string[] = []): Uint8Array {
  let n = 100;
  const lines: string[] = [];
  const add = (t: string): number => (lines.push(`#${n}=${t};`), n++);
  const guid = (): string => `'${String(n).padStart(22, '0')}'`;
  const real = (v: number): string => (Number.isInteger(v) ? `${v}.` : String(v));
  const text = (v?: string): string => (v === undefined ? '$' : `'${encodeStepString(v)}'`);
  const loop = (ring: number[][]): number => {
    const ids = ring.map((p) => add(`IFCCARTESIANPOINT((${p.map((v) => real(Math.round(v * 1e6) / 1e3)).join()}))`));
    return add(`IFCPOLYLINE((${[...ids, ids[0]!].map((i) => `#${i}`).join()}))`);
  };
  const body = (ring: number[][], hole: number[][] | undefined, tall: number): number => {
    const outer = loop(ring);
    const profile = hole ? add(`IFCARBITRARYPROFILEDEFWITHVOIDS(.AREA.,$,#${outer},(#${loop(hole)}))`) : add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,#${outer})`);
    const solidId = add(`IFCEXTRUDEDAREASOLID(#${profile},#3,#4,${real(tall * 1000)})`);
    return add(`IFCPRODUCTDEFINITIONSHAPE($,$,(#${add(`IFCSHAPEREPRESENTATION(#5,'Body','SweptSolid',(#${solidId}))`)}))`);
  };
  const wall = add(`IFCWALL(${guid()},$,'W',$,$,#21,#${body(boxRing(100, 0, 40, 0.2), undefined, 2.8)},$,$)`);
  const ids = rooms.map((r) => {
    const id = add(`IFCSPACE(${guid()},$,${text(r.number)},$,$,#21,#${body(r.ring, r.hole, r.tall ?? 2.5)},${text(r.name)},.ELEMENT.,.INTERNAL.,$)`);
    if (r.areas) {
      const qs = Object.entries(r.areas).map(([k, v]) => `#${add(`IFCQUANTITYAREA('${k}',$,$,${real(v)},$)`)}`);
      add(`IFCRELDEFINESBYPROPERTIES(${guid()},$,$,$,(#${id}),#${add(`IFCELEMENTQUANTITY(${guid()},$,'Qto_SpaceBaseQuantities',$,$,(${qs.join()}))`)})`);
    }
    return id;
  });
  const g = (k: number): string => `'${String(k).padStart(22, '0')}'`;
  const out = [
    `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('r.ifc','2026-12-23T00:00:00',(''),(''),'','','');\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;`,
    `#1=IFCPROJECT(${g(1)},$,'P',$,$,$,$,(#5),#6);\n#2=IFCCARTESIANPOINT((0.,0.,0.));\n#3=IFCAXIS2PLACEMENT3D(#2,$,$);\n#4=IFCDIRECTION((0.,0.,1.));`,
    `#5=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-5,#3,$);\n#6=IFCUNITASSIGNMENT((#7,#8));\n#7=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);\n#8=${areaUnit};`,
    `#20=IFCBUILDINGSTOREY(${g(20)},$,'1F',$,$,#21,$,$,.ELEMENT.,0.);\n#21=IFCLOCALPLACEMENT($,#3);\n#22=IFCRELAGGREGATES(${g(22)},$,$,$,#1,(#20));`,
    `#23=IFCRELCONTAINEDINSPATIALSTRUCTURE(${g(23)},$,$,$,(#${wall}),#20);`,
    ...(ids.length ? [`#24=IFCRELAGGREGATES(${g(24)},$,$,$,#20,(${ids.map((i) => `#${i}`).join()}));`] : []),
    ...lines,
    ...extra,
    'ENDSEC;\nEND-ISO-10303-21;\n',
  ];
  return new TextEncoder().encode(out.join('\n'));
}

describe('room numbers, names and areas in the storey plan (36차)', () => {
  /** 앱과 같은 길로 1F의 층 평면 DXF. rooms: 글자를 넣을 방인지(앱은 숨긴 방·격리 밖을 뺀다) */
  const plan = async (buf: Uint8Array, rooms: ((id: number) => boolean) | undefined = () => true) => {
    const { index, builder, symbols } = await openScene(buf);
    const tree = new TreeModel(index.tree, index.classes);
    const s = index.storeys.find((x) => x.name === '1F')!;
    const job = planJob(planCutZ(s, index.shift), '1F', index.shift, index.lengthUnit.toMetre);
    return (await cutDxf(builder, (id) => tree.className(tree.nodeOf(id)) !== 'IfcSpace', (id) => tree.className(tree.nodeOf(id)), job.cut, undefined, symbols, undefined, rooms))!;
  };
  /** TEXT의 글을 AutoCAD가 보이는 글로 되돌림: \U+XXXX → 글자, %%% → %, 「^ 」 → ^ */
  const shown = (e: DxfObject): string => one(e, 1).replace(/\\U\+([0-9A-F]{4})/g, (_, x: string) => String.fromCharCode(parseInt(x, 16))).replace(/%%%/g, '%').replace(/\^ /g, '^');
  const texts = (d: DxfRead): DxfObject[] => d.entities.filter((e) => e.type === 'TEXT');
  /** 방마다의 글 줄(글자 차례는 방 차례) */
  const labels = async (rooms: Room[], unit?: string): Promise<{ lines: DxfObject[][]; d: DxfRead; counts: DrawingCounts }> => {
    const out = await plan(roomFile(rooms, unit));
    const d = readDxf(out.text);
    const all = texts(d);
    const lines: DxfObject[][] = [];
    for (const e of all) {
      const last = lines[lines.length - 1];
      // 한 방의 줄은 x가 같고 아래로 내려간다
      if (last && one(last[0]!, 11) === one(e, 11) && Number(one(last[last.length - 1]!, 21)) > Number(one(e, 21)) && last.length < 3) last.push(e);
      else lines.push([e]);
    }
    return { lines, d, counts: out.counts };
  };
  /** 점이 고리 안인지(짝홀) */
  const inside = (ring: number[][], x: number, y: number): boolean => ring.reduce((c, [x1, y1], i) => {
    const [x0, y0] = ring[(i + ring.length - 1) % ring.length]!;
    return y1! > y !== y0! > y && x < ((x0! - x1!) * (y - y1!)) / (y0! - y1!) + x1! ? !c : c;
  }, false);
  /** 글자 상자(가운데 맞춤, 너비는 로마 글자 0.8배·한글 1.35배로 넉넉히)를 촘촘한 점으로 훑어 모두 방 안인지 */
  const fits = (e: DxfObject, room: Room): boolean => {
    const h = Number(one(e, 40)) / 1000;
    const w = [...shown(e)].reduce((n, c) => n + (c > '\u2e80' ? 1.35 : 0.8), 0) * h;
    const [cx, cy] = [Number(one(e, 11)) / 1000, Number(one(e, 21)) / 1000];
    for (let i = 0; i <= 60; i++) for (let j = 0; j <= 6; j++) {
      const [x, y] = [cx + w * (i / 60 - 0.5), cy + h * (j / 6 - 0.5)];
      if (!inside(room.ring, x, y) || (room.hole && inside(room.hole, x, y))) return false;
    }
    return true;
  };

  it('writes the number, the name and the area inside the room on the IfcSpace-IDEN layer, also in L- and U-shaped rooms, around a hole and in a small shaft', async () => {
    const rooms: Room[] = [
      { number: '101', name: '거실', ring: boxRing(0, 0, 5, 4), areas: { GrossFloorArea: 20, NetFloorArea: 19.5 } },
      { number: '102', name: 'Küche', ring: [[6, 0], [12, 0], [12, 1.5], [7.5, 1.5], [7.5, 8], [6, 8]] }, // 6 × 1.5 + 1.5 × 6.5 = 18.75
      { number: '103', name: '복도', ring: [[14, 0], [22, 0], [22, 6], [20.5, 6], [20.5, 1.5], [15.5, 1.5], [15.5, 6], [14, 6]], areas: { GrossFloorArea: 25.5 } },
      { number: '104', name: '홀', ring: boxRing(24, 0, 6, 6), hole: boxRing(26, 2, 2, 2) }, // 36 − 4 = 32
      { number: '105', name: '설비 샤프트', ring: boxRing(32, 0, 0.6, 0.5) },
    ];
    const { lines, d, counts } = await labels(rooms);
    expect(counts.rooms).toBe(5);
    expect(lines.map((l) => l.map(shown))).toEqual([
      ['101', '거실', 'NetFloorArea 19.5 m²'],
      ['102', 'Küche', '자른 윤곽 18.75 m²'],
      ['103', '복도', 'GrossFloorArea 25.5 m²'],
      ['104', '홀', '자른 윤곽 32 m²'],
      ['105', '설비 샤프트', '자른 윤곽 0.3 m²'],
    ]);
    lines.forEach((l, i) => l.forEach((e) => expect(fits(e, rooms[i]!), `${rooms[i]!.number} ${shown(e)}`).toBe(true)));
    // 네모 방은 한가운데에 0.2 m(면적은 0.14 m), 높이는 다른 도형과 같은 절단 높이
    expect([one(lines[0]![1]!, 40), one(lines[0]![2]!, 40), one(lines[0]![0]!, 11), one(lines[0]![0]!, 31)]).toEqual(['200.0', '140.0', '2500.0', '1200.0']);
    expect(lines.map((l) => Number(one(l[0]!, 40)) === 200)).toEqual([true, true, true, true, false]);
    expect(new Set(texts(d).map((e) => `${one(e, 8)} ${one(e, 7)}`))).toEqual(new Set(['IfcSpace-IDEN Room']));
    const style = d.tables.find((t) => t.name === 'STYLE')!.records.map((r) => [one(r, 2), one(r, 3)]);
    expect(style).toEqual([['Standard', 'txt'], ['Room', 'arial.ttf']]);
    // 방의 선은 전처럼 없다(실 클래스는 기본으로 숨어 있다)
    expect(d.entities.filter((e) => one(e, 8).startsWith('IfcSpace') && e.type !== 'TEXT')).toEqual([]);
    // 마지막에 그려 해치·선에 덮이지 않는다
    expect(d.entities.slice(-15).every((e) => e.type === 'TEXT')).toBe(true);
  });

  it('keeps the area unit of the file, drops a name that repeats the number, and leaves out rooms below the cut', async () => {
    const feet = "IFCCONVERSIONBASEDUNIT(#30,.AREAUNIT.,'SQUARE FOOT',#31);\n#30=IFCDIMENSIONALEXPONENTS(2,0,0,0,0,0,0);\n#31=IFCMEASUREWITHUNIT(IFCAREAMEASURE(0.09290304),#32);\n#32=IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)";
    const { lines, counts } = await labels(
      [
        { number: 'A', name: 'A', ring: boxRing(0, 0, 3.048, 3.048) }, // 10 ft × 10 ft
        { name: 'Bad', ring: boxRing(4, 0, 3, 3), areas: { NetFloorArea: 96 } },
        { number: 'X', name: 'Kriechkeller', ring: boxRing(8, 0, 3, 3), tall: 1 },
        { ring: boxRing(12, 0, 6.096, 3.048) },
      ],
      feet,
    );
    expect(counts.rooms).toBe(3);
    expect(lines.map((l) => l.map(shown))).toEqual([['A', '자른 윤곽 100 ft²'], ['Bad', 'NetFloorArea 96 ft²'], ['자른 윤곽 200 ft²']]);
  });

  it('writes any letter as ASCII and keeps what AutoCAD would read as a code', async () => {
    const name = 'Straße 50%% ^A \\U+0041 日本 👍';
    const { d } = await labels([{ number: '1', name, ring: boxRing(0, 0, 12, 5) }]);
    const raw = texts(d).map((e) => one(e, 1))[1]!;
    expect(raw).toBe('Stra\\U+00DFe 50%%%%%% ^ A \\U+005CU+0041 \\U+65E5\\U+672C \\U+D83D\\U+DC4D');
    expect(dxfText('a\r\nb\tc')).toBe('a b c');
    expect(dxfText('5% \\P x')).toBe('5% \\P x');
  });

  it('leaves the DXF of a storey without rooms as it was, byte for byte, and leaves out rooms that are hidden', async () => {
    const none = await plan(roomFile([]));
    expect([none.counts.rooms, none.text.includes('IDEN'), none.text.includes('arial'), none.text.includes('TEXT\r\n')]).toEqual([0, false, false, false]);
    expect((await plan(roomFile([]), undefined)).text).toBe(none.text);
    const two = roomFile([{ number: '1', ring: boxRing(0, 0, 3, 3) }, { number: '2', ring: boxRing(4, 0, 3, 3) }]);
    const seen: number[] = [];
    await plan(two, (id) => (seen.push(id), false));
    expect(seen).toHaveLength(2);
    expect((await plan(two, () => false)).text).toBe(none.text);
    const second = await plan(two, (id) => id === seen[1]);
    expect(texts(readDxf(second.text)).map(shown)).toEqual(['2', '자른 윤곽 9 m²']);
  });
});

// ───────────────────────── 격자 축선과 단면의 방 이름(37차) ─────────────────────────

/**
 * 격자 둘(mm). #9000: (1000, 500)에 놓고 A(y 0)·B(y 4000)·1(x 0)·2(x 3000)는 끝없는 직선, C는 꺾은 축 (0,0)-(1500,1000)-(3000,4000).
 * #9001: (10000, 0)에 놓고 반지름 2000인 원 R과 가운데를 지나는 이름 없는 세로 축
 */
const gridLinesOf = (g: (n: number) => string): string[] => [
  '#9100=IFCCARTESIANPOINT((1000.,500.,0.));\n#9101=IFCAXIS2PLACEMENT3D(#9100,$,$);\n#9102=IFCLOCALPLACEMENT($,#9101);\n#9103=IFCCARTESIANPOINT((10000.,0.,0.));\n#9104=IFCAXIS2PLACEMENT3D(#9103,$,$);\n#9105=IFCLOCALPLACEMENT($,#9104);',
  '#9110=IFCDIRECTION((1.,0.));\n#9111=IFCDIRECTION((0.,1.));\n#9112=IFCVECTOR(#9110,1.);\n#9113=IFCVECTOR(#9111,1.);',
  '#9120=IFCCARTESIANPOINT((0.,0.));\n#9121=IFCCARTESIANPOINT((0.,4000.));\n#9122=IFCCARTESIANPOINT((3000.,0.));\n#9123=IFCCARTESIANPOINT((1500.,1000.));\n#9124=IFCCARTESIANPOINT((3000.,4000.));',
  '#9130=IFCLINE(#9120,#9112);\n#9131=IFCLINE(#9121,#9112);\n#9132=IFCLINE(#9120,#9113);\n#9133=IFCLINE(#9122,#9113);\n#9134=IFCPOLYLINE((#9120,#9123,#9124));\n#9135=IFCAXIS2PLACEMENT2D(#9120,$);\n#9136=IFCCIRCLE(#9135,2000.);',
  ...["'A',#9130", "'B',#9131", "'1',#9132", "'2',#9133", "'C',#9134", "'R',#9136", '$,#9132'].map((a, i) => `#${9140 + i}=IFCGRIDAXIS(${a},.T.);`),
  `#9000=IFCGRID(${g(9000)},$,'격자',$,$,#9102,$,(#9140,#9141),(#9142,#9143),(#9144),$);\n#9001=IFCGRID(${g(9001)},$,'둥근 격자',$,$,#9105,$,(#9145),(#9146),$,$);`,
];

describe('grid axes in the storey plan and room names in sections (37차)', () => {
  const guid = (n: number): string => `'${String(n).padStart(22, '0')}'`;
  const texts = (d: DxfRead, tail: string): [string, number, number][] => onLayers(d, tail).map((e) => [one(e, 1).replace(/\\U\+([0-9A-F]{4})/g, (_, x: string) => String.fromCharCode(parseInt(x, 16))), Math.round(Number(one(e, 11))), Math.round(Number(one(e, 21)))]);
  const scene = (extra: string[]) => openScene(roomFile([{ number: '101', name: '거실', ring: boxRing(101, 0, 6, 4), areas: { NetFloorArea: 24 } }], undefined, extra));
  const draw = async ({ index, builder, symbols }: Scene, job: DxfJob, rooms: boolean) => {
    const tree = new TreeModel(index.tree, index.classes);
    const cls = (id: number): string => tree.className(tree.nodeOf(id));
    return (await cutDxf(builder, (id) => cls(id) !== 'IfcSpace', cls, job.cut, undefined, job.symbols && symbols, undefined, () => true, rooms ? symbols : undefined))!;
  };
  const plan = (s: Scene, grids = s.index.grids): Promise<{ text: string; counts: DrawingCounts }> => draw(s, planJob(planCutZ(s.index.storeys[0]!, s.index.shift), '1F', s.index.shift, 1e-3, undefined, grids), false);

  it('draws the axes as centre lines with their names at both ends, where the columns stand', async () => {
    const out = await plan(await scene(gridLinesOf(guid)));
    const d = readDxf(out.text);
    const axes = onLayers(d, GRID_LAYER);
    // 끝없는 축은 다른 축과 만나는 데서 1 m 더. 세로로 맞은편까지 간다
    expect(axes.filter((e) => e.type === 'LWPOLYLINE').map((e) => [one(e, 70), Number(one(e, 90))])).toEqual([['128', 3], ['129', 720]]);
    const straight = axes.filter((e) => e.type === 'LINE').map((e) => [10, 20, 11, 21].map((c) => Math.round(Number(one(e, c)))));
    expect(straight).toEqual([[0, 500, 5000, 500], [0, 4500, 5000, 4500], [1000, -500, 1000, 5500], [4000, -500, 4000, 5500], [10000, -3000, 10000, 3000]]);
    expect(points(axes.find((e) => e.type === 'LWPOLYLINE')!).map((p) => p.map(Math.round))).toEqual([[1000, 500], [2500, 1500], [4000, 4500]]);
    // 이름은 끝에서 글자 높이의 0.75배 바깥, 원은 한 번, 이름 없는 축은 선만
    const tags = texts(d, 'IfcGrid-IDEN');
    expect(tags.filter(([t]) => 'AB12'.includes(t))).toEqual([['A', -225, 500], ['A', 5225, 500], ['B', -225, 4500], ['B', 5225, 4500], ['1', 1000, -725], ['1', 1000, 5725], ['2', 4000, -725], ['2', 4000, 5725]]);
    expect(tags.filter(([t]) => 'CR'.includes(t)).map(([t]) => t)).toEqual(['C', 'C', 'R']);
    expect(out.counts).toMatchObject({ grids: 7, rooms: 1 });
    expect(planSavedText(out.counts)).toContain('방 글자 1개 · 격자 축선 7개 · 치수 2개 · 도면층');
    const layer = d.tables.find((t) => t.name === 'LAYER')!.records.find((r) => one(r, 2) === `IfcGrid${GRID_LAYER}`)!;
    expect([one(layer, 62), one(layer, 6)]).toEqual(['1', 'CENTER']);
    const type = d.tables.find((t) => t.name === 'LTYPE')!.records.find((r) => one(r, 2) === 'CENTER')!;
    expect([one(type, 73), one(type, 40), all(type, 49)]).toEqual(['4', '50.8', ['31.75', '-6.35', '6.35', '-6.35']]);
    // 도면 범위에 축 이름까지 든다
    expect(Number(d.header.get('$EXTMIN')![0])).toBeLessThan(-225);
  });

  it('leaves the DXF of a file without grids as it was, byte for byte', async () => {
    const none = await scene([]);
    expect('grids' in none.index).toBe(false);
    const text = (await plan(none)).text;
    expect((await plan(none, [])).text).toBe(text);
    expect(/CENTER|GRID|IfcGrid/.test(text)).toBe(false);
    // 격자가 있어도 그릴 격자가 없으면 같다(숨긴 격자)
    expect((await plan(await scene(gridLinesOf(guid)), [])).text).toBe(text);
  });

  it('writes the number and name, not the floor area, of the rooms a vertical section cuts, inside the cut outline', async () => {
    const s = await scene([]);
    const job = (axis: 'x' | 'y', at: number, flip = 1): DxfJob => sectionJob([{ normal: axis === 'x' ? [flip, 0, 0] : [0, flip, 0], offset: flip * (at - s.index.shift[axis === 'x' ? 0 : 1]!), axis }], null, s.index.shift, 1e-3)!;
    // 방 x 101~107 × y 0~4 m, 높이 2.5 m(벽은 x 100~140 · y 0~0.2). X 단면의 가로는 Y, Y 단면은 X. 거꾸로 보면 가로 부호가 바뀐다
    for (const [cut, cx] of [[job('x', 104), 2000], [job('x', 104, -1), -2000], [job('y', 0.1), -104000], [job('y', 0.1, -1), 104000]] as const) {
      const out = await draw(s, cut, true);
      const got = texts(readDxf(out.text), 'IfcSpace-IDEN');
      expect(got.map(([t]) => t)).toEqual(['101', '거실']);
      for (const [, x, y] of got) expect([Math.abs(x - cx) < 1500, y > 0 && y < 2500], `${cx}: ${x}, ${y}`).toEqual([true, true]);
      expect(sectionSavedText(out.counts)).toContain('방 글자 1개');
    }
    // 방에 닿지 않는 자리와 방을 묻지 않은 저장은 글자가 없고 서로 같은 꼴
    const past = await draw(s, job('x', 110), true);
    expect([past.counts.rooms, past.text.includes('TEXT\r\n'), sectionSavedText(past.counts).includes('방 글자')]).toEqual([0, false, false]);
    expect((await draw(s, job('x', 110), false)).text).toBe(past.text);
  });

  it('keeps the room names inside the section box, and leaves out rooms the box does not reach', async () => {
    const s = await scene([]);
    const sh = s.index.shift;
    const face = (x0: number, x1: number): DxfJob => sectionJob(boxPlanes([x0 - sh[0]!, -1 - sh[1]!, -1 - sh[2]!, x1 - sh[0]!, 1 - sh[1]!, 2 - sh[2]!]).map((p) => ({ normal: p.normal, offset: p.offset, id: p.id })), 2, sh, 1e-3)!;
    const got = async (job: DxfJob) => texts(readDxf((await draw(s, job, true))!.text), 'IfcSpace-IDEN');
    // 상자가 방의 x 105~107 m만 남긴다(면 Y 최대 = 1 m에서 자름)
    const kept = await got(face(105, 109));
    expect(kept.map(([t]) => t)).toEqual(['101', '거실']);
    for (const [, x] of kept) expect(Math.abs(x) > 105000 && Math.abs(x) < 107000, String(x)).toBe(true);
    expect(await got(face(108, 112))).toEqual([]);
  });
});

describe('grid dimensions, grid axes in sections and rooms without space for text (38차)', () => {
  const guid = (n: number): string => `'${String(n).padStart(22, '0')}'`;
  const text = (e: DxfObject): string => one(e, 1).replace(/\\U\+([0-9A-F]{4})/g, (_, x: string) => String.fromCharCode(parseInt(x, 16)));
  const at = (e: DxfObject, ...codes: number[]): number[] => codes.map((c) => Math.round(Number(one(e, c)) * 10) / 10 + 0);
  const lines = (d: DxfRead, tail: string): number[][] => onLayers(d, tail).filter((e) => e.type === 'LINE').map((e) => at(e, 10, 20, 11, 21));
  const labels = (d: DxfRead, tail: string): DxfObject[] => onLayers(d, tail).filter((e) => e.type === 'TEXT');
  const room = { number: '101', name: '거실', ring: boxRing(101, 0, 6, 4) };
  const scene = (extra: string[], rooms: Room[] = [room]) => openScene(roomFile(rooms, undefined, extra));
  const draw = async ({ index, builder, symbols }: Scene, job: DxfJob) => {
    const tree = new TreeModel(index.tree, index.classes);
    const cls = (id: number): string => tree.className(tree.nodeOf(id));
    const out = (await cutDxf(builder, (id) => cls(id) !== 'IfcSpace', cls, job.cut, undefined, job.symbols && symbols, undefined, () => true, symbols))!;
    return { ...out, d: readDxf(out.text) };
  };
  const plan = (s: Scene) => draw(s, planJob(planCutZ(s.index.storeys[0]!, s.index.shift), '1F', s.index.shift, 1e-3, undefined, s.index.grids));
  /** 축 단면(at m), 섹션 박스 [x0, y0, z0, x1, y1, z1](m)의 면 */
  const section = (s: Scene, axis: 0 | 1 | 2, v: number, flip = 1): DxfJob => {
    const normal = [0, 0, 0];
    normal[axis] = flip;
    return sectionJob([{ normal, offset: flip * (v - s.index.shift[axis]!), axis: (['x', 'y', 'z'] as const)[axis] }], null, s.index.shift, 1e-3, s.index.grids)!;
  };
  const box = (s: Scene, b: number[], face: number): DxfJob =>
    sectionJob(boxPlanes(b.map((v, i) => v - s.index.shift[i % 3]!) as Parameters<typeof boxPlanes>[0]).map((p) => ({ normal: p.normal, offset: p.offset, id: p.id })), face, s.index.shift, 1e-3, s.index.grids)!;

  /** 세로 축 1~4(x 0 · 6000 · 6600 · 14400)와 이름 없는 축(x 14400 — 4와 같은 자리), 가로 축 A~C(y 0 · 5000 · 11000), 비스듬한 축 S, 원 R */
  const row = (): string[] => {
    let n = 9200;
    const out: string[] = [];
    const add = (t: string): number => (out.push(`#${n}=${t};`), n++);
    const p = (x: number, y: number): number => add(`IFCCARTESIANPOINT((${x}.,${y}.))`);
    const line = (tag: string, a: number, b: number): number => add(`IFCGRIDAXIS(${tag},#${add(`IFCPOLYLINE((#${a},#${b}))`)},.T.)`);
    const us = [0, 6000, 6600, 14400].map((x, i) => line(`'${i + 1}'`, p(x, -1000), p(x, 12000)));
    us.push(line('$', p(14400, 12000), p(14400, -1000)));
    const vs = [0, 5000, 11000].map((y, i) => line(`'${'ABC'[i]}'`, p(-1000, y), p(15400, y)));
    const ws = [line("'S'", p(0, 0), p(6000, 5000)), add(`IFCGRIDAXIS('R',#${add(`IFCCIRCLE(#${add(`IFCAXIS2PLACEMENT2D(#${p(6000, 5000)},$)`)},2000.)`)},.T.)`)];
    const list = (ids: number[]): string => `(${ids.map((i) => `#${i}`).join()})`;
    add(`IFCGRID(${guid(9999)},$,'G',$,$,#21,$,${list(us)},${list(vs)},${list(ws)},$)`);
    return out;
  };

  it('dimensions the spans between parallel axes and the whole, outside the axis names, and leaves out oblique, round and lone axes', async () => {
    const { d, counts } = await plan(await scene(row()));
    const values = labels(d, `IfcGrid${DIM_LAYER}`);
    // 손셈: 6000 − 0 · 6600 − 6000 · 14400 − 6600 · 전체 14400 / 5000 · 11000 − 5000 · 전체 11000
    expect(values.map((e) => [text(e), all(e, 50)[0] ?? ''])).toEqual([['6000', ''], ['600', ''], ['7800', ''], ['14400', ''], ['5000', '90.0'], ['6000', '90.0'], ['11000', '90.0']]);
    expect([counts.dims, counts.grids]).toEqual([7, 10]);
    // 값은 두 축의 한가운데. 이름(가운데 y −1225, 높이 300)의 아래 끝 −1375에서 0.5 m씩, 글자는 선 위
    const [a, , , whole, side] = values as [DxfObject, DxfObject, DxfObject, DxfObject, DxfObject];
    expect([at(a, 11, 21, 40), at(whole, 11, 21, 40)]).toEqual([[3000, -1715, 200], [7200, -2215, 200]]);
    // 왼쪽 치수는 이름의 왼쪽 끝 −1000 − 225 − 127.5에서 0.5 m. 글자는 선의 왼쪽
    expect(at(side, 11, 21, 40)).toEqual([-2012.5, 2500, 200]);
    const ls = lines(d, `IfcGrid${DIM_LAYER}`);
    for (const l of [[0, -1875, 14400, -1875], [0, -2375, 14400, -2375], [-1852.5, 0, -1852.5, 11000], [-2352.5, 0, -2352.5, 11000]]) expect(ls).toContainEqual(l);
    // 보조선: 양 끝 축은 전체 치수선까지, 가운데 축은 첫 치수선까지. 빗금은 치수선마다 축마다
    for (const l of [[0, -1475, 0, -2475], [6000, -1475, 6000, -1975], [14400, -1475, 14400, -2475], [5920, -1955, 6080, -1795]]) expect(ls).toContainEqual(l);
    expect(ls).toHaveLength(2 * 2 + 4 + 3 + (4 + 2) + (3 + 2));
    // 좁은 칸(600)의 글자는 줄여서 칸을 넘지 않는다
    expect(Number(one(values[1]!, 40)) * 3 * 0.85).toBeLessThan(600);
    // 치수는 제 도면층에만 있고 도면 범위에 든다
    const layer = d.tables.find((t) => t.name === 'LAYER')!.records.find((r) => one(r, 2) === 'IfcGrid-DIMS')!;
    expect([one(layer, 62), one(layer, 6)]).toEqual(['3', 'Continuous']);
    expect(Number(d.header.get('$EXTMIN')![1])).toBeLessThanOrEqual(-2475);
  });

  it('writes the values in the unit of the file, also for a grid turned off the drawing directions (39차)', () => {
    const axes = (turn: number, at = [0, 7.62, 15.24]): { id: number; axes: { tag: string; points: number[] }[] }[] => {
      const [c, s] = [Math.cos(turn), Math.sin(turn)];
      const p = (x: number, y: number): number[] => [x * c - y * s, x * s + y * c, 0];
      return [{ id: 1, axes: at.map((x, i) => ({ tag: String(i), points: [...p(x, 0), ...p(x, 5)] })) }];
    };
    const values = (turn: number, toMetre: number, at?: number[]): string[] | undefined => gridAxes(axes(turn, at), { shift: [1000, 2000, 0], toMetre }, coordDecimals(toMetre))[0]!.dims?.texts.map((t) => t.text);
    // 7.62 m = 25 ft = 300 in
    expect([values(0, 1), values(0, 0.3048), values(0, 0.0254), values(0, 0.001)]).toEqual([['7.62', '7.62', '15.24'], [`25'-0"`, `25'-0"`, `50'-0"`], ['300', '300', '600'], ['7620', '7620', '15240']]);
    // 8.4 m = 330.70866 in: 다섯 칸을 더하면 전체다(86차)
    expect(values(0, 0.0254, [0, 8.4, 16.8, 25.2, 33.6, 42])).toEqual(['330.7087', '330.7086', '330.7087', '330.7086', '330.7087', '1653.5433']);
    // 90도 돌리면 가로 축, 1도·-37도 돌리면 그 방향의 치수(38차까지는 없었다)
    for (const turn of [Math.PI / 2, Math.PI / 180, (-37 * Math.PI) / 180, 3]) expect(values(turn, 1)).toEqual(['7.62', '7.62', '15.24']);
  });

  /** 세로 축(x at — 이름 V0…), 가로 축(y at — 이름 H0…)을 turn(도)만큼 돌린 격자. 길이는 단위 m, 층 원점은 0 */
  const turned = (turn: number, xs: number[], ys: number[], more: { tag: string; points: number[][] }[] = []) => {
    const [c, s] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
    const flat = (list: number[][]): number[] => list.flatMap(([x, y]) => [x! * c - y! * s, x! * s + y! * c, 0]);
    const axes = [
      ...xs.map((x, i) => ({ tag: `V${i}`, points: flat([[x, -1], [x, 12]]) })),
      // 한 축은 거꾸로 적는다(적은 방향은 상관없다)
      ...ys.map((y, i) => ({ tag: `H${i}`, points: flat(i % 2 ? [[15, y], [-1, y]] : [[-1, y], [15, y]]) })),
      ...more.map((x) => ({ tag: x.tag, points: flat(x.points) })),
    ];
    return gridAxes([{ id: 1, axes }], { shift: [0, 0, 0], toMetre: 1 }, 5)[0]!;
  };

  it('turns the dimensions with a turned grid: the same drawing as the straight one, turned, with text read from below or the right', () => {
    const [xs, ys] = [[0, 6, 14], [0, 5]];
    const flat = turned(0, xs, ys);
    const near = (a: number[], b: number[]): void => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 6));
    for (const deg of [30, -44, 90, 134]) {
      const got = turned(deg, xs, ys);
      const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
      expect(got.dims!.texts.map((t) => t.text).sort()).toEqual(flat.dims!.texts.map((t) => t.text).sort());
      for (const t of got.dims!.texts) {
        // 글자는 치수선을 따라 눕고(그 격자의 방향), 거꾸로 읽히지 않는다
        const turn = t.turn ?? 0;
        expect(turn > -90 && turn <= 90, `${deg}: ${turn}`).toBe(true);
        const off = (((turn - deg) % 90) + 90) % 90;
        expect(Math.min(off, 90 - off)).toBeCloseTo(0, 9);
        // 격자를 되돌려 놓으면 축과 그 이름 바깥이다
        const [x, y] = [t.x * c + t.y * s, t.y * c - t.x * s];
        expect(x < -1 || x > 15 || y < -1 || y > 12, `${deg}: ${x}, ${y}`).toBe(true);
      }
      expect(got.dims!.lines).toHaveLength(flat.dims!.lines.length);
    }
    // 30도: 아래쪽 치수의 값 「6」은 바로 세운 도면의 자리(3, y)를 30도 돌린 곳(이름의 크기가 도는 방향에 따라 달라 축을 따르는 자리는 이름만큼 다르다)
    const got = turned(30, xs, ys).dims!.texts.find((t) => t.text === '6')!;
    const [c, s] = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)];
    near([got.x * c + got.y * s, got.turn!], [3, 30]);
  });

  it('keeps what a straight grid had: oblique axes among straight ones get their own dimensions only when parallel to each other and clearly turned', () => {
    const flat = turned(0, [0, 6, 14], [0, 5]).dims!;
    const slant = (tag: string, x: number, dx: number) => ({ tag, points: [[x, 0], [x + dx, 10]] });
    const extra = (more: { tag: string; points: number[][] }[]) => turned(0, [0, 6, 14], [0, 5], more).dims!;
    // 홀로 비스듬한 축, 나란하지 않은 둘, 거의 세로인 둘(1도 — 세로 축들의 치수와 겹친다)
    for (const more of [[slant('S', 1, 5)], [slant('S', 1, 5), slant('T', 4, 5.01)], [slant('S', 1, 0.17), slant('T', 4, 0.17)]]) expect(extra(more)).toEqual(flat);
    // 45도로 나란한 둘: 가로로 4 m 떨어진 사이는 4·sin 45°
    const both = extra([slant('S', 1, 10), slant('T', 5, 10)]);
    expect([both.texts.slice(0, -1), both.texts.at(-1)!.text, both.texts.at(-1)!.turn]).toEqual([flat.texts, '2.82843', -45]);
  });

  it('writes turned text with its angle and its lower left corner', async () => {
    // 돌리지 않은 격자의 도면은 위 시험들이 바이트 자리까지 본다. 여기서는 30도 돌려 놓은 격자(배치의 RefDirection)
    const out = row().map((l) => l.replace(',#21,$,(', ',#9890,$,('));
    out.push('#9890=IFCLOCALPLACEMENT($,#9891);', '#9891=IFCAXIS2PLACEMENT3D(#9892,$,#9893);', '#9892=IFCCARTESIANPOINT((0.,0.,0.));', '#9893=IFCDIRECTION((0.866025403784439,0.5,0.));');
    const { d, counts } = await plan(await scene(out));
    const values = labels(d, `IfcGrid${DIM_LAYER}`);
    expect([counts.dims, values.map(text).sort()]).toEqual([7, ['11000', '14400', '5000', '600', '6000', '6000', '7800']]);
    const e = values.find((x) => text(x) === '14400')!;
    expect(Number(one(e, 50))).toBeCloseTo(30, 6);
    const [x, y, cx, cy, height] = [10, 20, 11, 21, 40].map((c) => Number(one(e, c))) as [number, number, number, number, number];
    const [w, up] = [(cx - x) * Math.cos(Math.PI / 6) + (cy - y) * 0.5, (cy - y) * Math.cos(Math.PI / 6) - (cx - x) * 0.5];
    expect([w, up]).toEqual([expect.closeTo((5 * 0.85 * height) / 2, 1), expect.closeTo(height / 2, 1)]);
  });

  it('draws an axis whose end only touches the cutting plane, whichever way it is written and from whichever side it comes', () => {
    const cuts = (points: number[], axis: 0 | 1 = 1): number[] => gridCuts([{ id: 1, axes: [{ tag: 'A', points }] }], { z: 5, shift: [0, 0, 0], toMetre: 1, axis }, [0, 0, 1, 3]).flatMap((g) => g.lines.map((l) => Math.abs(l.points[0]!)));
    // y = 5에서 자른다. 위에서 닿는 축과 아래에서 닿는 축, 적은 방향 둘씩
    for (const p of [[2, 5, 0, 2, 9, 0], [2, 9, 0, 2, 5, 0], [2, 5, 0, 2, 1, 0], [2, 1, 0, 2, 5, 0]]) expect(cuts(p), p.join()).toEqual([2]);
    // 지나가는 축, 닿지 않는 축, 평면에 놓인 축은 전과 같다
    expect([cuts([2, 1, 0, 2, 9, 0]), cuts([2, 5.1, 0, 2, 9, 0]), cuts([2, 5, 0, 8, 5, 0])]).toEqual([[2], [], []]);
    // 꺾은 축의 꼭짓점이 닿으면 한 번만
    expect([cuts([1, 9, 0, 3, 5, 0, 5, 9, 0]), cuts([1, 1, 0, 3, 5, 0, 5, 9, 0])]).toEqual([[3], [3]]);
  });

  it('draws the axes a vertical section meets as vertical lines with the names above and below', async () => {
    // 같은 축을 3 m 위에 한 번 더 적은 격자(층마다 적은 파일)
    const again = `#9010=IFCGRID(${guid(9010)},$,'2층 격자',$,$,#9013,$,(#9140,#9141),(#9142,#9143),$,$);\n#9011=IFCCARTESIANPOINT((1000.,500.,3000.));\n#9012=IFCAXIS2PLACEMENT3D(#9011,$,$);\n#9013=IFCLOCALPLACEMENT($,#9012);`;
    const s = await scene([...gridLinesOf(guid), again]);
    // y 0.1 m: 1(x 1000)·2(4000)·이름 없는 축(10000)·원 R(10000 ± √(2000² − 100²) = 1997.5). 나란한 A·B와 y 500부터인 C는 만나지 않는다
    const xs = [1000, 4000, 8002.5, 11997.5, 10000];
    for (const flip of [1, -1]) {
      // 벽(높이 2800)을 지나는 도면 범위에서 1 m씩 밖으로. 뒤에서 보면 가로 부호가 바뀐다
      const { d, counts } = await draw(s, section(s, 1, 0.1, flip));
      const got = lines(d, 'IfcGrid-GRID');
      expect(got.map((l) => l[0]! * -flip).sort((a, b) => a - b)).toEqual([...xs].sort((a, b) => a - b));
      for (const l of got) expect([l[0], l[1], l[3]]).toEqual([l[2], -1000, 3800]);
      const names = labels(d, 'IfcGrid-IDEN').map((e) => [text(e), ...at(e, 11, 21)]);
      expect(names).toHaveLength(8);
      for (const [t, x] of [['1', 1000], ['2', 4000], ['R', 8002.5], ['R', 11997.5]] as const) for (const y of [-1225, 4025]) expect(names).toContainEqual([t, -flip * x, y]);
      expect([counts.grids, counts.dims, onLayers(d, `IfcGrid${DIM_LAYER}`)]).toEqual([5, undefined, []]);
      expect(sectionSavedText(counts)).toContain('· 방 글자 1개 · 격자 축선 5개 · 도면층');
    }
    // X 단면: 가로가 Y. A(500)·B(4500)와 C의 x 2.5 m 자리(1500)
    const wall = await scene([...gridLinesOf(guid)], []);
    expect(lines((await draw(wall, section(wall, 0, 2.5, -1))).d, 'IfcGrid-GRID').map((l) => l[0]! * -1).sort((a, b) => a - b)).toEqual([500, 1500, 4500]);
    // 나란한 축이 자른 평면에 놓이면 그 축은 없다
    expect(lines((await draw(wall, section(wall, 1, 0.1))).d, 'IfcGrid-GRID').map((l) => l[1])).toEqual([-1000, -1000, -1000, -1000, -1000]);
  });

  it('keeps the axes of a section box between its sides, and draws a level section like the plan, once per axis', async () => {
    const again = `#9010=IFCGRID(${guid(9010)},$,'2층 격자',$,$,#9102,$,(#9140,#9141),(#9142,#9143),$,$);`;
    const s = await scene([...gridLinesOf(guid), again]);
    const front = await draw(s, box(s, [3, -1, -1, 101, 0.1, 5], 2));
    expect(lines(front.d, 'IfcGrid-GRID').map((l) => -l[0]!)).toEqual([4000, 11997.5, 8002.5, 10000]);
    const level = await draw(s, section(s, 2, 1.2));
    const flat = await plan(s);
    const whole = (d: DxfRead): number[][] => lines(d, 'IfcGrid-GRID');
    // 층 평면은 받은 격자를 다 그리고(같은 축 넷이 한 번 더), 단면은 한 번만
    expect([whole(flat.d).length, whole(level.d)]).toEqual([9, whole(flat.d).slice(0, 5)]);
    expect([level.counts.dims, level.counts.grids]).toEqual([undefined, 7]);
    // 상자의 위 면: 상자 사각형 안의 토막만, 이름은 잘린 끝에
    const top = await draw(s, box(s, [3, -1, -1, 101, 1, 1.2], 4));
    expect(whole(top.d)).toEqual([[3000, 500, 5000, 500], [4000, -500, 4000, 1000], [10000, -1000, 10000, 1000]]);
    expect(labels(top.d, 'IfcGrid-IDEN').map((e) => [text(e), ...at(e, 11, 21)]).filter(([t]) => t === '2')).toEqual([['2', 4000, -725], ['2', 4000, 1225]]);
  });

  it('leaves out and counts the rooms a section box only grazes, and keeps the text of rooms that are small themselves', async () => {
    const shaft = { number: '7', name: '샤프트', ring: boxRing(108, 0, 0.3, 0.3) };
    const slit = { number: '8', name: '틈', ring: boxRing(109, 0, 0.003, 3) };
    const s = await scene([], [room, shaft, slit]);
    const names = async (job: DxfJob): Promise<[string[], number | undefined]> => {
      const { d, counts } = await draw(s, job);
      return [labels(d, 'IfcSpace-IDEN').map(text), counts.tight];
    };
    // 전체 단면: 0.3 m 샤프트는 줄여 넣고, 3 mm 틈에는 4 mm 글자도 들어가지 않는다
    expect(await names(section(s, 1, 0.1))).toEqual([['101', '거실', '7', '샤프트'], 1]);
    // 방(x 101~107 m)의 끝 1 cm만 든 상자, 1 m가 든 상자, 닿지 않는 상자
    expect(await names(box(s, [106.99, -1, -1, 107.5, 0.1, 5], 2))).toEqual([[], 1]);
    expect(await names(box(s, [106, -1, -1, 107.5, 0.1, 5], 2))).toEqual([['101', '거실'], undefined]);
    expect(await names(box(s, [107.2, -1, -1, 107.5, 0.1, 5], 2))).toEqual([[], undefined]);
    // 상자가 다 담은 샤프트는 잘리지 않았으므로 그대로
    expect(await names(box(s, [107.9, -1, -1, 108.5, 0.1, 5], 2))).toEqual([['7', '샤프트'], undefined]);
    expect(tightText(2)).toBe('방 2개는 글자가 들어갈 자리가 없어 번호·이름을 넣지 않았습니다.');
  });
});

describe('「층 평면 DXF로 저장」 in the document menu', () => {
  it('draws the grid of the nearest storey in every storey plan, and not one the user hid (37차)', async () => {
    const guid = (n: number): string => `'2${String(n).padStart(21, '0')}'`;
    const house = readFileSync(SAMPLE, 'latin1');
    const at = house.lastIndexOf('ENDSEC;');
    // 층에 들지 않은 격자는 모든 층에, 1층에 든 격자는 1층과(2층에 제 격자가 없으므로) 2층에
    const one1F = `#9200=IFCRELCONTAINEDINSPATIALSTRUCTURE(${guid(9200)},$,$,$,(#9000,#9001),#50);\n`;
    const { app, root } = await sampleApp(new Uint8Array(Buffer.from(`${house.slice(0, at)}${gridLinesOf(guid).join('\n').replace(/'격자'|'둥근 격자'/g, "'G'")}\n${one1F}${house.slice(at)}`, 'latin1')));
    expect(root.querySelectorAll('.grid-tags .grid-tag')).toHaveLength(11);
    const lines = async (): Promise<string | undefined> => (await app.savePlanDxf(), /격자 축선 (\d+)개/.exec(toasts(root).at(-1)!)?.[1]);
    storeyChip(root, '1F', '평면').click();
    expect(await lines()).toBe('7');
    storeyChip(root, '2F', '평면').click();
    expect(await lines()).toBe('7');
    app.select([9000]);
    app.hideSelected();
    expect(await lines()).toBe('2');
    const grids = [...root.querySelectorAll('ul.plist[aria-label="클래스"] .plist-row')].find((r) => r.textContent!.includes('IfcGrid'))!;
    grids.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
    expect(await lines()).toBeUndefined();
    app.closeToStart();
    expect(root.querySelectorAll('.grid-tag')).toHaveLength(0);
  });

  it('is usable only while a storey plan is on and saves <name>-<storey>-plan.dxf of the cut storey', async () => {
    const { app, root, fake } = await sampleApp();
    expect(app.snapshot().products).toBeGreaterThan(20);
    // 층 평면이 꺼져 있으면 누를 수 없다(곁 안내는 켜는 길)
    let item = dxfItem(root);
    expect(item.disabled).toBe(true);
    expect(item.title).toBe(PLAN_DXF_HINT);
    closeMenu();
    storeyChip(root, '1F', '평면').click();
    expect(fake.planes).toEqual([{ normal: [0, 0, 1], offset: 1.2, id: 'plan' }]);
    item = dxfItem(root);
    expect(item.disabled).toBe(false);
    item.click();
    await until(() => saved.length);
    expect(saved.map((s) => s.name)).toEqual(['opencad-sample-house-1F-plan.dxf']);
    expect(saved[0]!.blob.type).toBe('image/vnd.dxf');
    const d = readDxf(new TextDecoder().decode(await readBytes(saved[0]!.blob)));
    expect(onLayers(d, '')).toHaveLength(18);
    expect(vi.mocked(trackExport).mock.calls).toEqual([['dxf']]);
    expect(toasts(root)).toContain('층 평면 DXF를 저장했습니다(단면선 18개 · 해치 18개 · 너머 선 13개 · 문 열림 1개 · 계단 오름 0개 · 위쪽 파선 0개 · 방 글자 1개 · 도면층 10개).');
    // 방 글자(36차): 실 클래스가 숨어 있어도 넣고, 그 방을 따로 숨기면 뺀다
    expect(d.entities.filter((e) => e.type === 'TEXT').map((e) => [one(e, 8), one(e, 1)]).slice(0, 2)).toEqual([['IfcSpace-IDEN', '101'], ['IfcSpace-IDEN', 'Living room']]);
    app.select([311]);
    app.hideSelected();
    await app.savePlanDxf();
    expect(toasts(root).at(-1)).toContain('방 글자 0개');
    // 층 평면을 끄면 다시 누를 수 없다
    storeyChip(root, '1F', '평면').click();
    expect(dxfItem(root).disabled).toBe(true);
  });

  it('saves the plan and the level section turned to the direction chosen under 「돌리기」, with the angle in the name (69차)', async () => {
    const { app, root } = await sampleApp();
    const turnBy = (deg: string): void => {
      root.querySelector<HTMLButtonElement>('.section-bar button')!.click();
      const dlg = document.querySelector<HTMLDialogElement>('dialog.turn-dlg')!;
      const input = dlg.querySelector<HTMLInputElement>('input[type=text]')!;
      input.value = deg;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      [...dlg.querySelectorAll('button')].find((b) => b.textContent === '적용')!.click();
    };
    const last = async (): Promise<string> => new TextDecoder().decode(await readBytes(saved.at(-1)!.blob));
    storeyChip(root, '1F', '평면').click();
    await app.savePlanDxf();
    const before = await last();
    turnBy('30');
    await app.savePlanDxf();
    // 돌리지 않은 도면의 문의 네 귀를 30° 돌린 두 축으로 손셈한 것
    const [c, s] = [Math.sqrt(3) / 2, 0.5];
    const door = (text: string): [number, number][] => points(readDxf(text).entities.find((e) => e.type === 'LWPOLYLINE' && one(e, 8) === 'IfcDoor')!);
    const turned = door(await last());
    const want = door(before).map(([x, y]) => [x * c + y * s, y * c - x * s]);
    expect(want).toHaveLength(4);
    expect(want.filter((p) => !turned.some((q) => Math.hypot(q[0] - p[0]!, q[1] - p[1]!) < 0.02))).toEqual([]);
    // 글자는 바로 선다
    expect(readDxf(await last()).entities.filter((e) => e.type === 'TEXT').flatMap((e) => all(e, 50))).toEqual([]);
    sectionMenu(root, '단면 Z(수평)');
    await app.saveSectionDxf();
    storeyChip(root, '2F', '평면').click();
    await app.savePlanDxf();
    storeyChip(root, '1F', '평면').click();
    turnBy('0');
    await app.savePlanDxf();
    expect(saved.map((x) => x.name.replace('opencad-sample-house-', ''))).toEqual(['1F-plan.dxf', '1F-plan-30deg.dxf', 'section-Z-3000-30deg.dxf', '2F-plan-30deg.dxf', '1F-plan.dxf']);
    expect(await last()).toBe(before);
  });

  it('adds the roof that a roof storey holds to the 2F plan, but not when the user hid it or shows only the picked elements (21차)', async () => {
    const { app, root } = await sampleApp(roofStoreyHouse());
    const ROOF = 577;
    const dashed = async (): Promise<string | undefined> => {
      const n = saved.length;
      await app.savePlanDxf();
      expect(saved).toHaveLength(n + 1);
      return /위쪽 파선 (\d+)개/.exec(toasts(root).at(-1)!)?.[1];
    };
    storeyChip(root, '2F', '평면').click();
    expect(await dashed()).toBe('1');
    // X-ray로 다른 층을 옅게 보아도 같다
    app.setXray(true);
    expect(await dashed()).toBe('1');
    app.setXray(false);
    // 「고른 것만 보기」로 격리를 바꾸면 고른 것만 그린다
    app.select([329]); // 2층 벽
    app.isolateSelected();
    expect(await dashed()).toBe('0');
    // 손으로 숨긴 지붕은 층 평면을 다시 켜도 그리지 않는다
    app.showAll();
    app.select([ROOF]);
    app.hideSelected();
    storeyChip(root, '2F', '평면').click();
    expect(await dashed()).toBe('0');
    // 숨김을 풀고 슬래브 클래스를 끈 때
    app.showAll();
    storeyChip(root, '2F', '평면').click();
    expect(await dashed()).toBe('1');
    const slabs = [...root.querySelectorAll('ul.plist[aria-label="클래스"] .plist-row')].find((r) => r.textContent!.includes('IfcSlab'))!;
    slabs.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
    expect(await dashed()).toBe('0');
  });

  it('tells why and saves nothing when nothing is visible at the cut height or below', async () => {
    const { app, root } = await sampleApp();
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

  it('tells that a long drawing is being made, ignores another save meanwhile and drops the drawing when the document is closed (19차)', async () => {
    const { app, root } = await sampleApp();
    storeyChip(root, '1F', '평면').click();
    // 오래 걸리는 꼴: 잴 때마다 1초가 지난 시계(쉴 자리마다 차례를 넘김)와 바로 울리는 1초 알림
    let ms = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (ms += 1000));
    const real = globalThis.setTimeout;
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((f: () => void, wait?: number) => real(f, wait === 1000 ? 0 : wait)) as unknown as typeof setTimeout);
    const twice = [app.savePlanDxf(), app.savePlanDxf()];
    await until(() => toasts(root).includes(DXF_WORKING));
    expect(toasts(root)).toContain(DXF_WORKING);
    await Promise.all(twice);
    expect(saved.map((s) => s.name)).toEqual(['opencad-sample-house-1F-plan.dxf']);
    expect(toasts(root)).not.toContain(DXF_WORKING);
    const third = app.savePlanDxf();
    for (let i = 0; i < 5; i++) await tick();
    app.closeToStart();
    await third;
    expect(saved).toHaveLength(1);
  });
});

describe('「단면 DXF로 저장」 in the document menu (18차)', () => {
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
    await until(() => saved.length);
    expect(saved.map((s) => s.name)).toEqual(['opencad-sample-house-section-X-9000.dxf']);
    expect(saved[0]!.blob.type).toBe('image/vnd.dxf');
    // 남북 벽 두 층(개구부 사이) 넷 · 슬래브 둘 · 지붕
    const d = readDxf(new TextDecoder().decode(await readBytes(saved[0]!.blob)));
    expect(onLayers(d, '').map((e) => one(e, 8)).sort()).toEqual(['IfcSlab', 'IfcSlab', 'IfcSlab', 'IfcWall', 'IfcWall', 'IfcWall', 'IfcWall']);
    expect(vi.mocked(trackExport).mock.calls).toEqual([['dxf']]);
    // 너머(−X 쪽): 서쪽 벽의 창 구멍 둘(층마다)
    expect(toasts(root)).toContain('단면 DXF를 저장했습니다(단면선 7개 · 해치 7개 · 너머 선 2개 · 방 글자 2개 · 도면층 6개).');
    // 층 평면 보기는 단면 DXF가 아니다
    storeyChip(root, '1F', '평면').click();
    expect(dxfItem(root, '단면 DXF로 저장').disabled).toBe(true);
    closeMenu();
    // 단면을 끄면 다시 누를 수 없다
    sectionMenu(root, '단면 Y');
    sectionMenu(root, '단면 끄기');
    expect(dxfItem(root, '단면 DXF로 저장').disabled).toBe(true);
  });

  it('asks which face of the section box to cut, saves the view from a face that crosses nothing and the face cut inside the box, and tells how to fit a box that holds nothing', async () => {
    const { root, fake } = await sampleApp();
    sectionMenu(root, '섹션 박스(고른 것 둘레)');
    expect(fake.planes.map((p) => p.id)).toEqual([...BOX_IDS]);
    const pickFace = async (label: string): Promise<void> => {
      dxfItem(root, '단면 DXF로 저장').click();
      const faces = (): Element | null => document.querySelector(`.menu[aria-label="${BOX_FACE_MENU}"]`);
      await until(faces);
      const menu = faces();
      expect([...menu!.querySelectorAll('.menu-label')].map((l) => l.textContent)).toEqual(BOX_FACES.map(([, l]) => l));
      [...menu!.querySelectorAll<HTMLButtonElement>('.menu-item')].find((b) => b.textContent === label)!.click();
    };
    // 처음 만든 상자는 형상 둘레에 여유가 있어 윗면이 형상을 지나지 않는다: 19차부터 그 면에서 본 도면(위에서 본 지붕 둘레)을 저장한다
    await pickFace('Z 최대 면(위)');
    await until(() => saved.length);
    const roof = readDxf(new TextDecoder().decode(await readBytes(saved.splice(0)[0]!.blob)));
    expect(roof.entities.map((e) => [one(e, 8), points(e).length, area(points(e))])).toEqual([['IfcSlab-MBND', 4, 10600 * 6600]]);
    expect(toasts(root)).toContain('단면 DXF를 저장했습니다(단면선 0개 · 해치 0개 · 너머 선 1개 · 도면층 1개).');
    // 상자를 형상 밖(위)으로 옮기면 그릴 것이 없다
    fake.setSectionPosition(20, { world: true, index: 4 });
    fake.setSectionPosition(15, { world: true, index: 5 });
    await pickFace('Z 최대 면(위)');
    await until(() => toasts(root).includes(BOX_DXF_EMPTY));
    expect(toasts(root)).toContain(BOX_DXF_EMPTY);
    expect(saved).toEqual([]);
    fake.setSectionPosition(-1, { world: true, index: 5 });
    // 윗면을 5500 mm로 옮기면(손잡이·범위 입력과 같은 코어 부름) 2층 창 위의 벽 넷을 자른다(상자가 집 전체를 덮음)
    fake.setSectionPosition(5.5, { world: true, index: 4 });
    await pickFace('Z 최대 면(위)');
    await until(() => saved.length);
    expect(saved.map((s) => s.name)).toEqual(['opencad-sample-house-box-Zmax-5500.dxf']);
    const d = readDxf(new TextDecoder().decode(await readBytes(saved[0]!.blob)));
    expect(onLayers(d, '').map((e) => [one(e, 8), one(e, 70), one(e, 38)])).toEqual(Array(4).fill(['IfcWall', '1', '5500.0']));
    // 창 위(5100 mm)를 자르므로 아래로 보이는 것이 없다: 창·문턱은 벽 단면이, 벽 밑 슬래브의 변도 벽 단면이 가린다
    expect(toasts(root)).toContain('단면 DXF를 저장했습니다(단면선 4개 · 해치 4개 · 너머 선 0개 · 방 글자 1개 · 도면층 3개).');
    expect(vi.mocked(trackExport).mock.calls).toEqual([['dxf'], ['dxf']]);
  });
});

describe('「DXF에 켜 나눠 그리기」 in the document menu (71차)', () => {
  const mat: Mat = { layers: [['벽돌', 90], ['단열재', 60], ['콘크리트', 150]], use: [2, 1, 0] };
  const wall = (g: number, more: Partial<El> = {}): El => ({ g, items: [{ box: [4000, 300, 3000] }], line: [[0, 0], [4000, 0]], mat, at: [0, g * 1000, 0], ...more });
  const text = async (): Promise<string> => new TextDecoder().decode(await readBytes(saved.at(-1)!.blob));
  const names = (t: string): string[] => readDxf(t).tables.find((x) => x.name === 'LAYER')!.records.map((r) => one(r, 2));

  it('is a check item that stays off until ticked, keeps the menu open, and draws the layers of the visible walls only', async () => {
    // 셋째 벽은 어느 쪽부터 쌓은 켜인지 적혀 있지 않다
    const { app, root } = await sampleApp(new TextEncoder().encode(solidIfc([wall(1), wall(2), wall(3, { mat: { layers: [['벽돌', 100], ['콘크리트', 200]] } })])));
    storeyChip(root, '1층', '평면').click();
    dxfItem(root).click();
    await until(() => saved.length === 1);
    const plain = await text();
    expect(names(plain)).toEqual(['0', 'IfcWall', 'IfcWall-PATT']);
    expect(toasts(root).join()).not.toContain('켜');

    const item = dxfItem(root, 'DXF에 켜 나눠 그리기');
    expect([item.getAttribute('role'), item.getAttribute('aria-checked'), item.title]).toEqual(['menuitemcheckbox', 'false', LAYERS_HINT]);
    // 낮은 화면에서도 마지막 항목까지 굴려 볼 수 있게 메뉴의 높이는 남은 화면을 넘지 않는다
    expect(item.closest<HTMLElement>('.menu')!.style.maxHeight).toBe(`${window.innerHeight - 8}px`);
    // 켜고 끄는 항목은 메뉴를 열었을 때의 초점을 가져가지 않고, 눌러도 메뉴가 그대로다
    expect(document.activeElement).not.toBe(item);
    item.click();
    expect([item.isConnected, item.getAttribute('aria-checked'), item.querySelector('.check')!.textContent]).toEqual([true, 'true', '✓']);
    [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === '층 평면 DXF로 저장')!.click();
    await until(() => saved.length === 2);
    const parted = readDxf(await text());
    expect(names(await text())).toEqual(['0', 'IfcWall', 'IfcWall-LAYR', 'IfcWall-PATT', ...['단열재', '벽돌', '콘크리트'].map((n) => `IfcWall-PATT-${dxfText(n)}`)]);
    expect(onLayers(parted, '-LAYR')).toHaveLength(4);
    expect(onLayers(parted, '').filter((e) => e.type !== 'HATCH')).toHaveLength(3);
    await until(() => toasts(root).some((t) => t.includes('켜를 나눠')));
    expect(toasts(root).at(-1)).toBe('요소 2개의 켜를 나눠 그렸습니다. 1개는 켜의 자리를 알 수 없어 한 덩어리로 그렸습니다. 까닭은 요소를 고르면 속성에 나옵니다.');

    // 다시 메뉴를 열면 켠 채이고, 끄면 처음과 바이트까지 같다
    const again = dxfItem(root, 'DXF에 켜 나눠 그리기');
    expect(again.getAttribute('aria-checked')).toBe('true');
    again.click();
    await app.savePlanDxf();
    expect(await text()).toBe(plain);
    again.click();
    closeMenu();

    // 숨긴 벽은 도면에도 수에도 없다
    const [first] = await app.client.byGuid(['1'.padStart(22, '0')]);
    app.select([first!]);
    app.hideSelected();
    await app.savePlanDxf();
    expect(onLayers(readDxf(await text()), '-LAYR')).toHaveLength(2);
    expect(toasts(root).at(-1)).toContain('요소 1개의 켜를');
  });

  it('drops the drawing when the document is closed while the layers are being measured', async () => {
    const { app, root } = await sampleApp(new TextEncoder().encode(solidIfc([wall(1)])));
    storeyChip(root, '1층', '평면').click();
    dxfItem(root, 'DXF에 켜 나눠 그리기').click();
    closeMenu();
    const { client } = app;
    const ask = client.layers.bind(client);
    const gone = vi.spyOn(client, 'layers').mockImplementation(async (ids, watch) => {
      const list = await ask(ids, watch);
      app.closeToStart();
      return list;
    });
    await app.savePlanDxf();
    expect(gone).toHaveBeenCalledTimes(1);
    expect(saved).toEqual([]);
    expect(toasts(root).filter((t) => t.includes('DXF'))).toEqual([]);
  });
});

describe('「DXF에 치수 넣기」 in the document menu (72차)', () => {
  const mat: Mat = { layers: [['벽돌', 90], ['콘크리트', 110]], use: [2, 1, 0] };
  const wall = (g: number, x: number, y: number, long: number, turn = 0, more: Partial<El> = {}): El => ({ g, items: [{ box: [long, 200, 3000] }], line: [[0, 0], [long, 0]], mat, at: [x, y, 0], turn, ...more });
  // 8 × 6 m 집(창 하나)과 떨어져 선 담
  const house = [wall(1, 0, 0, 8000, 0, { cuts: [[[1500, 400, 1500], [1000, -100, 900]]] }), wall(2, 0, 5800, 8000), wall(3, 200, 200, 5600, 90), wall(4, 8000, 200, 5600, 90), wall(5, 0, -4000, 3000)];
  const text = async (): Promise<string> => new TextDecoder().decode(await readBytes(saved.at(-1)!.blob));
  const values = (t: string): string[] => onLayers(readDxf(t), 'IfcWall-DIMS').filter((e) => e.type === 'TEXT').map((e) => one(e, 1)).sort((a, b) => Number(a) - Number(b));

  it('is a check item that stays off until ticked, dimensions the visible outer walls of the storey plan only, and tells what it left out', async () => {
    const { app, root } = await sampleApp(new TextEncoder().encode(solidIfc(house)));
    storeyChip(root, '1층', '평면').click();
    await app.savePlanDxf();
    const plain = await text();
    expect([values(plain), plain.includes('-DIMS'), toasts(root).join().includes('치수')]).toEqual([[], false, false]);

    const item = dxfItem(root, 'DXF에 치수 넣기');
    expect([item.getAttribute('role'), item.getAttribute('aria-checked'), item.title]).toEqual(['menuitemcheckbox', 'false', DIMS_HINT]);
    item.click();
    expect([item.isConnected, item.getAttribute('aria-checked')]).toEqual([true, 'true']);
    closeMenu();
    await app.savePlanDxf();
    const sized = await text();
    expect(values(sized)).toEqual(['1000', '1500', '5500', '6000', '6000', '8000', '8000']);
    expect(toasts(root).slice(-2)).toEqual(['건물의 바깥 4쪽에 벽 치수 7개를 넣었습니다.', '벽 1개는 건물을 두르지 않아 어느 쪽이 바깥인지 알 수 없습니다. 이 벽에는 치수를 넣지 않았습니다.']);
    // 치수 말고는 그대로다(핸들과 도면 범위는 치수까지 세어 다시 매긴다)
    const rest = (t: string): string[] => readDxf(t).entities.filter((e) => !one(e, 8).endsWith('-DIMS')).map((e) => e.codes.filter(([c]) => c !== 5 && c !== 330).join());
    expect(rest(sized)).toEqual(rest(plain));

    // 켜를 나눠 그려도 치수는 벽 전체에서 잰다
    dxfItem(root, 'DXF에 켜 나눠 그리기').click();
    closeMenu();
    await app.savePlanDxf();
    expect([values(await text()), onLayers(readDxf(await text()), '-LAYR').length > 0]).toEqual([values(sized), true]);
    dxfItem(root, 'DXF에 켜 나눠 그리기').click();
    closeMenu();

    // 끄면 처음과 바이트까지 같다
    const again = dxfItem(root, 'DXF에 치수 넣기');
    again.click();
    await app.savePlanDxf();
    expect(await text()).toBe(plain);
    again.click();
    closeMenu();
    // 북쪽 벽을 숨기면 건물을 두르는 벽이 없다
    const [north] = await app.client.byGuid(['2'.padStart(22, '0')]);
    app.select([north!]);
    app.hideSelected();
    await app.savePlanDxf();
    expect([values(await text()), toasts(root).at(-1)!.slice(0, 5)]).toEqual([[], '벽 4개는']);
  });

  it('writes the storey heights beside an upright section, and only there', async () => {
    const { root, fake } = await sampleApp();
    fake.mid[0] = 9;
    sectionMenu(root, '단면 X');
    const save = async (): Promise<string> => {
      const n = saved.length;
      dxfItem(root, '단면 DXF로 저장').click();
      await until(() => saved.length > n);
      return text();
    };
    const plain = await save();
    expect(plain.includes('IfcBuildingStorey')).toBe(false);
    dxfItem(root, 'DXF에 치수 넣기').click();
    closeMenu();
    const sized = readDxf(await save());
    const words = (tail: string): string[] => onLayers(sized, `IfcBuildingStorey-${tail}`).filter((e) => e.type === 'TEXT').map((e) => one(e, 1)).sort();
    // 지붕층이 없는 파일이다: 지붕 바닥판의 윗면(6200)까지 잇는다(76차)
    const [roof] = words('IDEN').splice(2);
    expect([words('IDEN').slice(0, 2), roof!.replace(/\\U\+([0-9A-F]{4})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16))), words('DIMS')]).toEqual([['1F \\U+00B10', '2F +3000'], '지붕 바닥판 윗면 +6200', ['3000', '3200', '6200']]);
    await until(() => toasts(root).at(-1)!.startsWith('지붕층'));
    expect(toasts(root).slice(-2)).toEqual(['단면의 바깥에 층 높이 2개와 층 사이의 치수 3개를 넣었습니다.', '지붕층의 높이가 없어, 자른 지붕 바닥판의 윗면 높이를 함께 적었습니다.']);
    // 수평 단면에는 없다
    fake.mid[2] = 1.2;
    sectionMenu(root, '단면 Z(수평)');
    const level = await save();
    expect(level.includes('IfcBuildingStorey')).toBe(false);
    await until(() => toasts(root).at(-1)!.startsWith('층 높이는'));
    expect(toasts(root).at(-1)).toBe('층 높이는 세로로 자른 단면에만 넣습니다.');
    // 끄면 처음과 바이트까지 같다
    dxfItem(root, 'DXF에 치수 넣기').click();
    closeMenu();
    sectionMenu(root, '단면 X');
    expect(await save()).toBe(plain);
  });
});
