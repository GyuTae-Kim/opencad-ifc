/**
 * 오른쪽 패널의 「이슈」 탭(38차): BCF 파일을 열어 주제·댓글·시점을 보이고, 시점을 누르면 그 카메라·단면·보이기·색·고른 요소로 3D 보기를 맞춘다.
 * 지금 화면으로 새 이슈와 댓글을 만들어 .bcf로 저장한다. 파일과 좌표 셈은 bcf.ts, 앱에 손대는 일은 BcfHost로만 한다. 탭을 열거나 BCF 파일을 고를 때 나눠 받는다.
 * 39차: 있는 이슈의 칸을 고치고, 목록을 거르고(상태·담당·글) 차례를 바꾸고 CSV로 저장하며, 고른 요소의 속성 칸에 걸린 이슈를 보인다. 거르기·차례 셈은 issuelist.ts
 */
import { trackExport } from 'opencad-site-kit/analytics';
import type { Viewer3d } from 'opencad-viewer3d';
import { TREE_OPENING, TREE_SPACE, TREE_SPATIAL, type ExpressId, type Rgba } from '../contracts';
import { BcfFile, colorKey, fromViewer, toViewer, type BcfShot, type BcfTopic, type BcfVersion, type BcfView, type BcfVisibility, type NewShot, type TopicEdit, type V3 } from './bcf';
import { csvBlob } from './csv';
import { data, dialogFrame, h, icon, openDialog, type ToastKind } from './dom';
import { fmtCount } from './format';
import { arrange, dayOf, issueCsv, noFilter, overdue, timeOf, type IssueSort } from './issuelist';
import type { SceneBuilder } from './scene';
import { BOX_IDS, type Box6, type PlaneSpec } from './section';
import { uiText } from './screen';
import { safeLocalStorage } from './theme';
import type { TreeModel } from './tree';
import { defaultHiddenClasses, type Visibility } from './visibility';
import './bcf.css';

type Cut = Pick<PlaneSpec, 'normal' | 'offset'>;

/** 이 화면이 앱에서 쓰는 것 */
export interface BcfHost {
  viewer(): Viewer3d | null;
  tree(): TreeModel | null;
  builder(): SceneBuilder | null;
  vis(): Visibility;
  shift(): V3;
  selected(): readonly ExpressId[];
  /** 3D 보기의 화면비(가로 ÷ 세로) */
  aspect(): number;
  docName(): string;
  guids(ids: Uint32Array): Promise<string[]>;
  byGuid(guids: string[]): Promise<Uint32Array>;
  select(ids: readonly ExpressId[]): void;
  /** 층 평면·단면·격리·숨김·X-ray·색칠을 걷고 원근 투영으로 */
  reset(): void;
  /** 바꾼 보이기 상태(vis)를 화면에 건다 */
  refresh(): void;
  /** 단면 평면들을 건다(평면 하나·섹션 박스면 그 도구로 — sectiontool.ts planes) */
  cut(planes: readonly Cut[]): void;
  read(file: Blob): Promise<ArrayBuffer>;
  /** 3D 보기의 그림(PNG, 긴 변 maxSide 이하) */
  image(maxSide: number): Promise<Blob>;
  /** 좁은 화면에서 패널을 접어 3D 보기를 드러낸다. 접었으면 true */
  peek(): boolean;
  /** 이슈 탭을 연다 */
  open(): void;
  /** 시점을 보는 동안 3D 보기 아래에 띄우는 막대(null이면 걷는다) */
  bar(el: HTMLElement | null): void;
  /** 저장하지 않은 이슈가 있는지 */
  dirty(on: boolean): void;
  notify(kind: ToastKind, text: string): void;
  /** 파일로 저장한다. 고르기 창을 닫았으면 false */
  save(blob: Blob, name: string): Promise<boolean>;
  exportName(ext: string, tail?: string): string;
}

/** 저장하는 그림의 긴 변(3.0 문서의 한도) */
const SNAPSHOT_SIDE = 1500;
/** 이보다 많은 요소를 적으면 알린다(명세 — 받는 프로그램이 느려진다) */
const MANY_COMPONENTS = 1000;
const AUTHOR_KEY = 'opencad-ifc-bcf-author';
/** 목록에 한 번에 그리는 줄 수(나머지는 「더 보기」 — 이슈가 수천 개인 파일에서도 목록이 바로 뜬다) */
const LIST_ROWS = 200;
/** 속성 칸에 처음 보이는 걸린 이슈 수 */
const LINKED_ROWS = 10;

const SORTS: [IssueSort, string][] = [
  ['file', '파일 차례'],
  ['created', '새로 만든 것 먼저'],
  ['due', '기한이 이른 것 먼저'],
  ['priority', '급한 것 먼저'],
];

/** 밖에서 만든 이슈 하나(103차): 상자는 모형 좌표(m), 그림은 PNG */
export interface NewIssue {
  title: string;
  description: string;
  guid: string;
  box: readonly number[];
  image: Uint8Array | null;
}
const isGuid = (g: string): boolean => /^[0-3][\w$]{21}$/.test(g);

