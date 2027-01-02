/**
 * 층 평면과 단면을 종이 한 장에(75차, 순수 — DOM 없음): 용지와 축척을 정하고 벡터 PDF로 적는다. 앱은 창(sheetdlg.ts)을 열 때만 받는다. 여러 도면을 한 파일에 묶는 것은 sheetset.ts(76차).
 *
 * - 그리는 것은 DXF와 같은 도면(dxf.ts drawCut)이다. 선과 해치를 다시 셈하지 않고, 글자와 치수만 고른 축척에 맞는 크기로 다시 놓는다(Drawing.dress)
 * - 길이: 종이의 mm = 모형의 m × 1000 ÷ 축척의 분모. 파일의 단위와 상관없다. 큰 측량 좌표에서도 도면의 가운데를 뺀 뒤에 곱한다
 * - 글자와 굵기는 축척과 상관없이 종이의 mm다: 글자 2.5, 축 이름 3.75, 자리가 좁으면 1.6까지만 줄인다. 자른 벽 · 바닥 · 기둥은 0.35, 창과 문은 0.18, 너머와 치수는 0.13. 입면도는 땅 선 0.5, 윤곽 0.35, 보이는 선 0.18(105차)
 * - 색을 쓰지 않는다: 자른 것은 굵은 선과 옅은 회색 채움, 너머는 가는 회색 선, 절단 높이 위는 파선, 격자는 일점쇄선이라 흑백 프린터에서도 갈린다. 켜를 나눠 그리면 재질마다 회색의 짙기(다섯)와
 *   빗금으로 가르고 도면 아래에 재질의 이름을 적는다
 * - 겹친 파일(77차): 처음 연 파일은 그대로 그리고, 겹친 파일의 것은 회색의 가는 선과, 옅은 채움 대신 파일마다 다른 빗금으로 그 밑에 그린다(OVER). 두 파일이 꼭 같은 자리에 적은 것은 처음 연 파일의 것으로 보인다.
 *   그런 것이 있는 쪽에는 파일마다의 견본과 이름을 도면 아래에 적는다
 * - 천장 설비(78차 — 켰을 때만): 자른 것 위에 0.18의 검은 실선으로, 다른 설비에 가려진 데는 0.13의 파선으로. 겹친 파일의 것은 0.25의 회색이다. 방의 글자와 치수가 지나는 데는 비운다
 * - 앞 판과 달라진 곳(90차 — 도면 묶음에서 켰을 때만): 0.35의 구름과 번호를 맨 위에, 빠진 것은 앞 판의 자리에 0.25의 파선으로 그린다(clouds.ts)
 * - 축척: 「용지에 맞춤」은 흔한 축척 가운데 글자와 치수까지 들어가는 가장 큰 것이다. 미터법 파일은 1 · 2 · 3 · 4 · 5 · 6과 그 10의 거듭제곱(삼각 스케일에 새긴 1/100 ~ 1/600 — 검색 요지),
 *   피트 · 인치 파일은 건축 스케일(3" ~ 1/16" = 1'-0")과 토목 스케일(1" = 10' ~ 60'과 그 열 배 — 검색 요지)이다. 고른 축척으로 들어가지 않으면 줄이지 않고 들어가는 축척과 용지를 알린다
 * - 표제란에 더 적는 것(95차 — 도면 묶음에서 사용자가 넣었을 때만): 로고 · 공사 이름 · 설계자. 표제란의 왼쪽에 빈 띠가 있으면 거기에, 세로로 놓은 A4와 Letter처럼 없으면 표제란 위에 한 줄을 더해 적고 도면의 자리를 그만큼 줄인다
 * - 용지는 ISO 216의 A4 ~ A0와 북미의 Letter · Tabloid. 인쇄할 때 100%로 뽑았는지 표제란의 눈금 막대를 자로 재어 본다
 * - 일의 양: 축척 하나를 볼 때마다 글자를 놓는 일(방의 수 × 방에 닿는 토막의 수, 벽 치수는 줄의 수 × 놓은 것의 수) 한 번이고, 본 축척은 기억한다. 벽을 재고 방을 자르는 일은 도면마다 한 번이다
 */
import { filesIn, measured, type Drawing, type Dressed } from './dxf';
import { FINEST, isFoot } from './footinch';
import type { Inker } from './glyphink';
import { Page, pdfFile, type Scribe } from './pdf';
import { Type } from './pdftext';
import { fileOf, type PlanCut, type PlanLine } from './plancut';
import { PLAIN, type Lettering, type TextLine } from './roomtext';
import { uiText } from './screen';

