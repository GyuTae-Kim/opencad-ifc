/**
 * 「창호표 DXF로 저장」과 「창호표 저장(PDF·CSV·XLSX)」의 창(80차, 109차부터 CSV와 엑셀 — joinerybook.ts). 누를 때 나눠 받는다. 종류를 묶는 것은 joinery.ts, 칸을 놓는 것은 joinerysheet.ts, 용지의 테두리와 표제란은 sheet.ts.
 * 창을 열면 바로 문과 창을 재고, 고르는 대로 몇 장이 되는지 말한다. 「맞춤」은 한 장에 다 들어가는 가장 큰 축척(1:20 ~ 1:100)이고, 한 장에 들어가지 않으면 1:50으로 여러 장이다(칸 하나가 용지보다 크면 들어갈 때까지 줄인다)
 */
import { trackExport } from 'opencad-site-kit/analytics';
import type { ExpressId, ModelIndexData } from '../contracts';
import { blankLeaf, type ChangeSheet } from './changesheet';
import { ModelError, saveErrorText } from './client';
import { csvBlob, exportName, toCsv } from './csv';
import { Counted, filesOf, type CutHost, type JoineryFound } from './cutjobs';
import { data, dialogFrame, h, openDialog, type ToastKind } from './dom';
import type { Drafts } from './drawfiles';
import { DXF_WORKING, OVER_GONE, pacer, planDxf, roughText } from './dxf';
import { fmtCount } from './format';
import { marked, PastPick, type Marked, type PastReader } from './pastpick';
import type { Compared } from './revise';
import type { Revision } from './revision';
import { inker } from './glyphink';
import { BOARD_PEN, JoineryBoard, type BoardCounts } from './joinerysheet';
import { PdfBook, type Page } from './pdf';
import { Type } from './pdftext';
import { fileOf, ownId, type PlanCut } from './plancut';
import { saveBlob } from './save';
import { screenLanguage, setScreenLanguage, uiText } from './screen';
import { PAPERS, papersOf, scaleList, scales, scaleText, Sheet, type Among, type Leafed, type Paper, type SheetAsk, type SheetInfo, type Steps } from './sheet';
import { today } from './sheetdlg';
import { drive } from './sheetset';
import './sheetdlg.css';

interface JoineryHost {
  /** 파일 이름 */
  name: string;
  unit: ModelIndexData['lengthUnit'];
  /** 함께 센 겹친 파일들과 멀어서 넣지 않은 것의 이름 */
  over?: { names: readonly string[]; far: readonly string[] };
  /** 모든 문과 창을 재고 묶는다. 해석이 멈췄으면 null */
  find: (stopped: () => boolean) => Promise<JoineryFound | null>;
  alive: () => boolean;
}
/** 창의 파일 형식(109차) */
type JoineryForm = 'pdf' | 'csv' | 'xlsx';
type JoineryAsk = Ask & { form?: string };
interface JoineryDialogHost extends JoineryHost {
  choice?: JoineryAsk;
  /** 요소들의 GlobalId(처음 연 파일의 것만) */
  guids: (ids: readonly ExpressId[]) => Promise<ReadonlyMap<ExpressId, string>>;
  /** 앞 판을 읽는 길과, 그 판과 견준 창호표(96차) */
  past?: { file: File | null; read(file: File, tell: (f: number) => void, stopped: () => boolean): Promise<Revision | { why: string } | null> };
  compare: (rev: Revision, stopped: () => boolean) => Promise<Compared | null>;
  /** 저장하고(pages는 쪽의 수), 사용자가 그만두면 false */
  save: (blob: Blob, at: string, pages: number, choice: JoineryAsk) => Promise<boolean>;
  why: (e: unknown) => string;
}
/** 파일 이름의 꼬리 */
const JOINERY_TAIL = 'door-window-schedule';
/** 문과 창이 하나도 없을 때와, 물을 수 없을 때 */
const JOINERY_EMPTY = '문과 창이 없어 창호표를 만들지 않았습니다.';
const JOINERY_MUTE = '해석 기능이 멈춰 문과 창을 묻지 못했습니다. 창호표를 만들지 않았습니다.';

