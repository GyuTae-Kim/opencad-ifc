/**
 * 「덕트의 바람 빠르기와 압력(PDF·DXF·CSV·XLSX)」의 창(124차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 모으는 것은 flowjobs.ts, 셈은 flowgauge.ts, 표와 그림은 flowsheet.ts, 넣은 값은 flowbook.ts.
 * 송풍기와 끝의 풍량과 계수와 한계를 이 창에서 넣고, 덕트를 하나씩 골라 크기를 바꿔 본다(126차). 줄을 누르면 모형에서 그 구간만 보고, 빠르기로 칠해 볼 수 있고, 한계를 넘은 구간과 끊긴 데를 이슈(BCF)로 보낼 수 있다. 값이 바뀌어도 설비를 다시 읽지 않는다
 */
import type { ExpressId, ModelIndexData, Rgba } from '../contracts';
import type { NewIssue } from './bcfview';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import { lineAt } from './checkdlg';
import type { Counted, CutHost } from './cutjobs';
import { data, h } from './dom';
import { soup } from './ductgauge';
import { ATM, FANS, RATES, SIZES, sizeKept, sizeSaid, TEMPS, type FlowLack, flowRows, type FlowSet, type FlowTable, flowText, girthsSaid, girthText, keepFlows, LIMITS, readFlows } from './flowbook';
import type { AirSize, V3 } from './flowgauge';
import type { FlowSite, FlowsFound } from './flowjobs';
import { FlowBoard, GAP_WORDS, PLACE_WORDS, type GapKind } from './flowsheet';
import { fmtCount, fmtNum } from './format';
import { placeBoard } from './joinerydlg';
import { LOSS_PEN } from './losssheet';
import { fileOf } from './plancut';
import type { Route } from './walkdlg';
import { uiText } from './screen';
import { Sheet } from './sheet';
import { paintFaces } from './thermdlg';
import { ExitBook } from './walkbook';

const MUTE = '해석 기능이 멈춰 덕트를 묻지 못했습니다. 바람을 셈할 수 없습니다.';
const NONE = '길이와 단면을 잴 수 있는 덕트(IfcDuctSegment)가 없어 바람을 셈할 수 없습니다.';
const PICK = '바람을 미는 송풍기나 공조기를 찾지 못했습니다. 「송풍기와 뿌리」에서 골라 주세요.';
const LACKS: Readonly<Record<FlowLack, string>> = { cells: '무엇 | 값 꼴로 넣어 주세요', value: '값을 읽지 못했거나 넣을 수 있는 크기를 벗어났습니다', twice: '같은 것이 앞에 있습니다' };
/** 느린 것부터 빠른 것까지의 색과, 모르는 것의 색 */
const COLORS: readonly Rgba[] = [[0.16, 0.42, 0.85, 1], [0.1, 0.65, 0.72, 1], [0.35, 0.7, 0.25, 1], [0.96, 0.7, 0.12, 1], [0.86, 0.22, 0.14, 1]];
const BLIND: Rgba = [0.62, 0.62, 0.62, 1];
/** 이슈로 보낼 것: 값을 넣으면 채워지는 것은 아니다 */
const SENT: readonly GapKind[] = ['loop', 'loose', 'adrift', 'open', 'root'];