/** 날짜 글 → 화면 글 */
function when(text: string, version: string, time: boolean): string {
  const d = timeOf(text, version);
  if (!d) return text;
  return d.toLocaleString(undefined, time ? { dateStyle: 'short', timeStyle: 'short' } : { dateStyle: 'medium' });
}

/** 날짜 칸(YYYY-MM-DD) → 이 기기 시간대의 그날 0시(다른 프로그램에서도 같은 날로 읽히게 시간대를 적는다) */
export function dueDate(day: string): string {
  if (!day) return '';
  const off = -new Date(`${day}T00:00:00`).getTimezoneOffset();
  const two = (n: number): string => String(Math.floor(Math.abs(n))).padStart(2, '0');
  return `${day}T00:00:00${off < 0 ? '-' : '+'}${two(off / 60)}:${two(off % 60)}`;
}

/** 지금 보이기 상태 → BCF 보이기. 적게 적히는 쪽을 바탕으로 삼는다(명세 — 숨긴 것이 적으면 모두 보이기 + 숨긴 것) */
function visibilityOf(host: BcfHost): { base: Omit<BcfVisibility, 'except'>; except: ExpressId[] } {
  const [vis, tree] = [host.vis(), host.tree()!];
  const groups = { plain: [] as [number, boolean][], space: [] as [number, boolean][], opening: [] as [number, boolean][] };
  for (const id of host.builder()!.products.keys()) {
    const f = tree.flagsOf(id);
    groups[f & TREE_SPACE ? 'space' : f & TREE_OPENING ? 'opening' : 'plain'].push([id, vis.visible(id) && !vis.ghosted(id)]);
  }
  const except: ExpressId[] = [];
  const base = (list: [number, boolean][], tie: boolean): boolean => {
    const on = list.filter((x) => x[1]).length;
    const mostly = on * 2 === list.length ? tie : on * 2 > list.length;
    for (const [id, seen] of list) if (seen !== mostly) except.push(id);
    return mostly;
  };
  return { base: { all: base(groups.plain, true), spaces: base(groups.space, false), openings: base(groups.opening, false) }, except };
}

/** BCF 보이기를 앱 상태에 건다. 보일 것이 하나도 없으면(다른 모형의 이슈) 걸지 않고 false */
function applyVisibility(host: BcfHost, v: BcfVisibility, idOf: (guid: string) => ExpressId): boolean {
  const [vis, tree] = [host.vis(), host.tree()!];
  const flip = new Set<ExpressId>();
  for (const g of v.except) {
    const id = idOf(g);
    const n = id ? tree.nodeOf(id) : -1;
    if (n < 0 || tree.t.flags[n]! & TREE_SPATIAL) flip.add(id);
    // 부분이 있는 요소는 담는 것만 적으므로 부분에도 건다(구멍은 따로 정한다)
    else for (const x of tree.subtreeIds(n)) if (x === id || !(tree.flagsOf(x) & (TREE_OPENING | TREE_SPACE))) flip.add(x);
  }
  const on: ExpressId[] = [];
  const off: ExpressId[] = [];
  const classes = new Map<number, boolean>();
  for (let n = 0; n < tree.size; n++) {
    const f = tree.t.flags[n]!;
    if (f & TREE_SPATIAL && !(f & TREE_SPACE)) continue;
    const id = tree.t.ids[n]!;
    const special = f & TREE_SPACE ? v.spaces : f & TREE_OPENING ? v.openings : null;
    if (special !== null) classes.set(tree.t.cls[n]!, special);
    ((special ?? v.all) !== flip.has(id) ? on : off).push(id);
  }
  const shapes = host.builder()!.products;
  if (shapes.size && !on.some((id) => shapes.has(id))) return false;
  for (const [cls, seen] of classes) vis.setClassVisible(cls, seen);
  if (v.all) {
    vis.hide(off.filter((id) => !vis.classHidden(id)));
    for (const id of on) if (vis.classHidden(id)) vis.shown.add(id);
  } else vis.isolate(on, '이슈 시점', true, on);
  return true;
}

export class BcfPanel {
  readonly el = h('div', { class: 'issues' });
  private readonly input = h('input', { type: 'file', accept: '.bcf,.bcfzip', hidden: true, 'aria-hidden': 'true', tabindex: -1 });
  private file: BcfFile | null = null;
  private name = '';
  private topic: BcfTopic | null = null;
  private filter = noFilter();
  /** 거르고 차례를 바꾼 목록과 그 가운데 그린 줄 수 */
  private listed: BcfTopic[] = [];
  private rows = LIST_ROWS;
  private hay = new WeakMap<BcfTopic, string>();
  /** 지금 보이는 속성 칸의 이슈 자리와 그 요소 */
  private slot: { guid: string; el: HTMLElement } | null = null;
  private dirty = false;
  private urls: string[] = [];
  /** 시점을 보기 전에 숨겨 둔 클래스(「시점 끄기」가 되돌린다) */
  private before: number[] | null = null;
  private token = 0;

  constructor(private readonly host: BcfHost) {
    this.input.addEventListener('change', () => {
      const f = this.input.files?.[0];
      this.input.value = '';
      if (f) void this.host.read(f).then((b) => this.load(new Uint8Array(b), f.name), () => this.failed());
    });
    this.draw();
  }

