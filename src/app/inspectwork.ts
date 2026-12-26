/**
 * 한 문서의 현장 점검(103차): 부재와 표시와 틀을 함께 들고, 적고 되돌리고 합치고 저장한다(DOM 없음). 창은 inspectdlg.ts, 3D 보기 밑의 막대는 inspectbar.ts.
 *
 * - 적은 것은 바로 저장한다. 저장하지 못하면 화면에는 남기고 다음에 적을 때 함께 다시 저장한다. 저장하지 못한 수를 늘 말한다
 * - 다른 탭이 같은 모형에 적은 것은 바로 가져온다(104차). 이 탭에서 따로 적은 것이 있으면 둘을 함께 남긴다: 나중에 저장한 탭이 앞의 것을 지우지 않는다
 * - 뺀 사진은 되돌리기가 다시 쓸 수 있게 들고 있는다: 다른 탭이 열리며 어느 표시에도 없는 사진을 지울 수 있다
 * - 창을 닫고 다시 열어도 같은 문서면 같은 표시와 되돌리기다. 부재는 열 때마다 다시 모은다(모형의 속성을 고쳤을 수 있다)
 */
import type { CutHost } from './cutjobs';
import type { ModelIndexData } from '../contracts';
import { type Edits, type Form, type Forms, homeOf, keepForms, type Mark, Marks, merge, readForms, settle, stampNow } from './inspectbook';
import { faceOf, type InspectElement, type InspectSite, Stand } from './inspectjobs';
import { openShelf, type Shelf } from './inspectstore';
import type { PartKind } from './planbook';
import { safeLocalStorage } from './theme';

/** 이슈(BCF)의 작성자와 같은 이름이다 */
const AUTHOR = 'opencad-ifc-bcf-author';
interface Book {
  marks: Marks;
  shelf: Shelf;
  unsaved: Map<string, Mark>;
  /** 아직 저장하지 못한 사진과, 이 화면에서 뺀 사진 */
  fresh: Map<string, Blob>;
  held: Map<string, Blob>;
  /** 다른 탭에서 적은 것과 합친 부재의 수 */
  joined: number;
  /** 표시가 바뀌면 부른다. keys는 다른 탭이 바꾼 부재들의 열쇠(이 화면에서 적은 것이면 없다) */
  heard: Set<(keys?: ReadonlySet<string>) => void>;
  saving: Promise<unknown>;
}
/** 문서마다의 표시: 저장할 데가 없는 브라우저에서도 문서를 닫을 때까지 남는다 */
const books = new WeakMap<object, Book>();
/** 다른 탭이 적어 둔 것을 이 화면의 표시에 넣는다. 저장해 둔 것과 달라 다시 저장할 것을 unsaved에 둔다 */
function meet(book: Book, kept: readonly Mark[]): ReadonlySet<string> {
  const { marks, unsaved } = book;
  const { take, clashes } = merge(marks.of, kept);
  const on = new Map(kept.map((m) => [m.key, m]));
  const keys = new Set<string>();
  const put = (m: Mark, theirs?: Mark): void => {
    marks.meet(m, theirs);
    keys.add(homeOf(m));
    const old = on.get(m.key)!;
    if (old.id === m.id && old.log?.length === m.log?.length) unsaved.delete(m.key);
    else unsaved.set(m.key, m);
  };
  for (const m of take) put(m);
  for (const c of clashes) put(settle(c, 'both'), c.theirs);
  book.joined += take.length + clashes.length;
  return keys;
}
/** 저장하지 못한 것을 모두 저장한다. 앞의 저장이 끝난 뒤에 한다 */
function save(book: Book): Promise<boolean> {
  const { unsaved, fresh, shelf, heard } = book;
  const run = async (): Promise<boolean> => {
    const [now, photos] = [[...unsaved.values()], new Map(fresh)];
    if (!now.length) return true;
    try {
      const strays = await shelf.put(now, photos);
      const met = new Set(strays.map((m) => m.key));
      for (const m of now) if (!met.has(m.key) && unsaved.get(m.key)?.id === m.id) unsaved.delete(m.key);
      for (const k of photos.keys()) fresh.delete(k);
      if (!strays.length) return true;
      const keys = meet(book, strays);
      for (const f of [...heard]) f(keys);
      return await run();
    } catch {
      return false;
    } finally {
      for (const f of [...heard]) f();
    }
  };
  const mine = book.saving.then(run, run);
  book.saving = mine;
  return mine;
}

