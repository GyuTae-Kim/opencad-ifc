/**
 * 층 평면 DXF 쓰기(17차, 순수 — DOM 없음): 층 평면 단면선(plancut.ts PlanCut)을 AutoCAD 2000 판(R2000, $ACADVER AC1015) ASCII DXF 글 하나로.
 * 앱은 「층 평면 DXF로 저장」을 누를 때 이 모듈(자르기 plancut.ts와 앱 장면에서 DXF 글까지 잇는 storeyPlanDxf, 알림 글 포함)을 나눠 받는다 — 첫 화면 JS 밖.
 *
 * 짜임 — R13 이상(AC1015) 파일이라 AutoCAD가 쓰는 꼴의 필수 객체를 모두 둔다(17차 리드 검토: 「Writing a DXF File」의 「빼도 된다」는 R12 무렵 꼴에
 * 기대는 글이라 R2000 머리를 단 파일에는 믿지 않는다 — BLOCK_RECORD 표·*Model_Space/*Paper_Space 블록·OBJECTS 루트 사전·도형 주인이 없으면 열기를 거부할 수 있음):
 * - HEADER: $ACADVER AC1015 · $DWGCODEPAGE · $EXTMIN/$EXTMAX · $INSUNITS · $MEASUREMENT · $HANDSEED(쓴 핸들 최댓값 + 1).
 * - TABLES: VPORT(*ACTIVE — 도면 범위 가운데를 봄) · LTYPE(ByBlock·ByLayer·Continuous) · LAYER(0 + 클래스별) · STYLE(Standard) · VIEW·UCS(빈 표) ·
 *   APPID(ACAD) · DIMSTYLE(Standard) · BLOCK_RECORD(*Model_Space·*Paper_Space). 표 머리는 0 TABLE · 2 이름 · 5 핸들 · 330 0 · 100 AcDbSymbolTable · 70 항목 수,
 *   항목은 5 핸들(DIMSTYLE만 105) · 330 그 표의 핸들 · 100 AcDbSymbolTableRecord · 100 하위 표지 · 2 이름 · 70 플래그.
 * - BLOCKS: *Model_Space·*Paper_Space마다 BLOCK·ENDBLK(330 그 BLOCK_RECORD · 100 AcDbEntity · 8 0 · 100 AcDbBlockBegin/AcDbBlockEnd, 도면 공간은 67 1).
 * - ENTITIES: 도형마다 5 핸들 · 330 *Model_Space BLOCK_RECORD · 100 AcDbEntity · 8 도면층 · 100 AcDbPolyline/AcDbLine.
 * - OBJECTS: 루트 DICTIONARY(330 0) 안에 빈 ACAD_GROUP 사전 하나(3 이름 · 350 그 사전 핸들, 그 사전의 330은 루트).
 * 근거는 Autodesk 「DXF Reference」(AutoCAD DXF 도움말)만 — 읽은 쪽: 「Writing a DXF File」(LTYPE 표는 LAYER 표보다 앞, 끝은 EOF),
 * 「HEADER Section Group Codes」($ACADVER AC1015 = AutoCAD 2000, $HANDSEED = 다음에 쓸 핸들, $INSUNITS 0 단위 없음 · 1 in · 2 ft · 4 mm · 5 cm · 6 m ·
 * 7 km · 10 yd · 14 dm …, $MEASUREMENT 0 영국식 · 1 미터법), 「About Symbol Table Group Codes」(표 머리 0/2/5/100 AcDbSymbolTable/70, LTYPE 표는 늘 LAYER 표보다 앞,
 * 표 끝 ENDTAB, DIMSTYLE 핸들은 5가 아니라 105). 핸들은 겹치지 않는 16진수(1부터 차례로).
 * 이어진 단면선(점 셋 이상이거나 닫힘)은 LWPOLYLINE(90 점 수 · 70 닫힘 1 · 38 높이 · 10/20 점), 선분 하나는 LINE(10/20/30 · 11/21/31).
 * 글은 ASCII만(도면층 이름은 IFC 클래스 이름 — 그 밖 글자는 _) · 줄 끝 CRLF · 그룹 코드는 AutoCAD가 쓰는 꼴처럼 세 칸 오른쪽 맞춤.
 * 좌표는 모형 좌표(원점 이동 shift를 되돌린 파일 좌표)·모형 길이 단위이고, 소수 자리는 10 µm까지(mm 2자리, m 5자리 — 장면 그물이 float32라 그 아래는 잡음).
 */
