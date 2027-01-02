/**
 * 앞 판과 달라진 표와 전개도의 칸에 구름을 두르고, 묶음 전체의 달라진 것을 모은다(90차, 순수 — DOM 없음). 도면의 구름은 clouds.ts, 표의 줄을 견주는 것은 tablediff.ts, 전개도는 viewdiff.ts, 목록을 놓는 것은 changesheet.ts.
 *
 * - 번호는 쪽의 차례로 이어진다: 도면마다의 구름, 그다음 표의 칸들
 * - 표에서 없어진 종류와 방은 두를 칸이 없어 번호 없이 그 표의 줄로 목록에 적는다. 번호만 바뀐 종류는 목록 밑에 한 줄로 모은다
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import type { BoardMade } from './boarddlg';
import { ChangeSheet, grouped, type ChangeItem } from './changesheet';
import { blobsOf, cleared, cloudOn, cloudsOver, confined, insideBox, leftIn, spotsOf, type Cloud } from './clouds';
import type { Counted, CutHost } from './cutjobs';
import { CHECKS, KINDS, readChecks, type CheckKind, type CheckSet } from './checkbook';
import type { CheckRow, ChecksFound } from './checkjobs';
import { CheckBoard, rowOn } from './checksheet';
import { areasMade } from './areadlg';
import type { AreaBoard } from './areasheet';
import { costIn } from './bill';
import { billMade } from './billdlg';
import { readPrices } from './billprices';
import { decksMade } from './deckdlg';
import { servicesMade } from './servicedlg';
import { pacer, type DrawingCounts } from './dxf';
import { readFire, readRating } from './firebook';
import { FireBoard } from './firesheet';
import { readCeiling } from './ceilingbook';
import { readCourses } from './coursebook';
import { CourseBoard } from './coursesheet';
import { CeilingBoard } from './ceilingsheet';
import { readDew } from './dewbook';
import type { DewPart } from './dewjobs';
import { readFalls } from './fallbook';
import { FallBoard } from './fallsheet';
import { readRoomDew } from './roomdewbook';
import { RoomDewBoard } from './roomdewsheet';
import { readDrains } from './drainbook';
import { DrainBoard } from './drainsheet';
import { readSpaces } from './spacebook';
import { SpaceBoard } from './spacesheet';
import { readReaches } from './reachbook';
import { ReachBoard } from './reachsheet';
import { readMoves } from './movebook';
import { MoveBoard } from './movesheet';
import { readFlows } from './flowbook';
import { FlowBoard } from './flowsheet';
import { readLights } from './lightbook';
import { LightBoard } from './lightsheet';
import { readHangs } from './hangbook';
import { HangBoard } from './hangsheet';
import { readLifts } from './liftbook';
import { LiftBoard } from './liftsheet';
import { readPours } from './pourbook';
import { PourBoard } from './poursheet';
import { readScafs } from './scafbook';
import { ScafBoard } from './scafsheet';
import { readDigs } from './digbook';
import { readDrives } from './drivebook';
import { DriveBoard } from './drivesheet';
import { readBays } from './baybook';
import { BayBoard } from './baysheet';
import { DigBoard } from './digsheet';
import { readSound } from './soundbook';
import { SoundBoard } from './soundsheet';
import { readWheels } from './wheelbook';
import { WheelBoard } from './wheelsheet';
import { readRain } from './rainbook';
import { RainBoard } from './rainsheet';
import { dampIn, DAMP_WORDS, DewBoard, paneName, paneText } from './dewsheet';
import { readLoss } from './lossbook';
import { roomValues } from './lossjobs';
import { LossBoard, wattText } from './losssheet';
import { fmtNum } from './format';
import { framesMade } from './framedlg';
import { readHoles } from './holebook';
import { moldsMade } from './molddlg';
import { holesMade } from './holedlg';
import type { HoleItem } from './holegauge';
import { pipesIn, type HoleBoard } from './holesheet';
import type { WallView } from './interior';
import { viewKey } from './interiorsheet';
import type { Placed } from './joinerydlg';
import type { Type } from './pdftext';
import { fileOf, type PlanCut, type PlanLine } from './plancut';
import type { Revision } from './revision';
import { roomsMade } from './roomdlg';
import { roomsIn } from './roomjobs';
import type { RoomBoard } from './roomsheet';
import { uiText } from './screen';
import type { Box } from './shelf';
import { Sheet, type Paper } from './sheet';
import { stairsMade } from './stairdlg';
import { COLD_WORDS, PART_WORDS, readTherm, stackText } from './thermbook';
import type { ThermsFound } from './thermjobs';
import { uText } from './thermsheet';
import type { Cash } from './money';
import type { Task } from './planbook';
import { dayText } from './plandays';
import { plannedIn } from './plandlg';
import { PlanBoard } from './plansheet';
import { billDiff, floorDiff, joineryCsv, kindDiff, marksOver, roomDiff, type BillSide, type Csv, type Kinds, type TableChange, type TableDiff } from './tablediff';
import { viewTraces } from './viewdiff';
import { wallsMade } from './walldlg';
import { walkOut, type Gate, type WalkRoom } from './walkjobs';
import { gateText, roomName, WALK_WHY, WalkBoard } from './walksheet';

export type Which = 'interiors' | 'joinery' | 'rooms' | 'walls' | 'frames' | 'decks' | 'areas' | 'stairs' | 'bill' | 'services' | 'walks' | 'checks' | 'holes' | 'molds' | 'plan' | 'progress' | 'assets' | 'sun' | 'dews' | 'roomdews' | 'sounds' | 'rains' | 'drains' | 'spaces' | 'reaches' | 'moves' | 'flows' | 'lights' | 'hangs' | 'lifts' | 'pours' | 'scaffolds' | 'digs' | 'drives' | 'bays' | 'falls' | 'wheels' | 'inspect' | 'therm' | 'fires' | 'losses' | 'ceilings' | 'courses';
/** 견준 표 하나: 줄들, 또는 전개도의 그림마다 달라진 토막들 */
export type Compared = TableDiff & { /** 줄로 적은 표(마감표 · 물량 내역서 · 설비 물량표)인지 */ aside?: true; views?: Map<string, { view: WallView; traces: Parameters<typeof blobsOf>[0]; lost: PlanLine[] }> };

const marked = (of: ReadonlyMap<ExpressId, { mark: string }>): Map<ExpressId, string> => new Map([...of].map(([id, k]) => [id, k.mark]));
const board = (made: BoardMade | { why: string }): BoardMade['board'] | null => ('why' in made ? null : made.board);

