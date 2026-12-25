/**
 * 표 하나를 PDF · DXF · CSV로 저장하는 창(83차에 roomdlg.ts에서 옮김): 방 마감표(82차)와 벽 종류표(83차)가 함께 쓴다. 무엇을 재고 어떻게 놓는지는 부르는 쪽(BoardPlan)이 준다.
 * 창을 열면 바로 재고, 무엇을 재었는지와 파일에 적힌 값과 다른 것을 저장하기 전에 말한다. 파일 형식을 바꿔도 다시 재지 않는다
 */
import { trackExport } from 'opencad-site-kit/analytics';
import type { ExpressId } from '../contracts';
import { saveErrorText } from './client';
import { csvBlob, exportName, toCsv } from './csv';
import { filesOf, type CutHost } from './cutjobs';
import { data, dialogFrame, h, openDialog, type ToastKind } from './dom';
import type { Drafts } from './drawfiles';
import { planDxf } from './dxf';
import { fmtCount } from './format';
import { inker } from './glyphink';
import { boardPdf, type Ask, type Made, type Placed } from './joinerydlg';
import { BOARD_PEN, type Room } from './joinerysheet';
import { Type } from './pdftext';
import type { Paced, PlanCut } from './plancut';
import type { Lettering } from './roomtext';
import { saveBlob } from './save';
import { uiText } from './screen';
import { PAPERS, scaleList, scaleText, Sheet } from './sheet';
import { today } from './sheetdlg';
import { drive } from './sheetset';
import './sheetdlg.css';

type Form = 'pdf' | 'dxf' | 'csv';
interface FormAsk extends Ask {
  form: Form;
}
/** 지난번에 고른 것(화면을 닫을 때까지 앱이 들고 있는다) */
export interface BoardMemo {
  choice?: FormAsk;
}
/** 앱이 주는 것: 연 문서와 겹친 파일들, 알림 */
export interface BoardApp extends Omit<CutHost, 'over'> {
  client: CutHost['client'] & { readonly openReq: number };
  name: string;
  drafts?: Drafts;
  alive: () => boolean;
  notify: (kind: ToastKind, text: string) => void;
  memo: BoardMemo;
  /** 요소들만 화면에 보이고 거기로 간다(93차 — 물량 내역서) */
  show?: (ids: readonly ExpressId[]) => void;
}
/** 잰 표와, 다른 형식으로 적는 법 */
export interface BoardMade extends Made {
  /** aside는 표의 오른쪽에 비워 둘 너비(글자 높이의 배 — 줄로 적은 표) */
  board: { aside?: number; width(pen: Lettering): number; lay(pen: Lettering, room: Room): Paced<PlanCut[] | null>; csv(): (string | number | null)[][] };
  /** DXF의 글자(없으면 1:50에 맞춘 것) */
  pen?: Lettering;
  /** 일부만 골라 저장할 수 있는 표(89차 — 전개도의 방): 고르는 칸의 이름과 고를 것들, i째만의 표 */
  parts?: { label: string; names: readonly string[]; only(i: number): BoardMade };
  /** 표에 넣을 것을 더 고르는 칸(91차 — 방의 묶음). 고르면 다시 지은 표를 redo에 준다. close는 창을 닫는다 */
  panel?: (redo: (made: BoardMade) => void, close: () => void) => HTMLElement;
}
export interface BoardPlan {
  title: string;
  /** 표의 이름(표제란) */
  table: string;
  /** 파일 이름의 꼬리 */
  tail: string;
  hint: string;
  /** 형상을 다 만들기 전에 눌렀을 때와 재는 동안의 말, 저장한 뒤의 말 */
  early: string;
  busy: string;
  saved: Readonly<Record<Form, string>>;
  /** 축척을 고를 수 있는지(그림이 있는 표) */
  scaled?: boolean;
  /** 모두 재어 표를 만든다. 만들 것이 없으면 그 까닭 */
  find(host: CutHost, stopped: () => boolean): Promise<BoardMade | { why: string }>;
}

