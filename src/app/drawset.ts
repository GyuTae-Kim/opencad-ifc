/**
 * 도면 묶음(84차, 순수 — DOM 없음): 층 평면들 · 단면 · 창호표 · 방 마감표 · 벽 종류표 · 기둥 · 보 일람표(86차) · 바닥 · 지붕 · 천장 종류표(88차) · 방의 전개도(89차) · 넓이의 표(91차) · 물량 내역서(93차) · 설비 물량표(94차) · 나가는 길(96차) · 설계 점검표(97차) · 공정표(103차) · 현장 점검표와 열관류율 표(104차)를 PDF 한 파일이나 배치가 든 DXF 하나로(87차 — dxfset.ts). 창은 sheetdlg.ts(누를 때 나눠 받는다), 층 평면과 단면을 놓는 것은 sheetset.ts, 표는 저마다의 창이 쓰는 것(joinerydlg.ts · roomdlg.ts · walldlg.ts · framedlg.ts · deckdlg.ts · areadlg.ts · billdlg.ts)과 같다.
 *
 * - 번호가 맞는다: 문과 창과 벽과 기둥과 보와 바닥 · 지붕 · 천장을 한 번 세어(cutjobs.ts Counted) 평면과 표들이 나눠 쓴다. 겹친 파일도 창을 연 때의 것 하나다. 따로 저장하면 그 사이 켜고 끈 겹친 파일 때문에 번호가 달라질 수 있다
 * - 도면 번호. 결정(2026-12-25): 건축을 뜻하는 A와, 도면의 갈래 한 자리(0 목록 · 1 평면 · 2 입면 — 85차 · 3 단면 · 4 크게 그린 평면과 입면, 곧 방의 전개도 — 89차 · 6 표)와, 갈래 안의 차례 두 자리다. 갈래의 숫자는 미국 국가 CAD 표준의 시트 번호를 설명한 글(Archtoolbox — 읽음)에서 따랐다.
 *   평면의 차례는 고른 층이 아니라 파일의 모든 층에서 센 것이고, 표의 번호는 정해져 있다: 층을 빼거나 표가 여러 장이 되어도 같은 도면은 같은 번호라, 다시 보낸 묶음과 앞의 것을 번호로 견줄 수 있다. 차례가 비어도 된다(같은 글).
 *   여러 장인 표는 번호 하나를 나눠 쓰고 몇째 장인지 이름에 적는다(ISO 7200의 식별 번호와 시트 번호 — 검색 요지)
 * - 차례 · 뺀 쪽 · 번호(95차): 처음에는 위의 차례와 번호이고, 사용자가 옮긴 차례(seq)와 뺀 쪽(drop — 용지가 달라져도 알아보게 쪽에 적힌 글의 지문으로)과 바꾼 번호(number)가 있으면 그것이다. 고치는 창은 setdesk.ts, 번호의 규칙은 titleblock.ts,
 *   이름 붙여 저장하는 틀은 setform.ts · setfit.ts. 도면 목록과 바뀐 곳의 목록은 늘 맨 앞이다
 * - 용지와 방향은 모든 쪽이 같고, 축척은 층 평면과 단면끼리 같다. 표는 그 용지에서 저마다의 「맞춤」이라 따로 저장한 것과 같다. 표가 그 방향에 들어가지 않으면 그 표만 돌려 놓고 말한다
 * - 첫 쪽은 도면 목록이고(indexsheet.ts) 줄마다 그 쪽으로 가는 링크가 있다. 책갈피는 도면마다 하나다
 * - 일의 양: 층 평면과 표를 저마다 만드는 일의 합. 표는 한 번 재어 고르기를 바꿔도 다시 쓰고, 용지와 방향마다 한 번 놓는다
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import type { BoardMade } from './boarddlg';
import type { Counted, CutHost, SheetPick } from './cutjobs';
import { elevationsOf } from './elevation';
import type { DrawingCounts } from './dxf';
import { fmtCount } from './format';
import { IndexSheet, type IndexRow } from './indexsheet';
import { DxfBook, type SetPage } from './dxfset';
import { boardLeaf, boardMiddle, joineryMade, matsOf, type Made, type Placed } from './joinerydlg';
import { PdfBook } from './pdf';
import type { PlanCut } from './plancut';
import { roomsMade } from './roomdlg';
import { roomsIn } from './roomjobs';
import { stairsMade } from './stairdlg';
import { uiText } from './screen';
import { scaleText, Sheet, type Paper, type SheetInfo, type Steps, type TitleMore } from './sheet';
import type { SetLaid, SheetSet, Watch } from './sheetset';
import { wallsMade } from './walldlg';
import { areasBound } from './areadlg';
import { billMade } from './billdlg';
import { decksMade } from './deckdlg';
import { servicesMade } from './servicedlg';
import { walksBound } from './walkdlg';
import { checksBound } from './checkdlg';
import type { CheckSet } from './checkbook';
import type { HoleSet } from './holebook';
import type { WalkSet } from './walkbook';
import { blankLeaf, type ChangeItem, type ChangeSheet } from './changesheet';
import { keptIn, type GroupRoom } from './areagroups';
import { framesMade } from './framedlg';
import { holesBound } from './holedlg';
import type { MoldSet } from './moldbook';
import { moldsMade } from './molddlg';
import { planBound } from './plandlg';
import { inspectBound } from './inspectdlg';
import { firesBound } from './firedlg';
import type { FireSet } from './firebook';
import { thermBound } from './thermdlg';
import type { ThermSet } from './thermbook';
import type { CeilingSet } from './ceilingbook';
import { ceilingsBound } from './ceilingdlg';
import { tileRooms } from './ceilingjobs';
import type { CourseSet } from './coursebook';
import { coursesBound } from './coursedlg';
import { assetsBound } from './assetdlg';
import { sunBound } from './sundlg';
import type { DewSet } from './dewbook';
import { dewBound } from './dewdlg';
import type { FallSet } from './fallbook';
import { fallBound } from './falldlg';
import type { RoomDewSet } from './roomdewbook';
import { roomDewBound } from './roomdewdlg';
import type { DrainSet } from './drainbook';
import type { SpaceSet } from './spacebook';
import { spaceBound } from './spacedlg';
import type { ReachSet } from './reachbook';
import { reachBound } from './reachdlg';
import type { MoveSet } from './movebook';
import { moveBound } from './movedlg';
import type { FlowSet } from './flowbook';
import type { LightSet } from './lightbook';
import { flowBound } from './flowdlg';
import { lightBound } from './lightdlg';
import type { HangSet } from './hangbook';
import { hangBound } from './hangdlg';
import type { LiftSet } from './liftbook';
import { liftBound } from './liftdlg';
import type { PourSet } from './pourbook';
import { pourBound } from './pourdlg';
import type { ScafSet } from './scafbook';
import { scafBound } from './scafdlg';
import type { DigSet } from './digbook';
import { digBound } from './digdlg';
import type { DriveSet } from './drivebook';
import { driveBound } from './drivedlg';
import type { BaySet } from './baybook';
import { bayBound } from './baydlg';
import type { SoundSet } from './soundbook';
import { drainBound } from './draindlg';
import { soundBound } from './sounddlg';
import type { WheelSet } from './wheelbook';
import { wheelBound } from './wheeldlg';
import type { RainSet } from './rainbook';
import { rainBound } from './raindlg';
import { progressBound } from './progdlg';
import type { LossSet } from './lossbook';
import { lossBound } from './lossdlg';
import { roomValues } from './lossjobs';
import { roughNote, telling } from './mend';
import { moldName } from './moldname';
import { soilName } from './soilname';
import { interiorsMade } from './interiordlg';
import { entryKey } from './bill';
import type { PriceBook } from './billprices';
import type { Limits } from './stairlimits';
import type { Compared, Which } from './revise';
import type { Revision } from './revision';

/** 넣을 수 있는 표들: 도면 번호와 이름(사전의 열쇠), 축척이 있는지, 처음에 꺼 둘지. 전개도(89차)는 표처럼 제 축척으로 여러 장에 나눠 담는다 */
export const TABLES: readonly { which: Which; no: string; name: string; scaled: boolean; off?: true }[] = [
  { which: 'interiors', no: 'A-401', name: '전개도', scaled: true, off: true },
  { which: 'holes', no: 'A-402', name: '구멍 도면', scaled: true, off: true },
  { which: 'stairs', no: 'A-501', name: '계단 상세도', scaled: true, off: true },
  { which: 'joinery', no: 'A-601', name: '창호표', scaled: true },
  { which: 'rooms', no: 'A-602', name: '방 마감표', scaled: false },
  { which: 'walls', no: 'A-603', name: '벽 종류표', scaled: true },
  { which: 'frames', no: 'A-604', name: '기둥·보 일람표', scaled: true },
  { which: 'decks', no: 'A-605', name: '바닥·지붕·천장 종류표', scaled: true },
  { which: 'areas', no: 'A-606', name: '넓이 표', scaled: true, off: true },
  { which: 'bill', no: 'A-607', name: '물량 내역서', scaled: false, off: true },
  { which: 'services', no: 'A-608', name: '설비 물량표', scaled: false, off: true },
  { which: 'walks', no: 'A-609', name: '나가는 길', scaled: true, off: true },
  { which: 'checks', no: 'A-610', name: '설계 점검표', scaled: false, off: true },
  { which: 'molds', no: 'A-611', name: '거푸집 넓이표', scaled: false, off: true },
  { which: 'plan', no: 'A-612', name: '공정표', scaled: false, off: true },
  { which: 'inspect', no: 'A-613', name: '현장 점검표', scaled: false, off: true },
  { which: 'therm', no: 'A-614', name: '열관류율 표', scaled: false, off: true },
  { which: 'fires', no: 'A-615', name: '방화구획도', scaled: true, off: true },
  { which: 'losses', no: 'A-616', name: '열손실 표', scaled: true, off: true },
  { which: 'ceilings', no: 'A-617', name: '천장도', scaled: true, off: true },
  { which: 'courses', no: 'A-618', name: '벽 나눔도', scaled: true, off: true },
  { which: 'progress', no: 'A-619', name: '기성 내역서', scaled: false, off: true },
  { which: 'assets', no: 'A-620', name: '준공 인수인계 장부', scaled: false, off: true },
  { which: 'sun', no: 'A-621', name: '해와 그늘', scaled: true, off: true },
  { which: 'dews', no: 'A-622', name: '결로 보기', scaled: true, off: true },
  { which: 'rains', no: 'A-623', name: '물매와 고이는 자리', scaled: true, off: true },
  { which: 'falls', no: 'A-624', name: '떨어질 수 있는 가장자리', scaled: true, off: true },
  { which: 'wheels', no: 'A-625', name: '바퀴로 갈 수 있는 길', scaled: true, off: true },
  { which: 'roomdews', no: 'A-626', name: '방마다의 결로', scaled: true, off: true },
  { which: 'sounds', no: 'A-627', name: '방과 방 사이의 소리', scaled: true, off: true },
  { which: 'drains', no: 'A-628', name: '배수관의 물매', scaled: true, off: true },
  { which: 'spaces', no: 'A-629', name: '비워 둘 자리', scaled: true, off: true },
  { which: 'reaches', no: 'A-630', name: '닿는 범위', scaled: true, off: true },
  { which: 'moves', no: 'A-631', name: '설비를 꺼내 갈 길', scaled: true, off: true },
  { which: 'flows', no: 'A-632', name: '덕트의 바람 빠르기와 압력', scaled: true, off: true },
  { which: 'lights', no: 'A-633', name: '방마다 창의 넓이', scaled: true, off: true },
  { which: 'hangs', no: 'A-634', name: '덕트·배관 행거', scaled: true, off: true },
  { which: 'lifts', no: 'A-635', name: '양중 검토', scaled: true, off: true },
  { which: 'pours', no: 'A-636', name: '콘크리트를 치는 구획', scaled: true, off: true },
  { which: 'scaffolds', no: 'A-637', name: '비계의 물량과 자리', scaled: true, off: true },
  { which: 'digs', no: 'A-638', name: '터파기와 되메우기', scaled: true, off: true },
  { which: 'drives', no: 'A-639', name: '차가 들어가 도는 길', scaled: true, off: true },
  { which: 'bays', no: 'A-640', name: '주차 칸마다 댈 수 있는지', scaled: true, off: true },
];
const INDEX = 'A-001';
/** 바뀐 곳의 목록(90차) */
const CHANGES = 'A-002';