export class Inspection {
  stand: Stand;
  /** 이 브라우저에 기억하지 못한 틀들 */
  private loose?: Forms | undefined;
  private constructor(readonly site: InspectSite, readonly unit: ModelIndexData['lengthUnit'], readonly project: string, readonly name: string, private readonly book: Book) {
    this.stand = new Stand(site, book.marks);
  }
  static async open({ tree, index }: Pick<CutHost, 'tree' | 'index'>, site: InspectSite, project: string, name: string, shelf?: Shelf): Promise<Inspection> {
    let book = books.get(tree);
    if (!book) {
      const own = shelf ?? (await openShelf(project));
      await own.sweep().catch(() => undefined);
      const next: Book = (book = { marks: new Marks(await own.load().catch(() => [])), shelf: own, unsaved: new Map(), fresh: new Map(), held: new Map(), joined: 0, heard: new Set(), saving: Promise.resolve() });
      books.set(tree, next);
      // 닫은 문서의 표시를 붙들지 않는다
      const ref = new WeakRef(next);
      own.hear((keys) => {
        const live = ref.deref();
        if (live) void live.shelf.read(keys).then((l) => ((got) => (got.size && live.heard.forEach((f) => f(got)), live.unsaved.size && void save(live)))(meet(live, l)), () => undefined);
        return !!live;
      });
    }
    return new Inspection(site, index.lengthUnit, project, name, book);
  }
  get marks(): Marks {
    return this.book.marks;
  }
  get heard(): Book['heard'] {
    return this.book.heard;
  }
  get joined(): number {
    return this.book.joined;
  }
  /** 다른 탭에서 고쳤을 수 있어 물을 때마다 읽는다 */
  get forms(): Forms {
    return this.loose ?? readForms();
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
    const { list, use } = this.forms;
    return list.find((f) => f.name === use);
  }
  asks(kind: PartKind): readonly string[] {
    return this.form?.asks[kind] ?? [];
  }
  keepForms(forms: Forms): boolean {
    const kept = keepForms(forms);
    this.loose = kept ? undefined : forms;
    return kept;
  }
  private how(e: InspectElement): { face: ReturnType<typeof faceOf>; by?: string; at: string; sig?: NonNullable<ReturnType<InspectSite['sig']>> } {
    const [by, sig] = [this.author, this.site.sig(e)];
    return { face: faceOf(e), at: stampNow(new Date()), ...(by ? { by } : {}), ...(sig ? { sig } : {}) };
  }
  /** 적는다. key는 구획의 열쇠(온 부재면 없다). 저장까지 되면 참 */
  say(e: InspectElement, to: Edits, photos?: ReadonlyMap<string, Blob>, key = e.key): Promise<boolean> {
    for (const [k, b] of photos ?? []) this.book.fresh.set(k, b);
    const lost = to.photos && this.marks.of.get(key)?.photos.filter((p) => !to.photos!.includes(p));
    for (const p of lost ?? []) void this.photo(p).then((b) => b && this.book.held.set(p, b));
    const mark = this.marks.write(key, to, this.how(e));
    return mark ? this.keep([mark]) : Promise.resolve(true);
  }
  /** 바뀐 부재를 다시 보고 그대로 합격이라고 한다 */
  confirm(e: InspectElement, key = e.key): Promise<boolean> {
    const mark = this.marks.confirm(key, this.how(e));
    return mark ? this.keep([mark]) : Promise.resolve(true);
  }
  /** 구획을 더한다. 그 열쇠를 준다. 이름이 비었거나 이미 있으면 null */
  split(e: InspectElement, name: string): string | null {
    const key = this.marks.partKey(e.key, name);
    if (key) void this.say(e, { part: { on: e.key, name } }, undefined, key);
    return key;
  }
  /** 여러 부재에 구획을 한 걸음으로 더한다(107차 — firesend.ts). 되돌리기도 한 번이다 */
  divide(list: readonly { e: InspectElement; key: string; name: string; memo: string }[]): Promise<boolean> {
    const made = list.flatMap(({ e, key, name, memo }) => this.marks.make(key, { part: { on: e.key, name }, memo }, this.how(e)) ?? []);
    if (!made.length) return Promise.resolve(true);
    this.marks.take(made);
    return this.keep(made);
  }
  /** 구획의 이름을 고친다. 비었거나 다른 구획의 이름이면 거짓 */
  rename(e: InspectElement, key: string, name: string): boolean {
    if (this.marks.partKey(e.key, name, key) === null) return false;
    void this.say(e, { part: { on: e.key, name } }, undefined, key);
    return true;
  }
  /** 구획을 뺀다. 거기 적은 것도 함께 빠지고, 되돌리면 되살아난다 */
  unsplit(e: InspectElement, key: string): void {
    void this.say(e, { part: undefined, verdict: undefined, answers: [], memo: undefined, photos: [] }, undefined, key);
  }
  /** 마지막에 적은 것을 되돌린다. 되돌린 부재들의 열쇠를 준다 */
  undo(): string[] {
    const back = this.marks.undo(stampNow(new Date()));
    void this.keep(back);
    return back.map(homeOf);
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
    return this.book.fresh.get(name) ?? this.book.held.get(name) ?? (await this.book.shelf.photo(name).catch(() => null));
  }
  /** 저장하지 못한 것까지 함께 다시 저장한다 */
  private keep(list: readonly Mark[]): Promise<boolean> {
    const { unsaved, fresh, held, heard } = this.book;
    for (const m of list) {
      unsaved.set(m.key, m);
      for (const p of m.photos) ((b) => b && fresh.set(p, b))(held.get(p));
    }
    for (const f of [...heard]) f();
    return save(this.book);
  }
}