/** 셈한 뒤에 할 말들 */
export function flowTell(board: FlowBoard): string[] {
  const { counts: c, heads, gaps, found } = board;
  const n = fmtCount;
  const byHand = board.grows.some((g) => g.grow.hand);
  const of = (...kinds: GapKind[]): number => gaps.filter((g) => kinds.includes(g.kind)).reduce((s, g) => s + g.count, 0);
  return [
    ...(heads.length ? heads.map((x) => [`${x.no} ${board.partName(x.part)}`, `${uiText('풍량')} ${board.flowAt(x)} m³/h`, ...(found.air ? [`${uiText('내야 할 압력')} ${board.pressure(x, ' Pa')}`] : [])].join(' · ')) : [PICK]),
    ...(c.fastest ? [`${uiText('가장 빠른 데')} ${board.speed(c.fastest)} m/s`] : []),
    ...((fast) => [...(fast ? [`넣은 빠르기를 넘은 구간이 ${n(fast)}개 있습니다.`] : []), ...(c.rough ? [`넣은 1 m의 마찰을 넘은 구간이 ${n(c.rough)}개 있습니다.`] : [])])(c.fast),
    ...((own, all) => [...(own.length ? [`${uiText('직접 바꾼 덕트만 바꾸면')} ${own.join(' · ')}`] : []), ...(all.length ? [`${uiText(own.length ? '표에서 고른 것까지 모두 바꾸면' : '넘은 덕트를 모두 표의 크기로 바꾸면')} ${all.join(' · ')}`] : [])])(board.saved(board.handed ?? (byHand ? board.grown : null)), byHand && !board.handed ? [] : board.saved()),
    ...((none) => (none ? [`표에서 한계에 드는 크기를 찾지 못한 덕트가 ${n(none)}개 있습니다.`] : []))(new Set(board.grows.flatMap((g) => (g.grow.why ? [g.grow.run] : []))).size),
    ...(of('end', 'bare') ? [`풍량을 모르는 끝이 ${n(of('end', 'bare'))}개 있습니다. 그 끝으로 가는 구간의 풍량은 모르는 것으로 둡니다.`] : []),
    ...(of('open') ? [`이어지지 않고 열린 끝이 ${n(of('open'))}곳 있습니다. 막은 것이면 「끝의 풍량」에 「열린 끝 | 0」을 넣어 주세요.`] : []),
    ...(of('loose') ? [`가까이 있지만 떨어진 이음이 ${n(of('loose'))}곳 있습니다.`] : []),
    ...(of('adrift') ? [`어느 송풍기에도 이어지지 않은 끝이 ${n(of('adrift'))}개 있습니다. 풍량의 합에 들지 않았습니다.`] : []),
    ...(of('loop') ? [`고리로 이어진 덕트가 ${n(of('loop'))}개 있습니다.`] : []),
    ...(of('root') ? ['한 갈래에 송풍기가 둘 이상 이어져 있습니다. 하나만 켜 주세요.'] : []),
    ...(!found.air ? ['공기의 온도를 넣으면 압력을 셈합니다.'] : of('coef', 'side', 'drop', 'size', 'rough') ? ['손실 계수나 기기의 압력이나 거칠기가 빠진 데가 있어, 내야 할 압력은 적어도의 값입니다.'] : []),
    ...(c.between ? [`바람이 느려 층류와 난류의 사이인 구간이 ${n(c.between)}개 있습니다.`] : []),
    ...(found.idle.length ? [`${uiText('쓰이지 않은 줄(맞는 것이 없거나 앞의 줄에 먼저 맞음):')} ${found.idle.map((i) => i.what).join(' · ')}`] : []),
    ...(found.site.files.length ? [`${uiText('해석 기능이 멈춰 넣지 못한 겹친 파일:')} ${found.site.files.join(' · ')}`] : []),
  ];
}
type Flows = BoardMade & { board: FlowBoard };
/** 셈한 것에서 표를. 만들 것이 없으면 그 까닭 */
export function flowsMade(found: FlowsFound | null, index: Pick<ModelIndexData, 'lengthUnit' | 'shift'>): Flows | { why: string } {
  if (!found) return { why: MUTE };
  if (!found.site.parts.some((p) => p.run)) return { why: NONE };
  if (!found.solved.nets.length) return { why: PICK };
  const unit = index.lengthUnit;
  const board = new FlowBoard(found, unit);
  board.shift = [index.shift[0]!, index.shift[1]!, index.shift[2] ?? 0];
  const feet = Sheet.feet(unit.toMetre);
  return {
    board, pen: LOSS_PEN, count: `송풍기의 갈래 ${fmtCount(board.heads.length)}개와 구간 ${fmtCount(board.lines.length)}개를 셈했습니다.`,
    notes: flowTell(board), place: (type, ask) => placeBoard(board, type, ask, feet, feet ? [48, 192, 96] : [50, 200, 100]),
  };
}
/** 도면 묶음에 넣을 표 */
export const flowBound = async (counted: Counted, index: Pick<ModelIndexData, 'lengthUnit' | 'shift'>, stopped: () => boolean): Promise<Flows | { why: string }> => flowsMade(await counted.flows(stopped), index);

