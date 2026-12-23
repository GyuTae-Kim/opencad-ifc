/**
 * 일람표 대화 상자: 대상(클래스) · 묶기 · 열 · 합계를 골라 워커 schedule 질의로 표를 받고, 미리 보기 뒤 CSV로 내려받는다.
 * CSV는 UTF-8 BOM과 수식 막기(csv.ts csvCell). 고르기 → 질의는 schedulespec.ts(IFC CSV 변환 쪽과 같은 함수)
 */
import type { Filter, ModelIndexData, ScheduleResult, ScheduleSpec, ShapeOverlap } from '../contracts';
import { SHAPE_NAMES } from '../contracts';
import type { Watch } from './client';
import { cellWords, csvBlob, headerWord, lapAcross, lapColumn, lapColumns, lapTotals, scheduleCsv } from './csv';
import { data, dialogFrame, h, logicalText, openDialog } from './dom';
import { fmtCount, fmtNum, logicalWords } from './format';
import { LAP_SPREAD, lapButton, lapNotes } from './lapview';
import { COLUMN_PRESETS, DEFAULT_COLUMNS, droppedSums, GROUP_CHOICES, groupLabel, scheduleSpec, SHAPE_CHOICES, TARGET_CHOICES } from './schedulespec';
import { uiText } from './screen';

export { COLUMN_PRESETS, parsePathList, scheduleFilter } from './schedulespec';

export interface ScheduleHost {
  schedule(spec: ScheduleSpec, watch?: Watch): Promise<ScheduleResult>;
  /** 조건에 맞는 요소끼리 겹친 곳(57차). 묶은 표면 요소마다 든 줄 번호를 함께 준다(58차) */
  overlap?(filter: Filter, watch: Watch, members?: ScheduleResult['members']): Promise<ShapeOverlap>;
  save(blob: Blob, name: string): void;
  docName(): string;
  index(): ModelIndexData;
  /** 고른 요소(층 같은 공간 구조를 골랐으면 그 아래까지) */
  selected?(): number[];
}

/** 대상 칸의 「지금 고른 요소」 값(37차) */
const SELECTED = -3;

/** 미리 보기에 보이는 줄 수(CSV에는 모두) */
const PREVIEW_ROWS = 200;