import type { ExpressId } from '../contracts';
import { fmtCount } from './format';
import { cutPlan, planElements, type CutOptions, type PlanCut, type SceneMesh } from './plancut';

/** 절단 높이에서 잘린 형상이 없을 때(빈 도면을 저장하지 않는다) */
export const PLAN_DXF_EMPTY = '이 층의 절단 높이(바닥 + 1.2 m)에서 잘린 형상이 없어 DXF를 만들지 않았습니다.';
/** 형상을 아직 만드는 중일 때(받은 데까지만 자르지 않는다) */
export const PLAN_DXF_LOADING = '형상을 다 만든 뒤에 DXF로 저장할 수 있습니다.';
/** 저장한 뒤 알림(단면선 = LWPOLYLINE·LINE 도형 수) */
export const planSavedText = (lines: number, layers: number): string => `층 평면 DXF를 저장했습니다(단면선 ${fmtCount(lines)}개 · 도면층 ${fmtCount(layers)}개).`;

/** 모형 길이 단위(m 배율) → $INSUNITS 값(모르는 배율은 0 = 단위 없음) */
export function insUnits(toMetre: number): number {
  const table: [number, number][] = [
    [0.001, 4],
    [0.01, 5],
    [0.1, 14],
    [1, 6],
    [1000, 7],
    [0.0254, 1],
    [0.3048, 2],
    [0.9144, 10],
    [1609.344, 3],
    [1e-6, 13],
  ];
  for (const [k, code] of table) if (Math.abs(toMetre - k) <= k * 1e-6) return code;
  return 0;
}

/** 영국식 단위(in·ft·yd·mi)면 $MEASUREMENT 0, 아니면 1(미터법) */
function measurement(code: number): number {
  return code === 1 || code === 2 || code === 3 || code === 10 ? 0 : 1;
}

/** 좌표 소수 자리: 모형 단위로 10 µm까지(mm 2 · cm 3 · m 5 · in 4 · ft 5) */
export function coordDecimals(toMetre: number): number {
  const k = toMetre > 0 && Number.isFinite(toMetre) ? toMetre : 1;
  return Math.min(10, Math.max(0, Math.ceil(Math.log10(k / 1e-5) - 1e-9)));
}

/** 실수 값 글(지수 꼴 없이, 끝 0은 지우되 소수점 한 자리는 둠 — 「1200.0」, 반올림해 0이면 「0.0」) */
export function dxfReal(v: number, dec: number): string {
  const s = (Math.abs(v) < 0.5 * 10 ** -dec ? 0 : v).toFixed(dec);
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '.0') : `${s}.0`;
}

/** 도면층 이름: ASCII 글자·숫자·_·- 밖은 _(빈 이름은 「0」 도면층 — 호출하는 쪽이 정함) */
export function layerName(s: string): string {
  return s.replace(/[^A-Za-z0-9_-]/g, '_');
}

/** 흔한 건축 클래스의 도면층 색(AutoCAD 색 번호). 나머지는 LAYER_COLORS를 차례로 */
const CLASS_COLORS: Record<string, number> = {
  IfcWall: 7,
  IfcWallStandardCase: 7,
  IfcColumn: 1,
  IfcStair: 2,
  IfcStairFlight: 2,
  IfcDoor: 3,
  IfcWindow: 4,
  IfcCurtainWall: 4,
  IfcBeam: 6,
  IfcSlab: 8,
};
const LAYER_COLORS = [5, 30, 40, 140, 200, 210, 9, 6, 2];

/**
 * 층 평면 단면선 → DXF 글. toMetre: 모형 길이 단위의 m 배율($INSUNITS·$MEASUREMENT와 소수 자리).
 * 도면층은 「0」과 단면선이 있는 클래스(이름 차례), 도형은 요소 차례(같은 요소의 선은 이은 차례). 절 차례는 HEADER · TABLES · BLOCKS · ENTITIES · OBJECTS · EOF
 */
