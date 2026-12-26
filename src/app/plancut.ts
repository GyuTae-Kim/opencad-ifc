/**
 * 층 평면·단면 단면선(17차 — README 「아직 안 되는 것」 DXF 평면 출력, 순수 — DOM·GL 없음): 축에 수직인 절단 평면(층 평면 보기는 장면 z = 층 바닥 + 1.2 m,
 * section.ts planCutZ — 18차부터 축 단면 X·Y·Z와 섹션 박스의 한 면도)으로 보이는 요소의 삼각형 그물을 잘라, 잘린 선분을 모형 좌표의 폴리선으로 잇는다. DXF 쓰기는 dxf.ts.
 *
 * - 삼각형마다 평면 위(잘라 내는 쪽)·아래로 갈린 두 변의 교점을 잇는다. 평면에 놓인 꼭짓점은 아래 쪽으로 센다(코어 단면 테두리 sectionSegments와 같은 가름. 72차부터 float32의 반올림만큼 위에 있는 것도 — onPlane).
 *   교점은 변의 두 끝점을 좌표 차례로 정해 앞 점에서 셈한다 — 같은 변을 쓰는 이웃 삼각형이(꼭짓점을 나눠 쓰든 같은 좌표로 겹쳐 두든) 돌아가는 방향과
 *   상관없이 비트까지 같은 점을 내어 이음이 끊기지 않는다. 코어 sectionSegments는 삼각형이 도는 방향으로 셈하고 float32로 돌려주어 이웃 끝점이
 *   1 ulp씩 어긋난다(화면 테두리에는 상관없지만 폴리선 이음에는 허용 오차가 더 든다).
 * - 도면 축(18차 — DRAWING_AXES): 수평 단면(Z)은 X·Y, X 단면은 Y·Z, Y 단면은 X·Z가 도면 x·y다. 수직 단면은 높이(Z)를 위로 둔다 — IFC 세계 좌표는
 *   Z가 위이고 건축 단면도·입면도는 높이를 위로 그린다. 그러면 X 단면은 3D 보기 표준 뷰 「오른쪽」(+X 쪽에서 봄 — 오른쪽이 +Y), Y 단면은 「앞」
 *   (−Y 쪽에서 봄 — 오른쪽이 +X)과 같은 방향으로 놓이고(코어 VIEW_DIRS — AutoCAD 뷰 점과 같은 뜻), 도면 좌표가 그 두 축의 모형 좌표 그대로다.
 *   19차: 단면 너머(잘라 내지 않고 남긴 쪽)도 그리므로(beyond.ts) 수직 단면은 잘라 낸 쪽(CutOptions.side)에서 바라본 그대로 놓는다 — X 단면을 뒤집었거나
 *   Y 단면을 뒤집지 않았으면(+Y 쪽을 잘라 내 뒤에서 봄) 오른쪽이 −축이라 도면 x는 그 축 좌표의 부호를 뒤집은 값이다(뒤집지 않으면 좌우가 바뀐 도면이 된다).
 *   수평 단면은 뒤집어도(위쪽을 남김 — 천장을 올려다봄) X·Y 그대로다: 천장 평면도는 바닥에 비친 꼴로 그려 층 평면과 좌표를 맞춘다.
 * - 좌표: 장면(m — 그물 matrix·origin을 거친 세계 좌표) + shift → 모형(m) → 모형 길이 단위(toMetre로 나눔). 원점을 옮긴 모형도 파일 좌표 그대로.
 * - 섹션 박스(18차): 상자의 한 면으로 자르고 그 면의 사각형(상자의 다른 두 축 범위) 밖 단면선은 잘라 낸다(clipSegments) — 상자 밖은 3D 보기에서도 잘려 보이지 않는다.
 *   상자 경계에서 끊긴 단면은 열린 선으로 남고 경계를 따라 닫지 않는다(그 자리는 형상의 면이 아니다).
 * - 이음: 요소마다 끝점을 허용 오차(장면 좌표 크기의 float32 몇 ulp, 적어도 1 µm) 안에서 합치고 차수 2인 점을 따라 열린·닫힌 폴리선으로 잇는다.
 *   갈래 점(차수 3 이상)에서는 끊는다. 같은 두 점을 잇는 선분이 둘이면(한 요소의 두 조각이 맞닿은 면) 하나만 두고, 한 직선 위의 가운데 점은 뺀다
 *   (벽 면을 나눈 삼각형마다 생긴 짧은 선분이 한 변이 된다).
 * 크기로 자르지 않는다(삼각형·선분 수 한도 없음) — 요소 상자가 절단 평면을 걸치지 않으면(섹션 박스는 상자와 겹치지 않아도) 건너뛰기만 한다.
 */
