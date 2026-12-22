/**
 * 속성 패널: ElementInfo(속성·Pset·Qto·재질·분류)를 세트마다 표로 그린다.
 * - 형식(IfcTypeObject)에서 물려받은 세트는 「형식에서」 표, 여러 요소가 함께 쓰는 세트는 함께 쓰는 수를 보인다.
 * - 고칠 수 있는 값(editable)은 연필 단추로 그 자리에서 고친다 — Enter로 적용, Esc로 그만. 적용은 host.edit가 EditCommand로 바꿔 워커에 보낸다.
 * - 관계(37차)는 relationsview.ts가 만든 칸을 받아 세트들 뒤에 둔다.
 * - 분류 추가는 아래 작은 칸(체계 이름·코드·이름)으로 classify 명령을 만든다.
 */
import type { EditCommand, ElementInfo, ModelIndexData, PropInput, PropValue, PropertySetView, PropertyView } from '../contracts';
import { data, h, icon, nameData } from './dom';
import { fmtValue, readNumber, valueIsUi } from './format';

export type AttrName = Extract<EditCommand, { c: 'setAttr' }>['attr'];
const EDITABLE_ATTRS: readonly AttrName[] = ['Name', 'Description', 'ObjectType', 'Tag', 'LongName'];

export interface PropsHost {
  /** 편집 명령을 보낸다(성공하면 패널을 다시 그린다) */
  edit(cmd: EditCommand): Promise<void>;
  /** 글을 클립보드에 */
  copy(text: string, what: string): void;
  /** 고른 요소 전체(편집 대상 — 여럿이면 모두에 같은 값) */
  targets(): number[];
  /** 편집 대상과, 그것들의 형식을 함께 쓰는 요소를 모두 센 수(형식의 값을 고칠 때 바뀌는 범위) */
  reach(): number;
  /** 고치지 않는 파일의 요소면(42차 — 겹친 파일) 맨 위에 둘 줄. 값을 고치는 단추와 「분류 추가」를 두지 않는다 */
  view?: HTMLElement;
}

export const KIND_TEXT: Record<PropertySetView['kind'], string> = {
  attributes: '기본 속성',
  pset: '속성 세트',
  qto: '수량',
  material: '재질',
  classification: '분류',
  map: '지도 좌표(배치 원점)',
};

/** 속성 값의 입력 형(IFC 정의형). 워커가 준 valueType이 있으면 그것 */
export function inputType(p: PropertyView): string {
  if (p.valueType) return p.valueType.toUpperCase();
  switch (p.value.k) {
    case 'num':
      return 'IFCREAL';
    case 'bool':
      return 'IFCBOOLEAN';
    default:
      return 'IFCLABEL';
  }
}

/**
 * 입력 글 → PropInput 값(수 형이면 수로, 빈 글은 null). 수로 읽지 못하면 값이 없고 note가 까닭이다. 읽은 수를 알려야 하는 글이면 note가 읽은 값(format.ts readNumber).
 * 지금 값이 글이면 글로 둔다(26차 — 전에는 글로 적는 IfcDescriptiveMeasure도 이름의 MEASURE 때문에 수만 받았다)
 */
export function parseInput(p: PropertyView, text: string): { value?: PropInput['value']; note?: string } {
  if (p.value.k === 'list') return parseLines(p.value.v[0]!, text);
  const t = text.trim();
  // IfcLogical은 「알 수 없음」도 값(.U.)이고 IfcBoolean에는 없어 값을 비운다(28차 — 전에는 둘 다 비워, 알 수 없음이던 IfcLogical이 형식까지 사라졌다)
  if (p.value.k === 'bool') return { value: t === 'true' ? true : t === 'false' ? false : inputType(p) === 'IFCLOGICAL' ? 'U' : null };
  if (!t) return { value: null };
  if (p.value.k === 'num' || (p.value.k !== 'text' && /REAL|MEASURE|INTEGER|NUMBER|RATIO/.test(inputType(p)) && inputType(p) !== 'IFCDESCRIPTIVEMEASURE')) {
    const { v: value, note } = readNumber(t, p.value.k === 'num' ? p.value.unit : undefined);
    return { value, note };
  }
  return { value: text };
}

