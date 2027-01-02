/**
 * 비계의 표와 그림(131차, 순수 — DOM 없음): 면마다의 길이 · 높이 · 단 · 기둥 · 띠장 · 발판 · 묶음, 세우지 못하는 면, 비울 데, 벽에서 멀어진 데, 묶지 못하는 자리, 딛는 데마다의 평면, 면마다 펼친 입면, 모형에 얹을 선. 모으고 셈하는 것은 scafjobs.ts, 넣은 값은 scafbook.ts, 칸은 kindcell.ts와 thermsheet.ts tableCells.
 *
 * - 길이와 넓이와 수는 모자라지 않게 적는다: 길이와 넓이는 소수 둘째 자리로 올린다
 * - 묶을 수 있는 자리는 채운 네모, 창 · 문 · 유리벽에 걸린 것은 가위표, 닿는 벽이 없는 것은 빈 네모다. 세우지 못하는 면은 굵은 두 줄이다: 색으로만 가르지 않는다
 * - 비계가 버티는지, 바람, 어느 규정에 맞는지는 말하지 않는다
 */
import type { LineSet3d } from 'opencad-viewer3d';
import type { ExpressId, ModelIndexData } from '../contracts';
import { DIM } from './chains';
import { plaque } from './climbmarks';
import { coordDecimals } from './dxf';
import { fmtCount, fmtNum } from './format';
import { layCells, widthFor, type Cell, type Room } from './joinerysheet';
import { kindCell, type KindCell } from './kindcell';
import type { Paced, PlanCut } from './plancut';
import { PlanTags } from './plantags';
import { pourUnit, type PourUnit } from './pourbook';
import type { Lettering } from './roomtext';
import type { P2 } from './scafgauge';
import { SCAF_MAY, SCAF_MUST, type ScafLength } from './scafbook';
import { dayCharts, dayHeads, dayNotes, dayRows, dayTables } from './scafdaysheet';
import type { ScafRoom } from './scafrooms';
import { baysTo, framesTo } from './scafjobs';
import type { ScafAway, ScafBare, ScafFace, ScafGap, ScafLevel, ScafLost, ScafRun, ScafsFound, ScafSum, ScafTie } from './scafjobs';
import { uiText } from './screen';
import { type Box, boxOf } from './shelf';
import { tableCells, type Table } from './thermsheet';

const LAYER = 'IfcWall';
export const SCAF_WORDS: Readonly<Record<ScafLength | 'ground' | 'plank', string>> = {
  gap: '벽에서 떨어지는 거리', deep: '비계의 폭', bay: '기둥의 간격', lift: '단의 높이', above: '맨 위가 더 올라가는 높이', tieX: '묶음의 가로 간격', tieY: '묶음의 세로 간격', jog: '곧게 지나갈 들쭉날쭉', ground: '땅의 높이', plank: '발판을 까는 단',
};
type Sign = NonNullable<PlanCut['signs']>[number];
/** 두 점을 잇는 꺾은선 */
const zigzag = ([ax, ay]: P2, [bx, by]: P2, r: number): number[] => {
  const l = Math.hypot(bx - ax, by - ay);
  const n = Math.max(2, 2 * Math.round(l / (3 * r)));
  return Array.from({ length: n + 1 }, (_, i) => ((k, o) => [ax + ((bx - ax) * i) / n - ((by - ay) / (l || 1)) * k * o, ay + ((by - ay) * i) / n + ((bx - ax) / (l || 1)) * k * o])(i && i < n ? r : 0, i % 2 ? 1 : -1)).flat();
};