import type { Photo } from './pdf';
import type { ExpressId, GridLines } from '../contracts';
import type { SwingLeaf } from './doorswing';
import type { GridText } from './griddraw';
import type { Cloud } from './clouds';
import type { RoomText, TextLine } from './roomtext';

/** 나눠 하는 셈(80차): yield마다 부르는 쪽이 쉴 수 있다. 어디서 쉬어도 답은 같다 */
export type Paced<T> = Generator<undefined, T, void>;
/** 쉬지 않고 끝까지 */
export function toEnd<T>(steps: Paced<T>): T {
  for (;;) {
    const s = steps.next();
    if (s.done) return s.value;
  }
}

/** 자를 그물 하나(뷰어 Mesh3d의 일부 — 세계 = matrix · (origin + position)) */
export interface CutMesh {
  positions: Float32Array;
  indices?: Uint32Array;
  /** 열 우선 4×4 */
  matrix?: ArrayLike<number>;
  origin?: readonly number[];
  /** 특징 모서리 선분 쌍(xyz, xyz — positions와 같은 좌표, 19차 beyond.ts) */
  edges?: Float32Array;
  /** 닫힌 입체(감기가 한결같다 — 19차 해치 고리) */
  closed?: boolean;
}

/** 자를 요소: 도면층 이름(IFC 클래스)과 그물들. bbox(장면 [minX, minY, minZ, maxX, maxY, maxZ])가 절단 높이를 걸치지 않으면 건너뛴다 */
export interface CutElement {
  id: ExpressId;
  layer: string;
  meshes: readonly CutMesh[];
  bbox?: ArrayLike<number>;
  /** 재질이 없는 공간(실·개구부 — VOID_CLASSES, 19차): 단면선만 그리고 해치·너머 모서리를 그리지 않으며 뒤를 가리지 않는다 */
  empty?: boolean;
}

/** 재질이 없는 클래스(19차 — 실·공간 구역·개구부·가상 경계) */
const VOID_CLASSES = new Set(['IfcSpace', 'IfcSpatialZone', 'IfcExternalSpatialElement', 'IfcOpeningElement', 'IfcOpeningStandardCase', 'IfcVoidingFeature', 'IfcVirtualElement']);

/**
 * 겹친 파일(77차 — drawfiles.ts)의 요소가 도면에서 갖는 번호: 파일의 차례 × 2³² + 그 파일의 번호. 파일마다 같은 번호가 있어도 섞이지 않는다.
 * 처음 연 파일은 0째라 번호가 그대로다. 32비트 배열에는 담지 못한다
 */
const FILE_STEP = 2 ** 32;
export const drawnId = (file: number, id: ExpressId): ExpressId => file * FILE_STEP + id;
export const fileOf = (drawn: ExpressId): number => Math.floor(drawn / FILE_STEP);
export const ownId = (drawn: ExpressId): ExpressId => drawn % FILE_STEP;

/** 절단 평면 축(0 X · 1 Y · 2 Z) */
export type CutAxis = 0 | 1 | 2;

/** 절단 평면 축마다 도면 x·y가 되는 장면 축(18차): X 단면 → (Y, Z), Y 단면 → (X, Z), Z 단면(층 평면) → (X, Y) — 맨 위 주석 「도면 축」 */
export const DRAWING_AXES: readonly (readonly [number, number])[] = [
  [1, 2],
  [0, 2],
  [0, 1],
];

/** 잘라 낸 쪽(단면 평면의 법선이 그 축의 +1이면 +쪽을 잘라 내고 거기서 −쪽을 바라본다 — 19차) */
export type CutSide = 1 | -1;

/** 주지 않은 잘라 낸 쪽: 표준 뷰 「오른쪽」(X)·「앞」(Y)·「위」(Z)에서 봄 — 도면 x가 축 좌표 그대로인 쪽 */
export const cutSide = (o: CutOptions): CutSide => o.side ?? (o.axis === 1 ? -1 : 1);

/** 도면 x = 그 축 모형 좌표 × 이 부호(맨 위 주석 「도면 축」 19차) */
export function drawingSign(o: CutOptions): 1 | -1 {
  const side = cutSide(o);
  return o.axis === 0 ? side : o.axis === 1 ? (side === 1 ? -1 : 1) : 1;
}

