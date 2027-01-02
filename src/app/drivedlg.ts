/**
 * 「차가 들어가 도는 길(PDF·DXF·CSV·XLSX)」의 창(135차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 모으고 셈하는 것은 drivejobs.ts, 표와 그림은 drivesheet.ts, 넣은 값은 drivebook.ts
 *
 * - 차의 크기와 꺾는 각과 둘 틈과 지나갈 점들을 넣어야 셈한다. 비었으면 무엇이 비었는지 말하고, 크기끼리 어긋나면 그 까닭을 말한다
 * - 길의 평면을 창에 그려 넣은 점들이 어디에 놓였는지 바로 본다. 줄을 누르면 쓸고 가는 자리를 모형에 얹어 본다
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import type { NewIssue } from './bcfview';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import type { Counted } from './cutjobs';
import { data, h } from './dom';
import { DRIVE_MUST, DRIVE_RANGE, type DriveBad, type DriveMiss, type DriveNumber, type DriveSet, keepDrives, readDrives, routeRows, routeText } from './drivebook';
import type { DrivesFound } from './drivejobs';
import { DRIVE_WORDS, DriveBoard, type DriveLineOut, LACK_WORDS, ODD_WORDS, STATE_WORDS } from './drivesheet';
import { fmtCount, fmtNum, readNumber } from './format';
import { placeBoard } from './joinerydlg';
import { LOSS_PEN } from './losssheet';
import { loopsIn } from './planarea';
import { widen } from './planbar';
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

const svg = (tag: string, attrs: Readonly<Record<string, string | number>>): SVGElement => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
};
interface Tools {
  solve(set: DriveSet): void;
  show?: ((l: DriveLineOut) => void) | undefined;
  issue?: (() => Promise<string>) | undefined;
}
/** 값을 넣는 칸들과 길의 평면과 길마다의 결과 */
class DriveDesk {
  readonly el = h('div', {});
  private readonly told = h('p', { class: 'note', role: 'status' });
  /** 틀려서 쓰지 않은 칸과 그 까닭: 다른 칸을 고쳐도 남는다 */
  private readonly wrong = new Map<string, string>();
  private readonly view = svg('svg', { class: 'pour-plan', role: 'img' }) as SVGSVGElement;
  private readonly lines = h('div', { class: 'leaf-list walk-list' });
  private readonly list: HTMLElement;
  private readonly small: { name: string; m: number };
  constructor(private readonly set: DriveSet, unit: PourUnit, private readonly to: Tools) {
    const u = uiText;
    const feet = unit.m !== 1;
    this.small = feet ? { name: 'in', m: 0.0254 } : { name: 'mm', m: 1e-3 };
    const send = h('button', { type: 'button', class: 'mini' }, '이슈로 보내기');
    send.addEventListener('click', () => {
      send.disabled = true;
      void to.issue!().catch(() => '이슈로 보내지 못했습니다.').then((s) => {
        this.told.replaceChildren(h('span', {}, s));
        send.disabled = false;
      });
    });
    const routes = h('textarea', { rows: 3, spellcheck: 'false', autocomplete: 'off', class: 'dew-rooms', 'aria-describedby': 'drive-routes', placeholder: feet ? `${u('들어오는 길')} | B1 | 0 | 0 | 40 | 0 | 40 | 30` : `${u('들어오는 길')} | B1 | 0 | 0 | 12 | 0 | 12 | 9` });
    const label = `${u('지나갈 점들')} (${unit.long})`;
    let was = (routes.value = routeText(set.routes, unit.m));
    routes.addEventListener('change', () => {
      if (routes.value === was) return;
      const got = routeRows(routes.value, unit.m);
      const bad = !Array.isArray(got);
      bad ? routes.setAttribute('aria-invalid', 'true') : routes.removeAttribute('aria-invalid');
      if (bad) return this.refuse(label, `${u('읽지 못한 줄')} ${fmtCount((got as DriveMiss).line)}: ${u(BAD_WORDS[(got as DriveMiss).why])}`);
      this.wrong.delete(label);
      was = routes.value;
      if (got.length) set.routes = got;
      else delete set.routes;
      this.keep();
    });
    const fields = (...keys: DriveNumber[]): HTMLElement => h('div', { class: 'mold-list' }, ...keys.map((k) => this.field(k)));
    this.view.setAttribute('aria-label', u('넣은 점들을 잇는 길과 차가 쓸고 가는 자리'));
    this.list = h('details', { class: 'groups', open: '' }, h('summary', {}, '길마다의 결과'), ...(to.show ? [h('p', { class: 'hint' }, '줄을 누르면 이 창을 닫고 차가 쓸고 가는 자리와 걸리는 데를 모형에 얹어 봅니다.')] : []), this.lines, this.view, ...(to.issue ? [h('div', { class: 'acts' }, send)] : []));
    this.el.append(
      h('details', { class: 'groups', open: '' }, h('summary', {}, '차의 크기'),
        h('p', { class: 'hint' }, '차의 제원표를 보고 넣으세요. 앱은 이 값들을 정하지 않습니다. 값은 이 브라우저에만 저장하고, 다른 파일에서도 씁니다.'),
        fields('long', 'wide', 'mirror', 'high', 'base', 'front')),
      h('details', { class: 'groups', open: '' }, h('summary', {}, '도는 정도'),
        h('p', { class: 'hint' }, '꺾이는 각이나, 회전 반지름과 좌우 바퀴 사이 가운데 하나를 넣으세요. 둘 다 넣으면 덜 꺾는 쪽으로 봅니다. 꺾는 데를 도는 반지름은 앞바퀴 축의 가운데에서 잰 것이고, 비우면 이 차가 돌 수 있는 가장 작은 것입니다.'),
        fields('steer', 'round', 'track', 'arc')),
      h('details', { class: 'groups', open: '' }, h('summary', {}, '둘 틈과 낮은 것'),
        h('p', { class: 'hint' }, '문에서 뺄 값은 문틀과 연 문이 차지하는 만큼이고, 길이 문을 지날 때만 듭니다. 차의 바닥의 높이를 비우면 경사로의 꺾이는 데에서 배가 닿는지 보지 않습니다. 없으면 0을 넣으세요.'),
        fields('side', 'over', 'jamb', 'lintel', 'belly')),
      h('details', { class: 'groups', open: '' }, h('summary', {}, '지나갈 점'),
        h('p', { class: 'hint', id: 'drive-routes' }, '한 줄에 길 하나씩 「이름 | 층 | X | Y | X | Y …」로 넣으세요. X와 Y는 파일의 좌표이고, 층에는 층의 이름이나 시작하는 바닥의 높이를 적습니다. 앞바퀴 축의 가운데가 이 점들을 잇는 길을 따라갑니다. 마지막 점은 앞바퀴가 서는 데입니다. 뒤로 대는 길은 아직 셈하지 않습니다.'),
        h('label', { class: 'field tall' }, h('span', { translate: 'no' }, label), routes),
        this.text('없는 것으로 볼 것의 이름에 든 말', set.skip ?? '', (v) => {
          if (v) set.skip = v;
          else delete set.skip;
          return '';
        }, u('주차한 차, 바퀴막이'))),
      this.told, this.list,
    );
    this.show(null);
  }
  /** 쓰지 않은 칸을 말한다 */
  private refuse(label: string, why: string): void {
    this.wrong.set(label, why);
    this.told.replaceChildren(data([...this.wrong].reverse().map(([k, v]) => `${k} · ${v}`).join(' / ')));
  }
  private keep(): void {
    if (!keepDrives(this.set)) this.told.textContent = uiText('값을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
    else if (this.wrong.size) this.refuse(...[...this.wrong].at(-1)!);
    else this.told.textContent = '';
    this.to.solve(structuredClone(this.set));
  }
  /** 글 칸 하나. put이 글을 주면 넣지 않은 까닭이다. Enter는 창의 저장이 아니라 이 칸을 마치는 것이다 */
  private text(label: string, value: string, put: (v: string) => string, hint = '', tail = ''): HTMLElement {
    const el = h('input', { type: 'text', autocomplete: 'off', placeholder: hint, value });
    let was = value;
    el.addEventListener('change', () => {
      const v = el.value.normalize('NFKC').trim();
      if (v === was) return;
      const bad = put(v);
      bad ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid');
      if (bad) return this.refuse(uiText(label), bad);
      this.wrong.delete(uiText(label));
      was = v;
      this.keep();
    });
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      el.dispatchEvent(new Event('change'));
    });
    return h('label', { class: 'field' }, h('span', {}, label), tail ? h('span', { class: 'limit' }, el, data(tail)) : el);
  }
  private field(key: DriveNumber): HTMLElement {
    const { set, small } = this;
    const [k, tail] = key === 'steer' ? [1, '°'] : [small.m, small.name];
    const must = (DRIVE_MUST as readonly string[]).includes(key) || key === 'steer' || key === 'round' || key === 'track';
    return this.text(DRIVE_WORDS[key], set[key] === undefined ? '' : String(Number((set[key]! / k).toFixed(3))), (v) => {
      const { v: got, note } = v ? readNumber(v, tail) : { v: undefined, note: '' };
      if (v && got === undefined) return uiText(note ?? '수로 넣어 주세요');
      const [lo, hi] = DRIVE_RANGE[key];
      if (got !== undefined && !(got * k >= lo - 1e-9 && got * k <= hi + 1e-9)) return uiText(`${fmtNum(Number((lo / k).toPrecision(4)))} 이상이고 ${fmtNum(Number((hi / k).toPrecision(4)))} 이하여야 합니다`);
      if (got === undefined) delete set[key];
      else set[key] = Number((got * k).toPrecision(12));
      return '';
    }, must ? '' : uiText(key === 'arc' ? '가장 작게' : '비워 둠'), tail);
  }
  show(board: DriveBoard | null): void {
    this.list.hidden = !board;
    this.lines.replaceChildren(...(board?.lines ?? []).map((l) => {
      const el = h('button', { type: 'button', class: 'walk-row', ...(this.to.show && l.swept ? {} : { disabled: true }) }, data(`${l.no} · ${l.line.name}`), h('span', {}, uiText(STATE_WORDS[l.state])), h('span', { class: 'sub', translate: 'no' }, board!.line(l)));
      el.addEventListener('click', () => this.to.show?.(l));
      return el;
    }));
    const drawn = (board?.lines ?? []).filter((l) => l.swept && l.drive);
    this.view.toggleAttribute('hidden', !drawn.length);
    if (!drawn.length || !board) return;
    const own = boxOf(drawn.flatMap((l) => [...l.swept!.area, ...l.marks.flatMap((m) => [m.at[0], m.at[1]])]));
    const pad = 0.06 * Math.max(own[2] - own[0], own[3] - own[1], 1);
    const [x0, y0, x1, y1] = [own[0] - pad, own[1] - pad, own[2] + pad, own[3] + pad];
    const t = Math.max(x1 - x0, y1 - y0) / 100;
    this.view.setAttribute('viewBox', `0 0 ${(x1 - x0).toFixed(3)} ${(y1 - y0).toFixed(3)}`);
    const path = (p: readonly number[], close: boolean): string => p.reduce((s, _, i) => (i % 2 ? s : `${s}${i ? 'L' : 'M'}${(p[i]! - x0).toFixed(3)} ${(y1 - p[i + 1]!).toFixed(3)}`), '') + (close ? 'Z' : '');
    const walls = new Map(drawn.flatMap((l) => board.near(l, [x0, y0, x1, y1]).map((w) => [w.id, w.segs] as const)));
    this.view.replaceChildren(...Array.from(walls.values(), (segs) => svg('path', { d: loopsIn(segs).map((p) => path(p, true)).join(''), class: 'drive-wall', 'stroke-width': 0.3 * t, 'fill-rule': 'evenodd' })), ...drawn.flatMap((l) => {
      const drive = l.drive!;
      const count = Math.max(1, Math.ceil(drive.long / 0.2));
      const at = (of: 'front' | 'rear'): number[] => Array.from({ length: count + 1 }, (_, i) => drive.pose((drive.long * i) / count)[of]).flat();
      return [
        svg('path', { d: loopsIn(l.swept!.area).map((p) => path(p, true)).join(''), class: 'drive-area', 'stroke-width': 0.3 * t, 'fill-rule': 'evenodd' }),
        svg('path', { d: path(at('front'), false), class: 'drive-way', 'stroke-width': 0.7 * t }),
        svg('path', { d: path(at('rear'), false), class: 'drive-rear', 'stroke-width': 0.4 * t, 'stroke-dasharray': `${(1.2 * t).toFixed(3)} ${t.toFixed(3)}` }),
        ...[0, drive.long].map((s) => svg('path', { d: path(board.corners(drive.pose(s)).flat(), true), class: 'drive-car', 'stroke-width': 0.4 * t })),
        ...l.marks.filter((m) => m.bad || m.need !== undefined).map((m) => ((x, y) => svg('path', { d: `M${(x - t).toFixed(3)} ${(y - t).toFixed(3)}L${(x + t).toFixed(3)} ${(y + t).toFixed(3)}M${(x - t).toFixed(3)} ${(y + t).toFixed(3)}L${(x + t).toFixed(3)} ${(y - t).toFixed(3)}`, class: m.bad ? 'drive-hit' : 'drive-near', 'stroke-width': 0.6 * t }))(m.at[0] - x0, y1 - m.at[1])),
      ];
    }));
  }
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
