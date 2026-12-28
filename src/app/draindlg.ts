/**
 * 「배수관의 물매와 고이는 자리(PDF·DXF·CSV·XLSX)」의 창(120차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 모으는 것은 drainjobs.ts, 셈은 draingauge.ts, 표와 그림은 drainsheet.ts, 넣은 값은 drainbook.ts.
 * 볼 계통과 관 지름마다의 물매와 나가는 관을 이 창에서 고른다. 줄을 누르면 모형에서 그 관과 이어진 관만 보고, 걸린 것을 이슈(BCF)로 보낼 수 있다. 고르기와 값이 바뀌어도 관을 다시 읽지 않는다
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import type { NewIssue } from './bcfview';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import { lineAt } from './checkdlg';
import type { Counted } from './cutjobs';
import { data, h } from './dom';
import { type DrainSet, LOW, keepDrains, type LeastLack, leastRows, leastText, OUTFALLS, percent, readDrains, slopeOf } from './drainbook';
import { onSystem, type DrainFit, type DrainsFound } from './drainjobs';
import type { V3 } from './draingauge';
import { DrainBoard } from './drainsheet';
import { fmtCount } from './format';
import { placeBoard } from './joinerydlg';
import { LOSS_PEN } from './losssheet';
import { fileOf } from './plancut';
import { uiText } from './screen';
import { Sheet } from './sheet';
import { ExitBook } from './walkbook';

const MUTE = '해석 기능이 멈춰 배관을 묻지 못했습니다. 물매를 잴 수 없습니다.';
const NONE = '두 끝을 잴 수 있는 배관(IfcPipeSegment)이 없어 물매를 볼 수 없습니다.';
const PICK = '볼 계통을 골라 주세요. 배수라고 적혔거나 이름으로 알 수 있는 계통이 없습니다.';
const LACKS: Readonly<Record<LeastLack, string>> = { cells: '지름 | 물매 꼴로 넣어 주세요', size: '지름은 0보다 큰 수나 *로 넣어 주세요', slope: '물매는 2%나 1/50 꼴로 넣어 주세요', twice: '같은 지름이 앞에 있습니다' };

/** 잰 뒤에 할 말들 */
export function drainText(board: DrainBoard): string[] {
  const { counts: c, found } = board;
  const n = fmtCount;
  const turned = c.kinds.back ?? 0;
  const judged = board.lines.filter((l) => l.verdict !== 'steep' && l.verdict !== 'trap').length;
  return [
    ...(found.solved ? [] : [PICK]),
    ...(turned ? [`거꾸로 기운 관이 ${n(turned)}개 있습니다.`] : []),
    ...(c.kinds.rise ? [`물이 입상관을 거슬러 올라가야 하는 데가 ${n(c.kinds.rise)}곳 있습니다. 나가는 끝이 맞는지, 압력으로 미는 관인지 확인해 주세요.`] : []),
    ...(c.kinds.flat ? [`평평한 관이 ${n(c.kinds.flat)}개 있습니다.`] : []),
    ...(c.kinds.short ? [`넣은 물매보다 덜 기운 관이 ${n(c.kinds.short)}개 있습니다.`] : []),
    ...(c.kinds.over ? [`넣은 물매보다 더 기운 관이 ${n(c.kinds.over)}개 있습니다.`] : []),
    ...(c.steps ? [`이음에서 바닥이 올라간 턱이 ${n(c.steps)}곳 있습니다.`] : []),
    ...(c.ponds ? [`물이 고이는 자리가 ${n(c.ponds)}곳이고, 가장 깊은 데는 ${board.long(c.deepest)}입니다.`] : found.solved ? ['물이 고이는 자리는 없습니다.'] : []),
    ...(c.against + c.odd ? [`포트에 적힌 흐르는 쪽이 형상과 다른 관이 ${n(c.against + c.odd)}개 있습니다.`] : []),
    ...(c.ways > 2 && c.against * 2 > c.ways ? ['적힌 흐르는 쪽의 절반이 넘게 반대입니다. 나가는 관을 잘못 보았거나 파일이 거꾸로 적었을 수 있습니다.'] : []),
    ...(c.off ? [`적힌 물매가 잰 것과 다른 관이 ${n(c.off)}개 있습니다.`] : []),
    ...((open) => (open.length ? [`바닥 위로 드러나 열린 바닥을 지나는 가는 관이 ${n(open.length)}토막, ${board.long(open.reduce((s, l) => s + l.long, 0))} 있습니다.`] : []))(board.lows.filter((l) => l.kind === 'open')),
    ...(c.loose ? [`가까이 있지만 떨어진 끝이 ${n(c.loose)}곳 있습니다. 거기서 이어지지 않은 것으로 보았습니다.`] : []),
    ...(c.lost ? [`고른 나가는 끝까지 이어지지 않은 관들이 ${n(c.lost)}묶음 있습니다.`] : []),
    ...(judged > 2 && turned * 2 > judged ? ['절반이 넘는 관이 거꾸로입니다. 나가는 관을 잘못 보았을 수 있으니 「나가는 관」에서 골라 주세요.'] : c.vague ? ['가장 낮은 끝이 둘 이상이라 물이 나가는 쪽을 알 수 없는 관들이 있습니다. 「나가는 관」에서 골라 주세요.'] : []),
    ...(found.mute ? [`두 끝을 재지 못한 관이 ${n(found.mute)}개 있습니다.`] : []),
    ...(found.site.files.length ? [`해석 기능이 멈춰 묻지 못한 겹친 파일: ${found.site.files.join(' · ')}`] : []),
  ];
}
type Drains = BoardMade & { board: DrainBoard };
/** 셈한 것에서 표를. 만들 것이 없으면 그 까닭 */
export function drainsMade(found: DrainsFound | null, index: Pick<ModelIndexData, 'lengthUnit' | 'shift'>): Drains | { why: string } {
  if (!found) return { why: MUTE };
  if (!found.site.tubes.length) return { why: NONE };
  if (!found.solved && !found.lows?.spans.length) return { why: PICK };
  const unit = index.lengthUnit;
  const board = new DrainBoard(found, unit);
  board.shift = [index.shift[0]!, index.shift[1]!, index.shift[2] ?? 0];
  const feet = Sheet.feet(unit.toMetre);
  return {
    board, pen: LOSS_PEN, count: !found.solved ? `바닥 위로 드러난 가는 관 ${fmtCount(board.lows.length)}토막을 찾았습니다.` : `배수관 ${fmtCount(board.counts.tubes)}개 가운데 ${fmtCount(board.counts.bad)}개가 걸렸습니다.`,
    notes: drainText(board), place: (type, ask) => placeBoard(board, type, ask, feet, feet ? [48, 192, 96] : [50, 200, 100]),
  };
}
/** 도면 묶음에 넣을 표 */
export const drainBound = async (counted: Counted, index: Pick<ModelIndexData, 'lengthUnit' | 'shift'>, stopped: () => boolean): Promise<Drains | { why: string }> => drainsMade(await counted.drains(stopped), index);