/** 단면선 하나: 도면 좌표(모형 좌표의 도면 축 DRAWING_AXES) x, y 차례(점 points.length / 2개). closed면 끝 점에서 첫 점으로 닫힌다(닫힌 선은 점이 셋 이상) */
export interface PlanLine {
  points: number[];
  closed: boolean;
  /** 입면도의 윤곽(105차): 한쪽 옆에 아무것도 없는 데를 지나는 선 */
  rim?: true;
}

export interface PlanCut {
  /** 도면 높이(DXF 38·30 — 모형 길이 단위): 수평 단면(Z)이면 절단 높이(모형 좌표 z), 수직 단면(X·Y — 도면 y가 이미 높이)이면 0 */
  z: number;
  /** 절단 평면 축(18차)과 그 축의 절단 좌표(모형 좌표, 모형 길이 단위) */
  axis: CutAxis;
  at: number;
  /** 겹친 파일들의 이름(77차 — 1째 파일부터. 겹친 파일이 없으면 없다). 도형이 어느 파일의 것인지는 번호가 말한다(fileOf) */
  files?: readonly string[];
  /** 단면선이 생긴 요소(받은 차례) */
  elements: { id: ExpressId; layer: string; lines: PlanLine[] }[];
  /** 입면도(85차): 보이는 모서리가 도면의 주된 선이다(종이에서 검게) */
  facade?: true;
  /** 모든 점의 상자 [minX, minY, maxX, maxY](도면 좌표, 점이 없으면 null) */
  bounds: [number, number, number, number] | null;
  /** 잘린 면의 해치 영역(19차 beyond.ts — 영역마다 바깥 고리, 구멍 고리…: 도면 좌표 x, y 차례) */
  fills?: { id: ExpressId; layer: string; regions: number[][][]; /** 재질 이름(71차 — 켜를 나눠 그릴 때 재질마다의 해치 도면층) */ mat?: string; /** 재질이 아니라 뜻이 정해진 무늬(110차 검토 — 기성의 상태): 종이에서의 짙기(0이 검정)와 DXF의 색과 빗금의 토막들 [x0, y0, x1, y1]. 빗금이 있으면 DXF에는 채움 대신 빗금만 그린다: 단색은 흑백으로 뽑으면 모두 검다 */ look?: { tone: number; color: number; strokes: number[][] }; /** 앞 파일에 꼭 같은 자리의 것이 있다(77차 — 건축과 구조가 저마다 적은 기둥) */ twin?: true }[];
  /** 켜와 켜 사이의 선(71차 layerdraw.ts) */
  seams?: { id: ExpressId; layer: string; lines: PlanLine[] }[];
  /** 절단 평면 너머로 보이는 모서리(19차 beyond.ts — 가려진 선은 뺐다) */
  beyond?: { id: ExpressId; layer: string; lines: PlanLine[] }[];
  /** 층 평면의 문 열림(20차 doorswing.ts — 22차 marks는 미닫이·접이문의 짝마다 그린 선들)·계단 오름 화살표(22차 planmarks.ts)와 절단 높이 위의 보·지붕 모서리(20차 beyond.ts — 아래에서 올려다봐 보이는 것만) */
  swings?: { id: ExpressId; layer: string; leaves: SwingLeaf[]; marks?: PlanLine[][] }[];
  climbs?: { id: ExpressId; layer: string; lines: PlanLine[] }[];
  overhead?: { id: ExpressId; layer: string; lines: PlanLine[] }[];
  /** 절단 높이 위의 설비를 위에서 본 겉선과, 다른 설비에 가려진 데(78차 ceiling.ts — 켰을 때만) */
  ceiling?: { id: ExpressId; layer: string; lines: PlanLine[]; under: PlanLine[] }[];
  /** 천장의 곧은 덕트와 관의 크기와 높이, 끝에는 무엇을 잰 값인지(79차 ducttags.ts — 켰을 때만) */
  tags?: { id: ExpressId; layer: string; lines: PlanLine[]; texts: TextLine[] }[];
  /** 문과 창의 번호와 그 테두리 · 지시선(80차 joinerymarks.ts — 켰을 때만), 창호표의 칸과 글(joinerysheet.ts) */
  signs?: { id: ExpressId; layer: string; lines: PlanLine[]; texts: TextLine[]; /** 굵게 그릴 선(96차 — 나가는 길) */ bold?: true }[];
  /** 층 평면의 방 번호·이름·면적(36차 roomtext.ts — 37차부터 단면에도 번호·이름) */
  rooms?: RoomText[];
  /** 글자가 들어갈 자리가 없어 뺀 방 수(38차) */
  tight?: number;
  /** 격자 축선과 축 이름(37차 griddraw.ts — 38차부터 단면에도, 층 평면에는 축 사이 치수까지) */
  grids?: GridText[];
  /** 층 평면의 바깥벽 치수(72차 walldims.ts), 단면의 층 사이 치수(73차 levelmarks.ts) */
  dims?: { layer: string; lines: PlanLine[]; texts: TextLine[] };
  /** 층 평면의 방 안 치수(78차 roomdims.ts — 켰을 때만) */
  inner?: { layer: string; lines: PlanLine[]; texts: TextLine[] };
  /** 단면의 층 높이 표시(73차 levelmarks.ts) */
  levels?: { layer: string; lines: PlanLine[]; texts: TextLine[] };
  /** 앞 판과 달라진 곳의 구름과 번호, 앞 판의 자리에 그린 빠진 것(90차 clouds.ts — 켰을 때만) */
  clouds?: Cloud[];
  lost?: PlanLine[];
  /** 표에 넣은 사진(103차 현장 점검표 — PDF에만): 도면 좌표의 네모 [왼쪽, 아래, 너비, 높이] */
  photos?: { photo: Photo; box: [number, number, number, number] }[];
  /** 표의 칸들(90차 — 그리지 않는다): 무엇의 칸인지와 그 네모, 전개도면 그림의 왼쪽 아래 */
  cells?: { key: string; box: [number, number, number, number]; at?: [number, number] }[];
}

