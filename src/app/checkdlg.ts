/**
 * 「설계 점검표 저장(PDF·DXF·CSV)」의 창(97차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 재는 것은 checkjobs.ts, 한계를 기억하는 것은 checkbook.ts, 표는 checksheet.ts.
 * 창에서 갈래마다 한계를 넣고, 넘은 것을 누르면 그 자리를 화면에서 본다. 한계를 바꾸면 재지 않고 다시 견주기만 한다. 밖으로 볼 방을 바꾸면 창의 넓이를 다시 셈한다
 */
import type { LineSet3d } from 'opencad-viewer3d';
import type { ExpressId, ModelIndexData, Rgba } from '../contracts';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import { CHECKS, keepChecks, KINDS, mostOf, readChecks, type CheckKind, type CheckRule, type CheckSet } from './checkbook';
import type { ChecksFound, CheckRow } from './checkjobs';
import { CHECK_PEN, CheckBoard, type CheckLine } from './checksheet';
import type { Counted, CutHost } from './cutjobs';
import { data, h } from './dom';
import { fmtCount, readNumber } from './format';
import type { V3 } from './outlooks';
import { fileOf } from './plancut';
import { placeRooms } from './roomdlg';
import { uiText } from './screen';
import { Sheet } from './sheet';

/** 파일 이름의 꼬리 */
const TAIL = 'design-check';
const EMPTY = '방(IfcSpace)도 계단도 없어 점검할 것이 없습니다.';
const MUTE = '해석 기능이 멈춰 방과 문과 창을 묻지 못했습니다. 설계 점검표를 만들 수 없습니다.';
/** 나가는 길의 초록과 갈리는 주황 */
const SPOT: Rgba = [0.93, 0.42, 0.05, 1];

/** 자리를 장면에 얹을 선으로. 층 평면은 바닥에서 1.2 m 위를 잘라 보이므로, 그 위에 있는 창과 반자도 보이게 바닥(floor)에 내려 그린 것을 더한다 */
export function lineAt(of: readonly V3[][], floor: number): LineSet3d {
  const spots = [...of, ...of.map((l) => l.map(([x, y]): V3 => [x, y, floor + 0.08]))];
  const origin = spots[0]![0]!;
  const seg: number[] = [];
  for (const l of spots) l.forEach((p, i) => i && [l[i - 1]!, p].forEach((q) => seg.push(q[0] - origin[0], q[1] - origin[1], q[2] - origin[2])));
  return { id: 'way', positions: Float32Array.from(seg), origin, color: SPOT, width: 3, fit: false };
}

/** 잰 뒤에 할 말들 */
export function checksText({ counts: c }: CheckBoard, found: ChecksFound, far: readonly string[] = []): string[] {
  const n = fmtCount;
  return [
    ...(c.over ? [`넣은 한계를 넘은 것이 ${n(c.over)}개 있습니다. 표의 맨 앞에 모았습니다.`] : c.compared ? ['넣은 한계를 넘은 것이 없습니다.'] : []),
    ...(c.unsure ? [`${n(c.unsure)}개는 파일만으로 견줄 수 없습니다. 까닭을 비고에 적었습니다.`] : []),
    ...(c.open ? [`방 ${n(c.open)}개는 옆방과 벽 없이 트여 있습니다. 창은 저마다의 방에만 셌습니다.`] : []),
    ...(c.bared ? [`방 ${n(c.bared)}개는 위에 반자도 바닥판도 없는 데가 있어 거기는 방의 형상으로 높이를 쟀습니다.`] : []),
    ...(found.loose ? [`창 ${n(found.loose)}개는 어느 방의 것인지 알 수 없어 세지 않았습니다.`] : []),
    ...(found.outside ? [`밖의 공간이라고 적힌 방 ${n(found.outside)}개는 점검하지 않았습니다.`] : []),
    ...(found.blind ? [`계단과 경사로 ${n(found.blind)}개는 형상에서 단을 읽지 못했습니다.`] : []),
    ...(found.mute.length ? [`해석 기능이 멈춰 묻지 못한 겹친 파일: ${found.mute.join(' · ')}`] : []),
    ...(far.length ? [`아주 멀리 떨어져 있어 넣지 않은 겹친 파일: ${far.join(' · ')}`] : []),
  ];
}

