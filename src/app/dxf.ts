/**
 * 층 평면·단면 DXF 쓰기(17차, 순수 — DOM 없음): 단면선(plancut.ts PlanCut)을 AutoCAD 2000 판(R2000, $ACADVER AC1015) ASCII DXF 글 하나로.
 * 앱은 「층 평면 DXF로 저장」·「단면 DXF로 저장」(18차)을 누를 때 이 모듈(자르기 plancut.ts와 앱 장면에서 DXF 글까지 잇는 cutDxf, 지금 켜진 단면에서
 * 자를 평면을 고르는 sectionJob, 알림·메뉴 글 포함)을 나눠 받는다 — 첫 화면 JS 밖.
 *
 * 짜임 — R13 이상(AC1015) 파일이라 AutoCAD가 쓰는 꼴의 필수 객체를 모두 둔다(17차 리드 검토: 「Writing a DXF File」의 「빼도 된다」는 R12 무렵 꼴에
 * 기대는 글이라 R2000 머리를 단 파일에는 믿지 않는다 — BLOCK_RECORD 표·*Model_Space/*Paper_Space 블록·OBJECTS 루트 사전·도형 주인이 없으면 열기를 거부할 수 있음):
 * - HEADER: $ACADVER AC1015 · $DWGCODEPAGE · $EXTMIN/$EXTMAX · $INSUNITS · $MEASUREMENT · $HANDSEED(쓴 핸들 최댓값 + 1).
 * - TABLES: VPORT(*ACTIVE — 도면 범위 가운데를 봄) · LTYPE(ByBlock·ByLayer·Continuous) · LAYER(0 + 클래스별) · STYLE(Standard) · VIEW·UCS(빈 표) ·
 *   APPID(ACAD) · DIMSTYLE(Standard) · BLOCK_RECORD(*Model_Space·*Paper_Space). 표 머리는 0 TABLE · 2 이름 · 5 핸들 · 330 0 · 100 AcDbSymbolTable · 70 항목 수,
 *   항목은 5 핸들(DIMSTYLE만 105) · 330 그 표의 핸들 · 100 AcDbSymbolTableRecord · 100 하위 표지 · 2 이름 · 70 플래그.
 *   18차: BLOCK_RECORD 항목은 이름 뒤에 70 대신 340(그 공간의 LAYOUT 객체 — DXF Reference 「BLOCK_RECORD」: 100 AcDbBlockTableRecord · 2 이름 ·
 *   340 LAYOUT 하드 포인터 · 70 삽입 단위 · 280 · 281). 70·280·281은 R2007부터 쓰는 칸이라(OpenCAD DWG 앱 src/io/dxf/WRITER_NOTES.md 「BLOCK_RECORD: 340 배치,
 *   R2007+ 70 단위·280 분해 가능·281 축척 가능」 — R2004·R2000은 단위를 확장 자료로) R2000 파일에는 두지 않는다.
 * - BLOCKS: *Model_Space·*Paper_Space마다 BLOCK·ENDBLK(330 그 BLOCK_RECORD · 100 AcDbEntity · 8 0 · 100 AcDbBlockBegin/AcDbBlockEnd, 도면 공간은 67 1).
 * - ENTITIES: 도형마다 5 핸들 · 330 *Model_Space BLOCK_RECORD · 100 AcDbEntity · 8 도면층 · 100 AcDbPolyline/AcDbLine.
 * - OBJECTS: 루트 DICTIONARY(330 0) 안에 빈 ACAD_GROUP 사전과 ACAD_LAYOUT 사전(18차)(3 이름 · 350 그 사전 핸들, 그 사전의 330은 루트).
 *   18차 배치: ACAD_LAYOUT 사전에 Model·Layout1 두 LAYOUT 객체 — DXF Reference 「LAYOUT」 차례대로 0 LAYOUT · 5 · 102 {ACAD_REACTORS · 330 그 사전 · 102 } ·
 *   330 그 사전 · 100 AcDbPlotSettings(페이지 설정) · 100 AcDbLayout · 1 이름 · 70 플래그 · 71 탭 차례 · 10/20 · 11/21 한계 · 12/22/32 삽입 기준점 ·
 *   14/24/34 · 15/25/35 범위 · 146 고도 · 13/23/33 UCS 원점 · 16/26/36 · 17/27/37 UCS 축 · 76 직교 UCS 종류 · 330 그 공간의 BLOCK_RECORD ·
 *   331 마지막 활성 뷰포트(Model만 — VPORT *ACTIVE). AcDbPlotSettings 칸과 값은 OpenCAD DWG 앱이 AutoCAD 기본 서식을 따라 정한 새 도면 꼴
 *   (src/io/dxf/wobjects.ts plotSettings — R2004 전 판의 칸 차례, src/core/newdoc.ts — 플롯 장치 none_device, 미터법 ISO A3 420 × 297 mm · 영국식 ANSI A,
 *   플래그 Model 1712 · Layout1 688, 플롯 종류 Model 0 · Layout1 5, 표준 축척 Model 0 · Layout1 16)를 그대로 따른다. 소유 사전에는 그 주인을 반응자(102)로 둔다.
 * 근거는 Autodesk 「DXF Reference」(AutoCAD DXF 도움말)만 — 읽은 쪽: 「Writing a DXF File」(LTYPE 표는 LAYER 표보다 앞, 끝은 EOF),
 * 「HEADER Section Group Codes」($ACADVER AC1015 = AutoCAD 2000, $HANDSEED = 다음에 쓸 핸들, $INSUNITS 0 단위 없음 · 1 in · 2 ft · 4 mm · 5 cm · 6 m ·
 * 7 km · 10 yd · 14 dm …, $MEASUREMENT 0 영국식 · 1 미터법), 「About Symbol Table Group Codes」(표 머리 0/2/5/100 AcDbSymbolTable/70, LTYPE 표는 늘 LAYER 표보다 앞,
 * 표 끝 ENDTAB, DIMSTYLE 핸들은 5가 아니라 105), 18차 「LAYOUT」·「BLOCK_RECORD」. 핸들은 겹치지 않는 16진수(1부터 차례로).
 * 이어진 단면선(점 셋 이상이거나 닫힘)은 LWPOLYLINE(90 점 수 · 70 닫힘 1 · 38 높이 · 10/20 점), 선분 하나는 LINE(10/20/30 · 11/21/31).
 * 높이는 PlanCut.z — 수평 단면은 절단 높이, 수직 단면(X·Y — 도면 y가 높이)은 0.
 * 글은 ASCII만(도면층 이름은 IFC 클래스 이름 — 그 밖 글자는 _) · 줄 끝 CRLF · 그룹 코드는 AutoCAD가 쓰는 꼴처럼 세 칸 오른쪽 맞춤.
 * 좌표는 모형 좌표(원점 이동 shift를 되돌린 파일 좌표)·모형 길이 단위이고, 소수 자리는 10 µm까지(mm 2자리, m 5자리 — 장면 그물이 float32라 그 아래는 잡음).
 */