export interface CutOptions {
  /** 절단 평면의 장면 좌표(m — 축 axis의 좌표. 층 평면은 장면 z, section.ts planCutZ) */
  z: number;
  /** 절단 평면 축(18차 — 주지 않으면 2 = 수평 단면) */
  axis?: CutAxis;
  /** 섹션 박스(18차): 단면선을 이 사각형(장면 좌표 — 도면 축 차례 [u0, v0, u1, v1]) 안으로 자른다 */
  clip?: readonly [number, number, number, number];
  /** 잘라 낸 쪽(19차 — 주지 않으면 cutSide): 너머로 보는 방향과 수직 단면의 도면 x 부호 */
  side?: CutSide;
  /** 섹션 박스(19차): 절단 평면에서 이 깊이(m)까지만 너머로 본다(상자의 맞은편 면) */
  depth?: number;
  /** 장면 = 모형(m) − shift(contracts ModelIndexData.shift) */
  shift: readonly number[];
  /** 모형 길이 단위의 m 배율(contracts ModelIndexData.lengthUnit.toMetre) */
  toMetre: number;
  /** 함께 그릴 격자(37차 층 평면, 38차 단면 — 장면 좌표의 축선) */
  grids?: readonly GridLines[];
  /** 비스듬한 평면의 틀(55차 turnedcut.ts — 행마다 틀의 축 하나, 장면 좌표의 단위 벡터). 있으면 z·clip은 이 틀의 좌표이고, dxf.ts cutDxf가 형상을 틀로 옮긴 뒤 자른다 */
  frame?: readonly (readonly number[])[];
  /** 건물의 밖에서 본 입면도(85차 — facade.ts): 땅 선을 긋고, 층 높이에 처마와 용마루를 더한다. out은 건물에 들지 않아 그리지 않은 요소의 수 */
  facade?: { out: number };
  /** 이만큼(m) 평면 위로 나온 꼭짓점은 평면에 놓인 것으로 센다(55차 — 돌려 놓은 면이 평면과 겹칠 때 반올림이 가는 조각을 만들지 않게. 틀로 옮긴 것에만) */
  snap?: number;
}

/** 장면 상자가 축 axis의 좌표 z(절단 평면)를 걸치는지(float32 상자의 반올림을 덮게 0.1 mm 넉넉히) */
export function straddles(bbox: ArrayLike<number> | undefined, z: number, axis: CutAxis): boolean {
  if (!bbox || bbox.length < 6) return true;
  const lo = bbox[axis]!, hi = bbox[axis + 3]!;
  return !(z < lo - 1e-4 || z > hi + 1e-4);
}

