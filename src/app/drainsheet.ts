/**
 * 배수관의 물매와 고이는 자리의 표와 그림(120차, 순수 — DOM 없음): 관마다의 물매, 이음의 턱, 고이는 자리, 이어진 관들, 떨어진 끝, 층마다의 평면, 나가는 끝까지의 종단면. 모으는 것은 drainjobs.ts, 셈은 draingauge.ts, 넣은 값은 drainbook.ts, 칸은 kindcell.ts와 thermsheet.ts tableCells.
 *
 * - 번호: 관은 P1(이어진 것마다, 나가는 끝에서 가까운 것부터), 턱은 S1, 고이는 자리는 W1
 * - 평면: 그 층의 벽과 관의 둘레, 물이 가는 쪽의 화살표, 번호와 물매. 걸린 관은 굵게 긋는다. 걸리지 않은 관의 글은 관의 길이 안에 들 때만 적는다(모두 표에 있다). 걸린 관의 글은 멀리라도 빈 데를 찾아 지시선으로 잇는다. 입상관은 동그라미다
 * - 종단면: 이어진 것마다 가장 먼 데에서 나가는 끝까지 한 줄, 거기 들지 않은 걸린 것이 있으면 그것을 지나는 줄을 더한다. 높이는 키워 그리고 그 배수를 적는다. 가로는 글이 들게 늘이거나 줄여 길이의 비와 다르다. 입상관은 끊어 그린다
 * - 적힌 것과의 견줌(121차): 포트에 적힌 흐르는 쪽과 적힌 물매를 형상에서 낸 것 곁에 둔다. 적힌 것이 없으면 견주지 않았다고만 말한다. 다르다고 어느 쪽이 맞는지 말하지 않는다
 * - 바닥 위로 드러난 가는 관(121차 — drainlow.ts)은 계통을 고르지 않아도 적는다. 번호는 L1(열린 바닥을 지나는 것부터)
 * - 길이와 높이는 파일의 길이 단위로 적고, 관저의 높이는 파일의 높이(0)와 그 층의 바닥에서 잰 것 둘이다. 넣은 물매와 견줄 뿐이고 규정에 맞는지는 말하지 않는다
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import { DIM } from './chains';
import { plaque } from './climbmarks';
import { percent } from './drainbook';
import { type DrainPond, type DrainRun, type DrainStep, gradient, judge, LEAST, pathFrom, type V3 } from './draingauge';
import type { DrainsFound, DrainTube } from './drainjobs';
import type { LowKind, LowSpan } from './drainlow';
import { coordDecimals } from './dxf';
import { isFoot, sayer, type Say } from './footinch';
import { fmtCount, fmtNum } from './format';
import type { JoineryFloor } from './joinery';
import { layCells, widthFor, type Cell, type Room } from './joinerysheet';
import { kindCell, type KindCell } from './kindcell';
import { loopsIn } from './planarea';
import type { Paced, PlanCut, PlanLine } from './plancut';
import type { Lettering } from './roomtext';
import { uiText } from './screen';
import { clipped, PlanTags } from './plantags';
import { type Box, boxOf } from './shelf';
import { tableCells, type Table } from './thermsheet';

const LAYER = 'IfcPipeSegment';
export type DrainVerdict = 'back' | 'rise' | 'flat' | 'short' | 'over' | 'fine' | 'free' | 'steep' | 'trap';
export const DRAIN_WORDS: Readonly<Record<DrainVerdict, string>> = { back: '거꾸로 기욺', rise: '입상관을 거슬러 올라감', flat: '평평함', short: '넣은 물매보다 덜 기욺', over: '넣은 물매보다 더 기욺', fine: '넣은 물매 안', free: '흘러내림', steep: '입상관', trap: '트랩' };
const BAD: readonly DrainVerdict[] = ['back', 'rise', 'flat', 'short', 'over'];
export const LOW_WORDS: Readonly<Record<LowKind, string>> = { open: '열린 바닥을 지남', under: '기구나 가구의 밑', wall: '벽에 붙음' };
/** 파일에 적힌 것과의 견줌(121차). way는 흐르는 쪽, slope는 적힌 물매 */
export interface DrainSaid {
  way?: 'same' | 'against' | 'odd' | 'lost';
  slope?: ReturnType<typeof gradient>;
  /** 하나라도 형상과 다르다 */
  off: boolean;
}

export interface DrainLine {
  no: string;
  run: DrainRun;
  tube: DrainTube;
  verdict: DrainVerdict;
  bad: boolean;
  /** 있어야 하는 물매(넣은 줄이 있을 때) */
  need?: number;
  net: number;
  said?: DrainSaid;
}
interface Spot<T> {
  no: string;
  of: T;
  floor: JoineryFloor | null;
}

