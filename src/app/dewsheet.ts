/**
 * 결로 보기(113차)의 표와 그림(순수 — DOM 없음): 부위마다 한 줄, 부위마다의 단면에 온도와 이슬점의 두 선과 맺히는 자리, 켜의 경계마다의 값, 달마다 쌓이고 남는 양, 층마다 맺히는 벽의 평면, 셈한 조건. 셈은 dewjobs.ts와 dewgauge.ts, 칸은 kindcell.ts와 thermsheet.ts tableCells.
 *
 * - 단위는 파일의 단위와 상관없이 mm · °C · Pa · g/m²다(열관류율 표와 같다)
 * - 이슬점의 선은 그 자리의 수증기압의 이슬점이다. 두 선이 만나는 자리에서 맺힌다
 * - 단면의 켜의 너비는 두께의 비에 가장 좁은 너비를 둔 것이다: 방습지처럼 얇은 켜도 보인다
 * - 평면의 무늬는 맺히는 데마다 다르고, 그 뜻을 그 그림의 밑에 적는다
 * - 앱은 어느 기준에 맞는지를 말하지 않는다. 셈하지 못한 부위는 까닭을 적고, 맺히지 않는다고 하지 않는다
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import { DIM } from './chains';
import { plaque } from './climbmarks';
import { AIR_UNITS, AIR_WORDS, AIRS } from './dewbook';
import { dewPoint } from './dewgauge';
import { type DewPane, type DewPart, type DewsFound, type DewSolved, type Lack, NEVER, type Place, placesOf } from './dewjobs';
import { paneWord } from './dewpanes';
import { fmtCount, fmtNum } from './format';
import { layCells, widthFor, type Cell, type Room } from './joinerysheet';
import { kindCell, type KindCell } from './kindcell';
import type { Paced, PlanCut, PlanLine } from './plancut';
import { strokesIn } from './progsheet';
import type { Lettering } from './roomtext';
import { uiText } from './screen';
import { FILM_WORDS, PART_WORDS, PARTS, plainStuff, stackText, type Layer } from './thermbook';
import { tableCells, type Table } from './thermsheet';

const LAYER = 'IfcThermal';
export const MONTHS = ['1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월', '12월'] as const;
/** 셈하지 못한 까닭 */
export const LACK_WORDS: Readonly<Record<Lack, string>> = {
  layers: '켜를 모름', side: '켜를 쌓는 쪽이 적혀 있지 않아 어느 켜가 밖인지 모름', flow: '바람이 지나는 공기층이 있어 이 방법이 맞지 않음', stud: '샛기둥이 있어 켜가 고르지 않음',
  lambda: '열전도율 없음', damp: '습기 저항 없음', both: '습기 저항이 마를 때와 습할 때에 다름', thin: '두께가 없는 켜의 sd 없음', gap: '공기층의 열저항이나 sd 없음', film: '표면 열저항 없음', air: '온도나 습도 없음', value: '열관류율 없음',
};
/** 어디에 맺히는지 */
export type Damp = 'both' | 'skin' | 'inner' | 'dry' | 'blind';
export const DAMPS: readonly Damp[] = ['both', 'skin', 'inner', 'dry', 'blind'];
export const DAMP_WORDS: Readonly<Record<Damp, string>> = { both: '안쪽 표면과 켜 사이에 맺힘', skin: '안쪽 표면에 맺힘', inner: '켜 사이에 맺힘', dry: '맺히지 않음', blind: '셈하지 못한 부위' };
/** 평면의 무늬: 종이에서의 짙기, DXF의 색(3D의 칠과 같은 빨강 · 주황 · 파랑 · 초록 · 회색), 빗금의 쪽과 사이 */
const LOOKS: Readonly<Record<Damp, { tone: number; color: number; slope?: 1 | -1; gap?: number }>> = { both: { tone: 0.15, color: 10 }, skin: { tone: 0.5, color: 30 }, inner: { tone: 0.8, color: 150, slope: 1, gap: 0.4 }, dry: { tone: 0.95, color: 112 }, blind: { tone: 1, color: 8, slope: -1, gap: 0.8 } };

const one = (v: number): string => fmtNum(Number(v.toFixed(1)) + 0);
/** g/m². 작은 것은 소수 둘째 자리까지 */
const grams = (kg: number): string => fmtNum(Number((kg * 1000).toFixed(kg * 1000 < 10 ? 2 : 1)));
const mm = (m: number): string => fmtNum(Number((m * 1000).toPrecision(5)));
const natural = new Intl.Collator('en', { numeric: true });