/** 지금 모형의 표를 앞 판의 것과 견준다. 물을 수 없거나 그만두었으면 null */
export async function compareTable(which: Which, host: CutHost, counted: Counted, rev: Revision, unit: ModelIndexData['lengthUnit'], stopped: () => boolean): Promise<Compared | null> {
  // 겹친 파일은 두 판에서 같은 것이다
  const pairs = { get: (id: ExpressId) => (fileOf(id) ? id : rev.pairs.get(id)) } as ReadonlyMap<ExpressId, ExpressId>;
  const changed = rev.changed.any.now;
  const k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1;
  const joinery = async (c: Counted): Promise<Kinds | null> => ((f) => f && { of: new Map([...f.survey.of].map(([id, x]) => [id, x.kind.mark])), csv: joineryCsv(f.survey, k), col: 0 })(await c.joinery(stopped));
  const both = async <T>(make: (c: Counted, h: CutHost) => Promise<T | null>): Promise<[T, T] | null> => {
    const a = await make(counted, host);
    const b = a && !stopped() ? await make(rev.counted, rev.host) : null;
    return a && b && !stopped() ? [a, b] : null;
  };
  const kinds = async (make: (c: Counted, h: CutHost) => Promise<{ of: ReadonlyMap<ExpressId, { mark: string }>; csv: Csv | undefined } | null>, col: number): Promise<TableDiff | null> => {
    const got = await both(make);
    if (!got) return null;
    const [a, b] = got.map(({ of, csv }): Kinds => ({ of: marked(of), csv: csv ?? [[]], col })) as [Kinds, Kinds];
    return kindDiff({ ...a, csv: a.csv[0]!.length ? a.csv : [b.csv[0]!] }, { ...b, csv: b.csv[0]!.length ? b.csv : [a.csv[0]!] }, changed, pairs);
  };
  if (which === 'joinery') {
    const got = await both(joinery);
    return got && kindDiff(...got, changed, pairs);
  }
  if (which === 'walls') return kinds(async (c, h) => ((f) => f && { of: f.survey.of, csv: board(wallsMade(f, unit, h.over))?.csv() })(await c.walls(stopped)), 1);
  if (which === 'frames') return kinds(async (c, h) => ((f) => f && { of: f.survey.of, csv: board(framesMade(f, unit, h.over))?.csv() })(await c.frames(stopped)), 2);
  if (which === 'decks') return kinds(async (c, h) => ((f) => f && { of: f.survey.of, csv: board(decksMade(f, unit, h.over))?.csv() })(await c.decks(stopped)), 2);
  if (which === 'stairs') {
    // 계단마다 온 줄 하나를 견준다. 곁의 바닥판만 달라져도 첫 단과 머리 위 높이가 달라지므로 요소가 그대로인 계단도 본다
    const got = await both(async (c, h) => ((f) => f && { of: f.of, csv: board(stairsMade(f, unit, h, {}))?.csv() })(await c.stairs(stopped)));
    if (!got) return null;
    const [a, b] = got.map(({ of, csv = [[]] }): Kinds => {
      const own = csv.filter((r, i) => !i || r[0] === uiText('계단') || r[0] === uiText('경사로'));
      return { of: marked(of), csv: own.map((r) => r.slice(0, -2)), col: 1 };
    }) as [Kinds, Kinds];
    return kindDiff({ ...a, csv: a.csv[0]!.length ? a.csv : [b.csv[0]!] }, { ...b, csv: b.csv[0]!.length ? b.csv : [a.csv[0]!] }, new Map([...a.of.keys()].map((id) => [id, 0])), pairs);
  }
  if (which === 'rooms') {
    const names = await both(joinery);
    const got = await both(async (c, h) => ((f) => f && { board: board(roomsMade(f, unit, h.over)) as RoomBoard | null })(await roomsIn(h, stopped, (_, s) => c.joinery(s))));
    if (!got || !names) return null;
    const [a, b] = got.map(({ board }) => ({ csv: board?.csv() ?? [[]], ids: board?.ids ?? [] }));
    return { ...roomDiff(a!, b!.csv[0]!.length ? b! : { csv: [a!.csv[0]!], ids: [] }, pairs, marksOver(names[0].of, names[1].of, pairs)), aside: true };
  }
  if (which === 'areas') {
    const got = await both(async (c, h) => ((f) => f && { board: board(areasMade(f, unit, h.over)) as AreaBoard | null })(await c.areas(stopped)));
    if (!got) return null;
    const [a, b] = got.map(({ board }) => ({ csv: board?.csv() ?? [[]], ids: board?.ids ?? [] }));
    // 겹친 파일의 층은 두 판에서 같은 것이다
    return floorDiff(a!, b!, (floor) => (floor.includes(':') ? floor : ((old) => (old ? String(old) : undefined))(rev.pairs.get(Number(floor)))));
  }
  if (which === 'bill' || which === 'services' || which === 'molds') {
    // 두 판에 같은 장부를 쓴다: 금액의 차가 단가 때문이 아니라 양 때문이게
    const book = counted.prices ?? readPrices();
    const got = await both(async (c, h) => {
      // 거푸집의 규칙도 두 판에 같은 것이다
      if (c !== counted) c.moldSet = counted.moldSet;
      const made = which === 'molds' ? ((f) => f && moldsMade(f, unit, h.over, book))(await c.molds(stopped)) : which === 'bill' ? ((f) => f && billMade(f, unit, h.over, book))(await c.billed(stopped)) : ((f) => f && servicesMade(f, unit, h.over, book))(await c.services(stopped));
      return made && { board: 'why' in made ? null : made.board };
    });
    if (!got) return null;
    const [a, b] = got.map(({ board: x }) => (x ? x.rows.map((r) => ({ key: r.key, name: x.nameOf(r), amounts: r.lines.map((l): [string, number] => [x.kindOf(l.measure), l.total]), cost: costIn(r)?.amount })) : []));
    return { ...billDiff(a!, b!, book.cash), aside: true };
  }
  if (which === 'walks') {
    // 층마다 한 칸이다: 길이 달라진 방들을 그 층의 줄에 적는다. 앞 판은 켜고 끈 문을 모르므로 두 판 모두 파일에서 안 목적지로 본다
    const got = await both(async (c) => ((s) => s && pacer(() => !stopped())(walkOut(s, { off: 0, furniture: false, picked: new Map() })))(await c.walks(stopped)));
    if (!got) return null;
    const board = new WalkBoard(got[0], unit);
    // 앞 판의 문과 계단은 지금 표의 이름으로 부른다: 하나를 더해 번호가 밀린 것은 달라진 것이 아니다. 지금 없는 것은 번호 없이
    const names = new Map(got[0].gates.map((g) => [g.id, g]));
    const back = new Map(got[0].gates.flatMap((g) => ((id) => (id === undefined ? [] : [[id, g] as const]))(pairs.get(g.id))));
    const gone = ({ nth: _, ...g }: Gate): Gate => g;
    const said = (r: WalkRoom | undefined, old = false): string => (!r ? uiText('(없음)') : r.first ? `${board.far(r.first.long)} ${gateText(old ? (back.get(r.first.gate.id) ?? gone(r.first.gate)) : names.get(r.first.gate.id)!)}`.trim() : uiText(WALK_WHY[r.why!]));
    const old = new Map(got[1].rooms.map((r) => [r.room.id, r]));
    const changes = got[0].floors.flatMap(({ floor, rooms }) => {
      const list = rooms.flatMap((r) => ((was) => (said(r) === said(was, true) ? [] : [`${roomName(r)}: ${said(was, true)} → ${said(r)}`]))(old.get(pairs.get(r.room.id) ?? -1)));
      return list.length ? [{ key: floor.name, what: floor.name, how: list.join(' · ') }] : [];
    });
    return { changes, renamed: [] };
  }
  if (which === 'checks') {
    const set = counted.checkSet ?? readChecks();
    return checkDiff(await both((c) => c.checks(stopped, set.through, true)), set, unit, pairs);
  }
  // 현장 점검과 진도의 표시는 이 기기의 것이라 견줄 앞 판의 것이 없다(104차). 고친 판에서 바뀐 부재는 표가 스스로 말한다
  if (which === 'inspect' || which === 'progress' || which === 'assets' || which === 'sun') return null;
  if (which === 'therm') {
    // 두 판에 같은 열전도율과 열저항을 쓴다: 달라진 것이 켜와 넓이 때문이게
    const set = counted.thermSet ?? readTherm();
    const got = await both((c) => ((c.thermSet = set), c.therms(stopped)));
    return got && thermDiff(...got);
  }
  if (which === 'rains') {
    const set = counted.rainSet ?? readRain();
    const got = await both((c) => ((c.rainSet = set), c.rains(stopped)));
    return got && totalsDiff('물매와 고이는 자리', ...(got.map((f) => new RainBoard(f, unit)) as [RainBoard, RainBoard]));
  }
  if (which === 'falls') {
    const set = counted.fallSet ?? readFalls();
    const got = await both((c) => ((c.fallSet = set), c.falls(stopped)));
    return got && totalsDiff('떨어질 수 있는 가장자리', ...(got.map((f) => new FallBoard(f, unit)) as [FallBoard, FallBoard]));
  }
  if (which === 'wheels') {
    // 들어가는 문과 엘리베이터는 판마다 GlobalId로 알아본다
    const set = counted.wheelSet ?? readWheels();
    const got = await both((c) => ((c.wheelSet = set), c.wheels(stopped)));
    return got && totalsDiff('바퀴로 갈 수 있는 길', ...(got.map((f) => new WheelBoard(f, unit)) as [WheelBoard, WheelBoard]));
  }
  if (which === 'sounds') {
    // 넣은 값은 이번 것을 두 판에 쓴다
    const set = counted.soundSet ?? readSound();
    const got = await both((c) => ((c.soundSet = set), c.sounds(stopped)));
    return got && totalsDiff('방과 방 사이의 소리', ...(got.map((f) => new SoundBoard(f, unit)) as [SoundBoard, SoundBoard]));
  }
  if (which === 'lifts') {
    // 두 판에 같은 크레인과 정격을 쓴다. 공정표의 일은 이 브라우저에 기억해 둔 것이다
    const set = counted.liftSet ?? readLifts();
    const got = await both((c) => ((c.liftSet = set), c.lifts(stopped)));
    return got?.every((f) => !f.lacks.length) ? totalsDiff('양중 검토', ...(got.map((f) => new LiftBoard(f, unit)) as [LiftBoard, LiftBoard])) : null;
  }
  if (which === 'bays') {
    // 두 판에 같은 차와 같은 값을 쓴다. 손으로 놓은 줄도 그대로다
    const [set, car] = [counted.baySet ?? readBays(), counted.driveSet ?? readDrives()];
    const got = await both((c) => (([c.baySet, c.driveSet] = [set, car]), c.bays(stopped)));
    return got?.every((f) => f.car) ? totalsDiff('주차 칸마다 댈 수 있는지', ...(got.map((f) => new BayBoard(f, unit)) as [BayBoard, BayBoard])) : null;
  }
  if (which === 'drives') {
    // 두 판에 같은 차와 같은 길을 쓴다
    const set = counted.driveSet ?? readDrives();
    const got = await both((c) => ((c.driveSet = set), c.drives(stopped)));
    return got?.every((f) => f.rows) ? totalsDiff('차가 들어가 도는 길', ...(got.map((f) => new DriveBoard(f, unit)) as [DriveBoard, DriveBoard])) : null;
  }
  if (which === 'digs') {
    // 두 판을 같은 값으로 셈한다
    const set = counted.digSet ?? readDigs();
    const got = await both((c) => ((c.digSet = set), c.digs(stopped)));
    const boards = got?.map((f) => new DigBoard(f, unit)) as [DigBoard, DigBoard] | undefined;
    // 구덩이와 땅고르기 가운데 두 판에서 다 셈한 것만 견준다
    const [was, now] = (boards ?? []).map((b) => `${+!!b.found.pit}${+!!b.grade}`);
    return boards && was === now && was !== '00' ? totalsDiff('터파기와 되메우기', ...boards) : null;
  }
  if (which === 'scaffolds') {
    // 두 판을 같은 값으로 셈한다
    const set = counted.scafSet ?? readScafs();
    const got = await both((c) => ((c.scafSet = set), c.scaffolds(stopped)));
    return got?.every((f) => f.faces.length) ? totalsDiff('비계의 물량과 자리', ...(got.map((f) => new ScafBoard(f, unit)) as [ScafBoard, ScafBoard])) : null;
  }
  if (which === 'pours') {
    // 두 판을 같은 선으로 나눈다. 콘크리트로 볼 재료도 이번 것이다
    const set = counted.pourSet ?? readPours();
    const got = await both((c) => ((c.pourSet = set), c !== counted && (c.moldSet = counted.moldSet), c.pours(stopped)));
    return got?.every((f) => f.pours.length) ? totalsDiff('콘크리트를 치는 구획', ...(got.map((f) => new PourBoard(f, unit)) as [PourBoard, PourBoard])) : null;
  }
  if (which === 'hangs') {
    const set = counted.hangSet ?? readHangs();
    const got = await both((c) => ((c.hangSet = set), c.hangs(stopped)));
    return got && totalsDiff('덕트·배관 행거', ...(got.map((f) => new HangBoard(f, unit)) as [HangBoard, HangBoard]));
  }
  if (which === 'lights') {
    const set = counted.lightSet ?? readLights();
    const got = await both((c) => ((c.lightSet = set), c.lights(stopped)));
    return got && totalsDiff('방마다 창의 넓이', ...(got.map((f) => new LightBoard(f, unit)) as [LightBoard, LightBoard]));
  }
  if (which === 'flows') {
    // 두 판에 같은 값을 쓴다. 켜고 끈 송풍기는 파일의 것이라 판마다 제 것이다
    const set = counted.flowSet ?? readFlows();
    const got = await both((c) => ((c.flowSet = set), c.flows(stopped)));
    return got && totalsDiff('덕트의 바람 빠르기와 압력', ...(got.map((f) => new FlowBoard(f, unit)) as [FlowBoard, FlowBoard]));
  }
  if (which === 'moves') {
    // 두 판에 같은 값을 쓴다. 나갈 문과 고른 설비는 파일의 것이라 판마다 제 것이다
    const set = counted.moveSet ?? readMoves();
    const got = await both((c) => ((c.moveSet = set), c.moves(stopped)));
    return got?.every((f) => f.rows) ? totalsDiff('설비를 꺼내 갈 길', ...(got.map((f) => new MoveBoard(f, unit)) as [MoveBoard, MoveBoard])) : null;
  }
  if (which === 'reaches') {
    // 두 판에 같은 규칙을 쓴다
    const set = counted.reachSet ?? readReaches();
    const got = await both((c) => ((c.reachSet = set), c.reaches(stopped)));
    return got && set.rules?.length ? totalsDiff('닿는 범위', ...(got.map((f) => new ReachBoard(f, unit)) as [ReachBoard, ReachBoard])) : null;
  }
  if (which === 'spaces') {
    // 두 판에 같은 규칙을 쓴다. 고른 것과 고른 앞은 파일의 것이라 판마다 제 것이다
    const set = counted.spaceSet ?? readSpaces();
    const got = await both((c) => ((c.spaceSet = set), c.spaces(stopped)));
    return got && (set.rules?.length || got.some((f) => f.told)) ? totalsDiff('비워 둘 자리', ...(got.map((f) => new SpaceBoard(f, unit)) as [SpaceBoard, SpaceBoard])) : null;
  }
  if (which === 'drains') {
    // 두 판에 같은 물매와 계통을 쓴다. 나가는 관은 파일의 것이라 판마다 제 것이다
    const set = counted.drainSet ?? readDrains();
    const got = await both((c) => ((c.drainSet = set), c.drains(stopped)));
    return got && got.every((f) => f.solved || f.lows?.spans.length) ? totalsDiff('배수관의 물매', ...(got.map((f) => new DrainBoard(f, unit)) as [DrainBoard, DrainBoard])) : null;
  }
  if (which === 'roomdews') {
    // 두 판에 같은 조건과 재료의 값을 쓴다
    const [set, dew, therm] = [counted.roomDewSet ?? readRoomDew(), counted.dewSet ?? readDew(), counted.thermSet ?? readTherm()];
    const got = await both((c) => (([c.roomDewSet, c.dewSet, c.thermSet] = [set, dew, therm]), c.roomDews(stopped)));
    return got && totalsDiff('방마다의 결로', ...(got.map((f) => new RoomDewBoard(f, unit)) as [RoomDewBoard, RoomDewBoard]));
  }
  if (which === 'dews') {
    // 두 판에 같은 온도와 습도와 재료의 값을 쓴다
    const [set, therm] = [counted.dewSet ?? readDew(), counted.thermSet ?? readTherm()];
    const got = await both((c) => ((c.dewSet = set), (c.thermSet = therm), c.dews(stopped)));
    return got && dewDiff(...(got.map((f) => new DewBoard(f, unit)) as [DewBoard, DewBoard]));
  }
  if (which === 'losses') {
    // 두 판에 같은 온도와 환기와 열전도율을 쓴다. 방에 붙인 것은 층과 번호와 이름이 같은 방에
    const [set, therm] = [counted.lossSet ?? readLoss(), counted.thermSet ?? readTherm()];
    const own = await counted.losses(stopped);
    const kept = counted.lossRooms ?? (own && ((v) => ({ temps: v.temps.spots(), changes: v.changes.spots() }))(await roomValues(host, own.parts)));
    const got = kept && (await both((c) => {
      if (c !== counted) (c.lossSet = set), (c.thermSet = therm), (c.lossRooms = kept);
      return c.losses(stopped);
    }));
    return got ? lossDiff(got.map((f) => new LossBoard(f, unit)) as [LossBoard, LossBoard]) : null;
  }
  if (which === 'ceilings') {
    // 두 판에 같은 판의 크기를 쓴다. 행거는 제 표에서 견준다
    const { hangs: _, ...set } = counted.ceilingSet ?? readCeiling();
    const got = await both((c) => ((c.ceilingSet = set), c.ceilings(stopped)));
    return got && ceilingDiff(got.map((f) => new CeilingBoard(f, unit)) as [CeilingBoard, CeilingBoard]);
  }
  if (which === 'courses') {
    // 두 판을 같은 크기와 놓는 법으로 나눈다
    const set = counted.courseSet ?? readCourses();
    const got = await both((c) => ((c.courseSet = set), c.courses(stopped)));
    return got && courseDiff(got.map((f) => new CourseBoard(f, unit)) as [CourseBoard, CourseBoard], pairs);
  }
  if (which === 'fires') {
    // 두 판의 등급을 같은 법으로 읽는다
    const set = counted.fireSet ?? readFire();
    const names = counted.fireNames;
    const got = await both((c) => ((c.fireSet = set), (c.fireNames = names), c.fires(stopped)));
    return got && fireDiff(got.map((f) => new FireBoard(f, unit, [], (text) => readRating(text, set))) as [FireBoard, FireBoard]);
  }
  if (which === 'plan') {
    const plan = counted.planning;
    const book = counted.prices ?? readPrices();
    const got = plan && (await both(async (c, h) => {
      if (c !== counted) c.moldSet = counted.moldSet;
      return ((f) => f && new PlanBoard(f, unit, book))(await plannedIn(h, c, stopped, plan));
    }));
    return got ? planDiff(...got, book.cash) : null;
  }
  if (which === 'holes') {
    // 두 판에 같은 여유와 묶는 거리를 쓴다
    const set = counted.holeSet ?? readHoles();
    const got = await both(async (c, h) => ((m) => m && { board: 'why' in m ? null : m.board })(await holesMade(await c.holes(stopped), unit, set, h.over, stopped)));
    return got && holeDiff(got[0].board, got[1].board, pairs);
  }
  const got = await both((c) => c.interiors(stopped));
  if (!got) return null;
  const views: NonNullable<Compared['views']> = new Map();
  for (const [id, now] of got[0].of) {
    const steps = viewTraces(now, got[1].of.get(pairs.get(id) ?? -1), rev.changed);
    for (let s = steps.next(); ; s = steps.next()) {
      if (!s.done) continue;
      for (const [view, how] of s.value) views.set(viewKey(now, view), { view, ...how });
      break;
    }
  }
  return { changes: [], renamed: [], views };
}