  /** 모형을 닫을 때 */
  close(): void {
    this.token++;
    this.file = this.topic = this.before = this.slot = null;
    this.setDirty(false);
    this.host.bar(null);
    this.draw();
  }

  /** 속성 칸(view)의 이름 아래에 이 요소가 걸린 이슈를 둘 자리를 만든다 */
  mark(guid: string, view: HTMLElement): void {
    const el = h('div');
    view.querySelector('.props-head')?.after(el);
    this.slot = { guid, el };
    this.fillSlot();
  }

  /** 연 이슈들과, 그 하나를 이 탭에서 여는 일(간섭 탭이 짝에 걸린 이슈를 보일 때 — 46차) */
  topics(): readonly BcfTopic[] {
    return this.file?.topics ?? [];
  }

  visit(t: BcfTopic): void {
    this.host.open();
    this.show(t);
  }

  private fillSlot(): void {
    const { slot, file } = this;
    if (!slot) return;
    const list = file?.linked(slot.guid) ?? [];
    if (file?.topics.length && !file.linked(slot.guid)) void file.readLinks().then(() => this.file === file && this.slot === slot && this.fillSlot());
    if (!list.length) return slot.el.replaceChildren();
    const row = (t: BcfTopic): HTMLElement => {
      const b = h('button', { type: 'button', class: 'rel-go', title: '이 이슈로 가기' }, data(t.title || t.guid));
      b.addEventListener('click', () => this.visit(t));
      return h('li', {}, b, ' ', this.tags(t));
    };
    const rows = h('ul', { class: 'rel-list' }, ...list.slice(0, LINKED_ROWS).map(row));
    const box = h('details', { class: 'set issue-links', open: true, 'data-at': 'issues' }, h('summary', { class: 'set-head' }, h('span', { class: 'set-name' }, `걸린 이슈 ${fmtCount(list.length)}개`)), rows);
    if (list.length > LINKED_ROWS) {
      const all = this.button(`${fmtCount(list.length)}개 모두 보기`, () => {
        const more = list.slice(LINKED_ROWS).map(row);
        rows.append(...more);
        all.remove();
        more[0]!.querySelector('button')!.focus();
      });
      box.append(all);
    }
    slot.el.replaceChildren(box);
  }

  async load(bytes: Uint8Array, name: string): Promise<boolean> {
    if (this.dirty && !window.confirm(uiText('저장하지 않은 이슈가 있습니다. 버리고 다른 BCF 파일을 열까요?'))) return false;
    const token = ++this.token;
    let file: BcfFile;
    try {
      file = await BcfFile.open(bytes);
    } catch {
      this.failed();
      return false;
    }
    if (token !== this.token) return false;
    this.file = file;
    this.name = name;
    this.topic = null;
    this.filter = noFilter();
    this.rows = LIST_ROWS;
    this.hay = new WeakMap();
    this.setDirty(false);
    this.draw();
    this.fillSlot();
    if (file.broken) this.host.notify('warn', `이슈 ${fmtCount(file.broken)}개는 읽지 못했습니다. 저장해도 파일에 그대로 남습니다.`);
    if (!file.writable) this.host.notify('warn', '이 BCF 파일의 판은 2.1·3.0이 아니어서 읽을 수 있는 만큼만 보입니다. 이슈와 댓글은 더할 수 없습니다.');
    return true;
  }

  private failed(): void {
    this.host.notify('error', 'BCF 파일을 읽지 못했습니다. 파일이 손상되었거나 BCF 파일이 아닙니다.');
  }

  private setDirty(on: boolean): void {
    this.dirty = on;
    this.host.dirty(on);
  }

  // ───────────────────────── 화면 ─────────────────────────

  private draw(): void {
    for (const u of this.urls.splice(0)) URL.revokeObjectURL(u);
    this.el.replaceChildren(this.input, ...(this.topic ? this.detail(this.topic) : this.list()));
  }

  private button(label: string, run: () => void, attrs: Record<string, string | boolean> = {}): HTMLButtonElement {
    const b = h('button', { type: 'button', class: 'mini', ...attrs }, label);
    b.addEventListener('click', run);
    return b;
  }