import type { ExpressId } from '../contracts';
import { fmtCount, lengthDecimals } from './format';
import { cutPlan, DRAWING_AXES, planElements, type CutAxis, type CutOptions, type PlanCut, type SceneMesh } from './plancut';
import { BOX_IDS, sectionKind } from './section';

/** 절단 높이에서 잘린 형상이 없을 때(빈 도면을 저장하지 않는다) */
export const PLAN_DXF_EMPTY = '이 층의 절단 높이(바닥 + 1.2 m)에서 잘린 형상이 없어 DXF를 만들지 않았습니다.';
/** 형상을 아직 만드는 중일 때(받은 데까지만 자르지 않는다) */
export const PLAN_DXF_LOADING = '형상을 다 만든 뒤에 DXF로 저장할 수 있습니다.';
/** 저장한 뒤 알림(단면선 = LWPOLYLINE·LINE 도형 수) */
export const planSavedText = (lines: number, layers: number): string => `층 평면 DXF를 저장했습니다(단면선 ${fmtCount(lines)}개 · 도면층 ${fmtCount(layers)}개).`;
/** 축 단면이 보이는 형상을 지나지 않을 때(18차) */
export const SECTION_DXF_EMPTY = '이 단면에서 잘린 형상이 없어 DXF를 만들지 않았습니다.';
/** 고른 섹션 박스 면이 형상을 지나지 않을 때(18차 — 처음 만든 상자는 형상 둘레에 여유를 두어 어느 면도 형상을 지나지 않는다: 면을 옮기는 길까지) */
export const BOX_DXF_EMPTY = '고른 섹션 박스 면에서 잘린 형상이 없어 DXF를 만들지 않았습니다. 손잡이를 끌거나 「범위 입력」으로 그 면을 형상 안으로 옮겨 주세요.';
/** 단면 DXF를 저장한 뒤 알림(18차) */
export const sectionSavedText = (lines: number, layers: number): string => `단면 DXF를 저장했습니다(단면선 ${fmtCount(lines)}개 · 도면층 ${fmtCount(layers)}개).`;
/** 섹션 박스에서 자를 면을 고르는 메뉴 이름(18차) */
export const BOX_FACE_MENU = '자를 섹션 박스 면';
/**
 * 섹션 박스 면 메뉴 항목(18차): [면 번호(section.ts boxPlanes 차례 +x −x +y −y +z −z), 글]. 차례는 범위 입력 대화 상자처럼 X·Y·Z마다 최소·최대.
 * 앞·뒤·왼쪽·오른쪽은 3D 보기 표준 뷰의 이름 — 「앞」 뷰는 −Y 쪽에서 보므로 Y 최소 면이 앞
 */