/** 장면 상자가 섹션 박스 면의 사각형(도면 축 ua·va)과 겹치는지(같은 0.1 mm 넉넉히) */
export function overlaps(bbox: ArrayLike<number> | undefined, clip: readonly number[], ua: number, va: number): boolean {
  if (!bbox || bbox.length < 6) return true;
  return bbox[ua]! <= clip[2]! + 1e-4 && bbox[ua + 3]! >= clip[0]! - 1e-4 && bbox[va]! <= clip[3]! + 1e-4 && bbox[va + 3]! >= clip[1]! - 1e-4;
}

/**
 * 선분들(x0, y0, x1, y1 차례)을 사각형 r = [x0, y0, x1, y1] 안으로 자른다(18차 섹션 박스 — 매개변수 t로 네 변을 차례로 좁힘, 경계 위는 남김).
 * 안에 있던 끝점은 그 값 그대로 둔다(비트까지 — 이웃 선분과의 이음이 끊기지 않게). 사각형 밖 선분은 뺀다
 */
export function clipSegments(seg: readonly number[], r: readonly number[]): number[] {
  const out: number[] = [];
  const [rx0, ry0, rx1, ry1] = [r[0]!, r[1]!, r[2]!, r[3]!];
  for (let i = 0; i + 3 < seg.length; i += 4) {
    const x0 = seg[i]!, y0 = seg[i + 1]!, x1 = seg[i + 2]!, y1 = seg[i + 3]!;
    const dx = x1 - x0, dy = y1 - y0;
    let t0 = 0, t1 = 1, keep = true;
    // 변마다 p·t ≤ q(왼 · 오른 · 아래 · 위)
    for (const [p, q] of [
      [-dx, x0 - rx0],
      [dx, rx1 - x0],
      [-dy, y0 - ry0],
      [dy, ry1 - y0],
    ] as const) {
      if (p === 0) {
        if (q < 0) keep = false;
        continue;
      }
      const t = q / p;
      if (p < 0) t0 = Math.max(t0, t);
      else t1 = Math.min(t1, t);
    }
    if (!keep || t0 > t1) continue;
    out.push(t0 > 0 ? x0 + dx * t0 : x0, t0 > 0 ? y0 + dy * t0 : y0, t1 < 1 ? x0 + dx * t1 : x1, t1 < 1 ? y0 + dy * t1 : y1);
  }
  return out;
}

/**
 * 그물 하나를 축 axis의 장면 좌표 z(절단 평면 — 기본 축 Z라 높이)에서 자른 선분을 out에 더한다(세계 좌표의 도면 축 DRAWING_AXES[axis] 값 u0, v0, u1, v1 차례).
 * 평면은 그물 좌표로 옮겨(세계 = M · (o + p) → 값 = (Mᵀ·평면) · [o + p, 1]) 삼각형마다 double로 센다.
 * 선분의 방향(19차): 삼각형 둘레를 도는 차례로 평면 아래에서 위로 넘는 점 → 위에서 아래로 넘는 점. 감기가 한결같은 닫힌 그물이면 이웃 삼각형의 선분이
 * 머리·꼬리로 이어져 입체 안쪽이 늘 같은 쪽에 놓인다(beyond.ts traceLoops가 맞닿은 두 입체도 고리마다 가른다)
 */
