/**
 * 「겹친 파일과 합쳐 IFC로 저장」 창에서 앞에 고른 짝을 다시 쓰는 칸(64차). 무엇을 다시 쓸지는 mergepast.ts가 셈하고, 여기서는 고르기에 넣고 화면에 적는다:
 * 다시 쓴 수와 한 번에 되돌리는 단추, 파일마다 새 판인지 몰라 묻는 것과 달라져서 쓰지 않은 것과 그 까닭, 간직한 것을 지우는 단추.
 *
 * - 적는 때는 사람이 고르기나 묶기를 바꾼 때와 저장한 때다. 창을 열기만 해서는 아무것도 적지 않는다
 * - 창을 열 때마다 지금 파일들과 저장된 것으로 다시 셈한다. 사람이 고르거나 푼 것(mine)에는 넣지 않는다
 * - 간직한 짝은 파일로 저장하고 다른 기기나 브라우저에서 불러온다(69차). 같은 두 파일의 같은 층에는 불러온 짝을 쓰고 나머지는 남기며, 한 번에 되돌릴 수 있다
 * - 저절로 묶는 규칙과 간직한 짝이 다른 답을 내면: 그때도 달랐는데 사람이 고른 것이면 간직한 짝이, 그 뒤에 생긴 다름이면 규칙이 앞서고 간직한 짝은 묻는다
 */
import type { ExpressId, MergeFace, MergeFaces, MergeLoose, MergePlace, MergeRank, MergeStep } from '../contracts';
import { exportName } from './csv';
import { data, h } from './dom';
import { fmtCount, fmtLength } from './format';
import { CLASS, HALL, type MergePicks, STUCK } from './mergepick';
import { agreeOf, bringPairs, type Face, type KeptLink, packPairs, type PastFile, pastFile, type PastLink, PastPairs, type PastPick, type PastState, pickOf, recall, type Recalled, renew, type Traced, twinsOf, unpackPairs, usable, without } from './mergepast';
import { saveBlob } from './save';

/** 창을 닫아도 첫 모형을 닫을 때까지 남는 것. 저장이 막힌 브라우저의 짝(store)은 탭을 닫을 때까지 남는다 */
export interface MergeMemo {
  store?: PastPairs;
  /** 사람이 켜고 끈 묶기 */
  join?: readonly MergeRank[];
  /** 같은 재질·분류·도면층을 하나로 하기를 켰다(65차). 고른 짝과 상관없는 것이라 브라우저에 간직하지 않고, 첫 모형을 닫을 때까지만 남는다 */
  same?: boolean;
  /** 파일마다 간직한 것에서 넣은 짝과, 사람이 고르거나 푼 것 */
  past?: Map<string, MergePicks>;
  mine?: Map<string, Set<ExpressId>>;
  /** 같은 파일의 새 판이라고 한 것 */
  agreed?: Set<string>;
  undone?: boolean;
  /** 지운 뒤 고르기를 바꾸기 전이다 */
  mute?: boolean;
}
export interface MemoFile {
  key: string;
  name: string;
  picks: MergePicks;
  ask: (step: MergeStep) => Promise<unknown>;
}
interface Hooks {
  unit: { name: string; toMetre: number };
  alive: () => boolean;
  /** 지금 켠 묶기와, 켜고 끄기 */
  join: () => MergeRank[];
  turn: (join: readonly MergeRank[]) => void;
  /** 고르기가 바뀌었으니 다시 살핀다 */
  look: () => void;
}
/** 살핀 뒤에 거둔 까닭: 저절로 묶이는 다른 것이 생김, 구조 때문에 묶을 수 없음 */
type Out = { why: 'auto' | 'stuck' | 'failed'; loose: MergeLoose; rival?: MergePlace | undefined };

const none: Recalled = { links: [], twins: [], absent: [] };
const size = (links: readonly KeptLink[]): number => links.reduce((n, l) => n + l.picks.length, 0);