  private list(): HTMLElement[] {
    const f = this.file;
    const acts = h(
      'div',
      { class: 'issue-acts' },
      this.button('BCF 열기', () => this.input.click()),
      this.button('새 이슈', () => this.form(), { disabled: !!f && !f.writable }),
      this.button('BCF 저장', () => void this.save(), { disabled: !this.dirty }),
    );
    if (!f?.topics.length) {
      return [acts, h('p', { class: 'empty' }, 'BCF 파일(.bcf·.bcfzip)의 이슈와 시점을 여기서 봅니다. 「새 이슈」는 지금 보는 화면과 고른 요소를 담습니다.')];
    }
    const late = f.topics.filter((t) => overdue(t, f.version)).length;
    const head = h('p', { class: 'note issue-file' }, this.name ? data(this.name) : null, this.name ? ' · ' : null, h('span', {}, `이슈 ${fmtCount(f.topics.length)}개`), late ? ' · ' : null, late ? h('span', { class: 'issue-late' }, `기한 지남 ${fmtCount(late)}개`) : null, ' · ', h('span', { translate: 'no' }, `BCF ${f.version}`));
    acts.append(this.button('CSV 저장', () => void this.saveCsv(), { title: '아래에 보이는 이슈를 그 차례로 CSV 파일에 적습니다' }));
    const found = h('p', { class: 'note issue-found', role: 'status' });
    const list = h('ul', { class: 'issue-list', role: 'list' });
    const more = h('div');
    const fill = (): void => {
      const from = list.childElementCount;
      list.append(...this.listed.slice(from, this.rows).map((t) => this.row(t)));
      const left = this.listed.length - this.rows;
      more.replaceChildren(
        ...(left > 0
          ? [
              this.button(`이슈 ${fmtCount(Math.min(left, LIST_ROWS))}개 더 보기(남은 ${fmtCount(left)}개)`, () => {
                const at = this.rows;
                this.rows += LIST_ROWS;
                fill();
                // 누른 단추가 바뀌므로 초점은 새로 나온 첫 줄로
                list.children[at]?.querySelector('button')?.focus();
              }),
            ]
          : []),
      );
    };
    const redraw = (): void => {
      this.listed = arrange(f.topics, f.version, this.filter, this.hay);
      list.replaceChildren();
      fill();
      const few = this.listed.length < f.topics.length;
      found.textContent = !few ? '' : this.listed.length ? `맞는 이슈 ${fmtCount(this.listed.length)}개` : '맞는 이슈가 없습니다';
    };
    const tools = f.topics.length > 1 ? this.tools(f, () => {
      this.rows = LIST_ROWS;
      redraw();
    }) : null;
    redraw();
    return [acts, head, ...(tools ? [tools] : []), found, list, more];
  }

  /** 거르기·찾기·차례 칸 */
  private tools(f: BcfFile, changed: () => void): HTMLElement {
    const pick = (label: string, all: string, none: string, values: string[], was: string | null, set: (v: string | null) => void): HTMLSelectElement => {
      const names = [...new Set(values)].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      const el = h('select', { 'aria-label': label }, h('option', { value: '-1' }, all), ...names.map((v, i) => (v ? h('option', { value: String(i), translate: 'no' }, v) : h('option', { value: String(i) }, none))));
      // 걸러 둔 값이 파일에서 없어졌으면(그 상태의 마지막 이슈를 고친 뒤) 모두로 돌린다
      const at = was === null ? -1 : names.indexOf(was);
      if (at < 0) set(null);
      el.value = String(at);
      el.addEventListener('change', () => {
        set(el.value === '-1' ? null : names[Number(el.value)]!);
        changed();
      });
      return el;
    };
    const find = h('input', { type: 'text', placeholder: '제목·설명·댓글에서 찾기', 'aria-label': '이슈 찾기', value: this.filter.text });
    find.addEventListener('input', () => {
      this.filter.text = find.value;
      changed();
    });
    const status = pick('상태로 거르기', '모든 상태', '상태 없음', f.topics.map((t) => t.status), this.filter.status, (v) => (this.filter.status = v));
    const who = pick('담당으로 거르기', '모든 담당', '담당 없음', f.topics.map((t) => t.assignedTo), this.filter.who, (v) => (this.filter.who = v));
    const sort = h('select', { 'aria-label': '이슈 차례' }, ...SORTS.map(([v, label]) => h('option', { value: v }, label)));
    sort.value = this.filter.sort;
    sort.addEventListener('change', () => {
      this.filter.sort = sort.value as IssueSort;
      changed();
    });
    return h('div', { class: 'issue-tools' }, find, status, who, sort);
  }

  private row(t: BcfTopic): HTMLElement {
    const b = h('button', { type: 'button', class: 'issue-row' }, data(t.title || t.guid, 'name'), this.tags(t));
    b.addEventListener('click', () => this.show(t));
    return h('li', {}, b);
  }

  /** 목록 줄 아래의 상태·종류·우선순위·담당·기한·댓글 수 */
  private tags(t: BcfTopic): HTMLElement {
    const v = this.file!.version;
    return h(
      'span',
      { class: 'issue-tags' },
      ...[t.status, t.type, t.priority].filter(Boolean).map((x) => h('span', { class: 'badge' }, data(x))),
      t.assignedTo ? data(t.assignedTo, 'dim') : null,
      t.due ? h('span', { class: 'dim' }, h('span', {}, '기한'), ' ', data(when(t.due, v, false))) : null,
      overdue(t, v) ? h('span', { class: 'issue-late' }, '기한 지남') : null,
      t.comments.length ? h('span', { class: 'dim' }, `댓글 ${fmtCount(t.comments.length)}개`) : null,
    );
  }

