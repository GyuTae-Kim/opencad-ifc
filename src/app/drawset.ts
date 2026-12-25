/**
 * 도면 묶음(84차, 순수 — DOM 없음): 층 평면들 · 단면 · 창호표 · 방 마감표 · 벽 종류표 · 기둥 · 보 일람표(86차) · 바닥 · 지붕 · 천장 종류표(88차) · 방의 전개도(89차)를 PDF 한 파일이나 배치가 든 DXF 하나로(87차 — dxfset.ts). 창은 sheetdlg.ts(누를 때 나눠 받는다), 층 평면과 단면을 놓는 것은 sheetset.ts, 표는 저마다의 창이 쓰는 것(joinerydlg.ts · roomdlg.ts · walldlg.ts · framedlg.ts · deckdlg.ts)과 같다.
 *
 * - 번호가 맞는다: 문과 창과 벽과 기둥과 보와 바닥 · 지붕 · 천장을 한 번 세어(cutjobs.ts Counted) 평면과 표들이 나눠 쓴다. 겹친 파일도 창을 연 때의 것 하나다. 따로 저장하면 그 사이 켜고 끈 겹친 파일 때문에 번호가 달라질 수 있다
 * - 도면 번호. 결정(2026-12-25): 건축을 뜻하는 A와, 도면의 갈래 한 자리(0 목록 · 1 평면 · 2 입면 — 85차 · 3 단면 · 4 크게 그린 평면과 입면, 곧 방의 전개도 — 89차 · 6 표)와, 갈래 안의 차례 두 자리다. 갈래의 숫자는 미국 국가 CAD 표준의 시트 번호를 설명한 글(Archtoolbox — 읽음)에서 따랐다.
 *   평면의 차례는 고른 층이 아니라 파일의 모든 층에서 센 것이고, 표의 번호는 정해져 있다: 층을 빼거나 표가 여러 장이 되어도 같은 도면은 같은 번호라, 다시 보낸 묶음과 앞의 것을 번호로 견줄 수 있다. 차례가 비어도 된다(같은 글).
 *   여러 장인 표는 번호 하나를 나눠 쓰고 몇째 장인지 이름에 적는다(ISO 7200의 식별 번호와 시트 번호 — 검색 요지)
 * - 용지와 방향은 모든 쪽이 같고, 축척은 층 평면과 단면끼리 같다. 표는 그 용지에서 저마다의 「맞춤」이라 따로 저장한 것과 같다. 표가 그 방향에 들어가지 않으면 그 표만 돌려 놓고 말한다
 * - 첫 쪽은 도면 목록이고(indexsheet.ts) 줄마다 그 쪽으로 가는 링크가 있다. 책갈피는 도면마다 하나다
 * - 일의 양: 층 평면과 표를 저마다 만드는 일의 합. 표는 한 번 재어 고르기를 바꿔도 다시 쓰고, 용지와 방향마다 한 번 놓는다
 */
import type { ModelIndexData } from '../contracts';
import type { Counted, CutHost, SheetPick } from './cutjobs';
import { elevationsOf } from './elevation';
import type { DrawingCounts } from './dxf';
import { fmtCount } from './format';
import { IndexSheet, type IndexRow } from './indexsheet';
import { DxfBook, type SetPage } from './dxfset';
import { boardLeaf, boardMiddle, joineryMade, type Made, type Placed } from './joinerydlg';
import { JoineryBoard } from './joinerysheet';
import { PdfBook } from './pdf';
import type { PlanCut } from './plancut';
import { roomsMade } from './roomdlg';
import { roomsIn } from './roomjobs';
import { uiText } from './screen';
import { scaleText, Sheet, type Paper, type SheetInfo, type Steps } from './sheet';
import type { SetLaid, SheetSet, Watch } from './sheetset';
import { wallsMade } from './walldlg';
import { decksMade } from './deckdlg';
import { framesMade } from './framedlg';
import { interiorsMade } from './interiordlg';