export class ScafBoard {
  /** 장면 좌표에 더하면 파일의 좌표(m)가 되는 것 */
  shift: readonly [number, number, number] = [0, 0, 0];
  readonly unit: PourUnit;
  /** 세우는 면 */
  readonly faces: ScafFace[];
  private readonly toMetre: number;
  constructor(readonly found: ScafsFound, length: ModelIndexData['lengthUnit']) {
    this.toMetre = length.toMetre > 0 && Number.isFinite(length.toMetre) ? length.toMetre : 1;
    this.unit = pourUnit(this.toMetre);
    this.faces = found.faces.filter((f) => !f.off);
  }
  /** 길이: 모자라지 않게 올린다. 셈의 끝자리(0.1 mm)까지는 봐준다 */
  long(v: number): string {
    return fmtNum(Math.ceil((v / this.unit.m) * 100 - 0.01) / 100);
  }
  area(v: number): string {
    return fmtNum(Math.ceil((v / this.unit.m ** 2) * 100 - 0.01) / 100);
  }
  /** 거리와 높이: 가까운 쪽으로 */
  at(v: number): string {
    return String(Number((v / this.unit.m).toFixed(2)) || 0);
  }
  /** 층의 높이와 같은 기준의 높이 */
  high(z: number): string {
    const v = Number(((z - this.found.site.zero) / this.unit.m).toFixed(2)) || 0;
    return `${v > 0 ? '+' : ''}${v}`;
  }
  nameOf(f: ScafFace): string {
    return uiText(`면 ${fmtCount(f.no)}`);
  }
  base(l: ScafLevel): string {
    return l.ground ? uiText('땅 위') : `${uiText('지붕')} ${this.high(l.z)}`;
  }
  private runs(f: ScafFace): ScafRun[] {
    return f.runs.map((i) => this.found.runs[i]!);
  }
  private lifts(f: ScafFace): string {
    const l = this.runs(f).flatMap((r) => r.bays.map((b) => b.k1 - b.k0));
    const [a, b] = [l.reduce((m, v) => Math.min(m, v)), l.reduce((m, v) => Math.max(m, v))];
    return a === b ? fmtCount(a) : `${fmtCount(a)} – ${fmtCount(b)}`;
  }
  /** 면 하나를 한 줄로 */
  told(f: ScafFace): string {
    const { long } = this.unit;
    const { sum } = f;
    return [`${this.long(sum.outer)} ${long}`, `${this.area(sum.area)} ${long}²`, uiText(`단 ${this.lifts(f)}`), uiText(`기둥 ${fmtCount(sum.posts)}개`), ...(sum.ties ? [uiText(`묶음 ${fmtCount(sum.ties)}곳`)] : [])].join(' · ');
  }
  /** 넣은 묶음의 간격 */
  limit(way: ScafBare['way']): number {
    return (way === 'side' ? this.found.set.tieX : this.found.set.tieY) ?? 0;
  }
  /** 그 쪽으로 가장 크게 빈 길이. 넣은 간격 안이면 0 */
  widest(f: ScafFace, way: ScafBare['way']): number {
    return this.runs(f).reduce((m, r) => r.bare.reduce((k, x) => (x.way === way ? Math.max(k, x.long) : k), m), 0);
  }
  /** 넣은 간격보다 크게 빈 데를 두 값과 함께 */
  private bareTold(f: ScafFace): string[] {
    const { long } = this.unit;
    const [top, rise, side] = (['top', 'rise', 'side'] as const).map((way) => [this.long(this.widest(f, way)), this.at(this.limit(way))] as const) as [[string, string], [string, string], [string, string]];
    return [
      ...(this.widest(f, 'top') ? [uiText(`맨 위 ${top[0]} ${long}에 묶음 없음(넣은 세로 간격 ${top[1]} ${long})`)] : []),
      ...(this.widest(f, 'rise') ? [uiText(`위아래 묶음의 사이 ${rise[0]} ${long}(넣은 세로 간격 ${rise[1]} ${long})`)] : []),
      ...(this.widest(f, 'side') ? [uiText(`옆 묶음과의 사이 ${side[0]} ${long}(넣은 가로 간격 ${side[1]} ${long})`)] : []),
    ];
  }
  /** 면의 곁에 적을 말: 살펴볼 것 */
  remarks(f: ScafFace): string[] {
    const u = uiText;
    const level = this.found.levels[f.level]!;
    const far = this.runs(f).flatMap((r) => r.bays.flatMap((b) => (b.far ? [b.far] : []))).reduce((m, v) => Math.max(m, v), 0);
    const ties = this.runs(f).flatMap((r) => r.ties);
    const [pane, none] = (['pane', 'none'] as const).map((k) => ties.filter((t) => t.kind === k).length) as [number, number];
    return [
      ...(far ? [`${u('물러난 벽까지 대신 오름')} (${this.at(far + this.found.set.gap!)} ${this.unit.long})`] : []),
      ...(level.slope ? [`${u('기운 지붕 위')} (${fmtNum(Number((level.slope * 100).toFixed(1)))} %)`] : []),
      ...(pane ? [`${u('창 · 문 · 유리벽에 걸린 묶음')} ${fmtCount(pane)}`] : []),
      ...(none ? [`${u('닿는 벽이 없는 묶음')} ${fmtCount(none)}`] : []),
      ...this.bareTold(f),
    ];
  }
  lostName(l: ScafLost): string {
    return l.why === 'narrow' ? uiText('두 줄을 놓을 사이가 없음') : l.why === 'footing' ? uiText('딛고 설 데가 없음') : uiText('땅의 높이를 모름');
  }
  lostTold(l: ScafLost): string {
    const { long } = this.unit;
    return [this.lostName(l), `${this.long(l.long)} ${long}`, `${uiText('꼭대기')} ${this.high(l.top)}`, ...(l.room === undefined ? [] : [`${uiText('맞은편까지')} ${this.at(l.room)} ${long}`])].join(' · ');
  }
  who(id: ExpressId): string {
    const { name, cls } = this.found.site.around.whom(id);
    return name || cls;
  }
  private gapName(g: ScafGap): string {
    return g.kind === 'door' ? `${uiText('문')}${g.id === undefined ? '' : ` ${this.who(g.id)}`}` : uiText('밑이 트인 데');
  }
  private live<T extends { face: number }>(l: readonly T[]): T[] {
    return l.filter((x) => !this.found.faces[x.face]!.off);
  }
  notes(): string[] {
    const u = uiText;
    const n = fmtCount;
    const { found, unit } = this;
    const { set, site, lost, lone, short, skipped, across, under, guessed, broken, tight, levels, rough } = found;
    const names = (l: readonly ExpressId[]): string => [...new Set(l.map((id) => this.who(id)))].slice(0, 6).join(' · ');
    return [
      u('길이는 벽이 아니라 비계의 바깥 줄에서 쟀습니다. 나온 귀에서는 벽보다 길고 들어간 귀에서는 짧습니다. 수와 길이는 넣은 간격으로 센 것입니다.'),
      u('비계는 그 자리에서 한 단보다 높이 솟은 것(벽 · 발코니 · 처마 · 계단실)을 모두 비켜, 가장 나온 데에서 넣은 거리만큼 떨어집니다. 발코니처럼 밑이 밖인 판에는 세우지 않습니다.'),
      u('높이는 칸마다 가장 낮은 땅에서 가장 높이 솟은 데까지에 더 올라가는 높이를 더한 것이고, 단의 수는 올렸습니다. 기둥의 길이는 단의 수에 단의 높이를 곱한 것이라 기운 땅에서는 실제보다 깁니다.'),
      u('띠장은 단마다 안팎 두 줄이고 맨 밑의 것은 세지 않았습니다. 난간대 · 가새 · 이음쇠 · 받침 · 오르내리는 계단은 세지 않았습니다.'),
      ...(found.rooms?.rooms.length ? [] : [u('안쪽 비계는 방을 골라야 셉니다.')]),
      ...(site.land ? [u('땅의 높이는 모형의 대지에서 쟀습니다. 대지의 형상이 없는 데는 넣은 땅의 높이를 썼습니다.')] : [`${u('땅의 높이로 넣은 것:')} ${this.at(set.ground ?? 0)} ${unit.long}`]),
      ...(set.tieX === undefined || set.tieY === undefined ? [u('묶음의 간격을 넣지 않아 묶음은 세지 않았습니다.')] : [u('묶음은 기둥과 띠장이 만나는 데에서 넣은 간격을 넘지 않게 골랐고, 면의 두 끝에도 두었습니다. 맨 위의 묶음이 창에 걸리거나 닿는 벽이 없으면 넣은 간격을 지킬 수 있는 가장 높은 벽으로 옮깁니다. 그래도 넣은 간격보다 크게 비는 데는 따로 적습니다.')]),
      ...(set.plank === undefined ? [u('발판을 까는 단을 넣지 않아 발판은 세지 않았습니다.')] : []),
      ...(tight ? [u('묶음의 간격이 기둥의 간격이나 단의 높이보다 좁아, 기둥과 단마다 묶는 것으로 세었습니다. 넣은 간격보다 성깁니다.')] : []),
      ...(lost.length ? [u(`비계가 앞에 서지 못하는 면 ${n(lost.length)}곳은 물량에 들어 있지 않습니다.`)] : []),
      ...(levels.some((l) => !l.ground) ? [u('지붕 위의 비계는 그 밑을 벽이 두른 데에만 세웠습니다. 지붕이 비계를 받칠 수 있는지는 구조의 판단입니다.')] : []),
      ...(guessed ? [u(`대지의 형상이 없어 곁의 땅의 높이를 쓴 칸 ${n(guessed)}개`)] : []),
      ...(short > 0.05 ? [`${u('꼭대기까지가 한 단이 안 되어 세우지 않은 면:')} ${this.long(short)} ${unit.long}`] : []),
      ...(lone ? [u(`기둥의 간격보다 작은 홀로 선 것 ${n(lone)}개에는 세우지 않았습니다.`)] : []),
      ...(across.length ? [`${u('비계 자리에 걸치지만 비키지 않은 것(설비 · 갈래를 모르는 것):')} ${n(across.length)} (${names(across)})`] : []),
      ...(under.length ? [`${u('비계의 밑에 깔린 낮은 것:')} ${n(under.length)} (${names(under)})`] : []),
      ...(skipped ? [u(`없는 것으로 본 것 ${n(skipped)}개`)] : []),
      ...(broken ? [u('둘레를 셈하지 못한 데가 있어 비계가 빠졌을 수 있습니다.')] : []),
      ...(rough ? [u(`형상을 끝까지 만들지 못한 요소 ${n(rough)}개는 구멍이 덜 뚫리거나 덜 잘린 모양입니다. 거기의 문과 창은 문과 창의 자리로 보았고, 문이 없는 트인 데와 그 앞의 묶음과 높이는 다를 수 있습니다.`)] : []),
      ...(site.around.blind.length ? [u('형상이 없는 벽이 있는 층이 있습니다. 그 벽은 비키지 않았습니다.')] : []),
      ...(site.mute.length ? [`${u('해석 기능이 멈춰 넣지 못한 겹친 파일:')} ${site.mute.join(' · ')}`] : []),
      ...dayNotes(found.days, found.rooms),
      u('비계가 버티는지, 바람, 받침과 깔목, 어느 규정에 맞는지는 말하지 않습니다.'),
    ];
  }
  /** 두 판을 견줄 때: 면마다와 모두 */
  totals(): { key: string; name: string; text: string }[] {
    const { sum, lost, days } = this.found;
    return [
      ...this.faces.map((f) => ({ key: this.nameOf(f), name: this.nameOf(f), text: this.told(f) })),
      { key: uiText('합계'), name: uiText('합계'), text: [`${this.long(sum.outer)} ${this.unit.long}`, `${this.area(sum.area)} ${this.unit.long}²`, uiText(`기둥 ${fmtCount(sum.posts)}개`)].join(' · ') },
      ...(days?.most.area ? [{ key: 'days', name: uiText('가장 많이 드는 때와 빌리는 양'), text: dayTables(days, undefined, this)[0]!.rows[0]!.slice(1).join(' · ') }] : []),
      ...(lost.length ? [{ key: uiText('세우지 못하는 면'), name: uiText('세우지 못하는 면'), text: `${this.long(lost.reduce((s, l) => s + l.long, 0))} ${this.unit.long}` }] : []),
    ];
  }
  tables(): Table[] {
    const u = uiText;
    const n = fmtCount;
    const { found, unit, faces } = this;
    const { set, sum, lost, levels } = found;
    const [m, a] = [` (${unit.long})`, ` (${unit.long}²)`];
    const all = (k: number): string => u(`모두 ${n(k)}개`);
    const row = (s: ScafSum, left?: number): string[] => [this.long(s.outer), this.area(s.area), n(s.posts), this.long(s.postLong), this.long(s.ledgerLong), set.plank === undefined ? '' : this.area(s.plankArea), s.ties ? n(s.ties) : '', left === undefined ? '' : this.long(left)];
    const gaps = this.live(found.gaps);
    const aways = this.live(found.aways);
    const off = found.faces.filter((f) => f.off);
    const bares = this.bares();
    const shown = (k: ScafLength | 'ground' | 'plank'): string => ((v) => (v === undefined ? u('보지 않음') : k === 'plank' ? (v === 1 ? u('모든 단') : u(`맨 위부터 ${n(v)}단마다`)) : `${this.at(v)} ${unit.long}`))(set[k]);
    return [
      {
        mark: u('면마다의 비계'), count: all(faces.length),
        heads: [u('면'), u('딛는 데'), u('가장 낮은 밑') + m, u('꼭대기') + m, u('비계의 단 수'), u('바깥 줄의 길이') + m, u('비계의 넓이') + a, u('기둥의 수'), u('기둥의 길이') + m, u('띠장의 길이') + m, u('발판의 넓이') + a, u('묶음의 수'), u('맨 위에 묶이지 않고 남는 높이') + m, u('비고')],
        rows: [...faces.map((f) => [this.nameOf(f), this.base(levels[f.level]!), this.high(f.low), this.high(f.top), this.lifts(f), ...row(f.sum, this.leftOf(f)), this.remarks(f).join(' · ')]), [u('합계'), '', '', '', '', ...row(sum), '']],
      },
      {
        mark: u('모두 더한 것'), count: '', heads: [u('무엇'), u('개수'), u('길이') + m, u('넓이') + a],
        rows: [
          [u('비계의 넓이(바깥 줄의 길이 × 높이)'), '', this.long(sum.outer), this.area(sum.area)], [u('비계의 기둥'), n(sum.posts), this.long(sum.postLong), ''], [u('띠장(단마다 안팎 두 줄)'), n(sum.ledgers), this.long(sum.ledgerLong), ''],
          [u('장선(기둥의 짝마다 단마다)'), n(sum.transoms), this.long(sum.transoms * set.deep!), ''], ...(set.plank === undefined ? [] : [[u('발판을 까는 칸'), n(sum.planks), '', this.area(sum.plankArea)]]), ...(sum.ties ? [[u('벽에 묶는 자리'), n(sum.ties), '', '']] : []),
        ],
      },
      ...dayTables(found.days, found.rooms, this),
      ...(bares.length ? [{
        mark: u('넣은 간격보다 크게 빈 데'), count: all(bares.length), heads: [u('면'), u('무엇'), u('빈 길이') + m, u('넣은 간격') + m, u('밑') + m, u('꼭대기') + m, u('자리의 수')],
        rows: bares.map(({ f, x, low, high, count }) => [this.nameOf(f), this.bareName(x.way), this.long(x.long), this.at(this.limit(x.way)), this.high(low), this.high(high), n(count)]),
      }] : []),
      ...(lost.length ? [{
        mark: u('세우지 못하는 면'), count: all(lost.length), heads: [u('까닭'), u('길이') + m, u('꼭대기') + m, u('딛는 데') + m, u('맞은편까지') + m, u('자리')],
        rows: lost.map((l) => [this.lostName(l), this.long(l.long), this.high(l.top), this.high(l.z), l.room === undefined ? '' : this.at(l.room), l.ends.map((p) => this.spot(p)).join(' – ')]),
      }] : []),
      ...(gaps.length ? [{
        mark: u('드나드는 데에서 비울 폭'), count: all(gaps.length), heads: [u('면'), u('무엇'), u('폭') + m, u('밑의 높이') + m, u('그 앞에 선 기둥의 짝')],
        rows: gaps.map((g) => [this.nameOf(found.faces[g.face]!), this.gapName(g), this.long(g.wide), this.high(g.z), n(g.frames)]),
      }] : []),
      ...(aways.length ? [{
        mark: u('비계가 벽에서 멀어진 데'), count: all(aways.length), heads: [u('면'), u('층'), u('길이') + m, u('안쪽 줄에서 벽까지') + m, u('나온 것')],
        rows: aways.map((x) => [this.nameOf(found.faces[x.face]!), x.floor.name, this.long(x.long), this.farOf(x), x.by === undefined ? '' : this.who(x.by)]),
      }] : []),
      {
        mark: u('넣은 값'), count: '', heads: [u('무엇'), u('값')],
        rows: [
          ...[...SCAF_MUST, ...SCAF_MAY, 'plank' as const].filter((k) => k !== 'jog' || set.jog !== undefined).map((k) => [u(SCAF_WORDS[k]), shown(k)]),
          [u(SCAF_WORDS.ground), found.site.land ? `${u('대지의 형상')}${set.ground === undefined ? '' : ` · ${this.at(set.ground)} ${unit.long}`}` : shown('ground')],
          ...(found.rooms?.rooms.length ? [[u('천장에서 발판까지 비울 높이'), `${this.at(set.work!)} ${unit.long}`], ...(set.tall === undefined ? [] : [[u('이보다 높은 방에만'), `${this.at(set.tall)} ${unit.long}`]])] : []),
          ...([['세우는 때로 볼 일', set.upTask], ['허는 때로 볼 일', set.downTask]] as const).flatMap(([k, v]) => (v ? [[u(k), v]] : [])),
          ...(set.skip ? [[u('없는 것으로 볼 것'), set.skip]] : []), ...(off.length ? [[u('세우지 않을 면'), off.map((f) => this.nameOf(f)).join(' · ')]] : []),
        ],
      },
    ];
  }
  private bareName(way: ScafBare['way']): string {
    return way === 'top' ? uiText('맨 위 단까지') : way === 'rise' ? uiText('위아래 묶음의 사이') : uiText('옆 묶음과의 사이');
  }
  private leftOf(f: ScafFace): number | undefined {
    return this.runs(f).reduce<number | undefined>((m, r) => (r.left === undefined ? m : Math.max(m ?? 0, r.left)), undefined);
  }
  /** 넣은 간격보다 크게 빈 데: 면마다 같은 높이와 길이로 빈 기둥들을 한 줄로, 옆으로 빈 것은 높이를 잇는다 */
  private bares(): { f: ScafFace; x: ScafBare; low: number; high: number; count: number }[] {
    const out = new Map<string, { f: ScafFace; x: ScafBare; low: number; high: number; count: number }>();
    for (const f of this.faces) for (const [i, r] of this.runs(f).entries()) for (const x of r.bare) {
      const key = [f.no, x.way, this.long(x.long), ...(x.way === 'side' ? [i, x.frame, x.to] : [this.high(x.low), this.high(x.high)])].join();
      const was = out.get(key);
      if (was) (was.count++, (was.low = Math.min(was.low, x.low)), (was.high = Math.max(was.high, x.high)));
      else out.set(key, { f, x, low: x.low, high: x.high, count: 1 });
    }
    return [...out.values()];
  }
  private farOf(x: ScafAway): string {
    return x.far === undefined ? uiText(`${this.at(3)} ${this.unit.long} 안에 벽이 없음`) : this.at(x.far);
  }
  private spot([x, y]: P2): string {
    return `(${this.at(x + this.shift[0])}, ${this.at(y + this.shift[1])})`;
  }
  private get id(): ExpressId {
    return this.found.site.around.things[0]?.id ?? 0;
  }
  private cells(pen: Lettering, room: Room): Cell[] {
    const { id, found } = this;
    const [first, ...rest] = this.tables().map((x) => tableCells([x], { id, layer: LAYER }, pen, room));
    const cell = (mark: string, count: string, art: KindCell['art']): Cell => kindCell({ id, layer: LAYER, plate: (...at) => plaque(...at), heads: [], lines: [], rows: [], mark, count, art }, pen);
    const plans = found.levels.flatMap((l, i) => (found.faces.some((f) => f.level === i) ? [cell(`${uiText('비계의 평면')} · ${this.base(l)}`, uiText(`모두 ${fmtCount(found.faces.filter((f) => f.level === i && !f.off).length)}개`), this.plan(i, pen))] : []));
    const fronts = this.faces.map((f) => cell(`${this.nameOf(f)} ${uiText('펼친 입면')}`, `${this.long(f.sum.outer)} ${this.unit.long}`, this.front(f, pen)));
    const charts = found.days?.spells.length ? dayCharts(found.days, this, pen, id).map(({ mark, art }) => cell(mark, uiText('날마다 서 있는 비계'), art)) : [];
    return [...[...first!].map((c) => ({ ...c, alone: true as const })), ...charts, ...plans, ...fronts, ...rest.flat().map((c) => ({ ...c, alone: true as const }))];
  }
  /** 딛는 데 하나의 평면 */
  private plan(level: number, pen: Lettering): KindCell['art'] {
    const { id, found } = this;
    const t = DIM * pen.size;
    const l = found.levels[level]!;
    const runs = found.runs.filter((r) => r.level === level);
    const lost = found.lost.filter((x) => Math.abs(x.z - l.z) < 0.05);
    const [x0, y0, x1, y1] = boxOf([...l.rings.flat(2), ...runs.flatMap((r) => r.frames.flatMap((f) => [...f.inner, ...f.outer]))]);
    const pad = 4 * t;
    const legend = [uiText('비계의 기둥'), ...(runs.some((r) => r.ties.length) ? [uiText('벽에 묶는 자리')] : []), ...(lost.length ? [uiText('세우지 못하는 면')] : [])];
    return {
      wide: Math.max(x1 - x0 + 2 * pad, (3.4 + legend.reduce((m, s) => Math.max(m, pen.wide(s)), 0)) * t), high: y1 - y0 + 2 * pad, below: (1.7 * legend.length + 0.4) * t, over: 0,
      draw: (sheet, x, base, room): void => {
        const [dx, dy] = [x + (room - (x1 - x0)) / 2 - x0, base + pad - y0];
        const go = ([p, q]: Readonly<P2>): P2 => [p + dx, q + dy];
        const thin: Sign = { id, layer: LAYER, lines: l.rings.map((r) => ({ points: r.flatMap(go), closed: true })), texts: [] };
        const rows: Sign = { id, layer: 'IfcBuildingElementProxy', lines: [], texts: [] };
        const bold: Sign = { id, layer: LAYER, lines: [], texts: [], bold: true };
        const frame: Box = [x0 + dx - pad, y0 + dy - pad, x1 + dx + pad, y1 + dy + pad];
        const tags = new PlanTags(rows, frame, pen, t);
        const square = (p: P2, r: number): Sign['lines'][number] => ({ points: [p[0] - r, p[1] - r, p[0] + r, p[1] - r, p[0] + r, p[1] + r, p[0] - r, p[1] + r], closed: true });
        for (const r of runs) {
          const off = found.faces[r.face]!.off;
          const ends = r.run.round ? [...r.frames, r.frames[0]!] : r.frames;
          for (const k of ['inner', 'outer'] as const) ends.slice(1).forEach((f, i) => rows.lines.push({ points: [...go(ends[i]![k]), ...go(f[k])], closed: false }));
          if (off) continue;
          // 칸의 속에는 번호를 적지 않는다
          ends.slice(1).forEach((f, i) => ((c) => tags.block([c[0] - 0.4 * t, c[1] - 0.4 * t, c[0] + 0.4 * t, c[1] + 0.4 * t]))(go([(ends[i]!.inner[0] + f.outer[0]) / 2, (ends[i]!.inner[1] + f.outer[1]) / 2])));
          for (const f of r.frames) {
            rows.lines.push({ points: [...go(f.inner), ...go(f.outer)], closed: false });
            for (const p of [f.inner, f.outer]) (rows.lines.push(square(go(p), 0.12 * t)), tags.block([go(p)[0] - 0.2 * t, go(p)[1] - 0.2 * t, go(p)[0] + 0.2 * t, go(p)[1] + 0.2 * t]));
          }
          const s = l.sides;
          for (const i of new Set(r.ties.map((q) => q.frame))) ((f) => ((n) => rows.lines.push({ points: [...go(f.inner), ...go([f.inner[0] - n[0] * found.set.gap!, f.inner[1] - n[1] * found.set.gap!])], closed: false }))(s[r.run.parts.find((p) => r.frames[i]!.at <= p.at + p.long + 1e-6)!.side]!.n))(r.frames[i]!);
        }
        for (const x2 of lost) {
          const [p, q] = x2.ends.map(go) as [P2, P2];
          const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
          for (const o of [0.16 * t, -0.16 * t]) ((a, b) => bold.lines.push({ points: [p[0] + a, p[1] + b, q[0] + a, q[1] + b], closed: false }))((-(q[1] - p[1]) / len) * o, ((q[0] - p[0]) / len) * o);
        }
        for (const f of found.faces.filter((y) => y.level === level)) {
          const r = this.runs(f).reduce((a, b) => (b.run.long > a.run.long ? b : a));
          const mid = r.frames[Math.floor((r.frames.length - 1) / 2)]!;
          const c = go(mid.outer);
          const way: P2 = [(mid.outer[0] - mid.inner[0]) / found.set.deep!, (mid.outer[1] - mid.inner[1]) / found.set.deep!];
          const text = f.off ? `${f.no} ${uiText('세우지 않음')}` : String(f.no);
          const w = pen.wide(text) / 2;
          tags.put(text, c, [1.2, 2.2, 3.2, -2.4].map((d): [number, number] => [c[0] + way[0] * (d + w * Math.abs(way[0])) * t, c[1] + way[1] * (d + 0.3) * t]), true);
        }
        legend.forEach((text, i) => {
          const y = base - (1.1 + 1.7 * i) * t;
          if (text === uiText('비계의 기둥')) rows.lines.push(square([x + 1.1 * t, y], 0.12 * t));
          else if (text === uiText('벽에 묶는 자리')) rows.lines.push({ points: [x + 0.4 * t, y, x + 1.8 * t, y], closed: false });
          else bold.lines.push(...[0.16 * t, -0.16 * t].map((o) => ({ points: [x, y + o, x + 2.2 * t, y + o], closed: false })));
          rows.texts.push({ text, x: x + 3 * t + (pen.wide(text) * t) / 2, y, height: t, width: pen.wide(text) * t, left: true });
        });
        sheet.signs!.push(thin, rows, bold);
      },
    };
  }
  /** 면 하나를 펼친 입면: 바깥에서 본 대로 왼쪽에서 오른쪽으로 */
  private front(f: ScafFace, pen: Lettering): KindCell['art'] {
    const { id, found } = this;
    const t = DIM * pen.size;
    const lift = found.set.lift!;
    const runs = this.runs(f);
    const SPACE = 2 * t;
    const wide = runs.reduce((s, r) => s + r.run.long, 0) + SPACE * (runs.length - 1);
    const low = runs.reduce((m, r) => Math.min(m, r.datum), Infinity);
    const top = runs.reduce((m, r) => Math.max(m, ...r.bays.map((b) => r.datum + b.k1 * lift)), -Infinity);
    const gaps = found.gaps.filter((g) => found.faces[g.face] === f);
    const side = 5 * t;
    const bare = runs.some((r) => r.bare.length);
    const words = uiText('꺾은선: 넣은 간격보다 크게 빈 데');
    return {
      wide: Math.max(wide + 2 * side, bare ? (pen.wide(words) + 3.4) * t : 0), high: top - low + 1.6 * t, below: (bare ? 4.1 : 2.4) * t, over: 0,
      draw: (sheet, x, base, room): void => {
        const thin: Sign = { id, layer: 'IfcBuildingElementProxy', lines: [], texts: [] };
        const wall: Sign = { id, layer: LAYER, lines: [], texts: [] };
        const bold: Sign = { id, layer: 'IfcSlab', lines: [], texts: [], bold: true };
        const text = (to: Sign, s: string, cx: number, cy: number): void => void to.texts.push({ text: s, x: cx, y: cy, height: t, width: pen.wide(s) * t });
        const y = (z: number): number => base + 0.8 * t + z - low;
        let left = x + (room - wide) / 2;
        for (const r of runs) {
          const line = (to: Sign, a: number, za: number, b: number, zb: number): void => void to.lines.push({ points: [left + a, y(za), left + b, y(zb)], closed: false });
          const z = (k: number): number => r.datum + k * lift;
          r.frames.forEach((p, i) => line(thin, p.at, this.foot(r, i), p.at, z(p.k1)));
          if (r.run.round) line(thin, r.run.long, z(r.frames[0]!.k0), r.run.long, z(r.frames[0]!.k1));
          r.bays.forEach((b, i) => {
            for (let k = b.k0 + 1; k <= b.k1; k++) line(thin, b.from, z(k), b.to, z(k));
            // 발판은 굵게
            if (found.set.plank) for (let k = b.k1; k > b.k0; k -= found.set.plank) line(bold, b.from + 0.1, z(k), b.to - 0.1, z(k));
            // 딛는 데와 벽의 꼭대기
            line(bold, b.from, b.low, b.to, b.low);
            line(wall, b.from, b.top, b.to, b.top);
            const next = r.bays[i + 1];
            if (next && Math.abs(next.top - b.top) > 1e-3) line(wall, b.to, b.top, b.to, next.top);
          });
          for (const q of r.ties) this.mark(thin, q, left + r.frames[q.frame]!.at, y(q.at[2]), 0.28 * t);
          // 넣은 간격보다 크게 빈 데는 꺾은선으로: 색이 아니라 꼴로 갈린다
          for (const b of r.bare) {
            const [p, q] = [r.frames[b.frame]!.at, r.frames[b.to]!.at].map((v, i) => left + (i && b.way === 'side' && v <= r.frames[b.frame]!.at ? r.run.long : v)) as [number, number];
            bold.lines.push({ points: zigzag([p, y(b.low)], [b.way === 'side' ? q : p, y(b.high)], 0.24 * t), closed: false });
          }
          for (const g of gaps.filter((v) => found.runs[v.run] === r)) {
            const ends = g.ends.map((p) => this.along(r, p)).sort((a, b) => a - b) as [number, number];
            const up = g.z + 2.1;
            wall.lines.push({ points: [left + ends[0], y(g.z), left + ends[1], y(g.z), left + ends[1], y(up), left + ends[0], y(up)], closed: true }, { points: [left + ends[0], y(g.z), left + ends[1], y(up)], closed: false });
          }
          text(thin, `${this.long(r.run.long)} ${this.unit.long} (${fmtCount(r.bays.length)} × ${this.at(r.run.long / r.bays.length)})`, left + r.run.long / 2, base - 1 * t);
          left += r.run.long + SPACE;
        }
        if (bare) {
          const [cx, cy] = [x + room / 2 - (pen.wide(words) * t) / 2, base - 2.7 * t];
          bold.lines.push({ points: zigzag([cx - 1.4 * t, cy], [cx + 0.6 * t, cy], 0.24 * t), closed: false });
          text(thin, words, x + room / 2 + 1.2 * t, cy);
        }
        const from = x + (room - wide) / 2;
        for (const v of [low, runs.reduce((m, r) => Math.max(m, ...r.bays.map((b) => b.top)), -Infinity), top]) ((s) => thin.texts.some((q) => Math.abs(q.y - y(v)) < 1.1 * t && q.x < from) || thin.texts.push({ text: s, x: from - 0.6 * t - (pen.wide(s) * t) / 2, y: y(v), height: t, width: pen.wide(s) * t }))(this.high(v));
        sheet.signs!.push(wall, thin, bold);
      },
    };
  }
  /** 줄기의 잰 길이에서 점이 놓인 자리 */
  private along(r: ScafRun, p: P2): number {
    const { sides } = this.found.levels[r.level]!;
    const own = r.run.parts.map((q) => ((s) => ({ q, at: (p[0] - s.a[0]) * s.u[0] + (p[1] - s.a[1]) * s.u[1], off: Math.abs((p[0] - s.a[0]) * s.n[0] + (p[1] - s.a[1]) * s.n[1]) }))(sides[q.side]!)).sort((a, b) => Math.abs(a.off - this.found.set.deep!) - Math.abs(b.off - this.found.set.deep!))[0]!;
    return Math.min(r.run.long, Math.max(0, own.q.at + own.at - own.q.from));
  }
  private mark(to: Sign, { kind }: ScafTie, x: number, y: number, r: number): void {
    if (kind === 'pane') to.lines.push({ points: [x - r, y - r, x + r, y + r], closed: false }, { points: [x - r, y + r, x + r, y - r], closed: false });
    else {
      to.lines.push({ points: [x - r, y - r, x + r, y - r, x + r, y + r, x - r, y + r], closed: true });
      if (kind === 'wall') for (const k of [-0.5, 0, 0.5]) to.lines.push({ points: [x - r, y + k * r, x + r, y + k * r], closed: false });
    }
  }
  width(pen: Lettering): number {
    return widthFor(this.cells(pen, { w: Infinity, h: Infinity }), pen);
  }
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    yield;
    return layCells(this.cells(pen, room), { id: this.id, layer: LAYER, notes: this.notes() }, this.toMetre, pen, room);
  }
  /** CSV: 면 · 칸 · 묶음 · 세우지 못하는 면 · 비울 데마다 한 줄 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const { unit, found } = this;
    const digits = Math.max(2, coordDecimals(unit.m));
    const len = (v: number | undefined): number | null => (v === undefined ? null : Number((v / unit.m).toFixed(Math.min(4, digits + 1))));
    const sq = (v: number): number => Number((v / unit.m ** 2).toFixed(3));
    const z = (v: number): number | null => len(v - found.site.zero);
    const at = ([x, y]: P2, h: number): (number | null)[] => [len(x + this.shift[0]), len(y + this.shift[1]), z(h)];
    const [m, a] = [` (${unit.long})`, ` (${unit.long}²)`];
    const none = (k: number): null[] => new Array<null>(k).fill(null);
    const sums = (s: ScafSum): (number | null)[] => [len(s.outer), len(s.inner), sq(s.area), s.posts, len(s.postLong), s.ledgers, len(s.ledgerLong), s.transoms, s.planks, sq(s.plankArea), s.ties];
    const { days, rooms } = found;
    const more = days || rooms ? 8 : 0;
    const rows: (string | number | null)[][] = [
      [u('구분'), u('면'), u('칸'), u('딛는 데'), u('밑') + m, u('꼭대기') + m, u('올라갈 높이') + m, u('비계의 단 수'), u('바깥 줄의 길이') + m, u('안쪽 줄의 길이') + m, u('비계의 넓이') + a, u('기둥의 수'), u('기둥의 길이') + m, u('띠장의 수'), u('띠장의 길이') + m, u('장선의 수'), u('발판을 까는 칸'), u('발판의 넓이') + a, u('묶음의 수'), u('맨 위에 묶이지 않고 남는 높이') + m, u('비고'), `X${m}`, `Y${m}`, `Z${m}`],
      ...this.faces.map((f): (string | number | null)[] => [u('면'), f.no, null, this.base(found.levels[f.level]!), z(f.low), z(f.top), null, this.lifts(f), ...sums(f.sum), len(this.leftOf(f)), this.remarks(f).join(' · '), ...at(f.at, f.low)]),
      [u('합계'), ...none(7), ...sums(found.sum), ...none(5)],
      ...this.faces.flatMap((f) => this.runs(f).flatMap((r) => r.bays.map((b, i): (string | number | null)[] => [u('칸'), f.no, i + 1, null, z(b.low), z(b.top), z(b.need), b.k1 - b.k0, len(b.outer), len(b.inner), sq(b.outer * (b.need - b.low)), ...none(9), null, ...at(r.frames[i]!.outer, b.low)]))),
      ...this.faces.flatMap((f) => this.runs(f).flatMap((r) => r.ties.map((q): (string | number | null)[] => [u('벽에 묶는 자리'), f.no, q.frame + 1, ...none(17), q.kind === 'wall' ? u('벽') : q.kind === 'pane' ? u('창 · 문 · 유리벽에 걸림') : u('닿는 벽이 없음'), ...at([q.at[0], q.at[1]], q.at[2])]))),
      ...this.faces.flatMap((f) => this.runs(f).flatMap((r) => r.bare.map((b): (string | number | null)[] => [u('넣은 간격보다 크게 빈 데'), f.no, b.frame + 1, null, z(b.low), z(b.high), ...none(13), b.way === 'top' ? len(b.long) : null, `${this.bareName(b.way)} ${this.long(b.long)} ${unit.long} · ${u('넣은 간격')} ${this.at(this.limit(b.way))} ${unit.long}`, ...at(r.frames[b.frame]!.inner, b.low)]))),
      ...found.lost.map((l): (string | number | null)[] => [u('세우지 못하는 면'), ...none(3), z(l.z), z(l.top), null, null, len(l.long), ...none(11), this.lostName(l), ...at(l.ends[0], l.z)]),
      ...this.live(found.gaps).map((g): (string | number | null)[] => [u('비울 데'), found.faces[g.face]!.no, null, null, z(g.z), null, null, null, len(g.wide), ...none(11), this.gapName(g), ...at(g.ends[0], g.z)]),
      ...this.live(found.aways).map((x): (string | number | null)[] => [u('벽에서 멀어진 데'), found.faces[x.face]!.no, null, x.floor.name, null, null, null, null, len(x.long), ...none(11), [this.farOf(x), x.by === undefined ? '' : this.who(x.by)].filter(Boolean).join(' · '), ...none(3)]),
    ];
    if (!more) return rows;
    return [[...rows[0]!, ...dayHeads(this)], ...rows.slice(1).map((r) => [...r, ...none(more)]), ...dayRows(days, rooms, this, rows[0]!.length, { lifts: 7, long: 8, area: 10, posts: 11, postLong: 12, plank: 17, told: 20 })];
  }
  /** 기둥이 땅에 닿는 높이: 밑의 단이 땅에 묻힌 데는 땅까지만 그린다 */
  private foot(r: ScafRun, i: number, k0 = r.frames[i]!.k0): number {
    return Math.max(r.datum + k0 * this.found.set.lift!, Math.min(...[r.bays[i - 1], r.bays[i]].flatMap((b) => (b ? [b.low] : []))));
  }
  /** 모형에 얹을 선: 기둥과 띠장과 장선. cuts가 있으면 면마다 그 높이까지만 선 것이다(132차). 안쪽 비계는 둘레와 발판의 높이 */
  wires(faces: readonly ScafFace[], lost: readonly ScafLost[] = [], cuts?: ReadonlyMap<number, number>, rooms: readonly ScafRoom[] = []): Pick<LineSet3d, 'origin' | 'positions'> | null {
    const lift = this.found.set.lift!;
    const all: number[][] = [];
    for (const r of faces.flatMap((f) => this.runs(f))) {
      const z = (k: number): number => r.datum + k * lift;
      const cut = cuts ? (cuts.get(r.face) ?? -Infinity) : Infinity;
      const bays = baysTo(this.found, r, cut);
      const ks = framesTo(r, bays);
      r.frames.forEach((f, i) => {
        const { k0, k1 } = ks[i]!;
        if (k1 <= k0) return;
        for (const p of [f.inner, f.outer]) all.push([...p, this.foot(r, i, k0)], [...p, z(k1)]);
        for (let k = k0 + 1; k <= k1; k++) all.push([...f.inner, z(k)], [...f.outer, z(k)]);
        const b = bays[i];
        const next = r.frames[i + 1] ?? (r.run.round ? r.frames[0] : undefined);
        if (b && next) for (let k = b.k0 + 1; k <= b.k1; k++) for (const e of ['inner', 'outer'] as const) all.push([...f[e], z(k)], [...next[e], z(k)]);
      });
    }
    for (const { why, rings, base, top } of rooms) if (!why) for (const ring of rings) ring.forEach((p, i) => ((q) => all.push([...p, base], [...q, base], [...p, top], [...q, top], [...p, base], [...p, top]))(ring[(i + 1) % ring.length]!));
    for (const l of lost) for (const h of [l.z, l.top]) all.push([...l.ends[0], h], [...l.ends[1], h]);
    for (const l of lost) for (const p of l.ends) all.push([...p, l.z], [...p, l.top]);
    const [origin] = all as [[number, number, number]?];
    return origin ? { origin: [...origin], positions: Float32Array.from(all.flatMap((p) => p.map((v, i) => v - origin[i]!))) } : null;
  }
}
