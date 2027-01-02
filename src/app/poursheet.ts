/**
 * 콘크리트를 치는 구획의 표와 그림(130차, 순수 — DOM 없음): 구획마다의 부피와 차의 수와 거푸집(131차), 이음과 막음판, 돌려 쓰는 거푸집, 날짜마다의 양, 여러 구획에 걸친 부재, 묶음에 들지 않은 것, 묶음마다의 평면, 모형에 얹을 선과 면. 모으고 나누는 것은 pourjobs.ts, 넣은 값은 pourbook.ts, 칸은 kindcell.ts와 thermsheet.ts tableCells.
 *
 * - 구획은 색만으로 가르지 않는다: 이웃한 구획마다 빗금의 쪽과 사이가 다르고, 이름과 치는 차례를 속에 적는다. 이음은 굵은 선이고 번호가 J1부터다
 * - 콘크리트의 양은 소수 둘째 자리까지 올려 적는다: 적은 수대로 불러도 모자라지 않게. 차의 수는 올리기 전의 양에서 낸다
 * - 이음을 어디에 두어야 하는지, 온도와 양생과 펌프, 어느 규정에 맞는지는 말하지 않는다
 */
import type { LineSet3d, Mesh3d } from 'opencad-viewer3d';
import type { ExpressId, ModelIndexData } from '../contracts';
import { triangulateRegion } from '../ifc/geom/mesh';
import { DIM } from './chains';
import { plaque } from './climbmarks';
import { coordDecimals } from './dxf';
import { fmtCount, fmtNum } from './format';
import { layCells, widthFor, type Cell, type Room } from './joinerysheet';
import { kindCell, type KindCell } from './kindcell';
import { loopsIn, type Segs } from './planarea';
import { KIND_WORDS } from './planbook';
import { fileOf, type Paced, type PlanCut } from './plancut';
import { clipped, PlanTags } from './plantags';
import { capOf, pourUnit, type PourUnit } from './pourbook';
import { formSum, type PourForm } from './pourforms';
import { spotIn } from './pourplan';
import type { Pour, PourGroup, PourPart, PourSeam, PourSlip, PoursFound } from './pourjobs';
import { strokesIn } from './progsheet';
import type { Lettering } from './roomtext';
import { uiText } from './screen';
import { type Box, boxOf } from './shelf';
import { tableCells, type Table } from './thermsheet';

const LAYER = 'IfcSlab';
/** 이웃한 구획의 무늬: 종이에서의 짙기, DXF의 색, 빗금의 쪽과 사이(글자 높이의 배수) */
const LOOKS: readonly { tone: number; color: number; slope?: 1 | -1; gap?: number }[] = [{ tone: 0.97, color: 254 }, { tone: 0.86, color: 150, slope: 1, gap: 1.1 }, { tone: 0.92, color: 40, slope: -1, gap: 1.1 }, { tone: 0.8, color: 112, slope: 1, gap: 0.55 }, { tone: 0.88, color: 30, slope: -1, gap: 0.55 }];
type P2 = readonly [number, number];
/** 모형에 얹는 막음판을 윗면 위로 올리는 높이(m): 부재를 자르지 않으므로 속에 묻혀 보이지 않는다 */
const FENCE = 0.5;