type Which = 'interiors' | 'joinery' | 'rooms' | 'walls' | 'frames' | 'decks';
/** 넣을 수 있는 표들: 도면 번호와 이름(사전의 열쇠), 축척이 있는지, 처음에 꺼 둘지. 전개도(89차)는 표처럼 제 축척으로 여러 장에 나눠 담는다 */
export const TABLES: readonly { which: Which; no: string; name: string; scaled: boolean; off?: true }[] = [
  { which: 'interiors', no: 'A-401', name: '전개도', scaled: true, off: true },
  { which: 'joinery', no: 'A-601', name: '창호표', scaled: true },
  { which: 'rooms', no: 'A-602', name: '방 마감표', scaled: false },
  { which: 'walls', no: 'A-603', name: '벽 종류표', scaled: true },
  { which: 'frames', no: 'A-604', name: '기둥·보 일람표', scaled: true },
  { which: 'decks', no: 'A-605', name: '바닥·지붕·천장 종류표', scaled: true },
];
const INDEX = 'A-001';

/** 묶음에 넣은 표 하나 */
interface Bound {
  no: string;
  name: string;
  made: Made;
  placed: Placed;
  scaled: boolean;
}
/** 고른 것과, 표의 밖에서 아는 것 */
export interface SetAsk {
  /** 놓은 층 평면과 단면(고르지 않았으면 leaves가 비었다)과 그 이름(표제란의 것)들 */
  laid: SetLaid;
  titles: readonly string[];
  nos: readonly string[];
  tables: readonly Which[];
  /** 층 평면에 번호를 넣는지 */
  marks: boolean;
  walls: boolean;
  frames: boolean;
  decks: boolean;
  interiors?: boolean;
  /** 놓은 도면들에서 센 것 */
  counts?: DrawingCounts;
  /** 이 묶음에 평면이 없는 층들 */
  missing: readonly string[];
  /** 입면도의 이름을 어떻게 지었는지(입면도를 넣었을 때만 — 85차) */
  sides?: readonly string[];
}
/** 다 놓은 묶음 */
export interface SetPlaced {
  laid: SetLaid;
  tables: readonly Bound[];
  index: IndexSheet;
  /** 모든 쪽의 수 */
  total: number;
  /** 만들 것이 없는 표들의 까닭과, 다른 방향으로 놓은 표들의 이름 */
  gone: readonly string[];
  turned: readonly string[];
  /** 저장하기 전에 말할 것들(목록에도 적는다) */
  warn: readonly string[];
}

/** 층 평면과 단면 사이에 입면도 넷을 끼운 것(85차)과, 입면도의 이름을 어떻게 지었는지 */
export function withSides(picks: readonly SheetPick[], ...of: Parameters<typeof elevationsOf>): [picks: SheetPick[], notes: string[]] {
  const { picks: sides, notes } = elevationsOf(...of);
  return [[...picks.filter((p) => p.job.symbols), ...sides, ...picks.filter((p) => !p.job.symbols)], notes];
}
/** 쪽이 될 도면의 번호: 평면은 파일의 모든 층에서의 차례, 입면도는 앞 · 오른쪽 · 뒤 · 왼쪽의 차례(elevation.ts) */
export function numbersOf(picks: readonly Pick<SheetPick, 'job'>[]): string[] {
  const at = { 1: 0, 2: 0, 3: 0 };
  return picks.map(({ job }) => ((kind: 1 | 2 | 3) => `A-${kind}${String(++at[kind]).padStart(2, '0')}`)(job.symbols ? 1 : job.face ? 2 : 3));
}

export class DrawSet {
  private readonly made = new Map<Which, Made | { why: string }>();
  private readonly laid = new Map<string, Placed | null>();
  constructor(
    private readonly host: CutHost,
    private readonly counted: Counted,
    private readonly file: string,
    private readonly unit: ModelIndexData['lengthUnit'],
  ) {}