/** 목록 값(IfcPropertyListValue): 한 줄에 값 하나, 빈 줄은 넘긴다. 수는 첫 값(one)의 단위로 읽는다(36차) */
function parseLines(one: PropValue, text: string): { value?: PropInput['value']; note?: string } {
  const lines = text.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  if (one.k !== 'num') return { value: lines };
  const read = lines.map((x) => readNumber(x, one.unit));
  const bad = read.find((r) => r.v === undefined);
  if (bad) return { note: bad.note };
  return { value: read.map((r) => r.v!), note: read.find((r) => r.note)?.note };
}

/**
 * 속성 칸(box — 굴리는 칸)의 표를 새 것으로 바꾼다. 같은 요소를 다시 그린 것이면(고친 뒤·되돌리기) 굴림과 접어 둔 세트를 남기고,
 * 칸 안에 있던 초점은 같은 속성의 「값 고치기」 단추로 옮긴다(그 줄이 없어졌으면 그 세트의 이름 줄). 24차 — 전에는 고칠 때마다 맨 위로 튀고
 * 접은 세트가 다시 펼쳐지고 초점이 문서로 빠졌다
 */
export function replaceProps(box: HTMLElement, view: HTMLElement): void {
  const active = box.contains(document.activeElement) ? document.activeElement! : null;
  const row = active?.closest('tr')?.dataset.at;
  const set = active?.closest('details')?.dataset.at;
  const folds = new Map([...box.querySelectorAll('details')].map((d) => [d.dataset.at, d.open]));
  const top = box.scrollTop;
  for (const d of view.querySelectorAll('details')) d.open = folds.get(d.dataset.at) ?? d.open;
  box.replaceChildren(view);
  box.scrollTop = top;
  if (!active) return;
  const at = (tag: 'tr' | 'details', key: string | undefined): HTMLElement | undefined => [...view.querySelectorAll(tag)].find((e) => e.dataset.at === key);
  (at('tr', row)?.querySelector('button') ?? at('details', set)?.querySelector('summary') ?? view.querySelector('button'))?.focus({ preventScroll: true });
}

/** 패널 본문(요소 하나). count는 고른 요소 수(여럿이면 안내를 단다 — 함께 고른 공간 구조는 고치는 대상이 아니라 그 수를 뺀다) */
export function propsView(info: ElementInfo, host: PropsHost, count = 1, relations?: HTMLElement | null): HTMLElement {
  const box = h('div', { class: 'props' }, host.view);
  if (count > 1) {
    // 35차 전에는 층·실을 함께 골라도 「모두에 적용」이라 했다
    const n = host.targets().length;
    const said = n < count ? `${count}개를 골랐습니다. 마지막에 고른 요소의 속성을 보입니다. 고친 값은 함께 고른 층·실 같은 공간 구조를 뺀 ${n}개에 적용됩니다.` : `${count}개를 골랐습니다. 마지막에 고른 요소의 속성을 보입니다. 고친 값은 고른 요소 모두에 적용됩니다.`;
    box.append(h('p', { class: 'note' }, said));
  }
  const guidBtn = h('button', { type: 'button', class: 'icon-btn', title: 'GUID 복사', 'aria-label': 'GUID 복사' });
  guidBtn.append(icon('copy', 14));
  guidBtn.addEventListener('click', () => host.copy(info.guid, 'GUID'));
  const head = h(
    'div',
    { class: 'props-head' },
    h('div', { class: 'props-title' }, data(info.name || info.cls, 'pname')),
    h('div', { class: 'props-cls' }, data(info.cls)),
    h('div', { class: 'props-guid' }, h('span', { class: 'k' }, 'GUID'), data(info.guid, 'mono'), guidBtn),
  );
  if (info.type) head.append(h('div', { class: 'props-line' }, h('span', { class: 'k' }, '형식'), data(info.type.name || `#${info.type.id}`), h('span', { class: 'sub', translate: 'no' }, info.type.cls)));
  if (info.container) head.append(h('div', { class: 'props-line' }, h('span', { class: 'k' }, '위치'), data(info.container.name || `#${info.container.id}`)));
  box.append(head);
  // 이름이 같은 세트가 둘이면 차례를 붙여 구별한다(29차 — 전에는 열쇠가 같아, 둘째 세트를 고치면 접어 둔 첫 세트가 펼쳐지고 초점이 첫 세트로 갔다)
  const seen = new Map<string, number>();
  for (const set of info.sets) {
    const at = `${set.kind}/${set.source}/${set.name}`;
    const nth = seen.get(at) ?? 0;
    seen.set(at, nth + 1);
    box.append(setView(set, host, nth ? `${at}#${nth + 1}` : at));
  }
  if (relations) box.append(relations);
  if (!host.view) box.append(classifyForm(host));
  return box;
}