/** 달들의 글: 이어진 달은 「11월 ~ 2월」로 */
export function monthsText(list: readonly number[]): string {
  if (list.length === 12) return uiText('열두 달');
  const has = new Set(list);
  return list.filter((m) => !has.has((m + 11) % 12)).map((m) => {
    let end = m;
    while (has.has((end + 1) % 12)) end = (end + 1) % 12;
    return end === m ? uiText(MONTHS[m]!) : `${uiText(MONTHS[m]!)} ~ ${uiText(MONTHS[end]!)}`;
  }).join(' · ');
}
export const dampIn = ({ solved: s }: DewPart): Damp => (!s ? 'blind' : s.skinWet.length ? (s.innerWet.length ? 'both' : 'skin') : s.innerWet.length ? 'inner' : 'dry');
/** 창과 문의 겉의 답: 맺히는 때. 온 창의 값만 알면 맺히지 않는다고 하지 않는다 */
export const paneText = ({ face, what }: Pick<DewPane, 'face' | 'what'>, monthly: boolean): string => (!face ? uiText('모름') : face.wet.length ? (monthly ? monthsText(face.wet) : uiText('맺힘')) : uiText(what === 'whole' ? '평균으로는 맺히지 않음' : '맺히지 않음'));
/** 「창 (유리)」 */
export const paneName = ({ part, what }: Pick<DewPane, 'part' | 'what'>): string => ((w) => `${uiText(PART_WORDS[part])}${w ? ` (${uiText(w)})` : ''}`)(paneWord(part, what));
/** 창과 문의 겉을 어떻게 셈했는지 */
export const PANE_NOTE = '창과 문과 유리벽의 겉은 열관류율과 방 쪽 표면 열저항에서 셈했습니다. 온 창의 열관류율은 유리와 틀을 고르게 본 값이라 어림입니다. 평균으로는 맺히지 않아도 유리와 틀 가운데 더 찬 쪽에는 맺힐 수 있습니다. 가운데보다 찬 유리의 가장자리는 보지 않았습니다.';
export const layerName = (l: Layer): string => (l.air ? uiText('공기층') : l.bare ? uiText('재료 모름') : l.name);
export const layersText = (l: readonly Layer[]): string => l.map((x) => `${layerName(x)} ${mm(x.thick)}`).join(' | ');
/** 까닭들의 글 */
export const lackText = (p: Pick<DewPart, 'lacks'>): string => p.lacks.map(({ why, names }) => `${uiText(LACK_WORDS[why])}${why !== 'film' && names.some(Boolean) ? `: ${names.map((n) => n || uiText('재료 모름')).join(', ')}` : ''}`).join(' · ');

/** 켜의 단면 하나: 밖(맞은쪽)은 왼쪽, 안(보는 방)은 오른쪽. at은 보일 때, wet은 켜 사이에 물이 있는지, ends는 두 쪽의 이름 */
export function sectionArt({ layers, solved: s }: { layers: readonly Layer[]; solved: DewSolved }, { id, at, wet, ends = [uiText('밖'), uiText('안')] }: { id: ExpressId; at: number; wet: boolean; ends?: readonly [string, string] }, pen: Lettering): NonNullable<KindCell['art']> {
  const t = DIM * pen.size;
  const m = s.moments[at]!;
  const { ti, te } = s.airs[at]!;
  const own = layers.filter((l) => !l.air || l.thick > 0);
  const all = own.reduce((v, l) => v + Math.max(0, l.thick), 0) || 1;
  const wides = own.map((l) => Math.max(1.8 * t, (Math.max(0, l.thick) / all) * 26 * t));
  const starts = wides.reduce((l, w) => [...l, l.at(-1)! + w], [0]);
  const [side, high, lead] = [3.5 * t, 15 * t, 4 * t];
  const dews = m.p.map((v) => Math.max(-40, dewPoint(v)));
  const temps = [...m.t, ...dews, ti, te, m.dew];
  const [low, top] = [Math.floor(temps.reduce((a, b) => Math.min(a, b)) / 5 - 0.1) * 5, Math.ceil(temps.reduce((a, b) => Math.max(a, b)) / 5 + 0.1) * 5];
  const step = [5, 10, 20].find((d) => (top - low) / d <= 8) ?? 20;
  const wide = lead + 2 * side + starts.at(-1)!;
  return {
    wide, high: high + 1.6 * t, below: 2 * t, over: 0,
    draw: (sheet, x, base, room): void => {
      const x0 = x + (room - wide) / 2 + lead;
      const on = (sheetAt: number, share: number): number => x0 + side + (starts[sheetAt] ?? starts.at(-1)!) + share * (wides[sheetAt] ?? 0);
      const y = (v: number): number => base + ((v - low) / (top - low)) * high;
      const sign: NonNullable<PlanCut['signs']>[number] = { id, layer: LAYER, lines: [], texts: [] };
      const bold: typeof sign = { id, layer: LAYER, lines: [], texts: [], bold: true };
      const wall: typeof sign = { id, layer: 'IfcWall', lines: [], texts: [] };
      const text = (s1: string, cx: number, cy: number): void => void sign.texts.push({ text: s1, x: cx, y: cy, height: t, width: pen.wide(s1) * t });
      for (let v = Math.ceil(low / step) * step; v <= top; v += step) {
        sign.lines.push({ points: [x0 - 0.4 * t, y(v), x0, y(v)], closed: false });
        text(fmtNum(v), x0 - 0.8 * t - (pen.wide(fmtNum(v)) * t) / 2, y(v));
      }
      sign.lines.push({ points: [x0, y(low), x0, y(top)], closed: false });
      for (const v of starts) wall.lines.push({ points: [x0 + side + v, base, x0 + side + v, base + high], closed: false });
      wall.lines.push({ points: [x0 + side, base, x0 + side + starts.at(-1)!, base], closed: false }, { points: [x0 + side, base + high, x0 + side + starts.at(-1)!, base + high], closed: false });
      own.forEach((_, i) => text(String(i + 1), (on(i, 0) + on(i, 1)) / 2, base - 0.9 * t));
      // 방의 이름이 길면 칸 밖으로 나가지 않게 안쪽으로
      const [left, right] = ends.map((v) => Math.max(side, pen.wide(v) * t) / 2) as [number, number];
      text(ends[0], x0 + left, base + high + 0.9 * t);
      text(ends[1], on(own.length, 0) + side - right, base + high + 0.9 * t);
      const go = (l: readonly number[]): number[] => s.spots.flatMap((q, i) => [on(q.sheet, q.share), y(l[i]!)]);
      const end = on(own.length, 0);
      bold.lines.push({ points: [x0, y(te), x0 + side * 0.4, y(te), ...go(m.t), end + side * 0.6, y(ti), end + side, y(ti)], closed: false });
      // 이슬점은 끊은 선
      sign.lines.push(...dashed([x0, y(dews[0]!), ...go(dews), end + side, y(m.dew < -40 ? -40 : m.dew)], 0.9 * t, 0.5 * t));
      const marks = [...(wet ? s.spots.flatMap((q, i) => (i && i < s.spots.length - 1 && (m.rate[i]! > 0 || (s.year?.months[at]!.held[i] ?? 0) > 1e-6) ? [[on(q.sheet, q.share), y(m.t[i]!)]] : [])) : []), ...(m.wet ? [[end, y(m.t.at(-1)!)]] : [])];
      for (const [a, b] of marks) {
        const ring = Array.from({ length: 12 }, (_, k) => [a! + 0.55 * t * Math.cos((k * Math.PI) / 6), b! + 0.55 * t * Math.sin((k * Math.PI) / 6)]).flat();
        sign.lines.push({ points: ring, closed: true });
        (sheet.fills ??= []).push({ id, layer: LAYER, regions: [[ring]], mat: uiText('맺히는 자리'), look: { tone: 0.15, color: 10, strokes: [] } });
      }
      sheet.signs!.push(wall, bold, sign);
    },
  };
}

