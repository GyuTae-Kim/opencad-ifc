/**
 * 「터파기와 되메우기(PDF·DXF·CSV·XLSX)」의 창(133차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 모으고 셈하는 것은 digjobs.ts, 표와 그림은 digsheet.ts, 넣은 값은 digbook.ts.
 *
 * - 넣지 않은 값이 있으면 구덩이를 셈하지 않고 무엇이 비었는지 말한다. 켜가 구덩이의 바닥까지 닿지 않아도 셈하지 않는다
 * - 구덩이의 평면을 창에 그려 넣은 값이 어떻게 보이는지 바로 본다. 누르는 것은 없다
 * - 지금 땅은 높이 하나나 점들이나 모형의 지형이고, 계획 땅을 넣으면 땅고르기도 낸다(134차). 구덩이와 땅고르기는 한쪽만 셈할 수 있어도 그것을 보이고, 다른 쪽이 왜 없는지 말한다
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import type { NewIssue } from './bcfview';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import type { Counted } from './cutjobs';
import { cutRows, cutText, DIG_MUST, DIG_RANGE, type DigBad, type DigNumber, type DigSet, GRADE_MUST, grading, keepDigs, type Misread, plotRows, plotText, readDigs, slopeIn, soilRows, soilText, spotRows, spotText, zoneRows, zoneText } from './digbook';
import type { DigClash, DigsFound } from './digjobs';
import { DIG_WORDS, DigBoard } from './digsheet';
import type { GradeFound } from './gradejobs';
import { gradeIn, orderTold, signed } from './gradesheet';
import type { LandBad } from './landjobs';
import { data, h } from './dom';
import { fmtCount, fmtNum, readNumber } from './format';
import { placeBoard } from './joinerydlg';
import { LOSS_PEN } from './losssheet';
import { loopsIn, type Segs } from './planarea';
import { widen } from './planbar';
import { fileOf } from './plancut';
import { type PourUnit, pourUnit } from './pourbook';
import { uiText } from './screen';
import { Sheet } from './sheet';
import { boxOf } from './shelf';
import './pourpad.css';

const MUTE = '해석 기능이 멈춰 땅에 묻히는 것을 묻지 못했습니다. 토량을 셈할 수 없습니다.';
const NONE = '넣은 땅의 높이보다 밑에 있는 기초나 벽이나 바닥이 없습니다. 땅의 높이를 확인해 주세요.';
const BROKEN = '도형을 셈하지 못해 토량을 내지 못했습니다. 작업 폭이나 켜의 두께를 조금 바꿔 다시 해 보세요.';
/** 지금 땅을 얻지 못한 까닭 */
const LOST_WORDS: Readonly<Record<LandBad, string>> = { line: '넣은 점들이 모두 한 줄에 놓여 땅의 면을 만들 수 없습니다.', twice: '같은 자리에 높이가 다른 점이 있어 땅의 높이를 알 수 없습니다.', none: '「지형으로 볼 것」에 맞는 것이 모형에 없습니다.', steep: '지형으로 고른 것에 위에서 보이는 면이 없어 땅으로 볼 수 없습니다.' };
const SWAPPED = '넣은 점들이 건물에서 떨어져 있습니다. X와 Y를 서로 바꾸면 건물을 덮습니다. 측량의 좌표는 X가 북쪽이라 파일의 Y에 넣어야 합니다.';
const BAD_WORDS: Readonly<Record<DigBad, string>> = { cells: '칸의 수가 맞지 않습니다', name: '흙의 이름을 넣어 주세요', number: '수를 확인해 주세요', deep: '두께는 맨 밑의 켜만 비울 수 있습니다', twice: '앞의 줄과 겹칩니다', few: '점이 셋보다 적습니다', cross: '둘레가 저를 가로지릅니다' };