function setView(set: PropertySetView, host: PropsHost, at: string): HTMLElement {
  const name = set.name || KIND_TEXT[set.kind];
  // 이름이 종류 표기와 같으면(기본 속성 — 파일 글이 아니라 앱 글) 번역되는 화면 글로 두고 종류 꼬리표를 다시 붙이지 않는다
  const own = name === KIND_TEXT[set.kind];
  const title = h('summary', { class: 'set-head' }, own ? h('span', { class: 'set-name' }, name) : nameData(name, 'set-name'), own ? null : h('span', { class: `kind ${set.kind}` }, KIND_TEXT[set.kind]));
  if (set.source === 'type') title.append(h('span', { class: 'badge type', title: '형식에 둔 값을 물려받았습니다' }, '형식에서'));
  if (set.sharedBy > 1) title.append(h('span', { class: 'badge shared' }, `${set.sharedBy}개가 함께 씀`));
  const table = h('table', { class: 'set-table' });
  const body = h('tbody');
  for (const p of set.props) body.append(propRow(set, p, host, at));
  if (!set.props.length) body.append(h('tr', {}, h('td', { class: 'empty', colspan: 3 }, '값이 없습니다')));
  table.append(body);
  const det = h('details', { class: `set ${set.kind}`, open: true, 'data-at': at }, title, table);
  return det;
}

function propRow(set: PropertySetView, p: PropertyView, host: PropsHost, at: string): HTMLElement {
  const value = fmtValue(p.value);
  const valCell = h('td', { class: 'v' }, valueIsUi(p.value) ? h('span', {}, value) : data(value));
  const row = h('tr', { 'data-at': `${at}/${p.name}` }, h('th', { scope: 'row', title: p.description ?? '' }, nameData(p.name)), valCell);
  if (host.view) return row;
  const cmd = editKind(set, p);
  if (p.editable && cmd) {
    const b = h('button', { type: 'button', class: 'icon-btn', title: '값 고치기', 'aria-label': '값 고치기' });
    b.append(icon('edit', 14));
    b.addEventListener('click', () => startEdit(set, p, valCell, host, b));
    row.append(h('td', { class: 'act' }, b));
  } else if (set.kind === 'pset') {
    // 고칠 수 없는 속성은 연필 자리에 까닭을 여는 단추를 둔다(36차 — 전에는 빈칸이라 왜 못 고치는지 알 수 없었다)
    const b = h('button', { type: 'button', class: 'icon-btn', title: '고칠 수 없는 까닭', 'aria-label': '고칠 수 없는 까닭', 'aria-expanded': 'false' });
    b.append(icon('info', 14));
    const why = h('span', { class: 'note why', role: 'status' });
    valCell.append(why);
    b.addEventListener('click', () => {
      why.textContent = why.textContent ? '' : fixedWhy(p);
      b.setAttribute('aria-expanded', String(!!why.textContent));
    });
    row.append(h('td', { class: 'act' }, b));
  } else row.append(h('td', { class: 'act' }));
  return row;
}