export const BOX_FACES: readonly (readonly [number, string])[] = [
  [1, 'X 최소 면(왼쪽)'],
  [0, 'X 최대 면(오른쪽)'],
  [3, 'Y 최소 면(앞)'],
  [2, 'Y 최대 면(뒤)'],
  [5, 'Z 최소 면(아래)'],
  [4, 'Z 최대 면(위)'],
];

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
 * 층 평면·단면 단면선 → DXF 글. toMetre: 모형 길이 단위의 m 배율($INSUNITS·$MEASUREMENT와 소수 자리, 배치의 용지 단위).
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
  /**
   * 표 항목 머리(핸들 — DIMSTYLE만 105 · 330 그 표 · 100 AcDbSymbolTableRecord · 100 하위 표지 · 2 이름 · 70 0) — 항목 핸들을 돌려준다.
   * BLOCK_RECORD는 70을 두지 않는다(R2000 — 부르는 쪽이 340을 잇는다. 맨 위 주석)
   */
  const record = (type: string, owner: string, marker: string, name: string, code = 5): string => {
    const h = handle();
    put(0, type);
    put(code, h);
    put(330, owner);
    put(100, 'AcDbSymbolTableRecord');
    put(100, marker);
    put(2, name);
    if (type !== 'BLOCK_RECORD') put(70, 0);
    return h;
  };
  /** 주인 owner의 반응자 묶음(102 {ACAD_REACTORS · 330 · 102 })과 주인 330 — 사전에 든 객체(18차) */
  const owned = (owner: string): void => {
    put(102, '{ACAD_REACTORS');
    put(330, owner);
    put(102, '}');
    put(330, owner);
  };
  // OBJECTS 절의 핸들은 먼저 잡는다(BLOCK_RECORD 340이 LAYOUT 객체를 가리킨다 — 18차)
  const root = handle();
  const group = handle();
  const layoutDict = handle();
  const modelLayout = handle();
  const paperLayout = handle();

  const layers = [...new Set(cut.elements.map((e) => layerName(e.layer) || '0'))].filter((n) => n !== '0').sort();
  const b = cut.bounds ?? [0, 0, 0, 0];
  const z = r(cut.z);
  put(0, 'SECTION');
  put(2, 'TABLES');
  // 뷰포트: 처음 열 때 도면 범위 가운데를 범위보다 조금 크게 본다(41 = 화면 가로세로 비)
  let t = table('VPORT', 1);
  const vport = record('VPORT', t, 'AcDbViewportTableRecord', '*ACTIVE');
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
  // 블록 기록: 모형 공간·도면 공간(340 = 그 공간의 배치 — 18차)
  t = table('BLOCK_RECORD', 2);
  const model = record('BLOCK_RECORD', t, 'AcDbBlockTableRecord', '*Model_Space');
  put(340, modelLayout);
  const paper = record('BLOCK_RECORD', t, 'AcDbBlockTableRecord', '*Paper_Space');
  put(340, paperLayout);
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

  // 객체: 루트 사전 안에 빈 ACAD_GROUP 사전과 ACAD_LAYOUT 사전(281 1 = 같은 이름은 있는 것을 둠), 배치 Model·Layout1(18차)
  put(0, 'SECTION');
  put(2, 'OBJECTS');
  put(0, 'DICTIONARY');
  put(5, root);
  put(330, 0);
  put(100, 'AcDbDictionary');
  put(281, 1);
  put(3, 'ACAD_GROUP');
  put(350, group);
  put(3, 'ACAD_LAYOUT');
  put(350, layoutDict);
  put(0, 'DICTIONARY');
  put(5, group);
  owned(root);
  put(100, 'AcDbDictionary');
  put(281, 1);
  put(0, 'DICTIONARY');
  put(5, layoutDict);
  owned(root);
  put(100, 'AcDbDictionary');
  put(281, 1);
  put(3, 'Model');
  put(350, modelLayout);
  put(3, 'Layout1');
  put(350, paperLayout);
  const metric = measurement(insUnits(toMetre)) === 1;
  const far = dxfReal(1e20, dec);
  for (const [h, name, space, tab] of [[modelLayout, 'Model', model, 0], [paperLayout, 'Layout1', paper, 1]] as const) {
    const isModel = tab === 0;
    put(0, 'LAYOUT');
    put(5, h);
    owned(layoutDict);
    // 페이지 설정: 플롯 장치 없음, 여백 없는 A3(미터법) · ANSI A(영국식) 용지, 1:1(OpenCAD DWG 앱 새 도면 꼴 — 맨 위 주석)
    put(100, 'AcDbPlotSettings');
    put(1, '');
    put(2, 'none_device');
    put(4, metric ? 'ISO_full_bleed_A3_(420.00_x_297.00_MM)' : 'ANSI_full_bleed_A_(11.00_x_8.50_Inches)');
    put(6, '');
    for (const code of [40, 41, 42, 43]) put(code, '0.0');
    put(44, metric ? '420.0' : '279.4');
    put(45, metric ? '297.0' : '215.9');
    for (const code of [46, 47, 48, 49, 140, 141]) put(code, '0.0');
    put(142, '1.0');
    put(143, '1.0');
    put(70, isModel ? 1712 : 688);
    put(72, metric ? 1 : 0);
    put(73, 0);
    put(74, isModel ? 0 : 5);
    put(7, '');
    put(75, isModel ? 0 : 16);
    put(100, 'AcDbLayout');
    put(1, name);
    put(70, 1);
    put(71, tab);
    // 한계: 용지 크기(Model 미터법 420 × 297 · 영국식 12 × 9, Layout1 영국식 11 × 8.5)
    put(10, '0.0');
    put(20, '0.0');
    put(11, metric ? '420.0' : isModel ? '12.0' : '11.0');
    put(21, metric ? '297.0' : isModel ? '9.0' : '8.5');
    put(12, '0.0');
    put(22, '0.0');
    put(32, '0.0');
    // 범위: Model은 도면 범위($EXTMIN/$EXTMAX), 도형이 없는 Layout1은 빈 범위(최소 > 최대)
    put(14, isModel ? r(b[0]) : far);
    put(24, isModel ? r(b[1]) : far);
    put(34, isModel ? z : far);
    put(15, isModel ? r(b[2]) : `-${far}`);
    put(25, isModel ? r(b[3]) : `-${far}`);
    put(35, isModel ? z : `-${far}`);
    put(146, '0.0');
    for (const [code, v] of [[13, 0], [23, 0], [33, 0], [16, 1], [26, 0], [36, 0], [17, 0], [27, 1], [37, 0]] as const) put(code, dxfReal(v, 1));
    put(76, 0);
    put(330, space);
    if (isModel) put(331, vport);
  }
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
 * 앱 장면(SceneBuilder의 products·meshes)에서 층 평면·단면 DXF 글까지: include(id)가 참인 요소를 cut(절단 평면 — 섹션 박스는 면의 사각형 clip까지)에서 잘라 DXF로.
 * 잘린 단면선이 없으면 null(앱이 그 DxfJob의 empty 글을 알린다)
 */
