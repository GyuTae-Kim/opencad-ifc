/**
 * 「층 평면 PDF로 저장」·「단면 PDF로 저장」의 창(75차): 용지 · 방향 · 축척과 넣을 것을 고른다. 누를 때 나눠 받는다. 종이에 놓고 적는 것은 sheet.ts.
 * 창을 열면 바로 도면을 만들기 시작한다. 다 만들면 고르는 대로 그 용지에 어느 축척으로 들어가는지 말하고, 고른 축척으로 들어가지 않으면 줄이지 않고 들어가는 축척과 용지를 알린다(그때는 저장하지 못한다)
 * 76차: 층과 켜 둔 단면이 둘 이상이면 쪽이 될 도면을 고르는 목록이 있다(cutjobs.ts sheetPicks). 여러 장은 하나씩 만들며 몇 번째인지 말하고(sheetset.ts), 그릴 것이 없는 도면은 이름을 말하고 뺀다.
 * 78차: 층 평면에 천장 설비와 방 안 치수를 고를 수 있다(처음에는 꺼 둠). 79차: 그 설비의 덕트와 배관에 크기와 높이도(켜면 천장 설비도 켜지고, 천장 설비를 끄면 함께 꺼진다)
 * 80차: 문과 창에 창호표의 번호를 붙일 수 있다(처음에는 꺼 둠). 83차: 벽에 벽 종류표의 번호도. 86차: 기둥과 보에 일람표의 번호도. 88차: 바닥과 지붕과 천장에 종류표의 번호도. 89차: 방마다 전개도의 표시도(묶음에서 전개도를 고르면 함께 켜진다)
 * 84차: 「도면 묶음 저장(PDF·DXF)」도 이 창이다. 표 셋을 함께 고르고 번호를 처음부터 켜 두며, 첫 쪽에 도면 목록을 넣는다(drawset.ts)
 * 85차: 「입면도 저장(PDF·DXF)」도 이 창이다(elevationdlg.ts). DXF를 고르면 용지와 축척 없이, 고른 방향을 한 도면에 나란히 놓는다(facade.ts sideBySide)
 * 87차: 도면 묶음도 DXF로(쪽마다 배치 하나 — dxfset.ts). 용지와 축척은 PDF와 같이 고른다
 * 90차: 도면 묶음에서 앞 판의 파일을 고르면 달라진 곳에 구름과 번호를 두르고 목록을 넣는다(revision.ts). 앞 판은 한 번만 읽어 창을 닫을 때까지 들고 있고, 읽는 동안 다른 고르기를 바꿔도 처음부터 다시 읽지 않는다
 * 95차: 도면 묶음에는 틀과 표제란의 값과 쪽마다 미리 보기가 있다(setdesk.ts — SheetPanel로 이 창의 칸들을 읽고 바꾼다). 틀에 적힌 단면은 화면에 켜 두지 않았어도 목록에 더한다
 * 만드는 동안 고르기를 바꾸면 그 자리에서 그만두고 바꾼 대로 이어서 한다. 만들어 둔 도면은 다시 쓴다
 */
import type { ModelIndexData } from '../contracts';
import type { SheetPick } from './cutjobs';
import { data, dialogFrame, h, openDialog } from './dom';
import { ceilingText, hatchedText, layersText, overText, sizesText, tightText, type Drawing, type DrawingCounts, type DxfJob } from './dxf';
import { fmtCount, fmtLength } from './format';
import type { LevelCounts } from './levelmarks';
import { inker } from './glyphink';
import { uiText } from './screen';
import { PAPERS, papersOf, scaleList, scaleText, Sheet, type Paper, type SheetAsk } from './sheet';
import type { DrawSet, SetAsk, SetPlaced, TABLES } from './drawset';
import type { Which } from './revise';
import type { SetState } from './setfit';
import type { Tick } from './setform';
import type { ChangeItem, ChangeSheet } from './changesheet';
import type { Named } from './facade';
import type { PastSet } from './revision';
import { drive, SheetSet, type Leaf, type SetLaid, type Watch } from './sheetset';
import './sheetdlg.css';