/** 구멍 도면(100차): 같은 부재를 같은 관이 지나는 구멍끼리, 여럿이면 가까운 것끼리 견준다. 그림마다 달라진 구멍을 한 줄에 적는다. 번호만 밀린 것은 달라진 것이 아니다 */
function holeDiff(now: HoleBoard | null, was: HoleBoard | null, pairs: ReadonlyMap<ExpressId, ExpressId>): Compared {
  const said = (b: HoleBoard, x: HoleItem): [name: string, value: string][] => [['구멍 크기', b.sizeOf(x)], ['자리', b.placeOf(x).join(' · ')], ...(x.slab ? [] : [['층 바닥에서 가운데', b.level(x.mid)] as [string, string]]), ['구멍 상태', b.stateOf(x)], ['구멍 요청', b.askText(x)]];
  const key = (part: ExpressId | undefined, runs: readonly (ExpressId | undefined)[]): string => `${part ?? ''}|${[...runs].map((r) => r ?? 0).sort((a, b) => a - b).join()}`;
  const old = new Map<string, HoleItem[]>();
  for (const x of was?.made.items ?? []) ((k) => old.get(k)?.push(x) ?? old.set(k, [x]))(key(x.member, pipesIn(was!.found, x)));
  const cells = new Map<string, { what: string; list: string[] }>();
  const put = (x: HoleItem, text: string): void => {
    const cell = x.cell.startsWith('plan') ? now!.planName(now!.made.plans.find((p) => `plan ${p.key}` === x.cell)!) : now!.titleOf(now!.made.views.find((v) => v.no === x.cell)!);
    (cells.get(x.cell) ?? cells.set(x.cell, { what: cell, list: [] }).get(x.cell)!).list.push(text);
  };
  const left = new Set(was?.made.items);
  const far = (a: HoleItem, b: HoleItem): number => Math.hypot(...a.at.map((v, k) => v - b.at[k]!));
  for (const x of now?.made.items ?? []) {
    const own = (old.get(key(pairs.get(x.member), pipesIn(now!.found, x).map((id) => pairs.get(id)))) ?? []).filter((y) => left.has(y)).sort((a, b) => far(x, a) - far(x, b))[0];
    if (!own) {
      put(x, `${x.no} ${uiText('더해진 것')}: ${now!.sizeOf(x)}`);
      continue;
    }
    left.delete(own);
    const [a, b] = [said(was!, own), said(now!, x)];
    const list = b.flatMap(([name, v], i) => (a[i]?.[1] === v ? [] : [`${uiText(name)} ${a[i]?.[1] || '-'} → ${v || '-'}`]));
    if (list.length) put(x, `${x.no} ${list.join(', ')}`);
  }
  const gone = [...left].map((x) => ({ what: `${uiText('빠진 구멍')} ${[x.floor?.name, was!.whereOf(x)].filter(Boolean).join(' · ')}`, how: [was!.sizeOf(x), ...was!.placeOf(x), ...(x.slab ? [] : [`${uiText('층 바닥에서 가운데')} ${was!.level(x.mid)}`])].join(' · ') }));
  return { changes: [...[...cells].map(([k, { what, list }]) => ({ key: k, what, how: list.join(' · ') })), ...gone], renamed: [] };
}

