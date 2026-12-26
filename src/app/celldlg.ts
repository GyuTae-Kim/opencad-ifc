/**
 * 「속성 표 내고 넣기(XLSX·CSV)」의 창(105차). 누를 때 나눠 받는다. 만들고 견주는 일은 celljobs.ts, 무엇이 달라졌는지의 셈은 celltable.ts
 *
 * - 넣기 전에 달라진 칸을 모두 보인다(전 → 뒤). 빈 칸 · 없던 속성 · 형식의 값 · 엑셀이 바꾼 것 · 그 사이 바뀐 값을 어떻게 할지는 여기서 고르고, 고르지 않으면 넣지 않는 쪽이다
 * - 준공 인수인계 장부에서 열면(app.fill — 111차) 빈 칸이 있는 요소와 채울 속성만 고른 채로 연다. 파일에 없는 속성도 빈 열로 둔다
 * - 목록은 보이는 줄만 만든다(vlist.ts): 수만 칸이어도 끝까지 볼 수 있다
 */
import type { CellColumn, ExpressId } from '../contracts';
import { trackExport } from 'opencad-site-kit/analytics';
import type { BoardApp } from './boarddlg';
import { type CellHost, columnsOf, commandOf, type Review, review, sheetIn, sorted, tableOut } from './celljobs';
import { type BadRow, type Choice, type Edited, isFresh, KIND_WORDS, nameOfPath, ROW_WORDS, type Why, WHY_WORDS } from './celltable';
import { Cancelled, saveErrorText } from './client';
import { csvBlob, exportName, toCsv } from './csv';
import { data, dialogFrame, h, openDialog } from './dom';
import { fmtCount, readErrorText } from './format';
import { tabs } from './menu';
import { saveBlob } from './save';
import { uiText } from './screen';
import { VList } from './vlist';
import './sheetdlg.css';
import './celldlg.css';

const MUTE = '해석 기능이 멈춰 속성을 묻지 못했습니다.';
const ROW = 46;

/** 지난번에 고른 것(화면을 닫을 때까지 앱이 들고 있는다) */
interface CellMemo {
  form?: 'xlsx' | 'csv';
  /** 고르지 않은 열의 이름들 */
  off?: ReadonlySet<string>;
}
type Told = { e: Edited; why?: Why } | { row: BadRow };