  private async make(which: Which, stopped: () => boolean): Promise<Made | { why: string } | null> {
    const { host, unit, counted } = this;
    const known = this.made.get(which);
    if (known) return known;
    const made =
      which === 'joinery' ? joineryMade(await counted.joinery(stopped), unit, host.over) : which === 'walls' ? wallsMade(await counted.walls(stopped), unit, host.over) : which === 'frames' ? framesMade(await counted.frames(stopped), unit, host.over) : which === 'decks' ? decksMade(await counted.decks(stopped), unit, host.over) : which === 'interiors' ? interiorsMade(await counted.interiors(stopped), unit, host.over) : roomsMade(await roomsIn(host, stopped, (_, s) => counted.joinery(s)), unit, host.over);
    // 그만둔 것은 기억하지 않는다
    if (stopped()) return null;
    if (!('why' in made)) this.made.set(which, made);
    return made;
  }

  /** 표를 재어 놓고 목록까지 짓는다. 표가 용지에 들어가지 않으면 그 이름을, 목록이 들어가지 않으면 빈 이름을 준다 */
  *place(ask: SetAsk, set: SheetSet, watch: Watch): Steps<SetPlaced | { tight: string }> {
    const { paper } = ask.laid;
    const picked = TABLES.filter((t) => ask.tables.includes(t.which));
    const tables: Bound[] = [];
    const [gone, turned]: [string[], string[]] = [[], []];
    for (const [i, { which, no, name, scaled }] of picked.entries()) {
      watch.tell({ name: uiText(name) }, ask.laid.leaves.length + i, ask.laid.leaves.length + picked.length);
      const got: { made: Made | { why: string } | null } = { made: null };
      yield this.make(which, watch.stopped).then((m) => void (got.made = m));
      if (!got.made) continue;
      if ('why' in got.made) {
        gone.push(got.made.why);
        continue;
      }
      const wide = paper.w > paper.h;
      let placed: Placed | null = null;
      for (const way of wide ? (['wide', 'tall'] as const) : (['tall', 'wide'] as const)) {
        const key = `${which} ${paper.name} ${way}`;
        if (!this.laid.has(key)) this.laid.set(key, yield* got.made.place(set.type, { paper: paper.name, way, scale: 0 }));
        placed = this.laid.get(key)!;
        if (placed) break;
      }
      if (!placed) return { tight: name };
      if (placed.paper.w > placed.paper.h !== wide) turned.push(uiText(name));
      tables.push({ no, name, made: got.made, placed, scaled });
      yield;
    }
    const feet = Sheet.feet(this.unit.toMetre);
    const rows: IndexRow[] = [
      ...ask.titles.map((name, i) => ({ no: ask.nos[i]!, name, scale: scaleText(ask.laid.scale, feet), pages: 1 })),
      ...tables.map(({ no, name, placed, scaled }) => ({ no, name: uiText(name), scale: scaled ? scaleText(placed.scale, feet) : '-', pages: placed.pages.length })),
    ];
    const { all, warn } = this.notes(ask, tables);
    const index = IndexSheet.of(set.type, paper, rows, all);
    if (!index) return { tight: '' };
    return { laid: ask.laid, tables, index, total: index.pages.length + rows.reduce((n, r) => n + r.pages, 0), gone, turned, warn };
  }