export class DrainBoard {
  readonly lines: DrainLine[];
  readonly steps: Spot<DrainStep>[];
  readonly ponds: Spot<DrainPond>[];
  /** 바닥 위로 드러난 가는 관들(121차) */
  readonly lows: (LowSpan & { no: string })[];
  readonly counts: { tubes: number; nets: number; bad: number; kinds: Partial<Record<DrainVerdict, number>>; steps: number; ponds: number; deepest: number; traps: number; loose: number; vague: number; lost: number; /** 흐르는 쪽과 물매가 적힌 관의 수와 그 가운데 다른 것 */ ways: number; against: number; odd: number; adrift: number; slopes: number; off: number; share: number };
  readonly say: Say;
  private readonly unit: { name: string; toMetre: number };
  /** 장면 좌표에 더하면 파일의 좌표(m)가 되는 것 */
  shift: readonly [number, number, number] = [0, 0, 0];
  constructor(readonly found: DrainsFound, unit: ModelIndexData['lengthUnit']) {
    const k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1;
    this.unit = { name: unit.name, toMetre: k };
    const words = sayer(k, Math.max(0, coordDecimals(k) - 1));
    this.say = (row, total) => words(row.map((v) => v / k), total === undefined ? total : total / k);
    const { solved, tubes, least, set } = found;
    const { nodes = [], runs = [], steps = [], ponds = [], nets = [], loose = [] } = solved ?? {};
    const low = nets.map((n) => n.pipes.reduce((m, p) => Math.min(m, tubes[p]!.floor?.z ?? Infinity), Infinity));
    const sorted = [...runs].sort((a, b) => ((p, q) => low[p]! - low[q]! || p - q || nodes[a.to]!.dist - nodes[b.to]!.dist || a.pipe - b.pipe)(nodes[a.from]!.net, nodes[b.from]!.net));
    this.lines = sorted.map((run, i): DrainLine => {
      // 입상관과 트랩은 물매를 따지지 않는다
      const need = run.trap || run.state === 'steep' || run.state === 'rise' ? undefined : least[run.pipe]?.slope;
      const odd = judge(run, need, set.most);
      const verdict: DrainVerdict = run.trap ? 'trap' : run.state !== 'fall' ? run.state : (odd ?? (need !== undefined || set.most !== undefined ? 'fine' : 'free'));
      const tube = tubes[run.pipe]!;
      const { to, slope } = tube.said ?? {};
      const way = to === undefined ? undefined : typeof to === 'string' ? to : to === (nodes[run.to]!.s > nodes[run.from]!.s ? 1 : 0) ? ('same' as const) : ('against' as const);
      const told = slope === undefined || run.trap || run.state === 'steep' || run.state === 'rise' ? undefined : gradient(run, slope);
      const said: DrainSaid | undefined = way || told ? { ...(way ? { way } : {}), ...(told ? { slope: told } : {}), off: way === 'against' || way === 'odd' || !!told?.off } : undefined;
      return { no: `P${i + 1}`, run, tube, verdict, bad: BAD.includes(verdict), ...(need === undefined ? {} : { need }), net: nodes[run.from]!.net, ...(said ? { said } : {}) };
    });
    this.lows = (found.lows?.spans ?? []).map((s, i) => ({ ...s, no: `L${i + 1}` }));
    const spots = <T>(l: readonly T[], sign: string, at: (x: T) => number, size: (x: T) => number): Spot<T>[] => l.map((of) => ({ of, floor: tubes[nodes[at(of)]!.pipe]!.floor })).sort((a, b) => (a.floor?.z ?? Infinity) - (b.floor?.z ?? Infinity) || size(b.of) - size(a.of)).map((s, i) => ({ no: `${sign}${i + 1}`, ...s }));
    this.steps = spots(steps, 'S', (s) => s.from, (s) => s.rise);
    this.ponds = spots(ponds.filter((p) => !p.trap), 'W', (p) => p.at, (p) => p.depth);
    const kinds: Partial<Record<DrainVerdict, number>> = {};
    for (const l of this.lines) kinds[l.verdict] = (kinds[l.verdict] ?? 0) + 1;
    this.counts = { tubes: tubes.length, nets: nets.length, bad: this.lines.filter((l) => l.bad).length, kinds, steps: steps.length, ponds: this.ponds.length, deepest: this.ponds.reduce((m, p) => Math.max(m, p.of.depth), 0), traps: ponds.length - this.ponds.length, loose: loose.length, vague: nets.filter((n) => n.vague).length, lost: nets.filter((n) => n.lost).length,
      ...((of) => ({ ways: of('same') + of('against') + of('odd'), against: of('against'), odd: of('odd'), adrift: of('lost') }))((w: DrainSaid['way']) => this.lines.filter((l) => l.said?.way === w).length),
      ...((l) => ({ slopes: l.length, off: l.filter((s) => s.off).length, share: l.filter((s) => s.share).length }))(this.lines.flatMap((l) => l.said?.slope ?? [])) };
  }
  one(v: number): string {
    return this.say([v])[0]!;
  }
  /** 단위를 붙인 길이 */
  long(v: number): string {
    return isFoot(this.unit.toMetre) ? this.one(v) : `${this.one(v)} ${this.unit.name}`;
  }
  private get measure(): string {
    return isFoot(this.unit.toMetre) ? 'ft-in' : this.unit.name;
  }
  /** 위에서 본 길이. 입상관은 관을 따라 잰 길이다 */
  length({ run: { run, fall, state } }: Pick<DrainLine, 'run'>): number {
    return state === 'steep' || state === 'rise' ? Math.hypot(run, fall) : run;
  }
  /** 물매의 글: 내려가는 것이 양수다. 입상관에는 없다 */
  slope({ run: { run, fall, state } }: Pick<DrainLine, 'run'>): string {
    return state === 'steep' || state === 'rise' || !(run > 0) ? '' : `${percent(fall / run)}%`;
  }
  private ratio({ run: { run, fall, state } }: Pick<DrainLine, 'run'>): string {
    return state === 'fall' && run / fall < 9999.5 ? `1:${fmtNum(Math.round(run / fall))}` : '';
  }
  /** 「Ø114 (100)」: 잰 겉지름과 적힌 호칭 */
  size({ round, wide, pipe, size, told }: DrainTube): string {
    const own = round ? `Ø${this.one(2 * pipe.outer)}` : `${this.one(wide)}×${this.one(2 * pipe.outer)}`;
    return told && Math.abs(size - 2 * pipe.outer) > 1e-3 ? `${own} (${this.one(size)})` : own;
  }
  /** 관저의 높이: 파일의 0에서와, 그 관의 층의 바닥에서 */
  private bed(node: number): [string, string] {
    const { z, pipe } = this.found.solved!.nodes[node]!;
    const floor = this.found.tubes[pipe]!.floor;
    return [this.one(z + this.shift[2]), floor ? this.one(z - floor.z) : ''];
  }
  /** 그 자리의 관의 번호 */
  private at(node: number): string {
    const { pipe } = this.found.solved!.nodes[node]!;
    return this.lines.find((l) => l.run.pipe === pipe && (l.run.from === node || l.run.to === node))?.no ?? this.lines.find((l) => l.run.pipe === pipe)?.no ?? '';
  }
  systemName(name: string): string {
    return name || uiText('계통 없음');
  }
  verdict({ verdict }: Pick<DrainLine, 'verdict'>): string {
    return uiText(DRAIN_WORDS[verdict]);
  }
  /** 「길이 2,000 mm · 내려간 높이 −30 mm · 물매 −1.5% · 있어야 하는 물매 2%」 */
  told(l: DrainLine): string {
    const s = this.slope(l);
    return [`${uiText('길이')} ${this.long(this.length(l))}`, `${uiText('내려간 높이')} ${this.long(l.run.fall)}`, ...(s ? [`${uiText('물매')} ${s}`] : []), ...(l.verdict === 'over' ? [`${uiText('가장 큰 물매')} ${percent(this.found.set.most!)}%`] : l.need === undefined ? [] : [`${uiText('있어야 하는 물매')} ${percent(l.need)}%`])].join(' · ');
  }
  /** 적힌 흐르는 쪽을 형상에서 낸 것과 견준 말 */
  way({ said, run }: Pick<DrainLine, 'said' | 'run'>): string {
    const w = said?.way;
    return uiText(!w ? '-' : w === 'same' ? '형상과 같음' : w === 'odd' ? '포트마다 다른 쪽을 말함' : w === 'lost' ? '어느 끝의 포트인지 모름' : run.state === 'back' || run.state === 'rise' ? '반대(적힌 쪽으로는 내려감)' : run.state === 'flat' ? '반대' : '반대(적힌 쪽으로는 올라감)');
  }
  private gradient({ said }: Pick<DrainLine, 'said'>): string {
    return said?.slope ? `${percent(said.slope.slope)}%` : '-';
  }
  toldSaid(l: DrainLine): string {
    return [...(l.said!.way === 'against' || l.said!.way === 'odd' ? [`${uiText('적힌 흐르는 쪽')}: ${this.way(l)}`] : []), ...(l.said!.slope?.off ? [`${uiText('적힌 물매')} ${this.gradient(l)}`, `${uiText('잰 물매')} ${this.slope(l)}`] : [])].join(' · ');
  }
  toldLow({ long, lo, hi, tube }: LowSpan): string {
    return `${uiText('지름')} ${this.size(tube)} · ${uiText('길이')} ${this.long(long)} · ${uiText('바닥에서 관의 밑까지')} ${this.range(lo, hi)}`;
  }
  private range(lo: number, hi: number): string {
    return hi - lo > LEAST ? `${this.one(lo)} ~ ${this.long(hi)}` : this.long(lo);
  }
  toldStep({ from, to, rise }: DrainStep): string {
    return `${this.at(from)} → ${this.at(to)} · ${uiText('올라간 높이')} ${this.long(rise)}`;
  }
  toldPond({ depth, long, pipes }: DrainPond): string {
    return `${uiText('고인 깊이')} ${this.long(depth)} · ${uiText('길이')} ${this.long(long)} · ${this.names(pipes)}`;
  }
  private names(pipes: readonly number[]): string {
    return this.lines.filter((l) => pipes.includes(l.run.pipe)).map((l) => l.no).join(', ');
  }
  /** 바닥까지 물로 차서 공기가 지나지 못하는 웅덩이 */
  private brim(p: DrainPond): boolean {
    const { outer, inner } = this.found.tubes[this.found.solved!.nodes[p.at]!.pipe]!.pipe;
    return p.depth >= 2 * (inner ?? outer) - LEAST;
  }