/** 넘은 구간과 끊긴 데마다의 줄 */
interface Row {
  text: string;
  what: string;
  sub: string;
  ids: ExpressId[];
  spots: readonly V3[];
  send: boolean;
}
export function flowRowsOf(board: FlowBoard): Row[] {
  return [
    ...board.lines.filter((l) => l.over).map((l): Row => ({ text: [l.no, l.part.floor?.name ?? '', board.systemName(l.part.system)].filter(Boolean).join(' · '), what: uiText(board.fast(l) ? '빠르기가 넘침' : '1 m의 마찰이 넘침'), sub: [uiText(PLACE_WORDS[l.place]), board.told(l)].join(' · '), ids: board.idsOf(l), spots: board.spots(l), send: true })),
    ...board.gaps.filter((g) => g.kind !== 'flow').map((g): Row => ({ text: [g.no, g.floors.join(', ')].filter(Boolean).join(' · '), what: uiText(GAP_WORDS[g.kind]), sub: [`${g.what}${g.count > 1 ? ` × ${fmtCount(g.count)}` : ''}`, ...(g.far === undefined ? [] : [`${uiText('벌어진 거리')} ${board.long(g.far)}`])].join(' · '), ids: [...new Set(g.ids)], spots: g.at.slice(0, 200), send: SENT.includes(g.kind) })),
  ];
}
/** 줄마다의 이슈. 붙일 부재는 처음 연 파일의 것일 때만이다 */
export function flowIssues(board: FlowBoard, guids: ReadonlyMap<ExpressId, string>, shift: readonly number[]): NewIssue[] {
  return flowRowsOf(board).filter((r) => r.send).map((r) => {
    const guid = guids.get(board.owner(r.ids)) ?? '';
    return {
      title: [uiText('덕트의 바람'), r.what, r.text].join(' · '), description: [r.sub, guid ? `GlobalId ${guid}` : ''].filter(Boolean).join('\n'), guid,
      box: [Math.min, Math.max].flatMap((far, s) => [0, 1, 2].map((k) => r.spots.reduce((m, p) => far(m, p[k]!), s ? -Infinity : Infinity) + (s ? 0.5 : -0.5) + (shift[k] ?? 0))), image: null,
    };
  });
}
/** 덕트마다 가장 빠른 구간의 색으로 */
export function flowFaces(board: FlowBoard): Parameters<typeof paintFaces>[0] {
  const { site, net } = board.found;
  const fast = new Map<number, number | null>();
  for (const l of board.lines) for (const p of l.pieces) ((run) => fast.set(run, l.speed === undefined ? (fast.get(run) ?? null) : Math.max(fast.get(run) ?? 0, l.speed)))(net.edges[p.edge]!.run);
  return [...fast].flatMap(([run, speed]) => {
    const { id } = site.parts[run]!;
    const el = site.shape(id);
    if (!el) return [];
    const { P, T } = soup(el);
    return [{ P: T.flatMap((i) => [P[i]!, P[i + 1]!, P[i + 2]!]), part: 'wall' as const, id, color: speed === null ? BLIND : COLORS[board.band.count === 1 ? 0 : Math.round((board.bandOf(speed) * (COLORS.length - 1)) / (board.band.count - 1))]! }];
  });
}
/** 빠르기로 칠한 모형. 칠할 덕트가 없으면 null */
export const flowPaint = (board: FlowBoard, host: CutHost): Route | null => paintFaces(flowFaces(board), host, `${uiText('느린 데는 파랑, 빠른 데는 빨강, 모르는 데는 회색')} · 0 ~ ${fmtNum(board.band.step * board.band.count)} m/s`, '바람의 빠르기:');