export class DewBoard {
  readonly parts: DewPart[];
  readonly panes: DewPane[];
  readonly counts: Readonly<Record<Damp, number>>;
  constructor(readonly found: DewsFound, private readonly unit: Pick<ModelIndexData['lengthUnit'], 'toMetre'>) {
    this.parts = [...found.parts].sort((a, b) => PARTS.indexOf(a.part) - PARTS.indexOf(b.part) || natural.compare(a.name, b.name) || b.area - a.area);
    this.panes = [...found.panes].sort((a, b) => natural.compare(a.mark, b.mark) || b.area - a.area);
    this.counts = Object.fromEntries(DAMPS.map((d) => [d, this.parts.filter((p) => dampIn(p) === d).length])) as Record<Damp, number>;
  }
  private get id(): ExpressId {
    return this.parts[0]?.ids[0] ?? 0;
  }
  /** 그 때의 이름. 한 때면 빈 글 */
  private when(i: number): string {
    return this.found.monthly ? uiText(MONTHS[i]!) : '';
  }
  private place(layers: readonly Layer[], { at, inside }: Pick<Place, 'at' | 'inside'>): string {
    return inside ? `${layerName(layers[at]!)} ${uiText('속')}` : `${layerName(layers[at - 1]!)} | ${layerName(layers[at]!)}`;
  }
  /** 보일 때: 켜 사이에 가장 많이 맺히는 때, 없으면 안쪽 표면이 이슬점에 가장 가까운 때 */
  private shown(s: DewSolved): number {
    if (!s.year || !s.innerWet.length) return s.worst;
    return s.innerWet.reduce((m, i) => (s.year!.months[i]!.gain > s.year!.months[m]!.gain ? i : m));
  }
  /** 물이 있는 자리들: 달마다면 가장 많이 쌓인 때의 것, 한 때면 맺히는 빠르기(kg/(m²·일)) */
  places({ solved: s }: DewPart): Place[] {
    return s ? placesOf(s.spots, s.year ? s.year.peak.held : s.moments[0]!.rate.map((v) => v * 86400)) : [];
  }