/** 만든 뒤에 할 말들: 센 것, 적힌 크기가 다른 것, 세지 않은 것과 까닭 */
export function joineryText(c: BoardCounts, { survey, mute, curtains }: JoineryFound, far?: readonly string[]): ['info' | 'warn', string][] {
  const n = fmtCount;
  const [doors, windows] = [c.doors, c.windows];
  return [
    ['info', doors[1] && windows[1] ? `문 ${n(doors[0])}종류 ${n(doors[1])}개와 창 ${n(windows[0])}종류 ${n(windows[1])}개를 적었습니다.` : doors[1] ? `문 ${n(doors[0])}종류 ${n(doors[1])}개를 적었습니다. 창은 없습니다.` : `창 ${n(windows[0])}종류 ${n(windows[1])}개를 적었습니다. 문은 없습니다.`],
    ...(c.off ? [['warn', `${n(c.off)}종류는 파일에 적힌 크기가 형상과 다릅니다. 형상에서 잰 크기를 적고, 적힌 크기를 그 밑에 덧붙였습니다.`] as ['warn', string]] : []),
    ...(c.bare ? [['warn', `문과 창 ${n(c.bare)}개는 형상이 없습니다. 크기는 개구부에서 재거나 파일에 적힌 것을 옮겼습니다.`] as ['warn', string]] : []),
    ...(survey.twins ? [['info', `다른 파일과 꼭 같은 자리에 적힌 문과 창 ${n(survey.twins)}개는 한 번만 셌습니다.`] as ['info', string]] : []),
    ...(curtains ? [['info', `커튼월 ${n(curtains)}개는 넣지 않았습니다. 커튼월 속에 문이나 창으로 적힌 것은 넣었습니다.`] as ['info', string]] : []),
    ...(c.rough ? [['info', roughText(c.rough)] as ['info', string]] : []),
    ...(mute.length ? [['warn', `해석 기능이 멈춰 문과 창을 세지 못한 겹친 파일: ${mute.join(' · ')}`] as ['warn', string]] : []),
    ...(far?.length ? [['warn', `아주 멀리 떨어져 있어 넣지 않은 겹친 파일: ${far.join(' · ')}`] as ['warn', string]] : []),
  ];
}
/** 문과 창이 든 겹친 파일의 이름들 */
const drawnIn = ({ survey }: JoineryFound, names: readonly string[]): string[] => names.filter((_, i) => [...survey.of.keys()].some((id) => fileOf(id) === i + 1));

/** 센 것에서 창호표를(84차 — 도면 묶음). 만들 것이 없으면 그 까닭 */
export function joineryMade(found: JoineryFound | null, unit: ModelIndexData['lengthUnit'], over?: JoineryHost['over']): Made | { why: string } {
  if (!found) return { why: JOINERY_MUTE };
  if (!found.survey.of.size) return { why: JOINERY_EMPTY };
  const board = new JoineryBoard(found.survey, unit.toMetre, drawnIn(found, over?.names ?? []));
  const [count, ...notes] = joineryText(board.counts, found, over?.far).map(([, t]) => t);
  return { count: count!, notes, place: (type, ask) => placeBoard(board, type, ask, Sheet.feet(unit.toMetre)) };
}

/** 창호표 한 장을 DXF 글로. 만들 것이 없으면 그 까닭 */
async function joineryDxf(host: JoineryHost): Promise<{ text: string; notes: ['info' | 'warn', string][] } | { why: string } | null> {
  const stopped = (): boolean => !host.alive();
  const found = await host.find(stopped);
  if (stopped()) return null;
  if (!found) return { why: JOINERY_MUTE };
  if (!found.survey.of.size) return { why: JOINERY_EMPTY };
  const board = new JoineryBoard(found.survey, host.unit.toMetre, drawnIn(found, host.over?.names ?? []));
  const pages = await pacer(host.alive)(
    (function* () {
      return (yield* board.lay(BOARD_PEN, { w: yield* board.width(BOARD_PEN), h: Infinity }))!;
    })(),
  );
  return pages && { text: planDxf(pages[0]!, host.unit.toMetre), notes: joineryText(board.counts, found, host.over?.far) };
}