export function cutMesh(m: CutMesh, z: number, out: number[], axis: CutAxis = 2, snap = 0): void {
  const P = m.positions;
  const M = m.matrix;
  const o = m.origin;
  const [ua, va] = DRAWING_AXES[axis]!;
  // 세계 평면(축 axis 단위 법선, −z)을 그물 좌표로(planeToLocal과 같은 셈 — 열 우선: 열 j의 axis 행 − z × 3행)
  let a = axis === 0 ? 1 : 0, b = axis === 1 ? 1 : 0, c = axis === 2 ? 1 : 0, w = -z;
  if (M) {
    a = M[axis]! - M[3]! * z;
    b = M[4 + axis]! - M[7]! * z;
    c = M[8 + axis]! - M[11]! * z;
    w = M[12 + axis]! - M[15]! * z;
  }
  const ox = o?.[0] ?? 0, oy = o?.[1] ?? 0, oz = o?.[2] ?? 0;
  w += a * ox + b * oy + c * oz;
  // 그물 좌표 → 세계 좌표의 i 축 값(행렬이 없으면 origin만 더한다)
  const world = (i: number, x: number, y: number, zz: number): number =>
    M ? M[i]! * (x + ox) + M[4 + i]! * (y + oy) + M[8 + i]! * (zz + oz) + M[12 + i]! : i === 0 ? x + ox : i === 1 ? y + oy : zz + oz;
  /** 꼭짓점 j가 i보다 좌표 차례(x → y → z)로 앞인지 */
  const before = (j: number, i: number): boolean =>
    P[j]! < P[i]! || (P[j] === P[i] && (P[j + 1]! < P[i + 1]! || (P[j + 1] === P[i + 1] && P[j + 2]! < P[i + 2]!)));
  const pt: number[] = [];
  /** 변 (i, j)와 평면의 교점(앞 끝점에서 셈) */
  const cross = (i: number, vi: number, j: number, vj: number): void => {
    if (before(j, i)) [i, vi, j, vj] = [j, vj, i, vi];
    const t = vi / (vi - vj);
    const x = P[i]! + (P[j]! - P[i]!) * t;
    const y = P[i + 1]! + (P[j + 1]! - P[i + 1]!) * t;
    const zz = P[i + 2]! + (P[j + 2]! - P[i + 2]!) * t;
    pt.push(world(ua, x, y, zz), world(va, x, y, zz));
  };
  const I = m.indices;
  const count = I ? Math.floor(I.length / 3) : Math.floor(P.length / 9);
  const val = (i: number): number => {
    const v = a * P[i]! + b * P[i + 1]! + c * P[i + 2]! + w;
    return v > 0 && v <= snap ? 0 : v;
  };
  for (let t = 0; t < count; t++) {
    const i0 = I ? I[t * 3]! * 3 : t * 9;
    const i1 = I ? I[t * 3 + 1]! * 3 : i0 + 3;
    const i2 = I ? I[t * 3 + 2]! * 3 : i0 + 6;
    if (i0 + 2 >= P.length || i1 + 2 >= P.length || i2 + 2 >= P.length) continue;
    const v0 = val(i0), v1 = val(i1), v2 = val(i2);
    const s0 = v0 > 0, s1 = v1 > 0, s2 = v2 > 0;
    if (s0 === s1 && s1 === s2) continue;
    pt.length = 0;
    // 부호가 바뀌는 변은 늘 둘이다
    if (s0 !== s1) cross(i0, v0, i1, v1);
    if (s1 !== s2) cross(i1, v1, i2, v2);
    if (s2 !== s0) cross(i2, v2, i0, v0);
    if (pt.length !== 4 || !pt.every(Number.isFinite)) continue;
    if (s0) out.push(pt[2]!, pt[3]!, pt[0]!, pt[1]!);
    else out.push(pt[0]!, pt[1]!, pt[2]!, pt[3]!);
  }
}

/**
 * 평면에 놓인 것으로 세는 높이(m — 72차): 그물의 좌표는 float32라, 평면과 꼭 같은 높이에 적힌 면도 그 반올림만큼 위나 아래에 있다(1.2는 위로, 4.2는 아래로).
 * 그대로 견주면 바닥에서 1.2 m인 창턱이 1층에서는 잘리지 않고 2층에서는 잘린다. 맨 위 주석처럼 늘 아래로 세게 그만큼을 평면 위로 본다
 */
const onPlane = (z: number): number => Math.max(1e-6, Math.abs(z) * 2 ** -21);

/** cut대로 그물 하나를 자른 선분을 out에 더한다. 틀로 옮긴 형상이면(snap) 상자의 변에 놓인 점을 그 변에 맞춘다(축에 맞춘 상자처럼 변 위의 단면선이 남게) */
export function cutEdges(m: CutMesh, cut: CutOptions, out: number[]): void {
  const from = out.length;
  const { clip, snap } = cut;
  cutMesh(m, cut.z, out, cut.axis ?? 2, snap ?? onPlane(cut.z));
  if (!snap || !clip) return;
  for (let i = from; i < out.length; i++) for (const at of [clip[i % 2]!, clip[(i % 2) + 2]!]) if (Math.abs(out[i]! - at) <= snap) out[i] = at;
}

