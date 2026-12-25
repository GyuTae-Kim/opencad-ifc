/**
 * 도면 묶음의 「바뀐 곳의 목록」(90차, 순수 — DOM 없음): 구름의 번호마다 어느 도면의 무엇이 어떻게 달라졌는지. 무엇을 적을지는 drawset.ts가 모으고, 테두리와 표제란은 sheet.ts, 도면 목록은 indexsheet.ts.
 *
 * - 번호는 묶음의 모든 쪽에서 하나로 이어진다. 한 구름에 여럿이 들면 같은 까닭끼리 한 줄로 묶는다
 * - 도면에 보이지 않는 것(속성만 달라진 것, 넣지 않은 층의 것, 절단면에 닿지 않는 것)은 번호 없이 끝에 적는다: 두 판에서 달라진 것은 하나도 빠지지 않는다
 * - 글은 줄이지 않고 꺾는다. 한 쪽보다 긴 줄은 나눠 다음 쪽에 이어 적는다
 */
import type { Row } from './compare';
import { fmtCount } from './format';
import { JoineryBoard, wrapped } from './joinerysheet';
import type { Page, PageLink, Scribe } from './pdf';
import type { Type } from './pdftext';
import { howOf } from './revision';
import { uiText } from './screen';
import type { PlanCut } from './plancut';
import { Sheet, type Among, type Leafed, type Paper, type SheetInfo } from './sheet';

/** 목록의 줄 하나. to는 도면 목록에서 그 도면의 차례 */
export interface ChangeItem {
  no?: number;
  sheet: string;
  what: string;
  how: string;
  to?: number;
}
/** 줄들을 까닭이 같은 것끼리: 무엇인지는 셋까지 이름을 적고 나머지는 센다 */
export function grouped(rows: readonly Row[], at: Iterable<number>): { what: string; how: string; moved: boolean }[] {
  const by = new Map<string, Row[]>();
  for (const i of at) ((r) => ((k) => by.get(k)?.push(r) ?? by.set(k, [r]))(howOf(r)))(rows[i]!);
  return [...by].map(([how, list]) => {
    const names = list.slice(0, 3).map((r) => [r.cls, r.name].filter(Boolean).join(' '));
    // 이름이 없는 것끼리는 한 번만 적는다
    const said = [...new Set(names)];
    return { what: `${said.join(', ')}${list.length > said.length ? ` ${uiText(`모두 ${fmtCount(list.length)}개`)}` : ''}`, how, moved: list[0]!.diffs.some((d) => d.kind === 'place') };
  });
}

const TEXT = 2.5;
const LINE = 4;
const ROW = 2.6;
const PAD = 2;
const HEAD = 9;
/** 표의 가장 넓은 너비와 번호 · 도면 · 달라진 것의 칸의 너비(mm) */
const WIDE = 270;
const [NO, SHEET] = [14, 20];
type Item = { y: number; high: number } & ({ cells: string[][]; to?: number } | { note: string[] } | { title: true });