/** 걸린 관과 턱과 고이는 자리와 떨어진 끝마다의 줄 */
interface Row {
  text: string;
  what: string;
  sub: string;
  /** 볼 관들(tubes의 차례)과 짚을 자리 */
  pipes: number[];
  spots: readonly V3[];
  /** 관들의 번호를 바로(가는 관은 고르지 않은 계통의 것일 수 있다) */
  id?: ExpressId;
}
function rowsOf(board: DrainBoard): Row[] {
  const { nodes = [], loose = [] } = board.found.solved ?? {};
  const floor = (f: { name: string } | null): string => f?.name ?? '';
  const spot = (n: number): V3 => nodes[n]!.at;
  return [
    ...board.lines.filter((l) => l.bad).map((l): Row => ({ text: [l.no, floor(l.tube.floor), board.systemName(l.tube.system)].filter(Boolean).join(' · '), what: board.verdict(l), sub: board.told(l), pipes: [l.run.pipe], spots: [spot(l.run.from), spot(l.run.to)] })),
    ...board.steps.map((s): Row => ({ text: [s.no, floor(s.floor)].filter(Boolean).join(' · '), what: uiText('이음의 턱'), sub: board.toldStep(s.of), pipes: [nodes[s.of.from]!.pipe, nodes[s.of.to]!.pipe], spots: [spot(s.of.from), spot(s.of.to)] })),
    ...board.ponds.map((s): Row => ({ text: [s.no, floor(s.floor)].filter(Boolean).join(' · '), what: uiText('물이 고임'), sub: board.toldPond(s.of), pipes: s.of.pipes, spots: [spot(s.of.at), spot(s.of.sill)] })),
    ...board.lines.filter((l) => l.said?.off).map((l): Row => ({ text: [l.no, floor(l.tube.floor), board.systemName(l.tube.system)].filter(Boolean).join(' · '), what: uiText('적힌 것과 다름'), sub: board.toldSaid(l), pipes: [l.run.pipe], spots: [spot(l.run.from), spot(l.run.to)] })),
    ...board.lows.filter((l) => l.kind === 'open').map((l): Row => ({ text: [l.no, floor(l.tube.floor), board.systemName(l.tube.system)].filter(Boolean).join(' · '), what: uiText('바닥 위로 드러남'), sub: board.toldLow(l), pipes: [], id: l.tube.id, spots: l.ends })),
    ...loose.map((l): Row => ((t) => ({ text: [floor(t.floor), board.systemName(t.system)].filter(Boolean).join(' · '), what: uiText('떨어진 끝'), sub: `${uiText('떨어진 거리')} ${board.long(l.gap)}`, pipes: [nodes[l.node]!.pipe, l.other], spots: [spot(l.node), spot(l.node)] }))(board.found.tubes[nodes[l.node]!.pipe]!)),
  ];
}
const idsOf = (board: DrainBoard, r: Row): ExpressId[] => (r.id === undefined ? r.pipes.map((p) => board.found.tubes[p]!.id) : [r.id]);
/** 줄마다의 이슈. 붙일 부재는 처음 연 파일의 관일 때만이다 */
export function drainIssues(board: DrainBoard, guids: ReadonlyMap<ExpressId, string>, shift: readonly number[]): NewIssue[] {
  return rowsOf(board).map((r) => {
    const id = idsOf(board, r).find((x) => !fileOf(x)) ?? 0;
    const guid = guids.get(id) ?? '';
    return {
      title: [uiText('배수관의 물매'), r.what, r.text].join(' · '), description: [r.sub, guid ? `GlobalId ${guid}` : ''].filter(Boolean).join('\n'), guid,
      box: [Math.min, Math.max].flatMap((far, s) => [0, 1, 2].map((k) => r.spots.reduce((m, p) => far(m, p[k]!), s ? -Infinity : Infinity) + (s ? 0.5 : -0.5) + (shift[k] ?? 0))), image: null,
    };
  });
}

