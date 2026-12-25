/**
 * 도면 묶음을 배치(Layout)가 든 DXF 하나로(87차, 순수 — DOM 없음). 도형과 표를 적는 것은 dxf.ts dxfDoc, 쪽을 짓는 것은 drawset.ts, 테두리와 표제란은 sheet.ts, 목록은 indexsheet.ts. 도면 묶음을 저장할 때만 받는다.
 *
 * - 모형 공간: 모든 도면을 실제 크기(파일의 길이 단위)로 떨어뜨려 놓는다. 첫 줄은 층 평면(첫 층은 모형의 좌표 그대로), 그 아래에 입면도와 단면, 표가 한 줄씩이다. 옮긴 거리는 모두 10 m(피트 · 인치 파일은 30 ft)의 배수이고,
 *   한 건물의 층들은 같은 거리씩, 입면도와 단면은 위아래로 같은 거리만큼 옮긴다: 받은 사람이 한 층을 다른 층 위에 겹치거나 높이를 읽을 때 셈하기 쉽다
 * - 배치: 쪽마다 하나, 차례와 도면 번호는 묶음과 같다(첫 배치가 도면 목록). 종이의 단위는 mm이고 1:1로 인쇄한다. 테두리와 표제란은 배치에, 도면은 그 축척의 뷰포트에 보인다.
 *   글자와 치수는 PDF와 같은 축척에 맞춰 놓은 것이라 종이에서 같은 자리에 같은 크기로 보인다
 * - 뷰포트의 축척은 잠가 둔다(90의 16384): 뷰포트 안에서 휠을 돌려도 축척이 달라지지 않는다. 뷰포트의 테두리는 인쇄하지 않는 도면층에 둔다. 자리는 도면이 놓이는 자리보다 1.5 mm씩 넓다: 표의 바깥 선이 꼭 테두리에 걸리면 잘린다
 * - 도면층과 글꼴과 선 종류는 따로 저장한 DXF와 같다. 파선의 크기($LTSCALE)만 그 축척의 종이에서 1:100과 같게 보이도록 맞추고, 배치마다 다시 맞추는 $PSLTSCALE은 끈다
 * - 판은 따로 저장하는 것과 같은 AC1015(AutoCAD 2000)다
 *
 * 이음(DXF Reference): 하나라도 끊기면 파일이 열리지 않을 수 있어 시험(dxfset.test.ts)이 지킨다.
 * | 적는 것 | 가리키는 것 |
 * | --- | --- |
 * | ACAD_LAYOUT 사전의 3 이름 · 350 | 그 LAYOUT |
 * | LAYOUT의 330(AcDbLayout) | 그 배치의 BLOCK_RECORD(*Paper_Space · *Paper_Space0 …) |
 * | BLOCK_RECORD의 340 | 그 LAYOUT |
 * | BLOCK · ENDBLK · 배치의 도형의 330 | 그 배치의 BLOCK_RECORD. 도형에는 67 1과 410 배치의 이름도 |
 * | LAYOUT의 331 | 그 배치를 여는 뷰포트(69 = 1) |
 * 도형이 놓이는 절: 모형과 첫 배치의 것은 ENTITIES, 다음 배치들의 것은 BLOCKS의 그 블록 안(검색 요지).
 * 뷰포트는 배치마다 둘이다: 종이 전체를 보는 첫 뷰포트(68 = 1 · 69 = 1. 배치에는 이것이 있어야 한다는 것은 검색 요지)와 도면을 보는 것(68 = 2 · 69 = 2).
 * 근거: Autodesk 「VIEWPORT」(DXF)를 읽음(칸의 번호와 뜻, 90의 비트). 「BLOCK」의 배치 이름은 검색 요지. 용지의 이름은 전부터 적던 A3의 꼴을 따랐고 다른 크기는 확인하지 못했다. AutoCAD로는 열어 보지 못했다
 */
import { dxfDoc, dxfReal, dxfText, fileHue, hatchLayers, matWord, measured, type DxfDoc, type HatchLayers } from './dxf';
import type { Page, PageLink, Scribe } from './pdf';
import { Sheet, type Among, type Leafed, type Paper } from './sheet';

/** 적을 쪽 하나: 종이에 놓은 것, 이름(책갈피와 배치의 것), 여러 장인 도면의 몇째 장인지(0부터), 도면 목록이면 그것을 그리는 법 */
export interface SetPage {
  sheet: Sheet;
  at: Leafed;
  among: Among;
  name: string;
  part: number;
  list?: (page: Page | Scribe) => PageLink[];
}
/** 도면 하나가 모형 공간에서 차지할 자리: 줄(0 층 평면 · 1 입면도와 단면 · 2 표), 뷰포트의 가운데에 놓이는 점(파일의 단위), 용지와 축척 */
export interface Cell {
  row: number;
  middle: readonly [number, number];
  paper: Paper;
  scale: number;
}