export interface Paper {
  name: string;
  /** 종이의 mm(놓은 방향대로) */
  w: number;
  h: number;
  /** 표제란 위에 더한 줄의 높이(95차 — papersOf) */
  foot?: number;
}
/** 용지의 이름과 긴 변 · 짧은 변 */
export const PAPERS: readonly (readonly [string, number, number])[] = [['A4', 297, 210], ['A3', 420, 297], ['A2', 594, 420], ['A1', 841, 594], ['A0', 1189, 841], ['Letter', 279.4, 215.9], ['Tabloid', 431.8, 279.4]];
/** 고른 것: 용지, 놓는 방향('' = 도면이 더 크게 들어가는 쪽), 축척의 분모(0 = 용지에 맞춤), 치수를 넣는지, 층 평면에 방 안 치수도(78차), 천장 설비의 크기와 높이도(79차) 넣는지 */
export interface SheetAsk {
  paper: string;
  way: '' | 'wide' | 'tall';
  scale: number;
  sized: boolean;
  inside?: boolean;
  tags?: boolean;
  /** 표제란에 더 적을 것이 있는지(95차) */
  titled?: boolean;
}
/** 넣을 치수 */
export type Sized = Pick<SheetAsk, 'sized' | 'inside' | 'tags'>;
/** 검은 데의 테두리로 바꾼 로고(95차 — logotrace.ts): 너비와 높이, 왼쪽 위에서 잰 고리들(x, y 차례). 겹친 데는 빈다 */
export interface Logo {
  w: number;
  h: number;
  rings: readonly (readonly number[])[];
}
/** 표제란에 더 적을 것(95차 — 사용자가 넣은 것) */
export interface TitleMore {
  work?: string;
  author?: string;
  logo?: Logo;
}
/** 표제란에 적을 것 */
export interface SheetInfo {
  file: string;
  /** 도면의 이름(「층 평면 · 1F」) */
  title: string;
  /** YYYY-MM-DD */
  date: string;
  /** 모형의 길이 단위(치수의 단위)와 그 m 배율 */
  unit: { name: string; toMetre: number };
  /** 도면에서 북쪽을 가리키는 방향(수평으로 자른 도면이고 파일에 적혀 있을 때만) */
  north?: readonly [number, number];
  /** 도면 번호(84차 도면 묶음 — 없으면 표제란에 그 칸이 없다) */
  no?: string;
  more?: TitleMore;
  /** 축척이 없는 표인지(82차 방 마감표): 표제란에 축척과 눈금 막대를 두지 않는다 */
  table?: true;
}
/** 놓은 용지와 축척, 도면이 차지하는 크기(종이 mm) */
export interface Placed {
  paper: Paper;
  scale: number;
  size: readonly [number, number];
}
/** 종이에 놓은 도면 */
export interface Laid extends Dressed, Placed {}
/** 쪽 하나에 놓은 것 */
export type Leafed = Pick<Laid, 'paper' | 'scale' | 'plan'>;
/** 도면의 범위 [왼쪽, 아래, 오른쪽, 위] */
export type Bounds = readonly [number, number, number, number];
/** 여러 쪽을 한 파일에 적을 때 쪽끼리 맞추는 것(76차): 채움을 정하는 재질의 차례, 재질 줄이 가장 많은 쪽의 줄 수, 종이의 가운데에 놓을 자리(도면 좌표), 쪽 번호와 쪽의 수(한 장이면 없다) */
export interface Among {
  tones: readonly string[];
  rows: number;
  middle: readonly [number, number];
  leaf?: readonly [number, number];
}

/** 종이의 mm: 글자 높이(1:100에서 2 mm로 놓는 도면의 글자를 이만큼 키운다)와 줄여도 되는 비(1.6 mm) */
const TEXT = 2.5;
const LEAST = 0.64;
/** 용지 끝에서 테두리까지, 테두리 안쪽의 여백, 표제란의 너비와 높이 */
const EDGE = 10;
const INSET = 3;
const TITLE = [190, 17] as const;
/** 표제란의 왼쪽에 더 적을 것을 놓을 가장 좁은 띠와 가장 넓은 띠, 띠가 없을 때 더하는 줄의 높이, 로고의 가장 넓은 너비(95차) */
const SIDE = [65, 130] as const;
const FOOT = 9;
const MARK = 45;
/** 재질 줄의 높이와 견본의 크기 */
const ROW = 5;
const CHIP = [7, 3] as const;
/** 굵기(mm): 자른 것 · 자른 창과 문 · 그 밖 */
const [HEAVY, FINE, THIN] = [0.35, 0.18, 0.13];
/** 입면도의 땅을 자른 선(105차). DXF도 같다(dxf.ts FACADE_WEIGHTS) */
const EARTH = 0.5;
const SOLID = /^Ifc(Wall|Column|Slab|Beam|Footing|Pile|Roof|Stair|Ramp|Site|Geo)/;
/** 채움의 짙기: 한 덩어리로 그린 것, 재질마다의 것 */
const BODY = 0.85;
const TONES = [0.92, 0.72, 0.55, 0.82, 0.64];
/** 겹친 파일의 자른 것 · 자른 창과 문의 굵기와, 자른 선 · 그 밖의 선의 회색 */
const OVER = { heavy: 0.25, fine: 0.13, tint: 0.45, faint: 0.6 };
const DASHED = [2, 1];
const CHAIN = [8, 1.5, 1.5, 1.5];