/** 점을 허용 오차 tol 안에서 합치는 마디 표: node(x, y)는 tol 안의 마디가 있으면 그 번호(둘레 아홉 칸을 본다), 없으면 새 번호 */
export function mergeNodes(tol: number): { xs: number[]; ys: number[]; node: (x: number, y: number) => number } {
  const xs: number[] = [], ys: number[] = [];
  // 칸 열쇠는 두 칸 번호를 섞은 수다: 다른 칸과 겹쳐도 거리를 재므로 잘못 합치지 않는다
  const grid = new Map<number, number[]>();
  const cell = (v: number): number => Math.floor(v / tol);
  const mix = (cx: number, cy: number): number => Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663);
  const node = (x: number, y: number): number => {
    const cx = cell(x), cy = cell(y);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) {
        const list = grid.get(mix(cx + dx, cy + dy));
        if (list) for (const k of list) if (Math.abs(xs[k]! - x) <= tol && Math.abs(ys[k]! - y) <= tol) return k;
      }
    const k = xs.length;
    xs.push(x);
    ys.push(y);
    const key = mix(cx, cy);
    const list = grid.get(key);
    if (list) list.push(k);
    else grid.set(key, [k]);
    return k;
  };
  return { xs, ys, node };
}

/**
 * 선분들(모형 좌표 x0, y0, x1, y1 차례)을 허용 오차 tol 안에서 끝점을 합쳐 폴리선으로 잇는다.
 * 차수 2가 아닌 점(끝·갈래)에서 시작해 열린 선을, 남은 선분(모두 차수 2인 고리)으로 닫힌 선을 만든다. 차례는 선분 차례를 따른다(같은 입력이면 같은 출력)
 */
export function joinSegments(seg: readonly number[], tol: number): PlanLine[] {
  const { xs, ys, node } = mergeNodes(tol);
  const nodeSegs: number[][] = [];
  const ends: [number, number][] = [];
  const seen = new Set<string>();
  for (let i = 0; i + 3 < seg.length; i += 4) {
    const p = node(seg[i]!, seg[i + 1]!), q = node(seg[i + 2]!, seg[i + 3]!);
    if (p === q) continue;
    const key = p < q ? `${p},${q}` : `${q},${p}`;
    if (seen.has(key)) continue;
    seen.add(key);
    (nodeSegs[p] ??= []).push(ends.length);
    (nodeSegs[q] ??= []).push(ends.length);
    ends.push([p, q]);
  }
  const used = new Uint8Array(ends.length);
  const lines: PlanLine[] = [];
  const walk = (start: number, first: number): void => {
    const seq = [start];
    let at = start, s = first, closed = false;
    for (;;) {
      used[s] = 1;
      const [p, q] = ends[s]!;
      const next = p === at ? q : p;
      if (next === start) {
        closed = true;
        break;
      }
      seq.push(next);
      at = next;
      const around = nodeSegs[at]!;
      if (around.length !== 2) break;
      const n = around[0] === s ? around[1]! : around[0]!;
      if (used[n]) break;
      s = n;
    }
    const line = simplify(seq.map((k) => [xs[k]!, ys[k]!] as [number, number]), closed, tol);
    if (line) lines.push(line);
  };
  for (let k = 0; k < xs.length; k++) {
    const around = nodeSegs[k];
    if (around && around.length !== 2) for (const s of around) if (!used[s]) walk(k, s);
  }
  for (let s = 0; s < ends.length; s++) if (!used[s]) walk(ends[s]![0], s);
  return lines;
}

/** b가 a와 c를 잇는 선분 위(그 직선에서 tol 안, a·c 사이)인지 */
function between(a: [number, number], b: [number, number], c: [number, number], tol: number): boolean {
  const ux = c[0] - a[0], uy = c[1] - a[1];
  const len = Math.hypot(ux, uy);
  if (!(len > 0)) return false;
  const vx = b[0] - a[0], vy = b[1] - a[1];
  if (Math.abs(ux * vy - uy * vx) / len > tol) return false;
  const along = (ux * vx + uy * vy) / len;
  return along > 0 && along < len;
}

/** 한 직선 위의 가운데 점을 뺀 폴리선(점이 둘보다 적으면 null, 닫힌 선이 둘로 줄면 열린 선분) */
export function simplify(pts: [number, number][], closed: boolean, tol: number): PlanLine | null {
  const out: [number, number][] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    if (out.length >= 2 && between(out[out.length - 2]!, out[out.length - 1]!, p, tol)) out[out.length - 1] = p;
    else out.push(p);
  }
  if (closed) {
    // 닫는 이음매(끝 → 처음)의 양쪽 점도 본다
    while (out.length > 2 && between(out[out.length - 2]!, out[out.length - 1]!, out[0]!, tol)) out.pop();
    while (out.length > 2 && between(out[out.length - 1]!, out[0]!, out[1]!, tol)) out.shift();
  }
  if (out.length < 2) return null;
  return { points: out.flat(), closed: closed && out.length >= 3 };
}