/** 속성 세트의 값을 여기서 고칠 수 없는 까닭(36차) */
export function fixedWhy(p: PropertyView): string {
  if (p.nested) return '속성 안에 겹친 속성(IfcComplexProperty)이라 여기서 고칠 수 없습니다.';
  switch (p.entity.toUpperCase()) {
    case 'IFCPROPERTYENUMERATEDVALUE':
      return '파일에 고를 값 목록(EnumerationReference)이 없어 고칠 수 없습니다.';
    case 'IFCPROPERTYLISTVALUE':
      return '값의 형이 섞였거나 비어 있어 줄로 나눠 고칠 수 없는 목록입니다.';
    case 'IFCPROPERTYBOUNDEDVALUE':
      return p.bounds ? '설정값은 위의 범위 줄에서 함께 고칩니다.' : '하한·상한이 비었거나 한 줄로 적을 수 없거나 형이 섞인 범위 값이라 고칠 수 없습니다.';
    case 'IFCPROPERTYTABLEVALUE':
      return '두 열의 줄 수가 다르거나 비었거나 한 열에 형이 섞인 표 값이라 고칠 수 없습니다.';
    case 'IFCPROPERTYREFERENCEVALUE':
      return '다른 개체를 가리키는 값이라 여기서 고칠 수 없습니다.';
    case 'IFCPROPERTYSINGLEVALUE':
      return '도·분·초로 적은 각이라 여기서 고칠 수 없습니다.';
  }
  return 'IFC가 꼴을 미리 정한 세트라 여기서 고칠 수 없습니다.';
}

/** 이 속성을 어떤 명령으로 고치는지(없으면 null — 패널에서 고치지 않는다) */
export function editKind(set: PropertySetView, p: PropertyView): 'attr' | 'prop' | null {
  if (set.kind === 'attributes') return (EDITABLE_ATTRS as readonly string[]).includes(p.name) ? 'attr' : null;
  if (set.kind === 'pset' || set.kind === 'qto') return 'prop';
  return null;
}

/** 고친 값 → 편집 명령 */
export function editCommand(set: PropertySetView, p: PropertyView, value: PropInput['value'], targets: number[]): EditCommand | null {
  const kind = editKind(set, p);
  if (kind === 'attr') return { c: 'setAttr', targets, attr: p.name as AttrName, value: value === null ? null : String(value) };
  if (kind === 'prop' && p.table) return { c: 'setProp', targets, pset: set.name, prop: p.name, value: { type: p.table.types[0], defined: p.table.types[1], value, of: 'table' }, scope: set.source, set: set.id };
  const many = p.bounds ? 'range' : p.choices ? 'enum' : p.value.k === 'list' ? 'list' : null;
  if (kind === 'prop') return { c: 'setProp', targets, pset: set.name, prop: p.name, value: { type: inputType(p), value, ...(many ? { of: many } : {}) }, scope: set.source, set: set.id };
  return null;
}

/** 범위 값(37차)의 칸 이름 — PropertyView.bounds 차례 */
const BOUND_TEXT = ['하한', '상한', '설정값'];

/** 범위 값의 칸들(빈칸은 없는 값) → 적을 값. 적을 수 없으면 note가 까닭. words(38차)면 날짜·시간·이름 같은 글이라 적은 그대로다 */
export function parseBounds(texts: readonly string[], unit?: string, words = false): { value?: (number | string | null)[]; note?: string } {
  const read = texts.map((t): { v?: number | string | null; note?: string } => (!t.trim() ? { v: null } : words ? { v: t.trim() } : readNumber(t, unit)));
  const bad = read.find((r) => r.v === undefined);
  if (bad) return { note: bad.note };
  const value = read.map((r) => r.v!);
  if (value.every((v) => v === null)) return { note: '이 속성은 값이 하나 이상 있어야 합니다' };
  const [lower, upper] = value;
  if (!words && lower != null && upper != null && lower > upper) return { note: '하한이 상한보다 큽니다' };
  return { value, note: read.find((r) => r.note)?.note };
}