/** 건축 스케일(1인치가 몇 피트인지에서 나온 분모)과 그 이름의 분수 */
const ARCH: readonly (readonly [number, string])[] = [[4, '3'], [8, '1 1/2'], [12, '1'], [16, '3/4'], [24, '1/2'], [32, '3/8'], [48, '1/4'], [64, '3/16'], [96, '1/8'], [128, '3/32'], [192, '1/16']];
const CIVIL = [120, 240, 360, 480, 600, 720];
/** 흔한 축척의 분모를 큰 축척부터(끝이 없다) */
export function* scales(feet: boolean): Generator<number> {
  if (feet) yield* [1, 2, ...[...ARCH.map(([n]) => n), ...CIVIL].sort((a, b) => a - b)];
  for (let ten = feet ? 10 : 1; ; ten *= 10) yield* (feet ? CIVIL : [1, 2, 3, 4, 5, 6]).map((n) => n * ten);
}
/** 창에서 고를 축척: 1:10부터 1:6000까지 */
export function scaleList(feet: boolean): number[] {
  const out: number[] = [];
  for (const n of scales(feet)) {
    if (n > 7200) break;
    if (n >= 10) out.push(n);
  }
  return out;
}
export const scaleText = (n: number, feet: boolean): string => {
  const inch = feet && (ARCH.find(([k]) => k === n)?.[1] ?? '');
  return inch ? `1:${n} (${inch}" = 1'-0")` : feet && n % 12 === 0 ? `1:${n} (1" = ${n / 12}')` : `1:${n}`;
};

/** 고른 용지를 놓을 수 있는 방향들 */
export const papersOf = ({ paper, way, titled }: Pick<SheetAsk, 'paper' | 'way' | 'titled'>): Paper[] => {
  const [name, a, b] = PAPERS.find(([n]) => n === paper) ?? PAPERS[1]!;
  const laid = (w: number, h: number): Paper => ({ name, w, h, ...(titled && w - 2 * EDGE - TITLE[0] < SIDE[0] ? { foot: FOOT } : {}) });
  return [...(way === 'tall' ? [] : [laid(a, b)]), ...(way === 'wide' ? [] : [laid(b, a)])];
};
/** 나눠 하는 일(76차): 쉬어도 되는 자리에서 그냥 멈추고, 기다릴 것이 있으면 그 약속을 준다. 기다릴 것이 없는 셈(plancut.ts Paced)도 그대로 이어 부른다 */
export type Steps<T> = Generator<Promise<void> | undefined, T, void>;
/** 이 용지와 축척에 놓아 본다: 놓은 것, 글자까지는 들어가지 않으면 null, 선부터 들어가지 않으면 undefined */
export type Lay<T> = (paper: Paper, scale: number, sized: Sized) => Steps<T | null | undefined>;
/** 고른 대로 놓은 것. 들어가지 않으면 null. 글자가 자리를 다 쓰면(긴 층 이름) 더 줄여도 들지 않으므로, 선이 들어간 뒤로 열두 단까지만 본다 */
export function* fitting<T extends Placed>(ask: SheetAsk, feet: boolean, lay: Lay<T>): Steps<T | null> {
  let best: T | null = null;
  for (const paper of papersOf(ask)) {
    let tries = 0;
    for (const scale of ask.scale ? [ask.scale] : scales(feet)) {
      const got = yield* lay(paper, scale, ask);
      if (got && (!best || got.scale < best.scale)) best = got;
      if (got || (got === null && ++tries > 12)) break;
    }
  }
  return best;
}
/** 고른 축척으로 들어가지 않을 때: 그 용지에 들어가는 가장 큰 축척으로 놓은 것과, 그 축척으로 들어가는 가장 작은 용지에 놓은 것(없으면 null). 용지는 같은 계열(A · 북미)에서 먼저 찾는다 */
export function* others<T extends Placed>(ask: SheetAsk, feet: boolean, lay: Lay<T>): Steps<{ smaller: T | null; larger: T | null }> {
  const iso = /^A\d$/.test(ask.paper);
  let larger: T | null = null;
  if (ask.scale) for (const [paper] of [true, false].flatMap((same) => PAPERS.filter(([n]) => (/^A\d$/.test(n) === iso) === same))) larger ??= yield* fitting({ ...ask, paper, way: '' }, feet, lay);
  return { smaller: yield* fitting({ ...ask, scale: 0 }, feet, lay), larger };
}
/** 쉬지 않고 끝까지 */
export function finish<T>(steps: Steps<T>): T {
  for (;;) {
    const s = steps.next();
    if (s.done) return s.value;
  }
}
/** 채움: 짙기와, 그 위에 긋는 빗금의 방향들과 사이(mm) */
interface Fill {
  tone: number;
  slopes: readonly (1 | -1)[];
  gap: number;
}
/** 재질마다의 채움 */
const fillOf = (i: number): Fill => ({ tone: TONES[i % TONES.length]!, slopes: ([[], [1], [-1]] as const)[Math.floor(i / TONES.length) % 3]!, gap: 1.2 });
/** 파일마다의 채움(i째 — 0이 처음 연 파일). 겹친 파일은 빗금의 방향과 사이로 여섯까지 가른다 */
const fileFill = (i: number): Fill => (i ? { tone: 1, slopes: ([[1], [-1], [1, -1]] as const)[(i - 1) % 3]!, gap: i % 6 && i % 6 < 4 ? 1.2 : 2.4 } : { tone: BODY, slopes: [], gap: 1.2 });