export function cutDxf(
  scene: { products: ReadonlyMap<ExpressId, { meshes: readonly string[]; bbox: ArrayLike<number> }>; meshes: readonly SceneMesh[] },
  include: (id: ExpressId) => boolean,
  layer: (id: ExpressId) => string,
  cut: CutOptions,
): { text: string; lines: number; layers: number } | null {
  const plan = cutPlan(planElements(scene.products, scene.meshes, include, layer), cut);
  const count = planCounts(plan);
  return count.lines ? { text: planDxf(plan, cut.toMetre), ...count } : null;
}

/** 저장할 DXF 하나(18차 — 앱 saveCutDxf가 받는다): 자를 평면, 파일 이름 꼬리(<원본 이름>-<꼬리>.dxf), 잘린 형상이 없을 때 알림, 저장한 뒤 알림 */
export interface DxfJob {
  cut: CutOptions;
  tail: string;
  empty: string;
  saved: (lines: number, layers: number) => string;
}

/** 층 평면 DXF(17차): 절단 높이 z(장면 — section.ts planCutZ), 이름 <원본 이름>-<층 이름>-plan.dxf */
export function planJob(z: number, storey: string, shift: readonly number[], toMetre: number): DxfJob {
  return { cut: { z, shift, toMetre }, tail: `${storey}-plan`, empty: PLAN_DXF_EMPTY, saved: planSavedText };
}