/** 잰 것에서 표를. 만들 것이 없으면 그 까닭 */
export function checksMade(found: ChecksFound | null, unit: ModelIndexData['lengthUnit'], set: CheckSet, over?: CutHost['over']): (BoardMade & { board: CheckBoard }) | { why: string } {
  if (!found) return { why: MUTE };
  if (!found.rooms.length && !found.stairs.length) return { why: EMPTY };
  const seen = new Set([...found.rooms, ...found.stairs].map((r) => fileOf(r.id)));
  const board = new CheckBoard(found, unit, set, (over?.names ?? []).filter((_, i) => seen.has(i + 1)));
  const { counts: c } = board;
  return {
    board,
    pen: CHECK_PEN,
    count: `방 ${fmtCount(c.rooms)}개와 계단 ${fmtCount(c.stairs)}개를 점검합니다.`,
    notes: checksText(board, found, over?.far),
    place: (type, ask) => placeRooms(board, type, ask),
  };
}
/** 도면 묶음에 넣을 표: 기억해 둔 한계(틀이 있으면 틀의 것)로 */
export async function checksBound(counted: Counted, unit: ModelIndexData['lengthUnit'], over: CutHost['over'], stopped: () => boolean): Promise<ReturnType<typeof checksMade>> {
  const set = counted.checkSet ?? readChecks();
  return checksMade(await counted.checks(stopped, set.through), unit, set, over);
}

