/**
 * 한 문서의 현장 점검(103차): 부재와 표시와 틀을 함께 들고, 적고 되돌리고 합치고 저장한다(DOM 없음). 창은 inspectdlg.ts, 3D 보기 밑의 막대는 inspectbar.ts.
 *
 * - 적은 것은 바로 저장한다. 저장하지 못하면 화면에는 남기고 다음에 적을 때 함께 다시 저장한다. 저장하지 못한 수를 늘 말한다
 * - 창을 닫고 다시 열어도 같은 문서면 같은 표시와 되돌리기다. 부재는 열 때마다 다시 모은다(모형의 속성을 고쳤을 수 있다)
 */
import type { CutHost } from './cutjobs';
import type { ModelIndexData } from '../contracts';
import { type Edits, type Form, type Forms, keepForms, type Mark, Marks, merge, readForms, settle, stampNow } from './inspectbook';
import { faceOf, type InspectElement, type InspectSite, Stand } from './inspectjobs';
import { openShelf, type Shelf } from './inspectstore';
import type { PartKind } from './planbook';
import { safeLocalStorage } from './theme';

/** 이슈(BCF)의 작성자와 같은 이름이다 */
const AUTHOR = 'opencad-ifc-bcf-author';
/** 문서마다의 표시: 저장할 데가 없는 브라우저에서도 문서를 닫을 때까지 남는다 */
const books = new WeakMap<object, { marks: Marks; shelf: Shelf; unsaved: Map<string, Mark>; fresh: Map<string, Blob> }>();

export class Inspection {
  stand: Stand;
  forms: Forms = readForms();
  /** 표시가 바뀌면 부른다 */
  readonly heard = new Set<() => void>();
  /** 다른 탭에서 적은 것과 합친 부재의 수 */
  joined = 0;
  private saving: Promise<unknown> = Promise.resolve();
  private constructor(readonly site: InspectSite, readonly unit: ModelIndexData['lengthUnit'], readonly project: string, readonly name: string, private readonly book: { marks: Marks; shelf: Shelf; unsaved: Map<string, Mark>; fresh: Map<string, Blob> }) {
    this.stand = new Stand(site, book.marks);
  }
  static async open({ tree, index }: Pick<CutHost, 'tree' | 'index'>, site: InspectSite, project: string, name: string, shelf?: Shelf): Promise<Inspection> {
    let book = books.get(tree);
    if (!book) {
      const own = shelf ?? (await openShelf(project));
      await own.sweep().catch(() => undefined);
      book = { marks: new Marks(await own.load().catch(() => [])), shelf: own, unsaved: new Map(), fresh: new Map() };
      books.set(tree, book);
    }
    return new Inspection(site, index.lengthUnit, project, name, book);
  }
  get marks(): Marks {
    return this.book.marks;
  }
  /** 창을 닫으면 사라지는지, 저장하지 못한 표시의 수 */
  get brief(): boolean {
    return this.book.shelf.brief;
  }
  get unsaved(): number {
    return this.book.unsaved.size;
  }
  get author(): string {
    return safeLocalStorage()?.getItem(AUTHOR)?.trim() ?? '';
  }
  set author(name: string) {
    try {
      safeLocalStorage()?.setItem(AUTHOR, name.trim());
    } catch {
      /* 이름을 기억하지 못해도 점검은 이어진다 */
    }
  }
  get form(): Form | undefined {
    return this.forms.list.find((f) => f.name === this.forms.use);
  }
  asks(kind: PartKind): readonly string[] {
    return this.form?.asks[kind] ?? [];
  }
  keepForms(forms: Forms): boolean {
    this.forms = forms;
    return keepForms(forms);
  }
  private how(e: InspectElement): { face: ReturnType<typeof faceOf>; by?: string; at: string; sig?: NonNullable<ReturnType<InspectSite['sig']>> } {
    const [by, sig] = [this.author, this.site.sig(e)];
    return { face: faceOf(e), at: stampNow(new Date()), ...(by ? { by } : {}), ...(sig ? { sig } : {}) };
  }
  /** 적는다. 저장까지 되면 참 */
  say(e: InspectElement, to: Edits, photos?: ReadonlyMap<string, Blob>): Promise<boolean> {
    for (const [k, b] of photos ?? []) this.book.fresh.set(k, b);
    const mark = this.marks.write(e.key, to, this.how(e));
    return mark ? this.keep([mark]) : Promise.resolve(true);
  }
  /** 바뀐 부재를 다시 보고 그대로 합격이라고 한다 */
  confirm(e: InspectElement): Promise<boolean> {
    const mark = this.marks.confirm(e.key, this.how(e));
    return mark ? this.keep([mark]) : Promise.resolve(true);
  }
  /** 마지막에 적은 것을 되돌린다. 되돌린 부재들의 열쇠를 준다 */
  undo(): string[] {
    const back = this.marks.undo(stampNow(new Date()));
    void this.keep(back);
    return back.map((m) => m.key);
  }
  /** 합칠 것을 견준다. 아직 넣지 않는다 */
  compare(theirs: readonly Mark[]): ReturnType<typeof merge> {
    return merge(this.marks.of, theirs);
  }
  /** 합친 것을 한 걸음으로 넣는다 */
  join(list: readonly Mark[], photos: ReadonlyMap<string, Blob>): Promise<boolean> {
    const used = new Set(list.flatMap((m) => m.photos));
    for (const [k, b] of photos) if (used.has(k)) this.book.fresh.set(k, b);
    this.marks.take(list);
    return this.keep(list);
  }
  async photo(name: string): Promise<Blob | null> {
    return this.book.fresh.get(name) ?? (await this.book.shelf.photo(name).catch(() => null));
  }
  /** 저장하지 못한 것까지 함께 다시 저장한다. 앞의 저장이 끝난 뒤에 한다 */
  private keep(list: readonly Mark[]): Promise<boolean> {
    const { unsaved, fresh, shelf, marks } = this.book;
    for (const m of list) unsaved.set(m.key, m);
    for (const f of this.heard) f();
    const run = async (): Promise<boolean> => {
      const [now, photos] = [[...unsaved.values()], new Map(fresh)];
      if (!now.length) return true;
      try {
        const strays = await shelf.put(now, photos);
        const met = new Set(strays.map((m) => m.key));
        for (const m of now) if (!met.has(m.key) && unsaved.get(m.key)?.id === m.id) unsaved.delete(m.key);
        for (const k of photos.keys()) fresh.delete(k);
        if (!strays.length) return true;
        // 다른 탭에서 적은 것: 이어 쓴 것이면 그것을, 따로 쓴 것이면 둘을 함께
        const { take, clashes } = merge(marks.of, strays);
        const next = [...take, ...clashes.map((c) => settle(c, 'both'))];
        this.joined += next.length;
        marks.take(next);
        for (const m of next) unsaved.set(m.key, m);
        return await run();
      } catch {
        return false;
      } finally {
        for (const f of this.heard) f();
      }
    };
    const mine = this.saving.then(run, run);
    this.saving = mine;
    return mine;
  }
}