export class MemoPanel {
  /** 창 위쪽의 말과 단추, 파일마다의 칸, 아래의 「간직한 짝」 */
  readonly top = h('div', { class: 'merge-memo', 'aria-live': 'polite', hidden: true });
  readonly rows: HTMLElement[];
  readonly shelf = h('details', { class: 'merge-shelf', hidden: true });
  private readonly shelfHead = h('summary', {});
  private readonly shelfBody = h('div', { class: 'merge-memo' });
  private readonly store: PastPairs;
  private readonly past: Map<string, MergePicks>;
  private readonly mine: Map<string, Set<ExpressId>>;
  private readonly agreed: Set<string>;
  private begun: Promise<void> | null = null;
  private facts: Promise<PastFile[]> | null = null;
  private files: readonly PastFile[] = [];
  private res = none;
  /** 파일마다 살핀 뒤 거둔 짝 */
  private readonly out = new Map<string, Map<ExpressId, Out>>();
  /** 묶기까지 그때처럼 켰다 */
  private turned = false;
  private wiped: readonly KeptLink[] = [];
  /** 파일에서 불러온 뒤의 말과, 되돌릴 때 뺄 것과 다시 넣을 것(69차) */
  private brought: { say: string[]; put: readonly KeptLink[]; was: readonly KeptLink[] } | null = null;
  private queue: Promise<void> = Promise.resolve();
  private locked = false;
  private readonly drawn = new WeakMap<HTMLElement, string>();

  constructor(
    private readonly memo: MergeMemo,
    /** 처음 연 파일이 맨 앞이다 */
    private readonly list: readonly MemoFile[],
    private readonly hooks: Hooks,
  ) {
    this.store = memo.store ??= new PastPairs();
    this.past = memo.past ??= new Map();
    this.mine = memo.mine ??= new Map();
    this.agreed = memo.agreed ??= new Set();
    this.rows = list.map(() => h('div', { class: 'merge-memo', hidden: true }));
    this.shelf.append(this.shelfHead, this.shelfBody);
  }

  /** 간직한 짝을 고르기에 넣는다(창을 열 때 한 번) */
  ready(): Promise<void> {
    return (this.begun ??= (async () => {
      if (this.store.all().length) this.files = await this.read();
      if (this.hooks.alive()) this.apply();
    })());
  }

  /** 간직한 것에서 넣은 짝인지 */
  has(key: string, id: ExpressId): boolean {
    const p = this.past.get(key)?.get(id);
    return !!p && this.picksOf(key).get(id) === p;
  }

  /** 사람이 고르기를 바꿨다 */
  touched(key: string, id: ExpressId): void {
    this.own(key).add(id);
    // 고르기를 바꾼 뒤로는 켠 묶기도 사람의 것이다
    this.memo.join ??= this.hooks.join();
    this.memo.mute = false;
    this.draw();
    void this.keep();
  }
  /** 사람이 묶기를 켜거나 껐다 */
  switched(): void {
    this.memo.join = this.hooks.join();
    this.turned = false;
    this.draw();
    void this.keep();
  }

  lock(on: boolean): void {
    this.locked = on;
    this.draw();
  }

  /** 다시 살피기 앞: 거둔 짝을 도로 넣는다. 담는 파일이나 묶기가 바뀌면 까닭도 달라진다 */
  restore(): void {
    for (const [key, outs] of this.out)
      for (const id of outs.keys()) {
        const p = this.past.get(key)?.get(id);
        if (p && !this.memo.undone && !this.own(key).has(id)) this.picksOf(key).set(id, p);
      }
    this.out.clear();
  }

  /** 살핀 것으로 넣은 짝을 견준다. 거둔 것이 있으면 true(다시 살펴야 한다) */
  check(seen: ReadonlyMap<string, { loose: readonly MergeLoose[]; places: readonly MergePlace[] }>): boolean {
    let [any, noted] = [false, false];
    for (const [key, { loose, places }] of seen) {
      const put = new Map(places.flatMap((p) => p.from.map((k) => [k, p] as const)));
      for (const l of loose) {
        const p = this.picksOf(key).get(l.id);
        // 상대 파일을 담지 않는 동안에는 그대로 둔다(고르기 칸이 말한다)
        const to = p && put.get(p.to || p.rival || '');
        if (!p || !to) continue;
        const rival = l.rival === undefined ? undefined : put.get(l.rival);
        if (!this.has(key, l.id)) {
          // 사람이 고른 뒤에 다른 짝을 따라 저절로 맞는 것이 생기거나 바뀌면, 그것을 보고도 둔 짝으로 적는다
          if (p.to ? !!p.over !== !!rival : rival && rival !== to) {
            Object.assign(p, p.to ? { over: !!rival } : { rival: rival!.from[0] });
            noted = true;
          }
          continue;
        }
        // 묶지 않기로 한 건물은 저절로 맞지 않게 되어도 그대로 둔다: 그 건물의 층도 저절로 묶지 않는다(write/storeys.ts)
        const why = !p.to ? (rival && rival !== to ? 'auto' : null) : l.stuck ? 'stuck' : l.failed ? 'failed' : rival && !p.over ? 'auto' : null;
        if (!why) continue;
        (this.out.get(key) ?? this.out.set(key, new Map()).get(key)!).set(l.id, { why, loose: l, rival });
        this.picksOf(key).delete(l.id);
        any = true;
      }
    }
    if (noted) void this.keep();
    if (!any) this.draw();
    return any;
  }