/** 땅고르기에서 할 말들 */
function gradeTell(board: DigBoard, g: GradeFound): string[] {
  const { unit } = board;
  const u = uiText;
  const at = (s: GradeFound['deepest'], sign: 1 | -1): string => (s ? signed(sign * s.by, unit.m) : '0');
  const partly = g.blind.area > 0 || g.blind.long > 0;
  return [
    ...(g.blind.area ? [`${u('땅의 높이를 모르는 데가 있어 그 몫은 세지 않았습니다. 적은 값은 온 것이 아닙니다:')} ${board.area(g.blind.area)} ${unit.long}²`] : []),
    ...(g.blind.long ? [`${u('비탈이 땅의 높이를 아는 데의 끝에 닿아 그 밖은 세지 않았습니다. 적은 값은 온 것이 아닙니다. 닿은 길이:')} ${board.long(g.blind.long)} ${unit.long}`] : []),
    ...(g.over?.over ? [`${u('땅고르기의 비탈이 대지의 경계를 넘습니다:')} ${board.clashTold(g.over)}`] : []),
    `${u('땅고르기')}: ${u('깎는 흙')} ${board.cube(g.cut)} · ${u('돋우는 흙')} ${board.cube(g.fill)} · ${u('걷어 내는 겉흙')} ${board.cube(g.strip)} ${unit.cube}. ${u('깎기와 돋우기를 서로 지우지 않은 것입니다.')}`,
    `${u('계획 땅과 지금 땅의 높이 차')}: ${at(g.deepest, -1)} ~ ${at(g.highest, 1)} ${unit.long}`,
    ...(partly ? [] : g.spare === undefined ? ['다짐을 넣지 않아 땅고르기에서 남는 흙은 셈하지 않았습니다.'] : [`${u(g.spare < 0 ? '땅고르기에 모자라서 들여올 흙' : '땅고르기에서 내갈 흙')} ${board.cube(g.haul ?? Math.abs(g.spare))} ${unit.cube}${g.haul === undefined ? ` (${u('제자리의 부피')})` : ''}${g.trucks === undefined ? '' : ` · ${u(`덤프트럭 ${fmtCount(g.trucks)}대`)}`}. ${u('걷은 겉흙은 넣지 않았습니다.')}`]),
    ...orderTold(board, g),
    '계획 땅은 구역마다 높이 하나입니다. 기운 계획 땅은 아직 셈하지 않습니다.',
  ];
}
/** 셈한 뒤에 할 말들 */
export function digTell(board: DigBoard): string[] {
  const { found, unit, grade } = board;
  const n = fmtCount;
  const over = found.clashes.filter((c) => c.over);
  const land = [...(found.earth?.swapped ? [SWAPPED] : []), ...board.earthNotes(true)];
  const own = grade ? gradeTell(board, grade) : [];
  if (!found.pit) return [...own, ...land];
  return [
    ...over.filter((c) => c.kind === 'plot').map((c) => `${uiText('구덩이의 윗가가 대지의 경계를 넘습니다:')} ${board.clashTold(c)}`),
    ...((l) => (l.length ? [`${uiText('건드리지 않을 것에 구덩이가 걸립니다:')} ${l.slice(0, 4).map((c) => `${board.clashName(c)} ${board.clashTold(c)}`).join(' · ')}${l.length > 4 ? ` · ${uiText(`그 밖에 ${n(l.length - 4)}개`)}` : ''}`] : []))(over.filter((c) => c.kind === 'near')),
    `${uiText('되메울 부피')} ${board.cube(found.fill)} ${unit.cube}${found.spare === undefined ? '' : ` · ${board.haulTold()}`}`,
    ...(found.need === undefined ? ['다짐을 넣지 않아 내갈 흙은 셈하지 않았습니다.'] : found.haul === undefined ? ['부풀음을 넣지 않아 차로 나를 양은 셈하지 않았습니다.'] : found.trucks === undefined ? ['덤프트럭 한 대의 양을 넣지 않아 트럭의 수는 셈하지 않았습니다.'] : []),
    ...own, ...land,
    ...(found.float.area > 0.05 ? [`${uiText('밑이 지금 땅보다 높이 떠 있어 돋우어야 하는 데:')} ${board.area(found.float.area)} ${unit.long}² · ${uiText('가장 많이 뜬 높이')} ${board.long(found.float.most)} ${unit.long}`] : []),
    ...(found.outside ? [`땅의 높이를 모르는 데에만 서 있어 세지 않은 것이 ${n(found.outside)}개 있습니다.`] : []),
    ...(found.bare > 0.05 ? [`${uiText('벽이 두르지만 밑에 바닥이 그려지지 않아 흙을 되메우는 것으로 본 데:')} ${board.area(found.bare)} ${unit.long}²`] : []),
    ...(found.open > 0.05 ? [`${uiText('벽으로 둘러싸이지 않아 위에 흙을 덮는 것으로 본 바닥판:')} ${board.area(found.open)} ${unit.long}². ${uiText('경사로나 선큰처럼 비워 둘 데면 「위를 메우지 않을 바닥」에 넣으세요.')}`] : []),
    ...(found.beds ? [`이름이 버림이나 잡석으로 보이는 것이 모형에 ${n(found.beds)}개 있습니다. 두 번 세지 않는지 확인해 주세요.`] : []),
    ...(found.piles ? [`말뚝 ${n(found.piles)}개는 그 끝까지 파지 않는 것으로 보았습니다.`] : []),
    ...(found.runs ? [`땅에 묻힌 관과 덕트와 케이블 ${n(found.runs)}개의 도랑은 세지 않았습니다.`] : []),
    ...(found.earths ? [`이름이 지형으로 보여 묻히는 것으로 세지 않은 것이 ${n(found.earths)}개 있습니다.`] : []),
    ...(found.rough ? [`형상을 끝까지 만들지 못한 것이 ${n(found.rough)}개 있어 묻히는 부피가 조금 다를 수 있습니다.`] : []),
    ...(found.site.mute.length ? [`${uiText('해석 기능이 멈춰 넣지 못한 겹친 파일:')} ${found.site.mute.join(' · ')}`] : []),
  ];
}
type Digs = BoardMade & { board: DigBoard };
/** 셈한 것에서 표를. 만들 것이 없으면 그 까닭 */
export function digsMade(found: DigsFound | null, index: Pick<ModelIndexData, 'lengthUnit' | 'shift'>): Digs | { why: string } {
  if (!found) return { why: MUTE };
  const unit = pourUnit(index.lengthUnit.toMetre);
  if (found.lost) return { why: LOST_WORDS[found.lost] };
  const u = uiText;
  const cm = (v: number): string => `${fmtNum(Math.ceil((v / unit.m) * 100 - 0.01) / 100)} ${unit.long}`;
  const sq = (v: number): string => `${fmtNum(Number((v / unit.m ** 2).toFixed(2)))} ${unit.long}²`;
  const lack = (head: string, keys: DigsFound['missing']): string => `${u(head)} ${keys.map((k) => u(DIG_WORDS[k])).join(' · ')}`;
  const board = new DigBoard(found, index.lengthUnit);
  board.shift = [index.shift[0]!, index.shift[1]!, index.shift[2] ?? 0];
  const { blind, outside } = found;
  /** 구덩이를 셈하지 못한 까닭 */
  const shut = found.pit ? null
    : found.missing.length ? lack(found.grade ? '구덩이는 넣지 않은 값이 있어 셈하지 않았습니다:' : '넣지 않은 값이 있어 셈하지 않았습니다:', found.missing)
    : found.broken ? u(BROKEN)
    : found.short !== undefined ? `${u('흙의 켜가 구덩이의 바닥까지 닿지 않아 셈하지 않았습니다. 모자란 깊이:')} ${cm(found.short)}`
    : blind?.area ? `${u('기초의 밑에 땅의 높이를 모르는 데가 있어 구덩이를 셈하지 않았습니다. 점을 더 넣거나 지형의 구멍을 메워 주세요. 모르는 넓이:')} ${sq(blind.area)}`
    : blind ? `${u('구덩이가 땅의 높이를 아는 데의 끝에 닿아 셈하지 않았습니다. 둘레에 점을 더 넣거나 더 넓은 지형을 고르세요. 닿은 길이:')} ${cm(blind.long)}`
    : [u(NONE), ...(found.lowest === undefined ? [] : [`${u('모형에서 가장 낮은 밑의 높이:')} ${board.high(found.lowest)} ${unit.long}`]), ...(outside ? [u(`땅의 높이를 모르는 데에만 서 있어 세지 않은 것이 ${fmtCount(outside)}개 있습니다.`)] : []), ...(found.float.area > 0.05 ? [`${u('밑이 지금 땅보다 높이 떠 있어 돋우어야 하는 데:')} ${sq(found.float.area)} · ${u('가장 많이 뜬 높이')} ${cm(found.float.most)}`] : [])].join(' ');
  const { grade: g } = found;
  const graded = gradeIn(g);
  /** 구역이 땅을 아는 데에 하나도 들지 않으면 셈한 것이 없다 */
  const lost = !!graded && graded.blind.area > 0.999 * graded.zones.reduce((s, z) => s + z.area, 0);
  const flat = !g || (graded && !lost) ? null
    : lost ? u('계획 땅의 구역이 땅의 높이를 아는 데에 들지 않아 땅고르기를 셈하지 않았습니다. 구역의 좌표를 확인해 주세요.')
    : g.missing.length ? lack('땅고르기는 넣지 않은 값이 있어 셈하지 않았습니다:', g.missing)
    : g.lap ? `${u('계획 땅의 구역이 서로 겹쳐 땅고르기를 셈하지 않았습니다:')} ${g.lap.names.join(' · ')} ${sq(g.lap.area)}`
    : g.none !== undefined ? `${u('둘레를 적지 않은 구역에 남는 데가 없어 땅고르기를 셈하지 않았습니다:')} ${g.none}`
    : u('도형을 셈하지 못해 땅고르기를 내지 못했습니다. 구역의 점을 조금 옮겨 다시 해 보세요.');
  const swap = found.earth?.swapped ? [u(SWAPPED)] : [];
  if (shut && (flat || !graded)) return { why: [...swap, shut, ...(flat ? [flat] : [])].join(' ') };
  const feet = Sheet.feet(index.lengthUnit.toMetre);
  return {
    board, pen: LOSS_PEN, count: shut ? `깎는 흙은 ${board.cube(graded!.cut)} ${unit.cube}이고, 돋우는 흙은 ${board.cube(graded!.fill)} ${unit.cube}입니다.` : `파내는 흙은 ${board.cube(found.dig)} ${unit.cube}이고, 가장 깊은 바닥은 땅에서 ${board.long(found.deep ?? found.ground - found.deepest)} ${unit.long} 밑입니다.`,
    notes: [...(shut ? [shut] : []), ...(flat ? [flat] : []), ...digTell(board)], place: (type, ask) => placeBoard(board, type, ask, feet, feet ? [96, 384, 192] : [100, 500, 200]),
  };
}
/** 도면 묶음에 넣을 표 */
export const digBound = async (counted: Counted, index: Pick<ModelIndexData, 'lengthUnit' | 'shift'>, stopped: () => boolean): Promise<Digs | { why: string }> => digsMade(await counted.digs(stopped), index);

