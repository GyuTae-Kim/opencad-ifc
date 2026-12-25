/**
 * 도면 묶음의 첫 쪽 「도면 목록」(84차, 순수 — DOM 없음): 도면마다 번호 · 이름 · 축척 · 쪽과, 번호를 읽는 법. 묶음을 짓는 것은 drawset.ts, 테두리와 표제란은 sheet.ts.
 *
 * - 줄의 높이는 이름의 길이로만 정한다: 목록이 몇 쪽인지 먼저 알아야 다른 도면의 쪽 번호가 정해진다
 * - 이름은 줄이지 않고 꺾는다. 넘치면 다음 쪽에 머리줄을 다시 적는다
 * - 줄마다 그 도면의 첫 쪽으로 가는 링크를 준다
 */
import { wrapped } from './joinerysheet';
import type { Page, PageLink, Scribe } from './pdf';
import type { Type } from './pdftext';
import { uiText } from './screen';
import { Sheet, type Paper } from './sheet';

export interface IndexRow {
  no: string;
  name: string;
  /** 축척의 글(없으면 -) */
  scale: string;
  /** 그 도면의 쪽의 수 */
  pages: number;
  /** 앞 판과 달라진 곳의 수(90차 — 견준 묶음에만) */
  changes?: number;
}
/** 글자의 높이, 글줄의 사이, 표의 줄에서 글 밖의 높이, 칸의 옆 여백(mm) */
const TEXT = 2.5;
const LINE = 4;
const ROW = 2.6;
const PAD = 2;
/** 표의 가장 넓은 너비와 이름 밖의 칸의 너비(mm) */
const WIDE = 190;
const [NO, SCALE, PAGE, CHANGE] = [22, 44, 26, 24];
const HEAD = 9;

/** 쪽마다 놓을 것: 위에서 잰 자리(mm) */
type Item = { y: number; high: number } & ({ row: number; lines: string[] } | { note: string[] } | { title: true });

export class IndexSheet {
  readonly pages: Item[][] = [[]];
  private readonly wide: number;
  /** 달라진 곳의 수를 적는 칸의 너비(견주지 않은 묶음에는 없다) */
  private readonly change: number;
  /** 용지가 너무 작아 머리줄과 한 줄도 들어가지 않으면 null */
  static of(type: Type, paper: Paper, rows: readonly IndexRow[], notes: readonly string[]): IndexSheet | null {
    const sheet = new IndexSheet(type, paper, rows);
    return sheet.fill(notes) ? sheet : null;
  }
  private constructor(
    private readonly type: Type,
    private readonly paper: Paper,
    private readonly rows: readonly IndexRow[],
  ) {
    this.wide = Math.min(WIDE, Sheet.area(paper, 0).w);
    this.change = rows.some((r) => r.changes !== undefined) ? CHANGE : 0;
  }
  private fill(notes: readonly string[]): boolean {
    const { h } = Sheet.area(this.paper, 0);
    const say = (s: string, w: number): string[] => wrapped(s, w / TEXT, (t) => this.type.wide(t));
    let y = 0;
    const put = (item: Item, title = false): boolean => {
      if (y + item.high > h) {
        this.pages.push([]);
        y = 0;
        if (title) this.pages.at(-1)!.push({ title: true, y, high: ROW + LINE }), (y += ROW + LINE);
      }
      this.pages.at(-1)!.push({ ...item, y });
      y += item.high;
      return y <= h;
    };
    y = HEAD;
    if (!put({ title: true, y, high: ROW + LINE })) return false;
    for (const [row, r] of this.rows.entries()) {
      const lines = say(r.name, this.wide - NO - SCALE - PAGE - this.change - 2 * PAD);
      if (!put({ row, lines, y, high: ROW + Math.max(1, lines.length) * LINE }, true)) return false;
    }
    y += LINE;
    for (const n of notes) {
      const note = say(n, this.wide);
      if (!put({ note, y, high: note.length * LINE + 1.5 })) return false;
    }
    return true;
  }

  /** i째 쪽에 그린다. pageOf는 도면마다 그 첫 쪽의 차례(0부터) */
  draw(page: Page | Scribe, i: number, pageOf: (row: number) => number): PageLink[] {
    const { type, rows, wide } = this;
    const { x, y: low, h } = Sheet.area(this.paper, 0);
    const top = low + h;
    const links: PageLink[] = [];
    const { change } = this;
    const edges = [0, NO, wide - SCALE - PAGE - change, wide - PAGE - change, ...(change ? [wide - change] : []), wide].map((v) => x + v);
    /** 줄 하나: 칸마다의 글줄들 */
    const line = (y: number, high: number, cells: readonly (readonly string[])[]): void => {
      for (const e of edges) page.line([e, top - y], [e, top - y - high]);
      for (const at of [y, y + high]) page.line([x, top - at], [x + wide, top - at]);
      cells.forEach((l, k) => l.forEach((s, j) => type.draw(page, s, [edges[k]! + PAD, top - y - high / 2 + ((l.length - 1) / 2 - j) * LINE - TEXT / 2], TEXT)));
    };
    page.pen(0.13);
    if (!i) type.draw(page, uiText('도면 목록'), [x, top - 5], 4);
    for (const item of this.pages[i]!) {
      const { y, high } = item;
      if ('title' in item) line(y, high, ['번호', '이름', '축척', '쪽', ...(change ? ['바뀐 곳'] : [])].map((s) => [uiText(s)]));
      else if ('note' in item) item.note.forEach((s, j) => type.draw(page, s, [x, top - y - (j + 0.75) * LINE], TEXT));
      else {
        const { no, scale, pages, changes } = rows[item.row]!;
        const to = pageOf(item.row);
        line(y, high, [[no], item.lines, [scale], [pages > 1 ? `${to + 1} ~ ${to + pages}` : String(to + 1)], ...(change ? [[changes ? String(changes) : '-']] : [])]);
        links.push({ box: [x, top - y - high, x + wide, top - y], to });
      }
    }
    return links;
  }
}