interface Tools {
  solve(set: FlowSet): void;
  pick(id: ExpressId, on: boolean): boolean;
  /** 덕트들을 직접 바꾼다. null이면 지운다. 간직하지 못했으면 false */
  size(ids: readonly ExpressId[], to: AirSize | null): boolean;
  paint?: (() => void) | undefined;
  show?: ((r: Row) => void) | undefined;
  issue?: (() => Promise<string>) | undefined;
}
/** 값을 넣고 송풍기를 고르는 칸들과, 걸린 것의 목록 */
class FlowDesk {
  readonly el = h('div', {});
  private readonly told = h('p', { class: 'note', role: 'status' });
  private readonly lines = h('div', { class: 'leaf-list walk-list' });
  private readonly blanks = h('p', { class: 'hint' });
  private readonly list: HTMLElement;
  /** 직접 바꿀 덕트를 고르는 칸과, 바꾼 것의 목록(126차) */
  private readonly which = h('select', {});
  private readonly changed = h('div', { class: 'leaf-list walk-list' });
  private board: FlowBoard | null = null;
  constructor(private readonly set: FlowSet, site: FlowSite, picked: ReadonlyMap<ExpressId, boolean>, private readonly to: Tools) {
    const name = (i: number): string => ((p) => [p.name || p.type || p.cls, p.floor?.name ?? '', p.system].filter(Boolean).join(' · '))(site.parts[i]!);
    const roots = (run: boolean): HTMLElement[] => site.roots.filter((r) => !!site.parts[r.part]!.run === run).map((r) => {
      const { id } = site.parts[r.part]!;
      const box = h('input', { type: 'checkbox' });
      box.checked = picked.get(id) ?? r.on;
      box.addEventListener('change', () => {
        const kept = to.pick(id, box.checked);
        this.told.textContent = kept ? '' : uiText('고른 것을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
      });
      return h('label', { class: 'inline' }, box, data(name(r.part)));
    });
    const [fans, opens] = [roots(false), roots(true)];
    const num = (label: string, key: 'temp' | 'press' | 'rate' | (typeof LIMITS)[number], blank: string, [lo, hi]: readonly [number, number], by = 1): HTMLElement => this.text(label, set[key] === undefined ? '' : String(Number((set[key]! / by).toFixed(4))), blank, (v) => {
      const got = v ? Number(v.normalize('NFKC').replace(/\s/g, '').replace(/^[\u2212\u2013]/, '-').replace(',', '.')) * by : undefined;
      if (got !== undefined && !(got >= lo && got <= hi)) return uiText('이 칸에 넣을 수 있는 크기를 벗어났습니다');
      if (got === undefined || (key === 'press' && got === ATM)) delete set[key];
      else set[key] = got;
      return undefined;
    });
    const girths = (label: string, key: 'round' | 'rect', blank: string): HTMLElement => this.text(label, girthText(set[key]), blank, (v) => {
      const got = girthsSaid(v);
      if (!Array.isArray(got)) return `${uiText('읽지 못한 크기:')} ${got.bad}`;
      if (got.length) set[key] = got;
      else delete set[key];
      return undefined;
    }, 'flow-girths');
    const both = h('input', { type: 'checkbox' });
    both.checked = !!set.both;
    both.addEventListener('change', () => (both.checked ? (set.both = true) : delete set.both, this.keep()));
    const one = this.text('바꿀 크기(mm)', '', '400x200', (v) => {
      const size = v ? sizeSaid(v) : undefined;
      if (!v) return undefined;
      if (!size) return '크기는 둥근 덕트면 250, 네모 덕트면 400x200 꼴로 넣어 주세요.';
      const line = this.board?.lines[Number(this.which.value)];
      if (!line) return '바꿀 덕트를 골라 주세요.';
      this.resize(this.runsOf(line), size);
      return undefined;
    }, 'flow-one', true);
    const side = h('select', {}, h('option', { value: '' }, '이음의 끝 쪽(갈래)'), h('option', { value: 'fan' }, '이음의 송풍기 쪽(모인 쪽)'));
    side.value = set.side ?? '';
    side.addEventListener('change', () => (side.value ? (set.side = 'fan') : delete set.side, this.keep()));
    const send = h('button', { type: 'button', class: 'mini' }, '이슈로 보내기');
    send.addEventListener('click', () => {
      send.disabled = true;
      void to.issue!().catch(() => '이슈로 보내지 못했습니다.').then((s) => {
        this.told.replaceChildren(h('span', {}, s));
        send.disabled = false;
      });
    });
    const paint = h('button', { type: 'button', class: 'mini' }, '모형을 빠르기로 칠하기');
    paint.addEventListener('click', () => to.paint?.());
    this.list = h('details', { class: 'groups', open: '' }, h('summary', {}, '빠르기가 넘친 구간과 빠지거나 끊긴 것'), ...(to.show ? [h('p', { class: 'hint' }, '줄을 누르면 이 창을 닫고 모형에서 그것만 보입니다.')] : []), this.lines, h('div', { class: 'acts' }, ...(to.paint ? [paint] : []), ...(to.issue ? [send] : [])));
    this.el.append(
      h('details', { class: 'groups', open: '' }, h('summary', {}, '송풍기와 뿌리'), h('p', { class: 'hint' }, '바람을 미는 것을 고르세요. 송풍기와 공조기는 켜 두었습니다. 공조기를 그리지 않은 파일이면 바람이 들어오는 덕트의 열린 끝을 고르세요. 고른 것은 이 기기의 이 브라우저에만 저장하고, 같은 파일을 다시 열면 되살립니다.'),
        ...(fans.length ? [h('div', { class: 'leaf-list walk-list' }, ...fans)] : [h('p', { class: 'hint' }, '덕트에 이어진 송풍기나 공조기가 없습니다.')]),
        ...(opens.length ? [h('details', { class: 'groups' }, h('summary', {}, '열린 끝이 있는 덕트'), h('div', { class: 'leaf-list walk-list' }, ...opens))] : [])),
      h('details', { class: 'groups', open: '' }, h('summary', {}, '끝의 풍량'), h('p', { class: 'hint', id: 'flow-ends' }, '파일에 적힌 풍량이 있으면 그것을 씁니다. 없는 끝은 한 줄에 「이름이나 형식에 든 말 | 시간당 m³」로 넣으세요. 한 줄이 그 말이 든 끝 모두에 들어갑니다. 단위를 붙여 L/s나 cfm으로도 적을 수 있습니다. 막은 끝은 「열린 끝 | 0」입니다.'), this.blanks, this.area('ends', '끝마다의 풍량', `${uiText('디퓨저')} | 250\n${uiText('열린 끝')} | 0`, 'flow-ends')),
      h('details', { class: 'groups', open: '' }, h('summary', {}, '넘지 말 빠르기'), h('p', { class: 'hint' }, '넣은 것만 견줍니다(m/s). 너머에 끝이 하나뿐인 구간이 끝 덕트, 송풍기의 풍량의 절반이 넘게 지나는 구간이 주덕트, 나머지가 가지입니다. 풍량을 모르는 끝 때문에 둘을 가를 수 없으면 작은 쪽과 견줍니다.'), num('주덕트', 'main', '', [0.01, 100]), num('가지', 'leg', '', [0.01, 100]), num('끝 덕트', 'tail', '', [0.01, 100]), num('1 m의 마찰(Pa/m)', 'rate', '', RATES)),
      h('details', { class: 'groups', open: '' }, h('summary', {}, '한 치수 크게 해 보기'), h('p', { class: 'hint', id: 'flow-girths' }, '쓰는 덕트의 안쪽 치수를 쉼표로 나눠 넣으세요(mm). 한계를 넘은 덕트마다 한계에 드는 가장 작은 크기를 고르고, 모두 바꿨을 때 송풍기가 내야 할 압력을 다시 셈합니다.'), girths('둥근 덕트의 안지름', 'round', '100, 125, 150, 200, 250, 300'), girths('네모 덕트의 안쪽 변', 'rect', '200, 250, 300, 400, 500, 600'), h('label', { class: 'inline' }, both, h('span', {}, '네모 덕트의 높이도 키우기')),
        h('p', { class: 'hint', id: 'flow-one' }, '덕트를 하나씩 골라 바꿔 볼 수도 있습니다. 고르고 안쪽 치수를 넣으세요: 둥근 덕트는 250, 네모 덕트는 400x200(폭x높이). 표에서 고른 것보다 먼저 쓰고, 지우면 처음으로 돌아갑니다.'), h('label', { class: 'field' }, h('span', {}, '바꿀 덕트'), this.which), one, this.changed),
      h('details', { class: 'groups', open: '' }, h('summary', {}, '압력을 셈할 값'), h('p', { class: 'hint' }, '공기의 온도를 넣으면 압력을 셈합니다. 비운 값은 0으로 세지 않고 빠진 것으로 적습니다.'), num('공기의 온도(°C)', 'temp', '20', TEMPS), num('기압(kPa)', 'press', '101.325', [3e4, 2e5], 1000),
        h('p', { class: 'hint', id: 'flow-coef' }, '이음의 손실 계수는 「무엇 | 계수」이고, 티는 「티 | 곧게 지나는 쪽 | 꺾어 나가는 쪽」입니다. 앞의 줄부터 맞춰 보니, 이름으로 적는 줄을 위에 두세요.'), this.area('coef', '이음의 손실 계수', `${uiText('엘보')} | 0.25\n${uiText('티')} | 0.1 | 0.8\n${uiText('리듀서')} | 0.05\n${uiText('댐퍼')} | 0.2`, 'flow-coef'), h('label', { class: 'field' }, h('span', {}, '계수를 곱할 동압'), side),
        h('p', { class: 'hint', id: 'flow-drop' }, '필터, 코일, 소음기, 디퓨저, 공조기 속의 압력 손실을 「무엇 | Pa」로 넣으세요. 모두 전압입니다.'), this.area('drop', '기기의 압력', `${uiText('디퓨저')} | 20\n${uiText('필터')} | 120`, 'flow-drop'),
        h('p', { class: 'hint', id: 'flow-rough' }, '덕트 안벽의 거칠기(mm)입니다. 모두 같으면 수만 넣고, 다르면 「플렉시블 | 3」과 「* | 0.09」처럼 나눠 넣으세요.'), this.area('rough', '안벽의 거칠기', `${uiText('플렉시블')} | 3\n* | 0.09`, 'flow-rough')),
      this.text('빼는 부재의 이름에 든 말', set.skip ?? '', '', (v) => void (v ? (set.skip = v) : delete set.skip)),
      this.told,
      this.list,
    );
    this.show(null);
  }
  private runsOf(line: FlowBoard['lines'][number]): ExpressId[] {
    const { site, net } = this.board!.found;
    return [...new Set(line.pieces.map((p) => site.parts[net.edges[p.edge]!.run]!.id))];
  }
  private resize(ids: readonly ExpressId[], to: AirSize | null): void {
    this.told.textContent = this.to.size(ids, to) ? '' : uiText('바꾼 크기를 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
  }
  private keep(): void {
    this.told.textContent = keepFlows(this.set) ? '' : uiText('값을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
    this.to.solve(structuredClone(this.set));
  }
  /** 줄로 넣는 표 하나 */
  private area(table: FlowTable, label: string, blank: string, by: string): HTMLElement {
    const el = h('textarea', { rows: 4, spellcheck: 'false', autocomplete: 'off', class: 'dew-rooms', placeholder: blank, 'aria-describedby': by });
    el.value = flowText(table, this.set[table]);
    let was = el.value;
    el.addEventListener('change', () => {
      if (el.value === was) return;
      const got = flowRows(table, el.value);
      const bad = !Array.isArray(got);
      bad ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid');
      if (bad) return void this.told.replaceChildren(data(`${uiText('읽지 못한 줄')} ${fmtCount(got.line)}: ${uiText(LACKS[got.why])}`));
      was = el.value;
      if (got.length) this.set[table] = got;
      else delete this.set[table];
      this.keep();
    });
    return h('label', { class: 'field tall' }, h('span', {}, label), el);
  }
  /** 글 칸 하나. put이 글을 주면 넣지 않은 까닭이다. Enter는 창의 저장이 아니라 이 칸을 마치는 것이다. once면 적어 두는 값이 아니라 한 번 쓰고 비우는 칸이다 */
  private text(label: string, value: string, blank: string, put: (v: string) => string | undefined | void, by?: string, once = false): HTMLElement {
    const el = h('input', { type: 'text', autocomplete: 'off', value, placeholder: blank, ...(by ? { 'aria-describedby': by } : {}) });
    let was = value;
    el.addEventListener('change', () => {
      const v = el.value.trim();
      if (v === was) return;
      const bad = put(v) ?? '';
      if (bad || !once) this.told.textContent = uiText(bad);
      bad ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid');
      if (bad) return;
      if (once) return void (el.value = '');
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
  show(board: FlowBoard | null): void {
    this.board = board;
    const picked = this.which.value;
    const named = (l: FlowBoard['lines'][number]): string => [l.no, l.part.floor?.name ?? '', board!.size(l.size), ...(l.speed === undefined ? [] : [`${board!.speed(l.speed)} m/s`])].filter(Boolean).join(' · ');
    this.which.replaceChildren(...(board?.lines ?? []).flatMap((l, i) => (l.size ? [h('option', { value: String(i), translate: 'no' }, named(l))] : [])));
    if ([...this.which.options].some((o) => o.value === picked)) this.which.value = picked;
    this.changed.replaceChildren(...(board?.grows ?? []).filter((g) => g.grow.hand).map((g) => {
      const drop = h('button', { type: 'button', class: 'walk-row' }, data(`${g.line.no} · ${board!.size(g.grow.was)} → ${board!.size(g.grow.now)}`), h('span', {}, '바꾼 것 지우기'));
      drop.addEventListener('click', () => (this.resize(this.runsOf(g.line), null), this.which.focus({ preventScroll: true })));
      return drop;
    }));
    this.changed.hidden = !this.changed.childElementCount;
    this.list.hidden = !board;
    const rows = board ? flowRowsOf(board) : [];
    this.lines.replaceChildren(...(rows.length ? rows.map((r) => {
      const el = h('button', { type: 'button', class: 'walk-row', ...(this.to.show ? {} : { disabled: true }) }, data(r.text), h('span', {}, r.what), h('span', { class: 'sub', translate: 'no' }, r.sub));
      el.addEventListener('click', () => this.to.show?.(r));
      return el;
    }) : [h('p', { class: 'hint' }, '걸린 것이 없습니다.')]));
    const blanks = board?.gaps.filter((g) => g.kind === 'end' || g.kind === 'bare') ?? [];
    this.blanks.hidden = !blanks.length;
    this.blanks.replaceChildren(...(blanks.length ? [h('span', {}, '아직 풍량을 모르는 끝:'), ' ', data(blanks.map((g) => `${g.what} × ${fmtCount(g.count)}`).join(' · '))] : []));
  }
}

/** 창을 연다 */
export function saveFlows(app: BoardApp): void {
  const { index } = app;
  boardDialog(app, {
    title: '덕트의 바람 빠르기와 압력',
    table: '덕트의 바람 빠르기와 압력',
    which: 'flows',
    tail: 'duct-airflow',
    hint: '끝마다의 풍량을 송풍기 쪽으로 더해 덕트마다의 빠르기를 내고, 마찰과 이음과 기기의 손실을 더해 가장 불리한 끝과 송풍기가 내야 할 압력을 냅니다. 계수와 기기의 압력과 한계는 넣은 것만 쓰고, 모르는 것은 모른다고 적습니다. 숨기거나 격리한 것과 상관없습니다.',
    early: '형상을 다 만든 뒤에 바람을 셈할 수 있습니다.',
    busy: '덕트와 이음과 끝을 모으는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '덕트의 바람 빠르기와 압력 CSV를 저장했습니다.', dxf: '덕트의 바람 빠르기와 압력 DXF를 저장했습니다.', pdf: '덕트의 바람 빠르기와 압력 PDF를 저장했습니다.' },
    scaled: true,
    find: async (host, stopped, counted) => {
      const site = await counted.airway(stopped);
      if (!site) return { why: MUTE };
      if (!site.parts.some((p) => p.run)) return { why: NONE };
      const book = await ExitBook.open(host, site.roots.map((r) => site.parts[r.part]!.id), FANS);
      const set = structuredClone(counted.flowSet ?? readFlows());
      counted.flowPicks = book.picked;
      const sizes = await ExitBook.open<string>(host, site.parts.flatMap((p) => (p.run ? [p.id] : [])), SIZES, 'string');
      counted.flowSizes = sizes.picked;
      let now = await counted.flows(stopped);
      let turn = 0;
      let board: FlowBoard | null = null;
      // 송풍기를 찾지 못했어도 고를 수 있게 칸은 남긴다
      const made = (): BoardMade => ((m) => {
        board = 'why' in m ? null : m.board;
        return 'why' in m ? { count: '', notes: [], empty: m.why, place: () => null as never, board: { width: () => 1, lay: function* () { yield; return null; }, csv: () => [] } } : m;
      })(flowsMade(now, index));
      const first = made();
      const panel: BoardMade['panel'] = (redo, close) => {
        const again = (next: FlowSet): void => {
          const mine = ++turn;
          counted.flowSet = next;
          void counted.flows(() => stopped() || mine !== turn).then((found) => {
            if (!found || mine !== turn || stopped()) return;
            now = found;
            redo(made());
            desk.show(board);
          });
        };
        const desk: FlowDesk = new FlowDesk(set, site, book.picked, {
          solve: again,
          pick: (id, on) => {
            const own = site.roots.find((r) => site.parts[r.part]!.id === id)!.on;
            const kept = book.set(id, on === own ? undefined : on);
            counted.flowPicks = new Map(book.picked);
            again(structuredClone(set));
            return kept;
          },
          size: (ids, to) => {
            const kept = ids.map((id) => sizes.set(id, to ? sizeKept(to) : undefined)).every(Boolean);
            counted.flowSizes = new Map(sizes.picked);
            again(structuredClone(set));
            return kept;
          },
          paint: app.show && app.route && (() => {
            const route = board && flowPaint(board, host);
            if (!route || stopped()) return;
            const ids = site.parts.map((p) => p.id);
            close();
            app.show!(ids);
            app.route!(route);
          }),
          show: app.show && app.route && ((r) => {
            const [o] = r.spots as [V3];
            const side_ = 0.2;
            close();
            app.show!(r.ids);
            app.route!({ label: [r.text, r.what, r.sub].join(' · '), words: ['덕트:', '자리 지우기'], line: lineAt(r.spots.flatMap((p): V3[][] => [[[p[0] - side_, p[1] - side_, p[2]], [p[0] + side_, p[1] + side_, p[2]]], [[p[0] - side_, p[1] + side_, p[2]], [p[0] + side_, p[1] - side_, p[2]]]]), o[2]) });
          }),
          issue: app.issues && (async () => {
            if (!board) return '';
            const ids = [...new Set(flowRowsOf(board).filter((r) => r.send).map((r) => board!.owner(r.ids)))].filter((id) => id && !fileOf(id));
            const got = ids.length ? await host.client.query<string[]>({ q: 'guids', ids: Uint32Array.from(ids) }) : [];
            const list = flowIssues(board, new Map(ids.map((id, i) => [id, got[i] ?? ''])), index.shift);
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