/** 방화구획도(106차): 새로 뚫린 데와 막힌 데(갈래와 부재의 이름과 두 방의 번호로 짝짓는다), 방들이 달라진 구획. 구획은 이름이 아니라 거기 든 방으로 짝짓는다: 번호는 앞의 구획이 하나 늘면 밀린다 */
function fireDiff([now, was]: readonly [FireBoard, FireBoard]): Compared {
  const spots = (b: FireBoard): string[] => b.lines.map(({ b: x }) => [b.kind(x), x.ids[0] ? b.name(x.ids[0]) : '', [x.a, x.b].map((i) => b.room(i)).sort().join(' - '), b.why(x)].filter(Boolean).join(' · '));
  const parts = (b: FireBoard): string[] => b.found.solved.parts.map((p) => `${p.rooms.map((i) => b.room(i)).sort().join(', ')} ${fmtNum(Number(p.area.toFixed(2)))} m²`);
  const diff = (of: (b: FireBoard) => string[], what: string): Compared['changes'] => {
    const old = of(was);
    const added = of(now).filter((s) => ((i) => (i < 0 ? true : (old.splice(i, 1), false)))(old.indexOf(s)));
    const how = [...added.map((s) => `${uiText('더해진 것')}: ${s}`), ...old.map((s) => `${uiText('빠진 것')}: ${s}`)];
    return how.length ? [{ key: what, what, how: how.join(' · ') }] : [];
  };
  return { changes: [...diff(spots, uiText('구획의 뚫린 데')), ...diff(parts, uiText('방화구획'))], renamed: [] };
}
/** 열손실 표(107차): 같은 온도와 환기로 셈한 두 판의 방끼리(층과 번호와 이름). 합이 1 W 넘게 달라진 방과, 더해지고 빠진 방 */
function lossDiff([now, was]: readonly [LossBoard, LossBoard]): Compared {
  const old = new Map(was.totals().map((r) => [r.key, r]));
  const say = (v: number | undefined): string => (v === undefined ? '-' : `${wattText(v)} W`);
  const list = now.totals().flatMap((r) => {
    const o = old.get(r.key);
    old.delete(r.key);
    if (!o) return [`${uiText('더해진 것')}: ${r.name} ${say(r.total)}`];
    return (r.total === undefined) !== (o.total === undefined) || Math.abs((r.total ?? 0) - (o.total ?? 0)) >= 1 ? [`${r.name}: ${say(o.total)} → ${say(r.total)}`] : [];
  });
  for (const o of old.values()) list.push(`${uiText('빠진 것')}: ${o.name} ${say(o.total)}`);
  const what = uiText('방마다의 열손실');
  return { changes: list.length ? [{ key: what, what, how: list.join(' · ') }] : [], renamed: [] };
}
/** 천장도(108차): 두 판의 방끼리(층과 번호와 이름). 천장의 높이나 재료, 달린 것의 수, 드러난 덕트와 배관이 달라진 방과, 더해지고 빠진 방 */
function ceilingDiff([now, was]: readonly [CeilingBoard, CeilingBoard]): Compared {
  const old = new Map(was.totals().map((r) => [r.key, r]));
  const say = (l: readonly string[]): string => l.join(', ') || '-';
  const list = now.totals().flatMap((r) => {
    const o = old.get(r.key);
    old.delete(r.key);
    if (!o) return [`${uiText('더해진 것')}: ${r.name} ${say(r.ceilings)}`];
    // 넓이의 차례는 조금만 바뀌어도 뒤집힌다: 달라진 것만 견준다
    const how = (['ceilings', 'fixtures', 'exposed'] as const).flatMap((k) => ((a, b) => (a.length || b.length ? [`${say(a)} → ${say(b)}`] : []))(o[k].filter((s) => !r[k].includes(s)), r[k].filter((s) => !o[k].includes(s))));
    return how.length ? [`${r.name}: ${how.join(', ')}`] : [];
  });
  for (const o of old.values()) list.push(`${uiText('빠진 것')}: ${o.name} ${say(o.ceilings)}`);
  const what = uiText('방마다의 천장');
  return { changes: list.length ? [{ key: what, what, how: list.join(' · ') }] : [], renamed: [] };
}
/** 벽 나눔도(109차): 같은 값으로 나눈 두 판의 같은 벽끼리(층마다). 장수와 스터드의 수가 달라진 벽과, 더해지고 빠진 벽 */
function courseDiff([now, was]: readonly [CourseBoard, CourseBoard], pairs: ReadonlyMap<ExpressId, ExpressId>): Compared {
  const old = new Map(was.totals().map((r) => [`${r.id} ${r.floor}`, r]));
  const list = now.totals().flatMap((r) => {
    const key = `${pairs.get(r.id) ?? -1} ${r.floor}`;
    const o = old.get(key);
    old.delete(key);
    return !o ? [`${uiText('더해진 것')}: ${r.name} ${r.text}`] : o.text === r.text ? [] : [`${r.name}: ${o.text} → ${r.text}`];
  });
  for (const o of old.values()) list.push(`${uiText('빠진 것')}: ${o.name} ${o.text}`);
  const what = uiText('벽마다의 나눔');
  return { changes: list.length ? [{ key: what, what, how: list.join(' · ') }] : [], renamed: [] };
}
/** 열관류율 표(104차): 같은 값으로 낸 두 판의 부위끼리(번호 · 부위 · 닿는 데). 넓이와 열관류율이 달라진 것과, 더해지고 빠진 부위 */
function thermDiff(now: ThermsFound, was: ThermsFound): Compared {
  const keyOf = (k: ThermsFound['kinds'][number]): string => `${k.key} ${k.part} ${k.cold}`;
  const old = new Map(was.kinds.map((k) => [keyOf(k), k]));
  const nameOf = (k: ThermsFound['kinds'][number]): string => `${stackText(k.name)} ${uiText(PART_WORDS[k.part])}(${uiText(COLD_WORDS[k.cold])})`;
  const m2 = (v: number): string => `${fmtNum(Number(v.toFixed(2)))} m²`;
  const u = (v: number | undefined): string => (v === undefined ? '-' : uText(v));
  const list = now.kinds.flatMap((k) => {
    const o = old.get(keyOf(k));
    old.delete(keyOf(k));
    if (!o) return [`${uiText('더해진 것')}: ${nameOf(k)} ${m2(k.area)}`];
    const how = [...(Math.abs(k.area - o.area) > 0.005 ? [`${m2(o.area)} → ${m2(k.area)}`] : []), ...(u(k.solved.u) === u(o.solved.u) ? [] : [`${uiText('열관류율')} ${u(o.solved.u)} → ${u(k.solved.u)}`])];
    return how.length ? [`${nameOf(k)}: ${how.join(', ')}`] : [];
  });
  for (const o of old.values()) list.push(`${uiText('빠진 것')}: ${nameOf(o)} ${m2(o.area)}`);
  const what = uiText('부위마다의 열관류율');
  return { changes: list.length ? [{ key: what, what, how: list.join(' · ') }] : [], renamed: [] };
}

