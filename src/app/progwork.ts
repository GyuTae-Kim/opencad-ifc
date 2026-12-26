/**
 * 한 문서의 진도와 기성(110차): 부재와 장부와 고른 때를 함께 들고, 적고 되돌리고 마감하고 저장한다(DOM 없음). 창은 progdlg.ts, 3D 보기 밑의 막대는 progbar.ts, 셈은 progjobs.ts.
 *
 * - 적은 것은 바로 이 브라우저에 저장한다. 하지 못했으면 늘 그렇다고 말한다
 * - 창을 닫고 막대로 가도, 다시 창을 열어도 같은 때를 본다
 */
import { type Act, closed, type Closing, joined, keepProgress, mark, type Progress, readProgress, reopened, undone } from './progbook';
import { faceOf, type Period, progressOf, type ProgElement, type ProgFound, type ProgLine, type ProgSite } from './progjobs';
import type { PlanFound } from './planjobs';
import { closingOf } from './progpaper';
import type { Day } from './plandays';

/** 표에 넣을 때를 고른 것(창을 닫아도 앱이 들고 있는다). from은 마감한 회차의 이름표나 날, 없으면 처음부터 */
export interface When {
  day?: Day;
  from?: string | Day;
  /** 다시 뽑을 회차의 이름표(111차). 없으면 지금의 기성이다 */
  view?: string;
}
export class ProgWork {
  book: Progress;
  /** 저장하지 못했다 */
  unsaved = false;
  private made: { key: string; found: ProgFound } | null = null;
  constructor(readonly site: ProgSite, readonly plan: PlanFound | null, readonly project: string, readonly when: When, private readonly today: Day, private readonly nameOf: (l: ProgLine) => string) {
    this.book = readProgress(project);
    // 처음 열면 마지막에 마감한 회차부터다
    if (!('from' in when) && this.last) when.from = this.last.id;
  }
  get last(): Closing | undefined {
    return this.book.closings.reduce<Closing | undefined>((m, c) => (!m || c.at > m.at ? c : m), undefined);
  }
  /** 다시 뽑기로 고른 회차 */
  get past(): Closing | undefined {
    const { view } = this.when;
    return view === undefined ? undefined : this.book.closings.find((c) => c.id === view);
  }
  get period(): Period {
    const { day = this.today, from } = this.when;
    const at = typeof from === 'number' ? from : this.book.closings.find((c) => c.id === from);
    return { day, ...(at === undefined ? {} : { from: at }) };
  }
  get found(): ProgFound {
    const key = JSON.stringify([this.period.day, this.when.from ?? null, this.book.acts.length, this.book.acts.at(-1)?.id, this.book.closings.length, this.book.gone.length]);
    if (this.made?.key !== key) this.made = { key, found: progressOf(this.site, this.book, this.period, this.plan) };
    return this.made.found;
  }
  private put(book: Progress): void {
    this.book = book;
    this.unsaved = !keepProgress(this.project, book);
  }
  /** 적거나(pct까지) 지운다(clear). work가 빈 글이면 그 부재의 모든 공종 */
  mark(list: readonly ProgElement[], what: Pick<Act, 'day' | 'work' | 'pct'> & { clear?: boolean }): void {
    if (list.length) this.put(mark(this.book, { ...what, keys: list.map((e) => e.key) }, Object.fromEntries(list.map((e) => [e.key, faceOf(e)]))));
  }
  undo(): void {
    this.put(undone(this.book));
  }
  close(name: string): void {
    const { found, period } = this;
    this.put(closed(this.book, { day: period.day, name, ...closingOf(found, this.nameOf) }));
    // 다음 기성은 여기서부터다
    this.when.from = this.last!.id;
  }
  reopen(id: string): void {
    this.put(reopened(this.book, id));
    if (this.when.from === id) this.when.from = this.last?.id;
    if (this.when.from === undefined) delete this.when.from;
  }
  join(theirs: Progress): { acts: number; closings: number } {
    const { book, ...more } = joined(this.book, theirs);
    this.put(book);
    if (this.when.from === undefined && this.last) this.when.from = this.last.id;
    return more;
  }
}