export function scheduleDialog(host: ScheduleHost, exportName: (tail: string, ext: string) => string): void {
  const index = host.index();
  const { dlg, body, foot, close } = dialogFrame('일람표', 'wide');
  const cls = h('select', { 'aria-label': '대상' }, ...TARGET_CHOICES.map(([value, name]) => h('option', { value }, name)));
  // 존·시스템으로 함께 고른 요소만 뽑을 수 있게(37차 — 고른 것이 없으면 두지 않는다)
  const own = host.selected?.() ?? [];
  if (own.length) cls.append(h('option', { value: SELECTED }, `지금 고른 요소 ${fmtCount(own.length)}개`));
  for (const c of [...index.classes].sort((a, b) => a.name.localeCompare(b.name))) cls.append(h('option', { value: c.cls, translate: 'no' }, c.name));
  const group = h('select', { 'aria-label': '묶기' }, h('option', { value: '' }, '묶지 않음'));
  for (const i of GROUP_CHOICES.slice(1)) group.append(h('option', { value: i }, groupLabel(i)));
  const cols = h('div', { class: 'checks' });
  const checks: HTMLInputElement[] = [];
  COLUMN_PRESETS.forEach(([name], i) => {
    const c = h('input', { type: 'checkbox' });
    c.checked = DEFAULT_COLUMNS.includes(i);
    checks.push(c);
    cols.append(h('label', { class: 'inline' }, c, h('span', { translate: /^[A-Za-z]/.test(name) ? 'no' : null }, name)));
  });
  // 수량이 없는 파일에서도 부피·넓이·길이를 뽑게(53차)
  const shapes = SHAPE_CHOICES.map((k) => [h('input', { type: 'checkbox' }), SHAPE_NAMES[k]] as const);
  // 보기 글은 휴대폰 폭에서도 끝까지 보이게 경로 하나만(22차 — 전에는 둘이라 다섯 언어 모두 잘렸다). 쉼표로 여럿 넣는 법은 아래 안내에 있다
  const extra = h('input', { type: 'text', placeholder: 'Pset_WallCommon.FireRating', 'aria-label': '열 더하기' });
  const sums = h('input', { type: 'text', placeholder: 'Qto_WallBaseQuantities.NetVolume', 'aria-label': '합계' });
  const msg = h('p', { class: 'note', role: 'status' });
  const lap = h('div', { role: 'group', 'aria-label': '요소끼리 겹친 곳', tabindex: -1, hidden: true });
  const preview = h('div', { class: 'table-scroll' });
  body.append(
    h('label', { class: 'field' }, h('span', {}, '대상'), cls),
    h('p', { class: 'hint' }, '「모든 요소」에는 프로젝트·대지·건물·층·실이 들지 않습니다. 실 면적표처럼 공간을 뽑으려면 「공간 구조」를 고르세요.'),
    h('label', { class: 'field' }, h('span', {}, '묶기'), group),
    h('div', { class: 'field' }, h('span', {}, '열'), cols),
    h('div', { class: 'field' }, h('span', {}, '형상에서 셈한 수량'), h('div', { class: 'checks' }, ...shapes.map(([c, name]) => h('label', { class: 'inline' }, c, h('span', {}, name))))),
    h('p', { class: 'hint' }, SHAPE_HINT),
    h('p', { class: 'hint' }, SPLIT_HINT),
    h('label', { class: 'field wide' }, h('span', {}, '열 더하기'), extra),
    h('label', { class: 'field wide' }, h('span', {}, '합계'), sums),
    h('p', { class: 'hint' }, '경로는 「속성 세트.속성」 꼴로 쉼표로 나눠 넣고, 이름에 쉼표가 든 경로는 큰따옴표로 묶습니다. 합계는 수로 적힌 수량·속성(예: BaseQuantities.NetVolume)과 「재질 두께」에 씁니다.'),
    msg,
    lap,
    preview,
  );
  let result: ScheduleResult | null = null;
  const save = h('button', { type: 'button', disabled: true }, 'CSV 저장');
  const run = h('button', { type: 'button', class: 'primary' }, '미리 보기');
  const no = h('button', { type: 'button' }, '닫기');
  no.addEventListener('click', close);
  // 만드는 동안 단추를 끄지 않는다(31차 — 전에는 끄면서 초점이 문서로 빠져, 키보드로 미리 보고 나면 「CSV 저장」까지 처음부터 다시 갔다)
  let making = false;
  /** 형상 부피를 더한 표면 요소끼리 겹친 곳을 따로 잴 수 있게 한다. 잰 값은 묶은 표면 줄마다의 열로(58차), 아니면 합계 밑에 적고 CSV도 같다 */
  const askLaps = (r: ScheduleResult, filter: Filter): void => {
    const col = lapColumn(r);
    lap.hidden = !host.overlap || col < 0;
    if (lap.hidden) return;
    const gone = (): boolean => !dlg.isConnected || result !== r;
    const done = (o: ShapeOverlap): void => {
      r.overlap = { col, lap: o };
      const mine = lap.contains(document.activeElement);
      lap.replaceChildren(h('p', { class: 'note', role: 'status' }, ...[...lapNotes(o), ...(r.spread && o.pairs ? [LAP_SPREAD] : [])].flatMap((t, i) => [i ? ' · ' : '', h('span', {}, t)])));
      if (mine) lap.focus({ preventScroll: true });
      preview.replaceChildren(scheduleTable(r));
    };
    lap.replaceChildren(lapButton((watch) => host.overlap!(filter, watch, r.members), gone, done));
  };
  run.addEventListener('click', async () => {
    if (making) return;
    const columns = checks.flatMap((c, i) => (c.checked ? [i] : []));
    const shape = shapes.flatMap(([c], i) => (c.checked ? [i] : []));
    const spec: ScheduleSpec | string = scheduleSpec({ cls: Number(cls.value), group: Number(group.value || 0), columns, shape, extra: extra.value, sums: sums.value });
    // 읽지 못한 경로·빈 열은 화면 글
    if (typeof spec === 'string') {
      msg.textContent = spec;
      return;
    }
    if (Number(cls.value) === SELECTED) spec.filter = { k: 'ids', ids: own };
    making = true;
    msg.textContent = '표를 만드는 중…';
    try {
      result = await host.schedule(spec, { stopped: () => !dlg.isConnected, progress: (f) => (msg.textContent = `형상을 셈하는 중… ${Math.floor(f * 100)}%`) });
      const dropped = droppedSums(sums.value);
      msg.replaceChildren(h('span', {}, `${fmtCount(result.rows.length)}줄`), ...(dropped ? [' · ', h('span', {}, dropped)] : []), ...shapeNotes(result));
      preview.replaceChildren(scheduleTable(result));
      askLaps(result, spec.filter);
      save.disabled = !result.rows.length;
    } catch {
      msg.textContent = '표를 만들지 못했습니다';
    } finally {
      making = false;
    }
  });
  save.addEventListener('click', () => {
    if (result) host.save(csvBlob(scheduleCsv(result, uiText)), exportName('schedule', 'csv'));
  });
  foot.append(no, save, run);
  openDialog(dlg);
}

export const SHAPE_HINT = '파일에 적힌 수량이 아니라 3D 형상을 재어 얻은 값입니다. 뜻이 하나로 정해지지 않으면 비우고 까닭을 적습니다. 요소끼리 겹친 곳은 빼지 않습니다.';