interface Tools {
  solve(set: DrainSet): void;
  pick(id: ExpressId, on: boolean): boolean;
  show?: ((r: Row) => void) | undefined;
  issue?: (() => Promise<string>) | undefined;
}
/** 값을 넣고 계통과 나가는 관을 고르는 칸들과, 걸린 것의 목록 */
class DrainDesk {
  readonly el = h('div', {});
  private readonly told = h('p', { class: 'note', role: 'status' });
  private readonly outs = h('div', { class: 'leaf-list walk-list' });
  private readonly lines = h('div', { class: 'leaf-list walk-list' });
  private readonly list: HTMLElement;
  /** 나가는 관의 차례는 창을 연 때의 것이다: 켜고 꺼도 누른 줄이 자리를 옮기지 않는다 */
  private readonly order = new Map<ExpressId, number>();
  constructor(private readonly set: DrainSet, site: DrainFit, unit: ModelIndexData['lengthUnit'], private readonly to: Tools) {
    const inches = Sheet.feet(unit.toMetre);
    const [name, k] = inches ? (['in', 0.0254] as const) : (['mm', 1e-3] as const);
    const systems = site.systems.map((s) => {
      const box = h('input', { type: 'checkbox' });
      box.checked = onSystem(set, s);
      box.addEventListener('change', () => {
        const own = { ...set.systems, [s.name]: box.checked };
        // 앱이 고른 대로면 적지 않는다
        if (box.checked === !!s.why) delete own[s.name];
        if (Object.keys(own).length) set.systems = own;
        else delete set.systems;
        this.keep();
      });
      return h('label', { class: 'inline' }, box, data(s.name || uiText('계통 없음')), ' ', h('span', { class: 'sub' }, `관 ${fmtCount(s.count)}개`, ...(s.why ? [' · ', s.why === 'told' ? '파일에 적힌 갈래' : '이름으로 짐작함'] : [])));
    });
    const least = h('textarea', { rows: 4, spellcheck: 'false', autocomplete: 'off', class: 'dew-rooms', placeholder: inches ? '3 | 1/50' : '75 | 1/50', 'aria-describedby': 'drain-least' });
    least.value = leastText(set.least, k);
    let was = least.value;
    least.addEventListener('change', () => {
      if (least.value === was) return;
      const got = leastRows(least.value, k);
      const bad = !Array.isArray(got);
      bad ? least.setAttribute('aria-invalid', 'true') : least.removeAttribute('aria-invalid');
      if (bad) return void this.told.replaceChildren(data(`${uiText('읽지 못한 줄')} ${fmtCount(got.line)}: ${uiText(LACKS[got.why])}`));
      was = least.value;
      if (got.length) set.least = got;
      else delete set.least;
      this.keep();
    });
    const most = this.text('가장 큰 물매', set.most === undefined ? '' : `${percent(set.most)}%`, '10%', (v) => {
      const slope = v ? slopeOf(v) : undefined;
      if (v && slope === undefined) return LACKS.slope;
      if (slope === undefined) delete set.most;
      else set.most = slope;
      return undefined;
    });
    const skip = this.text('빼는 관의 이름에 든 말', set.skip ?? '', '예: 압송, 펌프', (v) => void (v ? (set.skip = v) : delete set.skip));
    const lows = ([['d', '가는 관의 지름'], ['h', '바닥에서 관의 밑까지'], ['wall', '벽에 붙었다고 볼 거리']] as const).map(([key, label]) => this.text(label, String(Number(((set.low ?? LOW)[key] / k).toFixed(2))), '', (v) => {
      const got = v ? Number(v.replace(',', '.')) * k : LOW[key];
      if (!(got >= 0 && got < 5)) return '0보다 크거나 같은 수로 넣어 주세요';
      const now = { ...(set.low ?? LOW), [key]: got };
      if ((['d', 'h', 'wall'] as const).every((x) => Math.abs(now[x] - LOW[x]) < 1e-6)) delete set.low;
      else set.low = now;
      return undefined;
    }));
    const send = h('button', { type: 'button', class: 'mini' }, '이슈로 보내기');
    send.addEventListener('click', () => {
      send.disabled = true;
      void to.issue!().catch(() => '이슈로 보내지 못했습니다.').then((s) => {
        this.told.replaceChildren(h('span', {}, s));
        send.disabled = false;
      });
    });
    this.list = h('details', { class: 'groups', open: '' }, h('summary', {}, '걸린 관과 자리'), ...(to.show ? [h('p', { class: 'hint' }, '줄을 누르면 이 창을 닫고 모형에서 그 관과 이어진 관만 보입니다.')] : []), this.lines, ...(to.issue ? [h('div', { class: 'acts' }, send)] : []));
    this.el.append(
      h('details', { class: 'groups', open: '' }, h('summary', {}, '볼 계통'), h('p', { class: 'hint' }, '저절로 흘러내리는 관만 고르세요. 갈래가 배수로 적혔거나 이름으로 배수라고 알 수 있는 계통을 켜 두었습니다. 압력으로 미는 관은 빼 주세요.'), h('div', { class: 'leaf-list walk-list' }, ...systems), skip),
      h('details', { class: 'groups', open: '' }, h('summary', {}, '있어야 하는 물매'), h('p', { class: 'hint', id: 'drain-least' }, `한 줄에 관의 지름(${name})과 가장 작은 물매를 넣으세요(${inches ? '3 | 1/50' : '75 | 1/50'}). 그 지름까지의 관에 쓰고, 나머지 관은 *로 적습니다(* | 1%). 지름은 파일에 적힌 호칭이고, 없으면 잰 겉지름입니다. 앱은 규정의 물매를 적지 않습니다.`), h('label', { class: 'field tall' }, h('span', {}, '관 지름마다의 가장 작은 물매'), least), most),
      h('details', { class: 'groups' }, h('summary', {}, '나가는 관'), h('p', { class: 'hint' }, '고르지 않으면 이어진 관들마다 가장 낮은 끝으로 물이 나가는 것으로 봅니다. 다르면 물이 나가는 관을 고르세요. 고른 것은 이 기기의 이 브라우저에만 저장하고, 같은 파일을 다시 열면 되살립니다.'), this.outs),
      h('details', { class: 'groups' }, h('summary', {}, '바닥 위로 드러난 가는 관'), h('p', { class: 'hint' }, `응축수나 급수의 가지처럼 가는 관이 바닥 위로 드러나 지나는 토막을 찾습니다. 계통은 가리지 않습니다. 벽에 붙은 것과 기구나 가구의 밑으로 지나는 것은 따로 적습니다. 길이는 ${name}로 넣으세요.`), ...lows),
      this.told,
      this.list,
    );
    this.show(null);
  }
  private keep(): void {
    this.told.textContent = keepDrains(this.set) ? '' : uiText('값을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
    this.to.solve(structuredClone(this.set));
  }
  /** 글 칸 하나. put이 글을 주면 넣지 않은 까닭이다. Enter는 창의 저장이 아니라 이 칸을 마치는 것이다 */
  private text(label: string, value: string, blank: string, put: (v: string) => string | undefined | void): HTMLElement {
    const el = h('input', { type: 'text', autocomplete: 'off', value, placeholder: blank });
    let was = value;
    el.addEventListener('change', () => {
      const v = el.value.trim();
      if (v === was) return;
      const bad = put(v) ?? '';
      this.told.textContent = uiText(bad);
      bad ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid');
      if (bad) return;
      was = v;
      this.keep();
    });
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      el.dispatchEvent(new Event('change'));
    });
    return h('label', { class: 'field' }, h('span', {}, label), el);
  }
  /** 셈한 표를 보인다 */
  show(board: DrainBoard | null): void {
    this.list.hidden = !board;
    const rows = board ? rowsOf(board) : [];
    this.lines.replaceChildren(...(rows.length ? rows.map((r) => {
      const el = h('button', { type: 'button', class: 'walk-row', ...(this.to.show ? {} : { disabled: true }) }, data(r.text), h('span', {}, r.what), h('span', { class: 'sub', translate: 'no' }, r.sub));
      el.addEventListener('click', () => this.to.show?.(r));
      return el;
    }) : [h('p', { class: 'hint' }, '걸린 것이 없습니다.')]));
    const ends = board?.ends() ?? [];
    for (const e of ends) if (!this.order.has(e.tube.id)) this.order.set(e.tube.id, this.order.size);
    const exits = new Set(board?.found.solved?.nets.flatMap((n) => n.exits.map((i) => board.found.tubes[board.found.solved!.nodes[i]!.pipe]!.id)) ?? []);
    const held = document.activeElement instanceof HTMLInputElement && this.outs.contains(document.activeElement) ? [...this.outs.querySelectorAll('input')].indexOf(document.activeElement) : -1;
    this.outs.replaceChildren(...[...ends].sort((a, b) => this.order.get(a.tube.id)! - this.order.get(b.tube.id)!).map(({ tube, z, net }) => {
      const box = h('input', { type: 'checkbox' });
      box.checked = !!board!.found.picked.get(tube.id);
      box.addEventListener('change', () => {
        const kept = this.to.pick(tube.id, box.checked);
        this.told.textContent = kept ? '' : uiText('고른 것을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
      });
      const no = board!.lines.find((l) => l.tube === tube)?.no ?? '';
      return h('label', { class: 'inline' }, box, data([no, tube.floor?.name ?? '', tube.name].filter(Boolean).join(' · ')), ' ', h('span', { class: 'sub' }, `묶음 ${net + 1}`, ' · ', '관저', ' ', data(board!.long(z + board!.shift[2])), ...(exits.has(tube.id) ? [' · ', '지금 나가는 끝'] : [])));
    }));
    if (held >= 0) this.outs.querySelectorAll('input')[held]?.focus({ preventScroll: true });
  }
}