/** 고른 것(화면을 닫을 때까지 앱이 기억한다) */
export interface SheetChoice extends SheetAsk {
  layered: boolean;
  ceiling?: boolean;
  marks?: boolean;
  walls?: boolean;
  frames?: boolean;
  decks?: boolean;
  interiors?: boolean;
  stairs?: boolean;
  ways?: boolean;
  /** 파일의 형식(85차 입면도, 87차 도면 묶음 — 없으면 PDF). csv는 바뀐 곳의 목록이다(90차 — 다음에 창을 열 때는 PDF로 돌아간다) */
  form?: 'pdf' | 'dxf' | 'csv' | 'xlsx';
}
/** 앞 판과 견주는 길(90차) */
export interface PastHost {
  /** 「비교」 탭에서 견준 앞 판(없으면 null) */
  file: File | null;
  /** 앞 판을 읽어 견준다. 그만두었으면 null, 견줄 수 없으면 그 까닭 */
  open: (file: File, tell: (f: number) => void, stopped: () => boolean, picks: readonly SheetPick[]) => Promise<PastSet | { why: string } | null>;
}
/** 창의 칸들을 틀과 미리 보기가 읽고 바꾸는 길(95차). write는 다시 놓지 않는다: 이어서 redo를 부른다 */
export interface SheetPanel {
  picks: readonly SheetPick[];
  /** 도면마다의 처음 번호 */
  nos: readonly string[];
  read(): Omit<SetState, 'seq' | 'drop'>;
  /** on · tables · ticks는 통째로 바꾸고, off와 without은 그 도면과 표만 끈다 */
  write(next: { on?: readonly boolean[]; tables?: readonly Which[]; ticks?: readonly Tick[]; sheet?: SetState['sheet']; off?: number; without?: Which }): void;
  add(pick: SheetPick): void;
  redo(): void;
}
/** 도면 묶음의 창에 더 놓는 칸들(95차 — setdesk.ts) */
export interface SetDeskLike {
  /** 맨 위 · 넣을 것들의 밑 · 맨 밑에 놓을 것 */
  top: HTMLElement;
  title: HTMLElement;
  low: HTMLElement;
  /** 도면들(차례)을 옮긴 차례로, 놓을 때 함께 줄 것, 놓은 묶음(놓지 못했으면 null) */
  sorted(on: readonly number[]): number[];
  ask(on: readonly number[]): Pick<SetAsk, 'keys' | 'seq' | 'drop' | 'number' | 'more'>;
  show(pack: SetPlaced | null, set?: SheetSet, watch?: Watch): void;
}
export interface SheetHost {
  title: string;
  /** 파일 이름 */
  name: string;
  index: Pick<ModelIndexData, 'lengthUnit' | 'map' | 'north'>;
  /** 쪽이 될 수 있는 도면들(쪽의 차례대로)과, 바닥 높이를 몰라 뺀 층의 수, 고른 것이나 찾은 것만 보는 중인지 */
  picks: readonly SheetPick[];
  lost: number;
  narrow: boolean;
  /** 겹친 파일(77차 — 보이는 것이 없으면 없다): 함께 자를 것과 멀어서 넣지 않은 것의 이름들, 처음 연 파일에 높이가 같은 층이 없는 층의 수 */
  over?: { names: readonly string[]; far: readonly string[]; lone: number };
  /** 도면 묶음(84차): 묶는 것과, 함께 넣을 수 있는 표들, 쪽이 될 도면마다의 번호 */
  bound?: { set: DrawSet; tables: typeof TABLES; nos: (picks: readonly SheetPick[]) => string[]; bare: typeof DrawSet.bare; desk?: (panel: SheetPanel) => SetDeskLike };
  /** 앞 판을 읽는 길(90차 도면 묶음, 96차부터 모든 도면) */
  past?: PastHost;
  /** 입면도의 창(85차): 고른 도면들을 DXF로 적는 법 */
  dxf?: (list: readonly Named[]) => Blob;
  /** 고른 도면들의 표를 엑셀로(109차): 번호를 붙여 그린 것을 준다 */
  xlsx?: (list: readonly Named[]) => Promise<Blob>;
  /** 입면도를 고르면 늘 할 말: 이름을 어떻게 지었는지와 돌린 각 */
  sides?: readonly string[];
  /** 지난번에 고른 것(처음이면 없다) */
  choice?: SheetChoice;
  /** 연 문서가 그대로인지 */
  alive: () => boolean;
  /** 저장하고(at은 용지와 축척, tail은 파일 이름의 꼬리, pages는 쪽의 수. 형식은 choice가 말한다), 사용자가 그만두면 false */
  save: (blob: Blob, at: string, tail: string, pages: number, choice: SheetChoice) => Promise<boolean>;
  /** 만들지 못한 까닭 */
  why: (e: unknown) => string;
}
/** 도면에서 북쪽을 가리키는 방향: 지도 변환이 있으면 지도의 북쪽, 없으면 적힌 진북. 세로로 자른 도면이거나 파일에 적혀 있지 않으면 없다 */
export function northOf({ map, north }: SheetHost['index'], { axis = 2, frame }: Drawing['cut']): [number, number] | undefined {
  if (axis !== 2 || (!map && north === undefined)) return undefined;
  const a = ((north ?? 0) * Math.PI) / 180;
  const [x, y] = map ? [map.rows[1][0], map.rows[1][1]] : [-Math.sin(a), Math.cos(a)];
  const at = frame ? [0, 1].map((i) => frame[i]![0]! * x + frame[i]![1]! * y) : [x, y];
  return Math.hypot(at[0]!, at[1]!) > 1e-9 ? (at as [number, number]) : undefined;
}
/** 도면의 이름: 종류와 층 · 자리(피트-인치로 적은 것에는 단위가 들어 있다) · 돌린 각 */
export const titleOf = ({ what, face = '', storey = '', at, turn }: DxfJob['title'], unit: string): string => [uiText(what), uiText(face), storey, at && (at.endsWith('"') ? at : `${at} ${unit}`), turn && `${turn}°`].filter(Boolean).join(' · ');
export const today = (): string => {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((v) => String(v).padStart(2, '0')).join('-');
};
/** 뺀 쪽을 찾지 못한 표들의 앞에(95차 — 틀의 칸에서도 말한다) */
/** 형상을 다 만들기 전에 눌렀을 때의 말(116차에 app.ts에서 옮김 — 첫 화면에 두지 않는다) */
export const PLAN_PDF_LOADING = '형상을 다 만든 뒤에 PDF로 저장할 수 있습니다.';
export const LOST = '용지나 내용이 달라져, 빼 둔 쪽을 찾지 못하고 다시 넣은 표:';
const nameOf = ({ paper }: { paper: Paper }): string => `${paper.name} ${uiText(paper.w > paper.h ? '가로' : '세로')}`;
/** 저장한 뒤에 할 말(109차에 app.ts에서 옮김 — 첫 화면에 싣지 않게) */
export const savedText = (form: NonNullable<SheetChoice['form']>, n: number, at: string): string => (form === 'csv' ? '바뀐 곳의 목록을 CSV로 저장했습니다.' : form === 'dxf' ? `배치 ${fmtCount(n)}개가 든 DXF를 저장했습니다(${at}).` : n > 1 ? `${fmtCount(n)}장짜리 PDF를 저장했습니다(${at}).` : `PDF를 저장했습니다(${at}).`);
/** 쪽마다의 수를 더한 것. 층 높이는 단면에만 있어 하나뿐이다 */
function summed(list: readonly DrawingCounts[], files: readonly string[] = []): DrawingCounts {
  const out: DrawingCounts = { ...list[0]! };
  for (const c of list.slice(1)) {
    for (const k of ['brief', 'tight', 'split', 'whole', 'rough'] as const) if (c[k] !== undefined) out[k] = (out[k] ?? 0) + c[k];
    if (c.walls) out.walls = out.walls ? { sides: out.walls.sides + c.walls.sides, values: out.walls.values + c.walls.values, bare: out.walls.bare + c.walls.bare, loose: out.walls.loose + c.walls.loose, legs: (out.walls.legs ?? 0) + (c.walls.legs ?? 0) } : c.walls;
    if (c.wide) out.wide = { said: (out.wide?.said ?? 0) + c.wide.said, kept: (out.wide?.kept ?? 0) + c.wide.kept };
    out.levels ??= c.levels;
    if (c.hatched) out.hatched = out.hatched ? { mats: [...new Set([...out.hatched.mats, ...c.hatched.mats])], bare: out.hatched.bare + c.hatched.bare, lost: out.hatched.lost + c.hatched.lost } : c.hatched;
    if (c.facade) {
      const [a, b] = [out.facade, c.facade];
      const more = (p: LevelCounts | null | undefined, q: typeof p): typeof p => (p && q ? { ...p, marks: Math.max(p.marks, q.marks), crests: Math.max(p.crests ?? 0, q.crests ?? 0), roofs: Math.max(p.roofs ?? 0, q.roofs ?? 0), odd: Math.max(p.odd ?? 0, q.odd ?? 0), moved: Math.max(p.moved, q.moved), unknown: Math.max(p.unknown, q.unknown), crammed: Math.max(p.crammed, q.crammed) } : p === undefined ? q : p);
      out.facade = a ? { levels: more(a.levels, b.levels), ...(a.marks === undefined ? {} : { marks: a.marks && b.marks && { said: a.marks.said + b.marks.said, tight: a.marks.tight + b.marks.tight, unseen: a.marks.unseen + b.marks.unseen } }), ground: a.ground || b.ground, out: Math.max(a.out, b.out) } : b;
    }
    if (c.ceiling !== undefined) out.ceiling = out.ceiling === undefined ? c.ceiling : out.ceiling && c.ceiling && { drawn: out.ceiling.drawn + c.ceiling.drawn, same: out.ceiling.same + c.ceiling.same, hung: (out.ceiling.hung ?? 0) + (c.ceiling.hung ?? 0) };
    if (c.tags) out.tags = out.tags ? { said: out.tags.said + c.tags.said, odd: out.tags.odd + c.tags.odd, tight: out.tags.tight + c.tags.tight } : c.tags;
    for (const k of ['marks', 'types', 'frames', 'decks', 'interiors', 'stairs', 'ways'] as const) ((a, b) => b !== undefined && (out[k] = a === undefined ? b : a && b && { said: a.said + b.said, tight: a.tight + b.tight, unseen: a.unseen + b.unseen, ...(a.once || b.once ? { once: (a.once ?? 0) + (b.once ?? 0) } : {}), ...(a.unnamed || b.unnamed ? { unnamed: (a.unnamed ?? 0) + (b.unnamed ?? 0) } : {}) }))(out[k], c[k]);
    if (c.inner) {
      const [a, b] = [out.inner, c.inner];
      out.inner = a ? { rooms: a.rooms + b.rooms, values: a.values + b.values, walled: a.walled + b.walled, holes: a.holes + b.holes, lost: a.lost + b.lost, vague: a.vague + b.vague, bare: a.bare + b.bare, tight: a.tight + b.tight, off: a.off + b.off, most: Math.max(a.most, b.most)} : b;
    }
  }
  // 겹친 파일은 목록의 차례로. 어느 쪽에도 그릴 것이 없는 파일만 없다고 한다
  if (out.over) {
    const [drawn, bare, mute] = (['drawn', 'bare', 'mute'] as const).map((k) => files.filter((n) => list.some((c) => c.over?.[k].includes(n)))) as [string[], string[], string[]];
    out.over = { drawn, bare: bare.filter((n) => !drawn.includes(n)), mute };
  }
  return out;
}

