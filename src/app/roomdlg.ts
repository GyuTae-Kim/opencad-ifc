/**
 * 「방 마감표 저장(PDF·DXF·CSV)」의 창(82차). 누를 때 나눠 받는다. 방을 재는 것은 roomgauge.ts, 표를 놓는 것은 roomsheet.ts, 용지의 테두리와 표제란은 sheet.ts.
 * 창을 열면 바로 방을 재고, 무엇을 재었는지와 파일에 적힌 값과 다른 것을 저장하기 전에 말한다. 파일 형식을 바꿔도 다시 재지 않는다. 표에는 축척이 없어 용지와 방향만 고른다
 */
import { trackExport } from 'opencad-site-kit/analytics';
import type { ModelIndexData } from '../contracts';
import { saveErrorText } from './client';
import { csvBlob, exportName, toCsv } from './csv';
import { filesOf, type CutHost } from './cutjobs';
import { data, dialogFrame, h, openDialog, type ToastKind } from './dom';
import type { Drafts } from './drawfiles';
import { planDxf } from './dxf';
import { isFoot, sayer } from './footinch';
import { fmtCount, fmtLength } from './format';
import { inker } from './glyphink';
import { boardPdf, type Placed } from './joinerydlg';
import { BOARD_PEN } from './joinerysheet';
import { Type } from './pdftext';
import { fileOf } from './plancut';
import { roomsIn, type RoomsFound } from './roomjobs';
import { RoomBoard } from './roomsheet';
import { saveBlob } from './save';
import { uiText } from './screen';
import { PAPERS, papersOf, Sheet, type SheetAsk, type Steps } from './sheet';
import { today } from './sheetdlg';
import { drive } from './sheetset';
import './sheetdlg.css';

type Form = 'pdf' | 'dxf' | 'csv';
interface Ask extends Pick<SheetAsk, 'paper' | 'way'> {
  form: Form;
}
/** 지난번에 고른 것(화면을 닫을 때까지 앱이 들고 있는다) */
export interface RoomsMemo {
  choice?: Ask;
}
/** 파일 이름의 꼬리 */
const ROOMS_TAIL = 'room-finish-schedule';
/** 방이 하나도 없을 때와, 물을 수 없을 때 */
const ROOMS_EMPTY = '방 요소(IfcSpace)가 없어 방 마감표를 만들 수 없습니다. 벽으로 닫힌 빈칸은 번호와 이름이 없고 샤프트와 가를 수 없어 방으로 세지 않습니다.';
const ROOMS_MUTE = '해석 기능이 멈춰 방을 묻지 못했습니다. 방 마감표를 만들 수 없습니다.';

/** 잰 뒤에 할 말들 */
export function roomsText(c: RoomBoard['counts'], found: RoomsFound, unit: ModelIndexData['lengthUnit'], far: readonly string[] = []): string[] {
  const n = fmtCount;
  const most = isFoot(unit.toMetre) ? sayer(unit.toMetre, 0)([c.most / unit.toMetre])[0]! : fmtLength(c.most, unit);
  return [
    ...(c.differs ? [`방 ${n(c.differs)}개는 파일에 적힌 수량이 형상과 다릅니다. 형상에서 잰 값을 적고, 적힌 값을 그 밑에 덧붙였습니다.`] : []),
    ...(c.off ? [`방 ${n(c.off)}개는 윤곽이 벽면과 다릅니다(가장 큰 차이 ${most}). 벽의 가운데 선이나 마감 면까지 그린 방입니다. 넓이와 둘레는 그 윤곽의 것입니다.`] : []),
    ...(c.open ? [`방 ${n(c.open)}개는 옆방과 벽 없이 트여 있습니다. 트인 데는 벽 넓이에 넣지 않았습니다.`] : []),
    ...(c.loose ? [`방 ${n(c.loose)}개는 곁에 벽이 없어 옆면을 모두 벽 넓이로 셌습니다.`] : []),
    ...(c.bare ? [`방 ${n(c.bare)}개는 형상이 없습니다. 파일에 적힌 값만 적고 합에는 넣지 않았습니다.`] : []),
    ...(c.covered ? [] : ['마감이 적힌 방이 없어 마감 칸은 넣지 않았습니다.']),
    ...(found.parted ? [`부분으로 나눠 적은 방 ${n(found.parted)}개는 그 부분만 셌습니다.`] : []),
    ...(found.gross ? [`층의 연면적을 적은 방 요소 ${n(found.gross)}개는 넣지 않았습니다.`] : []),
    ...(found.twins ? [`다른 파일과 같은 자리에 적힌 방 ${n(found.twins)}개는 한 번만 셌습니다.`] : []),
    ...(found.mute.length ? [`해석 기능이 멈춰 방을 세지 못한 겹친 파일: ${found.mute.join(' · ')}`] : []),
    ...(far.length ? [`아주 멀리 떨어져 있어 넣지 않은 겹친 파일: ${far.join(' · ')}`] : []),
  ];
}