  private show(t: BcfTopic | null): void {
    const last = this.topic;
    this.topic = t;
    this.draw();
    // 누른 줄·단추가 없어지므로 초점을 새 화면의 첫 단추로(목록으로 돌아가면 보던 이슈의 줄로)
    const rows = [...this.el.querySelectorAll<HTMLElement>('.issue-row')];
    // 고친 뒤 거르기에서 빠진 이슈면 찾기 칸으로
    (t ? this.el.querySelector<HTMLElement>('.issue-back') : (rows[this.listed.indexOf(last!)] ?? this.el.querySelector<HTMLElement>('.issue-tools input, button')))?.focus({ preventScroll: !!t });
    if (t) this.el.scrollIntoView?.({ block: 'start' });
  }

  private detail(t: BcfTopic): HTMLElement[] {
    const v = this.file!.version;
    const back = this.button('이슈 목록', () => this.show(null), { class: 'mini issue-back' });
    back.prepend(icon('chevronRight', 14));
    const rows: [string, string][] = [
      ['상태', t.status],
      ['종류', t.type],
      ['우선순위', t.priority],
      ['단계', t.stage],
      ['담당', t.assignedTo],
      ['기한', t.due && when(t.due, v, false)],
      ['이름표', t.labels.join(', ')],
      ['만든 사람', t.author],
      ['만든 날짜', t.created && when(t.created, v, true)],
      ['고친 사람', t.modifiedBy],
      ['고친 날짜', t.modified && when(t.modified, v, true)],
    ];
    const late = overdue(t, v);
    const body = h('tbody', {}, ...rows.filter((r) => r[1]).map(([k, x]) => h('tr', {}, h('th', { scope: 'row' }, k), h('td', {}, data(x), ...(late && k === '기한' ? [' ', h('span', { class: 'issue-late' }, '기한 지남')] : [])))));
    const pinned = new Set(t.comments.map((c) => c.view).filter(Boolean));
    const out = [
      h('div', { class: 'issue-acts' }, back, this.file!.writable ? this.button('이슈 고치기', () => this.form(t), { class: 'mini issue-edit' }) : null, this.button('BCF 저장', () => void this.save(), { disabled: !this.dirty })),
      h('h3', { class: 'issue-title' }, data(t.title || t.guid)),
      h('table', { class: 'set-table rel-table' }, body),
      t.description ? h('p', { class: 'issue-text' }, data(t.description)) : null,
      // 댓글이 가리키는 시점은 그 댓글에 둔다
      ...t.shots.filter((s) => !pinned.has(s.guid)).map((s) => this.shotView(t, s)),
      t.others ? h('p', { class: 'note' }, `링크·문서·관련 이슈 같은 항목 ${fmtCount(t.others)}개는 여기 보이지 않지만, 저장해도 파일에 그대로 남습니다.`) : null,
      ...t.comments.map((c) => {
        const s = c.view && t.shots.find((x) => x.guid === c.view);
        return h('div', { class: 'issue-comment' }, h('div', { class: 'dim' }, data(c.author), ' · ', data(when(c.date, v, true))), c.text ? h('p', { class: 'issue-text' }, data(c.text)) : null, s ? this.shotView(t, s) : null);
      }),
      this.file!.writable ? this.commentForm(t) : null,
    ];
    return out.filter((x) => x !== null);
  }