/** 지난번에 고른 것(화면을 닫을 때까지 앱이 들고 있는다) */
export interface JoineryMemo {
  choice?: JoineryAsk;
}
/** 앱이 주는 것: 연 문서와 겹친 파일들, 알림, 만드는 동안 다시 누르지 못하게 하는 것 */
export interface JoineryApp extends Omit<CutHost, 'over'> {
  client: CutHost['client'] & { readonly openReq: number };
  name: string;
  drafts?: Drafts;
  alive: () => boolean;
  notify: (kind: ToastKind, text: string) => void;
  making: <T>(text: string, run: Promise<T>) => Promise<T>;
  memo: JoineryMemo;
  past?: PastReader<CutHost>;
}
/** 메뉴에서 고른 대로 저장한다 */
export async function saveJoinery({ name, drafts, alive, notify, making, memo, past, ...cut }: JoineryApp, pdf: boolean): Promise<void> {
  if (cut.client.openReq) return notify('warn', pdf ? '형상을 다 만든 뒤에 PDF로 저장할 수 있습니다.' : '형상을 다 만든 뒤에 DXF로 저장할 수 있습니다.');
  const over = filesOf(cut.index, drafts);
  const all: CutHost = { ...cut, over };
  const counted = new Counted(all);
  const host: JoineryHost = { name, unit: cut.index.lengthUnit, over, alive: () => alive() && !over?.gone, find: (stopped) => counted.joinery(stopped) };
  if (pdf) {
    return joineryDialog({
      ...host,
      ...(past ? { past: { file: past.file, read: (...of) => past.read(all, ...of) } } : {}),
      compare: async (rev, stopped) => (await import('./revise')).compareTable('joinery', all, counted, rev, cut.index.lengthUnit, stopped),
      choice: memo.choice,
      guids: async (ids) => ((own) => cut.client.query<string[]>({ q: 'guids', ids: Uint32Array.from(own, ownId) }).then((got) => new Map(own.map((id, i) => [id, got[i] ?? '']))))(ids.filter((id) => !fileOf(id))),
      save: async (blob, at, n, choice) => {
        const form = choice.form as JoineryForm;
        if ((await saveBlob(blob, exportName(name, JOINERY_TAIL, form))).via === 'cancelled') return false;
        memo.choice = choice;
        trackExport(form === 'xlsx' ? 'csv' : form);
        notify('info', form === 'csv' ? '창호표 CSV를 저장했습니다.' : form === 'xlsx' ? '표를 엑셀 파일로 저장했습니다.' : n > 1 ? `${fmtCount(n)}장짜리 PDF를 저장했습니다(${at}).` : `PDF를 저장했습니다(${at}).`);
        return true;
      },
      why: saveErrorText,
    });
  }
  const out = await making(DXF_WORKING, joineryDxf(host));
  if (!alive()) return;
  if (!out) return notify('warn', OVER_GONE);
  if ('why' in out) return notify('warn', out.why);
  if ((await saveBlob(new Blob([out.text], { type: 'image/vnd.dxf' }), exportName(name, JOINERY_TAIL, 'dxf'))).via === 'cancelled') return;
  trackExport('dxf');
  notify('info', '창호표 DXF를 저장했습니다.');
  for (const [kind, text] of out.notes) notify(kind, text);
}

