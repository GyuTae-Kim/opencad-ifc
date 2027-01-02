/**
 * 「차가 들어가 도는 길(PDF·DXF·CSV·XLSX)」의 창(135차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 모으고 셈하는 것은 drivejobs.ts, 표와 그림은 drivesheet.ts, 넣은 값은 drivebook.ts
 *
 * - 차의 크기와 꺾는 각과 둘 틈과 지나갈 점들을 넣어야 셈한다. 비었으면 무엇이 비었는지 말하고, 크기끼리 어긋나면 그 까닭을 말한다
 * - 길의 평면을 창에 그려 넣은 점들이 어디에 놓였는지 바로 본다. 줄을 누르면 쓸고 가는 자리를 모형에 얹어 본다
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import type { NewIssue } from './bcfview';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import { CarDesk } from './cardesk';
import type { Counted } from './cutjobs';
import { data, h } from './dom';
import { type DriveBad, type DriveLine, type DriveSet, keepDrives, readDrives, routeRows, routeText } from './drivebook';
import type { DrivesFound } from './drivejobs';
import { floorPlan } from './floorplan';
import type { JoineryFloor } from './joinery';
import { DriveBoard, type DriveLineOut, LACK_WORDS, ODD_WORDS, STATE_WORDS } from './drivesheet';
import { fmtCount } from './format';
import { placeBoard } from './joinerydlg';
import { LOSS_PEN } from './losssheet';
import { type DrivePadHost, DrivePad } from './drivepad';
import { loopsIn } from './planarea';
import { widen } from './planbar';
import { type PlanView, svg } from './planview';
import { fileOf } from './plancut';
import { type PourUnit, pourUnit } from './pourbook';
import { uiText } from './screen';
import { Sheet } from './sheet';
import { boxOf } from './shelf';
import './pourpad.css';

const MUTE = '해석 기능이 멈춰 벽과 문과 바닥을 묻지 못했습니다. 차의 길을 볼 수 없습니다.';
const BAD_WORDS: Readonly<Record<DriveBad, string>> = { cells: 'X와 Y가 짝이 맞지 않습니다', name: '길의 이름과 층을 넣어 주세요', number: '수를 확인해 주세요', twice: '같은 이름이 앞에 있습니다', few: '점을 둘 이상 넣어 주세요' };

/** 셈한 뒤에 할 말들 */
export function driveTell(board: DriveBoard): string[] {
  const { counts: c } = board;
  const n = fmtCount;
  return [
    ...(c.hit ? [`무엇에 닿는 길이 ${n(c.hit)}개 있습니다. 어디에서 얼마나 닿는지 표에 적었습니다.`] : []),
    ...(c.mirror ? [`몸은 지나가지만 거울이 닿을 수 있는 길이 ${n(c.mirror)}개 있습니다.`] : []),
    ...(c.turn ? [`이 차가 꺾을 수 있는 것보다 급하게 도는 길이 ${n(c.turn)}개 있습니다.`] : []),
    ...(c.tight ? [`닿지는 않지만 넣은 틈이 모자라는 길이 ${n(c.tight)}개 있습니다.`] : []),
    ...(c.unknown ? [`지나가는지 모르는 길이 ${n(c.unknown)}개 있습니다. 까닭을 비고에 적었습니다.`] : []),
    ...(board.found.site.mute.length ? [`해석 기능이 멈춰 묻지 못한 겹친 파일: ${board.found.site.mute.join(' · ')}`] : []),
  ];
}
type Drives = BoardMade & { board: DriveBoard };
/** 셈한 것에서 표를. 만들 것이 없으면 그 까닭 */
export function drivesMade(found: DrivesFound | null, index: Pick<ModelIndexData, 'lengthUnit'>): Drives | { why: string } {
  if (!found) return { why: MUTE };
  if (found.missing.length) return { why: `${uiText('넣지 않은 값이 있어 셈하지 않았습니다:')} ${found.missing.map((k) => uiText(LACK_WORDS[k])).join(' · ')}` };
  if (found.odd) return { why: uiText(ODD_WORDS[found.odd]) };
  const board = new DriveBoard(found, index.lengthUnit);
  const feet = Sheet.feet(index.lengthUnit.toMetre);
  return {
    board, pen: LOSS_PEN, count: `길 ${fmtCount(board.lines.length)}개 가운데 ${fmtCount(board.counts.ok)}개가 넣은 틈을 두고 지나갑니다.`,
    notes: driveTell(board), place: (type, ask) => placeBoard(board, type, ask, feet, feet ? [48, 192, 96] : [50, 200, 100]),
  };
}
/** 도면 묶음에 넣을 표 */
export const driveBound = async (counted: Counted, index: Pick<ModelIndexData, 'lengthUnit'>, stopped: () => boolean): Promise<Drives | { why: string }> => drivesMade(await counted.drives(stopped), index);