/** 물매와 고이는 자리(114차): 층과 그 층에서의 차례가 같은 지붕끼리, 드레인은 이름과 차례가 같은 것끼리. 넓이와 고이는 깊이나 부피가 달라진 것. 떨어질 수 있는 가장자리(115차)는 층과 갈래가 같은 것끼리 수와 길이와 높이, 바퀴로 갈 수 있는 길(116차)은 방마다의 결과와 막는 것 */
function totalsDiff(title: string, now: Pick<RainBoard, 'totals'>, was: Pick<RainBoard, 'totals'>): Compared {
  const old = new Map(was.totals().map((r) => [r.key, r]));
  const list = now.totals().flatMap((r) => {
    const o = old.get(r.key);
    old.delete(r.key);
    return !o ? [`${uiText('더해진 것')}: ${r.name} (${r.text})`] : o.text === r.text ? [] : [`${r.name}: ${o.text} → ${r.text}`];
  });
  for (const o of old.values()) list.push(`${uiText('빠진 것')}: ${o.name} (${o.text})`);
  const what = uiText(title);
  return { changes: list.length ? [{ key: what, what, how: list.join(' · ') }] : [], renamed: [] };
}

/** 결로 보기(113차): 번호와 부위와 켜가 같은 것끼리. 맺히는 데나 안쪽 표면의 온도나 가장 많이 쌓인 양이 달라진 것과, 더해지고 빠진 부위 */
function dewDiff(now: DewBoard, was: DewBoard): Compared {
  const old = new Map(was.parts.map((p) => [p.key, p]));
  const say = (b: DewBoard, p: DewPart): string => {
    const s = p.solved;
    const sum = b.places(p).reduce((v, x) => v + x.value, 0) * 1000;
    return [uiText(DAMP_WORDS[dampIn(p)]), ...(s ? [`${fmtNum(Number(s.moments[s.worst]!.t.at(-1)!.toFixed(1)))} °C`] : []), ...(sum > 0.005 ? [`${fmtNum(Number(sum.toFixed(2)))} ${s?.year ? 'g/m²' : 'g/(m²·d)'}`] : [])].join(', ');
  };
  const nameOf = (p: DewPart): string => `${uiText(PART_WORDS[p.part])} ${stackText(p.name)}`;
  const list = now.parts.flatMap((p) => {
    const o = old.get(p.key);
    old.delete(p.key);
    const [a, b] = [o && say(was, o), say(now, p)];
    return a === undefined ? [`${uiText('더해진 것')}: ${nameOf(p)} (${b})`] : a === b ? [] : [`${nameOf(p)}: ${a} → ${b}`];
  });
  for (const o of old.values()) list.push(`${uiText('빠진 것')}: ${nameOf(o)} (${say(was, o)})`);
  // 창과 문과 유리벽의 겉(120차). 번호와 조각이 같고 열관류율이 다른 것은 차례로 견준다
  const panes = (b: DewBoard): Map<string, string> => {
    const out = new Map<string, string>();
    for (const p of b.panes) {
      const name = `${paneName(p)} ${stackText(p.mark)}`;
      const text = [paneText(p, b.found.monthly), ...(p.face ? [`${fmtNum(Number(p.face.t[p.face.worst]!.toFixed(1)))} °C`] : [])].join(', ');
      out.set(name, out.has(name) ? `${out.get(name)!} / ${text}` : text);
    }
    return out;
  };
  const [mine, theirs] = [panes(now), panes(was)];
  for (const name of new Set([...mine.keys(), ...theirs.keys()])) {
    const [a, b] = [theirs.get(name), mine.get(name)];
    if (a !== b) list.push(a === undefined ? `${uiText('더해진 것')}: ${name} (${b})` : b === undefined ? `${uiText('빠진 것')}: ${name} (${a})` : `${name}: ${a} → ${b}`);
  }
  const what = uiText('부위마다의 결로');
  return { changes: list.length ? [{ key: what, what, how: list.join(' · ') }] : [], renamed: [] };
}