/** 도면 아래에 적는 이름들(파일 · 재질)을 놓은 줄들: [번호, 줄의 왼쪽에서 잰 자리] */
const legendOf = (type: Type, names: readonly string[], paper: Paper): { i: number; x: number; row: number }[] => {
  const w = paper.w - 2 * (EDGE + INSET);
  let [x, row] = [0, 0];
  return names.map((name, i) => {
    const wide = CHIP[0] + 1.5 + Math.min(type.wide(name) * 2, w - CHIP[0] - 1.5) + 5;
    if (x && x + wide - 5 > w) [x, row] = [0, row + 1];
    const at = { i, x, row };
    x += wide;
    return at;
  });
};
/** 이 용지에서 이름들이 차지하는 줄의 수 */
export const rowsOf = (type: Type, names: readonly string[], paper: Paper): number => (names.length ? legendOf(type, names, paper).at(-1)!.row + 1 : 0);

/** 도면 하나를 종이에 놓는 것. 본 축척은 기억한다 */
export class Sheet {
  /** 피트 · 인치 파일인지(축척의 목록과 눈금 막대) */
  static feet(toMetre: number): boolean {
    return !measured(toMetre);
  }
  /** 이 축척에서 종이의 mm로 같은 글자 */
  static pen(type: Type, scale: number): Lettering {
    return { size: (scale / 100) * (TEXT / 2), wide: (s) => type.wide(s), least: LEAST, told: type.told };
  }
  private readonly feet: boolean;
  private readonly type: Type;
  private readonly pen: (scale: number) => Lettering;
  private readonly laid = new Map<string, Dressed>();
  /** 글자를 종이에 맞추기 전의 도면(선과 해치를 보는 데만 쓴다) */
  readonly plan: PlanCut;
  /** 켜를 나눠 그린 도면의 재질들 */
  readonly mats: readonly string[];
  /** 겹친 파일도 그린 도면의 파일들(차례 — 0이 처음 연 파일)과, 도면 아래에 적을 이름들: 파일들, 그다음 재질들 */
  private readonly files: readonly number[];
  readonly names: readonly string[];
  /** pen은 글자를 그리는 것. 여러 쪽이 글꼴을 나눠 쓰면 그 Type */
  constructor(
    private readonly drawing: Drawing,
    private readonly info: SheetInfo,
    pen: Inker | Type | null,
    plan = drawing.dress(false, { ...PLAIN }).plan,
  ) {
    this.feet = Sheet.feet(info.unit.toMetre);
    this.type = pen instanceof Type ? pen : new Type(pen);
    this.pen = (scale) => Sheet.pen(this.type, scale);
    this.plan = plan;
    this.mats = [...new Set((this.plan.fills ?? []).flatMap((e) => (e.mat === undefined ? [] : [e.mat])))].sort();
    const over = this.plan.files ? [...filesIn(this.plan)].sort((a, b) => a - b) : [];
    this.files = over.length ? [0, ...over] : [];
    this.names = [...this.files.map((i) => (i ? this.plan.files![i - 1]! : info.file)), ...this.mats];
  }
  /** 브라우저가 글자를 그리지 못해 유니코드 번호로 적은 글이 있다 */
  get coded(): boolean {
    return this.type.coded;
  }