/** 창을 연다 */
export function saveDrains(app: BoardApp): void {
  const { index } = app;
  boardDialog(app, {
    title: '배수관의 물매와 고이는 자리',
    table: '배수관의 물매',
    which: 'drains',
    tail: 'drain-slopes',
    hint: '오수와 우수와 응축수처럼 저절로 흘러내리는 관의 안쪽 바닥을 나가는 끝까지 따라가, 거꾸로 기울었거나 평평한 관과 이음에서 바닥이 올라간 턱과 물이 고이는 자리를 찾습니다. 숨기거나 격리한 것과 상관없습니다. 넣은 물매와만 견주고, 어느 규정에 맞는지는 말하지 않습니다.',
    early: '형상을 다 만든 뒤에 물매를 잴 수 있습니다.',
    busy: '배관의 두 끝과 이음을 재는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '배수관의 물매 CSV를 저장했습니다.', dxf: '배수관의 물매 DXF를 저장했습니다.', pdf: '배수관의 물매 PDF를 저장했습니다.' },
    scaled: true,
    find: async (host, stopped, counted) => {
      const site = await counted.drainage(stopped);
      if (!site) return { why: MUTE };
      if (!site.tubes.length) return { why: NONE };
      const book = await ExitBook.open(host, site.tubes.map((t) => t.id), OUTFALLS);
      const set = structuredClone(counted.drainSet ?? readDrains());
      counted.drainPicks = book.picked;
      let now = await counted.drains(stopped);
      let turn = 0;
      let board: DrainBoard | null = null;
      // 볼 계통이 없어도 고를 수 있게 칸은 남긴다
      const made = (): BoardMade => ((m) => {
        board = 'why' in m ? null : m.board;
        return 'why' in m ? { count: '', notes: [], empty: m.why, place: () => null as never, board: { width: () => 1, lay: function* () { yield; return null; }, csv: () => [] } } : m;
      })(drainsMade(now, index));
      const first = made();
      const panel: BoardMade['panel'] = (redo, close) => {
        const again = (next: DrainSet): void => {
          const mine = ++turn;
          counted.drainSet = next;
          void counted.drains(() => stopped() || mine !== turn).then((found) => {
            if (!found || mine !== turn || stopped()) return;
            now = found;
            redo(made());
            desk.show(board);
          });
        };
        const desk: DrainDesk = new DrainDesk(set, site, index.lengthUnit, {
          solve: again,
          pick: (id, on) => {
            const kept = book.set(id, on || undefined);
            counted.drainPicks = new Map(book.picked);
            again(structuredClone(set));
            return kept;
          },
          show: app.show && app.route && ((r) => {
            const label = [r.text, r.what, r.sub].join(' · ');
            const ids = r.id === undefined ? board!.near(r.pipes) : [r.id];
            const [a, b] = r.spots as [V3, V3];
            const side = 0.15;
            close();
            app.show!(ids);
            app.route!({ label, words: ['배수관:', '자리 지우기'], line: lineAt([[[...a], [...b]], ...[a, b].map((p): V3[] => [[p[0] - side, p[1] - side, p[2]], [p[0] + side, p[1] + side, p[2]]]), ...[a, b].map((p): V3[] => [[p[0] - side, p[1] + side, p[2]], [p[0] + side, p[1] - side, p[2]]])], a[2]) });
          }),
          issue: app.issues && (async () => {
            if (!board) return '';
            const ids = [...new Set(rowsOf(board).flatMap((r) => idsOf(board!, r)))].filter((id) => !fileOf(id));
            const got = ids.length ? await host.client.query<string[]>({ q: 'guids', ids: Uint32Array.from(ids) }) : [];
            const list = drainIssues(board, new Map(ids.map((id, i) => [id, got[i] ?? ''])), index.shift);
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