/** 장면 좌표 선분들의 이음 허용 오차(m): 좌표 크기의 2⁻²⁰(float32 여덟 ulp)·적어도 1 µm */
export function joinTol(seg: readonly number[]): number {
  let mag = 0;
  for (let i = 0; i < seg.length; i++) mag = Math.max(mag, Math.abs(seg[i]!));
  return Math.max(1e-6, mag * 2 ** -20);
}

/** 상자 b를 점들(x, y 차례)로 넓힌다 */
export function growBounds(b: [number, number, number, number], p: readonly number[]): void {
  for (let i = 0; i + 1 < p.length; i += 2) {
    b[0] = Math.min(b[0], p[i]!);
    b[1] = Math.min(b[1], p[i + 1]!);
    b[2] = Math.max(b[2], p[i]!);
    b[3] = Math.max(b[3], p[i + 1]!);
  }
}

/**
 * 보이는 요소를 축 axis의 장면 좌표 z에서 자른 단면선(도면 좌표 — 모형 좌표의 도면 축). 요소마다 그물을 모두 잘라 한데 잇는다(한 요소의 여러 조각·사상 항목도 한 폴리선으로).
 * clip(섹션 박스 면의 사각형)을 주면 그 밖은 잘라 내고 상자와 겹치지 않는 요소는 건너뛴다.
 * 허용 오차는 장면 좌표 크기의 2⁻²⁰(float32 여덟 ulp)·적어도 1 µm — float32 그물의 T 이음(한쪽 면만 변을 나눔)에서 어긋난 끝점도 잇는다
 */
export function cutPlan(elements: Iterable<CutElement>, opts: CutOptions): PlanCut {
  const k = opts.toMetre > 0 && Number.isFinite(opts.toMetre) ? opts.toMetre : 1;
  const axis = opts.axis ?? 2;
  const [ua, va] = DRAWING_AXES[axis]!;
  const su = opts.shift[ua] ?? 0, sv = opts.shift[va] ?? 0;
  const ku = k * drawingSign(opts);
  const at = (opts.z + (opts.shift[axis] ?? 0)) / k;
  const clip = opts.clip;
  const result: PlanCut = { z: axis === 2 ? at : 0, axis, at, elements: [], bounds: null };
  const b: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  const raw: number[] = [];
  for (const el of elements) {
    if (!straddles(el.bbox, opts.z, axis) || (clip && !overlaps(el.bbox, clip, ua, va))) continue;
    raw.length = 0;
    for (const m of el.meshes) cutEdges(m, opts, raw);
    const seg = clip ? clipSegments(raw, clip) : raw;
    if (!seg.length) continue;
    const tol = joinTol(seg) / k;
    // 장면 → 모형 좌표(모형 길이 단위)
    for (let i = 0; i < seg.length; i += 2) {
      seg[i] = (seg[i]! + su) / ku;
      seg[i + 1] = (seg[i + 1]! + sv) / k;
    }
    const lines = joinSegments(seg, tol);
    if (!lines.length) continue;
    for (const l of lines) growBounds(b, l.points);
    result.elements.push({ id: el.id, layer: el.layer, lines });
  }
  if (b[0] <= b[2]) result.bounds = b;
  return result;
}

/** 장면 그물(뷰어 Mesh3d의 일부 — 앱 SceneBuilder.meshes) */
export interface SceneMesh extends CutMesh {
  id: string;
}

/**
 * 앱 장면(SceneBuilder.products·meshes)에서 자를 요소를 모은다: include(id)가 참인 제품(층 격리 안 · 숨기지 않음 · X-ray로 옅게 그리지 않음)의
 * 그물들과 상자, 도면층 이름 layer(id)
 */
export function planElements(
  products: ReadonlyMap<ExpressId, { meshes: readonly string[]; bbox: ArrayLike<number> }>,
  meshes: readonly SceneMesh[],
  include: (id: ExpressId) => boolean,
  layer: (id: ExpressId) => string,
): CutElement[] {
  const byId = new Map<string, SceneMesh>();
  for (const m of meshes) byId.set(m.id, m);
  const out: CutElement[] = [];
  for (const [id, info] of products) {
    if (!info.meshes.length || !include(id)) continue;
    const list: CutMesh[] = [];
    for (const mid of info.meshes) {
      const m = byId.get(mid);
      if (m) list.push(m);
    }
    if (!list.length) continue;
    const name = layer(id);
    out.push({ id, layer: name, meshes: list, bbox: info.bbox, empty: VOID_CLASSES.has(name) });
  }
  return out;
}