  notes(): string[] {
    const u = uiText;
    const { found, counts: c } = this;
    const { set, solved, site } = found;
    const known = solved?.known ?? { port: 0, fitting: 0, touch: 0 };
    const gaps = solved?.gaps ?? [];
    const rough = solved?.nets.filter((n) => !n.inner).length ?? 0;
    const lows = found.lows;
    const low = !lows ? [u('바닥과 벽을 읽지 못해 바닥 위로 드러난 가는 관은 찾지 않았습니다.')] : [
      u(`지름 ${this.long(lows.set.d)}까지의 관 ${fmtCount(lows.seen)}개 가운데 밑이 바닥에서 ${this.long(lows.set.h)} 안을 지나는 토막을 적었습니다. 벽에서 ${this.long(lows.set.wall)} 안이면 벽에 붙은 것으로 보았습니다.`),
      ...(lows.lost ? [u(`밑에서 바닥을 찾지 못한 가는 관 ${fmtCount(lows.lost)}개는 드러났는지 알 수 없습니다.`)] : []),
    ];
    if (!solved) return [u('볼 계통을 고르지 않아 물매는 재지 않았습니다.'), ...low, ...(site.files.length ? [`${u('해석 기능이 멈춰 넣지 못한 겹친 파일:')} ${site.files.join(' · ')}`] : [])];
    const why = (w: 'told' | 'name'): string => site.systems.filter((s) => s.why === w && found.systems.includes(s.name)).map((s) => this.systemName(s.name)).join(', ');
    return [
      u('관저는 관 안쪽 바닥의 높이입니다. 물이 가는 쪽은 그린 차례가 아니라 나가는 끝까지 이어진 길로 정했습니다. 어느 규정에 맞는지는 말하지 않습니다.'),
      set.least?.length ? `${u('넣은 가장 작은 물매:')} ${set.least.map((r) => `${r.d === undefined ? u('나머지') : u(`지름 ${this.long(r.d)}까지`)} ${percent(r.slope)}%`).join(' · ')}${set.most === undefined ? '' : ` · ${u('가장 큰 물매')} ${percent(set.most)}%`}` : u('있어야 하는 물매를 넣지 않아 재기만 했습니다.'),
      u('온 길이에서 0.2 mm도 내려가지 않거나 1/2000보다 덜 기운 관은 평평하다고 했습니다. 45°부터는 입상관이라 물매를 따지지 않았습니다. 1 mm보다 낮은 턱과 얕은 물은 적지 않았습니다.'),
      ...(rough ? [u(`두께를 모르는 관이 든 ${fmtCount(rough)}곳은 안쪽이 아니라 겉의 바닥으로 쟀습니다.`)] : []),
      ...(solved ? [`${u('이음을 안 법:')} ${u('포트')} ${fmtCount(known.port)} · ${u('이음쇠')} ${fmtCount(known.fitting)} · ${u('끝이 닿음')} ${fmtCount(known.touch)}${gaps.length ? ` · ${u('벌어진 끝')} ${fmtCount(gaps.length)} (${u('가장 넓은 것')} ${this.long(gaps.reduce((m, v) => Math.max(m, v), 0))})` : ''}`] : []),
      ...(why('told') ? [`${u('파일에 적힌 갈래로 고른 계통:')} ${why('told')}`] : []),
      ...(why('name') ? [`${u('이름으로 짐작해 고른 계통:')} ${why('name')}`] : []),
      ...(c.vague ? [u(`가장 낮은 끝이 둘 이상이라 나가는 끝을 알 수 없는 것이 ${fmtCount(c.vague)}곳 있습니다. 흐르는 쪽은 그 가운데 하나로 본 것입니다.`)] : []),
      ...(c.traps ? [u(`내려갔다 바로 올라오는 짧은 자리 ${fmtCount(c.traps)}곳은 트랩으로 보고 고인 것으로 세지 않았습니다.`)] : []),
      ...(found.bent ? [u(`굽은 관 ${fmtCount(found.bent)}개는 이음으로만 보고 물매를 재지 않았습니다.`)] : []),
      ...(found.mute ? [u(`두 끝을 재지 못한 관 ${fmtCount(found.mute)}개는 넣지 못했습니다.`)] : []),
      ...(found.skipped ? [u(`빼는 말로 뺀 관 ${fmtCount(found.skipped)}개`)] : []),
      ...(c.ways || c.slopes || c.adrift ? [
        u(c.ways ? `포트에 흐르는 쪽이 적힌 관 ${fmtCount(c.ways)}개 가운데 형상과 다른 것 ${fmtCount(c.against + c.odd)}개` : '흐르는 쪽이 적힌 관이 없어 흐르는 쪽은 견주지 않았습니다.'),
        u(c.slopes ? `물매가 적힌 관 ${fmtCount(c.slopes)}개 가운데 형상과 다른 것 ${fmtCount(c.off)}개` : '물매가 적힌 관이 없어 물매는 견주지 않았습니다.'),
      ] : [u('파일에 흐르는 쪽도 물매도 적혀 있지 않아 적힌 것과는 견주지 않았습니다.')]),
      ...(c.adrift ? [u(`흐르는 쪽이 적힌 포트가 어느 끝의 것인지 알 수 없는 관 ${fmtCount(c.adrift)}개는 견주지 않았습니다.`)] : []),
      ...((n) => (n ? [u(`관저의 높이가 적힌 관 ${fmtCount(n)}개는 형상의 것과 견주지 않았습니다. 명세(InvertElevation)는 사업에서 정한 기준 높이에서 잰다고만 하고, 그 기준이 어디인지와 관의 어느 끝인지는 정하지 않습니다. 적힌 값은 CSV에 있습니다.`)] : []))(this.lines.filter((l) => l.tube.said?.invert !== undefined).length),
      ...(c.share ? [u(`물매를 비가 아니라 %의 수로 적은 것으로 보고 읽은 관 ${fmtCount(c.share)}개`)] : []),
      ...low,
      ...(site.files.length ? [`${u('해석 기능이 멈춰 넣지 못한 겹친 파일:')} ${site.files.join(' · ')}`] : []),
    ];
  }

