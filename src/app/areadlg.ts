/**
 * 「넓이 표 저장(PDF·DXF·CSV)」의 창(91차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 층마다 재는 것은 areajobs.ts, 표와 그림은 areasheet.ts, 방의 묶음을 기억하는 것은 areagroups.ts.
 * 「맞춤」은 한 장에 다 들어가는 가장 큰 축척(1:50 ~ 1:400)이고, 한 장에 들어가지 않으면 1:200부터 여러 장이다
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import { RoomGroups, type GroupRoom } from './areagroups';
import type { AreasFound } from './areajobs';
import { AREA_PEN, AreaBoard, type AreaCounts } from './areasheet';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import type { CutHost } from './cutjobs';
import { data, h } from './dom';
import { fmtCount, fmtNum } from './format';
import { placeBoard } from './joinerydlg';
import { fileOf } from './plancut';
import { Sheet } from './sheet';

/** 파일 이름의 꼬리 */
const TAIL = 'floor-areas';
const EMPTY = '벽이나 바닥판이나 방이 든 층이 없어 넓이 표를 만들 수 없습니다.';
const MUTE = '해석 기능이 멈춰 방과 바닥을 묻지 못했습니다. 넓이 표를 만들 수 없습니다.';

/** 잰 뒤에 할 말들 */
export function areasText(c: AreaCounts, found: AreasFound, far: readonly string[] = []): string[] {
  const n = fmtCount;
  return [
    ...(c.failed ? [`${n(c.failed)}개 층은 바깥벽이 이어지지 않아 재지 않았습니다. 까닭을 층마다 적고 합에는 넣지 않았습니다.`] : []),
    ...(c.empty ? [`${n(c.empty)}개 층은 벽이 없어 둘러싼 넓이가 없습니다.`] : []),
    ...(c.blind ? [`${n(c.blind)}개 층은 바닥판이 없어 뚫린 데를 찾지 못했습니다.`] : []),
    ...(c.differs ? [`파일에 적힌 층의 수량 ${n(c.differs)}개는 어느 기준으로 잰 것과도 다릅니다. 층마다 함께 적었습니다.`] : []),
    ...(c.astray ? [`${n(c.astray)}개 층에는 재는 선 밖에 있는 방이 있습니다.`] : []),
    ...(c.bent ? [`${n(c.bent)}개 층의 굽은 벽은 화면에 그린 다각형으로 재어 실제와 조금 다릅니다.`] : []),
    ...(c.rooms ? [] : ['방 요소(IfcSpace)가 없어 방 넓이의 합과 묶음은 비어 있습니다.']),
    ...(found.mute.length ? [`해석 기능이 멈춰 방을 세지 못한 겹친 파일: ${found.mute.join(' · ')}`] : []),
    ...(far.length ? [`아주 멀리 떨어져 있어 넣지 않은 겹친 파일: ${far.join(' · ')}`] : []),
  ];
}

/** 잰 것에서 넓이의 표를. 만들 것이 없으면 그 까닭 */
export function areasMade(found: AreasFound | null, unit: ModelIndexData['lengthUnit'], over?: CutHost['over'], groups?: ReadonlyMap<ExpressId, string>): BoardMade | { why: string } {
  if (!found) return { why: MUTE };
  if (!found.floors.length) return { why: EMPTY };
  const feet = Sheet.feet(unit.toMetre);
  const board = new AreaBoard(found, unit, (over?.names ?? []).filter((_, i) => found.floors.some((f) => f.rooms.some((r) => fileOf(r.room.id) === i + 1))), groups);
  const { counts: c } = board;
  return {
    board,
    pen: AREA_PEN,
    count: `층 ${fmtCount(c.floors)}개의 넓이를 세 기준으로 적습니다.`,
    notes: areasText(c, found, over?.far),
    place: (type, ask) => placeBoard(board, type, ask, feet, feet ? [48, 384, 192] : [50, 400, 200]),
  };
}

