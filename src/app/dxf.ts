/**
 * 층 평면 DXF 쓰기(17차, 순수 — DOM 없음): 층 평면 단면선(plancut.ts PlanCut)을 AutoCAD 2000 판(R2000, $ACADVER AC1015) ASCII DXF 글 하나로.
 * 앱은 「층 평면 DXF로 저장」을 누를 때 이 모듈(자르기 plancut.ts와 앱 장면에서 DXF 글까지 잇는 storeyPlanDxf, 알림 글 포함)을 나눠 받는다 — 첫 화면 JS 밖.
 *
 * 근거는 Autodesk 「DXF Reference」(AutoCAD DXF 도움말)만 — 이번에 읽은 두 쪽:
 * - 「Writing a DXF File」: 머리 변수를 두지 않으면 HEADER 절을, 항목이 없는 표와 필요 없는 TABLES 절을, 블록을 쓰지 않으면 BLOCKS 절을 빼도 된다.
 *   선 종류(LTYPE) 표를 두면 도면층(LAYER) 표보다 앞에, 파일 끝에는 EOF가 있어야 한다.
 * - 「HEADER Section Group Codes」(머리 변수 표): $ACADVER(1 — AC1015 = AutoCAD 2000), $HANDSEED(5 — 다음에 쓸 핸들),
 *   $INSUNITS(70 — 0 단위 없음 · 1 in · 2 ft · 4 mm · 5 cm · 6 m · 7 km · 10 yd · 14 dm …), $MEASUREMENT(70 — 0 영국식 · 1 미터법),
 *   $EXTMIN·$EXTMAX(10·20·30 — 도면 범위), $DWGCODEPAGE(3).
 * 그래서 절은 HEADER · TABLES(LTYPE → LAYER) · ENTITIES · EOF만 쓴다(블록·OBJECTS 없음). 핸들(그룹 코드 5)은 표·표 항목·도형마다 겹치지 않는
 * 16진수(1부터)이고 $HANDSEED는 쓴 핸들의 다음 값, 표 항목의 330(주인)은 그 표의 핸들이다.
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
 * 도면층은 「0」과 단면선이 있는 클래스(이름 차례), 도형은 요소 차례(같은 요소의 선은 이은 차례)
 */
export function planDxf(cut: PlanCut, toMetre: number): string {
  const dec = coordDecimals(toMetre);
  const r = (v: number): string => dxfReal(v, dec);
  const body: string[] = [];
  const put = (code: number, value: string | number): void => void body.push(String(code).padStart(3), String(value));
  let next = 1;
  const handle = (): string => (next++).toString(16).toUpperCase();

  const layers = [...new Set(cut.elements.map((e) => layerName(e.layer) || '0'))].filter((n) => n !== '0').sort();
  put(0, 'SECTION');
  put(2, 'TABLES');
  // 선 종류 표(도면층 표보다 앞): 실선 하나
  const ltype = handle();
  put(0, 'TABLE');
  put(2, 'LTYPE');
  put(5, ltype);
  put(330, 0);
  put(100, 'AcDbSymbolTable');
  put(70, 1);
  put(0, 'LTYPE');
  put(5, handle());
  put(330, ltype);
  put(100, 'AcDbSymbolTableRecord');
  put(100, 'AcDbLinetypeTableRecord');
  put(2, 'CONTINUOUS');
  put(70, 0);
  put(3, 'Solid line');
  put(72, 65);
  put(73, 0);
  put(40, '0.0');
  put(0, 'ENDTAB');
  // 도면층 표: 「0」과 클래스별 도면층
  const layer = handle();
  put(0, 'TABLE');
  put(2, 'LAYER');
  put(5, layer);
  put(330, 0);
  put(100, 'AcDbSymbolTable');
  put(70, layers.length + 1);
  let spare = 0;
  for (const name of ['0', ...layers]) {
    put(0, 'LAYER');
    put(5, handle());
    put(330, layer);
    put(100, 'AcDbSymbolTableRecord');
    put(100, 'AcDbLayerTableRecord');
    put(2, name);
    put(70, 0);
    put(62, name === '0' ? 7 : (CLASS_COLORS[name] ?? LAYER_COLORS[spare++ % LAYER_COLORS.length]!));
    put(6, 'CONTINUOUS');
  }
  put(0, 'ENDTAB');
  put(0, 'ENDSEC');

  put(0, 'SECTION');
  put(2, 'ENTITIES');
  const z = r(cut.z);
  for (const e of cut.elements) {
    const name = layerName(e.layer) || '0';
    for (const l of e.lines) {
      const p = l.points;
      if (p.length === 4 && !l.closed) {
        put(0, 'LINE');
        put(5, handle());
        put(100, 'AcDbEntity');
        put(8, name);
        put(100, 'AcDbLine');
        put(10, r(p[0]!));
        put(20, r(p[1]!));
        put(30, z);
        put(11, r(p[2]!));
        put(21, r(p[3]!));
        put(31, z);
        continue;
      }
      put(0, 'LWPOLYLINE');
      put(5, handle());
      put(100, 'AcDbEntity');
      put(8, name);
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
  put(0, 'EOF');

  // 머리: 핸들을 다 쓴 뒤라 $HANDSEED(다음 핸들)를 안다
  const head: string[] = [];
  const hput = (code: number, value: string | number): void => void head.push(String(code).padStart(3), String(value));
  const units = insUnits(toMetre);
  const b = cut.bounds ?? [0, 0, 0, 0];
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