/** 한계를 넣고 결과를 누르는 칸 */
function checkPanel(first: CheckBoard, unit: ModelIndexData['lengthUnit'], solve: (set: CheckSet) => Promise<CheckBoard | null>, show: ((l: CheckLine) => void) | undefined): HTMLElement {
  const inches = Sheet.feet(unit.toMetre);
  const units: Readonly<Record<'ratio' | 'size' | 'far' | 'count', readonly [name: string, by: number]>> = { count: ['', 1], ratio: ['%', 0.01], size: inches ? ['in', 0.0254] : ['mm', 1e-3], far: inches ? ['ft', 0.3048] : ['m', 1] };
  const unitOf = (kind: CheckKind): readonly [string, number] => units[CHECKS[kind].form];
  const set = readChecks();
  /** 아직 값을 넣지 않은 줄까지 */
  const rules: (Omit<CheckRule, 'limit'> & { limit?: number })[] = [...set.rules];
  const told = h('p', { class: 'note', role: 'status' });
  const list = h('div', { class: 'check-rules' });
  const lines = h('div', { class: 'leaf-list walk-list' });
  const all = h('input', { type: 'checkbox' });
  let now = first;
  let turn = 0;
  const again = async (): Promise<void> => {
    set.rules = rules.flatMap((r) => (r.limit ? [{ ...r, limit: r.limit }] : []));
    if (!keepChecks(set)) told.textContent = '값을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.';
    const mine = ++turn;
    const got = await solve({ ...set, rules: [...set.rules] });
    if (!got || mine !== turn) return;
    now = got;
    paint();
  };
  const ruleRow = (r: (typeof rules)[number]): HTMLElement => {
    const kind = h('select', { 'aria-label': '점검' }, ...KINDS.map((k) => h('option', { value: k }, CHECKS[k].name)));
    kind.value = r.kind;
    const names = h('input', { type: 'text', autocomplete: 'off', value: r.names, 'aria-label': '방의 이름에 든 글', placeholder: '모든 방' });
    const el = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', 'aria-describedby': 'check-hint' });
    const tail = h('span', {});
    const drawn = (): void => {
      const [name, by] = unitOf(r.kind);
      el.setAttribute('aria-label', uiText(mostOf(r.kind) ? '이 값 이하' : '이 값 이상'));
      el.placeholder = uiText(mostOf(r.kind) ? '이 값 이하' : '이 값 이상');
      el.value = r.limit === undefined ? '' : String(Number((r.limit / by).toFixed(3)));
      tail.replaceChildren(data(name));
    };
    drawn();
    const apply = (done: boolean): void => {
      const [name, by] = unitOf(r.kind);
      const { v, note } = el.value.trim() ? readNumber(el.value, name) : { v: 0, note: '' };
      const bad = v === undefined ? note! : v < 0 ? '0 이상으로 넣어 주세요' : '';
      if (done || !bad) {
        told.textContent = bad || (note ?? '');
        bad ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid');
      }
      const next = v ? v * by : undefined;
      if (bad || next === r.limit) return;
      if (next === undefined) delete r.limit;
      else r.limit = next;
      void again();
    };
    el.addEventListener('input', () => apply(false));
    el.addEventListener('change', () => apply(true));
    kind.addEventListener('change', () => {
      const same = CHECKS[r.kind].form === CHECKS[kind.value as CheckKind].form;
      r.kind = kind.value as CheckKind;
      // 10%를 10 mm로 읽지 않는다
      if (!same) delete r.limit;
      drawn();
      void again();
    });
    names.addEventListener('input', () => {
      r.names = names.value.trim();
      if (r.limit) void again();
    });
    for (const x of [names, el]) x.addEventListener('keydown', (e) => e.key === 'Enter' && !e.isComposing && e.preventDefault());
    const drop = h('button', { type: 'button', class: 'mini' }, '빼기');
    drop.addEventListener('click', () => {
      const at = rules.indexOf(r);
      rules.splice(at, 1);
      drawRules();
      (list.querySelectorAll<HTMLElement>('select')[Math.min(at, rules.length - 1)] ?? add).focus({ preventScroll: true });
      if (r.limit) void again();
    });
    return h('div', { class: 'check-rule', role: 'group', 'aria-label': '한계' }, kind, names, h('span', { class: 'limit' }, el, tail), drop);
  };
  const add = h('button', { type: 'button', class: 'mini' }, '한계 더하기');
  add.addEventListener('click', () => {
    rules.push({ kind: KINDS.find((k) => !rules.some((r) => r.kind === k)) ?? 'light', names: '' });
    drawRules();
    list.lastElementChild!.querySelector('select')!.focus({ preventScroll: true });
  });
  function drawRules(): void {
    list.replaceChildren(...rules.map(ruleRow));
  }
  const through = h('input', { type: 'text', autocomplete: 'off', value: set.through ?? '', placeholder: '없음', 'aria-describedby': 'check-through' });
  through.addEventListener('change', () => {
    const next = through.value.trim();
    if (next === (set.through ?? '')) return;
    if (next) set.through = next;
    else delete set.through;
    void again();
  });
  through.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    through.dispatchEvent(new Event('change'));
  });
  const lineRow = (l: CheckLine): HTMLElement => {
    const spots = l.m.spots.length > 0;
    const say = [l.m.v ? now.range(l.kind, l.m.v) : '-', now.limit(l.kind, l.limit), ...(l.m.v ? [`${uiText('여유')} ${now.margin(l)}`] : []), l.row.stair ? '' : now.markOf(l.m), ...now.why(l.row, l.kind)].filter(Boolean).join(' · ');
    const el = h('button', { type: 'button', class: `walk-row${l.verdict === 'over' ? ' over' : ''}`, ...(spots && show ? {} : { disabled: true }) }, data([l.row.floor?.name ?? '', l.row.title].filter((s, i, a) => s && a.indexOf(s) === i).join(' · ')), h('span', {}, CHECKS[l.kind].name), h('span', { class: 'sub', translate: 'no' }, say), ...(l.verdict === 'fine' ? [] : [h('span', { class: l.verdict === 'over' ? 'over-mark' : 'sub' }, l.verdict === 'over' ? '한계를 넘음' : '견줄 수 없음')]));
    el.addEventListener('click', () => show?.(l));
    return el;
  };
  const none = h('p', { class: 'hint' });
  function paint(): void {
    const own = now.lines.filter((l) => all.checked || l.verdict !== 'fine');
    lines.replaceChildren(...own.map(lineRow));
    none.hidden = own.length > 0;
    none.textContent = uiText(now.lines.length ? '넘거나 견줄 수 없는 것이 없습니다.' : '한계를 넣으면 여기에 결과를 보입니다.');
  }
  all.addEventListener('change', paint);
  drawRules();
  paint();
  return h('div', {},
    h('details', { class: 'groups', open: '' }, h('summary', {}, '한계'), h('p', { class: 'hint', id: 'check-hint' }, '점검마다 한계를 넣으면 넘은 것을 먼저 보입니다. 어떤 값이 법에 맞는지는 앱이 정하지 않습니다. 방의 이름에 든 글을 쉼표로 나눠 적으면 그런 방에만 댑니다. 값은 이 브라우저에만 저장합니다.'), list, h('div', { class: 'acts' }, add), told),
    h('details', { class: 'groups' }, h('summary', {}, '밖으로 볼 방'), h('p', { class: 'hint', id: 'check-through' }, '방과 방 사이의 창은 밖으로 난 창으로 세지 않습니다. 발코니처럼 밖으로 볼 방의 이름에 든 글을 적으면 그리로 난 창을 셉니다.'), h('label', { class: 'field' }, h('span', {}, '방의 이름에 든 글'), through)),
    h('details', { class: 'groups', open: '' }, h('summary', {}, '점검한 것'), ...(show ? [h('p', { class: 'hint' }, '줄을 누르면 이 창을 닫고 그 층의 평면에서 자리를 보입니다.')] : []), h('label', { class: 'inline' }, all, h('span', {}, '한계에 맞는 것도 보이기')), none, lines),
  );
}

