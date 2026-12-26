/**
 * 검색·필터: 조건 줄(클래스 / 속성 / 이름 등 / 층)을 모아 contracts Filter를 만들고, 워커의 search 결과를 목록으로 보인다.
 * 결과는 「결과만 보기」(3D 격리)·「모두 고르기」로 쓴다. 조건 → Filter 바꾸기(buildFilter)는 순수 함수로 따로 둔다.
 */
import type { ExpressId, Filter, ModelIndexData, TypeCode } from '../contracts';
import { data, h, icon, keepFocus } from './dom';
import { fmtCount, readNumber } from './format';
import type { TreeModel } from './tree';
import { ROW_H, VList } from './vlist';

export type PropOp = Extract<Filter, { k: 'prop' }>['op'];
export type AttrName = Extract<Filter, { k: 'attr' }>['name'];

export type Cond =
  | { k: 'class'; cls: TypeCode; subtypes: boolean }
  | { k: 'prop'; pset: string; prop: string; op: PropOp; value: string }
  | { k: 'attr'; name: AttrName; op: '=' | '~'; value: string }
  | { k: 'storey'; id: ExpressId };

const NUMBER = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?$/;

/** 크기 비교(보다 작음·보다 큼)인가 */
const isOrder = (op: PropOp): boolean => op === '<' || op === '>';

/** 「1,200 mm」 → 수 글 「1,200」, 그 뒤 단위 글 「mm」, 다듬은 글(전각 글자·빼기 기호 U+2212는 보통 글자로). 수로 시작하지 않으면 수 글이 글 전체다 */
function splitUnit(text: string): [string, string, string] {
  const s = text.normalize('NFKC').replace(/\u2212/g, '-').trim();
  // 숫자가 끝난 데에서만 다음으로 넘어간다(105차 — format.ts PLAIN_NUMBER와 같은 까닭)
  const m = /^([-+]?[.,]*\d[\d.,]*(?![\d.,])(?:e[-+]?\d+)?)\s*([^\s\d].*)?$/is.exec(s);
  return m ? [m[1]!, m[2] ?? '', s] : [s, '', s];
}

/**
 * 속성 조건의 값. 크기 비교는 속성 고치기 칸과 같은 읽기(format.ts readNumber)로 읽은 수이고, 단위를 붙였으면 「1200 mm」 꼴 글(워커가 그 단위로 비교 — 27차).
 * 같음·다름·포함은 넣은 글 그대로 보낸다: 수 속성이면 워커가 수로 읽고, 글 속성이면 글로 견준다
 * (27차 — 전에는 「007」을 7로, 「1.10」을 1.1로 바꿔 보내 글로 적힌 번호를 찾지 못하고 다른 번호를 찾았다)
 */
export function condValue(op: PropOp, text: string): string | number | undefined {
  if (op === 'exists') return undefined;
  if (!isOrder(op)) return text.trim();
  const [num, unit, s] = splitUnit(text);
  if (NUMBER.test(num)) return unit ? s : Number(num);
  const v = readNumber(num).v;
  return v === undefined ? s : unit ? `${v} ${unit}` : v;
}

/** 채우다 만 조건 줄인지: 속성 조건의 칸(세트·이름·값) 가운데 일부만 비었다. 모두 빈 줄은 손대지 않은 줄이라 뺀다 */
export function halfFilled(c: Cond): boolean {
  if (c.k !== 'prop') return false;
  const cells = c.op === 'exists' ? [c.pset, c.prop] : [c.pset, c.prop, c.value];
  const blank = cells.filter((x) => !x.trim()).length;
  return blank > 0 && blank < cells.length;
}

/** 한 조건 → Filter(쓸 수 없는 조건이면 null — 빈 속성 이름 등) */
export function condFilter(c: Cond): Filter | null {
  switch (c.k) {
    case 'class':
      return c.cls >= 0 ? { k: 'class', cls: [c.cls], subtypes: c.subtypes } : null;
    case 'prop': {
      if (!c.pset.trim() || !c.prop.trim()) return null;
      const value = condValue(c.op, c.value);
      const one = { k: 'prop', pset: c.pset.trim(), prop: c.prop.trim(), op: c.op } as const;
      if (value === undefined) return one;
      // 같음·다름은 글 속성과도 견주므로, 쉼표가 든 수는 넣은 글과 읽은 수 둘로 견준다(26차)
      const n = (c.op === '=' || c.op === '!=') && c.value.includes(',') ? condValue('<', c.value)! : value;
      return n === value ? { ...one, value } : { k: c.op === '=' ? 'or' : 'and', of: [{ ...one, value }, { ...one, value: n }] };
    }
    case 'attr':
      return c.value.trim() ? { k: 'attr', name: c.name, op: c.op, value: c.value.trim() } : null;
    case 'storey':
      return { k: 'storey', ids: [c.id] };
  }
}

