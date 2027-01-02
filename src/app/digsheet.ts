/**
 * 터파기와 되메우기의 표와 그림(133차, 순수 — DOM 없음): 켜마다 파내는 흙, 되메울 부피와 내갈 흙과 차의 수, 파는 바닥의 높이마다의 넓이, 대지의 경계와 이웃한 건물에 걸리는 데, 구덩이의 평면(윗가와 바닥가)과 단면, 모형에 얹을 선. 모으고 셈하는 것은 digjobs.ts, 넣은 값은 digbook.ts.
 *
 * - 부피는 모자라지 않게 소수 둘째 자리까지 올려 적는다. 차의 수는 올리기 전의 양에서 낸다
 * - 넘거나 들어간 거리는 1 cm까지 올려 적고, 남는 거리는 버려 적는다
 * - 비탈이 무너지지 않는지, 흙막이가 드는지, 물이 나는지는 말하지 않는다
 */
import type { LineSet3d } from 'opencad-viewer3d';
import type { ExpressId, ModelIndexData } from '../contracts';
import { DIM } from './chains';
import { plaque } from './climbmarks';
import { coordDecimals } from './dxf';
import type { DigLack, DigNumber } from './digbook';
import type { DigClash, DigCut, DigFloor, DigsFound } from './digjobs';
import { fmtCount, fmtNum } from './format';
import { layCells, widthFor, type Cell, type Room } from './joinerysheet';
import { kindCell, type KindCell } from './kindcell';
import { loopsIn, outlineOf, segsOf, type Segs } from './planarea';
import { clipSegments, type Paced, type PlanCut, toEnd } from './plancut';
import { clipped, PlanTags } from './plantags';
import { pourUnit, type PourUnit } from './pourbook';
import type { Lettering } from './roomtext';
import { uiText } from './screen';
import { shadowOf } from './areajobs';
import { type Box, boxOf } from './shelf';
import { tableCells, type Table } from './thermsheet';