  /** 지금 고른 것을 적는다. saved면 저장한 뒤라, 되돌린 짝도 지운다 */
  keep(saved = false): Promise<void> {
    return (this.queue = this.queue
      .then(async () => {
        if (this.memo.mute || !(this.store.all().length || this.list.some((f) => f.picks.size))) return;
        const files = await this.read();
        if (!this.hooks.alive()) return;
        this.files = files;
        const list = this.store.all();
        const next = renew(list, this.states(), this.hooks.join(), this.agreed, saved && !!this.memo.undone);
        if (next !== list) this.store.put(next);
        if (saved && this.memo.undone) {
          this.past.clear();
          this.memo.undone = false;
        }
        this.wiped = [];
        this.brought = null;
        this.draw();
      })
      .catch(() => undefined));
  }

  private own(key: string): Set<ExpressId> {
    return this.mine.get(key) ?? this.mine.set(key, new Set()).get(key)!;
  }
  private picksOf(key: string): MergePicks {
    return this.list.find((f) => f.key === key)?.picks ?? new Map();
  }
  private states(): PastState[] {
    return this.list.map((f, i) => ({ file: this.files[i]!, picks: f.picks, mine: this.own(f.key), past: this.past.get(f.key) ?? new Map() }));
  }
  /** 파일마다의 층·건물·대지. 읽지 못한 파일은 아는 것이 없는 파일이다 */
  private read(): Promise<PastFile[]> {
    return (this.facts ??= Promise.all(this.list.map((f) => f.ask({ do: 'faces' }).then((x) => pastFile(f.key, f.name, x as MergeFaces), () => pastFile(f.key, f.name, { project: '', faces: [] })))));
  }

  /** 앞에 넣은 것을 걷고, 저장된 것으로 다시 넣는다 */
  private apply(): void {
    for (const [key, past] of this.past) for (const [id, p] of past) if (this.picksOf(key).get(id) === p) this.picksOf(key).delete(id);
    this.past.clear();
    this.out.clear();
    this.res = this.files.length ? recall(this.store.all(), this.files, this.agreed) : none;
    const join = new Set<MergeRank>();
    for (const { own, to, sure, picks, was } of this.res.links) {
      if (!sure) continue;
      for (const p of picks) {
        const id = p.own.now?.id;
        if (!usable(p) || id === undefined || this.own(own.key).has(id)) continue;
        const pick = pickOf(p, p.to.now!, to);
        (this.past.get(own.key) ?? this.past.set(own.key, new Map()).get(own.key)!).set(id, pick);
        if (!this.memo.undone) this.picksOf(own.key).set(id, pick);
        for (const r of was.join) join.add(r);
      }
    }
    this.switch(this.memo.undone ? [] : [...join]);
    this.draw();
  }
  /** 사람이 묶기를 바꾸지 않았으면 그때처럼 켠다 */
  private switch(join: readonly MergeRank[]): void {
    this.hooks.turn(this.memo.join ?? join);
    this.turned = !this.memo.join && join.length > 0;
  }