/** 조건들 → Filter(모두 만족 and·하나라도 or). 쓸 조건이 없으면 null */
export function buildFilter(conds: readonly Cond[], mode: 'and' | 'or' = 'and'): Filter | null {
  const list = conds.map(condFilter).filter((f): f is Filter => f !== null);
  if (!list.length) return null;
  return list.length === 1 ? list[0]! : { k: mode, of: list };
}

export interface SearchHost {
  search(filter: Filter): Promise<Uint32Array>;
  isolate(ids: Uint32Array, label: string): void;
  selectIds(ids: ArrayLike<number>): void;
  select(id: ExpressId): void;
  tree(): TreeModel | null;
}

const OPS: [PropOp, string][] = [
  ['=', '같음'],
  ['!=', '다름'],
  ['<', '보다 작음'],
  ['>', '보다 큼'],
  ['~', '포함'],
  ['exists', '값이 있음'],
];
const ATTRS: AttrName[] = ['Name', 'Tag', 'ObjectType', 'GlobalId', 'Description'];

/** 검색 패널 */
export class SearchPanel {
  readonly el: HTMLElement;
  private readonly rows: HTMLElement;
  private readonly mode: HTMLSelectElement;
  private readonly status: HTMLElement;
  private readonly results: HTMLElement;
  private readonly scroll: HTMLElement;
  private readonly vlist: VList;
  /** 찾은 것들 */
  ids: Uint32Array = new Uint32Array(0);
  private readonly readers: (() => Cond | null)[] = [];