/** 공정표(102차): 같은 일정과 규칙으로 두 판을 이은 것끼리. 파일에 든 일이면 판마다 제 파일의 날이라 달라진 날도 적는다. 칸은 막대 그림 하나와 주마다의 표 하나다 */
function planDiff(now: PlanBoard, was: PlanBoard, cash?: Cash): Compared {
  const days = (t: Task): string => (t.start === undefined && t.end === undefined ? '-' : `${t.start === undefined ? '?' : dayText(t.start)} ~ ${t.end === undefined ? '?' : dayText(t.end)}`);
  const old = new Map(was.found.plan.tasks.map((t) => [t.id, t]));
  const moved = now.found.plan.tasks.flatMap((t) => {
    const o = old.get(t.id);
    old.delete(t.id);
    return !o ? [`${uiText('더해진 것')}: ${t.name} ${days(t)}`] : days(o) === days(t) ? [] : [`${t.name}: ${days(o)} → ${days(t)}`];
  });
  for (const t of old.values()) moved.push(`${uiText('빠진 것')}: ${t.name} ${days(t)}`);
  const sides = [now, was].map((b) => b.weeks.map((w): BillSide => ({ key: String(w.day), name: b.weekName(w.day), amounts: [[uiText('끝나는 부재'), w.built], [`${uiText('콘크리트')} (${b.units.volume.symbol})`, w.concrete], [`${uiText('거푸집')} (${b.units.area.symbol})`, w.mold], ...(w.removed ? [[uiText('철거하는 부재'), w.removed] as [string, number]] : [])], cost: w.cost })));
  const list = billDiff(sides[0]!, sides[1]!, cash).changes.map((c) => `${c.what}: ${c.how}`);
  const one = (key: string, there: boolean, what: string, l: readonly string[]): TableChange[] => (l.length ? [{ ...(there ? { key } : {}), what, how: l.join(' · ') }] : []);
  return { changes: [...one('bars', !!now.found.range, uiText('일정'), moved), ...one(uiText('주마다의 물량'), now.weeks.length > 0, uiText('주마다의 물량'), list)], renamed: [] };
}