  /** 앞 판과 달라진 데가 있는지(90차) */
  get changed(): boolean {
    return !!this.drawing.changed;
  }
  /** 글자와 치수를 뺀 도면의 범위 */
  get bare(): Bounds {
    return this.drawing.bare;
  }
  /** 이 축척에서 글자와 치수를 놓은 것 */
  *dress(scale: number, sized: boolean, inside = false, tags = false): Steps<Dressed> {
    const key = `${scale} ${sized} ${inside} ${tags}`;
    let d = this.laid.get(key);
    if (!d) this.laid.set(key, (d = yield* this.drawing.dressing(sized, this.pen(scale), inside, tags)));
    return d;
  }
  /** 종이에 놓지 않은, 1:100의 글자를 놓은 도면(85차 — 여러 입면도를 DXF로) */
  *loose(sized: boolean): Steps<Dressed> {
    return yield* this.drawing.dressing(sized);
  }
  /** 도면 단위 하나(m 배율 k)가 종이의 몇 mm인지 */
  static unit(k: number, scale: number): number {
    return ((k > 0 && Number.isFinite(k) ? k : 1) * 1000) / scale;
  }
  private unit(scale: number): number {
    return Sheet.unit(this.info.unit.toMetre, scale);
  }
  /** 재질 줄이 rows개일 때 도면을 놓을 자리(왼쪽 아래와 크기, mm) */
  static area(p: Paper, rows: number): { x: number; y: number; w: number; h: number } {
    const y = EDGE + TITLE[1] + (p.foot ?? 0) + INSET + (rows ? rows * ROW + 2 : 0);
    return { x: EDGE + INSET, y, w: p.w - 2 * (EDGE + INSET), h: p.h - EDGE - INSET - y };
  }
  /** 범위 b가 그 자리에 들어가지 않는지(mm는 도면 단위 하나의 종이 길이) */
  static over(b: Bounds, { w, h }: { w: number; h: number }, mm: number): boolean {
    return (b[2] - b[0]) * mm > w + 1e-6 || (b[3] - b[1]) * mm > h + 1e-6;
  }
  private *lay(paper: Paper, scale: number, sized: Sized): Steps<Laid | null | undefined> {
    const room = Sheet.area(paper, rowsOf(this.type, this.names, paper));
    // 이름만으로 용지가 차면 어느 축척으로도 놓지 못한다
    if (!(room.h > 0)) return null;
    const mm = this.unit(scale);
    if (Sheet.over(this.bare, room, mm)) return undefined;
    const d = yield* this.dress(scale, sized.sized, sized.inside, sized.tags);
    const b = d.plan.bounds!;
    return Sheet.over(b, room, mm) ? null : { ...d, paper, scale, size: [(b[2] - b[0]) * mm, (b[3] - b[1]) * mm] };
  }
  /** 고른 대로 놓은 것(fitting) */
  place(ask: SheetAsk): Laid | null {
    return finish(fitting<Laid>(ask, this.feet, (...p) => this.lay(...p)));
  }
  /** 고른 축척으로 들어가지 않을 때 권할 것(others) */
  other(ask: SheetAsk): { smaller: Laid | null; larger: Laid | null } {
    return finish(others<Laid>(ask, this.feet, (...p) => this.lay(...p)));
  }

  pdf(at: Laid): string {
    return pdfFile(this.page(at), this.name, this.type.fonts);
  }
  /** 뷰어의 제목에 보일 이름 */
  get name(): string {
    return `${this.info.file} - ${this.info.title}`;
  }
  /** 쪽 하나. among은 한 파일에 묶을 때 다른 쪽들과 맞추는 것 */
  page(at: Leafed, among?: Among): Page {
    const page = new Page(at.paper.w, at.paper.h);
    this.border(page, at, among);
    const { x, y, middle: [cx, cy], mm } = this.seat(at, among);
    this.draw(page, at.plan, (u, v) => [x + (u - cx) * mm, y + (v - cy) * mm], mm, among?.tones ?? this.mats);
    return page;
  }
  /** 테두리와 표제란, 도면 아래의 이름들만(87차 — DXF의 배치에도 같은 것을 적는다) */
  border(page: Page | Scribe, at: Leafed, among?: Among): void {
    this.frame(page, at, among?.tones ?? this.mats, among?.leaf, among?.rows === 0);
  }
  /** 도면을 놓는 자리: 종이에서의 가운데와 크기(mm), 그 가운데에 놓이는 도면의 점, 도면 단위 하나의 종이 길이(mm) */
  seat(at: Leafed, among?: Among): { x: number; y: number; w: number; h: number; middle: readonly [number, number]; mm: number } {
    const { x, y, w, h } = Sheet.area(at.paper, among?.rows ?? rowsOf(this.type, this.names, at.paper));
    const b = at.plan.bounds!;
    return { x: x + w / 2, y: y + h / 2, w, h, middle: among?.middle ?? [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], mm: this.unit(at.scale) };
  }