  /** 목록 밑에 적을 것: 평면의 번호가 어느 표의 것인지와, 평면에 없는 것. warn은 저장하기 전에 창에서도 말할 것 */
  private notes({ marks, walls, frames, decks, interiors, counts, missing, laid, sides = [] }: SetAsk, tables: readonly Bound[]): { all: string[]; warn: string[] } {
    const n = fmtCount;
    const [doors, rooms, types, members, floors, faces_] = (['창호표', '방 마감표', '벽 종류표', '기둥·보 일람표', '바닥·지붕·천장 종류표', '전개도'] as const).map((name) => tables.find((t) => t.name === name));
    const plans = laid.leaves.some((l) => l.stack !== undefined);
    const all: string[] = [];
    const warn: string[] = [];
    /** 평면의 번호 한 갈래: 표가 있을 때와 없을 때의 말, 평면에서 센 것 */
    const say = (on: boolean, table: Bound | undefined, c: DrawingCounts['marks'], with_: string, without: string): void => {
      if (!on || !c || !(c.said || c.tight || c.unseen)) return;
      all.push(uiText(table ? with_ : without));
      if (table && (c.tight || c.unseen)) all.push(uiText(`평면에 번호가 없는 것: 자리가 좁은 데 ${n(c.tight)}곳, 절단 높이(층 바닥 + 1.2 m)에서 보이지 않는 것 ${n(c.unseen)}개. 표에는 모두 있습니다.`));
    };
    say(plans && marks, doors, counts?.marks, `평면의 여섯모 번호는 문과 창의 종류이고, 창호표(${doors?.no})에 같은 번호로 적었습니다.`, '평면의 여섯모 번호는 문과 창의 종류입니다. 창호표는 이 묶음에 없습니다.');
    // 입면도의 번호(85차)
    const faces = marks ? counts?.facade?.marks : undefined;
    if (faces && (faces.said || faces.tight)) {
      all.push(uiText(doors ? `입면도의 여섯모 번호도 창호표(${doors.no})의 것입니다.` : '입면도의 여섯모 번호는 문과 창의 종류입니다.'));
      if (doors && (faces.tight || faces.unseen)) all.push(uiText(`입면도에 번호가 없는 것: 자리가 좁은 데 ${n(faces.tight)}곳, 비스듬히 보이거나 반 넘게 가려진 것 ${n(faces.unseen)}곳. 표에는 모두 있습니다.`));
    }
    all.push(...sides.map(uiText));
    say(plans && walls, types, counts?.types, `평면의 네모 번호는 벽의 종류이고, 벽 종류표(${types?.no})에 같은 번호로 적었습니다. 이어진 같은 종류의 벽에는 하나만 붙입니다.`, '평면의 네모 번호는 벽의 종류입니다. 벽 종류표는 이 묶음에 없습니다.');
    say(plans && frames, members, counts?.frames, `평면의 양 끝이 둥근 번호는 기둥과 보의 종류이고, 기둥·보 일람표(${members?.no})에 같은 번호로 적었습니다.`, '평면의 양 끝이 둥근 번호는 기둥과 보의 종류입니다. 기둥·보 일람표는 이 묶음에 없습니다.');
    say(plans && decks, floors, counts?.decks, `평면의 기울어진 네모 번호는 그 자리의 바닥과 지붕과 천장의 종류이고, 바닥·지붕·천장 종류표(${floors?.no})에 같은 번호로 적었습니다.`, '평면의 기울어진 네모 번호는 그 자리의 바닥과 지붕과 천장의 종류입니다. 바닥·지붕·천장 종류표는 이 묶음에 없습니다.');
    say(plans && !!interiors, faces_, counts?.interiors, `평면의 방 안에 있는 물방울 표시는 그 방의 전개도(${faces_?.no})의 글자이고, 뾰족한 쪽이 그 그림이 보는 벽입니다.`, '평면의 방 안에 있는 물방울 표시는 그 방의 전개도의 글자입니다. 전개도는 이 묶음에 없습니다.');
    if (faces_ && doors) all.push(uiText(`전개도의 여섯모 번호도 창호표(${doors.no})의 것입니다.`));
    if (rooms && plans) all.push(uiText(`평면의 방 번호와 이름은 방 마감표(${rooms.no})와 같습니다.`));
    if (rooms && doors) all.push(uiText(`방 마감표의 문과 창 번호는 창호표(${doors.no})와 같습니다.`));
    const bare = plans ? [...(doors && !marks ? [doors] : []), ...(types && !walls ? [types] : []), ...(members && !frames ? [members] : []), ...(floors && !decks ? [floors] : [])] : [];
    if (bare.length) warn.push(`${uiText('번호를 평면에 적지 않은 표:')} ${bare.map((t) => `${uiText(t.name)}(${t.no})`).join(' · ')}`);
    if (tables.length && missing.length) warn.push(`${uiText('표는 파일의 모든 층을 셉니다. 이 묶음에 평면이 없는 층:')} ${missing.join(' · ')}`);
    const { names = [] } = this.host.over ?? {};
    return { all: [...all, ...warn, ...(names.length ? [`${uiText('함께 그리고 센 겹친 파일:')} ${names.join(' · ')}`] : [])], warn };
  }