  private undo(on: boolean): void {
    this.memo.undone = on;
    this.apply();
    this.hooks.look();
  }
  private agree(link: PastLink): void {
    this.agreed.add(agreeOf(link.own, link.to, link.kept));
    this.memo.undone = this.memo.mute = false;
    this.apply();
    void this.keep();
    this.hooks.look();
  }
  /** 달라져서 쓰지 않은 짝 하나를 쓴다 */
  private use(link: PastLink, p: PastPick, rival: MergePlace | undefined): void {
    const own = p.own.now!;
    // 이 짝을 묶는 등급은 켠다. 다시 쓴 짝이 하나도 없어 꺼져 있던 창에서도 고른 대로 묶이게
    this.hooks.turn([...new Set([...this.hooks.join(), ...(this.memo.join ? [] : link.was.join), own.rank])]);
    this.picksOf(link.own.key).set(own.id, { ...pickOf(p, p.to.now!, link.to), ...(!rival ? {} : p.was.apart ? { rival: rival.from[0]! } : { over: true }) });
    this.memo.join = this.hooks.join();
    this.touched(link.own.key, own.id);
    this.hooks.look();
  }
  /** 쓰지 않은 짝 하나를 간직한 것에서 지운다 */
  private forget(link: PastLink, p: PastPick): void {
    // 그사이 이 창이나 다른 탭이 고쳐 적었으면 지금 저장된 것에서 다시 찾는다
    const all = this.store.all();
    const now = recall(all, this.files, this.agreed).links.filter((l) => l.own === link.own && l.to === link.to);
    this.store.put(now.reduce((list, l) => without(list, l.kept, p), all));
    this.brought = null;
    this.apply();
    this.hooks.look();
  }
  /** 지금 파일들의 것이나 모두 지운다. 다른 탭이 그사이 적은 것도 지금 저장된 것에서 고른다 */
  private wipe(whole: boolean): void {
    const all = this.store.all();
    const gone = new Set(whole ? all : this.here(all).links);
    this.wiped = [...gone];
    this.store.put(all.filter((l) => !gone.has(l)));
    this.brought = null;
    // 지금 골라 둔 것은 사람이 고른 것으로 남긴다
    for (const f of this.list) for (const id of f.picks.keys()) this.own(f.key).add(id);
    this.past.clear();
    this.memo.join ??= this.hooks.join();
    this.memo.mute = true;
    this.res = none;
    this.draw();
  }
  private unwipe(): void {
    const has = new Set(this.store.all().map((l) => JSON.stringify(l)));
    this.store.put([...this.wiped.filter((l) => !has.has(JSON.stringify(l))), ...this.store.all()]);
    this.wiped = [];
    this.memo.mute = false;
    this.apply();
    this.hooks.look();
  }
  /** 간직한 짝을 파일로 저장한다(69차) */
  private async pack(whole: boolean): Promise<void> {
    const all = this.store.all();
    const own = new Set(whole ? all : this.here(all).links);
    await saveBlob(new Blob([packPairs(all.filter((l) => own.has(l)))], { type: 'application/json' }), exportName(this.list[0]!.name, 'pairs', 'json'));
  }
  /** 저장한 파일을 골라 간직한 짝에 합치고 바로 쓴다 */
  private bring(): void {
    const input = h('input', { type: 'file', accept: '.json,application/json' });
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) return;
      const read = new FileReader();
      read.onload = () => void this.take(String(read.result));
      read.onerror = () => void this.take('');
      read.readAsText(file);
    });
    input.click();
  }
  /** 불러온 파일의 글 */
  async take(text: string): Promise<void> {
    const got = unpackPairs(text);
    this.files = await this.read();
    if (!this.hooks.alive() || this.locked) return;
    const was = this.store.all();
    const { list, fresh, swapped, cut } = bringPairs(was, got?.list ?? []);
    const say = [
      !got ? '짝을 적은 파일이 아닙니다. 「이 파일들의 짝 저장」이나 「모두 저장」으로 만든 파일을 고르세요.' : fresh || swapped ? `짝 ${fmtCount(fresh + swapped)}개를 불러왔습니다.` : '새로 불러올 짝이 없습니다.',
      ...(swapped ? [`그 가운데 ${fmtCount(swapped)}개는 여기서 고른 짝을 바꾼 것입니다.`] : []),
      ...(got?.bad ? [`읽지 못한 파일 쌍 ${fmtCount(got.bad)}개는 뺐습니다.`] : []),
      ...(cut ? [`파일 쌍이 100개를 넘어 오래된 ${fmtCount(cut)}개를 버렸습니다.`] : []),
    ];
    this.wiped = [];
    const changed = fresh + swapped > 0;
    this.brought = { say, put: changed ? list.filter((l) => !was.includes(l)) : [], was: changed ? was.filter((l) => !list.includes(l)) : [] };
    if (changed) {
      this.store.put(list);
      this.memo.undone = this.memo.mute = false;
    }
    this.apply();
    if (changed) this.hooks.look();
  }
  private unbring({ put, was }: { put: readonly KeptLink[]; was: readonly KeptLink[] }): void {
    const [out, back] = [new Set(put.map((l) => JSON.stringify(l))), was.map((l) => JSON.stringify(l))];
    const left = this.store.all().filter((l) => !out.has(JSON.stringify(l)));
    const has = new Set(left.map((l) => JSON.stringify(l)));
    this.store.put([...was.filter((_, i) => !has.has(back[i]!)), ...left]);
    this.brought = null;
    this.apply();
    this.hooks.look();
  }
  /** 지금 파일들에 닿는 간직한 짝과, 상대 파일이 없는 것 */
  private here(all: readonly KeptLink[]): { links: KeptLink[]; absent: KeptLink[] } {
    const { links, twins, absent } = this.files.length ? recall(all, this.files, this.agreed) : none;
    return { links: [...links.flatMap((l) => [l.kept, ...l.more]), ...twins.map((t) => t.kept)], absent };
  }

  // ───────────────────────── 화면 ─────────────────────────

  private button(text: string, run: () => void, off = false): HTMLButtonElement {
    const b = h('button', { type: 'button', class: 'mini', disabled: this.locked || off }, text);
    b.addEventListener('click', run);
    return b;
  }
  /** 다시 그려도 그 안에 있던 키보드 초점을 남긴다: 같은 글의 단추가 하나면 그것, 아니면 같은 차례다. 단추가 줄었으면 마지막 단추, 하나도 없으면 창의 첫 칸이다 */
  private fill(box: HTMLElement, nodes: readonly HTMLElement[], holder = box): void {
    // 달라진 것이 없으면 그대로 둔다(화면 낭독기가 같은 말을 되풀이하지 않게)
    const html = nodes.map((n) => n.outerHTML).join('');
    if (this.drawn.get(box) === html) return;
    this.drawn.set(box, html);
    const at = [...box.querySelectorAll('button')].findIndex((b) => b === document.activeElement);
    const open = box.querySelector('details')?.open;
    const label = document.activeElement?.textContent;
    box.replaceChildren(...nodes);
    const inner = box.querySelector('details');
    if (inner && open !== undefined) inner.open = open;
    holder.hidden = !nodes.length;
    if (at < 0) return;
    const left = [...box.querySelectorAll('button')];
    const same = left.filter((b) => b.textContent === label);
    ((same.length === 1 ? same[0] : left[Math.min(at, left.length - 1)]) ?? box.closest('dialog')?.querySelector<HTMLElement>('input:not(:disabled)'))?.focus({ preventScroll: true });
  }

  private draw(): void {
    this.fill(this.top, this.topLines());
    const twin = twinsOf(this.files);
    for (const [i, row] of this.rows.entries()) this.fill(row, this.fileLines(i, twin));
    this.fill(this.shelfBody, this.shelfLines(), this.shelf);
  }

  private topLines(): HTMLElement[] {
    const all = [...this.past].flatMap(([key, past]) => [...past.keys()].filter((id) => !this.own(key).has(id)).map((id) => ({ key, id })));
    const used = all.filter(({ key, id }) => this.has(key, id)).length;
    const lines: HTMLElement[] = [];
    if (this.memo.undone && all.length) lines.push(h('p', { class: 'note' }, h('span', {}, `앞에 고른 짝 ${fmtCount(all.length)}개를 되돌려 쓰지 않습니다.`), ' ', h('span', {}, '이대로 저장하면 간직한 것에서도 지웁니다.'), ' ', this.button('다시 쓰기', () => this.undo(false))));
    else if (used) lines.push(h('p', { class: 'note' }, h('span', {}, `앞에 고른 짝 ${fmtCount(used)}개를 다시 골라 두었습니다.`), ' ', ...(this.turned ? [h('span', {}, '묶기도 그때처럼 켰습니다.'), ' '] : []), this.button('되돌리기', () => this.undo(true))));
    if (!this.store.kept) lines.push(h('p', { class: 'note' }, '고른 짝을 이 브라우저에 간직하지 못했습니다. 이 탭을 닫으면 사라집니다.'));
    return lines;
  }

  private length(metres: number | null | undefined): string {
    return Number.isFinite(metres) ? fmtLength(Number(metres!.toFixed(6)), this.hooks.unit) : '?';
  }
  private called(f: Face | MergeFace): string {
    return f.rank === 'storey' ? `${f.name || '?'} · ${this.length(f.at[0])}` : `${CLASS[f.rank]}${f.name || '?'}`;
  }
  /** 한쪽 층이 그때와 어떻게 다른지 */
  private shifts(was: Face, { now, shift }: Traced): Node[] {
    const name = data(this.called(now ?? was));
    return shift.map((s) => {
      if (s === 'gone') return h('p', { class: 'note' }, name, ' — ', h('span', {}, '지금 파일에서 찾지 못했습니다.'));
      if (s === 'twice') return h('p', { class: 'note' }, name, ' — ', h('span', {}, '맞는 것이 여럿이라 어느 것인지 정할 수 없습니다.'));
      if (s === 'name') return h('p', { class: 'note' }, h('span', {}, '이름이 달라졌습니다. 앞의 이름:'), ' ', data(was.name || '?'));
      const [a, b] = [was.at, now!.at];
      const by = Math.hypot(...b.map((v, k) => v - (a[k] ?? NaN)));
      const text = was.rank === 'storey' ? `바닥 높이가 달라졌습니다(앞에는 ${this.length(a[0])}, 지금 ${this.length(b[0])}).` : Number.isFinite(by) ? `놓인 자리가 앞과 ${this.length(by)} 다릅니다.` : '놓인 자리를 앞과 견줄 수 없습니다.';
      return h('p', { class: 'note' }, data(now!.name || '?'), ' — ', h('span', {}, text));
    });
  }
  private outText({ why, loose, rival }: Out): Node {
    const hall = loose.rank !== 'storey';
    if (why === 'auto') return h('p', { class: 'note' }, h('span', {}, hall ? '이제 이름과 자리가 같은 다른 것이 있어 그것과 묶습니다:' : '이제 이름과 높이가 같은 다른 층이 있어 그것과 묶습니다:'), ' ', data(rival?.label || '?'));
    if (why === 'failed' || loose.stuck === 'link') return h('p', { class: 'note' }, why === 'failed' ? `함께 옮길 수 없는 관계가 있어 고른 것과 묶지 않습니다(${loose.failed}).` : `옮길 수 없는 관계가 있어 묶을 수 없습니다(${loose.detail ?? ''}).`);
    return h('p', { class: 'note' }, (hall ? HALL : STUCK)[loose.stuck as keyof typeof STUCK]);
  }

  private fileLines(i: number, twin: ReadonlySet<PastFile>): HTMLElement[] {
    const file = this.files[i];
    if (!file) return [];
    const lines: HTMLElement[] = [];
    if (twin.has(file) && (this.list[i]!.picks.size || this.res.twins.some((t) => t.files.includes(file)))) lines.push(h('p', { class: 'note' }, '이름과 GlobalId가 같은 파일이 둘 이상이라, 이 파일의 짝은 간직하지도 다시 쓰지도 않습니다.'));
    else if (this.res.twins.some((t) => t.files.includes(file))) lines.push(h('p', { class: 'note' }, '앞에 짝지은 파일의 새 판으로 보이는 파일이 둘 이상이라 앞에 고른 짝을 쓰지 않았습니다.'));
    const [mine, outs] = [this.own(file.key), this.out.get(file.key)];
    const odd: HTMLElement[] = [];
    for (const link of this.res.links) {
      if (link.own !== file) continue;
      if (!link.sure) {
        // 이미 고르거나 푼 층의 것은 묻지 않는다
        const n = link.picks.filter((p) => p.own.now && p.to.now && !mine.has(p.own.now.id) && !this.list[i]!.picks.has(p.own.now.id)).length;
        if (n) lines.push(this.question(link, n));
        continue;
      }
      for (const p of link.picks) {
        const id = p.own.now?.id;
        const out = id === undefined ? undefined : outs?.get(id);
        if ((id !== undefined && mine.has(id)) || (usable(p) && !out)) continue;
        const both = !!p.own.now && !!p.to.now && !p.many;
        const can = both && (!out || out.why === 'auto');
        const name = (was: Face, { now }: Traced): HTMLElement => data(this.called(now ?? was));
        odd.push(
          h('li', {}, h('p', {}, name(p.was.own, p.own), ...(p.was.apart ? [' ', h('span', {}, '묶지 않음'), ' '] : [' → ']), name(p.was.to, p.to)), ...(p.many ? [h('p', { class: 'note' }, '앞에 둘 이상과 짝지어, 하나로 정할 수 없습니다.')] : out ? [this.outText(out)] : [...this.shifts(p.was.own, p.own), ...this.shifts(p.was.to, p.to)]), h('p', {}, ...(can ? [this.button('이 짝 쓰기', () => this.use(link, p, out?.rival)), ' '] : []), this.button('이 짝 지우기', () => this.forget(link, p)))),
        );
      }
    }
    if (odd.length) lines.push(h('details', { open: true }, h('summary', {}, `달라진 것이 있어 쓰지 않은 앞의 짝 ${fmtCount(odd.length)}개`), h('ul', { role: 'list' }, ...odd)));
    return lines;
  }
  /** 같은 파일의 새 판인지 확실하지 않다 */
  private question(link: PastLink, n: number): HTMLElement {
    const end = (now: PastFile, was: string, like: number): Node[] => {
      if (like >= 4) return [];
      const text = like === 3 ? 'GlobalId는 같지만 파일 이름이 다릅니다. 앞의 이름:' : like === 2 ? '파일 이름은 같지만 GlobalId가 절반 넘게 다릅니다.' : 'GlobalId가 절반 넘게 다르고 파일 이름도 다릅니다. 앞의 이름:';
      return [h('p', { class: 'note' }, data(now.name), ' — ', h('span', {}, text), ...(like === 2 ? [] : [' ', data(was)]))];
    };
    return h(
      'div',
      { class: 'merge-ask' },
      h('p', { class: 'note' }, `앞에 고른 짝 ${fmtCount(n)}개가 있지만, 같은 파일의 새 판인지 확실하지 않아 쓰지 않았습니다.`),
      ...end(link.own, link.was.own.name, link.like[0]),
      ...end(link.to, link.was.to.name, link.like[1]),
      this.button('같은 파일의 새 판이니 쓰기', () => this.agree(link)),
    );
  }

  private shelfLines(): HTMLElement[] {
    const all = this.store.all();
    const [total, lost] = [size(all), size(this.wiped)];
    this.shelfHead.textContent = `간직한 짝 ${fmtCount(total)}개`;
    const { links, absent } = this.here(all);
    // 그 줄에는 지금 없는 파일만 적는다
    const names = [...new Set(absent.flatMap((l) => [l.own.name, l.to.name]))].filter((n) => !this.list.some((f) => f.name === n));
    return [
      ...(total || lost ? [h('p', { class: 'hint' }, '고른 짝은 이 브라우저에만 간직하고 어디로도 보내지 않습니다. 파일 이름과, 층·건물·대지의 이름·높이·자리·GlobalId를 적습니다. 새것부터 파일 쌍 100개까지 두고, 지울 때까지 남습니다.')] : []),
      h('p', { class: 'hint' }, '짝을 파일로 저장하면 다른 기기나 브라우저에서 불러와 쓸 수 있습니다.'),
      ...(absent.length ? [h('p', { class: 'note' }, h('span', {}, `상대 파일이 지금 없어 쓰지 않은 짝 ${fmtCount(size(absent))}개:`), ' ', data(names.join(', ')))] : []),
      ...(lost ? [h('p', { class: 'note', 'aria-live': 'polite' }, h('span', {}, `간직한 짝 ${fmtCount(lost)}개를 지웠습니다. 지금 고른 것은 그대로이고, 고르기를 바꾸면 다시 간직합니다.`), ' ', this.button('지우기 되돌리기', () => this.unwipe()))] : []),
      ...(this.brought ? [h('p', { class: 'note', 'aria-live': 'polite' }, ...this.brought.say.flatMap((t) => [h('span', {}, t), ' ']), ...(this.brought.put.length ? [this.button('불러오기 되돌리기', () => this.unbring(this.brought!))] : []))] : []),
      h('p', {}, ...(total ? [this.button('이 파일들의 짝 저장', () => void this.pack(false), !links.length), ' ', this.button('모두 저장', () => void this.pack(true)), ' '] : []), this.button('짝 불러오기', () => this.bring())),
      ...(total ? [h('p', {}, this.button('이 파일들의 짝 지우기', () => this.wipe(false), !links.length), ' ', this.button('모두 지우기', () => this.wipe(true)))] : []),
    ];
  }
}