/** 창을 연다 */
export function boardDialog({ name, drafts, alive, notify, memo, show: _, ...cut }: BoardApp, plan: BoardPlan): void {
  if (cut.client.openReq) return notify('warn', plan.early);
  const over = filesOf(cut.index, drafts);
  const unit = cut.index.lengthUnit;
  const live = (): boolean => alive() && !over?.gone;
  let open = true;
  const { dlg, body, foot, close } = dialogFrame(plan.title, 'sheet-dlg', () => (open = false));
  const pick = (label: string, options: readonly (readonly [string, string])[], value: string): [HTMLSelectElement, HTMLElement] => {
    const el = h('select', { 'aria-label': label }, ...options.map(([v, text]) => h('option', { value: v }, text)));
    el.value = value;
    return [el, h('label', { class: 'field' }, h('span', {}, label), el)];
  };
  const feet = Sheet.feet(unit.toMetre);
  const was: FormAsk = memo.choice ?? { form: 'pdf', paper: feet ? 'Tabloid' : 'A3', way: '', scale: 0 };
  const list = scaleList(feet);
  const [form, formRow] = pick('파일 형식', [['pdf', 'PDF'], ['dxf', 'DXF'], ['csv', 'CSV']], was.form);
  const [paper, paperRow] = pick('용지', PAPERS.map(([p]) => [p, p] as const), was.paper);
  const [way, wayRow] = pick('방향', [['', '장수가 적은 쪽'], ['wide', '가로'], ['tall', '세로']], was.way);
  const [scale, scaleRow] = pick('축척', [['0', '맞춤'], ...list.map((n) => [String(n), scaleText(n, feet)] as const)], String(list.includes(was.scale) ? was.scale : 0));
  const told = h('div', { class: 'told', role: 'status' });
  /** 일부만 고르는 칸은 재고 나서 놓는다 */
  const partly = h('div', {});
  body.append(partly, formRow, paperRow, wayRow, ...(plan.scaled ? [scaleRow] : []), told, h('p', { class: 'hint' }, plan.hint));
  const no = h('button', { type: 'button' }, '닫기');
  const save = h('button', { type: 'button', class: 'primary' }, '저장');
  save.disabled = true;
  foot.append(no, save);
  no.addEventListener('click', () => close());
  const say = (...rows: [cls: string, ...parts: (string | HTMLElement)[]][]): void =>
    told.replaceChildren(...rows.map(([cls, ...parts]) => h('p', { class: cls }, ...parts.flatMap((p, i) => [...(i ? [' '] : []), typeof p === 'string' ? h('span', {}, p) : p]))));

  const type = new Type(inker());
  let finding: Promise<BoardMade | { why: string }> | undefined;
  let made: BoardMade | null = null;
  let ready: { form: Form; placed: Placed | null } | null = null;
  let turn = 0;
  const choice = (): FormAsk => ({ form: form.value as Form, paper: paper.value, way: way.value as Ask['way'], scale: Number(scale.value) });
  const failed = (stopped: () => boolean, e: unknown): void => {
    finding = undefined;
    if (!stopped()) return say(['form-error', saveErrorText(e)]);
    if (open && !live()) close();
  };
  const update = async (): Promise<void> => {
    const mine = ++turn;
    const stopped = (): boolean => !open || mine !== turn || !live();
    ready = null;
    save.disabled = true;
    const ask = choice();
    paperRow.hidden = wayRow.hidden = scaleRow.hidden = ask.form !== 'pdf';
    say(['note', plan.busy]);
    try {
      if (!made) {
        const found = await (finding ??= plan.find({ ...cut, over }, () => !open || !live()));
        if (stopped()) return failed(stopped, null);
        if ('why' in found) return say(['form-error', found.why]);
        made = found;
        const { parts, panel } = found;
        if (panel)
          partly.append(
            panel((next) => {
              made = next;
              void update();
            }, () => close()),
          );
        if (parts && parts.names.length > 1) {
          const [el, row] = pick(parts.label, [], '');
          el.append(...parts.names.map((text, i) => h('option', { value: String(i), translate: 'no' }, data(text))));
          el.addEventListener('change', () => {
            made = parts.only(el.selectedIndex);
            void update();
          });
          partly.append(row);
        }
      }
      const { count } = made;
      const notes = made.notes.map((t): [string, string] => ['note', t]);
      const placed = ask.form === 'pdf' ? await drive(made.place(type, ask), stopped) : null;
      if (ask.form === 'pdf' && !placed) return say(['form-error', '표가 이 용지보다 넓습니다.'], ['note', '더 큰 용지를 고르세요.'], ...notes);
      ready = { form: ask.form, placed };
      save.disabled = false;
      const sheet = placed && [`${placed.paper.name} ${uiText(placed.paper.w > placed.paper.h ? '가로' : '세로')}`, ...(plan.scaled ? [scaleText(placed.scale, feet)] : [])].join(' · ');
      say(placed ? ['chosen', data(sheet!), `모두 ${fmtCount(placed.pages.length)}장입니다.`, count] : ['chosen', count], ...notes, ...(type.coded ? [['note', '브라우저가 그리지 못한 글자는 유니코드 번호로 적었습니다.'] as [string, string]] : []));
    } catch (e) {
      failed(stopped, e);
    }
  };
  for (const el of [form, paper, way, scale]) el.addEventListener('change', () => void update());

  save.addEventListener('click', () => {
    const [at, sheet] = [ready, made];
    if (!at || !sheet) return;
    const mine = ++turn;
    const stopped = (): boolean => !open || mine !== turn || !live();
    save.disabled = true;
    const make = async (): Promise<Blob> => {
      if (at.form === 'csv') return csvBlob(toCsv(sheet.board.csv()));
      if (at.placed) return drive(boardPdf(at.placed, type, { name, unit }, today(), uiText(plan.table), !plan.scaled), stopped);
      const pen = sheet.pen ?? BOARD_PEN;
      const pages = await drive(sheet.board.lay(pen, { w: sheet.board.width(pen), h: Infinity }), stopped);
      return new Blob([planDxf(pages![0]!, unit.toMetre)], { type: 'image/vnd.dxf' });
    };
    make()
      .then(async (blob) => (await saveBlob(blob, exportName(name, plan.tail, at.form))).via !== 'cancelled')
      .then((ok) => {
        if (!ok) return void update();
        memo.choice = choice();
        trackExport(at.form);
        notify('info', plan.saved[at.form]);
        close();
      })
      .catch((e: unknown) => {
        if (stopped()) return failed(stopped, e);
        save.disabled = false;
        say(['form-error', saveErrorText(e)]);
      });
  });
  openDialog(dlg);
  void update();
}