  notes(): string[] {
    const u = uiText;
    const { found, counts } = this;
    const { left, therms: { parts, found: g } } = found;
    const skipped = [[left.other, '땅과 난방하지 않는 방에 닿는 면'], [left.open, '열관류율을 넣지 않은 창과 문과 유리벽'], [left.edge, '벽의 끝과, 벽면에 드러난 바닥판과 기둥과 보']] as const;
    const solved = this.parts.filter((p) => p.solved);
    const names = (l: readonly number[]): string => l.map((i) => parts.floors[i]!.floor.name).join(' · ');
    return [
      u('켜를 곧게 지나는 열과 습기만 정상 상태로 셈했습니다(Glaser 방법). 비와 바람, 틈으로 새는 공기, 재료가 빨아들이고 머금는 물, 귀와 이음은 보지 않았습니다. 어느 기준에 맞는지는 말하지 않습니다.'),
      u('포화 수증기압은 Tetens의 식(0 °C 밑은 얼음 위)이고, 공기의 습기 투과율은 2 × 10⁻¹⁰ kg/(m·s·Pa)로 보았습니다. 온도와 습도와 재료의 값은 사용자가 넣은 값이거나 파일에 적힌 값입니다.'),
      ...(solved.length ? [u('켜가 고르게 이어진 것으로 보았습니다. 파일에 부품으로 적히지 않은 샛기둥과 철물은 알 수 없습니다.')] : []),
      ...(solved.some((p) => p.layers!.some((l) => l.air)) ? [u('공기층은 바람이 지나지 않는 것으로 셈했습니다. 바깥으로 트인 공기층이면 이 셈이 맞지 않습니다.')] : []),
      ...(found.monthly && solved.some((p) => p.solved!.year!.from >= 0) ? [u('쌓이는 양은 마른 채로 맺히기 시작하는 달부터 열두 달을 센 것입니다. 달의 끝에 남은 양을 적었고, 한 해 뒤에 남은 것은 해마다 쌓입니다.')] : []),
      ...(counts.skin || counts.both ? [u('안쪽 표면에 맺히는지는 표면 온도가 안의 이슬점보다 낮은지로 보았고, 그 양은 셈하지 않았습니다.')] : []),
      ...(found.panes.length ? [u(PANE_NOTE)] : []),
      ...(counts.blind ? [u(`셈하지 못한 부위가 ${fmtCount(counts.blind)}가지 있습니다. 맺히지 않는다는 뜻이 아닙니다.`)] : []),
      ...skipped.flatMap(([v, text]) => (v > 0.05 ? [`${u('넣지 않은 면:')} ${u(text)} ${one(v)} m²`] : [])),
      ...(g.lost.length ? [`${u('외곽선을 찾지 못해 넣지 못한 층:')} ${names(g.lost)}`] : []),
      ...(parts.mute.length ? [`${u('해석 기능이 멈춰 넣지 못한 겹친 파일:')} ${parts.mute.join(' · ')}`] : []),
    ];
  }

  private row(p: DewPart): string[] {
    const u = uiText;
    const head = [stackText(p.name), u(PART_WORDS[p.part]), one(p.area)];
    const layers = p.layers ? layersText(p.layers) : '';
    if (!p.solved) return [...head, '-', '-', u('모름'), u('모름'), '', '', ...(this.found.monthly ? [''] : []), [lackText(p), layers].filter(Boolean).join(' — ')];
    const s = p.solved;
    const [m, places] = [s.moments[s.worst]!, this.places(p)];
    const total = places.reduce((v, x) => v + x.value, 0);
    const at = ((w) => (w ? ` (${w})` : ''))(this.when(s.worst));
    const says = (l: readonly number[]): string => (l.length ? (this.found.monthly ? monthsText(l) : u('맺힘')) : u('맺히지 않음'));
    return [
      ...head, `${one(m.t.at(-1)!)}${at}`, `${one(m.dew)}${at}`, says(s.skinWet), says(s.innerWet), places.map((x) => this.place(p.layers!, x)).join(' · '),
      total ? `${grams(total)}${s.year ? ` (${uiText(MONTHS[s.year.peak.month]!)})` : ''}` : '',
      ...(s.year ? [!s.innerWet.length ? '' : s.year.left ? grams(s.year.left) : u('다 마름')] : []),
      layers,
    ];
  }
  /** 까닭이나, 어림인지와 넓이의 뜻 */
  private paneRemark(p: DewPane): string {
    return lackText(p) || uiText(p.what === 'whole' ? '유리와 틀을 고르게 본 어림' : '넓이는 유리와 틀을 더한 것');
  }
  /** 부위 하나의 경계마다: 두 표면과 켜의 경계와, 켜의 속에서 맺히는 자리 */
  private edges(p: DewPart): { name: string; deep: number; t: number; dew: number; sat: number; p: number; wet: number }[] {
    const s = p.solved!;
    const m = s.moments[this.shown(s)]!;
    const last = s.spots.length - 1;
    const wet = s.year ? s.year.months[this.shown(s)]!.held : m.rate.map((v) => v * 86400);
    let deep = 0;
    const from = p.layers!.map((l) => ((d) => ((deep += Math.max(0, l.thick)), d))(deep));
    // 두께가 없는 공기층은 점이 없다
    const own = p.layers!.filter((l) => !l.air || l.thick > 0);
    const start = own.map((l) => from[p.layers!.indexOf(l)]!);
    return s.spots.flatMap(({ sheet, share }, i) => {
      if (share > 0 && !(m.rate[i]! > 0 || wet[i]! > 0)) return [];
      const name = !i ? uiText('바깥 표면') : i === last ? uiText('안쪽 표면') : this.place(own, { at: sheet, inside: share > 0 });
      return [{ name, deep: i === last ? deep : start[sheet]! + share * own[sheet]!.thick, t: m.t[i]!, dew: dewPoint(m.p[i]!), sat: m.sat[i]!, p: m.p[i]!, wet: i && i < last ? Math.max(0, wet[i]!) : 0 }];
    });
  }