const LAYER = 'IfcSlab';
export const DIG_WORDS: Readonly<Record<DigNumber | DigLack, string>> = {
  ground: '지금 땅의 높이', work: '기초 옆의 작업 폭', lean: '버림 콘크리트의 두께', gravel: '잡석의 두께', ext: '버림과 잡석이 기초 밖으로 나온 폭', neck: '이보다 좁게 남는 흙은 함께 파기', swell: '부풀음(파서 늘어난 부피 ÷ 제자리의 부피)', pack: '다짐(다진 부피 ÷ 제자리의 부피)', truck: '덤프트럭 한 대의 양', soils: '흙의 켜와 비탈',
};
type Sign = NonNullable<PlanCut['signs']>[number];
type P2 = readonly [number, number];
export class DigBoard {
  /** 장면 좌표에 더하면 파일의 좌표(m)가 되는 것 */
  shift: readonly [number, number, number] = [0, 0, 0];
  readonly unit: PourUnit;
  private readonly toMetre: number;
  private readonly outline: Segs;
  constructor(readonly found: DigsFound, length: ModelIndexData['lengthUnit']) {
    this.toMetre = length.toMetre > 0 && Number.isFinite(length.toMetre) ? length.toMetre : 1;
    this.unit = pourUnit(this.toMetre);
    const shades = found.things.flatMap((t) => shadowOf(t.el));
    this.outline = (shades.length ? toEnd(outlineOf([shades], (has) => has(0))) : null) ?? [];
  }
  /** 부피: 모자라지 않게 올린다. 셈의 끝자리(0.1 L)까지는 봐준다 */
  cube(v: number): string {
    return fmtNum(this.bulk(v));
  }
  private bulk(v: number): number {
    return Math.ceil((v / this.unit.m3) * 100 - 0.01) / 100;
  }
  area(v: number): string {
    return String(Number((v / this.unit.m ** 2).toFixed(2)));
  }
  long(v: number): string {
    return String(Number((v / this.unit.m).toFixed(2)) || 0);
  }
  /** 넘는 거리는 올리고 남는 거리는 버린다 */
  private over(v: number): string {
    return fmtNum(Math.ceil((v / this.unit.m) * 100 - 0.01) / 100);
  }
  private room(v: number): string {
    return fmtNum(Math.floor((v / this.unit.m) * 100 + 0.01) / 100);
  }
  /** 층의 높이와 같은 기준의 높이 */
  high(z: number): string {
    const v = Number(((z - this.found.site.zero) / this.unit.m).toFixed(3)) || 0;
    return `${v > 0 ? '+' : ''}${v}`;
  }
  who(id: ExpressId): string {
    const { name, cls } = this.found.site.around.whom(id);
    return name || cls;
  }
  clashName(c: DigClash): string {
    return c.kind === 'plot' ? uiText('대지의 경계') : c.name;
  }
  clashTold(c: DigClash): string {
    return c.over ? `${uiText(c.kind === 'plot' ? '넘는 거리' : '들어간 거리')} ${this.over(c.over)} ${this.unit.long}` : `${uiText('걸리지 않음')} (${uiText('남는 거리')} ${this.room(c.room)} ${this.unit.long})`;
  }
  /** 걸린 것 모두와, 걸리지 않은 것 가운데 가장 가까운 하나씩 */
  clashes(): DigClash[] {
    const { clashes } = this.found;
    const near = clashes.find((c) => c.kind === 'near' && !c.over);
    return clashes.filter((c) => c.kind === 'plot' || c.over || c === near);
  }
  /** 내갈 흙(모자라면 들여올 흙)을 한 줄로 */
  haulTold(): string {
    const { spare, haul, trucks } = this.found;
    const { cube } = this.unit;
    if (spare === undefined) return '';
    return `${uiText(spare < 0 ? '모자라서 들여올 흙' : '내갈 흙')} ${this.cube(haul ?? Math.abs(spare))} ${cube}${haul === undefined ? ` (${uiText('제자리의 부피')})` : ''}${trucks === undefined ? '' : ` · ${uiText(`덤프트럭 ${fmtCount(trucks)}대`)}`}`;
  }
  notes(): string[] {
    const u = uiText;
    const n = fmtCount;
    const { found, unit } = this;
    const { set, site } = found;
    const square = (v: number): string => `${this.area(v)} ${unit.long}²`;
    return [
      u('구덩이는 땅에 바로 닿는 밑면마다 버림과 잡석의 밑까지 내려가 작업 폭만큼 넓힌 바닥에서, 켜마다의 비탈로 지금 땅까지 올라온 것입니다. 이웃한 구덩이가 겹친 데는 한 번만 셌습니다. 기운 밑면은 높이 0.1 m마다 낮은 쪽까지 파는 것으로 보았습니다.'),
      u('되메울 부피는 구덩이에서 묻히는 것과 지하층의 속과 버림과 잡석을 뺀 것입니다. 지하층의 속은 높이마다 벽과 문과 창이 두르고 밑에 바닥이 그려진 데와 방(IfcSpace)입니다. 지금 땅의 높이까지 되메우는 것으로 보았습니다.'),
      u('땅의 높이는 넣은 값 하나로 보았습니다. 비탈진 땅은 아직 셈하지 않습니다.'),
      ...(site.land ? [`${u('모형에 그려진 대지와 지형의 높이는 쓰지 않았습니다. 그 높이의 범위:')} ${this.high(site.land.low)} ~ ${this.high(site.land.high)} ${unit.long}`] : []),
      ...(found.need === undefined ? [u('다짐을 넣지 않아 되메우는 데 드는 흙과 내갈 흙은 셈하지 않았습니다.')] : [u('되메우는 데 드는 흙은 되메울 부피를 다짐으로 나눈 것이고, 파낸 흙을 모두 되메우는 데 쓸 수 있는 것으로 보았습니다.')]),
      ...(set.swell === undefined ? [u('부풀음을 넣지 않아 차로 나를 양은 셈하지 않았습니다. 적은 부피는 모두 제자리에 있을 때의 것입니다.')] : [u('부풀음은 차에 실어 내가거나 들여오는 흙에만 곱했습니다. 그 밖의 흙의 부피는 제자리에 있을 때의 것입니다.')]),
      ...(set.truck === undefined ? [u('덤프트럭 한 대의 양을 넣지 않아 트럭의 수는 셈하지 않았습니다.')] : []),
      ...(set.neck ? [`${u('사이에 남는 흙의 폭이 이보다 좁은 데는 그 높이에서 함께 팠습니다:')} ${this.long(set.neck)} ${unit.long}`] : [u('이웃한 구덩이의 사이에 좁게 남는 흙은 그대로 두는 것으로 보았습니다.')]),
      ...(found.bare > 0.05 ? [`${u('벽이 두르지만 밑에 바닥이 그려지지 않아 흙을 되메우는 것으로 본 데:')} ${square(found.bare)}`] : []),
      ...(found.open > 0.05 ? [`${u('벽으로 둘러싸이지 않아 위에 흙을 덮는 것으로 본 바닥판:')} ${square(found.open)}`] : []),
      ...(found.beds ? [u(`이름이 버림이나 잡석으로 보이는 것이 모형에 ${n(found.beds)}개 있습니다. 그것도 묻히는 것으로 세고 그 밑에 넣은 두께를 더 팠습니다. 두 번 세지 않으려면 두께를 0으로 넣거나 없는 것으로 볼 말에 넣으세요.`)] : []),
      ...(found.piles ? [u(`말뚝 ${n(found.piles)}개는 그 끝까지 파지 않고 부피도 빼지 않았습니다.`)] : []),
      ...(found.runs ? [u(`땅에 묻힌 관과 덕트와 케이블 ${n(found.runs)}개의 도랑은 세지 않았습니다.`)] : []),
      ...(found.earths ? [u(`이름이 지형으로 보여 묻히는 것으로 세지 않은 것이 ${n(found.earths)}개 있습니다.`)] : []),
      ...(found.skipped ? [u(`없는 것으로 본 것 ${n(found.skipped)}개`)] : []),
      ...(found.rough ? [u(`형상을 끝까지 만들지 못한 것이 ${n(found.rough)}개 있어 묻히는 부피가 조금 다를 수 있습니다.`)] : []),
      ...(site.plot.length ? [] : [u('모형에 대지(IfcSite)의 형상이 없어 경계를 넘는지는 보지 않았습니다.')]),
      ...(set.keep ? [] : [u('건드리지 않을 것을 넣지 않아 이웃한 건물에 걸리는지는 보지 않았습니다.')]),
      ...(set.keep && !found.clashes.some((c) => c.kind === 'near') ? [u('건드리지 않을 것에 맞는 것이 땅 가까이에 없습니다.')] : []),
      ...(site.mute.length ? [`${u('해석 기능이 멈춰 넣지 못한 겹친 파일:')} ${site.mute.join(' · ')}`] : []),
      u('비탈이 무너지지 않는지, 흙막이가 드는지, 물이 나는지는 보지 않았습니다. 땅속의 관과 옛 기초는 모형에 그려진 것만 압니다.'),
    ];
  }
  /** 두 판을 견줄 때 */
  totals(): { key: string; name: string; text: string }[] {
    const { found, unit } = this;
    const row = (name: string, v: number): { key: string; name: string; text: string } => ({ key: name, name, text: `${this.cube(v)} ${unit.cube}` });
    return [...found.soils.map((s) => row(`${uiText('터파기')}: ${s.name}`, s.volume)), row(uiText('되메울 부피'), found.fill), ...(found.spare === undefined ? [] : [{ key: uiText('내갈 흙'), name: uiText('내갈 흙'), text: this.haulTold() }]), ...this.clashes().map((c) => ({ key: this.clashName(c), name: this.clashName(c), text: this.clashTold(c) }))];
  }
  /** 바닥의 높이와 깊이: 기운 것은 어디에서 어디까지 */
  private floorAt(f: DigFloor): string {
    return f.top === undefined || f.top - f.z < 1e-3 ? this.high(f.z) : `${this.high(f.z)} ~ ${this.high(f.top)}`;
  }
  private floorDeep(f: DigFloor): string {
    const deep = (z: number): string => this.long(this.found.ground - z);
    return f.top === undefined || f.top - f.z < 1e-3 ? deep(f.z) : `${deep(f.top)} ~ ${deep(f.z)}`;
  }
  private sorts(f: DigFloor): string {
    const names = [...new Set(f.ids.map((id) => this.who(id)))].sort((a, b) => a.localeCompare(b, 'ko', { numeric: true }));
    return [...names.slice(0, 6), ...(names.length > 6 ? [uiText(`그 밖에 ${fmtCount(names.length - 6)}개`)] : [])].join(', ');
  }
  tables(): Table[] {
    const u = uiText;
    const { found, unit } = this;
    const { set } = found;
    const [q, m, a] = [` (${unit.cube})`, ` (${unit.long})`, ` (${unit.long}²)`];
    const part = (v: number): string => fmtNum(Number(((v / (found.dig || 1)) * 100).toFixed(1)));
    const sum = (name: string, v: number | undefined, note = ''): string[][] => (v === undefined ? [] : [[name, this.cube(v), note]]);
    const clashes = this.clashes();
    return [
      {
        mark: u('켜마다 파내는 흙'), count: `${this.cube(found.dig)} ${unit.cube}`, heads: [u('흙'), u('위의 높이') + m, u('밑의 높이') + m, u('비탈(세로 1에 가로)'), u('파내는 흙') + q, u('몫 (%)')],
        rows: [...found.soils.map((s) => [s.name, this.high(s.top), this.high(Math.max(s.bottom, found.deepest)), fmtNum(s.slope), this.cube(s.volume), part(s.volume)]), [u('합계'), '', '', '', this.cube(found.dig), '100']],
      },
      {
        mark: u('되메우기와 내갈 흙'), count: `${u('되메울 부피')} ${this.cube(found.fill)} ${unit.cube}`, heads: [u('무엇'), u('부피') + q, u('비고')],
        rows: [
          ...sum(u('파내는 흙'), found.dig, u('제자리의 부피')), ...sum(u('묻히는 것과 지하층의 속'), found.buried, found.hollow > 0.005 ? `${u('그 가운데 지하층의 속')} ${this.cube(found.hollow)} ${unit.cube}` : ''), ...sum(u('버림 콘크리트'), found.lean), ...sum(u('잡석'), found.gravel),
          ...sum(u('되메울 부피'), found.fill, u('다진 뒤의 부피')), ...sum(u('되메우는 데 드는 흙'), found.need, set.pack === undefined ? '' : `${u('제자리의 부피')} · ÷ ${fmtNum(set.pack)}`),
          ...(found.spare === undefined ? [] : [[u(found.spare < 0 ? '모자라는 흙' : '남는 흙'), this.cube(Math.abs(found.spare)), u('제자리의 부피')]]), ...(found.haul === undefined ? [] : [[u(found.spare! < 0 ? '모자라서 들여올 흙' : '내갈 흙'), this.cube(found.haul), [`${u('부풀음까지')} · × ${fmtNum(set.swell!)}`, ...(found.trucks === undefined ? [] : [u(`덤프트럭 ${fmtCount(found.trucks)}대`)])].join(' · ')]]),
        ],
      },
      {
        mark: u('파는 바닥의 높이마다'), count: u(`모두 ${fmtCount(found.floors.length)}개`), heads: [u('바닥의 높이') + m, u('땅에서의 깊이') + m, u('평평하게 파는 넓이') + a, u('놓이는 것')],
        rows: found.floors.map((f) => [this.floorAt(f), this.floorDeep(f), this.area(f.area), this.sorts(f)]),
      },
      ...(clashes.length ? [{
        mark: u('경계와 이웃한 것'), count: u(`걸리는 데 ${fmtCount(clashes.filter((c) => c.over).length)}곳`), heads: [u('무엇'), u('답'), u('걸린 넓이') + a],
        rows: clashes.map((c) => [this.clashName(c), this.clashTold(c), c.over ? this.area(c.area) : '']),
      }] : []),
      {
        mark: u('넣은 값'), count: '', heads: [u('무엇'), u('값')],
        rows: [
          ...(['ground', 'work', 'lean', 'gravel', 'ext', 'neck'] as const).map((k) => [u(DIG_WORDS[k]), set[k] === undefined ? u('보지 않음') : `${this.long(set[k]!)} ${unit.long}`]),
          ...(['swell', 'pack'] as const).map((k) => [u(DIG_WORDS[k]), set[k] === undefined ? u('보지 않음') : fmtNum(set[k]!)]), [u(DIG_WORDS.truck), set.truck === undefined ? u('보지 않음') : `${this.cube(set.truck)} ${unit.cube}`],
          ...(set.skip ? [[u('없는 것으로 볼 것'), set.skip]] : []), ...(set.keep ? [[u('건드리지 않을 것'), set.keep]] : []), ...(set.clear ? [[u('위를 메우지 않을 바닥'), set.clear]] : []),
        ],
      },
    ];
  }
  private get id(): ExpressId {
    return this.found.things[0]?.id ?? 0;
  }
  private cells(pen: Lettering, room: Room): Cell[] {
    const { id, found } = this;
    const [first, ...rest] = this.tables().map((x) => tableCells([x], { id, layer: LAYER }, pen, room));
    const cell = (mark: string, count: string, art: KindCell['art']): Cell => kindCell({ id, layer: LAYER, plate: (...at) => plaque(...at), heads: [], lines: [], rows: [], mark, count, art }, pen);
    return [...[...first!].map((c) => ({ ...c, alone: true as const })), cell(uiText('구덩이의 평면'), `${this.cube(found.dig)} ${this.unit.cube}`, this.plan(pen)), ...found.cuts.map((c, i) => cell(`${uiText('구덩이의 단면')} ${this.letter(i)}`, '', this.section(c, i, pen))), ...rest.flat().map((c) => ({ ...c, alone: true as const }))];
  }
  letter(i: number): string {
    return String.fromCharCode(65 + (i % 26)) + (i >= 26 ? String(Math.floor(i / 26)) : '');
  }
  /** 구덩이의 평면: 윗가는 굵은 선, 바닥가는 가는 선, 켜의 경계는 점선, 묻히는 것은 그 둘레 */
  private plan(pen: Lettering): KindCell['art'] {
    const { id, found } = this;
    const t = DIM * pen.size;
    const spots = this.clashes().filter((c) => c.over);
    const own = boxOf(found.top);
    const [x0, y0, x1, y1] = boxOf([...own, ...found.cuts.flatMap((c) => [...c.a, ...c.b])]);
    const pad = 4 * t;
    const legend: [string, 'bold' | 'thin' | 'dash' | 'plot' | 'hit'][] = [['윗가(지금 땅에서)', 'bold'], ['바닥가', 'thin'], ...(found.rings.length ? [['켜의 경계에서의 가', 'dash'] as [string, 'dash']] : []), ...(found.site.plot.length ? [['대지의 경계', 'plot'] as [string, 'plot']] : []), ...(spots.length ? [['걸리는 데', 'hit'] as [string, 'hit']] : [])];
    const said = legend.map(([text, kind]) => [uiText(text), kind] as const);
    return {
      wide: Math.max(x1 - x0 + 2 * pad, (3.6 + said.reduce((m, [s]) => Math.max(m, pen.wide(s)), 0)) * t), high: y1 - y0 + 2 * pad, below: (1.7 * said.length + 0.4) * t, over: 0,
      draw: (sheet, x, base, room): void => {
        const [dx, dy] = [x + (room - (x1 - x0)) / 2 - x0, base + pad - y0];
        const frame: Box = [x0 + dx - pad, y0 + dy - pad, x1 + dx + pad, y1 + dy + pad];
        const go = ([p, q]: P2): [number, number] => [p + dx, q + dy];
        const rings = (segs: Segs): PlanLineList => loopsIn(segs).flatMap((p) => clipped(p, dx, dy, frame));
        const thin: Sign = { id, layer: LAYER, lines: [...found.floors.flatMap((f) => rings(f.rim)), ...found.rings.flatMap((r) => rings(r.segs).flatMap((l) => dashes(l.points, 0.6 * t)))], texts: [] };
        const built: Sign = { id, layer: 'IfcFooting', lines: rings(this.outline), texts: [] };
        const bold: Sign = { id, layer: LAYER, lines: rings(found.top), texts: [], bold: true };
        const plot: Sign = { id, layer: 'IfcSite', lines: found.site.plot.length ? rings(found.site.plot).flatMap((l) => chain(l.points, t)) : [], texts: [] };
        const tags = new PlanTags(thin, frame, pen, t);
        for (const l of [...bold.lines, ...plot.lines, ...thin.lines]) for (let i = 0; i + 3 < l.points.length; i += 2) along(l.points, i, t, (cx, cy) => tags.block([cx - 0.3 * t, cy - 0.3 * t, cx + 0.3 * t, cy + 0.3 * t]));
        // 단면의 글자부터: 그림끼리 잇는 것이라 빠지면 안 된다
        found.cuts.forEach((c, i) => {
          const name = this.letter(i);
          const l = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]) || 1;
          const [ux, uy] = [(c.b[0] - c.a[0]) / l, (c.b[1] - c.a[1]) / l];
          for (const [p, k, text] of [[c.a, 1, name], [c.b, -1, `${name}\u2032`]] as const) {
            const at = go(p);
            bold.lines.push({ points: [at[0], at[1], at[0] + ux * k * 2 * t, at[1] + uy * k * 2 * t], closed: false });
            for (const r of [0.5, 1.5]) tags.block([at[0] + ux * k * r * t - 0.5 * t, at[1] + uy * k * r * t - 0.5 * t, at[0] + ux * k * r * t + 0.5 * t, at[1] + uy * k * r * t + 0.5 * t]);
            tags.put(text, at, [1.1, 1.8, 2.6].flatMap((r): P2[] => [[at[0] - ux * k * r * t, at[1] - uy * k * r * t], [at[0] - uy * r * t, at[1] + ux * r * t], [at[0] + uy * r * t, at[1] - ux * r * t]]), true);
          }
        });
        // 걸린 데는 빗금 대신 굵은 둘레와 가위표로
        for (const c of spots) {
          for (const l of rings(c.spot)) bold.lines.push(l);
          const loop = loopsIn(c.spot).reduce<number[]>((m, l) => (Math.abs(ringArea(l)) > Math.abs(ringArea(m)) ? l : m), []);
          if (!loop.length) continue;
          const b = boxOf(loop);
          const at = go([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]);
          for (const k of [1, -1]) bold.lines.push({ points: [at[0] - 0.6 * t, at[1] - 0.6 * t * k, at[0] + 0.6 * t, at[1] + 0.6 * t * k], closed: false });
          const text = `${this.clashName(c)} ${this.over(c.over)}`;
          tags.put(text, at, around(t).map(([x, y]): P2 => [at[0] + x!, at[1] + y!]), true);
        }
        for (const f of found.floors) {
          const loop = loopsIn(f.rim).reduce<number[]>((m, l) => (ringArea(l) > ringArea(m) ? l : m), []);
          if (!loop.length) continue;
          const b = boxOf(loop);
          const at = go([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]);
          tags.put(this.floorAt(f), at, [[0, 0], ...around(t)].map(([x, y]): P2 => [at[0] + x!, at[1] + y!]), true);
        }
        said.forEach(([text, kind], i) => {
          const y = base - (1.1 + 1.7 * i) * t;
          const line = [x, y, x + 2.4 * t, y];
          if (kind === 'bold') bold.lines.push({ points: line, closed: false });
          else if (kind === 'hit') for (const k of [1, -1]) bold.lines.push({ points: [x + 0.7 * t, y - 0.5 * t * k, x + 1.7 * t, y + 0.5 * t * k], closed: false });
          else if (kind === 'plot') plot.lines.push(...chain(line, 0.35 * t));
          else for (const q of kind === 'dash' ? dashes(line, 0.6 * t) : [{ points: line, closed: false }]) thin.lines.push(q);
          thin.texts.push({ text, x: x + 3.2 * t + (pen.wide(text) * t) / 2, y, height: t, width: pen.wide(text) * t, left: true });
        });
        sheet.signs!.push(built, plot, thin, bold);
      },
    };
  }
  /** 단면 하나: 땅과 켜의 경계는 가는 선, 구덩이는 굵은 선, 묻히는 것은 그 겉의 선 */
  private section(cut: DigCut, i: number, pen: Lettering): KindCell['art'] {
    const { id, found } = this;
    const t = DIM * pen.size;
    const long = Math.hypot(cut.b[0] - cut.a[0], cut.b[1] - cut.a[1]);
    const [z0, z1] = [found.deepest - 0.5, found.ground + 1.2];
    const pad = 4 * t;
    const side = found.soils.reduce((m, s) => Math.max(m, pen.wide(s.name)), 4) * t + 2 * t;
    return {
      wide: long + 2 * pad + side, high: z1 - z0 + 2 * pad, below: 0, over: 0,
      draw: (sheet, x, base, room): void => {
        const [dx, dy] = [x + (room - long - side) / 2, base + pad - z0];
        const thin: Sign = { id, layer: LAYER, lines: [], texts: [] };
        const bold: Sign = { id, layer: LAYER, lines: [{ points: cut.line.flatMap(([s, z]) => [s + dx, z + dy]), closed: false }], texts: [], bold: true };
        const inside = clipSegments(cut.solids, [0, z0, long, z1]);
        const built: Sign = { id, layer: 'IfcFooting', lines: Array.from({ length: inside.length / 4 }, (_, k) => ({ points: [inside[k * 4]! + dx, inside[k * 4 + 1]! + dy, inside[k * 4 + 2]! + dx, inside[k * 4 + 3]! + dy], closed: false })), texts: [] };
        const line = (z: number, dashed: boolean): void => ((p) => void thin.lines.push(...(dashed ? dashes(p, 0.6 * t) : [{ points: p, closed: false }])))([dx, z + dy, long + dx + side, z + dy]);
        line(found.ground, false);
        for (const s of found.soils.slice(0, -1)) line(s.bottom, true);
        const tags = new PlanTags(thin, [x, base, x + room, base + z1 - z0 + 2 * pad], pen, t);
        const right = (text: string): number => long + dx + side - (pen.wide(text) * t) / 2;
        const put = (text: string, z: number): void => void tags.put(text, [right(text), z + dy], [0.8, -0.8, 2, -2, 3.4, -3.4].map((d): P2 => [right(text), z + dy + d * t]), true);
        put(`${uiText('지금 땅')} ${this.high(found.ground)}`, found.ground);
        for (const s of found.soils) put(`${s.name} 1:${fmtNum(s.slope)}`, (Math.min(s.top, found.ground) + Math.max(s.bottom, found.deepest)) / 2);
        put(this.high(found.deepest), found.deepest);
        for (const [s, k] of [[0, 0], [long, 1]] as const) thin.texts.push({ text: `${this.letter(i)}${k ? '\u2032' : ''}`, x: s + dx, y: z1 + dy + 1.2 * t, height: 1.2 * t, width: pen.wide('A') * 1.4 * t });
        sheet.signs!.push(built, thin, bold);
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
  /** CSV: 켜 · 부피 · 바닥 · 걸리는 데마다 한 줄 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const { unit, found } = this;
    const { set } = found;
    const digits = Math.max(2, coordDecimals(unit.m));
    const len = (v: number | undefined): number | null => (v === undefined ? null : Number((v / unit.m).toFixed(Math.min(4, digits + 1))));
    const high = (z: number): number | null => len(z - found.site.zero);
    const q = (v: number): number => Math.ceil((v / unit.m3) * 1000 - 0.1) / 1000;
    const sq = (v: number): number => Number((v / unit.m ** 2).toFixed(3));
    const [m, a, c] = [` (${unit.long})`, ` (${unit.long}²)`, ` (${unit.cube})`];
    const kind = (name: string, what: string, v: number | undefined): (string | number | null)[][] => (v === undefined ? [] : [[name, what, null, null, null, q(v), null, null, null, null]]);
    const given = (name: string, v: number): (string | number | null)[] => [u('넣은 값'), name, ...Array<null>(8).fill(null), v];
    return [
      [u('구분'), u('무엇'), u('위의 높이') + m, u('밑의 높이') + m, u('비탈(세로 1에 가로)'), u('부피') + c, u('넓이') + a, u('넘는 거리') + m, u('남는 거리') + m, u('덤프트럭의 수')],
      ...found.soils.map((s): (string | number | null)[] => [u('터파기'), s.name, high(s.top), high(Math.max(s.bottom, found.deepest)), s.slope, q(s.volume), null, null, null, null]),
      ...kind(u('합계'), u('파내는 흙'), found.dig), ...kind(u('합계'), u('묻히는 것과 지하층의 속'), found.buried), ...kind(u('합계'), u('그 가운데 지하층의 속'), found.hollow), ...kind(u('합계'), u('버림 콘크리트'), found.lean), ...kind(u('합계'), u('잡석'), found.gravel), ...kind(u('합계'), u('되메울 부피'), found.fill), ...kind(u('합계'), u('되메우는 데 드는 흙'), found.need),
      ...(found.spare === undefined ? [] : [[u('합계'), u(found.spare < 0 ? '모자라서 들여올 흙' : '내갈 흙'), null, null, null, q(found.haul ?? Math.abs(found.spare)), null, null, null, found.trucks ?? null]]),
      ...found.floors.map((f): (string | number | null)[] => [u('파는 바닥'), this.sorts(f), f.top === undefined ? null : high(f.top), high(f.z), null, null, sq(f.area), null, null, null]),
      ...found.clashes.map((x): (string | number | null)[] => [u('경계와 이웃한 것'), this.clashName(x), null, null, null, null, x.over ? sq(x.area) : null, x.over ? Math.ceil((x.over / unit.m) * 100 - 0.01) / 100 : null, x.over ? null : Math.floor((x.room / unit.m) * 100 + 0.01) / 100, null]),
    ].map((r, i) => [...r, i ? null : u('넣은 값')]).concat(
      (['ground', 'work', 'lean', 'gravel', 'ext', 'neck'] as const).flatMap((k) => (set[k] === undefined ? [] : [given(u(DIG_WORDS[k]) + m, len(set[k])!)])),
      (['swell', 'pack'] as const).flatMap((k) => (set[k] === undefined ? [] : [given(u(DIG_WORDS[k]), set[k]!)])), set.truck === undefined ? [] : [given(u(DIG_WORDS.truck) + c, q(set.truck))],
    );
  }
  /** 모형에 얹을 선: 윗가와 켜의 경계와 바닥가, 그 사이를 잇는 비탈의 선 */
  wires(): Pick<LineSet3d, 'origin' | 'positions'> | null {
    const { found } = this;
    const all: number[][] = [];
    const ring = (segs: Segs, z: number): void => {
      for (let i = 0; i + 3 < segs.length; i += 4) all.push([segs[i]!, segs[i + 1]!, z], [segs[i + 2]!, segs[i + 3]!, z]);
    };
    const levels = [...found.floors.flatMap((f) => f.bands ?? [{ z: f.z, segs: f.rim }]), ...found.rings, { z: found.ground, segs: found.top }];
    for (const l of levels) ring(l.segs, l.z + (l.z === found.ground ? 0.03 : 0));
    for (const c of found.cuts) c.line.forEach(([s, z], i, line) => {
      if (!i) return;
      const long = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]) || 1;
      const at = ([d, h]: readonly [number, number]): number[] => [c.a[0] + ((c.b[0] - c.a[0]) * d) / long, c.a[1] + ((c.b[1] - c.a[1]) * d) / long, h];
      all.push(at(line[i - 1]!), at([s, z]));
    });
    const [origin] = all as [[number, number, number]?];
    return origin ? { origin: [...origin], positions: Float32Array.from(all.flatMap((p) => p.map((v, i) => v - origin[i]!))) } : null;
  }
}
type PlanLineList = Sign['lines'];
/** 글을 놓아 볼 데: 가까운 데부터 위 · 아래 · 오른쪽 · 왼쪽과 그 사이 */
const around = (t: number): number[][] => [1.8, 3.4, 5, 6.6, 8.2, 10].flatMap((r) => [[0, r], [0, -r], [1.6 * r, 0], [-1.6 * r, 0], [1.3 * r, 0.8 * r], [-1.3 * r, 0.8 * r], [1.3 * r, -0.8 * r], [-1.3 * r, -0.8 * r]].map(([x, y]) => [x! * t, y! * t]));
const ringArea = (l: readonly number[]): number => {
  const s = segsOf(l);
  let a = 0;
  for (let i = 0; i < s.length; i += 4) a += s[i]! * s[i + 3]! - s[i + 2]! * s[i + 1]!;
  return a / 2;
};
/** 토막을 따라 step마다 */
function along(p: readonly number[], i: number, step: number, put: (x: number, y: number) => void): void {
  const [ax, ay, bx, by] = [p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!];
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
  for (let k = 0; k <= n; k++) put(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n);
}
/** 두 점의 줄을 on만큼 긋고 on만큼 비운다 */
function dashes(p: readonly number[], on: number, pattern: readonly [number, number] = [1, 1]): PlanLineList {
  const out: PlanLineList = [];
  const l = Math.hypot(p[2]! - p[0]!, p[3]! - p[1]!);
  const [ux, uy] = [(p[2]! - p[0]!) / (l || 1), (p[3]! - p[1]!) / (l || 1)];
  for (let s = 0; s < l; s += (pattern[0] + pattern[1]) * on) ((e) => out.push({ points: [p[0]! + ux * s, p[1]! + uy * s, p[0]! + ux * e, p[1]! + uy * e], closed: false }))(Math.min(l, s + pattern[0] * on));
  return out;
}
/** 대지의 경계: 긴 토막과 점 */
const chain = (p: readonly number[], t: number): PlanLineList => [...dashes(p, t, [2.4, 1.2]), ...((l) => (l > 3 * t ? dashes([p[0]! + ((p[2]! - p[0]!) * 2.9 * t) / l, p[1]! + ((p[3]! - p[1]!) * 2.9 * t) / l, p[2]!, p[3]!], t, [0.2, 3.4]) : []))(Math.hypot(p[2]! - p[0]!, p[3]! - p[1]!))];