/** 넣은 틈을 두고 지나간다고 하지 못한 길마다의 이슈 */
export const driveIssues = (board: DriveBoard, guids: ReadonlyMap<ExpressId, string>): NewIssue[] =>
  board.lines.filter((l) => l.state !== 'ok').map((l) => {
    const guid = guids.get(board.owner(l)) ?? '';
    const { shift } = board.found.site;
    return {
      title: [uiText('차가 들어가 도는 길'), uiText(STATE_WORDS[l.state]), l.line.name].join(' · '),
      description: [...l.marks.map((m) => `${m.no} ${board.told(m)}`), board.why(l), guid ? `GlobalId ${guid}` : ''].filter(Boolean).join('\n'), guid,
      box: board.bounds(l).map((v, i) => v + (i < 3 ? -0.5 : 0.5) + shift[(i % 3) as 0 | 1 | 2]), image: null,
    };
  });

interface Tools extends Omit<DrivePadHost, 'put' | 'follow'> {
  solve(set: DriveSet): void;
  /** 이 길 하나만 셈해 평면에 그린다(옮기는 동안) */
  follow(l: DriveLine): void;
  show?: ((l: DriveLineOut) => void) | undefined;
  issue?: (() => Promise<string>) | undefined;
}
/** 값을 넣는 칸들과 길의 평면과 길마다의 결과 */
class DriveDesk extends CarDesk {
  private readonly pad: DrivePad;
  private readonly lines = h('div', { class: 'leaf-list walk-list' });
  private readonly list: HTMLElement;
  constructor(private readonly set: DriveSet, unit: PourUnit, private readonly to: Tools) {
    super(set, unit);
    const u = uiText;
    const put = (list: DriveLine[]): void => {
      if (list.length) set.routes = list;
      else delete set.routes;
    };
    const routes = this.rows<DriveLine>({
      label: `${u('지나갈 점들')} (${unit.long})`, rows: 3, help: 'drive-routes', hint: `${u('들어오는 길')} | B1 | ${unit.m !== 1 ? '0 | 0 | 40 | 0 | 40 | 30' : '0 | 0 | 12 | 0 | 12 | 9'}`, value: routeText(set.routes, unit.m),
      read: (text) => ((got) => (Array.isArray(got) ? got : { line: got.line, why: BAD_WORDS[got.why] }))(routeRows(text, unit.m)),
      put: (got) => {
        put(got);
        this.pad.show(got);
      },
    });
    this.pad = new DrivePad(unit, { ...to, put: (list) => {
      put(list);
      routes.write(routeText(set.routes, unit.m));
      this.keep();
    } });
    this.pad.show(set.routes ?? []);
    this.list = this.group('길마다의 결과', to.show ? '줄을 누르면 이 창을 닫고 차가 쓸고 가는 자리와 걸리는 데를 모형에 얹어 봅니다.' : '', true, this.lines, ...(to.issue ? [h('div', { class: 'acts' }, this.sender(to.issue))] : []));
    this.el.append(
      ...this.measures(true),
      h('details', { class: 'groups', open: '' }, h('summary', {}, '지나갈 점'),
        h('p', { class: 'hint', id: 'drive-routes' }, '한 줄에 길 하나씩 「이름 | 층 | X | Y | X | Y …」로 넣으세요. X와 Y는 파일의 좌표이고, 층에는 층의 이름이나 시작하는 바닥의 높이를 적습니다. 앞바퀴 축의 가운데가 이 점들을 잇는 길을 따라갑니다. 마지막 점은 앞바퀴가 서는 데입니다. 아래 평면을 눌러 놓아도 됩니다. 뒤로 대는 것은 「주차 칸마다 댈 수 있는지」에서 봅니다.'),
        routes.el, this.pad.el, this.skip(u('주차한 차, 바퀴막이'))),
      this.told, this.list,
    );
    this.show(null);
  }
  protected save(): boolean {
    const kept = keepDrives(this.set);
    this.to.solve(structuredClone(this.set));
    return kept;
  }
  show(board: DriveBoard | null): void {
    this.list.hidden = !board;
    this.lines.replaceChildren(...(board?.lines ?? []).map((l) => {
      const el = h('button', { type: 'button', class: 'walk-row', ...(this.to.show && l.swept ? {} : { disabled: true }) }, data(`${l.no} · ${l.line.name}`), h('span', {}, uiText(STATE_WORDS[l.state])), h('span', { class: 'sub', translate: 'no' }, board!.line(l)));
      el.addEventListener('click', () => this.to.show?.(l));
      return el;
    }));
    this.trace(board);
  }
  /** 쓸고 가는 자리와 걸리는 데를 점을 놓는 평면에. 옮기는 동안에는 그 길 하나만이다 */
  trace(board: DriveBoard | null, all = true): void {
    this.pad.paint((view) => (board?.lines ?? []).flatMap((l) => (l.swept && l.drive ? traced(board!, l, view, all) : [])));
  }
}
/** 길 하나의 그림 */
function traced(board: DriveBoard, l: DriveLineOut, view: PlanView, all: boolean): SVGElement[] {
  const [drive, swept] = [l.drive!, l.swept!];
  const count = Math.max(1, Math.ceil(drive.long / 0.2));
  const way = (of: 'front' | 'rear'): string => view.path(Array.from({ length: count + 1 }, (_, i) => drive.pose((drive.long * i) / count)[of]).flat());
  const u = view.px;
  const line = (d: string, cls: string): SVGElement => svg('path', { d, class: `${cls} thin`, 'fill-rule': 'evenodd' });
  // 다른 층까지 이어지는 길은 그 층의 것도 둘레만
  const own = boxOf(swept.area);
  const walls = all && l.floors.length > 1 ? board.near(l, [own[0] - 2, own[1] - 2, own[2] + 2, own[3] + 2]) : [];
  return [
    ...walls.map((w) => line(loopsIn(w.segs).map((p) => view.path(p, true)).join(''), 'drive-wall')),
    line(loopsIn(swept.area).map((p) => view.path(p, true)).join(''), 'drive-area'), line(way('front'), 'drive-way'), line(way('rear'), 'drive-rear dash'),
    ...[0, drive.long].map((s) => line(view.path(board.corners(drive.pose(s)).flat(), true), 'drive-car')),
    ...l.marks.filter((m) => m.bad || m.need !== undefined).map((m) => (([x, y]) => line(`M${(x - 6 * u).toFixed(3)} ${(y - 6 * u).toFixed(3)}L${(x + 6 * u).toFixed(3)} ${(y + 6 * u).toFixed(3)}M${(x - 6 * u).toFixed(3)} ${(y + 6 * u).toFixed(3)}L${(x + 6 * u).toFixed(3)} ${(y - 6 * u).toFixed(3)}`, m.bad ? 'drive-hit' : 'drive-near'))(view.put([m.at[0], m.at[1]]))),
  ];
}