/** 테두리와 표제란, 뷰포트의 테두리(인쇄하지 않음)의 도면층. 미국 CAD 표준에서 흔히 보는 이름이고 표준의 글은 확인하지 않았다 */
export const TITLE_LAYER = 'A-ANNO-TTLB';
export const VIEW_LAYER = 'A-ANNO-NPLT';
/** 뷰포트를 도면의 자리보다 넓히는 거리(mm)와, 표제란의 가는 선(100분의 1 mm) */
const LOOSE = 1.5;
const THIN = 13;
/** 배치의 이름을 적은 글의 가장 긴 길이(뒤에 붙일 수를 뺀 것) */
const LONG = 240;
/** 도면 사이의 가장 좁은 틈(m) */
const APART = 2;
/** 뷰포트의 90: 늘 켜는 32768과 UCS 아이콘 32 · 64, 축척 잠금 16384 */
const [OPEN, LOCKED] = [32768 + 64 + 32, 32768 + 16384 + 64 + 32];

/** 용지의 이름(놓은 방향대로) */
export function mediaOf({ name, w, h }: Paper): string {
  const inch = /^A\d$/.test(name) ? '' : name === 'Letter' ? 'A' : 'B';
  return inch ? `ANSI_full_bleed_${inch}_(${(w / 25.4).toFixed(2)}_x_${(h / 25.4).toFixed(2)}_Inches)` : `ISO_full_bleed_${name}_(${w.toFixed(2)}_x_${h.toFixed(2)}_MM)`;
}
/** 도면마다 모형 공간에서 옮길 거리(파일의 단위, 맨 위 주석). 자리는 용지에서 도면을 놓을 수 있는 가장 넓은 데로 잡아 이웃한 도면이 뷰포트에 들지 않는다 */
export function seatsOf(cells: readonly Cell[], toMetre: number): [number, number][] {
  const k = toMetre > 0 && Number.isFinite(toMetre) ? toMetre : 1;
  const step = (measured(k) ? 10 : 30 * 0.3048) / k;
  const gap = APART / k;
  const boxes = cells.map(({ middle: [x, y], paper, scale }) => {
    const [{ w, h }, mm] = [Sheet.area(paper, 0), Sheet.unit(k, scale)];
    const [p, q] = [(w / 2 + LOOSE) / mm, (h / 2 + LOOSE) / mm];
    return { x0: x - p, x1: x + p, y0: y - q, y1: y + q };
  });
  const out: [number, number][] = cells.map(() => [0, 0]);
  /** 첫 줄의 왼쪽과, 앞 줄의 아래 */
  let left: number | undefined;
  let low = Infinity;
  for (const row of [0, 1, 2]) {
    const own = cells.flatMap((c, i) => (c.row === row ? [i] : []));
    if (!own.length) continue;
    const top = own.reduce((m, i) => Math.max(m, boxes[i]!.y1), -Infinity);
    const dy = left === undefined ? 0 : Math.floor((low - gap - top) / step) * step;
    let from = left;
    for (const i of own) {
      const { x0, x1 } = boxes[i]!;
      const dx = from === undefined ? 0 : Math.ceil((from - x0) / step) * step;
      out[i] = [dx, dy];
      left ??= x0;
      from = x1 + dx + gap;
    }
    low = own.reduce((m, i) => Math.min(m, boxes[i]!.y0), Infinity) + dy;
  }
  return out;
}

/** 배치의 뷰포트 하나. 종이의 네모(가운데와 크기, mm)와 거기 보일 모형의 가운데와 높이. 핸들을 돌려준다 */
function viewport({ entity, put }: DxfDoc, id: 1 | 2, layer: string, [x, y, w, h]: readonly number[], [u, v, high]: readonly number[]): string {
  const real = (list: readonly (readonly [number, number])[]): void => list.forEach(([code, n]) => put(code, dxfReal(n, 6)));
  const own = entity('VIEWPORT', layer, 'AcDbViewport');
  real([[10, x!], [20, y!], [30, 0], [40, w!], [41, h!]]);
  put(68, id);
  put(69, id);
  // 보는 쪽은 위에서 아래로, 돌리지 않음
  real([[12, u!], [22, v!], [13, 0], [23, 0], [14, 10], [24, 10], [15, 10], [25, 10], [16, 0], [26, 0], [36, 1], [17, 0], [27, 0], [37, 0], [42, 50], [43, 0], [44, 0], [45, high!], [50, 0], [51, 0]]);
  put(72, 100);
  put(90, id === 1 ? OPEN : LOCKED);
  put(1, '');
  put(281, 0);
  put(71, 1);
  put(74, 0);
  real([[110, 0], [120, 0], [130, 0], [111, 1], [121, 0], [131, 0], [112, 0], [122, 1], [132, 0]]);
  put(79, 0);
  real([[146, 0]]);
  return own;
}