/** 이 용지에서 장수가 가장 적은 방향으로. 어느 쪽으로도 들어가지 않으면 null */
export function* placeRooms(board: RoomBoard, type: Type, ask: Pick<Ask, 'paper' | 'way'>): Steps<Placed | null> {
  let best: Placed | null = null;
  // 축척이 없는 표라 종이의 mm만 맞춘다
  const at = 100;
  for (const paper of papersOf(ask)) {
    const { w, h: high } = Sheet.area(paper, 0);
    const pages = yield* board.lay(Sheet.pen(type, at), { w: (w * at) / 1000, h: (high * at) / 1000 });
    if (pages && (!best || pages.length < best.pages.length)) best = { paper, scale: at, pages };
  }
  return best;
}

/** 앱이 주는 것: 연 문서와 겹친 파일들, 알림 */
export interface RoomsApp extends Omit<CutHost, 'over'> {
  client: CutHost['client'] & { readonly openReq: number };
  name: string;
  drafts?: Drafts;
  alive: () => boolean;
  notify: (kind: ToastKind, text: string) => void;
  memo: RoomsMemo;
}
/** 창을 연다 */
export function saveRooms({ name, drafts, alive, notify, memo, ...cut }: RoomsApp): void {
  if (cut.client.openReq) return notify('warn', '형상을 다 만든 뒤에 방 마감표를 저장할 수 있습니다.');
  const over = filesOf(cut.index, drafts);
  const unit = cut.index.lengthUnit;
  const live = (): boolean => alive() && !over?.gone;
  let open = true;
  const { dlg, body, foot, close } = dialogFrame('방 마감표 저장', 'sheet-dlg', () => (open = false));
  const pick = (label: string, options: readonly (readonly [string, string])[], value: string): [HTMLSelectElement, HTMLElement] => {
    const el = h('select', { 'aria-label': label }, ...options.map(([v, text]) => h('option', { value: v }, text)));
    el.value = value;
    return [el, h('label', { class: 'field' }, h('span', {}, label), el)];
  };
  const was: Ask = memo.choice ?? { form: 'pdf', paper: Sheet.feet(unit.toMetre) ? 'Tabloid' : 'A3', way: '' };
  const [form, formRow] = pick('파일 형식', [['pdf', 'PDF'], ['dxf', 'DXF'], ['csv', 'CSV']], was.form);
  const [paper, paperRow] = pick('용지', PAPERS.map(([p]) => [p, p] as const), was.paper);
  const [way, wayRow] = pick('방향', [['', '장수가 적은 쪽'], ['wide', '가로'], ['tall', '세로']], was.way);
  const told = h('div', { class: 'told', role: 'status' });
  body.append(formRow, paperRow, wayRow, told, h('p', { class: 'hint' }, '파일의 모든 방(IfcSpace)을 층마다 적습니다. 숨기거나 격리한 것과 상관없습니다. 넓이와 둘레는 방의 형상에서 재고, 문과 창의 번호는 창호표와 같습니다.'));
  const no = h('button', { type: 'button' }, '닫기');
  const save = h('button', { type: 'button', class: 'primary' }, '저장');
  save.disabled = true;
  foot.append(no, save);
  no.addEventListener('click', () => close());
  const say = (...rows: [cls: string, ...parts: (string | HTMLElement)[]][]): void =>
    told.replaceChildren(...rows.map(([cls, ...parts]) => h('p', { class: cls }, ...parts.flatMap((p, i) => [...(i ? [' '] : []), typeof p === 'string' ? h('span', {}, p) : p]))));

  const type = new Type(inker());
  let finding: Promise<RoomsFound | null> | undefined;
  let made: { found: RoomsFound; board: RoomBoard } | null = null;
  let ready: { form: Form; placed: Placed | null } | null = null;
  let turn = 0;
  const choice = (): Ask => ({ form: form.value as Form, paper: paper.value, way: way.value as Ask['way'] });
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
    paperRow.hidden = wayRow.hidden = ask.form !== 'pdf';
    say(['note', '방을 재는 중입니다. 큰 모형은 시간이 걸립니다.']);
    try {
      if (!made) {
        const found = await (finding ??= roomsIn({ ...cut, over }, () => !open || !live()));
        if (stopped()) return failed(stopped, null);
        if (!found) return say(['form-error', ROOMS_MUTE]);
        if (!found.rooms.length) return say(['form-error', ROOMS_EMPTY]);
        made = { found, board: new RoomBoard(found, unit, (over?.names ?? []).filter((_, i) => found.rooms.some((r) => fileOf(r.id) === i + 1))) };
      }
      const { board, found } = made;
      const notes = roomsText(board.counts, found, unit, over?.far).map((t): [string, string] => ['note', t]);
      const placed = ask.form === 'pdf' ? await drive(placeRooms(board, type, ask), stopped) : null;
      if (ask.form === 'pdf' && !placed) return say(['form-error', '표가 이 용지보다 넓습니다.'], ['note', '더 큰 용지를 고르세요.'], ...notes);
      ready = { form: ask.form, placed };
      save.disabled = false;
      const count = `방 ${fmtCount(board.counts.rooms)}개를 적습니다.`;
      say(placed ? ['chosen', data(`${placed.paper.name} ${uiText(placed.paper.w > placed.paper.h ? '가로' : '세로')}`), `모두 ${fmtCount(placed.pages.length)}장입니다.`, count] : ['chosen', count], ...notes, ...(type.coded ? [['note', '브라우저가 그리지 못한 글자는 유니코드 번호로 적었습니다.'] as [string, string]] : []));
    } catch (e) {
      failed(stopped, e);
    }
  };
  for (const el of [form, paper, way]) el.addEventListener('change', () => void update());

  save.addEventListener('click', () => {
    const [at, sheet] = [ready, made];
    if (!at || !sheet) return;
    const mine = ++turn;
    const stopped = (): boolean => !open || mine !== turn || !live();
    save.disabled = true;
    const make = async (): Promise<Blob> => {
      if (at.form === 'csv') return csvBlob(toCsv(sheet.board.csv()));
      if (at.placed) return drive(boardPdf(at.placed, type, { name, unit }, today(), uiText('방 마감표'), true), stopped);
      const pages = await drive(sheet.board.lay(BOARD_PEN, { w: sheet.board.width(BOARD_PEN), h: Infinity }), stopped);
      return new Blob([planDxf(pages![0]!, unit.toMetre)], { type: 'image/vnd.dxf' });
    };
    make()
      .then(async (blob) => (await saveBlob(blob, exportName(name, ROOMS_TAIL, at.form))).via !== 'cancelled')
      .then((ok) => {
        if (!ok) return void update();
        memo.choice = choice();
        trackExport(at.form);
        notify('info', at.form === 'csv' ? '방 마감표 CSV를 저장했습니다.' : at.form === 'dxf' ? '방 마감표 DXF를 저장했습니다.' : '방 마감표 PDF를 저장했습니다.');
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