  tables(): Table[] {
    const u = uiText;
    const { found } = this;
    const { set, monthly, therms } = found;
    const solved = this.parts.filter((p) => p.solved);
    const rate = monthly ? u('가장 많이 쌓인 양 (g/m²)') : u('맺히는 빠르기 (g/(m²·일))');
    const out: Table[] = [{
      mark: u('부위마다의 결로'), count: u(`모두 ${fmtCount(this.parts.length)}가지`),
      heads: [u('번호'), u('부위'), `${u('넓이')} (m²)`, `${u('안쪽 표면 온도')} (°C)`, `${u('안의 이슬점')} (°C)`, u('안쪽 표면'), u('켜 사이'), u('맺히는 자리'), rate, ...(monthly ? [u('한 해 뒤에 남는 양 (g/m²)')] : []), `${u('켜 — 밖에서 안으로')} (mm)`],
      rows: this.parts.map((p) => this.row(p)),
    }];
    if (this.panes.length) out.push({
      mark: u('창과 문과 유리벽의 겉'), count: u(`모두 ${fmtCount(this.panes.length)}가지`),
      heads: [u('번호'), u('부위'), `${u('넓이')} (m²)`, `${u('열관류율')} (W/(m²·K))`, `${u('안쪽 표면 온도')} (°C)`, `${u('안의 이슬점')} (°C)`, u('안쪽 표면'), u('비고')],
      rows: this.panes.map((p) => {
        const at = p.face && monthly ? ` (${this.when(p.face.worst)})` : '';
        return [stackText(p.mark), paneName(p), one(p.area), p.u === undefined ? '-' : fmtNum(p.u), p.face ? `${one(p.face.t[p.face.worst]!)}${at}` : '-', p.face && Number.isFinite(p.face.dew[p.face.worst]!) ? `${one(p.face.dew[p.face.worst]!)}${at}` : '-', paneText(p, monthly), this.paneRemark(p)];
      }),
    });
    for (const p of solved) {
      const at = this.when(this.shown(p.solved!));
      out.push({
        mark: `${stackText(p.name)}: ${u('켜의 경계마다')}`, count: at,
        heads: [u('경계'), `${u('밖에서')} (mm)`, `${u('온도')} (°C)`, `${u('이슬점')} (°C)`, `${u('포화 수증기압')} (Pa)`, `${u('수증기압')} (Pa)`, monthly ? u('그 달의 끝에 있는 물 (g/m²)') : rate],
        rows: this.edges(p).map((e) => [e.name, mm(e.deep), one(e.t), Number.isFinite(e.dew) ? one(e.dew) : '-', fmtNum(Math.round(e.sat)), fmtNum(Math.round(e.p)), e.wet > 1e-9 ? grams(e.wet) : '']),
      });
    }
    for (const p of solved) {
      const y = p.solved!.year;
      if (!y || !(p.solved!.innerWet.length || p.solved!.skinWet.length)) continue;
      out.push({
        mark: `${stackText(p.name)}: ${u('달마다')}`, count: '',
        heads: [u('달'), `${u('안쪽 표면 온도')} (°C)`, `${u('안의 이슬점')} (°C)`, u('안쪽 표면'), u('켜 사이에 맺힌 양 (g/m²)'), u('달의 끝에 남은 양 (g/m²)')],
        rows: y.months.map((m, i) => [u(MONTHS[i]!), one(m.t.at(-1)!), one(m.dew), m.wet ? u('맺힘') : '', m.gain > 1e-6 ? grams(m.gain) : '', ((v) => (v > 1e-6 ? grams(v) : ''))(m.held.reduce((a, b) => a + b, 0))]),
      });
    }
    const stuffs = [...new Set(this.parts.flatMap((p) => (p.layers ?? []).flatMap((l) => (l.air || l.bare ? [] : [plainStuff(l.name)]))))].sort(natural.compare);
    if (stuffs.length) {
      const { known, damp } = therms.parts;
      const own = (of: Record<string, number> | undefined, k: string): number | undefined => (of && Object.hasOwn(of, k) ? of[k] : undefined);
      out.push({
        mark: u('재료의 값'), count: '', heads: [u('재료'), 'λ (W/(m·K))', 'μ', 'sd (m)', u('어디서')],
        rows: stuffs.map((s) => {
          const [l, m, d, f] = [own(therms.set.lambda, s), own(set.mu, s), own(set.sd, s), damp.get(s)];
          const file = [f?.dry, f?.wet].flatMap((v) => (v === undefined ? [] : [fmtNum(Number(v.toPrecision(4)))]));
          const from = [[l !== undefined || known.has(s), l !== undefined], [d !== undefined || m !== undefined || !!file.length, d !== undefined || m !== undefined]].map(([has, mine]) => (has ? u(mine ? '넣은 값' : '파일에 적힘') : u('없음')));
          return [s, ((v) => (v === undefined ? '-' : fmtNum(Number(v.toPrecision(4)))))(l ?? known.get(s)), d !== undefined ? '' : m !== undefined ? fmtNum(m) : [...new Set(file)].join(' / ') || '-', d === undefined ? '' : fmtNum(d), [...new Set(from)].join(' · ')];
        }),
      });
    }
    const film = therms.set.film ?? {};
    out.push({
      mark: u('셈한 조건'), count: '', heads: [u('무엇'), u('값')],
      rows: [
        ...AIRS.map((k) => [`${u(AIR_WORDS[k])} (${AIR_UNITS[k]})`, set[k]?.length === 12 ? `${u('1월부터')}: ${set[k]!.map((v) => fmtNum(v)).join(' · ')}` : set[k] ? fmtNum(set[k]![0]!) : u('없음')]),
        ...(['wall', 'roof', 'floor', 'air'] as const).map((k) => [`${u('표면 열저항')}: ${u(FILM_WORDS[k])} (m²·K/W)`, film[k] === undefined ? u('없음') : fmtNum(film[k]!)]),
        ...(this.parts.some((p) => p.layers?.some((l) => l.air)) ? [[`${u('바람이 지나지 않는 공기층')} (m²·K/W · sd m)`, [therms.set.gap, set.gap].map((v) => (v === undefined ? u('없음') : fmtNum(v))).join(' · ')]] : []),
      ],
    });
    return out;
  }