/** 테두리 · 표제란 · 목록을 배치의 도형으로 */
function titler({ draw, hatch, write }: DxfDoc, mats: HatchLayers): Scribe {
  let how: { weight?: number } = {};
  const poly: Scribe['poly'] = (p, close = false) => draw({ points: [...p], closed: close }, TITLE_LAYER, 0, how);
  return {
    pen: (width) => void (how = Math.round(width * 100) === THIN ? {} : { weight: Math.round(width * 100) }),
    poly,
    line: (a, b) => poly([...a, ...b]),
    // 서로 떨어진 네모들이라 하나씩
    // 로고(95차)는 구멍이 있는 한 그림이다
    fill: (rings, whole) => (whole ? hatch(rings, TITLE_LAYER) : rings.forEach((r) => hatch([r], TITLE_LAYER))),
    shade: () => undefined,
    say: (text, [x, y], height, width, { mid, turn }) => write({ text, x: mid ? x : x + width / 2, y: mid ? y : y + height / 2, height, width, ...(mid ? {} : { left: true }), ...(turn ? { turn } : {}) }, TITLE_LAYER),
    chip(box, of) {
      const hue = typeof of === 'number' && of ? fileHue(of) : 0;
      hatch([box], TITLE_LAYER, { color: typeof of === 'string' ? mats.get(of)!.color : hue ? hue + 1 : 9 });
      draw({ points: [...box], closed: true }, TITLE_LAYER, 0, hue ? { color: hue } : {});
    },
  };
}

/** 쪽을 차례대로 받아 DXF 하나를 짓는다 */
export class DxfBook {
  private readonly doc: DxfDoc;
  private readonly mats: HatchLayers;
  private readonly seats: Iterator<[number, number]>;
  private readonly used = new Set<string>();
  /** mats는 모든 도면의 재질의 이름, scale은 층 평면과 단면의 축척, cells는 목록을 뺀 쪽마다의 자리(쪽의 차례대로) */
  constructor(
    toMetre: number,
    mats: readonly string[],
    private readonly scale: number,
    cells: readonly Cell[],
  ) {
    this.mats = hatchLayers(mats);
    this.doc = dxfDoc(toMetre, this.mats, true);
    this.doc.layer(TITLE_LAYER, { color: 7, weight: THIN });
    this.doc.layer(VIEW_LAYER, { color: 8, weight: THIN, mute: true });
    this.seats = seatsOf(cells, toMetre).values();
  }
  /** 배치의 이름: 쓰지 못하는 글자는 _로 바꾸고, 같은 이름이면 뒤에 수를 붙인다(크고 작은 글자는 가르지 않는다). 이름은 255자까지라(검색 요지) \U+XXXX로 적은 글로도 넘지 않게 끝을 줄인다. 표제란에는 다 적혀 있다 */
  private named(name: string, part: number): string {
    const list = [...matWord(name)];
    while (dxfText(list.join('')).length > LONG) list.pop();
    const word = `${list.join('').trim()}${list.length < [...matWord(name)].length ? '...' : ''}`;
    let own = part ? `${word} (${part + 1})` : word;
    for (let n = 2; this.used.has(own.toUpperCase()); n++) own = `${word}-${n}`;
    this.used.add(own.toUpperCase());
    return dxfText(own);
  }
  add({ sheet, at, among, name, part, list }: SetPage): void {
    const { doc } = this;
    const { w, h } = at.paper;
    const by = list ? null : (this.seats.next().value as [number, number]);
    doc.tab({ name: this.named(name, part), w, h, media: mediaOf(at.paper) }, () => {
      const main = viewport(doc, 1, '0', [w / 2, h / 2, w, h], [w / 2, h / 2, h]);
      const ink = titler(doc, this.mats);
      if (by) {
        const s = sheet.seat(at, among);
        const [wide, high] = [s.w + 2 * LOOSE, s.h + 2 * LOOSE];
        viewport(doc, 2, VIEW_LAYER, [s.x, s.y, wide, high], [s.middle[0] + by[0], s.middle[1] + by[1], high / s.mm]);
      }
      sheet.border(ink, at, among);
      list?.(ink);
      return main;
    });
    if (by) doc.leaf(at.plan, by);
  }
  file(): Blob {
    return new Blob(this.doc.close(this.scale), { type: 'image/vnd.dxf' });
  }
}