/** 코어 단면 평면(SectionState의 일부 — normal·p = offset, 앱이 단 id, 코어가 알린 축) */
export interface SectionPlaneLike {
  normal: ArrayLike<number>;
  offset: number;
  id?: string;
  axis?: 'x' | 'y' | 'z' | null;
}

/**
 * 지금 켜진 단면에서 자를 평면(18차 — 「단면 DXF로 저장」). face가 null이면 축 단면(X·Y·Z — 평면 하나), 아니면 섹션 박스의 그 면(section.ts boxPlanes 차례 번호)을
 * 상자의 다른 두 축 범위(clip)로. 켜진 단면이 그 종류가 아니면(그 사이 바꾸거나 껐으면) null.
 * 평면의 축 좌표는 offset ÷ normal[축](±1 — 「방향 뒤집기」로 법선이 −축이어도 같은 좌표). 이름 꼬리는 section-X-<좌표> · box-Zmax-<좌표>
 * (모형 좌표·모형 길이 단위, 소수는 층 높이 글처럼 단위에 맞춰 줄임)
 */
export function sectionJob(all: readonly SectionPlaneLike[], face: number | null, shift: readonly number[], toMetre: number): DxfJob | null {
  const kind = sectionKind(all);
  const k = toMetre > 0 && Number.isFinite(toMetre) ? toMetre : 1;
  const coord = (p: SectionPlaneLike | undefined, a: number): number => (p ? p.offset / p.normal[a]! : NaN);
  const pos = (v: number, a: number): string => String(Number(((v + (shift[a] ?? 0)) / k).toFixed(lengthDecimals(k))));
  if (face === null) {
    const axis = kind === 'x' ? 0 : kind === 'y' ? 1 : kind === 'z' ? 2 : null;
    if (axis === null) return null;
    const z = coord(all[0], axis);
    if (!Number.isFinite(z)) return null;
    return { cut: { z, axis, shift, toMetre }, tail: `section-${'XYZ'[axis]}-${pos(z, axis)}`, empty: SECTION_DXF_EMPTY, saved: sectionSavedText };
  }
  if (kind !== 'box' || !Number.isInteger(face) || face < 0 || face >= BOX_IDS.length) return null;
  // 상자 [x0, y0, z0, x1, y1, z1](장면 좌표): 평면 i는 축 i >> 1의 최대(짝수)·최소(홀수) 쪽
  const box = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < BOX_IDS.length; i++) box[(i >> 1) + (i % 2 ? 0 : 3)] = coord(all[i], i >> 1);
  if (!box.every(Number.isFinite)) return null;
  const axis = (face >> 1) as CutAxis;
  const [ua, va] = DRAWING_AXES[axis]!;
  const z = box[axis + (face % 2 ? 0 : 3)]!;
  return {
    cut: { z, axis, clip: [box[ua]!, box[va]!, box[ua + 3]!, box[va + 3]!], shift, toMetre },
    tail: `box-${'XYZ'[axis]}${face % 2 ? 'min' : 'max'}-${pos(z, axis)}`,
    empty: BOX_DXF_EMPTY,
    saved: sectionSavedText,
  };
}