export const SPLIT_HINT = '「나눈 재질」은 켜로 된 벽·슬래브를 켜의 경계에서 잘라 재질마다 한 줄씩 적습니다. 「형상 부피」·「형상 넓은 면 넓이」와 함께 고르면 재질마다의 부피와 넓이가 나옵니다.';

/** 형상 수량을 비운 요소와 재질마다 나누지 못한 요소의 수와 까닭, 비운 합계, 합계에서 뺀 부품의 수(53차 · 56차) */
export function shapeNotes(r: ScheduleResult): (HTMLElement | string)[] {
  const out: (HTMLElement | string)[] = [];
  const counted = (list: [string, number][] | undefined, say: (n: number) => string): void => {
    if (!list) return;
    out.push(' · ', h('span', {}, say(list.reduce((n, [, k]) => n + k, 0))), ' (');
    list.forEach(([why, k], i) => out.push(i ? ', ' : '', h('span', {}, why), ` ${fmtCount(k)}`));
    out.push(')');
  };
  counted(r.blank, (n) => `형상 수량을 비운 요소 ${fmtCount(n)}개`);
  counted(r.whole, (n) => `재질마다 나누지 못한 요소 ${fmtCount(n)}개`);
  if (r.undivided) out.push(' · ', h('span', {}, '재질마다 나눌 수 없어 비운 합계'), ': ', ...r.undivided.flatMap((i, k) => [k ? ', ' : '', headName(r.header[i]!)]));
  if (r.nested) out.push(' · ', h('span', {}, `전체와 함께 든 부품 ${fmtCount(r.nested)}개는 합계에서 뺌`));
  return out;
}

/** 머리 칸의 이름(화면 낱말이거나 파일 글. 단위 꼬리는 뺀다) */
const headName = (cell: string): HTMLElement => {
  const w = headerWord(cell);
  return w ? h('span', {}, w.word) : data(cell);
};

/** 결과 표(앞 PREVIEW_ROWS줄) */
export function scheduleTable(made: ScheduleResult): HTMLElement {
  const r = lapColumns(made);
  // 머리의 화면 낱말(층·개수 등)은 번역층이 옮기고 단위 꼬리·속성 이름은 그대로(15차 — 전에는 모두 파일 글 칸이라 다른 언어 화면에서도 「층」·「개수」)
  const head = h(
    'tr',
    {},
    ...r.header.map((t) => {
      const w = headerWord(t);
      return h('th', { scope: 'col' }, ...(w ? [h('span', {}, w.word), w.unit] : [data(t)]));
    }),
  );
  const body = h('tbody');
  for (const row of r.rows.slice(0, PREVIEW_ROWS)) body.append(h('tr', {}, ...row.map((v, i) => h('td', { class: typeof v === 'number' ? 'num' : '' }, typeof v === 'string' && r.logical?.includes(i) ? logicalText(logicalWords(v)) : typeof v === 'string' && r.words?.includes(i) ? logicalText(v.split(', ')) : typeof v === 'string' && r.terms?.cols.includes(i) ? h('span', {}, ...cellWords(r, i, v).flatMap(([w, screen], k) => [k ? ', ' : '', screen ? h('span', {}, w) : data(w)])) : data(v === null ? '' : typeof v === 'number' ? fmtNum(v) : v)))));
  const table = h('table', { class: 'sched' }, h('thead', {}, head), body);
  // 단위가 섞여 비운 합계는 그 칸에 까닭을 적는다(31차 — 전에는 빈칸이거나 합계 줄이 통째로 없어 값이 없는 열과 갈리지 않았다)
  const total = (t: number | null, i: number): HTMLElement =>
    r.mixed?.includes(i) ? h('td', { class: 'mixed' }, '단위가 섞여 더하지 않음') : h('td', { class: 'num' }, i === 0 && t === null ? '합계' : t === null ? '' : fmtNum(t));
  const laps = lapTotals(r).map(([name, v]) => h('tr', {}, ...r.totals.map((_, i) => h('td', { class: 'num' }, i === 0 ? name : i === r.overlap!.col ? fmtNum(v) : ''))));
  const between = lapAcross(r);
  const across = between ? [h('tr', {}, ...between[1].map((v, i) => h('td', { class: 'num' }, i === 0 ? between[0] : v === null ? '' : fmtNum(v))))] : [];
  if (r.mixed || r.totals.some((t) => t !== null)) table.append(h('tfoot', {}, ...across, h('tr', {}, ...r.totals.map(total)), ...laps));
  if (r.rows.length > PREVIEW_ROWS) return h('div', {}, table, h('p', { class: 'note' }, `앞 ${PREVIEW_ROWS}줄만 보입니다. CSV에는 모두 들어갑니다.`));
  return table;
}