/** 표가 없을 때: 그 까닭만 */
const blank = (empty: string): BoardMade => ({ count: '', notes: [], empty, place: () => null as never, board: { width: () => 1, lay: function* () { yield; return null; }, csv: () => [] } });
/** 창을 연다 */
export function saveDrives(app: BoardApp): void {
  const { index } = app;
  boardDialog(app, {
    title: '차가 들어가 도는 길',
    table: '차가 들어가 도는 길',
    which: 'drives',
    tail: 'car-path',
    hint: '주차장과 차로와 경사로에서, 넣은 크기의 차가 넣은 점들을 따라갈 때 쓸고 가는 자리를 그리고, 기둥과 벽과 난간과 문까지 남는 거리와 보와 배관과 문의 밑까지의 높이를 냅니다. 뒷바퀴가 안쪽으로 드는 것과 앞으로 나온 귀가 바깥으로 나가는 것까지 봅니다. 길을 스스로 찾지는 않습니다. 걸리면 어디에서 얼마나 걸리는지 말합니다.',
    early: '형상을 다 만든 뒤에 차의 길을 볼 수 있습니다.',
    busy: '벽과 기둥과 문과 바닥을 모으는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '차가 들어가 도는 길 CSV를 저장했습니다.', dxf: '차가 들어가 도는 길 DXF를 저장했습니다.', pdf: '차가 들어가 도는 길 PDF를 저장했습니다.' },
    scaled: true,
    find: async (host, stopped, counted) => {
      if (!(await counted.drivable(stopped))) return { why: MUTE };
      const set = structuredClone(counted.driveSet ?? readDrives());
      let now = await counted.drives(stopped);
      let turn = 0;
      let board: DriveBoard | null = null;
      // 값이 비었어도 넣을 수 있게 칸은 남긴다
      const made = (): BoardMade => ((m) => {
        board = 'why' in m ? null : m.board;
        return 'why' in m ? blank(m.why) : m;
      })(drivesMade(now, index));
      const first = made();
      const storeys = new Set(index.storeys.map((s) => s.id));
      const site = (await counted.drivable(stopped))!;
      const { drivesOf, floorOfLine } = await import('./drivejobs');
      const ground = { floors: site.floors, shift: site.shift, plan: (f: JoineryFloor) => floorPlan(site, f.z, stopped), floorOf: (l: DriveLine) => floorOfLine(site, l) };
      /** 옮기는 동안의 셈: 하나가 끝나면 그때의 마지막 자리로 다시 */
      let [last, tracing]: [DriveLine | null, boolean] = [null, false];
      const trace = async (desk: DriveDesk): Promise<void> => {
        tracing = true;
        while (last) {
          const [one, mine] = [structuredClone(last), turn];
          last = null;
          const found = await drivesOf(site, { ...set, routes: [one] }, () => stopped() || mine !== turn);
          if (found?.rows && mine === turn && !stopped()) desk.trace(new DriveBoard(found, index.lengthUnit), false);
        }
        tracing = false;
      };
      const panel: BoardMade['panel'] = (redo, close) => {
        const desk = new DriveDesk(set, pourUnit(index.lengthUnit.toMetre), {
          solve: (next) => {
            counted.driveSet = next;
            const mine = ++turn;
            const stale = (): boolean => stopped() || mine !== turn;
            void counted.drives(stale).then((found) => {
              if (stale()) return;
              now = found;
              redo(made());
              desk.show(board);
            });
          },
          ...ground, follow: (l) => {
            last = l;
            if (!tracing) void trace(desk);
          },
          show: app.route && ((l) => {
            const wires = board!.wires(l);
            const label = [`${l.no} ${l.line.name}`, uiText(STATE_WORDS[l.state]), board!.line(l)].join(' · ');
            const own = Number((l.floors[0] ?? l.floor)?.key);
            close();
            if (app.stage) widen(app.stage);
            if (wires) app.route!({ ...(storeys.has(own) ? { storey: own } : {}), label, words: ['차의 길:', '길 지우기'], line: { id: 'way', positions: wires.positions, origin: wires.origin!, color: l.state === 'ok' ? [0.07, 0.55, 0.3, 1] : [0.8, 0.15, 0.1, 1], width: 3, fit: false } });
          }),
          issue: app.issues && (async () => {
            if (!board) return '';
            const own = board;
            const ids = [...new Set(own.lines.filter((l) => l.state !== 'ok').map(own.owner))].filter((id) => id && !fileOf(id));
            const got = ids.length ? await host.client.query<string[]>({ q: 'guids', ids: Uint32Array.from(ids) }) : [];
            const list = driveIssues(own, new Map(ids.map((id, i) => [id, got[i] ?? ''])));
            if (!list.length) return '이슈로 보낼 것이 없습니다.';
            const n = await app.issues!(list, '');
            return n ? `${fmtCount(n)}건을 새 이슈로 적었습니다. 「이슈」 탭에서 BCF 파일로 저장하세요.` : '모두 이미 이슈로 적혀 있습니다.';
          }),
        });
        desk.show(board);
        return desk.el;
      };
      return { ...first, panel };
    },
  });
}