/** 잰 표: 창에서 말할 것들과, 종이에 놓는 법 */
export interface Made {
  count: string;
  /** 적을 것이 없다는 말(칸에서 다르게 고르면 생길 수 있어 창은 연다). 묶음에서는 그 표를 넣지 않는다(101차 검토) */
  empty?: string;
  notes: readonly string[];
  place(type: Type, ask: Ask): Steps<Placed | null>;
}
/** 놓은 것 */
export interface Placed {
  paper: Paper;
  scale: number;
  pages: PlanCut[];
}
export type Ask = Pick<SheetAsk, 'paper' | 'way' | 'scale'>;
/** 이 축척에서 장수가 가장 적은 방향으로. 칸 하나라도 들어가지 않으면 null */
function* layAt(board: Pick<JoineryBoard, 'lay'>, type: Type, ask: Ask, at: number): Steps<Placed | null> {
  let best: Placed | null = null;
  for (const p of papersOf(ask)) {
    const { w, h: high } = Sheet.area(p, 0);
    const pages = yield* board.lay(Sheet.pen(type, at), { w: (w * at) / 1000, h: (high * at) / 1000 });
    if (pages && (!best || pages.length < best.pages.length)) best = { paper: p, scale: at, pages };
  }
  return best;
}
/** 앱의 본디 글(한국어)로 셈한다(124차): 걸음마다 켜고 끄므로, 셈이 쉬는 동안 화면이 그리는 글은 화면 언어 그대로다 */
export function* inKorean<T, R>(steps: Generator<T, R>): Generator<T, R> {
  for (;;) {
    const was = screenLanguage();
    let step: IteratorResult<T, R>;
    setScreenLanguage('ko');
    try {
      step = steps.next();
    } finally {
      setScreenLanguage(was);
    }
    if (step.done) return step.value;
    yield step.value;
  }
}
/** 맞춤: 한 장에 드는 가장 큰 축척, 없으면 usual부터 들어갈 때까지 */
function* fitBoard(board: Pick<JoineryBoard, 'lay'>, type: Type, ask: Ask, feet: boolean, [least, most, usual]: readonly [number, number, number]): Steps<Placed | null> {
  for (const n of scales(feet)) {
    if (n > most) break;
    const got = n >= least ? yield* layAt(board, type, ask, n) : null;
    if (got?.pages.length === 1) return got;
  }
  return yield* layFrom(board, type, ask, feet, usual);
}
/** 축척 least부터 줄여 가며 처음 들어가는 것 */
function* layFrom(board: Pick<JoineryBoard, 'lay'>, type: Type, ask: Ask, feet: boolean, least: number): Steps<Placed | null> {
  for (const n of scales(feet)) {
    if (n > 7200) break;
    const got = n >= least ? yield* layAt(board, type, ask, n) : null;
    if (got) return got;
  }
  return null;
}
/**
 * 고른 대로. 맞춤이면 한 장에 드는 가장 큰 축척, 없으면 1:50(피트 파일은 1:48)부터 들어갈 때까지. range는 맞춤에서 볼 가장 큰 축척 · 가장 작은 축척 · 여러 장일 때의 축척(벽 종류표는 더 크다 — 83차).
 * 맞춤 축척은 화면 언어와 상관없이 한국어로 놓아 본 것이다(124차): 같은 모형인데 영어 표가 넓다고 평면을 1:60에서 1:200으로 줄이지 않는다. 표가 한 장에 들지 않으면 다음 쪽으로 넘긴다
 */