  /** 도면. 뒤에 그린 것이 위에 놓인다 */
  private draw(page: Page, d: PlanCut, go: (x: number, y: number) => [number, number], mm: number, tones: readonly string[]): void {
    const on = (p: readonly number[]): number[] => {
      const out: number[] = [];
      for (let i = 0; i + 1 < p.length; i += 2) out.push(...go(p[i]!, p[i + 1]!));
      return out;
    };
    const lines = (list: readonly PlanLine[] | undefined): void => {
      for (const l of list ?? []) page.poly(on(l.points), l.closed);
    };
    /** 글의 자리를 비운다: 뒤에 있는 선이 글을 지나지 않게 */
    const blank = (list: readonly TextLine[]): void => {
      page.pen(THIN, [], 1);
      for (const l of list) {
        const a = ((l.turn ?? 0) * Math.PI) / 180;
        const [c, s, u, v] = [Math.cos(a), Math.sin(a), (l.width * mm) / 2 + 0.3, (l.height * mm) / 2 + 0.4];
        const [x, y] = go(l.x, l.y);
        page.fill([[[-u, -v], [u, -v], [u, v], [-u, v]].flatMap(([p, q]) => [x + p! * c - q! * s, y + p! * s + q! * c])]);
      }
    };
    // 사진(103차)은 맨 밑에: 칸의 선이 그 위에 놓인다
    for (const { photo, box: [x, y, w, h] } of d.photos ?? []) page.picture(photo, [...go(x, y), w * mm, h * mm]);
    const said = (d.rooms ?? []).flatMap((e) => e.lines);
    const grids = d.grids ?? [];
    /** 처음 연 파일의 것과 겹친 파일의 것. 표에는 겹친 파일이 없다: 겹친 파일에서 센 종류의 그림도 다른 것과 같다(87차 — 그 그림이 빠졌다) */
    const parted = <T extends { id: number }>(list: readonly T[] | undefined): [T[], T[]] => (d.files ? [(list ?? []).filter((e) => !fileOf(e.id)), (list ?? []).filter((e) => fileOf(e.id))] : [[...(list ?? [])], []]);
    const [beyond, overBeyond] = parted(d.beyond);
    const [fills, overFills] = parted(d.fills);
    const [above, overAbove] = parted(d.overhead);
    const [cuts, overCuts] = parted(d.elements);
    const notes = [...grids.flatMap((e) => [...e.tags, ...(e.dims?.texts ?? [])]), ...(d.dims?.texts ?? []), ...(d.inner?.texts ?? []), ...(d.tags ?? []).flatMap((e) => e.texts), ...(d.signs ?? []).flatMap((e) => e.texts), ...(d.levels?.texts ?? [])];

    /** 해치. 입면도에서는 보이는 모서리의 밑에 놓는다(110차) */
    const hatch = (): void => {
      for (const e of [...fills, ...overFills.filter((x) => !x.twin)]) {
        const fill = e.look ? { tone: e.look.tone, slopes: [], gap: 1 } : e.mat === undefined ? fileFill(d.files ? fileOf(e.id) : 0) : fillOf(tones.indexOf(e.mat));
        for (const r of e.regions) this.region(page, r.map(on), fill);
        if (e.look?.strokes.length) page.pen(THIN);
        for (const l of e.look?.strokes ?? []) page.poly(on(l));
      }
    };
    if (d.facade) hatch();
    const rims = (list: typeof beyond, on: boolean): PlanLine[] => list.flatMap((e) => e.lines.filter((l) => !!l.rim === on));
    if (overBeyond.length) page.pen(THIN, [], OVER.faint);
    lines(rims(overBeyond, false));
    // 입면도에서는 보이는 모서리가 도면의 선이다(85차). 윤곽은 굵게(105차)
    if (d.facade) page.pen(FINE);
    else page.pen(THIN, [], 0.35);
    lines(rims(beyond, false));
    if (d.facade) {
      if (overBeyond.length) page.pen(OVER.heavy, [], OVER.tint);
      lines(rims(overBeyond, true));
      page.pen(HEAVY);
      lines(rims(beyond, true));
    }
    if (said.length) blank(said);
    if (!d.facade) hatch();
    if (overAbove.length) page.pen(THIN, DASHED, OVER.faint);
    for (const e of overAbove) lines(e.lines);
    page.pen(THIN, DASHED, 0.35);
    for (const e of above) lines(e.lines);
    page.pen(THIN);
    for (const e of d.swings ?? []) {
      lines((e.marks ?? []).flat());
      for (const l of e.leaves) {
        page.poly(on([...l.hinge, ...l.tip]));
        page.arc(go(...l.hinge), l.radius * mm, l.from, (l.to - l.from + 360) % 360);
      }
    }
    for (const e of [...(d.climbs ?? []), ...(d.seams ?? [])]) lines(e.lines);
    if (overCuts.length)
      for (const heavy of [false, true]) {
        page.pen(heavy ? OVER.heavy : OVER.fine, [], OVER.tint);
        for (const e of overCuts) if (SOLID.test(e.layer) === heavy) lines(e.lines);
      }
    for (const heavy of [false, true]) {
      page.pen(heavy ? (d.facade ? EARTH : HEAVY) : FINE);
      for (const e of cuts) if (SOLID.test(e.layer) === heavy) lines(e.lines);
    }
    if (d.ceiling?.length) {
      const [own, over] = parted(d.ceiling);
      for (const [list, tint] of [[over, OVER.tint], [own, 0]] as const) {
        page.pen(THIN, DASHED, tint);
        for (const e of list) lines(e.under);
        page.pen(tint ? OVER.heavy : FINE, [], tint);
        for (const e of list) lines(e.lines);
      }
      if (said.length) blank(said);
    }
    page.pen(THIN, CHAIN, 0.2);
    for (const e of grids) lines(e.lines);
    // 비켜 갈 자리가 없던 방의 글(90차): 파선과 문 열림과 축선도 지나지 않게
    const over = (d.rooms ?? []).flatMap((e) => (e.over ? e.lines : []));
    if (over.length) blank(over);
    if (notes.length) blank(notes);
    page.pen(THIN);
    for (const e of grids) lines([...(e.leads ?? []), ...(e.dims?.lines ?? [])]);
    lines(d.dims?.lines);
    lines(d.inner?.lines);
    for (const e of [...(d.tags ?? []), ...(d.signs ?? []).filter((x) => !x.bold)]) lines(e.lines);
    // 나가는 길(96차)
    const ways = (d.signs ?? []).filter((x) => x.bold);
    if (ways.length) {
      page.pen(HEAVY);
      for (const e of ways) lines(e.lines);
      page.pen(THIN);
    }
    lines(d.levels?.lines);
    for (const l of [...said, ...notes]) this.type.draw(page, l.text, go(l.x, l.y), l.height * mm, { mid: true, turn: l.turn });
    // 앞 판과 달라진 곳(90차): 굵은 구름과 속을 비운 세모의 번호, 빠진 것은 굵은 파선
    if (d.lost?.length) page.pen(OVER.heavy, DASHED);
    lines(d.lost);
    if (!d.clouds?.length) return;
    page.pen(HEAVY);
    for (const c of d.clouds) lines(c.lines.slice(0, -1));
    page.pen(FINE, [], 1);
    for (const c of d.clouds) page.fill([on(c.lines.at(-1)!.points)]);
    page.pen(FINE);
    for (const c of d.clouds) {
      lines(c.lines.slice(-1));
      this.type.draw(page, c.text.text, go(c.text.x, c.text.y), c.text.height * mm, { mid: true });
    }
  }
  /** 채움 하나(종이의 고리들) */
  private region(page: Page | Scribe, rings: readonly (readonly number[])[], { tone, slopes, gap }: Fill): void {
    page.pen(THIN, [], tone);
    page.fill(rings);
    for (const slope of slopes) page.shade(rings, slope, gap, 0.1);
  }