/** 층의 마디(처음 연 파일의 것이면) */
const storeyOf = (row: CheckRow, storeys: ReadonlySet<ExpressId>): { storey?: ExpressId } => ((own) => (storeys.has(own) ? { storey: own } : {}))(Number(row.floor?.key));

/** 창을 연다 */
export function saveChecks(app: BoardApp): void {
  const unit = app.index.lengthUnit;
  boardDialog(app, {
    title: '설계 점검표 저장',
    table: '설계 점검표',
    which: 'checks',
    tail: TAIL,
    hint: '방(IfcSpace)마다 창 넓이의 비, 반자 높이, 문과 방의 폭, 나가는 거리를, 계단마다 단과 폭과 머리 위 높이를 재어 넣은 한계와 견줍니다. 숨기거나 격리한 것과 상관없습니다.',
    early: '형상을 다 만든 뒤에 설계 점검표를 저장할 수 있습니다.',
    busy: '방과 창과 문과 계단을 재는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '설계 점검표 CSV를 저장했습니다.', dxf: '설계 점검표 DXF를 저장했습니다.', pdf: '설계 점검표 PDF를 저장했습니다.' },
    find: async (host, stopped, counted) => {
      let set = readChecks();
      let found = await counted.checks(stopped, set.through);
      const made = checksMade(found, unit, set, host.over);
      if ('why' in made) return made;
      const storeys = new Set(app.index.storeys.map((s) => s.id));
      return {
        ...made,
        panel: (redo, close) =>
          checkPanel(made.board, unit, async (next) => {
            if ((next.through ?? '') !== (set.through ?? '')) {
              const got = await counted.checks(stopped, next.through);
              if (!got) return null;
              found = got;
            }
            set = next;
            const again = checksMade(found, unit, set, host.over);
            if ('why' in again) return null;
            redo(again);
            return again.board;
          }, app.route && ((l) => {
            close();
            app.route!({ label: [l.row.floor?.name ?? '', l.row.title === l.row.floor?.name ? '' : l.row.title, uiText(CHECKS[l.kind].name), l.m.v ? made.board.range(l.kind, l.m.v) : ''].filter(Boolean).join(' · '), words: ['점검한 자리:', '자리 지우기'], ...storeyOf(l.row, storeys), line: lineAt(l.m.spots, l.row.room?.shape?.bbox?.[2] ?? l.m.spots[0]![0]![2]) });
          })),
      };
    },
  });
}