export function* placeBoard(board: Pick<JoineryBoard, 'lay'>, type: Type, ask: Ask, feet: boolean, range: readonly [number, number, number] = feet ? [24, 96, 48] : [20, 100, 50]): Steps<Placed | null> {
  if (ask.scale) return yield* layAt(board, type, ask, ask.scale);
  const korean = screenLanguage() === 'ko' ? null : yield* inKorean(fitBoard(board, type.spare, ask, feet, range));
  return (korean && (yield* layFrom(board, type, ask, feet, korean.scale))) ?? (yield* fitBoard(board, type, ask, feet, range));
}
/** 표의 쪽에서 종이의 가운데에 놓이는 자리: 왼쪽 위에 맞춘다 */
export function boardMiddle({ paper, scale }: Pick<Placed, 'paper' | 'scale'>, toMetre: number): [number, number] {
  const { w, h: high } = Sheet.area(paper, 0);
  const mm = Sheet.unit(toMetre, scale);
  return [w / 2 / mm, -high / 2 / mm];
}
/** 표의 i째 쪽을 종이에 놓는 것(84차 — 도면 묶음과 함께 쓴다). leaf는 쪽 번호와 쪽의 수 */
export function boardLeaf(placed: Placed, i: number, type: Type, info: SheetInfo, leaf?: readonly [number, number]): { sheet: Sheet; at: Leafed; among: Among } {
  const { paper, scale } = placed;
  const plan = placed.pages[i]!;
  return { sheet: new Sheet(JoineryBoard.drawing(plan, info.unit.toMetre), info, type, plan), at: { paper, scale, plan }, among: { tones: matsOf(placed), rows: 0, middle: boardMiddle(placed, info.unit.toMetre), ...(leaf ? { leaf } : {}) } };
}
/** 표의 그림에서 칠을 가르는 이름들(106차 — 방화구획). 모든 쪽에서 같은 이름은 같은 칠이다. 이름은 그림에 적혀 있어 용지 아래에 따로 적지 않는다 */
export const matsOf = ({ pages }: Placed): string[] => [...new Set(pages.flatMap((p) => (p.fills ?? []).flatMap((e) => (e.mat === undefined ? [] : [e.mat]))))].sort();
const boardPage = (...of: Parameters<typeof boardLeaf>): Page => (({ sheet, at, among }) => sheet.page(at, among))(boardLeaf(...of));
/** 바뀐 곳의 목록의 쪽들을 끝에(96차). before는 앞에 놓은 쪽의 수, total은 모든 쪽의 수 */
export function* listPages(book: PdfBook, list: ChangeSheet | null, type: Type, paper: Paper, info: Omit<SheetInfo, 'title'>, before: number, total: number): Steps<void> {
  for (let i = 0; list && i < list.pages.length; i++) {
    const { sheet, at, among } = blankLeaf(type, paper, { ...info, title: uiText('바뀐 곳의 목록') + (list.pages.length > 1 ? ` (${i + 1}/${list.pages.length})` : '') }, [before + i + 1, total]);
    const page = sheet.page(at, among);
    book.add(page, i ? '' : uiText('바뀐 곳의 목록'), list.draw(page, i, (row) => row));
    yield;
  }
}
/** 쪽마다 하나씩. table이면 축척이 없는 표다(82차 — 방 마감표). list는 끝에 붙일 바뀐 곳의 목록(96차) */
export function* boardPdf(placed: Placed, type: Type, { name, unit }: Pick<JoineryHost, 'name' | 'unit'>, date: string, title = uiText('창호표'), table = false, list: ChangeSheet | null = null): Steps<Blob> {
  const book = new PdfBook();
  const [own, n] = [placed.pages.length, placed.pages.length + (list?.pages.length ?? 0)];
  for (let i = 0; i < own; i++) {
    book.add(boardPage(placed, i, type, { file: name, title, date, unit, ...(table ? { table } : {}) }, n > 1 ? [i + 1, n] : undefined), n > 1 ? `${title} ${i + 1}` : title);
    yield;
  }
  yield* listPages(book, list, type, placed.paper, { file: name, date, unit }, own, n);
  return book.file(`${name} - ${title}`, type.fonts);
}
/** 구름을 두른 뒤에 할 말(96차) */
export const changedText = (m: Marked | null): [string, string][] => (!m ? [] : m.items.length ? [['note', `앞 판과 달라진 ${fmtCount(m.clouds)}곳에 구름을 둘렀습니다.`], ...(m.list ? [['note', '바뀐 곳의 목록을 끝에 넣습니다.'] as [string, string]] : [])] : [['note', '이 표에는 앞 판과 달라진 곳이 없습니다.']]);
/** 창을 연다 */
function joineryDialog(host: JoineryDialogHost): void {
  const { unit } = host;
  const feet = Sheet.feet(unit.toMetre);
  let open = true;
  const { dlg, body, foot, close } = dialogFrame('창호표 저장', 'sheet-dlg', () => ((open = false), picker?.forget()));
  const picker: PastPick | null = host.past ? new PastPick(host.past, () => void update(), () => open && host.alive()) : null;
  const pick = (label: string, options: readonly (readonly [string, string])[], value: string): [HTMLSelectElement, HTMLElement] => {
    const el = h('select', { 'aria-label': label }, ...options.map(([v, name]) => h('option', { value: v }, name)));
    el.value = value;
    return [el, h('label', { class: 'field' }, h('span', {}, label), el)];
  };
  const was: JoineryAsk = host.choice ?? { paper: feet ? 'Tabloid' : 'A3', way: '', scale: 0 };
  const list = scaleList(feet);
  const [form, formRow] = pick('파일 형식', [['pdf', 'PDF'], ['csv', 'CSV'], ['xlsx', '엑셀(XLSX)']], was.form === 'csv' || was.form === 'xlsx' ? was.form : 'pdf');
  const [paper, paperRow] = pick('용지', PAPERS.map(([n]) => [n, n] as const), was.paper);
  const [way, wayRow] = pick('방향', [['', '장수가 적은 쪽'], ['wide', '가로'], ['tall', '세로']], was.way);
  const [scale, scaleRow] = pick('축척', [['0', '맞춤'], ...list.map((n) => [String(n), scaleText(n, feet)] as const)], String(list.includes(was.scale) ? was.scale : 0));
  const told = h('div', { class: 'told', role: 'status' });
  body.append(formRow, paperRow, wayRow, scaleRow, ...(picker ? [picker.el] : []), told, h('p', { class: 'hint' }, '파일의 모든 문과 창을 셉니다. 숨기거나 격리한 것과 상관없습니다. 층 평면에 같은 번호를 붙이려면 「창호 번호 넣기」를 켜세요.'));
  const no = h('button', { type: 'button' }, '닫기');
  const save = h('button', { type: 'button', class: 'primary' }, '저장');
  save.disabled = true;
  foot.append(no, save);
  no.addEventListener('click', () => close());
  const say = (...rows: [cls: string, ...parts: (string | HTMLElement)[]][]): void =>
    told.replaceChildren(...rows.map(([cls, ...parts]) => h('p', { class: cls }, ...parts.flatMap((p, i) => [...(i ? [' '] : []), typeof p === 'string' ? h('span', {}, p) : p]))));

  const type = new Type(inker());
  let finding: Promise<JoineryFound | null> | undefined;
  let made: { found: JoineryFound; board: JoineryBoard } | null = null;
  let placed: Placed | null = null;
  let changes: Marked | null = null;
  let turn = 0;
  const choice = (): JoineryAsk => ({ form: form.value, paper: paper.value, way: way.value as SheetAsk['way'], scale: Number(scale.value) });

  const failed = (stopped: () => boolean, e: unknown): void => {
    finding = undefined;
    if (!stopped()) return say(['form-error', host.why(e)]);
    if (open && !host.alive()) close();
  };
  const update = async (): Promise<void> => {
    const mine = ++turn;
    const stopped = (): boolean => !open || mine !== turn || !host.alive();
    placed = changes = null;
    save.disabled = true;
    for (const el of [paperRow, wayRow, scaleRow, ...(picker ? [picker.el] : [])]) el.hidden = form.value !== 'pdf';
    say(['note', '문과 창을 재는 중입니다. 큰 모형은 시간이 걸립니다.']);
    try {
      if (!made) {
        const found = await (finding ??= host.find(() => !open || !host.alive()));
        if (stopped()) return failed(stopped, null);
        if (!found) return say(['form-error', JOINERY_MUTE]);
        if (!found.survey.of.size) return say(['form-error', JOINERY_EMPTY]);
        made = { found, board: new JoineryBoard(found.survey, unit.toMetre, drawnIn(found, host.over?.names ?? [])) };
      }
      const { board, found } = made;
      const ask = choice();
      const notes = joineryText(board.counts, found, host.over?.far).map(([, t]): [string, string] => ['note', t]);
      if (ask.form !== 'pdf') {
        save.disabled = false;
        return say(['chosen', '종류마다 한 줄과, 문과 창 하나마다 한 줄을 적습니다.'], ...notes);
      }
      const got = await drive(placeBoard(board, type, ask, feet), stopped);
      if (!got) {
        const smaller = ask.scale ? await drive(placeBoard(board, type, { ...ask, scale: 0 }, feet), stopped) : null;
        return say(['form-error', ask.scale ? '고른 축척으로는 이 용지에 들어가지 않는 문이나 창이 있습니다.' : '이 용지에는 어느 축척으로도 들어가지 않습니다.'], smaller ? ['note', '이 용지에 들어가는 축척:', data(scaleText(smaller.scale, feet))] : ['note', '더 큰 용지를 고르세요.'], ...notes);
      }
      const past = picker?.on ? await picker.diff((rev) => host.compare(rev, stopped), say, stopped) : undefined;
      if (stopped()) return failed(stopped, null);
      if (past === null) return;
      changes = past ? await marked(got, past, type, unit.toMetre) : null;
      if (stopped()) return;
      placed = changes?.placed ?? got;
      save.disabled = false;
      say(['chosen', data(`${got.paper.name} ${uiText(got.paper.w > got.paper.h ? '가로' : '세로')} · ${scaleText(got.scale, feet)}`), `모두 ${fmtCount(got.pages.length + (changes?.list?.pages.length ?? 0))}장입니다.`], ...changedText(changes), ...notes, ...(type.coded ? [['note', '브라우저가 그리지 못한 글자는 유니코드 번호로 적었습니다.'] as [string, string]] : []));
    } catch (e) {
      failed(stopped, e);
    }
  };
  for (const el of [form, paper, way, scale]) el.addEventListener('change', () => void update());

  /** 표로(109차) */
  const rows = async (as: 'csv' | 'xlsx'): Promise<Blob> => {
    const { joineryRows } = await import('./joinerybook');
    const { survey } = made!.found;
    const csv = joineryRows(survey, unit, await host.guids([...survey.of.keys()]));
    if (as === 'csv') return csvBlob(toCsv(csv));
    const blob = await (await import('./boardbook')).boardXlsx(csv, uiText('창호표'));
    if (!blob) throw new ModelError('xlsx', '엑셀의 한 시트에 들어가지 않습니다. CSV로 저장해 주세요.');
    return blob;
  };
  save.addEventListener('click', () => {
    const [at, list, as] = [placed, changes?.list, form.value as JoineryForm];
    if (as === 'pdf' ? !at : !made) return;
    const mine = ++turn;
    const stopped = (): boolean => !open || mine !== turn || !host.alive();
    save.disabled = true;
    Promise.resolve()
      .then(() => (as === 'pdf' ? drive(boardPdf(at!, type, host, today(), undefined, false, list), stopped) : rows(as)))
      .then((blob) => host.save(blob, as === 'pdf' ? `${at!.paper.name} ${uiText(at!.paper.w > at!.paper.h ? '가로' : '세로')}, ${scaleText(at!.scale, feet)}` : '', as === 'pdf' ? at!.pages.length + (list?.pages.length ?? 0) : 1, choice()))
      .then((ok) => (ok ? close() : void update()))
      .catch((e: unknown) => {
        if (stopped()) return failed(stopped, e);
        save.disabled = false;
        say(['form-error', host.why(e)]);
      });
  });
  openDialog(dlg);
  void update();
}