/** 경계를 넘거나 이웃한 것에 걸린 데마다의 이슈 */
export function digIssues(board: DigBoard, guids: ReadonlyMap<ExpressId, string>): NewIssue[] {
  const { shift, found } = board;
  const u = uiText;
  const grade = board.grade?.over;
  return [...found.clashes, ...(grade ? [grade] : [])].filter((c) => c.over && c.spot.length).map((c: DigClash): NewIssue => {
    const guid = c.id === undefined ? '' : (guids.get(c.id) ?? '');
    const [x0, y0, x1, y1] = boxOf(c.spot);
    return { title: [u(c === grade ? '땅고르기' : '터파기'), u(c.kind === 'plot' ? '대지의 경계를 넘음' : '이웃한 것에 걸림'), c.kind === 'plot' ? '' : c.name].filter(Boolean).join(' · '), description: [board.clashTold(c), `${u('걸린 넓이')} ${board.area(c.area)} ${board.unit.long}²`, guid ? `GlobalId ${guid}` : ''].filter(Boolean).join('\n'), guid, box: [x0, y0, found.deepest, x1, y1, found.ground + 0.5].map((v, k) => v + shift[k % 3]!), image: null };
  });
}

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag: string, attrs: Record<string, string | number>): SVGElement => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
};
/** 빗금의 무늬: 색을 가르지 못해도 빗금의 쪽과 촘촘함으로 안다 */
const hatched = (id: string, size: number, turn: number, width: number): SVGElement => {
  const p = svg('pattern', { id: `${id}-hatch`, width: size.toFixed(3), height: size.toFixed(3), patternUnits: 'userSpaceOnUse', patternTransform: `rotate(${turn})` });
  p.append(svg('path', { d: `M0 0V${size.toFixed(3)}`, class: `${id}-line`, 'stroke-width': width.toFixed(3) }));
  return p;
};
interface Tools {
  solve(set: DigSet): void;
  show?: (() => void) | undefined;
  issue?: (() => Promise<string>) | undefined;
}
/** 값을 넣는 칸들과 구덩이의 평면 */
class DigDesk {
  readonly el = h('div', {});
  private readonly told = h('p', { class: 'note', role: 'status' });
  /** 틀려서 쓰지 않은 칸과 그 까닭: 다른 칸을 고쳐도 남는다 */
  private readonly wrong = new Map<string, string>();
  private readonly view = svg('svg', { class: 'pour-plan', role: 'img' }) as SVGSVGElement;
  private readonly list: HTMLElement;
  constructor(private readonly set: DigSet, private readonly unit: PourUnit, to: Tools) {
    const u = uiText;
    this.solve = to.solve;
    const { long, m } = unit;
    const feet = m !== 1;
    const button = (label: string, run: () => void): HTMLButtonElement => {
      const b = h('button', { type: 'button', class: 'mini' }, label);
      b.addEventListener('click', run);
      return b;
    };
    const send = button('이슈로 보내기', () => {
      send.disabled = true;
      void to.issue!().catch(() => '이슈로 보내지 못했습니다.').then((s) => {
        this.told.replaceChildren(h('span', {}, s));
        send.disabled = false;
      });
    });
    const area = <T>(label: string, by: string, rows: number, value: string, hint: string, read: (text: string) => T[] | Misread, put: (got: T[]) => void): HTMLElement => {
      const box = h('textarea', { rows, spellcheck: 'false', autocomplete: 'off', class: 'dew-rooms', placeholder: hint, 'aria-describedby': by });
      box.value = value;
      let was = value;
      box.addEventListener('change', () => {
        if (box.value === was) return;
        const got = read(box.value);
        const bad = !Array.isArray(got);
        bad ? box.setAttribute('aria-invalid', 'true') : box.removeAttribute('aria-invalid');
        if (bad) return this.refuse(label, `${u('읽지 못한 줄')} ${fmtCount(got.line)}: ${u(BAD_WORDS[got.why])}`);
        this.wrong.delete(label);
        was = box.value;
        put(got);
        this.keep();
      });
      return h('label', { class: 'field tall' }, h('span', { translate: 'no' }, label), box);
    };
    const first = h('select', {}, h('option', { value: '' }, '저마다 지금 땅에서'), h('option', { value: 'grade' }, '먼저 고르고 파기'), h('option', { value: 'pit' }, '먼저 파고 고르기'));
    first.value = set.first ?? '';
    first.addEventListener('change', () => {
      if (first.value === 'grade' || first.value === 'pit') set.first = first.value;
      else delete set.first;
      this.keep();
    });
    const word = (label: string, key: 'terrain' | 'skip' | 'keep' | 'clear', hint: string): HTMLElement => this.text(label, set[key] ?? '', (v) => {
      if (v) set[key] = v;
      else delete set[key];
      return '';
    }, u(hint));
    const soils = area(`${u('흙의 켜')} (${long})`, 'dig-soils', 3, soilText(set.soils, m), feet ? `${u('매립토')} | 5 | 1:1\n${u('점토')} | 10 | 1:0.5\n${u('풍화암')} | - | 1:0.3` : `${u('매립토')} | 1.5 | 1:1\n${u('점토')} | 3 | 1:0.5\n${u('풍화암')} | - | 1:0.3`, (s) => soilRows(s, m), (l) => void (l.length ? (set.soils = l) : delete set.soils));
    const cuts = area(`${u('단면을 자를 선')} (${long})`, 'dig-cuts', 2, cutText(set.cuts, m), feet ? '0 | 15 | 80 | 15' : '0 | 4.5 | 24 | 4.5', (s) => cutRows(s, m), (l) => void (l.length ? (set.cuts = l) : delete set.cuts));
    const spots = area(`${u('지금 땅의 점')} (${long})`, 'dig-spots', 3, spotText(set.spots, m), feet ? '0 | 0 | 100.5\n80 | 0 | 102\n80 | 60 | 103.5' : '0 | 0 | 30.5\n24 | 0 | 31\n24 | 18 | 31.6', (s) => spotRows(s, m), (l) => void (l.length ? (set.spots = l) : delete set.spots));
    const zones = area(`${u('계획 땅의 구역')} (${long})`, 'dig-zones', 3, zoneText(set.zones, m), feet ? `${u('마당')} | 101\n${u('주차장')} | 100 | 0 | 0 | 40 | 0 | 40 | 30 | 0 | 30` : `${u('마당')} | 31\n${u('주차장')} | 30.5 | 0 | 0 | 12 | 0 | 12 | 9 | 0 | 9`, (s) => zoneRows(s, m), (l) => void (l.length ? (set.zones = l) : delete set.zones));
    const plot = area(`${u('대지의 둘레')} (${long})`, 'dig-plot', 3, plotText(set.plot, m), feet ? '0 | 0\n80 | 0\n80 | 60\n0 | 60' : '0 | 0\n24 | 0\n24 | 18\n0 | 18', (s) => plotRows(s, m), (l) => void (l.length ? (set.plot = l) : delete set.plot));
    const bill = h('input', { type: 'checkbox' });
    bill.checked = !!set.bill;
    bill.addEventListener('change', () => {
      if (bill.checked) set.bill = true;
      else delete set.bill;
      this.keep();
    });
    this.view.setAttribute('aria-label', u('구덩이와 땅고르기의 평면'));
    this.view.style.cursor = 'auto';
    this.list = h('details', { class: 'groups', open: '' }, h('summary', {}, '구덩이와 땅고르기의 평면'), h('p', { class: 'hint' }, '굵은 선은 지금 땅에서의 윗가, 가는 선은 바닥가, 점선은 대지의 경계입니다. 붉은 굵은 선으로 두른 데는 경계를 넘거나 이웃한 것에 걸리는 데입니다. 땅고르기에서 빗금이 진한 데는 깎는 데, 옅은 데는 돋우는 데입니다.'), this.view,
      h('div', { class: 'acts' }, ...(to.show ? [button('모형에서 보기', () => to.show!())] : []), ...(to.issue ? [send] : [])));
    const live = (on: unknown): { open?: string } => (on ? { open: '' } : {});
    this.el.append(
      h('details', { class: 'groups', open: '' }, h('summary', {}, '지금 땅'),
        h('p', { class: 'hint', id: 'dig-spots' }, '높이 하나나, 모형의 지형이나, 점들로 넣습니다. 점이 있으면 점을, 없고 지형으로 볼 것을 적었으면 지형을 씁니다. 높이는 모두 층의 높이와 같은 기준입니다. 점은 한 줄에 「X | Y | 높이」(파일의 좌표)이고, 측량한 목록을 그대로 붙여도 됩니다. 점들은 세모로 이어 그 면을 땅으로 보고, 점들 밖은 셈하지 않습니다.'),
        h('div', { class: 'mold-list' }, this.field('ground'), word('지형으로 볼 것(모형의 이름이나 클래스)', 'terrain', '지형, IfcSite')), spots),
      h('details', { class: 'groups', open: '' }, h('summary', {}, '구덩이'),
        h('p', { class: 'hint' }, '앱은 이 값들을 정하지 않습니다. 비어 있으면 셈하지 않습니다. 버림이나 잡석이 없으면 0을 넣으세요.'),
        h('div', { class: 'mold-list' }, ...DIG_MUST.filter((k) => k !== 'ground').map((k) => this.field(k)), this.field('ext'))),
      h('details', { class: 'groups', open: '' }, h('summary', {}, '흙의 켜와 비탈'),
        h('p', { class: 'hint', id: 'dig-soils' }, '지금 땅에서부터 한 줄에 「흙의 이름 | 두께 | 비탈」을 넣으세요. 기운 땅이면 어디서나 그 자리의 땅에서부터 잰 두께입니다. 비탈은 세로 1에 가로로 벌어지는 만큼입니다(1:0.5). 곧게 파는 켜는 0을 넣으세요. 맨 밑의 켜만 두께를 -로 비울 수 있습니다. 그 비탈로 무너지지 않는지는 앱이 말하지 않습니다.'), soils,
        h('div', { class: 'mold-list' }, this.field('neck'))),
      h('details', { class: 'groups', ...live(grading(set)) }, h('summary', {}, '땅고르기'),
        h('p', { class: 'hint', id: 'dig-zones' }, '다 고른 뒤의 땅을 한 줄에 구역 하나씩 「구역의 이름 | 높이 | X | Y | X | Y | X | Y …」(파일의 좌표)로 넣으세요. 구역마다 높이 하나입니다. 점을 적지 않은 구역은 대지의 둘레에서 다른 구역을 뺀 나머지입니다.'), zones,
        h('p', { class: 'hint', id: 'dig-plot' }, '대지의 둘레는 한 줄에 점 하나씩 「X | Y」로 도는 차례대로 넣습니다. 비우면 모형의 대지(IfcSite)의 바깥 가를 봅니다.'), plot,
        h('p', { class: 'hint' }, '비탈은 세로 1에 가로로 벌어지는 만큼입니다(1:1.5). 옹벽처럼 곧게 세우면 0, 겉흙을 걷지 않으면 0을 넣으세요. 비어 있으면 땅고르기를 셈하지 않습니다. 깎기와 돋우기는 서로 지우지 않고 따로 냅니다.'),
        h('div', { class: 'mold-list' }, ...GRADE_MUST.map((k) => this.field(k)), this.field('grid')),
        h('p', { class: 'hint' }, '구덩이와 겹친 데의 흙을 한 번만 세려면 어느 것을 먼저 하는지 고르세요. 온 구덩이의 윗가가 한 구역 안에 들 때만 그 차례로 셈합니다.'),
        h('label', { class: 'field' }, h('span', {}, '땅고르기와 구덩이의 차례'), first)),
      h('details', { class: 'groups', open: '' }, h('summary', {}, '내갈 흙과 차'),
        h('p', { class: 'hint' }, '비우면 그것이 드는 값만 내지 않습니다. 부풀음은 1보다 큰 수(1.25), 다짐은 대개 1보다 작은 수(0.9)입니다. 부풀음은 차에 실어 나르는 흙에만 곱합니다.'),
        h('div', { class: 'mold-list' }, this.field('swell'), this.field('pack'), this.field('truck')), h('label', { class: 'inline' }, bill, h('span', {}, '물량 내역서에도 적기'))),
      h('details', { class: 'groups', ...live(set.skip || set.keep || set.clear || set.cuts) }, h('summary', {}, '묻히는 것과 이웃한 것'),
        h('p', { class: 'hint' }, '땅의 높이보다 밑에 있는 기초와 벽과 바닥과 기둥을 모두 묻히는 것으로 봅니다. 이름이나 클래스나 층에 든 말을 쉼표로 넣어 고르세요. 건드리지 않을 것(이웃한 건물이나 옛 기초)에는 구덩이가 걸리는지와 몇 m 들어가는지를 봅니다. 지하로 내려가는 경사로나 선큰의 바닥은 「위를 메우지 않을 바닥」에 넣어야 그 위를 되메우지 않습니다.'),
        h('div', { class: 'mold-list' }, word('없는 것으로 볼 것', 'skip', '담장, IfcRailing'), word('건드리지 않을 것', 'keep', '기존, 이웃 동'), word('위를 메우지 않을 바닥', 'clear', '경사로, 선큰')),
        h('p', { class: 'hint', id: 'dig-cuts' }, '단면은 한 줄에 「X | Y | X | Y」(파일의 좌표)로 선을 넣으면 거기서 자릅니다. 비우면 가장 깊은 바닥의 가운데를 지나는 두 선입니다.'), cuts),
      this.told,
      this.list,
    );
    this.show(null);
  }
  private readonly solve: Tools['solve'];
  /** 쓰지 않은 칸을 말한다 */
  private refuse(label: string, why: string): void {
    this.wrong.set(label, why);
    this.told.replaceChildren(data([...this.wrong].reverse().map(([k, v]) => `${k} · ${v}`).join(' / ')));
  }
  private keep(): void {
    if (!keepDigs(this.set)) this.told.textContent = uiText('값을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
    else if (this.wrong.size) this.refuse(...[...this.wrong].at(-1)!);
    else this.told.textContent = '';
    this.solve(structuredClone(this.set));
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
  /** 수 하나 */
  private field(key: DigNumber): HTMLElement {
    const { set, unit } = this;
    const lean = key === 'shave' || key === 'bank';
    const [k, tail] = key === 'truck' ? [unit.m3, unit.cube] : key === 'swell' || key === 'pack' || lean ? [1, ''] : [unit.m, unit.long];
    const must = key === 'ext' || ([...DIG_MUST, ...GRADE_MUST] as readonly string[]).includes(key);
    return this.text(key === 'ground' ? '지금 땅의 높이(층의 높이와 같은 기준)' : DIG_WORDS[key], set[key] === undefined ? '' : String(Number((set[key]! / k).toFixed(4))), (v) => {
      // 비탈은 「1:1.5」로도 적는다
      const { v: got, note } = v ? (lean && /[:\uff1a]/.test(v) ? ((s) => (Number.isNaN(s) ? { v: undefined, note: undefined } : { v: s, note: '' }))(slopeIn(v)) : readNumber(v, tail)) : { v: undefined, note: '' };
      if (v && got === undefined) return uiText(note ?? '수로 넣어 주세요');
      const [lo, hi] = DIG_RANGE[key];
      if (got !== undefined && !(got * k >= lo - 1e-9 && got * k <= hi + 1e-9)) return uiText(`${fmtNum(Number((lo / k).toPrecision(4)))} 이상이고 ${fmtNum(Number((hi / k).toPrecision(4)))} 이하여야 합니다`);
      if (got === undefined) delete set[key];
      else set[key] = got * k;
      return '';
    }, must ? '' : uiText('보지 않음'), tail);
  }
  show(board: DigBoard | null): void {
    this.list.hidden = !board;
    if (!board) return;
    const { found, grade: g } = board;
    const hits = [...found.clashes, ...(g?.over ? [g.over] : [])].filter((c) => c.over);
    const own = boxOf([...found.top, ...(g ? [...g.edge, ...g.zones.flatMap((z) => z.rim)] : []), ...hits.flatMap((c) => c.spot)]);
    const pad = 0.08 * Math.max(own[2] - own[0], own[3] - own[1], 1);
    const [x0, y1, w, high] = [own[0] - pad, own[3] + pad, own[2] - own[0] + 2 * pad, own[3] - own[1] + 2 * pad];
    const t = Math.max(w, high) / 100;
    const path = (segs: Segs): string => loopsIn(segs).map((l) => `M${Array.from({ length: l.length / 2 }, (_, i) => `${(l[i * 2]! - x0).toFixed(3)} ${(y1 - l[i * 2 + 1]!).toFixed(3)}`).join('L')}Z`).join('');
    this.view.setAttribute('viewBox', `0 0 ${w.toFixed(3)} ${high.toFixed(3)}`);
    this.view.style.aspectRatio = `${Math.max(0.6, Math.min(2.4, w / high)).toFixed(3)}`;
    const mesh = board.meshLines();
    const { plot } = found;
    const names = (g?.zones ?? []).map((z) => ((b) => ((t) => ((t.textContent = `${z.name} ${board.high(z.z)}`), t))(svg('text', { x: ((b[0] + b[2]) / 2 - x0).toFixed(3), y: (y1 - (b[1] + b[3]) / 2).toFixed(3), 'font-size': (3.4 * t).toFixed(3), 'text-anchor': 'middle', translate: 'no' })))(boxOf(z.rim)));
    this.view.replaceChildren(
      ...(g ? [hatched('dig-cut', 1.6 * t, 45, 0.5 * t), hatched('dig-fill', 2.6 * t, -45, 0.22 * t), svg('path', { d: path(g.cutIn), class: 'dig-cut' }), svg('path', { d: path(g.fillIn), class: 'dig-fill' })] : []),
      ...(mesh.length ? [svg('path', { d: Array.from({ length: mesh.length / 4 }, (_, i) => `M${(mesh[i * 4]! - x0).toFixed(3)} ${(y1 - mesh[i * 4 + 1]!).toFixed(3)}L${(mesh[i * 4 + 2]! - x0).toFixed(3)} ${(y1 - mesh[i * 4 + 3]!).toFixed(3)}`).join(''), class: 'dig-mesh', 'stroke-width': 0.15 * t })] : []),
      ...(g ? [...g.zones.map((z) => svg('path', { d: path(z.rim), class: 'dig-zone', 'stroke-width': 0.5 * t })), svg('path', { d: path(g.edge), class: 'dig-edge', 'stroke-width': 0.3 * t })] : []),
      ...found.floors.map((f) => svg('path', { d: path(f.rim), class: 'rim', 'stroke-width': 0.25 * t })),
      ...(plot.length ? [svg('path', { d: path(plot), class: 'seam', 'stroke-width': 0.5 * t })] : []),
      ...hits.map((c) => svg('path', { d: path(c.spot), class: 'new', 'stroke-width': 0.9 * t })),
      svg('path', { d: path(found.top), class: 'scaf', 'stroke-width': 0.7 * t }), ...names,
    );
  }
}

/** 표가 없을 때: 그 까닭만 */
const blank = (empty: string): BoardMade => ({ count: '', notes: [], empty, place: () => null as never, board: { width: () => 1, lay: function* () { yield; return null; }, csv: () => [] } });
/** 창을 연다 */
export function saveDigs(app: BoardApp): void {
  const { index } = app;
  boardDialog(app, {
    title: '터파기와 되메우기',
    table: '터파기와 되메우기',
    which: 'digs',
    tail: 'earthwork',
    hint: '지금 땅은 높이 하나나 점들이나 모형의 지형으로 넣고, 계획 땅을 넣으면 깎는 흙과 돋우는 흙도 따로 냅니다. 땅에 묻히는 기초와 지하층을 지을 구덩이에서 켜마다 파내는 흙과 되메울 부피와 내갈 흙과 차의 수를 냅니다. 이웃한 구덩이가 겹친 데는 한 번만 세고, 지하층의 속과 버림과 잡석은 되메우지 않습니다. 넣은 폭과 비탈과 두께와 계수로 센 것이고, 비탈이 무너지지 않는지와 흙막이와 물은 말하지 않습니다. 숨기거나 격리한 것과 상관없습니다.',
    early: '형상을 다 만든 뒤에 토량을 셈할 수 있습니다.',
    busy: '땅에 묻히는 것을 모으는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '터파기와 되메우기 CSV를 저장했습니다.', dxf: '터파기와 되메우기 DXF를 저장했습니다.', pdf: '터파기와 되메우기 PDF를 저장했습니다.' },
    scaled: true,
    find: async (host, stopped, counted) => {
      if (!(await counted.soil(stopped))) return { why: MUTE };
      const set = structuredClone(counted.digSet ?? readDigs());
      let now = await counted.digs(stopped);
      let turn = 0;
      let board: DigBoard | null = null;
      // 값이 비었어도 넣을 수 있게 칸은 남긴다
      const made = (): BoardMade => ((m) => {
        board = 'why' in m ? null : m.board;
        return 'why' in m ? blank(m.why) : m;
      })(digsMade(now, index));
      const first = made();
      const panel: BoardMade['panel'] = (redo, close) => {
        const desk = new DigDesk(set, pourUnit(index.lengthUnit.toMetre), {
          solve: (next) => {
            counted.digSet = next;
            const mine = ++turn;
            const stale = (): boolean => stopped() || mine !== turn;
            // 기초가 많으면 몇 초가 걸린다: 앞의 답을 지금 값의 답으로 읽지 않게 한다
            const late = setTimeout(() => stale() || redo(blank('넣은 값으로 다시 셈하는 중입니다.')), 300);
            void counted.digs(stale).then((found) => {
              clearTimeout(late);
              if (stale()) return;
              now = found;
              redo(made());
              desk.show(board);
            });
          },
          show: app.route && (() => {
            const own = board;
            const wires = own?.wires();
            if (!own || !wires) return;
            close();
            if (app.stage) widen(app.stage);
            app.route!({ label: own.found.pit ? `${own.cube(own.found.dig)} ${own.unit.cube}` : `${own.cube(own.grade!.cut)} · ${own.cube(own.grade!.fill)} ${own.unit.cube}`, words: own.found.pit ? ['구덩이:', '구덩이 지우기'] : ['깎기와 돋우기:', '땅고르기 지우기'], line: { id: 'way', positions: wires.positions, origin: wires.origin!, color: [0.85, 0.35, 0.05, 1], fit: false } });
          }),
          issue: app.issues && (async () => {
            if (!board) return '';
            const own = board;
            const ids = own.found.clashes.flatMap((c) => (c.over && c.id !== undefined && !fileOf(c.id) ? [c.id] : []));
            const got = ids.length ? await host.client.query<string[]>({ q: 'guids', ids: Uint32Array.from(ids) }) : [];
            const list = digIssues(own, new Map(ids.map((id, i) => [id, got[i] ?? ''])));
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