/** 표 값(38차)의 열 이름 — PropertyView.table 차례 */
const COLUMN_TEXT = ['정의하는 값', '정의된 값'];

/** 표 값의 줄들(두 칸 다 빈 줄은 뺀다) → 적을 값(줄마다 두 값을 이은 목록) */
export function parseTable(rows: readonly (readonly string[])[], table: NonNullable<PropertyView['table']>): { value?: (number | string)[]; note?: string } {
  const value: (number | string)[] = [];
  let note: string | undefined;
  for (const row of rows) {
    const texts = row.map((t) => t.trim());
    if (!texts.some(Boolean)) continue;
    if (!texts.every(Boolean)) return { note: '한 줄의 두 칸을 모두 채워 주세요' };
    for (const [i, t] of texts.entries()) {
      const r: { v?: number | string; note?: string } = typeof table.rows[0]![i] === 'number' ? readNumber(t, table.units[i]) : { v: t };
      if (r.v === undefined) return { note: r.note };
      note ??= r.note;
      value.push(r.v);
    }
  }
  const keys = value.filter((_, i) => i % 2 === 0);
  if (new Set(keys).size < keys.length) return { note: '정의하는 값이 겹칩니다' };
  return { value, note };
}

/** 형식 값 안내의 id 차례(칸 여럿을 함께 열 수 있다) */
let wideId = 0;

/** ids와 그 형식을 함께 쓰는 요소를 모두 센 수(PropsHost.reach) */
export function withSameType(types: ModelIndexData['types'], ids: readonly number[]): number {
  const own = new Set(ids);
  const all = new Set(ids);
  for (const t of types) if (t.instances.some((x) => own.has(x))) for (const x of t.instances) all.add(x);
  return all.size;
}

/** 값이 빈 속성에 고를 수 있는 형. 파일이 빈 값($)에는 형을 적지 않아, 전에는 수와 예·아니요도 글(IfcLabel)로 적혔다(33차) */
const PLAIN_TYPES: Record<string, string> = { IFCLABEL: '글', IFCBOOLEAN: '예/아니요', IFCREAL: '수', IFCINTEGER: '정수' };

/** 값이 빈 속성에 사용자가 고른 형(세트·속성 이름마다) — 다음 요소를 고칠 때 이어 쓴다 */
const picked = new Map<string, string>();

/** 값이 빈 속성을 그 형의 빈 값으로 */
function typedAs(p: PropertyView, valueType: string): PropertyView {
  return { ...p, valueType, value: /^IFC(BOOLEAN|LOGICAL)$/.test(valueType) ? { k: 'bool', v: null } : { k: 'none' } };
}