/** 묶음에 넣은 표 하나. parts는 넣은 쪽이 몇째였는지, of는 모두 몇 쪽이었는지, cut은 뺀 쪽에만 있는 칸들(95차) */
interface Bound {
  which: Which;
  parts: readonly number[];
  of: number;
  cut: ReadonlySet<string>;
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
  stairs?: boolean;
  ways?: boolean;
  /** 놓은 도면들에서 센 것 */
  counts?: DrawingCounts;
  /** 이 묶음에 평면이 없는 층들 */
  missing: readonly string[];
  /** 입면도의 이름을 어떻게 지었는지(입면도를 넣었을 때만 — 85차) */
  sides?: readonly string[];
  /** 견준 앞 판(90차)과, 달라진 표만 넣을지. 놓은 도면은 앞 판과 견준 것이다 */
  past?: { rev: Revision; only: boolean };
  /** 도면마다의 열쇠와, 사용자가 옮긴 차례(열쇠들 — 표의 열쇠는 which), 표마다 뺀 쪽의 지문들(95차) */
  keys?: readonly string[];
  seq?: readonly string[];
  drop?: ReadonlyMap<Which, ReadonlySet<string>>;
  /** 쪽의 차례대로 준 도면들(목록까지)의 번호 */
  number?: (list: readonly { key: string; no: string }[]) => string[];
  /** 표제란에 더 적을 것 */
  more?: TitleMore;
}
/** 틀에 든 값(95차): 이 묶음에만 쓴다. 없으면 이 브라우저에 기억해 둔 것이다 */
export interface SetValues {
  prices?: PriceBook;
  limits?: Limits;
  /** 나가는 길에 넣은 값(96차) */
  walk?: WalkSet;
  /** 설계 점검의 한계들(97차) */
  checks?: CheckSet;
  /** 구멍 도면의 여유와 묶는 거리와 한계(100차) */
  holes?: HoleSet;
  molds?: MoldSet;
  /** 열관류율 표에 넣은 값(104차) */
  therm?: ThermSet;
  /** 결로 보기에 넣은 값(113차) */
  dew?: DewSet;
  /** 물매와 고이는 자리에 넣은 값(114차) */
  rain?: RainSet;
  fall?: FallSet;
  wheel?: WheelSet;
  /** 방마다의 결로에 넣은 값(117차) */
  roomDew?: RoomDewSet;
  /** 방과 방 사이의 소리에 넣은 값(118차) */
  sound?: SoundSet;
  drain?: DrainSet;
  space?: SpaceSet;
  reach?: ReachSet;
  move?: MoveSet;
  flow?: FlowSet;
  light?: LightSet;
  hang?: HangSet;
  lift?: LiftSet;
  pour?: PourSet;
  scaffold?: ScafSet;
  dig?: DigSet;
  drive?: DriveSet;
  bay?: BaySet;
  /** 방화구획도에 넣은 값(106차) */
  fire?: FireSet;
  /** 방의 [층 · 번호 · 이름]과 묶음 */
  groups?: readonly (readonly [spot: string, group: string])[];
  /** 열손실 표에 넣은 값과, 방에 붙인 온도와 환기 횟수(107차) */
  loss?: LossSet;
  temps?: readonly (readonly [spot: string, group: string])[];
  airs?: readonly (readonly [spot: string, group: string])[];
  /** 천장판의 크기와 놓는 법(108차) */
  ceiling?: CeilingSet;
  tiles?: readonly (readonly [spot: string, group: string])[];
  /** 벽 나눔도에 넣은 값(109차) */
  courses?: CourseSet;
  /** 방화구획도의 방에 붙인 구획의 이름(107차) */
  compartments?: readonly (readonly [spot: string, group: string])[];
}
/** 틀에 든 값 가운데 이 파일에서 쓰지 못한 것(95차) */
export interface Unused {
  /** 이 파일에 없는 재료나 품목의 이름들 */
  prices: string[];
  /** 묶음을 붙인 방 가운데 이 파일에 없는 것과, 꼭 같은 방이 둘이라 정하지 못한 것 */
  rooms: string[];
  twice: string[];
}
/** 목록의 열쇠(번호를 바꿀 때) */
export const LISTS = { index: '#index', changes: '#changes' } as const;
/** 쪽에 적힌 글의 지문(95차): 그림의 자리가 조금 달라도 같은 글이면 같은 쪽이다 */
export function printOf({ signs, cells }: PlanCut): string {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (const c of JSON.stringify([signs?.flatMap((s) => s.texts.map((t) => t.text)), cells?.map((x) => x.key)])) {
    const n = c.codePointAt(0)!;
    a = Math.imul(a ^ n, 2654435761);
    b = Math.imul(b ^ n, 1597334677);
  }
  return (((a ^ (a >>> 15)) >>> 0).toString(36) + ((b ^ (b >>> 13)) >>> 0).toString(36));
}
/** 옮긴 차례(seq)대로의 자리들. seq에 없는 것은 처음의 차례에서 바로 앞이던 것의 뒤에 놓는다 */
export function orderOf(keys: readonly string[], seq: readonly string[] = []): number[] {
  const out = seq.flatMap((k) => ((i) => (i < 0 ? [] : [i]))(keys.indexOf(k)));
  const known = new Set(out);
  if (!out.length) return keys.map((_, i) => i);
  keys.forEach((_, i) => {
    if (!known.has(i)) out.splice(i ? out.indexOf(i - 1) + 1 : 0, 0, i);
  });
  return out;
}
/** 다 놓은 묶음 */
export interface SetPlaced {
  laid: SetLaid;
  tables: readonly Bound[];
  index: IndexSheet;
  /** 모든 쪽의 수 */
  total: number;
  /** 도면과 표의 차례(도면의 차례, 이어서 표의 차례)와 저마다의 첫 쪽(0부터), 번호들(95차) */
  order: readonly number[];
  starts: readonly number[];
  /** 도면들, 이어서 표들의 열쇠 */
  keys: readonly string[];
  nos: { index: string; changes: string; leaves: readonly string[] };
  /** 같은 번호를 쓰는 것들: 번호와 이름들 */
  twice: readonly (readonly [no: string, names: readonly string[]])[];
  /** 뺀 쪽을 찾지 못한 표들(다시 넣었다) */
  lost: readonly { name: string; count: number }[];
  more?: TitleMore;
  /** 만들 것이 없는 표들의 까닭과, 다른 방향으로 놓은 표들의 이름 */
  gone: readonly string[];
  turned: readonly string[];
  /** 저장하기 전에 말할 것들(목록에도 적는다) */
  warn: readonly string[];
  /** 앞 판과 견준 것(90차): 목록의 쪽들과 줄들, 도면마다 구름의 첫 번호, 구름의 수 */
  past?: { sheet: ChangeSheet; items: readonly ChangeItem[]; unseen: readonly ChangeItem[]; firsts: readonly number[]; clouds: number };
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
  /** 앞 판과 견준 표들(90차) */
  private readonly compared = new Map<string, Compared | null>();
  private last?: Revision;
  values: SetValues = {};
  /** 틀의 값 가운데 쓰지 못한 것. 그 표를 만든 뒤에 안다 */
  private readonly unused = new Map<Which, Unused>();
  constructor(
    private readonly host: CutHost,
    private readonly counted: Counted,
    private readonly file: string,
    private readonly unit: ModelIndexData['lengthUnit'],
  ) {}