/** 설계 점검표(97차): 층마다 한 칸이다. 새로 넘은 것과 풀린 것, 그 밖에 값이 달라진 것을 그 층의 줄에 적는다. 나가는 길은 두 판 모두 파일에서 안 목적지로 본다 */
function checkDiff(got: [ChecksFound, ChecksFound] | null, set: CheckSet, unit: ModelIndexData['lengthUnit'], pairs: ReadonlyMap<ExpressId, ExpressId>): Compared | null {
  if (!got) return null;
  const [now, was] = got.map((f) => new CheckBoard(f, unit, set)) as [CheckBoard, CheckBoard];
  const old = new Map([...got[1].rooms, ...got[1].stairs].map((r) => [r.id, r]));
  // 층의 줄은 짝인 방이 든 층의 것과 견준다
  const levels = new Map(got[1].floors.map((r) => [r.floor!.key, r]));
  const over = (b: CheckBoard): Map<CheckRow, Set<CheckKind>> => {
    const by = new Map<CheckRow, Set<CheckKind>>();
    for (const l of b.lines) if (l.verdict === 'over') (by.get(l.row) ?? by.set(l.row, new Set()).get(l.row)!).add(l.kind);
    return by;
  };
  const [bad, past] = [over(now), over(was)];
  const said = (b: CheckBoard, r: CheckRow | undefined, k: CheckKind): string => (r?.values[k]?.v ? b.range(k, r.values[k].v) : '-');
  const floors = new Map<string, [rank: number, text: string][]>();
  for (const r of [...got[0].rooms, ...got[0].floors, ...got[0].stairs]) {
    const own = old.get(pairs.get(r.id) ?? -1);
    const o = rowOn(r) === 'floor' ? levels.get(own?.floor?.key ?? '') : own;
    const shown = new Set([...now.kindsOf(rowOn(r)), ...was.kindsOf(rowOn(r))]);
    const list = KINDS.filter((k) => shown.has(k)).flatMap((k): [rank: number, text: string][] => {
      const [a, b] = [said(was, o, k), said(now, r, k)];
      const [x, y] = [!!o && !!past.get(o)?.has(k), !!bad.get(r)?.has(k)];
      if (a === b && x === y) return [];
      const text = `${r.title} ${uiText(CHECKS[k].name)}: ${o ? a : uiText('(없음)')} → ${b}`;
      return [x === y ? [2, text] : y ? [0, `${text} (${uiText('새로 넘음')})`] : [1, `${text} (${uiText('풀림')})`]];
    });
    const key = r.stair ? uiText('계단과 경사로') : (r.floor?.name ?? uiText('층 없음'));
    if (list.length) (floors.get(key) ?? floors.set(key, []).get(key)!).push(...list);
  }
  return { changes: [...floors].map(([key, list]) => ({ key, what: key, how: list.sort((p, q) => p[0] - q[0]).map((x) => x[1]).join(' · ') })), renamed: [] };
}