function startEdit(set: PropertySetView, p: PropertyView, cell: HTMLElement, host: PropsHost, pencil: HTMLElement): void {
  // 이미 고치는 중이면 그 칸으로(30차 — 전에는 칸 위에 칸을 새로 열어 넣던 글이 사라지고, 취소하면 앞 칸이 다시 나왔다)
  const editing = cell.querySelector<HTMLElement>('input, select, textarea');
  if (editing) return editing.focus();
  const old = [...cell.childNodes];
  // 형을 모르는 빈 값이면 형을 고르는 칸을 함께 둔다. 처음 값은 같은 파일에서 본 형, 앞에서 고른 형, 글의 차례
  const key = `${set.name}/${p.name}`;
  let kind: HTMLSelectElement | null = null;
  if (p.value.k === 'none' && !p.valueType && !p.bounds && editKind(set, p) === 'prop') {
    const names = Object.keys(PLAIN_TYPES);
    if (p.likely && !names.includes(p.likely)) names.unshift(p.likely);
    // 단위가 있는 형이면 넣을 수의 단위도 적는다(36차). 휴대폰에서는 칸이 좁아 형 이름 뒤가 잘리므로 단위를 앞에
    const label = (n: string): string => PLAIN_TYPES[n] ?? (n === p.likely && p.likelyUnit ? `${p.likelyUnit} · ${n}` : n);
    kind = h('select', { 'aria-label': '값 형식', class: 'edit-type' }, ...names.map((n) => h('option', { value: n, ...(PLAIN_TYPES[n] ? {} : { translate: 'no' }) }, label(n))));
    const last = picked.get(key);
    kind.value = p.likely ?? (last && names.includes(last) ? last : 'IFCLABEL');
    p = typedAs(p, kind.value);
  }
  let input!: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
  let typed!: () => string;
  // 고를 값이 정해진 속성(열거)은 파일의 목록에서 고른다. 명세가 값 여럿을 허락하므로 확인란으로(36차)
  const boxes = (p.choices ?? []).map((c) => {
    const b = h('input', { type: 'checkbox' });
    b.checked = c.on;
    b.addEventListener('keydown', (e) => keys(e));
    return b;
  });
  // 범위 값은 하한·상한(IFC4부터 설정값도)을 칸마다. 빈칸은 파일에 「$」로 적는다(37차)
  const unit = p.value.k === 'range' ? p.value.unit : undefined;
  const bounds = (p.bounds ?? []).map((v) => {
    const b = h('input', { type: 'text', class: 'edit-input' });
    b.value = v === null ? '' : String(v);
    b.addEventListener('input', () => check());
    b.addEventListener('keydown', (e) => keys(e));
    return b;
  });
  // 표 값은 줄마다 두 칸(38차). 두 칸을 모두 비운 줄은 빠진다
  const cells: HTMLInputElement[][] = [];
  const grid = p.table ? h('span', { class: 'edit-table', role: 'group', 'aria-label': p.name }, ...COLUMN_TEXT.map((t, i) => h('span', { class: 'sub' }, h('span', {}, t), p.table!.units[i] ? h('span', { translate: 'no' }, ` (${p.table!.units[i]})`) : null))) : null;
  const addRow = (row: readonly (number | string)[]): void => {
    const n = cells.length + 1;
    const pair = COLUMN_TEXT.map((t, i) => {
      const b = h('input', { type: 'text', class: 'edit-input', 'aria-label': `${t} ${n}` });
      b.value = String(row[i] ?? '');
      b.addEventListener('input', () => check());
      b.addEventListener('keydown', (e) => keys(e));
      return b;
    });
    cells.push(pair);
    if (more.parentNode) more.before(...pair);
    else grid!.append(...pair);
  };
  const more = h('button', { type: 'button', class: 'mini' }, '줄 추가');
  more.addEventListener('click', () => {
    addRow([]);
    cells[cells.length - 1]![0]!.focus();
  });
  p.table?.rows.forEach(addRow);
  grid?.append(more);
  const words = bounds.length > 0 && p.bounds!.some((v) => typeof v === 'string');
  const group = grid ?? (bounds.length
    ? h('span', { class: words ? 'edit-bounds words' : 'edit-bounds', role: 'group', 'aria-label': p.name }, ...bounds.map((b, i) => h('label', {}, h('span', {}, BOUND_TEXT[i]!), b, unit ? h('span', { class: 'sub', translate: 'no' }, unit) : null)))
    : p.choices ? h('span', { class: 'edit-choices', role: 'group', 'aria-label': p.name }, ...p.choices.map((c, i) => h('label', {}, boxes[i]!, data(c.label)))) : null);
  const read = (): { value?: PropInput['value']; note?: string } => (p.table ? parseTable(cells.map((r) => r.map((b) => b.value)), p.table) : bounds.length ? parseBounds(bounds.map((b) => b.value), unit, words) : p.choices ? { value: p.choices.filter((_, i) => boxes[i]!.checked).map((c) => c.value) } : parseInput(p, typed()));
  /** 값을 넣는 칸을 만든다 */
  const field = (): void => {
    typed = () => input.value;
    if (p.value.k === 'bool') {
      const s = h('select', { 'aria-label': p.name }, h('option', { value: 'true' }, '예'), h('option', { value: 'false' }, '아니요'), h('option', { value: '' }, inputType(p) === 'IFCLOGICAL' ? '알 수 없음' : '(값 없음)'));
      s.value = p.value.v === null ? '' : String(p.value.v);
      input = s;
    } else {
      const lines = p.value.k === 'list' ? p.value.v.map((x) => (x.k === 'num' ? String(x.v) : fmtValue(x))) : null;
      const text = lines ? lines.join('\n') : p.value.k === 'num' ? String(p.value.v) : fmtValue(p.value);
      // 줄바꿈이 든 글은 여러 줄 칸으로(28차 — 한 줄 칸은 브라우저가 줄바꿈을 지워, 한 글자만 고쳐도 모든 줄이 붙은 글이 IFC에 적혔다). Enter는 줄바꿈이고 Ctrl·⌘+Enter로 적용
      input = lines || /[\r\n]/.test(text) ? h('textarea', { 'aria-label': p.name, class: 'edit-input', rows: 3 }) : h('input', { type: 'text', 'aria-label': p.name, class: 'edit-input' });
      input.value = text;
      // 여러 줄 칸의 값은 줄바꿈이 LF로 고르다(HTML textarea) — 파일이 CR LF로 적었으면 그대로 돌려준다
      if (text.includes('\r\n')) typed = () => input.value.replace(/\n/g, '\r\n');
    }
    input.addEventListener('input', check);
    input.addEventListener('keydown', keys);
  };
  const err = h('span', { class: 'edit-err', role: 'alert' });
  // 쉼표가 든 수 등을 어떻게 읽는지 적용하기 전에 보인다(26차)
  const said = h('span', { class: 'note', role: 'status' });
  const check = (): void => {
    const r = bounds.length || p.table ? read() : parseInput(p, input.value);
    err.textContent = '';
    said.textContent = r.value === undefined ? '' : (r.note ?? '');
  };
  const cancel = (): void => {
    cell.replaceChildren(...old);
    pencil.focus({ preventScroll: true });
  };
  // 보내는 동안 칸을 끄지 않는다(끄면 초점이 문서로 빠진다) — 다시 누른 것만 넘긴다
  let sending = false;
  const apply = async (): Promise<void> => {
    if (sending) return;
    const { value, note } = read();
    if (value === undefined) {
      err.textContent = note ?? '';
      return;
    }
    const cmd = editCommand(set, p, value, host.targets());
    if (!cmd) return cancel();
    sending = true;
    try {
      await host.edit(cmd);
    } catch {
      sending = false;
      err.textContent = '고치지 못했습니다';
    }
  };
  const keys = (ev: Event): void => {
    const e = ev as KeyboardEvent;
    // 한글·한자 입력기가 글자를 정하는 Enter·Esc는 입력기의 것
    if (e.isComposing) return;
    if (e.key === 'Enter' && (!(input instanceof HTMLTextAreaElement) || e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void apply();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cancel();
    }
  };
  if (p.table) input = cells[0]![0]!;
  else if (bounds.length) input = bounds[0]!;
  else if (boxes.length) input = boxes.find((b) => b.checked) ?? boxes[0]!;
  else field();
  // 목록 값은 넣는 꼴을, 열거 값은 파일의 목록에 없는 지금 값을 알린다(적용하면 그 값이 빠진다)
  const lost = p.choices && p.value.k === 'enum' ? p.value.v.filter((x) => !p.choices!.some((c) => c.label === x)) : [];
  const tip = p.table ? h('span', { class: 'note' }, '줄을 지우려면 두 칸을 모두 비웁니다') : p.value.k === 'list' ? h('span', { class: 'note' }, '한 줄에 값 하나씩 넣습니다') : lost.length ? h('span', { class: 'note' }, h('span', {}, '지금 값 가운데 고를 값 목록에 없는 것:'), ' ', data(lost.join(', '))) : null;
  kind?.addEventListener('keydown', keys);
  kind?.addEventListener('change', () => {
    picked.set(key, kind.value);
    const was = input;
    const text = p.value.k === 'bool' ? '' : was.value;
    p = typedAs(p, kind.value);
    field();
    // 넣던 글은 새 칸에 남긴다
    if (p.value.k !== 'bool') input.value = text;
    if (wide) input.setAttribute('aria-describedby', wide.id);
    was.replaceWith(input);
    check();
  });
  const ok = h('button', { type: 'button', class: 'mini' }, '적용');
  ok.addEventListener('click', () => void apply());
  const no = h('button', { type: 'button', class: 'mini' }, '취소');
  no.addEventListener('click', cancel);
  // 형식의 값은 고르지 않은 요소까지 바뀌므로 적용하기 전에 알린다(28차 — 요소 세트는 고른 요소만 바뀐다)
  // 고른 요소의 형식이 여럿이면 그 형식들이 모두 바뀐다(35차 — 전에는 보인 요소의 형식만 셌다). 요소에 따로 적은 값이 있으면 형식의 값이 바뀌어도 그대로다
  const reach = set.source === 'type' ? host.reach() : 0;
  const wide = reach > host.targets().length ? h('span', { class: 'note', id: `edit-wide-${++wideId}` }, `형식의 값이라 같은 형식을 쓰는 요소 ${reach}개가 모두 바뀝니다(고르지 않은 요소에 따로 적은 값은 그대로)`) : null;
  // 초점이 칸으로 바로 가므로 화면 읽기에도 안내를 잇는다
  if (wide) input.setAttribute('aria-describedby', wide.id);
  cell.replaceChildren(h('span', { class: 'edit' }, kind, group ?? input, tip, ok, no, wide, said, err));
  input.focus();
  // 단추와 안내까지 보이게 굴린다(29차 — 가로로 든 휴대폰에서 안내가 패널 아래로 가려져 형식을 쓰는 요소가 모두 바뀌는 줄 모르고 적용했다).
  // 번역층이 글을 바꾸면 줄 수가 달라지므로 그다음 마이크로태스크에서(menu.ts openMenu와 같게). 칸이 패널보다 크면 넣는 자리가 먼저다
  queueMicrotask(() => {
    for (const e of [cell, input]) e.scrollIntoView?.({ block: 'nearest' });
  });
}

function classifyForm(host: PropsHost): HTMLElement {
  const sys = h('input', { type: 'text', placeholder: '분류 체계(예: Uniclass 2015)', 'aria-label': '분류 체계' });
  const code = h('input', { type: 'text', placeholder: '코드(예: Pr_20_93)', 'aria-label': '분류 코드' });
  const name = h('input', { type: 'text', placeholder: '이름(선택)', 'aria-label': '분류 이름' });
  const msg = h('span', { class: 'edit-err', role: 'status' });
  const add = h('button', { type: 'button', class: 'mini' }, '분류 붙이기');
  let sending = false;
  add.addEventListener('click', async () => {
    if (sending) return;
    if (!sys.value.trim() || !code.value.trim()) {
      msg.textContent = '분류 체계와 코드를 넣어 주세요';
      return;
    }
    const cmd: EditCommand = {
      c: 'classify',
      targets: host.targets(),
      system: { name: sys.value.trim() },
      ref: { identification: code.value.trim(), ...(name.value.trim() ? { name: name.value.trim() } : {}) },
    };
    sending = true;
    try {
      await host.edit(cmd);
    } catch {
      msg.textContent = '분류를 붙이지 못했습니다';
    } finally {
      sending = false;
    }
  });
  return h('details', { class: 'set classify-add', 'data-at': '+' }, h('summary', { class: 'set-head' }, '분류 추가'), h('div', { class: 'form-col' }, sys, code, name, h('div', {}, add, msg)));
}