  /** 두 판을 견줄 때: 계통마다 결과의 수와, 층마다의 턱과 고이는 자리 */
  totals(): { key: string; name: string; text: string }[] {
    const count = <T>(l: readonly T[]): string => uiText(`${fmtCount(l.length)}곳`);
    const systems = [...new Set(this.lines.map((l) => l.tube.system))];
    const floors = [...new Map([...this.steps, ...this.ponds].map((s) => [s.floor?.name ?? '-', s.floor?.name ?? '-'])).keys()];
    return [
      ...systems.flatMap((system) => (Object.keys(DRAIN_WORDS) as DrainVerdict[]).flatMap((v) => ((own) => (own.length ? [{ key: `${system} ${v}`, name: `${this.systemName(system)} · ${uiText(DRAIN_WORDS[v])}`, text: `${count(own)}, ${this.long(own.reduce((s, l) => s + this.length(l), 0))}` }] : []))(this.lines.filter((l) => l.tube.system === system && l.verdict === v)))),
      ...floors.flatMap((f) => [
        ...((own) => (own.length ? [{ key: `${f} step`, name: `${f} · ${uiText('이음의 턱')}`, text: `${count(own)}, ${this.long(own.reduce((m, s) => Math.max(m, s.of.rise), 0))}` }] : []))(this.steps.filter((s) => (s.floor?.name ?? '-') === f)),
        ...((own) => (own.length ? [{ key: `${f} pond`, name: `${f} · ${uiText('고이는 자리')}`, text: `${count(own)}, ${uiText('고인 깊이')} ${this.long(own.reduce((m, s) => Math.max(m, s.of.depth), 0))}` }] : []))(this.ponds.filter((s) => (s.floor?.name ?? '-') === f)),
      ]),
      ...[...new Set(this.lows.map((l) => l.tube.floor?.name ?? '-'))].flatMap((f) => (Object.keys(LOW_WORDS) as LowKind[]).flatMap((k) => ((own) => (own.length ? [{ key: `${f} low ${k}`, name: `${f} · ${uiText('바닥 위로 드러난 가는 관')} · ${uiText(LOW_WORDS[k])}`, text: `${count(own)}, ${this.long(own.reduce((s, l) => s + l.long, 0))}` }] : []))(this.lows.filter((l) => l.kind === k && (l.tube.floor?.name ?? '-') === f)))),
      ...((own) => (own.length ? [{ key: 'said', name: uiText('파일에 적힌 것과 다른 관'), text: count(own) }] : []))(this.lines.filter((l) => l.said?.off)),
    ];
  }

  tables(): Table[] {
    const u = uiText;
    const m = ` (${this.measure})`;
    const { found } = this;
    const { solved, site } = found;
    const ranked = [...this.lines].sort((a, b) => Number(b.bad) - Number(a.bad));
    const netName = (i: number): string => `${i + 1}`;
    const apart = ranked.filter((l) => l.said?.off);
    return [
      ...(solved ? [{
        mark: u('배수관의 물매'), count: u(`모두 ${fmtCount(this.lines.length)}개`),
        heads: [u('번호'), u('층'), u('계통'), u('지름') + m, u('길이') + m, u('위의 관저') + m, u('아래의 관저') + m, u('층 바닥에서') + m, u('내려간 높이') + m, u('물매'), '1:n', u('있어야 하는 물매'), u('결과'), u('이름')],
        rows: ranked.map((l) => [l.no, l.tube.floor?.name ?? '', this.systemName(l.tube.system), this.size(l.tube), this.one(this.length(l)), this.bed(l.run.from)[0], ...((b) => [b[0], b[1]])(this.bed(l.run.to)), this.one(l.run.fall), this.slope(l) || '-', this.ratio(l), l.need === undefined ? '-' : `${percent(l.need)}%`, this.verdict(l), l.tube.name]),
      }] : []),
      ...(apart.length ? [{
        mark: u('파일에 적힌 것과 다른 관'), count: u(`모두 ${fmtCount(apart.length)}개`),
        heads: [u('번호'), u('층'), u('계통'), u('적힌 흐르는 쪽'), u('적힌 물매'), u('잰 물매'), u('결과'), u('이름')],
        rows: apart.map((l) => [l.no, l.tube.floor?.name ?? '', this.systemName(l.tube.system), this.way(l), this.gradient(l), this.slope(l) || '-', this.verdict(l), l.tube.name]),
      }] : []),
      ...(this.lows.length ? [{
        mark: u('바닥 위로 드러난 가는 관'), count: u(`모두 ${fmtCount(this.lows.length)}개`),
        heads: [u('번호'), u('층'), u('계통'), u('지름') + m, u('어디를'), u('길이') + m, u('바닥에서 관의 밑까지') + m, u('이름')],
        rows: this.lows.map((l) => [l.no, l.tube.floor?.name ?? '', this.systemName(l.tube.system), this.size(l.tube), u(LOW_WORDS[l.kind]), this.one(l.long), l.hi - l.lo > LEAST ? `${this.one(l.lo)} ~ ${this.one(l.hi)}` : this.one(l.lo), l.tube.name]),
      }] : []),
      ...(this.steps.length ? [{
        mark: u('이음에서 바닥이 올라간 턱'), count: u(`모두 ${fmtCount(this.steps.length)}개`),
        heads: [u('번호'), u('층'), u('위의 관'), u('아래의 관'), u('올라간 높이') + m, u('지름') + m],
        rows: this.steps.map(({ no, of, floor }) => [no, floor?.name ?? '', this.at(of.from), this.at(of.to), this.one(of.rise), [of.from, of.to].map((n) => this.size(found.tubes[solved!.nodes[n]!.pipe]!)).join(' → ')]),
      }] : []),
      ...(this.ponds.length ? [{
        mark: u('물이 고이는 자리'), count: u(`모두 ${fmtCount(this.ponds.length)}개`),
        heads: [u('번호'), u('층'), u('고인 깊이') + m, u('길이') + m, u('고이는 관'), u('넘어가는 자리'), u('비고')],
        rows: this.ponds.map(({ no, of, floor }) => [no, floor?.name ?? '', this.one(of.depth), this.one(of.long), this.names(of.pipes), this.at(of.sill), this.brim(of) ? u('관이 물로 가득 참') : '']),
      }] : []),
      ...(solved ? [{
        mark: u('이어진 관들'), count: u(`모두 ${fmtCount(solved.nets.length)}개`),
        heads: [u('묶음'), u('계통'), u('관의 수'), u('나가는 관'), u('나가는 끝의 관저') + m, u('걸린 관'), u('비고')],
        rows: solved.nets.map((n, i) => [netName(i), [...new Set(n.pipes.map((p) => this.systemName(found.tubes[p]!.system)))].join(', '), fmtCount(n.pipes.length), [...new Set(n.exits.map((e) => this.at(e)))].join(', '), n.exits.map((e) => this.bed(e)[0]).join(', '), fmtCount(this.lines.filter((l) => l.net === i && l.bad).length), [
          u(n.chosen ? '고른 끝' : '가장 낮은 끝'), ...(n.vague ? [u('가장 낮은 끝이 둘 이상')] : []), ...(n.lost ? [u('고른 나가는 끝까지 이어지지 않음')] : []), ...(n.loops ? [u(`고리 ${fmtCount(n.loops)}개`)] : []), ...(n.inner ? [] : [u('겉의 바닥으로 잼')]),
        ].join(' · ')]),
      }] : []),
      ...(solved?.loose.length ? [{
        mark: u('가까이 있지만 떨어진 끝'), count: u(`모두 ${fmtCount(solved.loose.length)}개`), heads: [u('배수관'), u('층'), u('앞에 있는 관'), u('떨어진 거리') + m],
        rows: solved.loose.map((l) => [this.at(l.node), found.tubes[solved.nodes[l.node]!.pipe]!.floor?.name ?? '', this.names([l.other]), this.one(l.gap)]),
      }] : []),
      {
        mark: u('파일의 배관 계통'), count: '', heads: [u('계통'), u('관의 수'), u('길이') + m, u('보았는지'), u('까닭')],
        rows: site.systems.map((s) => [this.systemName(s.name), fmtCount(s.count), this.one(s.long), u(found.systems.includes(s.name) ? '보았음' : '보지 않음'), u(found.set.systems && Object.hasOwn(found.set.systems, s.name) ? '직접 고름' : s.why === 'told' ? '파일에 적힌 갈래' : s.why === 'name' ? '이름으로 짐작함' : '배수라고 적혀 있지 않음')]),
      },
    ];
  }

