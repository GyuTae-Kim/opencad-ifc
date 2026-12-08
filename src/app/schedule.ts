/**
 * 일람표 대화 상자: 대상(클래스) · 묶기 · 열 · 합계를 골라 워커 schedule 질의로 표를 받고, 미리 보기 뒤 CSV로 내려받는다.
 * CSV는 UTF-8 BOM과 수식 막기(csv.ts csvCell).
 */
import type { Filter, ModelIndexData, PropPath, ScheduleResult, ScheduleSpec } from '../contracts';
import { csvBlob, scheduleCsv } from './csv';
import { data, dialogFrame, h, openDialog } from './dom';
import { fmtCount, fmtNum, parsePath, summable } from './format';
import { uiText } from './screen';

/** 열 고르기에 미리 둔 경로 */
export const COLUMN_PRESETS: [string, PropPath][] = [
  ['Name', { attr: 'Name' }],
  ['클래스', { cls: true }],
  ['층', { storey: true }],
  ['형식', { type: true }],
  ['재질', { material: 'name' }],
  ['GlobalId', { attr: 'GlobalId' }],
  ['Tag', { attr: 'Tag' }],
  ['ObjectType', { attr: 'ObjectType' }],
];

/** 쉼표로 나눈 경로 글 → 경로들(읽지 못한 것은 bad에) */
export function parsePathList(text: string): { paths: PropPath[]; bad: string[] } {
  const paths: PropPath[] = [];
  const bad: string[] = [];
  for (const part of text.split(/[,\n]/)) {
    const s = part.trim();
    if (!s) continue;
    const p = parsePath(s);
    if (p) paths.push(p);
    else bad.push(s);
  }
  return { paths, bad };
}

/** 대상 클래스 → Filter(-1 = 모든 요소: 클래스 목록 전체) */
export function scheduleFilter(cls: number, classes: ModelIndexData['classes'], subtypes = true): Filter {
  if (cls >= 0) return { k: 'class', cls: [cls], subtypes };
  return { k: 'class', cls: classes.map((c) => c.cls), subtypes: false };
}

export interface ScheduleHost {
  schedule(spec: ScheduleSpec): Promise<ScheduleResult>;
  save(blob: Blob, name: string): void;
  docName(): string;
  index(): ModelIndexData;
}

/** 미리 보기에 보이는 줄 수(CSV에는 모두) */
const PREVIEW_ROWS = 200;

export function scheduleDialog(host: ScheduleHost, exportName: (tail: string, ext: string) => string): void {
  const index = host.index();
  const { dlg, body, foot, close } = dialogFrame('일람표', 'wide');
  const cls = h('select', { 'aria-label': '대상 클래스' }, h('option', { value: '-1' }, '모든 요소'));
  for (const c of [...index.classes].sort((a, b) => a.name.localeCompare(b.name))) cls.append(h('option', { value: c.cls, translate: 'no' }, c.name));
  const group = h('select', { 'aria-label': '묶기' }, h('option', { value: '' }, '묶지 않음'));
  COLUMN_PRESETS.slice(1, 5).forEach(([name], i) => group.append(h('option', { value: i + 1 }, name)));
  const cols = h('div', { class: 'checks' });
  const checks: [HTMLInputElement, PropPath][] = [];
  COLUMN_PRESETS.forEach(([name, path], i) => {
    const c = h('input', { type: 'checkbox' });
    c.checked = i < 3;
    checks.push([c, path]);
    cols.append(h('label', { class: 'inline' }, c, h('span', { translate: /^[A-Za-z]/.test(name) ? 'no' : null }, name)));
  });
  const extra = h('input', { type: 'text', placeholder: 'Pset_WallCommon.FireRating, Pset_WallCommon.IsExternal', 'aria-label': '열 더하기' });
  const sums = h('input', { type: 'text', placeholder: 'Qto_WallBaseQuantities.NetVolume', 'aria-label': '합계' });
  const msg = h('p', { class: 'note', role: 'status' });
  const preview = h('div', { class: 'table-scroll' });
  body.append(
    h('label', { class: 'field' }, h('span', {}, '대상'), cls),
    h('label', { class: 'field' }, h('span', {}, '묶기'), group),
    h('div', { class: 'field' }, h('span', {}, '열'), cols),
    h('label', { class: 'field' }, h('span', {}, '열 더하기'), extra),
    h('label', { class: 'field' }, h('span', {}, '합계'), sums),
    h('p', { class: 'hint' }, '경로는 「속성 세트.속성」 꼴로 쉼표로 나눠 넣습니다. 합계는 Qto_로 시작하는 수량에 씁니다.'),
    msg,
    preview,
  );
  let result: ScheduleResult | null = null;
  const save = h('button', { type: 'button', disabled: true }, 'CSV 저장');
  const run = h('button', { type: 'button', class: 'primary' }, '미리 보기');
  const no = h('button', { type: 'button' }, '닫기');
  no.addEventListener('click', close);
  run.addEventListener('click', async () => {
    const more = parsePathList(extra.value);
    const sum = parsePathList(sums.value);
    if (more.bad.length || sum.bad.length) {
      msg.textContent = `읽지 못한 경로: ${[...more.bad, ...sum.bad].join(', ')}`;
      return;
    }
    const columns = [...checks.filter(([c]) => c.checked).map(([, p]) => p), ...more.paths];
    if (!columns.length) {
      msg.textContent = '열을 하나 이상 골라 주세요';
      return;
    }
    const groupBy = group.value ? [COLUMN_PRESETS[Number(group.value)]![1]] : [];
    const spec: ScheduleSpec = { filter: scheduleFilter(Number(cls.value), index.classes), groupBy, columns, sum: sum.paths.filter(summable) };
    run.disabled = true;
    msg.textContent = '표를 만드는 중…';
    try {
      result = await host.schedule(spec);
      msg.textContent = `${fmtCount(result.rows.length)}줄`;
      preview.replaceChildren(scheduleTable(result));
      save.disabled = !result.rows.length;
    } catch {
      msg.textContent = '표를 만들지 못했습니다';
    } finally {
      run.disabled = false;
    }
  });
  save.addEventListener('click', () => {
    if (result) host.save(csvBlob(scheduleCsv(result, uiText('합계'))), exportName('schedule', 'csv'));
  });
  foot.append(no, save, run);
  openDialog(dlg);
}

/** 결과 표(앞 PREVIEW_ROWS줄) */
export function scheduleTable(r: ScheduleResult): HTMLElement {
  const head = h('tr', {}, ...r.header.map((t) => h('th', { scope: 'col' }, data(t))));
  const body = h('tbody');
  for (const row of r.rows.slice(0, PREVIEW_ROWS)) body.append(h('tr', {}, ...row.map((v) => h('td', { class: typeof v === 'number' ? 'num' : '' }, data(v === null ? '' : typeof v === 'number' ? fmtNum(v) : v)))));
  const table = h('table', { class: 'sched' }, h('thead', {}, head), body);
  if (r.totals.some((t) => t !== null)) table.append(h('tfoot', {}, h('tr', {}, ...r.totals.map((t, i) => h('td', { class: 'num' }, i === 0 && t === null ? '합계' : t === null ? '' : fmtNum(t))))));
  if (r.rows.length > PREVIEW_ROWS) return h('div', {}, table, h('p', { class: 'note' }, `앞 ${PREVIEW_ROWS}줄만 보입니다. CSV에는 모두 들어갑니다.`));
  return table;
}