  /** 층 하나의 평면: 외곽선과, 맺히는 데마다 무늬가 다른 바깥벽 */
  private plan(level: number, pen: Lettering): Cell | null {
    const { floors } = this.found.therms.parts;
    const outer = floors[level]!.lines[0];
    const bands = this.parts.filter((p) => p.part === 'wall').flatMap((p) => p.faces.filter((f) => f.level === level).map((f) => ({ p, state: dampIn(p), runs: runsOf(f.P) })));
    if (!bands.length) return null;
    const t = DIM * pen.size;
    const deep = (p: DewPart): number => Math.max(0.15, Math.min(0.6, (p.layers ?? []).reduce((v, l) => v + l.thick, 0) || 0.2));
    const all = [...outer.flat(), ...bands.flatMap((b) => b.runs.flatMap((r) => [...r.a, ...r.b]))];
    const box = all.reduce<[number, number, number, number]>((m, v, i) => (i % 2 ? [m[0], Math.min(m[1], v), m[2], Math.max(m[3], v)] : [Math.min(m[0], v), m[1], Math.max(m[2], v), m[3]]), [Infinity, Infinity, -Infinity, -Infinity]);
    const pad = 1.5 * t + bands.reduce((m, b) => Math.max(m, pen.wide(stackText(b.p.name)) * t), 0);
    const words = DAMPS.filter((d) => bands.some((b) => b.state === d)).map((d) => ({ d, text: uiText(DAMP_WORDS[d]) }));
    const wide = words.reduce((m, w) => Math.max(m, (2.8 + pen.wide(w.text)) * t), box[2] - box[0] + 2 * pad);
    const others = this.parts.filter((p) => p.part !== 'wall' && p.faces.some((f) => f.level === level));
    return kindCell({
      id: this.id, layer: LAYER, plate: (...at) => plaque(...at), heads: [], lines: [], count: '',
      mark: `${floors[level]!.floor.name} ${uiText('결로 평면')}`, rows: [...others.map((p) => `${uiText(PART_WORDS[p.part])} ${stackText(p.name)}: ${uiText(DAMP_WORDS[dampIn(p)])}`), ...this.panes.filter((p) => p.levels.includes(level) && p.face?.wet.length).map((p) => `${paneName(p)} ${stackText(p.mark)}: ${uiText(DAMP_WORDS.skin)}`)],
      art: {
        wide, high: box[3] - box[1] + 2 * pad, below: (1.7 * words.length + 0.2) * t, over: 0,
        draw: (sheet, x, base, room): void => {
          const [dx, dy] = [x + (room - (box[2] - box[0])) / 2 - box[0], base + pad - box[1]];
          const go = (l: readonly number[]): number[] => l.map((v, i) => v + (i % 2 ? dy : dx));
          const wall: NonNullable<PlanCut['signs']>[number] = { id: this.id, layer: 'IfcWall', lines: outer.map((l): PlanLine => ({ points: go(l), closed: true })), texts: [] };
          const sign: typeof wall = { id: this.id, layer: LAYER, lines: [], texts: [] };
          const paint = (id: ExpressId, d: Damp, ring: number[]): void => {
            const { tone, color, slope, gap } = LOOKS[d];
            (sheet.fills ??= []).push({ id, layer: 'IfcWall', regions: [[ring]], mat: uiText(DAMP_WORDS[d]), look: { tone, color, strokes: slope ? strokesIn([ring], slope, gap! * t) : [] } });
          };
          for (const { p, state, runs } of bands) {
            for (const { a, b, n } of runs) {
              const w = deep(p);
              const ring = go([...a, ...b, b[0] - n[0] * w, b[1] - n[1] * w, a[0] - n[0] * w, a[1] - n[1] * w]);
              paint(p.ids[0]!, state, ring);
              wall.lines.push({ points: ring, closed: true });
            }
            const long = runs.reduce((m, r) => (Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1]) > Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1]) + 1e-6 ? r : m));
            const size = pen.wide(stackText(p.name)) * t;
            const off = (Math.abs(long.n[0]) * size + Math.abs(long.n[1]) * t) / 2 + 0.6 * t;
            const [cx, cy] = go([(long.a[0] + long.b[0]) / 2 + long.n[0] * off, (long.a[1] + long.b[1]) / 2 + long.n[1] * off]);
            sign.texts.push({ text: stackText(p.name), x: cx!, y: cy!, height: t, width: size });
          }
          words.forEach(({ d, text }, k) => {
            const v = base - (0.7 + 1.7 * k) * t;
            const chip = [x, v - 0.6 * t, x + 2.2 * t, v - 0.6 * t, x + 2.2 * t, v + 0.6 * t, x, v + 0.6 * t];
            paint(this.id, d, chip);
            sign.lines.push({ points: chip, closed: true });
            sign.texts.push({ text, x: x + 2.8 * t + (pen.wide(text) * t) / 2, y: v, height: t, width: pen.wide(text) * t, left: true });
          });
          sheet.signs!.push(wall, sign);
        },
      },
    }, pen);
  }

  private cells(pen: Lettering, room: Room): Cell[] {
    const [first, ...rest] = this.tables().map((x) => tableCells([x], { id: this.id, layer: LAYER }, pen, room));
    const sections = this.parts.filter((p) => p.solved).map((p) => kindCell({
      id: this.id, layer: LAYER, plate: (...at) => plaque(...at), heads: [], lines: [], mark: stackText(p.name), count: [uiText(PART_WORDS[p.part]), this.when(this.shown(p.solved!))].filter(Boolean).join(' · '),
      rows: [p.layers!.filter((l) => !l.air || l.thick > 0).map((l, i) => `${i + 1} ${layerName(l)} ${mm(l.thick)}`).join(' · '), `${uiText('굵은 선은 온도, 끊은 선은 이슬점(°C)이고, 까만 점에서 맺힙니다. 켜의 너비는 두께의 비와 다를 수 있습니다.')}`, uiText(DAMP_WORDS[dampIn(p)])],
      art: ((s, at) => sectionArt({ layers: p.layers!, solved: s }, { id: this.id, at, wet: this.places(p).length > 0 && (!s.year || s.year.months[at]!.gain > 1e-6 || s.year.months[at]!.held.some((v) => v > 1e-6)) }, pen))(p.solved!, this.shown(p.solved!)),
    }, pen));
    const plans = this.found.therms.parts.floors.flatMap((_, i) => this.plan(i, pen) ?? []);
    return [...(first ?? []), ...sections, ...plans, ...rest.flat()];
  }
  width(pen: Lettering): number {
    return widthFor(this.cells(pen, { w: Infinity, h: Infinity }), pen);
  }
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    yield;
    const k = this.unit.toMetre;
    return layCells(this.cells(pen, room), { id: this.id, layer: LAYER, notes: this.notes() }, k > 0 && Number.isFinite(k) ? k : 1, pen, room);
  }
  /** CSV: 부위마다 한 줄, 그 때마다, 켜의 경계마다 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const real = (v: number | undefined, d = 4): number | null => (v === undefined || !Number.isFinite(v) ? null : Number(v.toFixed(d)));
    const g = (kg: number): number | null => (kg > 0 ? real(kg * 1000) : null);
    const head = (kind: string, p: DewPart): string[] => [u(kind), stackText(p.name), u(PART_WORDS[p.part])];
    return [
      [u('구분'), u('번호'), u('부위'), `${u('넓이')} (m²)`, u('달'), u('경계'), `${u('밖에서')} (mm)`, `${u('온도')} (°C)`, `${u('이슬점')} (°C)`, `${u('포화 수증기압')} (Pa)`, `${u('수증기압')} (Pa)`, u('안쪽 표면'), this.found.monthly ? u('켜 사이에 맺힌 양 (g/m²)') : u('맺히는 빠르기 (g/(m²·일))'), u('달의 끝에 남은 양 (g/m²)'), u('비고')],
      ...this.parts.map((p): (string | number | null)[] => {
        const s = p.solved;
        const m = s?.moments[s.worst];
        const sum = this.places(p).reduce((v, x) => v + x.value, 0);
        return [...head('부위', p), real(p.area), s ? this.when(s.worst) : '', this.places(p).map((x) => this.place(p.layers!, x)).join(' · '), null, real(m?.t.at(-1)), real(m?.dew), null, null, s ? (s.skinWet.length ? u('맺힘') : '') : u('모름'), s && !s.year ? g(sum) : null, s?.year ? g(sum) : null, [s ? u(DAMP_WORDS[dampIn(p)]) : lackText(p), s?.year?.left ? `${u('한 해 뒤에 남는 양 (g/m²)')} ${grams(s.year.left)}` : '', p.layers ? layersText(p.layers) : ''].filter(Boolean).join(' — ')];
      }),
      ...this.panes.map((p): (string | number | null)[] => [u('창과 문'), stackText(p.mark), paneName(p), real(p.area), p.face ? this.when(p.face.worst) : '', '', null, real(p.face?.t[p.face.worst]), real(p.face?.dew[p.face.worst]), null, null, p.face ? (p.face.wet.length ? u('맺힘') : p.what === 'whole' ? paneText(p, false) : '') : u('모름'), null, null, [p.u === undefined ? '' : `${u('열관류율')} ${fmtNum(p.u)} W/(m²·K)`, p.face?.wet.length && this.found.monthly ? monthsText(p.face.wet) : '', this.paneRemark(p)].filter(Boolean).join(' — ')]),
      ...(this.found.monthly ? this.parts.flatMap((p) => (p.solved?.year?.months ?? []).map((m, i): (string | number | null)[] => [...head('달', p), null, u(MONTHS[i]!), u('안쪽 표면'), null, real(m.t.at(-1)), real(m.dew), real(m.sat.at(-1), 2), real(m.p.at(-1), 2), m.wet ? u('맺힘') : '', g(m.gain), g(m.held.reduce((a, b) => a + b, 0)), ''])) : []),
      ...this.parts.flatMap((p) => (p.solved ? this.edges(p).map((e): (string | number | null)[] => [...head('경계', p), null, this.when(this.shown(p.solved!)), e.name, real(e.deep * 1000, 3), real(e.t), real(e.dew), real(e.sat, 2), real(e.p, 2), '', this.found.monthly ? null : g(e.wet), this.found.monthly ? g(e.wet) : null, '']) : [])),
    ];
  }
}

/** 꺾은 선을 끊은 선의 토막들로 */
function dashed(p: readonly number[], on: number, off: number): PlanLine[] {
  const out: PlanLine[] = [];
  let [left, draw] = [on, true];
  for (let i = 0; i + 3 < p.length; i += 2) {
    const [x0, y0, x1, y1] = [p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!];
    const l = Math.hypot(x1 - x0, y1 - y0);
    for (let d = 0; d < l; ) {
      const e = Math.min(l, d + left);
      if (draw && e - d > 1e-9) out.push({ points: [d, e].flatMap((v) => [x0 + ((x1 - x0) * v) / l, y0 + ((y1 - y0) * v) / l]), closed: false });
      left -= e - d;
      d = e;
      if (left <= 1e-9) [left, draw] = [draw ? off : on, !draw];
    }
  }
  return out;
}