/** 구름 하나의 줄들. was면 옮겨 가고 남은 자리다 */
const itemsOf = (rev: Revision, no: number, rows: readonly number[], was: boolean): Omit<ChangeItem, 'sheet' | 'to'>[] =>
  grouped(rev.rows, rows).map((g, i) => ({ ...(i ? {} : { no }), what: was && g.moved ? `${g.what} ${uiText('(앞 판의 자리)')}` : g.what, how: g.how }));
/** 표의 쪽들에 구름을 두른 것과, 거기서 목록에 적을 줄들. from은 첫 번호, pen은 종이에 놓지 않은 표(DXF)의 글자 */
export function clouded(placed: Placed, got: Compared, rev: Revision, type: Type, k: number, from: number, pen = Sheet.pen(type, placed.scale)): { placed: Placed; items: Omit<ChangeItem, 'sheet' | 'to'>[]; next: number } {
  const items: Omit<ChangeItem, 'sheet' | 'to'>[] = [];
  let next = from;
  const by = new Map(got.changes.flatMap((c) => (c.key === undefined ? [] : [[c.key, c] as const])));
  const named = (c: Cloud): Cloud => ((c.text.text = String(next++)), c);
  const pages = placed.pages.map((p): PlanCut => {
    const clouds: Cloud[] = [];
    const lost: PlanLine[] = [];
    for (const { key, box, at } of p.cells ?? []) {
      const change = by.get(key);
      if (change) {
        clouds.push(named(cloudOn(box.map((v) => v * k) as Box, pen, k, got.aside)));
        items.push({ no: next - 1, what: change.what, how: change.how });
      }
      const view = at && got.views?.get(key);
      if (!view) continue;
      const go = (l: PlanLine): PlanLine => ({ ...l, points: l.points.map((v, i) => v + at[i % 2]!) });
      // 그림의 좌표로. 칸이 좁아 구름을 키우지 않고 글의 자리를 비우기만 하고, 구름과 번호와 파선은 제 칸을 나가지 않는다(92차)
      const texts = spotsOf(p, k).map((b) => b.map((v, i) => v - at[i % 2]! * k) as Box);
      const lines = [...view.view.outline, ...view.view.lines.flatMap((e) => e.lines)].flatMap(({ points: q, closed }) => Array.from({ length: q.length / 2 - (closed ? 0 : 1) }, (_, i) => [q[i * 2]!, q[i * 2 + 1]!, q[(i * 2 + 2) % q.length]!, q[(i * 2 + 3) % q.length]!]).flat());
      const room = box.map((v, i) => (v - at[i % 2]!) * k) as Box;
      const { traces, gone } = confined(view.traces, room, pen.size);
      for (const c of cloudsOver(blobsOf(traces, pen.size), pen, k, texts, lines, room)) {
        clouds.push(named({ ...c, lines: c.lines.map(go), text: { ...c.text, x: c.text.x + at[0], y: c.text.y + at[1] } }));
        lost.push(...cleared(leftIn([c], rev.changed.gone), texts, k).map(go));
        items.push(...itemsOf(rev, next - 1, c.rows, !!c.was));
      }
      // 앞 판의 자리가 칸 밖뿐인 것은 번호 없이 목록에만
      if (gone.length) items.push(...itemsOf(rev, 0, gone, true).map(({ no: _, ...x }) => x));
      lost.push(...cleared(view.lost.flatMap((l) => ((seg) => (seg ? [{ ...l, points: seg.map((v) => v / k) }] : []))(insideBox(l.points as [number, number, number, number], room))), texts, k).map(go));
    }
    return clouds.length || lost.length ? { ...p, clouds, lost } : p;
  });
  for (const c of got.changes) if (c.key === undefined) items.push({ what: c.what, how: c.how });
  return { placed: { ...placed, pages }, items, next };
}

/** 도면마다의 구름에서 목록의 줄들을. 번호는 1부터 */
export function drawnItems(counts: readonly DrawingCounts[], nos: readonly string[], rev: Revision): { items: ChangeItem[]; firsts: number[]; next: number } {
  let next = 1;
  const items: ChangeItem[] = [];
  const firsts = counts.map((c, i) => {
    const first = next;
    for (const { rows, was } of c.clouds ?? []) items.push(...itemsOf(rev, next++, rows, !!was).map((x) => ({ ...x, sheet: nos[i]!, to: i })));
    return first;
  });
  return { items, firsts, next };
}
/** 어느 구름에도 들지 않은 줄들 */
export function unseenItems(rev: Revision, seen: ReadonlySet<number>): ChangeItem[] {
  return grouped(rev.rows, rev.rows.flatMap((_, i) => (seen.has(i) ? [] : [i]))).map(({ what, how }) => ({ sheet: '', what, how }));
}
/** 목록의 쪽들. 용지가 너무 작으면 null */
export function changeSheet(type: Type, paper: Paper, items: readonly ChangeItem[], unseen: readonly ChangeItem[], rev: Revision, renamed: readonly string[]): ChangeSheet | null {
  return ChangeSheet.of(type, paper, items, unseen, [
    `${uiText('견준 앞 판:')} ${rev.name}`,
    ...(renamed.length ? [`${uiText('번호만 바뀌고 내용은 그대로인 종류:')} ${renamed.join(' · ')}`] : []),
    ...rev.notes,
  ]);
}