  private get id(): ExpressId {
    return (this.found.tubes[0] ?? this.found.site.tubes[0]!).id;
  }
  private cells(pen: Lettering, room: Room): Cell[] {
    const { id } = this;
    const [first, ...rest] = this.tables().map((x) => tableCells([x], { id, layer: LAYER }, pen, room));
    const floors = [...new Map(this.lines.map((l) => [l.tube.floor?.key ?? '', l.tube.floor])).values()].sort((a, b) => (a?.z ?? Infinity) - (b?.z ?? Infinity));
    const base = { id, layer: LAYER, plate: (...at: Parameters<typeof plaque>) => plaque(...at), heads: [], lines: [] };
    const plans = floors.map((f) => ((own) => kindCell({ ...base, rows: [], mark: `${f?.name ?? uiText('층 없음')} ${uiText('배수 평면')}`, count: uiText(`배수관 ${fmtCount(own.length)}개`), art: this.plan(f, own, pen) }, pen))(this.lines.filter((l) => (l.tube.floor?.key ?? '') === (f?.key ?? ''))));
    const profiles = this.profiles(pen, room).map(({ mark, count, art, up }) => kindCell({ ...base, rows: [uiText(`높이는 ${up}배로 키웠고, 가로는 길이의 비와 다를 수 있습니다. 물은 왼쪽에서 오른쪽으로 흐릅니다.`)], mark, count, art }, pen));
    return [...first!, ...plans, ...profiles, ...rest.flat()];
  }