export function sheetDialog(host: SheetHost): void {
  const { lengthUnit } = host.index;
  const feet = Sheet.feet(lengthUnit.toMetre);
  let open = true;
  const { dlg, body, foot, close } = dialogFrame(host.title, 'sheet-dlg', () => {
    open = false;
    forget();
  });
  const pick = (label: string, options: readonly (readonly [string, string])[], value: string): HTMLSelectElement => {
    const el = h('select', { 'aria-label': label }, ...options.map(([v, name]) => h('option', { value: v }, name)));
    el.value = value;
    return el;
  };
  const row = (label: string, el: HTMLElement): HTMLElement => h('label', { class: 'field' }, h('span', {}, label), el);
  const tick = (on: boolean, ...label: (Node | string)[]): [HTMLInputElement, HTMLElement] => {
    const el = h('input', { type: 'checkbox' });
    el.checked = on;
    return [el, h('label', { class: 'inline' }, el, ...label)];
  };
  const was: SheetChoice = host.choice ?? { paper: feet ? 'Tabloid' : 'A3', way: '', scale: 0, sized: true, layered: false, marks: !!host.bound || !!host.dxf, walls: !!host.bound, frames: !!host.bound, decks: !!host.bound, stairs: !!host.bound };
  const list = scaleList(feet);
  const form = pick('파일 형식', [['pdf', 'PDF'], ...(host.dxf || host.bound ? [['dxf', 'DXF'] as const] : []), ...(host.xlsx ? [['xlsx', '엑셀(XLSX)'] as const] : []), ...(host.past ? [['csv', 'CSV(바뀐 곳의 목록)'] as const] : [])], was.form === 'dxf' && (host.dxf || host.bound) ? 'dxf' : was.form === 'xlsx' && host.xlsx ? 'xlsx' : 'pdf');
  const paper = pick('용지', PAPERS.map(([n]) => [n, n] as const), was.paper);
  const way = pick('방향', [['', '도면이 더 크게 들어가는 쪽'], ['wide', '가로'], ['tall', '세로']], was.way);
  const scale = pick('축척', [['0', '용지에 맞춤'], ...list.map((n) => [String(n), scaleText(n, feet)] as const)], String(list.includes(was.scale) ? was.scale : 0));
  const [sized, sizedRow] = tick(was.sized, h('span', {}, '치수 넣기'));
  const [inside, insideRow] = tick(!!was.inside, h('span', {}, '방 안 치수 넣기'));
  const [layered, layeredRow] = tick(was.layered, h('span', {}, host.dxf ? '재료의 해치 넣기' : host.bound ? '켜 나눠 그리기 · 입면도에 재료의 해치 넣기' : '켜 나눠 그리기'));
  const [ceiling, ceilingRow] = tick(!!was.ceiling, h('span', {}, '천장 설비 그리기'));
  const [tags, tagsRow] = tick(!!was.tags, h('span', {}, '덕트·배관 크기와 높이 넣기'));
  const [marks, marksRow] = tick(!!was.marks, h('span', {}, '창호 번호 넣기'));
  const [walls, wallsRow] = tick(!!was.walls, h('span', {}, '벽 번호 넣기'));
  const [frames, framesRow] = tick(!!was.frames, h('span', {}, '기둥·보 번호 넣기'));
  const [decks, decksRow] = tick(!!was.decks, h('span', {}, '바닥·지붕·천장 번호 넣기'));
  const [interiors, interiorsRow] = tick(!!was.interiors, h('span', {}, '전개도 표시 넣기'));
  const [stairs, stairsRow] = tick(!!was.stairs, h('span', {}, '계단 번호 넣기'));
  const [ways, waysRow] = tick(!!was.ways, h('span', {}, '나가는 길 넣기'));
  tags.addEventListener('change', () => void (tags.checked && (ceiling.checked = true)));
  ceiling.addEventListener('change', () => void (ceiling.checked || (tags.checked = false)));
  const told = h('div', { class: 'told', role: 'status' });
  // 쪽이 될 도면들. 틀이 단면을 더할 수 있다(95차)
  const picks = [...host.picks];
  const nameOne = ({ job }: SheetPick): string => job.title.storey ?? titleOf(job.title, lengthUnit.name);
  const rowOf = ({ on, floor }: SheetPick, name: string): ReturnType<typeof tick> => tick(on, data(name), ...(floor === undefined ? [] : [h('span', { class: 'sub', translate: 'no' }, fmtLength(floor, lengthUnit))]));
  const names = picks.map(nameOne);
  const rows = picks.map((p, i) => rowOf(p, names[i]!));
  const boxes = rows.map(([el]) => el);
  const all = h('button', { type: 'button', class: 'mini' }, '모두 고르기');
  const none = h('button', { type: 'button', class: 'mini' }, '모두 빼기');
  for (const [el, on] of [[all, true], [none, false]] as const)
    el.addEventListener('click', () => {
      for (const b of boxes) b.checked = on;
      void update();
    });
  const { bound } = host;
  /** 도면마다의 처음 번호와, 지금 놓은 묶음의 번호 */
  const nos = bound?.nos(picks) ?? [];
  const given = [...nos];
  const leafList = h('div', { class: 'leaf-list' }, ...rows.map(([, el]) => el));
  const kinds = (bound?.tables ?? []).map((t) => ({ ...t, tick: tick(!t.off, h('span', {}, t.name)) }));
  // 전개도나 나가는 길의 표를 넣으면 평면에도 그 표시를
  for (const k of kinds) if (k.which === 'interiors' || k.which === 'walks') k.tick[0].addEventListener('change', () => void ((k.which === 'walks' ? ways : interiors).checked = k.tick[0].checked));
  if (picks.length > 1 || (bound && picks.length))
    body.append(h('fieldset', { class: 'leaves' }, h('legend', {}, host.dxf ? '저장할 방향' : '넣을 도면(한 장에 하나씩)'), h('div', { class: 'acts' }, all, none), leafList));
  const ticks: Readonly<Record<Tick, HTMLInputElement>> = { sized, inside, layered, ceiling, tags, marks, walls, frames, decks, interiors, stairs, ways };
  const listen = (el: HTMLElement): void => el.addEventListener('change', () => void update());
  const desk = bound?.desk?.({
    picks,
    nos,
    read: () => ({ on: boxes.map((b) => b.checked), tables: kinds.filter((k) => k.tick[0].checked).map((k) => k.which), ticks: (Object.keys(ticks) as Tick[]).filter((k) => ticks[k].checked), sheet: { paper: paper.value, way: way.value as SheetChoice['way'], scale: Number(scale.value), form: form.value === 'dxf' ? 'dxf' : 'pdf' } }),
    write: ({ on, tables, ticks: want, sheet, off, without }) => {
      on?.forEach((v, i) => void (boxes[i]!.checked = v));
      if (off !== undefined) boxes[off]!.checked = false;
      for (const { which, tick: [el] } of kinds) el.checked = tables ? tables.includes(which) : el.checked && which !== without;
      for (const [k, el] of want ? Object.entries(ticks) : []) el.checked = want!.includes(k as Tick);
      if (!sheet) return;
      paper.value = sheet.paper;
      way.value = sheet.way;
      scale.value = String(sheet.scale);
      form.value = sheet.form;
    },
    add: (p) => {
      const i = picks.push(p) - 1;
      names.push(nameOne(p));
      const own = rowOf(p, names[i]!);
      rows.push(own);
      boxes.push(own[0]);
      leafList.append(own[1]);
      listen(own[0]);
      nos.splice(0, nos.length, ...bound.nos(picks));
      given[i] = nos[i]!;
      for (const { leaves, make } of sets.values()) leaves.push(make(p, i));
      // 앞 판과의 짝은 도면의 목록에서 찾은 것이다
      forget();
    },
    redo: () => void update(),
  });
  if (desk) body.prepend(desk.top);
  if (bound) body.append(h('fieldset', { class: 'leaves' }, h('legend', {}, '함께 넣을 표'), h('div', { class: 'leaf-list' }, ...kinds.map((k) => k.tick[1]))));
  // 앞 판과 달라진 곳(90차)
  const before = host.past;
  const [clouds, cloudsRow] = tick(false, h('span', {}, '달라진 곳에 구름과 번호 두르기'));
  const [only, onlyRow] = tick(false, h('span', {}, bound ? '달라진 도면과 표만 넣기' : '달라진 도면만 넣기'));
  const formRow = row('파일 형식', form);
  const older = h('input', { type: 'file', accept: '.ifc,.ifczip', hidden: true, 'aria-hidden': 'true', tabindex: -1 });
  const choose = h('button', { type: 'button', class: 'mini' }, '앞 판 고르기');
  const named = h('span', { class: 'sub' });
  let past: File | null = before?.file ?? null;
  /** 읽고 있거나 읽은 앞 판. 파일을 바꾸거나 창을 닫을 때만 버린다 */
  let reading: { file: File; stop: boolean; at: number; run: Promise<void>; got: PastSet | { why: string } | null; tell?: (f: number) => void } | null = null;
  let reads = 0;
  const forget = (): void => {
    if (!reading) return;
    reading.stop = true;
    if (reading.got && 'rev' in reading.got) reading.got.rev.dispose();
    reading = null;
  };
  const showPast = (): void => {
    named.replaceChildren(...(past ? [data(past.name)] : []));
    only.disabled = !clouds.checked;
    const csv = form.querySelector<HTMLOptionElement>('option[value="csv"]');
    if (csv) csv.disabled = !clouds.checked;
    if (!clouds.checked && form.value === 'csv') form.value = 'pdf';
    formRow.hidden = !host.dxf && !bound && !clouds.checked;
  };
  if (before) {
    choose.addEventListener('click', () => older.click());
    older.addEventListener('change', () => {
      const f = older.files?.[0];
      older.value = '';
      if (!f) return;
      forget();
      past = f;
      clouds.checked = true;
      showPast();
      void update();
    });
    clouds.addEventListener('change', () => {
      // 고른 앞 판이 없으면 고르기부터
      if (clouds.checked && !past) {
        clouds.checked = false;
        return older.click();
      }
      showPast();
      void update();
    });
    body.append(h('fieldset', { class: 'leaves' }, h('legend', {}, '앞 판과 달라진 곳'), h('div', { class: 'acts' }, choose, named, older), h('div', { class: 'leaf-list' }, cloudsRow, onlyRow)));
    showPast();
  }
  const ruled = h('p', { class: 'hint' }, '글자의 높이와 선의 굵기는 어느 축척에서도 종이에서 같습니다. 인쇄할 때는 배율을 100%(실제 크기)로 고르세요. 표제란의 눈금 막대를 자로 재면 축척대로 나왔는지 알 수 있습니다.');
  const paged = [row('용지', paper), row('방향', way), row(bound ? '도면의 축척' : '축척', scale)];
  /** DXF에는 듣지 않는 것 */
  const printed = [...paged, ruled];
  if (host.dxf || bound) body.append(formRow);
  /** 도면 묶음의 DXF에 든 것 */
  const spaced = h('p', { class: 'hint' }, '쪽마다 배치(Layout) 하나에 테두리와 표제란을 넣고, 도면은 제 축척의 뷰포트로 보입니다. 모형 공간에는 모든 도면이 실제 크기로 떨어져 놓입니다. 뷰포트는 축척이 달라지지 않게 잠가 둡니다.');
  body.append(
    ...paged,
    ...(before && !host.dxf && !bound ? [formRow] : []),
    h('div', { class: 'checks' }, sizedRow, ...(picks.some((p) => p.job.symbols) ? [insideRow, layeredRow, ceilingRow, tagsRow, marksRow, wallsRow, framesRow, decksRow, stairsRow, interiorsRow, waysRow] : host.dxf ? [marksRow, layeredRow] : [layeredRow])),
    ...(desk ? [desk.title] : []),
    told,
    ...(desk ? [desk.low] : []),
    ...(bound ? [h('p', { class: 'hint' }, '첫 쪽에 도면 목록을 넣고, 평면과 표의 번호를 한 번에 세어 서로 맞춥니다. 표는 숨기거나 격리한 것과 상관없이 파일의 모든 층을 셉니다.'), spaced] : []),
    ruled,
  );
  const no = h('button', { type: 'button' }, '닫기');
  const save = h('button', { type: 'button', class: 'primary' }, '저장');
  foot.append(no, save);

  const say = (...rows: [cls: string, ...parts: (string | HTMLElement)[]][]): void =>
    told.replaceChildren(...rows.map(([cls, ...parts]) => h('p', { class: cls }, ...parts.flatMap((p, i) => [...(i ? [' '] : []), typeof p === 'string' ? h('span', {}, p) : p]))));
  const choice = (): SheetChoice => ({ paper: paper.value, way: way.value as SheetChoice['way'], scale: Number(scale.value), sized: sized.checked, inside: inside.checked, layered: layered.checked, ceiling: ceiling.checked, tags: tags.checked, marks: marks.checked, walls: walls.checked, frames: frames.checked, decks: decks.checked, interiors: interiors.checked, stairs: stairs.checked, ways: ways.checked, ...(host.dxf || bound || before ? { form: form.value as NonNullable<SheetChoice['form']> } : {}) });

  /** 켜를 나눈 도면들과 나누지 않은 도면들, 천장 설비를 그린 도면들과 그리지 않은 도면들, 번호를 붙인 도면들과 붙이지 않은 도면들. 나가는 길은 틀에 든 값마다 다르다(96차). 마지막에 쓴 둘까지만 들고 있는다 */
  const sets = new Map<string, { set: SheetSet; leaves: Leaf[]; make: (p: SheetPick, i: number) => Leaf }>();
  const setOf = (split = layered.checked, above = ceiling.checked, named = marks.checked || form.value === 'xlsx', typed = walls.checked, framed = frames.checked, decked = decks.checked, faced = interiors.checked, climbed = stairs.checked, walked = ways.checked): { set: SheetSet; leaves: Leaf[] } => {
    const old = clouds.checked && reading?.got && 'rev' in reading.got ? reading.got : null;
    const key = `${split} ${above} ${named} ${typed} ${framed} ${decked} ${faced} ${climbed} ${walked && bound ? JSON.stringify(bound.set.values.walk ?? true) : walked} ${old ? `${reading!.file.name} ${reading!.at}` : ''}`;
    let one = sets.get(key);
    if (!one) {
      const make = ({ job, house, draw }: SheetPick, i: number): Leaf => ({
        name: names[i]!,
        ...(house === undefined ? {} : { stack: house }),
        draw: async (stopped) => {
          const d = await draw(split, stopped, above, named, typed, framed, decked, faced, climbed, walked);
          return d && old && !stopped() ? old.lay(i, d, above, stopped) : d;
        },
        // 번호와 표제란에 더 적을 것은 그릴 때의 것이다(95차): 고쳐도 도면을 다시 만들지 않는다
        info: (d) => {
          const base = { file: host.name, title: titleOf(job.title, lengthUnit.name), date: today(), unit: lengthUnit, north: northOf(host.index, d.cut) };
          return bound ? Object.defineProperties(base, { no: { get: () => given[i] }, more: { get: () => titled } }) : base;
        },
      });
      one = { set: new SheetSet(lengthUnit, inker()), leaves: picks.map(make), make };
    }
    sets.delete(key);
    sets.set(key, one);
    for (const old of sets.keys()) if (sets.size > 2) sets.delete(old);
    return one;
  };
  let turn = 0;
  let placed: SetLaid | null = null;
  let packed: SetPlaced | null = null;
  /** 묶음이 아닌 도면들에서 앞 판과 달라진 것(96차) */
  let changes: { items: readonly ChangeItem[]; unseen: readonly ChangeItem[]; firsts: readonly number[]; clouds: number; list: ChangeSheet | null } | null = null;
  /** 마지막에 놓은 묶음의 표제란에 더 적을 것 */
  let titled: SetPlaced['more'];
  /** DXF에 놓을 도면들 */
  let loose: { list: Named[]; tail: string } | null = null;
  /** 파일을 만드는 중 */
  let writing = false;
  const busy = (on: boolean): void => {
    writing = on;
    no.textContent = on ? '그만두기' : '닫기';
  };
  /** 새 일을 시작한다: 앞에 하던 일은 그만둔다 */
  const begin = (making: string): Watch => {
    const mine = ++turn;
    placed = packed = loose = changes = null;
    save.disabled = true;
    return {
      stopped: () => !open || mine !== turn || !host.alive(),
      tell: ({ name }, i, n) => say(n > 1 ? ['note', making, data(name), data(`(${i + 1}/${n})`)] : ['note', '도면을 만드는 중입니다. 큰 모형은 시간이 걸립니다.']),
    };
  };
  /** 하던 일이 끝나지 않은 까닭. 그만둔 것이면 말하지 않고, 문서가 바뀌었으면 창을 닫는다 */
  const failed = (watch: Watch, e: unknown): void => {
    if (!watch.stopped()) return say(['form-error', host.why(e)]);
    if (open && !host.alive()) close();
  };

  /** 앞 판을 읽기 시작한다. 읽는 동안 고르기를 바꿔도 이어서 읽는다 */
  const read = (file: File): NonNullable<typeof reading> => {
    const one: NonNullable<typeof reading> = { file, stop: false, at: ++reads, got: null, run: Promise.resolve() };
    one.run = before!.open(file, (f) => one.tell?.(f), () => one.stop || !open || !host.alive(), picks).then((got) => {
      if (one.stop && got && 'rev' in got) return got.rev.dispose();
      one.got = got;
    });
    return one;
  };
  /** 고른 도면을 만들고 놓아 본다. 만들어 둔 것이면 바로 끝난다 */
  const update = (): void | Promise<void> => {
    const tabled = !!host.xlsx && form.value === 'xlsx';
    const flat = tabled || (!!host.dxf && form.value === 'dxf');
    /** 도면 묶음을 DXF로 */
    const book = !!bound && form.value === 'dxf';
    for (const el of printed) el.hidden = flat;
    spaced.hidden = !book;
    busy(false);
    const watch = begin('도면을 만드는 중입니다:');
    const ask = choice();
    const tables = kinds.filter((k) => k.tick[0].checked).map((k) => k.which);
    if (!boxes.some((b) => b.checked) && !tables.length) return say(['form-error', '저장할 도면을 하나 이상 고르세요.']);
    const steps = function* (): Generator<Promise<void> | undefined, void, void> {
      let old: PastSet | null = null;
      if (clouds.checked && past) {
        const telling = (f: number): void => void (watch.stopped() || say(['note', '앞 판을 읽어 견주는 중입니다:', data(past!.name), data(`${Math.round(f * 100)}%`)]));
        const mine = (reading ??= read(past));
        mine.tell = telling;
        telling(0);
        yield mine.run;
        if (!mine.got || 'why' in mine.got) return say(['form-error', mine.got?.why ?? '앞 판을 읽지 못했습니다.'], ['note', '다른 앞 판을 고르거나 「달라진 곳에 구름과 번호 두르기」를 끄세요.']);
        old = mine.got;
      }
      const { set, leaves } = setOf();
      const ticked = picks.flatMap((_, i) => (boxes[i]!.checked ? [i] : []));
      const chosen = (desk?.sorted(ticked) ?? ticked).map((i) => ({ p: picks[i]!, leaf: leaves[i]! }));
      const all = yield* set.survey(chosen.map((c) => c.leaf), watch);
      // 그릴 것이 없는 도면은 전처럼 이름을 말하고, 그대로인 도면은 말없이 뺀다(목록에 수를 적는다)
      const drawn = old && only.checked ? all.filter((l) => set.changed(l)) : all;
      if (!all.length && !tables.length) return say(['form-error', '그릴 형상이 없습니다. 숨긴 요소와 단면의 자리를 확인해 주세요.']);
      if (!drawn.length && !bound) return say(['form-error', '앞 판과 달라진 도면이 없습니다.'], ['note', `앞 판과 같은 도면 ${fmtCount(all.length)}장은 넣지 않았습니다.`]);
      const list = flat ? yield* set.loose(drawn, ask.sized, watch) : [];
      /** 도면마다 구름의 번호와 목록을. 목록의 도면 칸은 쪽의 번호다 */
      const differ = function* (counts: readonly DrawingCounts[], on: Paper | null): Generator<Promise<void> | undefined, NonNullable<typeof changes>, void> {
        const got: { m?: typeof import('./revise') } = {};
        yield import('./revise').then((m) => void (got.m = m));
        const { rev } = old!;
        const { items, firsts, next } = got.m!.drawnItems(counts, counts.map((_, i) => String(i + 1)), rev);
        const unseen = got.m!.unseenItems(rev, new Set(counts.flatMap((c) => (c.clouds ?? []).flatMap((x) => x.rows))));
        return { items, unseen, firsts, clouds: next - 1, list: on && got.m!.changeSheet(set.type, on, items, unseen, rev, []) };
      };
      const cloudy = (): [string, string][] => (changes ? [['note', `앞 판과 달라진 ${fmtCount(changes.clouds)}곳에 구름을 둘렀습니다.`], ['note', changes.list ? '바뀐 곳의 목록을 끝에 넣습니다.' : '바뀐 곳의 목록은 파일 형식을 CSV로 바꿔 저장합니다.']] : []);
      const more = desk?.ask(drawn.map((l) => leaves.indexOf(l)));
      const sheet = more?.more ? { ...ask, titled: true } : ask;
      const got = flat ? null : drawn.length ? yield* set.place(drawn, sheet, watch) : bound!.bare(papersOf(sheet)[0]!);
      const gone = chosen.filter((c) => !all.includes(c.leaf)).map((c) => c.leaf.name);
      const hidden = chosen.reduce((n, c) => n + (drawn.includes(c.leaf) ? c.p.hidden : 0), 0);
      const notes: [string, ...(string | HTMLElement)[]][] = [
        ...(all.length > drawn.length ? [['note', `앞 판과 같은 도면 ${fmtCount(all.length - drawn.length)}장은 넣지 않았습니다.`] as [string, string]] : []),
        ...(gone.length ? [['note', '그릴 것이 없어 뺀 도면:', data(gone.join(' · '))] as [string, string, HTMLElement]] : []),
        ...(chosen.some((c) => c.p.job.face) ? (host.sides ?? []).map((t): [string, string] => ['note', t]) : []),
        ...(host.lost ? [['note', `층 ${fmtCount(host.lost)}개는 바닥 높이를 알 수 없어 층 평면으로 자를 수 없습니다.`] as [string, string]] : []),
        ...(host.narrow && chosen.some((c) => c.p.other) ? [['note', host.dxf ? '지금은 고른 것이나 찾은 것만 보는 중입니다. 입면도도 그 안의 요소만 그립니다.' : '지금은 고른 것이나 찾은 것만 보는 중입니다. 다른 층도 그 안의 요소만 그립니다.'] as [string, string]] : []),
        ...(hidden ? [['note', `따로 숨긴 요소 ${fmtCount(hidden)}개는 넣지 않았습니다.`] as [string, string]] : []),
      ];
      if (flat) {
        const counts = summed(list.map((d) => d.counts), host.over?.names);
        const jobs = drawn.map((l) => picks[leaves.indexOf(l)]!.job);
        loose = { list: jobs.map(({ title }, i) => ({ title: titleOf(title, lengthUnit.name), plan: list[i]!.plan })), tail: jobs.length > 1 ? 'elevations' : jobs[0]!.tail };
        if (old) {
          changes = yield* differ(list.map((d) => d.counts), null);
          list.forEach(({ plan }, i) => plan.clouds?.forEach((c, j) => (c.text.text = String(changes!.firsts[i]! + j))));
        }
        save.disabled = false;
        if (tabled) return say(['chosen', '층의 높이와, 입면도마다 보이는 문과 창의 번호와 크기와 개수를 적습니다.'], ...notes, ...(counts.facade?.marks?.unseen ? [['note', `문과 창 ${fmtCount(counts.facade.marks.unseen)}곳은 비스듬히 보이거나 반 넘게 가려져 세지 않았습니다.`] as [string, string]] : []), ...(counts.facade?.marks?.tight ? [['note', `문과 창 ${fmtCount(counts.facade.marks.tight)}곳은 입면도에 번호를 붙일 자리가 없어 세지 않았습니다.`] as [string, string]] : []));
        return say(['chosen', drawn.length > 1 ? `입면도 ${fmtCount(drawn.length)}장을 한 DXF에 나란히 놓습니다. 높이는 모형의 것 그대로이고, 가로는 맨 왼쪽 것만 제자리입니다.` : '입면도를 모형의 좌표 그대로 저장합니다.'], ...cloudy(), ...notes, ...(counts.hatched ? hatchedText(counts.hatched) : []).map((t): [string, string] => ['note', t]), ...overText(counts, host.over?.far ?? [], false).map(([, t]): [string, string] => ['note', t]), ...sizesText(counts, lengthUnit).map(([, t]): [string, string] => ['note', t]));
      }
      if (!got) {
        if (!ask.scale) return say(['form-error', '이 용지에는 어느 축척으로도 들어가지 않습니다.'], ['note', ask.sized ? '더 큰 용지를 고르거나 치수를 빼세요.' : '더 큰 용지를 고르세요.'], ...notes);
        const { smaller, larger } = yield* set.other(drawn, sheet, watch);
        return say(
          ['form-error', drawn.length > 1 ? '고른 축척으로는 이 용지에 들어가지 않는 도면이 있습니다.' : '고른 축척으로는 이 용지에 들어가지 않습니다.'],
          ...(smaller ? [['note', '이 용지에 들어가는 가장 큰 축척:', data(scaleText(smaller.scale, feet))] as [string, string, HTMLElement]] : []),
          larger ? ['note', '이 축척으로 들어가는 용지:', data(nameOf(larger))] : ['note', '이 축척으로는 가장 큰 용지에도 들어가지 않습니다.'],
          ...notes,
        );
      }
      const counts = summed(got.counts, host.over?.names);
      let pack: SetPlaced | null = null;
      if (bound) {
        const planned = picks.flatMap((p, i) => (p.job.symbols ? [{ i, on: drawn.includes(leaves[i]!) }] : []));
        const made = yield* bound.set.place(
          {
            laid: got,
            titles: drawn.map((l) => titleOf(picks[leaves.indexOf(l)]!.job.title, lengthUnit.name)),
            nos: drawn.map((l) => nos[leaves.indexOf(l)]!),
            tables,
            marks: !!ask.marks,
            walls: !!ask.walls,
            frames: !!ask.frames,
            decks: !!ask.decks,
            interiors: !!ask.interiors,
            stairs: !!ask.stairs,
            ways: !!ask.ways,
            ...(drawn.length ? { counts } : {}),
            ...(picks.some((p, i) => p.job.face && drawn.includes(leaves[i]!)) ? { sides: host.sides } : {}),
            missing: planned.filter((p) => !p.on).map((p) => names[p.i]!),
            ...(old ? { past: { rev: old.rev, only: only.checked } } : {}),
            ...more,
          },
          set,
          watch,
        );
        if ('tight' in made) return say(['form-error', made.tight ? '이 용지에 들어가지 않는 표가 있습니다.' : '이 용지에는 어느 축척으로도 들어가지 않습니다.'], ...(made.tight ? [['note', '들어가지 않는 표:', data(uiText(made.tight))] as [string, string, HTMLElement]] : []), ['note', '더 큰 용지를 고르세요.'], ...notes);
        if (!drawn.length && !made.tables.length && !made.past?.unseen.length) return say(['form-error', old && only.checked ? '앞 판과 달라진 도면과 표가 없습니다.' : '넣을 도면과 표가 없습니다.'], ...made.gone.map((t): [string, string] => ['note', t]), ...notes);
        pack = made;
        titled = made.more;
        drawn.forEach((l, k) => void (given[leaves.indexOf(l)] = made.nos.leaves[k]!));
      }
      if (!bound && old) changes = yield* differ(got.counts, got.paper);
      placed = got;
      packed = pack;
      save.disabled = false;
      desk?.show(pack, set, watch);
      const extra: string[] = !drawn.length ? [] : [
        ...(counts.brief ? [`방 ${fmtCount(counts.brief)}개는 자리가 좁아 번호나 이름만 적었습니다.`] : []),
        ...(counts.tight ? [tightText(counts.tight)] : []),
        ...(counts.split === undefined ? [] : [layersText(counts)]),
        ...(counts.hatched ? hatchedText(counts.hatched) : []),
        ...(counts.ceiling === undefined ? [] : ceilingText(counts.ceiling).map(([, text]) => text)),
        ...sizesText(counts, lengthUnit).map(([, text]) => text),
      ];
      if (set.coded && !book) extra.push('브라우저가 그리지 못한 글자는 유니코드 번호로 적었습니다.');
      const files = !drawn.length ? [] : [
        ...overText(counts, host.over?.far ?? [], !book).map(([, text]) => text),
        ...(host.over?.lone && chosen.some((c) => c.p.job.symbols) ? [`겹친 파일의 층 ${fmtCount(host.over.lone)}개는 처음 연 파일에 높이가 같은 층이 없어 층 평면에 나오지 않습니다.`] : []),
      ].map((t): [string, string] => ['note', t]);
      const label = data(`${nameOf(got)} · ${scaleText(got.scale, feet)}`);
      const size = data(got.size.map((v) => Math.round(v)).join(' × '));
      if (pack) {
        const [lead, sheets] = [pack.index.pages.length, pack.tables.reduce((n, t) => n + t.placed.pages.length, 0)];
        return say(
          ['chosen', drawn.length ? label : data(nameOf(got)), `모두 ${fmtCount(pack.total)}장입니다: 도면 목록 ${fmtCount(lead)}장, 도면 ${fmtCount(drawn.length)}장, 표 ${fmtCount(sheets)}장.`],
          ...(pack.past ? [['note', pack.past.clouds ? `앞 판과 달라진 ${fmtCount(pack.past.clouds)}곳에 구름을 둘렀습니다. 바뀐 곳의 목록 ${fmtCount(pack.past.sheet.pages.length)}장을 함께 넣습니다.` : '이 묶음의 도면과 표에는 앞 판과 달라진 곳이 없습니다.'] as [string, string]] : []),
          ...pack.twice.map(([no, own]): [string, string, HTMLElement] => ['form-error', '도면 번호가 겹칩니다:', data(`${no} (${own.join(', ')})`)]),
          ...(pack.lost.length ? [['note', LOST, data(pack.lost.map((l) => l.name).join(' · '))] as [string, string, HTMLElement]] : []),
          ...pack.gone.map((t): [string, string] => ['note', t]),
          ...(pack.turned.length ? [['note', '방향을 돌려 놓은 표:', data(pack.turned.join(' · '))] as [string, string, HTMLElement]] : []),
          ...pack.warn.map((t): [string, HTMLElement] => ['note', data(t)]),
          ...files,
          ...notes,
          ...extra.map((t): [string, string] => ['note', t]),
          ...pack.tables.flatMap((t) => [t.made.count, ...t.made.notes]).map((t): [string, string] => ['note', t]),
        );
      }
      say(drawn.length > 1 ? ['chosen', label, `모두 ${fmtCount(drawn.length)}장입니다. 축척은 모든 장이 같습니다.`] : ['chosen', label, '도면의 크기(종이 mm):', size], ...cloudy(), ...files, ...notes, ...extra.map((t): [string, string] => ['note', t]));
    };
    /** 놓지 못했으면 미리 볼 쪽도 없다 */
    const ended = (): void => void (packed || watch.stopped() || desk?.show(null));
    try {
      const run = drive(steps(), watch.stopped);
      if (run instanceof Promise) return run.then(ended).catch((e: unknown) => failed(watch, e));
      ended();
    } catch (e) {
      failed(watch, e);
    }
  };
  for (const el of [...boxes, ...kinds.map((k) => k.tick[0]), form, paper, way, scale, ...Object.values(ticks), only]) listen(el);
  no.addEventListener('click', () => (writing ? void update() : close()));
  save.addEventListener('click', () => {
    const [at, pack, flat, lone] = [placed, packed, loose, changes];
    const diff = pack?.past ?? lone;
    if (diff && form.value === 'csv') {
      const { items, unseen } = diff;
      Promise.all([import('./csv'), import('./changesheet')])
        .then(([csv, { changesCsv }]) => host.save(csv.csvBlob(csv.toCsv(changesCsv(items, unseen))), '', 'changes', items.length + unseen.length, choice()))
        .then((ok) => void (ok && close()))
        .catch((e: unknown) => say(['form-error', host.why(e)]));
      return;
    }
    if (flat) {
      const watch = begin('');
      Promise.resolve()
        .then(async () => host.save(form.value === 'xlsx' ? await host.xlsx!(flat.list) : host.dxf!(flat.list), '', flat.tail, flat.list.length, choice()))
        .then((ok) => (ok ? close() : void update()))
        .catch((e: unknown) => {
          if (watch.stopped()) return failed(watch, e);
          [loose, save.disabled] = [flat, false];
          say(['form-error', host.why(e)]);
        });
      return;
    }
    if (!at) return;
    const { set, leaves } = setOf();
    const book = !!pack && form.value === 'dxf';
    const watch = begin(book ? 'DXF로 적는 중입니다:' : 'PDF로 적는 중입니다:');
    const more = pack ? null : lone;
    const n = pack?.total ?? at.leaves.length + (more?.list?.pages.length ?? 0);
    if (n > 1) busy(true);
    const used = picks.filter((_, i) => at.leaves.includes(leaves[i]!));
    const tail = pack ? 'drawing-set' : used.length === 1 ? used[0]!.job.tail : used.every((p) => p.job.symbols) ? 'plans' : used.every((p) => p.job.face) ? 'elevations' : 'drawings';
    // 하나뿐이면 놓은 것을 알린 글을 그대로 둔다
    Promise.resolve()
      .then(() => drive(pack ? bound!.set[book ? 'dxf' : 'pdf'](pack, set, today(), watch) : set.pdf(at, host.name, n > 1 ? watch : { ...watch, tell: () => undefined }, more ? { ...more, info: { file: host.name, date: today(), unit: lengthUnit } } : undefined), watch.stopped))
      .then((blob) => (busy(false), host.save(blob, at.leaves.length ? `${nameOf(at)}, ${scaleText(at.scale, feet)}` : nameOf(at), tail, n, choice())))
      .then((ok) => (ok ? close() : void update()))
      .catch((e: unknown) => {
        if (watch.stopped()) return failed(watch, e);
        busy(false);
        save.disabled = false;
        [placed, packed] = [at, pack];
        say(['form-error', host.why(e)]);
      });
  });
  openDialog(dlg);
  void update();
}