export function planDxf(cut: PlanCut, toMetre: number): string {
  const dec = coordDecimals(toMetre);
  const r = (v: number): string => dxfReal(v, dec);
  const body: string[] = [];
  const put = (code: number, value: string | number): void => void body.push(String(code).padStart(3), String(value));
  let next = 1;
  const handle = (): string => (next++).toString(16).toUpperCase();
  /** 표 머리(5 핸들 · 330 0 · 100 AcDbSymbolTable · 70 항목 수) — 표 핸들을 돌려준다 */
  const table = (name: string, count: number): string => {
    const h = handle();
    put(0, 'TABLE');
    put(2, name);
    put(5, h);
    put(330, 0);
    put(100, 'AcDbSymbolTable');
    put(70, count);
    return h;
  };
  /** 표 항목 머리(핸들 — DIMSTYLE만 105 · 330 그 표 · 100 AcDbSymbolTableRecord · 100 하위 표지 · 2 이름 · 70 0) — 항목 핸들을 돌려준다 */
  const record = (type: string, owner: string, marker: string, name: string, code = 5): string => {
    const h = handle();
    put(0, type);
    put(code, h);
    put(330, owner);
    put(100, 'AcDbSymbolTableRecord');
    put(100, marker);
    put(2, name);
    put(70, 0);
    return h;
  };

  const layers = [...new Set(cut.elements.map((e) => layerName(e.layer) || '0'))].filter((n) => n !== '0').sort();
  const b = cut.bounds ?? [0, 0, 0, 0];
  const z = r(cut.z);
  put(0, 'SECTION');
  put(2, 'TABLES');
  // 뷰포트: 처음 열 때 도면 범위 가운데를 범위보다 조금 크게 본다(41 = 화면 가로세로 비)
  let t = table('VPORT', 1);
  record('VPORT', t, 'AcDbViewportTableRecord', '*ACTIVE');
  const aspect = 1.5;
  const span = Math.max(b[3] - b[1], (b[2] - b[0]) / aspect);
  put(10, '0.0');
  put(20, '0.0');
  put(11, '1.0');
  put(21, '1.0');
  put(12, r((b[0] + b[2]) / 2));
  put(22, r((b[1] + b[3]) / 2));
  put(40, r(span > 0 ? span * 1.1 : 1));
  put(41, dxfReal(aspect, 1));
  put(0, 'ENDTAB');
  // 선 종류(도면층 표보다 앞): ByBlock · ByLayer · 실선
  t = table('LTYPE', 3);
  for (const [name, text] of [['ByBlock', ''], ['ByLayer', ''], ['Continuous', 'Solid line']] as const) {
    record('LTYPE', t, 'AcDbLinetypeTableRecord', name);
    put(3, text);
    put(72, 65);
    put(73, 0);
    put(40, '0.0');
  }
  put(0, 'ENDTAB');
  // 도면층: 「0」과 클래스별
  t = table('LAYER', layers.length + 1);
  let spare = 0;
  for (const name of ['0', ...layers]) {
    record('LAYER', t, 'AcDbLayerTableRecord', name);
    put(62, name === '0' ? 7 : (CLASS_COLORS[name] ?? LAYER_COLORS[spare++ % LAYER_COLORS.length]!));
    put(6, 'Continuous');
  }
  put(0, 'ENDTAB');
  // 글자 모양 Standard(높이 0 = 정하지 않음, 너비 비 1, 글꼴 txt)
  t = table('STYLE', 1);
  record('STYLE', t, 'AcDbTextStyleTableRecord', 'Standard');
  put(40, '0.0');
  put(41, '1.0');
  put(50, '0.0');
  put(71, 0);
  put(42, '2.5');
  put(3, 'txt');
  put(0, 'ENDTAB');
  // 빈 뷰·UCS 표
  for (const name of ['VIEW', 'UCS']) {
    table(name, 0);
    put(0, 'ENDTAB');
  }
  t = table('APPID', 1);
  record('APPID', t, 'AcDbRegAppTableRecord', 'ACAD');
  put(0, 'ENDTAB');
  t = table('DIMSTYLE', 1);
  record('DIMSTYLE', t, 'AcDbDimStyleTableRecord', 'Standard', 105);
  put(0, 'ENDTAB');
  // 블록 기록: 모형 공간·도면 공간
  t = table('BLOCK_RECORD', 2);
  const model = record('BLOCK_RECORD', t, 'AcDbBlockTableRecord', '*Model_Space');
  const paper = record('BLOCK_RECORD', t, 'AcDbBlockTableRecord', '*Paper_Space');
  put(0, 'ENDTAB');
  put(0, 'ENDSEC');

  // 블록: 두 공간의 BLOCK·ENDBLK(속은 비었다 — 모형 공간 도형은 ENTITIES 절에)
  put(0, 'SECTION');
  put(2, 'BLOCKS');
  for (const [name, owner, inPaper] of [['*Model_Space', model, false], ['*Paper_Space', paper, true]] as const) {
    put(0, 'BLOCK');
    put(5, handle());
    put(330, owner);
    put(100, 'AcDbEntity');
    if (inPaper) put(67, 1);
    put(8, '0');
    put(100, 'AcDbBlockBegin');
    put(2, name);
    put(70, 0);
    put(10, '0.0');
    put(20, '0.0');
    put(30, '0.0');
    put(3, name);
    put(1, '');
    put(0, 'ENDBLK');
    put(5, handle());
    put(330, owner);
    put(100, 'AcDbEntity');
    if (inPaper) put(67, 1);
    put(8, '0');
    put(100, 'AcDbBlockEnd');
  }
  put(0, 'ENDSEC');

  put(0, 'SECTION');
  put(2, 'ENTITIES');
  for (const e of cut.elements) {
    const name = layerName(e.layer) || '0';
    for (const l of e.lines) {
      const p = l.points;
      const line = p.length === 4 && !l.closed;
      put(0, line ? 'LINE' : 'LWPOLYLINE');
      put(5, handle());
      put(330, model);
      put(100, 'AcDbEntity');
      put(8, name);
      if (line) {
        put(100, 'AcDbLine');
        put(10, r(p[0]!));
        put(20, r(p[1]!));
        put(30, z);
        put(11, r(p[2]!));
        put(21, r(p[3]!));
        put(31, z);
        continue;
      }
      put(100, 'AcDbPolyline');
      put(90, p.length / 2);
      put(70, l.closed ? 1 : 0);
      put(38, z);
      for (let i = 0; i + 1 < p.length; i += 2) {
        put(10, r(p[i]!));
        put(20, r(p[i + 1]!));
      }
    }
  }
  put(0, 'ENDSEC');

  // 객체: 루트 사전 안에 빈 ACAD_GROUP 사전(281 1 = 같은 이름은 있는 것을 둠)
  put(0, 'SECTION');
  put(2, 'OBJECTS');
  const root = handle();
  const group = handle();
  put(0, 'DICTIONARY');
  put(5, root);
  put(330, 0);
  put(100, 'AcDbDictionary');
  put(281, 1);
  put(3, 'ACAD_GROUP');
  put(350, group);
  put(0, 'DICTIONARY');
  put(5, group);
  put(330, root);
  put(100, 'AcDbDictionary');
  put(281, 1);
  put(0, 'ENDSEC');
  put(0, 'EOF');

  // 머리: 핸들을 다 쓴 뒤라 $HANDSEED(쓴 핸들 최댓값 + 1)를 안다
  const head: string[] = [];
  const hput = (code: number, value: string | number): void => void head.push(String(code).padStart(3), String(value));
  const units = insUnits(toMetre);
  hput(0, 'SECTION');
  hput(2, 'HEADER');
  hput(9, '$ACADVER');
  hput(1, 'AC1015');
  hput(9, '$DWGCODEPAGE');
  hput(3, 'ANSI_1252');
  hput(9, '$EXTMIN');
  hput(10, r(b[0]));
  hput(20, r(b[1]));
  hput(30, z);
  hput(9, '$EXTMAX');
  hput(10, r(b[2]));
  hput(20, r(b[3]));
  hput(30, z);
  hput(9, '$INSUNITS');
  hput(70, units);
  hput(9, '$MEASUREMENT');
  hput(70, measurement(units));
  hput(9, '$HANDSEED');
  hput(5, next.toString(16).toUpperCase());
  hput(0, 'ENDSEC');
  return [...head, ...body].join('\r\n') + '\r\n';
}

/** 단면선 수(LWPOLYLINE·LINE 도형 수)와 도형이 놓인 도면층 수 */
export function planCounts(cut: PlanCut): { lines: number; layers: number } {
  return { lines: cut.elements.reduce((n, e) => n + e.lines.length, 0), layers: new Set(cut.elements.map((e) => layerName(e.layer) || '0')).size };
}

/**
 * 앱 장면(SceneBuilder의 products·meshes)에서 층 평면 DXF 글까지: include(id)가 참인 요소를 cut.z(장면 높이)에서 잘라 DXF로.
 * 잘린 단면선이 없으면 null(앱이 PLAN_DXF_EMPTY를 알린다)
 */
export function storeyPlanDxf(
  scene: { products: ReadonlyMap<ExpressId, { meshes: readonly string[]; bbox: ArrayLike<number> }>; meshes: readonly SceneMesh[] },
  include: (id: ExpressId) => boolean,
  layer: (id: ExpressId) => string,
  cut: CutOptions,
): { text: string; lines: number; layers: number } | null {
  const plan = cutPlan(planElements(scene.products, scene.meshes, include, layer), cut);
  const count = planCounts(plan);
  return count.lines ? { text: planDxf(plan, cut.toMetre), ...count } : null;
}