  /** 한 층의 평면 */
  private plan(floor: JoineryFloor | null, own: readonly DrainLine[], pen: Lettering): KindCell['art'] {
    const { id } = this;
    const t = DIM * pen.size;
    const nodes = this.found.solved!.nodes;
    const flat = (n: number): [number, number] => [nodes[n]!.at[0], nodes[n]!.at[1]];
    const steps = this.steps.filter((s) => (s.floor?.key ?? '') === (floor?.key ?? ''));
    const ponds = this.ponds.filter((s) => (s.floor?.key ?? '') === (floor?.key ?? ''));
    const [x0, y0, x1, y1] = boxOf(own.flatMap((l) => [...flat(l.run.from), ...flat(l.run.to)]));
    const pad = 5 * t;
    // 관의 둘레에서 멀리 있는 벽까지 넣으면 그림이 커진다: 관들의 상자에 걸친 벽만
    const walls = this.found.site.walls(floor).filter((s) => s.length && ((b) => b[0] < x1 + 1 && b[2] > x0 - 1 && b[1] < y1 + 1 && b[3] > y0 - 1)(boxOf(s)));
    const legend = [uiText('물이 가는 쪽'), uiText('걸린 관'), uiText('S 이음의 턱 · W 고이는 자리')] as const;
    return {
      wide: Math.max(x1 - x0 + 2 * pad, (3.4 + Math.max(...legend.map((s) => pen.wide(s)))) * t), high: y1 - y0 + 2 * pad, below: 5.4 * t, over: 0,
      draw: (sheet, x, base, room): void => {
        const [dx, dy] = [x + (room - (x1 - x0)) / 2 - x0, base + pad - y0];
        type Sign = NonNullable<PlanCut['signs']>[number];
        const frame: Box = [x0 + dx - pad, y0 + dy - pad, x1 + dx + pad, y1 + dy + pad];
        const wall: Sign = { id, layer: 'IfcWall', lines: walls.flatMap((s) => loopsIn(s).flatMap((p) => clipped(p, dx, dy, frame))), texts: [] };
        const thin: Sign = { id, layer: LAYER, lines: [], texts: [] };
        const bold: Sign = { id, layer: LAYER, lines: [], texts: [], bold: true };
        // 글끼리도, 글과 관도 겹치지 않게: 관은 토막토막 자리를 갖는다. 관이 촘촘해 그런 데가 없으면 글끼리만 본다
        const tags = new PlanTags(thin, frame, pen, t);
        for (const l of own) {
          const [[ax, ay], [bx, by]] = [flat(l.run.from), flat(l.run.to)] as const;
          const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / t));
          for (let i = 0; i <= n; i++) ((px, py) => tags.block([px - 0.2 * t, py - 0.2 * t, px + 0.2 * t, py + 0.2 * t]))(ax + ((bx - ax) * i) / n + dx, ay + ((by - ay) * i) / n + dy);
        }
        const arrow = (to: Sign, ax: number, ay: number, bx: number, by: number, at: number): void => {
          const l = Math.hypot(bx - ax, by - ay) || 1;
          const [ux, uy] = [(bx - ax) / l, (by - ay) / l];
          const [cx, cy] = [ax + (bx - ax) * at, ay + (by - ay) * at];
          for (const s of [1, -1]) to.lines.push({ points: [cx - ux * 0.8 * t + uy * s * 0.4 * t, cy - uy * 0.8 * t - ux * s * 0.4 * t, cx, cy], closed: false });
        };
        const around = (cx: number, cy: number, w: number, nx: number, ny: number, far = 2, pad = 0): [number, number][] => [0.5, 1.9, 3.3, 4.7, 6.1, 7.5, 8.9, 10.3, 11.7].slice(0, far).flatMap((d) => [1, -1].map((side): [number, number] => ((off) => [cx + nx * off, cy + ny * off])(side * (pad + d * t + (Math.abs(nx) * w + Math.abs(ny) * 1.2 * t) / 2))));
        // 걸린 것의 글부터 자리를 갖는다
        for (const l of [...own].sort((a, b) => Number(b.bad) - Number(a.bad))) {
          const [[ax, ay], [bx, by]] = [flat(l.run.from), flat(l.run.to)].map(([px, py]) => [px + dx, py + dy]) as [[number, number], [number, number]];
          const r = l.tube.wide / 2;
          const long = Math.hypot(bx - ax, by - ay);
          if (l.verdict === 'steep' || l.verdict === 'rise' || long < 1e-6) {
            (l.bad ? bold : thin).lines.push({ points: Array.from({ length: 16 }, (_, k) => [bx + Math.max(r, 0.5 * t) * Math.cos((k * Math.PI) / 8), by + Math.max(r, 0.5 * t) * Math.sin((k * Math.PI) / 8)]).flat(), closed: true });
            tags.put(l.no, [bx, by], [0, 1, 2, 3].flatMap((k) => around(bx, by, pen.wide(l.no) * t, Math.cos((k * Math.PI) / 4 + 0.8), Math.sin((k * Math.PI) / 4 + 0.8), l.bad ? 5 : 2, Math.max(r, 0.5 * t))), l.bad);
            continue;
          }
          const [ux, uy] = [(bx - ax) / long, (by - ay) / long];
          thin.lines.push({ points: [ax - uy * r, ay + ux * r, bx - uy * r, by + ux * r, bx + uy * r, by - ux * r, ax + uy * r, ay - ux * r], closed: true });
          if (l.bad) bold.lines.push({ points: [ax, ay, bx, by], closed: false });
          arrow(l.bad ? bold : thin, ax, ay, bx, by, 0.5);
          const text = [l.no, this.slope(l)].filter(Boolean).join(' ');
          const w = pen.wide(text) * t;
          if (l.bad || w <= Math.max(long, 3 * t)) tags.put(text, [(ax + bx) / 2, (ay + by) / 2], [0.5, 0.3, 0.7, 0.1, 0.9].flatMap((s) => around(ax + (bx - ax) * s, ay + (by - ay) * s, w, 0 - uy, ux, l.bad ? 9 : 1, r)).sort((p, q) => (l.bad ? Math.hypot(p[0] - (ax + bx) / 2, p[1] - (ay + by) / 2) - Math.hypot(q[0] - (ax + bx) / 2, q[1] - (ay + by) / 2) : 0)), l.bad);
        }
        for (const { no, of } of [...steps.map((s) => ({ no: s.no, of: s.of.from })), ...ponds.map((s) => ({ no: s.no, of: s.of.at }))]) {
          const [cx, cy] = ((p) => [p[0] + dx, p[1] + dy])(flat(of)) as [number, number];
          bold.lines.push(...[1, -1].map((s): PlanLine => ({ points: [cx - 0.5 * t, cy - 0.5 * t * s, cx + 0.5 * t, cy + 0.5 * t * s], closed: false })));
          tags.put(no, [cx, cy], [0, 1, 2, 3].flatMap((k) => around(cx, cy, pen.wide(no) * t, Math.cos((k * Math.PI) / 4 - 0.8), Math.sin((k * Math.PI) / 4 - 0.8), 5)).sort((p, q) => Math.hypot(p[0] - cx, p[1] - cy) - Math.hypot(q[0] - cx, q[1] - cy)), true);
        }
        const say = (text: string, y: number): void => void thin.texts.push({ text, x: x + 3 * t + (pen.wide(text) * t) / 2, y, height: t, width: pen.wide(text) * t, left: true });
        legend.forEach((text, i) => {
          const y = base - (1.1 + 1.7 * i) * t;
          if (i < 2) (i ? bold : thin).lines.push({ points: [x, y, x + 2.2 * t, y], closed: false }), arrow(i ? bold : thin, x, y, x + 2.2 * t, y, 0.7);
          say(text, y);
        });
        sheet.signs!.push(wall, thin, bold);
      },
    };
  }

  /** 종단면으로 낼 길들: 이어진 것마다 가장 먼 데에서, 그리고 거기 들지 않은 걸린 것마다 그것을 지나는 가장 먼 데에서 */
  routes(): { net: number; path: number[] }[] {
    const { solved } = this.found;
    if (!solved) return [];
    const { nodes, nets } = solved;
    // 자리마다 거기로 흘러드는 가장 먼 끝
    const top = nodes.map((_, i) => i);
    for (const i of nodes.map((_, k) => k).sort((a, b) => nodes[b]!.dist - nodes[a]!.dist)) {
      const { next } = nodes[i]!;
      if (next >= 0 && nodes[top[i]!]!.dist > nodes[top[next]!]!.dist) top[next] = top[i]!;
    }
    return nets.flatMap((net, k) => {
      const seen = new Set<number>();
      const own: { net: number; path: number[] }[] = [];
      const go = (i: number): void => {
        const path = pathFrom(nodes, top[i]!);
        for (const n of path) seen.add(n);
        own.push({ net: k, path });
      };
      const exit = net.exits.reduce((m, e) => (nodes[top[e]!]!.dist > nodes[top[m]!]!.dist ? e : m));
      // 관이 하나뿐이고 걸린 것도 없으면 표로 충분하다
      const must = [...this.lines.filter((l) => l.net === k && l.bad).map((l) => l.run.from), ...this.steps.filter((s) => nodes[s.of.from]!.net === k).map((s) => s.of.from), ...this.ponds.filter((s) => s.of.net === k).map((s) => s.of.at)];
      if (net.pipes.length > 1 || must.length) go(exit);
      for (const i of must) if (!seen.has(i)) go(i);
      return own;
    });
  }
  private profiles(pen: Lettering, room: Room): { mark: string; count: string; up: number; art: NonNullable<KindCell['art']> }[] {
    const { nodes, nets } = this.found.solved ?? { nodes: [], nets: [] };
    const { tubes } = this.found;
    const t = DIM * pen.size;
    const lead = Math.max(...[uiText('관과 물매'), uiText('관저'), uiText('층 바닥에서'), uiText('나가는 끝까지')].map((s) => pen.wide(s))) * t + 1.5 * t;
    interface Column { line: DrainLine | undefined; from: number; to: number; steep: boolean; wide: number; texts: [string, string, string][] }
    return this.routes().flatMap(({ net, path }, nth) => {
      const columns: Column[] = [];
      for (const n of path) ((last) => (last && nodes[last.to]!.pipe === nodes[n]!.pipe ? (last.to = n) : columns.push({ line: undefined, from: n, to: n, steep: false, wide: 0, texts: [] })))(columns.at(-1));
      const run = (a: number, b: number): number => Math.hypot(nodes[a]!.at[0] - nodes[b]!.at[0], nodes[a]!.at[1] - nodes[b]!.at[1]);
      const meters = path.map(() => 0);
      for (let i = path.length - 2; i >= 0; i--) meters[i] = meters[i + 1]! + run(path[i]!, path[i + 1]!);
      const left = new Map(path.map((n, i) => [n, meters[i]!]));
      const own = columns.filter((c) => c.from !== c.to);
      if (!own.length) return [];
      for (const c of own) {
        const { pipe } = nodes[c.from]!;
        c.line = this.lines.find((l) => l.run.pipe === pipe && l.net === net && Math.min(nodes[l.run.from]!.s, nodes[l.run.to]!.s) <= Math.min(nodes[c.from]!.s, nodes[c.to]!.s) && Math.max(nodes[l.run.from]!.s, nodes[l.run.to]!.s) >= Math.max(nodes[c.from]!.s, nodes[c.to]!.s));
        c.steep = c.line?.run.state === 'steep' || c.line?.run.state === 'rise';
        const [a, b] = [this.bed(c.from), this.bed(c.to)];
        const title = [c.line?.no ?? '', c.line ? (this.slope(c.line) || this.verdict(c.line)) : ''].filter(Boolean).join(' ');
        c.texts = [[title, '', ''], ['', a[0], b[0]], ['', a[1], b[1]], ['', this.one(left.get(c.from)!), this.one(left.get(c.to)!)]];
        const need = c.texts.reduce((m, [mid, l, r]) => Math.max(m, pen.wide(mid), l || r ? pen.wide(l) + pen.wide(r) + 1.2 : 0), 0) * t + 0.8 * t;
        c.wide = Math.max(need, Math.min(24 * t, run(c.from, c.to)));
      }
      // 용지의 너비를 넘으면 이어서
      const most = Number.isFinite(room.w) ? Math.max(room.w - lead - 3 * t, ...own.map((c) => c.wide)) : Infinity;
      const strips: Column[][] = [[]];
      for (const c of own) ((s) => (s.length && s.reduce((m, x) => m + x.wide, 0) + c.wide > most ? strips.push([c]) : s.push(c)))(strips.at(-1)!);
      const drops = own.flatMap((c, i) => [...(c.steep ? [] : [Math.abs(nodes[c.from]!.z - nodes[c.to]!.z)]), ...(i + 1 < own.length && !c.steep && !own[i + 1]!.steep ? [Math.abs(nodes[c.to]!.z - nodes[own[i + 1]!.from]!.z)] : [])]);
      const range = drops.reduce((a, b) => a + b, 0);
      const up = [50, 20, 10, 5, 2].find((f) => f * range <= 8 * t) ?? 1;
      const system = [...new Set(nets[net]!.pipes.map((p) => this.systemName(tubes[p]!.system)))].join(', ');
      return strips.map((list, part) => {
        // 그림의 높이: 관마다 두 끝. 입상관은 끊어 네 글자 높이로
        const ys: [number, number][] = [];
        let y = 0;
        list.forEach((c, i) => {
          if (i) ((p) => (y += p.steep || c.steep ? 0 : (nodes[c.from]!.z - nodes[p.to]!.z) * up))(list[i - 1]!);
          const from = y;
          const fall = nodes[c.from]!.z - nodes[c.to]!.z;
          y -= c.steep ? Math.sign(nodes[c.from]!.at[2] - nodes[c.to]!.at[2]) * 4 * t : fall * up;
          ys.push([from, y]);
        });
        const levels = list.flatMap((c, i) => (c.steep ? [] : [ys[i]![0] + (nodes[c.from]!.level - nodes[c.from]!.z) * up, ys[i]![1] + (nodes[c.to]!.level - nodes[c.to]!.z) * up]));
        const all = [...ys.flat(), ...levels];
        const [low, high] = [all.reduce((a, b) => Math.min(a, b)), all.reduce((a, b) => Math.max(a, b))];
        const wide = lead + list.reduce((m, c) => m + c.wide, 0);
        return {
          up, mark: `${uiText('종단면')} ${nth + 1}${strips.length > 1 ? ` (${part + 1}/${strips.length})` : ''}`, count: [system, uiText(`묶음 ${net + 1}`)].join(' · '),
          art: {
            wide: wide + 0.5 * t, high: high - low + 2.5 * t, below: 7.2 * t, over: 0,
            draw: (sheet, x, base): void => {
              const { id } = this;
              type Sign = NonNullable<PlanCut['signs']>[number];
              const thin: Sign = { id, layer: LAYER, lines: [], texts: [] };
              const bold: Sign = { id, layer: LAYER, lines: [], texts: [], bold: true };
              const say = (text: string, cx: number, cy: number): void => void (text && thin.texts.push({ text, x: cx, y: cy, height: t, width: pen.wide(text) * t }));
              const at = (v: number): number => base + 0.8 * t + v - low;
              const row = (k: number): number => base - (1 + 1.7 * k) * t;
              [uiText('관과 물매'), uiText('관저'), uiText('층 바닥에서'), uiText('나가는 끝까지')].forEach((s, k) => say(s, x + (pen.wide(s) * t) / 2, row(k)));
              for (let k = 0; k <= 4; k++) thin.lines.push({ points: [x, base - 1.7 * k * t, x + wide, base - 1.7 * k * t], closed: false });
              let cx = x + lead;
              list.forEach((c, i) => {
                const [a, b] = [at(ys[i]![0]), at(ys[i]![1])];
                const end = cx + c.wide;
                thin.lines.push({ points: [cx, base - 6.8 * t, cx, Math.min(a, b) - 0.2 * t], closed: false });
                c.texts.forEach(([mid, l, r], k) => {
                  say(mid, (cx + end) / 2, row(k));
                  say(l, cx + 0.4 * t + (pen.wide(l) * t) / 2, row(k));
                  say(r, end - 0.4 * t - (pen.wide(r) * t) / 2, row(k));
                });
                // 고인 물: 관저와 물의 높이 사이
                const [wa, wb] = [(nodes[c.from]!.level - nodes[c.from]!.z) * up, (nodes[c.to]!.level - nodes[c.to]!.z) * up];
                if (!c.steep && Math.max(wa, wb) > LEAST * up) {
                  const surface = b + wb;
                  // 물의 높이가 관저와 만나는 데
                  const s = a >= surface - 1e-9 ? (a - surface) / (a - b || 1) : 0;
                  const ring = [cx + c.wide * s, a + (b - a) * s, end, b, end, surface, ...(s ? [] : [cx, surface])];
                  (sheet.fills ??= []).push({ id, layer: LAYER, regions: [[ring]], mat: uiText('고인 물'), look: { tone: 0.6, color: 150, strokes: [] } });
                }
                if (c.steep) {
                  const mid = (cx + end) / 2;
                  const h = (a + b) / 2;
                  (c.line?.bad ? bold : thin).lines.push({ points: [cx, a, mid, a, mid, h + 0.4 * t], closed: false }, { points: [mid, h - 0.4 * t, mid, b, end, b], closed: false }, ...[0.4, -0.4].map((v): PlanLine => ({ points: [mid - 0.6 * t, h + (v - 0.2) * t, mid + 0.6 * t, h + (v + 0.2) * t], closed: false })));
                } else (c.line?.bad ? bold : thin).lines.push({ points: [cx, a, end, b], closed: false });
                // 이음에서 바닥이 바뀐 만큼은 곧은 금으로
                if (i + 1 < list.length) (nodes[list[i + 1]!.from]!.z > nodes[c.to]!.z + LEAST && !c.steep && !list[i + 1]!.steep ? bold : thin).lines.push({ points: [end, b, end, at(ys[i + 1]![0])], closed: false });
                cx = end;
              });
              thin.lines.push({ points: [cx, base - 6.8 * t, cx, at(ys.at(-1)![1]) - 0.2 * t], closed: false });
              sheet.signs!.push(thin, bold);
            },
          },
        };
      });
    });
  }

  width(pen: Lettering): number {
    return widthFor(this.cells(pen, { w: Infinity, h: Infinity }), pen);
  }
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    yield;
    return layCells(this.cells(pen, room), { id: this.id, layer: LAYER, notes: this.notes() }, this.unit.toMetre, pen, room);
  }
  /** CSV: 관 · 턱 · 고이는 자리 · 떨어진 끝마다 한 줄 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const { toMetre: k } = this.unit;
    const { solved, tubes } = this.found;
    const nodes = solved?.nodes ?? [];
    const unit = ` (${isFoot(k) ? 'ft' : this.unit.name})`;
    const len = (v: number | undefined): number | null => (v === undefined ? null : Number((v / k).toFixed(Math.max(0, coordDecimals(k)))));
    const share = (v: number | undefined): number | null => (v === undefined || !Number.isFinite(v) ? null : Number((v * 100).toFixed(3)));
    const house = (f: JoineryFloor | null): [string, string] => [f?.house ?? '', !f ? '' : f.house && f.name.startsWith(`${f.house} · `) ? f.name.slice(f.house.length + 3) : f.name];
    const at = (n: number): (number | null)[] => ((p) => [len(p[0] + this.shift[0]), len(p[1] + this.shift[1]), len(nodes[n]!.z + this.shift[2])])(nodes[n]!.at);
    const tube = (n: number): DrainTube => tubes[nodes[n]!.pipe]!;
    return [
      [u('구분'), u('번호'), u('건물'), u('층'), u('계통'), u('이름'), u('겉지름') + unit, u('호칭') + unit, u('길이') + unit, u('위의 관저') + unit, u('아래의 관저') + unit, u('층 바닥에서') + unit, u('내려간 높이') + unit, `${u('물매')} (%)`, `${u('있어야 하는 물매')} (%)`, u('결과'), u('고인 깊이') + unit, u('비고'), `X${unit}`, `Y${unit}`, `Z${unit}`, u('적힌 흐르는 쪽'), `${u('적힌 물매')} (%)`, u('적힌 관저의 높이') + unit],
      ...this.lines.map((l): (string | number | null)[] => [u('배수관'), l.no, ...house(l.tube.floor), this.systemName(l.tube.system), l.tube.name, len(2 * l.tube.pipe.outer), l.tube.told ? len(l.tube.size) : null, len(this.length(l)), len(nodes[l.run.from]!.z + this.shift[2]), len(nodes[l.run.to]!.z + this.shift[2]), l.tube.floor ? len(nodes[l.run.to]!.z - l.tube.floor.z) : null, len(l.run.fall), this.slope(l) ? share(l.run.fall / l.run.run) : null, share(l.need), this.verdict(l), null, uiText(`묶음 ${l.net + 1}`), ...at(l.run.to), l.said?.way ? this.way(l) : null, l.said?.slope ? share(l.said.slope.slope) : null, len(l.tube.said?.invert)]),
      ...this.steps.map(({ no, of, floor }): (string | number | null)[] => [u('이음의 턱'), no, ...house(floor), this.systemName(tube(of.from).system), '', null, null, null, len(nodes[of.from]!.z + this.shift[2]), len(nodes[of.to]!.z + this.shift[2]), null, len(0 - of.rise), null, null, u('바닥이 올라감'), null, `${this.at(of.from)} → ${this.at(of.to)}`, ...at(of.from), null, null, null]),
      ...this.ponds.map(({ no, of, floor }): (string | number | null)[] => [u('고이는 자리'), no, ...house(floor), this.systemName(tube(of.at).system), '', null, null, len(of.long), null, null, null, null, null, null, u('물이 고임'), len(of.depth), [this.names(of.pipes), this.brim(of) ? u('관이 물로 가득 참') : ''].filter(Boolean).join(' · '), ...at(of.at), null, null, null]),
      ...(solved?.loose ?? []).map((l): (string | number | null)[] => [u('떨어진 끝'), this.at(l.node), ...house(tube(l.node).floor), this.systemName(tube(l.node).system), tube(l.node).name, null, null, len(l.gap), null, null, null, null, null, null, u('이어지지 않음'), null, `→ ${this.names([l.other])}`, ...at(l.node), null, null, null]),
      ...this.lows.map((l): (string | number | null)[] => [u('바닥 위로 드러난 가는 관'), l.no, ...house(l.tube.floor), this.systemName(l.tube.system), l.tube.name, len(2 * l.tube.pipe.outer), l.tube.told ? len(l.tube.size) : null, len(l.long), null, null, len(l.lo), null, null, null, u(LOW_WORDS[l.kind]), null, l.hi - l.lo > LEAST ? this.range(l.lo, l.hi) : '', ...[0, 1, 2].map((k) => len((l.ends[0][k]! + l.ends[1][k]!) / 2 + this.shift[k]!)), null, null, null]),
    ];
  }
  /** 줄 하나의 관과, 그 관에 바로 이어진 관들과 사이의 이음쇠들 */
  near(pipes: readonly number[]): ExpressId[] {
    const { solved, tubes } = this.found;
    const own = new Set(pipes);
    for (const { from, to } of solved!.steps) for (const [a, b] of [[from, to], [to, from]] as const) if (pipes.includes(solved!.nodes[a]!.pipe)) own.add(solved!.nodes[b]!.pipe);
    for (const n of solved!.nodes) if (n.next >= 0) ((m) => (pipes.includes(n.pipe) ? own.add(m.pipe) : pipes.includes(m.pipe) && own.add(n.pipe)))(solved!.nodes[n.next]!);
    const ids = new Set([...own].map((p) => tubes[p]!.id));
    // 두 관이 넘게 보이는 이음의 것만
    const fits = this.found.site.joints.flatMap((j) => (j.ends.filter((e) => ids.has(e.id)).length > 1 ? j.ids : []));
    return [...ids, ...fits];
  }
  /** 고른 관의 나가는 자리로 쓸 수 있는 끝: 아무 데도 이어지지 않은 끝이 있는 관들. 낮은 것부터 */
  ends(): { tube: DrainTube; z: number; net: number }[] {
    const { solved, tubes } = this.found;
    if (!solved) return [];
    const { nodes } = solved;
    const exits = new Set(solved.nets.flatMap((n) => n.exits));
    const by = new Map<number, { tube: DrainTube; z: number; net: number }>();
    nodes.forEach((n, i) => {
      if (!n.open && !exits.has(i)) return;
      const was = by.get(n.pipe);
      if (!was || n.z < was.z) by.set(n.pipe, { tube: tubes[n.pipe]!, z: n.z, net: n.net });
    });
    return [...by.values()].sort((a, b) => a.net - b.net || a.z - b.z);
  }
  spot(node: number): V3 {
    return this.found.solved!.nodes[node]!.at;
  }
}