export class PourBoard {
  /** 장면 좌표에 더하면 파일의 좌표(m)가 되는 것 */
  shift: readonly [number, number, number] = [0, 0, 0];
  readonly unit: PourUnit;
  readonly sums: { volume: number; order: number; trucks?: number; over: number; stops: number; free: number; form: number };
  /** 치는 차례로: 묶음의 차례, 그 안의 차례 */
  readonly pours: Pour[];
  private readonly looks = new Map<Pour, number>();
  private readonly toMetre: number;
  constructor(readonly found: PoursFound, length: ModelIndexData['lengthUnit']) {
    this.toMetre = length.toMetre > 0 && Number.isFinite(length.toMetre) ? length.toMetre : 1;
    this.unit = pourUnit(this.toMetre);
    this.pours = [...found.pours].sort((a, b) => a.group - b.group || a.turn - b.turn);
    const add = (f: (p: Pour) => number): number => found.pours.reduce((s, p) => s + f(p), 0);
    this.sums = { volume: add((p) => p.volume), order: add((p) => p.order), ...(found.set.truck === undefined ? {} : { trucks: add((p) => p.trucks ?? 0) }), over: found.pours.filter((p) => p.over !== undefined).length, stops: add((p) => p.stops), form: add((p) => formSum(p.form)), free: found.free.reduce((s, p) => s + p.volume, 0) };
    // 맞닿은 구획끼리 무늬가 다르게
    for (const p of found.pours) {
      const near = new Set(found.seams.flatMap((s) => (found.pours[s.between[0]] === p ? [this.looks.get(found.pours[s.between[1]]!)] : found.pours[s.between[1]] === p ? [this.looks.get(found.pours[s.between[0]]!)] : [])));
      const free = LOOKS.findIndex((_, i) => !near.has(i));
      this.looks.set(p, free < 0 ? p.no % LOOKS.length : free);
    }
  }
  /** 콘크리트의 양: 모자라게 적지 않게 올린다. 셈의 끝자리(0.1 L)까지는 봐준다 */
  cube(v: number): string {
    return fmtNum(this.bulk(v));
  }
  private bulk(v: number): number {
    return Math.ceil((v / this.unit.m3) * 100 - 0.01) / 100;
  }
  long(v: number): string {
    return String(Number((v / this.unit.m).toFixed(2)));
  }
  area(v: number): string {
    return String(Number((v / this.unit.m ** 2).toFixed(2)));
  }
  /** 옆면 · 밑면 · 그 밖 · 합 */
  private forms(f: PourForm): string[] {
    return [f.side, f.soffit, f.rest, formSum(f)].map((v) => this.area(v));
  }
  trucks(n: number | undefined): string {
    return n === undefined ? '' : uiText(`차 ${fmtCount(n)}대`);
  }
  nameOf(p: PourPart): string {
    return p.name || p.mark;
  }
  group(p: Pick<Pour, 'group'>): PourGroup {
    return this.found.groups[p.group]!;
  }
  between({ between }: PourSeam): string {
    return between.map((i) => this.found.pours[i]!.name).join(' → ');
  }
  /** 구획 하나를 한 줄로 */
  told(p: Pour): string {
    const { cube } = this.unit;
    return [`${this.cube(p.volume)} ${cube}`, ...(p.order > p.volume * (1 + 1e-9) ? [`${uiText('부르는 양')} ${this.cube(p.order)} ${cube}`] : []), ...(p.trucks === undefined ? [] : [this.trucks(p.trucks)]), ...(p.lifts && p.lifts.length > 1 ? [uiText(`${fmtCount(p.lifts.length)}단으로 나눠 침`)] : []), ...(p.over === undefined ? [] : [`${uiText('한 번에 칠 양을 넘음')} ${this.cube(p.over)} ${cube}`]), ...(formSum(p.form) > 1e-4 ? [`${uiText('거푸집')} ${this.area(formSum(p.form))} ${this.unit.long}²`] : []), ...(p.stops > 1e-4 ? [`${uiText('막음판')} ${this.area(p.stops)} ${this.unit.long}²`] : []), ...(p.day ? [p.day] : [])].join(' · ');
  }
  /** 선 하나의 글: 축이나 첫 점과 끝 점 */
  lineName(line: number): string {
    const row = this.found.set.lines![line]!;
    return 'axis' in row ? `${uiText('축')} ${row.axis}${row.off ? ` ${row.off < 0 ? '−' : '+'} ${this.long(Math.abs(row.off))} ${this.unit.long}` : ''}` : [row.points[0]!, row.points.at(-1)!].map((p) => `(${p.map((v) => this.long(v)).join(', ')})`).join(' – ');
  }
  slip(s: PourSlip): string {
    return `${this.lineName(s.line)} · ${this.found.groups[s.group]!.name}: ${s.why === 'out' ? uiText('부재를 지나지 않음') : `${uiText('다 가르지 못하고 부재 속에서 끝남')} (${this.long(s.long)} ${this.unit.long})`}`;
  }
  /** 이음에서 기둥과 보까지 */
  private near({ post, beam, crossed }: PourSeam): [string, string, string] {
    const { long } = this.unit;
    return [post ? `${this.long(post.far)} ${long}${post.name ? ` (${post.name})` : ''}` : '', beam ? `${this.long(beam.far)} ${long} (${beam.part.mark})` : '', crossed.length ? `${fmtCount(crossed.length)} (${[...new Set(crossed.map((p) => p.mark))].slice(0, 4).join(', ')})` : ''];
  }
  /** 날짜마다 치는 구획과 양 */
  days(): { day: string; pours: Pour[]; volume: number; order: number; trucks: number | undefined }[] {
    const by = new Map<string, Pour[]>();
    for (const p of this.pours) if (p.day) (by.get(p.day) ?? by.set(p.day, []).get(p.day)!).push(p);
    return [...by].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, l]) => ({ day, pours: l, volume: l.reduce((s, p) => s + p.volume, 0), order: l.reduce((s, p) => s + p.order, 0), trucks: this.found.set.truck === undefined ? undefined : l.reduce((s, p) => s + p.trucks!, 0) }));
  }
  /** 두 구획 넘게 걸친 부재들 */
  private shared(): { part: PourPart; in: [Pour, number][] }[] {
    const by = new Map<PourPart, [Pour, number][]>();
    for (const p of this.pours) for (const x of p.parts) if (x.volume > 1e-4) (by.get(x.part) ?? by.set(x.part, []).get(x.part)!).push([p, x.volume]);
    return [...by].flatMap(([part, list]) => (list.length > 1 ? [{ part, in: list }] : []));
  }
  notes(): string[] {
    const u = uiText;
    const n = fmtCount;
    const { found: { set, site, free, idle, lostAxes, groups, slips, pours, seams, kits, spare, beside }, unit, sums } = this;
    const square = (v: number): string => `${this.area(v)} ${unit.long}²`;
    const off = sums.form + formSum(spare) - site.forms.whole;
    const gap = pours.reduce((s, p) => s + p.volume, 0) + free.reduce((s, p) => s + p.volume, 0) - site.whole;
    const stuffs = site.molds.stuffs.filter((x) => x.use === 'form').map((x) => x.name || u('재료 모름'));
    const ordered = new Set((set.turns ?? []).flatMap((t) => (t.group === '*' ? groups.map((g) => g.name) : [t.group])));
    return [
      u('부피는 겹쳐 그린 데를 한 번만 셌습니다. 기둥과 벽의 머리가 바닥판이나 보와 겹친 데는 바닥과 함께 치는 것으로 보았습니다. 구획을 모두 더하면 나누기 전과 같습니다.'),
      u('이음은 선을 세운 면에서 양쪽에 콘크리트가 있는 데이고, 개구부와 건물의 밖은 길이에 넣지 않았습니다. 막음판은 이음마다 한 번, 먼저 치는 구획의 것입니다.'),
      u('거푸집은 거푸집 넓이표가 세는 면을 구획으로 나눈 것이고, 다른 콘크리트에 닿은 면에는 대지 않습니다. 구획을 모두 더하면 나누기 전의 거푸집이고, 먼저 치는 쪽에 대는 막음판은 거기 들어 있지 않아 따로 적습니다.'),
      ...(beside > 0.005 ? [`${u('다른 묶음의 콘크리트와 옆으로 맞닿은 데(적어도):')} ${square(beside)}. ${u('먼저 치는 쪽에 막음판이 더 들지만, 어느 묶음이 먼저인지 알 수 없어 구획에 넣지 않았습니다.')}`] : []),
      ...(Math.abs(off) > 1e-3 * site.forms.whole + 1e-3 ? [`${u('보와 기둥이 겹친 면을 보의 것으로 보아 거푸집 넓이표와 다른 넓이:')} ${square(off)}`] : []),
      ...(formSum(spare) > 1e-4 ? [`${u('어느 묶음에도 들지 않은 콘크리트의 거푸집:')} ${square(formSum(spare))}`] : []),
      ...(pours.some((p) => p.lifts) ? [u('높이로 나눈 단은 그 묶음의 가장 낮은 데부터 수평으로 끊은 것이고, 단을 모두 더하면 그 구획입니다. 차는 단마다 따로 부르는 것으로 세고, 한 번에 칠 양도 단마다 견주었습니다. 이어 치는 넓이는 끊은 높이의 바로 위와 밑에 모두 콘크리트가 있는 데이고, 맨 밑의 단이 딛는 면은 넣지 않았습니다. 치는 날은 구획에 넣은 하루로 보았습니다.'), u('굳기 전의 콘크리트가 거푸집을 미는 힘과, 그 높이를 한 번에 쳐도 되는지는 보지 않았습니다.')] : []),
      ...(pours.some((p) => p.lifts) && kits.length ? [u('돌려 쓰는 한 벌은 단과 단 사이에 옮겨 쓰는 것을 셈하지 않아, 그렇게 쓰면 이보다 적게 듭니다.')] : []),
      ...(kits.length ? [u('돌려 쓰는 한 벌은 넣은 구획들 가운데 옆면과 밑면과 그 밖마다 가장 많이 드는 넓이를 더한 것입니다. 모양이 달라 잘라 쓰는 몫과 막음판은 들어 있지 않습니다.')] : []),
      ...(seams.length && groups.some((g) => !ordered.has(g.name)) ? [u('치는 차례를 넣지 않은 묶음은 구획의 번호의 차례로 친다고 보았습니다.')] : []),
      ...(set.waste === undefined ? [u('버리는 몫을 넣지 않아 부르는 양은 형상의 양 그대로입니다.')] : []),
      ...(set.truck === undefined ? [u('차 한 대의 양을 넣지 않아 차의 수는 셈하지 않았습니다.')] : []),
      ...(capOf(set) === undefined ? [u('한 번에 칠 수 있는 양을 넣지 않아 넘는 구획이 있는지는 보지 않았습니다.')] : [u('한 번에 칠 수 있는 양은 버리는 몫까지 더한 부르는 양과 견주었습니다.')]),
      ...(free.length ? [`${u(`어느 묶음에도 들지 않은 콘크리트 ${n(free.length)}개:`)} ${this.cube(this.sums.free)} ${unit.cube}`] : []),
      ...(site.blind.length ? [u(`형상을 재지 못해 구획에 넣지 못한 콘크리트 부재 ${n(site.blind.length)}개`)] : []),
      ...(gap > 1e-3 * site.whole + 1e-3 ? [`${u('콘크리트 벽과 다른 재료의 벽이 겹쳐 그려진 데를 콘크리트로 보아 물량 내역서보다 많은 양:')} ${this.cube(gap)} ${unit.cube}`] : []),
      ...groups.flatMap((g) => (g.broken ? [`${u('둘레를 내지 못해 나누지 못한 묶음:')} ${g.name}`] : [])),
      ...slips.map((s) => `${u('구획을 나누지 못한 선:')} ${this.slip(s)}`),
      ...(lostAxes.length ? [`${u('파일에 없는 축:')} ${lostAxes.join(', ')}`] : []),
      ...(idle.length ? [`${u('맞는 것이 없는 줄:')} ${idle.join(' / ')}`] : []),
      ...(stuffs.length ? [`${u('콘크리트로 본 재료:')} ${stuffs.join(' · ')}`] : []),
      ...(site.mute.length ? [`${u('해석 기능이 멈춰 넣지 못한 겹친 파일:')} ${site.mute.join(' · ')}`] : []),
      u('이음을 어디에 두어야 하는지는 구조의 판단이라 말하지 않고, 기둥과 보의 면까지의 거리만 쟀습니다. 온도와 양생과 펌프, 어느 규정에 맞는지도 말하지 않습니다.'),
    ];
  }
  /** 두 판을 견줄 때: 구획마다 */
  totals(): { key: string; name: string; text: string }[] {
    return [...this.pours.map((p) => ({ key: p.name, name: p.name, text: this.told(p) })), ...(this.found.free.length ? [{ key: uiText('어느 묶음에도 들지 않은 것'), name: uiText('어느 묶음에도 들지 않은 것'), text: `${this.cube(this.sums.free)} ${this.unit.cube}` }] : [])];
  }
  tables(): Table[] {
    const u = uiText;
    const n = fmtCount;
    const { found, unit, pours, sums } = this;
    const { set, groups, seams, free, kits } = found;
    const [q, m, a] = [` (${unit.cube})`, ` (${unit.long})`, ` (${unit.long}²)`];
    const all = (k: number): string => u(`모두 ${n(k)}개`);
    const days = this.days();
    const shared = this.shared();
    const loose = new Map<string, PourPart[]>();
    for (const p of free) ((key) => (loose.get(key) ?? loose.set(key, []).get(key)!).push(p))(`${p.floor?.key ?? ''} ${p.kind}`);
    const cap = capOf(set);
    const lifted = pours.flatMap((p) => (p.lifts ?? []).map((l) => ({ p, l })));
    return [
      {
        mark: u('구획마다'), count: all(pours.length),
        heads: [u('구획'), u('치는 차례'), u('날짜'), u('부재의 수'), u('위에서 본 넓이') + a, u('콘크리트') + q, u('부르는 양') + q, u('차의 수'), u('넘은 양') + q, u('막음판') + a, u('비고')],
        rows: [
          ...pours.map((p) => [p.name, n(p.turn), p.day ?? '', n(p.parts.length), this.area(p.cell.area), this.cube(p.volume), this.cube(p.order), p.trucks === undefined ? '' : n(p.trucks), p.over === undefined ? '' : this.cube(p.over), p.stops > 1e-4 ? this.area(p.stops) : '', p.over === undefined ? '' : u('한 번에 칠 양을 넘음')]),
          [u('합계'), '', '', '', this.area(pours.reduce((s, p) => s + p.cell.area, 0)), this.cube(sums.volume), this.cube(sums.order), sums.trucks === undefined ? '' : n(sums.trucks), '', sums.stops > 1e-4 ? this.area(sums.stops) : '', ''],
        ],
      },
      ...(sums.form > 1e-4 ? [{
        mark: u('구획마다의 거푸집'), count: `${this.area(sums.form)} ${unit.long}²`,
        heads: [u('구획'), u('옆면 거푸집') + a, u('밑면 거푸집') + a, u('개구부 옆면과 그 밖의 거푸집') + a, u('거푸집') + a, u('막음판') + a, u('거푸집과 막음판') + a, u('돌려 쓰는 벌')],
        rows: [
          ...pours.map((p) => [p.name, ...this.forms(p.form), this.area(p.stops), this.area(formSum(p.form) + p.stops), kits.filter((k) => k.pours.includes(found.pours.indexOf(p))).map((k) => k.name).join(' · ')]),
          [u('합계'), ...this.forms(pours.reduce<PourForm>((f, p) => ({ side: f.side + p.form.side, soffit: f.soffit + p.form.soffit, rest: f.rest + p.form.rest }), { side: 0, soffit: 0, rest: 0 })), this.area(sums.stops), this.area(sums.form + sums.stops), ''],
        ],
      }] : []),
      ...(kits.length ? [{
        mark: u('돌려 쓰는 거푸집'), count: all(kits.length),
        heads: [u('벌'), u('쓰는 차례'), u('쓰는 수'), u('옆면 거푸집') + a, u('밑면 거푸집') + a, u('개구부 옆면과 그 밖의 거푸집') + a, u('한 벌의 넓이') + a, u('모두 댄 넓이') + a, u('비고')],
        rows: kits.map((k) => [k.name, k.pours.map((i) => found.pours[i]!.name).join(' → '), n(k.pours.length), ...this.forms(k.need), this.area(formSum(k.laid)), k.early.length ? `${u('앞의 구획보다 먼저이거나 같은 때에 침')}: ${k.early.map((i) => found.pours[i]!.name).join(', ')}` : '']),
      }] : []),
      ...(lifted.length ? [{
        mark: u('높이로 나눈 단'), count: all(lifted.length),
        heads: [u('구획'), u('단'), u('밑의 높이') + m, u('위의 높이') + m, u('콘크리트') + q, u('부르는 양') + q, u('차의 수'), u('넘은 양') + q, u('밑의 단에 이어 치는 넓이') + a, u('옆면 거푸집') + a, u('밑면 거푸집') + a, u('개구부 옆면과 그 밖의 거푸집') + a, u('거푸집') + a],
        rows: lifted.map(({ p, l }) => [p.name, n(l.no), ...[l.low, l.high].map((z) => this.long(z + this.shift[2])), this.cube(l.volume), this.cube(l.order), l.trucks === undefined ? '' : n(l.trucks), l.over === undefined ? '' : this.cube(l.over), l.joint > 1e-4 ? this.area(l.joint) : '', ...this.forms(l.form)]),
      }] : []),
      ...(seams.length ? [{
        mark: u('이음마다'), count: all(seams.length),
        heads: [u('번호'), u('먼저 치는 구획 → 나중 구획'), u('길이') + m, u('이음과 막음판의 넓이') + a, u('가장 깊은 데') + m, u('가로지르는 보'), u('가장 가까운 기둥의 면까지'), u('가장 가까운 보의 면까지')],
        rows: seams.map((s) => ((x) => [s.no, this.between(s), this.long(s.long), this.area(s.area), this.long(s.deep), x[2], x[0], x[1]])(this.near(s))),
      }] : []),
      ...(days.length ? [{
        mark: u('날짜마다'), count: u(`${n(days.length)}일`), heads: [u('날짜'), u('콘크리트') + q, u('부르는 양') + q, u('차의 수'), u('구획')],
        rows: days.map((d) => [d.day, this.cube(d.volume), this.cube(d.order), d.trucks === undefined ? '' : n(d.trucks), d.pours.map((p) => p.name).join(' · ')]),
      }] : []),
      ...(shared.length ? [{
        mark: u('여러 구획에 걸친 부재'), count: all(shared.length), heads: [u('부재'), u('번호'), u('층'), u('콘크리트') + q, u('구획마다의 몫') + q],
        rows: shared.map(({ part, in: l }) => [this.nameOf(part), part.mark, part.floor?.name ?? '', this.cube(part.volume), l.map(([p, v]) => `${p.name} ${this.cube(v)}`).join(' · ')]),
      }] : []),
      ...(loose.size ? [{
        mark: u('어느 묶음에도 들지 않은 콘크리트'), count: all(free.length), heads: [u('층'), u('부재의 갈래'), u('개수'), u('콘크리트') + q, u('번호')],
        rows: [...loose.values()].map((l) => [l[0]!.floor?.name ?? u('층 없음'), u(KIND_WORDS[l[0]!.kind]), n(l.length), this.cube(l.reduce((s, p) => s + p.volume, 0)), [...new Set(l.map((p) => p.mark))].slice(0, 12).join(' · ')]),
      }] : []),
      {
        mark: u('나눈 조건'), count: '', heads: [u('무엇'), u('값')],
        rows: [
          ...(set.groups ?? []).map((r) => [`${u('함께 칠 것')}: ${r.name}`, [r.floor === '*' ? u('모든 층') : r.floor, r.what === '*' ? u('모두') : r.what].join(' · ')]),
          ...(set.lines ?? []).map((l, i) => [`${u('나누는 선')}: ${l.group === '*' ? u('모두') : l.group}`, this.lineName(i)]),
          ...(set.turns ?? []).map((t) => [`${u('치는 차례')}: ${t.group}`, t.order.join(' → ')]),
          ...(set.lifts ?? []).map((t) => [`${u('한 번에 칠 높이')}: ${t.group === '*' ? u('모두') : t.group}`, `${t.highs.map((v) => this.long(v)).join(', ')} ${unit.long}`]),
          ...(set.kits ?? []).map((k) => [`${u('돌려 쓰는 거푸집')}: ${k.name}`, k.pours.join(' → ')]),
          [u('한 번에 칠 수 있는 양'), cap === undefined ? u('보지 않음') : `${this.cube(cap)} ${unit.cube}${set.rate !== undefined && set.hours !== undefined ? ` (${this.cube(set.rate)} ${unit.cube}/h × ${fmtNum(set.hours)} h)` : ''}`],
          [u('차 한 대의 양'), set.truck === undefined ? u('보지 않음') : `${this.cube(set.truck)} ${unit.cube}`],
          [u('버리는 몫'), set.waste === undefined ? u('보지 않음') : `${fmtNum(Number((set.waste * 100).toFixed(2)))} %`],
          ...groups.map((g, i) => ((l) => [`${u('나누기 전의 콘크리트')}: ${g.name}`, `${this.cube(l.reduce((s, p) => s + p.volume, 0))} ${unit.cube}`])(this.found.pours.filter((p) => p.group === i))),
        ],
      },
    ];
  }
  private get id(): ExpressId {
    return this.found.site.parts[0]?.id ?? 0;
  }
  private cells(pen: Lettering, room: Room): Cell[] {
    const { id } = this;
    const [first, ...rest] = this.tables().map((x) => tableCells([x], { id, layer: LAYER }, pen, room));
    const plans = this.found.groups.flatMap((g, i) => (g.outline.length ? [kindCell({ id, layer: LAYER, plate: (...at) => plaque(...at), heads: [], lines: [], rows: [], mark: `${g.name} ${uiText('구획 평면')}`, count: uiText(`구획 ${fmtCount(this.found.pours.filter((p) => p.group === i).length)}개`), art: this.plan(i, pen) }, pen)] : []));
    return [...[...first!].map((c) => ({ ...c, alone: true as const })), ...plans, ...rest.flat().map((c) => ({ ...c, alone: true as const }))];
  }
  /** 묶음 하나의 평면 */
  private plan(group: number, pen: Lettering): KindCell['art'] {
    const { id, found } = this;
    const t = DIM * pen.size;
    const { outline } = found.groups[group]!;
    const [x0, y0, x1, y1] = boxOf(outline);
    const pad = 5 * t;
    const own = this.pours.filter((p) => p.group === group);
    const seams = found.seams.filter((s) => s.group === group);
    const near = (l: readonly Segs[]): Segs[] => l.filter((s) => s.length && ((b) => b[0] < x1 + 1 && b[2] > x0 - 1 && b[1] < y1 + 1 && b[3] > y0 - 1)(boxOf(s)));
    const posts = near(found.shades(group, 'column'));
    const beams = near(found.shades(group, 'beam'));
    const legend = [...(seams.length ? [uiText('이음(막음판을 대는 데)')] : []), ...(posts.length ? [uiText('기둥')] : []), ...(beams.length ? [uiText('보')] : [])];
    return {
      wide: Math.max(x1 - x0 + 2 * pad, (3.4 + legend.reduce((m, s) => Math.max(m, pen.wide(s)), 0)) * t), high: y1 - y0 + 2 * pad, below: (1.7 * legend.length + 0.4) * t, over: 0,
      draw: (sheet, x, base, room): void => {
        const [dx, dy] = [x + (room - (x1 - x0)) / 2 - x0, base + pad - y0];
        type Sign = NonNullable<PlanCut['signs']>[number];
        const frame: Box = [x0 + dx - pad, y0 + dy - pad, x1 + dx + pad, y1 + dy + pad];
        const go = ([p, q]: P2): [number, number] => [p + dx, q + dy];
        const under = (l: readonly Segs[], layer: string): Sign => ({ id, layer, lines: l.flatMap((s) => loopsIn(s).flatMap((p) => clipped(p, dx, dy, frame))), texts: [] });
        const thin: Sign = { id, layer: LAYER, lines: loopsIn(outline).map((p) => ({ points: p.map((v, i) => v + (i % 2 ? dy : dx)), closed: true })), texts: [] };
        const bold: Sign = { id, layer: LAYER, lines: [], texts: [], bold: true };
        const tags = new PlanTags(thin, frame, pen, t);
        for (const s of seams) for (const { a, b } of s.bits) {
          const [p, q] = [go(a), go(b)];
          const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
          // 보의 선과 갈리게 두 줄로
          for (const o of [0.13 * t, -0.13 * t]) ((x, y) => bold.lines.push({ points: [p[0] + x, p[1] + y, q[0] + x, q[1] + y], closed: false }))((-(q[1] - p[1]) / l) * o, ((q[0] - p[0]) / l) * o);
          const n = Math.max(1, Math.ceil(l / t));
          for (let i = 0; i <= n; i++) ((cx, cy) => tags.block([cx - 0.2 * t, cy - 0.2 * t, cx + 0.2 * t, cy + 0.2 * t]))(p[0] + ((q[0] - p[0]) * i) / n, p[1] + ((q[1] - p[1]) * i) / n);
        }
        for (const p of own) {
          const regions = p.cell.parts.map((r) => r.map((l) => l.map((v, i) => v + (i % 2 ? dy : dx))));
          const { tone, color, slope, gap } = LOOKS[this.looks.get(p)!]!;
          (sheet.fills ??= []).push({ id, layer: LAYER, regions, mat: p.name, look: { tone, color, strokes: slope ? regions.flatMap((r) => strokesIn(r, slope, gap! * t)) : [] } });
          const at = go(p.cell.spot);
          const rows = [p.name, [`${this.cube(p.volume)} ${this.unit.cube}`, ...(p.trucks === undefined ? [] : [this.trucks(p.trucks)])].join(' · ')];
          const spots = (k: number): [number, number][] => [0, 2, -2, 4, -4, 7, -7].map((d) => [at[0], at[1] + (d + (k ? -0.75 : 0.75)) * t]);
          rows.forEach((text, k) => tags.put(text, at, [...spots(k), ...[-6, 6, -12, 12].map((d): [number, number] => [at[0] + d * t, at[1] + (k ? -0.75 : 0.75) * t])], true));
        }
        // 떨어져 선 것(기둥)마다 어느 구획인지: 작아서 무늬가 보이지 않는다
        if (own.length > 1) for (const p of own) for (const r of p.cell.parts.slice(1)) ((c) => tags.put(String(p.no), c, [1.3, -1.3, 2.2].flatMap((d): [number, number][] => [[c[0] + d * t, c[1] + d * t], [c[0] + d * t, c[1] - d * t]]), false))(go(spotIn(r)));
        for (const s of seams) {
          const bit = s.bits.reduce((m, b) => (Math.hypot(b.b[0] - b.a[0], b.b[1] - b.a[1]) > Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1]) ? b : m));
          const [p, q] = [go(bit.a), go(bit.b)];
          const [cx, cy, l] = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, Math.hypot(q[0] - p[0], q[1] - p[1]) || 1];
          const [nx, ny] = [(0 - (q[1] - p[1])) / l, (q[0] - p[0]) / l];
          tags.put(s.no, [cx, cy], [1, -1, 2, -2, 3.5, -3.5].map((d): [number, number] => [cx + nx * d * (0.7 + pen.wide(s.no) / 2) * t, cy + ny * d * 1.2 * t]), true);
        }
        legend.forEach((text, i) => {
          const y = base - (1.1 + 1.7 * i) * t;
          const [low, high, right] = [y - 0.4 * t, y + 0.4 * t, x + 2.2 * t];
          if (text === uiText('이음(막음판을 대는 데)')) bold.lines.push(...[0.13 * t, -0.13 * t].map((o) => ({ points: [x, y + o, right, y + o], closed: false })));
          else thin.lines.push(text === uiText('기둥') ? { points: [x + 0.7 * t, low, x + 1.5 * t, low, x + 1.5 * t, high, x + 0.7 * t, high], closed: true } : { points: [x, low, right, low, right, high, x, high], closed: true });
          thin.texts.push({ text, x: x + 3 * t + (pen.wide(text) * t) / 2, y, height: t, width: pen.wide(text) * t, left: true });
        });
        sheet.signs!.push(under(beams, 'IfcBeam'), under(posts, 'IfcColumn'), thin, bold);
      },
    };
  }
  width(pen: Lettering): number {
    return widthFor(this.cells(pen, { w: Infinity, h: Infinity }), pen);
  }
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    yield;
    return layCells(this.cells(pen, room), { id: this.id, layer: LAYER, notes: this.notes() }, this.toMetre, pen, room);
  }
  /** CSV: 구획 · 이음 · 부재의 몫 · 묶음에 들지 않은 것마다 한 줄 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const { unit, found } = this;
    const digits = Math.max(2, coordDecimals(unit.m));
    const len = (v: number | undefined): number | null => (v === undefined ? null : Number((v / unit.m).toFixed(Math.min(4, digits + 1))));
    const sq = (v: number): number => Number((v / unit.m ** 2).toFixed(3));
    const q = (v: number): number => Math.ceil((v / unit.m3) * 1000 - 0.1) / 1000;
    const at = ([x, y]: P2, z: number): (number | null)[] => [len(x + this.shift[0]), len(y + this.shift[1]), len(z + this.shift[2])];
    const [m, a, c] = [` (${unit.long})`, ` (${unit.long}²)`, ` (${unit.cube})`];
    const none = (k: number): null[] => new Array<null>(k).fill(null);
    return [
      [u('구분'), u('묶음'), u('구획'), u('치는 차례'), u('날짜'), u('부재'), u('번호'), u('층'), u('콘크리트') + c, u('부르는 양') + c, u('차의 수'), u('넘은 양') + c, u('넓이') + a, u('거푸집') + a, u('막음판') + a, u('이음의 길이') + m, u('가장 깊은 데') + m, u('기둥의 면까지') + m, u('보의 면까지') + m, u('가로지르는 보'), `X${m}`, `Y${m}`, `Z${m}`],
      ...this.pours.map((p): (string | number | null)[] => [u('구획'), this.group(p).name, p.name, p.turn, p.day ?? '', null, null, null, q(p.volume), q(p.order), p.trucks ?? null, p.over === undefined ? null : q(p.over), sq(p.cell.area), sq(formSum(p.form)), sq(p.stops), ...none(5), ...at(p.cell.spot, p.high)]),
      ...this.pours.flatMap((p) => (p.lifts ?? []).map((l): (string | number | null)[] => [u('높이로 나눈 단'), this.group(p).name, p.name, l.no, null, null, null, null, q(l.volume), q(l.order), l.trucks ?? null, l.over === undefined ? null : q(l.over), sq(l.joint), sq(formSum(l.form)), ...none(6), ...at(p.cell.spot, l.low)])),
      ...found.seams.map((s): (string | number | null)[] => [u('이어 치는 면'), found.groups[s.group]!.name, this.between(s), null, null, null, s.no, null, ...none(4), sq(s.area), null, null, len(s.long), len(s.deep), len(s.post?.far), len(s.beam?.far), s.crossed.length, ...at(s.bits[0]!.a, s.bits[0]!.high)]),
      ...this.pours.flatMap((p) => p.parts.map((x): (string | number | null)[] => [u('부재의 몫'), this.group(p).name, p.name, null, null, this.nameOf(x.part), x.part.mark, x.part.floor?.name ?? '', q(x.volume), ...none(14)])),
      ...found.free.map((x): (string | number | null)[] => [u('어느 묶음에도 들지 않은 것'), '', '', null, null, this.nameOf(x), x.mark, x.floor?.name ?? '', q(x.volume), ...none(14)]),
      ...found.kits.map((k): (string | number | null)[] => [u('돌려 쓰는 거푸집'), k.name, k.pours.map((i) => found.pours[i]!.name).join(' → '), ...none(10), sq(formSum(k.need)), ...none(9)]),
    ];
  }
  /** 모형에 얹을 면: 구획의 윗면과 이음의 면 */
  faces(p: Pour, color: readonly [number, number, number, number], stop: readonly [number, number, number, number]): Mesh3d[] {
    const z = p.high + 0.03;
    const [x0, y0] = p.cell.parts[0]![0]! as [number, number];
    const origin: [number, number, number] = [x0, y0, z];
    const top = p.cell.parts.flatMap((loops) => {
      const rings = loops.map((l) => Array.from({ length: l.length / 2 }, (_, i): [number, number] => [l[i * 2]!, l[i * 2 + 1]!]));
      const flat = rings.flat();
      return triangulateRegion({ outer: rings[0]!, holes: rings.slice(1) }).flatMap((i) => [...flat[i]!, z]);
    });
    const mesh = (id: string, c: typeof color, P: number[]): Mesh3d => ({ id, color: [...c], origin, positions: Float32Array.from(P, (v, i) => v - origin[i % 3]!), closed: false, indices: Uint32Array.from({ length: P.length / 3 }, (_, i) => i) });
    const own = this.found.pours.indexOf(p);
    const stops = this.found.seams.filter((s) => s.between[0] === own).flatMap((s) => s.bits.flatMap(({ a, b, low, high }) => ((top) => [[...a, low], [...b, low], [...b, top], [...a, low], [...b, top], [...a, top]].flat())(high + FENCE)));
    return [mesh(`pour ${p.name}`, color, top), ...(stops.length ? [mesh(`stop ${p.name}`, stop, stops)] : [])];
  }
  /** 구획의 둘레와 이음을 선으로 */
  wires(pours: readonly Pour[]): Pick<LineSet3d, 'origin' | 'positions'> | null {
    const all: number[][] = [];
    for (const p of pours) {
      for (const l of p.cell.parts.flat()) for (let i = 0; i < l.length; i += 2) all.push([l[i]!, l[i + 1]!, p.high + 0.05], [l[(i + 2) % l.length]!, l[(i + 3) % l.length]!, p.high + 0.05]);
      const own = this.found.pours.indexOf(p);
      for (const s of this.found.seams) if (s.between.includes(own)) for (const { a, b, low, high } of s.bits) all.push([...a, low], [...b, low], [...a, low], [...a, high], [...b, low], [...b, high]);
    }
    const [origin] = all as [[number, number, number]?];
    return origin ? { origin, positions: Float32Array.from(all.flatMap((p) => p.map((v, i) => v - origin[i]!))) } : null;
  }
  ids(p: Pour): ExpressId[] {
    return p.parts.flatMap((x) => (x.volume > 1e-6 ? [x.part.id] : []));
  }
  /** 이슈에 붙일 부재: 처음 연 파일의 것 가운데 가장 큰 몫 */
  owner(p: Pour): ExpressId {
    return [...p.parts].sort((a, b) => b.volume - a.volume).find((x) => !fileOf(x.part.id))?.part.id ?? 0;
  }
}