  /** 틀의 값을 쓰거나({}면) 그만 쓴다. 값이 드는 표만 다시 만든다 */
  use(values: SetValues): void {
    if (!Object.keys(values).length && !Object.keys(this.values).length) return;
    this.values = values;
    this.unused.clear();
    this.counted.walkSet = values.walk;
    this.counted.checkSet = values.checks;
    this.counted.holeSet = values.holes;
    this.counted.moldSet = values.molds;
    this.counted.thermSet = values.therm;
    this.counted.dewSet = values.dew;
    this.counted.rainSet = values.rain;
    this.counted.fallSet = values.fall;
    this.counted.wheelSet = values.wheel;
    this.counted.roomDewSet = values.roomDew;
    this.counted.soundSet = values.sound;
    this.counted.drainSet = values.drain;
    this.counted.spaceSet = values.space;
    this.counted.reachSet = values.reach;
    this.counted.moveSet = values.move;
    this.counted.flowSet = values.flow;
    this.counted.lightSet = values.light;
    this.counted.hangSet = values.hang;
    this.counted.liftSet = values.lift;
    this.counted.pourSet = values.pour;
    this.counted.scafSet = values.scaffold;
    this.counted.digSet = values.dig;
    this.counted.driveSet = values.drive;
    this.counted.baySet = values.bay;
    this.counted.fireSet = values.fire;
    this.counted.fireNames = values.compartments;
    this.counted.lossSet = values.loss;
    this.counted.ceilingSet = values.ceiling;
    this.counted.ceilingRooms = values.tiles;
    this.counted.courseSet = values.courses;
    this.counted.lossRooms = values.temps || values.airs ? { temps: values.temps ?? [], changes: values.airs ?? [] } : undefined;
    this.counted.prices = values.prices;
    this.compared.clear();
    for (const which of ['bill', 'services', 'stairs', 'areas', 'walks', 'checks', 'holes', 'molds', 'plan', 'therm', 'fires', 'losses', 'ceilings', 'courses', 'progress', 'assets', 'sun', 'dews', 'rains', 'falls', 'wheels', 'roomdews', 'sounds', 'drains', 'spaces', 'reaches', 'moves', 'flows', 'lights', 'hangs', 'lifts', 'pours', 'scaffolds', 'digs', 'drives', 'bays'] as const) {
      this.made.delete(which);
      for (const key of [...this.laid.keys()]) if (key.startsWith(`${which} `)) this.laid.delete(key);
    }
  }
  /** 넣은 표들에서 쓰지 못한 틀의 값들. 단가는 그 갈래의 표가 있을 때만 안다 */
  missed(tables: readonly Which[]): Unused {
    const all = tables.flatMap((w) => this.unused.get(w) ?? []);
    return { prices: all.flatMap((u) => u.prices), rooms: all.flatMap((u) => u.rooms), twice: all.flatMap((u) => u.twice) };
  }
  /** 단가의 열쇠 가운데 이 표의 갈래이면서 줄이 없는 것 */
  private priced(which: 'bill' | 'services' | 'molds', made: ReturnType<typeof billMade> | ReturnType<typeof servicesMade> | ReturnType<typeof moldsMade>): void {
    const { prices } = this.values;
    if (!prices) return;
    const rows = new Set('why' in made ? [] : made.board.rows.flatMap((r) => entryKey(prices, r.key) ?? []));
    const own = (key: string): string | null => {
      try {
        const [group, stuff, ...rest] = JSON.parse(key.replace(/\][^\]]*$/, ']')) as [string, string, ...unknown[]];
        if (group === 'mold' || which === 'molds') return group === 'mold' && which === 'molds' ? moldName(stuff) : null;
        if (group === 'soil') return which === 'bill' ? soilName(stuff) : null;
        return /^(stuff|finish|joinery)$/.test(group) === (which === 'bill') ? [stuff, ...rest.filter((x) => typeof x === 'string')].join(' ') : null;
      } catch {
        return null;
      }
    };
    this.unused.set(which, { prices: [...prices.prices.keys()].flatMap((key) => (rows.has(key) ? [] : (own(key) ?? []))), rooms: [], twice: [] });
  }
  private grouped(rooms: readonly GroupRoom[]): ReadonlyMap<ExpressId, string> | undefined {
    const { groups } = this.values;
    if (!groups) return undefined;
    const { of, lost, twice } = keptIn(rooms, groups);
    this.unused.set('areas', { prices: [], rooms: lost, twice });
    return of;
  }

  private async make(which: Which, stopped: () => boolean): Promise<Made | { why: string } | null> {
    const { host, unit, counted, values } = this;
    const known = this.made.get(which);
    if (known) return known;
    const told = roughNote(which, host, counted);
    const made =
      which === 'bays' ? await bayBound(counted, host.index, stopped) : which === 'drives' ? await driveBound(counted, host.index, stopped) : which === 'digs' ? await digBound(counted, host.index, stopped) : which === 'scaffolds' ? await scafBound(counted, host.index, stopped) : which === 'pours' ? await pourBound(counted, host.index, stopped) : which === 'lifts' ? await liftBound(counted, host.index, stopped) : which === 'hangs' ? await hangBound(counted, host.index, stopped) : which === 'lights' ? await lightBound(counted, host.index, stopped) : which === 'flows' ? await flowBound(counted, host.index, stopped) : which === 'moves' ? await moveBound(counted, host.index, stopped) : which === 'reaches' ? await reachBound(counted, host.index, stopped) : which === 'spaces' ? await spaceBound(counted, host.index, stopped) : which === 'drains' ? await drainBound(counted, host.index, stopped) : which === 'sounds' ? await soundBound(counted, host.index, stopped) : which === 'roomdews' ? await roomDewBound(counted, unit, stopped) : which === 'wheels' ? await wheelBound(counted, host.index, stopped) : which === 'falls' ? await fallBound(counted, host.index, stopped) : which === 'rains' ? await rainBound(counted, host.index, stopped) : which === 'courses' ? await coursesBound(counted, unit, stopped) : which === 'ceilings' ? await ceilingsBound(counted, host.index, stopped) : which === 'losses' ? await lossBound(counted, unit, stopped) : which === 'fires' ? await firesBound(counted, unit, host.over, stopped) : which === 'holes' ? await holesBound(counted, unit, host.over, stopped) : which === 'joinery' ? joineryMade(await counted.joinery(stopped), unit, host.over) : which === 'walls' ? wallsMade(await counted.walls(stopped), unit, host.over) : which === 'frames' ? framesMade(await counted.frames(stopped), unit, host.over) : which === 'decks' ? decksMade(await counted.decks(stopped), unit, host.over) : which === 'areas' ? await areasBound(await counted.areas(stopped), host, unit, (rooms) => this.grouped(rooms)) : which === 'stairs' ? stairsMade(await counted.stairs(stopped), unit, host, values.limits) : which === 'bill' ? billMade(await counted.billed(stopped), unit, host.over, values.prices) : which === 'plan' ? await planBound(host, counted, unit, stopped, values.prices) : which === 'therm' ? await thermBound(counted, unit, stopped) : which === 'progress' ? await progressBound(host, counted, stopped, values.prices) : which === 'assets' ? await assetsBound(host, counted, stopped) : which === 'sun' ? await sunBound(host, counted, stopped) : which === 'dews' ? await dewBound(counted, unit, stopped) : which === 'inspect' ? await inspectBound(host, counted, this.file, stopped) : which === 'molds' ? moldsMade(await counted.molds(stopped), unit, host.over, values.prices) : which === 'walks' ? await walksBound(counted, unit, host, stopped) : which === 'checks' ? await checksBound(counted, unit, host.over, stopped) : which === 'services' ? servicesMade(await counted.services(stopped), unit, host.over, values.prices) : which === 'interiors' ? interiorsMade(await counted.interiors(stopped), unit, host.over) : roomsMade(await roomsIn(host, stopped, (_, s) => counted.joinery(s)), unit, host.over);
    // 그만둔 것은 기억하지 않는다
    if (stopped()) return null;
    if (made && !('why' in made) && made.empty) return { why: made.empty };
    if (which === 'bill' || which === 'services' || which === 'molds') this.priced(which, made as ReturnType<typeof billMade>);
    if (which === 'fires' && values.compartments) ((r) => r && this.unused.set('fires', { prices: [], rooms: r.lost, twice: r.twice }))(await counted.fireRooms(stopped).then((g) => g && keptIn(g.rooms, values.compartments!)));
    if (which === 'ceilings' && values.tiles) {
      const found = await counted.ceilings(stopped);
      if (found) ((r) => this.unused.set('ceilings', { prices: [], rooms: r.lost, twice: r.twice }))(await tileRooms(host, found.site, values.tiles));
    }
    if (which === 'losses' && counted.lossRooms) {
      const found = await counted.losses(stopped);
      const own = found && (await roomValues(host, found.parts));
      const lost = own ? [keptIn(own.temps.rooms, counted.lossRooms.temps), keptIn(own.changes.rooms, counted.lossRooms.changes)] : [];
      this.unused.set('losses', { prices: [], rooms: [...new Set(lost.flatMap((l) => l.lost))], twice: [...new Set(lost.flatMap((l) => l.twice))] });
    }
    if ('why' in made) return made;
    const out = telling(made, told);
    this.made.set(which, out);
    return out;
  }

  /** 표를 재어 놓고 목록까지 짓는다. 표가 용지에 들어가지 않으면 그 이름을, 목록이 들어가지 않으면 빈 이름을 준다 */
  *place(ask: SetAsk, set: SheetSet, watch: Watch): Steps<SetPlaced | { tight: string }> {
    const { paper } = ask.laid;
    const picked = TABLES.filter((t) => ask.tables.includes(t.which));
    const tables: Bound[] = [];
    const [gone, turned]: [string[], string[]] = [[], []];
    const lost: { name: string; count: number }[] = [];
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
        const key = `${which} ${paper.name} ${way}${ask.past ? ' +' : ''}${ask.more ? ' ^' : ''}`;
        // 마감표와 물량 내역서와 설비 물량표의 달라진 줄의 번호는 표의 오른쪽 밖에 놓는다(90차)
        if (which === 'rooms' || which === 'bill' || which === 'services' || which === 'molds') (got.made as BoardMade).board.aside = ask.past ? 4.4 : 0;
        if (!this.laid.has(key)) this.laid.set(key, yield* got.made.place(set.type, { paper: paper.name, way, scale: 0, ...(ask.more ? { titled: true } : {}) }));
        placed = this.laid.get(key)!;
        if (placed) break;
      }
      if (!placed) return { tight: name };
      const of = placed.pages.length;
      let parts = placed.pages.map((_, k) => k);
      const drop = ask.drop?.get(which);
      if (drop?.size) {
        const prints = placed.pages.map(printOf);
        parts = parts.filter((k) => !drop.has(prints[k]!));
        const missing = [...drop].filter((p) => !prints.includes(p)).length;
        if (missing) lost.push({ name: uiText(name), count: missing });
        if (!parts.length) continue;
      }
      if (placed.paper.w > placed.paper.h !== wide) turned.push(uiText(name));
      const whole = parts.length === of;
      const cells = (k: number): string[] => placed!.pages[k]!.cells?.map((c) => c.key) ?? [];
      const kept = new Set(whole ? [] : parts.flatMap(cells));
      const cut = new Set(whole ? [] : placed.pages.flatMap((_, k) => cells(k)).filter((k) => !kept.has(k)));
      tables.push({ which, no, name, made: got.made, placed: whole ? placed : { ...placed, pages: parts.map((k) => placed!.pages[k]!) }, scaled, parts, of, cut });
      yield;
    }
    const feet = Sheet.feet(this.unit.toMetre);
    const met = ask.past ? yield* this.compare(ask, tables, set, watch) : null;
    const { nos, order, keys } = met ?? this.number(ask, tables);
    const rows: IndexRow[] = [
      ...ask.titles.map((name, i) => ({ no: nos.leaves[i]!, name, scale: scaleText(ask.laid.scale, feet), pages: 1, ...(met ? { changes: ask.laid.counts[i]?.clouds?.length ?? 0 } : {}) })),
      ...tables.map(({ no, name, placed, scaled }) => ({ no, name: uiText(name), scale: scaled ? scaleText(placed.scale, feet) : '-', pages: placed.pages.length, ...(met ? { changes: placed.pages.reduce((n, p) => n + (p.clouds?.length ?? 0), 0) } : {}) })),
    ];
    const { all, warn } = this.notes(ask, tables);
    const index = IndexSheet.of(set.type, paper, order.map((u) => rows[u]!), met ? [...all, uiText(`구름을 두른 데가 앞 판과 달라진 곳입니다. 번호마다 무엇이 달라졌는지는 바뀐 곳의 목록(${nos.changes})에 적었습니다. 파선은 앞 판에 있다가 빠졌거나 옮겨 간 것의 앞 자리입니다.`)] : all);
    if (!index || (met && !met.sheet)) return { tight: '' };
    const lead = index.pages.length + (met?.sheet!.pages.length ?? 0);
    const starts = rows.map(() => 0);
    let next = lead;
    for (const u of order) {
      starts[u] = next;
      next += rows[u]!.pages;
    }
    const by = new Map<string, string[]>();
    for (const { no, name } of [{ no: nos.index, name: uiText('도면 목록') }, ...(met ? [{ no: nos.changes, name: uiText('바뀐 곳의 목록') }] : []), ...order.map((u) => rows[u]!)]) by.get(no)?.push(name) ?? by.set(no, [name]);
    return { laid: ask.laid, tables, index, total: next, gone, turned, warn, order, starts, keys, nos, twice: [...by].filter(([, l]) => l.length > 1), lost, ...(ask.more ? { more: ask.more } : {}), ...(met ? { past: { ...met, sheet: met.sheet! } } : {}) };
  }

  /** 넣을 것이 다 정해진 뒤에 차례와 번호를(95차). 표의 번호는 그 자리에서 고친다 */
  private number({ laid, nos, keys, seq, number, past }: SetAsk, tables: Bound[]): Pick<SetPlaced, 'nos' | 'order' | 'keys'> {
    const units = [...laid.leaves.map((_, i) => ({ key: keys?.[i] ?? `leaf ${i}`, no: nos[i]! })), ...tables.map((t) => ({ key: t.which as string, no: t.no }))];
    const order = orderOf(units.map((u) => u.key), seq);
    const list = [{ key: LISTS.index as string, no: INDEX }, ...(past ? [{ key: LISTS.changes as string, no: CHANGES }] : []), ...order.map((u) => units[u]!)];
    const given = number?.(list) ?? list.map((x) => x.no);
    const lead = past ? 2 : 1;
    const own = units.map((_, u) => given[lead + order.indexOf(u)]!);
    tables.forEach((t, i) => void (t.no = own[laid.leaves.length + i]!));
    return { order, keys: units.map((u) => u.key), nos: { index: given[0]!, changes: past ? given[1]! : CHANGES, leaves: own.slice(0, laid.leaves.length) } };
  }

  /** 앞 판과 견줘 표에 구름을 두르고 목록을 짓는다(90차). 달라진 표만 넣으면 그대로인 표를 tables에서 뺀다 */
  private *compare(ask: SetAsk, tables: Bound[], set: SheetSet, watch: Watch): Steps<Omit<NonNullable<SetPlaced['past']>, 'sheet'> & Pick<SetPlaced, 'nos' | 'order' | 'keys'> & { sheet: ChangeSheet | null }> {
    const { laid } = ask;
    const { rev, only } = ask.past!;
    if (rev !== this.last) this.compared.clear();
    this.last = rev;
    const got: { m?: typeof import('./revise') } = {};
    yield import('./revise').then((m) => void (got.m = m));
    const m = got.m!;
    // 번호는 뺄 표를 다 뺀 뒤에 정해진다
    const diffs = new Map<Which, Compared>();
    for (const [i, t] of [...tables].entries()) {
      const { which } = t;
      watch.tell({ name: uiText(t.name) }, i, tables.length);
      if (!this.compared.has(which)) yield m.compareTable(which, this.host, this.counted, rev, this.unit, watch.stopped).then((c) => void (watch.stopped() || this.compared.set(which, c)));
      const diff = this.compared.get(which);
      if (diff && only && !diff.changes.length && !diff.views?.size) tables.splice(tables.indexOf(t), 1);
      else if (diff) diffs.set(which, diff);
    }
    const { nos, order, keys } = this.number(ask, tables);
    const drawn = m.drawnItems(laid.counts, nos.leaves, rev);
    const items = [...drawn.items];
    const seen = new Set(laid.counts.flatMap((c) => c.clouds ?? []).flatMap((c) => c.rows));
    const renamed: string[] = [];
    let { next } = drawn;
    for (const t of tables) {
      const diff = diffs.get(t.which);
      if (!diff) continue;
      renamed.push(...diff.renamed.map(([a, b]) => `${a} → ${b}`));
      const made = m.clouded(t.placed, diff, rev, set.type, this.unit.toMetre, next);
      next = made.next;
      t.placed = made.placed;
      const to = laid.leaves.length + tables.indexOf(t);
      items.push(...made.items.map((x) => ({ ...x, sheet: t.no, to })));
      // 뺀 쪽에 있는 것(95차)은 구름 없이 목록에만 적는다
      for (const c of diff.changes) if (c.key !== undefined && t.cut.has(c.key)) items.push({ what: c.what, how: c.how, sheet: t.no, to });
      for (const [key, v] of diff.views ?? []) if (!t.cut.has(key)) for (const x of v.traces) seen.add(x.row);
      yield;
    }
    const unseen = m.unseenItems(rev, seen);
    return { sheet: m.changeSheet(set.type, laid.paper, items, unseen, rev, renamed), items, unseen, firsts: drawn.firsts, clouds: next - 1, nos, order, keys };
  }

  /** 목록 밑에 적을 것: 평면의 번호가 어느 표의 것인지와, 평면에 없는 것. warn은 저장하기 전에 창에서도 말할 것 */
  private notes({ marks, walls, frames, decks, interiors, stairs, ways, counts, missing, laid, sides = [] }: SetAsk, tables: readonly Bound[]): { all: string[]; warn: string[] } {
    const n = fmtCount;
    const [doors, rooms, types, members, floors, faces_, areas, climbs] = (['창호표', '방 마감표', '벽 종류표', '기둥·보 일람표', '바닥·지붕·천장 종류표', '전개도', '넓이 표', '계단 상세도'] as const).map((name) => tables.find((t) => t.name === name));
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
    say(plans && !!stairs, climbs, counts?.stairs, `평면의 두 겹 네모 번호는 계단과 경사로이고, 계단 상세도(${climbs?.no})에 같은 번호로 그렸습니다.`, '평면의 두 겹 네모 번호는 계단과 경사로입니다. 계단 상세도는 이 묶음에 없습니다.');
    say(plans && !!interiors, faces_, counts?.interiors, `평면의 방 안에 있는 물방울 표시는 그 방의 전개도(${faces_?.no})의 글자이고, 뾰족한 쪽이 그 그림이 보는 벽입니다.`, '평면의 방 안에 있는 물방울 표시는 그 방의 전개도의 글자입니다. 전개도는 이 묶음에 없습니다.');
    const routes = tables.find((t) => t.which === 'walks');
    say(plans && !!ways, routes, counts?.ways && { ...counts.ways, tight: 0, unseen: 0 }, `평면의 굵은 꺾은선은 방의 가장 먼 자리에서 나가는 길이고, 나가는 길의 표(${routes?.no})와 같습니다.`, '평면의 굵은 꺾은선은 방의 가장 먼 자리에서 나가는 길입니다. 나가는 길의 표는 이 묶음에 없습니다.');
    if (faces_ && doors) all.push(uiText(`전개도의 여섯모 번호도 창호표(${doors.no})의 것입니다.`));
    if (rooms && plans) all.push(uiText(`평면의 방 번호와 이름은 방 마감표(${rooms.no})와 같습니다.`));
    if (areas && rooms) all.push(uiText(`넓이 표(${areas.no})의 방 넓이의 합은 방 마감표(${rooms.no})의 바닥 넓이를 더한 것입니다.`));
    const bill = tables.find((t) => t.name === '물량 내역서');
    const under = [doors, rooms, types, members, floors].flatMap((t) => t ?? []);
    if (bill && under.length) all.push(`${uiText(`물량 내역서(${bill.no})의 번호는 이 표들의 번호입니다:`)} ${under.map((t) => `${uiText(t.name)}(${t.no})`).join(' · ')}`);
    const schedule = tables.find((t) => t.which === 'plan');
    const marked = under.filter((t) => t !== rooms);
    if (schedule && marked.length) all.push(`${uiText(`공정표(${schedule.no})의 번호는 이 표들의 번호입니다:`)} ${marked.map((t) => `${uiText(t.name)}(${t.no})`).join(' · ')}`);
    const seen = tables.find((t) => t.which === 'inspect');
    if (seen && marked.length) all.push(`${uiText(`현장 점검표(${seen.no})의 번호는 이 표들의 번호입니다:`)} ${marked.map((t) => `${uiText(t.name)}(${t.no})`).join(' · ')}`);
    const warm = tables.find((t) => t.which === 'therm');
    const lined = marked.filter((t) => t !== members);
    if (warm && lined.length) all.push(`${uiText(`열관류율 표(${warm.no})의 번호는 이 표들의 번호입니다:`)} ${lined.map((t) => `${uiText(t.name)}(${t.no})`).join(' · ')}`);
    if (rooms && doors) all.push(uiText(`방 마감표의 문과 창 번호는 창호표(${doors.no})와 같습니다.`));
    const bare = plans ? [...(doors && !marks ? [doors] : []), ...(types && !walls ? [types] : []), ...(members && !frames ? [members] : []), ...(floors && !decks ? [floors] : [])] : [];
    if (bare.length) warn.push(`${uiText('번호를 평면에 적지 않은 표:')} ${bare.map((t) => `${uiText(t.name)}(${t.no})`).join(' · ')}`);
    if (tables.length && missing.length) warn.push(`${uiText('표는 파일의 모든 층을 셉니다. 이 묶음에 평면이 없는 층:')} ${missing.join(' · ')}`);
    const cut = tables.filter((t) => t.parts.length < t.of);
    if (cut.length) all.push(`${uiText('이 묶음에 넣지 않은 표의 쪽:')} ${cut.map((t) => `${uiText(t.name)}(${t.no}) ${Array.from({ length: t.of }, (_, i) => i).filter((i) => !t.parts.includes(i)).map((i) => `${i + 1}/${t.of}`).join(', ')}`).join(' · ')}`);
    const { names = [] } = this.host.over ?? {};
    return { all: [...all, ...warn, ...(names.length ? [`${uiText('함께 그리고 센 겹친 파일:')} ${names.join(' · ')}`] : [])], warn };
  }

  /** 목록, 이어서 도면과 표를 그 차례(처음에는 층 평면과 단면, 표)로 쪽마다 하나씩 만들어 put에 준다. on이 있으면 그 쪽들(0부터)만(95차 미리 보기) */
  *each({ laid, tables, index, total, past, order, starts, nos, more }: SetPlaced, set: SheetSet, date: string, watch: Watch, put: (page: SetPage, n: number) => void, on?: (n: number) => boolean): Steps<void> {
    const { file, unit } = this;
    const list = index.pages.length;
    const lead = list + (past?.sheet.pages.length ?? 0);
    const all = laid.leaves.length + tables.length;
    const info = (title: string, no: string): SheetInfo => ({ file, title, no, date, unit, ...(more ? { more } : {}) });
    /** 여러 장이면 몇째 장인지 */
    const part = (i: number, n: number): string => (n > 1 ? ` (${i + 1}/${n})` : '');
    for (let n = 0; n < lead; n++) {
      if (on && !on(n)) continue;
      const [own, i, many, no, title] = n < list ? ([index, n, list, nos.index, uiText('도면 목록')] as const) : ([past!.sheet, n - list, lead - list, nos.changes, uiText('바뀐 곳의 목록')] as const);
      put({ ...blankLeaf(set.type, laid.paper, info(`${title}${part(i, many)}`, no), [n + 1, total]), name: `${no} ${title}`, part: i, list: (page) => own.draw(page, i, (row) => starts[own === index ? order[row]! : row]!) }, n);
      yield;
    }
    const shared = laid.leaves.length ? set.shared(laid) : null;
    for (const [at, u] of order.entries()) {
      const from = starts[u]!;
      if (u < laid.leaves.length) {
        if (!on || on(from)) yield* set.walk(laid, { ...watch, tell: (l) => watch.tell(l, at, all) }, { before: from, total, ...(past ? { firsts: past.firsts } : {}), one: { i: u, shared: shared! } }, (sheet, leaf, among, l) => put({ sheet, at: leaf, among, name: `${nos.leaves[u]} ${l.name}`, part: 0 }, from));
        continue;
      }
      const { no, name, placed, scaled, parts, of } = tables[u - laid.leaves.length]!;
      const title = uiText(name);
      watch.tell({ name: title }, at, all);
      for (const [i, own] of parts.entries()) {
        if (on && !on(from + i)) continue;
        put({ ...boardLeaf(placed, i, set.type, { ...info(`${title}${part(own, of)}`, no), ...(scaled ? {} : { table: true }) }, [from + i + 1, total]), name: `${no} ${title}`, part: i }, from + i);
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
    const { laid, tables, order } = pack;
    const { toMetre } = this.unit;
    // 표의 그림에도 칠을 가르는 이름이 있다(106차 — 방화구획)
    const mats = [...new Set([...set.mats(laid.leaves), ...tables.flatMap((x) => matsOf(x.placed))])].sort();
    const book = new DxfBook(toMetre, mats, laid.scale, [
      ...order.flatMap((u) => {
        const l = laid.leaves[u];
        if (l) return [{ row: l.stack === undefined ? 1 : 0, middle: laid.middles.get(l.stack ?? l)!, paper: laid.paper, scale: laid.scale }];
        const { placed } = tables[u - laid.leaves.length]!;
        return placed.pages.map(() => ({ row: 2, middle: boardMiddle(placed, toMetre), paper: placed.paper, scale: placed.scale }));
      }),
    ]);
    yield* this.each(pack, set, date, watch, (page) => book.add(page));
    return book.file();
  }
  /** 용지에 놓을 층 평면과 단면이 없을 때의 빈 것 */
  static bare(paper: Paper): SetLaid {
    return { paper, scale: 100, size: [0, 0], leaves: [], sized: { sized: false }, counts: [], middles: new Map() };
  }
}
