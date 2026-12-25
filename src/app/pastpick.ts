/**
 * 표 하나를 저장하는 창(boarddlg.ts · joinerydlg.ts)에서 앞 판을 골라 달라진 데에 구름을 두르는 칸(96차). 도면 묶음(90차 — sheetdlg.ts)과 같은 셈을 쓴다: 여는 것은 revision.ts, 견주고 두르는 것은 revise.ts, 목록은 changesheet.ts.
 *
 * - 앞 판은 한 번만 읽어 창을 닫을 때까지 들고 있는다. 읽는 동안 다른 고르기를 바꿔도 처음부터 다시 읽지 않는다
 * - 번호는 1부터이고, 표의 뒤에 바뀐 곳의 목록을 붙인다. 목록에는 이 표의 것만 적는다: 모형의 다른 데가 달라진 것은 「비교」 탭과 도면 묶음이 말한다
 */
import type { ChangeItem, ChangeSheet } from './changesheet';
import { data, h } from './dom';
import type { Type } from './pdftext';
import type { Placed } from './joinerydlg';
import type { Compared } from './revise';
import type { Revision } from './revision';
import type { Lettering } from './roomtext';

/** 앞 판을 읽는 길(app.ts). file은 「비교」 탭에서 견준 것(없으면 null). 그만두었으면 null, 견줄 수 없으면 그 까닭 */
export interface PastReader<H> {
  file: File | null;
  read(host: H, file: File, tell: (f: number) => void, stopped: () => boolean): Promise<Revision | { why: string } | null>;
}
/** 구름을 두른 표와 목록 */
export interface Marked {
  placed: Placed;
  items: ChangeItem[];
  /** 구름의 수 */
  clouds: number;
  list: ChangeSheet | null;
}
type Told = (...rows: [cls: string, ...parts: (string | HTMLElement)[]][]) => void;

export class PastPick {
  readonly el: HTMLElement;
  private file: File | null;
  private readonly tick = h('input', { type: 'checkbox' });
  private reading: { file: File; stop: boolean; run: Promise<void>; got: Revision | { why: string } | null; tell?: (f: number) => void } | null = null;
  private compared: { rev: Revision; diff: Compared | null } | null = null;
  /** redo는 켜고 끄거나 앞 판을 바꿨을 때, live는 창이 열려 있고 문서가 그대로인지 */
  constructor(
    private readonly past: { file: File | null; read(file: File, tell: (f: number) => void, stopped: () => boolean): Promise<Revision | { why: string } | null> },
    redo: () => void,
    private readonly live: () => boolean,
  ) {
    this.file = past.file;
    const older = h('input', { type: 'file', accept: '.ifc,.ifczip', hidden: true, 'aria-hidden': 'true', tabindex: -1 });
    const choose = h('button', { type: 'button', class: 'mini' }, '앞 판 고르기');
    const named = h('span', { class: 'sub' });
    const show = (): void => named.replaceChildren(...(this.file ? [data(this.file.name)] : []));
    choose.addEventListener('click', () => older.click());
    older.addEventListener('change', () => {
      const f = older.files?.[0];
      older.value = '';
      if (!f) return;
      this.forget();
      this.file = f;
      this.tick.checked = true;
      show();
      redo();
    });
    this.tick.addEventListener('change', () => {
      // 고른 앞 판이 없으면 고르기부터
      if (this.tick.checked && !this.file) {
        this.tick.checked = false;
        return older.click();
      }
      redo();
    });
    show();
    this.el = h('fieldset', { class: 'leaves' }, h('legend', {}, '앞 판과 달라진 곳'), h('div', { class: 'acts' }, choose, named, older), h('div', { class: 'leaf-list' }, h('label', { class: 'inline' }, this.tick, h('span', {}, '달라진 곳에 구름과 번호 두르기'))));
  }
  get on(): boolean {
    return this.tick.checked && !!this.file;
  }
  /** 창을 닫거나 앞 판을 바꿀 때 */
  forget(): void {
    if (this.reading) this.reading.stop = true;
    if (this.reading?.got && !('why' in this.reading.got)) this.reading.got.dispose();
    this.reading = this.compared = null;
  }
  /** 앞 판을 읽어 이 표를 견준다. 견줄 수 없으면 까닭을 say로 말하고 null, 그만두었으면 undefined */
  async diff(compare: (rev: Revision) => Promise<Compared | null>, say: Told, stopped: () => boolean): Promise<{ rev: Revision; diff: Compared | null } | null | undefined> {
    const file = this.file!;
    const tell = (f: number): void => void (stopped() || say(['note', '앞 판을 읽어 견주는 중입니다:', data(file.name), data(`${Math.round(f * 100)}%`)]));
    let mine = this.reading;
    if (!mine) {
      const one: NonNullable<PastPick['reading']> = { file, stop: false, got: null, run: Promise.resolve() };
      mine = this.reading = one;
      one.run = this.past.read(file, (f) => one.tell?.(f), () => one.stop || !this.live()).then((got) => {
        if (one.stop && got && !('why' in got)) return got.dispose();
        one.got = got;
      });
    }
    mine.tell = tell;
    tell(0);
    await mine.run;
    if (stopped()) return undefined;
    const { got } = mine;
    if (!got || 'why' in got) {
      say(['form-error', got?.why ?? '앞 판을 읽지 못했습니다.'], ['note', '다른 앞 판을 고르거나 「달라진 곳에 구름과 번호 두르기」를 끄세요.']);
      return null;
    }
    if (this.compared?.rev !== got) {
      const diff = await compare(got);
      if (stopped()) return undefined;
      this.compared = { rev: got, diff };
    }
    return this.compared;
  }
}

/** 놓은 표에 구름을 두르고 목록을 짓는다. pen은 DXF의 글자(종이에 놓지 않은 것). 목록이 용지에 들지 않으면 list가 null */
export async function marked(placed: Placed, { rev, diff }: { rev: Revision; diff: Compared | null }, type: Type, toMetre: number, pen?: Lettering): Promise<Marked> {
  const { clouded, changeSheet } = await import('./revise');
  const got = diff ? clouded(placed, diff, rev, type, toMetre, 1, pen) : { placed, items: [], next: 1 };
  /** 번호가 놓인 쪽 */
  const pageOf = new Map(got.placed.pages.flatMap((p, i) => (p.clouds ?? []).map((c) => [c.text.text, i] as const)));
  let at: number | undefined;
  const items = got.items.map((x): ChangeItem => {
    if (x.no !== undefined) at = pageOf.get(String(x.no));
    return { ...x, sheet: at === undefined ? '' : String(at + 1), ...(at === undefined ? {} : { to: at }) };
  });
  return { placed: got.placed, items, clouds: got.next - 1, list: changeSheet(type, placed.paper, items, [], rev, (diff?.renamed ?? []).map(([a, b]) => `${a} → ${b}`)) };
}