  /** 목록, 층 평면과 단면, 표의 차례로 쪽마다 하나씩 만들어 put에 준다 */
  private *each({ laid, tables, index, total }: SetPlaced, set: SheetSet, date: string, watch: Watch, put: (page: SetPage) => void): Steps<void> {
    const { file, unit } = this;
    const lead = index.pages.length;
    const all = laid.leaves.length + tables.length;
    /** 도면마다 첫 쪽의 차례 */
    const starts = laid.leaves.map((_, i) => lead + i);
    let next = lead + starts.length;
    for (const { placed } of tables) {
      starts.push(next);
      next += placed.pages.length;
    }
    const info = (title: string, no: string): SheetInfo => ({ file, title, no, date, unit });
    const empty: PlanCut = { z: 0, axis: 1, at: 0, elements: [], bounds: [0, 0, 0, 0], signs: [] };
    /** 여러 장이면 몇째 장인지 */
    const part = (i: number, n: number): string => (n > 1 ? ` (${i + 1}/${n})` : '');
    for (let i = 0; i < lead; i++) {
      const title = uiText('도면 목록');
      const sheet = new Sheet(JoineryBoard.drawing(empty, unit.toMetre), { ...info(`${title}${part(i, lead)}`, INDEX), table: true }, set.type, empty);
      put({ sheet, at: { paper: laid.paper, scale: 100, plan: empty }, among: { tones: [], rows: 0, middle: [0, 0], leaf: [i + 1, total] }, name: `${INDEX} ${title}`, part: i, list: (page) => index.draw(page, i, (row) => starts[row]!) });
      yield;
    }
    if (laid.leaves.length) yield* set.walk(laid, { ...watch, tell: (l, i) => watch.tell(l, i, all) }, { before: lead, total }, (sheet, at, among, l) => put({ sheet, at, among, name: `${l.no} ${l.name}`, part: 0 }));
    for (const [k, { no, name, placed, scaled }] of tables.entries()) {
      const title = uiText(name);
      watch.tell({ name: title }, laid.leaves.length + k, all);
      const n = placed.pages.length;
      for (let i = 0; i < n; i++) {
        put({ ...boardLeaf(placed, i, set.type, { ...info(`${title}${part(i, n)}`, no), ...(scaled ? {} : { table: true }) }, [starts[laid.leaves.length + k]! + i + 1, total]), name: `${no} ${title}`, part: i });
        yield;
      }
    }
  }
  *pdf(pack: SetPlaced, set: SheetSet, date: string, watch: Watch): Steps<Blob> {
    const book = new PdfBook();
    yield* this.each(pack, set, date, watch, ({ sheet, at, among, name, part, list }) => {
      const page = sheet.page(at, among);
      book.add(page, part ? '' : name, list?.(page));
    });
    return book.file(`${this.file} - ${uiText('도면 묶음')}`, set.type.fonts);
  }
  /** 같은 쪽들을 DXF 하나로(87차): 쪽마다 배치 하나와, 모형 공간에 실제 크기로 떨어뜨려 놓은 도면들 */
  *dxf(pack: SetPlaced, set: SheetSet, date: string, watch: Watch): Steps<Blob> {
    const { laid, tables } = pack;
    const { toMetre } = this.unit;
    const book = new DxfBook(toMetre, set.mats(laid.leaves), laid.scale, [
      ...laid.leaves.map((l) => ({ row: l.stack === undefined ? 1 : 0, middle: laid.middles.get(l.stack ?? l)!, paper: laid.paper, scale: laid.scale })),
      ...tables.flatMap(({ placed }) => placed.pages.map(() => ({ row: 2, middle: boardMiddle(placed, toMetre), paper: placed.paper, scale: placed.scale }))),
    ]);
    yield* this.each(pack, set, date, watch, (page) => book.add(page));
    return book.file();
  }
  /** 용지에 놓을 층 평면과 단면이 없을 때의 빈 것 */
  static bare(paper: Paper): SetLaid {
    return { paper, scale: 100, size: [0, 0], leaves: [], sized: { sized: false }, counts: [], middles: new Map() };
  }
}