  /** 테두리 · 표제란 · 파일과 재질의 이름 */
  private frame(page: Page | Scribe, { paper, scale }: Pick<Laid, 'paper' | 'scale'>, tones: readonly string[], leaf?: Among['leaf'], nameless = false): void {
    const { type, info } = this;
    const [x1, y0] = [paper.w - EDGE, EDGE];
    const [left, top, half] = [x1 - TITLE[0], y0 + TITLE[1], y0 + TITLE[1] / 2];
    page.pen(HEAVY);
    page.poly([EDGE, y0, x1, y0, x1, paper.h - EDGE, EDGE, paper.h - EDGE], true);
    page.poly([left, y0, left, top, x1, top]);
    page.pen(THIN);
    const right = x1 - (info.north ? 16 : 0);
    page.line([left, half], [right, half]);
    if (info.north) {
      page.line([right, y0], [right, top]);
      this.compass(page, [right + 8, half], info.north);
    }
    /** 칸 하나: 이름표와 값 */
    const cell = (x: number, y: number, wide: number, label: string, value: string): void => {
      if (x > left) page.line([x, y], [x, y + TITLE[1] / 2]);
      type.draw(page, label, [x + 1.5, y + 6], 1.5);
      type.draw(page, type.fit(value, (wide - 3) / 2.2), [x + 1.5, y + 1.9], 2.2);
    };
    const [last, end] = ((x) => [x, x - (info.no ? 22 : 0)] as const)(right - (leaf ? 16 : 0));
    const mid = left + Math.round((end - left) / 2);
    cell(left, half, mid - left, uiText('파일'), info.file);
    cell(mid, half, end - mid, uiText('도면'), info.title);
    if (info.no) cell(end, half, 22, uiText('도면 번호'), info.no);
    if (leaf) cell(last, half, 16, uiText('쪽'), leaf.join('/'));
    let x = left;
    for (const [wide, label, value] of [[this.feet ? 38 : 22, uiText('축척'), info.table ? '-' : scaleText(scale, this.feet)], [16, uiText('용지'), paper.name], [24, uiText('날짜'), info.date], [20, uiText('치수 단위'), isFoot(info.unit.toMetre) ? `ft-in (1/${FINEST}")` : info.unit.name]] as const) {
      cell(x, y0, wide, label, value);
      x += wide;
    }
    page.line([x, y0], [x, half]);
    if (!info.table) this.ruler(page, [x + 3, y0 + 3], right - x - 6, scale);
    if (info.more) this.more(page, paper, info.more, left, top);
    const roof = top + (paper.foot ?? 0);
    const { w } = Sheet.area(paper, 0);
    legendOf(type, nameless ? [] : this.names, paper).forEach(({ i, x: at, row }) => {
      const file = this.files[i];
      const mat = this.names[i]!;
      const [u, v] = [EDGE + INSET + at, roof + INSET + row * ROW];
      const box = [u, v, u + CHIP[0], v, u + CHIP[0], v + CHIP[1], u, v + CHIP[1]];
      // DXF의 배치에서는 그 도면층의 색이다
      if ('chip' in page) page.chip(box, file ?? mat);
      else {
        this.region(page, [box], file === undefined ? fillOf(tones.indexOf(mat)) : fileFill(file));
        if (file === undefined) page.pen(THIN);
        else page.pen(file ? OVER.heavy : HEAVY, [], file ? OVER.tint : 0);
        page.poly(box, true);
        if (file) page.pen(THIN);
      }
      type.draw(page, type.fit(mat, (w - CHIP[0] - 1.5) / 2), [u + CHIP[0] + 1.5, v + 0.5], 2);
    });
  }
  /** 로고 · 공사 이름 · 설계자(95차): 표제란의 왼쪽 띠에 두 줄로, 띠가 없으면 표제란 위의 한 줄에 */
  private more(page: Page | Scribe, paper: Paper, { work, author, logo }: TitleMore, left: number, top: number): void {
    const { type } = this;
    const right = paper.w - EDGE;
    const foot = paper.foot ?? 0;
    const [x0, x1, y0, y1] = foot ? [left, right, top, top + foot] : [Math.max(EDGE, left - SIDE[1]), left, EDGE, top];
    page.pen(HEAVY);
    page.poly(foot ? [x0, y0, x0, y1, x1, y1] : [x0, EDGE, x0, y1, x1, y1]);
    page.pen(THIN);
    let from = x0;
    if (logo) {
      const room = y1 - y0 - 2;
      // 띠가 좁으면 로고를 줄여 이름의 자리를 남긴다
      const k = Math.min(room / logo.h, Math.min(MARK, 0.3 * (x1 - x0)) / logo.w);
      const [x, y] = [x0 + 2, (y0 + y1 + logo.h * k) / 2];
      page.fill(logo.rings.map((r) => r.map((v, i) => (i % 2 ? y - v * k : x + v * k))), true);
      from = x + logo.w * k + 2;
      if (work || author) page.line([from, y0], [from, y1]);
    }
    const cells = ([['공사 이름', work], ['설계자', author]] as const).flatMap(([label, value]) => (value ? [{ label, value }] : []));
    const [wide, high] = foot ? [(x1 - from) / (cells.length || 1), foot] : [x1 - from, (y1 - y0) / (cells.length || 1)];
    cells.forEach(({ label, value }, i) => {
      const [x, y] = foot ? [from + i * wide, y0] : [from, y1 - (i + 1) * high];
      if (i) page.line(foot ? [x, y0] : [x, y + high], foot ? [x, y1] : [x1, y + high]);
      const mid = y + high / 2;
      type.draw(page, uiText(label), [x + 1.5, mid + 1.6], 1.5);
      // 긴 이름은 1.6 mm까지 줄여 보고, 그래도 넘치면 가운데를 줄인다
      const size = Math.max(1.6, Math.min(2.2, (wide - 3) / type.wide(value)));
      type.draw(page, type.fit(value, (wide - 3) / size), [x + 1.5, mid - 2.5], size);
    });
  }
  /** 방위: 북쪽을 가리키는 화살과 N */
  private compass(page: Page | Scribe, [x, y]: readonly [number, number], [u, v]: readonly [number, number]): void {
    const l = Math.hypot(u, v);
    const at = (along: number, side: number): number[] => [x + (u * along - v * side) / l, y + (v * along + u * side) / l];
    const [tip, west, tail, east] = [at(3.6, 0), at(-3.6, 1.8), at(-2.4, 0), at(-3.6, -1.8)];
    page.fill([[...tip, ...west, ...tail]]);
    page.poly([...tip, ...east, ...tail], true);
    this.type.draw(page, 'N', at(5.6, 0) as [number, number], 2, { mid: true });
  }
  /** 눈금 막대: 실제 길이와 종이의 길이를 함께 적어, 뽑은 종이를 자로 재어 볼 수 있다 */
  private ruler(page: Page | Scribe, [x, y]: readonly [number, number], room: number, scale: number): void {
    const unit = this.feet ? 304.8 : 1000;
    const most = Math.min(60, room - 34);
    let [step, ten] = [1, 10 ** Math.floor(Math.log10((most * scale) / unit))];
    for (const n of [1, 2, 5]) if ((n * ten * unit) / scale <= most) step = n;
    const long = Number((step * ten).toPrecision(1));
    const wide = (long * unit) / scale;
    const parts = step === 2 ? 4 : 5;
    page.poly([x, y, x + wide, y, x + wide, y + 1.4, x, y + 1.4], true);
    page.fill(Array.from({ length: (parts + 1) >> 1 }, (_, i) => [2 * i, 2 * i + 1].map((n) => x + (wide * n) / parts)).map(([a, b]) => [a!, y, b!, y, b!, y + 1.4, a!, y + 1.4]));
    const real = this.feet ? `${long} ft` : long >= 1 ? `${long} m` : `${Number((long * 1000).toPrecision(1))} mm`;
    const inch = this.feet && scale % 4 === 0 && (scale % 12 === 0 || ARCH.some(([n]) => n === scale));
    this.type.draw(page, `${real} = ${inch ? `${Number((wide / 25.4).toFixed(3))} in` : `${Number(wide.toFixed(2))} mm`}`, [x + wide + 2, y - 0.2], 1.8);
  }
}