  /** 시점: 그림(있으면)과 「시점 보기」 */
  private shotView(t: BcfTopic, s: BcfShot): HTMLElement {
    const bytes = this.file!.data(t, s.snapshot);
    const go = this.file!.data(t, s.file) ? this.button('시점 보기', () => void this.go(t, s)) : null;
    if (!bytes) return h('div', { class: 'issue-shot' }, go);
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: bytes[0] === 0xff ? 'image/jpeg' : 'image/png' }));
    this.urls.push(url);
    return h('div', { class: 'issue-shot' }, h('img', { src: url, alt: '시점 그림', loading: 'lazy' }), go);
  }

  private authorField(): HTMLInputElement {
    return h('input', { type: 'text', value: safeLocalStorage()?.getItem(AUTHOR_KEY) ?? '', autocomplete: 'name' });
  }

  private keepAuthor(name: string): void {
    try {
      safeLocalStorage()?.setItem(AUTHOR_KEY, name);
    } catch {
      /* 저장소가 가득 참 등 — 다음에 다시 적는다 */
    }
  }

  private commentForm(t: BcfTopic): HTMLElement {
    const text = h('textarea', { rows: 3, 'aria-label': '댓글' });
    const author = this.authorField();
    const shot = h('input', { type: 'checkbox' });
    const msg = h('p', { class: 'edit-err', role: 'status' });
    const ok = h('button', { type: 'submit', class: 'mini' }, '댓글 달기');
    const form = h('form', { class: 'issue-form' }, text, h('label', { class: 'field' }, h('span', {}, '작성자'), author), h('label', { class: 'issue-check' }, shot, h('span', {}, '지금 보는 화면 담기')), msg, ok);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const [body, who] = [text.value.trim(), author.value.trim()];
      if (!body || !who) return void (msg.textContent = '댓글과 작성자를 적어 주세요.');
      ok.disabled = true;
      void this.capture(shot.checked).then((s) => {
        if (this.topic !== t) return;
        this.keepAuthor(who);
        this.file!.addComment(t, who, body, s);
        this.changed(t);
        this.draw();
        this.el.querySelector<HTMLElement>('textarea')?.focus({ preventScroll: true });
      });
    });
    return form;
  }

  /** 이슈를 더하거나 고친 뒤 */
  private changed(t: BcfTopic): void {
    this.hay.delete(t);
    this.setDirty(true);
    this.fillSlot();
  }

  /** 다른 탭의 결과(비교·IDS 검사)로 새 이슈 창을 연다(40차). 고른 요소와 지금 화면은 만들 때 담는다 */
  compose(title: string, description: string, type = ''): void {
    if (this.file && !this.file.writable) return this.host.notify('warn', '연 BCF 파일의 판은 2.1·3.0이 아니어서 이슈를 더할 수 없습니다.');
    this.form(null, { title, description, type });
  }

  /** 새 이슈를 만드는 창(filled: 미리 채울 글). 이슈(t)를 주면 그 칸을 고치는 창 */
  private form(t: BcfTopic | null = null, filled?: Pick<TopicEdit, 'title' | 'description' | 'type'>): void {
    const { dlg, body, foot, close } = dialogFrame(t ? '이슈 고치기' : '새 이슈', 'issue-dlg');
    const text = (label: string, options?: string[]): HTMLInputElement => {
      const x = h('input', { type: 'text' });
      const id = `issue-${label}`;
      if (options?.length) x.setAttribute('list', id);
      body.append(h('label', { class: 'field' }, h('span', {}, label), x), ...(options?.length ? [h('datalist', { id }, ...options.map((o) => h('option', { value: o })))] : []));
      return x;
    };
    const field = <T extends HTMLElement>(label: string, x: T): T => {
      body.append(h('label', { class: 'field' }, h('span', {}, label), x));
      return x;
    };
    const f = this.file;
    const title = text('제목');
    const status = text('상태', f?.options('TopicStatuses') ?? ['Open', 'Closed']);
    const type = text('종류', f?.options('TopicTypes') ?? ['Issue', 'Clash', 'Request']);
    const priority = text('우선순위', f?.options('Priorities').length ? f.options('Priorities') : ['Critical', 'High', 'Normal', 'Low']);
    const assignedTo = text('담당', f?.options('Users'));
    const due = field('기한', h('input', { type: 'date' }));
    const description = field('설명', h('textarea', { rows: 3 }));
    const author = field(t ? '고치는 사람' : '작성자', this.authorField());
    // 연 파일이 있으면 그 판을 지킨다
    const version = f ? null : field('BCF 판', h('select', {}, h('option', { value: '2.1' }, '2.1'), h('option', { value: '3.0' }, '3.0')));
    const shot = h('input', { type: 'checkbox' });
    shot.checked = !t;
    const msg = h('p', { class: 'edit-err', role: 'status' });
    if (!t) body.append(h('label', { class: 'issue-check' }, shot, h('span', {}, '지금 보는 화면 담기')), h('p', { class: 'hint' }, '화면의 시점·단면·보이는 요소·색과 고른 요소, 그림을 함께 적습니다.'));
    else if (f!.version === '3.0') body.append(h('p', { class: 'hint' }, '이 파일의 목록(extensions.xml)에 없는 상태·종류·우선순위·담당을 적으면 그 목록에도 더합니다.'));
    body.append(msg);
    const inputs = { title, status, type, priority, assignedTo, due, description };
    const read = (): TopicEdit => Object.fromEntries(Object.entries(inputs).map(([k, x]) => [k, x.value.trim()])) as unknown as TopicEdit;
    if (t) for (const k of Object.keys(inputs) as (keyof TopicEdit)[]) inputs[k].value = k === 'due' ? dayOf(t.due, f!.version) : t[k];
    if (filled) [title.value, description.value, type.value] = [filled.title, filled.description, filled.type];
    // 칸이 글을 다듬으므로(줄바꿈·날짜의 시각) 파일 글이 아니라 처음 칸에 든 글과 견준다
    const was = read();
    const no = h('button', { type: 'button' }, '취소');
    no.addEventListener('click', close);
    const ok = h('button', { type: 'button', class: 'primary' }, t ? '적용' : '이슈 만들기');
    const make = async (now: TopicEdit, who: string): Promise<void> => {
      ok.disabled = true;
      const token = this.token;
      const [s, project] = await Promise.all([this.capture(shot.checked), this.project()]);
      if (token !== this.token) return close();
      this.keepAuthor(who);
      this.file ??= BcfFile.create((version?.value ?? '2.1') as BcfVersion);
      const made = this.file.addTopic({ ...now, due: dueDate(now.due), author: who }, s, { name: this.host.docName(), project });
      this.changed(made);
      close();
      if (filled) this.host.open();
      this.show(made);
    };
    const apply = (at: BcfTopic, to: Partial<TopicEdit>, who: string): void => {
      this.keepAuthor(who);
      if (this.file === f && f!.edit(at, to, who)) this.changed(at);
      close();
      this.draw();
      this.el.querySelector<HTMLElement>('.issue-edit')?.focus({ preventScroll: true });
    };
    ok.addEventListener('click', () => {
      const now = read();
      const who = author.value.trim();
      const to = Object.fromEntries(Object.entries(now).filter(([k, v]) => v !== was[k as keyof TopicEdit])) as Partial<TopicEdit>;
      if (t && !Object.keys(to).length) return close();
      if (!who || (t ? to.title === '' : !now.title)) return void (msg.textContent = '제목과 작성자를 적어 주세요.');
      if (!t) return void make(now, who);
      if (f!.version === '3.0' && (to.status === '' || to.type === '')) return void (msg.textContent = 'BCF 3.0은 상태와 종류를 비울 수 없습니다.');
      apply(t, to.due === undefined ? to : { ...to, due: dueDate(to.due) }, who);
    });
    foot.append(no, ok);
    openDialog(dlg);
    title.focus();
  }

  /**
   * 다른 창이 만든 이슈들을 한꺼번에 더한다(103차 — 현장 점검의 고칠 것). 제목과 설명이 같은 이슈가 이미 있으면 더하지 않는다. 새로 더한 수를 준다.
   * 시점은 부재의 상자를 앞 왼쪽 위에서 내려다본 것이다: 화면을 하나씩 옮기며 찍지 않는다
   */
  async addMany(list: readonly NewIssue[], author: string): Promise<number> {
    if (this.file && !this.file.writable) return this.host.notify('warn', '연 BCF 파일의 판은 2.1·3.0이 아니어서 이슈를 더할 수 없습니다.'), 0;
    const token = this.token;
    const project = await this.project();
    if (token !== this.token) return 0;
    this.file ??= BcfFile.create('2.1');
    const has = new Set(this.file.topics.map((t) => `${t.title}\n${t.description}`));
    let made: BcfTopic | null = null;
    let n = 0;
    for (const { title, description, guid, box, image } of list) {
      if (has.has(`${title}\n${description}`)) continue;
      const [a, b] = [box.slice(0, 3), box.slice(3)];
      const mid = a.map((v, k) => (v + b[k]!) / 2) as V3;
      const far = Math.max(2, Math.hypot(...(a.map((v, k) => b[k]! - v) as V3)) * 1.6);
      const dir: V3 = [0.48, 0.64, -0.6];
      const eye = mid.map((v, k) => v - dir[k]! * far) as V3;
      const shot: NewShot = { view: { camera: { ortho: false, eye, dir, up: [0.36, 0.48, 0.8], size: 60, aspect: 4 / 3 }, planes: [], selected: isGuid(guid) ? [guid] : [], visibility: { all: true, spaces: false, openings: false, except: [] }, colors: [], drawings: 0 }, image };
      made = this.file.addTopic({ title, description, type: '', status: '', assignedTo: '', due: '', author }, shot, { name: this.host.docName(), project });
      n++;
    }
    if (made) this.changed(made);
    this.draw();
    return n;
  }

  /** 이 모형의 IfcProject GlobalId */
  private async project(): Promise<string> {
    const root = this.host.tree()?.t.ids[0];
    const [g] = root ? await this.host.guids(Uint32Array.of(root)).catch(() => ['']) : [''];
    return g && isGuid(g) ? g : '';
  }

  /** 보이는 목록을 CSV로 */
  private async saveCsv(): Promise<void> {
    try {
      if (await this.host.save(csvBlob(issueCsv(this.listed, this.file!.version, uiText)), this.host.exportName('csv', uiText('이슈')))) trackExport('csv');
    } catch {
      this.host.notify('error', 'CSV 파일을 저장하지 못했습니다.');
    }
  }

  private async save(): Promise<void> {
    if (!this.file) return;
    try {
      const name = this.name || this.host.exportName('bcf');
      if (!(await this.host.save(await this.file.blob(), name))) return;
      this.name = name;
      this.setDirty(false);
      this.draw();
    } catch {
      this.host.notify('error', 'BCF 파일을 저장하지 못했습니다.');
    }
  }

  // ───────────────────────── 시점 ─────────────────────────

  /** 지금 화면을 시점으로 담는다 */
  private async capture(on: boolean): Promise<NewShot | null> {
    const { host } = this;
    const v = host.viewer();
    const b = host.builder();
    if (!on || !v || !b || !host.tree()) return null;
    const shift = host.shift();
    const center = middle(b.bounds() as Box6 | null);
    const seen = visibilityOf(host);
    const groups = new Map<string, { color: Rgba; ids: number[] }>();
    for (const [id, color] of host.vis().colors) {
      if (!b.products.has(id)) continue;
      const k = colorKey(color);
      const g = groups.get(k) ?? { color, ids: [] };
      g.ids.push(id);
      groups.set(k, g);
    }
    const planes = v.sections.map((s) => {
      const n = s.normal as V3;
      const k = s.offset - (n[0] * center[0] + n[1] * center[1] + n[2] * center[2]);
      return { at: center.map((c, i) => c + n[i]! * k + shift[i]!) as V3, dir: [...n] as V3 };
    });
    const camera = fromViewer(v.getCamera(), shift, host.aspect());
    const lists = [[...host.selected()], seen.except, ...[...groups.values()].map((g) => g.ids)];
    const image = await host.image(SNAPSHOT_SIDE).then(async (x) => new Uint8Array(await host.read(x))).catch(() => null);
    const flat = await host.guids(Uint32Array.from(lists.flat())).catch(() => [] as string[]);
    let at = 0;
    const [selected, except, ...painted] = lists.map((l) => flat.slice(at, (at += l.length)).filter(isGuid));
    if (Math.max(selected!.length, except!.length, ...painted.map((p) => p.length)) > MANY_COMPONENTS) this.host.notify('info', `요소를 ${fmtCount(MANY_COMPONENTS)}개 넘게 적은 시점입니다. 다른 프로그램에서 느리게 열릴 수 있습니다.`);
    const colors = [...groups.values()].map((g, i) => ({ color: g.color, guids: painted[i]! })).filter((g) => g.guids.length);
    return { view: { camera, planes, selected: selected!, visibility: { ...seen.base, except: except! }, colors, drawings: 0 }, image };
  }

  /** 시점으로 간다: 보이기·색·단면·고른 요소·카메라 */
  private async go(t: BcfTopic, s: BcfShot): Promise<void> {
    const { host } = this;
    const view = this.file!.view(t, s);
    const v = host.viewer();
    if (!v || !host.tree() || !host.builder()) return host.notify('warn', '3D 보기가 없어 시점을 볼 수 없습니다(WebGL2가 필요합니다).');
    if (!view) return host.notify('error', '시점 파일을 읽지 못했습니다.');
    const all = [...new Set([...view.selected, ...(view.visibility?.except ?? []), ...view.colors.flatMap((c) => c.guids)])];
    const token = ++this.token;
    const found = all.length ? await host.byGuid(all).catch(() => new Uint32Array(all.length)) : new Uint32Array(0);
    if (token !== this.token) return;
    const ids = new Map(all.map((g, i) => [g, found[i]!]));
    const idOf = (g: string): ExpressId => ids.get(g) ?? 0;
    const vis = host.vis();
    this.before ??= [...vis.hiddenClasses];
    host.reset();
    this.hideClasses(defaultHiddenClasses(host.tree()!));
    const shown = !view.visibility || applyVisibility(host, view.visibility, idOf);
    vis.setColors(view.colors.map((c) => ({ color: c.color, ids: c.guids.map(idOf).filter(Boolean) })));
    host.refresh();
    const picked = view.selected.map(idOf).filter(Boolean);
    host.select(picked);
    const shift = host.shift();
    const planes = view.planes.map((p): Cut => {
      const k = Math.hypot(...p.dir);
      const normal = p.dir.map((x) => x / k) as V3;
      return { normal, offset: normal.reduce((n, x, i) => n + x * (p.at[i]! - shift[i]!), 0) };
    });
    host.cut(planes);
    const b = host.builder()!;
    if (view.camera) void v.flyTo(toViewer(view.camera, shift, host.aspect(), (b.bounds(picked) ?? b.bounds()) as Box6 | null));
    const title = h('span', { class: 'legend-path' }, data(t.title || t.guid));
    const back = this.button('이슈 보기', () => {
      host.open();
      this.el.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
    });
    host.bar(h('div', { class: 'issue-bar' }, title, back, this.button('시점 끄기', () => this.leave())));
    // 접은 패널의 단추에 있던 초점은 3D 보기 위의 막대로
    if (host.peek()) back.focus({ preventScroll: true });
    this.say(view, all.length - all.filter(idOf).length, shown);
  }

  /** 시점에서 그대로 옮기지 못한 것을 알린다 */
  private say(view: BcfView, missing: number, shown: boolean): void {
    const { host } = this;
    if (!shown) host.notify('warn', '시점에서 보이게 한 요소가 이 모형에 하나도 없어 모두 보입니다. 다른 모형의 이슈일 수 있습니다.');
    else if (missing) host.notify('warn', `시점이 가리키는 요소 ${fmtCount(missing)}개가 이 모형에 없습니다.`);
    if (!view.camera) host.notify('warn', '시점에 카메라가 없어 보는 자리는 그대로 두었습니다.');
    if (view.planes.length > BOX_IDS.length) host.notify('warn', `단면은 ${BOX_IDS.length}개까지 자릅니다. 나머지 ${fmtCount(view.planes.length - BOX_IDS.length)}개는 자르지 않았습니다.`);
    if (view.drawings) host.notify('info', `시점에 그린 선·그림 ${fmtCount(view.drawings)}개는 3D 보기에 그리지 않습니다. 시점 그림에서 볼 수 있습니다.`);
  }

  private hideClasses(classes: Iterable<number>): void {
    const vis = this.host.vis();
    vis.hiddenClasses.clear();
    vis.shown.clear();
    for (const c of classes) vis.hiddenClasses.add(c);
  }

  /** 시점을 걷고 보기 전에 숨겨 둔 클래스로 돌린다 */
  private leave(): void {
    const { host } = this;
    host.reset();
    this.hideClasses(this.before ?? []);
    this.before = null;
    host.refresh();
    host.select([]);
    host.bar(null);
  }
}

const middle = (b: Box6 | null): V3 => (b ? [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2] : [0, 0, 0]);