  constructor(
    private readonly index: ModelIndexData,
    private readonly host: SearchHost,
  ) {
    this.rows = h('div', { class: 'conds' });
    // 글 칸의 Enter = 「찾기」(24차 — 전에는 아무 일도 없었다). 입력기가 글자를 정하는 Enter는 넘긴다
    this.rows.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing || (e.target as HTMLInputElement).type !== 'text') return;
      e.preventDefault();
      void this.run();
    });
    this.mode = h('select', { 'aria-label': '조건 묶기' }, h('option', { value: 'and' }, '모두 만족'), h('option', { value: 'or' }, '하나라도 만족'));
    const add = h('button', { type: 'button', class: 'mini' }, '조건 더하기');
    add.addEventListener('click', () => this.addRow());
    const go = h('button', { type: 'button', class: 'primary mini' }, '찾기');
    go.addEventListener('click', () => void this.run());
    this.status = h('p', { class: 'note', role: 'status' });
    const only = h('button', { type: 'button', class: 'mini' }, '결과만 보기');
    only.addEventListener('click', () => this.ids.length && this.host.isolate(this.ids, '검색 결과'));
    const all = h('button', { type: 'button', class: 'mini' }, '모두 고르기');
    all.addEventListener('click', () => this.ids.length && this.host.selectIds(this.ids));
    this.results = h('div', { class: 'results', role: 'list', 'aria-label': '검색 결과' });
    this.scroll = h('div', { class: 'results-scroll' }, this.results);
    this.vlist = new VList(this.results, this.scroll, (i) => this.resultRow(i), ROW_H);
    this.el = h('div', { class: 'search' }, this.rows, h('div', { class: 'search-acts' }, add, this.mode, go), this.status, h('div', { class: 'search-acts' }, only, all), this.scroll);
    this.addRow();
  }

  /** 조건 줄 하나 */
  addRow(initial: Cond['k'] = 'attr'): void {
    const kind = h('select', { 'aria-label': '조건 종류' }, h('option', { value: 'class' }, '클래스'), h('option', { value: 'prop' }, '속성'), h('option', { value: 'attr' }, '이름 등'), h('option', { value: 'storey' }, '층'));
    kind.value = initial;
    const fields = h('span', { class: 'cond-fields' });
    const del = h('button', { type: 'button', class: 'icon-btn', title: '조건 빼기', 'aria-label': '조건 빼기' });
    del.append(icon('close', 14));
    const row = h('div', { class: 'cond' }, kind, fields, del);
    let read: () => Cond | null = () => null;
    const build = (): void => {
      fields.replaceChildren();
      read = this.fieldsFor(kind.value as Cond['k'], fields);
    };
    const reader = (): Cond | null => read();
    kind.addEventListener('change', build);
    del.addEventListener('click', () => {
      row.remove();
      const i = this.readers.indexOf(reader);
      if (i >= 0) this.readers.splice(i, 1);
    });
    build();
    this.readers.push(reader);
    this.rows.append(row);
  }

  /** 지금 조건들(쓸 수 없는 줄은 빼고) */
  conds(): Cond[] {
    return this.readers.map((r) => r()).filter((c): c is Cond => c !== null);
  }

  async run(): Promise<void> {
    const conds = this.conds();
    // 채우다 만 줄은 빼고 찾지 않고 알린다(27차 — 전에는 알림 없이 그 줄이 빠져 나머지 조건의 결과가 나왔다)
    if (conds.some(halfFilled)) {
      this.status.textContent = '속성 조건 줄에 빈칸이 있습니다. 채우거나 그 줄을 빼 주세요';
      return;
    }
    // 크기 비교의 수를 화면 언어의 꼴로 읽지 못하면 앞 숫자만으로 찾지 않고 까닭을 알린다(26차)
    const odd = conds.map((c) => (c.k === 'prop' && isOrder(c.op) ? splitUnit(c.value)[0] : '')).find((t) => /^[-+\d.,\s]+$/.test(t) && readNumber(t).v === undefined);
    if (odd) {
      this.status.textContent = readNumber(odd).note!;
      return;
    }
    const f = buildFilter(conds, this.mode.value === 'or' ? 'or' : 'and');
    if (!f) {
      this.status.textContent = '조건을 넣어 주세요';
      return;
    }
    this.status.textContent = '찾는 중…';
    try {
      this.show(await this.host.search(f));
    } catch {
      this.status.textContent = '찾지 못했습니다';
    }
  }

  /** 층 이름을 고친 뒤 층 고르기 칸의 글을 맞춘다(고른 층은 그대로) */
  renameStorey(id: ExpressId, name: string): void {
    for (const o of this.rows.querySelectorAll<HTMLOptionElement>(`.cond-storey option[value="${id}"]`)) o.textContent = name || `#${id}`;
  }

  show(ids: Uint32Array): void {
    this.ids = ids;
    this.status.textContent = ids.length ? `${fmtCount(ids.length)}개를 찾았습니다` : '맞는 요소가 없습니다';
    this.vlist.reset(ids.length);
  }

  /** 보이는 결과 줄을 다시 그린다(이름을 고친 뒤) */
  redraw(): void {
    keepFocus(this.results, () => {
      for (const i of [...this.vlist.shown.keys()]) this.vlist.redraw(i);
    });
  }

  dispose(): void {
    this.vlist.dispose();
  }

  private resultRow(i: number): HTMLElement {
    const id = this.ids[i]!;
    const tree = this.host.tree();
    const n = tree ? tree.nodeOf(id) : -1;
    const b = h('button', { type: 'button', class: 'result', role: 'listitem' }, h('span', { class: 'cls', translate: 'no' }, n >= 0 ? tree!.className(n) : ''), data(n >= 0 ? tree!.label(n) : `#${id}`, 'name'));
    b.addEventListener('click', () => this.host.select(id));
    return b;
  }

  private fieldsFor(k: Cond['k'], box: HTMLElement): () => Cond | null {
    if (k === 'class') {
      const sel = h('select', { 'aria-label': '클래스' });
      for (const c of [...this.index.classes].sort((a, b) => a.name.localeCompare(b.name))) sel.append(h('option', { value: c.cls, translate: 'no' }, c.name));
      const sub = h('input', { type: 'checkbox', 'aria-label': '하위 클래스 포함' });
      sub.checked = true;
      box.append(sel, h('label', { class: 'inline' }, sub, '하위 포함'));
      return () => (sel.value === '' ? null : { k: 'class', cls: Number(sel.value), subtypes: sub.checked });
    }
    if (k === 'prop') {
      const pset = h('input', { type: 'text', placeholder: 'Pset_WallCommon', 'aria-label': '속성 세트' });
      const prop = h('input', { type: 'text', placeholder: 'FireRating', 'aria-label': '속성 이름' });
      const op = h('select', { 'aria-label': '비교' });
      for (const [v, label] of OPS) op.append(h('option', { value: v }, label));
      const value = h('input', { type: 'text', placeholder: '값', 'aria-label': '값' });
      op.addEventListener('change', () => (value.hidden = op.value === 'exists'));
      box.append(pset, prop, op, value);
      return () => ({ k: 'prop', pset: pset.value, prop: prop.value, op: op.value as PropOp, value: value.value });
    }
    if (k === 'attr') {
      const name = h('select', { 'aria-label': '속성' });
      for (const a of ATTRS) name.append(h('option', { value: a, translate: 'no' }, a));
      const op = h('select', { 'aria-label': '비교' }, h('option', { value: '~' }, '포함'), h('option', { value: '=' }, '같음'));
      const value = h('input', { type: 'text', placeholder: '찾을 글', 'aria-label': '찾을 글' });
      box.append(name, op, value);
      return () => ({ k: 'attr', name: name.value as AttrName, op: op.value === '=' ? '=' : '~', value: value.value });
    }
    const sel = h('select', { class: 'cond-storey', 'aria-label': '층' });
    for (const s of [...this.index.storeys].sort((a, b) => b.elevation - a.elevation)) sel.append(h('option', { value: s.id, translate: 'no' }, s.name || `#${s.id}`));
    box.append(sel);
    return () => (sel.value === '' ? null : { k: 'storey', id: Number(sel.value) });
  }
}