/** 창을 연다 */
export function openCells(app: BoardApp): void {
  const { index, tree, client, vis, name, notify } = app;
  const { fill } = app;
  // 채우려고 연 창에서 고른 열은 다음에 열 때의 것이 아니다
  const memo = (fill ? {} : app.memo) as CellMemo;
  const host: CellHost = { client, tree };
  let open = true;
  const { dlg, body, foot, close } = dialogFrame('속성 표', 'sheet-dlg cell-dlg', () => {
    open = false;
    list.dispose();
  });
  const button = (text: string, run: () => void, cls = 'mini'): HTMLButtonElement => {
    const b = h('button', { type: 'button', class: cls }, text);
    b.addEventListener('click', run);
    return b;
  };
  const field = (label: string, el: HTMLElement): HTMLElement => h('label', { class: 'field' }, h('span', {}, label), el);
  const option = (value: string, ...text: (string | HTMLElement)[]): HTMLOptionElement => h('option', { value }, ...text);
  const alive = (): boolean => open && app.alive();

  // ───────── 표로 내기 ─────────
  const chosen = app.chosen?.() ?? { picked: [] };
  // 번호 0은 층에 들지 않은 요소를 모은 마디다(파일의 개체가 아니다)
  const all: ExpressId[] = [...new Set(tree.t.ids)].filter((id) => id > 0);
  const wanted = new Set(fill?.props.map(([name]) => name.toLowerCase()));
  const places = new Map<string, readonly ExpressId[]>([
    ['fill', (fill?.ids ?? []).filter((id) => tree.nodeOf(id) >= 0)],
    ['all', all],
    ['seen', all.filter((id) => vis.visible(id))],
    ['picked', chosen.picked.filter((id) => tree.nodeOf(id) >= 0)],
    ['found', Array.from(chosen.found ?? []).filter((id) => tree.nodeOf(id) >= 0)],
    ['odd', (chosen.odd ?? []).filter((id) => tree.nodeOf(id) >= 0)],
  ]);
  const WHERE = { fill: '장부에 빈 칸이 있는 요소', all: '모든 요소', seen: '화면에 보이는 요소', picked: '고른 요소', found: '검색에서 찾은 요소', odd: 'IDS에서 어긋난 요소' } as const;
  const where = h('select', {}, ...Object.entries(WHERE).flatMap(([k, w]) => (places.get(k)!.length ? [option(k, w)] : [])));
  where.value = places.get('fill')!.length ? 'fill' : places.get('picked')!.length > 1 ? 'picked' : 'all';
  const cls = h('select', {}, option('', '모든 클래스'), ...[...index.classes].sort((a, b) => a.name.localeCompare(b.name)).map((c) => h('option', { value: c.cls, translate: 'no' }, c.name)));
  const storey = h('select', {}, option('', '모든 층'), ...[...index.storeys].sort((a, b) => b.elevation - a.elevation).map((s) => h('option', { value: s.node, translate: 'no' }, s.name || `#${s.id}`)));
  const form = h('select', {}, option('xlsx', '엑셀(XLSX)'), option('csv', 'CSV'));
  form.value = memo.form ?? 'xlsx';
  const find = h('input', { type: 'text', autocomplete: 'off', 'aria-label': '속성 찾기', placeholder: uiText('속성 찾기') });
  const box = h('div', { class: 'cell-sets' });
  const count = h('p', { class: 'note', role: 'status' });
  const off = new Set(memo.off);
  let columns: CellColumn[] = [];
  let ids: ExpressId[] = [];
  let asked = 0;
  const key = (c: CellColumn): string => nameOfPath(c.path);
  /** 처음에는 고칠 수 있는 것만 고른다 */
  const isOn = (c: CellColumn): boolean => (off.has(key(c)) ? false : off.has(`+${key(c)}`) || (fill ? wanted.has(key(c).toLowerCase()) || 'info' in c.path || ('attr' in c.path && c.path.attr === 'Name') : c.kind !== 'read' || 'info' in c.path));
  const turn = (c: CellColumn, on: boolean): void => {
    off.delete(key(c));
    off.delete(`+${key(c)}`);
    if (on !== isOn(c)) off.add(on ? `+${key(c)}` : key(c));
    memo.off = off;
  };
  const groupOf = ({ path }: CellColumn): string => ('set' in path ? path.set : 'system' in path ? uiText('분류') : uiText('기본 속성'));
  const picked = (): CellColumn[] => columns.filter(isOn);
  let busy = false;
  const saveIt = button('표 저장', () => void save(), 'primary');
  const say = (): void => {
    const n = picked().length;
    count.textContent = !ids.length ? '고른 요소가 없습니다.' : !n ? '표에 넣을 속성을 골라 주세요.' : `요소 ${fmtCount(ids.length)}개, 속성 ${fmtCount(n)}가지를 저장합니다.`;
    saveIt.disabled = busy || !ids.length || !n;
  };
  const drawColumns = (): void => {
    const word = find.value.trim().toLowerCase();
    const groups = new Map<string, CellColumn[]>();
    for (const c of columns) if (!word || key(c).toLowerCase().includes(word)) groups.get(groupOf(c))?.push(c) ?? groups.set(groupOf(c), [c]);
    const opened = new Set([...box.querySelectorAll<HTMLDetailsElement>('details[open]')].map((d) => d.dataset.of));
    box.replaceChildren(
      ...[...groups].map(([set, list]) => {
        const head = h('input', { type: 'checkbox', 'aria-label': `${set} — ${uiText('모두')}` });
        const boxes: HTMLInputElement[] = [];
        const tally = data('');
        const mark = (): void => {
          const n = list.filter(isOn).length;
          head.checked = n === list.length;
          head.indeterminate = n > 0 && n < list.length;
          tally.textContent = `${n}/${list.length}`;
          say();
        };
        head.addEventListener('change', () => (list.forEach((c, i) => (turn(c, head.checked), boxes[i] && (boxes[i]!.checked = head.checked))), mark()));
        const inner = h('div', { class: 'leaf-list' });
        // 세트가 수백 개인 파일이 있어, 속성의 칸은 펼칠 때 만든다
        const fill = (): void => {
          if (inner.childElementCount) return;
          inner.append(
            ...list.map((c, i) => {
              const el = h('input', { type: 'checkbox' });
              el.checked = isOn(c);
              boxes[i] = el;
              el.addEventListener('change', () => (turn(c, el.checked), mark()));
              return h('label', { class: 'inline' }, el, data('set' in c.path ? c.path.prop : key(c)), ' ', h('span', { class: 'sub' }, h('span', {}, KIND_WORDS[c.kind]), ' ', data([c.unit, fmtCount(c.count)].filter(Boolean).join(' · '))));
            }),
          );
        };
        const el = h('details', { class: 'groups' }, h('summary', {}, head, ' ', data(set), ' ', tally), inner);
        el.dataset.of = set;
        // 이름표가 아니라 칸을 누른 것은 펼치지 않는다
        head.addEventListener('click', (e) => e.stopPropagation());
        el.addEventListener('toggle', fill);
        if (word || opened.has(set)) (el.open = true), fill();
        mark();
        return el;
      }),
    );
    say();
  };
  const gather = async (): Promise<void> => {
    const turn_ = ++asked;
    const inside = storey.value === '' ? null : new Set(tree.subtreeIds(Number(storey.value)));
    const kind = cls.value === '' ? null : Number(cls.value);
    ids = places.get(where.value)!.filter((id) => (!inside || inside.has(id)) && (kind === null || tree.clsOf(id) === kind));
    count.textContent = '속성을 찾는 중…';
    saveIt.disabled = true;
    const got = ids.length ? await columnsOf(host, ids, fill?.props.map(([name, type]) => ({ name, set: name.split('.')[0]!, kind: 'text', type }))).catch(() => null) : [];
    if (turn_ !== asked || !alive()) return;
    columns = got ?? [];
    drawColumns();
    if (!got) count.textContent = MUTE;
  };
  for (const el of [where, cls, storey]) el.addEventListener('change', () => void gather());
  find.addEventListener('input', drawColumns);
  form.addEventListener('change', () => (memo.form = form.value as 'xlsx' | 'csv'));
  const every = (on: boolean) => (): void => {
    const word = find.value.trim().toLowerCase();
    for (const c of columns) if (!word || key(c).toLowerCase().includes(word)) turn(c, on);
    drawColumns();
  };
  const save = async (): Promise<void> => {
    if (busy) return;
    busy = true;
    say();
    const [own, cols, kind] = [ids, picked(), form.value as 'xlsx' | 'csv'];
    try {
      const made = await tableOut(host, own, cols, kind, { tell: (f) => (count.textContent = `표를 만드는 중 ${Math.round(f * 100)}%`), stopped: () => !alive() });
      if (!made) return;
      if ('why' in made) return void notify('warn', made.why);
      if ((await saveBlob(made.blob, exportName(name, 'properties', kind))).via === 'cancelled') return;
      // 통계의 형식 이름에는 엑셀이 없다: 표로 저장한 것으로 센다
      trackExport('csv');
      // 두 글을 따로 옮겨 잇는다: 이은 글은 사전의 틀에 맞지 않아 다른 언어의 화면에서 한국어로 남는다
      const said = uiText(`속성 표를 저장했습니다(요소 ${fmtCount(own.length)}개, 속성 ${fmtCount(cols.length)}가지).`);
      notify('info', made.long ? `${said} ${uiText(`엑셀의 한 칸에 들어가지 않는 긴 글 ${fmtCount(made.long)}개는 비웠습니다.`)}` : said);
    } catch (e) {
      if (alive() && !(e instanceof Cancelled)) notify('error', saveErrorText(e));
    } finally {
      busy = false;
      if (open) say();
    }
  };
  const outTab = h(
    'div',
    {},
    h('p', { class: 'hint' }, '요소마다 한 줄인 표입니다. 엑셀에서 흰 칸을 채우거나 고친 뒤 「고친 표 넣기」에서 되돌려 넣습니다.'),
    field('요소', where),
    field('클래스', cls),
    field('층', storey),
    h('div', { class: 'acts' }, find, button('모두', every(true)), button('모두 끄기', every(false))),
    box,
    field('파일 형식', form),
    h('p', { class: 'hint' }, 'CSV에는 내보낼 때의 값이 함께 들지 않아, 내보낸 뒤 파일에서 바뀐 값을 가려내지 못합니다. 엑셀에서 고칠 것이면 XLSX가 낫습니다.'),
    count,
  );

  // ───────── 고친 표 넣기 ─────────
  const input = h('input', { type: 'file', accept: '.xlsx,.csv,.txt', hidden: true, 'aria-hidden': 'true', tabindex: -1 });
  const how: Choice = { clear: false, fresh: false, excel: false, stale: false, type: false };
  const told = h('div', { class: 'told', role: 'status' });
  const asks = h('div', { class: 'checks' });
  const views = h('div', { class: 'acts cell-views' });
  const rows = h('div', { role: 'list' });
  const scroll = h('div', { class: 'cell-list', tabindex: 0, 'aria-label': '달라진 칸' }, rows);
  let shown: Told[] = [];
  const list = new VList(rows, scroll, (i) => rowOf(shown[i]!), ROW);
  let got: Review | null = null;
  let view: 'on' | 'off' = 'on';
  const put = button('넣기', () => void apply(), 'primary');
  const label = (id: ExpressId): string => ((n) => (n < 0 ? `#${id}` : tree.label(n)))(tree.nodeOf(id));
  const rowOf = (t: Told): HTMLElement => {
    if ('row' in t) return h('div', { class: 'cell-row', role: 'listitem' }, h('div', { class: 'cell-of' }, `${fmtCount(t.row.line)}째 줄`, ' ', data(t.row.guid)), h('div', { class: 'cell-why' }, ROW_WORDS[t.row.why]));
    const { e, why } = t;
    const c = got!.place.columns[e.col]!;
    const unit = c.unit ? ` ${c.unit}` : '';
    const text = (s: string): HTMLElement => (s ? data(s + unit) : h('span', { class: 'sub' }, '빈 칸'));
    return h(
      'div',
      { class: 'cell-row', role: 'listitem' },
      h('div', { class: 'cell-of' }, data(label(e.id)), ' · ', data(nameOfPath(c.path))),
      h('div', { class: 'cell-was' }, text(e.before), ' → ', text(e.after), ...(why ? [' ', h('span', { class: 'cell-why' }, WHY_WORDS[why])] : isFresh(e) && 'set' in c.path ? [' ', h('span', { class: 'sub' }, '새 속성')] : e.cell?.from ? [' ', h('span', { class: 'sub' }, '형식의 값')] : [])),
    );
  };
  const n = fmtCount;
  const redraw = (): void => {
    if (!got) return;
    const { on, off: left } = sorted(got, how);
    const { place, edits, bad, newer } = got;
    const says: string[] = [
      `견준 요소는 ${n(got.rows)}개이고, 달라진 칸은 ${n(edits.length)}개입니다.`,
      ...(newer ? [`표에서 손대지 않았고 내보낸 뒤 파일에서 바뀐 칸 ${n(newer)}개는 파일의 것을 둡니다.`] : []),
      ...(!got.traced && edits.length ? ['내보낼 때의 값이 없는 표라, 지금 파일과 다른 칸을 모두 고친 것으로 봅니다.'] : []),
      ...(['gone', 'twice', 'same', 'none'] as const).flatMap((w) => ((k) => (k ? [`${uiText(ROW_WORDS[w])}: ${n(k)}`] : []))(bad.filter((b) => b.why === w).length)),
    ];
    // 파일과 표에서 온 이름은 번역층이 건드리지 않게 따로 둔다
    told.replaceChildren(...says.map((s) => h('p', {}, s)), ...(place.ignored.length ? [h('p', {}, '읽지 않은 열:', ' ', data(place.ignored.join(', ')))] : []));
    const how_ = (k: keyof Choice, some: Edited[], text: string, ...hint: (string | HTMLElement)[]): HTMLElement[] => {
      if (!some.length) return [];
      const el = h('input', { type: 'checkbox' });
      el.checked = how[k];
      el.addEventListener('change', () => {
        how[k] = el.checked;
        redraw();
        // 다시 그려도 같은 칸에 머문다
        asks.querySelector<HTMLInputElement>(`input[data-k="${k}"]`)?.focus({ preventScroll: true });
      });
      el.dataset.k = k;
      return [h('label', { class: 'inline' }, el, h('span', {}, `${uiText(text)} (${n(some.length)})`)), h('p', { class: 'hint' }, ...hint)];
    };
    const good = edits.filter((e) => !e.bad);
    const news = [...new Set(good.filter(isFresh).flatMap((e) => ((c) => (c.count || !('set' in c.path) ? [] : [nameOfPath(c.path)]))(place.columns[e.col]!)))];
    asks.replaceChildren(
      ...how_('fresh', good.filter((e) => e.value !== null && isFresh(e) && 'set' in place.columns[e.col]!.path), '속성이 없던 요소에 새로 더하기', ...(news.length ? ['파일에 없던 속성:', ' ', data(news.join(', '))] : ['세트가 없으면 세트도 새로 만듭니다.'])),
      ...how_('clear', good.filter((e) => e.value === null), '빈 칸은 값을 지우기', '끄면 빈 칸은 그대로 둡니다.'),
      ...how_('type', good.filter((e) => e.cell?.from), '형식에서 물려받은 값은 형식을 고치기', '끄면 그 요소에만 따로 적습니다. 켜면 표에 없는 같은 형식의 요소도 바뀝니다. 같은 형식의 줄이 서로 다른 값이면 요소마다 적습니다.'),
      ...how_('excel', good.filter((e) => e.doubts?.includes('excel')), '엑셀이 바꾼 것으로 보이는 칸도 넣기', '앞의 0이 없어졌거나, 날짜나 지수로 바뀐 번호입니다.'),
      ...how_('stale', good.filter((e) => e.doubts?.includes('stale')), '내보낸 뒤 파일에서도 바뀐 칸을 표의 값으로 넣기', '끄면 파일의 것을 둡니다.'),
    );
    const cmd = commandOf(got, on, how);
    const shared = on.filter((e) => !e.cell?.from && (e.cell?.n ?? 0) > 1).length;
    if (cmd.others) told.append(h('p', { class: 'warn-text' }, `형식 ${n(cmd.types)}개를 고쳐, 표에 없는 같은 형식의 요소 ${n(cmd.others)}개도 바뀝니다.`));
    if (shared) told.append(h('p', {}, `다른 요소와 함께 쓰던 세트의 값 ${n(shared)}개는 그 요소의 것만 갈라 적습니다.`));
    const failed: Told[] = [...left, ...bad.map((row) => ({ row }))];
    if (view === 'off' && !failed.length) view = 'on';
    const tab = (k: typeof view, text: string): HTMLButtonElement => {
      const b = button(text, () => ((view = k), redraw()));
      b.setAttribute('aria-pressed', String(view === k));
      return b;
    };
    views.replaceChildren(tab('on', `넣을 칸 ${n(on.length)}`), tab('off', `넣지 않는 칸 ${n(failed.length)}`), ...(failed.length ? [button('넣지 않는 칸을 CSV로 저장', () => void saveLeft(failed))] : []));
    shown = view === 'on' ? on.map((e) => ({ e })) : failed;
    scroll.hidden = !shown.length;
    list.reset(shown.length);
    put.disabled = busy || !on.length;
    put.textContent = on.length ? `${n(on.length)}칸 넣기` : '넣기';
    acts();
  };
  const saveLeft = async (failed: readonly Told[]): Promise<void> => {
    const text = toCsv([
      ['줄', '요소', '속성', '지금 값', '표의 값', '까닭'].map(uiText),
      ...failed.map((t) => ('row' in t ? [t.row.line, t.row.guid, '', '', '', uiText(ROW_WORDS[t.row.why])] : [t.e.line, label(t.e.id), nameOfPath(got!.place.columns[t.e.col]!.path), t.e.before, t.e.after, uiText(WHY_WORDS[t.why!])])),
    ]);
    await saveBlob(csvBlob(text), exportName(name, 'properties-left', 'csv')).catch((e: unknown) => notify('error', saveErrorText(e)));
  };
  const clear = (text: string): void => {
    got = null;
    asks.replaceChildren();
    views.replaceChildren();
    scroll.hidden = put.hidden = true;
    told.replaceChildren(...(text ? [h('p', {}, text)] : []));
  };
  let reading = 0;
  const load = async (file: File): Promise<void> => {
    const mine = ++reading;
    const live = (): boolean => alive() && mine === reading;
    clear('표를 읽는 중…');
    let sheet: Awaited<ReturnType<typeof sheetIn>>;
    try {
      sheet = await sheetIn(await file.arrayBuffer());
    } catch (e) {
      return void (live() && clear(readErrorText(e, false)));
    }
    if (!live()) return;
    if ('why' in sheet) return clear(sheet.why);
    try {
      const made = await review(host, sheet, { tell: (f) => live() && clear(`지금 파일과 견주는 중 ${Math.round(f * 100)}%`), stopped: () => !live() });
      if (!made || !live()) return;
      clear('');
      got = made;
      Object.assign(how, { clear: false, fresh: false, excel: false, stale: false, type: false });
      view = 'on';
      if (!made.rows) return told.replaceChildren(h('p', {}, '표의 요소가 이 파일에 하나도 없습니다. 다른 파일의 표인지 확인해 주세요.')), void (got = null);
      redraw();
    } catch {
      if (live()) clear(MUTE);
    }
  };
  input.addEventListener('change', () => {
    const f = input.files?.[0];
    input.value = '';
    if (f) void load(f);
  });
  const apply = async (): Promise<void> => {
    if (busy || !got || !app.edit) return;
    const { on } = sorted(got, how);
    const { changes, ids: targets } = commandOf(got, on, how);
    busy = put.disabled = true;
    try {
      await app.edit({ c: 'cells', targets, changes });
      close();
      notify('info', `요소 ${n(targets.length)}개의 속성 ${n(on.length)}칸을 넣었습니다. 되돌리기 한 번이면 모두 되돌아갑니다.`);
    } catch {
      // 까닭은 앱이 알렸다. 고른 것을 고쳐 다시 넣을 수 있게 창을 둔다
    } finally {
      busy = false;
      if (open) redraw();
    }
  };
  told.replaceChildren();
  scroll.hidden = true;
  const inTab = h('div', {}, h('p', { class: 'hint' }, '이 앱에서 저장한 표를 엑셀이나 다른 표 프로그램에서 고친 것입니다. 넣기 전에 달라진 칸을 보여 줍니다. 파일은 이 기기에서만 읽습니다.'), h('div', { class: 'acts' }, button('고친 표 고르기', () => input.click()), input), told, asks, views, scroll);

  let side = 'cells-out';
  /** 저장과 넣기는 굴려도 보이게 창의 아래에 둔다. 넣기는 넣을 표를 읽은 뒤에만 보인다 */
  const acts = (): void => {
    saveIt.hidden = side !== 'cells-out';
    put.hidden = side === 'cells-out' || !got;
  };
  const parts = tabs([{ id: 'cells-out', label: '표로 내기', body: outTab }, { id: 'cells-in', label: '고친 표 넣기', body: inTab }], '속성 표', (id) => ((side = id), acts(), list.reset(shown.length)));
  body.append(parts.el);
  foot.append(saveIt, put);
  openDialog(dlg);
  void gather();
}