export class ChangeSheet {
  readonly pages: Item[][] = [[]];
  private readonly wide: number;
  private readonly what: number;
  /** 용지가 너무 작으면 null. unseen은 도면에 보이지 않는 것들 */
  static of(type: Type, paper: Paper, items: readonly ChangeItem[], unseen: readonly ChangeItem[], notes: readonly string[]): ChangeSheet | null {
    const sheet = new ChangeSheet(type, paper);
    return sheet.fill(items, unseen, notes) ? sheet : null;
  }
  private constructor(
    private readonly type: Type,
    private readonly paper: Paper,
  ) {
    this.wide = Math.min(WIDE, Sheet.area(paper, 0).w);
    this.what = (this.wide - NO - SHEET) * 0.38;
  }
  private fill(items: readonly ChangeItem[], unseen: readonly ChangeItem[], notes: readonly string[]): boolean {
    const { h } = Sheet.area(this.paper, 0);
    const say = (s: string, w: number): string[] => (s ? wrapped(s, w / TEXT, (t) => this.type.wide(t)) : []);
    let y = HEAD;
    /** 한 줄에 놓을 수 있는 글줄의 수 */
    const most = Math.floor((h - HEAD - 2 * ROW - 2 * LINE) / LINE);
    if (most < 1) return false;
    let table = false;
    const put = (item: Item): void => {
      if (y + item.high > h) {
        this.pages.push([]);
        y = 0;
        if (table && 'cells' in item) (this.pages.at(-1)!.push({ title: true, y, high: ROW + LINE }), (y += ROW + LINE));
      }
      this.pages.at(-1)!.push({ ...item, y });
      y += item.high;
    };
    const rows = (list: readonly ChangeItem[]): void => {
      put({ title: true, y, high: ROW + LINE });
      table = true;
      for (const { no, sheet, what, how, to } of list) {
        const cells = [[no === undefined ? '' : String(no)], [sheet], say(what, this.what - 2 * PAD), say(how, this.wide - NO - SHEET - this.what - 2 * PAD)];
        const n = Math.max(1, ...cells.map((c) => c.length));
        for (let i = 0; i < n; i += most) {
          const part = cells.map((c, j) => (j < 2 ? (i ? [] : c) : c.slice(i, i + most)));
          put({ cells: part, y, high: ROW + Math.max(1, ...part.map((c) => c.length)) * LINE, ...(to === undefined ? {} : { to }) });
        }
      }
      table = false;
      y += LINE;
    };
    const line = (s: string): void => ((note) => put({ note, y, high: note.length * LINE + 1.5 }))(say(s, this.wide));
    if (items.length) rows(items);
    else line(uiText('이 파일의 도면과 표에서 달라진 곳이 없습니다.'));
    if (unseen.length) {
      line(uiText('이 파일의 도면에는 보이지 않는 달라진 것(속성만 달라진 것, 넣지 않은 층의 것, 절단면에 닿지 않는 것)'));
      rows(unseen);
    }
    notes.forEach(line);
    return true;
  }
  /** i째 쪽에 그린다. pageOf는 도면마다 그 첫 쪽의 차례(0부터) */
  draw(page: Page | Scribe, i: number, pageOf: (row: number) => number): PageLink[] {
    const { type, wide } = this;
    const { x, y: low, h } = Sheet.area(this.paper, 0);
    const top = low + h;
    const edges = [0, NO, NO + SHEET, NO + SHEET + this.what, wide].map((v) => x + v);
    const links: PageLink[] = [];
    page.pen(0.13);
    if (!i) type.draw(page, uiText('바뀐 곳의 목록'), [x, top - 5], 4);
    for (const item of this.pages[i]!) {
      const { y, high } = item;
      if ('note' in item) {
        item.note.forEach((s, j) => type.draw(page, s, [x, top - y - (j + 0.75) * LINE], TEXT));
        continue;
      }
      const cells = 'title' in item ? ['번호', '도면', '달라진 것', '어떻게 달라졌는지'].map((s) => [uiText(s)]) : item.cells;
      for (const e of edges) page.line([e, top - y], [e, top - y - high]);
      for (const at of [y, y + high]) page.line([x, top - at], [x + wide, top - at]);
      cells.forEach((l, k) => l.forEach((s, j) => type.draw(page, s, [edges[k]! + PAD, top - y - ROW / 2 - (j + 1) * LINE + (LINE - TEXT) / 2], TEXT)));
      if ('to' in item && item.to !== undefined) links.push({ box: [x, top - y - high, x + wide, top - y], to: pageOf(item.to) });
    }
    return links;
  }
}
/** 목록의 쪽을 놓을 빈 종이(96차 — 도면이나 표 하나만 저장할 때 끝에 붙인다). leaf는 쪽 번호와 쪽의 수 */
export function blankLeaf(type: Type, paper: Paper, info: SheetInfo, leaf: readonly [number, number]): { sheet: Sheet; at: Leafed; among: Among } {
  const plan: PlanCut = { z: 0, axis: 1, at: 0, elements: [], bounds: [0, 0, 0, 0], signs: [] };
  return { sheet: new Sheet(JoineryBoard.drawing(plan, info.unit.toMetre), { ...info, table: true }, type, plan), at: { paper, scale: 100, plan }, among: { tones: [], rows: 0, middle: [0, 0], leaf } };
}
/** 목록을 CSV의 줄들로 */
export const changesCsv = (items: readonly ChangeItem[], unseen: readonly ChangeItem[]): (string | number)[][] => [
  ['번호', '도면', '달라진 것', '어떻게 달라졌는지'].map(uiText),
  ...items.map((i) => [i.no ?? '', i.sheet, i.what, i.how]),
  ...unseen.map((i) => ['', uiText('(도면에 보이지 않음)'), i.what, i.how]),
];