/** 방의 묶음을 이르는 말들(사전 열쇠) */
const AREA_WORDS = { title: '방을 묶음으로 나누기', hint: '묶음마다 방 넓이의 합을 냅니다. 이름은 마음대로 정합니다. 묶음은 이 기기의 이 브라우저에만 저장하고, 같은 파일을 다시 열면 되살립니다.', name: '묶음의 이름', eg: '예: 전용, 공용' };
/** list는 한 창에 이 칸이 둘일 때 갈라 부르는 이름, bad는 붙일 글이 틀렸으면 그 까닭(107차 — 방마다의 온도) */
type GroupWords = Record<'title' | 'hint' | 'name' | 'eg', string> & { list?: string; bad?: (text: string) => string };
/** 방을 묶음으로 나누는 칸: 방을 고르고 이름을 붙인다. 106차부터 방화구획도도, 107차부터 방마다의 온도와 환기 횟수도 쓴다 */
export function groupPanel(groups: RoomGroups, unit: { symbol: string; toSI: number }, redo: () => void, words: GroupWords = AREA_WORDS): HTMLElement {
  const id = words.list ?? 'room-groups';
  const name = h('input', { type: 'text', 'aria-label': words.name, placeholder: words.eg, list: id, autocomplete: 'off' });
  const names = h('datalist', { id });
  const seek = h('input', { type: 'text', 'aria-label': '방 찾기', placeholder: '방 찾기(층 · 번호 · 이름)', autocomplete: 'off' });
  const every = h('input', { type: 'checkbox' });
  const put = h('button', { type: 'button' }, '고른 방에 붙이기');
  const drop = h('button', { type: 'button' }, '고른 방에서 떼기');
  const told = h('p', { class: 'note', role: 'status' });
  const many = new Set(groups.rooms.map((r) => r.floor)).size > 1;
  const rows = groups.rooms.map((r) => {
    const box = h('input', { type: 'checkbox' });
    const mark = h('span', { class: 'group-of' });
    const text = [many ? r.floor : '', r.number, r.name === r.number ? '' : r.name].filter(Boolean).join(' · ');
    const row = h('label', { class: 'inline' }, box, data(text), ' ', data(`${fmtNum(Number((r.area / unit.toSI).toPrecision(5)))} ${unit.symbol}`, 'sub'), ' ', mark);
    return { r, box, mark, row, text: text.toLocaleLowerCase() };
  });
  const shown = (): typeof rows => rows.filter((x) => !x.row.hidden);
  const paint = (): void => {
    names.replaceChildren(...groups.names.map((v) => h('option', { value: v })));
    for (const x of rows) ((g) => x.mark.replaceChildren(...(g ? [data(g)] : [])))(groups.of.get(x.r.id));
    const picked = rows.filter((x) => x.box.checked).length;
    const seen = shown();
    every.checked = seen.length > 0 && seen.every((x) => x.box.checked);
    every.indeterminate = !every.checked && seen.some((x) => x.box.checked);
    put.disabled = !picked || !name.value.trim();
    drop.disabled = !rows.some((x) => x.box.checked && groups.of.has(x.r.id));
  };
  const give = (group: string): void => {
    const bad = group ? (words.bad?.(group.trim()) ?? '') : '';
    bad ? name.setAttribute('aria-invalid', 'true') : name.removeAttribute('aria-invalid');
    if (bad) return void (told.textContent = bad);
    const ids = rows.filter((x) => x.box.checked).map((x) => x.r.id);
    const kept = groups.set(ids, group);
    for (const x of rows) x.box.checked = false;
    told.textContent = kept ? '' : '묶음을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.';
    paint();
    redo();
  };
  seek.addEventListener('input', () => {
    const words = seek.value.trim().toLocaleLowerCase().split(/\s+/);
    for (const x of rows) x.row.hidden = !words.every((w) => x.text.includes(w));
    paint();
  });
  every.addEventListener('change', () => {
    for (const x of shown()) x.box.checked = every.checked;
    paint();
  });
  name.addEventListener('input', paint);
  // 이름을 쓰고 Enter를 누르면 창의 저장이 아니라 붙이기다
  name.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    if (!put.disabled) give(name.value);
  });
  put.addEventListener('click', () => give(name.value));
  drop.addEventListener('click', () => give(''));
  const list = h('div', { class: 'leaf-list' }, ...rows.map((x) => x.row));
  list.addEventListener('change', paint);
  paint();
  return h('details', { class: 'groups' }, h('summary', {}, words.title), h('p', { class: 'hint' }, words.hint), h('div', { class: 'acts' }, seek, h('label', { class: 'inline' }, every, h('span', {}, '보이는 방 모두'))), list, h('div', { class: 'acts' }, name, names, put, drop), told);
}

/** 창을 연다 */
export function saveAreas(app: BoardApp): void {
  const unit = app.index.lengthUnit;
  boardDialog(app, {
    title: '넓이 표 저장',
    table: '넓이 표',
    which: 'areas',
    tail: TAIL,
    hint: '층마다의 바닥 넓이를 바깥벽의 바깥 면, 중심선, 안쪽 면으로 재고 재는 선을 그림으로 보입니다. 숨기거나 격리한 것과 상관없습니다. 어느 것이 법이나 계약의 바닥 면적인지는 정하지 않습니다.',
    early: '형상을 다 만든 뒤에 넓이 표를 저장할 수 있습니다.',
    busy: '층마다 바깥벽과 바닥판을 재는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '넓이 표 CSV를 저장했습니다.', dxf: '넓이 표 DXF를 저장했습니다.', pdf: '넓이 표 PDF를 저장했습니다.' },
    scaled: true,
    find: async (host, stopped, counted) => {
      const found = await counted.areas(stopped);
      const groups = found && (await RoomGroups.open(host, found));
      const make = (): BoardMade | { why: string } => areasMade(found, unit, host.over, groups?.of);
      const made = make();
      if (!found || !groups?.rooms.length || 'why' in made) return made;
      return { ...made, panel: (redo) => groupPanel(groups, found.area, () => redo(make() as BoardMade)) };
    },
  });
}
/** 도면 묶음에 넣을 표: 기억해 둔 묶음을 함께 쓴다. given은 틀에 적힌 묶음(95차)이고, 두 곳에 다 있으면 틀의 것이다 */
export async function areasBound(found: AreasFound | null, host: CutHost, unit: ModelIndexData['lengthUnit'], given?: (rooms: readonly GroupRoom[]) => ReadonlyMap<ExpressId, string> | undefined): Promise<BoardMade | { why: string }> {
  if (!found) return areasMade(null, unit);
  const { of, rooms } = await RoomGroups.open(host, found);
  const more = given?.(rooms);
  return areasMade(found, unit, host.over, more ? new Map([...of, ...more]) : of);
}