type P2 = [number, number];
/** 선 벽면의 삼각형들을 위에서 본 토막들로: 같은 선에 놓인 것은 잇는다. n은 밖을 보는 쪽 */
export function runsOf(P: readonly number[]): { a: P2; b: P2; n: P2 }[] {
  const lines: { n: P2; c: number; spans: P2[] }[] = [];
  for (let o = 0; o + 8 < P.length; o += 9) {
    const at = [0, 3, 6].map((k) => [P[o + k]!, P[o + k + 1]!, P[o + k + 2]!] as const);
    const [p, q, r] = at as unknown as [readonly number[], readonly number[], readonly number[]];
    const [ux, uy, uz, vx, vy, vz] = [q[0]! - p[0]!, q[1]! - p[1]!, q[2]! - p[2]!, r[0]! - p[0]!, r[1]! - p[1]!, r[2]! - p[2]!];
    const [nx, ny] = [uy * vz - uz * vy, uz * vx - ux * vz];
    const l = Math.hypot(nx, ny);
    if (!(l > 1e-9)) continue;
    const n: P2 = [nx / l, ny / l];
    const c = at.reduce((s, v) => s + v[0] * n[0] + v[1] * n[1], 0) / 3;
    // 끝자리가 다른 삼각형이 갈리지 않게 어림해서 견준다: 방향 0.3°, 자리 1 cm
    const own = lines.find((x) => x.n[0] * n[0] + x.n[1] * n[1] > 1 - 1.4e-5 && Math.abs(x.c - c) < 0.01) ?? lines[lines.push({ n, c, spans: [] }) - 1]!;
    const s = at.map((v) => v[1] * own.n[0] - v[0] * own.n[1]);
    own.spans.push([Math.min(s[0]!, s[1]!, s[2]!), Math.max(s[0]!, s[1]!, s[2]!)]);
  }
  return lines.flatMap(({ n, c, spans }) => {
    const out: P2[] = [];
    for (const [a, b] of spans.sort((x, y) => x[0] - y[0])) ((last) => (last && a <= last[1] + 0.02 ? (last[1] = Math.max(last[1], b)) : out.push([a, b])))(out.at(-1));
    const on = (s: number): P2 => [n[0] * c - n[1] * s, n[1] * c + n[0] * s];
    return out.map(([a, b]) => ({ a: on(a), b: on(b), n }));
  });
}
export const neverOnly = (p: DewPart): boolean => p.lacks.length > 0 && p.lacks.every((l) => NEVER.includes(l.why));
